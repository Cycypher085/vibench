---
created: 2026-12-22
tags:
  - coordinator
  - worker
  - background-task
  - router
---

# Worker 等后台任务太久：按任务计时，让 Worker 拿出证据，没有证据就查

**状态**：定稿，用户已批准（Q304，E:5104）。实施 Task 是 T242（A）、T243（B）、T244（C），依次做，一期（A、B）先上。不进 1.2.6（Q281）。草稿第 1 版的花费判断有误，用户指出缓存一般 1 小时才过期（E:5048），第 2 版按实测改了检查间隔。

前一份相关规划是 [Worker 只剩后台任务时：改显示，并告诉 Router 是哪个任务](2026-12-16-background-wait.md)（已上线）。它定了「不自动停后台任务、不改提醒时间」，这份规划改的正是提醒这一半。

## 决定

用户已定（E:5048）：

- **到点直接问 Worker**（Q301）。系统给 Worker 发一条固定的话，要它逐个任务拿出证据；答复照常到 Router。
- **两期都做，一期先上**（Q302）。一期只做机制，不动设备和协议；二期补数据。
- **做完接着排 #135，KI-129 先不排**（Q303）。脱离的子进程这次只在 Worker 的提示词里加一句，并把现状写清楚。

用户已批准（Q304，E:5104）：

1. **检查的时间**（第 2 版改的）。第一次在最老的后台任务跑满 20 分钟时，之后每 30 分钟一次（任务跑满 50、80、110 分钟…）。第 1 版是间隔加倍（20、60、140 分钟），理由是每次检查都要重读全部上下文，这个理由不成立，见下面「花费核对」。间隔取多少是「发现得早」和「打扰少」之间的取舍，20 到 40 分钟花费都差不多，只要明显短于缓存的 60 分钟。可在 Server 配置里改，不做设置界面。
2. **旧提醒退场**。Worker 只剩后台任务时，现在的「12 分钟没有输出」和「回合结束 60 分钟」两条提醒不再发给 Router，由新的检查代替。回合进行中的停滞提醒不变。

机械的改动（系统记录的新种类、接口和文档同步）不在上面列。

### 花费核对

第 1 版写「隔了 20 分钟缓存多半已过期，这一回合要重读全部上下文」，是错的。核对当天 release-ci-probe 那条会话（Opus 5.6）的 257 次调用：

- 写进缓存的 130 万 token 全部是 1 小时的，5 分钟的是 0。会话上记录的缓存寿命（`cacheTtlMinutes`）也是 60。
- 停了 21 分钟之后的那次调用（17:52 回答用户）：读缓存 208,849，新写 920。缓存还在。
- 停了 69 分钟之后的那次调用（16:25）：读缓存 15,719，重写 314,291。缓存过期了。
- 17:52 那个回合就是一次真实的「检查」：4 次调用，共读缓存 85 万、写 1.4 万。

按 API 的价格比例估（Opus 5.6 读缓存是输入价的 0.05 倍，写 1 小时缓存是 2 倍；读一次还会把缓存的 60 分钟重新计起）：

| 情况 | 折合输入 token |
|---|---|
| 缓存还在时检查一次（17:52 那个回合） | 约 7 万 |
| 缓存过期后做同样的检查 | 约 48 万 |

由此改了两点：

- **间隔不能加倍。** 加倍到第三次时离上一次 80 分钟，正好落在缓存过期之后，反而最贵。固定间隔并且短于 60 分钟，每次检查都是读缓存。
- **检查顺带把缓存续上了。** 没有检查时，Worker 等超过一小时，任务结束后它醒来的第一次调用就要重写全部上下文（当天 16:25 那次重写了 31 万）。那一次重写折合约 63 万。每 30 分钟检查一次，这笔重写就省掉了：等两小时是 4 次检查，约 28 万，比不检查还少。等到四个半小时以上（9 次检查）才会反过来。这里没有算 Router 每次被答复叫醒的花费。

这是按价格比例算的，只有一条会话的实测，没有对着账单或额度核过。观测到缓存只有 5 分钟的会话每次检查都要重写，对它们间隔仍用加倍。

## PRD

### 背景

2026-12-22，Worker release-ci-probe 等 GitHub 上的 macOS 15 单测。这组测试正常约 5 分钟，那天在第 106 个文件后卡死，一直跑到 60 分钟上限。用户 17:52 来问，才有人去查。时间线（北京时间）：

