---
created: 2026-12-07
tags:
  - architecture
  - bun
  - server
  - release
  - sqlite
---

# Server 和各个包迁到 Bun，发布包去掉 Node

[总 plan](index.md) 的第 4 期。依赖[第 3 期的实验](sessions-on-bun-spike.md)。

## PRD

### 背景

产品现在有两个运行时：Server 在 Node 上，Dispatcher 和命令行在 Bun 上。当初这样分不是因为不信任 Bun：Dispatcher 要编译成单个文件发到用户的机器上，所以用 Bun；Server 用 Node 只是当时的默认。2026-11-13 做安装包时认真考虑过全部放进 Bun，否决的理由是「Bun 下的 SQLite 没把握」和「管理脚本已经是 Node 写的」。

这带来几个代价：

- 安装包里带一份约 100 MB 的 Node，整包解压约 272 MB、下载约 95 MB（0.32.0）。
- `vibench` 命令自己不能打开数据库，碰库的事都要转交给包里的 Node 脚本。
- 第 5 期之后，会话的规则要同时在设备（Bun）和 Server 上成立。Server 留在 Node 的话，同一份代码要过两个运行时、两种 SQLite 接法、两个测试框架。

Bun 1.4.2 的文档已经把兼容 Node 的 SQLite 模块标为完整实现，当初否决的第一条理由不在了。

### 目标

产品运行时只有 Bun。安装包里没有 Node，`vibench` 命令自己能做碰库的事。用户看到的行为不变。

### 功能与交互

没有新功能。用户能察觉的只有两点：

- 安装包和每次升级下载的包变小。能小多少取决于怎么打包（第 3 期 Q9 量过，现在解压 272 MB、下载 95 MB）：三个独立的二进制 203 MB / 80 MB；Server 和命令行合成一个、Dispatcher 单独 144 MB / 55 MB；三个全部合成一个 79 MB / 28 MB。打包方式用户 2026-12-07 定为 Server 和命令行合成一个、Dispatcher 单独。
- 升级到这一版时，Server 会像平常升级一样重启一次；正在工作的会话照现在的规则中断后恢复。

### 必须保持不变的行为

- **数据完好**：升级前后，项目、Issue、会话、时间线、Coordinator 的数据逐条相同。升级失败时自动退回上一版，库回到升级前的样子。
- **登录**：已有的密码仍然能登录；通行密钥、已批准的命令行客户端和设备不用重新来过。
- **连接**：经托管 Web 从手机访问、推送通知、子设备的连接照常。子设备包括：已装好的子设备照常连上、需要时自升级成功，新子设备用安装脚本装得上，子设备经 SSH 读写主设备的 git 照常。
- **管理命令**：`vibench` 的全部子命令（状态、日志、配置、用户、升级、回滚、导入导出等）的输入输出不变。
- **版本闸门**：这一期不改接口和协议的版本号，除非实现中确实改了它们。

### 不做的事

- 中转不换运行时。
- Web 的开发工具（Vite、Storybook、Web 的测试）仍然用 Node。
- 不借这次机会重写 Server 的结构或换库。
- 不把 Server 和 Dispatcher 合成一个进程。

### 验收标准

1. 用安装包在一个干净的账号下装出来的系统里，没有 Node 的可执行文件，Server、Dispatcher、命令行都在运行。安装包的大小：签名前解压不超过 155 MB、下载不超过 63 MB（原定 150 MB、58 MB；用户 2026-12-07 定 `bin/vibench` 编成字节码，读命令启动从约 46 ms 到约 11.5 ms，包实测 150.8 MB、60.7 MB，fa52a909）。
2. 拿 live 库的副本，从升级前的版本升到这一版：数据逐表计数相同，完整性检查通过；故意让升级失败一次，自动退回后库和升级前相同；升级成功、新版本写过数据之后手动回滚，旧版本照常打开这个库。
3. 升级后用原来的密码、原来的通行密钥各登录一次成功。
4. 从手机经托管 Web 打开一个 Issue、收到一条推送通知；配了推送代理的环境里，推送请求确实经过代理。
5. `vibench` 的每个管理子命令各运行一次，结果和升级前一致。
6. 一条正在工作的真实 Claude 会话经历这次升级后自己接着做。
7. 仓库里除了 Web 和中转，没有只能在 Node 上运行的产品代码。
8. 配了 Claude 代理的环境里，设置页「测试 Claude API Key」的请求经过代理，不直连 `api.anthropic.com`；代理带用户名密码时同样经过代理，且用户名密码只发给代理，不随请求发给 Anthropic。
9. 主设备升到这一版之后：一台已有的子设备照常在线；让它走一次自升级后照常在线（自升级只在 Dispatcher 的协议版本和 Server 不一致时发生，这一期不升协议版本，所以验时要给它换一个协议版本更旧的 Dispatcher）；用安装脚本新装一台子设备成功；子设备经 SSH 从主设备取一次代码成功。


## Tech Design

按第 3 期的结论写成（[结论笔记](../../notes/2026-12-07-runtime-layering-spike-results.md)），并按独立审阅（`kb/reviews/2026-12-07-rl-p3-review.md` 的 B1–B3、S1–S3）对着代码改过一轮。打包方式已定（用户 2026-12-07，选 C）；升级的过渡也已定（用户 2026-12-07，先发一版过渡版）；其余可以开工前再做一轮审阅后照做。

### 方案

这一期是「换运行时」，不是「重写入口层」：`@hono/node-server`、`sirv`、`ws` 的 `handleUpgrade`、SSE、`web-push`、argon2 在 Bun 下照常工作（Q8）。Server 的代码基本不动，改的是一张必改清单（Bun 下行为不同或要核实的 14 处）、测试的运行方式、发布包和升级的过渡。按 B3 一个包一个冻结窗口，从下往上迁；能在 Node 上先做的改动（兼容两边的写法）放在窗口之前，照常合并，窗口里只剩换运行命令。

**已经定下的约束**

