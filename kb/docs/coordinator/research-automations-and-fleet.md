---
created: 2026-11-27
updated: 2026-11-27
tags:
  - coordinator
  - research
  - multi-agent
---

# 调研笔记：Agent Automations 与 Agent Fleet 设计对比

对比两份外部参考与当前 `kb/docs/coordinator/` 设计（`foundation/` 与 `prd.md`），梳理值得吸收的改进方向，并记录本阶段刻意不采纳的取舍。

## 参考来源

1. **Anthropic 工程博客**：*Building effective agent automations*（Lance Martin & CJ Avilla，`https://claude.dev/blog/building-effective-agent-automations/`）
   - 场景：基于 Claude Managed Agents 的无人值守定时后台自动化（以 Daily Brief 为参考实现）。
   - 核心模式：用 persistent bookmarks 替代固定时间窗；Read-Only 与 Read-Write 记忆存储分离；发布/行动前的 Live Verification Loop；Transactional Delivery Ledger（确认送达再记账，超时记为不确定态而非盲目重试）；显式上报读取失败（拒绝 Quiet-Day Illusion）；Credential Vault / MCP Proxy；预算与执行上限护栏。
2. **`@ctatedev`（Chris Tate，Vercel）的 Agent Fleet 实践**：`https://x.com/ctatedev/status/2126180726278353288/photo/1`
   - 场景：跨数周持续运行的个人 Agent 机群。
   - 六条要点：
     - One conversation, going on 2 weeks
     - Coordinator agent with memory
     - Orchestrator agent to scale fleet
     - Each agent in its own sandbox
     - Approval system for every write
     - Fully deploymentless, on Vercel infra

---

## 我们现有设计的优势（保留不动）

在讨论改进之前，明确哪些现有基石已经验证成立，不该动摇：

- **结构化可观测性**：五个固定结构的 component（`Status`、`Tasks`、`Decisions`、`Flags`、`Questions`）、按 turn 折叠的 `Thread`、按「球在谁手里」分组的 `Worker` 列表。纯聊天形态在十几条线并行时会迅速过载，这是 Vibench Coordinator 的核心差异化。
- **Session 只是实现细节**：全部过程落在 append-only 的 `Thread` 里，任何 session 断了或换了都能靠 briefing 接上；D133 按 Prompt Cache 过期主动为 `leader` role 换 session 兼顾了成本和连续性。
- **Bookmark 驱动的事件流**：`Thread` 按 `seq` 递增、batch 记录送达游标、界面记「上次看到这里」，天然避开了 Anthropic 博客警告的「固定时间窗导致漏数据或重复处理」陷阱。

---

## 四个值得推进的改进方向

### 1. Router 故障重试的副作用账本（Transactional Ledger & Idempotency）

**参考启发**：Anthropic 博客的 Transactional Delivery Ledger——外部写操作确认回执后再记账；如果中途超时/中断，标记为不确定态（`maybe posted`）并先核对状态，绝不盲目重放。

**当前设计的漏洞**：
- 见 `foundation/12-sessions-clock-faults.md`「故障」：当前规定 Router 收到一个 batch 后如果没有得到 `router.turn_end`，就「算没送达，先原样重送一次；再不行换一条新 session，带着简报和这个 batch 重来」。
- 但见 `foundation/04-mcp.md`：Router 的 MCP 工具都是**调用即立刻生效**的（`create_worker`、`send_to_worker`、`ask_user`、`open_flag` 等都会立刻产生副作用）。
- 一旦 Router 在 turn 中途已经执行了部分 MCP 调用，随后在输出 `router.turn_end` 之前崩溃、断连或触发限流，**原样重送同一个 batch 会导致副作用重复执行**（重复创建 Worker、重复发消息、重复提 Question）。

**改进思路**：
- `foundation/04-mcp.md` 已经在入口处把每次 MCP 调用记为 `Thread` 上的 `router.call`。这个记录天然就是 **partial execution ledger**。
- 当一个 batch 中途失败需要重试或换 session 时，程序不再把它当「未送达」，而是把**本 batch 已成功执行的 `router.call` 清单与返回值**一并拼进重试上下文，明确告知 Router 刚才中断前做到了哪一步，要求它接着对账/收尾，而不是重做已生效的动作。
- 关键写工具同时在服务端考虑基本幂等/防重保护（例如短时间内对同一 Worker / Question / Flag 的重复创建返回明确提示或既有对象）。

---

### 2. 重新审视「双脑拆分」：`Router + Leader` vs `Coordinator + Orchestrator`

**参考启发**：`@ctatedev` 将上层拆成 **Coordinator agent with memory**（面向人，维护跨周单一对话、长期记忆与意图）和 **Orchestrator agent**（面向机群，负责扩缩容和调度并行 Workers）。

