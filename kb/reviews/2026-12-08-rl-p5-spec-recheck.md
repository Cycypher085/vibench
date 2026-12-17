---
created: 2026-12-08
tags:
  - review
  - runtime-layering
  - sessions
  - protocol
  - dispatcher
---

# 第 5 期 spec 第二轮复核（`sessions-on-device.md`）

复核对象：提交 `0ed359f1` 中的 `kb/plans/2026-12-07-runtime-layering/sessions-on-device.md` 及作者总结 `私有归档·2026-12-08-rl-p5-spec.md`「第二轮」。对照两份原审阅（`2026-12-08-rl-p5-spec-rev.md`、`2026-12-08-rl-p5-spec-rev-f.md`）及当前仓库代码核验；阻断标准沿用 `tasks/rl-p5-spec-rev.md`。

## 协调者摘要（rl-p5-spec-recheck）

- **结论**：**不通过**（3 项阻断 `RB1`–`RB3`，5 项建议 `RS1`–`RS5`）。第二轮质量提升很大：原 10 项阻断中 6 项已彻底闭环（凭证安全、停止幂等、验收走查、等待交接主路径），D23 反过来不构成阻断，验收 2/3/5 改字面的代码依据完全成立；但仍存在 3 处实打实的阻断，均会直接导致实机走查失败、掉电数据损坏/卡死、或步骤 7 发布后断线死循环，须再改一轮后开工。
- `RB1` | 阻断 | `sessions-on-device.md` L38、L107、L328、L490、L788 — `serverHeld` 只认 `required` MCP，漏掉所有普通 Worker（`first-input.ts:42` `required: advisor` 为 `false`），C3 实机必败且会把恢复中的普通 Worker 判死
- `RB2` | 阻断 | L255–270、L589 — 启动顺序（先写 `as_runs`/`attachLocal` 再连 Server 对账）正面击穿 D25 抬下限与回退检测；另有 `R > C` 断线丢 `full`、`done` 先于 `replica` 掉电漏检、`open` 已 `done` 报 `missing` 误跳过三处漏洞
- `RB3` | 阻断 | L605、L635、L653、L713、L717、L735 — 步骤 3 未定义 Server 对新 `sessions.*` 上行帧的兜底处理，步骤 7 发布或回滚到 7–10 时 Dispatcher 发 `sessions.synced` 即被踢断死循环；另步骤 7 改 `PROTOCOL_VERSION` 漏冻结 `packages/protocol` 且与 8/10 并行冲突，步骤 3/4 耦合 `DeclineWords`
- `RS1` | 建议 | L211、L558 — `adoptWait` 对行上已有已报等待不动，在「先 `claude_halted` → 断线 → 代理报 `device_offline(-1)` → 重连仍暂停」时会造成等待 `waitSeq` 脱节
- `RS2` | 建议 | L186、L193、L202 — `sent` 状态的 `send` 后跟 `stop`，若断线回退 `pending` 会排在 `stop` 前面被重送
- `RS3` | 建议 | L165、L278 — D23 反过来本身没问题，但理由写错 `turnCount` 递增时机（实际在 `ingest.ts:371` 回合结束时加 1，后台任务也会在停机期间跨回合）
- `RS4` | 建议 | L219、L546 — D27 叠加排着的 `send` 需同步重算 `working`/`interruptible`；D10 改 `attribute()` 返回值时需保留 `number[]` 给 `ingest.ts:336` 的 `out.updated`
- `RS5` | 建议 | 总 plan `index.md` L211–212、spec L722 — 交给协调者：同步更新总 plan 验收标准第 6 条字面（作者漏提）；步骤 12 体积偏大，派发时可预留拆两步

---

## 一、原两路审阅 10 项阻断处置核查

