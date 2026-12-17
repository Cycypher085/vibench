---
created: 2026-12-08
tags:
  - review
  - runtime-layering
  - sessions
  - protocol
  - dispatcher
---

# 第 5 期 spec 独立审阅（`sessions-on-device.md`）

审阅对象：提交 `2ed83f6b` 中的 `kb/plans/2026-12-07-runtime-layering/sessions-on-device.md`（辅以作者总结 `私有归档·2026-12-08-rl-p5-spec.md`、`tmp/2026-12-07-runtime-layering/rl-p5-spec/q11/report.md` 及 `cf2db9e3` 修订后的附件/Artifact spec）。现状代码全部对照 `git show 2ed83f6b:...` 核验。

## 协调者摘要（rl-p5-spec-rev）

- **结论**：**不通过**（7 项阻断 B1–B7，7 项建议 I1–I7）。整体方向（D1–D9、D10–D17、D20–D24）扎实、不堵第 6 期和 Q7，Claude 代理规则未被绕过；但门控放置、Claude API 凭据保护链路、回滚同步、`sessions.stop` 幂等与队列交互、验收走查前置条件、以及协议与步骤拆分存在明确阻断项，须先修订 spec 再开工。
- `B1` | 阻断 | `sessions-on-device.md` 问题 6（L257、L261）、逻辑变动（L469）— `held()` 塞进 `reachable()` 会卡死运行中会话的全部命令并让 API Key 滞留内存
- `B2` | 阻断 | D19（L157）、问题 6（L257）、协议（L450）、逻辑变动（L495、L503）— Claude API 凭据三处安全缺口：`onInvalid` 遮盖失效、`claudeAuthReapFailed` 被绕过、启动顺序与 `gateway` 发送防线缺失
- `B3` | 阻断 | 握手（L454–L455）、问题 2/3（L189–L202）、升级回滚（L542–L549）— 回滚后 `hello.sync` 漏报已确认会话致孤儿 Agent 自动复活；`welcome.sync.eventId` 未设计消费致 Coordinator 卡死；丢确认时 `as_reports` 重复上报
- `B4` | 阻断 | 问题 1（L169–L180）、问题 10（L294）、协议（L436）、代理规则（L480–L481）— `sessions.stop` 缺少幂等键 `commandId`，离线 `stop` 放行旧 `send`，`legacy` 会话 `stop` 误触发 `device_store_lost`
- `B5` | 阻断 | 验收标准 2–5（L60–L63）、测试与验证 C2–C5（L638–L641）— C2/C3 违背 Router `autoInput: null` 现状，C4/C5 依赖尚未实现的直通与打断 Worker 入口，照做走不通
- `B6` | 阻断 | 问题 1 表（L177）、代理规则（L479、L481）— 设备重连时若 Claude 暂停，代理提前发 `resumed(device_offline)`，破坏现有等待交接行为（`waits.test.ts`）
- `B7` | 阻断 | 协议（L444–L446）、逻辑变动（L467）、实施步骤（L589–L629）— `sessions.replica` 缺 zod 线上传输契约、D10 漏 `turn.ts`/`end.ts` 等 3 处必改点、步骤 4/6 依赖矛盾、步骤 7 过载且违反 `packages/http` 单独提交约束
- `I1` | 建议 | D23（L161）、协议（L448）、同步规则（L483、L488）— 0 条脏会话时必须发 `sessions.synced`（防 MCP 卡 10 秒），且 `as_commands` 发送应等 `sessions.synced` 避免与离线事件乱序
- `I2` | 建议 | D22（L160、L275–L276、L496）、第 4 期经验（L671）— 缺少设备库运行期写失败隔离；损坏挪开时对坏库切 `journal_mode` 会抛错且通配符 `sessions.sqlite*` 会误挪备份
- `I3` | 建议 | 问题 3 表（L212、L215）、代理规则（L479）— `as_commands` 有待送 `send` 时 `proxy.get()`/`interrupt()` 读不到未同步的忙碌与输入状态
- `I4` | 建议 | 问题 3（L204）— 单行超 8 MiB 仅替换 `detail` 未覆盖超大 `data.text` 且需对齐 `ItemDetail` 类型与 Web 渲染
- `I5` | 建议 | D17（L155）、问题 6（L258–L259）、数据变动（L342、L344）— `as_reports` 触发器自相矛盾且多余；Server 侧 `markBalanceLow`/`clearBalanceLow` 会在事务提交前推送；`recordQuota` 签名需收窄
- `I6` | 建议 | 问题 4（L241）— `session:inspect`/`coordinator:inspect` 仅读设备库会导致 `legacy` 历史和子设备会话查不到摘要与时间线
- `I7` | 建议 | 逻辑变动（L495、L502）、测试与验证（L637、L642）— `as_runs` 补 `ended` 必须带 `seq = lastSeq + 1` 且排在 `recoverAfterRestart` 前；`onInvalidEvent` 需覆盖旧 `as_`；C1 应比对设备库而非 `bench export`；C6 的 stack `HOME` 已隔离可直接测

---

## 八大重点核查总览

