# Coordinator 设计会话的历次结论

从 `AGENTS.md`「现在的状态」搬来。

下面各段是每次会话当时的结论，按时间排。早的不少已被后来的改掉，留着只为说明来由；**机制上最新的是 brainstorm-9 一段，和 `foundation/` 一致，只有直通被「在 Worker 的 session 里直接谈」一段（2026-12-02）改了，Artifact 被 brainstorm-11 一段改了，`charter` 被最后一段（2026-12-03）去掉了；tech-design-1 的几段是 Tech Design 的进展，最后一段（第六轮 review）是最新的，期号以第三轮那一段为准。**

**brainstorm-1 已结束。** 用户定下的：

- **Subagent 的定义**：Router 要做决定时经 MCP 开出来的一次性会话，和 Worker 一样有完整的项目访问能力，只回答一个问题，对 Router 来说像一次工具调用，做完就不再存在。它不是 harness 自带的 subagent；Worker 或 Subagent 的会话内部再运行什么 subagent，Coordinator 不监控、不干涉。
- **Coordinator 和 Issue 解耦**：不建 Issue 也能在项目里开 Coordinator，Worker 是 Coordinator 自己的会话。下一期做协同：针对一个 Issue 开 Coordinator，它的 Worker 归属于这个 Issue，显示在 Issue 的会话层级里。
- **Coordinator Server 在 Vibench Server 里**，数据相对独立。一个 MCP 服务管所有 Coordinator，按租户（一个 Coordinator 一个）隔离，连接里带租户的 ID，不另起 MCP 进程。
- **Router 一开始完全没有项目信息和文件访问**。项目内的判断原定问 Subagent（`ask_subagent`、`project_info`），brainstorm-2 改成找 Leader（见下）。
- **所有工具立刻返回**，遵循 DeepSeek 关于全双工的设计。结果作为 Trigger 回来。
- **复盘由独立的会话做**，只在出现停滞信号或用户回来时跑。
- **Worker 的提问统一用 `ask`**，关掉 harness 自带的提问和 plan mode。
- Agent 之间不直接通信：给另一个 Agent 发消息也是调 MCP 工具，由 Server 经 Dispatcher 送达。

按建议记、用户没有另外表态的：

- 复盘的形态：第一期用 Subagent，经常要追问再改成 Worker 会话。
- D6 到 D10：嵌套第一期不做、组件以 Server 为准、自动驾驶的护栏、Coordinator 整体算一个主分支持有者、名字。

没有确认或没有核实的：

- 「MCP session」读成租户、和 Coordinator 一一对应。
- Codex 上能不能拿掉 shell 工具、怎样不读 AGENTS.md。

**brainstorm-2 已结束。** 用户提了三件事（`brief-2.md`），定下的：

- **多 Agent，按角色不按人物**：Worker 就是一个 agent，跟着任务开，有名字、种类和 Purpose，不给人设。名字是标识，在 Coordinator 里永久唯一。词还叫 Worker。
- **Router 是全局的序点**：用户的话和每个 Worker（含 Leader）的回合结束都先到 Router，由它定去向：给用户、给 Leader、给另一个 Worker、回给它自己、只记下。Worker 之间不直接发消息。依据是 DeepSeek 文章的 2.1、2.2、3.2 节：直通只在输入侧，输出一律汇报给 Router。
- **Leader**：新的一种 Worker，把以前协调会话的「大脑」拿出来。读项目、做判断、拆任务、写任务说明，维护现状、Task List、决定、Blocker。对项目只读，没有调度工具，用 `propose` 交提议，Router 按 ID 执行、不改内容。它不在自己的上下文里存状态；context 快满时 Router 让它交接，再换一条。
- **Worker 有种类**：design、plan、execute、review、verify、leader，加一个不带方法的普通 Worker。
- **Router 的项目判断找 Leader**，第一期不要 `ask_subagent` 和 `project_info`。一次性的 Subagent 只留给复盘。自动驾驶时由 Leader 代答。
- **Thread 只指 Router 的记录**，由 Server 自己记：送给它的条目、它调的 MCP、它每个回合结束的返回。条目分「要回应、要处理、参考」三档，送进去时带来源和随机标记。Worker 不设 Thread，对话记录用 Server 已有的 `session_items`。
- **回合结束是所有会话统一的出口**：Router 对用户说的话就是它回合结束的返回，不加专门的工具。
- **第一期的范围**：组件是现状（status）、任务（tasklist）、决定（decision logs）、Blocker，加提问和文件。自动驾驶和复盘在界面上留好位置，标成第二步。桌面优先，手机三屏。写成了 PRD（已删，见上）。
- **顺序：先把底层做扎实，再往后做。** 系统架构、数据结构、组件的拆分定好之后才做界面设计。给设计用的 brief 就是 PRD，不另写设计文档；稿子用什么形式由用户定。

**brainstorm-3 已结束（2026-11-26）。** 十三个议题都写出了第一版，产出在 `foundation/`，讨论和决定 D27 到 D91 在 `brainstorm-3.md`。它改掉了前两次的不少结论，**不一致时以 `foundation/` 为准**。改动最大的几处：

