# #33 · Mark印时间胶囊：写给十年后的自己

用五至七个问题记录此刻的生活。在浏览器里编辑信稿、选插画、确认密封，再用取信页或小卡查看十年倒计时。

[快速启动](#start) · [操作示例](#walk) · [依赖与模型](#deps) · [API 配置](#cloud) · [架构与接口](#design) · [数据与边界](#privacy) · [验收与排错](#test) · [停止与清理](#stop)

> 自填问答须由本机 Qwen 整理。内置虚构样例可由比赛 API 整理。预录问句、预设插画、密封和查询都能离线使用。请只填虚构信息。独立版需保留本地数据库，并在取信时重新启动服务。

## 使用场景与设计

给未来写信，容易停在第一句，也容易在换设备后找不到信。这里先问生活中的具体片段，写完才登记取信信息。写信人和管理者分别看到信稿与封存记录。

- 前三问后按回答长度确定题数。可逐题打字、听预录问句或选择录音，允许回看与改写。
- 浏览器加密原始问答、信件和配图。服务端记录封存时间和十周年，未到期不发放信件密文。
- 可导出日历提醒、PNG 小卡和 NDEF 文件。取信页查询倒计时，后台按编号和状态筛选记录。

<a id="start"></a>
## Quick Start 快速启动

1. 完整解压 `✅33-Markyin-Time-Capsule.zip` 到可写目录。在 GitHub 整仓下载中，进入 `33-Mark印时间胶囊：写给十年后的自己` 或完成标记版 `✅33-Mark印时间胶囊：写给十年后的自己`，以包含 [launcher.py](launcher.py) 的目录为准。不要直接双击 HTML。
2. 安装 [Python 3.11 或更高版本](https://www.python.org/downloads/)，打开下列对应脚本。云端操作使用服务端环境中的 `SAIG33_API_KEY`，未设置时使用 `SAIG_API_KEY`。缺少授权时仍可进入页面，模型操作会提示配置后重试。
3. 保持终端打开。服务只监听本机，逐页检查成功后打开浏览器。端口冲突会自动改用空闲端口，以终端实际地址为准。

| 页面 | 默认地址 |
|---|---|
| 写信 | `http://127.0.0.1:8733/` |
| 取信 | `http://127.0.0.1:8733/retrieve` |
| 密封记录 | `http://127.0.0.1:8733/archive` |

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
python3 -B -X utf8 launcher.py --no-browser --port 8733
```

<a id="walk"></a>
## 操作示例

以下五张截图来自独立版浏览器，使用虚构数据与本地功能。点击图片可放大查看。

**1.** 选「写下来」，载入虚构的骑车看日落示例，逐题核对自己的回答。

![选「写下来」，载入虚构的骑车看日落示例，逐题核对自己的回答。](docs/screenshots/01-writing.png)

**2.** 在信稿页等待模型整理完成，核对并编辑信稿。可使用真实模型生成配图，或明确选择已有预置插画。

![在信稿页等待模型整理完成，核对并编辑信稿。可使用真实模型生成配图，或明确选择已有预置插画。](docs/screenshots/02-review.png)

**3.** 填写虚构署名和过去的生日，确认密封。保存日历提醒，需要时再生成小卡。

![填写虚构署名和过去的生日，确认密封。保存日历提醒，需要时再生成小卡。](docs/screenshots/03-seal.png)

**4.** 在取信页输入相同资料并选择一封信。未到期只能查看倒计时。

![在取信页输入相同资料并选择一封信。未到期只能查看倒计时。](docs/screenshots/04-retrieval.png)

**5.** 在信件后台筛选仍在密封的记录。可以核对时间和编号，无法直接读取正文。

![在信件后台筛选仍在密封的记录。可以核对时间和编号，无法直接读取正文。](docs/screenshots/05-archive.png)

<a id="deps"></a>
## 环境与依赖

基础版适用于有图形浏览器和完整 Python 标准库的 macOS 或 Windows 电脑。普通 CPU 即可，不设未经测量的最低内存门槛。手机宽度与桌面共用网页，回环地址仅在服务所在设备有效。无需运行构建工具。[依赖说明](requirements.txt) 只覆盖基本运行环境。

| 依赖 | 版本 | 必需 | 用途 | 安装或来源 | 联网 | 授权 | 费用 | 缺失影响 |
|---|---|---|---|---|---|---|---|---|
| CPython | 3.11+ | 是 | 启动与 HTTP 服务 | [官网安装](https://www.python.org/downloads/) | 安装时 | 否 | 否 | 无法启动 |
| 浏览器 | 近期稳定版 | 是 | 页面、下载、打印、Web Crypto | [Chrome](https://www.google.com/chrome/) 或 [Edge](https://www.microsoft.com/edge) | 安装时 | 否 | 否 | 无法操作 |
| SQLite | Python 自带 | 是 | 保存密封记录 | 随 [Python](https://www.python.org/downloads/) 安装 | 否 | 否 | 否 | 缺 sqlite3 无法启动 |
| AF Crayon Hand | 0.5 | 是 | 界面手写字体 | [随包提供](static/AF-Crayon-NOTICE.txt) | 否 | OFL | 否 | 缺文件时请重新解压 |
| Python 第三方库、JS 第三方包 | 基础版无 | 否 | 标准库与原生 JS | 无需 pip 或前端构建 | 否 | 否 | 否 | 无影响 |
| Node.js、npm、Playwright | 仅开发测试 | 否 | 可选浏览器自动化 | [Node.js LTS](https://nodejs.org/) 自带 npm，另装 [Playwright](https://playwright.dev/) | 安装时 | 否 | 否 | 不影响网页 |
| 云端文本模型 | 见下表 | 虚构样例云端整理必需 | 生成与核对 | [比赛网关](https://llm.markyin.com/v1) 自备授权 | 是 | 是 | 可能 | 仅限本地功能 |
| 图片生成 API | 见下表 | 否 | 成品配图 | 同上 | 是 | 是 | 可能 | 仍可用预设图 |
| 视觉识别、图片编辑 API | 不适用 | 否 | 未使用 | 无需配置 | 否 | 否 | 否 | 无影响 |
| 地图 API、定位、摄像头 | 不适用 | 否 | 未使用 | 无需授权 | 否 | 否 | 否 | 无影响 |
| 第三方图片、外链资源 | 基础版无 | 否 | 网页资源随包提供 | 无需下载素材 | 否 | 否 | 否 | 无影响 |
| 语音识别、语音合成和麦克风 | 浏览器可选 | 否 | 仅本机 ASR 或明确支持本机识别的浏览器语音服务。麦克风需要用户授权。固定问句由随包 WAV 播放，播放无需 TTS 接口。 | 浏览器站点设置 | 可能 | 麦克风 | 依提供商 | 可键入 |
| Web NFC | 兼容设备 | 否 | 实体写卡 | 浏览器内授权 | 部署时 | 是 | 卡片和托管 | 可模拟碰卡或导出 NDEF |
| GPU、Apple Silicon | 仅可选 MLX | 否 | 本地模型 | 支持 MLX 的 Apple Silicon Mac | 否 | 否 | 硬件自备 | 无本地 MLX 推理 |
| Qwen2.5-Coder 7B | Q4_K_M | 自填问答整理必需 | 本机生成信稿 | [llama.cpp](https://github.com/ggml-org/llama.cpp/releases) 与共享模型库 | 下载时 | Apache-2.0 权重 | 本机资源 | 保留原回答并提示重试 |
| Z-Image Turbo 4-bit | MFLUX 0.24.0 | 否 | 本机绘图 | [模型](https://huggingface.co/filipstrand/Z-Image-Turbo-mflux-4bit) 与 [MFLUX](https://pypi.org/project/mflux/0.24.0/) | 下载时 | 见许可 | 本机资源 | 可选预设图 |
| CUDA、MPS | 不适用 | 否 | 无需单独后端 | 无需配置 | 否 | 否 | 否 | 无影响 |
| Qwen3-ASR 0.6B 8bit | mlx-audio 0.3.1 | 否 | 本地语音转写 | [模型](https://huggingface.co/mlx-community/Qwen3-ASR-0.6B-8bit) 与 [运行库](https://pypi.org/project/mlx-audio/) | 下载时 | 见许可 | 本机资源 | 仍可打字 |

### 本地模型与运行环境

基础包不包含权重和虚拟环境。来源、版本、SHA-256 与许可见 [公共模型库](https://github.com/pdbsy/SAIG-2026/tree/main/model)。下载后按清单核验。在完整仓库根目录运行 `python3 model/restore.py 33` 即可按题关联权重，保留带 ✅ 的原目录名。不要只复制指向其他电脑的符号链接。启动检查仅判断资源就绪条件，速度和内存占用随设备而变。

绘图使用 Python 3.12 独立环境。权重约 5.91 GB，另留运行库、临时空间与统一内存。将已核验的模型目录放在 `.image-models/z-image-turbo/`，包括恢复工具产生的 `.verified`。

```sh
python3.12 -m venv .image-env
.image-env/bin/python -m pip install mflux==0.24.0
```

本机转写需独立 MLX 环境。将核验后的权重及恢复标记放到 `.voice-models/asr/`。固定问句无需安装合成模型。

```sh
python3.12 -m venv .voice-env
.voice-env/bin/python -m pip install mlx-audio==0.3.1
```

私人信件整理使用共享模型库的 Qwen2.5-Coder-7B-Instruct Q4_K_M，恢复后在本题 `.local-llm/` 放置 llama.cpp 的 `llama-completion` 及配套动态库，也可将程序加入本机 PATH。若单独安装，请在同一目录放置权重 `qwen.gguf`。提交最后一条问答后启动本机文字模型；若没有可用模型则保留原问答，不能进入封存，用户可重试。固定虚构样例使用云端前另行确认计费。只把非空回答送入本机模型，返回须满足结构、来源覆盖及长度检查，未通过则保留原话并提示重试。

<a id="cloud"></a>
## API 配置与第三方服务

`SAIG_API_KEY` 用于文本及默认图片授权，`SAIG33_IMAGE_API_KEY` 或 `SAIG_IMAGE_API_KEY` 可单独覆盖图片授权。云端配图先提炼场景，仍需文本授权。启动器设置 `SAIG_ENABLE_CLOUD`。`SAIG_CLOUD_MODEL` 仅影响虚构引导示例，允许 `qwen3.8-flash` 或 `qwen4-max`。云端润色和配图仅接受服务器内置虚构样例的编号及确认，不可接收自填问答、信稿或语音。真实信件润色默认使用本机 Qwen2.5-Coder-7B-Instruct；配图使用本机 Z-Image。模型失败不会切换云端或自动生成替代品。

云端只连接固定比赛网关，密钥只从服务端环境获得。启动器不写入文件。不要把密钥放到网页、命令参数、脚本或截图。自定义供应商地址不受支持。启动成功只表示本地服务就绪，具体模型权限和收费以服务方为准。

| 用途 | 接口 | 条件与调用量 |
|---|---|---|
| 应用推理 | `https://llm.markyin.com/v1/chat/completions` | 确认整理内置虚构样例或提炼该样例绘图描述时各调用 1 次 `qwen4-max`。固定引导示例每次用 `qwen3.8-flash` 或选定引导模型 1 次。使用 `SAIG_API_KEY`。 可能计费。 |
| 成品图片 | `https://llm.markyin.com/v1/images/generations` | `qwen-image-3.0-pro` 每次确认绘制或重绘 1 张，另有上面的场景提炼请求。启用本机绘图时使用本地模型。图片授权见上。 可能计费。 |
| 测试集图片 | 不适用 | 无模型、无变量、0 次、无费用。 |

未使用图片编辑。授权失败、超时或响应未通过校验时，先核对输入和服务状态，确认额度后手动重试。重试可能再次计费。

<a id="design"></a>
## 架构与接口

```mermaid
flowchart LR
  UI["写信 / 取信 / 密封记录"] -->|HTTP| S["Python 本机服务"]
  S --> D["SQLite 密封记录和时间戳"]
  S -.->|按需授权| A["比赛网关"]
  UI --> E["浏览器下载与打印"]
```

[启动器](launcher.py) 负责配置和端口选择。[server.py](server.py) 提供静态资源、请求校验及业务接口。[static](static/) 保存响应式页面和主题资源。[static/app.js](static/app.js) 管理问答、Web Crypto、信纸与小卡。[cloud_guide.py](cloud_guide.py) 处理引导与信稿，[cloud_image.py](cloud_image.py) 处理配图。[local_voice.py](local_voice.py) 与 [local_image.py](local_image.py) 分别调用隔离的转写和配图进程。[static/audio](static/audio/) 保存七条 AI 合成问句。

接口相对当前地址。除标注的音频与下载外，使用 JSON，在同源页面发起请求。输入不合法会返回错误，请先检查页面提示。表内同组短名称沿用首项的父路径。

| 方法和路径 | 输入与结果 |
|---|---|
| `GET /api/letter-config` | 返回问题、示例和可选能力状态 |
| `POST /api/local-letter` | 提交 answers 给本机 Qwen，不离开本机 |
| `POST /api/generate-letter · /api/generate-image` | 仅接受 `{"sample":"fictional","confirm":true}`，固定虚构样例由服务端读取 |
| `POST /api/local-transcribe · /api/local-image` | 分别接收 WAV 音频或含 letter 的 JSON，须具备对应模型 |
| `POST /api/capsules` | 提交 id、lookup、proof、iv、ciphertext、confirmed。成功返回封存和启封时间 |
| `POST /api/capsules/lookup · status · open` | 查询候选记录，核验证明后查询时间或取回到期密文 |
| `GET /api/archive` | 仅本机后台，按条件读取编号和时间信息 |

<a id="privacy"></a>
## 数据、安全与限制

浏览器使用 Web Crypto 和 AES-GCM。SQLite 保存凭证摘要、密文、随机数及时间等。姓名和生日在本机参与凭证生成，单独填写的取信资料不发送给模型。云端整理及配图仅使用服务器内置的虚构样例，用户问答和信稿不外发。用户语音仅在本机识别。

**同名同生日可匹配同组信件。** 持有完整小卡链接或 NDEF 文件的人到期可读对应信件，两种方式均无法验证现实身份。切勿公开小卡文件或把本演示当成长期保管服务。

时间依据本机服务时钟，无法保证设备、时间或数据十年可用。模拟碰卡可在浏览器内体验。实体卡跨设备使用需另配受控 HTTPS 站点和兼容的 Web NFC 设备。未验证实体写卡、真人录音和真实十年等待。

**素材与许可**　见 [第三方来源和许可](LICENSES/THIRD_PARTY.md)、[字体来源](static/AF-Crayon-NOTICE.txt) 和 [OFL 全文](static/OFL-Xiaolai.txt)。截图与生成内容仅用于演示。

<a id="test"></a>
## 测试与故障排查

- **完整性**　在解压目录核对 [SHA256SUMS](SHA256SUMS)，覆盖除清单自身外的交付文件。macOS 可用 `shasum -a 256 -c SHA256SUMS`。Windows 可用 `Get-FileHash .\launcher.py -Algorithm SHA256` 对照相应行。
- **业务验收**　用虚构示例填未来生日，应被拒绝。改为过去日期，密封后从取信页查询，应看到倒计时且不能提前拆信。核对日历、PNG 和 NDEF 下载，后台不显示正文。
- **显示验收**　在 320、390 像素和桌面宽度切换浅色、跟随系统和深色，检查键盘焦点、字体、滚动及导出内容。打印前确认预览，屏幕主题不应反转成品。
- **脚本闪退**　在终端运行上面的 `--check`。确认使用完整的 Python 3.11+，缺少文件时重新解压，避免只复制启动脚本。
- **页面未打开**　复制终端打印的实际地址。若提示端口或系统权限问题，改用 `--port 0`。请勿关闭其他程序。
- **授权无效**　停止本次进程，检查授权变量是否指向正确用途，重启再试。不要在聊天或故障报告附上密钥。

验证范围为 macOS 上的 Chrome 桌面及窄屏模拟，云端异常采用模拟传输。未验证 Windows 实机、真实手机、付费接口和新设备上的可选模型性能。

<a id="stop"></a>
## 停止、重启和清理

在启动终端按 Ctrl+C 停止本次服务。关闭浏览器标签不会停止服务。重新双击脚本即可重启。「完成并清空」只清除本轮画面。停止服务后，可把本目录的 `capsules.local.sqlite3` 及同名附属文件一起移至安全位置再重启，以创建空库。丢失原库将无法取回原信。换端口时旧小卡链接仍指向旧地址。下载文件和剪贴板应另行清理。
