---
created: 2026-11-18
tags:
  - web
  - worktree
---

# 第一期：worktree 标签改成 ↑↓ 提交差异，悬停看详情

总 plan：[index.md](index.md)。这是第一期，不依赖别的期；这一期改好的列表行和悬停卡片，第二期 [排队显示](queue-display.md) 直接沿用。

## PRD

### 背景

列表、看板卡片和 Workbench 侧栏上，worktree Issue 的标签写「领先 3」「有改动」「无新提交」：

- 「领先」读起来别扭；
- 目标分支往前走了多少（落后）在标签上看不到；
- 有没提交的改动时，标签上的提交数被「有改动」顶掉；
- 只有标签，没有地方说清楚这到底是什么情况。

用户在终端里习惯的是提示符那种写法：分支名后面 `↑3 ↓2`，有改动加个 `*`。

### 目标

worktree Issue 的标签用 `↑多 ↓少` 说清楚和目标分支的提交差异；悬停或点击能看到用完整句子写的详情。

设计稿：[mockups/queue-and-worktree-badges.html](mockups/queue-and-worktree-badges.html) 的「worktree 标签」一节。

### 功能与交互

下文的例子：项目 vibench，目标分支是 master，主设备是 Atlas。

#### 1. worktree 标签

开了 worktree 的 Issue 都有这个标签：前面是分支图标，后面是提交差异。

| 情况 | 标签 |
|---|---|
| 这个分支有 3 个提交，目标分支还没有 | `⎇ ↑3` |
| 目标分支有 12 个新提交，这个分支还没有 | `⎇ ↓12` |
| 两边都有对方没有的提交 | `⎇ ↑3 ↓2` |
| 有没提交的改动 | 末尾加 `*`，例如 `⎇ ↑3 *`、`⎇ *` |
| 和目标分支一样，或已并入目标分支，或还没查看过 git | `⎇` |
| 合并会冲突 | 琥珀色，例如 `⎇ ↑5 ↓8` |
| 目录丢失、回收失败 | 红色，只有图标 |
| 还没创建（没启动的草稿） | 虚线边框，只有图标 |
| 已回收 | 淡色，只有图标 |

- **目标分支**多数是 master，也可能是建 worktree 时项目目录所在的别的分支。
- **已并入目标分支后**，目标分支上那个合并提交不算「目标分支有、这个分支没有」，不写 `↓1`。
- **出现在**：
  - 项目的 Issue 列表，桌面表格和手机列表都有。手机列表原来不显示 worktree，这次加上。
  - 看板卡片。
  - Workbench 侧栏的卡片。
- **在列表行里的位置**：标题下面的小字里，跟在状态文字后面、「无描述」前面。

#### 2. worktree 详情卡

**打开和关闭：**

- 有鼠标的设备上，悬停在标签上稍等就打开；鼠标离开标签、也不在卡片上时关闭。
- 点击标签打开并停住，再点一次、点外面或按 Esc 关闭。
- 手机上点一下打开。
- 点标签不会进 Issue，也不会开始拖动看板卡片。

**内容：**

- **标题**「使用 worktree」，右边是 worktree 的状态：使用中、目录丢失、回收中、已回收、回收失败、还没创建。
- **分支**：任务分支名，和要合并到的分支。
- **提交差异**，每条一行，前面是和标签一样的符号：
  - `↑3` 这个分支有 3 个提交，master 还没有。
  - `↓2` master 有 2 个新提交，这个分支还没有。
  - `=` 和 master 一样，还没有新提交。
  - `✓` 已并入 master，没有要合并的提交。
- **没提交的改动**：`*` 有 4 个文件改了还没提交。
- **冲突**：会冲突时多一条琥珀色的「现在合并到 master 会冲突」。
- **异常状态**：
  - 目录丢失、回收失败时，一条红色的说明，并写该去哪里处理（Issue 页的 worktree 那块）；
  - 已回收时，说明目录已删除，以及任务分支删了没有；
  - 还没创建时，说明启动时会创建。
- **底部**：「Atlas 上次查看是 4 分钟前」；还没查看过时写「还没查看过」；主设备离线时注明。

卡片只用来看。刷新、合并、快进、Rebase 还在 Issue 页的 worktree 那块。

#### 3. Issue 栏的 worktree 那块

