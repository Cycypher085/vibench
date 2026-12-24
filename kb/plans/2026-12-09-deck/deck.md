---
created: 2026-12-09
tags:
  - deck
  - coordinator
  - issue
  - ui
---

# Deck：主界面本身

总 plan 在 [index](index.md)。这一期做没有 Bot 也完整的那部分。Bot 在 Deck 上的呈现是 [独立的 Bot 计划](../2026-12-14-bot.md)，这里只给它留位置。

**这份 PRD 同时是界面设计的 brief**：让 Opus 照它画几个版本，用户挑一个（D333）。标着「建议」的不是决定，画的时候可以换做法；「给界面设计」一节列着开放的问题。

## PRD

### 背景

见 [index](index.md)「背景」。和这一期直接相关的现状：

- 管「总览」的页面有四个：首页（轮到你）、项目列表、项目内的 Issue 列表、Coordinator 首页。用户要在它们之间来回。
- 新建 Coordinator 分两步：先选 Project 进到一个空的 Coordinator，再在里面写第一句话。
- Coordinator 和 Issue 没有任何关联。想让 Coordinator 做一个 Issue，要把内容复制过去；做完了 Issue 上没有痕迹。
- Issue 带着十种状态、六种类别和一整套会话的设置，记一个想法显得很重。

### 目标

打开 Vibench 就是 Deck。用户在这一页上看到所有在等自己的事，一步开工，随手记事；Issue 轻到只是一条记录，Coordinator 做了什么会回到 Issue 上。

### 功能与交互

#### 整体

- Deck 是三栏：左边是记录（Project 的选择、Issue），中间是执行（输入框、等你处理、Coordinator），右边是发现（Bot 和统计）。
- 界面上不显示「Deck」这个名字。
- 只有桌面。窄屏上打开根地址看到的还是原来的首页。

#### Project 的选择（左栏上半）

- 常用的几个 Project 直接摆出来，点一下就切，不用下拉。第一格是「全部」，其余的收在「N more」里，点了展开。
- 每格有 Project 的名字和一行数，比如等你处理的事有几件。有新东西的格子右上角一个圆点。选中的那格看得出来。
- 参考：Arc 浏览器的 Workspaces。
- 选择写在地址里：根地址是全部，每个 Project 有自己的地址。浏览器的后退和收藏照常工作。直接打开 Vibench 是全部，不记上一次选的。
- 这一节一直有添加 Project 的入口；选了一个 Project 时，有去它的设置页的入口（D371）。原来这两个入口在项目列表上，项目列表被 Deck 取代了。
- 一个 Project 都没有时，三栏的其余部分说明要先有 Project。

#### Issue（左栏下半）

- 列出 `open` 的 Issue，分三组（D398，画界面时改的）：正在进行（开工时进了某个 Coordinator 的）、准备做、其余（按时间）。`done` 和 `dropped` 的折成一行，点了展开。
- **最近关掉的**（D375）：另有一个折起的组，只放最近 24 小时里关掉的 Issue（`done` 或 `dropped`，不管是用户还是 Agent 关的）。Agent 不经确认就能关 Issue，关错了在这里看得到，能直接重新打开。过了 24 小时的只在上面那一行里。
- 一个 Issue 一行，只写标题，和 Project（没选 Project 时）或时间（D397，画界面时改的）。在不在做看它在哪一组；是哪几个 Coordinator 在做、它们此刻怎样（等你、停下了、在工作、空闲），在打开的 Issue 里看，在几个 Coordinator 里同时做的都列出来。等你的事在中间栏的「等你处理」里。
- 「在做」的口径（D370）：Issue 是 `open`，而且带着它的 Coordinator 里有 `open` 的。已经关掉的 Issue 不显示在做，曾在哪些 Coordinator 里做过看动态。关联只在开工时记、之后不改，所以一个早就不碰这个 Issue 的 Coordinator 只要还开着，Issue 就显示在做；这是照「弱关联、零约束」接受的后果，不为它加解除关联的操作。
- 每行能做的事：开工（见「开工」）；标上或去掉「准备做」。
- 点一个 Issue，在 Deck 里看它的内容，不跳到别的页面：标题、描述、附件、来源（用户记的，或哪个 Coordinator、哪个 Bot 建的）、依赖、动态。在这里能改标题和描述、写评论、关掉（做完了或不做了）、重新打开。建议：附件和依赖也在这里加减。
- 动态按时间列着：评论；哪个 Coordinator 在什么时候开始对它工作，能点过去；谁在什么时候关的或重新打开的。
- 这一节的头部有看板的入口，选了 Project 时才有，点了去看板自己的页面。
- **这一节的标题能点，去这个 Project 原来的 Issue 列表页**（D379），选了 Project 时才能点。那一页有搜索（标题、`#N`）、筛选和排序，原样留着。Deck 的左栏自己不做搜索和筛选，免得左栏变复杂。
- 带着会话的 Issue（在 Issue 上直接启动过 Agent 的）和别的一样列着。
- **每个 Issue 点开之后都有一个入口去它原来的 Issue 页**（D377），没启动过会话的也有。在那里才能看会话、直接启动会话。入口在打开的 Issue 里，不在列表的行上。
- 没有 Issue 时，写一句说明可以在中间的输入框里记一个。

#### 顶栏（中间栏最上面）

- 放在这里是暂定的（D360）。
- 右边是总菜单，不是用户头像（D405，画界面时改的）：内容是现在头像的那个菜单（连接、外观、账号、提示词、Agents、设备），去掉「项目」，加上 Workbench 的入口。这一排以后放别的快捷入口。
- 不显示额度（D404）：要看就看设备。
- 连接出问题时照 Coordinator 页面现在的做法，窗口顶端一条细线。

#### 输入框（中间栏，顶栏下面）

- 写一句话，回车，就开出一个 Coordinator 并进到它的工作页（见「开工」）。
- 另有一个键把写的话记成一个 Issue：第一行是标题，其余是描述；记下之后留在 Deck，左栏马上多出这一条。
- 输入框里可以带 0 到多个 Issue，显示成标签，能逐个拿掉。
- 能带附件（拖进来或粘贴），和 Coordinator 工作页的输入框一样。
- 有一个默认收着的「选项」：Router 和 Worker 用的模型、Router 的模式、实验功能。不展开就用默认值。
- 没选 Project 时，输入框里带一个 Project 的选择，选了才能发。
- 以后 Bot 那一期会在这里加一个开关，切到「对 Bot 说」。这一期没有这个开关。

#### 开工

- **写一句话开**：回车之后，Coordinator 建好，这句话已经交给 Router，页面进到工作页。中间不经过空的 Coordinator。
- **挑 Issue 开**：点 Issue 那一行的「开工」，它进到输入框成为一个标签。可以再点别的 Issue 加进来，可以补一句话，也可以直接回车。
- **Router 收到什么**（D416，改掉 D337 和 D369 的前半句）：就是一句话，让它在带着的 Issue 上工作（`#N`），加上用户写的话原样。不附 Issue 的内容，没有专门的规则：Router 和 Worker 靠背景和 Issue 工具的说明自己去读、去评论（[issue-access](../coordinator/issue-access.md)）。
- **用户在 Thread 上看到什么**：带着的 Issue 显示成标签；那句固定的话怎么显示，做这一期时定。
- **Coordinator 的名字**：只带一个 Issue 时，取这个 Issue 的标题，太长就截断。
- **已经在做的 Issue 照样能再开工**。界面提示一句它正在哪个 Coordinator 里被做，不拦。
- **开工之后**，每个带着的 Issue 的动态里多一条：哪个 Coordinator 在什么时候开始对它工作。
- **开不了时**（设备上没有 Claude、Claude 被暂停、Project 不在这台机器上），原因显示在输入框下面，写的话和带的 Issue 都还在。
- **工作中途不能给 Coordinator 加减 Issue**。关联只在开工时记。

#### 等你处理（中间栏）

- 列出要用户动手的事，分两组（D372，用户定的）：
  - Coordinator 的：一组 Question、挡着工作的 Flag、Router 停下了。
  - **「Issue 事件」**：Issue 执行会话里所有等用户的事（提问、plan 审阅、验证结论、可以合并、出错、等额度等，现有的关注原因都算，搁置的不算）。
- 两组不混在一起。没有 Issue 执行会话的事时，不显示分组，也不显示两个标题，就是一份 Coordinator 的列表。Coordinator 那一组的标题叫什么留给界面设计。
- 每条写着是什么、来自哪个 Coordinator 或 Issue、等了多久。没选 Project 时每条带 Project。
- 每一组里面，各种条目混在一起，按等了多久排，不按种类、也不按 Coordinator 分组。等得最久的在上（画界面时按建议定的，`ui/04-deck.md`）。
- 点一条直达：Question 进到工作页并打开那一组的答题面板；Flag 进到工作页并定位到它；Router 停下了进到工作页停下的那一块；Issue 执行会话的事去它原来的页面。
- 在 Deck 上不能直接回答 Question，点进去答。
- 没有时写「没有在等你的事」。

#### Coordinator（中间栏）

- 进行中的一行一个，最近有活动的在上。每行：最要注意的一样的图标（等你、停下了、在工作、空闲，图标的含义照 `kb/docs/coordinator/ui/00-layout.md`「状态图标」）、名字、有几个 Worker 在工作、等你的事有几件或「Router 停下了」、最近一次活动在多久以前。带着 Issue 的写出是哪几个。
- 最近结束的折成一行，点了展开；结束的能重新打开。
- 点一行进到它的工作页。工作页是整页。
- 一个都没有时，写一句说明在上面的输入框里写一句话就能开始。

#### 统计（右栏）

定下的是三样（D355），**第一版只上工作量**（D378），花费和 git 的事实各自是之后的一步：

- 工作量：`open` 的 Issue 有多少、其中准备做的多少、进行中的 Coordinator、这周做完的 Issue。
- 花费：这周花了多少。有了 Bot 之后分成两类：Coordinator 的，Bot 的 Routine 的。
- git 的事实：默认分支最近的提交、没合并的分支和 worktree、没提交的改动。

只有工作量是现在就算得出来的，花费和 git 的事实要先加数据的通道（见 Tech Design「风险与待定」），所以放到后面。

Bot 做出来之前，右栏只有统计，没有「打开 Bot」的入口。

#### 选了和没选 Project

三栏都有这两种状态，形态可以不同。下面是建议：

| | 选了一个 Project | 没选（全部） |
|---|---|---|
| Issue | 如上 | 同样的顺序，不按 Project 分组；每行末尾写 Project |
| 输入框 | 直接写 | 带一个 Project 的选择，选了才能发 |
| 等你处理 | Coordinator 的一组、「Issue 事件」一组，各自按等了多久排 | 同样，每条带 Project |
| Coordinator | 如上 | 每行加上 Project |
| 统计 | 这个 Project 的工作量 | 每个 Project 一行，最要紧的一两样；点一行就是选中它 |

#### Coordinator 的工作页

- 左上角的 Home 回到 Deck，保持进来时选的 Project。不是从 Deck 进来的（点通知、打开收藏的地址），回到这个 Coordinator 所在的 Project（D371）。
- Home 上显示一个数字：别的 Coordinator 里等用户处理的事有几件，不分 Project。没有就不显示。
- 「新建后空的」那个页面不再是开工的必经一步。

#### Agent 和 Issue