**当前设计的结构性张力**：
- 目前我们按「能否读项目、有无内置工具」拆成了两层（`foundation/01-overview.md`、`05-composer.md`、`09-task.md`）：
  - `Router`（默认 Sonnet，无内置工具、不进项目、读不到 Worker 超长回复全文）同时承担**面向人的对话入口**、**所有 `worker.turn_end` 的总汇流点**、**全部调度动作的执行者**以及 **4 个 component 的写入者**。
  - `Leader`（默认 Opus，进项目只读 + Bash）负责读代码、做技术判断、写 `Task` 内容，但**没有调度权**，只能以自然语言建议的形式交回给 `Router` 转译执行。
- 由此带来两个隐患：
  1. **「盲人传话筒」延迟与信息损耗**：只要 `Worker` 回复超长或涉及代码判断，流程就变成 `Worker → 截断进 Router → 转发 Leader → Leader 写建议文本 → 回 Router 翻译成工具调用 → 发给下一个 Worker`。懂代码的强模型没有手，有手的轻量模型看不见代码和全文。
  2. **两种频率的职责混在一条 `Thread` 里**：用户关心的是低频、高抽象的意图与决策；机群运转产生的是高频、高噪音的 `worker.turn_end`、`stalled` 巡检、review→fix 往返。随着并行 Worker 增多或运行周期拉长，噪音会持续冲刷 `Router` 的上下文和主 `Thread`。

**改进与演进思路**：
- **短期（不推翻 v1 骨架，消除传话筒税）**：
  - 评估让确定性的 Fast Path 吸收更多机械流转（例如常规重试、状态同步），减少纯传话式的 Router turn；
  - 评估 `Leader` 是否能产出更结构化的调度建议（或在授权边界内减少二次转译），以及 `Router` 选型（是否坚持 Sonnet，见 `kb/notes/deepseek-harness-notes.md` 里关于决策质量的顾虑）和按需读原文的能力。
- **长期（对齐 `requirements/long-running.md` 与「跨周单一对话」）**：
  - 认清当前设计的单个 `Coordinator`（绑定单项目、单目标、有 `end`）在形态上其实更接近一个 **Mission / Project Orchestrator**。
  - 未来若要演化出跨项目、持续数周的个人总管，可以在现有项目级 Coordinator 之上再长出一层带长期 Memory 的顶层 Coordinator，把「人的长期对话」与「单个项目的机群编排」解耦成两个不同频率的层级。

---

### 3. 确定性事实核验与消除「静默故障」（Live Verification & No Quiet-Day Illusion）

**参考启发**：Anthropic 博客的 Verification Loop（行动或向用户汇报前，对照 live source 复核，避免用过期的缓存断言消耗用户信任）和「拒绝 Quiet-Day Illusion」（数据源/连接不可读时必须显式报错，绝不伪装成「今天没事发生」）。

**当前设计的短板**：
- Vibench 主项目在 Issue worktree 上早已沉淀出硬规则：**「worktree 以 git 为准……成败看 git，不看 Agent 怎么说」**。
- 但在 `kb/docs/coordinator` 里，这一原则丢失了：`foundation/09-task.md` 中 `Task` 变成 `submitted` 或 `done`、开 `Flag`、提 `Question`，完全依赖 `Router`（或 `Leader`）阅读 `Worker` 自己写的自然语言回复（甚至还是截断后的版本）。
- 向用户手机发高优通知（`Question`、`blocking` 的 `Flag`）之前，也没有针对 live 状态的复核；监控链路本身（Dispatcher 离线、事件流停滞、状态观测过期）也缺少与健康 `idle` 区分的显式状态。

**改进思路**：
- **在 `worker.turn_end` 和 `Status` 上注入确定性观测（Fast Path）**：当 Worker 回合结束进入 `Thread` 时，由程序自动附带轻量的真实环境快照（例如所在目录/分支的 `git status` 摘要、新增 commit、是否有未提交改动、关键命令退出码），让 `Router` 和 `Leader` 基于事实而非纯口述做判断。
- **关键节点复核**：`Task` 从 `submitted` 进入 `done`、或发出 `blocking` Flag / `Question` 推送前，提示词和工具应尽量核对最新事实（例如对应问题是否已被其他 Worker 解决、代码是否真已落盘）。
- **显式表达「不可观测」**：Dispatcher 断连、心跳超时或观测陈旧时，界面和系统事件明确标为 `unobserved / stale`，不静默回退成看似正常的 `idle`。

---

### 4. 撑住跨周长线运行的底座：Memory 分层、简报扩展性与硬护栏

