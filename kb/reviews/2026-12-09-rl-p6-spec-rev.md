---
created: 2026-12-09
tags:
  - review
  - runtime-layering
  - sessions
  - issue
  - spec
---

# 第 6 期 spec（`issue-on-sessions.md`）独立审阅

审阅对象：`kb/plans/2026-12-07-runtime-layering/issue-on-sessions.md`（提交 `4182d108`）及总结 `私有归档·2026-12-09-rl-p6-spec.md`。
审阅方式：只读核对源码（`packages/{sessions,protocol,http}`、`apps/{server,dispatcher,web,cli}`）、`kb/docs/{deployment,dispatcher-internals,verification-steps}.md`，以及只读查询 live 库（`~/.vibench/data/vibench.sqlite`）。未改 spec、未改代码、未提交。

## 协调者摘要（rl-p6-spec-rev）

- **第四轮结论（审提交 `91ff9dc0`、`052895cf`）：通过**。第三轮 **R3-B1 到 R3-B3 全部闭环**；压缩待发回复改留 Server（I35、`sessions.heldReply` + 设备 `compacted` 事件）未引入数据丢失、崩溃、死循环、凭据外泄或回滚瘫痪类阻断；协议版本顺延至 29（6A）/ 30（6C）全篇无漏改。附 **3 条非阻断实现建议**（供 B1/B6 实现与测试兜底），不挡签收。
- **第三轮结论（审提交 `829235e3`）：不通过**（第二轮 R2-B4 已彻底堵上，R2-B1/R2-B2/R2-B3 的主体已落地，但本轮重写的 `held`、`fresh: true` 与「不标 `dead` 的收回」和现有代码仍有 **3 条具体阻断 R3-B1 到 R3-B3**，均只需小幅补丁即可闭环）：
  - **R3-B1**（阻断，R2-B3 未闭环，压缩 L284-289、表 3 L838、数据变动 L506-509）：`proxy.ts:907-924` 在**任何** `frame.full`（含设备回退 `rolledBack: true` 与 Server 回退/`adopt` `already` 的 `rolledBack: false`）都会把所有 `done` 的 `send` 命令重置为 `confirmed = false` 并立刻调 `confirm()`——与 L289「已确认的命令不再重排」矛盾，会对仍在等待或已撤回的 `held` 回复误报 `input_failed (lost_on_device)`；且 `as_commands` 未加 `held` 标记，既无法在 `frame.full` 排除，也会在撤回后让 `inputOf` 无法区分。
  - **R3-B2**（阻断，I18 `fresh: true` 新引入，L341、L754、L760、L1002）：`send(..., { fresh: true })` 只清 4 列，漏清 `endReason`/`lastEnd` 与 `usage`——前一次因 `lost`/`halted` 结束的会话重试时，`recovery.ts:161` + `ingest.ts:284` 会发 `recovered` 而非 `started`（重试接口等 `started` 超时 30 秒且跳过主分支重新占用）；等额度且进程已结束的会话重试时，`input.ts:50` 把 `usage` 改成 `continuing` 而非清空（`Session.usageLimit` 非空、旧 `rearms` 串进新会话，违背 `usage-limit.test.ts` A11）。
  - **R3-B3**（阻断，I18 `open` 被拒收回 + R2-B2 收回不标 `dead` 与 `proxy.ts` 两处旧前提冲突，L387-391）：(1) `proxy.ts:1154` 的 `stop()` 见旧失败 `open` 行（`key = sessionId, state = 'failed'`）直接返回，导致 `open` 被拒收回后经 `adopt` 重试跑起来的会话**永远停不掉**；(2) `onSynced`（`proxy.ts:986`）对 `origin = 'legacy'` 也跑 `confirm()`，而 `confirm()` 第 712 行靠 `!row.dead` 拦重排 `stop`——收回不标 `dead` 后若存在未确认 `stop`，会给 `legacy` 会话新排 `sessions.stop` → 设备回 `session_not_found` → `markLost`（`proxy.ts:604`）见 `legacy` 直接返回不标命令失败 → `answered`（`proxy.ts:557`）立刻重调 `pump`，触发**无退避死循环**。
- **第二轮结论（审提交 `936ce200`）：不通过**（第一轮 B1/B4/B7/B8/B9/B10 及 B2/B3/B5/B6 主体已堵上，但修订引入 **4 条新阻断 R2-B1 到 R2-B4**，需再修一轮后复核）：
  - **R2-B1**（阻断，I18 L166、L332-333）：去掉 `sessions.restart` 改用 `launch.retryStart: true` 无法清掉已有 `agentSessionId`/`startedAt`/`contextUsage`，对已启动过但处于 `error`/`usage_limited` 的 Issue 点重试会恢复旧会话且拒收图片（违背 `launch.ts:118-123`、`usage-limit.test.ts:155-169`）。
  - **R2-B2**（阻断，问题 3 L361-374、A6b L946）：新写的 `adopt` 暂存与收回有三处缺陷：`adopt_incomplete` 重排进 `as_commands` 排在已有 `send` 后面触发逆序失败；`already` 分支「什么都不写」漏补被 `detach` 删掉的 `as_secrets`；收回沿用固定去重键 `lost:ended`/`lost:recovery_failed` 会吞掉二次丢库事件，且对已结束安静会话误发 `recovery_failed`。
  - **R2-B3**（阻断，压缩 L283-285、时限表 L740）：待发回复改存 `compacting.reply` 后，`sessions.send` 不生成条目，导致 `wait.ts` 干等 30 秒超时、`proxy.ts` 的 `notShown`/`pendingInputs`/`stateOf` 重复显示并永久标 `working=true`，撤回后重连 `confirm()` 还会误报 `input_failed (lost_on_device)`。
  - **R2-B4**（阻断，I31 L179、L733、B5 L974、B9 L981）：正常删除会话「先停等结束再 `forget`」后，设备上该会话已是 `ended` 且 `changeSeq === ackedSeq`，`device/sync.ts:686-695` 的 `hello()` 不会再列它，D25 永远不触发——设备永不 `detach`、永不删 `as_secrets`、30 天也不清理，B5/B9 验收必败。
- **第一轮结论（审提交 `4182d108`）：不通过**（阻断 10 条、建议 5 条、观察 1 条）。spec 整体方向（三批发布、按 Issue 分流、新写 `domain/issue-sessions/`、policy 抽象）合理，但多处前提与现有代码/live 库不符，按当前稿实现会在 6A/6B/6C 触发运行时异常、状态机死锁、凭据丢失或回滚瘫痪，需交回 `rl-p6-spec` 修订后复核。
- **B1**（阻断，数据变动 6B/6C L460、L472）：6B 漏去 `issue_activities.sessionItemId -> session_items.id` 外键，6B 新路写带条目活动必抛 FK 约束异常；跨设备/历史条目编号撞号时 `activities.ts`/`removal.ts` 缺双键过滤。
- **B2**（阻断，I18/I20/协议 28/信任边界 L450、L521、L524、L726-728）：`sessions.adopt` 与 `sessions.restart` 均会丢 `as_secrets`（`adopt` 未带 `cliCredential`、`restart` 前 `dropDeadSecrets` 已删行），`as_secrets.credential` 仍 `NOT NULL`，且 `Dispatcher.onInvalid`/`LocalRunner` 未遮罩新凭据。
- **B3**（阻断，I14/I16/问题 3/表 3 L336-342、L524、L710-711）：`sessions.adopt` 有四处死锁/冲突：多帧先插 `as_items` 后落 `as_sessions` 导致 `as_sync`/`as_changes` 触发器漏记、`onSynced` 不豁免 `adopt` 重连即 `markLost`、`lost` 重下发撞 `dead=true` 与旧 `replicaSeq` 且在包内判 `owner` 破边界、`adopt:<part>` 键撞唯一索引。
- **B4**（阻断，协议 28/29/A7 L529、L532、L537、L806）：6A 不改 `session.send` 且 6C 才去 `LocalRunner` 的 `commandSchema` 校验，导致 6A/6B 中 `send` 的 `images` 被 Zod 静默剥离。
- **B5**（阻断，问题 2 压缩/协议 28/`SessionsApi` L267-269、L516-524、L545-552）：缺少撤回压缩待发回复（`withdrawCompactionReply`）的命令、漏掉 `compact(id, reply)`（「先压缩再发送」）、未排除压缩中掉线的自动恢复，且未说明 `hold='compaction'` 条目不出时间线。
- **B6**（阻断，问题 1/`SessionsApi`/B5 L220、L543-553、L618、L829）：删除会话（`deleteSession`/`deleteAllSessions`）在 6B/6C 完全未设计 `as_replica_*`、`as_commands` 与设备库残留的清理入口。
- **B7**（阻断，I10/I11/问题 2 L156-157、L242、L255、L274）：删除/作废/执行 plan 后 `as_replica_items` 仍停在 `pending`，与「版本未到」不可区分且会拖死设备侧后台任务定时；Reporter `applyPlan` 写 `plan_version` 活动拿不到 `sessionItemId`；漏搬 `turn_end.backgroundPending` 的写入与安定后清除。
- **B8**（阻断，数据变动 6A/6C、HTTP 6B L449、L479-492、L566-578）：`POST /api/sessions/:id/messages` 在 `item: null` 时必带 `session` 否则 Web 抛 `TypeError`；`Session` 无 `pausedBy` 字段；6C 迁移映射与 live 库实况不符（74 条 interrupted 中 `release IS NOT NULL` 为 0、漏搬 `lastEnd`/`error`、误映射 `summary` side 会话），C1 比对必败。
- **B9**（阻断，数据变动 6A/表 3/A2 L443、L451、L710、L801）：A2 改 `as_items` 主键漏列 5 个必改文件（7 处无 `sessionId` 读写 + 2 处直接 insert），`as_meta.item_seq` 与核心单测 `memoryDb()` 分层冲突；`restart` 漏处理 `as_replica_sessions.dead` 会挡住同事务 `send` 与 `onClaudeApi`。
- **B10**（阻断，升级和回滚 6A L783、L898）：6A 回滚未覆盖子设备（node）自动降级后的 `store_ahead` 瘫痪与逐台手动恢复设备库的步骤（`vibench rollback` 不管设备库）。
- **S1–S5**（建议）：S1 `as_commands` 30 天清理与 policy 核对冲突（L712）；S2 I17 `settleWithin` 超时契约未按接口分类及漏列 3 处可见行为差异（L163、L178-197）；S3 漏列 `verification-remove.ts`/`removal-references.ts`、6B `devices.ts` 双倍计数、`monitor.ts` 丢弃非 Coordinator 会话、`as_replica_items` 缺索引、`ManualReason` 缺枚举值（L644-646）；S4 B1/B2 并行错误、C3 不可发布、单步过大与 B8 严重低估（工量实估 70–85 任务、22–28 审阅）（L113-122、L797-863）；S5 6C 启动 `VACUUM` 与升级健康检查超时风险（L353）。
- **O1**（观察）：两处「推断」均已核实（推断 1 属实且比预期更严重，推断 2 基本属实但 `recoverAfterRestart` 的 `sending -> unknown` 仍可达）；Claude 代理、`ClaudeGuard`、`VIBENCH_DEVICE_HOME` 在新路上无绕过路径。

---

## 一、阻断发现（必须改 spec 后复核）

### B1：6B 漏去 `issue_activities.sessionItemId` 外键，6B 新路写活动必抛异常

- **位置**：`issue-on-sessions.md`「边界」（L402）、「数据变动」6B（L458-462）、6C 第 5 项（L472）、B3（L827）、C1（L856）。
- **代码与 live 库事实**：
  - `apps/server/src/db/schema.ts:992`（live 库 `sqlite_master` 实查一致）：`issue_activities.sessionItemId` 有显式外键 `FOREIGN KEY (sessionItemId) REFERENCES session_items(id)`。
  - `apps/server/src/db/client.ts:106` 在 Server 运行时开启 `PRAGMA foreign_keys = ON`。
  - spec 规定 6B 新路「没有 `session_items` 的行」（L462），同时要求 6B 的 `events.ts` 写活动并指向 `(sessionId, 条目编号)`（L402、L628-639），却把「`issue_activities.sessionItemId` 去掉指向 `session_items` 的外键」排在了 **6C**（L472）。
