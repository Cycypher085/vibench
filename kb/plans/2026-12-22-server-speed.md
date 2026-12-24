---
created: 2026-12-22
tags:
  - performance
  - server
  - coordinator
  - sqlite
---

# 让 Server 更快：不再让一次读取堵住所有人

同一轮的另外两条线是界面（ui-speed-planning）和 agent 调用（agent-speed-planning）。相关 Issue：#84（手机经中转打开有肉眼可见的延迟）、#137 的候选「内容没变时少发推送」。测量脚本和读数在主仓库的 `tmp/2026-12-22-server-perf/`。

## PRD

### 背景

Server 只有一条主线程，数据库读取是同步的：一个请求在读库时，其他请求、推送、Agent 的工具调用全部排队。live 的日志和库副本上量到的情况：

1. **打开着的 Coordinator 页面反复读取的那份详情太慢。** 约 100 小时的日志里它被读了 4.7 万次，中位 154 毫秒，p95 383 毫秒。有人在用的时候，仅这一项每分钟就占主线程 5 秒（中位）到 13.6 秒（p95），最坏的一分钟占 36 秒。
2. **它慢在已经归档的 Worker 上。** live 上有 679 个归档的 Worker、17 个在用的。最大的那个 Coordinator 有 233 个 Worker，读一次详情要发 3093 条查询，其实只有 43 种。Coordinator 用得越久越慢。
3. **别人跟着等。** 同一段日志里有约 1500 次 0.4 秒以上的停顿，约 1400 次发生时正在读这份详情。Coordinator 的工具调用中位 30–50 毫秒，p95 却到 0.7–1.2 秒（agent-speed-planning 量的）。手机上打开首页要等，很可能大半也是这个原因（推测，修完按同一口径重量）。
4. **没人用的时候也在忙。** 每秒一次的例行检查约 14 毫秒，每 5 秒一轮的时钟约 120 毫秒。
5. **还有几次 4–6 秒的停顿找不到原因**，现有日志看不出当时主线程在做什么。
6. **Worker 一多，占用跟着涨。** 夜里约 7%（100% 是一个核），平常白天 10%–25%，2026-12-22 下午 40 个 Worker 在用时平均约 50%。大头是推送：Worker 每有一点动静，Server 就把这个 Coordinator 在用的 Worker 重读一遍，算出摘要推给网页。其中将近一半的动静是 Claude 的思考计数，界面上什么都不变。

### 目标

读一个 Coordinator 的耗时不再随归档 Worker 的数量增长，其他请求不再因为它排队；以后再出现停顿，日志里直接写着是谁造成的。

### 功能与交互

没有用户看得到的变化，只是更快。必须保持不变的：

- 所有接口返回的内容逐字节相同（版本号和时间除外），推送的内容不变，有变化时照样马上推，Web 不用跟着升级。只有什么都没变的推送不再发。
- 提醒、停滞、空闲、全局静默这些时钟在同样的时刻写出同样的记录。
- 断电不丢最后几次提交的保证不变。

### 不做的事

- 不按摘要去重推送。网页收到推送才去重读详情，而详情会在摘要没变时改变，只比摘要会让页面停在旧内容上。改成只跳过会话状态和内容都没变的那些（方案「戊」）。这里原来写的是「少发几乎省不到」，那是没量过的估计，量过之后是错的。
- 不缓存算好的详情。里面有随时间变化的状态（停滞、下次输入会不会换会话），缓存要另设一套失效规则，换来的只是合并查询之后剩下的几十毫秒。
- 不把数据库挪到别的线程，不换数据库。
- 不改接口返回哪些字段。界面那条线整理出没用到的字段后，另行判断。
- 探测设备上装了哪些 Agent（中位 5 秒）归 agent 调用那条线。

### 验收标准

