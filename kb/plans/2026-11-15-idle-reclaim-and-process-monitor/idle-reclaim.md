---
created: 2026-11-15
tags:
  - server
  - web
  - session
  - idle-reclaim
---

# 一期：在等你的会话空闲超过时限，自动释放进程

总 plan 见 [index.md](index.md)。

## PRD

### 背景

会话在等你的时候进程一直留着。plan 看完准备过几天执行、提问放着没答、回合结束后没再发消息，这些会话的进程都要等到 Issue 结束或 Dispatcher 重启才释放，每个占 150–350 MB。

进程不在时会话该怎么工作，已经有现成的做法：Dispatcher 重启时在等你的会话进入暂停连接，执行 plan 另起执行会话，发回批注、回答提问、发消息都先恢复会话再送达。这一期让空闲够久的会话也进入暂停连接。

### 目标

在等你的会话空闲超过时限后不再占进程；你回来操作时不需要多做任何事。

### 功能与交互

**哪些会话会被释放**：进程在、Agent 不在工作、并且这个状态持续超过时限的会话：

- 在等你回答提问；
- 在等你审阅 plan；
- 回合已经结束，没有后台任务在跑，在等你发消息。

主会话和被恢复的旧会话都算，Claude 和 Codex 都算。

**哪些不释放**：

- 正在工作的：回合进行中，或者有后台任务在跑；
- 在等额度重置的；
- 有消息不确定送没送到的；
- Reporter 和 side 会话：它们自己很快结束。

**时限**：默认 1 小时，从会话进入空闲的那一刻算起，可以在 Server 的配置里改，也可以关掉。会话又开始工作（你发了消息、回答了提问、Agent 自己开始了新回合）就重新算。Server 重启不重新算。

**释放之后你看到的**：和现在 Dispatcher 重启造成的暂停连接一样，只有说明文字不同。

- **动态**：一条系统的事「会话 1 · 规划 暂停连接了」，说明是「空闲超过 1 小时，进程已释放；你回复时自动恢复」。
- **会话详情**：时间线上一行「会话暂停连接：空闲超过 1 小时，进程已释放。你回复时会自动恢复。」回合卡的结束状态写「暂停连接」。
- **操作区**：状态行照常写在等什么（在等你回答、在等你审阅、等你回复），原来写「进程运行中」的地方写「暂停连接」，输入框可以直接发消息，没有「恢复会话」按钮。
- **待关注**：不进待关注，不置位关注，不发推送。Issue 原来在等你的（提问、plan）照旧在等你。

说明里的时长写实际配置的时限。

**你回来操作时**：和现在的暂停连接完全一样。

- 执行 plan：直接另起执行会话。
- 发回批注、回答提问：先恢复会话，再把内容作为一条消息发过去。
- 发消息：先恢复会话，消息原样发送。
- 恢复要几秒，这期间显示「启动中」。恢复失败（设备离线、Agent 未登录等）照现在的方式显示原因。

**边界情况**：

- 设备离线时不释放（发不了停止命令），设备回来后再检查。
- Claude 保护暂停（halt）时进程已经被保护结束，不需要释放。
- Issue 已经结束、不在运行的会话不在此列，它们的进程本来就会在结束时停掉。
- 释放时进程没有按时退出：会话保持原样，下一轮再试，不显示成暂停连接。
- 释放不影响主分支的持有：Issue 持有的目录照旧持有，直到 Issue 结束、验收通过或你释放。

### 不做的事

- 不按会话或项目单独设时限，全 Server 一个值。
- 不在页面上加设置时限的入口，这次只有配置项。
- 不在释放前提醒或倒计时。
- 不改 Dispatcher 重启造成的暂停连接的文字和行为。

### 验收标准

1. 会话在等 plan 审阅，过了时限：进程退出，会话显示暂停连接，动态和时间线上的说明写的是空闲超时，Issue 仍在等你审阅，没有新的待关注。
2. 这条会话上执行 plan：执行会话正常启动。
3. 另一条因空闲被释放的规划会话上发回批注：会话恢复，Agent 收到批注，改出新的一版。
4. 在等提问时被释放，之后回答：会话恢复，Agent 收到回答并继续，记得之前的对话。
5. 回合结束后空闲被释放，直接在输入框发消息：会话恢复，Agent 收到并回复。
6. 回合进行中、有后台任务在跑、在等额度的会话，过了时限进程都还在。
7. 把时限配成关掉：没有会话因空闲被释放。
8. Codex 会话空闲被释放后发消息：会话恢复并继续。