- **后果**：6B 新路只要写入第一条带 `sessionItemId` 的活动（如发消息、提问、plan 版本、回合结束），SQLite 立刻抛 `FOREIGN KEY constraint failed`。
- **同源问题（双键查询漏点）**：
  - I15 允许不同设备（如主设备和 node）以及历史会话之间出现相同的条目 `id`。当前以下三处仍只按 `sessionItemId` / `item.id` 单列匹配而未带 `sessionId`：
    - `apps/server/src/domain/activities.ts:50`（`subjectActivityEvents`）：`.where(eq(issueActivities.sessionItemId, event.item.id))`；
    - `apps/server/src/domain/activities.ts:79`（`toActivityView`）：`.where(eq(sessionItems.id, row.sessionItemId))`；
    - `apps/server/src/domain/sessions/removal.ts:72, 94`：`timelineIds` 只存 `item.id`，未配对 `sessionId`，删一条会话会误删另一台设备上同编号条目的活动。
- **建议改法**：
  1. 把去掉 `issue_activities.sessionItemId` 外键的迁移从 6C 提前到 **6B（B3）**。
  2. 在 B3 和 B5 明确把 `activities.ts:50, 79` 及新 `removal.ts` 全部改为 `(sessionId, sessionItemId)` 双键匹配。

---

### B2：`as_secrets` 凭据在 `adopt` / `restart` 两条路断裂、`credential` 不可空、错误日志未遮罩新凭据

- **位置**：I18（L164）、I20（L166）、「问题 2」（L312, L314）、「数据变动」6A（L450）、协议 28（L521, L524）、「信任边界」（L726, L728）。
- **代码事实与漏洞**：
  1. **`sessions.adopt` 没带 `cliCredential`**：`as_secrets` 目前只在 `sessions.open` 时写入（`packages/sessions/src/device/sync.ts:507-510`）。6C 迁移给所有历史 Issue 会话设置 `launch.cliEnv: true`（L482），而 `sessions.adopt` 载荷只有 `part/last/session/items`（L524），第 728 行还专门写「行里没有凭据」。历史会话（`legacy`）从未在本设备库执行过 `open`，`lost` 重下发时设备库是新的——两者在 `as_secrets` 里都没有记录，恢复启动时读不到 `VIBENCH_SESSION_AUTH`（查 `apps/server/src/domain/agent-access.ts:33-35`，该凭据是对 `sessionId` 的纯 HMAC-SHA256，Server 可在 `beforeAdopt` / 发命令时确定性重算）。
  2. **`sessions.restart` 与 `dropDeadSecrets` 冲突**：`packages/sessions/src/device/sync.ts:575-584, 852` 在每次 `tick()`（每秒一次）删除所有 `as_sessions.dead = true` 会话的 `as_secrets` 整行。首启失败置 `dead = true` 后不到 1 秒，`as_secrets` 已被删空；随后用户重试发 `sessions.restart`（L521 载荷只有 `commandId`），清掉 `dead` 后再启动，必然缺少 `VIBENCH_SESSION_AUTH`（若带 MCP 还会直接报 `mcp_credential_missing`）。另外若 `sessions.open` 本身被设备拒绝，`as_secrets` 也从未写过。
  3. **`as_secrets.credential` 仍是 `NOT NULL`**：`packages/sessions/src/device/schema.ts:69` 定义 `credential: text('credential').notNull()`。L450 只写「加 `cli`（可空）」，没把 `credential` 改成可空。不带 MCP 的 Issue 会话要么无法写入 `as_secrets`，要么塞空串（与第 5 期 `s5-rev` S1 禁用的空串语义冲突）。
  4. **新凭据未进日志遮罩（阻断标准第一条）**：`apps/dispatcher/src/dispatcher.ts:571-608`（`onInvalid`）和 `apps/dispatcher/src/local-runner.ts:132` 只遮罩 `claudeAuth.apiKey`，对 `sessions.open` 的 `credential`、`cliCredential` 及 `payload.env` 中的 `VIBENCH_SESSION_AUTH` / `VIBENCH_MCP_TOKEN` 没有任何遮罩；畸形帧或启动失败日志存在凭据外泄风险。
- **建议改法**：
  1. A2 把 `as_secrets.credential` 改为可空（重建表或新迁移）。
  2. 保持「`session` 行里没有凭据」，但在 `sessions.adopt` 最后一帧（`last: true`）和 `sessions.restart` 的命令顶层字段携带 `cliCredential`（及必要时的 `credential`），与 `sessions.open` 做法一致。
  3. A5/A7 明确要求 `Dispatcher.onInvalid` 和 `LocalRunner` 对 `credential`、`cliCredential`、`VIBENCH_SESSION_AUTH`、`VIBENCH_MCP_TOKEN` 同样做遮罩，并加单测覆盖。

---

### B3：`sessions.adopt` 存在四处协议与状态机死锁/越界

- **位置**：I14（L160）、I16（L162）、「问题 3」（L336-342）、协议 28（L524）、「表 3」（L710-711）、「信任边界」（L724）。
- **代码事实**：
  1. **多帧落库与 `DEVICE_TRIGGERS` 顺序冲突**：`packages/sessions/src/device/schema.ts:98-118` 中，`as_sync` 行只由 `as_sessions_sync`（`AFTER INSERT ON as_sessions`）创建；`as_items_insert_change` 只做 `UPDATE as_sync ...` 和 `INSERT INTO as_changes ... SELECT ... FROM as_sync`。按 spec L339/L524，前几帧先插 `as_items`，最后一帧才落 `as_sessions`——**前几帧触发器全对空表执行，更新 0 行、`as_changes` 丢掉前几帧所有条目**；若中途断线不再恢复，还会在 `as_items` 里留下永远清不掉的孤立条目。且 `device/schema.ts:89` 明确注释禁止对受触发器保护的表用 `INSERT OR REPLACE`（会覆盖触发器内冲突语义），不能靠 `OR REPLACE` 实现「重复到达就覆盖」。
  2. **断线重连时 `onSynced` 立刻 `markLost` 杀掉排队中的 `adopt`**：`packages/sessions/src/remote/proxy.ts:977-985` 中，`onSynced` 遍历设备报上来的 `missing`，只豁免存在 `pending/sent` 状态 `open` 命令的会话（`commandOf(tx, sessionId, sessionId)?.kind === 'open'`）。按 I16，排了 `adopt` 后 `origin` 变成 `pending`、`knows(sync)` 为真；一旦在 `adopt` 完成前断线重连，`onHello`（`proxy.ts:1297`）因有未完成命令把它写进 `welcome.sync`，设备尚未落 `as_sessions` 会将其列入 `missing`，`onSynced` 直接调用 `markLost` 把 `adopt` 和后面的 `send` 全标失败！同样 `confirm()`（`proxy.ts:694-720`）也没有 `adopt` 分支。
  3. **`lost` Issue 会话重下发撞 `dead = true`、旧 `replicaSeq` 且破坏包边界**：
     - `markLost`（`proxy.ts:601-674`）不仅把 `as_replica_sync.lost` 置 `true`，还把 **`as_replica_sync.dead` 和 `as_replica_sessions.dead` 都置 `true`**（并写入 `error: DEVICE_LOST`），且保留旧设备库的 `replicaSeq`（>0）和 `eventId`（>0）。
     - spec L710 只在 `restart` 时清 `as_replica_sync.dead`，未处理 `markLost` 留下的 `dead`：下一次 `send()` 在 `proxy.ts:1120` 会直接抛 `session_dead`；即使下发，设备拿到的行 `dead` 仍为 `true`；若不归零 `replicaSeq`/`eventId`/`partialSeq`，新设备库从 `base: 0` 回推会撞 `proxy.ts:856` 被回 `stale`，触发 `device/sync.ts:431` 误判 `rolledBack: true` 导致整条重推和全量命令重核。
     - 此外，spec L342 写「对 owner 是 `issue`、`reporter` 的会话，`lost` 和 `legacy` 一样对待」，而 `proxy.ts` 在 `packages/sessions/src/remote/` 下，直接判断业务 owner 名字违反根 `AGENTS.md` 第一条及 spec L409/L412（`boundaries.test.ts` 会拦）。
  4. **`adopt:<part>` 键撞唯一索引**：`as_commands_key` 是 `(session_id, key)` 唯一索引（`packages/sessions/src/remote/schema.ts:115`）。若一次下发失败后重试，或设备库第二次丢失后再次下发，`adopt:0` 会直接抛 `SQLITE_CONSTRAINT_UNIQUE`。
- **建议改法**：
  1. `sessions.adopt` 改用批次键 `adopt:<adoptId>:<part>`；前几帧在设备侧暂存（如 `as_adopt_staging` 或内存/临时表），收到 `last: true` 时在**单个事务**里先插 `as_sessions`（建出 `as_sync`）再批量插 `as_items`（显式 `DELETE + INSERT` 或跳过已存在，不用 `OR REPLACE`），并推进 `item_seq`；或者在 `part: 0` 就先写 `as_sessions` 并确保半截下发不会被 `attachLocal`/`pump` 误启动。
  2. `onSynced` 豁免含 `pending/sent` 状态 `adopt` 命令的会话；`confirm()` 补 `adopt` 核对分支。
  3. 用 host 回调（如 `canAdopt(row)` 或开会话选项 `adoptable`）替代在 `proxy.ts` 里写死 `owner === 'issue' || owner === 'reporter'`；`markLost` 对可重下发会话不置永久 `dead`（保留原本已 `dead` 的值），重下发排 `adopt` 时在同事务重置 `as_replica_sync` 的 `lost: false, replicaSeq: 0, partialSeq: null, eventId: 0` 并恢复非 `DEVICE_LOST` 状态。
  4. 明确 `origin: 'legacy'` 收到设备帧时的处理是沿用现有 `reply({ unknown: true })`（`proxy.ts:852`）还是抛 `ReplicaRejected` 断连（当前 L456/L724/L816 说「拒绝」，与现有 `unknown: true` 语义不同）。

---

### B4：6A 不动 `session.send` 且 6C 才去 `LocalRunner` 的 `commandSchema` 校验，6A/6B 的图片输入会被静默剥离

- **位置**：协议 28（L529, L532）、协议 29（L537）、「会话包的接口」（L557）、A7（L806, L817）。
- **代码事实**：
  - `apps/dispatcher/src/local-runner.ts:155-161, 239-245`：`LocalRunner.send` 调用 `this.run('session.send', payload, ...)`，内部执行 `commandSchema.safeParse({ kind: 'command', id: 'local', name: 'session.send', payload })`，并把解析后的 `command.data.payload` 交给 `SessionManager.send`。
  - `packages/protocol/src/commands.ts:324-333`：`sessionSendPayload` 为 `z.object({ sessionId, text, inputId })`，**没有 `images` 字段**。Zod 默认剥离未声明字段。
  - spec 规定 6A「`session.*`……这一批都不动」（L532），直到 **6C** 才「本地 runner 不再用协议的 `commandSchema` 校验内部调用」（L537）。
- **后果**：6A/6B 中所有经 `sessions.send` 传给 `LocalRunner.send` 的 `images` 都会在 `commandSchema.safeParse` 处被静默丢弃，第一条带图片的 Issue 消息永远传不到 Claude / Codex（而且 A7 的 `sessions-real` 场景清单 L817 没有测图片）。
- **建议改法**：把「`SessionRunner` 和 `LocalRunner` 改用设备内部类型、不再用协议 `commandSchema` 校验 `session.*`」从 6C 提前到 **6A（A5/A7）**（或者在 A1 顺带给 `sessionSendPayload` 加可选 `images` 字段），并在 A7 增加图片送达的自动测试与真实检查。

---

### B5：压缩缺 `withdrawCompactionReply` 命令、`compact(id, reply)` 未建模、压缩中掉线恢复行为与现有不一致

