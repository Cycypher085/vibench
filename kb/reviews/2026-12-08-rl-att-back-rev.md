---
created: 2026-12-08
tags:
  - review
  - coordinator
  - artifact
  - attachments
  - runtime-layering
---

# 附件与 Artifact 后端代码审阅（rl-att-back-rev）

## 协调者摘要（rl-att-back-rev）

- **结论**：通过（0 项阻断，4 项建议，1 项确认暂不改）。两份 spec、设计审阅（B1–B5、I1–I6）和 MCP 实测结论均已完整落地，无安全、数据、行为回归或测试弱化问题。
- **审阅对象**：`2d0ad9e6`（`packages/http`）、`3afe39ac`（实现）；只读审阅，不提交。
- `S1`（建议）`packages/coordinator/src/control/attachments.ts` L66-92：`deliverOne` 缺少 `try/finally` 清理 `ctx.pending.deliveries`，若查库或自定义 `deviceFiles` 抛异常会让该消息及后续消息永久卡住。
- `S2`（建议）`packages/sessions/src/files.ts` L160-190,262-350：`statFile`/`readFile` 漏检 `env.isClosed()`（与 `artifacts.md` L224 及实施步骤不符，且缺单测）；`deliverShared` 按 `runner` 复用在途 Promise 时未排除已 `close()` 的实例。
- `S3`（建议）`apps/server/src/domain/coordinator-files.ts` L159：`takeAttachments` 直接沿用 `attachment_uploads.mime`（仅经 `FILE_TYPES`），未过 `coordinatorMime`，导致 `.diff`/`.ts` 等代码附件落成 `application/octet-stream`（查看器打不开），与 Artifact/reply-file 不一致。
- `S4`（建议）`packages/coordinator/src/tools/artifact-tool.ts` L323-333、`artifacts.test.ts` L201-222：`inTurn` 排队期间未扣减 `deadlineMs`；MCP batch 串行单测被 `inTurn` 队列遮蔽，未独立守住 `mcp()` 自身串行。
- `S5`（建议）`apps/server/test/coordinator-files.test.ts`：补测过期上传 409、`ended` Coordinator 带附件发送回滚保留暂存、CLI/session 凭据访问新文件路由 403。
- **重点 8 结论**：Thread 页 `entryView` 逐条查 `entryFiles` **现在不需要改**（仅命中 `worker.turn_end` 与带附件消息，SQLite 本地主键点查单页仅 ~2–5 ms，且 `api.entryFiles(id, seqs)` 已支持批量，后续按需 10 行可改）。
- **证据**：按提交逐文件审查全量 diff；定向跑 `packages/sessions`（2 文件）、`packages/coordinator`（4 文件，93 pass）、`apps/server`（6 文件，101 pass），全部通过，边界测试与 Issue 文件旧测试无一修改或弱化。
- **未验证**：未跑全量测试、未跑 `test:hosted`（托管代码未动）、未跑真实 claude 走查（待 Web 合入后由 `rl-att-ship` 做）。
- **交给协调者**：无阻断项，可继续推进 Web 并行任务与后续合入；`S1`–`S3` 建议在第 5 期冻结 `packages/sessions` 前顺手收掉（尤其是 `S2` 涉及第 5 期复用的 `files.ts`）。

---

## 一、按 8 项重点逐条核查

### 1. 附件三步发送（重启、超时、重试、end/reopen 交错）

核查文件：`apps/server/src/domain/coordinators.ts`（`say`）、`coordinator-files.ts`（`takeAttachments`）、`packages/coordinator/src/commands.ts`、`control/attachments.ts`、`control/thread.ts`、`control/kick.ts`、`index.ts`、`packages/sessions/src/files.ts`。