- Coordinator 是独立的包 `packages/coordinator`，另做一个不依赖 Issue 的会话包 `packages/sessions`，旧的会话模块不动。
- Router 和 Worker 是两层。Leader 是 role 为 `leader` 的 Worker，「种类」统一叫 role。
- 没有 Proposal。Leader 只写 Task 的内容，它的建议就是 turn end 的回复。
- component 是四个：Status、Tasks、Decisions、Flags。除 Task 的内容外都由 Router 写。Blocker 并进了 Flag。
- Question 只由 Router 用 `ask_user` 提，是 Thread 上的 entry。普通的 Worker 没有 Coordinator 的工具，不连 MCP。
- MCP 的地址带 Coordinator ID，不加凭据。
- 第一版就能 end 和 reopen：全部状态都在数据里。

foundation 里有三处是按建议写的，用户没有另外表态：Router 出错时的三步（D88）；一个 Coordinator 的 session 都在同一台设备上（D52）；MCP 地址里的 `role` 和按 `name` 查到的不一致时以登记为准（D43）。

**brainstorm-4 已结束（2026-11-26）。** 基于 foundation 写出了 `prd.md`，讨论和决定 D92 到 D134 在 `brainstorm-4.md`。它也改了 foundation 八处（清单在 `brainstorm-4.md` 末尾），上面 brainstorm-3 那一段里有几句因此过时了，以 foundation 为准：

- component 是五个：Question 是 component（`Q4`，`open`、`answered`、`cancelled`），Router 能取消它，字段有「影响」。
- Worker 和 Task 是多对多，开 Worker 不要求有 Task；Task 没有 role。
- Worker 的 state 按「球在谁手里」分：`working`、`waiting_user`、`waiting_system`、`idle`、`error`。停在前两个或 `idle` 超过阈值就是 `stalled`，程序同时提醒 Router。
- leader role 的 Worker 不自动开，同时最多一个；它的缓存过期了，下一条输入由程序送进一条新 session（D133）。
- 附件第一版做。

界面上定下的：三栏（Router 栏、Worker 栏、信息栏）加顶栏；Thread 按 Router 的一个 turn 成块，Router 每个 turn 的回复都清楚地显示；`open` 的 Question 固定在「等你回答」区；通知只有四种；Coordinator 有自己的首页，第一版不伸进现有的页面。（顶栏和「等你回答」区已被 brainstorm-5 改掉，见下。）

**brainstorm-5 已结束（2026-11-26）。** 做了三版设计稿（A 线框 TUI、B 信号楼分格、C 高密度工作站），用户选 B，又在 B 上改了三轮。B 的第三版记为参考设计，下一轮换一个全新的设计思路重做。定下、并已写回 `prd.md` 的决定（下一轮继承）：

- 没有顶栏：Router 栏顶部一条顶条放 `title`、状态、换 session、end，不常用的进 ⋯ 菜单（D143）。
- Router 栏是弹性的那一栏；信息栏按自己的宽度一列或两列（D141、D142）。
- 「等你回答」只是一条通知条，点了 Thread 滚到答题卡，在 Thread 里答（D140）。
- Thread 是对话的样子：用户靠右的气泡、Agent 靠左，时间 hover 才出现，Worker 回复、动作、系统事件是一行淡字，点了浮出卡片（D144）。
- Worker session 用 Vibench 现有会话的样式（D145）。
- 输入框精简：Router 的没有发送按钮，Autopilot 是一个不带说明的开关；Worker 的是一行，点了展开成两行（D146）。

D133 原来等用户判断的那一处已经定了（2026-11-26）：Leader 缓存过期时由程序换一条 session，不由 Router 归档再新开。条件在 `foundation/12-sessions-clock-faults.md`「什么时候换」，理由和定下的五条在 `brainstorm-4.md` 的 D133。界面上多一处：Leader 的 Worker 栏头部要写明缓存已过期（`prd.md` 5.6），做界面设计时要画进去。

**brainstorm-6 已结束（2026-11-26）。** 用户给了三张 Claude Projects 的截图作为设计规范的纲领（`brief-6.md`），我画了一版，用户定为之后的参考设计（D156）：`assets/brainstorm-6-reference.html`。决定已写回 `prd.md`（5.1、5.4 到 5.8、6、7、9、11）。定下的：

- 之前的设计一律不延续：颜色、字体、部件、`apps/web/DESIGN.md` 都不用（D148，D135 作废）。像无印良品，看不出品牌；只用一横一竖的线分区，不用卡片，靠文字灰度、缩进、图标分层；彩色只表示状态。
- 浅色为主，带深色开关（D149）。
- 左栏放 component，中间是 Router 栏，右栏是 Workers（D150）；D141、D143 继承，D142 作废。
- Workers 栏用层级导航和面包屑，放大后铺满全屏、左列表右 session，不要 tab（D151）。侧栏用小标题分组（D152）。
- 输入框不标发给谁、没有附件按钮；时间 hover 时出现在消息下方（D153）。Worker session 按参考图重画，保留 PRD 5.6 的结构（D154，D145 的样式部分作废）。
- 做一版，复用上一轮的 `data.js`、`model.js`（D155）。
- 画的时候我自己定、用户随整版接受的（D157）：`title ⌄` 是唯一的菜单，换 Router 的 session 和 end 都在里面；只有 Worker 的名字是蓝色链接；Router 回复下面派出的 Worker 每个一行；Workers 列表每行第二句的取法；Agent、Model 等进 session 头部的 ⋯；「等你回答」条在输入框正上方。

