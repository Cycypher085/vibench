---
created: 2026-11-05
tags:
  - dispatcher
  - claude
  - web
  - delivery
  - known-issues
---

# Claude 收下输入就算送达，送达未知时如实说明

## PRD

### 背景

用户给 Claude 会话发消息、发回 plan 批注、回答提问时，Vibench 要确认「Claude 收到了」才显示已送达；超过 25 秒没确认就显示送达未知（KI-76）。实际上 Claude 一收下就开始思考或工作，只是要等它出第一条回复，系统才得到确认。思考久一点（effort 高）、工具跑得久一点，就会超过 25 秒。

2026-11-05 live 上的一次（Issue「设置页根据权限情况将权限置顶，加黄色背景」）：

1. 用户给中断前交上来的 plan 发整体意见。Claude 当场收下，思考了 37 秒后按意见提了一个新问题，但页面显示「没有发出去……批注和整体意见都还在，可以再发送」。
2. 用户照着提示又发了一次。这时 Claude 正等那个新问题的回答，消息排进了它的队列，25 秒后又报送达未知。这条意见会在用户回答问题后再送到 Claude 一次。

KI-76 自 2026-10-12 起已记录多次同类情况：长工具期间追加消息、验收会话的第一条消息、接力 e2e。每次 Claude 其实都收到了。

### 目标

- Claude 收下输入时页面就显示已送达，不再因为它思考或工作得久而误报。
- 真的无法确认时（断线、超时），页面如实说「不确定送到没有」，告诉用户先看 Agent 的回应再决定要不要重发，不暗示「没发出去」。

### 功能与交互

**一、什么时候算送达（Claude 会话）**

发消息、发回 plan 批注、回答已经不在等待的提问、恢复会话时带的消息、启动会话的第一条消息，都按「Claude 收下」判断：

- **Claude 空闲时发**：Claude 收下、开始这一回合，消息即显示「已送达」，通常一两秒内。它之后思考多久都不影响。
- **Claude 正忙时发**（正在运行工具，或在等你回答另一个提问、审阅另一份 plan）：消息进了 Claude 的队列，同样显示「已送达」。它在手头的事告一段落时读到这条消息，这和在终端里给 Claude Code 追加消息一样。
- **会话正在启动或恢复**：启动或恢复成功、Claude 收下第一条消息，就算送达，不必等它出第一条回复。

送达之后的连带变化照旧：plan 批注送达后，这一版 plan 不再等待；消息送达后，Issue 的出错、回合结束等关注照旧清除。Claude 正在等你回答的提问，不会因为你另发了一条消息而算作已回答，关注仍在。

**二、送达未知时用户看到什么**

送达未知只剩真正无法确认的情况：发送途中连接断了、Dispatcher 那边超时、Claude 收下之前进程退出了。三个输入处统一这样显示：

- **发消息框、plan 审阅页、提问的回答表单**：用黄色的提醒，不用红色的报错。标题「不确定送到没有」；正文说明 Agent 可能已经收到，先看会话里它之后有没有回应，没有回应再发一次；下面附原始的错误信息。写的内容（消息、批注和整体意见、回答）都留着，页面不主动劝人重发。能不能再发照现有规则：消息、Agent 已不在等的提问和 plan 可以手动再发；Agent 还在等的提问或 plan，Server 本来就拒绝在送达未知时重复提交，并说明要先核对会话记录。
- **真正的发送失败**（Agent 拒绝、会话不在了等）：保持现在的「没有发出去」或「提交失败」红色报错。
- **时间线上 Server 代发的消息**（plan 批注、提问回答、自动继续等变成的消息）：送达未知时写出真实原因（原始错误），不再一律写「发送途中 Server 重启了」。时间线上用户自己的消息在送达未知时已经有正确提示，不变。

### 不做的事

- Codex 会话的送达确认（它有自己的确认方式）。
- 送达未知时自动重发，或者对重复的消息去重。
- 撤回已经排进 Claude 队列、还没被读到的消息。
- 调整 25 秒的期限。改成按收下判断以后，这个期限只在真正收不到时才起作用。
- 今天 live 上那条重复的整体意见：它已经在 Claude 的队列里，由用户回答问题后自己看着处理。