| # | 审阅重点 | 结论 | 对应发现 |
|---|---|---|---|
| 1 | 丢数据、丢事件、重复送输入、卡死（断网、重启、丢确认、乱序、掉电） | **有阻断** | B1、B3、B4、I1、I2、I4、I7 |
| 2 | 升级与回滚（混跑、子设备落后、回滚后两边库状态） | **有阻断** | B3、B4、B7、I6 |
| 3 | 「必须保持不变的行为」逐条核对 | **有阻断** | B1、B4、B6、I3、I7 |
| 4 | Claude 代理是否被绕过、凭据是否外发 | **代理安全；凭据链路有阻断** | B1、B2（经核验 `LocalRunner` 复用同一个 `DriverRegistry` 与 `SessionPlace`，`claudeEnvironment` 代理设置与 `assertMcpServers` 的 `allowedMcpHost` 检查均保留，未被绕过） |
| 5 | 验收标准 1–8 的测试与走查能否真正证明 | **有阻断** | B5、I7 |
| 6 | 实施步骤：每步可发布性、依赖并行、单会话粒度 | **有阻断** | B7 |
| 7 | 与 `2ed83f6b` 现状代码不符、需实现者补设计处 | **有阻断** | B1、B2、B3、B4、B5、B7、I1、I2、I5、I7 |
| 8 | 是否堵死第 6 期或第 3 期 Q7；有无过度设计 | **整体不堵，有 1 处隐患和 1 处小冗余** | B1（`claimInProgress` 挡第 6 期订阅会话恢复）、I5（`as_reports` 多余触发器）；Q7 的 13 项与第 6 期扩展点（`as_replica_items` 复合主键、`sqlite_sequence`、按需下发）均已留口 |

---

## 阻断项详情

### B1 — `held(ctx, row)` 放进 `reachable()` 会卡死运行中会话的全部命令，并使 Claude API Key 滞留内存

- **出处**：`sessions-on-device.md` 问题 6（L257、L261）、逻辑变动 `packages/sessions`（L469）；对照代码 `packages/sessions/src/lane.ts:27-57`、`gates.ts:17-27`、`recovery.ts:27-108`、`idle.ts:34`。
- **为什么**：
  1. 现有 `lane.ts:34` 在处理任何命令（`stop`、空闲释放 `release`、`start`、`sendInputs`、`interrupt`、`decline`）之前都会执行 `if (!reachable(ctx, row)) return;`。L469 规定在 `reachable()` 里增加 `held(ctx, row)`（检查 `serverReachable` 和 `claudeApiReady`）。这会导致两个致命后果：
     - **Claude API 会话启动后彻底卡死 + Key 滞留内存**：`start()` 已经取走并删掉了内存表里的 Key（L257）。随后这条运行中的会话一旦收到任何 `send`、`interrupt`、`stop`、`decline` 或触发空闲释放，`pump()` 调 `reachable()` → `held()` → 查 `claudeApiReady()` 为假 → **拦截所有命令**，同时再次发出 `sessions.claude_api.request` 把明文 API Key 要回设备内存；而只有 `start()` 会调用 `resolveClaudeApi()` 取走并删除它，所以 Key 永远滞留在内存，且会话再也发不出输入、停不掉。
     - **带 MCP 的订阅会话在 Server 短暂离线时行为退化**：`serverReachable()` 为假导致 `reachable()` 返回假，进而让 `idle.ts:34`（`gate(ctx, row) !== null`）跳过空闲释放（直接违背 L272「设备上的会话包自己到点释放，Server 不在也照做」），同时挡住 `decline`（Agent 发出不支持的请求时无人拒绝会卡死）和 `stop`（例如需要结束会话时）。
  2. L469 还规定 `recovery.ts:consider()` 在 `notReady` 处（排在 `auto_resume_off`、`resumed_recently`、`usage.waiting` 判定之前）查 `held()`。对 Claude API 会话，这会在**尚未确定要启动**之前就向 Server 拉取明文 API Key 放进按 `userId` 索引的内存表；若随后的判定返回 `dropped`（如 `auto_resume_off` 或 `resumed_recently`），该 Key 既不会被消费、又长期留在内存里，用户更换/删除 Key 后同用户的其他会话甚至可能拿到过期的 Key。
  3. `recovery.ts:27-33` 的 `claimInProgress()` 目前只排除 `blockedOf !== null`、没排除 `held`。到第 6 期，一条已 claim 但被 `held` 挡住的 API 会话会锁死整台设备的恢复队列，挡住同设备上不需要 Server 的订阅 Issue 会话恢复。
- **建议怎么改**：
  - **`reachable()` 不查 `held`**。`held` 拆成两个职责单一的检查：
    1. `serverHeld(ctx, row)`（仅判「离不开 Server 且 `!serverReachable()`」）：用在 `recovery.ts:consider()`（排在 `auto_resume_off` 之前）、`claimInProgress()`、以及 `lane.ts:start()`；
    2. `claudeApiReady(sessionId, userId)`：**只在 `lane.ts:start()`（`row.status === 'starting' && row.startSentAt === null`）内触发和检查**，绝不在 `reachable()` 或 `consider()` 里调。
  - 设备侧 Claude API 凭证内存表按 **`sessionId`** 索引（而非 `userId`），加短 TTL（如 30 秒），并在取走、会话离开 `starting`、或断线时立即清除。

### B2 — Claude API 凭据保护链路存在三处安全缺口：`onInvalid` 遮盖失效、`claudeAuthReapFailed` 门禁被绕过、启动回收顺序与 `gateway` 出口防线缺失

