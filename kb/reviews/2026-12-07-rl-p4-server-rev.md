---
created: 2026-12-07
tags:
  - review
  - runtime-layering
  - bun
  - server
---

# 第 4 期步骤 6 Server 换到 Bun（`7d4e4f07`、`d79112c3`、`74391c3b`、`1a134419`）独立审阅

## 协调者摘要（rl-p4-server-rev）

- **结论**：**通过**（0 项阻断，5 项建议）。四个提交按 B2、B9、B11、B12 及 M1/M2/M4/M5/M6/M11/M14/M15 落地到位，未发现代理绕过、数据风险、行为回归或测试弱化，可以签收。
- **审阅对象**：`35791212..1a134419`（`7d4e4f07` protocol `gen:schema`、`d79112c3` 根测试脚本、`74391c3b` 锁文件、`1a134419` Server 主体）；对照 `server-on-bun.md`、`私有归档·2026-12-07-rl-p4-server.md`、`kb/docs/claude-safety.md`、`kb/reviews/2026-12-07-rl-p4-musts-rev.md`。
- **证据**：23 个核心 Server 测试文件 343/343 通过（`bun test` 5× 并行）；断网 `sandbox-exec` + `NO_PROXY=*` 下 M1/M2/M8 4 文件 40/40 通过；`scripts/test/test-run.test.ts` 35/35 通过；`protocol` 与 `connection`（含 `tunnel:contract`）全过；独立探针在 `tmp/2026-12-07-runtime-layering/rl-p4-server-rev/`（`db-probe.ts`、`db-probe2.ts`、`sse-crash-probe.ts`）。
- S1｜S（建议）｜`apps/server/src/db/tools.ts:91-106`：`migrateCheck` 先开 `before` 只读连接（Bun 推迟关闭占 `-shm`），导致对 WAL 模式库直接调用时必抛 `database is locked`（升级路径经 `VACUUM INTO` 传 `DELETE` 快照不受影响，10/10 实证）。
- S2｜S（建议）｜`apps/server/src/db/client.ts:48-72`：`openDatabaseReadOnly` 在 `client.exec('PRAGMA schema_version')` 抛错时未关闭 `client`，且快速/新建路径均未对 `client` 设 `busy_timeout`。
- S3｜S（建议）｜`apps/server/package.json:21`：`test` 脚本默认 `--parallel=$(( $(getconf _NPROCESSORS_ONLN) / 2 ))` 在 1 核环境会算出 `0`，建议保底为 1。
- S4｜S（建议）｜`scripts/test-run.ts:181,341-364`：`bun test --parallel` 多 worker 交错输出时，`# Unhandled error between tests` 附带的文件名可能指向另一 worker 的文件头；`quietLine` 文案未列出 `VIBENCH_TEST_WORKERS=1`。
- S5｜S（建议）｜`apps/server/src/http/device-entry.ts:26-28`：`listenErrorCode` 按字面比较 IPv6 字符串，非规范大小写或未压缩 IPv6 可能误报 `EADDRNOTAVAIL`。

---

## 一、逐项核查

### 1. 测试有没有被弱化（重点 1）

- **全量用例数与跳过复核**：独立解析了 `tmp/2026-12-07-runtime-layering/rl-p4-server/before/vitest.json` 与 `runs/full3.xml`：
  - 换前（Vitest）：206 个文件、3319 条、0 跳过；
  - 换后（`bun test`）：207 个文件、3327 条、0 跳过、0 失败；
  - 逐文件计数比对：205 个文件用例数完全一致，仅新增 `test/db-read-only.test.ts`（+5）与 `test/device-entry.test.ts`（37 → 40，新增 `listenErrorCode` 3 条）。
