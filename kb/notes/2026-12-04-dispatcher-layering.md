---
created: 2026-12-04
tags:
  - dispatcher
  - architecture
  - sessions
  - coordinator
  - open-questions
---

# Dispatcher 的分层错位：一次开放的思考

这是一份讨论笔记，除了「2026-12-07 定下的」一节，**什么都还没定**。记的是想法、观察到的事实、几个可能的方向和还开着的问题，留给之后接着讨论。里面写成「倾向」「建议」的，只是讨论时的一种看法，不是决定。

## 2026-12-07 定下的

**这份笔记的讨论已经转成 plan：[`kb/plans/2026-12-07-runtime-layering/`](../plans/2026-12-07-runtime-layering/index.md)。** 之后以那份 plan 为准，这里留作讨论的记录。除了下面两件，同一天还定了：Server 先迁到 Bun 再搬会话包；不做逐字输出；切换会话不重连直接做，精确推送先在手机上量；搬家先只搬 Coordinator 的会话。下面「讨论时提的做法」里说先做的 `session.send` 按 `inputId` 幂等，调研代码后改成由搬家带来，原因在 plan 的 `groundwork.md`。

接着讨论了一轮，用户定了两件，别的仍然开着：

- **方向**：约束改成「设备侧不出现业务的名字」（不认识 Issue、Coordinator、项目）。只看一条会话自己就能做完的规则，包括恢复和空闲释放，允许下沉到设备。根目录 `AGENTS.md` 的措辞还没改。
- **发布可以打断会话**：发布时设备上的 Agent 进程结束，之后检测到中断的会话让它们恢复，靠系统送一条 `Continue.` 也可以。能恢复就行。

讨论时提的做法（没有定）：不往协议里新加语义事件，而是把会话包（`packages/sessions`）连同 driver 一起放到设备侧运行，跨网络的换成会话包向上的接口（开、送输入、打断、停，加 outbox 的 11 种事件）。同一个「直接调 driver 的 `SessionRunner`」也是独立 Coordinator 的底座。动手前先在 `experiments/` 做实验：Bun 里跑会话包、回放录下的会话。真正搬家和 Issue 迁到会话包排在一起。

讨论时核对出的几个事实：

- `SessionRunner` 是 41 行的接口，参数就是协议的 payload；和 Dispatcher 重叠的是会话包，不是它。
- Coordinator 和会话包共用一个库、一个事务（总 plan 的 K11），会话包搬走后要另想办法，`session.send` 按 `inputId` 幂等是前提。
- 会话包里为跨网络而写的文件（`lane`、`reconcile`、`gates`、`wait`、`turn`、`end`、`outbox`）共 1010 行，包里非适配层 4852 行。
- 2026-11-07 起的 30 天里，旧会话模块有 17 天有提交，Dispatcher 有 13 天。
- live 上发布时一条正在工作的真实 Claude 会话怎么结束、怎么回来，没有专门验过（KI-33 的 2026-11-15 记录）。

## 起因

2026-12-04 读了一份对比 hc（herdr-core）和 rex 两个 CLI 的笔记（ChatGPT 导出，在用户的 Downloads 里，没有收进仓库）。两个软件都有一个核心层负责编排 Agent，GUI 和产品做在核心层上面：

- **hc**：以执行为中心。Terminal 是执行单元，有父子关系；`send` 是投递一条任务，不只是敲字符；`wait` 等的是一个回合结束，不是进程退出；`wait --children any` 让父 Agent 在任一子 Agent 有结果时继续。
- **rex**：以工作空间为中心。Session、Window、Block、Client 四种资源，提供通用原语，加上 Lua 脚本；`wait` 等的是进程退出。

由此冒出一个还很模糊的想法：Vibench 能不能也抽出一个核心层，从现在偏向用户的 TypeScript 里解耦出来，做成独立的单二进制，最好用高性能语言；以后在这个核心上，还可以做和 Vibench 无关的纯 coordinator 工具（像 Orca 那样）。

第一轮讨论碰了几件事：语言的选择、核心切在哪、独立的 coordinator 工具从哪里来。用户从里面挑出**分层错位**作为最值得先谈的一件，其余的先放下（见文末「先放下的」）。