### 验收标准

1. 对着真实的 claude：让它在高 effort 下思考很久的一条消息，几秒内就显示已送达，不再出现送达未知。
2. 对着真实的 claude：它在等你回答一个提问时另发一条消息，这条消息几秒内显示已送达；回答提问后，Claude 读到这条消息，提问的关注在回答前一直还在。
3. 对着真实的 claude：中断前交上的 plan，发回整体意见（带着恢复会话），几秒内显示已送达，这一版 plan 不再等待。
4. 发消息框、plan 审阅页、提问回答表单三处，送达未知时都显示黄色的「不确定送到没有」、查看建议和原始错误，写的内容仍在；真正失败时仍是红色的「没有发出去」或「提交失败」。
5. 时间线上 Server 代发的消息送达未知时，写的是原始错误，不出现「发送途中 Server 重启了」，除非真是那个原因。
6. 旧版 claude 不发「收下」信号时，仍按它第一条回复确认，不会报错或卡住。

## Tech Design

### 现状

**Dispatcher 的接收确认**（`apps/dispatcher/src/agents/claude/sdk-driver.ts`）

- 驱动启动 claude 时带 `extraArgs: { 'replay-user-messages': null }`。`send()` 给每条输入一个新的 UUID，放进 `receipts`，挂 25 秒定时器，超时以 `send_unknown`（`agent input receipt timed out; do not resend automatically`）拒绝，然后 `input.push(content, uuid)`。
- `onMessage()` 只认 `type === 'user'` 且 `uuid` 在 `receipts` 里的消息（claude 的回显），见到就 resolve。所有消息照常以 `{ type: 'message' }` 转给 session manager，原样上报 Server。
- `pump()` 在 claude 退出时，把还没确认的 receipt 以 `send_unknown`（`agent exited before input was acknowledged`）拒绝。
- `session.start` 带 prompt 时，`session-manager.ts` 在 create / resume 之后调 `agent.send(prompt, images)`；`session.send` 调 `agent.send(text)`。两者都走同一个 `send()`，Server 的「Agent 已不在等的提问 / plan 作为消息发出」（`service.ts` 的 `deliverAsMessage`）也落在这里。

**claude 实际怎么发信号**（Claude Code 2.1.311、SDK 0.3.283，证据 `tmp/2026-11-05-send-unknown/`）

- claude 从输入流读到一条带 UUID 的输入时，立刻发一条流消息 `{ type: 'command_lifecycle', command_uuid: <输入的 UUID>, state: 'queued', uuid, session_id }`。空闲时紧接着是 `state: 'started'`（开始这一回合），回合完后是 `completed`。回合进行中收到的输入只有 `queued`，等 claude 在工具之间吸收它时才有下一状态（KI-76 记录过 2026-10-13 的 `absorbed_mid_turn`）。
- live 库里 30 条输入：`queued` → `started` 都是 0 秒；同 UUID 的 user 回显**每一次**都和这一回合的第一条 assistant 消息同时到达（2–37.6 秒）。所以现在 25 秒等的其实是「第一条回复」。
- 一个进程的第一条输入，`queued` 比 `system/init` 早到（事件 seq 223 对 225）。
- `system/init.capabilities` 里有 `msg_lifecycle_v1`，但 SDK 的类型声明（`sdk.d.ts`）里没有 `command_lifecycle` 消息，也没有这项能力的说明。`SDKControlInterruptRequest.cancel_queued` 的注释提到 `command_lifecycle 'cancelled'`：只有带 `cancel_queued: true` 的打断才会把排队中的输入取消，Vibench 的打断不带它，排队中的输入在打断后仍会执行。

**Server**：`domain/sessions/writes.ts` 的 `failureDelivery()` 把 `send_unknown`、`command_timeout`、`dispatcher_disconnected` 记为 `unknown`，其他错误记为 `failed`。接口照常把命令错误以 `commandFailed()` 返回（`send_unknown` 是 422）。送达后的连带动作（`clearAttentionAfterInput` 按 `ACTIONS` 只清对应原因的关注，`message` / `revise` 清不掉 `question`；detached plan 的 `settle`）不需要改。

