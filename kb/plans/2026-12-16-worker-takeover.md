---
created: 2026-12-16
tags:
  - coordinator
  - worker
  - router
  - handoff
---

# 用户接管 Worker 与交回

> 状态：7 项都由用户决定（2026-12-16，Q22–Q28），已写进正文。分两个 Task 实施，依赖 T9。

## 用户的决定

| 问题 | 决定 |
|---|---|
| Q22 首次提示何时出现 | **先发出再提示**。第一句作为 `info` 进 Thread、正常发给 Worker，然后才问要不要接管 |
| Q23 提示多久出现一次 | 每个 Worker 只问一次，之后用按钮 |
| Q24 接管期间 Router 能否动这个 Worker | 发话、打断、归档都由程序拒绝 |
| Q25 接管时 Worker 正在做 Router 派的活 | 这一轮的结果仍给 Router |
| Q26 直接交回 | Thread 记一行，不叫醒 Router |
| Q27 没接管时说话，替这个 Worker 问的问题 | 不取消，由 Router 决定。接管后说话仍自动取消 |
| Q28 改掉 2026-12-02 的 D246 的一部分 | 接受：不接管时，用户的话作为 `info` 进 Thread |

**D246 原来的顾虑仍在**：每一轮回复都叫醒 Router，多跑就会多错。不接管时，用户补充一句，Worker 回一句，Router 就运行一次。所以连着谈很多轮时应该接管，提示里写明这一点。

**按 Q22 推出、用户没有单独表态的一条**：第一句已经给了 Router，但 Worker 还没回完用户就点了接管，这一轮回复不给 Router。点接管就是不想让 Router 插进来，给了它反而会立刻运行一次。回复在点接管之前已经结束的，Router 照常收到。

## PRD

### 背景

用户在 Worker 的会话里说话，现在一律当作私下谈：话和回复都不给 Router，直到交回。可是用户有时只想补充一句，并不想把 Worker 接过来，结果 Router 对这件事一无所知。

现在也没有「接管」这个状态，程序靠「最近一句是谁说的」来推断。Router 发一句话、用户在主输入框 `@` 它一下，都会悄悄结束直接谈。

### 目标

- 接管和交回都由用户明确操作，别的事都不会改变它。
- 不接管时，用户的话只是补充，Router 看得到，也继续管理。
- 交回时可以选择要不要总结。

### 两种状态

| | Coordinator 管理（默认） | 你已接管 |
|---|---|---|
| 你在会话里说的话 | 作为 `info` 进 Thread，不单独叫醒 Router | 不给 Router |
| Worker 的回复 | 照常叫醒 Router，并指回你的话 | 只由你的话引起的回合不给 Router。含 Router 派活的回合照常给，并注明你也说过话 |
| Router 对它发话、打断、归档 | 可以 | 被拒绝，等你交回 |
| 在主输入框 `@名字` | 照旧 | 话照样送到，这句和它的回复 Router 看得到，接管不变 |
| Worker 空着时 | 空闲 | 等你 |
| 你不在页面时它回了你 | 通知你 | 通知你 |
| Task | 照旧 | 状态和分派都不变 |

### 首次提示

第一次在某个 Worker 的会话里说话，话照常立刻发出，Coordinator 看得到。发送成功后，输入框上方的状态行换成提示：

```
┌────────────────────────────────────────────────────────┐
│ 要由你接管 notes 吗？                                     │
│ Coordinator 看得到你刚才的话，会继续管理 notes。想自己接着谈   │
│ 就接管：从现在起 Coordinator 看不到你们的对话，也不给它发话，   │
│ 直到你交回。                                              │
│                                    [ 接管 ]  [ 不用接管 ]  │
└────────────────────────────────────────────────────────┘
```

- 提示不挡输入框，不抢焦点，也不会自己消失。
- 点「接管」：从这一刻起对话不给 Coordinator。刚才那句收不回来，Router 仍读得到。
- 点「不用接管」：收起提示，换回状态行，Coordinator 继续管理。
- 不理它、直接说下一句：等于不接管，这句同样给 Coordinator，提示收起。
- 不理它、离开或刷新页面：也等于不接管，提示不再出现。只切到别的 Worker 再回来，提示还在。
- 先用按钮接管过的 Worker，不再提示。没发出去的话不算，不出提示。
- 别的设备在这期间接管了，提示收起，显示「你已接管」。
- 归档的 Worker 照旧先确认重新启用，话发出后，没问过的同样出这个提示。

