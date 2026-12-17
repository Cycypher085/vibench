---
created: 2026-12-01
tags:
  - coordinator
  - router
  - reliability
---

# Coordinator 包的主循环：Thread、batch、Router 的运行，和它与会话包的接缝

总 plan 是 [index.md](index.md) 的第 5 期。依赖第 3 期 [sessions-package](sessions-package.md) 和第 4 期 [sessions-recovery](sessions-recovery.md)。Worker、Task、其余的工具和 MCP 的转接在第 6 期 [coordinator-core](coordinator-core.md)。机制的出处是 `kb/docs/coordinator/foundation/` 的 01、02、08、10、11、12。

第五轮 review（2026-12-01）之后改过：Claude 被暂停并进「等设备」，没有「要人批准」，也没有专门的继续（D233）；等额度没到点也可以重试（D237）；重试的规则从六行减到三行；输入的 ID 是整数。

## PRD

### 背景

前几期之后，Server 能开出 Coordinator 要的会话，但还没有 Coordinator 本身。三轮 review 里最重的问题都出在同一个地方：控制层和会话包之间。Router 的一个回合算不算处理完了这个 batch、Server 重启之后它的回复记到谁头上、它在等额度还是坏了、重试会不会把做过的事再做一遍。这些规则错一条，Router 就会永远停着，或者把一批话处理两遍。

所以把它单独做成一期，先做：包的骨架、Thread、主循环、Router 的运行。这一期没有 Worker，工具只有最简单的几个，够让 Router 的一个回合「调工具、留下副作用、给回复」。

### 目标

在包的测试里：用户说话，Router 收到一个 batch，写 Status、记一条 Decision，回复。并且在这条路上的任何一步重启、任何一个事件重复或晚到、Router 等额度、等设备（含 Claude 被暂停）、出错、被重试，结果都是确定的：每条该送的话恰好被处理一次，Router 不会停在一个没有人能让它动起来的状态。

### 功能与交互

用户看不到变化：包这一期没有接到 Server 上。它做出来的行为都出自 `prd.md` 5.3 和 `foundation/`：

1. **新建**：给设备、默认目录、host 的标记、是谁建的、Router 的模式、`features`，建出一个 Coordinator。各 role 默认的 Agent、Model、Effort 由 host 在这时给一份，存下来。这一期只跑 `isolated`，给 `in-project` 被拒绝。第一句话到了才启动 Router。
2. **对 Router 说话**：话记成一条 entry。Router 空闲就立刻送一个 batch；它在忙，话排着，等它这个 turn 结束和别的攒着的 entry 合成一个 batch。同一时刻只处理一个 batch。
3. **Router 的一个 turn**：它调的每个工具记成一条 entry，最后的回复记成一条 entry。所有工具立刻返回。一个没有文字的回合也算回复了，回复是空的。
4. **这一期的工具**，都是 Router 的：写 Status、读 Status、记 Decision、列出和读取（Decision、更早的 entry）。
   - 第一次写 Status 必须三段都给，并起 `title`；用户已经改过名的话，它给的 `title` 不用，返回里说明。之后给哪几段改哪几段，一段都不给被拒绝，带 `title` 被拒绝。
5. **Router 的状态**有四种，每种带原因和进入的时间：

   | 状态 | 意思 |
   |---|---|
   | `idle` | 空着 |
   | `processing` | 有一个 batch 送进去了，在等它这个 turn 结束 |
   | `waiting` | 这个 batch 走不下去，卡在一个外部条件上：等额度（到几点；或者要人来管，写明为什么）、等设备（设备不在线，或者这台设备的 Claude 被暂停了） |
   | `stopped` | 这个 batch 没处理完，要人决定：回合出错、被打断、会话坏了、丢了、被 Claude 的暂停停掉了、被停掉了或者没能回来、话没送到、不确定送到没有 |

   进 `waiting` 和 `stopped` 时 Thread 上各记一条只给用户看的系统记录，写明原因。
6. **等，不是坏了**：
   - 等设备：设备不在线，或者这台设备的 Claude 被暂停了。两种是同一回事：原来那条输入还排着，够得着了它自己会发出去，Router 回到 `processing`。不用重试，也没有「批准」这一步（D233）。
   - 等额度：这个 turn 已经以撞额度结束了，结束的事件自己带着计划（几点重置、几点可以继续、要不要人来管和为什么）。这一期由用户重试，没到点也可以：用户升级了套餐、额度提前恢复时不该被卡住，又撞了就再等。到点自动接着送在第 10 期。
   - Router 的回合进行到一半时被 Claude 的暂停停掉了：和会话丢了一样是 `stopped`，不是在等。那个回合做到哪了不知道。
7. **重试**是一个命令，Router 在 `stopped` 或 `waiting` 时才能用。它按那一刻的事实定怎么做：

   | 那一刻 | 怎么做 |
   |---|---|
   | 在等设备（含 Claude 被暂停），原来那条输入还留着没发 | 拒绝，写明够得着了会自己接着走 |
   | 上一次看到了回合结束，Router 的会话还能用 | 新的一次尝试，在同一条会话里再送：batch 原来的文字，后面附上之前各次尝试已经做了的调用。在等额度的也走这一行，到没到点、要不要人来管都一样 |
   | 其余：没看到回合结束（会话丢了、被 Claude 的暂停停掉了、不确定送到没有），或者会话不能再用了（坏了、没启动起来、没能回来而且不能再试） | 新的一次尝试，换一条会话：先是 Status，再是 batch，再是已经做了的调用。旧的那条先停掉 |

   重试那一刻设备够不着（不在线、Claude 被暂停）不拒绝：新的尝试照建，它的输入留着，过了宽限 Router 是 `waiting`，够得着了自己发出去。

8. **不确定送到没有**：Router 是 `stopped`。它的回复后来到了、而且 harness 自己写明这个回合处理的是这条输入，就照常记上、接着走；后来到的是一个出错的回合，就改成「回合出错」。回复到了、但只能靠推断说它是回这条输入的：不采信，回复记在 Thread 上、不算这个 batch 的，Router 还是 `stopped`。用户先点了重试，旧会话被换掉，它再来什么都不算数。
   - Server 重启造成的「发出去了没有结果」，会话包等设备连上、把旧事件补完之后才报告。所以重启之后 Router 先还是 `processing`；多数时候补来的消息里就有这条输入，根本不会进这个状态。
9. **重启和重复**：Thread、Status、Decision、排着的话都在。重启时 Router 正在处理的那个 batch，它的回复到了照常记上。同一个事件交来两次只处理一次。事件可能晚交付：控制层按事件上写着的、它发生时的事实判断，不按处理它时读到的会话状态判断。已经换掉的旧会话交来的事件、发来的工具调用都不算数，也不记。
10. **调用者要对得上**：一次工具调用，只有来自这个 Coordinator 的 Router 现在的那条会话才算数。对不上的直接拒绝并说明原因，Thread 上不留记录。对得上、但参数不对或者被规则拒绝的，Thread 上有这次调用和拒绝的原因，数据原样。
11. **发给 Agent 的文字**：batch 的格式、重试时附的那一段、这几个工具的说明、截断的规则。Router 的系统提示词这一期只有最短的一版，够它读懂 batch、知道工具立刻返回、最后给一段回复；正式的在第 8 期。

### 不做的事

- 第 6 期的：Worker、Task、Flag、其余的工具、MCP 的转接、Worker 的第一条输入。
- 第 7 期的：HTTP 和 MCP 的路由、真实的会话、试验台。
- 第 9 期的：Question、`@名字`、打断、附件、end 和 reopen、`in-project`。
- 第 10 期的：时钟、换 session 的简报、Router 出错后的自动重送和自动等待。

