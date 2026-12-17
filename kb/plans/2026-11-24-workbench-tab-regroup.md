---
created: 2026-11-24
tags:
  - web
  - workbench
  - home
  - cli
  - naming
---

# Workbench 的四个 Tab 按「下一步谁动」重新分组和改名

## PRD

### 背景

Workbench 侧栏和首页把 Issue 分成「待关注」「进行中」「未开始」「已结束」四组，用起来有三个问题：

- **「进行中」和看板的 In Progress 列像是一回事，其实两个方向都对不上。** In Progress 列里在等你回复、提问、交了 plan、出错的 Issue，在首页和 Workbench 都不在「进行中」，而在「待关注」；反过来，正在跑合并会话的 Issue（To Merge 列）、被你搁置的 In Review Issue 却在「进行中」。看板 In Progress 有 5 个、首页「进行中」只有 2 个，看着像出了错。默认类别名是英文 In Progress，中文用户自然把「进行中」当成它的翻译。
- **搁置的 Issue 混在 Agent 正在工作的 Issue 里。** 搁置的 Issue 既没在工作，也不在等你，放在「进行中」里，首页这一块就分不清哪些真在跑。首页读数「Agent 在工作」也因此和「进行中」块的数字对不上。
- **同一组 Issue 有两个名字。** Workbench 的 Tab 叫「待关注」，首页的块和读数叫「待你处理」。

### 目标

四组按「下一步该谁动」来分，名字直观，不和看板的类别、Issue 的状态撞名。用播放器来比：轮到你是暂停（等你按继续），工作中是在播放，暂缓是在列表里还没播，已结束是播完了。

| Tab | 英文 | 收哪些 Issue | 下一步谁动 |
|---|---|---|---|
| 轮到你 | Your turn | 有关注的 Issue：Agent 停下来等你 | 你，不动它就卡着 |
| 工作中 | Working | Agent 在工作的 Issue，和排队等主分支的 Issue | Agent 或系统，不用你管 |
| 暂缓 | On hold | 草稿，和你搁置的 Issue | 没人，等你哪天决定 |
| 已结束 | Ended | 最近 14 天完成或取消的 Issue | 没有下一步 |

### 功能与交互

**Workbench 侧栏的四个 Tab**

- 顺序不变：轮到你、工作中、暂缓、已结束。默认打开「轮到你」。Tab 上的数字照旧是这一组的个数。
- **轮到你**：收的 Issue、排序（开始等你的时间从新到旧）和按分类筛选都和原来的「待关注」一样。空状态「没有在等你的 Issue」，提示「Agent 停下来等你时，Issue 会出现在这里。」不变。
- **工作中**：原来的「进行中」去掉搁置的 Issue，剩下 Agent 在工作的和排队中的，排序不变（最早启动的在上）。空状态「没有工作中的 Issue」，提示「Agent 在工作或在排队的 Issue 在这里。」
- **暂缓**：原来的「未开始」加上搁置的 Issue。每个项目里先列搁置的（最近搁置的在上），再列草稿（To Do 的在前，再按创建时间从新到旧，和原来一样）。搁置的卡片照旧写「已搁置 · 原因」。空状态「没有暂缓的 Issue」，提示「草稿和你搁置的 Issue 在这里。」
- **已结束**：内容不变。
- **边界：搁置之后 Agent 自己又干起活来**（例如后台任务结束，claude 自己开了新回合）。搁置标签只有你操作、新的停止或结束才会去掉，所以这时 Issue 还带着「已搁置」，Agent 却在工作。按「下一步谁动」，它放在「工作中」，卡片照旧写「已搁置 · 原因」；Agent 停下来后，它回到「暂缓」或「轮到你」。

**选中的卡片离开当前 Tab 时的牌子**

选中的卡片离开当前 Tab 时仍然留在原位，盖一块牌子说明它去了哪里，换一个选中的卡片或换 Tab 后才离开。规则和原来一样，下面几块牌子的文字改了或新加：

| 情况 | 原来 | 改后 |
|---|---|---|
| 在「轮到你」里把 Issue 搁置了（去了暂缓） | 已处理 | 已搁置 |
| Issue 又要你处理了（去了轮到你） | 需要关注 | 轮到你 |
| 在「暂缓」里启动了草稿 | 已启动 | 已启动（不变） |
| 在「暂缓」里接着处理了搁置的 Issue，例如发了消息（去了工作中） | 不会发生 | 已处理 |
| 在「轮到你」里处理完了（去了工作中） | 已处理 | 已处理（不变） |
| 完成、取消、重新打开 | 已完成、已取消、已重新打开 | 不变 |

