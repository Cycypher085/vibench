---
created: 2026-10-27
tags:
  - spec
  - web
  - issue-page
  - workbench
---

# Issue 详情改用 Workbench 组件

[总 plan](index.md) 的第四期，依赖[第一期](nav-header.md)的顶栏和面包屑。设计稿：[`issue-desktop.html`](mockups/issue-desktop.html)、[`issue-phone.html`](mockups/issue-phone.html)、[`session-phone.html`](mockups/session-phone.html)。Issue 栏的区块和会话栏本身怎么画，以 Workbench 现在的样子为准（[Issue 栏重新设计](../2026-10-26-issue-column-redesign/index.md)）。

## PRD

### 背景

见总 plan。单独打开的 Issue 页（`/issues/〈id〉`，手机上看 Issue 就是它）还是一条时间线加底部控制台。Workbench 里已有的这些它都没有：
- 待你处理；
- 会话列表；
- 验收记录、Code Review 记录；
- 动态；
- 回合卡。

同一个 Issue 在两处长得不一样，修一处另一处不跟着变。

### 目标

Issue 详情在桌面上就是不带侧栏的 Workbench，在手机上是同一套 Issue 栏的区块，加一个点进去看会话的第三层页面。旧的时间线页面不再存在。

### 功能与交互

#### 桌面（1024px 以上）

- 顶栏面包屑「项目 / 〈项目名〉 / 〈Issue 标题〉」。顶栏下面整页分两栏，各自滚动，页面本身不滚：
  - 左栏：Workbench 的 Issue 栏，内容和行为完全相同（头部、待你处理、会话、额度、worktree、验收记录、Code Review 记录、Issue 信息、动态，滚动后头部收成一行）。
  - 右栏约 480px：Workbench 的会话栏（会话的头部、总结、配置、回合卡、底部输入框）。
- 在会话列表里点一条会话，右栏换成它，地址带上这条会话，刷新或分享链接后仍是它。
- 动态里的「在会话里看」和回合卡里的跳转，和 Workbench 一样在右栏里定位。
- 不能拖动两栏的分界，也不能收起右栏。
- 没有「在 Workbench 打开」之类的按钮。

#### 手机和平板（1024px 以下）

- 顶栏是「‹ 〈项目名〉」。下面是 Issue 栏，从上到下和桌面左栏相同。
- **会话列表**：点一行进入这条会话的会话页（第三层），不在原地展开卡片。
- **底部常驻一条**（有主会话时才有），写主会话的情况，右边「打开会话」进入主会话的会话页：
  - 在等你：白灯和「等你回复」。
  - 在工作：琥珀灯和「Agent 在工作」。
  - 其他：会话的灯和状态。
  - 下面一行小字是主会话的编号和名称。
- **待你处理**：
  - 提问在这里直接回答，切换题目时页面滚到这一块。
  - 「执行 Plan」「验收通过」等按钮在这里，和桌面一样。
  - 「回复」进入主会话的会话页，输入框获得焦点。
- 草稿也显示这个页面：头部有「编辑」和「启动」，和 Workbench 里看草稿一样。不再跳到修改表单。

#### 会话页（手机和平板，`/issues/〈id〉/sessions/〈会话〉`）

- 顶栏「‹ 〈Issue 标题〉」，面包屑（宽屏时）是「项目 / 〈项目名〉 / 〈Issue 标题〉 / 〈会话编号和名称〉」。
- 内容是 Workbench 会话栏的内容：
  - 头部：编号、名称、「当前」或「较早的会话」和「回到主会话」、标题（可改）。
  - 配置、回合卡、底部输入框。
- 手机上（640px 以下）不显示会话的总结，和现在的手机页面一样；平板上显示。
- 输入框贴着底部，不被键盘挡住，留出底部安全区。
- 会话在等你回答提问或审阅 plan 时，回合里那一行写「在 Issue 页的待你处理里处理」，点了回到 Issue 页并滚到待你处理。
- 宽度变到 1024px 以上（旋转平板、拉宽窗口）时，跳到桌面的 Issue 详情，右栏显示这条会话。

#### 审阅 plan

- 桌面上，审阅页在 Issue 详情页里打开：两栏的位置换成审阅（和 Workbench 里审阅 plan 一样）。
  - 面包屑仍是「项目 / 〈项目名〉 / 〈Issue 标题〉」，Issue 段可点，点了回到 Issue 详情。
  - 审阅页上可以直接「执行 Plan」。
