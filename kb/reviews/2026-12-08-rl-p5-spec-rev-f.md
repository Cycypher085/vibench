---
created: 2026-12-08
tags:
  - review
  - runtime-layering
  - sessions
  - dispatcher
  - protocol
---

# 第 5 期 spec 独立审阅（rl-p5-spec-rev-f）

审的是提交 `2ed83f6b` 里的 `kb/plans/2026-12-07-runtime-layering/sessions-on-device.md`（下文行号都是这个文件的）。「现状」对着 `git archive 2ed83f6b` 导出的代码核对（`tmp/2026-12-07-runtime-layering/rl-p5-spec-rev-f/src/`），没有看工作区里未提交的改动，没有读另一路的报告。

## 协调者摘要（rl-p5-spec-rev-f）

- **结论**：不通过。3 项阻断、9 项重要、8 条建议。方案的骨架（D1–D24、三组表、八步）成立，阻断项都是补规则，不用推翻设计，也不改用户已定的结论；其中 `B1` 牵涉「要用户定的」第 2 条当时的说法，改法不变用户看到的行为，是否告知用户由协调者定。
- `B1`（阻断）L124–126、L187–193、L202、L454–455：设备库或 Server 库回到过去之后，事件编号、命令结果、会话有无三样没有对账规则；掉电后新事件会被当成重复丢掉。
- `B2`（阻断）L157、L257、L449–450：Claude API 凭证按 `userId` 向 Server 要，Server 不核对这台设备上有没有该用户的会话，任一台连上的设备能取任一用户的 Key。
- `B3`（阻断）L154、L180、L354、L431–436：`sessions.stop` 没有键，照「按键幂等」实现会吞掉同一条会话的第二次停止；没列出的错误码（如 `capability_unavailable`）代理怎么处理没写。
- `I1`（重要）L261、L272、L469：`held` 放进 `reachable` 会挡住停止、打断、拒绝请求和空闲释放，和「Server 不在也照做」矛盾；用 API 凭证的会话每送一次输入都去要一次 Key。
- `I2`（重要）L530、L538–540、L605、L629：协议只在步骤 3 加一，步骤 5、7 改了设备侧的行为却不加，子设备不会自动升级；「步骤 5 是子设备开库的第一次实测」不成立。
- `I3`（重要）L542–549、L454–455：回滚到步骤 5、6 的构建时，那个 Dispatcher 会自己恢复 Server 已经不认识的会话；hello 的 `sync` 只报有未确认内容的会话，Server 没法逐条回 `known: false`。
- `I4`（重要）L202–203：确认丢了就整条重推。Server 重启是这一期的主场景，每次都会全量重推在工作的会话，并给每条 item 发一次 `session.item.updated`。
- `I5`（重要）L338–344、L607、L611：触发器不在 drizzle 的快照里，以后重建表的迁移会把它悄悄删掉；对照测试用的库不是迁移出来的，查不到。
- `I6`（重要）L467：D10 的改动清单漏了读的一处。`turn.ts` 第 98 行把 payload 的 `input` 强转成数字去查 item，类型检查抓不到，照改之后所有 `input_unknown` 会被作废。
- `I7`（重要）L62–63、L640–641、L638–639：验收标准 4、5 的走查现在做不了（产品里没有直接给 Worker 送话、打断 Coordinator 会话的入口）；C2、C3 连着做会撞 5 分钟的自动恢复窗口。
- `I8`（重要）L292–294、L277、L480：代理的 `stop` 对旧会话怎么办没写，而升级时「走现有的 `end`」正好对每条旧会话调 `stop`。`I9`（重要）L595、L598：步骤 7 一个会话做不完，步骤 4 偏大，给了拆法。
- **建议** `S1`–`S8`：D23 性价比低（L161）、设备库里的凭据和备份文件的权限、给第 6 期留的三处、代理的 `waiting` 只对 `open` 和 `send`、`event:<id>` 不撞旧条目、本地 runner 漏的两处检查、走查补三点、`quick_check` 的耗时。
- **提交**：无（只读审阅）。**没验证**：没跑测试；没看 `apps/web`；没查 node；没读 `rl-att-mcp` 的结论；问题 11 的原始记录只抽查了 `W-1`、`W-long-1`、各运行的 `ECONNREFUSED` 次数，和报告一致。
- **交给协调者**：`B1` 要改 L126 写给用户的理由（结论 FULL 不变）；`I7` 验收标准 4 的字面是「给 Worker」，改成对 Router 说话要不要算改验收标准；`I2` 决定步骤 3、5 单独发不发之前先定协议在哪一步加。

