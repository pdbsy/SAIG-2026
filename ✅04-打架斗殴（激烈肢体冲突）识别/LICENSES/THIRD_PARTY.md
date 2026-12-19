# 素材和模型说明

网页中的地图、虚构事件、示意图与操作截图为项目自制。示例由程序绘制，未使用外部照片、真实监控或第三方图库。AF Crayon Hand 由 Xiaolai 派生，见[字体来源](../web/AF-Crayon-NOTICE.txt)和 [SIL OFL 1.1](../web/OFL-Xiaolai.txt)。第三方 Python 包由用户安装，适用各自的发行许可。

以下为本地记录的上游来源及模型卡声明，见[固定版本清单](../models.json)。权重不随项目分发。请先核对上游许可、训练数据和预期用途。项目自制的分类或投影参数按需在本机由独立程序样本生成。研究扩展涉及的实拍派生参数不公开。不得把合成演示当作实拍性能证明。

- [Chinese CLIP，OFA-Sys，Xenova 转换，代码 MIT，权重许可需另核](https://huggingface.co/Xenova/chinese-clip-vit-base-patch16/tree/f26904860903e70e050b8f48255e5f48401816e9)
- [RTMPose-M，Tao Jiang 等，Tau-J 转换，Apache-2.0](https://huggingface.co/Tau-J/RTMPose/tree/cd4d7095f5cfc9cfc4f46289bee91ea4a1e1d9fd)
- [YOLOX-S，Zheng Ge 等，OpenCV 转换，Apache-2.0](https://huggingface.co/opencv/object_detection_yolox/tree/78c368f74ce73ee28fc7a1be418a598c71b58b52)
- [Grounding DINO，Shilong Liu 等，mtbui2010 转换，Apache-2.0](https://huggingface.co/mtbui2010/grounding-dino-tiny-fixedmask-ONNX/tree/982ee3f092cf35b0ed4c1251e1e0f4121909edf4)
- [SigLIP2，Google，ONNX Community 转换，Apache-2.0](https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/tree/dedd1e35000301332db9d8d769b3c0f9d5af72ad)
