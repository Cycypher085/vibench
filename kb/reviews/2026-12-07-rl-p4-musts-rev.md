---
created: 2026-12-07
tags:
  - review
  - runtime-layering
  - bun
  - server
---

# 第 4 期必改项（`93c9052f`）独立审阅

## 协调者摘要（rl-p4-musts-rev）

- **结论**：**不通过**（1 项阻断，5 项建议）。产品代码（M1、M3、M4、M5、M7、M8、M9）与代理安全要求整体扎实；阻断仅在一处被悄悄弱化的旧测试，改动很小，修完即可签收。
- **审阅对象**：`93c9052f`（`rl-p4-musts`，第 4 期步骤 3）；对照 `server-on-bun.md`（70ba5d6e+）、`私有归档·2026-12-07-rl-p4-musts.md`、`kb/docs/claude-safety.md`。
- **证据**：13 个改动/新增测试文件共 153 条用例在 Node 与断网 Bun 1.4.2 均全过；边界探针在 `tmp/2026-12-07-runtime-layering/rl-p4-musts-rev/`（`probe.ts`、`probe2.ts`）。
- B1｜B（阻断）｜`apps/server/test/db-tools.test.ts:39,58-77`：`database()` 切为 `DELETE` 模式后，「还开着的库（WAL 里的也在）」不再处于 WAL 模式，`-wal` 从未创建，测试被悄悄弱化。
- S1｜S（建议）｜`apps/server/src/domain/anthropic-http.ts:246-258`：正常收到响应后未在 `incoming.once('close')` 解除 `abort` 监听，引用留到 10 s 超时后才释放。
- S2｜S（建议）｜`apps/server/src/db/client.ts:44-45`、`apps/server/src/cli/dev-to-live.ts:322`：`openDatabase` 先切 WAL 再设 `busy_timeout`；`dev-to-live` 的 `openReadOnly` 未设 `busy_timeout`。
- S3｜S（建议）｜`apps/server/src/relay/connector.ts:149-154`：控制连接已连上后收到超长帧只 `ws.close(1009)`，对端不回 Close 帧时 `data` 与心跳会等 30 s 才清理（B12 换 npm `ws` 后由 `ws` 自己拒收）。
- S4｜S（建议）｜`apps/server/test/ws-frame-limit.test.ts:74`：网关超长帧用例在 Bun 下断言 `1006`，Server 窗口按 B12 换 npm `ws` 别名后需改回 `1009` 并决定 `frame-limit.ts` 去留。
- S5｜S（建议）｜`apps/server/src/relay/host.ts:241`：`...(tunnel ? { logger: tunnel.logger } : {})` 在 `tunnel.logger` 为 `undefined` 时会覆盖 `this.options.logger`，宜改为 `tunnel?.logger`。

---

## 一、逐项核查

### 1. M1 代理（`apps/server/src/domain/anthropic-http.ts`、`anthropic-proxy.test.ts`、`claude-api-credentials.test.ts`）