**首页**

- 「待你处理」块改名「轮到你」，内容、排序、筛选和每行的按钮都不变。
- 「进行中」块改名「工作中」，和 Workbench 的「工作中」收同样的 Issue：搁置的不再出现在这里。空状态「没有工作中的 Issue」。每一行的样子不变；原来搁置那一行写的「已搁置 · 原因」随搁置的 Issue 一起离开这一块。
- 搁置的 Issue 改进「最近动过的 Issue」，和其余卡片一起按最后一次变化排，最多 8 条。搁置得久、排不进 8 条的，首页上就看不到了，在 Workbench 的「暂缓」里能找到。
- 读数：
  - 「待你处理」改名「轮到你」，数字和分类计数不变，点了照旧回到全部分类、滚到「轮到你」块。
  - 「Agent 在工作」改名「工作中」，**数字和下面「工作中」块的数字一样**，排队中的也算。读数里的灯只在真有 Agent 在干活时才呼吸，只有排队中的时候不呼吸。点了照旧滚到「工作中」块。
- 项目一览每个项目右边的「N 个在等你」「N 个在工作」不变。

**哪些地方的「待你处理」不改**

「轮到你」是一组 Issue 的名字。Issue 栏顶部那块「待你处理」说的是这一个 Issue 上要你处理的那件事，外观页的「待你处理的分类」说的是这些事怎么分类，这两处保留原名。

**命令行 `vibench overview`**

每个项目下列出没结束、启动过的 Issue，前面的标签改用新名字：

- 有关注的：`[轮到你 · <原因>]`（原来 `[待关注 · <原因>]`）
- 搁置的：`[暂缓 · 已搁置 <原因>]`（原来算在 `[进行中]` 里）
- 其余：`[工作中]`（原来 `[进行中]`）
- 一个都没有时写「没有轮到你、工作中或已搁置的 Issue。」（草稿不列，所以不说「暂缓」）

草稿和已结束的仍然不列。

**旧链接**

以前收藏或分享的 Workbench 链接，地址里带着原来的「进行中」「未开始」Tab，打开后进对应的新 Tab：原来的「进行中」进「工作中」，原来的「未开始」进「暂缓」。

### 不做的事

- 不改看板的类别（In Progress 等）和 Issue 的状态，也不改它们的显示名。
- 不改关注原因的四个分类和它们的颜色。
- 不改 Issue 栏顶部「待你处理」那块、外观页「待你处理的分类」的名字。
- 不改项目一览里「N 个在等你」「N 个在工作」的计数和文字。
- 首页不加「暂缓」块。
- 不改 Issue 的灯：搁置之后照旧是空闲的白灯。
- 不改 Web Push 和系统通知的文字。

### 验收标准

1. Workbench 侧栏四个 Tab 依次叫「轮到你」「工作中」「暂缓」「已结束」，默认打开「轮到你」。
2. 一个 Issue 在等你时在「轮到你」；把它搁置后，它离开「轮到你」，卡片原地显示「已搁置」，换选中后出现在「暂缓」，写着「已搁置 · 原因」。
3. 「暂缓」里同一个项目的搁置的 Issue 排在草稿前面，最近搁置的在上；草稿的顺序和原来的「未开始」一样。
4. 「工作中」里只有 Agent 在工作的和排队中的 Issue，没有搁置的；排序和原来的「进行中」一样。
5. 在「暂缓」里给搁置的 Issue 发消息后，卡片原地显示「已处理」，换选中后出现在「工作中」；草稿启动后显示「已启动」。
6. 搁置的 Issue 又要你处理时（例如 Agent 又停下来），卡片原地显示「轮到你」。
7. 首页的块依次叫「轮到你」「工作中」「最近动过的 Issue」；搁置的 Issue 不在「工作中」，在「最近动过的 Issue」里（在最近 8 条之内时）。
8. 首页读数叫「轮到你」「工作中」；「工作中」的数字等于「工作中」块的个数，包括排队中的；只有排队中的 Issue、没有 Agent 在干活时，读数的灯不呼吸。
9. Issue 栏顶部和外观页的「待你处理」名字没变。
10. 打开带原来「进行中」Tab 的旧链接进「工作中」，带原来「未开始」Tab 的进「暂缓」。
11. `vibench overview` 的标签是 `[轮到你 · …]`、`[工作中]`、`[暂缓 · 已搁置 …]`，没有 `待关注` 和 `进行中`。

