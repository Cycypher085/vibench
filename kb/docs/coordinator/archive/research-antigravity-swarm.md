---
created: 2026-11-29
updated: 2026-11-30
tags:
  - coordinator
  - research
  - multi-agent
  - archived
---

# 调研与改进建议：对照 Antigravity Swarm（`/swarm`）审视 Coordinator 设计

> **已归档（2026-11-30）。** 这份笔记在 brainstorm-9 里逐条消化完了，不再更新。当前的设计以 `foundation/` 为准；每一条怎么定的在 `brainstorm-9.md`（D197 到 D208）；放进备选的在 `alternatives.md`。
>
> 文中的路径是相对于 `kb/docs/coordinator/` 写的。文中的 `leader` 现在叫 `advisor`，Purpose 现在叫 `charter`；它当作基线的 `2026-11-29-architecture-refinements.md` 也在这个目录里，其中有几条定下来的和它写的不一样（比如 `notify_router` 不叫醒 Router）。每一节标题下面的引用行是消化结果：**融入**、**备选**（记在 `alternatives.md`）、**否决**（不做，只留在这里）。
>
> | 条目 | 结果 | 决定 |
> |---|---|---|
> | 一 产品坐标 | 否决，不记录 | D208 |
> | 建议 1 `working` 看静默时长 | 融入；「检测连续失败」备选 | D197 |
> | 建议 1 `waiting_user` 解耦 | 融入，改成 Question 上的时钟，保留再通知用户 | D198 |
> | 建议 1 全局静默看门狗 | 融入 | D199 |
> | 建议 2 Public Brief | 部分融入：`scope`、`do_not_touch` 字段否决；三件事写进 `charter`；团队摘要融入 | D200 |
> | 建议 3 `forward_entry` 和配对直通 | 备选，合成一件事 | D201 |
> | 建议 4 跨模型验证、验证的证据 | 融入 | D202 |
> | 建议 4 运行中热切模型 | 备选 | D203 |
> | 建议 5.1 worktree | 备选；其中「turn end 附 git 摘要」融入第一版 | D204 |
> | 建议 5.2 直聊防抢话 | 否决；只定了被打断的回合不叫醒 Router | D205 |
> | 建议 5.2 Sharded Group | 备选 | D206 |
> | 建议 5.2 `forkFromSessionId` | 否决 | D206 |
> | 三 UI | 跟随、列表显示正在做什么、模型标记融入；过滤 Thread 备选；快捷键否决 | D207 |
> | 四 快路径与长路径 | 否决 | D208 |
> | 五 刻意不采纳的四项 | 都确认不采纳 | D208 |


> 本文为独立对比分析与改进提案，**不直接改动**现有的 `foundation/`、`prd.md`、`ui/` 与 `2026-11-29-architecture-refinements.md`。
> **基准说明**：全文以 `foundation/` 叠加 `2026-11-29-architecture-refinements.md` 已收敛的五项改进（Offload 原则、`Router` `isolated`/`in-project` 双模式、`leader` 去特殊化与 `Tasks` 能力开关、普通 `Worker` 只读共享信息板 + `notify_router`、回合中三档下行控制、延续 D72）作为当前基线，只列出与新基线**互补的增量改进**及**二期演进备选**。

## 参考来源

- **Google Antigravity Swarm 官方文档**：`https://antigravity.google/docs/swarm/`
- **核心机制摘要**：
  - **角色分工**：主对话转为 Coordinator（不做具体技术活，只拆任务、派工、裁判和向用户汇报）；按文件/包/问题拆出命名 Worker（如 `@parser`、`@api-tests`，或分片组 `@fix-1..@fix-4`）；每 2~4 个 Worker 标配 1 个 `@verifier` 做对抗式 diff 审查与测试验证；另配 1 个 `@monitor` 在全员静默但任务未完时叫醒能破局的人。
  - **公开消息板（Shared Message Board）**：所有 brief（`owns`、`must not touch`、`what "done" looks like`）、跨成员提问、diff 摘要、测试结果都发到同一条公开 append-only 消息板，用 `@name` / `@group` / `@all` 提及唤醒。**禁止私聊，保证全局有序可见**；成员空闲时零 token 休眠，被提及即唤醒。
  - **Model 与 Workspace**：支持为特定 Worker（尤其是 `@verifier`）指定不同模型实现跨模型验证；支持对 `waiting` 或配额耗尽的 Worker **运行中切换模型并保留对话继续执行**；默认共享 workspace，存在并行写入冲突时由运行时给 Worker 分配独立工作副本，移除 Worker 时会删除副本，因此必须先让改动 land 再销毁。
  - **交互与可观测性**：提供 Board（实时流 + 按成员过滤 + `Follow` 自动跟随开关 + 成员视角 `New` 未读分界）、Members（实时 tool 活动 + 模型 ID + 状态分组）、Graph（提及关系图与回放），以及 CLI 快捷键（如 `Alt+J` / `Ctrl+K` 快速跳转待审批项、`@worker` 直接私聊）。
  - **多 Agent 编排光谱**：明确区分 Subagents（轻量委派）、`/boost`（单点难题对抗迭代）、`/swarm`（宽任务并行扇出 + 验证，分钟~小时）、`/teamwork`（跨天多里程碑 + 审计门禁，小时~天）。

