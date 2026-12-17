---
created: 2026-11-26
updated: 2026-11-26
tags:
  - coordinator
  - brainstorm
  - prd
---

# brainstorm-4：基于 foundation 写 PRD

状态：**定稿，brainstorm-4 结束**（2026-11-26）。一次一个议题，层层递进。议题和材料见 `brief-4.md`。产出是 `prd.md`；决定 D92 到 D134。它改了 foundation 八处，清单在末尾「对 foundation 的改动」，都已写回 foundation。

## 议题顺序

用户没有异议（2026-11-26）。议题 2 的内容按 D96 的骨架扩了。

| # | 议题 | 定什么 | 状态 |
|---|---|---|---|
| 1 | PRD 的定位和骨架 | 给谁读、分哪几节、UI 写到多深、放在哪、怎么一节一节写 | 已定，骨架在 `prd.md` |
| 2 | 简介、给谁用、为什么做、目标、第一版的范围 | 一段话说清它是什么；谁在什么时候用；九个痛点对到 foundation 之后，第一版解决哪些、留下哪些 | 已定，`prd.md` 第 1 到 4、5.2、5.3、7、8 节 |
| 3 | 整体布局 | 三栏各管什么、中间栏没打开时怎样、从哪进到一个 Coordinator、手机 | 已定，`prd.md` 5.1、5.4 |
| 4 | Router 栏 | Thread 上给用户看什么、哪些折起；输入和 `@名字`；Question 的答题卡 | 已定，`prd.md` 5.5 |
| 5 | Worker 栏 | tab、session 怎么显示、直接对它说话、头部写什么 | 已定，`prd.md` 5.6、5.9 |
| 6 | 信息栏 | 活跃的 Worker 的列表；Status、Tasks、Decisions、Flags 四个 Panel 各显示什么 | 已定，`prd.md` 5.7；Worker 的状态见 D123 到 D125 |
| 7 | 人不在场 | 新建、end、reopen；换 session 和故障怎么让人看见；通知和「轮到你」；离开一小时回来 | 已定，`prd.md` 5.4、5.8 |
| 8 | 故事、不做的事、验收标准 | 三个时刻按 foundation 重写；合成定稿 | 已定，`prd.md` 第 6 到 12 节 |

1、2 是框架，3 是界面的骨架，4 到 6 逐栏写功能，7、8 是贯穿的事和收尾。

## 界面参考和我们的对照

五张图的内容见 `brief-4.md`。和 foundation 对照后的取舍：

| 参考里的做法 | 我们对应的 | 带出来的问题 |
|---|---|---|
| 总管自己回答「到哪了」，回复里的 thread 名字是可以点的链接 | Router 读 Status 回答；Task 的一句话现状；对象都有短 ID（`T3`、Worker 的名字） | Router 的回复里提到 Worker、Task 时渲染成可以点的引用（议题 4） |
| 右栏的 thread 按状态分组，每行有一句现状和多久了 | Worker 现算的 state 和进入的时间；`stalled` | 参考里一个 thread 既是任务又是会话；我们的 Task 和 Worker 是两样东西。右栏的主列表按谁排、两者怎么互相指（议题 6） |
| thread 冒上来的消息在 project chat 里标出来源 | `worker.turn_end` entry 的 `from` | Worker 的回复在 Router 栏里显示多少（议题 4） |
| 答题卡：问题、选项和各自的说明、Recommended、View thread；右栏有 Waiting on you 一组 | Question：`ask_user` 的问题、options、建议，`links` 到那个 Worker；Worker 的 state `waiting_user` | foundation 里 Question 的字段没有「影响」，痛点「看不懂 block 在哪」要的正是它（议题 4） |
| 在一个 thread 里用 `/btw` 把话送给总管 | 没有对应的。我们有反方向的 `@名字` | 三栏时 Router 的输入框一直在，桌面上用不着；手机上一次只看一栏，才需要（议题 3、5） |
| 总管的回复下面，它开出来的 thread 是一行行缩进的小字 | `router.call` entry | Router 的动作在 Thread 上怎么显示（议题 4） |
| 子会话回来时一行「Received message from …」，可以展开 | `worker.turn_end` entry；Router 的处理说明 | 同上（议题 4） |
| Artifacts 放在右栏最上面 | 第一版不做（D76） | 布局要给它留位置。第一版里用户在哪看一个 Worker 交的 plan 或报告，PRD 要写明（议题 2、5） |

布局上的差别：参考是两栏，thread 的列表和单个 thread 的内容共用右栏，点进去就看不到列表。用户的草图是三栏，Router、一个 Worker 的会话、信息面板同时看得到。

## 议题 1：PRD 的定位和骨架

### D92 PRD 只写用户看到什么、能做什么

**决定：PRD 有三个用途：brainstorm-5 界面设计的 brief、Tech Design 的输入、验收标准的出处。** 机制（送达、batch、简报怎么拼）已经在 `foundation/` 里，PRD 只链接过去，不重写。

### D93 功能一节按界面的栏组织

**决定：按 Router 栏、Worker 栏、信息栏各写一节，不按对象写。** 这份 PRD 的第一个读者是界面设计，一栏对一节。跨栏的东西（比如 Question 同时出现在 Router 栏和 Worker 的 session 里）选一处写，另一处引用。

### D94 UI 写到多深

| PRD 里定 | 留给 brainstorm-5 |
|---|---|
| 有哪几栏，各管什么 | 长什么样、尺寸、配色 |
| 每一栏必须出现哪些信息、能做哪些操作 | 用什么控件、文案 |
| 哪些默认显示、哪些折起 | 分组和排序的具体样式 |
| 栏之间怎么跳转 | 动效、手机上的具体适配 |

