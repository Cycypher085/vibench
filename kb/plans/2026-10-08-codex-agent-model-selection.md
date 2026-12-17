---
created: 2026-10-08
updated: 2026-10-09
status: completed
tags:
  - codex
  - agent
  - model-selection
  - issue
  - plan
---

# 接入 Codex，支持在 Issue 和 Plan 执行时选择 Agent 与 Model

> 状态：2026-10-09 P1、P2、P3 全部完成。Claude 与 Codex 共用 Agent 抽象层，设备能力目录、Issue 默认选择、会话快照和 Plan 执行覆盖已实现。模块测试、真实联调、Storybook 和双 Agent 页面验收通过，原生模型 / effort、三种同 Issue 执行交接及逐字输入均已核对，验收资源已清理（P1 记录（私有归档 2026-10-09-codex-agent-model-selection-p1.md）、P2 记录（私有归档 2026-10-09-codex-agent-model-selection-p2.md）、P3 记录（私有归档 2026-10-09-codex-agent-model-selection-p3.md））。
> 优先级：2026-10-08 用户确定的下一件事，优先于 M2 剩余工作和看板任务。

## 背景与目标

本计划开始时，Vibench 只支持 Claude Code。用户希望接入本机 Codex，并能在 Issue 上选择 Agent 和 Model；执行 Plan 时也能选择，允许规划与执行使用不同的组合。

典型场景是使用 Claude Code 生成、修改和审阅 Plan，确认后交给 Codex 的指定模型执行。用户也可以直接创建由 Codex 执行的 Issue。

本需求扩展了原 MVP PRD 中“只支持 Claude Code”的范围，同时保留现有 Claude Code 的使用能力。

新增 Agent 前先建立 **interface → implementations** 的调用边界：UI、HTTP API 和通用业务流程使用同一套操作与数据结构，Agent 特有的调用参数、事件格式、提问及规划协议封装在各自实现中。P1 就让现有 Claude Code 全链路走这个边界，不能只定义一组尚未被调用的接口。

## 已确定的核心需求

### Issue 选择 Agent 和 Model (with effort)

- Issue 本身可以选择 Agent 和 Model (with effort)，Agent 至少包括 Claude Code 和 Codex。
- 创建、编辑草稿时可以选择；直接执行的 Issue 使用所选组合启动。
- Model 选择与 Agent 对应，切换 Agent 后不能保留不兼容的模型而继续启动。
- 开启规划模式时，需要明确所选 Agent 的规划能力，不得静默按普通执行处理。
- Issue 的选择作为新会话的默认配置，每条会话保留自己实际使用的组合。

### 执行 Plan 时选择 Agent 和 Model

- 执行前可以查看并选择 Agent 和 Model，不受生成该 Plan 的组合限制。
- 支持同一个 Agent 更换执行模型，以及不同 Agent 之间的规划与执行交接。
- 执行用户确认的指定版本，Plan 原文保持不变。
- 执行会话与规划会话、Plan 版本之间的关联可追溯，原有版本和批注历史仍可查看。
- 执行 Plan 时默认沿用规划会话的组合；本次覆盖仅影响执行会话，不自动修改 Issue 默认配置。

### 会话操作与可见性

- Codex 接入覆盖启动、流式输出、工具状态、追加消息、打断、恢复与错误展示。
- 用户能看清每条会话实际使用的 Agent 和 Model；历史中无法确定的模型不伪造补填。
- 恢复会话不能意外切换 Agent 或模型配置。
- Codex 的提问与规划能力需要明确首期支持范围；不支持的操作有明确反馈。
- 未安装、未登录、模型不可用或选择不兼容时说明原因，不静默换用其他 Agent 或模型，不丢失用户已填写的内容。

### 兼容现有使用

- 旧 Issue 数据迁移时全部设置为 claude code + opus 5.5
- Claude Code 的提问、Plan 审阅、执行和重启恢复流程不退化。
- 用户输入与 Plan 原文继续遵守原样传递的约定。

## 设计原则与决策

### 划分原则

每个 Agent 的实现分成两半：**Dispatcher 的 Driver 按原生协议把命令执行对；Server 的 Adapter 理解原生事件、编码回答。** 通用业务（Issue、会话状态、Plan 版本、恢复决策）在 Server，只依赖接口。

Paseo 的 daemon 是单进程，一个 provider adapter 同时负责传输和翻译。我们不照搬，原因有三：

- Dispatcher 是编译好的二进制，重启会结束所有会话。传输细节很少改，理解与决策经常改；翻译放在 Dispatcher，每改一次时间线的显示都要重启它。
- Server 在同一事务里保存原始事件和派生视图，重放靠 seq 去重。Paseo 的原生历史读取、`streamHistory`、`run()` 结果聚合我们都用不上。
- 一个用户、两个 Agent，Plan 审阅是一等业务对象；Paseo 面向多 provider、插件和 profile，Plan 只是权限请求的一种。

Paseo 给我们最重要的一条经验是：接口类型保证不了打断是否生效、事件顺序、终态是否完整、恢复时会不会误建新会话，接入的工作量主要在这些行为契约上。所以本 plan 的接口尽量小，契约写在接口注释和共用的契约测试里。

### 2026-10-09 定下的决策