| 时间 | 发生了什么 |
|---|---|
| 16:56 | GitHub 上测试这一步开始 |
| 17:08 | 系统提醒 Router：12 分钟没有输出，只剩后台任务。Router 答「没有卡住」 |
| 17:11 | Worker 换了一个等待脚本（之后提醒里的「已运行时间」从这里算） |
| 17:24 | 系统第二次提醒，内容同上。Router 答「没有卡住」 |
| 17:30 | Worker 汇报「单测已跑约 35 分钟，上限 60 分钟」，没有和正常的 5 分钟比 |
| 17:42 | 系统第三次提醒，写任务已运行 31 分钟（测试实际已跑 46 分钟）。Router 答「没有卡住的迹象」，自己设了 30 分钟后的提醒 |
| 17:52 | 用户来问。Router 让 Worker 查，Worker 一查就发现不对 |
| 17:56 | 测试到 60 分钟上限被停 |

调查的结论：

1. **提醒其实发了三次，三次都没用。** 每次都是「12 分钟没有输出、第 1 次」。系统计的是 Worker 多久没动静，Worker 每开一个回合（回别的 Worker 的消息、收到任务结束的通知）就从头计，次数也归 1。它从不看某个后台任务已经跑了多久。「回合结束 60 分钟」那条线同理，Worker 一小时内动过一次就永远到不了。
2. **提醒里没有能判断正不正常的东西。** 只有任务描述和已运行时间。系统不知道这件事正常要多久，「已运行时间」也只是本机等待脚本的年龄，不是被等的那件事的年龄。
3. **Router 的提示词偏向继续等。** 里面写着「长命令可以没有输出，一次提醒不是归档的理由」，没有要求拿证据。
4. **Worker 问对了就能查出来。** 17:52 被问到时它立刻比出了 56 分钟对 5 分钟。它有上下文，也有工具，缺的是有人在合适的时候问。
5. **「任务正常」有三层，系统只看得到前两层。** 进程活着；有输出；被等的那件事在推进。今天前两层都算正常（脚本活着，每 30 秒查一次），出问题的是第三层，只有 agent 去查才知道。所以关键是到点强制做一次带证据的检查，进程数据只是辅助。
6. **有数据没用上。** Claude 给每个后台任务写一个输出文件，今天那个等待脚本直到结束才写了 223 字节。也就是说「启动以来没有任何输出」这句话本来可以告诉 Router。任务的类型、启动它的命令，设备上也都有。
7. **Codex 和 Antigravity 的 Worker 没有后台任务这个概念**，任务数永远是 0。Codex 的长命令会让回合一直不结束，走现有的回合内停滞提醒，可以打断。Antigravity 的常驻命令（`IsDaemon`）会活过回合，系统看不见。
8. **脱离的子进程系统完全看不见**（KI-129）。Claude 用 `&`、`nohup`、`setsid` 起的命令，shell 一退出就被 1 号进程收养，后台任务数是 0，Worker 显示为空闲，结束会话也收不掉。Worker 手上有 Task 时，空闲提醒又不发给 Router（D65），所以这种等待没有任何人会看。

### 目标

- 后台任务跑得久了，一定有人拿着证据看一眼，不靠用户来问。
- Router 看到的是「正常要多久、已经多久、最近的进展是什么」，不是一句「没有输出」。
- 说不出证据的等待会被查下去：先由原来的 Worker 查，它查不了就另开一个 Worker 查。

按今天的情况推演：等待脚本 17:11 启动，17:31 跑满 20 分钟，Worker 收到检查，按今天 17:52 的反应它当场就会发现。比用户来问早 21 分钟，但测试那时已经跑了 35 分钟。要更早，靠的是下面第 3 点 Worker 自己给等待设时限。

### 功能与交互

**1. 等待检查（系统 → Worker）**

