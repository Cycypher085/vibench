---
created: 2026-12-07
tags:
  - architecture
  - sessions
  - issue
  - server
  - dispatcher
---

# Issue 的会话改用会话包，删掉旧会话模块

[总 plan](index.md) 的第 6 期。依赖[第 5 期](sessions-on-device.md)。它同时是 Coordinator 的会话包文档里「分两步」的第二步（`kb/docs/coordinator/foundation/03-sessions.md`）。

## PRD

### 背景

Server 里有两套代码在做同一件事：从 Agent 的原生消息里认出一条会话发生了什么。一套是会话包，Coordinator 在用，第 5 期之后在设备侧运行；另一套是旧会话模块，Issue 在用，和 Issue 的状态缠在一起。两套并存意味着：

- 同一条规则（回合什么时候算结束、后台任务还在不在跑）要在两处保持一致。
- 第 5 期带来的好处（Server 重启不影响会话、设备自己恢复、输入不会送两遍）Issue 的会话享受不到。
- 设备上要同时留着两条路：给 Coordinator 的会话事件，给 Issue 的原生消息转发。

### 目标

Issue 的会话和 Coordinator 的会话走同一条路。旧会话模块和原生消息转发那条路从仓库里删掉。

### 功能与交互

没有新的界面。用户能察觉的变化：

- **结果不明的输入会自己变成已送达。** 现在发送超时后，时间线上提示「没有回应就再发一次」，用户重发，Agent 可能收到两遍。改完后，Agent 实际收下了这条输入，时间线上它就自动显示为已送达；没收下的才提示用户。
- **Server 和 Dispatcher 同时停着时也能恢复。** Server 重启不中断正在跑的 Issue 会话，这一条现在已经成立（`kb/docs/server-api.md` 第 1913 行，走查第 18 步），改完照旧。新增的是：Dispatcher 重启后会话由设备自己恢复，用订阅登录的不用等 Server 在线。
- **升级前建的会话只能看**（用户 2026-12-09 定）。时间线照常，不能发消息、恢复、回答里面的提问、发回 plan 批注；要接着做，在同一个 Issue 里新建会话。
- **手动压缩上下文的那一分钟左右不能发消息**（用户 2026-12-09 定）。草稿留在输入框里，压缩完成后再发。
- 别的都不变。另外几处看得到的小差别见 Tech Design「和现在不同的行为」。

这一期的价值主要在少维护一套代码：以后 Issue 的会话加功能只写一处。

### 必须保持不变的行为

Issue 会话现有的全部行为，分两类。哪一项归哪一类，以动手前的逐项分类为准，下面是现在的判断。

**属于「一条会话」的能力，会话包第一版没做，这一期要补进会话包：**

- plan mode，以及 Agent 交出 plan、等待回复的那一段。
- Agent 自己发起的提问和权限请求，以及进程中断后这些提问仍可回答（detached）。
- 手动压缩上下文、停掉一个后台任务。
- 结果不明的输入的处理。

**属于 Issue 的业务，留在 Server，改成订阅会话事件来做：**

- plan 的版本、审阅和执行。
- Reporter 和回合回报、关注、活动。
- 主分支的持有与排队、合并、worktree。
- 会话模板、会话的 Goal、Side Agent 的辅助会话。
- 重试、主会话与旧会话的关系、删除会话。

历史数据：升级前建的 Issue 会话和它们的时间线照常能看，条目的内容、顺序和编号不变；只读，不能恢复。

Server 不在线时的恢复：不靠 Server 上的工具、用订阅登录的 Issue 会话，Dispatcher 重启后不等 Server 就恢复；用 Claude API 凭证的要等 Server 回来（和[第 5 期](sessions-on-device.md)定的一样）。

### 不做的事

- 不改 Issue 的业务规则（状态、类别、主分支排队怎么排）。
- 不改时间线上条目的样子。
- 不顺手重构 Issue 的其他部分。
- **不恢复升级前的会话**：不把它们下发到设备，不迁进新的表，也不让新会话接着用升级前会话的 Agent 对话。以后要恢复可以再补，见 Tech Design 问题 3。
- **压缩时不收待发回复**：现有的「压缩中发的消息先扣着，压缩完再发」去掉。

### 验收标准

1. 一个 Issue 的会话正在工作时重启 Server：会话不中断，Server 回来后时间线完整（和现在一样，不能退步）。
2. 同样的情形下重启 Dispatcher：会话自己恢复并接着做（和现在一样）。Server 停着时做同一件事（新的）：用订阅登录的会话照样恢复；用 Claude API 凭证的等 Server 回来后自动恢复。
3. 发一条输入的同时断开连接：恢复后 Agent 的对话里它只出现一次；时间线上它显示为已送达，没有出现让用户重发的提示。
4. 「必须保持不变的行为」里的每一项各走一遍，结果和这一期之前相同。
5. 这一期之前建的会话：时间线逐条和之前相同；只读，界面上说清楚怎样新建会话接着做；里面原来等着的提问和 plan 不显示成还能回答的样子。
6. 仓库里没有旧会话模块的写入和解释原生消息的代码；Dispatcher 不再转发原生消息给 Server 去解释。

## Tech Design

2026-12-09 补全（rl-p6-spec），基于提交 `21b4bb42`（第 5 期发布后：协议 27、`API_VERSION` 93、迁移 79 条）。协议的 28 由 KI-147、148 的修复占用（`1ba5e990`，已合入），所以这一期用 29。

**同日按用户砍掉的四条重写（rl-p6-spec2）**，结论在 `tmp/2026-12-07-runtime-layering/rl-p6-trim/decision.md`：升级前的会话只读，不下发、不迁移；原来的 6B、6C 合成一批，不按 Issue 分流；手动压缩时不收待发回复；整期只发布一次（协议 29、`API_VERSION` 94 各加一次）。下文凡是和这四条有关的地方都已改写，逐处的清单在 `私有归档·2026-12-09-rl-p6-spec2.md`。2026-12-10 按 Neon 的审阅（`kb/reviews/2026-12-09-rl-p6-spec2-rev.md`，阻断 3 条、建议 8 条）修订，改了哪里见同一份总结的「第一轮审阅后的修订」。

调研的原始材料在 `tmp/2026-12-07-runtime-layering/rl-p6-spec/`：`server-map.md`（旧会话模块和 Server 一侧）、`device-map.md`（协议、Dispatcher、会话包）、`p5-lessons.md`（第 5 期的步骤实况和审阅发现）。下文说「地图」指这三份。砍项之前的那一版按 Neon 的审阅（`kb/reviews/2026-12-09-rl-p6-spec-rev.md`）修订过三次，第四轮复核通过，逐条的处理见 `私有归档·2026-12-09-rl-p6-spec.md`「审阅后的修订」；其中关于下发、收回和待发回复的结论随砍项作废（`rl-p6-held-talk/decision.md` 也作废）。

**用词**：本文说「升级前的会话」，指这一期发布之前建的 Issue 会话（行在 `sessions`、`session_items`，不在副本里）。它和术语表里的「旧会话」（一个 Issue 里被接替的、较早的会话）不是一回事，下文不用「旧会话」指它。术语表里已有的「升级前的旧会话」说的是第 5 期之前的 Coordinator 会话（副本里 `origin` 是 `legacy`），同样只读，是同一类东西在另一边的叫法。

### 方案

分两段开发（6A、6BC），整期发布一次。做完之后的样子：

```
Web ──HTTP / SSE──> Server
                     ├─ domain/issue-sessions/   Issue 对会话的使用：开哪条、什么时候开、会话发生了什么之后 Issue 怎么变
                     │    │ 在自己的事务里：业务行 + SessionsApi 的命令（open / send / answer / stop …）
                     │    │ 订阅：sessions.onEvent('issue')、onEvent('reporter')、onChange
                     │    ▼
                     └─ 会话包的代理（as_commands、as_replica_*）
                          │ sessions.*（命令按键幂等）        ▲ sessions.replica / sessions.event
                          ▼                                  │
                   Dispatcher：设备上的会话包（设备库 sessions.sqlite）──> claude / codex
```

- **会话的规则只有一份，在会话包里，跑在设备上。** Issue 的会话和 Coordinator 的会话用同一套命令、同一份副本、同一种事件。
- **Issue 的业务全在 Server。** 它只经 `SessionsApi` 用会话，经事件知道会话发生了什么，在自己的事务里改 Issue。
- **原始事件那条路没有了。** 协议里没有 `session.*`、`event`、`ack`；Dispatcher 没有落盘的事件日志；Server 没有 `session_events`，也没有读原生消息的代码。
- **升级前的会话留在原来的两张表里，只读。** `sessions` 的状态列和 `session_items` 不再有人写；读的时候按会话分：副本里有的读副本，没有的读这两张表。

| 段 | 做什么 | 合入后 master 上生产走哪条路 |
|---|---|---|
| 6A | 会话包补上 Issue 要的能力，不接 Issue；协议加到 29 | 旧路（Issue 没变，Coordinator 照旧） |
| 6BC | Server 新写 Issue 对会话的使用，测试和 stack 用配置选新路；新路全绿、走查过之后，同一段里冻结升级前的数据、删旧会话模块、开关和原始事件那条路，协议改名；`API_VERSION` 加到 94 | 切换那一步之前是旧路，之后只有新路 |

发布一次，在 6BC 的最后。生产里任何时候都只有一条路，不出现「新 Issue 走新路、老 Issue 走旧路」。

### 工量重估，和怎么分段

**结论：两段开发，一次发布。工量大约是第 5 期的一倍半到两倍。**

第 5 期的实况（`p5-lessons.md` 第 0、1 节）：计划 14 步，实际 29 个执行任务加 9 个审阅任务；6 个核心实现步骤里 5 个带返工、2 个第一轮不通过；产品代码加 6.5 千行，测试加 1 万行；发布了 3 批，后两批是修发布时才暴露的平台问题。

按同样的比例估第 6 期（推测，不是量出来的）。「砍项之前」是 2026-12-09 四轮审阅通过的那一版：

| 项 | 第 5 期实际 | 砍项之前 | 现在的估计 | 依据 |
|---|---|---|---|---|
| 计划的步数 | 14 | 34 | 27（6A 11 步、6BC 16 步） | 见「实施步骤」 |
| 执行任务 | 29 | 70 到 85 | 45 到 60 | 第 5 期每个计划步平均 2.1 个任务；引擎对照（B8b）一步就要 3 到 5 个，两轮验证共约 6 个 |
| 核心实现步骤 | 6 | 16，另有 1 个前端 | 14，另有 1 个前端 | 6A 六个（A3a、A3b、A4a、A4b、A5、A6）、6BC 八个（B4a、B4b、B5、B6、B7、B8b、B9、B10） |
| 返工任务 | 5 | 12 到 16 | 9 到 11，其中 3 到 4 个第一轮不通过 | 第 5 期每个核心步骤 0.8 个返工 |
| 审阅 | 11 次 | 22 到 28 次 | 12 到 15 次 | 成组审 7 次（含 B9 + B10 一组，见「实施步骤」），B0 的表 1 次，复核 4 到 7 次 |
| 产品代码 | +6.5k / −0.9k | +8k 到 10k / −9k 到 10k | +6.5k 到 8k / −8.5k 到 9.5k | 会话包和 Dispatcher 约加 2.5k 到 3k（少了下发、收回、待发回复的结果事件），Server 新写约 4k 到 4.5k；删的少了只读要留下的读法 |
| 测试代码 | +10k | +13k 到 16k | +10k 到 13k，另有约 100 个现有测试文件要在两条路上各跑一遍 | 第 5 期测试是产品代码的 1.5 倍 |
| 发布 | 3 批（1 批计划内） | 3 批计划内 | 1 批计划内，另留 2 批修复的余量 | 第 5 期后两批都是平台问题 |
| 子设备自动升级 | 1 次 | 2 次 | 1 次 | 协议只加一次 |

分两段、发一次的理由：

1. **6A 做完的能力要先对着真实的 claude 跑过。** 等用户回答的请求、plan mode、压缩、后台任务在会话包里都是新写的；A8 在 stack 上把它们跑通，再往上接 Issue。
2. **新旧两条路在开发期间并存，给切换做对照。** 同一套 HTTP 级测试在两条路上各跑一遍，差异逐条有着落之后才删旧的。并存只在测试和 stack 里，由一个全局配置选路。
3. **live 停用着，分批发布观察不到东西。** 每多发一次，子设备就多自动升级一次（第 5 期第一批就是栽在这一步），多演练一次升级和回滚。
4. **不按 Issue 分流，跨两条路的情形就都不存在**：两个 Issue 走不同的路抢主分支、排同一个队列，设备页计数、监控、应急停止各认两种会话。

否决的备选：

- **三批各自发布（砍项之前的写法：6A、6B、6C，6B 期间新 Issue 走新路、已有会话的 Issue 走旧路）**：live 停用，分批发布观察不到东西；要付的是按 Issue 分流和上面第 4 条那些跨引擎的过渡代码、三次升级和回滚演练、两次子设备自动升级。失去的是 6B 的「轻退法」（把配置改回 `legacy`）：现在出问题只能整批回滚或往前修。
- **迁移全部历史并能恢复（砍项之前的写法：下发到设备）**：live 上结束后又被恢复的 42 次里，隔一天以上的只有 1 次；为它要写下发的分帧和暂存、设备库丢了之后的收回、条目主键的重建。以后要恢复可以再补（问题 3）。
- **整件不做，或只做 6A**：以后 Issue 的会话加功能还要写进旧模块，两套规则一直分开长。
- **拆得更细（6A 的每项能力单独发布）**：每次协议加版本都要子设备自动升级一次；能力之间也没有单独发布的价值。

中途有别的修复必须发布时，已经合入的部分跟着一起发出去：除了要连着做的三处（A1 和 A2、B1 和 B2、B9 和 B10），每一步合入后 master 都保持可发布（「实施步骤」每张表的最后一栏）。「可发布」说的是 Server 和每台设备都换成同一个版本之后照常工作。子设备只在协议版本不同的时候才自动升级，所以**线上的格式变了而版本没变，旧版的子设备就连不上，也不会自己升级**：副本的行逐列核对，缺一列整条拒绝（`check.ts` 第 21 到 25 行）。照计划这一期改线上格式的只有三步：A1（消息）、A2（副本的列）、B10（删旧和改名）；别的步骤实现时发现要动 `packages/protocol` 或副本的列，同样算。协议 29 一旦随中途的发布出去，这几步里之后每合入一步，下一次发布之前都要再加一次协议版本（D26），「只加一次」不再成立，子设备也多升级一次。带着 A2 的那一次发布，回滚要照「升级和回滚」逐台换回设备库。B3 到 B8b 各步的「能」，依据是开关缺省 `legacy` 时现有测试不改就过，每一步收尾都这样跑一遍。

### 已经定下的约束

| # | 决定 | 理由 | 否决的备选 |
|---|---|---|---|
| I1 | 排在第 5 期之后，Issue 的会话一次迁到设备侧的会话包 | Issue 只动一次；第 5 期先用 Coordinator 的会话把新的运行方式跑稳 | 先在 Server 里把 Issue 接到会话包，再跟着包搬一次 |
| I2 | 属于「一条会话」的规则补进会话包；属于 Issue 的业务留在 Server | 这就是「设备侧不出现业务的名字」那条线 | 把旧会话模块整个搬到设备上 |
| I3 | 升级前的会话照常能看，条目的内容、顺序、编号不变；**只读，不下发、不迁移**（用户 2026-12-09 定，推翻原来的「能恢复」） | live 上结束后又被恢复的 42 次里隔一天以上的只有 1 次、隔三天以上的 0 次；Web 的缓存和游标按编号走，所以读法不能变。以后要恢复可以再补下发，要统一读法可以单独做一次迁移，两样都可逆 | 迁进副本并能恢复（砍项之前的写法，见上一节的否决项）；让新会话接着用升级前会话的 Agent 会话 ID：是加项，不做 |

### 这次补的决定

「内部」指用户看不到差别的做法，由本 spec 定；会让用户看到差别的在下一节。

| # | 决定 | 理由 | 否决的备选 |
|---|---|---|---|
| I4 | 两段开发（6A、6BC），整期发布一次（用户 2026-12-09 定） | 见上一节 | 三批各自发布；拆得更细 |
| I5 | **不按 Issue 分流。** 开发期间用一个全局配置 `VIBENCH_ISSUE_ENGINE`（`legacy` 或 `device`）决定整个 Server 的 Issue 走哪条路，只给测试和 `pnpm stack` 用，缺省 `legacy`；切换那一步（B9）把它和旧路一起删掉（用户 2026-12-09 定） | 生产里永远只有一条路，两条路不会同时写同一个库；旧模块可以一行不改 | 按 Issue 分流（`issues.session_engine`，砍项之前的写法）：两个 Issue 走不同的路时，主分支的持有、排队、设备页计数、监控、应急停止都要认两种会话，这些代码只为过渡存在。按会话分流：同一个 Issue 里新旧会话混着，「先停再开」要跨两套代码 |
| I6 | **新写 `apps/server/src/domain/issue-sessions/`，旧会话模块原样冻结到切换那一步（B9）删除**；不从旧模块里抽公共代码 | 旧模块的会话命令和 Issue 事务在同一个函数里交替（地图 `server-map.md` 第 2、13 节），没有能切的缝；改它等于同时动两条路 | 在 `service.ts` 下面垫一层接口、两种实现：要先把 3172 行重构一遍，而这时它还是 live 在用的路 |
| I7 | Issue 的会话继续用 `ses_` 开头的 ID，它就是会话包里的会话 ID；业务记录留在 Server 的 `sessions` 表。owner 取 `issue`（做事的会话）和 `reporter`（Reporter 的会话） | 指向会话的外键、Web 的地址、`/agent/v1` 的鉴权都不用动；升级前的会话和新会话是同一种 ID，Web 不用分。一条 `ses_` 会话读哪边，看副本里有没有它（问题 3） | 新会话改用 `as_` 前缀：现有按前缀分流的七处会把它交给 Coordinator 的服务，照样要逐处改成按 owner 分 |
| I8 | Issue 对会话的反应全部经 outbox 事件：在一个事务里做完业务改动并 `consume` | 和 Coordinator 用的是同一种机制；重复到达、Server 回退、设备回退时「每件事只处理一次」已经由第 5 期的故障测试守着 | 在代理落副本的同一个事务里加业务钩子：副本会整条重推，钩子要自己防重，而且代理的事务里跑业务代码，一处失败两边一起回滚 |
| I9 | **请求归会话包**。`requests: 'ask'` 的会话里，提问和 plan 等使用者回答，权限请求由设备自动允许，回答不了的照旧拒绝。回答的命令同时带原生答复和备用的那句话，由设备决定用哪个 | 进程手里还有没有这个请求，只有设备当场知道；现在是 Server 先发原生答复、收到 `request_not_found` 再改发消息，中间断线就成了结果不明 | 回答仍由 Server 判断走哪条：每次都多一个来回，还留着那段不明的窗口 |
| I10 | **plan 的状态只存在 `issue_item_versions`**。时间线上的 plan 请求条目只记会话的事实（Agent 交了 plan、进程还等不等），读的时候按 `(sessionId, requestId)` 叠上版本 | 作废旧版本、删 plan、执行 plan 都是 Issue 的事，经常发生在进程不在、甚至另一条会话上；条目归设备写，Server 改不到 | Server 直接改副本里的条目：副本整条重推时被设备的行盖掉；给每种改动各加一条命令：设备离线时改不了 |
| I11 | Server 不直接写设备上的会话的条目。只有一种例外的需要：Reporter 交的 plan 要出现在主会话的时间线上，经命令 `sessions.add_request` 由设备写 | 一条会话的行只有一个写者 | Server 往副本里插一条：同 I10 |
| I12 | 要看业务才能定的三件事（丢了之后自己回来、额度到点自己继续、回合结束后的后台任务到时限停掉）做成会话的 **policy**，开会话时给，业务状态变了由 Server 发 `sessions.configure` 改 | 设备在 Server 不在时也要按最后一次知道的 policy 做；这三件事现在看的业务条件只有两个（是不是主会话、Issue 结束没有），变化很少 | 设备先做、Server 事后撤回：会多起一次进程再停掉；设备每次问 Server：Server 不在时就做不了，违背这一期的目标 |
| I13 | 空闲释放去掉两条业务条件：「Issue 不在进行中就不释放」「Reporter 在整理就不释放」 | 设备看不到这两样；第一条去掉后排队中的 Issue 的空闲会话也会被释放，下一条输入带它回来；第二条的窗口只有一两分钟，而空闲时限是 60 分钟 | 做成 policy：每个回合要发两次 `configure`，换来的差别用户几乎碰不到 |
| I14 到 I16 | （删掉了：历史会话下发到设备、设备库 `as_items` 改主键、代理自动排下发。随 I3 改成只读作废，编号留空） | — | — |
| I17 | HTTP 的写接口照旧「等到结果再返回」：命令写进事务之后，等副本里出现结果（启动成功或失败、输入的条目、会话结束），到时限就按「已受理」返回 | 接口的形状和报错方式基本不变；Web 不用改成轮询 | 立刻返回、结果全靠推送：启动失败、发送失败都从当场的报错变成稍后的状态变化，是能看到的差别 |
| I18 | **重试不用新的命令，用两样东西。** 一是开会话的选项 `launch.retryStart`：这条会话永远不标成不能再用（`dead`），启动失败、恢复失败且不能再试，都只是结束，凭据留着。二是 `send` 的选项 `fresh`：让一条已经结束的会话丢掉 Agent 那边的会话、从头再来，再把这条输入送进去。Issue 的重试 = 先停并等它结束，再 `send(第一条消息, { fresh, images })` | 现在的重试对出错或等额度的 Issue 随时可以点，主会话可能已经跑过很多回合；`prepareStart` 清掉 `agentSessionId`、`startedAt`、`contextUsage`，在同一条会话里让 Agent 从头开始，重发第一条消息和图片（`launch.ts` 第 100 到 123 行）。`fresh` 做的是同一件事。`dead` 在设备和代理两头仍然只升不降。Issue 的会话只在设备上没有它的时候才是 `dead`：设备库丢了，或 `open` 被设备拒绝，这两处照第 5 期不改。**主会话已经只读（`dead`，或者是升级前的会话）时的重试：不在原来那条会话上重来，照「新建会话」另开一条，第一条消息和图片取主会话行上存的那一份**（2026-12-09 核实：现在的重试一律复用主会话那一行，没有强制新建的分支，`launch.ts` 第 88、130 到 136 行；新建会话是现成的入口 `POST /api/issues/:issueId/sessions`，`service.ts` 第 2230 行） | 加一条 `sessions.restart` 把 `dead` 清掉：设备每秒清一次 `dead` 会话的凭据（`dropDeadSecrets`），重来时凭据已经没了；代理发输入、给 API 凭证都看 `dead`，要加一层「正在重来」的例外。只靠 `retryStart`、不要 `fresh`（第一次修订的写法）：已经有 Agent 会话 ID 的会话重试时会恢复旧的对话，图片也被拒，和现在不一样。重试时新开一条会话：会话的 ID 和编号变了 |
| I19 | 第一条消息 = `open` 加一条 `send`，和业务行在同一个事务里；图片随 `send` 带 | 出队、建会话、Issue 变成进行中仍是一个事务（现在 `launch.ts` 的 `Claim` 保证的那一条）；第一句话的竞态第 5 期 D7 已经修了 | `open` 带 prompt：会话包里要有两种送第一句话的路 |
| I20 | Agent 命令行的凭据随 `sessions.open` 下发，存 `as_secrets`；welcome 的 `serverUrl`、`idleTimeoutMs`、`autoResume` 存 `as_meta`。**用命令行的会话不算离不开 Server** | PRD 定的：用订阅登录的 Issue 会话不等 Server 就恢复。命令行只是偶尔调一下，Server 不在时那一次调用失败，Agent 照常工作 | 把它们算成离不开 Server：Server 停着时 Issue 的会话全都不恢复，这一期的好处就没了 |
| I21 | Reporter 和 Side Agent 的会话也用会话包。它们的权限做成开会话的选项 `launch.permissions`，协议里的 `role: reporter / side`、`reporterCli` 在 B10 改成中性的名字 | 不搬就删不掉 `session.*`；搬了之后设备侧不再有「Reporter」这个名字 | 给它们留一条最小的 `session.*`：两条路永远并存 |
| I22 | 运行时回读 `session_events` 的三处（Claude 的后台任务、Codex plan mode 的 plan、压缩的摘要）搬进会话包，在设备上读 `as_events` | 原生事件以后只在设备上 | 让设备把这三样算好放进事件里：等于换个地方存原生消息 |
| I23 | `GET /api/sessions/:id/events` 删掉，和这一期别的 HTTP 改动放在同一步（B1）；`session:inspect` 对新会话读设备库，对升级前的会话明说原生事件在升级前的备份里 | Web 不调这个接口，只有 e2e 的两处在用；切换之后 Server 上已经没有可读的东西 | 留着接口、转去问设备：为排查加一条协议 |
| I24 | 升级时 Dispatcher 停下，旧路的进程就结束了，升级前的会话从此只读；不做 `legacy-drain`。升级那一刻仍留在某台设备磁盘上的旧事件日志不回放，文件留 30 天 | 设备在线时旧 Dispatcher 退出前会等 Server 确认完事件；只有「子设备离线、离线前有在跑的旧路会话」这一种情形会留下没送到的事件，这样的会话由迁移按丢了写定（「数据变动」）。live 停用着，发布前核对没有在工作的会话 | 新 Dispatcher 回放旧日志：要在新路里保留一份读旧格式、往已经结束的会话里补事件的代码，只为一个发布时点可控的情形 |
| I25 | 现在由 Server 写进时间线的条目（打断的标记、暂停连接、后台任务被停、压缩）改由设备写，内容不变 | 同 I11 | — |
| I26 | 两份 parity 测试：6A 里扩成包含请求的素材；6BC 里新增「同一套 HTTP 级测试在两条路上各跑一遍」；删旧的那一半之前（B8a），把旧模块的输出录成固定的期望值留给会话包的测试 | 见「问题 6」 | 旧模块一删就把对照一起删掉 |
| I27 | 协议只加一次，到 29：A1 加新消息，B10 的删旧和改名也算在 29 里（28 是 KI-147、148 的修复，已合入）。`API_VERSION` 只加一次，到 94：`packages/http` 和 `api-contract.ts` 的全部改动放在 B1 一步里 | 整期只发布一次；每次协议加版本子设备都要自动升级一次。契约的历史文件只追加（`packages/connection/AGENTS.md`），HTTP 分两步改就要加两次 | 每批各加一次（砍项之前的写法：29、30 和 94、95） |
| I28 | 回合安定之后的业务（开始 Reporter、看一眼 worktree）挂在会话包的 `settled` 事件上 | 现在是 Server 自己等 10 秒再看（`scheduleIdleCheck`），会话包的 `settled` 就是这个意思 | Server 继续自己计时：两处各算一遍安定 |
| I29 | 「后续输入让等着的旧提问过期」的规则搬进会话包，在设备上事件到达时做；读接口不再顺手改库。升级前的会话不用这条规则：迁移把它们里面还等着的提问和权限请求一次作废（「数据变动」） | 现在 `get`、`listItems` 每次读之前都先写库（`repairContinuedQuestions`），副本上不能这样做；升级前的会话只读，等着的提问反正答不了 | 读的时候在 Server 上算：要多读整条会话。给升级前的会话留着读时修复：要留下旧模块的 `continuation*.ts` |
| I30 | Claude 暂停解除之后，在工作时被停掉的会话是自己回来还是等用户，做成 policy 的一项 `afterHalt`；Issue 取 `'resume'`（用户 2026-12-09 定，「和现在不同的行为」第 4 条） | 两种行为都只是一行判断；做成选项之后以后要改回现在的行为不用返工 | 写死成会话包现在的行为 |
| I31 | **删除会话**：代理加 `forget(tx, sessionId)`，在调用方的事务里删掉这条会话在代理里的全部行（副本的会话行和条目、同步状态、没交的事件、别的命令），**只留下一条发给设备的 `sessions.forget` 命令**。设备在线就马上发，不在线就等它回来；设备答复之后这一行也删掉。设备执行：停掉进程，把会话标 detached，凭据立刻删；detached 满 30 天后整条删掉（会话行、条目、事件和同步的旁表）。D25 照旧管它够得着的情形（设备连上时列出了一条 Server 已经不认的会话） | 现在删会话是 Server 上删三张表，设备上什么都不留；新路上数据在两头，都要有去处。命令留在 `as_commands` 里，设备离线时也能删 | 只靠 D25（第一次修订的写法）：正常的删除是先停、等会话结束再删，这时设备上那条会话已经结束、行都确认过，重连时的 hello 不再列它（`device/sync.ts` 的 `hello()` 只列没结束、在回来、等额度、有没确认的行或事件的会话），Server 永远没有机会说「不认识」，设备上的凭据和行就永远留着。设备上的行不删：用户删掉的时间线还在子设备的库里 |
| I32 | 设备上「在等使用者」只数进程手里还拿着的原生请求。非原生的请求（Reporter 的 plan、Codex 的 plan）和 detached 的请求不算 | 这些请求不让进程等；它们的状态在 Server 上会被删、被作废、被执行，设备上的条目不跟着变，算进去的话后台任务的时限会被永远往后挪 | 每种状态变化各发一条命令去关设备上的请求：同 I10 的备选 |
| I33 | 删 plan 或它的版本时，Server 在 `removed_plan_requests` 里记下 `(sessionId, requestId)`。读请求条目时：有版本按版本叠；没有版本但有这条记录：还在等的显示成已取消，已回答的照旧；两样都没有，显示条目自己的状态 | 条目归设备写，Server 不改它。只看「没有版本」分不出「删掉了」和「事件还没处理、版本还没建」 | Server 改副本里的条目：同 I10；按「事件处理过没有」来分：事件处理完就没有记录了 |
| I34 | Server 要一条会话用的 policy 另存在 `as_replica_sync.policy`，整条重推之后拿它和副本里的对 | 命令在会话结束 30 天后会被清掉（`clearOld`），到时候找不到 `open` 和 `configure` 来对 | 不清 `open` 和 `configure`：清理的规则要按命令的种类分 |
| I35 | **手动压缩时不收待发回复**（用户 2026-12-09 定，推翻同一天早些时候「待发回复留在 Server」的决定）。压缩中，会变成输入的入口（发消息、回答提问、发回 plan）当场拒绝（409），草稿留在输入框；压缩接口不收文字。Server 靠副本的 `compacting` 知道在不在压缩；压缩的回合由 `turn_ended` 上的一个标记认出来，不另加事件 | live 上手动压缩只有 2 次。待发回复要 Server 存一份，还要五种没发出去的原因、撤回的接口、命令在时限之后被拒的检测、启动时的扫描；砍项之前第二、三轮审阅的阻断都出在它身上 | 留在 Server（上一轮的写法）；留在设备上；当普通输入排队 |