### 验收标准

都是包的测试。两套测试环境，每条写明用哪套：

- **「脚本」**：Router 是按脚本回答的那个假的（K18 的第二个实现），验控制层自己的规则。
- **「接缝」**：Router 的运行是真的 harness 实现，会话包是真的，只有最底下的 SessionRunner 是假的。测试扮 Router：从假 SessionRunner 收到输入，经 `callTool` 调工具，再发原生消息（带输入 ID 的 user 回显、回复、回合结束）。Server 重启、回执丢失、事件重交都在这一套里造。

括号里是 `prd.md` 第 10 节对应的编号，它们在真实的 claude 上的那一半在第 7、8 期验。

1. 「接缝」新建，说第一句话：Router 的会话按 `isolated` 的参数开出来（空目录、没有内置工具、不加载设置、只连 Coordinator 的 MCP 且必须连上、不查 git、关着自动送话）；会话是先开出来、启动成功之后才收到输入的，输入只有一条，是只含这句话的 batch。它写 Status、回复之后，Thread 上是用户的话、它的工具调用、它的回复，`title` 和 Status 的三段都在（1）。
2. 「脚本」Router 在处理时到了三句话：三条都排着；Router 这个 turn 结束后，它们在同一个 batch 里，按 `seq` 的先后（5）。连着登记许多次「看一眼」，进行中的 batch 始终只有一个。
3. 「脚本」只有参考用的 entry 没送时不建 batch；来了一条要回应的，它们一起进同一个 batch。没送的超过条数上限：先送最早的那些，剩下的在下一个 batch。
4. 「接缝」每一步之后「重启」（先 `close()` 旧的两个包：Coordinator 包的 `close()` 之后不再处理「看一眼」和事件，会话包的放弃还在路上的命令结果；再从同一个库重新造两个包；假设备那一边的事件记录留着）：说完话之后、batch 建好但启动命令还没发出去时、输入发出去回执到之前、Router 调了一个工具之后、原生的回合结束入库但还没交给 Coordinator 时、它回复之后。每种最后 Thread 上的内容都一样；库里 Router 的输入只有一条，发给设备的 `session.send` 只有一次（回执前重启的那一种：没有再发）。
5. 「接缝」会话包把同一个回合结束的事件交来两次：Thread 上只有一条。处理它的事务回滚了再交来：也只有一条。一个不产生 entry 的事件（输入结果不明）交来两次，中间 Router 已经回复并开始处理下一个 batch：第二次什么都没动，下一个 batch 没有被停掉。
6. 「接缝」输入发出去、回执到之前重启：
   - 设备连上来，补发的原生消息里有这条输入：Router 一直是 `processing`，没有进过 `stopped`；回复到了照常记上，Router 回到 `idle`。
   - 补完了仍然没有这条输入（或者设备过了时限还没连上来）：这时 Router 才是 `stopped`，原因是不确定送到没有。然后分三种：
     - 回复到了，回合结束的消息列着这条输入：照常记上，batch 做完，Router 回到 `idle`。
     - 回复到了，但回合结束的消息没有列输入（只能靠推断）：Thread 上有一条不属于任何 batch 的 Router 回复；Router 还是 `stopped`，尝试还开着。重试：换了一条会话。
     - 先重试：旧会话被停掉；新的一条会话收到 Status、这个 batch、已经做了的调用。之后旧会话的回复和工具调用到了：都没有记，新的这次尝试没有受影响。
7. 「接缝」Router 记了一条 Decision 之后回合出错：Router 是 `stopped`。重试：在同一条会话里，送去的文字是 batch 原文加「已经记了这条 Decision」。再出错再重试：附的那一段里这条 Decision 只出现一次，文字不是在上一次的全文后面又接了一段。
8. 「接缝」进程丢了，按「结束了」的事件上写着的事实分：
   - Router 记了一条 Decision 之后丢了（输入已经交出去了）：Router 是 `stopped`，原因是会话丢了。重试：换了一条会话。
   - batch 的输入还排着没交出去时丢了：尝试保持，Router 还是 `processing`；会话回来之后这条输入送出去了，只有一次尝试、一条输入。把这个「结束了」的事件积压到输入送出去之后才交付：结果一样。
   - 同上，但会话包报告「没有恢复」，上面列着这条输入：Router 是 `stopped`，原因是会话没能回来。重试：换了一条会话（没看到回合结束）。之后写着不能再试的那条会话也不会再被用来送新的 batch。
   - Router 空闲时丢了：状态没有变；下一句话照常送到（会话自己回来了）。
   - Router 的会话在处理时被人停掉了（应急停）：Router 是 `stopped`，原因是会话被停掉了，不是一直 `processing`。
9. 「接缝」Router 的回合出错（看到了回合结束），之后它的会话出错退出了，再重试：换了一条会话，没有往那条里送。
10. 「接缝」Router 空闲时会话被空闲释放；释放的事件晚到，那时下一个 batch 已经送出：这条输入在事件的「还排着」里，这个 batch 没有被判成失败，照常处理完。
11. 「接缝」等设备：设备离线时说话，Router 先是 `processing`，过了宽限是 `waiting`、原因是等设备；重试被拒绝。设备回来：原来那条输入发出去了，Router 回到 `processing`，回复后 `idle`。整个过程只有一次尝试、一条输入。「在等」的事件上列着别的输入、没有这次尝试的那条：Router 的状态不变。
12. 「接缝」等额度：
    - Router 的回合以撞额度结束：Router 是 `waiting`、原因是等额度，到几点、几点重置都在，只有一条系统记录。没到点就重试：不被拒绝，在同一条会话里再送，附着已经做了的调用；这一次又撞了，Router 又是 `waiting`，计划上的次数加了一。
    - 计划是要人来管的（没有重置时间）：原因里写着为什么，没有「到几点」；重试照做。连着撞到第 4 次：计划是要人来管的，原因是连着撞了太多次。
    - 等额度时这台设备进了暂停：Router 的状态和原因都没有变（额度的计划不因为暂停改动）。这时重试：新的尝试的输入留着没发，过了宽限 Router 是 `waiting`、原因是 Claude 被暂停；解除之后它自己发出去了，Router 回到 `processing`。
13. 「接缝」Claude 被暂停：
    - 暂停着的时候说第一句话：没有命令发出；宽限之内 Router 是 `processing`，过了宽限是 `waiting`、原因是 Claude 被暂停。重试被拒绝。解除之后不用重试：会话启动，原来那条输入发出去了，还是第一次尝试，Router 回到 `processing`。暂停不到宽限就解除：Router 一直是 `processing`，Thread 上没有「在等」的记录。
    - Router 空闲时它的会话被暂停停掉：Router 的状态没有变。暂停期间用户说话：过了宽限 Router 是 `waiting`；解除之后会话回来，话送出去了，只有一次尝试、一条输入。
    - Router 的回合进行到一半时被暂停（输入已经交出去了）：Router 是 `stopped`，原因是被 Claude 的暂停停掉了。暂停还在时重试：换了一条会话，新的尝试的输入留着，过了宽限 Router 是 `waiting`；解除之后发出去了，附着已经做了的调用。
    - 已经在等设备（离线），设备连上来而 Claude 被暂停着：Router 还是 `waiting`，原因换成 Claude 被暂停，Thread 上没有多一条记录；解除之后输入发出去了。
