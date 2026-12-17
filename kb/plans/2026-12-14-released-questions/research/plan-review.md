## 审阅摘要（ki-released-plan-review）

结论：**暂不能直接开工**（6 项阻断需先修订 plan；P0 补测无阻断可先跑，P1/P2 开工前需补齐下列缺口）。六项硬约束（设备侧无业务名、原样发送、配置快照、空闲释放、先改示例再改协议、升 `API_VERSION`）检查均通过。

- B1｜阻断｜P2 `web.md`（`timeline.ts`）：`awaitingAnswer` 在发过后续消息后返回 `undefined`，主场景下「待你处理」和输入框提示失效
- B2｜阻断｜P1/P2 `rules-and-cancel.md`、`web.md`：恢复中补答仍被 `requireReachable` 的 `session_starting` 拒绝；`in-flight` 现状描述有误且前端 `answerSubmitting` 仍锁发送
- B3｜阻断｜P1 `rules-and-cancel.md`（`request-closed.ts`）：detached 取消走 `clearAttentionAfterInput` 必然失效、运行中空闲会话取消后丢关注、置 `turn_end` 会给自己发 Web Push
- B4｜阻断｜P1 `rules-and-cancel.md`（`packages/sessions`）：漏写 Proxy/DeviceSync（`keyOf` 会抛异常）、`settleAnsweredToolCall`/`toolResultSeen` 与取消冲突、进程持有且 `native: null` 会死锁 Agent
- B5｜阻断｜P2 `web.md`：用 `submission` 禁用取消会在回答失败后永久锁死；漏改主会话 `QuestionMarker`、`RequestStatePlate` 及 `ClosedCard` 底部旧文案
- B6｜阻断｜P1 `index.md`、`rules-and-cancel.md`：`requests-continued.test.ts` 实际没有权限请求用例；property test 断言与「在途不取代」矛盾；漏列需改写的 Server 旧测试
- S1｜建议｜P1 `rules-and-cancel.md`（Server 取消接口）：非提问错误码与 `answer`/`decide` 不一致；detached 取消不应受 `claude_halted`/worktree/compacting 阻挡；未知题型需保护
- S2｜建议｜P2 `web.md`：Codex 不可取消时 `QuestionForm` 缺会话信息且提示指空；取消 mutation 归属与 `answerRequest` 不一致；手机分页取消入口较深；动态未带 `closedReason`
- S3｜建议｜P1 `rules-and-cancel.md`、`index.md`：两处代码引用不准确；建议记录 detached 提问挂起期间后续普通回合跳过 Reporter 的副作用

---

## 详细发现

### B1（阻断）· P2 `web.md`：`awaitingAnswer()` 在发过后续消息后返回 `undefined`，主场景的「待你处理」和输入框提示会坏掉

**问题**
总 plan 验收标准第 1 条要求：「进程释放后先发一条别的消息，提问卡片仍然可以回答，Issue 仍显示等你回答」。但 Web 的 `awaitingAnswer()` 目前只在时间线末尾紧挨 `session_interrupted` / `session_started`（中间没有任何其他条目）时才向前回溯 detached 请求；一旦用户发过一条普通消息（哪怕还没回复，或已回复完结 `turn_end`），`quiet` 变为 `false`，遇到 `ENDS_TURN` 直接返回 `undefined`。后果有二：
1. 「待你处理」里的 `QuestionTask` 拿不到提问，直接显示「这个提问已经不在等待，会话里有它的结果。」，与 Issue 的 `question` 关注矛盾。
2. `SessionPane` 传给 `Composer` 的 `awaited` 为 `undefined`，`questionWaitHint` 直接返回 `undefined`，输入框上方的提示在发过一条消息后彻底消失。

同时要注意：`SessionPane` 还用 `awaitingAnswer()` 计算当前回合是否 `working` 以及当前工具的 `waitingOn`。若把 `awaitingAnswer()` 简单放宽为返回跨回合的 detached 提问，当 Agent 正在处理用户后续消息时，`SessionPane` 会把运行中的新回合误判为 `working = false`，并把新回合工具标成等待回答。

