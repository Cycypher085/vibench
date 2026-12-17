---
created: 2026-12-07
tags:
  - architecture
  - dispatcher
  - sessions
  - protocol
  - coordinator
---

# 会话包和 driver 在设备侧一起运行

[总 plan](index.md) 的第 5 期。依赖[第 3 期的实验](sessions-on-bun-spike.md)和[第 4 期](server-on-bun.md)。

## PRD

### 背景

一条会话现在被劈成两半：Agent 进程和 driver 在设备上，认出回合结束、输入归属、恢复这些规则在 Server 上，中间隔着网络。Server 只能从转发来的原生消息里推断设备上发生了什么。由此带来：

- 一批只为跨网络而写的代码：连上时对账、「进程没了」从三个来源去重、回合结束后再发一条查询去问 git。
- 打断时 Server 要先记下「刚打断过」再去猜随后的结束消息是不是它造成的，而发打断的设备本来就知道。
- Server 一重启，正在跑的会话虽然不受影响，但 Server 要靠补发和宽限期把自己的认识追回来。
- 每接一种新的 Agent，设备和 Server 两边都要改。

### 目标

一条会话的全部事实和规则都在它所在的设备上。Server 和设备之间传的是「发生了什么」（回合结束了、安静下来了、恢复了），不再是原生消息加推断。

这一期先只管 Coordinator 的会话（Router 和 Worker）。Issue 的会话在[第 6 期](issue-on-sessions.md)。

### 功能与交互

没有新的界面。用户能察觉的变化：

- **Server 重启不影响正在跑的 Coordinator 会话。** Router 和 Worker 继续工作；Server 回来之后，页面上的内容是完整的，重启期间发生的事都在。
- **Dispatcher 重启或升级后，会话由设备自己恢复。** 进程随 Dispatcher 结束；Dispatcher 回来后照现在的规则恢复，只是决定和执行都在设备上：中断时正在工作的 Worker 自己接着做；Router 没有自己的恢复输入，等着的 Router 由下一条输入（Worker 的回复、用户的话）带回来；正在处理一批时被中断的 Router，这一批记成会话丢失，系统自动重试一次（和用户点重试相同），这次再丢才停下等用户；等用户的会话等到下一次输入再回来。自动重试是用户 2026-12-08 定的，已由另一个任务 rl-router-retry 在 Coordinator 包里实现（`9e2fcb4c`），不在这一期的步骤里。
- **恢复要不要等 Server，看这条会话离不离得开它。** Coordinator 的 Router 和 Worker 都靠 Server 上的工具工作：Router 和顾问 Worker 启动时连不上这些工具算启动失败，其余 Worker 会在没有工具的情况下开工。用 Claude API 凭证的会话，凭证也只在 Server 上。所以带着指向 Server 的工具、或者用 API 凭证的会话，在 Server 不在线时不启动，留在恢复的队列里等，Server 一回来就自动恢复，和现在等设备上线是一回事。两样都没有的会话可以不等。这一期管的都是 Coordinator 的会话，所以都属于要等的那一种；不用等的那一种到第 6 期才有。
- **送输入时网络出问题不会让 Agent 收到两遍。** 同一条输入不管送了几次，Agent 只收下一次。

### 必须保持不变的行为

- Thread、Worker 的时间线、六个 component 的内容和现在一样。
- Coordinator 的各种等待和恢复照现在的规则：设备离线、Claude 被暂停、额度用完后到点继续、空闲释放后用户说话再回来。
- 换掉的旧会话再来的事件和工具调用不算数。
- 设备页照常列出这些会话的进程，可以从那里结束。
- Issue 的会话这一期完全不动，仍走原来的路。
- 版本不一致时 Dispatcher 照常停下并提示升级。

### 不做的事

- 不动 Issue 的会话。
- 不加逐字输出。
- 不让 Server 以外的程序调设备。
- 不把恢复的规则改成别的样子：搬的是位置，不是规则。Router 被打断后自动重试一次是用户 2026-12-08 另定的新规则，由 rl-router-retry 在 Coordinator 包里做，这一期不实现它。

### 验收标准

1. 一个 Coordinator 的 Router 和两个 Worker 正在工作时重启 Server：三条会话的进程没有中断；Server 回来后 Thread 和时间线完整，没有重复的条目。
2. 一个 Router 和两个 Worker 正在工作时重启 Dispatcher：三条会话各自接着做，Thread 上有对应的记录，整个过程用户没有操作。各自怎么接着做：正在工作的 Worker 自己恢复；在等 Worker 的 Router 由它们的回复带回来；正在处理一批的 Router，这一批记成会话丢失，系统自动重试一次（和用户点重试相同），这次再丢才停下等用户。自动重试由 rl-router-retry 实现，这一条的 Router 那一半依赖它。
3. 第 2 条在 Server 停着的时候做：Dispatcher 回来后这三条会话不启动、也不记成失败；Server 起来之后它们照第 2 条各自接着做，内容补齐，整个过程用户没有操作。
4. 给 Worker 送一条输入的同时断开 Server 和设备之间的连接，恢复后：Worker 的对话里这条输入只出现一次，Thread 上它的状态是已送达。
5. 打断一条正在工作的会话：记的是「被打断」，不是出错。Coordinator 现在没有打断 Worker 的入口，所以分两半证明：会话这一层对着真实的 claude 打断一次，得到的是「被打断」的回合结束；Thread 上把它记成「被打断」由 Coordinator 包的测试证明。
6. 空闲释放、额度到点继续、Claude 暂停与解除各走一遍，结果和这一期之前相同。
7. Issue 的会话：新建、发消息、打断、恢复各做一次，行为和这一期之前相同。
8. 这一期上线前开着的 Coordinator：升级后 Thread 和各会话的时间线逐条和升级前相同，状态是已结束、Thread 上写明是系统升级结束的；重开后 Router 能接着工作（问题 10，用户 2026-12-07 定）。

第 2、3、5 条的字面在 2026-12-08 改过两次。第二轮按两路审阅把第 2、3 条写成「Router 正在处理一批时被打断，等用户重试」，因为 Router 当时没有任何自动恢复（`packages/coordinator/src/composer/launch.ts` 的 `autoInput: null`）。同日用户定了「Router 因会话丢失被打断时，系统自动重试一次，再失败照现在停下」（rl-router-retry），第三轮把这两条改回「三条会话各自接着做，不需要用户操作」，和总 plan 验收标准第 6 条的原文一致。第 5 条原来写「打断一个正在工作的 Worker」，产品里没有打断 Coordinator 会话的入口，所以拆成两半证明。每次的新旧文字列在 rl-p5-spec（私有归档 2026-12-08-rl-p5-spec.md） 的第二轮、第三轮。

## Tech Design

分三次写成：第 3 期之后据它的结论（[结论笔记](../../notes/2026-12-07-runtime-layering-spike-results.md) Q1、Q3、Q4、Q6、Q7）写了方案的骨架和 D1–D9；2026-12-07 和用户谈定了要用户定的几件和其余问题的方向（rl-p5-talk（私有归档 2026-12-07-rl-p5-talk.md））；2026-12-08 把十一个设计问题全部写定，补了数据、接口、逻辑、实施步骤和验证，同日按两路独立审阅改了一轮，又按复核改了一轮（rl-p5-spec（私有归档 2026-12-08-rl-p5-spec.md））。

读的顺序：先看「方案」的图和 D1–D28 两张表，再看十一个问题的答案，然后是数据、接口、逻辑变动；派活看「实施步骤」，审阅看「测试与验证」里验收标准的对照表。开工的第一件事是「开工前要核对」。

### 方案

```
Server（Bun）
  packages/coordinator ──> 会话的代理（packages/sessions 的 remote/：实现同一个向上的接口）
                              │   读：副本（as_replica_sessions、as_replica_items）
                              │   写：待送的命令（as_commands）
                              │   交给使用者：as_replica_outbox（设备来的事件 + 代理自己的事件）
                              │
        ↓ sessions.open / send / interrupt / stop（命令，按键幂等）
══════════════════════════════╪══ WS ══════════════════════════════════════════════
        ↑ sessions.replica（改过的行，分批）、sessions.event（outbox，逐条）、各自的确认
                              │
Dispatcher（Bun）             │
  设备侧的同步（packages/sessions 的 device/）：执行命令、推副本、推事件
  packages/sessions（设备库 <state_dir>/sessions.sqlite：as_ 四张表 + 几张旁表）
      │ 本地 runner（apps/dispatcher/src/local-runner.ts）
  SessionManager ──> driver ──> claude / codex
```

- 会话包原样搬到 Dispatcher 里跑，库用 `bun:sqlite`（Q1）。本地 runner 调 `SessionManager`，第 3 期证明 11 份录制的事件、item、输入状态和经网关时逐字段一致（Q3）。
- Server 这边用一个「会话的代理」实现会话包向上的同一个接口：命令写成待送、经网络送到设备；读的是设备推上来的副本。Coordinator 照旧调这个接口，改动只有一处：引用一条输入的键从 item 编号换成输入 ID（D10）。「读副本会晚一点」逐处看过（问题 3 的表）：代理的读把排着还没到设备的输入算进去（D27），使用者读到的和现在一样；Server 重启后、设备重连之前的那个窗口不处理，和现在一样（D23）。
- Issue 的会话照旧走原始事件那条路（D3）。

**已经定下的约束**

| # | 决定 | 理由 | 否决的备选 |
|---|---|---|---|
| D1 | 跨网络的是会话包向上的接口（四个命令加 outbox 的事件和 item），不新设计一套语义事件 | 这套接口已经存在，按「至少一次交付、认领去重」设计，正适合跨网络；它经过了五轮审阅和真实 Agent 的检查 | 在现有协议上新增 `turn.ended` 之类的事件，和原始事件并行：等于第三套词汇，还多一层翻译 |
| D2 | 会话包本身不重写，搬的是它运行的位置。包里只为网络写的那约 2%（Q4）先留着，本地 `online()` 恒为真 | 规则已经验证过；包不引用 `apps/`，第 3 期证明不改代码就能在 Bun 上跑、接本地 runner。删那 2% 省不了多少，还要重新验证 | 在 Dispatcher 里重新实现；或借搬家删包里的网络代码 |
| D3 | 先只搬 `as_` 开头的会话。Dispatcher 同时保留现在的原始事件那条路给 Issue 的会话用，到第 6 期再删 | 用户每天用的是 Issue 的会话，Coordinator 还在试用；新的运行方式先在影响小的地方跑稳。前缀分流是现成的 | 两种会话一起搬 |
| D4 | 恢复由设备决定和执行：Dispatcher 启动时读自己的库，照会话包现有的规则恢复。离不开 Server 的会话（带指向 Server 的 MCP 服务，不管是不是必须连上；或者用 Server 上的 Claude API 凭证）多过一道门「Server 够得着」，过不去就留在恢复队列里等 | 发布可以打断会话，只要能恢复（用户 2026-12-07 定）；规则已经在包里（`recoverAfterRestart`、恢复队列、`gates.ts` 的门）。第 3 期 Q4 的场景「整个进程死掉再起来」在本地 runner 上走通了这条路 | 仍由 Server 下令恢复。Server 不在时也照样启动：工具必须连上的会撞上 K28 记成启动失败，不要求必须连上的会在没有工具的情况下开工 |
| D5 | 命令按 ID 幂等：开会话按会话 ID，送输入按输入的 ID | 网络上的命令要能重试；输入的 ID 在库里本来就唯一（`as_items_input_uuid`：会话 ID + 输入 ID 唯一） | 靠上层保证只发一次 |
| D6 | 不加不落盘的通道 | 不做逐字输出（用户 2026-12-07 定） | |
| D7 | **修 open 时第一条输入丢失的竞态**：`SessionManager` 的 `send`、`interrupt`、`answer`、`compact`、`stopTask` 在 `session.agent` 还没设好时先等启动做完（还在探工作目录的等 `probing`，已在打开的等 `session.opening`），和 `stop` 现在的做法一样（`apps/dispatcher/src/session-manager.ts` 第 185–196 行）。等的是**整个启动做完**，不只是 `opening`：`open()` 在 `await opened` 之后还要设 `agent`、查 `stopReason`（`halted`、`stopped`）和 `stopping`、再送初始的 prompt（第 150–158 行）。所以给会话加一个「启动做完」的 promise（初始 prompt 已交给 Agent 之后才兑现），这几个方法等它；等完先照 `open()` 的规则查 `stopReason`、`stopping`，被停或在停就照现在的错误回答，不抢在初始 prompt 前面发 | Q3：driver 在 `open()` 里就发 `started`，本地同步交付时会话包在同一个调用栈里就把排着的输入发出去，这时 `agent` 还是空的，`agentOf` 抛 `session_not_found`，第一条输入丢失；Router 的 batch 正是这种输入，Router 会停在 `input_failed`。修的是 `SessionManager` 自己的时序假设，和交付方式无关 | 本地交付固定隔一次事件循环：第 3 期证明这样也不丢，但靠的是时机，可以作为附加的保险，不能当唯一的保证 |
| D8 | 事件只落一份：driver 的事件照现在经 `SessionManager` 进 `EventLog`，由它编 `seq`、打 `ts`；`EventLog` 对 `as_` 会话不落盘，收到后立即交给会话包的 `handleEvent` 并按返回的 `seq` 确认（第 3 期本地 runner 的接法）；会话包的库就是这些会话的事件日志 | Q6：会话包每条事件一个事务 0.6–0.9 ms，Dispatcher 现在的强制落盘约 4 ms；SIGKILL 30 轮零丢失。两份并存只会多一处要对账 | 两份都留：多 4 ms 一条、多一处对账 |
| D9 | 事件的 `ts` 在设备上打，由那个不落盘的 `EventLog` 在收到事件时打（和现在一样） | Q3 里两边唯一的差别就是 `ts` 的来源；搬家后 driver 和包在同一台机器上，没有理由换。回放和对照测试给本地 runner 注入时钟 | 由包写库时打：和现在的历史数据不一致 |

**要用户定的**（2026-12-07 全部定了，rl-p5-talk；每条下面写着结论）

1. **设备侧出现的业务名字：改掉，还是写明例外。** 根目录的约束是「设备侧不出现业务的名字」，现有代码里有两处不一致：
   - `attachment.stat` / `attachment.write` 的参数里有 `issueId`，设备按 `<attachment_root>/<issueId>/<itemId>/<name>` 存附件副本（`packages/protocol/src/commands.ts` 第 393–415 行，`apps/dispatcher/src/commands/attachments.ts`）。设备只把它当一段目录名，不理解它。
   - 协议命令叫 `project.validate`、`project.status`、`project.prepare`、`project.changes`，参数只是一个目录路径，做的是 git 的事。

   选项：（a）改掉：第 5 期升 `PROTOCOL_VERSION` 时把 `issueId` 改名成不透明的 `scope`（值和磁盘上的目录不变，已有的附件副本不用动），`project.*` 改名 `repo.*`（第 5 或第 6 期，协议本来就要改）。代价是示例消息、两边的处理函数和测试跟着改，没有行为变化。（b）写明例外：约束里加一句「业务给的 ID 只当不透明的键用、命令名沿用历史的不算」。代价为零，但约束变得要靠解释。

   **已定（用户 2026-12-07，rl-p5-talk）：两处都改名，约束不留例外。**
   - `attachment.stat` / `attachment.write` 的 `issueId` 在第 5 期升 `PROTOCOL_VERSION` 时改名 `scope`，值和磁盘上的目录不变。附件与 Artifact 从现在起在会话包和 Coordinator 包里一律叫 `scope`（它们不加协议命令，只在调用 `attachment.*` 时把 `scope` 填进 `issueId`，第 5 期改名时只改这一处映射）。
   - `project.*` 在第 6 期删原始事件、大改协议时改名 `repo.*`（见 [issue-on-sessions](issue-on-sessions.md)「第 3 期的结论对这一期的影响」）。第 5、6 期之间这四条命令名是唯一已知、有排期的不一致，不另写例外。
   - 理由：第 6 期之后设备侧是一条会话全部规则所在的地方，约束越干净，后来的 agent 越不容易往设备侧带进业务的词；两次改名都搭在本来就要升协议的那一期上，几乎不多花工夫，用户看不到任何变化。原推荐是 `project.*` 写成例外，讨论时改成第 6 期顺手改。
2. **设备库掉电时的持久性。** 事件只落一份之后（D8），设备库的 `synchronous` 决定整机掉电时最后几条事件丢不丢。Dispatcher 现在每条事件做一次 F_FULLFSYNC（约 4 ms），是最强的。选项：NORMAL（0.6–0.7 ms，进程被杀不丢，掉电可能丢最后几个事务）、FULL（0.7–0.9 ms，比 NORMAL 稳，但没有把磁盘缓存刷到盘上）、FULL + `fullfsync`（1.1–1.7 ms，第 3 期推测 Apple 的 SQLite 这时也不是真正的 F_FULLFSYNC，没有证据）。掉电时 Agent 进程本来也没了，恢复靠 Claude 自己的会话记录续上，丢的是 Server 还没收到的那几条 item。**推荐 FULL**：和 Server 的库（第 4 期 B11）一致，代价很小；要和现在一样强就得另做掉电试验证明 `fullfsync` 真的刷盘。

   **已定（用户 2026-12-07，rl-p5-talk）：FULL。** 理由：和 Server 的库一致，比现在快约 5 倍；常开的 Mac mini 整机掉电少见，掉电时 Agent 进程本来就没了。不做掉电试验，不开 `fullfsync`。

   **掉电的后果，2026-12-08 更正**（结论不变）：当时写的是「丢的只是还没推给 Server 的最后几条 item」，说反了。设备每次提交之后立刻推给 Server，所以掉电丢掉的那几秒，Server 多半已经收到并确认过：是设备库比 Server 旧，不是 Server 少几行。这种情形要有对账的规则，否则新事件会复用旧编号、被 Server 当成重复丢掉，补在问题 3「连上时的对账」（D25）。有了规则之后用户看到的是：时间线最后几秒的条目可能消失，那几秒里刚送达的输入显示成失败（要重发），会话照常恢复，Agent 靠自己的会话记录续上。和当时告诉用户的「丢最后几条、会话照常恢复」是同一类后果，多出来的是「那几秒里的输入可能显示成失败」。
3. **原生消息还传不传 Server、在设备上留多久**（问题 4）。第 3 期没有量这件事，见问题 4。

   **已定（用户 2026-12-07，rl-p5-talk）：只留在设备上，Server 不存；后按[设备库瘦身](../2026-12-16-artifact-versions-and-storage/device-store-slimming.md)改为保留 7 天。** 细节和数字见问题 4。

### 这一期必须回答的设计问题

十一个问题在 2026-12-08 全部写定（rl-p5-spec）。出发点是 2026-12-07 rl-p5-talk 定的方向：第 4、10、11 条是用户定的，原样保留；其余几条用户确认「没有反对」，补 spec 时可以改内部做法。下表是当时的方向，留作记录；和它不同的地方只有两处，都只改内部做法，写在 D13、D14。同日两路独立审阅（[Neon](../../reviews/2026-12-08-rl-p5-spec-rev.md)、[Fable](../../reviews/2026-12-08-rl-p5-spec-rev-f.md)）都不通过，按它们改了一轮：D15、D16、D18、D19、D22、D23 改写，新加 D25–D28，实施步骤重排；逐条怎么处理见 rl-p5-spec（私有归档 2026-12-08-rl-p5-spec.md） 第二轮。[复核](../../reviews/2026-12-08-rl-p5-spec-recheck.md)仍不通过，又改了一轮：D25 的对账重写（启动标记、事件的 `uid`、按区间替换、每批带 `base`），D18 的「离不开 Server」不再看 `required`，步骤 3、7 之间补了衔接，D23 的理由更正；见 rl-p5-spec 第三轮。[第二次复核](../../reviews/2026-12-08-rl-p5-spec-recheck2.md)留下三处局部的漏洞（整条重推撞唯一索引、事件抢在被拒的副本前面、丢了的 `stop` 和损库时排着的输入），定点补了，见第四轮。

| 问题 | 2026-12-07 的方向 | 现在 |
|---|---|---|
| 1 送输入 | 输入的 ID 由 Server 的代理生成，随命令下发；设备收到重复的回原来那条。Server 重启：没送出的留在待送表里。设备离线：一直排着。回执丢了：重送 | 照做，见问题 1、D10、D16、D27 |
| 2 outbox 跨网络 | 每条会话设备只推最早一条没认领的；Server 在处理它的同一个事务里记下处理到第几号，再回确认 | **改了确认的时机**：Server 存进自己的事件表就确认，使用者照旧在自己的事务里认领（D14） |
| 3 副本 | 按「会话 ID + 编号」覆盖写；每条会话一个变更序号；一批补推整体落下之后才对读可见 | **改了补推的落法**：按 item 编号从小到大分批，每批各自落库，不会出现空洞（D13）。连上时的对账见 D25 |
| 6 只有 Server 有的 | Claude API 凭证设备异步向 Server 要、只放内存；观测按「会话 ID + 事件 `seq`」去重；「Server 够得着」看连接状态；Claude 暂停用 `ClaudeGuard` | 照做；观测的去重改用副本的游标（D17）；凭证按会话要、Server 核对（D19、D28） |
| 7 设备页、停会话、空闲时限、设备库 | 进程列表和应急停会话照常；空闲时限连上时由 Server 告诉设备；设备库坏了挪开重建 | 照做，另分出「打不开」和「迁移失败」两种（D22） |
| 8 协议 | 升 `PROTOCOL_VERSION`；补推分批；`issueId` 改名 `scope` | 照做；版本加两次（D26） |

**这一期新定的决定**（D1–D9 见上）

