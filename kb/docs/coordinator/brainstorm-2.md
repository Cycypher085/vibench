---
created: 2026-11-25
updated: 2026-11-25
tags:
  - coordinator
  - brainstorm
---

# brainstorm-2：多 Agent 的理念、Leader、Thread 协议

状态：**定稿，brainstorm-2 结束**（2026-11-25）。用户在 `brief-2.md` 提了三件事，并说明这次以它们为主。用户对第 4 节的 D12 到 D22 做了判断：D17、D20 没有采纳我的建议，其余按建议记。之后定了第一期的范围（D23 到 D25）和接下来的顺序（D26）：先做底层的架构和数据，界面设计往后放。第一期的 PRD 在 `kb/plans/2026-11-25-coordinator.md`。标「推测」的没有实测依据。

A1、A2、A3 都还没有产出。本文用到的现有代码的事实是我自己查的，写了位置。Raft 的做法只按用户的描述写，我没有看它的产品。

## 0. 三件事各是什么

| 用户说的 | 一句话 | 改动最大的地方 |
|---|---|---|
| 多 Agent | Worker 就是 Raft 意义上的 agent，Router 协调它们。我们按角色、跟着任务开，不做常驻的人物 | 名字成为标识；设计理念里加一条 |
| 固定种类的 Worker 和 Leader | Worker 有种类（设计、规划、执行、Review），带做这类事的方法。新增 Leader：读上下文、做判断、拆任务、维护组件。Router 只剩控制回路 | Router 的「记录」工具移给 Leader；「问 Subagent」变成「问 Leader」；多一组 Leader 的工具 |
| Thread | Thread 只指 Router 的记录，由 Server 自己记，不依赖执行 Router 的 harness。进入 Thread 的每条数据有固定格式，标明来源和要不要回应 | 术语表里 Thread 和代的定义；Trigger 和送达规则并入 Thread 协议 |

三件事合起来是一个结构：**用户的话和每个 Worker 的回合结束都先到 Router，由它定去向、动手调度；Leader 做要项目上下文的判断；Worker 做事；这一切记成 Thread。**

## 1. 多 Agent：按角色，不按人物

### 1.1 用户的判断

- Worker 会话本质上就是一个 agent：有 Purpose，有名字，名字在一个 Coordinator 里唯一，既说明它做的事，也是它的角色。Router 协调它们的工作和通信。所以我们做的就是 Raft 做的事，只是看的角度不同。
- 不同的地方：Raft 的 agent 常驻、有人设（产品经理、开发），靠角色提示词。我们的 Worker 跟着任务开，只需要知道要做什么。模型的通用能力够强，不用提示词教它某个角色该怎么做。

### 1.2 对照

| | Raft（按用户的描述） | Coordinator |
|---|---|---|
| agent 是什么 | 一个常驻的角色，有名字和人设 | 一个 Worker：为一件事开的会话，有名字、种类和 Purpose |
| 怎么叫它 | 在同一个聊天里 @ | 在 Thread 里 `@名字`；也可以打开它的会话直接说 |
| 它怎么知道做什么 | 角色提示词 | Task（做什么、边界、交什么）。种类只带做这类事的方法 |
| 上下文 | 跟着角色累积 | 跟着任务，做完归档。长期的东西在项目文档和组件里 |
| 同一种角色并行 | 一个角色一个 | 同一种类可以同时开几个 |
| agent 之间 | 互相 @ | 不直接发。都经 Router（D13、D17） |
| 谁来安排 | 人在聊天里 @ | Leader 给拆法，Router 执行；人随时可以直接 @ 任何一个 |

按角色不按人物，换来三样：每件事一个干净的上下文；同一种类可以并行；每件事可以按难度选模型。失去一样：角色跨任务的记忆。补它的是项目文档（Worker 会读）和组件。

### 1.3 写进设计理念的文字

brainstorm-1 只有架构目标（G1 到 G7），没有「设计理念」这一节。加上，先放这几条：

1. **多 Agent，按角色不按人物。** 一个 Worker 就是一个 agent。它跟着任务开，有名字、种类和 Purpose，做完归档。我们告诉它要做什么，不给它人设。
2. **Router 是全局的序点、协调点和记忆。** 用户的话、每个 Worker 的回合结束都先到它，由它定去向。它不执行，也不带项目上下文。
3. **大脑从控制回路里拿出来。** 要项目上下文的判断交给 Leader。Leader 可以停、可以换，因为它不在自己的上下文里存状态：现状 (status)、任务 (tasklist)、决定 (decision logs)、Blocker 随时写进组件。
4. **记录在我们自己手里。** Router 的全部输入、动作和返回由 Server 记成 Thread，不依赖任何 harness 的会话文件。
5. **有结构的数据才画得出好界面。** 状态用工具写进固定结构，不写进文件。瓶颈不在智能，在人怎么看清、怎么介入。
6. **状态在 Server，上下文是缓存。**（原 G2）

### 1.4 带来的改动

