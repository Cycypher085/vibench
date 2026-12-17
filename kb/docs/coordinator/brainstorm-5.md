---
created: 2026-11-26
updated: 2026-11-26
tags:
  - coordinator
  - brainstorm
  - ui
---

# brainstorm-5：Coordinator 的界面设计

状态：**已结束**（2026-11-26）。结论在末尾「这一轮的结论」。议题和用户给的风格见 `brief-5.md`。依据是 `prd.md`；决定从 D135 起。

撤销的第一次（`701e98db`）也用过 D135 到 D138，已经作废，这里重新从 D135 记。

## 做法

1. 先只做 Coordinator 的工作页（一个 Coordinator 的页面），出三个版本，比风格。
2. 用户确认风格后总结，再做 Coordinator 首页、手机等。

## 开始前确认的

### D135 继承色板、字体和信号的含义，部件全部重画

色板沿用 `apps/web/src/index.css` 的 token：珐琅底、纸、墨、线，十二色信号的昼夜两套值。字体沿用 Overpass 和 Overpass Mono。信号的含义照 `apps/web/DESIGN.md`：工作蓝、等你回答琥珀、完成绿、出错红，红只表示出错，圆形只用于状态灯；`stalled` 和 `blocking` 用「停下来了」的黄。

现有的部件（Plate、按钮、答题卡、会话时间线、IssueSection）不照搬，三版各自重画。理由是用户说的：它们是为 Issue 页做的，不一定适合 Coordinator 的密度。

### D136 三版用同一个布局，拉开面板的画法

布局都是 PRD 5.4 的三栏（Router 栏、Worker 栏、信息栏）加顶栏。三版的「必须有」和「必须能操作」完全一样，只在面板怎么画上不同：

- **A 线框 TUI**：像 tmux、lazygit。一张纸面上用 1px 线划出格子，面板共用边线、没有间隙，标题嵌在边线上；状态写成 mono 的文字记号。面板折成标题那一条线，栏折成竖条。
- **B 信号楼分格**：珐琅底上一块块纸面板，面板之间 10px 缝，缝就是拖动条。面板头是标签牌，计数是小黑刻印，顶栏是一排读数灯。Thread 像登记簿，有轨道线和时间列。
- **C 高密度工作站**：像 Bloomberg、IDE。Worker、Tasks、Decisions、Flags 都是能排序的表格；信息栏是上下两个停靠区，面板是能拖来拖去的 tab；底部一条 statusline；快捷键和 ⌘K 跳转面板。

### D137 浅色为主，带深色开关

现有 token 本来就有昼夜两套，三版顶栏都有开关。

### D138 形式和数据

按默认，用户没另外问：

- 可交互的 HTML 页，一版一个 artifact。折叠、拖宽、拖动换位置、开关 Worker 栏、点短 ID 跳转、回答 Question、对 Router 说话、打断、换 session、end 和 reopen 都真的能用，数据是假的。布局存在浏览器里，能重置。不用 Design 画布：它的格式做不了真的拖动和折叠逻辑。
- 数据用 PRD 故事的时刻三（离开一小时回来），放大到 8 个活跃的 Worker、13 个 Task、19 块 Thread。功能换成具体的：给 Vibench 加 Issue 的全文搜索。`Q2` 在等用户，`F1` 正挡着，`exec-b` 是 `stalled`，`verify-perf` 出错，`exec-e` 在等额度，Router 换过 session，有「上次看到这里」的分界。
- 只做桌面，按 1440 宽设计；Thread 正文 14px，界面 12 到 13px，mono 11 到 12px。

三版共用一份数据（`shared/data.js`）、一套模拟（`shared/model.js`）和色板（`shared/tokens.css`），三版的规格在 `spec.md`。源文件在 `tmp/2026-11-26-coordinator-ui-r2/`（不进仓库）。

## 第一轮：A、B、C（2026-11-26，等用户选）

| 版本 | 链接 |
|---|---|
| A 线框 TUI | https://claude.ai/artifact/R4kPALqLeCYoPKbYTmZ8cZ |
| B 信号楼分格 | https://claude.ai/artifact/VqLnGkFTGAm9HgjZzb2kJW |
| C 高密度工作站 | https://claude.ai/artifact/JUhG2kF7dbZ3jeUPFw6MSJ |

三版由三个 agent 并行做，各自在浏览器里截了浅色、深色两张图，控制台没有报错。

**A 线框 TUI**

