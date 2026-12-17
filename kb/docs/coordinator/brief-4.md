---
created: 2026-11-26
updated: 2026-11-26
tags:
  - coordinator
  - brief
---

# brief-4：brainstorm-4 的议题、执行要求和界面参考

brainstorm-4 开始时用户说的话和给的材料。会话的记录在 `brainstorm-4.md`。

## 议题

基于 `foundation/` 从头写 Coordinator 的 PRD（旧 PRD 已删，见 `brainstorm-3.md` 的 D89）。

- PRD 要覆盖功能需求的描述，还要有对 UI 的大体规划。
- 具体的 UI 设计细节不做，那是下一次 brainstorm 的议题。
- 这一次已经要参考一些有价值的 UI。

## 执行要求

逐个议题地讨论，层层递进地确定 PRD 该怎么写。

PRD 的骨架参考 Product Hunt 当年的产品文档（用户的 Obsidian 库 `90 Web Clips/Product Hunt.md`，原文 `https://medium.com/lets-make-things/the-origin-of-product-hunt-7acb09e2593a`）：开头的 Intro、Who's it for、Why build it、What is it 这条逻辑。对照见 `brainstorm-4.md` 的 D96。

## 用户的草图

![布局草图](assets/brief-4-sketch.png)

用户前两天思考架构时画的，仅供参考。上下各一条横栏，中间三栏：

| 栏 | 内容 |
|---|---|
| 左 | Router 面板。三栏里最宽 |
| 中 | Worker 面板。顶上有一排 tab（图上是三个），多个 Worker 靠切换 tab 来看；右上角有一个 ×。用户原话里的「type」就是 tab（已确认） |
| 右 | 各种信息面板，放各个 component 的信息。图上被一条横线分成上下两块 |

用户强调的一点：右栏要展示当前活跃的 Worker。点其中一个，在中间打开这个 Worker 的会话详情。

## 界面参考

来自原始需求「herdr agent 使用痛点 pt3」的「更好的实现参考」一节。图在用户的 Obsidian 库里（`80 Zettelkasten Notes/attachments/`），没有放进仓库，下面写明每张图上有什么。

### Claude Projects

出处：`https://x.com/ClaudeDevs/status/2121375309287301360`。两栏：左边是 project chat（对总管说话），右边是 Threads 面板。它的一个 thread 同时是一件任务和一条会话。

| 图 | 用户的批注 | 图上有什么 |
|---|---|---|
| `file-911737cab1befe46193c8d24017a06ba.png` | router know what workers are going on | 用户问「where are we on everything?」，总管自己回答：一句总述，下面每个 thread 一行，thread 的名字是带状态图标的链接，后面跟一句现状。再往下是一个 thread 冒上来的消息：上面一行小字标出是哪个 thread，下面是它的话。右栏按状态分组（Ready for review · 2、Working · 2），每行有状态图标、标题、一句现状、多久了，下面挂着它的 PR |
| `Pasted image 20261125104548.png` | answer worker directly in router | 一个 thread 要用户做决定。project chat 里先是标出来源的一句话，下面是一张答题卡：问题、A 和 B 两个选项各带一句说明、其中一个标 Recommended、右下角「View thread」。右栏多出一组 Waiting on you · 1，那一行的现状就是这个问题 |
| `CleanShot 2026-11-25 at 10.47.33@2x.png` | use /btw to let router to start a new worker | 右栏进到一个 thread 里面（面包屑 Threads > 名字），输入框写着「Steer this thread…」。用户在这里输入 `/btw why is the orders page slow`，这句话被送到 project chat，提示「Sent to the project chat. Claude will start a new thread.」。左边总管的回复下面，它开出来的每个 thread 是一行缩进的小字，带活动指示 |
| `Pasted image 20261125120124.png` | show artifacts on top of threads | 右栏最上面是 Artifacts：一排横向滚动的卡片，每张有内容的缩略、标题、多久之前，可以 pin。下面才是按状态分组的 thread，thread 下面挂着它的 PR 和产物的卡片 |

### Claude Code 的 nested session

出处：`https://x.com/ClaudeDevs/status/2110445847922245974`。图：`Pasted image 20261120104305.png`。

- 左侧栏的会话按状态分组：Needs input、Working、Completed。一条会话开出来的子会话缩进排在它下面。
- 主区域里有一张「3 suggested tasks · 3 started」的卡片，每个任务一行，可以点进去。
- 子会话回来时，主会话里每个一行「Received message from 〈子会话的名字〉」，可以展开。
- 最后是主会话的总结，子会话的名字是链接。
