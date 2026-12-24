---
created: 2026-12-23
tags:
  - coordinator
  - deck
  - web
  - ui
---

# 「等你处理」能按 Coordinator 分组，能换先后

> 用户已批准（2026-12-23，T82，E:1705），已实施（T86），还没发布。样子以[可以点的原型](mockups/waiting-list.html)为准，行为以这份规划为准。

## PRD

### 背景

工作页左栏打开「所有 Coordinator」后，最上面是「等你处理」。它把所有 Coordinator 的事混在一起，等得最久的在上。同时开着几个 Coordinator 时，一个 Coordinator 的事散在各处，有的一家就占十来件，想集中处理一个或先放下一个都不方便。

用户原话：

> 左侧的「等你处理」需要有按 coordinator 分组的功能，有对应的开关，并且开关会记住选择，设计一下。coordinator 的分组显示 project，并按 project 排序。还要有一个排序方式的开关，在从新到旧和从旧到新之间切换

### 目标

一眼看出每个 Coordinator 有哪些事在等，也能随时换成先看刚来的。

### 用户已定

- 按 Coordinator 分组，有开关，记住选择。
- 组上显示 Project，组按 Project 排。
- 另有一个开关，在从旧到新和从新到旧之间换。
- 首页中间栏的「等你处理」一起加，两处共用一个选择（E:1705）。
- 组名上不要悬停提示，它会挡住下面的事（E:1696）。

### 功能与交互

**1. 标题右边两个按钮。** 只有图标，悬停写点了会怎样。右边缘和下面的时间对齐。

| 按钮 | 图标 | 悬停 |
|---|---|---|
| 分组 | 缩进的列表，开着时带底色 | 关着「按 Coordinator 分组」，开着「取消分组」 |
| 先后 | 向下的箭头和三条横线。长的在上是从旧到新，短的在上是从新到旧，和下面等了多久一致 | 「换成从新到旧」，或「换成从旧到新」 |

- 提示在按钮上方，不盖住下面的列表。鼠标移开或点了就消失。
- 点了立刻变，列表的滚动位置不动，焦点留在按钮上。
- 没有在等的事、还没读到时不出现。读失败但有旧内容时照样能用。

**2. 不分组。** 和现在的样子一样，只是能倒过来。

**3. 分组。**

- 一个 Coordinator 一组。组名是 Coordinator 的名字，右边灰字是 Project。名字太长截断。鼠标移到组名上没有提示。还没有名字的写「新的 Coordinator」。
- **组的先后**：先按 Project 的名字排。同一个 Project 里，看各组最上面那件事：从旧到新时，等得最久的一组在上；从新到旧时，刚来事的一组在上。换先后不改变 Project 的次序。
- **组里的先后**：跟着「先后」按钮。
- 行里不再写 Coordinator 的名字。左栏里时间挪到第一行末尾，标题仍最多两行，每条比原来矮一行。
- 滚动时，正在看的那一组的组名停在顶上，不会忘了是谁的。
- 点组名收起或展开。收起后名字后面写件数，「· 3」。收起只在当前页面有效，刷新后都展开；换 Coordinator、从首页进出再后退都还在。

**4. 记住选择。** 两个按钮的选择都记在这个浏览器里，刷新、换 Coordinator、重新打开都在，同时开着的别的标签页跟着变。第一次用时不分组、从旧到新，和现在一样。浏览器不让保存时，只在当前页面有效。

**5. 首页中间栏的「等你处理」一起加。** 两处本来就是同一份列表，按钮、规则、记住的选择都共用。首页一行放得下，时间仍在右边；请你审阅的文件第二行只剩「要你看：…」，别的只有一行。首页选了一个 Project 时，组名右边不写 Project。

### 不做的事

- 手机的「等你处理」不变。它有自己的先后，「从第一件开始」按那个顺序走。
- 「进行中的 Coordinator」不分组，不加排序。
- 不加筛选、置顶、手动拖动，不记住收起的组。
- 不改通知、件数和点一条之后去哪里。

### 验收标准

