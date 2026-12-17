---
created: 2026-10-22
tags:
  - server
  - web
  - dispatcher-restart
  - session
---

# Dispatcher 重启时在等你的会话不再自动恢复，进入「暂停连接」，你回复时再恢复

## PRD

### 背景

Dispatcher 每次重启（升级、改代码后重启、Mac 重启、崩溃）都会结束所有 Agent 进程。Server 现在会在 Dispatcher 回来后把这些会话全部自动恢复，Agent 当时没在工作的会话也不例外：恢复出来的进程只是继续等你。

2026-10-21 开发多设备功能时，dev 的 Dispatcher 两小时内重启了 6 次。一个从前一天起就在等 plan 审阅的会话因此：

- 被拉起 6 个空闲的 claude 进程，每个都白占内存；
- 动态里多了 12 条「中断了」「自动恢复了」，会话里多了 6 张只有这两行的纸。

dev 也是用户日常在用的环境，以后每次开发 Dispatcher 都会这样。显示上已经把这些记录折叠了（`私有归档·2026-10-22-restart-noise-fold.md`），这次从源头上去掉这些记录和白起的进程。

### 目标

Dispatcher 重启时，Agent 不在工作的会话进入「暂停连接」：不占进程，之后再重启多少次都没有新的记录。你回复它时自动恢复，用起来和进程一直在一样。正在工作的会话照旧自动恢复。

### 功能与交互

**哪些会话会暂停连接**：Dispatcher 退出或重启时，Agent 不在工作的会话：

- 在等你回答提问；
- 在等你审阅 plan；
- 回合已经结束，在等你发消息。

Agent 正在工作的会话（回合进行中，或者有后台任务在跑）不变：Dispatcher 回来后自动恢复，Server 代发 `Continue.` 让它接着做。

**暂停期间你看到的**：

- **动态**：记一条系统的事「会话 1 · 规划 暂停连接了」，下面一行灰字说明：Dispatcher 重启时会话在等你，不占用进程，你回复时自动恢复。之后不论 Dispatcher 再重启多少次，都不再多记。
- **会话详情**：时间线上一行「会话暂停连接：Dispatcher 重启时会话在等你，进程没有保留。你回复时会自动恢复。」回合卡上，这个回合的结束状态写「暂停连接」。
- **会话栏底部和 Issue 页的操作区**：
  - 状态行照常写在等什么：在等你回答、在等你审阅，或者等你回复；
  - 原来写「进程运行中」的地方写「暂停连接」；
  - 输入框和进程还在时一样，可以直接发消息，提示里说明发送时会先恢复连接；
  - 不出现「恢复会话」按钮。
- **会话列表**（同一个 Issue 的几条会话）：这条会话的状态读作「暂停连接」。
- **待关注**：暂停连接不是要你处理的事，不进待关注，不置位关注。Issue 原来在等你的（提问、plan）照旧在等你。

**你回复时**：

- 回答提问、发回 plan 批注：和现在 Dispatcher 重启后留下的提问一样，Server 先恢复会话，再把回答或批注作为一条消息发过去。
- 发消息：先恢复会话，消息作为恢复后的第一条发过去，原样发送。
- 动态里记一条「你 恢复了会话 1 · 规划」：发消息时这一条带着消息原文；回答提问、发回批注时，原来那条提问或 plan 的动态标为已处理，不另记一条（与 `kb/docs/server-api.md` 的活动规则一致）。
- 恢复要几秒，这期间和现在恢复中一样显示「启动中」。恢复失败（设备离线、Agent 未登录等）和现在手动恢复失败一样显示原因，你的消息留在时间线上，标为没送到。

**不需要恢复的操作**：执行 plan 直接另起执行会话；验收、取消、搁置、重新打开都照常。

**暂停期间 Dispatcher 又重启**：会话没有进程，不受影响，不多记任何东西。

**边界情况**：

- Claude 保护暂停（halt）时，暂停连接的会话照旧暂停；回复时先遇到保护的提示，和现在恢复被保护拦下时一样。
- 等待额度重置的会话不在此列，照旧由额度的自动继续处理。
- 关掉自动恢复的配置项（`VIBENCH_AUTO_RESUME=false`）只影响正在工作的会话：它们照旧停在已中断，等你点恢复。

### 不做的事

- 不改正在工作的会话被中断后的处理（自动恢复，代发 `Continue.`，5 分钟内只恢复一次）。
- 不给已经暂停连接的会话加「现在恢复」按钮：它在等你，不带消息恢复它什么也不会发生。
- 不回填历史：这次之前因重启而中断又自动恢复过的会话，记录保持原样（显示上已折叠）。
- 不改 Dispatcher 和它与 Server 之间的协议。

### 验收标准