**brainstorm-7 进行中（2026-11-27）。** 画布已发布，用户看过第一版、整体接受，又改了四处（D165 到 D168），已写回 `prd.md`；画成什么样写在 `ui/`（D169）。和 brainstorm-6 不一致的地方以 brainstorm-7 为准：`title ⌄` 在中间栏头部（D161，D157 那一条作废）；左栏头部是只有图标的面包屑 Home › Coordinator（D166）；收起是窄条，收起按钮在自己的栏里，窄条上 hover 浮出内容（D160、D167、D168）；Workers 栏展开时只有一个宽度（D165）；放大时 Workers 栏还是列表，Worker 的 session 在中间（D162，D151 的「铺满全屏、左列表右 session」作废）。

**brainstorm-8 已结束（2026-11-27）。** 重新设计 Thread 一个 turn 的画法，又理了状态图标，决定 D170 到 D184 在 `brainstorm-8.md`，结论在它末尾，已写回 `prd.md`（5.1、5.4、5.5、10、11）、`ui/02-work.md` 和 `ui/00-layout.md`「状态图标」。D170 让 D157 的「一块从上到下」作废：一块按真实的先后画，送进去的一批 → Router 按先后做的事 → 它的回复，答题卡在回复上面。用户选了 A（缩进）：Worker 的消息是箭头，「创建 名字」是机器人图标，「发给 名字」是纸飞机，其余工具调用连着的合成一行；答题卡写「来自 名字」；「只看对话」换成折叠，折叠时每块只留回复。第三轮用户觉得小点不好，文字里的 Worker 名字前改回 state 图标，头部加一个开关显示或隐藏它们（D179）。idle、archived 和 Task 的 `todo` 原来共用一个空心圆：idle 定了虚线圆（D180），archived 定了实心灰圆（D181），都已改进 `coord.css`。Worker、Task 都用圆，遮住文字分不出是哪种：Task 换成圆角方形（圆的是 Agent，方的是 Task），填满表示「合上了」，Coordinator 的 ended 也是实心灰圆（D182）；submitted 不用绿色，和 todo 一样是空方框，dropped 是空方框划一条线（D183、D184）。另留一套 Task 不带图标的画法作参考：done 绿勾、dropped 很浅、其余正文色（D184，`TaskAlt` 画框）。方形已改进 brainstorm-7 画布的 `coord.css`。D178 里我加的几处（开关取代「只看对话」、未回答的答题卡不折等）用户没有另外表态。brainstorm-7 画布里工作页的 Thread 还是旧画法。

**brainstorm-9 已结束（2026-11-30）。** 逐条消化了两份反思笔记（现在在 `archive/`），决定 D185 到 D208 在 `brainstorm-9.md`，已写回 `foundation/`、`prd.md`、`ui/` 的文字；备选的想法在 `alternatives.md`。两张画布随后也改了（见本节末尾）。它改掉了上面各段里的不少机制，不一致时以它和 `foundation/` 为准。定下的：

- **设计的纲领是五条**（`foundation/01-overview.md`）：约束是轻量的（D42）；Agent 自己会做的事不建抽象（D53）；重大决策交给有界的 Worker session（D185）；没有判断成分的事归程序（D186）；component 和数据结构是工具，不为它们追求强控制（D189）。
- **重大决策**：后面的工作要以它为前提、定错了就得返工或收不回来的判断。Router 不自己做，交给为它开的 Worker 或问用户。提示词里只给这个定义，不列情形、不举例。
- **Router 有两种模式**：`isolated`（默认）和 `in-project`（在项目里只读加 Bash）。只有用户能换。它的内置工具调用也记进 Thread。
- **`leader` 改名 `advisor`**：只读的判断者，不再是单例，可以同时有几个，跟着一个问题或一个阶段。
- **Task**：Router 和开了开关的 Worker（默认只有 `advisor`）都能建；内容建了不改，只能 `dropped`，级联；带着 Task 的 ID 发话时，Task 的完整内容由程序附在 Router 的话后面；标 `done` 必须带认可它的那条 entry。
- **每个 Worker 都连 Coordinator 的 MCP**，能读 Status、Tasks、Decisions、Flags（改掉 D83）。
- **Thread 是给用户看的时间线，送给 Router 的是它的子集。** Worker 对 Task 的操作（`worker.call`）只给用户看，Router 从它回复里的纪要知道。
- **`notify_router`**：Worker 在回合中知会 Router 一声（`worker.message`），不叫醒它。带开关：Coordinator 上有一组 `features`，创建时在「高级」里选。
- **Worker 正常结束的回合都叫醒 Router，没有例外；被打断的不叫醒。** 给正在工作的 Worker 发话，回合中送达；打断和发话是两个工具。
- **Purpose 改名 `charter`**：负责什么、不能碰什么、什么算做完，第一行一句话，创建后不改。Worker 的名字说它管哪一块。新 Worker 的第一条输入是一组固定的 key-value（`foundation/05-composer.md`）。
- **时钟是五种**（`foundation/12-sessions-clock-faults.md`）：提醒；停滞（只管 `working`，看多久没有输出）；空闲的提醒（只一次，不标）；Question 的时钟（Autopilot 关着时再通知用户，开着时叫醒 Router）；全局静默（还有没做完的 Task 时球必须在某处）。
- **Worker 的回复带 git 的事实**（分支、HEAD、有没有没提交的改动），由 Dispatcher 在 turn end 时观测。
- `verify` 和 `review` 有了自己的工作规范（`prd.md` 5.9）；验证的和写代码的尽量用不同的 Agent 或 Model。

按建议写、用户没有另外表态的几处，列在 `brainstorm-9.md`「这一轮的结论」末尾。

