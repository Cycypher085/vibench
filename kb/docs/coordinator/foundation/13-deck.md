---
created: 2026-12-09
updated: 2026-12-16
tags:
  - coordinator
  - foundation
  - deck
---

# 13 Deck

Deck 是 Vibench 的首页和主界面。出处是 `../brainstorm-12.md`，括号里的 D 编号都在那里；D394 起是画界面那一轮定的，在 `../brainstorm-14.md`。

**已于 2026-12-14 上线**，采用工作页主题，Bot 的部分除外。这份文件定的是它是什么、各样东西之间的关系。页面现在有什么、怎么走，以 [首页、项目与页面之间怎么走](../../web/home-and-projects.md) 为准；当时画成什么样在 `../ui/04-deck.md`（D394 起），没采用的信号楼主题在 `../ui/04-deck-signal.md`（D406）。

**新旧两套界面分开**（2026-12-16 合入 master）：Deck 和 Coordinator 工作页是新版，根地址是 `/`。以 Issue 为中心的旧版叫 Signal Box，整套在 `/v1` 下：旧首页、项目列表、Workbench、看板、Issue 页和设备等管理页。新版菜单里有去 Signal Box 的入口。计划见 [新旧两套界面彻底分开](../../../plans/2026-12-16-ui-split.md)。除了菜单里的这个入口，新版页面上没有通向旧版的链接。

## 定位

产品的重心是 Project 和 Coordinator：以 Project 为核心，执行体是 Coordinator（D307）。Issue 是轻的记录，要开工就开一个 Coordinator。

Deck 给用户三个能力，各占一栏（D328）：

| 能力 | 是什么 | 靠什么 |
|---|---|---|
| 记录 | 已有的事和问题是什么 | Issue |
| 执行 | 随时开工，随时回到一件在做的事 | Coordinator |
| 发现 | 没想到的问题和新点子 | Bot（`14-bot.md`） |

名字取自 flight deck（驾驶舱）。界面上不显示这个名字，它在文档、代码和讨论里用（D335）。

## 对象和关系

```
Project
 ├─ Issue        轻的记录。来源：用户、Agent
 ├─ Coordinator  一次有目标、会结束的协作。经关系表带 0 到多个 Issue
 ├─ Bot          这个 Project 的长期 Agent，最多一个，明确打开才有
 └─ Inbox        Bot 交给用户处理的事；处理完可以变成 Issue
```

- **Issue 和 Coordinator 是两种单位**（D315）。开 Coordinator 不要求有 Issue。
- **两者完全解耦，关联是一张独立的关系表**（D316）。一个 Coordinator 带 0 到多个 Issue；一个 Issue 可以先后、也可以同时在几个 Coordinator 里。Issue 的动态里记下哪个 Coordinator 在什么时候开始对它工作、什么时候结束了（D373）。「在做」不存在 Issue 上，由关系表推出来。
- **Project 是 Deck 上可选的一个选择**（D331）。不选就是所有 Project 的总入口，选了只看那一个。

### 准则：Coordinator 和 Issue 之间弱关联、零约束

两者的关系只用于记录，不做约束，尽可能各自独立（D338）。遇到「要不要让两者互相约束」的问题，先对这一条。它已经定了三件事：

- **Coordinator end 时程序不动 Issue**（D317）。Coordinator 自己关 Issue：确定做完了就关，也可以关一个再开两个。程序在 end 时只做一件事：在它带着的每个 Issue 的动态里记一条「这个 Coordinator 已结束」（D373），状态不改。
- **不限制一个 Issue 同时在几个 Coordinator 里**（D338）。一个 Issue 可能有几个阶段，各由一个 Coordinator 做。界面只提示它正在哪里被做。
- **工作中途不加减 Issue**（D339）。关联只在开工时记，没有加减的接口和工具。漏带了也无所谓。

## Issue

Issue 上只有这些：

| | |
|---|---|
| 编号、标题、描述、附件 | 描述可以空 |
| 来源 | 两种：用户记的，Agent 创建的（D319）。Coordinator 建的、处理 Inbox 之后建的都是 Agent 创建 |
| `status` | `open`、`done`、`dropped`（D325） |
| `planned` | 布尔值：确定要做、准备去做。界面上写「准备做」（D321） |
| 依赖 | Issue 之间的依赖保留（D323） |
| 动态 | 评论；哪个 Coordinator 开始对它工作、什么时候结束了；谁在什么时候关的或重新打开的 |