- **位置**：「问题 2：压缩」（L267-269）、「数据变动」6A（L444, L446）、协议 28（L516-524）、「会话包的接口」（L545-552）。
- **代码事实**：
  1. **缺少撤回待发回复的命令**：`apps/server/src/domain/sessions/service.ts:1246-1254`（`DELETE /api/sessions/:id/compaction/reply`）与 `apps/web/src/features/session/use-desk-actions.ts:114-121` 支持撤回压缩期间排着的回复，且 `kb/docs/verification-steps.md:581` 明确走查「排一条回复后撤回，确认草稿恢复且 Agent 没收到」。spec L268 写了「撤回待发回复就是把这条排着的输入作废」，但协议 28（L516-524）和 `SessionsApi`（L545-552）**都没有**对应命令，Server 不能直接改副本，B6 无法实现该接口。
  2. **缺少 `compact(id, reply)`（「先压缩再发送」）**：`use-desk-actions.ts:104, 189` 与 `service.ts:1197, 1225` 在缓存过期提示时把压缩和待发回复作为原子动作发出；若仅拆成 `compact` + `send`，一旦 `compact` 在设备上被拒，后续 `send` 会被当普通消息发出，违背现有行为。
  3. **压缩中重启 Dispatcher 不应自动继续**：`apps/server/src/domain/queries.ts:370` 中 `autoResumeMode` 是 `!compacting && agentAtWork ? 'continue' : 'idle'`，`verification-steps.md:582` 明确走查「压缩并排回复，执行 `dispatcher restart`：时间线留下带原因的失败消息，重启后会话暂停，原生记录没有自动继续」。spec 未规定会话包 `end.ts`/`afterEnd` 在 `compacting !== null` 时不自动恢复。
  4. **待发回复的可见性**：现有压缩待发回复留在 `Session.compaction.reply`（输入框上方），**压缩回合结束后才出现在时间线上**（`verification-steps.md:581`）。若存成 `as_items` 的 `hold = 'compaction'` 行，需明确时间线读接口（`items.ts`/`reads.ts`）过滤掉尚未发出的 `hold` 行，只经 `Session.compaction.reply` 暴露，发出时再取消 `hold` 推 `session.item.created`。
- **建议改法**：在协议 28 与 `SessionsApi` 补齐 `sessions.compact` 的可选 `reply` 参数与撤回命令（如 `sessions.cancel_held` / `withdrawCompactionReply`）；在问题 2 明确 `compacting !== null` 时断线不自动恢复、以及 `hold = 'compaction'` 条目在时间线上的隐藏与显露时机。

---

### B6：删除会话（`deleteSession` / `deleteAllSessions`）在 6B/6C 未设计副本表与设备库清理

- **位置**：「问题 1」（L220）、「会话包的接口」（L543-553）、「逻辑变动」6B（L618）、B5（L829）。
- **代码事实**：
  - `apps/server/src/domain/sessions/removal.ts:176-186` 删掉 `session_events`、`session_items`、`sessions`；`apps/server/src/domain/removal-references.ts` 盘点所有指向会话的表。
  - `packages/sessions/src/remote/proxy.ts` 和 `SessionsApi` 目前没有任何删除/遗忘会话的接口（`as_replica_sessions`/`as_replica_items`/`as_replica_sync`/`as_replica_outbox`/`as_commands` 从不删除）。
- **后果**：在 6B/6C 删除新路会话时，若只删 `sessions` 行而留下 5 张代理表：(1) `knows(sync)` 仍为真，设备推来帧/事件后 `events.ts` 找不到 `sessions` 行而陷入无限重试；(2) `owns`、`describe`、`runningCount` 泄漏已删会话。即使 Server 侧删了代理表，设备通过 `unknown: true` 仅将它标为 `detached`，其 `as_secrets`（含 `VIBENCH_SESSION_AUTH`）和 `as_items`/`as_events` 若不随 `detach` 清理（且 `cleanUp` 只清 `status = 'ended'` 满 30 天的 `as_events`/`as_applied`），将永久残留在设备库。
- **建议改法**：在 6A 为 `SessionsApi`（代理侧）增加 `remove(tx, sessionId)`（在同一事务内删除 5 张代理表），在设备侧明确 `detach` 时立刻清理 `as_secrets`（并让 `detached` 会话的记录在 30 天清理时可一并清除或明确留存策略），在 6B/6C 更新 `removal-references.ts` 与 `cli/verification-remove.ts`。

---

### B7：I10/I11 漏掉 plan 删除/作废/执行与设备状态联动、Reporter `applyPlan` 活动项、以及 `backgroundPending` 清除

- **位置**：I10（L156）、I11（L157）、「问题 2」（L242, L255, L274）、「逻辑变动」6B（L617, L633-634）。
- **代码事实与四处冲突**：
  1. **删除 plan / 版本后的 `planRequestView` 歧义与设备侧状态漂移**：`apps/server/src/domain/plan-removal.ts:189-207` 删除 plan 或版本时，把对应请求条目改为 `issueItemVersionId = null, state = 'cancelled'`。按 I10，Server 不改副本行、只删 `issue_item_versions` 行。于是副本行仍是 `state = 'pending'` 且查不到版本行——与 spec L193 提到的「plan 请求刚到副本、版本尚未建好的一瞬间」**在数据库状态上完全无法区分**。
  2. **设备侧对已删除/已作废/已执行 plan 长期误判**：`plan-removal.ts`、`plan-requests.ts:57-89`（`cancelOlderVersions` 跨会话取消旧 plan）、`requests.ts:78-94`（`markExecuted` / `restorePending` / `reopenExecution`）均不会更新设备上的 `as_items`。对仍在运行的会话（如 Reporter 经 `add_request` 挂上的 plan、Codex 非原生 plan），设备库里该请求永久停在 `state = 'pending'`，导致设备侧 `asking > 0`，并按 L274（「有请求在等使用者时，等待的起点往后挪」）**永久推迟后台任务超时停止**。
  3. **Reporter `applyPlan` 写 `plan_version` 活动拿不到 `sessionItemId`**：`apps/server/src/domain/reports.ts:230-244` 在 `applyReport` 事务里建版本、插请求条目并立刻用 `item.id` 写 `plan_version` 活动。按 I11 改发 `sessions.add_request`（且 L255 规定「不写事件」），事务提交时条目尚未落到设备、没有 `item.id`，`plan_version` 活动拿不到 `sessionItemId`（且无事件触发补填）。
  4. **漏搬 `turn_end.backgroundPending` 的写入与清除**：`apps/server/src/domain/sessions/ingest.ts:183` 在回合结束但后台任务仍在跑时给 `turn_end` 标 `backgroundPending: true`；`apps/server/src/domain/reporter.ts:114-120` 的 `settled()` 在安定时直接改写 `session_items` 删掉 `backgroundPending`。Server 不能写副本行，因此这两步都必须搬进会话包（`ingest.ts` 与 `busy.ts` 写 `settled` 时），spec 未提。
- **建议改法**：
  1. 明确设备侧 `asking` / `agentAtWork` / 后台任务延迟只看**原生未 detached 的阻塞请求**（与 `waiting.ts:59` `isUnattachedPlan` 一致，非原生/detached plan 本就不挡进程工作），或为非原生请求提供轻量关闭命令；同时在 Server 侧解决「已删 plan」与「版本未到」的区分（如在 `issue_activities` / 轻量墓碑表记录已删 `(sessionId, requestId)`，或对已过 `request` 事件的条目才按无版本视为已删）。
  2. 明确 `applyPlan` 的 `plan_version` 活动不依赖 `sessionItemId`（验证 Web 与 `activities.ts` 行为），或由 `onChange` 在条目落副本后补填。
  3. 在 6A 的 A4 明确把 `turn_end.backgroundPending` 的写入与安定后清除搬进会话包。

---

### B8：`POST /api/sessions/:id/messages` 的 `item: null` 会让 Web 抛错；`Session` 无 `pausedBy`；6C 迁移映射与 live 库实况不符

- **位置**：「数据变动」6A（L449）、6C（L479-492）、HTTP 6B（L566-578）、C1（L866）。
- **代码与 live 库实查事实**：
  1. **Web 在 `item: null` 时无条件读 `result.session`**：spec L566 说「`item` 在时限内条目还没出现时是 `null`（Web 已经按可空处理）」。但查 `packages/http/src/sessions.ts:521`（`SendMessageResult = { item: UserMessageItem } | { item: null; held: true; session: Session }`）和 `apps/web/src/features/session/use-desk-actions.ts:95-98`：
     ```ts
     if (result.item) sync.storeItem(result.item);
     else sync.storeSession(result.session);
     ```
     `sync.storeSession` 立刻访问 `session.id`（`apps/web/src/lib/sync.ts:438`）。若接口返回 `{ item: null, inputId }` 不带 `session: Session`，Web 会直接抛 `TypeError`。
  2. **`Session` 没有 `pausedBy` 字段**：spec L569-578 把 `paused / pausedBy` 列成 `Session` 对象的推导表；实际 `packages/http/src/sessions.ts:97-242` 与 `apps/server/src/domain/views.ts:158-237` 中 `Session` 只有 `paused: boolean`，`pausedBy` 在 `SessionInterruptedItem` 条目上（`packages/http/src/sessions.ts:499`）。
  3. **6C 迁移表与 live 库真实数据不符，C1 逐字段比对必失败**：
     - 对 live 库（`~/.vibench/data/vibench.sqlite`）只读实查 74 条 `status = 'interrupted'` 会话：
       - **`release IS NOT NULL` 的行数 = 0**（因为 `apps/server/src/domain/sessions/ingest.ts:230` 在 `session.ended` 落库时清掉了 `sessions.release`！）。
       - 实际分布：`stopped` 40 条（`autoResume='idle'` 6 条）、`shutdown` 26 条（`idle` 2 条）、`halted` 6 条、`lost` 2 条。
     - spec L486 按「`release` 生效」映射 `ended + released` 对 live 命中 0 条；L491 丢弃 `autoResume`；且 L479-492 **完全遗漏了 `lastEnd` 和 `error`（`nativeReason`、`exitCode`、`message`、`detail`）的映射**。结果：
       - 迁移后 `lastEnd` 为 `null`，无法按 L577 推出原来的 `paused`（`!ended && status === 'interrupted' && autoResume === 'idle'`）；
       - 原来 `Session` 视图里的 `endReason`（如 `shutdown`/`stopped`）、`exitCode`、`errorMessage`、`errorDetail`（见 `views.ts:226-229`）全部丢失。
     - 另：L481 把全部 `role: 'side'` 映射为 `launch.permissions: 'read_with_cli'`，但 live 库中有 92 条 `source = 'summary'` 的 Side Agent 会话（`summarySideSessionId`）原本是 `role: 'side'`（对应 `'read'`，且无 `cli` 路径）。
     - 另：L449 猜测副本表缺失的观测列「候选：`observedModel`、`authSource`、退出码」，实查 `packages/sessions/src/schema.ts`：`authSource` 已有（L40），`exitCode` 已在 `error` JSON（L54），真正缺失的观测列是 **`observedModel`**（`adapters/{claude,codex}/view.ts` 已算出但 `packages/sessions/src/ingest.ts` 丢弃未存）。
- **建议改法**：
  1. 明确 `POST /api/sessions/:id/messages` 在 `item: null` 时必须返回最新的 `session: Session`（含新加入的 `pendingInputs`），并更新 `SendMessageResult` 类型（`held?: true`）。
  2. 修正 L569 表，区分 `Session.paused` 和 `SessionInterruptedItem.pausedBy`。
  3. 补全 6C 迁移映射：`endReason` 对 `interrupted + endReason='stopped'` 且最后一条条目是带 `pausedBy` 的 `session_interrupted` 映射为 `released`；回填 `lastEnd`（至少填 `wasWorking` 使 `autoResume === 'idle'` 与非 `idle` 迁移前后 `paused` 完全一致）；把 `endReason`/`exitCode`/`errorMessage`/`errorDetail` 映射进 `as_replica_sessions.error`；`role: 'side'` 按 `source` 区分 `'read'` 与 `'read_with_cli'`；在 6A 明确新增 `observedModel` 列。