**两张画布已经改到 brainstorm-9 之后（2026-11-30）。** 提交 `730c9ba3`、`07399aad`、`571c893f`，由另一条会话的 Claude 画的第一版，**每一处怎么画用户都还没有看过**，写在 `ui/` 里。

- 词和名字：`advisor`、`charter`；Worker 的名字换成说它管哪一块的（`search-split`、`search-index`、`search-api` 等），`prd.md` 第 6 节的故事用同一套。
- 工作页的画布：新加一框「新建：选项目和「高级」」（`New.dc.html`）；`title ⌄` 里有 Router 的模式；Workers 列表写正在做的那一步；session 顶部的 `charter` 能展开，回复下面有 git 的事实；`done` 的 Task 写着谁认可的；故事的时刻三重写，不再有 `F1`。
- Thread 的画布：A 里画了知会、Worker 对 Task 的操作、`in-project` 的内置工具调用、回复行尾的 git 事实；新加一框「A · 往上翻了，有新内容」（`Follow.dc.html`）。
- 画的时候定的、要用户看的：知会算进下一块的「一批」；Worker 对 Task 的操作不算进条数、折叠时也不折；各 role 默认的 Model 是编的（`advisor`、`plan`、`design`、`review` 用 Opus，`execute`、`verify` 用 Sonnet），只为了让「非默认」的标记有例子。
- 留下的不一致：Thread 画布的结尾比工作页多走了一步（它有 `T14`、`T15`，工作页没有）；工作页的 Thread 还是旧画法，里面新补了 13:16 一块（回答 `Q1` 的气泡），Thread 画布没有这一块；`Lifeline.dc.html` 只换了名字，经过还是旧故事。

**tech-design-1 进行中（2026-11-30）。** 记录在 `tech-design-1.md`。做了的：

- 勘察了现有的会话模块、协议和 Dispatcher、Server 和 Web；把 `prd.md` 第 12 节里挡着 Tech Design 的几项测掉了：两种 harness 都连得上不记连接的 HTTP MCP 服务，Codex 的 Worker 也可以，服务重启后不用重连。
- 用户定了四件事：Tech Design 放 `kb/plans/coordinator/`、分八期（D209）；Dispatcher 起带 MCP 的 claude 时把 MCP 的主机放进 `NO_PROXY`（D210）；`/mcp` 的请求头里带凭据，地址不变（D211，改掉了 foundation 原来的「不加凭据」）；Worker 的回合结束了、后台任务还在跑时照常叫醒 Router，它算 `working`（D212）。都已写回 `foundation/` 和 `prd.md`。
- 建了 plan，做了一轮两路的独立 review（Opus xhigh 和 Astra），按结论改了：拆成十一期；会话包加 outbox，回合结束的事件先落库再交付；凭据不进进程的参数；Dispatcher 只接受回环和 Server 主机的 MCP 地址；Router 的 batch 重送时附上已经做了的调用；Claude 暂停解除后要用户点继续（D213 到 D216，是我按用户的授权定的，他没有另外表态）。
- 第 1 到 7 期的 Tech Design 写完了：协议和 Dispatcher、搬适配层、会话包的主体、会话包的恢复、Coordinator 包、接到 Server 上、提示词。第 8 到 11 期只有 PRD。
- 第 5、6 期写完后又做了一轮两路的 review，采纳的已经改进去：Router 的一个回合属于哪次尝试按「它收下了哪条输入」认；重试时没看到上一次的回合结束就换一条 session；建 batch 和送出在一个事务里；进程丢了本身不记，记恢复的结果；拆出提示词一期（D217、D218）。

界面剩下的事用户在别的会话并行做。

**tech-design-1 第三轮 review（2026-12-01）。** 用户要求每一期分别让 Neon 和 Astra review，结果和他确认之后再改。这一轮 review 了 Coordinator 包、接到 Server 上、提示词三期，六份报告，结论和用户过了一遍，他定了 D219 到 D225（`tech-design-1.md` 第 9 节）。改动：

- **分成十三期**（D221）。Coordinator 包拆成两期：第 5 期 `coordinator-loop.md` 先做主循环和它与会话包的接缝，第 6 期 `coordinator-core.md` 做 Worker、Task、其余的工具和 MCP 的转接。后面的各加一：接到 Server 上是第 7 期，提示词第 8 期，交互第 9 期，时钟第 10 期，接口第 11 期，界面第 12 期，走查第 13 期。**上面 tech-design-1 那一段和 `tech-design-1.md` 第 9 节之前用的都是旧期号。**
- **每条输入有自己的 ID**（D219，K24）：`session.send` 带 `inputId`，会话包从 claude 报回的原生消息认出它被哪个回合收下了。Router 的回复靠它认回是哪个 batch 的，经得起 Server 重启。
- **调用者的身份按会话 ID 认**（D220，K25），地址只核对。改掉了 D211 的一句，`foundation/04` 已改。
- **Router 有四种状态**：`idle`、`processing`、`waiting`（等额度、等设备、Claude 被暂停）、`stopped`（要人决定）。在等和坏了分开；重试按那一刻的事实定（`foundation/12`）。
- 没有 Claude 的设备拒绝新建（D222）；`design`、`plan`、`execute` 的方法各只写一句交什么，不写能不能改代码（D223，`prd.md` 5.9）；提示词那一期最多三轮（D224）。
- 第 1、3、4 期按结论改了；第 5 期是新写的；第 6、7、8 期重写了。`foundation/` 的 03、04、07、12 和 `prd.md` 5.8、5.9 跟着改了。

