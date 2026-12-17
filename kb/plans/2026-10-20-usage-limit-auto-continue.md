---
created: 2026-10-20
tags:
  - claude
  - usage-limit
  - auto-continue
  - attention
  - plan
---

# Claude 撞到额度上限后等待重置，到点自动继续，也能手动继续

## PRD

### 背景

用户通过 Vibench 在 Mac mini 上运行 Claude Code，人常常不在电脑前。Claude 订阅的额度按窗口（5 小时、7 天）计算，用完后 Claude 的回合以"额度用完"结束，并告诉用户什么时候重置。

直接在终端里用 Claude Code 时，它会显示"到点自动继续"，额度重置后约一分钟自己补发一句继续的话，接着做没做完的事，用户不用做任何操作。通过 Vibench 运行时没有这个行为。2026-10-20 的一次实例：一个 plan mode 的 Issue 16:54 撞到额度，Claude 提示 17:00 重置。重置之后会话一直停着，Issue 显示"出错"，和真正的故障看起来一样。用户只能自己发现、自己发消息让它接着做（已登记为 KI-84，调研见 [笔记](../notes/2026-10-20-usage-limit-auto-continue.md)）。

### 目标

撞到额度的 Issue 显示为"等待额度"，并告诉用户什么时候重置。24 小时内会重置的，到点自己接着做；其余情况，用户点一下就能接着做。

### 功能与交互

#### 1. 什么算撞到额度

- 只有 Claude 明确报告"额度用完"而结束的回合才算。其他错误（未登录、服务端错误、网络问题、限流以外的 429）照旧显示"出错"，行为不变。
- 只处理 Claude。Codex 用完额度仍按现在的方式显示"出错"。
- 规划会话和执行会话都适用。

#### 2. "等待额度"在哪里、显示什么

撞到额度后：

- **Issue 的状态**显示"等待额度"，不再是"出错"。它仍在 In Progress 列，不能拖动，和其他已启动的 Issue 一样。
- **关注列表**：Issue 进入关注列表，原因是"等待额度"，和其他关注原因一样会触发新关注提醒。它和"出错"同一档：排在提问和 plan 之后、回合结束等其余原因之前（"出错"和"等待额度"不会同时出现）。
- **关注卡片和 Issue 页面**显示：
  - 标题"额度用完了"。
  - Claude 给出的原文（例如 `You've hit your session limit · resets 5pm (Asia/Singapore)`）。
  - 用的是哪个额度窗口（5 小时 / 7 天等，知道的话）和重置时间（本地时间，跨天时带日期）。
  - 下一步会发生什么，三种之一：
    - "约 17:01 自动继续"：重置在 24 小时以内，自动继续开着。
    - "需要手动继续"，并说明原因：重置在 24 小时以后；自动继续已取消；连续撞到额度已达上限；不知道重置时间。
    - "正在继续…"：消息已经发出、还没有结果。
  - 按钮【继续】；自动继续开着时另有【取消自动继续】。
- **Issue 的指示灯**不是红色的故障灯，文字是"等待额度重置"。
- 已过了重置时间但还没继续（例如设备离线），显示"已过重置时间，等设备连上后继续"。

#### 3. 到点自动继续

- 重置时间过后约一分钟（加 30–90 秒的随机延迟，与 Claude Code 相同），Vibench 替用户给 Claude 发一句话，与 Claude Code 自动继续时发的完全相同：

  > Your claude.ai usage limit has reset. Continue the task you were working on when the limit was reached; do not repeat work that is already complete.

- Claude 进程还在，直接发给它；进程已经不在（例如期间 Dispatcher 重启过），带着这句话恢复原会话，接着原来的上下文做。
- 发出成功、Claude 开始工作后：关注解除，Issue 回到"进行中"，指示灯显示 Agent 正在工作。
- 发送失败或者恢复失败：Issue 变成"出错"，显示原始错误，和其他出错一样可以重试、恢复或发消息。不自动重试。
- **期间各种情况**：
  - Server 或 Dispatcher 重启过：等待照常保留，到点照常继续。
  - Mac 睡过了重置时间：醒来后照常继续，不停下来问用户（Claude Code 在这种情况下会停下来问）。
  - 到点时设备离线：等设备重新连上后继续。
  - 同一台设备上有多个会话在等：各自到点各自继续，随机延迟让它们不会同一秒发出。
- Claude 保护暂停（halt）期间不自动继续，保护解除后也不自动补发，与现有"暂停后需手动恢复"的规则一致。这时显示"需要手动继续"。

#### 4. 继续之后又撞到额度

- 继续的回合又撞到额度（比如额度刚恢复又被别的会话用完），按新的重置时间再等，再到点继续。
- 这样的"再等"最多两次，与 Claude Code 相同：一次撞额度最多自动继续三次。第三次继续还撞到额度，就不再自动等，显示"需要手动继续：连续撞到额度"。
- 再等的间隔至少几分钟，不会因为重置时间不准而连续快速地发。
- 新的重置时间在 24 小时以后时，同样不再自动，显示"需要手动继续"。

#### 5. 手动继续

- 【继续】随时可以按，重置之前按也不拦。它发出的就是第 3 节那句话，进程在就直接发，不在就带着它恢复会话。
- 按下后自动继续不再进行。之后的结果和自动继续相同：开始工作就解除关注；又撞到额度就重新进入等待（重新开始计算"再等"次数）。
- 重置前按、Claude 再次报告额度用完时，按上面的规则重新等待，界面不额外提示。
- 会话正在恢复中、Claude 保护暂停、已被取代的旧会话、设备离线时，【继续】和现在其他会触发 Claude 的按钮一样不可用或给出相同的提示。
- 会话没有可恢复的上下文（Claude 从没报告过会话 ID）时不显示【继续】，只能重试。

#### 6. 取消自动继续

- 【取消自动继续】只关掉到点自动发送，Issue 仍是"等待额度"，显示"需要手动继续：你取消了自动继续"，【继续】仍可用。
- 取消后不能重新打开自动继续；之后再撞到额度，重新进入等待时自动继续默认开启。

#### 7. 用户自己介入

等待期间，以下操作让这次自动继续作废：