| # | 决定 | 理由 | 否决的备选 |
|---|---|---|---|
| D10 | **引用一条输入的键是输入 ID（字符串）**。`send` 返回它，`input()` 按它读，11 种事件和 `lastEnd`、`recoveryFailed` 里引用输入的字段都换成它。item 编号只用来引用时间线上的条目 | Server 提交事务时设备还没生成 item，编号拿不到；输入 ID 在发的那一刻就有。代理自己要发的事件（设备记录丢了、命令被设备拒绝）里的输入根本没有 item，只能用输入 ID 指。`send` 的返回值、事件里的引用、`input()` 的参数一起从整数换成字符串，Coordinator 存下来再比对的写法不用变，只改列的类型 | 事件里仍用 item 编号，使用者经副本把编号换成输入 ID：代理自己发的事件没有编号可填，要两种形状并存。Server 先发一个本地的占位编号：一条输入有了两套编号，时间线上的编号和 Thread 里存的对不上 |
| D11 | **副本存的是设备库里的行，原样**：`as_sessions`、`as_items` 的每一列。Server 上读副本用会话包自己的读代码（`get`、`items`、`item`、`input`、`currentTurn`），不另写一份 | 用户定的迁移是「旧 `as_sessions`、`as_items` 原样搬进副本表」，行对行一条 SQL；读出来的状态和 item 由同一份代码算，不会两边不一致；第 6 期 Issue 的查询要拿会话的列去连表、过滤 | 推算好的视图（`SessionState`、item 的 JSON）：迁移要在 SQL 里重写 `toState`，第 6 期每要一个列就得改一次推送 |
| D12 | **哪些行改过由设备库的触发器记在旁表里**（`as_changes`、`as_sync`），会话包写库的代码不动 | 包里改 item 的地方有九处、分在五个文件，以后还会加；触发器在库里，漏不掉。记在旁表，`as_sessions`、`as_items` 的列不变，副本表和它们同形 | 在 `insertItem`、`updateItem`、`updateSession` 里加一：有四处直接 `tx.update(asItems)` 不经它们，漏一处副本就静悄悄地旧着 |
| D13 | **补推按 item 编号从小到大分批，每批各自一个事务落库；会话行、观测和游标随最后一批** | 新 item 的编号总比已有的大，按编号升序落，任何时刻副本都是「旧的 item 加上新 item 的一段前缀」，没有空洞，翻页的游标不漏不重（S6）；不用在内存里攒整批 | 整批在内存里攒齐再一个事务落：补一条长会话要攒几十 MB，断线要整批重来。按变更序号的顺序落：先改后建的 item 会在中间留空洞，按 `after` 往后读的人会漏掉它 |
| D14 | **outbox 的事件：设备逐条推，Server 存进自己的事件表（`as_replica_outbox`）就确认；使用者照旧在自己的事务里 `consume`** | 代理自己也要发事件（D15），需要一张和设备来的事件排在一起的表；有了它，Coordinator 认领的写法一个字不用改，Server 在「收到」和「处理」之间重启也不丢；设备那边不用等 Server 的业务代码处理完 | 使用者处理完才确认（原方向）：代理自己的事件没处放，设备被 Server 的处理速度拖住，Coordinator 的事务里还要多记一个号 |
| D15 | **设备说不了的事由代理来说**，用现有的事件形状：设备离线超过宽限期的 `waiting`；设备上的记录丢了的 `ended` 和 `recovery_failed`（不可重试）；命令被设备明确拒绝、或被后来的停止作废的 `input_failed`、`start_failed`。**等待怎么结束不由代理说**：设备回来后，这个等待随第一条命令交给设备接手，`resumed` 或「改成等 Claude 解除暂停」由设备上的会话包照现有规则写（问题 1「等待的交接」） | 设备离线时设备发不出事件；搬家后设备上 `online()` 恒真，「设备离线」这种等待只有 Server 看得见。用现有形状，Coordinator 不用认新的事件。等待的结束要看设备当时的门（Claude 是不是正被暂停），只有设备知道 | 新加事件种类：Coordinator 和 Web 都要跟着改。代理自己写 `resumed`（第一稿）：设备回来时 Claude 正被暂停的话，会多出一条假的「恢复了」，之后 30 秒显示成处理中，而现在是直接改报「等 Claude 解除暂停」（`packages/sessions/test/waits.test.ts`） |
| D16 | **待送的命令走协议现有的「命令、答复」，每条会话排队、一次一条、按键幂等**。四条命令都有键：`open` 是会话 ID，`send` 是输入 ID，`interrupt`、`stop` 各带代理生成的 `commandId`。设备把执行过的键和结果记下来，重复的回原来的结果。每次连上，等设备报完 `sessions.synced` 才开始送 | 网关的配对、超时、离线判断都是现成的；一次一条保住同一个事务里先后写下的顺序（先 `open` 再 `send`）。等 `synced`：设备离线期间攒下的事件先到，使用者看到的先后和设备上发生的一致 | 另起一种带确认的帧：等于再写一遍命令层。`stop` 不带键（第一稿漏了）：同一条会话会被停不止一次（结束、重开、再结束），固定的键会让第二次被当成重复吞掉，进程接着跑 |
| D17 | **额度和余额的观测随副本的最后一批带上，靠副本的游标去重** | 它们和事件在设备上同一个事务写下，游标在 Server 上和它们同一个事务前进，天然只记一次，不用再存一份「处理过的 `seq`」 | 单独的帧和单独的去重表 |
| D18 | **「Server 够得着」是一道不上报的门，只挡启动和送输入**：过不去的启动留在恢复队列里、输入留着排队，不记等待、不发事件。停止、打断、拒绝请求、空闲释放、收掉多余的进程不过这道门 | Server 不在时没有人看得到上报；Server 一回来门就开了。上报的话，Thread 上会事后多出一对「等 Server、恢复了」，是现在没有的。只挡这两样：现在 Server 不在时做不了的也正是这两样（命令都从 Server 来），而已经记进库的停止、到点的释放不该等 Server | 当成一种新的 `waiting`：多一种等待的文字，用户看到的变了。放进「任何命令能不能发」的总门 `reachable`（第一稿）：Server 不在时停止发不出去、Agent 的请求没人拒绝、空闲不释放 |
| D19 | **Claude API 凭证一次一用，按会话要，Server 核对了才给**：设备只在一条会话马上要启动时发请求，带会话 ID；Server 用自己记的归属（D28）核对这条会话是它开在这台设备上的、用的是 API 凭证，再按自己记的用户取 Key。拿到只放内存，这次启动用掉就丢；30 秒没用掉、会话不再等启动、断线，都丢 | 凭证不落盘（`kb/docs/claude-safety.md`）；每次启动都是 Server 当时的那一把，用户换了 Key 不会用到旧的。按会话核对：现在 Key 只在 Server 自己决定启动某条会话时下发，改成设备来要之后，不能变成「连着的设备报一个用户 ID 就能拿」 | 存进设备库：违反不落盘。连上时一次给齐：没在用的也下发了。按用户 ID 要（第一稿）：任一台连着的设备能取任一用户的 Key |
| D20 | **MCP 凭据由 Server 在开会话时算好随命令下发**，设备存在旁表 `as_secrets` 里，不进副本 | 算凭据的密钥不下发；这一把只能冒充这一条会话，和现在放在 Agent 进程环境里的是同一个值 | 每次启动向 Server 要：恢复时多一次往返，Server 够不着时还多一种失败 |
| D21 | **拒绝请求的格式挪进会话包的适配层，文字随 welcome 下发** | 格式是 Agent 自己的协议，本来就该和读请求的代码在一起；文字来自 `@vibench/prompts`，会话包不引用它。Server 和以后独立的 Coordinator 各自把文字交给包（第 3 期 Q7 #10） | Dispatcher 直接引用 `@vibench/prompts`：设备侧的程序里带进全部提示词 |
| D22 | **设备库打不开、迁移失败、迁移后触发器不全，或运行中写库失败时，Dispatcher 照常运行，只是不带会话包**；库损坏时改名挪开、建新的 | 这一期 Issue 的会话还靠同一个 Dispatcher，子设备升级后第一次开库（系统的 SQLite 版本可能不同），不能因为它整个起不来 | 起不来就退出：launchd 反复重启，Issue 的会话一起停摆 |
| D23 | **Server 重启后，工具调用不等副本追上**，照当时的副本读（第一稿是等最多 10 秒，审阅后改掉） | 要防的是「设备重连之前工具调用先到，读到旧的回合号」。回合号在一个回合结束时加一（`ingest.ts`），Server 停着的时候设备上回合照样结束，后台任务或停机前已经送达的输入照样开出新的回合；Server 重启后、设备重连并把副本补齐之前（1 到 30 秒）来的工具调用会记在旧的回合号上。这个窗口现在就有，一样宽：停机期间的原生事件也要等设备重连才进 Server。等副本的代价却是每次重启都有：这段时间里的每次工具调用都要等到副本追上或超时才回 | 等副本追上、最多 10 秒：接口多一个 `caughtUp`，重启后的工具调用变慢，还要和 claude 的 60 秒 MCP 时限、`submit_artifact` 的 30 秒对表（`私有归档·2026-12-08-rl-att-mcp.md`） |
| D24 | **代理和设备侧的同步都写在会话包里**（`src/remote/`、`src/device/`），协议帧的定义在 `packages/protocol` | 两头放在一个包里，才能在包的测试里把「代理 ⇄ 会断的链路 ⇄ 设备侧同步 ⇄ 真的会话包」接成一圈做对照；包照旧不引用 `apps/`。第 3 期 Q7 #2 要的「本地设备的入口」也在这里，不写死在 Server | 代理放 `apps/server`、同步放 `apps/dispatcher`：两头只能在联调里才碰面 |
| D25 | **每次连上两边对一遍账：会话有没有、副本的游标、事件收到第几号**（问题 3「连上时的对账」）。设备只启动、恢复 Server 认了的会话。设备回退靠开库时记下的启动标记来认；事件按设备给的随机 `uid` 去重；回退的会话整条重推，Server 按编号的区间替换；每一批副本带 `base`，对不上 Server 不落库；对完账再核对一遍已经答复的命令 | 两边的库都可能回到过去：Server 恢复了快照（回滚）；整机掉电时设备库丢掉最后几秒，而这几秒的内容多半已经被 Server 确认过。Dispatcher 启动时在连上之前就要写库，所以「设备回退了没有」不能拿连上那一刻的序号判，要拿启动那一刻的 | 只对副本的游标（第一稿）。给设备报编号的下限、回退时把设备的序号抬到 Server 的（第二轮）：启动时的写入发生在 welcome 之前，下限来不及；抬上去的序号一落盘，下次重连就看不出回退了（复核 RB2）。事件按设备上原有的去重键去重（复核的建议）：回退之后同一个键会正当地再出现一次，比如同一个回合号的回合结束、内容不同，会被当成重复丢掉。给启动后写的 item 重新编号（复核的建议）：会话行里还存着 item 编号（`recover.own`、`usage.input`），要跟着改。设备库开 `fullfsync`：第 3 期没能证明它真的刷盘，而且挡不住 Server 这一侧回退 |
| D26 | **协议版本这一期加两次**：步骤 3（新消息、`scope`）一次，步骤 7（Dispatcher 真的执行 `sessions.*`）一次。并立一条规则：设备侧的会话包对 Server 可见的行为变了，就加协议版本 | 子设备只在协议版本不一致时自动升级（`kb/docs/multi-device.md`「自动升级」）。只在步骤 3 加的话，子设备会停在「认识消息、不会执行」的那个 Dispatcher 上。这一期之后会话的规则都在设备上，「设备的行为变了、协议没变」会比现在常见 | 只加一次，放在步骤 3：见理由。只加一次，放在步骤 7：步骤 3 改了线上格式却不加版本 |
| D27 | **代理的读把「排着、还没到设备的输入」算进去**：`get` 的忙碌、`interrupt` 的判断、`input` 的状态 | 包里 `send` 当场把会话标成忙（`refreshBusy`）、输入当场可读；代理的 `send` 只写了一行命令。不算进去的话，Router 连着给同一个 Worker 送两句话，第二次读到「不在工作」，回给 Router 的话就和现在不同 | 在 `send` 时先改副本的行：设备下一次推上来的行会把它盖掉，状态来回跳 |
| D28 | **副本是设备写的；Server 拿来做决定的归属另存一份设备盖不到的**：会话开在哪台设备、用不用 API 凭证、用谁的凭证，记在 `as_replica_sync`。设备推来的帧只接受这台设备自己的会话 | 副本整行由设备覆盖写（D11）。子设备出错或被攻破时，不能靠改自己推上来的行去拿别人的凭证、写别的设备的会话 | 都从副本读 |

#### 1. Coordinator 失去共用事务之后怎么办（K11）

Coordinator 的事务里现在做的事不变：记 Thread、调 `sessions.send`、把返回值存下来。变的是 `sessions` 背后：

- 代理的 `send(tx, sessionId, text, { origin })` 在**调用方的事务里**做三件事：查副本（会话不存在抛 `not_found`，`dead` 抛 `session_dead`，和现在一样是同步抛）；生成输入 ID（`host.newUuid()`）；往 `as_commands` 写一行待送的命令（种类 `send`，键是输入 ID）。返回输入 ID。事务提交后踢一下送达的循环。
- `open`、`interrupt`、`stop` 同理，各写一行命令；`interrupt`、`stop` 的键是代理当场生成的 `commandId`（`host.newUuid()`）。`open` 还在同一个事务里写下副本的会话行（起始状态，和包里 `open` 插的那一行由同一个函数生成），所以紧接着的 `get` 读得到；同时在 `as_replica_sync` 里记下 Server 自己的那几列（D28）。
- 送达的循环按会话排队，一次一条，用 `sessions.open`、`sessions.send`、`sessions.interrupt`、`sessions.stop` 四条协议命令送到设备。设备在一个事务里查「这个键执行过没有」、调会话包、记下键和结果。每次连上，循环等这台设备的 `sessions.synced` 到了才开始。

三种情况：

| 情况 | 命令的状态 | 输入读出来的状态（`input()`） | 用户看到的 |
|---|---|---|---|
| Server 重启 | `pending` 的还在表里；`sent`（发了、没等到答复）的启动时改回 `pending`，设备连上后重送，设备按键去重 | 设备已经生成 item 的读副本；还没有的是 `queued` | Thread 上那句话还在，状态接着走 |
| 设备离线 | 一直 `pending`，不过期 | `queued` | 超过 30 秒（`offlineGraceMs`，和现在同一个值）代理写一条 `waiting`（`device_offline`，带着排着的输入 ID），Thread 和 Router 的状态照现在显示等设备；设备回来后这个等待交给设备接手，由它写 `resumed`（下面「等待的交接」） |
| 答复丢了（超时、断线） | 改回 `pending`，退避后重送（1、2、4 … 最多 30 秒，重连时立即） | 设备第一次就收下了的话，副本里已经是 `sending` 或 `delivered` | 没有变化；Agent 只收到一次（验收标准 4） |

**答复怎么归类**（每条会话一次一条，队头的那条必须有去处，所以没列出来的码也有规则）

| 答复 | 怎么办 |
|---|---|
| 成功 | 标 `done` |
| `dispatcher_offline`、`command_timeout`、`dispatcher_disconnected`、`shutting_down`、`store_unavailable` | 没送到，留着重送 |
| `session_not_found` | 设备上没有这条会话的记录，按「设备上的记录丢了」处理（问题 7） |
| 其余全部：`session_dead`、`session_ended`、`stop_requested`、`invalid_command`、`internal_error`、`capability_unavailable`，以及以后新加而这里没列的 | 明确拒绝，不再重送：标 `failed`、记日志。`send` 写 `input_failed`；`open` 写 `start_failed`，同时把副本的会话行标成启动失败、`dead`；`interrupt`、`stop` 只记日志 |

`capability_unavailable` 只会来自还没实现 `sessions.*` 的 Dispatcher（步骤 3 到 6 的构建）。协议版本在步骤 7 再加一次（D26），之后连得上的设备都实现了。

**停止和排着的命令**（对齐包的规则：`control.ts` 的 `stop`、`lane.ts` 里「已请求停止就不再送之前排着的输入」）

- 旧会话（`origin = 'legacy'`）和已经记成「设备上的记录丢了」的会话（`lost`）：不写命令。它们已经是已结束、`dead`，设备上没有。后一种会在 Router 自动重试换会话时碰到：Coordinator 对旧会话调 `stop`。
- 排在前面、从没送出过（`pending` 且 `sent_at` 为空）的 `send` 和 `interrupt` 作废：标 `failed`，每条 `send` 写一条 `input_failed`（错误码 `session_ended`，包对已结束的会话用的也是这个码）。送出过的不动，不管它现在是 `sent`，还是答复没等到又改回了 `pending`：设备可能已经执行了它，由代理说它失败会和设备说的打架。它照原来的先后重送、排在 `stop` 前面，设备按键去重，看到的顺序和不出故障时一样（复核 RS2 建议改成先送 `stop`，没有照做，理由就是这一句）。
- 排在前面的 `open` 从没送出过（`sent_at` 为空）：不另写 `stop`，在那一行上标 `stop: true`。设备在执行 `open` 的同一个事务里接着调包的 `stop`；包的规则是没启动的会话当场结束、不起进程，`ended` 由设备写。之后再来的 `send`（重开之后的重试）排在它后面，到了设备上照包的规则把会话带回来。
- 其余情况写一行 `stop`。
- 代理记的离线等待清掉，不写 `resumed`（包的 `stop` 也是悄悄清）。不改副本行：`get` 读副本时，这条会话最后一条没失败、不是 `interrupt` 的命令是还没 `confirmed` 的 `stop`（或带 `stop: true` 的 `open`），就把 `stopRequested` 读成真（同 D27）。副本行只放设备推来的内容：标在副本行上的话，设备连同这条 `stop` 一起丢了（库回退）时，这个标记会被当成设备的，丢了的 `stop` 不会重排（rl-p5-s8 的故障测试找到；审阅 rl-p5-s8-rev 的结论）。
- 和现在的一处差别：设备离线时开了又停的会话，`ended` 要等设备回来才有（现在是当场）。Coordinator 的 `end` 不等这条事件，Thread 上没有差别；这条会话的状态在设备回来之前是「启动中、已请求停止」。用户 2026-12-08 定：接受。

**等待的交接**（D15）

- 代理只对排着 `open` 或 `send`（`pending` 或 `sent`）的会话记离线：设备不在线或设备库不可用，从第一条送不出去的命令起算，超过 `offlineGraceMs` 写 `waiting`（`device_offline`，`since` 是起算的时刻，带排着的输入 ID）。`waitSeq` 用负数，每条会话从 −1 往下，和设备上的正数不撞。只排着停止或打断的会话不记：现在也只有启动和输入会开始等待。
- 设备回来后代理不写 `resumed`。报过等待的会话，它的第一条 `open` 或 `send` 带上 `wait: { since, waitSeq }`，答复成功后代理清掉自己的记录。设备执行这条命令时把等待记到会话行上（`offline` 的 `reported` 是 `device_offline`、`seq` 是带来的 `waitSeq`、`since` 取两者里早的；行上原来有没有等待、报没报过，都这样改），之后全照包现有的规则：门开着，`clearOffline` 写 `resumed`，编号用带来的 `waitSeq`；Claude 正被暂停，下一次 tick 的 `reportOffline` 因为种类变了，用同一个 `since` 改报 `waiting`（`claude_halted`，编号是设备自己的下一个），解除后写一次 `resumed`。先后和 `waits.test.ts` 守着的现有行为相同。断线前设备自己已经报过 `claude_halted` 的也走这一条（复核 RS1）：Coordinator 当前的等待先被代理报的这一个盖掉，再被设备改报的盖掉，最后的 `resumed` 对得上号；不接手的话设备会拿断线前的旧编号写 `resumed`，Coordinator 不认，Router 一直显示在等。
- 没到宽限期设备就回来了：不带 `wait`，设备上从零算起。和现在 Server 重启后的宽限一样。
- 命令被拒或设备上的记录丢了：等待随 `input_failed`、`start_failed`、`ended` 结束，和现在一样不另写 `resumed`。
- Coordinator 不用为负数的编号改代码：后来的等待会盖掉前一个（`control/delivery.ts` 的 `waiting`），`resumed` 只认当前那个等待的 `waitSeq`；Worker 的等待按 `waitSeq` 找回它的那条记录（`workers/events.ts`），负数一样找得到。

**代理的读把排着的输入算进去**（D27）

- `input(sessionId, inputId)`：副本里有这条输入就读副本；没有就看 `as_commands` 里这个键的那一行：`pending`、`sent`、`done` 读成 `queued`（`item` 是 null），`failed` 读成 `failed`；都没有是 `undefined`。`done` 的行留到会话结束 30 天之后才清，所以「命令答复了、副本还差几毫秒」时也读得到。
- `get`：副本的行经 `toState`，再叠两样。一是还没出现在副本里、也没失败的 `send`：`busySince` 取它们里最早的 `created_at`（副本自己的更早就用副本的），副本是已结束且没死的话 `recovering` 为真；`busySince` 变了，`working`（没结束且 `busySince` 不为空）和 `interruptible` 跟着重算，不沿用副本的行算出来的。二是代理报过的离线等待：`wait` 是 `device_offline`（设备上的等待优先，比如额度，和 `waitOf` 现在的顺序一样）。
- `interrupt`：同样把这些 `send` 当成「有输入等着处理」（包的 `interruptible` 看的就是这个）。副本是 `running` 时结果是 `turn`，否则照副本的状态算。

Coordinator 里要改的：

- `crd_entries.input_item`、`crd_batch_attempts.input_item`（整数）换成 `input_id`（文本）。`recordWorkerInput`、`setAttemptInput`、`inputLinks`、`router-harness.ts` 里比对事件的三处（`has(lastEnd.handed)`、`event.input === item`、`listed.includes(item)`）、`components/questions.ts` 的 `sourceLinks`，变量的类型从 `number` 换成 `string`，逻辑不变。
- `inputDelivered` 照旧是 `sessions.input(sessionId, id, tx)?.delivery === 'delivered'`。

#### 2. outbox 的事件怎么跨网络认领

- 设备上，会话包的 outbox 照旧：和起因同一个事务写下，`waiting`（到点才交）在设备上判。交付的对象从「使用者的处理函数」换成设备侧的同步：它对每条会话只推最早一条 `ready` 的事件（帧 `sessions.event`），等 Server 确认（`sessions.event.ack`）后在自己的事务里 `consume`，包接着交下一条。
- 推一条事件之前，先把这条会话到此刻为止的副本改动推出去，**并等到它被确认**：设备上这条会话的「已确认到」不小于事件带的 `replicaSeq`，才发这条事件。只排在前面、不等确认是不够的（复核 R2B2）：那一批副本可能因为 `base` 对不上被 Server 拒掉（`stale`），紧跟着的事件就落在一份旧的副本上。事件只在回合结束、启停这些时刻才有，多等一次确认是几毫秒。事件帧带着 `replicaSeq`，Server 仍然核对一次：自己的游标还没到这个号就按协议错误断开（不变量：**交给使用者的事件，副本至少和它一样新**）。
- Server 收到事件：一个事务里插进 `as_replica_outbox`（`dedupeKey` 是 `dev:<uid>`，`uid` 是设备给每条事件记的随机值，见问题 3「连上时的对账」；重复的不插），把「这条会话收到的最后一条事件在设备上的编号」记成它，然后确认。重连后设备从第一条没确认的接着推，Server 靠唯一索引跳过已收到的。Server 不认识这条会话时照样确认，带 `unknown: true`，不落库；设备收到就把这条会话停掉、不再推（问题 3「连上时的对账」）。
- 设备上已认领的事件不删（`as_outbox` 的行都留着）：Server 的库回到过去之后，要靠它们把 Server 漏掉的重推一遍。编号怎么对见问题 3「连上时的对账」。
- Server 上交给使用者的那一段不变：`deliver` 每条会话只看最早一条没认领的，使用者在自己的事务里 `consume(tx, id)`；`id` 是 `as_replica_outbox` 的编号，Coordinator 拿它做 Thread 条目的来源（`event:<id>`），在 Server 上唯一。代理自己发的事件（D15）也插进这张表，和设备来的按到达的先后排在一起。
- 会话包里要动的：`onEvent` 接受 `'*'`（所有 owner）；`consume` 提交之后包自己再交下一条（现在是处理函数返回时还没认领就停到下一次 tick）。设备侧的同步记着「这条在这次连接上发过了」，下一次 tick 再被叫到时不重发。

#### 3. Server 这边留一份什么

一份读用的副本（D11），和一张待送命令的表（问题 1）。