## Tech Design

只改 Web 的分组、文字和命令行的输出，Server、协议、HTTP 契约都不动，所以不加 `API_VERSION`、不改 `PROTOCOL_VERSION`。

### 现状

- **分组规则**在 `apps/web/src/lib/workbench.ts`：`WorkbenchTab = 'attention' | 'active' | 'todo' | 'ended'`。`tabOf` 的规则是：草稿 → `todo`；done 或 cancelled → 14 天内为 `ended`，否则不在任何 Tab；有 `attention` → `attention`；其余（包括搁置的）→ `active`。`cardOrder` 管各 Tab 的排序，`groupCards` 按项目分组，`tabCards` 跨项目，`tabCounts` 计数。`lingering(selected, shownTab, card, now)` 给离开 Tab 的选中卡片返回牌子文字。
- **暂留**：`apps/web/src/lib/workbench-view.ts` 的 `heldPlace` 记下选中卡片在 Tab 里的位置（`HeldPlace`），`withLingering` 在卡片离开后把它放回原位，牌子文字取自 `lingering`。Sidebar 每次渲染都更新 `held`（`apps/web/src/features/workbench/Sidebar.tsx:89-92`）。
- **Tab 的定义**：`apps/web/src/features/workbench/workbench-context.ts:109` 的 `TABS`（label、empty、hint），`tabParam` 从地址的 `?tab=` 取值，不认识的值回到 `attention`。`WorkbenchPage.tsx:66` 读它，`IssueCard` 的链接用 `paths.workbench(issue.id, tab)` 把 Tab 写回地址。Sidebar 的 `TAB_ICON` 是 Inbox、Activity、FilePen、CheckCheck。
- **卡片**：`apps/web/src/features/workbench/IssueCard.tsx` 的 `CardLamp` 和 `CardBody` 按 Tab 选样子：`active` 用 `issueLamp` 和 `Running`（`Running` 已经会显示「已搁置 · 原因」牌子），`todo` 是白灯「草稿」加 `NotStarted`（显示类别名、创建时间、初始会话）。
- **首页**：`apps/web/src/lib/home.ts`。`homeReadouts.working` 数的是 `tab === 'active' && atWork(issue)`，`activeCards` 取 `active` Tab，`recentCards` 排除首页上面两块已经显示的卡片，`projectGlances.working` 也是 `active && atWork`。`atWork` 定义在 home.ts：`agentWorking(issue) && !issue.session?.waitingForUser`，`agentWorking` 在 `lib/session-state.ts:76`。组件在 `apps/web/src/features/home/`：`Readouts.tsx`（「待你处理」「Agent 在工作」，后者的灯 `breathe={Boolean(working)}`），`WaitingBlock.tsx`（标题「待你处理」，在第 70、79 行两处），`IssueLists.tsx` 的 `ActiveList`（标题「进行中」），`parts.tsx` 的 `HOME_BLOCK = { waiting, active: 'in-progress', recent }`；`pages/HomePage.tsx:127` 调 `activeCards`。
- **搁置标签什么时候去掉**：`apps/server/src/domain/attention.ts`。新的关注置位时清掉（第 55 行），用户操作或结束时清掉（`removeShelf`，第 77 行）；Agent 自己开始新回合只清关注、不清搁置。所以会出现「带着搁置标签，Agent 在工作」。
- **命令行**：`apps/cli/src/render.ts:302` 的 `renderOverview`，跳过草稿和已结束的，标签写 `待关注 · <reason>` 或 `进行中`。没有单元测试。`apps/cli/src/skill.ts:49` 的 skill 说明写「哪些 Issue 正在进行」。

### 方案

`tabOf` 改为按「下一步谁动」分组，Tab 的 id 一起改名，地址里认旧 id；UI 文字照 PRD 改；首页「工作中」的读数改数整个 Tab。

关键决策：

