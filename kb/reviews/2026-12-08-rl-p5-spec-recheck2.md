---
created: 2026-12-08
tags:
  - review
  - runtime-layering
  - sessions
  - protocol
  - dispatcher
---

# 第 5 期 spec 第三轮复核（`sessions-on-device.md`）

复核对象：提交 `8d71b142` 中的 `kb/plans/2026-12-07-runtime-layering/sessions-on-device.md`、作者总结 `私有归档·2026-12-08-rl-p5-spec.md`「第三轮」、上一次复核 `kb/reviews/2026-12-08-rl-p5-spec-recheck.md`，以及已合入的 `9e2fcb4c`（`rl-router-retry`）和当前仓库代码。阻断标准沿用 `tasks/rl-p5-spec-rev.md` 与 `brief.md` 决定 4。

## 协调者摘要（rl-p5-spec-recheck2）

- **结论**：**不通过，建议让同一个 Fable tab 再做一轮定点修补后开工**（3 项阻断 `R2B1`–`R2B3`，3 项建议 `R2S1`–`R2S3`）。上轮 `RB1`、`RB3` 已彻底解决，`RS2` 没照做的理由成立，重写后对账的整体架构（启动标记、`uid`、`base`/`stale`、允许复用编号）方向正确、作者拒绝上轮两处建议的理由成立，步骤 3–13 的可发布性与回滚、以及与 `9e2fcb4c` 的对接均成立；但重写后的对账与损库核对里仍有 3 处实打实的漏洞（掉电重推撞唯一索引死循环、事件抢在 `stale` 副本前落库破不变量、掉电丢 `stop` 漏检致已停 Worker 自动重启及损库漏列副本 `queued` 输入致卡死）。全部是 1–2 句的局部修正，不动大结构和协议格式；改完后协调者核对 diff 即可签收开工，不必再走完整复核。
- `R2B1` | 阻断 | `sessions-on-device.md` L273 — `full: true` 唯一索引预删只清 `id > 帧末`，同帧内 `ord`/`input_uuid` 换 `id`（掉电回退常见）直接抛 `SQLITE_CONSTRAINT_UNIQUE` 并陷入断线重连死循环
- `R2B2` | 阻断 | L230、L255、L544 — `sessions.event` 流水线排在 `sessions.replica` 后未等 `replica.ack`，休眠会话掉电回退触发 `stale` 时 Server 拒落副本却因 `R >= replicaSeq` 放行事件，打破「副本至少与事件一样新」不变量
- `R2B3` | 阻断 | L285、L278、L364 — (a) `stop` 核对条件用「既非 `stopRequested` 也未结束」，运行中 Worker 掉电丢 `stop` 后经 `as_runs` 变为 `ended + recovering`，漏检导致已停 Coordinator 的 Worker 自动拉起；(b) `device_store_lost` 的 `recovery_failed.inputs` 漏掉副本里已是 `queued` 的输入，Router/Worker 永久卡死（另 L278 核对 `done` `send` 不能跳过刚标 `lost` 的会话）
- `R2S1` | 建议 | L252、L271、L273 — 休眠已结束会话未进 `hello`/`welcome` 导致 `boot_seq` 永不清零，以后恢复再遇 Server 重启会误报 `rolledBack: true` 整条重推（收到正常 `replica.ack` 应一并清 `boot_seq`）
- `R2S2` | 建议 | L201、L752–754、L822 — 对齐已合入 `9e2fcb4c` 的四处小细节（生产代码无新 `inputItem`；重试固定走 `replace`；`proxy.stop` 对 `lost = true` 也跳过不写命令；C2c 条目写实）
- `R2S3` | 建议 | L273 — 补明 `full: true` 两处边界值：`items` 为空时帧末编号取 `after`；设备无已认领事件时 `eventId` 传 `0`

---

## 一、`RB1`–`RB3` 与 `RS2` 复核结果