- 用户在会话里自己发消息：消息原样发给 Claude，Issue 回到"进行中"。这一回合如果又撞到额度，重新进入等待（重新开始计算"再等"次数）。
- 重试：从头开始，等待作废。
- 恢复（进程不在时）：用户带不带消息都算接管，等待作废。
- 验收通过或取消 Issue：等待作废，Issue 结束。重新打开后不恢复等待。
- 执行 plan 另起了执行会话：规划会话的等待作废。

打断在等待额度时没有正在进行的回合，等同于对空闲会话打断，不影响等待。

#### 8. 搁置

- 搁置只是把它从关注列表里拿掉，Issue 仍是"等待额度"，到点照常自动继续。
- 继续之后又撞到额度、重新进入等待，算新的一次停止，Issue 重新进入关注列表。

#### 9. 时间线

- 撞到额度的那个回合，时间线上显示为"额度用完"的回合结束，带 Claude 的原文和重置时间，不显示成"回合出错"。
- 自动继续和【继续】发出的消息不显示成用户说的话，而是一行说明：
  - 自动继续："额度已重置，已让 Agent 继续"（发送中："额度已重置，正在让 Agent 继续…"；失败："额度重置后没能让 Agent 继续"）。
  - 手动继续："你点了继续，已让 Agent 继续"（对应的发送中和失败说明）。
  - 和现有的代发消息一样，可以展开看 Claude 实际收到的原文。
- Issue 的活动记录里记下：撞到额度（含重置时间）、自动继续、手动继续、取消自动继续。

### 不做的事

- 全局或按设备的额度记录、额度快满时的提醒、一个会话撞额度后对其他会话或新启动的 Issue 的提示和暂缓。这需要先有每台设备的额度记录，另做。
- 把"这条是自动继续"的来源标记传进 Claude 自己的会话记录（已记在 `kb/todo.md`）。在终端里 `claude --resume` 打开这个会话时，这句话会显示成用户敲的。
- Codex 的额度用完。
- 额度在重置前提前恢复（例如开了额外用量）时的提前继续。
- 已经卡住的旧会话（包括 2026-10-20 这一条），不回头补成"等待额度"。它们仍显示"出错"，用户发一条消息即可继续。
- 关掉自动继续的全局开关或设置项。
- 取消自动继续之后再重新打开。

### 验收标准

| # | 检查 |
|---|---|
| A1 | Claude 回合因额度用完结束后，Issue 显示"等待额度"而不是"出错"，指示灯不是故障红灯；其他原因的回合错误仍显示"出错" |
| A2 | Issue 进入关注列表，原因为"等待额度"，触发新关注提醒；同时有提问或 plan 时显示提问或 plan，原先是回合结束等原因时换成"等待额度" |
| A3 | 关注卡片和 Issue 页面显示 Claude 原文、额度窗口、重置时间和"约 HH:MM 自动继续"，有【继续】和【取消自动继续】 |
| A4 | 重置在 24 小时以后，或者不知道重置时间时，显示"需要手动继续"并说明原因，没有【取消自动继续】，到点不发送 |
| A5 | 重置时间加一分钟左右（30–90 秒随机延迟内），Claude 收到与 Claude Code 逐字相同的继续消息，开始工作；关注解除，Issue 回到"进行中" |
| A6 | 进程不在时到点，原会话带着这句话恢复，接着原来的上下文 |
| A7 | 等待期间 Server 重启、Dispatcher 重启、Mac 睡过重置时间，都照常继续；到点时设备离线，连上后继续 |
| A8 | 继续后又撞到额度，按新的重置时间再等；连续三次自动继续都撞到后，显示"需要手动继续：连续撞到额度"，不再发送 |
| A9 | 【继续】在重置前后都能按，Claude 收到同一句话；按下后不再自动发送；再撞到额度时重新进入等待 |
| A10 | 【取消自动继续】后到点不发送，Issue 仍是"等待额度"，显示"需要手动继续：你取消了自动继续"，【继续】可用 |
| A11 | 等待期间用户发消息、重试、恢复、验收、取消 Issue、执行 plan，到点都不再发送；用户的消息原样送达 |
| A12 | 搁置后 Issue 离开关注列表，到点照常自动继续；之后再撞到额度，重新进入关注列表 |
| A13 | Claude 保护暂停期间到点不发送，解除后也不补发，显示"需要手动继续"；【继续】和其他 Claude 操作一样被拦 |
| A14 | 时间线上撞额度的回合显示为"额度用完"；自动继续和手动继续的消息显示为说明行而不是用户气泡，可以展开看原文；活动记录里有对应的条目 |
| A15 | 发送或恢复失败时 Issue 变为"出错"，显示原始错误，不自动重试 |
| A16 | Codex 的会话和撞额度以前就卡住的旧会话，显示和行为与现在相同 |

## Tech Design

### 现状

**证据**：dev 的会话 `ses_01M5C86Z4YXEWBPYVHNR2NQYHN` 留下了一次完整的撞额度事件（CLI 2.1.300 / SDK 0.3.283），用 `node tmp/limit-resume/dump_after_hit.ts <会话> <起> <止>` 可以只读地看到：

- #85 `rate_limit_event`，`rate_limit_info.status: "rejected"`、`resetsAt: 1792486800`（unix 秒）、`rateLimitType: "five_hour"`，`unifiedWindows` 里列着各窗口的 `utilization`（0–1）和 `resetsAt`。
- #88、#92、#107 子 agent 的 `task_notification`，`status: "failed"`，摘要里是同一句额度原文。
- #94 主线程的 `assistant` 消息（`parent_tool_use_id: null`），带 `api_error: "usage_limit_reached"`、`api_error_status: 429`。
- #95 `result`，`subtype: "success"`、`is_error: true`、`api_error: "usage_limit_reached"`、`terminal_reason: "api_error"`、`result: "You've hit your session limit · resets 5pm (Asia/Singapore)"`。
- #98、#100、#110：每条之前一条 `system/init`，然后是一条 `result`，`is_error: false`、`num_turns: 0`、`result: ""`。这是 claude 处理那三条子 agent 失败通知时自己起的空回合。
- #116（17:59）：用户手动在会话里发了 Claude Code 那句继续消息，进程还在，claude 接着规划了。这说明"进程还在时用 `session.send` 发继续消息"这条路是通的。

**Server 现在怎么处理这些事件**：