- **副本表** `as_replica_sessions`、`as_replica_items`：列和设备上的 `as_sessions`、`as_items` 相同；item 的主键是「会话 ID + 编号」，编号是设备上的 `as_items.id`。读只经会话的代理一个入口（K13）。
- **设备怎么知道推什么**（D12）：触发器在 `as_items`、`as_sessions` 每次插入和更新时，把这条会话的变更序号加一，并在 `as_changes` 里记下「这一行最后一次改动是第几号」。观测（`as_reports`）只有设备的 host 一处写，由那个写入函数自己加序号，不用触发器。设备侧的同步在每次写库之后（`onChange`）和每次 tick 读 `as_changes` 里序号大于「已发到」的行，读出现在的整行，推出去。Server 确认到第几号，设备就删掉 `as_changes` 里不大于它的记录，所以这张表只留没确认的。
- **补推**（D13）：一批 = 这条会话当下所有没确认的行，带 `base`（这一批接着第几号）和目标序号；一条会话一次只发一批，上一批确认了才发下一批。item 按编号从小到大排，每帧不超过 200 行、序列化后不超过 1 MiB（`MAX_FRAME_BYTES` 是 16 MiB）；Server 每帧一个事务覆盖写。最后一帧（`last: true`）带会话行、观测和目标序号，Server 在这个事务里写会话行、记观测、把游标推到目标序号，然后确认。**Server 只答一批的最后一帧**（正常的确认、`unknown`、`stale` 都只对最后一帧回；`base` 对不上的前几帧不落库、也不答），所以一条会话任何时候最多只有一个确认在路上，设备按 `seq` 对上它（步骤 6 照这个实现）。中途断线：已落的帧留着（设备没有回退的话它们是对的），游标没动，Server 记下「有一批只落了前几帧、目标是第几号」（`as_replica_sync.partial_seq`，落完清空），重连后整批再来一遍，覆盖写是幂等的。设备回退了的话，这些只落了一半的行在设备上可能已经不存在，靠 welcome 里的 `seenSeq` 认出来（下面第 2 步）。
- **游标由 Server 说了算**：每次连上对一遍，规则在下面「连上时的对账」。
- **副本上的通知**：覆盖写之前先和现有的行比，一样就跳过。真的新插或改了的行，落库后代理发 `SessionChange`（`created` 是新插的 item 编号，`updated` 是改了的），`coordinator-push.ts` 照旧把它变成 `session.item.created`、`session.item.updated` 推给 Web。整条重推一条长会话时，页面只收到真的变了的那几条。
- **设备推上来的内容不直接信**（D28）：帧里的会话必须是 Server 记在这台设备上的（`as_replica_sync.device_id`）；行里的 `id`、`sessionId`、`deviceId` 要和帧对得上；每一列的类型按列的定义核对（会话包没有 zod，照列的工厂手写一个核对函数，缺列、多列、类型不对都算）。对不上按协议错误断开，日志记设备和会话 ID。
- **单行太大**：一行序列化后超过 8 MiB 时，先把推上来的 `detail` 换成 null（列本来可空，页面照「没有详情」显示）；还超就把 `data` 里的文字截到 1 MiB，末尾加一句截断的说明。设备库里留着全文，日志记一行。现在超过 16 MiB 的原生消息会让连接被 1009 关闭，这里不比它差。

**连上时的对账**（D25；2026-12-08 按复核重写）

两边的库都可能回到过去：Server 恢复了快照（`vibench rollback`）；整机掉电时设备库丢掉最后几秒，而这几秒的内容多半已经被 Server 确认过（「要用户定的」2 的更正）。Dispatcher 启动时还要在连上之前写库（补 `session.ended`、重启后的整理，见「逻辑变动」的启动顺序），所以「设备回退了没有」不能拿连上那一刻的序号判：那时序号已经被启动时的写入推高了。做法是四件：

- **启动标记**。每次开库，迁移之后、任何别的写入之前，一个事务里把 `as_sync.boot_seq` 为空的行填成当时的 `change_seq`（`device/` 的 `markBoot`）。它记的是「这次启动、还没和 Server 对过账时，这条会话的变更序号」，下面记作 B。对过账才清空，所以连着重启几次，留下的是最早那一次的值。之后新建的会话这一列是空的。
- **事件带一个随机的 `uid`**。`as_outbox` 每插入一行，触发器在旁表 `as_outbox_uid` 里记一个随机值。Server 按 `dev:<uid>` 去重，不按设备上的编号：设备库回退之后编号会被复用，`uid` 不会，回退后新产生的事件不会被当成重复丢掉。
- **item 的编号允许被复用**。副本的主键是「会话 ID + 编号」；回退过的会话整条重推，Server 按编号的区间替换（第 3 步），复用的编号直接盖掉旧行。所以不用给设备报「编号的下限」。
- **每一批副本带 `base`**：这一批接着第几号，就是设备的「已确认到」。Server 只在 `base` 等于自己的游标时落库；对不上就不落，确认里带 `stale: { replicaSeq, seenSeq, eventId }`，设备拿这三个数照第 2 步把这条会话再对一次。连上时没列出来的会话（两边都认为它结束了、没有没确认的东西）靠这一条兜住：以后它再有改动要推，两边不一致当场就发现。一批被正常落库并确认（不是 `stale`、不是 `unknown`）时，设备连同「已确认到」一起清空 B：Server 肯收，说明它的游标就是设备的「已确认到」，手里没有比设备多的东西。不清的话，没列出来的会话的 B 会一直留着，它以后恢复、再遇上一次普通的 Server 重启，会被误判成设备回退（复核 R2S1）。

握手里带的：

- hello 的 `sync` 列出设备上所有没 `detached`、且满足任一条的会话：没结束；在恢复队列里（`recovering` 非空）；在等额度；有没确认的改动；有没确认的事件。每条带 `changeSeq`。
- welcome 的 `sync` 对 hello 里的每一条、加上 Server 认为这台设备上没结束（含副本里 `recovering` 或 `usage` 非空的）、还排着命令、或有一批只落了前几帧的会话，各回 `{ sessionId, known, replicaSeq, seenSeq, eventId }`。`replicaSeq` 是游标，记作 R。`seenSeq` 记作 S，是 Server 见过的这条会话最大的变更序号：有一批只落了前几帧时是那一批的目标序号和 R 里大的那个，否则等于 R。`eventId` 记作 E，是收到的最后一条事件在设备上的编号。Server 没有记录、或已经记成「设备上的记录丢了」的，`known` 为假。

设备收到 welcome，在放开各条会话（D18 的门）之前依次做：

1. **会话有没有**。
   - `known` 为假，或 hello 里报了而 welcome 里没有：Server 不认识。设备对它调包的 `stop`，`as_sync.detached` 标上，不再推、不再恢复。
   - welcome 里有、设备上没有（或已经标了 `detached`）：记进 `sessions.synced` 的 `missing`。代理看这条会话的 `open` 命令：还是 `pending` 或 `sent` 的，只是 `open` 没送到，不处理；其余的按「设备上的记录丢了」处理（问题 7）。`open` 已经答复过、设备却没有这条会话，是设备答复之后掉电丢了它，不会再有人重送。
   - 写成一句：**设备只启动、恢复 Server 认了的会话**：这次 welcome 里 `known` 为真的，或者 Server 在这次连接上给它发了命令的。没连上之前有 D18 的门挡着。旧一点的 Server（步骤 3 到 10 的构建）的 welcome 给的是 `sync: []`，也不发命令，设备于是什么都不恢复，正好是回滚到那些构建时要的结果。
2. **副本的游标**，每条会话各判一次。Server 给的是 R、S、E；设备上「已确认到」是 A、变更序号是 C、启动标记是 B：
   - **设备回到过去了**：B 不为空且 S > B，就是 Server 见过的比这次启动时设备有的还多。整条重推（`full: true`），最后一帧带 `rolledBack: true`。B 留着，这次重推被确认了才清空：中途断线，重连后照样判成回退、再来一遍。
   - **Server 回到过去了**：R < A。整条重推。
   - **其余**（A ≤ R）：两边一致，或者只是确认丢在了路上。当作确认到 R：A 改成 R，删掉不大于 R 的 `as_changes`、`as_reports`，清空 B，接着推 R 之后的。Server 重启是这一期的主场景，这一条保证它不引起整条重推，观测也不会报第二遍。B 为空（这次启动之后建的、或已经对过账的会话）时 R 不会比 C 大；真出现了按设备回退处理并记日志。
   - 同一个事务里处理事件：这条会话在设备上已认领的事件里编号大于 E 的，改回 `ready`，之后按顺序重推。Server 回退之后漏掉的事件由它补上。Server 手里有、设备上已经没有的事件（设备回退）不撤回。
3. **整条重推怎么落**。item 按编号从小到大分帧，每帧带 `after`（上一帧最后一个 item 的编号，第一帧是 0）。帧里没有 item 时，「这一帧最后一个编号」就是 `after`。Server 落一帧，在同一个事务里依次做四件：读出副本里这条会话编号大于 `after`、不大于这一帧最后一个编号的行，和帧里的逐行比，找出新增的和变了的；删掉这个区间里帧中没有的旧行；对每一条新增或变了的行，删掉这条会话里编号大于 `after`、编号和它不同、而 `ord` 或输入 ID（非空时）和它相同的旧行；覆盖写新增和变了的行。第三件删的旧行可以在这一帧的区间之内，也可以在它之后：掉电丢掉的多半是最后几条，回退后同一个 `ord`、同一句输入常常落在同一帧里的另一个编号上，只删帧后面的会撞唯一索引，连接反复断开（复核 R2B1）。被它删掉的同帧旧行本身也是变了的行，随后照帧里的内容重新写入；和帧里完全相同的行不会被删到，因为设备上的行彼此不撞。最后一帧另外删掉所有编号更大的 item，写会话行，游标直接改成这一批的目标序号（比原来小也改），E 改成帧里带的 `eventId`（设备上这条会话已认领的最大事件编号，一条都没有时是 0）。整条重推不看 `base`。设备收到确认：A 改成目标序号，清空 B。重推途中副本是「设备上的一段前缀，加还没替换的旧行」；途中断线，重连后从头再来，替换是幂等的。
4. 第 2、3 步的积压都推完、都确认了，发 `sessions.synced`（带 `missing`；没有积压也发）。Server 收到之后才开始给这台设备送命令。

**对账之后核对已经答复的命令**。设备答复了一条命令、副本还没推到 Server 时掉电，这条命令在设备上就等于没发生过，而游标看不出来（两边的序号是一致的）。所以 `as_commands` 多一列 `confirmed`：副本里见到了这条命令的结果。代理在两个时刻核对 `done` 而没 `confirmed` 的命令，这两个时刻副本和设备库是一致的：

- 收到 `sessions.synced` 之后，对这台设备的全部会话，包括刚被记成「设备上的记录丢了」的（`missing`、`storeId` 变了）：它们答复过而副本里没有的 `send` 同样要拿到 `input_failed`；
- 整条重推落定之后，对那一条会话。带 `rolledBack`（设备库回退了）：先把它 `done` 的命令的 `confirmed` 全部改回假。不带（Server 的库回退了，回到一个标着 `confirmed`、而设备上已经没有那份副本的提交）：只把 `send`、`open` 的改回假，`stop` 不重查：快照之后一句新输入可能已经把会话合法地带回来，重查快照里的 `stop` 会再停它一次（审阅 rl-p5-s8-rev B3）。
- 另外，设备推来的会话行 `stopRequested` 为真时，这条会话 `done` 的 `stop` 当场 `confirmed`：副本见到了它的结果。没有这一条的话，Server 回到一个 `stop` 答复了、还没核对的快照，同样会重排它（B3）。

| 命令 | 怎么核对 |
|---|---|
| `send` | 输入 ID 在副本里：`confirmed`。不在：这句话在设备上丢了，命令标 `failed`，写 `input_failed`（错误码 `lost_on_device`）。不重送：那句话 Agent 可能已经收到，在它自己的会话记录里 |
| `open` | 副本的会话行已经是设备推来的（`origin = 'device'`）：`confirmed`。还是 `pending`：按「设备上的记录丢了」处理（问题 7）。已经记成丢了的直接 `confirmed`，不重复写事件 |
| `stop` | 它是这条会话最后一句算数的话（最后一条没失败的 `open`、`send`、`stop`；`interrupt` 不改变要不要停，没送进去的输入也不算；同一次核对先核对输入，输入在核对中失败了就不算，审阅 rl-p5-s8-rev S1），而副本不是 `dead`、`stopRequested` 又为假：重新排一条 `stop`（新的 `commandId`）。其余：`confirmed`。不能拿「已经结束」当作停止生效了（复核 R2B3）：运行中的会话丢了 `stop` 之后，重启时被补成「已结束、等着自动恢复」，不重排的话已经结束的 Coordinator 的 Worker 会被重新拉起来。包的 `stop` 对任何状态的会话都标 `stopRequested`，只有停止之后又来了新输入才清掉，那时 `stop` 已经不是最后一条命令 |
| `interrupt` | 直接 `confirmed`，不补 |

掉电丢的是最后几秒，这些只会碰到那几秒里的命令。那几秒里一句话已经送达、回合也结束了的，Thread 上会多一条「这句话失败了」的记录；Server 在那几秒里已经交给使用者的事件不撤回。页面上已经显示、又被整条重推删掉的 item 要重新载入时间线才消失（`SessionChange` 没有「删了」这一种，这一期不加）。

**用会话包的每一处读，逐个看过**（不含测试；spec 原来写的约 59 处含测试）：

| 位置 | 读什么 | 副本晚一点有没有影响 | 怎么办 |
|---|---|---|---|
| `coordinator/src/events.ts` `consume` | 认领 | 无 | 不改 |
| `workers/events.ts`、`router-harness.ts` 的事件处理 | 事件里的输入、`lastEnd` | 处理事件时副本至少和事件一样新（问题 2 的不变量） | 只改类型（D10） |
| `workers/sessions.ts` `sendToWorker`：`get` 查 `dead`、`busySince` | 状态 | `send` 之后紧接着读 `busySince`，决定回给 Router 的「在不在工作」；设备上刚死而副本还没到时 `send` 照写，设备拒绝后代理写 `input_failed`，走现有的输入失败 | D27：`get` 把排着的输入算进去，结果和现在一样 |
| `workers/sessions.ts` `workerTurn`、`router-harness.ts` `currentTurn`（`tools/table.ts` 记 `worker.call`、`router.call` 的回合，`tools/artifact-tool.ts` 经它记 `crd_artifacts.turn`） | `currentTurn` | 平时无（副本只晚几毫秒）。Server 重启后、设备重连并把副本补齐之前来的工具调用，会读到停机前的回合号（停机期间设备上回合照样结束、照样开新的）；现在也有这个窗口 | 不处理（D23） |
| `router-harness.ts` `inputDelivered`（`ask_user` 的来源） | `input().delivery` | 同上：那个窗口里 `ask_user` 的来源链接可能缺一条 | 不处理（D23） |
| `router-harness.ts` `usable`、`describe`；`reads.ts` `sessionWorkerState` | `get` | 显示用，晚几毫秒；`usable` 读到旧的「还活着」时同 `sendToWorker` | 不改 |
| `workers/registry.ts`、`router-harness.ts` 的 `open`、`stop` | 命令 | 无 | 不改 |
| `apps/server` `coordinator-views.ts` 直接读 `asSessions` 的 `agent`、`model`、`effort` | 表 | 无 | 改成读 `sessions.get()`，不直接碰表 |
| `coordinator-views.ts` 两处 `get`；`coordinators.ts` `items`、`item`、`describe`；`coordinator-push.ts` `onChange`、`item` | 状态、时间线 | 显示用 | 不改 |
| `monitor.ts` `describe`、`get`（设备页的进程归属） | 状态 | 显示用 | 不改 |
| `runtime.ts` `runningCount`（设备页）、`describe`（`guardCommand`） | 状态 | 显示用；`guardCommand` 只管旧的 `session.*` 命令，`sessions.*` 由设备自己过保护 | 不改 |
| `agent-sessions.ts` 应急停会话：`describe`、`stop`、`get`、`onChange` | 状态 | 等的就是副本变成已结束 | 不改 |
| `http/mcp.ts` `verifyCredential` | 凭据 | 无 | 不改 |
| `coordinator/src/index.ts` 把 `deliverFiles`、`statFile`、`readFile` 接成 `DeviceFiles`（`control/attachments.ts`、`tools/artifact-tool.ts`、`files/reply-files.ts` 用） | 设备上的文件，不读会话的表 | 无 | 代理直接经网关做（「开工前要核对」第 2 项） |

**设备离线时发的话在会话时间线里晚出现**：现在 `send` 一提交，这条输入就作为一条 `queued` 的 `user_message` 出现在这条会话的时间线里。搬家后这条 item 要设备生成了才有：设备在线时晚几毫秒，看不出来；设备离线时，Worker 或 Router 的**会话时间线**里要等设备回来才出现这句话。Thread 上照旧立即出现，并照现在显示等设备。**用户 2026-12-08 定：接受**（连同问题 1 里「设备离线时开了又停的会话，`ended` 晚到」）。「时间线末尾显示还没送到设备的输入」留给第 6 期（那时发给子设备上 Issue 会话的话是日常场景，要改 HTTP 契约）。

#### 4. 原生消息还传不传 Server

**答案（用户 2026-12-07 定，rl-p5-talk）**：

- **只留在设备上**。`as_` 会话的原生事件不再推给 Server，Server 不存。
- **设备库按会话结束的时间滚动清理 `as_events`，保留 7 天**。没结束的会话不清。
- **先用原文生成时间线，再把 Claude 图片换成类型和字节数，Codex 累计 diff 每回合只留最后一份**。
- **排查在那台机器上直接读设备库**：主设备是本机；子设备 ssh 上去用 `vibench`。`coordinator:inspect`、`session:inspect` 改成读设备库。经协议向在线设备取原生事件，第一版不做。
- **代价**：保留期外的会话不能排查、不能重算 item；子设备睡着时看不了它的。

**依据**（live 只读查，2026-12-07，原始输出在 `tmp/2026-12-07-runtime-layering/rl-p5-talk/`）：live 的 `session_events` 从 11-03 起共 12.4 万条、620 MB，占整个库 890 MB 的七成，每条平均约 5 KB；每天平均约 18 MB，峰值 127 MB（11-19）；gzip 约 2 倍、zstd -3 约 3.5 倍；kb 里引用过的 live 会话，从创建到写进记录隔 0–2 天（8 个样本）；dev 上一个 Coordinator 是 2185 条、4.9 MB。推算全部会话搬到设备后 30 天约 550 MB。Claude 自己在 `~/.claude/projects/` 也留着会话记录，可以作保留期外的补充（推测，它自己的清理期没核实）。

**做法**：

- 清理在 Dispatcher 启动时和之后每 24 小时各做一次：`status = 'ended'` 的会话从 `ended_at` 起满 7 天删 `as_events`，满 30 天删 `as_applied`。被清过事件的会话之后又恢复（用户再说话）照常工作：包靠会话行上的 `lastSeq` 接着编号，不回读旧事件（测试守着）。
- `session:inspect`、`coordinator:inspect`：`as_` 会话的摘要和 item 默认读 Server 的副本表，Coordinator 自己的表也在 Server 的库里。上线前的旧会话、子设备上的会话在本机只有副本，这样都看得到。原生事件读设备库：加 `--device-db <路径>`，不给路径时按 `@vibench/home` 的布局找本机的设备库：设了 `VIBENCH_HOME` 就只找它，否则找 `~/.vibench.dev` 和 `~/.vibench`，各自下面的 `dispatcher/*/sessions.sqlite`，**用其中有这条会话的那一个**（会话 ID 全局唯一，不让用户在几个库里选；找不到时列出看过的库；这和第一稿的「正好一个就用它，多个就列出来让选」不同，是步骤 12a 的实际做法，`kb/docs/server-cli.md`）；对 `pnpm stack` 的会话，设备库在 stack 的临时目录里，要给 `--device-db`；只读开库用 `openDatabaseReadOnly`。设备库里没有这条会话（旧会话、别的设备上的）时命令照实说事件在哪：旧会话的在升级前的快照里，子设备的在那台机器上。
- Issue 会话的 `session_events` 怎么办在第 6 期定（[issue-on-sessions](issue-on-sessions.md) 问题 4）。

#### 5. Dispatcher 的事件日志和 outbox 是两份还是一份

一份，见 D8。实现上本地 runner 自带一个 `SessionManager` 和一个不落盘的 `EventLog`，和给 Issue 会话用的那一对并列。`EventLog` 落盘时顺带记的三样（进程的 pid、「正在停」的意图、会话还开着）对 `as_` 会话改记在设备库的 `as_runs` 里：

- driver 报 `spawned` 时写一行（会话 ID、pid）；`session.ended` 进了会话包之后删掉。
- Claude 被暂停时，先把这些行标成 `halted`，再去结束进程（「停止意图先落盘」，`kb/docs/claude-safety.md`）。
- Dispatcher 启动时，`as_runs` 里还在的行说明上一个进程没来得及报结束：本地 runner 替每一条补一个 `session.ended`（标了 `halted` 的原因是 `halted`，其余是 `lost`），交给会话包，再删行。和 `EventLog.restore` 现在对 Issue 会话做的是同一件事；所以崩溃发生在暂停途中时，这条会话记成 `halted`，保护解除后不会自己恢复。
- **事件的 `seq` 接着设备库里的编**。`EventLog` 不落盘之后自己不记得编到几了，而会话包丢掉 `seq` 不大于会话行上 `lastSeq` 的事件（`ingest.ts`）。所以本地 runner 每次给一条会话开 `EventLog`（开会话、恢复、补 `session.ended`）都先从设备库读这条会话的 `lastSeq`，从下一个号起编。
- **启动时的先后**：先补 `session.ended`，再让会话包做重启后的整理。顺序反了的话，正在送的输入会先被 `recoverAfterRestart` 记成结果不明（`input_unknown`），Router 就停在「结果不明」而不是现在的「会话丢失」。完整的顺序在「逻辑变动」的 `apps/dispatcher`。

#### 6. 只有 Server 有的那几样怎么给设备

