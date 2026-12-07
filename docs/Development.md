# 开发说明

## 定位与当前阶段

本文写给修改代码的贡献者。当前版本展示官方 Codex App Server 返回的账号额度、每日 Token 记录和最近会话。DL141 真实数据通道已由用户确认打通；当前完成额度语义、重置时间、趋势图和响应式布局的改进。

已实现：5 小时/周额度、重置时间、本次启动后的新增 Token、7/30 天趋势、每日明细、太阳／月亮主题按钮、自动刷新，以及最近三个会话的名称/累计用量/状态。后续阶段：验证真机布局，再讨论时长、模型和推理强度、30 天持久化及 pi 接入。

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
| `src/collector.js` | 共享采集结果、合并并发刷新、保留失败前的快照 |
| `src/usage-tracker.js` | 读取会话用量事件、维护增量游标及运行期间计数 |
| `src/server.js` | HTTP Basic 认证、静态资源白名单、只读概览 API |
| `public/index.html` | 概览、趋势、会话结构与可访问语义 |
| `public/app.js` | 请求数据、渲染额度/SVG 曲线/会话、主题和范围切换 |
| `public/presentation.js` | 北京日期、日期范围、额度命名、剩余百分比和重置文案 |
| `public/style.css` | 浅深主题、布局、iPad/手机断点 |
| `test/` | HTTP 认证和错误响应、静态依赖、日期与额度的关键用例 |

## 服务与接口契约

服务启动立即采集，此后每 30 秒启动一次短生命周期 `codex app-server`，完成 `initialize` / `initialized` 并读取 `account/rateLimits/read`、`account/usage/read`、`thread/list`。会话列表请求最近 50 个未归档的 CLI、VS Code 和 App Server 会话，不恢复会话。15 秒超时或启动失败会记录错误；尚无快照时 API 返回 503，已有快照时继续返回并带 warning。

`GET /api/overview` 返回 `updatedAt`（官方快照时间）、`sampledAt`（会话采样时间）、`limits`、`usage`、`threads`、`threadsAvailable`、`startedAt`、`capturedTokens` 和 `warning`。时间均为毫秒时间戳。`threads` 只包含最近活动的三个会话：id、name、status、totalTokens、activityAt。路径仅在服务端用于用量读取，不返回正文、预览、路径或凭据。`GET /api/overview?refresh=1` 用于手动刷新；并发刷新共享同一个请求。

服务端每 5 秒检查已知会话文件的增量。根目录为 `CODEX_HOME`，未设置时使用当前用户的 `.codex`；真实路径必须位于其 sessions 或 archived_sessions 子目录，且为 JSONL 文件。根据官方会话条目返回的 path 定位文件，该字段属于不稳定接口。只提取 event_msg 中的 token_count、task_started、task_complete 和 turn_aborted，不保存原始行或正文。

首次读取最多取文件末尾 256 KiB，以最新 total_token_usage.total_tokens 建立基线，之前的值不计入本次运行；后续按字节偏移读取完整行，半行留到下次。累计值增长时将差值记入 capturedTokens，重复值不会重复计数；累计值下降时更新基线，不回减已统计值。文件截断或路径变化后重新建立基线，丢失数据不补算。使用来源 total_tokens，缓存和推理子项不重复相加。

会话卡片的 totalTokens 为最近读到的会话累计值；顶部 capturedTokens 为当前进程期间捕获的新增量，午夜不清零。服务重启后归零。activityAt 取最后用量/状态事件和官方更新时间中的较新值，排序后取三个。日志状态优先，缺失时回退官方；独立 App Server 的 notLoaded 仍显示未知。没有耗时或推理强度的数据契约。

## 展示与存储契约

### 工作台上下文与重置卡

