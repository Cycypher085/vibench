---
created: 2026-12-19
tags:
  - coordinator
  - worker
  - prompts
---

# Worker 之间直接发消息，中途通知改成叫醒 Coordinator

## PRD

### 背景

几个 Worker 并行改相邻的代码时，需要互相说一声：我改了哪些文件、提交号是多少、这个失败我已经修了。现在它们之间没有渠道，只能用「中途通知」（`notify_router`）把话发给 Coordinator，写上「请转告某某」。中途通知不叫醒 Coordinator，要等别的事把它叫醒才送到，所以这些话常常晚到，说给 Coordinator 自己的话也一样晚到，失去了及时调整的作用。

2026-12-16 只读查了 live 上全部 39 条中途通知（「Coordinator 机制优化」「Coordinator 使用问题响应」和 另一项目的「减少刷新与状态边界：收尾二期」三个 Coordinator）：

- 至少 13 条其实是说给另一个 Worker 的，有几条直接写着「没有直发 Worker 的工具，请转达」。
- 从发出到送进 Coordinator，中位数 2.5 分钟，15 条超过 5 分钟，最长 32 分钟。
- 「机制优化」里 T1、T2 并行时，三条互相提醒的话在 T1 交回时才一起送到，一条也没被转发；其中两条内容相反（一个说「我已修好」，另一个两分钟后说「请对方去修」）。
- Coordinator 自己 7 次叫 Worker「和它协调」「告诉它你改了哪些文件」，而 Worker 做不到。
- 说给 Coordinator 的 26 条里，10 条和发送者自己的最后回复同一批送到，没有更早；有 Worker 用它请求授权，等了几分钟没人处理。及时送到的那一次有明显的用处：T3 中途说接口已提交，T4 因此早开工约 23 分钟（E:74）。

2026-12-19 又看到一种：要找的 Worker 还没开。「交接：Vibench 小范围发布收尾」的 Coordinator 里，做 T20 的 Worker 在 22:06 发通知「请 T22 在……传入……」（E:421），而做 T22 的 Worker 22:35 才开；一分钟后的 E:422 是说给还没开的 T19、T21 的。这种话没有人可以直接发，只能交给 Coordinator，由它带给后来的 Worker。

给 Worker 的说明里也没有写它的回复会送到哪里，所以它不知道「结束回合、写在回复里」就是找 Coordinator 的正路。

这改了两条以前的决定：「Worker 之间不直接发消息」（`kb/docs/coordinator/brainstorm-2.md` D13；`kb/docs/coordinator/alternatives.md` 第 1 条写的重启条件「经 Coordinator 中转成了明显的延迟」已经满足），和「中途通知只知会、不叫醒」（`kb/docs/coordinator/foundation/11-main-loop.md`「Worker 在回合中」）。

### 目标

Worker 要找另一个 Worker 时直接发消息，几秒内送到。Worker 中途有事要 Coordinator 现在处理时，通知会马上叫醒它。每件事该走哪条路，说明里写清楚。

| Worker 要做什么 | 渠道 |
|---|---|
| 找另一个 Worker | 直接发消息（默认允许）。发不出去或对方还没开，交给 Coordinator |
| 找 Coordinator：做完了，或者不拿到答复就没法继续 | 结束回合，写在最后的回复里 |
| 找 Coordinator：这件事要它现在处理，自己还能接着做 | 中途通知，会叫醒它（默认不接收，要在开工时打开）。没打开就写在最后的回复里 |
| 只是记进度 | Task 的 note（现有，不变） |

### 功能与交互

**1. Worker 互发消息（新增）**

- 同一个 Coordinator 里，任何未归档的 Worker 都能给任何其他未归档的 Worker 发消息，不看 role，也不看 Task。
- 消息排进对方的会话。对方正在工作：通常在当前回合里读到，不打断它。对方空闲：它为这条消息开始一个新回合。发送方得到的回执只说「已排进去」，不保证对方已经读到。
- Coordinator 看得到每一条，但不会因为这条消息被叫醒。空闲的对方处理完、回合正常结束时，照常叫醒 Coordinator，回合记录指回那条消息。
- 发不出去就不发，也不排队，并告诉发送方原因：对方已归档、被用户接管、有更早的话在排队、会话刚出故障、名字不存在，或者发给了自己。
- **谁负责把话带到**：发得出去的，Worker 自己发，Coordinator 不再转一遍。发不出去的，以及要找的 Worker 还没开的，Worker 告诉 Coordinator，由它接手：转给对方，等对方被交回，或者在开出那个 Worker 时带上。
- 消息排进去之后才发现没送到或者不确定送到没有：叫醒 Coordinator，告诉它是谁发给谁的哪一条，由它决定要不要再发。
- 消息只用来协调：共用的文件、接口、提交、测试结果。改派工作、改 Task 的范围、验证结论仍然交给 Coordinator；不发「收到」「谢谢」。这几条写在给 Worker 的说明里，程序不拦。
- 被用户接管的 Worker 也能给别人发，这条消息 Coordinator 照常看得到。

**2. 中途通知改成叫醒 Coordinator**

- Worker 发出中途通知后，Coordinator 马上处理：它空闲就立刻开始一轮；它正在一轮里，这一轮结束后接着处理。不再等别的事把它叫醒。
- Worker 发完接着做，不等答复。Coordinator 要回话就给这个 Worker 发消息，Worker 还在工作时通常在当前回合里收到。
- 它只用于「要 Coordinator 现在处理、自己还能接着做」的事：一个会影响别人的发现、一个还没开工的 Task 必须知道的事、可以让别的工作提前开始的结果。进度记 Task 的 note；找别的 Worker 直接发消息；做完了或者不拿到答复就没法继续，结束回合。
- 每条通知让 Coordinator 多跑一轮。不限流。
- 只有会叫醒的这一种，不分「叫醒」和「不叫醒」。
- 被用户接管的 Worker 发的通知，Coordinator 照常看得到，也照常被叫醒。
- 旧 Thread 里已有的中途通知照常显示。

**3. 两个开关，都在开工时可选**

| 开关 | 默认 | 另一个取值 | `coordinator.yaml` 里的键 |
|---|---|---|---|
| Worker 中途通知 | 不接收 | 接收 | `coordinator.notify`（现有的键，默认值从接收改成不接收） |
| Worker 互发消息 | 允许 | 不允许 | `coordinator.worker_messages`（新增） |

- 开工时可以各自只为这一次改：桌面 Deck 的开工选项里两行，手机新建菜单里两项。不改就按配置文件，配置文件没写就按上表的默认。
- 开工之后在名字卡片里看得到两项现在的值，以及各自是按配置文件还是这次单独选的。想改就告诉 Coordinator，和「读项目」一样。中途改只保证对之后新开的 Worker 生效。
- 互发消息不允许时：Worker 没有这个工具，要告诉别的 Worker 的事交给 Coordinator 转；Coordinator 也被告知要自己转。
- 中途通知不接收时：Worker 没有这个工具，说明里也不提，要找 Coordinator 就写在最后的回复里。
- **已经建好的 Coordinator**：互发消息按允许。中途通知沿用它自己存着的值，不跟着新默认变。live 上现在开着的 6 个 Coordinator 存的都是「接收」，发布后它们的中途通知开始叫醒 Coordinator；不想要就告诉那个 Coordinator 关掉。

**4. Worker 知道回复送到哪里**

给每个 Worker 的常驻说明里写明：