| 决策 | 内容 | 理由 |
|---|---|---|
| 分期 | 保持 P1 → P2 → P3 | P1 只做契约与 Claude 迁移，Claude 不退化最容易单独验证 |
| 打开会话与提交输入分开 | Driver 的 `create` / `resume` 只打开原生会话；首条和后续输入都走 `send`，用同一套受理结果。对外“创建并启动 Issue”仍是一次操作，由 Dispatcher 的 SessionManager 编排 | 进程启动、原生会话就绪、输入受理是三件事，混在一起会影响“首条消息是否送达”和启动中打断的判断 |
| interrupt 只表示受理 | `interrupt()` resolve 表示打断请求被受理；回合是否结束由随后的原始事件表达，Server 按事件确认（现有 `interruptPending` + turn_end 的做法） | 不照搬 Paseo“返回时回合已不能继续运行”的强承诺 |
| start / steer 由 Codex Driver 决定 | `session.send` 的意思是“把这条消息交给 agent”；Codex Driver 按实时回合状态选 `turn/start` 或 `turn/steer`，打断进行中时等回合结束再开新回合 | Dispatcher 手里的回合状态最新；Server 不接触 Codex 的 turn ID；与 Claude SDK 用队列处理运行中输入是同一层次 |
| 只用 completed item | Codex 在初始化时退订 delta 通知，时间线按完整内容显示 | Claude 现在也不流式（没有开 `includePartialMessages`）；省掉增量文本的状态和“全文与拼接不一致”的处理，事件量小得多。以后要流式，两个 Agent 一起做 |
| 统一数据模型在现有 `ItemData` 上补全 | 不另起 `AgentFact` 一套；补请求的业务类型、统一提问、观测模型（见“统一数据模型”） | 现有 `session-view.ts` 的时间线模型已经与 Agent 无关，只有 request 还带着 Claude 的工具名和原生输入 |
| Codex Plan 由 Server 生成请求项 | Codex 回合成功结束且带有 completed plan item 时，Server 生成一个没有原生请求的 `kind=plan` 请求项并建版本；批注以消息发出 | 和 Codex 自己的终端在规划结束后弹出“要不要执行”的提示是同一回事；版本状态、时间线卡片、Issue 的“等你处理”状态都能复用，不用改 Plan 版本的结构 |
| 交互只有三种 | 回复原生请求、发一条消息、打断后再发 | 不做通用的工作流描述语言 |
| 配置快照、恢复句柄、运行上下文分开 | 见“配置、恢复句柄与运行上下文” | 恢复只用已存快照；不照搬 Paseo 启动时重新合并 provider 默认值的做法 |
| 能力目录按设备和 Agent | 分“实现支持 / 设备当前可用 / 这次操作能否执行”三层；查询合并、整次探测一个超时、取消后清理进程；不按项目查 | Codex 0.161.0 的 `model/list` 没有 cwd 参数；真正的保障是启动时核对原生响应 |
| 模型被改道只显示 | Codex 的 `model/rerouted` 在时间线和会话上醒目显示，不自动打断 | 已满足“不静默换模型”；要不要打断由用户决定 |
| 测试分三类 | Driver 共用契约测试、Adapter 用 fixtures 测、业务流程用两种原生形态各跑一遍 | 见“测试结构” |

不借鉴 Paseo 的：插件 SDK 与桥接、ACP 基类、动态 provider、profile 继承与身份包装、任意 `providerOptions` 与深度合并、通用配置表单、导入原生会话、原生归档、revert、slash command、按工作区缓存目录、权限的 actions / suggestions、`followUpPrompt`。这些解决的是多 provider 产品的扩展需求。

从上一版 plan 删掉的：通用的事实与操作描述体系（`AgentFact[]`、可持久化的解释状态、可扩展的 `InteractionPlan`）、Adapter 契约套件、静态依赖检查、按项目查询目录、单独的“运行时观测”配置层、Server 决定 start / steer、reroute 自动打断、用临时进程只读 `thread/read`、`clientUserMessageId` 幂等。

## Agent 抽象层

### 边界与调用路径

```mermaid
flowchart LR
  UI[Web UI] --> API[统一 HTTP API]
  API --> Business[Server 通用业务]
  Business --> Adapter[AgentAdapter]
  Adapter --> ClaudeAdapter[Claude]
  Adapter --> CodexAdapter[Codex]
  Business --> Gateway[Dispatcher 网关 / 共享协议]
  Gateway --> SM[SessionManager]
  SM --> Driver[AgentDriver]
  Driver --> ClaudeDriver[Claude SDK]
  Driver --> CodexDriver[Codex App Server]
```

逻辑路径是 **UI → API → Agent 抽象层 → 对应 Agent**，实际仍经过 Server / Dispatcher 的 WS。返回方向是 Driver 原样上报 → Server 的 Adapter 解释 → 通用业务落库、推送 → UI。

| 层 | 负责 | 不应出现 |
|---|---|---|
| Web / HTTP | 统一的创建、发送、打断、恢复、回答、审阅、执行入口；读业务类型和统一数据 | Agent 专属路由、原生参数、按工具名判断提问或 Plan |
| Server 通用业务 | Issue / 会话状态、配置快照、Plan 版本、交互执行、恢复与重试决策 | `if (agent === 'codex')` 一类分支、原生消息解析、原生回答编码 |
| Server Adapter | 原始事件 → 视图与状态变化；原生请求 → 业务请求；回答与批注 → 交互 | 读写数据库、发命令、推进 Issue 或 Plan 的状态 |
| Dispatcher Driver | 启动与恢复进程、发送、回答、打断、停止、原样上报、资源清理 | 判断是否生成 Plan 版本、替用户回答、自动继续或重试 |
| `packages/protocol` | 两端共用的命令、事件与结果 | SDK 依赖、Agent 实现、Web 的业务状态 |

