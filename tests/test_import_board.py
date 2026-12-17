"""Synthetic-only tests; optional database integration needs disposable PG."""
import copy
import base64
import json
import os
import secrets
import unittest
from unittest.mock import patch

import app
from import_board import BadSnapshot, import_snapshot, normalize, startup_import, SHARED

def fixture():
    return {
        "rooms":[{"number":number,"category":kind,"status":status,"guest":guest,
                  "arrival":"2026-12-17" if priority else None}
                 for number,kind,status,guest,priority in app.ROOMS],
        "tasks":[
            {"id":552,"room":104,"kind":"amenity","label":"Extra towels","assignee":"Maya Patel","done":1,"message_id":710},
            {"id":555,"room":102,"kind":"cleaning","label":"Turnover clean","assignee":None,"done":0,"message_id":None},
        ],
        "messages":[{"id":710,"room":104,"status":"completed","reason":None,"original":"Extra towels, please."}],
    }

class ImportValidation(unittest.TestCase):
    def test_rejects_broken_links_and_duplicate_ids(self):
        src=fixture()
        normalize(src)
        src["tasks"][0]["room"]=103
        with self.assertRaises(BadSnapshot):
            normalize(src)
        src=fixture()
        src["messages"].append(src["messages"][0])
        with self.assertRaises(BadSnapshot):
            normalize(src)

    def test_refuses_sqlite_even_with_valid_snapshot(self):
        with patch.object(app,"DATABASE_URL",""):
            with self.assertRaisesRegex(BadSnapshot,"DATABASE_URL"):
                import_snapshot(fixture())

@unittest.skipUnless(os.getenv("BUTLER_TEST_POSTGRES_URL"),"no disposable PostgreSQL test URL")
class PostgresImport(unittest.TestCase):
    def test_preservation_exact_retry_no_overwrite_and_identity(self):
        from psycopg import connect, conninfo, sql
        dsn=os.environ["BUTLER_TEST_POSTGRES_URL"]
        schema="linden_import_test_"+secrets.token_hex(8)
        admin=connect(dsn,autocommit=True)
        self.addCleanup(admin.close)
        admin.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema)))
        self.addCleanup(admin.execute,sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))
        with patch.object(app,"DATABASE_URL",conninfo.make_conninfo(dsn,options=f"-c search_path={schema}")):
            # Start with an existing private practice board and higher IDs
            # to ensure the imported IDs do not move global sequences back.
            app.init()
            with app.db_open(write=True) as db:
                app.seed(db,"practice")
                db.execute("INSERT INTO messages(id,sid,room,original,status) VALUES(909,'practice',104,'Separate board','review')")
                db.execute("INSERT INTO tasks(id,sid,room,kind,label) VALUES(813,'practice',104,'amenity','Separate task')")
            source=fixture()
            self.assertEqual(import_snapshot(source),"imported")
            self.assertEqual(import_snapshot(fixture()),"already_consumed")
            changed=copy.deepcopy(source)
            changed["messages"][0]["original"]="Do not overwrite"
            with self.assertRaisesRegex(BadSnapshot,"previously consumed"):
                import_snapshot(changed)
            app.init()  # Simulate rerunning startup before serving data.
            with app.db_open(write=True) as db:
                self.assertEqual(normalize(app.snapshot(db,SHARED)),normalize(source))
                self.assertEqual(app.snapshot(db,"practice")["messages"][0]["id"],909)
                fresh_msg=db.execute("INSERT INTO messages(sid,room,original,status) VALUES(?,104,'New request','review') RETURNING id",(SHARED,)).fetchone()["id"]
                fresh_task=db.execute("INSERT INTO tasks(sid,room,kind,label) VALUES(?,104,'amenity','New task') RETURNING id",(SHARED,)).fetchone()["id"]
                self.assertGreater(fresh_msg,909)
                self.assertGreater(fresh_task,813)
            # Startup retries with the retained environment value must let new
            # work survive rather than racing the restarted web process.
            encoded="base64:"+base64.b64encode(json.dumps(source).encode()).decode()
            self.assertEqual(startup_import(encoded),"already_consumed")
            with app.db_open() as db:
                self.assertTrue(any(m["id"]==fresh_msg for m in app.snapshot(db,SHARED)["messages"]))

    def test_fresh_schema_initialized_before_import(self):
        from psycopg import connect, conninfo, sql
        dsn=os.environ["BUTLER_TEST_POSTGRES_URL"]
        schema="linden_import_test_"+secrets.token_hex(8)
        admin=connect(dsn,autocommit=True)
        self.addCleanup(admin.close)
        admin.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema)))
        self.addCleanup(admin.execute,sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))
        with patch.object(app,"DATABASE_URL",conninfo.make_conninfo(dsn,options=f"-c search_path={schema}")):
            self.assertEqual(startup_import(json.dumps(fixture())),"imported")
