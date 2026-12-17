---
created: 2026-10-21
tags:
  - workbench
  - web
  - activity
  - session
  - design
---

# Workbench 的「动态」改成卡片流，Session 栏的回合折成带刻度条的回合卡

## PRD

### 背景

Workbench 中间栏下方的「经过」记录一个 Issue 发生过的事：创建、修改、会话开始、Agent 的回复和提问、plan 的每一版、你的消息和决定。右侧 Session 栏是会话的完整记录。两处现在用同一种样子：左边一条轨道串起圆点和方块，右边一列时间，条目之间用横线隔开。因此有两个问题：

- 「经过」看起来像对话，却是新的在上，读的时候要倒着读，和右边从上往下读的会话放在一起很割裂；两块长得太像，一眼分不清。
- Session 栏把一个回合里的每次工具调用、每段过程文字都摊开，一个回合几十行，想找「第几个回合 Agent 说了什么」要翻很久。

两轮 Storybook 原型之后定了方案（经过见 `私有归档·2026-10-20-workbench-record-mockups.md`）：

- 「经过」改名「动态」（英文 activity），用 Trello 那样的卡片流，不再用会话的轨道和时间栏。
- Session 栏用回合卡加刻度条：每个回合折成一张卡，标题写清是第几个回合，卡里用一格一步的刻度条显示过程，进行中也实时更新。

### 目标

- 在中间栏一眼看出这个 Issue 发生过什么、谁做的、等了多久，而且不会和右边的会话混在一起。
- 在 Session 栏一眼看出有几个回合、每个回合是谁发起的、做了多少步、结果如何；正在进行的回合保持折叠，也能看到它此刻在做哪一步、状态如何。

### 功能与交互

#### 一、动态（Workbench 中间栏）

**名称**：页面上所有「经过」改叫「动态」：区块标题、读不到时的出错标题、「更早的动态没有记录，可以在会话里查看」这句提示、读屏软件读到的名称。

**排列**：位置不变，在「Issue 信息」下面。标题行写「动态」和条数，右边是「隐藏细节」按钮。下面的事件新的在上，彼此分开，直接摆在页面底色上，不再整体框在一张卡片里。不再按天分隔，每条事件自己写日期和时间（今天 22:16、昨天 20:57、10月12日 09:03）。没有左边的轨道，也没有右边的时间栏。

**每条事件的开头**：左边一个小方块标明是谁，后面一句「谁 做了什么」，再接所在的会话、时间，以及等了多久（只对等过你的事）。
- 方块分三种：你（黑底白字「你」）、Agent（浅底机器人图标）、系统（灰底服务器图标）。方块是方的，不用圆形头像，圆形在这套界面里只留给指示灯。
- 句子举例：你 创建了 Issue、你 修改了标题、你 启动了会话 1 · 规划、Agent 问了你 2 个问题、Agent 给出了 plan、Agent 改好了 plan、你 执行了 plan V2、Agent 回复了你、你 发了消息、你 打断了回合、会话 2 · 执行 出错了、会话 2 · 执行 撞到了额度上限、你 点了继续。
- 句子里已经说了是哪个会话（会话开始、系统的事），就不再重复会话名。

**说的话是卡片**：Agent 的回复、你的消息、提问、plan 的每一版各是一张卡，放在开头那行下面，像 Trello 的评论。
- Agent 回复和你的消息显示前四行纯文字，去掉 Markdown 符号（#、列表符号、反引号、加粗）；多出的部分用省略号表示。「展开全文」显示完整内容，Agent 的回复按 Markdown 排版。
- 提问显示每题的题目和回答；plan 显示版本号、标题、结果（已发回 N 条批注、已执行…）和整体意见的开头。
- 出错和打断失败也是卡片，用故障底色，原始错误用等宽字。

**其余事件各占一行**：创建、修改、会话开始、执行 plan、验收通过、取消、重新打开、搁置、会话中断、额度用完、继续、取消自动继续等，都不画卡片。开头那行下面再有一行灰字说明改了什么：创建时的标题、「标题：订单分页 → 订单列表分页」、会话的 Agent 和模型、额度的窗口和重置时间等。

**展开和跳转都保留**：
- 每条事件仍能「展开全文 / 展开选项和回答 / 展开前后对比 / 展开整体意见 / 展开原始错误」。
- 每条事件仍有「审阅 V2」「在会话里看」「打开会话 2」，行为和现在一样：点「在会话里看」，Session 栏切到那个会话，找到那一条并高亮。

**隐藏细节**：按「隐藏细节」后只留卡片，各占一行的事件都收起来，列表末尾写「另有 N 条细节没有显示」，按钮变成「显示细节」。这个选择记在当前浏览器里，换 Issue、刷新后照旧。

**等你处理的那条只留一行**：正在等你的那件事（Agent 的回复、提问、plan、出错、额度用完等），内容和操作已经在中间栏最上方的「待你处理」里。动态里它只保留开头那行，下面是一行带白灯的提示：「等你回复，在上方「待你处理」里回复」。提问写「回答」，plan 写「审阅」，其他写「处理」。点这一行，中间栏滚回顶部的「待你处理」。处理完以后，它变回普通卡片或普通一行，开头那行写「等了 X」。

**读取中、出错、更早没有记录**：
- 读取中显示几张卡片形状的占位。
- 读不到时显示原始错误和「再试一次」。已有内容而这次没读到最新的，在列表上方提示「没读到最新的动态」。
- 记录功能上线前创建的 Issue，读完后在末尾写「更早的动态没有记录，可以在会话里查看」。

**实时更新**：新的事件到达时出现在最上面。等你处理的那条处理完后，从一行提示变回卡片。

#### 二、Session 栏的回合卡（Workbench 右栏）

