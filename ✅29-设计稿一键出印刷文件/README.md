# 叠印 · 设计稿一键出印刷文件

一条客户留言可能同时提到印量、成品尺寸和出血。叠印把这些要求拆成可核对的字段，让设计人员先看净尺寸与出血边界，再决定哪些设计可以交印。每款独立出一份 PDF，200 张印量也只生成一份文件。

[快速启动](#quick-start) · [操作示例](#walkthrough) · [业务流程](#workflow) · [依赖](#requirements) · [模型与授权](#models) · [架构](#architecture) · [接口](#api) · [数据](#privacy) · [验收](#validation) · [排障](#help) · [许可](#licenses)

<a id="quick-start"></a>
## Quick Start 快速启动

下载并完整解压 **✅29-Print-Preflight.zip**，或进入仓库内的本题目录（完成标记目录名为 `✅29-设计稿一键出印刷文件`）。找到与本说明同级的 [launcher.py](launcher.py)。第一次建议直接试用虚构样例，**无须密钥、模型或联网**。

| 平台 | 操作 |
|---|---|
| macOS | 双击 [Start.command](Start.command)。如解压后没有执行权限，先在本目录运行 `chmod +x Start.command`，再执行 `./Start.command`。 |
| Windows | 完整解压后双击 [Start.bat](Start.bat)。找不到 Python 时安装带启动器的 Python 3.11+，重新打开终端。 |
| 手动 | 在项目目录运行下方命令。Windows 将 `python3` 换成 `py -3`。 |

```sh
python3 -B launcher.py
```

终端出现「已就绪」后浏览器自动打开。默认地址为 `http://127.0.0.1:8729/`。端口已占用时自动换用空闲端口，以终端打印为准。不要直接打开 HTML。以下命令可分别使用，第一条只检查，第二条手选端口且不打开浏览器，第三条由系统分配端口。

```sh
python3 -B launcher.py --check
python3 -B launcher.py --port 8729 --no-browser
python3 -B launcher.py --port 0
```

**首次体验**　在开幕邀请卡点「使用随单规格」→「确认规格并预检」→ 查看净尺寸、出血和 PPI →「生成印刷 PDF」→ 下载。换用自己的设计时，先点「新建工单」，选择净尺寸 PNG 或 JPEG，手填尺寸、材质、印量。

<a id="walkthrough"></a>
## 五步操作示例

截图来自实际浏览器的虚构演示。

**01**　用已配置的本机 Qwen 读取虚构留言。未安装模型时用「使用随单规格」也可继续。

![用已配置的本机 Qwen 读取虚构留言。未安装模型时用「使用随单规格」也可继续。](docs/screenshots/01-order.png)

**02**　校对净尺寸 90 × 54 mm、单边出血 3 mm、含出血 96 × 60 mm 和有效 304.80 PPI。

![校对净尺寸 90 × 54 mm、单边出血 3 mm、含出血 96 × 60 mm 和有效 304.80 PPI。](docs/screenshots/02-proof.png)

**03**　生成文件后检查回读记录，下载单页 PDF 并复制交印说明。

![生成文件后检查回读记录，下载单页 PDF 并复制交印说明。](docs/screenshots/03-delivery.png)

**04**　切换到聊天缩略图。有效分辨率仅 152.40 PPI，须换原图。

![切换到聊天缩略图。有效分辨率仅 152.40 PPI，须换原图。](docs/screenshots/04-low-resolution.png)

**05**　「导入尺寸表」中试用十款样稿。此处仅勾选两款，生成范围与预检范围分开。

![「导入尺寸表」中试用十款样稿。此处仅勾选两款，生成范围与预检范围分开。](docs/screenshots/05-batch-review.png)

<a id="workflow"></a>
## 业务流程与已知限制

### 单件与批量制版

1. 单件可用随单规格、手填或本机模型提取。模型一次处理 1–240 字的单款留言，按原文核对宽、高、出血和材质。印量由网页另行提示，请人工确认。修改规格、切换工单或调整勾选会撤掉旧下载链接。
2. 多款设计选择「导入尺寸表」，取用模板或试用十款虚构样稿。每个部件填一行。按文件名匹配，省去整列文件名时按编号匹配。单位可用 mm、cm、m 或 in。以下两行分别代表内卡和封套。

```csv
物料编号,部件名称,文件名,宽,高,单位,出血,出血单位,材质
INV-01,内卡,card.png,90,54,mm,3,mm,300克铜版纸
INV-02,封套,sleeve.jpg,210,75,mm,3,mm,250克白卡纸
```

3. 「只看拦截行」可定位错配、缺项、低清稿。核对编号后替换同名文件，更换件需重新勾选。未改文件复用像素检查结果，制版时重新读取选中原图。全批预检 CSV 列出所有状态，交付 ZIP 只含选中成品和核验表。
4. 以宽高像素分别除以成品英寸数，取较小值。低于 300 PPI 或比例偏差超过 1 像素时拦截。出血按同色边缘铺底或镜像延展，透明区域合成白底。放大核对边缘文字、裁切线和材质。彩色辅助线不印出。

**限制**　每批 1–30 行，UTF-8 CSV 最多 256 KB。单图最多 40 MB、2400 万像素，长边最多 12000 px。净尺寸各边最多 2000 mm，单边出血须为正、最多 30 mm 且小于短边。仅支持净尺寸 PNG/JPEG。输出单页 RGB PDF 1.4，不直接读取 AI、PSD、CDR 或 PDF，不做 CMYK、PDF/X 转换。纸张、胶型和色彩由印厂确认。

<a id="requirements"></a>
## 系统要求与依赖矩阵

适用于能运行 Python 3.11+ 和现代浏览器的电脑。macOS 上使用 Chrome 验证，Windows 脚本尚未在 Windows 实机验证。支持窄屏响应式布局。独立启动只监听本机，手机无法直接访问另一台电脑的回环地址。大文件处理需要额外内存，请先从小样本开始，未测定最低硬件配置。

| 依赖 | 版本或能力 | 必需 | 用途 | 安装与来源 | 网络 | 授权 | 费用 | 缺少时 |
|---|---|---|---|---|---|---|---|---|
| Python | 3.11+ 标准库 | 是 | 启动、HTTP 服务 | [官方安装包](https://www.python.org/downloads/) | 下载时 | 无需账户 | 无 | 无法启动 |
| 浏览器 | 近期 Chrome，实测 159 | 是 | 页面、文件、打印 | [Chrome](https://www.google.com/chrome/) | 下载时 | 无需登录 | 无 | 无法操作 |
| AF Crayon Hand | 0.5 WOFF2 | 是 | 中文手写字体 | 随包，见文末 | 否 | OFL 1.1 | 无 | 启动自检报错 |
| Qwen2.5-Coder | 7B Instruct Q4_K_M | 否 | 从留言提取规格 | [模型文件](https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct-GGUF/tree/13fb94bfda8c8cf22497dc57b78f391a9acb426a)，见下节 | 下载时 | Apache-2.0 | 本机资源 | 无本机推理 |
| llama.cpp | 本机验证 b13171 系列 | 否 | 离线执行模型 | [上游构建](https://github.com/ggml-org/llama.cpp/releases) | 下载时 | MIT | 本机资源 | 无本机推理 |
| 比赛文本服务 | qwen3.8-flash | 否 | 固定示例 | [比赛服务](https://llm.markyin.com/v1)，自行配置 | 是 | 自备授权 | 可能 | 仅关闭云端示例 |
| 开发自动化 | Node.js 24、Playwright 1.62 | 否 | 可选浏览器回归 | [Node.js](https://nodejs.org/)，用随附 npm 在测试目录安装 [Playwright](https://playwright.dev/) | 安装时 | 无需账户 | 无 | 仍可手动验收 |

- 基础运行不需要 npm、Node.js、Python 或 JavaScript 第三方包、虚拟环境、数据库服务器、GPU、CUDA、Apple Silicon 或 MPS。无业务数据库。前端脚本、字体和图形均在包内，不依赖 CDN 或第三方图片。
- 无需摄像头。无需麦克风、定位、地图、语音识别、语音合成、视觉识别、图片编辑或图片生成 API。
- 开发可直接修改源文件并重启，无前端构建步骤。自动化工具只用于开发验收，独立包不含测试夹具。另用 [Pillow](https://pypi.org/project/pillow/)、[pypdf](https://pypi.org/project/pypdf/) 和 [pypdfium2](https://pypi.org/project/pypdfium2/) 对输出做独立回读，按需在测试虚拟环境安装。

<a id="models"></a>
## 模型与 API 配置

| 用途 | 模型、接口和变量 | 预计调用 | 费用风险 |
|---|---|---|---|
| 应用推理 | 可选 `qwen3.8-flash` · `https://llm.markyin.com/v1/chat/completions` · `SAIG_API_KEY` | 每次主动生成固定示例 1 次 | 取决于账户授权与计费，未进行付费验证 |
| 成品图片生成 | 不使用，无模型、接口或变量 | 0 | 无 |
| 测试数据集图片生成 | 不使用，无模型、接口或变量 | 0 | 无 |

在「操作指南 → 用固定示例测试云端解析 → 云端整理示例规格」核对预置横卡文字。禁止转发文件、原稿、自填规格和客户留言。

独立版由下载者自行提供比赛服务授权。默认启动关闭云端，即使存在环境变量也不会发起推理。仅需本机功能时跳过本节。

```sh
python3 -B launcher.py --cloud
```

Windows 可用 `Start.bat --cloud`。在交互终端隐藏输入，留空会停止启动。也可由受信任的运行环境预先注入服务端变量 `SAIG_API_KEY`。启动器检查非空和字符格式，设置 `SAIG_CLOUD_ENABLED=1`，仅在服务端内存使用授权。请勿在命令行、网页、配置文件或截图写入密钥。启动时不联网验证额度。不支持更换供应商或通过自定义地址转发授权。

授权错误、超时或响应校验失败会显示失败。检查网络和接口权限，必要时停止并重新配置，再点一次按钮。每次重试可能再次计费。

### 可选本机推理

本机使用 Qwen 团队的 Qwen2.5-Coder-7B-Instruct 做从留言提取规格。仅在点击时启动离线推理进程，失败会提示，绝不自动切换到云端。请核对模型建议。以下为 macOS 本机复现条件，Windows 本机推理未经验证。

1. 在项目目录建 `.local-llm`。将上表链接中的 `qwen2.5-coder-7b-instruct-q4_k_m.gguf` 保存为 `.local-llm/coder7.gguf`。文件为 4,683,073,536 字节，SHA-256 为 `509287f78cb4d4cf6b3843734733b914b2c158e43e22a7f4bf5e963800894d3c`。
2. 在同一目录放入可信、与系统架构匹配的 `llama-completion` 可执行文件和配套动态库，确保可执行。单独下载权重不足以运行。模型需要约 4.4 GiB 存储和额外运行内存，首次加载及推理耗时依硬件而异。
3. 执行上方 `--check` 核对程序、字体、资源和可选权重摘要。未安装模型时会说明可用的人工流程。文件检查不能确认动态库兼容性，请再用虚构样例实际试一次。程序和权重不随 ZIP 分发。

<a id="architecture"></a>
## 系统架构和文件职责

```mermaid
flowchart LR
  A["净尺寸图与规格"] --> B["文件匹配和 PPI 预检"]
  B --> C["画布校样与逐件制版"]
  C --> D["PDF 回读和 ZIP"]
  S["Python 本机服务"] -->|页面与样例| A
  A -.->|主动请求| M["可选本机文本推理"]
```

[launcher.py](launcher.py) 检查文件、绑定回环端口、探测首页并打开浏览器。[server.py](server.py) 提供页面与接口。[local_model.py](local_model.py) 调用可选模型。网页从 [index.html](index.html) 进入。`inputs.js` 校验尺寸表与图片，`app.js` 管理工单、预览与勾选，`press.js` 编写和回读 PDF。样图、模板和固定规格由 `server.py` 生成。 `appearance.js` 和 `appearance.css` 提供三段主题切换。`docs/screenshots/` 存放五张操作图。

<a id="api"></a>
## 本机接口

相对实际启动地址访问。请从本机同源页面发起 POST，JSON 使用 UTF-8 和 `application/json`。错误时检查 HTTP 状态与返回提示，禁止把失败当作成功。

| 方法与路径 | 输入 | 输出与约束 |
|---|---|---|
| GET `/samples.csv`、`/samples.zip` | 无参数 | 尺寸模板或虚构样稿包 |
| GET `/api/samples`、`/source/0.png` | 图号 0–9，可加 `-low` | 固定规格集合或 PNG |
| POST `/api/local-spec` | JSON `{"text":"宽90毫米高54毫米，出血3毫米，300克铜版纸"}` | 本机 `row` 和 `inference` |
| POST `/api/parse` | 网页云端示例只发 `{"case":"one","mode":"cloud"}` | 校验后返回 `rows` 和来源。服务端仅认 one、ten、missing、low 四个预置案例。local 调本机，mock 只读取固定样例规则 |
| POST `/api/export`、GET `/download/{token}/{name}` | 仅预设案例的兼容接口，提交 case 和 rows | 校验后取临时成品，重启后失效。自备原稿由网页直接制版，不经该接口 |

<a id="privacy"></a>
## 数据来源、隐私与清理

《江城漫游》样图由程序绘制，留言和订单均为虚构。未附客户原稿。本机推理只接收主动提交的留言。文件、尺寸表与网页生成的成品留在浏览器，刷新前先下载。云端示例与当前工单隔离，结果不写回工单。重启清除服务端临时样例缓存。

关闭标签页不会停止服务。回到启动终端按 **Ctrl+C**，再次双击即可重启。外观偏好保存在浏览器中。需要彻底清理时，先备份所需内容，再清除该地址的站点数据，另行处理下载目录中的文件。不要将本机服务暴露到公网。

<a id="validation"></a>
## 验收与文件校验

1. 用 `--check` 检查环境。无密钥时按「首次体验」走完全部步骤。用低清稿检查拦截，再换回原图。试用十款样稿，只选两款，确认 ZIP 内只有两份 PDF 和对应核验表。
2. 在桌面及 320、390 像素宽度下切换浅色、跟随系统、深色，检查输入与操作状态、焦点、字体和滚动。打印或下载后核对内容原色和数据范围。
3. [SHA256SUMS](SHA256SUMS) 覆盖除清单自身之外的公开文件。在 macOS 项目目录执行下列命令，逐行应显示 OK。修改文件或转换换行符会改变摘要。

```sh
shasum -a 256 -c SHA256SUMS
```

<a id="help"></a>
## 常见问题

| 情况 | 处理 |
|---|---|
| 双击无反应、启动缺文件 | 确认完整解压，检查 Python 版本。在终端执行自检以查看中文提示。 |
| 浏览器没打开或出现其他应用 | 复制本次终端输出的实际地址，必要时用 `--port 0` 重启。 |
| 本机模型不可用 | 核对权重名、摘要、执行权限和动态库，关闭其他推理任务后重试。基础流程可独立使用。 |
| 下载或打印未出现 | 检查浏览器下载和弹窗权限，重新执行主动导出。 |

<a id="licenses"></a>
## 素材与许可

[AF-Crayon-NOTICE.txt](AF-Crayon-NOTICE.txt) · [OFL 1.1](OFL-Xiaolai.txt) · [第三方来源与许可说明](LICENSES/THIRD_PARTY.md)。示例与实现含 AI 辅助内容，截图仅展示虚构流程。请自行确认自备文件的使用权限。