1. **Tab id 改成 `attention | working | hold | ended`**，不保留 `active`、`todo`。理由：`todo` 和类别的 type `todo` 同名（`cardOrder` 里两者紧挨着），`active` 对应「工作中」也名不副实，留着旧 id 就是把这次要消除的歧义搬进了代码。`attention` 就是关注本身，不改。旧链接由 `tabParam` 映射：`active → working`、`todo → hold`。被否决的做法：id 不变只改 label（省事，但代码里的 `'todo'` 将是「暂缓」，以后的人照样会读错）。
2. **`tabOf` 的新规则**按顺序判断：草稿 → `hold`；done 或 cancelled → `ended` 或不在任何 Tab（不变）；有关注 → `attention`；有搁置标签且 `!atWork(issue)` → `hold`；其余 → `working`。搁置着的提问回合 `busy` 为真但 `waitingForUser` 不空，`atWork` 为假，所以照样进 `hold`。
3. **`atWork` 挪到 `lib/session-state.ts`**，紧挨着 `agentWorking`。`workbench.ts` 要用它，而 `home.ts` 已经引用了 `workbench.ts`，留在 home.ts 会形成循环引用。home.ts 改成从 session-state 引入。
4. **暂缓 Tab 里的卡片**：搁置的卡片沿用 `working` 的样子（`issueLamp` 加 `Running`，空闲时是白灯，写「已搁置 · 原因」和最近动态），草稿沿用原来 `todo` 的样子。在 `IssueCard` 里先算一个 `look`：`shown === 'hold' && issue.status !== 'draft'` 时为 `'working'`，否则为 `shown`，交给 `CardLamp` 和 `CardBody`。被否决的做法：给搁置的卡片新写一种 body（内容和 `Running` 一样，没必要）。
5. **区分草稿启动和接着处理搁置的 Issue**：两种情况里卡片都是从 `hold` 去了 `working`，只看卡片现在的样子分不出来。所以 `HeldPlace` 加一个 `draft: boolean`，由 `heldPlace` 在卡片还在 Tab 里时记下（`card.issue.status === 'draft'`）；`lingering` 加一个参数 `wasDraft`，`withLingering` 传 `held.draft`。Sidebar 的 `samePlace` 同时比较 `draft`。
6. **首页读数**：`HomeReadouts.working` 改成 `working` Tab 的卡片数（和「工作中」块一致），另加 `anyAtWork: boolean | null`，给读数的灯决定呼吸不呼吸。`projectGlances.working` 照旧数 `working && atWork`，按新规则算出来的集合和原来 `active && atWork` 一样（搁置但在工作的原来在 `active`，现在在 `working`）。
7. **暂缓 Tab 的图标**用 lucide 的 `ListPlus`（列表加一项，对应讨论里「queued ➕」的比喻），替换只表示草稿的 `FilePen`。另外三个图标不变。lucide-react 已经带了 `ListPlus`。
8. **命令行**不引入 Web 的 lib，在 `renderOverview` 里写同样的条件：有关注 → `轮到你 · <reason>`；有 `shelf`，并且不是（`session?.busy` 且 `!session.waitingForUser`）→ `暂缓 · 已搁置 <shelf.reason>`；其余 → `工作中`。命令行一向直接写 reason 的原值，不翻译（和原来一样）。

### 数据变动

无。不改表、HTTP 契约和协议。浏览器里没有持久化 Tab 的 id（只在地址上），旧地址靠 `tabParam` 映射。

### 逻辑变动

**`apps/web/src/lib/session-state.ts`**
- 新增并导出 `atWork(issue)`，从 home.ts 搬过来，连同注释。

**`apps/web/src/lib/workbench.ts`**
- `WorkbenchTab = 'attention' | 'working' | 'hold' | 'ended'`。
- `tabOf` 按决策 2 改。
- `cardOrder`：`working` 沿用原来 `active` 的规则（`firstStarted` 升序）。`hold` 的规则：有搁置的排在没有的前面；两张都搁置时按 `shelf.at` 从新到旧；两张都是草稿时沿用原来 `todo` 的规则（To Do 类别在前，再按 `createdAt` 从新到旧）。
- `tabCounts` 的初值换成新 key。
- `lingering(selected, shownTab, card, now, wasDraft = false)`，规则按顺序：不是选中的卡片或没离开 → 不返回；done → 已完成；cancelled → 已取消；`shownTab === 'ended'` → 已重新打开；有关注 → **轮到你**；`tabOf(card.issue) === 'hold'` → **已搁置**；`shownTab === 'hold'` → `wasDraft ? '已启动' : '已处理'`；其余 → 已处理。

**`apps/web/src/lib/workbench-view.ts`**
- `HeldPlace` 加 `draft: boolean`，`heldPlace` 填上它；`withLingering` 调 `lingering(..., held.draft)`。

