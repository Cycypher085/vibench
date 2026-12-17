---
created: 2026-12-14
tags:
  - coordinator
  - mobile
  - web
---

# 手机输入行和 Worker 现场

[走查修复总 plan](index.md) 的第 1 期。只改 Web 的手机布局，不改接口，不依赖别的期。

## PRD

### 背景

2026-12-14 的 iPhone 走查里，手机布局有六处用着别扭：

- **发图时输入框几乎不能用**。给 Worker 的输入框加一张图，左边的「＋ 添加附件」后面多出一段「1 个附件，最多 20 个」，把输入框挤到只剩三分之一宽；`![[IMG_6059.png]]` 折成三行，缩略图贴着屏幕下沿像被切掉（[截图](screenshots/worker-input-image-draft.png)）。Router 的输入框是同一种摆法，一样会中。
- **「＋ 添加附件」比输入框和发送按钮低一截**（[Router 输入框](screenshots/router-input-and-flag-card.png)、[Worker 输入框](screenshots/worker-talk-line.png)）。
- **直接谈的提示折成两行**。「你在和它直接谈，Router 看不到这段对话。交回时只发送总结。」和右边的「交回 Router」挤在一起（[截图](screenshots/worker-talk-line.png)）。
- **Worker 现场的上边缘看不清**。半屏的白色面板盖在白色的 Thread 上，分不出边界（[截图](screenshots/worker-panel-edge.png)）。
- **点 X 先回到 Workers 列表**。从「全部 Worker」进一个 Worker 的现场，点右上角 X 回到列表，再返回一次才回到 Thread。从顶部 Worker 条直接进去的，X 一步就回 Thread。同一个 X 在两条路上去的地方不一样。
- **Flag 卡片上的「查看 Worker」落点没用**。它打开整张 Workers 列表；相关的 Worker 已经归档时，列表里只有一行折着的「已归档 · 1」（[截图](screenshots/router-input-and-flag-card.png)）。

前两处是实现和确认过的设计稿不一致：设计稿（[D Alt 1](../2026-12-12-coordinator-mobile/mockups/d-alt1.html) 画面 10–12）里，附件是输入框左边一个和发送按钮同样大小的圆形「＋」按钮。

### 目标

手机上发图时输入框和不发图时一样宽；直接谈的提示不挤；Worker 现场和 Thread 分得开；X 和 Flag 卡片上的按钮一步到位。

### 功能与交互

**1. 输入行（Router 的输入框和 Worker 的输入框，手机布局）**

```
┌──────────────────────────────────────────┐
│ ┌────┐                                   │  缩略图在输入行上面排一行，
│ │缩略│× IMG_6059.png                     │  多了横向滑，不换行
│ └────┘                                   │
│ (＋) ╭──────────────────────────╮ (↑)    │  输入框一行时，＋、输入框、发送三样等高
│      │![[IMG_6059.png]] 看这张图 │        │  输入框的宽度不随附件个数变
│      ╰──────────────────────────╯        │
└──────────────────────────────────────────┘
```

- 输入框左边是一个圆形的「＋」按钮，和右边的发送按钮一样大。读屏名称是「加附件」。点它选文件，和现在的「＋ 添加附件」做同一件事。
- 输入框只有一行时，「＋」、输入框、发送三样一样高。字多了输入框往上长高，「＋」和发送留在最下面一行（和设计稿一样贴底）。
- 不显示「N 个附件，最多 20 个」。超过 20 个被拒绝时，原有的那行「没有添加…」的说明照旧出现。
- 缩略图排在输入行的上面，一行，比现在小；多了横向滑动，不往下换行。每个缩略图旁边仍然有文件名，仍然显示「上传中…」、「上传失败」和重试、「未在消息中引用」和「插入到消息」、× 移除；点缩略图仍然能看大图。
- 「没有添加…」的说明和上传状态那一行跟缩略图在一起，都在输入行上面。这一块太高时它自己滚动。
- 输入框和发送按钮始终在可见区域里：加了很多图、一次被拒绝很多个文件、键盘弹起时都一样，不会被上面那一块挤到要滚动才看得见。
- `![[文件名]]` 占位符的规则不变：选了文件就在光标处插入，粘贴和拖入也一样。
- 没有附件时，这一行除了左边的按钮换了样子，别的不变。

**2. 直接谈的提示（Worker 现场底部，正在和它直接谈时）**