- `apps/server/src/agents/claude/view.ts`：`deriveView` 不看 `rate_limit_event`。`turnOutcome` 把 #95 判成 `error`，`turnErrorText` 取 `result` 原文。`isMainAssistantMessage` 把 #94 当成"claude 在主线程工作"，置 `turnActive: true`。#98 这类空结果判成 `completed`。
- `apps/server/src/domain/sessions/ingest.ts`：`issueChanges` 遇到 `outcome: 'error'` 的 `turn_end`，把 Issue 置为 `error`，`errorText` 是原文。`view.turnActive === true` 时调 `clearIssueError`。`session.ended` 是 shutdown 或 lost 时，用 `autoResumeMode`（`domain/queries.ts`）决定自动恢复的方式。
- `apps/server/src/domain/sessions/activity-events.ts`：`turn_end` 为 `error` 时记 `error` 活动并 `raise('error')`；为 `completed` 时可能 `raise('turn_end')`；其余结果走 `raise('interrupted')`。
- `apps/server/src/domain/attention.ts`：`PRIORITY` 是 question 3 > plan 2 > error 1 > 其余 0。`reasonStillApplies` 判断旧原因是否仍成立。`ACTIONS` 规定哪些用户操作清除哪种关注。
- 关于发消息、恢复和重试，都在 `apps/server/src/domain/sessions/service.ts` 和 `launch.ts`：
  - `send` 先写时间线条目，再发 `session.send`。送达后调用 `clearIssueError` 和 `clearAttentionAfterInput([inputAction(origin)])`。
  - `resume` 走 `prepareResume`。这个函数会立即调用 `markIssueRunning`，并记一条 `session_started` 活动。
  - `startSelectedIssue` 只接受 `draft` 和 `error` 两种状态；如果 Issue 是 `error` 且进程还在，会先停掉进程。
  - 以上命令都用 `withIssueCommand` 计数，并经过 `assertClaudeAllowed` 的检查。
- 关于 Dispatcher 重启后的恢复，在 `apps/server/src/domain/sessions/recovery.ts`：
  - `DispatcherRecovery` 维护两样东西：每台设备一条恢复队列 `resumeQueues`，以及等重发的会话 `resending`。
  - `claimAutoResume` 只恢复 Issue 是 `running` 的会话。不恢复时，`notResumed` 会写 `notResumed` 备注，并 `raise('resume_needed')`。
  - `markInterrupted` 收到的 autoResume 为 null 时，会记 `session_lost`。
- 关于 Claude 保护暂停：
  - `apps/server/src/domain/devices.ts` 的 `recordGuard`：状态不是 clear 时，清空该设备 Claude 会话的 `autoResume`。
  - `apps/server/src/runtime.ts` 的 `onClaudeGuard` 会调用它。
  - `domain/claude-guard.ts` 里的 `claudeIsBlocked`、`assertClaudeAllowed`、`guardCommand` 负责拦截命令。
- Server 代发的继续消息：`apps/server/src/domain/prompt.ts` 的 `CONTINUE_PROMPT`（`Continue.`），时间线 `origin: 'auto_resume'`。Web 用 `apps/web/src/features/timeline/entries.tsx` 的 `SERVER_MESSAGE` 显示为说明行。
- 状态与关注的取值：
  - Server 侧在 `apps/server/src/db/schema.ts`：`ISSUE_STATUSES`、`ATTENTION_REASONS`、`ATTENTION_ACTIONS`、`ACTIVITY_KINDS`。这些都是 TS 层的枚举，表上没有 CHECK 约束，加值不需要迁移。
  - HTTP 契约侧在 `packages/http/src/issues.ts`、`sessions.ts`、`activities.ts`。
- 测试：
  - `apps/server/test/support/harness.ts` 提供 `startTestServer`、`Clock`（`advance`）。
  - `apps/server/test/support/fake-dispatcher.ts` 的 `emitMessage(sessionId, message)` 可以直接发 claude 的原始消息。
- 不需要改 Dispatcher 和协议。`rate_limit_event` 本来就作为 `session.message` 原样上报；发消息用现有的 `session.send`，恢复用现有的 `session.start`（带 `resume`）。

### 方案

整个功能放在 Server 里做。Claude 适配层负责认出两样东西：额度观察（`rate_limit_event`）和"额度用完"的回合。会话上存一份等待记录。Server 每 30 秒检查一次到期的等待：进程还在就发 Claude Code 的原句，进程不在就带着原句恢复会话。手动【继续】走同一个入口。Issue 新增状态 `usage_limited`，关注新增原因 `usage_limit`。

关键决策：

1. **新的 Issue 状态 `usage_limited`，不复用 `error` 或 `running`。**
   - 用户要的是一个"等待额度"状态（PRD 2）。`error` 会让它看起来是故障，`running` 则需要 Web 再去拼显示。
   - 这个状态和 `error` 平行，归在 in_progress 类别。
   - 现在凡是检查 `error` 的地方都要一起看：重试、`clearIssueError`、`reasonStillApplies`、Web 的 `availableActions`、`dev-to-live`。这样的地方不多（调研时 grep 过，见"逻辑变动"）。
   - 被否决的做法：保持 `running`，只加关注原因。重试规则（只接受 draft/error）和状态牌都得特判，"状态"和"关注"的分工也会更乱。
2. **回合结果新增 `usage_limit`（`TurnOutcome`），不沿用 `error` 加标记。**
   - 时间线、活动、Issue 状态对它的处理都和 error 不同。用新值，凡是判断 `outcome === 'error'` 的地方都要显式决定怎么处理它，不会漏。
   - 目前依赖这个值的地方只有 6 处（Server 4 处，Web 1 处，假 Server 1 处）。
3. **认定条件**：`result` 的 `api_error === 'usage_limit_reached'`。没有这个字段时，退一步：`is_error: true`，并且 `result` 以 `You've hit your` 或 `You've reached your` 开头。这两条取自 SDK 导出的 `USAGE_LIMIT_ERROR_PREFIXES`；其余几条从字面看是组织或席位层面的额度，不会按窗口重置（这是推断）。它们仍算 error。
4. **重置时间来自会话上最近一次额度观察。**
   - 适配层把每条 `rate_limit_event` 变成 `DerivedView.rateLimit`，ingest 写进会话的 `rateLimit` 列。
   - 撞额度时，只采用状态为 `rejected` 的那份观察，取它的 `resetsAt` 和窗口；否则算"不知道重置时间"。
   - 这份解析与多设备 plan「最近一次已知额度」共用。那边要按设备和账号汇总时，读适配层给出的 `rateLimit`，不要再解析一遍原始消息。