---

### B9：A2 改 `as_items` 主键漏列 5 个必改文件且 `as_meta.item_seq` 违背分层；`restart` 漏处理 `as_replica_sessions.dead`

- **位置**：「数据变动」6A（L443, L451）、「逻辑变动」6A（L599）、「表 3」（L710）、A2（L801）。
- **代码事实**：
  1. **A2 冻结窗口漏 5 个必改文件**：全量 grep `packages/sessions/src` 确认，除 `store.ts:50` 外还有：
     - **7 处只按 `asItems.id` 查/改而未带 `sessionId`**：`lane.ts:240, 266`、`context.ts:235`（`setDelivery`）、`attribution.ts:71, 109, 125, 129`。主键改成 `(session_id, id)` 后，不改这 7 处会在两会话编号重叠时直接读错或覆盖另一会话条目；
     - **2 处直接 `insert(asItems)` 未经 `store.ts`**：`input.ts:34-48`（`send`）和 `recovery.ts:179-193`（`queueInput`），目前依赖 `AUTOINCREMENT`。A2 去掉自增后这两处立刻报错。
     - 但 A2 的冻结窗口（L801）只列了 `schema.ts`、`device/schema.ts`、`drizzle/`、`store.ts` 和 `apps/server/drizzle/`，却标着「合入后 master 能发布：能」。
  2. **`as_meta.item_seq` 与核心单测分层冲突**：`as_meta` 定义在设备旁表 `src/device/schema.ts:81-84`，而 `packages/sessions/test/support/db.ts:15-31` 的 `memoryDb()` 只建 `src/schema.ts` 的 4 张核心表。若核心写入（`store.ts`/`input.ts`/`recovery.ts`）直接查 `as_meta`，全部核心单元测试会报 `no such table: as_meta`。另外，`item_seq` 必须保证分配值 **`>= 1`**（`device/schema.ts:101-107` 用 `as_changes.item_id = 0` 代表 `as_sessions` 行）。
  3. **`restart` 漏清 `as_replica_sessions.dead`**：spec L710 只说发 `restart` 时在同事务清 `as_replica_sync.dead`，但 `proxy.ts:1006`（`onClaudeApi`）和 `proxy.ts:1120`（`send`）都同时检查 **`!row.dead`**（`as_replica_sessions.dead`）。若不处理 `row.dead`：(a) 同事务调用 `restart` + `send`（L314、I18 重试）会被 `proxy.ts:1120` 立刻抛 `session_dead`；(b) 设备执行 `restart` 起 API 会话时，若 `sessions.claude_api.request` 先于 `sessions.replica` 到达，会被 `onClaudeApi` 拒回 `not_allowed`！
- **建议改法**：
  1. 扩大 A2 冻结窗口，纳入 `lane.ts`、`context.ts`、`attribution.ts`、`input.ts`、`recovery.ts`，把全部 3 处 `insert(asItems)` 统一收口到取号函数、把全部 8 处单列 `asItems.id` 加上 `eq(asItems.sessionId, ...)`；计数器表放进核心 `src/schema.ts`（或用核心层可用的序列机制），并显式约束 `id >= 1`。
  2. 明确 `restart` 在代理侧如何让同事务 `send` 和随后的 `onClaudeApi` 通过 `dead` 检查（如代理维护 `restarting` 叠层或在未确认 `restart` 存在时把 `row.dead` 视为假，直到设备推回新副本）。

---

### B10：6A 回滚未覆盖子设备（node）自动降级后的 `store_ahead` 瘫痪

- **位置**：「升级和回滚」6A 行（L783）、「风险与待定」（L898）。
- **代码事实**：
  - `apps/dispatcher/src/self-update.ts:23` 与 `download.ts:15` 不阻止降级：6A 升协议 28 后，子设备（node）自动升级到协议 28 并执行 6A 设备库迁移（重建 `as_items` 主键、写入 `__device_migrations`）。
  - 一旦 6A 回滚回协议 27，Server 返回 4426 `server speaks protocol version 27`，node 会**自动降级回协议 27 的二进制**。
  - 旧二进制打开已迁移的 `sessions.sqlite` 时，`apps/dispatcher/src/session-store.ts:124-127` 检测到未知迁移名，返回 `store_ahead`（`sessionsStore.state = 'unavailable'`），该设备上的所有设备会话（含 Coordinator）全部不可用。
  - `apps/cli/src/admin/upgrade.ts:136-200`（`vibench rollback`）只恢复 `vibench.sqlite`，**既不备份也不恢复主设备或子设备的 `sessions.sqlite`**。
- **后果**：spec L783 只写了「回滚 6A 时先把设备库换回迁移前自动备份的那一份」，遗漏了所有已自动升级的子设备都会在降级后卡在 `store_ahead`，必须逐台 SSH 上去停服务并手工换回 `sessions.sqlite.bak-...`。
- **建议改法**：在「升级和回滚」6A 行写清主设备和所有已升级子设备的完整回滚操作顺序，并要求 A8 的回滚演练实际验证（先停 Dispatcher、用 `sessions.sqlite.bak-...` 换回设备库、再回滚版本并确认启动健康）。

---

## 二、建议（强烈建议在修订 spec 时一并处理）

### S1：`as_commands` 30 天清理与「整条重推后核对 policy」自相矛盾

- **位置**：「表 3」policy 行（L712）。
- **代码事实**：`packages/sessions/src/remote/proxy.ts:461-470`（`clearOld`）对结束满 30 天的会话删除 `state IN ('done', 'failed')` 的 `as_commands` 行（含 `open` 和 `configure`）。若一条 Issue 会话结束 30 天后被恢复、随后发生整条重推，代理已经找不到 `open`/`configure` 来核对 policy（与第 5 期决定 12 的 `as_secrets` 清理冲突同型）。
- **建议**：在 `as_replica_sync` 上直接存一份 Server 期望的 `policy`（随 `open`/`configure`/`beforeAdopt` 更新），整条重推后直接拿它和副本里的 `policy` 比对，不依赖 `as_commands` 历史。

### S2：I17（`settleWithin`）超时契约未按接口分类，「和现在不同的行为」漏列 3 处

- **位置**：I17（L163）、「和现在不同的行为」（L178-197）、`wait.ts`（L622）。
- **代码事实**：
  - 现有 `service.ts` 对失败分两类返回：(a) HTTP 200 `{ ..., startError }`（`startIssue`、`resume`、`executePlan`/`mergeIssue` 启动阶段、`compact` 恢复阶段）；(b) 抛 `commandFailed`（`sendMessage`、`answerQuestion`、`revisePlan`、`compact`、`endIssue`），其中 `QuestionForm.tsx:394-402`、`PermissionCard.tsx:75-81`、`ReviewNotices.tsx:71-81`、`use-desk-actions.ts:100,137` 依赖 `command_timeout`/`dispatcher_disconnected`/`send_unknown` 弹 `deliveryUnknownNotice`。
  - spec L163 只笼统写「到时限就按『已受理』返回」，未逐接口给出超时的状态码与返回体（例如 `startIssue` 仍等 `started`/`start_failed` 还是超时后回 200 `startError: null`？`answerQuestion`/`revisePlan` 超时时返回什么？）。
- **「和现在不同的行为」漏列 3 处**：
  1. **回答提问 / 发回 plan 途中设备断线**：原弹 `QuestionForm`/`ReviewNotices` 的送达未知提示条；改为走 `sessions.answer` 经代理排队后，变为等待设备回来自动送达（且 L565 的 `pendingInputs` 只说 `send`，未明确 `answer` 变成消息且未到设备时是否进 `pendingInputs`）。
  2. **启动 / 恢复途中设备失联或超 30 秒**：原返回 `startError: command_timeout`；改为走 `sessions.open` 排队后若 `settleWithin` 按已受理返回，界面表现从「启动失败」变为「启动中」。
  3. **Claude 暂停时额度等待转手动的时机**：原 `service.ts:735-747` 在 Server 收到 `claudeGuardChanged` 时立刻把 `usageLimit` 置为 `manualReason: 'halted'` 并推 `issue.updated`；目前会话包 `packages/sessions/src/quota.ts:66` 故意传 `blocked = false` 且 `types.ts:54` 缺 `'cancelled' | 'halted'`，需明确新路是设备在 `claudeBlocked` 时自动转手动还是 Server 发 `configure({ quota: 'manual' })`。

### S3：模块外遗漏调用点与 6B 过渡期陷阱

- **位置**：「逻辑变动」6B（L644-646）、B3/B7/C1。
- **清单**：
  1. **`apps/server/src/cli/verification-remove.ts:57-90`**：直接查 `sessions` 旧状态列、删 `session_items`/`session_events`，并带 `expectedFingerprint` 调 `stop_session`——**被 6B/6C 全部漏掉**。
  2. **`apps/server/src/domain/removal-references.ts`**：表清单与策略未纳入 6B/6C。
  3. **`apps/server/src/domain/devices.ts:210-215`**：6B 期间新路 Issue 会话在 `sessions` 表里保留建行时的 `status = 'starting'`（L461），而 `devices.ts` 查 `sessions.status IN ('starting', 'running')` 再加 `proxy.runningCount`——若不在 6B 的 `devices.ts` 过滤掉 `issues.session_engine = 'device'` 的行，新路会话不仅**双倍计数**，还会因为 `sessions.status` 永远停在 `'starting'` 而**永久计为运行中**！
  4. **`apps/server/src/domain/monitor.ts:260, 286-310`**：既按 `as_` 前缀分流又在第 290 行写死 `if (description.owner !== OWNER) continue;`，B7 需明确对 `issue`/`reporter` owner 的处理（否则进程监控会静默隐藏所有新路 Issue 进程）。
  5. **`apps/server/src/domain/agent-sessions.ts:103` 与 `runtime.ts:421-424`**：`owns()` 写死 `startsWith('as_')`，且 `runtime.ts:421` 对 `agentSessions.owns(id)` 拒绝 `expectedFingerprint`；B7 需按 `owner` 区分 Coordinator（无指纹）和 Issue（支持指纹）。
  6. **`as_replica_items` 缺索引**：`packages/sessions/src/remote/schema.ts:20-25` 没有 `(session_id, request_id)` 和 `(session_id, tool_use_id)` 索引（`as_items` 有），6B/6C 的 `requestOfVersion`、`waitingForSessions`、`planRequestView` 高频按 `(sessionId, requestId)` 查询，建议在 A2/B3 的 Server 迁移补上。
  7. **`packages/sessions/src/types.ts:54`**：`ManualReason` 缺 `'cancelled' | 'halted'`，A4 做 `configure({ quota: 'manual' })` 时需与 `@vibench/http` 对齐。

### S4：实施步骤编排瑕疵与工量低估

- **位置**：「工量重估」（L105-123）、「实施步骤」（L795-869）。
- **步骤编排问题**：
  1. **B1 与 B2 并行/依赖自相矛盾**：B1（L825）写「和 B2、B3 并行」，但 B2（L826）明确写「依赖：B1」。应改为 B1 与 B3 并行，B2 依赖 B1。
  2. **C3 打破「合入后 master 可发布」**：C3（L858）标「不能，等 C4」。建议在步骤表说明 C3/C4 同批连续合入、中间不触发发布（或在同任务/串联冻结窗口内一起落地）。
  3. **单步过重与隐性并行冲突**：
     - **A3**（请求全套 + Codex plan + property test + parity + 变异清单）和 **A4**（压缩 + 后台任务 + 手动释放 + policy/configure + 空闲释放 + 4 类条目）各自信息密度远超第 5 期核心步骤，建议 A3 拆出 Codex plan/过期规则，或明确预留拆步口。
     - **B5 与 B6 标并行但共享 `issue-sessions/` 公共层**：`commands.ts`（回答/压缩触发恢复、发回 plan 改排队状态）与 `launch.ts`/`service.ts`/`in-flight.ts` 耦合紧密，并行容易踩接口和类型冲突。
     - **C1 冻结「`apps/server` 整个」且同时做迁移 + 去分流 + 删 6700 行旧模块 + 改测试 + `VACUUM`**，单步改动面过大、难以审阅，建议拆成「C1a 迁移、去分流与演练比对」和「C1b 删旧模块与旧测试」。