1. Agent 在等提问时 Dispatcher 重启：会话暂停连接，Dispatcher 回来后不起新进程；动态里多一条「暂停连接了」，没有「自动恢复了」。
2. 暂停期间 Dispatcher 再重启两次：动态和会话里都不多任何记录。
3. 在暂停连接的会话上回答提问：会话恢复，Agent 收到回答，记得之前的对话，照答案继续。
4. 在等 plan 审阅时暂停连接，发回批注：会话恢复，Agent 收到批注改 plan；执行新的一版正常。
5. 回合结束后空闲时暂停连接，直接在输入框发消息：会话恢复，Agent 收到这条消息并回复，记得之前的对话。
6. Agent 正在工作时 Dispatcher 重启：照旧自动恢复并代发 `Continue.`。
7. 暂停连接的会话：会话栏底部写「暂停连接」，输入框可以直接发，没有「恢复会话」按钮；不进待关注。
8. 回合卡、时间线、会话列表上的「暂停连接」字样都对得上。

## Tech Design

### 现状

- **中断时记下 Agent 在做什么**：`sessions.autoResume`（`apps/server/src/db/schema.ts`，取值 `AUTO_RESUME_MODES` = `continue | idle`）在会话随 Dispatcher 中断时写入，由 `autoResumeMode`（`apps/server/src/domain/queries.ts`）判断。回合进行中或有后台任务、并且没有阻塞的等待中请求时是 `continue`，否则是 `idle`。写入有两处：
  - `recovery.ts` 的 `reconcileSessions` → `markInterrupted`：hello 里没有、也没有要重发的会话；
  - `ingest.ts`：收到 `session.ended` 的 `shutdown` / `lost`。
- **自动恢复**：`DispatcherRecovery`（`apps/server/src/domain/sessions/recovery.ts`）。
  - `reconcile` 把 `status = interrupted` 且 `autoResume` 非空的会话排进队列（`resumable`）；重发完的会话由 `interruptionStored` 排队。
  - `claimAutoResume` 认领时清掉 `autoResume`，5 分钟内恢复过的给出 `recently_resumed`。
  - `autoResume()` 调用 `resume`：`continue` 带 `CONTINUE_PROMPT`，`idle` 不带消息。
  - `VIBENCH_AUTO_RESUME=false` 时 `schedule` 记 `auto_resume_off` 并置位 `resume_needed` 关注。
- **其他清 `autoResume` 的地方**：
  - `launch.ts` 的 `prepareResume` 启动时清掉；
  - `lifecycle.ts` Issue 结束时清掉；
  - `devices.ts` 的 `recordGuard`：Claude 保护不是 clear 时，清掉这台设备所有 claude 会话的标记；
  - reconcile 发现进程其实还活着时清掉。
- **detached 请求在没有进程时的回答**：`service.ts` 的 `executeInteraction` 在会话不活着但 `canResume` 时，带着消息恢复会话。回答提问和发回批注都走这里（`restart.test.ts`「会话还是已中断」各用例守着）。执行 plan 不需要进程。
- **记录**：
  - 中断条目：`markInterrupted` 自己插 `{ kind: 'session_interrupted' }`；`session.ended` 那条由适配器视图生成（`agents/claude/view.ts`、`agents/codex/view.ts`），halt 时带 `reason: 'halted'`。
  - 动态：`activity-events.ts` 对每个 `session_interrupted` 条目记一条 `session_interrupted` 活动（`data: {}`）；`markInterrupted` 自己也记一条。
- **视图**：`views.ts` 的 `toSessionView`、`packages/http/src/sessions.ts` 的 `Session`。`waitingForUser`（`waiting.ts`）在会话不活着时也算 detached 的请求。
- **Web**：
  - `lib/session-state.ts` 的 `availableActions`：`send` 只看进程在不在，`resume` 看 `canResume`。
  - `features/session/use-desk-actions.ts`：发送调用 `api.sendMessage`，恢复调用 `api.resumeSession(id, text?)`。
  - `features/workbench/Composer.tsx`（会话栏底部）和 `features/session/ControlDesk.tsx`（Issue 页）：进程不在时显示"恢复时一并发送的消息"和【恢复会话】。
  - 状态文字：`components/issue-state.tsx`（会话已中断）、`lib/labels.ts` 的 `sessionStatusLabel`（已中断）。
  - 时间线和回合卡：`features/timeline/entries.tsx` 的中断行、`lib/turns.ts` 的 `turnEndState`（会话中断）。
  - 动态：`lib/activities.ts`（中断了）。

### 方案

不加列、不加会话状态。`autoResume = 'idle'` 的含义从"自动恢复，不发消息"改为"暂停连接，等用户的下一次操作"：Server 不再认领它，它一直留在会话上，直到会话再次启动（`prepareResume`）、Issue 结束，或者进程其实还活着。会话视图把 `status = interrupted` 且 `autoResume = 'idle'` 报成 `paused: true`。中断条目和动态在记录时就带上"暂停"，历史上的记录不因之后的状态而改写。