| 编号 | 复核结果 | 说明 |
|---|---|---|
| `RB1`（`serverHeld` 漏掉普通 Worker） | **已彻底解决** | L38、L107、L347、L575 全部改为 `launch.mcpServers` 不为空或 `provider === 'api'`（不看 `required`）；核对 `lane.ts:100-114`、`recovery.ts:29-36,80-106`，三处检查点（`start`、送排队输入、`consider` 在 `notReady` 处且 `claimInProgress` 放行被挡会话）完整闭环，步骤 5 补了普通 Worker 专项测试（L773） |
| `RB2`（对账与掉电回退） | **架构重写方向正确，留 3 处局部漏洞 → `R2B1`–`R2B3`** | 启动标记 `boot_seq` 彻底解决了启动写入早于对账的问题，随机 `uid` 解决了事件复用编号，对账后核对 `done && !confirmed` 命令与 `missing` 查 `open` 状态均成立；但在按区间替换、事件与 `stale` 交互、`stop`/损库核对三处仍有可复现的 bug，见第二节 |
| `RB3`（步骤 3 兜底、步骤 7 升版本与 `DeclineWords`） | **已彻底解决** | 步骤 3 起网关认四种新上行消息并固定兜底（L560、L767）、`DeclineWords` 直接定在协议包（L555、L767）、步骤 7 冻结窗口补上 `packages/protocol` 且单独提交放最后（L742、L790）；经全局检索，协议包外全部引用 `PROTOCOL_VERSION` 常量，无硬编码冲突 |
| `RS1`、`RS3`、`RS4` | **已照改，无问题** | `adoptWait` 无论行上是否已报都接手（保留 `refused`）；D23 理由已如实改写；D27 补重算 `working`/`interruptible`，D10 补 `attribute()` 返回值拆分 |
| `RS2` 没照做（`sent` 的 `send` 后跟 `stop`，断线后仍排在 `stop` 前重送） | **理由成立** | 核对两分支：① 若该 `send` 已到设备只是丢答复，重送命中 `as_applied` 直接返回 `{}`、随后执行 `stop`，与改顺序结果一致且更简单；② 若该 `send` 未到设备，它本就在 `stop` 之前发出，先送 `send` 再送 `stop` 还原的是无故障时 `send` 与 `stop` 的正常竞态，反而避免了跳过再等副本补写 `input_failed` 的复杂状态机。且作者顺手补的 `sent_at` 限制（只作废 `pending && sent_at IS NULL`，L202）确实堵住了误作废已发出命令的真 bug |

---

## 二、重写后的对账规则逐情形推演（重点）

### 1. 作者未采纳上轮两处建议的理由核查

1. **事件不用设备原有的 `dedupeKey`，改用触发器在 `as_outbox_uid` 记随机 `uid`**：**理由完全成立**。
   - 核对 `packages/sessions/src/{busy,end,ingest,quota,wait}.ts`：`as_outbox` 的 `dedupeKey` 是 `turn:<n>`、`run:<runSeq>`、`busy:<busySeq>`、`wait:<waitSeq>`、`usage:<turn>`。设备掉电回退后，`turnCount`/`runSeq`/`busySeq` 一起回退，下一次回合结束或进程结束会正当地再次写出同一个 `dedupeKey` 但内容全新的事件；若 Server 按 `dev:<dedupeKey>` 去重，会把它静默丢弃，Coordinator 永久等不到这次回合结束。同事务触发器生成的随机 `uid` 随回退一起消失、重发同一行时保持不变，严格优于复用 `dedupeKey`。
2. **不给启动后写的 item 重新编号，允许编号复用 + 整条重推按区间替换**：**大方向成立**（前提是修掉 `R2B1`）。
   - 核对 `packages/sessions/src/schema.ts:100,122`、`recovery.ts:144`、`control.ts:122`：`as_sessions.recover.own`、`as_sessions.usage.input` 和 `as_outbox.dedupe_key`（`item:<id>`）里都直接存了 `as_items.id`，事后改主键会污染 JSON 列与去重键。允许复用编号、由 Server 整条按区间替换是更干净的方案。

