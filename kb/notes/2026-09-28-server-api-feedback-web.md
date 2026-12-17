---
created: 2026-09-28
tags:
  - server
  - web
  - api
  - feedback
  - m1
---

# Server 接口反馈：来自 Web 的 M1 开发

> 写给维护 `apps/server` 的人。
> 这里是开发 Web 时发现的 Server 接口的缺陷和不够用的地方。每一条都写了 Web 现在怎么应对，所以不处理也不影响 M1 的使用；第 1 条会让用户看到错误的状态，建议优先处理。
> Web 没有改动 `apps/server`。依据的是 rebase 到 master（合并了 protocol-feedback）之后的 `apps/server/README.md`。
>
> **处理状态（2026-09-29）**：第 1–4 条已修，Web 跟上，见 `私有归档·2026-09-29-m1-wrapup.md`。第 8 条已修（blank-input），见 `私有归档·2026-09-29-blank-input.md`。第 5 条在第 2 条之后代价很小；第 6、7、9 条和收件箱一起在 M2 定。

## 会显示错误状态的

### 1. 打断的回合被当成出错，取决于两条消息谁先到

Server 在收到 `session.interrupt` 的**成功答复之后**才把会话标成"刚打断过"（`sessions.ts` 的 `interrupt()` 里设置 `interruptPending`）。如果被打断回合的那条 `result`（`subtype: error_during_execution`）比答复先到，入库时标记还没设上，这条 `result` 就被当成真的出错：

- 时间线上是"回合出错 error_during_execution"，不是"已被你打断"；
- 合并 protocol-feedback 之后更严重：`is_error` 为 true 的 `result` 会让 Issue 变成"出错"，`errorText` 为"claude 的回合以错误结束 (error_during_execution)"；
- "你按了打断"那一条排在回合结束之后。

协议文档写明"事件可以比 result 先到，Server 两种顺序都要能处理"，Dispatcher 的实测（`sdk-driver.real.test.ts`）也没有固定这两者的先后。

复现：`DEMO_INTERRUPT_ORDER=result-first node apps/web/scripts/demo-dispatcher.ts`，启动一个 description 含 `#长任务` 的 Issue，运行中点打断。截图：`/Users/alice/Code/vibench/tmp/2026-09-28-m1-web/42-server-issue-interrupt-order.png`。

建议：在发出 `session.interrupt` **之前**设置 `interruptPending`（回合进行中时），同时插入 `interrupt` 条目；命令失败时再撤回标记。这样两种顺序结果相同，条目的顺序也对。

### 2. 回合结束后，没有结果的工具调用永远是 running

回合被打断（或者 claude 退出）时，正在执行的工具调用往往不会再有 `tool_result`。Server 不会在回合结束时处理这些条目，它们的 `state` 一直是 `running`。

Web 的应对：一个工具调用所在的回合已经结束（后面有 `turn_end`、`session_ended` 或 `session_interrupted`），就显示为"未完成"，不再闪烁。这是 Web 从时间线的结构推出来的。

建议：回合结束、进程结束、会话中断时，把这个会话里仍是 `running` 的 `tool_call` 改成一个新状态（例如 `unfinished`），并推送 `session.item.updated`。Web 已经能容忍不认识的状态。M1 联调也发现了同一个问题，已记在 `kb/known-issues.md` 的"Server：会话中断或结束时，还没有结果的工具调用在时间线上一直显示'运行中'"。

## 不够用的

### 3. 会话没有更新时间，无法判断两个副本哪个更新

`Issue` 有 `updatedAt`，Web 用它丢弃比缓存旧的副本。`Session` 没有 `updatedAt`，而会话的状态经常变化（`busy`、`status`）。HTTP 响应（例如启动的 `{ issue, startError }`、重连后重新读取的 Issue）可能比随后推送来的 `session.updated` 更晚到达浏览器，这时 Web 会用旧的会话状态覆盖新的，直到下一次推送。

建议：`Session` 加 `updatedAt`（或一个递增的版本号），并在 `issue.session` 里一起返回。

### 4. 推送通道的心跳是注释行，浏览器看不到