| 原阻断 | 复核结果 | 说明 |
|---|---|---|
| Neon B1（`held` 放进 `reachable`） | **未闭环 → `RB1`** | 拆出 `serverHeld` 和 `claudeApiReady` 的方向正确，解决了运行中会话卡死与 Key 滞留；但 `serverHeld` 条件漏掉普通 Worker（`required: false`） |
| Neon B2（Claude API 凭据四处缺口） | **已解决** | `onInvalid` 顶层识别 + `sessions.claude_api` 脱敏、`LocalRunner` 查 `claudeAuthReapFailed`、启动回收排最前、gateway 发送前断言 `protectedClaudeApi` 全部落定 |
| Fable B2（凭据请求不核对） | **已解决** | 请求改为按 `sessionId` 要，Server 用设备盖不到的 `as_replica_sync`（D28）核对 `device_id`/`provider`/`lost` 与 `dead`，不过回 `not_allowed` 并记日志 |
| Neon B3（回滚与丢确认三条漏洞） | **未闭环 → `RB2`** | 扩大 `hello.sync`、加 `unknown: true`、确认丢了不重推、已认领事件按 `eventId` 重推均已补齐；但启动顺序与 D25 对账正面冲突，且 `R > C` 断线丢 `full` 等漏洞仍在 |
| Fable B1（两库回退无对账规则） | **未闭环 → `RB2`** | 掉电理由更正准确；但同上，掉电重启后在连上之前写的 `as_runs`/`reconcile` 击穿了第 1 步抬下限与第 3 步 `R > C` 检测，且 `done` 先于 `replica` 掉电会漏检 |
| Neon B4（`stop` 无键、排队、`legacy`） | **已解决** | `stop` 加 `commandId`、`legacy` 不写命令、`input()` 覆盖空窗；`open` 未送出改标 `stop: true` 经核对 `commands.ts:144` / `router-harness.ts:229-236` 自洽；仅留一条边缘竞态 `RS2` |
| Fable B3（`stop` 无键、未列错误码） | **已解决** | 同上，且错误码补齐了明确拒绝兜底规则（L195） |
| Neon B5（验收 2–5 及走查做不了） | **已解决** | 验收 2/3/5 改字面有确凿代码依据，C1–C7 均可执行；总 plan 第 6 条需协调者同步更新（`RS5`） |
| Neon B6（重连遇 Claude 暂停过早写 `resumed`） | **基本解决** | 改由 `adoptWait` 交给设备接手，主路径与 `waits.test.ts` 一致；有一处叠加暂停再断线的缝隙记为 `RS1` |
| Neon B7（线上格式、D10 漏改、步骤过载） | **未闭环 → `RB3`** | 线上格式与 D10 漏改（`turn.ts`、`end.ts`、`control.ts`、`attribution.ts`）已补齐，步骤拆成 14 步大幅改善；但步骤 3/7 衔接存在发布断线死循环，步骤 7 改 `PROTOCOL_VERSION` 漏冻结与并行冲突 |

---

## 二、新阻断项详情

### `RB1` — `serverHeld` 条件漏掉普通 Worker（`required: false`），C3 实机必败且会把恢复中的普通 Worker 判死

- **出处**：`sessions-on-device.md` L38、D4（L107）、问题 6 表「Server 够得着」（L328）、`SessionsHost` 表（L490）、C3（L788）；对照代码 `packages/coordinator/src/composer/first-input.ts:41-43`、`packages/sessions/src/lane.ts:104-114`、`packages/sessions/src/recovery.ts:99-106`。
- **为什么**：
  1. spec L328 定义「离不开 = 带 `required` 的 MCP 服务，或 `provider` 是 `api`，这一期的会话都是」，L490 进而假设「还没连上过时 `autoResume` 用不到（D18 的门排在它前面）」。
  2. 但核对 `packages/coordinator/src/composer/first-input.ts:41-43`：
     ```ts
     mcpServers: [
       { name: ROUTER_MCP, path: '/mcp/' + encodeURIComponent(id) + '/worker?' + query, required: advisor },
     ],
     ```
     只有 Router（`launch.ts:34`）和 `role === 'advisor'` 的 Worker 设了 `required: true`；**所有普通 Worker（`execute`、`design`、`plan`、`review`、`verify`、无角色）的 `required` 均为 `false`**。
  3. 因此，对使用订阅登录的普通 Worker，`serverHeld(ctx, row)` 恒为 **`false`**。在验收标准 3 / C3 场景（`server kill` → `dispatcher restart`）下：
     - `recovery.ts:consider` 不会在 `serverHeld` 挡住这两个 Worker；
     - 还没收到过 `welcome` 时，`autoResume()` 若默认 `false`，它们会当场走进 `recoveryFailed(reason: 'auto_resume_off')`；若默认 `true`，它们会被 `claim` 并进入 `lane.ts:start()`，因 `serverUrl()` 此时为空直接触发 `lane.ts:106-114` 的 **`failStart('no_server_url')`**——把正在恢复的会话直接标成 **`dead = true`**（永久不可用）；
     - 即便缓存了 `serverUrl`，它们也会在 Server 停着时立刻拉起进程或送出额度到点的「继续」，直接违反验收标准 3（「Dispatcher 回来后这些会话不启动、也不记成失败」）和 D18。