### 和现在不同的行为

**用户已经定的**（没有还要问的）。

2026-12-09 砍项时逐条定的三条（`rl-p6-trim/decision.md`）：

1. **升级前的会话只读。** 时间线照常能看；不能发消息、恢复、回答提问、决定权限、发回 plan 批注、压缩。要接着做，在同一个 Issue 里新建会话（会话列表最后一行的「新建会话」，现成的入口）。具体到界面（做法见问题 3）：
   - 输入框的位置换成一句说明，写明这是升级前的会话、只能查看、怎样新建会话。现在显示成「暂停」、带输入框的会话（live 上 8 条）和显示「恢复会话」的会话（1 条）都变成这样。
   - 里面原来还等着的提问和权限请求显示成已取消（live 上 0 条）。
   - 里面待审阅的 plan（live 上 6 条，其中 2 条在进行中的 Issue 里）：照常能审阅、能执行（执行本来就另开会话），不能发回批注。
   - Issue 是出错或等额度、主会话是升级前的会话时点重试：另开一条新会话，第一条消息和图片用原来的（I18）。
   - Issue 的状态和关注不动。2026-12-09 查 live，9 个没结束的 Issue 的关注是回合结束 5 个、plan 1 个、验证的两种各 1 个、没有关注 1 个，这几种关注的操作里，要在原来那条会话里回复的改成新建会话（「返工」本来就是新建会话）；执行 plan、验收不经过原来的会话。
2. **设备的会话库丢了**（换盘、手动删掉）之后，那台设备上的 Issue 会话不能恢复，变成只读；主会话在其中、Issue 在进行中的，Issue 记成出错并说明原因，重试或新建会话都是另开一条。旧路没有这个库，没有对应的情形。
3. **手动压缩上下文的那一分钟左右不能发消息。** 发送按钮不可用，旁边写明正在压缩、压缩完成后才能发送，草稿留在输入框里；压缩按钮不再带文字。现在的行为是：压缩中发的消息先扣着，压缩完成后自动发出，可以撤回。自动压缩不受影响。

同一天早些时候问过的四条（brief 决定 15，用户说按最简单、最利于实现的选）：

4. **Claude 暂停解除之后**，在工作时被停掉的 Issue 会话自己回来接着做（现在：一律等用户手动恢复）。暂停时正在等额度的会话继续等，暂停解除、到点之后自己继续（现在：暂停的那一刻就改成等用户手动继续）。写法是 `afterHalt: 'resume'`；它是 policy 的一项，以后要改回现在的行为只改 Issue 给的取值。
5. **发出去但还没到设备的命令等设备回来自动做，不给撤回的入口。** 设备本来就离线时，和现在一样当场报「设备不在线」。下面说的是命令发出之后连接才断、或者设备迟迟没有答复的情形：
   - 发消息。现在：时间线上这条消息标「送达情况未知」，提示没有回应就再发一次。改后：显示「发送中，等设备回来」，设备回来后自动送到，只送一次。
   - 回答提问、决定权限、发回 plan。现在：弹出送达情况未知的提示条。改后：这条请求显示成回答发送中，设备回来后自动送到。
   - 启动、恢复。现在：等 30 秒没有结果就报启动失败，可以重试。改后：会话保持「启动中」，设备回来后照常启动，之后变成进行中或启动失败；不想等可以点停止。
6. **新会话的原生事件只在它所在设备的库里，会话结束 30 天后清掉**；子设备上的会话要到那台机器上查（`session:inspect --device-db`）。时间线、回复、工具调用不受影响，一直在 Server。
7. **进程自己退出**（不是被杀，也不是报错）时会话正在工作：自动恢复一次，5 分钟内再退出就不再自动恢复（现在：停在「已结束」，等用户点恢复）。

**看得到的小差别**（写进发布说明）：

| 差别 | 原因 |
|---|---|
| 排队中的 Issue，它空闲的会话满 60 分钟也会被释放（现在不释放）；下一条输入带它回来 | I13 |
| 送达情况未知不再弹出操作提示条，只在时间线的那条消息上显示（文字不变） | 未知是事后才知道的，发送接口返回时还不知道 |
| plan 请求出现在时间线上的一瞬间还没有版本号，随后的一次推送补上 | I8：版本在事件处理时建，比条目晚一步 |
| 删掉一个 plan 时，如果进程还等着它的原生请求：这条会话空闲满 60 分钟会被释放（现在一直占着进程，直到用户发消息） | I32：设备把它算成在等使用者 |
| 压缩命令已经发出、还没生效的那一小段里发消息：提示和压缩中一样（现在是「正在启动压缩，请稍后」） | I35：两段用同一个判断 |
| 升级那一刻还在工作的会话（发布前核对，应该没有）显示成中断，和别的升级前的会话一样只读 | I24 |
| 升级之后，升级前的会话不能再用 `session:inspect` 看原生事件，要查从升级前的备份读 | 用户 2026-12-07 已定 |

**12 月 10 日收尾决定（24–31）**

- 24：Web 不再提供单独的恢复按钮。用户发消息恢复可继续的会话，「待你处理」用「回复」。`POST /resume` 缺少 `text` 返回 409 `session_not_resumable`。
- 25–26：停止请求等待进程实际结束；已结束 Issue 把待答的非 plan 请求读成已取消，重新打开时仍有效的 detached 提问可恢复显示。worktree 目录丢失且尚未观测时，设备可以多尝试一次启动，随后显示 `resume_needed`。进入 To Merge 时设备撤回等待中的提问并结束额度等待。Dispatcher 退出时已经排队的请求可在重连后继续交付。
- 28–29：空闲打断不生成条目；释放途中压缩返回 409，可稍后重试。打断启动中以及还在等压缩回执的会话应生效；拒绝打断返回 502，不继续送消息，错误允许省略 detail。设备报告会话不存在时，后到的结束通知不覆盖会话已中断的结论。Claude 暂停期间在途消息等待解除；设备自动恢复和自动额度继续不做 Server 侧 Agent 预检。
- 30：接力预检拒绝时可以多一次设备启动尝试；Claude 暂停使接力延期，解除后补开。plan 批注送达前后可分别推送 item；后台任务出现时保留已结算回合的关注。其余已接受的差别见 B8b 的对照清单。
- 31：`state_dir` 本身不可用时 Dispatcher 启动失败；设备库把会话记为结束后，如仍有被本 Dispatcher 握着的进程，停止操作仍须结束它。

**PRD 里已经定的**：结果不明的输入在 Agent 实际收下之后自己变成已送达；Server 重启不影响在跑的会话（现在已经这样）；用订阅登录的会话不等 Server 就恢复。

### 设计问题逐条

#### 问题 1：逐项分类

三种去向：**进包**（一条会话自己的规则，进会话包，在设备上跑）、**留 Server**（Issue 的业务，在 `domain/issue-sessions/` 里重写，订阅会话事件）、**包里已有**（删）。行号见 `server-map.md` 第 1、2 节。

| 旧模块的文件 | 去向 | 说明 |
|---|---|---|
| `ingest.ts` 第 97 到 252 行（事件入库、派生条目、会话行） | 包里已有 | 会话包的 `ingest.ts`；缺的是请求、压缩、后台任务那几段，见问题 2 |
| `ingest.ts` 第 254 到 306 行（Issue 状态、主分支重新占用、活动、关注、plan 版本） | 留 Server | 拆成对各种事件的反应，见「逻辑变动」的事件对应表 |
| `launch.ts` | 留 Server | 会话行的业务字段、第一条消息、出队、Issue 变成进行中；`session.start` 的 payload 换成 `open` 的选项 |
| `recovery.ts` 的对账、等重发、按设备排队恢复 | 包里已有 | `reconcile.ts`、`recovery.ts` |
| `recovery.ts` 的「要不要自动恢复」「没恢复成怎么提醒」 | 前一半变成 policy（I12），后一半留 Server | `recovery_failed` 事件 → 活动上的 `notResumed`、`resume_needed` 关注、Issue 的 `errorText` |
| `idle-watch.ts` | 包里已有，补条件 | 对照表见问题 2「空闲释放」 |
| `background-watch.ts` | 进包 | 「只管主会话、Issue 没结束」变成 policy 的 `tasks` |
| `usage-limit.ts` | 包里已有 | 「Issue 是 `usage_limited`、只算主会话」变成 policy；Issue 的状态由 `turn_ended` 的 `limit` 推 |
| `requests.ts` | 请求的状态进包；plan 版本跟着变的那一半留 Server | I9、I10 |
| `plan-requests.ts` | 留 Server | `request` 事件到了建版本、作废旧版本 |
| `continuation.ts`、`continuation-evidence.ts` | 进包 | I29；`domain/waiting.ts` 改成只读副本里已经算好的状态 |
| `compaction.ts` | 压缩的条目进包；待发回复那一半删掉 | I35 |
| `agent-plans.ts` | 进包 | 在设备上回看 `as_events` |
| `activity-events.ts`、`lifecycle.ts`、`queue-pump.ts`、`removal.ts`、`delivery.ts`、`in-flight.ts` | 留 Server | 在新目录里各有对应的文件；`queue-pump.ts` 两条路共用，开发期间按全局开关分派，切换之后只调新的 |
| `writes.ts` 的前一半（写会话行和条目、送达状态） | 包里已有 | |
| `writes.ts` 的 `clearIssueError`、`markIssueRunning` | 留 Server | |
| `context-usage.ts` | 包里已有 | |
| `service.ts` 的读（`get`、`getRequest`、`listItems`、`getItem` 和分页） | 留 Server，搬进 `issue-sessions/items.ts` | 读之前不再改库；升级前的会话和新会话都从这里读（问题 3） |
| `service.ts` 的用户命令（启动、恢复、追加、执行 plan、合并、rebase、后续会话、结束、重开、删除、排队） | 留 Server | 每条命令的形状从「检查 → 停旧的 → 事务 → 发命令 → 事务落账」变成「检查 → 停旧的并等它结束 → 一个事务（业务行加会话命令）→ 等结果」 |
| `service.ts` 的发消息、打断、回答、权限、压缩、释放、额度继续 | 会话那一半包里已有或进包；业务那一半（主分支重新占用、清关注、清 Issue 错误、活动）留 Server | |
| `service.ts` 的 `handleEvent` 里：拒绝回答不了的请求、自动允许权限 | 进包 | |
| 模块外：`queries.ts` 第 174 到 383 行（写条目、转 detached、`autoResumeMode`、`agentAtWork`） | 写条目的包里已有；`autoResumeMode` 变成 policy | |
| 模块外：`agents/claude/background-tasks.ts` | 进包 | I22 |
| 模块外：`agents/` 里回答的编码 | 留 Server，只有「自动允许权限」的格式进包 | 设备自己就能答的在包里（自动允许、拒绝）；要用户内容的由 Server 编好带下去 |
| 模块外：`domain/reporter.ts` 自己开、停会话的那一段 | 留 Server，改用 `SessionsApi` | I21 |

#### 问题 2：会话包要补的能力

共同的规则：发给 Agent 的文字都由 Server 用 `@vibench/prompts` 拼好带下去，会话包不拼字；新的命令都在 `sessions.*` 里，按键幂等，结果记 `as_applied`；新的事件都有去重键。

**请求（提问、权限、plan）**

- 开会话的选项 `launch.requests`：`'decline'`（缺省，现在的行为，全部拒绝）或 `'ask'`；`'ask'` 不能和 `interactive: false` 一起给（那样交互的工具整个关掉了）。`launch.planMode`：以 plan mode 启动，恢复时沿用。
- `'ask'` 的会话收到原生请求：
  - 权限请求：设备当场允许（格式在适配层，和现在 Server 自动允许时发的一样），条目记成已回答，`decision` 是 `{ allow: true, auto: true }`。允许失败的留在等待里，使用者可以再决定。
  - 回答不了的（`kind: 'other'` 且带 `unsupportedReason`）：照现在拒绝。
  - 提问和 plan：等使用者。写事件 `request`。会话在等使用者时不算在工作（空闲释放、安定都按这个算）。「在等使用者」只数进程手里还拿着的原生请求（I32，和 `domain/waiting.ts` 的 `isUnattachedPlan` 是同一条线）。
- Codex 在 plan mode 里写的 plan：回合成功结束时在设备上回看这个回合的 `as_events`，造一条非原生的 plan 请求，同样写 `request`。
- 进程没了之后：等着的提问和 plan 标成 `detached`，仍可回答；detached 的权限不能再决定。使用者要求停止的会话，等着的提问和权限作废，plan 留着。和现在 `detachPendingRequests`、`detachPendingPlans`、`withdrawPending` 的分法逐条相同。
- 回答：`answer(tx, sessionId, requestId, reply)`，`reply` 带：
  - `inputId`：这次回答的键；
  - `native`：原生答复（Server 编好的 JSON），请求没有原生形式时是 `null`；
  - `message`：进程手里已经没有这个请求时改发的那句话 `{ text, origin, interrupt }`；
  - `submission`：用户交的内容，原样存在条目上。
- 设备执行回答：
  1. 请求不在等待里：什么都不做，答复里说明它现在的状态。
  2. 有别的输入正在发送或结果不明：拒绝（`request_delivery_unresolved`，和现在一样）。
  3. 进程手里有这个请求且 `native` 不是 `null`：交原生答复。成功就把条目记成已回答，写 `request_closed`；进程说没有这个请求，就按第 4 条走。
  4. 其余：把 `message` 当一条输入送（键是 `inputId`，条目上带 `answerRequestId`）。会话已经结束就带它回来。输入送达后条目记成已回答，写 `request_closed`。送的过程中条目的 `answerDelivery` 跟着输入的状态走（`pending`、`failed`、`unknown`），和现在的取值一样。
- `addRequest(tx, sessionId, { requestId, request })`：使用者往时间线里加一条非原生的请求（Reporter 交的 plan）。照样写 `request` 事件（`native` 为假），使用者靠它拿到条目的编号。
- 后续输入让旧提问过期（I29）：送输入时在 `user_message` 上记下当时等着的 detached 提问（`continuation`，回答提问和发回 plan 的输入除外）；输入送达后把被接过去的提问记成 `cancelled`、`closedReason: 'continued'`，各写一条 `request_closed`。证据规则原样搬 `continuation-evidence.ts`。设备重启后的整理里重做一次。
- 新事件：

| 事件 | 字段 | 去重键 | 什么时候写 |
|---|---|---|---|
| `request` | `request`（请求 ID）、`item`（条目编号）、`kind`、`native`、`turn` | `request:<请求 ID>` | 一条提问或 plan 开始等使用者 |
| `request_closed` | `request`、`state`（`answered` 或 `cancelled`）、`reason`（`answered`、`agent`、`continued`、`ended`）、`input` | `request_closed:<请求 ID>` | 等着的请求不再等了。plan 请求变成 detached 不算 |
| `input_delivered` | `input` | `delivered:<输入 ID>` | 一条输入变成已送达（命令成功，或原生消息证明它到了） |

已有的 `turn_ended` 加一个字段 `compact`（布尔）：这个回合是不是手动压缩的回合（见「压缩」）。`started`、`recovered` 加可选的 `compact`：这次启动是为压缩把结束的会话带回来的。

**压缩**

设备上（会话包）：

- `compact(tx, sessionId)`。设备上的检查和现在一样（空闲、没有等着的提问、没有打断、没有后台任务、不在等额度）。会话行的 `compacting` 只记 `{ since }`，命令执行时就写下，压缩的回合结束或进程结束时清空。
- **已经结束的会话先带回来再压缩。** 包里现在只有排着的输入和 `autoInput` 会让结束的会话回来（`lane.ts`、`recovery.ts`），这是第三种，要写明：`compact()` 写下 `compacting`，并把会话标成要带回来（和一条输入让它回来走同一个 `claim()`，照 `kept()` 恢复原来的 Agent 会话）；没有 Agent 会话可恢复的（`kept()` 为假）当场拒绝，错误码照旧模块对不能恢复的会话压缩时给的。进程起来之后 `lane.ts` 调 runner 的 `compact`。带不回来（恢复失败）或 runner 拒绝时清掉 `compacting`，失败照各自现在的处理。这样带起来的启动，`started` / `recovered` 事件带 `compact: true`（启动时 `compacting` 非空就带），Server 靠它认（见下）。
- 压缩的条目（开始、完成带摘要、失败）由设备写；摘要那一步读前一条原生事件是不是 `compact_boundary`，在设备上读 `as_events`。Claude 报告这次压缩没成功、或者回合结束了还没收到压缩结果的，条目记成失败，回合仍算完成（旧模块 `compaction.ts` 第 31 到 36 行、`ingest.ts` 第 206 到 208 行）。
- **不加 `compacted` 事件**（2026-12-09 核实后去掉）。它原来唯一的用处是让 Server 发出或作废待发回复。去掉待发回复之后，Server 要知道的两件事都有现成的来源：
  - 压缩结束了没有：副本的 `compacting` 变空，代理照常触发 `onChange`，Server 推 `session.updated`。压缩的条目同样随副本到。
  - 这个回合是不是压缩的回合：**`turn_ended` 事件加一个字段 `compact`（布尔）**。会话包对每个回合结束都写 `turn_ended`（`ingest.ts` 第 137 到 138 行），压缩的回合也一样，所以要有这个标记；Server 拿它做的事见下。`outcome` 的分法照旧模块 `ingest.ts` 第 120 到 133 行，包括那一条：使用者已经打断、压缩却以成功收尾的，算 `interrupted`。
- **压缩中，设备拒绝会变成输入的命令**（`send`，和要改发那句话的 `answer`），错误码 `session_compacting`；被拒的命令照旧不记 `as_applied`。Server 的入口会先挡住（见下），这一条只在副本慢了一步时才遇到，这时用户看到的是这条输入发送失败和原因。否决「排着，压缩回合结束后再交给 Agent」（砍项之前的写法）：要在包里多一个队列。`interrupt` 不拒绝，打断压缩和现在一样。
- **压缩中进程丢了不自己回来**：结束时 `compacting` 非空的会话，`lastEnd.wasWorking` 记假。现在也是这样（`autoResumeMode` 在压缩中取 `idle`），`verification-steps.md`「压缩上下文」第 4 步走查的就是这一条。

Server 上（`domain/issue-sessions/commands.ts`、`events.ts`）：

- **压缩的入口**：`POST /api/sessions/:id/compact` 不再收 `text`。写一条 `compact` 命令，等副本里 `compacting` 出现或命令被拒。
- **压缩中不能发消息**：这条会话在副本里 `compacting` 非空，或者有一条还没答复的 `compact` 命令时，发消息、回答提问、发回 plan 的入口当场返回 409（`session_compacting`，文字由实现定，要让人不用解释就看得懂，比如「正在压缩上下文，压缩完成后才能发送」）。不存任何东西，草稿由 Web 留在输入框里。打断、停止照常。
- **压缩的回合怎么处理**（`turn_ended` 带 `compact` 时，和旧模块逐条相同，`activity-events.ts` 第 78 到 123 行、`ingest.ts` 第 264 到 288 行）：
  - `outcome` 是完成或被打断：不记活动、不升关注、不算要回报的回合（之后的 `settled` 不开始 Reporter）。
  - 额度用完、出错：照普通回合处理（Issue 变 `usage_limited` 或记错误，记活动，升关注）。
- 为了压缩而把已经结束的会话带回来时，`started` / `recovered` 的反应不重新占用主分支、不清 Issue 的错误和关注（旧模块 `ingest.ts` 第 261、263 行，`activity-events.ts` 第 150 行）。认法是事件自己带的 `compact`（上面）。否决「读这条会话有没有还没答复的 `compact` 命令」：这条命令写进设备库就答复了，`started` 到的时候它早已完成；看副本的 `compacting` 也不稳，压缩的回合很快结束时它已经空了（2026-12-10 审阅 S5）。
- 没有待发回复，所以没有 `sessions.heldReply`、`reply_held`、撤回的接口、「没发出去」的五种原因、命令在时限之后被拒的检测、启动时的扫描。