---

## 一、产品坐标对比与现有 Foundation 的优势（保留不动）

### 1.1 产品坐标：Vibench 刚好卡在 Swarm 与 Teamwork 之间的甜点区

> **消化结果：否决，不记录（D208）。** 用户的话：这产品以后还会变的，而且没啥实际参考价值。

对照 Swarm 文档末尾的多 Agent 四档对比表，可以看到清晰的产品坐标：

- **Antigravity Swarm（`/swarm`）**：定位在分钟到小时级、能干净拆分的并行任务。极轻、立刻启动，但没有结构化 `Task` / `Decision` / `Flag` 状态，全靠一条实时共享消息板 + 三个成员状态（Active / Waiting / Killed）运转。
- **Antigravity Teamwork（`/teamwork`）**：定位在小时到天级长项目，但走得很重（前期强制 scoping interview + 独立目录 + 固定编队的 Sentinel / Critic / Challenger / Auditor 门禁）。
- **Vibench Coordinator**：叠加 `2026-11-29-architecture-refinements.md` 的 `Router` 双模式与 `leader` 去特殊化之后，刚好落在两者之间的**甜点区**——既有 Swarm 式的轻量启动和灵活派兵（不填表单、不强制建 `Task`、不强制开 `leader`），又有撑住跨天长线的结构化车机仪表盘（五个 `component` + `Thread` 持久化可 `reopen` + 多 harness 本地混编），同时避开了 Teamwork 前期重型仪式与固定审委会的笨重感。

### 1.2 现有基石中明显优于 Swarm 的五块（绝不动摇）

> **消化结果：不涉及改动。** 是对现有设计的描述。

1. **结构化 state 胜过纯消息板**：Swarm 的 Board 是扁平消息流，跑 30 分钟直观，跨天、十几条线并行时必然退化成要人自己爬楼总结的群聊。Vibench 的五个固定结构 `component`（`Status`、`Tasks`、`Decisions`、`Flags`、`Questions`）、按 Router turn 折叠的 `Thread`、按「球在谁手里」分组的 `Worker` 列表，才是 `../what-is-vibench.md` 解决信息过载的核心壁垒。
2. **Session 与身份/状态解耦**：Swarm 的 worker 一旦 `killed` 不可复活，也没有跨天 `end` / `reopen` 与 Prompt Cache 过期主动换 session（D133）。Vibench 把全部过程压进数据库与 `Thread`，靠简报跨 session 接续（`dump / load / reopen` 校验成立），长线韧性高一个量级。
3. **异步人类决策 UX**：`Question` 答题卡（带问题、影响、options、建议、可被 `Router` `cancelled`）+ `blocking` `Flag` + 「等你回答」条，比 Swarm 散落的聊天回复或终端 tool approval 更适合手机与离场场景。
4. **额度耗尽自动恢复（`waiting_system`）**：Swarm 撞 quota 后永久挂起，额度刷新也不会自己续跑；Vibench 已有 `waiting_system` + 额度重置自动恢复（见 `../claude-code-behavior.md` L3），对隔夜/跨天长线任务是巨大优势。
5. **干净的包边界与双 harness 底座**：`packages/coordinator` + `packages/sessions` + `SessionRunner`，与 Issue 解耦，且原生兼容本地订阅制 Claude Code / Codex 混编。

---

## 二、核心架构改进建议（5 项，已对齐 2026-11-29 新基线）

### 建议 1：重构 `stalled` 检测——从「静态时长定时器」升级为「活跃度判定 + 全局静默看门狗」（v1 优先）