---

## 阻断

### B1 设备库或 Server 库回到过去之后，没有对账规则

**出处**：L124–126（`synchronous = FULL` 的理由）、L187–193（事件的确认）、L202（游标由 Server 说了算）、L454–455（握手的 `sync`）。

**为什么**

spec 只考虑了两种不一致：Server 的库回到过去，或确认丢在路上（L202）。两种都只管副本的游标。还有三件事没有规则：

1. **设备库回到过去**。这是掉电时真会发生的情形。L124 自己写了 FULL「没有把磁盘缓存刷到盘上」，所以整机掉电丢的是设备库最后几秒的事务。而设备每次提交之后立刻推给 Server，这几秒的事务绝大多数**已经被 Server 确认过**。L126 写给用户的理由是「丢的只是还没推给 Server 的最后几条 item」，说反了。重启之后设备的 `as_outbox.id`、`as_items.id`、`change_seq` 都比 Server 记的小：
   - 新事件复用旧编号。Server 靠 `(会话, 种类, dev:<编号>)` 的唯一索引跳过已收到的（L191），同一条会话、同一种事件撞上同一个编号时，**新事件被当成重复丢掉**，Coordinator 永远收不到这次回合结束或会话结束。`as_outbox.id` 是全设备共用的自增：只有一条会话在忙时，掉电丢掉的编号和重启后新用的编号都是它的，种类相同就撞上。
   - Server 上标成 `done` 的命令，设备上对应的 item 或会话行没了。输入在 Thread 上显示已送达，设备上没有这条输入；整条会话是掉电前几秒才开的话，设备上根本没有它，Server 上它一直是「运行中」，要等下一条命令得到 `session_not_found` 才会被发现。
   - 整条重推时 Server 上编号比设备现有最大值还大的 item 没人删，之后被设备新生成的同编号 item 盖掉，时间线在用户眼前换了内容。
2. **Server 库回到过去时的事件**。设备收到确认就把事件标成已认领，不再推。Server 回到过去（主设备上 Server 和设备库在同一台机器，掉电时两边各丢各的；`vibench rollback` 恢复快照也是）之后，它没收到的那几条事件设备不会再给。welcome 里有 `eventId`（L455），但 spec 没写设备拿它做什么。
3. **现在的做法在设备这一侧没有这个问题**：`EventLog` 每条事件一次 F_FULLFSYNC，设备不会回退。所以设备库回退是这一期新带来的。

**建议怎么改**

- 握手时两个号都对一遍，规则写进「游标由 Server 说了算」：
  - `eventId` 小于设备上这条会话已认领的最大编号：把大于它的已认领事件改回 `ready` 重推（`as_outbox` 不清，行都在）。Server 回退、回滚都由它补上。
  - `eventId` 大于设备上这条会话最大的 outbox 编号，或 `replicaSeq` 大于设备的 `change_seq`：设备回退了。把 `sqlite_sequence` 里 `as_outbox`、`as_items` 的值和这条会话的 `change_seq` 抬到不小于 Server 给的号，再整条重推；`full: true` 的最后一帧让 Server 删掉这条会话里编号大于设备最大值的 item。
  - welcome 的 `sync` 里列了、设备上没有、Server 又不是 `pending` 的会话：设备在 `sessions.synced` 里报出来，代理按「设备上的记录丢了」处理（L277 现成的路）。
  - 设备回退的会话里，Server 标成 `done` 的 `send` 命令在重推后的副本里找不到这个输入 ID 的：代理写 `input_failed`。