**证据**
- `apps/web/src/lib/timeline.ts:60-82`：`awaitingAnswer` 与 `detachedBefore`（`!RESTART_MARKS.has(item.kind)` 置 `quiet = false`，遇 `ENDS_TURN` 返回 `undefined`）
- `apps/web/test/timeline.test.ts:201-211`：显式断言「恢复之后用户说了别的、claude 已经在做别的事：`awaitingAnswer` 返回 `undefined`」
- `apps/web/src/features/workbench/PendingAction.tsx:529-530`：`const request = awaitingAnswer(timeline.data); if (!request) return <p ...>这个提问已经不在等待…</p>`
- `apps/web/src/features/workbench/SessionPane.tsx:132-135, 150, 373`：复用同一个 `awaitingAnswer` 驱动 `working`、`Composer.awaitingAnswer`、`Composer.awaited`、`waitingOn`
- `apps/web/src/lib/question-wait.ts:40`：`if (awaiting?.request.kind !== 'question') return undefined;`

**建议改法**
在 `apps/web/src/lib/timeline.ts` 拆清两个概念：
1. **当前回合被原生提问阻塞的请求**（非 detached、在当前未结束回合内）：供 `SessionPane` 的 `working`、`indicationOf(..., awaitingAnswer)`、`waitingOn` 使用。
2. **仍在等待的阻塞提问**（倒序找最新一条 `state === 'pending'` 且 `blocksForAnswer` 的请求，不因中间经过 `user_message`/`turn_end` 中断）：供 `PendingAction` 的 `QuestionTask` 和 `Composer` 的 `questionWaitHint` 使用。

同步改写 `apps/web/test/timeline.test.ts:201-211`。（另外，如果发了很多后续消息导致 detached 提问滚出最新一页 50 条，`useTimeline` 末页仍会找不到它；可在 `web.md`「风险与待定」记明这一分页边界或由 Server 侧 `Issue`/`Session` 补定位。）

---

### B2（阻断）· P1/P2 `rules-and-cancel.md`、`web.md`：恢复中补答仍被 `session_starting` 拦住；`in-flight.ts` 现状写错且漏改前端 `answerSubmitting` 锁

**问题**
1. **恢复中补答被 `409 session_starting` 拒绝**：`index.md:77` 验收标准要求「刚给已释放的会话发了消息、会话还在恢复时，去卡片上补答不会被拒绝」。但 `answerQuestion` 调用 `this.requireReachable(sessionId)`，该方法在 `session.status === 'starting'` 时直接抛 `409 session_starting`（`'会话正在恢复，请稍后再试'`）。plan 只处理了 `requireNoCompetingInput` 和 `answer_submitting`，漏掉了这道门禁。
2. **`in-flight.ts` 现状与测试描述有误**：`rules-and-cancel.md:147, 194` 写「`requireNoAnswerIn` 只在在途的是 plan 批注或权限决定时挡普通输入」「plan 批注在途时照旧返回 `answer_submitting`」。但现代码中 `revisePlan` 持有的是 `{ kind: 'version', versionId }`，**从未**进入 `requireNoAnswerIn`（`in-flight.test.ts:36` 专门断言「启动和 plan 的决定不算回答」）；之前是 `revisePlan` 在 `:289` 调用 `requireNoAnswerIn` 被提问回答挡住。按 plan 写测试会与现有测试矛盾，或无意中新增「plan 批注挡普通消息」的限制。另外新增的 `cancelQuestion` 共用 `answer` 键时，也不应触发 `answer_submitting`。
3. **Web 侧仍用 `answerSubmitting` 锁死输入框**：即使 P1 去掉了 Server 对提问的 `answer_submitting`，前端 `QuestionForm.tsx:112` 仍使用 `mutationKeys.sessionAnswer(sessionId)`，`use-desk-actions.ts:70-71, 173` 和 `Composer.tsx:123-129` 据此在提问回答提交中禁用发送按钮并提示「正在提交回答或批注，请稍后再发送消息」。`web.md` 未提到修改这里。

**证据**
- `apps/server/src/domain/issue-sessions/commands.ts:219, 495-504`：`answerQuestion` → `requireReachable` → `if (session.status === 'starting') throw new AppError(409, 'session_starting', ...)`
- `apps/server/src/domain/issue-sessions/commands.ts:279-290`：`revisePlan` 用 `{ kind: 'version', versionId }`，并在 `reply.native === null` 时调用 `requireNoAnswerIn(sessionId)`
- `apps/server/src/domain/issue-sessions/in-flight.ts:19-42`、`apps/server/test/in-flight.test.ts:36-46`
- `apps/web/src/features/timeline/QuestionForm.tsx:112`、`apps/web/src/features/session/use-desk-actions.ts:70-71, 173`、`apps/web/src/features/workbench/Composer.tsx:123-129`