### 2. 六种情形逐一推演

| 情形 | 推演结果 | 发现的路径 |
|---|---|---|
| **掉电回退**（活跃会话、休眠会话、答复后未落副本） | **有 3 处阻断（`R2B1`、`R2B2`、`R2B3a`）** | ① 启动前 `markBoot` 捕获 `B`、`S > B` 判回退主路径成立；但同帧内 `ord`/`input_uuid` 换了 `id` 时撞唯一索引死循环（`R2B1`）。② 休眠已结束会话掉电回退后不进 `hello`/`welcome`，下次写入触发 `stale`，若 `sessions.event` 未等 `replica.ack` 即发，会被 Server 放行在旧副本上（`R2B2`）。③ `stop` 已 `done` 掉电后 `as_runs` 把运行中 Worker 变成 `ended + recovering`，L285 因「也没结束」漏检，已停 Worker 自动重启（`R2B3a`） |
| **库损坏换新**（`storeId` 变化 / `missing`） | **有 1 处阻断（`R2B3b`）** | `openDeviceStore` 仅挪 3 文件建新库、Server 查 `storeId` 变化记 `device_store_lost` 总体成立；但 `recovery_failed.inputs` 漏掉副本里已是 `delivery = 'queued'` 的输入会致 Router/Worker 卡死，且 `open` 与 `send` 同时 `done` 丢失时 L278 不能跳过刚标 `lost` 的会话（`R2B3b`） |
| **Server 库回滚**（`R < A` / 未知会话 / 旧 `as_commands`） | **通过** | 已知会话 `R < A` 走 `full: true` + `id > E` 已认领事件改回 `ready` 重推；未知会话 `known: false` 标 `detached` 停掉；快照里残留的 `pending`/`sent` 命令重送命中 `as_applied`（及 `send`/`open` 自身幂等）不重复执行；休眠会话后续变动经 `base != R` 返回 `stale` 自动追平 |
| **两端同时重启** | **通过（含建议 `R2S1`）** | `Server` 恢复 `sent -> pending`，设备 `markBoot` 排在 `as_runs` / `attachLocal` 之前，正常重启 `S <= B` 走增量不整条重推；唯一副作用是未进 `hello`/`welcome` 的休眠会话保留旧 `boot_seq`，下次恢复再遇 Server 重启会误报 `rolledBack: true`（`R2S1`） |
| **重推中途再断**（增量多帧、`full: true` 多帧、`full` 已落库但丢 ACK） | **通过** | 增量断后 `partial_seq` 进入 `seenSeq`，重连若设备回退可由 `S > B` 检出，未回退则幂等重推；`full: true` 断后 `B` 未清、`R` 未改，重连仍进 `full`；即使 `full` 已落库且 `C === B` 后丢 ACK，重连时 `R === C === B` 走 `A <= R` 清 `B`，两边已一致且 `rolledBack` 核对已执行过 |
| **确认丢失**（`replica.ack`、`event.ack`、命令答复） | **通过** | `replica.ack` 丢走 `A <= R` 清 `as_changes`/`as_reports <= R` 不重报观测；`event.ack` 丢重发带同一 `uid` 由唯一索引去重；命令答复丢重送命中 `as_applied` |

---

## 三、阻断项详情

### `R2B1` — `full: true` 唯一索引预删只删 `id > 帧末`，同帧内 `ord`/`input_uuid` 换 `id` 会抛 `SQLITE_CONSTRAINT_UNIQUE` 并陷入断线死循环