- 步骤 6 的 property test 加两种故障：设备库回到任意一个更早的提交点、Server 库回到任意一个更早的提交点。断言不变：使用者不丢事件、不收重复事件。
- L126 的理由改成实际的后果。改了规则之后，用户看到的仍是「掉电丢最后几条，会话照常恢复」，结论 FULL 不用变。另一条路是设备库开 `fullfsync`（第 3 期量的是每条 1.1–1.7 ms），但第 3 期没能证明 Apple 的 SQLite 这时真的刷盘，不能单靠它。

### B2 Claude API 凭证的请求没有核对

**出处**：D19（L157）、问题 6 的表（L257）、协议的两种消息（L449–450）。

**为什么**

现在 Key 只在 Server 自己决定给某台设备启动某条会话时下发，用谁的 Key 由 Server 库里的 `claudeCredentialUserId` 定（Coordinator 填的是 `coordinator.createdBy`）。D19 之后变成设备发 `sessions.claude_api.request { requestId, userId }`，Server 用 `resolveClaudeApi(gateway, deviceId, credentials, userId)` 回答。这个函数只查连接受不受保护、这个用户配没配 Key（`apps/server/src/domain/claude-api-credentials.ts` 第 47–60 行），不查这台设备上有没有这个用户的会话。所以任何一台连着的设备可以报任意用户 ID 把那个用户的 Key 要走。单用户时，被攻破或出错的子设备拿到 Key 的时机从「有会话在它上面启动」放宽到「随时」；多用户、共享子设备时是越权。属于阻断标准里的「凭据外发」。

**建议怎么改**

- 请求按会话要：`{ requestId, sessionId }`。Server 核对三样再回答：这条会话是 Server 自己开在这台设备上的；它的 `provider` 是 `api`；它没死、Server 没把它标成 `known: false`。用哪个用户的 Key 从 Server 自己的记录取。
- 这份记录不能取副本的会话行：副本是设备推上来覆盖写的（D11）。开会话时把 `claudeCredentialUserId` 记在 Server 自己写、设备盖不到的地方（`as_replica_sync` 加一列即可）。
- 被拒的请求记日志（设备、会话 ID），不回 Key。示例消息在步骤 3 就要定，所以这条要在开工前改进 spec。

### B3 `sessions.stop` 没有键；没列出的错误码没有去处

**出处**：D16（L154）、问题 1 的错误码（L180）、`as_commands`（L354）、协议命令表（L431–436）。

**为什么**

- D16 说四条命令都按键幂等，设备「把执行过的键和结果记下来，重复的回原来的结果」。`send` 的键是输入 ID，`open` 是会话 ID，`interrupt` 带 `commandId`，`sessions.stop` 的 payload 只有 `sessionId`。实现者只能自己定，而最顺手的两种里有一种是错的：用固定的键，同一条会话的第二次停止会在 `as_applied` 里查到第一次的结果，不执行就回成功。
- 这条路径是现成的：结束 Coordinator（`commands.ts` 第 118–131 行，`router.stop` 加 `stopActiveWorkers`）→ 重开（第 135–140 行，`retry` 把话送给**同一条** Router 会话，它因为结束原因是 `stopped` 而回来）→ 再结束。第二次停止被吞掉，Router 的进程在 Coordinator 结束后接着跑。应急停会话同理，会等满 120 秒报 `session_not_stopped`。
- L180 把错误码分成「明确拒绝」和「没送到」两组，其余的没写。步骤 3 到 6 的 Dispatcher 对 `sessions.*` 回的正是不在表里的 `capability_unavailable`（L605）。每条会话的命令一次一条，队头的一条既不算失败也不算没送到，后面的全堵住。

**建议怎么改**

- `sessions.stop` 加 `commandId`，由代理写命令行时生成，作它的键；或者写明 `stop` 不进 `as_applied`、每次都执行（包的 `stop` 对已经停了的会话本来就是幂等的，`control.ts` 第 102–143 行）。二选一写进协议表。`interrupt` 的 `commandId` 由谁生成也补一句。
- 错误码给一条兜底的规则：不在两张表里的一律算明确拒绝，标 `failed`、记日志；`capability_unavailable` 单独写（见 `I2`）。

## 重要

### I1 `held` 放进 `reachable`，挡住的不只是启动

**出处**：L469（`gates.ts`）、L261（「Server 够得着」）、L257（Claude API）、L272（空闲时限）。

**为什么**

