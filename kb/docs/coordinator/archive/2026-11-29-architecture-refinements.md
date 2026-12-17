---
created: 2026-11-29
updated: 2026-11-30
tags:
  - coordinator
  - architecture
  - proposal
  - archived
---

# Coordinator 架构改进建议（2026-11-29）

> **已归档（2026-11-30）。** 这份笔记在 brainstorm-9 里逐条消化完了，不再更新。当前的设计以 `foundation/` 为准；每一条怎么定的在 `brainstorm-9.md`（D185 到 D196）；放进备选的在 `alternatives.md`。
>
> 文中的路径是相对于 `kb/docs/coordinator/` 写的。文中的 `leader` 现在叫 `advisor`。每一节标题下面的引用行是消化结果：**融入**（写进了设计）、**备选**（现在不做，记在 `alternatives.md`）、**否决**（不做，只留在这里）。
>
> | 条目 | 结果 | 决定 |
> |---|---|---|
> | 1 原则一：Offload | 融入，补了三处 | D185 |
> | 1 原则二：概念层统一，程序层做透明优化 | 融入，改了三处 | D186 |
> | 2.1 Router 双模式 | 融入，默认 `isolated` | D187 |
> | 2.2(a) `leader` 去特殊化 | 融入，改名 `advisor` | D188 |
> | 2.2(b) Tasks 写入权 | 融入，另定了内容不可改、`dropped` 级联；`capabilities` 数组和删除的口子否决 | D190 |
> | 2.2(c) Worker 操作 Tasks 反映到 Thread | 部分融入：记进 Thread 给用户看；送给 Router、取代手写清单否决 | D191 |
> | 2.3 只读共享信息板 | 融入 | D192 |
> | 2.3 `notify_router` | 融入，收窄成知会、不叫醒 Router，带开关 | D193、D194 |
> | 2.4 三档下行控制 | 第 1 档融入；第 2 档（MCP 捎带）否决；第 3 档（打断并重派）备选 | D195 |
> | 2.5 延续 D72 | 融入；理由 1 不采纳 | D196 |
> | 3 保留的反对意见 | 各自并进了上面的条目 | |
> | 4.2 两项实测 | 保留，记在 `prd.md` 第 12 节 | D192、D195 |


整理 2026-11-29 针对 Coordinator 运行机制与角色分工的反思笔记与讨论结论。**本文是改进建议稿，不直接修改现有 `foundation/` 与 `prd.md`**；待后续正式修订 `foundation/`、设计 MCP 工具 schema 或编写 Tech Design 时按此合入。

> 术语遵循 `foundation/00-terms.md` 与 `kb/docs/coordinator/AGENTS.md`：概念、字段与状态取值一律优先使用英文原文。

---

## 1. 背景与核心原则

> **消化结果：两条原则都融入。** 原则一是 D185：补了「对 Router 自己也成立，它要定期靠简报换 session」「短生命周期读成有界，不是一次性」「只靠提示词，不做机制」和一条推论（交出去的结论回来后 Router 不重新评判），并给「重大决策」下了定义。原则二是 D186：标准改成「有没有判断的成分」；「对 Router 完全透明」拆成两层，变化要留记录，对用户不隐藏；程序层的优化守三条。**否决**：「重要竞争力与护城河」这句是战略判断，不写进 foundation。

本轮讨论聚焦于在既有骨架（控制层 `Router` + 工作层 `Worker`、五个 `component`、只追加的 `Thread`、无 `Proposal`、全状态落库可 `reopen`）不动摇的前提下，修正几处影响实战效率与灵活性的刚性假设，并沉淀出两条贯穿下文的设计原则：

1. **坚持 Offload 原则（重决策交给短生命周期会话）**
   - 对 `research-automations-and-fleet.md`「双脑拆分」的修正立场：`Router` 的职责是汇聚消息、把握全局现状与执行调度，因此理应把重大技术判断、深度调研和未来的复盘持续 offload 给短生命周期、上下文干净的 `Worker` 会话。
   - 核心依据不是 `Router` 能力弱，而是**无法信任任何超长生命周期会话在长期对话后期仍能稳定做出正确的重大决策**。让 `Router` 保持轻盈、把重思考外包给可按需创建和销毁的短期会话，才是长线运转可靠性的根基。
