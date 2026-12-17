---
created: 2026-11-27
updated: 2026-11-27
tags:
  - coordinator
  - brainstorm
  - ui
---

# brainstorm-7：画布，首页和放大

状态：**进行中**（2026-11-27）。在参考设计（D156）上迭代：补 Coordinator 首页，改左栏的头部和收起，改 Workers 的放大。决定是 D158 起。用户看过第一版，整体接受，提了四处修改（D165 到 D168），并开始写界面文档（D169）。

## 用户提的

1. 基于现有的可交互设计，做一个画布式的 Artifact，展示不同状态下的页面。
2. **首页**：左栏顶部加 Home 按钮，点了左栏显示所有 Coordinator 的列表。
3. **工作页**：在首页点一个 Coordinator 进去，左栏顶部从 Home 高亮换成 Components 高亮，左栏是 component；左栏顶部的 `title` 移到中间栏。
4. **放大**：Workers 栏本身不变；中间栏从 Thread 换成某个 Worker 的 session，头部换成这个 Worker 的一条。右栏正在看一个 Worker 时点放大，右栏回到列表，这个 Worker 移到中间。

我先把需求整理成结构和改动点给用户确认，用户改了三处（D160、D161、D162），其余照建议。

## 决定

### D158 用 Artifact 的 Design 类型做画布

我建议自己做一个画布页（每个画框放一份完整的原型），因为 Design 类型的画框不能放 iframe、不能用脚本生成界面，交互会少很多。用户选 Design 类型：交互少在预期之内，需要的交互单独做成画框，比如把 hover、点击的效果抽出来看。

做法：工作页写成一个能点的画框（`Work.dc.html`），首页、进到一个 Worker、放大、收起这几页 import 它，只是起始状态不同，每个画框都能接着点。浮出卡片和菜单另成一张静态画框，三栏头部的各种样子另成一张。

### D159 首页：中间是「等你处理」，没有 Workers 栏

按建议。首页的左栏是 Coordinator 列表（最上面一行「新建」，`ended` 的折起），中间是所有 Coordinator 里等你的事：`open` 的 Question、`blocking` 的 Flag、停下的 Router，按 Coordinator 分组，每条写等了多久。首页不显示 Workers 栏。~~在首页点 Components 回到上一个 Coordinator。~~（D166 去掉了首页的 Components）

### D160 收起按钮在自己的栏里，收起后是窄条

用户：首页也要有收起按钮，和别的页一致。现在完全收起的做法不对，它让收起按钮从左栏跑到了中间栏。收起应该让整个左栏变成一个窄条，可以理解成「最小化」：窄条顶部只有一个按钮，再点就展开。窄条里放什么由我想。

- 我定的窄条（48 宽）：头部一个按钮；下面是 Home、Components 两个图标（D167 改成只有当前位置的一个图标）；在工作页时再下面是 Status、Flags、Tasks、Decisions 四个图标带个数，有 `blocking` 的 Flag 时旗子是琥珀色，点一个展开左栏并定位到那一节。Home 上的点表示别的 Coordinator 有事等你，有 Router 停下了是红色。
- 我照同一条原则改的 Workers 栏（用户没有表态）：收起也是窄条，头部只有展开按钮，下面每个在场的 Worker 一个状态图标，顺序和列表的分组一样，点一个展开进到它的 session。中间栏头部因此去掉了 Workers 栏的开关。

### D161 `title ⌄` 一直在中间栏头部

用户定的位置。D157 原来是「在左栏头部，左栏收起时移到中间」，作废。菜单里去掉「回到 Coordinator 首页」，Home 按钮代替它（按建议）。

### D162 放大：按钮只换图标，收回也在 Workers 栏头部

用户：收回按钮始终在 Workers 栏的头部。点放大时这个按钮只换自己的图标，再点一次就是收回。中间栏显示 Worker 的 session，头部用 Worker 自己的一条（Worker 的 session 原来没有专门的头部），但这条里不放收回按钮。

- Workers 栏放大时还是列表（宽度见 D165），正在看的那个选中，别的行名字变淡；点别的行，中间换成它。
- 中间栏头部：状态图标、名字、role、state 和多久、停滞、⋯。`title ⌄` 和 Router 的状态这时不显示。底部是对这个 Worker 说话的输入框和打断按钮，「等你回答」条不显示。
- 进入：右栏在列表时点放大，中间显示排在最前的 Worker（等你回答的优先）；右栏在一个 Worker 里时点放大，右栏回到列表，这个 Worker 移到中间。

### D163 收回后右栏停在中间最后看的那个 Worker

按建议，用户没有另外表态。收回后中间回到 Thread，右栏进到刚才中间那个 Worker 的 session。

### D164 放大时的跳转

按建议。左栏放大时一直在，所以点 `T3`、`F1`、`D2` 只在左栏定位，不退出放大；点任何地方的 Worker 名字都是换中间的 session。会退出放大的只有点 `Q2` 和「在 Thread 里看」，它们要看 Thread。

## 第二轮：用户看过第一版

用户：整体可以，基本满足预期，结构已经很清晰。改四处，改完开始写界面的文档。

### D165 Workers 栏展开时只有一个宽度

