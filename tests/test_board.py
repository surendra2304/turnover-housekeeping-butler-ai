import io
import json
import os
import tempfile
import threading
import time
import unittest
from http.client import HTTPConnection
from unittest.mock import patch

import app

class BoardTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp=tempfile.TemporaryDirectory()
        app.DB=cls.tmp.name+"/test.db"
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
        cls.tmp.cleanup()

    def setUp(self):
        self.cookie=""
        self.call("/api/board")

    def call(self,path,body=None,extra=None):
        conn=HTTPConnection("127.0.0.1",self.server.server_port,timeout=4)
        headers={"Cookie":self.cookie,"Content-Type":"application/json"}
        headers.update(extra or {})
        conn.request("GET" if body is None else "POST",path,
                     None if body is None else json.dumps(body),headers)
        res=conn.getresponse()
        if res.getheader("Set-Cookie"):
            self.cookie=res.getheader("Set-Cookie").split(";",1)[0]
        self.last_etag=res.getheader("ETag")
        raw=res.read()
        conn.close()
        if res.status==304:
            return 304,None
        return res.status,json.loads(raw) if res.getheader("Content-Type","").startswith("application/json") else raw

    def status(self,b,n):
        return next(r["status"] for r in b["rooms"] if r["number"]==n)

    def test_seed_and_arrivals(self):
        s,b=self.call("/api/board")
        self.assertEqual(s,200)
        self.assertEqual(len(b["rooms"]),10)
        self.assertEqual([r["number"] for r in b["rooms"][:2]],[102,103])
        self.assertIn(b"Housekeeping",self.call("/")[1])

    def test_shared_shift_syncs_without_sharing_session_cookie(self):
        own_cookie=self.cookie
        status,invite=self.call("/api/share",{})
        self.assertEqual(status,200)
        team={"X-Turnover-Shift":invite["token"]}
        self.call("/api/board",extra=team)
        stale=self.last_etag
        self.assertTrue(stale)
        self.assertEqual(self.call("/api/board",extra={**team,"If-None-Match":stale})[0],304)
        self.assertEqual(self.call("/api/rooms/101/checkout",{},team)[0],200)
        self.assertEqual(self.call("/api/board",extra={**team,"If-None-Match":stale})[0],200)
        self.cookie=""
        _,other=self.call("/api/board",extra=team)
        self.assertNotEqual(self.cookie,own_cookie)
        self.assertEqual((len(other["rooms"]),self.status(other,101)),(10,"dirty"))
        _,isolated=self.call("/api/board")
        self.assertEqual(self.status(isolated,101),"occupied")
        self.assertEqual(self.call("/api/board",extra={"X-Turnover-Shift":"0"*40})[0],404)

    def test_public_shift_is_same_for_fresh_visitors(self):
        public={"X-Turnover-Board":"shared"}
        _,initial=self.call("/api/board",extra=public)
        self.assertEqual(len(initial["rooms"]),10)
        self.assertEqual(self.call("/api/rooms/101/checkout",{},public)[0],200)
        self.cookie=""
        _,other=self.call("/api/board",extra=public)
        self.assertEqual(self.status(other,101),"dirty")
        _,private=self.call("/api/board")
        self.assertEqual(self.status(private,101),"occupied")

    def test_turnover(self):
        s,b=self.call("/api/rooms/101/checkout",{})
        self.assertEqual((s,self.status(b,101)),(200,"dirty"))
        self.assertEqual(self.call("/api/rooms/101/checkout",{})[0],409)
        s,b=self.call("/api/rooms/101/assign",{"cleaner":"Maya Patel"})
        t=[t for t in b["tasks"] if t["room"]==101 and t["kind"]=="cleaning"]
        self.assertEqual((s,len(t),t[0]["assignee"]),(200,1,"Maya Patel"))
        s,b=self.call("/api/rooms/101/clean",{})
        self.assertEqual((s,self.status(b,101)),(200,"ready"))
        self.assertEqual(next(x["done"] for x in b["tasks"] if x["id"]==t[0]["id"]),1)

    def test_booking_sample(self):
        e={"event_id":"e1","type":"checkout","room":"101","occurred_at":"2027-01-10T10:00:00Z"}
        self.assertEqual(self.call("/api/booking-events",e)[1]["outcome"],"applied")
        self.assertEqual(self.call("/api/booking-events",e)[1]["outcome"],"duplicate")
        self.call("/api/booking-events",{"event_id":"e2","type":"checkin","room":102,"occurred_at":"2027-01-10T14:00:00Z"})
        _,b=self.call("/api/booking-events",{"event_id":"e3","type":"checkout","room":102,"occurred_at":"2027-01-10T09:00:00Z"})
        self.assertEqual((b["outcome"],self.status(b,101),self.status(b,102)),("older_or_equal","dirty","occupied"))
        self.assertEqual(sum(t["room"]==101 and not t["done"] and t["kind"]=="cleaning" for t in b["tasks"]),1)
        self.assertEqual(self.call("/api/booking-events",{**e,"room":102})[0],409)

    def test_groq_benchmark_uses_groq_endpoint_and_model(self):
        wire={"choices":[{"message":{"content":'{"review":true,"items":[]}'}}]}
        with patch.object(app.urllib.request,"urlopen",return_value=io.BytesIO(json.dumps(wire).encode())) as send:
            result=app.classify("Please help",("stub","https://api.groq.com/openai/v1","openai/gpt-oss-120b",False))
        self.assertEqual(result,(None,"The message needs staff judgment."))
        req=send.call_args.args[0]
        self.assertEqual(req.full_url,"https://api.groq.com/openai/v1/chat/completions")
        self.assertEqual(json.loads(req.data)["reasoning_effort"],"low")

    def test_gemini_uses_google_regardless_of_legacy_url(self):
        wire={"choices":[{"message":{"content":'{"review":false,"items":[{"kind":"amenity","quote":"extra towels"}]}'}}]}
        with patch.dict(os.environ,{"GEMINI_API_KEY":"gemini-test","OPENAI_API_KEY":"old-test","OPENAI_BASE_URL":"https://invalid.example"},clear=True):
            with patch.object(app.urllib.request,"urlopen",return_value=io.BytesIO(json.dumps(wire).encode())) as send:
                app.classify("extra towels")
            req=send.call_args.args[0]
            self.assertEqual(req.full_url,"https://generativelanguage.googleapis.com/v1beta/openai/chat/completions")
            self.assertEqual(req.get_header("Authorization"),"Bearer gemini-test")
            self.assertEqual(json.loads(req.data)["model"],"gemini-3.5-flash-lite")

    def test_llm_files_grounded_notes(self):
        data={"review":False,"items":[{"kind":"amenity","quote":"extra towels"},{"kind":"preference","quote":"skip cleaning today"}]}
        wire={"choices":[{"message":{"content":json.dumps(data)}}]}
        with patch.dict(os.environ,{"GEMINI_API_KEY":"stub"}),patch.object(app.urllib.request,"urlopen",return_value=io.BytesIO(json.dumps(wire).encode())):
            s,b=self.call("/api/rooms/104/requests",{"message":"Extra request: extra towels, and please skip cleaning today."})
        self.assertEqual(s,200)
        self.assertEqual([x["label"] for x in b["tasks"] if x["room"]==104],["extra towels","skip cleaning today"])
        self.assertEqual(self.status(b,104),"occupied")
        receipt=b["submitted_message"]
        self.assertEqual(receipt,{"id":b["messages"][0]["id"],"status":"filed"})
        self.assertEqual({x["message_id"] for x in b["tasks"] if x["room"]==104},{receipt["id"]})

    def test_provider_failure_preserves_original(self):
        with patch.dict(os.environ,{"GEMINI_API_KEY":"stub"}),patch.object(app.urllib.request,"urlopen",side_effect=TimeoutError):
            s,b=self.call("/api/rooms/104/requests",{"message":"Can someone help with something?"})
        m=b["messages"][0]
        self.assertEqual((s,m["status"],m["original"]),(200,"review","Can someone help with something?"))
        self.assertEqual(b["submitted_message"],{"id":m["id"],"status":"review"})
        s,b=self.call("/api/requests/"+str(m["id"])+"/review",{"action":"record","note":"Call to clarify."})
        self.assertEqual((s,b["messages"][0]["status"],b["tasks"][-1]["label"]),(200,"filed","Call to clarify."))

    def test_other_room_not_routed(self):
        with patch.object(app,"classify") as classifier:
            _,b=self.call("/api/rooms/104/requests",{"message":"Send extra towels to room 101."})
        classifier.assert_not_called()
        self.assertEqual(b["messages"][0]["status"],"review")
        self.assertIsNone(app.extract({"review":False,"items":[{"kind":"amenity","quote":"ten extra towels"}]},"May I have towels?")[0])


    def test_background_send_returns_before_gemini_and_later_fills_task(self):
        running=threading.Event()
        release=threading.Event()
        def model(text):
            running.set()
            if not release.wait(2):
                raise TimeoutError("Browser response waited for model")
            return [("amenity","spare towel")],None
        with patch.object(app,"classify",side_effect=model):
            try:
                code,result=self.call("/api/rooms/104/requests",{"message":"A spare towel please","background":True})
                self.assertEqual(code,200)
                receipt=result["submitted_message"]
                self.assertEqual((receipt["status"],receipt["processing"]),("review",True))
                self.assertTrue(running.wait(1))
                self.assertFalse(any(t["message_id"]==receipt["id"] for t in result["tasks"]))
            finally:
                release.set()
            deadline=time.monotonic()+3
            while time.monotonic()<deadline:
                _,board=self.call("/api/board")
                message=next(m for m in board["messages"] if m["id"]==receipt["id"])
                if message["status"]=="filed":
                    break
                time.sleep(.015)
            self.assertEqual(message["original"],"A spare towel please")
            self.assertEqual([t["label"] for t in board["tasks"] if t["message_id"]==receipt["id"]],["spare towel"])

    def test_compact_receipt_is_committed_before_response_without_loading_board(self):
        hold=threading.Event()
        def classify(raw):
            hold.wait(timeout=3)
            return [("amenity","extra towels")],None
        with patch.object(app,"classify",side_effect=classify):
            try:
                with patch.object(app,"snapshot",side_effect=AssertionError("Unexpected snapshot")):
                    code,result=self.call("/api/rooms/104/requests",{
                        "message":"Please send extra towels","background":True,"receipt_only":True})
                self.assertEqual(code,200)
                self.assertEqual(set(result),{"submitted_message"})
                receipt=result["submitted_message"]
                self.assertTrue(receipt["processing"])
                self.assertEqual(receipt["room"],104)
                _,board=self.call("/api/board")
                stored=next(m for m in board["messages"] if m["id"]==receipt["id"])
                self.assertEqual(stored["original"],"Please send extra towels")
                self.assertEqual(stored["status"],"review")
            finally:
                hold.set()
            for _ in range(80):
                _,board=self.call("/api/board")
                if any(t["message_id"]==receipt["id"] for t in board["tasks"]):
                    break
                time.sleep(.02)
            self.assertEqual([t["label"] for t in board["tasks"] if t["message_id"]==receipt["id"]],["extra towels"])

    def test_guest_message_accepts_one_or_two_characters_but_not_blank(self):
        path="/api/rooms/104/requests"
        with patch.object(app,"classify",return_value=(None,"Staff review")) as classify:
            for message in ("", "   ", "x"*601):
                self.assertEqual(self.call(path,{"message":message})[0],422)
            for message in ("?", "Hi"):
                code,result=self.call(path,{"message":message})
                self.assertEqual(code,200)
                self.assertEqual(result["submitted_message"]["status"],"review")
            self.assertEqual(classify.call_count,2)
        _,board=self.call("/api/board")
        self.assertEqual({m["original"] for m in board["messages"]},{"?", "Hi"})

    def test_vacant_rooms_cannot_receive_requests(self):
        with patch.object(app,"classify") as classifier:
            for number in (102,103):
                code,result=self.call(f"/api/rooms/{number}/requests",{"message":"Extra towels please"})
                self.assertEqual((code,result["error"]),(409,"Only occupied rooms can receive guest requests."))
            classifier.assert_not_called()
        _,board=self.call("/api/board")
        self.assertEqual(board["messages"],[])

    def test_checkout_archives_guest_work_preserving_history(self):
        with patch.object(app,"classify",side_effect=[([("amenity","extra towels")],None),(None,"Staff review")]):
            for message in ("extra towels","Can someone help?"):
                self.assertEqual(self.call("/api/rooms/104/requests",{"message":message})[0],200)
        status,board=self.call("/api/rooms/104/checkout",{})
        self.assertEqual(status,200)
        self.assertEqual({(m["original"],m["status"]) for m in board["messages"]},
                         {("extra towels","archived"),("Can someone help?","archived")})
        self.assertEqual([t["kind"] for t in board["tasks"] if t["room"]==104 and not t["done"]],["cleaning"])
        message=board["messages"][0]["id"]
        self.assertEqual(self.call(f"/api/requests/{message}/review",{"action":"record","note":"Old work"})[0],409)

    def test_late_ai_reply_does_not_leak_into_next_stay(self):
        def finish_after_checkout(_):
            for kind,at in (("checkout","09:00"),("checkin","10:00")):
                status,b=self.call("/api/booking-events",{"event_id":kind,"type":kind,"room":104,
                                                         "occurred_at":f"2027-01-10T{at}:00Z"})
                self.assertEqual((status,b["outcome"]),(200,"applied"))
            return [("amenity","extra towels")],None
        with patch.object(app,"classify",side_effect=finish_after_checkout):
            status,board=self.call("/api/rooms/104/requests",{"message":"extra towels"})
        self.assertEqual((status,board["submitted_message"]["status"],self.status(board,104)),(200,"archived","occupied"))
        self.assertFalse(any(t["room"]==104 and not t["done"] for t in board["tasks"]))
        self.assertEqual(board["messages"][0]["original"],"extra towels")

    def test_temporary_provider_failure_retries_same_request_once(self):
        good={"choices":[{"message":{"content":json.dumps({
            "review":False,"items":[{"kind":"amenity","quote":"extra towels"}]
        })}}]}
        temporary=app.urllib.error.HTTPError("https://provider.invalid",503,"Unavailable",{},io.BytesIO())
        with patch.object(app,"model_settings",return_value=("not-a-real-key","https://provider.invalid","test",True)), \
             patch.object(app.urllib.request,"urlopen",side_effect=[temporary,io.BytesIO(json.dumps(good).encode())]) as send, \
             patch.object(app.time,"sleep"):
            status,board=self.call("/api/rooms/104/requests",{"message":"extra towels"})
        self.assertEqual((status,send.call_count,board["submitted_message"]["status"]),(200,2,"filed"))
        self.assertEqual(len(board["messages"]),1)
        self.assertEqual(len([t for t in board["tasks"] if t["room"]==104]),1)

    def test_retry_limit_and_quota_respect(self):
        for codes in [(503,503),(429,),(401,)]:
            with self.subTest(codes=codes):
                failures=[app.urllib.error.HTTPError("https://provider.invalid",code,"Failed",{},io.BytesIO()) for code in codes]
                with patch.object(app.urllib.request,"urlopen",side_effect=failures) as send, patch.object(app.time,"sleep"):
                    output,reason=app.classify("extra towels",("not-a-real-key","https://provider.invalid","test",True))
                self.assertEqual(send.call_count,len(codes))
                self.assertIsNone(output)
                self.assertIn("original is saved",reason)

    def test_ready_room_can_start_new_stay(self):
        self.assertEqual(self.call("/api/rooms/102/checkin",{})[0],409)
        self.assertEqual(self.call("/api/rooms/103/checkin",{"guest":42})[0],422)
        status,b=self.call("/api/rooms/103/checkin",{"guest":"Sample visitor"})
        self.assertEqual((status,self.status(b,103)),(200,"occupied"))
        r=next(r for r in b["rooms"] if r["number"]==103)
        self.assertEqual((r["guest"],r["arrival"]),("Sample visitor",None))
        self.assertEqual(self.call("/api/rooms/103/checkin",{})[0],409)
        status,b=self.call("/api/rooms/103/checkout",{})
        self.assertEqual((status,self.status(b,103)),(200,"dirty"))
        self.assertEqual(sum(t["kind"]=="cleaning" and t["room"]==103 and not t["done"] for t in b["tasks"]),1)

    def test_ready_room_can_return_to_cleaning_without_guest(self):
        self.assertEqual(self.call("/api/rooms/101/reclean",{})[0],409)
        status,b=self.call("/api/rooms/105/reclean",{})
        self.assertEqual((status,self.status(b,105)),(200,"dirty"))
        self.assertEqual(self.call("/api/rooms/105/reclean",{})[0],409)
        self.assertEqual(sum(t["kind"]=="cleaning" and t["room"]==105 and not t["done"] for t in b["tasks"]),1)
        self.assertEqual(self.call("/api/rooms/105/requests",{"message":"towels"})[0],409)
        status,b=self.call("/api/rooms/105/clean",{})
        self.assertEqual((status,self.status(b,105)),(200,"ready"))

    def test_separate_visitors(self):
        self.call("/api/rooms/101/checkout",{})
        self.cookie=""
        self.assertEqual(self.status(self.call("/api/board")[1],101),"occupied")

    def test_bad_input(self):
        self.assertEqual(self.call("/api/rooms/999/checkout",{})[0],404)
        self.assertEqual(self.call("/api/rooms/102/assign",{"cleaner":"Not listed"})[0],422)
        self.assertEqual(self.call("/api/rooms/101/checkout",{},{"Sec-Fetch-Site":"cross-site"})[0],403)

if __name__=="__main__":
    unittest.main()