两侧各有一个静态 registry，按 Agent ID 选实现；Agent 判别只出现在 registry、协议校验和实现内部。

### Dispatcher：AgentDriver 与 AgentSession

```ts
// apps/dispatcher/src/agents/interface.ts（Bun）
interface AgentDriver {
  readonly agent: AgentId;
  /** 是否安装、版本、是否登录、模型目录。整次探测一个 deadline，取消或超时后清理自己启动的进程。P2 起。 */
  inspect(signal: AbortSignal): Promise<AgentInspection>;
  /** 新建原生会话。resolve 表示可以接收输入；不发送任何输入。 */
  create(options: OpenOptions, onEvent: EventListener): Promise<AgentSession>;
  /** 按恢复句柄打开原有会话，使用已存配置。失败时不新建替代会话。 */
  resume(handle: ResumeHandle, options: OpenOptions, onEvent: EventListener): Promise<AgentSession>;
}

interface OpenOptions {
  role: SessionRole;
  cwd: string;
  planMode: boolean;
  model?: string; // P3 起新会话必有
  effort?: string;
}

interface AgentSession {
  /** resolve：原生端已受理这条输入；reject：确定没有受理。原文逐字。 */
  send(text: string): Promise<void>;
  /** resolve：打断请求已受理。回合是否结束看随后的原始事件。 */
  interrupt(): Promise<void>;
  /** 回答仍挂起的请求。response 是原生响应体，由 Driver 校验。 */
  answer(requestId: string, response: JsonObject): Promise<void>;
  /** 进程（含其工具子进程）确认退出、exited 发出后才 resolve。 */
  stop(): Promise<void>;
}
```

事件沿用现有的 `spawned | started | message | request | request_cancelled | exited`，字段改成中性的名字：`started` 带 `agentSessionId`、`cwd`，可选的 `model`（打开时原生端已报告的）和 `transcriptPath`；`message` 是原样的原生消息；`request` 带 Driver 生成的 `requestId`、原生的 `name`、可选的 `toolUseId` 和原样的 `input`。

SessionManager 收到 `session.start` 时先 `create` 或 `resume`，有 prompt 再 `send`；命令成功表示会话已打开且首条输入已受理，失败时区分“打不开”和“首条输入没被受理”。

**行为契约**（每个实现都要通过的共用测试）：

1. **事件顺序**：有自己的进程时 `spawned` 最先；`started` 在任何 message / request 之前，早到的原始事件先暂存，再按原顺序发出，不丢；`exited` 最后且只有一次。
2. **打开失败**：`create` / `resume` 失败时，Driver 确认自己启动的进程已退出再 reject，不发出 `started`。`resume` 失败不新建替代会话。
3. **send**：受理才 resolve，确定没受理才 reject；超时或断连属于不确定，不自动重发。发生在 `interrupt` 之后的 send 不会并入被打断的回合。
4. **interrupt**：空闲时是 no-op；回合结束由原始事件表达；被打断回合里挂起的请求以 `request_cancelled` 撤回。
5. **answer**：请求已撤回时报 `request_not_found`。不认识的原生请求原样上报，由 Server 决定怎么回，Driver 不自行回成功。
6. **stop**：并发调用合并；先请求退出，限时后强杀；关闭失败时保留 PID 与所有权，不为同一会话另起进程。

Claude 的“不带 prompt 打开、再发送”要在 P1 先用真实 claude 测：现有“恢复时不带 prompt”的路径已经是先打开、再等输入，新建会话走同一条路；新会话的 ID 可以等首条消息后的 `system/init`，也可以用 SDK 的 `sessionId` 选项预先指定（`sdk.d.ts` 的 `Options.sessionId`）。“打开成功、首条发送失败后再恢复”也要测。实测与现有语义不同时，以不改变 SDK 现有用法为准调整 Claude 实现，对外的受理语义不变。

### Server：AgentAdapter

```ts
// apps/server/src/agents/interface.ts（Node；纯函数，不读写数据库、不发命令）
interface AgentAdapter {
  readonly agent: AgentId;
  /** 实现支持什么：plan 模式、结构化提问、side 角色。Codex 按 P2 实验结果声明。 */
  readonly capabilities: AgentCapabilities;
  /** 一个原始事件带来的视图和会话状态变化。 */
  deriveView(event: SessionEvent, context: ViewContext): DerivedView;
  /** 原生请求 → 业务请求：提问（统一题目）、plan（原文）或其他。 */
  readRequest(name: string, input: JsonObject): RequestBody;
  /** 用户的回答、对 plan 的批注 → 怎么交给 agent。 */
  answerQuestion(request: RequestView, submission: Submission): Interaction;
  revisePlan(request: RequestView, review: Review): Interaction;
  /** Server 决定不支持的请求（P2：secret 提问、审批、elicitation）→ 拒绝或取消。 */
  declineRequest(request: RequestView, reason: string): Interaction;
}
```