提交那一行现在写「领先 3 · 落后 2」「还没有新提交 · 落后 12」「已并入 master」。改成和详情卡一样的说法和符号，两处不再一处说「领先」、一处说「多」。这块的其余内容不变。

#### 4. 行和卡片的点击

- 列表行和看板卡片上，点 worktree 标签打开详情卡；点这一行或这张卡片的其他地方，照常进 Issue。
- 看板卡片照常能拖：桌面按住卡片或拖动手柄，手机长按。

#### 5. 边界情况

主设备离线时，标签和详情卡照样显示上一次查看的结果，详情卡里注明离线和查看时间。

### 不做的事

- 详情卡里不放刷新、合并、快进、Rebase。
- Workbench「待你处理」里「等你合并」那一行（「把 vibench/12 合并到 main · 领先 3 个提交 · 2 处未提交的改动」）这期不改，见「风险与待定」。（2026-11-19 用户定了，合并前改成符号，见执行记录末尾。）
- 排队和占用标签是第二期的事。

### 验收标准

1. worktree Issue 在列表（桌面和手机）、看板卡片、Workbench 侧栏上的标签按第 1 节的表显示；这些地方不再出现「领先」「有改动」「无新提交」。
2. 悬停标签打开详情卡，移开关闭；点击标签打开并停住；手机上点一下打开。
3. 点标签不进 Issue，也不拖动卡片；点行或卡片的其他地方照常进 Issue；看板卡片照常能拖。
4. 详情卡按第 2 节写清 worktree 状态、分支、提交差异、没提交的改动、冲突和上次查看时间。
5. Issue 栏 worktree 那块的提交行，和详情卡的说法一致。

## Tech Design

### 现状

**worktree 标签。**

- `apps/web/src/lib/worktree.ts` 的 `worktreeMark` 按顺序取一个词：有改动、会冲突、领先 N、已合并、无新提交……
- `features/worktree/WorktreeBadge.tsx` 把它画成带分支图标的 span。

**Issue 栏的提交行。** `features/worktree/WorktreeCard.tsx` 的 `InUse` 里，「提交」一项是 `commitsText`。`merged`、`untouched`、`behindOf` 已经处理了「已并入时不算 `--no-ff` 的合并提交」（R 第 5 条）。

**行的结构。** `<a>` 里不能放 `<button>`，所以现在行里放不了能点的标签。

| 位置 | 文件 | 现在的样子 |
|---|---|---|
| 桌面列表 | `features/issue-list/IssueTable.tsx` 的 `IssueTableRow` | 整行是一个 `<Link>`；小字里是 `indicationOf(issue).text`、`WorktreeBadge`、`NoDescriptionPlate` |
| 手机列表 | `pages/ProjectPage.tsx` 的 `IssueRow` | 整行是 `<Link>`，里面是 `components/issue-summary.tsx` 的 `IssueSummary`；没有 worktree 标签 |
| 看板 | `pages/BoardPage.tsx` 的 `BoardCard` | 整张卡片是 `<Link>`，`<li>` 上挂着 dnd-kit 的指针监听；`IssueSummary` 的 `mark` 放 `WorktreeBadge`；`DragOverlay` 也画一份 `IssueSummary` |
| Workbench 侧栏 | `features/workbench/IssueCard.tsx` | 已经是覆盖式链接：标题链接加 `after:absolute after:inset-0`；`WorktreeBadge` 在 `CardBody` 里 |

**能直接用的现成部件。** `components/enum-info.tsx` 里已有「悬停 200ms 打开、移开关闭」的 Popover 写法；`ui/popover.tsx` 是 Radix Popover，没有阴影。

### 方案

- **行里放按钮**：列表行（桌面、手机）和看板卡片，都改成和 Workbench 侧栏一样的覆盖式链接。
  - 标题是 `<Link>`，用 `after:absolute after:inset-0` 盖住整行；
  - 标签按钮 `relative z-10` 浮在上面，点它不进 Issue。
  - 第二期的排队标签也放在这上面。
  - 不选「行外再套一层可点的 `<div>` 加 `onClick` 跳转」：那样丢了链接的中键、⌘ 点击和右键菜单。
- **悬停打开**：从 `EnumInfo` 抽出一个 `useHoverOpen`，只认鼠标；点击走 Popover 自己的开关。不另引 Radix HoverCard：它不响应点击和触摸，手机上用不了。
- **说法和推导都写成 `lib/worktree.ts` 里的纯函数**，配单元测试；组件只负责画。