**`apps/web/src/features/workbench/workbench-context.ts`**
- `TABS`：
  - `attention`：label「轮到你」，empty 和 hint 不变；
  - `working`：label「工作中」，empty「没有工作中的 Issue」，hint「Agent 在工作或在排队的 Issue 在这里。」；
  - `hold`：label「暂缓」，empty「没有暂缓的 Issue」，hint「草稿和你搁置的 Issue 在这里。」；
  - `ended` 不变。
- `tabParam`：先查旧 id 的映射表 `{ active: 'working', todo: 'hold' }`，再查 `TABS`，都不认识就是 `attention`。

**`apps/web/src/features/workbench/Sidebar.tsx`**
- `TAB_ICON` 的 key 换成新 id，`hold` 用 `ListPlus`。`samePlace` 比较 `draft`。注释里的「待关注」改成「轮到你」。

**`apps/web/src/features/workbench/IssueCard.tsx`**
- 按决策 4 算 `look`；`CardLamp`、`CardBody` 的分支 key 换成新 id。注释里的「待关注」改掉。

**`apps/web/src/lib/home.ts`**
- `atWork` 改从 session-state 引入（home.ts 不再定义它；有别处从 home.ts 引入 `atWork` 的话一并改掉，目前只有 home.ts 自己用）。
- `homeReadouts`：`working` = `working` Tab 的个数；新增 `anyAtWork` = 是否有 `working` Tab 里 `atWork` 的卡片，没读到卡片时为 null。`HomeReadouts` 的注释照新含义改。
- `activeCards` 改名 `workingCards`，取 `working` Tab。`ActiveSession`、`activeSession` 的名字可以保留（它们说的是那一行写的主会话），注释里的「进行中」改成「工作中」。
- `projectGlances`：`'active'` 换成 `'working'`。
- `recentCards` 不用改：搁置的卡片现在在 `hold`，不在 `exclude` 里，自然进来。

**首页组件**
- `features/home/parts.tsx`：`HOME_BLOCK.active: 'in-progress'` 改成 `working: 'working'`，调用处跟着改（Readouts、IssueLists）。
- `features/home/Readouts.tsx`：「待你处理」改成「轮到你」，「Agent 在工作」改成「工作中」，灯 `breathe={Boolean(anyAtWork)}`，滚到 `HOME_BLOCK.working`。顶部注释照改。
- `features/home/WaitingBlock.tsx`：两处 `title="待你处理"` 改成「轮到你」，注释照改。Issue 栏的「待你处理」不在这个文件里，不要碰。
- `features/home/IssueLists.tsx`：`ActiveList` 改名 `WorkingList`，标题「工作中」，空状态「没有工作中的 Issue」。行内的 `issue.shelf` 分支保留（搁置但 Agent 在工作的卡片会进这一块）。
- `pages/HomePage.tsx`：`activeCards` 改成 `workingCards`，`ActiveList` 改成 `WorkingList`。

**故事**
- `pages/HomePage.stories.tsx`：region 名「待你处理」改成「轮到你」，「进行中」改成「工作中」，故事名里的「进行中」也改掉。
- `pages/WorkbenchPage.stories.tsx:46`：`paths.workbench('iss_3', 'active')` 改成 `'working'`。第 167 行找的 region「待你处理」是 Issue 栏的，不改。
- 不新加故事。

**命令行 `apps/cli`**（先读 `apps/cli/AGENTS.md`）
- `src/render.ts` 的 `renderOverview` 按决策 8 改，空的时候写「没有轮到你、工作中或已搁置的 Issue。」。
- `src/skill.ts:49`：「哪些事在等用户、哪些 Issue 正在进行」改成「哪些 Issue 轮到用户、哪些在工作中或已搁置」。`test/skill.test.ts` 有快照或断言的话跟着改。
- 改完 `pnpm --filter @vibench/cli build`，dev 的 `/cli/download` 读的是编译出的 `dist/vibench`。

**文档**（同一个提交里改）
- `kb/docs/glossary.md`：
  - 第 32 行「In Progress、进行中、运行中」那一行：Workbench 和首页的分组改叫「工作中」，写明它不是类别；
  - 第 38 行、第 149 行：Tab 叫「轮到你」，首页的块和读数也叫「轮到你」，Issue 栏的块仍叫「待你处理」；
  - 第 190 行「首页和「待关注」也按分类筛选」；
  - 第 202 行「首页「进行中」」；
  - 第 591 行侧栏 Tab 的定义：四个 Tab 的新名字、英文和各收哪些 Issue，加上搁置但 Agent 在工作的边界；
  - 第 593 行「待你处理」：只剩 Issue 栏最上面的区块。