**回合结束后的后台任务**

- policy 的 `tasks`：`{ timeoutMs, message: { text, origin } }` 或 `null`。`null` 是现在 Coordinator 的行为：只数、不停。
- 非 `null` 时，规则原样搬 `background-watch.ts`：孤儿任务立刻停（最多试 `ORPHAN_STOP_ATTEMPTS` 次，时间线记一次）；其余的等满 `timeoutMs`，先送 `message`，再逐个停，写 `background_stopped` 条目，会话行记 `backgroundStop`（下一条用户输入清掉）。在等额度、打断中、Claude 暂停、有请求在等使用者时，等待的起点往后挪。
- 回合结束时还有后台任务在跑的，`turn_end` 条目带 `backgroundPending`；会话安定（写 `settled`）时设备把它去掉。现在前一半在旧模块的 `ingest.ts`，后一半在 `domain/reporter.ts` 的 `settled()` 里由 Server 改条目，两样都搬进包。
- 任务列表从设备的 `as_events` 读（现在 `agents/claude/background-tasks.ts` 从 `session_events` 读的那段 SQL，换表）。Codex 没有能停的后台任务，照旧。

**空闲释放**（和 `idle-watch.ts` 的 `releaseBlocker` 逐条对照）

| 现在挡住释放的条件 | 改后 |
|---|---|
| 不是做事的会话 | 不要这条：Reporter 的会话几分钟就结束，轮不到 |
| 进程不在运行、正在释放、正在打断、在等额度、有后台任务、Claude 暂停中 | 包里已有 |
| Agent 没有报过会话 ID | 补上 |
| 正在压缩 | 补上 |
| Agent 在工作（回合在进行，且不是在等用户能看到的请求） | 包里已有「在工作」，补上「在等使用者时不算」 |
| 有输入正在发送或结果不明，或回答的送达不明 | 补上结果不明的那一半（正在发送的包里已经算在工作） |
| 有没 detached 的权限请求在等 | 补上 |
| Issue 不在进行中、Reporter 在整理 | 去掉（I13） |
| 设备不在线 | 设备上不用判断 |

- 手动释放：`release(tx, sessionId)`，不看空闲了多久，别的条件照上表。会话行的 `release` 多记 `cause`（`idle` 或 `manual`）。

**policy**

```ts
interface SessionPolicy {
  /** 已有：丢了之后回来时说的话、额度到点继续时说的话。null：不自己回来，也不自己继续。 */
  autoInput: AutoInput | null;
  /** Claude 暂停解除后，在工作时被停掉的会话自己回来还是等输入。缺省 'resume'（现在的行为）。 */
  afterHalt: 'resume' | 'wait';
  /** 回合结束后的后台任务。null：不管（现在的行为）。 */
  tasks: { timeoutMs: number; message: { text: string; origin: string } } | null;
}
```

- `configure(tx, sessionId, patch)`：改 policy 的几项。另带一个可选的动作 `quota: 'manual'`：把当前这次额度等待改成不自动继续，原因记 `cancelled`（现在的 `cancelAutoContinue`）。Claude 暂停时：`afterHalt` 是 `'wait'` 的会话，设备自己把正在等的额度改成手动，原因记 `halted`（现在 Server 的 `makeManual`）；`'resume'` 的不动，暂停只是挡着它（会话包现在的做法，`quota.ts` 第 59 到 63 行）。进 To Merge 时另有两个动作（B8b 决定 26，和旧路的 `stopIssueSessions` 一致）：`quota: 'end'` 结束额度等待，`requests: 'withdraw'` 把还在等的请求照用户停下的规则撤回（提问、权限作废，plan 原生的 detached）。
- Issue 给的取值：主会话且 Issue 没结束时，`autoInput` 是 `@vibench/prompts` 的那两句、`tasks` 是 20 分钟加那句代发的消息；被接替或 Issue 结束时两样都是 `null`。Reporter 的会话两样都是 `null`。

**启动**

- `launch.permissions`：`'full'`（缺省）、`'read'`（只有只读工具）、`'read_with_cli'`（只读工具，加上只许运行 `launch.cli` 指的那个命令行和固定的只读 git 规则）。6A 里设备把它翻成现在内部的 `role`（`coding`、`side`、`reporter` 加 `reporterCli`），B10 把内部的名字也改掉。Codex 不支持后两种，照旧在建进程之前拒绝。
- `launch.cliEnv: true`：启动进程时加 `VIBENCH_URL`（设备当前的 `serverUrl`）、`VIBENCH_SESSION`（会话 ID）、`VIBENCH_SESSION_AUTH`（`sessions.open` 带来的 `cliCredential`，存 `as_secrets`）。
- `send` 多收 `images`（和现在 `session.start` 的 `images` 同一个结构），只在这条会话还没有 Agent 会话 ID、或者这条输入带 `fresh` 时收（第一条消息和重试的那一条），别的输入带了就拒绝。
- `launch.retryStart: true`（I18）：这条会话不进 `dead`。会话包里把会话标成 `dead` 的地方有两处，都要看这个选项：`failStart`（`end.ts` 第 106 行，启动失败）和 `recoveryFailed`（`recovery.ts`，恢复失败且不能再试时 `dead: !retryable`）。带这个选项的会话在这两处都只是结束（`ended` + `failed`），事件照写。代理里 `open` 被设备拒绝时标 `dead` 的那一处（`refuse()`）不看这个选项，照第 5 期不改：这时设备上没有这条会话，没有可以重来的东西（问题 3「设备的会话库丢了」）。不带这个选项的会话（Coordinator 的）照旧。
- `send` 的选项 `fresh: true`：只对已经结束的会话有效（还在运行就拒绝，`session_not_ended`）。设备在收下这条输入的同一个事务里把上一次运行留下的东西清掉，和旧模块 `prepareStart` 对已有会话清的一样（`launch.ts` 第 118 到 128 行的那几列和 `CLEARED_END`；另外第 89 行的 `endWait` 结束额度等待）：
  - `agentSessionId`、`transcriptPath`、`startedAt`、`contextUsage`：Agent 那边从头开始，`session_started` 记的不是恢复。
  - `endReason`、`endedAt`、`error`、`lastEnd`、`recoveryFailed`、`backgroundStop`：上一次是丢了或被暂停停掉的（`lost`、`halted`）时，不清的话 `recovery.ts` 的 `claim()` 会把这次启动当成恢复（`recover.report` 为真），启动后发的是 `recovered` 而不是 `started`。
  - `usage`：置空，而且这条输入不走 `input.ts` 第 49 到 52 行「在等额度时来了输入就转成继续中」的那一支。等额度的会话如果已经结束（被释放了，或者设备重启过），重试之前不会经过 `stop`，只有这里能结束这次等待；不清的话 `usageLimit` 还在，旧的 `rearms` 也会带进新的一轮。
  - 然后照普通输入处理：它让会话回来，会话包已有的规则把这次启动定成 `fresh`（`recovery.ts` 的 `kept()` 看 `agentSessionId`），发 `started`。不带 `fresh` 而会话没有 Agent 会话 ID 的（第一次启动就失败了），同样是 `fresh`。
- **每一次启动失败、恢复失败都要有自己的一条事件**。现在这两种事件的去重键是 `run:<runSeq>` 和 `end:<runSeq>`，`runSeq` 只在启动真的发出去时才加一；可以重试之后，同一个 `runSeq` 上会失败第二次（最明显的一处：`lane.ts` 第 110 到 118 行缺地址的失败发生在加一之前）。A5 把缺地址的判断挪到给这次启动编号之后，并保证别的「没发出去就失败」的路径上键也不重（做法由 A5 定，验收是连续两次失败各有一条事件）。
- `serverUrl`：设备先用内存里这次 welcome 给的，没有就用 `as_meta` 里上一次的。只有带 MCP 或 `cliEnv` 的会话在两样都没有时启动失败（`no_server_url`）；现在是所有会话都失败，连正在恢复的会话也被记成 `dead`（`lane.ts` 第 110 到 117 行，审阅核实）。恢复中的会话缺地址时改成「恢复失败、可以再试」，不走 `failStart`。
- 还没连上 Server 时的恢复（第 5 期留下的 D25 问题）：设备按自己库里的记录恢复不离开 Server 的会话；连上之后照 D25 对账，Server 不认的会话停掉并标 `detached`，和现在一样。

**时间线上原来由 Server 写的条目**（I25）

| 条目 | 现在谁写 | 改后设备在什么时候写 |
|---|---|---|
| `interrupt`（之后原位改成 `turn_end`） | `service.ts` 打断时 | `interrupt` 命令被接受时 |
| `session_interrupted`，原因 `paused` | `recovery.ts` 对账时、`idle-watch.ts` 释放时、`ingest.ts` 在适配层写的那条上补原因 | 适配层在结束事件是 `shutdown`、`lost`、`halted` 时已经写了这条（没有 `paused`）：会话结束且当时不在工作（`lastEnd.wasWorking` 为假）时，包给这条补上 `reason: 'paused'`；释放生效时把适配层写的 `session_ended` 换成带 `reason: 'paused'`、`pausedBy`、`idleMinutes` 的这条（和旧模块 `ingest.ts` 第 161 到 162 行一样）。对账发现丢了（没有原生事件）的结束，包自己写这条。2026-12-09 核对：这些包里现在都没有 |
| `background_stopped` | `background-watch.ts` | 见上 |
| 压缩的条目 | `compaction.ts` | 见上 |
| `user_message` | `service.ts`、`launch.ts` | 包里已有 |

这些条目（连同压缩条目和安定时去掉 `backgroundPending`）只对 `options.policy.statusItems` 为真的会话写，Server 给 Issue 的会话都带上；Coordinator 的会话不带，时间线和第 6 期之前一字不差（审阅 rl-p6-rev2 B1：Coordinator 的 Worker 时间线把任何 `session_interrupted` 都显示成「进程中断了」，决定 20 因此作废）。

6A 的验收之一：把同一份录制分别喂给旧模块和会话包，时间线逐条相同，这一次**连原来由 Server 写的条目一起比**（现在的 `sessions-items-parity` 把它们排除在外）。

#### 问题 3：历史数据

用户定的（2026-12-09，推翻原来的「看历史全在 Server，恢复时按需下发」）：**升级前的会话只读，不下发、不迁移。**

**留在原来的表里。** `sessions` 的会话状态列和 `session_items` 不删、不搬。切换之后没有任何代码写升级前会话的这些列和条目（删除会话时删它的行除外）。删 plan 也不写：`session_items.issueItemVersionId` 这一列从 B3 起没有人读，它指向 `issue_item_versions` 的外键在 B3 的迁移里去掉（「数据变动」）。`session_events` 照问题 4 备份后删。

**读的时候按会话分。** 一条 `ses_` 会话在 `as_replica_sync` 里有行就是新会话，读副本；没有就是升级前的会话，读 `sessions` 的列和 `session_items`。分的地方只有两个函数：`facts.ts` 的 `factsOf` 和 `items.ts` 的 `itemTable`（B3 写，切换之后两支都留着）。`open` 在调用方的事务里就写下 `as_replica_sync` 的行，所以新会话从建出来的那一刻起就读副本（开工前要核对第 30 项）。开发期间开关是 `legacy` 时没有「只读」这回事，旧模块照常读写；开关是 `device` 时，库里已有的旧路会话就是只读的，和切换之后一样。

2026-12-09 核实：B3 的旧表那一支直接留下不够，另要三样。

1. **读的入口要搬出旧模块。** 现在它们在 `domain/sessions/service.ts`（`get`、`getRequest`、`listItems`、`getItem`，分页的 `pageCursor` 第 3090 行、`turnsBefore` 第 3121 行）和 `requests.ts` 第 26 行的 `requireRequest`。B3 把读法写进 `issue-sessions/items.ts`，旧模块删掉之后它还在。
2. **读之前的修复不带过来。** 上面四个读的方法每次读之前先改库（`repairContinuedQuestions`，`service.ts` 第 368 行），Server 启动和设备连上时还各有一处整理（`recoverAfterRestart`，`service.ts` 第 2687 行；`reconcile`，`recovery.ts` 第 111 行）。它们该做的最后一次由切换的迁移写定（下面「切换时写定」）。
3. **`domain/waiting.ts` 对旧模块的依赖要去掉。** 它第 7 行从 `sessions/continuation-evidence.ts` 引了三样。`continuationKinds` 用在 `continuedPlans`（第 73 行）：非原生的 plan 交出之后会话又收到普通消息，就不算在等。这条规则新会话照样要用，所以 B3 把这个谓词写进 `waiting.ts` 自己，对着 `itemTable` 给的表（2026-12-10 审阅 S7）。另两样（`isClosableQuestion`、`questionWasContinued`）只管 detached 的提问过没过期：只读的会话不等用户（下表），新会话的过期由设备算好（I29），B9 连同旧模块一起删。

**只读的会话在 HTTP 上是什么样**（`factsOf` 的旧表那一支和 `toSessionView`）：

| `Session` 的字段 | 升级前的会话 |
|---|---|
| `readOnly`（新加，见「接口变动」） | `'legacy'` |
| `status`、`endReason`、`exitCode`、`errorMessage`、`errorDetail`、`turns`、`lastSeq`、`agentSessionId`、`observedModel`、`authSource`、`contextUsage`、`startedAt`、`endedAt`、`updatedAt`，业务行来的各字段 | 照 `sessions` 的列，和升级前相同 |
| `canResume`、`paused`、`busy` | 假 |
| `waitingForUser`、`compaction`、`usageLimit`、`backgroundStop`、`promptCacheExpiresAt` | 空 |
| `pendingInputs` | 空数组 |

条目照 `session_items` 原样，编号不变。

**界面上怎样不显得还能操作**（2026-12-09 核实了 Web 现在各看什么）：

| 入口 | Web 现在看什么 | 怎么处理 |
|---|---|---|
| 输入框、「恢复会话」 | 会话活着、暂停、`canResume`（`session-state.ts` 第 130 到 140 行）。live 上 8 条暂停的会显示输入框，1 条已结束的会显示「恢复会话」 | B2：`readOnly` 非空时这些操作全部不可用，输入框的位置换成一句说明（Issue 已结束时的那一句就在这个位置，`Composer.tsx` 第 184 行）。文字由实现定，要说清三件事：这条会话为什么只能看、内容都还在、怎样新建会话接着做。Web 没有现成的「会话只读」：被接替的较早的会话现在照样能发消息、能恢复，只多一行提示 |
| 提问、权限的卡片 | 只看条目的 `state` 是不是 `pending`（`question.ts` 第 292 行、`QuestionCard.tsx` 第 28 行），不看会话 | 迁移把升级前会话里还等着的提问和权限请求一次改成已取消（下面），Web 不用为它改 |
| plan 的卡片 | 版本的 `state`（`PlanCard.tsx` 第 55、92 行），待审阅的显示「打开审阅 / 执行 Plan」 | 版本不动。审阅和执行照常（执行本来就另开会话；先停提交它的会话那一步，对只读的会话无事可做）。**发回**不行：Server 的入口返回 `session_read_only`；Web 照「提交它的会话已经删掉的 plan 版本」处理（不能发回、可以执行，术语表「删除会话」）。那个判断只看版本的 `sessionId` 是不是空，手机上的审阅页也不加载会话，所以 B1 给版本的视图加 `sessionReadOnly`，B2 让这个判断多看它（2026-12-10 审阅核实，开工前要核对第 32 项） |
| 送达情况未知的输入 | 条目的 `delivery`，文字里有「没有回应就再发一次」（`entries.tsx` 第 258、273 行） | 照旧显示，不改。live 上 3 条，都在已完成的 Issue 里 |

**切换时写定**（B9 的迁移，SQL，只做一次；迁移时 `sessions` 里的每一行都是升级前的会话）。做的是现在 Server 启动、设备连上、读的时候做的那几样的最后一次：

| 写定什么 | 现在是谁在做 | live 上（2026-12-09） |
|---|---|---|
| 还是 `starting`、`running` 的会话改成 `interrupted` + `lost` | `reconcile` 的 `markInterrupted` | 0 条 |
| `delivery` 还是 `pending` 的用户消息改成 `unknown`，错误的文字用现在那一句（`DELIVERY_UNKNOWN`） | `markPendingMessagesUnknown` | 0 条 |
| `answerDelivery` 还是 `pending` 的请求改成 `unknown` | `recoverQuestionDeliveries` | 0 条 |
| 还等着的提问和权限请求（不含 plan）改成已取消，取值照旧模块停止会话时作废请求的写法（`withdrawPending`） | 读的时候的 `repairContinuedQuestions` 只管其中被后续输入接过去的那些 | 0 条 |

迁移的日志记每一样改了几行，发布记录里写明。plan 请求的条目不动（它的状态在版本上，I10）。Issue 的状态和关注不动。

**写的入口对只读的会话**（新的服务里，`factsOf` 说这条会话只读时）：

- 发消息、恢复、回答、决定权限、发回 plan、压缩、打断、手动释放、额度继续、重新回报：409 `session_read_only`，文字说明要新建会话。
- 停止、结束 Issue、「先停再开」里的停：无事可做，当成已经停了。接替时给原主会话发的 `configure` 不发。
- 新建会话、执行 plan、合并、rebase、后续会话：照常，新会话的 `previousSessionId` 照旧指向它。
- 重试：另开一条新会话（I18）。
- 删除：升级前的会话只删 Server 上的行（业务行和 `session_items` 里它的条目），不调代理的 `forget`。
- Reporter、空闲释放、后台任务、自动恢复都够不着只读的会话：没有事件，也没有进程。
- 主分支的持有照旧按 Issue 算，「这条会话跑过没有」读 `sessions.startedAt`。

**设备的会话库丢了**（设备报了新的库 ID；命令得到「没有这条会话」的答复；对账时设备说没有）。Issue 的会话照第 5 期对 Coordinator 的规则，代理的 `markLost` 不改（`proxy.ts` 第 601 到 674 行，2026-12-09 核实）：会话标 `lost` 和 `dead`，排着的命令和输入记失败，还没结束的写 `ended`，写一条 `recovery_failed`（`retryable` 为假）。不收回，不下发。Issue 一侧：

- `factsOf` 对 `dead` 的会话给 `readOnly: 'dead'`，写的入口同上（删除照常调 `forget`：设备上没有这条会话也答复成功）。读照常读副本。
- 对 `recovery_failed` 的反应多一支：`retryable` 为假、是主会话、Issue 在进行中时，Issue 记成出错，`errorText` 说明这台设备上的会话数据不在了、要新建会话；不升 `resume_needed`（待你处理的操作「回复」要有可恢复的会话）。之后用户点重试或新建会话，都是另开一条。
- `open` 被设备拒绝（`refuse()`，`proxy.ts` 第 575 到 593 行）也照第 5 期：会话是 `dead`，写 `start_failed`，Issue 照 `start_failed` 记错误，重试时另开一条。`retryStart`（I18）管的是设备上已经有这条会话的两处，不管这一处。
- 新加的命令对 `dead` 的会话，和 `origin` 是 `legacy` 的会话（第 5 期搬进副本的 Coordinator 旧会话），在代理的入口就挡住，分法照现在的两种：`answer`、`compact`、`add_request` 照 `send`（抛 `session_dead`）；`release`、`configure` 照 `stop`（什么都不做）。
- 砍项之前为收回给代理写的三处改动（`stop()` 开头对 `open` 被拒的那个提前返回、`confirm()` 里收回的分支、`answered()` 的兜底）不做了。**代理仍然要为新命令改**：`lastWord()`、`stop()` 取消没发出的命令、等待的交接、`refuse()`、`confirm()` 里按命令种类分的地方都要认新命令，见「逻辑变动」6A 表后面那一段。`answered()` 那条兜底防的是死循环：命令发给了一条 `legacy` 的会话，得到「没有这条会话」，留在在途又被立刻重发。入口挡住之后这样的命令发不出去，A6 用一条测试守着：对 `dead`、`legacy` 的会话调每一条新命令，`as_commands` 里都没有新行。

**以后要恢复升级前的会话**，可以单独补（把一条会话的行下发到设备，或者只把 Agent 会话 ID 交给一条新会话）；要统一读法，可以单独做一次迁移把两张表搬进副本。这一期都不做，也不为它们预留字段。

#### 问题 4：原始事件表

用户定的：Server 不再存，先整库备份再删表。补上细节：

- 备份用迁移本来就做的那一份（`VACUUM INTO`，核对过行数和完整性）；安装版升级时是升级事务的快照。发布记录里写下它的路径，不自动删。
- 删表之前要先搬走的三处运行时回读见 I22，都在 6A 做完，新路用上。
- 迁移删表之后库文件不会自己变小。Server 启动时库里的空闲页超过四分之一就做一次 `VACUUM`（live 上预计从约 890 MB 降到约 130 MB）。`VACUUM` 期间整个库被独占，Server 这段时间不应答。B8a 在 live 库的拷贝上量耗时和要的磁盘余量（要另有一份新库那么大的空间），和安装版升级等 Server 起来的时限（`service.health_seconds`，`apps/cli/src/admin/upgrade.ts`）比：超过时限的一半就不放在启动里做，改成升级命令在启动 Server 之前做这一步。
- 排查的入口：`session:inspect` 读设备库的 `as_events`；升级前的会话读不到，命令明说「在升级前的备份里」并给出备份的位置。

#### 问题 5：拆成几步

见「实施步骤」。两段：6A（会话包补能力），6BC（Server 接上新路，然后切换、删旧路、改协议）。多出来的只有开发期间那个全局的选路开关（I5）。

中间状态下 master 上 Issue 的会话始终可用，而且只走一条路：

- 6A 合入后：Issue 全走旧路，会话包多出来的能力没人用。
- 6BC 切换（B9）之前：开关缺省 `legacy`，Issue 全走旧路；新路只在测试和 stack 里把开关设成 `device` 时走。从 B1 起「压缩中不能发消息」对旧路也生效（在 HTTP 的入口挡住，不改旧模块，见「接口变动」）。
- 切换之后：只有新路，升级前的会话只读。

#### 问题 6：对照测试的去向

| 测试 | 6A | 6BC，切换之前 | 6BC，切换（B8a、B9） |
|---|---|---|---|
| `sessions-items-parity`（同一份录制喂两边，比时间线） | 素材加上请求、plan、压缩、后台任务的录制；比较范围加上原来由 Server 写的条目 | 不变 | 删旧的那一半之前（B8a），把旧模块对每份素材的输出写成 JSON 放进会话包的 `test/fixtures/expected/`；测试改成「会话包的输出等于这份期望值」 |
| `sessions-recovery-parity`「两边一样」的六条 | 不变 | 不变 | 旧的那一半删掉；新的那一半本来就跑在会话包自己的测试里，留下 |
| `sessions-recovery-parity`「有意不同」的四条 | 不变 | 每条都在下表里有了结论，由引擎对照测试的「允许的差别」名单守着 | 删 |
| 新增：引擎对照 | — | Server 的 HTTP 级 Issue 测试在两种引擎上各跑一遍（B8b）；结果不同的用例必须在「允许的差别」名单里，名单里的每一条对应本 spec 的一个决定 | 只剩新路，期望值不改，名单留作文档 |

「有意不同」的四条各自的结论：

| 差别 | 结论 |
|---|---|
| 后台任务刚跑完、还没安定时丢了，新的算在工作 | 用新的 |
| 自动送话关掉时，新的只报结束、不恢复在工作的会话 | Issue 的主会话总是给 `autoInput`，碰不到 |
| `VIBENCH_AUTO_RESUME` 关掉时，新的有排着的输入仍会带着回来 | 用新的：那是用户自己发的输入 |
| Claude 暂停解除后新的自己继续 | 用新的（用户 2026-12-09 定，「和现在不同的行为」第 4 条） |

#### 边界：Issue 的状态怎样留在 Server

「谁调谁」只有两个方向：

- **Server 调会话包**：`issue-sessions` 在自己的事务里写业务行，同时调 `SessionsApi` 的命令。命令只是写进 `as_commands`，事务提交之后才发往设备。所以「出队、建会话、Issue 变成进行中」「回报生效、开验证会话」这些现在在一个事务里的事，仍然在一个事务里。
- **会话包告诉 Server**：事件。`issue-sessions` 的每个反应在一个事务里做完并 `consume`。反应只看这个事件属于哪条会话（按 Server 自己 `sessions` 表里的记录找 Issue，不信事件里带的归属）。

各样业务状态放在哪、什么时候变：