- **三步原子性与重启续传**：第一步 `takeAttachments` + `coordinators.say(..., { tx })` 在同一个 SQLite 事务内完成（`say` 内部走嵌套 `SAVEPOINT`），Coordinator 已结束或校验失败时整事务回滚、`attachment_uploads` 完好保留；提交后经微任务 `scheduleDeliveries` 触发第二步。重启后 `recover()` 调 `scheduleDeliveries(ctx)`，读取所有 `open` Coordinator 下 `held = 'attachments'` 的 entry 接着送，不会丢话。
- **保序与不卡后续**：`pendingForRouter` 先找最早的 `held = 'attachments'` 作 `blockedBy`，只取 `seq < blockedBy` 的前缀；`pendingPredicate` 排除 `held = 'dropped'`。因此带附件的话送达前挡住后续话，送达后按 `seq` 顺序一起进 batch；明确失败记 `dropped` 并 `appendEntry(system.event)`（触发 `ctx.kick`），立即放行后面的话。
- **超时与重试**：`tick()` 不再限 `routerState === 'idle'`，对所有 `open` Coordinator 调 `deliverHeld(ctx, { due: true })`，按 `attachmentRetryMs`（10s）退避重试。`failed()` 对 `previous.kind === 'retrying' && previous.code === 'command_timeout'` 做了第一次明确失败再试一次的例外，连着两次明确失败才判 `dropped`，与 spec 一致。
- **end / reopen 交错**：`end()` 调 `forgetDeliveries(ctx, id)` 清掉内存代次，`reopen()` 调 `scheduleDeliveries(ctx, id)`；在途旧交付返回时代次不匹配直接丢弃，且写库事务内再次校验 `coordinatorRow.status === 'open' && entry.held === 'attachments'`，确保恰好放行一次。
- **发现 `S1`（建议）**：`packages/coordinator/src/control/attachments.ts` L66-92 的 `deliverOne` 在设置 `ctx.pending.deliveries.set(k, generation)` 后未用 `try/finally` 清理。虽然正常情况下 `ctx.files.deliverFiles` 内部捕获了异常不抛出，但若同步查库（`coordinatorRow`/`attachmentRows`）或未来/假实现里的 `deliverFiles` 抛错，`k` 会永久留在 `deliveries` 里（外层 `.catch` 仅打日志），该消息和其后所有消息将卡死直到 `end()` 或重启。建议改为 `try { ... } finally { if (ctx.pending.deliveries.get(k) === generation) ctx.pending.deliveries.delete(k); }`（与 `reply-files.ts` L205 一致）。

### 2. `submit_artifact`（幂等、回合归属、打断后迟到提交、拒绝路径、大小限制）

核查文件：`packages/coordinator/src/tools/table.ts`、`mcp.ts`、`artifact-tool.ts`、`work-tools.ts`、`workers/events.ts`、`store.ts`、`files/paths.ts`。

- **工具可见性与权限解耦（B2）**：`ToolDef.taskWrite` 仅标在 `create_task`、`drop_task`；`submit_artifact` 只注册在 `ctx.workerTools`（advisor 继承），不进 Router 的 `ctx.tools`；所有 Worker 无论 `canWriteTasks` 均可用且不附带 `taskTurnInstruction`。
- **两段检查与 K25**：`callToolAsync` 先校验 `open`、身份、工具、参数，不通过直接回落同步 `runCall`（身份/状态错不记 entry，无工具/参数错记被拒 `worker.call`）；`prepare` 结束后查 `ctx.closed`，再在事务内重查 `open` 与当前活跃会话（归档/换会话/已结束均不写 entry、不写字节、不建 Artifact）；`prepare` 失败记被拒 `worker.call`；`handler` 在 savepoint 内写 `host.files.put` + `crd_artifacts`，失败整体回滚。
- **回合归属与打断后迟到提交**：`turn` 在 `prepare` 之前经 `callerTurn` 取得（`sessions.currentTurn` 恒为正整数 `turnCount + 1`），打断后迟到的提交仍归属发起调用的回合；`board.ts` 的 `read A<n>` 与 `reads.ts` 的 `readArtifacts` 均按 `(sessionId, turn)` 对上原回合的 `worker.turn_end`。
- **幂等**：`sameArtifact` 按 `(coordinatorId, sessionId, turn, path, sha256, title)` 去重，命中时返回原 `A<n>`、仅记 `worker.call`、不重复落字节与建行。
- **路径与大小限制**：`~/` 在无 `deviceHome` 时拒并提示改绝对路径；`/` 或规范化为空时拒 `not_a_file`；`readFile` 先发无 hash 的 `fs.stat` 检查 `size <= 16 MiB` 再分块读，超限直接 `too_large` 不发 `fs.readBytes`、不触发设备端大文件哈希；拒绝文案已按 `rl-att-mcp` 改为「最多再试一次、不要排定时任务」。
- **发现 `S4`（建议）**：`artifact-tool.ts` L323-333 的 `deadlineMs` 在进入 `inTurn` 队列回调后才开始计算，若发生同会话并发调用（如子 agent 并行），第二个的等待上限会叠加至 60s 贴近 claude 默认超时；建议按 `rl-att-mcp` 结论 5 在调用到达时即记下绝对 `deadline`。另如实现者自述，`artifacts.test.ts` L201-222 的 JSON-RPC batch 串行用例因受 `inTurn` 保护，无法独立守住 `mcp()` 自身的 `for...of` 串行（可用自定义带异步 `prepare` 的测试工具或在 `mcp` 测试里用两条不同工具验证）。

### 3. 文件读取路由安全（鉴权、路径穿越/符号链接、托管隧道与沙箱、`Content-Type`）

核查文件：`apps/server/src/http/app.ts`、`file-headers.ts`、`cli-access.ts`、`device-entry.ts`、`relay/ingress.ts`、`domain/file-serving.ts`、`domain/coordinator-files.ts`、`domain/coordinators.ts`。