- **`skipIf` / `runIf` / `.skip` / `.todo` 检查**：`git grep` 全 `apps/server/test/` 仅 `cli-install.test.ts:162` 一处 `describe.skipIf(!DARWIN_ARM64)`（本机正常执行，0 skipped）。
- **Bun 参数代入与 `compare.txt` 抽查**：
  - 115 处名字差异全部来自 Bun 1.4.2 的测试名渲染格式（不代入 `$label`/`$expected`/`$name` 且吃掉紧跟中文标点的 UTF-8 首字节、`%s` 不代入 boolean/number/undefined、不截断长标题）；
  - 抽查 `claude-api-credentials.test.ts:293-321`（`$label`、4 行对象表）与 `agent-selection.test.ts`、`packages/test-kit/src/suite.ts`，确认每一行对象参数均完整传入测试体执行，不存在传 `undefined` 或少跑。
- **改动过的测试文件逐一复核**：
  - `test/tunnel-http.test.ts:101-106`：按 spec 将块数断言改为 `>= 32`、每块 `<= 32768`、最大块 `=== 32768`、总字节 `1024 * 1024`（因 Bun 下 `new Response(1 MiB).body` 分 16 KiB + 其余两块，Node 为一整块），核心分片上限与完整性不变量未弱化；
  - `test/ws-frame-limit.test.ts:70`：落实前次审阅 **S4**，移除 `process.versions.bun ? 1006 : TOO_BIG` 分支，统一断言 `1009`（增强）；
  - `test/relay-connector.test.ts`、`test/tunnel-data.test.ts`：`vi` 改从 `@vibench/test-kit` 引入、`vi.mock('ws')` 改为 `vi.mock('ws-npm')`，用例与断言未变；
  - `test/agent-messages/support.ts:76-90`：`updatingAll()` 改读 `process.env.VIBENCH_UPDATE_SNAPSHOTS === '1'`，与 `packages/test-kit/src/expect.ts` 的 `toMatchFileSnapshot` 完全对齐；
  - `test/coordinator-inspect-cli.test.ts:84-86`：夹具关库前切 `PRAGMA journal_mode = DELETE`（M4），断言未变；
  - `test/permission-request.test.ts`、`test/agent-messages/replies.test.ts`、`test/issue-items.test.ts`、`test/answer-request.test.ts`：见第 4 节，均未弱化。

### 2. `ws` 换成 `ws-npm` 别名（重点 2）与前次审阅 S3/S4

- **无遗漏**：`git grep` 确认 `apps/server/` 已无任何 `from 'ws'`、`import('ws')`、`vi.mock('ws')` 或 `frame-limit` 残留；`src/frame-limit.ts` 已删除，`package.json` 与 `pnpm-lock.yaml` 同步将 `ws` / `@types/ws` 换为 `ws-npm: npm:ws@^8.22.0` / `@types/ws-npm: npm:@types/ws@^8.18.1`（同 Dispatcher 的 `ws-unix` 先例）。
- **四处接入点逐一核查**：
  - `src/gateway/gateway.ts`：`WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_BYTES })`，已挂 `socket.on('error', ...)` 与 `close` 清理，超长帧在入内存前由 npm `ws` 发 `1009` 关闭并触发 `error`/`close` 清理，不抛未捕获异常；
  - `src/relay/connector.ts`、`src/relay/data.ts`、`src/relay/join.ts`：三处 `maxPayload`（`RELAY_JSON_MAX_BYTES` / `MAX_RECORD_BYTES`）、`handshakeTimeout`、`followRedirects: false` 完整保留；`connector.ts` 保留 `unexpected-response`（M9）记录状态码并设 `relay_unreachable`。
- **S3 与 S4 处理**：
  - **S4**：已解决，`ws-frame-limit.test.ts` 网关超长帧用例在 Bun 下断言 `1009` 通过；
  - **S3**：删掉 `frame-limit.ts` 后回到 Node 上 npm `ws` 原生行为（`ws` 发 `1009`、发 `error` 置 `relay_unreachable`、走关闭握手重连，中转是己方服务），处理合理。