**默认折叠**：每个回合折成一张卡，当前会话和旧会话都一样。从你发消息（或会话开始）到回合结束、被打断、进程停止或会话中断，算一个回合。只有一条结束记录、没有消息也没有步骤的那一段（例如取消 Issue 后的「进程已停止」、额度用完后连着的空回合结束）不算回合：显示成不带回合号的一行，也不占回合号（2026-10-21 真实走查后用户决定）。

**标题行**（点它展开或收起这个回合）：
- 左边是回合状态灯：进行中琥珀色呼吸，等你回答白灯，回合结束绿灯，被你打断或出错红灯，额度用完、进程停止、会话中断、没有结束都是灭灯。
- 依次写「回合 N」、步数和用时、出错次数（红字，有才写）、状态文字（进行中、等你回答、回合结束、已被你打断、回合出错、额度用完、进程已停止、会话中断、未完成）、展开箭头。右侧时间栏照常写这个回合开始的时间。
- 进行中的回合，用时写已经过了多久，随时间更新；结束的回合写实际用时。
- 第二行写是谁发起的：你发的消息显示「你」和第一行；Server 代发的消息（Dispatcher 重启后的 Continue.、额度重置后的继续等）显示它是谁代发的；回合没有开头的消息时，这一行不显示。

**回合号**：从会话开头数起。会话很长、Session 栏只读到了最近一段记录时也要准确：第 40 个回合就写「回合 40」，不能因为前面没读到就从 1 数。

**刻度条**（标题下面）：
- 一步一格，按顺序排开，排不下时换行。工具调用是一条竖杠，颜色和它的指示灯一致：运行中琥珀色呼吸，完成后灭灯，出错红色，等你回答白色，没做完灭灯。Agent 的过程文字是一个小圆点。
- Agent 的最终回答不算一步，也不进刻度条。不认识的记录用虚线小格表示，不会被丢掉。
- 刻度条下面一行：
  - 进行中，写最新一步：工具调用写它的灯、工具名和参数，过程文字写第一行。出错、没做完、等你回答时，在末尾加上这几个字。
  - 结束后，写用了哪些工具和次数（Edit 5 · Bash 3 · Read 2 · 文字 3 段）。
  - 鼠标指着某一格时，这一行改写那一步，开头写「8/13」这样的位置；移开后恢复。
- 按某一格，回合展开，Session 栏滚到那一步并高亮一下，和从动态里「在会话里看」一样。
- 键盘也能用：Tab 进入刻度条，左右方向键逐格移动（下面那一行跟着改写），回车或空格跳到那一步。

**卡片里还显示什么**（折叠时，在刻度条下面）：
- 回合中途你追加发送的消息，原样显示，和现在 Session 栏里的样子一样。
- Agent 最终回答的前三行纯文字。
- 等你回答的提问或 plan：显示它的那一行，指向「待你处理」，和现在一样。
- 不是正常结束的那一行：已被你打断、回合出错（带原始错误）、额度用完、进程已停止、会话中断；打断失败的那一行也显示。
- 其他记录只在展开后出现：会话就绪、已回答的提问和 plan、工具调用的详情等。

**展开和收起**：点标题，这个回合展开，内容和现在 Session 栏里完全一样（每一行、每次调用都能展开看参数和结果）；再点收起。哪些回合展开了，在页面打开期间记住：换 Issue、换会话再回来照旧，刷新页面后全部回到折叠。

**进行中**：正在进行的回合也保持折叠。每有新的一步，刻度条多一格，下面那行跟着变；回合结束时灯变色，状态和用时更新，出现回答的前三行。新回合开始时，下面多出一张新卡片，Session 栏照常跟到末尾。

**从动态定位**：从动态点「在会话里看」，或在刻度条上按一格，要找的那一条在折起的回合里时，先自动展开这个回合，再滚过去高亮。

**更早的记录**：「读取更早的记录」照常可用，读到的回合同样折成卡片，回合号保持准确。最早那张卡如果前面还有没读到的步骤，步数写「至少 N 步」。

**会话里还没有回合时**：会话刚启动、Agent 还没开始，和现在一样显示进行中的空白和琥珀色轨道。完全没有记录时写「还没有记录」。

### 不做的事

- 手机上的 Issue 页、会话页不变，只改桌面 Workbench。
- 不做 Jira 式的分类筛选和换顺序，不做把回复和回应合成一串的「对话串」。这两版原型已经删掉。
- 动态里不加输入框。发消息仍在 Session 栏底部，回复「待你处理」仍在中间栏顶部。
- 不改哪些事件会被记进动态，也不改事件的数据。
- 不记住展开过哪些回合（刷新后全部折叠），不加「全部展开」。

### 验收标准

动态：
1. 中间栏和读屏软件里都不再出现「经过」，出现的地方都改叫「动态」。
2. 动态里没有左侧轨道和右侧时间栏，事件彼此分开，新的在上，每条写了日期和时间。
3. 每条事件开头有方形的身份标记和「谁 做了什么」的一句话；同一会话名不重复出现。
4. Agent 回复、你的消息、提问、plan 版本、出错是卡片；创建、修改、会话开始、执行 plan、额度相关等各占一行，下面有一行说明。
5. Agent 回复的预览没有 Markdown 符号；「展开全文」后按 Markdown 显示完整内容。
6. 「隐藏细节」后只剩卡片，末尾写另有几条没显示；刷新、换 Issue 后仍是隐藏状态；「显示细节」能恢复。
7. 有事等你时，动态里那条只有开头一行和「等你…，在上方「待你处理」里…」一行，不重复内容；点它中间栏滚到「待你处理」。处理完后它变回卡片，写着等了多久。
8. 展开全文、选项、前后对比、原始错误，审阅 V2，在会话里看，打开会话 N 都和现在一样能用。
9. 读取中有占位，读不到有原始错误和「再试一次」，上线前的 Issue 末尾有「更早的动态没有记录」。