**Web 上送达未知的四处显示**

| 位置 | 文件 | 现在 |
|---|---|---|
| 发消息框（含暂停连接时带消息恢复） | `features/session/use-desk-actions.ts` 的 `send` / `resume` 的 `onError` → `components/desk-notice.tsx` 的 `noticeOf()` | 红色「消息没有发出去」 |
| plan 审阅页 | `features/plan-review/ReviewNotices.tsx`（`sendError`） | 红色 `ApiFault`「没有发出去」+「批注和整体意见都还在，可以再发送。」 |
| 提问的回答表单 | `features/timeline/QuestionForm.tsx`（`failure`，约 394 行） | 红色 `ApiFault`「提交失败」 |
| 时间线上 Server 代发的消息 | `features/timeline/entries.tsx` 的 `ServerMessageEntry` | 固定接「（送达情况未知：发送途中 Server 重启了）」 |

用户自己的消息在时间线上（`UserMessageEntry`）已经显示「送达情况未知」和 `item.error`，不改。Server 重启造成的送达未知，`item.error` 是 `recovery.ts` 的 `DELIVERY_UNKNOWN`（「Server 重启，不确定这条消息有没有送到 claude」），所以代发消息直接显示 `item.error` 就能写对原因。

### 方案

Dispatcher 改成「同 UUID 的 `command_lifecycle` 或 user 回显，先到哪个就算收下」；Web 用一个判断函数把三种送达未知的错误码和真正的失败分开显示。Server、协议、HTTP 接口都不变，不加 `PROTOCOL_VERSION` 和 `API_VERSION`。

关键决策：

1. **`queued` 就算收下，不等 `started`**。输入排进 claude 的队列后，不取消就一定会执行，这时重发就会重复，正是「送达」要表达的意思。只认 `started` 时，回合进行中发的消息（这次的第二次发送、10-13 的长工具）仍会超时，所以不选。
2. **不按 `msg_lifecycle_v1` 判断要不要用它**：第一条输入的 `queued` 比 `system/init` 早到，那时还不知道这项能力。不发 `command_lifecycle` 的旧版 claude 自然退回到等回显，两路信号并存就是兼容方式。
3. **`cancelled` 不算收下**：只收 `queued`、`started`、`completed` 等其他状态（凡是 `state !== 'cancelled'`）。实际上 `queued` 总是先到，这一条只是防御。
4. **25 秒期限和退出时的拒绝都保留**，现在只在 claude 真没收下时才起作用。不调长期限：那只能缓解思考久的情况，等提问时发的消息照样会超时。
5. **Web 只改 Claude、Codex 共用的显示**：判断依据是 HTTP 错误码，与 Agent 无关。Codex 的 `send_unknown` 一样显示成「不确定送到没有」，这本来就是它的含义。

### 数据变动

无。`command_lifecycle` 原本就作为 `session.message` 事件上报和入库，时间线不显示它，这次不变。

### 逻辑变动

**Dispatcher**（`apps/dispatcher`，先读本目录的 `AGENTS.md`，Bun）

- `src/agents/claude/sdk-driver.ts`
  - `onMessage()`：除了现有的 user 回显，再认 `command_lifecycle`。SDK 的 `SDKMessage` 联合类型里没有它，写一个小的读取函数，从 `unknown` 里取 `type === 'command_lifecycle'`、`typeof command_uuid === 'string'`、`typeof state === 'string'`、`state !== 'cancelled'`（执行者补充字符串检查，避免缺字段消息误确认） 的 `command_uuid`，命中 `receipts` 就 resolve（与回显共用同一段清理：清定时器、删条目、resolve）。消息仍然照常 `emit`。
  - `send()` 的注释写明确认的两路信号和原因，指向 `kb/docs/claude-code-behavior.md` B2。
  - 25 秒定时器和 `pump()` 里的退出拒绝不变。