14. 「接缝」Router 的会话启动成功的事件上 Coordinator 的 MCP 是没连上：一条输入都没有发出过；Router 是 `stopped`，原因是启动失败；只有一条系统记录，不是两条。重试：新的一条会话。启动命令明确报错：同样。
15. 「接缝」一个不是由任何 batch 引起的回合结束了（测试直接发原生消息造一个）：Thread 上有一条不属于任何 batch 的 Router 回复，Router 的状态没有变。
16. 「脚本」工具调用：
    - 来自一条不是现在的会话（换掉了的）：被拒绝，Thread 上没有记录，没有登记「看一眼」。
    - 参数不对：Thread 上有这次调用，标着被拒绝，带原因。
    - 被规则拒绝（第二次写 Status 时带 `title`）：同上。另造一个先写了一行数据、再拒绝的工具（只在测试里注册）：那一行没有留下。
    - 被拒绝的调用不出现在重试附的「已经做了的调用」里；读取的调用也不出现。
    - Router 读一条 entry：Thread 上这次调用只记了参数和读到的 ID，没有把那条 entry 的全文再存一遍。
17. 「脚本」一条很长的用户的话：Thread 上和 batch 里都是全文。一条很长的系统记录或 Decision 的理由：batch 和 `read` 里是截断过的，写着省略了多少字。
18. 「脚本」处理「看一眼」时出错（让 host 的一个函数抛错）：进程没有崩，错误记了日志；下一次 `tick` 把这个 Coordinator 接着推进了。
19. 包的源码里没有 `apps/` 的引用；`src/control/`、`src/tools/` 里除了 `router-harness.ts` 没有引用会话包。再用一个手上没有会话包实例的按脚本回答的 Router 实际跑一遍说话、调工具、换会话：都走得通。

## Tech Design

### 现状

- 这个包是新的。它要用的会话包的接口在 [sessions-package](sessions-package.md) 和 [sessions-recovery](sessions-recovery.md)：
  - 都能在调用方的事务里调的：`open(tx, opts)` 返回会话 ID；`send(tx, sessionId, text, { origin })` 返回这条输入的 item ID（整数，只在会话包的 item 表里唯一，记它的地方都连着会话 ID）；`stop(tx, sessionId)`。
  - 读：`get`、`currentTurn`、`items`、`input(sessionId, itemId)`、`blocked(sessionId)` 和 `deviceBlocked(deviceId, agent)`（现在挡着发命令的是 Claude 被暂停、设备不在线，还是没有；说的是设备此刻的状态）。这一期自己不用这两样（重试表不看够不够得着）；第 9 期要用时经 K18 的接口和 `src/workers/` 读，控制层不直接调。
  - Claude 的暂停在会话包里只是「够不着」的一种（D233）：暂停期间命令留着，解除之后自己接着发；被它停掉的会话（原因 `halted`）之后和进程丢了的一样办。没有「要人批准」，也没有要使用者调的「继续」。
  - 事件：`onEvent(owner, …)` 和 `consume(tx, id)`、`onChange`。它交来的有 `started`、`start_failed`、`turn_ended`、`settled`、`ended`、`input_failed`、`input_unknown`、`waiting`、`resumed`、`recovered`、`recovery_failed`。
  - 每个事件带着它发生时的事实，可能晚交付：
    - `turn_ended`：第几个回合；这个回合处理了哪几条输入、其中哪几条是推断的、有没有说不清归谁的输入；怎么结束的、错误的文字、回复全文；撞额度结束的带着计划 `limit`（`resetsAt`、`continueAt`、`manual`、`manualReason`、`rearms`）。
    - `ended`：原因；是不是使用者要它停的（`stopRequested`）；`wasWorking`、`backgroundTasks`；`queued`（还排着没交出去、会带着会话回来的输入）、`failed`（排着而跟着这次结束记成失败的输入，不另报）、`handed`（交出去了还没被哪个回合处理的输入）、`inHistory`（`handed` 里进了对话历史的，D277；Router 不用它：Router 的会话关着自动送话，没有「接着做」，尝试照下面的表算失败）。使用者要它停时，停之前排着的在 `failed` 里，停之后才送来的在 `queued` 里；原因是 `failed`、不是使用者要它停的时，排着的都在 `failed` 里。
    - `start_failed`：`failed`（跟着失败的输入）。`recovery_failed`：`inputs`（跟着失败的输入，只列使用者送的）、`retryable`。两个事件上的字段名不一样，照会话包的类型写。
    - `waiting`：`wait`（`device_offline`、`claude_halted`）、`since`、`inputs`（被挡住的输入）、`waitSeq`。同一次等待换了原因会再来一条，`waitSeq` 是新的。`resumed`：`wait`、`waitSeq`。等额度没有 `waiting`：计划在 `turn_ended` 上。
  - 输入的送达和归属是两件事：harness 收下一条输入只说明它进了队列；它被哪个回合处理，到回合结束时才定。claude 的回合结束的消息自己列着处理了哪些输入；没有这张清单时会话包才推断。
  - 它的 `./testing` 入口里有假的 SessionRunner（能扣住每种命令的结果、指定错误码、让设备离线和连上来、补发旧事件、让 Dispatcher 正常退出或崩掉、让一条会话的进程出错退出、改一台设备的暂停状态并把上面 claude 的会话报成 `halted`）、「造一个回合的原生消息」的帮手（带或不带输入的 ID；以出错、被打断、撞额度结束；带 MCP 服务状态的启动成功）、「从同一个库重新造一个 `Sessions`」和「同一个事件交两次」的帮手。
- 数据库的事务是同步的（`node:sqlite`），没有「提交之后」的钩子。Server 现有的惯例是领域函数在事务里返回要发的事件，调用方提交后自己发。
- 发给 Agent 的文字都在 `packages/prompts`：纯函数，不读时钟、不取随机数，变量用 `{{名字}}`，一次扫描填完（`src/render.ts` 的 `renderSegments`）。它的 `AGENTS.md` 现在写的是入口只导出四组、新文字放 `src/sessions/` 和 `src/blocks/`。`test/boundaries.test.ts` 守着纯度和它能引用哪些包，`test/verbatim.property.test.ts` 守着「用户的文字原样出来」。现有的发给 Agent 的正文都是英文。
- 仓库里校验数据用 zod（`packages/protocol`），版本是 4，自带转成 JSON Schema 的函数。

### 方案

包里一个对象 `Coordinators`，由 `createCoordinators(host)` 造出来。内部按 `foundation/02-modules.md` 分四块，依赖只向下，向上只发事件。这一期做出控制层的全部、Components 的两个、Composer 的一半；工作层是空的，第 6 期填。

```
控制层  thread、delivery、router（K18 的接口和 harness 的实现）、tools（工具表）
工作层  （第 6 期）
Composer（Router 的启动参数、batch、重试时附的那一段、截断）   ──> @vibench/prompts
Components（Status、Decisions）
```

**事务和「提交之后」**（K11）。包里所有带事务的函数只做两件事：写数据，和登记一次「待会儿看一眼」。「看一眼」是 `kick(coordinatorId)`：用 `queueMicrotask` 排在当前这段同步代码之后，届时按库里的状态决定做什么。事务的回调里不能有 `await`。

- 同一个 Coordinator 登记多次只看一眼；看之前先把登记清掉。
- 事务回滚了，这一眼看不到被回滚的写入，所以不会为它们发任何东西；它仍然可能看到更早提交的、还没处理的事。
- `kick` 做的事只有一件：`pump`。它整个包在 try 里：出错记日志，不让异常冒出微任务（那会让整个进程退出）。
- 漏掉的由 `recover()`（启动时）和 `tick(now)`（host 每隔几秒调）补：`tick` 这一期只做一件事，对每个 `open`、Router 是 `idle`、还有该送而没送的 entry 的 Coordinator `kick` 一次。
- `onChange`（给界面刷新用）同样排在微任务里，提交之后才发。它带什么内容第 11 期才定，这一期只保证提交之后才发。

**一条 entry 从产生到被处理**

