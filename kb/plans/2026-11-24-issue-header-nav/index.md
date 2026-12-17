---
created: 2026-11-24
tags:
  - web
  - workbench
  - issue-page
  - header
---

# Issue 头部改成一行：区块导航、Issue 概况和 Issue 信息

## PRD

### 背景

Issue 栏出现在手机和桌面的 Issue 页、Workbench、钉住的窗口里。它的头部现在有两种样子：

- **展开**：三行。第一行是标题，第二行是项目链接，第三行依次是工作流状态牌、运行状况那句话（「回合结束 等了 11 分」「Agent 在工作 已进行 5 分」）、排队牌或占用牌、「没有描述」「已搁置」两块牌子、创建时间。右边是快捷按钮和「⋯」。
- **收起**：往下滑之后收成一行，依次是状态牌、截短的标题、「回到待你处理」的小块、快捷按钮。

这样有四个问题：

1. **标题出现两次**：Issue 页的顶栏面包屑里已经有标题，头部又写了一遍，桌面上最明显。
2. **手机上头部太高**：展开的头部占三四行，内容一开头就被挤到下半屏；收起的那一行左边又空出一大片。
3. **到不了别的区块**：「回到待你处理」要等待你处理滚出视野才出现，而且只能回到那一块。页面一长（会话、产物、验证记录、动态），想去别的块只能一路滑。
4. **工作区的情况看不全**：头部只有排队牌和占用牌。worktree 的领先、改动、冲突，只能在列表上的 worktree 标签和页面中间的 worktree 那块看到，打开 Issue 之后要往下找。

设计稿是画布 https://claude.ai/artifact/D5PpyDbamwvvaYZnXws4Af 里的 A 方案第 4 版，副本在 `mockups/`：

| 文件 | 画的是 |
|---|---|
| `Main.dc.html` | 手机 worktree Issue，打开时在顶上 |
| `A-phone-toc.dc.html` | 手机，排队中，打开目录 |
| `A-phone-info.dc.html` | 手机，占用主分支，Issue 信息抽屉 |
| `A-desktop.dc.html` | 桌面，占用主分支，点概况里的占用牌打开排队卡片 |
| `A-desktop-info.dc.html` | 桌面 worktree Issue，打开 Issue 信息 |
| `A-header-states.dc.html` | 八种工作区：桌面和手机的概况、Issue 信息顶上那一块 |
| `A-decisions.dc.html` | 手机头部的快捷按钮、运行状况、两块牌子 |

前一份 plan「排队和 worktree 标签」（[`../2026-11-17-queue-and-worktree-badges/index.md`](../2026-11-17-queue-and-worktree-badges/index.md)）把排队牌和占用牌放在了头部；这次把它们挪进 Issue 概况，牌子本身和点开后的排队卡片都不变。

### 目标

- 打开 Issue 第一眼就能看到：现在在等什么，用的哪个工作区（排队、占用、worktree 的情况），当前是哪条会话，最近什么时候有动静。
- 读到任何位置都能一下跳到任意区块，或者查看完整的 Issue 信息，不用滑回顶上。
- 头部只占一行，标题只在一处出现。

### 功能与交互

#### 1. 标题与顶栏

- **Issue 页**（手机和桌面）：标题只在顶栏的面包屑里，头部不再写标题。
- **手机顶栏**：一行「‹ 项目 / #编号 标题」。项目名限宽，超出部分省略；标题占满剩下的宽度，超出也省略。点「‹ 项目」回到项目。顶栏右边的按钮照旧。
- **桌面顶栏**：照旧。
- **Workbench 的 Issue 栏**：这里没有面包屑，在头部上面多一行标题（编号加标题，一行，超出省略，悬停看全文）。
- **钉住的窗口**：窗口自己的标题栏已经写着编号和标题，不再另加一行。

#### 2. 头部

头部固定一行，不随滚动展开或收起。它和正文同宽、左右对齐：桌面上正文最宽 780，居中，头部也一样。

- **手机**：左边是区块导航，右边是 ⓘ、最多一个主按钮（见第 3 节）和「⋯」。Issue 栏宽不到 560px 时都按手机算，Workbench 里拉窄的 Issue 栏也一样。
- **桌面**：左边是区块导航，右边依次是 ⓘ、工作流状态牌、快捷按钮、「⋯」。
- **ⓘ**：信息图标加创建日期（「11月20日创建」「今天创建」），悬停看完整的创建时间，点了打开 Issue 信息（第 6 节）。
- **状态牌**：和今天一样，点开选工作流状态。手机的头部没有状态牌，要到 Issue 信息里改。
- **放不下时的让位顺序**（Workbench 拉窄、钉住的小窗口）：
  1. 区块导航去掉附注（「等了 11 分」这类）；
  2. ⓘ 只留图标；
  3. 再窄就和手机一样：状态牌收进 Issue 信息，快捷按钮按手机的规则。

  区块导航的名字最后才截断。