- 对象：Claude 的 Worker，回合已结束，还有后台任务在跑。用户接管中的 Worker 不检查。
- 时间：最老的那个后台任务跑满 20 分钟时第一次，之后每 30 分钟一次。只在回合之间发，Worker 正在回合里就等它结束。缓存只有 5 分钟的会话改用加倍（20、60、140 分钟）。
- 做什么：系统给 Worker 发一条固定的英文短消息，列出各个后台任务和已运行时间，要求它现在逐个去看，并在答复里写明四件事：在等什么；这件事正常要多久、已经多久；它还在推进的证据（最新的输出、日志或状态，带时间）；打算等到什么时候。拿不出进展的证据，就现在查原因并处理，不要继续等。
- 这条消息在 Worker 的会话里标明是系统代发的。Thread 上记一行「已让 X 检查后台任务（第 N 次，最老的已运行 M 分钟）」。这行不单独叫醒 Router，随 Worker 的答复一起给它，Router 由此知道这是第几次检查。
- Worker 的答复和平常的回合答复一样到 Router。

**2. Router 怎么判断（提示词）**

- 答复里有进展的证据，而且没超过它自己说的正常时长：继续等，对用户只说一行。
- 没有证据、已经超过正常时长，或者同一个等待第二次检查仍拿不出新证据：要查下去。原 Worker 能查就让它查；它不答、答非所问或自己就是问题所在，另开一个只读的 Worker 去查，把任务的命令、输出文件、会话信息交给它。查清之前这件事要写进给用户的回复。
- Worker 说了等到几点，Router 用自己的提醒在那个时间再看。
- 不自动停后台任务，停不停仍由 Worker 或 Router 决定。

**3. Worker 自己给等待设时限（提示词，用户补充的那条）**

release-ci-probe 事后的做法是：测试分组，每组限时，卡住时记录现场，整个任务超过 25 分钟就提醒自己。把其中通用的部分写进所有 Worker 的提示词，两三句话：

- 把东西放到后台等之前，先想它正常要多久；让等待在略超过这个时间时自己结束并报告，不要一路等到外层上限。
- 等待期间让它输出进展。结束回合时写明在等什么、正常多久、什么时候再看。
- 要等结果的东西不要用 `&`、`nohup`、`setsid` 起：那样没有人会叫醒你，Vibench 也看不见它。

**4. 旧提醒**

Worker 只剩后台任务时，不再给 Router 发「12 分钟没有输出」和「回合结束 60 分钟」。回合进行中的两条提醒不变。Codex、Antigravity 的 Worker 行为不变。

**5. 界面**

Workers 栏、会话头部和手机标签照旧写「等后台任务 · N 分钟」。变琥珀色的条件从「回合结束超过 60 分钟」改成「最老的后台任务超过检查时间（20 分钟）」。变色后的 N 改成最老的任务跑了多久：Worker 每答复一次检查就结束一个回合，照旧从回合结束算会一直归零（T243 真实走查发现）。不加新的显示。

**6. 给 Router 和排查者的数据（二期）**

在检查消息之外，Router 读 Worker 时每个后台任务多两行，Worker 多一行进程（下面的命令、路径和数字是示意）：

```
Background tasks: 1
- Wait for the unit tests on macOS 15 · running for 31 minutes (since …)
  Command: ./wait-for-run.sh <运行 ID> …
  Output: none since start · /private/tmp/…/tasks/<任务 ID>.output
Process: pid 12345 · 5 processes · CPU 0.3% · memory 512 MB (sampled 12 seconds ago)
```

- 命令取第一行，最多 200 字符。输出写「最后一次在几分钟前」或「启动以来没有」。
- 接管期间和可能提到私聊附件时，命令和描述一样省略。
- 另开的 Worker 拿着输出文件的路径和进程号，就能用自己的工具接着查。

### 不做的事

- 不自动停掉 Worker 的后台任务。
- 不让 Worker 用工具登记「预计多久」，也不在界面上画进度。预计时间写在答复里就够了。
- 不处理脱离的子进程（KI-129，用户定先不排），不做 #135 的定期自检（用户定这份做完接着排）。
- 不改 Issue 会话，不改 Codex、Antigravity 的 Worker。
- 不做查看进程的页面或命令行。

### 验收标准

