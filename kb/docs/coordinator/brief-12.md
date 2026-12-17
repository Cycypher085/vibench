---
created: 2026-12-09
updated: 2026-12-09
tags:
  - coordinator
  - brief
  - space
---

# brief-12：brainstorm-12 的议题：产品转向以 Coordinator 为执行体的 Project Space

brainstorm-12 开始时用户说的话，和开始前确认的事。会话的记录在 `brainstorm-12.md`。

**名字后来改了**：Project Space 在议题 3 里改名 Deck，并且定成 Vibench 的主界面，Project 是上面可选的选择（`brainstorm-12.md` D331、D335）。这份 brief 是开始时的样子，还写着 Space。

## 议题

产品从「Project Management 加上 Issue 的会话执行」转向「以 Project 为核心，执行体是 Coordinator」。放弃以 Issue 为核心的 Workbench，新建 Project Space：一个 Project 的落地页。先把 brief 讨论清楚，再拆成几个议题，逐个讨论 Space 的功能、界面和交互。

## 用户的原话

> 现在我们来探讨一下产品向以 Coordinator 为中心的方向演进的可能性，以及可能的形态。我们来做一个 brainstorm。
>
> 之前我们是以 Issue 和 Project Management 为核心，在此基础上让 Issue 具备了执行任务、执行会话和 Agent 的能力，把 Agent 的工作流与 Project Management 串联了起来。这相对来说还是在传统使用形态的基础上加入了新的 Agent 工作方式。但我现在感觉到，这或许不是最佳方案。
>
> 自从探索了 Coordinator 之后，我们感觉确实具备了更好的解决方案。因为 Coordinator 能让我们的工作效率更高，所以其实就不太需要以 Project Management 为核心了。Project 可以作为一种附属的、用来管理闲暇时想法的记录场所，它其实不需要那么重。也就是说，一个 Issue 如果要真正开展工作，我们可以都让 Issue 直接在 Coordinator 中执行。
>
> 但是 Project 的概念我们是不会放弃的。我们只是进行一定程度的转向：从之前以「Project Management 加上 Issue 的 Session 执行」为核心，转变为以 Project 为核心，但执行体是 Coordinator。为了让 Project 和 Coordinator 更好地协作，Project 需要有一个自己的落地页（入口页），让整个 Coordinator 的执行、相关工作的管理以及近期任务的观察等，变得更加适合 Coordinator 这种快节奏的工作方式。
>
> 也就是说，在执行层面和工作台的信息展示层面，将以 Coordinator 为核心。之前的 Workbench 是以 Issue 为核心的，我们现在准备放弃它，转而构建一个新的 Project Space 概念。这个 Space 就是一个 Project，打开一个 Project Space 后，能够快速地回顾和展开近期的 Coordinator 任务，快速挑选一个 Issue 去展开一个 Coordinator，并查看近期的 Coordinator 任务。
>
> 此外，因为我们准备在 Coordinator 之后加上 Boat 的功能（即 Long Running Agent），Long Running Agent 可以随时在这个 Space 里面回答问题。Space 里面还要能看到我们为 Space 所规划的一些定期执行的 Boat 及其反馈的各种结果。Space 也要反馈该 Project Repo 的整体健康程度和一些统计数据。
>
> Agent 将会帮我去发现一些需要我关注的问题，我可以从中 Pick up。具体来说，Space 需要具备以下三个能力：
>
> 1. 随时打开、随时执行一个既有的任务。
> 2. 帮我记录工作，让我知道已有的 Issue 和问题是什么。
> 3. 帮我发现新的、未曾想到的问题或具有创意性的想法。例如，它可以接入消息源进行订阅。我们可以借鉴之前设计的关于 Coordinator Trigger 相关的功能，接入一些应用去搜索某个特定 Tag 的消息，或者接入第三方工具获取消息，然后在后台进行分析，帮助我们筛选和发现下一个工作目标或新点子。
>
> 我们这次的讨论，首先先整理一下我刚才说的内容，一起讨论清楚我们的 Brief，明确我到底想要什么，并将其记录为一个新的 Brief。然后我们再将其拆分为几个议题，逐个讨论这个新的 Space 的产品形态，包括功能、界面、交互等各方面。

（「Boat」是语音输入，指 Bot。）

## 整理

**转向是什么。** 核心没有换对象，换的是重心：

| | 原来 | 现在 |
|---|---|---|
| 核心 | Issue 和 Project Management | Project |
| 执行体 | Issue 上的会话（阶段、Workbench） | Coordinator |
| Issue | 工作的载体：记录、执行、审阅都在它上面 | 轻的记录：想法、已知的事和问题；要开工就开一个 Coordinator |
| 工作台 | Workbench（以 Issue 为中心） | Project Space（以 Coordinator 为中心） |

**Space 是什么。** 一个 Space 就是一个 Project 的落地页，适合 Coordinator 快节奏的工作方式。打开它能做的事：

- 回顾近期的 Coordinator，点开接着做。
- 挑一个 Issue，开一个 Coordinator。
- 向 Bot（long running Agent）提问，随时能问。
- 看为这个 Space 安排的定期执行的 Bot，和它们交回来的结果。
- 看这个 Project 的 repo 的整体健康程度和统计数据。
- 看 Agent 发现的、需要关注的事，从里面 pick up。

