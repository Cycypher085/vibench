---
created: 2026-11-30
tags:
  - coordinator
  - sessions
  - server
---

# 会话包的主体：开、送输入、打断、停，把回合结束可靠地交出去

总 plan 是 [index.md](index.md) 的第 3 期。依赖第 1 期 [session-start-options](session-start-options.md) 的协议字段和第 2 期 [adapter-move](adapter-move.md) 搬好的适配层。恢复在第 4 期 [sessions-recovery](sessions-recovery.md)。机制的出处是 `kb/docs/coordinator/foundation/03-sessions.md`。

第四轮 review（2026-12-01）之后重写过：输入的送达和归属分开、启动和打断的几种边界、事件带着发生时的快照。那一轮的结论在 `kb/docs/coordinator/tech-design-1.md` 第 10 节。第五轮（review 的是第 9、10、11 期）回头改了这里几处：打断按「有没有回合可打断」分三种并如实返回；停记着它停的是哪条输入之前的话；item 的 ID 是整数、每条记着属于第几个回合；Claude 的暂停只是发命令之前的一道门（第 11 节）。

## PRD

### 背景

Server 里开一条 Agent 会话的代码只有一份，和 Issue 长在一起：启动要有 Issue，事件入库的同一个事务里改着 Issue。Coordinator 的 Router 和 Worker 都是会话，但不属于任何 Issue。

### 目标

`packages/sessions` 能不依赖 Issue 地开一条会话、送输入、打断、停，认出回合结束，并且保证：它认出来的每一件事，使用它的业务恰好处理一次，Server 在任何时刻重启都一样。这一期它还没有使用者。

### 功能与交互

用户看不到变化。Issue 的会话还走旧会话模块，行为不变。

包对它的使用者保证的行为：

1. **开**：给设备、目录、Agent、Model、Effort、启动选项，立刻得到一个会话 ID。启动成功或失败之后各交出一个事件。启动命令发出去了却没有回音，不算失败：等进程自己报上来，或者等下一次和设备对账。
2. **送输入**：立刻得到这条输入的 ID。会话在一个 turn 里也照送，不等它结束。还没启动好的会话，输入排着，启动好了按先后送。
3. **一条输入有两件分开的事**：
   - 送达状态：还没发出、发出了、送达（harness 收下了）、失败、结果不明。
   - 归属：它被第几个回合处理了。harness 收下一条输入只说明它进了队列，不说明是哪个回合处理的，所以归属到回合结束时才定。
4. **打断、停**：打断之后紧跟着送的输入，一定在打断之后到。打断不用等前面的输入有回执。打断只针对发出时正在跑的那个回合：它结束之后，这个打断不会再作用到后面的回合，Server 重启也一样。停一条会话时，它上面还排着没发出去的输入记成失败，列在「结束了」的事件上，不另外各报一次。
5. **回合结束的事件**带：
   - 是这条会话的第几个回合（从 1 数）。
   - 这个回合处理了哪几条输入、其中哪几条是推断的；有没有交出去了却说不清归谁的输入。
   - 最后的回复全文。
   - 怎么结束的：正常、被打断、出错（带错误的文字）、撞了额度。
   - context 占用；还有几个后台任务在跑。
   - 会话启动目录的分支、HEAD、没提交的改动数、自上一次观测以来 HEAD 变没变。不是 git 仓库、没查到、或者这条会话关掉了观测，就没有；上一次观测不连续时「变没变」是不知道。
6. **安静下来**是另一个事件：会话不在工作了，并且保持了几秒。一段工作只报一次。
7. **交付是可靠的**：包认出一件要交给使用者的事，就和原始事件一起落库；使用者在自己的事务里先认领它、再做自己的写入。Server 重启后，没认领的重新交给它；认领过的再交来，认领会告诉它「已经处理过」。同一条会话的事件按发生的先后交付：前一条没处理完，后一条不交。
8. **事件带着发生时的事实**：事件可能晚交付，那时会话已经变了。所以每个事件上写着它发生时受影响的输入和它们当时的状态，使用者按事件判断，不按交付时读到的状态判断。
9. **Server 重启之后**：还没发出的启动命令和输入接着发；发出了但没有结果的输入记成结果不明，不重发；没发完的停重发，打断只在它针对的回合还没结束时重发。一条输入结果不明之后，harness 的原生消息证明它被收下了，它就改成送达；Server 重启造成的结果不明，等设备连上、把旧事件补完之后才报告。
10. **进程没了**：包认出来，交出一个「结束了」的事件，带原因和当时的事实（在不在工作、丢了几个后台任务、哪些输入还排着、哪些交出去了还没处理）。原因归成五种：使用者停的（`stopped`）；不是谁要求的、进程连同 Dispatcher 一起没了或者自己退出了（`lost`）；运行中出错退出或者被杀（`failed`）；Claude 被暂停时停的（`halted`）。第五种 `released` 在第 4 期。这一期不自动恢复。
11. **发不出去时留着**：Claude 被暂停时不向 Claude 的会话发启动命令和输入；设备不在线时也一样。命令留着，条件好了接着发。Claude 的暂停只是这一道门：包不记哪条会话被它挡过，也不记有没有人批准过（D233）。这一期被挡住时不交事件，第 4 期加上设备离线的报告。
12. **意外的请求**：这些会话关掉了提问和权限请求；harness 还是发来一个时，包自动拒绝它，并留一条记录，不让会话挂着。Server 重启也不会漏掉拒绝。
13. **读**：
    - 一条会话现在的状态：进程、是不是在 turn 里、这个 turn 什么时候开始的、最近一次有输出是什么时候、正在做哪一步、还有几个后台任务、context 占用。
    - 在不在工作，这一段工作从什么时候开始的；从什么时候安静下来的；上一个回合什么时候结束的；会话什么时候结束的。
    - 它的 session item；一条输入现在的送达状态和归属。
    - 现在有没有什么挡着它发命令（Claude 被暂停、设备不在线）。
    - 这条会话是不是死的：启动失败了（第 4 期再加一种：恢复不了）。死的会话再给它输入被拒绝，使用者要接着做就换一条。
14. **「在工作」的定义**（进程在的会话）：有排着或发出了还没结果的输入；或者有 harness 收下了、还没被哪个回合处理的输入；或者在回合里；或者有后台任务；或者这些刚都不成立、还没稳定够几秒。使用者不用自己把这几样拼起来算。
15. **凭据**：给一条会话算出它调 MCP 用的凭据，验一个凭据是哪条会话的。
16. **必须连上的 MCP 服务**：使用者可以把一个 MCP 服务标成必须连上。claude 的进程起来之后、第一条输入发出去之前，包知道每个服务连上没有；标成必须的没连上，按启动失败处理，停掉这条会话。Codex 的看不出来，不查。
17. **事务**：开、送输入、打断、停都可以在使用者的事务里调。那个事务回滚了，它排的命令都不会发出去。
18. **启动失败只报一次**：交出一个启动失败的事件，上面列着排着没发出去的输入；这些输入记成失败，不再各报一次，也不另报「结束了」。
19. **输入的来源**：使用者给每条输入一个字符串标明是谁发的（`origin`），包原样存下、原样读出，不解读。

### 不做的事

- 第 4 期的：空闲释放、进程丢了之后自动恢复、等额度、设备离线的报告。
- `foundation/03-sessions.md`「第一版的范围」右边那一列：plan mode、harness 自带的提问、权限请求、Reporter、关注、活动、主分支排队、合并、worktree、手动压缩、会话模板。
- 不让 Issue 用它。没有给界面的接口。设备页不列出这些会话的进程（第 7 期做）。
- 输入不带原生图片：协议的 `session.send` 没有图片。附件以路径的形式写在话里（第 9 期）。
- Codex 的输入归属不改协议：靠推断，说不清时不标。

### 验收标准

1. 用假的 SessionRunner 走一遍：开、启动成功、送一条输入、一个回合。事件的先后是启动成功、回合结束、安静下来；回合结束的事件上有回复全文、处理了的那条输入和 git 的事实。
2. 命令的先后：
   - 会话在 turn 里时送输入：命令立刻发出。先送一条、不放行它的回执，再打断：打断的命令立刻发出。先打断再送：送的命令在打断的命令之后发出。
   - 同一个事务里送一条、打断、再送一条，然后 Server 重启：重建之后还是这个先后。
   - 打断的回执丢了、它针对的回合已经结束、下一个回合开始了，然后 Server 重启：没有再发打断。
   - claude 收下了一条输入、还没有出第一条 assistant 消息时打断：返回的是打断了回合，那个回合结束的事件上写着被打断，不是出错。
   - 回合结束了、只剩后台任务时打断：没有命令发出，返回的是只剩后台任务。空闲时、会话已经结束时打断：没有命令发出。
   - 停一条排着两条输入的会话，结束事件到之前再送一条：前两条是失败，列在「结束了」上；后一条不是失败（这一期它被拒绝，第 4 期起它带着会话回来）。对一条已经结束的会话停：没有命令发出，结束的原因没有变。