- Coordinator 的 Router 和 Worker 都能建 Issue、关 Issue（做完了或不做了）、重新打开、写评论，不需要用户确认。
- 它们建的 Issue，来源写着是哪个 Coordinator 建的。新建的 Issue 不自动算进这个 Coordinator 在做的事里。
- Coordinator 结束时，程序不改它带着的 Issue 的状态。Issue 没被关就还是 `open`。
- **只要在一个 Issue 上工作，就在这个 Issue 上写评论交代清楚**：做了什么、停在哪。不管最后有没有做完。这是提示词里重点强调的一条，程序不检查。
- **什么时候写，Coordinator 自己判断**（D373）：它判断自己在这个 Issue 上的工作完结了，就写评论。不为「什么时候写」另加规则。
- **Coordinator 结束时，程序在它带着的每个 Issue 的动态里记一条「这个 Coordinator 已结束」**（D373），能点过去。用户在 Coordinator 写评论之前就点了 end 的，Issue 上至少有这一条。重新打开这个 Coordinator 时，再记一条它开始工作。
- 以后别的 Coordinator 接着做同一个 Issue 时，它看到的是 Issue 的评论和动态，之前那个 Coordinator 的对话过程不自动带过来。

#### 出错和加载

- 三栏各自读取，一栏读不到只影响这一栏，写明没读到、能重试。
- 页面开着时别处的变化（Issue 被 Agent 关了、Coordinator 有了新的 Question）自己出现，不用刷新。

### 给界面设计

**画完了**（2026-12-10，`kb/docs/coordinator/brainstorm-14.md`）：用户选了 A，画成的样子在 `kb/docs/coordinator/ui/04-deck.md`，下面十问各自怎么回答的在它的「PRD『给界面设计』的回答」。上面几处按画界面时的决定改了（标着 D394 起的编号）。另有一个信号楼主题（`kb/docs/coordinator/ui/04-deck-signal.md`，D406），内容和交互一样，只有样子不同；用哪个、要不要做成能切换的，开工前定。

**要画的**：选了一个 Project 的 Deck；没选的 Deck；Issue 在 Deck 里打开的样子；输入框带着 Issue 标签、「选项」展开的样子；各栏的空状态；右栏给 Bot 留的位置（见 [独立的 Bot 计划](../2026-12-14-bot.md)）。

**开放的问题**：

1. 设计语言。参考图用格子和底色；Coordinator 的工作页是「不用卡片、只用一横一竖的线分区、靠文字灰度和缩进分层」（`kb/docs/coordinator/ui/00-layout.md`）。Deck 和工作页要像一个产品，取哪一边或怎么调和。
2. Issue 在 Deck 里打开时放在哪：占中间栏，盖在上面，还是左栏展开。
3. 两种状态下各栏怎么变，上面的表只是建议。
4. 「记成 Issue」用哪个键、怎么让人知道有这个键。
5. 没选 Project 时输入框里怎么选 Project。
6. 额度（Claude 的 5 小时和 7 天剩余）显示在哪。开工之前用户会想看一眼。
7. 一个 Issue 同时在几个 Coordinator 里时那一行怎么写。「在做」这个说法本身也可以换：它是从开工时的关联推出来的，不保证那个 Coordinator 此刻还在碰这个 Issue。
8. 「常用的几个 Project」怎么定：按最近的活动自动排，还是用户钉住。
9. 「等你处理」是等得最久的在上，还是最新的在上。
10. 桌面的最小宽度，三栏能不能像工作页那样收起。

**不参考的**：`apps/web` 现有页面的样式，和 Coordinator 早先几版的设计稿（见 `kb/docs/coordinator/AGENTS.md`）。

### 不做的事

- Bot 的任何部分，包括输入框上的开关和右栏的 conversation、Inbox、Routines。
- 手机。
- 工作中途给 Coordinator 加减 Issue。
- 在 Deck 上直接回答 Question。
- 在 Deck 上直接启动 Issue 的会话。
- 看板和 Issue 执行会话的解耦（[issue-decoupling](issue-decoupling.md)）。
- 解除一个 Issue 和 Coordinator 的关联。
- 左栏里搜索和筛选 Issue。要找就点 Issue 一节的标题，去原来的 Issue 列表页。
- 统计里的花费和 git 的事实（第一版只有工作量，D378）。
- 删除 Issue、删除 Coordinator。误建的 Issue 标成 `dropped`。
- Project 的健康状态；CI 和测试结果的统计。
- 限制一个 Issue 同时只能在一个 Coordinator 里。

### 验收标准

1. 打开根地址是 Deck。点 Project 的一格，三栏只剩这个 Project 的内容，地址变了；浏览器后退回到全部。
2. 在输入框里写一句话回车，进到工作页时 Router 已经收到这句话。
3. 点一个 Issue 的「开工」再回车，Router 收到让它在这个 Issue 上工作的一句话，自己用 Issue 工具读到它的内容和评论；Thread 上有 Issue 的标签；Coordinator 的名字是这个 Issue 的标题；Issue 的动态里多了一条「某个 Coordinator 开始对它工作」，能点过去。
4. 对一个已经在做的 Issue 再开工，能开出第二个 Coordinator，界面提示过它正在被做；打开这个 Issue，「在做」里列出两个 Coordinator。
5. 写一句话按「记成 Issue」的键，左栏多出一条，页面没有离开 Deck。
6. Coordinator 关掉一个 Issue、新建一个 Issue，都没有弹出确认；Deck 上不刷新就看得到。它在 Issue 上写的评论出现在动态里。（它会不会写，靠提示词，对着真实的 claude 走查，不算程序的验收。）
7. 用户把 Agent 关掉的 Issue 重新打开，它回到 `open` 的列表里。
8. Coordinator 结束之后，它带着而没有被关的 Issue 还是 `open`；它带着的每个 Issue 的动态里多了一条「这个 Coordinator 已结束」，能点过去。
9. 「等你处理」里点一组 Question，进到工作页，那一组的答题面板开着。
10. 一个带着会话、在等用户审阅 plan 的 Issue 出现在「等你处理」的「Issue 事件」一组里，点了去它原来的页面；没有这样的事时，「等你处理」里没有分组的标题。
11. 在一个 Coordinator 的工作页里，另一个 Coordinator 提了 Question，Home 上的数字加一。
12. 没选 Project 时不选 Project 发不出去；选了之后开出来的 Coordinator 在那个 Project 里。
13. 开工被拒绝时，原因显示在输入框下面，写的话和带的 Issue 还在。
14. 给一个没开工的 Issue 标上「准备做」，它从「其余」挪到「准备做」一组；去掉之后回到「其余」里按时间的位置。开工之后它在「正在进行」一组。
15. 在 Deck 里点开一个 Issue，不离开 Deck 就能改标题和描述、写评论、关掉、重新打开；动态里看得到这些改动。
16. 一个已经关掉的 Issue，带着它的 Coordinator 还开着，它不显示在做。
17. 选了 Project 时 Issue 一节的头部有看板的入口，没选时没有。添加 Project 的入口一直在；选了 Project 时有去它的设置页的入口。
18. 展开输入框的「选项」换一个模型再开工，新建的 Coordinator 用的是换过的模型。
19. 只带一个 Issue、不写话就回车，能开出 Coordinator，Router 收到那句固定的话和 Issue 的内容。
20. 展开「最近结束的」，重新打开其中一个，它回到进行中的列表里。
21. 一个带着会话的 Issue 出了错，它出现在「Issue 事件」一组里；搁置的不出现。
22. 不是从 Deck 进到一个 Coordinator 的工作页，点 Home 回到它所在的 Project。
23. 统计里工作量的四个数和列表对得上；没选 Project 时每个 Project 一行，点一行就选中它。
24. 窄屏上打开根地址，看到的是原来的首页。
25. 在 Deck 里点开一个从没启动过会话的 Issue，有入口去它原来的 Issue 页，在那里能启动会话。
26. 选了 Project 时点 Issue 一节的标题，到这个 Project 的 Issue 列表页，在那里能按标题搜索；没选 Project 时标题不能点。
27. Coordinator 关掉一个 Issue，它出现在「最近关掉的」里，在那里能重新打开；关掉超过 24 小时的不在这一组里。

## Tech Design

### 方案

Deck 是一个新页面，取代三个现有的页面（首页、项目列表、Coordinator 首页）；项目内的 Issue 列表页留着，从左栏 Issue 一节的标题进（D379）。数据上加三样：Issue 和 Coordinator 的关系、Issue 上的「准备做」标记、Issue 动态里的三种新记录（Coordinator 开始工作、Coordinator 结束了、谁关的或重新打开的）。Agent 一侧的 Issue 工具（读、评论、建草稿）已经抽到 [issue-access](../coordinator/issue-access.md) 先做（D409），这一期在那组工具上加改状态，CLI 不改。

关键决策（跨期的在 [index](index.md) 的 K1 到 K8）：

- **关系表在 Server，不在 Coordinator 包里**（K6）。开工的接口收下 Issue 的列表，在同一个事务里建 Coordinator、写关系、写 Issue 的动态。
- **开工发给 Router 的是一句话**（D416，改掉 D337 和 D369 的前半句）：让它在带着的 Issue 上工作（`#N`），加上用户写的话原样。不附 Issue 的内容、不分开存；它自己用 Issue 工具读。那句话的文字放 `packages/prompts`。
- **Issue 工具由 Server 这一侧提供，Router 和 Worker 用同一组**（D368）。读、评论、建草稿、包的口子、背景在 [issue-access](../coordinator/issue-access.md)（D409、D410）；这一期加改状态（`done`、`dropped`、`open`）一个工具，并把建 Issue 的规矩放开到 D326。
- **「Coordinator 已结束」那条动态由 Server 写**（D373）：结束的接口在包的 `end()` 成功之后，给关系表里这个 Coordinator 的每个 Issue 记一条。重新打开时同样记一条开始工作。包不知道这件事（K6）。
- **「在做」不存**。读 Issue 时从关系表和 Coordinator 的状态现算，口径见 D370。
- **Deck 上的「等你处理」是两个来源、两组**（D372）：Coordinator 的（现在 Coordinator 首页用的那份数据）和 Issue 执行会话的（现在首页「轮到你」用的那份）。界面上分开显示，所以不用把两份排成一个顺序，Deck 分别读。

### 数据变动

- **新表：Issue 和 Coordinator 的关系。** 每行一个 Issue、一个 Coordinator、记下的时间。没有唯一性之外的约束：同一个 Issue 可以在几个 `open` 的 Coordinator 里。只在开工时写，之后不改、不删。
- **Issue 加一列 `planned`**，布尔，默认假。
- **Issue 的来源**：用户，或 Agent。Agent 创建的记下是哪个 Coordinator（以后还有 Bot）。现在 Issue 表上没有来源的列，谁建的记在 `created` 那条动态的 `by` 里（`packages/http` 的 `IssueCreator`），已经有两种：命令行客户端，Issue 执行会话里的 Agent。新的在它上面加一种 Coordinator，不另起一套；要不要成一列实现时定。
- **Issue 的动态加三种记录**：Coordinator 开始对它工作（带 Coordinator 的 ID，开工和重新打开时记）；Coordinator 结束了（带 ID，每次 end 时记，D373）；状态改动（谁、改成什么）。
- **Issue 的状态**：这一期如果排在解耦之前，表里的状态不动，三个值靠映射得到（见 [index](index.md)「各期之间的依赖」）；排在之后就直接是三个值。
- 旧数据不用迁移：已有的 Coordinator 没有关系行，已有的 Issue `planned` 为假。

### 接口变动