- **出处**：`sessions-on-device.md` D19（L157）、问题 6（L257）、协议（L450）、逻辑变动 `apps/dispatcher`（L495）和 `apps/server`（L503）；对照代码 `apps/dispatcher/src/dispatcher.ts:190-197, 377-378, 448-450`、`apps/dispatcher/src/agents/claude/sdk-driver.ts:240-260`、`apps/server/src/gateway/gateway.ts:199-208`、`kb/docs/claude-safety.md` L44。
- **为什么**：
  1. **`onInvalid` 遮盖实际失效**：L257 断言「帧里的 Key 用 `claudeAuth.apiKey` 这个字段名，两边现有的遮盖（`claudeKeyRedactor`、`onInvalid`）照样认得」。核对 `dispatcher.ts:448-449`：
     ```ts
     const { kind, id, name, payload } = (frame ?? {}) as Record<string, unknown>;
     const apiKey = (payload as { claudeAuth?: { apiKey?: unknown } } | undefined)?.claudeAuth?.apiKey;
     ```
     现有代码只读 `frame.payload.claudeAuth.apiKey`。但 L450 定义的 `sessions.claude_api` 消息没有 `payload` 包装，`claudeAuth` 在帧顶层（`frame.claudeAuth.apiKey`）。一旦该帧触发 zod 校验失败，`onInvalid` 取不到 `apiKey`，会绕过脱敏分支直接记普通警告日志。
  2. **`claudeAuthReapFailed` 门禁被绕过**：`kb/docs/claude-safety.md` L44 规定启动时回收 `<state_dir>/claude-auth/launch-*` 失败后，API 模式启动必须返回 `capability_unavailable`。现有检查只在 `dispatcher.ts:377` 的 `execute('session.start')` 中，`SdkDriver.open()` 和 `prepareAuth()` 并不检查 `claudeAuthReapFailed`。第 5 期 `as_` 会话改经 `LocalRunner.start()` → `SessionManager.start()` → `SdkDriver.open()`，直接绕过了该门禁。
  3. **启动顺序风险**：L495 只写 `openDeviceStore`、`recoverAfterRestart`、`attachLocal`、`tick`「都在连接之前」，未约束它们必须排在 `dispatcher.ts:190-196` 的 `reapOrphans` 和 `reapClaudeAuthFiles` **之后**。若放在 `constructor` 或回收之前，第 6 期不等 Server 的会话会在回收前拉起新进程，其刚写入的 `launch-XXXXXX/key` 会被随后的 `reapClaudeAuthFiles` 删掉，且新旧 Agent 进程会在同一工作目录并存。
  4. **Server 出口防线不足**：`gateway.ts:199-208` 在真正写入 WS 前对 `session.start`/`agent.inspect` 强制校验 `connection.protectedClaudeApi`。新增的 `sessions.claude_api` 走普通帧发送而非 `sendCommand`，L503 只写了「不进日志」，漏了在 `gateway.send` 出口同样硬校验 `connection.protectedClaudeApi === true`（防止 `resolveClaudeApi` 与发送之间连接切换或误调把 Key 发到未受保护连接）。
- **建议怎么改**：
  - `dispatcher.ts:onInvalid` 同时检查 `frame.payload?.claudeAuth?.apiKey` 与顶层 `frame.claudeAuth?.apiKey`（并对 `kind === 'sessions.claude_api'` 一律只记脱敏元数据）；
  - `LocalRunner.start()` 显式检查 `claudeAuthReapFailed`（为真且 `claudeAuth?.mode === 'api_key'` 时返回 `capability_unavailable`）；
  - 在 L495 写死启动顺序：`reapHerdrOrphans` → `reapOrphans` → `reapClaudeAuthFiles` → `openDeviceStore` → `as_runs` 补 `ended` + `attachLocal` → `recoverAfterRestart` → 启动 `tick` → `connection.run()`；
  - `gateway` 发送 `sessions.claude_api` 帧前强制断言 `connection.protectedClaudeApi === true`，否则拒绝发送并打安全警告。

### B3 — 回滚与确认丢失下存在三条同步漏洞：孤儿会话自动复活、`welcome.sync.eventId` 缺失消费致 Coordinator 永久卡死、`as_reports` 重复上报

- **出处**：`sessions-on-device.md` 问题 2（L189–L191）、问题 3（L202）、握手（L454–L455）、升级和回滚（L542–L549）。
- **为什么**：
  1. **回滚后再升级时孤儿会话复活**：`vibench rollback` 先优雅停 Dispatcher（等待 `shutdownAckMs` 确认完所有事件），再把 Server 库退回快照。快照之后新建的、停止时正在工作的 Worker 会话在设备库里已是 `ended` 且 `recovering != null`（或 `usage.phase = 'waiting'`），且其 `as_changes` 和 `as_outbox` **全部已确认**。按 L454（`hello.sync` 只列「有没确认的改动或没确认的事件的会话」），再升级连上时设备**不会**在 `hello.sync` 里报这条会话；Server 不认识它，也不会在 `welcome.sync` 里回 `known: false`。`welcome` 一到，`serverReachable` 变真，设备自动拉起这条 Server 毫不知情的孤儿 Claude 进程——更糟的是，L455 规定 Server 收到不认识会话的 `sessions.replica`/`sessions.event`「一律确认、不处理」，设备永远得不到「停止并 `detached`」的信号，孤儿进程会一直运行下去。
  2. **版本间回滚后 Coordinator 永久卡死（`welcome.sync.eventId` 无处理规则）**：假设第 5 期之后的两个版本间发生回滚，Server 库回到某条已有会话 `replicaSeq = 10, eventId = 3` 的快照，而设备库已推进到 `change_seq = 50, acked_seq = 50` 且 outbox `id = 4..15` 都已按 L189 在设备上标成 `consumed`。重连后 `welcome.sync` 虽带有 `eventId: 3`，但 spec 只定义了用 `replicaSeq` 触发 `full: true` 重推副本，**完全没写设备拿到 `eventId` 后怎么处理**。结果副本直接跳到 `seq = 50`，而 `4..15` 的 `turn_ended` 等事件因已是 `consumed` 永不再推，Server 上的 Coordinator batch 永久卡死在 `processing`。
  3. **确认丢在路上时无谓全量重推且绕过 D17 观测去重**：L202 规定 `welcome.replicaSeq !== device.acked_seq` 就触发 `full: true`。在常见场景下，Server 已落 `replicaSeq = 10` 并回 `ack(10)`，断线前设备没收到 `ack(10)`（`acked_seq = 5`），断线期间设备又产生了改动到 `change_seq = 12`。重连时设备若按 L202 直接从 `acked_seq = 5` 做 `full: true` 推送（带 `seq = 12`），不仅多传整条会话的全部历史 item，还会把 `rev = 6..10` 未删的 `as_reports` 随 `seq = 12` 再报一次；Server 看到 `12 > 10` 会再次执行 `recordQuota`/`credentialBalance`，绕过了 D17 的游标去重。