| # | 决定 | 理由 | 否决的备选 |
|---|---|---|---|
| B1 | 统一到 Bun，不统一到 Node | 单个二进制、签名、launchd 下的隐私授权都建在 Bun 的编译上；反过来要重做这些 | Dispatcher 和命令行改用 Node |
| B2 | 开发、测试、运行在同一个运行时里，不出现「Node 上测、Bun 上跑」 | Dispatcher 现在就是这条规则，原因是测试通过不等于二进制可用 | 运行时先换、测试留在 vitest |
| B3 | 一个包一个冻结窗口，按依赖从下往上迁：只给后端用的包，然后 Server，最后发布包 | Coordinator 的功能开发同时在进行，不能整个仓库一起停 | 一次全部切换 |
| B4 | 只给 Bun 用的包（`protocol`、`home`、`sessions`、`coordinator`）测试只跑 `bun test`。同时给 Web 或中转用的包（`http`、`connection`、`noise`、`prompts`）两边都跑：`vitest`（Node，代表中转和浏览器）和 `bun test`（代表 Server、命令行、Dispatcher） | 这四个包在三个运行时上用，只跑一边就有一边没测；Q2 里它们在 `bun test` 下原样通过（`connection` 一处、`home` 一处要改），都是纯函数，多跑一遍几秒钟 | 只跑 vitest：Server 用的那一边没测，违反 B2。只跑 Bun：中转在 Node 上用 `connection` |
| B5 | 升级这一版的迁移演练必须在 live 库的副本上做过，回滚也要演练：新版本写过的库，旧版本打得开 | 数据库的引擎换了，这是这一期风险最高的地方；升级失败时自动退回旧版本靠的就是这条路。第 3 期 Q5 在副本上走通过一遍，这一期用正式的包再走 | 只在空库上验 |
| B6 | 打包方式：**C**（用户 2026-12-07 定），取舍见「要用户定的」第 1 条。下文凡写「按推荐的打包」都指 C，标（B′）的内容不做。C：Server 和命令行合成 `bin/vibench`，Dispatcher 仍是独立的 `bin/vibench-dispatcher` | | |
| B7 | `apps/e2e` 留在 Node 和 vitest 上 | 它是从外面拉起编译好的 Server 和 Dispatcher 的测试驱动，里面有 Playwright 的浏览器测试；它不属于产品，留着不违反 B2 | 一起迁：Playwright 在 Bun 下是另一个坑 |
| B8 | 进冻结窗口之前，先在 vitest 下把测试里 Bun 缺的写法收进一个小测试工具，改完照常合并；窗口里只换这个工具的实现和运行命令 | Server 有 198 个测试文件。Q2、Q8 说明缺的写法约 150 行就补齐（`advanceTimersByTimeAsync`、`waitFor`、`stubEnv`、`hoisted`、`mocked`、`expect.poll`、`expect.soft`、`toMatchFileSnapshot`，以及绕开 `toMatchObject` 的 bug），不用逐处改测试 | 窗口里一次改完 |
| B9 | Server 先留在 `node:sqlite`（Bun 的兼容实现），不换 `bun:sqlite` | 第 3 期验过的迁移链、live 副本、并发读写、回滚走的都是 `openDatabase`，也就是 Bun 下的 `node:sqlite`；Server 里直接用 `DatabaseSync` 的有 11 个源文件、约 88 处，换接法等于重写它们，违反「不借机换库」。代价是一条规则：关库之后这个文件还要被别人用的，关之前切 `journal_mode = DELETE`，不依赖 `close()` 写回 WAL 或清掉 `-wal`（Q5、Q10，见 M4） | 换 `bun:sqlite`：两份实验记录的倾向，关库没有那个问题；留到以后单独做 |
| B10 | 用系统的 SQLite，不随包带一份 | Q5：3.51.0 和 Node 自带的 3.53.1 在迁移、内容、并发、回滚上没有差别；随包带要在开库前改加载路径 | 随包带一份固定版本 |
| B12 | Server 的 `ws` 改用 npm 的 `ws`，经包别名引入（Dispatcher 的 `ws-unix` 是先例），不用 Bun 换上的内置实现（协调者 2026-12-07，决定 12） | 帧大小在进内存之前就挡住；`maxPayload`、`handshakeTimeout`、`createConnection`、被拒升级的状态码、`followRedirects: false` 在 Bun 下和 Node 一致（Q10 `ws-alias.ts`：8 项全同）。代价：两个测试的时序竞争要在 Server 窗口里修，两处 `vi.mock('ws')` 改成 mock 别名（见 M5） | 留内置实现、在收到消息处自己量长度：整帧已进内存才量，挡不住故意发超大帧的对端 |
| B11 | `openDatabase` 显式设 `PRAGMA synchronous = FULL` | Bun 下 WAL 的默认是 NORMAL，Node 是 FULL；不设就会悄悄降低落盘强度。保持 FULL，行为不变（每条事务约多 0.1–0.2 ms，Q6） | 接受 NORMAL：进程被杀不丢，整机掉电可能丢最后几个事务 |


### 必改清单

Bun 下行为和 Node 不同、必须改或必须核实的地方，每条都要有一个在 Bun 下跑的测试，先看它在不改时失败（核实项先看它能不能暴露问题）。