1. 任何一处要往 Thread 上记，都调 `appendEntry(tx, …)`，在调用方的事务里取下一个 `seq`（这个 Coordinator 现有的最大值加一），并登记一次 `kick`。`seq` 不另用计数器：事务回滚了，这个号就没有被用过。所以提交了的 `seq` 从 1 起连着，没有空号；第 11 期的读接口靠这一点判断一段 Thread 读没读全。
2. `pump(coordinatorId)` 在**一个事务**里做完下面所有事，要么都成要么都不成：
   - 看三个条件：Coordinator 是 `open`；Router 的状态是 `idle`；有还没送、而且 `expects` 是 `reply` 或 `act` 的 entry。有一个不成立就什么都不做。
   - 建一个 batch，把最早的那些还没送的、`expects` 有值的 entry 归给它，不超过条数上限。由 Composer 拼出 batch 的文字，存在 batch 上。
   - 记第一次尝试；调 Router 的运行：它现在的会话还能用（或者还没有会话）就 `deliver`，用不了了就 `replace`（文字前面加一份 Status）。运行把文字落成一条会话的输入，返回这条输入的 item ID，记在尝试上。
   - Router 的状态改成 `processing`。
3. Router 调工具：经工具表，每次调用和它的写入在一个事务里，记一条 `router.call`，带着是哪个 batch 的哪一次尝试。
4. Router 的运行报告这次尝试「回复了」：在交来这个事件的那个事务里，记 `router.turn_end`、尝试和 batch 记成做完、Router 的状态回到 `idle`，登记 `kick`。

哪些 entry 送给 Router：`expects` 有值的。没有值的不送：Router 自己产生的（`router.call`、`router.turn_end`），和只给用户看的记录（第 6 期的 `worker.call`、这一期的「Router 停下了」）。Thread 的先后是 `seq`（记下的先后）；每条另有 `at`（发生的时间）。

条数上限只作防御，定得大（默认 200）。一个 batch 可能因此只装了参考用的 entry、而叫醒 Router 的那一条还在后面：Router 多跑一个 turn，下一个 batch 接着送。

「有没有该送给 Router 的、取哪几条」写成一个函数，`pump` 和 `tick` 都只问它，不各写一遍条件。这一期它就是上面那两句：还没送、`expects` 有值的 entry，里面有要回应或要处理的才算要叫醒。第 9 期起它换成 `pendingForRouter(tx, coordinatorId)`，返回 `{ entries, wakes, blockedBy }`：多出跳过 `dropped` 的话、停在第一条还「留着」的话前面这两样（见第 9 期「哪些话可以送给 Router」），`pump` 和 `tick` 的调用处不用再改。

**Router 的运行**（K18）。控制层只认这个接口，所有调用和回报都带着事务：

| 控制层调它 | 做什么 |
|---|---|
| `deliver(tx, 尝试)` | 把这段文字送给 Router 现在的那条会话，返回输入的 ID。还没有会话就先开第一条（`open`），再 `send`：第一条输入和后面的走同一条路 |
| `replace(tx, 尝试)` | 停掉现在的会话，开一条新的，再把这段文字 `send` 给它，返回输入的 ID |
| `stop(tx)` | 停下（归 end 用，第 9 期） |
| `usable(tx)` | 现在的会话还能不能接着用。能：还没有会话；进程在；结束的原因是 `stopped`、`released`、`lost`、`halted`（再送输入它会回来；设备这时够不着也算能用，输入会留着）。不能：启动失败的；会话包记着「没有恢复」而且不能再试的；运行中出错退出的（会话包肯让它回来，Router 不冒这个险，换一条带着 Status 的） |
| `isCurrent(tx, 会话 ID)` | 这条会话是不是 Router 现在的那一条 |
| `describe()` | 第几条会话、会话的 ID、模式、context 占用 |
| `currentTurn(tx)` | Router 现在那条会话的 ID 和它现在是第几个回合（已经结束的回合数加一；还没有会话是空）。`callTool` 记 `router.call` 的 `session_id`、`turn` 用，放在工具的上下文里。按脚本回答的 Router 用自己的计数 |

| 它回报（在处理事件的事务里） | 含义 |
|---|---|
| `replied(tx, 尝试, 回复, context 占用)` | 这次尝试的回合正常结束了 |
| `failed(tx, 尝试, 原因, 看到回合结束了没有, 原始的错误?)` | 没做完。原因：回合出错、被打断、撞了额度（带着计划）、会话丢了、被 Claude 的暂停停掉了、会话坏了、会话被停掉了、会话没能回来、没启动起来、话没送到。事件上有原始的错误文字（`turn_ended`、`start_failed`、`ended`、`recovery_failed` 的 `error`）就带上，记进这次尝试的 `error` 和 `router_reason` 的 `error` |
| `uncertain(tx, 尝试)` | 不确定送到没有 |
| `waiting(tx, 原因, 细节)` | 这次尝试的输入被挡住了：设备够不着。原因是设备不在线或者 Claude 被暂停；细节是会话包事件上的 `waitSeq`。事件上的 `since` 不传进来：`router_state_since` 记的是处理这次回报的时间 |
| `resumed(tx, waitSeq)` | 那一次等到了，原来的输入发出去了 |
| `stray(tx, 回复)` | 一个算不到任何尝试头上的回合结束了：不是任何尝试引起的（第 9 期 `in-project` 的 Router 自己开的回合），或者只能靠推断对上、不采信的。只记一条不属于任何 batch 的 `router.turn_end`，不动 Router 的状态 |

- **还开着的尝试**：`ended_at` 是空的那一次，一个 Coordinator 最多一个。`uncertain` 的尝试还开着：它之后可以被 `replied` 或 `failed` 结束，也可以被重试取代。
- **一个回合属于哪次尝试**：按会话包报的「这个回合处理了哪几条输入」和还开着的尝试上记的输入 ID 对，不靠「现在正在处理哪个」来猜。三种结果：
  - 不是推断的那几条里有它：这个回合就是这次尝试的。
  - 它只在推断的那几条里，或者它在说不清归谁的输入里：**不采信**。回复按 `stray` 记下，尝试还没有报过 `uncertain` 的报 `uncertain`。Router 的会话是 claude 的，正常的回合结束都自己列着输入；没有清单的只有送达失败的、进程崩掉后补出的那两种，本来就是故障，交给人定比猜一个归属稳妥。
  - 都没有它：`stray`，尝试不动。
- Router 调工具不经这个接口：两种实现都直接调工具表。调用记到还开着的那次尝试名下；没有还开着的尝试（`stray` 的回合里调的），`by_batch` 是空。
- harness 的实现用会话包。它开 Router 的会话时关着自动送话，一个 batch 没处理完怎么办只由控制层定。
- 测试用的按脚本回答的 Router 是另一个实现：`deliver` 只记下这次尝试，返回一个假的输入 ID；测试接着「放行」它，它在事务之外照脚本一个一个调工具表，最后报上表里的一种。它不在 `deliver` 里同步调工具：真实的 Router 不会那样。它有自己的一套假的会话 ID，`isCurrent` 认它们。
- 后面的期往这个接口上加，两个实现都要跟着加：第 9 期加 `blocked(tx)`（Router 现在那条会话发不发得出命令：`claude_halted`、`device_offline` 或者空；还没有会话时按 Coordinator 的那台设备说），`describe()` 多一样「这条会话是不是正在回合里」；按脚本回答的 Router 两样都恒答没有。第 10 期加 `retire(tx)`（停掉现在的会话并结束它的登记，之后没有「现在的会话」，`replace` 那时只是少了停旧的那一步）和 `overdue(tx, 尝试, now)`（这次尝试是不是超时了），`describe()` 多两样（用掉的 token、这条会话空不空着）。

**回报之后控制层做什么**