- 1024px 以下，审阅仍是现在的单独一页，顶栏「‹ 〈Issue 标题〉」。

#### 加载和出错

- 读 Issue 时整页是灰色占位。
- 读不到时显示错误框和「再试一次」，面包屑写「项目 / … / Issue」。
- Issue 不存在时显示「没有这个 Issue」。
- 会话页的会话不属于这个 Issue 或不存在：显示「没有这条会话」和回到 Issue 的链接。

### 不做的事

- 不改 Issue 栏和会话栏本身的内容和样式；Workbench 里看到的是什么，这里就是什么。
- 桌面上两栏的宽度不可调，不记住。
- 不保留旧的时间线页面，也不保留「打开旧页面」的入口。
- 手机上仍不显示会话的总结。

### 验收标准

- 桌面打开一个 Issue，左边是 Issue 栏，右边是会话栏，内容与在 Workbench 里选中它时相同；页面上没有跳到 Workbench 的按钮。
- 桌面上在会话列表里点另一条会话，右栏换成它，地址里带着它，刷新后还是它。
- 动态里「在会话里看」在右栏定位到那一步。
- 手机打开一个 Issue，看到 Issue 栏的各块和底部那一条；点会话列表的一行进入会话页，顶栏「‹ Issue 标题」回到 Issue。
- 手机上在待你处理里回答提问并提交；点「回复」进入会话页，输入框有焦点；在会话页发消息，消息出现在回合里。
- 手机打开一个草稿 Issue，看到「编辑」和「启动」，不跳到表单。
- 手机会话页没有总结；平板会话页有。
- 会话页上 plan 在等时，那一行点了回到 Issue 页的待你处理。
- 桌面上打开一版 plan 的审阅，面包屑停在 Issue；在审阅页上能执行 Plan。
- 不存在的 Issue、不属于这个 Issue 的会话各有对应的说法。
- 旧页面上的时间线、底部控制台不再出现在任何地方。

## Tech Design

### 现状

- **旧的 `pages/IssuePage.tsx`**：
  - `IssuePage` 读 `issueId`；是草稿时跳到 `paths.editIssue`。
  - `IssueView` 从上到下：`TopBar`、类别和状态行（`EnumInfo`）、本地的 `Fault`、`UsageLimitBox`、本地的 `IssueBrief`、`WorktreeCard`（不带 `bare`）、`DeliveryCard`、若干 `EarlierSession`、`SessionConfiguration`、`Register`（经 `features/timeline/entries.tsx` 渲染 `QuestionCard`、`PlanCard`）、常驻底部的 `ControlDesk`、`MergeDialog`。
  - 只有它用的：`IssueBrief`、`Fault`、`UsageLimitBox`、`DeliveryCard`、`EarlierSession`、`Register` 的页面部分、`ControlDesk`。
  - 和 Workbench 共用的：`SessionConfiguration`、`WorktreeCard`、`MergeDialog`。
- **Workbench**（`pages/WorkbenchPage.tsx`）：
  - `Workbench` 读路由参数、`?tab=`、布局，持有 `openedTurns`。
  - 不导出的 `IssueDetail` 读 `useIssue` 和 `?session=`，持有 `drawer`、`seek`，构造 `WorkbenchFrame` 并提供 `WorkbenchContext`；有 plan 参数时把整个详情区换成 `WorkbenchPlanReview`。
  - 1024px 以下会话栏是右侧抽屉（`SideSheet`），由 Issue 栏头部的「会话」按钮打开。
- **`WorkbenchFrame`**（`features/workbench/workbench-context.ts`）：
  - 已经是行为上的适配层：`reply`、`openSession`、`selectSession`、`showSession`、`locate`、`composerFocus`、`openTurns`、`toggleTurn`、`sessionBeside`、`tab`、`sessionId`、`activityDetailsHidden`。
  - `useWorkbenchFrame()` 在没有 provider 时抛错。
