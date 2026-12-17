---
created: 2026-12-02
tags:
  - coordinator
  - research
  - orca
---

# 03 Task 工具

问题：Task 是什么，谁建、谁改，怎么挂进度、挂决定，界面上怎么看。

一句话的区别：**Orca 的 Task 本质上是一次派活的记录：每派一个 worker 就有一个，给已经结束的 worker 再发一封信也是一个新的，状态由程序按结果结算，Run 安静一天就连同它们一起删掉。我们的 Task 是一件有边界的工作：给人看、永不删，返工和验证都在同一个 Task 上，状态由 Router 判断后改。** 两边有一处一样：Task 的内容建了都不能改。详见下面「两边的 Task 不是一个东西」（2026-12-03 第二轮调研后补）。

材料：第一轮是 `tmp/2026-12-02-orca-research/topic-3-task.md`；第二轮（谁能做什么、`parent_id`、后续的活、清理、有没有 advisor）是同目录 `report-r2-orchestration.md`，关键几处主会话对着源码核过。

## Orca 怎么做

### 三层：Task、Dispatch、worker

- **Task**：要做的事、依赖、状态、结果（`tasks` 表）。
- **Dispatch**：一个 Task 的一次尝试，谁在做、第几次、失败了几次（`dispatch_contexts`）。
- **worker**：那个进程在不在、停没停（`worker_dispatches`）。

指南把三件事分开：「Keep Task outcome, Dispatch attempt, and process/resource liveness separate」。Task 的状态由 Dispatch 的结算推动，协调者也能手动改。

**每派一个 worker 都有一个 Task。** `worker-start` 只接受 `--task <已有的>` 或 `--spec <文字>`，`--spec` 当场建一个新的 Task（命令说明「`--spec` creates a new one」）。没有 Run 时也一并建好。所以协调者想要一次性的小活，也只是少写一条 `task-create`，Task 照样存在。

### 后续的活：还是新 Task

- **给正在工作的 worker 发信**：只是一封信，还是同一个 Task、同一个 Dispatch。加 `--interrupt` 先打断它当前的回合。
- **给已经结束的 worker 发信，就开一个新 Task。** 代码注释：「A message to a worker that finished becomes its next Task」（`main/runtime/rpc/methods/orchestration/messaging/worker-follow-up.ts:5`）。信的正文当 `spec`，主题当标题，新的 Dispatch 记着它接的是哪一次（`follow_up_of_dispatch_id`）。指南里也这么写：「a finished or closed one gets it as a follow-up Task and reports with `worker_done`」。
- **worker 结算时还有没读的信**，程序自动再开一个 Task，标题固定是 `New messages`，信搬到新 Dispatch 的邮箱（`settled-worker-follow-through.ts:60-160`）。上一个这样的 Task 报告了还没读信时，不再叠，只通知协调者。
- 重试失败的尝试是例外：`worker-start --task <同一个> --retry-of <上一次>`，同一个 Task 上的新 Dispatch。指南提醒「`--spec` would create a new one」。

所以一件事在 Orca 里往往是一串 Task：最初的那个，加上每次「做完了再说一句」的 follow-up。

### 字段和命令

| 字段 | 说明 |
|---|---|
| `id`、`run_id`、`parent_id` | `task_…`；属于哪个 Run；上级 Task（只用来追溯，见下） |
| `task_title`、`display_name` | 标题最长 80 字符，不给就取 `spec` 的第一行 |
| `spec` | 正文，**没有任何修改的路径**：没有命令、没有 RPC、没有 SQL 更新 |
| `deps` | 依赖的 Task ID 数组，只在建的时候给 |
| `status` | `pending`、`ready`、`dispatched`、`completed`、`failed`、`blocked` |
| `result` | 结算的结果：`worker_done` 的 JSON（成败、正文、改了哪些文件、报告在哪），或协调者写的文字（比如 `cancelled`） |
| `created_by_*` | 谁建的，用来追溯下级 worker 的层级 |