**tech-design-1 第四轮 review（2026-12-01）。** 对象是会话包的两期（第 3、4 期），Neon 和 Astra 各一路，都说要先改再实施。汇总和用户过了一遍，他回的是「都按建议来」，记成 D226 到 D232（`tech-design-1.md` 第 10 节）。两份 spec 重写了，第 1、5、6、7、9、10 期跟着接口改了。改动：

- **一条输入的送达和归属分开**（D226，K24 改写）：harness 收下了是送达；哪个回合处理了它，到回合结束才定，看 claude 的 `result.user_message_uuids`。Codex 靠推断，恰好一条候选才归，否则不标（D227）。
- **必须连上的 MCP 在第一条输入之前查**（D228，K28）：Dispatcher 启动后查一次，带在 `session.started` 上。第 1 期多了这一样。
- **让结束了的会话回来只有一条路**（K26）：按设备的队列认领，恢复的意图和要送的话都落库。有排着的输入就带着它们回来，不看自动送话。
- **几种等待分开存**（K27）：要人批准、额度的计划、等设备。「要人批准」是所有出路都要过的门，Claude 暂停解除之后不会有哪条路自己发命令。
- **只是 Agent 进程出错退出或被杀的不自动恢复**（D229），再有输入时回来。
- **事件带着发生时的事实**，使用者按事件判断，不读交付时的状态。
- 设备页列出新会话的进程挪到第 7 期（D230）；把附件送到设备挪到第 9 期（D231）。

**tech-design-1 第五轮 review（2026-12-01）。** 对象是第 9、10 期（Neon 和 Astra 各一路）和新写的第 11 期（只有 Astra，Neon 撞了额度）。用户没有逐条回汇总，定了三件事，其余让我自己定（`tech-design-1.md` 第 11 节，D233 到 D241）。它改掉了上一段里的两处：「要人批准」没有了，等待是两种不是三种。

- **Claude 暂停不管这么宽**（D233，用户）：暂停时 Router 和 Claude 的 Worker 停下就够，人做了什么不管，这个功能以后可能拆掉。「要人批准」整套拿掉（会话包的 `hold`、`resume`，第 10 期的「继续」）。暂停是「设备够不着」的一种，和离线走同一条路：要发的留着，解除之后自己接着发。**「解除之后自己接着走」是我读他的话定的**，另一种读法和怎么改写在第 11 节。
- **这一轮只在主设备上做和验**（D234，用户）：不接第二台机器，node 上的验收标准删了；新建时拒绝不在本机的项目。
- **review 的做法变了**（D235，用户）：两路 reviewer 找问题，结果由主会话自己定，不用每轮和他确认。
- 第 9、10 期整份重写，各分两步合入（9a、9b，10a、10b），不再过文档 review（D236）。等额度没到点可以手动重试，连着撞第 4 次起要人来管（D237）。换会话的阈值按 token 数（D238）。通知是「落一次、尽力投递、可能重复」（D239）。
- 回头改了源头：第 3 期的打断（三种，如实返回）、停（`stop_after`）、item 的整数 ID 和它属于第几个回合；第 4 期拿掉 `hold`；第 5 期的重试表改成三行、加一层 `store.ts`；第 6、7 期跟着改。K13、K26、K27 改写。
- 第 11 期按 Astra 一路重写，Neon review 了重写后的版本（D240），按它又改了一遍：分两步合入、各加一次 `API_VERSION`（D241）；`stableSeq` 不再被 `stray` 的回合卡住；Worker 拆成 `workers` 和 `workerStates` 两部分；读的代次写进页面那两个纯函数模块；通知的 `check` 先看 Coordinator 还 `open`。它带出上游的几处：第 3 期 `activity_since`、`item` 不带 `detail` 的选项；第 5 期 entry 上「产生它的会话」和「进了哪条会话」分成两组列；9a 的 `ended_at`、已经进了 batch 的 entry 不再标没有送出；10a 的 `ended_reason`。

**tech-design-1 第六轮 review（2026-12-01）。** 用户要的：第 5 到 8 期只用 Claude 简单再 review 一遍，着重看别的期的改动造成的影响。两个 Claude 各看两期，结果我自己定（`tech-design-1.md` 第 12 节，D242、D243）；之后用提问的方式和用户过了四件，他确认了三件、改了一件（D244）。

- **归档的 Worker 可以由用户重新启用**（D244，用户）：用户对它说话、确认之后，程序把它改回 `active`、接着用原来的会话、把话送进去。只有人能做，Router 不能。改掉了 D216 的前一半；落在第 9 期的 `say`（`reactivate`）、`foundation/07`、`prd.md` 5.6。画布上归档的 Worker 还没有输入框，没重画。
- **Claude 被暂停时新建 Coordinator 被拒**（D242，我定的，用户确认了）：现有的 409 `claude_halted`，不为暂停另写一条路。改掉了第 7 期原来的「暂停不挡新建」。
- **Worker 的 `error` 是两种**（D243，我定的，用户确认了）：恢复不了；进程出错退出、再发话会回来。`foundation/07` 和 `prd.md` 5.6 的说明跟着改了。
- 第 5、6 期补了后几期当它已经有的东西：`sendToWorker`（给 Worker 送输入的唯一入口）、K18 上的 `currentTurn` 和第 9 期加的 `blocked`、`close()`、`ownerOfSession`、最近 n 个 batch。第 9 期两处直接读会话包的改成经 K18。
- 第 6 期对「交出去了、进程没了时还没被处理的话」（`ended` 的 `handed`）记一条要 Router 处理的记录。claude 恢复后还处理不处理这样的话没有实测过，第 3、4 期收样本时确认。
- 第 7 期：验收标准 2、5 照 K24、K28 之后的行为重写；设备页不加新错误码；`agentCatalog` 按 Agent 给三种结果；两项配置不做成环境变量。第 8 期改了三处验证的看法。

