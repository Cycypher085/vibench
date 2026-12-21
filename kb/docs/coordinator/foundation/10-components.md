---
created: 2026-11-26
updated: 2026-12-16
tags:
  - coordinator
  - foundation
  - data-model
---

# 10 component

component（组件）是 Coordinator 运作中数据层面的一块：结构固定，Agent 用工具写。Panel 是 UI 的词，留到设计界面时用：每个 component 有它自己的 Panel 来展示。

## 六个 component

| component | 一条是什么 | 谁写 | Worker 能读吗 |
|---|---|---|---|
| Status | 整个 Coordinator 只有一条 | Router | 能 |
| Tasks | Task `T3`，见 `09-task.md` | 内容：Router，或开了 Task 开关的 Worker。`status`：Router。notes：Router，和手上有这个 Task 的 Worker（D292） | 能 |
| Decisions | Decision `D12` | Router | 能 |
| Flags | Flag `F3` | Router | 能 |
| Questions | Question `Q4` | Router 提和取消；用户回答；程序在一种情况下取消 | 能。可列出所有题，按题号读题目、选项、答案及整组补充。Status 只列 `open` 的题 |
| Artifacts | Artifact `A3-1` | Worker 交。交了不改 | 能 |

- **面向用户的面板由 Router 把关。** Worker 不能写 Status、Decisions、Flags、Questions，也不能改 Task 的进展：Router 每个 turn 都在场，所有信息都经过它。Router 的每次写入是 Thread 上的一条 `router.call`，变化的过程自带历史。Artifacts 是例外，由 Worker 直接交：文件在 Worker 手里，Router 看不到文件的内容，把不了这个关。Task 的 notes 是另一个例外（D292）：做它的 Worker 能往上加一句进度，因为 Router 在 Worker 的回合中途看不到进度；note 只陈述、不判断，`status` 照旧只由 Router 改（`09-task.md`「notes」）。
- **这六个 component 是一块公共的信息板。** Worker 可以直接发消息协调，要知道用户定过什么、整体做到哪了、别人在动哪里，自己读，不用 Router 在话里转述。Router 的话可以写成「按 `D12` 来」。
- **读取分两级**：列出时每条一行，要看哪条再按短 ID 读全文。
- 提示词里只说有这些工具、需要时查，不要求一上来全读。Worker 看到别处的 Flag 可能顺手去修，只靠提示词，不加机制。

## Status

恢复工作或重新弄清现状时第一个看的东西，看完就知道全貌。一次读取有两部分：

- **写的**：`goal`（要做成什么、范围）、`summary`（做到哪了）、`next`（接下来是什么）。
- **现算的**：Tasks 每条一行（带最新一条 note）、`active` 的 Worker（名字、role、手上的 Task 的短 ID、目录、state）、`open` 的 Question、`open` 的 Flag、最近几条 Decision、最近几条 Artifact（ID、标题、谁交的）、最近若干条 entry。

同一份东西用在三处：Router 和 Worker 用工具读；新 session 的第一条输入以它开头；界面上是它的 Panel。

Router 读到的另有没到点的提醒、这次采用的配置和设备上能用的模型。

**Worker 读到的不带最近的 entry。** 那是给 Router 恢复工作用的：里面是 Router 和用户的对话、别的 Worker 的回复，对一个 Worker 又长又无关。

## Decision

用户在聊天或与 Worker 直聊中明确做出、后续工作要遵守的决定，由 Router 记下。接管期间的原话 Router 看不到，依据 Worker 的转述记，关联它看得到的那条回复。Question 自己保留用户的答案，不再抄成 Decision。只有答案改变或结束已有 Decision 时才新记一条，说明变化，关联这个 Question 和旧的 Decision。旧记录保留。

这条由 `record_decision` 把关，不只靠提示词：`links` 里有题号，或有用户回答（`user.answer`）的 entry，却没有 `D` 编号时，调用被拒绝（2026-12-20，live 里一个 Sonnet Router 在提示词已收窄的情况下仍把 25 条里的 15 条记成了答案的复述）。

`advisor` 的设计和工作安排不算用户决定。Autopilot 下 Agent 自主做出的决议属于后续设计，当前只记用户的决定。

字段：选了什么、为什么、谁定的、`links`。

## Flag

Router 认为用户迟早要知道、又不该埋在 Thread 里的事：瓶颈、没验的和延后的、范围外的发现、风险和限制。

字段：标题、影响、`blocking`（是不是正挡着工作）、现在怎样、`status`（`open`、`closed`）、`links`。

工作在等只有用户能做的操作时，Router 开 `blocking` Flag，在 `state` 写明具体步骤。用户答应做也要保留。用户说做好了或 Worker 查到已经生效后，Router 关闭 Flag。

## Question

Router 用 `ask_user` 向用户提的问题。需要用户做决定或提供信息时用它，只由 Router 提：Worker 需要用户回应时把问题写在回复里。

**一次提一组**（D301）：`ask_user` 一次接受 1 到 4 题（`questions[]`），这几题是一组（Question group）。一组替同一个 Worker 问，或者都不是替哪个 Worker 问的；相关的问题放在同一次里问。每题仍是一个 Question，有自己的短 ID（Q1、Q2…）、字段和 `status`；组不是新的 component，没有自己的状态，也没有 Router 能调的组操作。一组只通知用户一次（`prd.md` 5.8「通知」）。