| # | 位置 | Bun 下的问题 | 改法 | 测试 | 能否在窗口前做 |
|---|---|---|---|---|---|
| M1 | `apps/server/src/domain/anthropic-http.ts`（设置页「测试 Claude API Key」，Server 里唯一用 `undici` 的地方） | Bun 把 `undici` 换成自己的模块，`fetch` 的 `dispatcher: ProxyAgent` 被忽略，请求直连 `api.anthropic.com`，绕过 `VIBENCH_ANTHROPIC_PROXY`（没配时是 `VIBENCH_PUSH_PROXY`），违反「Claude 必须走代理」（`kb/docs/claude-safety.md`）。**也不能改用 Bun 的 `fetch` 加 `proxy` 选项**：Bun 1.4.2 实测（`tmp/2026-12-07-runtime-layering/rl-p3-specs/proxy-probe/`（`result.jsonl`、`summary.txt`）），显式给了 `proxy`，只要环境里的 `NO_PROXY` / `no_proxy` 命中目标（`*` 或目标主机，启动时设或运行中设都算），请求就直连目标；新版 Bun 文档里的 `respectNoProxy: false` 在 1.4.2 的类型里没有，运行时也被忽略 | 改用 `node:https` 加 `https-proxy-agent` 的 `HttpsProxyAgent`（`web-push` 用的就是这个组合，仓库里已有 7.0.6）：Bun 1.4.2 实测它始终经代理，`NO_PROXY=*` 也绕不过；代理地址里的用户名密码只出现在给代理的 `CONNECT` 的 `Proxy-Authorization` 上，目标收不到。按块读回复、16 KB 上限、10 s 超时、拒绝跳转照现在的写法搬过去。**代理的认证绝不能放进请求本身的头**：实测放在那里的 `Proxy-Authorization` 会经隧道原样发给目标，代理收不到（会回 407），用户的代理用户名密码泄露给第三方。去掉 `undici` 依赖，`https-proxy-agent` 写进 Server 的依赖 | 起一个假代理（记下 `CONNECT` 那一行和它的头，再转发到假目标）和一个记下请求头的假目标。用例：配了代理时假代理收到 `CONNECT`、假目标只经隧道收到请求；**环境里设 `NO_PROXY=*` 和 `NO_PROXY=<目标主机>` 时仍经代理**（守住不被改回 Bun `fetch`）；代理带用户名密码时 `CONNECT` 带 `Proxy-Authorization`、假目标收到的头里没有它。现有的 `claude-api-credentials.test.ts` 注入了 `fetch`，测不到这些，要另写 | 能：`node:https` 加 `HttpsProxyAgent` 在 Node 上同样成立，可以在窗口前先换掉 `undici` |
| M2 | `apps/server/src/domain/push.ts`（`web-push` 的 `proxy: config.pushProxy`） | 第 3 期只测了环境变量的代理，没测 `web-push` 的 `proxy` 选项（它用 `https-proxy-agent` 挂在 `node:https` 上）。rl-p3-specs 的探针在 Bun 1.4.2 下测了同一个组合（不经 `web-push` 本身）：经代理、`NO_PROXY=*` 绕不过、用户名密码只给代理（`tmp/2026-12-07-runtime-layering/rl-p3-specs/proxy-probe/`（`result.jsonl`、`summary.txt`）），所以大概率不用改 | 先测；不经代理就改成自己给 `web-push` 一个在 Bun 下生效的 agent，写法同 M1；不要换成 Bun 的 `fetch` 加 `proxy`（会被 `NO_PROXY` 绕过） | 同 M1 的假代理：发一条推送，假代理收到 `CONNECT`；带用户名密码时同 M1 | 测试能在窗口前写好 |
| M3 | `apps/server/src/db/client.ts` 的 `openDatabase` | `synchronous` 默认 NORMAL（B11） | 显式 `PRAGMA synchronous = FULL` | 开库后读 `PRAGMA synchronous` 为 2 | 能 |
| M4 | 关库之后这个文件还要被别人用的地方（拷贝、别的进程打开、删目录） | Bun 的 `node:sqlite` 在连接上还有预编译语句时（drizzle 会留着），`close()` 之后 `isOpen` 是 false，但真正的关闭推迟到语句被 GC 回收：在那之前 `-wal`、`-shm` 留着，WAL 不写回主文件（只拷主文件会丢数据，Q8 `close-copy.jsonl`）；回收的时刻不定，那时它作为最后一个连接做 checkpoint、删 `-wal`/`-shm`，同时在打开这个库的别的进程偶发 `database is locked`（5）或 `unable to open database file`（14）。Node 关的当场就清干净。只做 `wal_checkpoint(TRUNCATE)` 不够：数据回到主文件，但两个文件仍留到 GC，竞争还在（Q10 的复现 `deferred-close.ts`、`readers.ts`） | 规则：这类连接关之前先 `PRAGMA journal_mode = DELETE`，当场写回并删掉 `-wal`、`-shm`。只能用在这个连接独占的文件上（测试的模板库、快照、迁移演练的副本、命令行自己开的库）；对着正在运行的 Server 的库切会因为别的连接而失败，那种情况退回 `wal_checkpoint(TRUNCATE)`。已知的地方：测试的模板库（`verification-remove.test.ts`、`issue-move.test.ts` 第 121 行，都是 `copyFileSync(templateDatabase(), …)`）、`db-tools.test.ts` 和 `coordinator-inspect.test.ts` 里建库后交给子进程的地方；`apps/server/src/db/tools.ts` 的 `migrateCheck`（注释写明依赖最后一个连接关闭时带走 `-wal`、`-shm`）、同文件的 `clearDeviceToken`；`cli/session-inspect.ts` 等只读命令行的连接加 `timeout`。动手时在 `apps/server/src/`、`apps/cli/src/admin/` 里把「关库后拷文件、交给别的进程或删目录」的地方逐个查一遍 | `verification-remove.test.ts`、`issue-move.test.ts`、`coordinator-inspect.test.ts`、`db-tools.test.ts` 在 Bun 下通过（Q10 原样共 13 个用例失败；照这条规则改后三轮都过）；`migrateCheck` 之后快照目录里没有 `-wal`、`-shm`（只做 checkpoint 时这一条过不了） | 能 |
| M5 | `apps/server/src/gateway/gateway.ts`（`maxPayload: MAX_FRAME_BYTES`），`relay/connector.ts`、`join.ts`、`data.ts`（`RELAY_JSON_MAX_BYTES`、65535） | Bun 换掉了 `ws`，`maxPayload` 不生效，超长的帧照收；内置实现还忽略 `createConnection`（测试里本机 Dispatcher 经 owner socket 连不上，被当成网络连接） | 按 B12：Server 里所有 `import … from 'ws'` 改成从 npm `ws` 的包别名引入（写法同 `apps/dispatcher` 的 `ws-unix`），`maxPayload` 照 Node 生效，超长帧在进内存之前被 1009 关闭；测试的 `support/fake-dispatcher.ts` 同样改。连带要改：`relay-connector.test.ts`、`tunnel-data.test.ts` 的 `vi.mock('ws')` 改成 mock 别名（不改则 29 个用例失败）；`agent-messages/replies.test.ts`「拒绝一次权限请求」、`permission-request.test.ts` 两处测试在 Bun + npm `ws` 下偶发 409 `request_not_pending`（测试等到事件的 ack 就发 HTTP 决定，服务端自动允许的那一来一回还没结束；产品上用户点得快本来也会得到这个 409），在 Server 窗口里把测试改成等请求回到待决定再发。在收到消息处自己量长度的写法不再需要；rl-p4-musts 若已做了，Server 窗口里决定去留 | 发一个超长帧：连接被 1009 关闭，Server 没处理它；本机 Dispatcher 经 owner socket 连上（`claude-provider.test.ts`、`coordinator-claude-provider.test.ts` 在 Bun 下通过） | 能（别名在 Node 上加载的是同一个包） |
| M6 | `relay/connector.ts`（第 133 行 `deadline`）、`join.ts`（第 31 行 `timer`）、`data.ts`（第 180 行 `deadline`） | Bun 下 `ws` 的 `handshakeTimeout`、`followRedirects` 可能不生效。三处本来就有自己的计时器，到点调 `terminate()` 或 `close()`，所以「一直等」不会发生；**要核实的是**：在 Bun 里对还在握手（`CONNECTING`）的连接调 `terminate()` 能否真的中止它并触发现有的重试；中转回一个重定向时，`followRedirects: false` 是否仍被遵守（跟着跳会把连接和凭据带到别处） | 已核实（Q10 `ws-alias.ts`）：内置实现下握手中 `terminate()` 能中止（close 1006，不会再 open）、`followRedirects: false` 被遵守（`unexpected-response` 拿到 302，不跟过去）；按 B12 换成 npm `ws` 之后和 Node 一致，`handshakeTimeout` 也生效。不用改代码，只写测试 | 一个接了 TCP 但不回握手的假服务：到点放弃、按现在的规则重试；一个回 302 的假服务：不跟过去 | 测试能在窗口前写好 |
| M7 | `apps/server/src/runtime.ts` 第 364 行（`request.socket instanceof TLSSocket`） | Bun 下是 false，受保护的子设备入口认不出，子设备经 TLS 入口跑 API Key 的 Claude 会话被拒（`claude_api_transport_unprotected`） | 改看 `request.socket.encrypted === true`（Q8 实测 Bun 下它是对的；`@types/node` 里 `Socket` 上没有这个字段，写成 `'encrypted' in socket && socket.encrypted === true`） | 经 HTTPS 入口的升级请求被认成受保护的入口 | 能 |
| M8 | 进程的代理环境变量 | 带 `HTTPS_PROXY` 启动时，Bun 的 `fetch` 连 127.0.0.1 也走代理（`node:http` 不走）。Bun 1.4.2 实测（`tmp/2026-12-07-runtime-layering/rl-p3-specs/proxy-probe/`（`result.jsonl`、`summary.txt`））：`proxy: false`、`proxy: ''` 都被忽略，照样走环境变量的代理；`NO_PROXY=*`（启动时设或运行中给 `process.env` 赋值）能让请求直连 | Server 里出网的 `fetch` 只有 M1（改掉之后就没有了）和 `apps/server/src/smoke.ts` 第 94 行（发布后的冒烟，连本机）。`smoke.ts` 一开始就把 `process.env.NO_PROXY`、`no_proxy` 设成 `*`，和命令行的 `bypassProxy`（`apps/cli/src/client.ts`）同一个做法；或者像 `apps/cli/src/admin/launcher.ts` 的健康检查那样改用 `node:http`。核对 `service-run` 给 Server 的环境里没有代理变量（白名单里现在没有） | `smoke.ts` 在带 `HTTPS_PROXY` 的环境下仍连得上本机，假代理没收到请求 | 能 |
| M9 | 被拒的 WebSocket 升级（`relay/connector.ts`） | Bun 下看不到状态码，只有 1002 | 挂 `unexpected-response` 监听取状态码。用户看到的状态现在不变（一律 `relay_unreachable`），这条只为日志 | 现有测试照过 | 能 |
| M10 | 测试的两处写法（`push.test.ts`、`session-stop.test.ts`） | `expect(p).rejects…` 先存变量、推完假时钟再 `await`，Bun 在这一句就同步等，卡死 | 测试工具把 `rejects`/`resolves` 改成等 promise 结束再比（`rejects.toThrow*` 把原因包进函数），两处测试不用改（Q10：`push` 27/27、`session-stop` 11/11）；不用工具时才改写成先拿 promise、推时钟、再断言 | 两处在 Bun 下通过 | 已做：测试工具解决，两处测试没改，Bun 下 `push` 27/27、`session-stop` 11/11（步骤 2，df0a418d） |
| M11 | 测试的超时和隔离 | Bun 默认每个测试 5 s，Server 的 vitest 是 10 s（Q10 最慢的一条 5.1 s，负载 10）。`bun test` 默认一个进程跑全部文件、共用模块：`support/harness.ts`、`host.ts` 顶层的 `afterEach` 只注册一次，`vi.mock`、假时钟、全局状态互相影响，Server 一个进程跑 145 个用例失败 | 测试命令写 `bun test --parallel=<n> --timeout 10000`（`--parallel` 自带 `--isolate`；Q10 `--parallel=2` 得到和一个文件一个进程相同的结果，墙钟 101 s），单个文件也带 `--isolate`；n 照根目录脚本的核数规则。`bunfig.toml` 里对应的键实现时在 1.4.2 下核对过再用。测试工具按 `Bun.main`（当前测试文件）给顶层的钩子和用例分组，但模块级的 harness 只在第一次引入时注册钩子，所以按文件隔离仍是必须 | Server 全部测试在 `--parallel` 下的结果和逐个文件跑的一致 | 窗口里  结论（rl-p4-pkgs）：1.4.2 的 `bunfig.toml` 没有超时的键，写在命令行 `--timeout`。 |
| M12 | 多入口的二进制（C 和 B′ 都是：Server 和命令行在同一个文件里） | 打包后求值顺序变了，`tsyringe requires a reflect polyfill`，Server 入口启动就失败（Q9 里 Server + 命令行的组合同样出现） | 入口文件最前面 `import 'reflect-metadata'` | 发布包的冒烟测试逐个入口启动 | 窗口里 |
| M14 | `apps/server/src/http/device-entry.ts` 第 99 行（记下 `listen` 失败的 `error.code`），`apps/cli/src/admin/status.ts` 第 172 行原样显示 | Bun 下 `listen` 失败一律是 `EADDRINUSE`、errno 0（消息 `Failed to start server. Is port 0 in use?`）；绑一个不是本机的地址（开机时 tailnet 地址还没有），Node 报 `EADDRNOTAVAIL`。`vibench status` 会把「地址还没有」说成端口被占。重试不看错误码，不受影响 | 失败时绑定地址不在 `os.networkInterfaces()` 里就记成 `EADDRNOTAVAIL`，否则照记 | `device-entry.test.ts`「不是本机的地址（EADDRNOTAVAIL）也一样」在 Bun 下通过（现在的断言不用改） | 写法两边都成立，能在窗口前做；按协调者安排归 Server 窗口（rl-p4-server） |
| M15 | 只读开库的地方：`db/tools.ts` 的 `appliedMigrations`、`checkIntegrity`、`snapshot` 的源库，`session-inspect`、`coordinator-inspect`、`dev-to-live`、`verification-remove` 和 `issue-move` 的预览 | Bun 的 `node:sqlite` 只读打不开没有 `-wal` 的 WAL 库（`unable to open database file`），Node 能打开；Node 版干净关库后的库正是这个状态，从 Node 版升级时 `install.sh` 的 `__db-tools migrations` 也会撞上（rl-p4-musts 2026-12-07 发现，探针 `tmp/2026-12-07-runtime-layering/rl-p4-musts/readonly-probe.ts`） | Server 窗口里定改法（例如只读前先以读写打开一次让 `-wal` 出现，或改用不依赖 `-wal` 的只读方式），逐处改 | 一个 Node 关好的 WAL 库（没有 `-wal`），各处在 Bun 下只读打开成功；第 9 步演练覆盖从过渡版升上来 | 测试能在窗口前写好；归 Server 窗口（协调者 2026-12-07） |
| M13 | Web 产物 | `sirv` 用 `createReadStream`，内嵌进二进制的文件读不了，第一个页面请求就让 Server 退出 | Web 产物留在磁盘上（`VIBENCH_WEB_DIST`），不内嵌 | 冒烟测试请求首页和一个静态文件 | 窗口里 |

