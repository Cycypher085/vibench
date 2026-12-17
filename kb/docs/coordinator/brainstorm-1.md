---
created: 2026-11-25
updated: 2026-11-25
tags:
  - coordinator
  - brainstorm
---

# brainstorm-1：需求、术语、模块和 MCP 接口

状态：**定稿，brainstorm-1 结束**（2026-11-25）。用户已对 D1、D2、D3、D5、D11 做了判断，并澄清了 Subagent 的定义，正文已照改。D4 的形态和 D6 到 D10 用户没有另外表态，按建议记，带到后面的会话（第 12 节）。标「推测」的地方没有实测依据。

## 0. 材料和读法

- 原始需求（按时间）：`requirements/foreman-deprecated.md`、Obsidian 的「herdr agent 使用痛点 pt2」（10-06）、「pt3」（11-19 到 11-25）、「coordinator architecture draft」（11-25）。
- 参考：DeepSeek《Super-agent 设计探索》和批注 `kb/notes/deepseek-harness-notes.md`；pt3 里的 Claude Projects、nested session 截图。
- 已确定的前提（`brief-1.md`）：Coordinator 是一个能用任何 Agent harness 跑的 Agent loop；全部数据和功能在 Coordinator Server 里，它暴露一个 MCP 端口；提示词加这个 MCP 交给任意主流 harness，就得到一个 Coordinator。

语音转写里我按上下文改读的词。读错了会影响结论，请指出：

| 原文 | 我读成 | 说明 |
|---|---|---|
| Savvy、Savvy Tension | Subagent | 用户故事里「Router 根据 Savvy 判断」都读成 Router 问 Subagent |
| Rotor、Rutter | Router | |
| agent CMD | AGENTS.md | 「不打开 agent CMD」读成「不读项目的 AGENTS.md」。原文第一句写的是 worker session 不读，下一段写的是为了 Router 的纯粹性，我按后者理解成 **Router 不读** |
| 既开既关 | 即开即关 | Subagent 用完就关 |
| growth boat | Grok Bot | |

用户在回复里沿用了 Subagent 的说法，并说明 Router 没有文件系统的访问权，前三行的读法成立。Subagent 的定义用户之后专门澄清过，写在第 4 节。

## 1. 想法是怎么变的

| 时间 | 当时的说法 | 现在还成立的 | 被后来替代的 |
|---|---|---|---|
| 09-30 Foreman | 一个不写代码的对话，只和用户探讨、把工作派到 Issue、看 Issue 的进展 | 协调者不亲手干活；范围是一个项目 | 「派到 Issue」变成「开 Worker」；名字改成 Coordinator |
| 10-06 pt2 | 一个会话派发多个会话是对的；给 Agent 的是需求信息（目的、边界、顾虑），不是技术细节 | 协调者做的是派发、监听、汇总、和用户确认；不做验证，除非明说 | |
| 10-10 | Claude Projects：一个总管，多条并行会话，做完向总管汇报，总管主动汇报 | 作为产品形态的参照 | |
| 11-19 到 11-24 pt3 | 多个协调会话跨天就冷了、没有主动性、tab 铺开看不清、blocker 要追问两次才看懂；要可视化、要反思自检、要 autopilot、要组件 | 全部是这次的需求来源 | 「main coordinator 加子 coordinator」变成「一个 Router 加一棵 Worker 树」；「用文件记状态」变成「Server 里有固定结构的组件」 |
| 11-25 架构草案 | MCP server 做持久化；Router 登记、同时只有一条、可以重开；两类工具；Router 不读项目文档，项目内的判断靠 Subagent；回合结束作为 Trigger | 这次设计的骨架 | |

## 2. 痛点和需求

| # | 痛点（原话的意思） | 需求 |
|---|---|---|
| R1 | 协调会话跨天就冷了，compact 之后接不上，第二天无从下手 | 状态不存在任何一条会话的上下文里。Router 随时可以换一条新会话接着干 |
| R2 | 会话卡住、停了、API 异常，没人发现，它们自己也不会回头看 | Server 一直看着每条会话：能自己恢复的自己恢复，需要判断的叫醒 Router |
| R3 | 十几个 tab，不知道谁管着谁、谁在做什么、谁已经回复了在等我；只听到提示音 | 一处看清：会话的层级、每条在做什么、在等谁、等了多久。只有要我处理的才通知，通知里写明是什么事 |
| R4 | 汇报看不懂，问了两次「瓶颈在哪、要不要我决定」才得到有用的回答 | 提问、blocker、汇报有固定结构，必须写影响、选项和建议，用户不用追问 |
| R5 | 在一个方向上越走越远，过度追求测试或数据，自己不觉得 | 进展停滞时系统自己察觉，回头看一遍，把人拉回来做决定 |
| R6 | 离开一小时回来，对着一堆 tab 发呆 | 进展面板任何时候都是最新的；回来时有一份「离开期间发生了什么」 |
| R7 | 人不在，已经开始的工作也跟着停 | 提问不挡别的工作；开了自动驾驶，Router 自己回答、自己决定，记下来等用户回来看 |
| R8 | 会话结束时回的是一段话，等用户回「开始」「确认」，光靠提问工具发现不了 | 每一次回合结束都交给 Router 看一遍：要不要人处理 |
| R9 | 输出里全是工具调用，回合结束要翻半天才找到上一轮的结论 | Worker 的过程当调试日志。用户默认看到的是结论和有结构的数据 |
| R10 | 协调者带着项目上下文，就会自己动手 | Router 不带项目上下文、没有执行工具，只做路由和协调 |
| R11 | 状态记在文件里，要靠提示词教它怎么写，也做不出好的展示 | 记录用工具写进固定结构，界面直接画出来 |
| R12 | 下达工作指令和询问进展挤在一条对话里，互相干扰 | 问进展、看汇报不占执行那条线的上下文 |

## 3. 架构目标

| # | 目标 | 说明 |
|---|---|---|
| G1 | 一个入口 | 用户只和 Router 说话。有几条会话、哪条在哪，是系统的事 |
| G2 | 状态在 Server，上下文是缓存 | 任何一条会话没了、换了、压缩了，都能从 Server 的数据接上。这一条同时解决 R1 和「换 harness、换模型」 |
| G3 | harness 无关 | Router 和 Worker 都是「提示词 + MCP」。Server 对 harness 的要求收成一个很小的驱动接口（第 7.3 节） |
| G4 | Router 只协调 | 靠拿掉工具来保证，不靠提示词。DeepSeek 的实验：只靠提示词让主会话委派，中性提示 5 次里 0 次委派，偏向委派的提示 5 次里也有 1 次自己做了 |
| G5 | 一切经过工具 | Agent 做的每件协调上的事都是一次工具调用，所以都有记录、都有结构，时间线和面板不用另外让 Agent 写 |
| G6 | 事件驱动，Server 有时钟 | Agent 不会感觉时间。到点、过了多久、停滞了，由 Server 算出来告诉它 |
| G7 | 人可以随时进来，也可以离开 | 进来：任何一个 Worker 都能直接对话。离开：自动驾驶，回来有交接 |

现在不做（留着扩展的口子）：

- 接外部信道（IM、GitHub、邮件）、高噪声事件的过滤、投机执行。草案已经说明不需要这种场景。Trigger 是统一的入口，以后要接从这里接。
- Agent loop 上云、多实例之间的协作、Router 水平切分、跨项目的 Coordinator。

