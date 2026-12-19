# ✅10-统一预警看板与人工复核闭环

**街角手记 · 值班复核**　集中核对点位、事件图片、复核状态与当天的处置记录。

[快速启动](#快速启动) · [操作示例](#操作示例) · [依赖与接口](#依赖与接口) · [隐私与维护](#隐私与维护) · [许可](LICENSES/THIRD_PARTY.md)

> 仅用于本机演示与人工复核。初始九条事件与点位均为模拟。无账号权限、自动报警、灾备与长期可用性保证。 历史测试与下列合成示例均不能证明通过比赛或工业验收。

## OpenAI 网页

完整仓库中可直接体验，无需安装本地模型。请在仓库根目录用 Python 3.11 或更新版本运行下方命令，再打开[本机网页](http://127.0.0.1:8810/)。

```sh
python3 -B 演示中心/hub.py --cloud 10
```

进入 01–09 查看 84 张自绘图片，点击「运行本题 API」会向 OpenAI 的 `gpt-6.3-astra` 发送本题图片和预设问题。10 汇总实际状态、用量与分数。点题目查看输出，在人工复核后勾选确认，回到汇总页下载 JSON 或打印。本页标记随刷新清除。结果仅用于演示。

- [配置独立密钥](../演示中心/README.md#街角手记的-openai-网页)后才可调用。每次启动每题最多尝试一次，顺序运行最多 9 次，遇到失败即停。请求发出后不会自动重试，重启后再次运行可能重复计费。
- [服务端](api_web/web_server.py)只接受题号，按摘要核对各题的 `api_demo`，经 [Responses API](api_web/provider.py) 发送图片与题干。仅连接 `api.openai.com`，设置 `store=false`。返回模型不匹配时拒绝评分。参考答案只用于[本地评分](compare/grading.py)，不会随请求发送。
- 会话明细保存在用户主目录的 `.local/share/saig-2026/reports/gpt-6.3-astra/`。API 端不读取实拍图、本地模型和 SQLite 账本。以下是另行启动的离线值班台。

## 快速启动

1. 安装 [64 位 Python 3.12](https://www.python.org/downloads/)（也可用 3.11），完整解压后在 `✅10-统一预警看板与人工复核闭环` 或独立包目录中，macOS 双击 [Start.command](Start.command)，Windows 双击 [Start.bat](Start.bat)。缺少依赖时启动器会在项目内建立 .venv 并通过 pip 安装。
2. 单独使用值班台只需 Pillow，无需模型或账号。保留终端窗口。 浏览器自动打开本机网页，默认端口 8710，冲突时自动换用空闲端口。请以终端打印地址为准。

也可以在项目目录逐行执行。Windows 把 python3.12 换为 py -3.12。最后两行任选其一，后一行只打印访问地址。

```sh
python3.12 -B launcher.py --check
python3.12 -B launcher.py
python3.12 -B launcher.py --port 0 --no-browser
```

### 联动九项分析

完整仓库中，先在 01–09 各目录执行准备命令。回到本目录执行下列命令。仅对自己信任的完整仓库使用此参数，它会加载同级九题的 Python 源码和[联动依赖](suite.txt)。各分析页的「登记到值班台」将写入这次启动的同一本账。各题单独启动时使用各自的账本，不会自动导入旧库。

```sh
python3.12 -B launcher.py --suite
```


## 操作示例

在地图选 C2，查看两条模拟记录。点击「确认」，选择班次并填写依据。 将已确认事件标为已处置，展开复核记录。另一条可标误报。打开值班日报，核对事件编号和采样时间，导出 CSV 或打印。

![值班复核浏览器操作示例](docs/screenshots/02-confirm.png)

| 步骤 | 实际网页截图 |
| --- | --- |
| 1 | [点位地图](docs/screenshots/01-desk.png) |
| 2 | [填写复核依据](docs/screenshots/02-confirm.png) |
| 3 | [处置留痕](docs/screenshots/03-history.png) |
| 4 | [手机深色界面](docs/screenshots/04-mobile.png) |
| 5 | [按日汇总](docs/screenshots/05-report.png) |

截图只用项目自绘的合成画面和虚构值班数据。切换浅色、系统、深色时检查输入和选择是否保留。进入值班台可按日期、点位和状态复核，已确认后才能标为已处置。日报按登记日期统计，可打印或导出 CSV。

## 依赖与接口

使用带 JavaScript、Canvas 和本地存储的现代浏览器，建议近期 Chrome 或 Edge。CPU 运行，预留依赖、模型和临时文件的空间。无需 GPU、CUDA、MPS、Node.js、npm、外部数据库或前端构建。浏览器回归使用 Chrome 和 Playwright，运行无需测试工具。Windows 脚本未在 Windows 真机验证。

以下为[启动依赖](requirements.txt)，均由启动器按版本安装。初次安装需要访问 PyPI，一般无需账号。缺失会阻止对应服务启动。离线网页无需 API 密钥，推理在本机运行。未接入语音、摄像头、定位或在线地图。

| 软件 | 用途 |
| --- | --- |
| [pillow==10.4.0](https://pypi.org/project/pillow/) | 静态图解码与重绘 |

[启动器](launcher.py)校验交付文件后绑定本机端口。[网页](web/index.html) → [HTTP 服务](server.py) → [请求处理](pipeline.py) → [SQLite 账本](ledger.py)。[资源检查](resources.py)负责模型路径和完整性。主题与字体均在 web 目录。

| 同源接口 | 输入与结果 |
| --- | --- |
| GET /api/setup | 获取界面配置与当天日期 |
| GET /api/day?day=YYYY-MM-DD | 读取当日事件和复核历史 |
| POST /api/change | id、version、actor、action、reason，班次和 2–120 字依据必填 |
| GET /api/report.csv?day=YYYY-MM-DD | 下载当日明细 |

POST 需要 `Content-Type: application/json` 与 `X-Street-Notes: local`。400 检查输入，403 检查本机来源，409 表示版本冲突或服务忙，刷新后再试。仅监听 127.0.0.1，手机宽度可用浏览器响应式模式查看。

## 隐私与维护

- 只用虚构或获授权、已脱敏的静态素材。禁止真实监控和身份检索。数据保存在本机，勿将服务转发到公网。账本未加密，没有多用户鉴权。
- 运行 `--check` 核对 [SHA256SUMS](SHA256SUMS)、依赖及模型，再按上面的步骤验收。缺包时检查网络、Python 版本和磁盘空间。模型下载失败可重新准备，摘要异常时先隔离损坏文件。macOS 缺执行权限可在项目目录运行 `sh Start.command`。
- 按 Ctrl+C 停止服务。复核记录中可清除留存图片，历史文字仍保留。需重置时先停机，妥善备份后移走本目录的 duty.sqlite 及同名附属文件，再启动会新建示例账本。主题和绘图区可在浏览器清除站点数据，导出文件需另行管理。
