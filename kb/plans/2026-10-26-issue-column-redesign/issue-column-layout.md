---
created: 2026-10-26
tags:
  - spec
  - web
  - workbench
  - design
---

# Issue 栏的区块、会话列表和头部

[总 plan](index.md) 的第一期。共用的规则（标签＋纸面、按钮放内容底部、黄框只给待你处理、动态放在底色上）写在总 plan 里，这里不重复。设计稿在 [`mockups/`](mockups/)。

## PRD

### 背景

见总 plan。这一期只改 Workbench 的 Issue 栏，不动数据：会话列表 info 里的 context 占用要等第二期。

### 目标

- Issue 栏从上到下：头部，然后是待你处理、会话、额度、worktree、验收记录、Issue 信息、动态，每一块都是同一种结构。
- 会话从一条横向的会话条，改成一条一行、可以展开的列表。
- 头部只露出此刻该做的操作，往下滚动后收成一行。

### 功能与交互

#### 整栏

- 头部固定在栏顶，下面的内容在栏里滚动，和现在一样。
- 头部下面的确认和提示（验收通过、取消时 Agent 还在工作的打断确认，worktree 没合并的确认，操作失败的提示）位置不变，在头部和第一块之间。
- 区块的顺序：待你处理、会话、额度、worktree、验收记录、Issue 信息、动态。没有内容的块不出现，和现在一样：没有等你的事就没有待你处理，草稿没有会话，主分支 Issue 没有 worktree，没交过验收结论就没有验收记录。
- 每一块的标签：记号、标题、数量或原因。各块写的是：

| 块 | 记号 | 标签里的数量或原因 | 标签右边 |
|---|---|---|---|
| 待你处理 | 白灯（出错时红灯） | 等你的原因，如「plan 等你审阅」「验收没通过」「提问」「回合结束」 | 等了多久、哪条会话 |
| 会话 | 会话图标 | 「N 条」 | — |
| 额度 | 额度图标 | — | — |
| worktree | 分支图标 | worktree 现在的状态，和现在卡片上的状态牌说法相同 | — |
| 验收记录 | 验收图标 | 「共 N 次」 | — |
| Issue 信息 | 文档图标 | — | — |
| 动态 | 列表图标 | 「N 条」 | 「隐藏细节」开关 |

#### 待你处理

- 黄框浅黄底，标签和纸面连成一体。
- 里面的内容和按钮和现在一样：plan 审阅、提问、出错、等待额度、回合结束、打断、需要恢复、重新打开、验收通过、验收没通过、验收没给结论，各自的卡片都不变，只换外框。
- 「看完整的报告和产物」照样滚到验收记录；动态里「在上方「待你处理」里回复」照样滚到这里。

#### 会话

一条会话一行，从旧到新排。表头是：灯、#、名称、info、状态。

- **每一行**：
  - 灯：这条会话的进程状态，和现在会话条上那一块的灯相同。
  - #：第几条会话，等宽。
  - 名称：会话的 name，原样，等宽加粗。
  - info：模型 • 时长（几点开始）。例如「opus-5-5 • 12 分钟（11:00 起）」。模型写简称，去掉 `claude-` 这样的前缀。时长在会话还在进行时是已进行多久，结束了是用了多久，跟着时间走。第二期在模型和时长之间加上 context 占用。
  - 状态：现在的状态（工作中、等你回答、空闲、已停止、出错），加上标记：验收结论（通过、不通过）、「待验收」、主会话的「当前」。
  - 行尾一个展开箭头。
- **展开**：
  - 一次只展开一条。
  - 进入 Issue 时展开会话栏正在显示的那条，默认是主会话。
  - 点另一行：选中这条会话（会话栏换到它，地址记住它，和现在点会话条一样），同时展开它。
  - 点已经展开的那一行：收起，会话栏显示的会话不变。
  - 键盘上下键在行之间移动，回车或空格展开。
- **展开后的卡片**：在这一行下面，占满列表的宽度，有边框和浅色底（不用阴影，设计规范不用投影），内容从卡片左边开始排。内容和现在的小卡片相同，换成卡片的排法：
  1. 标题：会话的 title；没有 title 时是第一条消息的第一行；读取中是占位；都没有时写「没有标题」。
  2. 一行小字：Agent、完整的模型名、effort、回合数。
  3. 总结的第一句；还没有总结时，是上一回合怎么结束的，加上 Agent 最后一段话的开头。
  4. Agent 在工作时，它此刻在做什么（琥珀灯）。
  5. 等你回答时，等的是什么（白灯）。
  6. 这条会话申请了验收、还在等回合结束时：「回合结束后开始验收」和「取消」。
  7. 验收会话：结论、第几次、交上的时间、报告的第一段、产物的缩略图。
  8. 最后是「在会话栏打开」：会话栏折起或是抽屉时把它打开，显示这条会话。