设计来源：[Stitch 工作台项目](https://stitch.withgoogle.com/projects/14429504651359336635)，屏幕 `2cc5e4d3bb51445f95aa923df89f18e8`。采用顶部三项概览、左侧任务列表、右侧重置卡和底部趋势的结构；以原生 CSS/JS 实现，保留现有真实数据和交互，不依赖设计稿中的示例数值或外部字体/CDN。

任务返回 `contextTokens` 和 `contextLimit`：分别读取 `event_msg.token_count.info.last_token_usage.input_tokens` 和 `info.model_context_window`。前者是最近一次请求的输入上下文观测值，可能因压缩下降，并非当前精确实时上下文；不额外累加 cached_input_tokens 或 output_tokens。缺失显示 `—`，不使用会话累计替代。占用超过 80% 使用提示色，进度条上限为 100%，文本保留实际比例。

`resetCards` 来源为现有 `account/rateLimits/read` 响应中的 `rateLimitResetCredits`，无需读取凭据或增加私有 HTTP 接口。转换为 `{ availableCount, cards }`，每项仅含 `name`、`expiresAt`、`status`；来源 expiresAt 为 Unix 秒，API 统一转换为毫秒。数量以官方 availableCount 为准，不能按明细行数推算，因为官方可能限制返回条数。null 表示尚无数据；cards 为 null 表示仅数量已知，[] 表示已获取但没有明细；有效期缺失单独标注未知。按有效期排序，显示完整北京时间；过期行明确标注，不擅自改写官方可用数量。概览采集失败时沿用既有 warning 提示和上次快照。

接口依据：[Codex App Server](https://learn.chatgpt.com/docs/app-server) 的 Rate limits / Earned rate-limit resets。本面板只读取信息，不提供兑换操作。

额度按 `windowDurationMins` 识别：300 分钟为 5 小时，10080 分钟为周；其他窗口显示实际时长。剩余百分比为 `100 - usedPercent` 并限制在 0–100，缺失显示未知。重置时间使用 Asia/Shanghai，显示今天/明天/日期及小时分钟，已过重置时刻提示等待刷新。

趋势以官方 `dailyUsageBuckets` 为唯一来源，按日期键选择今天及之前的 7/30 天。缺失日期为 null，曲线断开；真实零值保留为零。不从会话日志重建日桶，也不将账号数据与本次运行用量相加。来源日桶的时间边界不能仅靠日期字符串重算，因此不承诺官方日桶已按北京时间重新结算。

浏览器每 10 秒读取快照，用完成后再安排下次请求的方式避免重叠，页面隐藏时暂停、重新可见时立即刷新；后端采集继续运行。主题按钮以太阳表示当前浅色、月亮表示当前深色，可访问标签表示切换目标，选择保存在 localStorage。默认浅色。趋势使用 SVG，提供表格替代；没有数据库、Redis、MQTT 或历史持久化，30 天仅为展示范围。

任务卡片顶部展示名称与状态，主体展示最近请求的上下文用量、允许长度与进度，底部展示独立的会话累计 Token。累计数值按会话 id 与上一份快照匹配，只在数据变化时以 480ms 的 CSS transform 播放逐位滚动；首次加载、数值缺失和减少动态效果模式直接显示最终值。本次启动计数在服务重启后直接显示新值。动画层对辅助技术隐藏，另提供完整文本值。

本次启动 Token 使用相同的滚动数字组件。顶部主题与刷新均为 44px 图标按钮，刷新时保留图标并标记 aria-busy；正常连接不显示更新时间或刷新频率文字，异常时显示错误提示，自动刷新逻辑继续运行。

状态显示由 `sessionStatus` 统一映射：运行黄、完成绿、系统异常/中断/连接失败红、无任务灰；未知状态灰灯并标明未知。官方 `waitingOnApproval` 和 `waitingOnUserInput` 用红灯提示人工处理，并优先于本地历史状态，前提是数据源实际返回这些标识。API 失败时已有卡片标红，恢复成功后重新按来源状态显示；不根据暂停时长猜测审批状态。灯光不闪烁，始终有文字辅助。

## 运行配置与平台

| 环境变量 | 默认值与作用 |
| --- | --- |
| `HOST` | `127.0.0.1`，局域网可设置 `0.0.0.0` |
| `PORT` | 4173 |
| `DASHBOARD_PASSWORD` | 非本机绑定时必填；用户名固定为 dashboard |
| `CODEX_COMMAND` | 可覆盖 Codex 可执行文件路径 |
| `CODEX_HOME` | 与 Codex 相同的数据根目录，默认当前用户的 `.codex` |

Windows 自动搜索当前用户 LOCALAPPDATA 下的 `OpenAI/Codex/bin/*/codex.exe`，多个版本按可执行文件修改时间选最新，未找到则回退 PATH；显式配置优先。Linux 使用 PATH 或显式配置。机器配置不写入通用源码。HTTP Basic 不加密，仅面向可信局域网。

## 验证与下一阶段

`npm test` 验证认证、启动失败、静态资源、日期和额度展示，并覆盖采集基线、增量去重、半行写入、累计重置、进程重启、目录约束、前三排序、并发刷新和失败快照保留。本机最近三个实际会话已验证可提取累计用量；当前工具执行环境下官方 App Server 仍受用户目录访问限制，其数据通道可用性以用户正常终端的成功反馈为准。此次没有安装依赖或新增开发工具。

设计针对 iPad 768×1024 与 1024×768，兼顾手机和电脑，使用 44px 按钮和可展开文字明细。静态审查不等于真实 Safari 验证；下一步用 iPad mini 4 检查横竖屏、主题、字号、图表触摸及滚动，再验证 Linux。新增计算或采集模块仍先讨论方案。
