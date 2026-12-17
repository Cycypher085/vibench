---
created: 2026-12-07
tags:
  - runtime-layering
  - bun
  - sessions
  - sqlite
  - release
  - spike
---

# 第 3 期实验的结论：会话包在 Bun 上、Server 上 Bun、打包

[总 plan](../plans/2026-12-07-runtime-layering/index.md) 第 3 期（[实验 spec](../plans/2026-12-07-runtime-layering/sessions-on-bun-spike.md)）九个问题的结论，给写第 4、5、6 期技术设计的人看。每节是结论、决定设计的数字、证据、对哪一期有什么影响。

实验在 2026-12-07 做，Bun 1.4.2、Node 24.18、macOS 26.7.1，只在 Atlas 一台机器上量过。两份实验记录是 rl-p3-sessions（私有归档 2026-12-07-rl-p3-sessions.md）（Q1、Q3、Q4、Q7）和 rl-p3-server（私有归档 2026-12-07-rl-p3-server.md）（Q2、Q5、Q6、Q8、Q9），细节和全部数字在那里；脚本在 `experiments/sessions-on-bun/`（[说明](../../experiments/sessions-on-bun/README.md)）。

**证据路径**：下文的「证据」都相对于 `tmp/2026-12-07-runtime-layering/`。`tmp/` 不进版本库，迟早会被清掉，所以决定设计的数字都抄在本笔记里；证据没了可以用实验脚本重跑。

## 一眼看完

| # | 问题 | 结论 | 主要影响 |
|---|---|---|---|
| Q1 | 会话包不改代码能否在 Bun 上跑 | 能，`bun:sqlite` 和 `node:sqlite` 两种接法都行，结果逐字段一致 | 接法不受会话包限制；设备侧用 `bun:sqlite` |
| Q2 | 两个包的测试搬到 `bun test` | 会话包 401 个原样全过；Coordinator 包 376 个补一个约 150 行的兼容层后全过 | 第 4 期测试迁移量小 |
| Q3 | 直接调 driver，事件和时间线是否一致 | 11 份录制全部一致；但有一个 open 时第一条输入丢失的竞态 | 第 5 期做法成立，竞态必修 |
| Q4 | 直接调用后包里哪些代码走不到 | 只为网络存在的约 100–120 行，约 2% | 第 5 期不省代码，总 plan 的「两成」说法改掉 |
| Q5 | 系统 SQLite 与 Node 自带的差在哪 | 兼容，回滚可行；Bun 下 `synchronous` 默认 NORMAL（Node 是 FULL） | 第 4 期显式设 FULL |
| Q6 | 每条事件一个事务 vs 强制落盘 | 0.6–0.9 ms 对 4 ms；进程被杀不丢 | 第 5 期事件日志和 outbox 可以合成一份 |
| Q7 | 一个进程里能否让 Router 回复 | 能；13 处要搬或造替身 | 第 5 期别把三样东西写死在 Server |
| Q8 | Server 绑 Node 最紧的几处 | 「换运行时」而非「重写入口层」，但 5 处行为不同必须改，其中 `undici` 代理在 Bun 下被忽略 | 第 4 期必改清单 |
| Q9 | 打包方式和大小 | 全部合成一个：解压约 80 MB、tar.gz 约 29 MB；Server 和命令行合一 144 MB；三个独立二进制 203 MB | 打包方式要用户定，推荐 Server 和命令行合一 |

## Q1：会话包在 Bun 上运行，两种 SQLite 接法

**结论**：能，两种都行。`bun:sqlite` + `drizzle-orm/bun-sqlite` 与 `node:sqlite` + `drizzle-orm/node-sqlite` 在 Bun 下都通过了事务提交与回滚、嵌套 savepoint、开会话、送输入、带工具调用的回合、`turn_ended`、停止；Node 24 下跑同一脚本做对照，结果相同。Q3 的 11 份录制在两种接法下交出的事件、item、输入状态逐字段一致。两种 drizzle 库都能不经转换赋给 `SessionsDb`。