- **工量估计偏乐观（最可能超在 3 处）**：
  1. **B8（引擎对照）被标成「照 spec（Sonnet）」的一步是最大低估**：把 `apps/server/test/` 里约 100 个基于旧 `session.*` 命令、旧表和同步错误码写的 Issue 测试在新路上全部跑绿、逐条归因或修掉 `issue-sessions/` 隐藏 bug、形成「允许的差别」名单，工作量与诊断深度远非一个 Sonnet 任务可完成，大概率裂成 3–5 个任务（含 Claude 诊断/修复）。
  2. **核心实现返工与拆步**：第 5 期总计 +6.5k 行代码用了 29 个执行任务；第 6 期新写 `issue-sessions/` 替代 3172 行 `service.ts` + 改 20+ 读者 + 补会话包全套交互能力 + 迁历史 + 改 100+ 测试与 `repo.*`，预计实际任务数在 **70–85 个执行任务、22–28 次审阅**，而非 55–60 / 16–20。
  3. **验证拆步**：第 5 期 2 步验证裂成 7 个任务；第 6 期 B9 要走 `verification-steps.md` 全套 1–19 步 + 5 专项节 + 3 新步 + Codex + API 凭证，加上 A8/A9、C6/C7，验证与发布环节本身就约占 10–14 个任务。

### S5：6C 启动时 `VACUUM` 耗时与升级健康检查超时风险

- **位置**：「问题 4」（L353）、C1（L856）。
- **风险**：live 库约 890 MB，删 `session_events` 后启动同步 `VACUUM` 会持整库独占锁并重写约 130 MB 数据。需在 C1 演练中实测 `VACUUM` 耗时并核对 `apps/cli/src/admin/upgrade.ts` 启动健康检查时限（以及磁盘余量），防止升级时被误判启动超时而自动回滚。

---

## 三、专项核查结果（观察 O1）

1. **核实两处「推断」（任务重点 1）**：
   - **推断 1（Dispatcher 重启后、首次 `welcome` 前，不带 MCP 的订阅登录会话因无 `serverUrl` 启动失败）**：**完全属实，且比 spec 写的更严重**。查 `packages/sessions/src/lane.ts:108-117`、`gates.ts:28-31`、`device/sync.ts:623, 702`：此时 `serverHeld` 返回 `false`、`serverUrl` 返回 `undefined`，`lane.ts:114` 无条件调用 `failStart('no_server_url')`——**连恢复中的会话（`recover != null`）也会被直接打成永久 `dead = true`**（不走 `recoveryFailed`），随后 1 秒内 `dropDeadSecrets` 还会删光它的 `as_secrets`。A5 持久化 `serverUrl` 到 `as_meta` 之外，也建议修正 `lane.ts:110-117`，对 `recover` 走 `recoveryFailed` 而非永久 `dead`。
   - **推断 2（本地运行后补发分支走不到）**：**大部分属实，但有一处细微修正**。`attachLocal` 传 `alive = []`（`device/local.ts:13-17`），所以 `ctx.replays` 恒空，`reconcile.ts:58-60`、`replayProgress`、`turn.ts` 的 `resending` 确实不可达；但 **`recoverAfterRestart`（`reconcile.ts:119-131`）并非不可达**：Dispatcher 在写 `delivery = 'sending'` 后、`sendResult` 前崩溃，重启时 `recoverRuns`/`endSession`/`closeHanded` 不改 `delivery`，随后 `recoverAfterRestart` 会走到第 125 行把 `sending` 改 `unknown`（在极窄窗口下甚至会走到第 127-130 行写 `waiting` 的 `input_unknown`，因 `replayGraceMs: 0` 随即放行）。spec「不删，留给以后清理」的决定安全，但不要把 `recoverAfterRestart` 误标成死代码。
2. **核实 `verification-steps.md` 引用**：步骤 1–19（含 14 回答提问、15 审阅/发回/执行 plan、16 plan 待审阅重启 Dispatcher、17 提问强杀 Dispatcher、18 工作强杀 Server）以及「worktree 合并」「排队与自动合并」「回合结束后的后台任务」「压缩上下文」「空闲释放」「Coordinator 的会话（设备上，第 5 期）」节号与标题全部吻合。
3. **核实凭证、Claude 代理与暂停（任务重点 6）**：
   - **`claudeProxy`**：无绕过。新旧两条路共用同一个 `SdkDriver` 实例，`claudeEnvironment` 在构造、`--settings`、`spawnClaude` 三层强制应用，`NO_PROXY` 仅放行通过 `assertMcpServers` 白名单的 MCP 主机，`env` 键受 `^VIBENCH_[A-Z_]+$` 限制。
   - **`ClaudeGuard`**：无绕过。设备侧在 `gates.ts`、`local-runner.ts:138,157,179`、`sdk-driver.ts:226,351,409,491,794`、`agents/claude/process.ts:10,14` 多层把关，`guard.onHalt` 同时停两边 manager。（A7 给 `LocalRunner` 加 `compact` 时建议同样显式调 `guard.assertAllowed()`。）
   - **`VIBENCH_DEVICE_HOME`**：已核实 `LocalRunner.start`（`local-runner.ts:147`）已调用 `sessionEnvironment`，不会漏注入。
   - **凭据外泄**：存在 B2 第 4 点缺口，需在修订稿补上遮罩要求。
4. **核实 live 库规模**：只读实查与 spec「开工前要核对」第 11 项完全一致（会话 321 条含 side 167、条目 19,260 条、事件 124,711 条、最大会话 8,240,466 B / 455 条、pending 请求 6 条含 detached 4 条、unknown 输入 3 条、usageLimit 0 条、55 条带版本 plan 条目全部按 `(sessionId, requestId)` 精确对上版本、所有 `session_items.id > 0`、698 条带 `sessionItemId` 的活动全部有非空 `sessionId`）。

---

## 第二轮（复核提交 `936ce200`）

复核方式：直接对照 `issue-on-sessions.md` 现文（`936ce200`）和产品源码逐条核实 B1–B10，并重点审查修订新增/改写的四块设计（I18 `retryStart` 替代 `sessions.restart`、`as_adopt_parts` 暂存与收回、`compacting.reply` 方案、I31 删除会话 `forget`）。**结论：不通过**，第一轮绝大多数问题已高质量堵上，但修订本身引入 **4 条新阻断（R2-B1 到 R2-B4）**。

### 一、第一轮 B1–B10 复核结果

| 第一轮编号 | 复核结果 | 核对依据（对着 spec 现文与源码） |
|---|---|---|
| **B1**（6B 外键与双键） | **已堵上** | 6B 迁移（L498、B3 L957）已提前去掉 `issue_activities.sessionItemId -> session_items.id` 外键；L506 与 B3 验（L971）已覆盖 `activities.ts:50, 79` 和 `removal.ts:72, 94` 的 `(sessionId, sessionItemId)` 双键匹配。 |
| **B2**（`as_secrets` 与遮罩） | **部分闭环** | `as_secrets.credential` 经核对 `proxy.ts:1108` 确实对每条会话都算，可保持 `NOT NULL`（L482）；`sessions.adopt` 最后一帧顶层已带两种凭据（L359、L582）；`Dispatcher.onInvalid` 与 `LocalRunner` 遮罩及测试已写进 L682、A5（L944）。遗留缺口转入 **R2-B1**（去 `restart` 的替代方案）与 **R2-B2**（`adopt` 的 `already` 分支漏写 `as_secrets`）。 |
| **B3**（`adopt` 四处死锁） | **旧点已堵上，引入新阻断** | `as_adopt_parts` 暂存+最后一帧单事务先会话后条目（L361-363、L483）、`adopt:<adoptId>:<part>`（L359、L582）、`onSynced` 豁免与 `confirm()` 补分支（L368-369）、`as_replica_sync.adoptable` 去业务名（L355、L489）、`legacy` 答 `unknown: true`（L491、L824）全部落地。但新写的 `adopt_incomplete` 重排、`already` 和收回机制存在 3 处新缺陷，见 **R2-B2**。 |
| **B4**（`session.send` 剥 `images`） | **已堵上** | 协议 28 给 `session.send` 加可选 `images`（L588），A7 补 `SessionManager.send` 透传和 `sessions-real image`（L681、L947），B9 走带图首消息（L981）。 |
| **B5**（压缩四点） | **旧点已堵上，引入新阻断** | `compact(tx, id, reply?)`（L282、L577）、`sessions.withdraw` / `withdrawReply`（L285、L578）、压缩中掉线 `wasWorking = false`（L286）均已补齐。但把待发回复改存 `compacting.reply` 后与 `proxy.ts` 和 `wait.ts` 冲突，见 **R2-B3**。 |
| **B6**（删除会话） | **未真正闭环（见 R2-B4）** | `forget` 已清理 5 张代理表并补齐 `removal-references.ts`、`verification-remove.ts`、`removed_plan_requests`（L179、L733），但设备侧依赖 D25 触发 `detached` 在正常删除路径下永远不会触发，见 **R2-B4**。 |
| **B7**（plan 与 `backgroundPending`） | **已堵上** | I32（设备只数进程手里的原生请求，L180、L256）、I33（`removed_plan_requests`，L181、L499）、`addRequest` 写 `request` 事件补填 `sessionItemId`（L269、L712）、`backgroundPending` 搬进包（L293、A4a L942）全部闭环。 |
| **B8**（HTTP 与 6C 迁移） | **已堵上** | `SendMessageResult` 新增带 `session` 的 `{ item: null, pending: true, inputId, session }`（L632）；`pausedBy` 从 `Session` 表移除（L645）；`as_sessions` 补 `observed_model`（L479）；6C 迁移表照 live 实况补齐 `released`/`lastEnd.wasWorking`/`error`/只读会话按 `source` 分 `report` 138 与 `summary` 29（L523-544，注：第一轮报告里把列 `summarySideSessionId` 对应的 92 条误说成了 summary 会话，经查该列实际存的是 `reporterSessionId`，Fable 核对的 138/29 准确）。 |
| **B9**（A2 范围与 `as_item_seq`） | **已堵上** | A2 冻结窗口补齐 5 个文件并列出全部 7 处读写与 2 处直接 insert（L922、L936-939）；`as_item_seq` 放核心表 `packages/sessions/src/schema.ts`（L476，经核 `apps/server/drizzle.config.ts:6` 只引 `remote/schema.ts`，不会漏进 Server 迁移）。`restart`/`dead` 取消后的新问题见 **R2-B1**。 |
| **B10**（6A 子设备回滚） | **已堵上** | 「6A 的回滚」（L896-904）已逐台列出主设备与自动降级子设备的 5 步恢复顺序并写入 A8 演练（L948）。 |

*(第一轮 S1–S5 也已全部采纳：I34 `as_replica_sync.policy`、各接口时限表、漏列文件清单、34 步拆分与 70–85 任务重估、C0 量 `VACUUM` 耗时。)*

---

### 二、第二轮新阻断发现

#### R2-B1：去掉 `sessions.restart` 改用 `launch.retryStart: true` 打坏了「已有 `agentSessionId` 的 `error` / `usage_limited` Issue 重试」

- **位置**：I18（L166）、「问题 2：启动」（L332-333）、「开工前要核对」第 18 项（L882）。
- **代码事实**：
  - 现有产品允许对**任何** `error` 或 `usage_limited` 状态的 Issue 执行重试（`POST /api/issues/:id/start`），包括主会话**已经启动过、已有 `agentSessionId`、甚至进程仍在运行**的情形（例如回合出错、命中额度上限后点重试）：
    - `apps/web/src/lib/session-state.ts:100-103, 136`：`retry: usable && main && (issue.status === 'error' || issue.status === 'usage_limited')`（注释明写「can always be retried; the server stops a live process first」）；
    - `apps/server/src/domain/sessions/service.ts:1025, 1110-1113`：先停旧进程再调 `prepareStart`；
    - `apps/server/src/domain/sessions/launch.ts:118-123`：`prepareStart` 显式清空 **`agentSessionId: null, startedAt: null, contextUsage: null`**，以全新 Agent 会话（`resumed: false`）重发第一条消息和 `promptImages`；
    - 现有测试 `apps/server/test/usage-limit.test.ts:155-169`（`A11: retry ends wait`）直接覆盖对已跑过且命中额度的会话点重试。