2. **概念层统一，程序层做透明优化**
   - 面向 `Router` 的概念模型和提示词尽量保持扁平、少特例（例如 `leader` `role` 去特殊化，对 `Router` 不再是唯一常驻单例）。
   - 针对特定 `role` 或特定类型 `Worker` 的运行时优化（例如 Prompt Cache 过期自动换 session），下沉到程序层的 Fast Path 中，对 `Router` 完全透明。这种在统一心智模型之下为特定会话类型叠加工程优化的能力，是 Vibench Coordinator 的重要竞争力与护城河。

---

## 2. 已收敛的五项架构改进建议

### 2.1 Router 双模式：`isolated` 与 `in-project`

> **消化结果：融入（D187）。** 默认 `isolated`。原文没提的两处：`in-project` 的 Router 一个 turn 会到几分钟，接受，靠提示词限定用途；它的内置工具调用也记进 Thread，只记调了什么、不记结果。模式存在 Coordinator 上、每条 Router session 存快照，只有用户能改。

不再把 `Router` 锁死在「完全无项目上下文」这一种形态，提供两种显式模式：

| 维度 | `isolated`（隔离模式） | `in-project`（项目内模式） |
|---|---|---|
| **定位** | 纯控制面，彻底卸载项目细节，极致保持上下文干净 | 具备项目视野，消除轻量核查与快速拆解的「传话筒延迟」 |
| **工作目录** | 项目之外的空目录 | Coordinator 的默认项目目录 |
| **内置工具** | **无（不含 `Bash`）** | 只读工具（`Read`、`Grep`、`Glob`）+ `Bash`（**无 `Edit`/`Write`**） |
| **项目说明与设置** | 不加载 | 加载（`AGENTS.md` 等） |
| **MCP 工具** | 完整 Coordinator `Router` 工具 | 完整 Coordinator `Router` 工具 |
| **适用场景** | 跨天/跨周、高并行度、多线运转，必须严防上下文膨胀与自己动手 | 探索初期、需求澄清期、中小型任务、频繁需要亲自核对文档或小段代码 |

关键约束：
- **模式跟随当前 `Router` 的 `agent loop`（session 快照）**：不是 Coordinator 终身锁死的结构属性。创建 Coordinator 时可选；后续重启、reopen 或换一条 `Router` session 时都可以重新选择（例如探索期选 `in-project` 快速看代码定盘子，进入多线并行长跑后换 session 切回 `isolated`）。
- **`isolated` 明确不给 `Bash`**：若在隔离模式下保留 `Bash`，模型在看到项目路径或报错栈时极易用 shell 进仓库读改文件，直接击穿隔离意义，也可能因耗时命令卡死全局序点。
- **`in-project` 守住防滑坡边界**：不提供 `Edit`/`Write`，并按轻量约束（D42）在提示词中要求不借 `Bash` 改代码、不跑耗时测试/构建；且 `in-project` 只解决「信息可见性」，不违背 Offload 原则——大范围代码考古、复杂架构权衡与复盘仍应派短生命周期专项 `Worker` 完成。
- **底座兼容**：`foundation/05-composer.md` 已将 `session.start` 抽象为四个通用启动参数，引入双模式只需在 `Composer` 层做映射，无需修改 `packages/sessions` 或 Dispatcher 协议。

---

### 2.2 `leader` `role` 去特殊化与 `Tasks` 写入机制

#### (a) 对 `Router` 侧去特殊化

> **消化结果：融入（D188），role 改名 `advisor`。** 定义成只读的判断者；咨询 Worker 不建新 role，就用它。回复全文送、换 session 的条件和简报、缓存过期换 session 三处保留为按 role 开关的程序层行为。空着的 Worker 被反复提醒的问题在 D198 解决（`idle` 只提醒一次）。
- `leader` 降格为普通可选 `role`，不再是架构层特殊单例。
- 对 `Router` 而言，`leader` 只是众多 `role` 中的一种：不需要可以不开，需要时可以开一个，也可以同时开两个或多个，用完即 `archived`；同时鼓励 `Router` 按特定问题类型灵活创建短生命周期的专项咨询 `Worker`，不再把所有判断集中到单一会话。
- **取消 `idle` `stalled` 豁免**：原 `foundation/07-coordinator-worker.md` 规定 `leader` 不算 `idle` `stalled`，前提是「它是常驻单例」。去特殊化后，按普通 `Worker` 一样进入 `idle` 计时与提醒，防止开出多个 `leader` 用完后忘归档。
- **保留 D133（缓存过期自动换 session）作为程序层透明优化**：`foundation/12-sessions-clock-faults.md` 中「缓存过期且 context 占用超过低阈值时，程序在送入下一条消息前自动换一条新 session」属于 Fast Path 优化，对 `Router` 不可见，与「对 `Router` 去特殊化」不冲突，予以保留，并作为后续针对不同类型 `Worker` 叠加运行时优化策略的范式。