- **出处**：`sessions-on-device.md` L273、L445、L558、L854；对照 `packages/sessions/src/schema.ts:183-184`。
- **为什么**：
  - `as_replica_items` 保留 `(session_id, ord)` 和 `(session_id, input_uuid)` 两个唯一索引（L445）。
  - L273 规定 Server 落每一帧（区间 `(after, lastId]`）之前只删两种旧行：① `id > after AND id <= lastId` 且帧里没有的；② **编号更大**（`id > lastId`）但 `ord` 或输入 ID 与帧内某行相同的。
  - 整机掉电丢失的通常是最后几秒的几个 item，它们几乎必然落在**同一个最后 200 行帧内**。构造反例：
    - 掉电前 Server 已有：`id = 51`（`assistant_message`，`ord = null`）、`id = 52`（`user_message`，`ord = 3, input_uuid = 'u3'`）。
    - 掉电回退到 `id = 50`；重启恢复后设备写出：`id = 51`（`user_message`，`ord = 3, input_uuid = 'u4'`）、`id = 52`（`session_ended`，`ord = null`）。
    - 设备重推帧 `[51, 52]`（`after = 50, lastId = 52`）：
      1. 规则 ①：51、52 都在帧里，删 0 行；
      2. 规则 ②：只看 `id > 52`，删 0 行；
      3. 接着逐行覆盖写 `id = 51`（`ord = 3`）→ 与尚存的旧 `id = 52`（`ord = 3`）撞 `(session_id, ord)` 唯一索引，**直接抛 `SQLITE_CONSTRAINT_UNIQUE`**！
  - 按 L558 / L854「处理一帧时抛了异常就以协议错误断开，不确认」，设备重连后会反复重推同一帧，**连接进入永久断线重连死循环**。
- **建议怎么改**：
  - 将 L273 的第二种预删条件从「编号更大（`id > lastId`）」放宽为「**编号大于 `after`、且和这一帧里某一行有相同的非空 `ord` 或 `input_uuid` 但 `id` 不同的旧行**」（`id > after AND id != row.id AND (ord = row.ord OR input_uuid = row.input_uuid)`）。
  - 实现顺序（兼顾 L244 不误发 `SessionChange`）：先读 `(after, lastId]` 现有行与本帧比对找出新增/变化的行 → 删区间内帧里没有的旧行 → 对每条新增/变化的行，删本会话 `id > after AND id != row.id` 且命中其非空 `ord` 或 `input_uuid` 的旧行（已完全相同的行在设备上不会与本帧其他行撞 `ord`/`input_uuid`，不会被误删）→ 覆盖写本帧新增/变化的行（被上一步删掉的同帧旧行在此重新写入）。

### `R2B2` — `sessions.event` 未等 `sessions.replica.ack` 即发送，休眠会话遇 `stale` 时打破「副本至少和事件一样新」不变量

- **出处**：`sessions-on-device.md` L230、L255、L544、L602。
- **为什么**：
  - L230 写「推一条事件之前，先把这条会话到此刻为止的副本改动推出去（同一条连接上、排在它前面）。事件帧带着当时的变更序号 `replicaSeq`；Server 发现自己的副本还没到这个号就按协议错误断开」。这是按流水线发送、不等 `sessions.replica.ack` 写的。
  - 构造反例（休眠已结束会话掉电回退，正是作者本轮新增 `base`/`stale` 要兜住的场景）：
    - 掉电前 `S1` 已结束且全部确认，Server `R = 15, S = 15, E = 8`；掉电回退后设备 `C = 10, A = 10, B = 10`（两边都认为已结束且无积压，均未进 `hello.sync`/`welcome.sync`）。
    - 之后一条新命令（`send` 或 `stop`）在设备上产生 `C = 11` 和一条 outbox 事件 `id = 6`（`replicaSeq = 11`）。
    - 设备先发 `sessions.replica(base = 10, seq = 11)`，不等确认紧接着发 `sessions.event(id = 6, replicaSeq = 11)`：
      1. Server 收到 `sessions.replica`：`base (10) != R (15)` → **不落库**，回 `stale`（Server 的 `R` 仍是 `15`，副本仍是掉电前的旧数据）；
      2. Server 紧接着收到 `sessions.event(id = 6, replicaSeq = 11)`：校验 `R (15) >= 11` **居然通过**！Server 把事件插进 `as_replica_outbox`、把 `event_id` 改成 `6`、确认并交给 Coordinator！
    - 结果：Coordinator 消费 `id = 6` 时读到的是掉电前 `R = 15` 的脏副本，**直接打破问题 2 的核心不变量「交给使用者的事件，副本至少和它一样新」**；反方向（Server 回滚 `R = 5 < 11`）则会因 `5 < 11` 无故把整条 WS 连接以协议错误踢断。