**参考启发**：
- Anthropic 博客：将记忆拆为 **Read-Only Store**（用户偏好、行为规则、硬边界，Agent 不可改写，防指令漂移和间接 Prompt Injection）与 **Read-Write Store**（运行态、书签、账本）；并为后台自动化配置硬性的 **Budget / Turn Caps**。
- `@ctatedev`：**One conversation, going on 2 weeks** + **Coordinator agent with memory**。

**当前设计的短板**：
1. **缺少权限分层（防指令漂移）**：目前五个 component 全部是「Agent 写、用户只读」（`foundation/10-components.md`）。`Status.goal` 和记录用户决议的 `Decisions` 均由 Router 写入，且未明确 `Decisions` 是否不可修改/删除。长周期运行后，Router 的上下文衰减或误判可能悄悄改写 `goal` 或弱化早期决议。
2. **缺少跨任务/跨周的长期 Memory，且 `briefing` 撑不住长周期规模**：
   - `foundation/12-sessions-clock-faults.md` 规定 Router 简报「用户的话和 Leader 的回复不管多早都留全文，超出预算时才从最早的压起」，Leader 简报塞入「全部 `Task`（含说明）+ `Decisions` + 前任回复」。
   - 运行 1~2 周（数十个 `Task`、数百条 `Thread` entry）后，全量拼简报会迅速挤爆上下文并拉低质量；`kb/notes/deepseek-harness-notes.md` 里重点圈出的 **Inline & Spill + Chain of Recall** 目前只落成了「截断 + 按短 ID 读取」，缺少检索召回和沉淀长期经验（项目惯例、用户工作习惯、踩坑记录）的 Memory 层。
3. **缺少程序层硬护栏（Circuit Breaker）**：目前只有 `stalled` 提醒（间隔翻倍）。一旦用户离开数小时或未来开启 Autopilot，如果出现 `Router` ↔ `Leader` 反复互踢、失败任务死循环重试、或并行开出过多高成本 `Worker`，没有硬上限能及时刹车。

**改进思路**：
- **数据权限三分**：
  - **User-owned / Agent Read-Only**：用户偏好、项目/Coordinator 硬约束、经用户确认的 `goal`（Agent 可提议修改，不可静默覆写）；
  - **Append-Only Immutable**：`Thread`、`Decisions`（只能追加新决议声明取代旧决议，不可原地篡改或删除）；
  - **Agent Read-Write**：`Status.summary / next`、`Tasks`、`Flags`、工作笔记。
- **简报预算化 + 召回工具 + 长期 Memory**：
  - 对已完成/已归档的 `Task` 和旧 `Decision` 做折叠摘要，不再全量塞进 Leader 简报；
  - 补齐 `search_thread` / `recall` 类按需检索工具，真正落实 Inline & Spill 与 Chain of Recall；
  - 为长期 Memory 预留位置（区分单次任务状态与跨周期沉淀的项目/用户记忆）；未来做「离开期间的摘要」和「复盘」时同样采用 bookmark（`from_seq` → `to_seq`）而非固定时间窗。
- **程序层硬熔断**：在 `packages/coordinator` 层面加可配置的硬护栏——最大同时 `active` 的 Worker 数、无人介入时连续自动 turn 上限、单任务连续失败重试上限（触发后自动暂停并开 `blocking` Flag 通知用户）。

---

## 本阶段刻意不采纳 / 延后的两项（决策记录）

以下两点在两份参考中很突出，但结合 Vibench 当前阶段与目标用户现实，**明确选择不纳入当前设计**，避免后续讨论反复拉扯：

1. **不做「每个 Agent 独立沙箱（Sandbox）+ 全写操作审批网关」**（来自 `@ctatedev` & Anthropic）
   - **理由**：完整沙箱隔离和细粒度写审批网关实现复杂度高，会显著拖慢 Coordinator 前期的架构验证和落地节奏，在当前定位下的投入产出比不高。现阶段维持轻量约束（D42）与已有工作区方案，后续按真实痛点再考虑是否补充轻量 worktree 工具。
2. **不放弃本地 Harness，坚持让 Router 与 Worker 兼容订阅制 Harness**（对照 `@ctatedev` 的 deploymentless / 云端 API loop）
   - **理由**：绝大多数真实用户并没有单独可用的 API key，只有订阅制的本地 harness（Claude Code / Codex）。把本地 harness 跑通不是“权宜妥协”，而是产品必须正面解决的客观核心场景。
   - **兼顾演进**：架构上继续保持 `foundation/01-overview.md` 定下的边界——Router 的 agent loop 与 Coordinator 核心逻辑解耦、全部状态落在 `Thread` 与 component 里；先把本地 harness 路径做扎实，同时为将来接入自研原生 agent loop 或云端控制面留出干净的替换接口。
