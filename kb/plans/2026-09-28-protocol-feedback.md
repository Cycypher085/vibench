---
created: 2026-09-28
tags:
  - protocol
  - server
  - dispatcher
  - plan
---

# 任务说明：处理两份协议反馈

> 执行者：protocol-feedback tab。分支 `protocol-feedback`。
> 开始前阅读：`AGENTS.md`、`kb/docs/dispatcher-protocol.md`、两份反馈（`kb/notes/2026-09-28-protocol-feedback-server.md`、`kb/notes/2026-09-28-protocol-feedback-dispatcher.md`）、`kb/known-issues.md`、`apps/dispatcher/AGENTS.md`、`apps/server/README.md`。

## 目标

两份反馈共 20 条，每一条的处理决定已经在下面定好。按决定修改协议包和协议文档，再让 Server 和 Dispatcher 跟上。做完之后两边对协议的理解一致，可以开始联调。

完成的标志：

1. `kb/known-issues.md` 里标题以"联调："开头的两条已经解决并删除。
2. 根目录 `pnpm test` 和 `pnpm typecheck` 全部通过。
3. 协议文档里能找到下面每一条"文档"类决定对应的文字。

## 这个任务跨三个目录

`AGENTS.md` 规定各模块只改自己的目录。这个任务是例外，因为它的内容就是让三处保持一致。提交时按目录分开，顺序如下：

| 顺序 | 提交的范围 | 说明 |
|---|---|---|
| 1 | `packages/protocol` 和 `kb/docs/dispatcher-protocol.md` | 提交说明里写明原因（处理协议反馈）。先改示例消息和测试，再改 zod 定义，最后运行 `pnpm gen:schema`。 |
| 2 | `apps/server` | 接口行为有变化时同时改 `apps/server/README.md`。 |
| 3 | `apps/dispatcher` | 在这个目录里用 Bun，命令见 `apps/dispatcher/AGENTS.md`。 |
| 4 | `kb/` | 已知问题、会话总结。 |

## 决定：Server 的反馈（S1–S11）

| 编号 | 问题 | 决定 | 要改哪里 |
|---|---|---|---|
| S1 | 出错后重试：同一个 sessionId 不带 resume 再次启动 | 认可为正式用法，叫"重新启动"。Dispatcher 按 `firstSeq` 编号（自己记得的更大时以更大的为准）；会话已结束时不返回 `session_exists`，即使还留着它未确认的事件。会话的进程还在时仍然返回 `session_exists`，Server 要先发 `session.stop`。 | 文档"会话的一生"加"重新启动"。新增示例消息 `command.session.start.restart.json`。Dispatcher 加测试覆盖"已结束、还有未确认事件的会话再次启动"。 |
| S2 | 空闲时打断，之后有没有 `result` | 先实测，再按结果处理。见下面"需要实测的一条"。 | Dispatcher 的真实 claude 测试、文档"打断"、Server（视结果）。 |
| S3 | `background_tasks_changed` 的结构 | 字段名是 `tasks`，数组。 | 新增示例消息 `event.session.message.background-tasks.json`，内容取自真实的运行记录（`experiments/` 的日志或技术验证笔记），不要凭空编。文档写出字段名。 |
| S4 | 用户消息是否回显 | Dispatcher 不回显。事件流里 `type` 为 `user` 的纯文字消息，Server 不放进时间线。 | 文档"会话事件"。 |
| S5 | hello 的时限没有常量 | 加 `HELLO_TIMEOUT_MS = 10_000`。 | `messages.ts`；Server 改为引用它。 |
| S6 | 空闲超时断开没有关闭码 | 保持现状：直接断开，Dispatcher 看到 1006。 | 文档"连接保持"。 |
| S7 | 一条不合协议的事件造成无限重连 | 由 Server 处理：一条消息校验失败，但它是 JSON、`kind` 为 `event`、能读出合法的 `sessionId` 和 `seq` 时，Server 保存原文、照常确认、不关闭连接。这条事件不进时间线，保存时要能看出它没通过校验。其他不合协议的消息仍然以 4400 关闭。握手阶段（`welcome` 之前）收到 4400 时，Dispatcher 报错退出，因为重发同一条 `hello` 结果不会变。 | 文档"顺序与不丢失"和"建立连接"。Server 网关和入库。Dispatcher 连接。 |
| S8 | 不认识的会话的事件 | Server 确认但不保存。sessionId 属于另一台设备时同样处理。 | 文档"顺序与不丢失"。 |
| S9 | 事件可以比 result 先到 | Dispatcher 不保证顺序，Server 两种顺序都要能处理。 | 文档"命令"。 |
| S10 | 命令超时后 Dispatcher 可能已经执行 | 这次不改协议。让 command 带时限或让 `session.send` 去重，留到出现实际问题时再做。 | 文档"命令"写明这个事实。`kb/known-issues.md` 的对应条目保留。 |
| S11 | seq 不连续 | 跳号合法，Server 照常保存和确认。 | 文档"顺序与不丢失"。 |

## 决定：Dispatcher 的反馈（D1–D9）

