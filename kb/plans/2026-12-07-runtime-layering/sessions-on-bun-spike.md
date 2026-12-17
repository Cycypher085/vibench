---
created: 2026-12-07
tags:
  - architecture
  - sessions
  - bun
  - sqlite
  - spike
---

# 实验：在 Bun 里直接运行会话包

[总 plan](index.md) 的第 3 期。不依赖别的期。它的结果决定第 4、5、6 期的技术设计怎么写。

## PRD

### 背景

后面三期（Server 上 Bun、会话包搬到设备侧、Issue 改用会话包）都建在几个没验证过的假设上。这些假设错了，方案就要改，所以先花两三天把它们试出来，再写那三期的技术设计。

这是一次实验，不是交付：代码只放在 `experiments/` 里，不改产品的任何文件，做完留下的是结论。

### 目标

下面九个问题各有一个带证据的答案。

### 要回答的问题

| # | 问题 | 答案决定什么 |
|---|---|---|
| Q1 | 会话包不改代码，能不能在 Bun 上运行？Bun 自带的两种 SQLite 接法（兼容 Node 的那一种、Bun 自己的那一种）各自行不行？ | 第 4 期用哪种接法；第 5 期设备侧的库怎么开 |
| Q2 | 会话包和 Coordinator 包的测试搬到 Bun 的测试框架，要改多少？哪些写法 Bun 没有？ | 第 4 期的工作量和做法 |
| Q3 | 会话包直接调 driver（不经网关和协议）时，回放同一份录下的会话，交出的事件和时间线和现在是否一致？ | 第 5 期的做法是否成立 |
| Q4 | 直接调 driver 之后，会话包里哪些代码不再被走到？ | 第 5 期能删掉多少为跨网络而写的代码 |
| Q5 | macOS 上 Bun 用的是系统自带的 SQLite，和 Node 自带的那份差在哪？拿 live 库的副本，完整的迁移链、完整性检查、两个进程同时读写，结果是否一致？ | 第 4 期用系统的 SQLite 还是随包带一份 |
| Q6 | 会话包每条事件一个事务地写进 SQLite，和 Dispatcher 现在每条事件一次强制落盘相比，耗时差多少？ | 第 5 期事件日志和会话包的 outbox 要不要合成一份 |
| Q7 | Coordinator 包、会话包、driver 放进一个进程，不要 Server 和 Dispatcher，能不能开一个 Coordinator 并让 Router 回复一句？卡在哪里？ | 独立的 Coordinator 离现在还差什么；后面几期别堵死它 |
| Q8 | Server 自己和 Node 绑得最紧的几处，在 Bun 上行不行？包括：Server 的测试里那些假时钟和替身的写法；HTTP 和 WebSocket 的入口；推送通知；已有密码的校验 | 第 4 期是「换运行时」还是「重写入口层」；Server 的测试怎么迁 |
| Q9 | Server 迁到 Bun 之后安装包怎么打，各种打法有多大？ | 第 4 期的打包方式；「安装包变小」能小多少 |

### 产出

- 一份结论笔记，放在 `kb/notes/`，每个问题一节：结论、证据在哪、对后面哪一期有什么影响。
- 实验的脚本留在 `experiments/sessions-on-bun/`，带一份说明怎么重跑。
- 证据（输出、对比结果）放在这次任务的 `tmp/` 目录。
- 第 4、5、6 期的 spec 里「等第 3 期」的地方据此补全。

### 不做的事

- 不改 `apps/`、`packages/` 下的任何文件。测试要改才能跑的，复制一份到实验目录里改。
- 不碰 dev 和 live 正在运行的 Server、Dispatcher。live 的库只读，用它的副本。
- 不追求实验代码的质量，不写成以后能直接用的样子。
- 一个问题超过半天还没有结论，就记下卡在哪，往下做。

### 验收标准

1. 结论笔记里 Q1 到 Q9 各有一节，每节的结论后面跟着可以打开看的证据。
2. 没有答案的问题写明了卡在哪、还要什么才能答。
3. `git status` 里除了 `experiments/sessions-on-bun/` 和 `kb/` 没有别的改动。
4. 第 4、5、6 期的 spec 已按结论更新，或者写明为什么结论不足以更新。