**决定：照此。**

### D95 文件和写法

**决定：PRD 放 `kb/docs/coordinator/prd.md`；每个议题谈完就把对应的那一节写进去，决定记在本文。** 最后拿 `brainstorm-3.md` 末尾的「给新 PRD 的输入」核一遍。

另外确认了草图：中间栏靠顶上的 tab 切换 Worker（用户原话里的「type」是 tab）。

### D96 骨架参考 Product Hunt 当年的产品文档

来由：用户让我看 Product Hunt 最初的产品文档（Obsidian 库 `90 Web Clips/Product Hunt.md`），它开头的 Intro、Who's it for、Why build it、What is it 这条逻辑值得参考，要确保骨架里没有漏掉。

那份文档的章节和我们的对照：

| 它的章节 | 写的是什么 | 我们 |
|---|---|---|
| 标题下的一句话 | 「for people who love products」 | 原来没有。加一句话的定位 |
| Intro & Goal | 一段话：要成为什么，别人怎么做，它哪里不同 | 原来只有背景和目标，没有「和别的有什么不同」。加「简介」 |
| Who's it for | 三类人，各自为什么用 | 原来没有。加「给谁用」，并写明什么时候用 Issue 就够 |
| Why build it | 五条理由：自己爱用、MVP 已有的数据、同类在兴起、能赚钱、技术风险低 | 原来的背景只有痛点。加「为什么做」：痛点之外，写已有的验证、为什么现成的不够、风险在哪 |
| What is it → Glossary | 对象的词，和三个 View 的名字 | 原来的概念表只有对象。界面的词（各栏、Panel 的名字）也放进去 |
| What is it → User Types | 四种用户各能做什么 | 我们只有一个用户，对应的是参与者：用户、Router、Worker、系统各能做什么。加一张表 |
| What is it → 各个 View、Posts、Comments | 每个 View 显示什么；「Each post must contain」一类的清单 | 就是按栏写的功能。每样东西用「必须有」的清单来写 |
| 文中的「must」「should」「maybe」和问号 | 确定的和没定的写法不同 | 照做：没定的直接在原处标出来，同时收进「留给界面设计的问题」 |
| v1、Post-v1 | 同一节里分开列 | 「以后」一节 |
| Brainstormed Ideas、Future Ideas | 想到了、还没决定做的 | 原来只有「不做的事」。拆成两节：「以后」（方向已定、界面要留位置）和「不做的事」（明确排除） |
| Competitors & Product Inspiration | 每个一行：是什么 | 原来没有。加「参考和对比」：每个写取了什么、哪里不同 |
| Mockups | 两张图 | 界面总览里放草图 |
| Tech Notes | 数据模型的字段 | 链到 `foundation/` |
| Seeding Users & Content、Go to Market | 冷启动和推广 | 推广不适用。冷启动对应「第一件真实的工作拿什么来做」，写进验收标准前面 |

还有一点不在章节里：那份文档正文很短，句子都是「必须有什么」。PRD 照这个密度写。

**决定：骨架改成下面这样**（章节用中文标题）：

1. 一句话和简介
2. 给谁用
3. 为什么做
4. 目标
5. 它是什么：术语、参与者、运转的规则、界面总览、Router 栏、Worker 栏、信息栏、人不在场时
6. 故事
7. 以后
8. 不做的事
9. 参考和对比
10. 验收标准
11. 留给界面设计的问题
12. 技术上的依据（链到 `foundation/`）

## 议题 2：简介、给谁用、为什么做、目标、第一版的范围

### D97 一句话和简介

我的稿子：「一个入口，带着十几条 Agent 会话跑完一件长线工作」，简介里对比 herdr 和 Claude Projects。

用户定的一句话：**一个信息和操作入口，自主管理多个 Agent 会话持续进行长线工作。**

用户的话：不需要交代和 Claude Projects 的不同，它其实是我们的同类型产品。

**决定：简介只说它是什么和两个特点（进展是有结构的数据；过程不属于任何一条 session），不写对比。** Claude Projects 放进「参考和对比」，按同类产品写。

### D98 给谁用

**决定：给同时推进一件跨天、分阶段、要十来条会话的工作的开发者。第一版只为这样的重度用户写，不做新手引导。** 和 Issue 的分界：Issue 是一件定义清楚、一两条会话做得完的事；Coordinator 用在目标清楚、怎么拆要边做边定、几条线并行、会跨天的事上。

### D99 为什么做

**决定：五条：每天都在痛（九个痛点）、做法已经验证过（herdr 上的 coordinator skill）、文件系统这条路到头了、同类产品在出现、风险在哪。** 九个痛点各自第一版解决到哪，表在 `prd.md` 第 3 节。

### D100 目标

**决定：五条，见 `prd.md` 第 4 节。** 比旧 PRD 多的：end 之后能 reopen；离开后回来一屏内看出发生了什么。

### D101 「以后」和「不做的事」

**决定：两份清单见 `prd.md` 第 7、8 节。** 「以后」的每项只写三行（是什么、界面上放在哪、数据上已经留了什么），不写成完整的规格：它们的机制 foundation 还没设计。

用户改的一处：跨项目、云端运行是「以后」，不是「不做」。

### D102 Worker 停滞时程序提醒 Router（改掉 D87 的「只用来显示」；范围和阈值后来由 D124 改了）