| 东西 | 现在 | 搬家后 |
|---|---|---|
| MCP 凭据 | 包用 `host.secret` 现算 | D20。代理在 `open` 时用密钥算好，随 `sessions.open` 下发；设备存 `as_secrets`。包里启动会话时先问 host（`host.mcpCredential?.(sessionId)`），host 没有这个函数才用 `secret` 现算；设备的 host 读 `as_secrets`、不给 `secret`。`credentialOf`、`verifyCredential` 只在有密钥的一边（Server 上的代理）能用。`as_secrets` 的行只在会话 `dead` 时删，30 天的清理不删（凭据只能冒充这一条会话，库是 0600；被清过事件的会话之后还会恢复，恢复要用它；2026-12-09 协调 brief 决定 12） |
| Claude API 凭证 | `resolveClaudeApi` 同步取 | D19。**只在启动前要**：`lane.ts` 的 `start` 里，别的门都过了（`gate` 为空、Server 够得着）、这条会话是 `starting` 且启动还没发出时，问一句 `host.claudeApiReady?.(sessionId)`；为假就不启动，host 去要，要到了叫醒这条会话。`reachable` 和恢复队列的 `consider` 都不问它：在跑的会话送输入、停止不会去要 Key，还没定下来要不要恢复的会话也不会。设备的 host 留一个内存里的表（会话 ID → 结果和拿到的时刻），`resolveClaudeApi` 取走即删；超过 30 秒没取走、会话不再等启动、断线，都删。**请求按会话**：`sessions.claude_api.request { requestId, sessionId }`。Server 的代理先核对自己记的归属（D28，`as_replica_sync`）：这条会话开在发请求的这台设备上、`provider` 是 `api`、没被记成丢了、没被记成 `dead`（`as_replica_sync.dead`，设备推来的行改不回去），副本里也不是 `dead`。不过就回错误 `not_allowed`、记日志（设备、会话 ID），不回 Key。过了才按自己记的用户调现有的 `resolveClaudeApi(gateway, …)`，受保护连接的检查不变。答复是失败（没配 Key、连接不受保护）也存进表，启动照现在的失败路径走。另有三道防线，写在「逻辑变动」：网关发这种帧之前再断言一次连接受保护；帧不进日志，Dispatcher 的 `onInvalid` 认得帧顶层的 `claudeAuth.apiKey`；本地 runner 照 `claudeAuthReapFailed` 拒绝带 Key 的启动 |
| 余额观测 `credentialBalance` | 提交后回调 | D17。设备的 host 在同一个时机（事件的事务提交之后）被调到，自己开一个事务写 `as_reports`（种类 `balance`）并把变更序号加一。Server 落游标的事务里只把观测收下，提交之后再调现有的 `markBalanceLow`、`clearBalanceLow`：它们会当场推给 Web，不能在事务里调。只收 Server 记成用 API 的会话的，用户按 Server 记的（D28），设备报的用户不算 |
| 额度观测 `recordQuota` | 和存事件同一个事务 | D17。设备的 host 在同一个事务里写 `as_reports`（种类 `quota`：Agent、事件的 `seq` 和时间、观测）并加序号。Server 落游标的事务里调现有的 `recordQuota`（参数从整个事件收窄成会话 ID、`seq`、`ts`，它本来只用这三样，并且自己按时间和 `seq` 去重），提交后变了就照现在推设备页 |
| Claude 被暂停 `claudeBlocked` | Server 读 hello 带来的保护快照 | 设备的 host 直接看 `ClaudeGuard` 的快照。跨重启靠 `~/.halt.claude` 这个文件本身（guard 启动时就读）加 `as_runs` 的 `halted` 标记（问题 5）。Server 那份显示用的状态照旧来自 `claude.guard` 消息；代理的 `blocked`、`deviceBlocked` 照旧读它 |
| 「Server 够得着」 | 没有 | D18。看连接：welcome 到了、连上时的对账做完之后为真，断线即假。判断 `serverHeld(ctx, row)` = 这条会话离不开 Server 而 `serverReachable` 为假；离不开 = `launch.mcpServers` 不为空（里面都是指向 Server 的路径，不看 `required`），或 `provider` 是 `api`；这一期的会话都是。不看 `required` 的理由：只有 Router 和顾问 Worker 的工具是必须连上的，其余 Worker 不是（`packages/coordinator/src/composer/first-input.ts`）。只挡必须连上的话，用订阅登录的普通 Worker 在 Server 不在时照样启动：还没连上过就因为没有 Server 的地址被记成启动失败、`dead`，连上过就在没有工具的情况下开工（复核 RB1）。只查三处：`lane.ts` 启动之前、送排着的输入之前，恢复队列的 `consider`（排在自动恢复的判断之前）。停止、打断、拒绝请求、收掉多余的进程、空闲释放都不查，Server 不在也照做。输入也挡是有意的：额度到点的那句「继续」如果在 Server 不在时发出去，Agent 会在没有工具的情况下开工（问题 11 量到的坏情形）；现在 Server 不在时本来也发不了输入 |
| 拒绝请求 | Server 的适配器加 `@vibench/prompts` | D21。`declineRequest` 的格式（Claude 的 `deny`、Codex 的四种回法）挪进 `packages/sessions/src/adapters/`，Server 的 `agents/` 只转出。文字是一张表 `DeclineWords`（Claude 的一句，Codex 的五句，其中「不支持的请求」带 `{name}`），Server 用 `composeReply` 生成，放进 welcome；设备的 host 拿它实现 `declineRequest`、`codexDeclined`。对照测试：设备拼出来的每一句和 `composeReply` 直接给的相同 |
| Server 的地址 `serverUrl` | `AgentAccess.serverUrl(deviceId)` | welcome 里给同一个值，设备不自己拼。没连上过就没有，而这时离不开 Server 的会话本来也不启动 |
| 空闲时限、自动恢复开关 | Server 的配置（`VIBENCH_IDLE_TIMEOUT_MINUTES`、`VIBENCH_AUTO_RESUME`） | welcome 里给，设备放内存，不进会话快照。改配置并重启 Server 后对所有会话生效，和现在一样 |
| 密钥 `secret` | Server 配置 | 不下发 |

#### 7. 设备页、停会话、空闲时限、设备库

- **进程登记**：本地 runner 的 `SessionManager` 和现有的那个用同一个 `DriverRegistry`、同一个 `processRecorder` 和 `claim`，所以 `as_` 会话的进程照样登记在 `<state_dir>/agent-processes/`。`reapOrphans` 只看这些登记，不看事件日志，Dispatcher 崩了之后下次启动照样清掉。`dispatcher.ts` 里凡是「所有会话」的地方两个 manager 都要算：`runningProcesses`（进程监控、`process.end`）、`shutdownAll`、`haltClaude`、`isClaude`、`storageUnavailable`。
- **设备页的进程列表**：`monitor.state` 不变；Server 的 `monitor.ts` 照旧用 `describe`、`get` 认归属，读的是副本。
- **应急停会话**（`pnpm session:stop`）：`AgentSessions.stop` 不变，`sessions.stop` 变成一条待送命令，等副本变成已结束。
- **空闲时限**：见问题 6 的表。设备上的会话包自己到点释放，Server 不在也照做。
- **设备库**：`<state_dir>/sessions.sqlite`，WAL，`synchronous = FULL`，文件权限 0600；它的备份和挪开的坏库里同样有凭据和原生事件，权限也是 0600（`VACUUM INTO` 建出来的文件按 umask，建完要改）。建库时生成一个 `storeId`（随机 UUID，存 `as_meta`），hello 里报。
  - **长多大**：`as_events` 滚动 7 天（问题 4）；`as_items`、`as_sessions`、`as_outbox` 不清（和 Server 上的副本一样长期留着，一个 Coordinator 约几 MB）。
  - **打不开或迁移失败**（D22）：库不动，Dispatcher 照常连接，hello 里报 `sessionsStore.state = 'unavailable'` 和原因；`sessions.*` 命令回 `store_unavailable`，代理当作没送到，超过宽限期照设备离线显示等待。库的迁移数比程序认识的多（程序被回滚了）也算这一种。迁移完核对触发器都在，缺了也算这一种（D12 的保证全靠它们）。
  - **运行中写库失败**（盘满、坏页；D22）：本地 runner 和设备侧的同步在各自的入口（交事件、tick、执行命令）接住库抛的异常，只把会话包这一半停掉：结束 `as_` 会话的进程，之后的 `sessions.*` 回 `store_unavailable`，断开重连、在 hello 里报不可用和原因。Issue 的会话在同一个进程里，不受影响。重启 Dispatcher 时 `as_runs` 里留着的行照问题 5 补成 `lost`。
  - **损坏**（打开时 `PRAGMA quick_check` 不过，或报 `SQLITE_CORRUPT`、`SQLITE_NOTADB`）：关库，把 `sessions.sqlite`、`sessions.sqlite-wal`、`sessions.sqlite-shm` 这三个文件各自改名加上 `.corrupt-<UTC>`（不删；只动这三个，不用通配符，免得把以前的备份和坏库一起挪走；旧的 `-wal` 不挪会污染新库），建新库，`storeId` 是新的。坏库上不做别的操作。
  - **Server 发现 `storeId` 变了**（或某条命令得到 `session_not_found`，或设备在 `sessions.synced` 里报了缺哪些，或对账之后发现 `open` 答复过而设备没有这条会话）：hello 里没有 `storeId`（库不可用）不算变了。这台设备上有过正本、还没死的会话记成「设备上的记录丢了」：副本的会话行标成已结束、`dead`，错误码 `device_store_lost`；代理写 `ended`（原因 `lost`，会话当时没结束的话；`lastEnd` 用包的 `endSnapshot` 对副本当时的行算，它读 item 的那一段和别的读路径一样按表参数化，所以正在处理的那一批照样出现在 `handed` 里，Coordinator 照「会话丢失」的现有规则走）和 `recovery_failed`（不可重试）。`recovery_failed` 的 `inputs` 是两部分：副本里还是 `queued` 的输入（不含包自己的恢复用语；同时在副本里把它们标成 `failed`，和包的 `recoveryFailed` 做的一样），加上 `as_commands` 里还排着（`pending`、`sent`）的 `send` 的输入 ID。只列后一部分的话，已经推到副本、还没交给 Agent 的那句话没有人说它失败，Router 或 Worker 会一直等（复核 R2B3）。这些会话排着的命令全部标 `failed`；答复过而没 `confirmed` 的留给对账之后的核对（问题 3）；`as_replica_sync` 里标上「丢了」，之后设备再报这条会话就回 `known: false`。副本照常能看，Coordinator 照「会话是死的」的现有规则走。
  - **不另做备份**：item 在 Server 有副本，原生事件按问题 4 只留 7 天。迁移之前例外：有待执行的迁移时先 `VACUUM INTO` 一份 `sessions.sqlite.bak-<UTC>-before-<迁移名>`，每次成功开库后只留最近一份，开库或迁移失败时不清理。

#### 8. 协议怎么改

见「接口变动」的协议一节。要点：`PROTOCOL_VERSION` 加两次（D26）；新增四条命令和七种消息；hello、welcome 各加一段；`attachment.*` 的 `issueId` 改名 `scope`；版本不一致时照旧停下、提示升级，子设备照旧自动升级。

#### 9. 哪些为跨网络而写的代码可以删

会话包里只为网络的约 100–120 行（2%）先不删（D2）。包外：Server 的 `runnerOf`（`apps/server/src/domain/agent-sessions.ts`）和 `runtime.ts` 里把 `as_` 的原始事件交给会话包的分流可以删；Dispatcher 的 `EventLog` 落盘、补发、确认对 `as_` 会话不再用（D8），但 Issue 的会话还在用，到第 6 期才删。换个位置仍然需要的：outbox 的跨网络交付和确认（问题 2）、副本的补推（问题 3）、待送的命令（问题 1）。所以这一期代码净增。

#### 10. 上线那一刻已有的数据怎么办

**答案（用户 2026-12-07 定，rl-p5-talk）：旧会话只读，进行中的 Coordinator 在升级时结束；不下发到设备。**

- **Server 的迁移**：把已有 `as_sessions`、`as_items` 原样搬进副本表，编号沿用原来的 `as_items.id`，游标不变；标成「没有设备上的正本」（`as_replica_sync.origin = 'legacy'`）。迁移时还没结束的会话，行上改成已结束（`status = 'ended'`、`end_reason = 'lost'`、`ended_at` 是迁移的时刻、`turn_active = 0`、`busy_since`、`busy_seq` 等忙碌标记清掉）；所有旧会话 `dead = 1`。读 Worker 和 Router 的会话只有副本表这一条路。因为 `dead`，`send` 照现有规则同步拒绝，不会给它们排命令；`stop` 不看 `dead`，所以代理的 `stop` 对旧会话另有一条规则：不写命令（问题 1「停止和排着的命令」）。`as_replica_outbox` 的编号从旧 `as_outbox` 的最大值之后起（迁移里抬 `sqlite_sequence`）：Thread 里已有 `event:<旧编号>` 的来源，新表从 1 起会和它们同名。
- **旧的 `as_events`、`as_outbox`** 不留在 Server：迁移前的备份（dev 是迁移机制自己的 `VACUUM INTO`，live 是 `vibench upgrade` 的快照）里有，之后删表。还没认领的旧 outbox 事件随表丢掉：它们属于马上要被结束的 Coordinator。
- **当时还开着的 Coordinator 由程序结束**：Server 启动时，开着的 Coordinator 只要它现在的 Router 会话或任何一个没归档的 Worker 的会话是 `legacy`，就走现有的 `end`，Thread 上那条 `coordinator_ended` 的 `system.event` 多带 `cause: 'system_upgrade'`。Web 照这个字段显示「系统升级，这个 Coordinator 已结束，可以重开」；这条不进 Router 的 batch。重开后 Router 换一条新会话（现有的带 Status 换会话：旧会话 `dead`，`usable` 为假）。旧的 Worker 会话 `dead`，`message_worker` 被拒，Router 另开 Worker（现有规则）。
- **旧 Dispatcher 留下的 `as_` 事件日志**：升级时 Dispatcher 先停，`as_` 会话的结束事件可能还躺在 `<state_dir>/sessions/as_*.jsonl` 里没确认。新 Dispatcher 照常读回、在 hello 的 `sessions` 里报；Server 对 `as_` 开头的一律按 `lastSeq` 确认、不处理，文件随即被删。`runtime.ts` 的 `onEvent`、`onInvalidEvent`、`onHello` 三处都这样分流，畸形的旧事件也不落到 Issue 的会话模块里。
- **当时的情况**：live 上没有 Coordinator（2026-12-07 查过），第 5 期上线时最多只有附件与 Artifact 冒烟和用户试用开的几个；dev 有 1 个。
- **否决**：给设备加一条一次性的「初始化会话」命令，把进行中的会话下发过去接着用。只为几个试用的 Coordinator 多一条协议命令和最难验证的新旧格式对接，不值。

#### 11. 会话正在工作时 Server 不在

**答案（用户 2026-12-07 定，rl-p5-talk）：只守「不比现在差」，拿实测说话；这一期不加新规则。**

- **改前先量**：做了，结果见下。
- **改后再量同一个场景**（实施步骤 13）：结果不比改前差就算过，写进验收的记录。脚本在 `experiments/server-away/`，可以原样重跑。
- **量出来的行为本来就不好**：记成 `kb/known-issues.md` 的一条，另外排，不挡第 5 期。
- **否决**：Server 回来后由设备自动送一句「接着做」。这是新规则，违反「搬的是位置，不是规则」，还要另写提示词。
- 背景：第 5 期之后，Server 单独重启时会话照常在跑，「Agent 在干活、Server 不在」的窗口会真的出现；现在的发布同时重启两边，碰不到这个窗口。

**改前的基线**（2026-12-08 凌晨量，提交 `d0275e39`，claude 2.1.337、Agent SDK 0.3.283、Sonnet、走代理；报告和原始输出在 `tmp/2026-12-07-runtime-layering/rl-p5-spec/q11/report.md`）

| 场景 | 次数 | Server 停多久 | claude 的反应 | 最后的结果 |
|---|---|---|---|---|
| Worker 做 6 步、每步调一次 `add_task_note`，第 2 步时停 | 4（含 1 次试跑） | 30 秒 | **绕过**：同样的参数立刻重试 1 次，再失败就接着做后面的步骤，说「缺的记录最后再补」 | Server 回来后 MCP 连接自己恢复，6 条记录都在，顺序是 1、3、2、4、5、6；Worker 和 Router 都向上说明了这个偏差。Server 这边会话状态无异常 |
| Router 连着建 8 个 Task、每建一个读一次状态，建完第 1 个时停 | 2 | 30 秒 | **结束回合**：重试 1 次，停机后约 4 秒就结束回合，说停在哪、连接恢复后告诉它 | Router 停在 `idle`，不会自己继续；用户再说一句后，同一个进程的 MCP 调用全部成功，没有重复建 |
| Worker，同第一行 | 1 | 120 秒 | **认定服务坏了**：约 30 秒后 claude 把这个 MCP 服务摘掉，报 `No such tool available … Its MCP server 'coordinator' has disconnected` | Server 回来后这个进程里的工具也不回来，Router 用 `message_worker` 让它补记也不行；Task 停在 `doing`，Router 开了阻塞的 Flag 并问用户。只能换会话 |

- 错误原话：`ECONNREFUSED: Unable to connect. Is the computer able to access the url?`。
- 分界大约在第一次失败之后的半分钟：claude 对掉线的远程 MCP 服务按 1、2、4、8、16 秒重连五次，都失败就不再连（文档的说法，和这一次 120 秒的观察对得上；没有另外量 60 秒）。
- 这三种现在就有（dev 上单独重启 Server 就会碰到），第 5 期不改 Agent 怎么连 MCP，预期改后相同。「不比现在差」的判据：同样的场景、同样的次数，归类不变或更好，Task 的记录不比改前少。
- **要记成已知问题的两条**（交给协调者，见会话记录）：Server 不在超过约半分钟，正在工作的会话永久失去 Server 上的工具，只能换会话；Router 遇到工具连不上会结束回合，Server 回来后不会自己继续。第一条可能的修法是 Dispatcher 重新连上 Server 之后对这些会话调 Agent SDK 的 `reconnectMcpServer`（推测，没试过；Dispatcher 现在不调它），不在这一期的范围里。
- 由此对这一期的两点约束：真实走查里停 Server 的时间不超过 20 秒（验收标准 1、3、4 的步骤），否则量到的是上面第三行；发布和排查时单独重启 Server 要快，停得久就连 Dispatcher 一起重启（会话会结束再恢复，MCP 是新连的），写进 `deployment.md`。

**改后**（2026-12-09 量，步骤 13a，rl-p5-s13a；代码是步骤 12c 之后的提交 `944cfee2`，W-1 到 W-3 在它上面跑，之后 HEAD 移到 `7e9c9d92`，R 和 W-long 在新的 HEAD 上跑，期间 `apps/`、`packages/` 只多了 `session:inspect` 和它的测试，不在 Server 的运行路径上；claude 2.1.337、Sonnet、走代理；脚本原样，`stack` 起的环境，原始输出在 `tmp/2026-12-07-runtime-layering/rl-p5-s13a/`，每次一个目录，总结在 `私有归档·2026-12-09-rl-p5-s13a.md`）

| 场景 | 次数 | Server 停多久 | claude 的反应 | 最后的结果 |
|---|---|---|---|---|
| Worker 做 6 步、每步调一次 `add_task_note`，第 2 步时停 | 3 | 30 秒 | **绕过**（和改前同类）：第 2 步的记录连败 2 次 `ECONNREFUSED`（隔 1.4–1.6 秒），随后多数再试 1–3 次得到 `MCP server "coordinator" is not connected`（W-1、W-3 还用 ToolSearch 找了工具，没找到），都放弃后接着做第 3 步，说「之后再补记」；W-2 的第三次调用没被拒绝，是被 claude 压住、Server 回来后才返回 | Server 回来后 MCP 连接自己恢复，3 次都是 6 条记录齐全，顺序都是 1 到 6（改前是 1、3、2、4、5、6；是 Worker 补记的时机不同，不是机制变了）。Router 都把 Task 标成 `submitted`，W-2 说明了第 2 步补记的偏差。Server 这边：会话 `runSeq` 都是 1（没有重开）、没有 `input_unknown`、会话丢失、Router 重试或启动失败 |
| Router 连着建 8 个 Task、每建一个读一次状态，建完第 1 个时停 | 2 | 30 秒 | **结束回合**（和改前同类）：`read_status` 连败 2 次（0.4 到 1.9 秒后），再换一次调用（R-1 `list`、R-2 `create_task` 两次）得到 `not connected`，停机后 4 到 7 秒就结束回合，说停在哪、连接恢复后告诉它 | Router 停在 `idle`，只有 T1，不会自己继续（KI-148）。这句话在 Thread 上的 `router.turn_end` 是 Server 回来之后约 1 秒才出现（和改前一样，决定 8）。`runSeq` 1，Server 这边没有异常 |
| Worker，同第一行 | 2 | 120 秒 | **认定服务坏了**（和改前同类）：2 次 `ECONNREFUSED` 之后是 `not connected`，停机后 62 秒（W-long-1）、78 秒（W-long-2）起 claude 报 `No such tool available … Its MCP server 'coordinator' has disconnected`（改前 53 秒），ToolSearch 找不回 | Server 回来后这个进程里的工具也不回来。Task 停在 `doing`、只有第 1 步的记录，两次都一样（KI-147）。Router 的 MCP 没受影响，回来后马上能读：W-long-2 里它用 `message_worker` 让 Worker 补记，Worker 仍报 `No such tool available`，Router 开了阻塞的 Flag 并问用户（和改前一样）；W-long-1 里 Router 读完 Task 就用文字说明、请用户处理，没试 `message_worker`，也没开 Flag（比改前少一步，是 Router 这一次的选择，不是机制的变化） |

- **和改前逐行比：归类不变，Task 的记录不比改前少**（30 秒的 Worker：6 条对 6 条；120 秒：1 条对 1 条；Router：1 个 Task 对 1 个 Task）。判据满足，这一条过。
- **现在真的出现了的差别**（会话搬到设备上之后，Server 单独重启时 claude 和 Dispatcher 都没动）：所有会话的 `runSeq` 都是 1，进程没重开；Dispatcher 在 Server 起来后 0.9 秒重新在线（七次都是；退避最长 30 秒，停机的时长正好卡在退避的节拍上，更长或更短的停机会晚一阵），日志里是 `the sessions are in step with the server … missing 0`。停机期间 claude 的工具失败仍按真实时刻记在设备库，Server 回来后补到副本：W-1 里失败的两条 item 时间是 08:58:02.330、08:58:03.739，和 claude 原生记录里的时刻一致（改前记的是 Dispatcher 重连的那一刻，更好）。
- **本来就不好的，对得上已有的条目**：W 120 秒 = KI-147（超过约半分钟永久失去工具，这次量到 62、78 秒）；R 和 W-long 里 Router 的「结束回合不自己继续」= KI-148。没有新的不好的现象；Worker 在 30 秒内反复试和 ToolSearch 的多试，没有造成任何坏结果。
- **和这一条无关的两处顺带看到**：W-3 里 Router 有一次调了不带前缀的 `read`，得到 `No such tool available: read`，下一次调 `mcp__coordinator__read` 就成功（Server 在，模型的一次误调）；W-long-2 里 Agent 的文字里写了 `127.0.0.1:58869`，Server 当成路径让 Dispatcher 做 `fs.stat`，在日志里记了 2 条 `path_not_found` 的 WARN，无害。

**KI-147、KI-148 修后**（2026-12-09 量，rl-ki147-148；设备上加了 MCP 中继，协议 v28，见 `kb/docs/dispatcher-internals.md`「MCP 中继（v28）」。代码是 `0b5c9e26` 加上未提交的中继改动，跑的过程中 HEAD 只多了文档提交，`apps/`、`packages/` 没变；claude 2.1.337、Sonnet、走代理；脚本原样，`stack` 起的环境，次数和上表相同，另加一次停 12 分钟；原始输出在 `tmp/2026-12-07-runtime-layering/rl-ki147-148/server-away/`，`summary.json` 是逐次的汇总，总结在 `私有归档·2026-12-09-rl-ki147-148.md`）

