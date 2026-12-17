---
created: 2026-12-10
updated: 2026-12-16
tags:
  - coordinator
  - ui
  - deck
---

# 04 Deck · 信号楼主题

这是 Deck 的第二个主题，借用现在 Web 的配色（「信号楼」方案）。它和 `04-deck.md` 画的那一套（下面叫工作页主题）并存（D406）。两个主题的内容、写法和交互都一样，都以 `04-deck.md` 为准；这里只写样子哪里不同。来由见 `../brainstorm-15.md`（D406 起）。

**没有采用。** Deck 上线时用了工作页主题，不提供主题切换。这一份留作以后的参考（D406，见下面「两个主题怎么用」）。

## 画布

https://claude.ai/artifact/LwRwBJXPVogpVA2Gp8uxxs （Design 类型）。源文件在 [`../design/deck-signal/`](../design/deck-signal/)，怎么改、怎么发布、怎么在本地看，见那里的 [`README.md`](../design/deck-signal/README.md)。

两排，每排六框，都能点。第一框是 `Main.dc.html`，别的框都 import 它，只是起始状态不同。起始状态是 `Main` 的属性：`project`、`issue`、`tags`、`opts`、`menuOpen`、`noProjects`、`botSlot`。另有一个属性 `shape` 管形状：第一排是圆角（`round`，默认），第二排六框和第一排的状态一一对应，换成直角（`square`），见下面「直角的一组」。

| 画框 | 源文件 | 画的是 | 对应工作页主题的 |
|---|---|---|---|
| 全部 | [`Main.dc.html`](../design/deck-signal/project/Main.dc.html) | 没选 Project | Deck A · 全部 |
| 选了 shop-api，输入框带 #41 #38、「选项」展开 | [`Project.dc.html`](../design/deck-signal/project/Project.dc.html) | 选了一个 Project；输入框里带两个 Issue，下面提示 #41 正在哪里被做 | A · 选了 vibench，输入框带两个 Issue、「选项」展开 |
| 选了 shop-api，打开 #41 | [`Issue.dc.html`](../design/deck-signal/project/Issue.dc.html) | Issue 的抽屉开着 | A · 选了 vibench，打开 #236 |
| 点开右上角的菜单 | [`Menu.dc.html`](../design/deck-signal/project/Menu.dc.html) | 总菜单开着 | A · 点开右上角的菜单 |
| 空的 Project（blog） | [`Empty.dc.html`](../design/deck-signal/project/Empty.dc.html) | 选了一个什么都没有的 Project，它在「另外 4 个」里，自动展开 | A · 空的 Project（recipe-box） |
| 一个 Project 都没有 | [`None.dc.html`](../design/deck-signal/project/None.dc.html) | 刚装好 | A · 一个 Project 都没有 |

第二排的六个画框是 `Square.dc.html`、`SquareProject.dc.html`、`SquareIssue.dc.html`、`SquareMenu.dc.html`、`SquareEmpty.dc.html`、`SquareNone.dc.html`，顺序和上表一样，标题前面加了「直角 ·」。

两张画布的假数据不一样：这边是 shop-api、admin-web 等五个 Project，时刻和故事也不同。对照时比的是有什么、怎么写，不比数。点了要跳到别的页面的地方，中间栏的输入框下面出一行「（原型）」开头的提示。画框里选 tinyhost 开工，能看到「开不了」那种红字。

## 不一样的地方

### 颜色

- 用 Web 的「信号楼」方案（术语表的「方案」，`signal`）：左右两栏是带一点青绿的浅灰底，中间栏和抽屉、菜单是近白的纸色，线是同一色系的细线。
- 字只用三档：墨色（条目、组名）、深灰（统计的标签、表里的数）、中灰（栏标题、时间、Project 名、第二行）。最浅的中灰在底色上也过 4.5:1（D399 的规矩照样守）。
- 「开工」、发送按钮和「添加 Project」用深青色（`--action`），不用黑色。
- 值都在 [`signal.css`](../design/deck-signal/project/signal.css) 开头的 `.vb`（OKLCH），出处是 `apps/web/src/index.css`。

### 状态：圆灯和方块

工作页主题用的是 Coordinator 的状态图标（`waiting_user`、`error`、旗子等）。这个主题改用 Web 的灯：**圆的是状态，方的是分类**，颜色和 Web 的分类一致（术语表「出了问题」是红、「停下来了」是黄）。

- **圆灯**：蓝的在呼吸是在工作，琥珀是等你，红是出了问题（Router 停下了），白是空闲，灰是结束了。用在进行中的 Coordinator、最近结束的、Project 格子上等你的数（这个 Project 里有 Router 停下了时变红）、抽屉里「在做」的 Coordinator、菜单里 herdr 的数、账号那一行连着的主机（绿）。
- **方块**：用在「等你处理」每一行的左边。琥珀表示要你定，包括 Question 组、Flag 和 plan 等你审阅。红表示出了问题，包括 Router 停下了和验证没通过。
- 和工作页主题的差别：那边用三种图标分开 Question、Flag 和停下了，这里只分「要你定」和「出了问题」。是哪一种看第一行开头的标号（Q4–Q6、F2），悬停时写出种类。

