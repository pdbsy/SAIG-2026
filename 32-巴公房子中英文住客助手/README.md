# #32 巴公房子中英文住客助手

用两种语言询问入住事项和建筑故事。

## 打开网页

使用 Python 3.11 或更高版本。在本题目录运行以下命令，然后访问[本地演示](http://127.0.0.1:8732/main)。

```sh
python3 -B server.py --port 8732
```

也可以从[演示中心](../演示中心/)打开。默认不需要 API 密钥。主题开关从左到右依次为浅色、跟随系统和深色，首次打开默认跟随。

## 体验流程

1. 点选入住时间，换成英文提问「Where and when is breakfast?」。
2. 打开「百年建筑」，问巴公房子建成年份，核对回答出处。
3. 在[住客页](http://127.0.0.1:8732/main)点「联系前台」，另开[前台页](http://127.0.0.1:8732/frontdesk)接听并回复，返回住客页核对。

## 数据与使用范围

用中文或英文了解客房服务、附近路线与建筑故事。模拟前台只在本地演示。第三方照片不随仓库分发，网络不可用时请使用文字说明。请以酒店实际公告为准。

住客与前台仅在本机交换模拟消息，前台未设置员工登录。不要放入个人身份或真实入住资料。仅供本机演示，不向公网开放。

街区示意图由 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) 数据转换成本地米制坐标，保留道路、建筑和公园几何。[数据文件](static/streets.json) 按 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。

网页手写字体 AF Crayon Hand 源自 Xiaolai，随项目附带字体声明和 SIL Open Font License 1.1。