## Tech Design

### 现状

**会话包需要 host 给什么、host 要调什么**

- `createSessions(host)` 在 `packages/sessions/src/sessions.ts` 第 87 行，host 的接口在 `src/host.ts` 第 35–79 行。数据库是同步的 drizzle 连接（`SessionsDb`）。
- host 要主动调的：`handleEvent(deviceId, event)`（返回要确认的 seq）、`reconcile(hello)`、`deviceReady(deviceId)`、`recoverAfterRestart()`、`tick(now?)`。使用者用 `onEvent(owner, fn)` 登记，在自己的事务里 `consume(tx, id)`。
- Server 的接法在 `apps/server/src/domain/agent-sessions.ts`：`runnerOf(gateway)`（第 167–211 行）把 `SessionRunner` 的七个方法各转成一条协议命令；`apps/server/src/runtime.ts` 把网关的 hello、ready、事件交给包，每秒 `tick` 一次。

**包的测试设施**

- `packages/sessions/test/support/db.ts` 用 `drizzle-kit` 从 schema 生成建表语句，开 `node:sqlite` 的内存库，用 `drizzle-orm/node-sqlite` 包一层。
- `test/support/host.ts` 的 `rig()` 给出内存库、假时钟、`FakeRunner` 和一台连着的设备；`test/support/play.ts` 的 `play(r, name)` 按 `test/fixtures/` 里的录制回放。录制共 11 份（claude 8 份、codex 3 份），格式是 `{agent, source, note, steps[]}`。
- 会话包的 35 个测试文件没有用任何 `vi.*`（假时钟是自己的 `Clock`），用到的 vitest 专有写法只有 `it.each`、`describe.each`、`it.skipIf`。Coordinator 包的 36 个测试文件用了 `vi.spyOn` 3 次、`toMatchFileSnapshot` 19 次、`onTestFinished` 2 次、`expect.soft` 3 次、`it.each` 25 次。两边都用 `fast-check`。

**Dispatcher 这边能直接调的**

- `SessionManager`（`apps/dispatcher/src/session-manager.ts`）的构造参数是 `drivers: DriverRegistry`、`events: EventLog`、`log: Logger`，对外有 `start`、`send`、`interrupt`、`stop`、`answer` 等，参数就是协议的 payload。`recordDriverEvent`（第 295–336 行）把 driver 的事件转成协议事件交给 `EventLog.append`。
- `EventLog` 可以不带磁盘：测试里是 `new EventLog()` 加 `events.online(send, [])`（`apps/dispatcher/test/session-manager.test.ts` 第 27–30 行），`send` 收到的就是带 seq 的协议事件。
- `project.status` 的实现是 `projectStatus`（`apps/dispatcher/src/commands/project.ts` 第 26 行）。
- 不花额度的替身：`apps/dispatcher/test/support/fake-driver.ts` 的 `FakeDriver`（测试用 `FakeAgentSession` 的 `message`、`request`、`exit` 驱动会话）、`fake-sdk.ts` 的 `FakeSdk`。

**SQLite 和迁移**

- `drizzle-orm` 是 `1.0.0-rc.4`，装好的包里 `bun-sqlite` 和 `node-sqlite` 两个入口都有。
- Server 开库在 `apps/server/src/db/client.ts` 的 `openDatabase`（第 41 行）：`PRAGMA journal_mode = WAL`、`busy_timeout = 5000`，没有设 `synchronous`。迁移是自己实现的，逐条在一个事务里执行，目录是 `apps/server/drizzle`，现有 76 条。迁移前的备份和管理命令的快照用的都是 `VACUUM INTO`（`client.ts` 第 154 行、`apps/server/src/cli/db-tools.ts`），没有用 SQLite 的 `backup()`。

**Server 的入口层和别的 Node 专有依赖**