> **消化结果：融入，三处各有改动。** `working` 看多久没有输出，另留一道很长的总时长线（D197）；下文的「检测到连续失败循环」**备选**（`alternatives.md` 第 7 条）。`waiting_user` 不标停滞、不叫醒 Router，但用户不同意全砍：时钟挂在 Question 上，Autopilot 关着时程序直接再通知用户、间隔加倍，开着时叫醒 Router（D198）。`idle` 和下文不同：只提醒一次，不标 `stalled`（D198）。全局静默的检查融入，触发条件改用「还有没做完的 Task 时，球必须在某处」表述，补了「Router 留的提醒」这一条（D199）。

#### 参考启发
Swarm 设置 `@monitor` 成员：只要团队还在推进就保持休眠，**只在整个团队全部安静、但任务尚未完成时**醒来打破僵局。

#### 当前设计的具体问题
`foundation/07-coordinator-worker.md` 与 `12-sessions-clock-faults.md` 用程序定时器替代 LLM `@monitor`，方向本身更省 token 且更确定（完全契合 `2026-11-29-architecture-refinements.md`「概念层统一，程序层做透明优化」原则），但具体规则存在三个明显漏洞：
1. **`working` 按「进入 state 的总时长 > 30 分钟」判定，误报与漏报并存**：
   - 一个认真做大型重构 + 跑完整测试套件、持续产生 tool call 的 Worker 跑 35 分钟是完全健康的，不该被误判 `stalled`；
   - 一个卡死在阻塞命令或挂起网络请求上 12 分钟零输出的 Worker 已经坏了，却要傻等到 30 分钟才被发现。
2. **`waiting_user > 10 分钟` 标 `stalled` 并反复叫醒 `Router`，会制造无意义的通知轰炸**：
   - 看 `prd.md` 时刻三：`Q2` 已经给用户发了手机通知，用户只是离开 10 分钟，系统就标 `exec-b` 为 `stalled`、叫醒 `Router` 开一条 `blocking` `F1`，**再次向手机发推送**，随后还按 20m / 40m / 80m 指数继续唤醒 `Router`。等人类回复本就是异步常态（可能跨午饭或过夜），不该与 Worker 异常混为一谈。
3. **缺少「Coordinator 级全局静默 / 死锁检测（Whole-Coordinator Stall）」**：
   - 当前只盯单个 `active` Worker。如果所有 Worker 都已归档或陷入彼此等待的静默，而 `Tasks` 里还有未完成或已 `ready` 的 `todo` `Task` 没派出去，系统不会触发任何兜底提醒——整个 Coordinator 会悄无声息地停摆。

#### 改进方案
保持零 token 的程序层确定性检测，将规则升级为两层（同时与 `2026-11-29-architecture-refinements.md` 2.2 一致，**不再为 `leader` 设 `idle` `stalled` 豁免**）：

1. **单 Worker 级停滞（拆清语义）**：
   - **`working` 停滞**：改为观测 **「距上次有效活动（新 session item / tool 事件）的静默时长」**（如 8~10 分钟无任何输出），辅以「单次 turn 超长总时长」作为更宽松的二级阈值（如 45~60 分钟，或检测到连续失败循环）。
   - **`idle` 停滞**：对所有 `role`（含已去特殊化的 `leader`）统一生效（如 10 分钟），兜底 `Router` 忘了派下一步或忘了归档。
   - **`waiting_user` 与 `stalled` 解耦**：等用户回答不标异常 `stalled`，也不反复唤醒 `Router` 开重复通知；仅在 UI 展示「已等待 X 分钟」，若需温和提醒，只在首次超长等待（例如 1 小时且用户开启时）做一次汇总提示，或在未来开启 Autopilot 时才由该计时器触发代答。
2. **Coordinator 级全局静默看门狗（由 `Router` 直接响应）**：
   - **触发条件**：`Coordinator` 状态为 `open` **且** 存在未完成 `Task`（尤其是有 `ready` 的 `todo` `Task`） **且** `active` Worker 中 `working` = 0、`waiting_system` = 0、`open` `Question` = 0 **且** `Thread` 连续安静超过阈值（如 5~10 分钟）；
   - **传递方式**：看门狗本身不做判断、也绝不绕过控制层直接点名 Worker 或直接拉起复盘 Worker，而是将「全局静默/疑似僵局」封装为一条 `system.event`（`act`）消息送入 `Thread` 唤醒 `Router`（附带当前未完成/`ready` 的 `Task` ID、各 `active` Worker 的 state 与最近活跃时间）；
   - **由 `Router` 直接响应（按轻重两条路径处理）**：
     - **直接识别并推进（无需新开 Worker）**：`Router` 被触发后做一次快速自检，很多时候能立刻意识到卡点在哪（例如漏派了某个刚 `ready` 的 `Task`、忘了跟进某个 `idle` Worker、或只需提醒既有 Worker 接着做），此时直接找到合适的现有 Worker 催促工作或下发下一步，零多余开销；
     - **按需 Offload 派发排查/复盘 Worker**：如果仅凭 `Thread` 和 `component` 信息判断不出僵局根因（需要查代码、看日志或做深度诊断），则遵循 Offload 原则，由 `Router` 决定派发一个短生命周期排查 Worker（或未来演进的复盘 Worker），或向用户开 `Question` / `blocking` `Flag`。
   - **核心原则**：看门狗只负责「零 token、确定性地发现全局静默并报信」，所有自检、催促现有 Worker、或派发排查 Worker 的决定一律由 `Router` 统一响应。

