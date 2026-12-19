# 印迹 · AIGC 作品标识和版权自查工具

发布作品前，把画面可见的 AI 提示、文件内的生成声明、素材作者和授权依据放在一起核对。可以为有权处理的作品另存补标副本，再回读验证。

[快速启动](#start) · [操作图解](#tour) · [依赖](#requirements) · [API 配置](#cloud) · [架构与接口](#design) · [隐私与数据](#data) · [验收与排障](#checks) · [许可](LICENSES/THIRD_PARTY.md)

> 默认在本机使用示例运行，无需密钥。页面中的样例、规则计算和云端响应分别标明。请勿输入真实受限数据。

原件自动判断与人工意见分别记录。失败项可单独重试，登记结果可导出 CSV。补标不会直接覆盖原图。遇到 OCR 不可用、文字过小或证据相互矛盾时需要人工复核。

<a id="start"></a>
## Quick Start 快速启动

完整解压后进入 `✅25-AIGC 作品标识和版权自查工具`，或独立包 `✅25-AIGC-Label-Inspector`。如尚未安装 Python，先从 [Python 官网](https://www.python.org/downloads/) 安装完整版 3.11 或更新版本。无需搭建开发工作区。

| 系统 | 双击 | 在本题目录手动启动 |
|---|---|---|
| macOS | `Start.command` | `sh Start.command` |
| Windows | `Start.bat` | PowerShell 执行 `.\Start.bat` 或 `py -3 -B launcher.py` |
| Linux | 使用终端 | `python3 -B launcher.py` |

页面准备就绪后自动打开[默认本机入口](http://127.0.0.1:8725/)。端口占用时保留原进程并另选端口。请使用终端显示的实际网址，按 Ctrl+C 停止，重新双击可重启。手机窄屏可用浏览器设备预览检查。回环地址仅限当前设备，真机跨设备访问需另行配置受控站点。

```sh
python3 -B launcher.py --check
python3 -B launcher.py --port 0 --no-browser
```

第一条自检后退出。第二条只打印网址，0 表示自动选端口，也可以指定 1024–65535 中的可用端口。Windows 可把 `python3` 换成 `py -3`。

<a id="tour"></a>
## 跟着操作一次

点「载入 3 张样例」，选择第一张晨窗，放大查看右下角文字。进入「补写隐式标识」，确认使用本项目自制样例练习，点「补标并回读」。查看验证状态，回到「素材来源」导出登记表。请勿在未获授权的作品上试写。

以下画面由 Chrome 打开本版网页实拍，使用演练数据和本地功能，未调用付费模型。

**1　导入本机作品或载入三张自绘示例**

![导入本机作品或载入三张自绘示例](docs/screenshots/01-import.png)

**2　检查原图声明与文字证据**

![检查原图声明与文字证据](docs/screenshots/02-inspect.png)

**3　放大检查可见的 AI GENERATED 字样**

![放大检查可见的 AI GENERATED 字样](docs/screenshots/03-evidence.png)

**4　写入新副本并回读字段**

![写入新副本并回读字段](docs/screenshots/04-verified.png)

**5　填写素材来源和授权依据**

![填写素材来源和授权依据](docs/screenshots/05-sources.png)

<a id="requirements"></a>
## 依赖与运行条件

| 组件与必要性 | 版本、用途和安装 | 联网、授权与费用 | 缺失影响 |
|---|---|---|---|
| Python，必需 | [3.11+ 完整版](https://www.python.org/downloads/)，提供回环 HTTP 服务。独立运行不需要数据库服务 | 下载安装需网络，运行本地，免费 | 无法启动 |
| 浏览器，必需 | 近期 [Chrome](https://www.google.com/chrome/) 或 [Edge](https://www.microsoft.com/edge/download)，启用 JS。 | 基本流程本地运行，无接口费 | 页面交互不可用 |
| 界面字体，随包 | [AF Crayon Hand 0.5](static/AF-Crayon-NOTICE.txt)，WOFF2 | 本地加载，OFL，无费用 | 校验失败需重新解压 |
| 开发与自动化，仅开发者 | [Node.js 22+ 与 npm](https://nodejs.org/)、[Playwright 1.x](https://playwright.dev/) 与本机 Chrome，在单独测试目录用 `npm install -D playwright@1` | 安装需网络，无推理费用 | 影响自动化复测，不影响运行 |
| 图像增强组件，可选 | [requirements.txt](requirements.txt) 固定 Pillow、NumPy、OpenCV 版本，建议 Python 3.12 或 3.13 | 下载时联网，运行本地，无云端费用 | 基本 PNG 流程可用，JPEG 和字形识别能力受限 |
| OCR，可选 | [Tesseract 5](https://github.com/tesseract-ocr/tesseract) 加 eng、chi_sim 语言包，或 macOS 的 Swift 编译器与 Vision。中文匹配需本机可用中文字形 | 通过软件包管理器安装，运行时本地 | 人工核对文字 |
| 元数据辅助，可选 | [ExifTool](https://exiftool.org/) 当前系统版加入 PATH | 下载时联网，运行本地 | 部分容器声明不能深入解读 |

基础流程无须安装 pip 包、npm 运行库、独立数据库、GPU 驱动套件、CUDA、Apple Silicon 或 MPS。无需摄像头、定位权限、地图 API 或外部 CDN。桌面建议预留浏览器、解压及导出空间，未标定最低内存或每秒处理量。不依赖本地大模型。

### 可选的本地图像增强

普通 PNG 路径使用标准库。如需增强能力，用 Python 3.12 或 3.13 单独准备虚拟环境。安装仅从包索引下载依赖，不上传图片。

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install --only-binary=:all: -r requirements.txt
.venv/bin/python -B launcher.py
```

Windows 可使用 `py -3.12 -m venv .venv`，后两行将 `.venv/bin/python` 换为 `.venv\Scripts\python.exe`。额外识别器安装后重启，查看页面列出的实际能力。增强组件并非所有 Python 版本均有预编译包。
无需麦克风、语音识别或合成 API。
OCR 初始化时间受系统语言包与字形索引影响。

<a id="cloud"></a>
## API 配置与费用

如需可选功能，先停止原进程，再在本题目录执行以下命令。用本人获准的比赛授权在终端隐藏输入。也可由服务端进程环境注入。应用推理使用 `SAIG_API_KEY`。不写入配置文件，不向前端返回。未配置时可以直接使用默认本机流程。

```sh
python3 -B launcher.py --cloud
```

固定网关为 `https://llm.markyin.com/v1`，不接受自定义地址。下表路径接在网关之后。启动仅检查授权格式，无法证明账户额度、模型权限或联网状态。默认启动及自检均为零付费调用。每次手动请求或重试可能计费，按服务方实际授权与计价执行。

| 用途 | 接口、模型与触发条件 |
|---|---|
| 应用推理 | 视觉 · `/chat/completions`，`qwen3.8-flash`，可用 `SAIG_VISION_MODEL` 选择 `qwen4-max`。在自制示例上经确认后，每次请求 1 次视觉复核。个人导入图不会送往比赛服务。 |
| 成品图片生成 | 不使用，0 次。 |
| 测试集图片生成 | 不使用，0 次，无配置和费用。 |

未接图片编辑接口。服务报错时先核对网络、可用模型及配额，再由用户选择重试。不要将密钥放进网址、命令行、浏览器、截图或说明文件。

<a id="design"></a>
## 架构与接口

```mermaid
flowchart LR
    A["原件与自制样例"] --> B["文件解析和可选 OCR"] --> C["副本回读与来源 CSV"]
    S["Python 本机服务"] --> B
    S -.显式启用.-> G["比赛网关"]
```

[launcher.py](launcher.py) 校验资源、配置进程和端口。[server.py](server.py) 提供同源页面与 JSON 接口。[网页入口](static/index.html) 与 [交互脚本](static/app.js) 同时服务桌面和手机。`docs/screenshots/` 存放演示截图，[SHA256SUMS](SHA256SUMS) 覆盖其余公开文件。

| 方法与路径 | 输入与返回 |
|---|---|
| `GET /api/samples` | 查询示例和 OCR、JPEG 可用性 |
| `POST /api/inspect、/api/mark、/api/readback` | 提交原始图片字节，解析、生成副本、核对回读。单件上限 16 MB 和 1600 万像素 |
| `POST /api/cloud-read` | 仅接受已确认的内置公开样例编号，服务端复查图像摘要 |

接口供同源网页使用。参数不合要求或服务异常时请看页面错误提示，修正后再试。保留应用内的确认步骤。

<a id="data"></a>
## 数据、隐私与清理

本机版图片交给本机回环服务检查，托管版须先确认图片会发送到商户服务。离开或重置页面前下载副本与登记表。仅检查支持的格式，重新编码可能丢失元数据。未检出标记不能证明人工创作，检出声明也不能证明版权归属或发布合规。应用不提供证书信任链结论。

托管模式还需要独立网关、账号授权和数据隔离。独立启动器会拒绝继承 `SAIG_TENANT`，勿将回环服务直接暴露到公网。 清理浏览器中的主题偏好可删除本站点数据。下载的文件由使用者保管，不随停止服务删除。

<a id="checks"></a>
## 验收与故障排查

1. 执行上面的 `--check`，检查完整性、页面响应和启动提示。把端口改为 0 启动，按图解走通业务，再试空输入或不支持的数据，确认错误后可以修正。
2. 在桌面、390 和 320 像素视口切换浅色、跟随系统、深色。检查输入、选择、键盘焦点和输出。主题切换应保留操作进度。
3. 按 Ctrl+C 停服，确认原网址停止响应。重启后按数据说明核对状态。测试用本机 Chrome 和虚构数据。Windows 实机、实体手机、真实收费服务、硬件打印和公网容量尚未验收。

| 遇到的问题 | 处理方式 |
|---|---|
| 找不到 Python 或无法双击 | 安装完整版并重新打开终端。macOS 丢失执行位时在项目目录运行 `chmod +x Start.command`。Windows 检查 py 或 python 是否可用。 |
| 启动报告缺件或校验失败 | 重新下载完整包并解压到可写目录。不要混用不同版本、编辑原始文件或自动转换换行。 |
| 网页空白、按钮无反应 | 使用终端实际地址，刷新，检查浏览器权限与脚本。不要直接双击 HTML。 |
| 没有云端结果 | 先检查授权和网络，避免重复扣费。未声明成功的输出不作云端结果。 |

素材及第三方组件见[许可与来源](LICENSES/THIRD_PARTY.md)。