来由：用户在 pt3 里说需求就两点，看清状态，和系统能自己反思自检。按 foundation，第一版把第一点做全了，第二点只有 `stalled` 的显示和 Router 自己留的提醒。我给了两个选择：A 维持 foundation；B 加一条行为约定，Router 每次把 Task 交给 Worker 时给自己留一个提醒。

用户选 B，并说了他的理解和一处修正：每个 Worker 有一个类似 setInterval 的东西，隔一段时间（比如半小时）发消息提醒 Router 去关注；要监视的是每一个 Worker，不是每一个 Task，因为有时候只是单纯地打开了一个 Worker。

两种做法的差别：

| | 我说的 B | 用户说的 |
|---|---|---|
| 谁来设 | Router 自己调提醒工具，靠提示词约定 | 程序，每个 Worker 自带 |
| 几次 | 一次 | 周期的 |
| 跟着谁 | 「交 Task」这个动作 | Worker |

用户说的更好：不靠 Router 记得调（D82 去掉 `report` 是同一个理由），`stalled` 本来也是按 Worker 算的。

**决定（用户确认了我建议的写法）：**

- 计时从 Worker 进入当前的 state 算起，state 一变就清零。一个每十分钟 turn end 一次的 Worker 本来就在叫醒 Router，不另外提醒。
- `active` 的 Worker 停在 `working`、`waiting_user` 或 `idle` 满一个周期，程序写一条 `system.event`（`act`）。`waiting_router` 不提醒：那条 entry 已经在等 Router 了。
- 还停在那里就再提醒，间隔逐次加倍（30 分钟、1 小时、2 小时），免得用户睡一夜 Router 白跑十几个 turn。
- 不想再被提醒，就把 Worker 归档。
- 提醒里带：名字、state、停了多久、最近一次有输出是多久之前（分得出卡死和在忙）、context 占用、它手上的 Task。
- Router 自己留提醒的工具照旧。

写进了 `foundation/12-sessions-clock-faults.md`「时钟」，`07`、`08` 跟着改。`stalled` 这个标记的范围没动（`working` 和两种 waiting），和提醒的范围不完全一样：`idle` 会提醒但不标，`waiting_router` 标但不提醒。议题 6 谈 Worker 的列表时再看要不要对齐。

### D103 Worker 和 Task 是多对多，开 Worker 不要求有 Task

用户的话：是否所有的 Worker 都对应 Task，这件事挺重要。Router 创建 Worker 时是必须根据 Task，还是可以自己决定？一个 Task 有时可能有多个 Worker？希望尽可能灵活，把选择权交给 Router。Task 是我们抽象出来的整体任务，限定了它，Agent 发挥的余地会减弱。

foundation 现在的写法偏向一一对应，但没有写死：

| 出处 | 写的是 |
|---|---|
| `07` | Worker 存「现在的 Task」，一个 |
| `09` | Task 的 `worker`：「现在是谁在做」，一个，Router 交出时由程序填 |
| `11` | 「普通的 Worker 没有 Coordinator 的工具：输入是 Task，输出是 turn end 的回复」 |
| `05` | 第一条输入是「Task 的说明，加这个 role 的方法」 |

已经不符合一一对应的：Leader 没有 Task；Router 本来就能给 Worker 发一段话（转交用户的回答、建议它开 worktree）；Task 从 `submitted` 到 `done` 要「有人认可」，做 review 的是另一个 Worker，同一个 Task 上先后就有两个 Worker。

**决定（用户确认了我建议的写法）：**

- **开 Worker 不要求有 Task。** 必须有的是名字和 Purpose。界面上没有 Task 时显示 Purpose。
- **第一条输入二选一**：一个 Task 的 ID（Composer 拼说明和方法），或者一段话。
- **关系是多对多的，只在 Router 把一个 Task 交给一个 Worker 时由程序记一笔，叫 assignment。** 一个 Worker 手上可以没有、有一个或几个 Task；一个 Task 可以没有、有一个或几个 Worker。Worker 上不再存「现在的 Task」，Task 上的 `worker` 改成从这份记录现算。
- **什么时候建 Task 是引导，不是限制**：成块的、要拆的、要跟踪进展的工作让 Leader 建 Task；一次性的小事（查一个问题、用户点名要开的）直接开 Worker。

写进了 `foundation/09-task.md`「和 Worker 的关系」，`00`、`05`、`07`、`11`、`12` 跟着改。写的时候按建议补了三处，用户没有另外表态：

- Worker 的方法跟它自己的 role 走，Task 的 `role` 是告诉 Router 这件事该交给哪一类 Worker。（后一句被 D104 改掉。）
- 没有「收回」这个动作。Worker 归档后就不再算在 Task 现在的 Worker 里。
- 没有 Task 的 Worker 换 session 时，简报里是它的 Purpose、Router 和用户发给过它的话、它上一条回复。

留到排工具时：没有 Task 时 Router 给 Worker 的那段话，最好能直接指到用户的一条 entry、原话转过去，不由 Router 转述。

带出来的两件事：

- 右栏的主列表是 Worker：每一件在跑的事都是一个 Worker，Task 是可有可无的计划结构。这回答了「界面参考和我们的对照」里的第一个问题（议题 6 再细谈）。
- 一个 Coordinator 要不要一建好就有 Leader，还是 Router 需要时才开，放到议题 7。

### D104 Task 没有 role（改掉 `foundation/09-task.md` 的 `role` 字段）

来由：D103 写进 foundation 时，我补了一句「Task 的 `role` 是告诉 Router 这件事该交给哪一类 Worker」。

用户的话：Task 不能有 role。Task 用哪一个 role 的 Worker，还是让 Router 自己判断。