---

### 建议 2：Public Brief 三要素入只读黑板，补齐无 `Task` Worker 的边界可见性（v1 优先）

> **消化结果：部分融入（D200）。** **否决**：`scope`、`do_not_touch` 两个字段（是要维护的结构）。融入：三件事（负责什么、不能碰什么、什么算做完）写进提示词，Purpose 因此改名 `charter`，一段文字、第一行一句话、创建后不改；新 Worker 的第一条输入里附别的 Worker 的摘要，并把这条输入整理成一组固定的 key-value。

#### 参考启发
Swarm 给每个 Worker 发的 brief 是公开发在板上的，且明确包含三要素：**它负责什么（`owns`）、绝对不能碰什么（`must not touch`）、什么叫完成（`what "done" looks like`）**，让全队一眼看清彼此边界。

#### 与 `2026-11-29-architecture-refinements.md` 的协同
- `2026-11-29-architecture-refinements.md` 2.3 已决定开放普通 `Worker` 接入 `/worker` MCP 的**只读共享信息板**（`Status`、`Tasks`、`Decisions`、`Flags`）。
- 但当前 `foundation/07-coordinator-worker.md` 的 `Worker` 登记只有一句 `Purpose`，边界说明散落在各自 `Task` 的正文里，**没挂 `Task` 的 Worker 甚至没有任何公开边界**。

#### 改进方案
1. **在 `Worker` 登记与只读黑板摘要中补齐 Public Brief 边界**：
   - 创建 `Worker` 时除 `Purpose` 外，可选登记极简的 `scope`（负责什么 / `owns`）与 `do_not_touch`（不能碰什么）字段，或把 `Purpose` 规范为包含范围边界；
   - 在 `Status` 的现算摘要（及只读黑板的团队目录视图）里，每个 `active` Worker 都展示其 `name`、`role`、工作目录与简短 `scope / do_not_touch` 边界。
2. **配合黑板防污染（呼应 `2026-11-29-architecture-refinements.md` 第 3 节风险 3）**：
   - `Composer` 在 Worker 首条输入里只注入极短的「当前团队边界一行摘要」（5~10 行、~150 tokens），明确告诉它「`@exec-a` 正在改 `apps/server/`，不要碰」，避免 Worker 启动后习惯性拉取全量黑板导致上下文污染或顺手越界修别处的问题；需要详情时再按短 ID 精读只读黑板。

---

### 建议 3：补齐 `verify ↔ execute` 闭环的无损转发与二期受控直通（v1 零拷贝转发 + 二期配对直通）

> **消化结果：备选（D201）。** 用户定：转发和配对直通是一体的，要做一起做，统一放进备选，见 `alternatives.md` 第 1 条。第一版留着一个已知的缺口：`verify` 的长报告经 Router 转给 `execute` 时可能丢细节。

#### 参考启发
Swarm 禁止 Worker 私聊（保证全程公开可审计），但允许 `@verifier` 在公开板上直接 `@exec-a` 报告详细报错和行号、修完再 `@verifier` 复验，整个修复闭环里 Coordinator 零 token 休眠。

#### 在 `2026-11-29-architecture-refinements.md` 新基线下的精准定位
`2026-11-29-architecture-refinements.md` 已经通过 `Router` `in-project` 模式、`leader` 去特殊化、只读共享信息板和 `notify_router` 消除了大部分传统传话筒税，同时在 2.5 明确延续 D72（**不给 `Router` 读超长 `entry` 全文的工具**，守住 `Router` 上下文不被几千字原始输出灌满）。