- 有一个 Router 在管这个 Coordinator 的工作，每个回合最后的回复会立刻送到它那里，回合中途写的话它看不到。需要决定、授权或者要它安排什么，就结束回合，写清楚要什么、还剩什么没做。
- 中途通知开着时：有事要 Router 现在处理、自己还能接着做，用中途通知，不用等到最后的回复。
- 要和别的 Worker 协调，自己给它发消息；发不出去或对方还没开，告诉 Router（互发消息关着时：一律告诉 Router，由它转）。别的 Worker 发来消息需要回话时，也用发消息回它：最后的回复是给 Router 的，对方收不到。
- 用户可能直接在这里和它说话并接管它，接管期间它回复用户的话不送给 Router；它发给别的 Worker 的消息和发出的中途通知，Router 任何时候都看得到（只提它当时有的那种工具）。

接管和交回时不另外通知 Worker。

**5. 显示**

- Thread 上，一条互发的消息标着「甲 发给 乙」，带时间，两个名字都能点到对应的 Worker，点乙到的是收到这条消息的那条会话。正文和中途通知一样显示：短的直接看到，长的折起来可以展开。它和中途通知一样按时间排。
- Coordinator 自己回看记录、写 Recap 时读到的也是「甲 发给 乙」，不会当成发给它的。
- 乙的会话里，这条输入标「另一个 Worker 发来的话」，正文第一行是发送方的名字。
- 中途通知在 Thread 上的样子不变。
- 手机和桌面一致。

### 不做的事

- 轮次上限、限流。两个空闲的 Worker 来回发消息、Worker 频繁发中途通知，都会让 Coordinator 多跑，先靠说明约束。
- 按 Task、role 或 Coordinator 的授权限制谁能发给谁。
- 程序替 Worker 排队或补发发不出去的消息。这些由 Coordinator 接手。
- 把一条回复的全文转给另一个 Worker、成对创建 Worker（`alternatives.md` 第 1 条剩下的部分）。
- 给中途通知留一种不叫醒的用法。
- 接管、交回时通知 Worker。
- 把已经建好的 Coordinator 的中途通知统一改成不接收。
- 跨 Coordinator 发消息。

### 验收标准

1. 两个并行的 Worker，甲给正在工作的乙发消息：Thread 上马上有一行「甲 发给 乙」；正常情况下乙在当前回合里读到；Coordinator 的回合数没有因此增加，下一批里带着这条消息。
2. 甲给空闲的乙发消息：乙开始一个回合，回合结束后 Coordinator 被叫醒，回合记录指回这条消息。
3. 乙已归档、被用户接管、有更早的话在排队时，甲的消息没有发出，Thread 上没有这条记录，甲被告知原因。接管期间乙和用户说的话没有出现在给 Coordinator 的任何一批里。
4. 开工时互发消息选「不允许」：Worker 的工具里没有发消息的工具，它的说明里也不提；名字卡片显示「不允许」并标明是这次选的。
5. 开工时什么都不选：Worker 能互发消息，没有 `notify_router`，说明里也不提它；名字卡片上中途通知显示「不接收」。
6. 开工时中途通知选「接收」：Worker 中途发通知后，Thread 上马上有这一条；Coordinator 空闲时几秒内开始一轮，不需要别的事叫醒它；Coordinator 正在一轮里时，这一轮结束后接着处理；它回给 Worker 的话，Worker 在当前回合里收到；Worker 最后的回复照常另算一条。
7. 配置文件里写 `worker_messages: false`、`notify: true` 后不带选项开工，按文件来；两个键都不写，按默认。
8. 发布之前建好、仍然开着的 Coordinator：存着「接收」的仍然有中途通知，而且开始叫醒；新开的 Worker 能互发消息。
9. 一个 Worker 做到一半需要授权、不拿到就没法继续：它结束回合，回复里写清要什么、还剩什么，Coordinator 立刻处理。
10. 桌面开工选项、手机新建菜单、名字卡片三处，两个开关的名字、取值和说明一致，默认值对得上。
11. 消息被拒，或者要找的 Worker 还没开：发送方把要带的话告诉了 Coordinator（最后的回复，或者开着的中途通知），Coordinator 把它带到（转给对方，或在开出那个 Worker 时写进给它的话里）。已经直接送到的消息，Coordinator 没有再转一遍。
12. 消息排进去之后没送到，或者不确定送到没有：Coordinator 被叫醒，读到的记录写明是谁发给谁的，并指回那条消息。
13. 工作报告：空闲的 Worker 因为别的 Worker 的消息开始的回合计入它的工作时间；发给正在工作的 Worker 不重复计。
14. 旧 Thread 里的中途通知显示和以前一样。

## Tech Design

### 方案

Worker 多一个工具 `message_worker`，把话经现有的 Worker 输入通道送给对方，并在 Thread 上记一条 `worker.message`（`to` 是对方的名字，`expects` 是 `info`）。`notify_router` 留着，记的 `worker.message` 从 `info` 改成 `act`，现有的叫醒规则（待送的里面有 `reply` 或 `act` 就叫醒）自然让它叫醒 Router。两个开关走同一条路：配置文件 → 开工时覆盖 → 存在 Coordinator 的 `features` 上；`notify_router` 的默认值从开改成关，`worker_messages` 默认开。

| | 决策 | 理由和被否决的备选 |
|---|---|---|
| K1 | 互发消息在同一 Coordinator 内全部开放，程序只拦发不出去的情况 | live 上要沟通的几乎都是并行做不同 Task 的 Worker（T1/T2、T3/T4、T21/T22、T26/T27）。否决「只限同一 Task」（会漏掉上面全部）和「由 Router 授权」（先开的 Worker 要事后补授权，Router 忘了就回到现状） |
| K2 | 互发的消息对 Router 是 `info`，对方的回合结束照常叫醒 | 用户在 `brainstorm-9.md` 定过：以后 Worker 能互通，返回的消息仍然都告诉 Router，不做复杂判断，代价最多是它多跑一个 turn |
| K3 | 互发的消息沿用 `worker.message`，不加新的 entry 种类和表 | 它本来就是「Worker 在回合中发的一句话」，`to` 以前固定是 `router`。否决记成 `worker.call`：那一种不送给 Router |
| K4 | 工具和 Router 的同名，叫 `message_worker`，参数只有 `name`、`message` | 两边的提示词用同一个词，Router 说「用 message_worker 告诉它」时 Worker 找得到。两张工具表本来就分开（`ctx.tools`、`ctx.workerTools`）。否决 `message_peer` |
| K5 | 发不出去不排队、不留记录，当场告诉发送方；没带到的话由 Router 接手 | 工具的拒绝、Worker 的常驻说明、Router 的提示词说同一条分工：发得出去 Worker 自己发，发不出去或对方还没开告诉 Router，Router 只带没送到的。否则两边都以为不归自己管。排队要多一种 `held` 状态和补送逻辑 |
| K6 | 回执只说「已排进去」；排进去之后才失败的，沿用现有的 `input_failed`、`input_unknown` 记录叫醒 Router | 工具返回时只知道输入已提交（`sendToWorker`），对方在跑长命令、等额度、恢复会话时不一定在当前回合读到。发送方那时可能已经结束回合，所以告诉 Router，不告诉发送方 |
| K7 | `notify_router` 留着，记成 `act`，叫醒 Router；只有这一种，没有不叫醒的用法 | 用户定的：通知等很久才被处理，就失去了及时调整的作用。`act` 的含义就是「要处理」，不用新规则。否决加一个「要不要叫醒」的参数：选项越多 Agent 越容易选错；不值得叫醒的事已经有 Task note 和最后的回复 |
| K8 | 两个开关都放在配置的 `coordinator` 一节：`notify` 默认关，`worker_messages` 默认开 | 用户定的默认值。和 `read_project` 同一节同一条路，`worker_messages` 每一处照 `notify` 加一个并列的。否决把 `worker_messages` 放进 `worker` 一节：那一节只有默认模型，开工覆盖和重新读取都只认 `router` 这一节 |
| K9 | 已经建好的 Coordinator 沿用存着的 `notify_router`，不回填、不迁移；没有这个键的按关，没有 `worker_messages` 键的按开 | 改默认只影响之后新建的，和 Agent 配置按快照是同一条规矩。代价见风险 6。否决迁移成全关：用户要的正是这些通知被及时处理 |
| K10 | 接管、交回不通知 Worker，只在常驻说明里写一句 | 附在用户的话上违反「用户写的内容原样发送」；不带总结的交回不给 Worker 送任何输入，它会一直以为自己还被接管。否决由程序各发一条通知：Worker 空闲时会为此多跑一个回合，还会让只有用户说话的回合不再满足隐藏条件 |
| K11 | 规则写全在工具说明和每条消息的开头里，不只靠常驻说明 | 发布前开的 Worker 恢复后拿得到新工具表，但常驻说明一直是开它时的那份（见风险 1） |
| K12 | 拒绝回执统一说「tell the Router」，不跟着开关变；工具说明和常驻说明按两个开关裁剪，关着的工具不出现在任何一句里 | 回执是运行时拼的，分叉多了容易漏。说明是开会话时定的，`ToolDef.describe` 本来就能按 Coordinator 的配置出说明。提到一个不存在的工具比多几种组合更糟 |
| K13 | 两个开关运行时只认 `features`：工具表、Worker 的说明、Router 的提示词都从 `featureOn` 取。`preference.router` 里的两项只用来显示，读出时补齐缺的键 | live 上开着的 6 个里有 5 个的 preference 快照没有 `workerMessages`。两处各自推导会出现 Router 以为能互发而 Worker 没有工具 |
| K14 | 被拒的互发消息在 Thread 上不留记录，也不进「回合记录在路上时被拒的调用」那份名单；拒绝时已经观测到的 Worker 死亡和失败照常记账 | 那份名单是给 Router 看它自己哪些调用被拒了的。失败记账是 `packages/coordinator/AGENTS.md` 的硬规矩，不能跟着拒绝一起回滚 |