两种接法共同的一点：事务回调写成 `async` 时 drizzle 都不报错、照样提交，所以 Coordinator 总 plan 的 K11「事务回调不 await」仍只能靠约定守。

**证据**：`rl-p3-sessions/q1/`（`run-bun.txt`、`run-node.txt`、`typecheck.txt`），`rl-p3-sessions/q3/run.txt`。

**影响**：
- 第 4 期：会话包不限制接法，`SessionsDb` 类型不用改。Server 用哪种见 Q5 的影响。
- 第 5 期：设备侧直接用 `bun:sqlite`。

## Q2：会话包和 Coordinator 包的测试搬到 `bun test`

**结论**：几乎不用改。

| 包 | `bun test` 原样 | 加兼容层 | 耗时 bun / vitest |
|---|---|---|---|
| sessions | 401/401 | — | 3 s / 12 s |
| coordinator | 358/376 | 376/376 | 6–9 s / 14 s |
| http、prompts、protocol、noise | 全过（209、255、490、35） | — | |
| connection | 209/210（`it.each` 的一行是空数组，被当成 `done`） | | |
| home | 1 个文件级错误（`it.runIf` 没有） | | |

Coordinator 原样失败的三类：`toMatchFileSnapshot` 没有（19 处）、`expect.soft` 没有（3 处）、**Bun 1.4.2 的 bug：`toMatchObject` 带非对称匹配器通过之后，把匹配器写回被检查的对象**（4 个测试）。前两类由兼容层补（故意改坏快照能让测试失败，不是空过）；第三类兼容层先复制对象再比。这个 bug 只会让断言之后的读取出错，不会让本该失败的断言通过。全仓库这种写法 Server 76 处、Coordinator 48、protocol 4、sessions 1。

Bun 缺的写法集中在 Server：`expect.poll` 69 处、`vi.advanceTimersByTimeAsync` 49、`vi.waitFor` 17，见 Q8。

**证据**：`rl-p3-server/q2/`（原样与兼容层的日志、`usage.md` 各包写法的处数、`snapshot-negative.log`）；兼容层 `experiments/sessions-on-bun/server/lib/vitest-shim.ts`；bug 的独立复现 `experiments/sessions-on-bun/server/q2/to-match-object.test.ts`。

**影响**：第 4 期的 B4 有了依据（见 Q8 之后的「第 4 期的测试」）；B8 说的「小测试工具」规模约 150 行，就是这个兼容层的正式版。

## Q3：直接调 driver 时，事件和时间线是否一致

**结论**：一致，第 5 期「会话包经 `SessionManager` 直接调 driver」成立。前提是先修一个竞态。

- **对照**：一边是会话包测试的 `FakeRunner` + `FakeDevice`（现在网关的替身），一边是本地 runner：同一进程里调 Dispatcher 的 `SessionManager`，`EventLog` 不落盘，`send` 回调里调 `handleEvent` 并立即确认。11 份录制（claude 8、codex 3）的事件、item（带 detail）、输入状态、打断的返回、发出的命令顺序、会话状态全部一致，只差事件的 `ts`（`EventLog` 用墙上时钟，`FakeDevice` 用假时钟，带进 `contextUsage.at` 和 `promptCacheExpiresAt`）。在本地那边故意丢一个事件，对照报出 7 处差异，说明对照有效。
- **本地 runner 约 150 行**；会话包、`SessionManager`、`EventLog` 都不用改。
- **竞态**：SDK driver（和测试的 `FakeDriver`）在 `open()` 里就发 `started`。本地 runner 同步交付事件时，会话包在同一个调用栈里把会话记成 running，随后的 `queueMicrotask` 就把 open 时排着的输入发出去；这时 `SessionManager.open` 还没从 `await opened` 回来，`session.agent` 是空的，`agentOf` 抛 `session_not_found`，第一条输入丢失。经网络时命令要绕 Server 一圈，自然排在 open 之后，所以没暴露过。确定复现：`sync` 和 `microtask` 交付都丢，隔一次事件循环（`macrotask`）不丢。Router 的 batch 正是 open 时排着的输入，同步交付下 Router 停在 `input_failed`。
- 真实 claude（Sonnet、走代理）抽查：撞上竞态一次；隔一次事件循环交付后回复 `PLAIN-OK`。