**brainstorm-10 已结束（2026-12-01）。** 记录在 `brainstorm-10.md`，结论在它末尾。过了 Thread 画布上 brainstorm-9 之后画的（D250 到 D253），把工作页的 Thread 换成了 brainstorm-8 的画法，结尾跟上了 Thread 画布，Thread 画布冻结、几框都搬到工作页的画布（D254 到 D256）。上面 brainstorm-9 一段末尾「留下的不一致」已经没有了。用户说之后不用他定（2026-11-30），议题 5 起由我定，都标着「按建议，用户没有表态」：

- 工作页的画布：Worker 默认都用 Opus（D257）；session 里的 git 事实只在有变化时出现，完整的在 ⋯ 里（D258）；补画了工具调用的卡片（D259）。
- 新的一排五框（⑤ 到 ⑨，都是 `Work.dc.html` 换一个起始状态）：新建后空的（D260）、Router 停下了（D261）、End 的确认、end 之后只读（D262）、停滞的 Worker。
- PRD 第 11 节剩下的五问都定了（D263）：连续的 turn 不合并、摘录取开头、不做点了填短 ID、首页不能直接答、导航入口留给界面那一期（`kb/plans/coordinator/web.md`）。
- 用户在 ③ 上留言之后：放大时中间栏头部是面包屑 Coordinator › Worker，点 Coordinator 收回（D264）；中间栏和 Workers 栏外面一圈琥珀色的边框，表示临时的状态；灰纸改成 tweak「paper」，默认关（D265，`ui/00-layout.md`）。

PRD 里必须有的页面都画了，剩下手机一轮和几个小交互（`ui/README.md`「还没画的」）。

**实现（2026-12-01 起）。** 后端第 1–11 期由 herdr 里的协调会话一期一期派，每期用户确认后才开下一期，协调记录在 `tmp/2026-12-01-coordinator-backend/`（不进仓库）。第 1 期 session-start-options 已完成，用户确认过（协议 v23，`febdbf1d` 到 `daa23063`）：真实 claude、codex 上验收标准 1–5、8、9 通过；`interactive: false` 另外少了 `SendToProject`、`SendToProjectContext`，用户接受，验收标准 3 已照实测改（`claude-code-behavior.md` N11）。第 2 期 adapter-move 已完成，用户确认过（`1abd6a1d` 到 `a971e040`）：适配层在 `packages/sessions`，Server 原处只留转出；验收标准 3 的 `pnpm stack` 改成适配层输出的前后对照，316 条真实会话（live 只读和 dev）搬迁前后逐字相同。第 3 期 sessions-package 已完成，用户确认过（`2fc2231a` 到 `0bd2401f`）：会话包有了开、送输入、打断、停、outbox、回合结束查 git、对账和重启整理、MCP 凭据，Server 接上并和旧模块共用 Dispatcher 连接；审阅五轮签收，`sessions-real.ts` 对真实 claude、codex 通过，旧会话由 e2e 的 S14、S15、C2 守着（代替 spec 写的 `pnpm stack` 走查）。第 4 期 sessions-recovery 已完成，用户确认过（`56c44202` 到 `12c1be3a`）：会话包的恢复（门和按设备的队列、进程没了之后、空闲释放、额度和搬来的 `planWait`、设备够不着、Claude 被暂停、停之后的输入），审阅三轮签收；`sessions-real.ts` 加了杀 Dispatcher、正常重启、杀 Agent 三个场景，对真实 claude、codex 通过；旧会话的恢复由 e2e 的 S13、S15、S24、C2 守着；Claude 暂停和额度只有包的测试。第 5 期 coordinator-loop 已完成，用户确认过（`c05a4679` 到 `41574cd8`）：新包 `packages/coordinator`，有 Thread、batch、Router 的运行和四种状态、工具表和 `callTool`、Status 与 Decision、五个工具、重试和 `uncertain`、等设备等额度等暂停、Composer 的 Router 一半、读取、`onChange`、`recover()`；`@vibench/prompts` 加了发给 Router 的文字，包里有逐字快照。审阅两轮签收；验证把 8 条关键规则各改坏一处，测试都抓到。这一期没有用到真实的 claude。第 6 期 coordinator-core 已完成，用户确认过（`397db6e3` 到 `407b8180`）：Tasks、Flags、Worker 的登记、开（会话的行和开会话同一个事务）、发话和 assignment、归档、会话事件的处理和 state；其余的工具，`callTool` 认 Worker，开关关着的写调用记成被拒绝的 entry；Composer 的 Worker 一半和信息板；MCP 的转接，fixture 是对着真实 claude、codex 另录的完整请求；Router 读 Worker 的长内容按读取者的上限截断；`crd_batches.through_entry` 让回读已进 batch 的 entry 时看到建批那一刻的 Task。审阅四轮签收；验证把 9 条关键规则各改坏一处，测试都抓到（开 Worker 的事务那条补了断言之后）。这一期也没有用到真实的 Agent，Server 还没接上它（第 7 期）。第 7 期 coordinator-wiring 已完成，用户确认过（`eb90b502` 到 `1639f152`）：迁移建了 Coordinator 和会话包的表；host 的实现和新建的各种拒绝；启动的函数；`/mcp`；六个接口（API 79）；设备页的进程认得出是哪个 Coordinator 的 Router 或 Worker（只做了 Server 一侧，`ProcessPanel` 的那种行推到第 12 期，Web 这一期只收窄到能编译）；`session:inspect` 读新表；试验台 `pnpm coordinator-bench`。审阅四轮签收。`pnpm stack up --codex` 上对真实的 claude、codex 验收标准 1–3、8 和 10 的接口部分通过；验收标准 4 没过：Worker 在回合中途丢进程时，开启这个回合的那句在 `handed` 里，照第 6 期的规则记成 `act`、叫醒 Router，和验收标准 4 冲突，报给了设计会话（`relay-to-design.md` 第 19 条）。实现中报给设计会话的事在协调记录的 `relay-to-design.md`。