另一种思路没有采用：让 Worker 读对方的回合记录来代替发消息（[《Why We Need Multi-Agents?》读后启发](../notes/2026-12-13-why-multi-agents-insights.md) 第二节第 2 条）。live 上的消息大多是「我刚提交了、请保留这三行」这类要对方现在知道的事，对方不会恰好这时去读。

### 数据变动

不加表，不加列，没有迁移。

- `crd_entries`，`kind = 'worker.message'`：
  - `to` 是一个 Worker 的名字：互发的消息，`expects` 是 `info`，`links` 是 `[发送方, 对方]`。`input_session`、`input_id` 填对方那条输入，`session_id`、`turn` 仍是发送方的。
  - `to` 是 `router`：中途通知。新写的 `expects` 是 `act`；以前写的是 `info`，不改。
- `crd_entries`，`system.event` 的 `input_failed`、`input_unknown`：内容里多一个可选的 `from`（发送方的名字），只在这条输入恰好是一条互发的消息时有。
- `crd_coordinators.features`：多一个键 `worker_messages`（布尔），没有这个键按 `true`。`notify_router` 没有这个键从按 `true` 改成按 `false`，存着的值照用。
- `crd_coordinators.preference`（快照）：`router` 多一个 `workerMessages`，旧快照没有它，读的时候按 `true`。`router.notify` 存着的值照用。
- 配置文件 `coordinator.yaml`：`coordinator` 一节多一个可选的布尔键 `worker_messages`。内置配置改成 `notify: false, worker_messages: true`。
- 会话输入的 `origin` 多一个取值 `coordinator_worker`。协议里 `origin` 是自由字符串（`packages/protocol/src/commands.ts`），协议版本不变，Dispatcher 和子设备不用升级。

### 接口变动

**HTTP**（`API_VERSION` 加一，写这份 plan 时是 152，实现时在当时的 master 上取下一个号）

| 位置 | 变动 |
|---|---|
| `CreateCoordinatorInput.features`（`DeckStartInput` 继承它）、`POST /api/coordinators` | 加可选的 `worker_messages: boolean`。`notify_router` 不带时的结果变了：按配置文件，文件没写就是关 |
| `meta.features` | 一定带 `worker_messages` 和 `notify_router` 两个算好的值 |
| `CoordinatorPreference.router` | 加 `workerMessages: boolean`，旧快照读出时补成 `true`，响应里一定有。`overrides[].path` 多一个取值 `router.workerMessages` |
| `CoordinatorEntry` 的 `worker.message` | `to` 可以是 Worker 的名字，这时 `inputSession` 有值；`to` 是 `router` 的新记录 `expects` 是 `act` |
| `SystemEvent` 的 `input_failed`、`input_unknown` | 加可选的 `from: string` |
| `MessageOrigin`（`packages/http/src/sessions.ts`） | 加 `coordinator_worker` |

**Worker 的工具 `message_worker({ name, message })`**

- 只在 `featureOn(coordinator, 'worker_messages')` 时列出和接受；所有 Worker 都有，包括 `fullContext`、只读和独立检查的。
- 参数是 `z.strictObject({ name, message })`：照 Router 的同名工具多传一个 `task` 会报参数错，不会被悄悄丢掉。`name` 的说明 `The Worker to message.`，`message` 的说明 `What that Worker needs to know.`，空白时 `Write a non-blank message.`
- 成功时不记 `worker.call`，它自己写那条 `worker.message`。
- 说明：

  > Send a message to another active Worker of this Coordinator, to coordinate work that touches both of you: shared files, interfaces, commits, test runs. The message is queued for it: a working Worker gets it during its turn, an idle one starts a turn for it. The Router sees every message, also while the user has taken you over, and is not woken by it. Do not assign or change work, report a verdict or acknowledge a message this way; those go to the Router. Do not wait for an answer: if one comes, it arrives as a message from that Worker. When a message is refused, or no Worker has that work yet, tell the Router what must be passed on. Use list to see the Workers.

- 返回：`Queued for <name>. Do not resend it or wait for a reply.` 对方在不在工作都是这一句，不说它已经读到。
- 拒绝：`Not sent: <原因>. If this must reach <name>, tell the Router and it will pass it on.` 原因是下面之一。另有两句单独的：发给自己 `You cannot message yourself.`；名字不存在 `No Worker is named <name>. Use list to see the Workers.`（名字写错先自己查，不推给 Router）。
- 被拒时 Thread 上不留这条消息（K14）。

  | 情况 | 原因 |
  |---|---|
  | 已归档 | `<name> is archived` |
  | 现在没有会话 | `<name> has no session right now` |
  | 被用户接管 | `the user has taken over <name>` |
  | 有更早的话在排队 | `<name> has earlier input waiting` |
  | 上一回合的记录还在路上 | `<name>’s session has just changed; try again in a moment` |
  | 连续失败到上限 | `<name> keeps failing and takes no messages` |

**对方收到的输入**：`origin` 是 `coordinator_worker`，原文不改、不截断，前面一行由程序加：

```
Message from Worker <发送方>. To answer, use message_worker; your final reply goes to the Router.
<原文>
```

怎么回话写在每条消息的开头，是因为空闲的对方被这条消息叫起来后，很容易把答复写进最后的回复，而那只送给 Router，Router 又被告知不要重转，结果发送方永远收不到。发布前开的 Worker 读不到新的常驻说明，只有这一行跟得到它。

**排进去之后才失败**：设备报这条输入没送到（`input_failed`）或不确定（`input_unknown`）时，照现有规则记一条给 Router 的 `system.event`（`act`，叫醒它），指回那条 `worker.message`。

- 这条输入恰好对应一条互发的消息：记录带 `from`，文字从「The instruction was not delivered.」（那是说 Router 自己的话）改成 `The message from <发送方> was not delivered.` / `may not have been delivered.`，后面照旧跟错误原因。
- 这条输入对应不止一条记录（对方换会话时，没送到的话会并进同一条简报输入，里面可能有 Router 的、用户的和别的 Worker 的）：不带 `from`，用原来的通用句，靠指回的那几条记录说明是哪些。
- 发送方不另外通知。