- **验证**：`ws-frame-limit.test.ts`（5/5）、`ws-handshake.test.ts`（6/6，含 302 不跟跳转）、`relay-refused.test.ts`（3/3）、`relay-connector.test.ts`、`tunnel-data.test.ts`、`hosted-login.test.ts`、`relay-host.test.ts`、`claude-provider.test.ts`、`device-tls-entrance.test.ts` 在 Bun 下全部通过。

### 3. M15 `openDatabaseReadOnly`（重点 3）

- **全量调用点核查**：`git grep DatabaseSync apps/server/src/` 逐一核对，所有只读开库处（`db/tools.ts` 4 处、`db/client.ts` `checkBackup`、`cli/session-inspect.ts`、`cli/coordinator-inspect.ts`、`cli/dev-to-live.ts`、`cli/issue-move.ts` 预览及快照检查、`cli/verification-remove.ts` 预览及快照检查）均已切换为 `openDatabaseReadOnly`；剩余直接 `new DatabaseSync` 全部为读写连接。
- **live 库与并发安全性实证**（`tmp/2026-12-07-runtime-layering/rl-p4-server-rev/db-probe.ts`、`db-probe2.ts`，Node 与 Bun 1.4.2 对比）：
  - **live Server 运行中**：`-wal` 已存在，直接走 `new DatabaseSync(path, { readOnly: true })`，绝不建读写连接、不与 Server 抢写锁；模拟 Server 持 `BEGIN IMMEDIATE` 写锁期间，`appliedMigrations`、`checkIntegrity`、`snapshot` 全部通过；
  - **live Server 停着且无 `-wal`**（Node 干净关库后的状态）：`opener` 只执行纯读 `PRAGMA schema_version`，不开启写事务；探针实证主库字节与 `mtime` 完全不变，关闭 `client` 后留下的 `db.sqlite-wal (0B)`、`db.sqlite-shm (32768B)` 与 Node 原生 `new DatabaseSync(path, { readOnly: true })` 产生的副作用**完全一致**；
  - **权限与并发**：主文件为 `0444` 时可读（与 Node 一致）；8 个 Bun 子进程并发对同一个无 `-wal` WAL 库调用 `openDatabaseReadOnly` 8/8 通过；关闭后不论 Node 还是 Bun 再次 `openDatabase` 读写正常；
  - **不选 `immutable=1` 合理**：虽然 `file:<path>?immutable=1` 在 Bun 下能不建 `-wal` 读取，但它在 TOCTOU 窗口遇到并发启动的 Server 会跳过锁读到损坏页，`openDatabaseReadOnly` 走完整 SQLite 锁协议安全得多。
- **发现**：无阻断，2 项建议（**S1**、**S2**）。

### 4. 测试竞争（重点 4）与 SSE 分块到达

- **两处权限自动允许竞争**（`test/support/auto-allow.ts`、`test/permission-request.test.ts`、`test/agent-messages/replies.test.ts`）：
  - 核查 `apps/server/src/domain/sessions/service.ts:2669-2679`：自动允许 `this.decidePermission(..., { allow: true, auto: true })` 在 `return result.ackSeq` 之前同步发起，因此当测试 `await dispatcher.waitForAck(...)` 返回时，该次自动允许的 Promise 必然已登记进 `watchAutoAllows` 的 `started` 数组；`await autoAllows.settled()` 精确等待服务端自动允许（及 `inFlight` 锁释放）结束，无 sleep、无放宽时限、无漏网窗口。
- **两处 SSE 推送竞争**（`test/issue-items.test.ts:337`、`test/answer-request.test.ts:242-250`）：
  - `issue-items.test.ts` 改为显式等第 6 条（最后一个预期事件 `issue.activity.updated` 且 `attention !== null`）后再 `close()`，全部 6 条事件顺序和内容断言保持原样；
  - `answer-request.test.ts` 改为先等与 `final.updatedAt` 一致且 `state === 'done'` 的 `session.item.updated` 到达后再 `close()` 并比对 `pushed.at(-1).item`，断言未松。