Server 全部 198 个测试文件在 Bun 下跑过一遍（Q10（`私有归档·2026-12-07-rl-p4-bunrun.md`，实验 `experiments/sessions-on-bun/server/q10/`））：原样 148 个文件通过，用第 3 期兼容层 174 个，兼容层补齐并按本清单的 M4、M5（B12）、M7 改过之后 190 个；剩下的是 M1、M14、上面 M5 一行说的测试时序竞争和 `vi.mock`、`tunnel-http.test.ts` 一条断言（Bun 的 `Response` 正文分块和 Node 不同，见「现状」）、`host.ts` 的清理顺序（见「逻辑变动」测试工具）。通行密钥相关的测试（`passkeys`、`hosted-login`、`revocation`、`pairing`）原样全过。

### 升级的过渡

**卡在哪**。现在装着的 `vibench`（下称旧版）升级时，在停服务之前用**新包里的 Node** 跑新包的 `server/cli/db-tools.mjs`，在库的快照上演练新包的迁移（`apps/cli/src/admin/upgrade.ts` 第 289 行，经 `node-admin.ts` 的 `dbTools`）。去 Node 的那一版没有这两样，这一步就失败（停服务之前，不坏库，但升不上去）。`openPackage`、`parseBuild` 不检查 `node/`，不是卡点。

**哪些地方要跟着改**（按推荐的 C；括号里是选 B′ 时多出来的）：