- HTTP：`@hono/node-server` 的 `createAdaptorServer`（`apps/server/src/runtime.ts` 第 34 行）和 `getRequestListener`（`http/web-entry.ts`、`http/device-entry.ts`）；静态文件用 `sirv`。
- WebSocket：`ws` 的 `WebSocketServer({ noServer: true })` 加 `handleUpgrade`（`apps/server/src/gateway/gateway.ts` 第 96–123 行），由 `runtime.ts` 第 369 行在 HTTP 的升级请求上调。连中转用的是 `ws` 的客户端（`apps/server/src/relay/` 下的 `connector.ts` 等）。
- 推送通知：`web-push`（`apps/server/src/domain/push.ts`）。
- 密码：`node:crypto` 的 argon2（`apps/server/src/auth/password.ts`）。审阅这份 plan 的 agent 在本机看过，Bun 1.4.2 导出了这个函数；和 Node 24 算出的哈希是否互认没有验。
- Server 的 198 个测试文件里用得多的 vitest 专有写法：`vi.advanceTimersByTimeAsync` 49 处、`vi.fn` 45、`vi.spyOn` 36、`vi.advanceTimersByTime` 29、`vi.useFakeTimers` 21、`vi.waitFor` 19、`vi.stubEnv` 14、`vi.mock` 6。

**安装包**：现在是 esbuild 打好的 Server、一份 Node、Web 的产物、迁移，加 Dispatcher 和命令行两个 Bun 编译的二进制（各约 60 MB），解压约 250 MB。launchd 下的隐私授权记在 `bin/vibench` 名下：Server 和 Dispatcher 都由 `vibench service-run` 启动（`kb/plans/2026-11-13-release-install/release-package.md` 的验收记录）。子设备另外从 Server 下载一个单独的 Dispatcher 二进制。
- Bun 1.4.2 的文档写明：`node:sqlite` 完整实现；macOS 上用系统的 `libsqlite3.dylib`；`backup()` 是同步的。
- Dispatcher 现在的落盘代价（2026-10-10 在这台机器上量的）：200 条 8.1 KB 的事件，每条同步追加中位 4.084 ms；每次确认后的裁剪约 4 ms。

**实验目录**

- `experiments/` 不在 pnpm workspace 里，有自己的 `package.json` 和 `mise.toml`，说明在 `experiments/AGENTS.md`。现有的实验没有引用 workspace 包的先例。

### 方案

在 `experiments/sessions-on-bun/` 里写一个最小的 host：Bun 进程里开一个 SQLite 库，`createSessions` 接上一个直接调 `SessionManager` 的 `SessionRunner`（下面叫本地 runner），driver 用替身回放录制。同一份录制再用包现有的测试设施跑一遍，两边交出的事件和时间线逐条对照。别的问题各用一个小脚本回答。

| # | 决定 | 理由 | 否决的备选 |
|---|---|---|---|
| E1 | 本地 runner 调 `SessionManager`，不直接调 driver | `SessionManager` 已经把 driver 的事件转成带 seq 的协议事件，正好是 `handleEvent` 要的；实验要回答的是「去掉网络之后」而不是「重写这一层」 | 直接接 `AgentDriver`：要先决定事件的新形状，那是第 5 期的设计 |
| E2 | Q3 用对照的办法：同一份录制，一边走现有的 `rig()` 加 `FakeDevice`，一边走本地 runner 加 `FakeDriver`，比较 outbox 事件和 item | 两份实现必须一致的事，用对照测试 | 对着手写的期望值重写一遍测试 |
| E3 | 通过相对路径引用仓库里的包，drizzle 解析到 `packages/sessions/node_modules` 里的那一份 | 实验目录不在 workspace 里；两份 drizzle 可能不认彼此的对象 | 把实验目录加进 workspace：会改根目录的配置 |
| E4 | Q7 和 Q3 里要真实 Agent 的地方用 Sonnet，各最多跑两次 | 真实的测试默认用 Sonnet；额度有限 | 全部用替身：Q7 问的就是真实的 Router 能不能回 |
| E5 | 每个问题限时半天 | 这是实验，结论「卡在某处」也是答案 | 做到全部跑通为止 |

### 逻辑变动

全部新增在 `experiments/sessions-on-bun/`，按问题分脚本：