- 文字缩成一行：「Router 看不到这段对话，交回只发总结」。右边的「交回 Router」位置和样式不变。
- 还没开始直接谈时的那句「在这里直接谈，Router 看不到这段对话。」不变。

**3. Worker 现场的上边缘**

- 半屏时，顶部有一条边线和一个朝上的阴影，一眼看得出它盖在 Thread 上面。
- 展开全屏时没有圆角、边线和阴影。
- 后面的 Thread 不压暗，现场顶上没有把手。

**4. Worker 现场的 X**

- 点 X 直接回到工作屏（Thread），不管是从哪里进来的。
- 头部面包屑里的「Workers」回到 Workers 列表（和现在一样）。
- 系统返回、左缘右滑、浏览器后退、键盘的 Escape 仍然一次退一层：现场 → 列表 → 工作屏。
- 点 X 回到工作屏之后再按返回，是离开工作屏（回首页或上一页），不会又回到 Workers 列表。

**5. Flag 卡片上的按钮**

按下面的顺序决定这个按钮去哪，前面的优先：

| 情况 | 按钮上写什么 | 点了去哪 |
|---|---|---|
| 有停滞的 Worker（现有行为） | 〈名字〉 〈停滞说明〉 看现场 | 那个 Worker 的现场 |
| Flag 的标题、影响、现状三段文字里只提到一个 Worker 的名字 | 查看 〈名字〉；它已归档时写「查看 〈名字〉（已归档）」 | 那个 Worker 的现场，已归档的也直接打开 |
| 文字里没提到 Worker，但这个 Coordinator 一共只有一个 Worker | 同上 | 同上 |
| 提到两个以上，或者有好几个 Worker 而文字里一个都没提 | 全部 Worker | Workers 列表 |
| 一个 Worker 都没有 | 不显示这个按钮 | — |

- 认名字的规则：名字要独立成词，`docs/search-api.md` 这样的路径里的不算（和 Thread 里把 Worker 名字画成链接是同一条规则）。另外多认两种写法：整个写在反引号里的名字（`` `fts5-check` ``）和写在加粗里的名字。Thread 正文里这两种不画成链接，这里要认，因为 Router 提到 Worker 时可能这样写，漏认就会退回「全部 Worker」。
- Router 之后改了 Flag 的现状文字，按钮指向会跟着变。

**6. Workers 列表里的「已归档」**

- 列表里只有「已归档」这一组时，这一组默认展开，可以手动折起。
- 还有别的组时，「已归档」仍然默认折起（现有行为）。
- 桌面右栏用的是同一个列表，跟着一样。

### 不做的事

- 不加遮罩，不加把手，不改 Worker 现场的高度和展开全屏的逻辑。
- 不改占位符的规则，不做「手机上不插占位符」。
- 不把「交回 Router」改成实心按钮，不把提示拆成顶部一条加底部一张卡。
- 不改桌面的两个输入框、Issue 表单、Deck 的开工框和 Issue 编辑框的样子。
- 不给 Flag 的数据加 Worker。

### 验收标准

在电脑 Chrome 的手机模拟（390×844，带「窄」的另看 360×800）和 Storybook 里核对：

1. Router 输入框和 Worker 输入框：左「＋」、中输入框、右发送；输入框一行时三样等高；输入四行字之后，「＋」和发送在最下面一行，底边和输入框的底边齐。「＋」的读屏名称是「加附件」。
2. 加一张图前后，输入框的宽度相同；`![[IMG_6059.png]] 看这张图` 在 390 宽下一行放得下；页面上没有「个附件，最多 20 个」。
3. 缩略图在输入行上面。加 6 张图：缩略图那一行横向滑动，输入框和发送按钮仍在可见区域里；把视口高度缩到 400（模拟键盘弹起）也一样；一次选 21 个文件、出现「没有添加…」的说明时也一样。
4. 缩略图上「上传中…」、上传失败和重试、「未在消息中引用」和「插入到消息」、× 移除、点开看大图，都还能用。
5. 一次选 21 个文件：看到「没有添加 〈文件名〉：一句话最多 20 个附件」的说明。
6. 桌面宽度（1280）下 Coordinator 的两个输入框、Deck 的开工框和 Issue 编辑框、Issue 新建表单的附件区，和改之前一样。
7. 直接谈时底部的提示在 390 和 360 宽下都是一行，文字是「Router 看不到这段对话，交回只发总结」，右边是「交回 Router」。
8. Worker 现场半屏时顶部有边线和朝上的阴影；展开全屏时没有。没有遮罩，没有把手。
9. 「全部 Worker」→ 点一个 Worker → 点 X：回到工作屏；此时再后退，不回到 Workers 列表。
10. 「全部 Worker」→ 点一个 Worker → 点面包屑「Workers」：回到列表。浏览器后退两次：现场 → 列表 → 工作屏；按 Escape 也是一次退一层。
11. Flag 卡片的五种情况（上表）各看一次；已归档的 Worker 能从按钮直接打开，打开的内容和从列表点进去一样；名字写在反引号里或加粗里的也认得出。
12. Workers 列表只有「已归档」一组时默认展开，能折起；有别的组时默认折起。