- **建议怎么改**：
  - L230、L602 明确改为：**设备必须等这条会话的副本确认推进到 `acked_seq >= event.replicaSeq`（收到非 `stale`、非 `unknown` 的 `sessions.replica.ack`）之后，才发送 `sessions.event`**。outbox 事件只发生在回合/启停等低频节点，多一次几毫秒的 RTT 几乎零代价，彻底消灭 `stale` 与事件竞态。

### `R2B3` — 两处命令/损库核对漏洞：掉电丢 `stop` 漏检致已停 Worker 自动拉起；`device_store_lost` 漏列副本中 `queued` 输入致卡死

- **出处**：`sessions-on-device.md` L278、L285、L364；对照 `packages/sessions/src/control.ts:113,138`、`end.ts:43-58,70-73`、`recovery.ts:71,160,205-209`、`busy.ts:82-108`、`packages/coordinator/src/control/router-harness.ts:164-182`。
- **为什么**：
  1. **`stop` 核对条件漏掉「掉电后经 `as_runs` 变为 `ended + recovering`」的主路径（L285）**：
     - 运行中的 Worker `W1`（带 `autoInput`），用户结束 Coordinator → Server 发 `sessions.stop` → 设备落盘 `stopRequested = true` 并回 `{}` → Server 标 `stop` 为 `done`。
     - 副本未到前设备掉电，库回退到 `stop` 之前（`status = 'running', stopRequested = false`，`as_runs` 仍有 `W1`）。
     - 重启后 `as_runs` 补 `session.ended(lost)`，`endSession` 见 `stopRequested = false` 且 `wasWorking = true && autoInput != null`，将 `W1` 置为 **`status = 'ended', stopRequested = false, recovering = now`**。
     - 重连推送副本后发 `sessions.synced`。Server 按 L285 检查 `stop`：「它是这条会话的最后一条命令，而副本既不是『已请求停止』**也没结束**：重新排一条 `stop`。其余：`confirmed`」。因副本 `status === 'ended'`，判定为已结束、标 `confirmed`、不重排 `stop`！随后 D18 门打开，**已结束 Coordinator 的 Worker 被设备自动恢复重新拉起干活**。（同理，若 `W1` 原本就是 `ended` 且在 `recovering` 或 `usage` 等待中被 `stop` 后掉电，也会漏检。）
     - 核对源码：`stop()` 无论对 `starting`/`running` 还是 `ended` 都写 `stopRequested = true`（`control.ts:113,138`），全包唯一把 `stopRequested` 清回 `false` 的地方只有 `recovery.ts:160`（需在 `stopAfter` 之后有新 `send` 才会进入，此时 `stop` 已不是最后一条命令）。
  2. **`device_store_lost` 的 `recovery_failed.inputs` 漏掉副本里已是 `delivery = 'queued'` 的输入（L364），且 `done` `send` 核对不能跳过刚标 `lost` 的会话（L278）**：
     - 若 Router（或 Worker）的一条输入 `u1` 已落进 `as_replica_items` 且 `delivery = 'queued'`（`send(u1)` 已 `done` 且 `confirmed`），此时设备库损坏（`storeId` 变化）：
       - 代理按 L364 写 `ended(lost)`，`endSnapshot` 把 `queued` 放进 `lastEnd.queued`（不是 `handed` 也不是 `failed`），`router-harness.ts:166` 对 `ended(lost)` 只认 `lastEnd.handed`，所以忽略之；
       - 代理接着写 `recovery_failed(retryable: false)`，但 L364 只写「带着**排着没送出的输入 ID**」（即 `as_commands` 里 `pending`/`sent` 的），漏掉了副本里 `delivery = 'queued'` 的 `u1`！`router-harness.ts:180` 因 `event.inputs` 不含 `u1` 也忽略之 → **Router 永久卡在 `processing`**（Worker 同理漏链）。
     - 另：`open` 和 `send(u1)` 都已 `done` 且在副本到达前掉电（`missing`），L364 标 `S1` 为 `lost` 时 `u1` 既不在副本里也不在 `pending`/`sent` 里；必须明确 L278 核对 `done && !confirmed` 的 `send` **不跳过 `lost = true` 的会话**，使 `u1` 拿到 `input_failed(lost_on_device)`（而 L284 `open` 核对在已标 `lost` 时幂等跳过，不重复写事件）。