## 4. 术语

| 词 | 定义 |
|---|---|
| Coordinator | 项目里一件长线工作的容器：一个目标、一个 Router、一棵 Worker 树、一套组件、一条时间线。持久存在，不随任何一条会话结束 |
| Coordinator Server | 保存和实现上面这些的服务端部分，对 Agent 暴露 MCP 端口 |
| Router | 面向用户的那个 Agent。一个 Coordinator 同一时刻只有一条 Router 会话。只有协调工具 |
| Worker | Router 开出来做一件事的 Agent，有完整的执行工具和项目上下文。Worker 可以有上级（Router 或另一个 Worker），所以是一棵树 |
| Thread | 用户看到的一条连续的对话。Router 一条，每个 Worker 一条。一条 Thread 背后可以先后有几条会话 |
| 会话（Session） | Agent 的一次运行，一个上下文窗口。沿用 Vibench 现在的意思，是实现细节 |
| 代 | 一条 Thread 背后的第几条会话。换一条新的接着干叫换代 |
| Purpose | 这个 Worker 是用来做什么的，一句话，开出来时定下。Router 靠它决定把用户的话转给谁 |
| Task | Router 现在交给这个 Worker 的那件事。Purpose 基本不变，Task 会换 |
| Trigger | Server 送给 Agent 的一条事件，告诉它发生了什么。分两种：**叫醒**的会让 Agent 开始一个回合；**顺带**的只等下次一起送 |
| Inbox | 每个 Agent 一个，存还没送到的 Trigger |
| Subagent | Router 要做决定时经 MCP 开出来的一次性会话，比如看了 Worker 的返回要定下一步，或者要判断用户刚说的话。它和 Worker 一样在项目里运行，有完整的项目访问能力和信息，但只回答一个问题，给出一个 Router 读得懂的结果，让 Router 知道怎么给 Worker 分配任务、要不要问用户。对 Router 来说它像一次工具调用：Thread 上能看到「开了一个 Subagent 去做某件事」和结果，做完就不再存在。现在是一次性的，以后要复用再改（用户 2026-11-25 澄清） |
| 项目摘要 | 给 Router 看的一份项目概况，由 Subagent 生成后存在项目上，同一个项目的 Coordinator 共用 |
| 租户 | MCP 服务按 Coordinator 隔离数据，一个 Coordinator 是一个租户，连接里带着它的 ID |
| 组件（Component） | Coordinator 上一块有固定结构的数据，加上它在界面上的样子。Agent 用工具改，用户在面板上看和改，对话里用 `+名字` 指到它 |
| 工作项 | 进展组件里的一行：目标拆出来的一个阶段或一块工作，有状态和负责的 Worker |
| 提问卡片 | 等用户回答的一个问题，结构固定。Router 和 Worker 都能提 |
| 决定 | 决定组件里的一条：谁、什么时候、选了什么、为什么、能不能反悔 |
| Blocker | 挡住工作往下走的一件事：影响、从什么时候开始、试过什么 |
| Memo | 项目里关于「怎么协调」的长期约定，比如执行用哪个模型、哪类事做完要发布。Router 读，项目里的各个 Coordinator 共用 |
| 自动驾驶（Autopilot） | Coordinator 上的开关，只有用户能切。开着时 Router 自己回答 Worker、自己做决定并记下；关掉叫**接管** |
| 复盘 | 回头看一遍现在卡在哪、要不要用户决定。由停滞信号触发，由一条独立于 Router 的会话来做（形态见 D4） |
| 驱动 | Server 用来开、停一条会话和给它发消息的那一层。现在是 Dispatcher |

容易混的：

| 词 | 怎么分 |
|---|---|
| Coordinator、Router | Coordinator 是容器和产品上的那个东西；Router 是里面面向用户的 Agent。Router 的会话会换，Coordinator 不变 |
| Thread、会话、Worker | Worker 是谁，Thread 是用户看到的它的对话，会话是背后的一次运行。Vibench 术语表里「一个 Codex thread」指的是会话，和这里的 Thread 不同 |
| Subagent、Worker、harness 自带的 subagent | Subagent 和 Worker 都是 Coordinator 这一层的东西，都由 Server 开会话。Subagent 只回答一个问题，像一次工具调用，做完就没了；Worker 长期存在、在树上、用户能直接对话。harness 自带的 subagent 是另一回事：Worker 或 Subagent 的会话内部再去运行什么 subagent，和 Coordinator 无关，不监控，也不干涉。本文单说 Subagent 都指前一种 |
| 租户、MCP 协议的 session、会话 | 租户是一个 Coordinator；MCP 协议自己有一个按连接算的 session（`Mcp-Session-Id`）；会话是 Agent 的一次运行。用户说的「MCP session」在本文里写成租户，免得三个混在一起 |
| Task、工作项、Issue | Task 是一个 Worker 手上的事；工作项是进展面板上的一行，可以先后由几个 Worker 做；Issue 是 Vibench 现有的对象，和 Coordinator 的关系见第 10 节 D1 |
| Trigger、消息 | 用户写的话是消息，原样送。Trigger 是 Server 拼的事件。两者送进会话时都是一条输入，但时间线上分开标 |
| 复盘、Review | Vibench 里 Review 已经指 Code Review、In Review、审阅三样，所以这里不叫 Review |
| Blocker、关注 | 关注是 Issue 上「轮到人处理」的标记；Blocker 是 Coordinator 里一条有来龙去脉的记录，不一定要人处理 |
| Router、Dispatcher、中转 | Router 是 Agent；Dispatcher 是用户机器上执行命令的模块；中转是 `relay.vibench.dev` |

名字上还没定的见第 10 节 D10。

## 5. 模块和功能

```
用户 ── Web ──> Server
                  └─ Coordinator Server
                       登记与树 · 生命周期 · Trigger 与 Inbox · 时钟
                       组件与时间线 · 提问 · 自动驾驶 · 复盘
                       Subagent · 项目摘要 · Memo · 换代 · 监护
                          │ MCP 端口（按角色给工具）      │ 驱动（开、停、发消息、打断）
                          ▼                              ▼
                   Router / Worker 调工具          Dispatcher ──> claude / codex / …
                          ▲                              │
                          └──────── Trigger 作为一条输入送进会话 ┘
```

方向只有两个：Agent 找 Server 一律是调工具；Server 找 Agent 一律是经驱动往会话里送一条输入。MCP 本身不能叫醒一条空闲的会话，所以第二个方向不走 MCP（查证见第 7.3 节）。

Agent 之间不直接通信。Router 或 Worker 要给另一个 Agent 发消息，也是调工具，由 Server 经 Dispatcher 送进对方的会话。