**决定：Task 去掉 `role` 字段。** brainstorm-3 的 D82 里「Leader 写 Task 的内容（标题、说明、role、`depends_on`）」的 role 随之作废。Leader 觉得一件事该由哪类 Worker 做，写在 Task 的说明里或它 turn end 的建议里。

## 议题 3：整体布局

用户的草图见 `brief-4.md`。我提了七点，用户全部同意。

### D105 四个区域

| 区域 | 管什么 | 在不在 |
|---|---|---|
| 顶栏 | 这是哪个 Coordinator、`open` 还是 `ended`、end 和 reopen；给 Autopilot 的开关留位置 | 一直在 |
| Router 栏 | Thread 和对 Router 说话的输入框 | 一直在 |
| Worker 栏 | 打开的 Worker 的 session，顶上用 tab 切换，能直接对它说话 | 有打开的 Worker 时才在 |
| 信息栏 | 上块是活跃的 Worker 的列表，下块是四个 component 的 Panel | 一直在 |

**决定：照此。** 草图底部那条横线是窗口的下沿，不是另一条栏。

- **没有打开任何 Worker 时，Worker 栏不占位，信息栏变宽。** 页面是「Router 加全貌」两栏，用户离开后回来默认看到的就是这个。比过的另一种：中间栏一直在、没打开时放占位，白占三分之一的宽度。
- **tab 是用户打开过的 Worker，不是全部 Worker。** 关 tab 只是不看了，不等于归档；关掉最后一个，Worker 栏收起。Leader 一样开成 tab，不给它固定的位置。

### D106 栏之间的跳转

| 点哪里 | 到哪里 |
|---|---|
| 信息栏里的 Worker、Thread 里出现的 Worker 名字 | Worker 栏开它的 tab，已经开着就切过去 |
| Thread 里出现的 `T3`、`F3`、`D12` | 信息栏定位到那一条 |
| 答题卡上的「看这个 Worker」 | Worker 栏开它的 tab，那里画着同一张答题卡 |
| Panel 里一条数据关联的 entry（`#129`） | Router 栏滚到那一条 |

**决定：照此。** 短 ID（D63）在界面上都是可以点的引用。

### D107 入口（「从项目页进」被 D131 改掉）

**决定：Coordinator 是独立的整页，从项目页进；第一版不进 Workbench 的侧栏。** Workbench 的三栏是按 Issue 组织的（侧栏、Issue 栏、会话栏），两者第一版互不相干。项目页里有 Coordinator 的列表和新建的入口，每行显示名字、`open` 还是 `ended`、几个 Worker 在工作、有没有在等用户。

留到议题 7：首页的「轮到你」里要不要出现在等用户的 Coordinator；Coordinator 的名字谁来起（foundation 里它只有「目标」）。

### D108 手机上三栏变三屏，不做 `/btw`

**决定：同一套功能，一次看一屏，默认是 Router 屏。** 旧 PRD 按屏限制功能（Thread 能发、卡片能答、现状只能看），不再这样分。在 Worker 屏想对 Router 说话就切回 Router 屏，不做 Claude Projects 的 `/btw`。

## 议题 4：Router 栏

### D109 Thread 按 Router 的 turn 成块；Router 每个 turn 的回复都清楚地显示

我的稿子：显示的单位是 Router 的一个 turn（引起它的 entry、它调的工具、它最后的回复合成一块），分三档：对话（用户的话、Router 回用户的话、答题卡）全文显示；活动（Worker 触发的 turn 整块）轻显示；读取和写 Status 不显示。并说这样的代价是一件重要的进展（比如 review 通过）在 Thread 上和琐事一样轻，Router 想主动告诉用户的事只有 Question 和 Flag 两条路。

用户的话：这不对。Worker 传给 Router 的消息在 Thread 上比较轻，但那只是传递的过程。这条消息一定会进一个 batch，Router 在这一轮里针对它给出一个文字回复，这个回复肯定要很清晰地展示出来，用户往前翻读这些文字，一定能了解到这件事。只要 Router 的工作方式做到：做完相关的事，把这一轮里了解到的重要消息说明清楚，这就不是问题。它也算 Router 主动告诉我的事，只是 Question 和 Flag 记录的事更明确。Worker 给 Router 的消息以后还可以加展开、高亮一类的操作。

**决定：**

- 按 turn 成块，照我的稿子。
- **Router 每个 turn 的回复都清楚地显示，不管是谁引起的。** 轻的是引起这个 turn 的 Worker 回复、调度动作和系统事件。
- Router 的工作方式：Worker 触发的 turn 里，回复要把了解到的重要的事说清楚。写进了 `foundation/11-main-loop.md`。
- 读取和写 Status 的调用默认不显示。

没动的：Worker 触发的 turn 发不发通知，还是 foundation 的「不通知」，放到议题 7 和通知一起谈。

### D110 Question 是 component，Router 能取消它（改掉 D75 的「没有自己的 ID 和 `status`」）

来由：我提出没回答的 Question 要不用往回翻就够得着。

用户的话：确实。我们是全双工的，用户过一会儿回来，一个要回答的问题可能已经被别的东西推上去了。还要回答的 Question 必须足够吸引眼球，用户过来就能直接回答，并且能点一下定位到它在 Thread 里原来的位置。另外有必要给 Router 一个取消问题的工具：它提了一个问题，后来另一个 Worker 给的信息让它意识到这不再是问题，或者要换成别的问题，它就得取消。所以 Question 得像别的 component 那样有一个中心的地方存数据：Router 要清楚现在有哪些没回答的问题，能删除（不修改），也就是增、删、读三种能力。展示可以放在 Panel 这边，也可以放在 Thread 这边。之前「Question 不用是独立结构、只是 Thread 里的一条消息」的决议否决掉。