- **Web 和 Server 之间**（要加 `API_VERSION`，结构在 `packages/http` 声明）：
  - Deck 的读取：Project 的列表和每个的计数；Issue 的列表（三个状态、`planned`、在哪些 Coordinator 里）；等你处理；Coordinator 的列表；统计。可以不选 Project。
  - 开工：一句话（可以空）、0 到多个 Issue、Project、可选的模型和高级选项；返回新建的 Coordinator。取代现在「先建空的再发第一句话」的两步，原来的两步接口去留在实现时定。
  - Issue：读一个（含动态和关联的 Coordinator）、建、改标题和描述、改状态、改 `planned`、评论。
  - 推送：Issue 变了、关系多了一行，开着的 Deck 要知道。
- **Router 和 Worker 的 Issue 工具**：读、评论、建草稿见 [issue-access](../coordinator/issue-access.md)；这一期加一个改状态的工具（`done`、`dropped`、`open`），返回里带下一步的提示（D280 的做法）。两边是同一组，不按 role 限制（D368，用户定的）。Worker 不用会话里的 CLI（D368）。
- **发给 Agent 的文字**（`packages/prompts`，改之前读 `kb/docs/agent-messages.md`）：开工时那句固定的话；改状态工具的说明（什么时候关）。背景和其余工具的说明在 issue-access。

### 风险与待定

下面标着「核实过」的是 2026-12-09 对着代码查的（Neon 的 review 提出、主会话逐条核对），开工时代码可能已经变了，再查一遍。

- **Coordinator 的 Worker 会话里 CLI 用不了、包接 host 工具的口子不够、提示词放哪**（2026-12-09 核实过的三条）：都在 [issue-access](../coordinator/issue-access.md) 里解决（host 工具和 host 背景两个口子，D417）。
- **一步开工要改包的 `create()`**（核实过）。它现在自己开事务、不收名字、只接受 `isolated`；`POST /api/coordinators` 只收 Project 和 provider；Server 建之前还有一轮异步的设备检查。做法是先检查，过了再在一个事务里建 Coordinator、写关系、写动态、送第一句话。
- **花费没有现成的数**（核实过）。Server 的库、会话包的表、Coordinator 包的表里都没有花费。它只在设备库的原生事件里（`pnpm coordinator:inspect` 就是从那里读的），Codex 不报花费。要加一条把每回合的花费从设备带到 Server 的数据，并定 Codex 和订阅账号显示什么。
- **git 的事实要加协议**（核实过）。`project.status` 只回当前分支、HEAD、没提交的改动数和指定分支的 HEAD；`projects` 表没有默认分支；没有命令能列出没合并的分支和全部 worktree。没选 Project 时要查每个 Project 的仓库，设备离线就读不到，界面要有这种状态。
- **所以统计第一版只上工作量**（D378，用户定的）。上面两条是之后加花费、加 git 的事实时要做的。
- **「等你处理」两个来源现在的样子不一样**（核实过）。Coordinator 那份每个 Coordinator 截到 20 条、等得最久的在上（`apps/server/src/domain/coordinator-views.ts`）；旧首页的「轮到你」是 Web 从 `GET /api/workbench` 的数据算出来的、最新的在上。
- **Deck 排在解耦之前时，关一个带着活动会话的 Issue 会怎样。** 现在结束 Issue 的那条路（`apps/server/src/domain/sessions/lifecycle.ts` 的 `finishIssueEnd`）会停掉它所有的会话、清掉关注（核实过）。Coordinator 或用户在 Deck 上关 Issue 走不走这条路，开工时列出各种情况问用户；`issue-decoupling.md` 定的方向是 Issue 被关不反过来结束会话。
- **「在做」现算的代价。** Issue 列表每行都要查关系和 Coordinator 的状态，Issue 多了之后要看读取的做法。
- **两步的新建接口去掉会不会影响别的调用方**（命令行客户端、e2e）。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

按 2026-12-13 一期完成时的 master（`c27d535e`，API 108）实施。上面的风险是 12 月 9 日的调查，下表给出变化。以 [K1–K8](index.md)、[解耦第 7、8、11 节](issue-decoupling.md) 和 [工作页主题 A](../../docs/coordinator/ui/04-deck.md) 为准。只做 A，保留工作页已有的浅深色，不做主题切换、手机 Deck、Bot（包括占位框）、花费、git 统计或删除。

| 从哪里查 | 108 现在的行为 | 109 接手的地方 |
|---|---|---|
| `apps/web/src/app/{paths.ts,routes.tsx}`、`HomePage` | 根地址用 `useWorkbench` 读 `GET /api/workbench`，另读 Project、设备。桌面 `/workbench` 也用这一份，带 Issue 和 plan 的子路由 | 根地址按宽度分流。保留窄屏首页和独立 Workbench 全部入口、筛选和快捷操作 |
| `/projects` 的 `ProjectsPage` | `useProjects` 取 `/api/projects` 的摘要（含类别数、最近建 Issue 的时间和活动），用 `projectGlances` 从工作台取卡片。本页有 `AddProjectForm` | 桌面换成格子，提取添加表单。这里没有现成的单 Project 设置页和修改接口，见 P3 |
| `/projects/:projectId` 的 `ProjectPage` | `useProject/useIssues/useCategories`，标题、`#N`、状态参数、筛选和排序。看板在其下的 `board`，详情是 `/issues/:issueId` | 三条路保留。左栏标题、看板、抽屉分别链接过去，不占用列表的 URL |
| `/coordinators` 的 `CoordinatorsPage` | `useCoordinatorList`、Project、设备和 provider 状态，创建后带 `fromHome` 进工作页，另有手机收件箱 | 桌面入口并入 Deck，窄屏原样。`CoordinatorPage → CoordinatorWorkPage → LeftColumn` 的 Home 现回 `paths.coordinators`，桌面改为带来源和全局计数的 Home。保留 `use-mobile-work.ts` 的返回逻辑 |
| `apps/server/src/domain/coordinator-views.ts` | `coordinatorSummary` 取需干预的 Router、按 `askedEntry` 合的未答 Question、阻塞 Flag。`attentionCount` 是总数，`attention` 按种类拼接后每个 Coordinator 最多 20 条，列表按最后一条 entry（没有用创建时间） | 提取截断前的集合，跨 Coordinator 排序。旧首页仍收原来的摘要 |
| `issue-views/workbench.ts` 和 Web 的 `waitingCards/tabCards/tabOf` | Server 按显示状态取卡，已结束只看 Issue 结束后 14 天。Web 排除草稿、执行结束和搁置，按 `run.attention` 取「轮到你」，新在前 | 提取同一资格和关注发生时间，Deck 单独读、老在前。不能按 Issue 仍开着过滤，也不能用这 14 天的数据算所有已关 Issue |
| `apps/server/src/http/app.ts`、`domain/coordinators.ts`、`packages/coordinator/src/commands.ts` | `POST /api/coordinators` 严格收 `projectId/provider?/routerMode?`，返回 201 详情，另发 `/:id/messages`。Service 已能接 choices，包已支持 `isolated/in-project`、`features`，但 `create` 自开事务、标题为空。`say` 已能传事务、绑定附件 | Deck 新增一步接口。保留空建和续发给窄屏、工作页、`coordinator-smoke`、`coordinator-bench.ts` 和旧测试。CLI 没走这条创建路径 |
| `issues/`、`issue-sessions/`、`issue-views/`、`kanban/` | `issues.state/endedAt/planned`、revision、自己的动态和跟随看板已存在。原 `POST /api/projects/:projectId/issues` 和 Coordinator 的 `create_issue` 都建带执行配置的草稿。`runs.ts` 的快照内连接执行行，旧编辑和启动也假定有行 | 新增只写 Issue 的路径，补齐旧路径的读写，不重加列。旧 HTTP 继续返回嵌套的 `run.*` |
| `domain/coordinator-issues.ts`、[issue-access](../coordinator/issue-access.md) | 两种角色已有列、读、读文件、评论、建草稿。创建者已在 `created.by` 的 `IssueCreator` 里。工具和 `/agent/v1` 都读十种执行状态 | 来源沿用。Coordinator 工具改成三态，加改状态，放开建 Issue。命令行、Issue 会话和执行页面继续用执行状态 |

### 逻辑变动

#### 1. 用户已选（2026-12-13）：P1–P15 全按推荐

用户已确认下表全部 15 项推荐，实施和验收按推荐列执行，备选列仅留作记录。U 编号沿用一期，U1–U13 的执行规则不变（U2 撤排队）。

| 编号和问题 | 推荐（全部已选） | 备选 |
|---|---|---|
| P1 带 Issue 的第一条在 Thread 上怎么显示 | 标签下单列自动加的那句话，标「系统附加」，用户原文另起一段。没有原文只显示标签和附加句 | 默认只见标签和原文，展开标签看附加句。两种都能核对实际发送内容 |
| P2 验收 2 的「收到」以什么为界 | 第一条已持久交给 Router 队列就进工作页，显示待处理或失败，实机再查收到 | 工作页等首批实际接收才显示「已送达」，跳转也等接收，超时先给已建工作页链接。两种都只建一次 |
| P3 齿轮落到哪里 | 独立的项目设置页，列名称、设备、目录，链接现有设备管理和看板配置，只放已有能力 | 若需可改，首版加项目改名，先定重名和校验，对应补写接口与刷新。不直接搬目录或改设备 |
| P4 常用、圆点 | 按 Issue、Coordinator 最近活动取前五，同时间按 ID。点代表自上次看该 Project 后有新活动，按主机、用户在本机记已看时间，首次不标 | 用户在本机钉住，其余收起。点只标新出现的待处理项 |
| P5 桌面宽度和折叠 | 沿用工作页桌面断点。放不下两侧各 300 和中间 696 时先收右再收左，留可展开的窄条，展开覆盖内容。左栏始终可手动收起 | 另定三栏最小宽度，以下用旧首页。只收左栏，右栏常驻。均需验断点和抽屉 |
| P6 全部视图加标签、换 Project、记事 | 首个标签带出明确可见的目标 Project，跨项目给出移除旧标签再换的提示。带标签时禁用记事并说明原因，不把标签悄悄丢掉 | 先手选目标才可加标签，允许只把输入的文字和附件另记，原标签保留 |
| P7 只有附件能否开工，抽屉如何保存 | 沿用工作页允许只发附件。记事必须有首行。抽屉显式保存或取消文本，附件和依赖可增减 | 无标签时必须有文字。抽屉失焦保存，附件和依赖首版只读并指向原页 |
| P8 最近结束、本周和准备做 | Coordinator 取近 7 天。本周按主机本地周一零时起，当前 `done` 且本周关才算。准备做数含在做且仍标记的 | 最近结束取最后 20 个，周界用浏览器时区，准备做数只数同名组 |
| P9 画稿的 `notify_router` 没有工具实现 | 若要可用开关，单列前置任务，先定默认值、通知何时进入 Router，按实验设计实现并验证后再接开关 | 同意推迟实验时托盘明确标「尚未开放」，不发参数，验收注明差异。不能接一个无效果的开关 |
| P10 U1 草稿、U2 排队、已失败的排队，被关时如何提醒 | 下拉前写明草稿要先重开才能启动、正在排队会撤掉哪一项、已失败不变。关后看动态 | 只在成功后就实际撤掉的项显示提示，保留动态 |
| P11 U3–U6 工作、等人、空闲释放、等额度 | 按现场提示「只关 Issue，执行仍会继续」或「仍等你处理」「到时仍会继续」，关后抽屉和原页都显示谁何时关，链接原页 | 抽屉统一一句说明并给原页链接，详细原因只在原页。两种都不打断、不唤醒、不清关注 |
| P12 U7–U9 待验收、待合并、占主分支 | 分别提示仍须验收、合并或释放，显示能处理的入口 | 在抽屉合成一条「执行还没结束」，细节留原页。执行结果不覆盖外部决定 |
| P13 U10–U13 已结束再开、改关法、只结束或重开执行 | 在旧页解释「重新打开执行」和「重新打开 Issue」的差别，动态写清对象 | 旧操作名保留，旁边加结果说明。Deck 的重开始终只动 Issue |
| P14 原桌面创建页的 Router Provider 放哪 | 在「选项」的 Router 模型旁保留「Claude 订阅 / Claude API」选择，跟随项目显示可用性 | 在同一托盘的 Router 模式旁单列。两种都保留旧能力、默认订阅和错误提示，不在工作页切换已开会话 |
| P15 若 P4 按最近活动排序，单独一条评论算不算活动 | 算。取 Issue 的创建、更新、评论及 Coordinator 的创建和 Thread 新条目，评论也能使项目提前并点亮圆点 | 只取 Issue 创建、更新和 Coordinator 创建、Thread 新条目。单独评论只刷新详情，不改顺序或圆点。若 P4 选钉住，仍按新待处理项打点 |