### 数据变动

无。不改接口，不升 `API_VERSION`。

### 逻辑变动

#### `lib/worktree.ts`

```ts
export type WorktreeTone = 'plain' | 'caution' | 'fault' | 'none' | 'off';

export interface WorktreeTag {
  tone: WorktreeTone;
  ahead: number; // 0 不画
  behind: number; // 0 不画；已合并时是 0（behindOf）
  dirty: boolean;
  /** aria-label：worktree：这个分支有 3 个提交，master 有 2 个新提交，有没提交的改动 */
  label: string;
}

export function worktreeTag(issue: Pick<Issue, 'workspace' | 'worktree'>): WorktreeTag | undefined;
```

`worktreeTag` 的规则：

| 情况 | 结果 |
|---|---|
| 主分支 Issue | undefined |
| 还没建 worktree | `none`，只有图标 |
| `missing`、`recycle_failed` | `fault`，只有图标 |
| `recycled` | `off`，只有图标 |
| `recycling`、不认识的 state | `plain`，只有图标 |
| `active` | 见下 |

`active` 时：

- `ahead` 取 `observation.ahead`。没查看过、任务分支或目标分支不在时是 0。
- `behind` 取 `behindOf`：已合并时是 0。
- `dirty` 是 `observation.dirty > 0`。
- `wouldConflict && !integrated` 时 tone 是 `caution`。

`worktreeMark` 和 `MarkTone` 删掉。

```ts
export interface WorktreeLine {
  glyph: string;
  text: string;
  tone?: 'caution' | 'fault' | 'faded';
}

/** The commit difference in sentences (↑ ↓ = ✓), or why it is not known. The detail card and the issue column's 提交 line share it. */
export function commitLines(worktree: IssueWorktree): WorktreeLine[];

/** The detail card: its state, commitLines, then * uncommitted, the conflict, and what a missing, failed or recycled worktree means. */
export function worktreeDetail(
  issue: Pick<Issue, 'workspace' | 'worktree'>,
): { state: string; lines: WorktreeLine[]; checkedAt: string | null } | undefined;
```

`commitLines`，目标分支名都用 `worktree.target`：

| 情况 | 行 |
|---|---|
| 这个分支有自己的提交 | `↑3` 这个分支有 3 个提交，master 还没有 |
| 目标分支有新提交 | `↓2` master 有 2 个新提交，这个分支还没有 |
| 两边没有差异，也没合并过 | `=` 和 master 一样，还没有新提交 |
| 已合并 | `✓` 已并入 master，没有要合并的提交 |
| 没查看过 | 还没查看过 |
| 任务分支不在 | 任务分支不在了 |
| 目标分支不在 | 目标分支 master 不在了 |

- 最后三种沿用 `commitsText` 的说法。
- `worktreeDetail` 的其余文字照设计稿写。
- `commitsText` 删掉，由 `commitLines` 取代。

#### 悬停打开

- 把 `components/enum-info.tsx` 里的计时抽成 `useHoverOpen({ openDelay: 250, closeDelay: 200 })`，放在组件旁或 `lib/hooks/`，只在 `pointerType === 'mouse'` 时生效。
- 点击走 Popover 自己的开关：点了就停住，再点、点外面或按 Esc 关闭。
- `EnumInfo` 也改用它。

#### `WorktreeBadge({ issue, className, inert? })`

- **一个按钮**：分支图标，加 `↑3`、`↓2`、`*`（等宽数字）。
- **颜色**，按 `worktreeTag` 的 tone：

  | tone | 样子 |
  |---|---|
  | `plain` | 细边框 |
  | `caution` | 琥珀底 |
  | `fault` | 红底 |
  | `none` | 虚线 |
  | `off` | 淡色 |

- **详情卡**：包在 `Popover` 里，用 `useHoverOpen`。内容是新组件 `WorktreeDetail`：
  - 标题「使用 worktree」和状态牌；
  - 任务分支、目标分支；
  - `worktreeDetail` 的各行，画法是小组件 `WorktreeLines`；
  - 底部「〈设备名〉上次查看是 4 分钟前」，设备名用 `useDeviceName(worktree.deviceId)`，离线时注明。
- `aria-label` 用 `worktreeTag().label`。
- 按钮自己带 `relative z-10`，并在 `onPointerDown` 里 `stopPropagation`：
  - 浮在覆盖链接上面；
  - 不触发看板 `<li>` 上 dnd-kit 的指针监听。