- **建议怎么改**：
  - 扩大 `hello.sync` 范围：列入所有 `detached = 0` 且满足「有未确认改动、或有未确认事件、或 `status != 'ended'`、或 `recovering IS NOT NULL`、或 `usage.phase = 'waiting'`」的会话；同时当 Server 收到未知会话的 `sessions.replica` 或 `sessions.event` 时，在 ack 里附带 `unknown: true`（或独立帧），设备收到后立即 `stop` 并置 `detached = 1`。
  - 明确 `welcome.sync` 的三分支处理：
    - `known === false`：`stop` + `detached = 1`；
    - `acked_seq <= welcome.replicaSeq <= change_seq`（仅确认丢失）：推进 `acked_seq = welcome.replicaSeq`，删掉 `rev <= welcome.replicaSeq` 的 `as_changes` 和 `as_reports`，只增量推 `(welcome.replicaSeq, change_seq]`；
    - `welcome.replicaSeq < acked_seq`（Server 回滚到过去）：执行 `full: true` 重推（跳过已删的旧观测），**并且**对设备 `as_outbox` 里 `id > welcome.eventId` 且 `state = 'consumed'` 的行改回 `ready` 重新投递（或在 spec 里明确版本间回滚对跨快照会话的处置策略，不允许副本前跳而事件缺失）。

### B4 — `sessions.stop` 缺少幂等键 `commandId`，且 `proxy.stop()` 与离线排队命令、`legacy` 会话的交互未定

- **出处**：`sessions-on-device.md` 问题 1（L169–L180）、问题 10（L292–L295）、数据变动 `as_commands`（L354）、接口变动协议表（L436）、代理规则（L480–L481）；对照代码 `packages/sessions/src/control.ts:104-137`、`lane.ts:35`、`packages/coordinator/src/commands.ts:116-136`、`control/router-harness.ts:219`。
- **为什么**：
  1. **`sessions.stop` 协议缺少 `commandId`**：`as_commands` 有 `UNIQUE(session_id, key)`，设备 `as_applied` 有 `PRIMARY KEY (session_id, key)`（结束 30 天后才清）。L435 为 `sessions.interrupt` 定义了 `commandId`，但 L436 的 `sessions.stop` 载荷只有 `{ sessionId }`。同一条会话在生命周期内会被多次 `stop`（例如 Coordinator `end` → `reopen` → 再发话恢复 → 再 `end`，或多次 `pnpm session:stop`）。用固定键（如 `'stop'`）会让第二次 `stop` 撞唯一索引或在设备命中旧 `as_applied` 空返 `{}`、**进程根本停不掉**；不进 `as_applied` 则在答复丢失重送时会误杀之后重新拉起的运行。
  2. **离线 `stop` 放行排在它前面的 `send`**：设备离线时，若 `as_commands` 对某会话排着 `[#1: send("batch 1"), #2: stop]`（Coordinator 在离线期间被 `end`），按现有「FIFO 一次一条」规则，设备重连后会先送出 `#1: send("batch 1")` 给正在跑的 Agent，再送 `#2: stop`——直接违背现有 `control.ts:stop` + `lane.ts:35`（「已请求停止就不再发送之前排队的输入」），而且 `end` → `reopen` 后会把已作废的旧 batch 送到 Agent。此外，离线期间 `proxy.tick()` 只检查「有排着命令的会话」（L481）而未排除 `stop`/`interrupt`，也未说明 `stop` 时清除 `as_replica_sync.offline`，会导致已停止的会话继续发出 `waiting(device_offline)`。
  3. **对 `legacy` 会话调 `proxy.stop()` 误触发 `device_store_lost`**：问题 10 的启动自动 `end`（`commands.ts:127-128`）和 `reopen` 换 Router 会话（`router-harness.ts:219`）都会对 `origin = 'legacy'` 的旧会话调 `sessions.stop()`。旧会话不在任何设备库里，若 `proxy.stop()` 照常写 `sessions.stop` 到 `as_commands`，设备会回 `session_not_found`，代理按 L180/L277 误判为「设备记录丢了」写多余事件。
  4. **`proxy.input()` 在命令答复与副本到达之间存在空窗**：`sessions.send` 收到 `{}` 后 `as_commands` 标成 `done`，但 `sessions.replica` 可能晚几毫秒到达。若 `proxy.input()` 只查 `as_replica_items` 和 `pending`/`sent` 的 `as_commands`，在这几毫秒内会返回 `undefined`；命令标 `failed` 时应返回什么也未定义。
