---
created: 2026-12-23
tags:
  - deck
  - coordinator
  - shortcuts
  - design
  - web
---

# 快捷键和 cmd bar

> 用户已通过这份方案和[可以操作的原型](mockups/cmd-bar.html)，2026-12-23 在分支 `cmd-bar` 实施（T2）。现在的行为见 `kb/docs/web/home-and-projects.md`「快捷键和 cmd bar」。
>
> 上线后的改动另写一份：[筛选条件进输入框，并且记住](filters.md)，已实施（T9）。原型是那份的样子。

## PRD

### 背景

在几个 Coordinator 之间切换、去处理等你的事、换到另一个 Project，现在都要先回首页或打开左栏，再用鼠标点。同时跑的 Coordinator 多了以后，这几步每天要重复很多次。

### 目标

手不离开键盘，在任何一页按一个键就能去下一个要去的地方。

### 功能与交互

#### 五个键

| 键 | 做什么 | 在哪里有效 |
|---|---|---|
| ⌘L | 打开 Coordinator 列表 | 新版的每一页 |
| ⌘K | 打开等你处理的列表 | 新版的每一页 |
| ⌘P | 打开 Project 列表 | 新版的每一页 |
| ⌘O | 新建 Coordinator | 新版的每一页 |
| ⌘F | 搜索消息 | 只在 Coordinator 的工作页。别的页面仍是浏览器的页内查找 |

- 正在输入框里打字时也有效。用输入法拼字的过程中不响应。
- Windows 和 Linux 上用 Ctrl。那里 Ctrl+P 是 Project 列表，Ctrl+N 归浏览器，所以上下移动只用 ↑↓。
- 旧版（Signal Box）、登录页、设置向导和手机上没有。

#### cmd bar 的样子

⌘L、⌘K、⌘P 打开的是同一个 cmd bar，内容不同。从上到下：

1. 输入框。打字就筛选，空格隔开的几个词要都出现。
2. 一行 tabs，各写着有几个。打了字以后，写的是筛出来几个。选中的 tab 字变粗，但每个 tab 的宽度和位置都不变，换 tab 和打字时整行不动。⌘P 没有这一行。
3. 列表。高度固定，结果多少都不变。
4. 一行按键说明。

↑↓ 选择，Mac 上 Ctrl+N、Ctrl+P 也能下移、上移。Enter 打开，Tab 换到下一个 tab（到头回到第一个），Shift+Tab 往回，Esc 或点外面关闭。鼠标也都能点。开着时按另一个键，直接换成那一个。

每次打开都从「全部」、空输入框开始（[后来](filters.md)改成记住上次的条件）。

#### ⌘L Coordinator 列表

- tabs 是「全部」和有 Coordinator 的各个 Project。
- 先列进行中的，最近有活动的在上；下面是「最近结束的」，只有最近 7 天的。和首页的列表是同一份。
- 每行写名字、Issue 编号、几个在工作、等你几件、多久前有活动。能按名字、Issue 编号和 Project 名筛选。
- 在某个 Coordinator 里打开时，它那一行标「当前」，默认选中的是第一个不是当前的。所以 ⌘L 加回车，就去最近活动的另一个。

#### ⌘K 等你处理

- tabs 是「全部」「Questions」「Flags」「Artifacts」。「Coordinator 停下了」不属于后三类，只在「全部」里。
- 选中后去到那件事：Question 打开答题卡片，Artifact 打开查看器，Flag 在左栏定位到它。和在首页点一样。
- 右边两个开关：
  - 「从新到旧」，⌘. 切换成「从旧到新」。
  - 「按 Coordinator 分组」。分组后每组的标题是 Coordinator 和它的 Project。组先按 Project 的名字排，同一个 Project 的挨在一起，同一个 Project 里才看新旧，和首页、左栏一样（2026-12-23 用户改定，原来是组之间也按新旧排，原型还是原来的样子）。
- 两个开关的选择记在这个浏览器里，下次打开还是这样。
- 首页和左栏的「等你处理」有自己的分组和先后（[那边的方案](../2026-12-23-waiting-list-group/index.md)），默认等得最久的在上。两边的默认值和记住的选择各管各的。

#### ⌘P Project 列表

- 第一行是「全部」，选中回到首页。下面是各个 Project，最近有活动的在上。
- 选中一个，打开它的 Deck。
- 每行写设备和目录，右边是等你几件、几个进行中的 Coordinator、几个 open 的 Issue。

#### ⌘O 新建 Coordinator

- 在首页和 Project 的 Deck 上，光标直接进到页面上的输入框。
- 在别的页面，打开现有的新建弹窗。从 Coordinator 里打开时，Project 默认是当前这个。再按一次关掉，写的内容留着。

