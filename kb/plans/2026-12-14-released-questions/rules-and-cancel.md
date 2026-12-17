---
created: 2026-12-14
tags:
  - questions
  - sessions
  - protocol
  - server
  - prompts
---

# P1 规则与取消：提问不再因后续输入作废，新增取消提问

总 plan：[index.md](index.md)。这一期依赖 P0 的结论（Codex 的取消方式、claude 收到取消说明后的行为），开工前先读 `kb/docs/claude-code-behavior.md` 里 P0 新写的那几条。

## PRD

### 背景

见总 plan「背景」。这一期做设备、协议、Server、prompts、HTTP 契约和文档，不改 Web 界面。做完以后接口已经能用，Web 的按钮在 P2 加。

### 功能与交互

从 Agent 和 Server 的角度看：

1. **提问不再因为后续输入作废**。用户的消息、自动 `Continue.`、额度继续、后台任务超时提醒送到以后，detached 的提问仍然在等待，Issue 的关注不变。补答走现有的 detached 回答路径。
2. **Agent 重新提问时取代旧的**。同一条会话里出现新的提问时，这条会话里 detached 的旧提问结束，牌子显示「已作废」，结束原因是被取代。
3. **取消提问**：
   - 进程还在、提问是 Agent 自己的原生调用时，那次调用收到一个中性的结果：用户取消了这个问题、没有回答，后面列出问题原文。之后由 Agent 自己决定怎么做。
   - 提问是 detached 的时候，只把它记为「你取消了」，不发任何东西给 Agent，不恢复会话。进程不在，或者进程在但已经空闲、没有排着的输入时，Issue 的关注改成回合结束，不推送通知。
   - 回答已提交、还没确认送到时，不能取消。只读的会话、已结束的提问、权限请求和 plan 都不能取消。
4. **并发保护**：发给已释放会话的消息还在路上时，可以补答；补答提交期间，也可以发普通消息。防止同一个回答发两次的保护照旧。
5. **权限请求的行为完全不变**。

### 不做的事

见总 plan「不做的事」。这一期不改 Web 的显示；如果 Web 读到新的 `closedReason` 取值，先按「已作废」显示。

### 验收标准

- [ ] 会话包：发消息、自动继续都不让 detached 提问作废；detached 的权限请求照旧作废。
- [ ] 会话包：新提问到达时，同一会话里 detached 的旧提问变成 `cancelled`、`closedReason: 'superseded'`；不是 detached 的不动。
- [ ] 取消一个进程持有的提问：设备把 Server 给的原生拒绝结果交给那次调用，提问变成 `cancelled`、`closedReason: 'user'`。
- [ ] 取消一个 detached 提问：只记账，不发输入，不恢复会话；进程不在或已空闲时 Issue 的关注变成 `turn_end`，不推送。
- [ ] 回答在路上或送达未知时取消，返回 409 `request_delivery_unresolved`。
- [ ] 给已释放的会话发消息、消息还在送的时候补答，不再被拒绝；补答提交期间发普通消息，不再返回 `answer_submitting`。
- [ ] 取消说明的快照与 `agent-messages.md` 登记一致。
- [ ] `API_VERSION`、`PROTOCOL_VERSION` 加了，契约指纹和 schema 都更新了。

## Tech Design

### 方案

见总 plan「方案」的决定表。这一期的做法：

- 作废规则的对象从「提问和权限请求」缩小到「权限请求」。`continuationOf` 只记 detached 的权限请求，作废的证据和对照逻辑原样保留给权限请求用。这样一来，`requireNoCompetingInput` 里「有输入的 `continuation` 点到这个提问」那一支对提问自然不再成立。
- 取代放在设备上，在提问到达时处理。只看同一会话的条目，不涉及业务。
- 取消是一个新的设备命令。Server 负责检查、拼原生结果、更新关注；设备负责状态和交付。交付沿用回答的 lane 机制：原生结果在途时，提问标着 `answerDelivery: 'pending'`；送达后结果是 `cancelled`/`user`，不是 `answered`。

### 数据变动