- **新建会话**：列表最后一行是「＋ 新建会话」，样子和会话行一样，没有边框。点它打开新建会话的弹层，和现在的「+」一样。Issue 已结束时没有这一行。
- 会话多的时候（比如 8 条），列表照常往下排，不横向滚动，也不折叠。

#### 额度

Issue 在等额度、但等你的原因不是额度时（比如已经搁置了），这一块出现，内容和现在 Issue 栏里那个额度框相同，换成区块的外框。等你的原因就是额度时，额度显示在待你处理里，这一块不出现，和现在一样。

#### worktree

- 内容和现在的 worktree 卡片相同：分支、目标分支、领先和落后、改动、冲突、是否已并入、上次查看的时间，主设备离线的说明。
- 状态牌从卡片里移到标签上。
- 卡片上的操作（刷新、合并、重建、回收，强制回收的确认）放到纸面最下面。
- 手机 Issue 页上的 worktree 卡片不变。

#### 验收记录

- 标签写「验收记录 · 共 N 次」。
- 版本切换（版本 1、版本 2…）在纸面最上面，内容和现在一样：结论、第几次、交上的时间、报告全文、全部产物。
- 交上它的会话不再是标签旁边的按钮，改成纸面最下面一行：「由验收会话 #3 acceptance 交上」和「打开这条会话」按钮。

#### Issue 信息

- 不再折叠，一直展开。之前记住的折叠状态不再起作用。
- 字段和现在一样：描述（过长时折起，可以展开）、验收标准、Agent 验收和「修改」、Agent、工作区、依赖、被依赖、plan、推回主设备的分支、创建时间等。

#### 动态

- 标签没有边框，标题下面一道细线，内容直接在底色上，比上面的块多空出一点距离。
- 内容和现在一样：新的在上，「隐藏细节」，「显示更早的 N 条」，定位到会话。
- 指向待你处理的那一行改成黄框浅黄底。

#### 头部

左边从上到下三行：

1. **标题**，粗体，太长时折行。
2. **项目 / 类别**，小字，项目名可以点，去项目页。
3. **状态行**：
   - 状态牌，和现在一样：草稿、进行中、待验收、出错、等待额度、已完成、已取消……
   - 一句现状，按顺序取第一个成立的：
     - 有等你的事时：灯、原因、「等了 3 分钟」，出错时是红灯。
     - Agent 在工作时：琥珀灯、「Agent 在工作」、哪条会话、已进行多久。
     - 已结束时：什么时候验收通过或取消的。
     - 草稿：「还没启动」。
   - 「已搁置」「无描述」这些牌子照旧，排在后面。
   - 最后是「· 今天 11:00 创建」。

右边的操作，只露出此刻该做的那一个，其余收进「⋯」：

| Issue 的情况 | 露出来的 | 「⋯」里的 |
|---|---|---|
| 草稿 | 「编辑」「启动」（主按钮） | 没有「⋯」 |
| 进行中，等你的事本来就能验收通过（回合结束、验收通过等你确认） | 「验收通过」（主按钮） | 取消 Issue、搁置 |
| 进行中，其他情况 | 只有「⋯」 | 验收通过、取消 Issue；有等你的事时还有搁置 |
| 已完成、已取消 | 「重新打开」 | 没有「⋯」 |

- 「⋯」菜单里每一项写一句后果：验收通过「结束 Issue，记为已完成」，取消 Issue「结束 Issue，记为已取消」，搁置「先不处理，移出待你处理」。
- 会话栏是抽屉的时候（窗口较窄），右边最前面多一个「会话」按钮，和现在一样。
- 按下后的「验收中…」「取消中…」「搁置中…」、草稿启动时的提示，都和现在一样。

**往下滚动后**：

- 往下滚过待你处理之后，头部收成一行。没有待你处理时，滚过会话这一块之后收起。
- 这一行依次是：状态牌、标题（一行，放不下省略）、黄色小块、右边的操作（和展开时相同）。
- 黄色小块只在有等你的事时出现，写灯和原因，点它滚回待你处理。
- 滚回顶部时，头部展开成三行。

#### 窄栏和深色

- Issue 栏最窄时（1280 宽的窗口里约 460px），头部按钮不挤标题，标题照常折行；会话行的 info 放不下时从后往前省略，名称和状态不省略；展开的卡片照常排。
- 深色主题下，黄框换成深色里同样醒目、又不刺眼的黄；其余颜色照现有的深色。

#### 加载和出错

- 各块读取中、读取失败时显示什么，和现在一样，只是放进新的外框里。
- 卡片里的时间线还没读到时，第 3 项先空着，读失败写「读不到会话记录」，和现在的小卡片一样。

