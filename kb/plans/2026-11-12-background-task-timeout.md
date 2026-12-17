---
created: 2026-11-12
tags:
  - server
  - dispatcher
  - claude
  - background-tasks
  - reporter
---

# 回合结束后还挂着的后台任务：孤儿命令立即停，正常任务最多等 20 分钟

## PRD

### 背景

Claude 常把耗时的工作放到后台（后台命令、后台子 agent），自己先结束回合；任务完成后，它不等人就开始下一个回合接着做。这是正常做法。Vibench 在后台任务结束之前把会话当作"在工作"：页面显示 Agent 在工作，不启动 Reporter，也不提醒用户。

问题出在后台任务不会结束的时候。live #55 的 run 会话（2026-11-11）：

- 22:46 回合 3 结束，走查子 agent 在后台跑了 29 分钟，完成后 Claude 自己开始回合 4。23:23 回合 4 结束，`test:hosted` 在后台跑了 7 分钟，完成后自己开始回合 5。这两次都是正常的等待。
- 走查子 agent 写报告的一条命令卡住，被 Claude Code 移到后台。子 agent 交完结论就结束了，没有停掉它。这条命令的结果只会交给已经结束的子 agent，没有人在等它，是孤儿。
- 23:30 回合 5 正常结束，Agent 已经给出完整的总结，但孤儿命令还挂着，Issue 一直显示在工作，没有回报，也没有提醒用户。
- 30 分钟后 Claude Code 自己杀掉了这条命令，唤醒了那个子 agent，正好撞上额度用完，又引出一个额度回合。Issue 最后停在出错。

用户不应该去处理这种情况，应当由系统处理。

### 目标

Issue 不再因为后台任务一直停在"在工作"：孤儿命令在主回合结束后立即停掉；正常的后台任务最多等 20 分钟，超时就停掉，让 Agent 收尾，再交给用户决定。

### 功能与交互

#### 1. 孤儿命令：发现就停

- **孤儿命令**：属于子 agent、而那个子 agent 已经结束的后台任务。它的结果没有人接收。
- **什么时候停**：主回合结束时，后台任务里有孤儿就立即停掉。主回合已经结束、空闲时某个子 agent 才结束的，它留下的后台任务在那时停掉。主回合进行中不停：子 agent 可能故意留下一个服务给主 agent 用。
- **用户看到的**：会话时间线上记一行，写明停掉了哪条后台任务、因为它属于已经结束的子 agent。不给 Agent 发消息，不提醒用户。
- **之后**：停完以后没有别的后台任务，就和普通的回合结束一样：启动 Reporter 回报，按 Issue 的设置进入后续环节。还有正常的后台任务，就按下一节计时。

#### 2. 正常的后台任务：最多等 20 分钟

- **计时**：主回合结束、还有后台任务时开始计时。20 分钟内后台任务完成、Claude 自己开始了新回合，这次计时作废；新回合结束时如果又留下后台任务，重新计时。
- **到时间**：停掉这条会话全部的后台任务，然后给会话发一条固定的英文短消息，告诉 Agent：后台任务在回合结束后等了太久，已被停止，请查看当前状态，尽快结束本回合。时间线上显示这条消息，标明是 Server 代发的，并记一行停掉了哪些后台任务。
- **Agent 收尾之后**：Agent 处理完、这一回合结束时，Reporter 照常回报，但这一轮**不自动进入**验收、Code Review 等后续环节。Issue 进入"待你处理"，原因写明"后台任务超时被停止"，并列出被停掉的任务，照常发提醒通知。用户看完 Agent 的说明后自己决定下一步：发消息让它继续、重跑，或者手动开始验收。
- **这一轮之后**：用户之后发消息、恢复等操作开始的回合，按普通规则处理，不再受这次超时影响。

#### 3. 时限可以改

20 分钟是默认值，可以在 Server 的配置里改，不提供设置界面。

#### 4. 不计时的情况

- 会话在等额度、Claude 保护暂停、设备离线时不计时；恢复以后从恢复的时刻重新开始计 20 分钟。
- Server 重启后，从回合结束的时间接着算，不从头算。
- 会话正等着用户回答提问或审阅 plan 时，不计时，也不停后台任务。
- 只处理 Claude 的会话。Codex 没有这种跨回合的后台任务。

