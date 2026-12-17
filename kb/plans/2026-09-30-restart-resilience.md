---
created: 2026-09-30
tags:
  - resilience
  - dispatcher
  - server
  - protocol
  - e2e
  - web
  - plan
---

# 任务说明：Server 重启、Dispatcher 重启后会话不丢、自动接上

> 执行者：两个 agent 在当前 checkout 的 master 上工作，不开 worktree，不开分支。
> - `restart-dispatcher`：协议的改动（先做，单独提交）、Dispatcher 的事件落盘和重启后的 hello、对着真实 claude 的测试 T1、联调场景 S15，以及 `pnpm stack` 的 `server kill` / `server start`。
> - `restart-server`：Server 启动时的收尾、自动恢复、事件入库的两处补充、迁移、Web 的三个小状态和故事、联调场景 S14、S13 的改写、最后的验收走查。
>
> 写这份说明的是统筹会话（Fable）。标明"用户决定"的是用户 2026-09-30 定的，其余是我定的；你有依据认为我定错了，照你认为对的做，并在会话总结里写明。
>
> 开始前阅读：`AGENTS.md`；`kb/docs/dispatcher-protocol.md`（全文，特别是「顺序与不丢失」「Dispatcher 重启」「会话的一生」）；`apps/server/README.md`「会话」「启动的结果」「出错但进程还在」；`kb/docs/claude-code-behavior.md` 的 F 组；`kb/known-issues.md` 里「协议：Dispatcher 重启前未上报的事件会丢失」「Dispatcher：未确认事件的缓冲没有上限」「Server：回答提问的几处简化」。
> - Dispatcher 另读：`apps/dispatcher/AGENTS.md`（编译成二进制后 `import.meta.dirname` 不可用，涉及文件路径的改动要编译后验证）；改协议前读 AGENTS.md「改协议先改示例消息」。
> - Server 另读：`kb/plans/2026-09-30-plan-review.md`「已经定下的事」「迁移」（一个 Issue 多条会话、`session_superseded`，见下面「与 Plan 审阅的关系」）；写联调场景前读 `apps/e2e/README.md`；改 Web 前读 `kb/docs/storybook.md`。

## 背景

2026-09-30 对"issue 进行中时 Server 或 Dispatcher 重启"做了一次分析。结论分两种情况：

- **只有 Server 重启，Dispatcher 和 claude 一直活着。** 协议已经能应付：Dispatcher 把未确认的事件留在内存里，重连后按 `welcome` 里的 `ackedSeq` 重发，Server 按 seq 去重，时间线、提问、最终态都能补齐。两处缺口：Server 挂掉时正在等答复的命令没人收尾（发送中的消息永远显示"发送中"；回答提问的命令可能已经送到 claude，Server 却仍当它等待中）；没有"真的杀掉 Server 再启动"的联调场景，只有 SIGSTOP 和切断中继。
- **Dispatcher 重启。** claude 是 Dispatcher 用 Agent SDK 启动的子进程，Dispatcher 一退出 claude 就没了：正常退出时 Dispatcher 主动结束每个 claude；被 SIGKILL 时 claude 的标准输入关闭后自己退出（e2e S13 验证过不残留）。所以**不存在"中断期间会话继续进展"这回事，也不存在重启后接回原进程的 stdout/stdin 这回事**。恢复永远是用 claude 的会话 ID 起一个新进程（`--resume`，F1），上下文来自 claude 自己保存的会话记录。会丢的是重启前最后一段：SIGTERM 时是 5 秒内没被确认的事件，SIGKILL 时是内存里全部未确认的事件。重启后会话显示"已中断"，要用户点"恢复会话"，PRD 第 7 节的"会话自动恢复"没有做。

这份计划把两种情况的缺口一起补上。分析的原文在统筹会话里，要点已写进上面两段。

## 目标

做完之后，对着 dev 组能做到：

1. **Dispatcher 被 `kill -9`，再启动**：重启前 claude 输出的每一条消息都在时间线上（只差被杀那一瞬间还没写下的），会话先显示"已中断"，随即自动恢复；被杀时 claude 正在工作的，恢复后自动收到一条"继续"的消息接着干；被杀时 claude 在等提问的，提问卡片原样留着、照常可以回答，回答以一条消息的形式送到恢复后的 claude；被杀时 claude 空闲的，恢复后等用户说话。用户不用点任何东西。
2. **Dispatcher 正常重启（升级）**：`process-compose process restart dispatcher` 之后同上，而且最后一段事件一条不丢。
3. **Server 被 `kill -9`，再启动**：Dispatcher 自动重连，中断期间 claude 的输出、提问、结束全部补进时间线；Server 挂掉时正在发送的消息标为"送达情况未知"而不是永远"发送中"；正在提交的回答如果已经送到 claude，提问显示为已回答。
4. 以上三条各有一个联调场景守着，"恢复后把提问的回答作为消息发过去，claude 照答案继续"有一条真实 claude 的测试守着。

## 已经定下的事