## Tech Design

### 方案

六处都在 `apps/web/src/features/coordinator/` 的手机分支和 `mobile.css`，加上共用的附件部件的一个可选开关。

- **输入行照设计稿改，占位符机制不动**（用户定的选项一）。左列从文字按钮换成图标按钮；缩略图从「输入行下面的网格」换成「输入行上面的一行」。参考实现：Deck 的开工框已经有图标式的加附件按钮（`features/deck/StartComposer.tsx` 里 `aria-label="加附件"` 的那个按钮，用的是同一个 `useComposerFiles` 的 `add`）；外观看设计稿 `.cmp` 里的 `.rb`。
- **共用部件只加可选开关，默认行为不变**。`useComposerFiles` 也被 Deck 的 `StartComposer.tsx`、`IssueEditor.tsx` 用，`AttachmentStrip` 还被 Issue 表单用；手机的一行式缩略图做成它们的可选项，只有 Coordinator 两个输入框在手机布局下打开。
- **X 回工作屏是「关掉所有面板层」**，不是「多退一层」。从别的面板（列表、全局、其他待办）进现场，X 都落到工作屏，规则只有一句话。系统返回不变。
- **Flag 卡片的 Worker 从文字里认，不改数据**（用户定的）。规则写成一个纯函数，和画面分开测。被否决的备选：只在唯一时直达（有好几个 Worker 时即使点了名也只能进列表）；让 Router 开 Flag 时写明 Worker（要改工具、提示文字、表和接口，另排）。
- **直接谈的提示只改手机这一句文字**，桌面用的那句不动。

### 数据变动

无。

### 接口变动

都是 Web 内部的形状，名字可以按代码习惯调整：

- `useComposerFiles`（`features/coordinator/composer-files.tsx`）：
  - 加第五个可选参数 `options?: { row?: boolean }`。`row` 为真时 `strip` 用一行式缩略图。
  - 返回值加 `iconPicker: ReactNode`：圆形「＋」按钮加隐藏的文件输入，读屏名称「加附件」，选到文件走现有的 `add`。没有 `attachments` 时是 `null`。
  - `picker` 和 `strip` 不传 `row` 时的行为不变。
- `AttachmentStrip`（`features/attachments/AttachmentStrip.tsx`）：加可选 prop `row?: boolean`，为真时缩略图排成一行、横向滚动、格子更小；默认不变。
- `useMobileWork`（`features/coordinator/use-mobile-work.ts`）的返回值加 `closeToWork: () => void`：关掉所有面板层回到工作屏；没有面板层时什么都不做。
- `lib/coordinator-mobile.ts` 加纯函数：

  ```ts
  /** The Worker a Flag's card goes to: the one its words name, or the only one there is; else null. */
  export function flagWorker(
    flag: Pick<CoordinatorFlag, 'title' | 'impact' | 'state'>,
    workers: readonly Pick<WorkerView, 'name'>[],
  ): string | null;
  ```

### 风险与待定