- **按修订稿 I18 会发生什么**：
  - 修订稿去掉了 `sessions.restart`，假设重试只发生在「启动失败、还没有 `agentSessionId`」时（L166、L333），靠对同一条会话直接 `sessions.send` 带起来。
  - 一旦用户对已有 `agentSessionId` 的 `error` 或 `usage_limited` Issue 点重试：
    1. 设备库里 `as_sessions.agentSessionId` 非空，若首条消息带图片，`sessions.send` 按 L332（「只在这条会话还没有 Agent 会话 ID 时收，别的输入带了就拒绝」）**直接报错拒绝**；
    2. `packages/sessions/src/recovery.ts:116-140` 的 `kept()` 返回真，将 `startKind` 设为 `'resume'`——**恢复旧的出错/满额 Agent 会话**，而不是从头开新会话；
    3. `packages/sessions/src/ingest.ts:57` 见 `row.startedAt !== null` 将 `session_started` 记为 `resumed: true`，`contextUsage` 也不清零。
  - 另有两处连带细节：(a) 即使 `agentSessionId === null`，`packages/sessions/src/lane.ts:110-118`（`no_server_url`）在递增 `runSeq` 之前就调 `failStart`（`dedupeKey: run:0`），在 `retryStart: true` 下若连续两次 `no_server_url` 会撞去重键吞掉第二次 `start_failed`；(b) L333 写 `startKind: 'first'`，实际 `recovery.ts:140` 写的是 `'fresh'`。
- **建议改法**：保留 `launch.retryStart: true`（维持 `dead` 只升不降、彻底避开 `dropDeadSecrets` 的好处），同时提供一个**不动 `dead`** 的全新启动标记——例如给 `sessions.send` 加可选字段 `fresh?: true`（在已结束且非 `dead` 会话上，清空 `agentSessionId`、`transcriptPath`、`startedAt`、`contextUsage`，强制本次启动走 `startKind: 'fresh'` 且放行 `images`），不增新命令也不破坏 `dead` 单调性；同时把 `lane.ts:110-118` 挪到递增 `runSeq` 之后。

---

#### R2-B2：新写的 `sessions.adopt` 暂存与收回机制有三处竞态/死锁

- **位置**：「问题 3」（L356-374）、「表 2」（L789）、A6a/A6b 验（L945-946）。
- **三处具体缺陷**：
  1. **`adopt_incomplete` 重排的新命令排在已有 `send` 后面，触发逆序失败**：
     - spec L362：「缺帧就拒绝（`adopt_incomplete`），代理整批换一个 `adoptId` 重排。」
     - 查 `packages/sessions/src/remote/proxy.ts:237, 487`：`commandsOf` 严格按自增 `as_commands.id` 升序取队首。由于 I16 排下发时，紧随其后的 `send`/`answer`/`compact`/`add_request` 在同一个事务里已经拿到了较小的 `as_commands.id`；若 `adopt` 失败后新插 `adopt:<adoptId2>:*`，它们的 `id` **大于**那条 `send`！下一次 `pump()` 会先发 `send` → 设备返回 `session_not_found` → 代理走收回直接把用户命令失败掉。
  2. **`already` 分支「什么都不写」会漏掉被 `detach` 删掉的 `as_secrets`**：
     - spec I31（L179、L826）规定「会话被标 detached 时立刻删凭据」，同时 L362 写最后一帧若「设备上已经有这条会话就什么都不写，答复 `already`」。
     - 若某条会话此前因 `origin: 'legacy'` 推帧收到 `unknown: true` 被设备 `detach`（从而删了 `as_secrets`），之后 Server 排 `adopt` 下发时：`device/sync.ts:821` 会把 `detached` 翻回 `false`，但 `adopt` 命中 `already` 什么都不写——**`as_secrets` 仍是空的**，会话恢复启动时缺 `VIBENCH_SESSION_AUTH` / `credential`！
  3. **收回机制沿用 `markLost` 的两处硬伤：二次丢库吞事件 + 安静会话误报 `resume_needed`**：
     - 查 `packages/sessions/src/remote/proxy.ts:640, 648`：`markLost` 写事件的去重键硬编码为 `'lost:ended'` 和 `'lost:recovery_failed'`，写入用 `.onConflictDoNothing()`（`proxy.ts:312`）。按 A6b 验（L946「设备库连丢两次也一样」），第二次换 `storeId` 收回同一条运行中会话时，**`ended` 和 `recovery_failed` 会因撞死 `proxy:lost:ended` / `proxy:lost:recovery_failed` 被静默吞掉**。
     - 查 `proxy.ts:1274-1278`：`onHello` 换 `storeId` 遍历该设备**全部** `origin === 'device'` 的会话（包括几百条早就 `status = 'ended'`、空闲暂停或历史结束的会话）。若按 L373-374 全部写 `recovery_failed`，会给所有安静暂停的主会话误升 `resume_needed` 关注并覆盖 `issues.errorText`。
- **建议改法**：
  1. 代理 `pump()` 优先发送该会话未完成的 `adopt` 命令（先挑 `kind = 'adopt'`，没有再按 `id` 取队首），确保重排的 `adopt` 永远在等待中的 `send`/`answer` 之前发出。
  2. `sessions.adopt` 最后一帧命中 `already` 时仍须 upsert `as_secrets` 并清理该会话的 `as_adopt_parts`。
  3. 收回时：事件去重键带上新 `storeId` 或轮次（如 `lost:<storeId>:ended`）；**仅当**会话原本 `status !== 'ended' || recovering !== null || usage !== null || 有 pending/sent 命令` 时写 `ended`/`recovery_failed`，原本已结束且安静的会话静默收回到 `origin: 'legacy'` 并归零同步水位。

---

#### R2-B3：压缩待发回复改存 `compacting.reply` 后，与代理的 `notShown` / `pendingInputs` / `confirm()` / `settleWithin` 全部冲突

- **位置**：「问题 2：压缩」（L283-285）、「数据变动」6A（L478）、HTTP 6B（L632）、各接口时限表（L740）。
- **代码事实**：修订稿把压缩期间的待发回复从「隐藏条目」改为「存在会话行的 `compacting.reply` 上，不是一条条目」（L283，避开了条目编号排在压缩条目之前的顺序问题），但压缩期间用户发普通消息依然走 `sessions.send`（`as_commands.kind = 'send'`）。查 `packages/sessions/src/remote/proxy.ts`：
  - `notShown`（`proxy.ts:283-296`）：把所有 `kind = 'send'`、`state IN ('pending', 'sent', 'done')` 且 **`as_replica_items` 中查不到对应 `inputUuid`** 的命令都当作「尚未出现在副本里的输入」；
  - `stateOf`（`proxy.ts:1041-1047`）：只要 `notShown` 非空就强置 `state.working = true`；
  - `confirm()`（`proxy.ts:695-702`）：对账后核对所有 `state = 'done'` 且 `confirmed = false` 的 `send`，只要 `as_replica_items` 里没有对应 `inputUuid` 就改标 `state = 'failed'` 并写 `input_failed (lost_on_device)` 事件！
- **后果**：压缩期间调用 `POST /api/sessions/:id/messages` 发消息被设备存入 `compacting.reply`（不写 `as_items`）后：
  1. **接口必干等 30 秒超时**：L740 规定发消息的 `settleWithin` 等「这条输入的条目出现」，压缩期间条目不会出现，请求必等到时限返回 `{ pending: true }` 而非立即返回 `{ item: null, held: true, session }`；
  2. **时间线与输入框上方双重显示**：`pendingInputs` 按 `notShown` 在时间线末尾多画出一条「发送中，等设备回来」，同时输入框上方显示压缩待发回复；
  3. **撤回后永久卡死并在重连时误报丢失**：用户调 `sessions.withdraw` 撤回该回复后，这个 `inputId` **永远不会**出现在 `as_replica_items` 里——`notShown` 永久包含它（时间线末尾永久挂着已撤回的消息、`state.working` 永久为真），下次重连 `confirm()` 还会触发一条假的 `input_failed (lost_on_device)`！压缩失败写 `failedReply` 若未沿用原 `inputUuid` 也会触发同一故障。
- **建议改法**：设备执行 `sessions.send` 将输入暂存进 `compacting.reply` 时，答复返回 `{ held: true }`；代理收到 `{ held: true }`（或在副本 `compacting.reply.inputId` 见到该 `inputId`）时，立刻将该 `send` 命令标记为 `confirmed: true` 并排除出 `notShown` / `pendingInputs`；`wait.ts` 见 `compacting.reply?.inputId === inputId` 立即返回 `{ item: null, held: true, session }`；压缩失败写 `failedReply` 时带上原 `reply.inputId`。

---

#### R2-B4：正常删除会话「先停等结束，再 `forget`」时，设备侧 D25 永远不会触发，I31 清理链路与 B5/B9 验收必败

- **位置**：I31（L179）、「逻辑变动」6B 删除会话（L733）、B5 验（L974）、B9 走查（L981）。
- **代码事实**：
  - spec L733：「删除会话：先停并等它结束（设备不在线就不等），然后一个事务里删业务行、`removed_plan_requests` 里它的行，并调代理的 `forget`（I31）。」
  - spec I31（L179）：「设备上的那一份照 D25 处理：Server 不认它，设备把它标 detached 并停掉进程；detached 的会话凭据立刻删，结束满 30 天后整条删掉。」
  - **但查 `packages/sessions/src/device/sync.ts:686-695`（`hello()`）**：
    ```ts
    const sync = rows
      .filter((row) =>
        row.status !== 'ended' ||
        row.recovering !== null ||
        row.usage !== null ||
        row.changeSeq > row.ackedSeq ||
        eventful.has(row.id),
      )
    ```
- **推演**：正常删除一条空闲或已结束会话时，Server 先 `stop` 并等到副本显示 `status === 'ended'`——此时设备上该会话已经 `status === 'ended'`、`recovering === null`、`usage === null`、`changeSeq === ackedSeq` 且所有 outbox 事件已消费。随后 Server 调 `forget` 删掉代理里所有行。**从此设备既不会再为它推任何帧，重连时的 `hello()` 也不会再列它**！Server 永远没有机会给它回 `unknown: true` 或 `known: false`。
- **后果**：正常删除的会话在设备上**永远不会被标 `detached`**、`as_secrets` **永远不会删**、`as_sessions`/`as_items` **满 30 天也不会整条删**（与 I31 否决「设备上的行永远留着」直接矛盾），且 **B5 的验（L974「删除会话之后代理里没有它的行、设备上的那条被标 detached」）和 B9 的真实核对（L981「删除一条会话后在设备库里核对」）在正常路径下必失败**。
- **建议改法**：在协议 28 增加轻量通知/命令（例如 `sessions.forget`，或在 `sessions.stop` 带可选 `forget: true`）：在线删除时由设备当场 `detach`（立刻删 `as_secrets`，记 30 天后整条删），并留 D25 给离线删除的运行中会话兜底；对「设备离线时删除的已结束会话」明确说明凭据因 Server 已删 `sessions` 行而失效（`agent-access.ts:47`），设备侧不做强保证或靠定期全量对账清理。

---

### 三、第二轮次要备注

- **`beforeAdopt` 与 I34**：`beforeAdopt(tx, sessionId)` 填好 `as_replica_sessions` 的 `policy` 时，同事务同步更新 `as_replica_sync.policy`，避免下发回推后被 I34 误判不一致多发一次 `configure`。
- **「开工前要核对」第 12 项（L876）**：第一轮已核实 `apps/cli/src/admin/services.ts:107-110` 的 `stopAll` 确实是先停 Dispatcher 再停 Server，可直接标已核实。