- `ViewContext` 只放解释需要的已存状态（现有的 `interruptPending`、`resumed`，加上原生会话 ID），不传事务、服务或整行会话。
- `DerivedView` 在现有的 items、toolResults、cancelledRequests、detachedRequests 之外，加上回合状态（进行中 / 已结束）、后台任务数、观测到的模型、Plan 候选。现有 `messageChanges`、`isTurnEnd`、`backgroundTaskCount` 里的 Claude 判断都收进 Claude Adapter。
- Adapter 只报告事实。什么时候建 Plan 版本、Server 生成的请求什么时候作废、能不能审阅或执行，由通用业务决定，规则只写一份。
- 通用的拼接规则（批注的引用格式、执行 prompt）留在业务层；Adapter 只加 Agent 专属的部分，例如 Claude 拒绝工具时的说明句、detached 时的说明前缀。

### 统一数据模型

| 数据 | 现状 | 改成 |
|---|---|---|
| request 项 | `toolName` + 原生 `input`，Web 按 `toolName === 'AskUserQuestion'` 分支 | 加业务类型 `kind: 'question' \| 'plan' \| 'other'`；提问带统一题目；`native: false` 表示没有原生请求、回答以消息发出（Codex Plan 用）；原生名字只用于显示 |
| 提问 | Claude AskUserQuestion 的格式，回答按题目序号 | 题目有稳定 ID（Claude 用序号，Codex 用原生 id）、header、题干、选项、单选 / 多选、能否自填、是否阻塞；回答按题目 ID 提交；已存的旧回答按序号兼容读取 |
| Plan | 版本挂在 ExitPlanMode 请求上 | 结构不变：版本始终挂在 `kind=plan` 的请求上，请求可以是原生的（Claude）或 Server 生成的（Codex） |
| 文字与工具 | `assistant_text` 全文；`tool_call` 以 `toolUseId` 关联结果 | 不变；Codex 用 item id。只用完整内容，不需要增量字段 |
| 回合、进程、受理 | 已经分开：turn_end、`session.ended`、user_message 的送达状态 | 写进契约：不从回合结束推断进程结束；受理只看命令结果。命令超时或与 Dispatcher 断连时，送达标 `unknown`（现在标 `failed`），要不要重发由用户决定 |
| 模型 | `session_started` 项带 Claude init 里的 model | 会话加“观测到的模型”，由 Adapter 从原始事件读出（Claude 的 init 消息、`started` 带的 model、Codex 的 `model/rerouted`），未知就空着；改道作为时间线上的一项 |

### 交互的执行

```ts
type Interaction =
  | { type: 'respond'; response: JsonObject }                               // session.answer
  | { type: 'message'; text: string; origin: MessageOrigin }                // session.send
  | { type: 'interrupt_then_message'; text: string; origin: MessageOrigin }; // session.interrupt，再 session.send
```

通用业务用固定的流程执行：先核对请求仍在等、把用户提交的内容存下，再发命令；中途失败保留用户的输入供重试，不自动重跑已经发出的步骤。`interrupt_then_message` 依赖 send 的契约（打断之后的 send 开新回合），Server 不需要专门等某个事件。

| 情形 | Claude | Codex |
|---|---|---|
| 回答提问 | `respond`：allow 加 answers | `respond`：按题目 ID 的 answers |
| 只写整体想法 / 带评论 | `respond`：deny 加拼好的文字 | P2 实验在 `interrupt_then_message` 和“空 answers 回复后再追加消息”之间选定；选后者时再加一种交互 |
| 批注 plan | `respond`：deny 加拼好的批注 | `message`（请求 `native: false`），不加说明前缀 |
| 请求已 detached | `message`：Server 的说明前缀 + 拼好的文字 | 同左，用 Codex 专用的说明文案 |

### 配置、恢复句柄与运行上下文

- **配置快照**（会话）：agent、model、effort、role、planMode。新会话创建时固定；失败重试、追加、恢复只读它。现有 `prepareStart` 会重用出错会话的行，改造时不能用 Issue 的新默认值覆盖它。
- **恢复句柄**：agent + `agentSessionId`（现在的 `claudeSessionId` 改名），只由对应实现解释。首期不加扩展对象或格式版本。
- **运行上下文**：进程代次、挂起的 RPC、取消信号、环境变量、日志，只在 Dispatcher 内存里，不持久化，不进快照。
- **观测**：会话上观测到的模型和时间线上的改道项。
- **Issue 默认值**（P3）：agent、model、effort，只在创建新会话时解析。

### 能力目录（P2）

| 层 | 来源 | 用途 |
|---|---|---|
| 实现支持 | Server registry 里每个 Adapter 的静态声明 | 界面显示哪些选项，例如 Codex 能不能开 plan 模式 |
| 设备当前可用 | `agent.inspect`：是否安装、版本、是否登录、模型目录（ID、显示名、是否默认、支持的 effort、默认 effort） | 选择器 |
| 这次操作能否执行 | 启动前 Server 按前两层校验；Driver 在 create / resume 时核对原生响应，不一致就失败 | 最终判断 |

Server 的目录服务按设备 + Agent 缓存最近结果和检查时间；相同的查询并发时合并成一个在途命令；支持强制刷新；离线时保留上次结果并标为过期。一次查询共用一个 deadline，取消时 Dispatcher 清理探测进程。不按项目查：Codex 0.161.0 的 `model/list` 没有 cwd 参数，按项目查就得在每个项目目录各起一个探测进程，而启动时的核对已经兜底。Claude 的目录要开一个 query 才能读 `supportedModels()`，读完就关。`hello.claude` 不再是“设备可用”的唯一依据。

