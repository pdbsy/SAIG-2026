"""Independent fictional prompts. Expected quantities, unit prices and totals are hand keyed."""
DAY = "2026-12-18"
ROWS = [
    ("今天卖了八碗炸酱面，每碗十五块。", "鱼籽炸酱面", "income", "8", "碗", 1500, 12000),
    ("买了五斤面条，一共花了二十块钱。", "鲜面条", "expense", "5", "斤", 400, 2000),
    ("卖出六碗炸酱面，一碗十八元。", "鱼籽炸酱面", "income", "6", "碗", 1800, 10800),
    ("今天买了十斤面条，每斤三块钱。", "鲜面条", "expense", "10", "斤", 300, 3000),
    ("豆浆卖了二十一杯，一共收了八十四元。", "豆浆", "income", "21", "杯", 400, 8400),
    ("进了三斤黄豆，一斤四块五。", "黄豆", "expense", "3", "斤", 450, 1350),
    ("今天卖了十二杯豆浆，每杯五块钱。", "豆浆", "income", "12", "杯", 500, 6000),
    ("买了两公斤黄豆，每公斤九块钱。", "黄豆", "expense", "2", "千克", 900, 1800),
    ("今天豆浆卖了十六杯，一杯四块五。", "豆浆", "income", "16", "杯", 450, 7200),
    ("今天进了半斤黄豆，总价三元。", "黄豆", "expense", "0.5", "斤", 600, 300),
]
CHECKS = [
    {"id": i, "text": text, "expected": {"day": DAY, "product": item, "direction": kind,
        "quantity": qty, "unit": unit, "unit_cents": price, "total_cents": total}}
    for i, (text, item, kind, qty, unit, price, total) in enumerate(ROWS, 1)
]