`/api/stream` 每 15 秒发一条 `: keepalive` 注释。`EventSource` 会忽略注释，页面无法知道连接是不是还活着。手机切换网络、页面在后台被冻结后，连接可能已经断了但浏览器没有报错，页面就一直停在旧状态。

Web 的应对：浏览器报告网络恢复（`online`）或页面从后台回来超过 10 秒时，主动重新连接；网络断开（`offline`）时把通道当作已断，页面顶部提示"推送通道连接中"。在网络正常、连接却悄悄断掉的情况下仍然发现不了。

建议：每 15 秒发一条 `data` 消息，例如 `{ "type": "ping" }`。Web 在 45 秒没有收到任何消息时就可以自己重连。README 说要容忍不认识的 `type`，现有的 Web 会忽略它。

### 5. 断线期间对已有条目的更新补不回来

已登记在 `kb/known-issues.md`（"Server：推送通道不保存历史"）。

Web 的应对：重连后从"最早一条还会变化的条目"之前开始用 `after` 读取（运行中的工具调用、等待中的请求、发送中的消息），把它们的新状态一并读回来。会话很长、又有一个很早的工具调用一直是 `running` 时（见第 2 条），要多读几页。第 2 条解决后这个代价就小了。

### 6. 会话里看不出 claude 在等用户回答

claude 提问或请求退出 plan mode 时，回合还没结束，`session.busy` 是 true。只看会话，页面会显示"claude 正在工作"，而实际上轮到用户。

Web 的应对：当前回合里有一条 `state: pending` 的 `request` 时，显示"claude 在等你回答"，不显示工作中的动画。这是从时间线推出来的，时间线还没读到时退回到"正在工作"。

建议：M2 做卡片时，在 `Session` 上给出这个事实，例如 `waitingForUser: boolean` 或等待中的请求数。项目列表和收件箱也需要它，而它们不会读取时间线。

### 7. 换一个会话看就要重连推送通道，重连后全部重读

时间线只推给在查询参数里订阅了的连接，换订阅要重新连接。每次重新连接 Web 都要按 README 的办法重新读取当前页面的数据，在手机上从一个 Issue 点到另一个 Issue 时，每次都会有一次重连和一轮重新读取。

不影响正确性，只是多余的请求。*（推测）* 单用户、同时打开的会话不多，也可以考虑让一个连接收到所有会话的条目，由 Web 自己过滤；或者提供在已有连接上增减订阅的接口。

## 规则上的小问题

### 8. 只有空白的标题被接受

`title` 和 `description` 的校验是 `z.string().min(1)`，只有空格的标题也能保存。任务说明要求"是否为空"以 Server 的规则为准，所以 Web 也只拦空字符串。如果只有空白的标题应当拒绝，建议在 Server 上改，Web 会跟着改。`description` 只有空白时发给 claude 的也是空白，同样建议由 Server 决定。

**已修（2026-09-29，blank-input）**：用户决定拒绝。标题、description、验收标准、追加的消息、恢复时带的消息、项目名称只有空白时，Server 返回 400 `invalid_request`，`message` 写明字段；Web 在提交前用同样的规则禁用按钮和快捷键，标出字段并提示。验收标准 `null` 表示没有设置，空字符串也被拒绝，Web 不填时发送 `null`。内容仍然原样保存、原样发送。规则见 `apps/server/README.md`"约定"。

### 9. 项目列表没有任何活动信息

`GET /api/projects` 只返回项目本身。项目列表看不出哪个项目里有 claude 在工作、哪个在等用户。M2 的收件箱会取代它成为首页，届时再定。

## 已经够用的

- 预览接口（`POST /api/issues/preview`、`GET /api/issues/:id/preview`）：Web 创建表单和草稿页都直接显示它返回的文字。
- 启动结果带 `startError`、错误带原始 `detail`、"出错但进程还在"的规则：都按 README 实现了，页面上各有对应的显示。
- 分页的 `before` / `after` 和 `hasMore`：向上翻页和断线补齐都够用。

## 相关文档

- `apps/server/README.md` — 本文依据的接口说明
- `私有归档·2026-09-28-m1-web.md` — 这些问题是在哪一步发现的
- `kb/known-issues.md` — 以"Web："开头的条目记录了 Web 这边的应对和剩下的风险