**Worker 的工具 `notify_router({ message })`**

- 只在 `featureOn(coordinator, 'notify_router')` 时列出和接受，现在要存的值是 `true` 才算开。
- 记的 `worker.message` 的 `expects` 从 `info` 改成 `act`。别的不变：不记 `worker.call`，`message` 不能是空白，Router 重试原来那一批时不插进新的通知。
- 说明（现在写的是「goes into the next batch without waking the Router」）：

  > Tell the Router something it must act on now while you keep working: a finding that changes other work, something a Task with no Worker yet depends on, a result that lets other work start. It wakes the Router. It returns no answer; if the Router responds, its message reaches you during your turn. Do not use it for progress (use add_task_note) or for what you can send another Worker yourself. If you cannot continue without an answer, or have finished, end the turn with your reply.

- 互发消息关着时，说明里去掉「or for what you can send another Worker yourself」这半句（用 `ToolDef.describe` 按 Coordinator 出说明）：那时请 Router 转话正是它的用途。
- 参数说明：`What the Router must act on now.`
- 返回：`Sent. The Router is woken for it. Keep working; if it responds, its message reaches you during your turn.`

**Worker 的常驻说明**（`workerAppend`，接在名字和 role 之后，按两个开关拼）

| 段 | 什么时候有 | 文字 |
|---|---|---|
| 1 | 总有 | `A Router oversees this Coordinator’s work. The final reply of each turn goes to the Router right away; it does not see what you write mid-turn. When you need a decision, an authorization or something arranged, end the turn and say what you need and what work remains.` |
| 2 | 中途通知开 | `When the Router must act on something now and you can keep working, tell it with notify_router instead of waiting for your final reply.` |
| 3 | 互发消息开 | `To coordinate with another Worker, message it yourself with message_worker. When the message is refused, or the Worker it is for is not open yet, tell the Router what must be passed on. To answer a Worker’s message, use message_worker too: your final reply goes to the Router, not to that Worker.` |
| 3 | 互发消息关 | `To tell another Worker something, tell the Router; it passes it on.` |
| 4 | 总有 | `The user can also talk to you here and may take you over. While taken over, your replies to the user are not sent to the Router.` 后面按开关接一句，两个都关就不接：两个都开 `What you send with message_worker or notify_router always is.`；只开互发（默认）`What you send with message_worker always is.`；只开通知 `What you send with notify_router always is.` |

第一条输入和换会话简报里现有的那句「Use notify_router only for a finding the Router should know while you keep working…」删掉，它的意思已经在第 1、2 段和工具说明里。措辞可以为了和现有句子不重复而调整，意思不变。

**Router 的系统提示词**，加在「A message reaches a working Worker during its turn…」那一段后面：

- 互发消息开：`Workers can message each other with their own message_worker. When their work overlaps, tell each whom to coordinate with and leave the exchange to them. Their messages reach you as info addressed to the other Worker; do not send those again. Pass on only what did not get through: what a Worker asks you to pass on, and a message reported as not delivered or possibly not delivered. Act on a delivered one only when it changes assignments, scope or what the user must decide.`
- 互发消息关：`Workers cannot message each other. When one needs to know something from another, pass it on yourself.`
- 用哪一句由 `featureOn(coordinator, 'worker_messages')` 定，开会话时显式传给 `routerSystemPrompt`，不从 `preference` 里猜（K13）。
- 中途通知不往系统提示词里加句子。怎么处理跟着每一条通知走（见下一条），这样中途打开开关也读得到。

**Router 读到的 batch**

- 互发的消息：头上带 `to="<对方>"`、`expects="info"`，正文就是原文（按现有上限截断），前面不加说明行。
- 中途通知：头上是 `expects="act"`。正文前面的说明行，新的（`act`）是 `Sent mid-turn; the Worker kept working. If it needs a response, send it with message_worker.`；以前写下的（`info`）保持原来那句「Sent mid-turn while the Worker was still working.」。Router 换会话的简报里只留前半句事实，不带「要回话就……」：那些通知早就处理过了，带着指令会让新会话重复回一遍。
- 只有中途通知的一批算一次要处理的输入（`control/delivery.ts` 里 D245 的判断：全是 `info` 的一批不算新的决定，`act` 算）。
- Router 回看记录时读到的一行（简报、`list entries`、`read_status` 的最近记录，`pnpm coordinator:inspect thread` 也用它）：互发的消息写成 `@甲 to @乙`，现在对 Worker 的记录一律只写 `@甲`，会被读成发给 Router 的。写 Recap 用的材料同样带上收件人。

**配置说明**（给 Router 的 `set_preference` 字段说明、初次配置的说明正文、配置示例、当前配置的那一行）：`notify` 的解释改成「lets Workers wake you mid-turn with notify_router」，加 `worker_messages`「lets Workers message each other」；示例写 `notify: false, worker_messages: true`；当前配置那一行写 `notifications on/off, Worker messages on/off`，读旧快照时缺 `workerMessages` 按 on。

**界面文字**

| 位置 | 文字 |
|---|---|
| 两个开关的名字（三处共用） | Worker 中途通知；Worker 互发消息 |
| 取值，默认在前 | 不接收、接收；允许、不允许 |
| 名字卡片里 ⓘ 的说明：中途通知 | **Worker 中途通知**：接收时，Worker 做到一半遇到要 Coordinator 现在处理的事可以先告诉它，Coordinator 会马上开始一轮来处理，不用等 Worker 做完。每条通知多用一轮的额度。 |
| 名字卡片里 ⓘ 的说明：互发消息 | **Worker 互发消息**：允许时，Worker 之间可以直接互相发消息来协调，比如告诉对方自己改了哪些文件。Coordinator 看得到这些消息，但不会因此开始新的一轮。 |
| 手机首页开工摘要 | 「 · 接收中途通知」「 · 不接收中途通知」（现有）；「 · 允许 Worker 互发消息」「 · 不允许 Worker 互发消息」 |
| Thread 上互发消息的一行 | 「甲 发给 乙」，正文沿用中途通知的 `LongWords` |
| 会话里的输入来源，写在气泡上方 | 另一个 Worker 发来的话 |
| Worker 步骤和「正在做什么」里的工具名 | `message_worker` 显示成「给 Worker 发消息」；`notify_router` 仍是「通知 Coordinator」 |

### 风险与待定