#### 3. 快捷按钮与「⋯」

「⋯」里有哪些操作不变，以下只说哪些按钮露在外面。

- **桌面**：快捷按钮照旧全部露出：
  - 草稿的「编辑」「启动」；
  - 能结束时的「确认通过」或「完成」；
  - 已结束的「重新打开」。

  会话栏是抽屉时（768 到 1024 宽），「会话」排在快捷按钮最前面。
- **手机**：最多露一个主按钮，草稿露「启动」，已结束露「重新打开」。露出主按钮时，ⓘ 只留图标。
  - 「确认通过」「完成」放进「⋯」，排第一项。待你处理的卡片上有同一个按钮。
  - 「编辑」放进「⋯」。
- 按钮上的进行中文字照旧（「启动中…」「正在从主设备获取代码…」「重新打开中…」）。手机上放不下时，区块导航的名字截断让位。

#### 4. 区块导航

- **显示**：写着现在读到哪一块，随滚动更新。
  - 内容是区块的图标和名字。桌面上还有附注：会话几条、产物几批、动态几条、worktree 的 ↑3 *、排队第几位。
  - 读到待你处理时，名字是原因（「回合结束」「验证通过了，等你确认」），用原因所属分类的颜色和方形色标；桌面附注写等了多久。
- **worktree 目录不见了**：worktree 那块照今天的规则挪到最上面，导航读到它时是红色的「目录丢失」。
- **目录**：点导航打开目录，桌面是下拉，手机是底部弹层。
  - 列出这个 Issue 现有的区块，没有内容的块不列。
  - 当前那一项打勾，待你处理那一项带分类色标。
  - 点一项就滚到那一块，目录关上。点第一块会滚到最顶上，Issue 概况也露出来。
- 它取代今天收起的头部里那个「回到待你处理」。

#### 5. Issue 概况

位置在内容区顶上、第一个区块上面，是一行字，直接写在背景上，不做成卡片，随内容一起滚走。从左到右：

1. **工作区**
   - **worktree Issue**：列表上那枚 worktree 标签：↑ 领先，↓ 落后，* 有改动；会冲突时是琥珀色，目录不见了是红色，还没创建是虚线。点开是 worktree 详情，和在列表上悬停时看到的是同一张。
   - **主分支，占着**：占用牌「⧗ 占用主分支 · 3 小时」。
   - **主分支，排队中**：排队牌「⧗ 排队中 · 第 2 位」。
   - 占用牌和排队牌点开都是主分支排队卡片，和今天头部点开的一样，顺位和「释放主分支」都在里面。
   - **worktree 合并在排队**：worktree 标签和排队牌并排，各点各的。
   - **主分支，没占用也没排队**：写「主分支」。
2. **牌子**：还没写描述的草稿有「没有描述」，搁置的 Issue 有「已搁置 · 原因」。
3. **当前会话**：一盏灯、会话的编号和名字、「· 共 N 条会话」，点了跳到会话那块。
   - 灯的颜色和呼吸与会话列表里主会话那一行一样：Agent 在工作时呼吸；等你时是原因所属分类的颜色，等待额度时是黄色；已完成是完成色，已取消是熄灭的灰。
   - 草稿写「还没启动」。
4. **时间**：
   - 平常写「5 分钟前更新」，取 Issue 最近一次有动态的时间，悬停看具体时间；
   - 已结束写「11月24日完成」或「11月24日取消」；
   - 草稿写创建时间，如「今天 09:12 创建」。

手机上一行放不下就折行。

#### 6. Issue 信息

**打开方式**：点 ⓘ 打开，桌面是和正文同宽的下拉，手机是底部抽屉；也可以在正文里滚到「Issue 信息」那块。三处是同一张卡片，内容一样，桌面和手机也一样。

**卡片顶上**是一块浅底，写现在的情况，依次是：

- **状态**：工作流状态牌，能点开改。
- **工作区**：
  - **主分支，没占用**：写「主分支 · 没有占用」，能改时带「改成 worktree」。
  - **占用中**：显示占用牌，下面一行一个列出排队的 Issue（顺位、编号、标题、在等什么、等了多久），再下面是「释放主分支」和「释放后 #117 开始」。
  - **排队中**：显示排队牌，写谁占着（编号、标题、在做什么、占了多久），带一个链接「立即开始、取消排队在「排队」那块 ›」。
  - **worktree**：依次是：
    - 「worktree」加 worktree 状态牌（使用中 / 目录丢失 / 未创建）；
    - 任务分支 → 目标分支；
    - 领先、落后、改动、冲突各写一行说明；
    - 上次查看的时间；
    - 链接「合并、Rebase 在「worktree」那块 ›」。

    目录不见了时写红色的说明；还没创建时写启动时会建什么。
  - **合并在排队**：在 worktree 的内容上加排队牌，并写「等 #112 释放主分支后合并」。