**建议改法**
1. 在 `commands.ts` 为 `answerQuestion` 放行「提问为 `detached` 且 `session.status === 'starting'`」的情况（设备上 `requests.ts:217` 看到 `status !== 'running' || detached` 会走 `asMessage` 入队，等 `session.started` 后按序送达；同时核对 `commands.ts:536` `resuming = !isAlive(session)` 为 `false` 时的等待行为，确保返回条目或 pending 符合契约）。
2. 更正 `rules-and-cancel.md:147, 194`：`InFlightKey` 把权限决定（或需挡输入的请求）与提问回答/取消分开，`requireNoAnswerIn` 只挡权限决定在途；不再写「plan 批注在途时照旧返回 `answer_submitting`」。
3. 在 `web.md` 移除 `QuestionForm` 对 `mutationKeys.sessionAnswer` 的绑定（或仅保留给 `PermissionCard` / `PlanReview`），使补答提交中前端也能发普通消息。

---

### B3（阻断）· P1 `rules-and-cancel.md`：`request-closed.ts` 对搁置标签、运行中空闲会话关注及推送通知的处理存在多处缺陷

**问题**
`rules-and-cancel.md:148-151` 计划在 `request-closed.ts` 中：对 `reason === 'user'` 走 `clearAttentionAfterInput`，在「会话进程不在（没有 running）且无别的等待」时 `raiseAttention(…, 'turn_end', …)`，并让 `superseded` 不动关注。逐条对照现代码有四处问题：
1. **`clearAttentionAfterInput` 对 detached 提问永远返回 `[]`**：`attention.ts:95-99` 会检查 `id > boundary.itemId` 之后是否存在 `turn_end` / `session_ended` / `session_interrupted`。detached 提问之后必然有 `session_interrupted`（甚至还有后续 `turn_end`），用提问条目 ID 调它必定被拦掉，结果**清不掉搁置标签 `shelvedReason`**（兜底的 `clearAttention(..., { by: 'agent' })` 不清 `shelvedReason`）。此前 detached 回答能清搁置，靠的是 `input_delivered` 用新 `user_message` 的条目 ID 触发，而 detached 取消没有消息条目。
2. **进程在运行但已空闲时取消 detached 提问，关注会丢成 `null`**：在 g1 场景（释放 → 发无关消息 → Agent 答完回合结束），由于旧 detached 提问仍在，`attentionReason` 一直保持 `question`，`settled.ts:36` 因 `attentionReason !== null` 直接跳过不置 `turn_end`。之后进程虽是 `running`，但已完全空闲（`!turnActive`、`backgroundTasks === 0`）；此时用户点「取消」该 detached 提问，因为只记账不通知 Agent，以后不会再有 `turn_end` 事件。若只对「没有 running」置 `turn_end`，这里关注会被清成 `null`，Issue 直接从「轮到你」和 Deck 等待列表消失。反过来，若进程正在恢复（`status === 'starting'` 或 `r.inputWaiting()`），按「没有 running」又会误置 `turn_end`。
3. **取消后置 `turn_end` 会立刻给自己发一条 Web Push 通知**：`push.ts:498` 只排除了 `interrupted`、`reopened`、`merge_ready`，未排除 `turn_end`。用户刚在页面点「取消」，Server 调 `raiseAttention(..., 'turn_end', ...)` 发 `issue.updated`，`PushService.consider` 就会给用户推一条「回合结束，Agent 停下来了」。且若未先清 `question`（priority 3），直接 `raiseAttention('turn_end')` 会因 `previous !== null` 沿用旧提问的 `attentionSince` 和 `attentionActivityId`。
4. **`superseded` 不应跳过 `waitingOf(r)` 检查**：若新提问是 Codex 非阻塞题（`isBlocking: false`），取代旧 detached 阻塞题后 `waitingOf(r)` 已变 `null`，跳过检查会让 `question` 关注残留。

**证据**
- `apps/server/src/domain/issue-sessions/attention.ts:44-63, 75-101`
- `apps/server/src/domain/issue-sessions/reactions/request-closed.ts:25-34`
- `apps/server/src/domain/issue-sessions/reactions/settled.ts:36`
- `apps/server/src/domain/push.ts:494-521`、`apps/server/src/domain/issue-sessions/removal-scope.ts:212-213`

