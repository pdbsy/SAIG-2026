import copy
import json
import os
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch, MagicMock
from uuid import uuid4

from ledger import Problem, Sandbox, TASKS, verify, date
from server import ENDPOINT, MODEL, Explainer, NoRedirect


INITIAL = (200, 0, 100)


class AccountingTest(unittest.TestCase):
    def setUp(self):
        self.now = 1700000000000
        self.box = Sandbox(lambda: self.now)
        self.buyer, self.helper, self.agent = [self.box.switch(None, r, self.box.review_code if r=="00" else None) for r in ("01", "02", "00")]

    def data(self, action, **fields):
        return dict(action=action, key=uuid4().hex, version=self.box.state["version"], **fields)

    def create(self, amount=12, wait=30):
        return self.data("create", task=TASKS[0], amount=amount, wait=wait)

    def post(self, amount=12, wait=30):
        return self.box.transact(self.buyer, self.create(amount, wait))

    def do(self, actor, action, order=1, **fields):
        return self.box.transact(actor, self.data(action, order=order, **fields))

    def rules(self, single, daily):
        return self.box.transact(self.agent, self.data("rules", single=single, daily=daily))

    def expect(self, b, locked, h, events):
        state = self.box.snapshot(self.buyer)
        verify(state)
        self.assertEqual(state["accounts"]["01"]["available"], b)
        self.assertEqual(state["accounts"]["01"]["locked"], locked)
        self.assertEqual(state["accounts"]["02"]["available"], h)
        self.assertEqual(state["accounts"]["02"]["locked"], 0)
        self.assertEqual(sum(INITIAL), b + locked + h)
        self.assertEqual(len(state["events"]), events)

    def test_payment_and_hold(self):
        self.post()
        self.expect(188, 12, 100, 1)
        self.do(self.helper, "accept")
        self.now += 900000
        self.do(self.helper, "send")
        self.expect(188, 12, 100, 3)
        self.do(self.buyer, "receive")
        self.expect(188, 0, 112, 4)
        with self.assertRaises(Problem):
            self.do(self.buyer, "receive")
        self.expect(188, 0, 112, 4)

    def test_real_deadline_tie_before_accept(self):
        self.post()
        action = self.data("accept", order=1)
        self.now += 29999
        self.expect(188, 12, 100, 1)
        self.now += 1
        with self.assertRaises(Problem):
            self.box.transact(self.helper, action)
        self.expect(200, 0, 100, 2)
        self.assertEqual(self.box.state["orders"][0]["status"], "expired")

    def test_noninteractive_timer(self):
        self.post()
        self.now += 30000
        self.box.tick()
        self.box.tick()
        self.assertEqual(self.box.state["accounts"]["01"]["locked"], 0)
        self.expect(200, 0, 100, 2)

    def test_manual_lock_then_refund(self):
        self.post()
        self.do(self.helper, "accept")
        self.do(self.helper, "send")
        self.do(self.buyer, "dispute", reason="收到的物品与约定不符")
        for actor, command in [(self.buyer, "receive"), (self.helper, "send"), (self.helper, "release"),
                               (self.buyer, "refund"), (self.buyer, "skip")]:
            with self.assertRaises(Problem):
                self.do(actor, command)
        self.expect(188, 12, 100, 4)
        self.do(self.agent, "refund")
        with self.assertRaises(Problem):
            self.do(self.agent, "release")
        self.expect(200, 0, 100, 5)

    def test_helper_dispute_and_manual_release(self):
        self.post()
        self.do(self.helper, "accept")
        self.do(self.helper, "dispute", reason="无法联系小禾")
        self.do(self.agent, "release")
        self.expect(188, 0, 112, 4)

    def test_wrong_item_both_decisions_leave_other_holds_intact(self):
        for n in (17,8,9):
            self.post(n,600)
        reason="收到的物品与约定不符"
        for oid,decision,label in ((1,"refund","人工裁定退回给小禾"),(2,"release","人工裁定放款给阿泽")):
            self.do(self.helper,"accept",oid)
            self.do(self.helper,"send",oid)
            self.do(self.buyer,"dispute",oid,reason=reason)
            self.do(self.agent,decision,oid)
            for duplicate in ("refund","release"):
                with self.assertRaises(Problem):
                    self.do(self.agent,duplicate,oid)
            rows=[e for e in self.box.state["events"] if e["order"]==oid]
            self.assertEqual(len(rows),5)
            self.assertEqual(rows[-2]["reason"],reason)
            self.assertEqual((rows[-1]["label"],rows[-1]["reason"]),(label,""))
            self.assertNotIn("未收到",str(rows))
            self.assertEqual(self.box.state["orders"][2]["status"],"waiting")
            self.expect(*( (183,17,100,7) if oid==1 else (183,9,108,11) ))

    def test_audit_rejects_invented_receipt_claim(self):
        self.post()
        self.do(self.helper,"accept")
        self.do(self.buyer,"dispute",reason="收到的物品与约定不符")
        self.do(self.agent,"refund")
        bad=copy.deepcopy(self.box.state)
        bad["events"][-1]["label"]="人工核实未收到，退回"
        with self.assertRaises(Problem):
            verify(bad)

    def test_skip_shared_clock(self):
        self.post(5, 180)
        self.post(8, 30)
        self.post(3, 30)
        self.do(self.buyer, "skip", 2)
        self.expect(195, 5, 100, 5)
        self.do(self.helper, "accept", 1)
        self.now += 900000
        self.expect(195, 5, 100, 6)

    def test_rejected_unauthorized(self):
        with self.assertRaises(Problem):
            self.box.transact(self.agent, self.create())
        self.post()
        for actor, command in [(self.buyer, "accept"), (self.agent, "accept"), (self.helper, "skip"),
                               (self.helper, "send"), (self.agent, "refund"), (self.buyer, "expire"),
                               (self.buyer, "receive")]:
            with self.assertRaises(Problem):
                self.do(actor, command)
        with self.assertRaises(Problem):
            self.box.transact(self.buyer, self.data("rules", single=10, daily=10))
        self.expect(188, 12, 100, 1)

    def test_session_switched_and_forgery_rejected(self):
        token = self.box.switch(self.buyer, "00", self.box.review_code)
        for bogus in (self.buyer, token, "buyer", ""):
            with self.assertRaises(Problem):
                self.box.transact(bogus, self.create())
        self.buyer = self.box.switch(None, "01")
        with self.assertRaises(Problem):
            self.box.transact(self.buyer, {**self.create(), "role":"reviewer"})
        self.expect(*INITIAL, 0)

    def test_no_float_bool_string_invalid_fee(self):
        for value in [True, 1.0, -1, None, 0, "01", "12", 51, 10**50, 1.01, float("inf"), float("nan")]:
            with self.subTest(value=value), self.assertRaises(Problem):
                self.post(value)
        for duration in [True, 30.0, 0, "180", -1]:
            with self.assertRaises(Problem):
                self.post(1, duration)
        self.expect(*INITIAL, 0)

    def test_limits_and_no_refund_quota_reuse(self):
        for limits in [(0,10),(51,51),(20,19),(1,501),(1,True),(1.0,50)]:
            with self.assertRaises(Problem):
                self.rules(*limits)
        self.rules(10,15)
        with self.assertRaises(Problem):
            self.post(11)
        self.post(10)
        self.do(self.buyer,"skip")
        with self.assertRaises(Problem):
            self.post(6)
        self.post(5)
        self.rules(1,1)
        with self.assertRaises(Problem):
            self.post(1)
        self.expect(195,5,100,3)

    def test_beijing_midnight(self):
        self.now = 1700063999999  # 15:59:59.999 UTC
        self.assertNotEqual(date(self.now), date(self.now+1))
        self.rules(1,1)
        self.post(1)
        self.now += 1
        self.post(1)
        self.assertEqual(self.box.snapshot(self.buyer)["accounts"]["01"]["used"],1)
        self.expect(198,2,100,2)

    def test_cross_day_pending_hold_and_timeout(self):
        self.now = 1700063990000
        self.rules(50,500)
        for _ in range(4):
            self.post(50,30)
        self.now += 10000
        state = self.box.snapshot(self.buyer)
        self.assertEqual((state["accounts"]["01"]["used"],state["accounts"]["01"]["dayLeft"],state["accounts"]["01"]["maxFee"]), (0,500,0))
        self.expect(0,200,100,4)
        with self.assertRaisesRegex(Problem,"可用余额不足"):
            self.post(1)
        self.now += 20000
        state = self.box.snapshot(self.buyer)
        self.assertEqual((state["accounts"]["01"]["used"],state["accounts"]["01"]["dayLeft"],state["accounts"]["01"]["maxFee"]), (0,500,50))
        self.expect(200,0,100,8)

    def test_cross_day_review_and_refund_keep_new_day_usage(self):
        self.now = 1700063990000
        self.rules(50,50)
        self.post(50,30)
        self.do(self.helper,"accept")
        self.do(self.helper,"dispute",reason="无法联系小禾")
        self.now += 40000
        self.post(35,30)
        self.expect(115,85,100,4)
        self.do(self.agent,"refund")
        self.expect(165,35,100,5)
        state = self.box.snapshot(self.buyer)
        self.assertEqual((state["accounts"]["01"]["used"],state["accounts"]["01"]["dayLeft"],state["accounts"]["01"]["maxFee"]), (35,15,15))

    def test_zero_balance_and_unused_quota(self):
        self.rules(50,500)
        self.post(50)
        self.post(24)
        self.do(self.buyer,"skip")
        for _ in range(4):
            self.post(50)
        state = self.box.snapshot(self.buyer)
        self.assertEqual((state["accounts"]["01"]["used"],state["accounts"]["01"]["dayLeft"],state["accounts"]["01"]["maxFee"]), (274,226,0))
        self.expect(0,200,100,8)
        self.do(self.buyer,"skip",3)
        state = self.box.snapshot(self.buyer)
        self.assertEqual((state["accounts"]["01"]["dayLeft"],state["accounts"]["01"]["maxFee"]), (226,50))

    def test_reason_bound_to_identity_and_progress(self):
        self.post()
        self.do(self.helper,"accept")
        for reason in ("已送达，小禾未确认收货","小禾未收到物品","还没收到"):
            with self.assertRaises(Problem):
                self.do(self.helper,"dispute",reason=reason)
        self.do(self.helper,"send")
        self.do(self.helper,"dispute",reason="已送达，小禾未确认收货")
        self.expect(188,12,100,4)

    def test_balance(self):
        self.rules(50,500)
        for _ in range(4):
            self.post(50)
        with self.assertRaises(Problem):
            self.post(1)
        self.expect(0,200,100,4)

    def test_idempotent(self):
        msg = self.create()
        self.assertEqual(self.box.transact(self.buyer,msg),1)
        self.assertEqual(self.box.transact(self.buyer,msg),1)
        with self.assertRaises(Problem):
            self.box.transact(self.buyer,{**msg,"amount":1})
        self.expect(188,12,100,1)

    def race(self, actor, requests):
        start=threading.Barrier(len(requests))
        def run(request):
            start.wait(3)
            try:
                return self.box.transact(actor, request)
            except Problem as problem:
                self.assertEqual(problem.status,409)
                return None
        with ThreadPoolExecutor(max_workers=len(requests)) as executor:
            return list(executor.map(run,requests))

    def test_concurrency(self):
        self.assertEqual(self.race(self.buyer,[self.create(50) for _ in range(10)]).count(1),1)
        self.assertEqual(self.race(self.helper,[self.data("accept",order=1) for _ in range(10)]).count(1),1)
        self.do(self.helper,"send")
        self.assertEqual(self.race(self.buyer,[self.data("receive",order=1) for _ in range(10)]).count(1),1)
        self.expect(150,0,150,4)

    def test_rollback_and_corruption(self):
        self.post()
        before=copy.deepcopy(self.box.state)
        with patch("ledger.verify", side_effect=Problem("模拟核验失败")), self.assertRaises(Problem):
            self.do(self.helper,"accept")
        self.assertEqual(self.box.state,before)
        for field, value in (("role","system"),("num",2),("after",[190,10,100]),("delta",[-12,0,12])):
            bad=copy.deepcopy(before)
            bad["events"][0][field]=value
            with self.assertRaises(Problem):
                verify(bad)