**证据**：`rl-p3-sessions/q3/`（`run.txt` 11/11 一致、`run-macrotask.txt`、`break-run.txt`、`race-run.txt`、`outcomes/`）；真实运行 `rl-p3-sessions/q7/plain-2026-12-07T04-20-02-947Z/`（撞上竞态）、`plain-2026-12-07T04-24-15-316Z/`（成功）。复现测试 `experiments/sessions-on-bun/sessions/q3-race.test.ts`。

**影响**：
- 第 5 期必须修竞态，修法和测试写在 [sessions-on-device](../plans/2026-12-07-runtime-layering/sessions-on-device.md)。
- 第 5 期要定事件的 `ts` 由谁打。
- 第 6 期 Issue 的第一句话同样是 open 时排着的输入，第 5 期修好就一起解决。

## Q4：直接调用之后，会话包里哪些代码走不到

**结论**：会话包里只为跨网络存在的代码约 100–120 行，占 `src/` 约 5,750 行的 2%。总 plan 原来写的「`lane`、`reconcile`、`gates`、`wait`、`turn`、`end`、`outbox` 共 1010 行、搬家能省的上限两成」高估了：这些文件里绝大部分本地照样会走到。

- 只为网络的：hello 里的已确认 seq、补发和追上（`reconcile.ts`、`turn.ts` 的 `resending`）；`NO_ANSWER` 一组（`unknown` 输入、`input_unknown`、`replayGraceMs`）；`dispatcher_offline`；启动超时；空闲释放的停止没回答就撤回；`kill` 的两个网络来源；协议帧校验；按 seq 去重；`gates.ts` 里 `online()`、`notReady`、`replays` 三个条件（会执行，本地恒放行）。
- 本地仍要的：Claude 暂停这道门、`shutting_down`、`session_not_found` 的处理、恢复队列、空闲释放、git、启动和恢复失败、进程重启后把 `sending` 的输入记成 `unknown`。
- 为网络写的大头在包外：Server 的网关命令层和 `runnerOf`，Dispatcher 的 `EventLog` 窗口、补发、确认，`EventStore` 和 hello。

**方法**：`bun test --coverage` 跑 11 份录制的回放和 8 个本地场景（resume、启动失败、真实 git 仓库、拒绝请求、打断、空闲释放后续上、整个进程死掉再起来、Claude 暂停与解除），对没走到的每一段逐段标注。

**证据**：`rl-p3-sessions/q4/annotation.md`（逐段表格）、`q4/coverage-local-all/lcov.info`、`q4/run-local-all.txt`（19 pass）。

**rl-p3-sessions 的推测，和我对着代码的判断**：推测是「网络边界挪到设备侧的包 ↔ Server 之间以后，交给 Server、确认、断线补发会换个形状回来，总量不会净减」。对着代码看，这个推测成立，而且还要多一样：