#### ⌘F 搜索消息

打开现有的「搜索消息」，位置不变。用法只多一样：Mac 上 Ctrl+N、Ctrl+P 也能上下移动，和 cmd bar 一致。它的三个范围按钮选中时也会变宽，一起改成不变。

#### 浏览器原来的功能

这几个键在浏览器里各有用途。Vibench 接管以后：

- **⌘L 连按两次，光标到地址栏；⌘F 连按两次，用浏览器的页内查找。** 第二次按下时先关上我们的，再把键交还给浏览器。
- ⌘P（打印）和 ⌘O（打开文件）在 Vibench 里不再触发浏览器的功能，浏览器菜单里仍然能用。再按一次只是关掉。

#### 从哪里知道有这些键

- 首页的「等你处理」和「进行中的 Coordinator」标题后面写着 ⌘K、⌘L。
- 工作页的「搜索消息」和打开所有 Coordinator 的按钮，鼠标停上去的提示里写着键。
- 首页右上角的菜单加一项「快捷键」，列出全部五个。

#### 各种状态

- 还没读到：列表处写「正在读…」。已经读过的先显示，读到新的再换。
- 没读成：写明原因，带「再试一次」。
- 没有等你的事：「没有在等你的事」。换到某一类时：「没有等你处理的 Flags」。
- 当前 tab 里筛不到、「全部」里有：「「notes-site」里没有 搜索」，下面一个按钮「看「全部」里的 2 个」。
- 哪里都没有：「没有找到 …」。⌘L 加一句「这里只有进行中的和最近 7 天结束的 Coordinator」。

#### 原话里没说、方案定的

看原型时请留意这几条，不合适就改：

1. **⌘G 切换分组。** 原话是「可以设置」。Tab 已经用来换 tabs，不给它一个键，用键盘就够不到。
2. **⌘L、⌘F 连按两次交还给浏览器。**
3. **⌘L 里当前 Project 的 tab 紧跟在「全部」后面。** 按一次 Tab，就是只看当前 Project。
4. **⌘P 第一行是「全部」**，这样回首页也有了键。
5. **⌘K 的排序和分组会记住**，不是每次都回到默认。

### 不做的事

- 单键导航（H、C、P、W）和 Vim 式移动，以及「设置常用项」。它们原来记在 #116，那个 Issue 已经关掉，确定不做。
- 自己改键位。
- 在 cmd bar 里执行操作（结束 Coordinator、直接回答问题）。它只负责去到那里。
- 在 cmd bar 里找 Issue、Worker、Artifact 或设置页。
- 一次搜所有 Coordinator 的消息（之前已经定了不加）。
- 手机上的入口。

### 验收标准

1. 在首页、Project 的 Deck、Coordinator 工作页、设备页，⌘L、⌘K、⌘P 都打开对应的列表。
2. ⌘L 打开时是「全部」，按 Tab 依次换到各个 Project 再回到「全部」，Shift+Tab 反向。
3. 在 Coordinator 里按 ⌘L 再按回车，去到另一个 Coordinator。
4. ⌘K 的四个 tab 各列出对应的事，数目和首页一致；选中一个 Question、Flag、Artifact，分别到了该到的位置。
5. ⌘K 默认从新到旧，⌘. 切换；打开分组后刷新页面，两个选择都还在。
6. ⌘P 选中一个 Project，打开它的 Deck；选「全部」回到首页。
7. ⌘O 在首页让光标进到输入框，在 Coordinator 里打开新建弹窗，Project 是当前这个。
8. ⌘F 在 Coordinator 里打开搜索消息，在首页是浏览器的页内查找。
9. ⌘L、⌘F 各连按两次，得到浏览器的地址栏和页内查找。
10. 用中文输入法筛选，按回车选字时不会打开结果。
11. 用 Tab 把 tabs 走一圈，没有一个 tab 移动或变宽。
12. Mac 上在三个列表和搜索消息里，Ctrl+N 下移、Ctrl+P 上移，Ctrl+P 不会打开 Project 列表。
13. Esc 关掉以后，光标回到原来的输入框，写了一半的内容还在。

## Tech Design

### 方案

只改 Web。在新版的外壳上挂一个 cmd bar 和一处全局按键监听，数据用首页已有的三个查询，跳转用首页已有的链接规则。

关键取舍：