Session 回合卡：
10. 打开 Session 栏，每个回合都是折叠的卡片，标题行有状态灯、回合 N、步数和用时、出错次数、状态和发起的消息第一行。
11. 一个会话读到的记录只是最近一段时，回合号仍从会话开头数起；读取更早的记录后号码不变。没有消息也没有步骤、只有结束记录的那一段显示成一行，不带回合号，后面的回合号不因它跳号。
12. 刻度条每步一格，颜色和指示灯一致；最终回答不在刻度条里。
13. 进行中的回合保持折叠：新的一步到达时多一格，下面那行显示最新一步和状态，用时在走；结束后灯和状态变化，出现回答前三行。
14. 指着一格，下面那行改写那一步和「位置/总数」；移开恢复。
15. 按一格，回合展开，Session 栏滚到那一步并高亮。
16. 键盘能进入刻度条、逐格移动、跳到那一步。
17. 折叠时仍能看到：回合中途追加的消息、等你回答的提问或 plan、打断、出错、额度用完、进程停止、会话中断、打断失败。
18. 点标题展开后，内容和现在 Session 栏完全一样；再点收起。换 Issue、换会话再回来，展开的回合仍是展开的；刷新后全部折叠。
19. 从动态点「在会话里看」，目标在折起的回合里时，回合自动展开并高亮那一条。
20. 手机页面没有变化。

定稿的样子：Storybook 的 `Workbench/记录展示方案`。动态看「动态 · 卡片流」开头的三个故事，Session 看「Session · 回合卡 + 刻度条」开头的七个故事。正式版做完、验收通过后，这组原型删除。

## Tech Design

### 现状

**动态（现名「经过」）**
- `apps/web/src/features/workbench/IssueTimeline.tsx`：`IssueTimeline` 读 `useActivities(issue.id)`，经 `activityTimeline` 得到新的在上的 `ActivityDisplay[]` 和 `historyNotice`。`Events` 用 `byDay` 按天分组，每条 `Event` 是 `grid-cols-[2rem_1fr_3rem]` 的一行：左侧 `Node`，中间标题、`SessionName`、`AttentionMark`、`Content`、展开的 `Detail`、`EventActions`，右侧 `formatClock` 时间。同文件还有 `TextContent`、`FullText`、`QuestionRows`、`QuestionDetail`、`expansion`、`ACTION`、`dayLabel`、`EventsSkeleton`。usage-limit 任务刚给 `Node` 和 `Content` 加了 `usage_limit`、`usage_limit_continued` 两种内容。
- `apps/web/src/lib/activities.ts`：`titles`（每种 kind 的标题）、`ActivityContent`、`ActivityDisplay`、`activityTimeline`（`historyNotice` 文案是「更早的经过没有记录，可以在会话里查看」）、`activityDisplay`、`knownContent`；测试在 `apps/web/test/activities.test.ts`。
- `apps/web/src/features/workbench/IssueColumn.tsx`：依次渲染 `PendingAction`（`<section id="pending-action" aria-label="待你处理">`，只在 `issue.attention` 存在时出现）、`UsageLimitBox`、`IssueMeta`、`IssueTimeline`。中间栏在 `IssueColumn` 内的 `overflow-y-auto` 容器里滚动。
- 布局记忆：`apps/web/src/lib/workbench-layout.ts`（`WorkbenchLayout`、`DEFAULT_LAYOUT`、`readLayout` 逐字段回退、`writeLayout`、`LAYOUT_KEY = 'vibench.workbench.layout.v1'`），`features/workbench/use-workbench-layout.ts` 包装成 hook，`pages/WorkbenchPage.tsx` 的 `IssueDetail` 把 `metaCollapsed` / `setMetaCollapsed` 放进 `WorkbenchFrame`（`features/workbench/workbench-context.ts`）。测试在 `apps/web/test/workbench-view.test.ts`。
- 故事：`IssueTimeline.stories.tsx`（31 个，每种活动 kind 一个）、`TimelineLocate.stories.tsx`（11 个）。`PendingAction.stories.tsx` 也用 `region` 名「经过」找区块。

**Session 栏**
- `apps/web/src/features/workbench/SessionPane.tsx`：`SessionPane` → `ShownSession`（按会话 id 作 key）→ `SessionLog`（`useFollowEnd`、`useLocate`、`SeekStrip`）→ `Entries`。`Entries` 用 `toBlocks(items)` 按 `endsBlock` 分块，每块一个 `Sheet`，外面包 `WorkingContext`（`working`、`waitingOn`）。块内每条用 `Placed`（`data-item-id`、`data-lit`）包着 `Entry` 或 `RequestMarker`。进行中的块有 `track-live`。另有 `timedItems`、`LogSkeleton`、「读取更早的记录」（`sync.loadOlder`，加载前后用 `anchor` 保持滚动位置）。
- `apps/web/src/features/timeline/entries.tsx`：`endsBlock(item)` 判断 `turn_end`、`session_ended`、`session_interrupted`。`Entry` 渲染各种条目，`TurnEndEntry` 已处理 `usage_limit`（灭灯「额度用完」）。`WorkingContext` 供 `toolCallState`（`lib/timeline.ts`）判断调用状态。
- `apps/web/src/features/workbench/use-locate.ts`：`useLocate` 在需要时 `sync.loadOlder` 读更早的页，直到持有目标条目，再用 `drawn` 最多等 120 帧找 `[data-item-id]`，然后 `center` 并点亮 `LIT_MS`。
- 定位入口在 `WorkbenchPage.tsx` 的 `IssueDetail`：`frame.locate(target)` 打开 Session 栏、切会话，设置 `seek`（每次一个新的 `nonce`）。`IssueDetail` 在 `Detail` 里以 `key={issueId}` 渲染，换 Issue 会重建。`Workbench` 组件在换 Issue、Tab、打开 plan 时不重建。
- 分页：`GET /api/sessions/:id/items` 返回 `ItemPage { items, hasMore }`（`packages/http/src/sessions.ts`），`limit` 默认 50、最大 200（`apps/server/src/http/schemas.ts`），实现是 `apps/server/src/domain/sessions/service.ts` 的 `listItems`。Web 侧 `lib/timeline.ts` 的 `Timeline { items, hasOlder }`，由 `timelineFromPage`、`upsertItems`、`prependOlder` 维护；`lib/sync.ts` 的 `loadTimeline`、`loadOlder`、`catchUp` 读页。假 Server 的 `listItems` 在 `apps/web/src/storybook/fake-server/sessions.ts`。所以长会话一开始只有最近 50 条，Web 无从知道前面有几个回合。
- 故事：`SessionPane.stories.tsx` 里有 12 个故事，其中提问只读标记、plan 标记、条目带 id 等直接找回合里的条目。