命令（`cli/specs/orchestration.ts`）：

```
task-create (--spec <text> | --spec-file <path|->) [--task-title] [--display-name] [--deps <json_array>] [--parent <task_id>]
task-list [--status <s>] [--ready] [--brief]          # 每行只有 id、status、标题、deps、parent、dispatch、assignee；--full 才带 spec 和 result
task-update [--id <task_id>] (--status <s> [--result <text>] | --note <text>)
```

没有 `task-show`，看一个 Task 的执行情况要用 `dispatch-show --task` 或 `worker-show`。

### `parent_id`：只用来追溯

- **怎么填**：协调者 `task-create --parent` 显式给，校验必须在同一个 Run（`db/tasks/task-store.ts:32-37`）。自动填只有一种：worker 起下级时，`--spec` 建的 Task 的 parent 是它自己手上那个（`local-worker-start-dispatch.ts:122`，`params.parent ?? helperCreator?.task_id`）。
- **没有行为**：状态不联动，子 Task 都完成了父不变，父失败了子也不变；没有级联取消。`pending` 变 `ready` 只看 `deps`（`task-store.ts:210-235`）。
- **读它的地方**：`task-list` 多一个 `parentId` 字段（不缩进，不成树）、worker 列表、删除时留的谱系。唯一沾行为的：根 Task（没有 parent）的 worker 成功时，界面的注意项多一种 `root_completion`。
- 和我们比：我们的 `parent` 做得多，`dropped` 级联到下级，左栏按它成树。

### 谁能做什么

只有这个 Run 的协调者能管 Task，worker 只能碰自己手上那一个。

| 操作 | 协调者 | worker（各级一样） | 用户 |
|---|---|---|---|
| 建 | 能：`task-create`，或 `worker-start --spec` 当场建 | `task-create` 被拒（它没绑定 Run，`run_required`）；起自己的下级时 `--spec` 在同一个 Run 里建，parent 自动填 | 没找到入口 |
| 改 `spec`、标题、`deps`、`parent` | 谁都不能，没有任何路径 | | |
| 改 `status` | 能，几乎任意转换；有 worker 正在做时不能改成终态，也不能重开 | 只能报 `worker_done`，由程序结算成 `completed` 或 `failed` | 没找到入口 |
| 写 `--note` | 不能（`forbidden`） | 只能写自己正在做的那个 | |

出处：`main/runtime/rpc/methods/orchestration/access/run-access-rules.ts:37-61,85-153`；`worker-run-binding.ts:47-93`（worker 不能绑定自己或上级的 Run，所以下级改不了上级的 Task）；`task-status-transition.ts:49-83`；`attempt-task-settlement.ts:22-40`。

### 没有 advisor

- worker 没有 role、preset、类型。`worker-start` 的参数只有 Agent、Model、Effort 和放在哪个 worktree（`orchestration-worker-start-params.ts`）。搜过 `planner`、`advisor`、`architect`、`reviewer`、`read-only`、`preset`、`role`，没有相关的。
- 只读程序不管，只能写在 spec 里。chat worker 继承协调者会话的权限模式。
- **拆任务是协调者自己做的。** 它有项目的全部权限，指南要它把 spec 写得自足：「the target, the change, constraints, what the worker may edit, and the evidence that proves it is done」（`skill-guides/orchestration.md:151`）。
- 最接近的是 Bot 的一句：「A vague bug report is code work too: start a worker that only investigates」（`main/bots/bot-preamble.ts:87`），和我们 `09` 的「还不清楚范围的，先让一个 Worker 或 `advisor` 去查清楚」是一个意思。
- 我们需要 `advisor`，是因为 Router 默认 `isolated`，看不见项目，判断要交出去（D185）。Orca 的协调者自己看得见，所以没有这一层。差别出在协调者的权限上，不是 Orca 少了什么。

### Task 多了怎么办