**决定：**

- Question 是第五个 component，ID `Q4`，`status` 是 `open`、`answered`、`cancelled`。
- Router 能提、能读、能取消，不能改；要换问法就取消了重提。
- D75 留下的：只由 Router 提；回答先到 Router；记它是替哪个 Worker 问的，那个 Worker 的 session 里画同一张答题卡。

按建议写的，用户没有另外表态：

- 取消不抹掉数据：`status` 变成 `cancelled`，带一句原因，Thread 上那张答题卡标成已取消。Thread 只追加（D61），抹掉了 dump、load 也对不上。
- `open` 的 Question 放在 Router 栏里固定的「等你回答」区，不做成信息栏里的第五个 Panel。理由：Router 栏一直在，手机上默认也是它；回答本来就是对 Router 说话。信息栏的 Status 里照旧列出 `open` 的 Question。

### D111 答题卡的字段

我建议加四样：影响、每个 option 带一句后果、建议的理由、自由回答。

用户的话：加得有点多，一次不要搞太多。可以加影响，options 带一句后果不需要；自由回答可以。

**决定：Question 的字段是问题、影响、options、建议，加回答和取消的原因。用户可以不选 option，直接写一段话。** 影响的内容来自 Worker 的回复（Router 不了解项目），Worker 的方法里要写明：提问时说清影响和选项。

### D112 输入：附件第一版做（改掉 D40 的「不做附件」），`+component` 不做

我建议第一版不带附件，因为会话包第一版不做。

用户的话：得做。附件是比较基础的功能，开发新功能或追查 bug 大多要上传图片，工作量也不大。

**决定：**

- 用户的话可以带附件，对 Router 和对 Worker 都可以。
- `+component`（用户在 pt3 里的想法）第一版不做，放进「以后」：对象都有短 ID，用户直接写 `T3`、`F3`。
- 其余照我的稿子：默认对 Router 说，`@名字` 直通，看得出发给谁；Router 在处理时也能发，看得出是排着还是已经在看。

附件的做法是按建议写的，用户没有另外表态（写进了 `foundation/08-thread.md`「附件」和 `03`、`05`）：字节存在 host 那里，程序把副本放到设备上，话里的占位符换成路径，沿用 Issue 附件的做法；Router 看不到图片本身，只看到名字和路径，路径跟着文字到 Worker 或 Leader，由有读文件工具的 Agent 自己打开。

### D113 Router 栏还必须有的

**决定：两种看法（全部、只看对话）；上次看到哪的分界；往回翻；Router 现在的状态（空闲、在处理、出错）。** 连续几块怎么折、摘录取哪一句、要不要按 Worker 过滤，留给界面设计。

## 议题 5：Worker 栏

我提了六点，用户全部同意。

### D114 头部和 session 的显示

**决定：**

- 头部必须有：名字、role、Purpose；state、进入多久了、是不是 `stalled`；手上的 Task；Agent 和 Model、context 占用、目录；现在是第几条 session。
- session 沿用现有会话栏的画法（session item 的结构是同一份，D37）。每个 turn 最后的回复最显眼，过程折起。第一版没有 Artifacts，一个 Worker 交的 plan 或报告就在这里读。
- 换过 session 的地方有一条分界。
- 每个 turn 的回复旁边有一个入口，跳到 Router 处理这条回复的那一块。数据上 `worker.turn_end` 和 Router 那个 turn 的 entry 本来就用 `links` 连着。
- leader role 的 Worker 用同一个视图。

### D115 在 Worker 栏里说话和答题

**决定：在这里说话和在 Router 栏写 `@名字` 是同一件事（D84）。** 可以带附件，它在工作时也能发。替它问的 Question 还是 `open` 时这里画着同一张答题卡。

### D116 用户能直接对一个 Worker 做的操作只加打断

| 操作 | 谁来做 | 理由 |
|---|---|---|
| 打断它正在进行的 turn | 用户直接做 | 急刹车。一个跑偏的 Worker 不该等 Router 转一圈才停下 |
| 归档、重新启用 | 告诉 Router | 归档牵涉它手上的 Task 怎么办，是调度上的判断 |
| 换 Agent 或 Model | 告诉 Router | 同上 |

**决定：照此。** 用户打断之后 Thread 上记一条 `system.event`（`info`），被打断的那个 turn 照常作为 `worker.turn_end` 到 Router。写进了 `foundation/11-main-loop.md`、`08`。

### D117 归档的 Worker 能看不能说话

**决定：能打开它的 tab 看全部内容，不能对它说话。** 要再用，让 Router 重新启用。

### D118 Router 每个 turn 收尾时把这一轮逐件说清楚；各角色的工作方式收在 PRD 5.9

来由：D109 里用户说过，只要 Router 做完相关的事后把这一轮了解到的重要消息说明清楚，「重要的进展显示得轻」就不是问题。用户回头问这句话有没有记进文档。

当时记了三处：`foundation/11-main-loop.md`、`prd.md` 5.5、本文 D109。但只写了「把了解到的重要的事说清楚」，没写到 batch，也没有一个地方专门收对提示词的要求。

用户的话：这是我对 Router 的 prompt 的期望，希望在 prompt 里让它把每一轮发生的事都说明清楚。我们是全双工 batch 的模式，它一轮可能接收好几个消息。在一个 batch 里它做了什么，每次收尾的时候都得说清楚。