#### 5. 页面

等待期间页面照旧显示"在工作"，不新增显示，不列出后台任务，也不提供手动停止的按钮。

### 不做的事

- 不在页面上显示后台任务列表或手动停止按钮。
- 不在 Agent 的提示词里教它怎样用后台任务、别用 heredoc。
- 不按任务类型（命令、子 agent）给不同的时限。
- 不处理 Codex。
- 主回合进行中不停任何后台任务，包括孤儿。

### 验收标准

- [x] 主回合结束时还挂着一条孤儿命令：它被立即停掉，时间线有一行说明；Agent 不收到消息；没有别的后台任务时，Reporter 照常回报，Issue 按设置进入后续环节。
- [x] 主回合空闲时一个后台子 agent 结束，留下一条还在运行的命令：这条命令被立即停掉，之后同上一条。
- [x] 主回合进行中有孤儿命令：不被停掉，直到主回合结束。
- [x] 回合结束后后台任务在 20 分钟内完成：不停任何任务，不发消息，Claude 自己开始的新回合照常进行。
- [x] 回合结束后后台任务超过 20 分钟：任务被停掉；会话收到那条固定消息，时间线标明是 Server 代发；Agent 回合结束后 Reporter 回报，但不自动进入验收或 Code Review；Issue 进入"待你处理"，原因是后台任务超时被停止，列出被停的任务；收到提醒通知。
- [x] 超时处理之后用户发消息：新回合按普通规则处理，结束后可以照常自动进入后续环节。
- [x] 把配置里的时限改成别的值：按新值计时。
- [x] 会话在等额度、保护暂停或设备离线：不停任务、不发消息；恢复后重新计时。
- [x] Server 在计时中途重启：重启后按回合结束的时间接着算，到时间照样处理。
- [x] 会话在等用户回答提问或审阅 plan：不停后台任务。
- [x] Codex 会话的行为不变。

## Tech Design

### 现状

- **只存任务数**：`apps/server/src/agents/claude/view.ts` 的 `backgroundTaskCount`（约 225 行）只从 `system/background_tasks_changed` 取不含 `ambient` 的任务数，写进 `sessions.backgroundTasks`。`task_started`、`task_notification`、`task_updated` 和子 agent 消息的 `parent_tool_use_id` 都没人解析，但原样存在 `session_events.payload` 里（Dispatcher 不过滤 SDK 消息）。按事件回读的先例是 `domain/sessions/agent-plans.ts`。
- **回合结束时还有后台任务，什么都不排**：`activity-events.ts` 的 `completed` 分支只在 `backgroundTasks === 0` 时调 `afterIdleTurn`（`reporter.ts`），所以不回报、不置 `turn_end`，只记 `agent_reply` 活动；`views.ts` 的 `busy` 一直为真。直到某条 `background_tasks_changed` 让任务数从非零变零，`activity-events.ts` 末尾给出 `idleSince`，`SessionService.scheduleIdleCheck`（`service.ts`，10 秒、只在内存）复查后再走 `afterIdleTurn`。复查要求 `lastSeq` 没变、仍空闲、没有关注。
- **Reporter 的范围是"最近一个回合"**：`reporter.ts` 的 `turnHasTools` 和 `prompt-inputs.ts` 的 `completedTurn` 都取最近两条 `turn_end` 之间的条目。中间因后台任务没有结算的回合，它们的工作不在下一次回报的范围里。
- **结论到后续环节**：`reports.ts` 的 `applyReport` 在约 161 行用 `report-decision.ts` 的 `decide()` 算出 outcome（verdict、`plan`、`turn_end`、`followUp: review / acceptance`、`development_done` 等），在约 171 行置关注、172 行存 `session_reports.outcome` 和 `followUp`、177 行返回 `followUp`；`ReporterService.sideChanged` 再交给 `SessionService.startFollowUp`。没有工具调用的回合（`afterIdleTurn` 直接 `turn_end`）和 Reporter 最终失败（`reporter.ts` 约 247 行）不经过 `applyReport`。重启后 `followUpAt IS NULL` 的 follow-up 会被重新拉起。
- **代发消息**：额度继续（`service.ts` 的 `continueAfterLimit`）走私有的 `send()`：同一事务写带 `origin` 的 `user_message`、`turnActive = true`，再发 `session.send`；进程在时 Dispatcher 允许回合中途送入。`MessageOrigin` 在 `packages/http/src/sessions.ts`，`turn-key.ts` 的 `CONTINUES_TURN` 要求每个 origin 都归类，`launch.ts` 的 `inputAction` 把 origin 映射到清关注的动作。
- **定时检查**：额度轮询是 `SessionService.startUsageLimitTicks` 的 `setInterval`（默认 30 秒，测试用 `usageLimit.tickMs: 0` 手动驱动），在 `runtime.ts` 的 `listen()` 里启动、`close()` 里停。
- **关注**：`ATTENTION_REASONS`（`db/schema.ts`）、`PRIORITY` 和 `ACTIONS`（`domain/attention.ts`）；`raiseAttention` 只给 `resume_needed` 存 note；Web Push 在 `domain/push.ts` 的 `consider` / `noticeFor`，note 只对 `resume_needed` 发，而且尺寸循环不截 note。Web 的 `apps/web/src/lib/attention.ts` 里 `attentionTasks`、`DEFAULT_REASON_CATEGORY` 是穷举表，`attentionNote()` 对不认识的 note 原样显示。
- **协议**：会话命令只有 start / send / interrupt / answer / stop（`packages/protocol/src/commands.ts`），`PROTOCOL_VERSION = 15`（`common.ts`）。Dispatcher 的 `SdkSession`（`apps/dispatcher/src/agents/claude/sdk-driver.ts`）持有 SDK 的 `Query`，SDK 0.3.283 有 `Query.stopTask(taskId)`，成功后发出 `status: 'stopped'` 的 `task_notification`。Dispatcher 没有设 `perTaskStopAffordance`，所以现在的打断会连后台任务一起杀掉。Codex 没有后台任务的概念。
- **#55 的数据核对过**：孤儿命令 `bae4yf4si` 的 `task_started` 带 `owned_by_subagent: true` 和 `tool_use_id`；发出这个 tool_use 的子 agent 消息带 `parent_tool_use_id`，正是走查子 agent（任务 `a749d…`）那次 Agent 调用的 id；这个任务早在 `task_notification` 里报了 `completed`。所以能从事件里认出孤儿。