- `task-list` 只能按 `--status`、`--ready`、`--run` 过滤，按建的时间排，**没有分页，没有上限**（`task-store.ts:162-207`）。
- **没有删除、归档单个 Task 的命令。**
- 清掉的办法只有两个：
  - **整个 Run 被程序删掉。** 条件：建了和最后一次更新都超过 24 小时；没有 `pending`、`ready`、`dispatched`、`blocked` 的 Task；24 小时内没有新的 Dispatch、问题、决策门、信；协调者和 worker 都不在了。约每小时扫一次，删之前只留下 Task 和 Dispatch 的谱系，`run-show --removed` 看得到（`db/maintenance/settled-run-retention.ts:6-60`）。
  - **`orchestration reset --tasks|--messages|--all`**：全局清空，不分 Run。
- 它扛得住，是因为人不看 Task 列表（界面没有），Run 也是一次性的。Run 的寿命见 `04-bot-vs-long-running.md`「三层」。

### 状态怎么变

- **建的时候**：依赖都 `completed`（或没有依赖）就是 `ready`，否则 `pending`。
- **依赖完成时程序自动放行**：一个 Task 变成 `completed`，同一个事务里把依赖都满足的 `pending` 改成 `ready`（「Promote children inside the completion transaction so ready work cannot be stranded」）。
- **依赖失败不传下去**：下游一直停在 `pending`。指南让协调者自己判断：「A Task that succeeds unblocks its dependents even when its report lists problems; if a later Task should start only on good results, start it yourself after reading the report instead of making it depend on this one.」
- **只有 `ready` 的 Task 能派**：`Task <id> is <status>; only a ready Task can start.`。**程序不自动派**，协调者每次被唤醒自己看：「On every wake, start the Tasks `task-list --ready` shows.」
- **`worker_done` 结算**：`succeeded` → `completed`，`failed` → `failed`。
- **进程没报就没了**：Dispatch 失败，Task 回到 `ready`；同一条重试链连着 3 次失败就熔断，Task `failed`，之后拒绝再试：「Report the failure to the user instead of retrying.」worker 自己报的 `failed` 不算进熔断。
- **协调者手动改**：只有这个 Run 的协调者能改，worker 不能。有 worker 正在做时不能改成终态（「stop or settle its worker first」）。取消的做法是先停 worker，再 `--status failed --result cancelled`。

### `task-update --note`

- **worker 写自己正在做的那个 Task 的一句现状。** 最长 500 字符，存在当前这次尝试（Dispatch）上，**只留最新一条**，覆盖写，没有历史；结算之后清空（「A settled worker's last note is no longer progress」）。2026-12-03 对着源码核过：`dispatch_contexts` 只有 `progress_note`、`progress_updated_at` 两列（`db/schema/create-graph-tables-sql.ts:222`），写的时候 `UPDATE ... SET progress_note = ? ... WHERE id = ? AND status = 'dispatched'`（`db/dispatch-context/dispatch-progress.ts:10-17`），结算时置空（`db/lifecycle-transition.ts:181-183`），没有别的表留历史。
- **只有 worker 能写**，协调者写会被拒绝：`Coordinators cannot set worker progress notes; task-update --note is only for an active worker.`
- **不唤醒，也不送达。** 规则原文（`AGENT_STATUS_RULE`）：「Status never wakes: put where your work stands on your item (bot) or task (worker), and read theirs there.」worker 给协调者发 `send --type status`，也会被转成 note，回执写明：`Recorded as passive progress note on task <id>; NOT delivered as mail and did not wake your coordinator. Use … task-update --note … for passive updates, or send --type question, --type escalation, or --type worker_done when your coordinator must act.`
- **在哪看得到**：协调者的 `worker-list`、`worker-show`，带着写的时间（`<note> (note from 08:13, 11h ago)`，「so an old note never reads as current activity」）；桌面端的 Worker Dock，每个 worker 一行，第二行在工作时显示 note。`task-list` 里没有。
- 为什么不唤醒：没找到成文的理由。提交说明在讲扇出和性能，推断是为了不让进度消息每次都开协调者一个回合。