class ExampleTest(unittest.TestCase):
    def test_offline_no_call(self):
        with patch.dict(os.environ,{},clear=True), patch("server.build_opener") as opener:
            with self.assertRaises(Problem):
                Explainer().explain()
            opener.assert_not_called()

    def test_fixed_prompt_mock_only(self):
        with patch.dict(os.environ,SAIG_ENABLE_CLOUD="1",SAIG_API_KEY="mock-only"), patch("server.build_opener") as opener:
            response=MagicMock()
            response.read.return_value=json.dumps({"choices":[{"message":{"content":"占位解释"}}]}).encode()
            opener.return_value.open.return_value.__enter__.return_value=response
            ai=Explainer()
            self.assertEqual(ai.explain(),"占位解释")
            self.assertEqual(ai.explain(),"占位解释")
            opener.return_value.open.assert_called_once()
            request=opener.return_value.open.call_args.args[0]
            self.assertEqual(request.full_url,ENDPOINT)
            self.assertEqual(json.loads(request.data)["model"],MODEL)
            self.assertNotIn("TT0001",request.data.decode())
            self.assertIsNone(NoRedirect().redirect_request())

    def test_error_redacted(self):
        with patch.dict(os.environ,SAIG_ENABLE_CLOUD="1",SAIG_API_KEY="mock-only"), patch("server.build_opener",side_effect=Exception("sensitive")):
            with self.assertRaises(Problem) as e:
                Explainer().explain()
            self.assertNotIn("sensitive",str(e.exception))


if __name__=="__main__":
    unittest.main()