---

## 第三轮（复核提交 `829235e3`）

复核范围：仅核对第二轮 **R2-B1 到 R2-B4** 是否真正堵上，以及本轮重写的部分——I18（`launch.retryStart: true`、`send` 带 `fresh: true`）、R2-B2 的单行 `adopt`/`already`/收回、待发回复的 `held`、I31（`sessions.forget`）——是否引入新阻断（直接对着 `issue-on-sessions.md` 现文与源码逐行核对，不扩到前两轮已确认过的部分）。**结论：不通过**，R2-B4 已彻底闭环，R2-B1/R2-B2/R2-B3 主体已解决，但本轮改写与现有源码仍存在 **3 条具体阻断（R3-B1 到 R3-B3）**，均为定向补丁级问题，无需推倒重来。

### 一、第二轮 R2-B1 到 R2-B4 复核结果

| 第二轮编号 | 复核结果 | 核对依据（对着 spec 现文与源码） |
|---|---|---|
| **R2-B1**（I18 重试已有 `agentSessionId`、多处 `dead`、失败事件去重键） | **主体已堵上，引入新阻断（R3-B2、R3-B3）** | 经 `grep -rn "dead" packages/sessions/src/` 核实，全包写 `dead: true` 的位置恰为 `end.ts:106`、`recovery.ts:242`、`proxy.ts:589/593`（`refuse`）、`proxy.ts:607/665`（`markLost`）四处，spec L340、L387、L391 已全部覆盖；`send` 加 `fresh: true` 并放行图片（L339、L341）；连续失败去重键碰撞已写入 L342、A5（L969）、核对项 21（L907）。但 `fresh: true` 的清空列表漏了 `endReason`/`lastEnd` 与 `usage`（见 **R3-B2**），且 `open` 被拒收回后撞上 `proxy.ts:1154`（见 **R3-B3**）。 |
| **R2-B2**（`adopt` 暂存、重排顺序、`already` 补凭据、收回去重与安静会话） | **旧点全部堵上，引入 1 处新阻断（R3-B3）** | `as_commands` 改为单行 `adopt:<adoptId>`、发时按 ≤4 MiB 分帧、`adopt_incomplete` 改回 `pending` 保留原编号排在 `send` 前且不被 `clearOld` 误删（L368-369、L375）；`already` 分支补写 `as_secrets`、清暂存、取消 `detached` 并排整条重推（L374）；`as_adopt_parts.at` 与 `as_sync.detached_at` 补齐（L500-501）；收回分安静与其余并用 `lost:<reclaims>:*`（L387-389）；`beforeAdopt` 同步写 `as_replica_sync.policy`（L366）。但收回不标 `dead` 后与 `proxy.ts:986, 712, 547, 604` 叠加触发 `stop` 死循环，见 **R3-B3**。 |
| **R2-B3**（压缩待发回复 `held` 与代理交互） | **未闭环（见 R3-B1）** | 设备答复 `{ held: true }`、代理标 `confirmed` 并从 `notShown` 排除、`inputOf` 答 `held`、`failedReply` 沿用 `reply.inputId` 方向正确（L284-291），但假设「标了 `confirmed` 在回退/整条重推时就不会被重检」与 `proxy.ts:907-924` 直接矛盾，且 `as_commands` 未加 `held` 标记，见 **R3-B1**。 |
| **R2-B4**（I31 删除会话 `sessions.forget`） | **已堵上** | `forget(tx, sessionId)` 删光代理表后在 `as_commands` 留一条 `sessions.forget`，在线即发、离线等重连、答复后删己（L179、L635、L698）；设备执行停进程、标 `detached` 并记 `detached_at`、立刻删 `as_secrets` 和 `as_adopt_parts`、会话不在也答成功，30 天后 `cleanUp` 整条删除（L179、L501、L695、L811）。核过 `proxy.ts:485-558`（含 `inFlight` 竞态）与 `device/sync.ts:364-368, 816-825`，无阻断缺陷；另有 3 条小实现备注见下文第三节。 |

---

### 二、第三轮阻断发现

#### R3-B1（R2-B3 未闭环）：`onReplica` 的 `frame.full` 会重置所有 `done` `send` 的 `confirmed = false`，对 `held` / 已撤回的待发回复误报 `input_failed (lost_on_device)`

- **位置**：「问题 2：压缩」（L284-289）、「数据变动」6A Server（L506-509）、「表 3」（L838）、A6b 验（L973）。
- **spec 前提与代码矛盾**：
  - spec L285-289 写：代理收到 `{ held: true }` 就把该 `send` 命令标成 `confirmed`，据此声称「`confirm()` 只看没确认的，所以不会把它报成『设备把输入弄丢了』」「设备的会话库回退过、待发回复跟着没了的情形不补发（**已确认的命令不再重排**）」。同时 L838 明确规定 Server 回退后的整条重推「只重置 `send`、`open` 和这次新加的……」，且 L506-509 未给 `as_commands` 加任何列。
  - **但查 `packages/sessions/src/remote/proxy.ts:907-924`**：
    ```ts
    if (frame.full) {
      tx.update(asCommands)
        .set({ confirmed: false })
        .where(
          and(
            eq(asCommands.sessionId, sessionId),
            eq(asCommands.state, 'done'),
            frame.rolledBack ? undefined : inArray(asCommands.kind, ['open', 'send']),
          ),
        )
        .run();
      confirm(tx, sessionId, now);
    }
    ```
  - 无论 `frame.rolledBack` 为真（设备库回退）还是为假（Server 库回退、`stale` 或 `adopt` `already` 触发的整条重推），**都会无条件把所有 `state = 'done'`、`kind = 'send'` 的命令重置成 `confirmed = false`，并当场调用 `confirm()`**（`proxy.ts:695-703`）。
- **后果**：
  1. **设备库回退（恰是 L289 明确提到的场景）**：`held` 命令被翻回 `confirmed = false` → `confirm()` 见 `!replicaItemOf` → 改标 `failed` 并写出 `input_failed (lost_on_device)` 事件，与 L289 和故障测试断言直接冲突。
  2. **撤回之后发生任何整条重推**（如之后 Server 回退或 `adopt` `already`）：已撤回的回复永远不会在 `as_replica_items` 里出现，整条重推会把它重新翻出并误报 `input_failed (lost_on_device)`。
  3. **压缩仍在进行中发生 `frame.full`**：回复还好端端存在设备的 `compacting.reply` 上，`proxy.ts:923` 却会因 `!replicaItemOf` 把它提前标成 `failed (lost_on_device)`。
  4. **`inputOf` 无法区分已撤回**：`as_commands` 没有列记录这条 `send` 是 `held`。如果 `inputOf`（`proxy.ts:1061-1076`）仅靠 `state === 'done' && confirmed && !replicaItemOf` 返回 `held`，撤回后 `inputOf` 会**永远**继续返回 `held`；如果改查副本 `row.compacting?.reply?.inputId`，则在 `{ held: true }` 答复到达、副本帧尚未到达的窗口里还读不到。
- **建议改法**：
  1. 给 `as_commands` 加一列标记（如 `held` 布尔列，或 `result` JSON 列），收到 `{ held: true }` 时同时记 `held = true, confirmed = true`。
  2. `onReplica`（`proxy.ts:913-922`）在 `frame.full` 重置 `confirmed = false` 时跳过 `held = true` 的命令（或在 `confirm()` 里跳过 `held = true` 的 `send`），保证上述三种情形下都不误报 `lost_on_device`。
  3. 明确 `inputOf` 返回 `held` 的口径（例如命令 `held = true` 且未在副本出现且会话 `compacting` 非空，或 `POST /messages` 的 `wait.ts` 查命令的 `held` 标记即可立返、撤回后 `inputOf` 回到未持有）。

---

#### R3-B2（I18 `fresh: true` 新引入）：`send(..., { fresh: true })` 漏清 `endReason`/`lastEnd` 与 `usage`，导致重试发 `recovered` 而超时、且等额度会话结束后的重试不结束等待

- **位置**：「问题 2：启动」（L341）、「接口变动」HTTP 6B（L672）、「逻辑变动」6B 重试（L754）与时限表（L760）、B5/B6 验（L1002）。
- **代码事实与后果（两处均直接违背现有代码和验收用例）**：
  1. **前一次因 `lost` / `halted` 结束的会话重试时，发出 `recovered` 而非 `started`**：
     - spec L341 规定 `fresh: true` 在收下输入的事务里「清掉 `agentSessionId`、`transcriptPath`、`startedAt`、`contextUsage`，然后照普通输入处理：它让会话回来」。
     - 查 `packages/sessions/src/recovery.ts:158-163`（`claim()`）：
       ```ts
       recover: {
         runSeq: row.runSeq,
         lostTasks,
         report: row.endReason === 'lost' || row.endReason === 'halted',
         own,
       },
       ```
     - 查 `packages/sessions/src/ingest.ts:283-299`（`started()`）：
       ```ts
       if (recover?.report)
         writeEvent(tx, current, 'recovered', `run:${current.runSeq}`, ...);
       else
         writeEvent(tx, current, 'started', `run:${current.runSeq}`, ...);
       ```
     - 若一个 `error` 或 `usage_limited` 的 Issue 在用户点重试前，其主会话曾因 Dispatcher 重启或 Claude 暂停以 `endReason = 'lost' | 'halted'` 结束：重试（L754）因进程已不在而不调 `stop`，直接调 `send(..., { fresh: true })`；`row.endReason` 仍是 `'lost'`/`'halted'` → `claim()` 置 `recover.report = true` → 新进程启动后发出的事件是 **`recovered`** 而非 **`started`**！
     - 后果：重试接口按 L760 等 `started` 会**干等 30 秒超时**；`events.ts` 走 `recovered` 分支（L736）记成「恢复」活动且**跳过 `started` 的主分支重新占用**（L726）。
  2. **等额度（`usage_limited`）且进程已结束的会话点重试，`usage` 不清空、`rearms` 串进新会话**：
     - 查 `packages/sessions/src/input.ts:49-52`：
       ```ts
       const patch: Partial<SessionRow> = {
         ...(row.usage?.phase === 'waiting' ? { usage: { ...row.usage, phase: 'continuing' as const } } : {}),
         ...(row.status === 'ended' ? markRecovering(row, now) : {}),
       };
       ```
     - 当 `usage_limited` 的主会话在数小时等待中已被空闲释放（`endReason = 'released'`）或因重启结束（`endReason = 'lost'`）时，点重试按 L754 不经过 `stop`（只有 `stop` 在 `end.ts:70` 会清 `usage: null`）。`send(..., { fresh: true })` 按 L341 未清 `usage`，`input.ts:50` 反把 `usage` 改成 `{ ...row.usage, phase: 'continuing' }`！
     - 查 `apps/server/src/domain/views.ts:166, 172` 与 spec L672（`Session.usageLimit` 取自副本 `usage`）：`phase: 'continuing'` 时 `usageLimit` **仍非空**，直接打坏 `usage-limit.test.ts:155-169`（`A11: retry ends wait`，L1002 点名对照的测试）在会话已结束场景下的断言；且 `packages/sessions/src/quota.ts:34`（`rearms = previous?.phase === 'continuing' ? previous.rearms + 1 : 0`）会把旧会话的 `rearms` 带进全新的重试会话，提前触发 `rearm_cap`。
- **建议改法**：在 L341 明确 `send(..., { fresh: true })` 在同一事务里除清 `agentSessionId`、`transcriptPath`、`startedAt`、`contextUsage` 外，**同时清 `usage: null`、`endReason: null`、`error: null`、`endedAt: null`、`lastEnd: null`、`recoveryFailed: null`、`backgroundStop: null`**（`input.ts:50` 在 `fresh: true` 时直接写 `usage: null` 而不转 `continuing`）。这样 `recovery.ts:161` 必然 `report: false`、`lostTasks: 0`、发 `started`，且无论重试前进程是否在运行，额度等待与 `rearms` 均彻底清零（与旧 `launch.ts:89, 118-128` 完全一致）。

---