- **写死 Workbench 地址的地方**：
  - `paths.workbenchPlan(...)`：`PendingAction.tsx`（`WaitingPlan`）、`IssueMeta.tsx`（`PlanEntry`）、`IssueActivity.tsx`、`RequestMarker.tsx`（`PaneRequest`、`PlanMarker`）、`WorkbenchPlanReview.tsx`。
  - `paths.workbench(...)`：`IssueMeta.tsx`（`Dependencies`）、`WorkbenchPlanReview.tsx`。
  - 还有 `IssueCard.tsx`、`use-attention-alerts.ts`，属于侧栏，不动。
  - 这些地址都由 `frame.tab`、`frame.sessionId` 拼成，`tab` 别处不用。
- **组件的形状**：
  - `IssueColumn({ issue })`：自己滚动，`h-full min-h-0`，用 `useCompactHeader` 收头部；用固定的 DOM id（`#pending-action`、`#issue-sessions`、`#acceptance-record`）滚动定位，一页一个栏时没问题。
  - `SessionPane({ issue, pinned, onPin, onCollapse?, seek?, onSeekDone? })`：自己滚动，不传 `onCollapse` 就没有收起按钮。
  - `SessionList` 只用回调，不读上下文。
- **手机上要保住的行为**：
  - 提问：`PendingAction` 的 `QuestionTask` 用 `QuestionForm bare`，`onTabShown` 是空函数。手机上 `QuestionForm` 一页一题（`WIDE_SCREEN`，640px），切题时不会滚动 Issue 栏。
  - 会话栏里主会话的提问只是一个只读的 `RequestMarker`，指向「Issue 栏的待你处理」。
  - 键盘：`use-keyboard-inset.ts` 只被 `components/ui/sheet.tsx` 用；`ControlDesk` 靠 `sticky bottom-0` 和底部安全区。`Composer`（`features/workbench/Composer.tsx`）两者都没有，放进整屏高度的页面会被 iOS 键盘挡住。
  - `StreamBanner` 由 `TopBar` 画；`SessionPane` 里没有。
  - `ClaudeGuardBanner` 在 `AppLayout`，页面高度要减去 `--claude-guard-height`。
  - 等待额度、出错的处理在 `PendingAction` 和额度块里，Workbench 已覆盖。
- **总结**：`SessionHeader` 里有 `SessionSummary`；`apps/web/AGENTS.md` 写明手机页面不显示总结（M2 的「不做的事」），旧页面有 `NoSummaryOnPhone` 故事守着。
- **审阅**：
  - Workbench 的 `WorkbenchPlanReview` 给 `PlanReview` 传 `frame="pane"`、`links`、`onExecute`（打开 `ExecutePlanDialog`）、`onSent`。
  - 单独的 `pages/PlanReviewPage.tsx` 用页面样式、返回 `paths.issue`、没有 `onExecute`，提示「到 Issue 页上执行」（`ReviewNotices.tsx`）。
  - 两者的读取逻辑几乎重复。
- **故事**：
  - 挂旧 `IssuePage` 的：`pages/IssuePage.stories.tsx`（56）、`features/worktree/WorktreeCard.stories.tsx`（27）、`features/session/UsageLimit.stories.tsx`（15）。
  - 旧手机组件的：`Register.stories.tsx`（50）、`QuestionCard.stories.tsx`（40）、`QuestionCardWide.stories.tsx`（7）、`PlanCard.stories.tsx`（22）、`ControlDesk.stories.tsx`（46）。
  - `WorkbenchPage.stories.tsx` 里的 `TopBarEntryDesktop`、`TopBarEntryPhone` 用 `paths.issue`。

### 方案

给 `WorkbenchFrame` 加一组 `links`，把共用组件里写死的 Workbench 地址全换成它。把 `IssueDetail` 里构造 frame 的逻辑抽成 `useIssueFrame`，Workbench 和新的 Issue 页都用它，各自传自己的 `links` 和「打开会话」的做法。

新的 `IssuePage` 按宽度分两种布局：
- 桌面：两栏，直接挂 `IssueColumn` 和 `SessionPane`。
- 窄屏：只挂 `IssueColumn`，「打开会话」改成跳转到会话页。

新增 `IssueSessionPage` 挂 `SessionPane`。审阅路由在桌面上渲染 Issue 页的外壳加 `WorkbenchPlanReview`（改用 `links`），窄屏仍用 `PlanReviewPage`。旧页面和只被它用的组件删掉。

关键决策：