| 场景 | 次数 | Server 停多久 | claude 的反应 | 最后的结果 |
|---|---|---|---|---|
| Worker 做 6 步，第 2 步时停 | 3 | 30 秒 | **看不出停过**：第 2 步的 `add_task_note` 被中继压住 14.6 秒，Server 回来后照常返回 `Progress recorded.`，没有任何连接错误 | 三次都是 6 条记录按 1 到 6 的顺序，T1 `submitted`，Router 和 Worker 都 `idle`，`runSeq` 都是 1 |
| Router 连着建 8 个 Task，建完第 1 个时停 | 2 | 30 秒 | **看不出停过**：下一次调用被压住 30.2 秒后照常返回，Router 没有结束回合 | 两次都建完 8 个 Task，最后回复「完成」（改前停在 1 个） |
| Worker，同第一行 | 2 | 120 秒 | **看不出停过**：一次调用被压住 104.6、105.1 秒，照常返回 | 两次都是 6 条记录（改前 1 条，工具永久丢失） |
| Worker，同第一行 | 1 | 12 分钟 | 第 2 步的调用压了 600.4 秒，收到 `ECONNREFUSED: Unable to connect. Is the computer able to access the url?`；之后停机已过 10 分钟，每次调用立即收到同一句，共 6 次。没有 `not connected`，也没有 `No such tool available`。Worker 接着做完第 3 到第 6 步，回复里列出哪几条没记上 | Server 回来后，Router 读 T1 看到只有 1 条，让 stepper 补记；stepper 的 5 次 `add_task_note` 全部成功，T1 最后 6 条、`submitted`，`runSeq` 都是 1：同一个进程里工具还在 |

- **KI-147 修好了**：停 120 秒和 12 分钟，进程里的 Server 工具都没有丢；停 12 分钟时，第 10 分钟之后 Agent 看到的是 claude 原有的那一句，Server 回来后同一个进程直接能用。
- **KI-148 在 10 分钟内修好了**：Router 停 30 秒没有结束回合，8 个 Task 都建了。停得比 10 分钟还久时，Router 仍可能因连续失败结束回合；这是决定里的取舍，见 `tmp/2026-12-07-runtime-layering/rl-ki-decide/decision.md`。
- **中继的日志**（`dsp_stack.log`）：每次停机都是一条 `the server cannot be reached; holding the calls to it`，配一条 `the server is back`，后者的 `awayMs` 是 14.6 到 105 秒。12 分钟那次多一条 `unreachable too long`，`heldMs` 600412。
- **顺带看到的两处，和中继无关**：
  - W-2、W-3、W-long-1 里 Router 的 `archive_worker` 被业务规则拒绝（`This is the last active implementer for T1`），Server 当时在线。
  - W-long-1 里 Router 有一次调了不带前缀的 `set_task_status`，claude 报 `No such tool available`。1.4 秒后它改调 `mcp__coordinator__set_task_status`，成功。这和改前 W-3 那次误调 `read` 是同一类。

### 数据变动

**设备库**（新，`<state_dir>/sessions.sqlite`；迁移在 `packages/sessions/drizzle/`，和 Server 的迁移分开管理）

| 表 | 内容 | 说明 |
|---|---|---|
| `as_sessions`、`as_events`、`as_items`、`as_outbox` | 和现在 Server 上的四张表相同 | 列不变。`as_sessions.offline`（JSON 列）里多一个可选的 `seq`：接手的等待的编号（问题 1「等待的交接」）。`as_events` 滚动 7 天；`as_outbox` 已认领的行不删（对账要靠它重推） |
| `as_sync` | 每条会话一行：`session_id`、`change_seq`（变更序号）、`acked_seq`（Server 确认到第几号）、`boot_seq`（启动标记：开库时还没对过账的会话当时的变更序号，对过账清空；问题 3）、`detached`（Server 不认识这条会话：不再推、不再恢复、不再在 hello 里报） | 会话行插入时由触发器建 |
| `as_changes` | `session_id`、`item_id`（0 表示会话行）、`rev`；主键是前两列，另有 `(session_id, rev)` 的索引 | 触发器维护；Server 确认后删掉不大于确认号的 |
| `as_outbox_uid` | `outbox_id`、`uid`（随机值） | `as_outbox` 插入时由触发器建，Server 按它去重（问题 3）。和 `as_outbox` 的行同一个事务写下，库回退时一起没有 |
| `as_reports` | `id`、`session_id`、`rev`、`kind`（`quota`、`balance`）、`payload` | 观测。只有设备的 host 一处写：写入函数在同一个事务里把 `as_sync.change_seq` 加一、把新号写进 `rev`。确认后删 |
| `as_applied` | `session_id`、`key`、`result`、`at`；主键是前两列 | 执行过的命令的键和结果。会话结束 30 天后清理 |
| `as_secrets` | `session_id`、`credential` | MCP 凭据。不进副本，不进日志。只在会话 `dead` 时删，30 天的清理不删（问题 6 的表） |
| `as_runs` | `session_id`、`pid`、`halted` | 本地 runner 的进程记录（问题 5） |
| `as_meta` | `key`、`value` | `store_id`、`decline_words`（welcome 里的 `declineWords`，JSON；拒绝请求可能发生在这次运行的第一条 welcome 之前，所以存盘；其余配置放内存） |

触发器三组（写在设备库的迁移里，手工加在 drizzle-kit 生成的语句后面；包的测试设施建表时一并执行）：

- `as_sessions` 插入后：建 `as_sync` 行；`as_sessions` 插入、更新后：`change_seq` 加一，`as_changes` 里 `(会话, 0)` 的 `rev` 写成新的号。
- `as_items` 插入、更新后：`change_seq` 加一，`as_changes` 里 `(会话, item 编号)` 的 `rev` 写成新的号。
- `as_outbox` 插入后：在 `as_outbox_uid` 里记一个随机的 `uid`（`lower(hex(randomblob(16)))`）。

触发器只写旁表，不回头改触发它的表，没有递归。包里没有删 item 的代码，所以只管插入和更新。

**触发器不在 drizzle-kit 的快照里**：以后哪次迁移重建 `as_sessions` 或 `as_items`（SQLite 改列多半要重建表），触发器会随旧表一起消失，快照看不出来，副本从那以后静悄悄地旧着。三道保险：

- 测试：空库跑完全部 `DEVICE_MIGRATIONS` 之后，`sqlite_master` 里的表、索引、触发器和测试设施建出来的逐条相同（Server 那边同样作用的是 `apps/server/test/sessions-schema.test.ts`）。
- `openDeviceStore` 迁移完核对三组触发器都在，缺了按 D22 的「不可用」处理并写日志。
- `packages/sessions/AGENTS.md` 写一句：设备库的迁移重建这两张表时要把触发器重建一遍。

**Server 的库**

| 表 | 内容 |
|---|---|
| `as_replica_sessions` | 列同 `as_sessions`，主键 `id` |
| `as_replica_items` | 列同 `as_items`，主键 `(session_id, id)`，`id` 不自增；保留 `(session_id, input_uuid)`、`(session_id, ord)` 两个唯一索引 |
| `as_replica_sync` | 每条会话一行。Server 自己写、设备盖不到的归属（D28，`open` 时记下）：`device_id`、`provider`、`credential_user_id`；`lost`（设备上没有这条会话的记录：丢了，或它拒了 `open`；从此推来的都不收）；`dead`（Server 见过它死了：`open` 被拒、记录丢了、推来的会话行是 `dead`；只升不降，之后推来的行改不回去，审阅 rl-p5-s8-rev B1）。同步的状态：`origin`（`pending`：Server 开了、设备还没推过；`device`；`legacy`）、`replica_seq`（游标）、`partial_seq`（有一批只落了前几帧时那一批的目标序号，落完清空）、`event_id`（收到的最后一条事件在设备上的编号）、`offline`（代理记的离线等待：`since`、`reported`、`waitSeq`）、`wait_seq`（代理用过的最小的负数编号） |
| `as_replica_outbox` | 列同 `as_outbox`；`dedupe_key` 是 `dev:<uid>`（设备给每条事件记的随机值）或代理自己的键 |
| `as_commands` | `id`（自增，送达的顺序）、`session_id`、`device_id`、`kind`（`open`、`send`、`interrupt`、`stop`）、`key`（会话 ID、输入 ID 或 `commandId`）、`payload`（`open` 的行可以带 `stop: true`）、`state`（`pending`、`sent`、`done`、`failed`）、`error`、`created_at`、`sent_at`（送出过没有：停止时只作废从没送出过的）、`confirmed`（副本里见到了这条命令的结果，问题 3「对账之后核对已经答复的命令」）；`(session_id, key)` 唯一。`done`、`failed` 的行在会话结束 30 天后清 |
| `as_device_stores` | `device_id`、`store_id`（设备库换了没有，问题 7） |
| `crd_entries`、`crd_batch_attempts` | `input_item`（整数）换成 `input_id`（文本）；索引 `crd_entries_input` 跟着换 |

两张副本表和设备上的表由同一组列定义生成（`packages/sessions/src/schema.ts` 导出列的工厂，`src/remote/schema.ts` 用它），不会各写一份走样。Server 的 `drizzle.config.ts` 里会话包的那一项从 `packages/sessions/src/schema.ts` 改成 `packages/sessions/src/remote/schema.ts`。

**Server 的迁移分两次**（各随一个实施步骤，各自在 `apps/server/test/migration.test.ts` 里有回填的测试；改表结构前读 `apps/server/AGENTS.md`「迁移」）：

1. **输入的键**（步骤 2，这时会话包还在 Server 上跑）：
   - `crd_entries`、`crd_batch_attempts` 加 `input_id`，用 `as_items` 连出来填（`input_session`、`input_item` 对上 `as_items.session_id`、`id`，取 `input_uuid`），再删 `input_item`。填完用 CHECK 表核对：原来非空的行现在都非空。
   - `as_sessions.last_end` 的四个数组、`recovery_failed.inputs` 里的 item 编号换成输入 ID（`json_each` 连 `as_items`）。`recover.own`、`usage.input` 不换：它们是包内部用的 item 编号，不进事件。
   - `as_outbox` 里还没认领的行（`waiting`、`ready`）的 payload 同样换：`turn_ended` 的 `inputs`、`inferred`、`unattributed`，`start_failed` 的 `failed`，`ended` 的 `lastEnd`，`input_failed`、`input_unknown` 的 `input`，`waiting`、`recovery_failed` 的 `inputs`。已认领的不动。
2. **搬进副本**（步骤 11）：
   - 建上表的六张新表。
   - `INSERT INTO as_replica_sessions SELECT … FROM as_sessions`、`as_replica_items` 同理，列全部列出；每条会话在 `as_replica_sync` 里一行，`origin = 'legacy'`，归属的三列从旧会话行抄。
   - 按问题 10 把没结束的旧会话改成已结束，所有旧会话 `dead = 1`。
   - `sqlite_sequence` 里 `as_replica_outbox` 的值抬到旧 `as_outbox` 的最大编号（问题 10）。
   - CHECK 表核对两张副本表的行数和旧表相同，对不上整个撤销。
   - 删 `as_sessions`、`as_items`、`as_events`、`as_outbox`，语句开头写 `-- vibench:removes-rows as_sessions, as_items, as_events, as_outbox`。

### 接口变动

**会话包向上的接口**（`packages/sessions/src/sessions.ts`；Server 上的代理和设备上的包实现同一个）

```ts
/** 使用者用的那一半：Coordinator 的 host、Server 的各处只依赖它。 */
export interface SessionsApi {
  open(tx: Tx, options: OpenOptions): string;                 // options 多了 id?（代理给）、credential?（代理给）
  send(tx: Tx, sessionId: string, text: string,
       options?: { origin?: string; inputId?: string }): string;   // 返回输入 ID；同一个 inputId 第二次来不再插入
  interrupt(tx: Tx, sessionId: string): InterruptResult;      // 代理按副本加排着的输入算（D27）
  stop(tx: Tx, sessionId: string): void;
  get, currentTurn, blocked, deviceBlocked, runningCount, items, item, describe, owns   // 签名不变
  input(sessionId: string, inputId: string, tx?: Tx): InputState | undefined;
  onEvent(owner: string, fn): () => void;                     // 设备侧的同步用 '*'
  consume(tx: Tx, id: number): boolean;
  onChange(fn): () => void;
  credentialOf(sessionId: string): string;                    // 只在有密钥的一边能用（Server）
  verifyCredential(credential: string): string | undefined;
  recoverAfterRestart(): void; tick(now?: Date): void; close(): void;
}

export interface InputState {
  inputId: string;
  /** 时间线上的 item 编号；设备还没生成时是 null（只有代理会给 null）。 */
  item: number | null;
  delivery; sentAt; turn; inferred; unattributed; origin;     // 不变
}
```

- 事件里引用输入的字段全部从 `number` 换成 `string`（输入 ID）：`StartFailedEvent.failed`、`TurnEndedEvent.inputs`、`inferred`、`unattributed`、`InputFailedEvent.input`、`InputUnknownEvent.input`、`WaitingEvent.inputs`、`RecoveryFailedEvent.inputs`、`LastEnd` 的四个数组、`RecoveryFailure.inputs`。其余字段不变。
- 向下的那一半（`handleEvent`、`handleInvalidEvent`、`reconcile`、`deviceReady`，加上只给设备侧同步用的 `adoptWait(tx, sessionId, { since, waitSeq })`）留在设备上的包里；`Sessions = SessionsApi & 向下的那一半`。Coordinator 包的 host 类型从 `Sessions` 换成 `SessionsApi`。
- 附件与 Artifact 给接口加的 `statFile`、`readFile`、`deliverFiles` 属于 `SessionsApi`：代理直接经网关发 `fs.stat`、`fs.readBytes`、`attachment.*`，和它们现在经 `SessionRunner` 做的是同一件事（见「开工前要核对」）。

**`SessionsHost` 的变化**（`src/host.ts`）

| 成员 | 变化 |
|---|---|
| `secret` | 变成可选（设备上不给）。另加 `mcpCredential?(sessionId): string \| undefined`：有就用它的值，没有才用 `secret` 现算 |
| `serverReachable?(): boolean` | 新增，缺省当作真（D18） |
| `claudeApiReady?(sessionId): boolean` | 新增，缺省当作真（D19）。只在 `lane.ts` 的 `start` 里问。返回假时 host 自己负责去要，要到了叫醒这条会话 |
| `resolveClaudeApi` | 多一个参数 `sessionId`：设备的 host 按它从内存里的表取走；Server 上现有的实现不用它 |
| `recordQuota` | 事件那个参数收窄成 `{ sessionId, seq, ts }` |
| `autoResume`、`idleTimeoutMs` | 从值改成函数（`() => boolean`、`() => number`）：设备上读 welcome 给的最新值；还没连上过时 `idleTimeoutMs` 当 0（不释放，这时也没有在跑的会话），`autoResume` 用不到（D18 的门排在它前面） |
| `replayGraceMs` | 设备上给 0：进程和包同生共死，没有补发可等 |
| 其余 | 不变。`runner.online()` 在设备上恒真（D2） |

**新模块**

- `packages/sessions/src/remote/`：`createSessionsProxy(host)`，实现 `SessionsApi`。host：`db`、`now`、`newId`、`newUuid`、`secret`、`link`（`online(deviceId)`、`command(deviceId, name, payload, timeoutMs?)`、`send(deviceId, frame)`）、`claudeBlocked`、`recordQuota`、`credentialBalance`、`resolveClaudeApi`、`offlineGraceMs`、`log`。另有给网关的入口：`onHello(deviceId, hello)`（返回 welcome 里的 `sync`）、`onReady(deviceId)`、`onFrame(deviceId, frame)`、`onDisconnect(deviceId)`。
- `packages/sessions/src/device/`：`markBoot(db)`：开库后记启动标记（问题 3），Dispatcher 在迁移之后、建会话包之前调；`createDeviceSync({ sessions, db, link, log })`：连上时的对账、推副本、推事件、收确认、执行四条命令（带 `as_applied` 的去重）、向 Server 要 Claude API 凭证、7 天和 30 天清理；`attachLocal(sessions, deviceId, …)`：本地设备的入口（替包拼 hello、调 `reconcile`、`recoverAfterRestart`、`deviceReady`，第 3 期 Q7 #2）；`DEVICE_MIGRATIONS`：设备库的迁移（生成的模块，SQL 是字符串）。这两个目录照包的边界测试（`test/boundaries.test.ts`）只引用包内文件、协议和 drizzle 的查询部分：不开库、不碰文件、不引用 `node:` 模块，库和链路都由 host 给。
- `packages/sessions/src/testing.ts`（`@vibench/sessions/testing`）加一个「假设备」：真的设备侧同步加会话包加替身 runner，接在调用方给的库和内存里的链路上，链路可以断、可以丢答复。代理的对照测试和 Server 的测试共用它。
- `apps/dispatcher/src/session-store.ts`：`openDeviceStore(path)`：用 `bun:sqlite` 开库、设 WAL 和 `synchronous = FULL`、迁移前备份、执行 `DEVICE_MIGRATIONS`、核对触发器、损坏时挪开（D22）。
- `apps/dispatcher/src/local-runner.ts`：`SessionRunner` 的本地实现（第 3 期的底稿加 `as_runs`、`sessionEnvironment`、附件与文件的几个方法）。

**协议**（先改 `packages/protocol/fixtures/`，再改 zod，再 `pnpm gen:schema`）

`PROTOCOL_VERSION` 加两次（D26）：步骤 3 下面这些定义进协议时一次（现在是 25，附件与 Artifact 没有改它）；步骤 7 Dispatcher 开始真的执行 `sessions.*` 时再一次。两次之间的 Dispatcher 在 hello 里报 `sessionsStore: { state: 'unavailable', reason: 'not_implemented' }`，对四条命令回 `capability_unavailable`。

命令（Server → 设备，各有答复）：

| 命令 | payload | 答复 | 示例消息 |
|---|---|---|---|
| `sessions.open` | `sessionId`、`options`（`OpenOptions` 的线上形状：`owner`、`deviceId`、`cwd`、`agent`、`provider?`、`claudeCredentialUserId?`、`model?`、`effort?`、`launch?`、`observeGit?`、`autoInput?`）、`credential`、`stop?`（开了就停，问题 1）、`wait?`（`{ since, waitSeq }`，等待的交接） | `{}` | `command.sessions.open.json`、`.router.json`（带 MCP 和系统提示词）、`.stopped.json`、`result.sessions.open.json` |
| `sessions.send` | `sessionId`、`inputId`（UUID）、`text`、`origin?`、`wait?` | `{}` | `command.sessions.send.json`、`.wait.json` |
| `sessions.interrupt` | `sessionId`、`commandId`（UUID，代理生成） | `{ result }` | `command.sessions.interrupt.json`、`result.sessions.interrupt.json` |
| `sessions.stop` | `sessionId`、`commandId`（UUID，代理生成） | `{}` | `command.sessions.stop.json` |

新的错误码：`session_dead`、`session_ended`、`stop_requested`（会话包的 `SessionsError`）、`store_unavailable`。

消息：

| 消息 | 方向 | 内容 |
|---|---|---|
| `sessions.replica` | 设备 → Server | `sessionId`、`base`（这一批接着第几号）、`seq`（这一批推到第几号）、`full?`（整条重推）、`after?`（整条重推时：上一帧最后一个 item 的编号）、`items[]`（`as_items` 的整行）、`last`；`last` 为真时另带 `session`（`as_sessions` 的整行）、`reports[]`（`rev`、`kind`、`payload`）；`full` 且 `last` 时带 `eventId`、`rolledBack?` |
| `sessions.replica.ack` | Server → 设备 | `sessionId`、`seq`、`unknown?`、`stale?`（`{ replicaSeq, seenSeq, eventId }`：`base` 对不上，这一帧没有落库） |
| `sessions.event` | 设备 → Server | `sessionId`、`id`（设备上的 outbox 编号）、`uid`（去重用的随机值）、`owner`、`event`（种类）、`payload`、`at`、`replicaSeq` |
| `sessions.event.ack` | Server → 设备 | `sessionId`、`id`、`unknown?` |
| `sessions.synced` | 设备 → Server | `missing[]`（welcome 里有、设备上没有的会话）。每次连上对完账、积压推完之后发一次，没有积压也发 |
| `sessions.claude_api.request` | 设备 → Server | `requestId`、`sessionId` |
| `sessions.claude_api` | Server → 设备 | `requestId`，成功带 `claudeAuth`（`mode: 'api_key'`、`apiKey`）和 `version`，失败带 `error`（包括核对不过的 `not_allowed`） |

**行在线上的形状**：`items[]`、`session` 是 drizzle 读出来的对象原样序列化：键是驼峰的（`sessionId`、`inputUuid`、`turnInferred`），JSON 列是解析后的值，布尔列是布尔。`packages/protocol` 只定信封：`sessionId`、`base`、`seq`、`full`、`after`、`last`、`eventId`、`rolledBack`、`items[].id`（整数）、`reports[]` 的三个字段；行的其余内容和 `sessions.event` 的 `payload` 用协议包现有的 `jsonObjectSchema`，不在协议包里重抄几十列。逐列的核对在 `packages/sessions` 的 `remote/`（问题 3「设备推上来的内容不直接信」）。示例消息里放真实的行（从会话包的测试设施导出一条），协议包的测试只验信封。

握手：

- `hello` 加 `sessionsStore: { id?, state: 'ready' | 'unavailable', reason? }`（`id` 是 `storeId`，库不可用时没有）和 `sync: [{ sessionId, changeSeq }]`（列哪些会话见问题 3「连上时的对账」）。`sessions`（原始事件那条路的）不变，只列 Issue 的会话和旧日志里残留的。
- `welcome` 加 `sync: [{ sessionId, known, replicaSeq, seenSeq, eventId }]` 和 `sessionsConfig: { serverUrl, idleTimeoutMs, autoResume, declineWords }`。设备拿 `sync` 做什么见问题 3「连上时的对账」。`sessionsConfig` 里的 `declineWords` 设备另存进 `as_meta`，其余放内存。`declineWords` 的结构（`DeclineWords`：Claude 的一句，Codex 的五句）定在协议包里，会话包的适配层直接用这个类型。
- `attachment.stat`、`attachment.write` 的 `issueId` 改名 `scope`，值和磁盘上的目录不变；Server 和会话包里把 `scope` 填进 `issueId` 的那一处映射删掉。

顺序上的约定：同一条会话的 `sessions.replica` 和 `sessions.event` 走同一条连接，Server 按到达的顺序同步处理；处理一帧时抛了异常就以协议错误断开，不确认（和现在处理事件抛异常时不确认是同一类）。

**切换之前 Server 怎么对待这四种上行消息**（步骤 3 到 10 的构建）：步骤 7 之后的 Dispatcher 每次连上都会发 `sessions.synced`。Server 不认它的话，网关会把它当成原始事件处理、按协议错误断开，设备反复重连，Issue 的会话一起受影响（复核 RB3）。所以从步骤 3 起网关就认 `sessions.replica`、`sessions.event`、`sessions.synced`、`sessions.claude_api.request`，交给运行时的一个入口。切换之前这个入口的回答是固定的：`sessions.synced` 收下不处理；`sessions.replica`、`sessions.event` 回带 `unknown: true` 的确认、不落库（这时 welcome 的 `sync` 是空的，设备本来就不会推，这是兜底）；`sessions.claude_api.request` 回 `not_allowed`。步骤 11 把这个入口换成代理的 `onFrame`。

