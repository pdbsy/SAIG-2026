# 本地模型库

[分卷发布页](https://github.com/pdbsy/SAIG-2026/releases/tag/saig-model-v1) · [机器可读目录](index.json)

> `saig-model-v1` 当前仍是草稿 Release。普通源码仓库只保留清单、许可和恢复脚本，不能把该链接当作已经公开可下载的权重。

本地推理需要对应权重和运行库。云端任务由服务端提供 API 授权。未就绪时请按项目说明补齐依赖，模型生成没有规则替代模式。运行以下命令前请查看对应目录中的来源、许可与适用条件。

## 按题恢复

公开下载需要对应版本的 Release 先完成发布。当前可通过已核验的本地分卷和 `--source` 恢复，或依各题说明从上游准备权重。

#30 和 #33 共用同一份生图权重。只体验摊主本地配图时运行 `python3 model/restore.py 30`，稍后恢复 #33 时可直接复用。

脚本兼容带 ✅ 标记的题目目录、普通题号目录及工作区布局。若保留了同题多份副本，请先确认使用哪一份。

在仓库根目录用 Python 3.10 或更高版本运行。脚本只依赖标准库。

```sh
python3 model/restore.py --list
python3 model/restore.py 18 27 29
python3 model/restore.py --check 18 27 29
```

第一条列出体积。第二条只下载这些题使用的模型，自动复用已经校验的文件。第三条不联网，核对已恢复的模型和项目路径。仅下载一个组件时可使用 `python3 model/restore.py qwen-asr`。只需存入模型库时加 `--cache-only`。已有下载分卷时可用 `--source 分卷目录` 离线安装。

| 模型目录 | 使用项目 | 用途 | 下载量 |
|---|---|---|---:|
| [vosk-web](vosk-web/) | #17 | Vosk 中文、英语小模型及浏览器识别组件 | 85.6 MiB |
| [sensevoice](sensevoice/) | #18、#23、#34 | SenseVoiceSmall，sherpa-onnx 的 int8 版 | 228.5 MiB |
| [whisper](whisper/) | #34 | OpenAI Whisper base 和 small Q5_1 的 GGML 版本 | 322.4 MiB |
| [qwen-coder](qwen-coder/) | #18、#27、#29、#33 | Qwen2.5-Coder-7B-Instruct Q4_K_M | 4.36 GiB |
| [qwen-asr](qwen-asr/) | #33 | Qwen3-ASR-0.6B，MLX 8 位版 | 964 MiB |
| [qwen-tts](qwen-tts/) | #33 | Qwen3-TTS-12Hz-1.7B-CustomVoice，含语音分词器 | 2.87 GiB |
| [z-image](z-image/) | #30、#33 | Z-Image-Turbo，MFLUX 4 位版 | 5.50 GiB |

## 存放与校验

仓库中每个模型各有一份 `manifest.json` 和 `Notice.txt`，包括来源版本、文件大小、分卷和模型文件的 SHA-256。模型权重随同一仓库的版本发布。每个分卷至多 96 MiB，全部 7 组共 156 个分卷，约 14.3 GiB。下载其中一组时请预留约该组两倍的可用空间。请勿解压单独的分卷。

恢复时先在本机核对每个分卷，再逐个核对清单内的模型文件。已校验的模型保存在 `model/模型代号/files/`，每题按需创建相对链接。设备不支持符号链接时，依次尝试硬链接和复制。脚本保留已有的不同版本，发现冲突会停止并提示路径。中断后重复相同的命令可继续使用已下载的完整分卷。模型文件、数据库、密钥、推理程序和运行库均不纳入普通源码提交。

文件校验只说明下载内容与清单相符。llama.cpp、sherpa-onnx、Whisper、MLX 和 MFLUX 等运行环境请按各题说明单独准备。#30、#33 的 MLX 本地推理需要适配设备。第 33 题的本机信稿润色另需 llama.cpp 的 llama-completion。

## 来源与许可

- 各组件分别适用所附[许可](licenses/)和对应来源声明。Vosk 浏览器组件的改动见 [Vosk 说明](vosk-web/Notice.txt)。SenseVoiceSmall 由阿里巴巴 FunAudioLLM 提供，ONNX 版本由 csukuangfj / sherpa-onnx 转换，见 [SenseVoice 说明](sensevoice/Notice.txt)。
- [Z-Image-Turbo 基础模型](https://huggingface.co/Tongyi-MAI/Z-Image-Turbo)标注 Apache 2.0。[本项目使用的 4 位转换版](https://huggingface.co/filipstrand/Z-Image-Turbo-mflux-4bit)标注 Tongyi Qianwen License。两份许可均随包提供，详见[量化版说明](z-image/Notice.txt)。请按使用场景核对适用条款。
- 未打包本机缓存、个人数据或 API 授权。远端调用的服务没有对应的本地权重。