**建议改法**
在 `request-closed.ts`：
1. `event.reason === 'user'` 时直接调用 `clearAttention(r.tx, r.session.issueId, { by: 'user', actions: ['answer'] }, r.timestamp)`（不经 `clearAttentionAfterInput`），这样无论是否 detached 都能清 `question` 关注和 `shelvedReason`，且不会误清无关的 `error`/`usage_limit`。
2. 清完之后，若 `waitingOf(r) === null`，判断是否需要置 `turn_end`：当本次是记账取消（无原生交付，即 `event.input === null` 或条目为 `detached`）且会话未在恢复或工作（`!facts.turnActive && facts.backgroundTasks === 0 && facts.status !== 'starting' && !r.inputWaiting()`）时，调用 `raiseAttention(r.tx, r.session.issueId, 'turn_end', {}, r.timestamp)`，并紧接 `markAttentionPushed(r.tx, r.session.issueId, runOf(r.tx, r.session.issueId).attentionSince)` 阻止自推通知（同时避免覆盖已有非空关注如 `error`/`usage_limit`/`resume_needed`）。
3. `superseded` 不做特殊跳过，直接沿用现有的 `if (waitingOf(r) === reason) return; clearAttention(..., { by: 'agent' })`。

---

### B4（阻断）· P1 `rules-and-cancel.md`：会话包取消漏掉 Proxy/DeviceSync 链路、`tool_call` 收尾与 `toolResultSeen` 冲突、以及 `native: null` 死锁风险

**问题**
1. **Proxy 与 DeviceSync 改动漏列，`keyOf` 会直接抛错**：`rules-and-cancel.md:134` 只笼统写「在处理 `sessions.answer` 的地方旁边加 `sessions.cancel_request`」。实际上 `sessions.answer` 贯穿 `SessionsRequestsApi`（`sessions.ts`）、`CommandKind`（`remote/schema.ts`）、`SessionsProxy`（`remote/proxy.ts` 的命令入队、`CANCELLED_BY_STOP`、`refuse`、`confirm`，且 `cancel_request` 不应进 `CARRY_WAIT`）、`DeviceCommandName` 与 `device/sync.ts`。尤其是 `device/sync.ts:616-628` 的 `keyOf` 默认读 `payload.commandId`——而 `sessions.cancel_request` 的键是 `inputId`，漏改 `keyOf` 会在写 `as_applied.key` 时直接抛 SQLite `NOT NULL` 异常。
2. **`settleAnsweredToolCall` 与 `toolResultSeen` 存在状态冲突**：
   - `requests.ts:342` 的 `settleAnsweredToolCall` 硬编码 `request.data.state !== 'answered'`。原生取消走 `behavior: 'deny'` 后，Claude 返回 `is_error: true` 的 `tool_result`，按现状工具调用会停在红色 `error` 而不会收尾成 `done`。
   - `rules-and-cancel.md:133` 允许取消的 lane 状态「另开一张表，实现者选」，但 `toolResultSeen`（`requests.ts:428`）只检查 `laneOf(ctx, row.id).answers.has(data.requestId)`。若另开表，只要 `tool_result` 先于 `nativeResult` 到达，正在取消的提问会被误标为 `state: 'answered'`！
   - `pumpAnswers`（`:502-506`）与 `nativeResult`（`:575-578, 592-596`）中，现有路径在 `gone`/detached 时调 `instead()`（取消没有 `message`，`instead:543` 会把 `answerDelivery` 改成 `failed` 而非记账取消），在 `NO_ANSWER` 且工具已结束时调 `answeredWith()`（会误标 `answered`）。
3. **进程持有但 `native === null` 会静默死锁 Agent**：`rules-and-cancel.md:131-132` 把分支写成「`row.status === 'running' && !detached && native !== null` 走原生交付；其他情况直接改成 `cancelled`/`user`」。如果进程仍持有该提问但收到 `native === null`（例如 Codex 不支持原生取消时因竞态或调用错误下发），直接标 `cancelled` 却不回复进程会导致 Agent 永久卡在工具调用上；同时 `asking()` 归零而 `turnActive` 为真，连空闲释放都会被 `holds()` 永久拦住。
4. **字段泄露与变更通知遗漏**：`apps/server/src/domain/views.ts:395-402` 的 `toItemView` 只剥离 `answerInputId` 和 `answerError`，未提及剥离新增的 `cancelInputId`；`ingest.ts:167-172` 中 `requestArrived` 只返回 `boolean`，取代旧 detached 提问时需将更新的 item ID 加入 `out.updated`。