- `test/support/fake-sdk.ts`：确认方式可选，现有 `acknowledge` 的布尔语义保留（`true` = 回显），另加一种只发 `{ type: 'command_lifecycle', command_uuid, state: 'queued' }`、不回显的方式，供新测试用。具体字段名由实现决定，不要改动现有测试的含义。
- `src/agents/interface.ts` 中 `send` 的注释（「Resolve on native acceptance」）如需要，补一句 Claude 的收下指什么。

**Web**（`apps/web`，先读 `apps/web/AGENTS.md`、`apps/web/DESIGN.md`、`kb/docs/storybook.md`）

- 新增判断函数 `isDeliveryUnknown(error: unknown): boolean`：`error instanceof ApiError` 且 `code` 是 `send_unknown`、`command_timeout`、`dispatcher_disconnected` 之一。放在 `lib/` 下合适的位置（如 `lib/api/client.ts` 旁），注释写明它与 Server `domain/sessions/writes.ts` 的 `failureDelivery()` 对应，两边要一起改。
- `components/desk-notice.tsx`：加 `deliveryUnknownNotice(error: ApiError): Notice`，`tone: 'caution'`，`title: '不确定送到没有'`，`code`、`detail` 照 `noticeOf` 的取法，`note` 写「Agent 可能已经收到。先看会话里它之后有没有回应，没有回应再发一次。」`noticeOf()` 本身不改：它也用于打断、启动等不是「发出内容」的操作。
- `features/session/use-desk-actions.ts`：`send` 的 `onError`，以及 `resume` 在 `paused` 时（带消息恢复）的 `onError`，遇到 `isDeliveryUnknown` 用 `deliveryUnknownNotice`，其余不变。
- `features/plan-review/ReviewNotices.tsx`：在 `answer_submitting` 分支旁加送达未知分支，用 `CautionBox`（`role="alert"`），粗体「不确定送到没有」，下面原始错误（code + detail/message），再一行：`pending` 时「批注和整体意见都还在。Agent 可能已经收到：先到 Issue 页看它之后有没有回应（改 plan 或提问），没有再发送。」，不再 `pending` 时「批注和整体意见都还在这个页面上。」
- `features/timeline/QuestionForm.tsx`：`failure` 是送达未知时，用同样的 `CautionBox`「不确定送到没有」+ 原始错误 +「回答还在。Agent 可能已经收到：先看它之后有没有回应，没有再提交。」；其他错误仍是 `ApiFault`「提交失败」。若 `onError` 里有基于错误码的后续处理（现有 `request_not_pending` 那段），保持不变。
- `features/timeline/entries.tsx` 的 `ServerMessageEntry`：送达未知的后缀改成 `（送达情况未知：${item.error ?? '没有确认 Agent 收到'}）`，不再写死「发送途中 Server 重启了」。
- 文案用词与现有界面一致（「Agent」，不写「claude」）。

**文档**

- `kb/docs/claude-code-behavior.md` B2：改写为「每条输入带 UUID；claude 读到时发 `command_lifecycle`（`queued`，空闲时随后 `started`、`completed`），回显与这一回合的第一条 assistant 消息同时到；收下以先到的为准」，依据写新的驱动测试和真实测试，版本 2.1.311 / SDK 0.3.283。文末「升级后跑什么」那类清单如有涉及 B2，一并更新。
- `kb/docs/dispatcher-protocol.md`：第 273 行 `session.send` 的确认方式、第 307 行「用户消息回显用于受理确认」改成新的说法（同 UUID 的 `command_lifecycle` 或回显，排进队列即算受理，回合进行中也一样）。
- `kb/docs/server-api.md` 第 1301 行「发消息」：补一句 Claude 会话排进 claude 的队列即算送达，回合进行中发送也是如此，claude 在手头的事告一段落时读到。
- Web 文档：按 `apps/web/AGENTS.md`「文档」找到描述发消息、审阅 plan、回答提问失败显示的那份（多半是 `kb/docs/web/workbench.md`），有相关描述就同步。
- 收尾：删掉 `kb/known-issues.md` 的 KI-76，写 session 总结（私有会话归档，「已解决的已知问题」一节写 KI-76 的经过）。