- **建议怎么改**：
  - L285 `stop` 行改为：「它是这条会话的最后一条命令，而副本**不是 `dead` 且 `stopRequested` 为假**：重新排一条 `stop`（新的 `commandId`）。其余：`confirmed`。」
  - L364 写明：`recovery_failed.inputs` = 副本中 `delivery = 'queued'` 的非包自有输入（同时在副本里将其 `delivery` 标为 `'failed'`） ∪ `as_commands` 中 `pending`/`sent` 的 `send` 输入 ID。
  - L278 写明：`sessions.synced` 后核对 `done && !confirmed` 的 `send` 同样涵盖刚被 `missing`/`storeId` 标为 `lost` 的会话；`open` 核对遇已标 `lost` 直接标 `confirmed`。

---

## 四、步骤 3 兜底与步骤 7 升版本：每步可发布性与回滚核查

逐段核查实施步骤 1–13 的可发布性与回滚：

- **步骤 1、2**：步骤 1 只修 `SessionManager` 启动竞态；步骤 2 走 Server 第一次迁移（`input_item` → `input_id`），协议仍是 25。两步合入均可发布；步骤 2 回滚由现有 `vibench rollback` 恢复迁移前快照。
- **步骤 3（协议 25→26）**：Server 网关已认四种新上行消息并固定兜底（`sessions.synced` 忽略，`sessions.replica`/`sessions.event` 回 `unknown: true`，`sessions.claude_api.request` 回 `not_allowed`），`welcome` 发真实 `sessionsConfig`（含 `DeclineWords`）；Dispatcher 报 `not_implemented`、命令回 `capability_unavailable`。合入可发布，node 从 25 自动升级到 26；回滚到步骤 2 时 node 见 26≠25 自动降回 25。
- **步骤 4、5、6**：纯 `packages/sessions` 内部改动，尚未接入运行时，协议 26。均可发布、无回滚风险。
- **步骤 7（Dispatcher 接线 + 最后单独提交 `packages/protocol` 26→27）**：
  - 经 `git grep PROTOCOL_VERSION` 核实，除 `packages/protocol` 自身外，所有包和测例均引用 `PROTOCOL_VERSION` 常量，单独提交 `packages/protocol` 升版本不会在任何中间提交打红 `typecheck`/单测，与步骤 8、10 并行也不冲突。
  - 发布步骤 7 后：Dispatcher 建空 `sessions.sqlite`，连上步骤 3 兜底的 Server，走完 `hello → welcome(sync: []) → sessions.synced` 不断线，Issue 会话正常，node 从 26 自动升级到 27 并实测建库。
  - 回滚步骤 7 → 步骤 6：协议 27→26，node 自动退回 26，磁盘上 `sessions.sqlite` 不被旧版碰触。