- **会话**：灯、当前会话的编号和名字、运行状况那句话（「Agent 在工作 · 已进行 5 分」「回合结束 · 等了 11 分」「等待额度 · 17:00 重置后继续」「已结束」），链接「共 N 条 ›」跳到会话那块。草稿写「还没启动」。
- **时间**：「5 分钟前更新 · 11月20日 16:54 创建」；已结束的写「11月24日 10:02 完成 · 11月20日 16:54 创建」。

**下面是原来的几行**：描述、额外验收要求、初始会话、后续会话、Agent、依赖、被依赖、plan、交付。原来下面那行「工作区」挪进了顶上那块；最后一行「创建时间」去掉，并进了「时间」。

卡片里的链接跳到正文的某个区块时，下拉或抽屉同时关上。

#### 7. 边界情况

- **草稿**：
  - 区块导航停在第一块；
  - 概况是工作区、「没有描述」（如果还没写）、「还没启动」、创建时间；
  - 手机头部露「启动」。
- **已结束**：
  - 概况的时间写结束的日期；
  - 手机头部露「重新打开」；
  - 结束时主分支已经放开，所以不会有排队牌和占用牌。
- **worktree 目录不见了**：
  - 概况里的 worktree 标签是红色，区块导航是红色的「目录丢失」，Issue 信息的工作区写红色的说明；
  - 「确认通过」「完成」照今天的规则不出现。
- **内容很短、滚不动**：头部和概况一直都在，导航停在第一块。
- **宽度变化**（手机转横屏、拖动 Workbench 的分栏）：按第 2 节的让位顺序。
- **后退回到 Issue**：滚动位置照今天的规则恢复，区块导航跟着显示恢复后读到的那一块。

### 不做的事

- 不改「⋯」里有哪些操作，只按第 3 节调整手机上哪些按钮露在外面。
- 不改排队卡片、worktree 详情、待你处理，以及各区块本身的内容。
- 不改 Workbench 的分栏和会话栏。
- 不改顶栏里面包屑以外的部分。
- 不改列表、看板、侧栏卡片上的标签。
- Issue 信息不加新的编辑功能，改描述仍从「编辑」进表单。

### 验收标准

1. 桌面 Issue 页的标题只在顶栏出现一次；Workbench 的 Issue 栏头部上面有一行标题；钉住的窗口里标题只在窗口的标题栏出现一次。
2. 手机顶栏是一行「‹ 项目 / #编号 标题」，项目名和标题再长也各自省略，不折行。
3. 头部在任何滚动位置都是同一行，不会展开或收起。
4. 手机头部只有区块导航、ⓘ、最多一个主按钮和「⋯」。
5. 桌面头部从左到右是区块导航，然后是 ⓘ、状态牌、快捷按钮、「⋯」。
6. 滚动时，区块导航写的是当前读到的那一块。读到待你处理时写原因的名字、用分类色；worktree 目录不见了时是红色的「目录丢失」。
7. 点区块导航会打开目录（桌面下拉、手机底部弹层），里面列出现有的区块并标出当前项；点一项会滚到那一块，目录关上。
8. 内容区顶上有一行 Issue 概况，不是卡片，包含工作区那一项、牌子、当前会话和会话总数、时间；手机上放不下时折行。
9. 概况里的占用牌、排队牌点开是主分支排队卡片，worktree 标签点开是 worktree 详情，会话那一项点了跳到会话那块。
10. 头部不再有排队牌、占用牌、「没有描述」「已搁置」牌和运行状况那句话。
11. 点 ⓘ，桌面出现和正文同宽的下拉，手机出现底部抽屉。两者的内容和正文里的 Issue 信息卡片一致，顶上依次是状态、工作区、会话、时间。
12. 在 Issue 信息里能改工作流状态；占用主分支时能释放；卡片里的链接会跳到对应的区块，同时关上下拉或抽屉。
13. 手机上，草稿露「启动」，已结束露「重新打开」，这时 ⓘ 只有图标；「编辑」「确认通过」「完成」都在「⋯」里，其中「确认通过」「完成」排第一项。
14. 桌面的快捷按钮和今天一样露出；768 到 1024 宽、会话栏是抽屉时，有「会话」按钮。
15. 概况里会话那一项的灯，颜色和呼吸与会话列表里主会话那一行一致；已结束的 Issue 时间写「11月24日完成」或「11月24日取消」；草稿写「还没启动」。
16. 头部放不下时，按「导航附注 → ⓘ 的文字 → 状态牌收进 Issue 信息」的顺序让位，不出现横向滚动或重叠。
17. 从别的页面后退回到 Issue 时，滚动位置恢复，区块导航显示恢复后的那一块。

