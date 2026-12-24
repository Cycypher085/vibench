---
created: 2026-12-22
tags:
  - performance
  - dispatcher
  - sessions
  - coordinator
  - claude-code
---

# 让 Agent 调用更快：从说完话到 Agent 开始干活

同一轮的另外两条线是界面（ui-speed-planning）和 Server（server-speed-planning，`kb/plans/2026-12-22-server-speed.md`）。相关 Issue：#47（执行 Issue 时等很久）、#131（探针连到真的 Claude）。测量脚本和读数在主仓库的 `tmp/2026-12-22-agent-speed/`。

## PRD

### 背景

从 live 的设备库、Server 库和 469 份 Claude 会话记录里量了约 2.5 万次模型请求、3.4 万次工具调用。模型自己花的时间和测试、构建的时间占绝大部分，Vibench 管不了；工具返回到下一次请求只隔 10 毫秒，会话进行中送一条消息约 5–10 毫秒，也没有可省的。能省的都在「开始」这一段：

1. **新开的 Worker 要等用户自己的 MCP 服务启动完，才发第一个请求。** 从入队到发出请求，中位 1.8 秒，p90 4.2 秒，p95 6.7 秒，最长 30 秒（368 条里有 4 条在 29–30 秒，正好是 `MCP_TIMEOUT` 的上限）。同一段在 Router 上只要 0.8 秒，差别就在 Worker 会加载用户的设置，里面有两个用 `npx` 启动的 MCP 服务。
2. **新建 Coordinator 要等三个 Agent 都现场查完。** 界面请求设备的 Agent 列表中位 5.4 秒，p90 11.3 秒；Router 的 `initial_instructions` 每次 4–8.7 秒。其实 claude 的答案 0.25 秒就有了，剩下的时间在等查询用的进程退出，还在等 codex 和 agy。启动 Issue 也走同一个检查，这是 #47 说的慢的主要来源。
3. **Dispatcher 每次重启都把整个设备库检查一遍。** 这一步是同步的，随库变大：12 月 9 日 0.2 秒，现在库 1.9 GB，要 12–16 秒。期间这台机器上的所有会话都停着。Router 恢复会话的 p90 是 22 秒，全部来自这里。每天会重启几次。
4. **Codex 开会话时四个请求排队发。** 实测依次发 1.4–3.2 秒，同时发 1.1–1.5 秒。
5. **Router 派一个新活要来回两趟，还要逐字抄用户的话。** 先建 Task、拿到编号，再开 Worker。286 次这样的派工里多出来的一趟中位 3.4 秒，p90 8.8 秒。Router 写给工具的文字有 35% 是照抄已有的条目，抄得多的一次（p90）约 580 字，要好几秒。
6. **在本仓库里，Agent 每写一次 `.ts` 文件要等约 16 秒。** 用户的格式化钩子在仓库里找不到格式配置，就对 4500 个文件逐个起进程去找。12 月 22 日一天写了 138 次。这一条只影响开发 Vibench，不影响产品。

### 目标

| 量什么 | 现在 | 目标 |
|---|---|---|
| Worker 新会话，入队到发出第一个请求 | p50 1.8 s，p95 6.7 s | p50 ≤ 1.0 s，p95 ≤ 1.5 s |
| 新建 Coordinator、`initial_instructions`、启动 Issue 里等 Agent 检查的时间 | 4–8.7 s | 设备上答过一次之后为 0；第一次 ≤ 1.5 s |
| Codex 新会话，入队到进程就绪 | p50 2.4 s | p50 ≤ 1.5 s |
| Dispatcher 正常重启，启动到连上 Server | 12–16 s | ≤ 1 s |
| 新建 Task 并开 Worker 的一批，到第一个 Worker 开出来 | p50 13.7 s，p90 36.5 s | p50 ≤ 10 s |
| 本仓库里写一次 `.ts` 的钩子 | 约 16 s | ≤ 0.5 s（已做，实测中位 0.35 s，最长 0.8 s） |

除最后一行外都是预计值，发布后按同一口径重量，达不到就按读数继续查。

### 功能与交互

没有新的界面和设置。用户能感到的只是更快。要说明的两处行为：