`reachable` 是「任何命令能不能发给这条会话」（`gates.ts` 第 17–20 行）。`pump` 在发停止、空闲释放的停止、打断、拒绝请求之前都先过它（`lane.ts` 第 34 行），收掉多余进程的 `kill` 也是（第 30 行）；`releaseIdle` 遇到 `gate() !== null` 就跳过（`idle.ts` 第 34 行）。照 L469 把 `held` 放进去：

- Server 不在时，已经记进库的停止发不出去，进程接着跑；Agent 发来的提问没人拒绝，会话卡在那个请求上；空闲释放不做。L272 写的是「设备上的会话包自己到点释放，Server 不在也照做」，两处矛盾。
- `held` 的第二个条件是「用 API 凭证而 `claudeApiReady` 为假」。凭证一次一用、启动时取走（D19），所以一条正在跑的 API 会话，表里平时是空的，`held` 恒真：每送一条输入、每次停止都先向 Server 要一次 Key。要来的 Key 没有启动来取，留在内存里，直到下一次启动才被用掉，这和 D19 的「每次启动都是 Server 当时的那一把」相反，记下的 `claudeCredentialVersion` 也是旧的。

**建议怎么改**

- `held` 只进 `gate`，不进 `reachable`：停止、打断、拒绝、`kill` 照发。
- 「要到凭证没有」只在启动前问（`status === 'starting'` 且 `startSentAt === null`），以及恢复队列的 `consider`。
- 「Server 够得着」对输入保留是对的：额度到点的那句「继续」如果在 Server 不在时发出去，Agent 会在没有工具的情况下开工，就是问题 11 量到的坏情形。写明这是有意的。
- 空闲释放定一个说法：推荐照 L272，`releaseIdle` 换一个不含 `held` 的判断。
- 步骤 4 的门的测试加：Server 够不着时，已经请求的停止照样发出、空闲到点照样释放、待拒绝的请求照样拒绝。

### I2 协议版本只加一次，子设备停在中间的版本

**出处**：L530、L538–540（升级的表）、L605（步骤 3）、L629（步骤 8 的验证）。

**为什么**

子设备只在协议版本不一致时才自动升级，「没有协议变化的普通发布不会自动触发下载」（`kb/docs/multi-device.md`「自动升级」；`self-update.ts` 只认 `server speaks protocol version N`）。spec 把协议加一放在步骤 3，步骤 5（Dispatcher 真的实现 `sessions.*`、建设备库）和步骤 7（切换）都不加。所以：

- 步骤 3 单独发布后，node 升到步骤 3 的 Dispatcher，之后不再动。L540「步骤 5 单独发布……这是子设备开库的第一次实测」不成立；L629「node 自动升级后在线、设备库建成」在步骤 3 发过的情况下也不成立。
- 步骤 7 上线后，node 仍然对 `sessions.*` 回 `capability_unavailable`，这个码代理没有归类（`B3`）。
- 这一期之后会话的规则都在设备上，「设备侧的行为变了但协议没变」会比现在常见得多，到第 6 期影响的是每天在用的 Issue 会话。

**建议怎么改**

- 步骤 5 再加一次 `PROTOCOL_VERSION`（Dispatcher 从「不会」变成「会」），或者把协议的加一从步骤 3 挪到步骤 5。两种都行，要点是主设备发出「会用 `sessions.*`」的版本时，子设备一定被换掉。
- 给 `packages/sessions/AGENTS.md` 或 `apps/dispatcher/AGENTS.md` 加一条规则（步骤 7 的文档清单里）：改了设备侧会话包对 Server 可见的行为，就加协议版本。
- hello 报 `sessionsStore.reason = 'not_implemented'` 的设备，代理对它的命令不重试、不记离线等待，直接让 `open` 失败并写明设备版本太旧。

### I3 回滚到第 5 期内的上一个版本时，设备会恢复 Server 不认识的会话

**出处**：L542–549（回滚）、L454–455（握手）。

**为什么**