## Tech Design

只改 `apps/web`，不动 Server、协议和 HTTP 结构，不加 `API_VERSION`。改之前先读 `apps/web/AGENTS.md`，以及 `kb/docs/web/workbench.md` 的「Issue 栏」和「头部」两节。

### 现状

**Issue 栏的结构**：`apps/web/src/features/workbench/IssueColumn.tsx`。

- **四处共用**：`IssueColumn` 由手机和桌面的 Issue 页（`pages/IssuePage.tsx`）、Workbench（`pages/WorkbenchPage.tsx`、`features/workbench/panes.tsx` 的 `IssueBesideSession`）、钉住的窗口（`features/form-dock/DockBody.tsx`）共用。
- **区块依次是**：
  - `StateChangeConfirm` 和几条提示（`NoticeLine`、`BehindNotice`）；
  - 待你处理：目录丢失时是 worktree 卡片，`id="pending-action"`；否则是 `PendingAction`；
  - `QueueNotice`（排队）；
  - `Sessions`（`id="issue-sessions"`）；
  - 额度；
  - worktree；
  - `ArtifactsSection`（`features/artifacts/`）；
  - 两个 `SubmissionSection`（`features/submissions/`）；
  - `IssueMeta`；
  - `IssueActivity`。
- **区块的框**：每块的框是 `features/workbench/IssueSection.tsx`，有 `title`、`mark`、`note`，其中只有两块有 `id`。

**头部**：`IssueColumn.tsx` 里的 `IssueHeader`，分展开和收起两种样子。

- **展开**：
  - 标题；
  - `Whereabouts`（项目链接）；
  - `WorkflowStatePicker`；
  - `Standing`：按 `lib/issue-header.ts` 的 `headerState` 写运行状况；
  - `QueueBadge`、`HoldBadge`（size `lg`，在 `features/queue/QueueBadge.tsx`）；
  - `NoDescriptionPlate`、已搁置的 `Plate`；
  - `Made`（创建时间）；
  - 右边是 `HeaderActions` 和 `MoreActions`。
- **收起**：
  - 状态牌；
  - 截短的标题；
  - `BackToPending`，用的是 `PendingAction.tsx` 的 `scrollToPending`；
  - 快捷按钮，按栏宽经 `compactActions` 把「确认通过」挪进「⋯」。
- **收起由谁决定**：`features/workbench/use-compact-header.ts` 量滚动，调用 `lib/issue-header.ts` 的 `headerFold`。手机 Issue 页经 `WorkbenchContext` 的 `foldEarly`（`features/workbench/workbench-context.ts`）提早收起。
- **露在外面的按钮**：由 `headerActions` 决定（`ShownAction`：edit / start / accept / reopen；`MenuAction`）。

**Issue 信息**：`features/workbench/IssueMeta.tsx`。

- 一个 `IssueSection`，里面是一列 `Fact`：描述、额外验收要求、初始会话、后续会话、Agent、工作区、依赖、plan、交付、创建时间。
- 工作区那一项是 `WorkspaceFact`：写主分支或 worktree，带「改成 worktree」。

**排队和 worktree**：

- `features/queue/QueueCard.tsx` 有 `QueuePopover` 和 `QueueCard`，后者由 `PlaceRows`、`HolderRow`、`ReleaseFoot` 组成，需要项目的 Issue 列表；
- `features/queue/QueueControls.tsx` 的 `QueueNotice`，带「立即开始」「取消排队」；
- `features/worktree/WorktreeBadge.tsx`：列表上的 worktree 标签，悬停或按下时用 Popover 打开 `WorktreeDetail.tsx`。

**会话列表的灯**：`lib/session-card.ts` 的 `sessionRowLamp(issue, session, categoryOf)`，在 `features/workbench/SessionList.tsx` 里用。

**时间格式**：`lib/format.ts` 的 `formatWhen`（刚刚、5 分钟前、14:05、9月27日 14:05）、`dayLabel`、`formatClock`、`formatFull`。

**顶栏**：`components/panel.tsx` 的 `TopBar` 调用 `components/app-header.tsx` 的 `Breadcrumbs`。手机上只露 `UpLink`（「‹ 上一级」），h1 是 `max-sm:sr-only`，所以顶栏右侧空着。`useIssueCrumbs` 由 Issue 页和会话页共用。

**钉住的窗口**：`features/form-dock/FormDock.tsx` 的窗口头部已经有 h2（`chipLabel`，编号加标题）和状态牌。

**已有的测试和故事**：