## 观察：一条 session 被劈成了两半

### 现在的分工

协议文档开头写着（`kb/docs/dispatcher-protocol.md`「总览」）：

> 协议里没有"回合结束""需要用户审阅"这类带含义的事件，这些由 Server 从原始消息里判断。

理由写在同一份文档的「为什么原样转发」：claude 升级后多出来的字段，不用改 Dispatcher 就能到达 Server。

所以一条 session 的事实是这样流动的：

```
claude 进程 ──stream-json──> Dispatcher ──原样转发 + seq/ack──> Server
                              │                                 │
                              ├ 事件日志落盘（fsync）           ├ 再存一遍原始事件
                              ├ 进程登记、收孤儿                 ├ adapters：原生消息 → item
                              └ send 的受理判定                  ├ 回合结束、输入归属、后台任务、busy
                                                                ├ 打断造成的 result，还是真的出错
                                                                ├ 回合结束后再发命令回去查 git
                                                                └ 额度、context 占用
```

进程和 driver 在设备上；回合语义、输入归属、恢复在 Server 上，中间隔着一条 WS。

### 这条边界其实已经不是原样转发了

- `session.send` 的受理，是 Dispatcher 看 claude 的 `command_lifecycle` 或 user 回显判定的。
- MCP 服务连上没有，是 Dispatcher 判定后带在 `session.started` 上的（v23）。
- Dispatcher 有 `event-store`、`durable-sync`、`orphans`、进程登记，本身就持有状态。

「Dispatcher 不含业务逻辑」这条约束，执行下来成了「Dispatcher 尽量薄」。它原本要防的，也许只是「Dispatcher 做调度判断」，并不是「不持有状态」或「不理解 Agent 的输出」。这一点是讨论时的读法，**没有回头核对过当初定这条约束的原意**（出处在 `kb/plans/2026-09-28-mvp-prd.md` 一带）。

### 错位可能带来的代价

讨论时找到的几个症状，都还没细算：

1. **为跨网络而生的复杂度。** `packages/sessions` 里有一批代码，存在的理由像是「事实在另一台机器上」：`reconcile.ts`（连上时对账）、`end.ts`（「进程没了」可能从原生事件、命令结果、对账三处来，要去重）、`turn.ts`（回合结束后等一个 git 查询的往返，最多 `gitWaitMs`）、`lane.ts`（按会话排命令）。放在进程旁边，其中一部分可能会变成本地的同步操作。
2. **边界造出来的竞态。** 打断时，Server 要在发出 `session.interrupt` 之前记下「刚打断过」，因为那条 `error_during_execution` 的 `result` 可能比命令的答复先到（协议文档「会话的一生」）。打断是 Dispatcher 自己发的，它本来就知道。
3. **一份原始流，Server 里有两个解释器。** 旧会话模块 `apps/server/src/domain/sessions/`（`service.ts`、`background-watch.ts`、`in-flight.ts`、`idle-watch.ts`、`ingest.ts` 等）和 `packages/sessions` 各自从同一份原始事件里推回合、后台任务、busy。adapters 已经共用，回合语义还是两套。
4. **每接一个 harness，两边都要改。** Dispatcher 写 driver，Server 写 adapter，还要学它的回合规则。比如「等用户要同时满足 `result` 和后台任务列表为空，`ambient` 的不算」是 Claude 专属的，Codex 又是另一套。以后接 pi、agy，每个都要把这条线两头各走一遍。
5. **send 超时会重复。** 协议文档写着：`session.send` 超时后用户重发，claude 会收到两遍，协议不去重。`inputId` 已经有了，但 Dispatcher 不按它去重。

## 一个方向（假设，不是决定）

### 原则的一种说法

> Dispatcher 说清事实，Server 做决定。

Dispatcher 把 harness 的原生消息翻译成会话的事实，用的是与 harness 无关的词：回合、输入、后台任务、额度、git。什么时候开、恢复、重试、停、叫醒谁，留给 Server。