### 不做的事

- 会话列表 info 里的 context 占用：第二期做。
- 待你处理里各种卡片的内容和按钮。
- 手机 Issue 页、右边的会话栏、左边的侧栏。
- 各块的折叠：除了会话的展开和描述的展开，各块都不能折叠。
- 不加新的操作。

### 验收标准

1. 有三条会话、验收没通过的 Issue：从上到下是待你处理、会话、验收记录、Issue 信息、动态；除动态外每一块都是标签＋纸面，标签里的记号、标题、数量或原因和上表一致。
2. 待你处理是黄框浅黄底，标签和纸面连成一体；它里面的卡片和按钮和改之前相同。
3. 动态没有纸面，标题下面一道细线，内容在底色上；它指向待你处理的那一行是黄框，点了滚到待你处理。
4. 会话列表每行有灯、#、名称、info（模型 • 时长（几点起））、状态和标记；进入 Issue 时展开的是主会话。
5. 点另一条会话：它展开，原来那条收起，会话栏换到这条，刷新页面后还是这条。
6. 点已展开的那条：它收起，会话栏不变。
7. 展开的卡片有边框和底色，内容从卡片左边开始，依次是标题、Agent 配置和回合数、总结或上一回合、等你的事；验收会话还有结论、报告第一段和产物；最下面是「在会话栏打开」。
8. 列表最后一行「新建会话」打开新建会话的弹层；Issue 结束后没有这一行。
9. 有 8 条会话时，列表一行一条，全部看得到，不横向滚动。
10. 验收记录：版本切换在纸面顶部，「打开这条会话」在纸面底部，标签旁边没有按钮。
11. worktree：状态牌在标签上，刷新、合并等按钮在纸面底部；手机 Issue 页的 worktree 卡片没变。
12. 额度：Issue 搁置后仍在等额度时，额度是单独一块；等你的原因是额度时，它在待你处理里，没有单独一块。
13. Issue 信息不能折叠，字段和改之前相同。
14. 头部三行：标题；项目 / 类别；状态牌、现状、创建时间。草稿、plan 等审阅、Agent 在工作、验收通过等你确认、已完成五种情况下，右边露出的操作和「⋯」里的操作和上表一致。
15. 「⋯」里每项有后果说明；Agent 在工作时点验收通过，头部下方照样出现打断确认。
16. 往下滚过待你处理后头部收成一行，有黄色小块，点它回到待你处理；滚回顶部后头部展开。
17. 1280 宽的窗口里，头部按钮不挤标题，会话行的 info 从后往前省略。
18. 深色主题下 1 到 17 同样成立，黄框醒目、不刺眼。

## Tech Design

只改 `apps/web`，不动 Server、协议和 `packages/http`。路径都相对 `apps/web/src/`。设计稿里的 CSS 是样式依据（类名是稿子自己的，不要照搬），实现用现有的 token 和组件。

### 现状

- **Issue 栏**（`features/workbench/IssueColumn.tsx`）：外层是名为「Issue」的 region（故事里的 `findIssueColumn` 靠它找）。`IssueHeader` 在滚动容器外面；滚动容器是它下面那个 `overflow-y-auto` 的 div。容器里依次是：`EndConfirm`/`UnmergedConfirm`、`lifecycle.notice`、`Sessions`（会话条 `SessionBar` 加小卡片 `SessionCard`，没有会话时不渲染）、`PendingAction`（key 是 `${reason}:${since}`，换关注就重新挂载）、`UsageLimitBox`（关注就是额度时不渲染）、`WorktreeCard`、`AcceptanceRecord`、`IssueMeta`、`IssueActivity`。
- **各块现在的外框**：

| 块 | 文件 | 外框 | region 名 |
|---|---|---|---|
| 待你处理 | `features/workbench/PendingAction.tsx` | `section#pending-action`，Touched Enamel 底的卡片；标题 h3 是原因（`HEADING`） | 待你处理 |
| 会话条 | `features/workbench/SessionBar.tsx` | 横向 `tablist`「Issue 的会话」，每块 `role=tab`，后面一个「+」（aria 名「新建会话」） | 无 |
| 小卡片 | `features/workbench/SessionCard.tsx` | `section`「选中的会话」，整张卡是一个按钮（「在会话栏打开 #n name」）；下面挂 `RequestRow`、`CardVerdict`（`features/acceptance/SessionAcceptance.tsx`），用去掉边框的方式接在卡片下 | 选中的会话 |
| 额度 | `features/session/UsageLimitPanel.tsx` 的 `UsageLimitBox` | caution 框，标题是 **h2**「额度用完了」 | 额度用完了 |
| worktree | `features/worktree/WorktreeCard.tsx` | 卡片，头部 h3「worktree」加状态牌，底部 `Actions` | worktree |
| 验收记录 | `features/acceptance/AcceptanceRecord.tsx` | `section#acceptance-record`，标题行、版本 tablist「验收的版本」，每版一张卡（tabpanel），卡头右边「交上的会话」按钮 | 验收记录 |
| Issue 信息 | `features/workbench/IssueMeta.tsx` | radix `Collapsible` 卡片，触发按钮名「Issue 信息」，折叠记在 `metaCollapsed` | 无 |
| 动态 | `features/workbench/IssueActivity.tsx` | 已经在底色上：h3「动态」、条数、「隐藏细节」 | 动态 |

