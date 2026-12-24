---
created: 2026-12-23
tags:
  - coordinator
  - web
  - ui
---

# Status 在左栏只写开头几行，全文在弹窗里看

> 用户已批准（2026-12-23，T87，E:1753、E:1755，取代 T84 的「在左栏里限高滚动」），已实施（T88），还没发布。样子以[可以点的原型](mockups/status-dialog.html)为准，行为以这份规划为准。

## PRD

### 背景

左栏的 Status 有三段：目标、进展、下一步。Coordinator 写多长就有多长，左栏一行只放得下十几个字：

- 现在开着的 14 个 Coordinator 里，「进展」超过四行的有 13 个，最长 110 行；「下一步」超过四行的有 9 个，最长 61 行。
- 「下一步」全文铺开，「进展」点一下也在原地铺开。最近一份 Status 因此高 1,571 像素，要滚过它才看得到 Flags 和 Tasks。
- 三段里只有「下一步」有标题。

用户原话：

> 如果 Status 要展开，是否应该让它在弹窗中展开，而不是在侧边栏中展开，包括上面的描述部分。
>
> 应该为每一个条目的各个部分补充标题。
>
> 1. 平时背景是白色的，鼠标移动到某一块时，该块背景变为浅灰色。
> 2. 点击任意一块后，打开同一个 Status 弹窗。
> 3. 弹窗底部通过两个 Tab 来显示不同的信息。
>
> 你觉得这个逻辑怎么样？……左侧栏不应该展开过长的部分。

### 这个逻辑怎么样

**成立，比在左栏里限高滚动好。** 左栏该回答「大致到哪了」，几行就够；读全文要的是宽度，弹窗一行能放约 40 个字，是左栏的两倍多。上一版只治了「占地方」，没治「在窄栏里读长文」，还多了一层滚动里的滚动。

- **两个 Tab 合适。** 进展和下一步各有一千字上下，每一段差不多是一屏。放在一页里要滚很远才到下一步，并排两列又窄回去了。
- **代价**：超过四行的「下一步」以前扫一眼就有，以后要点一下。Status 不常看，值得。

在用户的想法上补了三处：点哪一块，弹窗就停在那一块的 Tab；目标不进 Tab，一直在弹窗上面；从弹窗里点开一个 Task，能退回 Status。

### 目标

左栏里 Status 的高度有上限，想看全文时一次点击就能在宽的地方读完。

### 功能与交互

**1. 左栏分上下两块。** 上面一块是「目标」和「进展」，下面一块是「下一步」，三段都有标题。

- 目标最多三行，进展和下一步各最多四行，超出的写省略号。不到时有多少占多少。
- 三个标题是深色粗体。内容自己带的小标题在左栏里是灰色粗体，看得出谁在谁下面；弹窗里照旧是深色。
- 平时没有底色，鼠标移上去整块变浅灰，和下面各行一样。
- 左栏里不再展开，也不在里面滚。
- 里面的编号和 Worker 名字照旧能悬停预览、能点，点了打开的是它们自己，不是 Status。

**2. 点任意一块，打开同一个 Status 弹窗。** 点上面一块停在「进展」，点下面一块停在「下一步」。内容很短、没有省略时也能点开。

**3. 弹窗。**

- 顶上是「Status」和「11:36 更新」，右边关闭。大小和位置跟 Task、Flag 的详情一样。
- 接着是「目标」全文，换 Tab 时一直在。
- 目标下面是两个 Tab：「进展」「下一步」。内容在 Tab 下面滚，目标和 Tab 不动。
- 换 Tab 时弹窗的大小不变，各自记得滚到哪里。
- 点里面的编号，在同一个弹窗里看那一条，标题左边有「← Status」，点了回到原来的 Tab 和位置。点 Worker 名字，关掉弹窗，进到它的会话。
- 按 Esc、点外面、点关闭都关掉，焦点回到点开它的那一块。
- 键盘：Tab 键能停在两块上，回车打开；弹窗里左右方向键换 Tab。

**4. Coordinator 更新 Status 时**，开着的弹窗里内容和时间跟着变，Tab 和滚动位置不动。