- **补发换个形状回来，但不另起一份落盘的日志。** outbox（`packages/sessions/src/outbox.ts`）本来就是和起因同一个事务写下、按会话排序、认领一次的队列，缺的只是「认领发生在另一台机器上」。设备按会话推最早一条没认领的事件，Server 的使用者在自己的事务里处理并记下这条会话已处理到的 outbox 编号，回确认，设备再标成已认领；断线重连后从第一条没认领的接着推，Server 跳过编号不大于已处理的。这和今天 `EventLog` 的 seq / ack 加 Server 记的已确认 seq 是同一个形状，只是建在 outbox 上。
- **副本同步是新的，而且不是只追加。** item 写下之后还会被改：`attribution.ts`（回合归属、`turnUnknown`）、`ingest.ts`、`store.ts`、`context.ts` 都有 `update(asItems)`；`as_sessions` 也一样。所以 Server 上的副本不能只按递增编号追加，要按「会话 ID + 编号」覆盖写，并且设备要知道哪些行改过还没推上去（每条会话一个变更序号，或每行一个版本）。今天 Server 握着正本，没有对应的代码。
- **命令的待送是新的**：Server 往设备送的输入要先在 Server 落一行、按输入 ID 幂等地送、等答复（第 5 期问题 1）。今天网关是一问一答，不留待送。
- **净结果**：第 5 期本身代码是净增的。Dispatcher 的落盘 `EventLog`、网关的原始事件入口在第 5 期还要留给 Issue 的会话（D3），到第 6 期才删。

**影响**：
- 第 5 期不为删代码而改会话包，包里网络那 2% 先留着，本地 `online()` 恒为真。
- 总 plan 现状里「两成」的说法改成 2%，第 5 期「收益不是代码变少」的说法不用改，反而更确定；补一句第 5 期本身净增、第 6 期才删。

## Q5：系统的 SQLite 和 Node 自带的那份

**结论**：兼容。迁移链、库文件、两个进程同时读写、回滚那条路都没有差别。要改的是两处默认值，以及不能依赖关库写回 WAL。

| | Node 24.18 | Bun 1.4.2（系统 `libsqlite3`） |
|---|---|---|
| 版本 | 3.53.1 | 3.51.0（`node:sqlite`、`bun:sqlite` 是同一份） |
| WAL 下 `synchronous` 默认 | FULL（2） | **NORMAL（1）** |
| `checkpoint_fullfsync` | 0 | 1 |
| `journal_size_limit` | -1 | 32768 |

- 迁移链：空库两边跑完 76 条，`.schema` 无差异。live 副本（881 MB，停在第 64 条）两边各往前迁 12 条（Node 7.9 s、Bun 7.1 s），完整性 ok、外键无问题、逐表行数和逐表内容的哈希相同。
- 并发：一个 Node 进程和一个 Bun 进程同时各写 1000 个事务，0 个错误。
- `VACUUM INTO`（881 MB）：Bun 4.4–8.4 s，Node 4.2–5.7 s，机器负载在 3 到 13 之间波动，数不精确。
- 回滚：Bun 迁移并写过的库，安装版自带的 Node（24.18）经 `openDatabase` 打开、读、写、`VACUUM INTO`、完整性检查都通过。
- **关库不写回 WAL**：Bun 的 `node:sqlite` 在库上还有没释放的预编译语句时，`close()` 没真正关掉，WAL 留在 `-wal` 里，只拷主文件会丢数据。drizzle 会缓存语句，所以 Server 的库几乎总是这种情况。备份、升级快照用 `VACUUM INTO`，不受影响；受影响的是「建模板库、关掉、拷主文件」的测试（`verification-remove.test.ts`）。`bun:sqlite` 没有这个问题。

**证据**：`rl-p3-server/q5/`（`versions.jsonl` 版本和编译选项、PRAGMA、schema diff、迁移、并发、`VACUUM INTO`、回滚的输出），`rl-p3-server/q8/close-copy.jsonl`。

**影响**：

- 第 4 期用系统的 SQLite，不随包带；`openDatabase` 显式设 `synchronous = FULL`，行为不变。风险是别的 macOS 版本的系统 SQLite 不同，这里只量了 26.7.1。
- 接法：两份实验记录都倾向 `bun:sqlite`，我在第 4 期改推荐 **Server 先留在 `node:sqlite` 兼容层**。理由：上面迁移链、live 副本、并发、回滚这些验证走的都是 `openDatabase`，也就是 Bun 下的 `node:sqlite`；Server 里直接用 `DatabaseSync` 的有 11 个源文件、约 88 处 `prepare` / `exec`，换 `bun:sqlite` 等于重写它们，违反第 4 期「不借这次机会换库」。代价是要守一条规则：要拷库文件之前先 `wal_checkpoint(TRUNCATE)`，不依赖 `close()`。设备侧（第 5 期）是新建的库，直接用 `bun:sqlite`。