- 一张纸上用 1px 线划格子，面板共用边线，标题嵌在上边线里，靠顶的一排像 tmux 的接头。
- 答题卡、Worker 的回复、`blocking` 的 Flag、出错框都是「标题在边线上的盒子」，只靠边框的颜色区分：琥珀是等你回答，黄是 `blocking`，红是出错，墨色是回复。
- 格子线本身就是拖动条，hover 时变成 2px 琥珀。面板折成一条标题线，线上留摘要；栏折成 30px 的竖条，留着各种计数和打开的 tab。
- 关掉所有 tab 后信息栏分成两列。底部一条 statusline。

**B 信号楼分格**

- 珐琅底上一块块纸面板，板之间 10px 缝，缝就是拖动条，hover 时出现琥珀把手。面板头是标签牌，计数是小黑刻印。
- 顶栏右边一排读数（等你、工作中、出错、停滞、blocking），点了跳到对应的地方。
- Thread 是登记簿：左边一条轨道挂着各种节点（用户黑方块、Router 墨环、Worker 空心圆、系统事件是对应颜色的灯），右边一列时间。
- 栏折成 40px 的竖条，竖排读数灯；面板折成标签牌一行，Flags 折起时 `blocking` 那条仍然露着。窄和宽各记一套折叠状态。

**C 高密度工作站**

- 三栏加一条贯通的 statusline，各段能点。Worker、Tasks 等都是表格，按宽度换列：窄时每行两行字，宽时一行，多出 Agent、ctx、依赖等列。
- 信息栏是上下两个停靠区，五个面板都是 tab，能在两区之间拖；下区顶上常驻 `blocking` 的 Flag 和 Status。
- 「等你回答」区放完整的答题卡，Thread 里 `open` 的 Question 只画摘要，免得同一张卡出现两遍。
- 快捷键：⌘K 跳转面板、`/` 聚焦输入框、`1` 到 `9` 切 tab、`[` `]` 折栏、`?` 看说明；分隔条有焦点时方向键能调大小。

三版都简化了的：拖宽、拖高度、拖动换位置写了，但只在 C 里用模拟的拖放事件测过，没有用真的鼠标拖过；手机只做到一次一栏加三段切换。共用的模型 end 时不改 Worker 的 state，B 只在显示上把 `working` 画成停下，A、C 没处理。

**要用户判断的**

1. 风格选 A、B、C 哪一个，或者以一个为主、取另外两个的某几样（比如 C 的表格和快捷键、B 的顶栏读数、A 的边线标题）。
2. 「等你回答」的卡片在 Router 栏和 Worker 的 session 里各画一张（A、B），还是 Thread 里只留摘要（C）。
3. Thread 的画法：A 的 mono 块头、B 的登记簿轨道、C 的两列网格，哪种读起来最清楚。

### D139 选 B，在 B 上迭代

用户：B 是目前最满意的。A、C 不再往下做。

## 第二轮：在 B 上改三处（2026-11-26）

### D140 「等你回答」只是一条通知条，在 Thread 里回答

用户原话：只用它收成一行的样子，「等你回答」永远不展开，相当于一条通知栏。看到某个问题，点它，Thread 跳到并滚到这个问题，聚焦在它上面。

- 每个 `open` 的 Question 一行，不放选项，不能在这里答；没有 `open` 的就整条消失。
- 点一行，Thread 滚到提问的那张答题卡，聚焦并保持选中的样子。答题在 Thread 里的卡上答；Worker session 里的同一张卡保留。
- 别处指向这个 Question 的引用也都跳到 Thread 里的卡。

改了 PRD 5.5「`open` 的 Question 固定在「等你回答」区……在那里就能直接回答」，总结时写回 PRD。

### D141 Router 栏是弹性的那一栏

用户：动态宽度的应该是 Router，不是 Worker session；收起 Worker 栏时 Router 变宽，右侧栏保持不变。

- Worker 栏和信息栏的宽度由用户拖定，Router 栏吃掉剩下的。改窗口宽度、收起 Worker 栏、关掉所有 tab，都只改 Router 栏。
- Router 栏变得很宽时，Thread 正文的行宽有上限。

改了 PRD 5.4「没有打开任何 Worker 时，Worker 栏不占位，信息栏变宽」：现在变宽的是 Router 栏。关掉所有 tab 也照这条走，这是从用户的规则推出来的，用户没有单独说。

### D142 信息栏按自己的宽度在一列和两列之间切换