| 地方 | 现在 | 要改成 | 在哪一版改 |
|---|---|---|---|
| 旧版升级时的迁移演练（`upgrade.ts` 第 289 行） | 跑新包的 `node/bin/node server/cli/db-tools.mjs` | 新包没有 `node/` 时，跑新包自己的 `bin/vibench __db-tools`。演练必须用**新包的程序**，不能在旧版进程里开库：要验的正是新包的迁移代码 | 过渡版 |
| `dbTools` 对任意版本目录的调用（快照、读迁移数、回滚前的检查，`upgrade.ts` 第 278、320、356、440 行） | 都用那个版本目录里的 Node | 一律跑**那个版本目录自己的程序**：带 `node/` 的旧版本走 `node-admin.ts`，不带的走它的 `bin/vibench __db-tools`。在当前进程里直接开库只用于当前版本自己的、不涉及别的版本的命令 | 过渡版起，去 Node 的版本保留 `node-admin.ts` 这条分支，直到可回滚的版本里不再有带 Node 的 |
| 全新安装脚本 `deploy/release/install.sh` 第 142 行（有库但没有 `current/build.json` 时读库里的迁移数） | `"$incoming/node/bin/node" "$incoming/server/cli/db-tools.mjs" migrations` | `"$incoming/bin/vibench" __db-tools migrations`。脚本随包发，跟着新包改即可，不需要过渡 | 去 Node 的版本 |
| （B′）包里的程序清单：`signature.ts` 的 `IDENTIFIERS`、`checkSigners`，`package.ts` 的 `BINARIES`、`openPackage`、`installBinaries`，`install.sh` 第 175 行的 `for name in vibench vibench-dispatcher`，`deploy/release/sign.ts` | 固定要求 `bin/vibench`（`dev.vibench.cli`）和 `bin/vibench-dispatcher`（`dev.vibench.dispatcher`）两个文件 | 按包里实际有的文件校验签名；安装时把同一个文件放到两个名字上（见「要用户定的」第 1 条 B′ 的代价） | （B′）过渡版就要能接受只有一个程序的包，否则从过渡版仍升不上去 |
| （B′）回滚到两个程序的版本 | `installBinaries` 按固定的两个名字复制 | 按**目标版本目录的布局**装：目标有 `bin/vibench-dispatcher` 就复制它，没有就把 `bin/vibench` 复制到两个名字上 | （B′）去 Node 的版本 |

**C 下不变的**：包里仍有 `bin/vibench` 和 `bin/vibench-dispatcher` 两个程序、两个签名标识，`checkSigners`、`BINARIES`、`installBinaries`、`install.sh` 的复制循环、回滚的布局都不用动。

**做法（用户 2026-12-07 定，见「要用户定的」第 2 条）**：去 Node 的那一版之前先发一版过渡版（仍带 Node），它只改上表标「过渡版」的两行。之后才发去 Node 的版本。没经过过渡版直接升的：旧版的迁移演练会失败并报错，说明里写先升到过渡版。

**让升级失败一次的坏包**（验收标准 2 要用）。`deploy/release/build.ts` 第 232 行的 `--test-break server-start` 现在靠覆写 `server/main.mjs`，C 和 B′ 下都没有这个文件了。改成编译期注入：`--test-break server-start` 时用 `bun build --define` 编一个 Server 入口一启动就以非零退出的 `bin/vibench`，`build.json` 照旧标 `testOnly`。只有带这个标记的包才这样编，正式包里不出现这段分支的代码（`--define` 让它在编译时被裁掉）。

**清单和校验**：`deploy/release/manifest.ts` 的 `node` 字段（现在必填）在新包里去掉；读 `build.json` 的地方（命令行的 `parseBuild` 不读它，`deploy/release/verify.ts` 第 42 行要找 `node/bin/node`）改成不要求它。旧版本留下的 `build.json` 仍带这个字段，读的一方忽略即可。

### 数据变动

- 库的表结构不变，不新增迁移。
- `openDatabase` 多设一条 `PRAGMA synchronous = FULL`（Node 下本来就是 FULL，库文件上看不出差别）。
- 安装目录的布局变（按推荐的 C）：版本目录里没有 `node/` 和 `server/` 下的 esbuild 产物；`bin/vibench` 里多了 Server，`bin/vibench-dispatcher` 不变；迁移（`server/drizzle`）和 Web 产物仍在磁盘上。`build.json` 去掉 `node` 字段。
- 旧版本留下的版本目录（带 `node/`）不动，回滚照旧能用。

### 接口变动

- `vibench` 的全部子命令、参数、输出不变。新增不对用户列出的隐藏入口：`__server`（Server）、`__db-tools`（迁移演练、快照、读迁移数，给升级和安装脚本用）、`__server-cli <脚本>`（`ops.ts` 的五个 Server 脚本，rl-p4-release 加）。这三个入口和 `service-run` 一样在会话里拒绝：分派到它们之前先过 `inSession(process.env)`（`apps/cli/src/admin/commands.ts`），否则会话里的 Agent 能起第二个 Server 或直接动库。第 3 期的 `experiments/sessions-on-bun/server/q9/multi.ts` 是在最前面直接分派的，没过这道检查，不能照抄。`service-run` 起 Server 改成起自己的 `__server`（`apps/cli/src/admin/launcher.ts` 的 `childCommand`），起 Dispatcher 不变。
- 子设备的下载、安装脚本、自升级、SSH Gate 都不变（C 下 `bin/vibench-dispatcher` 还是那个文件）。选 B′ 的话这一条不成立，见「要用户定的」第 1 条。
- 各包的 `test` 脚本换成 `bun test`（B4 里那四个包同时跑两边）；Server 的 `dev`、`start` 和 `cli/` 下各脚本从 `node` 换成 `bun`。根目录的 `pnpm test --changed` 等命令的用法不变。
- 协议、HTTP 接口、`API_VERSION`、`PROTOCOL_VERSION` 都不变。

### 要用户定的