### 接管和交回按钮

输入框上方固定一行，左边是状态，右边是按钮。桌面和手机一致，会话滚到哪里都看得到：

| 状态 | 左边 | 按钮 |
|---|---|---|
| Coordinator 管理 | Coordinator 看得到你在这里说的话 | **接管** |
| 你已接管 | 你已接管，Coordinator 看不到这段对话 | **交回** |
| 正在写总结 | 已交回，正在给 Coordinator 写总结 | **接管** |

看以前的会话时、Worker 已归档时、Coordinator 已结束时，没有这一行。会话顶部原来的「交回 Router」去掉。

点「接管」立即生效，不再确认。点「交回」后，在同一位置选：

```
│ 把 notes 交回 Coordinator                                  │
│ [ 写总结再交回 ]  它先总结你们谈定的事，Coordinator 接着往下走    │
│ [ 直接交回 ]      不写总结，Coordinator 不知道你们谈过什么      │
│                                                  [ 取消 ] │
```

- 接管后还没说过话的，点「交回」直接交回，不出选择。
- 它正在工作时，「直接交回」下面写「它正在做的这一轮，结果会给 Coordinator」。
- 两种方式都在点下时结束接管。写总结期间再说话，Coordinator 看得到。

### Thread 上的记录

- 「你接管了 notes」「你交回了 notes，没有写总结」「你交回了 notes，请它写总结」各一行，都不叫醒 Router。
- 没有接管时你说的话画成气泡，写明发给 notes，和 `@名字` 的一样。
- 升级前的「你开始和 notes 直接谈」照旧显示。

### 边界情况

| 情况 | 结果 |
|---|---|
| 两台设备同时操作 | 以先到的为准，另一台刷新成最新状态。重复接管或交回不报错 |
| 这台以为已接管，另一台刚交回 | 话不发出，留在输入框，提示「接管状态刚变了，请确认后再发」。不会把私下的话误发给 Router |
| 点接管时 Worker 正在回你的话 | 这一轮回复不给 Router，Router 读得到你的话，也看得到你接管了 |
| 点接管之前它已经回完 | Router 照常收到回复，可能已经运行。它在接管之前发给 Worker 的话，那一轮的结果仍给它 |
| 附件还在上传到设备 | 话给不给 Router，以按下发送时为准 |
| 接管期间会话出错、换了新会话 | 接管不变。出错仍告诉 Router，它可以提醒你，但不能发话。你说一句，Worker 就会回来 |
| 接管期间 Router 想归档它 | 被拒绝。你要先交回，所以不会出现「归档了但仍被接管」 |
| 接管后忘了交回 | 空闲 30 分钟记一条并叫醒 Router。它可以不管，也可以提一个问题请你交回 |
| 直接交回后 Worker 一直空着 | 从交回那一刻起算 10 分钟，再按普通空闲提醒 Router，不会一交回就叫醒 |
| Coordinator 结束后再打开 | 接管保留，空闲从重新打开时算 |
| 后台任务结束后 Worker 自己接着说 | 跟着它上一轮：上一轮给 Router，这一轮也给 |

### 不做的事

- 不让 Router 代你接管或交回，也不自动交回。
- 直接交回后，不补发接管期间的对话。Router 想知道，可以问那个 Worker。
- 不改 `@名字` 的规则。
- 不做待办里的置顶、颜色、Context 显示。其中「交回移到输入框上方」随这次完成。
- 页面别处的「Router」字样不改，只改这次碰到的文案。

### 验收标准

1. 第一次对一个 Worker 说话，话立刻发出并出现在 Thread，然后出提示。同一个 Worker 之后不再提示，换设备也一样。
2. 点「不用接管」、不理提示接着说、刷新页面，三种都一样：Worker 回复后 Router 运行，并能继续给它发话。
3. 在 Worker 回完第一句之前点「接管」：Router 读得到第一句和接管记录，读不到这一轮回复和之后的对话，也没有因此运行。
4. 不说话也能随时接管。按钮在「接管」和「交回」间切换，不会同时出现。
5. 接管期间 Router 的发话、打断、归档都被拒绝，Worker 没有收到任何东西。
6. 直接交回：Worker 没有收到新消息，Router 没有因此运行，之后的回复 Router 看得到。
7. 写总结再交回：Router 收到总结，读不到接管期间的原话。
8. 用两台设备走「边界情况」的前两行，结果一致。
9. 升级时正在直接谈、还没交回的 Worker，升级后显示「你已接管」。