### 实施步骤

- [x] 1. Dispatcher 行为测试（先写，跑红）：`test/agent-contract.test.ts` 或新文件 `test/input-receipt.test.ts`，用 `FakeSdk` 覆盖下面「测试与验证」的 D1–D5。
- [x] 2. 改 `sdk-driver.ts` 与 `fake-sdk.ts`，D1–D5 通过；`mise exec -- bun test test/agent-contract.test.ts test/first-message-images.test.ts` 等相关文件通过。
- [x] 3. 真实 claude 测试：在 `test/sdk-driver.real.test.ts` 加 R1、R2，`VIBENCH_REAL_CLAUDE=1 mise exec -- bun test test/sdk-driver.real.test.ts -t '<用例名>'` 只跑新用例，通过并把观察到的间隔记进 `tmp/real/notes.jsonl`（沿用现有做法）。
- [x] 4. Web：`isDeliveryUnknown`、`deliveryUnknownNotice`，改四处显示。
- [x] 5. Web 故事：按 W1–W6 新增或改动故事和断言，`STORIES=<路径片段> pnpm test:stories` 只跑相关故事；截图看 W1–W4 的样子，存到 `tmp/2026-11-05-claude-input-receipt/`。
- [x] 6. 改文档（B2、协议文档、server-api、Web 文档）。
- [x] 7. `pnpm stack` 真实走查（见下文），记录结果。
- [x] 8. 收尾：`apps/dispatcher`、`apps/web` 各跑一次 `pnpm test`，根目录 `pnpm typecheck`；删 KI-76、写 session 总结；一次提交代码与文档（共享 index，用 `git commit -- <路径>`）。

### 测试与验证

**Dispatcher 行为测试（FakeSdk）**

- D1：claude 只发同 UUID 的 `command_lifecycle queued`、从不回显时，`send()` 成功（对应 PRD 验收 1、2、3 的机制）。
- D2：只有回显、没有 `command_lifecycle`（旧版 claude）时，`send()` 照旧成功（验收 6）。
- D3：别的 UUID 的 `command_lifecycle`、或 `state: 'cancelled'` 的，不算收下；之后 `stop()`，`send()` 以 `send_unknown` 失败（沿用现有「退出前未确认」的断言方式，不必等 25 秒）。
- D4：`queued` 和回显都到时只 resolve 一次，没有未处理的 rejection；两者顺序颠倒也一样。
- D5：`command_lifecycle` 消息仍作为 `message` 事件原样转出。

**真实 claude（`test/sdk-driver.real.test.ts`，`claude-sonnet-5` 即可）**

- R1（验收 1）：空闲时发一条要它先想一想再答的消息，`send()` resolve 的时刻早于这一回合第一条 assistant 消息事件，并且在发出后 5 秒内。
- R2（验收 2）：让 claude 运行 `sleep 40; echo done`，工具开始后发「工具结束后只回复：收到追加」，`send()` 在 5 秒内 resolve；工具结束后 claude 的回复里有「收到追加」，回合以 `success` 结束。

**Web 故事（`kb/docs/storybook.md`）**