- **手机 Issue 页**（`pages/IssuePage.tsx`）也用 `UsageLimitBox` 和 `WorktreeCard`，它们的默认样子不能变。
- **选中会话**：`features/workbench/workbench-context.ts` 的 `sessionId`（地址参数 `session`，主会话时去掉），`selectSession(id)` 只换会话、不打开会话栏，`showSession(id)` 还会展开折起的会话栏或打开抽屉（`pages/WorkbenchPage.tsx` 的 `IssueDetail`）。`IssueColumn` 的 `Sessions` 在 `sessionId` 不是这个 Issue 的会话时退回主会话。
- **布局记忆**：`lib/workbench-layout.ts` 的 `{ sidebar, session, sidebarCollapsed, sessionCollapsed, metaCollapsed, activityDetailsHidden }`，逐项读，不认识的键忽略。
- **头部**：`IssueColumn.tsx` 的 `IssueHeader`、`AttentionTag`、`HeaderActions`、`DraftActions`。草稿启动的提示（`desk.notice`）现在在头部里面。会话栏是抽屉时（`sessionBeside` 为假）头部多一个「会话」按钮（`openSession`）。
- **组件库**（`components/ui/`）没有 dropdown-menu、accordion、tabs；`radix-ui` 1.6.7 已在依赖里，`components.json` 的 style 是 `radix-nova`。`components/ui/popover.tsx` 有，无阴影。
- **token**（`index.css`）：浅色在 `:root`，深色在 `@media (prefers-color-scheme: dark)`；Tailwind 名在 `@theme`。没有黄色的 token，最接近的是 `caution-ground`（色相 85）和 `lamp-amber`（色相 75）。
- **会话的数据**：`packages/http/src/sessions.ts` 的 `Session` 有 `agent`、`model`、`effort`、`observedModel`、`name`、`title`、`turns`、`busy`、`waitingForUser`、`createdAt`、`endedAt`。灯和说法在 `lib/session-card.ts` 的 `sessionLamp`，时长 `sessionSpan`，`lib/format.ts` 的 `formatSpan`、`formatWhen`、`formatClock`。验收的标记 `lib/acceptance.ts` 的 `verdictOf`、`requestOf`，样子 `features/acceptance/verdict.tsx` 的 `VERDICT`。没有把模型名缩短的函数。
- **故事的辅助函数**在 `features/workbench/workbench-story-kit.ts`：`findIssueColumn`、`findPending`、`findSessionPane`（**整页找名为「会话」的 region**）、`rememberLayout`。

### 方案

新增一个区块外框组件 `IssueSection`，Issue 栏的每一块都用它包起来，各块自己的外框去掉。会话条和小卡片换成新的 `SessionList`：一条一行，展开的那条下面是改写过的 `SessionCard`。头部重写，「⋯」用 shadcn 的 dropdown-menu，露出哪个操作由一个纯函数决定。滚动后收起用一个监听滚动容器的 hook。

关键决定：