**在 Worker 的 session 里直接谈（2026-12-02）。** 用户设想连着在一个 Worker 的 session 里和它谈很多轮，按 D205 每轮都叫醒 Router，它会照着提示词提 Question、发话、归档。讨论和决定在 `tech-design-1.md` 第 15 节，已写回 `foundation/`、`prd.md` 和第 9、10、11 期的 spec（K29）。它改掉了上面 brainstorm-9 一段里的「没有例外」：

- **直通的两个入口去向不同**（D246，用户）：在 Router 的输入框里写 `@名字` 照旧，回复叫醒 Router；在 Worker 的 session 里说的话，和只由这种话引起的回合，都不送给 Router。规则是「回复回到发起的人那里」。
- **交回（hand back）**（D247，用户）：用户在 Worker 的 session 里点，程序让那个 Worker 给 Router 写一份总结，这份总结照常叫醒 Router。不把对话的过程转过去。
- **替它问的 `open` 的 Question 由程序取消**（D248，用户）：用户进到提问的那个 Worker 的 session 里直接说话时。
- 我定的、用户没有表态的：Worker 回了用户在它 session 里说的话就通知他（D249）；这两种 entry 数据上照记、只是不送，界面的 Thread 上只留一行；这样的 Worker 是 `waiting_user`，空闲的提醒不算它，没有时钟催用户；混着 Router 这边的输入的回合照常叫醒。
- 把这段对话作为参考送给 Router 的做法，用户定了不做，在 `alternatives.md` 第 11 条。
- 画布没有跟着改，要画的列在 `ui/README.md`「还没画的」。

**brainstorm-11 已结束（2026-12-02）。** 记录在 `brainstorm-11.md`，D266 到 D276，已写回 `foundation/`、`prd.md`、`alternatives.md`。它改掉了上面各段里的「Artifact 第一版不做」「component 是五个」「纲领是五条」：

- **「界面就是效率」是第六条纲领**（D266，用户）：这个界面是工作台唯一的入口，用户做判断要看的东西都能在这里看完。
- **Artifact 是第六个 component，第一版做**（D267，用户）：Worker 用 `submit_artifact` 交一个文件，返回 `A3`，交的那一刻存快照，交了不改。
- **显示都是推出来的**（D269 到 D271，用户）：这一回合交了哪些附在 `worker.turn_end` 上；Thread 上跟着那条回复走，没有自己的一行；答题卡上的材料由程序按「替哪个 Worker 问的」推出来，Question 不加 Router 填的字段；答题卡能就地展开那条回复的全文；左栏多一节 Artifacts。都在页面里的查看器打开。
- **底线**（D272，用户）：回复里写到的路径、设备上确实是文件的，可以点开，看到的是文件现在的样子，不是 Artifact。
- 在查看器里直接回答 Question，用户定了不做，在 `alternatives.md` 第 12 条（D275）。
- 按建议写、用户没有表态的（D268、D273、D274、D276，和 D272 改过的口径）列在 `brainstorm-11.md`「这一轮的结论」。
- 用户定了这一轮不开画布；Tech Design 还没写，要加一期，放在第 12 期之前。

**Worker 不再有 `charter`（2026-12-03）。** 读 `vs-orca/03-task.md` 时用户问起「两个工作单元」，讨论和决定在 `tech-design-1.md` 第 19 节，已写回 `foundation/`、`prd.md`、`ui/` 的文字和第 6、7、8、10、11 期的 spec。它改掉了上面 brainstorm-9 一段里「Purpose 改名 `charter`」那一条：

- **Worker 身上只有名字和 role**（D282，用户）：做什么、不能碰什么、什么算做完只写在 Task 里，这一次要它做什么写在 Router 的话里。没有了「创建时写、之后不改」的常设约束，它和重新启用（D244）、直接谈（D246）、后来的 Task 不再打架。
- **派活默认先建 Task**（D283，用户）：要划边界、要写明什么算做完的工作先建 Task；只有一次性的小事才直接开 Worker、只给一段话。并行改代码时路径的分工只写在 Task 里。是提示词里的引导，程序不检查。
- **话和输入**（D284，用户）：Router 写的叫 `message`（话），拼好送进 session 的叫输入（input），不用 Prompt 指 Router 写的话。
- 我定的、用户没有表态的四处列在第 19 节末尾（`advisor` 的问题写在话里、Workers 列表的兜底、简报里开它时的那段话不压、没有 Task 的话里不要求写三件事）。
- 已实现的第 6、7 期要改代码（删列、`API_VERSION`），spec 里加了没打勾的步骤。画布没改，在 `ui/README.md`「还没画的」。