1. 在 live 库的副本上，最大的 Coordinator 读一次详情的查询数从 3093 降到 60 以内，CPU 时间降到原来的七分之一以内，中位不超过 50 毫秒。
2. 归档 Worker 从 5 个增加到 50 个，读详情、读列表、算一次推送摘要的查询数都不变。
3. 每个 Coordinator 的详情、列表、Thread 首页，改动前后返回的内容相同。
4. 每秒一次的例行检查 CPU 时间不超过 5 毫秒，每 5 秒的一轮时钟不超过 20 毫秒。
5. 主线程停顿超过 250 毫秒时，日志里有一条记录，写明停了多久、期间在做什么。
6. 发布到 live 后用同一个日志统计重量：详情 p50 不超过 50 毫秒、p95 不超过 150 毫秒；0.4 秒以上的停顿从每小时约 15 次降到 1 次以内；Coordinator 工具调用的 p95 低于 0.3 秒。这一条是预计值，达不到就按第 5 条的记录继续查。
7. Claude 只在思考、没有新内容时，不推送，网页也不重读。发布后在差不多的工作量下（每秒约 7 个设备事件、40 个在用的 Worker），Server 的 CPU 从约 44% 降到 15% 以内。后一个数是预计值。

## Tech Design

### 方案

五块工作。甲、乙、丙互不依赖，可以同时做；戊是查清 live 占用后加的（T26），和丁互不依赖：

| 块 | 做什么 | 为什么 |
|---|---|---|
| 甲 · 测量 | 把这次的原型变成仓库里的命令；Server 加主线程停顿记录和隧道请求的耗时行 | 后面三块都靠它验收；剩下的 4–6 秒停顿靠它定位；也是 #84 要的后端 profiling |
| 乙 · 数据库底座 | 复用预编译语句，补索引（页缓存量过，不加大） | 一处改动，所有读取都受益，首页的几个接口只靠索引就够 |
| 丙 · 合并查询 | 一个 Coordinator 的全部 Worker、会话状态、Task、证据各用一条查询读出来 | 主要收益在这里。原型里 11 条合并查询共 10.6 毫秒，同一批数据逐个读要约 450 毫秒 |
| 丁 · 例行检查 | 每秒和每 5 秒的检查建立在乙、丙之上，去掉剩下的重复读取 | 要等乙、丙合并后才知道还剩多少 |
| 戊 · 没有变化就不处理 | 思考计数在设备上就丢掉；会话状态和内容都没变时，Server 不算摘要、不推送 | 设备事件的 44%–48% 是思考计数。每个都要两边各写一次库、推一次、让网页重读一轮 |

关键取舍：

- **合并查询，不做缓存。** 理由见「不做的事」。丙的结果由对照测试保证和旧实现一致，不需要失效规则。
- **语句缓存包在打开数据库的地方，不改每个调用处。** drizzle 每次执行都重新 `prepare` 同一段 SQL，最大的详情里光这一步就要约 35 毫秒。按 SQL 文本缓存、设上限、最久没用的先丢。否决：给热路径逐个写 drizzle 的 `.prepare()`，改动散在几十处，而且合并之后已经不热。
- **页缓存保持默认，不开 mmap。** 原计划把页缓存加到 64 MB，实现时量下来分不出收益，没有加（读数见「逻辑变动」乙）。mmap 在文件被外部截断或磁盘出错时会让进程直接崩溃，换来的收益在副本上分辨不出来。
- **思考计数在 Dispatcher 收到时就丢，不是到 Server 才忽略。** 仓库里没有代码用它，设备库、传输和 Server 的写入一起省掉。Server 那一半仍要做：还有别的事件也不改变任何看得见的东西（例如命令的排队通知，它要用来确认消息送达，不能丢），旧版本的子设备也还会送来。
- **不拉长推送的合并时间（现在 40 毫秒）。** 丙之后算一次摘要已经很便宜，拉长只会让状态变化晚到。
- **验收看查询数和 CPU 时间，墙钟只作参考。** 这台机器上同时有别的 Worker 在跑，同一份代码的墙钟读数能差 50%。对比时新旧交替跑。