3. 输入的归属（claude，用录下的真实消息序列）：
   - 回合中送达的一条输入并进了正在跑的回合：这个回合结束的事件上有两条输入，都不是推断的。
   - 回合快结束时送的一条输入被 harness 留到了下一个回合：它在第一个回合的回执之后就是送达，但第一个回合结束的事件上没有它，第二个回合的事件上有。
   - 空闲时连着送两条：两个回合，各带自己的那一条。
   - 一上来就出错的回合：事件上有那条输入，结束的方式是出错，带着错误的文字。
4. 输入的归属（推断）：
   - Codex 的一个回合、一条输入：事件上有它，标着是推断的。
   - Codex 的回合结束比 `turn/start` 的回执先到：同上。
   - Codex 先打断再送一条：被打断的回合结束时，那条输入还没交给 harness，事件上没有它。
   - 回合结束时有两条交出去了、没有归属的输入：事件上一条都不列，标着「有说不清归谁的输入」；这两条之后也不再归给别的回合。
5. 「在工作」和安静下来：
   - 输入送达之后、harness 还没有任何输出的那一段（假时间走过 30 秒）：读到的是在工作，没有安静下来的事件。
   - 回合结束时还有后台任务：事件上写着个数；任务清零并稳定之后才有安静下来的事件；清零后两秒内又开了一个回合，就没有。「这一段工作开始的时间」在这整段里不变。
   - 一条输入以失败结束、会话本来没在工作：稳定之后安静下来，不会一直算在工作。
   - 刚开起来、还没收过输入的会话：两个时间都是空的，没有安静下来的事件。
   - 同一段工作只有一个安静下来的事件；两段工作各有一个。
6. 启动：
   - 启动命令明确报错：只交出一个启动失败的事件；排着的两条输入都在上面，都是失败。
   - 启动命令超时，之后进程报上来启动成功：会话正常，排着的输入发出去了，没有启动失败。
   - 启动命令超时，进程一直没有报上来：到时限后包发停的命令，交出启动失败。
   - 开了会话、启动命令还没发出去就重启，设备连上来（它不知道这条会话）：没有被记成丢了，启动命令发出去了。
   - 设备不在线时开一条会话：启动命令留着，没有启动失败；设备连上来之后发出去了。
   - 标成必须连上的 MCP 服务在启动成功的事件上是没连上：交出的是启动失败，进程被停掉，一条输入都没有发出过。
   - 启动命令还没发出去时停这条会话：没有命令发出，交出「结束了」，原因是使用者停的。
7. 可靠交付，每条都最后恰好处理一次：
   - 原始事件入库之后、查 git 返回之前重启；git 返回之后、使用者认领之前重启；使用者的事务回滚。
   - 同一个事件交给使用者两次：第二次认领返回「已经处理过」。
   - 一条会话最前面的事件处理出错：它后面的事件不交付，别的会话的照交；两个使用者各只收到自己的。
   - 两条输入先后失败：两个事件都在。会话恢复过一次（第 4 期）之后第二次丢：第二个「结束了」也在。
8. Server 重启和结果不明：
   - 还没发出的输入发出去了；发出了没结果的是结果不明、没有再发。
   - 输入发出去、回执到之前重启：设备连上来、补发的原生消息里有这条输入：它是送达，没有交出过「结果不明」的事件。补发完了仍然没有它：这时才交出。
   - 一条输入已经因为原生消息改成送达，之后它的发送命令超时返回：还是送达，没有「结果不明」的事件。
   - 意外的请求入库之后、拒绝发出之前重启：重启后拒绝发出去了。
9. git：第二次回合结束，HEAD 变了：事件上写着变了。查 git 超时：事件在 5 秒时照交，不带 git 的事实，下一次的「变没变」是不知道；迟到的结果没有写进去。关掉观测的会话一次都没查。连着两个回合结束、第一个的查询还没回来：第二个的不并行发，它的事件最晚也在自己入库后 5 秒交出。补发的旧回合结束不查。
10. 结束的原因：协议的六种各归到哪一种；没有人要求而收到的 `stopped` 归 `lost`；使用者要求停之后收到 `halted`，原因还是 `halted`，事件上另写着是使用者要它停的。「结束了」的事件上有当时在不在工作、后台任务数、还排着的输入和交出去没处理的输入。
11. 一条多段文字的回复、一条先说话再调工具最后只说一句的回复、一个没有文字的回合、Codex 没有标 `final_answer` 的回合：回复全文各是什么，期望值是对着原始样本手写的。
12. 接线：
    - 旧会话模块和它的全部测试不改就过；新旧两种会话在同一个 Dispatcher 连接上各收各的事件，重连后各报各的已确认序号。
    - 新会话收到带额度的原生事件：额度记下了，设备页的额度会刷新，事件正常确认。
    - 设备页的进程列表里没有新会话的进程，它也不在「没人管的」那一栏；设备的运行中会话数包括新会话。
    - 应急停会话的命令停得掉新会话，并且等到它真的结束才返回。
    - 包的 schema 和迁移建出来的表一样（K23）；故意改掉一个外键的动作，测试报得出是哪张表的哪一项。
13. 对着真实的 claude 和 codex 各开一条带 MCP 的会话：送一句、回合中再送一句、打断、停，事件和 session item 都对；claude 的回合中那一句归进了正在跑的回合。

对应 `prd.md` 第 10 节里要它托底的几条：13（打断）、34（回合中送达）、35（回复带 git 的事实）。

## Tech Design

### 现状

- **事件入口**：`apps/server/src/runtime.ts` 给网关填钩子：`onHello` 调 `sessions.reconcile`，`onEvent` 调 `sessions.handleEvent`，`onInvalidEvent` 调 `sessions.handleInvalidEvent`。`onEvent` 是同步的，返回一个序号，网关立刻向 Dispatcher 确认（`apps/server/src/gateway/gateway.ts` 的 `handleEvent`）。旧模块按 `sessionId` 查 `sessions` 表，查不到就确认并丢掉。
- **连接建立时**：网关先调 `onHello`，再发 `welcome`，最后调 `onReady`（`gateway.ts`）。协议规定 `welcome` 之后才能发命令，Dispatcher 收到 `welcome` 才开始补发旧事件。hello 是整台设备的快照，每条会话有 `alive` 和 `lastSeq`。`apps/server/src/main.ts` 在监听之前调 `recoverAfterRestart()`，那一刻没有设备连着。
- **发命令**：只有 `DispatcherGateway.sendCommand(deviceId, name, payload, timeoutMs?)`。不排队、不重发。错误分两类：写出去之前的（`dispatcher_offline`、保护拒绝的 `claude_halted`），和写出去之后的（`command_timeout`、`dispatcher_disconnected`），后一类不能说明 Dispatcher 没执行。Dispatcher 正在退出时对新的启动报 `shutting_down`。发之前过 `beforeCommand` 钩子，现在是 `apps/server/src/domain/claude-guard.ts` 的 `guardCommand`。
- **Dispatcher 这边的顺序**：两个驱动都保证打断之后到的输入排在打断之后；命令按到达的先后处理。输入的回执最长等 25 秒。`session.start` 可以不带 `prompt`，只把会话开起来。对一条它不知道的会话发停或打断，返回 `session_not_found`。
- **claude 怎么报一条输入**（`kb/docs/claude-code-behavior.md` B2、N8、N9，实测）：
  - 驱动在 `command_lifecycle` 的 `queued` 就给回执：那时输入只是进了 claude 的队列。
  - 回合结束的 `result` 上有 `user_message_uuids`，列着这个回合处理的全部输入，回合中途并进来的也在。空闲时连送两条是两个回合，各带各的。
  - 出错的回合 `subtype` 仍是 `success`，要看 `is_error`。
  - SDK 的说明里有两种 `result` 没有这个字段：送达失败的，和进程崩掉后补出的。
  - 不带 `prompt` 启动时，`system/init` 要等第一条输入才出现；它之前没有任何消息说 MCP 服务连上没有。SDK 有 `mcpServerStatus()` 可以主动查。