| # | 模块 | 做什么 | Vibench 现有的能直接用的 |
|---|---|---|---|
| 1 | 登记与树 | 记下 Coordinator 的 Router、每个 Worker、上下级、每条 Thread 的各代会话。保证同一时刻只有一条 Router 会话。Coordinator 上留一个可空的 Issue ID（D1） | 会话表、会话的环境变量和凭据 |
| 2 | 生命周期 | 开 Worker、发消息、打断、归档、重新启用、换代、停止 | 启动、发消息、打断、停止、恢复；Agent、Model、Effort 的快照和默认值；会话模板 |
| 3 | Trigger 与 Inbox | 把发生的事变成 Trigger，排队、合并、送达、确认 | 消息的送达状态；代发消息的 `origin` |
| 4 | 时钟 | 每条 Trigger 和工具返回都带时间和「过了多久」；定时提醒；算停滞信号 | 空闲释放、后台任务超时的计时 |
| 5 | 组件与时间线 | 进展、提问、决定、Blocker、文件、已知问题、待办的数据和改动接口；时间线由 Server 从所有事件自动生成 | 活动（动态）、产物和文件的存储 |
| 6 | 提问 | 提问是一条数据，不是一次挂着不返回的工具调用。卡片同时出现在 Router 的 Thread 和提问者的 Thread，在哪边答都行，答案直接回到提问者 | 请求（提问、plan）的卡片和回答 |
| 7 | 自动驾驶 | 开关、护栏、代答时强制留记录、接管时的交接汇报 | |
| 8 | 复盘 | 停滞信号出现或用户回来时，回头看一遍，结果写进 Blocker 和提问 | 会话的启动和停止 |
| 9 | Subagent | Router 调工具时，临时开一条会话，在项目里读文档和代码，回答一个问题，然后关掉。问题和答案留在 Router 的 Thread 和时间线上。生成项目摘要也用它 | 同上 |
| 10 | 项目摘要与 Memo | 项目摘要：存一份给 Router 看的项目概况，没有时让 Subagent 生成。Memo：存、查、改协调上的长期约定，开 Worker 没写模型时按它补。两样都属于项目，不属于某一个 Coordinator | 提示词页的默认 Agent、presets |
| 11 | 换代 | Router 或 Worker 换一条新会话。新会话的第一条输入是 Server 从数据拼出来的简报，不是上一条会话自己写的总结 | 压缩上下文、context 占用 |
| 12 | 监护 | 进程丢了、回合出错、额度用完、Dispatcher 重启：能自动恢复的自动恢复，并让 Router 顺带知道 | 自动恢复、额度到点继续、进程登记 |
| 13 | MCP 端口 | Server 上的一个 MCP 服务，管所有的 Coordinator。按连接里的租户和身份隔离数据、给出工具，校验参数，调用上面各模块 | `/agent/v1` 和它的会话凭据 |
| 14 | 界面与通知 | Router 的 Thread、Worker 栏、会话树、组件面板；要用户处理的事进首页的「轮到你」并推送 | Workbench、Web Push |
| 15 | 提示词 | Router、Worker、Subagent、复盘各一份，加上 Trigger 和简报的渲染 | `packages/prompts` |

Server 开出来的会话有四种。底层是同一种东西：经驱动开的一条会话，连着 MCP。区别只在下面几列：

| 形态 | 谁开的 | 工具 | 在树上、用户能直接对话 | 做完之后 |
|---|---|---|---|---|
| Router | 用户开 Coordinator 时由 Server 开 | 只有协调工具 | 是，唯一的入口 | 换代 |
| Worker | Router（以后还有上级 Worker） | 完整的执行工具，加 Worker 的协调工具 | 是 | 归档，可以重新启用 |
| Subagent | Router 调 `ask_subagent` 或 `project_info` 时由 Server 开 | 和 Worker 一样的项目访问能力；只用来回答一个问题 | 不在树上；在 Router 的 Thread 上显示成一次工具调用 | 关掉，只留问题和答案 |
| 复盘 | Server，在出现停滞信号时 | 项目访问能力之外，还能读 Coordinator 的数据和 Worker 的对话；只诊断，不动手 | 见 D4 | 见 D4 |

Worker 和 Subagent 的会话内部怎么运行，包括用不用 harness 自带的 subagent，Coordinator 不监控，也不干涉。

第一期的组件：

| 组件 | 内容 | 谁写 |
|---|---|---|
| 进展 | 目标，加一棵工作项：标题、状态、一句话现状、负责的 Worker、进入当前状态多久 | Router 写内容，Server 算时间 |
| 时间线 | 开了谁、关了谁、谁对谁说了什么、问了什么答了什么、哪个组件改了什么、自动驾驶的开关、换代 | Server 自动 |
| 提问 | 等用户回答的卡片 | Router、Worker |
| 决定 | 用户的回答自动记一条；Router 代答时必须记一条 | Server、Router |
| Blocker | 影响、起始时间、涉及的 Worker 和工作项、试过什么、现在怎样 | Router、复盘 |
| 文件 | plan、报告、证据、产物。Worker 交的时候 Server 存一份快照 | Worker、Router |
| 已知问题 | 推进中发现的问题和做过的取舍 | Worker、Router |
| 待办 | 用户和 Agent 都能加 | 用户、Router |

哪些事不经过 Router 的模型（借 DeepSeek 的快路和慢路）：

| 事 | 怎么走 |
|---|---|
| 用户直接和某个 Worker 说话 | 直接送给它；Router 收到一条顺带的 Trigger（批注里已经这样设想） |
| Worker 的提问（没开自动驾驶） | Server 直接成卡片给用户，答案直接回 Worker；Router 顺带知道 |
| 进程丢了、额度用完 | Server 按现有规则恢复；Router 顺带知道 |
| 时间线、每一项过了多久、谁在等用户 | Server 直接算出来显示 |
| 「现在到哪了」的面板 | 直接画组件的数据。用户要一段话的汇报时才经过 Router |

## 6. MCP 端口的设计

### 6.1 接口的原则

1. **身份来自连接，不来自参数**。Server 启动会话时，给它的 MCP 连接里带着租户（哪个 Coordinator）、身份（Router，或哪个 Worker）和凭据。工具里不传「我是谁」，Agent 冒充不了别人，也碰不到别的 Coordinator 的数据。
2. **按角色给工具**。Router 和 Worker 看到的工具不同。做法是给两种角色各配一个 MCP 服务器名，背后是同一个 Coordinator Server（原因见第 7.3 节的查证）。
3. **所有工具立刻返回**。开会话、问 Subagent、等用户回答这些慢的事，工具只返回一个 ID，结果以后作为 Trigger 送来。Router 的回合因此总是很短，用户随时能插话（DeepSeek 4.1 的异步 ReAct）。用户确认：问 Subagent 的调用也立刻返回，遵循 DeepSeek 关于全双工的设计（D11）。
4. **必须留下的记录做成必填参数**。比如代答提问时 `decision` 必填。提示词里的要求会被忘，必填参数不会。
5. **返回值先给摘要和 ID，全文另取**（Inline 与 Spill）。对话默认只给每回合的最终回复，不给工具调用。
6. **每个返回和 Trigger 都带时间**：发生在什么时候，离上一件事多久。
7. **工具只读写 Server 的数据，或者请 Server 做事**，不碰文件系统。
8. **功能只实现一份**。MCP 是其中一个端口；同一套功能也给 Web（用户在面板上改）用，需要时再给命令行。
9. **MCP 服务不在内存里记连接的状态**。身份在连接的地址和凭据里，数据在库里，所以 Server 重启之后，Agent 的下一次调用照常成功（dev 的 Server 一改代码就重启）。各 harness 的 MCP 客户端在服务重启时怎么表现，要实测。

### 6.2 Router 的工具