### 决策门

- `decision_gates`：`task_id`、`question`、`options`、`status`（`pending`、`resolved`、`timeout`）、`resolution`。
- **只有协调者能建**：`gate-create --task <id> --question <text> [--options <json>]`。这个 Task 有 worker 正在做时拒绝。建了之后 Task 变 `blocked`。
- **协调者解**：`gate-resolve --id <id> --resolution <text>`，先答的算，答案不同报 `answer_conflict`。解了 Task 回到 `ready`。**不自动派**，答案也不会带进 Task 的 `spec`，协调者要自己把它写进下一次派活的话里。
- 「只有人能解」只是约定：权限规则只检查调用者是不是这个 Run 的协调者。实际是用户在聊天里告诉协调者，协调者替他调命令。
- **没有界面**，`timeout` 没有调用者。worker 发 `decision_gate` 类型的信，现在只是一封普通的信（聊天里显示成一张「decision」卡），不会建门；转成门的逻辑只在已经退役的旧调度循环里。
- 决策门和 `ask` 的区别：`ask` 是 worker 问协调者，不锁任何东西；决策门是锁住一个 Task，等人定。

### worker 能不能建 Task

只能为自己的下级建。preamble 默认写「Do only this task, yourself: no subagents or helper workers unless the task asks.」；任务要求时，它用 `worker-start --spec` 起下级 worker，这会在协调者的 Run 里建 Task，下级的报告回到它自己的邮箱，它要等下级都结束才报自己的 `worker_done`。嵌套最多 4 层。没找到「worker 拆好 Task 交给协调者去派」这条路。

### 界面

没有 Task 列表的界面。桌面端的 Worker Dock 按 worker（每次尝试）一行：标题、Agent、状态、note。**数据以 Task 为中心，界面以 worker 为中心。** 以事为中心的界面在 Bot 那一层：Items 板（见 `04-bot-vs-long-running.md`）。

## 我们怎么做

（`foundation/09-task.md`、`foundation/10-components.md`）

- **字段**：`T3`、标题、内容（做什么、不能碰什么、什么算做完）、`parent`、`depends_on`、`status`、一句话现状（Router 写）、`workers`（来自 assignment，现算）。**内容建了不改**，要大改就 `dropped` 了重建。
- **状态**：`todo`（建时）、`doing`（第一次被交给 Worker 时程序改）、`submitted`（Router 读了回复，判断它交了，意思是「交了，等验证」）、`done`（Router 记，必须带认可它的那条 entry，认可的人不能是做它的那个 Worker）、`dropped`（级联到依赖它的和它的下级）。
- **后续的活**（D285、D286，2026-12-03）：`done` 之前，返工、微调都是直接对 Worker 说话，验证是同一个 Task 交给 `verify` 或 `review`，都不建 Task。`done` 是终点，之后再改，哪怕是微调，也建一个新 Task（`depends_on` 指向原来的）。这一半借的就是 Orca 的「结算之后不变，后续是新 Task」。
- **寿命**：Task 永不删，Thread 也是。Coordinator end 之后数据都在，可以 reopen。
- **ready 是现算的**：`todo` 而依赖都 `submitted` 或 `done`。Router 改状态时，工具的返回里写明哪些因此 ready；开不开由 Router 定。
- **谁能建**：Router；开了开关的 Worker（默认只有 `advisor`）。Worker 只能建和 `dropped`，不碰进展。Worker 的 Task 操作记成 `worker.call`，不送给 Router；Worker 在回复里说明动了什么，程序在 `worker.turn_end` 上附一行兜底。
- **Task 不是开 Worker 的前提。** Worker 和 Task 多对多；一次性的小事直接开 Worker。
- **卡住不是状态**：用一条 `blocking` 的 Flag 关联到 Task。要用户定的事是 Question（替哪个 Worker 问的），用户的决议记 Decision。
- **进度**：Task 上的一句话现状由 Router 写（`set_task_status` 的 `note`）。Worker 自己说进度的渠道是 `notify_router`，它是一条 entry，不在 Task 上。Workers 列表的第二行由程序取：替它问的 Question、在等什么、出错原因、正在做的那一步（工具名和对象）和持续多久、它的 Task 的现状（`ui/03-workers.md`）。