- `test/issue-header.test.ts`：`headerActions`、`compactActions`、`headerState`、`headerFold`；
- `test/issue-header-fold.test.tsx`：收起的时机；
- `test/issue-back-restore.test.tsx`：后退时用 `data-issue-header` 断言 compact 或 open；
- `pages/IssuePage.stories.tsx` 的 `HoldingMainBranch`、`Done`；
- `pages/WorkbenchPage.stories.tsx` 里排队、占用的故事：从头部找占用牌和排队牌。

### 方案

一句话说整体做法：

- 头部只剩一种样子；
- 各区块在 `IssueSection` 上声明自己是哪一块，登记给 Issue 栏里的区块导航，滚动时由纯函数算出当前块；
- Issue 概况和 Issue 信息顶上那块是两个新部件，判断都放在 `src/lib` 的纯函数里；
- Issue 信息的内容抽成一个组件，正文、桌面下拉、手机抽屉共用；
- 头部的布局按 Issue 栏的宽度由纯函数决定。

关键决策：

1. **区块自己登记**。`IssueSection` 加 `block` 参数（区块的 key、导航里的名字、附注、颜色），渲染 `data-block`，并登记进 `IssueColumn` 提供的 context；目录的顺序按 DOM 位置排。
   - 否决：在 `IssueColumn` 里另写一份「有哪些区块」的清单。产物、验证记录这些块有没有内容，判断在各自的组件里、要等查询结果，两份清单迟早对不上。
2. **当前块由纯函数从滚动量算出**：`currentBlock(tops, scrollTop, clientHeight, scrollHeight)`。规则是：取顶边在 `scrollTop + 偏移` 以上的最后一块；滚到底时取最后一块；最顶上时取第一块。hook 用 rAF 节流监听滚动。
   - 否决：IntersectionObserver。很高的块「读到哪一块」不好定义，也没法写成纯函数加 property test。
3. **头部布局由纯函数决定**：`headerLayout(width, actions)` 返回是不是手机布局、导航附注留不留、ⓘ 的文字留不留、状态牌在不在头部、露在外面的按钮、「⋯」里的项和顺序。阈值按设计稿估一个初值，最后由浏览器里的宽度扫描测试定。它取代 `CROWDED_BELOW` 和 `compactActions`。
   - 否决：只用 CSS container query。按钮要换到「⋯」里，菜单里有什么跟着变，CSS 做不到。
4. **Issue 信息一份内容，三处显示**。`IssueMeta.tsx` 拆成内容（`IssueInfo`：顶上那块加下面那几行）和正文里的区块框。
   - ⓘ 在桌面打开 Popover，用 `PopoverAnchor` 锚在头部那一行，宽度取 `--radix-popper-anchor-width`；在手机打开底部 `Sheet`（`components/ui/sheet.tsx`）。
   - 打开与否的状态放在头部，在按宽度分支之上（R9）。跨过断点时它会关上，这可以接受。
   - 状态牌的 `WorkflowStatePicker` 要用 `lifecycle` 和 `desk`，由 `IssueColumn` 作为参数传给 `IssueInfo`。
5. **排队和 worktree 在 Issue 信息里直接展开**。`QueueCard` 加 `inline`，去掉卡头、位置和外框，只留占用、排队几行和释放；`WorktreeDetail` 加 `bare`，去掉卡头、边框和底色。
   - 否决：在抽屉里再弹出卡片。手机上会是弹层套弹层。
6. **标题行看「这一处是否已经写了标题」**。`WorkbenchContext` 去掉 `foldEarly`，加 `titled?: boolean`。
   - 手机、桌面 Issue 页的 frame 和 `DockBody` 的 frame 设成 `true`；
   - Workbench 不设，`IssueHeader` 就在那一行上面画一行标题。
7. **手机顶栏写全一行**。`TopBar` 和 `Breadcrumbs` 加 `phoneTrail`，只给 Issue 页用。
   - 手机上依次是 `UpLink`（限宽约 7rem）、「/」、h1（不再是 sr-only，`truncate` 占满剩下的宽度）；
   - 别的页面和会话页不变。
8. **概况的判断放在 `lib/issue-brief.ts`**：
   - `briefWorkspace(issue)`：worktree、占用、排队、主分支，合并排队时同时有 worktree 和排队；
   - `briefSession(issue)`：当前会话的编号、名字、共几条；草稿时为「还没启动」；
   - `briefTime(issue)`：更新、结束、创建三种。

   「上次更新」取 `issue.updatedAt` 和各条会话的 `updatedAt` 里最晚的一个，用 `formatWhen` 加「更新」。灯直接用 `sessionRowLamp`，保证和会话列表一致。
9. **手机上「编辑」进「⋯」**。`MenuAction` 加 `'edit'`，`MoreActions` 处理它：有 `editIssue` 就调用它，否则 `navigate(paths.editIssue(id))`。

### 数据变动

无。没有新的接口字段和本地存储。滚动记忆仍用 `useEntryScroll`。