- `packages/sessions/src/items.ts` 和 `packages/http/src/sessions.ts`：`closedReason?: 'continued' | 'user' | 'superseded'`。
- `packages/sessions/src/types.ts` 的 `RequestClosedEvent.reason`：加 `'user' | 'superseded'`。
- 取消在途时，提问上记 `cancelInputId`，用来让同一个取消重复提交时幂等。名字实现时可以改，只要和 `answerInputId` 分开。Server 的 `views.ts` `toItemView` 不把它发给 Web（和 `answerInputId` 一样剥掉）。
- `packages/http/src/sessions.ts` 的 `RequestItem` 正式声明 `answerDelivery?: 'pending' | 'failed' | 'unknown'`。Server 现在已经把这个字段发给 Web，只是契约里没写。Web 用它判断能不能取消：用 `submission` 判断，回答失败过一次以后就会永远锁住（审阅 B5）。
- `packages/http/src/sessions.ts` 的 `Session` 加 `waitingRequestId: string | null`（Server 的 `SessionView` 是 `Required<Session>`，不用可选字段）：这条会话正在等的那个阻塞提问的 `requestId`。发过很多条消息以后，提问会滚出时间线的最后一页，Web 靠这个字段单独取它（审阅 B1）。
- 不加表，不迁移。

### 接口变动

- 协议（`packages/protocol/src/commands.ts`）：

  ```ts
  export const sessionsCancelRequestPayload = z.object({
    sessionId: idSchema,
    requestId: idSchema,
    inputId: z.uuid(),
    /** The native result the Agent's call gets (Claude: the deny; Codex: per P0 E3). Null: only recorded. */
    native: jsonObjectSchema.nullable(),
  });
  // command('sessions.cancel_request', …), success('sessions.cancel_request', emptyResult)
  ```

  `PROTOCOL_VERSION` 从 29 加到 30，在 `common.ts` 的版本说明里加一行。顺序：先改 `fixtures/` 和测试，再改 zod，再 `pnpm gen:schema`。
- HTTP：`POST /api/sessions/:sessionId/requests/:requestId/cancel`，没有请求体，返回 `{ item }`。错误码：
  - 不是提问，或者题型认不出（没有 `questions`）：400 `invalid_request`，和 `answer`、`decide` 一致。
  - 已经结束：409 `request_not_pending`。
  - `answerDelivery` 是 pending 或 unknown：409 `request_delivery_unresolved`。
  - 会话只读：`session_read_only`。
  - Issue 已结束：`issue_ended`。
  - 设备离线：503 `dispatcher_offline`。detached 的取消也要经设备记账，所以离线时同样返回 503。
  - 如果 E3 定为 Codex 进程持有时不能取消：409 `request_not_cancellable`。

  只有进程持有、需要把原生拒绝交给进程时，才检查 `assertClaudeAllowed`。detached 的取消只记账，不受 Claude 暂停保护、worktree 缺失、会话正在恢复或正在压缩的限制（审阅 S1）。类型写在 `packages/http`，`API_VERSION` 从 111 加到 112，同时更新 `apps/server/src/http/api-contract.ts`，在根目录运行 `pnpm api:contract --record --base HEAD`。
- prompts（`packages/prompts/src/sessions/replies.ts`）：`ReplyInput` 加 `{ kind: 'question_cancelled'; agent: AgentId; questions: AskedQuestion[] }`。Claude 的文字草稿（P0 E1 用的就是这一句，实测后可以微调）：

  ```
  The user cancelled this question without answering it.

  Questions cancelled:
  - "<问题原文>"
  ```

  不写 stop、等用户、自行判断。问题列表的格式和 `answers` 那一支相同。Codex 按 E3 的结论写，可能只是一段错误文字。快照：`apps/server/test/fixtures/agent-messages/replies/claude-question-cancelled.txt`（Codex 有文字的话再加一份）。

### 风险与待定

