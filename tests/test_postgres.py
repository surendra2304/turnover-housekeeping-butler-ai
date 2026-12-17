"""Opt-in integration checks against a disposable PostgreSQL database.

BUTLER_TEST_POSTGRES_URL is exclusively for an isolated test database;
this test creates and drops its own schema. Other tests still use SQLite.
"""
import concurrent.futures
import json
import os
import secrets
import threading
import unittest
from http.client import HTTPConnection
from unittest.mock import patch

import app


@unittest.skipUnless(os.getenv("BUTLER_TEST_POSTGRES_URL"), "no disposable PostgreSQL test URL")
class PostgresTests(unittest.TestCase):
    def start_app(self):
        app.init()
        class Quiet(app.Handler):
            def log_message(self,*args):
                pass
        self.server=app.ThreadingHTTPServer(("127.0.0.1",0),Quiet)
        self.thread=threading.Thread(target=self.server.serve_forever,daemon=True)
        self.thread.start()

    def stop_app(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()

    def api(self,path,body=None,shared=True):
        c=HTTPConnection("127.0.0.1",self.server.server_port,timeout=8)
        try:
            headers={"Content-Type":"application/json"}
            if shared:
                headers["X-Turnover-Board"]="shared"
            c.request("GET" if body is None else "POST",path,None if body is None else json.dumps(body),headers)
            r=c.getresponse()
            return r.status,json.loads(r.read()),r.getheader("ETag")
        finally:
            c.close()

    def test_claim_conflict_checkout_and_restart(self):
        from psycopg import connect, conninfo, sql
        test_url=os.environ["BUTLER_TEST_POSTGRES_URL"]
        schema="linden_test_"+secrets.token_hex(8)
        admin=connect(test_url,autocommit=True)
        admin.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema)))
        self.addCleanup(admin.close)
        self.addCleanup(admin.execute,sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))
        dburl=conninfo.make_conninfo(test_url,options=f"-c search_path={schema}")
        with patch.object(app,"DATABASE_URL",dburl):
            self.start_app()
            try:
                status,b,etag=self.api("/api/board")
                self.assertEqual((status,len(b["rooms"])),(200,10))
                original="Extra towels, please. No cleaning today."
                with patch.object(app,"classify",return_value=([("amenity","Extra towels"),("preference","No cleaning today")],None)):
                    status,b,_=self.api("/api/rooms/104/requests",{"message":original})
                self.assertEqual(status,200)
                ident=b["submitted_message"]["id"]
                self.assertNotEqual(self.api("/api/board")[2],etag)
                with concurrent.futures.ThreadPoolExecutor(2) as pool:
                    a,b=[f.result() for f in [
                        pool.submit(self.api,f"/api/requests/{ident}/claim",{"assignee":name})
                        for name in ("Maya Patel","Sam Rivera")
                    ]]
                self.assertEqual(sorted([a[0],b[0]]),[200,409])
                status,checkout,_=self.api("/api/rooms/104/checkout",{})
                self.assertEqual(status,200)
                self.assertEqual([t["kind"] for t in checkout["tasks"] if t["room"]==104 and not t["done"]],["cleaning"])
                self.assertEqual(next(m["status"] for m in checkout["messages"] if m["id"]==ident),"archived")
            finally:
                self.stop_app()
            self.start_app()
            try:
                status,after,_=self.api("/api/board")
                self.assertEqual(status,200)
                self.assertEqual(next(r["status"] for r in after["rooms"] if r["number"]==104),"dirty")
                self.assertEqual(next(m["original"] for m in after["messages"] if m["id"]==ident),original)
                self.assertEqual([t["kind"] for t in after["tasks"] if t["room"]==104 and not t["done"]],["cleaning"])
            finally:
                self.stop_app()
