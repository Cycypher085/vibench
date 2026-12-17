---
created: 2026-12-02
tags:
  - coordinator
  - research
  - orca
---

# 01 Worker 怎么让协调者知道它做完了

问题：一个 Worker 做完了、卡住了或者出了事，协调者怎么知道，怎么保证不漏。

一句话的区别：**Orca 要 worker 主动报（`worker_done`），程序在旁边看着，没报就替它报；我们不靠 Worker 报，回合结束本身就是报告。**

## Orca 怎么做

### 三层保证

1. **worker 自己报**：做完发一次 `worker_done`。靠 preamble 要求，命令的回执再说一遍下一步。
2. **程序兜底**：Orca 观察 worker 的回合结束、进程退出、停在提示框上。没收到报告，就替它往协调者的邮箱写一封 `escalation`（高优先级），唤醒协调者。代码在 `ORCH/workers/turn-stops/`，约 40 个文件。
3. **协调者查证**：被唤醒后用 `worker-list`、`worker-show` 看状态。指南要求「Silence, a timeout, or `unverifiable` liveness alone never proves exit or authorizes autonomous recovery」。

兜底只通知协调者，**不催 worker**：没有「回合结束了没报，就往 worker 里打字让它补发」的代码。要不要催由协调者定。

### 什么会唤醒协调者

| 来自 worker 的 | 唤醒？ |
|---|---|
| `worker_done` | 唤醒。先校验、结算，事务提交之后才唤醒；被拒绝的也唤醒，让协调者看到拒绝 |
| `escalation`（worker 自己说卡住了，或 Orca 代发的兜底） | 唤醒 |
| `ask`（问协调者） | 唤醒；协调者 `reply` 之后反过来唤醒 worker |
| `send --type status` 给自己的协调者 | **不唤醒**，转成 Task 上的进度 note（见 `03-task.md`）。2026-12-01 的提交改的；preamble 里还留着旧句子「Any send between you and it wakes it, status included」，和代码不一致 |
| `task-update --note` | 不唤醒 |
| **回合结束本身** | **不直接唤醒**，但触发兜底的判断（下面） |

### `worker_done` 的契约

```
orca orchestration send --from <worker> --type worker_done --subject "<short status>" --body "<3-sentence summary: what you did, what you found, what's left>" --task-id <T> --dispatch-id <D> --outcome succeeded
```

- 可选 `--files-modified`、`--report-path`。`--outcome failed` 只表示做不下去（比如没有仓库权限）；做完了、结果不好（测试找到了 bug）也是 `succeeded`，问题写在正文里。
- **校验**：task-id 和 dispatch-id 要对上；必须来自派发时的那个 pane、那个进程（「payload knowledge alone grants no authority」）；worker 正在被停止时拒绝。
- **结算**：一个事务里 Dispatch 和 Task 变成 `completed` 或 `failed`，结果的 JSON 写进 Task 的 `result`，撤销这次派发的能力令牌。同样的结果重复发是幂等的；结算之后发不同的结果被拒绝。
- **回执**：`next: "Recorded. End your turn."`。
- 一个 worker 可以接着收到新的活（follow-up），那是新的 Task 和 Dispatch，用新的 ID 报。

### 兜底：回合结束了却没报

worker 的回合结束（终端型看 hook，Chat 型看会话事件，都等 1.5 秒的静默），Orca 判断这是不是**有意的停下**（`isDeliberateRest`）。有意的不报：

- 正在 `check --wait` 等信；
- 这一回合问了问题、在等回答；
- 这一回合已经给协调者发过要它处理的信（`question`、`escalation`、`worker_done` 等，`status` 不算）；
- 还有没结束的下级 worker；
- 回合结束了、它起的后台任务还在跑。

不是有意的，就代发一封 `escalation`，原文（`turn-stops/worker-turn-stop-wording.ts`）：

```
Worker <from> ended its turn without sending worker_done for task "<title>" (<taskId>).
The Dispatch is still open. Answer it with your Orca CLI's `orchestration send --to dispatch:<dispatchId> --subject "<topic>" --body "<guidance>"`, retry it, or stop the worker.
If it is idle on purpose, leave it: its later idle turns are not reported until you write to it.
Last output:
<worker 最后的输出，末尾最多 2000 字符>
Full output: orchestration worker-read --dispatch <dispatchId>
```