#### (b) `Tasks` 写入权与挂载方式

> **消化结果：融入（D190），用户另改了几处根本的。** Task 的内容建了不改，只能 `dropped`，所以 Worker 的工具只有建和标 `dropped`，下文的「修改标题/说明/`depends_on`」不成立。`dropped` 是级联的。带了 Task 的 ID，Task 的完整内容由程序附在 Router 的话后面。**否决**：`capabilities` 数组（只用一个布尔值）；「仅允许删除无任何 `assignment` 与 `links` 引用的新建 `todo`」这个口子（不做删除）。
解除原 `foundation/09-task.md` 中「只有唯一 `leader` 能写 `Task` 内容」的独占限制：
- **`Router` 自身可读写 `Tasks`**：在 `in-project` 模式下可直接建/改 `Task`，在 `isolated` 模式下也可视需要维护。
- **`Worker` 侧按底层能力开关挂载（默认跟 `role`、创建时可覆写）**：
  - 数据模型上在 `Worker` 登记记录中存显式能力开关（如 `allowTaskTools: boolean`，或预留 `capabilities` 数组），不将工具权限硬编码锁死在单一 `role` 上。
  - 默认规则：`role = leader` 默认开启，其他 `role` 默认关闭；`Router` 调用 `create_worker` 时可通过可选参数显式覆写（例如让一个 `plan` 或 `review` `Worker` 直接把拆解结果/跟进项落成 `Task`）。
  - MCP 地址保持 `<Server>/mcp/<Coordinator ID>/worker?role=<role>&name=<name>` 不变，服务端按 `name` 查登记信息派发工具。
- **内容与进展继续分离**：`Worker` 拿到的 `Tasks` 工具只操作**内容**（创建、修改标题/说明/`depends_on`、标 `dropped`），不操作**进展**（`doing` 由程序在交出时改，`submitted` 与 `done` 由 `Router` 维护）。避免物理删除 `Task`（优先使用 `dropped`，或仅允许删除无任何 `assignment` 与 `links` 引用的新建 `todo`），防止 `Thread` 中的短 ID 引用图悬空。

#### (c) `Worker` 操作 `Tasks` 自动反映到 `Thread`

> **消化结果：部分融入（D191）。** 融入的：程序实时把这些操作记进 Thread（`kind` 是 `worker.call`），用户看得到。**否决**：这种 entry 以 `info` 送给 Router（定成不送，Router 从 Worker 回复里的纪要知道，纪要带原因）；「取代手写清单」（Worker 仍然要在最后的回复里说明动了哪些、为什么，程序只在 `worker.turn_end` 上附一行动过的 Task 兜底）。
- 当拥有 `Tasks` 工具的 `Worker` 创建、修改或取消 `Task` 时，程序在 MCP 入口处自动向 `Thread` 写入一条结构化 `entry`（语义上等价于告知 `Router`：「`<worker>` 创建/修改/取消了 `T3`」）。
- **关键规则：此类 `entry` 的 `expects` 必须为 `info`（不单独叫醒 `Router`）**。
  - 原因：一个 `Worker` 在同一 `turn` 内常会连续创建多个 `Task` 并建立 `depends_on`；若每建一条就以 `act` 唤醒 `Router`，`Router` 会看到半成品计划并误调度。
  - 攒着的 `info` `entry` 会在该 `Worker` 发生 `worker.turn_end` 或主动触发 `notify_router`（`expects: act`）时，随同一个 `batch` 完整送达 `Router`。
- **附带收益**：原 `foundation/09-task.md` 要求 `leader` 在 `turn` 结束时手写第一段「逐条列出本回合对 Task 的改动」，现在升级为程序层的确定性事实记录，既消除了模型漏报或口述与写库不一致的风险，也减轻了提示词负担。

