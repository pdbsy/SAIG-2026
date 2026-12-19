"""Public-source historical catalogue. English text is a project translation."""
from dataclasses import dataclass

SOURCES = {
    "S1": ("巴公房子复活记", "武汉市人民政府门户网站（转载长江日报）", "2022-05-25", "https://www.wuhan.gov.cn/sy/whyw/202205/t20220525_1976737.shtml"),
    "S2": ("江岸区文物保护单位名录", "江岸区文化和旅游局", "2025-10-31", "https://www.jiangan.gov.cn/jaxxw/zfxxgk/fdzdgk/shgysy_41394/ggwhtyly/ggwhtyfw/202312/t20231215_2320835.shtml"),
    "S3": ("武汉市新增6处省级文物保护单位", "武汉市文化和旅游局", "2021-12-27", "https://wlj.wuhan.gov.cn/whly/wbsy/202112/t20211227_1882211.shtml"),
    "S4": ("武汉地下空间藏着消费新场景", "武汉市商务局（转载湖北日报）", "2025-09-10", "https://sw.wuhan.gov.cn/xwdt/mtbd/202509/t20250910_2645730.shtml"),
    "S5": ("江汉关博物馆（武汉国民政府旧址纪念馆、詹天佑故居博物馆）", "武汉市文化和旅游局", "2026-04-03", "https://wlj.wuhan.gov.cn/zfxxgk/fdzdgknr/jgjj/zsdw/202008/t20200827_1437247.shtml"),
    "S6": ("八七会议会址纪念馆恢复开放", "武汉市人民政府门户网站（转载长江日报）", "2022-10-06", "https://www.wuhan.gov.cn/sy/whyw/202210/t20221006_2052277.shtml"),
    "S7": ("八七会议会址纪念馆", "武汉市文化和旅游局", "2026-04-03", "https://wlj.wuhan.gov.cn/zfxxgk/fdzdgknr/jgjj/zsdw/202008/t20200827_1437249.shtml"),
    "S8": ("走出围墙走上舞台，让文物“活”进人们日常生活", "武汉市人民政府门户网站（转载光明网）", "2026-06-09", "https://www.wuhan.gov.cn/sy/kwh/202606/t20260609_2775419.shtml"),
    "S9": ("江岸：城市更新，“颜值”升“价值”增", "武汉市发展和改革委员会", "2021-12-13", "https://fgw.wuhan.gov.cn/xwzx/cqfc/202112/t20211213_1871725.html"),
    "S10": ("帧帧照片诉说：江岸人间烟火、诗意栖居", "武汉市人民政府门户网站", "2025-08-01", "https://www.wuhan.gov.cn/sy/whyw/202508/t20250801_2628418.shtml"),
    "S11": ("夜市升级夜态 江汉路“热力”解锁消费新场景", "武汉市商务局（转载湖北日报）", "2025-09-01", "https://sw.wuhan.gov.cn/xwdt/mtbd/202509/t20250901_2641171.shtml"),
    "S12": ("江汉关博物馆带您重温老武汉影像记忆", "江汉区人民政府", "2021-05-18", "https://www.jianghan.gov.cn/xwzx/gzdt/jddt/202105/t20210518_1700108.shtml"),
    "S13": ("第九批湖北省文物保护单位名单", "湖北省人民政府", "2025-12", "https://www.hubei.gov.cn/zfwj/ezf/202512/P020251228700239679570.pdf#page=6"),
    "S14": ("关于市政协第十三届二次会议第20180012号提案的答复", "武汉市供销合作总社", "2019-08-22", "https://gxs.wuhan.gov.cn/zfxxgk/fdzdgknr/jytabl/201908/t20190822_21550.shtml"),
    "S15": ("汉口历史风貌区加速蝶变新生", "武汉市地方志工作办公室（转载长江日报）", "2022-03-22", "https://dfz.wuhan.gov.cn/szdt/whsdt/202203/t20220322_1943731.shtml"),
}

@dataclass(frozen=True)
class Fact:
    id: str
    topic: str
    zh: str
    en: str
    source: str
    locator: str

@dataclass(frozen=True)
class Building:
    id: str
    zh: str
    en: str
    zone: str
    year: str
    category: str
    aliases: tuple
    facts: tuple

def f(id, topic, zh, en, source, locator):
    return Fact(id, topic, zh, en, source, locator)