**HTTP 契约**：`system.event` 的 `coordinator_ended` 多一个可选的 `cause: 'system_upgrade'`，Web 多一种显示。`API_VERSION` 加一（现在是 92；步骤 9，`packages/http` 的改动单独提交）。其余接口不变；item 的 `id`、翻页的游标不变。

### 逻辑变动

**`packages/sessions`**

- `input.ts`：`send` 接受 `inputId`，会话里已有这个 `inputUuid` 就直接返回；返回输入 ID。`control.ts`：`open` 接受 `id`，已有就直接返回；`interrupt` 的判定抽成纯函数，代理对副本的行调同一个。
- **D10：事件里的输入换成输入 ID。** 写事件的各处（`ingest.ts`、`end.ts`、`lane.ts`、`recovery.ts`、`reconcile.ts`、`wait.ts`、`control.ts` 的 `stop`、`busy.ts` 的 `endSnapshot`、`attribution.ts` 的返回值）把 `item.id` 换成 `item.inputUuid`。`attribute()` 的返回值现在有两个用处：写进事件，和被 `ingest.ts` 放进 `out.updated`（改了的 item 编号，通知页面用）。拆成两份：给事件的是输入 ID，给 `out.updated` 的仍是 item 编号（复核 RS4）。读事件和比对的三处类型检查不一定报，逐个改：
  - `turn.ts` 的 `releaseWaiting`：把 `input_unknown` 的 payload 强转成 `{ input: number }` 再按 `as_items.id` 查。改成按「会话 ID + 输入 ID」查；不改的话永远查不到，所有等补发的 `input_unknown` 都被作废。
  - `end.ts` 的 `endSession`：`lastEnd.queued.includes(item.id)`。`queued` 换成输入 ID 之后这里要比 `item.inputUuid`；不改的话恒为假，本该留着排队的输入全被标成失败。
  - `reconcile.ts` 的 `recoverAfterRestart`、`lane.ts` 写 `input_unknown`、`input_failed` 的两处：payload 的 `input`。
  - 不换的：`recover.own`、`usage.input` 和读它们的 `ownWords`，仍是包内部的 item 编号，不进事件；事件的去重键（`item:<编号>`）也不换。
- 读路径（`sessionRow`、`toState`、`toInput`、`listItems`、`item`、`currentTurn`、`interruptible`）按表参数化，设备上传自己的表，代理传副本表。`toState` 里设备内存才有的 `replaying` 在代理上恒假。
- **D18 的门。** `gates.ts` 加 `serverHeld(ctx, row)`：这条会话离不开 Server（`launch.mcpServers` 不为空，或 `provider` 是 `api`；不看 `required`，理由见问题 6）而 `host.serverReachable` 为假。`gate`、`reachable` 不变。查它的只有三处：
  - `lane.ts` 的 `start`：`gate` 过了之后查，为真就返回，不记等待（`noteGate` 不看它）。
  - `lane.ts` 送排着的输入之前：为真就不送。排在它前后的停止、释放、打断、拒绝请求照发。
  - `recovery.ts` 的 `consider`：在查 `notReady` 的同一处查，回 `waiting`、不写库。它排在「自动恢复开没开」之前，所以 Server 不在时恢复队列只是等着，不会拿没连上时不知道的配置判成 `auto_resume_off`。`claimInProgress` 把它和 `blockedOf` 一样对待：被它挡住的已认领会话不算「正在启动」，不挡同一台设备上别的会话（第 6 期不靠 Server 的会话要靠这一条）。
  - `idle.ts` 不动：它看的是 `gate`，所以 Server 不在时空闲到点照样释放。
- **D19。** `lane.ts` 的 `start` 在 `serverHeld` 之后、取凭证之前问 `host.claudeApiReady?.(row.id)`，为假就返回；`resolveClaudeApi` 多传会话 ID。别处不问。
- **等待的交接（D15）。** `wait.ts`：`offline` 里多一个可选的 `seq`；`clearOffline` 写 `resumed` 时编号用 `offline.seq ?? row.waitSeq`；`reportOffline` 因为种类变了改报时照旧用 `row.waitSeq + 1`，并去掉 `seq`。新函数 `adoptWait(tx, sessionId, { since, waitSeq })`：不管行上有没有等待、报没报过，都记成「报过 `device_offline`、编号是带来的」，`since` 取两者里早的，`refused` 不动。行上原来报过的等待（比如断线前报的 `claude_halted`）也要盖掉：Coordinator 那边当前的等待已经换成代理报的这一个，设备不接着它往下报，后面的 `resumed` 就对不上号（复核 RS1）。
- `context.ts`：`autoResume`、`idleTimeoutMs` 现在建包时读一次，改成每次用时问 host（设备上的值来自 welcome，会变）。
- `lane.ts`：凭据先取 `host.mcpCredential?.(id)`，没有才用 `secret` 现算。
- `outbox.ts`：`onEvent('*')`；`consume` 提交后接着交下一条。
- `adapters/`：加 `declineResponse(agent, request, reason)`。
- `remote/`、`device/`、`testing.ts` 的假设备：新（上面「新模块」）。

**代理的规则**（`remote/`；送命令、停止、等待、读的规则在问题 1，对账在问题 3）

- `blocked`、`deviceBlocked`：设备不在线是 `device_offline`；Claude 且 `claudeBlocked(deviceId)` 是 `claude_halted`。和现在 `blockedOf` 是同一段判断。
- `tick`：给已经 `synced` 的设备重送到期的命令；给离线超过宽限期、排着 `open` 或 `send` 的会话写 `waiting`；把 `as_replica_outbox` 里最早的事件交给使用者。
- `recoverAfterRestart`：`sent` 的命令改回 `pending`。
- `onHello`：比对 `storeId`（问题 7）；算 welcome 的 `sync`。
- `onFrame`：先核对帧属于这台设备（D28）。`sessions.replica`：不是整条重推而 `base` 对不上游标的，不落库、回 `stale`；其余照问题 3 落库并确认，没落完的一批记 `partial_seq`；带 `rolledBack` 的整条重推落定后核对这条会话的命令。`sessions.event` 照问题 2 落库并确认。`sessions.synced` 处理 `missing`、核对 `done` 而没 `confirmed` 的命令、放开这台设备的命令。`sessions.claude_api.request` 照问题 6 核对后回答。`as_device_stores` 只在 `onHello` 里写。
- `onDisconnect`：丢掉这台设备等着的 Claude API 请求；这台设备回到「还没 `synced`」。
- 余额的观测在落游标的事务里只收下，提交之后才调 host 的 `credentialBalance`。

**设备侧的同步**（`device/`）

- 执行命令：一个事务里先查 `as_applied`，有就回存下的结果；没有就调包、写 `as_applied`。`sessions.open` 另写 `as_secrets`，带 `stop` 的在同一个事务里接着调包的 `stop`；`open`、`send` 带 `wait` 的先调 `adoptWait`。会话包抛的 `SessionsError` 变成答复的错误码：`not_found` 用协议已有的 `session_not_found`，其余三种同名。
- 连上：照问题 3「连上时的对账」的四步做，做完发 `sessions.synced`。对账做完之前 `serverReachable` 为假。
- 推送：见问题 2、3。一条会话一次一批，每批带 `base`；正常的确认推进「已确认到」并清空启动标记。事件等这条会话的副本确认到它的 `replicaSeq` 才发。收到带 `unknown` 的确认：对那条会话调包的 `stop`，标 `detached`。收到带 `stale` 的确认：拿里面的三个数把这条会话照对账的第 2 步再对一次。
- Claude API 凭证：内存里的表（会话 ID → 结果、拿到的时刻），规则见问题 6。
- 断线：清掉「在这次连接上发过」的记录和凭证的表，`serverReachable` 变假，别的不动；会话照常跑。
- 停机：`Dispatcher.shutdown` 在结束进程之后给副本和事件的确认留和现在 `whenAllAcked` 一样长的时间，等不到就退出，下次启动接着推。
- 清理原始事件（7 天，问题 4）和 `as_applied`（30 天）；`as_secrets` 不随它删，只在会话 `dead` 时删（问题 6 的表）。

**`apps/dispatcher`**

- D7（见上表）。
- `session-store.ts`（上面「新模块」）。
- **启动的顺序写死**：`reapHerdrOrphans` → `reapOrphans` → `reapClaudeAuthFiles` → `openDeviceStore`（迁移完立刻调 `markBoot` 记启动标记）→ 建会话包（host：库、`ClaudeGuard`、连接状态、welcome 给的配置、`as_secrets`、`as_reports`）、本地 runner、设备侧同步 → 照 `as_runs` 补 `session.ended` → `attachLocal`（用空的 hello 调 `reconcile`：还开着却没有 `as_runs` 行的会话记成没了；再 `recoverAfterRestart`、`deviceReady`）→ 每秒一次 `tick` → 连接。回收排在最前：恢复起来的进程不会被当成孤儿，刚写的凭证文件不会被 `reapClaudeAuthFiles` 删掉。补 `session.ended` 排在 `recoverAfterRestart` 之前的理由见问题 5。启动标记排在一切别的写入之前：后面补 `session.ended`、`reconcile`、`recoverAfterRestart` 都会写库、把变更序号推高，而对账要用的是它们动手之前的值（复核 RB2）。
- 本地 runner：
  - `start` 里照 `execute` 现在对 `session.start` 的做法，`claudeAuthReapFailed` 为真且这次启动带 API Key 时回 `capability_unavailable`。走本地 runner 的启动不经过 `execute`，不补就绕过了这道检查（`kb/docs/claude-safety.md`）。
  - 给一条会话开 `EventLog` 时从设备库读 `lastSeq`，从下一个号起编（问题 5）。
  - `as_runs`（问题 5）。
  - 交事件、tick、执行命令三个入口接住库抛的异常，照 D22「运行中写库失败」处理。
  - Claude 的暂停检查不受影响：`sdk-driver.ts` 在起进程、发 query、送输入、回答之前各自 `assertAllowed()`；代理的配置也在 driver 里。
- `onInvalid`：现在只认 `frame.payload.claudeAuth.apiKey`。`sessions.claude_api` 的 Key 在帧的顶层，所以两处都认；`kind` 是 `sessions.claude_api` 的帧不管解析成什么样，日志里只记种类和 `requestId`。
- hello 加两段；welcome 的 `sessionsConfig` 存内存；四条 `sessions.*` 命令和三种确认、答复交给设备侧同步。`sessions.*` 命令不过 `guard.assertAllowed()`：包自己的门会挡，命令只是把意图记进库。
- 库不可用时（D22）不建会话包这一套，`sessions.*` 回 `store_unavailable`。
- `commands/attachments.ts`：`issueId` 改名 `scope`。

**`apps/server`**

- `agent-sessions.ts`：`createSessions` 换成 `createSessionsProxy`，`runnerOf` 删掉，`link` 接网关；`recordQuota`（参数收窄）、`quotaChanged`、`credentialBalance`、`resolveClaudeApi` 交给代理的 host。应急停会话不变。
- `runtime.ts`：`onHello` 把 hello 交给代理，welcome 带上它的 `sync` 和 `sessionsConfig`；`onEvent`、`onInvalidEvent`、`onHello` 三处对 `as_` 开头的原始事件和旧会话一律按 `lastSeq` 确认、不处理（问题 10）；`onReady`、`onDisconnect` 通知代理；网关把 `sessions.*` 的消息交给 `onFrame`；启动时在 `coordinators.recover()` 之前结束带旧会话的 Coordinator（问题 10）。
- `gateway/`：四种新的上行消息从步骤 3 起就认（「接口变动」的「切换之前 Server 怎么对待这四种上行消息」），这一步把它们的入口从固定的兜底换成代理的 `onFrame`。带 Key 的 `sessions.claude_api` 在真正写出去之前断言这条连接 `protectedClaudeApi` 为真（和现在发 `session.start` 之前的检查同一处、同一个条件）；不是就不发、记一条安全警告，改回一个不带 Key 的失败。这种帧不进日志。
- `http/mcp.ts`：不改（D23）。
- `coordinator-views.ts`：不再直接读 `asSessions`。
- `cli/session-inspect.ts`、`coordinator-inspect.ts`：摘要和 item 读副本表，原生事件读设备库（问题 4）。`cli/sessions-real.ts`：它本来就是「这个 Server 的运行时加一个真的 Dispatcher」，切换后自然走代理；另加一个场景 `resend`（「测试与验证」C4）。
- 附件：调 `attachment.*` 的地方参数名跟着改。

**`packages/coordinator`**：D10 的类型和列；`end` 接受一个可选的原因写进 `coordinator_ended` 的内容；host 的类型换成 `SessionsApi`。别的不改。

**`apps/web`**：`coordinator_ended` 带 `cause: 'system_upgrade'` 时的那一句。

### 开工前要核对

附件与 Artifact 已经合入（`3afe39ac`，2026-12-08）。下面前四项写这份 spec 时对着合入后的代码看过，开工时再确认一遍没有变；后面几项要开工时现查。有出入先改这份 spec。

**2026-12-09 步骤 0 核对过**（代码是 `d511a60c`，记录在 rl-p5-s0（私有归档 2026-12-09-rl-p5-s0.md））：第 1、2、3、5 项和写的一样；其余各项的结果写在每项后面的「核对」里。开工的步骤不用再查一遍。

1. **版本**：`PROTOCOL_VERSION` 是 25（附件与 Artifact 没有改协议），`API_VERSION` 是 92。这一期协议加到 27（步骤 3、7 各一次），API 加到 93（步骤 9）；示例消息的文件名、协议文档的节名用实际的号。
2. **文件的三个函数**：`statFile`、`readFile`、`deliverFiles` 在 `packages/sessions/src/files.ts`，只依赖一个窄的 `DeviceFileRunner`，不碰库（设计审阅 I4）。代理直接复用它们，`DeviceFileRunner` 接在网关上；这三个方法归 `SessionsApi`。
3. **`SessionRunner` 的文件方法**参数用的是 `scope`（`src/runner.ts`）。本地 runner 也要实现它们，直接调 Dispatcher 的 `fsStat`、`fsReadBytes`、`attachmentStat`、`attachmentWrite`；设备上没有人调，但接口要求有。
4. **`scope` → `issueId` 的映射**只在 `apps/server/src/domain/agent-sessions.ts` 的 `runnerOf` 里（`attachment.stat`、`attachment.write` 两处）。步骤 3 改名时删掉；步骤 11 删 `runnerOf` 时，把文件命令的那一小段留成接在网关上的 `DeviceFileRunner`。核对：映射仍只有这一处。另外 Issue 的附件投递 `apps/server/src/domain/attachment-delivery.ts` 直接带着 `issueId` 调这两条命令（不经映射），假 Dispatcher `apps/server/test/support/fake-dispatcher.ts` 也认它们，步骤 3 改名时一起改。
5. **工具调用的时限**：claude 的 MCP 调用默认 60 秒超时，`submit_artifact` 最多等 30 秒（`私有归档·2026-12-08-rl-att-mcp.md`）。这一期不往工具调用的路上加等待（D23），所以没有要对的表；以后谁要加，先看这两个数。
6. **附件与 Artifact 新加的 `crd_` 表或列**有没有引用 item 编号或输入的：有就一起按 D10 换。核对：没有。新表 `crd_attachments`、`crd_artifacts`、`crd_reply_files` 和 `crd_entries` 的新列 `held`、`held_detail`、`files_checked_at` 只引用 Thread 条目的 `seq`、文件 ID、会话 ID 和回合号。
7. **Coordinator 包里用会话包的调用点**：重跑一遍 `grep -n "sessions\.\|workerSessions(" packages/coordinator/src`，对着问题 3 的表补上附件与 Artifact 新加的。核对：读会话状态的调用点没有新增；新增的只有三个文件函数，已补进表里。D10 要改类型的地方，问题 1 点名的之外还有 `control/router.ts` 的两处类型、`control/delivery.ts` 的 `setAttemptInput` 调用、`tools/work-tools.ts` 传 `inputDelivered` 的一处，类型检查会指出来。
8. **子设备的系统**：node 的 macOS 版本和系统 SQLite 版本（`ssh node.ts sw_vers`、`sqlite3 --version`，只读）。比 26.7.1 旧就在那台机器上先用 Bun 开一个 WAL 库试一次（第 3 期 Q1 的脚本）。核对：node 是 macOS 27.0.1（26A434，arm64），系统 SQLite 3.54.0，都比本机（26.7.1、3.51.0）新，不用试。
9. **子设备上的 `vibench` 带不带读设备库的入口**（问题 4 的排查要在那台机器上读原生事件）。不带就在步骤 12 里补一个 `vibench` 的子命令，或者写明用 `sqlite3` 只读查。核对：不带。node 上的 `vibench` 是 0.24.0，连 `__server-cli` 都没有；现在代码里的 `__server-cli`（`apps/cli/src/entries.ts` 的 `SERVER_SCRIPTS`）也没有 `session-inspect`、`coordinator-inspect`。两种做法选哪种在步骤 12 之前定。
10. **live 和 dev 上当时有几个 Coordinator、几个开着**（只读查 `crd_coordinators`）：决定步骤 11、12 的演练用哪份库。核对：live 0 个 Coordinator，`as_sessions`、`as_items` 都是空的。dev 1 个开着的 Coordinator，7 条 `as_sessions`（都已结束、没死）、401 条 item、2185 条原生事件，outbox 43 条全部已认领，库停在迁移 76（比代码少一条 `coordinator_files`，dev 的 Server 下次启动时执行）。演练用 dev 库的拷贝；它没有未认领的 outbox 事件，第一次迁移里「改未认领事件的 payload」那一段只能靠回填测试。
11. **验收标准 2 的基线**：在改前的代码上（rl-router-retry 已合入，`9e2fcb4c` 之后；`pnpm stack`、Sonnet）各跑一次「两个 Worker 在做、Router 在等时重启 Dispatcher」和「Router 正在处理一批时重启 Dispatcher」（后一种会自动重试一次、换一条 Router 会话），把 Thread 的条目和各会话的状态导出来，留给步骤 12 逐条对。核对：量了，结果在 rl-p5-s0（私有归档 2026-12-09-rl-p5-s0.md）「改前基线」。
12. **rl-router-retry 带来的改动**（已合入，`9e2fcb4c`）：它的生产代码（`packages/coordinator/src/control/delivery.ts`、`kick.ts`）没有新加引用输入的地方，重跑第 7 项的 grep 时再确认一次；它新加的测试 `packages/coordinator/test/retry.test.ts` 列进步骤 2 的 D10 清单。核对：生产代码仍没有新的引用。`retry.test.ts` 自己不写 item 编号；写死编号或编号类型的是 `packages/coordinator/test/` 的 `schema.test.ts`、`events.test.ts`、`loop.test.ts`、`first-ui-core.test.ts`、`support/scripted-router.ts`，`apps/server/test/` 的 `coordinator-flow.test.ts`、`coordinator-host.test.ts`；另外 `apps/server/src/cli/sessions-real.ts` 拿 item 编号调 `input()`，步骤 2 一起改。

### 升级和回滚

**版本**：协议加两次（步骤 3、7，D26），API 加一次（步骤 9）。Server、Dispatcher、`vibench` 在安装包里是一起发的，主设备上不会出现新旧混跑。

**发布的节奏**：各步合入时 master 都可以发布，但不要求每步都发。推荐在步骤 7 合入后发布一次：设备库在 live 和 node 两台真实机器上建成，是切换之前唯一拿得到的实机证据，代价是一次普通发布（子设备因为协议变了自动升级）。步骤 3 没有单独发的理由。步骤 11 合入后不立刻发，等步骤 12 的走查和演练做完一起发。

**升级的顺序**（`vibench upgrade` 现有的事务，不改）：停 Dispatcher（会话全部结束）→ 停 Server → 快照 → 换版本 → 起 Server（执行迁移，结束带旧会话的 Coordinator）→ 起 Dispatcher（建设备库，读回旧的事件日志，连接）。

| 情形 | 发生什么 |
|---|---|
| live 上的旧库 | 两次迁移（上面「数据变动」）。0 个 Coordinator 时两张副本表是空的或只有试用留下的几条；`as_events`、`as_outbox` 删表。旧的原生事件只在升级快照里：快照默认留 5 份，轮换掉之后就没有了，要长期留的在升级后按 `kb/docs/deployment.md`「备份归档到 备份盘」归档那一份 |
| 开着的 Coordinator | 被结束，Thread 写明，可重开（问题 10）。Issue 的会话照现在的发布：结束后由 Server 恢复 |
| 子设备 node（现在 0.32.3，协议 25） | 协议不一致，照现有的自动升级：下载主机上的新 Dispatcher、替换、由 launchd 重启。新 Dispatcher 第一次建设备库；建不了就按 D22 不带会话包运行，Issue 的会话不受影响。node 上的 `vibench` 不随自动升级更新，照 `kb/docs/multi-device.md` 手动补装 |
| 只发到步骤 3 到 6 的某个构建 | 协议是 26。Dispatcher 认识新消息、不执行，hello 报 `not_implemented`；Server 不发 `sessions.*`，对四种上行消息照固定的兜底回答。`<attachment_root>` 下已有的目录不动 |
| 发步骤 7 到 10 的构建 | 协议是 27，子设备再自动升级一次。每台设备建一个空的设备库，每次连上发一条 `sessions.synced`，Server 收下不处理；Server 还不发 `sessions.*`：这是子设备开库的第一次实测 |
| 发步骤 11 之后的构建 | 协议仍是 27（步骤 11 不改设备侧；改了就照 D26 再加）。Server 第二次迁移，开始用 `sessions.*` |

**回滚**（`vibench rollback`，回到上一个版本）：

- **Server 的库**：新版本迁移过，所以恢复升级前的快照（现有行为）：快照之后新开的 Coordinator 和它们的会话在 Server 上没有了。
- **设备库**：留在原地，不删。
  - 上一个版本是第 5 期之前的：它不认识这个文件，完全不碰。
  - 上一个版本是步骤 7 到 10 的构建（带会话包，Server 还没切换）：那个 Dispatcher 会打开同一个设备库。它的 Server 在 welcome 里给的是 `sync: []`，照「设备只恢复 Server 认了的会话」，库里切换之后留下的会话一条都不恢复：没结束的被停掉，全部标 `detached`。**所以先被旧 Dispatcher 打开的那条会话，是在回滚的那一刻被停掉并标成结束的**（步骤 12 的演练实测：日志 `the server does not know a session: stopped and detached`，设备库里它是 `ended`/`lost`、`as_runs` 空、机器上没有它的 claude 进程）。
  - 上一个版本的迁移数比库里的少：按 D22 当作不可用，不动它。
