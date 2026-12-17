"""One-time PostgreSQL import of the shared demo's /api/board response."""
import argparse
import base64
import binascii
import hashlib
import datetime as dt
import json
from pathlib import Path

import app

SHARED = "public-demo"
MAX_BYTES = 10 * 1024 * 1024
MAX_ENV = 96 * 1024
MAX_ID = 2**53 - 1
FIELDS = {
    "rooms": ("number","category","status","guest","arrival"),
    "messages": ("id","room","original","status","reason"),
    "tasks": ("id","room","kind","label","assignee","done","message_id"),
}

class BadSnapshot(ValueError):
    pass

def text(value, *, optional=False):
    return (optional and value is None) or (isinstance(value,str) and 0 < len(value) <= 4000 and "\0" not in value)

def positive(value):
    return type(value) is int and 0 < value <= MAX_ID

def date(value):
    if value is None:
        return True
    try:
        return dt.date.fromisoformat(value).isoformat()==value
    except (ValueError,TypeError):
        return False

def normalize(source):
    if not isinstance(source,dict):
        raise BadSnapshot("Expected the shared board JSON object.")
    data={}
    for name,fields in FIELDS.items():
        entries=source.get(name)
        if not isinstance(entries,list) or not all(isinstance(row,dict) and all(k in row for k in fields) for row in entries):
            raise BadSnapshot("Missing or invalid "+name+" entries.")
        data[name]=[{k:row[k] for k in fields} for row in entries]
    room_ids=set()
    for r in data["rooms"]:
        if not (type(r["number"]) is int and 100<=r["number"]<=999 and r["number"] not in room_ids
                and text(r["category"]) and r["status"] in ("ready","occupied","dirty")
                and text(r["guest"],optional=True) and date(r["arrival"])):
            raise BadSnapshot("Invalid or duplicate room.")
        room_ids.add(r["number"])
    if room_ids != {seed[0] for seed in app.ROOMS}:
        raise BadSnapshot("Expected the ten seeded room numbers.")
    messages={}
    for m in data["messages"]:
        if not (positive(m["id"]) and m["id"] not in messages and type(m["room"]) is int and m["room"] in room_ids
                and text(m["original"]) and text(m["reason"],optional=True)
                and m["status"] in ("review","filed","archived","dismissed","completed")):
            raise BadSnapshot("Invalid or duplicate guest request.")
        messages[m["id"]]=m["room"]
    task_ids=set()
    active_cleaning=set()
    for t in data["tasks"]:
        linked=t["message_id"]
        if not (positive(t["id"]) and t["id"] not in task_ids and type(t["room"]) is int and t["room"] in room_ids
                and text(t["kind"]) and text(t["label"]) and text(t["assignee"],optional=True)
                and type(t["done"]) is int and t["done"] in (0,1)
                and (linked is None or (positive(linked) and messages.get(linked)==t["room"]))):
            raise BadSnapshot("Invalid or duplicate task or broken request link.")
        if t["kind"]=="cleaning" and t["done"]==0:
            if t["room"] in active_cleaning:
                raise BadSnapshot("Multiple open turnover tasks for one room.")
            active_cleaning.add(t["room"])
        task_ids.add(t["id"])
    for name,entries in data.items():
        entries.sort(key=lambda row: row[FIELDS[name][0]])
    return data

def initialize_if_needed():
    with app.db_open() as db:
        exists=db.execute("SELECT to_regclass('sessions') IS NOT NULL AS present").fetchone()["present"]
    if not exists:
        app.init()