Web 上暂停连接的会话可以"发送"：发送走恢复接口，带上这条消息。回答和发回批注不用改，Server 现有的 detached 路径会处理。

关键决策：

- **复用 `autoResume`，不加列**：`idle` 本来就是"中断时 Agent 不在工作"，和"该暂停"是同一个判断。加列要写迁移、备份 dev 库，换来的只是名字更直白。被否决。这个枚举值的新含义写在 `schema.ts` 的注释里。
- **不加 `paused` 会话状态**：Server 和 Web 里有大量 `status === 'interrupted'` 的分支，detached 回答、执行、恢复、reconcile 都依赖它；旧 Web 遇到不认识的状态会当成未知。用视图上的布尔字段，旧 Web 只是看到"已中断"和【恢复会话】，仍然可用。
- **发消息在 Web 端转成恢复，不改 Server 的发消息接口**：发消息接口返回条目，恢复接口返回 `StartResult`（失败时是 `startError`），两者的错误语义不同。Web 的操作区本来就有"恢复时一并发送"，只是换个外观。
- **Claude 保护只清 `continue`**：保护要拦的是 Server 自己去启动 claude；暂停连接的会话 Server 本来就不会去启动，清掉它只会让会话从"暂停连接"变回"已中断"。

### 数据变动

- 数据库：无。`AUTO_RESUME_MODES` 不变。因为设备离线而没被认领、仍是 `idle` 的旧行，会直接成为暂停连接，这正是想要的。
- `packages/http`（单独提交）：
  - `Session.paused?: boolean`：会话随 Dispatcher 中断时 Agent 不在工作，Server 不自动恢复，等用户的下一次操作。旧 Server 不发。
  - `SessionInterruptedItem.reason?: 'halted' | 'paused'`。
  - `ActivityDataByKind['session_interrupted']` 加 `paused?: true`。

### 逻辑变动

**Server**

- `domain/sessions/recovery.ts`：
  - `reconcileSessions` 的 `resumable` 只取 `autoResume = 'continue'` 的会话。
  - `markInterrupted` 在 `autoResume === 'idle'` 时，条目写 `reason: 'paused'`，活动写 `{ paused: true }`。
  - `claimAutoResume` 遇到 `idle` 原样返回、不清标记，防止 `interruptionStored` 排进来的会话被认领。`schedule` 的 `auto_resume_off` 分支只对 `continue` 记 `notResumed`。
- `domain/sessions/ingest.ts`：`autoResume === 'idle'` 时，把 `view.items` 里这次生成的 `session_interrupted`（没有 `reason` 的）补上 `reason: 'paused'`，在 `applyView` 之前。
- `domain/sessions/activity-events.ts`：`session_interrupted` 条目的 `reason === 'paused'` 时，活动数据记 `{ paused: true }`。
- `domain/session-view.ts`：条目类型加 `'paused'`。
- `domain/views.ts` 的 `toSessionView`：`paused: !superseded && row.status === 'interrupted' && row.autoResume === 'idle'`。
- `domain/devices.ts` 的 `recordGuard`：只清 `autoResume = 'continue'`。
- `db/schema.ts`：`AUTO_RESUME_MODES` 的注释写明两种值的含义。

**Web**

- `lib/session-state.ts`：
  - 新增 `isPaused(session)`。
  - `availableActions`：`send = alive || paused`，`resume = canResume && !paused`。
- `lib/labels.ts`：新增 `sessionStateLabel(session)`，暂停连接时是「暂停连接」，否则是 `sessionStatusLabel(status)`。会话栏底部、Issue 页操作区、会话列表的读屏名称、旧会话的说明都改用它。
- `features/session/use-desk-actions.ts`：会话暂停连接时，`send` 调用 `api.resumeSession(id, text)`，结果按恢复处理（`startError` 显示原因）；消息校验仍按发消息的规则（不能为空）。
- `features/workbench/Composer.tsx`、`features/session/ControlDesk.tsx`：
  - 右侧写「暂停连接」，不写「进程…」；
  - 输入框提示「发消息给 Agent，原样发送；会先恢复连接」；
  - 没有【恢复会话】。
- `components/issue-state.tsx`：暂停连接时按 `waitingForUser` 写「Agent 在等你回答 / 审阅 / 处理」，没有在等的请求时写「等你回复」，白灯。
- `features/timeline/entries.tsx`：`reason: 'paused'` 的中断行写「会话暂停连接：Dispatcher 重启时会话在等你，进程没有保留。你回复时会自动恢复。」
- `lib/turns.ts`：
  - `turnEndState` 对暂停的中断写「暂停连接」；
  - `isRestartMark` 已经只认没有 `reason` 的中断，暂停不会被折进重启。