#### 2. Server 的写入边界

- 由 Server 新建 `deck/` 组合读取和开工服务，关系、使用者和事务编排归它。`issues/` 管 Issue 本身、附件、评论和自己的动态，`issue-sessions/` 管执行和准入，`kanban/` 订阅变化。Coordinator 包只新增通用事务、标题能力。设备、会话包、协议、CLI 都不接 Deck。原来的 Coordinator 即使 Thread 里有 `#N` 也不推断关系。
- 新表 `coordinator_issues(coordinatorId, issueId, createdAt, position, firstSeq, prefixEnd, userTextStart)`，联合主键前两列，反向索引 `(issueId, coordinatorId)`，按 position 还原选择顺序。按现有 ID 类型引用双方，不级联删除。一个请求中重复 ID 拒绝，项目内用 ID 校验、用项目内编号展示。没有「一个 open」唯一索引、锁或解绑写入口。只有开工插入。跨项目移动、导出导入和开发搬库脚本先查引用，不让历史链接误指目标项目同号 Issue，迁不走的关系明确报告，不能静默丢行。
- 沿用 `planned`（默认 false），开工、end、换状态均不改。沿用 `created.by`，缺省为用户，已有客户端、执行会话 Agent、Coordinator（含当时标题、会话、Worker 或 Router）分别呈现。动态作者从登录身份或 host 工具上下文取，不能让请求指定。标题快照不随改名变，跳转认 ID。
- 新增三种 Issue 自己的活动，统一 `recordOwnActivity` 分配位置、统一时间和提交后推送。`coordinator_started`（开工、reopen）、`coordinator_ended`（每次 end）都带 Coordinator ID、当时标题，开始记录区分首次和重开。`state_changed {from,to,by}` 只用于外部实际变化，区分用户和 Coordinator 作者。给 `closeIssue/reopenIssue` 加外部来源分支，在原写动态的位置二选一。相同状态幂等，不刷新关闭时间和 24 小时窗口。`done ↔ dropped` 也是状态变化，按一期更新结束时间。重开清 `endedAt`。
- 另起状态记录的理由是旧 `accepted` 可能只是进入 To Merge，`cancelled` 可能只取消执行，清会话还有 `clearLifecycleActivities`。保留旧作者、旧动态及执行专属路径。抽屉把确实关、开的旧 Issue 自身记录译成相应动作，排除中间阶段和纯执行记录，来源缺失如实显示。外部变化、开始和结束不随清会话消失。更新 schema、活动枚举、序列化、旧时间线和未知种类降级，评论按原位置合流，勿重复拼接。
- `POST /api/deck/issues` 收 `projectId,title,description,attachments?`。抽出 `createIssue` 共用路径，事务内分配编号、写 open、初始 revision、来源、附件和创建动态，照常跟随看板进 Backlog。完成后发 `refreshed` 构造完整推送（`created` 监听本身跳过快照）。用户记事和 MCP 新建都不写 `issue_runs`、不检查可否启动 Agent、不关联 Coordinator。旧建草稿仍在同一事务追加执行设置。
- `PATCH /api/deck/issues/:id` 收 `expectedUpdatedAt` 和标题、描述、附件 ID、依赖 ID 的非空子集，未给的保持不变。检查非空标题、已有文件和上传者归属，复用 `bindAttachments/replaceDependencies` 的同项目、防环规则。一次实际修改一条 `edited.changes`、一次 `issueChanged('edited')`。`PUT …/:id/planned` 收目标布尔和同一版本条件，实变才更新 revision 和更新时间，不移动看板。`PUT …/:id/state` 收三态和版本条件，走下节。过期返回 409，展示新值并保留未存输入。评论用已有 `POST /api/issues/:id/comments`，沿用 `checkComment` 和作者、长度、原文规则。各写入返回 ID 和已提交结果，详情以重读为准。
- 迁移遵守 `apps/server/AGENTS.md`「迁移」。在本任务临时目录用完整 schema 副本生成并审 SQL，只把核过的新表、索引、下节的启动版本列和迁移元数据带回。无旧关系回填、不改已有执行行。空库、108 副本各走一次启动迁移、再启动、行数和外键检查、恢复备份演练。禁用 live 库。

#### 3. 轻 Issue 和外部关 Issue

**兼容读取**。`runs.ts` 的 `snapshots` 从 Issue 和 revision 出发左连执行，空行用同一个纯函数补齐默认草稿（沿用建草稿的 schema 默认选择、main、`vibench/N`、无会话、无关注、无执行结束时间）。不能按当前浏览者的设置改变同一条快照，也不在 GET 写库。`runOf/findRun`、`projectRuns/recentRuns`、依赖查询、`runStatus(es)`、看板跟随和类别计数、`issue-views/{issue,workbench,agent-api}` 都查一遍。合成视图和判断显示状态的调用用默认草稿，真正查占用、排队、会话、副本、启动恢复的查询仍只取真实执行行。`/agent/v1` 可见草稿。Deck 的 Issue 列表直接读三态。

**两边编辑都要防止覆盖**。抽屉保留 `expectedUpdatedAt`。API 109 的旧 `PATCH /api/issues/:id` 在 `updateIssueBody` 的 partial 之外必填 `expectedRevision`，对应打开编辑器时完整 Issue 的 `revision`，也防只改执行设置（`touched`）的并发写。`IssueService.update` 在同一事务内先比较 `revisionOf`，剥掉条件字段再进 `editWithRun`。抽屉的版本检查也在写事务内。冲突统一 409 `issue_edit_conflict`，不更新设置、替换依赖、绑定或删除附件，不记动态、不发变化事件。旧页成功改核心内容必须走 `edited` 推进 updatedAt，保证反方向也能拦截。

- `IssueForm`、`StartedSettings` 和钉住窗口用同一份编辑起点，保存基准版本及当时的字段、依赖、附件清单。推送只更新远端值，最小化、重挂载或冲突重读都不能给旧输入换上新版本。保留未存文字和上传，展示冲突，用户重新载入或核对合并后再以新基准提交。`use-issue-submission` 保存失败即止，不再 start，重试不得静默覆盖。保存成功才更新基准。保存后接启动时在 `startIssueBody` 允许附 `expectedRevision`，表单传保存结果的版本，启动入口在取初始快照时核对，防两请求之间又被关或修改。其它独立启动入口不强制传，不按关闭状态全局禁启。
- 旧表单当前总发完整模型和设置。Web 将执行配置按用户实际改动提交，Server 按规范化后的有效配置与虚拟草稿比较，含每种后续选择和运行方式。只改描述、依赖、附件或提交相同默认值，跳过 `updateSettings` 和执行行插入。只有实际改变设置或真的执行命令才建行。旧页核心编辑的 `edited` 也须在抽屉可见，按活动 ID 合流去重。

**首次写执行**。抽出和补读共用的默认值，在旧命令的写事务里按 Issue 主键只插一次再重读。逐条接保存执行设置、启动（含看板拖动、排队和 CLI）、取消草稿、旧页改执行状态及其它直接更新执行行的入口。先过前置条件，失败回滚。只改文本、评论、标记、外部关开、看板排序不建行。旧页重开已关的虚拟草稿只开 Issue。只记一行时描述为空，沿用 `startSelectedIssue` 的非空描述检查，在原页提示先补描述，不能悄悄把标题当作发给 Agent 的描述。对照同配置真草稿核对详情、列表、看板、依赖、工作台、推送和第一次启动，不允许零行 UPDATE 被当成成功。

**普通移列的迟到请求**。`POST /api/issues/:id/move → moveTarget → kanban/categories.moveCard` 在写事务内重读 Issue、执行和目标列。保留同列无操作及既有草稿资格。普通 Backlog/To Do 换列还要按 `follow.typesAllowedFor` 的相同规则校验目标（抽成共用纯函数，避免循环引用）。已关草稿只允许 Done。拒绝用 409 `issue_not_movable`，不写 placement、previousCategoryId、revision 和事件。Web 撤销拖动预览、重读卡片和列计数。`in_progress` 委托启动的分支单独保留，不能用普通移列的目标集合拒绝合法启动。

**标记与启动版本**。`planned` 仍推进公开 revision 和 updatedAt。B2 在 `issue_revisions` 加可空的内部 `startRevision`，旧行空时取当时的 revision。新增专用变更种类 `planned`，首次切换在更新总版本的同一写里把旧有效启动版本保存下来，以后只切标记就一直保持。其余推进 revision 的变化同步推进启动版本，`refreshed` 两者都不动。B4 的标记入口只用这个种类，不调用笼统的 `edited`。总版本仍用于 Web 归并、旧编辑冲突等，不因标记放松其它写入校验。

- `startSelectedIssue` 从读取启动输入的同一快照取得有效启动版本。准入占用前、投递附件前、异步后准备停旧会话前和 launch 写事务内核对，排队时还要核对当前条目身份。`placementForStart` 和 `worktrees.create` 的比较、自己改分支名后的版本接续使用同一口径，另一个切换 worktree 入口保留原总版本检查。不能在 await 后无条件采用最新版本。
- 同一条排队只改 planned 就照常准入，不报 `queue_failed`。描述、附件或执行配置真实变化仍拒绝旧快照，不能送旧输入。保留 `TEMPORARY` 的既有错误分类和失败恢复，不能把所有 `issue_not_startable` 都当暂时错误。

**S3 准入和撤队的先后**。HTTP 和两种角色的工具共用 Server 同步事务命令。不能从 MCP 事务里 await `withIssueCommand`。由组装处传入只读的准入判断，在 `issue-sessions` 维护，`issues` 和 Coordinator 包均不认识 `claiming`。

1. `admitQueued` 记下本次队列条目的不可复用身份（现表主键是 issueId，可在同一事务取该 Issue 按 position 排在最后的 `queued` 动态 ID，不能只比 issueId 或毫秒时间），`claimEntry`、真正出队、失败恢复均核对同一条。`execute/session/merge` 预检后在第一次不可撤的投递或停止前同步占用。`start` 目前靠版本检查和 launch 事务，在 `resolveSelection` 后、`deliverAttachments` 和 `stopAndWait` 前做同样核对和占用，保留 launch 事务内的 `claimed`。自动 pump 和「立即」共用，`finally` 只释放本次占用。
2. `open → done/dropped` 先在写事务检查。若同一条仍 pending 且已被占用，拒绝本次写入（409，工具为可重试的 `ToolRejection`，说明正在准入、稍后重读），Issue、队列、Issue 动态和对应推送均不变。包的工具表仍可在 handler 的 savepoint 之外写入被拒的 `router.call/worker.call` 并通知 Thread，这不代表 Issue 写成功。若尚未占用，关成功，沿一期订阅 `dropQueueOnClose → cancelWaiting('dropped')` 在事务内撤队、恢复原状态和关注、再跟随看板和合成快照。旧准入从 await 返回即使已有新排队也不能投递、出队或标失败。
3. 准入已提交、原条目已不在时，即使 finally 尚未运行也按活动执行处理。只在由开变关的瞬间撤这一条。已失败、已关之后新排、改关法、重开都不撤。U3–U9 继续工作、等人、自动恢复、验收合并和占用，照一期走。U10–U13 不凭外部状态合成新的执行、关注或重复关闭。绝不走结束所有会话的命令。