## Q6：每条事件一个事务 vs Dispatcher 每条事件一次强制落盘

**结论**：会话包每条事件一个事务比 Dispatcher 现在的强制落盘快 3–6 倍；WAL + NORMAL 下进程被杀不丢已提交的事务。耗时不构成把事件日志和 outbox 分开的理由。

200 条 8 KiB 的事件，Bun 1.4.2：

| 方式 | 每条中位 | P95 |
|---|---|---|
| Dispatcher `DiskEventStore.append`（fsync + F_FULLFSYNC） | 3.96–4.35 ms | 4.1–5.4 ms |
| 会话包，WAL + NORMAL | 0.61–0.72 ms | 1.5–2.0 ms |
| 会话包，WAL + FULL | 0.67–0.91 ms | 1.7–2.6 ms |
| 会话包，WAL + FULL + `fullfsync` | 1.13–1.74 ms | 2.2–3.6 ms |
| 对照：Node 自带 SQLite，FULL + `fullfsync` | 5.29 ms | 6.3 ms |

含交付给使用者再加约 0.2–0.3 ms。

- **持久性要按掉电定，不能按耗时定。** SIGKILL 30 轮：24 轮库里最后一条正是报告的那条，6 轮多一条，没有一轮少。这只证明进程被杀不丢，不是掉电试验。
- **推测（rl-p3-server 标明）**：同样开 `fullfsync`，Apple 的 SQLite 只要 1.1–1.7 ms，Node 自带的要 5.3 ms，和 Dispatcher 的 F_FULLFSYNC 同量级。Apple 那份可能用了更便宜的同步方式，所以「Bun 下开 `fullfsync`」不一定等于 Dispatcher 现在的持久性。没有直接证据。

**证据**：`rl-p3-server/q6/run/bench.jsonl`（三轮加两组对照）、`q6/run/kill.json`。

**影响**：第 5 期事件日志和 outbox 合成一份（会话包的库）。设备库的 `synchronous` 取什么是持久性的取舍，写成待定交用户（见 sessions-on-device「要用户定的」）。按这组数，总 plan 里「整台设备每秒约 120 条」的上限搬家后约高 4–6 倍，但这只对搬到设备侧的会话成立。

## Q7：Coordinator 包、会话包、driver 放进一个进程

**结论**：能。一个 Bun 进程里放 `bun:sqlite` 文件库、`createSessions`（本地 runner + 真实 `SdkDriver` + `ClaudeGuard` + 代理 + Sonnet）、`createCoordinators`、Hono 挂的 MCP 路由，每秒一次 `tick`。Router 连上本进程的 MCP，调 `write_status`，回复 `Q7-ROUTER-OK`，约 5 s。前提是隔一次事件循环交付（Q3 的竞态）。

要从 Server、Dispatcher 搬来或造替身的 13 处（全表在 rl-p3-sessions（私有归档 2026-12-07-rl-p3-sessions.md） 的 Q7 节）：`SessionRunner`、连上时的 `reconcile` 和 `deviceReady`、`sessionEnvironment`、`SessionPlace`、构造 `SdkDriver` 的 9 个位置参数、MCP 凭据的 `secret`、`serverUrl`、`claudeBlocked`、`recordQuota`、拒绝请求的格式（`declineRequest`、`codexDeclined`）、`routerDir` 等目录、MCP 路由（`http/mcp.ts` 依赖 Server 的 `AppError` 等）、建表。