BUILDINGS = (
    Building("bagong", "巴公房子", "Bagong House", "黎黄陂路片区", "1910", "茶商公寓", ("巴公","巴公邸","bagong","ba gong","bagong mansion","bagong apartments","ba gong house"), (
        f("BG01","year","巴公房子于1910年落成。","Bagong House was completed in 1910.","S1","巴公房子历史背景，第1段"),
        f("BG02","door","大厅里有一扇特别的木门。修缮时，工人从三扇旧门上取下完好的构件，拼成了这一扇。","During restoration, parts from three old doors were combined into one door in the lobby.","S1","利用原构件，小节开头及大厅木门段"),
        f("BG03","start","这栋楼在1901年就已动工。","Construction began in 1901.","S1","巴公房子历史背景，第1段"),
        f("BG04","builder","建筑由经营茶叶贸易的俄国巴诺夫兄弟修建。","The building was built by the Russian tea-trading Banov brothers.","S1","巴公房子历史背景，第1段"),
        f("BG05","style","沿着街角看，巴公房子的轮廓呈三角形。这栋四层砖木建筑采用近代古典复兴式风格。","The four-storey, triangular brick-and-timber building has Classical Revival features.","S1","巴公房子历史背景，第2段"),
        f("BG06","purpose","这里最初是一栋由俄国茶商出资建造的公寓楼。","Russian tea merchants funded this building as an apartment house.","S15","巴公房子小节，公寓楼段"),
        f("BG07","address","它坐落在鄱阳街、洞庭街、兰陵路围合的三角地带。","It stands where Poyang Street, Dongting Street and Lanling Road enclose a triangular site.","S2","名录第42项"),
        f("BG09","brick","四层楼里，有三层用了清水红砖。修缮团队估算，仅清水墙就用了约56万块红砖。","Three of the four floors use exposed red brick. Restorers estimated roughly 560,000 bricks in those walls.","S1","复原“老底子”，清水墙面积与砖数估算段"),
        f("BG10","wings","靠黎黄陂路的一侧叫“小巴公”，靠兰陵路的是“大巴公”。两座连体公寓原来隔开，修缮时才打通。","The connected blocks were once partitioned. Restoration linked Little Bagong on the Lihuangpi Road side and Big Bagong on the Lanling Road side.","S1","还原内部空间，打通大、小巴公通道段"),
        f("BG08","protection","2021年，巴公房子被纳入湖北省第八批文物保护单位。","In 2021 it was included in Hubei's eighth batch of protected cultural relic sites.","S3","新增6处省级文保单位，第2段"),
    )),
    Building("yuantai","源泰洋行旧址","Former Yuantai Trading House","黎黄陂路片区","1902","洋行与巡捕房",("源泰洋行", "源泰","原俄国巡捕房","俄国巡捕房","俄租界巡捕房","yuantai","russian police station"),(
        f("YT01","year","源泰洋行旧址建成于1902年。","The former Yuantai Trading House was completed in 1902.","S4","百年洋行地下，小节第3段"),
        f("YT02","purpose","俄国商人曾在这里做茶叶生意，此后建筑还曾短期用作巡捕房。","Russian merchants traded tea here. The building later briefly served as a police station.","S4","百年洋行地下，小节第3段"),
        f("YT03","basement","地下室曾用来防潮排水，也曾充当金库。","The basement once served for moisture control and drainage and as a vault.","S4","百年洋行地下，小节第3段"),
        f("YT04","address","旧址位于黎黄陂路8号。","The site is at 8 Lihuangpi Road.","S2","名录第43项"),
        f("YT05","protection","2021年，旧址由市级文保单位升为省级，列入湖北省第八批文物保护单位。","The site was upgraded from municipal protection in 2021 as part of Hubei’s eighth round of provincial designations.","S3","新增6处省级文保单位，第2段"),
    )),
    Building("shunfeng","顺丰茶栈旧址","Former Shunfeng Tea Warehouse","洞庭街","1901—1902","茶业遗存",("顺丰茶栈","shunfeng tea warehouse","shunfeng"),(
        f("SF01","year","文保名录将顺丰茶栈旧址的年代列为1901至1902年。","The district heritage register dates the former Shunfeng Tea Warehouse to 1901–1902.","S2","名录第44项"),
        f("SF02","address","其登记地址为洞庭街62至64号。","Its registered address is 62–64 Dongting Street.","S2","名录第44项"),
        f("SF03","protection","2021年，顺丰茶栈旧址列入湖北省第八批文物保护单位。","The warehouse gained provincial protection in Hubei’s eighth round of designations in 2021.","S3","新增6处省级文保单位，第2段"),
        f("SF04","purpose","在市供销合作总社的保护利用设想里，顺丰茶栈和巴公房子同属汉口俄商茶业建筑群。","A municipal proposal response groups the warehouse and Bagong House among the buildings associated with Russian tea merchants in Hankou.","S14","四（二）第1项"),
    )),
    Building("water","俄商新泰茶厂水塔","Xintai Tea Factory Water Tower","兰陵路","1876","茶厂工业遗存",("新泰茶厂水塔","新泰水塔","xintai tea factory water tower","xintai water tower","xintai"),(
        f("WT01","year","江岸区文保名录记载这座水塔的年代为1876年。","The Jiang'an heritage register dates the tower to 1876.","S2","名录第45项"),
        f("WT02","purpose","这座水塔与茶业有关。文保名录将它登记为“俄商新泰茶厂水塔”。","Its link to the tea industry is in the registered name, the water tower of the Russian-owned Xintai Tea Factory.","S2","名录第45项，建筑名称"),
        f("WT03","address","其登记地址为兰陵路7-5号。","Its registered address is 7-5 Lanling Road.","S2","名录第45项"),
        f("WT04","protection","2021年，水塔列入湖北省第八批文物保护单位。","The tower gained provincial protection in Hubei’s eighth round of designations in 2021.","S3","新增6处省级文保单位，第2段"),
    )),
    Building("zhan","詹天佑故居","Former Residence of Zhan Tianyou","洞庭街","1912—1919 居住","铁路人物故居",("詹天佑故居博物馆","詹天佑旧居","詹天佑","zhan","zhan tianyou","zhan tianyou residence","zhan tianyou’s house"),(
        f("ZT01","residence","1912年至1919年，詹天佑主持汉粤川铁路建设期间在此居住。","Zhan Tianyou lived here from 1912 to 1919 while directing work on the Hankou–Guangdong–Sichuan railway.","S5","武汉詹天佑故居博物馆段"),
        f("ZT02","address","故居位于洞庭街65号，旧门牌是原俄租界鄂哈街9号。","The residence is at 65 Dongting Street, formerly 9 Eha Street in the Russian concession.","S5","武汉詹天佑故居博物馆段"),
        f("ZT03","purpose","这座博物馆纪念铁路工程师詹天佑。故居陈列馆于1993年4月26日正式开放。","The museum commemorates railway engineer Zhan Tianyou. The exhibition hall opened on April 26, 1993.","S5","武汉詹天佑故居博物馆段"),
        f("ZT05","collection","故居博物馆用实物、图片、图表和复原场景介绍铁路工程师詹天佑的一生。","Objects, photographs, charts and recreated scenes tell the story of railway engineer Zhan Tianyou.","S5","武汉詹天佑故居博物馆段，展陈方式"),
        f("ZT04","protection","2001年故居获列全国重点文物保护单位。","The residence was designated a nationally protected cultural relic site in 2001.","S5","武汉詹天佑故居博物馆段"),
    )),
    Building("baqi","八七会议会址","August 7th Meeting Site","鄱阳街","1920","革命历史建筑",("八七会议会址纪念馆","八七纪念馆","八七","怡和新房","august 7th","august 7","august seventh"),(
        f("BQ01","year","馆方介绍，原怡和新房于1920年落成。","The museum reports that the original Yi He Xin Fang building was completed in 1920.","S6","馆舍原为1920年落成的怡和新房段"),
        f("BQ02","event","1927年8月7日，中共中央在此召开紧急会议，史称八七会议。","The Communist Party of China's Central Committee held its emergency August 7th Meeting here on August 7, 1927.","S7","纪念馆依托会址而建段"),
        f("BQ03","purpose","会址所在的三层西式楼房，原是英国人建造的公寓，名叫“怡和新房”。","The British built this three-storey Western-style apartment building, originally called Yi He Xin Fang.","S6","纪念馆依托会址而建，第2段"),
        f("BQ04","address","会址现址为鄱阳街139号，原门牌为三教街41号。","The site is at 139 Poyang Street, formerly 41 Sanjiao Street.","S7","机构简介地址与会址正文"),
        f("BQ06","opening","1978年8月7日，会址恢复原貌，纪念馆在这一天对外开放。","The site was restored and the memorial museum opened on August 7, 1978.","S6","纪念馆依托会址而建，第2段"),
        f("BQ05","protection","江岸区文保名录记载该会址于1982年公布为国家级文保单位。","The district register records its national heritage designation in 1982.","S2","名录第1项"),
    )),
    Building("pinghe","平和打包厂旧址","Former Pinghe Packing Factory","青岛路","1905","近代工业建筑",("平和打包厂","平和","pinghe packing factory","pinghe"),(
        f("PH01","year","平和打包厂旧址建成于1905年。","The former Pinghe Packing Factory was completed in 1905.","S8","介绍平和打包厂贸易历史段"),
        f("PH02","purpose","工厂原为英国平和洋行的打包基地，棉花、药材等货物在这里压紧打包，再经长江运往欧洲。","It was a packing base of the British Pinghe trading house, where cotton and medicinal materials were compressed and shipped via the Yangtze to Europe.","S8","介绍平和打包厂贸易历史段"),
        f("PH03","flood","厂房的一根石柱上，留着1931年武汉大洪水的最高水位标记。","The report notes a mark on a stone pillar showing the water level of the 1931 Wuhan flood.","S8","张颂明介绍建筑材料与洪水水位标记段"),
        f("PH04","restoration","2017年3月，江岸区启动了该厂的保护性修缮。后来这里成为多牛世界时尚创意产业园。","Protective restoration began in March 2017. The factory later became the Duoniu World Fashion and Creative Industry Park.","S9","平和打包厂保护性修缮段"),
        f("PH06","brick","沿着厂房外墙往上看，底层用的是青砖，到了顶层变成了红砖。","Look up the factory wall. The grey bricks at the base give way to red bricks at the top.","S8","张颂明介绍外墙砖材段"),
        f("PH05","address","旧址在青岛路10至12号，靠近青岛路与鄱阳街交叉口。","The site is at 10–12 Qingdao Road, near its junction with Poyang Street.","S2","名录第54项"),
        f("PH07","protection","江岸区名录记载，旧址于2011年公布为市级文物保护单位。","The district register records municipal heritage designation in 2011.","S2","名录第54项"),
    )),
    Building("dazhi","大智门火车站候车厅","Dazhimen Railway Station Waiting Hall","京汉街","1903 投用","铁路遗产",("大智门火车站","大智门车站","大智门站","大智门","dazhimen railway station","dazhimen station","dazhimen"),(
        f("DZ01","year","大智门火车站于1903年投入使用。","Dazhimen Railway Station entered service in 1903.","S10","大智门火车站始建、投用段"),
        f("DZ02","start","报道记载大智门火车站于1898年开始建设。","The report dates the start of the station's construction to 1898.","S10","大智门火车站始建、投用段"),
        f("DZ03","closed","新汉口火车站建成后，大智门站于1991年10月1日停用。","Dazhimen Station ceased service on October 1, 1991, following completion of the new Hankou Railway Station.","S10","新汉口火车站建成、大智门火车站停用段"),
        f("DZ06","transport","车站经车站路等道路与长江码头相连，方便水陆联运。","Roads including Chezhan Road linked the station to the Yangtze wharves, connecting rail and river transport.","S10","大智门火车站始建段，车站路与长江码头"),
        f("DZ04","address","候车厅的文保登记地点为京汉街。","The register lists Jinghan Street as the location of the waiting hall.","S2","名录第2项"),
        f("DZ05","protection","候车厅于2001年获列国家级文物保护单位。","The waiting hall received national cultural heritage protection in 2001.","S2","名录第2项"),
    )),
    Building("nisshin","汉口日清洋行大楼","Former Hankou Nisshin Trading House","沿江大道","1913","洋行建筑",("汉口日清洋行","日清洋行大楼","日清洋行","日清","nisshin trading house","nisshin"),(
        f("NS01","year","江岸区文保名录将日清洋行大楼年代列为1913年。","The Jiang'an heritage register dates the Nisshin Trading House building to 1913.","S2","名录第51项"),
        f("NS02","address","大楼位于沿江大道131号。","The building is at 131 Yanjiang Avenue.","S2","名录第51项"),
        f("NS03","protection","文保名录记载大楼于1998年列为市级保护单位。","The heritage register records municipal designation in 1998.","S2","名录第51项"),
        f("NS04","purpose","据2025年《湖北日报》报道，苏眉餐厅于2024年7月入驻这栋楼。用餐的人可以听小提琴、看江景。","A 2025 Hubei Daily report says Sumei Restaurant moved in during July 2024. Diners could listen to violin music and look out over the river.","S11","江汉关附近、苏眉餐厅段"),
    )),
    Building("orient","东方汇理银行汉口支行旧址","Former Banque de l'Indochine, Hankou Branch","沿江大道","1901","金融遗产",("东方汇理银行汉口分行旧址","东方汇理银行汉口分行","东方汇理银行汉口支行","东方汇理银行","东方汇理","汇理银行","banque de l'indochine","indochine"),(
        f("OD01","year","江岸区文保名录把银行旧址年代记为1901年。","The district heritage register dates the bank building to 1901.","S2","名录第55项"),
        f("OD02","address","旧址登记地址为沿江大道171号。","Its registered address is 171 Yanjiang Avenue.","S2","名录第55项"),
        f("OD03","purpose","老照片的说明里，这幢楼是法商东方汇理银行汉口分行，一楼是万国储蓄会汉口办事处。","An archival photo caption identifies the French bank’s Hankou branch and the Hankou office of the Wanguo Savings Association on the first floor.","S12","第 10 张照片说明"),
        f("OD04","protection","旧址列入第九批湖北省文物保护单位名单，序号为84。","It is entry 84 in the ninth group of Hubei provincial heritage designations.","S13","PDF 第 6 页（印刷页码 8），第 84 项"),
    )),
)
BY_ID = {b.id:b for b in BUILDINGS}