- **名字是标识。** 协议、界面、提示词里都用名字指一个 Worker，不另外露出 ID。在一个 Coordinator 里永久唯一，归档之后也不重用，否则 Thread 的历史读不通。形如 `<种类>-<主题>`（`plan-auth`、`exec-auth-api`）。唯一性由 Server 保证，沿用现有会话 name 的规则（撞名顺延，最长 24 个字符，`kb/docs/glossary.md`「会话」）。
- **词还叫 Worker。** Vibench 里 Agent 已经指 Claude Code、Codex（Agent、Model、Effort），不把 Worker 改叫 Agent。
- **`@名字`。** 用户在 Router 的输入框里 @ 一个 Worker，Server 直接送达，Router 收到一条参考。这是 brainstorm-1 第 5 节已有的快路，现在有了明确的写法。
- **Worker 可以接着用。** 同一件事的后续（Review 提的问题）发给原来的 Worker，它有上下文。Purpose 不变，Task 换，brainstorm-1 已是这样。

## 2. Router、Leader 和 Worker 的种类

### 2.1 Router 是什么：回到 DeepSeek 的文章

用户的话：Worker 一个回合结束的信息一定先到 Router，这才是 Router 的定义。不能为了省开销就假设它该去 Leader，它很可能是给用户的。

文章里的依据：

| 出处 | 说的是 |
|---|---|
| 2.1 | Router 层承接所有入口的人类交互。「所有跨任务的信息与决策都在 Router 层中汇总，由它充当全局的序点（Sequence Point）、协调点和记忆。」它不执行具体任务，只负责人类交互与任务分派 |
| 2.1 | 和 Agent Team 的区别：Team Lead「需要深入理解任务细节、规划子任务并高频协调各个成员，自身承担了很重的推理负载」；Router 只处理任务之间的高层关联与分派 |
| 2.2 | Worker 不直接与人交互，「向 Router 层汇报状态、由 Router 层统一向用户回复」，避免多个会话各自回复 |
| 3.2 | 直通只在输入侧：「已确定归属关系的后续事件由程序直接发往对应的 Worker 会话」。同一节写明：「而在输出侧，Worker 仍将关键结论汇报给 Router 层，由 Router 层统一向用户回复并同步全局记忆。」 |
| 2.1、7.2 | Router 每步是长输入、短输出；回合中到的事件攒到下一轮一起处理。实验里单次请求 2.5 到 3.9 秒，合批后每个决定分摊的推理时间从 6.4 秒降到 1.6 秒 |
| 7.1 | 去掉直通，任务完成时间基本不变，Router 的决定多约 30%，读缓存的 token 多约 37% |

对到我们：

| 文章 | 我们 |
|---|---|
| Router 层 | Router |
| Worker 层 | 各种类的 Worker。**Leader 也在这一层** |
| Team Lead 的重推理 | 单拿出来给 Leader，Router 因此保持轻 |
| Trigger | Thread 上送给 Router 的条目 |
| 直通（输入侧，归属已定） | 用户 @ 一个 Worker 直接送达；提问的回答直接回到提问者 |
| 输出侧汇报给 Router | 每个 Worker（含 Leader）的回合结束先到 Router |
| 批处理、Inline 与 Spill、链式召回 | 合批送达；条目只带开头和 ID；`thread_read`、`worker_read` |
| Watchdog | 复盘和 Server 的停滞信号 |

上一稿的 D17 我建议「汇报直达 Leader」，错在四处，记在这里：

1. **把直通用到了输出侧。** 文章的直通只管归属已定的输入事件。一次回合结束没有预先定好的去向：给用户、给 Leader、给另一个 Worker、还是不用管，定这个去向就是路由。
2. **把「没有项目上下文」当成了「没有可判断的」。** 路由要的是协调上的上下文：谁在做什么、用户要什么、之前说过什么。这些只有 Router 全有。
3. **把 Leader 做成了第二个中心。** 序点和记忆被劈成两半，Router 只剩一行摘要，「统一向用户回复」做不到。按文章的分法，Leader 是 Worker 层里做重推理的那一个，被 Router 找去做判断，不是另一层路由。
4. **要省的开销没有依据。** 我估一次 Router 回合 10 到 30 秒，没有实测。文章的数字是几秒，而且合批之后更低。

改回来之后多得一样：Leader 只收到要它判断的事，context 涨得慢，Router 替它挡掉了不用它管的。

### 2.2 种类是什么

一个种类是一份登记，不是一个人设：

| 字段 | 说明 |
|---|---|
| 名字 | `leader`、`design`、`plan`、`execute`、`review`、`verify`，另有不带方法的普通 Worker（D14） |
| 方法 | 做这类事的做法和要交的东西。文字放 `packages/prompts` |
| 默认的 Agent、Model、Effort | 按种类设。「执行用哪个模型」这类约定原来打算放 Memo，现在是种类上的配置 |
| 写不写代码 | 接主分支的持有规则（D9），沿用会话快照里的 `writesCode` |
| 工具 | 用哪组 MCP 工具；内置工具有没有限制 |
| 要交什么 | plan 交 plan 文件；review 交结论和发现；execute 交改动和验证情况 |
| 生命周期 | Leader 只有一个、常驻、可以换；其余做完归档 |