### 方案

Server 在主回合结束、会话空闲、还有后台任务时，按事件算出每条后台任务和它是不是孤儿：孤儿立即经新的协议命令 `session.stop_task` 停掉；其余任务从回合结束起计时，到时限先代发一条消息、再停掉全部后台任务，并在会话上记下"后台任务超时被停止"。记下之后，这条会话的回合结算一律不自动推进，改置新关注 `background_stopped`，直到用户对这条会话有新的输入。

关键决策：

1. **任务归属按需从事件算，不新增任务表**。只在要判断时（回合结束、任务列表变化后、定时检查）读这条会话的少量 `task_*` 事件和几条子 agent 消息，写成纯函数，用 #55 的事件做测试数据。否决：每个事件增量维护任务表，要在 `deriveView` 里跨事件查找，改动面大，又和已存的原始事件重复。
2. **孤儿的判定从任务往上追，祖先里有仍在运行的后台任务就不算孤儿**。子 agent 里再开前台子 agent 的情况，宁可当成正常任务交给 20 分钟时限，不误杀。
3. **主回合空闲时才停**。回合进行中不停，包括孤儿。任务列表变化后等 10 秒再判断：Claude 在后台子 agent 结束后约 2 秒会自己开新回合（行为 D4），这段时间里停任务可能撞上它。
4. **计时起点存在会话上（`backgroundWaitSince`）**。Server 重启后接着算；在等额度、保护暂停、设备离线、等用户回答提问或审阅 plan 时，定时检查把它推到当前时刻，所以这些情况结束后重新计满时限。否决：只放在内存里，重启就丢；从 `turn_end` 条目反推，做不到"恢复后重新计时"。
5. **超时先发消息、再停任务**。消息先把回合变成进行中，停任务引出的 `task_notification` 会落在这个回合里，不会触发 10 秒空闲复查、抢先开始回报。否决：先停再发，可能在消息到达前就按旧回合开了 Reporter，或者 Claude 先自己开一个回合。
6. **"不自动推进"挂在会话记录上，用户输入才解除**（`backgroundStop`）。只看一轮会漏：Claude 收到消息后可能连着开好几个回合（迟到的任务通知），第二个回合的结算会照常推进。记录存着被停的任务，也拿来生成关注的 note。
7. **在结算点统一改写**：`applyReport` 的 outcome、`afterIdleTurn` 的 `turn_end`、Reporter 最终失败的 `turn_end`，在记录存在时都换成 `background_stopped`。报告本身照存，事实不丢；`followUp` 存为空，重启不会被拉起。合并会话除外：合并结算看 git，不受影响，照常 `merge_*`。
8. **Reporter 的范围跨过没结算的回合**。回合以 `completed` 结束、当时还有后台任务时，给这条 `turn_end` 条目标上 `backgroundPending: true`；`turnHasTools` 和 `completedTurn` 往前找起点时跳过带这个标记的 `turn_end`。不这样做，停掉孤儿后 Claude 被任务通知唤醒、跑一个没有工具调用的回合，结算就成了 `turn_end`，开发结论和自动验收都会丢，PRD 里的"照常回报、进入后续环节"做不到。这也会让平常"后台跑测试、回来接着做"的多回合工作一起回报，这正是想要的。旧条目没有标记，按原来的边界处理。
9. **不设 `perTaskStopAffordance`**。设了会改变打断的语义（打断不再杀后台子 agent），和本次无关；`stopTask` 是独立的控制请求，不依赖它。
10. **协议升到 16**。按 `kb/docs/dispatcher-protocol.md` 的规则，新增命令就要升版本；旧 Dispatcher 收到未知命令只会回 `invalid_command`，但仍按规则升。