- `kb/docs/web/workbench.md` 第 51–61 行：Tab 名、暂缓的排序、暂留牌子的表。
- `kb/docs/web/home-and-projects.md` 第 45–59 行和第 84 行：块名、读数名、读数「工作中」怎么数、搁置的 Issue 进「最近动过的 Issue」。
- `kb/docs/web/notifications.md:26`、`apps/web/DESIGN.md:59`：「待关注」改成「轮到你」。
- `kb/docs/cli-internals.md:26`、`kb/docs/verification-steps.md:715`：overview 列出「轮到你、工作中、已搁置」的 Issue。
- `kb/docs/storybook.md:20`：HomePage 故事的说明。
- 最后 `rg -n "待关注|「进行中」|未开始" kb/docs apps/web/src apps/cli/src` 再扫一遍，剩下的只能是「回合进行中」这类别的意思。

### 实施步骤

注意：本仓库对 `apps/web` 下 `.ts`/`.tsx` 的 Edit/Write 会触发格式化钩子，把整个文件重排一遍。改现有文件用替换脚本（例如 Python 读写），别用 Edit 工具，免得 diff 里混进无关的格式改动。提交时用 `git commit -- <paths>` 只提交自己的文件（几个 agent 共用 index）。

- [x] 1. **先写测试**（这时会失败）：
  - `apps/web/test/workbench.test.ts`：`tabOf` 的新映射、`hold` 的排序、`lingering` 的新牌子；
  - `apps/web/test/workbench-tabs.test.ts`：四个 label、`tabParam` 的旧 id 映射；
  - `apps/web/test/workbench-view.test.ts`：`HeldPlace.draft` 和 `withLingering` 的「已启动」「已处理」；
  - `apps/web/test/home.test.ts`：`workingCards` 不含搁置的、读数 `working` 和 `anyAtWork`、`recentCards` 含搁置的；
  - 新建 `apps/cli/test/overview.test.ts`：`renderOverview` 的三种标签和空状态。
- [x] 2. `session-state.ts` 加 `atWork`；`workbench.ts`、`workbench-view.ts`、`home.ts` 按「逻辑变动」改。在 `apps/web` 里跑上面四个测试文件，全部通过。
- [x] 3. Workbench 组件：`workbench-context.ts`、`Sidebar.tsx`、`IssueCard.tsx`。
- [x] 4. 首页组件：`parts.tsx`、`Readouts.tsx`、`WaitingBlock.tsx`、`IssueLists.tsx`、`HomePage.tsx`。
- [x] 5. 故事：`HomePage.stories.tsx`、`WorkbenchPage.stories.tsx`。
- [x] 6. 命令行：`render.ts`、`skill.ts`，在 `apps/cli` 里跑 `pnpm test test/overview.test.ts`（和受影响的 `test/skill.test.ts`），然后 `pnpm --filter @vibench/cli build`。
- [x] 7. 文档：按上面的清单改，最后 rg 扫一遍。
- [x] 8. 收尾：根目录跑 `pnpm test --changed`、`pnpm typecheck`，再跑 `pnpm test:stories`（改了首页和 Workbench 这两个核心页面）。按 `pnpm test --changed` 打印的核对项对照 `kb/docs/reliability-checklist.md`。
- [x] 9. 截图验收（见下一节），提交。提交带 `--trailer "Verified: unit, stories, manual"`。