## Tech Design

### 决策

| | 决策 | 理由 |
|---|---|---|
| K1 | 接管存成 Worker 上的字段，不再从 Thread 推断 | 只有明确操作才能改变它。现在的 `directTalkSince` 会被任何一条后来的输入结束 |
| K2 | 一句话是否私密，记录时写进 `expects`：私密是 `null`，不私密是 `info` | 旧记录全是 `null`，含义不变，不用迁移 entry。之后交回也不会改变已经说过的话 |
| K3 | 一个回合是否隐藏，在 Server 记录它时判断 | 见下面「回合的判断」 |
| K4 | 发话时带上页面看到的接管状态，不一致就拒绝 | 防止用户以为私密的话进了 Thread |
| K5 | Router 的三个工具用同一种拒绝 | 用户点接管时 Router 可能正在运行，提示词拦不住这一下。只防误发，不加别的限制：Task、Flag、提问都照常能用 |
| K6 | 两种交回共用一个操作，用 `summary` 区分 | 状态变化相同，差别只在要不要给 Worker 发总结指令 |
| K7 | 提示只在发出第一句的那个页面上显示，「问过没有」存在 Server | 发送前 `takeoverAsked` 是否，发送成功就显示。页面内存里按 Worker 记着，刷新就没了，等于不接管 |

**回合的判断。** 同时满足三条才隐藏，其余照现在的规则给 Router：

1. 记录时 Worker 正被接管。
2. 回合正常结束或被打断。
3. 引起它的输入都是用户在会话里说的，不论说的时候有没有接管。Codex 说不清归属时，看全部候选输入，有一条来自 Router、`@名字` 或总结指令的就不隐藏。没有输入的自动续跑，跟随同一会话的上一个回合。

### 数据变动

`crd_workers` 加两列：

| 列 | 含义 |
|---|---|
| `taken_over_at`，文本，可空 | 接管的时间。空就是 Router 在管理。归档时清空 |
| `takeover_asked`，布尔，默认否 | 已经问过首次提示。第一次在会话里说话或接管时置为是 |

迁移里回填一次：`active` 的 Worker，最近一条输入是会话里说的话，就把那句话的时间写进 `taken_over_at`。2026-12-16 只读查 live，这样的 Worker 有 2 个，其中 1 个在开着的 Coordinator 里。其余 Worker 两列取默认值。

Thread 记录：

- 新增 `system.event`：`taken_over`，带 `worker`，`expects` 是 `info`。
- `handed_back` 加 `summary: false`，只在直接交回时写。旧记录没有它，按有总结处理。
- `user.message` 不再写 `opens`，旧记录照旧读。
- `conversation_idle` 名字不变，只改给 Router 的文字。

### 接口变动

| 接口 | 变动 |
|---|---|
| `POST /api/coordinators/:id/messages` | `via: 'session'` 时必须带 `takenOver: boolean`，即页面当时显示的状态，和 Server 不一致就拒绝。归档的 Worker 一律是 `false` |
| `POST /api/coordinators/:id/workers/:name/take-over` | 新增，返回 `{ rev, entry }` |
| `POST /api/coordinators/:id/workers/:name/hand-back` | 正文必须带 `{ summary: boolean }` |
| `workerStates[]` | `directTalk` 换成 `takeover: { since, talked } \| null`，`talked` 表示接管后说过话。新增 `takeoverAsked` |
| 409 错误 | 新增 `coordinator_takeover_changed`（状态和页面不一致）、`coordinator_worker_taken_over`（已经接管）。`coordinator_nothing_to_hand_back` 改为「现在没有接管」 |

`API_VERSION` 加一。T9 已经用了 118，等它合入 master 后，在它之上取下一个号并重录契约。Server 与 Dispatcher 的协议不变，设备上的程序不用升级。

### Router 看到的文字

**系统提示词**，替换现在「The user can also talk with a Worker directly」那一段：

> The user can also speak to a Worker in its session. While you manage the Worker, those words reach you as info and its replies come to you as usual. Treat them as additions from the user. Do not repeat them to the Worker. The user can also take a Worker over. While a Worker reads as taken over by the user, you cannot message, interrupt or archive it, and what they say to each other is not sent to you. Keep its Tasks as they are and continue independent work. If you receive an idle record for it, leave it waiting, or use ask_user to ask for the hand back if its work blocks something else. When the user hands it back, continue from the Worker’s summary. Without a summary, manage the Worker as before and ask it only if you need to know what was said.