| 回报 | 尝试 | Router 的状态 | Thread |
|---|---|---|---|
| `replied` | 结束，`replied` | `idle` | `router.turn_end` |
| `failed`，原因是撞了额度 | 结束，`failed` | `waiting`，等额度。原因一步写全：几点可以继续、几点重置、要不要人来管和为什么，都出自回合结束的事件上的计划 | 一条只给用户看的系统记录 |
| `failed`，别的原因（含被 Claude 的暂停停掉了） | 结束，`failed` | `stopped`，带原因。原因是会话丢了的，提交之后那一眼自动重试一次（2026-12-08 补，runtime-layering 决定 9） | 同上 |
| `uncertain` | 还开着，标 `uncertain` | `stopped`，不确定送到没有 | 同上 |
| `waiting`，尝试还开着（输入留着没发），Router 是 `processing` | 不变 | `waiting`，等设备，带原因（设备不在线、Claude 被暂停）和 `waitSeq` | 同上 |
| `waiting`，尝试还开着，Router 已经在等设备（同一次等待换了原因） | 不变 | 原因和 `waitSeq` 换成新的，进入的时间不变 | 不记 |
| `resumed`，Router 正在等的就是这一次（`waitSeq` 一样）、尝试还开着 | 不变 | `processing` | 不记 |

别的组合（比如 `resumed` 到的时候 Router 不在等）什么都不做。

**会话包的事件**。包向会话包注册一个处理函数；每个事件在一个事务里：先 `sessions.consume(tx, id)`，没认领到就什么都不做（已经处理过了）；再按会话 ID 查出它是哪个 Coordinator 的 Router（第 6 期加上 Worker），做下表的事。写入出错整个事务回滚，事件留着重交。

Router 的会话的每种事件：

| 事件 | 做什么 |
|---|---|
| `started`、`settled`、`recovered` | 不管 |
| `start_failed` | 有还开着的尝试：`failed`（没启动起来，没看到回合结束）。它的输入在事件的 `failed` 里，已经记成失败，不会另来一条输入 `failed` |
| `turn_ended` | 按上面「一个回合属于哪次尝试」对。是这次尝试的：正常结束 `replied`；出错、被打断 `failed`（看到了回合结束）；撞了额度 `failed`（看到了回合结束，带着事件上的 `limit`）。不采信的：`stray` 加 `uncertain`。对不上的：`stray` |
| `ended`，使用者要它停的（事件上的 `stopRequested`，不管原因是哪一种） | 还开着的尝试的输入在事件的 `failed` 或 `handed` 里：`failed`（会话被停掉了，没看到回合结束）。在 `queued` 里（停之后才送来的）：不管，会话包会带着它回来再发。没有还开着的尝试：不管，再有输入它会回来 |
| `ended`，原因 `released` | 不管。释放途中送来的输入在事件的 `queued` 里，会话包会带着它回来再发 |
| `ended`，原因 `lost`、`halted` | 尝试的输入在 `handed` 里：`failed`（会话丢了，或者被 Claude 的暂停停掉了；没看到回合结束）。在 `queued` 里：不管，会话包会带着它回来并送出去，不看自动送话开没开。被暂停停掉的要等暂停解除，过了宽限会来一条带着这条输入的 `waiting`；没能回来的话接着会来 `recovery_failed` |
| `ended`，原因 `failed` | 有还开着的尝试：`failed`（会话坏了，没看到回合结束）。排着的输入会话包已经记成失败、列在事件的 `failed` 里 |
| `recovery_failed` | 还开着的尝试的输入在事件的 `inputs` 里：`failed`（会话没能回来，没看到回合结束）。`retryable` 是假的，这条会话从此 `usable` 是假 |
| `waiting` | 还开着的尝试的输入在事件的 `inputs` 里：`waiting`，原因按事件的 `wait`。否则不管 |
| `resumed`，等设备的那两种 | `resumed`，带着 `waitSeq` |
| `resumed`，`usage_limit` | 不管。Router 的会话关着自动送话，会话包不会替它到点继续，这个事件不会来 |
| `input_failed` | 是还开着的尝试的那条输入：`failed`（话没送到，没看到回合结束） |
| `input_unknown` | 是还开着的尝试的那条输入：`uncertain` |
| 别的、以后新加的 | 记一条日志，不管。新加一种只供观察的事件不该让 Router 停下 |

四条通用的规则：

- **按事件上的事实判断**：一条输入当时是排着还是交出去了，看事件上的 `queued`、`handed`、`inputs`，不读它现在的送达状态。事件可能积压着晚交付（前面有一条在等 git），那时这条输入早就发出去了，按现在的状态判会把一次好好的尝试判成失败。
- **只处理一次**靠先认领（见上），不靠在 Thread 上查重：好几种事件处理完不留下 entry。
- **旧会话**：不是这个 Router 现在那一条会话交来的事件，认领了就完，不记。
- **查不到归属的会话**：处理函数是按 `owner` 注册的（这个包开的会话，`owner` 一律是固定的字符串 `coordinator`），本来就只收到自己开的会话；真的查不到（数据不对）记一条日志。

**重试**。`retryRouter` 在一个事务里读当时的事实，按 PRD 第 7 条那张表从上往下，第一个成立的就是。表里的每一行对应：

1. 状态是 `waiting`、原因是等设备（设备不在线或 Claude 被暂停）、尝试还开着：拒绝。原来那条输入留着，够得着了会话包自己发。
2. 上一次尝试 `saw_turn_end` 是真，而且 `router.usable(tx)`：把还开着的尝试结束掉（`uncertain` 的会走到下一行，不到这里）；新的一次尝试，`deliver`。
3. 其余：把还开着的尝试结束掉；新的一次尝试，`replace`。

每次尝试记下走的是哪一行（`crd_batch_attempts.via`：`deliver` 是在原来的会话里送，`replace` 是换了一条）。第 10 期在这张表上加一条：第 2 行之前先看用户要求过换会话没有（`crd_coordinators.router_switch`），记着就走第 3 行。这张表另写成一个不带「Router 在 `stopped` 或 `waiting` 时才能用」那道检查的函数，`retryRouter` 命令、第 9 期的 reopen、第 10 期的自动重试和额度到点都调它。

三行都不看设备此刻够不够得着，也不看额度到没到点：

- 够不着时第 2、3 行照做，新的尝试的输入由会话包留着；过了宽限它报 `waiting`，Router 进 `waiting`，够得着了自己发出去。重试不会因为 Claude 被暂停而被拒绝，也就不存在「暂停解除之后要再点一次」的状态。
- Router 在等额度时走第 2 行（撞额度的回合看到了结束）。这条会话正在等额度，会话包把这条输入算成一次「继续」，到没到点、计划是不是要人来管都照送；又撞了，回合结束的事件上是新的计划，Router 再进 `waiting`。连着撞的次数由会话包数（第 4 次撞起计划是要人来管的），这里不另数。

第 2、3 行送去的文字都从 batch 上存的原文拼，不从上一次尝试的全文拼：原文，加「之前各次尝试已经做了的调用」；第 3 行前面再放一份 Status（和 `read_status` 读到的一样，但「最近的 entry」只取这个 batch 之前的，免得同一批话出现两遍）。第 10 期把这份 Status 换成 Router 的简报。

「已经做了的调用」：这个 batch 名下的 `router.call` 里没有被拒绝、而且有副作用的那些，按 `seq` 排，每个一行（工具、参数、返回的 ID）。读取不算。第 9 期起处理函数可以把一次调用标成 `noop`（照常记了 `router.call`，但什么都没做，比如打断一个没在回合里的 Worker），标了的也不算。