- `lib/activities.ts`：
  - `paused` 的中断，句子是「暂停连接了」，说明是「Dispatcher 重启时会话在等你，不占用进程；你回复时自动恢复」；
  - `isPlainInterruption` 排除它。
- Storybook：
  - 假 Server 的恢复已能带消息；
  - 场景加暂停连接的三种：在等提问、在等 plan、空闲。可以在 `restartedQuestion`、`planReview({ detached })` 上加参数，新增一个空闲的；
  - 时间线、回合卡、动态、操作区（会话栏底部和 Issue 页）各加故事和断言。

**e2e**（`apps/e2e/test/m1.e2e.test.ts`）

- **S13（SIGTERM）**：Dispatcher 回来后不再有 `session_started`。会话 `paused`、仍是 `interrupted`，时间线只多「暂停连接」那一行。回答以后 `session.start` 带着回答消息恢复，其余断言不变。
- **S13（SIGKILL）**：空闲会话暂停连接。原来"再发消息"改用 `h.api.resume(sessionId, text)`，与 Web 的做法相同。
- **S16**：规划会话暂停连接；`revise` 带着批注恢复；`execute` 不用先停进程。

**文档**

- `kb/docs/server-api.md`：会话状态表 `interrupted` 一行、「Dispatcher 重启之后」的表格和说明、Session 的 `paused`、中断条目和活动的新字段。
- `kb/docs/e2e-scenarios.md`：S13、S16。
- `kb/docs/claude-code-behavior.md`：F1、F2 的"依赖"列。
- `kb/docs/storybook.md`：新场景。
- `AGENTS.md`：「`dispatcher` 改了代码不会自动重启」一条里的恢复说明。

### 实施步骤

- [x] `packages/http`：加 `paused`、`reason: 'paused'`、活动的 `paused`，单独提交。
- [x] Server：先在 `test/restart.test.ts` 写「暂停连接」的行为测试，改掉原来在等提问、在等 plan、空闲三条自动恢复用例，再实现 recovery / ingest / activity-events / views / devices。`pnpm test`、`pnpm typecheck` 通过。
- [x] Web：先写 `test/session-state.test.ts`、`test/activities.test.ts`、`test/turns.test.ts` 的用例，再实现；场景和故事，`pnpm test` 通过。
- [x] e2e：改 S13 两条、S16。
- [x] 文档。
- [x] 验收：`VIBENCH_E2E=1` 跑 S13、S16，并按 `kb/docs/acceptance.md` 在 `pnpm stack` 里对真实 claude 走查验收标准 1–8。

### 测试与验证

| 验收标准 | 自动测试 | 实机 |
|---|---|---|
| 1 等提问时重启 → 暂停，不起进程，动态一条「暂停连接了」 | `restart.test.ts`：hello 和 `session.ended`（shutdown、lost）三条路径都不发 `session.start`，`paused: true`，条目 `reason: 'paused'`，活动 `{ paused: true }`，不置位关注 | e2e S13（SIGTERM）；stack 走查 |
| 2 暂停期间再重启 → 不多记录 | `restart.test.ts`：再 hello 两次，条目和活动数不变 | stack：`stack dispatcher restart` 两次 |
| 3 回答提问 → 恢复，Agent 照答案继续 | 现有「会话还是已中断：带着这条消息恢复」用例改成暂停连接的会话 | e2e S13（SIGTERM） |
| 4 等 plan 暂停，发回批注 → 恢复改 plan；执行正常 | 现有 plan detached 用例 | e2e S16 |
| 5 空闲暂停，直接发消息 → 恢复并回复 | Web：`use-desk-actions` 暂停时调恢复接口的故事断言 | e2e S13（SIGKILL）；stack 在浏览器里发 |
| 6 正在工作 → 照旧 `Continue.` | 现有「被杀时 claude 正在工作」等用例不变 | e2e 原有 C2 |
| 7 底部状态、输入框、无恢复按钮、不进待关注 | Composer / ControlDesk 故事；Server 关注断言 | stack 走查 |
| 8 各处字样 | 时间线、回合卡、动态、会话列表的故事 | stack 走查截图 |

### 风险与待定

- 这次之前的数据里，可能有 `idle` 标记没被认领的会话（设备离线时中断），上线后会直接显示为暂停连接，这是正确的。
- 暂停连接的会话恢复时，claude 的启动要几秒：用户点发送后先看到「启动中」，消息在恢复后才送到。手动恢复本来就是这样，不另做处理。
- Codex 会话同样适用（`autoResumeMode` 不分 Agent），Codex 带消息恢复已有测试守着。要确认 Codex 的 `session.ended` 路径（`agents/codex/view.ts`）生成的中断条目同样会被补上 `reason`。