- **以后再升级上来**：Server 的库是快照加迁移，不认识回滚前那段时间的会话。设备在 hello 里报的（没结束、在恢复队列里的）得到 `known: false`，被停掉并标 `detached`；已经结束、全部确认过的本来就不动。**按上面「旧 Dispatcher 先打开」的顺序回滚的话，那条会话回滚时已经结束并标了 `detached`，再升级上来没有要对的事项（`missing: 0`），没有恢复、没有进程，`known: false` 这条路径走不到**（步骤 12 的演练实测）；它只有自动测试覆盖（`packages/sessions/test/device-sync.test.ts`、`proxy-rules.test.ts`）。要真实看到 `known: false`，得让设备库里的会话保持没结束又不被旧 Dispatcher 碰到（比如只回滚 Server 的库、Dispatcher 保持新版本），这和这里写的回滚顺序不同，演练没有做。
- **快照里有、设备上走得更远的会话**（第 5 期之后的两个版本之间回滚）：Server 的 `replicaSeq`、`eventId` 比设备的小，照连上时的对账整条重推副本、把 Server 漏掉的事件重推一遍，Coordinator 从快照的状态接着处理。
  - **例外（已知的限制）**：快照里这条会话已经结束、没排着命令，而设备上它在快照之后又跑了一轮、再次结束，改动和事件都被回滚前的 Server 确认过（比如升级前空闲释放了的 Worker，升级后又派了一轮做完，再回滚）。这时两边的 hello、welcome 都不列它，连上时不补推。副本停在快照里那次结束的样子，读成已结束，和设备上的状态一致；差的是快照之后那一轮的 item 和事件。下次这条会话再有改动（再给它发消息）时，设备推的那一批 `base` 对不上，Server 回 `stale`，设备照游标整条重推（不带 `rolledBack`）、事件从 E 之后重推，那一轮的 item 和事件那时一起补上（审阅 rl-p5-s8-rev「已知的限制」第 2 条）。
- **旧的事件日志**：不受影响（`as_` 会话在第 5 期不写它）。
- **子设备**：主机回滚后协议不一致的话，node 照同一套自动升级换回主机现在的版本（下载的是主机装的那一份）。协议相同的话（步骤 11 回到步骤 7 到 10 的构建）node 的 Dispatcher 不换，同样因为 `sync: []` 什么都不恢复。
- **迁移失败**：Server 的迁移照现有的三层保护整个撤销、Server 不启动，`vibench upgrade` 自动退回。设备库的迁移在一个事务里，失败就撤销、库不动、按 D22 运行。

**演练**（步骤 12 做）：

- 拿 dev 库的拷贝（有 Coordinator）跑两次迁移，对比迁移前后每条会话的 `items` 逐条相同。
- 在 `pnpm stack` 上走一遍「旧版本开着一个 Coordinator → 升级 → 被结束 → 重开 → Router 接着工作」。
- 回滚到切换前的构建（Server 的库换回快照、程序换回步骤 10 的提交）：设备库里的会话都被停掉、不恢复。再升级上来：它们得到 `known: false`，不恢复。
- Server 的库单独回到几分钟前的拷贝（`stack server kill`、换库、`start`），设备不动：漏掉的事件被补上，Thread 接着走，没有重复的条目。

### 第 3 期 Q7 的清单：独立的 Coordinator 没有被堵死

逐项对第 3 期的清单（私有归档 2026-12-07-rl-p3-sessions.md）（Q7 节）。独立的 Coordinator 直接用设备上的那个会话包，不经代理。

| # | 东西 | 这一期之后 |
|---|---|---|
| 1 | `SessionRunner` | 正式的本地 runner 在 `apps/dispatcher/src/local-runner.ts`，D7 已修。更近了 |
| 2 | 设备连上时的 `reconcile`、`deviceReady` | `attachLocal` 在会话包里，不在 Server。更近了 |
| 3 | `sessionEnvironment` | 搬进本地 runner |
| 4 | `SessionPlace` | 本地 runner 的参数，由 Dispatcher 的配置给 |
| 5 | 构造 `SdkDriver` 的 9 个位置参数 | 没动；本地 runner 收的是造好的 `DriverRegistry`。不更远 |
| 6 | MCP 凭据的 `secret` | `secret` 仍然可用：独立运行时自己存一把密钥，照现在的算法算。不更远 |
| 7 | `serverUrl` | 仍是 host 的函数；独立运行时恒为本机。不更远 |
| 8 | `claudeBlocked` | 设备上直接看 `ClaudeGuard`，正是清单要的 |
| 9 | `recordQuota` | 仍是 host 的函数；设备上的实现写 `as_reports`，独立运行时可以换成自己存。不更远 |
| 10 | 拒绝请求的格式 | 格式进了会话包的适配层，文字是 host 给的一张表（D21）。更近了 |
| 11 | `routerDir` 等目录、Claude 运行方式 | 没动（在 Server 的 `coordinators.ts`） |
| 12 | MCP 路由 | 没动，仍在 `apps/server/src/http/mcp.ts`。不更远 |
| 13 | 建表 | 会话包有了自己的迁移（`packages/sessions/drizzle/`）。Coordinator 包的表仍由 Server 的迁移建 |

Coordinator 包现在依赖的是 `SessionsApi`，代理和包都实现它，所以 Coordinator 接哪一个都行。

### 不堵第 6 期的路

- **历史会话搬进副本表、编号不变**：副本的主键是「会话 ID + 编号」，不要求编号从哪里起。
- **恢复时按需下发到设备**：`sessions.open` 以后可以多带「从哪条 Agent 会话恢复、item 编号和事件 `seq` 从几起」；设备上把 `sqlite_sequence` 里 `as_items` 的值抬到不小于起点即可，编号仍是会话内递增。这一期不做，不占位。
- **要补的命令**（plan mode、提问和权限请求、压缩、停后台任务）：都是 `sessions.*` 这一族里再加命令，幂等靠同一张 `as_applied`。
- **结果不明的输入**：`input_unknown` 这一期已经原样过网络。
- **不靠 Server 的会话不等 Server 就恢复**：D18 的门只对「离不开 Server 的会话」查，条件写在会话的行上（`provider`、`launch.mcpServers`），第 6 期的 Issue 会话不满足条件就不等。
- **还没送到设备的输入显示在时间线上**：在 `as_commands` 上做（问题 3 末尾），这一期不做。
- **`project.*` 改名 `repo.*`、删原始事件那条路**：第 6 期，和这一期的新消息不相干。
- **welcome 给的配置里，`serverUrl`、`idleTimeoutMs`、`autoResume` 只在内存里**：不靠 Server 的会话在没连上过时拿不到。第 6 期把它们存进 `as_meta`；`lane.ts` 里「没有 `serverUrl` 就启动失败」改成只对带 MCP 的会话判。`declineWords` 这一期已经存进 `as_meta`（键 `decline_words`）：拒绝请求可能先于这次运行的第一条 welcome 到（审阅 rl-p5-s6-rev S5）。
- **「设备只恢复 Server 认了的会话」**（D25）靠的是 welcome。不等 Server 的会话在没连上时没有 welcome 可对，第 6 期要定：先恢复、连上后发现 Server 不认识再停，还是记住上一次 welcome 认过哪些。
- **启动标记**（D25）：`markBoot` 每次开库对 `as_sync` 做一次全表更新。这一期只有几十到几百行；第 6 期 Issue 的会话进来之后量一次。
- **`quick_check` 的耗时**：每次启动都做。这一期设备库只有几十 MB；第 6 期到几百 MB 时要几秒，到时候量一次再定要不要改成只在上次没有正常关库时做。
- **协议版本的规则**（D26）到第 6 期影响的是每天在用的 Issue 会话，规则写进 `packages/sessions/AGENTS.md` 和 `apps/dispatcher/AGENTS.md`。

### 实施步骤

十四步（0 到 13）。分工照总 plan「协调的约定」（用户 2026-12-08 定）：「核心实现」的步骤用 Claude 默认模型；「照 spec」的由协调者看难度，简单的用 Sonnet；验证和真实走查用 Sonnet；每步做完由 Neon 审，不另派 Fable 独立审（阻断标准见协调的 brief）。每步合入时 master 可以发布：步骤 1 到 10 要么不改行为，要么新代码还没有人调用；行为在步骤 11 一次切过去。

| 步 | 做什么 | 类型 | 依赖 | 能否并行 | 冻结窗口 |
|---|---|---|---|---|---|
| 0 | 开工前要核对的十二项（含验收标准 2 的基线）；有出入先改 spec | 照 spec | — | — | 无 |
| 1 | D7：`SessionManager` 的启动竞态 | 照 spec | 0 | 和 2、3 并行 | 无 |
| 2 | 输入的键换成输入 ID（D10）；读路径按表参数化；拆出 `SessionsApi`；把后面几步都要碰的共用文件一次定型（`schema.ts` 导出列的工厂，`sessions.ts`、`index.ts`、`testing.ts` 留好 `remote/`、`device/` 的接入口）；Coordinator 包；Server 的第一次迁移 | 核心实现 | 0 | 和 1、3 并行 | `packages/sessions`、`packages/coordinator` 在这一步期间不合别的改动 |
| 3 | 协议：示例消息、zod（含 `DeclineWords`）、`PROTOCOL_VERSION` 第一次加一、`gen:schema`、协议文档；`issueId` 改名 `scope`（Server 和 Dispatcher 两边）；Server 的网关认四种新的上行消息、照固定的兜底回答；welcome 的 `sessionsConfig` 填真实的值 | 照 spec | 0 | 和 1、2 并行 | `packages/protocol` 单独一个提交，和两边调用方的提交一起合入（只合它一个时 `pnpm typecheck` 是红的） |
| 4 | 拒绝请求的格式挪进会话包的适配层（D21），文字的类型用步骤 3 定下的 `DeclineWords` | 照 spec | 2、3 | 和 5 并行（只动 `adapters/` 和 `apps/server/src/agents/`） | 无 |
| 5 | 设备库的表、触发器（含事件的 `uid`）、迁移（`DEVICE_MIGRATIONS`）、`markBoot`；包里的规则改动：`serverHeld`、`claudeApiReady`、`mcpCredential`、`adoptWait`、host 的两个值改成函数、`onEvent('*')`、`consume` 后续交 | 核心实现 | 2 | 和 3、4 并行 | `packages/sessions` 除 `adapters/` 之外 |
| 6 | 设备侧的同步 `device/`：执行命令、连上时的对账、推副本和事件、Claude API 凭证的表、清理；`testing.ts` 的假设备 | 核心实现 | 3、5 | 和 9 并行 | `packages/sessions/src/device/` |
| 7 | Dispatcher：`openDeviceStore`、本地 runner、`as_runs`、两个 `SessionManager` 并列、启动的顺序、host 接线、设备侧同步接到连接上、hello 和 welcome 的新段、`onInvalid`、D22；`PROTOCOL_VERSION` 第二次加一（这一步的最后一个提交，见下）。这时 Server 还不发 `sessions.*`，设备库是空的 | 核心实现 | 1、3、4、6 | 和 8、9、10 并行；加版本的提交最后合入 | `apps/dispatcher`；加版本的提交另加 `packages/protocol`（单独一个提交） |
| 8 | 会话的代理 `remote/`：副本、命令、事件三组表的定义，问题 1、2、3 的全部规则，代理自己的事件；对照测试和带故障的 property test | 核心实现 | 3、5、6 | 和 7、9、10 并行 | `packages/sessions/src/remote/` |
| 9 | HTTP 契约的 `cause`（`packages/http` 单独提交）、`API_VERSION`、Coordinator 包 `end` 的原因、Web 的那一句和故事 | 照 spec | 2 | 和 3 到 8、10 并行 | 无 |
| 10 | Server 测试用的假 Dispatcher 学会 `sessions.*`（内嵌步骤 6 的假设备）；测试里往 `as_` 会话塞事件的写法收进假 Dispatcher 的一个入口 | 照 spec | 6 | 和 7、8、9 并行 | `apps/server/test/` 的假 Dispatcher |
| 11 | 切换：Server 接上代理、第二次迁移、结束带旧会话的 Coordinator、`as_` 原始事件直接确认、网关的出口检查、删 `runnerOf`、`coordinator-views.ts` | 核心实现 | 7、8、9、10 | 否 | **是**：`packages/sessions`、`packages/protocol`、`packages/coordinator`、`apps/dispatcher`、`apps/server` 的会话和 Coordinator 部分，从这一步开工到步骤 12 做完不合别的改动 |
| 12 | 切换后的验证：两个 inspect 命令、`sessions-real.ts`、真实走查 C1 到 C7、升级和回滚的演练、文档、`pnpm test:all`。一个会话做不完就拆成 12a、12b（见下） | 照 spec | 11 | 否 | 同一个冻结窗口；走查出的问题交回步骤 11 的会话改 |
| 13 | 问题 11 改后再量；删掉用不到的代码；发布、冒烟；收尾的文档和已知问题 | 照 spec | 12 | — | 无 |

**和 rl-router-retry 的关系**。验收标准 2、3 里「Router 正在处理一批时被打断，系统自动重试一次」由另一个任务 rl-router-retry 在 `packages/coordinator` 里实现，已经合入（`9e2fcb4c`，总结 `私有归档·2026-12-08-rl-router-retry.md`），这份 spec 不设计它。和这一期有关的：

- **步骤 2 要带上它**：它的生产代码没有新加引用输入的地方，D10 要改的测试见「开工前要核对」第 12 项。步骤 0 的基线 2026-12-09 量过了。
- **这一期要守住的**：它触发的条件是 `ended`（原因 `lost`）带着已经交出去的输入。启动的顺序（先补 `session.ended` 再做重启后的整理，问题 5）保证被打断的那一批出现在 `ended` 的 `handed` 里，而不是变成 `input_unknown`；「设备上的记录丢了」时代理写的 `ended` 带同样算出来的 `lastEnd`（问题 7）。步骤 7 的启动顺序测试和步骤 8 的例子各守一条。
- **重试本身**：会话丢失时没看到回合结束，所以固定是换一条 Router 会话（`control/delivery.ts` 的 `replace`）：对旧会话 `stop`、`open` 一条新的、`send`，三样都经代理排成普通的命令。旧会话已经记成「设备上的记录丢了」时，`stop` 不写命令（问题 1）。Server 不在时重启 Dispatcher，那条 `ended` 留在设备上，Server 回来后才交到 Coordinator 手里，重试在那之后发生（验收标准 3）。
- 自动重试之后又丢了就停下等用户，是它自己的规则和测试；步骤 11 之后这些测试经假 Dispatcher 走代理，不通过就是这一期的问题。

每步交什么、怎么验：

- **步骤 1**。交付：`session-manager.ts` 加「启动做完」的 promise，`send`、`interrupt`、`answer`、`compact`、`stopTask` 等它。验：`apps/dispatcher/test/session-manager.test.ts` 新增「open 途中排着的输入」「open 途中的 `interrupt`、`answer`」「open 途中被停」「open 失败」四组，同步交付事件；先看它们在不改时失败（第 3 期的 `q3-race.test.ts` 是现成的复现）。合入后：Issue 的会话行为不变（它们的输入本来就在 `started` 之后才来）。
- **步骤 2**。交付：「逻辑变动」里 D10 的各项（含点了名的那几处）、读路径参数化、`SessionsApi`、共用文件定型、第一次迁移。验：
  - 会话包和 Coordinator 包现有的测试全部通过（断言里用 `send` 的返回值的不用改，写死编号的改成输入 ID）。
  - `input_unknown` 的两条路各一个用输入 ID 的例子：等到补发做完仍然不明、放行；补发证明已经送达、作废。会话结束时仍排着的输入不被标成失败。
  - 「同一个 `inputId` 送两次只有一条 item」「同一个 `id` 开两次只有一条会话」的例子加 property test（固定种子：随机的命令序列里随机重复，结果和不重复的相同）。
  - 迁移的回填测试每种事件一条；对 dev 库的拷贝演练。
  - 走 `kb/docs/verification-steps.md` 里 Coordinator 的基本一圈（Router 开 Worker、Worker 做完、Router 收尾）对着真实的 claude 一次。
  - 合入后：行为不变，Server 上仍是原来的跑法。
- **步骤 3**。交付：上面协议一节的全部示例消息（另加 `invalid/` 里每种新消息各一条缺字段的）、zod（`DeclineWords` 定在这里）、JSON Schema、`kb/docs/dispatcher-protocol.md` 新版本的一节；`scope` 改名的两边；Server 的网关认四种新的上行消息，交给运行时的一个入口，入口照「切换之前 Server 怎么对待这四种上行消息」固定回答。握手的新字段是必填的，这一步先填实在的值：Dispatcher 的 hello 报 `sessionsStore: { state: 'unavailable', reason: 'not_implemented' }`、`sync: []`，对四条 `sessions.*` 命令回 `capability_unavailable`；Server 的 welcome 给 `sync: []` 和真实的 `sessionsConfig`（`declineWords` 这一步就由 Server 用 `composeReply` 生成，不等步骤 4）。验：`packages/protocol` 的测试；Server 网关的测试：连上的设备发 `sessions.synced`、`sessions.replica`、`sessions.event`、`sessions.claude_api.request` 各一条，连接不断，后三种得到兜底的回答，库里没有新行；`declineWords` 里的每一句和 `composeReply` 直接给的相同；Server 和 Dispatcher 的附件测试；真实走一次带图片的 Issue 消息（`verification-steps.md` 里附件的那一步）。
- **步骤 4**。交付：`packages/sessions/src/adapters/` 的 `declineResponse`（文字的类型用协议包的 `DeclineWords`），Server 的 `agents/` 只转出，文字从步骤 3 生成 `declineWords` 的同一处取。验：对照测试，两种 Agent、每一种拒绝，新函数拼出来的和现在的逐字相同；Server 现有的拒绝请求的测试通过。合入后：行为不变。
- **步骤 5**。交付：「数据变动」的设备库，「逻辑变动」里 `packages/sessions` 除 D10、`remote/`、`device/` 之外的各项。验：
  - 触发器：对会话包现有的每一份录制回放（11 份）跑完之后，「按 `as_changes` 读出来、覆盖写成的一份拷贝」和设备库里的 `as_sessions`、`as_items` 逐行相同（对照测试，测试里自带一个最简单的覆盖写）；property test：随机在任意一步之后断开、从任意已确认的号重推，最后仍相同。
  - 迁移：空库跑完 `DEVICE_MIGRATIONS` 之后 `sqlite_master` 和测试设施建的逐条相同；生成的模块和 `packages/sessions/drizzle/` 一致；包的边界测试照旧通过。
  - `as_outbox` 的每一行都有 `uid`，互不相同；`markBoot` 只填空着的行，连着开两次库留下的是第一次的值，新建的会话这一列是空的。
  - D18 的门：Server 够不着时，带 MCP 的会话不启动、不记等待、不写事件；排着的输入不送；恢复队列里的不被判成 `auto_resume_off`。`mcpServers` 里 `required` 为假、用订阅登录的会话同样被挡住（普通 Worker 就是这种）：还没连上过时不会因为没有 Server 的地址被记成启动失败。同时：已经请求的停止照样发出，空闲到点照样释放，待拒绝的请求照样拒绝，打断照样发。够得着之后启动、送出。
  - D19：`claudeApiReady` 只在启动前被问到（给在跑的 API 会话送输入、停止，断言 host 没被问）；没要到之前不启动；要到的是失败，照现有的失败路径。
  - `adoptWait`：门开着，写 `resumed`、编号是带来的；Claude 正被暂停，用同一个 `since` 改报 `claude_halted`，解除后一次 `resumed`；设备自己已经报过 `claude_halted` 再接手，照样改报一次，最后的 `resumed` 用改报的编号。
- **步骤 6**。交付：「新模块」的 `device/` 和假设备。验（对着一个照脚本回 welcome 和确认的假 Server）：
  - 命令：四条命令各自重复、乱序重放，库里的结果和只执行一次相同。`open` 带 `stop`：不起进程，一条 `ended`；之后的 `send` 把会话带回来。同一条会话停两次，第二次真的执行。
  - 对账的每一种：两边一致或确认丢了（A ≤ R），只推剩下的、观测不报第二遍；Server 回退（R < A），整条重推并把已认领的事件重推；设备回退（S > B），整条重推带 `rolledBack`，中途断线重连后仍判成回退；**库回退之后先做完启动时的写入（补 `session.ended`、`recoverAfterRestart`）再连上**，仍判成回退，新写的事件带新的 `uid`；有一批只落了前几帧之后设备回退；连上时没列出来的会话后来有改动、`base` 对不上，收到 `stale` 后照第 2 步处理；`known` 为假或没列出，停掉、`detached`、不恢复；带 `unknown` 的确认；`missing`；没有积压也发 `synced`。另外四个例子：整条重推里同一帧内 `ord` 或输入 ID 换了编号，不撞唯一索引；空会话的整条重推（没有 item、没有已认领的事件）；一批副本被 `stale` 拒掉时，后面的事件不发，等这条会话对完、副本确认了才发；正常的确认清空启动标记，之后一次普通的 Server 重启不引起整条重推。
  - Claude API 凭证的表：按会话；取走即删；30 秒、断线、会话不再等启动都删（假时钟）。
  - 清理：假时钟走过 7 天，结束的会话的事件没了，到 30 天才清掉 `as_applied`，`as_secrets` 还在（`dead` 的会话的才删），没结束的都还在；清过之后恢复这条会话照常。
- **步骤 7**。交付：「逻辑变动」的 `apps/dispatcher`；协议版本加一。验：
  - 本地 runner 的对照测试：第 3 期的 11 份录制，经 `FakeRunner` 加 `FakeDevice` 和经本地 runner 各跑一遍，事件、item、输入状态、命令顺序、`ts`（注入时钟）全部一致。
  - 启动的顺序：进程被杀后重启，正在送的输入出现在 `ended` 的 `handed` 里，没有 `input_unknown`；`as_runs` 补出 `lost`，暂停途中被杀补出 `halted`；恢复之后新进程的事件没有被当成重复丢掉（`seq` 接着编）。
  - `openDeviceStore`：新建、迁移（先备份）、损坏挪开（只动三个文件）、迁移数超前、触发器缺失；备份和坏库的权限是 0600。
  - 运行中写库失败：会话包这一半停掉、hello 报不可用，同一个进程里 Issue 的会话照常。
  - 凭证：`claudeAuthReapFailed` 时带 Key 的本地启动回 `capability_unavailable`；一条 Key 在顶层的畸形 `sessions.claude_api` 帧进来，日志里没有 Key。
  - 两个 manager 并列：`shutdownAll`、`haltClaude`、进程监控、`process.end` 对两边的会话都生效。
  - 编译后的二进制起得来、建得了库（「测试通过不等于二进制可用」）。
  - 连上切换之前的 Server（步骤 3 的兜底，真的网关和运行时）：`hello` → `welcome` → `sessions.synced` 走完，连接不断，再发一条 Issue 会话的事件照常确认。
  - 加版本的提交放在最后：`packages/protocol` 单独一个提交（常量、示例消息里的版本号、协议文档的版本节），和 Dispatcher 不再报 `not_implemented` 的那个提交一起合入；合入之前 rebase 到当时的 master 上重跑 `pnpm test --changed`。步骤 8、10 的测试一律引用 `PROTOCOL_VERSION` 常量、不写死数字，所以它们先合后合都不受影响。
  - 合入后可发布（推荐发一次，见「升级和回滚」）：设备上多一个空库；Server 不发 `sessions.*`，行为不变。