- 左栏和首页的「等你处理」标题右边都有两个按钮，悬停说得清点了会怎样，提示不盖住列表。
- 鼠标移到组名上，不出现任何提示。
- 打开分组：每个 Coordinator 一组，写着 Project，同一个 Project 的组挨在一起。
- 换先后：不分组时整个列表倒过来；分组时 Project 的次序不变。
- 刷新页面、换到别的 Coordinator、从首页到工作页，选择都还在。
- 收起一组写着件数，换一个 Coordinator 后仍收着。
- 从没点过按钮的人，除了多出两个按钮，看到的和以前一样。
- 点一条事仍到原来的地方，Flag、问题、审阅、Coordinator 停下了都一样。
- 手机没有变化。

## Tech Design

### 方案

只改 Web。Server 照旧给一份等得最久在前的列表，分组和倒序在页面上算。

| 决定 | 理由 | 没选的 |
|---|---|---|
| 分组和先后在页面上算 | 列表本来就是整份给的，不分页，几十条 | 给接口加参数：要加 `API_VERSION`，每点一次重读一次 |
| 从新到旧就是把 Server 的次序整个倒过来 | 同一刻的几条也有固定的次序，来回切不会乱 | 按时间重新排，同一刻的要另定规则 |
| Project 按名字排（`Intl.Collator('zh-CN', { numeric: true })`），同名的按 ID | 位置固定，记得住在哪 | 按最近活动，和首页的 Project 格子一致，但一有动静组就换位置 |
| 选择存 `localStorage`，键 `vibench.deck.waits.v1`，两处共用一份 | 和列表开关、界面设置同一种做法 | 存到账号：要改接口，这种小选择不值得 |
| 收起的组只留在内存里 | 记到下次会让新来的事藏着没人看见 | 一起存进浏览器 |

### 数据变动

没有表和接口的变动。浏览器里多一个键 `vibench.deck.waits.v1`，值是 `{"group":false,"order":"old"}`，`order` 只有 `old`、`new`。读到缺的、认不出的字段，按默认值。

### 接口变动

HTTP、协议、`API_VERSION` 都不动。`AttentionGroups` 的 props 不变。`RowContent` 的 `detail` 可以为空，空的不画第二行。`HoverTip` 加可选的 `side`、`align`，默认仍在元素下方、左对齐。

### 风险与待定

- **标题绕开时间的写法在 WebKit 里要多包一层。** 原型第一版把浮动直接放在 `-webkit-box` 里，Chromium 正常，WebKit 里标题整个掉到时间下面。包一层 `display: block` 后两边都对。实现后要在 WebKit 里看一眼。
- **从新到旧时，新来的事会把下面的往下推。** 点错了只是进到另一件事，能退回来，所以不处理。
- **「快捷键和 cmd bar」正在另一个分支上做规划**，开工前看它有没有改这几个文件。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `apps/web/src/features/deck/AttentionGroups.tsx` 画这个列表，首页（`DeckPage.tsx`）和左栏（`CoordinatorListPanel.tsx`，带 `narrow`）共用。名字里有 Groups，现在并不分组。
- 数据是 `useDeckAttention(scope)`，次序在 Server 的 `attentionRows`（`domain/deck/coordinator-reads.ts`）里定：`since`、Coordinator ID、种类、编号。每行带 `coordinatorId`、`coordinatorTitle`、`projectId`、`projectName`。
- 样式：首页在 `deck/lists.css`，左栏的窄行在 `coordinator/coordinator-list.css`。标题 `.dk-h` 在 `deck.css`，已经是 flex。
- 手机走 `MobileInbox.tsx` 和 `lib/coordinator-mobile.ts`，不经过这里。

### 逻辑变动

- **`lib/deck-waits.ts`（新）**，纯函数：
  - `readWaitView(page)`、`keepWaitView(page, view)`：照 `lib/coordinator-list.ts` 的写法，存储不可用时不报错。
  - `orderWaits(rows, order)`：`old` 原样，`new` 倒过来，不改传进来的数组。
  - `waitGroups(rows, order)`：先 `orderWaits`，按 `coordinatorId` 分组，再按 Project 稳定排序。同一个 Project 里保持各组第一件在 `orderWaits` 里的先后。