**证据**
- `packages/sessions/src/device/sync.ts:65-75, 534-599, 616-628`
- `packages/sessions/src/remote/proxy.ts:215-218, 684-723, 880-894, 1188`、`packages/sessions/src/remote/schema.ts:101-112`、`packages/sessions/src/sessions.ts:130-143`
- `packages/sessions/src/requests.ts:336-347, 412-437, 476-609`、`packages/sessions/src/ingest.ts:167-172`
- `apps/server/src/domain/views.ts:395-402`

**建议改法**
1. 在 `rules-and-cancel.md` 显式列出 `sessions.ts`、`remote/schema.ts`、`remote/proxy.ts`（`cancelRequest`、`CANCELLED_BY_STOP`、不进 `CARRY_WAIT`、`refuse`/`confirm`）和 `device/sync.ts`（`DeviceCommandName`、`runCommand`、`keyOf`）。
2. 固定复用 `lane.answers`（加 `cancel: boolean`），不要另开表；`settleAnsweredToolCall` 放行 `state === 'cancelled' && closedReason === 'user'`；`pumpAnswers`/`nativeResult` 针对 `intent.cancel` 在 `gone`/detached/`NO_ANSWER`（且 call 非 running）时统一走记账取消（清 `answerDelivery`/`cancelInputId`/`answerError`，保留原有 `submission` 供草稿复制），并按 `requests.ts:585, 608` 清 `backgroundStop`、调 `refreshBusy`。
3. 在 `cancelRequest` 明确拦截「`row.status === 'running' && !detached && native === null`」（不修改状态或抛明确错误，绝不静默标 `cancelled`）。
4. 在 `views.ts` 的 `toItemView` 剥离 `cancelInputId`；让 `requestArrived` 回传被取代的 item ID 给 `ingest.ts` 的 `out.updated`。

---

### B5（阻断）· P2 `web.md`：用 `submission` 禁用取消会在回答失败后永久锁死；漏改主会话 `QuestionMarker`、`RequestStatePlate` 及 `ClosedCard` 底部旧文案

**问题**
1. **按 `item.submission` 置灰「取消」与 Server 语义冲突**：按 `server-api.md:2149` 与 `requests.ts:360-365, 597-604`，提交回答**失败**（`answerDelivery: 'failed'`）时 `submission` 会保留在条目上，此时 Server 允许重答也允许取消；反之，若原生取消超时（`answerDelivery: 'unknown'`）而之前未答过，`submission` 是 `undefined`。按 `web.md:87` 用 `item.submission` 推出禁用原因，**用户只要回答失败过一次，卡片上的「取消」按钮就永久不可点**；而取消送达未知时按钮反而不置灰。实际上 `views.ts:395-402` 的 `toItemView` 已经把 `answerDelivery` 发给了 Web（`commands.ts:601` 也主动填了 `answerDelivery: 'pending'`），只是 `packages/http/src/sessions.ts` 的 `RequestItem` 尚未声明该字段。
2. **遗漏桌面主会话的 `QuestionMarker`（`RequestMarker.tsx`）和错误的牌子文件位置**：Workbench 桌面端主会话时间线展示提问用的是 `QuestionMarker`（`RequestMarker.tsx:83-133`），不是 `QuestionCard`。它自有一套 `REQUEST_STATE`（`:77` 硬编码 `cancelled: '已作废'`）和底部文案（`:128` 硬编码 `'这个提问已作废，没有回答。'`）。`web.md` 完全未提及此文件，会导致主会话取消后时间线仍显示「已作废」。此外，`web.md:80` 把牌子位置误写成 `lib/plan-review.ts` 的 `REQUEST_PLATE`（那是 plan 卡片用的，`pending: '等你审阅'`）；`QuestionCard` 实际使用的是 `QuestionParts.tsx:26` → `RequestEntry.tsx:51-65` 的 `RequestStatePlate` / `STATE_PLATE`（当前只收 `state: string`）。
3. **`QuestionCard.tsx:247-256` 底部文案与顶部新文案冲突**：`ClosedCard` 除了 `:214` 的 `continued` 说明外，底部 `:249-250` 对所有 `item.state === 'cancelled'` 固定输出 `'这个提问已作废，没有回答。'`。若只替换 `:214`，已取消卡片会出现顶部「你取消了这个提问。」、底部「这个提问已作废，没有回答。」的矛盾。