字段：问题、影响（不答会怎样、现在挡着什么）、options、建议、替哪个 Worker 问的（`links`）、`status`（`open`、`answered`、`skipped`、`cancelled`）、回答、谁取消的和原因。一组提交时还可以带一段整组的补充，参与这次提交的题都读得到。替一个 Worker 问的，程序另在 `links` 里记下它最近的那条回复：答题面板上的材料从这里推出来，Router 不用填，见 `08-thread.md`「Question 在 Thread 上」。

- **Router 能做三件事**：提、读（现在有哪些 `open` 的）、取消。不能改；要换一个问法，就取消了重提。
- **取消**：后来的信息让这个问题不用答了，Router 取消它，写一句原因。按题取消，不取消整组；Question 不抹掉，`status` 变成 `cancelled`。
- **程序取消的只有一种**（D248，2026-12-16 收窄到接管期间）：用户接管了一个 Worker，又在它的 session 里对它说话时，替它问的 `open` 的 Question 由程序取消，原因写用户直接去和它谈了，Thread 上记一条 `system.event`（`info`）。用户已经在和提问的那一个当面谈，这一组问题留着只会一遍遍通知用户。取消错了（用户说的是别的事）不要紧：Worker 会在对话里接着问。只点接管、没接管时在会话里说话、`@名字` 都不触发：回复照常到 Router，由它自己取消。
- **回答**（D301、D303）：用户在答题面板里逐题选一个 option，或者直接写一段话（也可以两样都交），选了不发出，一组最后一次提交。提交时没答的题不挡提交：程序把答了的记到各自的 Question 上，`status` 变成 `answered`；没答的变成 `skipped`，离开等待，不再通知，要不要再问由 Router 定。提交时已经 `cancelled` 的题不动。回答作为**一条** `user.answer` entry 先到 Router，里面每题一项，没答的写没有回答；Router 为这一组只被叫醒一次。
- **等回答的时钟在 Question 上**，不在 Worker 上：有的 Question 不是替哪个 Worker 问的。`open` 超过时限程序做什么，看 Autopilot 开没开，见 `12-sessions-clock-faults.md`「时钟」；一组一个时钟（D305）。

它在 Thread 上留下的 entry 见 `08-thread.md`「Question 在 Thread 上」。

## Artifact

Worker 交上来的、要给用户看的一个文件：plan、报告、设计稿、截图、diff（`brainstorm-11.md` D267）。用户要看了它才能做判断，而它在设备上的某个目录里；交上来之后，用户在界面上就打得开。

字段：ID、标题（Worker 起的，一行）、原路径、文件名和类型、大小、谁交的、在哪一回合交的、快照的引用、时间。

- **Worker 用 `submit_artifact` 交**：给一个路径和一个标题，一次一个文件，返回 ID。路径可以在项目目录之外（临时目录里的也行）。每个 Worker 都有这个工具；Router 没有。
- **交的那一刻存一份快照。** 程序在工具返回之前把文件从设备上读回来，字节存在 host 那里。之后原文件改了、删了、Worker 归档了、worktree 清了，Artifact 还是交的时候的样子。路径不存在、不是一个文件、超过大小上限，工具当场拒绝并写明原因，不产生 Artifact；Worker 看得到，改了再交。
- **同一路径再次提交会增加版本**（取代 D268）。同一个 Coordinator 里换 Worker 也沿用编号。第一版 `A3-1`，之后是 `A3-2`、`A3-3`。每版快照固定。升级前同一路径有多个编号时，保留旧编号，接在最大的编号后面。只在最新版本的会话、回合、标题、内容也一致时复用该版。
- **程序记录和文字里的编号**。程序和 Agent 一律写全版本，旧记录里的 `A3` 固定为 `A3-1`。用户说 `A3` 时指当时的最新版。工具只接受带版本的编号，读 `A3-2` 只列该版，附总版数和最新编号。
- **一个 Artifact 是一个文件。** 没有专门的种类：diff 就是 Worker 自己 `git diff > x.diff` 出来的文件，界面按扩展名决定怎么显示（D273）。HTML 要自带全部内容，引用的本地文件不会跟着交上来。
- **它属于交它的那个回合。** 这一回合交了哪些，程序附在这个回合的 `worker.turn_end` 上（ID、标题、原路径），Router 从那里知道。Thread 上显示在哪条回复旁边、答题面板里该带哪些材料，都从这一个事实推出来，不另记关联（D269 到 D271）。
- **读**：Router 和每个 Worker 都能列出、按 ID 读一条（标题、谁交的、原路径）。读不到快照的内容：要看内容，自己按原路径去读，读到的是文件现在的样子。Router 的话可以写成「照 `A3-1` 实现」。

交 Artifact 的调用记成 `worker.call`，不送给 Router（`08-thread.md`「存和送」）。Worker 忘了交、只在回复里写了路径时的底线，见 `08-thread.md`「回复里提到的文件」。

## 公共规则

- 每条数据有创建和更新的时间；有 `status` 的另存进入当前 `status` 的时间。
- 第一版对用户只读，要改就告诉 Router。唯一的例外是回答 Question。

## 不是 component 的

- **Task 的证据**：标 `done` 时带的是一条 entry 的 ID。那条 entry 所在的回合交了 Artifact 的，界面在 Task 上一并列出（`09-task.md`）。把文件直接挂在 Task 上的做法在备选里，见 `../alternatives.md` 第 8 条。