- **扩展现有的 `WorkbenchFrame`，不另起一个上下文。** 共用组件已经都通过它取行为，再加一组链接是最小的改动。名字暂不改，避免几十个文件的纯改名；以后需要再统一改成 `IssueFrame`。
- **窄屏不用 Workbench 的右侧抽屉，而是第三层页面。** 手机上抽屉只露出一半宽度不够看回合卡；做成页面后，回合卡、输入框、键盘都按整页处理，返回也走「‹ 上一级」。
- **会话页在 1024px 以上跳回桌面的 Issue 页**（带 `?session=`），不在宽屏上维持两种布局。
- **草稿不再跳转到表单。** `IssueColumn` 对草稿已经有「编辑」和「启动」，与 Workbench 一致。
- **桌面两栏不复用 Workbench 的可拖动面板。** PRD 不要求可调，固定宽度省掉布局的存取。

### 数据变动

无。地址新增 `/issues/:issueId/sessions/:sessionId`，`/issues/:issueId` 可带 `?session=`。

### 逻辑变动

**链接适配**

- `features/workbench/workbench-context.ts`：`WorkbenchFrame` 加 `links: { issue(issueId: string): string; plan(issueId: string, itemId: string, version: number): string }`。
- 把下面这些调用改成 `frame.links.plan(...)` 或 `frame.links.issue(...)`：
  - `PendingAction.tsx` 的 `WaitingPlan`
  - `IssueMeta.tsx` 的 `PlanEntry`、`Dependencies`
  - `IssueActivity.tsx`
  - `RequestMarker.tsx` 的 `PaneRequest`、`PlanMarker`
  - `WorkbenchPlanReview.tsx`
- Workbench 里 `links` 的实现就是原来的 `paths.workbench(id, tab)`、`paths.workbenchPlan(..., tab, sessionId)`，行为不变。

**frame 的构造**

- 新增 `features/workbench/use-issue-frame.ts`：
  - 把 `WorkbenchPage.tsx` 里 `IssueDetail` 构造 frame 的部分（`?session=` 的读写、`seek`、`focusSoon`、`composerFocus` 等）搬过来，`openedTurns` 和 `toggleTurn` 也搬进来。
  - 入参是 `{ issue, links, sessionBeside, openSession, tab? }`。
  - `IssueDetail` 改用它，Workbench 的行为不变。

**新的 Issue 页**

- 重写 `pages/IssuePage.tsx`：读 `issueId`、`useIssue`，`useMediaQuery('(min-width: 1024px)')` 选 `IssueDesktop` 或 `IssueNarrow`。加载中、出错、不存在三种页面状态。删掉草稿跳转。
- `IssueDesktop`：
  - `TopBar` 用面包屑。
  - 下面一个高度为 `100dvh` 减去守卫条和顶栏的弹性容器，左 `IssueColumn`，右 `w-[30rem]` 的 `SessionPane`（不传 `onCollapse`）。
  - `links = { issue: paths.issue, plan: paths.planReview }`，`sessionBeside = true`。
  - 选会话写 `?session=`。
- `IssueNarrow`：
  - `TopBar` 加 `IssueColumn`（同样放进固定高度的容器，保留它自己的滚动和收起的头部）加底部的 `MainSessionBar`。
  - `sessionBeside = false`；`openSession`、`selectSession` 跳到 `paths.issueSession(issueId, sessionId)`。
  - `reply` 跳过去并带上让输入框聚焦的导航 state。
- `IssueColumn` 头部的「会话」按钮只在 `sessionBeside` 为假且有抽屉时出现（现在的 Workbench 窄屏）；在 `IssueNarrow` 里不显示，因为底部那一条已经是入口。用 frame 上的一个标志区分，名字实现时定。
- 新增 `features/issue/MainSessionBar.tsx`：主会话的灯、状态文字（按 `lib/session-state.ts` 和 `lib/attention.ts` 现有的说法）、编号和名称、「打开会话」。加底部安全区。
- `PendingAction` 的 `QuestionTask`：在窄屏 Issue 页上 `onTabShown` 把待你处理滚进视野。由 frame 上的一个可选回调提供，Workbench 不传，行为不变。

**会话页**