| 业务状态 | 在哪 | 怎么和会话衔接 |
|---|---|---|
| `writesCode`、主分支持有、`mainReleasedAt` | `sessions`、`issues` | 持有的判断要「这条会话跑过没有」：经 `factsOf` 读（新会话是副本的 `startedAt` 非空）。重新占用（`reclaim`）在 `started` 事件的反应里做，和在用户发消息、回答之前做（同现在） |
| 排队（`issue_queue`、`QueuePump`） | Server | 准入时调新服务的启动、追加、执行、合并；出队和 `open` 同一个事务 |
| worktree | Server（`worktrees.ts`） | 建 worktree 在 `open` 之前，各自的事务（同现在）；回合安定后看一眼 git 挂在 `settled` 上；目录不在时拦输入的检查留在 Server 的入口 |
| 验证和 Code Review 的后续会话 | Server | Reporter 回报生效 → 停当前会话并等它结束 → 一个事务里写 `followUpAt` 加 `open` 加 `send` |
| 合并会话、判成败 | Server | 开法同上；成败仍是 Reporter 的结论加 git 的观测，条件里「回合号对得上」读副本的 `turnCount`，「会话空闲」读副本 |
| 主会话与旧会话 | Server（`sessions` 表里谁最新） | 接替发生时，在同一个事务里给旧主会话发 `configure`（policy 清空） |
| plan 的版本 | Server | I10 |
| 关注、活动 | Server | 全部在事件的反应里写；活动指向条目用 `(sessionId, 条目编号)`，原来指向 `session_items` 的外键在 B3 去掉 |
| Reporter 的状态（`reportStatus`、`reportTurn`） | `sessions` | `settled` 的反应里决定开不开始回报；回合号对的是副本的 `turnCount` |

先停再开的编排（结束 Issue、执行 plan、合并、追加会话、后续会话）：`stop` 写进一个事务，然后等副本里这条会话结束，最多等 120 秒（`AgentSessions.stop` 现在就是这样等的），等到了再开下一个事务。等不到按临时错误报给用户，什么都不改。内存里的并发保护（`in-flight.ts` 的那几种键）原样搬到新目录。

#### 「设备侧不出现业务的名字」怎么守

- 会话包和 Dispatcher 的代码里不出现 Issue、Reporter、Coordinator、plan 版本、主分支、worktree 归属这些词。owner 是 Server 给的标签，设备只存、只原样带回，不按它的取值做判断。
- 设备上的每条新规则只看这一条会话自己的行、条目和原生事件。要看别的会话或 Issue 的（是不是主会话、Issue 结束没有），由 Server 变成 policy 的取值带下去。
- 协议里剩下的业务名字在 B10 改掉：`project.*` 改 `repo.*`；`role`、`reporterCli` 改成 `launch.permissions`、`launch.cli`；Dispatcher 里的 `REPORTER_GIT_RULES` 改名（规则内容不变）。
- 守的办法：会话包现有的 `test/boundaries.test.ts` 加一条，抹掉注释和字符串之后，`packages/sessions/src`、`apps/dispatcher/src` 里不许出现这几个词（大小写不论）；`packages/protocol/src` 在 B10 之后同样。条目内容里的业务词（比如 plan 请求的 `via: 'reporter'`）是 Server 带下去的数据，不在检查范围里。

#### 「结果不明的输入自动变成已送达」的具体行为

一条用户输入从发出到有结果，改后只有这几种情形：

| 情形 | 现在 | 改后 |
|---|---|---|
| 设备不在线时发 | 当场报「设备不在线」，不进时间线 | 一样 |
| 命令写下了，还没送到设备连接就断了 | 时间线上标「送达情况未知」，提示再发一次；用户再发，Agent 可能收到两遍 | 显示「发送中，等设备回来」（`Session.pendingInputs`）。设备回来后代理重送同一条命令，设备按输入 ID 只收一次，照常送给 Agent，条目出现在时间线上 |
| 设备收下了，答复丢了 | 同上 | 同上；重送时设备发现已经有这条输入，答复第一次的结果 |
| 设备把输入交给 Agent 之后，Agent 的受理回执没等到（Claude 25 秒） | 标「送达情况未知」，永远不变 | 先标「送达情况未知」；之后的原生消息里出现这条输入的 ID（Claude 的回显），自动变成已送达，提示消失；一直没出现就一直是未知，提示的文字和现在一样 |
| 同上，Codex | 标「送达情况未知」，永远不变 | 一样：Codex 没有能证明送达的原生证据 |
| Dispatcher 重启时正在发 | 标「送达情况未知」 | 先标未知；会话恢复之后对话历史里有它就变成已送达（Claude），没有就保持未知 |
| 送失败（会话已停、启动失败） | 条目标「发送失败」，留在时间线 | 一样；还没到设备就失败的输入没有条目，列在 `pendingInputs` 里标失败，直到这条会话有下一条输入 |

- 不自动重发结果不明的输入：Agent 是否收下不确定时，重发可能送两遍。这条不变。
- Issue 一侧在什么时候做「输入到了之后」的那些事（清关注、清 Issue 的错误、清后台任务被停的提示）：挂在 `input_delivered` 上。现在是命令成功的那一刻，时机相同；结果不明的输入事后被证明送达时，现在不会补做，改后会补做。

#### 回滚

见「升级和回滚」。原则：发布前有整库快照，回滚是换回旧的二进制、恢复快照，并在每台升级过的设备上换回会话库的备份。没有不用回滚的退法：生产里没有选路的开关。

### 数据变动

#### 6A

设备库（核心表在 `packages/sessions/src/schema.ts`，设备旁表在 `src/device/schema.ts`，都走设备库的迁移；副本表和核心表用同一组列，Server 的迁移跟着加）。全部是加列，不重建表；加列之后触发器要不要重建，照会话包 `AGENTS.md` 的规则：

| 表 | 变动 | 说明 |
|---|---|---|
| `as_sessions` | 加 `policy`（JSON：`afterHalt`、`tasks`；`autoInput` 仍用原来的列） | 缺省 `{ afterHalt: 'resume', tasks: null }` |
| `as_sessions` | 加 `compacting`（JSON，可空：`{ since }`）、`background_wait_since`、`background_stop`（JSON，可空） | 取值和旧 `sessions` 表的 `compaction.since`、`backgroundWaitSince`、`backgroundStop` 相同 |
| `as_sessions` | 加 `observed_model` | 适配层已经算出来（`adapters/{claude,codex}/view.ts`），现在 `ingest.ts` 没存。副本行里缺的观测只有这一个：`authSource` 已有，退出码在 `error` 里（2026-12-09 审阅核实） |
| `as_sessions` | `release` 的 JSON 里加 `cause` 和 `minutes` | `cause` 是 `idle` 或 `manual`，已有的行当 `idle`。`minutes` 是释放时已经空闲的分钟数，「暂停连接」条目的 `idleMinutes` 取它，和旧模块的 `release.minutes` 一样（brief 决定 18） |
| `as_sessions` | `launch` 的 JSON 里加 `planMode`、`requests`、`permissions`、`cli`、`cliEnv`、`retryStart` | 不加列；缺省值等于现在的行为 |
| `as_secrets` | 加 `cli`（可空） | Agent 命令行的凭据。`credential` 一列不动：`sessions.open` 一直带着它（代理对每条会话都算，`proxy.ts` 的 `credentialOf`），不带 MCP 的会话也有值 |
| `as_sync` | 加 `detached_at`（可空） | 标 detached 的时间。整条删除按它算 30 天，不按会话的结束时间：被删的常常是早就结束的会话 |
| `as_meta` | 新键 `server_url`、`idle_timeout_ms`、`auto_resume` | 上一次 welcome 给的配置 |

不改的：`as_items` 的主键和编号照旧（设备库里全表自增）。砍项之前要重建它，是为了把升级前的条目原号下发到设备；不下发就不用。不同设备上的会话可以有相同的条目编号，副本表的主键本来就是 `(session_id, id)`。

设备库的结构版本因此加一：旧的 Dispatcher 打开迁移过的库会报 `store_ahead`，回滚见「升级和回滚」。

Server：

- `as_commands.kind` 多六种：`answer`、`compact`、`release`、`configure`、`add_request`、`forget`。
- `as_replica_sync` 加 `policy`（JSON，可空：Server 最后一次要这条会话用的 policy，随 `open`、`configure` 更新）。
- `as_replica_items` 加两个索引：`(session_id, request_id)`、`(session_id, tool_use_id)`（设备库的 `as_items` 已有；新路上按请求找条目是常用的读）。

#### 6BC

**B3 的迁移**（切换之前合入，旧路上行为不变）：

- **`issue_activities.sessionItemId` 去掉指向 `session_items` 的外键**（值不变；照 `apps/server/AGENTS.md`「迁移」重建表）。新会话没有 `session_items` 的行，Server 运行时开着外键检查（`db/client.ts`），不去掉的话新路写第一条带条目的活动就会抛错。之后这一列和 `sessionId` 一起指一条条目：升级前的会话指 `session_items`，新会话指副本。
- **`session_items.issueItemVersionId` 去掉指向 `issue_item_versions` 的外键**（值不变，重建表，索引照原样；2026-12-10 审阅 B1）。这个外键没有 `ON DELETE`（`db/schema.ts` 第 947 行），现在删 plan 靠 `plan-removal.ts` 的 `detachRequests` 先把这一列清空、再删版本（第 189 到 207 行、第 111 行）。切换之后不再写 `session_items`，不去掉的话，删掉升级前会话交的任何一版 plan 都会在 `DELETE FROM issue_item_versions` 上抛外键错误。live 上这一列非空的有 55 行（2026-12-10 只读查，其中 6 条待审阅）。指向 `session_items`、或从 `session_items` 指出去的外键，live 的库里只有这一个、上一条那一个、和 `sessionId` 指向 `sessions` 的级联删除（留着）。
  - 读：按这一列关联版本的地方（`workbench.ts` 第 40 行、`issue-items.ts` 第 67、118 行、`reports.ts` 第 237 行、`plan-removal.ts` 第 234 行的 `requestsOf`）在 B3 改成按 `(sessionId, requestId)` 关联，新旧会话同一种读法（I10）；B3 之后这一列没有人读。
  - 删 plan 或版本（B4b）：新旧会话一样，按版本的 `(sessionId, requestId)` 记 `removed_plan_requests`，再删版本。开关是 `legacy` 时另外照旧调 `detachRequests`（旧路的 HTTP 读还读条目上存的值）；B9 把这次调用连同旧路一起删。
  - `removal-references.ts` 的外键清单和它的防漏测试跟着迁移改（B3）。
- 新表 `removed_plan_requests`：主键 `(session_id, request_id)`，列 `removed_at`。删 plan 或它的版本时记一行（I33），新旧会话一样；删会话时跟着删。

`sessions` 表不加列、不删列：

- 新会话的行只用业务列（`issueId`、`previousSessionId`、`deviceId`、`role`、`cwd`、`prompt`、`promptImages`、`planMode`、`name`、`title`、`source`、`purpose`、`goal`、`sessionNote`、`templateId`、`agent`、`model`、`effort`、`provider`、Claude 凭证的两列、`claudeRuntime`、`systemAppend`、`writesCode`、`verificationPlanVersionId`、`subjectSessionId`、Reporter 的三列、总结的几列、交付的三列、创建和更新时间）。
- 会话状态的列（`status`、`turnActive`、`backgroundTasks`、`interruptPending`、`rateLimit`、`usageLimit`、`autoResume`、`autoResumedAt`、`lastSeq`、`turnCount`、`endReason`、`exitCode`、`errorMessage`、`errorDetail`、`startedAt`、`endedAt`、`contextUsage`、`observedModel`、`agentSessionId`、`transcriptPath`、`backgroundWaitSince`、`backgroundStop`、`idleSince`、`release`、`compaction`、`authSource`）只对升级前的会话有意义。**新会话的这些列新路的代码一律不读**；建行时 `status` 写 `ended`、别的写缺省值，这样漏改的读者最多把它当成一条已结束的会话，不会当成在运行。
- 新会话没有 `session_items`、`session_events` 的行。

按编号找条目的地方都要带上会话 ID（不同设备上的会话之间、升级前的会话和新会话之间，条目可以同号）。2026-12-10 全仓 `grep`（`sessionItemId`、`eq(sessionItems.id`）是五处：`domain/activities.ts` 的 `subjectActivityEvents`（第 50 行）和 `toActivityView`（第 79 行）；删会话时找它的活动（旧 `removal.ts` 第 72、94 行的 `timelineIds`）；`domain/prompt-inputs.ts` 第 279 行（取区间最后一条的时间，只按编号）；`cli/verification-remove.ts` 第 203 行（`sessionItemId IN (…)` 不带会话，删一条验证会话时会连带删掉别的会话同号条目的活动）。都在 B3 改，旧路上行为不变；B3 动手前再 `grep` 一遍，以结果为准。

**B9 的迁移**（切换），顺序固定：

1. 把升级前的数据写定：问题 3「切换时写定」那张表的四样，各是一条 `UPDATE`。
2. 删 `session_events`（迁移里写 `-- vibench:removes-rows session_events`）。

不删 `session_items`，不删 `sessions` 的任何列，不搬任何行。迁移之前的整库备份照旧（问题 4）。

砍项之前这里有三张表，讲升级前会话的行、列、条目怎样搬进副本；不迁移之后都不需要了，读的时候取什么见问题 3「只读的会话在 HTTP 上是什么样」。以后要把 `session_items` 和这些状态列删掉，先做一次迁移把升级前的会话搬进副本，或者定下不再保留它们。

### 接口变动

#### 协议 29

整期只加这一次版本，分两步改，中间不发布：A1 加消息，B10 删旧的、改名。照「改协议先改示例消息」的顺序，`packages/protocol` 单独提交。

**A1 加的**

新命令（都带会话 ID 和一个键；答复和 `sessions.send` 同一种形状）：

| 命令 | 载荷 | 键 |
|---|---|---|
| `sessions.answer` | `requestId`、`inputId`、`native`（JSON 或 `null`）、`message: { text, origin, interrupt }`、`submission`、可选的 `wait`（代理报过的等待，和 `sessions.send` 的同名字段一样） | `inputId` |
| `sessions.compact` | `commandId` | `commandId` |
| `sessions.release` | `commandId` | `commandId` |
| `sessions.configure` | `commandId`、`policy`（三项各自可缺）、`quota?: 'manual' \| 'end'`、`requests?: 'withdraw'`（决定 26） | `commandId` |
| `sessions.add_request` | `requestId`、`request`（`RequestBody`） | `request:<requestId>` |
| `sessions.forget` | `commandId` | `commandId` |

改动的命令：

- `sessions.open` 的 `options.launch` 加 `planMode`、`requests`、`permissions`、`cli`、`cliEnv`、`retryStart`；`options` 加 `policy`；命令顶层加 `cliCredential`（和 `credential` 并排，不在会话行里）。带 v23 启动选项时「必须是做事的会话、不是 plan mode」的那条校验（`commands.ts` 第 272 到 277 行）换成新选项的说法，约束不变：`permissions` 不是 `'full'` 或 `planMode` 为真时，不许带那几项 v23 启动选项。
- `sessions.send` 加 `images`、`fresh`。
- **`session.send` 的载荷加可选的 `images`**。原始事件那条路不用它（Server 的旧模块不会带），加它是因为设备上本地 runner 把会话包的每次调用都过一遍协议的 `commandSchema`（`local-runner.ts` 第 239 行），zod 会把没声明的字段去掉；不加的话新路第一条消息的图片到不了 Agent。
- `sessions.event` 的 `kind` 多三种（`request`、`request_closed`、`input_delivered`）；`turn_ended` 的内容加 `compact`；`started`、`recovered` 的内容加可选的 `compact`。

`session.*` 别的命令、`event`、`ack`、hello 和 welcome 在 A1 都不动。

**B10 删的和改名的**

- 删：命令 `session.start`、`session.send`、`session.compact`、`session.interrupt`、`session.stop`、`session.stop_task`、`session.answer`；消息 `event`、`ack`；hello 的 `sessions`、welcome 的 `sessions`；它们的示例消息（约 91 个文件）。
- 设备内部还要用的类型（本地 runner 的启动参数、driver 事件转成的会话事件、结束原因）搬进会话包的 `src/runner.ts`，不再从协议包引用；本地 runner 改用包里的 zod 定义校验内部调用。
- 改名：`project.validate`、`project.status`、`project.prepare`、`project.changes` → `repo.*`，载荷和结果不变。影响面（`device-map.md` 第 8 节）：协议源码 2 个文件、示例 10 个、Dispatcher 源码 4 个和测试 7 个、Server 源码 6 个和测试 30 个（约 140 处）、`packages/prompts` 一处类型、文档 4 个。
- 改名：设备内部的 `role`（`coding`、`side`、`reporter`）和 `reporterCli` 改成 `permissions`、`cli`；`REPORTER_GIT_RULES` 改名，规则一条不改。

#### 会话包的接口

`SessionsApi` 加（都收调用方的事务，只写数据）：

```ts
answer(tx, sessionId, requestId, reply: RequestReply): string        // 返回 inputId
addRequest(tx, sessionId, request: { requestId: string; request: RequestBody }): void
compact(tx, sessionId): void
release(tx, sessionId): void
configure(tx, sessionId, patch: Partial<SessionPolicy> & { quota?: 'manual' }): void
```

代理另外有（设备上没有这两个）：

```ts
forget(tx, sessionId): void                       // 删掉这条会话在代理里的全部行，留一条 sessions.forget，见 I31
pendingInputs(sessionId, tx?): PendingInput[]     // as_commands 里没确认、还没在副本显示的 send
```

- `send` 的选项加 `images`、`fresh`。`OpenOptions` 加 `policy`；`LaunchOptions` 加上面六项。
- `SessionState`（`get` 的结果）加：`compacting`、`backgroundStop`、`release.cause`、进程手里等使用者回答的请求数 `asking`、`observedModel`、`dead`（现在有没有，A6 动手前看；Issue 一侧靠它定只读）。
- `ManualReason` 加 `cancelled`、`halted`（和 `@vibench/http` 的取值对齐）。
- `SessionRunner` 加 `compact`、`stopTask`，`send` 带 `images`，`start` 带 `planMode` 和权限。
- 代理给出读一条不是 `send` 的命令的结果的办法（答复了没有、被拒时的错误码），「逻辑变动」时限表里的等待靠它（开工前要核对第 29 项）。
- `onEvent` 的使用者必须认领自己不认识的事件种类而不是抛错（Coordinator 的处理函数加这一条，6A 里做）。

#### HTTP（`packages/http`，单独提交）

全部改动在 B1 一步里，`API_VERSION` 加到 94。契约的历史文件只追加，分两步改就要加两次（I27）。

加：

- `Session.readOnly: 'legacy' | 'dead' | null`。非空时这条会话只能看：`'legacy'` 是升级前的会话，`'dead'` 是设备上已经没有它（设备的会话库丢了，或 `open` 被设备拒绝）。见问题 3。
- `IssueItemVersion.sessionReadOnly: boolean`：交这一版的会话只读，不能发回、可以执行。Web 判断「不能发回」现在只看版本的 `sessionId` 是不是空，手机上的审阅页不加载会话（开工前要核对第 32 项），所以要加在版本上；名字实现时可以换，含义不变。
- `Session.pendingInputs: { inputId, text, origin, createdAt, state: 'waiting' | 'failed', error: string | null }[]`。
- `SendMessageResult` 多一种：`{ item: null; pending: true; inputId: string; session: Session }`，时限内条目还没出现时返回（`session` 里带着 `pendingInputs`）。有条目时照旧 `{ item }`，另加可选的 `inputId`。
- 错误码 `session_read_only`、`session_compacting`，都是 409。

删：

- `SessionCompaction` 的 `reply`（`Session.compaction` 只剩 `{ since }`）。
- `SendMessageResult` 的 `{ item: null; held: true; session }`。Web 现在对 `item` 为空的结果无条件读 `result.session`（`use-desk-actions.ts` 第 95 到 98 行），新的那一种同样带着 `session`。
- `DELETE /api/sessions/:id/compaction/reply` 和错误码 `reply_held`。
- `POST /api/sessions/:id/compact` 的请求体不再收 `text`。Web 带文字调它的有两处：待发回复的输入框，和缓存过期时点发送弹出的「先压缩再发送」（`use-desk-actions.ts` 第 187 到 199 行，2026-12-10 审阅 S2）。后一处在 B1 改成只压缩、草稿留在输入框，按钮的文字跟着改（不能再说「再发送」），「直接发送」不变。
- `GET /api/sessions/:id/events`（I23；`apps/e2e` 里调它的两处跟着删）。

B1 合入时生产还走旧路，所以这一步同时让旧路照新的契约回答。都在 `http/app.ts` 和输出的映射里做，不改旧模块：

- `readOnly` 给空，`pendingInputs` 给空数组，`compaction` 只给 `since`，版本的 `sessionReadOnly` 给假（B3 起经 `factsOf` 算）。
- 发消息、回答提问、发回 plan 的路由在调旧模块之前先看这条会话的 `compaction`，非空就返回 409 `session_compacting`；压缩的路由不传文字。旧模块里待发回复的代码从此没有入口，随 B9 一起删。
- 旧模块引用了被删的类型而编不过的地方：已核实根子在 `db/schema.ts` 第 597 行（`sessions.compaction` 这一列的类型直接用了 `@vibench/http` 的 `SessionCompaction`），把这一列的类型改成在 `schema.ts` 里自己声明原来的形状，旧模块就不用改（开工前要核对第 31 项）。还有编不过的，只许做类型上的最小改动，并写进这一步的总结。

- 别的字段和取值不变。新路的会话，`Session` 的字段从副本这样推：

| 副本 | `status` | `paused` |
|---|---|---|
| `starting` | `starting` | 否 |
| `running` | `running` | 否 |
| `ended`，`endReason` 为空，`recovering` 非空（带 `fresh` 的输入刚收下，还没启动） | `starting` | 否 |
| `ended` + `stopped` | `ended` | 否 |
| `ended` + `failed` | `failed` | 否 |
| `ended` + `released`、`lost` 或 `halted`，正在回来（`recovering` 非空） | `interrupted` | 否 |
| 同上，没在回来，`lastEnd.wasWorking` 为假 | `interrupted` | 是 |
| 同上，没在回来，`lastEnd.wasWorking` 为真 | `interrupted` | 否（Issue 上有 `resume_needed` 关注） |

`paused` 照现在的规则，Issue 已经结束的一律为否。`pausedBy` 不是 `Session` 的字段，它在 `session_interrupted` 条目上，由设备写条目时照 `release.cause` 填。

| `Session` 的字段 | 从副本的哪里来 |
|---|---|
| `endReason` | `error.nativeReason`；没有就取副本的 `endReason`，其中 `released` 报成 `stopped`（现在释放的会话报的就是它） |
| `exitCode`、`errorMessage`、`errorDetail` | `error` 的 `exitCode`、`message`、`detail` |
| `turns`、`lastSeq`、`agentSessionId`、`observedModel`、`authSource`、`contextUsage`、`startedAt`、`endedAt` | 同名的列 |
| `busy` | 进程在，且回合在进行或有后台任务（和现在同一个式子） |
| `compaction` | 副本的 `compacting` 非空时是 `{ since }`，否则为空 |
| `backgroundStop`、`usageLimit` | `backgroundStop`、`usage` |
| 请求条目的 `answerDelivery` | 条目上的值；`as_commands` 里有这条请求还没答复的 `answer` 时，读的时候叠成 `pending` |

**`Session` 每个字段的来源**（2026-12-09 rl-p6-a0 对着 `packages/http/src/sessions.ts` 和 `domain/views.ts` 的 `toSessionView` 逐个列；新路的会话 = Server 的业务行加副本行）：

| `Session` 的字段 | 新路从哪里来 |
|---|---|
| `id`、`issueId`、`previousSessionId`、`name`、`title`、`goal`、`source`、`purpose`、`writesCode`、`sessionNote`、`createdAt` | 业务行（`sessions`）同名列 |
| `deviceId`、`agent`、`model`、`effort`、`planMode`、`claudeRuntime`、`systemAppend` | 业务行同名列（会话创建时的快照；副本里也有一份 `deviceId`、`agent`、`model`、`effort`，同值） |
| `provider` | 业务行 `provider`，Codex 为 `null`（同现在） |
| `delivery` | 业务行的交付三列 |
| `summary`、`report`、`verification`、`review` | 业务行的总结、Reporter 各列，加 `latestSubmissionsOf` 读的提交（同现在，与会话包无关） |
| `waitingForUser` | `domain/waiting.ts`：副本里的请求条目叠上 plan 版本（I10、I33）；Issue 已结束时为 `null` |
| `status`、`paused` | 上面第一张表 |
| `endReason`、`exitCode`、`errorMessage`、`errorDetail`、`busy`、`compaction`、`backgroundStop`、`usageLimit`、请求条目的 `answerDelivery` | 上面第二张表。`usageLimit` 取副本 `usage` 去掉 `rearms`、`turn`、`input` |
| `turns` | 副本 `turnCount` |
| `agentSessionId`、`lastSeq`、`startedAt`、`endedAt`、`observedModel` | 副本同名列（`observedModel` 是 6A 新加的） |
| `authSource` | 副本 `authSource`，Codex 为 `null`；`authMismatch` 由 `provider` 和 `authSource` 现算（同现在） |
| `contextUsage`、`promptCacheExpiresAt` | 副本 `contextUsage` 观测，Server 照 `toContextUsage` 和 `promptCacheExpiresAt` 现在的算法算 |
| `canResume` | 上面算出的 `status` 是 `interrupted`、`ended` 或 `failed`，`agentSessionId` 非空，Issue 没结束（同现在的 `canResume`），而且这条会话不是只读 |
| `updatedAt` | 业务行和副本行的 `updatedAt` 取较晚的（brief 决定 19。Web 靠它分新旧；只取业务行，会话在设备上变了而业务行没动时，推送会被当成旧的） |
| `readOnly` | 副本的同步状态是 `dead` 时为 `'dead'`，否则为空。升级前的会话见问题 3 的表 |
| `pendingInputs` | 代理的 `pendingInputs` |