| 类 | 工具 | 入参要点 | 效果 |
|---|---|---|---|
| 看 | `overview` | — | 一次看全：目标、自动驾驶、Worker 树（名字、Purpose、状态、在等谁、context 占用、进入当前状态多久、Task 标题、最后一条回复的开头）、没回答的提问、没解决的 Blocker、进展大纲、Inbox 里还有几条 |
| 看 | `worker_read` | worker；要最后一条回复、某几个回合、它的汇报，还是发给过它的消息 | 读 Worker 的对话 |
| 看 | `thread_read` | 第几代、范围或关键词 | 读 Router 自己前几代的对话 |
| 看 | `timeline_read` | 起始时间、种类、worker | 读时间线 |
| Worker | `worker_spawn` | name、purpose、task（标题、要求、参考）、种类、Agent/Model/Effort（不写就按 Memo 和默认值）、工作区、上级、要不要立刻打开给用户 | 返回 worker；启动的结果走 Trigger |
| Worker | `worker_send` | worker；一段话，或者按 ID 原样转发一条已有的消息；可以同时换 Task | 送达；它在工作时排队 |
| Worker | `worker_interrupt` | worker、原因 | 打断当前回合 |
| Worker | `worker_archive` / `worker_revive` | worker、一句结果 | 归档后离开活跃视图，对话保留；重新启用时恢复 |
| Worker | `worker_rotate` | worker | 让它写交接，然后换一条新会话接着做 |
| 项目 | `project_info` | — | 返回存着的项目摘要和它的生成时间。还没有时 Server 开一个 Subagent 去生成，工具先返回「正在生成」，好了走 Trigger |
| 项目 | `ask_subagent` | 一个问题、参考（文件、Worker、产物） | 开一个 Subagent 去回答这一个问题。返回 ID，答案走 Trigger；Thread 上是同一张卡片：问题、进行中、答案 |
| 用户 | `ask_user` | 标题、问题、**影响**、选项（每个带后果）、建议、挡住了谁、多久不答按哪个办 | 返回 ID；出卡片；回答走 Trigger |
| 用户 | `question_answer` | 提问 ID、回答、**decision（必填）** | 代答 Worker 的提问，同时记一条决定。提问标了「不可撤销」时 Server 拒绝 |
| 用户 | `question_close` | 提问 ID、原因 | 这个问题不用答了 |
| 用户 | `focus` | 一个 Worker 或一个组件 | 请界面把它打开给用户 |
| 记录 | `progress_update` | 目标；工作项的增改（标题、状态、现状、Worker） | 改进展 |
| 记录 | `decision_record` | 标题、背景、选了什么、为什么、谁定的、能不能反悔 | 记一条决定 |
| 记录 | `blocker_open` / `blocker_update` | 标题、影响、涉及谁、试过什么；更新、解决 | 改 Blocker |
| 记录 | `issue_record`、`todo_add`、`file_pin` | — | 改已知问题、待办、文件 |
| Memo | `memo_find` / `memo_save` | 关键词或主题；主题和内容 | 查、存约定 |
| 时间 | `remind` | 多久之后或几点；一句话 | 到点给自己一条 Trigger。跨天的测试、等别人的事用它 |

Router 给用户的回复就是它的普通输出，不需要工具。

### 6.3 Worker 的工具

| 工具 | 入参要点 | 效果 |
|---|---|---|
| `task_get` | — | 现在的 Task，加上 Router 公开给它的信息：目标的摘要、和它有关的决定和已知问题、别的 Worker 正在动哪些地方 |
| `report` | 状态（进行中、做完、卡住、暂停）、做了什么、没做什么、文件、要用户确认的事、对下一步的建议 | 交给上级。回合进行中交的是顺带的；回合结束时随回合结束一起叫醒上级 |
| `ask` | 问题、**影响**、选项和各自的后果、建议、是否挡住自己、是否不可撤销 | 返回 ID，不等回答；回答以后作为一条输入送来。挡住自己时提示词要求它问完就结束回合 |
| `share_file` | 路径、标题、种类（plan、报告、证据、产物） | 进文件组件，Server 存快照 |
| `note` | 种类（已知问题、决定、待办）、标题、内容 | 直接进对应的组件，标明是谁写的；上级顺带知道 |

嵌套的 Worker（上级是另一个 Worker）要给上级 Worker 一组限于自己子树的 `worker_spawn`、`worker_send`、`worker_archive`、`overview`。机制和 Router 的一样，第一期做不做见 D6。

### 6.4 Trigger

Router 收到的：

| Trigger | 叫醒 | 内容 |
|---|---|---|
| 用户的消息 | 是 | 原话。不排队，立刻送 |
| `user.answered` | 是 | 哪个提问，答了什么 |
| `user.talked_to_worker` | 顺带 | 用户直接对哪个 Worker 说了话，开头几十个字 |
| `user.edited` | 顺带 | 用户在面板上改了哪个组件的哪一项 |
| `autopilot.changed` | 是 | 开或关。关的时候 Router 要交汇报 |
| `worker.started` / `worker.failed` | 顺带 / 是 | 启动的结果 |
| `worker.turn_ended` | 是 | 最后一条回复（开头和 ID）、这一回合有没有 `report` 和它的内容、是不是在等回答、context 占用 |
| `worker.reported` | 顺带 | 回合进行中交的进度 |
| `worker.asked` | 开了自动驾驶：是；没开：顺带 | 提问的内容 |
| `worker.stalled` | 是 | 哪条停滞信号（见第 8 节） |
| `worker.context_high` | 是 | 占用过了阈值，该换代了 |
| `worker.recovered` | 顺带 | 进程丢过、已经恢复；或额度用完、几点继续 |
| `subagent.answered` | 是 | 原来的问题、答案的摘要和 ID |
| `project_info.ready` | 是 | 项目摘要生成好了 |
| `reminder.due` | 是 | 当时留的那句话 |
| `reflection.finished` | 是 | 复盘的发现 |

Worker 收到的：第一条输入是 Task；之后是 Router 的话、用户直接说的话、提问的回答、换代前「写交接」的要求。

### 6.5 送达的规则

1. 会话空闲：立刻作为一条输入送进去，开始一个回合。进程被空闲释放了就先恢复。
2. 会话在工作：放进 Inbox，回合结束后把攒下的合成一条送进去。这就是 DeepSeek 说的批处理。
3. 顺带的 Trigger 不单独开回合，等下一次有叫醒的一起送；`overview` 里也看得到。
4. 叫醒的 Trigger 到了之后等几秒再送，把同一阵来的几条合在一起。（等多久要试，推测 5 到 10 秒。）
5. 在工作的 Agent 调任何工具，返回值末尾带一句「Inbox 里有几条新的」。
6. 用户的话原样送、单独标出，不和 Server 拼的文字混在一起写。Trigger 的文字由 `packages/prompts` 渲染，时间线上标来源。
7. Inbox 存在库里：Server 重启、Router 换代都不丢。

### 6.6 Router 的换代

- 什么时候换：context 占用过阈值；用户手动；要换模型或换 harness；这条会话坏了、恢复不了。
- 新一代的第一条输入是**简报**，由 Server 从数据拼：目标、自动驾驶、Worker 树、进展、没回答的提问、Blocker、最近的决定、最近的时间线、上一代最后几轮对话的原文、相关的 Memo。别的用 `thread_read`、`timeline_read`、`worker_read` 按需取（DeepSeek 的链式召回）。
- 上一代还活着的话，换之前请它留一段话，写那些只在它脑子里、不在数据里的东西。
- 对用户，Thread 是连续的，界面上只多一条细线写「换了一条会话」。