## 两边的 Task 不是一个东西

（2026-12-03 第二轮调研后的结论。）

**Orca 的 Task 本质上是一次派活的记录。** 每次 `worker-start` 一个，给结束了的 worker 再说一句又是一个，没读完的信再开一个 `New messages`。结果、进度、决策门都挂在它和它的尝试（Dispatch）上。它不给人看，Run 安静一天就连同它们一起删掉。

**我们的 Task 是一件有边界的工作**：做什么、不能碰什么、什么算做完。D282、D283 之后它是默认的工作单元。一个 Task 上先后挂着做它的、验它的几个 Worker；`done` 之前的返工和验证都不另建（D286）。它给人看（左栏），永不删，Router 和 `advisor` 读它来安排后面的事。

粒度上，我们的 Task 在 Orca 的 Task 和 Bot 的 Item 之间：

| 我们 | Orca 里对应的 |
|---|---|
| Task（一件有边界的工作，几次派活、几个 Worker） | 比 Task 粗，比 Item 细。最接近的是同一条 follow-up 链上的那串 Task |
| assignment 加那一次 Router 的话（哪个 Task、交给哪个 Worker、什么时候、说了什么） | Task 加 Dispatch |
| `done` 之后的改动建的新 Task（D285） | follow-up 的新 Task |
| Coordinator 之外的 Issue | Bot 的 Item |

**对「Worker 和 Task 一一对应，跨天之后 Task 会不会很多」的回答**：在 Orca 里会很多，它靠「人不看、Run 一天就删」扛住。在我们这里不会一次派活一个，Task 数跟着「有边界的工作」和「`done` 之后的改动」涨。但我们的 Task 永不删、要给人看、要被读，所以跨天之后的压力在 Orca 没有的地方：`read_status` 里的「Tasks 每条一行」、`advisor` 的简报、左栏。按 D289（Coordinator 是几天的一次协作）只按「几天、几十个 Task」来管；第 10 期的简报已经有预算，`advisor` 的简报先把做完的 Task 压成一行。见下面「要讨论的」。

## 对照

| | Orca | 我们 |
|---|---|---|
| Task 是什么 | 一次派活的记录；每个 worker 都有，follow-up 也是新的 | 一件有边界的工作；派活默认先建（D283），一次性的小事不建 |
| 后续的活 | 给结束了的 worker 说一句就是新 Task | `done` 之前对 Worker 说话、验证是同一个 Task；`done` 之后的改动是新 Task（D285、D286） |
| 寿命 | Run 安静 24 小时连同 Task 一起删；没有删单个 Task 的命令 | 永不删 |
| `parent` | 只用来追溯，不联动 | `dropped` 级联，左栏成树 |
| 谁拆任务 | 协调者自己，它看得见项目 | `advisor`（Router 默认看不见项目），或者 Router 自己 |
| 内容能不能改 | 不能 | 不能 |
| 尝试 | 有一层 Dispatch：第几次、失败几次、熔断 | 没有这一层；Worker 本身就是会被重试的单位（D281 按 Worker 数） |
| 谁改状态 | 程序按 `worker_done` 和进程结束结算；协调者也能改 | Router 判断后改；`doing` 由程序改 |
| 完成 | `worker_done` 报 `succeeded` 就是 `completed` | `submitted` 是 Router 认为交了；`done` 要另一个人认可 |
| 依赖 | 完成时程序自动 `pending` → `ready`；不自动派 | ready 现算，返回里告诉 Router；不自动派 |
| 依赖失败 | 不传下去，下游停着 | `dropped` 级联 |
| 卡住 | 状态 `blocked`（决策门锁的） | `blocking` 的 Flag |
| 要人定的事 | 决策门（锁 Task，没有界面）；`ask` 问协调者 | Question（替 Worker 问，答题卡）；不锁东西 |
| Worker 写进度 | `task-update --note`：最新一条，挂在这次尝试上，覆盖写，结算清空，不送 | `add_task_note`：Task 上只往后加的 notes，Router 的现状也是其中一条，不送（D292）；`notify_router` 留给「Router 该知道的事」 |
| Worker 建 Task | 只为自己的下级建，自己派 | 开了开关的 Worker 建，交给 Router 派 |
| 界面 | 没有 Task 列表；Worker Dock 按 worker 一行 | 左栏的 Tasks |