| 问题 | 决定 | 谁定的 |
|---|---|---|
| Dispatcher 的未确认事件落盘 | 做。每个会话一个追加写入的 jsonl 文件，事件先写盘再发送 | 用户 |
| Server 启动时收尾等答复的命令 | 做 | 用户 |
| 真的杀掉 Server 再启动的联调场景 | 做 | 用户 |
| Dispatcher 重启后会话自动恢复 | 做。重启前 claude 正在工作的会话，恢复时带一条固定的"继续"消息；在等提问的会话和空闲的会话恢复后不发消息。目的只是让正在工作的 claude 接着干，等用户的 claude 不需要多做什么 | 用户 |
| 重启前 claude 在等提问的会话 | **提问不作废，卡片留着，照常可以回答。** 提问在 claude 那边是 Agent SDK 权限回调里的一次挂起，进程一结束回调就没了，恢复后的新进程里没有它，`session.answer` 送不到。但卡片的内容 Server 全都有，所以回答换一条路：Server 把各题的回答拼成一条普通消息发给 claude（会话活着就 `session.send`，不在了就带着这条消息 `resume`）。中断时 Server 只给这个提问打一个"claude 已不在等它"的标记（`detached`），不改它的 `state`。这个做法让提问的回答不再依赖回调活着，系统对中断的适应性更强 | 用户 |
| 拼出来的回答是又一处 Server 生成的文字 | 和验收标准、驳回理由一样列进 AGENTS.md「用户写的内容原样发送」的例外；用户选的、写的部分原样。格式沿用 `question-answer.ts` 里驳回理由的各题清单部分，开头那句"用户拒绝了这个工具"换成说明这是对之前提问的回答，具体措辞由执行者对着真实 claude 定（T1） | 我 |
| 恢复哪些会话、发不发"继续"，由谁判断 | **Server**。用户的原话是"Dispatcher 在恢复的时候只需要恢复有限的 session"，但 AGENTS.md 规定 Dispatcher 不做调度决定、不保存业务数据，而且哪些会话已经不需要再管（Issue 已完成、规划会话已被执行会话取代、用户已停止）只有 Server 知道。Dispatcher 落盘的只是传输状态（没被确认的事件、序号、claude 的会话 ID），会话完全确认并结束后文件就删掉，所以它重启后报告的天然就是"还没交代清楚的会话"，不需要判断 | 我 |
| 落盘的位置 | 配置项 `state_dir` / `VIBENCH_STATE_DIR`，默认 `~/.vibench/dispatcher/<dispatcher id>/`。带 dispatcher id 是因为一台机器上同时跑 dev、live、e2e 三个 Dispatcher；e2e 和 `pnpm stack` 必须把它指到运行目录里，不能写到用户主目录 | 我 |
| 落盘的可靠性 | 追加写入，不 `fsync`。进程被杀不丢（数据在内核缓冲区里），整机断电可能丢最后几条。这是有意的取舍，记进已知问题 | 我 |
| 被杀后重启，怎么告诉 Server 进程没了 | Dispatcher 启动时，对磁盘上最后一条事件不是 `session.ended` 的会话，补一条 `session.ended`，`reason` 是新值 `lost`（进程随 Dispatcher 一起没了，没来得及上报）。`session.ended` 的 reason 是封闭枚举，所以 `PROTOCOL_VERSION` 升到 3。不用现有的 `shutdown`，因为那表示"Dispatcher 主动结束了它"，两者在日志和排查里要分得清 | 我 |
| 为什么不让 Server 从 hello 的 `alive: false` 推断 | hello 只说"进程不在了"，说不了"重发的事件到此为止"。补一条事件让事件流仍是唯一的事实来源，序号连续，Server 现有的"`alive` 为 false 的会话等重发的事件来决定"逻辑不用改 | 我 |
| "继续"消息的文字 | `Continue.`（一个词加句号）。它是 Server 拼出来发给 claude 的文字，要加进 AGENTS.md「用户写的内容原样发送」的例外清单。时间线上这条消息标明是系统发的，不冒充用户 | 我（文字可改） |
| 什么算"正在工作" | 中断那一刻 `turnActive` 为 true **并且没有等待中的提问**。有等待中的提问的会话算"在等用户"，恢复时不发消息 | 我 |
| 哪些会话自动恢复 | 中断前进程活着的会话，只要 Issue 还在 `running`、这条会话是 Issue 最新的一条、claude 报告过会话 ID。正常结束（`exited`）、用户停止、启动失败、出错的不恢复。空闲的会话也恢复（起一个进程等着），因为重启前它们本来就在 | 我 |
| 自动恢复的次数 | 每次中断只试一次。恢复失败走现有的出错路径（Issue 出错，用户重试或恢复），不重试。同一会话 5 分钟内不自动恢复第二次，防 Dispatcher 崩溃循环时反复起 claude | 我 |
| Server 重启时正在发送的消息 | 送达状态加一个值 `unknown`，启动时把所有 `pending` 改成它。启动会话的第一条消息例外：之后收到 `session.started` 就说明 claude 是带着它启动的，改回 `delivered` | 我 |
| Server 重启时正在提交的回答 | 事件入库时，收到一条工具结果、它的 `tool_use_id` 对应一个等待中的提问，就把提问记为已回答，`answer` 为空（回答的内容没保存下来）。这条规则同时覆盖已知问题里"回答超时后再提交，条目会显示已作废"的一半：超时后 claude 其实收到了回答的那种情况，现在会正确显示为已回答 | 我 |
| 正常退出时要不要先打断再结束 claude | 不。现在是关闭标准输入、2 秒后强制结束。先打断的话 claude 会给回合一个 `error_during_execution` 的结束，Server 就会认为回合已经结束、不发"继续"。保持现状，`turnActive` 在 Dispatcher 退出那一刻仍是 true，Server 据此决定发"继续" | 我 |
| 升级 Dispatcher 的步骤 | dev 组就是 `process-compose process restart dispatcher`，已经是 SIGTERM 加 15 秒等待。做完这份计划它自然就是"正常退出、全部落盘、重启后自动恢复"。不写 live 的步骤（live 暂时搁置） | 我 |
| 与 Plan 审阅的关系 | 见下一节 | 我 |