### 数据变动

一次迁移（`apps/server/drizzle/20261222063027_read_indexes`），只加 7 个索引，不改列、不搬数据。在 live 库副本上演练过：除了迁移登记表，每张表的行数不变，外键和完整性检查通过，7 个索引共约 3.8 MB。建索引占 0.25 秒 CPU，负载约 50 的机器上墙钟 1.7–2.4 秒。

| 索引 | 列 | 给谁用 |
|---|---|---|
| `crd_entries_held` | `(coordinator_id, seq)`，只收 `held` 非空的 | 等待投递的条目，每秒查 |
| `crd_entries_unsent` | `(coordinator_id, in_batch, seq)`，只收 `in_batch` 为空且 `expects` 非空的 | 等 Router 处理的条目，每秒查 |
| `crd_entries_files` | `(coordinator_id, kind, files_checked_at, seq)` | 还没查过文件的 `worker.turn_end`，每秒查 |
| `crd_entries_kind` | `(coordinator_id, kind, seq)` | 按种类找条目：Thread 页、Task 证据、简报 |
| `crd_entries_at` | `(coordinator_id, at, seq)` | 最近活动时间，首页的项目水位 |
| `crd_batches_state` | `(coordinator_id, state, n)` | 处理中的 batch |
| `session_items_kind` | `(sessionId, kind, id)` | 旧会话的回合结束，项目 Issue 列表里最贵的一条 |

和原计划不同的地方：

- **多了 `session_items_kind`**：它在 `apps/server/src/db/schema.ts`，原计划只列了 `crd_` 表。项目的 Issue 列表要对每条旧会话找它的回合结束，以前把整条会话的条目都读一遍。
- **`crd_entries_unsent` 带上恒为空的 `in_batch`**：不带时 SQLite 选旧的 `crd_entries_batch (coordinator_id, in_batch)`，把从没进过 batch 的一万多条都读一遍。
- **`crd_batches` 用普通索引**：查询里的 `state` 是绑定参数，部分索引用不上。

每个索引都拿实际发出的 SQL 做过 `EXPLAIN QUERY PLAN`（Coordinator 包全部测试里录到的 201 种，加上 `perf:bench` 的各项），没有用到的不建。`packages/coordinator/test/index-use.test.ts` 守着每秒检查的 5 条查询都走这几个索引。

### 接口变动

- `API_VERSION` 不变，协议不变。
- `@vibench/sessions` 的 `SessionsApi` 加一个批量读取：`states(sessionIds: string[], tx?: Tx): Map<string, SessionState>`，对每个 ID 的结果和 `get` 相同，没有的 ID 不在结果里。
- `apps/server` 加两条命令：`pnpm perf:bench`（在库副本上量各读取和例行检查）、`pnpm perf:log`（统计访问日志里各接口的耗时和停顿）。

### 风险与待定

1. **合并查询改错一处，页面就显示错的 Worker 状态。** 会话状态的推导（`remote/proxy.ts` 的 `stateOf`）有好几层：没送达的输入、最后一条命令是不是停止、设备离线。旧的逐个读取保留为单个读取的入口，新旧用对照测试锁住，再在 live 库副本的全部 28 个 Coordinator 上逐个比对。
2. **同一条预编译语句被重入。** drizzle 的 `all`、`get`、`run` 都是一次取完，仓库里没有用 `iterate`，所以可以共用。实现时用测试守住：事务里嵌套同一条查询，结果正确。
3. **关库。** `apps/server/AGENTS.md` 记过 Bun 旧版在有预编译语句时推迟关库，1.4.4 起已修。加缓存后重跑关库相关的测试。
4. **live 库副本里是用户的真实数据。** 命令负责清掉登录、推送订阅、凭据，结束后删掉副本；副本、截图和含正文的输出不进 git。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

（这里的「决定」是 server-speed-planning 按 Coordinator『全面性能优化』的 D2 定的：用户把技术取舍交给了 Worker 和 Router。这份 plan 没有要用户选的产品行为；实现时冒出会改变产品行为的选择，停下来问。）