副本里 `Session` 用不到的列：`rateLimit`（额度观测，只用来排额度等待）、`turnReply`、`gitBase` 和调度用的各列。


#### 配置

- `VIBENCH_ISSUE_ENGINE`：`legacy` 或 `device`，决定整个 Server 的 Issue 走哪条路（I5）。缺省 `legacy`，只有测试和 `pnpm stack` 把它设成 `device`；B9 删掉这个配置，之后只有新路。

### 逻辑变动

#### 6A：会话包、Dispatcher、代理

| 位置 | 改什么 |
|---|---|
| `packages/sessions/src/ingest.ts` | 请求不再一律进 `pendingDeclines`：按 `launch.requests` 分；`'ask'` 时照问题 2 处理。压缩的边界、后台任务的起止。`compacting` 不再写死 |
| `src/lane.ts` | 启动时按 `launch` 带 `planMode`、权限、`cliEnv`；新的动作：交原生答复、发压缩、停后台任务、自动允许权限；每个动作的结果照 `answered` 的规矩处理 |
| `src/requests.ts`（新） | 回答、`addRequest`、detached、过期规则（搬 `continuation*.ts`）、请求的三种事件 |
| `src/compaction.ts`、`src/tasks.ts`（新） | 压缩的条目，`turn_ended` 的 `compact`，压缩中拒绝会变成输入的命令；后台任务的检查（搬 `background-watch.ts` 和 `background-tasks.ts`） |
| `src/control.ts`、`src/input.ts` | `release`、`configure`；`send` 的 `images`、`fresh`（清哪些列见问题 2「启动」）、`continuation`；`interrupt` 写条目 |
| `src/idle.ts`、`src/busy.ts`、`src/end.ts`、`src/quota.ts`、`src/recovery.ts` | 空闲释放的条件对齐；等使用者时不算在工作；结束时写「暂停连接」的条目；`afterHalt`；额度等待改手动；`retryStart` 的会话启动失败、恢复失败都不记 `dead`；每次失败的事件键不重；压缩中结束不算在工作；安定时去掉 `backgroundPending` |
| `src/gates.ts`、`src/lane.ts`、`src/device/sync.ts` | `serverUrl` 的取法和判定，恢复中缺地址不走 `failStart`；welcome 的配置存 `as_meta`；执行六条新命令（`keyOf` 给每种命令取键）；`sessions.forget` 和 `detach()`：停进程、标 detached 并记时间、立刻删凭据；清理时把 detached 满 30 天的会话整条删（I31） |
| `src/adapters/claude/`、`codex/` | 加「允许权限」的格式（从 Server 的 `agents/claude/permissions.ts` 搬纯函数的那部分）；后台任务的读取 |
| `src/remote/proxy.ts` | 六条新命令写 `as_commands`、答复的分类；**按命令种类分的每一处都要认新命令**（表后面那一段：`lastWord()`、`stop()` 的取消、等待的交接、`refuse()`、`confirm()`）；新命令对 `dead` 和 `legacy` 的会话在入口挡住（问题 3）；`pendingInputs`；`forget`（留下的那条命令没有同步状态的行，答复后删掉它自己）；读一条命令的结果；`as_replica_sync.policy` 的写和核对（I34） |
| `src/testing.ts`、`device/testing.ts` | 假 runner 和假设备认新命令；链路照旧过 JSON 和 zod |
| `apps/dispatcher/src/local-runner.ts`、`session-manager.ts`、两个 driver | 本地 runner 的 `compact`（先过 Claude 暂停的检查）、`stopTask`、带图片的 `send`、权限的翻译；`SessionManager` 的 `send` 把图片传给 driver，driver 把它放进这条用户消息 |
| `apps/dispatcher/src/dispatcher.ts`（`onInvalid`）、`local-runner.ts`（`run` 的日志和错误） | `sessions.open` 带的 `credential`、`cliCredential` 和启动参数里的 `VIBENCH_SESSION_AUTH`、`VIBENCH_MCP_TOKEN`，和 Claude API Key 一样遮住再写日志、再放进错误的 `detail`。现在只遮 API Key |
| `packages/coordinator/src/events.ts` | 不认识的事件种类照样认领 |
| `apps/server/src/cli/sessions-real.ts` | 新场景，见「测试与验证」 |

**代理里按命令种类分的地方**（2026-12-10 审阅指出漏了，对着 `proxy.ts` 列的；A6 动手前 `grep` 一遍 `proxy.ts` 和 `device/sync.ts` 里所有 `kind ===`、`inArray(asCommands.kind`，以代码为准，逐处定六条新命令各走哪一支）。规则两句：`answer` 可能变成一条输入、也可能让结束的会话回来，处处照 `send`；`compact` 也会让结束的会话回来，但不带用户的话，只进「最后一句算数的话」和停止时的取消。

| 位置（`proxy.ts`） | 现在认哪些 | 改成 | 不改会怎样 |
|---|---|---|---|
| `lastWord()`（第 265 到 278 行）；`stopShown()` 和 `confirm()` 的 `stop` 一支靠它 | `open`、`send`、`stop` | 加 `answer`、`compact` | 停掉之后用户回答了一条 detached 的请求或点了压缩，会话回来了，「最后一句」却还是那条 `stop`：下一次对账 `confirm()`（第 712 行）会再排一条 `stop` 把它停掉，读的时候也一直显示正在停 |
| `stop()` 取消还没发出的命令（第 1156 到 1164 行） | `send`、`interrupt` | 加 `answer`、`compact`、`release`，记 `failed`（`session_ended`） | 排着没发出的 `answer`、`compact` 留在队里：停止折进了还没发出的 `open` 时，它们排在 `open` 后面，设备回来后把刚停掉的会话又带起来。`configure`、`add_request` 不取消：不启动进程，Reporter 的 plan 可以加到已经停掉的会话上 |
| 等待的交接：`noteUnsent`（第 405 行）、`reportOffline`（第 436 行）、`outgoing`（第 478 行）、`answered()` 清等待和重新起等待的两处（第 530、544 行）、`queuedInputs`；设备上 `device/sync.ts` 的 `takeOverAgain`（第 538 行） | `open`、`send` | 加 `answer`（`sessions.answer` 的载荷加可选的 `wait`）。`compact` 不进 | 起等待的和带等待走的必须是同一组命令，否则代理报出去的等待没有人结束。`compact` 不进的理由：它没有要等的那句话；设备不在线时入口已经当场拒绝 |
| `refuse()` 的 `send` 一支（第 570 行） | `send` | `answer` 照 `send` 清等待；它没有输入条目，不写 `input_failed`，改成通知时带上这条请求的条目编号（`notify` 的第三个参数），Server 照常推 `session.item.updated`。`stop()` 取消一条没发出的 `answer` 时同样 | 回答的接口到了时限先返回「发送中」，之后设备拒绝了这条 `answer`：代理只通知会话变了，请求的卡片停在发送中，刷新才好 |
| `confirm()`（第 690 到 720 行） | `send`、`open`、`stop`、`interrupt` | `answer` 照 `send` 找证据：副本里这条请求不是已回答，也没有键是 `inputId` 的输入条目，就记失败（`lost_on_device`）。别的新命令只标成已确认 | 设备没做成的回答一直算「最后一句」，挡住它前面那条该补发的 `stop` |

`markLost` 和 `refuse()` 对 `open` 被拒的那一支照第 5 期不改；`stop()` 开头那两个提前返回（设备不认识这条会话、`open` 被拒）也不改。

#### 6BC：Server 接上新路

新目录 `apps/server/src/domain/issue-sessions/`（文件名是建议，分工是要求）：

| 文件 | 内容 | 对应旧模块的 |
|---|---|---|
| `service.ts` | 用户命令的入口，和旧 `SessionService` 对外的方法一一对应 | `service.ts` |
| `launch.ts` | 各种开会话：业务行、`open` 的选项（含 policy）、第一条 `send`、出队、活动 | `launch.ts` |
| `events.ts` | 订阅 `onEvent('issue')`，一个事件一个事务：反应加 `consume`，提交后推送 | `ingest.ts` 的业务半边、`activity-events.ts`、`recovery.ts` 的提醒 |
| `commands.ts` | 会话内的命令：发消息、打断、回答、权限、发回 plan、压缩、释放、额度继续与取消；压缩中和会话只读时的拒绝 | `service.ts` 对应的段、`requests.ts` |
| `plans.ts` | `request` 事件建 plan 版本、作废旧版本；执行；`planRequestView`（I10 的叠加） | `plan-requests.ts`、`requests.ts` 的版本半边 |
| `lifecycle.ts`、`removal.ts`、`in-flight.ts`、`delivery.ts` | 结束、重开、删除、并发保护、分支探测 | 同名文件 |
| `facts.ts` | `factsOf(tx, session)`：一条会话当前的事实（契约的 `status`、进程在不在、在不在工作、回合数、`agentSessionId`、暂停、等待、观测、只读）。副本里有这条会话就从副本算；没有就从 `sessions` 的列算，这一支是升级前的会话，切换之后带着只读（问题 3） | `views.ts`、`queries.ts` 里散着的判断 |
| `items.ts` | `itemTable(session)`：副本里有这条会话是 `as_replica_items`，没有是 `session_items`，两边共有的列同名；读条目的分页和单条、读请求（从旧 `service.ts` 搬来，不带读之前的修复） | `service.ts` 的读 |
| `push.ts` | 订阅 `onChange`，owner 是 `issue` 的会话：推 `session.item.created/updated`、`session.updated` | `writes.ts` 的推送 |
| `wait.ts` | `settleWithin`：等副本里出现结果，有时限（I17） | — |

事件到业务反应的对应（每个反应都是幂等的，见下面的矩阵）：

| 事件 | Issue 做什么 | 现在在哪 |
|---|---|---|
| `started` | 主分支重新占用；记活动；恢复排队里的 Issue 不动状态。带 `compact` 的（为压缩带回来的启动）：不重新占用主分支、不清 Issue 的错误和关注 | `ingest.ts` 第 261 到 271 行 |
| `start_failed` | Issue 记错误、升关注；排队准入的那次启动失败就恢复原状 | `launch.ts` `finishLaunch`、`service.ts` `admitHead` |
| `input_delivered` | 清 Issue 的错误、清输入之前的关注 | `deliverSend` 成功的那个事务 |
| `input_failed`、`input_unknown` | 不改 Issue（同现在）；只推送 | `deliverSend` 失败的分支 |
| `request`（提问） | 记活动；是当前会话且在等用户就升 `question` 关注 | `activity-events.ts` 第 54 到 58 行 |
| `request`（plan） | 建 plan 版本、作废旧版本、记活动、升 `plan` 关注；推一次这条条目的更新。`addRequest` 加的（Reporter 的 plan）：版本和 `plan_version` 活动在回报生效的那个事务里已经写了（活动的 `sessionItemId` 先空着），这里只把事件带来的条目编号补到活动上 | `plan-requests.ts`、`activity-events.ts` 第 59 到 75 行、`reports.ts` 的 `applyPlan` |
| `request_closed` | 按原因更新版本（Agent 自己撤回的原生 plan 照现在的规则）；重算关注 | `requests.ts`、`ingest.ts` |
| `turn_ended` | 记活动；`limit` 非空且是主会话：Issue 变 `usage_limited`、升关注；失败的回合：Issue 记错误。带 `compact` 的回合照问题 2「压缩」：完成或被打断的不记活动、不升关注、不算要回报的回合 | `ingest.ts`、`activity-events.ts` 第 78 到 123 行 |
| `settled` | 是主会话、Issue 没在结束、没有关注：`afterIdleTurn`（开始回报或立关注）；worktree 的 Issue 看一眼 git；合并会话结算 | `scheduleIdleCheck` |
| `ended` | 记活动（中断、结束）；`failed`：Issue 记错误 | `ingest.ts`、`recovery.ts` `markInterrupted` |
| `recovered` | 记活动；清 `resume_needed`。带 `compact` 的同 `started` | `prepareResume` |
| `recovery_failed` | 活动上记没恢复的原因；是主会话且 Issue 在进行中：`retryable` 为真就升 `resume_needed`、`errorText` 记原因；为假（设备上已经没有这条会话，问题 3）就把 Issue 记成出错，不升 `resume_needed` | `recovery.ts` `notResumed`；后一支是新的 |
| `waiting`、`resumed` | 设备够不着的等待：推 `session.updated` | — |

Reporter（`domain/reporter.ts`）：开、停 Reporter 的会话那一段抽成一个小接口，两种实现（旧路照现在；新路用 `SessionsApi`，owner 是 `reporter`，自己订阅 `onEvent('reporter')`），切换时旧的那一种删掉。「回合号对得上」读 `factsOf` 的回合数。

跨 Issue 的读者改成经 `factsOf`、`itemTable`（B3，行为不变）：`domain/main-branch.ts`、`queries.ts`（`isSuperseded`、`sessionView`、`agentAtWork`）、`views.ts`（`toSessionView`、`isAlive`、`canResume`）、`waiting.ts`、`attention.ts`、`activities.ts`、`workbench.ts`、`issues.ts`、`projects.ts`、`issue-items.ts`、`plan-removal.ts`、`reports.ts`、`prompt-inputs.ts`、`turn-reports.ts`、`reporter-summary.ts`、`report-decision.ts`、`agent-api.ts`、`agent-access.ts`、`devices.ts`、`monitor.ts`、`claude-guard.ts`、`removal-references.ts`、`cli/issue-move.ts`、`cli/verification-remove.ts`（它直接查 `sessions` 的状态列、删 `session_items` 和 `session_events`，还带指纹调应急停止）。只在一个 Issue 里读的（`reports.ts` 之类）同样经这两个函数。

按 `as_` 前缀分流的七处（`server-map.md` 第 11.5 节 A）改成问代理这条会话的 owner，再分给 Coordinator 或 Issue；代理不认识的 `ses_` 会话是升级前的会话，归 Issue 的服务（只读）：`runtime.ts`、`http/app.ts`、`domain/agent-sessions.ts`、`claude-guard.ts`、`monitor.ts`、`cli/session-inspect.ts`。其中要单独说的：

- `agent-sessions.ts` 第 103 行的 `owns()` 写死了前缀，改成按 owner 是不是 Coordinator 的。
- 应急停会话（`runtime.ts` 第 421 到 424 行）：现在对设备上的会话一律不收指纹。改成 Coordinator 的会话照旧，Issue 的会话支持指纹核对。
- `monitor.ts` 第 290 行只留 Coordinator 的会话，别的 owner 被跳过：加上 `issue`、`reporter`，否则进程监控里看不到 Issue 的进程。
- `devices.ts` 第 210 到 215 行的运行中会话数：开关是 `legacy` 时照现在数 `sessions` 的行，是 `device` 时数代理的 `runningCount`；切换之后只剩后一种。两条路不会同时有活着的会话，不用去重。
- `agent_quota` 的 `session_id`：会话在 `sessions` 表里就写，不在（Coordinator 的）才留空。

删除会话（`removal.ts`、`removal-references.ts`、`cli/verification-remove.ts`）：先停并等它结束（设备不在线就不等），然后一个事务里删业务行、`removed_plan_requests` 里它的行，并调代理的 `forget`（I31）。升级前的会话不在代理里：只删业务行和 `session_items` 里它的条目。删整个 Issue 的全部会话同样。活动按 `(sessionId, sessionItemId)` 找。设备上那一份什么时候没有，由 `forget` 留下的那条命令保证，不由这个事务等：设备在线时几乎是立刻，不在线时等它回来。

重试（`POST /api/issues/:id/start` 对出错或等额度的 Issue，现在的 `startSelectedIssue` 加 `prepareStart`）：主会话的进程还在就先停并等它结束；然后一个事务里更新业务行（和现在 `prepareStart` 对已有会话做的一样，第一条消息和图片取原来存的）、`configure` 把 policy 设回主会话的取值、`send(第一条消息, { fresh: true, images })`、Issue 变成进行中。主会话只读时（升级前的会话，或 `dead`）不走这一段：照新建会话另开一条（现在的 `prepareAppend`），第一条消息和图片取主会话行上存的 `prompt`、`promptImages`，Issue 变成进行中；`previousSessionId` 指向原主会话，设备和目录照新建会话的取法。和现在的 `prepareAppend`（`launch.ts` 第 359 到 427 行）有三处不同，B5 照做：新行的快照照原主会话的抄（`planMode`、`writesCode`、`purpose`、`source`、`agent`、`model`、`effort`、`provider`、Claude 运行方式、`name`、`title`、`goal`），不取 Issue 现在的默认；第一条消息原样用存下的那一份，不再经 `composeLaunch` 拼一遍；带上图片，启动前做现在重试做的附件送达检查（`startSelectedIssue`）。

各接口等结果的时限（I17；时限用现在等命令的那个配置 `VIBENCH_COMMAND_TIMEOUT_MS`）：

| 接口 | 等什么 | 等到的是失败 | 到时限还没有结果 |
|---|---|---|---|
| 启动 Issue、重试、恢复、执行 plan、合并、rebase、追加会话、后续会话；压缩时先恢复的那一段 | `started`，或 `start_failed`、`recovery_failed`、命令被拒 | 200，`startError` 照现在的形状，错误码取设备给的 | 200，`startError` 为空，会话显示启动中；结果之后走推送 |
| 发消息 | 这条输入的条目出现 | 设备拒绝：照现在抛同一个错误码 | 200，`{ item: null, pending: true, inputId, session }` |
| 回答提问、决定权限、发回 plan | 请求条目变成已回答，或改发的那条输入的条目出现 | 照现在抛（`request_delivery_unresolved` 等） | 200，返回当前的会话和条目，请求的 `answerDelivery` 是 `pending`。不再抛 `command_timeout`、`dispatcher_disconnected`、`send_unknown` |
| 打断、手动释放 | 命令被设备答复 | 照现在抛 | 200，返回当前的会话 |
| 压缩 | `compacting` 非空，或命令被拒 | 照现在抛（`session_not_idle` 等） | 200，返回当前的会话。之后命令被拒的话，会话照旧没在压缩，不另外提示 |
| 结束 Issue，和先停再开里的「停」 | 会话结束，最多 120 秒 | — | 临时错误，什么都不改 |

入口处的检查：设备不在线、worktree 目录不在、Claude 暂停、有别的回答在途，照现在在写命令之前当场报错。新加两条：会话只读（`session_read_only`，问题 3），会变成输入的入口在压缩中（`session_compacting`，问题 2「压缩」）。

HTTP：`http/app.ts` 的会话路由和 Issue 路由按全局开关选服务（I5）；切换时这一层删掉。


#### 6BC：切换，删旧路，改协议（B9 到 B11）

- **B9，Server**：迁移（见「数据变动」）；删掉选路的开关和 `http/app.ts` 里按它分的那一层，`issue-sessions` 成为唯一的服务；`factsOf`、`itemTable` 的两支都留着，旧表那一支从这一步起带只读。
- B9 删 `apps/server/src/domain/sessions/` 整个目录、`runtime.ts` 的 `onEvent` / `onInvalidEvent` 钩子（网关的 `event`、`ack` 入口留到 B10 随协议一起删，这中间它收到事件只确认、不处理）和旧模块的三个定时器、Server 启动和设备连上时对旧表的整理（`recoverAfterRestart`、`reconcile`）、`domain/session-view.ts` 和 `src/agents/` 里只为旧模块留的转出文件、`claude-api-credentials.ts` 的 `sendSessionStart`、Reporter 开停会话的旧实现、`domain/waiting.ts` 对 `continuation-evidence.ts` 的引用。`src/agents/` 只剩回答的编码和能力表。
- `session:inspect` 对新会话读副本和设备库；对升级前的会话明说原生事件在升级前的备份里。`cli/verification-remove.ts` 对升级前的会话只删 `session_items` 里的行（`session_events` 已经没有了），对新会话照删除会话的做法。
- **B10，Dispatcher 和协议**：删 `event-store.ts`、`durable-sync.ts`、`EventLog` 的落盘、重发、`helloSessions` 和旧 pid 记录、给 Issue 用的那个 `SessionManager` 实例、`session.*` 的七个分支、`orphans.ts` 的 `reapLegacy`、`monitor.ts` 的 `pendingEventBytes`。`RELIABILITY.md` 改写成设备库的保证。启动时 `<state_dir>/sessions/` 下还有旧的 `.jsonl` 就记一行日志（只有文件数和最早的时间），不读、不发；它们随 30 天清理删掉。

### 实现时要逐条对的六张表

第 5 期的阻断发现大多出在这几类上（`p5-lessons.md` 第 2、6 节），这一期先写死。

#### 1. 写库的异步边界

规则不变：会话包里调用之后才跑的步骤都走 `context.ts` 的 `answered` / `deferred`，失败交给 host 的 `onFailure`（设备上只停会话包这一半）。6A 新增的边界：

| 新的异步写库点 | 失败了谁接 |
|---|---|
| 原生答复的结果（`lane.ts`） | `answered` |
| 自动允许权限的结果 | `answered` |
| 压缩命令的结果、停后台任务的结果 | `answered` |
| 后台任务的定时检查（在 `tick` 里） | `tick` 的事务 |

每一步的审阅都跑一次这条扫描，命中的每一行要么包着、要么写明为什么不用：`grep -nE "queueMicrotask|\.then\(|setTimeout|void [a-zA-Z]" packages/sessions/src apps/dispatcher/src/device-sessions.ts apps/dispatcher/src/local-runner.ts`。验的办法照第 5 期返工时用的：把设备库设成 `PRAGMA query_only = 1`，每个新动作各触发一次，Dispatcher 不退出、Issue 以外的功能照常。

Server 一侧（6BC）：事件的反应抛错时这条事件不认领，下一次 `tick` 再交；日志里只记事件的编号和种类，不记内容。同一条会话后面的事件排在它后面，别的会话不受影响。连续失败时每次间隔加倍，最长 60 秒。

#### 2. 重复到达和重送

命令（设备按键查 `as_applied`，命中就答复第一次的结果、不再执行）：

| 命令 | 命中时还要做的 | 说明 |
|---|---|---|
| `open`、`send`、`interrupt`、`stop` | 照第 5 期（命令带着代理报过的等待时照样接手） | 不变 |
| `answer` | 同 `send`：带等待就接手 | 它可能变成一条输入，也可能让会话回来 |
| `compact` | 无 | 会让会话回来，但不带等待：它没有要等的那句话（「逻辑变动」6A 表后面那一段） |
| `release`、`configure`、`add_request` | 无 | 不启动进程 |
| `forget` | 无 | 会话不在设备上也答复成功 |
| 被拒的命令 | 不记 `as_applied`（第 5 期的规则） | 重送时重新判断 |

事件（代理按 `uid` 去重；设备库回退后同一件事会带着新的 `uid` 再来，靠去重键保证每件事只交一次）：

| 事件 | 一件事是什么 | 万一再来一次 |
|---|---|---|
| `request` | 一个请求 ID | 版本按 `(sessionId, requestId)` 唯一，已有就不再建；活动同 |
| `request_closed` | 一个请求 ID | 版本的状态是终态，重复写同样的值 |
| `input_delivered` | 一个输入 ID | 清关注带着条目编号的界线，不会清掉之后才升的关注 |
| 已有的 11 种 | 照第 5 期（一次运行、一个回合、一句输入、一次等待）。`turn_ended` 多带的 `compact` 不改变它是哪一件事 | 不会再来：代理保证每件事只交一次，反应和 `consume` 在同一个事务里 |

第 5 期两个故障测试（`proxy-faults-links`、`proxy-faults-rollback`）的断言「使用者拿到的每件事只一次」要把三种新事件和六条新命令加进脚本。

#### 3. 状态位：只进不退的和可以改回的

| 状态 | 规则 |
|---|---|
| 请求的 `state` | `pending` → `answered` 或 `cancelled`，不回退。plan 的「恢复待定」只改版本，不改条目 |
| 请求的 `detached` | 只从假到真 |
| `answerDelivery` | `pending` → 清掉、`failed` 或 `unknown`；`unknown` 在有送达证据时清掉 |
| `dead` | 设备推来的行只能把它从假改成真（第 5 期），没有任何命令把它改回去。带 `retryStart` 的会话在设备上标 `dead` 的两处都不标（I18）；代理里的两处（设备库丢了的 `markLost`、`open` 被拒的 `refuse()`）照第 5 期照标，Issue 一侧把这样的会话当只读（问题 3） |
| policy | 可以改回；以设备执行的最后一条 `configure` 为准。Server 要的值记在 `as_replica_sync.policy`（I34）；整条重推之后副本里的和它不一样，就重排一条 `configure` |
| `release` 的标记、`compacting`、`backgroundStop` | 可以改回；Server 重启后的整理里撤掉 `release` 标记（第 5 期已有），其余按设备上的事实 |
| `stopRequested` | 照第 5 期（读的时候叠上「最后一句算数的话」）。「最后一句」从 `open`、`send`、`stop` 扩成也算 `answer`、`compact`：它们同样能让停掉的会话回来 |