用户原想加一个按钮，后来想到：剩下的宽度够的话，不如按信息栏的宽度自动变两列、全部展开，两列里的面板能拖到不同位置（第一轮的 B 已经能拖）。阈值先定 600px。

### D143 去掉顶栏

用户：顶栏太占地方。挑几样重要的放进 Router 栏顶部的一条小条：名字、状态、换 Router session、end。Autopilot 的开关放到输入框底下，留个位置就好。另加一个 ⋯ 菜单放不常用的操作。

- 小条：Coordinator 的 `title`（用户说的「router 的名字」按 `title` 理解：一个 Coordinator 只有一个 Router）、`open`/`ended`、Router 的状态、换 session、end（`ended` 时是 reopen）、⋯。
- ⋯ 菜单：改名、主题、重置布局、项目和设备、回到 Coordinator 首页（以后）、设计稿的版本。
- 顶栏那排读数不搬，Workers 面板的标签牌上已经有。

改了 PRD 5.4「四个区域」里的顶栏，总结时写回 PRD。

### D144 Thread 改成对话的样子，不重要的默认藏起

用户的总原则：不太重要的信息默认尽量藏起来，降低读的负担，让人专注在重要的信息上；藏起来的不是看不到，hover、点击时才出来，界面因此有层次。

- 去掉 Thread 左边的轨道线。默认不显示时间，hover 一条消息时才出现。
- 像对话：用户的话靠右，Agent 的回复靠左。用户的话是气泡，浅色底，有最大宽度，明显靠右。
- 去掉多余的标记：发给 Router 的话不标「→ Router」；只有 `@名字` 直接发给某个 Worker 的才标出发给谁。
- 不要「展开全文」按钮。Worker 的回复、调度动作、系统事件默认是一行淡色的字；hover 整行高亮，点了在下方弹出一张浮着的卡片，不嵌进 Thread。Worker 回复的卡片里能打开它的 session 并定位到那条回复。

改了 PRD 5.5「Thread 上显示什么」的「轻，可以展开」：现在是一行加 popover，不在 Thread 里展开；Worker 回复那一行仍然有是谁、哪个 Task、一句摘录。

### 第二轮的结果（2026-11-26，等用户看）

| 版本 | 链接 |
|---|---|
| B 第二轮 | https://claude.ai/artifact/VqLnGkFTGAm9HgjZzb2kJW（同一个链接，第 2 版） |

D140 到 D144 都做了。用浏览器真拖过两条缝：Router|Worker 的缝只改 Worker 和 Router；Worker|信息栏的缝不动 Router；收起 Worker 栏后信息栏宽度不变，拖到 600 以上变两列。

做的人自己定的，没有另问用户：

- 默认宽度：Worker 栏 440、信息栏 360，1440 宽时 Router 栏 588。窗口不够时先把信息栏缩到 300，再把 Worker 栏缩到 420。
- Thread 的内容是一列，最宽 724px，在 Router 栏里居中；Router 的回复和答题卡最宽约 46em。
- 一个 turn 里既有答题卡又有调度动作时，答题卡排在前面。
- 跳到一个淡色行里的 entry（比如 F1 的 `#149`）会切到「全部」，打开那一行的卡片并高亮那一条。
- 系统事件卡片里的「关联」是从文字里抽出来的 ID 和名字（数据里没有这个字段）。

**要用户判断的**

1. Worker session 还是第一轮的样子（轨道线、「展开全文」）。要不要照 D144 的原则一起改：回复最显眼，过程、输入这些默认一行，点了浮出卡片。
2. Thread 的内容居中，还是贴左。

没验证的：面板在两列之间拖动、上下拖高度；end 和 reopen 的完整流程、菜单里改名、「跟随系统」；发送、`@名字`、打断、附件；一次一栏时的样子；「还有 N 个」（数据里只有一个 `open` 的问题）。

## 第三轮：Worker session 和两个输入框（2026-11-26）

### D145 Worker session 用 Vibench 现有会话的样式

用户：Worker session 应该采用目前 Vibench 主功能中 session 的样式，从那边复制效果过来。

这和 PRD 5.6「沿用现有会话栏的画法」一致：一根竖轨、各种节点、工具调用的 `>` 行、过程折起、turn 的最后回复最显眼、工作中轨道上的电流。只改 Worker 栏里 session 的画法，Thread、信息栏照 D140 到 D144。

### D146 两个输入框精简

用户：Thread 的输入框不要发送按钮；Autopilot 在下面是一个开关，不要文字说明。Worker session 的输入框更简洁：一开始只有一行纯文本框，点了才向上展开成两行。其余照上一轮，去掉不必要的元素。