### 现状

- `apps/server/src/domain/coordinators.ts` 的 `overview` → `detail` → `coordinator-views.ts` 的 `coordinatorDetail`。每次都带上归档的 Worker。
- `packages/coordinator/src/reads.ts`：`readWorkers` 对每个 Worker 调 `workerDetails`，里面多次读同一条会话的状态；`tasksWithNotes` 对每个 Task 查一次执行者；`taskEvidence` 对每个完成的 Task 查一次条目；`workerMessage` 对每个 Worker 从后往前扫 Thread。`coordinatorDetail` 又对每个 Worker 调一次 `nextInputSwitch`、`workerMessage` 和 `sessions.get`。
- `packages/sessions/src/remote/proxy.ts` 的 `stateOf`：一条会话约 5 种查询，其中 `notShown` 对每条送出过的输入再查一次条目。
- `coordinatorSummary` 为了数「在用几个、在干活几个」也走 `api.workers`，所以列表和每次推送都要付这笔开销。`domain/deck/coordinator-reads.ts` 里首页用的计数已经是合并的写法，可以参考。
- `runtime.ts` 每秒依次跑会话、工作报告、Coordinator、通知四个检查。`packages/coordinator/src/control/kick.ts` 的 `tick` 每次扫两遍 `crd_entries`；`clocks/index.ts` 每 5 秒对每个打开的 Coordinator 跑五个时钟，其中三个各读一遍全部 Worker。

副本上的读数（几次运行的中位；括号里是查询数）。机器上同时有别的任务，毫秒数只看量级，查询数是准的：

| 读取 | 现在 | 只加语句缓存和页缓存 |
|---|---|---|
| 详情，233 个 Worker | 262–383 ms（3093） | 230 ms |
| 详情，77 个 Worker | 51–67 ms（756） | 42 ms |
| 推送摘要，最大的 Coordinator | 13–18 ms（381） | 11 ms |
| `GET /api/coordinators` | 40–55 ms（1197） | 35 ms |
| 每秒的检查 | 14–18 ms（302） | 8 ms；索引还能再减，单独的比例没量准 |
| 每 5 秒的时钟 | 118–132 ms（2916） | 81 ms |

**live 的占用从哪来**（T26，2026-12-22 15:50 起，live 还是没有乙、丙的版本）

录了 4 分钟：CPU 平均 44%，全在主线程上。同期 1756 个设备事件、11 个打开着的 Coordinator、40 个在用的 Worker。进程的 CPU 计数、原生栈采样、访问日志和设备事件的时间对在一起，再用库副本上的查询数核对：

| 来源 | 占这段 CPU | 频率 | 旧代码一次 | `perf/speed` 一次（乙、丙） |
|---|---|---|---|---|
| 推送摘要 | 三到六成 | 每秒约 5 次 | 20 个在用 Worker 2465 条查询、385 ms；10 个 777 条、136 ms；5 个 507 条、103 ms | 10 条；21.5、9.8、9.0 ms |
| 每 5 秒的时钟，加每秒的检查 | 约两成 | 每 5 秒、每秒 | 12687 条、2120 ms；37 条、61 ms | 679 条、223 ms；37 条、8 ms |
| 首页的两个接口 | 不到两成 | 每秒 4.4 轮 | 47 ms | 9.7 ms |
| 读 Coordinator 详情 | 约一成 | 每分钟 25 次 | 见上文 | 见丙 |
| 收下设备送来的数据 | 约 8% | 每秒约 7 次 | 16–21 条、5–16 ms | 15–20 条、4–10 ms |

毫秒是副本上用后台优先级（慢核）量的 CPU 时间，只用来比新旧；live 多在快核上，同样的活约是它的五分之一。各行的占比是推算的，加起来约 85%–90%，剩下的没认出来。