- **SSE 断开时的 `stream_closed` 日志核实**（`sse-crash-probe.ts`）：
  - 跑测试时注意到 stderr 打印 `error: stream_closed`（来自 `src/relay/streams.ts:129`）。用独立进程分别在 `bun src/main.ts` 和 `node src/main.ts` 上实测打开 `/api/stream` 后客户端中止：两者表现完全一致（`@hono/node-server` 捕获并打印到 stderr，进程存活、`exitCode=null`、`/healthz` 返回 `200`），不是 Bun 引入的新崩溃。

### 5. `bunfig.toml`、并行数、`scripts/test-run.ts` 与生成脚本（重点 5）

- **`bunfig.toml` 的 `env = false`**：在临时目录与 `apps/server` 目录实测确认：
  - 不带 `--env-file` 时不自动读取 `.env`（与 Node 一致，测试不被本地 `.env` 污染）；
  - 显式带 `--env-file=.env`（`dev`、`start`、`passkey:link`、`user:set`）时，文件存在正常加载、不存在不报错退出（与 Node `--env-file-if-exists=.env` 一致）。
- **并行数与根脚本**：`scripts/test-run.ts` 的 `quietGroup` 增加 `VIBENCH_TEST_WORKERS: '1'`，不干扰其他包；`scripts/test/test-run.test.ts` 35/35 全过。记 2 项建议（**S3**、**S4**）。
- **生成脚本与验收标准 7**：`packages/protocol/package.json`（`7d4e4f07`）与 `packages/connection/package.json`（`1a134419`）已换到 `mise exec -- bun` 并去掉 `tsx`；`git grep` 确认除 `web`、`relay`、`e2e` 外所有后端 `package.json` 脚本已无 `node`/`tsx`；`packages/connection` 的 `tunnel:contract --base HEAD` 与两端测试（Vitest + Bun）、`packages/protocol` 测试均通过。
- **M14（`device-entry.ts`）**：`listenErrorCode` 在 Bun 下将非本机网卡 IP 的 `EADDRINUSE` 映射为 `EADDRNOTAVAIL`，通配地址与主机名照旧；`device-entry.test.ts` 40/40 通过。记 1 项轻微建议（**S5**）。

### 6. 代理 M1、M2、M8 在 Bun 下的实测（重点 6）

- 在 macOS 断网沙箱（`sandbox-exec` 仅放行 `localhost:*` 与 `unix-socket`，拒绝一切外网出站）且外层强制注入 `NO_PROXY=* no_proxy=* HTTP_PROXY=http://127.0.0.1:1 HTTPS_PROXY=http://127.0.0.1:1` 条件下，运行：
  - `test/anthropic-proxy.test.ts`（14/14）
  - `test/claude-api-credentials.test.ts`（21/21）
  - `test/push-proxy.test.ts`（4/4）
  - `test/smoke-proxy.test.ts`（1/1）
- 合计 40/40 全部通过：M1（Anthropic API Key 测试）与 M2（Web Push）在 Bun 下确实经代理、`NO_PROXY` 绕不过、代理认证不泄露到上游；M8（`smoke`）不受外层代理变量干扰。

---

## 二、发现详情

### S1（建议）：`migrateCheck` 对 WAL 模式库直接调用在 Bun 下必抛 `database is locked`