- **建议怎么改**：
  - `sessions.stop` 载荷增加 `commandId: string`（作为 `as_commands.key` 和 `as_applied.key`）。
  - 明确 `proxy.stop(tx, sessionId)` 规则：
    - 若 `origin === 'legacy'`：直接无操作返回，不写 `as_commands`；
    - 若 `origin === 'pending'` 且 `open` 命令尚未发出（仍为 `pending`）：直接在本地把 `open` 和排队 `send` 标成取消/失败、把副本行置 `ended(stopped)`、写 `ended` / `input_failed`，不发命令；
    - 若已有设备正本：清除 `as_replica_sync.offline`（不发 `resumed`），把 `as_commands` 里仍为 `pending` 的 `send`/`interrupt` 标为 `failed` 并写入 `input_failed`，仅保留/入队 `sessions.stop(commandId)`。
  - 明确 `proxy.tick()` 的离线等待只针对 `pending`/`sent` 状态的 `open`、`send` 命令；`proxy.input()` 在副本未出现前按 `as_commands`（`pending`/`sent`/`done` 映射为 `queued`，`failed` 映射为 `failed`）返回。

### B5 — 验收标准 2、3、4、5 及对应走查步骤（C2–C5）与现有代码事实矛盾，按 spec 无法执行

- **出处**：`sessions-on-device.md` 验收标准 2–5（L60–L63）、测试与验证对照表 C2–C5（L638–L641）；对照代码 `packages/coordinator/src/composer/launch.ts:43`、`control/router-harness.ts:165`、`apps/e2e/src/coordinator-bench.ts`、`apps/server/src/http/app.ts:928`、`kb/plans/coordinator/coordinator-interactions.md` L302。
- **为什么**：
  1. **C2、C3 与 Router 实际恢复规则矛盾**：验收 2/3 和 C2/C3 要求「Router 和两个 Worker 正在工作时重启 Dispatcher：三条会话各自恢复并接着做，没有人操作」「查设备库里三条会话在恢复队列」。但 `launch.ts:43` 明确给 Router 设了 `autoInput: null`，`end.ts:72` 仅在 `autoInput !== null` 时自动恢复；`router-harness.ts:165` 在收到 Router 的 `ended(lost, handed)` 后直接把当前 batch 记为 `session_lost`、Router 停在 `stopped` 等人点重试。只有两个 Worker（`first-input.ts:34`）会无人干预自动恢复。若按 C2/C3 在 Router 正忙时重启 Dispatcher，必然出现 Router 停在 `stopped`、永远等不到「三条会话各自恢复并做完」。
  2. **C4 依赖尚未实现的「直接给 Worker 发话」入口**：C4 写「脚本里对 Worker 送一句话后紧跟着 `stack server kill`（间隔 0、50、200 ms）」。但 `2ed83f6b` 中 9a 的 `@名字` 直通尚未实现（`coordinator-interactions.md` L302），Coordinator HTTP API 只有对 Router 的 `POST /api/coordinators/:id/messages`，没有直接给 Worker 发话的接口，脚本无法从外部以毫秒级精度卡在给 Worker 发话的瞬间杀 Server。
  3. **C5 依赖尚未实现的「打断 Worker」入口**：`2ed83f6b` 中既没有 `interrupt_worker` 工具，也没有打断 Coordinator Worker 的 HTTP 接口（`app.ts:928` 的 `/api/sessions/:sessionId/interrupt` 属于 Issue 旧会话模块），C5 在 `pnpm stack` 上没有操作入口可以触发。
- **建议怎么改**：
  - **验收 2、3（C2、C3）**：改为「Router 空闲（等待回复）、两个 Worker 正在工作时重启 Dispatcher（及停 Server 时重启）」——核对两个 Worker 进设备恢复队列并自动做完，回复后唤醒 Router，全过程无用户操作；另可补充一条验证「Router 正在回合中时重启 Dispatcher 照旧停在 `session_lost`（保持改前行为）」。
  - **验收 4（C4）**：改为对空闲的 **Router** 调用 `POST /api/coordinators/:id/messages`（同步写 `as_commands` 触发 `sessions.send`）后立即 `stack server kill`，查 Router 原生记录和设备库里该输入 ID 只有一条 item、Thread 上无重复且 Router 正常回复。
  - **验收 5（C5）**：明确真实走查由 `sessions-real.ts`（经代理对着真实 Claude 调 `sessions.interrupt`，核对 `turn_ended(outcome: 'interrupted')`）加 `packages/coordinator` 的 `worker-events` 集成测试共同证明；不要在 `verification-steps.md` 里写当前产品不存在的操作步骤。

### B6 — 设备重连时若 Claude 处于暂停状态，代理提前发 `resumed(device_offline)` 破坏现有等待交接行为

- **出处**：`sessions-on-device.md` 问题 1 表（L177）、代理规则（L479、L481）；对照代码 `packages/sessions/src/wait.ts:52-72`、`packages/sessions/test/waits.test.ts:66-85`、`packages/coordinator/src/control/delivery.ts:255-268`。
- **为什么**：
  - 现有行为（被 `packages/sessions/test/waits.test.ts:66` 明确测试）：设备离线超 30 秒上报 `waiting(device_offline, since=T0)` 后，若设备回来时 `~/.halt.claude` 正处于暂停状态，会话**不得**发出 `resumed(device_offline)`，而应沿用同一个 `since=T0` 立刻发出 `waiting(claude_halted)`，等暂停真正解除才发一次 `resumed(claude_halted)`。
  - 按现 spec：`sessions.*` 命令不过 `ClaudeGuard`（L495），设备重连后第一条 `sessions.send` 成功写入设备库，代理随即按 L177/L481 发出 `resumed(device_offline)`，把 Coordinator 状态切回 `processing`；同时设备侧才刚开始算新的 30 秒 `offlineGraceMs`，导致接下来 30 秒界面错误显示「处理中」且 Thread 多出一条假的 `resumed`，违反「必须保持不变的行为」。
