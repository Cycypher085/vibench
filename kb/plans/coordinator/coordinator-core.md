---
created: 2026-11-30
tags:
  - coordinator
  - router
  - mcp
---

# Coordinator 包的其余部分：Worker、Task、工具、Composer、MCP 的转接

总 plan 是 [index.md](index.md) 的第 6 期。依赖第 5 期 [coordinator-loop](coordinator-loop.md)：包的骨架、Thread、主循环、Router 的运行、工具表和 `callTool` 都在那里，这一期在上面加。接到 Server 上在第 7 期 [coordinator-wiring](coordinator-wiring.md)，提示词在第 8 期 [coordinator-prompts](coordinator-prompts.md)。机制的出处是 `kb/docs/coordinator/foundation/` 的 04、05、07 到 11。

第五轮 review（2026-12-01）之后改过：Claude 被暂停对 Worker 只是「在等」的一种，解除之后它自己回来，没有「要用户批准」（D233）；被使用者停掉的会话不管原生的原因是什么都不记；输入的 ID 是整数。

## PRD

### 背景

第 5 期之后，包里有主循环和 Router，Router 只会写 Status、记 Decision。这一期把 Coordinator 剩下的都做进包里：Worker 和它的会话、Task、Flag、Router 和 Worker 的全部工具、送进 Worker 会话的文字、给 Agent 的 MCP 入口。这一期仍然不起 claude。

### 目标

在包的测试里走通 `prd.md` 第 6 节故事的时刻一，和时刻二里不需要用户回答的部分：用户说要做什么，Router 开一个 `advisor`，它建 Task，Router 把 Task 交给 Worker，Worker 的回复回到 Router，Router 写 Status、记 Decision 和 Flag、改 Task 的进展，把做完的 Worker 归档。

### 功能与交互

用户看不到变化：包这一期没有接到 Server 上。它做出来的行为都出自 `prd.md` 5.2、5.3 和 `foundation/`：

1. **开 Worker**：必须有名字和一段话，可以带 role、目录、Agent、Model、Effort、一个 Task、能不能写 Task。没有 `charter`（D282，2026-12-03 去掉的，见实施步骤最后一条）。
   - **名字**在这个 Coordinator 里永久唯一（归档了的也算）。小写字母开头，只有小写字母、数字和连字符，最长 32 个字符，不以连字符结尾；不能长得像短 ID（一个字母加一串数字）；不能是 `user`、`router`、`system`。
   - 那段话不能是空白。目录要是绝对路径，不给就用 Coordinator 的默认目录。
   - **Agent、Model、Effort** 不给就用这个 role 的默认。只换了 Agent、没给 Model：Model 和 Effort 留空，由那个 Agent 自己定。换了 Model、没给 Effort：Effort 留空。
   - 给了这台设备上没有的 Agent、Model，或者这个 Model 不支持的 Effort：被拒绝，返回里列出可以选的。host 不知道这个 Agent 在不在（按 Agent 分：还没有答复过的那一个）：它的这几项不查，别的照查。
   - `advisor` 指定 Codex 被拒绝，写明第一版只支持 Claude。
   - 带的 Task 不存在或者已经 `dropped`：被拒绝。
   - Worker 的第一条输入按 `foundation/05-composer.md` 那张表拼。
2. **给 Worker 发话**：它在工作时也送得到。带了 Task 的 ID，Task 的完整内容附在话后面，记一笔 assignment，`todo` 的 Task 变成 `doing`。它的会话结束着也照发：会话包让它回来再送（空闲释放了的、进程丢了的、运行中出错退出的都一样）。被拒绝的几种，各写明该怎么办：Worker 已经归档；它的会话不能用了（没启动起来，或者恢复不了；归档它，另开一个）；带的 Task 不存在或者已经 `dropped`。
3. **Worker 的回合结束**：记成一条 entry，带回复全文、context 占用、git 的事实、这一回合动过的 Task、还在跑的后台任务数、是它的第几条会话，并指向引起这个回合的那些 entry。
   - 指向谁按会话包说的「这个回合处理了哪几条输入」：可能没有，可能不止一条；推断出来的照指，注明是推断的；会话包说不清归谁时不指。
   - 正常结束的叫醒 Router；被打断的不叫醒；出错的叫醒并带着错误的文字。
   - 撞了额度的：会话包自己会到点接着做的不叫醒。要人来管的写明是哪一种，知道几点重置的照样写：重置时间读不出来、超过 24 小时、连着撞了太多次（第 4 次撞起），都叫醒 Router。
   - 送给 Router 时回复超过上限就截断，`advisor` 的不截断。
4. **Worker 的会话出了事**，按会话包报来的记：
   - 要 Router 处理的：没启动起来；运行中出错退出或者被杀（写明再给它发话它会回来）；要恢复而没恢复成（写明原因；还能再试的写明再给它发话它会回来，不能再试的写明这条会话不能用了）；给它的话没送到或者不确定送到没有。
   - 参考用的：进程丢了、或者被 Claude 的暂停停掉之后又恢复了；在等（设备不在线，或者 Claude 被暂停）；等到了。
   - 不记的：启动成功、安静下来、被空闲释放、被停掉。进程丢了、被 Claude 的暂停停掉本身也不记：接下来要么恢复、要么没恢复、要么在等，记的是那个结果；空闲时没的没有后文，下一次发话它自己回来。
5. **归档 Worker**：停掉它的会话，它不再算在 Task 现在的 Worker 里。返回它手上还没做完的 Task。它身上还排着没送出去的话，会话包记成没送到，不另外告诉 Router：是 Router 自己归档的。已经归档的再归档被拒绝。归档之后 Router 不能再用它，要再用另开一个；用户可以重新启用它（第 9 期，D244）。
6. **Task**：Router 和开了开关的 Worker（默认只有 `advisor`）能建和标 `dropped`；内容建了不改。
   - 建：上级和依赖要存在、没有 `dropped`。
   - `dropped` 级联到它的下级和依赖它的 Task，一层层往下；遇到已经 `done` 的就停，不动它，也不再顺着它往下。返回里写明清掉了哪些、各在谁手上。对一个已经 `done` 或者已经 `dropped` 的 Task 调它被拒绝。
   - Router 用 `set_task_status` 将 `status` 改成 `submitted` 或 `done`，可以附一句 note，也可以单独追加 note。`doing` 由程序在第一次交出去时设置。Worker 的 note 走 `add_task_note`。一样都不给被拒绝。
   - 标 `done` 必须带一条 entry 的 ID，而且那条得是这个 Coordinator 里用户的话、用户的回答或一个 Worker 的回复。不是标 `done` 却带了它，被拒绝。`done` 与 `dropped` 都是终态。已 `done` 的 Task 只接受带同一认可且不带 note 的结算重放。
   - 改 `status` 的返回里写明哪些 Task 因为这一次变成了 ready。
   - 认可它的人不是做它的那个 Worker，这一条只写在工具的说明里，由 Router 判断，程序不查：做 review 的 Worker 也可能被交过同一个 Task。
7. **Worker 对 Task 的操作**记成只给用户看的 entry，不送给 Router，Router 用读取的工具也读不到；它的回合结束时，entry 上由程序附一行这一回合动过哪些 Task（成功的那些，级联清掉的按实际变了的列）。
8. **Flags**：只有 Router 能写。开一条；改它的影响、是不是正挡着工作、现在怎样；关掉。已经关掉的不能再改。
9. **读**：每个 Worker 都能读 Status、Tasks、Decisions、Flags 和别的 Worker 的公开信息（名字、role、手上的 Task、目录、Agent 和 Model、state）。
   - 列出时每条一行，再按短 ID 或名字读全部字段。
   - Worker 读到的 Status 不带最近的 entry、不带各 role 的默认和设备上可以选的 Agent。
   - Router 读到的长内容（entry、Worker 的回复、Task 的内容）是截断过的，带着关联对象的 ID；`advisor` 按 ID 读 entry 得到全文。
   - Router 读 Status 时还看得到各 role 的默认和这台设备上可以选的 Agent、Model（按 Agent 写：哪个还不知道就写明暂时不知道）。
   - 每个调用者在工具列表里看到的参数说明，只有它自己能用的那些。