### 协议改动

P1（破坏性改动，升级 `PROTOCOL_VERSION`）：

- `session.start` 加 `agent`、`effort`；`resumeClaudeSessionId` 改成恢复句柄 `resume.agentSessionId`；`prompt` 仍可选。
- `session.started` 的 `claudeSessionId` 改为 `agentSessionId`；Claude 专属的 `permissionMode` 改由 Claude Adapter 从原始 init 消息读。
- `session.message` 的消息放宽成任意 JSON 对象（Codex 的通知没有 `type`）。
- `session.request` 的 `toolName` 改为中性的 `name`。
- `session.answer` 的 `decision`（Claude SDK 的形状）改为不透明的 `response`，由 Driver 校验。
- 升级后的 Dispatcher 把磁盘上还没被确认的旧格式事件转换后再发，seq 和关联不变。

P2：新增 `agent.inspect` 命令；补 Codex 原始通知和请求的示例消息。

顺序照 AGENTS.md：示例消息和测试 → zod → `pnpm gen:schema`，单独提交并写明原因。

### 目录与测试结构

```text
apps/dispatcher/src/agents/   interface.ts、registry.ts、claude/（迁入现有 claude/）、codex/（P2）
apps/server/src/agents/       interface.ts、registry.ts、claude/（从 session-view、question-answer、plan-review 拆出）、codex/（P2）
```

| 类 | 测什么 | P1 / P2 |
|---|---|---|
| Driver 契约 | 上面 6 条契约，同一套用例跑 fake、Claude、Codex | P1：fake 和 Claude（注入 fake SDK，或在真实 claude 测试里跑同一套，取成本低的）；P2：Codex 用可控的 fake transport |
| Adapter fixtures | 从真实会话取的原始事件 → 视图、业务请求、交互；拼出的文字逐字断言 | P1 Claude；P2 Codex |
| 业务流程 | 提问回答、Plan 批注与执行、打断、恢复、失败重试，分别用两种原生形态的事件驱动，断言业务结果相同 | P1 第二种形态用 fake Adapter；P2 换成 Codex |

另有现有的联调检查和验收走查。不做：Adapter 契约套件（两边输入格式不同，契约只剩类型检查）、静态依赖检查、“投影重建与实时一致”的检查（没有重建投影的功能，`deriveView` 只在 ingest 时调用，重放靠 seq 去重）。

## 配置选择与模型

- 首期只在草稿上编辑 Issue 默认值；执行 Plan 有独立的覆盖入口，默认取规划会话的组合，只写进执行会话，不改 Issue 默认值。不提供运行中切换 Agent / Model / Effort。
- 规划会话的模型未知（历史会话）时，执行 Plan 的选择器要求先选并确认，不拿 Issue 的迁移默认值冒充当时的模型。
- 切换 Agent 或 Model 后重算 effort 候选；提交不能带着旧 Agent 的 model / effort；离线或目录过期时保留草稿上的选择，启动时报出具体原因。
- 新会话把默认 effort 解析成具体值保存，再显式传入；能力端不能确定默认值时要求用户选，不显示成固定值。
- Claude 的目录来自已安装 SDK 的 `Query.supportedModels()`（`ModelInfo.value`、`resolvedModel`、`supportsEffort`、`supportedEffortLevels`）；`Options.effort` 已有，现有驱动只传了 model，P1 补上 effort。新会话保存解析后的明确模型 ID，不用会随升级变化的 `opus` 别名。
- Codex 的目录来自 `model/list`，细节见 [Codex App Server 接入细节](../notes/2026-10-09-codex-app-server-integration.md) 第 4 节。
- 不做客户端模型回退；未知的自定义 provider 明确报告，不悄悄改用默认 provider。

### 旧数据迁移

- **P1**：会话加 `agent='claude'`，`claudeSessionId` 改名 `agentSessionId`。
- **P3**：所有旧 Issue 的默认值设为 `agent='claude'`、`claude-opus-5-5`（实施前用 `agent.inspect` 确认这个 ID；账号不可用时保留选择并报错，不降级）。旧会话不补 model / effort，除非有历史 init 证据；恢复旧会话不为了填空值而强制改成 Opus 5.5。Issue 的新默认值不反写历史会话。
- 迁移的保护和演练遵守 `apps/server/AGENTS.md`，保留 Issue、会话、Plan 版本和批注的全部关联。

## Codex 接入要点

细节、实测结果、时序约束和 Paseo 源码索引都在 [Codex App Server 接入细节](../notes/2026-10-09-codex-app-server-integration.md)。这里只列决定性的几条：