1. **外框做成一个组件，不是一组 CSS 类**：标签、region 名、id、三种样子（纸面、待你处理、历史）集中在一处，各块只传内容。被否决：每块各写 Tailwind 类，三处以上就会走样。
2. **region 名由外框给，内层不再起名**：一个名字只出现一次，否则 `findByRole('region', {name})` 报「找到多个」。会话这块的 region 名用「Issue 的会话」，**不能叫「会话」**：`findSessionPane` 在整页找名为「会话」的 region，约 95 处调用会全部失败；另有 6 处断言「没有名为会话的 region」。标签上显示的文字仍是「会话」，用 `aria-label` 而不是 `aria-labelledby` 指到标签。
3. **待你处理的黄色是新 token，不是琥珀色**：新增 `pending-edge`、`pending-ground`、`pending-ink` 三个，浅色取设计稿的值（`oklch(0.84 0.15 95)`、`oklch(0.975 0.045 98)`、`oklch(0.45 0.08 85)`），深色另定（底色接近 `oklch(0.27 0.045 95)`，边接近 `oklch(0.72 0.13 95)`，字接近 `oklch(0.86 0.1 95)`，实现时按对比度调）。色相 95 和琥珀灯（75）、caution（85）分开。灯仍然是白灯，所以「等你永远是白灯」这条规则不破；DESIGN.md 加一条：黄框只用于待你处理，它不是灯。
4. **不用投影**：DESIGN.md 的 Mechanical Depth Rule 不许投影。用户说展开的卡片「加底色或浅色阴影」，取底色（Pressed Paper）加 1px Register Rule 边。「⋯」菜单和收起后的那一行也不加投影：菜单用 Register Paper 加 Field Rim 边，收起的一行靠下边的 Panel Seam。设计稿里画了阴影的地方都按这条改。
5. **会话行不读时间线**：每行只用 `Session` 上已有的字段（name、模型、时长、灯）。标题、结果、尾行要读时间线（`useSessionTitle`、`useTimeline` 会订阅推送并读第一页），只在展开的卡片里读，和现在只有选中的那条读一样。所以行里不放标题，这正好是设计的样子。
6. **点行用 `selectSession`，不用 `showSession`**：和现在点会话条一样，不打开会话栏；卡片底部的「在会话栏打开」才用 `showSession`。展开状态是 `SessionList` 的本地 state，默认等于 `Sessions` 算出的显示中的会话；显示中的会话从外面变了（从动态定位、新建会话后 `selectSession(undefined)`），展开跟着它走。点已展开的行只把本地 state 设为空，不动 `sessionId`。
7. **露出哪个操作由纯函数决定**：`lib/issue-header.ts` 的 `headerActions(issue)` 返回 `{ shown: ('edit' | 'start' | 'accept' | 'reopen')[]; menu: ('accept' | 'cancel' | 'shelve')[] }`。规则照 PRD 的表：草稿 `edit, start`；结束了 `reopen`；进行中且 `attention` 的 reason 在 `lib/attention.ts` 的 `attentionTasks` 里带 `accept`（现在是 `turn_end`、`acceptance_passed`），露出 `accept`，菜单 `cancel` 和（有关注时）`shelve`；其余只有菜单 `accept, cancel` 和（有关注时）`shelve`。现状一句由 `headerState(issue, main, now)` 返回。两者都有行为测试。
8. **收起看滚动位置，用滞回**：头部在滚动容器外面，收起会让容器变高。规则是滚过分界就收起，`scrollTop` 回到 8px 以内才展开，中间不来回切。分界是待你处理这块的底边，没有它时是会话这块的底边，两者都没有时不收起。实现成 `features/workbench/use-compact-header.ts`：在滚动容器上监听 `scroll`（passive，rAF 合并），比较 `scrollTop` 和分界元素的 `offsetTop + offsetHeight`。被否决：IntersectionObserver，分界在内容里，到底部时容器变高会让 `scrollTop` 被夹回去，来回触发。
9. **「⋯」用 shadcn 的 dropdown-menu**：在 `apps/web` 运行 `pnpm dlx shadcn@latest add dropdown-menu`，它用已有的 `radix-ui`，不加新依赖；生成后按 DESIGN.md 改样式（Register Paper、Field Rim 边、4px 圆角、无投影）。每项是标题加一行 Faded Ink 的后果说明。

### 数据变动

- 没有 Server 和协议的变动。
- 布局记忆去掉 `metaCollapsed`：`lib/workbench-layout.ts` 的类型、默认值和读取都删掉这一项。旧记录里的这个键会被忽略，不用改存储键的版本。
- `index.css` 加三个 token（浅色、深色、`@theme` 各一处）。

### 逻辑变动

**新文件**

- `features/workbench/IssueSection.tsx`：`IssueSection({ id?, name?, title, mark, note?, aside?, look = 'paper' | 'pending' | 'history', children })`。
  - 渲染 `section`（`aria-label` 默认是 `title`，`name` 可覆盖，会话这块传「Issue 的会话」）；`id` 放在 section 上（`pending-action`、`acceptance-record` 照旧）。
  - 标签是 h3：`mark`（图标或灯）、`title`（15px 700）、`note`（13px 700 Faded Ink；`pending` 时用 `pending-ink`）。`aside` 在标签右边、纸面外面。
  - `paper`：Register Paper 纸面、1px Panel Seam，左上角直角，其余 4px；标签同底同边，盖住纸面上边那一段。`pending`：标签和纸面都是 2px `pending-edge`、`pending-ground` 底。`history`：标签无边无底，下面一道 Panel Seam 细线，内容在底色上，上方多空 8px。
  - 动画和投影都没有。