**5. 缺了一段时。** 左栏不画那一段和它的标题；整块都没有就不画那一块。弹窗里两个 Tab 都在，缺的写「Coordinator 还没写进展」「Coordinator 还没写下一步」。三段都没有时和现在一样，写「Coordinator 写了 Status 会出现在这里」，没有可点的。

**6. 手机的「全局」一样改。** 同样两块，点开后弹窗从底部升起，后退回到「全局」。

### 不做的事

- 手机 Thread 顶上的「下一步」不变，仍是两行加「展开全文」。它本来就限了高。
- 不加快捷键，不加「复制」，不能在弹窗里改 Status。
- 小标题「Status」照旧能把整节折起。
- 不改 Coordinator 写 Status 时的长短要求。

### 验收标准

- 很长的 Status 在左栏里不超过「目标三行、进展四行、下一步四行」，Flags 不用滚就看得到。
- 三段都有标题。
- 鼠标移到哪一块，哪一块变浅灰，另一块不变。
- 点上面一块，弹窗停在「进展」；点下面一块，停在「下一步」。两次是同一个弹窗。
- 换 Tab 时，弹窗的大小和 Tab 的位置都不动。
- 左栏里点 T3，打开 T3；弹窗里点 T3，看完能退回 Status 原来的位置。
- 弹窗开着时 Coordinator 更新了 Status，内容跟着变。
- 手机「全局」里同样能点开，后退回到「全局」。

## Tech Design

### 方案

只改 Web。弹窗用现有的详情外壳 `DetailDialog`，由打开 Task、Flag 详情的同一处状态管，手机的后退、焦点归还、点编号看详情都现成。

| 决定 | 理由 | 没选的 |
|---|---|---|
| Status 是详情弹窗的又一种内容（`useRecordDetails` 里多一个选项） | 编号本来就在这个弹窗里换内容；手机上是同一层，后退不用另写 | 单独一个弹窗：点编号时要叠两层，手机要多一种层 |
| 每一块底下垫一个真按钮，字盖在上面、不接鼠标 | 整块能点、能用键盘停、有名字；块里的编号仍是自己的按钮，不会按钮套按钮 | 给整块加 `onClick`：键盘到不了 |
| Tab 用 `radix-ui` 的 `Tabs`，两份内容都挂着、叠在同一格 | 弹窗高度取两份里高的那个，换 Tab 不跳；滚动位置自然留着 | 只画当前一份：每换一次弹窗就变高变矮 |

### 数据变动

无。

### 接口变动

HTTP、协议、`API_VERSION` 都不动。组件：

- `LeftColumn` 加 `onStatus: (tab: 'summary' | 'next') => void`。
- `useRecordDetails` 的返回值加 `openStatus(tab)`。
- `RecordDialog`、`QuestionDialog` 加可选的 `back`，原样传给 `DetailDialog`（它已有这个 prop，Issue 弹窗在用）。

### 风险与待定

- **「快捷键和 cmd bar」分支也改了 `DetailDialog.tsx`（3 行）和 `CoordinatorWorkPage.tsx`（2 行）**，后合入的一方对齐。
- **省略号画在列表里**靠 `-webkit-line-clamp`，现在的「进展」已经这样用，原型在 Chromium 和 WebKit 里都正常。真的 Safari 和 iPhone 没看过。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `apps/web/src/features/coordinator/LeftColumn.tsx` 的 `StatusBody` 画三段：`.st-goal`、`.st-sum`（`clamp` 时四行，点了展开）、`.st-next`。桌面左栏和手机「全局」共用。
- `RecordDetail.tsx` 的 `useRecordDetails` 管一个 `selection`（`id`、`whole`、`phone`、`opener`），画 `RecordDialog` 或 `QuestionDialog`。手机上打开时进 `record` 这一层。弹窗里点编号是原地换 `id`。
- `DetailDialog.tsx` 是外壳：标题、状态、关闭、`back`、`wide`（600 宽）。
- `.crd` 默认有 `min-width: 1024px` 和 `container-type: size`，`coordinator.css` 里两处 `:not(.home, .issue-dialog, .rc-pop, .tip, .qd)` 排除了弹窗用的几种。