没做：进程登记和孤儿清理、Worker、额度、`agentCatalog`。

**证据**：`rl-p3-sessions/q7/coordinator-2026-12-07T04-24-27-038Z/`（成功的 `report.json`、`log.txt`）、`coordinator-2026-12-07T04-24-46-036Z/`（同步交付，`input_failed`）；脚本 `experiments/sessions-on-bun/sessions/q7-coordinator.ts`，`BROUGHT` / `STAND-IN` 标出每一处。

**影响**：独立的 Coordinator 没有结构性障碍。第 5 期不要把「本地设备」的入口（#2）、拒绝请求的格式（#10）、MCP 路由（#12）写死在 Server 里；`claudeBlocked` 在设备上直接看保护快照更简单（#8）。

## Q8：Server 和 Node 绑得最紧的几处

**结论**：第 4 期是「换运行时」，不是「重写入口层」。`@hono/node-server`（`createAdaptorServer`、`getRequestListener`、`getConnInfo`）、`sirv`、`ws` 的 `handleUpgrade`、SSE、`web-push`、argon2 在 Bun 下照常工作。有 5 处行为不同，必须改：

1. **Bun 把 `import 'ws'` 换成自己的实现**：`maxPayload`（服务端和客户端）不生效，超长的帧照收；`handshakeTimeout` 不生效（对不回应的服务端 5 s 后还在等，Node 500 ms 放弃）。Server 用前者限制 Dispatcher 和中转的帧大小，用后者在中转不回应时重试。
2. **被拒的升级**：Bun 下 `ws` 客户端看不到 403，只有关闭码 1002；挂 `unexpected-response` 监听两边都拿得到。用户看到的状态现在不变（`relay/connector.ts` 一律记 `relay_unreachable`）。
3. **TLS 入口**：`request.socket instanceof TLSSocket` 在 Bun 下是 false（`encrypted` 是对的）。`runtime.ts` 靠它认受保护的子设备入口，Bun 下子设备经 TLS 入口跑 API Key 的 Claude 会话会被拒。功能回退，不是泄露。
4. **`undici` 的代理被忽略**：Bun 把 `undici` 换成自己的模块，`fetch(url, { dispatcher: new ProxyAgent(...) })` 的 `dispatcher` 不起作用，请求直连目标（Node 下假代理收到 `CONNECT`，Bun 下代理什么都没收到）。
5. **代理环境变量**：带 `HTTPS_PROXY` 启动时，Bun 的 `fetch` 连 127.0.0.1 也走代理，`node:https.request` 不走。

测试的写法：Bun 1.4.2 的 `vi` 没有 `advanceTimersByTimeAsync`、`waitFor`、`stubEnv`、`hoisted`、`mocked`、`setSystemTime`，也没有 `expect.poll`、`expect.soft`、`toMatchFileSnapshot`；兼容层补齐后 5 个样本文件全过，另有两处要改写：`expect(p).rejects…` 先存变量、推完假时钟再 `await` 在 Bun 下卡死（Server 2 处），模板库关库前要 checkpoint（Q5）。Bun 默认每个测试 5 s，Server 是 10 s。

| 样本文件 | 原样 | 兼容层后 |
|---|---|---|
| `push.test.ts` | 挂住 | 27/27（另改 1 处 `rejects`） |
| `relay-connector.test.ts` | 0/1 | 9/9 |
| `reporter.test.ts` | 22/43 | 43/43 |
| `verification-remove.test.ts` | 6/68 | 68/68（另改模板关库） |
| `file-page-view.test.ts` | 24/25 | 25/25 |

推送：`web-push` 发给本机的假推送服务，两边请求头集合相同、正文 190 字节、VAPID 签名验过、按 RFC 8291 解密一致。**没测的**：配置了 `VIBENCH_PUSH_PROXY` 时（`web-push` 的 `proxy` 选项）Bun 下是否真经代理；实验只测了环境变量的代理。