- **建议怎么改**：
  - 代理在准备发出 `resumed(device_offline)` 前检查目标会话是否为 Claude 且 `claudeBlocked(deviceId)` 为真：若为真，**不发 `resumed`**，直接把代理的 `offline.reported` 切换为 `'claude_halted'`（发一条 `waiting(claude_halted, since=原 since, waitSeq=-2)`，等 `claudeBlocked` 解除且设备确认后才发 `resumed`），或者把代理已上报的 `offline.since` 随协议交给设备侧接力，避免中间出现 30 秒假 `processing` 和多余的 `resumed`。

### B7 — 协议帧 `sessions.replica` 缺少可实现的 zod 契约、D10 漏了三处必改点，且实施步骤存在并行矛盾与步骤 7 严重过载

- **出处**：`sessions-on-device.md` 协议（L444–L446）、逻辑变动（L467）、实施步骤（L589–L629）；对照代码 `packages/protocol/package.json`、`packages/sessions/src/turn.ts:98`、`end.ts:38`、`control.ts:118`、`attribution.ts:82`、`apps/server/test/`（16 个相关测试文件）及根 `AGENTS.md`。
- **为什么**：
  1. **`sessions.replica` / `sessions.event` 缺少可落地的 zod 契约**：`packages/protocol` 只有 `zod` 依赖，不依赖 `packages/sessions` 和 `packages/http`。L444 只写 `items[]`（`as_items` 的整行）、`session`（`as_sessions` 的整行），未规定线上字段用 camelCase（Drizzle 解码对象）还是 snake_case（SQLite 原列），也未规定 `packages/protocol` 是只校验信封 + 宽松 `jsonObjectSchema` 还是重复声明 50+ 列。步骤 3 交给 Sonnet「照 spec 做」，实现者被迫自己定协议线格式。
  2. **D10 在 `packages/sessions` 里的改动点漏了三处关键逻辑**：L467 漏列了：
     - `turn.ts:98`（`releaseWaiting`）：目前拿 `(event.payload as { input: number }).input` 按 `eq(asItems.id, input)` 查表；换成 `inputId` 后不改会永远查不到，把所有 `input_unknown` 错标成 `void`；
     - `end.ts:38`（`endSession`）：`if (!lastEnd.queued.includes(item.id)) setDelivery(tx, item, 'failed', now)`；若 `lastEnd.queued` 换成 `string[]`（`inputUuid`）而此处仍拿 `item.id`（数字）比对，`includes` 恒为 `false`，会导致会话结束时**把本应保留的 queued 输入全部错标成 `failed`**；
     - `control.ts:118`（`stop()` 写 `input_failed`）和 `attribution.ts`（`Attribution` 返回类型与 `attribute()`）；同时需写明 `as_sessions.recover.own` 和 `usage.input` 仍为内部 `item.id`（不进事件），比对 `ownWords()` 时仍用 `item.id`、写事件时才映射为 `item.inputUuid!`。
  3. **步骤 4 与步骤 6 的并行关系自相矛盾**：L595 写步骤 4「和 6 并行」，但步骤 6（L597）自己写明「依赖：4（对照测试要真的设备侧同步）」「能否并行：和 5 并行」，且两步同时修改 `packages/sessions` 的表工厂和入口文件。实际只能串行 4，再并行 5 与 6。
  4. **步骤 3 拆分与步骤 7 过载**：
     - 步骤 3 写「`packages/protocol` 单独提交」同时改名 `issueId → scope`，但单独合入 `protocol` 提交而未合入 Server/Dispatcher 调用方前，`pnpm typecheck` 是红的——需写明这两个提交同批合入、中间不发布。
     - 步骤 7 把 `packages/http`（`API_VERSION` 升级）、`packages/coordinator` 的 `end(cause)`、`apps/web` 的一句、Server 接代理、第二次迁移、16 个 Server 测试文件改写（将假 Dispatcher 换为真实 `device/` 同步）、两个 inspect CLI、`sessions-real.ts`、升级回滚演练、8 条真实 Claude 走查、14 份文档全塞进「一步、一个提交」，既违反根 `AGENTS.md`（`packages/http` 改动单独提交），又远远超出单个 agent 会话的 40% 上下文容量。
- **建议怎么改**：
  - 在「接口变动」明确 `sessions.replica` 线上格式（推荐：直接传 Drizzle 形状的 camelCase 对象，`packages/protocol` 校验外层字段 `sessionId`、`seq`、`full?`、`last`、`items[].id` 及 `reports[].kind`，行内容和 `sessions.event.payload` 在 `protocol` 用 `jsonObjectSchema`，由 `packages/sessions` 的 `remote/`/`device/` 做类型映射与校验，避免在 `protocol` 重复维护 50+ 列）。
  - 在 L467 补齐 `turn.ts`、`end.ts:38`、`control.ts:118`、`attribution.ts` 与 `ownWords` 边界说明。
  - 修正实施步骤表：步骤 4 不与 6 并行，改为 `4 → (5 ∥ 6)`；把步骤 7 拆成三小步：
    - **7a**（照 spec / 独立前置）：`packages/http`（`coordinator_ended.cause`、`API_VERSION` 单独提交）+ `packages/coordinator` `end(cause)` + `apps/web` 显示与测试；
    - **7b**（核心实现，Fable）：Server 接代理、第二次迁移与回填测试、结束旧 Coordinator、D23、16 个 Server 测试切到真实 `device/` 同步；
    - **7c**（照 spec，Sonnet）：`session:inspect` / `coordinator:inspect` / `sessions-real.ts`、升级回滚演练、C1–C8 真实走查、全部文档、`pnpm test:all`。