10. **Worker 的 state**：这一期有 `error`、`waiting_system`、`working`、`idle`，每个带进入的时间。
    - 「在工作」直接用会话包算好的：回合结束了、后台任务还在跑的算；后台任务清零之后还没稳定下来的那几秒也算；话送到了、harness 还没有任何输出的那一段也算。它的时长从这一段工作开始算，不因为中间换了回合归零。正排着队要回来的也算 `working`。
    - `waiting_system` 看会话包读出来的「在等什么」：等额度；报告过的等设备（设备不在线，或者 Claude 被暂停）。
    - `error` 是两种：会话不能用了（没启动起来、恢复不了）；运行中出错退出了、还没有人再给它发话。后一种再发话它就回来。
11. **给 Agent 的入口**：一个函数，收「谁、用哪条会话」和一条 MCP 请求，回一条响应。谁在调，按凭据里的会话 ID 查登记，地址只用来找到是哪个 Coordinator、说的是 Router 还是哪个 Worker；两边对不上就拒绝，写明原因。
12. **发给 Agent 的文字里结构性的那些**：Worker 的第一条输入、追加在系统提示词后面的那一段、附在话后面的 Task、batch 里 Worker 回复的那一种、每个工具的说明、恢复和额度到点时送的两句话。各 role 的方法这一期只有最短的一版，正式的在第 8 期。

### 不做的事

- 第 7 期的：HTTP 和 MCP 的路由、真实的会话、试验台。第 8 期的：正式的提示词。
- 第 9 期的：Question、`@名字`、打断、附件、end 和 reopen、`in-project`、`notify_router`、改各 role 的默认。
- 第 10 期的：五种时钟、换 session 的完整简报、Router 出错后的自动重送和自动等待。
- 第 11、12 期的：推送、通知、界面。

### 验收标准

都是包的测试，用第 5 期的两套环境。Worker 的会话在两套里都是真的会话包加假的 SessionRunner；没有写明的用「脚本」（Router 按脚本回答）。括号里是 `prd.md` 第 10 节对应的编号，它们在真实的 claude 上的那一半在第 7、8 期验。

1. 「接缝」从头走一遍目标里的那段故事：Router 开 `advisor`，它建三个 Task，回合结束；Router 开一个带 Task 的 Worker 和一个不带的；带 Task 的那个回合结束；Router 标 `submitted`、记一条 Flag，把 Task 派给另一位实施者后归档原 Worker。中间重启两次。最后 Thread、component、Worker 的列表都对。
2. Router 开一个带 Task 的 Worker 和一个不带的：两个都在 Worker 的列表里。带 Task 的那个的第一条输入里依次是名字、role 和它的方法、别的 Worker 的摘要（名字、role、手上的 Task 的短 ID、目录）、Task 的完整内容、Router 的话，和一句有哪些工具（2、31）。不带 role 的那个：输入里没有 role 那一项，它的 MCP 路径上也没有。两条输入在会话里的 `origin` 都是第一条输入的那一种。
3. 开 Worker 的规则，每条一个被拒绝的例子和它返回的原因：名字重复（含和一个归档了的重复）、名字不合规的几种、那段话是空白、目录不是绝对路径、设备上没有的 Model、Model 不支持的 Effort、`advisor` 配 Codex、Task 已经 `dropped`。只换 Agent 时 Model 和 Effort 是空的；只换 Model 时 Effort 是空的。host 不知道设备上有什么时：写错的 Model 没有被拒绝，`advisor` 配 Codex 仍然被拒绝。
4. 一个 Worker 的回合结束：Thread 上依次是它的回复（带着分支、commit、HEAD 变没变，指向 Router 发给它的那条话）、Router 调的工具、Router 的回复（4、35）。batch 里它的那一段还写着 context 占用、是第几条会话、它手上的 Task、git 说的是那个目录。
5. 一个 Worker 正在工作时用户对 Router 说话：Router 被叫醒，那个 Worker 的会话没有收到任何输入（6）。
6. 给一个正在工作的 Worker 发话，带着一个 `todo` 的 Task：话后面附着 Task 的完整内容；有一笔 assignment；Task 是 `doing`；返回里写着会在回合中送到。同一刻再发一次带同一个 Task 的话：成功，是两笔 assignment。
7. `advisor` 在一个回合里建了三个 Task，下一个回合又建了一个：Thread 上有四条只给用户看的 entry；之后的 batch 里没有它们，Router 用 `list`、`read`、`read_status` 也读不到（直接读它们的 ID 也不行）；第一个回合结束的那条 entry 上附着的是前三个。第二个回合的第一次调用比「回合开始」的原生消息先到：它仍然算在第二个回合（29）。
8. `dropped` 一个被依赖的 Task：依赖它的、它的下级一起 `dropped`；一个依赖着已经 `done` 的 Task 的不受影响；返回里列着清掉了哪些、各在谁手上（含一个归档了的 Worker 不算在内）。对已经 `dropped` 的再调：被拒绝（30）。
9. 把一个 Task 标成 `done` 时，缺少认可、认可不存在或指向 Router 自己的回复均被拒绝。带对了之后 Task 保留认可，结算时也可附上最后一条 note。重放同一认可且不带 note 时幂等成功。退回 `submitted`、替换认可、追加 note 或 drop 均被拒绝。标 `submitted` 时不得带认可。改一个 `dropped` 的 Task，或把一个已 `done` 的 Task 退回，均被拒绝。`submitted` 改成 `done` 时「因此 ready」为空（35）。
10. 一个普通的 Worker 读得到 Decisions 和另一个 Worker 手上的 Task、Agent 和 Model；它调写 Status 的工具被拒绝；它的工具列表里 `list` 的说明没有 `entries`（32）。
11. 读一条 Flag：返回里有影响、是不是正挡着工作、现在怎样（16）。关掉之后再改：被拒绝。
12. 一条很长的 Worker 回复：Thread 上存的是全文；送给 Router 的 batch 里是截断过的，写着省略了多少字；同样长的 `advisor` 回复没有截断；`advisor` 按 ID 读那条 entry 得到全文，Router 读到的和 batch 里的一样。
13. Worker 的会话事件，每种一条，看 Thread 上记了什么、Router 被叫醒没有、state 是什么：
    - 被打断的回合：一条参考用的，没有叫醒。
    - 出错的回合：一条要处理的，带着错误的文字，叫醒了。
    - 撞了额度的回合、会话包定了几点继续：一条参考用的，写着到几点，没有叫醒，state 是 `waiting_system`；到点后接着做，一条参考用的，state 回到 `working`。
    - 撞了额度的回合、要人来管（超过 24 小时那一种）：一条要处理的，写着是哪一种和几点重置，叫醒了。
    - 回合中又给它发了一句话的 Codex Worker，回合结束：回复照记，不指向任何一句话。
    - 工作中进程丢了又被恢复：只有一条参考用的，写着丢了几个后台任务，不是 `error`；中间排着队时 state 是 `working`。
    - 工作中丢了、5 分钟内已经自动恢复过：一条要处理的，写着再给它发话它会回来，state 是 `idle`；再给它发话，它回来了。
    - 恢复的启动命令明确失败（不能再试）：一条要处理的，写着这条会话不能用了，state 是 `error`，再给它发话被拒绝。
    - 运行中出错退出、当时排着一句话：只有一条要处理的，写着再给它发话它会回来，指向那句没送到的话；state 是 `error`。再给它发话：成功，它回来了，state 是 `working`。
    - 空闲时进程丢了、被空闲释放：Thread 上什么都没有，state 是 `idle`，进入的时间没有变。被释放之后给它发话：它回来了，Thread 上没有多出会话的记录。
    - Claude 被暂停、它正在工作：宽限之内 Thread 上没有记录，state 是 `working`（正排着队要回来）；过了宽限有一条参考用的「在等，Claude 被暂停」，state 是 `waiting_system`。解除之后它自己回来接着做：一条「等到了」、一条「恢复了」，state 回到 `working`，没有叫醒 Router。暂停不到宽限就解除：只有「恢复了」那一条。
    - Claude 被暂停、它空闲着：Thread 上什么都没有，state 是 `idle`。暂停期间给它发了一句话：话留着；过了宽限一条参考用的，指向那句话；解除之后话送到了，没有另送「接着做」。
    - 设备离线时给它发话：宽限之内 Thread 上没有记录，state 没有变成 `waiting_system`；过了宽限有一条参考用的，state 是 `waiting_system`；回来之后一条「等到了」，指向前面那一条。
    - 启动失败时排着两句话：只有一条要处理的，指向这两句话；state 是 `error`。