- E3 如果没测出 Codex 干净的拒绝方式：Codex 进程持有的提问返回 `request_not_cancellable`，Web 在 P2 里不显示按钮。
- 取代只对 detached 生效。如果 Codex 重新提问时旧提问不是 detached（进程一直在），旧提问照常等待，由用户取消。
- 原生取消在途时进程退出了：按回答在途时的处理办法（`cancelledByAgent` 里 `answering` 那一支是转成 detached），提问保持 detached，取消改成记账完成，不再交付。实现时对照回答的这条路径写测试。
- **提问挂着期间，普通回合不触发 Reporter**（审阅 S3）：Issue 的关注一直是 `question`，`reactions/settled.ts:36` 看到已有关注就跳过 `afterIdleTurn`。如果用户在提问挂着时让 Agent 改了代码，要等提问结束后的下一个完成回合才会整理回报。这是「提问一直算在等你」带来的结果，这次接受，不改；P3 走查时记一下实际表现。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `packages/sessions/src/continuation.ts`：
  - `isClosableQuestion` 同时认提问和权限请求；
  - `continuationOf` 在发输入时，把当时还在等待的 detached 请求记进 `continuation.requestIds`；
  - `continuedBy` / `continuedQuestions` 判断输入是否越过了提问。
- `packages/sessions/src/requests.ts`：
  - `expireContinued`（:657）把越过的请求改成 `cancelled`/`continued`，调用方是 `ingest.ts:124`、`context.ts:294`、`reconcile.ts:148`（`continuedAfterRestart`）；
  - `answerable`（:194）、`answer`（:205）、`asMessage`（:240）、`requireNoCompetingInput`（:273）、`deliveryChanged`（:353）、`cancelledByAgent`（:379）、`requestArrived`（:141）；
  - 回答的原生交付走 lane：`lane.answers`、`pumpAnswers`（:476）、`nativeResult`（:559）、`instead`（:531）；工具调用的收尾是 `settleAnsweredToolCall`（:336，只认 `answered`）、`toolResultSeen`（:412，只看 `lane.answers`）。
- 设备命令的链路：`sessions.answer` 经过 `packages/sessions/src/sessions.ts`（`SessionsRequestsApi`）、`remote/schema.ts`（`CommandKind`）、`remote/proxy.ts`（入队、`CANCELLED_BY_STOP`、`CARRY_WAIT`、`refuse`/`confirm`）、`device/sync.ts`（`DeviceCommandName`、`runCommand`、`keyOf`：:616，`sessions.answer` 用 `inputId` 做键，其余默认读 `commandId`）。
- `requestArrived` 返回 `boolean`，`ingest.ts:167-172` 不收集它改动的条目。
- 只有 `launch.requests === 'ask'` 的会话（Issue 的会话）把提问交给用户，判断函数是 `asks`。Coordinator 的会话不走这些逻辑。
- Server：
  - 回答路由在 `apps/server/src/http/app.ts:1058`，「不是提问」的检查在 `domain/issue-sessions/requests.ts:32-50`（400 `invalid_request`）；
  - 拼原生回答在 `apps/server/src/agents/claude/questions.ts`、`apps/server/src/agents/codex/adapter.ts`，入口在 `apps/server/src/domain/question-answer.ts` 和 `domain/issue-sessions/commands.ts`。`answerQuestion` 先调 `requireReachable`（:495），会话正在恢复时返回 409 `session_starting`；等落定的 `settled()` 在 :588，按 `answerInputId` 匹配；
  - `domain/issue-sessions/in-flight.ts`：回答持有 `answer` 键，`requireNoAnswerIn` 在键被持有时挡这条会话自己的输入（`answer_submitting`）。plan 的决定持有 `version` 键，不算回答（`apps/server/test/in-flight.test.ts:36`）；
  - `request_closed` 的反应在 `domain/issue-sessions/reactions/request-closed.ts`。`attention.ts` 的 `clearAttentionAfterInput`（:91）在边界之后有 `turn_end`/`session_ended`/`session_interrupted` 时什么都不清；`clearAttention` 只有 `by: 'user'` 才清搁置标签。`reactions/settled.ts:36` 在已有关注时不置 `turn_end`。`push.ts:494` 的 `consider` 会为 `turn_end` 发 Web Push；
  - 等待的投影在 `domain/waiting.ts`（`waitingForSessions`）；`views.ts:395` 的 `toItemView` 剥掉 `answerInputId`、`answerError`。

