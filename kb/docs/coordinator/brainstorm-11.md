---
created: 2026-12-02
updated: 2026-12-02
tags:
  - coordinator
  - brainstorm
  - artifact
  - ui
---

# brainstorm-11：界面就是效率，把 Artifact 提到第一版

状态：**已结束（2026-12-02）。** 只写回了文档，没有开画布（用户定的），要画的列在 `ui/README.md`「还没画的」。Tech Design 没写。

**编号从 D266 起。**

## 用户提的

一条纲领和一个场景。

**纲领**：界面就是效率。内核的设计逻辑打磨了很久，最终都要落到 UI 上才有实际的价值。用户不确定它有没有记下来。

**场景**：

- 用户对 Router 说要做一个功能，Router 开了一个 `plan` 或 `design` 的 Worker。Worker 产出了两个 HTML 文件，是两版不同的设计，回复里请用户去看。
- 这条回复到了 Router。Router 认为这是一个二选一的问题，提了一个 Question。
- 用户答不了：他得先看到这两个文件。Thread 上只有一张答题卡；点开 Worker 的 session，也只在回复里看到两个文件的路径。
- 这个界面的定位是整个工作台唯一的入口。用户不该为了看两个文件去开 Finder 或终端。

用户的想法：

1. 给 Worker 一个工具，让它把要给用户看的产物交上来：Markdown 的规划、HTML 的报告、验证的截图、Code Review 时的 git diff。交了之后程序就知道哪个 Worker 有哪些文件。
2. 它怎么反映到 Thread 上、放在哪：单独展示会堆积很多。要不要和 Question 关联，关联会不会让 Question 的结构变复杂。
3. 另一个思路：程序已经知道这个 Question 是针对哪个 Worker 的哪条回复，解析这条回复、对上交过的文件，把相关的文件放进答题卡。
4. 答题卡本身要有更丰富的交互：看相关的材料、展开那条回复的全文，都不离开 Thread。

## 查到的

- **纲领没有记成纲领。** 最接近的是 `prd.md` 第 3 节的一句「展示就是效率」，是「为什么做」里的理由。`foundation/01-overview.md` 的五条纲领都是机制方面的。
- **Artifact 之前定的是「第一版不做」**（`foundation/10-components.md`、`prd.md` 5.7 和第 7 节）：Worker 交的东西在它 session 的最后回复里读。纯文字的 plan 读得了，HTML、截图、diff 只剩一个路径。`what-is-vibench.md` 写的核心价值正是审 plan、看设计稿、看验证的证据，Coordinator 在这一点上不如 Issue。
- **让做事的 Agent 自己交产物，Issue 那边有反过来的先例。** `kb/plans/2026-11-07-reporter/index.md` 的背景：流程都写在做事会话的说明里，「长会话做到最后，Agent 并不能可靠地守住这些约定」，于是改成回合结束后由 Reporter 来交。这里的情况轻一些（一个工具、一句触发的条件、Worker 是有界的短会话），但漏交还是会有，所以要有不靠 Agent 配合的底线（D272）。
- **读设备上的文件，协议里已经有**：`fs.stat`、`fs.readBytes`（`kb/docs/dispatcher-protocol.md`，v10）。
- **查看的能力 Issue 那边已经有**：页面的沙箱、页面规范、内嵌预览（`kb/docs/glossary.md`「产物、Claude Artifact、页面片段」）。

## 用户定的

提议整份给了用户，他回了四件：纲领写进去；Artifact 提到第一版，按提议的工具、快照、推出来的显示来做；底线一起做；在查看器里直接答进备选。之后又定了不开画布。

### D266 「界面就是效率」是第六条纲领

写进 `foundation/01-overview.md`「设计的纲领」：这个界面是整个工作台唯一的入口，用户要做一个判断，需要看的东西都能在这里看完；一个设计让用户去开 Finder、开终端或者翻一条 session 才能做判断，就是没做完。

### D267 Artifact 提到第一版，Worker 用工具交

