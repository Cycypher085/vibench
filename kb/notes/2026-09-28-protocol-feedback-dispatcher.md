---
created: 2026-09-28
tags:
  - protocol
  - dispatcher
  - feedback
---

# 协议反馈：Dispatcher 开发中发现的问题

> 来源：M1 Dispatcher 开发（分支 `m1-dispatcher-ts`）。按任务说明，这里只记录问题和建议，没有改 `packages/protocol`。Dispatcher 目前按下文"现在的做法"实现，协议修改后再跟着调整。
> 编号前的标记：**文档**表示只需要改 `kb/docs/dispatcher-protocol.md`；**协议**表示要改 zod 定义或示例消息。

## 1. 文档：未登录不会通过 session.ended 上报

- 协议文档写"进程起来之后才出的错（例如未登录）通过 `session.ended` 上报，原始错误文本放在 `error.detail`"。实测（Claude Code 2.1.283）不是这样：
  - 未登录时 claude **不退出**。它把第一条消息当作一个回合，立刻给出一条 `type: result`、`is_error: true` 的消息（`subtype` 仍是 `success`），`result` 字段是 `Not logged in · Please run /login`。进程继续等待下一条消息。
  - claude 的标准错误输出是空的。错误文本只在这条 `result` 消息里。
  - 只有 `session.stop` 之后进程才以退出码 1 结束，这时的 `session.ended` 是 `stopped`。
- 影响：PRD S12（未登录生成出错卡片）需要 Server 从 `is_error: true` 的 `result` 消息判断，而不是等 `session.ended`。
- 建议：文档改为"进程起来之后的错误可能以两种形式出现：`is_error` 为 true 的 `result` 消息（进程仍在），或 `reason: failed` 的 `session.ended`（进程已退出）"，并把未登录作为前一种的例子。
- 现在的做法：Dispatcher 原样转发这条 `result`。进程退出时如果 SDK 抛出了错误，`error.message` 用 SDK 的错误文本（它有时是唯一有用的信息），`error.detail` 仍然只放标准错误输出。

## 2. 文档：不带 prompt 恢复时，session.started 不是 claude 报告的

- claude 的会话 ID、模型、权限模式都在 `system/init` 消息里，而 `system/init` 只在一个回合开始时出现。不带 `prompt` 恢复会话时，发出第一条 `session.send` 之前没有任何回合，也就没有 `system/init`。
- 现在的做法：进程完成初始化后立即上报 `session.started`，`claudeSessionId` 取 `resumeClaudeSessionId`（实测恢复后 ID 不变），不带 `model` 和 `permissionMode`。
- 建议：文档里 `session.started` 的含义改为"claude 进程已就绪。新会话的会话 ID 由 claude 报告；不带 prompt 恢复时就是 `resumeClaudeSessionId`，此时没有 `model`、`permissionMode`"。

## 3. 文档：给 Server 的几条关于 session.message 的事实

- `system/init` **每个回合都会出现一次**，不只在会话开始时。Server 不能用它判断"会话刚启动"。
- 用户配置了 SessionStart hook 时，`system/hook_started`、`system/hook_response` 会在 `system/init` 之前到达。Dispatcher 把它们暂存，先发 `session.started`，所以每次启动（包括恢复）的第一条事件一定是 `session.started`。建议把这条保证写进文档，Server 可以依赖它。

## 4. 协议：request_cancelled 的 reason 取值没有列出

- 现在是自由文本。Dispatcher 使用的取值：

| reason | 含义 |
|---|---|
| `interrupted` | 回合被 `session.interrupt` 打断 |
| `stopped` | 会话被 `session.stop` 结束 |
| `session_ended` | 进程自己结束了（崩溃或正常退出） |
| `withdrawn` | claude 自己撤回了请求，不是因为上面几种情况 |

- 建议：在 `events.ts` 的注释或文档里列出这些取值，说明接收方要容忍不认识的值。不需要改成枚举。

## 5. 文档：关闭码 4409（被顶替）时 Dispatcher 怎么做没有规定

- 文档只说"同一个 Dispatcher id 出现新连接时，Server 关闭旧连接"。如果被关闭的一方继续重连，两个同 id 的 Dispatcher 会互相顶替，无限循环。
- 现在的做法：Dispatcher 自己的旧连接（已被放弃的 socket）收到 4409 时忽略；**当前**连接收到 4409 说明另一个进程用了同一个 id，Dispatcher 报错退出，和版本不一致（4426）一样处理。
- 建议：把这条写进文档"建立连接"一节。

## 6. 协议：密钥错误无法和其他连接失败区分

- 密钥错误时 Server 返回 HTTP 401。Bun 的 WebSocket 客户端拿不到 HTTP 状态码，只得到关闭码 1002、原因 `Expected 101 status code`，和 Server 的任何非 101 响应一样。
- 现在的做法：按普通断线处理，每 30 秒重试一次，日志里写出原因。用户只能从日志里发现密钥错了。
- 建议（二选一）：
  - Server 对密钥错误也接受升级，然后用一个新的关闭码（例如 `4401`）关闭，Dispatcher 收到后报错退出。
  - 或者保持现状，把"密钥错误时 Dispatcher 会一直重试"写进文档。

## 7. 文档：几个命令的 result 比"已受理"晚

- `session.start` 的 result 在 claude 完成初始化之后才发出。实测加载用户设置和插件时约 2.5 秒，MCP 服务器多时会更久。
- `session.stop` 的 result 在进程退出、`session.ended` 发出之后才发出。SDK 先关闭标准输入，等约 2 秒，再结束进程。
- `session.interrupt` 的 result 在 claude 确认打断之后发出，此时被撤回请求的 `request_cancelled` 已经发出。
- 建议：Server 的命令超时不要短于 30 秒；文档注明上面三条顺序，Server 可以依赖"`session.stop` 成功时 `session.ended` 已经发出"。

## 8. 协议（低优先级）：用户消息的来源

- SDK 的类型注释说：包装键盘输入的宿主要给用户消息标上 `origin: {kind: 'human'}`，否则被视为来源不明，在一些"严格判断是否为人"的地方会被拒绝。具体影响哪些功能，文档里没有说明。
- coding 会话的消息都是用户写的；side 会话的 prompt 是 Server 拼出来的。协议里没有字段区分这两种。
- 现在的做法：都不标（技术验证时也没有标，一切正常）。
- 建议：先观察。如果以后发现不标会让某些功能失效，再在 `session.start` 和 `session.send` 里加一个可选字段。

## 9. 协议：单帧大小上限的处理

- 已在 `kb/known-issues.md` 登记。补充：Dispatcher 目前不检查帧大小，超过 16 MiB 的消息会照发。等协议规定截断方式后再实现。