- **经代理与 `NO_PROXY`**：改用 `node:https` + `https-proxy-agent@^7.0.6`（MIT，与 AGPL-3.0 兼容，原本已是 `web-push` 的传递依赖），彻底移除了 `apps/server` 对 `undici` 的依赖与引用。`anthropic-proxy.test.ts` 调真实的 `anthropicHttpsFetch({ ca })` 指向真 URL `https://api.anthropic.com/v1/messages`，假代理收 `CONNECT api.anthropic.com:443 HTTP/1.1` 并转发到本地假 TLS 上游；实测在设 `NO_PROXY=*` / `no_proxy=*` 及 `NO_PROXY=api.anthropic.com` / `no_proxy=api.anthropic.com` 时，Node 与断网 Bun 1.4.2 均走代理、不直连。
- **代理凭据不外泄**：查了 `https-proxy-agent@7.0.6` 源码（`dist/index.js:108-111`）：`proxy.username || proxy.password` 任一项非空时仅在 `CONNECT` 报文里写 `Proxy-Authorization: Basic ...`，绝不进入隧道内请求头；`parseProxy()` 在发起连接前校验 URL 与 `decodeURIComponent(username/password)`，非法编码直接抛错返回 `network`、不建连接。
- **代理拒绝 `CONNECT` 不冒充上游**：通过 `request.once('proxyConnect')` 记录 `refused = connect.statusCode !== 200`，在 `response` 回调里销毁 `incoming` 并拒绝为 `proxy_refused`（映射 `network`），堵住了 `https-proxy-agent` 将代理 401/201/502/407 重放成上游响应的坑。
- **上限、超时与跳转**：16 KB 响应上限（`readReply` 分块读超限 `reader.cancel()` 返回 `upstream`）、10 s 超时（`AbortSignal.timeout(TIMEOUT_MS)` 经 `AbortSignal.any` 串联）、拒绝 `301/302/303/307/308` 跳转（`node:https` 不自动跳转，收到即销毁返回 `network`，与原 `undici` `redirect: 'error'` 一致）均与改前一致。
- **补充边界实测**（`tmp/2026-12-07-runtime-layering/rl-p4-musts-rev/probe.ts`、`probe2.ts`，Node 与断网 Bun 1.4.2 均通过、无未捕获异常）：
  - `AbortSignal.timeout` 在挂起 `CONNECT` 上按时中止并返回 `network`；
  - 仅用户名（`user@`）、仅密码（`:pass@`）配代理返回 407 无正文时认证头正确且返回 `network`；
  - 代理放行 `CONNECT` 后上游挂在 TLS 握手阶段时中止，代理连接被关闭（`openAfter: 0`）；
  - `https://` 代理挂起 `CONNECT` 时中止，TLS 代理连接同样被关闭（`open: 0`）；
  - 上游 407 返回 `network`；代理 `ECONNREFUSED` 返回 `network`；已中止的信号不连代理；
  - 无代理且环境有 `HTTPS_PROXY` 时直连，不发往 `HTTPS_PROXY`；
  - 成功响应后进程立即退出，不被 10 s `AbortSignal.timeout` 挂住；响应后或 HTTP 500 `body.cancel()` 后再触发 abort 无未捕获异常。
- **发现**：无阻断，1 项建议（**S1**）。

### 2. M2 Web Push 代理（`push-proxy.test.ts`、`support/send-push.ts`）

- 用子进程（随当前测试运行时 `process.execPath`）调真实 `webPushSender` 发往无法解析的 `https://push.example.invalid/send/fixture`，通过 `NODE_EXTRA_CA_CERTS` 信任假推送服务证书，覆盖普通代理、`NO_PROXY=*`、`NO_PROXY=push.example.invalid`、带用户名密码代理 4 条用例。
- 在 Node 与断网 Bun 1.4.2 下均 4/4 通过，产品代码无需修改。无发现。

### 3. M3 `PRAGMA synchronous = FULL`（`apps/server/src/db/client.ts`、`db-durability.test.ts`）

- `openDatabase` 显式执行 `PRAGMA synchronous = FULL`；`db-durability.test.ts` 验证新库与已迁移库两次打开 `PRAGMA synchronous` 均为 `2`。Node 与 Bun 1.4.2 均通过。无发现。

### 4. M4 关库后还要用这个文件（`db/tools.ts`、`cli/*-inspect.ts`、测试文件）

- **`migrateCheck`**（`db/tools.ts:103`）：仅用于独占的临时快照副本，关库前切 `PRAGMA journal_mode = DELETE` 写回并清掉 `-wal`/`-shm`，不会影响其他进程，不丢数据；`db-tools.test.ts` 补上了「目录只剩主文件且可只读打开」的断言。
- **`clearDeviceToken`**（`db/tools.ts:114`）：执行者决定只做 `PRAGMA wal_checkpoint(TRUNCATE)` 而非 `journal_mode = DELETE`。核实合理且安全：
  - `owner` 锁只排斥 Server，不排斥只读命令行（如 `session-inspect`）。若存在并发只读连接，切 `DELETE` 会在 `UPDATE` 已提交后抛 `database is locked`，把实际已生效的操作报成失败；
  - `wal_checkpoint(TRUNCATE)` 遇并发读者时不抛错（返回 `busy=1`，改动已在 WAL 中不会丢失），无读者时立即写回主文件（`db-durability.test.ts` 已在 Bun 下验证只拷主文件即可读到清掉的 `tokenHash`）；`clear-device-token` 是短命 CLI 进程，执行完立即退出，不会留下长进程 GC 延迟关闭竞争。