### 逻辑变动

`src/lib`：

- **`issue-header.ts`**：
  - 删：`headerFold`、`FoldReading`、`HeaderFold`、`CROWDED_BELOW`、`compactActions`；
  - 加：`headerLayout(width, actions)`。手机布局时，`shown` 只留 start 或 reopen；accept 移到 `menu` 第一项，edit 也进 `menu` 且排第一。两个都在时（草稿不会有 accept），edit 排第一；
  - `MenuAction` 加 `'edit'`；
  - 保留 `headerActions`、`headerState`。`headerState` 改由 Issue 信息的「会话」一行用，注释改掉「头部」。
- **`issue-blocks.ts`**（新）：
  - `BlockKey`：pending、queue、sessions、usage、worktree、artifacts、verification、review、info、activity；
  - `currentBlock`。
- **`issue-brief.ts`**（新）：见方案第 8 条。文字用中文常量，不在组件里拼。

`src/features/workbench/`：

- **`block-nav.tsx`**（新）：
  - `BlockNavProvider`：登记表，加上 `jumpTo(key)`，滚到那一块；第一块滚到 0。
  - `useBlockRegistration`。
  - `useCurrentBlock(scroller)`。
  - `BlockNav`：头部左边的按钮。待你处理用 `slotClass` 和 `SignalMark` 上色，和今天的 `BackToPending` 一样。
  - 目录：桌面用 `DropdownMenu`，手机用底部 `Sheet`，当前项打勾。
- **`IssueSection.tsx`**：加 `block?: { key: BlockKey; label?: string; note?: string; paint?: SignalPaint }`；没给 label 就用 `title`。
- **各块传 `block`**：
  - `PendingAction`：label 是 `attentionLabel`，paint 取分类，note 是等了多久，用 `useNow`；
  - 目录丢失的卡片：「目录丢失」，fault；
  - `QueueNotice`：第 N 位；
  - `Sessions`：N 条；
  - 额度；
  - worktree：note 是 `worktreeTag` 的 ↑3 *；
  - `ArtifactsSection`：共 N 批；
  - 两个 `SubmissionSection`；
  - `IssueMeta`；
  - `IssueActivity`：N 条。
- **`IssueColumn.tsx`**：
  - 去掉 `useCompactHeader`、`foldBoundary`、`compact`、`past`；
  - 用 `BlockNavProvider` 包住整个 Issue 栏；
  - 内容最顶上放 `IssueBrief`，在 `StateChangeConfirm` 和提示之上。
- **`IssueHeader` 重写成一种样子**：
  - 没有 `titled` 时，上面先有一行标题；
  - 那一行和正文一样 `mx-auto max-w-3xl px-5`，依次是 `BlockNav`、空白、`InfoButton`，桌面布局下加 `WorkflowStatePicker`，最后是 `HeaderActions` 和 `MoreActions`；
  - 用 `useWidth` 量整个 Issue 栏的宽度，交给 `headerLayout`。
- **删掉的部件**：`Whereabouts`、`Standing`、`Made`、`BackToPending`。`scrollToPending` 留着，`IssueActivity` 还在用。
- **`IssueBrief.tsx`**（新）：概况那一行，`flex-wrap`。
  - 工作区那一项按 `briefWorkspace` 显示，用的是 `WorktreeBadge`、`QueueBadge`、`HoldBadge`，尺寸照今天头部的 `lg`；
  - `NoDescriptionPlate`（`components/issue-state.tsx`）和已搁置的 `Plate`，后者今天写在 `IssueHeader` 里，跟着搬过去；
  - 会话那一项是按钮，点了 `jumpTo('sessions')`；
  - 时间那一项是 `<time>`，悬停用 `formatFull` 看具体时间。
- **`IssueInfoOpen.tsx`**（新）：`InfoButton`，加上桌面的 Popover 和手机的 Sheet，里面都是 `IssueInfo`。卡片里的跳转链接调用 `jumpTo` 之后关上。
- **`IssueMeta.tsx`**：
  - 拆出 `IssueInfo`：顶上那块 `InfoNow`，有状态、工作区、会话、时间四行；下面是原来的 Fact，去掉工作区和创建时间。
  - `WorkspaceFact` 改成 `WorkspaceNow`，按 PRD 第 6 节分五种情况：
    - 主分支没占用：保留「改成 worktree」和它的确认，原样搬过来；
    - 占用中：`HoldBadge` 的牌面加 `QueueCard inline`；
    - 排队中：`QueueBadge` 的牌面、占用的那一行，加上跳到 queue 的链接；
    - worktree：`WorktreeStatePlate` 加 `WorktreeDetail bare`，加上跳到 worktree 的链接；
    - 合并在排队：两样都有。
  - 「会话」一行由 `headerState` 和 `sessionRowLamp` 拼成；「时间」一行用 `briefTime` 加创建时间。