- 首页每秒 4.4 轮也是推送带来的：网页每收到一次推送就重读一轮。
- 推送摘要的开销随在用的 Worker 数和每条会话收过的消息数一起涨，所以 20 个 Worker 的 Coordinator 一次就要 2465 条。
- 10 分钟里 7054 个设备事件：`thinking_tokens` 3118 个（44%），其次是 `assistant` 1641、`user` 1153、`command_lifecycle` 514。录的那 4 分钟里占 48%；按 40 毫秒合并后，推送 1152 次，去掉看不见的事件是 648 次。
- 进程启动 1 小时 47 分钟里从磁盘读了 37 GB。推测是每秒两次整表扫 `crd_entries`，内存紧张时系统清掉文件缓存就要重读；乙的索引去掉了这两次扫描。没有直接证实。
- 按上表推算，乙、丙发布后同样的工作量约 12%，丁再省约 0.5 个百分点，戊约 2 个。

### 逻辑变动

**甲 · 测量**（`apps/server` 的 `src/cli/`、`src/stalls.ts`（新文件）、`src/runtime.ts`、`src/http/{app,web-entry}.ts`、`src/relay/`、`src/domain/coordinator-push.ts`、`package.json`，以及 `kb/docs/server-cli.md`）

- `perf:bench`：从 `tmp/2026-12-22-server-perf/scripts/bench.ts` 改。自己做副本并清理凭据，用 APFS 克隆，不用 `VACUUM INTO`：后者在忙的机器上要两分钟，每份另占 1 GB。`--against` 让两个 checkout 在同一份副本上交替跑；每项报查询数、不同的 SQL 数、CPU 时间、中位和最长；`--sql <名字>` 列出最贵的语句；`--json` 给对比用。默认一分钟内跑完。
- `perf:log`：从 `stalls.py` 和按接口统计的脚本改成 TypeScript，只读 `~/.vibench/logs/`。
- 停顿记录：一个 100 毫秒的定时器看自己晚了多久，晚 250 毫秒以上就记一行，带上这段时间里跑过的同步工作和各自的耗时，以及同期的 CPU 时间、换页次数和负载，好分清是代码慢还是机器忙。要标名字的：请求（路由模式，不带 ID）、每秒检查的四项、设备送来的帧（种类）、MCP 工具名、推送。
- 隧道请求也记耗时行（路由、状态、处理、压缩、字节数、发完用时）。现在只有本机入口有访问日志，手机经中转的请求完全看不到。
- 访问日志的路径本来就不带查询参数（`web-entry.ts` 的 `pathOf`，live 现存日志里没有一行带 `?`），不用改。一天写满 10 MB 是因为一天有约 7 万个请求，每行约 150 字节。

**乙 · 数据库底座**（`apps/server/src/db/client.ts`、`packages/coordinator/src/schema.ts` 只加索引、`apps/server/drizzle/` 一个新目录）

- 语句缓存在新文件 `apps/server/src/db/statements.ts`：交给 drizzle 的连接换成一个只有 `prepare` 的外壳，每段 SQL 留一条语句，最多 500 条，最久没用的先丢。`db.$client` 仍是原来的连接，直接用它的代码不受影响；`openDatabaseReadOnly` 不变。数查询次数的测试要数执行（`test/support/statements.ts` 的 `executedDuring`），不能再数 `prepare`。
- 首页接口（`domain/deck/`）：索引建好后仍有两处要读完整条 Thread，改了查询。Coordinator 的最近活动改成对每个 Coordinator 取最后一条；项目水位改成对每个 Coordinator 取最大的 `at` 和 `seq`，条目总数用最大的 `seq`（从 1 开始、没有空号）。
- 项目的 Issue 列表：有了 `session_items_kind` 就没有整表扫描，查询没改。
- 结果（同一份副本，固定的旧提交 `6b54f5e8e` 和新代码交替各 3 次，负载 29–51）。查询数每一项都没变，热身之后 prepare 从每条查询一次变成 0 次（只有带时钟的一项每轮还有 6 次），最大的详情原来一次 3242 次、约 110–160 ms：

  | 读取 | CPU ms 前 | 后 |
  |---|---|---|
  | 详情，233 个 Worker | 721 | 428 |
  | 详情，77 个 Worker | 111 | 77 |
  | `GET /api/coordinators` | 194 | 155 |
  | 推送摘要，最大的 Coordinator | 29 | 23 |
  | Thread 最新一页 | 28.5 | 16.4 |
  | `GET /api/deck/coordinators` | 18.7 | 4.5 |
  | `GET /api/deck/projects` | 30.9 | 3.9 |
  | 项目的 Issue 列表 | 33.4 | 24.4 |
  | 每秒的 Coordinator 检查 | 37.2 | 2.7 |
  | 同上，加上每 5 秒的时钟 | 595 | 429 |

  每秒的四项检查合计约 3.4 ms，已在 5 ms 的目标以内；时钟和详情剩下的是逐个 Worker 的查询，归丙和丁。