**协调者每写一次信，最多报一次**：报告时程序记下 worker 已经取走了几封协调者的信（`reportedMailCount`）；之后又有没报告的回合，这个数没变就只记下、不发（`ORCH/workers/turn-stops/worker-presence-report.ts` 的 `reconcileWorkerReport`，终端型、Chat 型都走它）。用户直接打给 worker 的话不经邮箱，不算进这个数。

其余几种兜底，各有固定的主题和下一步：

| 情况 | 主题 | 下一步（摘要） |
|---|---|---|
| 进程退出 | Worker exited without reporting | Dispatch 记失败，Task 回到 `ready`；「Start it again with … `worker-start --task <id> --retry-of <dispatch>` …, or tell the user.」同一条重试链失败 3 次就熔断：「Tell the user.」 |
| `lost`（进程下落不明） | Worker lost without reporting | 先 `worker-show` 查，原来的进程可能还在跑；不确定时不准重试 |
| 停在要人回答的提示框上 | Worker is waiting on a prompt | 「A message does not answer it: a person must, where the worker runs.」 |
| 任务打进去了却没看到回合开始 | Worker's brief may not have been submitted | 提示用 `terminal send --enter` 补一个回车，或停掉重试 |
| 撞了额度 | Worker hit its usage limit | 写明几点自动继续；过点还停着就换一个 Agent 重试 |
| 回合结束了只剩后台任务 | Worker is still waiting on its background task | 先读输出，或者停掉 |

### 做完之后

- 结算之后，用户在 worker 的 tab 里直接和它说话、它之后的回合，**都不报给协调者**：程序找不到它的活跃 Dispatch 了。
- preamble 让它把用户的话当成新的工作：「A direct instruction from the user takes precedence over this idle rule: it is new work, so do it without the settled task or Dispatch IDs. Never refuse a direct user request because you were a worker.」
- **结算之前**用户插话，Orca 认不出是人说的。第一个没报告的回合照样代发「ended its turn without sending worker_done」，「Last output」是它回给用户的话；之后用户再怎么谈，协调者没给它写信就不再报（上面的去重）。协调者照着那封 escalation 给它写了一句（追问、指导），下一个没报告的回合又会报一次。escalation 的下一步里写着「retry it, or stop the worker」，协调者不知道有人在和它谈，可能把它停掉。

### 提示词怎么写

worker 的首条消息是一句引导语，加 preamble，加 `=== TASK ===` 和任务内容（`ORCH/workers/launch/worker-dispatch-preamble.ts`）。引导语是 `Please carry out this task from my Orca coordinator by following the brief I pasted below.`，源码注释：Claude 只在用户的话明确要求时才照粘贴进来的 brief 做，裸的 `pasted_content` 被拒过（STA-8200）。

preamble 里和汇报有关的部分（原文）：

```
The coordinator cannot see this <chat|terminal>. Reach it with the `orca orchestration` commands
below: ask, report a blocker, and finish with one worker_done; it needs no progress mail unless
the task asks. […] your progress goes in task-update --note, which never wakes. When you answer
agent mail, answer once and only what it asks; never send acknowledgements or thanks; write plain
sentences with normal spacing.
Do only this task, yourself: no subagents or helper workers unless the task asks.

=== CLI COMMANDS ===
  # Ask the coordinator, then end your turn; Orca wakes you with the answer.
  # Never use a local question prompt such as AskUserQuestion; the
  # coordinator cannot see or answer it.
  orca orchestration ask --from <worker> --question "<your question>"

  # Blocked, and the coordinator must act before you can continue:
  orca orchestration send --from <worker> --type escalation --subject "Blocked: <reason>" --body "<details>" --task-id <T> --dispatch-id <D>

  # Finish: send exactly once. --body is three sentences: what you did, what
  # you found, what is left. --outcome failed means only that you could not
  # finish (e.g. no access to the repo). Finished work is succeeded even when
  # results are bad (e.g. tests found bugs); list the problems in --body.
  # Add --files-modified or --report-path only with real values. You are
  # done when it confirms; if it fails, follow the recovery it prints.
  orca orchestration send --from <worker> --type worker_done --subject "<short status>" --body "<3-sentence summary …>" --task-id <T> --dispatch-id <D> --outcome succeeded

=== AFTER YOU SEND worker_done ===
worker_done ends your turn for this task: return to an idle prompt. Do NOT
start other work, do NOT run a sleep/poll loop, and do NOT keep calling
`orca orchestration check`.
```