## 与 Plan 审阅的关系

> **2026-09-30 更新（plan-review-plan）**：Plan 审阅的 Server 和 Web 都已合入 master（`私有归档·2026-09-30-plan-review-server.md`、`-web.md`）。下面"等 Plan 审阅合入之后再动"的前提已经满足；`detached` 的 `ExitPlanMode` 请求（发送批注改为发消息）由你们这边接。迁移照 `apps/server/README.md`「迁移」的三层保护做。
>
> **用户要求（2026-09-30）：这份计划做完后，Dispatcher 重启不再让 plan 卡片作废。** Plan 审阅的 agent 都已收工，下面几件原来写着"Plan 审阅那边接"的事全部由你们做，测试也由你们写：
> 1. **Server**：`ExitPlanMode` 的请求在 `shutdown`、`lost`、hello 里没有这个会话时同样打 `detached`、仍是 `pending`、`review` 草稿留着。`revise`（`POST …/requests/:requestId/revise`）遇到 `detached` 时，把 `src/domain/plan-review.ts` 拼出的驳回理由作为一条消息发给 claude（会话活着 `session.send`，不在就带着它 `resume`），条目 `answered`、`answer.kind: 'revise'`。发出去的文字要让 claude 知道这是对它刚才那份 plan 的批注、改完要再调用 `ExitPlanMode`：需要加前后缀就加，但它是 Server 拼的，要写进 `apps/server/README.md` 并告诉统筹会话改 AGENTS.md「原样发送」。`execute` 对 `detached` 的请求照常可用（停掉恢复出来的会话、另起执行会话，第一条消息的路径来自恢复后的 `session.started`）。
> 2. **Web**：小卡片和审阅页把 `detached` 当作等待中，照常可以批注、发送、执行；加故事和断言（重启后的 plan 卡片、在它上面发送批注、执行）。
> 3. **真实 claude**：驱动测试或 e2e 里走一遍"plan mode 会话停在 `ExitPlanMode` → Dispatcher 正常重启 → 自动恢复 → 在同一张卡片上发送批注 → claude 改 plan 并再次请求退出 plan mode → 执行"，核对 claude 收到的消息全文和执行会话的第一条消息。SIGKILL（`lost`）至少在 Server 的行为测试里覆盖。
> 4. **验收走查**：`kb/docs/acceptance.md` 第 15 步之后加一步"plan 等待审阅时重启 Dispatcher"。
> 5. **不补旧数据**：这次改动之前已经作废的 plan（例如用户在 dev 组里那条看板 plan，12:42 重启时作废）保持作废，在会话总结里写明用户对这类会话要怎么做（恢复时让 claude 再调用 `ExitPlanMode`）。
> 做完之后 `kb/known-issues.md`「Dispatcher 重启后，等待中的提问和 plan 都作废」一条删掉或改写。

`kb/plans/2026-09-30-plan-review.md` 正在（或即将）由两个 agent 在 master 上执行，它的 Server 部分会去掉 `sessions.issueId` 的唯一约束、重建表，并引入"Issue 最新的一条会话"和 `session_superseded` 的判断。本计划的自动恢复要用同一个判断。

- `restart-dispatcher` 的工作和它没有交集，现在就可以开始。
- `restart-server` 的迁移和 `sessions.ts` 的改动**等 Plan 审阅的 Server 部分合入 master 之后再动**，用它的"最新会话"判断，不要自己再写一个。它没合入之前可以先做 Web 的三个状态和故事、联调的 `server kill` / `server start`、S14。
- 如果统筹会话告诉你 Plan 审阅暂停了或者顺序反过来，就在本计划里自己加"最新会话"的判断（`findSessionOfIssue` 按 `createdAt` 取最新），并在会话总结里写明，让后做的一方去合。

## 协议（`restart-dispatcher` 先做，单独提交）

顺序照 AGENTS.md：先改 `packages/protocol/fixtures/` 和测试，再改 zod 定义，最后 `pnpm gen:schema`。提交说明写明原因。

- `sessionEndReasonSchema` 加 `lost`：进程随 Dispatcher 一起消失，没来得及上报；Dispatcher 在重启后补报。`PROTOCOL_VERSION` 从 2 升到 3。示例消息 `fixtures/valid/event.session.ended.lost.json`。
- `REQUEST_CANCEL_REASONS` 不加值，Dispatcher 正常退出时照旧上报 `request_cancelled`（reason `shutdown`）：它报告的是"回调没了"这个事实。怎么理解这个事实是 Server 的事：从这次起，`shutdown` 和 `lost` 都不再让提问作废，而是给它打 `detached` 标记（见 Server 一节）。被杀时 Dispatcher 重启后不知道哪些请求还等着，所以 `lost` 时由 Server 自己给等待中的提问打标记。
- `kb/docs/dispatcher-protocol.md`：
  - 「顺序与不丢失」：未确认的事件在磁盘上，不再是"留在内存里"。
  - 「Dispatcher 重启」重写：崩溃或被强制结束 → 重启后从磁盘读回 → hello 里这些会话 `alive: false`、`lastSeq` 是磁盘上的序号 → 重发未确认的事件 → 最后一条不是 `session.ended` 的补一条 `lost`。正常退出的流程不变，但"最多等 5 秒，等不到照样退出"之后加一句：没等到的事件在磁盘上，下次启动重发。
  - 「会话的一生」：`session.ended` 的 reason 表里加 `lost`。
  - 「兼容规则」：版本 3 是因为 `lost`。