**证据**
- `kb/docs/server-api.md:2149`、`packages/sessions/src/requests.ts:360-365, 597-604`、`apps/server/src/domain/views.ts:395-402`、`apps/server/src/domain/issue-sessions/commands.ts:601`、`packages/http/src/sessions.ts:415-449`
- `apps/web/src/features/workbench/RequestMarker.tsx:74-78, 83-133`
- `apps/web/src/features/timeline/RequestEntry.tsx:51-65`、`apps/web/src/features/timeline/QuestionParts.tsx:11-29`
- `apps/web/src/features/timeline/QuestionCard.tsx:214-216, 247-256`

**建议改法**
1. 本次本就要升 `API_VERSION`（111→112），在 P1 的 `packages/http/src/sessions.ts` `RequestItem` 正式声明 `answerDelivery?: 'pending' | 'failed' | 'unknown'`（P2 仅在 `answerDelivery === 'pending' || answerDelivery === 'unknown'` 时禁用「取消」及显示「还没确认送到」提示；`failed` 时允许重答和取消）。
2. `web.md` 补上 `RequestMarker.tsx`（`QuestionMarker` 改为消费 `cardView` 的 `plate` 与 `note`）、`RequestEntry.tsx`/`QuestionParts.tsx`（`RequestStatePlate` 与 `CardHead` 支持传入 `plate` 或 `closedReason`），并统一处理 `QuestionCard.tsx:214` 与 `:247-256`，修正 `:80` 的文件路径引用。

---

### B6（阻断）· P1 `index.md`、`rules-and-cancel.md`：测试存在缺口与错误假设（权限用例缺失、property test 断言与规则矛盾）

**问题**
1. **`requests-continued.test.ts` 里并没有权限请求用例**：`index.md:179` 写「`requests-continued.test.ts` 里权限的用例保持原样通过」，`rules-and-cancel.md:185` 写「提问的用例改成『不作废』，权限请求的用例原样保留」。但实际检查 `packages/sessions/test/requests-continued.test.ts`（1–136 行），里面全都是提问（`ask()`）和一条 plan（`ExitPlanMode`），**一条权限请求用例都没有**（旧的对照测试 `requests-continued-parity.test.ts` 也已不存在）。若照 plan 执行，`packages/sessions` 将完全没有权限请求作废的单元测试保护。
2. **property test 不变量与 `:126` 规则自相矛盾**：`rules-and-cancel.md:184` 断言「同一时刻同一会话里，在等的 detached 提问不超过一个（Codex 非阻塞的不算）」，但 `:126` 明确规定「回答在途（`answerDelivery` 是 pending 或 unknown）的不取代，保持原样」。当 Q1 为 detached 且 `answerDelivery: 'unknown'` 时，若新提问 Q2 到达后又被释放成 detached，同一会话就会同时存在两个 pending detached 提问，该断言会误报失败。
3. **漏列需要同步更新的 Server 既有测试**：除 `requests-continued.test.ts` 外，多个 Server 测试文件强断言了旧的 `continued` 与 `answer_submitting` 行为，plan 未提及。

**证据**
- `packages/sessions/test/requests-continued.test.ts:1-136`
- `kb/plans/2026-12-14-released-questions/index.md:124, 179`、`rules-and-cancel.md:126, 184-185`
- `apps/server/test/stale-question.test.ts`、`answer-request.test.ts:492`、`invariants-answer-expiry.test.ts:132`、`invariants-compact-end.test.ts:230`、`issue-session-commands.test.ts:215`、`old-sessions.test.ts:324`

**建议改法**
1. 在 `packages/sessions/test/requests-continued.test.ts` 明确**新增** detached 权限请求随后续输入作废的完整用例（送达作废、恢复工作证据作废、重启后 `continuedAfterRestart`、在途 `requireNoCompetingInput` 拒绝），并先让新测试失败再实现。
2. 将 property test 的第 3 条不变量修正为「除 `answerDelivery` 为 `pending`/`unknown` 和 Codex 非阻塞题外，同一会话等待中的 detached 提问不超过一个」。
3. 列出受影响的 Server 既有测试文件，明确哪些改写为新规则（提问不再 `continued`、不再 `answer_submitting`）、哪些保留（权限请求、`request_delivery_unresolved`）。

---

### S1（建议）· P1 `rules-and-cancel.md`：Server 取消接口的前置检查区分与错误码一致性