- 是第六个 component。Worker 用 `submit_artifact` 交：一个路径、一个标题，一次一个文件，返回短 ID `A3`。每个 Worker 都有，Router 没有。
- **交的那一刻存一份快照**，字节存在 host 那里。它和附件正好反方向：附件是用户给 Agent 的文件，Artifact 是 Agent 给用户的文件。原文件之后改了、删了、Worker 归档了，Artifact 还是交的时候的样子；一个 Question 问的是哪一版，不会变。
- 它是面向用户的面板里唯一由 Worker 直接写的（Task 的内容之外）：文件在 Worker 手里，Router 看不到内容，把不了这个关。

### D269 这一回合交了哪些，程序附在 `worker.turn_end` 上

和 git 的事实、动过的 Task 并列：ID、标题、原路径。Router 不靠 Worker 自己提就知道 ID，提问时可以写「选 `A3` 还是 `A4`」。交的那次调用记成 `worker.call`，不送给 Router。

### D270 答题卡上的材料是推出来的，Question 不加 Router 填的字段

用户问的「要不要关联、会不会让 Question 变复杂」：要关联，但不让 Router 填，也不靠解析文字去对。

- 工具调用发生在某个回合里，Artifact 天然属于那个回合。
- Question 已经记着替哪个 Worker 问的。`ask_user` 的那一刻，程序把这个 Worker 最近一条送给了 Router 的 `worker.turn_end` 记进 Question 的 `links`，记了不改。
- 答题卡的材料：那一回合交的 Artifact，加上问题和 options 的文字里写到的 Artifact 的 ID。另能就地展开那条回复的全文。
- 没有「关联填错了」「忘了填」这两种情况；这是纲领 4（没有判断成分的事归程序）和纲领 5（先找不需要保持一致的做法）。

「加上文字里写到的」是写回时我补的：Worker 上一回合交了、这一回合只回了几句话，Router 再提问时，那一回合没有 Artifact，但 Router 的问题里多半写着 ID。

### D271 显示在四处，都从「谁在哪一回合交的」推出来；Thread 上没有自己的一行

| 位置 | 有什么 |
|---|---|
| Thread 上那条 Worker 回复的行 | 行尾每个 Artifact 一个标签 |
| 答题卡 | 一行材料；能展开的那条回复全文 |
| Worker 的 session | 那一回合的回复下面；回合没结束时交的，交的那一刻出现在过程里 |
| 左栏 | 第五节 Artifacts，回头找东西用 |

用户担心的堆积：Artifact 跟着交它的那条回复走，不单独成行，交得再多 Thread 也不变长。

### D272 底线：回复里提到的文件可以点开

Worker 忘了交、只在回复里写了路径时，用户也不用去设备上找。

- 回合结束时，程序从回复里取出像路径的片段，去设备上查它是不是一个文件；是的记在 `worker.turn_end` 上，界面上可以点。
- 打开的是文件现在的样子，实时从设备读，写明不是快照。没有 ID，不进 Artifacts，不送给 Router。

提议里写的是「它这一回合写过的文件」，写回时改成了「在设备上确实是一个文件的」：截图、生成的页面、`git diff` 出来的文件都是命令产生的，不在 Agent 写文件的记录里，按「写过的」会漏掉最该兜住的那几种。**这一处改了口径，用户没有另外表态。**

### D275 在查看器里直接回答 Question：进备选

option 和 Artifact 绑上，查看器里并排看、头部直接选。用户定了现在不做，记在 `alternatives.md` 第 12 条。

## 按建议写、用户没有另外表态的

提议里写了、用户回的是整体的「ok」，或者写回时我定的。

### D268 每次交都是一条新的 Artifact，不做版本

> 2026-12-16 已由 [Artifact 版本](../../plans/2026-12-16-artifact-versions-and-storage/artifact-versions.md) 取代。下面保留当时的讨论。现在同一 Coordinator 的同一路径沿用编号，版本独立保存。

同一个文件改了再交，是新的 ID。写在别处的 `A3` 永远指同一份内容；左栏里同一个 Worker、同一个原路径的只显示最新的一条，旧的折起。Issue 那边的产物是「同名再交是下一版」，这里没有照搬：版本会让一个 ID 指向会变的东西。