几处写法值得注意：规则写在它管的那条命令旁边（源码注释「Place behavior rules beside CLI examples, where agent readers use them」）；命令是可以照抄的完整一行，ID 已经填好；`succeeded` 和 `failed` 的界线写得很死，免得 worker 把「测试失败」报成「任务失败」。

协调者指南里对应的几句（`skill-guides/orchestration.md`）：「Start independent workers at the same time … Then **end your turn**. "Report back" and "tell me when it's done" still mean end your turn; Orca wakes you and you report then.」「A `worker_done` settles its Task; never mark a reported failure completed.」「An `escalation` with `stopReason` means the worker stopped without `worker_done` …」

## 我们怎么做

### 回合结束就是报告

- Worker 的回合正常结束，会话包从 harness 认出来（claude 的 `result`、codex 的 `turn/completed`），先落进 outbox，和认出它的原始事件在同一个事务里（K20），再交给 Coordinator。Server 重启也不丢。
- Coordinator 写一条 `worker.turn_end`：它最后的回复原文，加程序附的事实（git、这一回合动过的 Task、交的 Artifact、context 占用、还在跑的后台任务）。这条叫醒 Router（`foundation/11`「到 Worker，再回来」）。
- **不依赖 Worker 记得调什么工具**，也就没有「回合结束了却没报」这回事。代价是每一个正常结束的回合都叫醒 Router，不管它是做完了、做了一半在问问题，还是只回了一句。

例外（`foundation/11`）：

- 被打断的回合是 `info`，不叫醒。
- 引起这个回合的输入全是用户在 Worker 的 session 里说的话：不送给 Router（D246）。规则是「回复回到发起的人那里」。用户点「交回」时，程序让 Worker 写一份总结，那份总结叫醒 Router（D247）。
- 回合中途想让 Router 知道一件事，用 `notify_router`，记成 `worker.message`，不叫醒，随下一个 batch 送到（第 9 期，开关控制）。

### 出了事

进程和会话的事件由会话包报，Coordinator 写成 entry，文字在 `packages/prompts/src/coordinator/worker.ts` 的 `workerEventText`：

| 事件 | 文字（原文） | 叫醒？ |
|---|---|---|
| 没启动起来 | `Startup failed. This session is unusable.` | `act` |
| 进程出错退出 | `The process exited with an error. Send a message to bring it back.` | `act` |
| 恢复失败 | `Recovery failed (<reason>). Send another message to bring it back.` 或 `This session is unusable.` | `act` |
| 恢复了 | `The Worker recovered. Background tasks lost: <n>.` | `info` |
| 在等（额度、设备） | `Waiting since <t>: <wait>.` | `info` |

第 10 期加了：连着失败到线（默认三次）之后，Router 再发话被拒绝，返回让它告诉用户（D281）。停滞、空闲、全局静默由时钟提醒 Router（第 10 期 10b），不由 Worker 报。

### 提示词怎么写

每个 Worker 的会话都追加这一段（`workerAppend`，原文）：

```
Stay within your charter. Consult Status, Tasks, Decisions and Flags as needed. Limit each commit to the paths you changed for your assignment.

End each turn with a self-contained reply in the user's language. State what you did, the result and who needs to do what next. When you need a user decision, include the question, its impact and the options.
```

Router 的系统提示词里和这件事有关的一句：`Each input is a batch of Thread entries tagged with identity, source, time and expectation: reply calls for an answer, act calls for action, and info provides context. Tools return immediately.` 第 8 期正在按 `prd.md` 5.9 写完整的一版。

## 对照