---

## 建议项详情

### I1 — `sessions.synced` 在 0 条脏会话时必须照发，且 `as_commands` 发送应等 `sessions.synced`

- **出处**：`sessions-on-device.md` D23（L161）、协议（L448）、代理与设备同步（L483、L488）。
- **为什么**：
  1. 设备连上后若没有待补推的会话（0 条脏会话，例如刚启动或全部已确认），L448/L488 未明确规定仍须发 `sessions.synced`。若漏发，之后该设备上每次 MCP 调用都会在 `caughtUp` 白等 10 秒超时。
  2. 设备 `sessionsStore.state === 'unavailable'`（D22）时，代理对这台设备的 `caughtUp` 也应立即返回，不白等 10 秒。
  3. 代理若在 `onReady` 立即泵出 `as_commands` 而不等 `sessions.synced`，可能抢在设备把离线期间的 `start_failed`/`ended`/`turn_ended` 推上来之前就把排着的 `sessions.send`/`sessions.interrupt` 发出去，导致事件乱序（如 `input_failed` 先于 `start_failed`）或误打断新回合。
  4. 另注：Dispatcher 断线重连退避 1/2/4/8/16 秒，若停 Server 超过 15 秒，重连可能落在第 31 秒，10 秒的 `caughtUp` 会超时并叠加到 `submit_artifact` 等待上（开工核对项 5 需重点核算总时长）。
- **建议**：明确规定设备每次收到 `welcome` 并在发完首轮 `sessions.replica` 帧（含 0 帧）后**必须**发 `sessions.synced`；Server 收到 `sessions.synced` 后才启动该设备的 `as_commands` 泵送循环；对 `store_unavailable` 设备 `caughtUp` 立即返回。

### I2 — 设备库运行期写失败未纳入 D22 边界；损坏挪开时的关库与重命名细节有缺陷

- **出处**：`sessions-on-device.md` D22（L160、L275–L276、L496）、第 4 期经验（L671）；对照代码 `apps/dispatcher/src/session-manager.ts:288`、`dispatcher.ts:346`。
- **为什么**：
  1. D22 只覆盖了启动时 `openDeviceStore` 的错误。运行中磁盘满（`SQLITE_FULL`）或坏页导致 `sessions.handleEvent` / `tick` / 命令执行抛异常时，`SessionManager.onDriverEvent` 只捕获 `EventStoreError`，其他异常会直接抛出打崩整个 Dispatcher，把同进程里正常跑着的 Issue 会话一起拖死。
  2. L671 要求「改名挪开之前先关库并切 `journal_mode = DELETE`」，但对已损坏的库（`SQLITE_CORRUPT`/`SQLITE_NOTADB`）执行 `PRAGMA journal_mode = DELETE` 本身就会抛错（且 `bun:sqlite` 并无 `node:sqlite` 的关库泄漏）。
  3. L276 写「把 `sessions.sqlite*` 改名成 `sessions.sqlite.corrupt-<UTC>`」：若用通配符匹配，会把之前的 `.bak-*` 和 `.corrupt-*` 一并挪走。
- **建议**：在 `LocalRunner` / `device/` 顶层捕获设备库运行期 SQLite 异常，仅将设备侧会话包降级为不可用（停 `as_` 会话、后续 `sessions.*` 回 `store_unavailable`、记日志），不拖垮 Issue 会话；损坏挪开时忽略切 `journal_mode` 的错误、安全 `close()` 后**仅**精确重命名 `sessions.sqlite`、`sessions.sqlite-wal`、`sessions.sqlite-shm` 三个文件（避免残留旧 `-wal` 污染新建库）。

### I3 — `as_commands` 有待送 `send` 时，`proxy.get()` 与 `proxy.interrupt()` 读不到未同步的忙碌与输入

- **出处**：`sessions-on-device.md` 问题 3 表（L212、L215）、代理规则（L479）；对照代码 `packages/coordinator/src/workers/sessions.ts:58-61`、`workers/state.ts:54`、`packages/sessions/src/control.ts:47`。
- **为什么**：`proxy.send()` 只写 `as_commands` 不改副本行。在设备离线（宽限期前 30 秒）或在线副本尚未推回的窗口内：
  - 对空闲或已结束 Worker 调 `send()` 后立刻读 `proxy.get()`，`busySince` 仍为 `null`、`recovering` 仍为 `false`，界面会短暂把刚派活的 Worker 显成 `idle`（甚至 `process_failed`）；
  - Router 在同一个 batch 里连续调两次 `message_worker` 时，第二次读 `state.busySince` 仍为 `null`，返回 `working: false`；
  - 紧跟 `send()` 调 `proxy.interrupt()` 会因 `as_replica_items` 里还没有这条输入而误返回 `'idle'`。
- **建议**：在代理的 `get()` 和 `interruptible()` 中，把该会话在 `as_commands` 中处于 `pending`/`sent` 状态的 `send` 命令纳入推导（视作 `busySince = 最早待送 send 的 createdAt`、`interruptible = true`，若副本 `status === 'ended'` 则 `recovering = true`）。

### I4 — 单行超 8 MiB 的截断策略未覆盖超大 `data.text`，且需确认 `ItemDetail` 类型兼容

- **出处**：`sessions-on-device.md` 问题 3（L204）；对照代码 `packages/sessions/src/items.ts`。
- **为什么**：L204 只规定把 `detail` 换成 `{ truncated: true, bytes }`。如果超过 8 MiB 的是 `data` 本身（例如超长 `assistant_text` 或 `user_message`）而不是 `detail`，只替换 `detail` 仍可能超帧上限；此外 `{ truncated: true, bytes }` 需确认符合 `@vibench/http` 的 `ItemDetail` 定义且 Web 展开详情时不会渲染报错。
- **建议**：先截断 `detail`（使用与 `@vibench/http` 及 Web 兼容的形状），若序列化后仍超 8 MiB 再截断 `data.text` 并附截断说明。