- **页缓存没有加**。这里的默认值是 8 MB（2000 页），不是原来写的 2 MB。把首页、11 个打开着的 Coordinator 的详情、11 个项目的 Issue 列表和一次每秒检查录成 SQL（1.65 万条），用 `sqlite3` 交替重放：8 MB 每轮从文件读约 2 万页；这一轮用到 1.4 万页（55 MB），32 MB 装不下，64 MB 装得下。但这些页本来就在系统的文件缓存里：64 MB 的指令数只少 1.4%，CPU 周期相同，进程多占约 52 MB。内存紧张时 macOS 会清掉这块缓存，有一轮反而读了 4.1 万页。在 Server 里交替切换大小，详情、首页、Issue 列表和每秒检查的 CPU 时间也分不出差别。没有量的：文件不在系统缓存里、要真的读盘时的差别。

**丙 · 合并查询**（`packages/sessions/src/{sessions,reads}.ts` 和 `remote/proxy.ts` 的读取部分、`packages/coordinator/src/{reads,index}.ts`、`components/tasks.ts`、`workers/{sessions,stall,direct}.ts`、`apps/server/src/domain/{coordinator-views,coordinators}.ts`）

- 先加 `states`，`get` 改成它的单个版本，推导规则只留一份。
- `readWorkers` 一次读出 Worker、会话登记、会话状态、直接谈的时间和 Question，再逐个算；同一个 Worker 的状态只读一次。
- `coordinatorDetail` 的 `workerMessage`、`nextInputSwitch`、`sessions.get` 换成批量结果；`tasksWithNotes`、`taskEvidence` 合并；Thread 页里按条目反复查会话归属的，合并成一次。
- `coordinatorSummary` 的计数不再读归档的 Worker。

**丁 · 例行检查**（`packages/coordinator/src/clocks/*`；`reads.ts`、`components/{tasks,questions}.ts`、`workers/{stall,direct}.ts` 里给时钟用的读取）

- 一轮时钟里没有在用 Worker 的 Coordinator 不读 Worker。
- 同一轮里几个时钟能共用读数的共用；前一个时钟写过东西的，后面的重新读。
- 起点（乙、丙合并后）：一轮 679 条查询，其中读会话状态的几条各 53 次。11 个打开着的 Coordinator 里有 6 个没有在用的 Worker。
- 停滞、空闲、全局静默共用一次读好的 Worker（`clocks/round.ts`）。有没有写过东西看 SQLite 的 `total_changes()`，时钟不用自己说明。
- 空闲、停滞按 Worker 要的别的事实（手上的 Task、Question 了结、交回）各用一条查询读齐；全局静默只读没做完的 Task 的编号和状态。
- 每秒的检查没有改：两处扫描已经走上乙的索引，剩 41 条查询，乙量到 2.7 ms。
- 给 `crd_tasks` 按状态加索引试过，没有加：没做完的 Task 那条 0.83 → 0.63 ms，已关闭的那条 1.51 → 2.16 ms。