1. Worker 回合结束、后台任务跑满 20 分钟：Worker 收到检查消息，消息里列出任务和时间，会话里标明系统代发；Thread 上有一行记录；Router 没有因为这行记录被单独叫醒。
2. Worker 答复后 Router 收到答复；任务继续跑到 50 分钟时第二次检查，消息里写明是第 2 次。缓存寿命是 5 分钟的会话，第二次在 60 分钟。
3. 中途 Worker 自己开过回合，检查的时间和次数不受影响。
4. 最老的任务结束、还有别的任务：剩下最老的那个如果上一次检查时已经在跑，沿用原来的下一次时间和次数；否则按它自己的开始时间从第 1 次算。
5. Worker 在回合中、被用户接管、设备离线、在等额度：不发检查；条件解除后仍满足就补发。
6. 只剩后台任务的 Worker，Router 不再收到「12 分钟没有输出」和「回合结束 60 分钟」；回合进行中的仍收到。
7. Codex、Antigravity 的 Worker 行为不变。
8. 界面：最老的任务过 20 分钟后时间变琥珀色，写的是它跑了多久，答复检查后不归零。
9. 二期：Router 读 Worker 时看到每个任务的命令、输出情况和会话的进程行；输出文件没找到时写「unknown」，不报错；隐私规则下不泄露命令。

## Tech Design

### 方案

在 Coordinator 包的时钟里加一条按后台任务年龄计的线。到点时由工作层给 Worker 的会话送一条代发消息，同时在 Thread 上记一条不叫醒 Router 的系统记录。Router 的判断规则和 Worker 的等待习惯写进提示词。二期让设备把任务的命令和输出文件情况放进已有的任务详情里同步上来，进程数据用设备已经每 30 秒上报的那份。

关键决策：

1. **按任务年龄计，不按 Worker 的动静计。** 现在的 key 是 `silent:<会话>:<最后动静>`，Worker 一动就换。新的线看最老任务的开始时间，Worker 开多少个回合都不变。是不是同一次等待，看这个开始时间是否早于上一次检查：早于就接着算次数，晚于就从第 1 次算（实施时改的，原来写「key 用最老任务的任务 ID」。只按 ID 会对刚问过的并行任务马上再问一遍，Router 也会少算一轮）。否决「连续有后台任务的时长」：常驻的开发服务器会让它永远不结束，也说不清在等哪一个。
2. **先问 Worker，再到 Router。** Worker 有上下文和工具，今天证明问对了就能查出来。Router 第一次被叫醒时就有证据。否决「只提醒 Router」：多一轮往返，而且今天三次都判断错。否决「系统自己判断卡没卡」：第三层证据系统拿不到。
3. **给 Router 的系统记录只写事实**（`kb/docs/agent-messages.md`「时钟的系统记录」），怎么判断写在系统提示词里。给 Worker 的那条是代发消息，和 Issue 会话的 `background_timeout` 同类，可以提要求。
4. **固定间隔，短于缓存寿命。** 第 k 次检查在任务跑满 `waitCheckMs + (k − 1) × waitRepeatMs` 时（20、50、80 分钟…）。中间被挡住（长回合、接管、离线、等额度）而错过的只补一次，下一次从实际发出的时刻算。会话观测到的缓存寿命（`contextUsage.cacheTtlMinutes`）不大于 `waitRepeatMs` 时，这条会话改用加倍：`waitCheckMs × (2^k − 1)`，上限沿用 `backoffCapMs`。否决一律加倍：第三次起每次都落在缓存过期之后，见「花费核对」。
5. **没答复不另做机制。** 检查消息送不到走现有的送达失败；Worker 开了回合不动走现有的回合内停滞提醒。
6. **二期的输出时间由设备自己看文件。** 输出文件路径在 Bash 结果里已有（`tool_use_result.backgroundOutputPath`，或结果文字里的 `Output is being written to:`）。会话包在设备的定时检查里看文件的大小和修改时间，写进任务详情。否决「Server 到点再用 `fs.stat` 去问」：时钟在事务里同步执行，等不了设备的答复。
7. **进程行用 `monitor.state` 已有的数据**（进程数、CPU、内存、组长是否活着），Server 内存里就有最新一份，不加协议命令。

### 数据变动

一期（只有 Server 的库）：

- Worker 行加两列：`wait_checked_at`（上一次检查发出的时间）、`wait_count`（这次等待里的第几次）。旧行为空和 0。下一次的时间由这两列现算，不存（实施时改的，原来是三列）。改表前读 `apps/server/AGENTS.md`「迁移」。
- 配置 `waitCheckMs`（第一次，默认 20 分钟）和 `waitRepeatMs`（之后的间隔，默认 30 分钟），和 `stallSilentMs` 放在一起。

二期：