Vibench 已经有对应的东西：内置的会话模板 `planning`、`design`、`rework`、`verification`、`review`（`apps/server/src/domain/session-templates.ts:24`），执行会话，用户自建的模板（`session_templates` 表）。种类的方法可以从这些提示词改过来，把 Issue 专属的部分（材料树、`vibench report`、Reporter）换成 `task_get` 和 `report`。

谁读这份清单：**方法给 Leader**，因为提议开哪种 Worker 的是它；Router 只拿到名字和一句说明，用来执行。

### 2.3 Leader：把大脑从控制回路里拿出来

以前 herdr 的协调会话一个人做的事，现在这样分：

| 以前协调会话做的 | 现在谁做 |
|---|---|
| 读项目文档和代码，弄清上下文 | Leader |
| 判断该做什么、怎么拆、分几步、开哪些 Worker | Leader |
| 写任务说明 | Leader，写进 Task List 的一行 |
| 结果出来之后，要项目上下文才能定的下一步 | Leader，由 Router 转给它 |
| 记现状、任务、决定、Blocker（以前是 tmp 目录下的 markdown） | Leader 调工具写进组件 |
| 看每个子会话的回合结束，定它该给谁 | Router |
| 开 tab、发消息、等、关 tab | Router 调工具，Server 执行。等待由 Server 的事件代替 |
| 和用户说话、汇报进展 | Router。探讨方案时用户直接和 Leader 或 design Worker 说 |

这正好对上 pt3 里的两条线：Execution thread（下达工作指令的）是 Leader，User / Control thread（探讨、汇报、问进展的）是 Router。R12「下达指令和询问进展互相干扰」在 brainstorm-1 里只靠面板解决，现在结构上就分开了。

**为什么 Leader 不和 Router 合在一起。** 用户的理由是抽象：多一次往返，但 Leader 可以关停和更换。对着文章看，还有这几样：

1. **Router 要保持轻。** 它是全局的序点，每步长输入、短输出，才不会成为瓶颈。读代码、想拆法是 Team Lead 那种重推理，放进 Router 它就不轻了。
2. **只有 Router 同时看到所有的事。** 用户刚说的话、Leader 的提议、每个 Worker 的回合结束都按顺序到它那里。Leader 想了五分钟，期间用户说了「先停」，提议到 Router 手里时它知道该搁置。护栏、同时开几个这些策略也只在这一处。
3. **Leader 读代码的几分钟里，Router 一直能回应用户。**
4. **Leader 变不回原来的协调会话。** 它没有调度工具，交完提议回合就结束，不会守着 Worker 等。

**Leader 不在自己的上下文里存状态。** 用户确认的设计核心：给 Leader 的那些组件和 MCP 工具，都是为了让它随时把状态同步出来，不留在自己的上下文里。以前也是这样做的：herdr 的协调会话挂了，重开一个，让它读工作目录里的文件接上进展。

Router 居中，所以可以看着 Leader，在它 context 快满时让它交接：

1. Server 算出 Leader 的 context 过了阈值，送给 Router 一条「要处理」的条目。
2. Router 在合适的时候给 Leader 发交接的要求（文字固定，放 `packages/prompts`）。
3. Leader 把还没写下的写进组件（现状、Task List、决定、Blocker），回合结束。
4. Router 换一条新的 Leader 会话。它的第一条输入是 Server 从组件和 Thread 拼的简报。

旧的那条坏了、没法交接时直接走第 4 步。平时写得越勤，这时丢得越少。

Leader 的工具（第三组，MCP 上第三个服务器名）：

| 类 | 工具 | 说明 |
|---|---|---|
| 看 | `overview`、`worker_read`、`thread_read` | 和 Router 看到的一样 |
| 记 | 现状、Task List、决定、Blocker、已知问题 | brainstorm-1 第 6.2 节「记录」那一类，从 Router 移过来 |
| 提议 | `propose` | 一份动作清单：开谁、给谁发什么、归档谁，每项指向一个 Task（D16） |
| 问 | `ask` | 和 Worker 的同一个。自动驾驶时另有 `question_answer`（D19） |
| 项目 | 只读 | 见 D15 |

工具不叫 dispatch：Dispatcher 已经是模块名。

### 2.4 消息怎么走

```
用户 ──────────────> Router                 用户的话先到 Router
用户 ──@名字───────> 任何 Worker、Leader     输入侧的直通，Router 收到参考
Worker、Leader ──回合结束──> Router          输出一律先到 Router，由它定去向
Router ──转发、spawn、send、archive──> Worker、Leader
Router ──回合结束的返回──> 用户
```

- Worker 之间、Worker 和 Leader 之间不直接发消息，都经 Router（D13、D17）。
- Leader 的提议随它的回合结束到 Router。
- 转发一律按 ID：Router 把用户的话转给 Leader、把 Task 交给 Worker、把一个 Worker 的结果交给另一个，都是引用原文，不重打一遍。
- Worker 的 `ask` 照 brainstorm-1：卡片画在 Router 的 Thread 上，用户的回答直接回到提问者（输入侧，归属已定）。没开自动驾驶时 Router 收到一条参考；开了就叫醒 Router，由它转给 Leader 代答（D19）。