实测（live 库副本，11 个打开着的 Coordinator、38 个在用的 Worker）：一轮时钟 731 → 315 条查询，不含事务的开始和提交。

| 打开着的 Coordinator | 旧，条 | 新，条 |
|---|---|---|
| 6 个没有在用 Worker 的，合计 | 50 | 49 |
| 1 个在用 | 46 | 22 |
| 2 个在用 | 52 | 26 |
| 5 个在用 | 93 | 33 |
| 10 个在用 | 117 | 29 |
| 20 个在用 | 262 | 45 |

- 没有在用 Worker 的那几个本来就便宜：丙之后只查一次「有没有在用的」，会话一概不读。每个剩 7 条，是五个时钟各自看有没有事，其中一个有没做完的 Task，是 14 条。
- CPU 在慢核上量是原来的一半（229.8 → 115.1 ms），不能直接和 20 ms 的目标比。安静时的读数见「统一计时」。
- 新旧代码在随机改过的副本上各走 20 轮、三个种子，写出的记录逐行相同。

**戊 · 没有变化就不处理**（`apps/dispatcher/src/agents/claude/sdk-driver.ts`、`packages/sessions/src/remote/proxy.ts` 的 `notify` 和 `onReplica`、`apps/server/src/domain/coordinator-push.ts`）

- Dispatcher 的 `onMessage` 收到 `system` / `thinking_tokens` 后，做完回执和会话 ID 的处理就返回，不再往外发。
- `SessionChange.session` 原来恒为 `true`。改成会话这一行除了 `lastSeq` 和 `updatedAt` 都没变、也没有条目变化时为 `false`。`coordinator-push.ts` 这时直接返回。Issue 会话的推送原来是算完会话再比较（`issue-sessions/push.ts` 的 `toldOf`），现在这种帧连会话也不用算。
- 比的是整行，不是 `states` 的前后两份：不多发查询；写死的是「不算的列」，以后新加的列（例如「正在重连」）默认算变化。代价是少数界面上看不出的列（例如 `busySeq`）单独变时会多推一次，内容不变。
- 整条重推的帧、会话的第一帧一律算有变化。它们会顺带核对命令，次数很少。
- 对账完成（`sessions.synced`）时，代理给这台设备没结束的会话各通知一次。「正在补发」结束没有帧能说明，以前靠随后的任意一帧带出来，现在那种帧不推送了，停滞标记会停在补发期间的样子。

### 实施步骤

- [x] 甲：命令、停顿记录、隧道耗时行，文档（T4）
- [x] 乙：语句缓存、索引迁移，在 live 库副本上演练迁移（T5；页缓存量过不加）
- [x] 丙：`states` 和它的对照测试 → `readWorkers` → 详情的其余部分 → 摘要和列表（T6）
- [x] 丁：乙、丙合并后重量，再改（T7；绝对用时见「统一计时」）
- [x] 戊：Dispatcher 丢掉思考计数；没有变化的会话不推送（T29）
- [ ] 发布后按验收标准第 6 条重量，结果写回本文和 #188（用户 2026-12-23 推迟，等有空再量；步骤在 `kb/next-up.md`）