1. **打包方式**（B6）。**已定：C**（用户 2026-12-07）。下面留作取舍的记录。Q9 的数字（签名前，解压 / 下载；现在是 272 MB / 95 MB）：

   | 选项 | 大小 | 要多做的事和代价 |
   |---|---|---|
   | A 三个独立二进制 | 203 MB / 80 MB | 改动最少：Server 单独编一个程序。但每个都带一份约 58 MB 的运行时，只小四分之一。`vibench` 要能自己开库，命令行里本来也要带上 Server 的库和运维代码，A 的「分开」并不省什么 |
   | **C Server 和命令行合成 `bin/vibench`，Dispatcher 单独（推荐）** | 144 MB / 55 MB（Q9 量的是迁移内嵌；按推荐把迁移留在磁盘上，按 B 与 B′ 的差估约小 3 MB） | 多入口按子命令分派（M12）。Dispatcher 那个文件、它的签名标识、子设备的下载和自升级、安装脚本、SSH Gate、生产根目录守卫全都不变；过渡版只要管迁移演练那一处 |
   | B′ 三个合成一个，迁移和 Web 在磁盘上 | 79 MB / 28 MB | 比 C 每次升级再省 27 MB 下载、65 MB 磁盘，但要多做下面这些，见下 |
   | B 同 B′，迁移内嵌 | 82 MB / 30 MB | 和 B′ 差 3 MB；升级的迁移演练读的是磁盘上的 `server/drizzle`，内嵌没有好处 |

   B′ 多出来的事（独立审阅 B1、B2 对着代码查出，我核实过）：
   - **Dispatcher 的程序名必须保留**。已装好的子设备，launchd 直接运行 `<根目录>/bin/vibench-dispatcher`，不带任何子命令（`apps/dispatcher/src/service.ts` 第 24 行）；自升级把下载的新文件原地换上后由 launchd 再这样启动（`self-update.ts`）；安装脚本运行 `bin/vibench-dispatcher pair …`、`service install`（`apps/server/src/http/dispatcher-install.ts` 第 67–71 行）；主设备写进 `~/.ssh/authorized_keys` 和 `pre-receive` 钩子的也是 `bin/vibench-dispatcher ssh-gate …`（`commands/access.ts` 第 36、83 行）；生产根目录守卫只认实际路径等于 `bin/vibench-dispatcher` 的程序（`home.ts` 第 22–28 行）；Server 默认提供下载的也是这个文件（`config.ts` 第 226 行，`smoke.ts`）。合成一个文件之后，它必须在以 `vibench-dispatcher` 的名字运行时自动当 Dispatcher，否则子设备自升级后会反复崩溃失联，只能登上去重装。
   - **只能放两份真文件，不能用软链**。我实测了 Bun 1.4.2 编出的程序（`tmp/2026-12-07-runtime-layering/rl-p3-specs/argv-probe/result.txt`）：经软链启动时 `process.argv[0]` 是 `"bun"`、`process.execPath` 被解析成软链指向的文件，看不出是用哪个名字启动的；经硬链或复制的文件启动时 `execPath` 保留自己的路径。所以入口按 `basename(process.execPath)` 分派，安装和切换版本时把同一个文件复制（或硬链）到 `bin/vibench` 和 `bin/vibench-dispatcher` 两个名字上。包里本来也禁止放软链（`apps/cli/src/admin/package.ts` 第 215 行）。
   - **签名标识从两个变成一个**。这个文件只能带一个标识（`dev.vibench.cli`）。主设备的隐私授权记在 `bin/vibench` 名下，不受影响；子设备上 launchd 直接运行的是 `bin/vibench-dispatcher`，它的授权按「路径 + 标识和团队」认（`kb/plans/2026-11-16-privacy-consent-prompts.md`「授权记在谁名下」），标识从 `dev.vibench.dispatcher` 变成 `dev.vibench.cli` 之后，子设备上已给的授权很可能要重新给一次（推测，没验）。
   - **过渡版多改一组**：`checkSigners`、`IDENTIFIERS`、`BINARIES`、`openPackage`、`installBinaries`、`install.sh` 的复制循环都固定要求两个文件，过渡版就得接受只有一个程序的包；回滚到两个程序的版本时要按目标版本的布局装（见「升级的过渡」）。
   - Dispatcher 进程里带着 Server 的代码，内存占用没量过。
   - 子设备每次下载多约 3 MB（67.0 MB 对 63.9 MB）。

   推荐 C：它拿到了大部分的缩小（下载从 95 MB 到 55 MB），而 B′ 多出来的事有两件碰子设备，出错的后果是子设备失联、要登上去重装，或者要用户重新点隐私授权。以后想再合成一个，可以单独做一步（那时同样要一版过渡版）。

2. **升级要多发一版过渡版**（见「升级的过渡」）。**已定：发**（用户 2026-12-07）。从现在的版本到不带 Node 的版本，中间必须经过一版仍带 Node、但能用新包自己的程序做迁移演练的版本。按推荐的 C，过渡版只改 `upgrade.ts` 里迁移演练和 `dbTools` 的调用；选 B′ 的话还要放开签名和程序清单的那一组检查。替代办法是让新包里放一个叫 `node` 的小脚本冒充，转给 `bin/vibench __db-tools`：不用多发一版，但「安装包里没有 Node」名不副实，以后也容易误解，而且选 B′ 时签名和程序清单那一组照样挡着，冒充也没用。推荐多发一版过渡版。

**第 6 步做完后的差别**（rl-p4-server 2026-12-07，`私有归档·2026-12-07-rl-p4-server.md`）：M5 的 `frame-limit.ts` 已删，Server 的 `ws` 用别名 `ws-npm`（B12），网关超长帧回到 1009；M15 统一用 `openDatabaseReadOnly`（遇到 WAL 头而没有 `-wal` 时先用读写连接让它出现）；`migrateCheck` 不能直接对 WAL 库跑，只给快照用；Server 的 `bunfig.toml` 设 `env = false`（Bun 会自己读 `.env`，Node 不会）；Bun 的 JUnit 报告里控制字符原样写出、XML 不合法；测试名里 `$label` 不代入，只有 `%s`；`sessions-real.ts` 还没在 Bun 上对着真实的 claude 跑过，放进第 9 步。

### 风险与待定

- **系统的 SQLite 版本随用户的 macOS 变**，第 3 期只量了 macOS 26.7.1。子设备的 macOS 若更旧，第 5 期设备侧开库时再核对一次；上线前定一个最低的 macOS 版本。
- **Server 的测试在 Bun 下已跑过一遍**（Q10（`私有归档·2026-12-07-rl-p4-bunrun.md`，实验 `experiments/sessions-on-bun/server/q10/`）），没有大类意外。还没定的：`db-tools.test.ts`「命令行 db-tools」三个子进程同时开同一个库，`migrations` 那个偶发 `unable to open database file`（照 M4 改后 7 次里 2 次；测试进程不开这个库时单独复现 15/15 正常，vitest 下没出现过），可能还是 M4 的同一个机制，Server 窗口里先跑它。
- **通行密钥**：相关测试在 Bun 下原样全过（Q10），验收标准 3 再登录一次。
- **npm `ws` 在 Bun 下当 Server 网关**（B12）：功能和 Node 一致，性能和长时间运行没量；它走 Bun 的 `node:net` 兼容层，比内置实现处理得晚一点（两个测试的时序竞争就是这么露出来的）。上线后和下一条一起看。
- **Bun 长时间运行 Server 的稳定性**没有数据。Dispatcher 在 Bun 上已经长期运行，但它不开数据库、不提供 HTTP 服务。上线后要看一段时间的内存和句柄。命令行在一个进程里多次开关库时（升级），未释放的语句让真正的关闭推迟到 GC（M4），按 M4 的规则关库，确认没有残留的锁或晚到的删文件挡住下一步。
- **签名、公证之后的大小和 launchd 下的隐私授权**第 3 期没量，在测试账号上的安装演练里核对。
- **测试迁移容易悄悄弱化断言。** 兼容层的每个函数先有自己的测试；每个包迁完，把实现故意改坏几处看测试能不能发现。`toMatchObject` 的 Bun bug 只会让断言之后的读取出错，不会让断言误过。
- **冻结窗口和 Coordinator 的开发撞车**：Server 的窗口最长，Coordinator 那条线几乎每一批都改 Server。窗口前把能在 Node 上先做的必改项都合进去，窗口里只剩换运行命令和修 Bun 下才出现的失败。

### 现状

**Server 对 Node 的依赖**（`apps/server/src` 里 import 的次数）

| 模块 | 次数 | 用在哪 |
|---|---|---|
| `node:sqlite` | 11 个文件 | 开库、迁移、备份、`cli/` 下的工具、中转的状态；直接 `prepare` / `exec` 约 88 处 |
| `node:crypto` | 27 | 其中包括密码用的 argon2（Q8：两个运行时互认） |
| `node:http`、`node:https`、`node:net`、`node:tls` | 10、2、5、1 | HTTP 服务、出站请求、端口；`node:tls` 只用于 M7 那一处 |
| `node:child_process` | 1 | |

依赖里和运行时绑着的：`@hono/node-server`（`runtime.ts` 的 `createAdaptorServer`，`http/web-entry.ts`、`http/device-entry.ts` 的 `getRequestListener`，`getConnInfo`）、`ws`（网关的 `WebSocketServer({ noServer: true })` 加 `handleUpgrade`，连中转的客户端）、`sirv`、`web-push`、`undici`（只有 `anthropic-http.ts`）、`drizzle-orm/node-sqlite`。Q8 里这些除了必改清单上的几处，在 Bun 下都和 Node 一样。