这只是一种说法。别的可能：Dispatcher 只多理解一点（比如只管输入的受理和去重），回合语义仍在 Server；或者走得更远，把恢复的执行也放下来。

### 一种可能的分工

| 事 | 现在 | 这个方向下 |
|---|---|---|
| driver、进程登记、收孤儿、事件日志 | Dispatcher | Dispatcher |
| 原生消息 → item | Server（adapters） | Dispatcher，原始消息照样附带？ |
| 回合开始和结束，哪几条输入被这个回合处理了 | Server（`attribution`、`busy`） | Dispatcher |
| 受理，按 `inputId` 去重 | 受理在 Dispatcher，不去重 | Dispatcher，幂等 |
| 后台任务、busy 和 settled | Server | Dispatcher |
| 打断造成的 result 还是出错 | Server 先记再猜 | Dispatcher 直接标 |
| 回合结束时的 git 事实 | Server 发查询再等 | Dispatcher 本地取，附在回合结束的事件上 |
| context 占用、撞额度（带 `resetsAt`） | Server 解析 | Dispatcher 报事实 |
| 恢复不恢复、什么时候恢复、带不带 `Continue.` | Server | Server |
| 空闲释放（多久算太久） | Server | Server（Dispatcher 只报安静了多久） |
| 额度的等待和重试、Claude halt、主分支排队 | Server | Server？（见开放问题） |
| outbox（把事件恰好一次地交给业务） | Server | Server |
| Coordinator、Issue | Server | Server |

新边界上的事件大致会是这些：`session.started`、`session.ended`、`input.accepted`、`turn.started`、`turn.ended`（带处理了哪些输入、哪些是推断的、是否被打断、是否出错、git）、`tasks.changed`、`session.settled`、`item.appended`（带 raw）、`context.usage`、`quota.limited`、`request.pending`、`request.cancelled`。只是草图。

如果这样做，Server 和 Coordinator 可能就不再需要知道 claude 和 codex 的区别，加一个 harness 只动 Dispatcher。另一个可能的变化：Dispatcher 持有每条活着的会话的现状（在不在、busy 不 busy、各条输入的状态、当前回合），连上时在 `hello` 里报一份快照，对账从「Server 推断」变成「Server 读快照」。

### 一条候选的界线

讨论时提的一种划法，用来判断一件事放哪边：

- **进 Dispatcher**：只靠一条会话自己的事实就能做完，或者放在外面会有竞态。比如按 `inputId` 去重、等回合结束、空闲时才发。
- **留 Server**：涉及几条会话之间的关系，或者要看业务数据。比如父子关系、谁等谁、额度、主分支排队、恢复不恢复。

还没有拿具体的功能一条条对过。

## 和 hc、rex 的关系

### 它会不会变成 hc

hc 的命令混着两类东西：

| hc 的功能 | 性质 | 按上面的界线 |
|---|---|---|
| `run`、`send`、`interrupt`、`read`、`events` | 执行一条会话 | Dispatcher |
| `wait`（等回合结束） | 一条会话自己的事实 | Dispatcher |
| `send --if idle` | 检查和发送要一步完成 | Dispatcher（原语） |
| `send --wait` | 发了之后等这一回合结束 | Dispatcher |
| `run --parent`，父结束时连带结束子，`--outlive-parent` | 多会话关系、策略 | Server |
| `wait --children any/all` | 多会话的汇合 | Server（Coordinator 的 Router 被叫醒就是这件事） |
| Agent Template | 业务上的配置 | Server（Coordinator 的 role、Composer） |
| rex 的 Lua 脚本 | 把策略放进核心 | ？ |

按这条界线，Dispatcher 会像 hc 的下半部分：执行单元加回合语义，而且可能比 hc 更严（输入归属、后台任务、git 事实）。hc 自己也说它不从屏幕推断状态，靠 Agent 用 OSC 7501 报告；我们的结构化协议拿得到更多。

### 它会不会成为调度的入口

讨论时的看法是不会。要分三个入口：

| 入口 | 是谁 |
|---|---|
| 需求入口：用户的话、Issue、Router 的工具调用 | Server（Web、`vibench` CLI、MCP） |
| 决策：开谁、什么时候开、恢复、排队、叫醒谁 | Server |
| 执行入口：真正起进程、送输入 | Dispatcher（现在就是） |