- **建议怎么改**：
  - 将 `serverHeld(ctx, row)` 的「离不开 Server」条件改为：**`(row.launch.mcpServers?.length ?? 0) > 0 || row.provider === 'api'`**（只要带了指向 Server 的 MCP 服务就算，不限 `required: true`）。所有 Coordinator 会话（Router + 全部 Worker）的 `mcpServers` 都指向 Server，而第 6 期订阅 Issue 会话没有 `mcpServers`，仍可不等 Server 恢复。
  - 同步更新 L38、L107、L328 的措辞，并在步骤 5 测试里明确增加一条「`mcpServers` 中 `required: false` 的订阅会话在 Server 够不着时同样被 `serverHeld` 挡住」。

### `RB2` — 启动写入排在 D25 对账之前，正面击穿抬下限与回退检测，另有三处掉电回退漏洞

- **出处**：`sessions-on-device.md` 问题 3「连上时的对账」（L255–270）、逻辑变动 `apps/dispatcher` 启动顺序（L589）。
- **为什么**：
  1. **启动写入排在对账之前，同时击穿 D25 第 1 步与第 3 步（掉电重启必现）**：
     - L589 写死启动顺序：`openDeviceStore` → 建会话包 → 照 `as_runs` 补 `session.ended` → `attachLocal`（`reconcile`、`recoverAfterRestart`）→ `tick` → **连接**。
     - 设掉电前某正在工作的会话已被 Server 确认到 `R = 12, floor = { itemId: 52, eventId: 21 }`，整机掉电使设备库回退 2 个事务到 `C = 10, A = 10, itemId = 50, eventId = 20`。
     - 通电重启后，设备**尚未连上 Server、尚未收到 `welcome.syncFloor`**，便按 L589 执行了 `as_runs` 补 `session.ended` 与 `attachLocal`：往 `as_items` 插了新的 `session_ended` item（**复用了旧编号 `51`**）、往 `as_outbox` 写了新的 `ended` 事件（**复用了旧编号 `21`**），触发器把 `C` 从 `10` 推到 `12`（甚至 `13`/`14`）。
     - 随后连上 Server 收到 `welcome`：
       - **第 1 步抬下限已晚**：已写入的事件可能与掉电前 `dev:21` 撞 `(session, kind, dedupe_key)` 被 Server 静默丢弃；新 item 静默覆盖掉 Server 上编号 `51` 的旧 item；
       - **第 3 步误判**：重启写入已将 `C` 抬到 `≥ R`，于是 `A (10) ≤ R (12) ≤ C (14)` 命中了「仅确认丢了」，设备**直接把刚刚补的 `rev = 11, 12` 的 `as_changes` 删掉**，根本不进入 `R > C` 回退分支，Server 永远收不到这些改动、永远不删多出来的旧 item、也不核对 `done` 命令。
  2. **`R > C` 重推中途断线会永久丢失 `full` 标记，且 `C = R` 易撞幂等**：
     - L265 规定 `R > C` 时把 `C` 抬到 `R` 再发 `full: true`。若该批重推在 Server 落最后一帧前断线，设备库里 `C` 已被持久化为 `R`；下次重连时 `A ≤ R ≤ C`，命中第 3 步第一种「仅确认丢了」，彻底丢弃 `full: true`，Server 上多余 item 永不删除、`done` 命令永不核对。此外若 `C` 只抬到 `R` 而非 `R + 1`，Server 若按 `seq <= replicaSeq` 做幂等跳过，最后一帧会被跳过。
  3. **`send`/`stop` 答复先于 `sessions.replica` 到达时设备掉电，`R === C` 漏检致永久卡死**：
     - 子设备执行 `sessions.send(u1)` 提交并回 `{}`（Server 将 `as_commands` 标成 `done`），在 `sessions.replica` 到达 Server 前设备掉电丢掉最后那个事务。重启后设备 `A = 10, C = 10`，Server `R = 10`（未命中 `R > C`）。
     - L269 仅对「第 3 步第三种（`R > C`）」核对 `done` 命令，因此完全漏检：`u1` 永远停在 `as_commands.state = 'done'` 且副本里无此行；按 D27，`proxy.get()` 永远显示 `busySince != null`、`proxy.input()` 永远是 `queued`，Coordinator 永久卡死。`sessions.stop` 遇同样时序则丢失停止意图。
  4. **`open` 已 `done` 但 `sessions.replica` 未到时设备掉电，L260 误跳过 `missing`**：
     - 同上时序发生在 `sessions.open` 时，Server 上 `as_commands` 里 `open` 已 `done`，但 `as_replica_sync.origin` 仍是 `'pending'`。重启后设备在 `sessions.synced.missing` 里报出该会话，L260 因 `origin === 'pending'` 跳过不处理，但 `open` 已 `done` 不会再重送，会话永久停在 `starting`。