**问题**
1. **错误码不一致**：`index.md:114` 与 `rules-and-cancel.md:82` 把「不是提问」归到 `409 request_not_pending`，而同级接口 `answer`、`decide` 在 `apps/server/src/domain/issue-sessions/requests.ts:34, 45` 都返回 `400 invalid_request`。此外，若提问格式不认识（`body.questions === undefined`，仅有 `previewQuestions`），直接把 `body.questions` 传给 `composeReply({ kind: 'question_cancelled', ... })` 会抛异常。
2. **detached 取消不应被进程/环境门禁误伤**：detached 取消只做记账，不启动进程也不发给 Agent。若照搬 `answerQuestion` 的 `requireReachable` + `worktrees.requireUsable` + `requireNotCompacting`，会导致 Claude 保护暂停（`claude_halted`）、worktree 目录缺失、`agentSessionId` 为空、会话正在恢复或正在压缩时无法取消 detached 提问（前端 `QuestionForm.tsx:90` 的 `blocked` 同理）。
3. **等待落定需用 `cancelInputId`**：`commands.ts:588` 的 `settled()` 用 `data.answerInputId !== inputId` 匹配原生失败；取消若改用 `cancelInputId`，等待逻辑需对应匹配，且 `answerDelivery === 'failed'` 时的默认错误提示应区分取消与回答。

**证据**
- `apps/server/src/domain/issue-sessions/requests.ts:32-50`、`apps/server/src/domain/issue-sessions/commands.ts:215-229, 495-504, 588-592`
- `apps/server/src/agents/claude/adapter.ts:19`、`kb/docs/server-api.md:2975`

**建议改法**
- 「不是提问」沿用 `400 invalid_request`；进程持有且 `body.questions` 缺失时给出空列表或明确拒绝（与 `answerQuestion` 一致）。
- 取消入口只统一查 `requireOpen`、`requireWritable`、设备在线、`requirePendingQuestion` 和 `answerDelivery`；`assertClaudeAllowed`、`worktrees.requireUsable` 仅在进程持有（需向进程交付原生拒绝）时检查（或仅查 `assertClaudeAllowed`）。
- 明确 `settled()` 对 `cancelInputId` 的匹配和原生取消失败文案。

---

### S2（建议）· P2 `web.md`：Codex 不可取消时的前端数据来源与提示文案、取消接入方式与手机端入口

**问题**
1. **Codex 不可取消时的按钮隐藏与提示一致性**：若 P0 E3 定为 Codex 进程持有不能取消，`web.md:25` 要求不显示按钮，但 `QuestionCard` / `QuestionForm` 当前只收 `item: RequestItem`，拿不到 `session.agent` 与 `isAlive(session)`（`entries.tsx:88`、`RequestMarker.tsx:36, 67` 均未传 `session`）。同时 `web.md:33` 进程持有时的提示固定写「回答提问或点『取消』之后，Agent 才会读到这里发的消息」，若按钮不存在会误导用户。
2. **接线方式与现代码不一致**：`web.md:86-87` 写给 `QuestionForm` 加 `onCancel` 由 `QuestionCard` 和 `PendingAction` 接 `cancelQuestion`，但现状是 `QuestionForm` 自己在内部跑 `api.answerRequest` 的 `useMutation`（`QuestionForm.tsx:111-128`）。
3. **手机多题分页的「取消」入口**：`QuestionForm.tsx:200-339`（`Tabs`）中 `<Send />` 只出现在最后的「提交」tab，用户看到第 1 题就想取消时，需要翻到最后一页才能点到按钮。
4. **Issue 动态里的 `question` 条目**：`apps/server/src/domain/issue-views/activities.ts:68-75` 的 `subject` 目前只输出 `state` 未带 `closedReason`，动态卡片里无法区分「已取消」和「已作废」。

**证据**
- `apps/web/src/features/timeline/QuestionForm.tsx:74-129, 200-339`、`apps/web/src/features/timeline/entries.tsx:88`、`apps/web/src/features/workbench/RequestMarker.tsx:36, 67`
- `apps/server/src/domain/issue-views/activities.ts:68-75`