- 新增 `pages/IssueSessionPage.tsx`（路由 `issues/:issueId/sessions/:sessionId`）：
  - 读 Issue；会话不在 `issue` 的会话里时显示没有这条会话。
  - 1024px 以上 `navigate(paths.issue(issueId, sessionId), { replace: true })`。
  - 否则在 `useIssueFrame` 的 provider 里挂 `SessionPane`，`pinned` 为这条会话，`onPin` 跳到另一条会话的会话页（「回到主会话」）。
  - `RequestMarker` 指向待你处理的动作在这里跳回 `paths.issue(issueId)` 并滚到 `#pending-action`，由 frame 上的回调提供。
- `SessionHeader`：加一个 `summary?: boolean`（默认 `true`）。会话页在 640px 以下传 `false`，守住「手机不显示总结」。
- `Composer`：加 `docked?: boolean`。为真时用 `useKeyboardInset()` 抬起、加 `pb-[max(0.75rem,env(safe-area-inset-bottom))]`。会话页传 `true`，Workbench 不传。

**路由和地址**

- `app/paths.ts`：
  - `issue(issueId, session?)` 带可选的 `?session=`。
  - 新增 `issueSession(issueId, sessionId)`。
- `app/routes.tsx`：
  - 加 `issues/:issueId/sessions/:sessionId`。
  - 审阅路由 `issues/:issueId/items/:itemId/versions/:version` 改成 `PlanReviewRoute`：1024px 以上渲染 Issue 页的顶栏加 `WorkbenchPlanReview`（在 `useIssueFrame` 的 provider 里，`links` 同 `IssueDesktop`，`onExecuted` 回 `paths.issue`）；以下渲染现在的 `PlanReviewPage`。
- `WorkbenchPlanReview` 的返回和执行后的跳转都改用 `frame.links`。

**删除**

- 先确认没有别的引用（`pnpm typecheck` 加 grep），再删掉只被旧页面用的组件和它们的故事：`ControlDesk`、`IssueBrief`、`Fault`（本地）、`UsageLimitBox`、`DeliveryCard`、`EarlierSession`、`Register` 里页面专用的部分。
- `features/timeline/entries.tsx`、`QuestionCard`、`PlanCard` 若仍被回合卡展开后的记录用到就保留，故事也保留。

**故事**

- `pages/IssuePage.stories.tsx` 重写成新页面的故事（桌面和手机各一组，见下表）。
- `WorktreeCard.stories.tsx`、`UsageLimit.stories.tsx` 改挂 Workbench（`paths.workbench`）或新 Issue 页的桌面视口。断言的是卡片和额度的行为，挂在哪里不影响。
- 删掉 `ControlDesk.stories.tsx` 等随组件一起删的故事。原来断言过、现在仍有意义的行为，在 `SessionPane`、`Composer`、`PendingAction` 的故事里已经有的不重复，没有的补上。
- `WorkbenchPage.stories.tsx` 的 `TopBarEntryDesktop`、`TopBarEntryPhone` 改成断言新顶栏的 Workbench 按钮。

**文档**

- `apps/web/AGENTS.md`：
  - Issue 页、手机页面的描述改成新结构。
  - 「手机页面不显示总结」改成「640px 以下的会话页不显示总结」。
  - Workbench 一节写明 `WorkbenchFrame.links` 和 `useIssueFrame` 也服务 Issue 页。
- `apps/web/DESIGN.md`：
  - 「The issue page is a full-height column…」那段 Layout、Control Desk 一节、Earlier Sessions 一节，改写或删除。
  - 加 Issue 页（桌面两栏、窄屏加底部那一条）和会话页的描述。
- `kb/docs/storybook.md`：故事清单里 IssuePage 的部分同步。

### 实施步骤

- [x] `WorkbenchFrame.links`，替换共用组件里的 `paths.workbench*`；Workbench 的全部故事通过。
- [x] 抽出 `useIssueFrame`，`IssueDetail` 改用它；Workbench 的全部故事通过。
- [x] `paths.issue` 加 `session`，`paths.issueSession`，路由。
- [x] 新 `IssuePage`：`IssueDesktop`、`IssueNarrow`、`MainSessionBar`、提问切题的滚动；故事。
- [x] `IssueSessionPage`、`SessionHeader.summary`、`Composer.docked`、`RequestMarker` 的回跳；故事。
- [x] `PlanReviewRoute`，`WorkbenchPlanReview` 用 `links`；故事。
- [x] 删旧组件和故事，迁移 `WorktreeCard`、`UsageLimit` 的故事；`pnpm typecheck`、`pnpm test`。
- [x] 更新 `apps/web/AGENTS.md`、`DESIGN.md`、`kb/docs/storybook.md`。
- [x] 按 `kb/docs/acceptance.md` 用 `pnpm stack` 对着真实的 claude 走查（这一期动了会话的界面），手机和桌面宽度各一遍，截图归档。（nav-p4-accept：`私有归档·2026-10-28-nav-p4-accept.md`，截图在 `tmp/2026-10-28-issue-page-rebuild/`；首轮两处导航问题经返工 `5f7f36b` 后在 dev 组复查关闭；iOS 真机键盘未验证，见 KI-61）