**原型（定稿版本，实现时参考）**，都在 `apps/web/src/features/workbench/mockups/`：

| 定稿部分 | Storybook 故事（`Workbench/记录展示方案`） | 参考代码 |
|---|---|---|
| 动态 · 卡片流 | `动态 · 卡片流：说的话各成一张卡，其余一行`、`…：隐藏细节，只看说的话`、`…：回合结束，等你的那条只留一行，指向上方的待你处理` | `ActivityStream.tsx`：`boxed`、`shapeOf`、`Stream`、`Comment`（卡片）、`Action`（一行）、`Pointer`（等你那一行）、`gistOf`。`activity-parts.tsx`：`ActivityFrame`、`CARD`、`cardTone`、`isFault`、`isWaiting`、`actorOf`、`actorName`、`deed`、`namesSession`、`sessionOf`、`ActorMark`、`When`、`SessionTag`、`EventBody`、`Words` |
| Session · 回合卡 + 刻度条 | `Session · 回合卡 + 刻度条：进行中`、`指着一格`、`按一格`、`展开一个回合`、`实时演示`、`回合结束，等你`、`从动态定位到折起的消息` | `turn-views.tsx`：`TurnCard`、`turnState`、`stepsOf`、`Strip`、`Tick`、`StepLine`、`ReplyPreview`、`Stack`、`Line`、`turnKey`、`foldsOf`。`turns.ts`：`finalReply`、`summarize`、`toolLine`、`turnOf`、`firstLine`。`MockSessionPane.tsx`：`Turns`（展开状态和定位前展开） |
| 数据与实时演示 | 上面全部 | `scene.ts`：`recordsWorking`、`recordsDone`、`playTurn` |

替换机制：`apps/web/.storybook/mockup-swap.ts`，在 `.storybook/main.ts` 和 `apps/web/vitest.config.ts` 里注册。`IssueTimeline.tsx`、`SessionPane.tsx` 为原型导出了内部组件。

### 方案

动态：把原型的卡片流搬进正式模块，改名为 `IssueActivity`。「谁、做了什么、一句说明、画成卡片还是一行」这些判断从组件里移到 `lib/activities.ts`，作为纯函数写测试；渲染沿用现有的 `Content`、`Detail`、`EventActions`、`expansion`、`AttentionMark`。等你处理的那条渲染成指向 `#pending-action` 的一行。「隐藏细节」作为 `WorkbenchLayout` 的新字段记在浏览器里。

Session：`Entries` 不再逐条渲染块，而是每块渲染一张 `TurnCard`。回合的统计放进新的 `lib/turns.ts`，写测试。展开状态放在 `Workbench` 组件里，经 `WorkbenchFrame` 共享。定位时由 `useLocate` 在等元素出现之前回调 `reveal(itemId)`，展开所在回合；刻度的点击直接调用 `frame.locate`。回合号由 Server 在每页里给出「这一页第一条之前结束了几个回合」，Web 加上块的序号算出。

关键决策：

1. **回合号由 Server 给出前面的回合数**（`ItemPage.turnsBefore`），不在 Web 里数。
   - 理由：长会话一开始只读 50 条，Web 数不出前面有几个回合；PRD 要求号码准确。Server 用一条 `count(*)` 就能得到，`(session_id, id)` 上已有索引。
   - 否决：给每条条目加回合序号（要加列、迁移和回填）；Web 读完整个会话再数（长会话很慢）；读不全时不显示号码（违反 PRD）。
   - 前提：Server 计数用的 kind 集合必须和 Web 的 `endsBlock` 一致（`turn_end`、`session_ended`、`session_interrupted`）。两边各写一个常量，注释互相指向，测试各自锁住。
2. **展开状态用块第一条条目的 id 作 key，存在 `Workbench` 组件的 state 里。**
   - 条目 id 全局自增、跨会话唯一，一个 `Set<number>` 就够，不用再按会话分。`Workbench` 在换 Issue、换 Tab 时不重建，刷新后清空，正好符合 PRD。
   - 否决：存在 `ShownSession` 里（它按会话 id 作 key，换会话就丢）；模块级变量（故事之间会串）；localStorage（PRD 不要求跨刷新）。
   - 代价：读取更早的记录后，最早那张不完整的卡第一条会变，它的展开状态会丢；只影响这一张，可以接受。
3. **定位前展开放进 `useLocate`**：新增参数 `reveal(itemId)`，在确认条目已在缓存里之后、`drawn` 之前调用。
   - 否决：原型那样在 `Turns` 里用 effect 监听 `seek` 和条目数。它依赖渲染时机，读更早的页时还要多跑几次。