- 用本机 `codex app-server --listen stdio://`，每个会话一个进程、一个 root thread；Dispatcher 配 `codex_path`；复用本机登录。官方仍标为 experimental，验证基线是 Codex CLI 0.161.0，不声称兼容其他版本。
- 初始化时退订 delta 通知，时间线只用 completed item；Codex 回显的 userMessage 忽略，用户消息以 Server 记录的为准；子 thread 的事件不进主时间线。
- `create` = `thread/start` 并核对返回的 model / effort，`allowProviderModelFallback: false`；`send` 由 Driver 选 `turn/start` 或 `turn/steer`；plan 会话的每个回合用 `collaborationMode: plan`，设置里填快照的 model / effort，不套用模式预设的 `medium`。
- coding 会话用 `danger-full-access` + `approvalPolicy: 'never'`；side 会话首期只用 Claude。
- `item/tool/requestUserInput` 归一成统一提问；secret 提问、命令和文件审批、MCP elicitation 由 Server 明确拒绝或取消并显示原因。
- completed plan item 是 Plan 候选，所属回合成功结束时 Server 生成 `kind=plan` 请求项；新回合开始或会话结束时作废。规划回合没有 plan item 时不从文字里猜。
- `model/rerouted` 显示，不自动打断。
- 恢复用新进程 `thread/resume` 原 thread 和快照配置，失败不新建 thread。

## 分期

| 阶段 | 交付物 | 上层行为 | 完成门槛 |
|---|---|---|---|
| P1 | 两侧接口与 registry、Claude Driver 与 Adapter、统一数据模型、协议与迁移、测试结构 | 界面和功能不变，Claude 的全部调用走抽象层 | Driver 契约 + Adapter fixtures + 业务流程测试 + 真实 Claude 浏览器验收 |
| P2 | Codex Driver 与 Adapter、能力目录、Codex 的联调设施 | 不开放选择入口，可通过联调设施指定 Codex | 真实行为实验明确支持范围；同一套契约与测试通过；Claude 不退化 |
| P3 | Issue 与执行 Plan 的 Agent / Model / Effort 选择、配置持久化与迁移、界面 | 用户的选择经同一调用链到达对应实现 | Storybook、业务测试、双 Agent 真实验收、原文交接 |

### P1：契约与 Claude 迁移

**先写测试**：固化 Claude 现有的启动、追加、打断、恢复、提问、Plan 审阅 / 批注 / 执行的输入输出；先用真实 claude 测“不带 prompt 打开、再发送”和“首条发送失败后恢复”。然后建契约测试、Adapter fixtures 和业务流程测试，再迁代码。不借重构改变语义。

1. **Dispatcher**：建 `agents/` 的接口与 registry，生产只注册 Claude；把 `claude/driver.ts`、`sdk-driver.ts` 迁成 Claude 实现，`create` / `resume` 分开，`send` 返回受理结果，补上 effort 传参；SessionManager 只依赖接口，编排“打开 + 首条输入”。
2. **Server**：建 `agents/` 的接口与 registry；把 `session-view.ts` 的 Claude 解释、`question-answer.ts` 和 `plan-review.ts` 的 Claude 编码与 detached 文案拆进 Claude Adapter；通用业务改用交互执行器；`prepareStart`、`prepareResume`、`prepareExecution` 及发送、回答、打断、恢复入口全部经过抽象层。
3. **数据模型**：request 的 `kind` 和 `native` 字段（P1 只有 Claude 的原生请求）、统一提问（回答按题目 ID，旧回答兼容读取）、观测模型、命令超时或断连时送达标 `unknown`。
4. **协议**：按“协议改动”的 P1 部分。
5. **数据库**：会话加 `agent`、`claudeSessionId` 改名，按 Server 的迁移规范演练。
6. **Web**：只看 `kind` 和统一提问，不再按 `toolName` 判断，也不解析原生的 AskUserQuestion 输入；假 Server 跟着改。URL、操作、布局、文案和错误表现保持不变；Storybook 里同样的状态用原有断言和截图验收，送达 `unknown` 的状态没有故事就补上。

**测试与验收**：

- [x] Driver 契约测试在 fake 和 Claude 实现上通过；Claude Adapter 的 fixtures 测试通过；原有 SDK、session-manager、outbox、视图、提问、Plan 和重启测试的覆盖保留。
- [x] 业务流程测试用 Claude 和 fake Adapter 两种形态得到相同结果；具体实现只在 registry 里被选择，生产的调用入口都走新接口。
- [x] HTTP 兼容，旧数据与未确认的旧格式事件能回放；用户输入、回答、批注和执行 prompt 逐字不变；Storybook 断言通过。
- [x] 模块测试、类型检查、联调检查通过，再按 `kb/docs/acceptance.md` 用临时 stack 完成 Claude 全链路浏览器走查与 transcript 核对。
- [x] 交付时：**界面和功能不变，实际调用路径已是 UI → API → Agent 抽象层 → Claude Code**。不留旧路径作为未测的默认入口。

### P2：Codex 实现与能力目录

#### 真实行为实验

在独立的临时 Git 仓库和隔离的会话目录里写可重复的实验脚本，用本机现有登录，不复制或打印凭据。每个实验保留脱敏的 RPC 记录、断言、CLI 版本、进程清理结果和资源开销，结束时关掉自己的进程。顺序：① Bun 产物的握手 / Thread / started / 初始化失败清理；② 真实回合、模型配置、退订、受理竞态；③ Plan 和提问；④ 重启、强杀、重放与 orphan；⑤ 跨 Agent 执行指定版本。