在此基础上，还剩一个具体痛点与一条二期演进路：
- **v1 仍有损耗的局部场景**：当 `verify` / `review` Worker 产出很长的测试报错、diff 审查清单或复现细节并触发 `worker.turn_end` 时，由于进入 `Router` 的是截断版本，若 `Router` 自己转述给 `exec` Worker，容易丢失关键行号和报错栈。
- **为什么第一版不该急着照搬 Swarm 的「自由互 `@`」**：Swarm 没有结构化的 `Tasks` / `Decisions` / `Flags` 需要同步维护；如果第一版放任 Worker 在后台绕开 `Router` 自由互 `@`，不仅容易让左栏面板状态滞后，还可能出现两个 Worker 陷入死循环互相 `@`。

#### 分阶段改进方案
- **第一版（坚持 `Router` 单点居中 + 零拷贝透传）**：
  - 延续 `2026-11-29-architecture-refinements.md` 2.5（不让 `Router` 读全文），同时为 `Router` 提供一个极轻量的 **`forward_entry(entry_id, to_worker, note?)`** 工具：由服务端直接把指定 `worker.turn_end` 的**未截断全文**（连同附件路径）零拷贝透传给目标 Worker，`Router` 只需附一句简短指令，不把大段输出倒进 `Router` 自己的上下文；
  - 既彻底守住 D72（保护 `Router` 上下文干净），又杜绝 `verify → Router → exec` 链路中的截断转述失真。
- **二期演进备选（受控配对直通）**：
  - 如果实测中发现高频 `exec ↔ verify` 修复循环里「每轮都绕 `Router` 转一手」仍是明显延迟瓶颈，不必打破公开审计原则：可由 `Router` 在创建 `verify` / `review` Worker 时**显式授权配对**（绑定对应 `exec` 或同一 `Task`），允许它们在系统监管下直接往返；
  - 所有往返消息自动记进 `Thread`（`expects: info`，全程透明但不每轮唤醒 `Router`），直到验证通过、出现阻塞或超过硬性轮次上限（如 3 轮）时，再以 `act` 唤醒 `Router` 推进状态。

---

### 建议 4：一等公民化的「跨模型 Verifier」与「运行中热切 Model / Agent」（v1 提示词惯例 + 二期热切能力）

> **消化结果：第 1 部分融入（D202），第 2 部分备选（D203）。** 融入的：`verify`、`review` 的规范写进 `prd.md` 5.9；跨模型验证只作引导，各 role 的默认 Agent 不改；标 `done` 必须带认可它的那条 entry；`done` 不加新规则，只补「认可的人不是做它的那个 Worker」。运行中热切模型见 `alternatives.md` 第 3 条。

#### 参考启发
Swarm 把两个多模型实践写成了核心用法：
1. 默认每 2~4 个执行 Worker 配 1 个 `@verifier`，并大力主推 **Cross-Model Verification**（用不同模型审查 diff、防同模型盲区和偷删断言）；
2. 支持对 `waiting` 或撞 quota 的 Worker **保留上下文热切模型**，不用销毁重开。

#### 当前设计的空白与 Vibench 的天然优势
- Vibench 在本地原生支持 **Claude Code + Codex 双 harness 混编**（`foundation/05-composer.md`），天然比单生态产品更适合做跨模型/跨 Agent 交叉验证；但目前 `prd.md` 5.9 尚未单独沉淀 `verify` / `review` 的对抗式工作规范，`foundation/09-task.md` 对 `Task` 进入 `done` 的把关也偏松散。
- `foundation/07-coordinator-worker.md` 将 Worker 的 Agent/Model 锁成不可变快照，无法在撞 quota 或某个模型解不动卡住时热切。

#### 改进方案
1. **v1 即可落地：把「跨模型/跨 Agent 验证」写进角色规范与默认惯例**
   - 在 `prd.md` 5.9 补齐 `verify` / `review` 的对抗式规范：独立审阅 git diff、确认现有测试未被弱化或删断言、跑真实测试套件，并结合 `research-automations-and-fleet.md` 第 3 节的确定性事实核验签收；
   - 在 `Router` 提示词与 Coordinator 默认 role 配置中，鼓励多线执行时搭配跨模型/跨 provider 的 `verify` Worker（如 Claude 写代码、Codex 验证，或反之）；含代码改动的 `Task` 从 `submitted → done` 默认需过独立验证或用户确认。
   - **把验收结论关联到具体交付物。** 建议 `verify` Worker 在回复里写明验的是哪个 git commit 或哪一版产物、做了哪些检查、证据在哪里。`Router` 把 `Task` 从 `submitted` 记为 `done` 时，用现有 `links` 引用该条 `Thread` entry；从 `from` 可以查到验证者。用户直接认可时，同样引用用户确认该版交付物的原话。
   - 例如，`verify` 在 commit A 上跑完测试，`execute` 随后修补代码交了 commit B。A 的测试结果仍然可查；要把 B 记为 `done`，需要针对 B 的复验结论或用户确认。这样从 `Task` 回看就能分清哪一版通过了哪些检查。