**决定：**

- 写法补全：一个 batch 里可能有几条消息，Router 在回复里逐件说明了解到了什么、自己做了什么。`foundation/11-main-loop.md` 和 `prd.md` 5.5 都改了。
- **PRD 加一小节 5.9「各角色的工作方式」，专门收对各角色行为的要求，写提示词时以它为依据。** 现在收进去的：Router 八条、leader role 的 Worker 三条（D70、D54、D71）、Worker 三条（D111、D54，加一条「最后的回复要能单独读懂」）。以后各议题里说到某个角色该怎么做，都加到这里。

Worker 的「最后的回复要能单独读懂」是我按 D72（要确认的事多在结尾）和 D114（最后的回复最显眼）补的，用户没有另外表态。

## 议题 6：信息栏

我提了六点，用户同意了五点；第 5 点（`stalled` 的标记和提醒的范围不对齐）引出了「Worker 的状态梳理」，见下一节。

### D119 Worker 的列表

**决定：**

- 每行必须有：名字、role；state、进入多久了、是不是 `stalled`；它在做什么（有 Task 显示 Task 的 ID 和标题，没有就显示 Purpose）；有替它问的 `open` Question 时标出来。
- 只列 `active` 的，归档的收起。需要用户注意的排在前面。点一行开 tab。leader role 的 Worker 就是普通的一行。
- 按 state 分组还是只排序，留给界面设计。

### D120 Status Panel 只画写的三段

**决定：只画 `goal`、`summary`、`next` 和更新时间。** Status 里现算的那部分不重复画：整个信息栏（Worker 的列表、Tasks、Flags）就是它的界面。

### D121 Tasks、Decisions、Flags 每条必须有什么

| Panel | 每条必须有 | 排法 |
|---|---|---|
| Tasks | ID、标题、`status`、进入这个 `status` 多久、Router 写的一句现状、交给了哪些 Worker、依赖哪些 Task、是不是 ready；点开看说明 | 按 `parent` 成树；`done` 和 `dropped` 收起；被 `blocking` 的 Flag 关联的标出来 |
| Decisions | ID、选了什么、为什么、谁定的、时间 | 新的在上 |
| Flags | ID、标题、影响、现在怎样、是不是 `blocking`、时间 | `blocking` 的在最前；`closed` 的收起 |

**决定：照此。** 每条都能跳到 Thread 上和它有关的 entry；Worker 行里的 Task、Task 行里的 Worker 互相能点过去。

### D122 不点任何东西就必须看到的

**决定：Worker 的列表、Status 的三段、`blocking` 的 Flag。** 对应目标 1：看清有几条线、各在做什么、谁在等我、卡在哪。其余的可以点一下才看到。Artifacts 以后放在信息栏里，第一版不画。

## Worker 的状态梳理（议题 6 里长出来的）

来由：我建议 `stalled` 的标记和 D102 的提醒范围不对齐（`idle` 提醒但不标，`waiting_router` 标但不提醒）。用户的话：Worker 相关的状态有点多，要不要单独先加急补一个对 Worker 状态的梳理。

梳理出来，Worker 身上叠着四层：存的状态（`active`、`archived`）、现算的 state（五个）、`stalled` 标记、D102 的提醒。乱在四处：`stalled` 和提醒是同一件事却有两套范围；`waiting_router` 一闪而过，几乎不会被看到；`idle` 的提醒和 `stalled` 的意思对不上；等额度、恢复中没有地方放。

### D123 state 只回答「球在谁手里」，去掉 `waiting_router`

**决定：`working`（Worker）、`waiting_user`（用户）、`idle`（没人）、`error`（坏了），加 D125 的 `waiting_system`（系统）。** Worker 回复之后直接是 `idle`；Router 积压了多少、是不是出了错，显示在 Router 自己的状态上。

### D124 `stalled` 和提醒是同一件事，三个 state 各有阈值（改掉 D87 和 D102 的范围）

我建议合成一条规则，只管 `working` 和 `waiting_user`，`idle` 不再提醒，改由提示词保证。

用户的话：`idle` 还需要提醒。`idle` 正常不会停太久：要么 Router 处理完给了它回复，要么 Router 把它变成了要用户回答的问题、最终把回复传给它。真出现 Router 忘了、忽略了的情况，`idle` 的提醒就是兜底：很可能一件事其实做完了，Router 忘了关，等一段时间被提醒，再把这个 Worker 关掉。一个 Worker 做完了事就要关闭或归档，不该一直停在 `idle`。另外 `working` 和 `waiting_user` 的规则应该不同：`working` 要比较久、超出一般的工作时长（比如半小时以上）才提醒；`waiting_user` 短得多，5 到 10 分钟就可以变成 `stalled`。

**决定：**

- 停在同一个 state 超过这个 state 的阈值就是 `stalled`：标上，同时提醒 Router，还停着就按加倍的间隔再提醒。
- 管三个 state：`working`（长，比如 30 分钟）、`waiting_user`（短，比如 10 分钟）、`idle`（短，我按 10 分钟写的，用户没有给数）。数都按实测调。
- `waiting_system` 和 `error` 不算。
- Router 的工作方式加两条（`prd.md` 5.9）：Worker 回复之后要么给下一步、要么提 Question、要么归档，做完了的不留在 `idle`；被提醒时先看它停在哪、最近有没有输出，再决定怎么办。

### D125 等额度有自己的 state：`waiting_system`

我建议不加 state，把等额度、恢复中做成 `working` 上的一句附注。