### D273 一个 Artifact 是一个文件，没有专门的种类

diff 就是 Worker 自己 `git diff > x.diff` 出来的文件，界面按扩展名显示。Agent 自己会做的事不建抽象（纲领 2）。HTML 要自带全部内容，引用的本地文件不会跟着交上来。

### D274 查看器

Artifact 和回复里提到的文件都在页面里打开。必须有的写在 `prd.md` 5.4「查看器」：关掉回到原处；头部写着是谁什么时候交的、原路径、是快照；按类型显示（HTML 页面、Markdown、图片、diff、其余文本，都能下载）；一组里的几个之间能直接切换。放在哪、长什么样留给画布。查看的能力复用 Vibench 现有的，样子按 Coordinator 的画布画。

### D276 写回时定的几处

- **`submit_artifact` 在返回之前把文件读回来。** 它是唯一要去设备上取东西的工具。路径不存在、不是文件、超过上限，当场拒绝，不产生 Artifact；这样没有「交了一半」「读失败了」的状态要管。上限和超时留给 Tech Design。
- **Router 和每个 Worker 都能列出、按 ID 读 Artifact**（标题、谁交的、原路径），读不到快照的内容。理由：Router 的话会写「照 `A3` 实现」，另一个 Worker 得查得到 `A3` 是什么。
- **Status 现算的部分加最近几条 Artifact**，换了 session 的 Router 接得上。
- **`done` 的 Task 上列出认可它的那条消息所在的回合交的 Artifact。** 也是推出来的，没有新数据。备选第 8 条（Task 上更多种证据）因此只剩「把文件直接挂在 Task 上」。
- **路径可以在项目目录之外。** 约束是轻量的（纲领 1）；`design`、`plan` 的产出常在临时目录里。
- **回合还没结束时交的**，先出现在左栏和那个 Worker 的 session 里，Thread 上等回合结束。
- **提示词上的要求**（`prd.md` 5.9）：每个 Worker 一句，写在工具的说明里：做出来要用户打开看的文件交上来，回复里用 ID 指它，改过的代码不算。Router 一句：提到 Artifact 时写它的 ID。
- **排期**：单独加一期，放在界面那一期（第 12 期）之前，不动正在实现的第 6 期。还没写 Tech Design，`kb/plans/coordinator/index.md` 的分期下面留了一段说明。

## 这一轮的结论

**改了的文档：**

- `foundation/`：`01-overview.md`（第六条纲领、六个 component）、`00-terms.md`（Artifact、回复里提到的文件）、`02-modules.md`（Components、host interface 加「文件」）、`03-sessions.md`（读设备上的文件）、`04-mcp.md`（`submit_artifact`、读 Artifacts）、`08-thread.md`（短 ID `A3`、`worker.turn_end` 上的五样事实、答题卡上的材料、回复里提到的文件）、`09-task.md`、`10-components.md`（Artifact 一节）、`11-main-loop.md`。
- `prd.md`：5.1 到 5.7、5.9、7、9、10（第 36 到 39 条）、11、12。
- `alternatives.md`：第 8 条改写，加第 12 条。
- `ui/README.md`「还没画的」。

**最值得用户看一眼的几处**（都在上面「按建议写」和 D272）：

1. D272 的口径：底线认的是「回复里写到的路径、设备上确实是文件」，不是「它写过的文件」。改过的源码路径因此也会变成可以点的。
2. D268：不做版本，每次交都是新的 ID。
3. D276 第一条：`submit_artifact` 等文件读完才返回，是「所有工具立刻返回」里的一个例外。
4. D276 第四条：`done` 的 Task 上顺带列出证据。

**留下的：**

- 画布：查看器、标签、答题卡里展开的回复、左栏的 Artifacts 一节，都没画。
- Tech Design：新的一期。要定的有快照存在哪（能不能直接用 Issue 的 `files`）、大小上限、从回复里取路径的规则和一条回复查多少个、托管 Web 经隧道读文件、dump 和 load 时带不带字节。
- 要实测的记在 `prd.md` 第 12 节：Worker 会不会漏交、会不会把改过的文件都交上来；取路径取得准不准。