### 2.5 Router 对一次回合结束做什么

这是 Router 最主要的判断，也是 R8「每一次回合结束都看一遍要不要人处理」落的地方。

| 去向 | 什么时候 | Router 做什么 |
|---|---|---|
| 给用户 | 这是给用户的结果、问题，或者要用户确认的事 | 在自己回合结束的返回里告诉用户；要用户决定的出 `ask_user` 卡片；需要时 `focus` |
| 给 Leader | 要项目上下文才能定下一步；做完的算不算做完；结果动了原来的拆法 | 按 ID 转给 Leader |
| 给另一个 Worker | Leader 的提议里已经写明下一环节 | 按提议执行 |
| 回给它自己 | 它在等一句话，而答案在提议或决定里已经有了 | 按 ID 引用那条答案发回去 |
| 只记下 | 没有要做的 | 做完的归档 |

一次回合结束可以同时有几个去向，比如告诉用户「plan 写好了」，同时转给 Leader 定怎么执行。

Router 靠这些判断：这条消息本身；Worker 的种类、Purpose、Task；Task List 里的依赖和 Leader 提议里写的「做完之后」；自动驾驶的开关；用户在 Thread 上说过的话。

Router 自己还做的：用户的一句话该怎么走（自己从组件里答、直接做、转给 Leader、转给某个 Worker）；执行 Leader 的提议，和用户最近的话冲突时搁置并告诉 Leader；看着 Leader；定提醒。

Router 的工具十个左右：`overview`、`thread_read`、`worker_read`、`worker_spawn`（按 Task 的 ID）、`worker_send`、`worker_interrupt`、`worker_archive`、`worker_revive`、`worker_rotate`、`ask_user`、`focus`、`remind`。

由此带出两条建议，格式到 brainstorm-3 定：

- **提议可以带条件**（「T3 做完后开 review 做 T4」）。条件满足时 Router 直接往下做，不用每一环都回去问 Leader。拆法还是 Leader 定的，Router 只是照着走。
- **送给 Leader 的每条输入，开头带一段「上次之后变了什么」**，由 Server 从组件和 Thread 算出。Leader 只收到 Router 转给它的事，别的变化靠这一段和组件补上，不靠记忆。

### 2.6 用用户故事再走一遍

1. 用户建 Coordinator。Server 同时开 Router 和 Leader（D18），Leader 开始读项目。
2. 用户说「我想规划 X」。Router 回一句「交给 Leader 看怎么做」，把原话按 ID 转给 Leader。
3. Leader 判断要先和用户探讨：写一行 Task（探讨并规划 X，种类 plan），`propose`，回合结束。Router 收到，`worker_spawn(task)`，`focus` 打开 `plan-x`。
4. 用户和 `plan-x` 直接讨论，Router 收到参考。它 `ask`，卡片给用户。
5. `plan-x` 写完 plan：`share_file`、`report`，回合结束到 Router。Router 定两个去向：告诉用户 plan 写好了；怎么执行要 Leader 定，按 ID 转给 Leader。
6. Leader 读 plan，把 Task List 拆成 A、B 两项并写好说明，`ask`「按两块并行执行吗」。
7. 用户点「执行」，回答回到 Leader。Leader `propose`：归档 `plan-x`；开 `exec-x-a`、`exec-x-b`；两项都做完后开 `review-x`。回合结束到 Router，Router 执行前两步，回用户一句。
8. A、B 先后回合结束，到 Router。提议里写了「都做完后开 review」，Router 直接开 `review-x`。
9. `review-x` 提了三个问题，回合结束到 Router。怎么处理提议里没写，Router 转给 Leader。Leader `propose`：把问题发回 `exec-x-a`（原来的 Worker）。
10. 全部做完。Leader 把现状改成「等你确认」，`ask`「现在发布吗」。发布在护栏里，自动驾驶时也要问。
11. 这期间用户随时问 Router「到哪了」，Router 读组件回答，不打断 Leader。

### 2.7 风险

| 风险 | 说明 | 怎么办 |
|---|---|---|
| Leader 把老问题搬了家 | 原来的协调会话 context 装不下、跨天就冷。Leader 读过项目，是 context 涨得最快的会话 | 不在上下文里存状态（第 2.3 节）；Router 只把要它判断的事转给它；交接和换一条是常规操作，不是事故处理。**第一期的检查里加一条：任意时刻换掉 Leader，新的那个从简报接得上** |
| 从说话到动手变慢 | Router 一回合，Leader 一回合（热的时候推测 30 秒到几分钟），Router 再一回合 | Router 的回合按文章是几秒；Leader 预先开好；提议带条件；用户可以直接 @ Leader 或 Worker |
| 两个模型都在决定 | brainstorm-1 的 D1 就为「两个大脑」排除过一个选项 | 定死分工（D16）：做什么、怎么拆听 Leader 的；消息给谁、现在做不做、要不要先问用户听 Router 的；Router 不改内容 |
| Leader 自己动手 | 它有上下文，R10 说的正是这种会话 | 拿掉写文件的工具（D15） |

