import json
import tempfile
import threading
import unittest
from http.client import HTTPConnection
from unittest.mock import patch

import app

class GuestClaimTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp=tempfile.TemporaryDirectory()
        cls.old_db=app.DB
        app.DB=cls.tmp.name+"/claim.db"
        app.init()
        class Quiet(app.Handler):
            def log_message(self,*args):
                pass
        cls.server=app.ThreadingHTTPServer(("127.0.0.1",0),Quiet)
        cls.thread=threading.Thread(target=cls.server.serve_forever,daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()
        app.DB=cls.old_db
        cls.tmp.cleanup()

    def setUp(self):
        self.cookie=""
        self.api("/api/board")

    def api(self,path,body=None):
        c=HTTPConnection("127.0.0.1",self.server.server_port,timeout=4)
        try:
            c.request("GET" if body is None else "POST",path,None if body is None else json.dumps(body),
                      {"Content-Type":"application/json","Cookie":self.cookie})
            r=c.getresponse()
            if r.getheader("Set-Cookie"):
                self.cookie=r.getheader("Set-Cookie").split(";",1)[0]
            return r.status,json.loads(r.read())
        finally:
            c.close()

    def file(self):
        items=[("amenity","extra towels"),("preference","skip cleaning")]
        with patch.object(app,"classify",return_value=(items,None)):
            status,b=self.api("/api/rooms/104/requests",{"message":"Extra: extra towels and skip cleaning."})
        self.assertEqual(status,200)
        return b["submitted_message"]["id"]

    def test_claim_and_complete_grouped_work(self):
        ident=self.file()
        path=f"/api/requests/{ident}"
        self.assertEqual(self.api(path+"/complete",{})[0],409)
        self.assertEqual(self.api(path+"/claim",{"assignee":"Outside roster"})[0],422)
        status,b=self.api(path+"/claim",{"assignee":"Maya Patel"})
        self.assertEqual(status,200)
        for attempt in (0,1):
            status,b=self.api(path+"/claim",{"assignee":"Maya Patel"})
            items=[t for t in b["tasks"] if t["message_id"]==ident]
            self.assertEqual((status,len(items),{t["assignee"] for t in items},{t["done"] for t in items}),
                             (200,2,{"Maya Patel"},{0}))
        self.assertEqual(self.api(path+"/claim",{"assignee":"Sam Rivera"})[0],409)
        for attempt in (0,1):
            status,b=self.api(path+"/complete",{})
            m=next(x for x in b["messages"] if x["id"]==ident)
            self.assertEqual((status,m["status"],m["original"]),(200,"completed","Extra: extra towels and skip cleaning."))
            self.assertEqual({t["done"] for t in b["tasks"] if t["message_id"]==ident},{1})
            self.assertTrue(any(t["kind"]=="cleaning" and not t["done"] for t in b["tasks"]))
            self.assertEqual(next(r["status"] for r in b["rooms"] if r["number"]==104),"occupied")

    def test_worker_can_read_claim_and_complete_the_original_message(self):
        message="Can someone help?"
        with patch.object(app,"classify",return_value=(None,"Staff review")):
            status,b=self.api("/api/rooms/104/requests",{"message":message})
        self.assertEqual(status,200)
        ident=b["submitted_message"]["id"]
        path=f"/api/requests/{ident}"
        self.assertEqual(self.api(path+"/review",{"action":"claim","assignee":"Outside roster"})[0],422)
        self.assertEqual(self.api(path+"/complete",{})[0],409)
        status,b=self.api(path+"/review",{"action":"claim","assignee":"Maya Patel"})
        self.assertEqual(status,200)
        m=next(x for x in b["messages"] if x["id"]==ident)
        self.assertEqual((m["original"],m["reason"],m["status"]),(message,"Staff review","filed"))
        items=[t for t in b["tasks"] if t["message_id"]==ident]
        self.assertEqual([(t["kind"],t["label"],t["assignee"],t["done"]) for t in items],
                         [("manual",message,"Maya Patel",0)])
        self.assertEqual(self.api(path+"/review",{"action":"claim","assignee":"Sam Rivera"})[0],409)
        status,b=self.api(path+"/complete",{})
        self.assertEqual(status,200)
        self.assertEqual(next(x["status"] for x in b["messages"] if x["id"]==ident),"completed")
        self.assertEqual(next(r["status"] for r in b["rooms"] if r["number"]==104),"occupied")

    def test_rejects_review_archived_and_other_session(self):
        with patch.object(app,"classify",return_value=(None,"Staff review")):
            status,b=self.api("/api/rooms/104/requests",{"message":"Could someone help?"})
        rid=b["submitted_message"]["id"]
        self.assertEqual(self.api(f"/api/requests/{rid}/claim",{"assignee":"Maya Patel"})[0],409)
        ident=self.file()
        self.api("/api/rooms/104/checkout",{})
        self.assertEqual(self.api(f"/api/requests/{ident}/claim",{"assignee":"Maya Patel"})[0],409)
        self.cookie=""
        self.api("/api/board")
        self.assertEqual(self.api(f"/api/requests/{ident}/claim",{"assignee":"Maya Patel"})[0],404)