**Space 的三个能力。**

1. **执行**：随时打开、随时执行一个既有的任务。
2. **记录**：记下工作，让用户知道已有的 Issue 和问题是什么。
3. **发现**：找出没想到的问题和有创意的想法。接入消息源订阅（按 tag 搜某个应用的消息、经第三方工具取消息），后台分析、筛选，给出下一个工作目标或新点子。

**两处用词的读法**（写给用户看过，他没有纠正）。

- 第三段「Project 可以作为一种附属的……记录场所，它其实不需要那么重」：这里的 Project 指 Project Management（Issue 列表、看板这一套），不是 Project 这个概念。下一段说 Project 不放弃、是核心。
- 「之前设计的关于 Coordinator Trigger 相关的功能」：**我一开始读错了**，读成了 `ideas.md` 的「Grok Bot 事件触发器」，还写了「brainstorm-1 的 Trigger 和订阅消息源不是一回事」。议题 7 里用户让我重读 DeepSeek《Super-agent 设计探索》第 3 节之后改正：指的就是那里的 Trigger（环境事件驱动 Agent），brainstorm-1 从它拿来、当时写明「Trigger 是统一的入口，以后要接外部信道从这里接」，后来在 Coordinator 里改叫 entry 和 batch。`ideas.md` 那一条是同一个思路的另一个例子。

## 和已有决定的关系

- **接上了 D289 和 `vs-orca/04`「要讨论的」第 1 条。** 那里已经定了：Coordinator 是有目标、会结束的一次协作；长期的事交给 long running 那一层，「一个长期的 Agent 拿着一个项目的 Issue 列表，需要时开 Coordinator」。这次是把那一层的落点说出来了：它在 Space 里。对到 Orca 的三层：Space 加 Bot 是永久的一层，Issue 相当于 Item，Coordinator 相当于 Run。Space 的落地页相当于 Orca 的 Bot Home，差别是我们绑 Project。
- **把 `prd.md` 第 7 节「以后」里的三项提到了前面**：「接进现有的页面」「针对一个 Issue 开 Coordinator」「long running」。其中「接进现有的页面」（Workbench 里出现 Coordinator）被这次的方向取代：不是 Coordinator 接进 Workbench，是 Workbench 让位给 Space。
- **改了 `what-is-vibench.md` 的两个核心的载体。**「统一需求输入口」还在，仍然是 Issue，但变轻；「聚焦关键信息与结构化展示」的载体从 Issue 页和 Workbench 换成 Coordinator 的工作页和 Space。多出第三样：发现。
- **Coordinator 首页（`ui/01-home.md`）的位置要重新定。** 它现在是跨项目的：所有 Coordinator 的列表、所有 Coordinator 里等你处理的事。Space 是按 Project 的。

## 开始前确认的（2026-12-09）

| 问题 | 用户的回答 |
|---|---|
| 「放弃 Workbench」放弃到哪：只换工作台的界面，还是 Issue 直接跑会话这条执行路径（阶段、Plan 审阅、独立验证、To Merge、worktree Issue、主分支持有与排队）整体退役 | 按建议：终点是整条退役，只留 Coordinator 一条路，分两步走。Space 第一版只做新入口，旧路径留着、不再加东西；Coordinator 补上 worktree 和合并之后再拆旧的 |
| Bot 在这一轮讨论到多深 | 只定它在 Space 里对用户呈现成什么样（问答、定期执行、发现）和界面给它留的位置。机制（记忆、会话、触发器、连接器）另开一轮 |
| 跨项目的那一层还要不要 | 按建议：留一层很薄的跨项目「等你处理」，其余都进 Space |
| 手机 | 这一轮只做桌面 |
| 产出和时机 | 产出是 Space 的 PRD（照 brainstorm-4），界面之后再画；设计先行，实现排在 runtime-layering 之后 |
| 两处用词的读法 | 没有纠正 |

用户同时确认的两点：

- **发现的结果要 pick up 才变成 Issue**。用户：这本来就是他的想法。建议本身不是 Issue，在 Inbox 里（`brainstorm-12.md` D320）。
- **Issue 可以轻到没有看板**。用户：现在基本也没怎么用看板。

## 议题清单

一次讨论一个，讨论中可以增减。

1. 对象和关系：Project、Issue、Coordinator、Bot 各是什么，Issue 和 Coordinator 怎么关联（一对几、不带 Issue 的 Coordinator、end 之后 Issue 怎么变）。
2. Issue 变轻：留下什么，类别和看板的去留，随手记一个想法要多快。
3. Space 落地页的信息结构：第一眼看到什么，各块的先后。
4. 执行：从 Space 挑一个 Issue 开 Coordinator、回到近期的 Coordinator 的流程。
5. Space 里的问答：对 Bot 提问是什么样的对话，和 Coordinator 里的 Router、`/btw` 的关系。
6. 定期执行的 Bot：怎么安排、结果怎么交回来、怎么看。
7. 发现：消息源、触发器、Inbox（Bot 的建议）、处理一条建议是怎么做的。
8. 健康程度和统计：看哪些数、谁算出来的。
9. 导航：跨项目的入口、Space 之间怎么切、手机。
10. 旧路径：把「Issue 执行会话」和看板解耦成独立功能的重构（D322、D327）排在什么时候，Workbench 和已有的数据怎么过渡。