- 设备已经答过「能用」的 Agent，之后直接用这份答案开始，同时在后台重新查。如果用户刚好在这期间退出了登录，会话会先开起来，几秒后以「未登录」失败，而不是在点按钮时被拒。用户手动刷新、答案是「不能用」或没有答案时，照旧等现场检查。
- 用户自己的 MCP 服务没连上时，Agent 先开始工作，服务连上后工具自动出现。实测慢 3 秒的服务，工具在下一步就能搜到并调用成功。

### 不做的事

- **不预先开好空的会话进程。** 改完第 1 条后只能再省约 0.2 秒，要多占内存和一套回收规则。
- **不改空闲释放的时长。** 恢复一条会话的时间会跟着上面几条一起降。
- **不给 Issue 加「正在启动」状态**（#47 原来的方案）。那是产品变化，分支已经落后 master 1800 多次提交。等待的主要来源去掉以后还需不需要它，留给用户在 #47 判断。
- **不并行恢复会话。** 逐条恢复每条约 0.5 秒，是有意的限制（K26），和 12 秒的检查相比不值得动。
- **不用快速模式**：Agent SDK 不支持。claude 启动时那约 0.8 秒，原来当成它自己的下限；后来用空的配置目录单独起，只要约 0.2 秒，所以可能有一大半是在和编译抢 CPU（推测），见 `2026-12-22-process-priority.md`。
- **`write_status` 照抄自己上一版的部分不处理。** 它一般不在派工之前，不挡任何人。
- Coordinator 工具偶尔慢到 1 秒以上是 Server 主线程被堵，归 Server 那条线。

### 验收标准

1. 用一个启动要 3 秒的 MCP 服务开会话，第一个请求在 1 秒内发出；服务连上后，它的工具能搜到、能调用成功。
2. 设备答过之后，新建 Coordinator、`initial_instructions` 和启动 Issue 不发起需要等待的 Agent 检查；Agent 的模型变了，后台检查回来后已打开的 Coordinator 会跟上。
3. 一次 Agent 检查返回时，查询用的进程可能还在退出，但仍登记在册：claude 暂停保护触发、Dispatcher 停止时照样被结束，不留孤儿进程。
4. 正常停止后再启动不做全库检查；被强制结束、文件被改过或标记不符时照旧做。损坏的库照旧被挪开并新建。
5. Codex 未登录、模型不存在等情况仍在创建 thread 之前被拒。
6. Router 一次调用就能建 Task 并开 Worker；引用条目时 Worker 收到的文字和原条目逐字相同，附件路径也在。
7. 有一条命令能随时重新量出「目标」表里的前五行。

## Tech Design

### 方案

七块，除发布后的重量外互不等待，可以同时做：

| 块 | 做什么 | 主要文件 |
|---|---|---|
| 甲 · 测量命令 | 把这次的 Python 脚本变成仓库里的只读命令 | `apps/server/src/cli/agent-latency.ts`（新） |
| 乙 · Claude 启动与检查 | 不等用户的 MCP；检查有答案就返回；修探针（#131） | `apps/dispatcher/src/agents/claude/`、`scripts/` |
| 丙 · Codex 启动与检查 | 互不依赖的请求同时发 | `apps/dispatcher/src/agents/codex/` |
| 丁 · 目录不等现场检查 | 先用已知的好答案，后台再查 | `apps/server/src/domain/agent-directory.ts` 等 |
| 戊 · 重启不做全库检查 | 正常关库时留标记，下次据此跳过 | `apps/dispatcher/src/session-store.ts` 等 |
| 己 · Router 一次派工到位 | `open_worker` 带新 Task，按编号引用条目 | `packages/coordinator/src/tools/`、`packages/prompts` |
| 庚 · 根目录格式配置 | 加 `biome.json`，钩子不再全仓库查找 | `biome.json`（新） |

关键取舍：