4. **刻度按钮的点击走 `frame.locate({ sessionId, itemId })`**，和动态里的「在会话里看」同一条路：展开、滚动、点亮、停止跟随末尾，行为一致，不另写一套。
5. **刻度的键盘操作用 roving tabindex**：整条刻度只有一个可 Tab 的格子（最近按过的，默认最后一格），左右键移动，Home/End 到两端，回车/空格定位。外层是 `role="toolbar"`，`aria-label` 写「回合 N 的 13 步」。每格 `aria-label`「第 8 步：Bash pnpm test test/orders，出错」。悬停和聚焦共用同一个「当前指着的一步」。
6. **动态的句子、说明、形状在 `lib/activities.ts` 里算**。它们由 kind 和内容决定，属于展示数据，和 `titles` 放在一起；组件只按结果画。会话名依赖会话列表，所以 `deedOf` 接收会话名参数。
7. **组件改名**：`IssueTimeline` → `IssueActivity`（文件、导出、故事标题、`aria-label`）；`TimelineLocate.stories.tsx` → `ActivityLocate.stories.tsx`。`lib/activities.ts` 已经叫 activity，`historyNotice` 改名 `earlierNotice`。其余内部名字里带 history/timeline 的，碰到就改，不专门翻。

### 数据变动

- **`packages/http/src/sessions.ts`**：`ItemPage` 加 `turnsBefore: number`，注释写明：「这一页第一条之前，结束一个回合的条目（`turn_end`、`session_ended`、`session_interrupted`）有几条；空页为 0。与 Web 的 `endsBlock` 一致。」字段必填，Server 和 Web 同时发布。
  - 按 AGENTS.md，这个改动单独提交，提交说明写原因：Session 栏的回合号在只读到最近一段时也要准确。
- **`apps/web/src/lib/timeline.ts`**：`Timeline` 加 `turnsBefore: number`，表示已持有的第一条之前结束了几个回合。
  - `timelineFromPage` 取 `page.turnsBefore`；`prependOlder` 改用较早那一页的 `turnsBefore`。
  - `upsertItems` 原样保留它。`catchUp` 只补 `id >= oldest` 的条目，不动它。
  - 不涉及的地方补上 0 或沿用旧值即可：`sync.ts` 的 `mergePending`、测试和故事里手写的 `Timeline`、`ItemPage`。
- **`apps/web/src/lib/workbench-layout.ts`**：`WorkbenchLayout` 加 `activityDetailsHidden: boolean`，默认 `false`，`readLayout` 用现有的 `flag` 回退。key 不升版本：旧数据缺这个字段时回退到默认。
- 没有数据库变动，没有迁移。
- **实施中的调整（2026-10-21，任务 E）**：真实走查后用户决定，只有结束记录（加会话就绪、打断）的块不算回合。`turnsBefore` 的含义随之改为"这一页里第一条内容之前，会话有几个回合"：Server 从页里第一条内容往前数含内容的块，Web 对每一块（包括最早那块）只按读到的条目判断是不是回合，所以页的边界落在哪里，号码都和从会话开头读起一样。页从一个回合的尾巴开始（只读到它的打断或结束）时，这段尾巴逐条画，读到更早的记录后并回那个回合的卡。上面 `packages/http` 那条的注释原文已过时，以代码和 `kb/docs/server-api.md` 为准；经过见 `私有归档·2026-10-21-workbench-activity-e.md`。

### 逻辑变动

**Server**
- `apps/server/src/domain/sessions/service.ts` 的 `listItems`：取到 `items` 后，用第一条的 id 查数量：`session_items` 中同会话、`id < firstId`、`kind` 在回合结束集合内的条目数；空页返回 0。
  - 集合定义为模块常量（例如 `TURN_ENDING_KINDS`），注释指向 Web 的 `endsBlock`。
  - 返回 `{ items, hasMore, turnsBefore }`。`before`、`after`、无参数三种分页都返回这个字段。
- `kb/docs/server-api.md`「会话视图」的分页说明和接口速查表加上 `turnsBefore`。

**Web：数据与逻辑（先写测试）**
- `lib/activities.ts`：
  - `historyNotice` → `earlierNotice`，文案改为「更早的动态没有记录，可以在会话里查看」。`activityTimeline` 的返回值和调用方（`IssueActivity`、`test/activities.test.ts`）一起改。
  - 新增 `actorOf(entry): 'you' | 'agent' | 'system'`，规则照原型 `activity-parts.tsx` 的 `actorOf`：
    - `session_started` 只有 `auto_resume` 算系统。
    - `usage_limit` 算系统；`usage_limit_continued` 的 `by === 'auto'` 算系统，否则算你；`usage_limit_auto_cancelled` 算你。
  - 新增 `deedOf(entry, sessionName?)`：照原型的 `deed` 和 `OPERATIONS`，包括已加的 `usage_limit`（撞到了额度上限）、`usage_limit_continued`（在额度重置后继续了 / 点了继续）、`usage_limit_auto_cancelled`（取消了自动继续）。未知 kind 返回「记下了一件这个页面不认识的事（kind）」。
  - 新增 `gistOf(entry)`：照原型 `ActivityStream.tsx` 的 `gistOf`，`usage_limit` 返回 `facts`，`usage_limit_continued` 返回 `summary`。
  - 新增 `shapeOf(entry): 'said' | 'line'`：`agent_reply`、`user_message`、`question`、`plan_version` 和故障（`error`、带 `error` 的 `interrupt`）是 `said`，其余是 `line`。「等你」的指向行不在这里判断，由组件按 `attention.state === 'waiting'` 和 `issue.attention` 决定，因为要看「待你处理」此刻在不在。
  - 系统行为者的名字（会话名或「系统」）和「句子里已经说了会话」的判断（原型的 `actorName`、`namesSession`）也放在这里，接收会话名参数。
