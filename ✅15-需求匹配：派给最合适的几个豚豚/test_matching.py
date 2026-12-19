import unittest
from unittest.mock import patch

from matching import CANDIDATES, Dispatch, EXAMPLES, parse_text, public_candidates, public_ranking, rank_candidates, replay, simulate
from server import checked_request, parse_request


class MatchingTest(unittest.TestCase):
    def setUp(self):
        self.request = parse_text(EXAMPLES[0][0])

    def test_parse(self):
        self.assertEqual(self.request["start"], "14:00")
        self.assertEqual(self.request["end"], "14:20")
        self.assertFalse(self.request["missing"])
        self.assertEqual(parse_text("下午帮我取书")["missing"], ["地点", "开始时间", "结束时间"])
        self.assertEqual(parse_text("A区 搬运 14:30-13:30")["missing"], ["结束时间"])
        self.assertIn("地点", parse_text("A区或B区取书 下午两点半小时")["missing"])

    def test_rank(self):
        ranked, excluded = rank_candidates(self.request)
        self.assertEqual(len(ranked) + len(excluded), 20)
        self.assertEqual(ranked, sorted(ranked, key=lambda c: (-c["score"], c["distance"], c["id"])))
        for c in ranked:
            self.assertAlmostEqual(c["score"], sum(c["parts"].values()), places=2)
            self.assertTrue(0 <= c["score"] <= 100)
            self.assertLessEqual(c["start"], "14:00")
            self.assertGreaterEqual(c["end"], "14:20")

    def test_public_matching_does_not_expose_private_scores(self):
        ranked, _ = rank_candidates(self.request)
        public = public_ranking(ranked)
        self.assertEqual([c["id"] for c in public], [c["id"] for c in ranked])
        dispatch = Dispatch(self.request)
        simulate(dispatch)
        for item in [public, public_candidates(), dispatch.snapshot(), replay()]:
            def check(value):
                if isinstance(value, dict):
                    self.assertFalse({"credit", "parts", "score", "valid_count", "rule_version"} & value.keys())
                    for child in value.values():
                        check(child)
                elif isinstance(value, list):
                    for child in value:
                        check(child)
                elif isinstance(value, str):
                    self.assertNotRegex(value, r"信用[ ]*\d")
            check(item)

    def test_spoken_minute_ranges(self):
        for words, start, end in [
            ("下午一点到一点二十", "13:00", "13:20"),
            ("午后两点零五到两点三十五", "14:05", "14:35"),
            ("上午十一点四十五至十二点", "11:45", "12:00"),
            ("中午十二点一刻到一点零五", "12:15", "13:05"),
            ("下午1点05到1点25", "13:05", "13:25"),
            ("下午一点二十分钟", "13:00", "13:20"),
            ("下午两点半到三点零五分", "14:30", "15:05"),
            ("下午两点四十五前，约三十分钟", "14:15", "14:45"),
        ]:
            with self.subTest(words=words):
                fields = parse_text("图书馆" + words + "借一支笔")
                self.assertEqual((fields["start"], fields["end"]), (start, end))
                self.assertEqual(fields["category"], "借物")
                self.assertFalse(fields["missing"] or fields["blocked"])
        self.assertTrue(parse_text("图书馆下午一点到一点六十借书")["blocked"])

    def test_meal_expressions_and_quantities(self):
        for phrase in ("取午餐", "带份午饭", "拿一份早餐", "捎两份晚饭", "取一下我的工作餐",
                       "打包一份盒饭", "帮我把午餐拿来", "代领晚餐", "取餐", "去拿便当"):
            with self.subTest(phrase=phrase):
                parsed = parse_text(f"麻烦中午十二点去食堂{phrase}，十五分钟，最多8积分")
                self.assertEqual((parsed["category"],parsed["zone"],parsed["budget"]), ("取物","B区",8))
                self.assertEqual((parsed["start"],parsed["end"]), ("12:00","12:15"))
                self.assertTrue(Dispatch(parsed).ranked)
        p = parse_text("中午十二点一份午餐帮忙取一下，食堂，20分钟")
        self.assertEqual((p["start"],p["end"],p["category"]), ("12:00","12:20","取物"))

    def test_unsupported_dates_and_negated_meals(self):
        for text in ("明天上午9:00到9:30，体育馆帮我搬椅子", "明早九点食堂帮我拿早饭，20分钟",
                     "星期五下午两点到两点二十去食堂取午餐", "明晚六点食堂带饭，半小时",
                     "中午十二点去食堂取午餐，十五分钟，不派单", "食堂不要帮我取午饭，12:00-12:15",
                     "请勿代我取午餐，食堂12:00-12:15", "食堂12:00-12:15，我没有同意发布取餐"):
            with self.subTest(text=text):
                self.assertTrue(parse_text(text)["blocked"])
                with self.assertRaises(ValueError):
                    checked_request({**self.request, "text": text})
        self.assertFalse(parse_text("今天中午十二点食堂取午餐，15分钟，不超过8元")["blocked"])

    def test_expand_only_after_all_resolved_and_stop_on_accept(self):
        dispatch = Dispatch(self.request)
        first = dispatch.rounds[0]["invitees"]
        self.assertEqual(len(first), 3)
        dispatch.respond(1, first[0]["id"], "reject")
        self.assertEqual(len(dispatch.rounds), 1)
        with self.assertRaises(ValueError):
            dispatch.respond(1, first[0]["id"], "accept")
        dispatch.respond(1, "all", "timeout")
        self.assertEqual(len(dispatch.rounds), 2)
        second = dispatch.rounds[1]["invitees"]
        self.assertFalse({c["id"] for c in first} & {c["id"] for c in second})
        with self.assertRaises(ValueError):
            dispatch.respond(1, first[1]["id"], "accept")
        dispatch.respond(2, second[0]["id"], "accept")
        self.assertEqual(dispatch.status, "accepted")
        self.assertEqual(dispatch.accepted, second[0]["id"])
        self.assertTrue(all(c["response"] == "cancelled" for c in second[1:]))
        with self.assertRaises(ValueError):
            dispatch.respond(2, "all", "reject")
        self.assertEqual(len(dispatch.rounds), 2)

    def test_failure(self):
        dispatch = Dispatch(self.request)
        while dispatch.status == "pending":
            dispatch.respond(len(dispatch.rounds), "all", "reject")
        self.assertEqual(dispatch.status, "failed")
        ids = [c["id"] for r in dispatch.rounds for c in r["invitees"]]
        self.assertEqual(len(ids), len(set(ids)))
        self.assertEqual(len(ids), len(dispatch.ranked))
        self.assertTrue(all(len(r["invitees"]) <= 3 for r in dispatch.rounds))
        empty = Dispatch({**self.request, "start": "00:00", "end": "00:20"})
        self.assertEqual(empty.status, "failed")
        self.assertEqual(empty.rounds, [])
        with self.assertRaises(ValueError):
            Dispatch(parse_text("下午帮我取书"))

    def test_replay(self):
        report = replay()
        self.assertEqual(report, replay())
        self.assertEqual(report["success"], 10)
        self.assertEqual(report["parse_correct"], 10)
        self.assertEqual(report["average"], 1.1)
        self.assertEqual(report["max_invitees"], 3)
        for r in report["results"]:
            all_ids = [c["id"] for rd in r["rounds"] for c in rd["invitees"]]
            self.assertEqual(len(all_ids), len(set(all_ids)))
            self.assertTrue(all(len(rd["invitees"]) <= 3 for rd in r["rounds"]))

    def test_new_requests_outside_replay(self):
        samples = [
            ("下午三点前，在食堂帮忙取餐，约二十分钟，500米以内，预算五元，只找高意愿的",
             "B区", "14:40", "15:00", 500, 5, True),
            ("十点一刻在图书馆取书，30分钟，八元以内", "A区", "10:15", "10:45", None, 8, False),
            ("宿舍下午两点半到三点，借伞，100米内，预算10元", "E区", "14:30", "15:00", 100, 10, False),
            ("帮我在教学楼搬箱子 13:00–13:15，半公里内", "F区", "13:00", "13:15", 500, None, False),
            ("南门 10:00-10:20 代取包裹，六百米内", "G区", "10:00", "10:20", 600, None, False),
            ("东门 11:30-12:00 借充电宝，800米内", "H区", "11:30", "12:00", 800, None, False),
            ("14:00-14:30 快递柜取件，300米，免费", "C区", "14:00", "14:30", 300, 0, False),
            ("体育场下午四点半借雨伞，半小时，只找高意愿的", "D区", "16:30", "17:00", None, None, True),
            ("图书室 09:00到09:30，帮忙打印，十元以内", "A区", "09:00", "09:30", None, 10, False),
            ("中午十二点宿舍取书，十五分钟，限四百米以内", "E区", "12:00", "12:15", 400, None, False),
            ("图书馆下午两点取书，十分钟，预算1积分", "A区", "14:00", "14:10", None, 1, False),
            ("11:00至11:15去食堂取饭，半公里内，最多8元", "B区", "11:00", "11:15", 500, 8, False),
        ]
        offers = {c["id"]: c for c in CANDIDATES}
        for text, zone, start, end, radius, budget, high in samples:
            with self.subTest(text=text):
                result = parse_text(text)
                self.assertFalse(result["blocked"] or result["missing"])
                for key, expected in zip(("zone", "start", "end", "radius", "budget", "priority"),
                                         (zone, start, end, radius, budget, high)):
                    self.assertEqual(result[key], expected)
                order = Dispatch(checked_request({**result, "text": text}))
                self.assertTrue(order.ranked)
                for person in order.ranked:
                    self.assertGreaterEqual(offers[person["id"]]["willingness"][result["category"]],
                                            2 if high else 1)
                    self.assertLessEqual(person["start"], start)
                    self.assertGreaterEqual(person["end"], end)
                    if radius is not None:
                        self.assertLessEqual(person["distance"], radius)
                    if budget is not None:
                        self.assertLessEqual(person["ask"], budget)
                simulate(order)
                self.assertEqual(order.status, "failed" if budget == 1 else "accepted")
                invited = [p for rd in order.rounds for p in rd["invitees"]]
                self.assertEqual(len({p["id"] for p in invited}), len(invited))
                self.assertTrue(all(0 < len(rd["invitees"]) <= 3 for rd in order.rounds))
                self.assertEqual(sum(p["response"] == "accept" for p in invited), int(bool(order.accepted)))

    def test_no_empty_rounds(self):
        for text in ("夜里21:00-21:30，在球场搬桌子", "图书馆 13:00-13:30 加急取件，距离1米以内",
                     "操场 13:00-13:30 抬箱子，预算0积分，100米内"):
            with self.subTest(text=text):
                order = Dispatch(parse_text(text))
                self.assertEqual((order.status, order.rounds), ("failed", []))
                with self.assertRaises(ValueError):
                    simulate(order)

    def test_explicit_refusal_and_conflicts(self):
        for suffix in ("我不同意发布", "拒绝派单", "不要联系", "不愿意", "预算-5元",
                       "截止14:10", "预算五元或十元", "仅限500米或200米", "明天", "不要再派"):
            text = "下午两点图书馆取书，20分钟，" + suffix
            with self.subTest(text=text):
                self.assertTrue(parse_text(text)["blocked"])
                with self.assertRaises(ValueError):
                    checked_request({**self.request, "text": text, "blocked": False})
        self.assertFalse(parse_text("下午两点图书馆取书，20分钟，不要找不愿意的人")["blocked"])

    def test_enforced_bounds(self):
        text = "15:00至15:30去食堂取餐，最晚16:00，不超过0.3公里，金额上限4.50元，只找高意愿"
        result = parse_text(text)
        self.assertEqual((result["budget"], result["radius"], result["deadline"]), (4.5, 300, "16:00"))
        checked_request({**result, "text": text})
        for key, value in (("radius", 301), ("radius", ""), ("deadline", "16:01"), ("budget", 5),
                           ("budget", -1), ("priority", False), ("end", "17:00")):
            with self.subTest(key=key), self.assertRaises(ValueError):
                checked_request({**result, "text": text, key: value})

    def test_replay_cannot_substitute_answers(self):
        with patch("matching.EXAMPLES", [("下午帮我取书", "取物", "A区", "14:00", "14:30")]):
            report = replay()
            self.assertEqual((report["success"], report["failed"], report["average"]), (0, 1, 8))
            self.assertEqual(report["results"][0]["rounds"], [])

    def test_cloud_only_after_explicit_consent_using_stub(self):
        with patch("server.cloud_parse") as cloud:
            text = "下午三点前食堂取餐，约二十分钟，最多五元"
            with self.assertRaises(ValueError):
                parse_request({"text": text})
            with self.assertRaises(ValueError):
                parse_request({"text": text, "mode": "local", "synthetic_confirmed": True})
            with self.assertRaises(ValueError):
                parse_request({"text": text, "mode": "cloud"})
            parse_request({"text": text + "，不同意", "mode": "cloud", "synthetic_confirmed": True})
            cloud.assert_not_called()
            cloud.return_value = {"category": "借物", "zone": "C区", "start": "15:00", "end": "15:20"}
            result = parse_request({"text": text, "synthetic_confirmed": True})
            self.assertEqual((result["end"], result["zone"], result["budget"]), ("15:00", "B区", 5))
            cloud.assert_called_once_with(text)


if __name__ == "__main__":
    unittest.main()