14. 一个 Worker：给它发话、话送到了而 harness 还没有输出、它开始回合、回合结束时还有后台任务、后台任务清零、稳定下来。它的 state 依次是 `working`（从发话算起，中间不归零，清零之后那几秒还是它）、`idle`（从稳定下来算起）。一个刚开的 Worker、启动命令还没有结果时：state 是 `working`。工作中被归档之外的方式停掉又没有恢复的：`idle` 的进入时间是会话结束的时间，不是创建的时间。
15. 归档一个手上有未完 Task、且该 Task 另有 active 实施者的 Worker：会话被停掉；返回里有它没做完的 Task；Task 现在的 Worker 里没有它了；再给它发话、再归档它都被拒绝。它那条会话之后发来的工具调用被拒绝，Thread 上没有记录。归档时它身上排着一句没送出去的话：Thread 上没有多出记录，那句话读得出是没送到。
16. 给 Agent 的入口，用录下的真实请求：claude 的一串（`server/discover` 得到「没有这个方法」、`initialize`、`notifications/initialized` 没有响应、`tools/list`、`tools/call`）和 codex 的一串都走得通。一个数组里两条请求加一条通知：响应是两条。会话刚登记、还没启动好就来 `tools/list`：有结果。一次 `tools/call` 之后来一条指着它的 `notifications/cancelled`：没有响应，那次调用记的 entry 和它改的数据都还在。
17. 认调用者：路径说的是 Router、凭据是一个 Worker 的会话，被拒绝；路径上的名字和会话登记的 Worker 不一样，被拒绝；会话是另一个 Coordinator 的，被拒绝，原因里不透露那个 Coordinator 的事；地址里的 `role` 和登记的不一样：按登记的给工具，不拒绝。每种拒绝：`tools/call` 得到的是一个标了出错、写着原因的工具结果，别的方法得到 JSON-RPC 的错误。
18. 包的源码里没有 `apps/` 的引用；`src/control/`、`src/tools/` 里除了 `router-harness.ts` 没有引用会话包（Worker 的会话只经 `src/workers/`）。

## Tech Design

### 现状

- 第 5 期留下的：`createCoordinators(host)`；`appendEntry`、`pump`、`kick`、`tick`；Router 的运行（K18）和它的两个实现；工具表和 `callTool`（确认调用者、先取 `seq`、savepoint、记 entry）；Status 和 Decision；Composer 的 Router 启动参数、batch、截断；两套测试环境。会话事件的处理函数先认领、再按会话查归属，现在只认 Router 的会话。
- 会话包给的（第 3、4 期）：
  - `open(tx, opts)` 只返回会话 ID；`send(tx, sessionId, text, { origin })` 返回这条输入的 item ID（整数，只在会话包的 item 表里唯一，记它的地方都连着会话 ID），事件上列的输入也是这个 ID。给一条结束着的会话 `send`，它自己排队回来；会话是死的（启动失败、恢复不了）时 `send` 被拒绝。
  - 读一条会话：`status`、结束的原因、`started_at`、`ended_at`、`busy_since`（有值就是在工作）、`quiet_since`、`wait`（算出来的一个：`usage_limit`，或者报告过的等设备 `device_offline`、`claude_halted`；带从什么时候）、`usage`（额度的计划：到几点、要不要人来管和为什么）、`recovering`、`recoveryFailed`（什么时候、原因、`retryable`）、`interruptible`（现在有没有一个回合可打断，第 9 期用）。
  - `currentTurn(sessionId)`；`input(sessionId, itemId)` 读一条输入的送达状态。
  - 每个事件带着发生时的事实：`turn_ended` 上有处理了哪几条输入、哪几条是推断的、有没有说不清归谁的、出错的文字，撞额度时有 `limit`；`ended` 上有是不是使用者要它停的（`stopRequested`）、`wasWorking`、丢了几个后台任务、还排着会带着会话回来的输入（`queued`）、跟着这次结束记成失败的输入（`failed`）、交出去了还没被哪个回合处理的输入（`handed`）；`waiting`、`resumed` 上有 `wait` 和 `waitSeq`。
  - Claude 的暂停只是「设备够不着」的一种（D233）：被它停掉的会话（原因 `halted`）之后和进程丢了的一样办，暂停期间命令留着，解除之后自己接着走。
  - 自动送话的两句话和各自的 `origin` 在开会话时给；「接着做」是两段文字，一段带数字位。
- 两种 harness 发给 MCP 服务的请求的先后在 [spikes/](spikes/README.md)：claude 会先发一个 `server/discover`，要收到「没有这个方法」才退回 `initialize`；codex 不发。spikes 的日志只记了方法名，完整的请求是实现时另录的（2026-12-02，Claude Code 2.1.333、Codex CLI 0.173.0），在 `packages/coordinator/test/fixtures/mcp/`：claude 探测用的协议版本是 `2026-07-28`、退回 `initialize` 时是 `2025-11-25`，codex 是 `2025-06-18`；两种的 `tools/call` 都带 `_meta`，codex 另带 `x-codex-turn-metadata`；没有录到数组 POST 和 `Mcp-Session-Id`。
- `packages/http/src/sessions.ts` 的 `MessageOrigin` 已经有 `auto_resume`、`usage_limit_auto` 两个取值。

### 方案

在第 5 期的四块里填上工作层，补齐 Components、Composer 和工具。

```
控制层  （第 5 期）；tools 加上其余的工具、MCP 的转接
工作层  workers（登记、开、归档、会话的事件、state）
Composer 加上：Worker 的启动参数、追加的那一段、第一条输入、附在话后面的 Task
Components 加上：Tasks、Flags
```

**Worker 的会话的事件**。第 5 期的处理函数认领之后按会话查归属；是一个 Worker 现在那条会话的，做下表的事。不是现在那一条的（换掉了、归档了）不记。Coordinator 已经 `ended` 的也不记；第 9 期在这里加一个例外，它不新记 entry：end 时跟着停记成失败的输入（`ended` 事件的 `failed`、`input_failed`）里对得上一条直通的 `user.message` 的，把那条 entry 标成 `dropped`（见第 9 期「end 和 reopen」）。