### 逻辑变动

**会话包（`packages/sessions`）**

- `continuation.ts`：`isClosableQuestion` 改成只认权限请求，改个名字，比如 `isExpiredByContinuation`，注释写明提问为什么不在其中（引用本 plan）。`detachedQuestions` 随之只返回权限请求，名字同步改。
- `requests.ts`：
  - `requestArrived`：问题到达并 `announce` 之后，把同一会话里 `pending`、`detached`、`request.kind === 'question'`、`requestId` 不同的条目改成 `cancelled`/`superseded`，并 `close(…, 'cancelled', 'superseded', null, now)`。回答在途（`answerDelivery` 是 pending 或 unknown）的不取代，保持原样，和作废规则一致。被取代的条目 ID 要交回给 `ingest.ts` 的 `out.updated`：把返回值改成带上这些 ID，或者另给一个出参。
  - 新增 `cancelRequest(ctx, tx, sessionId, requestId, { inputId, native })`：
    - 已有同一 `inputId` 的取消，直接返回；
    - 条目不存在、不是提问、不在等待，直接返回（Server 已经先挡过）；
    - `answerDelivery` 是 pending 或 unknown 时，抛 `RequestDeliveryUnresolved`；
    - 进程持有（`row.status === 'running' && !detached && request.native`，和 `answer` 判断原生路径的条件一致；不用 `heldByProcess`，因为它要求提问是阻塞的，会把 Codex 进程还在等的非阻塞提问漏到记账分支，那次请求就再也收不到结果）：
      - `native === null` 时抛错，不改状态。绝不能静默标成 `cancelled`，否则 Agent 会永远卡在那次调用上，空闲释放也会被挡住（审阅 B4）；
      - 否则记 `answerDelivery: 'pending'` 和 `cancelInputId`，交给 lane；
    - 其他情况（detached，或进程不在）：直接改成 `cancelled`/`user`，并 `close(…, 'cancelled', 'user', null, now)`。`input` 传 null 表示这是记账取消；原生取消送达时传 `inputId`。
  - **lane 固定复用 `lane.answers`**，`NativeAnswer` 加 `cancel: boolean`，不另开表：`toolResultSeen` 只看 `lane.answers`，另开表的话，`tool_result` 比 `nativeResult` 先到时，取消会被错标成已回答（审阅 B4）。各处按 `intent.cancel` 分开处理：
    - `nativeResult` 送达：改成 `cancelled`/`user`，`close`，清掉 `answerDelivery`、`cancelInputId`、`answerError`，保留 `submission`（草稿要能复制），并照回答落定时那样清 `backgroundStop`、调 `refreshBusy`（:585、:608）；
    - `pumpAnswers`/`nativeResult` 遇到进程已不在、提问已 detached，或 `NO_ANSWER` 且调用已不在运行时，不走 `instead`（它会把取消标成失败）也不走 `answeredWith`，改成记账取消，结果同上；
    - `toolResultSeen` 遇到在途的取消，不标成已回答；
    - `settleAnsweredToolCall` 同时放行 `state === 'cancelled' && closedReason === 'user'`。原生拒绝产生的是出错的 `tool_result`，那次调用收尾成结束，不显示成红色的出错。
- **设备命令的链路**，每一处都在 `sessions.answer` 旁边加上 `sessions.cancel_request`：
  - `sessions.ts`：`SessionsRequestsApi.cancelRequest`；
  - `remote/schema.ts`：`CommandKind`；
  - `remote/proxy.ts`：入队、`CANCELLED_BY_STOP`、`refuse`/`confirm`；**不进** `CARRY_WAIT`；
  - `device/sync.ts`：`DeviceCommandName`、`runCommand`，以及 `keyOf` 用 `inputId` 做键。漏改 `keyOf` 的话，它会去读不存在的 `commandId`，写 `as_applied.key` 时抛 NOT NULL 异常。

**协议（`packages/protocol`）**：见「接口变动」。示例消息放进 `fixtures/`。