- **步骤 8、9、10**：步骤 8/10 尚未切换；步骤 9 只增可选 `cause` 与 `API_VERSION` 92→93（`packages/http` 单独提交）。均可发布与回滚。
- **步骤 11（切换，协议保持 27）及其回滚到步骤 7–10**：
  - 回滚到步骤 7–10 时，Server 恢复快照（回到步骤 3 兜底，`welcome.sync = []`），主机和 node 的 Dispatcher 打开已有 `sessions.sqlite`，在 `hello.sync` 里报出的未结束/有积压会话因不在 `welcome.sync` 中全部按 L265 调 `stop` 并标 `detached`，不恢复、不推送；即使有意外推送也被步骤 3 兜底回 `unknown: true` 收敛为 `detached`。之后再升级上来同样得到 `known: false`，干净闭环。

**结论**：步骤 3–13 的每步合入可发布性与回滚设计成立。

---

## 五、验收标准 2、3 与已合入 `9e2fcb4c` 的代码对照核查

逐处核对 `sessions-on-device.md`（L37、L60–61、L750–755、L822–823）与提交 `9e2fcb4c`（`packages/coordinator/src/control/delivery.ts`、`kick.ts`、`私有归档·2026-12-08-rl-router-retry.md`）：

- **核心契约完全对得上**：
  1. `9e2fcb4c` 的触发条件是 `coordinator.routerState === 'stopped'` 且 `routerReason.code === 'session_lost'`、最新 attempt 为 `failed / session_lost` 且非自动重试（`delivery.ts:136-156`）。这正是由 `router-harness.ts:166-172` 收到 `ended(reason: 'lost')` 且 `lastEnd.handed` 包含当前 attempt 输入时写入的。
  2. spec 靠「步骤 7 启动顺序先 `as_runs` 补 `session.ended` 再 `attachLocal`」和「步骤 8 `device_store_lost` 用 `endSnapshot` 算 `lastEnd`」守住 `handed` 列表，两处来源都能准确触发 `9e2fcb4c` 的自动重试。
  3. C3b（Server 停着时重启 Dispatcher）推演通过：Router 的 `autoInput = null`，设备重启后补 `ended(lost)` 留在 `as_outbox`、不进恢复队列、不标失败；Server 起来收到 `ended(lost)` 后 `pump` 调 `retry()` 换新会话发命令，整个过程无需用户操作。
  4. `device_store_lost` 同事务写 `ended(lost)` + `recovery_failed(retryable: false)` 时，无论 `pump` 与 `recovery_failed` 谁先跑，均不会干扰自动重试（`pump` 先跑则 `currentRouterSession` 已换旧会话事件被忽略；`recovery_failed` 先跑则 `openAttempt` 已关闭被忽略）。
- **四处小偏差（记为建议 `R2S2`，非阻断）**：见下节。

---

## 六、建议项详情

### `R2S1` — 休眠已结束会话的 `boot_seq` 永不清零，以后恢复再遇 Server 重启会误报 `rolledBack: true` 整条重推