- **位置**：`apps/server/src/db/tools.ts:91-106`
- **现象**：`migrateCheck` 先在第 91 行用 `openDatabaseReadOnly(database)` 打开 `before` 并调用 `migrationNames(before)`（创建预编译语句），第 96 行 `before.close()` 在 Bun 下被推迟到 GC；若传入的 `database` 本身是 WAL 模式（无论有无 `-wal`），`before` 在 GC 前占着 `-shm`，随后第 99 行 `openDatabase` 跑完迁移、第 105 行执行 `PRAGMA journal_mode = DELETE` 时被自己的 `before` 连接挡住，必抛 `database is locked`（探针 `db-probe.ts` `case5-migrate-wal-nolog`、`case5-migrate-wal-withlog` 实证：Node 均正常，Bun 均报错）。
- **为什么不属于阻断**：唯一生产调用方 `apps/cli/src/admin/upgrade.ts:288-289` 传给 `migrateCheck` 的是 `snapshot()`（`VACUUM INTO`）产出的快照，而 `VACUUM INTO` 产出固定为 `DELETE` 模式（实测对运行中 WAL 库做 `snapshot` → header `[1, 1]` → `migrateCheck` 连跑 10/10 全过）；执行者已在总结与 spec 说明此限制，不影响升级/退回/回滚与 spec「必须保持不变的行为」。
- **建议改法**：在 `migrateCheck` 里避免先另开 `before` 连接——例如让 `openDatabase` 的 `OpenOptions` 支持传入 `onBeforeMigrate` 或直接将 `migrateSafely` 计算出的已执行迁移名暴露给调用方，单连接完成读取、迁移与切 `DELETE`，即可让 `db-tools migrate-check` 对任意模式的副本都与 Node 一致。

### S2（建议）：`openDatabaseReadOnly` 异常路径未关 `client` 且未设 `busy_timeout`

- **位置**：`apps/server/src/db/client.ts:48-72`
- **现象**：
  1. 第 53–56 行若 `client.exec('PRAGMA schema_version')` 抛错，`finally` 只关闭了 `opener`，未关闭已创建的 `client`；
  2. `opener` 设了 `PRAGMA busy_timeout = 5000`，但 `client` 自身在快速路径（第 49 行）和 `opener` 路径（第 55 行）均未设 `busy_timeout`（`db/tools.ts` 的 `snapshot`、`checkIntegrity`、`appliedMigrations` 也没设，遇短暂锁会立刻报 `database is locked`）；
  3. `inWalMode(path)` 未检查 `statSync(path).isFile()`，传入目录路径时 `readSync` 报原始 `EISDIR`。
- **为什么不属于阻断**：正常只读场景（含 live 运行中、停机无 `-wal`、8 进程并发、`0444` 文件）均通过且不改主库；`db/tools.ts` 原在 Node 下也未设 `busy_timeout`，不构成回归。
- **建议改法**：在 `openDatabaseReadOnly` 内部给 `client` 统一加 `PRAGMA busy_timeout = 5000` 并用 `try/catch` 在初始化失败时 `client.close()`；`inWalMode` 先判 `statSync(path, { throwIfNoEntry: false })?.isFile()`。

### S3（建议）：`apps/server/package.json` 的 `test` 并行数在 1 核环境会算出 `0`

- **位置**：`apps/server/package.json:21`
- **现象**：`--parallel=${VIBENCH_TEST_WORKERS:-$(( $(getconf _NPROCESSORS_ONLN) / 2 ))}` 在 1 核环境里整数除法得 `0`。
- **为什么不属于阻断**：开发与运行环境均为多核 Apple Silicon Mac，不会触发。
- **建议改法**：写成 `$(( n = $(getconf _NPROCESSORS_ONLN) / 2, n > 0 ? n : 1 ))` 或由小脚本计算。

### S4（建议）：并行输出下 `scripts/test-run.ts` 的 `# Unhandled error between tests` 文件名可能漂移，且 `quietLine` 未列 `VIBENCH_TEST_WORKERS`