- **`session-inspect` / `coordinator-inspect`**：`openReadOnly` 加上 `PRAGMA busy_timeout = 5000`，`db-durability.test.ts` 已验。
- **全仓碰库路径核查**：逐一复核了 `apps/server/src/`（`snapshot`、`backUp`/`checkBackup`、`smoke.ts`、`issue-move.ts`、`verification-remove.ts`、`dev-to-live.ts`、`owner.ts`、`relay/state.ts`）与 `apps/cli/src/admin/`（`upgrade.ts` 的 `takeSnapshot`/`restoreIfChanged`/`putDatabase` 等），生产路径未发现因 Bun 延迟关闭导致数据丢失的遗漏。
- **发现**：1 项阻断（**B1**，测试被悄悄弱化），1 项建议（**S2**）。

### 5. M5、M6、M7、M8、M9

- **M5（`frame-limit.ts`、`gateway.ts`、`relay/{connector,data,join}.ts`、`ws-frame-limit.test.ts`）**：`refuseOversized` 正确处理 `Buffer` / `ArrayBuffer` / `Buffer[]` 长度，超限移除 `message` 监听并以 `1009` 关闭；4 处接入点的清理与状态语义和改前一致（Node 与 Bun 1.4.2 均 5/5 通过）。按决定 B12，Server 窗口将改用 npm `ws` 别名；本批改动保留，记 2 项建议（**S3**、**S4**）。
- **M6（`ws-handshake.test.ts`）**：6 条用例覆盖控制连接、兑换邀请、设备通道的不回握手超时与 302 不跟跳转，Node 与 Bun 1.4.2 均 6/6 通过。产品代码无需改。
- **M7（`runtime.ts`、`device-tls-entrance.test.ts`）**：`'encrypted' in request.socket && request.socket.encrypted === true` 替换 `instanceof TLSSocket`；全仓无其他 `TLSSocket` 引用；`device-tls-entrance.test.ts` 覆测 HTTPS（`'device'`）与明文（`'unprotected'`），Node 与 Bun 1.4.2 均 2/2 通过。
- **M8（`smoke.ts`、`smoke-proxy.test.ts`）**：`smoke.ts` 改用 `node:http` `get`；核查 `apps/server/src/` 已无其他出网全局 `fetch`、`launcher.ts` 的 `SERVER_ENV` 白名单无代理变量；`smoke-proxy.test.ts` 在 Node 与 Bun 1.4.2 均通过。
- **M9（`relay/connector.ts`、`relay/host.ts`、`relay-refused.test.ts`）**：`unexpected-response` 记 warn 日志（含 `status`）、通过 `unreachable()` 设 `relay_unreachable` 并 `ws.terminate()`，避免 Bun 下 `terminate()` 不触发 `error` 事件导致状态退化为 `relay_disconnected`，用户可见状态与重试节奏不变。2 条用例在 Node 与 Bun 1.4.2 均通过。记 1 项建议（**S5**）。

### 6. 旧测试是否被悄悄弱化（专项核查）

| 文件 | 改动内容 | 判定 |
|---|---|---|
| `apps/server/test/claude-api-credentials.test.ts:355` | `dispatcher: expect.anything()` → `proxy: new URL(dedicated)` | **未弱化**（断言收紧为精确 URL） |
| `apps/server/test/db-tools.test.ts:39,58-77` | `database()` 切 `DELETE` 使「还开着的库（WAL 里的也在）」不再处于 WAL 模式 | **阻断（B1）**：被悄悄弱化 |
| `apps/server/test/db-tools.test.ts:126` | 新增 `expect(appliedMigrations(path)).toBe(MIGRATION_NAMES.length + 1)` | **未弱化**（增强） |
| `apps/server/test/db-tools.test.ts:157-160` | 「输出一行 JSON」里 `migrate-check` 改用单独的 `checked = database()` | **未弱化**（用例原本测三命令 CLI 输出格式，生产中 `migrate-check` 也不和 `migrations` 共用同一库） |
| `apps/server/test/issue-move.test.ts:108,128` | `templateDatabase()`、`database()` 关前切 `DELETE` | **未弱化**（用例无 WAL 行为断言） |
| `apps/server/test/verification-remove.test.ts:73` | `templateDatabase()` 关前切 `DELETE` | **未弱化**（`fixture()` 拷贝后立即调用 `openDatabase()` 切回 WAL） |
| `apps/server/test/coordinator-inspect.test.ts:63` | 写完夹具库关前切 `DELETE` | **未弱化**（用例测只读检查输出，无 WAL 断言；无 `-wal` 的 WAL 库只读问题已登记为 M15） |