1. **发布前开的 Worker 一直用旧的常驻说明。** 恢复一条会话时发的是开它时存下的那份（`packages/sessions/src/lane.ts`），Codex 和 Antigravity 恢复时根本不再传（`apps/dispatcher/src/agents/codex/handshake.ts`、`agy/handshake.ts`）。工具表不一样：进程重启或空闲释放后恢复时会重新取，拿得到新工具和新说明。所以规则必须写全在工具说明和每条消息的开头里（K11）。一直没重启过的旧进程连新工具也没有，它收到的消息开头会提到一个它没有的 `message_worker`，这时它会在最后的回复里说，由 Router 接手。
2. **两个空闲的 Worker 来回发消息**，每一来回让 Router 多跑两轮。只靠工具说明里「不确认、不等回复」约束。发布后按实施步骤 7 复查，出现了再加上限。
3. **独立验证的结论可能改走私下沟通。** `verify`、`review` 能直接找实施者。工具说明写了结论交给 Router，程序不拦。复查时一起看。
4. **`advisor` 可以被任何 Worker 问**，每问一次它跑一个回合、Router 被叫醒一次。先不限制，复查时看次数。
5. **中途改开关对已经开着的 Worker 不可靠**：工具表由 harness 缓存，常驻说明在会话开始时定下。关掉之后它再调会被拒绝（`no_tool`），打开之后它可能看不到新工具。PRD 写的是「只保证对之后新开的 Worker 生效」。
6. **已经开着的 Coordinator 一发布就变了。** live 上 6 个开着的都存着 `notify_router: true`，发布后它们的通知开始叫醒 Router。已经开着的 Worker 手里的工具说明还写着「不叫醒」，它们会照旧的习惯用（比如拿来说一句不急的话），Router 会为这些多跑几轮。新开的 Worker 拿到新说明。
7. **中途通知开着时被用得太多。** 每条都叫醒 Router，报进度、说不急的事都会多花一轮。默认关着，不限流，复查时数条数和内容。
8. **两个都开着时，Worker 可能仍用中途通知请 Router 转话给另一个 Worker。** 工具说明写了「自己能发给别的 Worker 的不用它」。复查时看。
9. **默认不接收会丢掉 E:74 那种好处**（中途说接口已提交，下游早开工）。用户选的默认；复查时看有没有 Worker 只为告诉 Router 一件事而提前结束回合，有的话考虑把默认改成接收。
10. **接管说明对混合回合不完全准确。** 一个回合的输入里只要有一条不是用户在会话里说的（接管前到的 Router 的话，现在还包括别的 Worker 的消息），这个回合的回复就照常送给 Router（`workers/events.ts` 的 `onlySpeech`）。这是接管原有的规则，这份 plan 不改，只补一个测试钉住：别的 Worker 的消息和 Router 的话在这个位置上结果相同。常驻说明写的是「回复用户的话不送给 Router」，没有承诺整段接管都私密。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- **工具表**：`packages/coordinator/src/index.ts` 把 `workerNoteTool`、`notifyRouterTool`、`artifactTool`、只读的 Router 工具和两个 Task 工具放进 `ctx.workerTools`；`ctx.fullContextTools` 在它上面再加几个只读的。`tools/table.ts` 的 `toolsFor` 按 `for` 过滤，`silentWorkerWrite` 的工具不记 `worker.call`。
- **中途通知**：`tools/work-tools.ts` 的 `notifyRouterTool` 写一条 `worker.message`（`to: 'router'`、`expects: 'info'`）。`features.ts` 的 `featureOn(coordinator, 'notify_router')` 决定列不列，现在是「只有明确的 `false` 才算关」。`composer/first-input.ts` 把同一个值放进 `identity.notifyRouter`，`@vibench/prompts` 的 `workerIntro` 据此加一句。
- **Router 给 Worker 发话**：`workers/registry.ts` 的 `messageWorker` 先 `requireManaged`（接管时拒绝）、查 `hasWaitingInputs`，再经 `deliver` 调 `workers/sessions.ts` 的 `sendToWorker`，并用 `recordWorkerInput` 把输入记在那条 entry 上。`sendToWorker` 处理会话已死时换会话、连续失败的上限、`worker_settling`。
- **回合归属**：`workers/events.ts` 的 `turnRecord` 用 `input_session`、`input_id` 找到引起回合的 entry，写进 `links`。隐藏只发生在「被接管、且输入全是用户在会话里说的话」。
- **叫醒**：`control/thread.ts` 的 `pendingForRouter`，待送的里面有 `reply` 或 `act` 才叫醒；`info` 跟着下一批走。
- **batch 的文字**：`composer/batch.ts` 的 `entryBody` 对 `worker.message` 一律加 `workerNotificationText`；头部的 `to` 在不是 `router` 时写出来。
- **换会话**：`workers/switch.ts` 的 `followed` 只认 `user.message`、带总结的 `handed_back` 和 Router 的 `message_worker`，别的种类记一条警告后丢掉。
- **开关的路**：`preference/schema.ts` 的 `router` 有 `notify`；`effective.ts` 的 `routerSettings`（`notify` 最后退到 `true`）和 `overlay` 处理默认值与覆盖路径；`runtime.ts` 的 `applyPreference` 把它写成 `features.notify_router`、`legacy` 从旧行还原（`!== false`）、`reload` 保留开工时的选择。Server 在 `domain/coordinators.ts` 把 `features.notify_router` 接成开工时的 `notify`，`domain/coordinator-views.ts` 用 `featureOn` 算 `meta.features`。
- **Web**：开关在 `features/deck/StartOptions.tsx`（桌面）、`features/coordinator/RouterModeChoice.tsx` 的 `NotifyChoice`（手机）、`PreferenceSection.tsx` 和 `preference.tsx`（名字卡片，读 `features.notify_router !== false`）；名字和取值在 `lib/start-preference.ts` 的 `ITEM_NAMES`、`NOTIFY_OPTIONS`，草稿在 `lib/deck-composer.ts`。Thread 的那一行在 `ThreadColumn.tsx`，输入来源的文字在 `lib/labels.ts`，Worker 步骤的工具名在 `lib/worker-steps.ts`。
- **工作报告**：`components/work-report.ts` 的 `events()` 不读 `worker.message`，工作区间只从用户的话、`open_worker` 和 Router 的 `message_worker` 开始。

### 逻辑变动

**`packages/prompts/src/coordinator/`**

- `worker.ts`：`Identity` 加 `workerMessages`，`notifyRouter` 留着。`workerAppend` 按上表拼四段。`workerIntro` 去掉 `notify_router` 那一句。新增 `workerPeerMessage(from, text)`。`workerNotificationText` 换成新的那一行。`input_failed`、`input_unknown` 的那一句在记录带着发送方时改用「The message from …」。
- `work-tools.ts`：`notifyRouterText` 的说明（两种，带不带「发给别的 Worker」那半句）、参数说明和回执换成上面的；加 `workerMessageText`（说明、两个参数的说明、空白、成功、拒绝）。
- `refusals.ts`：`WorkRefusal` 加一种带名字和原因的拒绝，文字见上表。
- `router.ts`：`routerSystemPrompt` 多接一个「能不能互发」的参数，按它加那一句。
- `thread.ts`：`speaker()` 对 `to` 不是 `router` 的 `worker.message` 返回 `@甲 to @乙`，`threadGuide` 补一句说明这种写法。
- `preference.ts`、`builtin-preference.ts`：按「配置说明」改，包括 `preferenceFields.router` 和 `initialInstructions` 的正文；`PreferenceView.router` 加 `workerMessages`，`preferenceText` 用 `!== false` 读。
- 逐字快照在 `test/messages/`，跟着更新。

**`packages/coordinator/src/`**

- `features.ts`：`featureOn` 接两个名字，各有默认：`notify_router` 只有 `true` 算开，`worker_messages` 只有明确的 `false` 算关。`effectiveFeatures` 两个都算出来存下。
- `preference/schema.ts`、`effective.ts`、`runtime.ts`：`worker_messages` / `workerMessages` 照 `notify` 的每一处加并列的一处（默认 `true`、覆盖路径 `router.workerMessages`、`applyPreference` 的 `features`、`legacy`、`reload`），读旧快照处用 `!== false`。`notify` 最后退到的默认值改成 `false`，`legacy` 改成 `=== true`。
- `tools/work-tools.ts`：`notifyRouterTool` 的 `expects` 改成 `'act'`，加 `describe` 按互发开关出说明。加 `workerMessageTool(ctx)`：`sideEffect: true`、`silentWorkerWrite: true`、`for` 看开关。
- 发一条互发消息的顺序（`workerMessageTool` 和 `workers/registry.ts` 新增的 `messageFromWorker`）。不能照「先 `appendEntry`、被拒再靠 savepoint 回滚」写：回滚会把 `sendToWorker` 里已经记下的死亡和失败一起丢掉，而照 Router 的 `message_worker` 返回 `committedRefusal` 又会把那条消息留在 Thread 上。
  1. 先查不写库的拒绝：发给自己、对方不存在、已归档、没有当前会话（`activeWorkerSession` 现在抛的是给 Router 读的文字，这里要先拦下）、`takenOverAt`、`hasWaitingInputs`。命中就 `refuse`，换成给 Worker 读的那句。
  2. 再做 `sendToWorker` 开头的那步记账和判断（`countBeforeInput`）：回合记录还在路上（`worker_settling`）就拒绝，并且不调 `addSettlingRefusal`；连续失败到上限（`worker_failing`）返回 `committedRefusal`，让失败记账提交。两种都还没写 `worker.message`。
  3. 都过了才 `appendEntry` 那条 `worker.message`，再发送：`deliver(…, workerPeerMessage(from, message), 'coordinator_worker', entry)`。这样对方因这条输入换会话时，消息的 `seq` 仍在 `session_switched` 之前（工作报告靠这个顺序）。
  - 做法上可以把 `sendToWorker` 拆成「查」和「发」两步，或者给它加一个不记 settling 名单的选项；以上三条结果要成立。
