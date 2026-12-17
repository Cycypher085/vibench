---
created: 2026-12-14
tags:
  - questions
  - web
---

# P2 Web：取消按钮、取消和取代后的卡片、输入框上方的提示

总 plan：[index.md](index.md)。依赖 P1：[rules-and-cancel.md](rules-and-cancel.md)（取消接口、`closedReason` 的新取值、`API_VERSION` 112）。

## PRD

### 背景

P1 之后，提问不再因为后续输入作废，并且可以取消。Web 要加上取消的入口，正确显示新的两种结束方式，并把 KI-175 刚加的那几句「会作废」的提示改掉。

### 功能与交互

1. **「取消」按钮**放在提问卡片里，和「提交」在同一排，是次要按钮。有两个位置：
   - 时间线上的提问卡片（较早的会话，以及搁置了的提问）；
   - 「待你处理」里主会话的提问表单。

   点了直接生效，不弹确认。提交中按钮不可点；失败时在按钮下方写出错误原文。手机上多题的表单是分页的，「取消」要放在每一页都看得到的位置，不能只放在最后的「提交」页。
2. **不能取消时**：回答或取消已经发出、还没确认送到，按钮置灰，旁边写「回答还没确认送到，暂时不能取消」。明确失败的回答不算，这时可以重答，也可以取消。只读的会话不显示表单，也就没有按钮。如果 P1 定为 Codex 进程持有的提问不能取消，按钮不显示。
3. **回答提交期间，输入框照常可以发消息**：现在提交回答时输入框会被锁住，提示「正在提交回答或批注，请稍后再发送消息」。提问不再作废，这道锁对提问的回答没有必要了，只留给 plan 批注和权限决定。
4. **提问跨过后续消息仍然算在等**：发过别的消息以后，「待你处理」照样列出这个提问和它的表单，输入框上方的提示也照样显示。提问已经滚出时间线最后一页时，单独去取。
5. **取消后的卡片**：牌子「已取消」，卡片里写「你取消了这个提问。」。填过一半的草稿仍显示在「未发送的草稿」里，可以复制，沿用现有那一段。
6. **被 Agent 重新问取代的卡片**：牌子「已作废」，卡片里写「Agent 重新问了这个问题，请回答新的提问。」。草稿那一段同样保留。
7. **以前被作废的卡片**（`continued`）：保持现在的说法「会话已继续，这个旧提问已失效，不能再提交回答。」。
8. **输入框上方的提示**（`questionWaitHint`），各句仍然互斥，前提条件不变：

   | 情况 | 文字 |
   |---|---|
   | 进程还在，Agent 卡在提问上 | 回答提问或点「取消」之后，Agent 才会读到这里发的消息。（这个提问不能取消时，比如 Codex 进程持有，沿用原句「回答提问之后，Agent 才会读到这里发的消息。」） |
   | 进程已释放，或提问是 detached；主会话（有关注） | 发消息不会让这个提问作废，之后仍可以回答或取消。回答在「待你处理」里。 |
   | 同上；较早的会话，或主会话的提问已搁置 | 发消息不会让这个提问作废，之后仍可以回答或取消。回答用上面的提问卡片。 |
   | 回答已提交、还没确认送到（`answerDelivery` 是 pending 或 unknown） | 这个提问已经提交过回答，请先核对它有没有送到 Agent。 |

   进程已释放、提问还在等时，不再区分「会恢复会话」和「不会恢复会话」两种说法，因为提问不会作废了，这个区别不再重要。

### 不做的事

- 不改「待你处理」和会话栏的布局，只加一个按钮。
- Issue 动态里的提问条目不区分「已取消」和「已作废」，这次不改。
- 不给权限请求和 plan 加「取消」。
- 不在提示里加「想补充的话写在整体想法里」。

### 验收标准

- [ ] 时间线卡片（含桌面主会话那一行）和「待你处理」的表单里都有「取消」；点了以后卡片变成「已取消」和对应的说明，牌子、卡片顶部和底部的说法一致。
- [ ] 回答还没确认送到时，「取消」置灰，并写明原因；回答明确失败后可以取消。
- [ ] 被取代的卡片显示「已作废」和「Agent 重新问了…」；旧的 `continued` 卡片说法不变。
- [ ] 释放后发过一条别的消息，「待你处理」仍有这个提问的表单，输入框上方仍有提示；提问在时间线第一页之外时也一样。
- [ ] 回答提交期间输入框能发消息。
- [ ] 输入框上方的提示按上表显示，没有一句再说「会作废」。
- [ ] 窄屏（手机宽度）下按钮和文字不溢出；分页的多题表单每一页都能点到「取消」。