- **步骤 8**。交付：「新模块」的 `remote/`、Server 侧的表定义（迁移留到步骤 11）。验，全部在 `packages/sessions` 的测试里：
  - **对照测试（这一期的主测试）**：同一份使用者脚本（开会话、送输入、打断、停，替身 driver 照录制回放）跑两遍：一遍直接对会话包，一遍对「代理 ⇄ 内存里的链路 ⇄ 假设备」。使用者看到的事件序列、每一步之后的 `get`、`items`、`input` 相同（只差「晚一点」：对照时等链路排空）。脚本里要有：连着给同一条会话送两句话后立刻读 `get`（D27）；设备离线时开了又停、再送输入；设备离线超过宽限期后回来，门开着和 Claude 正被暂停各一遍（等待的交接）。
  - **property test（固定种子）**，故障分两组。第一组：断线、丢答复、Server 重启（代理在同一个库上重建）、设备重启（会话包在同一个库上重建）。断言：最终状态和不出故障时相同；每条输入在设备上只有一条 item；使用者没有收到重复的事件；每次事件交给使用者时副本的序号不小于事件带的 `replicaSeq`；按 `after` 翻页读副本，读到的 item 编号始终连续递增、不重。第二组再加：Server 的库回到任意一个更早的提交点、设备库回到任意一个更早的提交点。断言：不抛异常；每条命令都走到终态；设备上之后产生的每条事件都交到使用者手里且只一次；最终副本和设备库逐行相同；没有唯一索引相撞，没有事件被当成重复丢掉。第二组里点名要有的两种（复核 RB2）：设备库回退之后，先在设备上做完启动时的写入再连上；命令的答复已经到了 Server、副本还没到时设备库回退（`send`、`stop`、`open` 各一次）。
  - 问题 1 的三张表逐格一个例子；停止的每一条规则（含：结束带旧会话的 Coordinator 之后 `as_commands` 是空的；结束、重开、再结束之后设备上的进程停了）；没列出的错误码按明确拒绝处理。
  - **凭证**（阻断标准第一条，逐条一个例子）：另一台设备来要这条会话的 Key、要一条不存在的会话的、要一条用订阅的会话的、要一条被记成丢了的，都得到 `not_allowed`、答复里没有 Key、日志有一行；设备把自己推上来的会话行里的 `provider`、`claudeCredentialUserId`、`deviceId` 改掉再要，给不给、给谁的不变；设备推一帧别的设备的会话，按协议错误断开。
  - `storeId` 变了；`missing`（`open` 还排着的不处理，答复过的记成丢了）；对账之后核对命令的每一格（`send` 丢了写 `input_failed`、`stop` 重排、`open` 记成丢了、见到结果的标 `confirmed` 之后不再查）；`base` 对不上的帧不落库、回 `stale`；整条重推按区间替换之后副本和设备库逐行相同，途中每一帧落完都不撞唯一索引；停止时只作废从没送出过的命令；记成「设备上的记录丢了」时 `ended` 的 `handed` 里有正在处理的那一批，副本里还是 `queued` 的输入在 `recovery_failed` 的 `inputs` 里；运行中的会话丢了 `stop`、重启后被补成已结束等恢复，`stop` 被重排；对已经记成丢了的会话调 `stop` 不写命令。
- **步骤 9**。交付：`packages/http` 的 `cause`（单独提交）、`API_VERSION` 加一并照根 `AGENTS.md` 登记指纹、Coordinator 包 `end` 的可选原因、Web 的那一句、故事和 FakeServer。验：Coordinator 包的测试（带原因的 `end` 写进条目的内容）；Web 的故事；`pnpm test:stories`。合入后：行为不变，还没有人传原因。
- **步骤 10**。交付：`apps/server/test/` 的假 Dispatcher 内嵌假设备，会答 `sessions.*`、会推副本和事件；测试里直接往 `as_` 会话塞事件的地方改成调假 Dispatcher 的一个入口（现在把它转成原始事件发出去，步骤 11 之后交给内嵌的会话包）。验：Server 现有的测试全部通过；假 Dispatcher 自己的测试（对它发 `sessions.open`、`sessions.send`，收到副本和事件）。合入后：行为不变。
- **步骤 11**。交付：「逻辑变动」的 `apps/server`（两个 inspect 命令只改到能编译：读副本表；读设备库留到步骤 12），第二次迁移。验：
  - `apps/server/test/` 里用会话包的测试（`agent-sessions.test.ts`、Coordinator 的各组）在假 Dispatcher 走 `sessions.*` 之后全部通过；两份对照测试（`sessions-items-parity`、`sessions-recovery-parity`）直接对会话包跑，表用包的测试设施建。
  - 迁移的回填测试；「带旧会话的 Coordinator 被结束、可重开」，之后 `as_commands` 是空的。
  - 网关：不受保护的连接上带 Key 的 `sessions.claude_api` 发不出去、有安全警告；这种帧不出现在日志里。
  - Coordinator 的基本一圈对着真实的 claude 走一次（`pnpm stack`、Sonnet）。
  - `pnpm test --changed`、`pnpm typecheck`。合入后不立刻发布，等步骤 12。
- **步骤 12**。交付：两个 inspect 命令读设备库的那一半；`sessions-real.ts` 的 `resend` 场景；文档。一个会话做不完就拆成两个：12a 是代码、`sessions-real.ts`、走查和演练，12b 是文档和 `pnpm test:all`，12b 不改代码。验：
  - `sessions-real.ts` 五个场景（`base`、`kill`、`restart`、`agent`、`resend`）对 claude 跑一次（Sonnet；花额度，只跑这一次）。
  - 真实走查 C1 到 C7（下表），升级和回滚的演练（上一节）。
  - `pnpm test:all`、`pnpm typecheck`。
  - 文档（同一个提交）：根 `AGENTS.md` 的模块图和表（由协调者改）、`kb/docs/dispatcher-protocol.md`、`dispatcher-internals.md`（设备库、本地 runner、`as_runs`、启动的顺序）、`server-api.md`「Dispatcher 重启之后」「空闲释放」、`server-internals.md`、`server-cli.md`（两个 inspect 命令）、`claude-safety.md`（凭证按会话要、Server 核对）、`coordinator/foundation/02-modules.md`、`03-sessions.md`、`packages/sessions`、`apps/dispatcher`、`apps/server` 的 `AGENTS.md`（含 D26 的规则、重建表要重建触发器）、`glossary.md`（副本、待送的命令、设备库）、`verification-steps.md`（下表的新步骤）、`reliability-checklist.md`（改会话包的写库路径要跑副本的对照测试）、`deployment.md`（设备库在哪、回滚时怎么办；单独重启 Server 不要停超过约 20 秒）、`multi-device.md`（改 `server_url` 的主机或端口之前先挪设备库）。
- **步骤 13**。交付：`experiments/server-away/` 重跑的结果和改前的对比，写进这份 spec 的问题 11 和会话记录；`kb/known-issues.md` 的条目；发布。验：发布后的冒烟（live 上开一个 Coordinator 走一圈，重启 Server 一次、`vibench service restart dispatcher` 一次），node 自动升级后在线、设备库建成（只读看）。

### 测试与验证

**验收标准各由什么证明**

真实走查都在步骤 12，`pnpm stack`、Sonnet、走代理，写进 `verification-steps.md`。自动恢复 5 分钟内只做一次（`resumed_recently`），所以 C2、C3 每一种都用新开的 Coordinator。

| 标准 | 自动测试 | 真实走查 |
|---|---|---|
| 1 重启 Server，三条会话不中断，内容完整不重复 | 步骤 8 的 property test（Server 重启、不重复、不漏） | **C1**：一个 Router、两个 Worker 在工作时 `stack server kill`、15 秒后 `start`（不超过 20 秒，见问题 11）。其中一个 Worker 的任务安排成在停机期间做完（`sleep 8` 之后直接回复，不调工具），这样有一个回合结束的事件攒在设备上、Server 回来后补交。查：三个 Agent 进程的 pid 没变；Server 副本里的 item 和设备库的 `as_items` 逐条相同（编号、内容），和 claude 的原生记录对得上；Thread 上没有重复的条目，停机期间结束的那个回合有它的 `worker.turn_end`。停机期间调工具失败之后 Agent 怎么接着做，照问题 11 的基线，不算这一条的失败 |
| 2 重启 Dispatcher，三条会话各自接着做 | 步骤 7 的启动顺序和 `as_runs` 测试；会话包现有的恢复测试；rl-router-retry 的测试（Router 自动重试一次、再丢就停），步骤 11 之后它们经假 Dispatcher 走代理 | **C2a**：两个 Worker 在工作、Router 在等，`stack dispatcher restart`。查：两个 Worker 各有新的 `runSeq`，Thread 上有恢复的记录，做完后 Router 收尾；没有人操作。**C2b**：同样的情形 `stack dispatcher kill`（SIGKILL）再 `start`，结果相同（`as_runs` 的补报和孤儿清理）。**C2c**：Router 正在处理一批时 `restart`，不操作：Thread 上先是一条 `router_stopped`（原因 `session_lost`），之后直接是新的 Router 会话的回复，没有另外一条「已自动重试」的条目；这个 batch 有两次尝试（第一次失败、原因 `session_lost`，第二次换了会话、回复了），做过的调用没有重复。自动重试之后再丢一次就停下等用户，只靠自动测试。三种都和步骤 0 的基线逐条对 |
| 3 Server 停着时重启 Dispatcher | 步骤 5 的门的测试（含工具不要求必须连上的 Worker） | **C3a**：C2a 的情形，`server kill` → `dispatcher restart` → 15 秒后查设备库：两个 Worker 在恢复队列里、没有启动失败、没有新进程 → `server start` → Worker 自动恢复并做完，Router 被带回来。**C3b**：C2c 的情形做同样的事：Server 停着时 Router 没有启动、没有记成失败；`server start` 之后这一批被自动重试（换一条新的 Router 会话），接着做完 |
| 4 送输入时断线，只出现一次 | 步骤 8 的 property test（每条输入一条 item）；问题 1 的表 | **C4a**（会话这一层，时机卡得准）：`sessions-real.ts` 的 `resend` 场景。对一条在跑的真实会话送输入，脚本在三个时机各断开一次设备的连接：命令写出去之前、写出去之后答复之前、答复之后副本到之前。重连后查：原生记录里这句话只有一次，设备库里这个输入 ID 只有一条 item，`input()` 是已送达。**C4b**（给 Worker，走产品的入口）：让 Router 连着给一个 Worker 送 5 句话，脚本一看到 Thread 上出现 `message_worker` 的调用就 `stack server kill`、5 秒后 `start`，做 3 轮。查：Thread 上记下的每一次 `message_worker`，在 Worker 的原生记录里恰好一次，状态是已送达。Router 因为工具调用失败自己再调一次的，是另一次调用，各算各的。**C4c**（给 Router）：用户发消息后隔 0、50、200 毫秒杀 Server，共 5 次，查同样三样 |
| 5 打断记成「被打断」 | 会话包现有的打断测试（经对照测试覆盖到代理）；Coordinator 包里「回合结束是被打断时 Thread 记成被打断」的测试 | `sessions-real.ts` 的 `base` 场景：打断一条在跑的真实会话，得到的回合结束是 `interrupted`。产品里没有打断 Coordinator 会话的入口，Thread 那一半只有自动测试 |
| 6 空闲释放、额度、Claude 暂停与解除 | 会话包现有的三组测试经本地 runner 的对照；步骤 7 的 `halted`；步骤 5 的「Server 不在时照样释放」 | **C6**：空闲时限调到 1 分钟，走一次释放再说话；再走一次 Server 停着时到点（`server kill` 后等过时限，查设备上进程没了，`server start` 后状态是已释放）。Claude 暂停与解除：stack 的 Dispatcher 用的是隔离的 HOME（`apps/e2e/src/dispatcher.ts`），在那个目录下放 `.halt.claude` 走一遍，碰不到 dev 和 live。额度到点继续只靠自动测试（真实的额度耗尽造不出来） |
| 7 Issue 的会话不变 | `apps/server`、`apps/dispatcher` 现有的全部测试 | `verification-steps.md` 第 4–9 步和第 18 步 |
| 8 上线前开着的 Coordinator | 第二次迁移的回填测试；「带旧会话的 Coordinator 被结束、可重开」，之后 `as_commands` 是空的 | 升级演练（「升级和回滚」）：升级前后每条会话的 `items` 导出逐条相同，「升级前」取快照那一刻的导出（停 Dispatcher 时旧 Server 还会往 Thread 上写结束的条目）；Thread 末尾是系统升级的那一条；重开后对 Router 说话，它换了新会话并回答 |
| 凭证不外发（协调的阻断标准第一条） | 步骤 8：请求核对的各个例子；步骤 11：网关的出口检查、帧不进日志；步骤 7：`onInvalid`、`claudeAuthReapFailed`；步骤 6：凭证表的时限 | **C7**：stack 配了 Claude API Key 时，开一条用 API 凭证的 Coordinator，重启一次 Dispatcher，Worker 恢复后查 Server 和 Dispatcher 的日志里没有 Key。没配 Key 就记成未验证，不为它去配 |
| 问题 11 | — | 步骤 13：`experiments/server-away/` 重跑（Worker 30 秒 3 次、Router 30 秒 2 次、Worker 120 秒 2 次），和改前的表逐行比 |

**其余**

- 会话包现有的测试和三份对照测试（`apps/server/test/agent-sessions.test.ts`、`sessions-items-parity.test.ts`、`sessions-recovery-parity.test.ts`）继续通过；它们改了什么、为什么，写在步骤 2、10、11。
- 新写的测试先看它失败一次。和时间有关的（宽限期、退避、7 天、30 天、凭证的 30 秒）用假时钟，写法见 `packages/test-kit/AGENTS.md`。
- 改了协议和 Dispatcher，步骤 12 收尾跑 `pnpm test:all`；其余各步 `pnpm test --changed` 加 `pnpm typecheck`。
- 真实走查用 Sonnet、走代理；`sessions-real.ts` 花额度，只在步骤 12 跑一次。

### 风险与待定

- **用户定过的一点**（2026-12-08，接受）：设备离线时发给 Worker 或 Router 的话，在那条会话的时间线里要等设备回来才出现；设备离线时开了又停的会话，它的 `ended` 也要等设备回来。Thread 上照旧立即出现并显示等设备（问题 1、问题 3 末尾）。「时间线末尾显示还没送到设备的输入」留给第 6 期。
- **验收标准 2、3 里 Router 的那一半依赖 rl-router-retry**（另一个任务，在 `packages/coordinator` 里，已合入 `9e2fcb4c`）。这一期只保证它要的那条 `ended` 事件形状不变（「实施步骤」的「和 rl-router-retry 的关系」）；它的测试在步骤 11 之后经假 Dispatcher 走代理，不通过就是这一期的问题。
- **代码总量不会变少，这一期是净增。** 新增的是：命令的待送和重试、outbox 跨网络的交付和确认、可覆盖写的副本、连上时的对账、代理自己的事件、「Server 够不着」的门。收益是去掉靠推断产生的竞态、Server 重启不打扰会话、接新的 Agent 只改设备侧。
- **规则比第一稿多了四组**（连上时的对账、对账之后核对已经答复的命令、等待的交接、停止和排着的命令），都是两边各有一个库之后才有的情形。它们不靠走查，靠步骤 6、8 的例子和带故障的 property test。
- **整机掉电之后**：时间线最后几秒的条目可能消失（已经打开的页面要重新载入才消失），那几秒里送达的输入显示成失败，Server 在那几秒里已经交给 Coordinator 的事件不撤回，那几秒里已经送达并做完的一句话可能在 Thread 上多一条失败的记录（「要用户定的」2、D25）。常开的 Mac mini 上少见；出现时会话照常恢复。
- **D23 留下的窗口**：Server 重启后、设备重连并把副本补齐之前（1 到 30 秒）来的工具调用，会记在停机前的回合号上，`ask_user` 的来源链接可能缺一条。现在也有这个窗口。
- **副本的正确性靠对照测试和触发器，不靠人记得。** 以后给会话包加表，要想它进不进副本；`reliability-checklist.md` 加一项。
- **设备库跟着 `state_dir`，而 `state_dir` 的名字里有 Server 的主机和端口。** 改了 `server_url` 的主机或端口，Dispatcher 会用一个新目录、建一个新库，Server 看到 `storeId` 变了，把这台设备上的会话记成「设备上的记录丢了」。现在这样改只是丢掉没确认的事件。写进 `multi-device.md`：改之前把 `sessions.sqlite*` 挪到新目录。
- **设备库不可用时页面上只看得到「等设备」**，原因在 Dispatcher 和 Server 的日志里。第一版不在设备页上加这一项。
- **Dispatcher 变大之后发布更勤**，每次发布都结束设备上所有的 Agent。「发布时一条正在工作的真实 Claude 会话自己恢复」已在 2026-12-07 的 live 上验过一次（`私有归档·2026-12-07-rl-p4-ship.md`）。
- **子设备上的 Coordinator 会话没有实测过**（Coordinator 总 plan 的 D234）。这一期仍只在主设备上验；子设备只验「升级后在线、建得了库、Issue 的会话照常」。
- **这一期期间会话包、协议、Dispatcher 不接受别的功能改动**；Coordinator 那条线要动设备的功能必须在开工前合入。
- **Codex 的会话只做过录制回放**（Q3 的 3 份），没有在本地 runner 上跑过真实的 codex；等 Codex 额度回来在步骤 12 的 `sessions-real.ts` 里补一次，回不来就记成未验证。
- **处理一帧时抛异常会让连接反复断开重连**（设备每次重推同一帧）。和现在处理原始事件抛异常是同一类问题，没有加毒丸处理；日志里有帧的会话 ID 和序号。

### 第 4 期做出来之后、这一期用得上的

设备上第一次开自己的库、会话包的测试都在 Bun 上跑，下面几条是第 4 期踩出来的：

- Bun 的 `node:sqlite` 在还有预编译语句时，`close()` 推迟到 GC，到那时才删 `-wal`、`-shm`；Server 停掉后这两个文件会留着（KI-146）。关库后别的进程还要开同一个文件的地方，规则见 `apps/server/AGENTS.md`；证据见 `私有归档·2026-12-07-rl-p4-bunrun.md`「新发现的差别」1。设备库用的是 `bun:sqlite`，不是 Bun 的 `node:sqlite`，步骤 7 写「关库后立刻改名」的测试确认它没有这个问题；坏库上不切 `journal_mode`（会抛），关库后直接挪那三个文件（问题 7）。
- Bun 只读打不开没有 `-wal` 的 WAL 库。读法见 `apps/server/src/db/client.ts` 的 `openDatabaseReadOnly`；`--device-db` 用它。
- Bun 编译出的程序默认读运行目录的 `.env`、`bunfig.toml`，`vibench` 和 Dispatcher 的编译都已关掉；新加的编译入口照做。编译后读不到磁盘上的迁移目录：设备库的迁移 SQL 要编进二进制（生成一个模块，测试核对它和 `packages/sessions/drizzle/` 一致）。
- 测试从 `@vibench/test-kit` 引入；Bun 的假时钟冻住所有时钟，写法见 `packages/test-kit/AGENTS.md`。
- `apps/server/src/cli/sessions-real.ts`（对真实 claude、codex）还没在 Bun 上跑过，步骤 12 跑一次。它花额度。

### 现状

- 会话包在 Server 进程里运行。它向下经 `SessionRunner`（`packages/sessions/src/runner.ts`，十一个方法：会话和 git 的七个参数就是协议的 payload，附件与 Artifact 加的四个文件方法用 `scope`）把命令交给网关，实现是 `apps/server/src/domain/agent-sessions.ts` 的 `runnerOf(gateway)`。向上给使用者四个命令（`open`、`send`、`interrupt`、`stop`）和 outbox 里的 11 种事件：`started`、`start_failed`、`turn_ended`、`settled`、`ended`、`input_failed`、`input_unknown`、`waiting`、`resumed`、`recovered`、`recovery_failed`（`src/types.ts`）。使用者在自己的事务里用 `consume(tx, id)` 认领。
- 会话包的表是 `as_sessions`、`as_events`、`as_items`、`as_outbox`（`src/schema.ts`），现在和 Coordinator 的表在 Server 的同一个库里。Coordinator 和会话包共用一个连接、一个事务：工具调用的记录和它排上的输入一起提交（[Coordinator 总 plan](../coordinator/index.md)的 K11；`packages/coordinator/src/host.ts` 里 `db` 的注释）。
- 每条输入有自己的 ID，同一条会话里唯一（`schema.ts` 的 `as_items_input_uuid`），现在由包调 `host.newUuid()` 生成（`src/input.ts`）。
- `send(tx, sessionId, text, options)` 同步返回一个整数（`src/sessions.ts`），是 `as_items` 自增出来的 item 编号。Coordinator 在同一个事务里把它存进 `crd_entries.input_item`（给 Worker 的话）和 `crd_batch_attempts.input_item`（batch 的尝试），之后拿事件里的编号对回来（`workers/events.ts` 的 `inputLinks`、`control/router-harness.ts` 的 `handleCurrent`），并按它读输入的状态（`inputDelivered`）。
- `as_items.id` 和 `as_outbox.id` 都是单列的自增主键。item 写下之后还会被改：`store.ts` 的 `updateItem`，以及 `attribution.ts` 四处、`ingest.ts`、`context.ts` 各一处直接 `tx.update(asItems)`。
- 包外用会话包的地方（不含测试）：Coordinator 包约 20 处（`index.ts`、`events.ts`、`workers/sessions.ts`、`workers/registry.ts`、`control/router-harness.ts`），Server 约 20 处（`runtime.ts`、`domain/agent-sessions.ts`、`coordinators.ts`、`coordinator-views.ts`、`coordinator-push.ts`、`monitor.ts`、`http/mcp.ts`），逐个见问题 3 的表。`coordinator-views.ts` 还直接读了 `asSessions` 表。
- 带着必须连上的 MCP 服务的会话，启动后查一次连上没有，没连上按启动失败（Coordinator 总 plan 的 K28）。Router 和 Worker 的 MCP 服务就是 Server；其中 Router 和顾问 Worker 的是必须连上的，其余 Worker 的不是（`packages/coordinator/src/composer/first-input.ts`）。启动之前还要向 host 问 Server 的地址、取 Claude API 的凭证（`src/lane.ts` 的 `start`），并过「Claude 没被暂停」这道门（`src/gates.ts`）。
- 网关按会话 ID 的前缀分流：`as_` 开头的交给会话包，别的交给旧会话模块（`apps/server/src/runtime.ts` 的 `onEvent`、`onInvalidEvent`、`onHello`）。
- Dispatcher 里，`SessionManager` 把 driver 的事件转成协议事件，`EventLog` 给它们编 seq、落盘、等 Server 确认。每条事件和每次确认各做一次强制落盘，每次约 4 ms。`EventLog` 的落盘还记着每条会话的 pid、是否开着、是否正在被暂停，Dispatcher 重启后靠它补报 `lost` 或 `halted`。Agent 进程另外登记在 `<state_dir>/agent-processes/`，孤儿清理只看这份登记。
- 会话包要 host 给的东西里，有几样现在只有 Server 有（`src/host.ts`）：Server 的地址（`serverUrl`）、Claude 是否被暂停（`claudeBlocked`）、记额度（`recordQuota`）、取 Claude API 的凭证（`resolveClaudeApi`，同步）、余额变化（`credentialBalance`）、拒绝请求时的回话和文字（`declineRequest`、`codexDeclined`）、算 MCP 凭据用的密钥（`secret`）。
- 协议现在是 25 版，API 92 版（附件与 Artifact 在 2026-12-08 合入，没有改协议）；live 是 0.33.1-local.202612081638（`d511a60c`，2026-12-09 发布），子设备 node 是 0.32.3（协议相同，所以没有触发自动升级）。
