# 开发说明

## 定位与当前阶段

本文写给修改代码的贡献者。当前版本展示官方 Codex App Server 返回的账号额度、每日 Token 记录和最近会话。DL141 真实数据通道已由用户确认打通；当前完成额度语义、重置时间、趋势图和响应式布局的改进。

已实现：5 小时/周额度识别、剩余进度条、易读重置时间、今日用量、7/30 天趋势、每日明细、主题切换和会话卡片。后续阶段：验证真实字段覆盖及 iPad 真机布局，再讨论会话用量、时长、模型和推理强度、30 天持久化及 pi 接入。

## 开发环境与命令

需要 Git、Node.js >= 22、已安装并登录的 Codex。当前没有第三方运行依赖，无需执行安装命令。默认 `npm start` 后访问 `http://127.0.0.1:4173`。

| 操作 | 命令 |
| --- | --- |
| 启动 | `npm start` |
| 测试 | `npm test` |
| 语法检查 | `node --check public/app.js`、`node --check src/server.js` |
| 提交前审查 | `git status --short`、`git diff`，并检查新增文件 |

原生 JavaScript 与 CSS 直接提供给浏览器，无构建步骤；没有配置独立 lint/format 工具。修改时沿用现有风格。项目没有许可证或 CI 时，不添加虚假的通过率、许可证或覆盖率徽章。

功能在 `feature/DL141` 开发；机器专用脚本在 `machine/DL141`。将 feature 合入 machine 后按约定调试、构建及发布，禁止 machine 合回 feature。通用代码不硬编码本机路径，凭据、运行数据不入 Git；提交前保留用户已有改动。

## 文件与职责

| 文件 | 职责 |
| --- | --- |
| `src/codex.js` | 定位 Codex、管理 App Server 子进程及 JSONL 握手/请求 |
| `src/server.js` | HTTP Basic 认证、静态资源白名单、只读概览 API |
| `public/index.html` | 概览、趋势、会话结构与可访问语义 |
| `public/app.js` | 请求数据、渲染额度/SVG 曲线/会话、主题和范围切换 |
| `public/presentation.js` | 北京日期、日期范围、额度命名、剩余百分比和重置文案 |
| `public/style.css` | 浅深主题、布局、iPad/手机断点 |
| `test/` | HTTP 认证和错误响应、静态依赖、日期与额度的关键用例 |

## 服务与接口契约

每次刷新启动一个短生命周期 `codex app-server`，通过标准输入输出完成 `initialize` / `initialized`，读取 `account/rateLimits/read`、`account/usage/read`、`thread/list`；不恢复会话。15 秒超时或启动失败返回 503；单个方法返回错误时，该部分为 null。

`GET /api/overview` 返回 `updatedAt`（毫秒时间戳）、`limits`（primary/secondary）、`usage`（官方账号用量）、`threads`、`threadsAvailable` 和 `hasMoreThreads`。会话仅保留 id、名称、状态、创建/更新时间和 modelProvider，不向浏览器返回正文、预览、工作目录或凭据。列表最多 50 个并提示后续页存在。

独立 App Server 的状态不保证涵盖桌面进程的所有实时状态；未加载时不推测为执行完毕。modelProvider 是提供方，不代表具体模型。当前没有会话 Token、时长或推理强度的数据契约。

## 展示与存储契约

额度按 `windowDurationMins` 识别：300 分钟为 5 小时，10080 分钟为周；其他窗口显示实际时长。剩余百分比为 `100 - usedPercent` 并限制在 0–100，缺失显示未知。重置时间使用 Asia/Shanghai，显示今天/明天/日期及小时分钟，已过重置时刻提示等待刷新。

趋势以官方 `dailyUsageBuckets` 为唯一来源，按日期键选择今天及之前的 7/30 天。缺失日期为 null，曲线在此断开；真实零值保留为零。今日值缺失为 `—`。不从会话日志重建日桶，也不将账号数据与本机用量相加。来源日桶的时间边界不能仅靠日期字符串重算，因此不承诺官方日桶已按北京时间重新结算。

浏览器用 SVG 展示趋势，并提供每日表格作为文字替代；日期、百分比和相对重置文案是本次批准的展示换算。尚无数据库、Redis、MQTT、缓存队列或历史持久化；30 天是展示范围。主题选择存于浏览器 localStorage，默认浅色。

## 运行配置与平台

| 环境变量 | 默认值与作用 |
| --- | --- |
| `HOST` | `127.0.0.1`，局域网可设置 `0.0.0.0` |
| `PORT` | 4173 |
| `DASHBOARD_PASSWORD` | 非本机绑定时必填；用户名固定为 dashboard |
| `CODEX_COMMAND` | 可覆盖 Codex 可执行文件路径 |

Windows 自动搜索当前用户 LOCALAPPDATA 下的 `OpenAI/Codex/bin/*/codex.exe`，多个版本按可执行文件修改时间选最新，未找到则回退 PATH；显式配置优先。Linux 使用 PATH 或显式配置。机器配置不写入通用源码。HTTP Basic 不加密，仅面向可信局域网。

## 验证与下一阶段

`npm test` 验证认证、启动失败、静态资源和未知路径，以及北京时间跨午夜、日数据缺失与零值、额度缺失和重置日期。此次没有安装依赖或新增开发工具。

设计针对 iPad 768×1024 与 1024×768，兼顾手机和电脑，使用 44px 按钮和可展开文字明细。静态审查不等于真实 Safari 验证；下一步用 iPad mini 4 检查横竖屏、主题、字号、图表触摸及滚动，再验证 Linux。新增计算或采集模块仍先讨论方案。