- `features/workbench/SessionList.tsx`：`SessionList({ issue, shown, onSelect, onOpen, onNew? })`。
  - 表头一行（灯、#、名称、info、状态，12px 700 Faded Ink），然后每条会话一个 `SessionRow`，最后（Issue 没结束且有 `onNew`）一行「＋ 新建会话」按钮，aria 名「新建会话」。
  - `SessionRow`：一个 `button`，`aria-expanded`、`aria-controls` 指向它的卡片；aria 名沿用现在会话条那一块的写法（`#n name，灯的说法，…，当前会话`），故事里按名字找行的地方不用重写匹配规则；`data-session-id`、`data-lamp`、`data-verdict` 保留。列宽照设计稿：灯 18px、# 26px、名称 92px、info 自适应、状态自适应、箭头 16px。
  - info：`sessionInfo(session, now)`（放在 `lib/session-card.ts`，有测试）返回 `{ model, span, startedAt }`；模型取 `session.model ?? session.observedModel`，用 `shortModel` 去掉开头的 `claude-`，都没有时写 Agent 的名字（`features/session/AgentSelector.tsx` 的 `agentLabel`）。时长 `formatSpan(sessionSpan(...))`，开始时间同一天写 `formatClock`，否则写 `formatWhen`。一行显示，`truncate`，所以放不下时从后往前省略。
  - 状态：`sessionLamp(...).label`；`waitingForUser` 且说法不是「等你回答」时补「等你回答」；有验收结论时加 `VERDICT` 的结论标；`requestOf` 有值时加「待验收」；主会话加黑色小铭牌「当前」。
  - 键盘：上下键在行之间移焦点，Home/End 到首尾；回车、空格是按钮本身的行为。
  - 展开：见「方案」第 6 条。展开的卡片紧跟在它的行后面，在同一个列表项里。
- `features/workbench/use-compact-header.ts`：见「方案」第 8 条。返回 `compact: boolean`。
- `lib/issue-header.ts`：`headerActions`、`headerState`，见「方案」第 7 条。
- `components/ui/dropdown-menu.tsx`：shadcn 生成后改样式。

**改动**

- `features/workbench/IssueColumn.tsx`
  - 顺序改为：确认和提示、`PendingAction`、`Sessions`、额度、worktree、验收记录、Issue 信息、动态。
  - `Sessions` 改成 `IssueSection`（name「Issue 的会话」，title「会话」，note「N 条」）包 `SessionList`；`onSelect = selectSession`，卡片的打开用 `showSession`，`onNew` 打开 `NewSessionDialog`（同现在）。
  - 额度：`IssueSection`（title「额度」）包 `UsageLimitBox` 的无外框形态。
  - 头部改写：
    - 展开时三行：h2 标题；`项目 / 类别`（项目是现在那个 Link）；状态牌、`headerState` 的一句、「已搁置」「无描述」牌、`· 创建时间`。
    - 右边按 `headerActions` 渲染：露出的按钮用 `size="sm"`（32px）；「⋯」是 `size="icon-sm"` 的 secondary，aria 名「更多操作」，打开 `DropdownMenu`，每项调用原来的 `lifecycle.accept`、`lifecycle.cancel`、`lifecycle.shelve`，按下后的「验收中…」等文字照旧。
    - `sessionBeside` 为假时最前面的「会话」按钮照旧。
    - 草稿启动的提示从头部里面移到滚动容器顶部的提示位置，和 `lifecycle.notice` 放在一起。
    - 收起时一行：状态牌、h2 标题（`truncate`）、黄色小块（有 `attention` 时；按钮，aria 名「回到待你处理」，点了 `scrollIntoView` 到 `#pending-action`）、同样的操作。展开和收起只渲染其中一个，标题 heading 在页面上始终只有一个。
- `features/workbench/PendingAction.tsx`：外层 `section` 换成 `IssueSection`（look `pending`，id `pending-action`，title「待你处理」，mark 白灯或红灯，note 是原因，aside 是等了多久和会话名）。原来 `HEADING` 里的原因句不再是 h3，放进 note。各任务的内容和按钮不动。key 仍在 `IssueColumn` 上。
- `features/workbench/SessionCard.tsx`
  - 不再是整张按钮，改成卡片（Pressed Paper 底、1px Register Rule 边、4px 圆角，占满列表宽）。
  - 内容顺序：标题（15px 700，可折行）；一行小字（Agent、完整的模型名、effort、回合数，Agent 和模型的说法沿用 `features/session/SessionConfiguration.tsx` 的写法）；总结或结果；尾行；等你回答；`RequestRow`；`CardVerdict`；底部「在会话栏打开」（ghost 小按钮，aria 名仍是「在会话栏打开 #n name」，调用 `onOpen`）。
  - 区域名「选中的会话」保留在卡片上，`data-title` 等标记保留。
  - 去掉开始于、已进行这两项：它们移到了行的 info。