## 要讨论的

### 以什么为中心

Orca 的数据以事为中心：Orchestration 的 Task，Bot 的 Item。结果、进度、卡在哪、要人定的事都挂在上面。我们以 Worker 和 Thread 为中心：Question 替 Worker 问，Artifact 跟着 Worker 的回合，Task 是一层可选的计划，Flag、Question、Decision 是并列的 component。`charter` 和 Task 的内容用的是同一组三件事，实际上是两个「工作单元」。

**这一处已经定了（2026-12-03）**：Worker 不再有 `charter`，三件事只写在 Task 里，Worker 身上只有名字和 role（D282）；派活默认先建 Task，只有一次性的小事直接开 Worker（D283）。来由在 `tech-design-1.md` 第 19 节。它没有走到下面的 C：Task 仍然不是开 Worker 的前提，一次性的小事不建 Task。下面的 A、B、C 照旧要定，只是 C 里「`charter` 并进 Task」这一半已经不用了。

当初这样定的理由：不要和实际工作同步的结构（纲领第 5 条，D189）；一次性的小事不想强制建 Task；Worker 是长期的，自然成了挂东西的地方。Orca 用「`--spec` 自动建 Task」把建 Task 的成本降到零，绕开了第二条，我们当时没想到。

三条路，由轻到重：

| | 做法 | 改什么 |
|---|---|---|
| A | 数据不动，界面推出以 Task 为中心的视图：Task 上汇总它的 Worker、替这些 Worker 问着的 Question、`blocking` 的 Flag、认可它的回复和 Artifact | 第 12 期的界面。和「显示都是推出来的」（D269–D271）一致 |
| B | Task 成为挂东西的地方：Question、Flag 可以挂一个 Task，「卡住」由挂着的 `open` Question 和 `blocking` Flag 推出来 | `foundation/09`、`10`，第 9 期的 Question，第 11 期的读模型 |
| C | 照 Orca：每开一个 Worker 都有一个 Task（`charter` 并进 Task），由 Worker 的报告结算 | 推翻「Task 不是开 Worker 的前提」「Task 不追着实际的工作走」，改第 6 期已实现的代码，界面重画 |

C 和 `01-worker-notify.md` 的「两种模式」是同一个决定的两半：显式报告需要一个被报告的单位。

**已定：暂缓（用户，2026-12-03）。** A、B、C 都不做：不把 Question 挂到 Task 上。Task 现在多了 notes（D292），它在界面上怎么呈现，以后在界面上再整理。下面是当时我的看法，留作记录。

**第二轮调研之后我的看法（2026-12-03，没定）。**