| | Orca | 我们 |
|---|---|---|
| 「做完了」的信号 | worker 调 `worker_done` | 回合正常结束 |
| 靠不靠 Agent 记得 | 靠，另有程序兜底 | 不靠 |
| 协调者收到的内容 | 三句话的总结、成败、改了哪些文件、报告在哪；没报时是最后 2000 字符的输出 | 最后一条回复的原文，加程序附的事实 |
| 中间的回合（问问题、做了一半） | 问问题用 `ask`；不报告的回合，有意的停下不唤醒，否则代发 `escalation` | 每个正常结束的回合都叫醒 |
| 回合中途的进度 | `task-update --note`，不唤醒，只在 worker 列表上看得到，协调者要自己去读 | `notify_router`，不唤醒，随下一个 batch 送到，Thread 上用户看得到 |
| 结算的对象 | Task 和这次尝试（Dispatch），程序按报告改状态 | 没有程序结算；Router 读了回复，自己把 Task 标 `submitted` |
| 用户直接和 worker 谈 | 结算之后不报；结算之前认不出是人说的，报第一次，之后协调者不写信就不再报 | 按输入的来源认（D246），一次都不送；交回时写总结 |
| 进程没了 | Dispatch 失败，Task 回到 `ready`，代发 `escalation`；3 次熔断 | 记一条 `act`；第 10 期加连着失败到线（D281） |
| 不唤醒的消息 | `status` 和 note：协调者不读就看不到 | `info` 和 `worker.message`：攒着，下一个 batch 一起送 |

## 要讨论的：两种模式

用户的倾向（2026-12-02）：做成两种模式。一种是现在的样子；一种像 Orca，让 Worker 明确地用工具报告。下面是设计第二种时要回答的问题，没有定。

**2026-12-03 第二轮：暂不参考 Orca。** 用户只要理清我们现在怎么通知，理完没有要改的（现在的几条路：回合结束、`notify_router`、`add_task_note`、`worker.call`、程序替它说的几种系统事件）。下面的八问留着，第 8 期走查有了叫醒次数的分类再拿出来。`notify_router` 写在 `foundation/11`、`prd.md` 5.2 和 5.9、第 9 期 spec 里，还没实现。

1. **Orca 其实是混合的。** 它的显式报告并不是单独一层：回合结束的观察一直在，只是在「报了」和「有意停下」时不唤醒。照着做，我们的第二种模式是：回合结束照常观察；这一回合调了报告工具，就把报告叫醒 Router；没调，按规则判断要不要叫醒，叫醒时带上最后的回复。差别只在「没报告的回合怎么处理」。
2. **什么样的停下算有意的？** Orca 列了五种。对应到我们：在等 Question 的回答、还有后台任务在跑（现在算 `working`）、这一回合已经 `notify_router` 过（要不要算）、用户在它的 session 里谈（D246 已经处理）。
3. **报告挂在什么上面？** Orca 的报告结算一个 Task 和一次尝试。我们的 Worker 可以没有 Task，可以连着做几件事。报告是对 Router 最近一次发话、对一个 assignment，还是对 Worker 整个 `charter`？这和 `03-task.md` 里「以什么为中心」是同一个问题。（2026-12-03：`charter` 去掉了，D282；派活默认先建 Task，D283。剩下的选项是对最近一次发话，或者对一个 assignment。）
4. **Router 看到的是报告，还是最后的回复？** Orca 的协调者只看到三句话和文件列表，要全文自己去读。我们现在送整条回复（长的按读取者的上限截断）。显式报告时，回复还送不送？
5. **报告由谁结算？** Orca 由程序按 `outcome` 改 Task 的状态。我们的 `submitted`、`done` 是 Router 判断后改的，`done` 还要求认可的人不是做它的那个 Worker（`foundation/09`）。显式报告能不能由程序直接把 Task 改成 `submitted`？
6. **模式按什么选？** 按 Coordinator（新建时在「高级」里选）、按 Worker（`open_worker` 的参数）、还是按 role（比如 `execute` 用显式、`advisor` 用回合结束）？
7. **漏报的兜底不能省。** Orca 有 preamble、回执、程序观察三层。我们做第二种模式，至少要有「回合结束了没报 → 按规则叫醒并带上最后的回复」。不然 Worker 忘了调工具，球就掉了，全局静默的时钟要到几分钟之后才发现。Orca 的去重可以照搬：没报告的回合，自 Router 上次给它发话以来只叫醒一次。它顺带挡住了用户直接谈时的反复叫醒，不用认输入的来源；我们已经按来源认了（D246），两样可以并存。
8. **值不值得。** 第二种模式要解决的是 Router 被叫醒太多次（成本、多跑多错）。先量一下：第 8 期的走查里，有多少次叫醒来自「做了一半」「只回了一句」的回合？第 8 期的验收标准 16 已经在量每个 batch，可以顺带分类。