（想法，推测）Leader 只提议、状态在外面，所以可以临时开**第二个 Leader 只提意见**：换一个模型，只读组件和 Thread，评一遍当前的拆法。D4 的复盘可以就是这个，不用另做一种会话。

## 3. Thread 和 Thread 协议

### 3.1 新的定义

| 词 | brainstorm-1 | 现在 |
|---|---|---|
| Thread | 用户看到的一条连续的对话，Router 一条，每个 Worker 一条 | **Router 的全部输入、动作和返回，由 Server 自己记**，独立于执行 Router 的 harness 的会话记录。一个 Coordinator 一条。用户说的「Coordinator 的会话」「Router 的会话」都指它 |
| 代 | 一条 Thread 背后的第几条会话 | 先后执行这条 Thread 的 Router 会话（执行体）。Worker 也可以先后有几条会话（Leader 换一条），但不叫 Thread |
| Worker 的对话 | 它的 Thread | 它的会话记录（transcript），从会话数据里取 |

Thread 里有：用户的消息，每个 Worker 回合结束给 Router 的消息，Server 告诉 Router 的事件，Router 调的每个工具和返回，Router 每个回合结束时的返回。丢掉的是执行体自己的思考过程；它只有 MCP 工具，所以没有别的动作会漏。

这样定之后，执行 Router 的 harness 会话只是缓存：换一条、换一种 harness、换成手写的 loop，都是「把 Thread 渲染成输入，接上 MCP」。

### 3.2 Worker 的对话记录从哪来

不用去读 harness 的会话文件，**Server 里已经有了**：

- Dispatcher 上报的事件原样存在 `session_events`（`apps/server/src/db/schema.ts:636`）。
- Server 把它们推成可以直接渲染的 `session_items`：`user_message`、`assistant_text`、`tool_call`、`request`、`turn_end` 等（`kb/docs/glossary.md`「会话」）。Claude 和 Codex 的差别已经在 `src/agents/` 抹平。
- 按回合取整段对话的函数已有：`agentTranscript`（`apps/server/src/domain/agent-api.ts:130`），现在给 Agent 命令行用。

所以「去掉工具调用、压成纯文本」就是只取 `user_message` 和 `assistant_text` 的一个纯函数。总结附在 Worker 那一行上。要改的只有一处：现在会话属于一个 Issue（A3 的第 1 个问题）。

### 3.3 条目

公共字段：`seq`（Thread 内递增）、时间、`from`（`user`、`router`、`server`，或 Worker 的名字）、要不要回应、引用哪一条、送达情况（还没送、第几批送的、哪一代执行体收的）。

| 条目 | 谁产生 | 内容 |
|---|---|---|
| `user.message` | 用户 | 原话 |
| `user.answer` | 用户 | 哪个提问，答了什么 |
| `worker.turn_end` | Server，在 Worker（含 Leader）的回合结束时 | 谁；最后一条回复的开头和 ID；这一回合交的汇报、提议、提问；是不是在等回答；context 占用 |
| `worker.note` | Worker 回合进行中调工具 | 中途的进度、交的文件 |
| `server.event` | Server | 启动、失败、恢复、停滞、context 过阈值、提醒到点、自动驾驶开关 |
| `router.call` | Router | 调了哪个工具、参数、返回 |
| `router.turn_end` | Server，在 Router 的回合结束时 | Router 这一回合的返回，也就是它对用户说的话（D20）；回应的是哪一批条目 |
| `marker` | Server | 换了执行体 |

用户要的「哪些要明确回应、哪些只作参考」，把 brainstorm-1 的「叫醒 / 顺带」细分成三档：

| 档 | 意思 | 叫不叫醒 Router | 例子 |
|---|---|---|---|
| 要回应 | 必须给用户一个交代 | 叫醒，立刻送 | 用户的消息 |
| 要处理 | 要定去向或决定做不做什么，不一定有话对用户说 | 叫醒，可以合批 | Worker 的回合结束（含 Leader 的，带着提议）、Worker 启动失败、Leader 的 context 过阈值、提醒到点、停滞信号 |
| 参考 | 只是让它知道 | 不单独叫醒，下次一起送 | Worker 中途的进度、用户直接和某个 Worker 说了话、用户在面板上改了组件、进程恢复 |

brainstorm-1 的 Trigger 就是一条送给 Router 的条目；Router 的 Inbox 就是 Thread 里还没送的条目，不另存。

### 3.4 回合结束是所有会话统一的出口

用户的决定（D20）：Router 对用户说的话，就是它一个回合结束时的返回，和 Worker 的一样报到 Server。不需要专门的工具，每一次返回的位置和时间 Server 都清楚。架构草案的原话是「turn end 走 hook 进 mcp，作为一个 trigger」。

- Worker 的回合结束，成为 Thread 上的 `worker.turn_end`，送给 Router。
- Router 的回合结束，成为 Thread 上的 `router.turn_end`，显示给用户。
- 来路有两条，进 Server 的同一个入口：Dispatcher 驱动的会话，Dispatcher 现有的回合结束事件里就带着最后一条回复；别人启动的会话，用 harness 的 Stop hook 上报（brainstorm-1 第 7.3 节查过，输入里有 `last_assistant_message`）。两条路各带什么、能不能并成一条，请 A3 核实。