| 事件 | 记什么 | `expects` |
|---|---|---|
| `started`、`settled` | 不记 | |
| `start_failed` | `system.event`：没启动起来，原因和原始的错误；这条会话不能用了。指向事件上列着的那些没送到的话 | `act` |
| `turn_ended`，`completed` | `worker.turn_end` | `reply` |
| `turn_ended`，`interrupted` | `worker.turn_end` | `info` |
| `turn_ended`，`error` | `worker.turn_end`，带事件上的 `error` | `act` |
| `turn_ended`，`usage_limit`，`limit.manual` 是假 | `worker.turn_end`：在等额度，到几点（`limit.continueAt`） | `info` |
| `turn_ended`，`usage_limit`，`limit.manual` 是真 | `worker.turn_end`：在等额度，要人来管，按 `limit.manualReason` 写是哪一种；`limit.resetsAt` 有值就写几点重置 | `act` |
| `ended`，使用者要它停的（事件上的 `stopRequested`，不管原因是哪一种） | 不记 | |
| `ended`，原因 `released`、`lost`、`halted` | 不记。例外是下一行 | |
| `ended`，原因 `lost`、`halted`，不是使用者要它停的，事件的 `handed` 里有不在 `inHistory` 里的 | `system.event`：这几句话交出去了，进程没了时还没有被哪个回合处理完；它回来之后多半看不到，要它照做就再对它说一遍。只指向不在 `inHistory` 里的那几句 | `act` |
| `ended`，原因 `failed`，不是使用者要它停的 | `system.event`：进程出错退出了，带原始的错误；再给它发话它会回来。事件的 `failed` 里列着的排着的话已经是没送到，指向它们；`handed` 不空时在同一条里分开写：在 `inHistory` 里的，它回来之后看得到，但要再对它说话才会接着做；不在的，它回来之后多半看不到，要它照做就再说一遍。一起指上 | `act` |
| `recovered` | `system.event`：进程丢了（或者被 Claude 的暂停停掉了），恢复了，丢了几个后台任务 | `info` |
| `recovery_failed`，`retryable` 是真 | `system.event`：进程丢了，没有自动恢复，原因；再给它发话它会回来。指向事件上列着的没送到的话 | `act` |
| `recovery_failed`，`retryable` 是假 | `system.event`：恢复不了，带原始的错误；这条会话不能用了。指向事件上列着的没送到的话 | `act` |
| `waiting` | `system.event`：在等，是哪一种（`device_offline` 设备不在线、`claude_halted` Claude 被暂停），从什么时候。事件上有被挡住的话时指向它们。同一次等待换了原因会再来一条，照记 | `info` |
| `resumed` | `system.event`：等到了，是哪一种。按 `waitSeq` 指向对应的那条 `waiting` 的 entry；额度到点的那一种没有对应的 `waiting`，不指 | `info` |
| `input_failed`、`input_unknown` | `system.event`：话没送到，或者不确定送到没有；指向那句话。找不到 entry 的是会话包自己送的那句：写明程序让它接着做的那句话没送到（或者不确定送到没有），它可能没有在工作，不指 | `act` |
| 别的、以后新加的 | 记一条日志，不记 entry | |

几条说明：

- `ended`（原因 `lost`、`halted`）不记，不管事件上的 `wasWorking` 和 `queued` 是什么：Worker 的会话都开着自动送话，所以当时在工作的、或者有排着的话的，后面一定跟着 `recovered`、`recovery_failed` 或者一条 `waiting`，记的是那一条；两样都没有的是空闲时没的，没有后文。被 Claude 的暂停停掉的要等到解除才回来，暂停超过宽限时先有一条 `waiting`。
- **事件上列着的输入先找 entry**：`inputs`、`failed`、`handed`、`queued` 里的每一条，按 `crd_entries` 的 `input_session` 和 `input_item` 找回去。找不到的是会话包自己送的话（恢复时的「接着做」、额度到点的「继续」），不指、不算数：上表里说「不空」「列着的」，指的都是找得到 entry 的那些。会话包尽量不把自己的话列在失败的名单里，但有窄窗口会漏（第 4 期「启动的结果」末尾），`handed` 和 `waiting` 的 `inputs` 本来就照实列，所以这里一律靠找 entry 来认，不假设名单是干净的。`input_failed`、`input_unknown` 是单独一条输入的事件，找不到 entry 时照记，文字换成另一句（见表里那一行）：Thread 上刚记过「恢复了」，不记这一条，Router 不知道它其实没有在工作。
- `handed` 是例外：交出去了、进程没了时还没有归属的话，第 4 期不会再送一次，后面的 `recovered` 也不带它们，不记的话 Router 的这句指令可能悄悄没了。`handed` 里有两种，按事件上的 `inHistory` 分（D277）：
  - 在 `inHistory` 里的：进了对话历史，多半是开启了当时那个回合的那句。`lost`、`halted` 之后会话包会让它回来并送「接着做」，模型接着做它（第 7 期验证时对着真实 claude 看到的，`kb/docs/claude-code-behavior.md` F7）。不另记，记的是后面那条 `recovered`、`recovery_failed` 或 `waiting`；它做完时回复照常叫醒 Router。这时再叫醒 Router，它会照「多半看不到」去重发，Worker 可能把同一件事做两遍；Dispatcher 每次重启，在工作的 Worker 每个都有这样一句。
  - 不在的：回合中途送进去、还没并进回合的那句，恢复之后 claude 看不到，harness 也不补发（F7）；以及适配层认不出进没进历史的（codex 的全部输入）。照旧 `act`，文字写成确定的：它回来之后多半看不到，要它照做就再说一遍。
  - 这里只看 `inHistory`，不看 Agent。codex 的适配层不报 `inHistory`，所以 codex 的 Worker 在回合里丢了进程时照旧叫醒 Router；以后它能认出来，只改会话包的适配层，这里不动。
  - 程序不替 Router 重发：说不说第二遍是 Router 的判断。F7 变了（比如 harness 恢复时会处理排着的输入，或者回来之后不再接着做开启回合的那句）再回来改这一条。
- 使用者要它停的（`stopRequested`）不记，不管原生的原因是什么：停的命令和进程自己出错退出撞在一起时，原因可能是 `failed`，那仍然是停掉的。事件的 `queued` 里是停之后才送来的话，会话包会带着它们回来。
- `start_failed`、`ended`、`recovery_failed` 上列着的输入已经是失败，会话包不再为它们各报一次 `input_failed`，所以「话没送到」写在这一条里，不会重复。
- 要人来管的额度按 `manualReason` 写：`reset_unknown`（读不出几点重置）、`beyond_horizon`（重置时间超过 24 小时）、`rearm_cap`（连着撞了太多次：第 4 次撞起）。三种 Router 都有事可做（换一个 Agent、换一条会话、告诉用户），所以是 `act`。要人来管只是说会话包不会自己到点继续；Router 再给它发话照样送。
- `recovery_failed`、`retryable` 是假的那一行，和下面「会话是死的就拒绝发话」，只到第 10 期的第一步（10a）为止：那时会话死了的 Worker 由程序换一条新会话、带着简报接着做，这一行的 entry 不再记，由换会话的那一条记录代替；`message_worker` 和直通对会话死了的 Worker 也不再拒绝。这一期先照这里写的做。
- 一次 `waiting` 的 `waitSeq` 记在它的 entry 上，`resumed` 靠它找回去。会话被停掉、启动失败、恢复失败而结束的等待没有 `resumed`，那条「结束了」或「没有恢复」就是它的结尾。

`worker.turn_end` 指向引起它的 entry：事件上「处理了哪几条输入」里每一条，按 `crd_entries` 的 `input_session` 和 `input_item` 找回去（item 的 ID 只在一条会话里拿来认）。找不到的（恢复时程序送的那句话、额度到点送的那句、没有输入的回合）就不指。一条输入可以对上不止一条 entry，找到几条就指几条：第 10 期换会话时把旧会话上没送出去的几句话合成新会话的一条输入，那几条 entry 都改指它。所以 `(input_session, input_item)` 上不设唯一约束。事件上标着推断的那几条照指，entry 上记着是推断的；事件上标着「有说不清归谁的输入」时一条都不指，entry 上记着这一点，batch 里那一段和界面都不写「回的是哪句话」。它的 `session_id` 和 `turn` 记着是哪条会话的第几个回合。

`worker.turn_end` 的 `content` 写入后不改，里面有：回复全文；怎么结束的和出错的文字；撞额度时的计划；context 占用；git 的事实（分支、HEAD、没提交的改动数、HEAD 变了没有或者不知道；这个回合没有观测就是空）；这一回合动过的 Task；还在跑的后台任务数；是这个 Worker 的第几条会话；是那条会话的第几个回合；指回的 entry 里哪几条是推断的、是不是说不清归谁。第 11 期界面上回复行尾的 git 事实、Worker 的回合列表都从这里读，不另查。