- **鉴权与隔离**：三条新路由（`/api/coordinators/:id/files/:fileId`、`/reply-files/:n`、`/reply-files/:n/state`）均在 `/api/*` 中间件后，且不在 `isSessionRoute`、`cliRoutePermission`、`ANONYMOUS_PATHS`、`DEVICE_ROUTES` 内，**仅认登录 Cookie**（本机密码登录 / 隧道通行密钥登录），CLI Bearer / 会话凭据 / 子设备入口一律拒绝。跨 Coordinator 的 `fileId` 或 `n` 均校验归属 `coordinatorId`，越权一律 404；`:n` 经 `coordinatorOrdinalParam` 校验正整数。
- **未登记路径、路径穿越与符号链接**：`reply-files/:n` 只接受数据库自增编号 `:n`，绝对路径不进 URL，彻底规避路径参数穿越与 `ingress.ts` L179 规范 URL 校验拒收；服务端只按 `crd_reply_files` 已登记的规范化绝对路径读文件。符号链接与 Issue 文件及 `submit_artifact` 一致（由 Dispatcher `statSync` 跟随），符合单用户主账号权限模型。
- **托管隧道与 `Content-Type` 防同源脚本执行**：
  - 路由路径为纯 ASCII 规范路径，完全兼容 `ingress.ts` 的 `validateTunnelPath` 与严格等值校验。
  - 两条读文件路由全部复用 `FileServer.serveFile` → `fileHeaders()`：
    - `text/html` 与 `image/svg+xml` 强制 `Content-Security-Policy: sandbox allow-scripts; frame-ancestors 'self'`、`X-Frame-Options: SAMEORIGIN`、`X-Content-Type-Options: nosniff`。
    - 其余所有类型（含新增 `text/x-diff`、`.ts`/`.js`/`.css`/`.xml` 映射的 `text/plain`、`application/octet-stream`）强制 `Content-Security-Policy: sandbox` 与 `nosniff`；未知类型附 `Content-Disposition: attachment`。
    - 假 `.png`（内容实为 HTML）经 `attachmentMime` 魔数检查降级为 `application/octet-stream`，绝不会同源执行脚本。
  - `/reply-files/:n` 响应不带 `X-File-Changed`（`file.sha256 === null`）；`/reply-files/:n/state` 调 `deviceState` 发 `fs.stat({ hash: false })`，不触发大文件算哈希。
- **发现 `S3`（建议）**：`apps/server/src/domain/coordinator-files.ts` L159 的 `takeAttachments` 直接复制 `upload.mime`（由 `stageUpload` 调 `attachmentMime` 产生，仅查 `FILE_TYPES`）。用户上传 `.diff`、`.patch`、`.ts`、`.py`、`.yaml` 等作为 Coordinator 附件时，其 `mime` 会落成 `application/octet-stream`（查看器打不开、只能下载），而 Artifact 和 reply-file 的同类后缀却是 `text/x-diff` / `text/plain`。建议在 `takeAttachments` 搬入 `coordinator_files` 时改用 `coordinatorMime(upload.name, upload.bytes)`。

### 4. 迁移和回滚

核查文件：`apps/server/drizzle/20261207170732_coordinator_files/migration.sql`、`apps/server/src/db/schema.ts`、`apps/server/src/db/client.ts`、`apps/server/test/migration.test.ts`、`sessions-schema.test.ts`。

- **升级**：纯增量 DDL（4 张新表均无外键、`crd_entries` 加 3 个可空列、3 个索引）+ 一条 `UPDATE crd_entries SET files_checked_at = at WHERE kind = 'worker.turn_end'`（不删行、有 `--> statement-breakpoint`），满足 `migrateSafely` 的 `VACUUM INTO` 备份、外键检查与行数只增不减守卫。`sessions-schema.test.ts` 验证 Drizzle schema 与迁移建表完全一致，`migration.test.ts` 覆盖旧库回填。
- **回滚**：标准安装版回滚带升级前库快照，可无损回退。即使上一版 Server 直接打开升级后的库，新增表不被引用、新增可空列被忽略且插入时默认 `NULL`、`__drizzle_migrations` 时间戳单调递增不报错，可正常启动与读写（仅未回退库时旧版不识 `held` 列，按 `deployment.md` 升级回滚本就连同备份库恢复，且当前 live `crd_coordinators` 为 0 行）。

### 5. Issue 现有文件读取与附件行为

核查文件：`apps/server/src/domain/files.ts`、`attachments.ts`、`file-serving.ts`。

- `FILE_TYPES` 与 `attachments.ts` 一字未改，Issue 的上传、绑定、`report-form` 允许类型完全不变。
- `FileServer.serve` 改为委托 `serveFile(requireFile(...), options)`；对 Issue 的 `StoredFile`，`file.sha256` 恒非空，响应头、ETag、Range、304/206/416、`X-File-Changed`、`view=page|embed`、流式分块读行为与改前逐行等价。
- 定向运行 `attachments.test.ts`、`file-page-view.test.ts`、`report-file-types.test.ts` 全部通过。