- **建议怎么改**：
  - **解决 1 与 2**：
    - `as_replica_outbox` 的去重键不再用会撞号的自增 `dev:<outbox.id>`，改为透传设备 `as_outbox` 原本的语义唯一键 `dev:<dedupeKey>`（其中 `item:<编号>` 改为 `item:<inputUuid>`），彻底消除掉电事件撞号。
    - 在 `openDeviceStore` 打开库、**执行任何启动写入之前**，为每条会话在 `as_sync` 记录重启瞬间的 `boot_change_seq`（仅首轮 `welcome` 对账完清零）并记录全局 `boot_max_item_id`；对账第 3 步用 `boot_change_seq`（而不是启动后涨上去的 `C`）判断是否发生设备回退（`R > boot_change_seq`）。
    - 一旦判定设备回退：在 `as_sync` 持久化 `needs_full = 1`（直到收到该批 `full: true` 且 `seq >= full_seq` 的 `ack` 才清零，中途断线重连仍走 `full: true`）；把 `C` 抬到 `max(C, R) + 1`；对启动后、对账前新插入的 `id <= floor.itemId` 的 item 重新赋予 `> floor.itemId` 的编号（并确保 `full` 最后一帧在无 item 时传 `maxItemId = 0`）。
  - **解决 3 与 4**：
    - L269 对已 `done` 命令的核对（`send` 不在副本里写 `input_failed`；最后一条 `stop` 未生效重排 `stop`）改为**每次收到 `sessions.synced` 后对该设备所有会话执行**（仅检查 `sessions.synced` 到达前已 `done` 且未清理的命令），不限于 `R > C` 的会话。
    - L260 对 `missing` 的跳过条件从 `origin === 'pending'` 改为「**该会话仍有 `pending` 或 `sent` 状态的 `open` 命令**」；若 `open` 已 `done` 却在 `missing` 中，按「设备上的记录丢了」处理。
  - 在步骤 8 第二组 property test 中显式加入这两种故障场景：「掉电回退后先跑 `as_runs`/`reconcile` 再连 Server」与「命令答复已到 Server、`replica` 未到时设备库回退」。

### `RB3` — 步骤 3 未定义 Server 对新 `sessions.*` 上行帧的兜底处理，步骤 7 发布或回滚即陷入断线死循环；步骤 7 升版本与并行/提交规则冲突