## 7. 边界：Server 做什么，Agent loop 做什么

一句话：**确定的事归 Server，要判断的事归 Agent；Server 不去读懂 Agent 写的话。**

### 7.1 分工

| 事 | Server | Router | Worker |
|---|---|---|---|
| 理解用户要什么 | 原样送达 | 判断 | 直接对话时判断 |
| 这句话该给谁 | 用户明确对着某个 Worker 说的直接送 | 其余由它定：转给已有的 Worker，还是新开一个 | — |
| 开、停、归档、换代 | 执行，并保证不变的规则（只有一条 Router、凭据、默认配置） | 决定开谁、什么 Purpose、什么时候归档 | — |
| 工作怎么拆 | — | 采纳 Worker 或 Subagent 给的拆法，决定并行还是先后 | 做的人给拆法；怎么做自己定 |
| 回合结束后要不要人处理 | 把回合结束变成 Trigger，带上最后一条回复 | 判断：做完了、在等确认、卡住了，还是要用户决定 | 如实汇报 |
| 提问 | 存、出卡片、路由回答、标了不可撤销的不许代答 | 自己的问题自己写；自动驾驶时代答 | 写清影响和选项 |
| 进展 | 存、算时间、画出来 | 决定每一项算不算做完、现状怎么写 | 提供事实 |
| 停滞 | 按规则算信号 | 收到信号后处理 | — |
| 时间 | 唯一的时钟 | 读 Server 给的时间 | 同左 |
| 记录 | 时间线自动记；必填参数保证该记的都记了 | 写决定、Blocker 的内容 | 写已知问题、汇报 |
| 出故障 | 恢复进程、重试、额度到点继续 | 顺带知道，必要时调整安排 | — |
| 项目里的事实 | 不读仓库；存着 Subagent 写的项目摘要 | 没有文件访问；看项目摘要，不够时问 Subagent | 自己读 |

### 7.2 和 Vibench 现有硬约束的关系

- **Dispatcher 不含业务逻辑**：不变。Dispatcher 只多一件事：启动会话时带上 Server 给的 MCP 配置和工具限制（要改协议）。
- **Server 不碰用户的机器**：不变。读仓库的事都在 Subagent 和 Worker 的会话里。
- **用户写的内容原样发送，Server 拼的文字都在 `packages/prompts`**：Trigger 的渲染、简报、四份提示词都放那里。Router 写给 Worker 的话是 Agent 写的，不算 Server 拼的，时间线上标来源。
- **会话属于一个 Issue**、**主分支按 Issue 持有**：这两条要动，见 D1 和 D9。
- **等人的会话空闲够久就释放进程**：Router 和 Worker 都照此办理；Trigger 送达时先恢复。

### 7.3 对 harness 的要求（驱动接口）

Server 只要求驱动做到这几件事，哪个 harness 都按它接：

| 要求 | 用来做什么 | 做不到时的退路 |
|---|---|---|
| 以给定的工作目录、附加的系统提示词、MCP 配置启动一条会话 | 开 Router、Worker、Subagent | 必须有 |
| 往会话里送一条输入：空闲时开始回合，工作中排队 | 送用户的话和 Trigger | 必须有。由别人启动的会话没有这一条，见下 |
| 知道回合结束，拿到最后一条回复 | `worker.turn_ended` | 必须有 |
| 停止、带着上下文恢复 | 归档、空闲释放、故障恢复 | 没有恢复就只能换代 |
| 限制内置工具 | Router 没有执行工具 | 只能靠提示词，G4 变弱 |
| 不加载项目的说明文件 | Router 不带项目上下文 | 让 Router 在一个空目录里运行 |
| 打断、context 占用、回合中插话 | 打断、换代的时机、用户的话立刻送 | 分别是：等回合结束、按回合数估、排队 |

现有的两种 harness：

| | Claude Code（Agent SDK） | Codex（app-server） |
|---|---|---|
| 启动、送输入、回合结束、停止与恢复、打断、context 占用 | 都有，Dispatcher 在用 | 都有，Dispatcher 在用（`thread/start`、`turn/start`、`turn/steer`、`turn/interrupt`） |
| 限制内置工具、不加载用户和项目设置、只用给定的 MCP | 有，Reporter 已经这样运行（只给 Read、Grep、Glob、Bash，`strictMcpConfig`，不加载设置） | `thread/start` 能带配置覆盖和附加说明；能不能拿掉 shell 工具、怎样不读 AGENTS.md **还没核实** |
| MCP 服务器主动把事件推进会话 | SDK 驱动的会话做不到，见下面「查证」 | 没核实 |

**由别人启动的会话**（比如用户自己在终端里开的 claude，或 Antigravity）：Server 没有它的驱动，只能等它来调工具。这种会话要成为 Router 或 Worker，需要它自己调一个 `register` 工具报到（草案里「会话打开时把 session ID 登记成 router session」就是这个动作），回合结束靠 harness 的 hook 报给 Server（草案里「turn end 走 hook 进 mcp」），Trigger 靠 harness 自己的推送机制或一个会等待的工具（`inbox_wait`）来取。第一期只做 Server 自己启动的会话，接口上留着 `register`。

查证（2026-11-25 查 Claude Code 官方文档，没有在本机实测）：

| 问题 | 文档的说法 | 对设计的影响 |
|---|---|---|
| MCP 服务器能不能叫醒一条会话 | 有 Channels 功能（研究预览）：MCP 服务器发通知，空闲的会话会开始一个回合。但自己写的 channel 要用一个开发用的启动参数，这个参数在 `-p` 和 Agent SDK 里被忽略 | Dispatcher 用 SDK 驱动的会话用不了它。**Server 找 Agent 只能经驱动送输入**，第 5 节的两个方向成立。Channels 只对用户自己在终端里开的 claude 有用 |
| 回合结束的 hook | `Stop` hook 可以是一次 HTTP POST，也可以直接调一个 MCP 工具（`mcp_tool` 类型）；输入里有 `session_id`、`transcript_path` 和 `last_assistant_message`。hook 里不能长时间等待，超时后 Agent 照常停下 | 由别人启动的 claude 可以这样把回合结束报给 Server。Server 自己启动的会话不需要，Dispatcher 已经上报回合结束 |
| 一个会等待的工具行不行 | 工具调用可以挂很久；HTTP 方式空闲 5 分钟、本地进程方式空闲 30 分钟会超时，发进度通知能续；主对话里超过 2 分钟的调用会被转到后台。工具挂着时用户发的消息要等它返回才送到 | `inbox_wait` 只能当退路：挂着的时候用户插不了话，和原则 3 相反 |
| Router 只留 MCP 工具 | `disallowedTools` 能把内置工具从上下文里拿掉；`strictMcpConfig` 只加载传入的 MCP；`settingSources: ["user"]` 只加载用户级的 `~/.claude/CLAUDE.md`，不加载项目的；`AskUserQuestion`、`ExitPlanMode` 可以单独禁用 | G4 和 D5 的 b 在 Claude 上做得到。Router 可以保留用户级的习惯（比如用中文），不带项目的说明。文档没说 AGENTS.md 算不算在内，要实测 |
| 同一个端口按身份给不同的工具 | 远程 MCP 的工具列表有缓存，缓存的键含不含认证信息文档没说 | Router 和 Worker 用**不同的 MCP 服务器名**（或不同的路径），不靠同一个地址按身份变列表 |
| Claude Code 自带的多会话能力 | 有跨会话消息（`ListAgents`、`SendMessage`，对方空闲时会开一个回合）；Agent teams 是实验功能，`-p` 和 SDK 里不生成队友。没有查到「Projects 的 coordinator」的文档 | 都绑在 Claude Code 上，不满足 G3，不作为基础 |