**这一回合动过的 Task**。Worker 调写 Task 的工具时，`worker.call` 上记这条会话的 `sessions.currentTurn(sessionId)`：已经结束的回合数加一，不管这个回合开始了没有。工具调用是直接到 Server 的，「回合开始」的原生消息要经 Dispatcher，所以调用可能比它先到；编号不看回合开始了没有，所以取到的仍然是这个回合，和之后回合结束的事件上的编号一致。它的前提是事件按先后入库：上一个回合的结束还在路上、这个回合的调用先到了，这次调用会记在上一个回合上，差一个。那只影响这一行挂在哪一条 `worker.turn_end` 上，不修。记 `worker.turn_end` 时取同一条会话、同一个编号、没有被拒绝的 `worker.call`，每个一行：ID 和动作；级联清掉的按实际变了的 ID 列。

**Worker 的 state**（现算，`foundation/07-coordinator-worker.md`）。只读会话包 `get` 给的状态，不自己把回合、后台任务、排着的输入拼起来。从上往下第一个成立的：

| state | 条件 | 进入的时间 |
|---|---|---|
| `error` | 现在那条会话是死的（会话包读出来的 `dead`：启动失败，或者恢复不了）。或者它运行中出错退出了（结束了、原因是 `failed`、不是使用者要它停的、不是死的；都读会话包 `get` 给的上一次结束的事实 `last_end`），而且没有在排队回来 | `ended_at`；`recoveryFailed` 的时间 |
| `waiting_system` | 会话的 `wait` 有值：等额度（`usage_limit`）、报告过的等设备（`device_offline`、`claude_halted`） | `wait` 的开始时间 |
| `working` | `busy_since` 有值；或者正排着队要回来（`recovering`）；或者在启动中（`starting`） | `busy_since`；没有时，回来的用 `ended_at`，新开的用创建的时间 |
| `idle` | 其余 | 依次取第一个有值的：`quiet_since`、`recoveryFailed` 的时间、`ended_at`、创建的时间 |

- 不看结束的原因是不是 `halted`：它是历史。被 Claude 的暂停停掉时在工作的正排着队要回来，过了宽限 `wait` 有值，是 `waiting_system`；空闲时被停的没有事要做，是 `idle`。
- 没过宽限的等设备会话包不给，所以 Server 重启后设备晚几秒连上来、Claude 被暂停了几秒，state 都不会闪一下。
- 排着队要回来而设备够不着（不在线，或者 Claude 被暂停）、过了宽限的：`wait` 有值，按顺序是 `waiting_system`。
- 「会话是死的」同时是 `message_worker` 拒绝的条件；运行中出错退出的不是死的，给它发话照发，会话包让它回来。

这个函数连原因一起返回，`{ state, since, reason }`：

- `waiting_system` 的 `reason` 是在等什么：等额度（到几点、几点重置、要不要人来管和为什么，出自会话的 `usage`）、设备不在线、Claude 被暂停。
- `error` 的是出了什么错：没启动起来、恢复不了、运行中出错退出，带原始的错误，和再给它发话它会不会回来。
- 别的 state 没有原因。

给 host 的 Worker 列表、`read_status`、第 11 期的全貌和推送都用这一个返回，不各算一遍。`idle` 那一行的进入时间（四级回退）单独是一个函数：第 9 期的 `waiting_user` 排在 `working` 和 `idle` 之间，它的进入时间要拿最早那个 `open` 的 Question 的时间和这个回退比，取晚的。`stalled` 在第 10 期。

**调用者**。第 5 期的 `callTool` 第 1 步只认 Router；这一期加上 Worker：Coordinator 是 `open`，这个 Worker 是 `active`，这条会话是它现在的那一条（`workers.isCurrent(tx, name, sessionId)`）。不成立同样不记 entry。Worker 的写操作记 `worker.call`，Worker 的读取不记。

**MCP 的转接**（K17）。一个函数：收调用者和 JSON-RPC 的请求体，回响应或者「没有响应」。

- 请求体可以是一条，也可以是一个数组。数组里每条各自处理，有 `id` 的各回一条，通知（没有 `id`）不回；全是通知时整体没有响应（host 回 202）。空数组回 JSON-RPC 的「请求不对」。`notifications/cancelled`（claude 打断一个进行中的工具调用时发，不断开连接）也只是一条通知：不回、不做任何事，那次调用照样算数（第 5 期「被取消的调用」）。
- `initialize`、`ping` 直接答；`tools/list` 查表，按调用者给出它能用的工具、参数和说明；`tools/call` 调 `callTool`，工具的拒绝作为标了出错的工具结果返回；别的方法（含 claude 的 `server/discover`）回「没有这个方法」，带着原来的 `id`。
- 它不碰 HTTP，也不验凭据。

**认调用者**（K25）。`resolveCaller(coordinatorId, 路径上说的是谁, 会话 ID)`：会话 ID 是 host 从凭据里验出来的。它查这条会话登记在哪：

| 查到的 | 结果 |
|---|---|
| 是这个 Coordinator 的 Router 现在的会话，路径说的也是 Router | 调用者是 Router |
| 是这个 Coordinator 的一个 `active` 的 Worker 现在的会话，路径说的是 Worker、名字相同 | 调用者是这个 Worker。role 和开关按登记的，不看地址里的 `role` |
| 是这个 Coordinator 的会话，但路径说的是别人（Router 对 Worker、名字不同） | 拒绝：身份对不上 |
| 是这个 Coordinator 的会话，但已经被换掉，或者 Worker 已经归档 | 拒绝：这条会话已经不算数，写明是哪一种 |
| Coordinator 已经 `ended` | 拒绝：已经 end |
| 不是这个 Coordinator 的会话，或者没有这个 Coordinator | 拒绝：同一句话，不透露别的 Coordinator 的事 |

- 还在启动的会话算数：claude 一启动就会来 `initialize` 和 `tools/list`，所以登记会话的行和开会话在同一个事务里。
- 被拒绝时：`tools/call` 回一个标了出错、写着原因的工具结果；别的有 `id` 的方法回 JSON-RPC 的错误；通知不回。都不执行任何东西。
- 这里查过之后，`callTool` 在自己的事务里还要再查一次：两次之间可能已经归档了、换了会话。
- 这不是为了防 Agent 越权加的机制：换掉的旧会话的调用不能算数，本来就要按会话 ID 查登记；身份既然已经从这里知道了，地址再说一遍就只能是核对。`foundation/04-mcp.md` 跟着改。

**这一期加的工具**

Router：

| 工具 | 参数 | 规则和返回 |
|---|---|---|
| `open_worker` | `name`、`message`；可选 `role`、`task`、`cwd`、`agent`、`model`、`effort`、`can_write_tasks` | 规则见 PRD 第 1 条。返回「已受理，名字是…；启动失败会另外告诉你」 |
| `message_worker` | `name`、`message`；可选 `task` | 规则见 PRD 第 2 条。返回「已排进它的输入」，它正在工作时写明会在回合中送到 |
| `archive_worker` | `name` | 先取它手上还没做完的 Task，再归档。返回这些 Task |
| `open_flag` | `title`、`impact`、`blocking`；可选 `state`、`links` | 返回 `F3` |
| `update_flag` | `id`；可选 `impact`、`blocking`、`state`、`status` | `status` 只能改成 `closed`。一样都不给被拒绝；已经 `closed` 的被拒绝 |
| `create_task` | `title`、`content`；可选 `parent`、`depends_on` | 上级和依赖要存在、没有 `dropped`。返回 `T3` |
| `drop_task` | `id`；可选 `reason` | 规则见 PRD 第 6 条 |
| `set_task_status` | `id`；可选 `status`、`note`、`approval_entry` | `status` 只能是 `submitted`、`done`。规则见 PRD 第 6 条 |

第 5 期的 `read_status`、`list`、`read` 扩充：