所以 Thread 的数据有三个来路，都经过 Server：送进去的条目，Router 调的 MCP，回合结束的上报。

由此有两点留到下一轮谈界面时定：

- Router 被 Worker 的事叫醒的那些回合，返回的是一句处理说明，不是对用户提问的回答。它照样记在 Thread 上，界面上怎么显示得轻一些。
- 显示和通知分开。Router 的每个返回都显示；推送和「轮到你」只跟着结构走：回应了用户的消息，或者有等用户回答的卡片。

### 3.5 送进执行体的格式（示意，具体格式 brainstorm-3 定）

一次送一批：

```
<batch id="k7f2" now="2026-11-25 16:40:12" seq="129-131">
<entry-k7f2 seq="129" at="16:33:05" from="leader" kind="worker.turn_end" expects="act">
提议 P7：T3 做完后开 review-auth 做 T4
回复开头：「按 plan 第 2 节，review 要等接口做完……」（全文 #129）
</entry-k7f2>
<entry-k7f2 seq="130" at="16:36:40" from="exec-auth-api" kind="worker.turn_end" expects="act">
汇报：做完（T3）。接口和测试都过了
回复开头：「改动在 src/auth/……」（全文 #130）
</entry-k7f2>
<entry-k7f2 seq="131" at="16:40:10" from="user" kind="user.message" expects="reply">
B 先停一下
</entry-k7f2>
</batch>
```

1. **来源冒充不了。** 每一批一个随机的标记，写在每条的标签上。Worker 的文字里出现一段长得像条目的内容，标记对不上，冒充不了用户或 Server。Worker 的输出对 Router 来说是不可信的文字，这一条现在就要定进协议。
2. **用户的话原样放在条目里**，不改写、不裁剪。外面这层是 Server 拼的，文字和规则放 `packages/prompts`，落地时更新 `kb/docs/agent-messages.md`。
3. 只有一条用户消息时也带这一层，Router 不用猜格式。
4. 工具的返回统一结构：成不成、时间、数据、还没送的条目有几条。
5. 长内容只给开头和 ID（brainstorm-1 原则 5）。

### 3.6 回放和换代

给新执行体或给人回溯时，每条一行：

```
#129 16:33 leader 回合结束       提议 P7：T3 做完后开 review-auth 做 T4
#130 16:36 exec-auth-api 回合结束 汇报 做完（T3）：接口和测试都过了
#131 16:40 user                  「B 先停一下」
#132 16:40 router 调用           worker_interrupt(exec-b) → 成功
#133 16:40 router 调用           worker_spawn(task=T4) → review-auth
#134 16:40 router 回合结束       「已停 exec-b。exec-auth-api 做完了，按 Leader 的安排开了 review-auth」
```

- 新执行体的第一条输入：组件的现状，加 Thread 最近若干条的原文，更早的压成上面这样的行，其余用 `thread_read` 取。brainstorm-1 第 6.6 节的「简报」就是这个渲染，是一个纯函数。
- **不靠 harness 自己的压缩。** harness 一压缩，它上下文里的和 Thread 就对不上了。占用到阈值之前主动换执行体；能关掉自动压缩就关（请 A3 核实）。
- 「换之前请上一代留一段话」对 Router 不再需要：它做过的都在 Thread 上。Leader 换之前的交接见第 2.3 节。

同一份条目有三处渲染：送进执行体的、回放的、界面上的。前两处是 `packages/prompts` 里的纯函数。

### 3.7 和时间线组件的关系

brainstorm-1 的「时间线」由 Server 从所有事件生成。现在 Coordinator 这一层发生的事，要么是送给 Router 的条目，要么是 Router 的工具调用和返回，都在 Thread 上。时间线不另存，是 Thread 的一个视图（过滤，换一种画法）。

## 4. 判断和决定

每条先写来由和选项，再写用户的决定（2026-11-25）。用户明确改了 D17 和 D20，其余没有另外表态，按建议记。

### D12 多 Agent 的理念怎么记

**决定：按第 1.3 节记。** 继续叫 Worker，不改叫 Agent；名字在 Coordinator 里永久唯一，形如 `<种类>-<主题>`。

### D13 Worker 之间能不能直接发消息

来由：Raft 里 agent 互相 @。brainstorm-1 里 Worker 只有对上的 `report` 和 `ask`。

| 选项 | 后果 |
|---|---|
| a. 不开放。Worker 只对上；别的由 Leader 提议、Router 发 | 下一步归谁始终清楚。多一两个回合 |
| b. 开放。Worker 有 `send(to=名字)`，Server 投递并记在 Thread | 少绕路。两个 Worker 可能来回对话没人管，Router 不再是序点 |

**决定：a。** 和 D17 是同一个道理，文章 2.2 节也是这样：同层 Worker 之间通常不直接通信，少数跨任务的协同由 Router 中转。

### D14 第一期有哪些种类

