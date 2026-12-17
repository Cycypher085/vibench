---
created: 2026-12-16
tags:
  - coordinator
  - web
  - deck
  - ui
---

# 工作页左栏能切成 Coordinator 列表

> 状态：已实现（2026-12-16）。[原型](mockups/sidebar-list.html)和各项选择都经用户评审，见[定下的](#用户定下的)。实现和下文不同的地方见[实现时的调整](#实现时的调整)，现在的行为以 `kb/docs/coordinator/ui/02-work.md`「所有 Coordinator」为准。

## PRD

### 背景

在工作页里要看别的 Coordinator，只能先回首页再点进去。同时开着几个 Coordinator 的时候，这样来回很多次。首页已经有「等你处理」和「进行中的 Coordinator」两个列表，工作页左栏只有当前这一个的信息。

用户原话：

> coordinator 侧栏，顶部，右边增加列表按钮，这是一个 toggle 按钮。点击打开时，显示列表，即让侧栏显示所有当前的 Coordinator 列表。这其实就是把首页 Deck 中“待处理”和“进行中”的 Coordinator 逻辑搬过来，并且还可以在这里直接创建新的 Coordinator。关闭这个 toggle 后，则像现在这样显示当前 Coordinator 的侧边栏信息。

### 目标

不离开工作页，就能看到谁在等、谁在做，点一下换过去，也能新建一个。

### 功能与交互

**开关**

- 在左栏头部最右边，一个列表图标。关着时悬停写「显示所有 Coordinator」，别的 Coordinator 有事时接着写「，其他的有 2 件事等你处理」。开着时写「回到这个 Coordinator 的信息」。
- 头部左侧的面包屑（Home › Coordinator 图标）开着关着都一样，位置也不动。只有开关变：开着时带底色。
- 打开后，左栏头部以下换成列表，最上面是标题「所有 Coordinator」，栏宽不变，中间栏和 Workers 栏不动。关掉后左栏和打开前一样，滚动位置和折叠都还在。
- 开着时点列表换到另一个 Coordinator，列表不闪、不重读，滚动位置留在原处。新的 Coordinator 还在读的时候，列表也在，「正在读 Coordinator」只占列表右边。
- 别的 Coordinator 等你的件数用琥珀色写在图标左边，不再写在 Home 旁边，列表开着时不写。图标的位置不随件数变，开了再关点的是同一处。
- 开着还是关着，这个浏览器一直记得。

**列表的内容**，从上到下：

| 部分 | 表达的信息 | 点了怎样 |
|---|---|---|
| 所有 Coordinator | 整个列表的标题，比下面两个部分的标题重一级。不跟着滚动 | — |
| 新建 Coordinator | 一行，带 ＋，也不跟着滚动 | 打开新建的弹窗 |
| 等你处理 | 和首页一样的事：没回答的问题、挡着工作的 Flag、停下或在等额度的 Coordinator。等得最久的在上。每条写编号和标题、是哪个 Coordinator、等了多久 | 进到那个 Coordinator 并定位：问题打开答题面板，停下了定位到停下的那一块，Flag 见下 |
| 进行中的 Coordinator | 和首页一样：状态图标、名字、带着的 Issue 编号、项目、几个在工作、等你几件、上次活动多久以前。最近有活动的在上 | 换到那个 Coordinator |
| 最近结束的 · N | 和首页一样，折着，展开后能「重新打开」 | 换到那个 Coordinator |

- 范围是所有项目。
- 当前这一个在「进行中」里有底色，读屏读作当前项，点它没有动作。它自己在等你的事也列在「等你处理」里。
- 280 宽放不下首页的排法，每种行这样排，截断的都能悬停看全：
  - **等你处理**：标题占满整行，最多两行，写一行只剩十来个字，看不出在问什么。下面是 Coordinator 的名字，等了多久在这一行末尾。项目放在悬停提示里。
  - **进行中的**：第一行是标题、Issue 编号和时间，标题只有一行。第二行是「vibench · 1 个在工作 · 等你 1」，放不下时先截项目名，「等你 1」「Router 停下了」一直看得全。
  - **最近结束的**：第二行已经写了什么时候结束，所以右边不写时间。鼠标移上去或键盘移到时第一行末尾出现「重新打开」，不能悬停的设备一直显示。

**定位到左栏时，列表自动关掉**。Flag 和 Task 的详细位置在原来的左栏里，所以点列表里的 Flag、点 Worker 上的 Task，或从通知、首页带着 Flag 或 Task 进来，都先关掉列表再定位。只在发生的那一次关，之后用户再打开就一直开着。点 Thread 里的 `T3`、`F2` 是弹窗，不影响列表。

**再点一次同一件事也有反应**。已经在当前 Coordinator、答题面板被关掉了，再点列表里那个问题，面板要重新打开。

**新建**

- 弹窗里是首页的那个输入框：选项目、写一句话、附件、选项、「开工 ↵」。打开时光标已经在输入框里。
- **项目默认选好当前 Coordinator 的**，可以换。每次打开都重新选，上次在空框里换过的项目不留。只有一种例外：上次写到一半的内容还在（文字、附件或 Issue 标签），就保留它当时选的项目，免得写给一个项目的话发到另一个；当时没选的，也选当前的。
- 弹窗宽 720，和首页输入框差不多。上边固定，展开「选项」时向下长，输入框不动，窗口放不下时整个弹窗滚动。
- 点 ✕、点弹窗外面或按 Esc 关掉，焦点回到「新建 Coordinator」。项目菜单开着时，第一次 Esc 只关菜单。
- 写到一半关掉，稿子留着。它和首页「全部」的输入框是同一份稿子，在哪边打开都接着写。
- 没有「记成 Issue」，⌘↵ 也不记。那是首页的功能，记完在这里看不到结果。
- 开工成功后弹窗关掉，进到新的 Coordinator，列表保持原来的开关状态。失败时弹窗和稿子都在，原因写在框下，和首页一样。

**各种状态**

| 情况 | 显示 |
|---|---|
| 第一次读 | 两个部分各写「正在读取…」，「新建 Coordinator」已经能点 |
| 没有在等的事 | 「没有在等你的事」 |
| 没有进行中的 | 「没有进行中的 Coordinator」，不提输入框 |
| 读失败、断线 | 沿用首页的说明和「重试」，有旧内容就接着显示旧内容。一个部分失败不影响另一个 |
| 当前这个已经结束 | 不在「进行中」里，在「最近结束的」里照样标成当前项 |
| 列表里的某个刚被别处结束或处理掉 | 随推送更新，行自己消失 |

**回首页**：从列表换过几个 Coordinator 后点 Home，仍回到最初进来时的「全部」或那个项目。浏览器后退回到上一个 Coordinator。

**换走时**：没发出的话、附件、没交的回答都留着，和现在从首页进出一样。

**手机**：不加这个开关。手机左上角的返回就到列表页，那里已经有「等你处理」、所有 Coordinator 和新建。

### 用户定下的

2026-12-16：

- **列所有项目的 Coordinator**（Q92）。没选「只列当前项目」。
- **新建用弹窗，里面是首页的输入框**（Q93）。没选「点一下直接建一个空的」。
- **弹窗默认选中当前所在的 Coordinator 的项目**（Q91 的补充）。
- **列表开着时，头部左侧的面包屑不变，「所有 Coordinator」放到下面当标题**（Q94）。第一版是把面包屑换成这几个字。
- 另外三条用户没有要改，按推荐定下（Q94）：
  - 手机不加这个按钮。没选在手机的「全局」页头部也放。
  - 等待件数从 Home 挪到列表按钮上。没选「留在 Home 上」。
  - 记住开关状态，只在这个浏览器。没选「每次进工作页都先关着」。
- **弹窗里上次写到一半的内容还在时，保留当时选的项目**（Q95），免得写给一个项目的话发到另一个。没选「一律换成当前项目」。

### 不做的事

- 不在列表里直接回答问题，不加搜索、筛选、排序、置顶。
- 不改首页两个列表的样子和内容。
- 不做左栏的收起，不改栏宽。
- 中间顶栏的开关和额度按钮归另一份规划。

### 原型

[mockups/sidebar-list.html](mockups/sidebar-list.html)，一个文件，直接用浏览器打开。从上到下：

1. **整页，可以点**：开关列表、换 Coordinator、点三种等你处理的事、新建，能切深色。
2. **左栏的各种样子**：关着、开着、「最近结束的」展开、读不到、第一次读、都是空的。
3. **新建的弹窗**：从 mobile-app 的 Coordinator 里打开（默认选好 mobile-app）、刚打开、没有建成、「选项」展开。
4. **深色**：关着、开着、弹窗。

原型用的是产品现有的样式，中间栏和 Workers 栏只是陪衬，以产品为准。新加的样式集中在 HTML 里「这次新加的样式」一段，实现时可以照抄。

### 验收标准

- 点开关，左栏在列表和当前信息之间切换，面包屑和图标都不移位，关掉后滚动和折叠都还在。
- 列表里的事和首页「全部」一致，别处有变化时自己更新。
- 连着点三个 Coordinator，列表不闪、不跳回顶部，Home 仍回到最初的来处。
- 点问题、停下了、Flag 三种事都能定位，点 Flag 时左栏切回信息。同一个问题关掉面板后再点，面板重新打开。
- 在两个不同项目的 Coordinator 里分别打开弹窗，默认选中的各是自己的项目，上次在空框里换过项目也一样。
- 从弹窗开工，进到新的 Coordinator。写到一半关掉再打开，稿子还在，首页「全部」也看得到。项目菜单能完整显示在弹窗外面。
- 刷新页面，开关的状态不变。
- 手机和 768–1023 宽的窗口上，现有的操作不受影响。

## Tech Design

### 方案

只改 Web。首页两个列表的组件 `AttentionGroups`、`CoordinatorRows` 和输入框 `StartComposer` 直接拿来用，列表关着时不发请求。

| 决定 | 理由 | 没选的 |
|---|---|---|
| 列表画在 `CoordinatorPage` 这一层，盖在左栏上 | `Work` 按 Coordinator 的 ID 重建（`key={coordinatorId}`），读的时候还会整页换成「正在读」。列表放在里面，每次切换都会闪、丢滚动位置。盖住而不是替换，原来的左栏一直挂着，滚动和折叠不用另存 | 在 `LeftColumn` 里切换内容 |
| 数据用 Deck 的接口（`useDeckAttention(null)`、`useDeckCoordinators(null)`） | 和首页同一份规则和排序，待处理的事不截断，推送刷新已经有了 | 用工作页已经在读的 Coordinator 列表，每条最多带 20 件待处理的事，规则也是另一套 |
| 新建用一个新的 Radix 弹窗套 `StartComposer`，`scope` 为 `null` | 草稿、附件、选项、失败处理都不用重写。`null` 时本来就能换项目 | 在 280 宽的栏里放输入框，工具行放不下。用 `DetailDialog`：它宽 540、垂直居中、`overflow-hidden`，展开「选项」时输入框会跳，项目菜单会被裁掉 |
| 弹窗的 `Dialog.Content` 放在 `Dialog.Overlay` 里面，滚动的是遮罩 | 弹窗自己不裁剪，项目菜单能伸到外面，「选项」很长时也滚得到。Radix 文档里有这个写法 | 弹窗里面滚动。原型第一版这样做，项目菜单被裁掉了 |
| 开关存 `localStorage`，键 `vibench.coordinator.list.v1` | 和界面设置（`ViewSettings.tsx`）同一种做法，存储不可用时只在本页有效 | 放在地址里，会进历史记录，后退变成切换开关 |

### 数据变动

没有。只多一个浏览器本地的键。

### 接口变动

HTTP、协议、`API_VERSION` 都不动。组件的 props：

| 组件 | 变化 |
|---|---|
| `AttentionGroups`、`CoordinatorRows` | 加可选的 `narrow`（`{ current: string; origin: string \| null \| undefined; onPick: (id, target?) => void }`）。不传时和现在完全一样 |
| `StartComposer` | `ref`、`onCreated` 改成可选。不传 `onCreated` 就没有「记成 Issue」和 ⌘↵。加可选的 `initialProjectId`（打开时默认选的项目）和 `onStarted(id)`（传了就由调用方跳转） |
| `LeftColumn` | 加 `list?: { open: boolean; waiting: number; toggle: () => void }`。删掉 `homeCount`，Home 的 `aria-description` 也去掉，这句话改由开关的悬停文字说 |
| `CoordinatorWorkPage` | 传递 `list`，加 `focusToken?: number` |

### 风险与待定

- **焦点**：列表盖住整个左栏，连头部一起，所以面包屑和开关在两层里各有一份（换 Coordinator 时左栏会重建，头部不能只靠它画）。切换后焦点要落到看得见的那一个，做法照 `DeckLayout.tsx` 的 `SidePanel`。
- **弹窗里的下拉菜单**：`ProjectTarget` 的菜单没有 Portal，`.crd` 又带 `container-type`，弹窗上的 `overflow` 和 `container-type` 都要去掉（原型的样式里已经去了）。Esc 先关菜单再关弹窗，要在真实的 Radix 菜单上确认，原型里的菜单是模拟的。
- **样式的作用范围**：首页的样式都写在 `.dk` 下面，颜色变量也在 `.crd.dk` 上。只给列表的滚动区和弹窗加这两个类，左栏头部仍用 `.crd`，否则开关时头部的灰会跳。`.crd.dk` 的栏布局、最小宽高和 `container-type` 要在这两处还原。
- **「正在读」的状态**：现在居中占满整页。列表开着时它只占右边，三栏的位置要写死，不能靠自动排布，否则中间栏会跑到左边。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `apps/web/src/pages/CoordinatorPage.tsx`：`CoordinatorPage` 画 `CoordinatorFrame` 和带 key 的 `Work`，`Work` 读到后画 `Opened`。等待件数是 `otherAttention(list…)`，手机传 0。Home 的去处是 `deckOrigin(location.state, meta.projectId)`。
- `LeftColumn.tsx`：头部是 Home 按钮（带件数）› Coordinator 图标，右边空着。手机上同一个组件是「全局」页。
- `AttentionGroups.tsx`、`CoordinatorRows.tsx`：`scope` 为 `null` 时是全部，行是 `Link`，来处写进 `location.state.deck`。只有 `DeckPage` 用它们。`StartOptions.tsx` 里另有一个同名的内部组件 `CoordinatorRows`，不要改错。
- `CoordinatorWorkPage.tsx`：地址里的 `?question=` 只在值变化时打开答题面板（`came !== cameLast`），`LeftColumn` 对 `?flag=`、`?task=` 也只在值变化时滚动。同一个目标再点一次没有反应。

### 逻辑变动

- **`lib/coordinator-list.ts`（新）**：开关的读写；`leftTarget(search)` 判断地址是否要在左栏定位（`flag` 或 `task`）；换 Coordinator 时带什么来处。
- **`features/coordinator/CoordinatorListPanel.tsx`（新）**：头部、标题、「新建 Coordinator」、两个列表。只有两个列表在滚动区里。整个头部抽成一个小组件，和 `LeftColumn` 共用，保证两层一模一样。还在读新的 Coordinator 时，图标的悬停文字用列表里那一行的名字。
- **`features/coordinator/StartDialog.tsx`（新）**：弹窗和 `StartComposer`。打开时把焦点放进输入框，关掉时还给「新建 Coordinator」。
- **`CoordinatorPage.tsx`**：
  - 开关、弹窗、`focusToken` 放在 `CoordinatorPage`，在 `Work` 之外。列表绝对定位在横向滚动的内容里，和左栏一起滚，最窄 1024 的规则不变。盖住时给左栏 `inert`。
  - 来处：有 `location.state.deck` 就原样带下去，没有就用当前 Coordinator 的项目，所以连续切换后 Home 不变。
  - 进页面或换 Coordinator 时地址带 `flag`、`task` 就关掉列表；点列表里的 Flag、点 Worker 的 Task 在点击时关。不要监听整个地址的变化：打开 Worker 时 `task` 还留在地址里，会误关。
  - 点当前 Coordinator 自己的事时增加 `focusToken`，问题、Flag、停下了三种定位都把它算进依赖。不要用 `location.key` 代替：打开 Issue 弹窗也会换 key，会把答题面板重新弹出来。
- **`DeckList.tsx`**：`RowContent` 在 `narrow` 时把项目名画进第二行开头。窄排法的样式写在列表自己的 css 文件里，`lists.css` 不动，首页不受影响。
- **`lib/deck-composer.ts`、`StartComposer.tsx`**：默认项目分两种情况。
  - 没有稿子：起点 `startDraft(scope)` 有四处（组件里两处，`composerUploads` 和 `submitComposer` 各一处），都用同一个带 `initialProjectId` 的起点，用户没动之前不写进稿子。
  - 有稿子但没写内容，或还没选项目：打开弹窗时把稿子的项目改成当前的，用一个纯函数判断。输入过一个字再删掉、在空框里换过项目，都会留下这样的稿子。只在打开那一刻做一次，不能每次渲染都算，否则用户在空框里换的项目会被改回去。正在提交或结果未知的稿子不动。稿子和首页共用，所以首页「全部」的空框里也会变成这个项目。
  - 当前项目的 ID 取自读到的 Coordinator，还在读时取列表里的那一行。
  - 占位文字和 `aria-label` 在没有「记成 Issue」时去掉这半句。

**路径归属和顺序**（2026-12-16 的情况）

| 工作 | 重叠的文件 | 怎么排 |
|---|---|---|
| T23（拼音选字，待提交） | `CoordinatorPage.tsx`、`CoordinatorWorkPage.tsx` 各几行，`02-work.md` | 先合 |
| `title-menu-config` 分支（已合入 master，da55aa22） | `CoordinatorPages.stories.tsx`、`02-work.md`。它重写了 `StartOptions.tsx` 和 `start-composer.css`，弹窗会直接用到，原型用的就是它的样式；`StartComposer.tsx` 它没改 | 从合入后的 master 开工。本任务不改 `StartOptions.tsx` 和它的样式 |
| 中间顶栏（`2026-12-16-topbar-quota`，规划已有，等原型） | 它改 `ThreadColumn.tsx`、`coordinator-thread.ts` 和几个新文件，没有列本任务的文件。可能重叠的只有工作页的故事和 `02-work.md` | 可以同时做，后合的一方变基 |
| T25（recap 界面，等 T24） | `CoordinatorPage.tsx`、假 Server、`02-work.md`。它拥有 `ThreadColumn.tsx`、`coordinator.css`、`mobile.css`、`MobileWork.tsx` | 本任务先做。新样式写进自己的 css 文件，不动它的四个文件 |

### 实施步骤

一个 Task 就够，从合入 T23 之后的 master 建 worktree。

- [x] 原型，并按它更新这份规划
- [x] 用户评审
- [x] 定下 Q95
- [x] `lib/coordinator-list.ts` 和它的测试
- [x] 开关和列表：切换、连续换 Coordinator、当前项、来处
- [x] 定位：自动关列表、`focusToken`
- [x] 新建的弹窗
- [x] 故事、文档：`kb/docs/coordinator/ui/00-layout.md`「头部」、`02-work.md`「左栏」、`kb/docs/web/home-and-projects.md`、`kb/docs/storybook.md`

### 实现时的调整

| 规划 | 实现 | 原因 |
|---|---|---|
| 点 Flag、点 Task 时在点击里关列表 | 地址指向的 Flag 或 Task 变了就关。用户再打开列表时从地址去掉它 | 一条规则覆盖点击、首页和通知。打开 Worker 时 `task` 没变，不会误关。地址里留着它的话，刷新又会关掉列表 |
| `focusToken` 是页面里的计数 | 写在历史记录的 `state` 里，值是点击时那一条的 `location.key` | 和地址同时变，不会先按旧地址开一次面板。地址换 key 而没有新的 `focus` 时（打开 Issue 弹窗）不算再点 |
| 点当前 Coordinator 自己的事也是普通链接 | 替换当前历史，保留打开着的 Worker | 后退要回到上一个 Coordinator |
| `narrow` 带 `origin` 和 `onPick` | 带 `current` 和 `link(id, target)` | 行仍是普通链接，能在新标签页打开 |
| 不动 `ThreadColumn.tsx` | 改了 5 行，`focusBlock` 带上 `focusToken` | 「停下了」再点一次的定位只能在它里面做 |
| 没提 | `Section` 加 `reveal`，折着的 Flags、Tasks 在定位时展开 | 左栏现在一直挂着，用户折起的 Flags 会让点 Flag 没有反应 |
| 没提 | `useCoordinator` 提到 `CoordinatorPage` 里读 | 列表要知道当前的项目，来处和弹窗都用它 |
| 故事写进 `CoordinatorPages.stories.tsx` | 单独的 `CoordinatorList.stories.tsx` | 那个文件两千多行，另外几个任务也在改 |

### 测试与验证

- **逻辑测试**：开关的读写（存的值坏了、存储不可用）；`leftTarget`；来处连续传递；弹窗选中的项目：没有稿子、稿子删空了但留着别的项目、有内容没选项目，都选当前的；有内容且选过项目（文字、附件、标签各一条）、正在提交、结果未知，都不改。没有稿子时不编辑就关掉，稿子仍是空的。
- **故事**（`CoordinatorPages.stories.tsx`，走真实的路由、数据层和假 Server）：
  - 开关前后，面包屑和开关图标的位置不变，焦点在看得见的那个开关上。
  - 打开列表，连点两个 Coordinator，列表是同一个 DOM 节点、滚动位置不变，Home 回到最初的来处。
  - 点 Flag 时列表关掉、Flag 看得见；接着再打开列表，再开一个 Worker，列表不关。
  - 当前 Coordinator 的问题：打开面板、关掉、再点，面板重新打开。
  - 在一个项目的 Coordinator 里打开弹窗，换成别的项目后关掉，再到另一个项目的 Coordinator 里打开，选中的是后一个的项目；打开后在空框里换项目，不会被改回去。
  - 从弹窗开工；失败时稿子还在。项目菜单开着时按一次 Esc 弹窗还在，再按一次关掉，焦点回到「新建 Coordinator」。
- **回归**：`DeckPage.stories.tsx`（首页两个列表和输入框不变，「记成 Issue」和 ⌘↵ 照旧）、`coordinator-narrow-desktop.test.tsx`、手机的故事。
- **对照原型**：桌面、深色、768 宽各看一遍，手机确认没有变化。
- **实机**用 `pnpm stack` 和 Sonnet：两个项目各开一个 Coordinator，来回切换，从弹窗再开一个。
- 收尾跑 `pnpm test --changed` 和 `pnpm typecheck`。