## Tech Design

### 现状

**停进程**（`apps/server/src/domain/sessions/service.ts`）

- Server 只在 `stopProcess` 里发 `session.stop`，外面包着 `stopToTakeOver`（接替、结束 Issue 等用）。命令在 Dispatcher 发出 `session.ended` 之后才回复，所以命令成功时结束事件已经入库。
- Dispatcher 收到 stop：进程退出时先发 `session.request_cancelled {reason:'stopped'}`，再发 `session.ended {reason:'stopped'}`（`apps/dispatcher/src/session-manager.ts`）。`stopped` 是协议里封闭枚举的一个值（`packages/protocol/src/events.ts` 的 `sessionEndReasonSchema`）。
- Server 收到 `stopped`（`domain/sessions/ingest.ts`）：`STATUS_AFTER_END.stopped` 是 `ended`，`autoResume` 是 null，只调 `detachPendingPlans`，不调 `detachPendingRequests`；提问被 `request_cancelled` 取消（`agents/claude/view.ts`、`agents/codex/view.ts` 只把 `shutdown` / `halted` 转成 detached）；时间线写 `session_ended`。结果是「已结束」，不是暂停连接。

**暂停连接**（`kb/plans/2026-10-22-pause-waiting-sessions.md`，`kb/docs/server-api.md`「Dispatcher 重启之后」）

- 会话是 `status = interrupted` 且 `autoResume = 'idle'`，视图报 `paused: true`（`domain/views.ts`）。只在 `session.ended` 的 `shutdown` / `lost`（`ingest.ts`）和 hello 对账（`recovery.ts` 的 `markInterrupted`）时产生：请求保持 `pending` 并标 `detached`，时间线写 `session_interrupted{reason:'paused'}`，活动带 `{paused: true}`。
- 「不在工作」的判断是 `autoResumeMode`（`domain/queries.ts`）：回合进行中或有后台任务、并且没有阻塞的等待中请求，是 `continue`，否则是 `idle`；Issue 不是 `running` / `pending_acceptance` / `pending_merge` 时是 null。注意有待回答的提问时 `turnActive` 仍是 true，所以判断空闲不能用 `!turnActive`。
- 进程不在时的操作都已经能用：执行 plan 另起会话；回答、发回批注走 `deliverAsMessage`，带着内容恢复；Web 发消息在 `paused` 时调恢复接口（`apps/web/src/features/session/use-desk-actions.ts`）。主分支持有、Reporter、后续接力都把 `interrupted` + `idle` 当空闲处理（`main-branch.ts`、`reporter.ts`、`reports.ts`、`service.ts` 的 `idleForFollowUp`），不用改。
- `apps/server/src/cli/acceptance-remove.ts` 的 `pausedAfterExit` 只认 `endReason` 是 `shutdown` / `lost` 的暂停会话。

**空闲了多久**：没有持久化的字段。`ingest` 里的 `idleSince` 只在内存里，交给 `scheduleIdleCheck`（10 秒后结算回合），Server 重启就没了。`sessions.updatedAt` 会被很多写操作刷新。`sessions.backgroundWaitSince` 只管回合结束后的后台任务。

**周期检查的写法**：`checkBackgroundTasks` 和 `startBackgroundTicks`（`service.ts`）加 `domain/sessions/background-watch.ts`。先在事务里算出要做的事，按设备排进 `recovery.enqueue`（和自动恢复共用每台设备的串行队列），执行前用 `claimTimeout` 在事务里再查一遍，包在 `withIssueCommand` 里；定时器 `.unref()`，`tickMs: 0` 关掉，在 `runtime.ts` 启动、`close()` 里清。测试是 `apps/server/test/background-watch.test.ts`：`tickMs: 0`，用 `clock.freeze` / `advance` 推时间。

**配置**：`apps/server/src/config.ts` 的 `VIBENCH_BACKGROUND_TIMEOUT_MINUTES: integer(20)`，`integer()` 只收正整数。安装版的配置在 `apps/cli/src/admin/config.ts`（`KEYS`、`serverEnv`、`LIVE_TO_CONFIG`），现在有 `server.auto_resume`，没有后台任务时限。`pnpm stack` 的 `--background-timeout` 在 `apps/e2e/src/stack.ts`。