- 新增 `lib/turns.ts`，从原型的 `turns.ts` 和 `turn-views.tsx` 搬过来、补全：
  - `toBlocks`：从 `SessionPane.tsx` 移来，`SessionPane` 改为引用这里。
  - `finalReply`、`turnSteps`（原型的 `summarize`；不认识的条目也算一步，记为 unknown）、`toolLine`、`firstLine`。
  - `turnOf(block)`，返回：
    - `opening`：块里第一条 `user_message`；
    - `extraMessages`：开头之后的其他 `user_message`；
    - `steps`、`reply`、`end`、`pending`（最后一条 pending 的 request）、`durationMs`、`failedInterrupts`（带 `error` 的 `interrupt`）。
  - `turnEndState(end)`：结束条目对应的灯色和文字。`completed` 绿「回合结束」，`interrupted` 红「已被你打断」，`error` 红「回合出错」，`usage_limit` 灭「额度用完」，`session_ended` 灭「进程已停止」，`session_interrupted` 灭「会话中断」，其他灭「未完成」。等你回答、进行中这两种由组件按 `WorkingContext` 判断。
  - `abnormalEnd(block)`：块的结束条目不是 `completed` 的 `turn_end` 时返回它。
- `lib/timeline.ts`：见数据变动。
- `lib/workbench-layout.ts`：见数据变动。

**Web：动态**
- 删除 `features/workbench/IssueTimeline.tsx`，新建 `features/workbench/IssueActivity.tsx`。
- 保留并移入：`Content`、`TextContent`、`FullText`、`QuestionRows`、`QuestionDetail`、`expansion`、`Detail`、`Side`、`EventActions`、`SESSION_LINKS`、`AttentionMark`、`sessionName`、`ACTION`、`dayLabel`。
- 删除：`Events`、`Event`、`Node`、`SessionName`、`byDay`、旧的 `EventsSkeleton`。
- 新增组件，照原型实现：
  - `IssueActivity`：原型的 `ActivityFrame` 加 `Stream`。`<section aria-label="动态">` 不画外框，标题行有「动态」、条数和「隐藏细节 / 显示细节」（`aria-pressed`）；出错时用 `ApiFault`，标题「没读到最新的动态」或「读不到这个 Issue 的动态」；读取中用卡片形状的占位。列表 `aria-label="Issue 的动态，新的在上"`。
  - `ActorMark`、`When`、`SessionTag`：照原型。
  - `SaidCard`（原型 `Comment`）：开头行加 `CARD` 卡片，卡里是 `EventBody`。text 内容在未展开时用 `Words`（去 Markdown 的前四行），展开后用 `Content` 的完整内容（`FullText`）。故障用 `cardTone` 的故障底色。
  - `ActionLine`（原型 `Action`）：开头行、`gistOf` 的灰字一行、`EventBody` 的 actions（不重复内容）。
  - `WaitingLine`（原型 `Pointer`）：在 `isWaiting(entry) && issue.attention` 时使用。点击后执行 `document.getElementById('pending-action')?.scrollIntoView({ block: 'start', behavior })`，`behavior` 在 `prefers-reduced-motion` 下用 `'auto'`，否则 `'smooth'`。动词表：agent_reply 回复，question 回答，plan_version 审阅，其他处理。
  - 每条 `<li>` 保留 `data-activity-id`、`data-activity-kind`，另加 `data-shape`（`said` / `line` / `waiting`）供故事断言。
- 「隐藏细节」：`WorkbenchFrame` 加 `activityDetailsHidden`、`setActivityDetailsHidden`，`IssueDetail` 从 `layout` 接上，写法和 `metaCollapsed` 一样。
- `IssueColumn.tsx`：改为引入 `IssueActivity`，注释里的 history 改成 activity。

**Web：Session 回合卡**
- 新建 `features/workbench/TurnCard.tsx`，照原型 `turn-views.tsx` 实现 `TurnCard`。和原型的不同：
  - **回合号**：`number = timeline.turnsBefore + blockIndex + 1`，由 `Entries` 传入。最早一块在 `timeline.hasOlder` 时传 `partial`，标题的步数写「至少 N 步」。
  - **第二行**：`opening.origin` 存在时，用 `messageOriginNote`（`lib/activities.ts`）给出的 Server 代发说明。
  - **刻度条下面**，按顺序显示：
    - `extraMessages`，用 `Placed` + `Entry`，保持原样显示和 `data-item-id`；
    - `ReplyPreview`；
    - pending 的 request（`RequestMarker`）；
    - `failedInterrupts`；
    - `abnormalEnd`。
  - **不认识的条目**：刻度用 1px 虚线边框的空格，`data-tick="unknown"`。
  - **键盘**：见方案第 5 条，`Strip` 维护 `pointed` 下标（悬停、聚焦共用）和 roving 的 `tabIndex`。
  - **点击一格**：调用 `useWorkbenchFrame().locate({ sessionId: item.sessionId, itemId: item.id })`。
  - **用时**：进行中用 `useNow` 和 `formatSpan(now - 第一条时间)`，其余照原型。
- `SessionPane.tsx`：
  - `Entries` 每块仍包在 `WorkingContext` 和 `Sheet` 里，保留 `track-live`；`<ol>` 内渲染 `<TurnCard …/>`。`opened` 时 `TurnCard` 渲染整块原样的 `Placed` + `Entry`/`RequestMarker`，和现在逐条渲染完全相同（把这段抽成 `Lines` 组件，原型的 `Line`）。
  - 空的进行中块（`working` 而最后一块已结束时补的 `[]`）不画卡片，只保留 `min-h-12` 和 `track-live`。
  - `Entries` 接收 `timeline.data.turnsBefore`。`toBlocks` 引自 `lib/turns.ts`。原型为了导出而加的 `export` 只保留正式代码用到的。
  - `SessionLog` 给 `useLocate` 传 `reveal`：从 `queryClient.getQueryData<Timeline>(queryKeys.timeline(sessionId))` 取条目，`toBlocks` 后找到含该 id 的块，调用 `frame.openTurns([block[0].id])`。