#### 4. 一步开工和生命周期

`POST /api/deck/start` 严格收 `{projectId, text, issueIds, attachments?, provider?, models?, routerMode?, features?}`。text 是未经加工的字符串，issueIds 是有序 ID 数组。无标签、无附件时拒绝空白话。附件为当前用户的上传 ID，至多 20。开工单设严格的 `models: {router?, default?, roles?}`，每个显式选择沿用 `{agent, model, effort}`，roles 仅允许已有 Worker role。provider 单列只管 Router。未碰的键省略，明确选了和默认值相同的值也要传，重置为跟随才删键。旧 `PUT /api/coordinators/:id/models` 继续要求 `coordinatorModelsBody` 的完整快照。实验只收 `features.notify_router` 布尔值，省略时默认开（P9）。返回 201、现有 Coordinator 详情和首条 seq，写请求一次完成，不让 Web 再补发。

1. **事务外**。与 `CoordinatorService.create` 共用准备逻辑。读 Project，校验设备、经 Dispatcher `repo.validate` 复查目录。先将出现过的 router、default 和各 role 展平给 `choices`，保留显式键集合，再按 `coordinatorDefaults` 合出完整落库快照。预检查 `choices[role]` 的存在性，不能根据补齐后的值反推意图。沿用模型设置的按 role 覆盖和可用性判断，Router 和 advisor 限 Claude。默认 subscription、isolated，未选沿用当前默认（Sonnet，effort 为空）。`agentDirectory.list` 按 provider 复查登录和型号，保留 API 模式 `apiReadiness`、未显式选的订阅 Worker 延后检查、可选 Codex 探测失败不拦的语义。不能让只记事也走这些检查。
2. **同步事务内**。重查 Project、deviceId、目录与预检一致、在线、Claude 未暂停。一次取齐标签、核对数量和归属，重读标题和编号。已在做允许，无唯一占用检查。标签选后已被关也不自动重开或丢掉，按 D370 仍只出现在历史。包的 `create` 加可选事务和初始标题，沿用旧调用缺省行为。恰好一个标签按现有标题规则规整为一行、最多 80 个 Unicode 码点，防 Router 首次命名覆盖（沿用 `titleSetBy` 保护），其余留给正常命名。`takeAttachments` 校验并转入同一事务，用 `say({tx, attachments})` 写唯一的 `user.message → router`，取其返回的 seq 再写关系、定位信息和每条开始动态。新 Coordinator 没有 Worker，开头的 `@名字` 也不改写。任何一步失败连创建、占用上传、动态一起回滚。
3. **事务外派发**。沿既有 batch 调度和持久待送路径，附件仍先 held 到设备收到。核对 `changed/kick`、文件投递、广播、内存清理只在最外层成功后生效，嵌套 savepoint 释放不算提交。不要在 SQLite 事务中等设备或模型。201 只能证明写入和交给调度，不能证明设备已收（P2）。提交后的离线、启动失败、附件失败在同一工作页显示并走既有恢复，不另建。客户端防双击，响应丢失先刷新列表核对，明确提示结果未知，禁止自动重投。
4. **结束和重开**。`CoordinatorService.lifecycle` 和 `endUpgraded` 的 system_upgrade 共用一个事务入口，包的 `end/reopen` 接入外层事务。包成功改变状态后按关系给每个 Issue 各记一条，包括已关的，沿用这次生命周期 entry 的时间。任一写失败一起回滚，检查停止命令登记、`forgetDeliveries` 和恢复投递的提交边界。重复操作按包现有状态守卫拒绝。零关系也能结束。无额外 Router 回合、无自动评论、无状态或 planned 改动。重开不新增 `user.message`、不重建关联、不重投已完成批次。若 end 打断尚在处理的首批，沿用 `personRetries` 对原 batch 的恢复和重试计数，允许同一条输入随未完成批次再次送达。

#### 5. 发给 Agent 的文字与 Issue 工具

按 [agent-messages](../../docs/agent-messages.md) 的 Coordinator 一节，全部固定文字、工具说明、返回提示和业务拒绝放 `packages/prompts/src/coordinator/`。由 Server 传值，Coordinator 包只接 host 和普通消息。

- 加纯函数。无标签逐字返回 text。有标签按选择顺序输出 `Work on #12, #34.`（一个为 `Work on #12.`），只在 text 长度非零时追加两个换行和原文。不能 trim、重排、插入标题或评论。只存拼好的一份文字。纯函数同时返回 `prefixEnd`（自动句末，不含分隔符）和 `userTextStart`（原文起点，无原文时等于句末），按 JS 字符串 UTF-16 下标。B5 将这两个数和 `firstSeq` 记在本次每条关系上，不存第二份原文，不解析用户自己写的 `#N`。沿用会话输入的 `coordinator_batch` 来源。D416 下验收 19 的内容由 Router 主动读到。
- B0 定 `GET /api/coordinators/:id/thread` 各页和 `…/thread/:seq` 全文返回的 `CoordinatorEntryVNext.deckStart?`，字段为 `{firstSeq, prefixEnd, userTextStart, issues:[{id, number, title}]}`。B6 在 Server 批读关系，按 position 排标签，`entryView/entryPreview` 只给匹配 firstSeq 的那条加元数据，放在 content 之外，不受截短影响。旧条目和纯文字开工省略。W5 预览只切实际可见的原始文本，若截在分隔处或之前，展开原文再分段，不能把省略号当用户原话。测首条在历史页、超长正文和相似手写前缀。
- 只改 Server 提供的 MCP 投影。`list_issues(status?)` 保留数组参数名，值换为 `open/done/dropped`，无筛选看全部，十态旧值给明确的重读提示。列表、`read_issue`、依赖、超限快照同读 Issue 三态，关注若保留单列写明是执行关注。不能把十态先映射回三态。保留材料目录、评论、16 KiB 限制和设备文件回退。接手可读 Issue 自身开始、结束、状态的简短历史和评论，不带旧执行动态、会话或别的 Coordinator 的 Thread（D412）。`read_issue_file` 的作用域和文件权限不变。
- `create_issue` 移除「先提议、经用户同意」和 draft 说法，改为可自行记录项目内新 Issue，报告编号，不启动、不自动带入。保持标题、描述校验、每会话 10 条、以项目、session、turn、原文和文件摘要构成的创建回执，重放返回原编号。仅 Worker 可传文件路径，沿用事务外 prepare、超时和清理。Router 不获得读设备文件的权限。
- 新 `set_issue_state({issue: 正整数, state})`，三个目标状态，和创建、评论一样 `sideEffect: true`。从 `hostTag` 和调用会话定位项目、作者，Router 和全部 Worker 含 advisor 可改项目内任一 Issue，不要求有关联。事务复用第 3 节，`context.afterCommit` 推送。越界和缺失同报本项目不存在，不能泄露其它项目。回执带 `#N` 链接、结果状态和下一步提示，未变化明确说未改。说明写明做完用 done、决定不做用 dropped、继续做或纠错用 open，不会结束执行，关闭会撤掉尚未准入的排队。无需用户确认。
- 背景和工具提醒保留并强调 D373。先读 Issue 和评论，对做过工作或影响到的每个 Issue，在判断本轮工作告一段落时评论做了什么、结果和停在哪，未完成也写。没有强制时点或「关闭必须先评论」检查。同步检查旧同意文字、工具清单、`issue-read.txt/issue-write.txt`、batch 逐字快照和预览。新会话取新背景，恢复用原快照，工具说明随当前表。Web `lib/coordinator-issue-card.ts` 和 `IssueCard` 覆盖 Router 批内、批外和 Worker 的成功、拒绝及旧数据，链接按项目编号，不把拒绝画成成功。

#### 6. 读取、通知与契约

下表均为 `GET /api/deck` 下的独立资源。可筛的请求不传 `projectId` 表示全部，传了必须存在。每份列表自带显示所需的项目名和 ID，返回 `asOf`、范围和 `rows`，需要时附范围名称、设备、目录、总数和下个时间边界。不要等左栏成功才挂中、右栏。各请求用同一读事务内的同一时间，写后允许短暂先后到达，最后必须收敛。

| 资源 | 数据和排序 |
|---|---|
| `/projects` | 始终全局。名称、设备、目录、最近活动、等待数（两组之和）、Router 停下标识、open Issue 数、进行中 Coordinator 数。全部格子为各项汇总，选中项目仍能切出去 |
| `/issues`（可选 projectId，group 取 open、recent 或 closed） | ID、编号、标题、创建和结束时间、state、planned、updatedAt、关联的 open Coordinator 简表。只在 Issue open 且有 open 关联时算正在进行，其次 planned，剩下其余。组内创建时间倒序，ID 破同分。关的两组各按 endedAt 倒序，recent 是所有已关的子集，`now−24h < endedAt ≤ now`。给折叠数，展开才取长列表，按时间和 ID 游标翻完，不能截掉旧数据 |
| `/issues/:id` | 基本字段、原文、来源、附件、依赖、自己的动态和评论、关联的 Coordinator 及状态、执行提示（排队种类、关注、占用、可去原页）。按活动位置顺序，历史可翻页。在做列表只取满足 D370 的，历史链接保留 |
| `/coordinators?projectId` | open 按 lastActivityAt 倒序，最近结束按 endedAt 倒序（P8）。附 title、状态图标所需数据、活动 Worker 数、完整 attentionCount、关联编号（含已关）。空标题沿用工作页兜底 |
| `/attention?projectId` | 未截断的 Coordinator 事件。复用 `routerNeedsUser`（含需人工处理的额度停止，排除 end）、`openQuestionGroups`（一组算一条，首题的 since 和整组范围，定位第一道仍 open 的 n；API 190 起范围只算仍 open 的，#177）、未解且阻塞的 Flag（`blockingSince ?? statusSince`）。只取 open Coordinator |
| `/issue-events?projectId` | 按 `tabOf` 的轮到你口径取 `run.attention.reason/since`，一 Issue 一条，搁置排除，包含错误、额度、验收、合并等全部原因。两组各按 since 升序、来源 ID、事件种类和序号稳定排序。与 Web 对照测资格，不传完整工作台和 plan |
| `/stats?projectId` | open、其中 planned、open Coordinator、这周 done（P8）。全部另含每项目的等待、open Issue、进行中 Coordinator 数，零项也列。用同一套聚合算格子、行和总数，不能用分页长度。统计和最近组给出周界、到期时间 |

按范围批取 Issue、关系和 Coordinator，用映射组装，两向查都有索引。Question、Flag、最近活动和计数按 ID 分批或 GROUP BY，避免多对多 join 乘出重复数。不要在每行调用完整 `coordinatorSummary`、`listWorkbench` 或加载材料。对空、单项目、多项目和超过一屏的库记录 SQL 条数和查询计划，查次数只随分批数增长。