### 数据变动

- `sessions` 加两列（迁移按 `apps/server/AGENTS.md`「迁移」）：
  - `backgroundWaitSince text`：这一次"回合结束后等后台任务"的计时起点，没在等时为 null。
  - `backgroundStop text`（JSON）：`{ at: string; tasks: { taskId: string; description: string }[] }`，超时停止后、用户下一次输入前存在。
  - 旧数据都是 null，不回填。
- `turn_end` 条目的 data 可带 `backgroundPending: true`（`ItemData` 和 `packages/http` 的条目类型都加这个可选字段）。
- 新条目种类 `background_stopped`：`{ kind: 'background_stopped'; reason: 'orphan' | 'timeout'; tasks: { taskId: string; description: string }[] }`。它和中断一样不算回合内容：孤儿那一行落在 `turn_end` 之后，算内容就会在页面上单独成一个空回合。
- 新关注原因 `background_stopped`，note 是被停任务的描述，用"；"连接，总长截到 300 字。`attentionNote` 的类型从 `RESUME_NEEDED_NOTES` 放宽到也能存这段文字。
- 新 `MessageOrigin`：`background_timeout`。
- 配置：`VIBENCH_BACKGROUND_TIMEOUT_MINUTES`，正整数，默认 20 → `config.backgroundTimeoutMs`。
- 接口改了（关注原因、条目种类、origin、`turn_end` 字段）：`API_VERSION` 38 → 39（38 已被「关注带回报」用掉），更新 `apps/server/src/http/api-contract.ts`，在根目录 `pnpm api:contract --record --base HEAD`。
- 协议：`PROTOCOL_VERSION` 15 → 16。

### 逻辑变动

**packages/protocol**（先改示例消息和测试）
- `fixtures/valid/command.session.stop_task.json`（`{ sessionId, taskId }`）、`result.session.stop_task.json`（空 payload）、一条 `session_not_found` 的失败结果；`fixtures/invalid/command.session.stop_task.missing-task.json`。
- `commands.ts`：`sessionStopTaskPayload = z.object({ sessionId: idSchema, taskId: z.string().min(1) })`，加进 `commandSchema`、`COMMAND_NAMES`、`successResultSchema`（空结果）。
- `common.ts`：`PROTOCOL_VERSION = 16`，变更注释；hello、welcome 示例的版本号、`protocol.test.ts` 的断言；`pnpm gen:schema`。
- `kb/docs/dispatcher-protocol.md`：命令表加一行，加"协议 v16"小节。