**决定：用户列的四种（design、plan、execute、review）加 leader，加验证（verify），再加一个不带方法的普通 Worker**（发布、调研、一次性的问答用它）。

验证单独算一种：Vibench 现有内置模板里有它，用户平时也单独派一个会话做验证，它要交的东西（结论、证据）和 review 不一样。

种类的定义在 Worker 创建时存快照（根 `AGENTS.md`「Agent 配置按会话快照」）。自建种类以后接现有的会话模板，第一期不做。方法的文字给 Leader，Router 只拿名字和一句说明。

### D15 Leader 能不能改项目里的文件

| 选项 | 后果 |
|---|---|
| a. 只读：Read、Grep、Glob、Bash，没有 Edit、Write。它写的东西都经 MCP 进组件 | 和 Reporter 现在的工具一样。短的规划写进 Task List；成篇的设计和 plan 由 design、plan Worker 写 |
| b. 完整的工具，靠提示词约束 | 最灵活。这就是原来的协调会话，R10 原样回来。DeepSeek 的实验说明只靠提示词拦不住 |

**决定：a。**

### D16 Leader 的提议怎么交，Router 怎么执行

来由：Router 没有项目上下文，任务说明只能 Leader 写。Router 转述一遍会走样，也白花输出。

**决定：**

1. **Task List 的一行就是能派出去的 Task**：标题、说明、建议的种类、依赖、状态，Leader 写。brainstorm-1 里的「Task」和「工作项」并成一个东西。
2. Leader 调 `propose` 交一份提议：若干个动作，每个指向 Task。提议随它的回合结束到 Router。
3. Router 按 ID 执行：`worker_spawn(task=T3)`。Worker 的第一条输入由 Server 从 Task 拼，Router 不重写。
4. 提议的每一项有状态（等执行、已执行、搁置、拒绝），Server 记，界面上看得到。提议久不执行算一条停滞信号。
5. 内容上的问题由 Leader 自己 `ask`，它有上下文，Router 不替它问。

分工：**做什么、怎么拆听 Leader 的；消息给谁、现在做不做、要不要先问用户听 Router 的；Router 不改内容。**

### D17 Worker 的汇报和回合结束先到谁

| 选项 | 后果 |
|---|---|
| a. 先到 Router，由它定去向 | Router 是唯一的序点。每次回合结束多一个 Router 回合 |
| b. Server 直接送给 Leader，Router 的 Thread 上只记一条参考 | 少一个 Router 回合。去向被写死成 Leader |

我上一稿建议 b。

**决定：a。所有 Worker 的汇报和回合结束都先到 Router。** 用户的理由：这才是 Router 的定义；不能为了省这点开销就假设消息该去 Leader，它很可能是给用户的。依据和我错在哪见第 2.1 节，Router 怎么定去向见第 2.5 节。

### D18 Subagent 和 `project_info` 的去留

来由：brainstorm-1 的 D3 定的是 Router 的项目判断都问一次性的 Subagent，每次冷启动（推测 1 到 3 分钟）。Leader 就是留下来不走的那个 Subagent：上下文是热的，连续的判断不用每次重读。架构草案的原话是「这个 session 可以在之后继续使用」。

**决定（改了 D3）：**

- 第一期 Router 不再有 `ask_subagent` 和 `project_info`，要项目判断就找 Leader。
- 一次性的 Subagent 这个机制留给复盘（D4）。复盘要独立于 Leader：现在可能走偏的是 Leader。
- Coordinator 创建时 Server 就开 Leader。「没有 Leader 就开一个」是确定的事，不用等 Router 判断。用户的第一句话到的时候它已经在读项目。

### D19 自动驾驶时谁代答

来由：brainstorm-1 是 Router 调 `question_answer`。但 Router 没有项目上下文。

**决定：Leader 代答并记一条决定（必填）。** 路径：Worker 的提问叫醒 Router，Router 按 ID 转给 Leader，Leader 调 `question_answer`，回答直接回到提问者。标了不可撤销的照旧由 Server 拒绝代答，出卡片给用户。

### D20 Router 对用户说的话走不走工具

| 选项 | 后果 |
|---|---|
| a. 回合结束时的返回就是对用户说的话 | 和 Worker 一样，回合结束是统一的出口。模型最习惯 |
| b. 调 `say` 才算对用户说话，普通输出不显示 | Thread 只由送进去的和工具调用组成。模型可能忘了调；多一个工具 |

我上一稿建议 b，理由是这段文字要经驱动从 harness 取。

**决定：a，不加 `say`。** 用户的理由：Router 对用户说的话同样是一个回合结束时的返回，Dispatcher 拿得到；所有会话（Worker 和 Router）回合结束的返回都由 hook 汇到 Dispatcher 或 Server 处理，所以每一次返回的位置和时间都清楚。见第 3.4 节。

### D21 Thread 协议的骨架

**决定：按第 3.3、3.5、3.6 节记**，具体格式 brainstorm-3 定。「要回应、要处理、参考」三档；带随机标记的信封；时间线不另存，是 Thread 的视图。

### D22 Worker 的对话记录