- **状态只说这件事本身，不说执行走到哪一步。** 界面上看到的是四种：没开工、在做（带着它的 Coordinator，和那个 Coordinator 最要注意的一样）、做完了（`done`）、不做了（`dropped`）。存的只有三种。「关掉了」指这两种之一。
- **「在做」的口径**（D370）：Issue 是 `open`，而且带着它的 Coordinator 里有 `open` 的。已经关掉的 Issue 不显示在做。关联只在开工时记、之后不改，所以一个早就不碰这个 Issue 的 Coordinator 只要还开着，Issue 就显示在做；`ended` 的 Coordinator 被 reopen，它带过的 `open` 的 Issue 也回到在做。这是照下面的准则接受的后果，不为它加解除关联的操作（用户确认过）。
- **Agent 可以不经用户确认把 Issue 标成 `done`**（D326）。`done` 和 `dropped` 都能改回 `open`，用户和 Agent 都能改。要一道关的话写在提示词里，程序不拦。
- **关错了看得见**（D375）：左栏有一个「最近关掉的」折起的组，只放最近 24 小时里关掉的 Issue。
- **不做删除**：Issue 和 Coordinator 都不能删，误建的 Issue 标成 `dropped`。
- **Agent 怎么操作 Issue**（D324、D368、D369、D409）：Router 和 Worker 用同一组 MCP 工具：读、建、关、重新打开、评论 Issue，背后和 CLI 是同一套 Server 逻辑。工具挂在 Coordinator 的 MCP 上，每个 Worker 本来就连着它；不按 role 限制，只有一处例外：建 Issue 时带设备上的文件作附件只给 Worker，isolated 的 Router 不能读设备文件，也就不能附（D419）。Worker 不用会话里的 CLI（D368 改掉了 D324 的这一半）。读、评论、建草稿这一半从 Deck 抽出来先做（D409，`kb/plans/coordinator/issue-access.md`）：Issue 写作 `#123`，Thread 的 entry 改写成 `E:129`；Deck 加关和重新打开。
- **只要在 Issue 上工作，就在 Issue 上写评论交代清楚**（D340）。不管最后做了什么。这是提示词里重点强调的一条，程序不检查。以后别的 Coordinator 接着做同一个 Issue 时，看到的是这些评论，旧的 Thread 不自动送进去。
- **什么时候写，Coordinator 自己判断**（D373）：它判断自己在这个 Issue 上的工作完结了，就写评论交代。不为「什么时候写」另加规则。用户在它写之前就点了 end 的（end 的那一刻所有 session 立刻停掉，Router 没有最后一个回合），Issue 上没有它的评论，只有程序记的那条「这个 Coordinator 已结束」；接着做的人从这一条点过去看它的 Thread。

### 两个旁路的功能

Issue 主表只有上面这些。另外两样东西基于 Issue 的主数据工作，各有自己的表、自己的逻辑、自己的页面，Issue 不知道它们：

- **看板**（D322）：哪个 Issue 在哪一类，是看板自己的数据。
- **Issue 执行会话**（D327、D362）：在 Issue 上直接启动 Agent 会话的那一整套（阶段、plan 审阅、独立验证、To Merge、worktree Issue、主分支持有与排队）。它原来的十种状态是这个模块自己的执行状态。长期留着，不再往里加东西。

## 三栏

| 栏 | 放什么 |
|---|---|
| 左：记录 | Project 的选择；Issue |
| 中：执行 | 顶栏；输入框；等你处理；进行中的 Coordinator；最近结束的（折起） |
| 右：发现 | Bot 的 conversation、Inbox、Routines；统计 |

### 左栏

- **Project 的选择**（D332）：常用的几个直接摆出来，点一下就切，不用下拉。第一格是全部，其余收在「N more」里。每格有名字，第二行是图标加数：等你处理的事（只数 Coordinator 的，Issue 事件另计，2026-12-16）、进行中的 Coordinator、`open` 的 Issue（D396）；有新东西的右上角一个圆点。参考是 Arc 浏览器的 Workspaces。选择写在地址里，直接打开是全部。这一节一直有添加 Project 的入口，选了一个 Project 时有去它的设置页的入口（D371）。
- **Issue**：分三组，正在进行（开工时进了某个 Coordinator 的）、准备做（`planned` 还没开工的）、其余（D398，改了 D375 的「`planned` 的在前，其余按时间」）；最近 24 小时里关掉的一组、全部已结束的一组，都折起（D375）。一个 Issue 一行，只有标题和 Project 或时间，不写在哪个 Coordinator 里、状态怎样（D397）。每行能开工。标题下有筛选框，按标题或 `#编号` 找，包括已关掉的（2026-12-16）。看板的入口（D359）同日去掉，看板在 Signal Box 里。
- 点一个 Issue 在 Deck 里看它的内容，不跳走（D358）：一个抽屉盖在中间栏上面（D394）。

### 中间栏

- **顶栏**（D360，暂定）：右上角是总菜单，不是用户头像（用户 2026-12-10）：一个菜单图标加向下的箭头，看得出能展开；这一排当作 menu bar，以后的快捷入口加在它左边。菜单里是账号、连接、外观、Signal Box 的入口和退出登录；提示词、Agents、设备和 Workbench 都在 Signal Box 里（2026-12-16）。**额度不放在顶栏**（用户 2026-12-10）：额度从来不单独显示，要看就看设备，每台设备的额度在设备页；以后要在 Deck 上看，是一个设备的图标，点开列出每台设备和它的额度，现在不做。
- **输入框**在最上面（D329）。两个模式，用一个开关切换（D342）：
  - **Coordinator**：自己精确地开一个 Coordinator。写一句话，加 0 到多个 Issue，回车（见「开工」）。
  - **Bot**：让 Bot 来安排任何事，直接对它说。和在右栏底部对 Bot 说是同一回事。Project 没有 Bot 时没有这个模式。
  - 另有一个键把写的话记成 Issue（D330）。