5. **等待记录存在 sessions 表的 JSON 列 `usageLimit` 里，不新建表。**
   - 等待属于会话：执行 plan 换了会话，旧的等待就没有意义了。
   - 记录要在 Server 重启后还在，也要能按 `continueAt` 查出到期的。JSON 列配 `json_extract` 就够了，`recovery.ts` 已经这样查过 `delivery`。
6. **到点检查用 30 秒一次的轮询，不用长 `setTimeout`。**
   - Node 的计时器按单调时钟走。macOS 睡眠期间单调时钟不前进，醒来后长定时器会晚到，晚多少等于睡了多久。
   - 轮询每次比较的是墙上时间，并且只查数据库，所以 Server 重启、睡过重置时间都自然覆盖（PRD 3）。实际发出时间比重置晚 30–120 秒，与 Claude Code 实测一致。
7. **随机延迟和再等的下限照 Claude Code 来**：
   - 第一次：`continueAt = resetsAt + U(30, 90) 秒`。
   - 第 k 次再等（k = 1, 2）：`continueAt = max(resetsAt + U(30, 90) 秒, 现在 + [1 分钟, 5 分钟][k−1])`。
   - 第 3 次再撞额度时，不再自动（`rearm_cap`）。
   - 第一次也设下限"现在 + 1 分钟"，防止 resetsAt 已过时立即重发。
   - `continueAt` 在撞额度时算好并存下，界面显示的"约 HH:MM"就是它。
8. **哪些情况算"再等"**：
   - 只有 Server 自动发出的继续（`origin: 'usage_limit_auto'`）所开的回合又撞额度，才算再等。
   - 以下情况会清掉等待记录，下次撞额度从 0 开始计数：用户点【继续】、发消息、带消息或不带消息地恢复会话、回答提问、发回 plan、重试。
   - Dispatcher 重启后 Server 自动补的 `Continue.` 属于同一段继续，不清记录。
9. **继续入口统一为 `continueAfterLimit(sessionId, by)`**，自动和手动共用：
   - 进程还在，走现有的 `send`。
   - 进程不在，走 `resumeSelected`。
   - 两条路都放进 `DispatcherRecovery` 的那条设备队列，排在自动恢复之后、一个一个来；Dispatcher 正在重发事件的会话（`resending`）先跳过。这样不会和"Dispatcher 重启之后"的恢复抢同一个会话。
10. **失败不自动重试（PRD A15），自动和手动的收尾相同。**
    - 认领等待记录（`claimContinue`）之前，先做完不发命令的检查：会话和 Issue 的状态、保护暂停、设备在线、恢复路径的执行配置预检。这些检查不通过时，等待记录不动：
      - 自动：跳过，下一轮再看。
      - 手动：返回对应错误或 `startError`。
    - 认领之后发生的任何失败，都按同一套收尾处理：Issue 置为 `error`（`errorText` 是失败原因的原始文本），记 error 活动，`raise('error')`，清掉等待记录。这里的失败包括：
      - `send` 失败或送达未知。
      - 恢复命令失败（沿用 `finishLaunch` 的出错路径）。
      - 恢复在发命令之前返回了 `startError`。
    - 收尾之后：自动继续不往外抛错；手动继续按现有发消息或恢复的方式，把错误返回给接口调用者。
    - 如果消息其实已经送到，claude 一开始工作，`clearIssueError` 就会把 Issue 拉回 running。
    - 修订原因：最初只写了自动路径的收尾，手动【继续】发送失败后会留下"等待额度"、却没有等待记录（任务 A 实施前发现，见 `私有归档·2026-10-20-usage-limit-a.md`）。
11. **关注优先级为 1，与 error 同档。** 撞额度的结果可能比"发消息"的回执先到，这时旧的 `turn_end` 关注还没清掉。如果优先级是 0，就换不过来（PRD A2 已按此写）。
12. **Claude 保护暂停**：
    - 暂停时，把该设备 Claude 会话里所有"自动等待"转为手动，`manualReason: 'halted'`。解除后不改回来（PRD 3）。
    - 撞额度时如果已经在暂停中，直接定为手动。
    - 轮询时再检查一次，作为兜底。
13. **只认 Claude**：Codex 的适配层不产出 `usage_limit`，所以不受影响。不加全局开关，`VIBENCH_AUTO_RESUME` 只管 Dispatcher 重启后的恢复，与这里无关。

### 数据变动

**sessions 表**新增两列，都可为空（迁移只有两条 `ALTER TABLE … ADD`，旧行为 null，不回填，对应 PRD"不回头补"）：

```ts
/** 最近一次额度观察，来自 rate_limit_event。 */
rateLimit: text({ mode: 'json' }).$type<RateLimitObservation>()
interface RateLimitObservation {
  status: 'allowed' | 'allowed_warning' | 'rejected' | string;
  resetsAt: string | null;      // ISO，由 unix 秒换算
  window: string | null;        // rateLimitType 原值：five_hour、seven_day……
  utilization: number | null;   // 0–1，没有就 null
  at: string;                   // 事件的 ts
}

/** 额度用完之后的等待；null 表示没有在等。 */
usageLimit: text({ mode: 'json' }).$type<UsageLimitWait>()
interface UsageLimitWait {
  phase: 'waiting' | 'continuing';  // continuing：自动继续已发出，那个回合还没结束
  hitAt: string;
  resetsAt: string | null;
  window: string | null;
  continueAt: string | null;        // null：只能手动
  manualReason: 'beyond_horizon' | 'reset_unknown' | 'rearm_cap' | 'cancelled' | 'halted' | null;
  rearms: number;                   // 这段等待里已经再等了几次
}
```

迁移按 `apps/server/AGENTS.md`「迁移」来：先对拷贝生成，再对 `data/dev.sqlite` 的拷贝演练，然后才放进 `drizzle/`。

**枚举**（只改 TS，不需要迁移）：