2. **二期增强：运行中热切模型（`switch_worker_model`，分同/跨 provider 双路径）**
   - **同 provider 热切**：若同一 harness 原生支持在保留当前 session 对话的前提下切换 model，直接切换继续运行；
   - **跨 provider 热切（Claude ↔ Codex）**：正好复用 Vibench 已有的「Worker 身份独立于 `session` + 简报换 session」底座——修改 Worker 快照后开一条新 `session`，用 `Composer` 注入简报接续工作，Worker 名字、`Task` 归属和历史对话全不断；
   - 与 Vibench 已有的 `waiting_system` 额度重置自动恢复形成黄金组合：**默认等重置自动续跑（无人值守省心）+ 急着要结果或模型卡壳时可主动热切模型/跨 provider（不用干等）**。

---

### 建议 5：Worktree 隔离硬契约 + 三个轻量编排原语

#### 5.1 Workspace / Worktree 隔离：定死「归档前已 land」硬契约，再定接入时机

> **消化结果：备选（D204），选的是稳妥节奏。** 硬契约记在 `foundation/06-workspace.md`「以后」，见 `alternatives.md` 第 6 条。**其中一件融入了第一版**：Worker 每次 turn end 时程序附上 git 的事实（`foundation/03-sessions.md`）。
- **现状问题**：`foundation/06-workspace.md` 把 worktree 放到「以后」，第一版靠 Worker 自己用 Bash 建 worktree 或同目录限路径提交。在真实并行中，同目录多 Worker 容易在 `pnpm test` / `tsc` / lockfile / `.git/index.lock` 上互相撞车，野生 worktree 也无法被 Server 观测或清理，还浪费了 Vibench 主项目在 Issue 上已经打磨成熟的 worktree + git 观测能力（「worktree 以 git 为准」）。
- **不可妥协的硬契约（参考 Swarm 清理铁律）**：无论 worktree 工具在 v1.1 还是二期接入，只要系统给 Worker 分配了独立托管 worktree，就必须定死一条契约——**归档/清理 Worker 前必须由程序校验其改动已提交并 land（合入/推送/交接），否则明确警告 `Router`，绝不静默丢代码或泄漏孤儿 worktree**。
- **落地节奏二选一（待拍板）**：
  - *激进节奏（v1 / v1.1）*：在 `create_worker` 提前增加 `workspace: 'shared' | 'worktree'`（默认 `'shared'`），由 `SessionRunner` / Dispatcher 托管创建并在 `worker.turn_end` 自动附带轻量 git 摘要；
  - *稳妥节奏（二期）*：第一版维持 `foundation/06-workspace.md` 简化，先记清上述硬契约，待主循环验证稳定后统一接通 Vibench 现有 worktree 设施。

#### 5.2 三个轻量高杠杆原语
1. **直聊 `@name` 时的「防 `Router` 抢话」边界（v1 建议纳入）**
   > **消化结果：否决（D205）。** 不加 `triggered_by`，不做静音。用户定：Worker 正常结束的回合都叫醒 Router，没有例外，这是根本的规则，代价最多是它多跑一个 turn。只定了一处：被打断的回合不叫醒 Router（不管是用户还是 Router 打断的）。
   - 现状（`foundation/11-main-loop.md`）：用户通过 `@name` 或进入 Worker session 直聊时，发消息记 `info` 不叫醒 `Router`，但 Worker 回复后仍立刻以 `worker.turn_end`（`act`）唤醒 `Router`。
   - 隐患：用户点进 `exec-a` 连续多轮交互 debug 时，每轮结束 `Router` 都被立刻唤醒，轻则写多余旁白，重则自作主张下发新指令或归档 Worker，和用户抢方向盘。
   - 建议：给用户直聊触发的 `worker.turn_end` 标上 `triggered_by: user_direct`，约定 `Router` 收到后**默认只观察与同步状态，不主动插手下令或归档**（除非用户明确交回或 Worker 报告任务已完结）；可选支持用户直聊时临时静音 `Router` 对该 Worker 的自动调度。