- **用 `CLAUDE_CODE_MCP_STARTUP_WAIT_MS=0`，不禁用用户的 MCP 服务。** Agent SDK 文档写明：调用方传了任何 MCP 服务时，第一回合会等全部服务连上，上限 30 秒；这个变量就是用来改它的。Vibench 每次都传自己的 `coordinator` 服务，所以每次都落进这个等待。自己的服务不受影响，驱动在报告「已启动」之前已经单独确认它连上了。用户自己设过这个变量就用用户的值。否决只加载自己的服务（`strictMcpConfig`）：用户的工具会消失。
- **检查用的进程只加载自己需要的东西。** 它只问账号和模型，用不到 MCP，所以给它加 `strictMcpConfig`，不再每查一次就起两个 `npx`。
- **好答案立即用，坏答案现场查。** 「能用」过时的代价是晚几秒看到失败；「不能用」过时的代价是用户登录好了却仍被拦住。所以只信前者。否决单纯延长 60 秒的缓存：过期那次照样要等。
- **正常关库留标记，不改成后台检查，也不定期强制检查。** 检查的目的是发现上次异常退出留下的损坏。正常关闭、文件大小和修改时间都没变时，库和上次关闭时是同一份。否决挪到后台：检查期间已经在写，发现损坏时要回退已经跑起来的会话。运行中读到损坏的处理不变。
- **Router 用新参数，不让它猜下一个 Task 编号。** 猜错会把活派到别的 Task 上。`create_task` 保留，规划和并行派多个活时仍要用。
- **引用由 Server 展开后再存进 Thread。** 存下来的调用和 Router 自己逐字写的一样，会话切换后的交接、搜索和界面都不用学新格式。

### 数据变动

没有数据库迁移。`state_dir` 里多一个文件 `sessions.sqlite.clean`，只在正常停止期间存在。

### 接口变动

- 协议不变。`API_VERSION` 预计不变，丁和己收尾时用 `pnpm api:contract` 核对，变了就按规则加。
- `open_worker` 多两个可选参数，`create_task`、`message_worker` 多一个，见「己」。

### 风险与待定

1. **模型列表可能不全。** 约 10 次检查里有 1 次只返回了 4 个模型（正常 14 个），之后 6 次没能复现。残缺的列表会让打开的 Coordinator 误以为模型没了而换模型。这是现有的问题，乙查清了原因（`kb/docs/claude-code-behavior.md` A19）：claude 的模型目录没有缓存、1.5 秒内没下载完，就只给内置的几个。保护照做：同一个 claude 版本、同一种登录下模型比上次少时，等第一个进程退出后再问一次，以第二次为准。
2. **检查提前返回后，进程的结束没人等。** 清理要挂在驱动自己的登记上，暂停保护和停止 Dispatcher 时能等到它。乙用测试守住。
3. **引用让 Worker 收到更长的文字。** Router 原来就该逐字抄全文，引用只是把它做准，不设新的截断。
4. **Router 不一定会用新参数。** 提示词只写一句规则。己用真实的 claude 走查，看它是不是一步派出；不用就改工具说明，不加强制。
5. **以后库更大时，异常退出后的那次检查会更久。** 现在接受，读数写进 `kb/known-issues.md`。

> 以上是这份 plan 的决定，实现时要偏离就停下来报告。以下是实现细节，可以按实际调整，改的地方写一句原因。

（按 Coordinator『全面性能优化』里用户的话「不要让我做任何产品层面之外的决策，相信你的技术能力和取舍判断」，技术取舍由规划者定，没有留给用户的产品选择。实现时冒出会改变产品行为的选择，停下来问。）

### 逻辑变动

**甲 · 测量命令**

- `apps/server` 新命令 `pnpm agent:latency`，由 `ingest.py`、`funnel.py`、`dispatch.py`、`overview.py` 改成 TypeScript。只读打开 Server 库、设备库，读 `~/.claude/projects` 的会话记录；不落盘任何正文。
- 输出：新会话、恢复、进行中三种情况下各段的 p50、p90、p95（Worker、Router、Issue，按 Agent 分）；Router 从收到一批到第一次派工、到第一个 Worker 开出来；Dispatcher 每次启动到连上的时间；工具调用耗时。`--since`、`--json` 供前后对比。
- 会话记录里的 `api-request`、`call-started` 两种行是「请求发出」「工具开始」的依据。`call-started` 从 Claude Code 2.1.354 起才有，`api-request` 更早的版本就有。没有时该段写「没有数据」，不推算。