类比 Kubernetes：Dispatcher 像 kubelet 或 containerd，在节点上跑东西、报状态；决定在哪跑、跑几个、挂了要不要重来的是控制面。这个类比也不完全贴：kubelet 自己会按 `restartPolicy` 重启容器，算是一点本地策略。我们要不要也有这种本地策略，还没想。

### 真正的分岔：几个客户端

它会不会成为 hc，可能不在于它做多少事，而在于**谁能直接调它**：

- **只有 Server 一个客户端**：内部组件，像 kubelet。不对外开 API，不用管命名空间和权限，Server 的数据是完整的。
- **多个客户端**：本机暴露 API 或 CLI，Vibench Server 只是其中一个；独立的 coordinator 工具、终端里的 agent 都能直接调。这时要补的可能有：
  - **归属**：一条会话属于哪个客户端，恢复和停止由谁定。现在 `state_dir` 按 Server 的地址分，像是「按客户端分」的雏形。
  - **跨客户端的约束会失效**：比如主分支持有。现在靠 Server 排队，因为所有会话都经过它。两个客户端各自在同一目录起 claude 就管不住了，Dispatcher 也许要长出「目录租约」一类的原语。
  - 它会成为有自己版本和文档的产品接口，不能再随 Server 一起随便改。

讨论时提过一个折中：接口按多客户端的标准设计（与 harness 无关、会话带归属、命令幂等），开放范围先只给 Server。这只是一个选项。

还有一个旁观：Dispatcher 已经通过 herdr bridge 把 herdr 当成后端在用，Vibench 和 herdr 之间本来就是「上层产品和执行核心」的关系。

## 这个方向的代价

讨论时想到的，可能不全：

1. **修解释上的 bug 要发 Dispatcher。** 现在改 Server 就行，以后每台设备的 Dispatcher 都要升。已有自动升级和 `PROTOCOL_VERSION` 不一致就停的机制。「原样转发」的理由会减弱，但如果原始消息照样附带，新字段仍能到 Server，只有新字段的含义要改 Dispatcher。
2. **历史能不能重算。** adapter 搬家时，是拿存下的原始事件把 316 条真实会话重算对照的。要保住这个能力，Server 也许要继续存原始消息，翻译写成纯函数库，Dispatcher 实时用，Server 拿它重放。现在两边都是 TS，可以共用；以后 Dispatcher 换语言，这一块就是对照测试的重点。
3. **Dispatcher 变大，测试的重心下移。** 回合语义的测试从 Node 挪到 Bun。
4. **要改硬约束。** 根目录 `AGENTS.md` 写着「Dispatcher 不含业务逻辑：不做调度决定，不解释 Agent 的输出」，后半句要改。
5. **带宽。** 语义事件加原始消息都传，子设备走 tailscale 时可能有影响，没量过。

## 一种可能的迁移路径（推测）

每一步都能单独合入，中间状态也能工作：

1. 协议加语义事件，和原始事件并行。Dispatcher 直接 import 现有的 `packages/sessions/src/adapters` 和归属、busy 的纯逻辑来算，不重写。
2. 对照测试：拿录下的真实会话，比较 Server 推出来的和 Dispatcher 报上来的。
3. `packages/sessions` 改为消费语义事件，删掉对应的推断。
4. 旧会话模块也改为消费语义事件，顺带推进 `kb/docs/coordinator/foundation/03-sessions.md`「分两步」的第二步。
5. `session.send` 按 `inputId` 幂等。

也可以不按这个顺序，比如先做第 5 步，因为它最小、独立，也解掉一条已知问题。

## 开放的问题

都没有定，排序也不代表先后。

**原则与边界**

1. 「Dispatcher 不含业务逻辑」原本要防的是什么？要不要换成「说清事实，不做决定」，还是另有更好的说法？
2. 「事实」和「决定」的界线在哪？上面那条候选界线（单会话的事实和原子操作进 Dispatcher，多会话的关系和策略留 Server）站不站得住？有没有反例？
3. Dispatcher 要不要有一点 kubelet 式的本地策略（比如进程崩了立刻按某种规则重起）？还是任何「要不要」都回 Server？
4. 恢复的「执行」和「决定」能不能分开？比如 Server 决定「这条会话要回来」，具体怎么 resume、带什么、失败怎么办由 Dispatcher 执行？