- 任务详情（`BackgroundTaskDetail`，设备库和 Server 副本各一列 JSON）加可选字段：`taskType`、`command`、`outputPath`、`outputAt`、`outputBytes`。旧记录没有这些字段，照原样显示。不加列，不用迁移。

### 接口变动

一期：

- 系统记录新种类 `worker_wait_check`：`{ worker, session, count, oldestSince, tasks, backgroundTaskDetails }`，`expects: 'info'`（不叫醒 Router，随下一批一起给它；实施时确认 `info` 确实不叫醒，否则改用别的办法把次数带给 Router）。`packages/http` 的 Thread 事件联合类型加一项，`API_VERSION` 加一并记录指纹。
- 代发消息的新 `origin`：`coordinator_wait_check`。
- `packages/prompts` 新文字：给 Worker 的检查消息、Thread 记录的那一行、Router 系统提示词里的判断规则（替换「A long command can run without output…」附近关于后台任务的句子）、Worker 系统提示词里的等待习惯（接在 `add_task_note` 那句后面）。

二期：

- `PROTOCOL_VERSION` 加一（任务详情加字段），先改 fixtures。
- `packages/http` 的 `WorkerBackgroundTask` 加同样的可选字段，`API_VERSION` 加一。进程只在 Coordinator 包里读，不进 HTTP：HTTP 上 Worker 只在全貌的 `workerStates` 里，那部分按摘要决定要不要重传，而采样每 30 秒变一次，页面又不显示它（T244 实施时改）。
- Coordinator 包的 host 加一个读「某条会话的进程采样」的方法，Server 用 `domain/monitor.ts` 的内存数据实现。

版本号以实施时 master 上的为准。

### 风险与待定

- **任务年龄不等于被等的事的年龄。** Worker 每 15 分钟换一个等待脚本，年龄就一直到不了 20 分钟。今天 17:11 就换过一次。靠 Worker 提示词里的时限习惯补，不为它加机制。
- **检查的花费。** 见「花费核对」。那里的数是按 API 价格比例估的，只有一条会话的实测。实施后看真实的检查回合，花费明显高于估计就把 `waitRepeatMs` 调长，但要保持短于缓存寿命。
- **缓存寿命是观测值。** 还没观测到时会话包按 60 分钟给（`packages/sessions/src/store.ts`），检查沿用这个默认。
- **Worker 可能照样答「一切正常」。** 检查消息要求的是带时间的证据，Router 的规则是没有证据就不算。提示词改完要用今天的 Thread 片段做一次对照，看 Router 的反应。
- **输出文件路径是 Claude Code 的内部约定**，2.1.332 的录制里没有 `backgroundOutputPath`。二期开工先实测当前版本，把依赖写进 `kb/docs/claude-code-behavior.md`（已测 2.1.354，见 D8：主线程两处都有，子 agent 起的命令只有结果文字里有）。子 agent 任务的输出文件是指向它记录文件的链接，不能当输出看，只对 `local_bash` 任务读。
- **没验证的**：Codex 的命令在回合正常结束后会不会留着；Antigravity 的常驻命令有多常见。两者这次都不处理。
- **推测**：以后可以让一个便宜的小模型会话拿着命令、输出尾部和进程数据做检查，不必叫醒上下文很大的 Worker。它不知道「正常要多久」，所以这次不做。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- 时钟：`packages/coordinator/src/clocks/index.ts` 每 5 秒一轮，顺序是提醒、停滞、空闲、提问、静默。`clocks/stall.ts` 的 `stallClock` 对每个活跃 Worker 读 `workers/stall.ts` 的 `workerStall`，两条线各有 key、次数、下次时间，写系统记录 `worker_stalled`（`expects: 'act'`）。
- 停滞的规则在 `workers/stall.ts` 的 `stallOf`：`silent` 从 `lastActivityAt`（输出、收下话、回合开始、回合结束四个时间里最晚的）算 12 分钟；`turn` 从回合开始算 60 分钟，只剩后台任务时从回合结束算。默认值在 `host.ts` 的 `DEFAULTS`（`stallSilentMs`、`stallTurnMs`、`backoffCapMs` 24 小时）。
- 任务详情：`packages/sessions/src/tasks.ts` 从 `background_tasks_changed` 取列表，`task_started` 只用来补描述、开始时间和是否超时转入。`task_type`、`tool_use_id` 对应的命令、`task_notification.output_file`、`tool_use_result.backgroundOutputPath` 都没用。Coordinator 的会话没有 `policy.tasks`，后台任务只观察不停。
- 文字：`packages/prompts/src/coordinator/clocks.ts` 的 `workerStalledText`，`background.ts` 的 `backgroundLines`，`router.ts` 的系统提示词，`worker.ts` 的 Worker 提示词。
- 给 Worker 送话：`packages/coordinator/src/workers/sessions.ts` 的 `sendToWorker(ctx, tx, id, name, text, { origin })`，Worker 之间的消息（`tools/work-tools.ts`）就是这样送的。时钟自己不碰会话（`test/boundaries.test.ts`），要经工作层。
- 进程：Dispatcher 的 `ProcessMonitor` 每 30 秒采样登记的进程组，经 `monitor.state` 上报每组的进程数、CPU、内存、组长命令（`packages/protocol/src/monitor.ts`）。Server 在 `apps/server/src/domain/monitor.ts` 留着最新一份。成员清单算出来又丢掉了。没有按需查询的命令，`session:inspect` 和 `coordinator:inspect` 不显示进程。
- 界面：`apps/web/src/lib/coordinator-work.ts` 的 `backgroundWait` 现算「等后台任务」和是否超过 60 分钟。
- 脱离的子进程：`kb/known-issues.md` KI-129，实测在 `kb/notes/2026-12-14-agent-stop-processes.md`。2026-12-22 在本机重做了一次：会话环境里有 `VIBENCH_SESSION`，双重 fork 加 `setsid` 之后，node 和 pyenv 的 python 进程用 `ps eww` 读得到这个变量，`/bin/sleep` 读不到。