### I5 — `as_reports` 触发器自相矛盾且多余；Server 侧 `credentialBalance` 会在事务提交前推送；`recordQuota` 签名需收窄

- **出处**：`sessions-on-device.md` D17（L155）、问题 6（L258–L259）、数据变动（L342、L344）；对照代码 `packages/sessions/src/sessions.ts:176`、`apps/server/src/domain/claude-api-credentials.ts:207-230`、`apps/server/src/domain/agent-quota.ts:12`。
- **为什么**：
  1. L342 写 `as_reports` 插入触发器回改 `as_reports.rev`，与 L344「不回头改触发它的表」矛盾；而 `as_reports` 只有 `device/` 的 host 写入，直接由写入函数递增 `as_sync.change_seq` 并写入 `rev` 更简单无歧义。
  2. `sessions.ts:176` 是在 `ingestEvent` 事务提交**之后**才调 `host.credentialBalance`（并非 D17 所说「和事件同一个事务」，不过它在 `ctx.afterWrite` 之前，仍会被 `onChange` 推出）。更需注意的是 Server 的 `claudeApiCredentials.markBalanceLow`/`clearBalanceLow` 内部会直接调 `this.bus.publish()`：若放在 Server 落副本游标的事务内部调用，会在事务提交前就把事件推给 Web（万一回滚会发出假推送）。
  3. `agent-quota.ts:12` 的 `recordQuota` 目前接收完整的 `SessionEvent`，而 `as_reports` 只有 `{ seq, ts }`，需明确收窄其参数类型。
- **建议**：去掉 `as_reports` 触发器改由写入函数维护 `change_seq` 与 `rev`；Server 侧把 `credentialBalance` 的 `bus.publish` 推迟到事务提交之后（与 `quotaChanged` 一致）；收窄 `recordQuota` 的事件参数为 `Pick<SessionEvent, 'sessionId' | 'seq' | 'ts'>`。

### I6 — `session:inspect` / `coordinator:inspect` 仅从 `--device-db` 读 `as_` 会话会漏掉 `legacy` 历史与子设备会话

- **出处**：`sessions-on-device.md` 问题 4（L241）；对照代码 `apps/server/src/cli/session-inspect.ts`、`apps/server/src/cli/coordinator-inspect.ts:200`。
- **为什么**：L241 要求 `as_` 会话的「事件、item、会话行都从设备库读」。但上线前的 `legacy` Coordinator 会话只存在 Server 的 `as_replica_sessions`/`as_replica_items` 里，任何设备库都没有；子设备（如 node）上的会话在主设备上也只有 Server 副本。仅查设备库会让这些会话在 `coordinator:inspect` 里缺状态、缺轮次、缺 item。
- **建议**：`summary` 和 `items`（以及 `coordinator:inspect`）默认从 Server 库的 `as_replica_sessions`/`as_replica_items` 读（历史与子设备都能直接看）；仅查看原生 `events`（或用户显式传 `--device-db`）时读设备库。

### I7 — 设备启动时 `as_runs` 补 `ended` 的 `seq` 与顺序、旧 `as_` 畸形事件处理、以及 C1/C6 走查细节

- **出处**：`sessions-on-device.md` 问题 5（L250）、逻辑变动（L495、L502）、测试与验证（L637、L642）；对照代码 `packages/sessions/src/reconcile.ts:117-127`、`ingest.ts:39`、`lane.ts:268`、`apps/server/src/runtime.ts:210`、`apps/e2e/src/dispatcher.ts:89`。
- **为什么**：
  1. **`as_runs` 必须排在 `recoverAfterRestart` 之前，且带 `seq = lastSeq + 1`**：L495 把 `recoverAfterRestart` 写在 `attachLocal` 之前。如果 Dispatcher 重启时某条会话正处于 `sending`，先跑 `recoverAfterRestart` 会因 `row.status !== 'ended'` 写出一条多余的 `input_unknown`（把 Router 误置成 `uncertain` 而非 `session_lost`），与 `lane.ts:268` 的原有设计不符；同时补发的 `session.ended` 必须从会话行读 `lastSeq + 1` 作为 `seq`，否则会被 `ingest.ts:39`（`event.seq <= row.lastSeq`）静默丢弃。
  2. **`onInvalidEvent` 同样要拦截旧 `as_` 事件**：L502 只提了原始事件和 hello，漏提 `runtime.ts:210` 的 `onInvalidEvent`——同样需要对 `as_` 前缀直接返回 `envelope.seq`，避免畸形旧事件落入 Issue 的 `SessionService`。
  3. **C1 核对方法自比**：L637 写「Thread 和三条时间线和 `bench export` 对得上」，但 `bench export` 读的本来就是 Server 的库。应改为把 Server 副本 `as_replica_items` 逐条与**设备库的 `as_items`（及原生 `claude.jsonl`）**核对内容和编号。
  4. **C6 的 stack `HOME` 已隔离**：L642 担心 `pnpm stack` 的 Dispatcher 读真实 `~` 下的 `.halt.claude`；经核对 `apps/e2e/src/dispatcher.ts:89`，stack 已为 Dispatcher 配置了隔离的 `isolatedHome`（仅 `claude` wrapper 还原用户 `HOME`），可以安全直接执行真实 `.halt.claude` 走查，无需留跳过退路。