- **缩略图一行式的具体尺寸没有设计稿**：设计稿画面 10–12 只画了「＋」按钮，没画带附件的样子。按「功能与交互」第 1 条的草图做，格子高度以「加 6 张图、视口高 400 时输入行仍可见」为准；交付时给 390 和 360 宽的截图，用户看了不满意再调。
- **输入区有高度上限，而且整个会滚**：Router 的 `.dock` 最高 49%（视口高 500 以下 56%），Worker 的 `.wk-dock` 最高 42%，超出就整块滚动。视口高 400 时 `.wk-dock` 只有约 168 像素。输入行上面那一块里不只有缩略图，还有「没有添加…」的列表（一次拒绝很多个时有很多行）和上传状态行；这一块要自己限高、自己滚，输入行不在它的滚动区里，也不能被输入区整块的滚动带出去。
- **直接谈那句在 360 宽下贴着一行的上限**：审阅时估算文字约 212–215 像素，可用约 217–227 像素。故事里量这一行的高度来断言是单行；折行了就收 `.wd-talk` 的间距和内边距，不改文字（文字是用户定的）。
- **`flagWorker` 会认错的情形**：Worker 的名字是个普通词（例如 `test`），Flag 文字里正好用到。按钮上写着名字，点之前看得到，接受。
- **`closeToWork` 和直达链接**：从地址直接打开一个 Worker 的现场时，`use-mobile-work.ts` 会先在下面补一条工作屏记录，再把现场压上去，所以层数是 1，X 退一层正好到工作屏。补栈完成之前的几毫秒里 `layers` 是空的：这时点 X 没反应（现在的 `close()` 也一样），不处理；但不能调 `navigate(-0)`，那是刷新页面。不在这个空档里另走一次「换成工作屏」的跳转：补栈的第二步还在路上，会把现场又压回来。实现后在直达的情形下点一次 X 确认。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- **输入行**：`mobile.css` 131 行把手机的 `.composer` 排成三列网格（`auto minmax(0, 1fr) auto`，`align-items: end`）。`ThreadColumn.tsx` 1249 行和 `WorkerComposer.tsx` 105 行在手机上把 `files.picker('shrink-0')` 放进左列。它是 `AttachmentPicker`（`AttachmentStrip.tsx` 里）：一个 14 像素行高的文字按钮「＋ 添加附件」，有附件时后面接 `attachmentCount` 的说明（`lib/attachments.ts`），左列被撑到约 190 像素。390 宽下输入框只剩约 134 像素，去掉内边距约 106 像素放字。底边对齐让 14 像素高的文字沉在 38 像素高的输入框和发送按钮下面，这就是 A3。
- **缩略图**：`files.strip` 是 `.composer` 的最后一个子元素（`ThreadColumn.tsx` 1289 行、`WorkerComposer.tsx` 132 行），`mobile.css` 133 行让它占整行，排在输入行下面。它是 `AttachmentStrip` 的 `compact` 网格，每格最小 6.5rem。`composer-files.tsx` 里 `strip` 的外层是写死的 `<div className="mt-2">`，里面除了缩略图还有被拒绝文件的列表（`refused`）和上传状态行（`hold`）；`mobile.css` 133 行靠 `.composer > div:last-child` 选中它。Worker 的输入区 `.wk-dock` 最高 42%（`mobile.css` 198 行），Router 的 `.dock` 最高 49%（107 行，视口高 500 以下 56%，209 行），超出就整块滚动，所以缩略图贴着屏幕下沿。
- **桌面**：`ThreadColumn.tsx` 1326–1332 行和 `WorkerComposer.tsx` 86、140 行附近把 `files.picker()` 放在输入框下面那一行，不受影响。
- **直接谈的提示**：`WorkersColumn.tsx` 577 行，只在手机渲染：`{HAND_BACK_LINE.talking}。交回时只发送总结。`。`HAND_BACK_LINE.talking` 在 `lib/coordinator-talk.ts` 16 行，桌面也用。样式是 `.wd-talk`（`coordinator.css` 417 行、`mobile.css` 189–197 行），允许换行。
- **Worker 现场的外观**：`mobile.css` 176–183 行，`.crd.mobile[data-surface='worker'] > .col.right` 有圆角和 `box-shadow: var(--shadow)`。`--shadow` 定义在 `coordinator.css` 23 行，是给浮起的菜单用的，往下偏 10 像素，面板贴着屏幕底，阴影落在自己身后。184 行是全屏时的样子。
- **X**：`WorkersColumn.tsx` 头部 `aria-label="关闭Worker"` 的按钮调 `onClose`，`CoordinatorWorkPage.tsx` 370 行传的是 `mobile?.close`。`use-mobile-work.ts` 里面板是压在浏览器历史里的一层一层（`layers`），`close()` 是 `navigate(-1)`，只退一层。面包屑的「Workers」走 `workerPanel(null)`：下面一层是列表就退一层，否则把现场换成列表。`MobileWork.tsx` 293–295 行的 Escape 也调 `close()`。
- **Flag 卡片**：`MobileWork.tsx` 的 `MobileActions`。`flag` 是地址里 `?flag=N` 指的那个开着的 Flag，`stalled` 是第一个停滞的 Worker；有 `stalled` 就出「看现场」（`mobile.workerPanel(stalled.name)`），否则出「查看 Worker」（`mobile.open('workers')`）。Flag 的数据（`packages/http/src/coordinators.ts` 的 `CoordinatorFlag`）有 `title`、`impact`、`state`，`links` 只认 Thread 条目和 Issue，没有 Worker。
- **认名字**：`lib/coordinator-thread.ts` 的 `inlineTokens(line, workerNames)` 把一行文字切成片，独立成词的 Worker 名字是 `kind: 'worker'` 的一片。它先认反引号（`kind: 'code'`）和加粗（`kind: 'bold'`），最后才认名字，所以写在反引号或加粗里的名字不是 `worker` 片；`features/coordinator/parts.tsx` 的 `Inline` 把 `code` 和 `bold` 画成普通的代码和粗体，不带链接。
- **列表**：`WorkersColumn.tsx` 的 `WorkerList` 用 `useState(false)` 记「已归档」展开没有。`kb/docs/coordinator/ui/03-workers.md`「列表」写着「已归档的另成一组，默认折起」。

