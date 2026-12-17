---
created: 2026-12-02
tags:
  - coordinator
  - research
  - orca
---

# Coordinator vs Orca

[Orca](https://orca.dev/) 是 Stably AI（YC）做的开源 Agent IDE（MIT）。它是一个 Electron 桌面应用，每个任务一个 git worktree，里面跑 Claude Code、Codex 等 40 多种 CLI Agent，另有手机 App、远程主机和中转。它和 Coordinator 理念最近的是两块：**Orchestration**（一个 Agent 会话当协调者，派 worker、收结果）和 **Bot**（长期在线的 Agent，有记忆、有事项板，从 Slack、Linear、GitHub 接活）。

这个目录按方面逐个对比。每份分三部分：Orca 怎么做、我们怎么做、不同之处和要讨论的问题。只写事实和对照，不下结论；要定的事列在每份末尾。

| 文件 | 方面 |
|---|---|
| [01-worker-notify.md](01-worker-notify.md) | Worker 怎么让协调者知道它做完了：Orca 的 `worker_done` 加兜底，我们的「回合结束就叫醒」。含两边的提示词 |
| [02-mailbox.md](02-mailbox.md) | 消息怎么送到协调者：Orca 的邮箱、指针和 `check` 取信，我们的 batch |
| [03-task.md](03-task.md) | Task 工具：字段、状态、谁能做什么、`parent_id`、后续的活、清理、有没有 advisor、`task-update --note`、决策门；两边的 Task 不是一个东西 |
| [04-bot-vs-long-running.md](04-bot-vs-long-running.md) | Orca 的 Bot 和我们「long running」的方向：跨项目、和 Run 的关系、累积和清理、每天怎么接上；Bot、Item、Run 三层，Run 和 Coordinator 的关系 |

## 先知道的几件事

- **Orca 的协调者就是一个普通的 Agent 会话。** 用户自己开的 Claude Code 或 Codex，加载 `orchestration` skill，调 `orca orchestration …` 命令行，就成了协调者。没有专门的进程，没有自己写的 agent loop，**编排不走 MCP，全走 CLI**。谁是协调者记在数据库里：第一个对某个 Run 调 `run-create` 或 `worker-start` 的会话。他们以前有过程序写的调度循环（每 2 秒轮询一次），已经退役，命令返回 `Retired: load the current orchestration skill`。
- **Orca 的协调者在技术上没有限制。** 它有项目的全部权限，「不要自己改代码」「不要自己 checkout」都只写在提示词里。我们的 Router 默认 `isolated`，由工具集决定它碰不到项目。
- **组织的中心不同。** Orca 的 Orchestration 以 Task 为中心：每派一个 worker 就一定有一个 Task（`worker-start --spec` 自动建），结果、进度、决策门都挂在 Task 和它的尝试（Dispatch）上。Bot 那一层以 Item 为中心。我们以 Worker 和 Thread 为中心，Task 是可选的计划层（这是 2026-12-02 写的；D282、D283、D285 到 D287 之后，Task 已经是默认的工作单元）。这一点贯穿 01 到 04，讨论时会反复碰到。
- **同一个词，不是同一个东西**（2026-12-03 第二轮调研）。Orca 的 Task 本质上是一次派活的记录：给结束了的 worker 再说一句也是新 Task，Run 安静一天就连同它们一起删掉。我们的 Task 是一件有边界的工作，给人看、永不删（`03-task.md`「两边的 Task 不是一个东西」）。对应关系大致是：我们的 assignment 加那一次的话 ≈ Orca 的 Task 加 Dispatch；我们的 Task 在 Orca 的 Task 和 Item 之间；Vibench 的 Issue ≈ Bot 的 Item；Coordinator 和 Run 在同一个位置，但厚得多（`04-bot-vs-long-running.md`「三层」）。
- **长期运行在 Bot 那一层，不在 Orchestration。** Run 没有结束，也没有为跨天做什么，安静一天被删；Bot 靠文件里的记忆和每回合补的「现在的活」跨几周，会话随时可以扔。
- **Orchestration 还是实验功能**：设置里标着 Experimental，面板暂时不可用。Orca 现在主打的是 Bot。
- **没有 role**：worker 只有 Agent、Model、Effort，没有 `advisor` 这样的角色，拆任务是协调者自己做的（`03-task.md`「没有 advisor」）。
- **规模和速度。** 2026-09-02 到 2026-12-02 有 17,507 个提交，最近两周 5,070 个，推测大量是 Agent 写的。版本号在 2026-12-01 是 v1.4.286。

## 材料

- 源码：`github.com/stablyai/orca`，读的是 `c992a0de`（2026-12-02）。各份里的路径都相对它的 `src/`，`main/runtime/orchestration/` 简写成 `ORCH/`。
- 两个 Sonnet 读官网和源码写的报告（不进仓库）：`tmp/2026-12-02-orca-research/` 下的 `report-web.md`、`report-code.md` 和 `topic-1` 到 `topic-4`。关键的几处主会话对着源码核对过。
- 第二轮（2026-12-03，用户的六个问题）：同目录 `report-r2-orchestration.md`、`report-r2-bot.md`，问题和做法在 `brief-discussion-2.md`。

## 已经从这里拿走的

三条写进了 spec（D279 到 D281，`../tech-design-1.md` 第 18 节）：不回客套话、工具的返回带下一步、Worker 连着失败就要人来管。

读 `03` 时定的（D282 到 D284，`../tech-design-1.md` 第 19 节，2026-12-03）：Worker 不再有 `charter`，工作只写在 Task 和 Router 的话里；派活默认先建 Task，只有一次性的小事直接开 Worker；Router 写的叫话（`message`），拼好送进 session 的叫输入。

第 8 期走查之后借的（D285，第 20 节）：`done` 是终点，之后的改动是新 Task，照 Orca 的「结算之后不变，后续是新 Task」。

第二轮调研之后定的（D289，第 21 节）：一个 Coordinator 是有目标、会结束的一次协作，可以跨几天；几周地跟一摊事留给以后的 long running 那一层，对应 Orca 的 Bot。

第二轮还拿了（2026-12-03）：
- Task 的 notes（D292 到 D294，第 22 节）：借 `task-update --note`，但我们是只往后加的记录，不像 Orca 覆盖写、结算清空。
- 从 Bot 拿的两条（D295 到 D297，第 23 节）：提醒的工具改名 `set_reminder`，要等外面的事就留提醒，没到点的提醒显示在中间栏；Question 的问题写成一行。

第二轮之后各份「要讨论的」停在这里：`01` 的两种模式暂不参考 Orca，等第 8 期走查的叫醒次数再说；`02` 剩下的不做；`03` 的「以什么为中心」暂缓，Task 怎么呈现以后在界面上整理；`04` 第 6 条（Look around）留给 long running。没有还等用户回答的。

给开发协调者的话写在 `tmp/2026-12-02-orca-research/relay-to-dev.md`（不进仓库），一件事一个二级标题，由用户转。