### 测试与验证

这一期没有新的纯逻辑，测试都在 Storybook 里（`apps/web` 的 `pnpm test`）。

| 验收标准 | 故事与断言 |
|---|---|
| 桌面两栏，内容同 Workbench | `IssuePage.stories.tsx` 桌面视口：region「Issue」和「会话」都在；Issue 栏的块与同一场景下 Workbench 的相同；页面上没有「在 Workbench 打开」 |
| 桌面切换会话、地址保持 | 点会话列表另一行后，右栏头部是它的编号，地址带 `?session=`；以带 `?session=` 的地址打开时直接是它 |
| 动态定位 | 点动态里「在会话里看」，右栏的那一步被点亮（沿用 `ActivityLocate` 的断言方式） |
| 手机进入会话页、返回 | 手机视口：点会话列表一行，路由是 `/issues/:id/sessions/:sid`；点「‹ 标题」回到 Issue 页 |
| 手机回答提问 | 手机视口、提问在等：在待你处理里选答案并提交，假 Server 收到回答；切到第二题时待你处理在视野内 |
| 回复进入会话页并聚焦 | 点待你处理的「回复」，进入会话页，输入框有焦点 |
| 会话页发消息 | 在会话页输入并发送，假 Server 收到消息，回合里出现它 |
| 底部那一条 | 在等、在工作、空闲三种场景下的灯和文字；点「打开会话」进入主会话的会话页 |
| 草稿不跳转 | 草稿 Issue 的手机视口：看到「编辑」「启动」，路由仍是 `/issues/:id` |
| 总结的显示 | 会话页在手机视口没有「查找总结」，在平板视口有 |
| plan 在等时的回跳 | 会话页上 plan 在等的那一行，点了回到 `/issues/:id`，待你处理在视野内 |
| 宽屏跳转 | 会话页在桌面视口打开，被替换成 `/issues/:id?session=:sid` |
| 桌面审阅 | 桌面视口打开审阅地址：面包屑最后一段是 Issue 标题且可点；有「执行 Plan」，点了出现执行面板 |
| 不存在 | 不存在的 Issue、不属于这个 Issue 的会话，各自的说法 |
| Workbench 不受影响 | 现有 Workbench 的全部故事不改断言即通过（替换 `links` 和抽出 `useIssueFrame` 之后） |

实机验收：按 `kb/docs/acceptance.md`，在 `pnpm stack` 里对着真实的 claude 走一条带提问和 plan 的 Issue：
- 手机宽度：在 Issue 页回答提问、审阅并执行 plan，在会话页发消息、打断，看底部那一条的变化。
- 桌面宽度：同一个 Issue 的两栏，切换会话，从动态定位。

键盘不挡输入框这一条要在 iOS Safari 上看。手头没有 iOS 设备时在总结里写明没有实机验证。截图归档到 `tmp/<日期>-issue-page-rebuild/`。

### 风险与待定

- **`useIssueFrame` 抽出时，Workbench 的焦点、定位、回合展开状态最容易出回归。** 第二步单独提交，全部 Workbench 故事通过后再往下做。
- **`IssueColumn` 头部「会话」按钮的显示条件**现在只看 `sessionBeside`。在窄屏 Issue 页要隐藏它，需要多一个标志，注意不要影响 Workbench 1024px 以下的抽屉。
- **iOS 键盘**：`useKeyboardInset` 目前只在底部面板里用过，整页里用要实机确认。
- **旧页面的故事里可能守着一些 Workbench 故事没有覆盖的边角行为**（比如投递失败的消息、断线时的提示）。删之前逐个对照，缺的补到 Workbench 一侧的故事里，在总结里列出搬了哪些。