- **`HeaderActions`、`MoreActions`**：改为接收 `headerLayout` 的结果；`MoreActions` 处理 `'edit'`。
- **删除 `use-compact-header.ts`**。
- **`workbench-context.ts`**：去掉 `foldEarly`，加 `titled`。

其他文件：

- **`pages/IssuePage.tsx`**：
  - `IssueNarrow` 不再传 `foldEarly`，改传 `titled: true`；
  - `IssueDesktop` 的 frame 带上 `titled: true`（frame 由 `features/issue/use-issue-page-frame.ts` 的 `useIssuePageFrame` 生成）；
  - `TopBar` 传 `phoneTrail`。
- **`features/form-dock/DockBody.tsx`**：frame 带上 `titled: true`。
- **`components/app-header.tsx`、`components/panel.tsx`**：加 `phoneTrail`。
- **`features/queue/QueueCard.tsx`**：加 `inline`。
- **`features/worktree/WorktreeDetail.tsx`**：加 `bare`。
- **各处注释**：凡写着「folds」「compact」「open」头部的，一起改掉（`IssueColumn` 的组件注释、`IssuePage` 的注释、`entry-memory` 相关的说明）。

### 实施步骤

- [x] **纯函数和测试**：
  - `issue-blocks.ts` 的 `currentBlock`、`issue-brief.ts`、`issue-header.ts` 的 `headerLayout`，各写例子和固定种子的 property test；
  - 删掉 `headerFold` 和 `compactActions` 的测试；
  - 跑 `pnpm test test/issue-header.test.ts test/issue-blocks.test.ts test/issue-brief.test.ts`。
- [x] **区块导航**：
  - `block-nav.tsx`，`IssueSection` 的 `block`，各块登记；
  - 新的 `test/issue-block-nav.test.tsx`：滚动时导航跟着变；点目录滚到那一块并关上目录；待你处理带分类色；目录丢失是 fault。
- [x] **头部改成一行**：
  - 去掉展开和收起，加 `titled` 和标题行，`headerLayout` 接到按钮和「⋯」上，删掉 `use-compact-header.ts` 和 `test/issue-header-fold.test.tsx`；
  - 改写 `test/issue-back-restore.test.tsx`，改成断言导航显示的是恢复后读到的那一块；
  - 新增宽度扫描的浏览器测试。
- [x] **Issue 概况**：
  - `IssueBrief`，把排队牌、占用牌和两块牌子从头部挪过来；
  - 更新 `IssuePage.stories.tsx` 的 `HoldingMainBranch`、`Done`，以及 `WorkbenchPage.stories.tsx` 里排队、占用的故事，改成从概况里找牌子。
- [x] **Issue 信息**：拆出 `IssueInfo`，写顶上那块（`QueueCard inline`、`WorktreeDetail bare`），做 `InfoButton` 和它打开的下拉、抽屉，跳转之后关上；加故事。
- [x] **手机顶栏**：加 `phoneTrail`，故事里用很长的项目名和标题看一次。
- [x] **文档，和代码在同一个提交里**：
  - `kb/docs/web/workbench.md`：「头部」重写，删掉「滚动后收起」，改「后退时回到原位」里关于头部的那句，「Issue 栏」一节的区块清单之前写上概况；
  - `kb/docs/glossary.md`：113、202、457、502、504 这几行里「Issue 栏头部」的说法改成概况或 Issue 信息，新增「区块导航」「Issue 概况」两个词条；
  - `kb/docs/web/home-and-projects.md`：第 22 行写手机 Issue 页顶栏的一行，第 47 行改「Issue 头部」的说法；
  - `kb/docs/storybook.md`：改 IssuePage、WorkbenchPage 那两行。
- [x] **收尾**：
  - 根目录跑 `pnpm test --changed`、`pnpm typecheck`，再跑 `pnpm test:stories`（改了核心页面），按结尾打印的核对项逐项核对；
  - 手机 390×844 和桌面 1280 在 Storybook 里对照 `mockups/` 走一遍。

**完成情况（2026-11-24）**：实际先做「Issue 概况」「Issue 信息」，再做纯函数里的 `currentBlock`、`headerLayout`、区块导航、头部一行和手机顶栏；反过来的话，头部改成一行时排队牌这些没处放。