- **出处**：`sessions-on-device.md` 实施步骤表（L713–721）、步骤 3/4/7 交付（L735–736、L748–756）、逻辑变动 `apps/server`（L605）、升级和回滚（L635、L653）；对照代码 `apps/server/src/gateway/gateway.ts:312-322`、根 `AGENTS.md`。
- **为什么**：
  1. **步骤 7 合入发布后（及步骤 11 回滚到 7–10 时）Server 与 Dispatcher 协议死循环**：
     - `gateway.ts:312-322` 的 `handle()` 把除 `hello`/`claude.guard`/`herdr.*`/`monitor.state`/`result` 之外的 `DispatcherMessage` 全部送入 `handleEvent()`（只处理 `SessionEvent`）。
     - spec 把「`gateway/` 认新的消息种类」放在**步骤 11**（L605），未在步骤 3 规定 Server 收到 `sessions.synced`、`sessions.replica`、`sessions.event`、`sessions.claude_api.request` 时怎么处置。
     - 但 spec 明确要求每步可发布、且**推荐步骤 7 合入后单独发布到 live 和 node**（L635、L756），同时设计了从步骤 11 回滚到步骤 7–10 的路径（L653）。按 L267/L525，步骤 7 的 Dispatcher 每次收到 `welcome` 后（哪怕 0 积压）**必定**发送 `sessions.synced`。若步骤 3 的 Server 未显式吞掉 `sessions.synced` 并对意外的 `sessions.replica`/`sessions.event` 回 `{ unknown: true }`，步骤 7 发布后 live 和 node 一连上就触发 `protocolError` 断线重连死循环，连 Issue 会话一起中断。
  2. **步骤 7 改 `PROTOCOL_VERSION`（26→27）漏冻结且与并行步骤 8、10 冲突**：
     - 步骤 7 要把 `PROTOCOL_VERSION` 从 26 加到 27（改动 `packages/protocol` 和示例消息/schema），但冻结窗口只写了 `apps/dispatcher`，漏写了 `packages/protocol` 和「`packages/protocol` 单独提交」（根 `AGENTS.md` 硬约束）；同时步骤 7 标注「和 8、9、10 并行」，而步骤 8、10 都在同一工作区消费 `@vibench/protocol`，并行改版本号会造成测试互相打断。
  3. **步骤 3 与步骤 4 对 `DeclineWords` 存在未写明的耦合**：
     - 步骤 3（依赖 0，不依赖 4）要求 Server 的 `welcome` 发必填的「真实的 `sessionsConfig`」（含 `declineWords`，L534、L735），但 `DeclineWords` 的定义与生成写在步骤 4（L736）。
- **建议怎么改**：
  - 在**步骤 3** 明确规定 Server `gateway/` 立即识别四种新上行消息：在步骤 11 切换前，收到 `sessions.synced` 静默忽略；收到 `sessions.replica`/`sessions.event` 回带 `unknown: true` 的确认、不落库；收到 `sessions.claude_api.request` 回 `not_allowed`。在步骤 7 增加集成测试：步骤 7 的 Dispatcher 连上步骤 7 的 Server 完成 `hello → welcome → sessions.synced` 不断线。
  - 在**步骤 3** 的 `packages/protocol` 中直接定出 `DeclineWords` 的 zod 结构，并让步骤 3 的 Server 用 `@vibench/prompts` 填好 `sessionsConfig.declineWords`；步骤 4 的 `packages/sessions/src/adapters/` 直接复用该类型。
  - 步骤 7 的冻结窗口补上 `packages/protocol`（照根 `AGENTS.md` 单独提交），明确步骤 8、10 全部引用 `PROTOCOL_VERSION` 常量而非硬编码数字，且步骤 7 升版本的提交与步骤 8、10 错开合入（或将步骤 7 拆出「协议 26→27」随步骤 7 结尾合入）。

---

## 三、专项核查结论（任务书第 2、3、4、5 项）

### 新规则逐项核查（任务书第 2 项）

| 新规则 | 结论 | 说明 |
|---|---|---|
| D25 对账 | **有阻断（`RB2`）** | 见 `RB2` 四点 |
| D26 协议版本两次 | **设计成立；步骤编排有阻断（`RB3`）** | 25→26（步骤 3）与 26→27（步骤 7）能正确触发 node 自动升级，且步骤 11 备注「改设备侧就再加」严密；但步骤 7 改 `packages/protocol` 的冻结与并行见 `RB3` |
| D27 代理读叠加排着输入 | **成立，有小建议（`RS4`）** | 依赖 `RB2` 修掉幽灵 `done` 命令；另 `get()` 叠加 `busySince` 后须同步重算 `working` 与 `interruptible` |
| D28 Server 另存归属 | **成立** | `as_replica_sync` 存 `device_id`/`provider`/`credential_user_id`/`lost`，设备无法覆盖；`open` 时同步写入，首次启动要 Key 无死锁 |
| 等待交接（D15 / `adoptWait`） | **基本成立，有缝隙（`RS1`）** | 正常离线→重连（门开 / Claude 暂停）及答复丢失重送（`as_applied` 幂等不重复 `adoptWait`）均成立；叠加暂停再断线场景见 `RS1` |
| 停止与排队（D16） | **成立，有边缘竞态（`RS2`）** | `open(stop: true)` 经核对 `commands.ts`、`router-harness.ts` 自洽，不产生幽灵会话；`sent` 途中 `stop` 且断线见 `RS2` |
| 凭证按会话要（D19） | **成立** | 四道防线闭环，原 Neon B2 与 Fable B2 彻底解决 |