用户的话：再想想。等额度的时候它没有在工作，真的不需要一个专门的状态吗？

用户是对的：按「球在谁手里」，等额度时球在系统手里，不在 Worker 手里；标成 `working` 还会让停滞的计时照常走，Router 被提醒后可能误把它打断。

**决定（名字和范围是按建议写的，等用户确认）：**

- 加一个 state `waiting_system`：Worker 没在工作，在等一个外部条件，条件满足后自己恢复。带一句原因（比如额度几点恢复）。
- 我没有叫它 `waiting_quota`：同样性质的还有设备离线，以后可能有 Claude 保护暂停，用一个 state 加原因就都放得下。只想管额度的话，改名就行。
- 它不算停滞。进入时 Thread 上记一条 `system.event`（`info`）。Router 的工作方式加一条：Worker 在 `waiting_system` 时不打断、不换掉。
- Router 自己也可能在等额度，它的状态里加「在等系统」。

写进了 `foundation/00`、`07`、`12` 和 `prd.md` 5.5、5.7、5.9。

用户确认了（2026-11-26）：名字用 `waiting_system`，`idle` 的阈值 10 分钟。

## 议题 7：人不在场

我提了七点。用户同意前五点，改了第 6 点，第 7 点放到以后。

### D126 新建不填表单；Coordinator 存 `title`，不存目标

**决定：**

- 点新建，选一个项目，直接进到空的 Coordinator 页面，说第一句话就开始。设备和默认目录取项目的。
- foundation 里 Coordinator 存「目标」，Status 里又有 `goal`，两处重复。Coordinator 上改存一个短的 `title`，目标只留在 Status 的 `goal`。`title` 由 Router 第一次写 Status 时起，用户可以在顶栏改。

### D127 leader role 的 Worker 不自动开

**决定：Router 第一次需要项目里的判断或要拆 Task 时才开，同时最多一个 `active` 的。** 旧 PRD 是一建好就开、让它先读项目。D103 之后 Worker 可以没有 Task，「开一个 Worker 查一下 X」用不着 Leader。代价是第一次要拆任务时得等 Leader 读项目。

按建议补的，用户后来确认了：leader role 的 Worker 停在 `idle` 不算停滞（D124 的例外）。它是常驻的，Router 隔很久才找它一次；不加这个例外，它会每十分钟被提醒一次、被归档。

### D128 end 和 reopen 的界面

**决定：都在顶栏，只由用户操作。** end 要确认，确认时写明还有几个 Worker 在工作。`ended` 的整页只读。第一版不做删除。

### D129 故障怎么让用户看见

**决定：按 `prd.md` 5.8 的表。** Router 试过三步（D88）还不行、停下了：页面上一条明确的错误，并发通知，用户可以手动给它换一条 session 再试。手动换 session 的入口：Router 的在顶栏，leader role 的 Worker 的在它的 Worker 栏头部。

### D130 通知只有四种

来由：用户在 pt3 里的痛点是不断听到提示音，却不知道发生了什么。

**决定：新的 Question、Router 回了用户的话、新开了一条 `blocking` 的 Flag、Router 停下了。** Worker 触发的 turn 不通知（D109 留下的那一半）：它的回复在 Thread 上清楚地显示，用户回来读得到。`blocking` 的 Flag 接上了停滞的链条：一个 Question 等了十分钟，Router 被提醒，发现它挡着工作就开一条 `blocking` 的 Flag，用户再收到一次通知。

### D131 Coordinator 首页；第一版不伸进现有的页面（改掉 D107 的「从项目页进」）

我建议有 `open` 的 Question 的 Coordinator 出现在首页的「轮到你」里。

用户的话：先不要把它伸进现有的页面里。Coordinator 这边有要我处理的问题，就放到 Coordinator 的首页。这个首页同时承担两个功能：Coordinator 的新建、列表、管理；集中显示所有需要我处理的、和 Coordinator 相关的信息。

**决定：**

- Coordinator 有自己的首页，是一个新的页面。上面是所有 Coordinator 的列表和新建的入口，以及所有等用户处理的事：`open` 的 Question、`blocking` 的 Flag、停下了的 Router。
- 项目页、首页的「轮到你」、Workbench 里都不放 Coordinator 的东西。D107 里「项目页里有 Coordinator 的列表和新建的入口」作废。

按我的读法写的（跨项目这一条用户后来确认了）：

- 这个首页是跨项目的（「所有需要我处理的」），新建时选一个项目。
- 现有的导航里加一个到它的入口，这是唯一碰到现有页面的地方。

### D132 离开期间的摘要第一版不做，放到以后

**决定：记进 `prd.md` 第 7 节「以后」。** 第一版回来时靠「等你回答」区、上次看到哪的分界、Router 的回复这条主线，和信息栏。想听总结就问 Router。

## 议题 8：故事、不做的事、验收标准

收尾的几节是从前面定下的内容推出来的，我直接起草进了 `prd.md`。用户通读后没有改动：

- 第 6 节「故事」：三个时刻按现在的设计重写，把 Leader 按需开、没有 Proposal、Question 和 `Q1` 这样的 ID、停滞的提醒、`blocking` 的 Flag、Coordinator 首页都走到了。
- 第 7 节「以后」：改成一张表，每项写是什么、界面上放在哪、数据上已经留了什么。比议题 2 多了：离开期间的摘要、接进现有的页面、删除。
- 第 8 节「不做的事」：加了两条有意的简化（不和 Issue 的主分支排队打通，D51；不防 Agent 越权，D42）。
- 第 9 节「参考和对比」：Claude Projects（按同类产品写）、nested session、DeepSeek 的文章、herdr 加 coordinator skill。
- 第 10 节「验收标准」：27 条，分六组。
- 第 12 节「技术上的依据」：链到 foundation 的表，没核实的四项，之后另排的两项。