**Web 的文字**：提到「Dispatcher 重启时」的只有两处，`src/features/timeline/entries.tsx` 的中断行和 `src/lib/activities.ts` 的活动说明。其余（「暂停连接」、输入框提示 `PAUSED_MESSAGE_PLACEHOLDER`）不说原因，照用。

### 方案

Server 每分钟检查一次：进程在、Agent 不在工作、空闲起点早于时限的会话，先在会话上记一个「正在释放」的标记，再发现成的 `session.stop`。`ingest` 收到这条会话的 `stopped` 时看到标记，就按暂停连接处理，不按结束处理。Dispatcher 和协议都不改。

关键决策：

- **不改协议，在 Server 上记意图**。Dispatcher 不需要知道这次停止是为了什么（它不含业务逻辑），新增结束原因还要加协议版本、两端一起升级。被否决。
- **标记落库**（新列 `release`）。Dispatcher 的事件是落盘重发的：Server 在 stop 途中重启，`session.ended` 会在重连后重发，只放内存的标记这时已经丢了，会话会被当成手动停止。先例是 `backgroundStop`。
- **空闲起点落库**（新列 `idleSince`），不从事件时间倒推。会话在等提问或 plan 时进程仍会不时产生事件（`kb/docs/claude-code-behavior.md` E12：约每 10 分钟一条），用最后一条事件的时间会让起点一直被推后，等 plan 的会话永远到不了时限，而这正是要解决的场景。
- **一个 `release` 方法两处用**：空闲检查调它（`cause: 'idle'`），二期设备页的【释放】也调它（`cause: 'manual'`）。两种的文字不同，这一期一次把类型加全，二期只加接口。
- **时限用 0 关掉**。`VIBENCH_IDLE_TIMEOUT_MINUTES`，默认 60，0 是关。被否决：另加一个布尔开关——两个配置项表达一件事。
- **哪些 Issue 状态下回收，跟 `autoResumeMode` 走**：Issue 是 `running` / `pending_acceptance` / `pending_merge` 才回收。Issue 出错、排队时进程也可能留着，但那时会话的显示和恢复走的是出错、排队的路，这次不动，见「风险与待定」。

### 数据变动

**数据库**（`sessions` 表加两列，一个迁移，按 `apps/server/AGENTS.md`「迁移」做）

| 列 | 说明 |
|---|---|
| `idleSince` | 可空的时间。会话从什么时候起进程在、Agent 不在工作。进程不在、在工作时是 null。旧行是 null，由第一次检查补成当时的时间 |
| `release` | 可空的 JSON `{ at, cause: 'idle' \| 'manual', minutes? }`。Server 为了释放进程发了 stop、结束事件还没处理完。`minutes` 是空闲超时当时的时限 |

顺手把 `schema.ts` 里放错位置的 `autoResume` 注释移回它上面，并写上 `idle` 现在也来自释放。

**HTTP**（`packages/http`，单独提交；`API_VERSION` 45 → 46，更新 `api-contract.ts`，`pnpm api:contract --record --base HEAD`）

- `SessionInterruptedItem`（`src/sessions.ts`）加 `pausedBy?: 'idle' | 'manual'` 和 `idleMinutes?: number`。只在 `reason: 'paused'` 时出现；没有就是 Dispatcher 重启造成的。
- `ActivityDataByKind['session_interrupted']`（`src/activities.ts`）同样加这两个字段。
- `Session.paused` 的注释补上释放。
- Server 内部的条目类型（`domain/session-view.ts`）跟着加。

**配置**

- Server：`VIBENCH_IDLE_TIMEOUT_MINUTES`，非负整数，默认 60，0 关掉；解析成 `idleTimeoutMs`。写进 `apps/server/.env.example`。
- 安装版：`apps/cli/src/admin/config.ts` 加 `server.idle_timeout_minutes`，照 `server.auto_resume` 的三处（`KEYS`、`serverEnv`、`LIVE_TO_CONFIG`）。live 是安装版，没有这一项就改不了时限。
- `pnpm stack`：`apps/e2e/src/stack.ts` 加 `--idle-timeout <分钟>`，照 `--background-timeout`。

### 逻辑变动

**Server**