### 逻辑变动

一期：

- `packages/coordinator`
  - `workers/stall.ts`：`workerStall` 的读数加 `wait`（最老任务的开始时间、任务列表、会话的缓存寿命）。新函数 `waitCheckOf`（纯函数）：给出现在该不该检查、是第几次。
  - 新文件 `clocks/wait.ts`：`waitClock`，排在 `stall` 之后。条件是 Claude 的会话、`backgroundOnly`、未被接管、会话看得见（沿用 `unseen` 的判断）。到点时经工作层送话，写 `worker_wait_check` 记录，更新两列。送不出去不记次数，下一轮再试。
  - `clocks/stall.ts` 不用改：读数里有 `wait` 时两道线都读成 `none`，不写 `worker_stalled`，计数照旧清理。
  - `workers/switch.ts`、`composer/brief.ts`：会话丢了换新会话时，没送到的检查不带过去，简报也不列（那些任务已经跟着旧进程没了）。
  - `schema.ts`、`store.ts`、`types.ts`、`context.ts`、`host.ts`：两列、`setWorkerWait`、记录类型、`waitCheckMs`、`waitRepeatMs`。
  - `clocks/quiet.ts` 不用改：Worker 在工作就算有人拿着球。
- `packages/prompts`：上面「接口变动」列的四处文字。检查消息的草稿：

  ```
  Your background tasks have been running a while (check {count}):
  - {description} · running for {duration}
  Look at each one now. In your reply, state what it waits for, how long that normally takes and how long it has taken, the evidence that it is still progressing (latest output, log or status, with its time), and when you will look again. If you cannot show progress, find out why and deal with it now instead of waiting.
  ```
- `packages/http`、`apps/server`：事件类型、`origin`、配置项、迁移、`api-contract.ts`。
- `apps/web`：`lib/coordinator-thread.ts` 加一句「已让 X 检查后台任务（第 N 次，最老的已运行 M 分钟）」；琥珀色条件由 Server 判断：`stalled` 的 `turn` 改成「最老的任务过了 `waitCheckMs`」，页面照读，不写死 20 分钟；故事数据同步。
- 文档：`kb/docs/glossary.md`（「停滞」「等后台任务」，新增「等待检查」）、`kb/docs/agent-messages.md`（代发消息表、时钟记录表）、`kb/docs/coordinator/foundation/12-sessions-clock-faults.md`、`kb/docs/server-api.md`、`kb/docs/verification-steps.md`「Coordinator 的时钟（10b）」加一步。

二期：