### 6. 第 5 期复用约束（`deliverFiles`、`statFile`、`readFile`）

核查文件：`packages/sessions/src/files.ts`、`runner.ts`、`index.ts`、`apps/server/src/domain/agent-sessions.ts`。

- **不碰库**：`files.ts` 只接收 `FilesEnv = { runner: DeviceFileRunner; isClosed(): boolean; now(): Date }`，无 `db` 或 `as_*` 表依赖，已从 `@vibench/sessions` 顶层导出，第 5 期代理可直接复用。
- **参数是 `scope`、到 `issueId` 的映射只一处**：`git grep -n "issueId" packages/sessions/src/ packages/coordinator/src/ apps/server/src/domain/agent-sessions.ts` 确认仅 `apps/server/src/domain/agent-sessions.ts` L217、L223（`runnerOf` 的 `statAttachment`/`writeAttachment`）两处做映射，两个包源码里零业务名泄漏；两包 `boundaries.test.ts` 均未改且全绿。
- **发现 `S2`（建议）**：`packages/sessions/src/files.ts` 中 `statFile`（L262-272）和 `readFile`（L287-350）完全没有检查 `env.isClosed()`，与 `artifacts.md` L224（「`close()` 之后在路上的结果丢掉」）和实施步骤 L328 不符；若读大文件分 4 块中途调 `close()`，仍会继续发后续 `fs.readBytes` 与 `fs.stat({ hash: true })` 并返回 `{ ok: true }`；`packages/sessions/test/files.test.ts` 也漏测了这两个函数的 `close()`。另 `deliverShared`（L160-190）的 `running` Map 仅按 `env.runner` 索引，若同一 `runner` 在 `close()` 后被新实例复用（测试 `restart()` 场景）且旧交付仍在途，新实例会复用旧 Promise 收到 `closed`。当前 Coordinator 层在回来后均检查了 `ctx.closed`，不会污染库，但建议在第 5 期冻结 `packages/sessions` 前把 `statFile`/`readFile` 的 `isClosed()` 守卫、单测及 `deliverShared` 清理补齐。

### 7. 测试是否被悄悄弱化

逐一核对了 `3afe39ac` 修改的全部既有测试文件（`agent-sessions.test.ts`、`coordinator-api.test.ts`、`migration.test.ts`、`sessions-schema.test.ts`、`coordinator-thread.test.ts`、`work-mcp.test.ts`）和 12 个逐字快照文件：

- **无任何测试被弱化**：`boundaries.test.ts` 未触碰；旧测试仅补充了新增必填字段（`materials: []`、`evidence`、3 张新表名、`submit_artifact` 工具名）及 `mcp()` 改异步的 `await`；所有逐字快照变动与 prompts 改动一一对应。
- **发现 `S5`（建议）**：`apps/server/test/coordinator-files.test.ts` 可补 3 条小用例（过期上传 409、`ended` Coordinator 带附件消息回滚且暂存保留、CLI Bearer / session token 调新文件路由 403）。

### 8. Thread 一页每条 entry 各查一次 `entryFiles` 是否需要现在改

核查文件：`apps/server/src/domain/coordinators.ts` L296-309、`coordinator-views.ts` L259-297、`packages/coordinator/src/reads.ts` L85-98。

- **判断：现在不需要改。**
- 原因：
  1. `entryFiles()` 在 L288-289 已先过滤，仅 `worker.turn_end` 和带附件的 `user.message` 触发查询；
  2. SQLite 同进程本地走主键/唯一索引点查，一页最多 200 条里通常命中 10–60 条，总开销约 2–5 ms；同函数 L261 原本就已经逐条查 `ownerOfSession`；
  3. `api.entryFiles(id, seqs)` 已经设计好批量接口，后续需要优化时只需在 `CoordinatorService.thread()` 预先查一次传给 `entryPreview`（约 10 行改动），不涉及契约或结构变动。

---

## 二、验证记录

按审阅要求仅跑定向单测文件（不跑全量，未碰工作区他人正在改的 `apps/web`）：

- `pnpm --dir packages/sessions test test/files.test.ts test/boundaries.test.ts` → 全部通过
- `pnpm --dir packages/coordinator test test/boundaries.test.ts test/artifacts.test.ts test/attachments.test.ts test/mentions.property.test.ts` → 93 pass, 0 fail（921 expects）
- `pnpm --dir apps/server test test/coordinator-files.test.ts test/attachments.test.ts test/file-page-view.test.ts test/report-file-types.test.ts test/migration.test.ts test/sessions-schema.test.ts` → 101 pass, 0 fail（723 expects）
