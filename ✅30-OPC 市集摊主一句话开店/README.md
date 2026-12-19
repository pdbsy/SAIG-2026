# #30 · OPC 市集摊主一句话开店

用三句话把市集摊位变成可浏览、可预订的店铺页。摊主在一边更新商品、安排取货，顾客在另一边核对价格、提交预订。默认打开「半日咖啡」虚构样例。

[快速启动](#start) · [操作示例](#walk) · [依赖与模型](#deps) · [API 配置](#cloud) · [架构与接口](#design) · [数据与边界](#privacy) · [验收与排错](#test) · [停止与清理](#stop)

> 打开店铺页展示已有虚构样例；点击「用 Qwen 生成店铺页」创建新店必须成功调用比赛 Qwen4-Max。智能问答需模型授权。静态样例、预订、备货表、二维码为已有资料和确定性操作。预设模板插画仅作占位；点击生成新图才调用图片模型。

## 使用场景与设计

临时市集里，摊主经常在聊天记录里反复确认品名、份数和取货时间。这里把三件事分开处理，店铺页展示原文中的事实，助手提供选购建议，预订必须经顾客核对后才能写入。

- 按店名、商品与标价、地点与出摊时间整理店铺。补充十项访谈可说明定制、支付和取货方式。
- 每次重新生成得到独立链接。摊主能单独暂停顾客访问或设置休息时段，原有预订保留。
- 助手只读当前店铺。订单草稿、标价合计和取货时段由程序核验。按状态和编号筛选待取货记录，可下载 CSV 备货表。

<a id="start"></a>
## Quick Start 快速启动

1. 完整解压 `✅30-Market-Shop-Builder.zip` 到可写目录。在 GitHub 整仓下载中，进入 `30-OPC 市集摊主一句话开店` 或完成标记版 `✅30-OPC 市集摊主一句话开店`，以包含 [launcher.py](launcher.py) 的目录为准。不要直接双击 HTML。
2. 安装 [Python 3.11 或更高版本](https://www.python.org/downloads/)，打开下列对应脚本。云端操作使用服务端环境中的 `SAIG30_API_KEY`，未设置时使用 `SAIG_API_KEY`。缺少授权时仍可进入页面，模型操作会提示配置后重试。
3. 保持终端打开。服务只监听本机，逐页检查成功后打开浏览器。端口冲突会自动改用空闲端口，以终端实际地址为准。

| 页面 | 默认地址 |
|---|---|
| 摊主 | `http://127.0.0.1:8730/seller` |
| 顾客示例 | `http://127.0.0.1:8730/s/sample-1` |

### macOS

双击 [Start.command](Start.command)。若下载工具丢失执行权限，先在项目目录打开终端，核对来源后运行以下命令。

```sh
chmod +x Start.command
./Start.command
```

### Windows

双击 [Start.bat](Start.bat)。脚本优先使用 Python Launcher，找不到时尝试 PATH 中的 Python。也可在本目录的 PowerShell 运行以下命令。

```powershell
.\Start.bat --check
.\Start.bat
```

### 手动启动

在项目目录执行。第一行仅检查环境，第二行在自选端口启动本地功能，便于在已有浏览器中手动打开。Windows 可把 `python3` 换成 `py -3`。去掉 `--no-browser` 可自动打开页面，`--port 0` 由系统分配。检查不访问推理服务。

```sh
python3 -B -X utf8 launcher.py --check
python3 -B -X utf8 launcher.py --no-browser --port 8730
```

<a id="walk"></a>
## 操作示例

以下五张截图来自独立版浏览器，使用虚构数据与本地功能。点击图片可放大查看。

**1.** 在摊主页核对三句话和店铺预览。修改后点「生成店铺页」，用新链接查看新版本。

![在摊主页核对三句话和店铺预览。修改后点「生成店铺页」，用新链接查看新版本。](docs/screenshots/01-studio.png)

**2.** 在顾客示例页打开「预订商品」。这里选择半日咖啡的黄油可颂。

![在顾客示例页打开「预订商品」。这里选择半日咖啡的黄油可颂。](docs/screenshots/02-storefront.png)

**3.** 加一份可颂，选可用时段。核对单价、数量和总额 ¥12 后再提交。

![加一份可颂，选可用时段。核对单价、数量和总额 ¥12 后再提交。](docs/screenshots/03-reservation.png)

**4.** 用摊主页的「预订订单」接单。核对备货合计，导出 CSV。

![用摊主页的「预订订单」接单。核对备货合计，导出 CSV。](docs/screenshots/04-preparation.png)

**5.** 顾客打开「我的预订」查看接单状态和取货号，现场核销由摊主操作。

![顾客打开「我的预订」查看接单状态和取货号，现场核销由摊主操作。](docs/screenshots/05-pickup.png)

<a id="deps"></a>
## 环境与依赖

基础版适用于有图形浏览器和完整 Python 标准库的 macOS 或 Windows 电脑。普通 CPU 即可，不设未经测量的最低内存门槛。手机宽度与桌面共用网页，回环地址仅在服务所在设备有效。无需运行构建工具。[依赖说明](requirements.txt) 只覆盖基本运行环境。

| 依赖 | 版本 | 必需 | 用途 | 安装或来源 | 联网 | 授权 | 费用 | 缺失影响 |
|---|---|---|---|---|---|---|---|---|
| CPython | 3.11+ | 是 | 启动与 HTTP 服务 | [官网安装](https://www.python.org/downloads/) | 安装时 | 否 | 否 | 无法启动 |
| 浏览器 | 近期稳定版 | 是 | 页面、下载、打印 | [Chrome](https://www.google.com/chrome/) 或 [Edge](https://www.microsoft.com/edge) | 安装时 | 否 | 否 | 无法操作 |
| 数据库 | 不适用 | 否 | 进程内存 | 无需安装 | 否 | 否 | 否 | 重启重置 |
| AF Crayon Hand | 0.5 | 是 | 界面手写字体 | [随包提供](static/AF-Crayon-NOTICE.txt) | 否 | OFL | 否 | 缺文件时请重新解压 |
| Python 第三方库、JS 第三方包 | 基础版无 | 否 | 标准库与原生 JS | 无需 pip 或前端构建 | 否 | 否 | 否 | 无影响 |
| Node.js、npm、Playwright | 仅开发测试 | 否 | 可选浏览器自动化 | [Node.js LTS](https://nodejs.org/) 自带 npm，另装 [Playwright](https://playwright.dev/) | 安装时 | 否 | 否 | 不影响网页 |
| 云端文本模型 | 见下表 | 建店与自由问答必需 | 生成与核对 | [比赛网关](https://llm.markyin.com/v1) 自备授权 | 是 | 是 | 可能 | 仅限本地功能 |
| 图片生成 API | 见下表 | 否 | 成品配图 | 同上 | 是 | 是 | 可能 | 仍可用预设图 |
| 视觉识别、图片编辑 API | 不适用 | 否 | 未使用 | 无需配置 | 否 | 否 | 否 | 无影响 |
| 地图 API、定位、摄像头 | 不适用 | 否 | 未使用 | 无需授权 | 否 | 否 | 否 | 无影响 |
| 第三方图片、外链资源 | 基础版无 | 否 | 网页资源随包提供 | 无需下载素材 | 否 | 否 | 否 | 无影响 |
| 语音识别、语音合成和麦克风 | 不适用 | 否 | 未使用 | 无需配置 | 否 | 否 | 否 | 无影响 |
| GPU、Apple Silicon | 仅可选 MLX | 否 | 本地模型 | 支持 MLX 的 Apple Silicon Mac | 否 | 否 | 硬件自备 | 无本地 MLX 推理 |
| Z-Image Turbo 4-bit | MFLUX 0.24.0 | 否 | 本机绘图 | [模型](https://huggingface.co/filipstrand/Z-Image-Turbo-mflux-4bit) 与 [MFLUX](https://pypi.org/project/mflux/0.24.0/) | 下载时 | 见许可 | 本机资源 | 可选预设图 |
| CUDA、MPS | 不适用 | 否 | 无需单独后端 | 无需配置 | 否 | 否 | 否 | 无影响 |

### 本地模型与运行环境

基础包不包含权重和虚拟环境。来源、版本、SHA-256 与许可见 [公共模型库](https://github.com/pdbsy/SAIG-2026/tree/main/model)。下载后按清单核验。在完整仓库根目录运行 `python3 model/restore.py 30` 即可按题关联权重，保留带 ✅ 的原目录名。不要只复制指向其他电脑的符号链接。启动检查仅判断资源就绪条件，速度和内存占用随设备而变。

绘图使用 Python 3.12 独立环境。权重约 5.91 GB，另留运行库、临时空间与统一内存。将已核验的模型目录放在 `.image-models/z-image-turbo/`，包括恢复工具产生的 `.verified`。

```sh
python3.12 -m venv .image-env
.image-env/bin/python -m pip install mflux==0.24.0
```

<a id="cloud"></a>
## API 配置与第三方服务

文本优先使用 `SAIG_TEXT_API_KEY`，图片优先使用 `SAIG30_IMAGE_API_KEY` 或 `SAIG_IMAGE_API_KEY`，各自未提供时使用 `SAIG30_API_KEY` 或通用 `SAIG_API_KEY`。无需切换模式。建店、问答发送前确认内容均为虚构，模型失败保留草稿。单独的图片操作也需核对提示。

云端只连接固定比赛网关，密钥只从服务端环境获得。启动器不写入文件。不要把密钥放到网页、命令参数、脚本或截图。自定义供应商地址不受支持。启动成功只表示本地服务就绪，具体模型权限和收费以服务方为准。

| 用途 | 接口 | 条件与调用量 |
|---|---|---|
| 应用推理 | `https://llm.markyin.com/v1/chat/completions` | 建店用 `qwen4-max`，助手用 `qwen3.8-flash`。启用后每次建店或自由提问至多 1 次，订单指令和可直接计算的金额无需推理。文本授权见上。 可能计费。 |
| 成品图片 | `https://llm.markyin.com/v1/images/generations` | 换横幅或画商品使用 `qwen-image-3.0-pro`，每张 1 次。实时配图默认关闭，持续模式会按缺图商品逐件调用。图片授权见上。若收到图片链接，服务端还会尝试下载结果。 可能计费。 |
| 测试集图片 | 不适用 | 无模型、无变量、0 次、无费用。 |

未使用图片编辑。授权失败、超时或响应未通过校验时，先核对输入和服务状态，确认额度后手动重试。重试可能再次计费。

<a id="design"></a>
## 架构与接口

```mermaid
flowchart LR
  UI["摊主 / 顾客示例"] -->|HTTP| S["Python 本机服务"]
  S --> D["内存中的店铺版本、预订、插图和访问状态"]
  S -.->|按需授权| A["比赛网关"]
  UI --> E["浏览器下载与打印"]
```

[启动器](launcher.py) 负责配置和端口选择。[server.py](server.py) 提供静态资源、请求校验及业务接口。[static](static/) 保存响应式页面和主题资源。[shop.py](shop.py) 和 [interview.py](interview.py) 提取店铺字段。[cloud.py](cloud.py) 与 [dialogue.py](dialogue.py) 处理问答和核对。[orders.py](orders.py) 与 [pickup.py](pickup.py) 管理订单、取货时段。[cover.py](cover.py)、[product_art.py](product_art.py)、[qr.py](qr.py) 分别负责云端图、本地图和二维码。

接口相对当前地址。除标注的音频与下载外，使用 JSON，在同源页面发起请求。输入不合法会返回错误，请先检查页面提示。表内同组短名称沿用首项的父路径。

| 方法和路径 | 输入与结果 |
|---|---|
| `GET /api/samples` | 从摊主页取得会话后获取样例及能力标志 |
| `POST /api/shops` | 提交 lines、profile、来源和模式，返回店铺版本及 id |
| `GET /api/shops/{id} · /api/qr/{id}` | 读取开放店铺或对应二维码 PNG |
| `POST /api/ask` | 提交 id、question 和授权选项，返回本店回答或订单草稿。关闭店铺返回 423 |
| `POST /api/orders/options · create · mine · cancel` | 查询时段、提交、读取或取消当前顾客的订单 |
| `POST /api/orders/manage · update · breaks` | 摊主查单、更新状态或设置休息时间 |
| `POST /api/cover · /api/product-art` | 按确认的场景或商品绘图。预览后通过对应的 /apply 路由应用 |

<a id="privacy"></a>
## 数据、安全与限制

示例来自项目编写的虚构摊位。云端建店只接收三句话，问答可发送问题、当前店铺公开字段与话题线索。请勿填写联系方式。顾客订单按浏览器 Cookie 区分，本机任何人打开摊主入口都可取得管理权限。

不锁库存、不扣款、不发短信。二维码指向本机，另一部手机无法通过该地址连接。自建版本最多保留 200 份，图片缓存上限 64 MiB。修改后请分享新版链接，勿将示意图认作商品实拍。

**素材与许可**　见 [第三方来源和许可](LICENSES/THIRD_PARTY.md)、[字体来源](static/AF-Crayon-NOTICE.txt) 和 [OFL 全文](static/OFL-Xiaolai.txt)。截图与生成内容仅用于演示。

<a id="test"></a>
## 测试与故障排查

- **完整性**　在解压目录核对 [SHA256SUMS](SHA256SUMS)，覆盖除清单自身外的交付文件。macOS 可用 `shasum -a 256 -c SHA256SUMS`。Windows 可用 `Get-FileHash .\launcher.py -Algorithm SHA256` 对照相应行。
- **业务验收**　选择已接单的可颂预订，核对 CSV 中件数。再搜索不存在的取货号，应禁止导出。未启用云端时询问搭配，应提示配置授权。
- **显示验收**　在 320、390 像素和桌面宽度切换浅色、跟随系统和深色，检查键盘焦点、字体、滚动及导出内容。打印前确认预览，屏幕主题不应反转成品。
- **脚本闪退**　在终端运行上面的 `--check`。确认使用完整的 Python 3.11+，缺少文件时重新解压，避免只复制启动脚本。
- **页面未打开**　复制终端打印的实际地址。若提示端口或系统权限问题，改用 `--port 0`。请勿关闭其他程序。
- **授权无效**　停止本次进程，检查授权变量是否指向正确用途，重启再试。不要在聊天或故障报告附上密钥。

验证范围为 macOS 上的 Chrome 桌面及窄屏模拟，云端异常采用模拟传输。未验证 Windows 实机、真实手机、付费接口和新设备上的可选模型性能。

<a id="stop"></a>
## 停止、重启和清理

在启动终端按 Ctrl+C 停止本次服务。关闭浏览器标签不会停止服务。重新双击脚本即可重启。重启会清空自建店铺、图片、预订和休息时段，先下载备货表。清除站点 Cookie 会改变顾客身份。