- `ISSUE_STATUSES` 加 `usage_limited`。
- `ATTENTION_REASONS` 加 `usage_limit`。
- `ATTENTION_ACTIONS` 加 `continue`。
- `ACTIVITY_KINDS` 加 `usage_limit`、`usage_limit_continued`、`usage_limit_auto_cancelled`。

**HTTP 契约（`packages/http`，单独提交并写明原因）**：

- `issues.ts`：`IssueStatus` 加 `'usage_limited'`，`AttentionReason` 加 `'usage_limit'`。
- `sessions.ts`：
  - `Session` 加 `usageLimit?: UsageLimitView | null`。它是 `UsageLimitWait` 去掉 `rearms`，旧 Server 不发这个字段。
  - `TurnOutcome` 加 `'usage_limit'`。
  - `TurnEndItem` 加 `limit?: { resetsAt: string | null; window: string | null }`。
  - `MessageOrigin` 加 `'usage_limit_auto' | 'usage_limit_manual'`。
- `activities.ts`：`ActivityDataByKind` 加三种：
  - `usage_limit: { text; resetsAt; window; continueAt; manualReason }`，是撞额度那一刻的快照。
  - `usage_limit_continued: { by: 'auto' | 'manual'; resumed: boolean }`。
  - `usage_limit_auto_cancelled: Record<string, never>`。

**接口**：

| 接口 | 请求 | 响应 |
|---|---|---|
| `POST /api/sessions/:id/continue` | — | `{ issue, startError }`。<br>进程不在时与"恢复"相同，2xx 也要看 `startError`。<br>进程在时，失败与发消息相同（抛错）。 |
| `POST /api/sessions/:id/auto-continue/cancel` | — | `{ issue }` |

**错误码**：

- 新增 409 `not_usage_limited`（"这个会话没有在等待额度"），以及 409 `continue_in_progress`（"正在继续，请稍后"）。
- 取消时没有排定的自动继续，返回 409 `no_auto_continue`。
- 其余沿用现有：`session_superseded`、`session_starting`、`claude_halted`、`issue_ended`、`dispatcher_offline`、`issue_lifecycle_busy`。

### 逻辑变动

**`apps/server/src/agents/claude/view.ts`**

- `deriveView`：`session.message` 是 `rate_limit_event` 时，从 `rate_limit_info` 读出 `RateLimitObservation`，放进 `view.rateLimit`。缺字段的就填 null，这一条不产生时间线条目。
- `turnOutcome`：按"方案"第 3 条认出 `usage_limit`，放在 `success` 判断之前。`turnEndItem` 对 `usage_limit` 也填 `errorText`（`result` 原文）。
- `isMainAssistantMessage`：带 `api_error === 'usage_limit_reached'` 的主线程消息（#94）不算 claude 在工作。否则 claude 在额度期间自己起回合时，会被误判成"已经恢复工作"。
- 同时导出 `USAGE_LIMIT_PREFIXES`，给测试用。

**`apps/server/src/domain/session-view.ts`**：

- `DerivedView` 加 `rateLimit?`。
- `turn_end` 的 `ItemData` 加 `limit?`。

**新文件 `apps/server/src/domain/sessions/usage-limit.ts`**：放纯规则和事务内的读写，没有计时器。

- `planWait(previous, hit, now, random, blocked)`：返回新的 `UsageLimitWait`。
  - 再等次数：previous 的 `phase` 是 `continuing` 时为 `previous.rearms + 1`，否则为 0。
  - 依次检查：超过 2 次是 `rearm_cap`；没有 `rejected` 观察或没有 `resetsAt` 是 `reset_unknown`；`resetsAt - now > 24h` 是 `beyond_horizon`；正在保护暂停是 `halted`。
  - 都不是，就按"方案"第 7 条算 `continueAt`。
- `USAGE_LIMIT_CONTINUE_PROMPT` 放在 `apps/server/src/domain/prompt.ts`，与 `CONTINUE_PROMPT` 并列，逐字是：
  > Your claude.ai usage limit has reset. Continue the task you were working on when the limit was reached; do not repeat work that is already complete.
- `dueWaits(tx, now)`：查出所有满足下面条件的会话 id：`usageLimit.phase = 'waiting'`，`usageLimit.continueAt <= now`，Issue 是 `usage_limited`，会话是 Issue 的最新会话。
- `claimContinue(tx, sessionId, by, now)`：在事务里再核对一遍会话和 Issue 的状态，判断能不能继续。
  - 自动继续：
    - 还要求 `phase === 'waiting'`，并且已经到了 `continueAt`。
    - 保护暂停中：改成手动，`manualReason: 'halted'`，返回不继续。
    - 都满足：把 `phase` 置为 `continuing`。
  - 手动继续：要求 Issue 是 `usage_limited`，然后把记录置为 null。
  - 共同的拒绝：`phase` 已经是 `continuing`，返回 409 `continue_in_progress`。
- `cancelAutoContinue(tx, sessionId, now)`：
  - 有 `continueAt` 且 `phase` 是 `waiting` 时，把 `continueAt` 改为 null，`manualReason` 改为 `cancelled`。
  - 同时记 `usage_limit_auto_cancelled` 活动，推送 `session.updated` 和 `issue.updated`。
- `endWait(tx, sessionId)`：把记录置为 null。下面列出的各处都调用它。

**`apps/server/src/domain/sessions/ingest.ts`**

- `view.rateLimit` 有值时，写会话的 `rateLimit` 列。
- 某个 `turn_end` 的 outcome 是 `usage_limit` 时：
  - 在 `applyView` 之前，用会话 `rateLimit` 里 `rejected` 的那份观察，给这个 draft 补上 `limit`。
  - 会话是当前会话、不是 quiet、Issue 没有结束时：
    - 用 `planWait` 写入 `usageLimit`。
    - `issueChanges` 返回 `{ status: 'usage_limited', errorText: 原文 }`。
- 这几种情况调用 `endWait`：
  - `turn_end` 的 outcome 不是 `usage_limit`，且记录处在 `continuing`：这段继续结束了。处在 `waiting` 时忽略，#98 那类空结果不能结束等待。
  - Issue 因为这个事件变成 `error`。
  - `view.turnActive === true`，且记录处在 `waiting`：claude 在额度期间自己接着做了。
- 自动恢复的方式（`autoResume`）：会话的记录处在 `waiting` 时为 null，不做空闲恢复。到点由轮询带着原句恢复。