**apps/dispatcher**
- `agents/interface.ts`：`AgentSession` 加 `stopTask(taskId: string): Promise<void>`。
- `agents/claude/sdk-driver.ts`：`SdkSession.stopTask` 调 `this.query.stopTask(taskId)`；会话已关闭时抛 `session_not_found`。
- Codex driver：抛 `CommandError('capability_unavailable', …)`。
- `session-manager.ts`：`stopTask(payload)` → `agentOf(id).stopTask(taskId)`。
- `dispatcher.ts` 的 `execute` 加 `case 'session.stop_task'`，不受 Claude 保护拦截（停止只会减少工作）。
- 测试替身：`test/support/fake-sdk.ts` 加 `stopTask` 并记录调用，`fake-driver.ts` 加方法和计数。

**apps/server：Claude 的后台任务**
- 新文件 `src/agents/claude/background-tasks.ts`：`backgroundTasksOf(tx, sessionId): BackgroundTask[]`，`BackgroundTask = { taskId, type, description, orphan }`。
  1. 取最近一条 `system/background_tasks_changed`，去掉 `ambient`，得到当前任务。
  2. 对每条任务取它的 `system/task_started`（按 `task_id`），拿 `tool_use_id`、`owned_by_subagent`。不是子 agent 的就不是孤儿。
  3. 是子 agent 的：找出含这个 tool_use id 的 assistant 事件，读它的 `parent_tool_use_id` 得到 P。当前任务里有哪条任务的 `task_started.tool_use_id === P`，就有活着的主人，不算孤儿；否则再找发出 P 的消息、取它的 `parent_tool_use_id`，一直追到主线程（为 null）。整条链上都没有活着的后台任务才算孤儿。找不到 `task_started` 或消息的，一律不算孤儿。
  - 查询都限定在这条会话（`session_events` 主键前缀），用 `json_extract` 按 `subtype` 过滤，tool_use id 用 `payload LIKE '%"<id>"%'` 再解析确认。
- `AgentAdapter`（`src/agents/interface.ts`）加可选的 `backgroundTasks?(tx, sessionId)`；Claude 适配器挂上面的函数，Codex 不实现，按无任务处理。

**apps/server：计时与结算**
- `ingest.ts` 写会话行时：
  - 插入 `outcome: 'completed'` 的 `turn_end` 条目、而更新后的 `backgroundTasks > 0` 时，给条目加 `backgroundPending: true`，设 `backgroundWaitSince = 事件时间`，并返回 `backgroundDue`。
  - `turnActive` 变真、`backgroundTasks` 归零或会话结束时，把 `backgroundWaitSince` 清空（`lifecycle.ts`、`launch.ts`、`recovery.ts` 里清零 `backgroundTasks` 的地方一起清）。
  - 空闲时 `background_tasks_changed` 改变了任务列表、仍有任务，也返回 `backgroundDue`。
- 新文件 `src/domain/sessions/background-watch.ts`，放纯判断：`backgroundActions(tx, now, timeoutMs)`。范围是主会话（未被取代）、`role = 'coding'`、Issue 未结束、`status = 'running'`、`turnActive = false`、`backgroundTasks > 0`、`backgroundWaitSince` 非空的会话。对每条：
  - 闸门关着时（`usageLimit.phase === 'waiting'`、`claudeIsBlocked`、`!gateway.isOnline`、`waitingForSessions` 有提问或 plan）：只把 `backgroundWaitSince` 推到 now，不做别的。
  - 有孤儿：返回 `{ kind: 'orphan', tasks }`。
  - 没有孤儿，且 `now - backgroundWaitSince >= timeoutMs`：返回 `{ kind: 'timeout', tasks: 全部 }`。
