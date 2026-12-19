# #31 · 企业 AI 转型快速诊断

从一件具体的业务返工入手，比较降本、提效和调整分工三个独立试点。负责人可以核对证据、单项开发费和人工复核责任，下载可单独打开的 HTML 报告。

[快速启动](#start) · [操作示例](#walk) · [依赖与模型](#deps) · [API 配置](#cloud) · [架构与接口](#design) · [数据与边界](#privacy) · [验收与排错](#test) · [停止与清理](#stop)

> 预置问卷查看、既有历史报告回放、确定性试算和报告导出无需联网。动态访谈和任何新诊断报告都使用 Qwen4-Max，规则计算负责复核与费用估算。

## 使用场景与设计

“想上 AI”经常掩盖实际问题。以原料商行临时改量为例，仓库按旧单拣货，先要明确变更记录在哪里、由谁核对，再判断是否需要自动化。

- 动态访谈接收自由描述，最多追问十轮。可核对六家虚构企业的问卷并使用模型生成新诊断，另可查看静态报告及展会押金案例回放。
- 同一业务断点对应三种备选方案。报告分别展示评分依据、实施步骤、人工复核与验收边界。
- 单独调节元/人日和预算上限。用 CSV 保留试算结果，HTML 报告保留原始口径，两者可以对照。

<a id="start"></a>
## Quick Start 快速启动

1. 完整解压 `✅31-Enterprise-AI-Diagnosis.zip` 到可写目录。在 GitHub 整仓下载中，进入 `31-企业 AI 转型快速诊断` 或完成标记版 `✅31-企业 AI 转型快速诊断`，以包含 [launcher.py](launcher.py) 的目录为准。不要直接双击 HTML。
2. 安装 [Python 3.11 或更高版本](https://www.python.org/downloads/)，打开下列对应脚本。云端操作使用服务端环境中的 `SAIG31_API_KEY`，未设置时使用 `SAIG_API_KEY`。缺少授权时仍可进入页面，模型操作会提示配置后重试。
3. 保持终端打开。服务只监听本机，逐页检查成功后打开浏览器。端口冲突会自动改用空闲端口，以终端实际地址为准。

| 页面 | 默认地址 |
|---|---|
| 企业诊断 | `http://127.0.0.1:8731/` |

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
python3 -B -X utf8 launcher.py --no-browser --port 8731
```

<a id="walk"></a>
## 操作示例

以下五张截图来自独立版浏览器，使用虚构数据与本地功能。点击图片可放大查看。

**1.** 打开首页。选择虚构案例中的「麦穗原料商行」。

![打开首页。选择虚构案例中的「麦穗原料商行」。](docs/screenshots/01-interview.png)

**2.** 核对七项现场信息和三项决策偏好，可逐行返回修改。

![核对七项现场信息和三项决策偏好，可逐行返回修改。](docs/screenshots/02-answers.png)

**3.** 生成报告，在「方案评分」比较三个选项的依据、分数和试用计划。

![生成报告，在「方案评分」比较三个选项的依据、分数和试用计划。](docs/screenshots/03-comparison.png)

**4.** 打开「预算试算」，输入单价 500.50 元/人日和单项预算 4500 元，下载试算表。

![打开「预算试算」，输入单价 500.50 元/人日和单项预算 4500 元，下载试算表。](docs/screenshots/04-budget.png)

**5.** 点击「下载报告」。下图是浏览器打开导出 HTML 的实际结果，可打印或保存成 PDF。

![点击「下载报告」。下图是浏览器打开导出 HTML 的实际结果，可打印或保存成 PDF。](docs/screenshots/05-report.png)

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
| 云端文本模型 | 见下表 | 新诊断与访谈必需 | 生成与核对 | [比赛网关](https://llm.markyin.com/v1) 自备授权 | 是 | 是 | 可能 | 仅限本地功能 |
| 视觉识别、图片编辑、图片生成 API | 不适用 | 否 | 未使用 | 无需配置 | 否 | 否 | 否 | 无影响 |
| 地图 API、定位、摄像头 | 不适用 | 否 | 未使用 | 无需授权 | 否 | 否 | 否 | 无影响 |
| 第三方图片、外链资源 | 基础版无 | 否 | 网页资源随包提供 | 无需下载素材 | 否 | 否 | 否 | 无影响 |
| 语音识别、语音合成和麦克风 | 不适用 | 否 | 未使用 | 无需配置 | 否 | 否 | 否 | 无影响 |
| GPU、Apple Silicon | 无要求 | 否 | 基础功能走 CPU | 无需安装 | 否 | 否 | 否 | 无影响 |
| CUDA、MPS | 不适用 | 否 | 无需单独后端 | 无需配置 | 否 | 否 | 否 | 无影响 |
| 本地模型 | 无 | 否 | 结构化问卷与试算 | 无需安装 | 否 | 否 | 否 | 不影响试算 |



<a id="cloud"></a>
## API 配置与第三方服务

配置 `SAIG31_API_KEY` 或通用 `SAIG_API_KEY`。启动器管理 `SAIG_CLOUD_ENABLED`，`SAIG_MODEL` 留空或设为 `qwen4-max`。输入开场描述，逐次确认发送，最终再确认生成报告。服务中断后可在页面检查连接并重试。

云端只连接固定比赛网关，密钥只从服务端环境获得。启动器不写入文件。不要把密钥放到网页、命令参数、脚本或截图。自定义供应商地址不受支持。启动成功只表示本地服务就绪，具体模型权限和收费以服务方为准。

| 用途 | 接口 | 条件与调用量 |
|---|---|---|
| 应用推理 | `https://llm.markyin.com/v1/chat/completions` | `qwen4-max` 使用 `SAIG_API_KEY`。每次提交问题或生成报告各 1 次。按需查价时可能另有 1 次联网检索和 1 次公开网页读取。 可能计费。 |
| 成品图片 | 不适用 | 未使用，无模型、地址或变量，0 次。 |
| 测试集图片 | 不适用 | 无模型、无变量、0 次、无费用。 |

未使用图片编辑。授权失败、超时或响应未通过校验时，先核对输入和服务状态，确认额度后手动重试。重试可能再次计费。

<a id="design"></a>
## 架构与接口

```mermaid
flowchart LR
  UI["企业诊断"] -->|HTTP| S["Python 本机服务"]
  S --> D["内存中的报告摘要，浏览器中的访谈与预算"]
  S -.->|按需授权| A["比赛网关"]
  UI --> E["浏览器下载与打印"]
```

[启动器](launcher.py) 负责配置和端口选择。[server.py](server.py) 提供静态资源、请求校验及业务接口。[static](static/) 保存响应式页面和主题资源。[interview.py](interview.py) 定义题目与样例。[diagnosis.py](diagnosis.py)、[agents.py](agents.py)、[decision.py](decision.py) 负责规则判断与估算。[consult.py](consult.py) 和 [cloud.py](cloud.py) 负责动态访谈与查价。[report_html.py](report_html.py) 导出报告。[examples](examples/) 保留虚构答卷、案例回放和七份示例报告。

接口相对当前地址。除标注的音频与下载外，使用 JSON，在同源页面发起请求。输入不合法会返回错误，请先检查页面提示。表内同组短名称沿用首项的父路径。

| 方法和路径 | 输入与结果 |
|---|---|
| `GET /api/config` | 返回 questions、samples、回放和 cloudAvailable |
| `GET /examples/{id}` | 按样例编号获取 HTML，展会案例使用 exhibition |
| `POST /api/dialogue` | mode 为 cloud，dialogue 含 opening 和 turns，返回追问或核对阶段 |
| `POST /api/report` | mode 为 cloud。接收已核对的 answers，或 dialogue 和可选 searchPrices。生成三项方案需要 Qwen4-Max。 |
| `POST /api/download` | 传入原始 report，返回 HTML。报告变化或摘要失效时返回 409 |

<a id="privacy"></a>
## 数据、安全与限制

样例均为虚构资料。[展会案例](examples/exhibition.json) 为留存问答及本地改编方案，不会作为新访谈结果。动态模式将开场和已提交的轮次发送给模型。仅用脱敏并获准的资料。查价使用固定公开问题及 [官方价格页](https://help.aliyun.com/zh/model-studio/qwen4-max)，不会向该网页发送访谈或授权。无法核实的价格标为待核实。

方案三选一，费用不能直接累加。开发人日、维护和模型用量分别估算，计费假设与来源随报告列出。试算不改原报告，不构成采购报价或收益承诺。内存仅保留最近 256 个报告摘要。

**素材与许可**　见 [第三方来源和许可](LICENSES/THIRD_PARTY.md)、[字体来源](static/AF-Crayon-NOTICE.txt) 和 [OFL 全文](static/OFL-Xiaolai.txt)。截图与生成内容仅用于演示。

<a id="test"></a>
## 测试与故障排查

- **完整性**　在解压目录核对 [SHA256SUMS](SHA256SUMS)，覆盖除清单自身外的交付文件。macOS 可用 `shasum -a 256 -c SHA256SUMS`。Windows 可用 `Get-FileHash .\launcher.py -Algorithm SHA256` 对照相应行。
- **业务验收**　将人日单价改为 0，应禁止导出。输入 500.50 元并把预算改为 0，检查最低费用差额。用原报告下载 HTML，确认三项方案和来源均存在。
- **显示验收**　在 320、390 像素和桌面宽度切换浅色、跟随系统和深色，检查键盘焦点、字体、滚动及导出内容。打印前确认预览，屏幕主题不应反转成品。
- **脚本闪退**　在终端运行上面的 `--check`。确认使用完整的 Python 3.11+，缺少文件时重新解压，避免只复制启动脚本。
- **页面未打开**　复制终端打印的实际地址。若提示端口或系统权限问题，改用 `--port 0`。请勿关闭其他程序。
- **授权无效**　停止本次进程，检查授权变量是否指向正确用途，重启再试。不要在聊天或故障报告附上密钥。

验证范围为 macOS 上的 Chrome 桌面及窄屏模拟，云端异常采用模拟传输。未验证 Windows 实机、真实手机、付费接口和新设备上的可选模型性能。

<a id="stop"></a>
## 停止、重启和清理

在启动终端按 Ctrl+C 停止本次服务。关闭浏览器标签不会停止服务。重新双击脚本即可重启。重启后旧报告无法重新校验下载，需重新生成。先保存 HTML、CSV。关闭页面前请保留仍需使用的访谈内容。