## Dispatcher（`restart-dispatcher`）

### 事件落盘

`EventLog` 现在只在内存里。给它加一个存储层，`apps/dispatcher/src/event-store.ts`（名字随意），`EventLog` 的行为不变，只是每一步先写盘：

- 目录 `<state_dir>/sessions/`，每个会话一个文件 `<sessionId>.jsonl`。一行一条记录，`t` 字段区分：
  - `{"t":"begin","firstSeq":n,"at":"…"}`：`begin()`。
  - `{"t":"event", …事件原文}`：`append()`，**写盘在 `send` 之前**。
  - `{"t":"ack","seq":n}`：`ack()`。
  - `{"t":"abandon"}`：`abandon()`。
- 启动时读回全部文件，重建每个会话的 `lastSeq`、`unacked`（seq 大于最后一条 ack 的事件）、`claudeSessionId`（最近一条 `session.started` 的）。**重启后所有会话 `alive` 都是 false**，不管文件里是什么，因为进程已经不在了。
- 读回之后，最后一条事件不是 `session.ended` 的会话，`append` 一条 `session.ended`，payload `{ reason: 'lost' }`，`exitCode` 不带。这条也走正常的落盘和重发。
- 读回之后立即压缩：每个文件重写成只含未确认的事件（加一条 `begin`）；已经全部确认、并且最后一条是 `session.ended` 或 `abandon` 的文件删掉。运行中，一个会话的事件全部确认且已结束时也删掉它的文件（在 `ack()` 里做，或者延后到下一次 `online()`，都行）。
- 一行写坏了（进程正好死在写一半）：读回时忽略最后一行不完整的 JSON，其他行不完整的记警告并跳过。
- 落盘用同步追加（`appendFileSync` 或 Bun 的等价物），不 `fsync`。事件量是每秒几条，同步写不成问题；异步写会让"写盘在发送之前"变得不可靠。
- 配置：`config.ts` 加 `state_dir` / `VIBENCH_STATE_DIR`，默认 `~/.vibench/dispatcher/<dispatcherId>`，`~` 按现有的 `expandHome` 展开。`dispatcher.example.toml`、`main.ts` 的 USAGE、启动日志里都加上。
- `helloSessions()` 不变：`alive || unacked.length > 0`。重启后 `alive` 都是 false，所以 hello 里只有还有事件没确认的会话，包括刚补的 `lost`。

测试（`apps/dispatcher/test/event-log.test.ts` 或新文件 `event-store.test.ts`，用临时目录）：

- 写入、ack、重新打开后 `unacked` 和 `lastSeq` 正确；`claudeSessionId` 读回。
- 重新打开后没结束的会话补了 `lost`，序号接着磁盘上的；已结束的不补。
- 全部确认且已结束的文件被删；压缩后文件只剩未确认的事件。
- 最后一行不完整时照常读回其余部分。
- `session.start` 带 `firstSeq` 小于磁盘上的序号时以磁盘为准（现有规则）。

`dispatcher.test.ts` 用假 Server 加一条：启动、跑一个假会话、不等 ack 直接销毁 Dispatcher 实例、用同一个目录再起一个，hello 里带着那个会话 `alive: false`，重发的事件之后是 `lost`。

**编译后验证**：涉及文件路径，按 `apps/dispatcher/AGENTS.md` 编译成二进制后跑一遍 `scripts/e2e-real.ts`，并手工 `kill -9` 一次看目录里的文件。

### 正常退出

流程不变（结束每个 claude、上报 `shutdown`、最多等 5 秒 ack、断开）。日志里"exiting before the server acknowledged every event"后面加一句"they are on disk and will be resent on the next start"，让看日志的人不再担心。

### 真实 claude 的测试 T1：提问的回答作为消息送到恢复后的 claude

在 `apps/dispatcher/test/sdk-driver.real.test.ts` 加一条（或者用 `scripts/` 里的脚本，看哪个方便）：

1. 启动会话，prompt 让 claude 一定会用 `AskUserQuestion` 提问，并且答案会决定它接下来做什么（例如"文件名用 a 还是 b"，现有测试里有类似的 prompt）。
2. 收到 `request` 后调用 `stop()`（模拟 Dispatcher 退出结束 claude），不回答。
3. 用 `resumeClaudeSessionId` 恢复，不带 prompt。确认恢复后 claude 什么都不输出（F2）。
4. 用 `send()` 发一条消息，内容按「Server」一节 `composeDetachedAnswer` 的格式手工拼好：说明这是对之前提问的回答，列出各题和答案。
5. 观察：claude 是否按答案继续（做了答案指定的那件事），是否又提了一遍同样的问题。同时试一次"整体想法加各题回答"的写法。
6. 措辞在这里定下来：开头那句怎么写、题和答案怎么列。claude 两种写法都能正确理解的话，选和驳回理由（E15）差别最小的那种，让 `question-answer.ts` 能复用同一段拼接。