- `SessionService`：
  - `checkBackgroundTasks()`：执行上面的动作，按设备串行（复用 `recovery.enqueue`），同一会话在途时跳过。
  - 孤儿：逐条发 `session.stop_task`；成功的写一条 `background_stopped`（`reason: 'orphan'`）条目。停完任务数归零后，走现有的"任务数变零 → 10 秒复查 → `afterIdleTurn`"。失败只记日志，下一轮重试；同一任务在内存里最多试 3 次。
  - 超时：先写 `backgroundStop`、清空 `backgroundWaitSince`，再 `send(session, <代发消息>, 'background_timeout')`；送到后才写 `background_stopped` 条目（`reason: 'timeout'`），因为推送出去的条目撤不回。发送返回 `dispatcher_offline` 或 `claude_halted`（确定没送出）时撤回记录，下一轮再来；不确定送没送到的失败不重发，照样停任务。然后逐条 `session.stop_task`。
  - `startBackgroundTicks()`：`setInterval(checkBackgroundTasks, tickMs)`，默认 30 秒、`.unref()`，在 `runtime.ts` 的 `listen()` 里启动、`close()` 里停；`RuntimeOptions` 加 `background?: { tickMs }`，测试用 0 手动驱动。`handleEvent` 收到 `backgroundDue` 时，另排一次 10 秒后的 `checkBackgroundTasks`（同 `scheduleIdleCheck` 的写法，只在内存）。
- `send()`：`origin === 'background_timeout'` 时不 `endWait`、不调 `clearAttentionAfterInput`，也不清 `backgroundStop`。
- **解除 `backgroundStop`**：用户对这条会话的输入成功时清掉，包括发消息、回答、发回 plan、手动继续、恢复、重试、新建会话、执行 plan、合并。实现时以 `clearAttentionAfterInput` 的调用方和 `attention.ts` 的 `ACTIONS` 为清单；Server 代发的 `auto_resume`、`usage_limit_auto`、`background_timeout` 不清。
- **结算改写**（`backgroundStop` 存在、会话不是合并会话时）：
  - `reports.ts` 的 `applyReport`：`decide()` 的结果换成 `{ attention: 'background_stopped' }`（verdict 也换，报告照存），`followUp` 存 null。
  - `reporter.ts` 的 `afterIdleTurn`（无工具的回合）和 Reporter 最终失败处：`turn_end` 换成 `background_stopped`。
  - 关注锚定本回合的 `agent_reply`，note 由 `backgroundStop.tasks` 生成。
- `reporter.ts` 的 `turnHasTools` 和 `prompt-inputs.ts` 的 `completedTurn`：起点改成"往前第一条不带 `backgroundPending` 的 `turn_end`"，两处共用一个取边界的函数。

**apps/server：关注、推送、文字**
- `db/schema.ts` 的 `ATTENTION_REASONS` 加 `background_stopped`；`attention.ts` 的 `PRIORITY` 设 1（与 `development_done` 同档），`ACTIONS` 是发消息、恢复、重试、新建会话；`raiseAttention` 允许这个原因存 note。
- `push.ts` 的 `noticeFor`：这个原因带 note，发送前截断到 300 字。
- `@vibench/prompts` 的 `composeReply({ kind: 'background_timeout', minutes, tasks })`（零件在 `blocks/background.ts`；发给 Agent 的文字只放在这个包里）生成固定英文消息，例如：

  ```
  These background tasks were still running {minutes} minutes after your turn ended, so Vibench stopped them:
  - {description}
  Check the current state, then end this turn soon.
  ```
- `send()` 用 `SERVER_MADE` 集合认出 Server 代发的 origin（`turn-key.ts` 的 `CONTINUES_TURN` 已删除）；`launch.ts` 的 `inputAction` 不会为它调用（见上）。
- `config.ts`：`VIBENCH_BACKGROUND_TIMEOUT_MINUTES: integer(20)` → `backgroundTimeoutMs`，经 `runtime.ts` 传给 `SessionService`。

**packages/http 与 apps/web**
- `packages/http`：`AttentionReason`、`MessageOrigin`、新条目类型、`turn_end` 的可选字段。
- `apps/web/src/lib/attention.ts`：`attentionTasks`、`DEFAULT_REASON_CATEGORY` 加一项，标题「后台任务超时被停止」，详情显示 note；`PendingAction.tsx` 走默认分支显示 note。
- 会话时间线：`background_stopped` 条目显示成一行系统说明（样式同"已中断"那类），孤儿写「停掉了已结束的子 agent 留下的后台任务：…」，超时写「后台任务在回合结束后等了 N 分钟，已停止：…」。代发消息按现有的 origin 标注显示。
- Storybook 的 FakeServer、`apps/e2e/src/types.ts` 的原因清单、列举原因的测试同步加上。