- **codex 怎么报**：没有输入的 ID。回合有自己的 ID（`turn/started`、`turn/completed`）。`turn/completed` 可能比 `turn/start` 的回执先到；先打断再送时，驱动等被打断的回合结束才把新输入交给 codex（`apps/dispatcher/src/agents/codex/driver.ts`）。
- **适配层**：第 2 期之后在 `packages/sessions/src/adapters/`。`deriveView` 把一条原生消息变成 item 和几个标记（`turnActive`、`backgroundTasks`、`contextUsage`、`rateLimit`）。claude 的 `turnActive` 要到第一条主 assistant 消息才是真，输入送达之后可能要等几十秒。claude 被打断的回合以 `error_during_execution` 结束，适配层靠调用方给的 `interruptPending` 把它认成被打断。codex 的最终回复是 `phase` 为 `final_answer` 的 `agentMessage`，`turn/completed` 的 `turn.items` 只是一份摘要（`itemsView` 是 `summary`，录下的样本里是这个回合的 `agentMessage`；`turn/started` 上是 `notLoaded`、空的），不是全部的 item，含义也没有文档，不靠它；现有的 item 也没有存 `phase`。
- **item 的存法**：旧表 `session_items` 除了 `data` 还有 `detail`、`toolUseId`、`requestId`。送达状态对外四种：`pending`、`delivered`、`failed`、`unknown`（`packages/http/src/sessions.ts` 的 `Delivery`）。
- **全机一份的**：Claude 的保护状态在 `devices.claudeGuard`；额度由 `apps/server/src/domain/agent-quota.ts` 的 `recordQuota` 在入库的事务里写，它把 `event.sessionId` 写进一个指向旧 `sessions` 表的外键列，返回变没变，旧模块在提交之后推一次设备的更新。
- **设备页**：`apps/server/src/domain/monitor.ts` 拿进程组的 `sessionId` 只查旧表，查不到的列成没人管的，用户可以点「结束」。`@vibench/http` 的 `DeviceProcess.session` 必填 Issue 的字段。`apps/server/src/domain/devices.ts` 的 `runningSessions` 只数旧表，移除设备时靠它拦。
- **应急停会话**：`apps/server/src/cli/stop-session.ts` 只是发一条管理命令的客户端；按会话分流的地方在 `runtime.ts` 的 `stop_session`，它等进程真的结束才返回。
- **git**：`project.status { path }` 返回 `currentBranch`、`head`、`dirty`，还没有提交的仓库 `head` 是空，不是仓库时报 `not_a_git_repo`。
- **时间和定时**：`createRuntime` 收 `now`；定时器在 `runtime.listen()` 里装、`close()` 里清，都能用 `tickMs: 0` 关掉。`close()` 先关会话模块再关网关。
- **测试**：`apps/server/test/support/` 有 `harness.ts`（内存库、`Clock`）、`fake-dispatcher.ts`（能扣住和放行命令、发原生消息）。

### 方案

包里一个对象 `Sessions`，由 `createSessions(host)` 造出来。它不知道 Issue，也不知道 Coordinator。总 plan 的 K7 到 K13、K19 到 K21、K23、K24 在这里落地。

**事务和「提交之后」**（K11）。数据库没有提交之后的钩子。包里带事务的函数只写数据，并用 `queueMicrotask` 登记一次「待会儿看这条会话一眼」：它排在当前这段同步代码之后，届时按库里的状态决定发什么命令。调用方的事务回滚了，它什么都看不到，也就什么都不发。所以事务的回调里不能有 `await`。漏掉的由 `tick` 和 `recoverAfterRestart` 补。

**开和启动**。`open` 只建一行（`starting`）。之后那「一眼」看到它，按这个先后做：

1. 设备不在线、或者是 claude 的会话而这台设备被暂停了：不发，留着。
2. 向 host 要这台设备上 Server 的地址（要在确认在线之后要：不在线时这个地址算不出来）。没有可用的地址：启动失败。
3. 把 `run_seq` 加一、记上 `start_sent_at`，提交，再把不带 `prompt` 的 `session.start` 交给网关。

启动命令的结果按错误的种类分：

| 结果 | 怎么办 |
|---|---|
| 成功 | 等 `session.started` 的事件。它可能比命令的结果先到，以事件为准 |
| 写出去之前被拒：`dispatcher_offline`、`claude_halted`、`shutting_down` | 当成没发过：清掉 `start_sent_at`，留着，条件好了再发 |
| 写出去之后没有回音：`command_timeout`、`dispatcher_disconnected` | 不动。等 `session.started`，或者等下一次对账。`tick` 看到 `start_sent_at` 过了 `startTimeoutMs`（默认 2 分钟）、设备在线、仍然没有消息：发 `session.stop`，按启动失败 |
| 别的明确的错误 | 启动失败 |

`session.started` 入库时：记上 harness 的会话 ID；看它带的 MCP 服务状态（第 1 期在这个事件上加的），标成必须连上的有没连上的，就发 `session.stop`、按启动失败；都连上了，写一条 `started`，查一次 git 记下基线（开着观测的话），再把排着的输入按先后发出去。查 git 由这个事件触发，不等启动命令返回。

启动失败：会话记成 `ended`、原因 `failed`，标成死的（`dead`），排着的输入都记成 `failed`，只写一条 `start_failed`，带原因、原始的错误和这些输入的 ID。不另写 `ended`，也不为每条输入各写一条。之后这次启动再来的任何结束事件只入库、不交付：会话已经是 `ended`。

**发命令的道**（K10）。每条会话在内存里有一条道，四条规则：

- 命令按调用的先后发出，不等上一条的结果。
- 启动是例外：它成功之前，后面的命令都不发。
- 发之前按当时的状态再判断一次，不按排进去时的状态。
- 这条会话的旧事件还没补完时不发（见「连接建立时」）。

落库的是意图，不是道本身：

| 意图 | 落在哪 | Server 重启之后 |
|---|---|---|
| 启动 | 会话行的 `starting`、`start_sent_at` | `start_sent_at` 空的接着发；有值的等对账 |
| 输入 | `as_items` 里的一条，带送达状态和先后（`ord`） | `queued` 的接着发；`sending` 的改成 `unknown` |
| 打断 | 会话行的 `interrupt_pending`、`interrupt_turn`（它针对第几个回合）、`interrupt_after`（它排在哪条输入之后）、`interrupt_seq`（第几次打断） | 针对的回合已经结束：清掉，不发。否则重发，先后按 `interrupt_after` |
| 停 | `stop_requested` | 重发 |
| 拒绝一个意外的请求 | `pending_declines` | 重发 |

打断的四列各管一件事：

- `interrupt_pending`：命令还没有结果。有结果就清。
- `interrupt_turn`：打断针对的那个回合的编号（`turn_count + 1`）。适配层要的 `interruptPending` 就是「现在的回合等于 `interrupt_turn`」，所以命令有了回执之后，那个回合以 `error_during_execution` 结束时仍然认得出是被打断的。那个回合结束、会话安静下来（写 `settled`）、或者会话结束时清。
- `interrupt_after`：打断调用时这条会话上最后一条输入的 `ord`。同一个事务里「送、打断、再送」，提交之后只看得到最终的状态，靠它排出先后。
- `interrupt_seq`：每次返回 `turn` 的 `interrupt` 调用加一。发命令的道按它去重，不按回合：同一个回合第二次打断（包括第一次没有回音、使用者又试了一次）会真的再发一次 `session.interrupt`；同一次调用的命令只发一次，重启后待发的也只发一次。命令的结果只清它自己那一次的意图，前一次晚到的结果不清后一次的。（第 3 期复审 R24）

`interrupt` 只打断回合，按调用那一刻的事实分三种，返回值说明是哪一种：

| 那一刻 | 做什么 | 返回 |
|---|---|---|
| 会话是 `running`，并且有一个回合可打断：在回合里；或者有排着的、交出去了还没有归属的输入（`queued`、`sending`、`delivered`、`unknown`）。claude 收下输入到第一条 assistant 消息之间适配层说它不在回合里，靠后一条认出来 | 记这四列（`interrupt_seq` 加一），发 `session.interrupt` | `turn` |
| 会话是 `running`，没有回合，只有后台任务在跑 | 不发命令。协议的打断停不了后台任务 | `background_only` |
| 别的：空闲着、`starting`、已经 `ended` | 不发命令 | `idle`、`not_running` |