**数据库**：`apps/server/src/db/client.ts` 的 `openDatabase` 用 `DatabaseSync` 开库，设 WAL 和 `busy_timeout = 5000`，没有设 `synchronous`；迁移是自己实现的（先 `VACUUM INTO` 备份，再在一个事务里逐条执行），共 76 条，目录可由 `VIBENCH_RESOURCE_DIR` 指定。

**测试**：后端在 vitest 上的测试共 378 个文件：Server 198、e2e 38、Coordinator 包 36、会话包 35、`http` 25、`prompts` 20、`connection` 11、`protocol` 7、中转 4、`noise` 3、`home` 1。e2e 和中转不迁，要迁的 336 个。Bun 1.4.2 缺的写法集中在 Server：`expect.poll` 69 处、`vi.advanceTimersByTimeAsync` 49、`vi.waitFor` 17，`toMatchObject` 带非对称匹配器 Server 76 处、Coordinator 48（Q2）。Server 的 198 个文件在 Bun 下的结果见「必改清单」末尾（Q10）；兼容层之外还缺的写法见「逻辑变动」的测试工具。

**发布包**（`kb/plans/2026-11-13-release-install/index.md` 的 D7，`release-package.md` 的 T4、T5）：esbuild 打好的 Server、固定版本的 Node、Web 的产物、迁移、Dispatcher 和命令行两个 Bun 二进制（签名标识 `dev.vibench.dispatcher`、`dev.vibench.cli`）；0.32.0 解压 272 MB、tar.gz 94.5 MB。构建在 `deploy/release/`（`build.ts`、`steps.ts`、`node.ts`、`manifest.ts`、`sign.ts`、`verify.ts`、`install.sh`）。`vibench` 里碰库的子命令由 `apps/cli/src/admin/node-admin.ts` 用包里的 Node 去跑 `server/cli/*.mjs`；Server 和 Dispatcher 都由 `bin/vibench service-run` 启动（launchd），Server 那一路是 `current/node/bin/node current/server/main.mjs`（`launcher.ts` 的 `childCommand`）。子设备只有 `bin/vibench-dispatcher`，由它自己的 launchd 任务直接运行。

**Bun 这边已知的差别**：Bun 的 `fetch` 一直沿用进程里的代理变量，对 127.0.0.1 也走代理；Bun 1.4.2 实测（rl-p3-specs 的代理探针），`NO_PROXY` 命中目标时连显式的 `proxy` 选项也被绕过，`proxy: false`、`proxy: ''` 被忽略，`respectNoProxy` 不存在（这些只出现在更新的 Bun 文档里），`node:https` 加 `https-proxy-agent` 不受 `NO_PROXY` 影响；Bun 的 WebSocket 客户端在升级被拒时只看得到 1002；编译成二进制后 `import.meta.dirname` 是 `/$bunfs/root`，内嵌的文件 `readFileSync` 能读、`createReadStream` 不能（Q9）；`process.argv[0]` 恒为 `"bun"`，经软链启动时 `execPath` 是软链指向的文件。Q10 另查到：`afterEach` 按注册顺序执行（vitest 默认倒序）；macOS 的系统 SQLite 对已被删除的库文件写入报 `SQLITE_IOERR_VNODE`（6922，`disk I/O error`），Node 自带的那份照写不报（Server 运行时库文件被删或被替换，Bun 下写入会报错；回滚和恢复本来就先停 Server，不用改）；`new Response(1 MiB).body` 分成 16 KiB 和其余两块，Node 一块；环境里有 `HTTP_PROXY` 时测试里连 127.0.0.1 的 `fetch` 也走代理（36 个用例失败 35 个，`NO_PROXY` 带上 `127.0.0.1` 即恢复，vitest 不受影响）。

### 逻辑变动

- **测试工具**（新，B8；已做，步骤 2，df0a418d，`私有归档·2026-12-07-rl-p4-testkit.md`）：`packages/test-kit`，说明在它的 `AGENTS.md`。vitest 下原样转出 vitest；`bun test` 下按 `bun` 导出条件换成补齐的实现：第 3 期底稿的那几样，加 Q10 查出的 `rejects`/`resolves` 等 promise 结束再比（M10）、`afterAll` 第二个参数 `{ tasks }`（平铺，含嵌套 suite）、`vi.advanceTimersByTime` 分步、preload 把 `127.0.0.1,localhost` 追加进 `NO_PROXY`、after 钩子照 vitest 倒序。9 个包的测试改成从它引入；有 `vi.mock`/`vi.hoisted` 的两个文件（`relay-connector`、`tunnel-data`）`vi` 仍从 `vitest` 引入（vitest 只对那个引入做提升），工具把补的方法原地加在 Bun 自己的 `vi` 上，Bun 下同样拿得到。做的时候查出的：
  - **Bun 的假时钟冻住所有时钟**：`setTimeout`（包括事先拿到的引用）、`Bun.sleep`、`node:timers/promises`，以及 `Date.now`、`Bun.nanoseconds`、`performance.now`、`process.hrtime` 都停住，只有 `setImmediate`、`process.nextTick` 和阻塞的 `Bun.sleepSync` 是真的。底稿的 `waitFor` 在假时钟下会挂住；工具的等待用 1 ms `sleepSync` 加一次 `setImmediate`，超时按已睡的时间和真时钟取大。
  - **vitest 的 `expect.poll` 在假时钟下也会每次重试把时钟推一个 interval**（和 `vi.waitFor` 一样），工具照做。
  - **钩子顺序**：照 vitest 倒序之后 `push-hosted`、`session-compact` 在 Bun 下不再报错；另有 7 个测试自己的 `afterEach` 删临时目录，vitest 下也是先删后关 Server，只是 Node 的 SQLite 对已删文件照写，Bun 的系统 SQLite 报 6922。改成 harness 的 `removeAfter`（删目录进 harness 的倒序清理清单），两边都过。
  - **Bun 下录不了快照**：`bun test -u` 不进 `process.argv`，工具认不出录的模式，`toMatchFileSnapshot` 在 Bun 下只比；`agent-messages/support.ts` 的 `updatingAll()` 读的是 vitest 的内部对象，Bun 下恒为 false。
  - 经工具在 Bun 下跑 Server 全部 206 个文件（`--parallel=2`）：3302 过、17 败、2 个错误，全属已知类别（内置 `ws` 与 M7、M4/M15、M14、`Response` 分块），没有工具带来的。

  Server 窗口（步骤 6）因此另要做：`bunfig.toml` 的 `[test] preload = ["@vibench/test-kit/preload"]`；给录快照另定办法；`vi.mock('ws')` 的两个文件若换 ws 别名要跟着改。