**`apps/server/src/domain/sessions/activity-events.ts`**

- 先处理 `turn_end` 的 `usage_limit`，再走原来的 `else` 分支（否则会落进 `raise('interrupted')`）：
  - 记一条 `usage_limit` 活动，快照取更新后的会话 `usageLimit`，`text` 是原文。
  - 然后 `raise('usage_limit', id)`。

**`apps/server/src/domain/attention.ts`**

- `PRIORITY.usage_limit = 1`。
- `ACTIONS.usage_limit = ['continue', 'message', 'retry', 'resume']`。
- `reasonStillApplies('usage_limit')` 返回 Issue 是否为 `usage_limited`。

**`apps/server/src/domain/categories.ts`**：`typesAllowedFor('usage_limited')` 与 `error` 相同，都是 in_progress。

**`apps/server/src/domain/sessions/writes.ts`**

- `clearIssueError`：Issue 是 `error` 或 `usage_limited` 时，都回到 running。
- 检查"送达之后又有终止"的那段逻辑，要把 `turn_end` 的 `usage_limit` 也算进去。
- 函数名保持不变，注释写明它同样适用于等待额度。

**`apps/server/src/domain/sessions/launch.ts`**

- `prepareStart`（重试）：调用 `endWait`。
- `prepareExecution`：对规划会话调用 `endWait`。
- `prepareResume`：
  - `origin` 是 `usage_limit_auto` 或 `auto_resume` 时，保留等待记录；其他情况调用 `endWait`。
  - `origin` 是 `usage_limit_*` 时：
    - `actions` 为 `['continue']`。
    - 不记 `session_started`，改记 `usage_limit_continued { by, resumed: true }`。先例是 `plan_executed` 也不另记 `session_started`。
- `inputAction`：`usage_limit_*` 返回 `'continue'`。

**`apps/server/src/domain/sessions/service.ts`**

- `startSelectedIssue`：
  - 也接受 `usage_limited`。
  - 进程还在时同样先停掉进程。
  - 错误文案改为"只有草稿、出错和等待额度的 Issue 可以启动"。
- `send`：
  - `origin` 不是 `usage_limit_auto` 或 `auto_resume` 时，在 prepare 事务里调用 `endWait`。
  - `origin` 是 `usage_limit_*` 时，在同一事务里记 `usage_limit_continued { by, resumed: false }`，锚定到这条消息。
- 新增 `continueAfterLimit(sessionId, by: 'user' | 'server')`：
  - 外层套 `withIssueCommand` 和新的 InFlight 键 `{ kind: 'continue', sessionId }`。
  - 先 `requireCurrent`，再 `assertClaudeAllowed`。会话是 `starting` 时返回 409 `session_starting`；进程不在又不能恢复时返回 409 `session_not_running`，与 `requireReachable` 相同。
  - 设备离线，以及恢复路径的执行配置预检（`resolveSelection`），都在认领之前做（"方案"第 10 条）。
  - 然后执行 `claimContinue`。
  - 进程在，调用 `send(session, USAGE_LIMIT_CONTINUE_PROMPT, origin)`；不在，调用恢复（预检已经做过，不要再做一遍）。
  - 认领之后的失败，不分 `by`，都在这里按"方案"第 10 条收尾。之后 `by === 'server'` 不往外抛；`by === 'user'` 照常抛出，或者返回 `startError`。
  - 返回 `{ issue, startError }`。
- 新增 `cancelAutoContinue(sessionId)`：先 `requireCurrent`，再调用 `usage-limit.ts` 的同名函数。
- 新增 `checkUsageLimits()`：
  - 用 `dueWaits` 查出到期的会话，按设备交给 `recovery.enqueue(deviceId, () => continueAfterLimit(id, 'server'))`。
  - 设备离线或正在重发事件的会话先跳过，下一轮再看。
  - 构造参数加 `usageLimit?: { tickMs?: number; random?: () => number }`。
  - 新增 `startUsageLimitTicks()`：`setInterval(checkUsageLimits, tickMs)` 并调用 `unref`。`close()` 时清掉这个计时器。
- 新增 `claudeGuardChanged(deviceId, guard)`：
  - 状态不是 clear 时，把该设备 Claude 会话里所有 `phase: 'waiting'` 且有 `continueAt` 的记录改成手动（`halted`）。
  - 推送 `session.updated` 和 `issue.updated`。

**`apps/server/src/domain/sessions/recovery.ts`**

- `DispatcherRecovery` 公开两个方法：
  - `enqueue(deviceId, work)`：复用 `resumeQueues`，异常照旧记日志。
  - `isResending(deviceId, sessionId)`。
- `reconcileSessions` 和 `markInterrupted`：会话的等待记录处在 `waiting` 时：
  - `autoResume` 为 null。
  - 不调用 `notResumed('session_lost')`，否则会写一条误导的"会话丢失"，并去抢关注。
- `claimAutoResume` 不用改，因为上面已经把 `autoResume` 置为 null。

**`apps/server/src/domain/sessions/lifecycle.ts`**

- `finishIssueEnd`：对所有会话调用 `endWait`。
- `reopenIssue` 不恢复等待（PRD 7）。

**`apps/server/src/runtime.ts`**

- `onClaudeGuard` 里，在 `devices.recordGuard` 之后调用 `sessions.claudeGuardChanged`。
- `listen()` 成功后调用 `sessions.startUsageLimitTicks()`。
- `RuntimeOptions` 加 `usageLimit`，测试传 `{ tickMs: 0 }` 关掉计时器，再直接调用 `checkUsageLimits()`。

**`apps/server/src/http/app.ts`、`schemas.ts`**：两个新路由，请求体为空，用 strict 校验。

**`apps/server/src/domain/views.ts`**：`sessionView` 输出 `usageLimit`，去掉 `rearms`。

**`apps/server/src/cli/dev-to-live.ts`**：清理活跃 Issue 的状态列表里加上 `usage_limited`。

**Web（`apps/web`）**