| 编号 | 问题 | 决定 | 要改哪里 |
|---|---|---|---|
| D1 | 未登录不会通过 `session.ended` 上报 | 进程起来之后的错误有两种形式：`is_error` 为 true 的 `result` 消息（进程还在），或 `reason` 为 `failed` 的 `session.ended`（进程已退出）。未登录属于前一种。Server 两种都按出错处理，见下面"Server 要跟上的行为"。 | 文档"启动失败"。新增示例消息 `event.session.message.result-error.json`，内容按 Dispatcher 实测的那条（`subtype` 为 `success`、`is_error` 为 true、`result` 为 `Not logged in · Please run /login`）。 |
| D2 | 不带 prompt 恢复时 `session.started` 不是 claude 报告的 | `session.started` 的含义改为"claude 进程已就绪"。新会话的会话 ID 由 claude 报告；不带 prompt 恢复时就是 `resumeClaudeSessionId`，这时没有 `model` 和 `permissionMode`。 | 文档"会话事件"。`events.ts` 的注释。 |
| D3 | 关于 `session.message` 的两条事实 | 写进文档：`system/init` 每个回合出现一次，不能用来判断会话刚启动；每次启动（包括恢复和重新启动）的第一条事件一定是 `session.started`，Server 可以依赖。 | 文档"会话事件"。 |
| D4 | `request_cancelled` 的 `reason` 没有列出取值 | 仍然是字符串，不改成枚举。加一个常量 `REQUEST_CANCEL_REASONS` 列出四个已知取值，写法参照 `ERROR_CODES`。接收方要容忍不认识的值。 | `events.ts`。文档"会话事件"。Dispatcher 改为引用常量。 |
| D5 | 被顶替（4409）时 Dispatcher 怎么做 | 当前连接收到 4409，说明另一个进程用了同一个 id，Dispatcher 报错退出，不重连。已经被自己放弃的旧连接收到 4409 时忽略。 | 文档"建立连接"。 |
| D6 | 密钥错误无法与其他连接失败区分 | 新增关闭码 `unauthorized: 4401`。WebSocket 升级请求的密钥不对时，Server 接受升级，不读任何消息，立即以 4401 关闭。Dispatcher 收到 4401 报错退出，与 4426 一样处理。不是 WebSocket 升级的请求仍然返回 HTTP 401。 | `messages.ts` 的 `CLOSE_CODES`。文档"建立连接"。Server 网关。Dispatcher 连接。 |
| D7 | 几个命令的 result 比"已受理"晚 | 写进文档：`session.start` 的 result 在 claude 完成初始化之后；`session.stop` 的 result 在 `session.ended` 发出之后，Server 可以依赖这一点；`session.interrupt` 的 result 在 claude 确认打断之后，这时 `request_cancelled` 已经发出。Server 等待 result 的时限不短于 30 秒。 | 文档"命令"。检查 Server 的默认时限，短于 30 秒就改。 |
| D8 | 用户消息的来源 | 这次不改，继续观察。 | `kb/known-issues.md` 的对应条目保留。 |
| D9 | 单帧大小上限 | 这次不改。16 MiB 在 M1 的使用中很难碰到，截断的格式等 M2 做卡片时和时间线的显示一起定。 | `kb/known-issues.md` 的对应条目保留。 |

`PROTOCOL_VERSION` 不变。这次的改动是新增常量、新增关闭码、新增示例消息和补充说明，不属于文档"兼容规则"里需要升版本的三种情况。

## 需要实测的一条（S2）

在 `apps/dispatcher/test/sdk-driver.real.test.ts` 里加一个用例：会话空闲（上一个回合已经结束）时打断，观察之后有没有 `result` 消息、`session.interrupt` 的答复是什么。

| 实测结果 | 怎么处理 |
|---|---|
| 没有 `result` | Server 现在的做法成立，不用改。把结论写进文档"打断"。 |
| 有 `result`（`error_during_execution` 或其他） | Server 在空闲时打断也要记下"刚打断过"，并加测试。把结论写进文档"打断"。 |

不要让 Dispatcher 去判断会话是否空闲。它不解释 claude 的输出。

## Server 要跟上的行为

- **`is_error` 为 true 的 `result` 按出错处理**：Issue 变为"出错"，`errorText` 取这条消息的 `result` 字段原文。用户打断造成的那条 `result` 除外。S12 的测试改为用示例消息 `event.session.message.result-error.json` 模拟。
- **这时进程还在**，所以重试（重新启动）之前要先发 `session.stop`。`session.stop` 返回 `session_not_found` 时当作已经停了，继续启动。
- **出错但进程还在的会话能做什么**（发消息、恢复、重试各自是否允许），由你定一个最简单、不会让用户卡住的规则，写进 `apps/server/README.md`。Web 正在另一个分支上按这份 README 开发，所以只增加说明，不要改变已有字段的名称和含义。
- S5、S7、S8、D6、D7 见上面的表。

## 做法要求

- 修 bug 和改底层行为先写能复现的测试，再改实现。
- 真实 claude 的测试按 `apps/dispatcher/AGENTS.md` 里的命令运行。它们在临时目录里运行，不会碰这个仓库。运行后确认没有留下 claude 进程。
- 错误只在最外层处理，底层函数不写 try/catch。
- 不要运行 docker。不要读写真实的 `.env` 文件。
- 你在 worktree 里工作。开始前运行 `pnpm install`。
- 提交到 `protocol-feedback` 分支，可以多次提交。不要合并到 master，不要 push。

## 完成时

1. 根目录 `pnpm test` 和 `pnpm typecheck` 通过。把通过的测试数量写进会话总结。
2. `kb/known-issues.md`：删除已解决的条目（两条"联调："、"Dispatcher：密钥错误时一直重试"），更新"Server：只用假 Dispatcher 验证过"里的核对表，更新"Server：回合结束、会话正常结束后"一条里关于 `is_error` 的那句。
3. 两份反馈笔记不要改，它们是当时的记录。
4. 写会话总结到 `私有归档·2026-09-28-protocol-feedback.md`：每一条决定落在了哪里，S2 的实测结果，哪些没做及原因。
5. 不要改 `kb/next-up.md`，由派发任务的会话在合并后更新。