**工具拒绝** `worker_taken_over`，用于 `message_worker`、`interrupt_worker`、`archive_worker`：

> The user has taken over this Worker. Wait for the user to hand it back. If its work blocks something else, ask the user with ask_user.

**其他：**

- Worker 列表和读取里的「the user is talking with it directly」改为「taken over by the user」。
- 三个工具的说明各加半句：用户接管的 Worker 会拒绝。
- `handed_back` 没有总结时写「The user handed notes back without a summary.」。
- 给 Worker 的总结指令改为只总结接管期间 Router 没看到的部分，其余要求不变。

### 风险

| 风险 | 处理 |
|---|---|
| 不接管却连谈多轮，Router 每轮都运行，可能抢着给 Worker 发话 | 提示里写明区别，提示词要求把这些话当补充。实机走查专门看这一条 |
| 隐藏规则改错，私下的话漏给 Router | 沿用 `direct-leak` 测试的全部场景，加上新状态 |
| 交回的瞬间，刚结束的私密回合还没记录，于是给了 Router | 接受。窗口只有几秒，和「正在回的那一轮会给 Router」一致 |
| 用户接管后长期不交回，Task 停住 | 30 分钟的提醒，加上 Router 可以提问 |

### 现状

- `packages/coordinator/src/workers/direct.ts` 的 `directTalkSince` 从最近一条输入推断直接谈，`reads.ts`、`commands.ts` 用它。
- `commands.ts` 的 `sayToWorker` 记话、取消 Question，`handBack` 记 `handed_back` 并送 `WORKER_HANDBACK`。带附件的由 `control/attachments.ts` 的 `flushDirect` 按序补送。
- `workers/events.ts` 的 `onlySaid`、`turnRecord` 决定回合隐藏。`entries.ts` 的 `hiddenFromRouter`、`visibleToRouter` 是所有读取共用的过滤，按 `expects` 判断。
- Router 现在不受程序限制，只有提示词叫它不要发话。它一发话，直接谈就结束。
- `clocks/idle.ts` 记 `worker_idle`（10 分钟）和 `conversation_idle`（30 分钟）。`clocks/quiet.ts` 把 `waiting_user` 算作有人接着。
- 桌面的「交回 Router」在会话顶部、随内容滚动，手机在输入框上方，都在 `WorkersColumn.tsx`。

### 逻辑变动

**`packages/coordinator`**

- `store.ts`、`schema.ts`：两列和读写。归档时清空接管。
- `workers/direct.ts`：改为读字段，并给出 `talked`。
- `entries.ts`：分开两个判断。`saidInSession` 仍表示在会话里说的，用于判断回合是否隐藏，也决定不因用量换会话。新的「私密」判断再加 `expects` 为空，用于给 Router 的链接和 `userTalked`：没接管时说的话要能被链接到。
- `commands.ts`：`say` 核对 `takenOver`，新增 `takeOver`，`handBack` 加 `summary`。只有接管时才取消 Question。直接交回不给 Worker 送输入。
- `workers/events.ts`：按「回合的判断」改。`events.ts` 的回复通知扩大到所有回应会话里说的话的回合。
- `workers/registry.ts`：`messageWorker`、`interruptWorker`、`archiveWorker` 在 Router 调用时拒绝。用户自己的打断不受影响。
- `reads.ts`：接管且空着时是 `waiting_user` / `conversation`，起点取接管、最近一句私密的话、变空闲三者中最晚的。
- `clocks/idle.ts`：普通空闲的起点加上最近一次交回的时间。
- `composer/brief.ts`、`workers/switch.ts`：只有带总结的 `handed_back` 当作给 Worker 的输入。

**Web**

- `lib/coordinator-talk.ts`：状态行、提示和两种交回的文案。`handBackProgress` 忽略直接交回。
- `WorkersColumn.tsx`：去掉顶部的交回，桌面和手机共用输入框上方那一行。
- `WorkerComposer.tsx`、`CoordinatorPage.tsx`：首次提示。提示占用状态行的位置，所以「接管」按钮同一时间只有一个。归档确认不变。
- `lib/coordinator-thread.ts`：新的系统记录，未接管时的话画成气泡。
- `use-mobile-work.ts`、`MobileWork.tsx`：只跟踪带总结的交回。
- 收到 `coordinator_worker_taken_over` 或 `coordinator_nothing_to_hand_back` 时重读，不显示错误。

### 实施步骤