- `lib/api/client.ts`：加 `continueSession(sessionId)` 和 `cancelAutoContinue(sessionId)`。`features/session/use-desk-actions.ts` 加对应的两个 mutation，命令进行中按钮显示进行状态。
- `lib/labels.ts`：
  - `ISSUE_STATUS.usage_limited` 是"等待额度"。
  - `issueStatusDescription` 写清楚额度用完、会按什么规则继续。
  - 额度窗口的中文名：`five_hour` 是"5 小时额度"，`seven_day` 是"7 天额度"，其他原样显示。
- `components/issue-state.tsx`：
  - `PLATE_OF_STATUS.usage_limited` 不用 red。
  - `indicationOf` 遇到 `usage_limited`，返回不是红色的灯，文字"等待额度重置"（PRD 2）。
- `lib/session-state.ts` 的 `availableActions`：
  - `retry` 也包括 `usage_limited`。
  - 新增 `continue`：Issue 是 `usage_limited`，并且进程在或者 `canResume`。
  - 新增 `cancelAutoContinue`：`session.usageLimit?.phase === 'waiting'` 并且有 `continueAt`。
- `lib/attention.ts`：
  - `AttentionAction` 加 `'continue'`。
  - `attentionTasks.usage_limit` 是 `{ label: '等待额度', content: '重置时间和下一步', actions: ['continue'] }`。
- 新的共用组件 `UsageLimitPanel`（放在 `features/session/`）显示 PRD 2 的内容：
  - 原文、窗口、重置时间。跨天时带日期。
  - 下一步：
    - "约 HH:MM 自动继续"。
    - "需要手动继续：…"，原因来自 `manualReason`，每个值一句话。
    - "正在继续…"，`phase` 为 `continuing` 时显示。
    - "已过重置时间，等设备连上后继续"：过了 `continueAt` 两分钟仍是 `waiting` 时显示。
  - 按钮【继续】【取消自动继续】，由 `availableActions` 决定显示和可用。
  - 用在三处：`features/workbench/PendingAction.tsx`（`HEADING.usage_limit` 是"额度用完了"，`Pending` 加一个分支）、`pages/IssuePage.tsx`（与 `Fault` 并列，Issue 是 `usage_limited` 时显示）、`features/workbench/IssueColumn.tsx`。
- `features/workbench/IssueCard.tsx`：
  - `CardLamp` 在关注 tab 里，`usage_limit` 显示"等待额度"，不是故障色。
  - 卡片正文显示下一步那一句。
- `features/timeline/entries.tsx`：
  - `SERVER_MESSAGE` 加 `usage_limit_auto` 和 `usage_limit_manual` 两组文案（PRD 9）。
  - `turn_end` 的 `usage_limit` 显示为"额度用完"，带原文和重置时间，不显示"回合出错"。
- `lib/activities.ts` 和 `features/workbench/IssueTimeline.tsx`：三种新活动的文案和图标。`usage_limit` 是这段关注的锚点，和 `error` 一样能定位到时间线。
- Storybook：
  - `storybook/fake-server/`（`sessions.ts`、`activities.ts`、`workbench.ts`）要支持四样东西：`usage_limited` 状态、`usage_limit` 关注、两个新接口、`continuing` 状态。
  - 故事和断言覆盖下面每种状态：自动等待、四种手动原因、正在继续、过点未发、手机 Issue 页、关注卡片、时间线的额度回合和两种代发说明。
  - 按 `kb/docs/storybook.md` 加。

**文档**（与代码同一个提交）

- `kb/docs/server-api.md`：
  - 状态表、关注表、Issue/Session 接口、新接口与错误码、活动种类。
  - 新增一节「额度用完之后」，写等待、到点、再等、取消、与 Dispatcher 重启和保护暂停的关系。
- `AGENTS.md`「用户写的内容原样发送」加一项：额度重置后的继续消息，以及【继续】按钮发的消息，都是 Claude Code 的原句（`prompt.ts` 的 `USAGE_LIMIT_CONTINUE_PROMPT`），`origin` 为 `usage_limit_auto` 或 `usage_limit_manual`。
- `kb/docs/claude-code-behavior.md`：
  - 把撞额度时的事件形状（上面"证据"一段）和"SDK 模式不会自动继续"写进行为清单，依据是这次的真实记录和新的行为测试。
  - 「没有测试守着的行为」里"额度用尽"那条，改为指向这里。
- `kb/known-issues.md`：删掉 KI-84，经过写进本次的 session 总结。
- `kb/next-up.md`：加一条"dev 下次真实撞到额度时核对"，见"测试与验证"。

### 实施步骤

- [x] 1. `packages/http`：上面列出的类型。单独提交，说明是为了额度等待；`pnpm typecheck` 通过。
- [x] 2. 测试数据：把 #85、#94、#95、#98 精简后存成 `apps/server/test/fixtures/usage-limit-hit.json`，去掉 prompt 原文和用量数字。
- [x] 3. 先写 Server 行为测试 `apps/server/test/usage-limit.test.ts`（见下表），全部失败。
- [x] 4. 改 Claude 适配层，并补 `test/agent-adapter.test.ts`。
- [x] 5. schema 加列和枚举，生成迁移，对 dev 库的拷贝演练；`test/migration.test.ts` 补一条"旧会话新列为 null"。
- [x] 6. 按上面的顺序改 ingest、activity-events、attention、categories、writes、launch、lifecycle、recovery、service、runtime、http，直到第 3 步的测试全部通过，原有测试不回退。
- [x] 7. 更新 `kb/docs/server-api.md`，提交 Server。
- [x] 8. Web：API client、labels、状态灯、关注、`UsageLimitPanel` 和三处接入、卡片、时间线、活动。
- [x] 9. 假 Server 和故事断言，截图验收，截图归档到 `tmp/2026-10-20-usage-limit/`。提交 Web。
- [x] 10. 其余文档：AGENTS.md、claude-code-behavior.md、known-issues、next-up。另写 session 总结，提交。
- [x] 11. 改了 Server 的会话逻辑，合并前按 `kb/docs/acceptance.md` 用 `pnpm stack` 对真实 claude 走一遍。确认这几项不受影响：普通回合、出错、打断、Dispatcher 重启恢复。撞额度本身无法按需触发，见下。

### 测试与验证

Server 行为测试（`usage-limit.test.ts`，用 `Clock` 推进时间，用 `emitMessage` 发 fixture 里的真实事件，`random` 固定为 0.5）：