`get` 的返回里有 `interruptible`，就是第一行的条件，使用者拿它决定给不给打断的入口。一条 `unknown` 的输入其实没送到时，`interrupt_turn` 会记着一个没有开始的回合；会话随后安静下来时清掉，不会带到下一个回合上。

停：

- `start_sent_at` 还是空的：不发任何命令，直接记成 `ended`、原因 `stopped`。
- 否则记 `stop_requested` 和 `stop_after`（调用那一刻这条会话上最后一条输入的 `ord`），发 `session.stop`。返回 `session_not_found`：进程本来就不在，直接记成 `ended`。
- `stop_requested` 之后、结束事件到之前，不再发启动命令和输入。会话结束时，排着的输入里 `ord` 不大于 `stop_after` 的记成 `failed`，ID 列在 `ended` 上：停掉的是调用那一刻之前的话。
- 停之后才送来的输入（`ord` 大于 `stop_after`）不算在里面。这一期没有恢复，给一条要停的、已经结束的会话 `send` 都被拒绝；第 4 期起收下，等结束事件到了带着它回来，和释放途中来的输入一样。使用者 end 之后马上 reopen 再说话，靠的是这一条。
- 对已经 `ended` 的会话调 `stop`：不发命令，不改结束的原因和 `dead`，记上 `stop_requested`；还排着的输入记成 `failed`，各写一条 `input_failed`。第 4 期在这里取消它身上所有自动的事。
- `stop_requested` 在这条会话下一次启动命令发出时清掉。

**送达状态**：`queued`（还没交给网关）、`sending`（交了，没结果）、`delivered`（harness 收下了）、`failed`、`unknown`。改动都是有条件的：

- 回执成功：`sending` 改成 `delivered`。
- 命令明确失败：`sending` 改成 `failed`，写一条输入 `failed` 的事件。写出去之前被拒的（设备不在线、被暂停）退回 `queued`。
- 命令超时或连接断了：只有还是 `sending` 时才改成 `unknown`、写输入 `unknown` 的事件。已经因为原生消息改成 `delivered` 的不动。
- 原生消息里有它的 ID：`sending`、`unknown` 改成 `delivered`。已经为它写过输入 `unknown` 的事件而使用者还没认领的，那条事件作废；认领过的不管，使用者按它自己的规则处理（Coordinator 的做法见第 5 期）。
- `unknown` 不自动重发。

对外（`@vibench/http` 的 `Delivery`）`queued` 和 `sending` 都映射成 `pending`，契约不改。包的使用者要分清这两种时，读事件上的快照，或者调 `input(itemId)`。

**每条输入有自己的 ID**（K24）。`send` 建一条 item，返回它的 ID，使用者拿这个 ID 引用它，事件上列的也是它。item 的 ID 是自增的整数，和旧表 `session_items` 一样：`@vibench/http` 的 `Item.id` 是数字，分页的游标也是它，新旧会话的 item 才能用同一套接口和同一套 Web 代码（K13）。它只在 `as_items` 里唯一，对外引用一条 item 时总是连着会话 ID。包另向 host 要一个 uuid 存在这条 item 上，发 `session.send` 时作为 `inputId` 带上（第 1 期）；它只用来和原生消息对，不给使用者。适配层有一个新函数（`TurnReader.inputIds`），从一条原生消息里取三样：

- 这条消息提到了哪些输入的 ID（claude 的 `command_lifecycle`、user 回显、`user_message_uuids`）：证明它们被收下了，只用来改送达状态。
- 这条消息证明哪些输入进了这条会话的对话历史（`inHistory`）：恢复同一条 harness 会话之后，模型看得到它们。claude 是把输入当作 `user` 消息的回显；只有 `command_lifecycle` 的回执不算（`kb/docs/claude-code-behavior.md` F7：回合中途送进去、还没并进回合的输入，恢复之后模型看不到）。它只列有正面证据的：没列的意思是「不知道」，不是「没进」。包看到它就在那条输入上记 `in_history_at`，用在「进程没了时的快照」上（D277）。
- 这条消息是不是回合结束、它列的「这个回合处理了哪些输入」（claude 的 `result.user_message_uuids`）：用来定归属。字段不存在和是空数组不一样，前者返回「不知道」。

Codex 三样都返回空。claude 和 codex 的不同只写在各自的实现里（`adapters/claude/turns.ts`、`adapters/codex/turns.ts`），包的公共部分和使用者不按 Agent 分支；codex 以后能认出哪条进了历史，只改它自己的实现。

**入库**。一个原始事件在一个事务里：存进 `as_events`，过 `deriveView`，写 item（含 `detail`），改会话行，把要交给使用者的事件写进 `as_outbox`，把读到的额度交给 host 记。然后返回序号给网关去确认。重复的序号只确认。非法的事件存下原文、推进这条会话的序号，同样确认。已经 `ended` 的会话补发来的事件照常入库和确认。

**outbox**（K20）。要可靠交付的事件：`started`、`start_failed`、`turn_ended`、`settled`、`ended`、`input_failed`、`input_unknown`（第 4 期再加几种）。每条有四个状态：

- `waiting`：还不能交付，等一件事，带一个最晚放行的时间 `hold_until`。等 git 结果的 `turn_ended`，和等旧事件补完的 `input_unknown`。
- `ready`：可以交付。
- `consumed`：使用者认领了。
- `void`：作废，不再交付。

每条事件有一个 `dedupe_key`，同一条会话、同一种事件里唯一，重复入库不会多出一条。它用会话行上只增不减的几个计数编，不用时间，也不用「当前最后一个序号」：

| 事件 | `dedupe_key` |
|---|---|
| `started`、`start_failed`、`ended` | `run:<run_seq>`。一次启动最多一个结果、一次结束，不管是原生事件报的、命令报的还是对账认出来的 |
| `turn_ended` | `turn:<回合的编号>` |
| `settled` | `busy:<busy_seq>`。每进入一段工作 `busy_seq` 加一 |
| `input_failed`、`input_unknown` | `item:<item 的 ID>` |

每个事件的内容里都有：outbox 的 ID、会话 ID、`owner`、发生的时间。

交付：

- 每条会话只看它最早的一条还没了结的事件（`waiting` 或 `ready`）。是 `waiting`：这条会话后面的都等着。是 `ready`：交给处理函数；它出错或者没有认领，这条会话这一轮到此为止，下一次 `tick` 再交。别的会话不受影响。
- 处理函数按 `owner` 注册，一个使用者只收到它自己开的会话的事件。没有注册处理函数的 `owner`，事件留着。注册时排一次交付。
- 处理函数是同步的，在自己的事务里**先**调 `sessions.consume(tx, id)`：它把这一条从 `ready` 改成 `consumed`，返回改成了没有。返回「没有」就什么都不做。返回「改成了」再做业务的写入；写入出错，整个事务回滚，认领也跟着回滚。这样使用者不用自己记「处理过哪些」。
- Server 重启后，`ready` 的重新交付；等 git 的 `waiting` 直接变成 `ready`、不带 git 的事实。

只给界面刷新用的事件（新的 item、会话行变了）不进 outbox，在内存里发，丢了无妨。

**回合结束**。适配层认出回合结束的那一条消息时，同一个事务里写一条 `waiting` 的 `turn_ended`，带上这时就确定的东西。字段：`turn`（第几个回合）、`inputs`（处理了的输入的 item ID）、`inferred`（其中推断的那几条）、`unattributed`（交出去了、说不清归谁的输入的 ID，通常是空的）、`outcome`、`error`（出错的文字）、`reply`、`hasReply`、`contextUsage`、`backgroundTasks`、`at`；查到 git 之后再填上 `git`。

- **回合的编号**从 1 数。会话行上的 `turn_count` 是已经结束的回合数；「现在的回合」是 `turn_count + 1`，不管它开始了没有。事件上的编号就是这个数，写完事件再把 `turn_count` 加一。包给使用者一个 `currentTurn(sessionId)`，使用者在回合中记东西（比如 Worker 调了一次工具）用它。它的前提是事件按先后入库：上一个回合的结束还没入库时到的调用会记在上一个回合上，差一个，只影响那条记录挂在哪一块，不修。
- **item 属于哪个回合**记在 item 自己身上（`turn`），使用者读 item 时不用 `currentTurn` 去猜。输入之外的 item 在入库时记当时的 `turn_count + 1`；回合结束的那条消息产生的 item 也记这个数，然后才把 `turn_count` 加一。输入的 `turn` 是它的归属，归属定了才有。
- **怎么结束的**：`completed`、`interrupted`、`error`、`usage_limit`。claude 出错看 `is_error`，不看 `subtype`；错误的文字是 `result` 里的那一段。codex 出错带 `turn.error` 的文字；这一期认不出 codex 的撞额度，一律是 `error`。