- 提交：`69cab293`（概况、Issue 信息、ⓘ）、`7acc39a7`（头部一行、区块导航、手机顶栏）。审阅后又有三个：`19b08882`（worktree 合并占着主分支时，Issue 信息里列出在等的 Issue、能释放；等额度时写重置和继续的时间）、`b5478212`（长类别名在头部截短到 124px；请求在途时不挤出头部；附注多余的空格；`PhoneTrail` 故事抓到加载占位的顶栏）、`68266f8f`（请求在途时也按验收 16 的顺序让位），以及文档小修 `157e1974`。
- 验证：最终代码上 `pnpm test --changed`、`pnpm typecheck`、`pnpm test:stories`（225 条）通过。Storybook 走查（手机 390×844、桌面 1280、Workbench 1440）对照设计稿通过，截图在 `tmp/2026-11-24-issue-header-nav/screenshots/`。Astra 审阅加两轮复核，最后无阻断。
- 和上文的出入：
  - Issue 栏宽不到 560px 时 ⓘ 出底部抽屉，钉住的窗口（默认 480px）也是。
  - 草稿牌沿用现有的「无描述」。
  - Workbench 的标题行只有编号和标题，不带项目名（照 PRD）。
  - 请求在途、栏宽不够时，头部会临时换成手机布局，状态牌收进 Issue 信息。
  - 320–370px 下有几种组合（取代码在途、重新打开在途，已结束时 320–330px）三样都让完后，区块导航的名字仍不足 4 个字。不溢出、不重叠，测试里写成了例外。
- 「风险与待定」第一条属实：长回合里「N 分钟前更新」会停住（Server 只在看得见的变化时推送），用户定这次不改，记为 KI-141。
- 没验证：iOS Safari 真机。

### 测试与验证

| 验收 | 怎么验 |
|---|---|
| 1 标题出现一次 | 故事：桌面 Issue 页 Issue 栏里没有 h2 标题；Workbench 的故事里有标题行；钉住的窗口的故事里 Issue 栏没有标题行 |
| 2 手机顶栏一行 | 故事：很长的项目名和标题，顶栏高度仍是一行（52px），两段都有省略 |
| 3、4、5 头部一行、顺序 | `issue-block-nav.test.tsx`：滚动前后头部高度不变；手机和桌面按 DOM 顺序核对有哪些控件 |
| 6、7 导航和目录 | `issue-block-nav.test.tsx`：滚到每一块，导航的名字跟着变；点目录的一项，`scrollTop` 到那块的顶，目录关上；待你处理和目录丢失的颜色（看 `data-*` 或 class 上的槽位） |
| 8、9、10 概况 | `issue-brief.test.ts`：各种 Issue 的三项内容，加一个 property test：任何状态下，时间那一项的种类由状态唯一确定。故事：占用牌、排队牌打开排队卡片，worktree 标签打开详情，会话那一项滚到会话；头部里找不到这些牌子 |
| 11、12 Issue 信息 | 故事：桌面点 ⓘ，下拉宽度等于正文宽度（±1px）；手机点 ⓘ 出底部抽屉；顶上四行齐全；在里面释放主分支；点跳转链接，滚到那一块并关上 |
| 13、14 快捷按钮 | `issue-header.test.ts` 的 `headerLayout`：手机下草稿、已结束、等确认三种情况露什么、「⋯」第一项是什么；故事：手机草稿、手机已结束、手机等确认打开「⋯」 |
| 15 灯和时间 | `issue-brief.test.ts` 断言概况的灯与 `sessionRowLamp` 是同一个结果；已结束、草稿的文字 |
| 16 让位 | 浏览器测试：几种 Issue（草稿、等确认、已结束、占用中）各扫一遍宽度，320 到 1280 每 10px 一档，头部 `scrollWidth <= clientWidth`，相邻控件不重叠 |
| 17 后退 | 改写后的 `test/issue-back-restore.test.tsx` |

- **核对清单**：R6（手机 Issue 页、桌面 Issue 页、Workbench、钉住的窗口四处逐个看）、R9（ⓘ 的下拉和抽屉按宽度分支）、R10（`useWidth`、滚动监听）。
- **不用对着真实的 claude 走查**：没有改会话逻辑、Dispatcher 和协议。

### 风险与待定

- **「上次更新」可能在 Agent 工作时停住**：Agent 一直在工作时，会话的 `updatedAt` 不一定跟着动，概况可能写着「30 分钟前更新」，而灯在呼吸。实现时先在 dev 里看一次。不够用的话，要由 Server 给 Issue 加一个最近动静的时间（改接口、加 `API_VERSION`），那是这份 plan 以外的事，先报告用户。
- **让位阈值是估的**：最后以宽度扫描测试为准，阈值写成常量，带注释写明怎么算出来的。
- **最后一块很矮时滚不到它的顶**：`currentBlock` 规定滚到底时取最后一块，property test 要覆盖到。
- **Workbench 的标题行没有项目名**：PRD 只写了编号加标题；今天展开的头部有项目链接，改完之后，Workbench 里要靠侧栏看是哪个项目。需要的话再加，先问用户。
- **worktree 标签在触屏上**：靠按下打开，这是 `WorktreeBadge` 现有的行为，不用改。