**乙 · Claude 启动与检查**

- `SdkSession` 构造环境时，在展开用户环境之前放默认值 `CLAUDE_CODE_MCP_STARTUP_WAIT_MS: '0'`。只在带了 Vibench 的 MCP 服务时放：没带时 claude 本来就不等，放了反而会取消用户标了 `alwaysLoad` 的服务那 2 秒。
- `inspectWith`：拿到账号和模型就返回；关闭输入、结束查询、等进程退出放到后台，由驱动登记，停止时等它们结束。`--version` 和查询同时进行。加 `strictMcpConfig: true`。
- 离线的启动基准 `scripts/start-bench.ts`：真实的 claude 连本机的假 API 和假 MCP 服务，代理指向一个拒绝一切的地址，约一分钟内跑完。原型是 `tmp/2026-12-22-agent-speed/dispatcher-scripts/` 的 `zz-start-bench.ts`、`zz-late-tools.ts`。
- 修 `scripts/claude-runtime-probe.ts`（#131）：驱动把空的 `ANTHROPIC_BASE_URL` 写进 settings 的 env，盖过了探针设在进程环境里的假地址。假地址要放在 settings 那一层。

**丙 · Codex 启动与检查**

- `openThread`：`initialize` 之后，`account/read`、`model/list`，以及需要时的 `collaborationMode/list`、`config/read` 同时发，全部回来并检查通过再 `thread/start`。几个都失败时报告的错误和现在依次发时相同：先账号，再模型，再 plan mode，再配置。
- 开会话不等路由（T22，T10 之后加的）：`account/read` 要等 Codex 联网取路由，开会话改用只读本机登录的 `getAuthStatus`，路由由第一个回合等。先量过总用时才改：本机替身后端把路由固定为 2 秒时，开会话到第一个模型请求发出从中位 5.4 秒降到 4.3 秒，7 对每对都更早（0.6–1.4 秒）；路由立即返回时没有差别。真实网络上，路由返回到开始连模型的空档从中位 0.4 秒降到 0，进程就绪从中位 6.0 秒降到 1.0 秒；到第一个模型请求的总用时被网络波动盖住，看不出差别。
- `inspect`：账号和模型同时读，有答案就返回，关闭进程放到后台，登记方式和乙相同但代码在各自目录里。
- `inspect` 不等路由（T23）：登录、账号标签、模型和版本都从本机读，只有套餐和「登录已失效」要等 `account/read`，最多等 3 秒，答案记给下一次检查。规则见 `kb/docs/dispatcher-internals.md`「检查也不等路由」。

**丁 · 目录不等现场检查**

- `AgentDirectory.list` 的「要不要现场查」从布尔值改成三种：等现场结果、先用好答案并在后台查、只看缓存。后台查沿用 `query` 的合并和 `onCatalogChange`，失败只记日志。
- 好答案：这次 Server 启动以来最近一次完整的、已安装、已登录、没有错误的答案，设备在线，claude 没有被暂停。API Key 的答案按用户分开。
- `agent-selection.ts` 的启动检查、`coordinators.ts` 的 `inspectCatalog` 用第二种。`GET /api/devices/:id/agents` 不带 `refresh` 时也用第二种，带 `refresh=1`、`set_preference` 的重新读取、`preference/reload` 等现场结果。
- 有的调用只问一种 Agent，就不等另外两种。
- 实现时的调整：
  - `list` 只有「先用好答案」（`known`）和「等现场」（`live`）两种。「只看缓存」由原有的 `agentCatalog`、`lastAnswer` 承担，没有调用处需要 `list` 的第三种。
  - 旧答案只用来放行，不用来拒绝：里面没有要的模型，就等现场结果再判断。
  - 几种 Agent 一起问时，全部等完再统一读目录。否则先到的新模型会被旧目录盖住，新建的 Coordinator 收不到模型变化的通知。
  - 新建 Coordinator 时旧答案里没有能当主会话的模型，只补问还没现场问过的 Agent，不把三种重新问一遍。
  - claude 的模型列表可能偏短（乙的调查，A19）：比 Server 记得的上一次少了模型就当场再问一次；换登录或版本后的第一份不算好答案，5 秒后有人用到就在后台再问。
  - 后台查到新答案后，模型页靠 `device.updated` 推送里变了的 `checkedAt` 重读。