- **Q1**：一个脚本分别用 `node:sqlite` 加 `drizzle-orm/node-sqlite`、`bun:sqlite` 加 `drizzle-orm/bun-sqlite` 开内存库，照 `test/support/db.ts` 的办法建表，然后 `createSessions`，开一条会话、送一条输入、喂一个回合的事件，看事务（含嵌套的 savepoint）和读写是否正常。
- **Q2**：把两个包的测试目录复制到实验目录的临时副本，用 `bun test` 跑。先原样跑，记下失败的类别；再逐类处理（改 import、换掉 Bun 没有的写法），记下每一类改了多少处、有没有改不了的。重点看 `toMatchFileSnapshot`、`onTestFinished`、`expect.soft`、`it.skipIf`、`fast-check` 和从 `vitest` 的 import。
- **Q3**：本地 runner 的每个方法：`start`、`send`、`interrupt`、`stop`、`answer` 调 `SessionManager` 的同名方法，把抛出的错误转成 `RunnerResult`（照 `runnerOf` 的写法）；`gitStatus` 调 `projectStatus`；`online` 恒为真。`EventLog` 的 `send` 回调里调 `sessions.handleEvent`，再按返回的 seq 确认。启动时依次 `reconcile`（空的 hello）、`deviceReady`、`recoverAfterRestart`，之后用假时钟调 `tick`。回放时按录制的 step 驱动 `FakeAgentSession`。对照脚本输出两边的事件序列和 item 的差异。
- **Q4**：Q3 的回放带上覆盖率跑，列出 `lane.ts`、`reconcile.ts`、`gates.ts`、`wait.ts`、`turn.ts`、`end.ts`、`outbox.ts` 里没被走到的行，逐段标注是「只为跨网络而存在」还是「回放没覆盖到」。
- **Q5**：
  - 两个运行时各查一次 `sqlite_version()` 和编译选项。
  - 用只读连接把 live 的库备份到 `tmp/`，在副本上做：Bun 下 `PRAGMA integrity_check`；Node 和 Bun 各自从空库跑完整的迁移链（调 `openDatabase`），比较两边的 `.schema`；一个 Node 进程和一个 Bun 进程同时读写同一个副本，看 `busy_timeout` 下有没有报错。
  - 在副本上量 Bun 下 `VACUUM INTO` 的耗时（升级时的快照就是它）。
  - 回滚的那条路：Bun 加系统 SQLite 往副本里写一些数据之后，换 Node 加自带的 SQLite 打开它、读、做一次 `VACUUM INTO` 和完整性检查。升级失败要退回旧版本时走的就是这条路。
- **Q6**：照 2026-10-10 那次的量法（200 条 8 KiB 的事件），量会话包 `handleEvent` 每条的耗时，`synchronous` 取 NORMAL 和 FULL 各一组，另加一组打开 `fullfsync`。和 4.084 ms 那个数放在一张表里。另外在 WAL 加 NORMAL 下，写到一半时用 SIGKILL 结束进程，重开后看已经提交的事务丢没丢：进程被杀不丢、只有整机掉电才可能丢的话，NORMAL 可能就够用。
- **Q7**：一个进程里 `createSessions`（本地 runner，真实的 Claude driver）加 `createCoordinators`（`packages/coordinator/src/index.ts` 第 147 行），照 `apps/server/src/domain/coordinators.ts` 第 92–109 行给 host 的各个字段；用 Hono 挂 `/mcp/:coordinatorId/router` 和 `/worker`（参照 `apps/server/src/http/mcp.ts` 的 `coordinatorMcp`，它依赖 Server 的 `AppError`、`Logger` 和读请求体的函数，实验里各给一个最小的替身）。开一个 Coordinator，送一句话，等 Router 回复。记下每一处不得不从 Server 搬过来或造替身的东西，这张清单就是答案。