- `domain/sessions/ingest.ts`：
  - **维护 `idleSince`**：应用完一个事件后，如果这个事件改了 `turnActive`、`backgroundTasks` 或等待中的请求，就对账一次：会话 `running` 且 `autoResumeMode(...) === 'idle'` 而 `idleSince` 是空的，写成这个事件的时间；不是 `idle` 就清空。会话离开 `running` 时清空。
  - **会话带着 `release` 时**：`request_cancelled {reason:'stopped'}` 按 detached 处理（和 `shutdown` 一样，请求保持 `pending`）；`session.ended {reason:'stopped'}` 按暂停连接处理——`status = interrupted`、`autoResume = 'idle'`、调 `detachPendingRequests`、条目写 `session_interrupted{reason:'paused', pausedBy, idleMinutes}`、活动带 `{paused: true, pausedBy, idleMinutes}`，最后清掉 `release` 和 `idleSince`。视图层（`agents/claude/view.ts`、`agents/codex/view.ts`）现在按结束原因生成条目，要让它们拿得到这个标记，或者在 `ingest` 里像现在补 `reason: 'paused'` 那样改写这次生成的条目。
  - `endReason` 照旧存 `stopped`。
- `domain/sessions/recovery.ts`：`markInterrupted` 能带上 `pausedBy` / `idleMinutes`（stop 返回 `session_not_found` 时用，见下）。hello 对账发现会话还活着、把它改回 `running` 时，同时清 `release`。
- 新增 `domain/sessions/idle-watch.ts`，结构照 `background-watch.ts`：
  - `idleActions(tx, now, timeoutMs)`：挑出该释放的会话。条件全部满足才算：
    - `role` 是 coding，`status` 是 `running`，有 `agentSessionId`（否则恢复不了）；
    - `autoResumeMode` 是 `idle`；
    - `idleSince` 早于 `now - timeoutMs`（`idleSince` 是空的，补成 `now`，这一轮不释放）；
    - 没有 `interruptPending`、`usageLimit`、`release`；`backgroundTasks` 是 0；`reportStatus` 不是 `reporting`；
    - 没有 `delivery` 是 `pending` 或 `unknown` 的消息（恢复会被 `request_delivery_unresolved` 拒绝）；
    - 没有等待中的权限请求（它变成 detached 后不算在等你，提示会消失）；
    - Claude 会话：这台设备的 Claude 保护是 clear（否则之后恢复会被拦下）；
    - 设备在线。
  - `claimRelease(tx, sessionId, cause, ...)`：事务里再查一遍上面的条件，写 `release`。手动释放（`cause: 'manual'`）不看时限，其余条件相同。
  - `withdrawRelease(tx, sessionId)`：清掉标记。
- `domain/sessions/service.ts`：
  - `release(sessionId, cause)`：`withIssueCommand` 里 `claimRelease`，再 `stopProcess`。
    - 成功：结束事件已经入库，会话已是暂停连接。
    - `session_not_found`（进程其实已经没了）：用 `markInterrupted(..., 'idle')` 带上 `pausedBy`，清标记。
    - 其他失败（超时、离线）：`withdrawRelease`，会话保持原样，下一轮再试。只记日志，不置关注。
    - 条件不满足时抛 409 `session_not_idle`（二期的接口用）。
  - `checkIdleSessions()` / `startIdleTicks()`：照 `checkBackgroundTasks` / `startBackgroundTicks`，每 60 秒一次，按设备排进 `recovery.enqueue`，逐条调 `release(id, 'idle')`；`idleTimeoutMs` 是 0 时不启动。在 `runtime.ts` 启动，`close()` 里清。
  - **和别的操作撞上**：
    - `stopToTakeOver`、`finishSessionStop`、`stopSession` 开始时清掉 `release`：接替和结束要的是「已结束」，它们赢。
    - 用户的输入（发消息、回答、发回批注、打断）遇到 `release` 在途时，先等它落定（每 100 毫秒看一次，最多 15 秒，写法同回答 `detached` 请求时等 `starting`），再按会话的新状态处理：回答和批注自然走 `deliverAsMessage`；发消息这时会话已经不活着，沿用发消息接口对不活着的会话的现有返回，Web 刷新后是暂停连接，再发就走恢复。
- `cli/acceptance-remove.ts`：`pausedAfterExit` 也接受 `endReason === 'stopped'` 的暂停会话（`interrupted` + `autoResume = 'idle'` 加 `stopped` 只可能来自释放）。
- `config.ts`、`runtime.ts`：新配置项。

**Web**

- `src/features/timeline/entries.tsx`：`reason: 'paused'` 的中断行按 `pausedBy` 写：
  - 没有：原文不变；
  - `idle`：「会话暂停连接：空闲超过 {时长}，进程已释放。你回复时会自动恢复。」
  - `manual`：「会话暂停连接：你释放了进程。你回复时会自动恢复。」