- `features/acceptance/SessionAcceptance.tsx` 的 `CardVerdict`、`SessionCard.tsx` 的 `RequestRow`：去掉「接在卡片下面」的边框和圆角，改成卡片里用一道 Register Rule 隔开的一段。`CardVerdict` 只有 `SessionCard` 用。
- `features/session/UsageLimitPanel.tsx`：`UsageLimitBox` 加 `bare?: boolean`，为真时不画 caution 框和 h2，只画内容；不传时和现在一样（手机页）。
- `features/worktree/WorktreeCard.tsx`：加 `bare?: boolean`，为真时不画卡片和头部，状态牌由新导出的 `WorktreeStatePlate` 交给 `IssueSection` 的 note；`Actions` 留在内容最下面。不传时和现在一样（手机页）。
- `features/acceptance/AcceptanceRecord.tsx`：外层换成 `IssueSection`（id `acceptance-record`，title「验收记录」，note「共 N 次」）；版本条放在纸面最上面；每一版不再是单独的卡片；「交上的会话」按钮从卡头移到这一版的最下面：「由验收会话 `#n name` 交上」加 secondary 小按钮「打开这条会话」，aria 名仍是「在会话栏打开 #n name」。
- `features/workbench/IssueMeta.tsx`：去掉 `Collapsible` 和折叠按钮，换成 `IssueSection`（title「Issue 信息」）；字段不动。
- `features/workbench/IssueActivity.tsx`：外层换成 `IssueSection`（look `history`，title「动态」，note 条数，aside「隐藏细节」按钮）；内层 section 去掉 region 名。指向待你处理的那一行（`data-shape="waiting"`）改用 `pending-edge`/`pending-ground`。
- `features/workbench/workbench-context.ts`、`pages/WorkbenchPage.tsx`、`lib/workbench-layout.ts`、`features/workbench/use-workbench-layout.ts`：删掉 `metaCollapsed` 和 `setMetaCollapsed`。
- `features/workbench/SessionBar.tsx`：删除。它只在 Issue 栏用；`SessionBar.stories.tsx` 里仍然成立的断言（灯、结论、待验收、当前、等你回答的标记、键盘）搬到新的 `SessionList.stories.tsx`。
- `features/workbench/workbench-story-kit.ts`：加 `findSessionList`（region「Issue 的会话」）、`sessionRows`、`sessionRow(name)`、`expandedCard`，替换各故事文件里私有的 `findBar`、`blocks`、`barBlock`、`pick`。
- `index.css`：三个 `pending-*` token。
- **文档**：
  - `apps/web/DESIGN.md`：
    - 新增区块外框（标签加纸面、三种样子）和 pending 黄色 token 的说明；在 The One Meaning Rule 旁写明黄框不是灯。
    - Workbench 一节重写 Issue column header、Session bar 和 Session card（改成会话列表和展开的卡片）、Pending action、Acceptance record、Issue details（不再折叠）、Activity（外框）。
    - 写明「区块的操作放在内容底部」。
  - `apps/web/AGENTS.md` 的 Workbench 段落：
    - 「会话条和小卡片」改成会话列表；
    - 布局记忆去掉 Issue 信息的折叠；
    - 详情区状态去掉 `metaCollapsed`；
    - 加一句「会话这块的 region 名是『Issue 的会话』，不能叫『会话』」。

### 实施步骤

- [x] 1. **外框和 token**：`index.css` 的 pending token，`IssueSection`，一个只渲染三种样子的故事。DESIGN.md 先写外框和黄色的规则。
- [x] 2. **各块换外框，调整顺序**：待你处理、额度（`bare`）、worktree（`bare`）、验收记录、Issue 信息（去掉折叠和 `metaCollapsed`）、动态。更新受影响的故事（待你处理的 h3 名、额度的 region 名、「Issue 信息」按钮当顺序锚点的地方改用 region、`workbench-view.test.ts`）。`pnpm test` 全绿。
- [x] 3. **会话列表**：`sessionInfo`、`shortModel` 的测试和实现；`SessionList`、改写的 `SessionCard`、`RequestRow`、`CardVerdict`；删 `SessionBar`；故事辅助函数和全部用到会话条、小卡片的故事。`pnpm test` 全绿。
- [x] 4. **头部**：`headerActions`、`headerState` 的测试和实现；dropdown-menu；新头部；`use-compact-header`；更新用到头部按钮的故事（「验收通过」不露出的情况改成先开「⋯」再按菜单项，`getAllByRole('button', { name: '验收通过' })[0]` 这类依赖头部按钮排第一的写法改成在头部里找）。`pnpm test` 全绿。
- [x] 5. **窄栏、深色、文档、截图**：1280 和 1440 两种宽度、浅色和深色各截一遍，存到 `tmp/<日期>-issue-column-layout/`；补完 DESIGN.md 和 `apps/web/AGENTS.md`；`pnpm typecheck`、`pnpm test`。