**Dispatcher（`apps/dispatcher`）**：只在命令表里接上新命令。实际执行在会话包里，原生结果的交付沿用回答的驱动接口（Claude 的权限回调返回 deny，Codex 依 E3）。

**Server（`apps/server`）**：
- 路由 `POST …/requests/:requestId/cancel`，放在 `answer` 旁边。
- 领域函数放在 `domain/issue-sessions/commands.ts`，跟回答同一处：
  - 检查顺序见「接口变动」。detached 的取消只查 `requireOpen`、`requireWritable`、设备在线、提问在等待、送达状态；进程持有时再加 `assertClaudeAllowed`；
  - 取 `InFlight` 的 `answer` 键：取消和回答互斥，后到的那个返回 `request_not_pending`；
  - 进程持有时，用 `composeReply({ kind: 'question_cancelled', … })` 拼原生结果；
  - 发 `sessions.cancel_request`，等关闭事件，返回条目。等待方式和回答一样，但 `settled()` 要按 `cancelInputId` 匹配，取消失败时的错误文字也和回答分开。
- **补答不被会话恢复挡住**（审阅 B2）：`answerQuestion` 对 detached 的提问，在 `session.status === 'starting'` 时放行。设备那边会走 `asMessage` 把补答排进队，等会话起来后按顺序送达。要核对 `commands.ts:536` 在 `resuming` 为 false 时的等待方式，返回的条目或 pending 状态要符合契约。
- `in-flight.ts`：提问的回答和取消持有 `answer` 键时，`requireNoAnswerIn` 不再挡普通输入。只有权限决定在途时还挡，用单独的键区分。plan 的决定本来就不在这里，不要新加限制。
- `reactions/request-closed.ts`（审阅 B3）：
  - `reason === 'user'`：直接调 `clearAttention(tx, issueId, { by: 'user', actions: ['answer'] }, …)`，不经 `clearAttentionAfterInput`。detached 提问后面必定有 `session_interrupted`，经过它就什么都清不掉，搁置标签也会留着。
  - 清完以后，如果 `waitingOf(r) === null`、这次是记账取消（`event.input === null`，见会话包 `cancelRequest`），并且会话没在工作、没在恢复、没有排着的输入（没有 `turnActive`，`backgroundTasks === 0`，状态不是 `starting`，没有 `r.inputWaiting()`），而且 Issue 当前没有别的关注：`raiseAttention(…, 'turn_end', …)`，紧接着 `markAttentionPushed`。用户刚刚自己点了取消，不给他推送通知。这一条把「进程不在」放宽到「进程在但已经空闲」（g1 的情况：发了别的消息、回合已结束，这之后不会再有 `turn_end` 事件）。
  - `superseded` 不单独处理，沿用现有的 `waitingOf(r)` 检查。新的提问如果是非阻塞的，`question` 关注照常清掉。
- `domain/waiting.ts`：核对 `waitingForSessions`，确认对设备上的会话只看条目状态，不需要再排除「已越过」的提问。
- `views.ts` 的 `toItemView`：剥掉 `cancelInputId`；Session 视图填 `waitingRequestId`。
- 受影响的现有 Server 测试（审阅 B6）：`stale-question.test.ts`、`answer-request.test.ts:492`、`invariants-answer-expiry.test.ts:132`、`invariants-compact-end.test.ts:230`、`issue-session-commands.test.ts:215`、`old-sessions.test.ts:324`，以及 `in-flight.test.ts`。逐个判断：断言提问被 `continued` 或返回 `answer_submitting` 的，按新规则改写；断言权限请求、`request_delivery_unresolved`、`request_not_pending` 的，保留。

**prompts（`packages/prompts`）**：`question_cancelled` 和快照，见「接口变动」。

**文档**：
- `kb/docs/server-api.md`：
  - 「detached 提问的有效期」改写成「提问的有效期」：提问结束的几种方式，权限请求仍按继续作废，并发保护的新范围；
  - 新增「取消提问」小节，放在「回答提问」之后；
  - 「权限请求」:2074 的引用；
  - 「空闲释放」里「下次回答改为随消息恢复」那句检查一下。