Server 回退（不带 `rolledBack` 的整条重推）之后重排命令的规则照第 5 期修过的那一版：只重置 `send`、`open` 和这次新加的 `answer`、`add_request`；`stop`、`release`、`compact`、`configure`、`forget` 不重排（前三样是当时的动作，过了就过了；policy 由 I34 的核对补，`forget` 的会话 Server 已经不认）。重置之后 `confirm()` 对每条 `send` 看副本里有没有它的条目；这一期之后每条 `send` 仍然都有条目，所以这段代码（`proxy.ts` 第 907 到 924 行）不用为新功能改。

#### 4. 信任边界

| 东西 | 谁能写 | 说明 |
|---|---|---|
| `sessions` 表的全部业务列、`issue_item_versions`、活动、关注 | 只有 Server | 事件的内容只能影响它所属会话的 Issue；归属按 Server 的记录，不看事件里的 owner |
| 升级前的会话的状态列和 `session_items` | 切换之后没有人写 | 迁移写定之后只读；删除会话时删行。删 plan 不改它：`issueItemVersionId` 的外键 B3 已经去掉，这一列没有人读 |
| `as_replica_sync`（设备、凭证方式、凭证用户、`dead`、`origin`） | 只有 Server | 第 5 期 D28 |
| `origin: device` 的会话的副本行 | 设备 | 逐列核对（`check.ts`）；policy 也是设备的行，但 Server 以自己发过的命令为准（上表） |
| Agent 命令行的凭据、MCP 的凭据 | Server 按会话 ID 算，随 `open` 下发，在命令的顶层，不在会话行里 | 命令行的那个和现在放进 `session.start` 的 env 是同一个值。设备存在 0600 的库里；写日志、拼错误之前遮住（「逻辑变动」6A 的最后一行）。会话被标 detached 时立刻删 |
| Claude API Key | 照第 5 期 D19，按会话要 | 给 Key 的核对照旧看 `as_replica_sync` |
| 删掉的会话 | Server（`forget`） | 之后设备推来的帧和事件按不认识的会话处理，不会重新建出副本行。留下的 `sessions.forget` 只带会话 ID |
| plan 的文字、提问的内容 | 设备（来自 Agent） | 和现在从原始事件里读出来的可信程度一样 |

#### 5. 门和会话的种类

启动和送输入之前的门，顺序固定：Dispatcher 在退出 → Claude 暂停（只对 Claude）→ 离不开 Server 而 Server 够不着 → API 凭证没要到 → 需要 `serverUrl` 而没有 → 放行。

| 会话 | Claude 暂停 | 等 Server | 要 API 凭证 | 要 `serverUrl` |
|---|---|---|---|---|
| Issue，Claude，订阅登录 | 挡 | 不等 | 不要 | 要（命令行），可以用上一次存的 |
| Issue，Claude，API 凭证 | 挡 | 等 | 要 | 要 |
| Issue，Codex | 不挡 | 不等 | 不要 | 要，可以用上一次存的 |
| Reporter（只有 Claude） | 挡 | 跟它用的登录方式 | 同上 | 要 |
| Coordinator 的 Router、Worker（带 MCP） | 挡 | 等 | 按登录方式 | 要 |

#### 6. 对面不在的时候

| 时刻 | Server 不在 | 设备不在 |
|---|---|---|
| 启动、恢复 | 用户发不了命令 | 入口当场报「设备不在线」，不写命令（同现在） |
| 送输入、回答 | 同上 | 入口先查在线；查过之后才断的，命令留着，`pendingInputs` 显示，设备回来后送 |
| 停止、释放、改 policy | 同上 | 命令留着，设备回来后执行；停止在读的时候先显示出来（第 5 期） |
| 压缩 | 同上 | 入口当场报「设备不在线」 |
| 进程丢了之后回来 | 设备按 policy 自己回来；用 API 凭证的等 Server | — |
| 空闲释放、额度到点、后台任务到时限 | 设备照做，用存下的配置和 policy | — |
| Agent 提问、交 plan | 设备记下，等着；事件攒着，Server 回来后补交 | — |
| Agent 调命令行（回报、读 Issue） | 那一次调用失败，Agent 自己处理 | — |
| Reporter 该开始了 | Server 回来、收到 `settled` 之后才开始 | 等设备回来 |
| 30 天清理之后恢复 | 原生事件没了不影响恢复：恢复只要会话行、条目和 Agent 那边的会话 | 同左 |
| 删除会话 | 用户发不了命令 | 照删；`sessions.forget` 留着，设备回来后执行 |
| 设备库丢了 | — | 那台设备上的 Issue 会话照第 5 期标成不能再用，Issue 一侧当只读；要接着做就新建会话（问题 3） |

### 开工前要核对

每段的第 0 步做（A0 已做完，B0 做剩下的），结果写回本 spec（改过时的句子，标上日期）。会因为第 5 期之后又有人改而变的前提，和这份 spec 没核实、留给实现步骤先查的事。标「作废」的几项只为下发、收回或待发回复存在，编号留着不动。

1. 开工时协议版本应该是 28（KI-147、148 的修复占了它，消息没变，设备多了 MCP 中继），`API_VERSION` 93，迁移 79 条。对不上就把本 spec 里的 29、94 顺延。
   - **2026-12-09 核对（rl-p6-a0，砍项时更新）**：A0 核对时已提交的代码里协议是 27，KI 的修复还在工作区；它之后合入了（`1ba5e990`），现在协议 28、`API_VERSION` 93（`packages/connection/src/version.ts`）、`apps/server/drizzle` 79 个迁移。这一期用 29 和 94，各加一次。
2. `SessionsApi`、`SessionRunner`、`SessionsHost` 的方法和「现状」一节列的一样吗；`OpenOptions`、`LaunchOptions` 有没有新加的项。
   - **2026-12-09 核对（rl-p6-a0）：已核对，不变。** 自提交 `21b4bb42` 起 `packages/sessions`、`apps/server`、`apps/dispatcher`、`packages/protocol/src` 没有已提交的改动（工作区里 `rl-ki147-148` 在改 Dispatcher 和协议，没碰会话包）。`SessionsApi` 的写操作只有 `open`、`send`、`interrupt`、`stop`；`SessionRunner` 有 `start`、`send`、`interrupt`、`stop`、`answer`、`gitStatus` 和文件那几个（没有 `compact`、`stopTask`）；`LaunchOptions` 的项是 `systemPrompt`、`systemAppend`、`mcpServers`、`mcpStrict`、`builtinTools`、`loadSettings`、`interactive`、`ensureCwd`、`claudeRuntime`；`OpenOptions` 另有 `observeGit`、`autoInput`。
3. 副本行（`sessionColumns()`）里有没有 Web 要显示的每一个观测：对着 `packages/http` 的 `Session` 逐字段找来源，找不到的列进「数据变动」6A 的表。2026-12-09 审阅核实缺的只有 `observedModel`；`Session` 每个字段的来源要列成表，补进「接口变动」HTTP 的那张对照表。
   - **2026-12-09 核对（rl-p6-a0）：已核对，缺的只有 `observedModel`**（已在 6A 的表里）。逐字段对着 `packages/http/src/sessions.ts` 的 `Session` 和 `apps/server/src/domain/views.ts` 的 `toSessionView` 找过，来源表已补进「接口变动」HTTP 的那一节（「`Session` 每个字段的来源」）。`rateLimit`、`turnReply` 等副本列 `Session` 不用。
4. `as_items.ord` 是不是只给输入用（唯一索引 `(session_id, ord)`，别的条目为空）；`as_items.id` 在包里有没有不带会话 ID 单独使用的地方。
   - **2026-12-09 核对（rl-p6-a0）**：`ord` 只给输入用：两处插入（`input.ts` 第 35 行、`recovery.ts` 第 180 行）都是 `user_message`，`lastOrd` 按会话取最大值，别的条目为空；唯一索引 `(session_id, ord)` 对空值不冲突。后一半（只按编号读写条目的 8 处）**作废**：它是为 `as_items` 改主键查的，主键不改了，设备库里条目编号仍然全表唯一，这 8 处不用动。
5. 会话包现在对 `interactive: true` 的会话收到请求时做什么（地图说一律进 `pendingDeclines`），Coordinator 的 Router 和 Worker 开会话时 `interactive` 各是什么：`requests` 缺省 `'decline'` 之后它们的行为必须一字不变。
   - **2026-12-09 核对（rl-p6-a0）：已核对，不变。** 会话包的 `ingest.ts` 第 126 行对每个 `session.request` 一律把请求 ID 记进 `pendingDeclines`，不看 `interactive`（包里 `interactive` 只在 `lane.ts` 第 179 行原样放进 `session.start` 的选项）；Router（`composer/launch.ts` 第 38 行）和 Worker（`composer/first-input.ts` 第 39 行）开会话时 `interactive` 都是 `false`，Coordinator 没有别的开会话处（`workers/registry.ts`、`control/router-harness.ts` 都经这两处的选项）。所以 `requests` 缺省 `'decline'` 对 Coordinator 的会话无事可改；`'ask'` 和 `interactive: false` 不能一起给的校验也不会碰到它们。
6. 会话包的结束处理现在写不写「暂停连接」的条目（`session_interrupted`，原因 `paused`）；`interrupt` 写不写条目（2026-12-09 按 `grep` 看两样都不写）。问题 2 的那张表按核对结果改「改后」一栏。
   - **2026-12-09 核对（rl-p6-a0）**：包里**没有人写 `reason: 'paused'`、`pausedBy`、`idleMinutes`**（只有 `items.ts` 的类型），`interrupt` 条目也没人写（`control.ts` 的 `interrupt` 只改会话行）。但适配层（`adapters/claude/view.ts` 第 83、84 行、`codex/view.ts`）在结束事件的原因是 `shutdown`、`lost` 时已经写一条不带原因的 `session_interrupted`，`halted` 时写带 `reason: 'halted'` 的；其余原因（含释放用的 `stopped`）写 `session_ended`。旧模块在这上面做了两件事（`domain/sessions/ingest.ts` 第 161 到 162 行、第 195 到 198 行）：释放生效时把 `session_ended` 换成 `releasedItem`（`reason: 'paused'`、`pausedBy`、`idleMinutes`）；结束时不在工作（`autoResume` 为 `idle`）就给适配层写的 `session_interrupted` 补上 `reason: 'paused'`。A4a 照这两件事在包里做，不是另写一条；问题 2 的那张表已按这个改。`idleMinutes` 在旧模块里来自 `release.minutes`，而包里 `release` 只有 `at`、`runSeq`，A4b 加 `cause` 时一并带上分钟数（或写条目时用当时的 `idleTimeoutMs()` 算）。
7. `quota.ts` 里额度等待改手动现在有没有入口（`SessionState.wait` 有 `manual` 字段）；有就复用，`configure` 的 `quota` 只是接上它。
   - **2026-12-09 核对（rl-p6-a0）：没有入口，要新写。** `SessionState.wait.manual` 只是读出来的：`wait.ts` 第 113 行按 `usage.manualReason !== null` 算，`planWait`（`quota.ts` 第 27 到 57 行）在算计划那一刻定下 `manualReason`。包里没有任何函数把一个已经在等的 `usage` 改成手动；`planWait` 的 `blocked` 参数能产出 `halted`，但包永远传 `false`（`limitHit` 的注释和第 66 行）。所以 `configure` 的 `quota: 'manual'`（原因 `cancelled`）和 `afterHalt: 'wait'` 时的 `halted` 都要在 A4b 里新写：把 `usage` 改成 `{ ...usage, continueAt: null, manualReason }`（`continueDue` 已经只选 `continueAt` 非空的，不用改；额度的状态没有事件，副本行跟着推、Web 读 `usageLimit` 就是它，`waiting` 事件只管设备够不着的等待）。`ManualReason` 现在是 `reset_unknown | beyond_horizon | rearm_cap`，要加上 `cancelled`、`halted`（「接口变动」里已经写了）。
   - **2026-12-10 做完（rl-p6-a4，A4b）**：`quota.ts` 的 `manualUsage` 把 `usage` 改成 `{ ...usage, continueAt: null, manualReason }`，没有可改的（不在等或已经是手动）什么都不做、不报错（`configure` 重送也成）；`configure` 的 `quota: 'manual'` 记 `cancelled`；Claude 暂停时由 tick 的 `haltedWaits` 对 `afterHalt: 'wait'` 的 Claude 会话记 `halted`（旧模块在暂停开始时立刻改，这里最多晚一个 tick）。都不写事件。
8. 旧模块发命令等结果的时限配置叫什么、各环境的值；I17 的时限用同一个。
   - **2026-12-09 核对（rl-p6-a0）：已核对。** 旧模块发命令等结果走网关的 `commandTimeoutMs`（`gateway/gateway.ts` 第 216 行 `sendCommand` 的缺省），配置是 `VIBENCH_COMMAND_TIMEOUT_MS`（`config.ts` 第 110 行，缺省 30000；安装版的 `server.command_timeout_ms`）。各环境的值：live 用缺省 30000（`vibench config list` 看到的是缺省）；dev（`process-compose.yaml`）和 `pnpm stack` 没设，也是 30000；测试里 `startTestServer` 缺省 500 ms，个别用例自己改成 20、50 或 60000。另有一个不同的时限：`settleStart` 在会话还是 `starting` 时最多等 `startingWaitMs`（`service.ts` 第 216 行，60 秒，KI-14.6），测试可以改，I17 不用它。时限表里「到时限」的 30 秒就是 `VIBENCH_COMMAND_TIMEOUT_MS`。
9. `apps/server/test/support/fake-dispatcher.ts` 对设备上的会话，runner 收到的 `session.answer`、`session.compact`、`session.stop_task` 进不进 `commands`、能不能用同一套脚本（第 5 期步骤 10 做了 `start`、`send`）。
   - **2026-12-09 核对（rl-p6-a0）**：`session.answer` 已经进：`test/support/fake-machine.ts` 的 `LOCAL_COMMANDS` 有 `start`、`send`、`interrupt`、`stop`、`answer`、`gitStatus`（对应 `session.start`、`session.send`、`session.interrupt`、`session.stop`、`session.answer`、`project.status`），本地 runner 收到的命令记进 `commands`，由同一份脚本（`respond`、`hold`、`ignore`）回答，`FakeDispatcher.reply` 对 `session.answer` 成功时还删 `waiting`。`session.compact`、`session.stop_task` 不进：`SessionRunner` 还没有 `compact`、`stopTask`，`packages/sessions/src/testing.ts` 的 `FakeCommandName` 和假 runner 也没有。A1 给 `SessionRunner` 加方法时要同时：给 `FakeCommandName` 和假 runner 加这两个，给 `LOCAL_COMMANDS` 加 `compact: 'session.compact'`、`stopTask: 'session.stop_task'`（A7 的「假设备认新命令」就是这一处），脚本和 `hold` 照旧按名字用。
10. 旧 `sessions` 表、`session_items` 表的列和「数据变动」6BC 列的一样吗（有人加了列就要决定它归业务还是归会话）。B0 做。
   - **2026-12-10 核对（rl-p6-b0）：一样，没有人加列。** `git diff 21b4bb42 HEAD -- apps/server/src/db/schema.ts` 为空（第 6 期的 `20261209162904_issue_sessions_columns` 只加副本表的列和索引）。`sessions` 共 68 列：「数据变动」列的业务列展开后 42 列（含 `id`；「总结的几列」是 `summary*` 6 列加 `summarySideSessionId`，「Reporter 的三列」是 `reportStatus`、`reportError`、`reportTurn`，「Claude 凭证的两列」是 `claudeCredentialUserId`、`claudeCredentialVersion`，「交付的三列」是 `delivery*`），会话状态列 26 列，两边无遗漏、无重叠。`session_items` 的列：`id`、`sessionId`、`seq`、`kind`、`toolUseId`、`requestId`、`data`、`detail`、`issueItemVersionId`、`createdAt`、`updatedAt`。
11. live 库的规模（2026-12-09：会话 321 条，其中只读工具的 167 条（回报 138、总结 29）；`interrupted` 的 74 条里 `stopped` 40、`shutdown` 26、`halted` 6、`lost` 2，`release` 列全空，`autoResume` 是 `idle` 的 8 条；条目 19,260 条；原始事件 124,711 条、673 MB；等着的请求 6 条，全是 plan，其中 detached 4 条；结果不明的输入 3 条；在等额度的 0 条；状态只有 `ended` 247 和 `interrupted` 74；没结束的 Issue 9 个，关注是回合结束 5、plan 1、验证的两种各 1、没有 1）。B8a 重新量；发布前再看一次第 34 项。
12. `vibench upgrade` 停服务的顺序：2026-12-09 审阅核实是先停 Dispatcher 再停 Server（`apps/cli/src/admin/services.ts` 第 107 到 110 行的 `stopAll`），启动是先 Server 后 Dispatcher。`deploy_all.sh` 走的是不是同一个入口，B8a 看一眼。这个顺序让旧 Dispatcher 退出前把事件交完；不是这个顺序也不用另做什么，没交完的会话由迁移按丢了写定（问题 3）。
13. `markBoot` 的全表更新和 `quick_check` 在设备库变大之后的耗时（第 5 期留下的）：6A 第 0 步用一个放了 300 条会话、2 万条条目的库量一次，超过 1 秒就在 6A 里改成只更新没结束的会话。
   - **2026-12-09 实测（rl-p6-a0）：远低于 1 秒，6A 不用改。** 脚本 `tmp/2026-12-07-runtime-layering/rl-p6-a0/measure-boot.ts`，用真实的设备库迁移（`DEVICE_MIGRATIONS`）和 `openDeviceStore` 建库（每条条目约 3 KB，所有会话的 `boot_seq` 为空，也就是 `markBoot` 要更新的最坏情形；Bun 1.4.2，本机）：

     | 库 | 大小 | `quick_check` | `markBoot` 的更新 | 整个 `openDeviceStore` |
     |---|---|---|---|---|
     | 300 条会话、2 万条条目（要求的规模） | 86 MB | 29 ms | 7 ms | 33 ms |
     | 同上，另加 12.5 万条原生事件（每条约 5 KB，约 live 现在 `session_events` 的规模） | 728 MB | 175 ms | 7.5 ms | 183 ms |
     | 2 万条会话、2 万条条目 | 93 MB | 38 ms | 6.8 ms | 44 ms |

     `markBoot` 更新的是 `as_sync`（每条会话一行，没有触发器），不是条目表，所以和会话数有关、和条目数无关：2 万行也只要 7 ms。不改成「只更新没结束的会话」。
14. 已知问题里和这一期相交的：KI-143（受保护目录启动探测途中断线被当失败）、KI-147（Server 停久了会话永久失去 Server 上的工具，只影响带 MCP 的）、KI-151（刚建好就杀 Server 停在启动失败）、KI-128（迟到的停止）、KI-118（worktree 目录不在）。各自在新路上还成不成立，B12 的验证里各看一次。
15. 会话包在每次结束时往 `error` 里写了什么：协议的结束原因（`nativeReason`）是每次都写，还是只在失败时写。HTTP 的 `endReason` 靠它（「接口变动」），不是每次都写就在 A4a 补上。
   - **2026-12-09 核对（rl-p6-a0）：设备报来的结束每次都写，包自己判定的结束不写。** `ingest.ts` 第 141 到 154 行：每个 `session.ended` 事件都带 `{ nativeReason, exitCode?, message?, detail? }` 调 `endSession`（启动中结束的走 `failStart`，同样带它）。包自己判定的结束（`reconcile.ts` 第 77 行对账发现进程不在、`lane.ts` 第 353 行设备说没有这条会话、`control.ts` 第 131 行启动命令发出前被停）`error` 是空的。HTTP 的 `endReason` 先取 `error.nativeReason`，没有就取副本的 `endReason`（`lost`、`stopped`），和旧模块对这几种写的 `endReason` 同值（旧模块对账丢了写 `lost`），所以不用在 A4a 补；A4a 的测试对这几种结束各看一次 HTTP 的值。
16. 释放的会话结束之后，会话行的 `release` 留着什么（清空，还是留着记录）。
   - **2026-12-09 核对（rl-p6-a0）：清空。** `end.ts` 第 54 行 `endSession` 把 `release: null` 写进会话行；`endReason: 'released'` 留着。释放原因（`pausedBy`）只留在时间线的 `session_interrupted` 条目上（见第 6 项）。原来问这一项是为了迁移怎样认出被释放的会话，不迁移之后只剩这个事实。
17. **作废**（只为下发存在）。原来查的是：设备会不会回头扫已经结束的会话，把下发来的会话带起来。
   - rl-p6-a0 的核对结果不再有用处，只留一条事实备查：`quota.ts` 的 `continueDue` 每次 `tick` 会扫 `usage` 非空、`continueAt` 到点的会话，已经结束的也会被排上恢复。
18. 一条已经结束的会话来了输入之后怎么启动：2026-12-09 看 `recovery.ts` 的 `claim()`，`kept()` 为假（没有 Agent 会话 ID，或者一个回合都没处理过）时是 `fresh`，否则是 `resume`。I18 的 `fresh` 选项靠的就是这条规则；开工时确认它没变。
   - **2026-12-09 核对（rl-p6-a0）：已核对，规则没变，只是说法要准一点。** `claim()` 第 140 行：`kept()` 为真是 `resume`，否则 `fresh`。`kept()`（第 116 到 133 行）为真的条件是：有 `agentSessionId`，并且（`turnCount > 0`，或有一条 `user_message` 已送达或已归了回合）。所以「一个回合都没处理过」不完全对：没有回合、但有一条已送达的输入也算留着。`recover.report`（启动后发 `recovered` 还是 `started`）看的是 `endReason` 是不是 `lost` 或 `halted`（第 161 行），I18 的 `fresh` 要清掉 `endReason` 就是为这个。
19. **作废**（只为迁移存在）。
20. 会话包里本地运行之后走不到的补发分支（地图的推断，审阅核实了大半）：`reconcile.ts` 第 58 到 60 行、`replayProgress`、`turn.ts` 的 `resending` 走不到；**`recoverAfterRestart`（`reconcile.ts` 第 119 到 131 行）走得到**（Dispatcher 在把输入标成正在发送之后、拿到结果之前崩了），不是死代码。这一期都不删。
21. 会话包写事件时去重键撞了是不是静默丢掉（代理的 `writeEvent` 是 `onConflictDoNothing`，设备上的没查）；`start_failed`、`recovery_failed` 现在的键（`run:<runSeq>`、`end:<runSeq>`）在哪些路径上会连续两次相同。I18 之后会话可以反复重试，A5 要保证每次失败各有一条事件。
22. **作废**：改后压缩中回答提问、发回 plan 一律当场拒绝（问题 2「压缩」），不用再对旧路的行为。
23. `device/sync.ts` 的 `hello()` 列哪些会话、`welcome` 里怎样处理 Server 认识而设备没有或已 detached 的会话（2026-12-09：报成 `missing`）。I31 是照这两段写的，A6 动手前看一遍。
24. 压缩的回合在会话包里的样子，A4a 动手前对着 A0 录的压缩素材看：(a) 2026-12-09 读代码的结论是每个回合结束都写 `turn_ended`（`ingest.ts` 第 137 到 138 行），所以加 `compact` 标记；压缩的回合占不占一个回合号、`turnCount` 加不加，照旧模块的做法（parity 素材会比出来）。(b) `settled` 写不写：读代码推断 Codex 会写（`turn/started` 让会话进入忙碌），Claude 手动压缩没有 assistant 消息、不会写，没实测。Server 不靠它分，靠「这个回合不算要回报的回合」（问题 2「压缩」），所以两种都行，B4a 的测试两种各一个例子。(c) 为了压缩把已经结束的会话带回来时，`started` / `recovered` 的反应怎样认出这次启动是压缩带起来的（旧模块这时不重新占用主分支、不清 Issue 的错误和关注）。**2026-12-10 定了**（审阅 S5）：事件带 `compact`，协议在 A1 就加，不留到 B4a（留到那时要再改一次协议）；设备上怎样把结束的会话带回来再压缩，见问题 2「压缩」。A4a 动手前对着旧模块压缩的入口抄它对已结束会话的检查和错误码。
   - **2026-12-10 核对（rl-p6-a4）**：(a) 压缩的回合占一个回合号，`turnCount` 加一，和旧模块一样（`sessions-items-parity` 的 `claude-compact`、`claude-compact-input`、`codex-compact` 三份素材逐条相同）。(b) Claude、Codex 都写 `settled`：包照旧模块在 `compact` 的回执到时把回合记成在进行，压缩中也算在工作（`busy.ts`），压缩的回合结束后照常安定。(c) 旧模块对已结束的会话只许「暂停（不在工作时自己结束）且能恢复」的压缩，别的一律 `session_not_idle`（`service.ts` 第 1204 到 1206 行）；包照这个：结束原因是 `released`、`lost`、`halted`，没在回来，`lastEnd.wasWorking` 为假，`kept()` 为真，否则 `session_not_idle`。