### 逻辑变动

- **`LeftColumn.tsx`**：`StatusBody` 改成两个 `.st-part`，删掉 `full` 状态和 `.st-sum`。每块是 `button.st-hit`（`aria-haspopup="dialog"`，名字「目标和进展，看全文」「下一步，看全文」）加标题和截短的内容。
- **`StatusDialog.tsx`（新）**：`DetailDialog` 加 `wide`，标题「Status」，状态写更新时间。里面是目标、`Tabs`、两份 `Rich`。编号和 Worker 名字照 `QuestionDetail.tsx` 的做法，用 `GoQuestion`、`RecordLinks` 换成弹窗里的去处；还在等回答的 Question 先关弹窗再开答题面板。
- **`RecordDetail.tsx`**：
  - `selection` 加一种 Status，带 `tab`。从 Status 点编号时，把当前的 Tab 和两份的滚动位置记在 `from` 里；有 `from` 就给 `back`，点了回 Status 并还原。详情里再点别的编号，`from` 留着，「← Status」直接回 Status。
  - 内容从最新的 `work.status` 取，不存副本。
- **键盘次序**：被省略号截掉的编号现在也能用 Tab 键停上去，看不见。左栏里的编号和 Worker 名字改成不进 Tab 键的次序（一个 context，`ShortRef`、`WorkerRef` 读它），键盘从弹窗里点。
- **`coordinator.css`**：原型里「这次改的样式」一段可以照抄，换掉 `.st-sum`、`.st-next` 几行；`.st-md` 还给手机的 `.mob-next` 用，不改。上面说的两处 `:not(…)` 都加上 `.sd`，原型里的 `min-width: 0 !important` 和 `container-type: normal` 就不用了。
- **文档**，和代码同一个提交：`kb/docs/coordinator/ui/02-work.md` 五节表格里 Status 那一行，和讲编号能点开的那一条。

### 实施步骤

一个 Task，从最新的 master 建 worktree。

- [x] 左栏两块和标题
- [x] 弹窗、两个 Tab
- [x] 从 Status 点进详情再退回，手机的后退
- [x] 故事和文档

1.3.0 的候选提交里没有这次改动。1.3.0 公开之前可以合入 master，不发到 live。

实施时按实际调整的几处：

- `onStatus`、`openStatus` 多带一个参数，被点的那一块：Safari 里点按钮不会让它得到焦点，照原来记「当前焦点」，关掉弹窗后焦点回不去。
- Tab 和滚动位置记在弹窗外面的一处，不放进 `from`：从弹窗里点开 Issue 再关掉，也要回到原处。`selection` 里只记是不是从 Status 来的。
- `DetailDialog` 多一个 `still`：在同一个弹窗里换内容时，手机上不再从底部升起一次。原来从 Task 点到 Question 也会再升一次，一起改了。
- 代码块和表格不算进 `-webkit-line-clamp` 的行数，Chromium 里会整块露出来，左栏里改成按行排。现在的 Status 里都没有这两样。
- 左栏里 Status 的链接也不进 Tab 键的次序，理由和编号一样。

### 测试与验证

- **故事**（`src/pages/CoordinatorRecords.stories.tsx`）：
  - `StatusList` 改写：三段都有标题，长内容被截短；点左栏里的 D1 打开 D1；点上面一块停在「进展」，点下面一块停在「下一步」；换 Tab 前后弹窗的高度和 Tab 的位置一样。
  - 弹窗里点一个编号，再点「← Status」，Tab 和滚动位置都还在；Esc 后焦点回到那一块。
  - 弹窗开着时推送新的 Status，内容跟着变，Tab 不变。
  - 手机宽度：从「全局」点开，后退回到「全局」。`PhoneStatus`（Thread 顶上的「下一步」）不改，照样通过。
- **截图**：桌面浅色、深色，手机各一张，对照原型，WebKit 里再看一眼省略号。细节由用户在浏览器里看。
- 收尾跑 `pnpm typecheck`、`pnpm test:remote unit --changed`、`pnpm test:remote stories`。没有改 Server、Dispatcher、协议，不用对着真实的 claude 走查。