def import_snapshot(source):
    if not app.DATABASE_URL:
        raise BadSnapshot("DATABASE_URL must point to the intended PostgreSQL database.")
    data=normalize(source)
    digest=hashlib.sha256(json.dumps(data,ensure_ascii=True,separators=(",",":"),sort_keys=True).encode()).hexdigest()
    initialize_if_needed()
    with app.db_open(write=True) as db:
        db.execute("CREATE TABLE IF NOT EXISTS board_imports(sid TEXT PRIMARY KEY, snapshot_hash TEXT NOT NULL)")
        marked=db.execute("SELECT snapshot_hash FROM board_imports WHERE sid=?",(SHARED,)).fetchone()
        if marked and marked["snapshot_hash"]!=digest:
            raise BadSnapshot("A different snapshot was previously consumed. Nothing was overwritten.")
        existed=db.execute("SELECT 1 FROM sessions WHERE id=?",(SHARED,)).fetchone()
        if marked:
            if not existed:
                raise BadSnapshot("An import was recorded but the shared session is missing. Nothing was overwritten.")
            return "already_consumed"
        if existed:
            if data==normalize(app.snapshot(db,SHARED)):
                db.execute("INSERT INTO board_imports VALUES(?,?)",(SHARED,digest))
                return "already_matches"
            raise BadSnapshot("The shared board already exists and differs. Nothing was overwritten.")
        # A valid board also has a session, but don't import over orphaned pre-existing rows.
        for table in ("rooms","messages","tasks","events","shared_shifts","board_versions"):
            if db.execute(f"SELECT 1 FROM {table} WHERE sid=? LIMIT 1",(SHARED,)).fetchone():
                raise BadSnapshot("The shared board has existing data without a session. Nothing was overwritten.")
        db.execute("INSERT INTO sessions VALUES(?)",(SHARED,))
        for name,keys in FIELDS.items():
            columns="sid,"+",".join(keys)
            placeholders=",".join("?" for _ in range(len(keys)+1))
            values=[(SHARED,*(row[k] for k in keys)) for row in data[name]]
            if values:
                db.executemany(f"INSERT INTO {name}({columns}) VALUES({placeholders})",values)
        # Explicit identity values do not move the sequences. Never move a
        # sequence backward or assume the other boards use lower IDs.
        for table in ("messages","tasks"):
            db.execute(f"""SELECT setval(pg_get_serial_sequence('{table}','id'),
                GREATEST((SELECT MAX(id) FROM {table}),(SELECT last_value FROM {table}_id_seq)))
                WHERE EXISTS (SELECT 1 FROM {table})""")
        if data!=normalize(app.snapshot(db,SHARED)):
            raise RuntimeError("Imported board did not match the input. Data was rolled back.")
        db.execute("INSERT INTO board_imports VALUES(?,?)",(SHARED,digest))
    return "imported"

def startup_import(encoded):
    if not encoded.strip():
        return None
    if len(encoded.encode())>MAX_ENV:
        raise BadSnapshot("Snapshot exceeds the startup environment limit. Use the file importer instead.")
    try:
        data=base64.b64decode(encoded[7:],validate=True) if encoded.startswith("base64:") else encoded
        source=json.loads(data)
    except (binascii.Error,UnicodeError,json.JSONDecodeError):
        raise BadSnapshot("The startup snapshot is not valid JSON or base64:JSON.") from None
    return import_snapshot(source)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot",type=Path,help="Local JSON file from the shared demo, not practice mode.")
    args=parser.parse_args()
    try:
        with args.snapshot.open("rb") as source:
            raw=source.read(MAX_BYTES+1)
        if len(raw)>MAX_BYTES:
            raise BadSnapshot("Snapshot is larger than the importer limit.")
        try:
            data=json.loads(raw)
        except (UnicodeError,json.JSONDecodeError):
            raise BadSnapshot("Snapshot is not a valid JSON file.") from None
        result=import_snapshot(data)
    except BadSnapshot as exc:
        parser.exit(1,f"Import refused: {exc}\n")
    except Exception as exc:
        # DB errors can contain credentials, SQL parameters, or guest data.
        parser.exit(1,f"Import failed ({type(exc).__name__}); verify the file, database access and available schema.\n")
    print({
        "imported":"Imported the shared board.",
        "already_matches":"The shared board already exactly matches; no board data changed.",
        "already_consumed":"This snapshot was already consumed; no board data changed.",
    }[result])

if __name__=="__main__":
    main()
