# ✅01-大客流风险识别与预警

**街角手记 · 客流预警**　圈定入口或广场的计数区，核对进出方向与拥挤趋势。

[快速启动](#快速启动) · [操作示例](#操作示例) · [依赖与接口](#依赖与接口) · [隐私与维护](#隐私与维护) · [许可](LICENSES/THIRD_PARTY.md)

> 仅用于本机演示与人工复核。反射、边缘截断和遮挡会干扰计数。基础版 D-FINE 对照阈值为 0.55，研究版另有密度校准。缺少逐框真值。 历史测试与下列合成示例均不能证明通过比赛或工业验收。

## OpenAI 网页

完整仓库中可直接体验，无需安装本地模型。请在仓库根目录用 Python 3.11 或更新版本运行下方命令，再打开[本机网页](http://127.0.0.1:8801/)。

```sh
python3 -B 演示中心/hub.py --cloud 01
```

本题使用 [公开演示题单](api_demo/case.json) 和 6 张项目自绘图片。查看样例免费，点击「运行本题 API」会向 OpenAI 的 `gpt-6.3-astra` 发送这些图片和固定问题，可能产生费用。参考答案仅在本机评分时使用。结果只供演示。切到 10 可复核、打印及导出本次结果。

专用密钥配置见[授权说明](../演示中心/README.md#街角手记的-openai-网页)。只接受固定样例。下方步骤适用于可独立运行的离线版，离线版导入的图片不会交给 OpenAI。

## 快速启动

1. 安装 [64 位 Python 3.12](https://www.python.org/downloads/)（也可用 3.11），完整解压后在 `✅01-大客流风险识别与预警` 或独立包目录中，macOS 双击 [Start.command](Start.command)，Windows 双击 [Start.bat](Start.bat)。缺少依赖时启动器会在项目内建立 .venv 并通过 pip 安装。
2. 先阅读[模型来源与许可](LICENSES/THIRD_PARTY.md)。首次准备会按固定版本从 Hugging Face 获取约 152.6 MiB 基础文件（按解包后计），需要时用原创合成样本在本机训练小模型。在终端提示处输入 y 表示同意下载。已有完整模型时可离线运行。
3. 保持终端开启。 浏览器自动打开本机网页，默认端口 8701，冲突时自动换用空闲端口。请以终端打印地址为准。

也可以在项目目录逐行执行。Windows 把 python3.12 换为 py -3.12。最后两行任选其一，后一行只打印访问地址。

```sh
python3.12 -B launcher.py --prepare
python3.12 -B launcher.py --check
python3.12 -B launcher.py
python3.12 -B launcher.py --port 0 --no-browser
```

### 模型准备

[模型清单](models.json)逐项给出目标路径、上游固定修订和 SHA-256。默认模型库为项目同级的 `model/`，可用 `SAIG_STREET_MODEL_DIR` 指向独立的可写模型库。将每个文件放到相应的 `模型代号/files/` 下。多题可复用同一份文件。`--prepare` 只下载缺失的 upstream 文件，并按需在本地生成 generated 参数和校验清单。请依次准备各题，避免同时写入。研究扩展默认关闭，只有持有对应授权文件和原始 SHA256SUMS 时才设置 `SAIG_STREET_RESEARCH=1`。research 项不自动分发，缺失或校验失败会停止启动。

图片导入只接受有权使用的静态 PNG 或 JPEG。先勾选授权，单张至多 1200 万像素、12 MB，单批 1–80 张，编码后请求上限 32 MiB。导入后核对时间与点位。分析结果在内存保存至多 15 分钟、4 批。只有明确同意登记后才把选中的重编码图片与记录写入本机。

## 操作示例

绘制计数区并保存，在阈值设置中依次填写黄、橙、红三级人数，点击「开始分析」。 按行人框底边中心计数，结合短时过线匹配与历史序列估计十分钟趋势。打开人数热力或切到双模型复核，对照 RT-DETR 与 D-FINE 差异框。

![客流预警浏览器操作示例](docs/screenshots/02-results.png)

| 步骤 | 实际网页截图 |
| --- | --- |
| 1 | [选择素材与参数](docs/screenshots/01-input.png) |
| 2 | [计算结果](docs/screenshots/02-results.png) |
| 3 | [复核依据](docs/screenshots/03-detail.png) |
| 4 | [手机深色界面](docs/screenshots/04-mobile.png) |
| 5 | [值班台记录](docs/screenshots/05-review.png) |

截图只用项目自绘的合成画面和虚构值班数据。切换浅色、系统、深色时检查输入和选择是否保留。进入值班台可按日期、点位和状态复核，已确认后才能标为已处置。日报按登记日期统计，可打印或导出 CSV。

## 依赖与接口

使用带 JavaScript、Canvas 和本地存储的现代浏览器，建议近期 Chrome 或 Edge。CPU 运行，预留依赖、模型和临时文件的空间。无需 GPU、CUDA、MPS、Node.js、npm、外部数据库或前端构建。浏览器回归使用 Chrome 和 Playwright，运行无需测试工具。Windows 脚本未在 Windows 真机验证。

以下为[启动依赖](requirements.txt)，均由启动器按版本安装。初次安装需要访问 PyPI，一般无需账号。缺失会阻止对应服务启动。离线网页无需 API 密钥，推理在本机运行。未接入语音、摄像头、定位或在线地图。

| 软件 | 用途 |
| --- | --- |
| [numpy==2.1.2](https://pypi.org/project/numpy/) | 矩阵和几何计算 |
| [pillow==10.4.0](https://pypi.org/project/pillow/) | 静态图解码与重绘 |
| [opencv-python==4.10.0.84](https://pypi.org/project/opencv-python/) | 图像预处理 |
| [onnxruntime==1.25.1](https://pypi.org/project/onnxruntime/) | CPU 推理 |
| [tokenizers==0.20.0](https://pypi.org/project/tokenizers/) | 分词 |
| [torch==2.4.1](https://pypi.org/project/torch/) | 本地模型与投影训练 |
| [torchvision==0.19.1](https://pypi.org/project/torchvision/) | 视觉预处理 |
| [safetensors==0.4.5](https://pypi.org/project/safetensors/) | 读取权重 |
| [transformers==4.45.2](https://pypi.org/project/transformers/) | RT-DETR 推理 |

[启动器](launcher.py)校验交付文件后绑定本机端口。[网页](web/index.html) → [HTTP 服务](server.py) → [请求处理](pipeline.py) → [task01.py](task01.py) 完成本地分析 → 用户决定是否保存 → [SQLite 账本](ledger.py)。[资源检查](resources.py)负责模型路径和完整性。主题与字体均在 web 目录。

| 同源接口 | 输入与结果 |
| --- | --- |
| GET /api/setup | 获取界面配置与当天日期 |
| POST /api/run | task、source、options，导入时须提供 consent 和 frames。返回 token、rows、metrics 和来源 |
| POST /api/record | token、id、keep 为 true，返回事件编号和登记日 |
| POST /api/forget | token，释放该批临时结果 |
| GET /api/day?day=YYYY-MM-DD | 读取当日事件和复核历史 |
| POST /api/change | id、version、actor、action、reason，班次和 2–120 字依据必填 |
| GET /api/report.csv?day=YYYY-MM-DD | 下载当日明细 |

POST 需要 `Content-Type: application/json` 与 `X-Street-Notes: local`。400 检查输入，403 检查本机来源，409 表示版本冲突或服务忙，刷新后再试。仅监听 127.0.0.1，手机宽度可用浏览器响应式模式查看。

## 隐私与维护

- 只用虚构或获授权、已脱敏的静态素材。禁止真实监控和身份检索。数据保存在本机，勿将服务转发到公网。账本未加密，没有多用户鉴权。
- 运行 `--check` 核对 [SHA256SUMS](SHA256SUMS)、依赖及模型，再按上面的步骤验收。缺包时检查网络、Python 版本和磁盘空间。模型下载失败可重新准备，摘要异常时先隔离损坏文件。macOS 缺执行权限可在项目目录运行 `sh Start.command`。
- 按 Ctrl+C 停止服务。复核记录中可清除留存图片，历史文字仍保留。需重置时先停机，妥善备份后移走本目录的 duty.sqlite 及同名附属文件，再启动会新建示例账本。主题和绘图区可在浏览器清除站点数据，导出文件需另行管理。