#### R3-B3（I18 `open` 被拒收回 + R2-B2 收回不标 `dead` 与 `proxy.ts` 两处旧前提冲突）：会话永远停不掉 + 对账重排 `stop` 触发无退避死循环

- **位置**：「问题 3」第 7 条（L387-391）、「逻辑变动」6A 代理（L698）、A6b 验（L972）。
- **代码事实（`packages/sessions/src/remote/proxy.ts` 有两处前提依赖「`open` 失败或 `markLost` 必置 `dead = true` / `lost = true`」，在新设计下均被击穿）**：
  1. **`open` 被拒收回 → 重试下发跑起后，`stop()` 永久失效（`proxy.ts:1154`）**：
     - spec L391 规定：`adoptable` 会话的 `open` 被设备拒绝时，只收回成 `origin = 'legacy'`（不标 `dead`/`lost`），之后重试经 `adopt` + `send({ fresh: true })` 在设备上运行起来（`origin = 'device'`）。
     - 但 `as_commands` 里仍留着原来失败的那条 `open` 行（`key = sessionId, state = 'failed'`）。查 `packages/sessions/src/remote/proxy.ts:1148-1155`：
       ```ts
       stop(tx, sessionId) {
         existing(tx, sessionId);
         const sync = syncRow(tx, sessionId);
         if (!knows(sync)) return;
         // Its open was refused: it never was on the device either.
         if (commandOf(tx, sessionId, sessionId)?.state === 'failed') return;
       ```
     - 当这条重试成功的会话正在设备上运行时，调用 `stop()`（结束 Issue、执行 plan、合并、再次重试）会命中第 1154 行**静默返回、永不发 `sessions.stop`**，所有「先停再开」流程干等 120 秒全部失败。
  2. **收回不标 `dead` 后，`onSynced` → `confirm()` 重排 `stop` 触发无延迟死循环（`proxy.ts:986, 712, 547-557, 604`）**：
     - 场景：某 `adoptable` 会话刚发出 `stop` 并收到设备答复（`as_commands` 中 `state = 'done', confirmed = false`），设备库在推回 `stopRequested = true` 前丢失并换了新 `storeId` 重连。
     - 逐行推演：
       1. `onHello`（`proxy.ts:1276`）调 `markLost` 收回该会话：`origin = 'legacy'`，**`row.dead` 仍为 `false`**；
       2. `onSynced`（`proxy.ts:986`）遍历该设备的**全部** `sessionsOn(tx, deviceId)`（**不过滤 `knows(sync)`**），对该 `origin = 'legacy'` 会话调 `confirm()`；
       3. `confirm()`（`proxy.ts:710-716`）的 `case 'stop'` 判 `command.id === lastWord(tx, sessionId)?.id && row && !row.dead && !row.stopRequested`——第 5 期靠 `markLost` 写的 `row.dead = true` 拦住，现在 `!row.dead` 为真，于是**为这条 `origin = 'legacy'`（设备上不存在）的会话新插一条 `sessions.stop` 进 `as_commands`**！
       4. `pump()` 发出 `sessions.stop` → 设备回 `session_not_found` → `answered`（`proxy.ts:547-551`）调 `markLost` 后直接 `return`（**不标该命令 `failed`**）→ `markLost`（`proxy.ts:604`）见 `sync.origin === 'legacy'` 直接 `return`（命令仍停在 `state = 'sent'`）→ `answered` 第 557 行立刻重调 `pump()`（`inFlight` 已在第 518 行删掉且无 `retries` 退避）→ **瞬间打满的无限死循环**！A6b 的 `VIBENCH_PROXY_SEEDS=60` 故障测试必然命中。
- **建议改法**：
  1. 在 L698 / A6b 明确删掉 `proxy.ts:1154` 的 `commandOf(tx, sessionId, sessionId)?.state === 'failed'` 守卫（不可下发的会话已被 `lost = true` → `!knows(sync)` 拦住；可下发的会话收回时已被 `origin = 'legacy'` → `!knows(sync)` 拦住，再次下发后必须允许 `stop`）。
  2. 在 L387-391 / L698 明确：`onSynced` 只对 `knows(sync)` 的会话跑 `confirm()`，或在 `confirm()` 开头 / `case 'stop'` 要求 `knows(sync)`（且 `markLost` 收回时同时把已完成的未确认 `stop` 标成 `confirmed = true`，不重排；此外 `answered` 在 `session_not_found` 后若 `command` 仍为 `sent` 须兜底标 `failed`，杜绝任何路径下的 `pump` 死循环）。

---

### 三、第三轮非阻断实现备注（不阻断通过，供 A6a/A6b 参考）

1. **`proxy.ts:989-992`（`onSynced`）泵 `sessions.forget`**：`onSynced` 目前只遍历 `sessionsOn(db, deviceId)`（查 `as_replica_sync`），离线时留下的 `sessions.forget` 没有 `as_replica_sync` 行，要等到下一轮 `tick()`（1 秒，若此前触发过退避最长 30 秒）才发出；在 `onSynced` 同时扫一次该设备在 `as_commands` 里 `pending`/`sent` 的会话清 `retries` 并 `pump`，重连即可立刻送出。
2. **`device/sync.ts:823`（`execute`）写 `as_applied`**：对设备上不存在的会话执行 `sessions.forget` 时，`as_applied` 会留下一条没有对应 `as_sessions`/`as_sync` 行的孤儿记录（不会被 `cleanUp` 扫到）；`sessions.forget` 本身天然幂等，可不写 `as_applied`（或 `cleanUp` 按 `at` 清满 30 天的 `as_applied`）。
3. **`device/sync.ts:821` 与 `cleanUp` 删表**：`execute` 取消 `detached` 时顺手清 `detached_at = null`；`cleanUp` 整条删除满 30 天的 `detached` 会话时，注意 `as_outbox_uid` 主键是 `outbox_id`（无 `session_id` 列，`device/schema.ts:36-39`），需先按子查询删 `as_outbox_uid` 再删 `as_outbox`。

---

## 第四轮（复核提交 `91ff9dc0`、`052895cf`）

复核范围：按收敛规则（仅数据丢失、崩溃、死循环、凭据外泄、回滚瘫痪算阻断，其余写成建议不挡签收），对着 `issue-on-sessions.md` 现文与产品源码核对：(1) **R3-B1 到 R3-B3** 是否堵上；(2) 待发回复改留 Server（I35，删 `sessions.withdraw`、`send` 的 `held`、`compact` 的 `reply`、`compacting.reply`，设备增 `compacted` 事件）是否引入新阻断；(3) 协议版本顺延到 29、30 有无漏改。**结论：通过（签收）**。

### 一、第三轮 R3-B1 到 R3-B3 复核结果

| 第三轮编号 | 复核结果 | 核对依据（对着 spec 现文与源码） |
|---|---|---|
| **R3-B1**（`held` 与 `proxy.ts:907-924` `frame.full` 冲突） | **已彻底堵上** | 经 I35 把待发回复留在 Server（`sessions.heldReply`），协议与会话包删除 `sessions.withdraw`、`send` 的 `held`、`compact` 的 `reply`、`compacting.reply`；全篇 `grep` 无残留引用。每条 `sessions.send` 恢复与条目 1:1 对应，`proxy.ts:907-924` 不再需要例外（L858）。 |
| **R3-B2**（`send(..., { fresh: true })` 漏清 `endReason`/`lastEnd` 与 `usage`） | **已彻底堵上** | L348-352 明确 `fresh: true` 同事务清空 `agentSessionId`/`transcriptPath`/`startedAt`/`contextUsage`、`endReason`/`endedAt`/`error`/`lastEnd`/`recoveryFailed`/`backgroundStop` 以及 `usage: null`（不走 `input.ts:49-52` 转 `continuing`）。核过 `recovery.ts:67,141,161,244`、`device/sync.ts:560`、`proxy.ts:466`、`reads.ts:100-102`，`status='ended' && endReason=null` 无空指针崩溃；HTTP 状态表已补对应行（L673），A5 验（L998）与核对项 27（L934）已补齐。 |
| **R3-B3**（收回不标 `dead` 撞 `proxy.ts:1154` 与 `onSynced`/`confirm`/`answered` 死循环） | **已彻底堵上** | L399-407 全部落地：(1) 删 `proxy.ts:1154` 的失败 `open` 拦截；(2) `onSynced` 的 `confirm()` 限 `knows(sync)`，收回时当场标已答复未确认的 `stop` 为 `confirmed = true`、并把已答复但副本尚无条目的 `send` 归为非安静并当场记失败；(3) `answered()` 收到 `session_not_found` 后若命令仍为 `sent` 兜底标 `failed`，杜绝无退避 `pump` 死循环。A6b 验与变异清单已覆盖（L1002-1003）。*(第三轮 3 条实现备注亦已收进核对项 28，L935-938。)* |

---

### 二、待发回复改留 Server（I35）核查

- **无阻断问题**（经核无数据丢失、崩溃、死循环、凭据外泄或回滚瘫痪）：
  - `sessions.heldReply` 落在 6B 迁移，6C 删会话状态列时保留（L532、L537），无外键与回滚问题。
  - `compacted` 事件（L279、L288）的 `outcome` 分法与旧模块 `apps/server/src/domain/sessions/ingest.ts:120-133` 一致；正常完成时在 `events.ts` 单个事务内 `consume` + `sessions.send(inputId)` + 清 `heldReply`，重复到达按 `inputId` 幂等；进程丢了走 `ended` 记失败且 `lastEnd.wasWorking = false`；手动结束/停会话照 `lifecycle.ts:99,157` 直接清空；启动扫描兜底漏事件或回退。
  - 副本滞后导致压缩中误发 `send` 到设备时，设备正常排队至压缩结束后送出（L289，且有 Claude 2.1.337 实测），不丢不重。

---

### 三、协议版本顺延（29 / 30）核查

- **全篇无漏改，无阻断**：逐处核对 L77、L101、L103、I27（L175）、L602、L627、核对项 1（L908）、升级与回滚表（L946、L948、L950）、A1（L975）、C3（L1051）、风险（L1095）——6A 均为协议 29、6C 均为协议 30、6A 回滚退回协议 28、6C 回滚退回协议 29，新命令数（七条/七种）与新事件数（四种：`request`、`request_closed`、`input_delivered`、`compacted`）全篇一致。
- L77 与 L1108 提及「协议 27」均明确标注对应提交 `21b4bb42` 现状，经核当前源码 `packages/protocol/src/common.ts:34` 确为 `PROTOCOL_VERSION = 27`（KI-147/148 尚未合入）。

---

### 四、第四轮非阻断建议（供 B1 / B6 实现与测试兜底，不挡签收）

1. **`compact` 命令在时限之后被设备拒绝的通知路径（L296、L298、L785、B6 L1031）**：现有 `packages/sessions/src/remote/proxy.ts:561-575`（`refuse()`）只对 `send` 与 `open` 写 outbox 事件，对 `compact` 被拒仅把 `as_commands.state` 设为 `'failed'` 并触发 `onChange`，不会发 `compacted` 或 `ended`。B6 实现「时限后 `compact` 被拒把 `heldReply` 记失败」时，建议明确经 `onChange`（检查该会话最近一条 `compact` 命令转 `failed`）或给 `compact` 被拒补事件触发，避免在 Server 重启扫描（L301）前一直停留在未失败状态（B6 验收表 L1031 已有对应单测兜底）。
2. **`compacted` 发出 `heldReply` 前的目录检查（L297）**：压缩期间若 worktree 目录被删，`events.ts` 收到 `compacted(completed)` 调 `send` 前建议做一次 `worktrees.requireUsable` 检查，目录不在时将 `heldReply` 标失败而非在事件处理里抛错阻塞后续事件。
3. **B1 步骤描述与 L664 对齐（措辞小修）**：L664 明确「旧路上 `heldReply` 就是 `compaction.reply`，`failed` 恒为空」，而 B1（L1012）仍笼统写「Server 的映射对旧路给空值」；B1 实现时以 L664 为准（仅 `pendingInputs` 对旧路给空数组，`heldReply` 映射旧路的 `compaction.reply`）。