## Tech Design

### 方案

只改 Web，接口沿用 P1。

- **找提问**（审阅 B1）：`lib/timeline.ts` 的 `awaitingAnswer` 现在只认「当前回合里的」和「中间只隔着中断与恢复的 detached」提问。这次把两个概念拆开：
  - **当前回合被原生提问挡住**：给 `SessionPane` 判断 `working`、`waitingOn` 用，保持现在的语义。不这样分开的话，Agent 处理后续消息时，会被误判成「没在工作」。
  - **仍在等的阻塞提问**：倒着找最新一条 `state === 'pending'` 且阻塞的提问，中间隔着 `user_message`、`turn_end` 也不停。给「待你处理」的 `QuestionTask` 和 `questionWaitHint` 用。时间线里没有，而 `Session.waitingRequestId` 有值时，用 `GET /api/sessions/:sessionId/requests/:requestId` 单独取。
- **牌子和说明**：从请求状态加结束原因推出：`cancelled` 加 `user` 显示「已取消」，其余的 `cancelled` 照旧显示「已作废」。说明文字按 `closedReason` 选，由 `cardView` 一处给出。`QuestionCard`、`QuestionMarker` 和底部那句都从这里取，不再各自写死。
- **能不能取消**：看 `answerDelivery`（P1 已经写进契约），不看 `submission`。
- 提示用决策表测试守住（采纳 KI-175 提示审阅的 S2：用一张显式的表列出每类情况的期望，不照抄实现的判断顺序）。

### 数据变动

无。

### 接口变动

- API client（`apps/web/src/lib/api/client.ts`，在回答旁边）：`cancelRequest(sessionId, requestId): Promise<RequestItem>`。
- `lib/timeline.ts`：保留 `awaitingAnswer`（当前回合），新增 `pendingQuestion(timeline)`（仍在等的阻塞提问）。名字实现时可以改。
- 卡片的显示（`lib/question.ts` 的 `cardView`）：`closed` 视图带上 `plate` 和 `note`（按 `closedReason` 选），`QuestionCard`、`QuestionMarker` 不再自己判断 `continued` 和 `cancelled`。
- `QuestionForm` 能不能显示「取消」，要知道会话的 Agent 和进程在不在：Codex 进程持有的提问不能取消时，需要这两个信息。由调用方经 prop 传进去。
- Storybook 的 FakeServer 加上取消接口，类型引用 `packages/http`，不另声明。

### 风险与待定

- 牌子「已取消」与 Issue 的「已取消」同名。这是用户定的（「取消就叫取消」），卡片的上下文能区分。glossary 在 P1 里已经写明。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- 提示：`apps/web/src/lib/question-wait.ts`（`questionWaitHint`、四个常量），说明在 `kb/docs/web/workbench.md`「提问还开着时发的消息」，测试 `apps/web/test/question-wait.test.ts`。
- 找提问：`apps/web/src/lib/timeline.ts:60` 的 `awaitingAnswer` 和 `detachedBefore`。测试 `apps/web/test/timeline.test.ts:201-211` 断言了「恢复之后用户说了别的事，就返回 undefined」，要按新规则改写。用它的地方有：`features/workbench/PendingAction.tsx:529`（`QuestionTask`）和 `features/workbench/SessionPane.tsx:132-135, 150, 373`（`working`、`Composer` 的 `awaitingAnswer`/`awaited`、`waitingOn`）。
- 卡片：`apps/web/src/features/timeline/QuestionCard.tsx`：`continued` 的那句在 :214，「未发送的草稿」在 :218，底部还有一句写死的「这个提问已作废，没有回答。」（:247-256）。表单 `features/timeline/QuestionForm.tsx` 自己在里面跑 `api.answerRequest` 的 mutation（:111-128），mutation 键是 `mutationKeys.sessionAnswer`（:112）。`use-desk-actions.ts:70-71, 173` 和 `Composer.tsx:123-129` 看这个键来锁输入框。手机上的多题分页在 :200-339，「提交」只在最后一页。「待你处理」的表单在 `features/workbench/PendingAction.tsx:555`。
- 桌面主会话时间线上的提问那一行：`features/workbench/RequestMarker.tsx` 的 `QuestionMarker`（:83-133），它自己的 `REQUEST_STATE`（:74-78）写死了「已作废」，底部那句也写死了（:128）。
- 牌子：`features/timeline/RequestEntry.tsx:51-65` 的 `RequestStatePlate`/`STATE_PLATE`（只收 `state`），由 `QuestionParts.tsx:26` 的 `CardHead` 调用。`lib/plan-review.ts` 的 `REQUEST_PLATE` 是 plan 卡片用的，这次不动。权限请求的说法在 `lib/permission.ts:41`，不动。
- 显示：`apps/web/src/lib/question.ts` 的 `cardView`。