- `inert` 时只画样子，不是按钮。`DragOverlay` 里用它。

#### Issue 栏的 worktree 那块

`WorktreeCard.tsx` 的 `InUse` 里，「提交」一项改画 `<WorktreeLines lines={commitLines(worktree)} />`。

#### 覆盖式链接

- **`IssueTableRow`**：
  - `<li>` 改成 `relative`，接过悬停和按下的样式（`hover:bg-secondary has-[a:active]:bg-accent`）。
  - 网格放进 `<div>`；标题包进带覆盖层的 `<Link>`，焦点环画在覆盖层上，写法照 `IssueCard`。
  - 小字的顺序不变：状态文字、`WorktreeBadge`、`NoDescriptionPlate`。
- **`IssueSummary`** 加 `href?: string`：给了就把标题画成覆盖式 `<Link>`，由父元素负责 `relative`。
- **手机 `IssueRow`**：`<li>` 改成 `relative`，传 `href` 和 `mark={<WorktreeBadge issue={issue} />}`，右边的箭头留着。
- **`BoardCard`**：
  - 外层的 `<Link>` 换成 `IssueSummary` 的 `href`。
  - 原来拖动中在 `onClick` 里 `preventDefault` 的逻辑，跟着挪到标题链接上。
  - 拖动手柄不变。
- **`DragOverlay`** 里的 `WorktreeBadge` 传 `inert`。
- **`IssueCard`**：标签已经在覆盖链接下面，`WorktreeBadge` 自带 `relative z-10`，这里不用改。

### 实施步骤

- [x] **1. 纯函数**（先写测试）
  - `apps/web/test/worktree.test.ts`：
    - `worktreeTag` 覆盖 PRD 第 1 节表格的每一行，包括已合并时不写 `↓1`；
    - `commitLines` 覆盖上表的每一行；
    - `worktreeDetail`：各状态的说明、改动、冲突。
  - 实现；删掉 `worktreeMark`、`commitsText` 和它们的测试（「卡片上的标记 worktreeMark」一组、「提交：…」几条）。
- [x] **2. 悬停打开**：抽出 `useHoverOpen`，`EnumInfo` 改用它。
- [x] **3. worktree 组件**：`WorktreeBadge` 重写，新写 `WorktreeDetail`、`WorktreeLines`；`WorktreeCard` 的提交行改用 `WorktreeLines`。
- [x] **4. 覆盖式链接**：`IssueTableRow`、`IssueSummary`、`ProjectPage` 的 `IssueRow`、`BoardCard` 和 `DragOverlay`。
- [x] **5. 故事**：见「测试与验证」。
- [x] **6. 文档**
  - `kb/docs/web/devices-and-worktrees.md`：worktree 标签、详情卡，约 77 行提交行的新说法。
  - `apps/web/DESIGN.md` 的 Components 表：`WorktreeBadge` 的新样子（按钮加详情卡），以及「行里的标签浮在覆盖链接上」的写法。
  - `kb/docs/glossary.md`：加「worktree 标签」「worktree 详情卡」。
  - `kb/docs/acceptance-steps.md` 约 451、457 行：「领先 1」「领先 1 · 落后 N」换成新说法。
- [x] **7. 收尾**
  - 在根目录运行 `pnpm test --changed`、`pnpm typecheck`、`pnpm test:stories`。
  - 截图放在 `tmp/<日期>-worktree-badge/screenshots/`。
  - 提交，用 `git commit -- <路径>`。

### 测试与验证

**单元测试。** `apps/web/test/worktree.test.ts`，对应验收第 1、4、5 条的说法。改的过程中在 `apps/web` 运行 `pnpm test test/worktree.test.ts`。

**故事**（核心页面，几个就够）：

- **`ProjectPage.stories.tsx`**，在已有的列表和看板故事里，或新加一个「列表：worktree 标签」：
  - 一个 `↑3 ↓2 *` 的 worktree Issue，标签文字对；
  - 悬停出现详情卡，卡里有「使用 worktree」和两行差异；
  - 点标签地址不变；点标题进 Issue（验收第 1–4 条）。