- **不引入 `cmdk`，自己写列表。** 需要的只是筛选、上下移动和 tabs；`cmdk` 自带的模糊排序会打乱「最近活动在上」，还要另外处理输入法。弹窗用已有的 Radix Dialog，键盘的写法照 `SearchMessages.tsx`。
- **按键的判断集中在一个纯函数里。** 页面各处只登记「这个键在我这里做什么」，不各自监听，免得以后互相抢。
- **Mac 上的快捷键只认 ⌘，不认 Ctrl。** Ctrl+K、Ctrl+F、Ctrl+P 是 macOS 文本框自带的编辑键。例外是列表开着时的 Ctrl+N、Ctrl+P，由列表自己接下，用来上下移动。
- **筛选在网页里做。** 三份列表本来就整份在手里，不加接口。
- **⌘F 直接开现有的搜索，不放进 cmd bar。** 它要贴着输入框、和 Thread 右边的刻度条联动，搬过来要重做跳转后的「回到结果」。

### 数据变动

没有表的变动。浏览器的 `localStorage` 加一个键 `vibench.cmd-bar.v1`：

```ts
{ sort: 'newest' | 'oldest'; grouped: boolean }
```

读不到或读不懂就用默认值；写不进去时只在这一页有效。

### 接口变动

HTTP 接口不变，`API_VERSION` 不加。Web 内部新增：

```ts
// lib/shortcuts.ts
export type ShortcutKey = 'l' | 'k' | 'p' | 'o' | 'f' | '.' | 'g';
/** 这次按键是哪个快捷键；拼字中、带 Alt 或 Shift、修饰键不对时是 null。 */
export function shortcutOf(event: KeyLike, mac: boolean): ShortcutKey | null;
/** 列表里往下（1）、往上（-1）走一行：↑↓，Mac 上还有 Ctrl+N、Ctrl+P。都不是时是 0。 */
export function stepOf(event: KeyLike, mac: boolean): 1 | -1 | 0;
/** 显示用：Mac 上「⌘K」，别处「Ctrl+K」。 */
export function shortcutName(key: ShortcutKey, mac: boolean): string;

// app/shortcuts.tsx
/** 登记一个键。返回 false 表示不接，留给浏览器。后登记的先问。 */
export function useShortcut(key: ShortcutKey, run: () => boolean, on?: boolean): void;

// features/deck/sections.ts
interface StartComposerHandle { addIssue(issue: DeckTag): void; focus(): void }
```

### 风险与待定