**这个回合处理了哪几条输入**，两种来源，一条输入只归一次：

1. **回合结束的消息自己列着**（claude 的 `result.user_message_uuids`）：列着的、对得上这条会话的输入归给这个回合。没列着的不归，哪怕它已经送达：它在 harness 的队列里，会出现在后面的回合上。
2. **推断**：回合结束的消息没有这张清单时（Codex 的全部回合；claude 那两种没有字段的 `result`）。候选是这条会话上交给了 harness（`delivered`、`unknown`）、还没有归属的输入，加上 `sending` 而且交出的时间早于这个事件入库的。
   - 恰好一条：归给这个回合，标成推断的。
   - 不止一条：一条都不归，都记成归属不明，以后也不再当候选；它们的 ID 列在事件的 `unattributed` 上。
   - 一条都没有：这个回合没有输入。

先打断再送的那条输入不会被误归：驱动等被打断的回合结束才把它交给 codex，那时它还是 `sending`，但包把「发出打断之后才交给网关的输入」排除在被打断的那个回合的候选之外（它们的 `ord` 大于 `interrupt_after`）。

一个回合可以一条输入都没有：后台任务结束后 harness 自己开的回合。

**提交之后查 git**：

- 查询不走发命令的道。同一条会话的查询不并行：上一条还没回来，下一条就不发。
- 每条 `turn_ended` 从入库起最多等 5 秒（`hold_until`），排队等前一条的时间也算在里面。所以一个回合结束的事件最晚 5 秒交出，不随积压的回合数增长。
- 查到了、而且这一条还是 `waiting`：把分支、HEAD、没提交的改动数填进去，和会话行上的基线比出「变没变」，更新基线，变成 `ready`。这一条已经不是 `waiting` 了（超时放行了、Server 重启放行了）：结果丢掉，不动基线。
- 到了 `hold_until` 还没有结果，或者没查到（设备不在线、不是仓库）：不带 git 的事实，变成 `ready`，并把基线清掉，下一次的「变没变」是不知道。
- 补发来的旧回合结束（序号不大于这次连接 hello 里这条会话的 `lastSeq`）：不查，不带，基线清掉。用序号判断，不比两台机器的时钟。
- 这条会话关掉了观测：不查，写进去就是 `ready`。
- 基线记的是「上一次看到的 HEAD」，它可以是空的（仓库还没有提交）；「没有基线」是另一回事，两样分开存。

**回复全文**由适配层的一个新函数给。claude 取 `result` 消息的 `result` 字段。codex 的 `turn/completed` 带的只是一份摘要（见「现状」），不拿它当回复的出处，所以入库这个回合的每条 `agentMessage` 时，把最新的一条 `final_answer` 记在会话行上；没有标 `phase` 的，记最后一条 `agentMessage`；回合结束时取出来、清掉。没有就是空，并且事件上写明这个回合没有最终的回复。出错的回合，文字放在错误里，回复是空。

**在工作和安静下来**（`settled`）。会话行上的 `busy_since` 有值就是在工作。

- 进入：没结束的会话（`starting`、`running`），下面任何一样从没有变成有时，`busy_seq` 加一、记 `busy_since`、清 `quiet_since`：
  - 有 `queued`、`sending` 的输入。
  - 有 `delivered`、还没有归属、也没有记成归属不明的输入：harness 收下了，还没处理完。claude 在第一条 assistant 消息之前适配层说它不在回合里，靠这一条兜住。
  - 在回合里（适配层的标记）。
  - 后台任务数大于零。
- 稳定：这四样都没有了，在会话行上记 `settle_due_at`（现在加 `settleMs`，默认 3 秒），并记下是因为什么空下来的（`settle_cause`：回合结束、后台任务清零、输入失败或不明）。四样里任何一样又有了，清掉这个时间。
- `tick` 到了 `settle_due_at` 还是这样：写一条 `settled`，清 `busy_since`，记 `quiet_since`。例外：这条会话有 `input_unknown` 还在等（设备连着在补发，或者断开还在 30 秒里）时不到期，跟着它一起等，`tick` 先放行到点的等待事件、再算这一条。补完没有那条输入的，下一个 `tick` 写 `settled`；设备不回来，30 秒到了两条一起放行。这段时间 `working` 还是真、`quiet_since` 是空，第 4 期的空闲释放最多晚 30 秒。（第 3 期复审 R23）
- 后台任务结束后 claude 常在两秒左右自己再开一个回合（`kb/docs/claude-code-behavior.md` D4），所以不能一清零就算安静。
- `failed`、`unknown` 的输入不算「还没出结果」。一条 `unknown` 的输入后来被原生消息认回来、而它还没处理：重新进入工作，是新的一段。还在等补发时就被认回来的（上一段的 `settled` 还没写）算同一段，`busy_seq` 不变。
- 进程没了（`ended`）时：先把当时的事实记进 `last_end`（见下），再清 `busy_since`、`settle_due_at`、回合和后台任务数。结束之后不会再有 `settled`。

**进程没了时的快照**。写 `ended` 的同一个事务里，把这几样存进会话行的 `last_end`，也放在事件上：

- `wasWorking`：在回合里；或者后台任务数大于零；或者有收下了没处理的输入；或者正等着稳定而原因是后台任务清零。只是排着输入、输入刚失败、回合刚正常结束还在等稳定，都不算：那时旧进程并没有在做事。
- `backgroundTasks`：丢了几个。说的是 harness 不再跟踪的任务数，脱离出去的子进程不一定死了。
- `stopRequested`：是不是使用者要它停的。它和结束的原因分开：使用者要求停之后进程以 `halted`、`failed` 结束的，原因照实记，这一项是真。
- `failed`：跟着这次结束记成失败的输入的 ID（使用者要它停时 `ord` 不大于 `stop_after` 的；第 4 期起还有原因是 `failed`、不是使用者要它停的时排着的）。它们不再各报一条 `input_failed`。
- `queued`：还排着、没有记成失败的输入的 ID。这一期没有恢复，结束时排着的输入都记成失败，这一项总是空的；第 4 期起，会带着会话回来的留在这里。
- `handed`：交出去了（`sending`、`delivered`、`unknown`）还没有归属的输入的 ID。第 4 期起，这次运行结束时它们都记成归属不明，之后的回合不再把它们当候选。
- `inHistory`：`handed` 里已经进了对话历史的那几条（`in_history_at` 不空）。多半是开启了当时那个回合的那句：同一条会话回来、送了「接着做」之后，模型会接着做它；`handed` 里其余的，回来之后多半看不到。只是事实，包不按它改恢复的做法（D277）。

第 4 期按 `last_end` 决定之后怎么办；使用者按事件上的这份判断。之后新来的输入、迟到的回执都不改它。

**连接建立时**。分两步，因为 `welcome` 之前不能发命令：

1. `reconcile(hello)`（`onHello` 里，只写数据）。对这台设备上包里每条 `running` 的、和发过启动命令的 `starting` 的会话：

   | hello 怎么说 | 怎么办 |
   |---|---|
   | 活着 | 回已确认的序号 |
   | 不在了，`lastSeq` 比包存的大 | 回已确认的序号，记下要补到哪（`replay_until`），先等 |
   | 不在了，没有要补的；或者 hello 里根本没有它 | 从没启动成功过的（没有 `session.started`）：当成启动命令没送到，清掉 `start_sent_at`，之后重发。启动成功过的：记成 `ended`、原因 `lost`，写一条 `ended` |

   反过来，包里已经 `ended` 而 hello 说还活着的：回已确认的序号，之后发一条 `session.stop` 收掉它。启动命令还没发出去的不参加对账。
2. `deviceReady(deviceId)`（`onReady` 里，`welcome` 之后）：让这台设备上的道接着发。

`replay_until` 记在内存里（Server 重启后设备会重新 hello）。一条会话的序号追到了它，就算补完；补完之后还是「不在了」而没有收到结束事件的，按上表最后一行办。补完之前这条会话不发任何命令，等旧事件补完的 `input_unknown` 也在这时放行：还是 `unknown` 的变成 `ready`，已经认回来的作废。

