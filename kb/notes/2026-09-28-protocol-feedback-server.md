---
created: 2026-09-28
tags:
  - protocol
  - server
  - feedback
  - m1
---

# 协议反馈：来自 Server 的 M1 开发

> 写给维护 `packages/protocol` 和 `kb/docs/dispatcher-protocol.md` 的人。
> 这里是开发 Server 时遇到的协议没有说清楚的地方。每一条都写了 Server 现在怎么做的，所以不处理也不影响 M1 的测试；但其中几条需要 Dispatcher 的行为与 Server 的假设一致，联调前要对一遍。
> Server 没有改动 `packages/protocol`。

## 需要在联调前确认的

这几条 Server 做了假设，假设不成立会出现错误的行为。

### 1. 出错后重试：同一个 sessionId 不带 resume 再次启动

Issue 出错后用户点"重试"，Server 用**原来的 sessionId** 再发一次 `session.start`，带 `prompt` 和 `firstSeq`（已存的最大 seq 加 1），不带 `resumeClaudeSessionId`。这样一个 Issue 始终只有一个会话，事件序号连续。

协议文档只在"恢复"里提到 `firstSeq`，zod 定义允许它单独出现。需要确认 Dispatcher：

- 不带 resume 的启动也按 `firstSeq` 编号；
- 对一个已经结束的 sessionId 再次启动时不返回 `session_exists`。特别是它手里还留着这个会话未确认的事件时。

建议：在协议文档"会话的一生"里加一条"重新启动"，写明以上两点。

### 2. 空闲时打断，之后有没有 result 消息

Server 靠"刚发过 `session.interrupt`"来区分用户打断和真的出错。它只在**回合进行中**收到打断的成功答复时记下这个标记，下一条 `result` 到达时清掉。

如果会话空闲时打断也会产生一条 `error_during_execution` 的 `result`，Server 会把它当成出错。反过来，如果回合进行中打断后**没有** `result`，会话会一直显示为"在忙"。

需要确认这两种情况下 claude 的实际行为。技术验证只测了回合进行中打断的情况。

### 3. `background_tasks_changed` 消息的结构

协议文档说要看"任务列表是否为空"，但没有给出字段名，也没有示例消息。Server 按 `experiments/lib/harness.ts` 的写法读取 `message.tasks`（数组）的长度；不是数组时忽略这条消息。

建议：增加示例消息 `event.session.message.background-tasks.json`，并在文档里写出字段名。

### 4. Dispatcher 是否把用户消息回显到事件流里

Server 在发出 `session.start`、`session.send` 时自己记录用户消息，事件流里 `type` 为 `user` 的纯文字消息一律不进时间线（带 `tool_result` 的照常处理）。如果 Dispatcher 启动 claude 时开了回显用户消息的参数，不会出现重复；但 claude 自己生成的 `user` 文字消息（如果有）也会被忽略。

建议：在文档里写明 Dispatcher 不回显，或者写明 Server 应当忽略。

## 协议里缺少的定义

### 5. hello 的时限没有常量

文档写的是 10 秒，`messages.ts` 里有 `PING_INTERVAL_MS`、`CONNECTION_TIMEOUT_MS`，没有对应的 `HELLO_TIMEOUT_MS`。Server 在自己的配置里写死了 10 秒。

建议：在 `messages.ts` 里加上这个常量。

### 6. 空闲超时断开没有关闭码

60 秒没有数据时 Server 直接掐断连接（对方没有响应，做不了关闭握手），Dispatcher 看到的是 1006。`CLOSE_CODES` 里没有这种情况。这样做是合理的，但文档没写，Dispatcher 的开发者可能会去找一个不存在的关闭码。

建议：在文档"连接保持"里写明超时是直接断开，没有关闭码。

### 7. 一条不合协议的事件会造成无限重连

Server 收到不符合协议的消息时以 4400 关闭连接。如果这条消息是一个事件，Dispatcher 重连后会把它当成未确认的事件再发一遍，再次被关闭，循环下去。

Server 目前按文档的字面意思实现。可选的处理办法：

| 办法 | 代价 |
|---|---|
| Dispatcher 收到 4400 后，丢弃上次连接发出的最后一条事件再重连 | Dispatcher 要多记一点状态。 |
| Server 对解析失败但能读出 `sessionId` 和 `seq` 的事件，保存原文并确认，不关闭连接 | 会话记录里会有一条 Server 不理解的事件。 |

倾向后者：原文保留下来，事后还能处理。

### 8. 不认识的会话的事件

`welcome` 里只列 Server 认识的会话，这一点文档有写。但 Dispatcher 之后发来不认识的会话的事件时怎么办，文档没写。Server 现在丢弃并确认，否则 Dispatcher 会一直留着它们。Server 不会主动让 Dispatcher 停掉这些会话。

同样处理的还有 sessionId 属于另一台设备的事件。

建议：在文档"顺序与不丢失"里写明这种情况下 Server 会确认但不保存。

## 已经按文档实现、但值得写明的

### 9. 事件可以比 result 先到

`session.started` 可能在 `session.start` 的 result 之前到达。Server 两种顺序都能处理：发命令之前先把会话记录建好。文档可以写明 Dispatcher 不需要保证这个顺序。

### 10. 命令超时后 Dispatcher 那边可能已经执行了

Server 等 result 超时后按失败处理，但 Dispatcher 可能只是答复得慢。后果：

- `session.start`：Issue 先变成出错，之后 `session.started` 到达时 Server 把它改回运行中。
- `session.send`：消息在时间线上显示"未送达"，但 claude 可能已经收到。用户重发会导致 claude 收到两遍。

M1 没有处理第二种情况，已记入 `kb/known-issues.md`。协议层面可以让 Dispatcher 在答复超过一定时间的命令时放弃执行，但这需要 command 带上时限。

### 11. seq 不连续

文档说恢复时"如果 Dispatcher 自己记得的序号更大，以更大的为准"，所以序号跳号是合法的。Server 接受跳号：照常保存，确认到新的序号。

## 相关文件

- `apps/server/src/gateway/gateway.ts`：第 5、6、7 条
- `apps/server/src/domain/ingest.ts`：第 3、8、11 条
- `apps/server/src/domain/sessions.ts`：第 1、2、9、10 条
- `apps/server/src/domain/session-view.ts`：第 4 条