- `read_status`：加上 Tasks 每条一行、`active` 的 Worker（名字、role、手上的 Task 的短 ID、目录、Agent 和 Model、state）、`open` 的 Flag；Router 读到的另有各 role 的默认和这台设备上可以选的 Agent、Model。
- `list`：`what` 加 `tasks`、`flags`、`workers`（可带 `archived`）。
- `read`：`id` 加 `T3`、`F3`、一个 Worker 的名字。

Worker：`read_status`（不带最近的 entry、各 role 的默认、可以选的 Agent）、`list`（`tasks`、`decisions`、`flags`、`workers`）、`read`（`T3`、`D12`、`F3`、Worker 的名字，都是全文；`advisor` 另能读 `#129`，得到全文）。开了 Task 开关的另有 `create_task`、`drop_task`，参数和 Router 的一样；说明里带着 `foundation/09-task.md` 定的那一句：在这一回合最后的回复里说明动了哪些 Task、为什么。

`list`、`read` 给 Router、普通的 Worker、`advisor` 的参数说明各一份：每个调用者只看到自己能用的取值。Router 的 `read_status`、`list`、`read` 都看不到 `worker.call`。

`open_worker`、`message_worker` 的处理函数在同一个事务里做完：

- 两个都不直接调会话包。给一个 Worker 送输入只有一个入口：`src/workers/sessions.ts` 的 `sendToWorker(tx, coordinatorId, name, text, { origin? })`。它查这个 Worker 归档了没有、现在那条会话是不是死的，是就返回拒绝的原因、不调 `send`；否则 `sessions.send`，返回会话 ID 和 item ID。把这两样记到 entry 上归调它的一方。第 9 期的直通、第 10 期的换会话都接在它上面。
- `open_worker`：`sessions.open` 只返回会话 ID，所以先 `open`（`src/workers/registry.ts`）、登记会话的行，再经 `sendToWorker` 送第一条输入。`message_worker` 只有 `sendToWorker`。
- `send` 返回这条输入的 item ID（整数），和会话 ID 一起记在这次调用的 entry 上（`input_session`、`input_item`；entry 的 `session_id`、`turn` 记的是产生这次调用的 Router 会话和回合，取自工具的上下文，第 5 期 K18 的 `currentTurn`）；之后回合结束、话没送到的事件靠它找回这条 entry。
- 记 assignment（指向这次调用的 entry，`seq` 是 `callTool` 先取好的）。
- 会话是死的（见「Worker 的 state」）时 `sendToWorker` 拒绝，`message_worker` 把原因作为工具错误返回。会话结束着而不是死的照发，`send` 会让它排队回来。

`archive_worker` 调 `sessions.stop`。这条会话上还排着没发出去的输入，会话包在它结束时记成失败、列在 `ended` 上；那时这个 Worker 已经归档，按上面的规则不记 entry。那几句话的送达状态仍然读得出（`sessions.input`）。第 9 期在它的返回里加上替这个 Worker 问的、还 `open` 的 Question，和没做完的 Task 一样提醒 Router 处理。

`ask_user`、`cancel_question`、`interrupt_worker`、`set_defaults`、`notify_router` 在第 9 期，提醒的三个工具在第 10 期。会话包的 `interrupt` 现在返回它做了什么（`turn`、`background_only`、`idle`、`not_running`），`interrupt_worker` 到时照它如实回话。

**Composer**（另一半）

- **Worker 的启动参数**：按 `foundation/05-composer.md` 的表给出会话包 `open` 的参数。

  | | 目录 | 内置工具 | 设置 | MCP | 提示词 | 查 git | 自动送话 |
  |---|---|---|---|---|---|---|---|
  | Worker（`advisor`） | 它的目录 | 只读加 Bash | 加载 | 只有 Coordinator 的，必须连上 | 追加一段 | 查 | 开 |
  | Worker | 它的目录 | 全部 | 加载 | 用户的加 Coordinator 的 | 追加一段 | 查 | 开 |

  都关掉 harness 自带的提问和 plan mode。MCP 的路径是 `/mcp/<Coordinator ID>/worker?name=<name>`，有 role 的再带 `role=<role>`。Coordinator 的 MCP 服务在 Claude 上配成一直加载（K16，由第 1 期的翻译保证）。「必须连上」只给 Router 和 `advisor`：没有它它们什么都做不了；普通的 Worker 没连上照样能干活，只是读不到信息板。Claude 运行方式的快照向 host 要，按建这个 Coordinator 的人取，开会话时取一次。
- **自动送话的两句话**（会话包 `open` 的 `autoInput`）：
  - 恢复时那一句给两段文字：没丢后台任务时用的一段，和带一个数字位（`{count}`）、丢了的时候用的一段，数字由会话包填。`origin` 是现有的 `auto_resume`。被 Claude 的暂停停掉、解除之后回来的，会话包送的也是这一句。
  - 额度到点时那一句，用 `@vibench/prompts` 现有的那段继续的话，`origin` 是现有的 `usage_limit_auto`。
- **追加的那一段**里有这个 Worker 的名字、role 的方法，和每个 Worker 都有的要求，其中一条是「工作在分给你的 Task 和发给你的话里，丢了上下文就用 `read` 重读手上的 Task」（D282）。它每次启动都原样再传。不带 role 的 Worker 没有 role 的方法那一部分。
- **Worker 的第一条输入**：`foundation/05-composer.md` 的那组 key-value，按那个顺序，最后是一句有哪些 Coordinator 的工具、需要时查。「现状」是这一刻别的 `active` 的 Worker，每个一行；只有它一个时不出现。不带 role 的没有 role 那一项。`origin` 是 `coordinator_first_input`。
- **之后的输入**：Router 的话原样；带了 Task 的 ID 就把 Task 的完整内容附在后面。`origin` 是 `coordinator_router`。
- **batch 里 `worker.turn_end` 的那一段**另写明：是不是被打断的或出错的；它手上的 Task（现在的 assignment）；指向引起这个回合的 entry；分支、commit、有没有没提交的改动、HEAD 变了没有或者不知道，并注明说的是那个目录、别的 Worker 的提交也会让它变；这一回合动过的 Task；还有几个后台任务在跑、跑完它会自己接着做；context 占用；是它的第几条会话。
- **截断**：`advisor` 的回复不截断（加在第 5 期「用户的话不截断」旁边）。
- 新的三个 `origin`（`coordinator_batch` 在第 5 期）是字符串，会话包原样存；它们进 `packages/http` 的 `MessageOrigin` 在第 7 期。

**给 host 的入口**加上：Tasks、Flags、Worker 的列表（带 state）、一个 Worker 的信息和它各条会话的 ID；`ownerOfSession(sessionId)`（这条会话是哪个 Coordinator 的 Router 或者哪个 Worker：Coordinator 的 ID、`title`、`who`，查不到是空；第 7 期的设备页、第 11 期的读路由用）；MCP 的转接和 `resolveCaller`；`tools/list` 用到的「按调用者给工具表」。

被否决的：

- 让 MCP 的处理函数直接写数据：不走 MCP 的调用（按脚本回答的 Router、以后自己写的 loop）就没有记录。
- 把 Worker 的 state 存成一列：要在每个会话事件上同步它，而它能从会话的数据算出来（纲领第 5 条）。
- 进程丢了一律记成坏了：dev 每重启一次 Dispatcher 所有 Worker 都显示出错，Router 会另开一批。
- 「没有自动恢复」一律算 `error`：五分钟里丢了两次、自动恢复被关着，这些再发一句话它就回来了。
- 运行中出错退出的 Worker 拒绝再给它发话：会话包不自动恢复它，是因为出错里混着真坏了的；Router 再发一句话让它回来代价很小，真坏了的会在恢复时报「不能再试」。
- Worker 撞了额度（会话包定了几点继续的）、在等设备或 Claude 被暂停时叫醒 Router：会话包会自己等、自己接着做，Router 这时没有事可做（`foundation/12`）。
- 按结束的原因是 `halted` 判 `waiting_system`：原因是历史，空闲时被停的 Worker 没有在等什么，却会一直显示在等。
- 自己用回合、后台任务、排着的输入算「在工作」：话送到之后 harness 可能几十秒没有输出，那时这几样都是空的；会话包已经把这一段算进去了。
- 把 Worker 调工具和原生的工具调用 item 关联起来定它属于哪个回合：要在两条路之间对账，而这一行只是兜底；按「已经结束的回合数加一」已经对得上，只在上一个回合的结束还没入库时差一个。
- 程序禁止拿做这个 Task 的 Worker 的回复当认可：见 PRD 第 6 条。
- 只凭地址认调用者：换掉的旧会话带着同样的地址。