- `kb/docs/agent-messages.md`：「拼进用户消息的」加一行「取消一个 Agent 在等的提问」。
- `kb/docs/glossary.md`：请求的 `cancelled`「已作废」那行补上 `closedReason` 的三个取值和「已取消」。
- `kb/docs/dispatcher-protocol.md`：新命令。

### 实施步骤

- [ ] 读 P0 的结论，定 Codex 的原生结果形状（或者定为不支持）
- [ ] 协议：fixtures、测试、zod、版本说明、`pnpm gen:schema`
- [ ] prompts：`question_cancelled` 的测试和快照（先写快照，看它失败），再实现
- [ ] 会话包：先写测试（见下），再改 `continuation.ts`、`requests.ts`、lane
- [ ] 设备命令的链路（`sessions.ts`、`remote/schema.ts`、`remote/proxy.ts`、`device/sync.ts`），Dispatcher 接上命令
- [ ] Server：路由、领域函数、`answerQuestion` 放行恢复中的补答、`in-flight.ts`、`request-closed.ts` 的反应、`toItemView`、`waitingRequestId`，各自先写测试；改写受影响的现有测试；`packages/http` 的类型（`closedReason`、`answerDelivery`、`waitingRequestId`）、`API_VERSION`、契约指纹
- [ ] 文档
- [ ] `pnpm test --changed`、`pnpm typecheck`，按结尾打印的核对项逐项核对；提交带 `Verified:` 尾注。协议和 http 的改动按根 `AGENTS.md` 单独提交，说明原因

### 测试与验证

测试种类按 `kb/docs/testing.md` 选。新写的测试都要先见过它失败一次。

- **规则用 property test（固定 seed）**，放在 `packages/sessions/test/`：随机生成一条会话的事件序列（提问到达、释放成 detached、用户消息、自动 `Continue.`、额度继续、回答、取消、重新提问、停止），断言：
  - 提问只在回答、取消、被取代、Agent 撤回或停止时结束；
  - detached 权限请求在输入送达后作废（和旧规则一致）；
  - 同一时刻同一会话里，在等的 detached 提问不超过一个。不计在内的有两种：回答在途（`answerDelivery` 是 pending 或 unknown）的，这种按规则不会被取代；以及 Codex 的非阻塞提问。
- **`requests-continued.test.ts`**：提问的用例改成「不作废」。这个文件现在**没有权限请求的用例**，要**新增**一组 detached 权限请求随后续输入作废的用例：送达后作废、出现恢复后开始工作的证据时作废、重启后 `continuedAfterRestart`、在途时 `requireNoCompetingInput` 拒绝。这组新用例在改规则之前就应该通过，先确认它守的是现有行为；提问那组改写后，要先在旧代码上看它失败。
- **例子测试**：
  - 取代只作用于 detached 提问、回答在途时不取代、被取代的条目进了 `out.updated`；
  - 取消的几条路径（进程持有、detached、送达未知被拒、进程持有却 `native === null` 被拒），同一 `inputId` 幂等；
  - 原生取消在途时进程退出；`tool_result` 先于 `nativeResult` 到达；取消后工具调用收尾成结束；
  - 释放后发消息、消息还在途时补答，能被接受；
  - `keyOf`：`sessions.cancel_request` 的键是 `inputId`。
- **Server**：
  - 取消接口的检查顺序和错误码；detached 的取消不受 `claude_halted`、worktree 缺失、会话恢复中的影响；
  - `request_closed` 原因是 `user`：
    - 进程不在 → 关注改成 `turn_end`，不推送，搁置标签清掉；
    - 进程在但空闲 → 同上；
    - 进程在且有排着的输入，或正在恢复 → 只清掉 `question`；
    - Issue 已有 `error` 之类的别的关注 → 不覆盖；
  - `superseded` 被非阻塞提问取代时，`question` 关注被清掉；
  - 会话正在恢复（`starting`）时，补答 detached 提问被接受；
  - 回答或取消在途时，普通消息不再返回 `answer_submitting`；
  - 以上「逻辑变动」里列的现有测试改写。
- **prompts**：快照，两种 Agent。
- 真实 Agent 的验证在 P0 和 P3，这一期不跑。