# Short, verbatim search anchors from the cited paragraphs. S13 already points
# at the correct PDF page. The human-readable locator remains the fallback.
TEXT_ANCHORS = {
    "BG01":"1910年建成", "BG02":"三扇门的构件", "BG03":"1901年始建",
    "BG04":"巴诺夫兄弟", "BG05":"近代古典复兴式建筑", "BG06":"俄国茶商出资建设的公寓楼",
    "BG07":"兰陵路三街交汇围合之处", "BG08":"源泰洋行旧址、巴公房子",
    "BG09":"约有56万块红砖", "BG10":"两座连体大型公寓",
    "YT01":"1902年建成的源泰洋行", "YT02":"经营茶叶生意", "YT03":"防潮泄水层和金库",
    "YT04":"黎黄陂路8号", "YT05":"源泰洋行旧址、私立武汉中学旧址",
    "SF01":"顺丰茶栈旧址", "SF02":"洞庭街62—64号", "SF03":"顺丰茶栈旧址、源泰洋行旧址",
    "SF04":"顺丰茶栈",
    "WT01":"俄商新泰茶厂水塔", "WT02":"俄商新泰茶厂水塔", "WT03":"兰陵路7-5号",
    "WT04":"俄商新泰茶厂水塔、顺丰茶栈旧址",
    "ZT01":"汉粤川铁路", "ZT02":"洞庭街65号", "ZT03":"爱国工程师詹天佑",
    "ZT04":"2001年国务院公布", "ZT05":"图表、场景复原",
    "BQ01":"1920年落成", "BQ02":"1927年8月7日", "BQ03":"英国人建造的公寓",
    "BQ04":"原三教街41号", "BQ05":"八七会议会址", "BQ06":"1978年8月7日",
    "PH01":"1905年的平和打包厂", "PH02":"经长江航道运往欧洲", "PH03":"最高水位线标记",
    "PH04":"启动平和打包厂", "PH05":"青岛路10号-12号", "PH06":"底层青砖",
    "PH07":"平和打包厂旧址",
    "DZ01":"1903年投入使用", "DZ02":"始建于1898年", "DZ03":"1991年10月1日",
    "DZ04":"大智门火车站候车厅", "DZ05":"大智门火车站候车厅", "DZ06":"延伸至长江码头",
    "NS01":"汉口日清洋行大楼", "NS02":"沿江大道131号", "NS03":"汉口日清洋行大楼",
    "NS04":"苏眉餐厅进驻",
    "OD01":"东方汇理银行汉口支行旧址", "OD02":"沿江大道171号", "OD03":"万国储蓄会汉口办事处",
}

# These statements qualify the evidence. They are never sent for cloud ranking.
CLARIFICATIONS = {
    "duration": {
        "zh":"这里列出资料记载的年份。若问施工用了多久，工期暂无确切资料。",
        "en":"The source gives a calendar year. There is no confirmed construction duration.",
    },
    "water_scope": {
        "zh":"名录能确认水塔所属的茶厂。具体供水对象和工作方式暂无确切资料。",
        "en":"The register names the factory. The specific water supply arrangements are unconfirmed.",
    },
    "bank_scope": {
        "zh":"照片说明中的“法商”指银行的商业归属。具体创办人及其个人国籍暂无确切资料。",
        "en":"The caption describes the bank as French. The founder’s identity and personal nationality are unconfirmed.",
    },
}