## 8. 复盘和停滞信号

Server 按规则算的信号，不用模型：

- 一个 Worker 的回合进行了很久还没结束；
- 一个 Worker 空闲了很久，既没在等用户，也没被归档；
- 一个提问等了很久，而且有 Worker 或工作项被它挡着；
- 一个工作项很久没换状态，而负责它的 Worker 一直在工作；
- 同一个 Worker 连续几次汇报「卡住」，或连续几个回合以出错结束；
- 同一个 Blocker 解决之后又被打开；
- 用户离开很久之后回来。

出现信号后做一次复盘，回答四个问题（前三个是 pt3 里用户追问的原话）：这说明了什么？瓶颈和障碍在哪？要不要用户决定？有没有在一个方向上走得太远？回答时要用现实里的后果来说明，不只报指标。结果写进 Blocker，要用户决定的出提问卡片。

每一项「过了多久」同时直接显示在面板上：工作项进入当前状态多久、Worker 忙了多久、提问等了多久。这一条不用模型，可能是最便宜也最有效的可见性。

复盘由谁来做见 D4。

## 9. 用用户故事走一遍

1. 用户说「我想规划 X」。这个项目第一次用 Coordinator 时，Router 先调 `project_info`。然后调 `overview`，没有合适的 Worker，于是 `worker_spawn`（Purpose：和用户探讨并规划 X；立刻打开给用户），回复「开了 x-plan，在右边」。
2. 界面打开 x-plan 的 Thread。用户直接和它讨论，不经过 Router，Router 顺带知道。它调 `ask`，卡片同时出现在两条 Thread 里，用户在哪边答都行。
3. x-plan 写完 plan：`share_file`，然后 `report`（做完，暂停，建议拆成 A、B 两块并行）。回合结束叫醒 Router：`worker_archive`、`progress_update`、`ask_user`（plan 写好了，直接执行吗？）。
4. 用户点「执行」。Server 自动记一条决定。Router `memo_find`（执行用哪个模型），采纳 x-plan 给的拆法；x-plan 没给拆法时才 `ask_subagent`。
5. Router `worker_spawn` 两次，`progress_update`。
6. Worker A 调 `ask`，用户回答，答案直接回到 A。
7. A、B 先后 `report` 做完。两条回合结束挨得近就合成一批送给 Router。Router 决定下一步：开一个 Worker 做总的验证，或者直接汇总给用户。
8. 用户确认。Router 查 Memo 或问 Subagent，得知这类功能做完要发布，`ask_user`（现在发布吗？）。发布在护栏里，自动驾驶时也要问。用户确认后开发布的 Worker。
9. 自动驾驶的版本：第 3、6 步的提问叫醒 Router，它 `question_answer` 并写明理由，进决定组件。用户回来点「接管」，Router 交汇报：做了哪些决定、现在到哪、哪些等你。

## 10. 判断和决定

每条先写来由和各选项的后果，再写用户的决定（2026-11-25）。D4 的形态和 D6 到 D10 用户没有另外表态，按建议记。

### D1 Worker 和 Issue 是什么关系

来由：Foreman 时期的想法是协调者把工作派到 Issue。11-25 的草案里没有 Issue，Router 直接开 Worker 会话。但 Vibench 现在的规则是每条会话属于一个 Issue，plan 审阅、Reporter 回报、验证接力、worktree、主分支排队、产物、「轮到你」都挂在 Issue 上。

| 选项 | 好处 | 代价 |
|---|---|---|
| A. Worker 就是 Issue 的会话，Router 的工具是建 Issue、启动 Issue | 上面那些全部现成 | Issue 有一条 Server 按固定规则推进的流水线（规划、执行、Code Review、验证、合并），Router 也在临场决定下一步，会有两个大脑；一个 Issue 同时只有一条主会话，放不下「两个 Worker 并行做同一份 plan」；问答、调研、发布这些 Worker 不是一件要交付的事，都建成 Issue 会把看板灌满 |
| B. Worker 是 Coordinator 自己的会话，不属于任何 Issue | 和草案一致，也和你现在在 herdr 里的做法一致（随开随关、一个目录里并行、协调者临场决定）；Coordinator 的数据自成一体 | 会话的归属要放宽成「Issue 或 Coordinator」；并行写同一个目录没有现成规则（D9）；plan 审阅、验证结论的现成界面用不上，改由组件和 Router 承担 |
| C. B 之外，Router 另有一组读写 Issue 的工具 | 能把想法记成草稿 Issue，能把一个工作项交给现有流水线，能看 Issue 的状态 | 多一组工具；两套对象之间要讲清楚 |

**决定：两者解耦（选项 B）。** Coordinator 做完之后，不用建任何 Issue，在项目里开一个 Coordinator 就能工作；Worker 是 Coordinator 自己的会话。会话底层的能力（启动、时间线、提问卡片、context 占用、空闲释放、自动恢复）照旧复用。

**下一期做 Issue 和 Coordinator 的协同**：可以针对一个 Issue 开 Coordinator，Router 按 Issue 的描述自动开相关的会话。这时 Router 开的 Worker 都归属于这个 Issue，显示在 Issue 的会话层级里，Worker 之间的嵌套关系也在 Issue 的会话界面上显示。做法：创建 Coordinator 时，它的初始状态里带着 Issue ID，它开出的所有 Worker 跟着带上。

第一期要为此留好的：

- Coordinator 上一个可空的 Issue ID。
- 会话的归属从「必须属于一个 Issue」改成「属于一个 Coordinator，可以同时属于一个 Issue」。
- 会话之间的上下级存下来，下一期 Issue 的会话界面用它画层级。

下一期要回答、现在不定的：Issue 现在只有最新的一条主会话影响状态和关注，而 Coordinator 的 Worker 是并行的一棵树；Issue 自己有 Reporter 和后续会话的固定接力，Router 也在决定下一步。由 Coordinator 带着跑的 Issue，状态、关注和下一步各听谁的。

### D2 Coordinator Server 放在哪，MCP 怎么连

来由：前提里说它是核心，暴露一个 MCP 端口。它需要数据库、需要经 Dispatcher 开会话、需要给 Web 出数据和推送。

| 选项 | 后果 |
|---|---|
| A. Vibench Server 里的一个模块 | 库、Dispatcher 网关、登录、推送直接用。Coordinator 离不开 Vibench |
| B. 独立的服务，自己有库，经 Server 的接口开会话 | 能脱离 Vibench 单独用（比如只配 herdr）。要重做存储、登录，和 Server 之间多一层协议 |

**决定：在 Vibench Server 里（选项 A），数据是相对独立的一块。一个 MCP 服务管所有的 Coordinator，按租户隔离。**

1. 开 Coordinator 之前，先经一个接口为它建好租户，也就是这个 Coordinator 的记录和初始状态（下一期的 Issue ID 就放在这里）。
2. 之后启动 Router 和每一个 Worker 时，给它的 MCP 连接里带着这个租户的 ID。
3. 这个 Coordinator 的所有 MCP 操作都按这个 ID 隔离。不为每个 Coordinator、每条会话另起 MCP 进程。