`uncertain` 之后晚到的回合：它处理的输入里（不算推断的）有那次还开着的尝试的输入，正常结束就 `replied`，否则 `failed`（看到了回合结束）。只能靠推断对上的：按 `stray` 记，尝试还是 `uncertain`，Router 还是 `stopped`。尝试已经被重试结束掉了，那条会话也已经不是现在的，按「旧会话」不管。

**工具表**（K17）。每个工具一项：名字、参数（zod）、说明（文字在 `@vibench/prompts`）、给谁（按调用者的身份和 Coordinator 的设置判断）、有没有副作用、处理函数 `(tx, 上下文, 参数) → 返回的文字、关联对象`。上下文里有调用者、这次调用的 entry 的 `seq`、它归在哪次尝试、调用者的会话 ID 和回合号（Router 的来自上面的 `currentTurn`，Worker 的由 `src/workers/` 给）。参数的 schema 和说明可以按调用者不同（第 6 期的 `list`、`read` 用到）。

`callTool(调用者, 名字, 参数)`，调用者是「哪个 Coordinator 的 Router（第 6 期加上：或哪个 Worker），用的是哪条会话」。在一个事务里：

1. **确认调用者**：Coordinator 是 `open`；这条会话是 Router 现在的那一条（`router.isCurrent`）。不成立：返回拒绝和原因（Coordinator 已经 end、这条会话已经被换掉），**不记 entry，不登记 `kick`**，到此为止。换掉的旧会话晚到的调用就是这样被挡在 Thread 外面的。
2. 取这次调用的 entry 的 `seq`，查出还开着的尝试。取号就是这时把这条 `router.call` 的行先记下（工具、参数、是哪次尝试的；结果待填）：处理函数里再记别的 entry，拿到的是后面的号。
3. 查这个调用者有没有这个工具，校验参数。不过：跳到第 5 步，记成被拒绝。
4. 在一个 savepoint 里跑处理函数。它拒绝或者出错：回滚到 savepoint，数据原样，记成被拒绝。
5. 把结果填进第 2 步的那条 `router.call`：返回、有没有被拒绝和原因。和第 2 步在同一个事务里，事务之外看不到只有一半的那一条；归属（`by_batch`、`by_attempt`）第 2 步就填好了，这里不改。
6. 登记 `kick`。

读取类的调用（`read_status`、`list`、`read`）在 entry 里只记参数和「返回了哪些对象的 ID」，不记返回的全文：不然一次读取会把之前的 entry 整段装进一条新的 entry，再被下一次读取装进去。

这一层保证到哪为止：一次进来的调用恰好执行一次。模型没收到返回、自己又调了一次，是两次调用，Thread 上看得见两条，程序不去重。

**调用比原生消息先到**（第 3 期对着真实的 claude 看到的）：工具调用走 HTTP 直接到 Server，这个回合的原生消息经 Dispatcher 的连接来。调用到的时候，包可能还没看到这个回合开始；连接断着、在补发时，还可能没看到上一个回合结束。所以 `callTool` 和处理函数不拿「调用者这一刻在不在回合里」做判断：它能调工具，就是在回合里。认调用者只看会话是不是现在的那一条，归属只看还开着的尝试，这两样都不等原生消息。回合号是记的那一刻包知道的，落后时会少一；它只用来定位，不拿它判断归属。测试里要等状态的（扮 Router 的脚本、真实检查）等包赶上来，产品的路径上不等。

**被取消的调用**：claude 打断一个进行中的 MCP 工具调用时发 `notifications/cancelled`，不断开连接（第 3 期实测）。工具都是立刻返回的，一次调用是一个事务，没有能中途停下的东西：这个通知和别的通知一样不回、不做任何事（第 6 期的转接）。那次调用提交了就算数，Thread 上照常有它，返回被 claude 丢掉；被打断的回合怎么记照「回报」那张表。

工具转出的 JSON Schema 要两种 harness 都收得下：顶层是 `type: object`，没有 `$ref`，顶层没有 `anyOf`，去掉 `$schema`。可选的参数用「可以不给」表达，不用「可以是空」。

**这一期的工具**（都是 Router 的）

| 工具 | 参数 | 规则和返回 |
|---|---|---|
| `write_status` | 可选 `goal`、`summary`、`next`、`title` | 还没写过 Status：三段和 `title` 都要给；用户已经改过名的，`title` 不用，返回里说明。写过之后：给哪几段改哪几段，一段都不给被拒绝，带 `title` 被拒绝 |
| `record_decision` | `chose`、`why`；可选 `links` | 第一版都记成用户定的。`links` 里的短 ID 要存在。返回 `D12` |
| `read_status` | 无 | 写的三段；最近几条 Decision；最近若干条 entry（每条一行）。第 6 期加上 Tasks、Worker、Flag |
| `list` | `what`：`decisions`、`entries`。`entries` 可带 `before`（`#129` 这样的 ID）、`limit` | 每条一行：ID 和开头的一句 |
| `read` | `id`：`D12`、`#129` | 这一条的全部字段和关联对象的 ID。长的内容按送给 Router 的规则截断 |

**Composer**（这一期的一半）

- **Router 的启动参数**（`isolated`）：目录是 host 给的 Router 目录，不存在就建；没有内置工具；不加载设置；MCP 只有 Coordinator 的，路径 `/mcp/<Coordinator ID>/router`，标成必须连上（没连上是第一条输入发出之前的启动失败，会话包报 `start_failed`）；整段系统提示词；关掉 harness 自带的提问和 plan mode；不查 git；关着自动送话。Claude 运行方式的快照向 host 要，按建这个 Coordinator 的人取，开会话时取一次，存在会话的启动选项里，恢复时沿用。
- **batch**：开头是送出的时间。每条 entry 一段，标签带一个这个 batch 独有的随机后缀（由 host 的随机数给；它只防正文里长得像标签的文字被读成边界），写明：它的 ID（`#129`）、哪一种、谁发的、发给谁（不是给 Router 的才写）、什么时候、要它回应还是处理还是只作参考。内容按下一条截断。
- **截断**：用户的话、`advisor` 的回复和到点提醒保留全文。可截断的长内容超过上限（配置项，默认 6000，按 Unicode 的码点数）时，开头留 `上限 ÷ 4` 向下取整，末尾留剩下的，中间写明省略了多少字，这一句不算在上限里。batch 和 Router 的 `read` 用它。`list` 和 `read_status` 里每条一行，取开头的一句，是另一个函数。
- **输入的 `origin`**：送给 Router 的 batch 标 `coordinator_batch`。
- 文字都出自 `@vibench/prompts` 新加的 `src/coordinator/`。那里的函数只收自己声明的纯数据（不引用这个包的类型），Composer 负责把数据取出来、把时间格式化成字符串、把随机后缀传进去。用户的话不经任何改写。
- **语言**：发给 Agent 的固定文字用英文，和 `packages/prompts` 现有的一致。Router 的系统提示词里写明：对用户的回复，和 `title`、Status、Decision 这些给用户看的内容，跟用户用的语言。

**给 host 的入口**（`foundation/02-modules.md`）

- 命令：`create`、`say`、`retryRouter`。
- 读取：Coordinator 的列表和一个 Coordinator 的全貌（含 Router 的状态、原因、从什么时候）、Thread（按 `seq` 分页，每条带它归在哪个 batch）、一个 batch 和它的各次尝试、最近 n 个 batch（第 7 期的全貌用）、Status、Decisions。
- 变化的通知：`onChange`，给以后的推送用，不保证不丢。
- `recover()`：启动时对每个 `open` 的 Coordinator `kick` 一次。`tick(now)`：见上。`close()`：之后不再处理「看一眼」，也不再处理会话包交来的事件；Server 停下和测试里的「重启」先调它（第 9 期往里加附件的那一样）。