- **出处**：`sessions-on-device.md` L252、L271、L273。
- **为什么**：Dispatcher 正常重启时 `markBoot` 对 `as_sync` 全表 `boot_seq IS NULL` 写入当时的 `change_seq`（如 `10`）。已结束且全部确认的休眠会话不在 `hello.sync` 也不在 `welcome.sync` 中，因此 `boot_seq = 10` 一直留着。之后该会话被新消息唤醒（如空闲释放后恢复），推进到 `C = A = R = 50`，`boot_seq` 仍为 `10`。此后哪怕发生一次完全正常的 Server 重启（`R = S = 50`），设备看到 `B (10) != null && S (50) > B (10)`，会**误判为设备掉电回退**，触发整条 `full: true, rolledBack: true` 重推并把该会话 30 天内全部 `done` 命令重置 `confirmed` 重检（直接违背 L271「Server 重启是这一期的主场景，这一条保证它不引起整条重推」）；若恰逢 Server 回滚到 `R = 30`，还会把 Server 回滚误标为 `rolledBack: true`。
- **建议**：设备收到**正常**（非 `stale`、非 `unknown`）的 `sessions.replica.ack` 时，与推进 `acked_seq` 一并清空 `boot_seq = NULL`。
  - 正确性证明：该会话若未在 `welcome.sync` 中（说明 Server 无 `partial_seq`，即 `S === R`），后续增量推 `base = A = B` 能被 Server 正常接受而不回 `stale`，即严格证明 `S === R === B`（未发生回退），清 `B` 安全；反之若发生过掉电回退（`R > B`），Server 会拒落并回 `stale`（不是正常 ACK），`B` 保持不变，照常检出 `S > B`。

### `R2S2` — 对齐已合入 `9e2fcb4c`（`rl-router-retry`）的四处小细节

- **出处**：`sessions-on-device.md` L201、L653、L752–754、L822；对照 `9e2fcb4c`。
- **建议**：
  1. `9e2fcb4c` 已合入 `master`，核对 `packages/coordinator/src/control/{delivery,kick}.ts` 未新增任何 `inputItem` 引用；L653、L752 可改为事实陈述（步骤 2 D10 只需核对其新增测试 `retry.test.ts`）。
  2. L754 写「重试本身是一次普通的 `send`」不准确：`delivery.ts:121` 在 `sawTurnEnd === false` 时固定走 `replace`，即 `sessions.stop(old)` + `sessions.open(new)` + `sessions.send(new)`（仍全部经代理排成普通命令）。
  3. 由此衍生的优化：当 `device_store_lost` 触发自动 `replace` 时，Coordinator 会对已 `lost = true` 的旧会话调 `sessions.stop(old)`；建议 L201 把代理 `stop` 不写命令的条件从 `origin = 'legacy'` 扩为 `origin = 'legacy'` 或 `lost = true`，避免向设备发一条注定回 `session_not_found` 的多余命令。
  4. L822 C2c 占位语「（条目照 rl-router-retry 的总结）」可写实：Thread 上记一条 `router_stopped(session_lost)` 后直接跟新会话（`n = 2`）的 `router.turn_end`（不另写「已自动重试」条目），batch 有两次尝试（`deliver` 失败 `session_lost`、`replace` `replied`）。

### `R2S3` — 补明 `full: true` 的两处边界值

- **出处**：`sessions-on-device.md` L273。
- **建议**：在 L273 写明：① 帧里 `items` 为空时，「这一帧最后一个编号」取 `after`（于是空会话最后一帧删掉 `id > 0` 的全部旧 item）；② 设备上这条会话没有已认领事件时，`eventId` 传 `0`。

---

## 七、能否开工的明确结论

**不建议带着 `R2B1`–`R2B3` 直接开工，建议交回同一个 Fable tab 做一次约 5 分钟的定点修补。**

原因：`R2B1`（`full` 唯一索引碰撞死循环）、`R2B2`（事件抢在 `stale` 副本前落库）、`R2B3`（掉电丢 `stop` 漏检致已停 Worker 拉起 + 损库漏列副本 `queued` 输入致卡死）都直接写在 `sessions-on-device.md` 的核心算法段落里；步骤 6（`device/`）和步骤 8（`remote/`）是派给新会话照 spec 实现的，不改 spec 就会按错误条件实现并在 property test 踩坑。这 3 处阻断连同 `R2S1`–`R2S3` 全部只需在 spec 原文上做 1–2 句精确修补，不改表结构、不改协议帧字段、不改实施步骤拆法；Fable 改完后协调者对照本报告核对 diff 即可直接签收开工，无需再开第四轮完整复核。