**状态与数据**

5. 活着的会话的现状以谁为准：Dispatcher 报快照，还是 Server 自己推？
6. 原始消息要不要全量传给 Server？还是留在设备上、按需取？`session:inspect` 和历史重算依赖它。
7. Dispatcher 的事件日志现在是「欠 Server 的事件」，确认了就删。它要不要变成会话历史的来源之一？
8. item 由谁生成、存在哪？Web 看到的时间线以哪一份为准？

**全机唯一的东西**

9. 额度、Claude halt、主分支持有是「全机一份」或跨设备的。它们留在 Server，放到 Dispatcher，还是拆开（事实在 Dispatcher、决定在 Server）？
10. halt 现在部分已在 Dispatcher（`claude.guard`）。它本来就该是设备上的事吗？

**客户端与开放程度**

11. Dispatcher 只有 Server 一个客户端，还是为多客户端做准备？什么时候需要真的打开？
12. 如果有多个客户端，会话的归属、跨客户端的约束（目录租约）、鉴权怎么做？dev 和 live 两个 Dispatcher 在同一台机器上，和多客户端有没有关系？
13. Agent 自己（像 hc 那样）能不能直接调 Dispatcher 开子会话？这和 Coordinator「Agent 之间经 Server」的设计冲不冲突？

**和现有工作的关系**

14. 这件事和正在进行的 Coordinator 第 9 到 12 期怎么排？是等它们做完，还是先做小而独立的部分（比如 `inputId` 幂等）？
15. 旧会话模块迁到 `packages/sessions`（`foundation/03`「分两步」的第二步）和这件事是一件事，还是先后两件？
16. hc 现在作为 herdr bridge 的后端被我们用着。PTY 那条路（给没有结构化无头接口的 harness）要不要也走这套语义事件？

## 先放下的

第一轮讨论碰到、用户说先不谈的几件，留着以后拿出来：

- **语言**：Dispatcher 当初选 TS/Bun 是因为 Claude Agent SDK。但 SDK 其实是起 `claude` CLI、在 stdio 上跑 stream-json 和 control_request 协议（`apps/dispatcher/src/agents/claude/sdk-driver.ts` 传的 `pathToClaudeCodeExecutable`）；Codex 是 app-server 的 JSON-RPC；pi 听说有 RPC 模式（没核实）；agy 的无头接口不清楚。所有 harness 都在往「CLI 进程 + stdio JSON」收敛，TS 的结构性优势在变弱。离开 SDK 的代价是自己跟 control 协议的变化。Go、Rust 还是留在 TS 都没谈。
- **核心切在哪**：只是 Runtime（driver + 回合语义）；Runtime 加恢复、额度、halt；还是连 Coordinator 引擎一起下沉。
- **独立的 coordinator 工具**：`packages/coordinator` 和 `packages/sessions` 不引用 `apps/`，靠 host interface 接 Server。也许写第二个 host（自带 SQLite、自己挂 `/mcp`、接到 Runtime）就能独立，不一定要等换语言。

## 相关

- `kb/docs/dispatcher-protocol.md`：Server 与 Dispatcher 之间的协议，「总览」「为什么原样转发」「会话的一生」「Dispatcher 重启」
- `kb/docs/dispatcher-internals.md`：Dispatcher 的实现
- `kb/docs/coordinator/foundation/03-sessions.md`：会话包
- `kb/docs/coordinator/foundation/01-overview.md`：Coordinator 的全景、host interface
- `packages/sessions/src/`：`reconcile.ts`、`end.ts`、`turn.ts`、`lane.ts`、`attribution.ts`、`busy.ts`、`adapters/`
- `apps/server/src/domain/sessions/`：旧会话模块
- `apps/dispatcher/src/agents/claude/sdk-driver.ts`、`apps/dispatcher/src/herdr/`