- `index.ts`：`ctx.workerTools` 里加 `workerMessageTool`。
- `composer/first-input.ts`：`identity.workerMessages`。
- `composer/batch.ts`：`entryBody` 只对 `to === 'router'` 的 `worker.message` 加说明行，按 `expects` 选新旧两句，`brief` 为真时只留事实那半句。
- `composer/launch.ts`：`routerLaunch` 把 `featureOn(coordinator, 'worker_messages')` 传给 `routerSystemPrompt`。
- `reads.ts`：`withFeatures` 读出时顺手把 `preference.router.workerMessages` 缺的补成 `true`，Server 的 `coordinatorMeta` 拿到的就是补齐的。
- `tools/recap-tools.ts`：`get_recap_materials` 给互发的消息带上收件人。
- `workers/switch.ts`：`followed` 认 `to` 是 Worker 的 `worker.message`，按 `workerPeerMessage` 重新拼。
- `workers/events.ts`：`inputEntries` 多取 `from`。`input_failed`、`input_unknown` 指回的恰好是一条 `worker.message` 时，在记录的内容里写 `from`；指回多条时不写。别的不改：`act`、指回原 entry、私密的话照旧不送。
- `components/work-report.ts`：`events()` 把 `worker.message` 加进读取的种类；`timeline` 里 `to` 是一个 Worker 的名字时当作那个 Worker 的一次输入（和 Router 的 `message_worker` 同一个分支：区间关着就开一段，开着只更新 `inputs` 的 `last`）。`to` 是 `router` 的通知不算输入。仍然只取控制字段，不读正文。
- `composer/brief.ts`：Worker 的简报里「发给过它的话」要包含别的 Worker 发给它的，先看现在怎么选再补。
- `types.ts`、`host.ts`：注释和拒绝的种类跟着改。
- 找一遍按 `expects` 分支的地方（`control/delivery.ts` 的 `substantive`、`composer/brief.ts`、结束再重开时对待送记录的处理），确认通知变成 `act` 之后各处的结果是想要的。

**`packages/http`**（单独提交）：见「接口变动」的表。

**`apps/server`**：`domain/coordinators.ts` 把 `features.worker_messages` 接成开工时的 `worker_messages`；`domain/coordinator-views.ts` 两个键都用 `featureOn` 算；`http/schemas.ts` 的 `features` 加一个键。`http/api-contract.ts` 要改的有：`start` 那一条（两个开关都覆盖文件）、`workerNotification` 整块（默认值、`expects`、「without waking the Router」全都过时了，并加上 `to` 是 Worker 的那种和它的 `inputSession`）、`CoordinatorPreference.router.workerMessages`、`MessageOrigin` 的新取值、`input_failed` 和 `input_unknown` 的 `from`。然后在根目录跑 `pnpm api:contract --record --base HEAD`，改 `packages/connection` 的版本和历史。

**`apps/web`**

- `lib/start-preference.ts`：`StartItem` 加 `'messages'`，`ITEM_NAMES` 加名字，加 `MESSAGES_OPTIONS`；`NOTIFY_OPTIONS` 把默认的「不接收」排到前面；`changedItems` 加一项。
- `lib/deck-composer.ts`：草稿加 `messages`；存草稿用的 `kept` schema 也要加，不然页面换版本交接时会丢掉这一项；`routerOverrides` 把两个开关合进同一个 `features` 对象，不能各写一个键互相盖掉。`lib/running-preference.ts`：覆盖路径的名字加一条。
- `features/deck/StartOptions.tsx`：加一行；占位骨架的行名数组和「全部恢复」的 `onClick` 都带上 `messages`。
- `features/coordinator/RouterModeChoice.tsx`：`NotifyChoice` 现在自己写死了标题和「接收 / 不接收」的顺序，改成用 `ITEM_NAMES`、`NOTIFY_OPTIONS`；照它加 `MessagesChoice`。
- `CoordinatorHomePage.tsx`、`PreferenceSection.tsx`、`preference.tsx`：加第二个开关，文字见上表；读 `features.notify_router` 的地方从 `!== false` 改成直接用 Server 算好的值。
- `features/coordinator/ThreadColumn.tsx`：`worker.message` 的 `to` 是 Worker 时画「甲 发给 乙」，两个名字都用 `WorkerName`，点乙传 `onWorker(entry.to, entry.inputSession?.n)`；正文沿用 `LongWords`；`to` 是 `router` 时保持现在的样子。
- `lib/labels.ts`、`lib/worker-steps.ts`：新的输入来源和工具名（工具名导出成常量）。
- `lib/coordinator-work.ts`：`workerInputNote` 现在只给简报和交回请求画来源，别的一律不画，要加 `coordinator_worker`（气泡上方）；`workerStep` 的紧凑显示条件加上 `message_worker`，否则「正在做什么」里是原始的 `mcp__coordinator__message_worker`。
- 假 Server 和故事：
  - `storybook/coordinator/work-demo.ts` 的 `wakesRouter` 现在把所有 `worker.message` 排除在外，改成和真 Server 一样只看 `expects` 是 `reply` 或 `act`。
  - `storybook/coordinator/project.ts`：`features` 两个键，`notify_router` 默认关。
  - `storybook/fake-server/coordinators.ts`：`notifyRouter()` 的默认判断、重新读取配置时保留 `router.workerMessages`，加发一条互发消息的帮手。
  - `storybook/coordinator/build.ts` 的 `workerMessage()`：`expects` 不再写死 `info`，支持发给 Worker。
  - `storybook/coordinator/home-demo.ts` 的 `DemoCoordinator`、`storybook/scenes/setup-guide.ts` 手写的 `router`：补 `workerMessages`，否则类型检查不过。
  - `CoordinatorPages.stories.tsx` 加互发消息的故事。

**文档**（同一批提交）

- `kb/docs/agent-messages.md`：「Worker 在回合中知会 Router」那一行改成会叫醒的说法；加互发消息、常驻说明的四段、对方收到的输入；Router 的那一行补上新的一句。
- `kb/docs/glossary.md`：「Worker 的 entry」里 `worker.message` 的两种含义；加「Worker 互发消息」；「中途通知」的解释；`MessageOrigin` 的新取值。
- `kb/docs/server-api.md`：开工的 `features`、`meta.features`、配置的 `router`，两个默认值。
- `kb/docs/coordinator/foundation/11-main-loop.md`「Worker 在回合中」：表里 `notify_router` 一行改成「`act`，叫醒」，「只用来知会」一段改写，表里加互发消息一行。`04-mcp.md`、`07-coordinator-worker.md`、`08-thread.md`、`10-components.md`，`ui/` 的 `01-home.md`、`02-work.md`、`04-deck.md`，`prd.md`（Worker 的能力、开工的高级项、`notify_router` 的用法、验收第 33 条）：写成现在的样子。`brainstorm-*`、`archive/`、`design/`、`vs-orca/`、`tech-design-1.md`、`history.md` 是当时的记录，不改。
- `kb/docs/coordinator/alternatives.md` 第 1 条：改成只剩「全文转发」和「成对创建」，写明互相通信已经按这份 plan 做了。
- `kb/docs/verification-steps.md`「Deck 开工、同步和通知」第 5 步：换成下面「实机走查」的步骤。
- `packages/coordinator/AGENTS.md`「入口」里说 `features.notify_router` 的那几句，加 `worker_messages`。
- 找剩下的：在 `kb/docs`、各包的 `AGENTS.md` 里搜 `notify_router`、`中途通知`、`不直接发消息`、`不叫醒`。