- Orca 的「以 Task 为中心」在数据层，那个 Task 是派活的记录，对应我们的 assignment 加那一次的话（见上「两边的 Task 不是一个东西」）。照 C 做，我们的 Task 会变成派活的记录，Tasks 列表跟着派活次数涨，给人看的价值反而下降。C 的理由比原来弱了。
- Orca 给人看的中心在 Bot 那一层的 Item：要用户答的问题（`--ask`、`--option`）、在等什么（Waiting 的原因）、worker 和 PR 的链接都挂在 Item 上，状态现读。用户说的「围绕 task 来的」，更像是这一层的感觉。
- 我们的 Task 经过 D282、D283、D285 到 D287，已经是一件工作从建到验完的单位，正好是 Item 那一层的粒度。挂东西应该挂在它上面，也就是 B：Question、`blocking` 的 Flag 关联到 Task，「卡住」「等你答」由挂着的推出来。
- 先做 A（第 12 期界面上推出来），走查里看用户还觉不觉得散，再决定要不要 B。这是推测，要和用户过。

### Worker 的现状要不要学 `task-update --note`

用户觉得这个设计不错。和我们现在的两样东西比：

- `notify_router` 是一条 entry，送给 Router（下一个 batch），Thread 上留着，有历史。Orca 原来也有这一层（`status` 信），2026-12-01 把它改成了不送达的 note，「送但不叫醒」的中间一层在 Orca 已经没有了。
- Workers 列表上「正在做的那一步」是程序从工具调用里取的，是事实，不是 Worker 自己说的。

照 Orca 做，可以加一个 Worker 自己写的一句现状：只留最新一条，带写的时间，挂在 Worker 上（我们的 Worker 可以没有 Task），显示在 Workers 列表和 session 头部，Router 用 `read` 读 Worker 时看得到，不进 batch。要定的：

1. 它和 `notify_router` 是并存、替代，还是 `notify_router` 改成写它？
2. 它在 Workers 列表第二行的取值顺序里排在哪，和「正在做的那一步」怎么分？
3. 要不要像 Orca 那样，结算（回合结束、做完）之后清空？

**已定（D292 到 D294，2026-12-03，`../tech-design-1.md` 第 22 节）。** 和 Orca 不同：

- note 挂在 **Task** 上，是**只往后加的记录**（用户），每条写着谁、什么时候，不覆盖、不清空。Router 用 `set_task_status` 写的那句现状也并进来，最新的一条就是现状。
- 只有手上有这个 Task 的 Worker 能加（`add_task_note`，程序在调用时查 assignment）。
- 回答上面三问：
  1. 和 `notify_router` 并存，分工写进工具说明：只是进度就写 note。
  2. Workers 列表第二行不改（用户）。
  3. 不清空：只往后加，靠时间先后。
- 不进 Thread，Router 读 Task 时看得到。Worker 的 session 顶部有手上 Task 的小条，带最新一条 note（D294）。

### 决策门的「锁」要不要

第 8 期验收标准 4 看的正是「方案交回之后，Router 没有开始依赖它的工作」，现在靠提示词。走查发现守不住时，「Question 挂一个 Task，答之前这个 Task 不能派」是现成的机制方向（和上面的 B 一起）。守得住就不加（纲领第 1、5 条）。

### 跨天之后 Tasks 的压力

D289 定了 Coordinator 是几天的一次协作，所以只按「几天、几十个 Task」来看。D285 之后 `done` 后的改动也建新 Task，数量比原来多。三处：

1. **`read_status` 里「Tasks 每条一行」**（`foundation/10`），做完的也列。Router 每次读、每份简报都带，没有上限。几十行大约一两千 token。
2. **`advisor` 的简报**：第 10 期已经有预算（`briefBudgetChars` 默认 4 万字符），超出时先把做完和放弃了的 Task 压成一行（`clocks-and-recovery.md`「简报」）。已经处理了。
3. **程序写的 journal**（`04` 末尾第 3 条）：我们有永久的 Thread，`done` 的 Task 带着认可它的 entry，按 D289 不在 Coordinator 上做，留给 long running。

第 1 条已定（D290，用户）：暂时不改。以后要改时，做完的 Task 最多列 10 条，`read_status` 加一个参数取完整的列表，见 `alternatives.md` 第 16 条。第 3 条已定（D291，用户）：Coordinator 不做 journal，留给 long running。