---

### 2.3 普通 `Worker` 接入轻量 MCP：只读共享信息板 + 回合中早报

> **消化结果：两件都融入。** 只读信息板是 D192：Worker 读到的 Status 不带最近的 entry；读取分两级。`notify_router` 是 D193：用途收窄成知会（判据只有一个，你是不是还要接着做下去）；`kind` 叫 `worker.message`，不叫 `worker.signal`；**`expects` 是 `info`，不是下文的 `act`**，不叫醒 Router；带开关（D194）。

调整 D83（原「普通 Worker 不连 Coordinator MCP」），让普通 `Worker` 接入 `/worker` MCP，提供**极简且高价值**的两类工具：

1. **只读共享信息板（Board Pull）**
   - 现有五个 `component`（`Status`、`Tasks`、`Decisions`、`Flags`、`Questions`）配合禁止 `Worker` 之间点对点发消息，在拓扑上本身就是「公开信息板（Blackboard）」模式；原设计的缺口在于板对普通 `Worker` 不可见。
   - 开放 `Status`、`Tasks`、`Decisions`、`Flags` 的只读工具给普通 `Worker`：一方面让 `Worker` 显式感知自己处于 Coordinator 协同体系内，另一方面可按需查阅既有 `Decision`、整体现状和并行 `Worker` 的任务边界，减少 `Router` 充当传话筒的开销。
2. **回合中上行早报（Mid-turn Push，如 `notify_router`）**
   - 长 `turn`（十几到几十分钟）中途遇到困难、发现前提失效、或产出影响其他 `Worker` 的跨边界发现时，`Worker` 不必等到 `worker.turn_end`，可通过工具主动给 `Router` 发消息。
   - 程序将其记为 `Thread` 上的一条新 `entry`（如 `kind: worker.signal`，`expects: act`），立即进入 `Router` 的调度循环，让 `Router` 或用户尽早介入，必要时提前转向或停止 `Worker`。

明确**不开放**的能力（守住 `what-is-vibench.md` 过滤噪音、聚焦关键信息的底线）：
- **不开放普通 `Worker` 写 `Status`、`Decisions`、`Flags`、`Questions`**：面向用户的结构化仪表盘继续由 `Router` 单点把关，防止多个 `Worker` 把局部报错或实现细节直接写入全局面板。
- **不恢复 D82 砍掉的 `report` 工具**：不让 `Worker` 自行将 `Task` 改为 `submitted`，仍以 `Router` 读结果判断为准。

---

### 2.4 重新审视 `turn`：建立回合中三档下行控制

> **消化结果（D195）：第 1 档融入**，而且不用新做什么，现有的底座往正在工作的 session 里送输入就是回合中送达的。**第 2 档（MCP 响应捎带 / 门控）否决**：同一句话有了两条路，程序得记住哪条送到了。**第 3 档（打断并重派）备选**：Router 有「打断」和「发话」两个工具就够了，见 `alternatives.md` 第 2 条。

#### 概念修正
- `turn` 只是人为划定的周期。一个长 `turn` 内部频繁的工具调用循环，本质上是 **「Agent 与电脑的对话」**，与 **「Agent 与人的对话」** 同处于一条消息流里。
- 因此不必把 `turn` 视为无法介入的黑盒，也不存在「`Worker` 随时能向上发消息、但 `Router` 只能等 `turn` 结束才能向下发消息」的天然不对等。

#### 机制核实与三档控制光谱
单纯依赖「设置全局开关让 Coordinator MCP 工具全部返回错误并附带转向提示」存在明显盲区：coding `Worker` 绝大多数时间调用的是内置工具（`Read`、`Edit`、`Bash`、`Grep`），长时间不触碰 Coordinator MCP，拦截无法及时触达。

而 Vibench 现有的两个 harness 驱动**原生已支持回合中注入**：
- **Claude Code**（见 `kb/docs/claude-code-behavior.md` B2、H3）：在回合进行中通过 SDK 发送输入会被立即受理（`queued`），并由 Claude Code 在工具调用间隙以 `system reminder` 原生吸收进当前回合（`reason: "absorbed_mid_turn"`）。
- **Codex**（见 `apps/dispatcher/src/agents/codex/driver.ts`）：在存在 `active` turn 时已走原生 `turn/steer`（带 `expectedTurnId`），且具备 `interruptBarrier` 确保先打断旧 turn 再发出新消息。