| 实验 | 必须确认 |
|---|---|
| 普通回合与模型 / effort | 指定的模型和 effort 真的生效，没有静默改道；带首尾空白和换行的输入逐字一致；退订后只收到 completed item |
| 多回合与 steer | 空闲追加、工作中追加都只受理一次；回合刚结束、打断进行中时不丢不重；受理不确定时不自动重发 |
| 工具、打断与继续 | 工具 running / completed 正确；打断后收到终止事件，之后同一 thread 能继续；工具子进程清理干净 |
| Plan 模式 | 用户选非 medium 的 effort 时保留选择；原生 plan item 原文、批注后再规划、没有写代码的行为可核对 |
| 结构化提问 | plan / default 两种模式下是否出现；逐题回答、自填、整体想法（从“交互的执行”表里的两种做法中选定）、撤回、迟到的回答、isBlocking |
| 恢复与双重故障 | 正常重启、强杀、Server 单独重启；空闲 / 运行中 / 提问中 / 审阅中分别验证，原 thread 和配置不变 |
| 跨 Agent | Claude Plan → Codex、Codex Plan → Claude，指定版本逐字交接，规划记录可读，不跨 Agent 恢复 |
| 错误与版本 | 未安装、未登录、无效模型或 effort、目录过期、额度失败、未知 RPC、版本不兼容都说得清原因，不丢草稿 |
| Bun 二进制 | 用编译后的 Dispatcher 验证路径、stdio、退出和资源占用 |

实验是接入可行性的最终门槛，失败先修方案或明确范围，不用模拟事件替代。fake transport 用来固定难复现的时序（清单见 note 第 9 节），真实 CLI 用来验证协议行为。

#### 实现

先写 Codex 原始事件 fixtures、契约用例和实现专属测试，再实现。可以补上实验揭示的接口缺口，但 Claude 的契约必须继续通过，通用业务不加 Codex 特判。

1. **Dispatcher**：Codex Driver（stdio transport、每会话一个进程、初始化与退订、create / resume 与配置核对、start / steer 选择、打断、回答、停止与进程清理）；两个 Driver 的 `inspect`。
2. **Server**：Codex Adapter（事件映射、统一提问、Plan 候选、改道项、拒绝不支持的请求、Codex 的 detached 文案）；通用规则“Plan 候选在回合成功结束时变成 Server 生成的 `kind=plan` 请求，新回合开始或会话结束时作废”；能力目录服务和 `GET /api/devices/:id/agents`（可带项目 ID 用于归属校验，目录本身按设备 + Agent）。
3. **协议**：`agent.inspect`，Codex 示例消息。
4. **联调设施**：`apps/e2e` / stack 支持 Codex 路径、能力预检、原生记录核对与清理，保留 Claude-only 入口；跨 Agent 实验在 harness 里显式指定会话配置和 Plan 版本。

**测试与验收**：

- [x] Codex 实现通过 Driver 契约测试；fake transport 覆盖 note 第 9 节的全部时序；Node / Bun 各自的测试和类型检查通过。
- [x] Codex Adapter 的 fixtures 覆盖模型 / effort、提问、Plan 候选与回合成功的边界、重放唯一、受理不确定、恢复失败和进程所有权；不靠跳过不兼容的断言宣称通过。
- [x] 业务流程测试用 Claude 和 Codex 两种形态得到相同结果。
- [x] 真实 CLI 和 Bun 二进制实验完成，记录 CLI 版本、支持范围和限制，没验证的能力不在 registry 里声明。Claude 的联调和浏览器回归通过。
- [x] 新增一个 Agent 只需加 Driver、Adapter、注册和协议示例，没有复制 Issue / Plan 的业务代码；尚无面向用户的选择入口。

### P3：Agent / Model / Effort 选择

**先写业务行为测试**：创建 / 编辑草稿、直接启动、执行指定 Plan 版本、失败重试、恢复和跨 Agent 交接，都断言解析出的配置和最终选中的实现。再做持久化、HTTP 和界面。

- 完成 Issue 默认值、会话快照与观测、旧数据迁移（见“旧数据迁移”）。
- 统一 HTTP 入口加 `agent` / `model` / `effort`：创建 / 编辑 Issue 保存默认值，执行 Plan 接受单独覆盖，会话返回快照和观测。HTTP 不接受任意 provider 配置、CLI 参数或本地路径。
- registry 按会话快照选实现；启动前按设备 / 项目归属和能力校验，恢复不读 Issue 的最新默认值。错误统一为 `agent_not_found`、`agent_not_authenticated`、`unsupported_agent_version`、`model_unavailable`、`effort_unsupported`、`capability_unavailable` 等，保留底层诊断。
- 创建 / 编辑草稿和执行 Plan 对话框共用选择组件；规划模式的开关按所选 Agent 的能力显示；会话头部显示快照与观测的差异。缺能力、目录过期、离线、模型失效、运行中改道都有明确状态，保留输入。
- 每种新增状态都有 Storybook 故事和断言；假 Server 用统一模型，提问能力、非阻塞提问、两种 Plan 请求来源和重启后的状态按业务数据渲染。

**测试与验收**：

- [x] 同样的 HTTP 操作和业务测试分别用 Claude / Codex，断言正确的 Driver 被调用、未选中的没有启动、模型和 effort 正确传入、恢复不漂移。
- [x] 执行覆盖不改 Issue 默认值；Claude → Codex、Codex → Claude、同 Agent 换模型 / effort 都执行指定版本，原文与关联正确，失败重试保留版本和配置。
- [x] 模块测试、类型检查、Storybook、联调检查通过；按 `kb/docs/acceptance.md` 在临时 stack 里从页面完成双 Agent 全链路和 transcript 核对。
- [x] 下文验收标准全部完成，区分“配置被接受”和“真实模型已运行”的证据。