Server 重启时把 `sending` 改成 `unknown` 的那一批，它们的 `input_unknown` 写成 `waiting`，`hold_until` 是 `replayGraceMs`（默认 30 秒）之后：设备一直不连上来，到点照样放行。

**结束的原因**。协议的 `session.ended` 有六种原因。包先取原生的原因，再看是谁要求的：

| 协议的原因 | 包记成 |
|---|---|
| `halted` | `halted`。不管有没有 `stop_requested` |
| `failed` | `failed`。不管有没有 `stop_requested` |
| `stopped`，有 `stop_requested` | `stopped` |
| `stopped`，没有人要求 | `lost` |
| `lost`、`shutdown`、`exited` | `lost`；有 `stop_requested` 的记成 `stopped` |

原样的原因、退出码和错误留在事件和会话行上给人看。被单独杀掉的 Agent 进程，Dispatcher 报的是 `failed`（退出码不是零），不是 `lost`。

原因说的是进程怎么没的。之后怎么办另看有没有 `stop_requested`：有，就按使用者停的办（排着的输入按 `stop_after` 记成失败；第 4 期取消它身上所有自动的事），不管原因是哪一种。`ended` 的事件上两样都带着。

**MCP**（K21、K4）。启动选项里 MCP 服务存的是名字、Server 上的路径、是不是必须连上。每次发 `session.start` 时，包向 host 要这台设备上 Server 的地址，拼出 `url`；算出凭据放进 `env` 的 `VIBENCH_MCP_TOKEN`，每个服务的 `bearerTokenEnv` 填它。凭据是 `<会话 ID>.<base64url(HMAC-SHA256(密钥, "vibench-mcp:" + 会话 ID))>`，验的时候恒时比较。它只证明「这是包开的哪一条会话」；这条会话还算不算数，由使用者接着查。

**发不出去时留着**。发启动命令或输入之前问两件事：设备在不在线；是 claude 的会话时这台设备是不是被暂停了。有一样不行就不发，输入留在 `queued`，启动留在 `starting`。Dispatcher 自己拒绝的（返回 `claude_halted`、`shutting_down`）走同一条路。停和打断不受暂停拦着。这一期被挡住时不交事件；`blocked(sessionId)` 读得出现在是哪一样挡着。它按这台设备此刻的状态算，不管这条会话现在有没有命令要发：使用者拿它判断「这条会话的设备现在够不够得着」。还没有会话时用 `deviceBlocked(deviceId, agent)` 问同一件事。

Claude 的暂停在包里只有这一道门（D233）。暂停解除之后，留着的命令由下一次 `tick` 照常发出；包不记哪条会话被挡过，没有「批准」这回事。要不要在暂停时把整件事停下、之后由谁重新开始，是使用者的规则（Coordinator 的在第 5 期）。第 4 期加上离线的「在等」事件和宽限。

**意外的请求**。收到 `session.request` 事件：item 照常由适配层产生，同一个事务里把请求的 ID 记进 `pending_declines`。提交之后包调 host 的 `declineRequest`（拼拒绝的回答要用 Server 留着的那一半适配层），经 SessionRunner 发回去；有了结果、请求被取消、或者会话结束，从 `pending_declines` 里去掉。返回「没有这个请求」当成已经办完。

**关掉**。`close()` 之后包不再发命令、不再交付，还在路上的命令的结果都丢掉：Server 关闭时网关会把所有等着的命令判成断线，不能让它们把输入写成 `unknown`、把启动写成失败。测试里「重启」也靠它丢掉旧实例。

被否决的：

- 每条命令等上一条的结果再发：急刹车最长要等一条输入的回执 25 秒。
- 回合结束立刻交出事件、git 的事实晚一步再补：使用者要处理两次，而 Thread 上的 entry 写入后不改（`foundation/08-thread.md`）。
- 把查 git 和发命令放在同一条道上：一次查询能把打断挡住 5 秒。
- 凭回执定归属：回执在输入进队列时就到了，那时不知道哪个回合会处理它。
- 给所有命令一个统一的、持久的先后表，每个控制意图绑定进程的代次：输入本来就有先后，打断记下它针对的回合和排在哪条输入之后就够了。
- 给 Codex 的回执加上回合的 ID：要改协议和驱动；Codex 只当 Worker，归属说不清只影响 Thread 上那条回复指向哪句话。

### 数据变动

四张新表，定义在 `packages/sessions/src/schema.ts`，迁移由 Server 生成到 `apps/server/drizzle/`。没有指向包外的外键（K19）。

**`as_sessions`**

| 列 | 说明 |
|---|---|
| `id` | `as_…` |
| `owner` | 使用者给的一个字符串，包不解读。带索引 |
| `device_id`、`cwd`、`agent`、`model`、`effort` | 快照，创建后不改。`device_id` 是 host 给的字符串 |
| `launch` | JSON：`systemPrompt` 或 `systemAppend`、MCP 服务（名字、路径、是不是必须连上）、`mcpStrict`、`builtinTools`、`loadSettings`、`interactive`、`ensureCwd`、`claudeRuntime`。每次启动原样再传 |
| `observe_git` | 回合结束时查不查 git |
| `agent_session_id`、`transcript_path` | harness 自己的会话 ID |
| `status`、`end_reason`、`error`、`ended_at`、`dead` | `starting`、`running`、`ended`；结束的原因：`stopped`、`lost`、`failed`、`halted`。第 4 期再加 `released`。`dead`：这条会话不能再用了，`send` 拒绝 |
| `run_seq`、`start_sent_at`、`started_at` | 第几次启动；这一次的启动命令交给网关的时间（空表示还没发出去）；这一次什么时候启动成功的 |
| `turn_active`、`turn_started_at`、`turn_ended_at`、`turn_count` | 回合。`turn_count` 是已经结束的回合数 |
| `turn_reply` | codex 用：这个回合到现在为止的最终回复 |
| `interrupt_pending`、`interrupt_turn`、`interrupt_after`、`interrupt_seq` | 打断：命令还没有结果；针对第几个回合；排在哪条输入之后；第几次打断（发命令按它去重） |
| `stop_requested`、`stop_after` | 使用者要它停；停的是哪条输入之前的话 |
| `pending_declines` | JSON：还没拒绝完的意外请求的 ID |
| `background_tasks` | 还在跑的后台任务数 |
| `busy_seq`、`busy_since`、`quiet_since` | 第几段工作；这一段从什么时候开始；安静下来的时间。还没工作过的会话两个时间都是空的 |
| `settle_due_at`、`settle_cause` | 到这个时间还空着就算安静下来；是因为什么空下来的 |
| `last_end` | JSON：上一次进程没了时的事实（`wasWorking`、`backgroundTasks`、`stopRequested`、`failed`、`queued`、`handed`、`inHistory`、`runSeq`、`at`）。`get` 原样给出 |
| `last_output_at`、`activity`、`activity_since` | 最近一次有输出的时间；正在做的那一步，和这一步从什么时候开始（`activity` 的文字变了才更新，同一步里后来的输出不动它；界面写「Edit search.ts · 1 分钟」用，第 11 期）。只有产生了 item 的原生消息才更新 `last_output_at`（Agent 的文字、工具调用和它的结果、后台任务的输出）；只改状态、不产生 item 的（`system` 的几种通知、额度观察）和输入都不算输出。每次启动成功时清掉，新的一段不沿用上一段的时间 |
| `context_usage`、`rate_limit` | JSON。前一个存适配层给的观察原样（`usedTokens`、`windowTokens`、`estimated`、`cacheTtlMinutes`、`at`），`get` 另外算出 `percent` 和 `promptCacheExpiresAt`，算法和 `apps/server/src/domain/views.ts` 现有的一样；后一个是最近一次读到的额度观察，第 4 期算等到几点要用 |
| `git_base` | JSON：上一次看到的 HEAD（可以是空）；整列是空表示没有连续的基线 |
| `last_seq` | 已入库的最后一个事件序号 |
| `created_at`、`updated_at` | |

**`as_events`**：`session_id`、`seq`（两列一起唯一）、`name`、`payload`、`at`。原始事件。

**`as_items`**：`id`（自增的整数）、`session_id`、`ord`、`kind`、`tool_use_id`、`request_id`、`data`、`detail`、`delivery`、`input_uuid`（同一条会话里唯一）、`sent_at`（交给网关的时间）、`turn`（属于第几个回合：输入是被哪个回合处理的，别的是入库时的那个回合）、`turn_inferred`、`turn_unknown`（归属不明，不再当候选）、`in_history_at`（适配层证明这条输入进了对话历史的时间，空是不知道；D277）、`origin`、`created_at`、`updated_at`。`(session_id, turn)` 带索引。