- W1 发消息框（`features/workbench/Composer.stories.tsx`）：新故事，`sendMessage` 返回 422 `send_unknown`（`agent input receipt timed out; do not resend automatically`），显示黄色「不确定送到没有」、查看建议和原始错误，没有「消息没有发出去」，文字留在输入框。现有 `SendFails` 用的 `dispatcher_disconnected` 现在属于送达未知，改用一个真正失败的码（如 `session_not_found`），断言照旧是「消息没有发出去」。暂停连接带消息恢复（约 499 行那个故事）检查用的码，属于送达未知的话同样处理，并为送达未知加断言。
- W2 plan 审阅页（`pages/PlanReviewPage.stories.tsx`）：新故事，`revisePlan` 返回 422 `send_unknown`，显示「不确定送到没有」和查看建议，批注和整体意见仍在，没有「可以再发送」。现有 `request_not_found`、`version_not_pending`、`answer_submitting` 三个故事不变。
- W3 提问回答（`features/timeline/QuestionCard.stories.tsx`、`features/workbench/Composer.stories.tsx`）：新故事，回答返回 504 `command_timeout`，表单显示「不确定送到没有」，回答保留。`AnswerSubmissionFailsUnlocksDesk` 现在用的正是 `command_timeout`：把它的「提交失败」断言改成新文案（它要守的是「会话栏解除限制、草稿保留」，这一点不变），或改用真正失败的码，二选一，保证「提交失败」仍有故事守着。
- W4 时间线（`features/timeline/Entries.stories.tsx`）：Server 代发的批注消息 `delivery: 'unknown'`、`error: 'agent input receipt timed out; do not resend automatically'`，显示这段原文，不出现「Server 重启了」；`error` 是 Server 重启那句时照样显示那句。
- W5 打断等非发送操作遇到 `command_timeout` 仍是原来的红色提示（约 276 行的打断故事不变，跑一遍确认）。
- W6 `features/workbench/PendingAction.stories.tsx` 约 68 行用了 `command_timeout`，核对它展示的是什么；属于发出内容的就按上面改，不是就不动。

**真实走查（`pnpm stack`，按 `kb/docs/acceptance.md`，不用 dev 组）**

- 第 7 步（回合结束后追加消息）：照做，额外核对 `pnpm stack logs dispatcher` 里没有 `send_unknown`。
- 第 14 步（回答 claude 的提问）的变体，对应验收 2：claude 提问后先不回答，在输入框另发一条「回答完提问后，再回复：收到追加」；几秒内显示已送达（不停在「发送中」），提问卡片和「待你处理」仍在。然后回答提问，claude 按回答继续，之后回应那条追加消息。
- 第 16 步（plan 等你审阅时重启 Dispatcher）对应验收 3：发送批注后几秒内铭牌变「已发送」，时间线上「批注已发给 Agent」不带送达未知。
- 验收 1（长思考）：第 5 步的会话里或单独一个 Issue，用 effort `high` 发一条需要先想的消息（如「先仔细想清楚 1 到 200 之间所有回文素数，再只回复个数」），核对消息几秒内送达；日志与 `pnpm stack check-transcripts` 照常。R1 已在驱动层守住时序，这里看的是整条链路。
- 取证与截图放 `tmp/2026-11-05-claude-input-receipt/`。走查结束按 `kb/docs/acceptance.md`「结束时的清理」收拾。

### 风险与待定

- **`command_lifecycle` 不在 SDK 的公开类型里**（推测是内部协议，CLI 以 `msg_lifecycle_v1` 声明）。将来 claude 改名或去掉它，驱动会自动退回等回显，也就是回到今天的行为，不会出错。B2 写明这一点，并由 R1、R2 在升级 Claude Code 后守着。
- **收下之后、开始之前进程退出**：输入已排进 claude 的队列但还没执行时 claude 退出（Dispatcher 重启、崩溃），这条消息会显示已送达，实际没被执行。今天这种情况报送达未知。claude 的队列不落盘，恢复的会话里不会有它。窗口只在回合进行中发消息、随后进程被结束时出现，发生概率低，用户能从会话里看到 Agent 没回应。这次不处理；实测确实出现时再登记 known issue。
- **回合进行中发的消息显示「已送达」，但 claude 要等手头的工具或提问结束才读到**。这符合 PRD 的定义，用户在时间线上看到的是「已送达」而 Agent 还没回应。若走查觉得容易误解，再讨论要不要另加「排队中」的显示（这次不做）。
- **格式化 hook**：在 `apps/web`、`apps/server` 里用 Edit / Write 改 `.ts`、`.tsx` 会被 post-edit 的 cc-format 整文件重排。改这两个目录的文件用替换脚本做精确替换，保证 diff 只有本次改动；`.md` 不受影响。
- **live**：不在 live 上验证，不部署。合并后由用户决定何时 `pnpm live deploy`。