- **`features/deck/use-wait-view.ts`（新）**：状态加 `storage` 事件的监听，照 `useViewSettings`。
- **`AttentionGroups.tsx`**：
  - 标题改成 `div.dk-h`，里面是 `h2` 和两个按钮。区域名「等你处理」不变，现有测试靠它找。
  - 图标用 lucide 的 `ListTree`、`ArrowDownWideNarrow`（从旧到新）、`ArrowDownNarrowWide`（从新到旧）。悬停用 `HoverTip`，不写 `title`。它现在固定在元素下方，给它加可选的 `side`、`align` 传给 `Tooltip`，这里用 `top`、`end`；不传时别处不变。分组按钮的名字固定是「按 Coordinator 分组」，开关用 `aria-pressed`；先后按钮的名字就是悬停的那句话。
  - 组名的按钮不加 `HoverTip`，也不写 `title`。
  - 一行抽成组件，分组和不分组共用，`key`、链接、预取都不变。左栏的行 `title` 照旧，里面有 Coordinator 的全名和 Project，组名截断时在这里看得到。
  - 收起的组：左栏用组件自己的状态，首页用 `useEntryState('deck:waits:' + scope, '')`，和 `CoordinatorRows` 的「最近结束的」同一个道理。`useEntryState` 只收简单的值，存成用逗号连起来的 ID。
- **样式**：原型 HTML 里「这次新加的样式」一段可以照抄。`.dk` 开头的放 `lists.css`，`.crd.clist-body` 开头的放 `coordinator-list.css`。
- **文档**，和代码同一个提交：`kb/docs/web/home-and-projects.md`「中栏的等待和工作页」、`kb/docs/coordinator/ui/02-work.md`「所有 Coordinator」、`kb/docs/coordinator/ui/04-deck.md`「等你处理」（还写着已经移走的「Issue 事件」那一组，一起改对）、`kb/docs/storybook.md`，以及 `apps/web/AGENTS.md` 里「悬停打开的东西只用 `HoverTip`」那一条（写着一律在元素下方）。

### 实施步骤

一个 Task，从最新的 master 建 worktree。

- [x] `lib/deck-waits.ts` 和测试
- [x] 两个按钮、记住选择
- [x] 分组、收起、组名停在顶上
- [x] 左栏和首页的样式，对照原型
- [x] 故事和文档

1.3.0 的候选提交里没有这次改动。1.3.0 公开之前可以合入 master，不发到 live。

实施时按实际调整的三处：

- 首页收起的组仍用 `useEntryState`，名字里多带这次打开页面的时刻（`performance.timeOrigin`）。它刷新后也会恢复，不带就做不到「刷新后都展开」。
- `HoverTip` 传 `side="top"` 时，鼠标一离开按钮提示就消失。照原来的做法，鼠标移到提示上它会留着，正好挡住下面的「新建 Coordinator」。
- 组名停在顶上时点它收起，滚动位置跟着调，组名仍在鼠标下面，不会连同整组滚出去。

### 测试与验证

- **逻辑测试**（`test/deck-waits.test.ts`）：
  - 几个例子：两个 Project 三个 Coordinator，两种先后各一份结果；没有名字的、同名的 Coordinator 各成一组。
  - 固定种子的随机列表：每件事恰好出现一次；同一个 Project 的组挨着，两种先后下 Project 的次序相同；每组里的先后和不分组时一致。
  - 存的值坏了、缺字段、存储不可用，都得到默认值。
- **故事**：
  - `DeckPage.stories.tsx`：打开分组、换先后，看组名、Project 和次序；选了一个 Project 时组名右边没有 Project。
  - `CoordinatorList.stories.tsx`：打开分组并收起一组，换一个 Coordinator，选择和收起都还在；点组里的 Flag 照样定位。
  - 每个故事开始前清掉 `vibench.deck.waits.v1`。
- **截图**：左栏和首页各一张分组的，左栏再用 WebKit 截一张，对照原型。细节由用户在浏览器里看。
- 收尾跑 `pnpm typecheck`、`pnpm test:remote unit --changed`、`pnpm test:remote stories`。没有改 Server、Dispatcher、协议，不用对着真实的 claude 走查。