密码：argon2id 两个方向互认，安装版的 Node 也认；已有密码不用换算。

**没验证的**：通行密钥（`@simplewebauthn/server`）在 Bun 下没跑；Server 198 个测试文件只跑了 5 个。

**证据**：`rl-p3-server/q8/`（`entry.jsonl`、`ws-options.jsonl`、`tls-upgrade.jsonl`、`undici-proxy.jsonl`、`proxy-env.jsonl`、`push.jsonl`、`password.jsonl`、`tests-asis/`、`tests-shim/`）。

**补充（rl-p3-specs 在复核之后实测，Bun 1.4.2，只连本机的假代理和假目标）**：显式给了 `fetch` 的 `proxy`，只要 `NO_PROXY` / `no_proxy` 命中目标（`*` 或目标主机，启动时设或运行中设都算）就直连目标，更新的 Bun 文档里的 `respectNoProxy` 在 1.4.2 不存在、被忽略；`proxy: false`、`proxy: ''` 也被忽略，照样走环境变量的代理，只有 `NO_PROXY=*` 或改用 `node:http` 才确定直连；`node:https` 加 `https-proxy-agent`（`web-push` 的写法）始终经代理、不受 `NO_PROXY` 影响；代理的用户名密码放在 `proxy.headers`、代理 URL 或 `HttpsProxyAgent` 的 URL 里都只发给代理，放进请求本身的头会被发给目标。证据：`rl-p3-specs/proxy-probe/result.jsonl`、`summary.txt`。所以 M1 改用 `node:https` 加 `https-proxy-agent`，不用 Bun 的 `fetch`。

**影响**：第 4 期的必改清单，见 [server-on-bun](../plans/2026-12-07-runtime-layering/server-on-bun.md)「必改清单」。我对着代码查过，Server 里用 `undici` 的只有 `apps/server/src/domain/anthropic-http.ts`（设置页测 Claude API Key，经 `VIBENCH_ANTHROPIC_PROXY`，没配时退到 `VIBENCH_PUSH_PROXY`）；`relay/ingress.ts` 的 `fetch` 是进程内调 Hono，不出网。

## Q9：迁到 Bun 之后怎么打包，各有多大

**结论**：只有合成一个二进制才明显变小。Bun 运行时本身约 58 MB，每个应用只多 2–7 MB，所以三个独立二进制就是三份运行时。

| 布局 | 解压 | tar.gz |
|---|---|---|
| 现在（0.32.0：Node + 两个二进制 + Server bundle + Web） | 272 MB | 94.5 MB |
| A 三个二进制，迁移和 Web 在磁盘上 | 203 MB | 79.9 MB |
| B 一个二进制（迁移内嵌），Web 在磁盘上 | 81.9 MB | 29.6 MB |
| B′ 一个二进制，迁移和 Web 都在磁盘上 | 78.7 MB | 28.4 MB |
| C Server + 命令行一个（迁移内嵌），Dispatcher 单独，Web 在磁盘上 | 144 MB | 55.3 MB |

- 子设备下载的 Dispatcher：单独的 63.9 MB（gzip 26.2 MB），三合一的 67.0 MB（gzip 26.8 MB）。
- 迁移可以内嵌（设 `VIBENCH_RESOURCE_DIR=/$bunfs/root`，不改代码）。Web 产物不能内嵌给 `sirv`：它用 `createReadStream`，第一个页面请求就让 Server 退出；要内嵌得把静态文件换成 `Bun.file()`。
- 多入口时要在入口最前面 `import 'reflect-metadata'`，否则 `__server` 启动就失败（`@simplewebauthn/server` → `@peculiar/x509` → `tsyringe`）。
- 编出的二进制都起得来、迁移 76 条、页面 200、Dispatcher 的 WebSocket 对错的密钥回 4401、SIGTERM 后 exit 0。没量签名和公证之后的大小、launchd 下的隐私授权。