L545–546 只想了两种上一个版本：第 5 期之前的（不碰设备库）、迁移数更少的（库不可用）。漏了最可能的一种：从步骤 7 回滚到步骤 5 或 6 的构建。那个 Dispatcher 带着完整的会话包和同一份设备库，启动时照常 `recoverAfterRestart`，连上后「Server 够得着」为真，就去恢复步骤 7 期间留下的会话；而那个版本的 Server 的 welcome 只给 `sync: []`（L605），设备对「没列出来的会话」怎么办没有规则。

另一个口子在 hello：`sync` 只列「有没确认的改动或没确认的事件的会话」（L454）。一条全部确认过、停在「等恢复」的会话不在里面，Server 的库回到过去之后没法对它回 `known: false`，设备照样恢复它。这一期它会因为 MCP 连不上而启动失败，自己停下（`ingest.ts` 第 266–281 行），代价是白起一次进程；第 6 期不带 MCP 的 Issue 会话不会自己停。

**建议怎么改**

- hello 的 `sync` 列出设备上所有没 `detached` 且（没结束，或在恢复队列里，或有未确认内容）的会话。
- 规则写成一句：设备只恢复 Server 在 welcome 的 `sync` 里列出、且 `known` 不为假的会话；没列出的按 `known: false` 处理。步骤 5 的 Dispatcher 就照这条做，步骤 3 到 6 的 Server 给 `sync: []` 时正好什么都不恢复。
- 「升级和回滚」的回滚一节补上「上一个版本是步骤 5、6 的构建」这一行，演练里加一次。

### I4 确认丢了就整条重推

**出处**：L202（游标）、L203（副本上的通知）。

**为什么**

L202 把「确认丢在了路上而 `as_changes` 里的记录还在」也算成不同，整条重推。会话在工作时 Server 重启，最后一两个确认丢在路上是常态，而这正是验收标准 1 的场景：每次 Server 重启，每条在工作的会话都要把全部 item 重推一遍（长会话几千条、几十 MB）。L203 又规定覆盖的 item 都发 `SessionChange` 的 `updated`，`coordinator-push.ts` 会给每一条发 `session.item.updated`（第 42–54 行），页面在每次 Server 重启后收到几千条推送。D23 等的 `sessions.synced` 也因此来得更晚。

**建议怎么改**

- Server 的 `replicaSeq` 落在设备的「已确认到」和 `change_seq` 之间（含两端）时，把它当成一次确认：删掉不大于它的 `as_changes`，接着推剩下的。只有它小于「已确认到」（Server 回退）或大于 `change_seq`（设备回退，见 `B1`）才整条重推。
- 覆盖写时只对内容真的变了的行发通知（比 `updated_at` 即可）。

### I5 触发器会被以后的迁移悄悄删掉

**出处**：L338–344（触发器）、L607、L611（步骤 4 的验证）。

**为什么**

触发器是手工加在 drizzle-kit 生成的语句后面的，不在它的快照里。SQLite 改列多数要重建表，drizzle-kit 生成的是「建新表、拷数据、删旧表、改名」，触发器随旧表一起没了，快照看不出来。第 6 期要给设备库加能力，几乎一定会碰到。步骤 4 的对照测试（L607）用的是测试设施直接建的表和触发器，不是迁移出来的库；L611 的核对只比生成的模块和 `drizzle/` 目录一样不一样。两个测试都会照常通过，而副本从那次迁移起静悄悄地旧着，这正是 D12 想避免的事。

**建议怎么改**

- 加一个测试：空库跑完全部 `DEVICE_MIGRATIONS` 之后，`sqlite_master` 里的表、索引、触发器和测试设施建出来的逐条相同（Server 那边有同样作用的 `apps/server/test/sessions-schema.test.ts`）。
- `openDeviceStore` 迁移完核对触发器都在，缺了按 D22 的「不可用」处理并写日志。
- `packages/sessions/AGENTS.md` 加一句：设备库的迁移重建 `as_sessions`、`as_items`、`as_reports` 时要把触发器重建一遍。

### I6 D10 的改动清单漏了读 payload 的一处

**出处**：L467。

**为什么**