### 测试与验证

行为测试（`apps/web/test/`，先写测试再实现）：

- `issue-header.test.ts`：`headerActions` 对草稿、结束、每一种关注原因、没有关注时的结果；`headerState` 对有关注（含出错）、主会话在工作、已结束、草稿的结果。
- `session-card.test.ts` 加 `shortModel`、`sessionInfo`：带 `claude-` 前缀和不带、只有 `observedModel`、都没有时退回 Agent 名；进行中和已结束的时长；跨天的开始时间。

故事（每种状态一个故事加断言，跑在 `pnpm test` 里）：

| PRD 验收标准 | 故事 |
|---|---|
| 1、2、3 | `IssueColumn.stories.tsx` 新增「验收没通过的整栏」（场景 `acceptanceSettled({ verdict: 'fail' })`）：各 region 的顺序，除动态外都有纸面，待你处理用 pending 样子，动态的等你一行点了滚到 `#pending-action` |
| 4、5、6、7 | `SessionList.stories.tsx`：默认展开主会话；点另一行后它展开、`sessionId` 变、原来的收起；点已展开的行收起、`sessionId` 不变；卡片各行（含验收会话的结论和产物，场景 `acceptanceSettled`）；行的灯、结论标、待验收、当前（场景 `sessionLamps`、`acceptanceChain`） |
| 8 | `SessionList.stories.tsx`：「新建会话」打开弹层；结束的 Issue 没有这一行 |
| 9 | `SessionList.stories.tsx`：场景 `manySessions`（10 条），每行可见，列表没有横向滚动 |
| 10 | `AcceptanceRecord.stories.tsx`：版本条在纸面里，「打开这条会话」在最后、在会话栏打开对应会话 |
| 11 | `WorktreeColumn.stories.tsx`：状态牌在标签里、按钮在纸面底部；`WorktreeCard.stories.tsx`（手机）不变 |
| 12 | `IssueColumn.stories.tsx` 现有的额度故事：搁置后是名为「额度」的一块；关注就是额度时没有这一块 |
| 13 | `IssueColumn.stories.tsx`：没有「Issue 信息」折叠按钮，region 在 |
| 14、15 | `IssueColumn.stories.tsx`：草稿、plan 等审阅、Agent 在工作、验收通过等你确认（场景 `acceptanceSettled({ verdict: 'pass' })`）、已完成各一个故事，断言露出的按钮和「⋯」里的菜单项；Agent 在工作时从菜单验收通过出现打断确认 |
| 16 | `IssueColumn.stories.tsx`：滚动容器滚过待你处理后出现收起的一行和「回到待你处理」，点它后 `#pending-action` 在容器顶部附近；滚回 0 后三行头部回来 |
| 17、18 | 截图验收（步骤 5），在 1280 宽和深色下看 |

截图验收看故事。整体在真实数据下的样子到 `dev` 组里开一个有几条会话的 Issue 看一遍。

### 风险与待定

- **故事改动面大**：按 region、tab、头部按钮找元素的断言散在约 15 个故事文件里（会话条的 tab 约 40 处、「验收通过」约 36 处、`findPending` 约 40 处）。步骤 2、3、4 各自改完就跑全量，不要攒到最后。
- **收起的头部会改变滚动容器的高度**：`IssueActivity.stories.tsx` 里有断言滚到待你处理后它离容器顶部不超过 40px，头部在容器外，所以不受影响；但要确认收起和展开不会在临界位置来回切。
- **深色下的黄框**：浅色的值来自设计稿，深色要实际看过再定，既要醒目又不能比白灯还亮。
- **和另外两份 plan 撞车**：`2026-10-26-follow-up-sessions.md`（Code Review 会话、会话条上的「待 Code Review」、Issue 栏新增「Code Review 记录」）和 `2026-10-26-self-acceptance.md`（普通会话交过结论也按结论着色）都改 `IssueColumn.tsx`、会话条和 `AcceptanceRecord.tsx`。后合并的一方负责适配：如果这一期先合并，它们的会话标记加在 `SessionList` 的状态列，「Code Review 记录」用 `IssueSection`；如果它们先合并，这一期把它们加在会话条上的标记搬到状态列。开工前看一眼 `git log`，有冲突先告诉用户。
- **`RequestRow`、`CardVerdict` 的样子**：原来靠去掉边框接在卡片下面，改成卡片里的一段后，深色下的分隔线要看过。