**建议改法**
- 若 Codex 进程持有不可取消：通过 context/prop 把 `session`（或由 `RequestItem` 给能力标记）传给 `QuestionForm`，并让 `questionWaitHint` 对不可取消的 Codex 进程持有提问沿用原句「回答提问之后，Agent 才会读到这里发的消息」。
- 取消 mutation 像 `answerRequest` 一样直接放在 `QuestionForm` 内部（含 `request_not_pending` 时拉取单条更新缓存），避免在 `QuestionCard` 和 `PendingAction` 重复写两遍。
- 手机多题 `Tabs` 评估在非提交页下方或卡片头部提供次要「取消」入口；动态的 `closedReason` 明确列为可选或「不做」。

---

### S3（建议）· P1 `rules-and-cancel.md`、`index.md`：两处代码引用微瑕，以及 detached 提问挂起期间后续普通回合跳过 Reporter 的副作用

**问题**
1. **代码引用微瑕**：`rules-and-cancel.md:115` 写拼原生回答在 `apps/server/src/agents/codex/requests.ts`，实际在 `apps/server/src/agents/codex/adapter.ts:9-17`（`codex/requests.ts` 只有 `readRequest` 和 `declined`）；`rules-and-cancel.md:118` 写 `domain/waiting.ts`（`stillWaits`），实际导出函数是 `waitingForSessions`，`stillWaits` 是内部调用 `plans.ts` 的 `plansStillWaiting` 得到的局部变量。
2. **挂起期间跳过 Reporter 的副作用**：当 detached 提问未答期间用户发普通消息并跑完回合，因 `issue.attentionReason` 仍保持 `'question'`，`settled.ts:36`（`if (turn?.outcome !== 'completed' || issueNow(r).attentionReason !== null) return;`）会直接跳过 `afterIdleTurn`——即该回合不会触发 Reporter。若用户在那条消息里顺手让 Agent 改了代码，直到提问关闭后的下一次完成回合才会整理回报。

**证据**
- `apps/server/src/agents/codex/adapter.ts:9-17`、`apps/server/src/agents/codex/requests.ts:1-16`
- `apps/server/src/domain/waiting.ts:27, 46`、`apps/server/src/domain/issue-sessions/plans.ts:83`
- `apps/server/src/domain/issue-sessions/reactions/settled.ts:36-39`

**建议改法**
修正上述两处文件/函数名；在 `index.md`「风险与待定」补记「detached 提问挂起期间发普通消息完成的回合会因已有 `question` 关注而跳过 Reporter」这一有意取舍，便于后续验证与排查。

---

## 复核摘要（ki-released-plan-review）

结论：**可以开工**（B1–B6、S1–S3 全部已解决；修订带入 3 处小偏差，开工前或实现时顺手改即可，不阻断开工）。
- 已解决（阻断 B1–B3）：B1（拆 `pendingQuestion` + `waitingRequestId`）、B2（放行 `starting` 补答、修正 `in-flight`、Web 去 `sessionAnswer` 锁）、B3（直调 `clearAttention`、空闲也置 `turn_end` + `markAttentionPushed`、`superseded` 走 `waitingOf`）
- 已解决（阻断 B4–B6）：B4（补全 Proxy/Sync/`keyOf`、固定 `lane.answers`、`settleAnsweredToolCall`/`toolResultSeen`、拦 `native: null`、剥 `cancelInputId`、`out.updated`）、B5（契约声明 `answerDelivery`、补 `QuestionMarker`/`RequestStatePlate`/底部文案）、B6（补权限用例、修正 property test 不变量、列全 Server 旧测试）
- 已解决（建议 S1–S3）：S1（400/前置检查拆分/`cancelInputId`）、S2（传会话信息与回退提示、mutation 收进 `QuestionForm`、分页每页可取消、动态列为不做）、S3（修正引用、记明跳过 Reporter 取舍）
- 新问题 N1｜建议｜`rules-and-cancel.md:145`：`cancelRequest` 用 `heldByProcess`（含 `blocking`）会把 Codex 非阻塞活题漏进记账分支，应改为 `row.status === 'running' && !item.data.detached && item.data.request.native`（同 `requests.ts:217`）
- 新问题 N2｜建议｜`rules-and-cancel.md:65`：`Session.waitingRequestId?: string` 会与 `apps/server/src/domain/views.ts:61` 的 `Required<Session>` 冲突，应改为 `waitingRequestId: string | null`
- 新问题 N3｜建议｜`rules-and-cancel.md:148, 175`：`:148` 记账取消也传了 `inputId` 给 `close`，`request-closed.ts` 勿按 `event.input` 判是否原生交付，应统一看 `item.detached === true || !isAlive(facts)`（或 `:148` 传 `null`）