**完成情况（2026-11-24）**：主体在 `c8bd8694`（尾注 `unit, stories`：截图是单独验的，没回头改提交）。Storybook 截图验收通过，证据在 `tmp/2026-11-24-workbench-tab-regroup/screenshots/`。代码审阅通过，没有阻断。审阅后的两个提交：`0492f02a` 修了一个原有的 bug（切到别的 Tab 再切回来，离开的选中卡片又带着牌子出现）；`fa23227b` 把外观页样张标题改成「首页的轮到你」（用户定），`verification-steps.md` 改写成如实描述工作流状态牌，`atWork` 的注释只说分组。CLI 判断「工作中」时不查进程是否存活，审阅查过：Server 输出的 `busy` 已包含存活判断，和 Web 一致，不改。

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 1 四个 Tab 的名字和默认 | `workbench-tabs.test.ts`：`TABS` 的 label 依次是「轮到你」「工作中」「暂缓」「已结束」，`tabParam(null)` 是 `attention`；截图看侧栏 |
| 2 搁置后进暂缓，原地显示「已搁置」 | `workbench.test.ts`：带 `shelf`、没有关注、空闲的 Issue `tabOf` 为 `hold`；`lingering` 在 `shownTab = 'attention'`、卡片已搁置时返回「已搁置」 |
| 3 暂缓的排序 | `workbench.test.ts`：同一项目里两张搁置的（不同 `shelf.at`）、To Do 和 Backlog 草稿各一张，`groupCards(..., 'hold')` 的顺序是新搁置、旧搁置、To Do、Backlog |
| 4 工作中只有在工作和排队的 | `workbench.test.ts`：`running`、`waiting`、`error`（无关注）、未知状态为 `working`；带 `shelf` 且 `atWork` 的为 `working`；带 `shelf`、提问还挂着的（`busy` 且 `waitingForUser`）为 `hold`；`working` 的排序同原来 |
| 5 暂缓里启动草稿或接着处理搁置的 | `workbench-view.test.ts`：`heldPlace` 记下 `draft`；草稿离开 `hold` 显示「已启动」，搁置的离开显示「已处理」 |
| 6 又要你处理时显示「轮到你」 | `workbench.test.ts`：卡片有关注、`shownTab` 不是 `attention` 时返回「轮到你」 |
| 7 首页的块，搁置的进最近动过的 | `home.test.ts`：`workingCards` 不含搁置的；`recentCards` 含搁置的。`HomePage.stories.tsx` 找得到 region「轮到你」「工作中」 |
| 8 读数的名字、数字和灯 | `home.test.ts`：读数 `working` 等于 `workingCards` 的个数（含排队中的）；只有排队中的时 `anyAtWork` 为 false。截图看读数 |
| 9 Issue 栏和外观页的「待你处理」不变 | `WorkbenchPage.stories.tsx:167` 原有的 region「待你处理」断言照旧通过；截图看 Issue 栏 |
| 10 旧链接 | `workbench-tabs.test.ts`：`tabParam('active')` 为 `working`，`tabParam('todo')` 为 `hold` |
| 11 命令行 | `apps/cli/test/overview.test.ts`：有关注、搁置、在工作各一张卡片，输出里有 `[轮到你 · question]`、`[暂缓 · 已搁置 plan]`、`[工作中]`，没有「待关注」「进行中」；没有可列的时输出空状态那句 |

**截图**：在 `storybook` 组或 dev 组看一眼，存到本任务的 scratch 目录 `tmp/2026-11-24-workbench-tab-regroup/screenshots/`：
- Workbench 侧栏四个 Tab；
- 暂缓 Tab 里一张搁置的卡片和一张草稿：`scenes.workbenchComments()` 里有 `iss_shelf`，打开 `paths.workbench('iss_shelf', 'hold')`；
- 首页的「轮到你」「工作中」两块和读数，手机和桌面各一张。

这次不改 Server 的会话逻辑、Dispatcher 和协议，不需要按 `kb/docs/verification-steps.md` 走真实的 claude。

### 风险与待定

- **搁置但 Agent 在工作的卡片会在两个 Tab 之间跳**：Agent 开始工作时它在「工作中」，停下时新的停止挂上关注，它去「轮到你」（同时去掉搁置标签）。这和「下一步谁动」一致，而且很少发生；如果实际看到卡片来回跳得烦，再考虑一律放进暂缓。
- **读数「工作中」包括短暂的空闲**：回合结束后 Reporter 在整理、还没挂上关注的那几秒到几十秒里，Issue 没有关注也没在工作，会算在「工作中」里（原来 `active` 就是这样，只是原来的读数不数它们）。属于预期之内。
- **暂缓图标 `ListPlus`** 是实现时定的，用户不满意就换（备选 `CirclePause`；不过讨论里 ⏸️ 比的是「轮到你」，用暂停图标可能让人误会）。
- 第 5 条决策依赖 `heldPlace` 在卡片离开之前至少渲染过一次（它本来就是这样记位置的）。如果卡片在 Tab 里从没渲染过就离开了，本来就不会暂留，不受影响。