- **Q8**，四个小脚本：
  - 测试：从 `apps/server/test/` 挑 3 到 5 个有代表性的文件复制到实验目录，要盖住假时钟（`vi.useFakeTimers` 加 `advanceTimersByTimeAsync`）、`vi.waitFor`、`vi.mock`、`vi.stubEnv` 和 `test/support/` 的 harness，用 `bun test` 跑。记下哪些写法 Bun 直接支持、哪些要换。
  - 入口：一个最小的服务，用 `createAdaptorServer` 起 HTTP、`getRequestListener` 接一个 Hono 应用、`sirv` 发一个静态文件、在升级请求上用 `WebSocketServer({ noServer: true })` 的 `handleUpgrade` 接一条 WebSocket，并用 `getConnInfo` 读对端地址。再用 `ws` 的客户端连一个故意拒绝升级的地址，看拿不拿得到状态码（`apps/dispatcher/AGENTS.md` 记过 Bun 自带的 WebSocket 客户端只看得到 1002，这里要确认 `ws` 这个库的客户端在 Bun 下是不是一样，它关系到连中转时的报错）。
  - 推送：用 `web-push` 向一个本机的假接收端发一条，对比 Node 下发出的请求（头和加密后的长度）。
  - 密码：Node 24 用 `apps/server/src/auth/password.ts` 的参数算一个哈希，Bun 下校验；反过来再做一次。
- **Q9**：分别打出三种包并量大小：Server、Dispatcher、命令行各一个 Bun 二进制；三者合成一个多入口的二进制；Server 和命令行合一、Dispatcher 单独。每种都记：解压后的总大小、迁移和 Web 的产物放在哪、怎么被找到（编译后 `import.meta.dirname` 不能用）。只量大小和可行性，不做签名和安装。

实验说明写在 `experiments/sessions-on-bun/README.md`：怎么准备、每个脚本回答哪个问题、怎么运行。

### 实施步骤

- [x] 建实验目录，解决对仓库里包的引用（E3），Q1 的脚本能开库。
- [x] Q1、Q5、Q6（都只和 SQLite 有关，可以一起做）。
- [x] Q2。
- [x] 本地 runner，Q3 的对照，Q4 的覆盖率。
- [x] Q7。
- [x] Q8、Q9（只和第 4 期有关，可以和上面几步分开做）。
- [x] 写结论笔记；更新第 4、5、6 期的 spec。

### 测试与验证

实验本身不写产品的测试。每个问题的证据：

| 问题 | 证据 |
|---|---|
| Q1 | 两种接法各自的运行输出 |
| Q2 | 原样跑的失败清单；每类改动的处数；改完后的通过数 |
| Q3 | 11 份录制各自的对照结果（一致，或差在哪一条） |
| Q4 | 覆盖率报告和逐段的标注 |
| Q5 | 两个版本号和编译选项；完整性检查的输出；两边 `.schema` 的 diff；并发读写的输出；`VACUUM INTO` 的耗时；回滚那条路的输出 |
| Q6 | 一张耗时的表；被杀之后重开的核对结果 |
| Q7 | Router 的回复（或卡住的位置），和搬过来的东西的清单 |
| Q8 | 每个测试文件的结果和要换的写法；入口脚本的输出；两个运行时发出的推送请求的对比；两个方向的密码校验结果 |
| Q9 | 三种打法各自的大小和资源的放法 |

安全上要守的（实现前先读对应的文档）：

- 真实的 claude 必须走代理（`kb/docs/claude-safety.md`）。
- 实验用临时的 `VIBENCH_HOME`，不写 `~/.vibench` 和 `~/.vibench.dev`。
- 只结束自己启动的进程，不 `pkill` 任何 claude 或 codex。
- live 的库只用只读连接读和备份，不读密钥文件。

### 风险与待定

- **Q2 可能卡在把测试原样喂给 Bun 这一步**：从 `vitest` 的 import 在 Bun 下怎么处理没有查清。卡住就先手改 import 再往下。
- **Q3 的对照可能因为时序而不是逻辑出现差异**：两边喂事件的节奏不同。出现差异时先看是不是同一批事件换了先后。
- **`FakeDriver` 是 Dispatcher 测试里的替身**，它的行为和真实 driver 有出入的地方会带进 Q3 的结论，所以另用真实的 claude 跑一次最基本的场景作为抽查。
- **Q5 只在这一台 Mac 上量**。别的 macOS 版本的系统 SQLite 不同，结论要写明量的是哪个版本。