### 形状和间距

这一节写的是第一排（圆角）。第二排只改了形状，写在下一节。

间距学的是 Orca（`orca.dev`，用户给的两张截图），D407：

- 每行 32 高，圆角 8，行与行之间不画线。悬停是一层浅底；选中是纸色的底加一圈细线（左栏的 Issue）。
- 各栏的栏头都是 52 高。中间栏的内容宽 696，输入框和列表同宽（D395）；块与块之间空 36。
- 输入框圆角 14，灰底。右下角是一个圆的发送按钮，上面只有箭头，悬停写「开工（回车）」，回车写在占位文字里。工作页主题是黑底的「开工 ↵」，字和键都在按钮上。
- 标签、「选 Project」、抽屉里在做的 Coordinator 都是胶囊（全圆角）。没选 Project 时「选 Project」是琥珀色的胶囊，选了变成白的「在 shop-api」。
- 「选项」展开同样是输入框下面一块白的托盘（D403）。Router 的模式是两段的按钮，实验功能是一个开关。
- Project 格子圆角 10。没选中的是浅一层的底，选中的是纸色加细线和很轻的阴影（同 D396）。等你的数前面是一盏灯，不是图标。
- 左栏左上角是 Web 的 VIBENCH 铭牌（深色底的字），工作页主题这里是 Home 图标。
- 总菜单的按钮是菜单图标加箭头，一圈细线；开着时是按下的底色，箭头朝上（D405）。菜单里的账号头像是深色的圆。
- 抽屉的头部是灰字「Issue」、`Esc` 和 ×。下面写评论的框也是圆角的灰框，右边一个圆的发送按钮；工作页主题只写「回车发出」。

### 直角的一组

2026-12-10，用户要的对比：第一排的圆角是 Coordinator 工作页的风格，和信号楼的配色放在一起有点不搭，所以照现在 Web 主界面的形状再画一排。**圆角还是直角，用户还没定。**

形状照 `apps/web/DESIGN.md` 的「Shapes」和「Elevation & Depth」：

- 圆角分三档：标签、VIBENCH 铭牌、开关 2px；按钮、行、下拉框 3px；Project 格子、输入框、菜单、虚线框、动态里的评论 4px。
- 圆的只有灯（Web 的「圆就是信号」）。标签和「选 Project」从胶囊改成 2px 的方角；发送按钮、菜单里的账号头像、动态里「你」的标记也改成方的。Project 格子上「有新东西」的小点没改：改成方的会像「要你定」的琥珀方块。
- 平的：菜单不要投影，只有一圈 1px 的线；抽屉不要投影，只有两边的线；选中的 Project 格子只有细线，没有阴影。

颜色、间距、行高、版式、内容和交互都和第一排一样，两排对着看只差形状。Web 的按钮下沿那道「按下去会沉」的边、选中时的「按进去」（深一层的底加墨色细线）这一排没有画，只换了形状。

实现上，`Main` 里写在行内的几处圆角改成了变量（`--r-plate`、`--r-face`、`--r-mark`、`--r-row`、`--r-card`、`--r-box`），根元素带上 `sq-edge` 时由 `signal.css` 末尾那一节换值、覆盖各部件的圆角和投影。

### 字体

Overpass 和 Overpass Mono，跟 Web 一样。字号：栏标题 15px、加粗、中灰；组名 12.5px、加粗、墨色；条目 14px、常规、墨色；元信息 12 到 12.5px、中灰。统计的大数是 24px。

## 这个主题没画的

- 深色。工作页主题的每一框都能切深色，这里只画了浅色。Web 的信号楼方案有深色的值，补的时候照它来。
- 「左栏 Issue 带编号」那一框：工作页主题里是没采用的对照，这里不补。
- 其余的同 `04-deck.md`「没画的」。

## 两个主题怎么用

已定：Deck 按第 1 条上线。下面是当时（D406）列的三条路，以后要加主题时再看：

1. 只实现工作页主题：Deck 和 Coordinator 的工作页像一个产品，和现在 Web 的别的页面不像。
2. 只实现信号楼主题：Deck 和现在 Web 的别的页面像一个产品，和工作页不像，除非工作页也换成这一套。
3. 做成能切换的主题。

选第 3 条时要注意（**我的推测**，还没有对着代码查）：

- **要换的不只是颜色**。两个主题状态的画法不一样，一边是图标，一边是灯和方块。所以组件拿到的得是「这一行是什么状态、什么分类」，画成什么交给主题。直接写死某个图标的组件，两边不能共用。
- **间距也要换**。两边的行高、圆角、间距、输入框的形状都不一样，这些得做成主题的变量，不能写死在组件里。
- **词要先分开**。Web 已经有「外观」（自动、浅色、深色）和「方案」（信号楼、色弱友好、高对比）。主题是第三样，做之前先在术语表里定下三个词各管什么。比如色弱友好要不要两个主题都有。