### 实施步骤

- [x] 1. `packages/prompts`：先改快照和测试并见过失败，再改文字。
- [x] 2. `packages/coordinator`：先写下面的测试并见过失败。两个开关和默认值、`message_worker`、送达与拒绝、通知改 `act`、batch 文字、换会话、工作报告。
- [x] 3. `packages/http`（单独提交）、`packages/connection` 的版本、`apps/server`，重录契约。
- [x] 4. `apps/web`：显示、三处的两个开关、假 Server、故事。
- [x] 5. 文档。
- [x] 6. 收尾：`pnpm test:remote unit --changed`、`pnpm test:remote stories`、本机 `pnpm typecheck`，按 `kb/docs/reliability-checklist.md` 核对 R1（假 Server）、R5（互发的消息没送到或不确定时 Router 被告知）、R7（三处开关的文字来自同一处）。然后做实机走查。
- [x] 7. 发布会结束运行中的会话，先问用户；发布说明里写明风险 6（开着的 6 个 Coordinator 的通知开始叫醒）。发布后在 `kb/next-up.md` 记一条复查（五个用过互发消息的 Coordinator 之后，或发布满一周）：
  - 互发消息：发了多少条、有没有 Worker 还在请 Router 转话、有没有空闲的 Worker 来回发、`verify` 和 `advisor` 收到多少条。
  - 中途通知：开着的 Coordinator 里发了多少条、各自多久被处理、有多少其实是进度或者该直接发给别的 Worker；关着的 Coordinator 里有没有 Worker 只为告诉 Router 一件事而提前结束回合。
  - 结果定：要不要轮次上限、要不要限制 `advisor`、中途通知的默认要不要改。
  - 查法：`crd_entries` 里 `kind = 'worker.message'`，按 `"to"` 是不是 `router` 分开看。

### 测试与验证

**`packages/coordinator`（`bun test`，新文件 `test/worker-messages.test.ts`；`test/notify-router.test.ts` 按新行为改）**

| 验收标准 | 用例 |
|---|---|
| 1 | 对方在工作：记了一条 `worker.message`（`from`、`to`、`expects: info`、`links` 有两个名字），对方的会话收到一条 `origin` 是 `coordinator_worker`、带发送方名字的输入；没有新的 batch；下一个 batch 里有它，头上带 `to`，前面没有说明行 |
| 2 | 对方空闲：回合结束的记录 `expects` 是 `reply`，`links` 里有那条消息；Router 被叫醒 |
| 3 | 发给自己、不存在、已归档、没有当前会话、被接管、有话在排队、`worker_settling`、连续失败：都没有 entry、没有输入，返回的文字对得上（没有一句是给 Router 读的）；`worker_settling` 那次没有进 settling 名单，之后 Router 读到的回合记录里不列它；连续失败那次，失败的计数留下了；被接管的对方那个只有用户说话的回合仍然隐藏 |
| 3 | 多传一个 `task` 参数：报参数错 |
| 3 | 往 `test/direct-leak.test.ts` 加场景，并写一个固定种子的 property test：任意顺序的互发消息、中途通知、接管、交回、用户在会话里说话、回合结束，私密的话不出现在 batch、`list`、`read` 里 |
| 4、5、8 | 两个开关的四种组合：工具表、调用被拒绝（关着时）、常驻说明里有没有对应的句子、`notify_router` 的说明带不带那半句、Router 的提示词是哪一句；任何一种组合下，说明里都不出现关着的工具的名字；第一条输入四种组合都不提 `notify_router`。没有键的旧行：互发按开、通知按关；存着 `notify_router: true` 的旧行：有通知 |
| 8 | 没有 `workerMessages` 的旧 preference 快照：读出来是 `true`，`preferenceText` 写 on。没有 preference、`features.worker_messages` 是 `false` 的 Coordinator：Router 的提示词是「不能互发」那一句，和 Worker 的工具表一致 |
| 9 | 四种组合的常驻说明都有「需要决定或授权就结束回合」那一段（端到端靠走查第 5 步） |
| 6 | 通知开着：调用后记了一条 `to: router`、`expects: act` 的 `worker.message`；Router 空闲时马上有一个只含它的 batch，这一批算一次要处理的输入；Router 在一轮里时，那一批不变，这一轮结束后接着起一个新 batch 带上它；Router 重试存下的那一批时不插进后来的通知；Router 回的 `message_worker` 进了这个 Worker 当前的回合；Worker 最后的回复是另一条 `reply` |
| 6 | 被接管的 Worker 发通知：entry 对 Router 可见，Router 被叫醒 |
| 6 | Coordinator 结束后再重开：还没送出的新通知和别的待处理记录一样，重开后马上起一批，不再等别的事叫醒；晚到的调用被拒绝（现有用例改成对着新行为） |
| 6 | Router 换会话：简报里的历史通知只有事实那半句，没有「要回话就……」 |
| 1 | Router 回看的一行（简报、`list entries`、`coordinator:inspect`）和 Recap 的材料里，互发的消息写着收件人 |
| 7 | 配置解析：`worker_messages`、`notify` 各三种写法（真、假、不写），不写时一个按开、一个按关；开工时的覆盖记成 `by: 'start'`，重新读取后保留 |
| 11 | 三处文字说同一条分工：`packages/prompts` 的快照里，拒绝的回执、常驻说明、Router 的提示词都写着「没送到的由 Router 带」，没有一处叫 Worker 不要找 Router、也没有一处叫 Router 一律不转 |
| 12 | 用假的会话后端注入 `input_failed`、`input_unknown`（各一例，对方空闲和工作中）：记了一条 `act` 的 `system.event`，带 `from`，指回那条 `worker.message`，Router 被叫醒，batch 里的文字写着发送方；Router 自己再发一次送得到。这条验收标准只靠这组测试，不放进走查：单机上停 Dispatcher 会把发送方一起停掉，卡时序也不可靠 |
| 12 | 对方换会话，简报输入里并着 Router 的话和一条互发的消息，这条输入报没送到：记录不带 `from`，用通用句，指回两条 |
| 13 | 工作报告两例：发给空闲的 Worker，从消息的时间到它回合结束算一段工作区间；发给工作中的 Worker，区间和不发时相同。`to` 是 `router` 的通知不开区间 |
| 14 | 以前写下的 `info` 的通知：进 batch 和被 `read` 时照常读得到，说明行是原来那句，不叫醒 |
| — | 被接管的 Worker 发消息：发得出去，entry 对 Router 可见 |
| — | 对方的会话已死：换会话，简报后面跟着这条消息；简报丢了之后这条消息被带上（`followed`） |
| 风险 10 | 对照测试：Worker 先收到一条输入、随后被接管、用户在同一回合里说话。这条输入是别的 Worker 的消息和是 Router 的 `message_worker` 两种情况，回合记录的 `expects`、`links`、是否隐藏、「用户说过话」的标记都相同；用户的原话两种情况都不在 batch 里 |

**`packages/prompts`**：常驻说明的四种组合，两个工具的说明、回执和各种拒绝，对方收到的输入，通知的说明行，Router 提示词开、关两种，配置说明和内置配置的逐字快照。原文不改写沿用 `verbatim.property.test.ts` 的做法，给 `workerPeerMessage` 加一条。