- `src/lib/activities.ts`：活动的说明同样分三种（「空闲超过 {时长}，进程已释放；你回复时自动恢复」「你释放了进程；你回复时自动恢复」）。
- 时长从 `idleMinutes` 来：整小时写「N 小时」，否则写「N 分钟」。
- 假 Server 的场景（`src/storybook/`）：暂停连接的场景加一个 `pausedBy: 'idle'` 的变体，时间线和活动的现有故事能看到新文字就行，不加断言。

**文档**

- `kb/docs/server-api.md`：会话状态表 `interrupted` 一行；`Session.paused`；中断条目和活动的新字段；新写一节「空闲释放」放在「回合结束后的后台任务」后面（范围、时限、不释放的情况、和别的操作撞上时谁赢）；「Dispatcher 重启之后」里「不在工作的暂停连接」一条指过去；配置项。该节里「只恢复 Issue 仍是 `running`」和代码（`autoResumeMode` 还认 `pending_acceptance`、`pending_merge`）不一致，顺手改对。
- `kb/docs/glossary.md`：「暂停连接」的来源加上空闲释放和手动释放。
- `kb/docs/web/workbench.md`：暂停连接的文字。
- `kb/docs/e2e-scenarios.md`、`kb/docs/acceptance-steps.md`：新场景和新走查步骤。
- `kb/docs/claude-code-behavior.md`：F1、F2 的「依赖」列加空闲释放；E12 注明空闲起点不能用事件时间。
- `kb/docs/deployment.md`：安装版的新配置项。

### 实施步骤

- [x] `packages/http`：两个类型加字段，单独提交。
- [x] Server：迁移（两列）。
- [x] Server：先写 `apps/server/test/idle-watch.test.ts`（用例见下），再实现 `idleSince` 的维护、`idle-watch.ts`、`release`、`ingest` 对标记的处理、周期检查、配置。`test/support/queue.ts` 的 `stopsSessions` 现在只发 `ended`，补上先发 `request_cancelled {reason:'stopped'}`，和真实的 Dispatcher 一致。
- [x] Server：`acceptance-remove` 和它的测试；`API_VERSION`、`api-contract.ts`、接口指纹。
- [x] `apps/cli`：安装版配置项和测试。
- [x] Web：两处文字和测试（`test/activities.test.ts`、`test/turns.test.ts` 旁边现有的文字测试），假 Server 的场景。
- [x] e2e：`stack.ts` 的 `--idle-timeout`；`test/m1.e2e.test.ts` 加一个场景（编号接着 `kb/docs/e2e-scenarios.md` 现有的往下排）：等 plan 审阅 → 过时限 → `paused`、进程没了 → 发回批注恢复。
- [x] 文档。
- [ ] 根目录 `pnpm test --changed`、`pnpm typecheck`。
- [x] 按「测试与验证」在 `pnpm stack --idle-timeout 1` 里走查。（2026-11-15 验收会话做完，验收 1–6、8 通过，7 用单元测试；走查发现会话列表把暂停连接写成「已停止」，`fea30119` 已修）

### 实现时和上面的出入

- `idleSince` 不看 Issue 的状态，只看会话 `running` 且 Agent 不在工作（`agentAtWork`）；能不能释放仍看 `autoResumeMode`。理由：起点是进程的事实，二期的进程清单也要用，出错、排队的 Issue 的会话一样有起点。
- 你的输入和 Server 代发的消息送到时（`send`、请求状态的任何变化）直接清空 `idleSince`，由下一次检查或事件重新记，不在那一刻对账。理由：送达的那一刻 Agent 还没开始工作，对账会把起点留在旧值上。
- 回合进行中（`turnActive`）只在有你看得见的等待（`waitingForUser`）时才释放；有后台任务时一律不释放，即使同时有等你的提问或 plan。理由：停掉进程会连后台任务一起停。
- `session.stop` 回 `dispatcher_disconnected`、或者 Server 正在停下时，标记留着，由 Dispatcher 重连后重发的 `ended stopped` 或 hello 落定；只有超时等其他失败才撤掉。理由：断线时 stop 可能已经到了 Dispatcher，撤掉标记后重发的 `ended stopped` 会被当成手动停止，会话就结束了。
- Issue 有命令在提交或正在结束时这一轮不释放；撤掉标记放在 `stopProcess` 开头（接替、执行、重试、停止会话都经过它）和 `finishSessionStop`，不在 `stopToTakeOver`、`stopSession` 各写一次。理由：一处覆盖全部要结束进程的路径。
- `session_not_found` 时直接转成暂停连接，`endReason` 不变（不补造 `stopped`），所以 `acceptance-remove` 的 `pausedAfterExit` 认不出这一种；它只在 Dispatcher 恰好已经没有这个进程时出现。
- Web 的两处文字放在 `lib/labels.ts`（`pausedLine`、`pausedGist`），测试在 `test/labels.test.ts`、`test/activities.test.ts`。没有现成的故事用暂停连接的场景，所以 Issue 页加了一个只看样子、不加断言的故事 `DesktopPlanIdleReleased`。
- e2e 的场景是 S24：共用的 Server 换成 1 分钟的时限重启一次，做完换回默认，不执行 plan（执行同 S16）。