### 数据变动

在第 5 期的表之外加：

| 表 | 主键里其余的列 | 别的列 |
|---|---|---|
| `crd_workers` | `name` | `role`；`cwd`；`agent`、`model`、`effort`；`can_write_tasks`；`status`（`active`、`archived`）；`created_at`、`archived_at` |
| `crd_worker_sessions` | `name`、`n` | `session_id`（唯一）；`started_at`、`ended_at`（换掉它或归档时记） |
| `crd_tasks` | `n` | `title`、`content`；`parent`、`depends_on`（JSON）；`status`、`status_since`；`note`（D292 之后去掉，换成 `crd_task_notes`，见实施步骤最后一步）；`created_by`；`created_entry`（建它的那次调用的 entry 的 `seq`：Router 建的是 `router.call`，Worker 建的是 `worker.call`）；`approval_entry`；`dropped_reason`；`created_at`、`updated_at` |
| `crd_assignments` | `task`、`worker`、`entry` | `at` |
| `crd_flags` | `n` | `title`、`impact`、`blocking`、`blocking_since`（这一次从什么时候开始挡着工作：`blocking` 从假变成真时记，建的时候就是真的记建的时间；变回假、关掉时清）、`state`；`status`、`status_since`；`links`；`created_entry`（建它的那次调用的 entry 的 `seq`）；`created_at`、`updated_at` |

`crd_assignments` 的主键用引起它的那条 entry 的 `seq`，不用时间：同一刻可以有两笔。

现算的东西从哪来：Task 的 ready 看 `status` 和 `depends_on`；Task 现在的 Worker 是 `crd_assignments` 里 `active` 的 Worker 去重；Worker 手上的 Task 反过来查；Worker 的 state 见上。

Router 回读一条已经进了 batch 的 `worker.turn_end` 时，那一段里「它手上的 Task」取建批那一刻的，和 batch 里写的一样（验收标准 12）：建批的事务把当时 Thread 最大的 `seq` 存进 `crd_batches.through_entry`，回读时只取 `entry` 不大于它的 assignment。assignment 只追加、每笔指向产生它的调用，所以还原得出来。

### 逻辑变动

**`packages/coordinator`**

| 文件 | 内容 |
|---|---|
| `src/host.ts` | 加 `agentCatalog(deviceId)`：同步返回，按 Agent 给三种结果：知道有（带 Model 和各自的 Effort）、知道没有、不知道（还没有答复过）。只问过 Claude 不等于知道没有 Codex |
| `src/schema.ts` | 上面的表 |
| `src/store.ts` | 加上这几张表的写。这一期的写同样只经这一层（第 5 期「写表只经一层」） |
| `src/components/tasks.ts`、`flags.ts` | 数据和规则：Task 的级联、ready、`status` 的转换；每个都有列出（每条一行）和读全部字段 |
| `src/workers/registry.ts`、`sessions.ts`、`state.ts` | 登记、名字的规则、Agent 的选择和校验、开和归档、`isCurrent`；会话事件的处理（上面那张表）和 `sendToWorker`；state |
| `src/composer/launch.ts`、`first-input.ts`、`batch.ts` | Worker 的启动参数和追加的那一段；第一条输入；batch 里 `worker.turn_end` 的那一段 |
| `src/tools/router-tools.ts`、`worker-tools.ts`、`mcp.ts` | 其余的工具；Worker 的一组；MCP 的转接和 `resolveCaller` |
| `src/reads.ts` | 加上面的读取 |
| `test/fixtures/mcp/` | 对着真实的 claude 和 codex 录的完整请求（`claude.json`、`codex.json`，凭据遮掉了；录的版本见目录里的 README）：claude 的 `server/discover`、`initialize`、`notifications/initialized`、`tools/list`、`tools/call`、`notifications/cancelled`；codex 的后五种。数组 POST 没有录到，测试用已录的消息组合 |
| `test/boundaries.test.ts` | Worker 的会话只经 `src/workers/` |
| `test/messages/` | 加上这一期的每一处文字 |

**`packages/prompts`**

- `src/coordinator/`：`worker.ts`（追加的那一段、第一条输入）、`task.ts`（附在话后面的 Task）、`roles.ts`（六种 role 的方法：这一期各只有最短的一版）、`recovery.ts`（恢复时那一句）；`batch.ts`、`tools.ts`、`status.ts` 扩充。
- 最短的一版要够第 7 期验「管道是通的」：Router 的那一段写明工具都立刻返回、开 Worker 要给名字和一段话、可以指定 Agent；每个 Worker 的那一段写明每个回合最后给一段回复。
- `test/coordinator.test.ts`、`test/verbatim.property.test.ts` 加上新的入口：Router 的话、Worker 的回复经第一条输入和 batch 原样出来（截断的那一种除外，另测）；带 Task 的后续输入里话还是原样。

**`kb/docs/agent-messages.md`**：补上这一期的每一处文字和它们的 `origin`。

**`kb/docs/coordinator/foundation/04-mcp.md`**：身份按会话 ID 认（K25）。

### 实施步骤

每步先写测试。

- [x] 表；Tasks：建、级联、ready、`status` 的转换、`approval_entry`；Flags
- [x] Worker：名字的规则、Agent 的选择和校验（含不知道设备上有什么时）、开（会话的行和开会话同一个事务）、发话和 assignment、归档
- [x] 会话事件的处理：那张表的每一行；旧会话；回合结束指回引起它的 entry；这一回合动过的 Task 按回合号取
- [x] Worker 的 state，每个条件一条成立的、一条不成立的
- [x] 其余的工具；`callTool` 认 Worker；按调用者给不同的参数说明
- [x] Composer：Worker 的启动参数、追加的那一段、第一条输入、附 Task、自动送话的两句、batch 里 Worker 回复的那一段；`@vibench/prompts` 的文字、它们的测试和逐字快照
- [x] MCP 的转接：用录下的真实请求测；数组和通知；`resolveCaller` 的每一行；会话刚开就来 `tools/list`
- [x] 读取
- [x] 验收标准 1 的那段故事，在「接缝」上
- [x] 文档：`packages/prompts/AGENTS.md`、`kb/docs/agent-messages.md`、`kb/docs/glossary.md`、`foundation/04-mcp.md`
- [x] D277 ③，按 `inHistory` 实现 Worker 的 `ended` 并通过替身验证（`bb832971`）。`lost`、`halted` 只为没有历史证据的原指令记一条 `act`，`recovered` 是 `info`。`failed` 保留一次通知并区分两类指令。旧事件缺少 `inHistory` 时按无历史证据处理。真实 Claude Worker 恢复按[第 7 期判据 4](coordinator-wiring.md)补验。
- [x] D282（2026-12-03，`tech-design-1.md` 第 19 节）：去掉 Worker 的 `charter`。先改测试：开 Worker 不带 `charter`；那段话是空白时被拒绝，拒绝的文字只要那段话、写明下一步（D280）；追加的那一段没有 `Charter:` 那一行，「Stay within your charter」换成「工作在分给你的 Task 和发给你的话里，丢了上下文就用 `read` 重读手上的 Task」；第一条输入没有 `charter`，「现状」和 `read_status` 里每个 Worker 一行是名字、role、手上的 Task 的短 ID、目录（`read_status` 另有 Agent、Model、state）；`read` 一个 Worker 不再有 `charter`。再改实现：`crd_workers.charter` 删掉（一次迁移，先读 `apps/server/AGENTS.md`「迁移」）、`open_worker` 的参数和说明、`refusals.ts` 的 `empty_brief`、`board.ts`（包和 `@vibench/prompts` 两处）、`registry.ts`、`worker.ts` 的 `workerAppend` 和 `workerFirst`、逐字快照、`scripts/dump-tools.ts`。提示词的措辞在第 8 期定，这里先写最短能用的
- [x] D285 到 D287（2026-12-03，`kb/docs/coordinator/tech-design-1.md` 第 20 节，和第 8 期第 4 轮一起做）：Task 的生命周期。不迁移、不加表。先写测试：
  - **D287 归档**：`archive_worker` 在它是某个 `doing` 或 `submitted` 的 Task 最后一个做它的 Worker（这个 Task 的 assignment 里 role 不是 `verify`、`review` 的、还 `active` 的）时被拒绝，拒绝的文字写明下一步：先把这个 Task 交给另一个 Worker，或者 `dropped` 它（D280）。例子各一条：只有一个实施者被拒；另有一个 `active` 的实施者时放行；只剩验证者挂着时仍拒绝；Task 已 `done`、`dropped` 时放行；先开新 Worker 带上 Task、再归档旧的，同一批调用里放行；不带 Task 的 Worker 放行。用第 8 期第三轮两遍的证据回放：第二遍 #50、第一遍 #79 那一刻被拒（`tmp/2026-12-01-coordinator-backend/evidence/p8/round-3/`）。
  - **认可之后又有交付**（只提示）：`done` 的 Task，做它的 Worker 在 `approval_entry` 之后又有 `worker.turn_end`，就在三处写出来：这个 Worker 回合结束在 batch 里的那一段（「Assigned Tasks」改成带状态，过期的加一句下一步：为这次改动建新 Task 并让它验证）、`read_status` 的 Task 行、`read T<n>`。回放：第三轮第一遍 T4、第二遍 T3、第一轮 T2 被标出，T1 不被标出。
  - 文字在 `@vibench/prompts`，措辞跟第 8 期第 4 轮一起定；逐字快照跟着改。