### 逻辑变动

- `lib/coordinator-mobile.ts`：加 `flagWorker`。把 `title`、`impact`、`state`（可能是空）各自过一遍 `inlineTokens`，收集名字去重；正好一个就返回它；一个都没有而 `workers` 只有一个就返回那一个；其余返回 `null`。`workers` 含已归档的。算作提到名字的片有三种：`kind: 'worker'`；`kind: 'code'` 而且文字正好等于某个 Worker 的名字（`` `docs/search-api.md` `` 不等于 `search-api`，不算）；`kind: 'bold'` 的，把它的文字再按同样的规则过一遍。`inlineTokens` 自己不改，Thread 的画法不变。
- `MobileWork.tsx`：Flag 卡片的按钮按 PRD 第 5 条的表来。直达用 `mobile.workerPanel(name)`；已归档的在按钮文字里带「（已归档）」；没有 Worker 时不渲染按钮。
- `WorkersColumn.tsx`：
  - `WorkerList` 的「已归档」默认状态：用户没点过时，取「是不是只有这一组」；点过以后听用户的。状态要能表示「没点过」（例如 `boolean | null`）；点的时候按当时画出来的展开或折起取反，不是对「没点过」取反。
  - 577 行的文字换成「Router 看不到这段对话，交回只发总结」。不动 `HAND_BACK_LINE`。
- `use-mobile-work.ts`：加 `closeToWork`，`layers.length` 大于 0 时 `navigate(-layers.length)`，等于 0 时直接返回。`CoordinatorWorkPage.tsx` 370 行给 Worker 现场的 `onClose` 换成它。别处用 `close` 的不动，Escape（`MobileWork.tsx` 293–295 行）也仍然调 `close`。
- `composer-files.tsx`：加 `iconPicker` 和 `row` 选项（见「接口变动」）。`strip` 的外层给一个类名（不再靠它是最后一个子元素来选），`row` 时不带 `mt-2`。`ThreadColumn.tsx` 1249 行、`WorkerComposer.tsx` 105 行在手机上改用 `files.iconPicker`，调用 `useComposerFiles` 时手机布局传 `row`，并把 `files.strip` 渲染在输入行之前（1289 行、132 行现在放在最后），让读屏和 Tab 的顺序和看到的一致。桌面分支的位置不动。
- `AttachmentStrip.tsx`：`row` 为真时的排法。格子里现有的状态文字和按钮（上传中、失败和重试、没有引用和插入、×）都保留，只换排法和尺寸。
- `mobile.css`：
  - 输入行：保留 `align-items: end`。单行的输入框和 38 像素的按钮一样高，底边对齐就是对齐；多行时按钮贴底。A3 里看着低一截的原因是左列放了一个 14 像素高的文字按钮，换成等高的图标按钮就没有了，不用改对齐方式。
  - 缩略图那一块：删掉 `.composer > div:last-child`，按类名让它占第一行整行；限高、`overflow-y: auto`，缩略图横向滚动。
  - 输入区整体：让输入行不被滚出去。建议把输入区排成纵向 flex，输入行 `flex: none`，它上面的部分 `min-height: 0` 自己滚；`.dock` 和 `.wk-dock` 现有的最高比例不变。`.dock` 里除了输入框还有别的内容，改之前看一遍它的子元素。
  - `.wd-talk`：360 宽下是单行就不动；折行了收 `gap` 和左右内边距。
  - Worker 现场：半屏时加 `border-top: 1px solid var(--line)` 和朝上的阴影（例如 `0 -8px 24px rgba(0, 0, 0, 0.10)`，深色主题下换一个看得见的值），不再用 `var(--shadow)`；`[data-full]` 时去掉边线和阴影。