把结果和最终措辞写进 `kb/docs/claude-code-behavior.md` F 组（F5），注明 Claude Code 版本，并告诉 `restart-server` 和统筹会话。`restart-server` 在拿到措辞之前先用占位文字实现，测试断言的是结构不是措辞。

### 联调：`pnpm stack` 的 `server kill` / `server start`，场景 S15

- `apps/e2e/src/server.ts` 的 `startServer` 现在让系统挑端口。要能重启就得端口固定：第一次启动前自己找一个空闲端口，之后每次用同一个；密钥、数据库路径、用户密码也复用。`Run` 里记下这些。
- `stack.ts` 加 `server kill`（SIGKILL）和 `server start`（用同一套参数再起），`status` 显示 Server 是否在运行。`apps/e2e/README.md` 的命令表加上。
- Dispatcher 的 `state_dir` 指到运行目录（`VIBENCH_STATE_DIR`），`pnpm e2e` 和 `pnpm stack` 都是。`down` 的清理照常删运行目录。
- 场景 S15（`apps/e2e/test/m1.e2e.test.ts`，接着现有编号）：**Dispatcher 被强制结束时 claude 正在工作，重启后事件不丢、自动恢复、自动继续。**
  1. 启动一个会让 claude 干几十秒活的 Issue（例如让它写一个文件再读回来），等到时间线上出现第一条工具调用。
  2. `dispatcher.stop('SIGKILL')`，立即 `dispatcher.start()`。
  3. 断言：时间线上有 `session_interrupted`，会话短暂显示 `interrupted` 后变为 `starting`、`running`；`session_started` 的 `resumed` 为 true；紧跟一条系统发的 `Continue.`；之后 claude 继续并以 `success` 结束回合。
  4. 对照 claude 的会话记录（`check-transcripts` 的机制）：被杀之前 claude 记录里的每条 assistant 消息在时间线上都有，seq 连续，只允许缺最后一条（被杀那一瞬间的）。
  5. `notes.jsonl` 记下被杀时的 seq、恢复用时。

## Server（`restart-server`）

### 启动时的收尾

`SessionService` 加 `recoverAfterRestart()`，`main.ts` 在 `listen()` 之前调用（不在 `createRuntime` 里，测试要能控制）。做的事：

- 所有 `user_message` 条目 `delivery` 为 `pending` 的改为 `unknown`，`error` 写 `Server 重启，不确定这条消息有没有送到 claude`。`unknown` 加进 `ItemData` 的类型和 `apps/server/README.md` 的表。
- 其他都不动：`starting` 和 `running` 的会话等 hello 来决定（`reconcile` 已经处理）；`interruptPending` 保留（重发的那条 `result` 可能就是被打断的）；等待中的提问保留（见下一条）。

### 事件入库的两处补充（`ingest.ts`）

- **`session.started` 让启动消息送达**：这个会话最近一条 `delivery` 为 `unknown` 的 `user_message`，如果它是这次启动（或恢复）带的那条（`Launch.itemId`，或者按"它之后没有别的 `user_message`"判断），改为 `delivered`。只对 `unknown` 做，`pending` 的由 `finishLaunch` 照常处理。
- **工具结果让提问变为已回答**：收到 `tool_result`，其 `tool_use_id` 对应一个 `state` 为 `pending` 的 `request`，把它记为 `answered`，不带 `answer`。`ItemData` 里 `answer` 本来就是可选的，README 的表里写明"没有 `answer` 的已回答表示回答的内容没有保存下来（回答送到时 Server 正在重启）"。已知问题「Server：回答提问的几处简化」里"回答超时后再提交，条目会显示已作废"那一段改写成剩下的部分（超时时 Dispatcher 其实没送到的情况仍是问题）。
- **`session.ended` 的 `lost`**：`STATUS_AFTER_END` 加 `lost: 'interrupted'`。运行中的工具调用改 `unfinished`（现有逻辑）。等待中的提问**不作废**，打 `detached` 标记（下一条）。
- **提问的 `detached` 标记**：`request` 条目的 `data` 加可选字段 `detached: true`，含义是"claude 那边的回调已经没了，回答要作为消息发过去"。`state` 不变，仍是 `pending`。三个入口都打标记而不是作废：`request_cancelled` 且 reason 为 `shutdown`；`session.ended` 且 reason 为 `lost`（Server 自己找出这个会话所有 `pending` 的提问）；`markInterrupted`（hello 里没有这个会话、命令答复 `session_not_found`）。其他 reason（`interrupted`、`stopped`、`session_ended`、`withdrawn`）照旧作废。`cancelPendingRequests` 改名或加一个 `detachPendingRequests`，推送 `session.item.updated`，仍在 `session_interrupted` 之前。
- **`ExitPlanMode` 的请求**：同样打标记，Plan 审阅那边的"发送批注"和"执行 Plan"要能处理 `detached` 的请求。批注是 `deny` 加 `message`，`detached` 时同样改为发消息；"执行 Plan"本来就是结束规划会话另起新会话，不受影响。告诉 Plan 审阅的 Server agent 一声，晚合入的一方负责接上。

### 自动恢复

`sessions` 表加两列（迁移见下）：