**决定：Worker 不设 Thread。** 用 Server 已有的 `session_items`，不读 harness 的文件（第 3.2 节）。一个 Worker 先后有几条会话时，记录按顺序接起来。

### D23 自动驾驶和复盘放不放第一期

**决定：界面上都留好位置，标成第二步；实现上分不分期以后再定。** 只画不做的代价小，漏画了以后要回头改布局。

### D24 第一期有哪些组件

**决定：现状（status）、任务（tasklist）、决定（decision logs）、Blocker，加提问和文件。** 文件要有：plan 是流程里要用户看的东西。已知问题和待办以后再加。

### D25 桌面和手机

**决定：桌面优先，手机第一期三屏**：Thread、要处理的卡片、现状面板。

### D26 接下来的顺序

用户的决定：**先把底层做扎实，再往后做。** 系统架构、数据结构、组件的拆分彻底定好之后，才做界面设计。

1. 下一次是 brainstorm-3，议题是 System architecture、Data model、Data flow。架构图、模块拆分用 HTML 画出来。
2. 界面设计放在它之后。给设计用的 brief 就是 PRD（`kb/plans/2026-11-25-coordinator.md`），不另写设计文档：设计文档是定设计标准的，Vibench 已经有了。稿子用什么形式由用户定。

## 5. 对 brainstorm-1 的改动一览

不直接改 `brainstorm-1.md`。下面这些地方以本文为准：

| brainstorm-1 | 改成 |
|---|---|
| 第 4 节 Thread、代 | 第 3.1 节 |
| 第 4 节 Worker | 加种类；名字是标识 |
| 第 4 节 Subagent、项目摘要 | 第一期只用于复盘；项目摘要不做（D18） |
| 第 4 节 Task、工作项 | 并成一个（D16） |
| 第 5 节 四种会话 | 加 Leader：Worker 的一种，工具组不同，常驻，可以换 |
| 第 5 节 组件「谁写」 | 进展、决定、Blocker、已知问题由 Leader 写 |
| 第 6.1 节原则 2 | 三种角色，三个 MCP 服务器名 |
| 第 6.2 节 Router 的工具 | 「记录」一类和 `question_answer` 移给 Leader；去掉 `ask_subagent`、`project_info`；`worker_spawn` 按 Task 的 ID |
| 第 6.3 节 Worker 的工具 | 不变。另加 Leader 的一组（第 2.3 节） |
| 第 6.4 节 Trigger | 成为 Thread 的条目，分三档（第 3.3 节）。`worker.turn_ended` 照旧叫醒 Router |
| 第 6.5 节送达 | 一批一个信封（第 3.5 节）；Router 的 Inbox 并入 Thread |
| 第 6.6 节换代 | 简报是 Thread 的回放渲染；不靠 harness 的压缩 |
| 第 9 节用户故事 | 第 2.6 节 |
| D3 | 「问 Subagent」改成「问 Leader」（D18） |
| D4 | 复盘独立于 Leader；形态可以是只提意见的第二个 Leader |
| D8 | 代答的是 Leader（D19） |

不变的：Router 给用户的回复是它的普通输出（第 6.2 节末，D20 确认）；D1（和 Issue 解耦）、D2（在 Vibench Server 里，按租户隔离）、D5（统一用 `ask`）、D11（所有工具立刻返回）、第 7.3 节的驱动接口。

## 6. 对 A 线任务和原议程的影响

A 线三个任务都还没开始。`AGENTS.md` 里的任务说明已经按本文改了：

- **A1**：加一步。子会话的每一次回合结束，协调者把它给了谁（用户、自己做了要项目上下文的判断、转给另一个会话、没管），各多少次。协调者的每个动作标成「要项目上下文的判断」（归 Leader）或「调度和传话」（归 Router）。这直接检验 Leader 和 Router 的切分，以及第 2.5 节那张去向表全不全。
- **A2**：工具换成三组。Leader 先用按脚本回话的假 Leader（只测 Router），再换真的（只读工具，对着一个样例仓库）。主要看 Router 给回合结束定的去向对不对；另看按 ID 执行时有没有重写、用户的话和提议冲突时会不会搁置、中途换掉 Leader 之后新的能不能从组件接上。输入按第 3.5 节的信封送。
- **A3**：加四问。不属于 Issue 的会话，`session_items` 这条链路要改什么；回合结束的两条来路（Dispatcher 的事件、Stop hook）各带什么，能不能并成一个入口；Claude 和 Codex 上能不能关掉自动压缩；Leader 的只读限制在 Codex 上怎么做。

原议程（`AGENTS.md`「B brainstorm-2」）的去向：

1. **第一期的范围**：已定（D23 到 D25），写成了 PRD。
2. **界面**：往后放（D26）。要有哪些东西、用哪三个时刻来画、对着稿子要定的几个选择，都在 PRD 的「功能与交互」里，其中第 16 条列的是还没定的。
3. 组件的字段、D9、brainstorm-1 里没表态的几条：带到 brainstorm-3。

## 7. 下一步

brainstorm-3：系统架构、数据模型、数据流，架构图和模块拆分用 HTML 画出来。之后再做界面设计，拿 PRD 当 brief。