- **等你处理**：只收 Coordinator 的：Question 组、挡着工作的 Flag、Router 停下了。原来的第二组「Issue 事件」（D364、D372）2026-12-16 移走：Issue 执行会话里等用户的事在 Signal Box 处理，新版只在菜单的 Signal Box 入口旁写「N 件等你」，搁置的不算。混在一起按等了多久排，等得最久的在上。每条的第二行写是哪个 Coordinator 的，不写细节（D401）。
- **Coordinator**：进行中的一行一个，最近结束的折起。Bot 开的和用户开的在一起，标明是 Bot 开的。

### 右栏

Bot 的各节见 `14-bot.md`「界面上」。

**统计**由程序实时算（D355），三样。第一版只上工作量，另外两样现在没有现成的数据，各自是之后的一步（D378）：

- 工作量：`open` 的 Issue 有多少、其中 `planned` 的多少、进行中的 Coordinator、这周做完的 Issue。
- 花费：这周花了多少，按 Coordinator、Bot 的 Routine 分开。
- git 的事实：默认分支最近的提交、没合并的分支和 worktree、没提交的改动。

**没有健康状态**（D356）：不给 Project 一个灯或一句结论。要 Bot 定期看某一方面，就安排一个 Routine。

### 选了和没选 Project

三栏都有这两种状态，形态可以不同（D331）。下面是画之前的建议，画成的样子见 `../ui/04-deck.md`「选了和没选 Project」：

| | 选了一个 Project | 没选（全部） |
|---|---|---|
| Issue | 如上 | 同样的顺序，不按 Project 分组；每行末尾写 Project |
| 输入框 | 直接写 | 带一个 Project 的选择，选了才能发 |
| 等你处理 | Coordinator 的事，按等了多久排 | 同样，每条带 Project |
| Coordinator | 第二行写「N 个在工作」 | 右边时间下面写 Project（D402） |
| Bot | 这个 Project 的 Bot | Bot 的列表：哪几个 Project 有 Bot、各自近期的活动（D334） |
| Inbox | 这个 Bot 的 | 合在一起，每条带 Project |
| 统计 | 这个 Project 的 | 每个 Project 一行，最要紧的一两样 |

## 开工

- **回车直接开**（D336）：建好 Coordinator、把第一条输入发给 Router、进到工作页。输入框的「选项」默认不展开，里面列出 coordinator.yaml 现在的值，Router 的模型、模式、中途通知和互发消息能只为这一次改，不改就按文件。
- **带上 Issue**：点 Issue 那一行的「开工」，它进到输入框成为一个标签；可以再加别的，可以补一句话，也可以直接回车。已经在做的 Issue 照样能再开工，界面提示它正在哪里被做。
- **Router 收到的第一条输入**（D416，改掉 D337 和 D369 的前半句）：一句让它在带着的 Issue 上工作的话（`#N`），加上用户写的话原样。不附 Issue 的内容，也没有专门的规则：给 Coordinator 的是这个 Project 的上下文，它靠背景和 Issue 工具的说明自己去读、去评论。只带一个 Issue 时 Coordinator 的 `title` 默认取它的标题。
- **回到已有的**：点 Coordinator 那一行。`ended` 的照旧 reopen。

## 导航

- **Deck 的地址是根**（D357）：根是全部，每个 Project 一个地址。它取代三个页面：原来的首页、项目列表、Coordinator 首页。项目内的 Issue 列表页留着（D379 改了 D357 的这一处），现在在 Signal Box 里，按状态筛选和排序在那里。Deck 左栏的标题不再链接过去，找 Issue 用标题下的筛选框（2026-12-16）。
- **Coordinator 的工作页是整页**（D358）：左上角的 Home 回到 Deck，保持进来时选的 Project；不是从 Deck 进来的（点通知、打开收藏的地址），回到这个 Coordinator 所在的 Project（D371）。Home 上显示一个数字，是别的 Coordinator 里等用户处理的事（D361）。
- **人在别处时怎么知道别的 Project 有事**：Deck 上是 Project 那一格的圆点，工作页里是 Home 上的数字，再加推送。
- **Issue 执行会话的入口**（D365）：Deck 上的「开工」只开 Coordinator。在 Issue 上直接启动会话要从菜单进 Signal Box。Deck 的 Issue 点开后不再有去原来 Issue 页的链接（2026-12-16，改掉 D377），有会话或在排队时写一行「会话和排队在 Signal Box 里看」。
- **三栏只有桌面**（D311）。窄屏上打开根地址看到的是 Coordinator 的收件箱和列表，原来的首页在 `/v1`。

## 没定的

- 看板的列和 Issue 的状态、`planned` 怎么对应，改造看板时定。
- Bot 排在什么时候（[独立计划](../../../plans/2026-12-14-bot.md)）。