- [x] D292 到 D294（2026-12-03，`kb/docs/coordinator/tech-design-1.md` 第 22 节，`foundation/09-task.md`「notes」）：Task 的 notes。一次迁移（先读 `apps/server/AGENTS.md`「迁移」）。先写测试：
  - **表**：加 `crd_task_notes`（主键 `coordinator`、`task`、`n`；`author` 是 Worker 的名字，Router 写的为空；`text`；`at`），只插入，没有更新和删除的路径。`crd_tasks.note` 去掉，迁移时已有的值转成作者是 Router 的一条，`at` 取 `updated_at`。
  - **`add_task_note`**（每个 Worker 都有，参数 `task`、`note`）：交给过它（`crd_assignments` 里有它）、它是 `active`、Task 是 `doing` 或 `submitted` 时加一条，返回「已记下」；不交给它的、`todo`、`done`、`dropped` 的、空白的、超过 200 字符的各被拒绝一次，拒绝的文字写明下一步（D280）。验证者（role 是 `verify`）手上有 assignment 时也能加。调用不记 entry（不是 `worker.call`），不进这个 Worker 回合结束那一段里「这一回合动过的 Task」。
  - **`set_task_status` 的 `note`**：改成加一条作者是 Router 的 note；只带 `note`、不带 `status` 也行。
  - **读**：`read T<n>` 带最近 10 条 note（谁、什么时候、原文，最近的在前），超出的写条数，带 `notes: "all"` 读全部；`read_status` 和 `list tasks` 每个 Task 一行带最新一条。Router 和 Worker 读到的一样。
  - 第 6 期后端保留 API 80 的 `tasks[].note`：仅取最新 Router note，无此记录返回 `null`；全作者进度在 MCP 上读取。新写入统一按 Unicode 码点计数，旧值逐字回填。Router 写入继续沿用原审计和状态权限。第 11 期的 HTTP 历史和第 12 期的顶部展示另验。
  - 工具说明在 `@vibench/prompts`，先写最短能用的（只是进度就写 note，不用 `notify_router`；一段做完、方向变了、要等很久时写一句），措辞在第 8 期定；`scripts/dump-tools.ts`、逐字快照跟着改。

- [x] D285 的旧写入口补齐（2026-12-04）。`set_task_status` 拒绝让 `done` 回到 `submitted`、替换认可或再加 note。仅重放同一认可且不带 note 时幂等成功。结算那次可以同时附上最后一条 note，后续改动建新 Task，`depends_on` 指向原 Task。用 MCP、状态转移和依赖图回归覆盖。

### 测试与验证

| 验收标准 | 测试 |
|---|---|
| 1 | 「接缝」，中间重启两次 |
| 会话包自己的话（不属于哪条验收标准） | 「接缝」，真的会话包加假 SessionRunner，两个场景：恢复的启动成功之后，那句「接着做」被明确拒绝，Thread 上多一条要 Router 处理的、不指向任何话的记录；一条只列着「接着做」的 `ended`（原因 `failed`），那条记录照记、不指向它 |
| 2 到 17 | 「脚本」，一条标准一个场景；Worker 的回合由假 SessionRunner 按「造一个回合」的帮手发原生消息（含出错、被打断、撞额度结束的，和带额度观察的）。会话的故障用会话包 `./testing` 里的造：让一台设备离线、连上来；让 Dispatcher 正常退出、崩掉；让一条会话的进程出错退出；指定启动命令返回哪个错误码。Claude 的暂停也用它的帮手：改假 host 的 `claudeBlocked`，并把这台设备上 claude 的会话报成 `halted` |
| 18 | `test/boundaries.test.ts` |

规则类的另加 property test（固定种子）：

- 任意一棵 Task 的树和依赖，`dropped` 一个之后：结果和一个独立写的遍历逐条相符；含菱形的依赖、中间有 `done` 的。
- 任意一串对 Task 的 `status` 的改动：`dropped` 的不再变；`approval_entry` 只在 `done` 时有；返回的「因此 ready」等于改动前后 ready 集合的差。
- 任意合法和不合法的名字：规则和 PRD 第 1 条逐条相符。

这一期没有起真实的 claude，不按 `kb/docs/verification-steps.md` 走查。收尾在根目录跑 `pnpm test --changed` 和 `pnpm typecheck`。

### 风险与待定

- **Worker 回合结束指回去的 entry**：Claude 的按回合结束的消息自己列的输入，是准的。Codex 的是会话包推断的：一个回合一句话时指得对，回合中又发了话就说不清，那时不指。只影响 Thread 上那条回复指向谁，不影响叫醒和记录。
- **Codex 的撞额度会话包认不出**，报的是普通的出错：Codex 的 Worker 撞了额度，Router 收到的是一条要处理的出错回合，文字里有原因，由它定怎么办。
- **新开的 Worker 在启动命令有结果之前算不算在工作**，这一期按 `starting` 一律算 `working` 写；会话包的 `busy_since` 在这一段有没有值不影响结果，只影响进入的时间取哪个。
- **Codex 的会话启动时 MCP 没连上**，会话包看不出来（claude 的由启动成功的事件带着每个服务的状态，Codex 有没有对应的没查）。那样的 Worker 可能在第一次调工具时得到错误，也可能根本看不到这些工具；第 7 期对着真实的 codex 看它的工具列表。
- **工具的 JSON Schema Codex 收不收**没有实测，第 7 期第一件事就测。
- **压缩之后追加的那一段还在不在**，两种 harness 都没有实测；它是启动选项，claude 每次启动都传，Codex 只在新开 thread 时传、靠 thread 自己留着（第 1 期验恢复之后还在）。
- **一个 Coordinator 的 session 都在同一台设备上**（`brainstorm-3.md` D52）：Worker 的目录可以不同，设备取 Coordinator 的。