**`as_outbox`**：`id`（自增，就是交付的先后）、`session_id`、`owner`、`kind`、`payload`、`dedupe_key`（`(session_id, kind, dedupe_key)` 唯一）、`state`、`hold_until`、`created_at`。

`apps/server/src/ids.ts` 的 `IdPrefix` 加 `as`。

### 逻辑变动

**`packages/sessions`**（在第 2 期的骨架上加）

| 文件 | 内容 |
|---|---|
| `src/host.ts` | host interface：数据库连接、`now()`、`newId()`、`newUuid()`、密钥、`runner`、`serverUrl(deviceId)`、`claudeBlocked(deviceId)`、`recordQuota(tx, …)`、`declineRequest(…)`、`codexDeclined`（Codex 的请求 Vibench 回答不了时的文字，类型是本包的 `DeclinedText`；包用它建 Codex 的适配器 `codexViewAdapter({ declined })`，入库时过 `deriveView` 要用。文字由 host 给，包不引用 `@vibench/prompts`，K15）、几个时长（`settleMs`、`startTimeoutMs`、`replayGraceMs`，都有默认值）、日志 |
| `src/runner.ts` | `SessionRunner`：`start`、`send`、`interrupt`、`stop`、`answer`、`gitStatus`、`online(deviceId)`。每个方法返回成功或错误码，不抛。第 9 期再加两个送附件的方法 |
| `src/schema.ts` | 四张表 |
| `src/open.ts`、`src/input.ts`、`src/control.ts` | 开；送输入；打断和停。第一个参数是调用方的事务 |
| `src/lane.ts` | 每条会话发命令的道，和重启后从数据重建它 |
| `src/ingest.ts` | 一个事件入库 |
| `src/attribution.ts` | 输入的送达和归属 |
| `src/turn.ts` | 回合结束之后查 git、把 `waiting` 变成 `ready` |
| `src/busy.ts` | 在工作、安静下来、进程没了时的快照 |
| `src/outbox.ts` | 写入、交付和认领 |
| `src/reconcile.ts` | 连接建立时对账；设备可以发命令了；Server 重启后的整理 |
| `src/credential.ts` | 凭据 |
| `src/adapters/` | 加三个函数，claude 和 codex 各一份：取最终回复；从一条原生消息里取提到的输入和回合处理的输入；从 `session.started` 里取 MCP 服务的状态 |
| `src/testing.ts` | 见下 |
| `src/index.ts` | 见下 |

`createSessions(host)` 返回的对象：

- 使用者调的，都能在调用方的事务里调：`open(tx, opts)` 返回会话 ID；`send(tx, sessionId, text, { origin })` 返回输入的 item ID（整数）；`interrupt(tx, sessionId)` 返回它做了什么（`turn`、`background_only`、`idle`、`not_running`）；`stop(tx, sessionId)`。
- 读：`get(sessionId)`（含 `dead`、`working`、`interruptible`、是不是在回合里、`replaying`：这条会话的旧事件还没补完）、`currentTurn(sessionId)`、`input(sessionId, itemId)`（送达状态五种原样、交给网关的时间、归属）、`blocked(sessionId)` 和 `deviceBlocked(deviceId, agent)`（`claude_halted`、`device_offline` 或空）、`runningCount(deviceId)`。读的函数都接受一个可选的事务。
- 读 item，给界面和使用者共用：
  - `items(sessionId, { before?, after?, limit?, upToTurn?, detail? })`：按 item 的 ID 分页，形状和现有的 `listItems`（`apps/server/src/domain/sessions/service.ts`）一样，含它算的 `turnsBefore`。`upToTurn` 只给 `turn` 不大于它的；`detail` 默认不带。
  - `item(sessionId, itemId, { detail? })`：一条，默认带 `detail`；host 发推送时传假（推送里的 item 和列表里的一样不带）。item 不属于这条会话时是空。
- 事件：`onEvent(owner, fn)`、`consume(tx, id)`（返回认领到了没有）、`onChange(fn)`（只给界面刷新用，一律在提交之后发；内容是会话 ID、`owner`、这次新建的 item 的 ID 和改了的 item 的 ID（分开两组，host 要分别发成新建和更新两种推送）、会话行变没变）。
- 凭据：`credentialOf`、`verifyCredential`。
- 给 host 调的：`owns(sessionId)`、`handleEvent`、`handleInvalidEvent`、`reconcile(hello)`、`deviceReady(deviceId)`、`describe(sessionId)`（哪台设备、哪个 Agent、活着没有、`owner`）、`recoverAfterRestart()`、`tick(now)`、`close()`。

`tick(now)` 这一期做五件事：把到点的 `settled` 写出来；把过了 `hold_until` 还 `waiting` 的事件放行；重新交付没认领的事件；收掉启动命令发出去太久没有回音的会话；补发漏掉的命令（道在某一次被叫醒时出了错的）。

`./testing` 入口给使用者的测试用：

- 假的 SessionRunner：记下收到的命令；五种命令和查 git 都能单独扣住结果、指定返回哪个错误码；能让一台设备离线、连上来（带一份 hello）、补发旧事件；设备这一边的事件记录和 Server 的实例分开，Server「重启」后它还在。
- 「造一个回合的原生消息」的帮手，claude 和 codex 各一个：带回复、带工具调用、带后台任务；以出错、被打断、撞额度结束；带或不带输入的 ID；带 MCP 服务状态的启动成功。
- 「从同一个库重新造一个 `Sessions`」的帮手（先 `close()` 旧的），和「同一个事件交两次」的帮手。

**`apps/server`**

- `src/domain/agent-sessions.ts`（新）：实现 host interface 和 `SessionRunner`（包一层 `gateway.sendCommand`），造出 `Sessions`。`serverUrl` 用现有的 `AgentAccess.serverUrl`；`declineRequest` 用 Server 留着的适配层；`codexDeclined` 传 `apps/server/src/agents/codex/requests.ts` 里绑好 `@vibench/prompts` 文字的那个函数，和旧会话模块用的是同一个。另有给应急停用的一个封装：会话不存在、已经结束、设备不在线时报错，否则调 `stop` 并等到它 `ended`（最长 120 秒）。
- `src/domain/agent-quota.ts`：`recordQuota` 加一个可选的会话 ID 参数，新会话传空（那一列指向旧表）。host 的 `recordQuota` 调它，记下变没变；事件处理完之后变了就推一次设备的更新，和旧模块一样。
- `src/runtime.ts`：三个事件钩子先问 `agentSessions.owns(id)`，是就交给它，不是照旧；`onHello` 把两边回的会话清单合起来；`onReady` 调 `agentSessions.deviceReady`；`stop_session` 的管理命令按 `owns` 分流到上面那个封装。`listen()` 里加一个定时器调 `tick`，带 `tickMs` 选项；`close()` 里先 `agentSessions.close()`。
- `src/domain/claude-guard.ts`：`guardCommand` 遇到 `as_` 开头的会话，用 `agentSessions.describe` 查 Agent。
- `src/domain/monitor.ts`：进程组的 `sessionId` 是 `as_` 开头、而且 `describe` 说它活着的，不列进进程列表，也不进「没人管的」；经设备页结束进程的入口对它拒绝。已经不算数的（`describe` 说结束了）照旧列成没人管的。
- `src/domain/devices.ts`：`runningSessions` 加上 `agentSessions.runningCount(deviceId)`。
- `src/main.ts`：监听之前调 `agentSessions.recoverAfterRestart()`。

**`apps/dispatcher`**（单独提交）

- `src/session-manager.ts` 的 `stop`：现在它要求会话的 Agent 已经就绪，启动途中（大约两三秒）到的 `session.stop` 会报 `session_not_found`，而进程随后照样起来，成了没人管的。改成：会话登记了、还在启动中时，等启动有了结果再停，停完才返回。包把 `session_not_found` 当成「进程本来就不在」，靠的是这一条。
- `drizzle.config.ts` 的 `schema` 加上包的文件（不在 `src/db/schema.ts` 里再转出一遍，免得 drizzle-kit 看到两份）。生成迁移；`apps/server/AGENTS.md`「迁移」里生成迁移的那一步补上多个 schema 文件时路径怎么写。
- `test/migration.test.ts`（K23）：见下。
- `src/cli/sessions-real.ts`（新，和 `session-inspect.ts` 放在一起）：真实检查。在进程里起一个带临时库和临时 `VIBENCH_HOME` 的 runtime，起一个 Dispatcher 连上来（起法照 `apps/e2e/src/dispatcher.ts`），起一个 [spikes/mcp-server.ts](spikes/mcp-server.ts) 那样的服务，直接调 `Sessions` 的方法。

