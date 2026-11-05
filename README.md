# Assistant Dashboard

在同一局域网内，通过电脑、iPad 和手机查看 Codex 账号额度、每日 Token 趋势与聊天会话。优先适配 iPad mini 4 横屏和竖屏，适用于单机、单账号的个人使用场景。

![阶段](https://img.shields.io/badge/阶段-持续开发-326f50) ![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22-326f50)

## 功能特性

- 5 小时额度与周额度：剩余百分比、进度条、北京时间重置时间和预计等待时间。
- 今日 Token，以及默认近 7 天、可切换近 30 天的每日用量曲线。
- 选择曲线数据点查看具体数值，也可展开每日明细；缺失记录留空。
- 展示最近聊天会话与可读取的状态，支持多个并行会话的卡片展示。
- 浅色与深色主题，默认浅色并记住选择。
- 通过官方 Codex App Server 只读获取数据；Windows 自动查找桌面应用自带的可执行文件。

## 快速开始

需要 Git、Node.js >= 22 和已安装、已登录的 Codex。当前使用 Node.js 内置模块，无需安装第三方依赖。

```powershell
git clone https://github.com/yppvip/AssistantDashboard.git
cd AssistantDashboard
npm start
```

在运行服务的电脑上打开 [本地看板](http://127.0.0.1:4173)。服务应由与 Codex 登录相同的系统用户启动。Windows 会自动查找桌面应用自带的 Codex；也可用 `CODEX_COMMAND` 指定可执行文件。

### 局域网访问

在 PowerShell 中启动：

```powershell
$env:HOST = '0.0.0.0'
$env:DASHBOARD_PASSWORD = '替换为自己的密码'
npm start
```

然后在 iPad 或手机打开 `http://电脑的局域网IP:4173`，用户名为 `dashboard`，密码为上面设置的值。根据 Windows 防火墙设置，可能需要允许该端口在专用网络中访问。Linux 可使用 `HOST=0.0.0.0 DASHBOARD_PASSWORD='自己的密码' npm start`。

默认仅监听本机。当前使用 HTTP Basic 认证，连接不加密，适用于可信局域网。

## 数据范围与当前进度

DL141 的真实数据通道已由用户确认打通。额度为账号级数据；趋势图直接使用官方每日用量记录，不与本地会话日志合并。按北京时间选取最近 7/30 个日期，官方记录的日期归属仍沿用来源，不对日桶重新分摊。今天没有记录时显示 `—`。

30 天目前指可查看的日期范围，尚未实现独立的 30 天历史持久化。会话列表最多显示最近 50 个；未加载的会话显示状态未知，不推测为完成。会话累计 Token、执行时长、实际模型与推理强度、pi 接入仍在后续计划中。

已完成本地服务与日期、额度展示逻辑测试；iPad mini 4 真机横竖屏兼容性、Linux 部署仍待验证。

开发和实现契约见 [Development.md](docs/Development.md)，方案背景见 [方案与环境审查](docs/方案与环境审查.md)。