---

## 二、发现详情

### B1（阻断）：`db-tools.test.ts` 的「还开着的库（WAL 里的也在）」不再处于 WAL 模式

- **位置**：`apps/server/test/db-tools.test.ts:39`、`apps/server/test/db-tools.test.ts:58-77`
- **现象**：`database()` 在关库前加入了 `db.$client.exec('PRAGMA journal_mode = DELETE')`。随后的用例 `'还开着的库（WAL 里的也在）：写进目标目录（0600），快照完好，迁移条数对，源库不动'` 写成：
  ```ts
  const path = database();
  const writer = new DatabaseSync(path);
  writer.exec('PRAGMA wal_autocheckpoint = 0');
  writer.exec("UPDATE users SET username = 'still-in-wal'");
  const target = join(temp(), 'backups', '20261113T120000Z-0.16.0');
  const result = snapshot(path, target);
  ```
  由于 `path` 已被切成 `DELETE` 模式，且 `writer` 未重新打开 WAL 模式，`PRAGMA wal_autocheckpoint = 0` 不起作用，`UPDATE` 直接写入主库文件，`-wal` 文件根本不会生成。独立探针（`tmp/2026-12-07-runtime-layering/rl-p4-musts-rev/probe.ts`）在 Node 和 Bun 1.4.2 下均复现：`PRAGMA journal_mode` 为 `delete`，`existsSync(`${path}-wal`)` 为 `false`。
- **为什么属于阻断**：命中 brief 决定表第 9 条「测试被悄悄弱化」。该用例原本是整个测试套件里验证 `snapshot()`（`VACUUM INTO`）能抓取未 checkpoint 的 WAL 写入的防线；改动后测试虽全绿，却退化成只测普通 `DELETE` 模式主文件快照。
- **建议改法**：在 `'还开着的库（WAL 里的也在）'` 里 `writer` 打开后、设 `wal_autocheckpoint = 0` 之前加上 `writer.exec('PRAGMA journal_mode = WAL')`，并在调用 `snapshot(path, target)` 前断言 `expect(existsSync(`${path}-wal`)).toBe(true)`（确保未 checkpoint 的写入确实留在 `-wal` 里）。

---

### S1（建议）：`anthropicHttpsFetch` 收到响应后未在流关闭时移除 `abort` 监听

- **位置**：`apps/server/src/domain/anthropic-http.ts:246-258`
- **现象**：`request.once('close', () => { if (!response) signal.removeEventListener('abort', abort); })` 只在未收到 `response` 时移除监听；正常收到响应并读完后，`abort` 回调仍挂在 `signal` 上，直到 10 s 后的 `AbortSignal.timeout` 触发才移除并额外调一次 `response.destroy(timeout)` / `request.destroy()`。
- **为什么不属于阻断**：实测（`probe.ts`、`probe2.ts`）在 Node 和 Bun 1.4.2 下均无未捕获异常、不阻止进程退出，且 10 s 后自动释放，不会造成永久泄漏。
- **建议改法**：在 `response = incoming` 后挂 `incoming.once('close', () => signal.removeEventListener('abort', abort))`。

### S2（建议）：`openDatabase` 的 `busy_timeout` 顺序与 `dev-to-live` 的只读连接

- **位置**：`apps/server/src/db/client.ts:44-45`、`apps/server/src/cli/dev-to-live.ts:322`
- **现象**：
  1. `openDatabase` 先 `PRAGMA journal_mode = WAL` 再 `PRAGMA busy_timeout = 5000`。若将来有进程在另一只读连接打开期间把一个 `DELETE` 模式的库切回 WAL，会不等 5 秒直接报 `database is locked`（`rl-p4-musts` 总结「交给协调者」第 3 条也指出了这一点）。
  2. `dev-to-live.ts` 的 `openReadOnly` 也直接 `new DatabaseSync(path, { readOnly: true })` 而未设 `busy_timeout = 5000`，与本批补齐的 `session-inspect` / `coordinator-inspect` 不一致。