用户：这是最重要的一处。Workers 栏在列表和进到一个 Worker 时用了两个宽度（360、520），收起后点一个 Worker 展开，宽度也跟着变，界面很不稳。两种状态必须统一成一个宽度，不要乱动。

- 我定的数：440。放大时的列表也是 440。1440 宽的窗口里，中间栏还有约 720。
- 拖竖线改宽度照 PRD 保留（D141），但只有一个宽度，所有状态共用。PRD 5.4 原来的「列表和进到一个 Worker 时各有一个宽度，各自记住」作废。

### D166 左栏的头部是只有图标的面包屑

用户：回到首页时没有选中的 Coordinator，Components 没有依据，不该显示。左栏顶部改成面包屑，只用图标：首页只有 Home；进到一个 Coordinator 是 Home › Coordinator，Coordinator 图标替代原来 Components 的概念。左栏就是 Coordinator 的导航，在 Coordinator 里时内容是它的 component。

- 我画的：Coordinator 图标是上面一个方块、下面两个方块连着，意思是 Router 往下派 Worker。它是当前位置，不能点，鼠标移上去出 `title`。
- Home 上「别的 Coordinator 有事等你」的点留着（D160）。
- D159 的「在首页点 Components 回到上一个 Coordinator」去掉：从首页进 Coordinator 只有点列表里的一行。

### D167 收起的窄条只有当前位置的一个图标

用户：左栏收起时不该有两个图标，只放一个表示现在在哪：首页是 Home，工作页是 Coordinator。要从 Coordinator 回首页，先展开左栏再点 Home。

- 工作页的窄条上，四个 component 的图标照旧（D160），D168 的浮窗挂在它们上面。
- 代价（我补的）：收起时看不到 Home 上的点，别的 Coordinator 有事等你要展开才知道。

### D168 窄条上 hover 浮出

用户：两栏都收起时，鼠标移到窄条的一处，旁边浮出一块，显示大体的内容。左栏移到一个 component 上，在它右边浮出，渲染那个 component 的内容；Workers 栏移到一个 Worker 上，浮出它的大致信息，类似 Worker session 顶部的那些。

- 我定的：左栏的浮窗 340 宽，就是展开时那一节，折起的也展开，太长时在浮窗里滚，里面的引用能点。Workers 栏的浮窗在窄条左边（这一栏贴着窗口右边），320 宽：名字、role、state、Purpose、Task、在等你的 Question 或现在在做的、「打开 session」。
- 都是顶端和图标对齐；移开约 0.16 秒后收起，移进浮窗不收；点图标还是展开那一栏。
- 单独做了一张画框「收起时 hover 的浮窗」，两个浮窗固定开着，属性里能换。

### D169 界面文档放在 `ui/`

用户：专门放一个目录，写几个页面的 UI 描述，在里面引用画布上对应的画框。

- 我定的结构：`ui/README.md`（分工、画框和文档的对照、还没画的），`00-layout.md`（整页、宽度、头部、窄条和浮窗），`01-home.md`，`02-work.md`（左栏和 Thread），`03-workers.md`（列表、session、放大）。
- 分工：PRD 写必须有什么；`ui/` 写画成了什么样，界面细节两边不一致时以 `ui/` 和画布为准；机制在 `foundation/`。

## 画布

发布的画布：https://claude.ai/artifact/KYrUTwrL1VMgYBdVkN4QGz 。源文件在 `design/canvas/project/`（`canvas.json` 是画框的位置，`coord.css` 是共用样式，每个 `.dc.html` 一张画框）。改了就把改动的文件发布到同一个 url，`root` 是 `design/canvas`。

| 画框 | 是什么 |
|---|---|
| `Main` ① 首页 | Work 从首页开始 |
| `Work` ② 工作页 | 完整能点的工作页，其余几页都 import 它 |
| `WorkerOpen` ②b | 右栏进到 exec-b |
| `Max` ③ 放大 | exec-b 在中间 |
| `Rails` ④ | 左栏和 Workers 栏都收起 |
| `Hover` | 两栏都收起，浮窗固定开着（D168） |
| `Heads` | 三栏头部的各种样子，静态 |
| `Popovers` | title 菜单、Worker 的 ⋯、Thread 一行的卡片、动作卡片、Task 和 Flag 卡片、hover 的时间，静态 |

假数据从 `design/shared/data.js` 精简后写进 `Work.dc.html`，另加 6 个 Coordinator 和首页的「等你处理」。只有「Issue 全文搜索」有完整数据，点别的出提示。回答 Q2 有一点模拟：答题卡收成一行，exec-b 回到工作中。

没做的：浮出卡片在能点的画框里不弹，改成单独的画框；拖动竖线改宽度；`@` 候选；改名；End 的确认；手机。

**没有验证**：Design 类型的约定是不打开、不截图检查，除非用户要求。画框有没有渲染对、点击是否都生效，要用户在画布上看。

画成什么样的完整描述在 `ui/`（D169）。

## 对 PRD 的改动（已写回，2026-11-27）

- 开头的修订记录加一条 brainstorm-7。
- 5.1 术语：左栏、`title ⌄`、放大三条改了，加了窄条。
- 5.4 界面总览：参考设计指向画布和 `ui/`；图、三个区域、头部、宽度（一个宽度，收起成窄条）、放大、跳转、首页一段。
- 5.6 Workers 栏：⋯ 放大时在中间栏的头部。