25. **作废**：压缩中设备拒绝输入，claude 手里不会有排着的输入。
26. 代理的 `confirm()` 对每种新命令要不要分支。**2026-12-10 定了**（审阅 B2）：`answer` 照 `send` 找证据，找不到记失败；`compact`、`release`、`configure`、`add_request`、`forget` 只标成已确认。连同 `lastWord()`、`stop()` 的取消、等待的交接、`refuse()`，见「逻辑变动」6A 表后面那一段。A6 动手前仍然要对一遍：整条重推（设备库回退时）会把已完成的命令全部改回没确认，逐种命令走一遍那一段代码，确认没有分支的命令只是被标成已确认。
27. 带 `fresh` 的输入收下之后、启动之前，会话行是 `ended` 而 `endReason` 为空（第三轮审阅建议的清法）。包里按 `endReason` 分支的地方（`claim()`、`afterEnd`、代理的 `stateOf`）遇到空值各自怎样，A5 动手前对一遍。
28. 审阅留下的三条实现备注（都和 `forget` 有关，A6 照做）：
    - `onSynced` 现在只按 `as_replica_sync` 找会话来发命令，离线时留下的 `sessions.forget` 要等下一次 `tick` 才发；重连时顺手扫一遍这台设备在 `as_commands` 里待发的会话。
    - 设备上没有这条会话时执行 `sessions.forget`，`as_applied` 会留下一条没有主的记录；它本身幂等，可以不记。
    - `execute` 取消 detached 时把 `detached_at` 一起清掉；整条删除时 `as_outbox_uid` 没有会话 ID 这一列，要先按子查询删它再删 `as_outbox`。
29. 代理怎样让 Server 读到一条不是 `send` 的命令的结果（被答复了没有、被拒时的错误码）。「逻辑变动」时限表里的「命令被设备答复」「命令被拒」都靠它，「这条会话有没有还没答复的 `compact` 命令」也靠它（问题 2「压缩」），而 `SessionsApi` 现在读命令结果的只有 `inputOf`。A6 交付这个读法，B4a 的 `wait.ts` 和 B6 用同一个。
30. `open` 是不是在调用方的事务里就写下 `as_replica_sync` 的行（读第 5 期的代码看是这样，`origin` 先是 `pending`）。问题 3 靠它分新会话和升级前的会话：业务行和这一行必须同一个事务出现，否则新会话有一瞬间会被当成只读。B3 动手前确认。
   - **2026-12-10 核对（rl-p6-b3）：是。** `packages/sessions/src/remote/proxy.ts` 的 `open(tx, options)` 用调用方给的 `tx` 先后写 `as_replica_sessions`、`as_replica_sync`（`origin: 'pending'`）和 `open` 命令。
31. B1 从 `packages/http` 删掉待发回复的类型之后，旧模块还编不编得过。**2026-12-10 核实（审阅 S3）：编不过，改一处类型就行。** `apps/server/src/db/schema.ts` 第 597 行把 `sessions.compaction` 这一列的类型声明成 `@vibench/http` 的 `SessionCompaction`；B1 删掉 `reply` 之后，旧模块的 `service.ts`（第 1227 到 1266 行）、`ingest.ts`（第 214、316 行）、`recovery.ts`（第 317 行）都会报错。改法：这一列的类型在 `schema.ts` 里按原来的形状自己声明（`{ since, reply }`），`views.ts` 输出时只取 `since`；旧模块一行不改。`service.ts` 第 1264 到 1268 行返回的 `{ item: null, held: true, session }` 由 `http/app.ts` 的入口先挡住，走不到，类型上的处理照「只许做类型上的最小改动」。
32. Web 现在怎样判断一版 plan「不能发回、可以执行」。**2026-12-10 核实（审阅 S1）：版本的视图上字段不够，B1 要加。** `apps/web/src/lib/plan-review.ts` 第 238 到 240 行的 `cannotSendBack` 只看 `version.sessionId === null`；手机上的审阅页 `PlanReviewPage.tsx`（第 24 到 27 行）只取 Issue 的条目和版本的内容，不加载会话。只读会话交的版本 `sessionId` 不是空，所以 B1 给 `IssueItemVersion` 加 `sessionReadOnly`（「接口变动」），B2 让 `cannotSendBack` 多看它。
33. B9 的迁移要写的四条 `UPDATE` 各自的列和 JSON 路径：请求条目的种类和状态在 `session_items.data` 里怎么存，`withdrawPending` 作废一条请求时写哪几个字段、取什么值，`DELIVERY_UNKNOWN` 的文字。B9 动手前对着旧模块抄，旧模块在这一步才删。
34. 发布前在 live 上只读查一次：有没有 `starting`、`running` 的会话（应该是 0）；`issue_queue` 里有没有行；`attentionReason` 是提问或需要恢复的 Issue 有几个（2026-12-09 是 0；这两种关注的操作在只读的会话上做不了，不是 0 就写进发布记录，升级后由用户在这些 Issue 里新建会话）。

### 升级和回滚

整期只有一次升级，在 6BC 的最后；升级和回滚只演练一次（B12），演练里带一台子设备。

发布前：对 live 库的拷贝演练迁移并逐条比对（第 5 期的做法，比什么见 B9 的「验」）；对编译出的二进制探一次平台层（慢速下载、HEAD、读一半断开），因为协议一变子设备就要自动升级；照「开工前要核对」第 34 项只读查一次 live。

**升级时发生什么**

1. `vibench upgrade` 先停 Dispatcher 再停 Server。Dispatcher 停下，正在跑的进程（Issue 旧路的会话、Coordinator 的会话）随它结束；旧 Dispatcher 退出前把事件交给 Server。
2. Server 的迁移（迁移前自动留整库备份）：副本表加列（A2）；`issue_activities` 和 `session_items` 各去一个外键、建 `removed_plan_requests`（B3）；写定升级前的数据、删 `session_events`（B9）。
3. Server 启动后做一次 `VACUUM`（问题 4；按 B8a 量的结果，也可能放在升级命令里）。
4. Dispatcher 启动，设备库的迁移加列，迁移前自动留备份 `sessions.sqlite.bak-<时间>-before-<迁移名>`。Coordinator 的会话照第 5 期的发布自己回来。
5. 协议 29：子设备自动升级，它的设备库同样迁移、同样留备份。
6. 升级前的 Issue 会话从此只读。设备磁盘上旧的事件日志不读、不删，30 天后随清理删（I24）；升级前在线的设备不会留下没送到的事件，发布记录里写明哪些设备升级时不在线。

**回滚**

没有轻的退法：生产里没有选路的开关（I5）。出问题只有两条路，整批回滚，或者往前修。整批回滚是换回上一个版本、恢复 Server 的快照，并在每一台升级过的设备上换回会话库的备份。回滚之后：

- **升级之后新建的会话都没有了**（Issue 的、Coordinator 的，连同它们的时间线）：它们不在快照里，恢复之后 Server 不认，设备上的进程在下一次连上时被停掉。要保住就先不回滚，往前修。
- 升级前的会话回到升级前的样子（快照里有 `session_events` 和没写定的状态），能照旧恢复。
- 子设备已经自动升级到协议 29，回滚后的 Server 说 28，它们会自己把二进制降回去（下载的是 Server 当时带的那一版，`self-update.ts` 不拦降级）。

设备库要逐台换回。6A 的设备库迁移只加列，但旧的 Dispatcher 打开迁移过的库照样报 `store_ahead`（`session-store.ts` 第 124 到 127 行），这台设备上的会话库不可用：Coordinator 的会话全部用不了；回滚后的 Issue 走旧路，不用这个库，不受影响。`vibench rollback` 只恢复 Server 的库，不管任何一台设备的会话库。顺序是：

1. 记下升级过的设备：主设备，和每一台自动升级过的子设备（现在只有 node）。每台的 `<state_dir>` 下有迁移前自动留的备份。
2. 主设备：停 Dispatcher，把现在的 `sessions.sqlite`（连同 `-wal`、`-shm`）改名留着，把备份拷成 `sessions.sqlite`。
3. 主设备：`vibench rollback`（换回旧版本、恢复 Server 的快照、启动）。
4. 每台子设备：等它自己降回旧的二进制（或者手动装回），停 Dispatcher，同样换回备份，再启动。第 3 步和这一步之间这台子设备上的会话库不可用。
5. 核对每台设备的 Dispatcher 日志里没有 `store_ahead`，Coordinator 的会话能开。

这些步骤写进 `kb/docs/deployment.md`「设备库」（B11），B12 的回滚演练照着做一遍，演练里要有一台子设备（在 stack 上起第二个 Dispatcher 充当）。以后凡是带设备库迁移的发布，回滚都是这几步。

### 实施步骤

类型：**核心**（核心实现，Claude）、**照 spec**（Sonnet）、**前端**（Claude）、**验证**（Sonnet）。并行的步骤一律在干净的克隆里验，不在共用的工作区取结果。文档跟着步骤改，不留到最后一次补。

实现者在测试里发现 spec 的漏洞：先写复现，提出改 spec 的方案，协调者或审阅确认之后再改代码，并把改动回写到本文件。

一共 27 步（6A 11 步、6BC 16 步），其中核心 14 步、前端 1 步。除了表里写明能并行的，都按顺序一步一步做。整期在 B13 发布一次；每张表的最后一栏说的是这一步合入后 master 还能不能照常发布（中途有别的修复要发时用得上）。

**审阅**（Neon）按相邻的核心步骤成组，照 spec 的步骤跟着它后面最近的一组一起看：

| 审阅 | 看哪几步 |
|---|---|
| 1 | A3a + A3b（连同 A1、A2） |
| 2 | A4a + A4b |
| 3 | A5 + A6（连同 A7） |
| 4 | B0 的表，单独审 |
| 5 | B4a + B4b（连同 B1、B3；B2 这时已合入就一起看，还没合入就跟第 6 组） |
| 6 | B5 + B6 |
| 7 | B7，加 B8b 对 `issue-sessions/` 的修正 |
| 8 | B9 + B10（迁移、删除和协议） |

阻断标准照 brief 决定 17：只有数据丢失、崩溃、死循环、凭据外泄、回滚瘫痪算阻断，其余写成建议，记进「开工前要核对」或已知问题。某一组审出的问题多，后面的组可以拆开审。

步骤的名字和砍项之前的对应：A6a、A6b 合成 A6；A9 没有了；原来的 B9、C5 合成 B12，B10、C6 合成 B13；C0 并进 B0 和 B8a；C1a、C1b 合成 B9；C2 并进 B1；C3 是 B10；C4 是 B11。

#### 6A：会话包补能力

| 步 | 做什么 | 类型 | 依赖 | 并行 | 冻结窗口 | 合入后 master 保持可发布吗 |
|---|---|---|---|---|---|---|
| A0 | 开工前要核对的第 1 到 9、13、15 到 18 项；把请求、plan、压缩、后台任务的原生事件录成素材。**已做完**（`63cdf183`） | 照 spec | — | — | 无 | 能 |
| A1 | 协议 29：示例消息、zod、`pnpm gen:schema`（六条新命令，其中 `sessions.answer` 带 `wait`；三种新事件，`turn_ended`、`started`、`recovered` 的 `compact`；`sessions.send` 的 `images`、`fresh`，`session.send` 的 `images`）；Server 网关和 Dispatcher 对新命令先固定回答「不支持」 | 照 spec | A0 | 否 | `packages/protocol`；同时允许改 `apps/server/src/gateway/`、`apps/dispatcher/src/dispatcher.ts` 的命令分支 | 能（要 Dispatcher 一起发，子设备会自动升级一次） |
| A2 | 设备库加列（`as_sessions` 的新列、`as_secrets.cli`、`as_sync.detached_at`、`as_meta` 的新键）和设备库的迁移；Server 的迁移（副本表的列、`as_replica_sync.policy`、两个索引） | 照 spec | A1 | 否 | `packages/sessions/src/schema.ts`、`src/device/schema.ts`、`drizzle/`；`apps/server/drizzle/` | 和 A1 在同一次发布里才能：副本多了列，旧版子设备推来的行会被 `check.ts` 整条拒掉，只有协议版本不同才会让它自动升级。A1 之后、这一步之前发布过的话，这一步要再加一次协议版本（「方案」末尾） |
| A3a | 请求：`requests: 'ask'`、plan mode、回答（原生、改发消息）、detached、三种事件、自动允许权限 | 核心 | A1、A2 | 否 | `packages/sessions/src/`（除 `device/`、`remote/`）；同时允许改 `src/testing.ts` | 能 |
| A3b | 后续输入让旧提问过期（搬 `continuation*.ts`）、Codex 的 plan、`addRequest` | 核心 | A3a | 否 | 同 A3a | 能 |
| A4a | 压缩（条目、`turn_ended` 的 `compact`、压缩中拒绝输入、压缩中丢了）、原来由 Server 写的条目、`turn_end` 的 `backgroundPending`、存 `observedModel`；先做第 24 项的 (a)(b) | 核心 | A3b | 否 | 同 A3a | 能 |
| A4b | 后台任务、policy 和 `configure`、手动释放（`release` 带 `cause` 和分钟数）、空闲释放的条件、`afterHalt`、额度等待改手动 | 核心 | A4a | 否 | 同 A3a | 能 |
| A5 | 启动：权限、`cliEnv` 和凭据、图片、`retryStart` 和 `send` 的 `fresh`、失败事件的键、`serverUrl` 和 `as_meta`、没连上时的恢复；设备侧同步执行 `forget` 以外的新命令；凭据的遮罩 | 核心 | A4b | 否 | 同 A3a，加 `src/device/sync.ts`、`apps/dispatcher/src/{dispatcher,local-runner}.ts` 的日志部分 | 能 |
| A6 | 设备：`sessions.forget`，detached 的会话删凭据、30 天后删整条。代理：六条新命令、按命令种类分的每一处都认新命令（「逻辑变动」6A 表后面那一段）、对 `dead` 和 `legacy` 的会话在入口挡住、`forget`、`pendingInputs`、读一条命令的结果、policy 的核对；两个故障测试扩展。先做第 23、26、28 项 | 核心 | A5 | A7 的接线那一半可以同时做 | `packages/sessions/src/device/`、`src/remote/`、`test/support/proxy*.ts` | 能 |
| A7 | Dispatcher 接线：本地 runner 的新方法、图片传到 driver、权限的翻译；Server 测试的假设备认新命令；`sessions-real` 的新场景 | 照 spec | 接线：A5。`sessions-real` 的场景：A6 | 接线那一半和 A6 并行；场景要经真实的代理和设备同步（`sessions-real.ts` 用的是 Server 的 runtime），等 A6 合入之后再写、再跑 | `apps/dispatcher/src/{local-runner,session-manager,device-sessions}.ts` 和 driver、`apps/server/test/support/`、`apps/server/src/cli/sessions-real*.ts` | 能 |
| A8 | 验证（第一轮）：`sessions-real` 全部场景、Coordinator 的回归走查、Issue 旧路的基本一圈、`pnpm test:all`。不发布；升级和回滚的演练留到 B12 | 验证 | A6、A7 | — | 无 | — |

每步的交付和验：

- **A2**。交付：迁移、`test/device-store.test.ts` 更新。验：空库跑完迁移之后表、索引、触发器和测试设施建的逐条相同；带着第 5 期数据的库迁移之后 `replica-triggers` 对照测试照过，已有的行读出来的新列是缺省值（`release` 当 `idle`，policy 是缺省的那一份）；迁移前自动留了备份。
- **A3a**。交付：`requests.ts`、适配层的允许格式、测试 `requests-ask`、`requests-answer`（原生、改发消息、进程说没有之后改发、重复回答、有别的输入不明时拒绝）、`requests-detached`、`plan-mode`。验：`sessions-items-parity` 加上请求的素材后逐条相同；`requests: 'decline'` 的会话（Coordinator）所有现有测试不改就过；「在等使用者」只数进程手里的原生请求（非原生的、detached 的各一个反例）；第 1 张表的扫描。变异清单：去掉「有别的输入不明时拒绝」、把 detached 的权限改成可以决定、把非原生请求算进「在等使用者」，各自有测试变红。
- **A3b**。交付：测试 `requests-continued`（property test，固定种子：随机的输入和提问序列，过期的结果和 `continuation-evidence.ts` 原来的函数逐条相同）、`codex-plan`、`add-request`（写 `request` 事件、带条目编号）。变异清单：去掉「回答提问和发回 plan 的输入不让提问过期」，有测试变红。
- **A4a**。交付：`compaction.ts`、条目补齐。验：`sessions-items-parity` 这次连原来由 Server 写的条目一起比，压缩的素材逐条相同；压缩的回合：正常结束、被打断、出错、额度用完各一个例子，`turn_ended` 都带 `compact`、`outcome` 对，普通回合不带；使用者已经打断、压缩却以成功收尾的算被打断；回合结束或进程结束后 `compacting` 为空；压缩中到达的 `send` 和要改发那句话的 `answer` 被拒（`session_compacting`），没有留下条目，也没记 `as_applied`，压缩结束后同一条输入重送能成；压缩中 `interrupt` 照常；压缩中进程丢了，会话不自己回来（对照 `verification-steps.md`「压缩上下文」第 4 步）；Agent 自己触发的压缩（`trigger: 'auto'`）所在的普通回合不带 `compact`；对已经结束的会话压缩：会话回来、这次启动的 `started` 或 `recovered` 带 `compact`、之后压缩照常，没有 Agent 会话可恢复的被拒，带不回来时 `compacting` 为空；`backgroundPending` 的写和清各一个例子。变异清单：去掉压缩中对输入的拒绝、把 `compact` 标到普通回合上，各自有测试变红。
- **A4b**。交付：`tasks.ts`、`configure`、`release`。验：后台任务的素材在 parity 里逐条相同；空闲释放的每个条件一个例子，对照问题 2 的表；释放生效后「暂停连接」的条目带 `pausedBy` 和 `idleMinutes`，和旧模块对同一份素材写的一样；后台任务的时间用假时钟；`afterHalt` 两个取值各一个例子（含在等额度的会话）；policy 为缺省值的会话行为不变（`sessions-recovery-parity` 不改就过）。
- **A5**。交付：启动选项、凭据、遮罩。验：三种权限各自交给 runner 的启动参数和现在 `role` 是 `coding`、`side`、`reporter` 时逐字段相同（对照测试）；`cliEnv` 的三个变量；`retryStart` 的会话启动失败后不是 `dead`、凭据还在、再送一条输入能启动；恢复失败且不能再试之后同样不是 `dead`（没有 `retryStart` 的两种都照旧 `dead`）；`fresh`：一条跑过几个回合、有 Agent 会话 ID 的会话结束后收到带 `fresh` 和图片的输入，交给 runner 的是一次新的启动（不带旧的 Agent 会话 ID），`session_started` 不是恢复，`contextUsage` 清了，图片到了；上一次是 `lost`、`halted`、`released` 结束的各一个例子，启动后发的都是 `started` 不是 `recovered`；在等额度、已经结束的会话收到带 `fresh` 的输入后 `usage` 为空，下一次碰到额度时 `rearms` 从 0 起；会话还在运行时带 `fresh` 被拒；连续两次启动失败（含两次都缺地址）、同一次结束之后连续两次恢复失败，各有一条事件；Dispatcher 重启后、welcome 之前，订阅登录不带 MCP 的会话用存下的 `serverUrl` 启动，带 MCP 的仍然等；恢复中的会话缺 `serverUrl` 时走「恢复失败、可以再试」而不是 `dead`；两种凭据不出现在日志和错误里（畸形的 `sessions.open` 帧、启动失败各一个例子）；第 5 张表每一行一个例子。
- **A6**。交付：设备上的 `sessions.forget`，代理的六条命令。验：
  - 设备：`sessions.forget` 让运行中的会话停掉并标 detached；已经结束、行都确认过的会话同样被标（这一种 hello 不会再列，只有这条命令够得着）；会话不在时答复成功；detached 的会话凭据立刻没了，从标 detached 起满 30 天后各表里没有它的行，没满的还在。
  - 代理：`proxy-parity`（同一份脚本直接对包和对代理跑）加上新命令；两个故障测试的脚本加上新命令和新事件，用 `VIBENCH_PROXY_SEEDS=60` 跑一次深的；对 `dead` 的会话和 `origin` 是 `legacy` 的会话调每一条新命令，`as_commands` 里都没有新行（`answer`、`compact`、`add_request` 抛 `session_dead`，`release`、`configure` 什么都不做），用假时钟确认 `pump` 不空转；设备库丢了之后 Issue 这种 owner 的会话照第 5 期标 `dead`，使用者拿到 `ended` 和 `retryable` 为假的 `recovery_failed`，各一次；
  - 按命令种类分的地方（「逻辑变动」6A 表后面那一段，逐行有例子）：停掉之后回答一条 detached 的请求（改发消息的那一种），和停掉之后压缩，会话都回来，之后断开重连一次、整条重推一次，`as_commands` 里没有新的 `stop`，读出来不是正在停；设备不在线时排着没发出的 `answer`、`compact`、`release`，调 `stop()` 之后三条都是 `failed`（`session_ended`），`open` 也还没发出的那一种同样，设备回来后会话是停着的、没有被带起来；`answer` 没发出去时起等待、报一次、带着 `wait` 发出、设备接手后结束（照 `send` 的那几条测试）；`answer` 在设备上被拒（`session_compacting`、`request_delivery_unresolved` 各一个）和被 `stop()` 取消时，通知里带着这条请求的条目编号；
  - `forget`：之后设备推来的帧得到 `unknown`、事件不再交给使用者；设备不在线时删除，重连后 `sessions.forget` 发出、答复后 `as_commands` 里没有这条会话的行；会话结束 30 天、命令被清掉之后整条重推，policy 仍然按 `as_replica_sync.policy` 核对；读命令的结果：答复了的、被拒的（带错误码）、还没答复的各一个例子；第 2、3、4 张表逐行有例子。变异清单：去掉对账后核对新命令、去掉 `dead` 只升不降、去掉新命令在入口对 `dead` 会话的拦截、把 `answer` 或 `compact` 从 `lastWord()` 里去掉、去掉 `stop()` 对没发出的 `answer` 的取消，各自有测试变红。
- **A7**。交付：Dispatcher 的接线、`sessions-real` 的场景 `ask`（Agent 提问，回答，进程被杀后再回答）、`plan`（plan mode 交 plan，发回，再交）、`compact`（压缩本身：条目、`compacting` 的起止、`turn_ended` 带 `compact`；压缩中再发一条输入被拒，压缩完成后重发能送到）、`tasks`（回合结束后有后台任务，孤儿被停）、`retry`（第一次启动失败，再送一次启动成功；另一条跑过一个回合的会话停掉后带 `fresh` 再送，Agent 不记得之前的对话）、`forget`（删掉一条已经结束的会话，设备库里它被标 detached、凭据没了）、`cli`（会话里运行 `vibench` 读一次）、`image`（第一条消息带一张图，Agent 说出图里的内容）。本地 runner 的 `compact` 和别的入口一样先过 Claude 暂停的检查。验：接线那一半各有 Dispatcher 的单元测试；A6 合入之后，编译出的二进制跑通新场景。
- **A8**。真实走查：`sessions-real` 的全部场景（用 Sonnet）；`kb/docs/verification-steps.md`「Coordinator 的会话」C1 到 C6 各一次，结果和第 5 期记录的相同；Issue 的基本一圈（第 4 到 9 步）一次，确认旧路没被碰到。

#### 6BC：Server 接上新路，切换，删旧路