- `autoResume`：`null` | `'idle'` | `'continue'`。会话变为 `interrupted` 时写入：中断那一刻 `turnActive` 为 true **并且没有 `pending` 的提问**写 `continue`，否则 `idle`。在等提问的会话是"在等用户"，不是"在工作"，恢复后不发消息，用户回答卡片时回答才送过去。三个入口都要写：`markInterrupted`（hello 里没有这个会话、命令答复 `session_not_found`）、`endedChanges` 里 reason 为 `shutdown` 或 `lost`。注意 `markInterrupted` 现在先把 `turnActive` 清掉，要在清之前读；`shutdown` 时 `request_cancelled` 比 `session.ended` 先到，判断"有没有 pending 的提问"要把已经 `detached` 的算进去。
- `autoResumedAt`：上一次自动恢复的时间，防循环用。

触发：`scheduleAutoResume(sessionId)` 在两处调用，都在事务提交、web 事件发布之后：

1. `handleEvent` 处理完一条让会话变为 `interrupted` 的 `session.ended`（`lost` 或 `shutdown`），并且此时设备在线。`lost` 一定在线（是新的 Dispatcher 在重发）；`shutdown` 时设备马上要离线，恢复命令会失败，失败原因是 `dispatcher_offline` 或连接断开时**不清 `autoResume`**，留给第 2 条。
2. `reconcile`（hello）之后：这台设备上 `status` 为 `interrupted`、`autoResume` 不为空、hello 里没有它或者 `alive` 为 false 的会话。**要等这个会话重发的事件处理完**：hello 里带着它（`alive: false`，还有事件要重发）的先不动，等第 1 条在 `lost` 或 `shutdown` 入库时触发；hello 里没有它的立即触发。

`autoResumeSession(sessionId)` 做的判断和动作：

- 条件全部满足才恢复：`status === 'interrupted'`、`autoResume` 不为空、`claudeSessionId` 不为空、Issue 的 `status === 'running'`、这条会话是 Issue 最新的一条、`autoResumedAt` 为空或早于 5 分钟前、设备在线。任一不满足就清掉 `autoResume`（设备不在线除外），什么也不做。
- 动作：`autoResume` 为 `continue` 时调用现有的 `resume(sessionId, CONTINUE_PROMPT)`，为 `idle` 时 `resume(sessionId, undefined)`。调用前清 `autoResume`、写 `autoResumedAt`。恢复的结果照现有路径（`startError` 进 Issue 出错），不重试。
- `CONTINUE_PROMPT = 'Continue.'` 放在 `prompt.ts`，和验收标准的拼接放在一起，注释指向 AGENTS.md 的例外清单。
- 这条消息的 `user_message` 条目加字段 `origin: 'auto_resume'`（其他用户消息不带）。`prepareResume` 要能接一个 `origin` 传下去。
- 同一设备的自动恢复串行执行（一个 Promise 链），因为每个 `session.start` 要等 claude 初始化 2 到 3 秒，几十个一起发会把 Dispatcher 和机器压住。

手动的"恢复会话"不受影响：用户在自动恢复之前点了它，`autoResume` 在 `prepareResume` 里一并清掉。

### 回答 `detached` 的提问

`answerQuestion` 现在只有一条路：`session.answer`。加第二条路，提问带 `detached` 时走它：

- `question-answer.ts` 加 `composeDetachedAnswer(input, questions, submission): string`，把整体想法（有的话）和各题的回答拼成一段文字。各题清单的部分和驳回理由共用同一段代码；开头的那句按 T1 定下的措辞，T1 出结果前用占位文字。用户写的部分原样，长度上限照旧。
- 会话 `isAlive` 时：走 `sendMessage` 的路径把这段文字发出去，`user_message` 条目带 `origin: 'question_answer'`。送达后提问记为 `answered`，`answer` 是用户提交的内容，和原路一样。未送达时提问仍是 `pending`，接口返回原来的错误。
- 会话不在（`interrupted`、`ended`、`failed` 且 `canResume`）时：`resume(sessionId, 文字)`，条目同样带 `origin`。自动恢复已经在排队的话，先到的一个生效：`resume` 里的 `session_not_resumable`（会话已经 `starting`）当作"等它起来再发"，简单起见返回 409 让用户几秒后再点一次，错误文字写明"会话正在恢复，请稍后再试"。
- 会话既不在也不能恢复（`claudeSessionId` 为空）：返回 409 `session_not_running`，和现在一样。
- `detached` 的 `ExitPlanMode` 请求：批注的发送同样走这条路，由 Plan 审阅那边接。
- 一个提问在同一时间只能有一次回答在提交（`answering` 集合），两条路共用。

这一节的规则写进 `apps/server/README.md`「回答提问」：表格里加一行"claude 已不在等这个提问（`detached`）：回答作为消息发出，会话不在时先恢复"。

### 迁移

`sessions` 表加 `autoResume`、`autoResumedAt` 两列，`pnpm drizzle-kit generate`。Plan 审阅那边要重建表（去掉唯一约束），迁移的先后按合入顺序来，晚合入的一方 rebase 自己的迁移。dev 组的 `apps/server/data/dev.sqlite` 用 `pnpm migrate`（或现有的迁移命令）升级，不删库。

### 测试（`apps/server/test/`）

新文件 `restart.test.ts`（或按现有习惯拆），用现有的假 Dispatcher：