**文档**
- `kb/docs/server-api.md`：「需要关注」表加 `background_stopped`；回合结束与 Reporter 的段落写明后台任务的处理和回报范围；`Session` 字段。
- `kb/docs/agent-messages.md`：「Server 代发的整条消息」加一行 `background_timeout`。
- `kb/docs/claude-code-behavior.md` D 节：新行为 D5（`stopTask` 之后的消息顺序，被停任务的主人是否会被唤醒）、D6（`task_started.owned_by_subagent`、`tool_use_id` 与子 agent 消息 `parent_tool_use_id` 的对应），写明由哪个测试守着。
- `kb/docs/glossary.md`：关注原因和条目种类。
- `kb/docs/dispatcher-protocol.md`：见上。
- `kb/docs/acceptance-steps.md`：新走查「回合结束后的后台任务」（见下）。
- `kb/known-issues.md`：完成后删掉 KI-110，经过记到 session 总结。

### 实施步骤

- [x] 1. 先用真实 claude 确认 SDK 行为（`apps/dispatcher/test/sdk-driver.real.test.ts`，`VIBENCH_REAL_CLAUDE=1`）：`stopTask` 停后台命令、停后台子 agent 后的消息顺序；停掉孤儿命令后，它的主人子 agent 和主线程会不会被唤醒；不存在的 task id 返回什么。结果写进 `claude-code-behavior.md` D5、D6。和设计不符就先回来改这份 Tech Design。
- [x] 2. 协议：示例消息和测试 → zod → `pnpm gen:schema`，`PROTOCOL_VERSION` 16，协议文档。根目录配置和 `packages/protocol` 的改动单独提交。
- [x] 3. Dispatcher：`stopTask` 从 SessionManager 到 SdkSession，Codex 返回 `capability_unavailable`，单元测试。
- [x] 4. Server：`backgroundTasksOf` 及其单元测试（用 #55 的事件做测试数据：孤儿、活着的主人、主线程任务、嵌套子 agent）。
- [x] 5. Server：迁移两列、`turn_end` 的 `backgroundPending`、计时起点的设置和清除、Reporter 范围改用新边界，测试。
- [x] 6. Server：`background-watch.ts`、`checkBackgroundTasks`、定时器和 10 秒的附加检查，孤儿路径，测试。
- [x] 7. Server：超时路径（代发消息、停任务、`backgroundStop`）、结算改写、解除点、配置项，测试。
- [x] 8. `packages/http`、关注与推送、Web 的显示，`API_VERSION` 39 和接口指纹（`packages/http` 的改动单独提交），Web 测试。
- [x] 9. 文档（见上）和 `acceptance-steps.md` 的新走查。
- [x] 10. 收尾：根目录 `pnpm test`、`pnpm typecheck`；改了 Web 的 attention 和时间线，跑 `pnpm test:stories`、`pnpm test:hosted --changed`；按下面的走查对着真实 claude 验一遍。

### 测试与验证

单元测试（Server 用 FakeDispatcher 发 `task_started`、`background_tasks_changed`、子 agent 消息和 `result` 组成的事件序列，`background.tickMs: 0` 加假时钟手动驱动）：