| 步 | 做什么 | 类型 | 依赖 | 并行 | 冻结窗口 | 合入后 master 保持可发布吗 |
|---|---|---|---|---|---|---|
| B0 | 开工前要核对的第 10 项；把「必须保持不变的行为」每一项对到现有的测试文件，缺的补成 HTTP 级的测试，先在旧路上跑绿。待发回复的用例不进这张表（B1 就删）。这张表由 Neon 单独审一次 | 照 spec | A8 | — | 无 | 能 |
| B1 | HTTP 的全部改动（「接口变动」HTTP 一节），`API_VERSION` 94，`api-contract.ts` 和契约指纹；`http/app.ts` 和输出的映射让旧路照新契约回答；删原始事件的接口和 e2e 调它的两处；`apps/web` 和 Storybook 的假 Server 只删对被删类型的引用（待发条、撤回、`held` 的分支）、把「先压缩再发送」改成只压缩，保证编得过，不做新界面。第 31、32 项已经核实，照它们写的做 | 照 spec | B0 | 否（它和 B3 都要改 `views.ts`、`issue-items.ts`） | `packages/http`、`api-contract.ts`、`http/app.ts` 的发消息和压缩路由、`domain/views.ts` 和 `issue-items.ts` 的输出映射、`db/schema.ts` 的一处类型、`apps/web` 里引用被删类型的几处 | 和 B2 一起才能（B2 合入之前界面上压缩中还能点发送，只会得到一条报错）；托管 Web 要同发 |
| B2 | Web：时间线末尾显示 `pendingInputs`（「发送中，等设备回来」和失败的）；`readOnly` 的会话（操作不可用，输入框的位置换成说明，plan 不能发回，含手机上的审阅页）；压缩中发送按钮不可用并写明原因，草稿留着，压缩按钮不带文字；Storybook 的假 Server（它也按 `as_` 前缀分流，一起改） | 前端 | B1 | 和 B3 到 B8b 并行 | `apps/web` 的时间线、输入框和 `storybook/fake-server` | 能 |
| B3 | 读的一层：B3 的迁移（去两个外键、`removed_plan_requests`）、`facts.ts`、`items.ts`（读条目和请求的入口照旧 `service.ts` 的读法新写一份，不带读之前的修复；旧路的 HTTP 读照旧走旧模块）、`planRequestView`，「逻辑变动」列的读者都改成经它们，按编号找条目的五处带上会话 ID，按 `issueItemVersionId` 关联版本的几处改成按 `(sessionId, requestId)`，`waiting.ts` 的 `continuedPlans` 自己带谓词。这一步只有旧表那一支，行为不变。先做第 30 项 | 照 spec | B1 | 和 B2 并行 | 「逻辑变动」列的那些文件、`apps/server/drizzle/` | 能 |
| B4a | `issue-sessions` 第一部分：`events.ts`（除 plan 以外的反应，含压缩的回合和 `recovery_failed` 新的那一支）、`push.ts`、`factsOf` 和条目读取的副本那一支、`wait.ts` | 核心 | B3 | 否 | `domain/issue-sessions/` | 能（开关缺省 `legacy`，新代码没人走） |
| B4b | plan：`request` 事件建版本和作废旧版本、叠加、删 plan 的记号、Reporter 的 plan 经 `addRequest` | 核心 | B4a | 否 | `issue-sessions/plans.ts`、`domain/plan-removal.ts`、`domain/reports.ts` 的 plan 一段 | 能 |
| B5 | 各种开会话、排队准入、结束、重开、删除（含 `forget`）、重试（含主会话只读时另开一条） | 核心 | B4b | 否 | `issue-sessions/{launch,service,lifecycle,removal,in-flight}.ts`、`queue-pump.ts`、`removal-references.ts` | 能 |
| B6 | 会话内的命令（`commands.ts`，含只读和压缩中的拒绝）、HTTP 按开关选服务、各接口的时限 | 核心 | B5 | 否 | `issue-sessions/commands.ts`、`http/app.ts` 的会话路由 | 能 |
| B7 | Reporter 和总结的会话走新路；按前缀分流的几处；监控、设备页计数、应急停会话、`session:inspect`、`verification-remove`、`agent_quota` | 核心 | B6 | 否 | `domain/reporter.ts` 和这几处 | 能 |
| B8a | 引擎对照的设施：`pnpm test:engine device` 能把 HTTP 级的 Issue 测试在新路上跑起来；`apps/e2e` 认开关。切换要用的素材，都要赶在旧模块删掉之前做：把旧模块对 parity 素材的输出录成期望值；用旧模块造一个小的旧库存成测试素材（见 B9 的「验」）；取 live 库的拷贝，量 `VACUUM` 的耗时；第 11、12 项 | 照 spec | B7 | — | `apps/server/test/support/`、`apps/e2e`、`packages/sessions/test/fixtures/` | 能 |
| B8b | 引擎对照：约 100 个测试文件在新路上逐个跑绿，差别逐条修掉或进「允许的差别」名单。预计分 3 到 5 个任务（按测试的主题分：启动与排队、会话内的命令、恢复与释放、plan 与回报、其余），每个任务都要能改 `issue-sessions/` | 核心 | B8a | 几个任务之间不并行 | `apps/server/test/`、`domain/issue-sessions/` | 能 |
| B9 | 切换，以删除为主：B9 的迁移（写定升级前的数据、删 `session_events`）；删选路的开关和按它分的那一层；删旧会话模块、只测它的测试、引擎对照里旧的那一半；旧表那一支带上只读；启动时的 `VACUUM`；`session:inspect`、`verification-remove`。先做第 33 项 | 核心 | B8b、B2 | 否 | `apps/server/src/domain/`、`apps/server/drizzle/`、`http/app.ts`、`apps/server/test/`、`apps/server/src/cli/` | 不能单独发：和 B10 连着做，B10 合入之后才能 |
| B10 | 协议的删旧和改名（仍是 29）和它在两边的落地，一个任务、连着的两个提交：先 `packages/protocol`（删旧的命令和消息、改名、内部类型搬进会话包），再 Dispatcher 删原始事件那条路、Server 网关删入口、改名落地、`boundaries` 测试加业务名字的检查。B9 到这一步的第二个提交之间不发布、不派别的任务 | 核心 | B9 | 否 | `packages/protocol`、`packages/sessions/src/runner.ts`、`apps/dispatcher`、`apps/server/src/gateway` | 第二个提交之后能 |
| B11 | `apps/e2e` 和 Dispatcher 的真实检查脚本改成不依赖原始事件；跨模块的文档收尾（术语表加「升级前的会话」、`server-api.md`、`verification-steps.md`、`deployment.md`「设备库」的回滚步骤、发布说明） | 照 spec | B10 | — | `apps/e2e`、`apps/dispatcher/scripts`、`kb/docs/` | 能 |
| B12 | 验证（第二轮，也是最后一轮，约 3 个任务）：真实走查；live 库拷贝上的迁移演练和只读核对；升级和回滚演练（带一台子设备）；`pnpm test:all` | 验证 | B11 | — | 无 | — |
| B13 | 发布（整期唯一的一次）；观察；子设备升级检查 | 验证 | B12 | — | 无 | — |

每步的交付和验：

- **B0**。交付：私有会话归档 里一张表，「必须保持不变的行为」和 `kb/docs/server-api.md` 会话各节的每一条规则对应到测试文件和用例；缺的补上。这张表是 B8b 的清单。
- **B1**。验：契约的指纹只追加了 94 这一条；旧路上压缩中发消息、回答提问、发回 plan 各得到 409 `session_compacting`，压缩结束后照常；压缩的请求体带 `text` 被拒；`Session` 的 `readOnly` 为空、`pendingInputs` 为空数组、`compaction` 没有 `reply`；plan 版本的 `sessionReadOnly` 为假；旧模块别的 HTTP 级测试不改就过（只删测待发回复的用例），旧模块目录里没有改动（`git diff --stat` 核对）；缓存过期时点发送，弹窗的主按钮只压缩、草稿还在输入框；`pnpm typecheck` 全仓通过。
- **B2**。验：核心页面的故事加三种状态（有等设备回来的输入和失败的输入；只读的会话，`'legacy'` 和 `'dead'` 各一个；压缩中）；只读的会话里没有能点的发送、恢复、发回，手机上的 plan 审阅页对只读会话交的版本同样不能发回、可以执行；压缩中草稿还在输入框里。文字照「UI 文案不言自明」：只读的说明要让没看过这份 spec 的人知道下一步点哪里。
- **B3**。验：现有测试不改全绿；`planRequestView` 的对照测试，对 live 库拷贝里的 55 条 plan 条目，叠加出来的和旧表里存的逐字段相同；`items.ts` 的读和旧 `service.ts` 的读对同一个库逐页相同（对照测试，库里没有要修复的提问时）；`grep` 确认列出的文件不再直接读 `sessions` 的状态列和 `sessionItems`；迁移之后往 `issue_activities` 写一条 `sessionItemId` 不在 `session_items` 里的行不报错；两条会话有同号条目时，推送和删除各只动自己的活动（含 `verification-remove` 删一条验证会话、`prompt-inputs.ts` 取时间的那一处）；`session_items` 迁移前后逐行相同、索引相同，外键只剩 `sessionId` 那一个，迁移在 live 库的拷贝上跑一次并记下耗时（它是剩下最大的表，约 1.9 万行）；迁移之后外键检查开着，绕过 `detachRequests` 直接删一个被 `session_items` 的行指着的 plan 版本不报错；`removal-references.ts` 的防漏测试照新的外键清单过；非原生的 plan 之后会话又收到普通消息就不算在等（`continuedPlans`），结果和改之前相同，`waiting.ts` 不再引 `continuationKinds`。
- **B4a**。验：每个事件的反应一个文件；第 2 张表的每一行（同一个事件交两次，业务数据不变）；事件比 Issue 的结束晚到时只补历史、不改关注；反应抛错时这条事件留着、别的会话的照常处理；一个假值测试：把新会话在 `sessions` 表里的状态列改成乱的值，视图和反应的结果不变；压缩的回合：完成和被打断的不记活动、不升关注，之后的 `settled` 不开始 Reporter（`settled` 来和不来各一个例子），额度用完和出错的照普通回合；为压缩带回来的启动不重新占用主分支；`recovery_failed` 的两支（`retryable` 为真升 `resume_needed`，为假把 Issue 记成出错），不是主会话或 Issue 不在进行中时两支都只记活动。
- **B4b**。验：plan 请求的每种去向（审阅、发回、执行、被新版本作废、删版本、删 plan）在新路上的视图和旧路逐字段相同；删掉 plan 之后条目显示成已取消，而「版本还没建」的那一瞬间显示成等待（两种情形各一个例子）；Reporter 交的 plan：活动先写、条目编号在 `request` 事件到了之后补上，设备离线时活动照样能读；开关是 `device` 时，库里一条旧路的会话（只读）交的 plan，删一个版本、再删整份，都不报外键错误，条目读出来是已取消。
- **B5、B6**。验：每条用户命令的入口各有新路的用例（多数直接来自 B0 的表在新路上跑）；先停再开的等待用假设备扣住停止的结果来测，不用真的等；出队和开会话同一个事务（事务中途抛错，队列和会话都没变）；删除一条已经结束的会话之后，代理里只剩那条 `sessions.forget`，假设备执行之后也没了，设备上的那条被标 detached（设备不在线时删除的另一个例子）；重试：对一条已经有 Agent 会话 ID、Issue 是出错或等额度的主会话点重试，发出去的是带 `fresh` 和原来图片的 `send`，等额度的等待结束（对照 `usage-limit.test.ts` 的 A11）；「逻辑变动」里那张各接口时限的表逐行一个例子，时限用假时钟；
  - 压缩：压缩中（`compacting` 非空，和 `compact` 命令还没答复的两段）发消息、回答提问、发回 plan 各得到 `session_compacting`，没有写命令；压缩结束后同样的请求照常；压缩的请求体带 `text` 被拒。
  - 回答在时限之后才被设备拒绝：Web 收到这条请求条目的推送，卡片回到可以回答，不用刷新。
  - 只读（`dead` 的会话，造法是让假设备报一个新的库 ID）：`Session.readOnly` 是 `'dead'`，`canResume` 为假；写的入口逐个得到 `session_read_only`，没有写命令；停止和结束 Issue 照常成功；Issue 是出错时点重试，开出一条新会话，第一条消息和图片是原来的，`previousSessionId` 指向原主会话；新建会话、执行 plan 照常；删除成功。升级前的会话那一种在 B9 测。
- **B7**。验：Reporter 的四个场景（S19 到 S22 对应的 Server 测试）在新路上过；一条会话在设备页上只算一次（开关的两个取值、新路已结束的各一个例子）；进程监控里看得到新路 Issue 会话的进程；指纹不对的应急停止被拒。
- **B8a**。交付里的旧库素材：用旧模块（开关 `legacy` 的测试 Server 加假设备）造出这几条会话再把库存下来：正在工作的、暂停的、已结束能恢复的、有一条等着的 detached 提问的、有一条等着的权限请求的、plan 待审阅的、有一条送达不明的输入和一条还在发送的输入的、回答还在发送的，外加一个出错的 Issue 和一个等额度的 Issue。
- **B8b**。交付：「允许的差别」名单，每一条写明对应本 spec 的哪个决定；名单之外没有差别。验：两种引擎各跑一遍都绿。
- **B9**。交付：迁移和它的测试、演练脚本。验：
  - 对 B8a 的旧库素材跑迁移：问题 3「切换时写定」的四样各改了该改的行，别的行逐字节不变；再跑一次什么都不改。
  - 只读：素材里每条会话经 HTTP 读出的 `Session` 和时间线的每一页，迁移前（B8b 的代码，开关 `legacy`）和迁移后逐字段相同，只允许名单里的差别（`readOnly`，`canResume`、`paused`、`waitingForUser` 等问题 3 表里的几项，被写定的那几条）；写的入口逐个得到 `session_read_only`；原来等着的提问和权限请求读出来是已取消；待审阅的 plan 能执行（开出新会话）、发回被拒；出错和等额度的 Issue 点重试，各开出一条新会话，第一条消息和图片是原来的；在这个 Issue 里新建会话成功；删除一条升级前的会话，业务行和 `session_items` 里它的条目都没了，代理里没有留下命令；删掉升级前会话交的 plan 的一个版本、再删整份 plan，都不报错，`session_items` 里的行没有被改，条目读出来是已取消。
  - 对 live 库的拷贝演练同样的迁移前后比对，写定的四样各 0 行（不是 0 就逐条列出来）；在拷贝上删掉一条待审阅的 plan 版本（B9 实际演练时共有 7 条；前文 B3 的 55 条口径本步未复核），不报错。
  - 全部现有测试在只剩新路的代码上过；`grep -r "domain/sessions/" apps/server/src` 没有结果；`VACUUM` 的条件和耗时照问题 4。
- **B10**。验：协议包的测试；Dispatcher 的 `session-manager.test.ts` 改到新的事件出口后全绿；`grep -rE "session\.(start|send|answer|compact|interrupt|stop|stop_task)|project\.(validate|status|prepare|changes)" packages apps` 只剩设备内部类型的定义；启动时磁盘上有旧 `.jsonl` 的例子（跳过内容，清理超过 30 天的文件，剩下的记一行日志）；编译出的二进制跑 `sessions-real`。
- **B11**。e2e 去掉会话选择开关和 Server 原生事件查询，以 HTTP 时间线、设备副本和 Agent 自己的会话记录核对。Dispatcher 的 `e2e-real.ts`、`long-hold.ts` 改用 `sessions.*` 并恢复类型检查。更新协议、API、走查、术语、设备库回滚说明与发布说明。真实 Agent 走查和整批升级回滚留给 B12。
- **B12**。真实走查，在 `pnpm stack` 上（这时只有新路），Claude 用 Sonnet：
  - `verification-steps.md` 第 1 到 19 步全走，其中 14（回答提问）、15（审阅、发回、执行 plan）、16（plan 待审阅时重启 Dispatcher）、17（提问时强制结束 Dispatcher）、18（工作时强制结束 Server）是这一期的重点；对照 A8 之前在旧路上的记录；
  - 「worktree 合并」「排队与自动合并」「回合结束后的后台任务」「压缩上下文」「空闲释放」各节；
  - 新增三步（写进 `verification-steps.md`）：Server 停着时重启 Dispatcher，订阅登录的 Issue 会话自己恢复并接着做；发消息的同时断开设备的连接，恢复后 Agent 的对话里只有一次、时间线上是已送达；工作中强制结束 Dispatcher 再起，对照同一步在旧路上的记录；
  - 第一条消息带图片启动一次；启动失败后重试一次；跑过几个回合之后让 Issue 出错再重试一次（Agent 从头开始，图片还在）；压缩中发送按钮不可用、写明原因、草稿还在，压缩完成后把草稿发出去；压缩被打断之后能照常发消息（`verification-steps.md`「压缩上下文」第 3、4 步照新的行为改）；删除一条已经结束的会话后在设备库里核对它被标了 detached、凭据没了；
  - 只读：在上一个版本上建好几条会话（进行中的、暂停的、plan 待审阅的、出错的 Issue 的），升级之后时间线相同、输入框的位置是说明、plan 能执行不能发回、重试和新建会话都另开一条并能接着做；
  - 设备库丢了：停 Dispatcher、挪走设备库、再启动，原来的 Issue 会话变成只读，在进行中的 Issue 记成出错并写明原因，重试另开一条；
  - Codex 走 C1 到 C3 对应的步骤；
  - 用 API 凭证的会话走一次 Server 停着时的恢复（第 5 期没做成的 C7 这次补上，stack 要先配 Key；配不了就写明没验证）；
  - `sessions-real` 的全部场景再跑一次（B10 动过协议和 Dispatcher）；
  - 升级和回滚演练照「升级和回滚」，在 stack 上用 live 库的拷贝做，带一台子设备（第二个 Dispatcher）：升级后新建一条 Issue 会话和一条 Coordinator 会话，回滚（含每台设备换回会话库的备份），核对没有 `store_ahead`、升级前的会话能照旧恢复、新建的两条不在了。
- **B13**。发布前的平台探测、第 34 项的只读核对；发布后在 live 上新建一个 Issue 走一圈，核对升级前的会话只读、时间线还在；node 自动升级后在它上面新开一条会话走一圈。

### 测试与验证

验收标准各由什么证明：

| 验收标准 | 自动测试 | 真实走查 |
|---|---|---|
| 1 工作中重启 Server，会话不中断，时间线完整 | 第 5 期的代理测试（Server 重启在任意时刻）加上新事件；B4a 的「事件晚到」 | B12：第 18 步 |
| 2 重启 Dispatcher 后自己恢复；Server 停着时订阅登录的照样恢复，API 凭证的等 Server | A5 的门的例子；`sessions-recovery-parity`「两边一样」；`sessions-real` 的 `kill`、`retry` | B12：第 17 步、新增的「Server 停着时重启 Dispatcher」、API 凭证的那一次 |
| 3 发输入的同时断开，只出现一次，显示已送达 | 第 5 期的 `sessions-real resend` 和故障测试；B6 的 `pendingInputs` 用例；B2 的故事 | B12：新增的「发消息的同时断开」 |
| 4 「必须保持不变的行为」每一项和之前相同 | B0 的表；B8b 的引擎对照；A3a、A4a、A4b 的 parity | B12：第 1 到 19 步和各专项节，对照旧路的记录 |
| 5 之前建的会话时间线相同，只读，说清楚怎样新建会话接着做，等着的提问和 plan 不显示成还能回答 | B9 的迁移测试、旧库素材上迁移前后的 HTTP 比对、写的入口逐个被拒、重试和新建会话；live 库拷贝的同一套比对；B2 的只读故事 | B12：在上一个版本上建好的几种会话，升级后逐条看 |
| 6 仓库里没有旧会话模块的写入和解释原生消息的代码，不转发原生消息 | B9、B10 的 `grep`；`boundaries` 测试 | — |

测试的选法（`kb/docs/testing.md`）：

- **对照测试**：`sessions-items-parity`（6A 扩展）、三种权限对三种 `role`（A5）、`proxy-parity`（A6）、`items.ts` 的读对旧 `service.ts` 的读（B3）、`planRequestView` 对 live 的 55 条（B3）、plan 请求的各种去向在两条路上的视图（B4b）、引擎对照（B8b）、迁移前后的 HTTP 输出（B9）。
- **property test**（固定种子）：提问过期的规则（A3b）；两个故障测试扩展（A6）。
- **假时钟**：后台任务的时限、空闲释放、I17 的等待时限。不用真的等。
- **测试设施的真实度**（第 5 期的教训）：假设备、代理的测试世界里，新命令和新事件照旧过 JSON 往返和协议的 zod；假设备对新命令的答复走异步的链路。每个点名的对照测试和 property test 在步骤的交付里带变异清单，审阅逐条核对。
- **只读的测试素材来自旧模块本身**：B8a 在旧模块还在的时候用它造一个旧库存下来，B9 之后没有代码能再造这样的数据。素材里不放真实的 prompt 和凭据。
- 花额度的真实检查用 Sonnet；`sessions-real` 的全部场景在 A8、B12 各跑一次。验证一共两轮：A8 和 B12。
- 审阅点名的几处各有专门的测试，写在对应步骤的「验」里：凭据的遮罩（A5）、删除会话（A6、B5）、带图片的第一条消息（A7、B12）、活动的外键和同号条目（B3）、各接口的时限（B6）、只读和压缩中的拒绝（B5、B6、B9）。
- A8 和 B12 各跑一次 `pnpm test:all`；改动过程中只跑相关的文件。

### 风险与待定

- **Server 一侧的业务编排是重写，不是搬**。旧 `service.ts` 里多年积累的边界情况靠 B0 的表和 B8b 的引擎对照兜着；表漏了的就没有人守。B0 做完之后由 Neon 审一次这张表本身。
- **整批回滚会丢掉升级之后新建的会话**（Issue 的和 Coordinator 的，连同时间线），而且要在每一台升级过的设备上换回会话库的备份，子设备还会自己降级（「升级和回滚」）。没有轻的退法。所以发布之后发现问题，先判断能不能往前修；B12 的演练要带着一台子设备把回滚走通。
- **切换之后旧路没有了，升级那一刻没做完的事只能在新会话里接着做**。live 停用着，发布前照第 34 项核对没有在工作的会话；有的话先等它做完或者停掉再发。
- **只读的会话不能恢复，是用户接受的代价**：live 上 9 个没结束的 Issue 升级后都要新建会话才能接着做，新会话没有原来那条对话的上下文（Issue 的描述、plan、回报都还在）。
- **I13、I24 是有意放掉的两处**：排队中的空闲会话会被释放；离线子设备上没送到的旧事件不回放，那几条会话由迁移按丢了写定。两条都写在「和现在不同的行为」里。
- **B1 让旧路先一步「压缩中不能发消息」**，是为了 HTTP 的契约只改一次。B1 合入到切换之间如果因为别的修复发布，用户会先看到这一条变化；B1、B2 要一起发。
- **协议 29 如果因为别的修复在 B10 之前发了出去**，B10 的删旧和改名要再加一次版本，子设备多自动升级一次。第 5 期第一批就是在自动升级这一步出的事，每次发布前照「升级和回滚」探一次平台层。
- **这一期在会话包里新写的机制**剩下请求、压缩、后台任务、policy、`fresh`、`forget`。砍项之前的三轮审阅各带出一批和现有代码相交的边界；实现这几样的步骤（A4a、A5、A6）动手前先把「开工前要核对」里点到它的几项对一遍，发现对不上的先回写 spec。
- **KI-151 这一类「刚建好就杀 Server」的情形**在 Issue 上会不会出现：Issue 的会话不带 Server 上的工具，启动不等 Server，推测不会；B12 里试一次，出现了记进已知问题，不在这一期修。
- **地图里标了「推断」的两条，审阅都核实了**：Dispatcher 重启后、welcome 之前订阅登录的会话会因为没有 `serverUrl` 启动失败，而且连恢复中的会话也被记成 `dead`（A5 修）；本地运行之后会话包里补发的分支大半走不到，`recoverAfterRestart` 除外（开工前要核对第 20 项）。
- **砍项时没有实验过的判断**（都写成了实现步骤里先查的事）：压缩的回合在会话包里写不写 `settled`（第 24 项）；`open` 和 `as_replica_sync` 的行是不是同一个事务（第 30 项）；迁移里四条 `UPDATE` 的列和取值（第 33 项）。
- **第 6 期做完之后才能做的清理**不在范围里：`sessions` 的会话状态列和 `session_items`（先定升级前的会话是搬进副本还是不再保留）、会话包里只为网络补发留的分支、`as_` 这个表前缀的名字、把 `apps/server/src/agents/` 里回答的编码也搬进会话包。

### 现状（2026-12-09，提交 `21b4bb42`）

- 旧会话模块 `apps/server/src/domain/sessions/` 21 个文件、6659 行，其中 `service.ts` 3172 行。直接 import 它的模块外文件 9 个；直接读写旧表而不经它的模块外文件 20 多个（`server-map.md` 第 4 节）。
- 旧模块发输入不带输入 ID（`service.ts` 第 1360 行），结果不明的输入永远不会变回已送达。
- `session_events` 除了排查，运行时还在三处被回读：`agents/claude/background-tasks.ts`、`domain/sessions/agent-plans.ts`、`domain/sessions/compaction.ts`。`GET /api/sessions/:id/events` 只有 e2e 在调，Web 不调。
- 会话包 `packages/sessions/src` 约 9800 行。`SessionsApi` 的写操作只有 `open`、`send`、`interrupt`、`stop`；每个原生请求都被拒绝（`ingest.ts` 第 126 行、`lane.ts` 第 381 到 419 行）；开会话写死 `role: 'coding'`、`planMode: false`、不带 prompt（`lane.ts` 第 164 到 184 行）；环境变量只有 `VIBENCH_MCP_TOKEN`。
- 设备上两条路用同一个 `SessionManager` 和同一组 driver，分叉只在事件的去处：落盘再发给 Server，或者在内存里直接交给会话包（`device-map.md` 第 2.4 节）。`SessionManager` 已经有 `compact`、`stopTask`、`answer` 的入口，本地 runner 只用了 `answer`（拒绝时）。
- Server 里按 `as_` 前缀分流的有七处，只认 Coordinator 这个 owner 的有两处（`coordinator-push.ts` 第 43 行、`monitor.ts` 第 290 行）。代理本身按 owner 分发事件。
- 协议 27，34 条命令。只给原始事件那条路用的：`session.*` 七条、`event`、`ack`、hello 和 welcome 的 `sessions`。还带业务名字的：`project.*` 四条、`role: reporter / side`、`reporterCli`。
- 测试：`apps/server/test` 208 个文件里 11 个直接 import 旧模块，约 100 个经 HTTP 和假 Dispatcher 测 Issue 的会话；`apps/e2e` 里 S13 到 S16、S24、C2、C3、补充 5 直接测恢复、detached 提问、空闲释放和事件不丢。
- 两份 parity 测试：`sessions-items-parity`（11 份素材，请求整体不在素材里，原来由 Server 写的条目不比）、`sessions-recovery-parity`（一样的 6 条，有意不同的 4 条）。
- live 库的规模见「开工前要核对」第 11 项。
- 这一节写于砍项之前，没有重写。之后的变化：KI-147、148 的修复合入（`1ba5e990`），协议是 28；A0 做完（`63cdf183`），它核对出的事实写在「开工前要核对」各项下面。