L467 列的是**写**事件的各处。还有一处是读：`packages/sessions/src/turn.ts` 第 98–100 行，`releaseWaiting` 把 `input_unknown` 的 payload 写成 `(event.payload as { input: number }).input`，再用 `eq(asItems.id, input)` 查这条输入还是不是 `unknown`。payload 换成输入 ID 之后，这个强转让类型检查看不出问题，运行时拿字符串去比整数主键，永远查不到，事件被改成 `void`：所有等补发的 `input_unknown` 都被作废，Coordinator 不再知道有结果不明的输入。清单里另外没点名、但类型检查会报的两处：`control.ts` 第 114–126 行（`stop` 写的 `input_failed`）、`end.ts` 第 37–38 行（`lastEnd.queued.includes(item.id)`）。

**建议怎么改**：L467 补上这三处，写明 `releaseWaiting` 按「会话 ID + 输入 ID」查；步骤 2 的验证里点名 `input_unknown` 从等待到放行、到作废两条路各有一个用输入 ID 的例子。

### I7 验收标准 4、5 的走查做不了，C2、C3 会互相干扰

**出处**：L62–63（验收标准 4、5）、L640–641（C4、C5）、L638–639（C2、C3）。

**为什么**

- `2ed83f6b` 里没有任何产品入口对 Coordinator 的会话调 `interrupt`：`packages/coordinator/src` 里没有这个调用，`/api/sessions/:id/interrupt` 是 Issue 会话的。C5「打断一个在跑的 Worker」没有办法做。
- 给 Worker 送话只有 Router 调 `message_worker` 这一条路（`workers/registry.ts` 第 91–102 行），时机由模型定。C4 要求「送一句话后隔 0、50、200 毫秒杀 Server」，脚本控制不了。
- 自动恢复 5 分钟内只做一次（`recovery.ts` 第 99–105 行，`resumed_recently`）。C2、C3 用同一批会话连着做，第二次会得到 `recovery_failed`，看起来像这一期的 bug。

**建议怎么改**

- 验收标准 4 改用对 Router 说话的那条输入（用户发消息 → batch → `sessions.send`，脚本能卡准时机），或写明用 `sessions-real.ts` 之类的脚本经代理直接 `send`。标准的字面是「给 Worker」，要不要改字面请协调者定。
- 验收标准 5 写明怎么触发：没有产品入口时，用脚本经代理调 `interrupt`，Thread 上看那条 `worker.turn_end` 的结果是 `interrupted`；或者明说这一条只靠自动测试，等打断功能做了再走查。
- C2、C3 各用新开的 Coordinator，或中间隔 5 分钟以上，写进 `verification-steps.md`。

### I8 代理的 `stop` 对旧会话怎么办没写

**出处**：L292–294（问题 10）、L277（`session_not_found`）、L480（代理的 `stop`）。

**为什么**

L292 说旧会话「因为 `dead`，`send` 照现有规则同步拒绝，不会给它们排命令」。`stop` 不拒绝 `dead` 的会话（`control.ts` 第 102 行起）。L294 让启动时「走现有的 `end`」结束带旧会话的 Coordinator，而 `end` 对 Router 的会话和每个没归档 Worker 的会话各调一次 `stop`。照 L480，代理给每条旧会话写一行 `stop` 命令，送到设备得到 `session_not_found`，又走进 L277 的「设备上的记录丢了」。那条规则写的是「这台设备上有过正本、还没死的会话」，旧会话两样都不是，结果没有定义。

**建议怎么改**：写明代理的 `stop` 对 `origin = 'legacy'` 的会话只改副本行（和包对已结束会话的做法一样），不写命令；对 `origin = 'device'`、已经结束的会话照常写命令（设备上要取消它的自动恢复）。升级的测试（L644）加一条断言：结束带旧会话的 Coordinator 之后 `as_commands` 是空的。

### I9 步骤 7 一个会话做不完，步骤 4 偏大

**出处**：L595、L598、L623–628。

**为什么**

步骤 7 里有：Server 接线、第二次迁移、结束旧 Coordinator、D23、`API_VERSION` 和 Web、两个 inspect 命令、`sessions-real.ts`、把 Server 全部用会话包的测试换底座、八条验收的真实走查、升级和回滚的演练、十八份文档。它是冻结窗口，又必须一次合入。步骤 4 把设备库和迁移的生成、同步、命令执行、要凭证、清理、两道门、`onEvent('*')`、拒绝格式搬家放在一起，其中拒绝格式搬家（D21）还要改 `apps/server/src/agents/`。