- **为什么不属于阻断**：两处均为既有代码行为，当前升级路径下 `migrateCheck` 只跑在独占快照上，不构成现有路径回归或数据丢失。
- **建议改法**：Server 窗口或顺手把 `PRAGMA busy_timeout = 5000` 提到 `PRAGMA journal_mode = WAL` 之前，并给 `dev-to-live.ts` 的 `openReadOnly` 补上 `PRAGMA busy_timeout = 5000`。

### S3（建议）：`relay/connector.ts` 已连接状态下超长帧的延迟清理

- **位置**：`apps/server/src/relay/connector.ts:149-154`
- **现象**：收到超长帧时仅调 `refuseOversized`（内含 `ws.close(1009)`）并设 `error`/`state`，未立即停掉 `this.data` 和 `this.heartbeat`。如果对端不回复 Close 帧，连接会等到 `ws` 关闭超时（30 s）后才触发 `close` 做清理和重连。
- **为什么不属于阻断**：B12 已定 Server 窗口改用 npm `ws` 别名，届时 `ws` 会在帧进入前以 1009 关闭并触发 `error`/`close`；且中转是己方服务，正常会回复 Close 帧。
- **建议改法**：若 Server 窗口仍保留 `frame-limit.ts`，此处可在 `ws.close(1009)` 后立即 `this.closeData()` 并 `clearInterval(this.heartbeat)`。

### S4（建议）：Server 窗口按 B12 切换 npm `ws` 后更新 `ws-frame-limit.test.ts` 断言

- **位置**：`apps/server/test/ws-frame-limit.test.ts:74`
- **现象**：网关超长帧用例写了 `expect((await dispatcher.waitForClose(8000)).code).toBe(process.versions.bun ? 1006 : TOO_BIG)` 以适配 Bun 内置 `ws` 服务端 16 MiB 断连码 `1006`。
- **为什么不属于阻断**：在当前内置 `ws` 下这是如实反映运行时行为，待 Server 窗口按 B12 改用 npm `ws` 别名时，该用例在 Bun 下会返回 `1009` 而自动提醒更新。
- **建议改法**：Server 窗口切完 npm `ws` 别名后，改为固定断言 `TOO_BIG`（`1009`），并同步确认 `frame-limit.ts` 与 `kb/docs/server-internals.md` 去留，同时在 Bun 下重跑 `ws-handshake.test.ts`（特别是 302 跳转三条）。

### S5（建议）：`relay/host.ts` 传递 `logger` 时避免用 `undefined` 覆盖 `options.logger`

- **位置**：`apps/server/src/relay/host.ts:241`
- **现象**：`...(tunnel ? { logger: tunnel.logger } : {})` 在 `tunnel` 存在但 `tunnel.logger` 未传时会覆盖 `...this.options` 里的 `logger`。
- **为什么不属于阻断**：`runtime.ts:448` 始终传入 `logger`，现有调用方不受影响。
- **建议改法**：改为 `...(tunnel?.logger ? { logger: tunnel.logger } : {})`。

---

## 三、验证记录

- **验证**：
  - Node（vitest）：`apps/server` 下跑全部 13 个改动/新增测试文件（`anthropic-proxy`、`claude-api-credentials`、`push-proxy`、`db-durability`、`db-tools`、`issue-move`、`verification-remove`、`coordinator-inspect`、`device-tls-entrance`、`smoke-proxy`、`relay-refused`、`ws-frame-limit`、`ws-handshake`），13/13 文件、153/153 用例通过（6.37 s）。
  - Bun 1.4.2（断网 `sandbox-exec` + 第 3 期兼容层镜像，`--parallel=2 --timeout 10000`）：同样 13 个文件 153/153 用例通过（4.07 s）。
  - 边界探针（`tmp/2026-12-07-runtime-layering/rl-p4-musts-rev/probe.ts`、`probe2.ts`）：在 Node 与断网 Bun 1.4.2 下复现 B1（`journal_mode: "delete"`, `walExists: false`），并验证 M1 全部边界条件均无异常。
- **核对**：对照 `tasks/rl-p4-musts-rev.md` 四项重点与 brief 决定表第 9 条阻断标准逐项复核，全部覆盖。
- **没验证**：未对着真实外网代理 / Anthropic / 推送服务 / 中转运行（均为本机假代理与假服务）；未改动代码、未提交。