据此，下行控制按力度分为三档：
1. **软转向（Mid-turn Steer）**：`Router` 向 `working` 中的 `Worker` 发消息时，默认走 harness 原生 mid-turn 注入，覆盖内置工具循环期间。
2. **MCP 响应捎带 / 门控（Piggyback / Gate）**：当 `Worker` 恰好调用 Coordinator MCP（读板、`notify_router` 或改 `Task`）时，Server 可在工具返回里立即附带挂起的转向指令或阻塞警告，实现零延迟感知。
3. **强行打断并重派（Hard `interrupt` + Redirect）**：在 `Router` 的 MCP 工具中提供强控制手段（如 `interrupt_worker(name, message?)`），当 `Worker` 卡在长耗时命令、跑偏或需要立即响应新指令时，强行打断当前 `turn` 并立刻递进新消息。

---

### 2.5 坚持不给 `Router` 读完整 `entry` 的工具（延续 D72）

> **消化结果：融入（D196）。** 理由 2 成立。**理由 1 不采纳**：`notify_router` 已经收窄成知会，不是传递重要信息的主要途径。补了一处：那个 Worker 已经归档、问不了时，交给 `advisor`，它保留读 entry 全文的工具。

无论在 `isolated` 模式还是 `in-project` 模式下，**依然保持 `foundation/08-thread.md` 的约束：不为 `Router` 提供按短 ID 拉取超长 `worker.turn_end` 原文全文的工具**。

保留这一约束的两条核心理由：
1. **主动对话式传递已覆盖关键信息**：引入 `notify_router` 后，`Worker` 已能主动把真正重要的信息以「更便于 `Router` 理解的对话形式」传达给 `Router`，需要翻看原始超长 `entry` 的场景进一步减少。
2. **以直接追问代替倾倒原始输出**：退一步讲，即便截断后的内容仍不足以让 `Router` 理解，更好的方式也是由 `Router` 直接向该 `Worker` 提问或质问——这个 `Worker` 持有完整的工作 context，能够直接提炼并给出结论，远好于把几千字原始输出直接倒进 `Router` 的上下文里。

---

## 3. 保留的反对意见与待定取舍

> **消化结果：三组都在对应的条目里定了。** 第 1 组并进 D185 的补充（Router 自己也换 session；有界不是一次性）。第 2 组的竞态在 D193 用一个判据解决；软转向和硬打断怎么分留给实测，Router 的提示词不规定（D195）。第 3 组定成读取分两级、只说需要时查（D192）。

以下三组风险与设计边界在本轮讨论中被提出，**刻意保留多种视角，留待后续实测和提示词/工具细化阶段再拍板**：

1. **`Router` 噪音膨胀与跨阶段技术连贯性的平衡**
   - **风险 A（`Router` 侧降噪）**：新增 `notify_router` 以及 `Worker` 每次操作 `Tasks` 的 `info` `entry` 后，多 `Worker` 并行时的 `Thread` 密度会明显高于仅有 `worker.turn_end` 的模型。长对话退化不仅影响代码决策，同样会影响路由与调度决策；Offload 重决策不能替代对 `Router` 自身的降噪与定期靠高质量简报换 session。
   - **风险 B（碎片化失忆）**：按特定问题创建一次性咨询 `Worker` 在单点问题上上下文最干净，但若大任务包含多轮紧密耦合的架构权衡，多个互不相识的短期咨询会话可能产出局部最优但整体打架的建议。届时需明确区分「一次性单点咨询 `Worker`」与「围绕一个阶段连续把关、阶段完结再归档的 `leader` `role` `Worker`」。
2. **`notify_router` 的竞态边界与硬 `interrupt` 的实际定位**
   - **竞态问题**：所有 MCP 工具立刻返回（`foundation/04-mcp.md`）。若 `Worker` 用 `notify_router` 提出一个需要等待决定才能继续的阻塞问题，但自身 `turn` 尚未结束，在等待 `Router`/用户回复的窗口内它可能继续按错误假设改代码，或者紧接着结束 `turn` 在 `worker.turn_end` 中重复复述一遍。后续需敲定是否通过工具描述与提示词硬性划界：**非阻塞早报走 `notify_router`，需要拍板才能安全继续的阻塞提问仍必须结束 `turn` 交球**。
   - **软转向惯性 vs 硬打断定位**：模型在深陷多步工具调用惯性时，对 mid-turn steer 容易口头敷衍继续干原活，或中途折返留下脏现场。待实测后需确认：硬 `interrupt`（配合明确指令）是仅作为最后兜底，还是在「明确否定当前方向、紧急叫停掉头」时就作为一等公民动作使用。