**证据**：`rl-p3-server/q9/`（`out/sizes.jsonl`、`sizes-layouts.jsonl`、`probe-assets.json`、`smoke.jsonl`、`smoke-before-reflect.jsonl`）。

**补充（rl-p3-specs 在独立审阅之后实测，Bun 1.4.2）**：编出的程序里 `process.argv[0]` 恒为 `"bun"`；经软链启动时 `process.execPath` 是软链指向的文件，看不出用哪个名字启动；经硬链或复制的文件启动时 `execPath` 保留自己的路径。所以三个合成一个时，要让同一个文件以 `vibench-dispatcher` 的名字运行时当 Dispatcher（已装好的子设备、安装脚本、SSH Gate、生产根目录守卫都直接运行这个名字），只能在 `bin/` 下放两份真文件、按 `execPath` 的文件名分派，不能用软链。证据：`rl-p3-specs/argv-probe/result.txt`。

**影响**：打包方式要用户定，选项和推荐写在 [server-on-bun](../plans/2026-12-07-runtime-layering/server-on-bun.md)「要用户定的」。独立审阅查出三个合成一个还要兼容子设备、改签名标识和程序清单，推荐因此改为 Server 和命令行合一、Dispatcher 单独（144 MB / 55 MB）。

## 第 4、5 期工作量的重估

总 plan「风险与待定」第一条要求第 3 期之后重估。下面的天数是推测，按一个执行 agent 做一批、另有一轮审阅的节奏算，不含和 Coordinator 那条线对冻结窗口的等待。

**第 4 期：9 步（server-on-bun 的实施步骤，不算发布），其中 3 个冻结窗口，1.5–3 周（推测）。** 依据：

- 测试迁移比原来担心的小得多：会话包原样全过，Coordinator 包和 Server 的 5 个样本都只靠一个约 150 行的兼容层，加两处改写（Q2、Q8）。
- 入口层不重写，必改清单 13 条，每条几行到几十行加一个测试，其中 7 条能在冻结窗口之前、在 Node 上先做（server-on-bun「必改清单」）。
- 打包要改 `deploy/release/` 的构建、清单和校验，`vibench` 碰库的命令改成进程内，另要一个过渡：现在装着的 `vibench upgrade` 会用新包里的 Node 跑迁移检查，新包没有 Node（server-on-bun「升级的过渡」）。
- live 副本上的迁移和回滚演练，实验里已有脚本。
- 不确定的大头：Server 其余 193 个测试文件没在 Bun 下跑过；签过名的二进制在 launchd 下的隐私授权没验过。前者跑出意外就多一两批，后者要一次在测试账号上的安装演练。

**第 5 期：量级是第 4 期的 2–3 倍，精确的数在设计问题审完之前给不出。** 依据：

- 第 3 期去掉了一个大风险：会话包不用改、本地 runner 约 150 行（Q3），事件日志可以和 outbox 合一（Q6）。
- 但它也说明第 5 期省不下代码（Q4），而新增的部分全是第 3 期没碰的：设备侧的会话包 host（Q7 那 13 处里的大部分）、设备库和它自己的迁移、协议的新命令和事件、outbox 跨网络的交付与确认、可覆盖写的 item 和状态副本、Server 上的待送输入、「Server 够得着」的门、上线时已有数据的处理。
- Coordinator 和 Server 用会话包的地方有约 59 处（`get` 19、`send` 9、`stop` 6、`items` 6、`input` 5 等），读副本之后哪些要改写要逐个看；`send` 返回值的改动碰两个包的契约。
- 十一个设计问题里，第 3 期只回答了第 5、9 条和第 1、6 条的一部分；第 4、7、10、11 条完全没碰（见 sessions-on-device）。

**第 6 期：仍估不出。** 第 3 期没有碰旧会话模块，它的规模（6659 行）和要补进会话包的能力（plan mode、提问、压缩）都没有新数据。照原计划在第 5 期之后估。