- `use-locate.ts`：参数加 `reveal?: (itemId: number) => void`，在确认 `timeline.items` 已含目标之后、`await drawn(...)` 之前调用。
- `workbench-context.ts`：`WorkbenchFrame` 加：
  - `openedTurns: ReadonlySet<number>`
  - `toggleTurn: (firstItemId: number) => void`
  - `openTurns: (firstItemIds: number[]) => void`
  - `activityDetailsHidden: boolean`
  - `setActivityDetailsHidden: (hidden: boolean) => void`
- `pages/WorkbenchPage.tsx`：`Workbench` 持有 `useState<ReadonlySet<number>>(new Set())`，经 `Detail` → `IssueDetail` 的 props 传入 frame。

**Web：假 Server 与故事**
- `storybook/fake-server/sessions.ts` 的 `listItems` 照 Server 的规则返回 `turnsBefore`。
- 把原型的 `scene.ts` 移到 `src/storybook/scenes/workbench-records.ts`，正式故事继续用 `recordsWorking`、`recordsDone`、`playTurn`；名字里的 records 可以保留。
- 再加一个长会话场景：超过 50 条、跨多个回合，用于验证回合号。

**文档**
- `apps/web/DESIGN.md` 的 Workbench 一节：
  - 「History (Timeline)」改写为「Activity（动态）」：卡片流、方形身份标记、一行事件、隐藏细节、等你的那一行。
  - 「Session pane」补上回合卡：标题行、刻度条及其颜色、下面那一行、刻度的指着和按、折叠时仍显示什么。
  - Shapes 里注明身份标记是 2px 圆角的方块。
- `apps/web/AGENTS.md`：
  - Workbench 一节「从 Timeline 定位到会话」改为「从动态定位到会话」，补一句「目标在折起的回合里时，`useLocate` 先经 `reveal` 展开」。
  - 「详情区的状态」补上展开的回合和隐藏细节。
  - 删除「记录展示原型」一条（最后一步）。
- `kb/docs/storybook.md`：Workbench 一行改为新的故事文件名。

**收尾：删除原型**
- 删除 `apps/web/src/features/workbench/mockups/` 和 `apps/web/.storybook/mockup-swap.ts`，以及 `.storybook/main.ts`、`vitest.config.ts` 里的 `mockupSwap()` 注册。
- `scene.ts` 已移到 `storybook/scenes/`，不随原型删除。

### 实施步骤

开始前：usage-limit 的 Web 部分已合入 master（`d904925`），在它之后的 master 上开工；动手前先确认没有别的会话正在改 `features/workbench/`。

- [x] 1. HTTP 契约：`packages/http` 的 `ItemPage.turnsBefore`。单独提交。
- [x] 2. Server：
  - 先在 `apps/server/test/session-flow.test.ts` 的分页用例旁写测试：三种分页的 `turnsBefore`、空页为 0、`session_ended` 和 `session_interrupted` 也计数；
  - 再改 `listItems`；
  - 更新 `kb/docs/server-api.md`。
- [x] 3. Web 数据层：
  - 先写测试：`test/timeline.test.ts` 的 `turnsBefore` 读入、保留和前插，`test/workbench-view.test.ts` 的 `activityDetailsHidden` 默认值和回退；
  - 再改 `lib/timeline.ts`、`lib/workbench-layout.ts` 和假 Server 的 `listItems`；
  - 修好所有手写 `ItemPage` / `Timeline` 的地方，`pnpm typecheck` 通过。
- [x] 4. `lib/activities.ts` 的 `actorOf`、`deedOf`、`gistOf`、`shapeOf`、`earlierNotice`：先在 `test/activities.test.ts` 按 kind 写全用例，再实现。
- [x] 5. `lib/turns.ts`：先写 `test/turns.test.ts`，覆盖分块、步数、工具统计、最终回答、开头和中途消息、pending、各种结束状态、`abnormalEnd`、不认识的条目；再从原型搬实现，`SessionPane` 改引 `toBlocks`。
- [x] 6. 动态组件：
  - 新建 `IssueActivity.tsx`，接入 `IssueColumn`，`WorkbenchFrame` 加隐藏细节；
  - 把 `IssueTimeline.stories.tsx` 改写为 `IssueActivity.stories.tsx`：保留每种 kind 一个故事，断言改为新结构；加隐藏细节、等你的一行、Markdown 预览、出错和读取中的故事；
  - 改 `PendingAction.stories.tsx` 里的 region 名。
- [x] 7. 回合卡组件：
  - 新建 `TurnCard.tsx`，改 `SessionPane` 的 `Entries`，`WorkbenchFrame` 加展开状态，`useLocate` 加 `reveal`；
  - 新增 `TurnCard.stories.tsx`（标题 `Workbench/回合卡`），故事见下方「测试与验证」；
  - 修改 `SessionPane.stories.tsx` 里依赖逐条显示的故事：提问、plan 标记、条目 id 这几个先展开回合；
  - `TimelineLocate.stories.tsx` 改名为 `ActivityLocate.stories.tsx`，region 名改成「动态」，并加一个定位到折起回合的故事。