**建议怎么改**

- 步骤 7 之前先合入不改行为的三件：测试的底座（放进 `@vibench/sessions/testing`，步骤 6 的对照测试本来就要它，Server 的测试提前换过去跑通）；两个 inspect 命令的 `--device-db`；D21 的拒绝格式搬家（可以和步骤 1–3 并行）。
- 步骤 7 只留切换本身（接线、迁移、结束旧 Coordinator、`API_VERSION`、Web 的一句、删 `runnerOf`）和它的测试；走查、演练、文档另起一个任务，在同一个冻结窗口里做完再一起发布。
- 步骤 4、6 并行时都要改 `schema.ts`（列的工厂）、`sessions.ts`、`index.ts`、`testing.ts`。把这四个文件的改动放进步骤 2（那一步本来就在拆 `SessionsApi`），4、6 就只各动自己的目录。

## 建议

- **S1 D23 可以砍掉或改成不等**（L161、L504）。Dispatcher 的重连退避是 1、2、4、8、16 秒、最长 30 秒（`connection.ts`）；Server 停 15 秒再起，设备多半要到第 31 秒才连上，这期间每次工具调用都等满 10 秒然后照旧读旧的副本。而它要防的事在这一期基本不会发生：工具调用总在回合进行中，回合号要读错，得有一个新回合在断线期间开始，这需要一条输入在 Server 不在时送达，`I1` 改完后 `held` 正好挡着。剩下的只是 `ask_user` 的来源链接偶尔缺一条。代价是接口多一个 `caughtUp`、每次 Server 重启后工具调用变慢、还要和 claude 的 MCP 时限对表（核对项 5）。保留的话，把这段分析和「多数时候会走到超时」写进理由。
- **S2 设备库里的凭据和备份**（L273、L278、L334）。`as_secrets` 没写什么时候删，建议会话 `dead` 时删、其余随 30 天清理。`VACUUM INTO` 的备份和 `.corrupt-<UTC>` 文件里也有 `as_secrets` 和原生事件，写明权限同样是 0600（`VACUUM INTO` 建的文件按 umask，默认别人可读）。
- **S3 给第 6 期留的三处**。welcome 给的 `serverUrl`、`idleTimeoutMs`、`autoResume`、`declineWords` 只在内存里（L263–264、L416），不靠 Server 的会话在没连上过时拿不到；`lane.ts` 第 104–113 行没有 `serverUrl` 就按 `no_server_url` 启动失败，带不带 MCP 都一样。「不堵第 6 期的路」一节加一句：第 6 期要把这份配置存进 `as_meta`，`no_server_url` 只对带 MCP 的会话判。另两处是 `I2`、`I3`。
- **S4 代理的 `waiting` 只对排着 `open` 或 `send` 的会话写**（L177、L481 写的是「有排着命令」）。现在只有启动和输入会开始等待（`lane.ts` 第 72–76 行），只排着停止的会话不会在 Thread 上多一条「等设备」。
- **S5 `as_replica_outbox` 的编号从旧 `as_outbox` 的最大值之后起**（L192）。重开的旧 Coordinator 的 Thread 里已有 `event:<旧编号>` 的来源，新表从 1 起会和它们同名。`source` 没有唯一约束，不会出错，只是排查时分不清；第二次迁移里把 `sqlite_sequence` 抬一下即可。
- **S6 本地 runner 和启动顺序漏的三处**。`dispatcher.ts` 的 `execute` 里在 `claudeAuthReapFailed` 时拒绝带 API Key 的启动（第 375–378 行），走本地 runner 不经过它，要在本地 runner 里补上。会话包的恢复要排在 `reapOrphans` 之后（L495 只写了「在连接之前」）。hello 里没有 `storeId`（库不可用）时不算「变了」，L277 补一句。Claude 的暂停检查不受影响：`sdk-driver.ts` 在起进程、发 query、送输入、回答之前各自 `assertAllowed()`，走本地 runner 不会绕过；代理的配置也在 driver 里，没有变。
- **S7 走查补三点**（L637–639、L626）。C1 让至少一个回合在停机期间结束，才真的走到「事件攒在设备上、回来后补交」；现在的写法里三条会话都跨过停机接着跑，这在改前就能通过。C2 加一次 `stack dispatcher kill`（SIGKILL），`as_runs` 的补报和孤儿清理是新代码。`sessions-real.ts` 写明四个场景都跑。
- **S8 `quick_check` 的耗时**（L276）。每次启动都做，第 6 期设备库到几百 MB 时要几秒。这一期不用改，记进第 6 期。