我原来倾向让命令行多一个 `vibench mcp`、在每条会话旁边起一个本地进程，这个做法不采用。

由这个决定带出来的几点：

- 租户的 ID 只说明是哪个 Coordinator。连接里还要带身份（Router，或哪个 Worker）和凭据，Server 才知道是谁在调、该给哪些工具（原则 1、2）。
- 用户说的「MCP session」本文写成租户，原因见第 4 节「容易混的」。我的理解是它和 Coordinator 一一对应、一直不变，Router 换代不换它。理解错了请指出。
- 一个服务管所有租户，Server 一重启，所有连着的 Agent 都受影响，所以要求服务不在内存里记连接的状态（原则 9）。
- 项目摘要和 Memo 属于项目，不属于某个租户，同一个项目的 Coordinator 共用。
- 子设备上的会话要能连到 Server，地址沿用会话环境变量里 `VIBENCH_URL` 的规则。
- 工具入参、Trigger、组件的结构单独放一个包里声明（像 `packages/protocol` 那样），MCP 服务、Web、测试都引用它。

### D3 Router 知道多少项目信息

来由：草案的反直觉想法是 Router 不读 AGENTS.md，项目内的判断都问 Subagent。好处是 Router 更愿意把事情转出去，上下文也小。代价是每次需要项目判断都要多开一条临时会话（推测 1 到 3 分钟），多两个 Router 回合。用户故事里光是执行一份 plan 就有两次。

| 选项 | 后果 |
|---|---|
| a. 完全不给，只有目标、组件、Memo、各 Worker 的 Purpose | 最纯；开 Subagent 的次数最多 |
| b. 再给一份几百字的项目摘要，由 Subagent 生成后存起来 | 路由更准；Router 可能开始凭摘要自己下判断 |
| c. 给只读的文件工具 | 最快；Router 的上下文会被文件内容占掉，也更容易自己动手 |

**决定：一开始完全不给（选项 a）。** Router 没有文件系统的访问权，也不读项目文档。之后按需要逐步给 MCP 加查询项目信息的工具，让 Router 在必要时自己也有一定的理解。

第一个这样的工具是 `project_info`：一个新项目第一次开 Router 时，Router 想了解项目，调它；底层由 Subagent 对项目做一个大致的总结，存到项目上，下次直接返回存着的。以后考虑隔一段时间更新一次。

我补充的三点：

- 按原则 3，摘要还没有时工具先返回「正在生成」，好了走 Trigger。也可以在项目里第一次创建 Coordinator 时就由 Server 开始生成，Router 问到时多半已经有了。
- 摘要上记生成时间和当时的提交，以后判断它旧不旧。
- Server 照旧记下每个 Subagent、每次生成摘要花了多久，用来决定接下来加哪些查询工具。用「谁有上下文谁给建议」少开 Subagent 也照旧：Worker 的 `report` 里带对下一步的建议，Router 优先采纳，没有 Worker 有上下文时才开 Subagent。

### D4 复盘由谁来做

来由：pt3 里有用的回答是你从外面追问出来的。在里面的那个会话看不出自己偏了。DeepSeek 的 Watchdog 也是主系统之外的一条独立会话。

| 选项 | 后果 |
|---|---|
| a. Router 自己，收到停滞信号就回头看 | 不多花钱；它正是可能偏了的那个 |
| b. 一条临时的独立会话，能读 Coordinator 的数据、Worker 的对话和项目，结论交给 Router | 视角独立；每次多一条会话的花费 |

**决定：b。只在出现停滞信号或用户回来时跑，不按固定间隔跑。**

还开着的是这条独立的会话用哪种形态：Subagent，还是 Worker 会话。

按用户对 Subagent 的定义（第 4 节），两种形态都在项目里运行，都有完整的项目访问能力，每次复盘都是新的上下文，都要经一个结构固定的工具交结论（Server 不去读懂它写的话）。剩下的区别只有一处：**结论出来之后，用户能不能直接追问它**。

| | Subagent | Worker 会话 |
|---|---|---|
| 是什么 | 一次性的：回答「现在卡在哪」这一个问题，做完就没了 | 每次复盘开一个 Worker，交完结论归档，留在树上 |
| 用户看到什么 | Router 的 Thread 上一张卡片：做了一次复盘，结论是什么；加上它写出的 Blocker 和提问 | 同左，另外树上多一个节点，可以打开它的 Thread |
| 用户想追问 | 问 Router，Router 再开一个 Subagent，附上上次的结论。Worker 的对话要重新读一遍，等几分钟 | 打开它的 Thread 直接问，它读过的东西都还在 |
| 要多做的 | 没有，就是一次 Subagent | 一种由 Server 开的 Worker；每次复盘在树上留下一个归档的节点 |

两种形态共同的四点：

- 由 Server 在出现信号时直接开，不等 Router 来开。该发生的事不靠提示词。
- 问题由 Server 按固定的模板拼（第 8 节的四个问题，加这一批信号和当前的数据），不由 Router 来写，免得被 Router 自己的看法带偏。
- 同一时刻只跑一个，期间来的信号攒到下一次。
- 只诊断，不动手。要解决某个 Blocker，由 Router 另开一个 Worker 去做。

建议（用户没有另外表态，结束会话时按它记，定第一期范围时再确认）：**第一期用 Subagent。** 上一稿我建议的是 Worker 会话，理由是能追问。看了 Subagent 的定义之后改了，三个原因：

1. R4 要的是「不用追问」，办法是结论的结构：必须写影响，必须用现实里的后果举例。这一点两种形态一样。
2. Subagent 的结果本来就显示在 Router 的 Thread 上，上一稿里「Subagent 看不见」这一条不成立。
3. 定义里已经留了以后复用 Subagent 的口子。到那时追问自然就有，不用为复盘单做一种节点。

如果实际用下来复盘的结论还是经常要追问，再改成 Worker 会话。两种交结论的结构相同，不用改数据。

### D5 Worker 的提问走哪条路

来由：harness 自带的提问（Claude 的 AskUserQuestion）会让整个回合挂在那里等。pt3「别让人不在成为阻塞」那张截图就是协调会话被自己的提问挂住，Worker 做完了它也处理不了。

| 选项 | 后果 |
|---|---|
| a. 保留自带的提问，Server 照现在的做法把它变成卡片 | 不用改；结构不固定，各 harness 不一样，挂着的调用在进程重启后要特殊处理 |
| b. 关掉自带的提问和 plan mode，统一用 `ask` 和 `share_file` | 所有 harness 一样，结构固定（影响、选项、后果、是否不可撤销），不挂回合。模型可能不习惯，改成在回合结束时用文字问，这种情况由 R8 的回合结束检查兜住 |

**决定：b。** 关掉 harness 自带的提问和 plan mode，Worker 统一用 `ask` 和 `share_file`。Router 的 `ask_user` 本来就只有这一种。

### D6 嵌套的 Worker 第一期做不做

来由：草案写的是「如果可能的话」。你原来用子 coordinator，是因为一个协调会话的上下文装不下全部。

建议：**第一期只做一层（Router 直接管所有 Worker），数据里留着上级字段**。长线工作的层级（阶段、块、子任务）放在进展的工作项上，不放在会话的嵌套上；Router 的状态都在 Server，一条 Router 能管的比以前的协调会话多。等一层跑顺了，再让需要紧密技术协调的那一块由一个带队的 Worker 管自己的子树。