文件归属：同一个文件只归一块。`runtime.ts`、`http/{app,web-entry}.ts`、`relay/`、`coordinator-push.ts` 归甲；`db/client.ts`、`schema.ts`、`drizzle/` 归乙；`reads.ts` 和会话包归丙；`clocks/` 和 `control/` 归丁。甲、丙合并后，`coordinator-push.ts` 和 `proxy.ts` 归戊，另加 `sdk-driver.ts`。agent 调用那条线改 `packages/sessions` 的设备侧、`control/router*.ts`、`control/delivery.ts`、`composer/`、`http/mcp.ts` 和 `agent-directory.ts`，已和对方说定互不碰。

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 1、4 | `perf:bench`，改动前后的两个 checkout 在同一份副本上交替跑，各 3 次，报查询数、CPU 时间和中位 |
| 2 | 新测试：同一个 Coordinator 分别有 5 个和 50 个归档 Worker，数 `prepare` 之后的执行次数，断言相等。在旧代码上先看它失败 |
| 3 | 对照测试：任意一组会话（固定种子的 property test，含离线、没送达的输入、停止中、死掉、旧会话），`states` 和逐个 `get` 相等。再写一次性脚本，对副本里全部 28 个 Coordinator 比较新旧 checkout 输出的 JSON |
| 时钟行为不变 | 现有的 `clocks*.test.ts`、`quiet.test.ts`、`clocks-together.property.test.ts`、`worker-state.test.ts` 不改断言全部通过 |
| 5 | 假时钟测试：标了名字的同步工作超过阈值，日志出现一行且名字正确；没超过不记 |
| 7 | 测试：只有 `lastSeq` 变的一帧不引起 `coordinator.updated`；会话行任一列（`lastSeq`、`updatedAt` 除外）变了或有条目变化就推，不推时 `states` 读出来的一定没变（固定种子的 property test）；驱动收到思考计数不往外发，后面的消息照常。发布后用 `tmp/2026-12-22-server-perf/scripts/` 的 `rusage.py`、`per_event.py` 重量 |
| 迁移 | `pnpm migration:drill` 在 live 库副本上跑一次，行数不变 |
| 真实 claude | 丙按 `kb/docs/verification-steps.md` 的 Coordinator 走查跑一遍基本流程（开 Worker、收回复、归档、看详情）；丁跑「Coordinator 的时钟」的 X2、X4a、X5。戊跑同一节的 X6。用 `pnpm stack` |
| 6 | 发布后 `pnpm perf:log`，和本文背景里的数字对比；Coordinator 工具调用用 agent-speed-planning 的 `ingest.py`、`overview.py` 重量 |

**统一计时**（2026-12-22 21:56–22:10，T35。用户离开后量，负载 1.8–3.6，同时有一条别的调研会话在工作。新的是 `1c7d72445`，live 库的副本，最大的 Coordinator 有 244 个 Worker）：

| 目标 | 读数 | 结论 |
|---|---|---|
| 最大的 Coordinator 详情，查询 ≤60 条 | 3583 → 47 | 达到 |
| 同上，中位 ≤50 毫秒 | 60.4 毫秒；和旧版交替量是 294.5 → 62.4 | **没达到**，差约 10 毫秒 |
| 同上，CPU ≤ 旧版的七分之一 | 322.6 → 67.6 毫秒，是 0.21 | **没达到** |
| 每秒的检查，CPU ≤5 毫秒 | 2.2 毫秒 | 达到 |
| 一轮时钟，CPU ≤20 毫秒 | 15.8 毫秒；第二段交替量时是 21.9，第一段单独量的算数 | 达到，余量不大 |

中等的 Coordinator 详情 39.4 → 7.2 毫秒，Coordinator 列表 98.7 → 2.4 毫秒，推送摘要 14.0 → 0.75 毫秒。没达到的只有最大的那一个：查询数已经不随 Worker 增加，剩下的多半是每个归档 Worker 自己的处理（推测，没有再拆开量）。发布后按第 6 条看真实的 p50、p95，不够再查。

**X6 的结果**（2026-12-22 18:57，T35，合并后的 `b3a9423ae`，真实 claude 2.1.354、`claude-sonnet-5-6`、effort high，负载 7–22）：符合预期。Worker 不用工具想了约 115 秒才开口：

- 这段时间状态一直是 `working`，`last_seq` 停在 9，109 秒没动；会话页写着「工作中」。
- 停滞线设成 90 秒时，第 93 秒标出停滞，Thread 有一条 `worker_stalled`；它开口后标记就消失了。
- 回复 4818 字完整到了 Router，Worker 回到空闲。设备库里没有一条思考计数，claude 自己的记录里有思考；副本和设备库逐条相同。