- **启动收尾**：库里有 `pending` 的消息 → `recoverAfterRestart()` 后是 `unknown`，带说明；`starting` 的会话不动。
- **启动消息送达**：`unknown` 的启动消息在 `session.started` 后变 `delivered`；普通消息的 `unknown` 不变。
- **工具结果让提问已回答**：`pending` 的提问收到对应的 `tool_result` → `answered`，无 `answer`；之后再回答返回 409 `request_not_pending`；不对应的 `tool_use_id` 不影响。
- **`lost`**：`session.ended` 的 `lost` → `interrupted`，等待中的提问变为 `detached`、`state` 仍是 `pending`（推送在 `session_interrupted` 之前），运行中的工具调用 `unfinished`。
- **`detached` 的三个入口**：`request_cancelled` 且 reason 为 `shutdown` → `detached`；hello 里没有这个会话 → `detached`；reason 为 `interrupted`、`stopped`、`session_ended`、`withdrawn` → 照旧 `cancelled`。`answer-request.test.ts` 里"Dispatcher 重启后这个会话不在了：提问变为已作废"改成"变为 `detached`"。
- **回答 `detached` 的提问**：
  - 会话活着（Server 重启后 Dispatcher 重连、会话还在的情况下不会 `detached`，所以这里是"自动恢复之后"）→ 假 Dispatcher 收到 `session.send`，文字是 `composeDetachedAnswer` 的输出，用户写的部分原样在里面；提问变为 `answered`，`answer` 是提交的内容；时间线上多一条 `origin` 为 `question_answer` 的 `user_message`。
  - 会话 `interrupted` → 假 Dispatcher 收到 `session.start`，带 `resumeClaudeSessionId` 和这段文字作为 `prompt`。
  - 会话 `starting`（自动恢复进行中）→ 409，提问仍 `pending`，之后再答一次成功。
  - `claudeSessionId` 为空 → 409 `session_not_running`。
  - `session.send` 失败 → 提问仍 `pending`，条目 `delivery` 为 `failed`。
  - 写了整体想法和没写整体想法两种提交都覆盖；`ExitPlanMode` 的 `detached` 请求走批注的路径（Plan 审阅那边的测试）。
- **自动恢复**：
  - 中断时 `turnActive` 为 true、没有提问 → 收到 `lost` 后假 Dispatcher 收到 `session.start`，带 `resumeClaudeSessionId`、`firstSeq`、`prompt` 为 `Continue.`；时间线上这条消息 `origin` 为 `auto_resume`。
  - 中断时在等提问（`shutdown` 时 `request_cancelled` 先到，`lost` 时没有）→ `session.start` 不带 `prompt`，提问仍 `pending` 且 `detached`。
  - 中断时空闲 → `session.start` 不带 `prompt`。
  - hello 里没有这个会话（旧 Dispatcher 或日志被删）→ 标中断后立即恢复。
  - `shutdown` 时设备离线 → 不恢复；设备再上线、hello 里没有它 → 恢复。
  - Issue 不是 `running`、会话不是最新一条、`claudeSessionId` 为空、5 分钟内恢复过、用户已手动恢复 → 不恢复，`autoResume` 清空。
  - 恢复的 `session.start` 失败 → Issue 出错，不再试。
  - 同一设备两个会话同时中断 → 两个 `session.start` 先后到达，不并发。
- `gateway.test.ts` 现有的"进程已结束、只是还有事件没确认的会话不算已中断，等重发的事件来决定"补一个分支：重发的最后一条是 `lost`。

### Web

三个小状态，都先在 Storybook 里做出来、写断言，再看 dev 组。不改布局。

- `user_message` 的 `delivery: 'unknown'`：显示方式接近"未送达"，文字是 Server 给的 `error`（"Server 重启，不确定这条消息有没有送到 claude"）。
- `user_message` 的 `origin: 'auto_resume'`：不显示成用户的气泡，显示成一条系统说明，例如"会话中断后已自动恢复，已让 claude 继续"，消息原文折叠或不显示（用户没写它）。
- `request` 已回答但没有 `answer`：已回答卡片上写"回答已送到，内容没有保存下来"，不要渲染成空答案。
- `request` 带 `detached`：**卡片和普通的等待中提问长得一样**，照常可以回答，用户不需要知道这个区别。回答后时间线上多一条 `origin` 为 `question_answer` 的系统说明（"回答已发给 claude"），不显示成用户的气泡；假 Server 的回答接口对 `detached` 的提问产生这条说明。
- 场景：`scenes.ts` 里加"Dispatcher 重启后自动恢复"的时间线（中断 → 已恢复 → 系统消息 → claude 继续）和"重启前在等提问"的时间线（中断 → 已恢复 → 提问仍可回答 → 回答后的系统说明 → claude 继续），各个状态各一个故事。假 Server 不用模拟自动恢复的过程，故事直接给结果。

### 联调（`restart-server`）

- **S14：Server 被强制结束再启动，中断期间 claude 提问并结束回合。**
  1. 启动一个会让 claude 提问的 Issue，等 `session_started`。
  2. `server kill`（SIGKILL）。等 20 秒（claude 这时在工作、提问，Dispatcher 在退避重连）。`server start`。
  3. 断言：Dispatcher 在 30 秒内重新在线；时间线上 seq 连续、无缺口，有 `pending` 的提问；回答它成功；claude 继续并以 `success` 结束回合。Web 不参与（`pnpm e2e` 全走 HTTP 接口）。
  4. 顺带一条：kill 之前 `sendMessage` 一条正好"发送中"很难卡时机，不测；用 `restart.test.ts` 的单元测试守着。