2. **批量 / 分片派生同类 Worker 组（Sharded Group，二期）**
   > **消化结果：备选（D206）。** 见 `alternatives.md` 第 5 条 Worker group。
   - 面对同质扇出任务（如修 6 个包的单测、并行排查 4 个启动瓶颈），支持 `Router` 一次派生一组同前缀 Worker（如 `fix-1..fix-4`，共享基础指令 + 各自 slice 目标），并在 Workers 栏和 `Thread` 中按组感知与折叠，缓解十几个 Worker 平铺带来的视觉膨胀。
3. **预留 `forkFromSessionId` 上下文分叉字段（v1 接口预留，二期启用）**
   > **消化结果：否决，字段也不预留（D206）。** 这个痛点有更简单的办法：让同一个 Worker 接着做。用户由此另提了「接续一个已有的 Worker」，在 `alternatives.md` 第 4 条。
   - 参考 Swarm 允许新 worker `fork` 既有成员的对话历史。针对 `plan` 读透几十个文件后交棒给 `execute` 却要从零冷启动重读的痛点，在 `packages/sessions` 的启动参数预留可选 `forkFromSessionId`，避免后续动底层协议与表结构。

---

## 三、UI 与交互层面的改进建议

> **消化结果（D207）。** 第 1 项：按 Worker 或 Task 过滤 Thread 和过滤视角的未读分界**备选**（`alternatives.md` 第 9 条）；`Follow` **融入**，但做成默认行为，不做成开关。第 2 项**融入**。第 3 项（快捷键）**否决**，不进备选。

对照 Swarm 的 App/CLI 监控体验与 `kb/docs/coordinator/ui/`：

1. **按 Worker / Task 过滤 `Thread` + `Follow` 自动跟随开关 + 过滤视角 `New` 未读分界**（直接收口 `prd.md` 第 11 节待定项）
   - 在 `Thread` 头部或 Workers 栏每行提供一键筛选，只看与指定 Worker（或短 ID 如 `T3`）有关的块；
   - 补上 **`Follow` 自动跟随开关**：多线高频产出新 `worker.turn_end` 时，允许用户关闭跟随安心往上翻历史而不被强行滚底，并配合「上次看到这里 / `New`」未读分界线使用。
2. **Workers 列表的 `working` 行直接露出「实时动作摘要」与非默认模型标识**
   - 当前 `ui/03-workers.md` 规定 `working` 行第二行只显示 Task 现状或 Purpose，不点进 session 不知道它在读文件还是卡在跑测试；
   - 建议对 `working` Worker 第二行优先展示实时动作摘要（如 `Running pnpm test…`），并在混用 Claude / Codex 时以轻量淡字露出非默认模型/Agent，让「不打开 session 看清全局」真正成立。
3. **「待我处理」队列的驾驶舱快捷键跳转**
   - 参考 Swarm CLI 的 `Alt+J`，提供桌面端全局快捷键在所有需人类介入项（`open` `Question` → `error` Worker → `blocking` `Flag`）之间循环直达。

---

## 四、战略与提示词提醒：用好新基线打通的「快路径」与「长路径」

> **消化结果：否决（D208）。** 它要防的事已经被盖住：什么该交出去由 D185 的定义管；用户不要会干扰 Router 判断的规定；「长路径用 `isolated`」不成立，模式是用户选的。

`2026-11-29-architecture-refinements.md` 确立的 `Router` `in-project` 模式 + `leader` 去特殊化 + `Router` 可写 `Tasks`，已经从架构上打通了「快路径」与「长路径」：
- **快路径（Swarm 形态）**：用户指令目标明确、边界清楚（如「给三个 route 加校验、各开一个 Worker、再开 Codex verifier 跑测试」）→ `Router` 直接扇出并行 Workers + 跨模型 Verifier，零多余规划延迟；
- **长路径（Teamwork 形态）**：需求模糊、依赖复杂、预计跨天 → 按 Offload 原则派生短生命周期 `leader`/调研 Worker 建 `Task` 树，全面启用五个 `component` 与 `isolated` 模式做长线控制。

后续编写 `Router` 提示词时，务必把这两条路径显式做成一等惯例，防止模型机械套路化地把简单并行任务跑重。

---

## 五、刻意不采纳的设计（决策参考）

> **消化结果：四项都确认不采纳（D208）。**

以下四项 Swarm 做法结合 Vibench 定位与新基线，**明确不采纳**：