| 验收 | 用例 |
|---|---|
| A1 | 发 #85、#94、#95：Issue 是 `usage_limited`，`errorText` 是原文；`turn_end` 的 outcome 是 `usage_limit`，带 `limit`。<br>没有 `api_error`、只有前缀的结果同样认出。<br>"组织没钱"前缀和普通 `is_error` 仍是 `error`。 |
| A1 | #94 不让会话变成工作中。<br>之后 #98 的空结果不结束等待，也不把关注换成 `turn_end`。 |
| A2 | 关注是 `usage_limit`，记了 `usage_limit` 活动。<br>先有 `turn_end` 关注、再撞额度时，换成 `usage_limit`。<br>有等待中的提问时仍是 `question`。 |
| A3 | `session.usageLimit` 的 `continueAt` 是 `resetsAt + 60 秒`，`phase` 是 `waiting`。 |
| A4 | 三种情况变为手动：`resetsAt` 在 25 小时后（`beyond_horizon`）；没有 `rejected` 观察（`reset_unknown`）；撞额度时设备保护暂停中（`halted`）。到点后 `checkUsageLimits` 不发命令。 |
| A5 | 推进到 `continueAt` 之前：不发命令。<br>推进到之后：发出 `session.send`，文本逐字等于原句，时间线 `origin` 是 `usage_limit_auto`，记了 `usage_limit_continued`。<br>回执成功后，Issue 是 running，关注清除。 |
| A6 | 进程不在（先发 `session.ended` shutdown）时，到点发 `session.start`，带 `resume` 和 `prompt` 原句。<br>Dispatcher 重启时不做空闲自动恢复，`session_interrupted` 活动不带 `notResumed`。 |
| A7 | 等待中重启 Server（新的 runtime 打开同一个库）：到点照常发。<br>设备离线时到点：不发，设备连上后下一轮发。<br>`continueAt` 已过很久（模拟睡眠）：下一轮立即发。 |
| A8 | 自动继续之后回合又撞额度：第 1、2 次按新的 `resetsAt` 再等，下限分别是 1 分钟和 5 分钟；第 3 次是 `rearm_cap`，不再发。 |
| A9 | 重置前调 `/continue`：立即发原句，`origin` 是 `usage_limit_manual`，等待记录清除。之后再撞额度，`rearms` 从 0 开始。<br>进程在与不在两种都测。 |
| A10 | `/auto-continue/cancel` 之后：`continueAt` 为 null，`manualReason` 是 `cancelled`，到点不发，`/continue` 仍可用。<br>再取消一次返回 409 `no_auto_continue`。 |
| A11 | 等待中分别发消息、重试、恢复、验收、取消 Issue、执行 plan：到点都不发。用户的消息原样送达。<br>用户的消息再撞额度：重新等待，`rearms` 为 0。 |
| A12 | 搁置后关注为 null，`usageLimit` 不变，到点照常发。<br>再撞额度时关注重新置位。 |
| A13 | 等待中收到保护暂停：变为手动 `halted`。解除后到点不发。`/continue` 返回 409 `claude_halted`。 |
| A15 | 自动和手动各测一遍：<br>`session.send` 失败、超时：Issue 是 `error`，关注是 `error`，等待清除，不重试；手动的接口返回原错误。<br>恢复命令失败：走 `finishLaunch` 的出错路径，结果相同。<br>认领之前的失败（设备离线、预检失败）：等待记录和 Issue 都不变；手动的返回错误，自动的下一轮再试。 |
| A16 | Codex 会话的错误结果不产生 `usage_limit`。<br>没有 `usageLimit` 的旧会话行为不变：现有测试全部通过。 |
| — | 自动继续与手动【继续】同时发生：只发一条，另一个返回 409 `continue_in_progress` 或被跳过。<br>`/continue` 在 Issue 不是 `usage_limited` 时返回 409 `not_usage_limited`。<br>对已被取代的会话返回 `session_superseded`。 |

**Web**：上面"Storybook"列出的每种状态各有一个故事，并写断言：

- 文案、按钮是否出现、可不可用。
- 【继续】【取消自动继续】调用的接口。
- 时间线说明行可以展开看原文（A3、A4、A9、A10、A12、A14）。

做法是截图验收，看故事。

**真实环境**：

- 没法按需让 claude 撞额度，强制代理也伪造不出 429（HTTPS 是隧道）。
- 所以真实的撞额度只能等它自然发生。实现合并后，在 `kb/next-up.md` 记一条：dev 下次真实撞到额度时，逐项核对 A1、A3、A5（或 A6）、A14，用 `pnpm session:inspect <会话> events --type rate_limit_event,result` 和时间线截图留证。结果写进本 plan 的 session 总结。
- 会话进程在时，发原句可以让 claude 接着做，这一点已有 #116 作证。

### 风险与待定

- **结果格式靠实测，不是 SDK 的契约**：`api_error`、`rate_limit_event` 的字段和"空结果"的形状都是 2.1.300 的实测。升级 Claude Code 后，要按 `kb/docs/claude-code-behavior.md` 用新的记录核对。字段变了会退化成"出错"，不会误发消息。
- **只有一份真实样本**：
  - 5 小时窗口的 `rejected` 事件在结果之前到达，这一点只验证过一次。
  - 7 天窗口、Opus/Sonnet 分窗口（`seven_day_opus` 等）的形状没见过。
  - 如果 `rejected` 观察没到，就显示"不知道重置时间，需要手动继续"。这样是安全的，但用户要自己点。
- **会话在等待期间自己起回合**：只见过额度期间的空结果。如果 claude 在重置后被后台任务唤醒、自己接着做了，`turnActive` 会结束等待，这符合预期。如果被唤醒的回合又撞额度，那一次算新的等待，`rearms` 为 0。
- **`send` 遇到 `session_not_found`**（库里以为进程在，实际已经没了）：会走"失败转出错"，不会自动改走恢复。等 Dispatcher 的 hello 核对之后，用户可以手动恢复。这种情况很少，不特殊处理。
- **多个会话同时到点**：都在同一条设备队列里，一个一个发。额度是账号共享的，一起继续可能很快又一起撞额度，这时由再等的上限兜底。"设备级的额度提示"不在这次范围内。
- **Server 停机时间超过 `continueAt`**：重启后的第一轮就会发，与睡眠相同。PRD 已确认，睡过头也照样继续。
