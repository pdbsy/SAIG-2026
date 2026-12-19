"""Small bilingual ordering lexicon for checking model decisions and offline use."""
import re
import unicodedata

# Only fully recognized restaurant phrases can be passed on to the provider.
PHRASES = {
    "fish roe noodles":"鱼籽炸酱面","bean sauce noodles":"鱼籽炸酱面",
    "noodles":"炸酱面","noodle":"炸酱面","soy milk":"豆浆","soymilk":"豆浆",
    "braised eggs":"卤蛋","braised egg":"卤蛋","egg":"卤蛋","eggs":"卤蛋",
    "tomato and eggs":"番茄炒蛋","tomato and egg":"番茄炒蛋","tomato eggs":"番茄炒蛋",
    "main dishes":"主食","main dish":"主食","main course":"主食","mains":"主食","main":"主食",
    "side dishes":"小菜","side dish":"小菜","sides":"小菜","side":"小菜",
    "drinks":"饮品","drink":"饮品","beverages":"饮品","beverage":"饮品",
    "desserts":"甜品","dessert":"甜品","soup":"汤品","soups":"汤品",
    "to go":"打包","take away":"打包","takeaway":"打包","take out":"打包","takeout":"打包",
    "dine in":"堂食","eat here":"堂食","for here":"堂食",
    "sweet and sour":"想吃点酸甜的","sweet and tangy":"想吃点酸甜的","something":"点","surprise me":"推荐一道菜",
    "suggest a dish":"推荐一道菜","pick a dish":"推荐一道菜","recommend a dish":"推荐一道菜",
    "recommend":"推荐","suggest":"推荐","combo":"搭配","meal":"搭配","pair":"搭配",
    "my budget is":"预算","up to":"以内","under":"以内","within":"以内","budget":"预算",
    "yuan":"元","rmb":"元","cny":"元",
    "how much is":"多少钱","how much are":"多少钱","how much":"多少钱","price of":"价格",
    "what is in":"里面有什么食材","what's in":"里面有什么食材","ingredients":"什么食材",
    "what is this":"这个是什么","what is it":"这个是什么","what's this":"这个是什么",
    "what's it like":"这个味道怎么样","how does it taste":"这个味道怎么样",
    "what":"有什么","which":"有哪些","menu":"菜单","show me":"看看",
    "do you have":"有吗","are available":"还有吗","is available":"还有吗",
    "how many":"还有几份","are left":"库存","is left":"库存","left":"库存","in stock":"库存",
    "servings":"份","portions":"份","remaining":"库存","is it available":"它还有吗",
    "that one":"就这个","both":"这两样","one of each":"各一份","this":"这个","it":"它",
    "a":"一","an":"一","one":"一","two":"两","three":"三","four":"四","five":"五",
    "six":"六","seven":"七","eight":"八","nine":"九","ten":"十",
    "bowls of":"碗","bowl of":"碗","cup of":"杯","cups of":"杯","serving of":"份","servings of":"份",
    "and":"和","plus":"加","with":"和","no":"不要","without":"不要",
    "i'd like":"我想要","i would like":"我想要","i want":"我要","i will have":"我要","i'll have":"我要",
    "can i get":"来","can i have":"来","give me":"给我","order":"来","add":"加",
    "please":"","for":"","the":"","me":"","can you":"","available":"还有吗","hi":"你好","hello":"你好",
}


def normalize(text, menu):
    value=unicodedata.normalize('NFKC',text).lower().replace('’',"'").replace('&',' and ')
    value=re.sub(r'¥\s*(\d+(?:\.\d{1,2})?)',r'\1 yuan ',value)
    value=re.sub(r"[-,?!]|\.(?!\d)",' ',value)
    value=' '.join(value.split())
    phrases=PHRASES.copy()
    for item in menu.values():
        name=item.get('nameEn') or item['name']
        if name.isascii():
            alias=' '.join(name.lower().replace('&',' and ').replace('-',' ').split())
            if alias:
                phrases.setdefault(alias,item['name'])
    pattern=re.compile(r'(?:\d{1,3}(?:\.\d{1,2})?|'+
                       '|'.join(map(re.escape,sorted(phrases,key=len,reverse=True)))+r')(?= |$)')
    words=[]
    while value:
        match=pattern.match(value)
        if not match:
            return None
        term=match[0]
        words.append(phrases.get(term,term))
        value=value[match.end():].lstrip()
    return ''.join(words)