- `packages/sessions`：`tasks.ts` 组任务详情时带上 `task_type`；用 `task_started.tool_use_id` 找到 Bash 调用，取命令第一行和输出路径；设备的定时检查里对 `local_bash` 任务看输出文件，大小或时间变了才更新，每个任务最多每分钟写一次。进程结束时清空。
- `packages/protocol`：fixtures、版本号和 `pnpm gen:schema`。任务详情没有单独的 zod 定义（会话行按设备库的列整行传），不用改定义。
- `packages/coordinator`、`packages/prompts`：`backgroundLines` 多两行，`read <Worker>` 加进程行，检查消息里带「启动以来没有输出」。
- `apps/server`：host 的进程采样读取。
- 文档：`kb/docs/claude-code-behavior.md` D 节加输出文件的行为，`kb/docs/dispatcher-protocol.md`。

### 实施步骤

三个 Task 依次做（都要动 `packages/prompts/src/coordinator/` 和接口版本，不并行）。A、B 是一期，C 是二期。范围、独占路径和完成标准以各 Task 的内容为准。

- [x] **A 提示词（T242）**：Router 按证据判断、Worker 给等待设时限。只改 `packages/prompts` 和 `agent-messages.md`，不依赖别的。文字在没有 B 时也要成立。
- [x] **B 等待检查（T243）**：时钟、代发消息、系统记录、旧提醒退场、界面颜色、文档。依赖 T242。
- [x] **C 数据（T244）**：任务的命令和输出情况、进程行。依赖 T243。

共用路径归属：

- `packages/prompts/src/coordinator/router.ts`、`worker.ts` 归 A。B 只在 A 写好的那段后面加一句检查记录的说明。
- `clocks.ts` 和检查消息归 B。C 只在检查消息里加「启动以来没有输出」一处。
- `background.ts` 归 C；B 只调用它，不改输出。
- `packages/coordinator/src/workers/stall.ts`：`waitCheckOf` 归 B，`visibleBackground` 归 C。
- `API_VERSION` 由 B、C 各加一次，`PROTOCOL_VERSION` 只有 C 加。Server 的迁移只有 B 有。

三个 Task 都不进 1.2.6，只合本地 master、不推送；1.2.6 发完之前不重启、不升级开发主机上的 Vibench（D39），走查只用 `pnpm stack`。上线另行安排：一期要重启 live 的 Server，二期还要一起升级 Dispatcher。

### 测试与验证

- `waitCheckOf` 是「对任意输入都成立」的规则：几个例子加一个固定种子的 property test（任意的任务开始时间、回合起止、时钟轮次下，同一个任务第 k 次检查只发一次，且不早于 `waitCheckMs + (k − 1) × waitRepeatMs`；Worker 的回合不改变次数；缓存寿命 60 分钟时相邻两次检查的间隔恒小于 60 分钟）。缓存寿命 5 分钟走加倍，另写例子。和时间有关的都用假时钟。
- 用今天的事件顺序做一个用例：17:08、17:24、17:42 三个时刻不再产生 `worker_stalled`，17:31 产生一次检查。
- 验收标准 1 到 8 各有 Coordinator 包的测试（`packages/coordinator/test/stall.test.ts` 旁边新开 `wait.test.ts`），两种 Router 实现都跑（`test/both.test.ts` 的约定）。
- 提示词：`packages/prompts` 的快照测试；另用今天 E:4916 前后的 Thread 片段配新的系统提示词，人工看一次 Router 的答复是否要证据。
- 二期：输出路径的解析用真实录制做素材（`packages/sessions/test/fixtures/claude-tasks.json`）；任意事件顺序下详情列表长度仍等于任务数（已有的 property test 扩一下）。
- 对着真实的 claude（`pnpm stack`，Sonnet，把 `waitCheckMs` 调到 1 分钟）：让 Worker 用后台任务跑 `sleep 600` 后结束回合，核对 Worker 收到的消息、它的答复、Router 收到的内容和页面颜色；再让它跑一个持续打印的命令，核对二期的输出时间。按 `kb/docs/verification-steps.md`「Coordinator 的时钟（10b）」的写法补一步「X2b 等待检查」。
- 收尾：`pnpm test:remote unit --changed`、`pnpm typecheck`，B 和 C 加 `pnpm test:remote stories`；按 `kb/docs/reliability-checklist.md` 对一遍。
- 上线要重启 live 的 Server，C 还要一起升级 Dispatcher，按 `kb/docs/deployment.md` 走，先问用户。
