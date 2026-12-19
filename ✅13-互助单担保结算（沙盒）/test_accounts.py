"""编号与互助单的账目、权限及锁定情况。"""
import unittest
from uuid import uuid4
from ledger import Problem, Sandbox, TASKS, verify


class NumberedAccounts(unittest.TestCase):
    def setUp(self):
        self.now = 1700000000000
        self.box = Sandbox(lambda: self.now)
        self.keys = {i:self.box.switch(None, i, self.box.review_code if i=="00" else None) for i in ('00', '01', '02', '03')}

    def state(self, actor='00'):
        return self.box.snapshot(self.keys[actor])

    def send(self, who, action, **args):
        msg = dict(version=self.box.state['version'], key=uuid4().hex, action=action, **args)
        return self.box.transact(self.keys[who], msg)

    def post(self, who, amount, wait=180):
        return self.send(who, 'create', amount=amount, wait=wait, task=TASKS[0])

    def test_console_sees_owner_order_and_reason(self):
        one=self.post('01',14)
        two=self.post('02',35)
        self.post('01',8)
        self.send('03','accept',order=one)
        self.send('03','dispute',order=one,reason='交接地点有误')
        data=self.state()
        self.assertNotIn('00',data['accounts'])
        self.assertEqual(data['accounts']['01']['locked'],22)
        self.assertEqual(data['accounts']['02']['locked'],35)
        self.assertEqual(data['accounts']['03']['locked'],0)
        self.assertEqual(data['orders'][0]['buyer'],'01')
        self.assertEqual(data['orders'][0]['helper'],'03')
        self.assertEqual(data['orders'][0]['status'],'review')
        self.send('00','refund',order=one)
        self.send('01','accept',order=two)
        self.send('01','send',order=two)
        self.send('02','receive',order=two)
        wallets=self.state()['accounts']
        self.assertEqual((wallets['01']['available'],wallets['01']['locked'],wallets['01']['used']),(227,8,22))
        self.assertEqual((wallets['02']['available'],wallets['02']['locked'],wallets['02']['used']),(65,0,35))
        self.assertEqual(sum(v['available']+v['locked'] for v in wallets.values()),400)
        verify(self.box.state)

    def test_console_cannot_trade_people_cannot_self_deal_or_take_over(self):
        with self.assertRaises(Problem):
            self.post('00',1)
        self.post('02',20)
        for user in ['00','02']:
            with self.assertRaises(Problem):
                self.send(user,'accept',order=1)
        self.send('03','accept',order=1)
        for user, action in [('01','send'),('01','dispute'),('02','send'),('00','send')]:
            with self.assertRaises(Problem):
                self.send(user,action,order=1)
        self.send('03','send',order=1)
        for user in ['01','03','00']:
            with self.assertRaises(Problem):
                self.send(user,'receive',order=1)
        self.send('02','dispute',order=1,reason='收到的物品与约定不符')
        for user in ['01','02','03']:
            with self.assertRaises(Problem):
                self.send(user,'refund',order=1)
        self.send('00','release',order=1)
        self.assertEqual(self.state('03')['accounts']['03']['available'],120)
        self.assertEqual(self.state()['accounts']['02']['locked'],0)

    def test_separate_daily_limits_and_expiry(self):
        self.send('00','rules',single=20,daily=20)
        self.post('01',20,30)
        self.post('02',20,180)
        with self.assertRaises(Problem):
            self.post('01',1)
        self.now+=30000
        data=self.state()
        self.assertEqual(data['accounts']['01']['locked'],0)
        self.assertEqual(data['accounts']['02']['locked'],20)
        self.assertEqual(data['accounts']['01']['dayLeft'],0)
        self.assertEqual(data['accounts']['03']['dayLeft'],20)

    def test_reciprocal_jobs_do_not_consume_other_holds(self):
        first = self.post('03', 14)
        second = self.post('03', 9)
        reverse = self.post('01', 11)
        for order, helper in [(first, '01'), (second, '02'), (reverse, '03')]:
            self.send(helper, 'accept', order=order)
            self.send(helper, 'send', order=order)
        self.send('01', 'receive', order=reverse)
        person = self.state()['accounts']['03']
        self.assertEqual((person['available'], person['locked'], person['used']), (88, 23, 23))
        self.send('03', 'receive', order=first)
        person = self.state()['accounts']['03']
        self.assertEqual((person['available'], person['locked'], person['used']), (88, 9, 23))
        self.send('03', 'dispute', order=second, reason='收到的物品与约定不符')
        self.send('00', 'refund', order=second)
        with self.assertRaises(Problem):
            self.send('00', 'release', order=second)
        people = self.state()['accounts']
        self.assertEqual([people[i]['available'] for i in ('01', '02', '03')], [203, 100, 97])
        self.assertEqual(sum(a['locked'] for a in people.values()), 0)
        self.assertEqual(people['03']['dayLeft'], 77)

    def test_invalid_number_rejected_and_same_id_shared(self):
        self.post('03',15)
        new=self.box.switch(None,'03')
        self.assertEqual(self.box.snapshot(new)['accounts']['03']['locked'],15)
        for invalid in ['0','000','1','-1','100','3A',' 01',1,None]:
            with self.assertRaises(Problem):
                self.box.switch(None,invalid)

    def test_review_code_and_revocation(self):
        ordinary = self.keys['01']
        for code in (None, '', 'incorrect', '中文'):
            with self.assertRaises(Problem) as error:
                self.box.switch(ordinary, '00', code)
            self.assertEqual(error.exception.status, 403)
        self.assertEqual(self.box.role(ordinary), '01')
        review = self.box.switch(None, '00', self.box.review_code)
        self.assertEqual(self.box.role(review), '00')
        self.box.logout(review)
        with self.assertRaises(Problem):
            self.box.snapshot(review)
        self.assertNotEqual(Sandbox().review_code, self.box.review_code)

    def test_dispute_detail_visible_only_to_participants_and_reviewer(self):
        order = self.post('01', 12)
        self.send('02', 'accept', order=order)
        self.send('01', 'dispute', order=order, reason='收到的物品与约定不符')
        for actor in ('01', '02', '00'):
            self.assertEqual(self.state(actor)['events'][-1]['reason'], '收到的物品与约定不符')
        self.assertEqual(self.state('03')['events'][-1]['reason'], '争议详情仅当事人可见')