### D23 反过来核查（任务书第 3 项）

逐一排查 `packages/coordinator/src/` 全部 MCP 工具调用读 `sessions` 副本的 5 处路径：
1. `callerTurn`（`table.ts:171`、`artifact-tool.ts:92,101`、`workers/events.ts:30-60`）：读 `turnCount + 1`。
2. `inputDelivered`（`work-tools.ts:61`、`components/questions.ts:33-62`）：`ask_user` 填来源链接 `#seq`。
3. `sendToWorker`（`workers/sessions.ts:58-61`）：`message_worker` 查 `dead` 与 `busySince`。
4. `readWorkers`/`readWorker`（`board.ts:57,162`）：`read_status`/`list`/`read` 读 Worker 显示状态。
5. `submit_artifact` 的 `prepare`（`artifact-tool.ts:64`）：直接经网关 `readFile`，与副本无关。

**结论**：**不构成阻断**。上述所有旧副本窗口在**改前就已经存在**（Server 重启后、Dispatcher 重连补发原始事件之前，Server 读到的同样是旧状态）；即使读到旧 `dead = false`，设备收到 `sessions.send` 回 `session_dead` 后也会走既有 `input_failed` 路径，不会导致数据丢失、卡死或不可逆误操作。相比每次重启让工具调用白等 10 秒超时并与 `submit_artifact`（30s）叠加逼近 claude 60s MCP 时限，砍掉 `caughtUp` 是合理简化。仅有一处事实表述需修正（见 `RS3`）。

### 14 步依赖与可发布性核查（任务书第 4 项）

- 除 `RB3` 指出的三处问题（步骤 3 缺新上行帧兜底致步骤 7 不可发布、步骤 7 改 `PROTOCOL_VERSION` 漏冻结 `packages/protocol` 且与 8/10 并行冲突、步骤 3/4 对 `DeclineWords` 耦合）外，其余各步（0、1、2、4、5、6、8、9、10、11、13）的依赖方向、文件边界与「合入即可发布」均成立。
- 步骤 12 仍较重（2 个 inspect CLI 读设备库 + `sessions-real.ts` 新增场景及 5 场景实跑 + C1–C7 真实走查 + 4 项升级回滚演练 + 17 份文档 + `pnpm test:all`），详见 `RS5`。

### 验收标准 2、3、5 改字面核查（任务书第 5 项）

- **代码依据完全准确**：
  - `packages/coordinator/src/composer/launch.ts:43` 确为 `autoInput: null`，`packages/sessions/src/end.ts:72` 仅在 `autoInput !== null` 时自动恢复，`packages/coordinator/src/control/router-harness.ts:164-174` 收到带已交输入的 `ended(lost)` 确为报 `session_lost` 停在 `stopped` 等人点重试；只有 Worker（`first-input.ts:34` `autoInput: workerRecovery`）自动恢复。
  - 全局检索 `packages/coordinator/src/` 与 `apps/server/src/http/` 确认产品目前没有任何打断 Coordinator 会话的入口（`/api/sessions/:sessionId/interrupt` 属 Issue 旧会话模块）。
- **与总 plan 的关系**：改后的验收标准 2、3、5 与总 plan「必须保持不变的行为」及第 5 期 PRD「不把恢复的规则改成别的样子」完全一致，没有降低要求。但总 plan `index.md` 验收标准第 6 条（L212）原文仍写「同样的情形下（即第 5 条 Router 和几个 Worker 正在工作时）重启 Dispatcher：……它们各自接着做，不需要用户操作」，字面上存在冲突，需由协调者同步更新（见 `RS5`）。

---

## 四、建议项详情

### `RS1` — `adoptWait` 对行上已有已报等待不动，叠加暂停再断线会造成 `waitSeq` 脱节