- [x] 8. 文档：`DESIGN.md`、`apps/web/AGENTS.md`、`kb/docs/storybook.md`。
- [x] 9. 全量 `pnpm test`、`pnpm typecheck`。在 Storybook 里截图验收浅色和深色（动态各状态、回合卡各状态、实时演示连拍），归档到 `tmp/<日期>-workbench-activity-turn-cards/`。
- [x] 10. 在 dev 组用真实会话走查：一个长会话（超过 50 条、多回合）、进行中的回合、一次打断、一个等你回答的提问，看回合号、实时刻度和定位。
- [x] 11. 删除原型和 `mockup-swap`，删掉 AGENTS.md 里的原型说明；写 session 总结，提交。

### 测试与验证

| 验收标准 | 验证方式 |
|---|---|
| 1 名称 | `IssueActivity.stories.tsx`：region 名「动态」，页面文字里没有「经过」；`test/activities.test.ts` 的 `earlierNotice` 文案 |
| 2 排列 | 故事断言：区块里没有 `.bg-track\/60` 和 `grid-cols-[2rem_1fr_3rem]`，顺序为新的在上，每条有 `time` 的日期和时间 |
| 3 开头行 | `test/activities.test.ts` 逐 kind 断言 `actorOf` 和 `deedOf`；故事断言身份标记和句子，会话开始那条不重复会话名 |
| 4 卡片与一行 | `shapeOf` 的单元测试；故事断言 `data-shape` 序列（同原型 `ActivityStream` 故事） |
| 5 Markdown 预览 | 故事：预览里没有 `##` 和反引号；点「展开全文」后出现 Markdown 渲染的标题 |
| 6 隐藏细节 | 故事：按下后只剩 `said`，末尾「另有 N 条细节没有显示」；用 `storedLayout()` 断言写入；`rememberLayout({ activityDetailsHidden: true })` 打开时已隐藏 |
| 7 等你的一行 | 故事（`recordsDone` 场景）：最新一条 `data-shape="waiting"`、没有回复正文、按钮文字；点击后断言调用了 `#pending-action` 的 `scrollIntoView`（spy）；处理后（发消息）变回 `said` 并显示「等了」 |
| 8 展开与跳转 | 沿用现有每种 kind 的故事断言（展开全文、选项、前后对比、原始错误、审阅链接、在会话里看）；`ActivityLocate.stories.tsx` 原有定位故事全部保留 |
| 9 读取中和出错 | 沿用现有读取中、出错、上线前 Issue 的故事，改断言 |
| 10 默认折叠 | `TurnCard.stories.tsx`「进行中」：每个 `[data-turn]` 有标题按钮「展开回合 N」，内容同原型 `SessionTurns` 断言 |
| 11 回合号 | `test/timeline.test.ts`；长会话故事：初始只读 50 条时最早一张卡的号码等于 `turnsBefore + 1`，「读取更早的记录」后号码不变，最早一张写「至少 N 步」；Server 测试 |
| 12 刻度 | 故事：刻度数等于步数，出错、运行中各一格，最终回答不在其中 |
| 13 进行中 | 「实时演示」故事（`playTurn`）：刻度增加、下面那行跟到 README、回合结束后出现回答且没有 running 刻度 |
| 14 指着 | 故事：`userEvent.hover` 出错那格，下面那行有「8/13」、命令和「出错」；`unhover` 后恢复工具统计 |
| 15 按一格 | 故事：点出错那格，回合展开，`[data-lit]` 是那条调用 |
| 16 键盘 | 故事：Tab 进入刻度条，`{ArrowLeft}` 改写下面那行，`{Enter}` 展开并点亮 |
| 17 折叠时仍显示 | 新故事各一：回合中途追加消息、等你回答的提问、打断、回合出错、额度用完、进程停止、会话中断、打断失败。可以复用 `storybook/scenes/` 里已有的会话场景，放进 Workbench |
| 18 展开收起与记忆 | 故事：展开回合 1，内容与现在逐条一致（工具调用、`data-item-id`）；切到会话 1 再切回、换 Issue 再回来仍展开；收起后消失 |
| 19 从动态定位 | `ActivityLocate.stories.tsx` 新故事，同原型 `LocateFolded`；原有跨页定位故事在折叠下仍通过 |
| 20 手机不变 | 不改 `Register.tsx` 和手机页面；`IssuePage` 相关故事全部通过 |

Server：`apps/server/test/session-flow.test.ts` 分页用例覆盖 `turnsBefore`。

人工：Storybook 截图（浅色、深色、实时演示连拍）。dev 组真实会话走查，见实施步骤 10。

### 风险与待定

- **和 usage-limit 改动的交叉**：`IssueTimeline.tsx`、`entries.tsx`、`activities.ts` 刚被 usage-limit 任务改过，后续若还有改动会冲突。开工前确认那边已经收尾，按 master 最新代码搬原型。
- **Server 与 Web 的回合结束集合必须一致**：哪天给 `endsBlock` 加了新的结束 kind，Server 的计数也要同步，否则回合号会偏。两边常量的注释互相指向；实现时在 `apps/web/AGENTS.md` 的「容易弄错的规则」里写一句。
- **计数查询的开销**：每读一页多一次 `count(*)`，范围是同会话中 id 小于第一条的条目，走 `(session_id, id)` 索引后按 kind 过滤。几千条的会话没有问题；上万条时如果慢，再给 `(session_id, kind, id)` 加索引。
- **很长的回合**：上百步时刻度会换好几行，暂不截断。真实走查时如果太长，再考虑合并相邻同类工具。
- **跟随末尾**：回合折叠后内容高度变化的时机和现在不同（刻度换行、下面那行文字长短变化）。`useFollowEnd` 按内容高度跟随，理论上不受影响；`SessionPane.stories.tsx` 里跟随到底的故事要确认仍然通过。
- **读屏**：刻度条用 toolbar 加 roving tabindex。实现后用 VoiceOver 简单试一次，确认读出的是「第 N 步：…」，而不是一串「按钮」。