### 实施步骤

- [x] `flagWorker`：先在 `apps/web/test/coordinator-mobile.test.ts` 写用例（只提到一个、提到两个、一个都没提且只有一个 Worker、一个都没提且有好几个、名字在路径里不算、名字整个在反引号里算、反引号里是带名字的路径不算、名字在加粗里算、`state` 是空、没有 Worker），看它失败，再实现。
- [x] Flag 卡片的按钮和 Workers 列表的默认展开；在 `pages/CoordinatorMobile.stories.tsx` 或 `CoordinatorMobileFlow.stories.tsx` 里补断言：点名的已归档 Worker 从按钮直接打开；只有已归档组时列表是展开的，点一下折起，再点一下展开。Flag 卡片的新故事要用没有停滞 Worker 的场景：`mobileWorld()` 里 `fts5-check` 是停滞的，`stalled` 取的是全局第一个停滞的 Worker，会先命中「看现场」。
- [x] `closeToWork`；补故事断言：列表 → 现场 → X 之后页面上没有 Workers 列表，再后退不回到列表；面包屑、后退和 Escape 的行为不变（现有的 `Layers` 故事在 `CoordinatorMobile.stories.tsx` 280 行附近，是这一类断言的样子）。
- [x] 输入行：`iconPicker`、`row`、`AttachmentStrip` 的一行式、`mobile.css`。补一个带附件的手机故事（或扩现有的附件故事）：加图前后输入框宽度相同，没有数量说明；加 6 张图、选 21 个文件之后输入行仍在可见区域里；输入四行字之后「＋」和发送的底边和输入框的底边齐。量尺寸的断言先量好再断言，不在 `waitFor` 的回调里写 DOM。
- [x] 直接谈的文字和 Worker 现场的边线、阴影。`CoordinatorMobileFlow.stories.tsx` 494 行（`HandBackFailure`）现在断言这一行包含「只发送总结」，改成新文字；补一条 360 宽下这一行是单行的断言（量高度）。
- [x] 在 Storybook 或 Chrome 里截图：390 和 360 宽各一组（带图的 Router 输入框、带图的 Worker 输入框、直接谈的提示、半屏和全屏的 Worker 现场、Flag 卡片），再看一眼 1280 宽的桌面输入框、Deck 的开工框和 Issue 新建表单没有变。截图放 `tmp/<日期>-<任务>/screenshots/`。
- [x] 文档：`kb/docs/web/data.md`「Coordinator 页面」补 X 的规则（X 回工作屏，返回一次退一层）和 Flag 卡片的落点；`kb/docs/coordinator/ui/03-workers.md`「列表」补「只有这一组时展开」；`kb/docs/glossary.md` 里有「添加附件」「查看 Worker」这类界面文字的条目就一起改；故事有增减改 `kb/docs/storybook.md`。
- [x] 收尾：根目录 `pnpm test --changed`、`pnpm typecheck`，`apps/web` 里 `STORIES=CoordinatorMobile pnpm test:stories`，按打印的核对项逐项核对；提交带 `Verified:` 尾注。

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 1、2、3、5 | 带附件的手机故事里的断言，加 390 和 360 宽的截图；视口高 400 的一次用 Chrome 模拟手动看 |
| 4 | 故事里各状态看一次（现有的附件故事有上传中和失败的数据就复用） |
| 6 | 1280 宽截图对比；`pnpm test:stories` 里桌面 Coordinator 和 Deck 的故事不变 |
| 7 | 故事断言（文字；360 宽下是单行），加截图 |
| 8 | 截图 |
| 9、10 | 故事断言 |
| 11 | `flagWorker` 的单元测试（含反引号和加粗），加故事里直达已归档 Worker 的一条 |
| 12 | 故事断言 |

可靠性清单（`kb/docs/reliability-checklist.md`）按 diff 对：这次不换容器、不按断点换元素类型的话 R9 不命中；改了手机才有的操作入口，R6 说的三处是 Issue 页面，不适用，写一句说明即可。

iOS 的键盘、安全区和相册选图在 Chromium 里验不了，报告里写明没验，留给发布后的 iPhone 基本项（总 plan「验收标准」第 1–3 条）。