- **出处**：L211、L558；对照 `packages/coordinator/src/control/delivery.ts:258-265`、`packages/sessions/src/wait.ts:47-73`。
- **为什么**：若设备断线前已报 `waiting(claude_halted, waitSeq: 1)`，断线期间又有新 `send` 触发代理报 `waiting(device_offline, waitSeq: -1)`（覆盖 Coordinator 当前等待），重连时若 Claude 仍暂停且 `adoptWait` 对已报过的不动，后续解除暂停时设备发 `resumed(waitSeq: 1)`，与 Coordinator 记的 `-1` 不匹配，Router 停留在 `waiting`（Worker 的等待记录也无法关联配对）。
- **建议**：`adoptWait` 无论行上是否已报过，都更新为 `{ since: min(原有, since), reported: 'device_offline', refused: null, seq: waitSeq }`。门开着则由 `clearOffline` 发 `resumed(waitSeq)`；Claude 仍暂停则下次 `tick` 由 `reportOffline` 改报 `waiting(claude_halted, waitSeq: row.waitSeq + 1)`，两边重新对齐。

### `RS2` — `sent` 状态的 `send` 后跟 `stop`，断线回退 `pending` 后会排在 `stop` 前面重送

- **出处**：L186、L193、L202。
- **为什么**：`#1: send(u1)` 处于 `sent` 时调用 `proxy.stop()`，按 L202 不动 `#1`、后排 `#2: stop`。若此时断线 `#1` 返回 `dispatcher_disconnected` 并按 L193 改回 `pending`，重连后会按 `id` 顺序把已被 `stop` 作废的 `#1` 抢在 `#2` 之前重送。
- **建议**：`send`/`interrupt` 收到没送到答复、准备改回 `pending` 时，若同一会话后面已排着 `stop`，则不重送它、先送 `stop`，等 `stop` 的副本回来后若副本里没有 `u1` 再补写 `input_failed`。

### `RS3` — D23 理由里关于 `turnCount` 递增时机的表述不准确

- **出处**：D23（L165）、问题 3 表（L278）；对照 `packages/sessions/src/ingest.ts:371`、`packages/sessions/src/busy.ts:11`。
- **为什么**：L165 称「回合号只在输入被收下时变，而 Server 够不着时输入不送（D18），整段停机里它不会变」。实际 `turnCount` 在**上一回合结束**时递增（`ingest.ts:371`）；停机期间若回合结束且后台任务完成（或停机前已送达设备的输入）开启新回合，Dispatcher 重连前到达的 `submit_artifact`/`create_task` 仍会读到旧回合号。
- **建议**：如实改写理由：这个窗口改前同样存在，而等副本会给每次重启后的工具调用增加 10 秒超时并与 `submit_artifact`（30s）叠加逼近 claude 60s MCP 时限，得不偿失。

### `RS4` — 两处实现细节提前标清：D27 派生字段与 D10 `attribute()` 返回值

- **出处**：L219、L546；对照 `packages/sessions/src/sessions.ts:354,357`、`packages/sessions/src/ingest.ts:335-336`。
- **建议**：
  - D27 的 `proxy.get()` 在叠加排着的 `send` 更新 `busySince` 后，同时重算 `working`（`status !== 'ended' && busySince !== null`）和 `interruptible`。
  - D10 修改 `attribute()` 时，注意 `ingest.ts:336` 将其返回值直接 push 到 `out.updated`（`number[]`，item ID），需要同时返回或拆分 `updatedItemIds: number[]` 与事件用的 `string[]`（输入 ID）。

### `RS5` — 交给协调者：对齐总 plan 验收标准第 6 条，以及步骤 12 的拆步弹性

- **出处**：总 plan `kb/plans/2026-12-07-runtime-layering/index.md` L211–212、`sessions-on-device.md` L722、L771–776。
- **建议**：
  - 同步把总 plan `index.md` 验收标准第 6 条的字面与第 5 期验收标准 2、3 对齐（作者在第二轮「交给协调者」漏提了这一项）。
  - 步骤 12 仍同时涵盖 2 个 inspect CLI 改造、`sessions-real.ts` 改造与 5 场景实跑、C1–C7 真实走查、4 项升级回滚演练、17 份文档与 `pnpm test:all`，单会话容易触及 40% 上下文交接线，派发时可预留拆成「12a 代码+走查演练」与「12b 文档+`test:all`」。