- 复用 `issue.updated`、`issue.activity.updated`、`coordinator.updated`。评论和关联动态不保证推进 Issue revision，不能只监听卡片版本。新增轻量 `deck.changed {projectId, issueIds?, coordinatorId?}` 兜住项目添加、关系和生命周期等变化，写入服务/监听器收集，提交后发。旧入口、MCP、系统结束也发相应事件。广播只带公共信息，不带用户的 readSeq。断流后重读全范围，不能靠逐条重放补数。
- 所有请求、响应、活动、错误和 SSE 类型只在 `packages/http`，单独提交。整体作为 API 109 一次切换，协调一个人维护 `apps/server/src/http/api-contract.ts` 和 `packages/connection/src/version.ts`，在改动未提交时从根目录跑 `pnpm api:contract --record --base HEAD`，检查历史仅追加、109 匹配最终契约。按 connection 的指纹输入安排版本提交，勿在不同分支各录一份或覆盖已提交指纹。版本不合照旧停用。更新假 Server、`apps/e2e/src/api.ts` 的解包判断（Deck rows 不能当带 run 的 Issue）、接口文档、枚举术语和消息文档，不动设备协议。

#### 7. Web 入口和数据层

- `paths.deck(projectId?)` 生成 `/` 或 `/projects/:projectId/deck`。`routes.tsx` 的 index 复用 `CoordinatorFrame.usePhone`（现为 768px，P5），桌面加载 `DeckPage`，窄屏加载 `HomePage`。桌面旧 `/projects`、`/coordinators` 用 replace 回全部，保留新增项目、创建 Coordinator 等原来带意图的入口，逐个改调用方。窄屏旧路由不变，打开项目 Deck 深链落到原项目列表页。路由变化用 Link/push，后退前进只按地址选范围，不存上次选中。项目不存在给「回到全部」，不能默默在另一项目开工。
- 所有从 Deck 到工作页的跳转（含开工、动态、在做和待处理）用 `paths.coordinator(id,{target})`，history state 显式带 `{deck:{projectId:null 或 ID}}`。全部页输入区另选的目标不改变来源。工作页切 Worker、Task、更新 search 和清定位参数保留 state。桌面 Home 有来源按来源，没有按当前 Coordinator 所在 Project。本期验证收藏和新标签直达。Coordinator 系统通知的投递和点击直达随 [11b](../coordinator/http-and-push.md) 验证（KI-149，用户于 2026-12-14 确认）。用已有全局 `useCoordinatorList` 的开放项求和，排除当前 ID，取完整 `attentionCount`，不含 Issue 事件，零不显示。沿用 `sync.coordinators` 和每用户读标记，不要因访问 Deck 代读 Thread。
- 按 react-spa-data 和项目现有结构，在 `lib/api` 封装请求和错误，`query-keys`、`app/queries` 定义按资源、范围、组、ID、游标分开的 key 和 hooks。共用 runtime 的 QueryClient、版本门和身份生命周期。首屏并发独立读，抽屉随 ID、关闭组随展开启用。禁止整页 `Promise.all`、组件自行 fetch 和把查询结果再复制进 state。初读、无权、失效、断线、首次失败、成功空和有旧数据的后台失败分开显示。错误就地重试，旧范围不能充当新范围的占位数据。
- `lib/sync.ts` 扩 `sync.deck`，统一处理 mutation 结果和 SSE。Issue 变化刷新全部和项目的列表、格子、详情、统计、事件及受影响的依赖和旧页。动态按活动 ID 和位置处理，独立刷新详情，涉及关联时刷双向列表。按 P15，评论即便不改变 revision，也须使 `/projects` 的活动顺序、全部和项目圆点失效。Coordinator 变化刷新两组相关计数、列表、在做状态和已开抽屉。项目添加刷新目录和各范围。合并同批失效，读中再变需补读，失效时取消旧请求或以代际和读取序号丢弃晚到结果。旧完整实体仍经原 sync 比 revision，薄响应不能覆盖完整对象。挂载、回前台、重连或 SSE 缺口后重读，按 Server 时间差在 24 小时、周界及最近结束到期时重算，卸载清定时器。换主机、退出和换用户取消请求、隔离缓存和草稿。
- P4/P15 的项目顺序由 Server 算，按选定来源取最新时间并以 ID 破同分。每个项目返回服务端活动水位（Issue 更新时间、计入的评论最大 position、Coordinator 最近 entry 时间和同时间的条目标识），前端在成功查看时记下响应水位。用水位变化判断未读，不能用浏览器时钟和服务端比较。另测跨窗口同 revision 纯评论、同毫秒连续两条、客户端时间偏移和迟到响应。
- 两条 Issue 同毫秒更新时，只比较最大时间会漏掉一次变化。API 110 在 109 的项目水位上增加精确的十进制字符串 `activityTotal`。同一取样时刻用它识别变化并防止迟到快照倒退，常用排序仍按真实活动时间。109 的指纹保持不变。
- 只把界面状态留本地。输入、标签、已上传文件、展开项和选项归当前范围草稿，抽屉编辑按 Issue ID 隔离。W0 在已登录的应用 runtime 持有按主机、用户和范围隔离的内存草稿，跨路由和断点卸载仍在。W4 写回文字、标签、目标、显式选项和上传结果，W3 写回抽屉基准和编辑内容。切回时核对上传是否仍有效，过期提示重选，提交或退出后清理。`useReloadDraft` 只补版本重载保护，普通卸载不能依赖它。未上传文件明确标需重选。冷启动选项从默认开始。写时按动作和对象上锁，禁用重复提交，明确未发出、结果未知（`OutcomeUnknownError`）、已提交但后续失败分别处理。失败保留输入，成功只清提交时那个版本，导航后晚到的响应不能覆盖另一份草稿或劫持当前页面。断线写不排队重放。
- 上传复用 `composer-files.tsx`、`MessageFiles` 及现有上传规则，处理粘贴、拖放、选择、移除、同名、失败和进行中。两条路径共用 `attachment_uploads`。`takeAttachments` 已传 ownerId，`bindAttachments` 目前调用 `stagedUploads` 没传。Deck 新建、编辑都在消费事务里传登录用户校验，保留原来的已绑定附件检查和 Worker 文件准备路径。一份上传只绑定一次。不让上传或发给 Router 的失败变成空白成功。

#### 8. 对照主题 A 实现

用 [画稿说明](../../docs/coordinator/ui/04-deck.md) 和 [源文件](../../docs/coordinator/design/deck/) 的 `src/A.html`、`src/parts/`、`project/{coord,deck}.css` 对照。`common.js` 只参考交互，假时间、假数据和「跳转」提示换成真实行为。沿用工作页变量、状态图标和 `data-theme`，Deck 样式限定在自己的根下。以下六框逐框核对，跳过编号对照 `DeckANum.dc.html`。

| 画框 | 组件与检查点 |
|---|---|
| Deck A · 全部（`DeckA.dc.html`） | `DeckPage` 三栏独立滚动，两侧 300，中栏伸展，头部 52，竖线分区。输入框、两份列表同宽上限 696，内容内缩 12，区间约 40，左栏边距 14。按 D399 三档灰、字重和缩进分层，只有格子用底色。全部视图逐行带 Project，统计有项目表 |
| A · 选了 vibench，输入框带两个 Issue、「选项」展开（`DeckAProject.dc.html`） | `ProjectGrid/IssueGroups`、`StartComposer/StartOptions`，项目头带设备和目录，日期替代 Project，标签、三行托盘、重复开工提示和离线错误。统计只有本项目 |
| A · 选了 vibench，打开 #236（`DeckAIssue.dc.html`） | `IssueDrawer` 从左栏边覆盖中栏，宽 660 并限制在可用宽度，余下中栏蒙层，右栏不动。选中行保留底色，关闭恢复焦点和滚动 |
| A · 点开右上角的菜单（`DeckAMenu.dc.html`） | `DeckHeader` 右端总菜单。沿用账号和连接信息、设备、Agents、提示词、有条件的 herdr、外观/颜色和分类、退出。去项目、加 Workbench。保留托管断开和异常状态、`ConnectionSignals` 顶部细线，无额度 |
| A · 空的 Project（`DeckAEmpty.dc.html`） | 项目存在，保留输入、列表和看板入口，分别提示 ⌘↵ 记事、没有在等你的事、写一句话开始，统计为零。无 open 仍能展开历史 |
| A · 一个 Project 都没有（`DeckANone.dc.html`） | 目录确认空之后左、中都有添加 Project，中央无输入，右侧说明。复用 `AddProjectForm`，添加成功后本页更新。不能把局部读失败当空库 |

交互按以下边界拆组件。

1. **左栏**。Home、收起、两列格子（全部第一，另 N 个，选到隐藏项自动展开），等待有 Router 停止时用红色，零等待和零进行中隐藏，图标有文字提示。加号常在，齿轮走 `/projects/:projectId/settings`（P3）。选项目才有可点的 Issue 标题和看板。三组可折，箭头靠右，普通标题无数。open 行仅标题和日期或项目，截断，悬停或键盘聚焦露开工和旗子，点击按钮不同时开抽屉。两条折起的已关组带数，都能展开，最近组可直接重开。
2. **抽屉**。点行在页内换 ID，×、蒙层、Esc 关闭，未存内容受保护。列项目和编号、状态、准备做、可点标题和描述（空时提示）、开工、标记、做完了或不做了。已关只留重开和始终可用的「原来的 Issue 页」。开工关抽屉、加标签并聚焦。列全在做的 Coordinator、状态和弱关联说明，来源、附件、依赖、动态、回车评论。标题描述编辑和评论的错误贴近输入。活动、来源和在做能点到对应页面。这里不启动执行会话。
3. **输入框**。全部视图下目标选择只改草稿，菜单列设备和目录。没目标两种动作都挡住并说明。按 ID 去重标签、可逐个移除，提示所有已在做的名字，不拦重复开工。行内按钮直接标「开工 ↵」「记成 Issue ⌘↵」。Enter 开工，Shift+Enter 换行，⌘+Enter 只记事，输入法组字和重复按键不触发。按首个换行拆标题和剩余描述，首行空白报错，不修剪正文。记事成功留页、展开其余并显示新行。选项复用 `Models` 和 `RouterModeChoice` 的控件，两种模式配说明，实验建后不可改（P9）。保留旧 `CoordinatorHomePage` 的 Router Provider 选择（位置见 P14）、API 凭据可用性、检查中和不可用提示，切项目重新检查，预检拒绝在框下显示。`RouterConfiguration` 需要已有会话，只留在工作页。默认和逐 role 选择另记用户显式设置过的键，不用 `choose/toInput` 生成的完整 PUT 请求开工。拒绝原因在框下，保留标签、文字和选项。
4. **中栏列表**。`AttentionGroups` 两源独立重试，有 Issue 事件时显示「Coordinator 里的」「Issue 事件」和各自折叠箭头，否则只列 Coordinator 事件。两源都成功为空才显示「没有在等你的事」。按 D401 图标、标题带 Q 范围或 F、第二行来源或原因、右侧等待时间。Question 用 `?question=第一道未答题号` 打开整组，Flag 用 `?flag=n`，Router 用 `?focus=router`，复用工作页向前加载和定位，过期目标给已处理提示。Issue 到原页。`CoordinatorRows` 复用 `homeRow` 的 Router 停止或手动额度、等你、工作中、空闲优先级，标题后带全部 Issue 编号，次行 Worker 工作数和等待，右边活动时间。最近结束折起带数，行可重开，成功回 open。
5. **右栏和工作页**。`Workload` 显示范围与四数，全部另有每项目一行（等你、open、进行中，零显示横线），点击和格子同路由。工作页只改桌面 Home、`ThreadColumn` 首条标签和工具卡，核对窄屏共用卡、附件、展开全文、旧空建和直接谈不回退。

#### 9. 一期留下的七处显示和 S2