- Router 的输入框：没有发送按钮（Enter 发送），没有标签和快捷键说明；写 `@名字` 时标出发给谁；附件只留一个图标。Autopilot 是一个只写「Autopilot」的开关。
- Worker 的输入框：一行，点进去向上展开成两行，空着失焦就收回。没有按钮和说明；附件图标展开时才出现；打断只在 `working` 时出现在这一行的右端。

### 第三轮的结果

B 第三版，同一个链接。D145、D146 都做了，控制台没有报错。dev 的 Storybook 没在跑，Worker session 是照代码和 `DESIGN.md` 重画的，没有和真页面对照过。

做的人自己定的：最后一条回复默认展开（现有代码全部折成三行）；答题卡上「自己写」的框一直显示，另加「影响」「建议」；正文 14px；Autopilot 画成 latch，因为 `DESIGN.md` 规定开关一律用 latch；「→ exec-c」放在输入框里的左下角，出现时框不跳。

没验证的：和 Storybook 对照；`verify-perf`、`lead` 的 session；在 session 的答题卡里提交回答；一次一栏时的两个输入框。

### D147 这一轮收工，B 作为参考设计；下一轮换一个全新的设计思路

用户：这两项做完，这一轮设计就收工了。B 记为一份参考设计。下一轮 brainstorm 重新做一次设计，用户会提出全新的设计思路和理念。下一轮**不能参考之前的设计的样式**，但这一轮定下的设计决议继承。

## 这一轮的结论

**参考设计**：B 第三版，https://claude.ai/artifact/VqLnGkFTGAm9HgjZzb2kJW 。另存了一份在 `assets/brainstorm-5-reference-b.html`（一个文件，浏览器直接打开）和截图 `assets/brainstorm-5-reference-b.png`。它只作为这一轮的记录：**下一轮做设计时不打开、不参考它的样式**（珐琅底分格的纸面板、标签牌、小黑刻印、读数灯这些画法）。

**下一轮继承的设计决议**（已写回 `prd.md`）：

| 决定 | 一句话 |
|---|---|
| D140 | 「等你回答」只是一条通知条，每个 `open` 的 Question 一行；点了 Thread 滚到答题卡并聚焦，在 Thread 里答 |
| D141 | Router 栏是弹性的那一栏：改窗口宽度、收起 Worker 栏、关掉所有 tab 都只改它 |
| D142 | 信息栏按自己的宽度在一列和两列之间自动切换，两列时面板全部展开、能拖到另一列 |
| D143 | 没有顶栏：Router 栏顶部一条小条放 `title`、状态、换 session、end，不常用的进 ⋯ 菜单 |
| D144 | Thread 是对话的样子：用户靠右的气泡、Agent 靠左；时间 hover 才出现；不加多余的标记；Worker 回复、动作、系统事件是一行淡字，点了浮出卡片 |
| D145 | Worker session 用 Vibench 现有会话的样式 |
| D146 | 输入框精简：Router 的没有发送按钮，Autopilot 是一个不带说明的开关；Worker 的是一行，点了展开成两行 |

**下一轮开始时要问用户的**：D135（继承色板、字体和信号的含义）、D137（浅色为主带深色开关）是这一轮开始前定的风格基线，新的设计理念可能改掉它们，要不要继承先问。D136、D138、D139 是这一轮的做法，不继承。`shared/data.js`、`shared/model.js`（假数据和模拟）不是样式，要不要复用也先问。

## 写回 PRD 的（2026-11-26，已写回）

- 5.1、5.4：没有顶栏，顶栏的东西进 Router 栏顶部的小条和 ⋯ 菜单（D143）；Router 栏是弹性的，没有打开 Worker 时变宽的是 Router 栏（D141）；信息栏按宽度一列或两列（D142）。
- 5.5：「等你回答」是通知条，在 Thread 里回答（D140）；Thread 是对话的样子，轻的那一档是一行加卡片，时间 hover 才出现（D144）；输入框没有发送按钮（D146）。
- 5.6：session 照 Vibench 现有的会话画（D145）；输入框一行，点了展开（D146）。
- 5.8、7：end、reopen、换 session 在 Router 栏的顶条；Autopilot 的开关在 Router 输入框底下（D143、D146）。
- 10、11：验收标准 7 到 9 跟着 D140 改；第 11 节标出这一轮已经定了的几个问题。