拿 `brainstorm-3.md` 末尾的「给新 PRD 的输入」核过一遍，逐条都有着落；其中三条的结论已经被本次会话改了：component 是五个（Question 进来了，D110）；Worker 的 state 是另外五个（D123 到 D125）；`stalled` 不只用来显示（D102、D124）。

### D133 Leader 的缓存过期了就换一条新 session（做法后来改了，见本节末尾）

来由：用户确认 leader role 的 Worker 空闲不算停滞时，加了一条规则。

用户的话：Router 准备去咨询 Leader 的时候，如果发现现有的 Leader 的缓存已经过期，应该把已有的 Leader 关闭，然后重新开启一个。

**决定：照此。** 缓存过期后再往那条长 session 里送，整段 context 要按全价重新读一遍；新开一个从数据接上更省。写进了 `foundation/12-sessions-clock-faults.md`「什么时候换」和 `prd.md` 5.9。

按建议补的，用户没有另外表态：缓存过没过期由程序算（离上一次活动多久、这个 Model 的缓存有效期多长），写在 Router 读到的 Worker 信息里，Router 自己看不到缓存。新的 Leader 是一个新的 Worker，名字不同，用工具读 Status、Task、Decisions、Flags 接上。

我另提的一种做法，等用户判断：由程序来做，当成一次换 session（D86 的机制）。要给 Leader 送输入时发现缓存过期，程序先换一条新 session 再送。Worker 还是同一个、名字不变，新 session 拿到完整的简报（含前任的回复），也不靠 Router 每次记得看。

**用户后来定了（2026-11-26，另一次会话）：由程序来做。** 上面「Router 归档再新开」的写法作废，foundation 和 PRD 已照改。

Router 来做有四个问题：

- 和 D86 重复：Leader 的 context 过阈值时已经由程序换 session，这里又加一条走 Router 的路，结果还不一样（新名字、没有简报）。
- 最常见的场景接不上：隔一个小时以上多半是在等用户。Leader 提了方案，Router 提 Question，用户两小时后答「选 B」，新开的 Leader 不知道 B 是什么，方案只在前任的回复里。
- 拦不住直通：用户用 `@名字` 或在 tab 里直接对 Leader 说话，不经过 Router。
- 没有判断的成分：Router 看不到缓存，要程序算好告诉它，它再照做。

定下的五条：

1. 程序来做，并进 D86 的「什么时候换」：给 leader role 的 Worker 送输入时，它不在 turn 里、缓存已过期，就先换一条新 session，带着简报和这条输入开始。Router 的工作方式里删掉那一条。
2. 加一个 context 的低阈值，超过了才换，数按实测调。context 很小时过期重读花不了多少，新 session 重读项目反而更慢。
3. 用户直接对 Leader 说话时一样换。Leader 的 Worker 栏头部写明「缓存已过期，下一条输入会开一条新 session」。代价是它只记得前任的回复，不记得前任读过的文件。
4. 机制不分角色，第一版只对 leader role 的 Worker 打开。Router 的缓存同样会过期，等简报的质量实测过再开。
5. 简报里「前任的回复」：最近若干条留全文，更早的每条一行。

另外改正一处：缓存的保留时长不取决于 Model，取决于 harness 写的是哪种缓存（Claude 是一小时或五分钟）。程序按观测算，现有的 Server 已经有这个数（会话的 `promptCacheExpiresAt`，`apps/server/src/agents/claude/view.ts`），新的会话包要带上。

### D134 第一件真实的工作不记；验证用真实的项目

我建议拿 Coordinator 自己的下一期开发当第一件真实的工作，写在验收标准开头。

用户的话：真实的工作到时候自己来选，现在先不要记。开发过程中做自动化测试，也得尽可能用比较真实的项目和任务；之后会提供一个合适的目录，运行自动化测试、做验证时，在那个目录下按提示词开一次 Coordinator 的对话来测。

**决定：验收标准开头改成这条验证的做法，不写第一件工作是什么。**

## 对 foundation 的改动

写 PRD 的过程中改掉的 foundation 结论，都已写回 foundation：

| 改了什么 | 决定 | 写在 |
|---|---|---|
| Worker 停滞时程序提醒 Router，不只是显示；`stalled` 和提醒是同一件事，`working`、`waiting_user`、`idle` 各有阈值 | D102、D124 | `07`、`12` |
| Worker 和 Task 是多对多（assignment），开 Worker 不要求有 Task | D103 | `09`、`05`、`07`、`11`、`12` |
| Task 没有 role | D104 | `09` |
| Question 是第五个 component，Router 能取消，字段加「影响」 | D110、D111 | `10`、`08` |
| 附件第一版做 | D112 | `03`、`05`、`08` |
| Worker 的 state 按「球在谁手里」分五个：去掉 `waiting_router`，加 `waiting_system` | D123、D125 | `07` |
| Coordinator 存 `title` 不存目标；leader role 的 Worker 不自动开，同时最多一个 | D126、D127 | `07` |
| Leader 的缓存过期了，下一条输入由程序送进一条新 session | D133 | `12` |

另外写进 foundation 的两条工作方式：Router 每个 turn 收尾时把这一轮逐件说清楚（D118，`11`）；用户能直接打断一个 Worker（D116，`11`、`08`）。