## 逐条对照

**「必须保持不变的行为」**（L43–48）

| 条 | 结论 |
|---|---|
| Thread、时间线、六个 component 的内容不变 | 成立，条件是 `I6` 改掉（否则少 `input_unknown` 的条目）。会话时间线里排队的输入晚出现，spec 已标出要问用户 |
| 等待和恢复照现在的规则 | 设备离线、Claude 暂停、额度到点成立；空闲释放在 Server 不在时的行为要按 `I1` 定；代理的 `waiting` 见 `S4` |
| 换掉的旧会话的事件和工具调用不算数 | 成立，Coordinator 的判断没动 |
| 设备页列出进程、可以结束 | 成立（两个 manager 都算，L269） |
| Issue 的会话完全不动 | 成立。步骤 1 改的是共用的 `SessionManager`，测试写了 |
| 版本不一致时停下并提示升级 | 机制没动，但见 `I2`：版本一致、行为不一致的情形没有人管 |

**Claude 代理和凭据**：代理和暂停不会被绕过（`S6`）。凭据见 `B2`、`S2`。MCP 凭据落在设备库里（D20）和现在放在进程环境里是同一个值，可以接受。

**验收标准**（L635–645）

| 标准 | 证明够不够 |
|---|---|
| 1 | 自动测试够（加上 `B1` 的两种故障）；走查见 `S7` |
| 2、3 | 够，注意 `I7` 的 5 分钟窗口；`S7` 的 SIGKILL |
| 4 | 自动测试够；走查按现在的写法做不了（`I7`） |
| 5 | 走查做不了（`I7`） |
| 6 | 够。空闲释放的走查建议加一次「Server 停着时到点」，对应 `I1` |
| 7 | 够 |
| 8 | 够，加 `I8` 的断言。「逐条和升级前相同」的「升级前」指快照那一刻：停 Dispatcher 时旧 Server 可能还会往 Thread 上写结束的条目 |

**不堵第 6 期、Q7 的清单**：对着 13 项看过，没有堵死的；`S3` 的三处要在第 6 期开工前处理。除 D23 外没有明显的过度设计。

## 核对过、和代码对得上的

- D7 的行号和时序（`session-manager.ts` 第 150–158、185–196 行）。
- 问题 3 的表里包外用会话包的各处；`coordinator-views.ts` 直接读 `asSessions`（第 208–210 行）。
- 改 item 的九处、五个文件（`attribution.ts` 四处、`ingest.ts`、`context.ts`、`store.ts`、`lane.ts`）；包里没有删 item 的代码，触发器只管插入和更新是够的。
- 「离不开 Server」的条件写在会话行上（`launch.mcpServers[].required`、`provider`）；K28 的检查在 `ingest.ts` 第 266–281 行。
- `recordQuota` 只用事件的 `seq` 和 `ts`，`as_reports` 带这两样就够，而且它本身按时间和 `seq` 去重。
- 输入的 item 编号没有进 HTTP 契约和 Server 的读模型，D10 不用加 `API_VERSION`。
- `reapOrphans` 以登记为准，事件日志里的 pid 只是给旧版本兜底。
- `stack` 有 `server kill`、`dispatcher restart`、`dispatcher kill`。
- 问题 11 的报告和原始记录对得上（抽查见摘要）。

## 没核对的

- `apps/web`（只有一句文字的改动）。
- node 的系统和 SQLite 版本（任务不让动）。
- `rl-att-mcp` 的结论和附件与 Artifact 合入后的实际代码；「开工前要核对」的十项本身写得对，没有逐项预演。
- spec 里的做法都没有实现过，上面的判断来自读代码和推演，没有跑任何测试。