- **位置**：`scripts/test-run.ts:181,341-364`
- **现象**：实测 `bun test --parallel=5` 多 worker 并发输出时，会交替打印不同文件的 `test/<file>:`；若 `# Unhandled error between tests` 前面恰好穿插了另一 worker 的文件头（或 stdout/stderr 到达顺序错位），`#files.get(prefix)` 拼出的文件名可能指错文件。另外第 181 行 `quietLine` 文案未列出新增的 `VIBENCH_TEST_WORKERS=1`。
- **为什么不属于阻断**：失败本身和退出码 1 必被捕获并列出，完整输出仍在 `tmp/test-runs/` 日志中，不影响根命令判定。
- **建议改法**：摘要中注明并行模式下该文件名仅供参考（以日志为准），或把 `quietLine` 补上 `VIBENCH_TEST_WORKERS=1`。

### S5（建议）：`listenErrorCode` 对非规范 IPv6 字面量比较

- **位置**：`apps/server/src/http/device-entry.ts:26-28`
- **现象**：`info.address === bind` 做字面相等判断；若 `bind` 写成大写或未压缩 IPv6（如 `FD7A:115C:A1E0::7` 或 `0:0:0:0:0:0:0:0`），会与 `os.networkInterfaces()` 返回的小写压缩形式不相等而被归为 `EADDRNOTAVAIL`。
- **为什么不属于阻断**：实际配置（Tailscale IPv6、常见地址）均使用规范小写压缩形式，且错误码仅用于 `vibench status` 展示，不影响重试逻辑。
- **建议改法**：仅在 `isIP(bind) === 6` 时将双方做简单小写/规范化后再比对（如经 `new URL(\`http://[\${ip}]\`).hostname` 统一格式）。

---

## 三、验证、核对、没验证

- **验证**：
  - `apps/server` `pnpm test` 23 个核心测试文件（`anthropic-proxy`、`claude-api-credentials`、`push-proxy`、`smoke-proxy`、`db-durability`、`db-read-only`、`db-tools`、`coordinator-inspect-cli`、`ws-frame-limit`、`ws-handshake`、`relay-refused`、`relay-connector`、`tunnel-data`、`tunnel-http`、`device-tls-entrance`、`hosted-login`、`relay-host`、`claude-provider`、`device-entry`、`permission-request`、`agent-messages/replies`、`issue-items`、`answer-request`）：343/343 通过（`bun test` 5× 并行，5.93 s）。
  - 断网 `sandbox-exec` + `NO_PROXY=* no_proxy=* HTTP_PROXY=http://127.0.0.1:1 HTTPS_PROXY=http://127.0.0.1:1` 下跑 M1/M2/M8 4 个测试文件：40/40 通过（0.84 s）。
  - `mise exec -- node --test scripts/test/test-run.test.ts`：35/35 通过。
  - `packages/connection` `pnpm tunnel:contract --base HEAD` 与 `pnpm test`（Vitest + Bun 210/210）、`packages/protocol` `pnpm test`：全部通过。
  - 独立探针（`tmp/2026-12-07-runtime-layering/rl-p4-server-rev/`）：`db-probe.ts`、`db-probe2.ts`（Node vs Bun 对比 M15 全部边界与 8 进程并发、10/10 `snapshot`→`migrateCheck`）、`sse-crash-probe.ts`（Bun vs Node 实跑 `src/main.ts` 验证 SSE 断开行为）、`bunfig.toml` `env = false` 与 `--env-file` 实测；独立脚本复核 `before/vitest.json` vs `runs/full3.xml` 全量 207 个文件逐一计数。
- **核对**：对照 `tasks/rl-p4-server-rev.md` 全部 6 项重点、brief 决定表第 9 条阻断标准、spec B2/B9/B11/B12 与 M1/M2/M4/M5/M6/M11/M14/M15、前次审阅 S3/S4 逐项核实，全部覆盖；未改动任何代码、未提交。
- **没验证**：未重跑全部 207 个 Server 测试文件（复用执行者三遍全量及根目录 `pnpm test --changed` 结果，且已针对全部改动和高风险领域独立重跑 23 个文件 343 条）；未对着真实 Claude、外网代理、真实中转或 `pnpm stack` 走查（由后续 e2e/第 9 步演练覆盖）。