**迁移的差异检查**（K23）。建两个空库：一个跑 Server 的整条迁移链；一个从包的 schema 直接建表。后一个用 `drizzle-kit/payload/sqlite` 的 `generateDrizzleJson` 加 `generateMigration`（对着空快照生成建表的 SQL）；仓库里这个版本的 `drizzle-kit/api-sqlite` 没有建表的函数。比两边前缀是 `as_` 的表（按字面的前缀筛，SQL 的 `LIKE` 里下划线是通配符）：

- 表的集合。
- 每张表的列：按名字对，比类型（统一大小写）、能不能空、默认值（去掉无意义的括号和引号差别）、主键的顺序。不比列在表里的位置：后加的列迁移只能加在末尾。
- 索引：显式的比名字、列和顺序、唯一不唯一、`WHERE` 条件；SQLite 自动起名的按列的集合比。
- 外键：列的配对、指向哪张表、`on_delete`、`on_update`。

先用一份只是语句顺序不同的等价 DDL 确认它不误报，再分别去掉组合唯一约束里的一列、改一个外键的动作，确认它报得出是哪张表的哪一项。第 7 期把 Coordinator 包的表加进同一条测试。

### 实施步骤

每步先写测试。包的测试用假的 SessionRunner 和内存库。前三步先把语义钉死，再接网关。

- [x] 把第 1 期真实检查录下的原生消息序列收进 `packages/sessions/test/fixtures/`：claude 的空闲一条、回合中并进来、排到下一个回合、连送两条、一上来出错、被打断、带后台任务；codex 的一个回合、回合结束先于回执、先打断再送。每段配一份手写的期望（哪条输入归哪个回合、怎么结束的、回复是什么）
- [x] 适配层的三个新函数，对着上面的样本测
- [x] 四张表、host interface、假的 SessionRunner；Server 生成迁移（先读 `apps/server/AGENTS.md`「迁移」）；迁移的差异检查
- [x] 开和入库：开 → 不带 `prompt` 的启动 → `started` → 送一条输入 → item 都在
- [x] 启动的几种结果：明确失败、写出去之前被拒、没有回音后来成功、没有回音到时限、必须连上的 MCP 服务没连上、没发出去就被停
- [x] 送达状态的每一条有条件的改动；输入的归属：清单、推断的三种、不归两次
- [x] outbox：写入、`dedupe_key`、每条会话只交最早的一条、先认领再写、回滚后重交、重启后重交、作废、`hold_until`
- [x] 回合结束：`waiting` → 查 git → `ready`；5 秒的上限；迟到的结果；补发的不查；关掉观测；不并行
- [x] 在工作和安静下来；进程没了时的快照
- [x] 发命令的道：回合中送输入、打断不等回执、打断之后送；打断的四列；重启后重建先后
- [x] 连接建立时对账的三种情况和反过来的那一种；`welcome` 之后才发命令；补完之前不发；Server 重启造成的结果不明等补完再报
- [x] 结束的原因和优先级；停的几种情况：`stop_after` 之前和之后的输入、对已经结束的会话停；Dispatcher 的 `stop` 接得住启动途中的会话
- [x] 打断的三种返回；收下了输入、第一条 assistant 消息之前打断，回合以被打断结束；只剩后台任务时不发命令
- [x] item 的 `turn`；`items` 的分页和 `upToTurn`；`item` 带 `detail`
- [x] 发不出去时留着；意外的请求自动拒绝，跨重启；`close()`
- [x] 事务的约定：在调用方的事务里调、回滚后什么都不发
- [x] 凭据
- [x] Server 的接线：钩子的路由、连接建立时合并、`guardCommand`、设备页和运行中会话数、额度、应急停会话、定时器、重启后的整理。用 `apps/server/test/support/` 的 harness 和假 Dispatcher 测新旧并存
- [x] `src/cli/sessions-real.ts`，对着真实的 claude 和 codex 各跑一遍
- [x] 文档：包的 `AGENTS.md`；`kb/docs/server-internals.md` 里会话相关的入口（钩子怎么分流）
- [x] D277（第 7 期验证之后补的）：`TurnReader.inputIds` 加 `inHistory`，`as_items.in_history_at`（一次迁移），`last_end` 和 `ended` 加 `inHistory`。先写测试：两种实现共用一组契约测试，喂录下的样本：claude 开启回合的那句有回显，要列出；F7 录到的回合中途只有回执的那句，不列；codex 什么都不列；加一条 property test：`inHistory` 总是 `mentioned` 的子集。快照的测试加一条：`handed` 里两种都有时，`inHistory` 只列有回显的那条

### 测试与验证

| 验收标准 | 测试 |
|---|---|
| 1、3、4、11 | 包的测试：假 SessionRunner 按录下的原生消息序列发事件，断言交出的事件和 item。期望值是手写的，不用被测的函数算 |
| 2、6、8 | 包的测试：扣住命令的结果、指定错误码，断言哪些命令已经发出；`close()` 旧实例、从同一个库重新造一个来模拟重启 |
| 5、9 | 包的测试：假时间，直接调 `tick` |
| 7 | 包的测试：在三个位置各「重启」一次，最后数使用者那边的记录，每个事件恰好一条 |
| 10 | 包的测试：每种原生原因和有没有 `stop_requested` 的组合 |
| 12 | Server 的测试：同一个假 Dispatcher 上各开一条旧会话和新会话，交错发事件，重连；设备页；额度；应急停；`pnpm test` 里旧模块的测试不改 |
| 13 | `src/cli/sessions-real.ts`。回合中那一句用一个真的长工具（`sleep`）撑住回合，不靠固定的等待猜时机 |

对同一组原生消息，旧模块和包算出的 item 必须一样：加一个对照测试，喂同一段录下的消息，比两边的 item（含 `detail` 和工具结果的更新；随机的 ID 和时间归一之后比）。适配层是同一份代码，这条测试守的是入库那一层。

这一期改了 Server 的会话接线。除了脚本，按 `kb/docs/verification-steps.md` 用 `pnpm stack` 走一遍 Issue 的基本流程（启动、回合中说话、打断、空闲释放后恢复、Dispatcher 重启后恢复），确认旧会话没有被新的路由影响。

### 风险与待定

- **第一条输入之前查不查得到 MCP 服务的状态**，要第 1 期的真实检查确认：进程起来之后、没有任何输入时调 `mcpServerStatus()`，标成必须的服务这时是不是已经有了结果。查不到的话退到这样：在第一个回合的 `system/init` 里看，没连上就停掉会话，按运行中出错（`ended`、原因 `failed`）报，事件上带着已经交出去的输入。
- **MCP 服务晚起**（`kb/docs/claude-code-behavior.md` N4）：启动那一刻连不上的服务 claude 不保证自己连回来，没有工具时模型会把调用编成文字。包不处理：MCP 服务就是 Server 自己，发启动命令时一定在听；真连不上的由「必须连上」拦在启动时。
- **「打断之后的输入在打断之后到」靠的是 Dispatcher 两个驱动现有的保证**，包只保证不乱序地发出。这条保证有驱动自己的测试守着；真实检查里再验一次。
- **「恰好一次」要使用者配合**：同一条事件可能交给处理函数不止一次。使用者必须在自己的事务里先认领、再写入，两样一起提交或一起回滚。接口的说明里写清楚。
- **Codex 的归属是推断的**，回合中又送了话就说不清，那时回复不标是回哪一句。Codex 的撞额度这一期认不出，是普通的出错。
- **claude 那两种没有清单的 `result`**（送达失败的、进程崩掉后补出的）没有实测过长什么样，按推断的规则兜着。
- **`user_message_uuids` 是 SDK 公开类型里的字段，`command_lifecycle` 不是**。归属只靠前一个；后一个去掉了，只是「送达」确认得晚一点（等回执或回显）。
- **`pnpm session:inspect` 看不到新表的会话。** 第 7 期做试验台时一起做读取。
- **git 的事实说的是目录，不是这条会话**：几条会话共用一个目录时，别人的提交也会让 HEAD 变。包照实报，怎么措辞是使用者的事。
