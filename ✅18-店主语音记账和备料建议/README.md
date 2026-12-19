# 小店账本 · 店主语音记账和备料建议

> 本机录入模型使用 Qwen2.5-Coder 7B Instruct，需按模型恢复清单安装运行时与 GGUF。录入默认调用本机模型，不提供规则替代选项。缺失或结果与按分复核不符时拒绝入账、保留输入。托管账本提供人工录入和确定性金额核算；云端仅用于固定虚构测试句，不发送真实账本。


收摊后，店主还要把零散的销售和进货变成明天的备料单。用一句话记多笔流水，先核对数量、单价和方向，再按营业日入账。报表中的收支差只扣进货款，不能用作利润。

[快速启动](#start) · [操作图解](#tour) · [依赖](#requirements) · [API 配置](#cloud) · [架构与接口](#design) · [隐私与数据](#data) · [验收与排障](#checks) · [许可](LICENSES/THIRD_PARTY.md)

> 本机录入核算需恢复 Qwen2.5-Coder 7B 及 llama.cpp；查看既有账本和确定性报表无需比赛 API 密钥。页面中的样例、规则计算和云端响应分别标明。请勿输入真实受限数据。

每笔用整数分核算，无法确定的金额保留待确认。疑似重复会提醒，已核对记录需先解除核对才能更正。每页最多核对 50 笔，筛选导出和打印覆盖全部匹配页。备料按已有销售记录日求均值，允许标注零销量或提前售罄，模拟天气可调。

<a id="start"></a>
## Quick Start 快速启动

完整解压后进入 `✅18-店主语音记账和备料建议`，或独立包 `✅18-Shop-Ledger`。如尚未安装 Python，先从 [Python 官网](https://www.python.org/downloads/) 安装完整版 3.11 或更新版本。无需搭建开发工作区。

| 系统 | 双击 | 在本题目录手动启动 |
|---|---|---|
| macOS | `Start.command` | `sh Start.command` |
| Windows | `Start.bat` | PowerShell 执行 `.\Start.bat` 或 `py -3 -B launcher.py` |
| Linux | 使用终端 | `python3 -B launcher.py` |

页面准备就绪后自动打开[默认本机入口](http://127.0.0.1:8718/)。端口占用时保留原进程并另选端口。请使用终端显示的实际网址，按 Ctrl+C 停止，重新双击可重启。手机窄屏可用浏览器设备预览检查。回环地址仅限当前设备，真机跨设备访问需另行配置受控站点。

```sh
python3 -B launcher.py --check
python3 -B launcher.py --port 0 --no-browser
```

第一条自检后退出。第二条只打印网址，0 表示自动选端口，也可以指定 1024–65535 中的可用端口。Windows 可把 `python3` 换成 `py -3`。

<a id="tour"></a>
## 跟着操作一次

输入「卖了三杯豆浆，每杯五元」。核对收入 ¥15.00，再确认入账。用收据逐笔比对后点「确认核对」。另试一条没有金额的口述，检查系统是否要求补充。语音条件不足时，可用设备听写或文字。

以下为此前 Chrome 实拍的虚构样例截屏，用于操作示意，未调用付费模型。当前涉及模型的步骤以本页说明为准。

**1　在手机确认营业日和本日收支**

![在手机确认营业日和本日收支](docs/screenshots/01-ledger.png)

**2　点「一销一进」再核对两笔金额**

![点「一销一进」再核对两笔金额](docs/screenshots/02-review.png)

**3　确认入账，切换雨天查看建议用量**

![确认入账，切换雨天查看建议用量](docs/screenshots/03-supplies.png)

**4　核对品名、单位和备货单**

![核对品名、单位和备货单](docs/screenshots/04-catalog.png)

**5　筛选报表，勾选本页待核对的流水**

![筛选报表，勾选本页待核对的流水](docs/screenshots/05-reconcile.png)

<a id="requirements"></a>
## 依赖与运行条件

| 组件与必要性 | 版本、用途和安装 | 联网、授权与费用 | 缺失影响 |
|---|---|---|---|
| Python，必需 | [3.11+ 完整版](https://www.python.org/downloads/)，提供回环 HTTP 服务。[SQLite](https://sqlite.org/) 随 Python 提供，需可写项目目录 | 下载安装需网络，运行本地，免费 | 无法启动 |
| 浏览器，必需 | 近期 [Chrome](https://www.google.com/chrome/) 或 [Edge](https://www.microsoft.com/edge/download)，启用 JS。 | 本机 Qwen 核算在本机运行，固定云端对照可能按用量计费 | 页面交互不可用 |
| 界面字体，随包 | [AF Crayon Hand 0.5](static/AF-Crayon-NOTICE.txt)，WOFF2 | 本地加载，OFL，无费用 | 校验失败需重新解压 |
| 开发与自动化，仅开发者 | [Node.js 22+ 与 npm](https://nodejs.org/)、[Playwright 1.x](https://playwright.dev/) 与本机 Chrome，在单独测试目录用 `npm install -D playwright@1` | 安装需网络，无推理费用 | 影响自动化复测，不影响运行 |
| 本机语音，可选 | [SenseVoiceSmall](https://huggingface.co/FunAudioLLM/SenseVoiceSmall) 的 sherpa-onnx 量化版。见下方准备方法 | 下载需网络，遵守模型许可。启用麦克风需授权 | 改用文字或系统听写 |
| 本机录入金额核算，必需 | [llama.cpp](https://github.com/ggml-org/llama.cpp) 的 llama-completion 和 [Qwen2.5-Coder 7B](https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct) 兼容 GGUF，分别放在 `.local-llm/llama-completion` 和 `.local-llm/qwen.gguf` | 另行下载并核对许可。速度和内存取决于量化版本，建议先用单笔试算 | 需安装模型后才能执行本机录入核对 |

网页和确定性报表无须安装 pip 包、npm 运行库、独立数据库、GPU 驱动套件、CUDA、Apple Silicon 或 MPS。无需摄像头、定位权限、地图 API 或外部 CDN。桌面建议预留浏览器、解压及导出空间，未标定最低内存或每秒处理量。

### 本机听写组件

可选的 [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) 运行时和 [SenseVoiceSmall](https://huggingface.co/FunAudioLLM/SenseVoiceSmall) 量化模型不随包分发。可用匹配本机架构的 Python 3.11–3.13 在独立虚拟环境中准备 `sherpa-onnx==2.0.4` 和 NumPy。程序识别项目内的 `.sense-runtime/sherpa_onnx`、`.sense-runtime/numpy` 和 `models/sense-voice/` 下的 `model.int8.onnx`、`tokens.txt`。运行库必须匹配启动所用 Python 的 ABI。仅在模型与组件均已准备并获授权后才尝试本机听写。使用 CPU，响应时间取决于设备及录音长度。未实测当前下载设备的麦克风。

<a id="cloud"></a>
## API 配置与费用

比赛 API 仅用于独立的固定虚构句子对照，不参与本机核价。普通启动读取 `SAIG18_API_KEY` 或 `SAIG_API_KEY`。如需在终端隐藏输入授权，可停止原进程后执行以下命令。密钥不写入文件或前端；本机核算需要已安装的 Qwen，无需比赛 API 密钥。

```sh
python3 -B launcher.py --cloud
```

固定网关为 `https://llm.markyin.com/v1`，不接受自定义地址。下表路径接在网关之后。启动仅检查授权格式，无法证明账户额度、模型权限或联网状态。默认启动及自检均为零付费调用。每次手动请求或重试可能计费，按服务方实际授权与计价执行。

| 用途 | 接口、模型与触发条件 |
|---|---|
| 应用推理 | 文字 · `/chat/completions`，`qwen3.8-flash`。手动选择内置虚构句子复核字段，每次 1 次。自由输入、账本和音频不发送云端。 |
| 成品图片生成 | 不使用，0 次。 |
| 测试集图片生成 | 不使用，0 次，无配置和费用。 |

未接图片编辑接口。服务报错时先核对网络、可用模型及配额，再由用户选择重试。不要将密钥放进网址、命令行、浏览器、截图或说明文件。

<a id="design"></a>
## 架构与接口

```mermaid
flowchart LR
    A["文字或本机听写"] --> B["结构化待确认条目"] --> C["SQLite 账本与营业日报"]
    S["Python 本机服务"] --> B
    S -.显式启用.-> G["比赛网关"]
```

[launcher.py](launcher.py) 校验资源、配置进程和端口。[server.py](server.py) 提供同源页面与 JSON 接口。[网页入口](static/index.html) 与 [交互脚本](static/app.js) 同时服务桌面和手机。`docs/screenshots/` 存放演示截图，[SHA256SUMS](SHA256SUMS) 覆盖其余公开文件。

| 方法与路径 | 输入与返回 |
|---|---|
| `GET /api/config` | 获取录入模式及可用能力 |
| `POST /api/preview → /api/commit` | 前者提交 day、text，后者只确认返回的 token。过期后重新预览 |
| `POST /api/dashboard、/api/reconcile` | 查营业日与流水，提交 ids、revision、cleared 批量核对 |
| `POST /api/cloud-fixture` | 按样例编号比对字段，结果不入账 |

接口供同源网页使用。参数不合要求或服务异常时请看页面错误提示，修正后再试。保留应用内的确认步骤。

<a id="data"></a>
## 数据、隐私与清理

店主 A 的虚构面馆含 30 天、150 笔初始流水。样例豆浆与面条用量、天气系数和配方仅供练习。新账本从空记录开始。规则不能推断真实库存、损耗或采购周期。首次运行建立 `.local/ledger.sqlite3`。重启保留账本，清理前先导出并备份，停服后移走该数据库及其同名旁文件，再启动重建。

托管模式还需要独立网关、账号授权和数据隔离。独立启动器会拒绝继承 `SAIG_TENANT`，勿将回环服务直接暴露到公网。 [tenant_store.py](tenant_store.py) 仅供另行配置的 Linux 容器使用，一店一卷，业务状态与操作审计同事务提交。独立启动无需安装 fcntl。 演示账本的登录仅用于本机试用，勿复用真实密码。 清理浏览器中的主题偏好可删除本站点数据。下载的文件由使用者保管，不随停止服务删除。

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