### 逻辑变动

- `question.ts`：`cardView` 的 `closed` 视图加 `plate` 和 `note`，按 `closedReason` 选：`user`→「已取消」/「你取消了这个提问。」，`superseded`→「已作废」/「Agent 重新问了这个问题，请回答新的提问。」，`continued`→ 原句，其余 → 无说明。
- `timeline.ts`：新增「仍在等的阻塞提问」的找法（见「方案」），改写 `timeline.test.ts` 那条断言。`PendingAction` 的 `QuestionTask` 和 `SessionPane` 交给 `Composer` 的 `awaited` 改用新的找法；`SessionPane` 的 `working`、`waitingOn` 仍用 `awaitingAnswer`。时间线里找不到、`waitingRequestId` 有值时，用单条请求的读取接口去取。
- `QuestionForm.tsx`：
  - 取消的 mutation 放在表单里面，和回答一样。`request_not_pending` 时取单条请求更新缓存，不在 `QuestionCard`、`PendingAction` 各写一遍；
  - 按钮放在提交按钮旁边，次要样式，文字「取消」。如果和表单里别处的「取消」撞名（例如关掉自填输入），把那一处改名，这一个不改。手机分页时每一页都要能点到；
  - 不能取消的原因由 `item.answerDelivery` 是 pending 或 unknown 推出；
  - 回答的 mutation 不再用 `mutationKeys.sessionAnswer`，换一个输入框锁不看的键。plan 批注和权限决定照旧用原来的键。
- `QuestionCard.tsx`：顶部和底部那句都改成用 `cardView` 的 `note`，删掉写死的「已作废，没有回答」。
- `RequestMarker.tsx`：`QuestionMarker` 改用 `cardView` 给的 `plate` 和 `note`。
- `RequestEntry.tsx`/`QuestionParts.tsx`：`RequestStatePlate`、`CardHead` 能接收 `plate`（或 `closedReason`），显示「已取消」。
- `question-wait.ts`：按 PRD 的表改常量和分支。「已提交未落定」改看 `answerDelivery`。主会话和较早的会话的区分沿用现有的 `main && issue.run.attention?.reason === 'question'`。提问不能取消时（Codex 进程持有），第一句用原句。
- 故事：提问卡片加「已取消」「被取代」两种状态，「待你处理」加带「取消」的表单；释放状态的故事更新提示。
- `kb/docs/web/workbench.md`：「提问」那段和「提问还开着时发的消息」照新规则改写，去掉作废的说法。

### 实施步骤

- [ ] `question-wait.test.ts` 改成显式的决策表（先改测试，看它失败），再改 `question-wait.ts`
- [ ] `timeline.test.ts` 先改，再改 `timeline.ts`，接到 `PendingAction`、`SessionPane`
- [ ] `question.test.ts` 加 `cardView` 的三种 `closedReason`，再改 `cardView`
- [ ] client、FakeServer、`QuestionForm`（取消、mutation 键）、`QuestionCard`、`QuestionMarker`、`RequestStatePlate`
- [ ] 故事；`pnpm test:stories`
- [ ] `workbench.md`、glossary 里的牌子
- [ ] `pnpm test --changed`、`pnpm typecheck`；提交带 `Verified:` 尾注

### 测试与验证

| 验收标准 | 测试 |
|---|---|
| 两处都有「取消」，点后变「已取消」，各处说法一致 | 故事（FakeServer 走一遍取消，覆盖 `QuestionCard`、`QuestionMarker`、「待你处理」）、`question.test.ts` |
| 未确认送到时置灰；失败后可取消 | 组件测试或故事 |
| 发过别的消息后仍找得到提问 | `timeline.test.ts`（含跨过 `user_message`、`turn_end`，以及 `awaitingAnswer` 在 Agent 处理后续消息时仍是 undefined），「待你处理」的故事 |
| 回答提交期间能发消息 | `use-desk-actions` 或 `Composer` 的测试 |
| 取代、`continued` 的说法 | `question.test.ts` |
| 四句提示 | `question-wait.test.ts` 决策表 |
| 窄屏不溢出 | 桌面 Chrome 窄屏看故事；手机只在 P3 看基本可用 |