被否决的：

- 把建 batch 和送给 Router 分成两个事务：中间重启，Router 会永远停在「在处理」，而那个 batch 根本没送出去。
- 按「现在正在处理哪个 batch」认一个回合是谁的：上一次尝试晚到的回复会被记到这一次上。
- 重试只看「上一次看没看到回合结束」：之后会话可能已经崩了、不能再用了，往里送就永远没有回音。
- 处理会话事件时读输入现在的送达状态：事件晚交付时它已经变了，同一个事件早处理和晚处理会得出两个结论。
- 采信推断出来的归属：推断是「只有它一条，所以大概是它」；Router 的回复记到哪个 batch 上是不能错的，宁可停下让人定。
- 把等额度、等设备也记成 `stopped`：等设备时重送会让同一批话进去两遍；等额度是知道几点能好的，第 10 期到点自动接着送要靠它和「坏了」分开。
- Claude 被暂停单独算一种等待，解除之后要用户点一次继续才发（第四轮的做法）：要让每一条会发命令的路都认得「还没批准」，第五轮的两路 review 各查出几条绕过它的路。用户定了不管这么宽（D233）：暂停时停下，解除之后照常走，和设备离线一样。
- 等额度没到点时拒绝重试：用户升级了套餐、额度提前恢复时会被卡到点；重试了又撞，代价只是多一次「继续」的计数（D237）。
- 靠 entry 上一个唯一的来源标记去重：`failed`、`uncertain` 这些不写 entry 的处理没有地方记。
- 入口处的拒绝也记进 Thread：换掉的旧会话的调用会出现在时间线上，还可能被算到新的尝试名下。
- 对工具调用做请求级的去重（防 HTTP 响应丢了之后模型重发）：第一版走本机回环；重发在 Thread 上看得见。
- 测试里用一个假的会话包：它怎么回应是写测试的人定的，重启、重复交付、事务回滚这些正是它测不到的。只用按脚本回答的 Router 也一样：它直接报「回复了」，不经过会话包认回合的那一段。所以有两套测试环境。

### 数据变动

表定义在 `packages/coordinator/src/schema.ts`，迁移由 Server 在第 7 期生成。没有指向包外的外键。除 `crd_coordinators` 外，每张表的主键都以 Coordinator 的 ID 开头，后面的列写在表里。

| 表 | 主键里其余的列 | 别的列 |
|---|---|---|
| `crd_coordinators` | （`id`） | `host_tag`；`created_by`；`device_id`、`cwd`；`status`（`open`、`ended`）；`title`、`title_set_by`（空、`router`、`user`）；`router_mode`；`features`（JSON）；`defaults`（JSON：`router` 和各 role 的 Agent、Model、Effort，不带 role 的键是 `default`）；`goal`、`summary`、`next`、`status_updated_at`；`router_state`（`idle`、`processing`、`waiting`、`stopped`）、`router_reason`（JSON：`code`、`detail`；`entry`：进 `waiting`、`stopped` 时记的那条系统记录的 `seq`；等额度时有 `until`、`resetsAt`、`manual`、`manualReason`、`rearms`（连着撞了几次）；有原始的错误文字时有 `error`；等设备时有 `waitSeq`）、`router_state_since`；`created_at`、`updated_at`（最近一次记 entry 或改 component 的时间） |
| `crd_router_sessions` | `n` | `session_id`（唯一）；`mode`；`started_at`、`ended_at`（只在换掉它时记。end 不记：reopen 之后要接着用它） |
| `crd_entries` | `seq` | `at`；`kind`；`from`、`to`；`expects`（空表示不送给 Router）；`links`（JSON）；`content`（JSON，全文）；`in_batch`（它被送给 Router 的那个 batch，没送是空）；`by_batch`、`by_attempt`（`router.call`、`router.turn_end` 是哪次尝试产生的，不属于任何尝试是空）；`input_session`、`input_item`（这条 entry 变成了哪条会话的哪条输入：会话 ID 和会话包的 item ID，整数。第 10 期换会话时会改指）；`session_id`、`turn`（是哪条会话的第几个回合产生的，写了不改；用户的话、系统记录没有。和上一组分开：第 11 期把它当成 entry 不变的一半对外给）；`rejected`（工具调用被拒绝了）；`source`（它由会话包的哪个事件引起，只作追查用） |
| `crd_batches` | `n` | `created_at`；`state`（`processing`、`done`）；`through_entry`（建批那一刻整个 Thread 最大的 `seq`，含没选进这个 batch 的调用；第 6 期加的，Router 回读一条已经进了 batch 的 entry 时靠它还原当时 Worker 手上的 Task）；`text`（batch 的原文，不含重试时附的） |
| `crd_batch_attempts` | `batch`、`n` | `router_session`；`input_item`（会话包的 item ID，整数；属于 `router_session` 那条会话）；`text`（这一次送出去的全文）；`via`（`deliver`：在原来的会话里送；`replace`：换了一条）；`started_at`、`ended_at`（空表示还开着）；`outcome`（空、`replied`、`failed`、`uncertain`）；`saw_turn_end`；`reason`；`error` |
| `crd_decisions` | `n` | `chose`、`why`、`by`；`links`；`created_entry`（建它的那次调用的 entry 的 `seq`）；`created_at` |

第 6 期加 Worker、Task、Flag 的表，第 9、10 期加 Question、附件、提醒等，都是新表，不改这些列的意思。后面各期也往这几张表上加列，清单在各期自己的「数据变动」里（第 11 期的 `changes.ts` 逐表声明时以那几处为准），这里不重复列。

第 11 期的推送和读接口靠下面几条不变的性质，这一期就守住：

- 提交了的 `seq` 没有空号（见上）。
- **归属只填一次。** `in_batch` 只在 `pump` 建 batch 时从空填成那个 batch；`by_batch`、`by_attempt` 在记这条 entry 时填。之后都不改：重试是同一个 batch 的又一次尝试，不把 entry 挪到别的 batch。（第 9 期 `in-project` 的内置工具调用是事后补记的，它的归属什么时候填见那一期。）
- **batch 到了 `done` 不再变**，它的各次尝试也不再变。
- entry 的 `content` 写入后不改（`foundation/08-thread.md`）。

**写表只经一层。** 对 `crd_` 表的每一处写都是 `src/store.ts` 里的函数（每张表一组），别处不直接 `insert`、`update`、`delete` 这些表。第 11 期在这一层声明哪张表的变化对应界面的哪一部分；写散了那时要回头搬一遍。第 6、9、10 期照同一条规矩。

`apps/server/src/ids.ts` 的 `IdPrefix` 加 `crd`（第 7 期）。

### 逻辑变动

**新包 `packages/coordinator`**（Node；搭法照 `packages/sessions`；带 `AGENTS.md`，写明四块的依赖方向、K17、K18 两条缝、事务里不能 `await`、处理会话事件要先认领、它不引用 `apps/server`）