2 个 Task 已建：T12 依赖 T9，T13 依赖 T12。完整的范围、路径和完成标准以 Task 为准。每个 Task 自己验证，并同时更新对应文档。

**1. 状态、接口和 Router 语义（T12）**

- 范围：上面除 Web 界面以外的全部。Web 只做能编译的最小适配，保持对话不给 Router 的现状：没接管时先调接管再发话，交回带 `summary: true`。T13 去掉这个临时做法。
- 归它的路径：`packages/coordinator/`、`packages/prompts/src/coordinator/`、`packages/http/src/coordinators.ts`、`packages/connection` 的版本和历史、`apps/server/`（迁移、`src/http/`、`src/domain/coordinators.ts`、`src/domain/coordinator-views.ts`）、`apps/e2e/src/coordinator-bench.ts`、`apps/e2e/src/coordinator-smoke/`。Web 里只碰 `lib/api/client.ts`、`lib/coordinator-sync.ts`、`lib/coordinator-view.ts`、`pages/CoordinatorPage.tsx` 的发送处、`storybook/fake-server/coordinators.ts`、`storybook/coordinator/`，以及读 `directTalk` 的几处。
- `packages/http` 的改动单独提交。
- 文档：`glossary.md`、`server-api.md`、`agent-messages.md`，`kb/docs/coordinator/` 的 `foundation/` 00、07、08、11、12 和 `prd.md`，`alternatives.md` 第 11 条，`packages/coordinator/AGENTS.md`。
- 验证：
  - 先写测试并见过失败：两种状态下的话和回合、接管前说的话接管后才回完、三个工具的拒绝、两种交回、交回时正在工作、附件排队、Codex 归属不明、自动续跑、空闲起点、状态不一致的拒绝。
  - 扩充 `direct-leak` 和 `hidden.ts` 的检查。给「任意顺序的说话、接管、交回、回合结束，私密的话不漏给 Router」写一个固定种子的 property test。
  - 迁移在 `dev.sqlite` 的拷贝上演练，回填写测试。
  - 在 `pnpm stack` 里用 Sonnet 走 `verification-steps.md` 的 Y2、Y3、Y5，按新规则改写这几步，加两项：不接管连说三句，Router 不抢话；接管时 Router 发话被拒后会等待。

**2. Web 的提示、按钮和两种交回（T13）**

- 范围：PRD 里看得到的全部。
- 归它的路径：`apps/web/src/features/coordinator/` 的 `WorkersColumn.tsx`、`WorkerComposer.tsx`、`MobileWork.tsx`、`use-mobile-work.ts`、`ThreadColumn.tsx`、`coordinator.css`、`mobile.css`，`lib/` 的 `coordinator-talk.ts`、`coordinator-work.ts`、`coordinator-thread.ts`、`coordinator-error.ts`，`pages/CoordinatorPage.tsx`，`CoordinatorPages.stories.tsx`、`CoordinatorMobileFlow.stories.tsx`、`CoordinatorThread.stories.tsx`。
- 文档：`coordinator/ui/03-workers.md`、`ui/README.md`、`web/data.md`、`web/notifications.md`、`storybook.md`。`kb/todo.md` 里「交回移到输入框上方」那一条注明已完成。
- 验证：文案和状态的纯函数测试，相关的 `pnpm test:stories`。在隔离环境里用桌面和手机宽度走验收标准 1–9，其中第 8 条开两个页面。

两个 Task 收尾都跑 `pnpm test --changed` 和 `pnpm typecheck`。发布 live 会结束运行中的会话，另外征得同意。

### 和「新旧界面分离」的先后

这次不碰路由、顶栏、用户菜单和外框。会重叠的只有：

| 文件 | 对方的 Task | 处理 |
|---|---|---|
| `apps/server/src/http/api-contract.ts`、`schemas.ts`，`packages/connection` 的版本和历史 | T9 | T12 等 T9 合入 master 后再开工，基于它取下一个版本号 |
| `apps/web/src/storybook/fake-server/` | T9 只改 Deck 的文件 | 不重叠 |
| `pages/CoordinatorPage.tsx`、Worker 对话区 | T10、T11 都不改 | 归 T12 和 T13 |
| `glossary.md`、`storybook.md`、`notifications.md`、`verification-steps.md` | T10 | 各改各的条目，后合入的一方处理冲突 |

顺序：**T9 → T12 → T13 → T11**。T10 可以和 T12 同时做。每个 Task 用单独的 worktree。T11 放在最后，它的边界测试能一起查到 T13 新加的内容。
