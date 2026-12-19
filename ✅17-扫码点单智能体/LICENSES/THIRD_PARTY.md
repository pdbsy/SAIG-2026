# 素材、软件与授权

| 项目 | 来源与使用方式 |
| --- | --- |
| AF Crayon Hand 0.5 | 基于 LXGW 的 Xiaolai 3.126 与 SetoFont，改名、调整字形并作网页子集。保留 [字体来源](../static/AF-Crayon-NOTICE.txt) 和 [SIL OFL 1.1 全文](../static/OFL-Xiaolai.txt)。 |
| 界面、插画与截图 | 本项目代码绘制的图形，截图来自演示网页及自行编写的虚构样例。未使用真实交易、顾客账号或第三方门店照片。截图中展示的是本地演示。 |
| Python 和浏览器 | 独立安装，未随包再分发。无需第三方 Python 包。 |
| 比赛网关 | 可选外部服务，使用者需自备授权并遵守服务条款。未分发商业模型权重或授权凭据。 |
| 本地意图分类 | 项目内 [tiny.py](../tiny.py) 在 CPU 上使用内置虚构短句及菜品资料构建字符 TF-IDF 向量。没有外部预训练参数。 |
| 桌面听写组件 | 可选 [vosk-browser 0.0.8](https://github.com/ccoreilly/vosk-browser)、Vosk API 及 [Alpha Cephei 模型](https://alphacephei.com/vosk/models)，见 [来源与修改说明](../DICTATION-NOTICE.txt)、[Apache 2.0 全文](../DICTATION-LICENSE.txt)。脚本核验固定下载摘要后单独提供同源 Worker，并将模型转为浏览器可读取的归档。ZIP 不含这些组件和权重。 |
| cloudflared 与设备语音 | [cloudflared](https://github.com/cloudflare/cloudflared) 另行安装。浏览器内置设备语音由系统或供应商提供，可能使用网络，遵守相应服务条款。均未随包分发。 |