- **⌘L 在 Safari 里可能接不到。** Chrome 的源码里，网页不能接管的只有标签页、窗口和退出这几类命令，五个键都不在内。Safari 没有找到官方说明，[W3C 的一份讨论](https://lists.w3.org/Archives/Public/public-webapps-github/2016Jan/0255.html)把 ⌘L 列在 Safari 不交给网页的键里。都没有用真实按键试过。原型上方的按键按钮，收到真实按键后会打绿勾，用户在自己的浏览器里按一遍就知道。如果要支持 Safari 而它确实接不到，⌘L 需要另加一个键。
- **焦点在 HTML 预览里面时，按键不起作用。** 预览在隔离的 iframe 里，外面的页面收不到它的按键。点一下预览外面就恢复。这一次不处理。
- **弹窗上面再开 cmd bar。** 新建弹窗、Task 详情、Artifact 查看器开着时也能按。选中后要连下面的弹窗一起离开，没选就关闭时焦点回到下面的弹窗。实施时逐个试。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- 新版的页面都在 `app/AppLayout.tsx` 的 `CoordinatorLayout` 下面，路由在 `app/routes.tsx`。`/welcome` 也在其中。
- 三份数据：`app/queries.ts` 的 `useDeckCoordinators(null)`、`useDeckAttention(null)`、`useDeckProjects()`。登录期间缓存一直留着，挂上时重读（`lib/deck-queries.ts`）。Server 给的顺序：Coordinator 是进行中的在前、按最近活动；等你处理是等得最久的在前；Project 按最近活动。
- 一行怎么说已有纯函数：`lib/deck-work.ts` 的 `coordinatorLine`、`attentionItem`。首页的链接是 `features/deck/coordinator-link.ts` 的 `deckCoordinatorLink`，工作页的左栏列表用 `lib/coordinator-list.ts` 的 `listLink`。
- 新建弹窗 `features/coordinator/StartDialog.tsx`，现在只由 `pages/CoordinatorPage.tsx` 从左栏列表里打开。
- 搜索消息的开关是 `features/coordinator/ThreadColumn.tsx` 里的 `searchOpen`。
- `features/issue-list/IssueSearch.tsx` 在旧版监听 `/`，不受影响。

### 逻辑变动

- 新增 `lib/shortcuts.ts`：`shortcutOf`、`stepOf`、`shortcutName`。字母看 `event.key` 的小写，句号看 `event.code === 'Period'`（中文标点下 `key` 可能是「。」）。
- 新增 `app/shortcuts.tsx`：在 `CoordinatorLayout` 里挂一个捕获阶段的 `keydown` 监听和登记表。手机宽度、`/welcome` 不挂。按住不放的重复事件拦下、不重复触发。
- 新增 `lib/cmd-bar.ts`（纯函数）：三种列表的 tabs、数目、筛选、排序、分组、默认选中哪一行。筛选用 `lib/coordinator-search.ts` 的 `searchTerms`。
- 新增 `features/cmd-bar/`：`CmdBar.tsx`、`cmd-bar.css`、`KeyList.tsx`（「快捷键」弹窗）。行是链接，⌘ 点和中键照旧。样式取原型里 `.cmdbar` 的部分。
- tab 的宽度：名字下面叠一份看不见的粗体字占位（原型里 `.cb-tab .w`），数字按没筛选时的位数留宽。
- `SearchMessages.tsx`：上下移动改用 `stepOf`，按键说明跟着改；`thread-nav.css` 的 `.find-scopes` 用同样的办法占住粗体的宽度，手机上的也一起。
- 跳转：在工作页时用 `listLink`，别的页面用 `deckCoordinatorLink`，返回的去处才和点列表一样。
- `CoordinatorPage.tsx` 的新建弹窗移到外壳上，由 ⌘O 和左栏的「新建 Coordinator」共用。Deck 页登记自己的 ⌘O，调输入框的 `focus()`。
- `ThreadColumn.tsx` 登记 ⌘F：没开就打开并接下；已经开着就关掉、返回 false。
- 提示：`AttentionGroups.tsx`、`CoordinatorRows.tsx` 的标题（只在宽的列表里），`SearchMessages.tsx` 和 `WorkHead.tsx` 的悬停提示，`DeckHeader.tsx` 的菜单。
- 文档：`kb/docs/web/home-and-projects.md` 加「快捷键和 cmd bar」一节，`kb/docs/coordinator/ui/02-work.md` 的「搜索消息」「所有 Coordinator」各补一句，`kb/docs/glossary.md` 加 cmd bar。

### 实施步骤

- [x] `lib/shortcuts.ts` 和 `lib/cmd-bar.ts`，测试先行
- [x] 外壳上的监听和 cmd bar，接上 ⌘L、⌘K、⌘P
- [x] ⌘O：弹窗移到外壳，Deck 页聚焦输入框
- [x] ⌘F：接到现有的搜索消息，连按两次交还
- [x] 各处的提示和「快捷键」弹窗
- [x] 更新文档，在真实浏览器里按验收标准走一遍

实施时和上面写的不同的地方：

- `useShortcut` 之外多了 `useClosedByJump`（`features/cmd-bar/page-shell.ts`）。从 cmd bar 跳到同一个 Coordinator 的另一件事时页面不会重新打开，原来开着的 Task 详情、Artifact 查看器会盖在上面，要由弹窗自己登记怎么关。
- cmd bar 和新建弹窗的代码单独成一块，页面打开后才下载，不拖慢第一屏。
- ⌘F 打开的搜索，按 Esc 或再按 ⌘F 关掉时，光标回到按键之前的地方。原来用鼠标打开的不变。
- 搜索消息的三个范围名都是汉字，加粗不变宽，在 Chrome 里量改动前后都没有移位。防止变宽的样式照加，以后名字里有英文也不动。
- ⌘K 分组的规则直接用首页和左栏的 `waitGroups`（`lib/deck-waits.ts`），不另写一份。
- ⌘K 的排序图标和首页一样：长的横线在上是从旧到新，短的在上是从新到旧（2026-12-23 用户定，原型里正好相反）。
- Deck 上开着「添加 Project」弹窗时，⌘O 接下但什么也不做：输入框在弹窗下面。
- 读列表失败、手里又有上次读到的，列表上面写一行「没有读到最新的：原因」和「再试一次」。

### 测试与验证

- `test/shortcuts.test.ts`：Mac 和别的系统的修饰键、Ctrl+N 和 Ctrl+P 在两边各算什么、拼字中、带 Shift 或 Alt、中文句号。
- `test/cmd-bar.test.ts`：几个例子，加一个固定种子的 property test（任意数据和筛选词下，各 tab 的数目等于换过去看到的行数；从新到旧和从旧到新互为倒序；分组不丢行也不重复）。
- 故事：在 `DeckPage.stories.tsx` 加一个走 ⌘K 的，在 `CoordinatorList.stories.tsx` 加一个走 ⌘L 换 Coordinator 的。跑 `STORIES=DeckPage,CoordinatorList pnpm test:stories`。
- 自动测试发出的按键不经过浏览器自己的快捷键，所以验收 8、9 要在真实的 Chrome 里用键盘按。