- **`protocol`、`home`**：测试改跑 `bun test`；`home` 的 `it.runIf` 不用换，测试工具支持（rl-p4-pkgs 3f6f15e3）。
- **`sessions`、`coordinator`**：测试改跑 `bun test`；测试设施里的 `node:sqlite` 内存库照旧（B9）。
- **`http`、`connection`、`noise`、`prompts`**：`test` 同时跑 `vitest` 和 `bun test`（B4）；`connection` 的空数组 `it.each` 行不改测试，测试工具照 Vitest 的办法处理（rl-p4-pkgs）。
- **Server**：必改清单 M1–M11、M14；`ws` 换成别名（B12）；`tunnel-http.test.ts` 那条断言改成每块不超过 32 KiB、总字节数对；`package.json` 的脚本换成 `bun`；`bunfig.toml`；`vitest.config` 去掉。`config.ts` 的 `dispatcherBinary`、`cliBinary` 默认值和 `smoke.ts` 的路径按选定的打包方式核对（C 下不变）。
- **命令行**：`__server`、`__db-tools` 两个隐藏入口（分派前过 `inSession`）；`apps/cli/src/admin/ops.ts` 经 `runNodeScript` 跑的五个 Server 脚本（`relay`、`set-user`、`dev-to-live`、`session-stop`、`verification-remove`）改成由当前版本的 `bin/vibench` 执行（进程内，或经隐藏入口），它们只服务当前版本，不涉及别的版本目录；`service-run` 起 Server 改成起 `__server`；`dbTools` 按「升级的过渡」的规则跑目标版本自己的程序；`node-admin.ts` 只留给带 Node 的旧版本。
- **发布**：`deploy/release/` 不再下载和校验 Node；`build.ts` 把 Server 编进 `bin/vibench`（M12、M13），`--test-break server-start` 改成编译期注入；`manifest.ts`、`verify.ts` 去掉 `node`；`install.sh` 的读迁移数改用 `__db-tools`。选 B′ 时另加「升级的过渡」表里标 B′ 的各行和按程序名分派。
- **文档**：根 `AGENTS.md` 的模块表和本地开发一节、各模块 `AGENTS.md` 的运行和测试命令、`kb/docs/testing.md`、`kb/docs/deployment.md` 和安装包的说明。

### 实施步骤

每一步单独合并。标「窗口」的那一步开始前，在总 plan 的实施步骤里写明是哪个包、哪天开始（总 plan「两条线并行时的规则」）。

- [x] 1 在实验目录里把 Server 全部 198 个测试文件原样和加兼容层各跑一遍，按失败类别更新本 spec 的风险和第 6 步的估计。不改产品代码
- [x] 2 测试工具 `packages/test-kit`，各包测试改从它引入；仍在 vitest 下，照常合并
- [x] 3 能在 Node 上先做的必改项：M1、M3、M4、M5、M7、M8、M9、M10，M2、M6 的测试；照常合并
- [x] 4 窗口：`protocol`、`home`，再 `sessions`、`coordinator`，测试换成 `bun test`
- [x] 5 `http`、`connection`、`noise`、`prompts` 加 `bun test`（不冻结：只是多跑一边）
- [x] 6 窗口：Server 换到 Bun 上运行和测试，M1、M2 的测试在 Bun 下跑通（M2 核实不过的话再改；M6 已核实），M11，M14，B12 带来的两处测试竞争，`db-tools` 并发那条先查。估计约 2–3 天（推测，Q10：步骤 2、3 先合入的话，窗口里剩约 6 处各半天以内的小改，加一轮审阅和真实 claude 的走查）
- [x] 7 过渡版：旧版的迁移演练和 `dbTools` 能处理不带 Node 的版本目录（「升级的过渡」）。代码 cb630c66（CLI 0.32.3）。发布到 live 要在去 Node 的版本上 live 之前，由用户定时机；第 6 步合并后带 Node 的包没人验过，所以过渡版的包从第 6 步之前的提交构建（`--ref`），第 9 步演练也用这个包
- [x] 8 窗口：发布包和命令行（打包方式按用户的决定，M12、M13，`__server`、`__db-tools` 和它们的会话守卫，`ops.ts` 的五个脚本，坏包的新做法，`install.sh`、`manifest.ts`、`verify.ts`）
- [x] 9 live 副本上的升级、失败退回、回滚演练（验收标准 2、3、5）；测试账号上的安装演练（验收标准 1、4、6、8）；一台子设备的演练（验收标准 9）。2026-12-07 演练通过（`私有归档·2026-12-07-rl-p4-drill.md`）；通行密钥登录、验收标准 4、6 的 Claude 会话、9 按用户的决定留到发布 live 时验
- [x] 10 发布到 live（先问用户）。`deploy_all.sh --ref <过渡版提交>` 打不出过渡版的包（用的是当前 checkout 的构建脚本）：过渡版要在检出 `35791212` 的副本里构建后手动 `vibench upgrade --from`，再照常发 HEAD。2026-12-07 已发（`私有归档·2026-12-07-rl-p4-ship.md`）：验收标准 1、6 通过；3、4 用户验过通过；9 只验了 node 照常在线，其余三项用户定现在不专门验

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 1 没有 Node、三者都在运行、大小 | 测试账号上用安装包装一次：`find` 版本目录里没有 `node` 可执行文件，`vibench status` 三者都在；量包的大小 |
| 2 数据完好、失败退回、回滚 | `pnpm stack` 之外的隔离 `VIBENCH_HOME`，放 live 库的副本：先从上一版升到过渡版，再升到这一版，逐表计数和 `integrity_check`；用 `--test-break server-start` 编的坏包让升级失败一次，看自动退回后库和升级前相同；升级成功、写过数据后 `vibench rollback` 回到过渡版，它打开库、`service-run` 起得来；另验一次「没经过过渡版直接升」：升级在停服务之前失败、服务照常、库不变（旧版会原样报 `posix_spawn …/node/bin/node` 的 `ENOENT`，旧版的代码改不了，所以「先升到过渡版」写进发布说明，不要求报错本身说清楚；rl-p4-bridge 2026-12-07 查明） |
| 3 密码和通行密钥登录 | 同一个隔离环境里各登录一次 |
| 4 托管 Web 和推送 | 测试账号上从手机经托管 Web 打开一个 Issue，收一条推送；M2 的假代理测试证明配了代理时经过代理 |
| 5 管理子命令 | 每个子命令在升级前后各跑一次，对比输出 |
| 6 真实 Claude 会话经历升级 | 测试账号上一条正在工作的 Sonnet 会话（走代理），升级后看它自己接着做；对应 `kb/docs/verification-steps.md` 的第 9 步（重启 Dispatcher 自动恢复）和第 18 步（强制结束 Server） |
| 7 没有只能在 Node 上跑的产品代码 | `apps/` 和 `packages/` 里除 Web、中转、e2e 外，`package.json` 的脚本不出现 `node`，各包测试在 `bun test` 下通过 |
| 8 测试 Claude API Key 走代理 | M1 的假代理用例（含设了 `NO_PROXY` 的两个）在 `bun test` 下通过；测试账号上配一个记日志的本地代理，在设置页点一次「测试」，代理日志里有 `CONNECT api.anthropic.com:443` |
| 9 子设备照常 | 主设备升级后看一台测试用的子设备（照 `kb/docs/multi-device.md`，动 node 之前先问用户）：照常在线；把它的 Dispatcher 换成一个 `PROTOCOL_VERSION` 更旧的版本（`apps/dispatcher/src/self-update.ts` 只认「server speaks protocol version N」这个原因），看它下载新的、换上、照常在线；在另一个账号或机器上用安装脚本装一次；子设备上取一次主设备的代码 |

必改清单每条的测试见上表。收尾跑 `pnpm test:all`：这一期动了每个后端包。发布到 live 会结束会话，照 `kb/docs/deployment.md` 先问用户。