### 测试与验证

**单元测试**（`apps/server/test/idle-watch.test.ts`，假时钟，先写）

| 验收标准 | 用例 |
|---|---|
| 1 | 等 plan 审阅过了时限：发出 `session.stop`；会话 `interrupted`、`paused`；plan 请求仍 `pending` 且 `detached`；条目和活动带 `pausedBy: 'idle'`、`idleMinutes`；没有新的关注 |
| 2、3 | 释放后执行 plan 正常；发回批注带着批注恢复 |
| 4 | 等提问被释放：提问仍 `pending`、`detached`（没有被 `request_cancelled` 取消）；回答后带着回答恢复 |
| 5 | 回合结束空闲被释放；带消息恢复 |
| 6 | 回合进行中、有后台任务、在等额度、Reporter 整理中、有送达未知的消息、有等待中的权限请求、设备离线、Claude 保护暂停：都不释放 |
| 7 | 时限是 0：不启动检查 |
| 8 | Codex 会话同 1 和 5 |
| 起点 | 等 plan 期间不断有不改变状态的事件进来，`idleSince` 不变，照样到时限；用户回答后 `idleSince` 清空，再次空闲重新算；Server 重启后 `idleSince` 还在；旧行是空的，第一次检查补成当时、不释放 |
| 失败 | stop 超时：标记撤掉、会话原样、下一轮再试；`session_not_found`：会话直接成暂停连接 |
| 重发 | 记了标记、stop 途中 Server 重启，重连后重发的 `ended stopped` 仍按暂停连接处理 |
| 撞上 | 释放途中执行 plan（接替）：会话是已结束，不是暂停连接；释放途中回答提问：等落定后带着回答恢复 |
| 手动 | `release(id, 'manual')`：空闲的成功、`pausedBy: 'manual'`；工作中的抛 `session_not_idle` |

**真实走查**（`pnpm stack --idle-timeout 1`，步骤见 `kb/docs/acceptance-steps.md`）

- 第 15 步走到 plan 待审阅，等 1 分钟多：用 `ps` 确认 claude 进程没了，页面是暂停连接、文字是空闲超时；然后发回批注（验收 1、3），另一个 Issue 上直接执行（验收 2）。
- 第 14 步走到提问，等过时限后回答（验收 4）。
- 第 6、7 步：回合结束后等过时限再追加消息（验收 5）。
- 第 5 步：回合进行中超过 1 分钟，进程还在（验收 6）。
- 「双 Agent 选择走查」里用 Codex 做一遍回合结束后释放、再发消息（验收 8）。

### 风险与待定

- **恢复后的 plan 审阅能不能接上**：Dispatcher 重启后的暂停连接已经走通（S16 守着），释放走的是同一条恢复路径，区别只在结束原因是 `stopped`。走查第 15 步时重点看发回批注后 Agent 是否仍在 plan mode。
- **1 小时是否合适**：理由是提示词缓存最长保留 1 小时，过了之后留着进程也省不了 token。这是按 Claude 的缓存规则推的，没有实测；上线后看恢复时的 token 用量再调。
- **Issue 出错、排队时留着的进程**这次不回收（`autoResumeMode` 给 null）。二期的进程清单能看到它们；量多的话再单独处理。
- **`idleSince` 的对账开销**：只在会改变工作状态的事件之后做。实现时确认回合进行中的大量流式事件不会触发它。
- **后台任务超时停掉之后**会话进入空闲，`backgroundStop` 还在：释放和之后的恢复不应清掉它（它由用户的输入清）。写一个用例守着。