| 文件 | 内容 |
|---|---|
| `src/host.ts` | host interface：数据库连接、`now()`、`random()`、`newId()`、会话包的实例、`routerDir(deviceId, coordinatorId)`（可能给不出：这次尝试直接按没启动起来记 `failed`，照常记那条系统记录；那时还没有会话，不会有 `start_failed` 来报）、`claudeRuntime(createdBy)`、截断的上限和 batch 的条数上限（包里有默认值 6000、200，host 可以不给）、日志 |
| `src/schema.ts` | 上面的表 |
| `src/store.ts` | 对 `crd_` 表的写，每张表一组函数。别处不直接写这些表 |
| `src/components/status.ts`、`decisions.ts` | 数据和规则；列出（每条一行）和读全部字段 |
| `src/composer/launch.ts`、`batch.ts`、`truncate.ts` | 见 Composer |
| `src/control/thread.ts`、`delivery.ts`、`kick.ts` | `appendEntry`；`pump` 和 batch、尝试、回报之后的处理、重试；「待会儿看一眼」和 `tick` |
| `src/control/router.ts`、`router-harness.ts` | K18 的接口；用会话包的实现（含 Router 的会话的那张事件表） |
| `src/tools/table.ts`、`router-tools.ts` | 工具表和 `callTool`；这一期的五个工具 |
| `src/commands.ts`、`src/reads.ts` | 给 host 的入口 |
| `src/index.ts` | `createCoordinators(host)`：把上面的接起来，向会话包注册事件的处理函数；`recover()`、`tick()`、`close()` |
| `test/support/scripted-router.ts` | 按脚本回答的 Router |
| `test/support/world.ts` | 两套测试环境：内存库（「重启」时换成同一个文件库重新打开）、真的会话包、会话包 `./testing` 里的假 SessionRunner；给会话包的 host 里「这台设备的 Claude 是不是被暂停了」是测试能改的（会话包每次发命令之前问它，不用另外通知）；要造「正在跑的会话被暂停停掉」用会话包 `./testing` 的帮手，它同时把这台设备上 claude 的会话报成 `halted`。「重启」用会话包的「从同一个库重新造一个」的帮手（它先 `close()` 旧的），Coordinator 包这边先调旧实例的 `close()`；假设备那一边的事件记录留着，重启后能补发。能把会话包的事件积压着不交付、事后再放。「接缝」那一套另有「扮 Router」的帮手：取出它收到的输入、调工具、发一个回合的原生消息（用会话包造回合的帮手，带着这条输入的 ID） |
| `test/boundaries.test.ts` | 没有 `apps/` 的引用；`src/control/`、`src/tools/` 里除了 `router-harness.ts` 没有引用会话包 |
| `test/messages/` | 发给 Agent 的每一处文字的逐字快照：用固定的数据经 Composer 拼出来的整段，含工具的说明 |

**`packages/prompts`**

- `src/coordinator/`：`batch.ts`（batch、重试时附的那一段）、`tools.ts`（每个工具的说明）、`status.ts`（Status 读出来的样子）、`router.ts`（Router 的系统提示词，这一期是最短的一版）。从 `src/index.ts` 转出，是入口的第五组。
- `AGENTS.md`：写明第五组、它的文字放 `src/coordinator/`、不进 `CATALOG`、逐字快照在 Coordinator 包里、这一组的函数只收自己声明的数据。
- `test/coordinator.test.ts`：只断言结构（有哪些段、条件分支、截断），不断言散文的原文，原文只由 Coordinator 包的快照守着，改措辞时只动一处。`test/verbatim.property.test.ts` 加上新的入口：用户的话经 batch 原样出来，含首尾空白、长得像模板变量的文字；重试时附了一段之后原文还是原样。

**`kb/docs/agent-messages.md`**：加一节，列出 Coordinator 发给 Agent 的每一处文字和它的出处。

**根目录**（单独提交）：根 `AGENTS.md` 的模块表加一行。

### 实施步骤

每步先写测试。先把最短的一圈在「接缝」那一套上做到重启不坏，再往上加。

- [x] 包的骨架、表和 `store.ts`、host interface、两套测试环境（含「重启」）、边界测试
- [x] 最短的一圈，「接缝」：`create` → `say` → `pump`（一个事务）→ 会话开出来、输入送到 → 原生的回合结束 → `replied` → `router.turn_end`。验收标准 4 的每一步重启这时就写
- [x] `kick` 的约定：事务回滚后不发被回滚的；登记多次只看一眼；出错不崩；`tick` 补漏
- [x] 处理会话事件：先认领；Router 的会话的那张表，每一行一条用例；旧会话；重复交付；同一个事件积压到会话变了之后再交付，结论不变
- [x] Router 的四种状态和「回报之后控制层做什么」的每一行
- [x] 工具表和 `callTool`：确认调用者、先取 `seq`、savepoint、记 entry、读取类只记 ID；JSON Schema 的形状测试。Status 和 Decision 两个 component、五个工具
- [x] 重试的三行，每行在设备够得着和够不着时各一条；「已经做了的调用」；从原文拼
- [x] `uncertain` 之后的三种走向；推断的归属不采信；`stray`
- [x] 等设备、等额度（计划、要人来管、没到点重试、连着撞到第 4 次）、Claude 被暂停（暂停着说话、空闲时被停、回合中被停、等待换了原因）三组；会话没能回来（`recovery_failed`）；使用者要它停的结束事件（停之前和停之后的输入）
- [x] 按脚本回答的 Router；「脚本」那一套的几条
- [x] Composer：Router 的启动参数、batch、截断；`@vibench/prompts` 的文字、它们的测试和逐字快照
- [x] 读取；`onChange`；`recover()`
- [x] 文档：包的 `AGENTS.md`、`packages/prompts/AGENTS.md`、`kb/docs/agent-messages.md`、`kb/docs/glossary.md`

### 测试与验证

| 验收标准 | 测试 |
|---|---|
| 1、4 到 15 | 「接缝」。每条一个场景；故障用假 SessionRunner 的「扣住结果」「指定错误码」「离线和连上来」「补发旧事件」「进程出错退出」「Dispatcher 崩掉」、host 上的暂停开关，和测试环境的「重启」「重复交付」「积压事件」造 |
| 2、3、16、17、18 | 「脚本」 |
| 19 | `test/boundaries.test.ts`，加一条不给会话包实例的场景 |

同一个故事（说话、调两个工具、回复）在两套环境上各走一遍，比 Thread 的内容和 Status、Decision：必须一样。这是 K18 两个实现能互换的证据。

规则类的另加 property test（固定种子）：

- 任意顺序到达的 entry、任意位置的 Router 回复：每条该送的 entry 恰好归进一个 batch；只剩参考用的没送时不建 batch；各个 batch 里按 `seq` 的先后。
- 任意一串「回报」（`replied`、`failed`、`uncertain`、`waiting`、`resumed`、`stray`）和重试：同一时刻还开着的尝试最多一个；Router 的状态和「回报之后控制层做什么」那张表逐行相符；不会停在 `processing` 而没有还开着的尝试。
- 任意文字过截断：不超过上限的原样；超过的，开头和末尾和原文一致，写着的省略字数和实际一致。含表情符号、首尾空白、长得像模板变量的文字。

这一期没有起真实的 claude，不按 `kb/docs/verification-steps.md` 走查。收尾在根目录跑 `pnpm test --changed` 和 `pnpm typecheck`。

包的测试自己建表：从 `schema.ts` 生成建表语句，不手写一份（做法和第 3 期的会话包相同，K23）。

### 风险与待定

- **这一期的工具很少**，是有意的：它要证明的是主循环和接缝。Status 和 Decision 是真的 component，不是测试用的桩，第 6 期直接在上面加。
- **不采信推断的代价**：claude 那两种没有清单的 `result`（送达失败的、进程崩掉后补出的）到了，Router 会停在「不确定送到没有」，要人点重试、换一条会话。它们没有实测过长什么样、多常见；第 13 期走查时看，太常见再回来定。
- **`uncertain` 期间用户能不能看出该不该重试**：会话包后来从原生消息里认出输入被收下了，Router 的状态这一期不跟着变回「在处理」，要等回合结束。界面上先写「不确定送到没有，可以等一等或者重试」；第 10 期加自动处理时再看要不要细分。
- **重试换会话时附的 Status 这一期很薄**（没有 Task、Worker），完整的简报在第 10 期。
- **等额度到点之后要用户点重试**，这一期如此。自动接着送在第 10 期。