| 验收标准 | 测试 |
|---|---|
| 回合结束时有孤儿命令：被停、有时间线说明、不发消息，之后 Reporter 照常回报并按设置推进 | 主回合结束后 `checkBackgroundTasks` 发出 `session.stop_task`（只停孤儿），写 `background_stopped`（orphan）条目，没有 `session.send`；模拟 `task_notification` stopped 和空任务列表后，10 秒复查启动 Reporter；回报 `development: done` 时照常开验收 |
| 空闲时子 agent 结束，留下的命令被停 | 主回合结束时子 agent 还在跑（不是孤儿，不停），之后任务列表只剩它的命令 → `backgroundDue` → 检查时停掉 |
| 回合进行中的孤儿不停 | `turnActive` 时检查不发命令 |
| 20 分钟内完成不打扰 | 时钟拨到 19 分钟，任务列表变空、新回合开始：没有停止命令、没有消息，`backgroundWaitSince` 清空 |
| 超时：停任务、代发消息、不推进、置关注、推送 | 拨到 20 分钟：先 `session.send`（origin `background_timeout`，正文逐字等于模板），再对每条任务 `session.stop_task`；下一回合回报 `development: done` 时不开验收，关注是 `background_stopped`，note 列出任务，`session_reports.followUp` 为 null；推送带 note；Claude 又自己开一个回合并结束，仍然不推进 |
| 超时后用户发消息恢复常规 | 用户 `POST /messages` 后 `backgroundStop` 清空，下一回合回报照常开验收 |
| 时限可配置 | `startTestServer({ backgroundTimeoutMs: 60_000 })` 下 1 分钟就触发 |
| 等额度、保护暂停、离线不计时，恢复后重新计时 | 每种闸门下拨过时限：无命令，`backgroundWaitSince` 被推到当前时刻；闸门打开后要再满时限才触发 |
| 重启后接着算 | 换同一个库重启 Server，拨到回合结束 + 20 分钟，第一次检查就触发 |
| 等提问或 plan 时不停 | 有待回答的提问时拨过时限：无命令 |
| Codex 不变 | Codex 会话没有 `backgroundTasks`，检查不涉及；Dispatcher 的 Codex `stopTask` 返回 `capability_unavailable` |
| Reporter 范围跨过未结算回合 | 回合 1 有工具调用、结束时有后台任务（`backgroundPending`），回合 2 没有工具：`turnHasTools` 为真，`completedTurn` 含回合 1 的工具和回复 |

另有：`backgroundTasksOf` 用 #55 的真实事件片段断言 `bae4yf4si` 是孤儿；协议的示例消息测试；Dispatcher 的 SessionManager 和 SdkDriver 测试；Web 的 attention 映射测试。

真实走查（`pnpm stack`，按 `kb/docs/acceptance-steps.md`；Server 的 `VIBENCH_BACKGROUND_TIMEOUT_MINUTES=1`，实现时确认 stack 怎样传这个变量）：

- 回归：第 5、6 步（回合进行中、回合结束）、第 9 步（工作中重启 Dispatcher：协议升级后重新连上、自动恢复）。
- 新走查「回合结束后的后台任务」：
  - ① 孤儿：让 Claude 开一个后台子 agent，子 agent 用后台方式运行 `sleep 3600` 后立即结束，主回合随后结束。约 10 秒内这条 sleep 被停，时间线有说明，Reporter 回报，按设置开验收。
  - ② 正常、未超时：后台 `sleep 20`，回合结束；20 秒后 Claude 自己接着做，没有停止和消息。
  - ③ 超时：后台 `sleep 600`，回合结束；1 分钟后时间线出现停止说明和代发消息，Agent 收尾，回报后不开验收，「待你处理」显示「后台任务超时被停止」和任务描述，收到通知；再发一条消息，之后的回报照常推进。
  - 用 `stack check-transcripts` 核对 claude 收到的代发消息与模板逐字相同。

### 风险与待定

- **`stopTask` 的实际行为没实测过**：消息顺序、对不存在的 task id 的回应、停掉孤儿后它的主人子 agent 是否被唤醒（#55 里 Claude Code 自己杀掉孤儿时唤醒了它，而且多花了一次 API 调用）。第 1 步先验证；不符就改设计。
- **任务通知唤醒主人子 agent 会多一个回合**：孤儿被停后，Claude 可能跑一个只说"那条命令被停了"的回合。靠 Reporter 范围跨过 `backgroundPending` 的回合来保住结论；结论是否仍准确，要在走查 ① 里看 Reporter 的回报。
- **20 分钟会停掉合理的长任务**：#55 里正常的走查子 agent 跑了 29 分钟，按 20 分钟会被停掉，交给 Agent 自己处理。真跑长任务的项目可以调大配置。
- **协议升到 16**：dev 的 Dispatcher 收到 4426 后退出，要 `process-compose process start dispatcher`；live 部署会停掉 Dispatcher、结束正在进行的会话，部署前要问用户。子设备要升级 Dispatcher。
- **找归属用 `LIKE` 扫这条会话的事件**：只在有后台任务、空闲时每 30 秒一次，几千条事件的会话可以接受；以后慢了再加索引或增量记录。
- **只处理主会话**：被取代的旧会话里挂着的后台任务不处理，它们仍会让主分支保持占用（`main-branch.ts`）。这种情况少见，出现了再说。