### D7 组件和 `kb/` 里的文件

来由：已知问题、待办、决定，你现在是用 `/kb` 记在仓库文件里的。组件把它们搬进了 Server。两处都有就要定谁为准。

建议：**Server 为准**。需要时单向导出成仓库里的 markdown（比如 Coordinator 结束时归档进 `kb/`），Worker 平时经 `task_get` 拿到和它有关的部分。细节放到后面的会话。

### D8 自动驾驶的护栏

来由：自动驾驶时 Router 代用户做决定。有些事做了收不回来。

建议：默认必须问用户的有发布和部署、删数据、花钱、动 live、推到远端；用户在 Memo 里可以加减。落实办法：提问的一方把问题标成「不可撤销」，Server 就拒绝 Router 代答，只能出卡片给用户，同时不停别的工作。

### D9 几个 Worker 同时写一个目录

来由：现在的规则是主分支按 Issue 持有、排队，同一时刻只有一个 Issue 写项目目录。Coordinator 的 Worker 会并行。你在 herdr 里的做法是都在主目录里做，提交时限定路径，需要时才开 worktree。

建议的方向：**Coordinator 整体算一个持有者**，和 Issue 排同一个队；内部由 Router 协调，Task 里写明各自动哪些地方，`task_get` 告诉它别人在动哪里；要隔离时给那个 Worker 单开 worktree。具体规则放到技术设计。

### D10 名字

- Subagent 按第 4 节的定义用（用户 2026-11-25 澄清）。我自造的「咨询」不再用，工具叫 `ask_subagent`，和 `ask_user` 成对。
- 用户说的「MCP session」写成租户。
- Thread 按第 4 节的定义用：用户看到的连续对话，背后可以换会话。这正好是批注里「需要一个新的词」的那个词。
- 组件在代码里不要叫 component，和 React 的组件撞名。
- 复盘不叫 Review。

### D11 问 Subagent 的调用挂不挂着等

来由：用户说 Subagent 对 Router 来说像传统 harness 里的一次工具调用。传统的工具调用是挂着的：调用不返回，回合就停在那里。第 6.1 节的原则 3 是所有工具立刻返回。一个 Subagent 要读项目，推测要一到几分钟。

| 选项 | 后果 |
|---|---|
| a. 挂着等，答案就是这次调用的返回值 | 最像传统的工具调用，Router 在同一个回合里接着想，实现也最简单。这几分钟里 Router 不回应：用户发的话、Worker 的回合结束都排着队（查证：工具挂着时用户的消息要等它返回才送到）。挂着的时候 Server 重启，这次调用就断了。各 harness 的工具超时不一样，Claude Code 的主对话里超过 2 分钟的调用还会被自动转到后台 |
| b. 立刻返回「已开始」，答案作为 Trigger 回来，Router 开一个新回合 | Router 一直能回应，Server 重启不影响，各 harness 表现一致。代价是 Router 要跨回合接上自己的想法（Trigger 里带着原来的问题），多一个回合 |

两种在 Thread 上显示得一样：一张卡片，问题、进行中、答案。

**决定：b。** 问 Subagent 的调用立刻返回，遵循 DeepSeek 关于全双工的设计。「像一次工具调用」体现在用户看到的样子和它的一次性上。

## 11. 草案之外我加的东西

| 加了什么 | 为什么 |
|---|---|
| 换代时的简报由 Server 从数据拼，不靠上一条会话总结 | 这样换代几乎没有损失，可以主动换，不用等 compact |
| **缓存冷了就换代**（推测）：Router 闲置超过模型的提示缓存时限后，下一条 Trigger 直接交给新的一代 | 这时恢复旧会话要按未缓存的价格重读整个上下文，从一份简短的简报开始更便宜，知道的也不少。过一夜之后第二天早上的 Router 自然是新的、带着简报的，正好对上 R1。价格上是否划算要实测 |
| 所有工具立刻返回，提问也是 | 用户随时能和 Router 说话；进程重启不会丢掉一个挂着的调用 |
| 必填参数保证留记录；提问卡片强制写影响和后果 | 对上 R4 和自动驾驶的可审计 |
| `remind` | 跨天的测试、要等的事，Router 定个时间再看，不用一直醒着 |
| 按 ID 原样转发消息 | Router 在 Worker 之间传话时不重打一遍，省输出，也不走样 |
| 顺带的 Trigger、合并送达、工具返回里提示 Inbox | 控制 Router 被叫醒的次数。每次叫醒都要读一遍它的上下文 |
| Worker 的 `report` 里带对下一步的建议 | 少开 Subagent |
| Router 在空目录里运行 | 不依赖 harness 有没有「不读项目文档」的开关 |
| 先用假的驱动验证 Router（推测有效） | DeepSeek 的实验把干活换成只耗时间的假工具，专门测调度。我们可以先做 Server、MCP 端口和一个假驱动，用很低的成本反复调 Router 的提示词和工具，再接真会话和界面 |

## 12. 下一步

brainstorm-1 到这里结束。下面的安排是我的建议，用户还没定。

带到后面的事：

- D4 的形态按建议记为第一期用 Subagent，用户没有另外表态。
- D6 到 D10 用户没有表态。其中 D9 第一期就绕不开：Worker 不属于 Issue，几个 Worker 同时写项目目录，以及它们和 Issue 的主分支排队怎么相处，要在定范围时定下来。
- 「MCP session」读成租户、和 Coordinator 一一对应，这个理解没有得到确认。
- Codex 上能不能拿掉 shell 工具、怎样不读 AGENTS.md 没有核实。

建议两条线同时走，然后汇合：

**A 线，交给 agent 做，不占用户的时间**

1. 拿真实的协调记录对一遍接口。取一两条在 herdr 里跑过的协调会话的记录，数出协调者实际做了哪些动作、各多少次、在哪里卡住、哪里是用户进来救的，逐条对到第 6 节的工具和 Trigger 上。得到三样：缺的工具和字段、用不上的工具、一组以后测 Router 用的场景。
2. Router 试验台，放在 `experiments/`。真的 Router 模型，只有 MCP 工具，Worker 用假的，按上一步的场景跑。这是整个设计里最没把握的一处：没有项目上下文、只有工具的 Router 表现到底如何。工具先照第 6 节的草稿取十个左右。
3. Server 勘察（只读）。现在的代码里有多少地方假设「会话属于一个 Issue」，放宽它要动多少；HTTP 的 MCP 服务在 Server 重启时各 harness 怎么表现。

**B 线，和用户一起：brainstorm-2，定第一期的范围，并从界面倒推数据**

- brainstorm-1 铺开了 15 个模块、20 多个工具、8 个组件，不能一期全做。先定第一期解决哪几条痛点。
- 再画这一期界面上有什么：Router 的 Thread、Worker 栏、会话树、面板，手机上怎么放。
- 面板上要显示什么，决定组件里有哪些字段、Router 要写什么。第 5 节的组件是按需求列的，没有按界面核对过。
- D9 在这里定。

**汇合**

- brainstorm-3：用 A 线的结果，定第一期的数据模型、工具的 schema 和 Router 的提示词。
- 之后写 plan：PRD 和技术设计，分期和每期的验证办法。