按 [一期第 8 节](issue-decoupling.md) 的矩阵做一份共用测试数据。`displayStatus` 管显示，执行是否活跃按真实 run 判断。以下改动先于对外开关 Issue。

| 一期 W1 序号 | 处理和反例 |
|---|---|
| 1 | `issue-header.headerActions`、`IssueFormPage`（含直达）、列表快捷操作及看板启动入口复用 `workflowOptions` 的 ended 条件。U1 已关草稿先重开，不能编辑或启动。`workbench/IssueMeta` 的修改按钮和链接、`FormDock` 的最小化检查、`DockBody` 的详情和表单、`dock.toForm`、`PinIssueButton` 的失败回退、恢复窗口、提交和重试均用同一判断。已打开时收到关闭推送冻结提交，保留草稿并提示先重开，不能直接销毁 handle。U3–U9 仍按执行状态正常操作。不能给 Server 加全局禁止，抽屉的核心文本编辑独立 |
| 2 | `briefTime/infoTime/headerState` 用显示状态选创建、结束或活动，结束看 Issue.endedAt。U3–U9 仍显示执行状态，在原 Issue 页补谁何时标完成或放弃、执行还在进行的说明。两种状态和关法都测 |
| 3 | `IssueCard` 的结束时间、`home.lastStir`、今日结束和 `cancelledToday` 按显示状态和 Issue.endedAt 计算。U1 不缺时间，U11 不显示执行结束那天。会话自身时长不变 |
| 4 | U10 从未启动过也可在已选 Backlog 时点独立的重开执行动作，不靠换列才触发。头部、菜单结果一致。U13 只恢复执行，不能再记一次 Issue 重开 |
| 5 | `newAttentions` 只认仍有效的执行关注，U3–U9 不因外部关漏通知，U1、U10 不凭状态切换造通知。真 Server 的依赖已用 `displayStatus`，假 Server `glanceOf` 跟上。S2 补 `sync.workbenchChanged` 比较 `state/endedAt`，验证 U11 改关法后另一张卡的依赖也重读 |
| 6 | `issue-list.ts` 沿用 `workflowStateOf`，对照筛选数、排序时间、Tab、看板和依赖。特别测已关草稿和已开但执行结束，14 天边界用 Issue 时间 |
| 7 | `session-state.ts` 的只读和可发、`issue-header` 的执行 done/cancelled、`confirmWords/doneDescription/acceptLabel` 的执行动作仍看 run。拆出描述 Issue 结论的分支，U7、U8、U12 明说只验收、合并或取消执行，不声称又关了一次 Issue |

### 实施步骤

#### 拆给执行者

Astra 已复核通过，用户已确认 P1–P15 全按推荐实施。后端和前端均用 Astra high，独立审阅另开 Astra 会话，最终验证 Codex。不开 Claude 或 Fable 执行者。真实 Sonnet 只用于下节指定走查。以下每行可独立派单和按路径提交，编号用于交接，不是要求按表串行。

| 单 | 前置 | 边界、提交物和独立验证 |
|---|---|---|
| B0 协议草案 | 108 即可 | 锁定 109 的字段、错误、示例、路由、事件和清单草案，含旧编辑和接续启动版本条件、开工的可选覆盖与 Provider、首条 seq、两处文本边界及 Thread 分页和全文元数据。准备真/假 Server 共用例子和 108 基线。`packages/http` 独立提交，说明为何新增。活动联合类型的穷尽处理要接上。直到 B7 前指纹仍是 108，期间只做不依赖最终指纹的定向验证，不能把过渡提交当成可发布版本 |
| B1 兼容读取 | 108 即可 | `runs`、旧执行写入、看板和 CLI 投影。用无行 fixture 对照真草稿和首次写入，加事务内的编辑版本比较、按真实配置差异写行和普通移列守卫。先交付可直接测的内部命令，旧 HTTP 由 B7 切换。接下文搬库对照 |
| B2 准入 | B1，避免同时改 service | 先交付内部启动版本列、对应迁移和变更函数，再改准入、撤队与同步判断的组装。先重现 S3，四种请求 × 两种准入入口，跑 U1–U13 的 Server 回归 |
| B3 事务与文字 | 108 即可，P1、P2 | `packages/coordinator` 通用 create/end/reopen 外层事务、标题和提交后效果，`packages/prompts` 开工与工具文案。分别提交，测回滚、原有独立调用和逐字快照。与 B5 先约定 MCP 列表、详情和依赖用三态的输入类型，B3 在 `packages/prompts/src/coordinator/issues.ts` 为纯函数单列三态输入并导出，B5 提供投影。不更改 `AgentIssue/AgentIssueListItem` 或 `/agent/v1`。旧调用切换前用独立新出口并保留旧函数，B5 切完再由 B3 清掉旧出口 |
| B3x `notify_router` 实验（P9） | B3 | 后端 Astra high 负责。按 [交互计划](../coordinator/coordinator-interactions.md) 实现，默认开，仅新建时存。Worker 有工具，回合中通知写 entry、不唤醒 Router、下一批才送，关闭时工具和提示都没有。验证批次、提示、旧数据和恢复，独立审阅。实现并验证通过后 W4 才接开关，不阻塞其他任务 |
| B4 Issue 和关系 | B0、B1、B2 | 接手 B2 后的 schema 和迁移，增加关系表、搬库关系保护、核心写服务，标记专用变化接 B2 的版本规则。导出轻建、改文、改标记、三态、关系及活动的事务函数。迁移演练、作者与动态、并发、回滚和 U 矩阵 |
| B5 Coordinator 接入 | B3、B4 | `coordinators.ts`、`coordinator-issues.ts`、组装处。预检显式选择与 Provider、开工写关联和首条定位、生命周期和三态 MCP。验证服务、工具、附件、拒绝审计、快照和旧调用，补 B2 的工具竞态 |
| B6 查询 | B4，和 B5 并行 | 负责 `deck/` 读模型、聚合和 SQL 测量，独占 `coordinator-views.ts` 的筛选、Thread 分页和预览、全文元数据。B5 在 `coordinators.ts` 按双方先约定的签名调用读函数。对照原首页、统计和无截断事件，给 W0 样例 |
| W0 数据 | B0 后可与 B1–B6 并行 | API、hooks、sync、假 Server 和契约样例。独占共享查询、推送、sync、FakeServer 和 runtime 草稿存储，给其它 Web 单约定导出。用受控 Promise 和假时钟验换范围、重连、晚到、失败、空值和不重投 |
| W1 旧页 | 可从 108 起，S2 的共享修改交 W0 | 第 9 节七条，另接旧 PATCH 基准、冲突保稿、保存接启动、钉住窗口和移列回退。交付矩阵、旧核心页故事和 U3 说明。和 W0 约定 `workbenchChanged/glanceOf` 的对照输入。必须早于 B7 |
| W2 外框 | W0 | 页面装配、路由、导航、菜单、格子、添加与设置、统计。先导出子区接口供 W3–W5 使用，最后合上各区。核对全部、菜单、空项目、无项目四框和断点 |
| W3 左栏 | W0、W2 的接口、W5 的跳转签名 | 分组、关闭历史、抽屉、编辑、依赖和评论。核对全部、选项目、打开 #236、空项目四框 |
| W4 输入 | W0、W2 的接口，接 `notify_router` 开关另需 B3x 验证通过 | 标签、附件、显式模型选择和 Provider、记事、开工可先做。再接选项里的实验开关。核对全部、两个标签和选项、空项目，补离线和重复提示。工作页共用的模型与文件组件归本单 |
| W5 等待和工作页 | W0、W2 的接口 | 两组、Coordinator 行、Home、首条和工具卡。核对全部、选项目、空项目和工作页目标定位。与 W3 共用跳转 helper 由本单提供 |
| B7 接口切换 | B5、B6、W0、W1，Web 外框接齐再签收 | 独占 HTTP schemas、路由、契约清单、版本、历史、e2e helper。旧 PATCH、表单接启动和新路由一起接，更新所有调用及测试请求。用 108 基准一次记录 109，补真实 HTTP 竞态，跑真实路由和 W0 假 Server 对照。更新接口、术语、消息与验证文档。协调者统一检查没有中途发布或混版 |
| V 审阅和验证 | B7、W2–W5 合上 | 独立的 Astra 会话按后端和 Web 边界审改动，原执行者修，Codex 按下节在最终提交验收，写逐项结果、证据、遗留风险。只在开发环境、隔离 stack 和副本，不发 live |

并行先开 B1、B3、W1 和 B0 的样例准备，随后 B5 与 B6、W3 与 W4 与 W5 各自并行。

B1 在隔离的源、目标库上单测 `cli/dev-to-live.ts` 的 `copies/issuesOf/saveCopy` 和 `cli/issue-move.ts` 的 `plan/storedRun`。当前两处内连接会漏掉无执行行的 Issue。让脚本从 Issue 枚举，显式区分缺执行行和缺 Issue，核对其它依赖真实 rowid 的调用者。样例一为无执行行无关联的独立记事，二为普通草稿，三由 B4 补有关联的轻 Issue。两条脚本均核枚举总数、预览和写后行数，能迁则原样保留有行或无行，否则在写前明确拒绝并说明原因。禁止用合成的 run 落库、报成找不到或遗失关联。只在隔离库跑，不连 live。

W2 独占路由和页面装配，W5 与 W2 同时先交 `deckCoordinatorLink(id, sourceProjectId, target?)` 的签名和 `{to, state:{deck:{projectId}}}` 约定（全部显式 null），W3 只消费，不重复实现或等 W5 全页完成。W0 收各方查询需求，B7 统一挂路由。B0 与 B7 由同一个契约负责人协调版本窗口，先在临时目录拟定形状，最终指纹涉及的改动集中落地，不能在已录 109 后再追加字段。B0 起至 B7 及对应 Web 全部合入前禁止发布，尤其 B5 的 MCP 可经旧工作页提前触发外部关 Issue，不能只靠隐藏 Deck 入口隔离。多人共用 checkout，不把别人的半成品提交或算作验收依据。整件事的临时文件均在 `tmp/2026-12-13-deck/`，截图放其 `screenshots/`。

### 测试与验证

#### 验收对照

表中「服务」含真实 SQLite 和 HTTP 或 host 工具行为测试，「逻辑」指脱离 UI 的 Web 规则和缓存测试，「走查」用浏览器看真实路由和交互，「实机」按下节取原生记录。表中每行要有能回查的用例名或证据路径。P1–P15 的验收预期以已选的推荐列为准。

