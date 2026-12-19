"""Small nearest-neighbour classifier. Fits character TF-IDF prototypes offline."""
from collections import Counter
from functools import lru_cache
from math import log, sqrt
import re


# Conservative name cues for an offline shop. Match the finished dish, not
# a single ingredient (e.g. tomato soup, tomato noodles and tomato juice).
_DISH_TYPES = (
    ('饮品',r'酸梅汤|豆浆|奶茶|咖啡|果汁|汽水|可乐|牛奶|柠檬水|矿泉水|苏打水|奶昔|拿铁|茶|饮|汁|'
          r'\b(?:soy milk|milk|tea|coffee|latte|juice|soda|lemonade|drink|smoothie)'),
    ('甜品',r'蛋糕|布丁|双皮奶|果冻|冰淇淋|冰激凌|甜甜圈|甜汤|糖水|奶冻|冰粉|甜品|'
          r'\b(?:cakes?|pudding|ice cream|tart|dessert|jelly|mousse)'),
    ('主食',r'面条|面|米粉|河粉|米线|饭|粥|馄饨|水饺|煎饺|饺子|包子|馒头|汉堡|三明治|'
          r'\b(?:noodles?|rice|dumplings?|congee|pasta|sandwich|burger|ramen)'),
    ('汤品',r'汤|羹|浓汤|\b(?:soup|broth)'),
    ('小菜',r'卤蛋|茶叶蛋|炒蛋|土豆丝|鸡丁|肉丝|红烧肉|鸡翅|拍黄瓜|花生米|沙拉|泡菜|小菜|'
          r'\b(?:salad|pickles|braised egg)'),
)


def category_hint(dish):
    def guess(name):
        name=re.sub(r'\s*\([^()]*\)$','',name.lower()).strip()
        for group,pattern in _DISH_TYPES:
            if re.search('(?:'+pattern+r')$',name):
                return group
        if re.match('凉拌|清炒|蒜蓉|香拌|小炒',name):
            return '小菜'
        return None
    matches={guess(dish.get(k,'')) for k in ('name','nameEn')}-{None}
    return next(iter(matches)) if len(matches)==1 else None

SAMPLES = {
    "soy": "想喝点温热的|来点热乎的解渴|有点口渴想喝东西|有没有微甜的饮品|想喝点热乎的解解渴|甜甜的喝的",
    "tomato": "想吃点酸甜的|喜欢酸酸甜甜的家常菜|想要酸酸的|给我推荐一道下饭菜|我想吃炒菜",
    "noodle": "肚子很饿想吃饱|有什么能填饱肚子的|推荐一份管饱的主食|想来碗咸香的拌面|我想吃点扛饿的",
    "egg": "有没有配面的小吃|给我来个小菜|想吃点卤味|有点饿想垫垫肚子",
    "@ingredients": "这个里面有什么食材|这里面放了啥|这道菜用什么做的|它有啥配料|这个菜里有什么",
    "@overview": "这是什么菜|这个是什么|介绍一下这道菜|这道菜是啥呀",
    "@taste": "它吃起来啥口感|这个是什么口味|味道怎么样|这个味道如何",
    "@stock": "这个还剩几份|它还有吗|这道菜卖完了吗",
    "@price": "这个多少钱|这个怎么卖|它的价格多少",
}

def features(text):
    return Counter(text[i:i+n] for n in (1,2,3) for i in range(len(text)-n+1))

def vector(features, weights):
    v={k:v*weights[k] for k,v in features.items() if k in weights}
    norm=sqrt(sum(x*x for x in v.values())) or 1
    return {k:x/norm for k,x in v.items()}

@lru_cache(maxsize=4)
def fit(custom):
    examples=[(k,features(line)) for k,group in SAMPLES.items() for line in group.split('|')]
    for key,desc in custom:
        for tag in re.split('[、。 ,和]',desc):
            if len(tag)>=2:
                examples.extend((key,features(line)) for line in (tag,'想吃点'+tag+'的'))
    docs=Counter(f for _,v in examples for f in v)
    weights={f:(1+log((1+len(examples))/(1+n)))*len(f) for f,n in docs.items()}
    return weights,[(label,vector(v,weights)) for label,v in examples]

def predict(text,menu):
    custom=tuple((k,v['taste']) for k,v in menu.items() if v.get('taste'))
    weights,train=fit(custom)
    x=vector(features(text),weights)
    scores={}
    for label,y in train:
        if not label.startswith('@') and label not in menu:
            continue
        if not any(len(k)>1 and k in y for k in x):
            continue
        score=sum(v*y.get(k,0) for k,v in x.items())
        scores[label]=max(score,scores.get(label,0))
    ranked=sorted(scores,key=scores.get,reverse=True)
    if not ranked or scores[ranked[0]]<.32 or (len(ranked)>1 and scores[ranked[0]]-scores[ranked[1]]<.08):
        return None
    return ranked[0]