**戊 · 重启不做全库检查**

- 正常关库（`close(true)` 成功，`-wal` 不在或是空的）后写 `sessions.sqlite.clean`，内容是主文件的大小和修改时间。实现时加了「或是空的」：macOS 的 SQLite 正常关库后留一个 0 字节的 `-wal`。
- 运行中读写库出过错的，关库时不写标记（实现时加的）：否则下次启动会跳过检查，坏库不再被挪开。
- 打开时先读标记并删掉它，再碰库。标记和文件相符且没有 `-wal` 就跳过 `quick_check`，日志写明跳过；其他情况照旧检查，日志写用时。旧版 Dispatcher 用过之后修改时间会变，自然不相符。
- `device/sync.ts` 的第一次清理（曾一次删 1 万条，堵 0.9 秒）等恢复队列空了再做。

**己 · Router 一次派工到位**

- `open_worker` 加 `new_task { title, content, parent?, depends_on?, quote? }`，和 `task` 二选一。同一个事务里建 Task 并开 Worker，任何一步被拒则都不留下。结果写明 Task 编号，条目的 `links` 同时有 Worker 名和 Task 编号。
- `open_worker`、`message_worker`、`create_task` 加 `quote: string[]`（条目编号），只给 Router。Server 把这些条目的原文接在正文后面，每段标明来源编号和是谁说的。只能引用本 Coordinator 里用户的话、对 Question 的回答和 Worker 的回复；别的被拒并说明原因。文字用 `composer/batch.ts` 的 `userWords` 一类现成的函数取，附件是路径。
- `ToolOutput` 加一个可选的「存下来的参数」：引用已展开，`new_task` 建出的编号写进 `task`。`brief.ts`、`switch.ts`、界面因此不用改。搜索的取词规则（`packages/coordinator/src/search.ts` 和 `apps/web/src/lib/coordinator-search.ts` 两份）加上 `new_task` 的标题和正文。
- 提示词：Router 提示词里「逐字复制整条消息」改成「用 quote 引用」，加一句「给新活开 Worker 时用 new_task」。文字都在 `packages/prompts`，只写核心规则。
- 第一轮写 Status 那句写明和第一次派活放在同一步（实现时加的）：不写的话，Router 用了 `new_task` 仍会先单独写一次 Status，新 Coordinator 的第一次派活还是 3 次模型请求。
- 真实的 Router（Sonnet）对 5 种派活请求各做两轮，到第一个 Worker 打开：新 Coordinator 从 3 次请求降到 2 次，中位 11.6 → 8.3 秒；已经在用的从 2 次降到 1 次，8.6 → 3.7 秒。读数在本机负载约 40–90 时量得，步数不受负载影响。

**庚 · 根目录格式配置**

- `biome.json`：两空格缩进、行宽 120、JS 用单引号。已对仓库全部 2758 个 `.ts`、`.tsx`、`.js` 文件核对，格式化结果和钩子没有配置时的默认格式相同，所以只变快，不改变钩子的行为。仓库现状并不都是这个格式：其中 1069 个（39%）格式化后会变，和以前一样，被 Agent 改到时才整份重排，不主动格式化。钩子从约 17 秒降到 0.2–0.8 秒（中位 0.35 秒，测量时机器负载约 50）。

### 实施步骤

- [x] 庚先合并，其余各块开工时就能用上（T8，`08fc7fc2f`）
- [x] 甲、乙、丙、丁、戊、己同时做，各自合并到 `perf/speed`（2026-12-22 随整轮合回 master，T37）
- [ ] 发布后按「目标」表重量，结果写回本文和 #188（用户 2026-12-23 推迟，等有空再量；步骤在 `kb/next-up.md`）

文件归属：同一个文件只归一块。`apps/dispatcher/src/agents/claude/` 归乙，`agents/codex/` 归丙，`session-store.ts` 和 `packages/sessions/src/device/` 归戊，`agent-directory.ts` 和 `preference/` 归丁，`packages/coordinator/src/tools/` 和 `packages/prompts` 归己。和 Server 那条线相交的有两处：

