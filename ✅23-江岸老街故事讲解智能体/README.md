# 江岸拾遗 · 江岸老街故事讲解智能体

> 普通启动读取 `SAIG23_API_KEY` 或 `SAIG_API_KEY`。已有证据的问答默认调用模型返回讲解全文及对应史实编号，只有全文与已核验史实一致才显示模型回答，原始出处另列供对照。未知问题直接提示资料不足。无授权、超时或结果无效时明确提示配置或重试，可直接打开史料清单。模型仅接收公开史实和固定建筑名，不发送访客原问句。


游客走在江岸老街，可能只记得一栋楼的别名。先选建筑或直接提问，在中英文讲解之间切换，再沿事实编号找到原始出处。

[快速启动](#start) · [操作图解](#tour) · [依赖](#requirements) · [API 配置](#cloud) · [架构与接口](#design) · [隐私与数据](#data) · [验收与排障](#checks) · [许可](LICENSES/THIRD_PARTY.md)

> 默认打开本机样例页面，模型功能需要授权。页面中的样例、规则计算和云端响应分别标明。请勿输入真实受限数据。

十处建筑共用一份有出处的资料库。检索识别别名及简短追问，答案标注所依据的事实，支持查询和导出出处。问题过于具体、跨楼歧义或资料不足时会提示补充。

<a id="start"></a>
## Quick Start 快速启动

完整解压后进入 `✅23-江岸老街故事讲解智能体`，或独立包 `✅23-Old-Street-Guide`。如尚未安装 Python，先从 [Python 官网](https://www.python.org/downloads/) 安装完整版 3.11 或更新版本。无需搭建开发工作区。

| 系统 | 双击 | 在本题目录手动启动 |
|---|---|---|
| macOS | `Start.command` | `sh Start.command` |
| Windows | `Start.bat` | PowerShell 执行 `.\Start.bat` 或 `py -3 -B launcher.py` |
| Linux | 使用终端 | `python3 -B launcher.py` |

页面准备就绪后自动打开[默认本机入口](http://127.0.0.1:8723/)。端口占用时保留原进程并另选端口。请使用终端显示的实际网址，按 Ctrl+C 停止，重新双击可重启。手机窄屏可用浏览器设备预览检查。回环地址仅限当前设备，真机跨设备访问需另行配置受控站点。

```sh
python3 -B launcher.py --check
python3 -B launcher.py --port 0 --no-browser
```

第一条自检后退出。第二条只打印网址，0 表示自动选端口，也可以指定 1024–65535 中的可用端口。Windows 可把 `python3` 换成 `py -3`。

<a id="tour"></a>
## 跟着操作一次

输入「巴公房子哪年建成？」并点击提问。选 EN 复查英文。接着问「巴公房子具体哪一天建成的？」检查是否区分已知年份与未证实的日期。打开「查史实与导出出处」，检索巴公房子。

以下为此前 Chrome 实拍的虚构样例截屏，用于操作示意，未调用付费模型。当前涉及模型的步骤以本页说明为准。

**1　在手机选择巴公房子**

![在手机选择巴公房子](docs/screenshots/01-street.png)

**2　询问建成年份并查看出处**

![询问建成年份并查看出处](docs/screenshots/02-answer.png)

**3　切换到英文阅读同一组事实**

![切换到英文阅读同一组事实](docs/screenshots/03-english.png)

**4　前往下一栋建筑**

![前往下一栋建筑](docs/screenshots/04-next.png)

**5　通过关键词检索事实与编号**

![通过关键词检索事实与编号](docs/screenshots/05-evidence.png)

<a id="requirements"></a>
## 依赖与运行条件

| 组件与必要性 | 版本、用途和安装 | 联网、授权与费用 | 缺失影响 |
|---|---|---|---|
| Python，必需 | [3.11+ 完整版](https://www.python.org/downloads/)，提供回环 HTTP 服务。独立运行不需要数据库服务 | 下载安装需网络，运行本地，免费 | 无法启动 |
| 浏览器，必需 | 近期 [Chrome](https://www.google.com/chrome/) 或 [Edge](https://www.microsoft.com/edge/download)，启用 JS。 | 页面与确定性操作本地运行，模型请求按用量计费 | 页面交互不可用 |
| 界面字体，随包 | [AF Crayon Hand 0.5](static/AF-Crayon-NOTICE.txt)，WOFF2 | 本地加载，OFL，无费用 | 校验失败需重新解压 |
| 开发与自动化，仅开发者 | [Node.js 22+ 与 npm](https://nodejs.org/)、[Playwright 1.x](https://playwright.dev/) 与本机 Chrome，在单独测试目录用 `npm install -D playwright@1` | 安装需网络，无推理费用 | 影响自动化复测，不影响运行 |
| 语音输入与播放，可选 | 浏览器系统语音或本机 SenseVoice，见下方说明。浏览器可能需安装目标语音包 | 麦克风需授权，系统听写是否联网由设备决定 | 继续使用中英文字 |

基础流程无须安装 pip 包、npm 运行库、独立数据库、GPU 驱动套件、CUDA、Apple Silicon 或 MPS。无需摄像头、定位权限、地图 API 或外部 CDN。桌面建议预留浏览器、解压及导出空间，未标定最低内存或每秒处理量。

### 本机听写组件

可选的 [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) 运行时和 [SenseVoiceSmall](https://huggingface.co/FunAudioLLM/SenseVoiceSmall) 量化模型不随包分发。可用匹配本机架构的 Python 3.11–3.13 在独立虚拟环境中准备 `sherpa-onnx==2.0.4` 和 NumPy。程序识别项目内的 `.sense-runtime/sherpa_onnx`、`.sense-runtime/numpy` 和 `models/sense-voice/` 下的 `model.int8.onnx`、`tokens.txt`。运行库必须匹配启动所用 Python 的 ABI。仅在模型与组件均已准备并获授权后才尝试本机听写。使用 CPU，响应时间取决于设备及录音长度。未实测当前下载设备的麦克风。

<a id="cloud"></a>
## API 配置与费用

比赛模型功能需要服务端授权。普通启动自动读取 `SAIG23_API_KEY`，其次读取 `SAIG_API_KEY`。如需在终端隐藏输入授权，可停止原进程后执行以下命令。不写入配置文件，不向前端返回。未配置时仍可打开页面，模型操作会提示配置。

```sh
python3 -B launcher.py --cloud
```

固定网关为 `https://llm.markyin.com/v1`，不接受自定义地址。下表路径接在网关之后。启动仅检查授权格式，无法证明账户额度、模型权限或联网状态。默认启动及自检均为零付费调用。每次手动请求或重试可能计费，按服务方实际授权与计价执行。

| 用途 | 接口、模型与触发条件 |
|---|---|
| 应用推理 | 文字 · `/chat/completions`，`qwen3.8-flash`，可用 `SAIG_TEXT_MODEL` 选择 `qwen4-max`。有据提问默认请求模型返回讲解全文与候选事实编号，通常 0–1 次。未命中时提示资料不足。模型讲解全文须与已核验原句一致，实际输出及独立出处均显示。资料库检索始终可直接使用。 |
| 成品图片生成 | 不使用，0 次。 |
| 测试集图片生成 | 不使用，0 次，无配置和费用。 |

未接图片编辑接口。服务报错时先核对网络、可用模型及配额，再由用户选择重试。不要将密钥放进网址、命令行、浏览器、截图或说明文件。

<a id="design"></a>
## 架构与接口

```mermaid
flowchart LR
    A["选楼、文字或听写"] --> B["检索和核对事实编号"] --> C["双语解说及来源"]
    S["Python 本机服务"] --> B
    S -.显式启用.-> G["比赛网关"]
```

[launcher.py](launcher.py) 校验资源、配置进程和端口。[server.py](server.py) 提供同源页面与 JSON 接口。[网页入口](static/index.html) 与 [交互脚本](static/app.js) 同时服务桌面和手机。`docs/screenshots/` 存放演示截图，[SHA256SUMS](SHA256SUMS) 覆盖其余公开文件。

| 方法与路径 | 输入与返回 |
|---|---|
| `GET /api/catalog、/sources` | 读取建筑列表、可用能力与出处清单 |
| `POST /api/ask` | 提交 building、question、language，可带 previous。问题限 1–250 字，返回证据与状态 |
| `GET /api/voice、POST /api/transcribe` | 在设备和服务能力允许时播放讲解或识别短录音 |

接口供同源网页使用。参数不合要求或服务异常时请看页面错误提示，修正后再试。保留应用内的确认步骤。

<a id="data"></a>
## 数据、隐私与清理

引用范围与出处见[史料清单](sources.html)。原文链接需要网络。检索仅覆盖收录的事实，不能据此判断开放时间、票价或最新经营状况。访客问题由当前页面的服务处理，云端只接收候选公开事实与必要的公开名称提示。退出页面清空当前提问上下文。

托管模式还需要独立网关、账号授权和数据隔离。独立启动器会拒绝继承 `SAIG_TENANT`，勿将回环服务直接暴露到公网。 讲解原文与出处均可从页面打开。云端不可用时可以继续查阅事实表。 清理浏览器中的主题偏好可删除本站点数据。下载的文件由使用者保管，不随停止服务删除。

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