- **手机宽度**：列表行上有 worktree 标签，点一下打开详情卡。
- **`IssuePage.stories.tsx`** 约 511–517 行：「手机：worktree 领先 3、落后 main 14 个提交」改名，断言改成新说法（`↑3`、`↓14` 两行）（验收第 5 条）。
- **看板**：已有的「看板：拖去子设备启动」故事和 `apps/web/test/board-dirty.test.tsx` 照常通过，证明拖动没被改坏（验收第 3 条）。

**截图看一眼。**

- 桌面列表、看板、手机列表、Workbench 侧栏各一张，详情卡打开时一张，深浅两种主题各看一次。
- 和设计稿对照。

**不需要真实走查**：只改 Web 的显示，没动会话逻辑、Dispatcher、协议和接口。

### 风险与待定

- **整行链接改成覆盖式。**
  - 覆盖层就是链接本身，点、中键点、⌘ 点和右键菜单的行为都不变。
  - 屏幕阅读器读到的链接名从整行变成「编号 + 标题」，和 Workbench 侧栏一致。
  - 现有故事按标题找链接，仍然找得到。
  - 看板卡片上，覆盖链接和 dnd-kit 的指针监听叠在一起，要实测桌面拖动、手机长按拖动、拖完不误进 Issue 三件事。
- **触屏上的悬停。** `useHoverOpen` 只认 `pointerType === 'mouse'`；平板接鼠标或触控板时按鼠标处理。
- **已定（2026-11-19）：「等你合并」那一行写「3 个提交」。**
  - 位置：`lib/attention.ts` 的 `merge_ready`（`mergeWork`）。
  - 先按用户选的改成符号 `↑3 *2`，看了截图后用户觉得符号看不懂，改回文字，见执行记录末尾。

## 执行记录（2026-11-18）

按上面的步骤做完，和 Tech Design 不同或多出来的地方：

- **按钮拦的是 `mousedown`、`touchstart`，不是 `pointerdown`**：看板用的是 dnd-kit 的 `MouseSensor`、`TouchSensor`，它们听这两个事件。不拦 `pointerdown`，Radix 判断「点外面」靠它。
- **点击打开并停住由 `useHoverOpen` 自己管**：触发按钮的 `onClick` 里 `preventDefault`，跳过 Popover 自带的开关，所以悬停已经打开时再点是停住、不是关上。悬停打开的卡片关上时不把焦点还给标签（鼠标只是路过，焦点可能在搜索框里）；点开的照常还。
- **详情卡底部的说法也是纯函数**：`lib/worktree.ts` 的 `checkedText`（设备名、离线、还没查看过），有单元测试。
- **提交行里任务分支、目标分支不在了**写 `!`，琥珀色；没查看过写淡色的「还没有查看过」，没有符号的行占满整行。
- **多了一个真实输入的浏览器测试** `apps/web/test/board-card-link.test.tsx`（Chromium，经 CDP）：卡片空白处是那个 Issue 的 `<a>`；按住标签拖不动卡片、不进 Issue（去掉按钮的 `mousedown` 拦截它就失败）；鼠标拖、手机长按拖照常移动，拖完不进 Issue；点卡片进 Issue。约 3.5 秒。
  - 拖完 50ms 内 dnd-kit 在 document 上拦掉所有 click，React 收不到，浏览器自己跟着 `href` 走。人不会这么快点，测试里拖完先等 100ms。
- **多了两个故事**：看板卡片上点开详情卡（`BoardWorktreeTags`）、Workbench 侧栏卡片上点开详情卡不换 Issue（`SidebarWorktreeTag`）。
- 截图在 `tmp/2026-11-18-worktree-badge/screenshots/`：桌面列表、手机列表、看板、Workbench 侧栏（各深浅两种）和 Issue 栏的提交行。
- 「等你合并」那一行的「领先 N 个提交」照计划没改，等用户定。
- **2026-11-19 合并时补做**：「等你合并」那一行（首页「待你处理」、Workbench 侧栏卡片、Issue 栏卡片共用 `mergeWork`）先改成符号「把 vibench/12 合并到 main · ↑3 *2」并合并（`5334e9c8`）。用户看了截图觉得符号看不懂：这是一行要读的说明，不是扫一眼的标签。改回文字「把 vibench/12 合并到 main · 3 个提交 · 2 处未提交的改动」：前半句已经说了合到哪里，后面只说数量，不再写「领先」。为 0 的不写，两个都是 0 就只剩前半句。主题设置示例里这一条的说明改成「目标分支、任务分支和要合并的提交」。