| PRD | 验证方式 | 输入与必须看到的结果 |
|---|---|---|
| 1 | 走查、逻辑 | 根地址全部 → 点格子 → 项目 URL → 后退 → 前进 → 另开根地址。三栏同步，全部不记上次选择，慢返回不串项目 |
| 2 | 服务、实机 | 带首尾空白和换行开工，一次 POST 创建且第一条逐字交给 Router，进工作页没有空建步骤。核对 P2 和原生 batch |
| 3 | 服务、走查、实机 I1 | 选一条、有评论，核对 Thread 标签、单条截名、固定句、主动读取、开始动态和可回跳。正文或评论的独有标记只在读取结果出现 |
| 4 | 服务、走查 | 同一 open Issue 再开一个，提示旧名字但允许，抽屉列两个。只 end 一个仍在做 |
| 5 | 逻辑、走查、服务 | ⌘↵ 以首行和剩余原文记事，附件可读，留页其余首行出现，库里没有执行行、关联或新 Coordinator |
| 6 | 服务、实机 I4/I5 | Router 和 Worker 各创建、改状态、评论，无确认、不自动关联，第二窗口无需刷新能看到来源、动态和状态。另看它是否自行写评论 |
| 7 | 服务、走查 | Agent 关，用户重开，endedAt 清空，已关两组移除，按仍有的关联或标记归组 |
| 8 | 服务、走查 | 多标签含已关的，end 后每个各有一条可跳动态，未关仍 open。再 reopen、end 逐次只记一条，注入失败两边均回滚。分别在首批处理中和完成后 end 再重开，只有前者可重试原 batch，均不增加 user.message 或关联 |
| 9 | 服务、走查 | 一组中第一题已取消，点击仍打开正确整组。超过 20 项仍能定位最早组，另验阻塞 Flag 和 Router 停止 |
| 10 | 对照、走查 | 等审 plan 在 Issue 事件且到原页。处理最后一项后两标题都消失，仍有 Coordinator 事件时照常可点 |
| 11 | 逻辑、走查 | 当前工作页之外跨项目提一组多题，Home 加一，回答后减一。当前和 Issue 等待不计，零隐藏，超过 20 不截断 |
| 12 | 服务、走查 | 全部页无目标键盘和按钮都发不出，选目标后成功且范围仍为全部。伪造跨项目标签整单拒绝 |
| 13 | 服务、走查 | 设备离线、未装 Claude、暂停、目录失效、上传归属错误、缺 API 凭据、显式选订阅 Worker 却未登录，框下给原因、草稿不丢、无孤儿行。另断响应验未知结果不重投 |
| 14 | 逻辑、服务 | 同一创建时间加标、去标、开工、结束最后关联，稳定回原位或准备做。pump 和立即准入分别在预检中、占用后切标记，队列不失败、启动只投递一次。另改描述或附件，旧输入不得送出 |
| 15 | 服务、走查 | 抽屉改标题和描述、评论、done、重开、dropped，逐条核对作者、先后和原文。抽屉和旧页（含钉住）双向交错，延迟推送，先改标题、依赖并给 A 加 B，后改描述。后者 409，A、B 和先写结果完好，未存输入仍在，无后续启动。另测附件归属、循环依赖 |
| 16 | 逻辑、服务 | Issue 关，Coordinator 仍开，抽屉和 open 分组都不算在做，历史仍能打开，重开恢复 |
| 17 | 走查 | 全部、选中、无项目各查加号或添加按钮。只选中时有设置、看板，点击到对应项目。新增后目录刷新 |
| 18 | 服务、实机 | 改 Router 和 Worker 默认及单 role，核对配置快照、真实启动的模型和模式，下一次从默认开始。对照 API 只改 Router 模型或 effort（没有订阅也成功）、显式选同默认的订阅 Worker（应查登录）、缺 API 凭据和普通订阅四组，断言预检调用、成功快照或拒绝无残留，原 PUT 测试照过。按 P9 验 `notify_router` 默认开启、显式关闭两态，核对工具、提示和下一批送达行为 |
| 19 | 逐字快照、实机 | 单标签零文字回车。按 D416 首条仅固定句，内容由 `read_issue` 读到。另验多标签顺序、空白、用户自己写 `#N` 不生成标签 |
| 20 | 服务、走查 | 展开最近结束，重开回进行中，关联不变，新开始动态恰一条。假时钟验最近范围边界 |
| 21 | 对照、走查 | 错误出现，搁置消失，外部关闭不吞仍有效的关注。遍历现有关注原因，排序以等待时间为准 |
| 22 | 逻辑、走查 | 收藏或新标签直达后，Home 回到本项目。由全部或项目进，切 Worker 和定位后 Home 各回原范围 |
| 23 | 服务、走查 | 两项目，含交叉关联、已标且在做、周界、重开和 dropped。按 P8 逐个数对列表，格子、汇总、项目行一致，点行切三栏 |
| 24 | 核心故事、走查 | 断点下根地址为原首页，原项目、Coordinator 手机入口和空建可用。先写话、选项目并带标签、传完附件后变窄再变宽，只挂一个首页，恢复同一份可发草稿 |
| 25 | 对照、实机 | 无执行行从抽屉去原页，首次启动成一条真实执行，旧页、看板和 Workbench 都读得到。先被关则先重开。只记标题后旧表单仅补描述仍无执行行，启动才建行。真、虚拟草稿都测先钉住最小化再关闭恢复，以及关闭后从 Workbench 详情进入。提交、重试都要求先重开，保留草稿。保存冲突或保存后启动前被关不得启动 |
| 26 | 核心故事、走查 | 全部标题不可点，项目标题去旧列表，按标题、`#N` 找到轻 Issue，原筛选、排序和返回可用 |
| 27 | 服务、假时钟、走查 | 用户和 Agent 的两种关法，23:59:59.999 可见，正好 24 小时从最近移除而全部仍在。页面无新推送也过期，直接重开可用 |

#### 自动检查与浏览器

- 按 [testing](../../docs/testing.md) 为逻辑先写失败行为测试，修问题先复现。固定种子生成多项目、多对多、生命周期序列，断言组互斥、关系不变、聚合正确、每次实际转换一条动态。逐字渲染加 Unicode、空白、编号形似正文的性质测试。模拟时钟和可控 Promise，不用真实等待制造竞态。
- B2 让四种队列的 pump 和立即准入逐一停在预检中、已占用未提交、已提交未释放，交错内部关闭命令。B5 补两种角色的 MCP，B7 补真实 HTTP。断言先关只撤一次且零投递，先占用明确冲突且无 Issue 写入和队列变化（允许 Thread 拒绝审计），先提交只关 Issue。再覆盖撤后重排、迟到失败、回滚、未排队和重复关闭。B2 另用受控 Promise 在 `resolveSelection` 和占用后暂停，验证第 14 条（含连续加标再去标和 worktree 建分支场景），B4 用真实标记写命令复核。B5 在创建后、绑定后、首条后、结束写到一半注入失败，查数据库、文件、推送和启动调度均无泄漏。
- B1/W1 跑一期 U1–U13，穷举三态 × 十种执行状态及无行，Server 与 Web 的显示状态、依赖、Tab、列位置互相对照。U1 关闭入 Done、U2 撤队回草稿入 Done 后，分别放行延迟的 Backlog → To Do，确认 409、前端重读，Done 位置、列计数和 revision 均未变。另测开放草稿移列成功、拖入进行中仍走启动和 U3–U9 仍可操作。
- W0 先用契约样例测 FakeServer 和缓存。B7 接好路由后再让同一组操作经过真实 API、FakeServer 与重连重读，检查契约、错误、SSE 和最终结果一致，扩 `coordinator-fake-contract`。断一栏、只断一个等待源、同版本新增评论、连续推送、登出换主机和后台晚到都要覆盖。
- 按 [storybook](../../docs/storybook.md) 只给接替首页的 Deck 加少量整页故事（全部、选中带标签、抽屉、空），沿用旧核心页和工作页已有故事做冒烟。组件不单建故事，不给每种样式写断言。按第 8 节逐框截图，与源画框并排看浅色和深色、长标题、两侧对齐和折叠，另验键盘、输入法、粘贴、弱网、抽屉焦点和断点。真实跳转和写入到隔离 stack 走，不能靠假 Server 自证。
- 开发中各包只跑相关 `pnpm test test/<文件>`，prompts 双运行时和 Coordinator 的 `test/messages.test.ts` 逐字核对。收尾顺序跑根目录 `pnpm test --changed`、`pnpm typecheck`，依命中项核对并用命令给出的 `Verified:`。涉及核心页跑 `pnpm test:stories`，分期最终验收由协调者串行安排一次 `pnpm test:all`，合并已覆盖的检查，复用同版本结果。按 [可靠性清单](../../docs/reliability-checklist.md) 核 R1 假实现和辅助代码、R2 漏文件、R3 时序、R4/R5 启动和送达、R6/R7 共用页面和文案、R9/R10 重挂载与尺寸、R12 结束与晚到，若碰会话写入另核 R14。记录 KI-167 的既有失败和本次差异，不能把新失败归进去。

#### 真实 Claude 与交付证据

由 Codex 按 [verification](../../docs/verification.md)、[verification-steps](../../docs/verification-steps.md)「Coordinator 的会话」「Coordinator 读写 Issue」和 [stack](../../docs/stack.md) 操作。实机前先查 `agent-inspect-session.sh`，按项目约定隔离验收，遵守本轮不派 Claude 执行者。运行时的 Claude 经代理用 Sonnet。额度或代理不可用就记录受阻步骤，不绕暂停、不换模型冒充通过。

1. 串行跑 `pnpm --filter @vibench/e2e coordinator-smoke` 检查保留的两步路径。另在 `apps/e2e` 用 `pnpm stack` 起独立环境，不用 dev 组。按 C0 让 Router 开 reader、Worker 回报、Router 归档并回空闲，核对命令、设备库和 Server 副本。复用该环境走第 4–7 步的创建、工作、结束、追加消息和第 14、15 步的提问与 plan。按「排队与自动合并」「worktree 合并」核对撤队和继续执行，用隔离的失败样例补错误与搁置。
2. 照 I1–I3 准备 A、B 同号和 B 独有编号，描述、评论、plan 旧版批注、两批同名 HTML 放不同标记。用 Deck 单标签无补充和多标签带原文开工，查首条、Router batch 及后续 MCP。I1 核对主动读项目内描述和评论，I2 用 Claude advisor 读 plan 和第二批，I3 仍用指定的 Codex Worker 读第一批并验证跨项目不可见。不能把标记写进指令。
3. I4 让 Worker 和 Router 分别评论，改标题前后核作者快照、Thread 卡、抽屉和 CLI。I5 按 D326 更新旧的等同意预期，检验能直接建，Worker 带文件、Router 不传路径，回执只有一个编号，无执行行和自动关联。两种角色再各做关闭、重开和越界拒绝，另一窗口同步。另留一次不明确要求评论的工作观察 D373，记录是否自行交代，不能以程序补写掩盖。I6 是旧版引用迁移，未改引用格式不重走，本次另做 108 迁移演练。
4. 做一次 end 早于评论、reopen、再 end，查看被带入的全部 Issue。检验 U2 撤队、U3 工作不停和 U7/U8 仍能验收或合并。按 [步骤](../../docs/verification-steps.md) 用 `node src/coordinator-bench.ts` 的 show、export、worker 和只读查询留证，取设备侧原生输入和 MCP 结果，比对自动句、原文和实际读取。`check-transcripts` 只管 Issue 会话。证据按验收号放本任务目录，清理自己的 stack、浏览器和后台进程。

#### 阻断标准

- 偏离 P1–P15、K1–K8、D373、D416 或一期 U1–U13，退回协调者。B3x 未验证通过或 `notify_router` 开关无效，均阻断交付。
- 数据漏行或越项目、重复创建、重复写首条或重投已完成批次、撤队后仍启动、已占用却报关闭成功又撤队、关闭打断执行、生命周期漏记或重复、冲突覆盖或误删附件、标记导致启动失败、非法移列、误判显式模型选择、附件归属错误、原文改变、提示及工具越权、迁移或 API 指纹不符，均阻断。
- 27 条缺证或未过、范围和计数不收敛、任何一栏失败拖垮其它栏、目标不能直达、旧入口回退、主题 A 六框关键布局或行为不符，均不能签收。实机受额度阻塞标未验证，不以替身顶替。模型一次没自发评论单列观察，不作为程序失败，缺提示或工具不可用仍阻断。
- 同一失败修三轮仍不过就停下报告。无关旧失败列出基线和差异，不跳过、不延时、不重试刷绿。验证报告列「验证」「核对」「没验证」，本期不做发布和 live 迁移。