1. **绝不退化成「只有消息板、没有结构化状态」**：五个 `component`（`Status`、`Tasks`、`Decisions`、`Flags`、`Questions`）与统一 `Question` 答题卡是 `what-is-vibench.md` 的立身之本，不能倒退回纯群聊板。
2. **绝不学它的「额度用完永久静默挂起」**：Swarm 撞 quota 后不会随额度刷新自动恢复；Vibench 坚持保留 `waiting_system` + 额度重置自动续跑（`claude-code-behavior.md` L3），只在二期额外叠加「主动热切模型」作为可选加速手段。
3. **不引入独立的 LLM `@monitor` Worker**：用 LLM 轮询盯停滞成本高、不可控，还会在控制层外多出一个越级喊话的角色。改为 `packages/coordinator` 的确定性程序看门狗，发现全局静默时直接发 `system.event` 给 `Router` 统一响应（自检催现有 Worker 或按需 Offload 派排查 Worker），既零空闲 token 又保持控制权收口。
4. **近期不做 Graph Tab（提及拓扑图 + 回放）**：第一版仍以 `Router` 星型收敛为主，画通信拓扑图信息密度远不如现有的 `Task` 依赖树 + 按 state 分组的 Workers 列表。

---

## 六、采纳优先级、分期与潜在影响索引

> **已过时。** 每一项实际怎么定的见文首的表。

下表仅列出相对于 `foundation/` + `2026-11-29-architecture-refinements.md` 的**增量改动**：

| 阶段 / 优先级 | 改进项 | 核心收益 | 若采纳，将影响的文档 | 与其他调研/提案的联动 |
|---|---|---|---|---|
| **v1 · P0** | 重构 `stalled` 规则（`working` 看输出静默、`waiting_user` 去噪、新增全局静默看门狗发 `system.event` 由 `Router` 直接响应） | 消除误报与通知轰炸，补齐全局死锁兜底，且不越级绕过 `Router` | `foundation/07-coordinator-worker.md`、`12-sessions-clock-faults.md`、`prd.md` 5.6/5.8/6/10 | 对齐 `2026-11-29-architecture-refinements.md` 2.2（无 `leader` `idle` 豁免）与 `research-automations-and-fleet.md` 第 3/4 节 |
| **v1 · P0** | Public Brief 三要素（`owns` / `must not touch` / `done`）入 `Worker` 登记与只读黑板精简摘要 | 补上无 `Task` Worker 的边界盲区，降低并行越界且防黑板上下文污染 | `foundation/05-composer.md`、`07-coordinator-worker.md`、`10-components.md` | 直接补强 `2026-11-29-architecture-refinements.md` 2.3（只读共享信息板）与 3.3（防污染） |
| **v1 · P1** | `forward_entry` 零拷贝无损转发 + 直聊 `@name` `triggered_by: user_direct` 防抢话 + 跨模型 Verifier 提示词规范 | 在守住 D72 的前提下消除 `verify → exec` 截断失真，修直聊抢方向盘，放大 Claude+Codex 优势 | `foundation/08-thread.md`、`09-task.md`、`11-main-loop.md`、`prd.md` 5.5/5.6/5.9 | 与 `2026-11-29-architecture-refinements.md` 2.5（D72）互补，呼应 `research-automations-and-fleet.md` 第 3 节 |
| **v1 · P1** | UI 细节收口（按 Worker/Task 过滤 `Thread` + `Follow` 开关、`working` 实时动作与非默认模型标识、待处理快捷键） | 收口 `prd.md` 第 11 节待定项，强化驾驶舱实时感知 | `prd.md` 5.5/5.6/11、`ui/02-work.md`、`ui/03-workers.md` | — |
| **v1.1 / 二期（节奏待定）** | `workspace: shared \| worktree` 运行时原语 + 「归档前校验已 land」硬契约 + `worker.turn_end` 轻量 git 观测 | 防止并行写代码工具链碰撞与孤儿 worktree，复用 Vibench 既有设施 | `foundation/06-workspace.md`、`03-sessions.md`、`07-coordinator-worker.md`、`prd.md` 5.6/7 | 呼应 `research-automations-and-fleet.md` 第 3 节确定性 git 观测 |
| **二期备选** | 受控配对直通（`verify ↔ execute` 往返记 `info`、超轮次唤醒 `Router`）、运行中热切模型（同/跨 provider 双路径）、Sharded Group、启用 `forkFromSessionId` | 在不破坏结构化面板的前提下，进一步压低高频修复延迟、救限额并提扇出效率 | `foundation/03-sessions.md`、`04-mcp.md`、`07-coordinator-worker.md`、`11-main-loop.md` | 建立在 `2026-11-29-architecture-refinements.md` 2.3 轻量 MCP 与既有简报换 session 底座之上 |