**`apps/server`**：开工带 `features.worker_messages`、`features.notify_router` 各自真、假、不带，读回的 `meta.features` 和 `preference.router`；契约指纹。

**`apps/web`**：Thread 那一行的两种样子（给 Worker 的、给 Router 的通知）；乙的会话里那条输入上方有来源；开工选项和草稿（两个开关各自的默认、改过、全部恢复、换版本交接后还在、两个都改时请求里两个键都有）；假 Server 里新通知叫醒 Router、互发的消息不叫醒；假 Server 和真 Server 的对照测试（`coordinator-fake-contract.test.ts`、`deck-fake-contract.test.ts`、`deck-notify.test.ts`）；互发消息的故事，桌面和手机宽度各一个。验收标准 10 在三处的文字测试里对同一组常量。

**实机走查**（`apps/e2e` 里 `pnpm stack up`，Router 和 Worker 用 Sonnet，另开一个 Codex 的 Worker；替换 `verification-steps.md`「Deck 开工、同步和通知」第 5 步）

1. 默认开工。让 Router 开一个 Claude 和一个 Codex 的 Worker 改同一个目录里相邻的两个文件，并要求它们互相告知改了什么。核对：两边的工具表里有 `message_worker`、没有 `notify_router`；两个方向各至少一条「甲 发给 乙」；发的时候 Router 的回合数没有增加；正在工作的一方在同一回合里用上了消息的内容；Router 的回复里没有把这些话再转述给对方。记下它们一共发了几条、有没有「收到」这类回复。（验收标准 1、5）
2. 等其中一个空闲后让另一个问它一个问题。核对它开始了新回合，用 `message_worker` 把答复发回给提问的 Worker（没有只写在最后的回复里），结束后 Router 被叫醒，回合记录指回那条消息，Router 没有把答复再转一遍。然后看工作报告，空闲的那个因这条消息开始的回合计入了工作时间。（2、13）
3. 接管其中一个，和它说两句，再让另一个给它发消息。核对消息被拒、发送方在回复里写明了要带的话；接管期间的话没有出现在 Router 的任何一批里。交回后核对 Router 把那句话带到了，而且没有重发之前已经直接送到的消息。（3、11）
4. 建两个有先后的 Task，只开前一个的 Worker，让它做的时候发现一件后一个 Task 必须知道的事。核对它没有去找不相干的 Worker，而是写在最后的回复里；Router 开后一个 Worker 时把这件事写进了给它的话。（11）
5. 让一个 Worker 做一件中途需要授权的事（比如要改 Task 范围外的一个文件）。核对它结束回合、回复里写了要什么和还剩什么；没有去找别的 Worker 代传。（9）
6. 中途通知选「接收」新开一个 Coordinator。让一个 Worker 做一件要跑几分钟的事，中途会得到一个能让另一个 Task 开工的结果。核对：它发了通知并接着做；Router 在几秒内开始一轮（Thread 上这一批只有这条通知），开了下一个 Worker 或者回了话；回的话这个 Worker 在当前回合里收到；它最后的回复是另一条。记下一共发了几条通知、有没有只是进度的、有没有请 Router 转给别的 Worker 的。（6）
7. 互发消息选「不允许」、中途通知不选，新开一个 Coordinator，同样开两个 Worker。核对两边的工具表里都没有 `message_worker` 和 `notify_router`；它们把要告诉对方的事写在回复里，Router 转了。名字卡片显示「不允许」并标着是这次选的。（4）
8. 配置文件里写 `worker_messages: false`、`notify: true`，不带选项开工。核对按文件来，开工选项和名字卡片上显示的值对得上。（7）
9. 模拟一个发布前建的 Coordinator：在 stack 里开一个 Coordinator 和一个 Worker，停掉 stack 的 Server，把这个 Coordinator 在 stack 自己的库里的 `features` 改成 `{"notify_router": true}`、去掉 preference 快照里的 `workerMessages`，再起来。核对：名字卡片上两项显示「接收」「允许」；新开的第二个 Worker 两个工具都有，互发送得到，通知发出后 Router 被叫醒；原来那个 Worker 的进程重启后也拿到了两个工具。（8）
10. 桌面和手机宽度各看一遍三处的两个开关和 Thread 上的那两种行。（10、14）

留下 Thread 的导出（`pnpm coordinator:inspect <ID> thread --short`）和几张截图，放在 `tmp/<开始日期>-worker-messages/`。

## 实施与发布记录

- **实现**：`78d0a9a72`（2026-12-20 00:34），HTTP 契约单独提交在 `292420c52`，API 153。走查留下的 Thread 导出和 9 张截图在 `tmp/2026-12-20-worker-messages/`，没有写走查总结。
- **测试**：提交上的 `Verified:` 只写了 `stories`。同一目录里两次 `test:remote unit --changed` 都没全过：第一次 3 个失败（dispatcher 的 Claude 认证、server 的 `deck-preference`、coordinator 的 advisor 工具），第二次只剩 server 的 `issue-session-launch`「删除 > 结束的会话」，和这次改动无关。2026-12-21 在 master 上补跑：`apps/server` 的 `issue-session-launch`、`deck-preference` 25 项通过；`packages/coordinator` 的 `worker-messages`、`notify-router`、`work-mcp` 19 项通过。
- **发布**：2026-12-20 11:31 UTC 随 `1.2.0-local.202612201131` 进了 live（live 最后一条 `info` 通知在 10:16，第一条 `act` 在 12:33）。发布说明有没有写风险 6 查不到；风险 6 如预期发生，见下面的初查。

## 发布后初查（只读 live 库）

初查时还没达到正式复查条件（用过互发消息的 Coordinator 满 5 个，或发布满一周），安排见 `kb/next-up.md`。只有两个 Coordinator 用过互发消息。Coordinator 甲在发布前创建，保留了 `notify_router: true`。Coordinator 乙在发布后创建，`preference` 里有 `notify: true` 且没有覆盖，说明这个值来自配置文件。

**互发消息**：54 条，几乎都在前一个 Coordinator 里。

- 消息主要用于错开测试和部署，以及交接路径、提交号和合入顺序。这正是 PRD 要解决的。
- 只有 1 个回合完全由其他 Worker 的消息唤醒。没有看到空闲 Worker 持续互相唤醒，风险 2 目前没有带来额外负担。
- 约 8 条简短回复都带着下一步安排。三个 Worker 曾在短时间内互发 18 条消息，几乎全在协调测试机的使用顺序，可能说明测试机排队缺一个可见的锁。
- 一名负责独立检查的 `review` Worker 收到 3 条消息，都用于 Router 安排的文案定稿，没有私下传递结论。`advisor` 没有收到消息。
- Router 重转了 1 次。Worker 甲向 Router 发中途通知，同时把同一内容直接发给 Worker 乙，Router 又转了一遍。这是风险 8 的变体，两种渠道同时开放时，Worker 可能两边都发。
- 有 2 条消息请 Router 转达，都合规。一次是接收方尚未启动，另一次是接收方被接管，`message_worker` 被拒。
- 排进去之后没送到（`input_failed`、`input_unknown` 带 `from`）：0 次。

**中途通知（`act`）**：21 条，两个 Coordinator 各一部分。

- 被处理的延迟：全部在 1 秒内进了 batch，batch 里只有它或者再多 1 条。上线前中位数 2.5 分钟，最长 32 分钟。
- 大多需要 Router 当场处理，例如请用户审阅、请求授权、发现发布阻断、请求暂停巡检或启动 Worker。偏进度的有 2–3 条，其中一条回应 Router 的追问，另一条在说明进度的同时提出请求。

**暂时的结论**：不需要轮次上限，不需要限制 `advisor`；中途通知的默认值先不改。正式复查再看一次风险 8（两边都发导致重转），以及测试机排队消息的占比。