### 各阶段共同的收尾要求

- 破坏性的协议变化升级 `PROTOCOL_VERSION`，旧的另一端拒绝连接并说明原因；协议和根配置的改动单独提交并写明原因，各模块各自提交。每阶段验证完成就提交。
- 随阶段同步 `dispatcher-protocol`、`server-api`、`server-cli`、`stack`、`acceptance` 文档的实际行为；P2 新增 Codex 行为契约文档（参照 `kb/docs/claude-code-behavior.md`）并由 AGENTS.md 指向，不提前把没实现的设计写成现状。
- 截图、日志和验收结果归档到主仓库的 `tmp/<日期>-codex-agent-model-selection-pN/`；关掉自己启动的 stack 和浏览器，再运行合适的 `mac-dev-cleanup`。验收与遗留结果记到 私有会话归档。
- 开发和验收都在 dev 组和临时 stack 里，不动 live。

## 验收标准

- [x] P1：现有 Claude 调用全部经过抽象层；界面和功能不变，契约、fixtures、业务流程测试与真实全链路验收通过。
- [x] P2：Codex 用同一组接口，契约、Codex 专属测试与真实行为实验通过，通用业务没有 Agent 特判。
- [x] P3：Issue 与执行 Plan 的 Agent / Model / Effort 选择经统一 API 和抽象层到达对应实现。
- [x] 创建 Codex Issue 并选择模型后，真实运行使用所选模型，输出与工具状态正常显示。
- [x] Claude Code 生成 Plan 后，可以选 Codex 执行指定版本；收到的 Plan 原文逐字一致，规划与执行记录正确关联。
- [x] Codex 会话可以追加消息、打断和恢复；服务重启后不会切错 Agent 或模型配置。
- [x] 不兼容的选择、未安装、未登录和模型不可用等情况有明确反馈。
- [x] 旧 Issue 与现有 Claude Code 的提问、审阅、执行及恢复流程保持可用。
- [x] Codex 的规划与提问支持范围已经明确，界面不会静默忽略用户选择的模式。
- [x] Agent、Model、Effort 在创建 Issue 和执行 Plan 两处都可选择；默认值只在创建会话时解析，恢复不重新套用最新默认值。
- [x] 同 Agent 更换模型 / effort 执行 Plan 正常；执行覆盖不修改 Issue 默认配置。
- [x] 旧 Issue 全部迁移为 Claude Code + Opus 5.5，历史会话不伪造模型或 effort，也不因迁移改变恢复配置。
- [x] Codex 只有 completed plan item 在回合成功结束后才建版本，进度计划不建版本；批注、执行、重启后版本关系正确，新回合开始后旧的 Plan 请求作废。
- [x] 重复的原始事件不重复生成卡片或版本，回显的输入不重复显示；发送受理不确定时不自动重发。
- [x] 模型目录按设备获取，effort 按模型校验；provider 回退被禁用，运行中模型改道明确显示。
- [x] 不支持或过期的原生请求有可见的处理结果，提问等待和工具审批不混淆；Server 重启后仍能回答还活着的请求。
- [x] started、输入受理与早到输出的顺序可核对；回合切换、turn ID 晚到、打断进行中时不会误发、误打断或重复开回合。
- [x] 打开、恢复和关闭失败都不失去进程所有权；Dispatcher 被强杀后确认清理了自己的 orphan 再恢复，用户自己的 Codex 进程不受影响。
- [x] 历史浏览不启动 Codex 进程、不改变原生归档；恢复失败不新建替代 thread。

## 相关资料

- [Codex App Server 接入细节](../notes/2026-10-09-codex-app-server-integration.md)：接入方案比较、0.161.0 实测、命令映射、时序约束、事件映射、提问与 Plan 细节、P2 必测时序、Paseo 源码索引（R1–R9）。
- [Paseo 的 Codex 调用与生命周期](../notes/2026-10-08-codex-integration-lifecycle-research.md)：Paseo 实现的完整调研（其第 11 节的部分建议已被本 plan 的决策取代）。
- Paseo 的 provider 抽象调研：`/Users/alice/Code/paseo/kb/notes/2026-10-09-agent-provider-abstraction.md`，本 plan 的“设计原则与决策”据此取舍。
- 现有实现：`packages/protocol/src/{commands,events}.ts`、`apps/dispatcher/src/agents/{interface,registry}.ts`、`apps/dispatcher/src/agents/claude/sdk-driver.ts`、`apps/dispatcher/src/session-manager.ts`、`apps/server/src/domain/sessions/{launch,recovery,ingest,requests,service}.ts`、`apps/server/src/domain/{session-view,question-answer,plan-review,issue-items}.ts`、`apps/server/src/gateway/gateway.ts`（`command_timeout`、`dispatcher_disconnected`）、`apps/web/src/features/timeline/entries.tsx`、`apps/web/src/lib/question.ts`。
- 本地 Claude SDK 类型：`apps/dispatcher/node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts`（`ModelInfo`、`Query.supportedModels`、`Options.effort`、`Options.sessionId`）。
- 项目规则：[Dispatcher 协议](../docs/dispatcher-protocol.md)、[Server API](../docs/server-api.md)、[验收](../docs/acceptance.md)、[Claude Code 行为](../docs/claude-code-behavior.md)、[Next Up](../next-up.md)。