**第 8 期走查之后：Task 的生命周期（2026-12-03）。** 第 8 期三轮走查没过，开发那边暂停、请设计会话分析（`tmp/2026-12-01-coordinator-backend/p8-design-handoff.md`）。用户要求一切以 foundation 为依据，先分清实现的问题和设计的问题：实现的由我定，设计的逐项确认。讨论和分类在 `tech-design-1.md` 第 20 节，已写回 `foundation/09`、`07`、`prd.md`、第 6、8 期的 spec。三处设计问题的根是 D282、D283 之后 Task 成了默认的工作单元，`09` 的定义还按「可选的一层计划」写：

- **`done` 是终点**（D285，用户）：之后的改动建新 Task，原来的认可照旧成立。借 Orca 的「结算之后不变，后续是新 Task」。
- **验证不是一个 Task**（D286，用户）：是同一个 Task 交给 `verify` 或 `review`，`submitted` 就是「交了，等验证」，「做它的 Worker」按 role 认。
- **没结束的 Task 不能因为归档失去最后一个做它的 Worker**（D287，用户的说法）：程序拒绝；换人先交再归档，转向先 `dropped`。验证者不算「做它的」、后台任务只写在提示词里，是我在这条下面定的。
- **开第 4 轮**（D288，用户），越过 D224 的三轮上限，和 D282 到 D284 并成一版。
- 实现层我定的一组（第 7、8、15、17、18 条，RV8-01、03、05，程序的提示）列在第 20 节。Router 重新启用归档的 Worker 记进了 `alternatives.md` 第 14 条。

**Coordinator 的定位（2026-12-03）。** 用户问了六个关于 Orca 的问题（`tmp/2026-12-02-orca-research/brief-discussion-2.md`），事实补进了 `vs-orca/03`、`04`。查下来，Orca 的长期运行分 Bot、Item、Run 三层，寿命各不相同：Run 安静一天就被删，长期的在 Bot。Orca 的 Task 本质上是一次派活的记录，和我们的 Task 不是一个东西。讨论和决定在 `tech-design-1.md` 第 21 节，已写回 `foundation/01`、`prd.md`（2、7）、`alternatives.md` 第 15 条：

- **一个 Coordinator 是有目标、会结束的一次协作**（D289，用户同意我的建议）：可以跨几天，做完就 end。几周地跟一个项目、跨任务甚至跨项目，留给以后 long running 那一层：一个长期的 Agent 拿着 Issue，需要时开 Coordinator。Coordinator 的设计只按「几天、几十个 Task」来量。
- **`read_status` 里的 Tasks 暂时不压**（D290，用户）：以后要改时，做完的最多列 10 条，加一个参数取完整的列表（`alternatives.md` 第 16 条）。
- **Coordinator 不做 journal**（D291，用户）：Thread 和 `done` 的 Task 已经是记录，留给 long running。

**Task 的 notes（2026-12-03）。** 用户想借 Orca 的 `task-update --note`。查了源码，Orca 是覆盖写、结算清空的；用户要只往后加的记录。讨论和决定在 `tech-design-1.md` 第 22 节，已写回 `foundation/`（00、04、08、09、10、11）、`prd.md`（5.2、5.6、5.7、5.9，第 40 条）、`ui/`，以及第 6、8、9、10、11、12 期的 spec：

- **Task 的 notes 是只往后加的记录**（D292，用户）：每条是谁、什么时候、一句话。Router 用 `set_task_status` 写的现状也并进来，最新的一条就是现状。这是「面向用户的面板由 Router 把关」的例外，`status` 照旧只由 Router 改。
- **谁能写、谁能读**（D293，用户同意我的建议）：每个 Worker 都有 `add_task_note`，程序在调用时查它手上有没有这个 Task、Task 有没有结束。谁能读 Task 谁就能读 notes，`read` 带最近 10 条。不进 Thread。和 `notify_router` 并存，只是进度就写 note。Workers 列表第二行不改（用户）。
- **Worker 的 session 顶部有手上 Task 的小条**（D294，用户）：带最新一条 note，不限作者。
- 第 6 期要改代码（一张表、一个工具、去掉 `crd_tasks.note`），第 11 期要加 `API_VERSION`。说明在 `relay-to-dev.md`，还没转。画布没改。
- 不改代码，不改 spec。

**从 Orca 的 Bot 拿的两条（2026-12-03）。** 讨论和决定在 `tech-design-1.md` 第 23 节，已写回 `foundation/04`、`12`、`prd.md`（5.5、5.9，第 41 条）、`ui/02-work.md` 和第 9、10、11、12 期的 spec：

- **提醒的工具改名 `set_reminder`**（D295，用户）：原名 `remind_me` 的「me」分不清是谁。「留了提醒就不触发全局静默」原来就有；第 10 期的 Router 提示词加一句：等外面的事就留提醒，等用户就提 Question。
- **没到点的提醒显示在中间栏头部下面的信息条**（D296，用户）：只能看，到点或取消就消失。数据是第 11 期已有的 `reminders`。画布没画。
- **Question 的问题写成一行**（D297，用户同意我的建议）：`ask_user` 的说明里写，先不校验长度。
