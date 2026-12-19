# #34 · 助残机器人咖啡厅远程上岗排班

在三个联动页面里体验咖啡厅远程岗位。店长查看缺岗和调班候选，员工填报时间、完成培训并计时，演示者用虚拟时钟验证模拟结算。

[快速启动](#start) · [操作示例](#walk) · [依赖与模型](#deps) · [API 配置](#cloud) · [架构与接口](#design) · [数据与边界](#privacy) · [验收与排错](#test) · [停止与清理](#stop)

> 班表、培训、计时和模拟结算通过确定性规则执行。管理台的虚构指令解析使用 Qwen4-Max，只有点击解析或主操作「模型解析并生成下周班表」时才请求模型，需要服务端授权。

## 使用场景与设计

可工作时间、培训状态和临时停工都会影响远程上岗。只排出名字无法说明员工是否能接班、哪些时段应该计费。这个网页让双方在同一班次上核对这些信息。

- 班表按员工可用时段和培训状态生成。支持本周及下周筛选、补岗、调班和导出。排班区「模型排班需求」展示固定虚构指令，Qwen4-Max 解析后填入待审班次；店长确认才应用班次。主操作生成下周班表先解析固定周班需求，按虚拟日期和结构化周末时段调整并预览。
- 员工页提供大字、按钮、文字指令与可选本地语音。培训和模拟急停等状态会影响允许的操作。
- 虚拟北京时间支持跨日演练。有效工作按秒记录，暂停时段不计入模拟结算。店长可导出结算明细。

<a id="start"></a>
## Quick Start 快速启动

1. 完整解压 `✅34-Accessible-Cafe-Scheduler.zip` 到可写目录。在 GitHub 整仓下载中，进入 `34-助残机器人咖啡厅远程上岗排班` 或完成标记版 `✅34-助残机器人咖啡厅远程上岗排班`，以包含 [launcher.py](launcher.py) 的目录为准。不要直接双击 HTML。
2. 安装 [Python 3.11 或更高版本](https://www.python.org/downloads/)，打开下列对应脚本。默认进入模型排班页，先解析固定虚构需求，再把结果放入待审班次。
3. 保持终端打开。服务只监听本机，逐页检查成功后打开浏览器。端口冲突会自动改用空闲端口，以终端实际地址为准。

| 页面 | 默认地址 |
|---|---|
| 店长 | `http://127.0.0.1:8734/00` |
| 员工示例 | `http://127.0.0.1:8734/03` |
| 模拟时钟 | `http://127.0.0.1:8734/clock` |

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
python3 -B -X utf8 launcher.py --no-browser --port 8734
```

<a id="walk"></a>
## 操作示例

以下五张截图来自独立版浏览器，使用虚构数据与本地功能。点击图片可放大查看。

**1.** 在店长页查看本周班次，按员工或缺岗状态筛选并导出。

![在店长页查看本周班次，按员工或缺岗状态筛选并导出。](docs/screenshots/01-schedule.png)

**2.** 在员工 03 的页面开始上岗。若改用 04，请先完成培训。

![在员工 03 的页面开始上岗。若改用 04，请先完成培训。](docs/screenshots/02-employee.png)

**3.** 在虚拟时钟页推进 5 分钟，回到员工页验证时间同步。

![在虚拟时钟页推进 5 分钟，回到员工页验证时间同步。](docs/screenshots/03-clock.png)

**4.** 暂停、恢复后下岗结算。示例有效时长 300 秒，按 ¥30.00/小时计算为 ¥2.50。

![暂停、恢复后下岗结算。示例有效时长 300 秒，按 ¥30.00/小时计算为 ¥2.50。](docs/screenshots/04-settlement.png)

**5.** 店长进入「结算」复核记录并导出模拟结算 CSV。

![店长进入「结算」复核记录并导出模拟结算 CSV。](docs/screenshots/05-records.png)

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
| 云端文本模型 | 见下表 | 否 | 按需推理 | [比赛网关](https://llm.markyin.com/v1) 自备授权 | 是 | 是 | 可能 | 仅限本地功能 |
| 视觉识别、图片编辑、图片生成 API | 不适用 | 否 | 未使用 | 无需配置 | 否 | 否 | 否 | 无影响 |
| 地图 API、定位、摄像头 | 不适用 | 否 | 未使用 | 无需授权 | 否 | 否 | 否 | 无影响 |
| 第三方图片、外链资源 | 基础版无 | 否 | 网页资源随包提供 | 无需下载素材 | 否 | 否 | 否 | 无影响 |
| 语音识别、语音合成和麦克风 | 浏览器可选 | 否 | 可选本地语音识别及浏览器本地中文朗读，无云端语音 API。麦克风需明确授权。无模型或无权限时仍可点按和输入文字。 | 浏览器站点设置 | 否 | 麦克风 | 否 | 可键入 |
| GPU、Apple Silicon | 无要求 | 否 | 基础功能走 CPU | 无需安装 | 否 | 否 | 否 | 无影响 |
| CUDA、MPS | 不适用 | 否 | 无需单独后端 | 无需配置 | 否 | 否 | 否 | 无影响 |
| SenseVoice int8 | sherpa-onnx 2.0.4 + NumPy | 否 | POSIX 实时字幕 | [模型](https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17) 与 [运行库](https://pypi.org/project/sherpa-onnx/) | 下载时 | 见许可 | 本机资源 | 无实时字幕 |
| Whisper small / base | pywhispercpp 1.5.1 + NumPy | 否 | 本地整句识别 | [权重](https://huggingface.co/ggerganov/whisper.cpp) 与 [运行库](https://pypi.org/project/pywhispercpp/) | 下载时 | 见许可 | 本机资源 | 仍可使用文字指令 |

### 可选本地模型

基础包不包含权重和虚拟环境。来源、版本、SHA-256 与许可见 [公共模型库](https://github.com/pdbsy/SAIG-2026/tree/main/model)。下载后按清单核验。在完整仓库根目录运行 `python3 model/restore.py 34` 即可恢复本题模型；恢复工具支持普通目录名和带 ✅ 的完成标记目录。随包独立运行时请将核验后的本机模型文件放在以下路径。不要只复制指向其他电脑的符号链接。启动检查仅判断资源就绪条件，速度和内存占用随设备而变。

任选一套。使用与网页相同版本的 Python，按下方命令装在项目独立目录。SenseVoice 需要 POSIX 管道和 `models/sense-voice/` 下的 `model.int8.onnx`、`tokens.txt`。Whisper 读取 `models/ggml-small-q5_1.bin` 或 `models/ggml-base.bin`，也支持 PATH 中的 whisper-server。

```sh
python3 -m pip install --target .sense-runtime sherpa-onnx==2.0.4 numpy
python3 -m pip install --target .voice-runtime pywhispercpp==1.5.1 numpy
```

<a id="cloud"></a>
## API 配置与第三方服务

网页管理台排班区有「模型排班需求」面板，从服务端 `SAIG34_API_KEY` 或 `SAIG_API_KEY` 自动取得授权，只接受服务器内置的 `week`、`extra`、`ambiguous` 样例编号；固定虚构指令解析全部使用 Qwen4-Max，失败时提示错误供重试。展开折叠项与选择样例不会调用模型。点击「解析班次」或「模型解析并生成下周班表」后出现模型待审班次；缺失授权或模型响应错误时显示原因，可主动重试。店长点击确认后才应用该次解析结果，现有班表、人工安排、急停状态和计时均经服务端校验；状态变动后旧预览失效，不会自动覆盖。

云端只连接固定比赛网关，密钥只从服务端环境获得。启动器不写入文件。不要把密钥放到网页、命令参数、脚本或截图。自定义供应商地址不受支持。启动成功只表示本地服务就绪，具体模型权限和收费以服务方为准。

| 用途 | 接口 | 条件与调用量 |
|---|---|---|
| 应用推理 | `https://llm.markyin.com/v1/chat/completions` | 打开网页 0 次。仅点击管理台解析或主生成操作调用 `/api/parse` 并指定内置样例时，`qwen4-max` 使用 `SAIG_API_KEY`，每次点击最多 1 次。只接受三条内置虚构指令，结果须与规则核对。 可能计费。 |
| 成品图片 | 不适用 | 未使用，无模型、地址或变量，0 次。 |
| 测试集图片 | 不适用 | 无模型、无变量、0 次、无费用。 |

未使用图片编辑。授权失败、超时或响应未通过校验时，先核对输入和服务状态，确认额度后手动重试。重试可能再次计费。

<a id="design"></a>
## 架构与接口

```mermaid
flowchart LR
  UI["店长 / 员工示例 / 模拟时钟"] -->|HTTP| S["Python 本机服务"]
  S --> D["进程中的虚构员工、班表和计时记录"]
  S -.->|按需授权| A["比赛网关"]
  UI --> E["浏览器下载与打印"]
```

[启动器](launcher.py) 负责配置和端口选择。[server.py](server.py) 提供静态资源、请求校验及业务接口。[static](static/) 保存响应式页面和主题资源。[server.py](server.py) 存放排班约束、计时与结算。[app.js](static/app.js) 是店长端，[employee.js](static/employee.js) 和 [week.js](static/week.js) 管理员工操作与可用时段。[clock.js](static/clock.js) 控制虚拟时间。[voice.py](voice.py) 管理本机语音进程。

接口相对当前地址。除标注的音频与下载外，使用 JSON，在同源页面发起请求。输入不合法会返回错误，请先检查页面提示。表内同组短名称沿用首项的父路径。

| 方法和路径 | 输入与结果 |
|---|---|
| `GET /api/state · /api/{NN}/state` | 返回店长或指定员工视图，NN 为 01 至 20 |
| `POST /api/replacements` | 按 shift_id 返回符合条件的替班人员 |
| `POST /api/action · /api/{NN}/action` | 根据 action 更新班表、时钟或员工状态，返回 message 和 state |
| `GET /api/voice/status` | 查询可用语音引擎和字幕能力 |
| `POST /api/voice/preview · transcribe` | audio 为 Base64 编码的 WAV，返回 text 和 final |
| `POST /api/parse` | 仅接受 JSON `{"sample":"week"}`、`{"sample":"extra"}` 或 `{"sample":"ambiguous"}`；管理台调用云端模型解析示例，返回 model、mode、proposal 与已核验的 shifts 作为待审班次；只接受内置样例、固定目标和对应周一日期。解析不写入班表，店长确认 proposal 才应用 |

<a id="privacy"></a>
## 数据、安全与限制

内置 20 名虚构员工，日期和费率均为演练设定。语音使用本机录音与识别，识别子进程不接收云端密钥。员工编号路径只用于切换视图，未提供身份认证。任何本机访问者都能打开店长和时钟页面。

演练为单座模拟。排班按开始日计，每人每天最多一班。虚拟急停不会控制实体设备，不可用于安全联锁。未接入机器人、工资发放、真实通知或考勤系统。未实测真人连续语音与辅助设备。

**素材与许可**　见 [第三方来源和许可](LICENSES/THIRD_PARTY.md)、[字体来源](static/AF-Crayon-NOTICE.txt) 和 [OFL 全文](static/OFL-Xiaolai.txt)。截图与生成内容仅用于演示。

<a id="test"></a>
## 测试与故障排查

- **完整性**　在解压目录核对 [SHA256SUMS](SHA256SUMS)，覆盖除清单自身外的交付文件。macOS 可用 `shasum -a 256 -c SHA256SUMS`。Windows 可用 `Get-FileHash .\launcher.py -Algorithm SHA256` 对照相应行。
- **业务验收**　员工 04 未培训时不能上岗。员工 03 可上岗，推进虚拟时间后暂停、恢复并下岗。核对员工收入和店长 CSV，检查暂停时间未计费。
- **显示验收**　在 320、390 像素和桌面宽度切换浅色、跟随系统和深色，检查键盘焦点、字体、滚动及导出内容。打印前确认预览，屏幕主题不应反转成品。
- **脚本闪退**　在终端运行上面的 `--check`。确认使用完整的 Python 3.11+，缺少文件时重新解压，避免只复制启动脚本。
- **页面未打开**　复制终端打印的实际地址。若提示端口或系统权限问题，改用 `--port 0`。请勿关闭其他程序。
- **授权无效**　停止本次进程，检查授权变量是否指向正确用途，重启再试。不要在聊天或故障报告附上密钥。

验证范围为 macOS 上的 Chrome 桌面及窄屏模拟，云端异常采用模拟传输。未验证 Windows 实机、真实手机、付费接口和新设备上的可选模型性能。

<a id="stop"></a>
## 停止、重启和清理

在启动终端按 Ctrl+C 停止本次服务。关闭浏览器标签不会停止服务。重新双击脚本即可重启。店长可点「重置样例」。停止服务也会丢弃本次排班和结算，先导出本周筛选结果及结算明细。浏览器本地偏好可从站点设置清除。
