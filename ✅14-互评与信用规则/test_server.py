import json
import os
import threading
import unittest
from datetime import timedelta
from unittest.mock import patch
from urllib.request import Request, urlopen
from urllib.error import HTTPError

import server


class CreditTests(unittest.TestCase):
    def setUp(self):
        self.ledger = server.Ledger()

    def profile(self, user="u-甲"):
        p = self.ledger.snapshot()["profiles"][user]
        return p["C"], p["B"], p["S"], p["rate"], p["score"]

    def test_hand_calculation_and_idempotence(self):
        self.assertEqual(self.profile(), (2, 1, 9, 66.7, 64.7))
        self.ledger.rate("184", "u-甲", 4)
        self.ledger.rate("184", "u-戊", 3)
        self.assertEqual(self.profile(), (3, 1, 12, 75.0, 70.5))
        self.assertIn("已存在", self.ledger.rate("184", "u-戊", 3))
        self.assertEqual(self.profile(), (3, 1, 12, 75.0, 70.5))
        with self.assertRaises(server.DemoError):
            self.ledger.rate("184", "u-戊", 5)

    def test_exact_sample_and_expected_risks(self):
        self.ledger.reset("full")
        state = self.ledger.snapshot()
        self.assertEqual(len({o["id"] for o in state["orders"]}), 200)
        self.assertEqual(state["counts"], dict(valid=181, breach=1, awaiting=1, cancelled=1, active=1, held=15))
        actual = {f["rule"]: f["orders"] for f in state["findings"]}
        expected = {"history":["161","162","163","164"],"pair": ["190", "191", "192"], "burst": ["193", "194", "195", "196", "197"],
                    "cycle": ["198", "199", "200"]}
        self.assertEqual(actual, expected)
        self.ledger.reset("full")
        self.assertEqual(state, self.ledger.snapshot())

    def test_interactive_staged_and_review(self):
        self.ledger.reset("staged")
        self.assertFalse(self.ledger.snapshot()["findings"])
        for rule, order_id, reviewer, stars, expected_count in [
            ("pair", "192", "u-P02", 4, 3),
            ("history", "164", "u-L01", 4, 4),
            ("burst", "197", "u-B06", 4, 5),
            ("cycle", "200", "u-C01", 4, 3),
        ]:
            self.ledger.rate(order_id, reviewer, stars)
            finding = next(f for f in self.ledger.snapshot()["findings"] if f["rule"] == rule)
            self.assertEqual(len(finding["orders"]), expected_count)
            self.assertTrue(all(o["effective"] == "held" for o in self.ledger.snapshot()["orders"] if o["id"] in finding["orders"]))
            self.ledger.review(finding["id"], "cleared")
            self.assertTrue(all(o["effective"] == "valid" for o in self.ledger.snapshot()["orders"] if o["id"] in finding["orders"]))
            self.ledger.review(finding["id"], "confirmed")
            self.assertTrue(all(o["effective"] == "confirmed" for o in self.ledger.snapshot()["orders"] if o["id"] in finding["orders"]))
        self.assertEqual(self.ledger.snapshot()["counts"]["confirmed"], 15)

    def test_review_changes_credit_and_keeps_evidence(self):
        self.ledger.reset("full")
        self.assertEqual(self.profile("u-P01"), (0, 0, 0, None, None))
        group = next(f for f in self.ledger.snapshot()["findings"] if f["rule"] == "pair")
        self.ledger.review(group["id"], "cleared")
        self.assertEqual(self.profile("u-P01"), (3, 0, 12, 100.0, 94.0))
        self.assertEqual(self.ledger.snapshot()["findings"][0]["decision"], "cleared")
        self.ledger.review(group["id"], "confirmed")
        self.assertEqual(self.profile("u-P01"), (0, 0, 0, None, None))

    def test_window_boundaries(self):
        for rule, first_id, last_id, window in [
            ("pair", "190", "192", timedelta(days=7)),
            ("burst", "193", "197", timedelta(minutes=10)),
            ("cycle", "198", "200", timedelta(hours=24)),
        ]:
            for offset, expected in [(-1, True), (0, True), (1, False)]:
                with self.subTest(rule=rule, offset=offset):
                    self.ledger.reset("full")
                    first = self.ledger.find(first_id)
                    last = self.ledger.find(last_id)
                    end = server.complete_time(first) + window + timedelta(seconds=offset)
                    for value in last["ratings"].values():
                        value["at"] = server.stamp(end)
                    result = [f for f in server.detect(self.ledger.orders) if f["rule"] == rule]
                    self.assertEqual(bool(result), expected)

    def test_invalid_requests_and_no_denominator(self):
        for args in [("188", "u-E05", 4), ("189", "u-E07", 4), ("184", "u-N01", 3),
                     ("184", "u-戊", 0), ("184", "u-戊", 6), ("184", "u-戊", True)]:
            with self.subTest(args=args), self.assertRaises(server.DemoError):
                self.ledger.rate(*args)
        self.assertEqual(self.profile("u-丁"), (0, 0, 0, None, None))
        self.assertEqual(self.profile("u-E05"), (0, 0, 0, None, None))
        self.assertEqual(self.profile(), (2, 1, 9, 66.7, 64.7))

    def test_cloud_public_only(self):
        with patch.dict(os.environ, {"SAIG_ENABLE_CLOUD":"0"}), patch("server.urlopen") as call:
            with self.assertRaises(server.DemoError):
                server.explain_cloud("score")
            call.assert_not_called()
        payload = server.cloud_payload("score")
        self.assertEqual(payload["messages"][1]["content"], server.FAQ["score"][0])
        content = json.dumps(payload, ensure_ascii=False)
        for value in ["u-甲", "u-P02", "64.7", "70.5", "185", "192"]:
            self.assertNotIn(value, content)
        with self.assertRaises(server.DemoError):
            server.cloud_payload("同学甲")

    def test_long_history_concentration_and_lower_bound(self):
        from copy import deepcopy
        sample = self.ledger.orders
        long_pair = deepcopy(sample[160:164])
        self.assertEqual(server.detect(long_pair)[0]["rule"], "history")
        self.assertEqual(server.detect(long_pair[:3]), [])
        self.assertEqual(server.detect(sample[164:180]), [])
        rows = long_pair[:3]
        for n in range(3, 6):
            item = deepcopy(long_pair[-1])
            item["id"] = f"X{n}"
            for rating in item["ratings"].values():
                rating["at"] = server.stamp(server.when(rating["at"]) + n*server.DAY*40)
            rows.append(item)
        extra = deepcopy(sample[168:172] + sample[174:178])
        for o in extra:
            o["requester"] = o["requester"].replace("D","L")
            o["ratings"] = {k.replace("D","L"):v for k,v in o["ratings"].items()}
        self.assertEqual(server.detect(rows+extra)[0]["totals"], {"u-L01":10,"u-L02":10})
        one_more = deepcopy(extra[0])
        one_more["id"] = "extra"
        self.assertEqual(server.detect(rows+extra+[one_more]), [])
        rows[-1]["ratings"]["u-L01"]["stars"] = 3
        self.assertEqual(server.detect(rows+extra), [])

    def test_evidence_requires_two_sides(self):
        items = self.ledger.orders[189:192]
        self.assertEqual(server.detect(items)[0]["rule"], "pair")
        items[0]["ratings"]["u-P01"]["stars"] = 5
        self.assertEqual(server.detect(items)[0]["rule"], "pair")
        items[1]["ratings"]["u-P01"]["stars"] = 3
        self.assertFalse(server.detect(items))

    def test_round_half_up(self):
        self.assertEqual(server.rounded(5, 4), 1.3)
        self.assertEqual(server.rounded(650, 10), 65.0)


class HttpTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.http = server.LocalServer(("127.0.0.1", 0), server.Handler)
        cls.base = f"http://127.0.0.1:{cls.http.server_address[1]}"
        cls.thread = threading.Thread(target=cls.http.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown()
        cls.http.server_close()
        cls.thread.join()

    def setUp(self):
        self.session = None
        self.start = self.admin_login()
        self.session = self.start["session"]

    def admin_login(self, room=None):
        headers = {"X-SAIG14-View": "00", "X-SAIG14-Review-Code": self.http.review_code}
        if room:
            headers["X-SAIG14-Room"] = room
        return self.request("/api/session", {}, headers)

    def test_admin_access_code_and_logout(self):
        self.assertIn("我的互助", self.request("/"))
        self.session = None
        personal = self.request("/api/session", {})
        self.assertEqual(personal["state"]["code"], "01")
        self.session = personal["session"]
        for supplied in ("", "incorrect"):
            self.denied("/api/session", {}, 403, {"X-SAIG14-View": "00",
                "X-SAIG14-Review-Code": supplied, "X-SAIG14-Room": personal["room"]})
        self.denied("/api/review", {"finding_id": "fake", "decision": "confirmed"})
        admin = self.admin_login(personal["room"])
        self.session = admin["session"]
        self.assertIn("findings", self.request("/api/state"))
        self.request("/api/logout", {})
        self.denied("/api/state", code=403)
        self.session = personal["session"]
        self.assertIn("profile", self.request("/api/state"))
        affected = self.request("/api/session", {}, {"X-SAIG14-View": "03",
            "X-SAIG14-Room": personal["room"]})["state"]
        self.assertEqual(set(affected), {"profile", "orders", "code", "rule_version"})
        self.assertTrue(any(row["effective"] == "excluded" for row in affected["orders"]))
        for row in affected["orders"] + affected["profile"]["entries"]:
            self.assertNotIn(row["effective"], ("held", "confirmed"))
            self.assertNotIn("findings", row)


    def request(self, path, body=None, headers=None):
        kwargs = {"headers": {"X-SAIG14-Session": self.session} if self.session else {}}
        if body is not None:
            kwargs["data"] = json.dumps(body).encode()
            kwargs["headers"].update({"Content-Type": "application/json"})
        kwargs["headers"].update(headers or {})
        try:
            with urlopen(Request(self.base+path, **kwargs), timeout=5) as response:
                raw = response.read()
                if response.headers.get_content_type() == "application/json":
                    return json.loads(raw)
                return raw.decode()
        except HTTPError as error:
            error.close()
            raise

    def denied(self, path, body=None, code=400, headers=None):
        with self.assertRaises(HTTPError) as exc:
            self.request(path, body, headers)
        self.assertEqual(exc.exception.code, code)

    @staticmethod
    def rating(state, order_id, stars):
        item = next(o for o in state["orders"] if o["id"] == order_id)
        return {"order_id": order_id, **item["turn"], "stars": stars}

    def test_local_ui_routes_and_mutation(self):
        self.assertIn("我的互助", self.request("/"))
        self.assertIn("renderDetail", self.request("/app.js"))
        self.assertIn("@media", self.request("/style.css"))
        self.assertIn("互评", self.request("/guide"))
        self.assertIn("履约率", self.request("/rules"))
        self.request("/api/reset", {"mode": "start"})
        state = self.request("/api/state")
        self.assertEqual(len(state["orders"]), 200)
        state = self.request("/api/rate", self.rating(state,"184",4))["state"]
        body = self.rating(state, "184", 3)
        data = self.request("/api/rate", body)
        self.assertEqual(data["state"]["profiles"]["u-甲"]["score"], 70.5)
        self.denied("/api/rate", body)
        self.denied("/api/rate", {**body, "stars": 4})
        self.denied("/api/reset", {"mode": "start"}, 403, {"Origin": "http://example.invalid"})
        self.denied("/api/cloud", {"question_id": "score", "score": 70.5})
        self.denied("/export", code=404)

    def test_turn_permissions_and_dual_rating(self):
        state = self.request("/api/replay", {"order_id": "184"})["state"]
        body = self.rating(state, "184", 4)
        self.assertEqual((body["reviewer"], body["target"]), ("u-甲", "u-戊"))
        for patch_fields in [{"reviewer": "u-N01"}, {"target": "u-甲"}, {"target": "u-乙"},
                             {"reviewer": "u-戊", "target": "u-甲"}, {"permit": "old"},
                             {"order_id": "187"}, {"order_id": "188"}, {"order_id": "189"}]:
            with self.subTest(fields=patch_fields):
                self.denied("/api/rate", {**body, **patch_fields})
        state = self.request("/api/rate", body)["state"]
        self.assertEqual(state["profiles"]["u-甲"]["score"], 64.7)
        self.assertIsNone(state["profiles"]["u-戊"]["score"])
        self.assertNotIn("stars", state["orders"][183]["ratings"]["u-甲"])
        self.assertIsNone(state["profiles"]["u-戊"]["entries"][0]["received"])
        self.assertNotIn("星", state["audit"][-1]["detail"])
        self.denied("/api/rate", body)
        last = self.rating(state, "184", 3)
        self.assertEqual((last["reviewer"], last["target"]), ("u-戊", "u-甲"))
        state = self.request("/api/rate", last)["state"]
        self.assertEqual(state["profiles"]["u-甲"]["score"], 70.5)
        self.assertEqual(state["profiles"]["u-戊"]["score"], 94.0)
        self.assertEqual(state["orders"][183]["ratings"]["u-甲"]["stars"], 4)
        self.assertEqual(state["profiles"]["u-戊"]["entries"][0]["received"], 4)
        self.assertNotIn("turn", state["orders"][183])

    def test_replay_anomalies_preserves_normal_history(self):
        state = self.request("/api/rate", self.rating(self.start["state"],"184",4))["state"]
        self.request("/api/rate", self.rating(state,"184",3))
        state = self.request("/api/stage", {})["state"]
        self.assertEqual(state["profiles"]["u-甲"]["score"], 70.5)
        self.assertEqual(state["findings"], [])
        self.assertEqual([o["id"] for o in state["orders"] if "turn" in o], ["164","187", "192", "197", "200"])

    def test_session_isolation_and_expired_turns(self):
        first = self.session
        body = self.rating(self.start["state"], "184", 3)
        self.session = None
        self.denied("/api/state", code=403)
        self.denied("/api/rate", body, 403)
        self.session = self.admin_login()["session"]
        self.denied("/api/rate", body)
        self.denied("/api/state", code=403, headers={"Origin":"https://example.invalid"})
        self.denied("/api/state", code=403, headers={"Host":"other.invalid"})
        second = self.session
        self.session = first
        self.request("/api/rate", body)
        self.session = second
        self.assertEqual(self.request("/api/state")["profiles"]["u-甲"]["score"], 64.7)
        old = self.rating(self.request("/api/state"), "184", 3)
        self.request("/api/reset", {"mode":"start"})
        self.denied("/api/rate", old)

    def test_wrong_rating_recovery_and_preserve_other_groups(self):
        other = next(f for f in self.start["state"]["findings"] if f["rule"] == "cycle")
        self.request("/api/review", {"finding_id":other["id"], "decision":"confirmed"})
        state = self.request("/api/replay", {"order_id":"192"})["state"]
        state = self.request("/api/rate", self.rating(state, "192", 3))["state"]
        self.assertEqual([f["rule"] for f in state["findings"]], ["history","burst","cycle"])
        state = self.request("/api/replay", {"order_id":"192"})["state"]
        state = self.request("/api/rate", self.rating(state, "192", 5))["state"]
        self.assertEqual([f["decision"] for f in state["findings"]], ["pending","pending","pending","confirmed"])
        self.denied("/api/replay", {"order_id":"189"})

    def test_numbered_views_and_scope(self):
        admin = self.session
        for path in ["/00","/01","/02","/60","/rule"]:
            self.assertIn("同行",self.request(path))
        self.denied("/61",code=404)
        public = self.request("/api/rules")
        self.assertEqual(set(public), {"rules","faq","cloud_enabled"})
        def login(code):
            return self.request("/api/session", {}, {"X-SAIG14-View":code,"X-SAIG14-Room":self.start["room"]})
        a, b = login("01"), login("02")
        self.assertEqual(len(a["state"]["orders"]),4)
        self.assertEqual(len(b["state"]["orders"]),1)
        self.assertNotIn("profiles",a["state"])
        self.assertNotIn("findings",a["state"])
        self.session = b["session"]
        first = self.rating(a["state"], "184", 4)
        second = self.rating(b["state"], "184", 3)
        self.denied("/api/rate",first)
        self.denied("/api/reset",{"mode":"start"})
        self.denied("/api/review",{"finding_id":self.start["state"]["findings"][0]["id"],"decision":"cleared"})
        self.request("/api/rate",second)
        self.session = a["session"]
        interim = self.request("/api/state")
        self.assertIsNone(interim["profile"]["entries"][-1]["received"])
        self.assertTrue(interim["orders"][-1]["other_submitted"])
        self.assertNotIn("ratings", interim["orders"][-1])
        final = self.request("/api/rate",first)["state"]
        self.assertEqual(final["profile"]["score"],70.5)
        self.session = b["session"]
        self.assertEqual(self.request("/api/state")["profile"]["score"],94.0)
        self.session = admin
        self.assertEqual(self.request("/api/state")["profiles"]["u-甲"]["score"],70.5)
        self.session = login("rule")["session"]
        self.assertEqual(self.request("/api/state"),public)
        self.denied("/api/stage",{})

    def test_cloud_rejects_freeform_input_and_extra_fields(self):
        with patch("server.urlopen") as transport:
            self.denied("/api/cloud", {"question_id": "我的成绩"})
            self.denied("/api/cloud", {"question_id":"score", "order_id":"184"})
            self.denied("/api/cloud", {"question_id":"score", "orders":[]})
            transport.assert_not_called()


if __name__ == "__main__":
    unittest.main(verbosity=2)