- `apps/server/src/domain/coordinators.ts` 归它的「合并查询」，丁只改 `inspectCatalog` 和 `readCatalog` 两段。
- `apps/server/package.json`、`kb/docs/server-cli.md`、`kb/next-up.md` 归它的「测量」，甲只各加一段。

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 1 | `scripts/start-bench.ts`，改动前后各跑一遍；乙再用 `pnpm stack` 对真实的 claude 走一条 Issue 和一个 Coordinator |
| 2 | 假设备测试：检查永远不回，新建 Coordinator、`initial_instructions`、启动 Issue 仍完成；回来的模型不同，打开的 Coordinator 跟上；坏答案和手动刷新会等 |
| 3 | 替身进程测试：检查返回后进程仍不退，触发暂停保护、停止驱动，进程都被结束，登记清空 |
| 4 | 临时目录里的真实库：正常关、强制结束、改大小、改时间、留着 `-wal`、标记内容坏了，逐种断言有没有检查；损坏的库仍被挪开。再在 live 设备库的副本上量开库用时 |
| 5 | 现有的 Codex 握手测试不改断言通过；加一条：三个请求的回应按任意顺序回来，发 `thread/start` 前都已检查，报的错误和依次发时相同 |
| 6 | 工具测试：建和开同成同败；引用文字和原条目逐字相同（固定种子的 property test）；`pnpm stack` 对真实的 claude 派一次新活，看 Router 用几步 |
| 7 | `pnpm agent:latency` 在 live 库上只读跑一次，和 Python 脚本同一时间段的读数对比 |
| 发布后 | `pnpm agent:latency --since <发布时间>`，至少有 30 条新 Worker 会话后和「目标」表对比 |

### 统一计时

2026-12-22 21:56–22:10，T35。用户离开后量，负载 1.8–3.6，同时有一条别的调研会话在工作。新的是 `1c7d72445`，旧的是 `2499808dc`，claude 2.1.354，不花额度：

| 目标 | 读数 | 结论 |
|---|---|---|
| Claude 检查，中位 ≤1000 毫秒 | 1509 → 160 毫秒（交替各 10 次）；单独量 141 毫秒 | 达到 |
| 用户有一个要 3 秒才起来的 MCP 时，从打开会话到第一个请求 ≤1000 毫秒 | 94 毫秒；旧的做法是 3126 毫秒 | 达到 |

用户自己设了等 MCP 2 秒的，照旧等（2114 毫秒）。慢的那个服务连上以后，它的工具搜得到、调得通。

### 真实走查（2026-12-22，T35）

在合并后的 `perf/speed`（`b3a9423ae`）上，用 `pnpm stack` 的隔离环境、编译出的 Dispatcher、真实的 claude 2.1.354（第一项用 `claude-sonnet-5-5`，其余是 `claude-sonnet-5-6`）。机器同时有别的任务，负载 5–40。

| 走查 | 看到的 |
|---|---|
| `e2e-real.ts`（会话普通优先级、命令降级，[plan](2026-12-22-process-priority.md)） | 全部通过，1 分 50 秒 |
| 基本一圈（开 Worker、交回、总结） | Worker 交回一次，Router 收尾；命令全部做完，副本和设备库逐条相同 |
| C2d 丢了后台任务，自动恢复 | 确实遇到了 claude 的空回合。只交回一条「alpha 知道了」，Router 只被叫醒一次，「Continue.」归在这个回合名下，回合数是 2 |
| C2d 五分钟内再丢一次 | 没有自动恢复（`resumed_recently`）。Router 看到后自己给 alpha 发了一句，把它带了回来，又遇到一次空回合；Router 前后说了两句，正好交回两条，各归各的 |
| C2e 设备重启过 | 只重启 Dispatcher 时不说。换了开机编号后，第一批末尾说一次「The device restarted at …」，时间与系统记录相同，存下来的批次里没有，下一批不再说 |
| 断网时的 Codex | 见 [codex-reconnect](2026-12-22-codex-reconnect/index.md) 的实施步骤 |