3. **共享信息板读侧的粒度与防污染**
   - 若 `Worker` 启动后习惯性拉取全量 `Status`、`Tasks`、`Decisions`、`Flags`，不仅消耗 token，还可能把无关支线噪音塞进上下文，甚至诱发模型「顺手去修别处 `Flag` 提到的问题」。后续设计工具 schema 时，需评估采用「精简目录摘要 + 按短 ID 精读」并约束仅按需查阅，还是允许直接读板。

---

## 4. 潜在改动范围与前置实测项

### 4.1 若采纳上述建议，需同步修订的现有文档

> **已做。** 实际改了哪些见 `brainstorm-9.md` 末尾「对既有文档的改动」，和这张表不完全一样。

| 文档 | 预计改动点 |
|---|---|
| `foundation/04-mcp.md` | 普通 `Worker` 接入 `/worker` MCP；服务端按登记的能力开关与 `role` 派发只读黑板、`notify_router` 及可选的 `Tasks` 写工具 |
| `foundation/05-composer.md` | `Router` 拆出 `isolated` 与 `in-project` 两套启动参数；移除 `leader` 专属配置行；补 Codex `Worker` 挂载 HTTP MCP 的待核实项 |
| `foundation/07-coordinator-worker.md` | `Router` session 快照增加模式（`isolated` \| `in-project`），重启/换 session 可重选；`Worker` 增加 `Tasks` 工具能力开关；`leader` 降格为普通可选 `role`，去掉单例限制与 `idle` `stalled` 豁免 |
| `foundation/08-thread.md` | 新增 `entry` `kind` 承接 `Worker` 回合中早报（`expects: act`）与 `Tasks` 操作记录（`expects: info`）；补充 D72 延续的完整理由 |
| `foundation/09-task.md` | 解除 `leader` 对 `Task` 内容写入的独占，允许 `Router` 与开启能力的 `Worker` 写内容；去掉「`leader` 回复第一段手写 Task 改动清单」的强制要求（由 `Thread` 自动记录替代） |
| `foundation/10-components.md` | 明确 `Status`、`Tasks`、`Decisions`、`Flags` 对所有 `Worker` 开放只读访问（共享信息板） |
| `foundation/11-main-loop.md` | 补齐回合中双向流转：`Worker` 上行早报入 `batch`、`Tasks` 变更 `info` 随 `batch` 送达；下行区分对 `working` `Worker` 的 mid-turn steer、MCP 捎带与显式 `interrupt` + 重派 |
| `foundation/12-sessions-clock-faults.md` | 明确 D133（缓存过期自动换 session）作为程序层对 `Router` 透明的 Fast Path 优化予以保留，并说明其与 `leader` 去特殊化正交 |
| `prd.md` / `ui/` | 补充创建与重启 `Router` 时选择 `isolated` / `in-project` 的入口；`Thread` 展示中区分回合中早报、Task 变更摘要与 mid-turn steer / `interrupt` 动作 |

### 4.2 落地前建议优先核实的两项底层行为

> **保留。** 两项都记在 `prd.md` 第 12 节。第 1 项因为每个 Worker 都要连 MCP，变成 Tech Design 之前必须测掉的。

1. **Codex `Worker` 挂载 HTTP MCP**：此前因 D83 规定普通 `Worker` 不连 MCP 而绕过；放开后需实测 Codex app-server 挂载 Coordinator HTTP MCP 的配置方式，以及 Server 重启后的重连表现。
2. **Claude Code 密集工具调用下的 `absorbed_mid_turn`**：虽已在 `kb/docs/claude-code-behavior.md` H3 观察到回合中吸收排队输入，但仍需定向实测连续多步 `Read`/`Edit`/`Bash` 期间注入转向指令的响应延迟与模型服从度，据此校准软转向与硬 `interrupt` 的使用边界。