- **S13（SIGTERM）改写**：现在的断言是"提问作废、显示已中断、点恢复后 claude 记得对话"。改成：提问仍是等待中且 `detached`、显示已中断、**自动**恢复且不带消息（`session_started` 的 `resumed` 为 true，之后没有新消息）、在卡片上回答成功、时间线上出现 `origin` 为 `question_answer` 的系统说明、claude 按答案继续并以 `success` 结束回合、没有再提同一个问题。`check-transcripts` 要核对：拼出来的那段文字作为用户消息原样在 claude 的会话记录里，用户写的部分逐字在里面。手动恢复的路径挪到 S12 里已有的"恢复"检查，不再单独测。
- **S13（SIGKILL）改写**：现在的"claude 不残留、恢复后记得对话"保留，加上"被杀前的事件在时间线上"和"自动恢复"。和 S15 有重叠，S15 侧重事件不丢和"继续"，S13（SIGKILL）侧重不残留，两个都留。
- `apps/e2e/README.md` 的场景表更新。

### 验收走查（`restart-server`，两边都合入后）

按 `kb/docs/acceptance.md`，用 `pnpm stack` 在浏览器里走一遍：Dispatcher `kill` 再 `start`（看到"已中断"变"运行中"、系统消息、claude 继续）；`server kill` 再 `server start`（页面推送通道重连后时间线补齐、提问卡片出现、能回答）；`dispatcher restart`（正常退出，事件一条不丢）。截图归档到 `tmp/<日期>-restart-resilience/`，写进会话总结。结束时 `pnpm stack down`。

## 文档和收尾

- `AGENTS.md`「用户写的内容原样发送」：例外从两处变四处，加"Dispatcher 重启后自动恢复时 Server 发的 `Continue.`"和"claude 已不在等的提问，Server 把回答拼成消息发出，用户写的部分仍是原文"（都在 `apps/server/src/domain/`，写明文件）。Dispatcher 那一行加"未确认的事件落盘在 `state_dir`"一句。改 AGENTS.md 单独提交。
- `apps/server/README.md`：会话状态表里 `interrupted` 的"可以做什么"加"设备上线后自动恢复一次"；`delivery` 加 `unknown`；`request` 的 `detached` 和 `answer` 缺失的含义；"会话中断时等待中的请求全部变为 `cancelled`"那条规则改成"变为 `detached`，仍可回答"；「回答提问」的表加 `detached` 那一行；`user_message` 的 `origin`（`auto_resume`、`question_answer`）；`session.ended` 的 `lost`。
- `kb/docs/dispatcher-protocol.md`：见「协议」一节。「提问与 plan 审阅」里"Dispatcher 手里没有这个请求时返回 `request_not_found`，Server 把这个请求记为已作废"不变，那是回调还在、请求却没了的情况。
- `kb/docs/claude-code-behavior.md`：F5（T1 的结果和措辞：提问被结束后恢复、回答作为消息发过去，claude 照答案继续、不重问）；第 3 节里"以不同的权限模式恢复会话"如果 Plan 审阅还没确认，不要在这里顺手改。
- `kb/docs/acceptance.md`：走查步骤加"重启 Dispatcher、重启 Server"两步，重启 Dispatcher 的那步要在 claude 提问时做，之后在卡片上回答。
- `kb/known-issues.md`：删「协议：Dispatcher 重启前未上报的事件会丢失」；「Dispatcher：未确认事件的缓冲没有上限」改写成"磁盘上没有上限"（内存里已经没有问题，磁盘一天几 MB，暂不处理）；「Server：回答提问的几处简化」按上面改写，其中"这次改动之前中断的会话里，可能留着等待中的提问"那一段删掉（现在等待中的提问本来就该留着）；新增「Dispatcher：事件落盘不 `fsync`，整机断电可能丢最后几条」（有意的取舍）。PRD 第 7 节的"会话自动恢复"一行标已做，或者移到 5.2。
- 每个 agent 结束时用 `/kb ss` 写会话总结，删掉已解决的已知问题，把 T1 的结果写进去。

## 提交

- 协议：一次提交，说明"session.ended 加 lost，Dispatcher 重启后补报进程消失"。
- Dispatcher：落盘和 hello 一次，T1 和文档一次，联调的 stack 命令和 S15 一次。
- Server：启动收尾和入库补充一次，自动恢复和迁移一次，Web 一次，联调一次。
- AGENTS.md、根目录配置各自单独提交。

## 需要用户确认的点

2026-09-30 的讨论里已经定了：退出时正在工作的 claude 直接结束进程，不先打断回合；在等提问的会话恢复时不发消息，提问卡片留着可回答，回答走消息；自动恢复由 Server 判断和触发，Dispatcher 只落盘传输状态。下面几处是我按自己的判断定的，执行前你要是有不同意见，改这几处就行：

1. 空闲的会话也自动恢复（起一个进程等着）。另一个选择是空闲的留着"已中断"、用户点了再恢复，省进程，但和"恢复到之前的状态"不一致。
2. "继续"的文字 `Continue.`。
3. `restart-server` 等 Plan 审阅的 Server 部分合入后再改 `sessions.ts` 和迁移。
