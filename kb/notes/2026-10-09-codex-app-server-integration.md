---
created: 2026-10-09
tags:
  - codex
  - app-server
  - agent
  - protocol
  - research
---

# Codex App Server 接入细节

给 P2 实现 Codex Driver 和 Codex Adapter 的人看：Codex App Server 的哪些 RPC 和事件对应 Vibench 的哪个动作，有哪些已经实测、哪些还只是协议依据，实现时要守住哪些时序。决策和分期以 [接入 Codex 的 plan](../plans/2026-10-08-codex-agent-model-selection.md) 为准；本文是它的细节附录，2026-10-09 从 plan 正文移出，并按当天定下的决策改写了被取代的部分。

Paseo 怎么调用 Codex 的完整调研在 [Paseo 的 Codex 调用与生命周期](2026-10-08-codex-integration-lifecycle-research.md)；那篇第 11 节的落地建议里，“解除只有 ExitPlanMode 才能有 Plan 的假设”和“稳定来源键保证幂等”已被 plan 的决策取代（见下文“Plan”“事件映射”两节）。

## 1. 接入方式与证据

**采用本机 `codex app-server --listen stdio://`**，由 Dispatcher 管理子进程、双向 JSON-RPC 和事件转发。Web 只连 Vibench Server。

| 方案 | 能做到什么 | 判断 |
|---|---|---|
| App Server + stdio JSON-RPC | Thread/Turn 生命周期、流式 item、运行中追加、打断、恢复、模型目录、提问及审批请求 | 选用。与长期会话和移动端介入最匹配；不开本机端口 |
| 官方 TypeScript Codex SDK | 创建、继续、恢复 thread | 不作为主驱动。没有双向提问、Plan 审阅和运行中 steer 的完整契约 |
| `codex exec --json` / `exec resume` | 非交互任务、JSONL 输出 | 适合批处理实验，不承担长期双向交互 |
| `codex mcp-server` | 旧接入方案 | 排除。官方文档说明该命令已移除 |
| 直接调 Responses API | 自己组合模型和工具 | 不是“接入本机 Codex”，要重建工具执行与会话持久化 |

依据：[App Server](https://developers.openai.com/codex/app-server)、[Codex SDK](https://developers.openai.com/codex/codex-sdk)、[非交互模式](https://developers.openai.com/codex/non-interactive-mode)、[MCP Server 移除说明](https://developers.openai.com/codex/mcp-server)，2026-10-08 抓取。

**成熟度**：官方仍把 App Server 标为 experimental；规划与提问另有 `experimentalApi` 门槛。对自用的 Vibench，以锁定版本加回归实验接入。验证基线是本机 **Codex CLI 0.161.0**，不声称兼容其他版本。生成的类型随 CLI 版本变化，实现时把所用版本的必要绑定和来源说明放在 Dispatcher 模块内；两端共享的消息仍只在 `packages/protocol` 定义。

### 已验证与未验证

2026-10-08 在本机生成 `codex app-server generate-ts --experimental` 的类型，并用独立 App Server 做了不调用模型的探测：

- `initialize` → `initialized` 成功，`capabilities.experimentalApi: true`。
- `account/read` 成功，已登录 ChatGPT 账号（只记是否登录和认证类别）。
- `model/list` 遍历 `nextCursor`，返回 7 个可见模型，各带支持的 effort 和默认值。只证明目录查询成功。
- `collaborationMode/list` 返回 `plan` 与 `default`；Plan 预设带 `medium` effort，不能直接把预设套在用户选择上。

**共享 daemon 与按 Thread 选模型**：用户反馈“App Server 配置 Sol 后，CLI 选 Astra 会提示 `--no-daemon`”。这是交互 CLI 连接共享后台 daemon 时的限制，与本方案无关：我们直接启动独立的 `codex app-server --listen stdio://`，不连、不重启用户的 daemon，按 `thread/start.model` / `turn/start.model` 选模型。实测在 `-c 'model="gpt-6.1-sol"'` 启动的同一进程里依次创建三个 `ephemeral` 只读 thread，`model` 不传 / `gpt-6-astra` / `gpt-6.1-sol`，响应分别是 Sol / Astra / Sol，都成功。没有发 `turn/start`，证明的是配置被接受，不是两种模型都真实生成过。

复核材料（不提交）：`tmp/2026-10-08-codex-research/` 下的 `probe.mjs`、`probe-result.json`、`model-override-probe.mjs`、`model-override-result.json`、`protocol/`（生成类型）和官方页面 Markdown。

**尚未实测**：指定模型真实生成、Bun 编译产物驱动、原文回读、运行中追加与打断、原生 Plan 与提问、`optOutNotificationMethods` 的实际效果、故障后恢复。下文对这些行为的描述是有协议依据的设计，不是验收结果。

## 2. 进程与初始化

每个 Vibench Codex 会话一个 App Server 子进程、一个 root thread（Paseo 也是每个 session 自己 spawn）。代价是内存和启动时间，P2 实验记录开销。

1. Dispatcher 配置 `codex_path`，默认从 PATH 找；argv 数组启动，stdout 只读 JSONL，stderr 单独收集作诊断。
2. 先发 `initialize`（`clientInfo.name='vibench_dispatcher'`、版本、`experimentalApi: true`、`optOutNotificationMethods` 见第 5 节），收到响应再发 `initialized`。线上省略 `jsonrpc` 字段。
3. 复用本机登录，Server/Web 不碰凭据；未登录时报告需要在目标机器运行 `codex login`，不代理登录、不改用户全局配置。
4. RPC id 可能是数字或字符串，按原值配对，不当作 Vibench 的 requestId；Driver 自己生成 `req_` 前缀的 requestId 上报，内部映射到 `(进程代次, threadId, turnId, itemId, RPC id)`。
5. 通知、server request 和退出 handler 在握手前装好；并发调用共享一次初始化 Promise。
6. 未知 notification 原样上报；未知 server request 原样上报给 Server 决定回答，Driver 不自己回成功 `{}`，也不能让它永久挂起。

`spawned` 只记 PID；握手、Thread 创建或恢复、配置核对成功，拿到 thread id 后才发 `started`。初始化或恢复失败时，由还没移交所有权的 Driver 清理进程。

Transport 分别给初始化、能力查询、Thread 操作、输入受理、interrupt 和关闭设 deadline；人工待答、模型运行时长与 RPC 受理超时分开。覆盖 stdout EOF 但进程仍在、写管道失败、无效 JSON 的诊断与终止路径。

## 3. 命令映射

| Vibench 动作 | Codex RPC / 事件 | 约束 |
|---|---|---|
| create | `thread/start`（`cwd`、`model`、`approvalPolicy`、`sandbox`、`config.model_reasoning_effort`、`allowProviderModelFallback: false`、`ephemeral: false`） | 核对响应里的 model/effort，不一致就在任何 turn 之前失败；`started` 带 thread id、响应的 model，以及 `thread.path`（可空、标为 unstable，可读才用） |
| resume | 新进程握手后 `thread/resume(threadId)`，显式传已存的 model/effort | 核对响应；不带消息就不开回合；失败显式报错，不偷偷 `thread/start` |
| send，无活动回合 | `turn/start`，`input: [{type:'text', text}]`，每次带快照的 model/effort | 原文不 trim；RPC 响应到达才 resolve |
| send，有活动回合 | `turn/steer` + `expectedTurnId` | 由 Driver 按实时回合状态选择（2026-10-09 决策）；只在锁定版本验证过的“确定未受理”错误（无活动回合、turn 不匹配、不可 steer 的回合类型）下改用 `turn/start`；超时和断连不重试 |
| send，打断进行中 | 等 `turn/completed` 后 `turn/start` | 不 steer 进正在被打断的回合 |
| interrupt | `turn/interrupt(turnId)` | RPC 成功即 resolve；回合结束以随后的 `turn/completed.status='interrupted'` 为准，Server 据事件确认。turn/start 已受理但 turn id 未到时，等同一操作拿到 id 再发，等待有超时 |
| answer | 按原 RPC id 回 server request | 只回仍挂起的请求；请求已被 `serverRequest/resolved` 清掉时报 `request_not_found` |
| stop | 打断活动回合后关闭进程 | 合并并发调用；TERM、限时等待、KILL，确认退出才释放所有权；不调用原生 archive |

“发送”的意图由 Server 给出（发一条消息），start 还是 steer 是 Driver 的传输细节，Server 不接触 turn id。这和 Claude SDK 内部用队列处理运行中输入是同一层次的事。

### 受理、打断、关闭的时序约束

- 每个会话的 create、send、stop、resume 串行；RPC 响应与通知仍要能推进，打断意图在 start 在途时也能登记，不能用一把锁卡住响应或打断。
- steer 的准备前后核对进程代次、Thread、目标 Turn；响应的 Turn ID 也要匹配。旧 Turn A 的失败不能取消或误发到已开始的 Turn B。不照搬 Paseo 的 replace fallback。
- 启动期间早到的事件先暂存，`started` 之后按原顺序发出，不丢弃。两个并发 `turn/start` 只能有一个。
- 有意关闭不额外报一次崩溃；运行中和空闲时异常退出都报进程级 `exited`，空闲退出不伪造失败的回合。恢复由 Server 决定，不做 Paseo 的空闲透明重连。Dispatcher 被强杀后，复用 spawned PID / orphan 机制，确认清理了自己的旧进程再恢复。

## 4. Model、Effort、Plan mode

当前 `TurnStartParams` 注明 `collaborationMode` 会覆盖独立的 model、effort 和 developer instructions。规划会话的每个 turn 这样构造（值来自会话快照）：

```ts
collaborationMode: {
  mode: 'plan',
  settings: { model: snapshot.model, reasoning_effort: snapshot.effort, developer_instructions: null },
}
```

`developer_instructions: null` 用模式内置指令，不是清空。不在用户 prompt 前加“请规划”，也不套用模式目录返回的 `medium`。普通执行明确选 `default` 模式。

权限与规划是两件事：coding 执行用 `sandbox: 'danger-full-access'`、`approvalPolicy: 'never'`，Plan 由 `plan` 模式约束。`approvalPolicy: 'never'` 不代表不会再有服务端请求，仍要处理。side 会话首期只用 Claude。

模型目录：`model/list` 用返回的 `model` 值调用、显示 `displayName`，读 `supportedReasoningEfforts`、`defaultReasoningEffort`、`isDefault`，处理分页和 `hidden`。0.161.0 的 `ModelListParams` 只有 `cursor`、`limit`、`includeHidden`，**没有 cwd**，目录不能按项目查。目录不是可用性保证，账号权限、额度、自定义 provider 都可能让启动失败；以 `thread/start` 响应核对为准。

模型回退：`allowProviderModelFallback: false` 只约束 provider 自己的回退，不保证上游不换模型。`model/rerouted`（`threadId`、`turnId`、`fromModel`、`toModel`、`reason`）在时间线上醒目显示，不自动打断（2026-10-09 决策）。`thread.model` 注明不是逐回合遥测，不能单独当“实际执行模型”的证据。

## 5. 事件映射

**只用 completed item，不流式显示**（2026-10-09 决策，与 Claude 现状一致）。`initialize` 时用 `optOutNotificationMethods` 退订：

- `item/agentMessage/delta`、`item/plan/delta`
- `item/reasoning/textDelta`、`item/reasoning/summaryTextDelta`
- `item/commandExecution/outputDelta`、`item/fileChange/outputDelta`

Dispatcher 仍是“收到什么转发什么”。退订是否生效、是否还有别的高频通知，P2 实验确认。

| 原生事件 | 视图 |
|---|---|
| `turn/started` | 回合进行中 |
| `turn/completed` | `turn_end`，`status` 对应 completed / interrupted / failed；失败带错误文本。进程退出另走 `session.ended` |
| `error` | 与同一回合的 `turn/completed.error` 合并成一次失败；中间重试错误不提前判死 |
| `item/completed` `agentMessage` | `assistant_text`，取 `text` 全文 |
| `item/started` / `item/completed` 的工具类 item（`commandExecution`、`fileChange`、`mcpToolCall`、`webSearch`、`dynamicToolCall`、`collabAgentToolCall` 等） | `tool_call`，以 item id 作 `toolUseId`，started 时 running，completed 时按状态 done/error；未知类型显示类型名作占位 |
| `item/completed` `plan` | Plan 候选，见第 7 节 |
| `item/completed` `userMessage` | 忽略：用户消息以 Server 发送时记录的为准 |
| `reasoning`、`turn/diff/updated`、`turn/plan/updated` | 首期不显示（Claude 的 thinking 也不显示）；原始事件照存 |
| `model/rerouted` | 时间线上的模型变更项 |
| 非 root thread 的事件 | 不进主时间线（对应 Claude 跳过带 `parent_tool_use_id` 的消息）；发起子 agent 的工具项照常显示 |

去重靠现有的 seq：Server 跳过 `seq <= lastSeq` 的事件，所以不需要按来源键另做幂等。

## 6. 结构化提问

0.161.0 生成类型里的请求名是 **`item/tool/requestUserInput`**（文档部分简写为 `tool/requestUserInput`，以锁定版本为准）。

- 请求含 `questions`（每题有稳定 `id`、`header`、`question`、`options`、`isOther`、`isSecret`）和 `isBlocking`。Server 归一化成统一的提问模型，题目以 `id` 为键；不假定有 Claude 的多选字段。
- 回答 `{answers: {[questionId]: {answers: string[]}}}`，按原 RPC id 回复。用户自填的文字原样传；不 trim、不按逗号拆、映射失败时不拿第一项补。不完整的回答返回可修正的错误，请求继续等。
- `isBlocking=true` 才让会话进入“等你回答”；非阻塞提问显示但不冻结会话。`autoResolutionMs` 不触发自动选择。
- 监听 `serverRequest/resolved`：打断、回合结束或新回合会让旧请求失效，迟到的回答不能发给新请求。
- 用户只写了整体想法、不逐题回答：原生响应没有“整体驳回理由”字段。两种候选做法由 P2 实验选定：打断后把拼好的文字作为新回合发出；或者照 Paseo 回空的 `{answers: {}}`，再把文字追加进当前回合。都标 `origin=question_answer`，不伪造逐题回答。
- 首期不支持 `isSecret`：提示暂不支持，提供取消或打断，不把秘密答案写进普通时间线。
- 命令/文件审批、MCP elicitation 不是业务提问。Server 明确拒绝或取消并显示原因，Dispatcher 传回对应的协议响应。

Paseo 另处理 `agentMessage` 里 `delivery:'async'` 带 `questions` 的形态，用普通 steer 回答，不是可回复的 RPC。0.161.0 未实测；若 P2 观察到，保存原始事件、记录版本，再定支持范围。

## 7. Plan

`turn/plan/updated` 是执行步骤和进度；`item` 中 `type='plan'` 才是规划模式提出的 Plan，**`item/completed` 的 `text` 是版本原文**（退订 delta 后只看它）。

按 2026-10-09 的决策，Codex 的 Plan 走“Server 生成请求项”：

1. Adapter 把 completed plan item 报告为 Plan 候选（原文 + item id），不建版本。
2. 所属回合成功结束时，Server 的通用规则把最后一份候选变成一个 `kind=plan` 的请求项，没有对应的原生请求，并为它建 Plan 版本。这和 Codex 自己的终端在规划结束后弹出“要不要执行”的提示是同一回事。回合失败或被打断时，候选只作为普通文字显示，不能审阅或执行。
3. 新回合开始或会话结束时，这个请求作废，和 Claude 的 ExitPlanMode 请求被撤回时一样。
4. 批注按现有拼接规则生成一条消息作为新回合发出（会话仍在 plan 模式），标 `origin=plan_review`，不加 detached 的说明前缀。下一份 completed plan 生成新版本，旧版本和批注保留。
5. 执行与 Claude 相同：停掉规划会话，用选定版本的原文启动新的执行会话。

规划回合没有产出 plan item 时，只显示普通输出，不从 Markdown 标题或 `<proposed_plan>` 文本猜版本。不采用 Paseo `normalizePlanMarkdown()` 的 trim，也不把 `turn/plan/updated` 转 Markdown 当 Plan。

## 8. 跨 Agent 交接与恢复

- 执行 prompt 复用 `composeExecutionPrompt`：`Implement the following plan:`、Plan 原文、可用时指向规划记录的一句。Claude → Codex 时，Claude 的 transcript 是 Codex 可以读的普通文件，不是 `thread/resume` 的输入；两种原生会话 ID 不能混用。
- Codex 做规划方时，记录路径取 `thread.path`；不可用就省略那一句，Web 仍能通过关联查看 Server 保存的规划记录。
- Dispatcher 重启：先重发磁盘上没确认的事件，再报 lost/shutdown，由 Server 决定恢复，用 agent + agentSessionId 找回原 thread，按快照恢复配置。重启前挂着的 RPC 提问标 detached，回答改为发消息（Codex 专用说明文案，不复用写着 AskUserQuestion 的 Claude 文案）。Codex 的 Plan 请求本来就不对应 RPC，恢复后照常可以批注。
- Server 单独重启时，Dispatcher 里仍存活的 RPC handler 照常可回答；Dispatcher 重启后 handler 已不在，不能因为库里是 pending 就当它还活着。
- 原生持久化与 Vibench outbox 没有共同事务，不承诺打断或崩溃时工具副作用恰好一次；resume 不重放已执行的命令。
- 普通历史页读 Server 记录，不启动 App Server。

## 9. P2 必测时序

用可控的 fake transport 先固定，再用真实 CLI 和 Bun 编译产物验证：

- Turn A 的 steer 准备期间进入 Turn B；超时、断连、通用 server error 不改用 turn/start；响应 Turn ID 不对不算受理。
- turn/start 成功但 turn id 晚到时打断；输出早于受理响应到达；两个并发 start 只开一个回合；打断进行中的 send 开新回合。
- 初始化、resume 失败后进程退出；重复 close 只清理一次；close 超时不释放所有权；空闲崩溃、工具运行中崩溃、Dispatcher 强杀都不留下自己的进程。
- 退订后不再收到 delta；completed 文本是唯一来源；重复的 userMessage 不进时间线；子 thread 先结束不误判主回合；跨 Server / Dispatcher 重启重放后视图仍唯一。
- 重复 header、带首尾空白和逗号的答案、不完整的答案、非阻塞与 secret、请求取消、迟到的回答；不隐式补默认选项。
- Plan 含尾随空格和空行、失败回合中的候选、批注后的新版本、新回合使旧 Plan 请求作废；关闭规划进程或执行启动失败时版本与重试配置保留。

## 10. Paseo 源码索引

基线 Paseo `d0bc188a5b1be72f170f7db850716b7006f12f7e`（根包 `0.11.1`），路径指向同级 checkout `/Users/alice/Code/paseo`，行号对应该基线，之后按方法名定位。参考代码与测试只说明已有思路，**不表示运行通过，也不证明 Codex 0.161.0 或 Bun 兼容**。Paseo daemon 同时负责传输与解释，Vibench 要拆回 Dispatcher / Server，不整份移植约 7600 行的 provider。

| 编号 / 用途 | 源码与定位 | 借鉴范围及差异 |
|---|---|---|
| R1 Transport 与握手 | [app-server-transport.ts](../../../paseo/packages/server/src/server/agent/providers/codex/app-server-transport.ts)（170 client、259 dispose、381 trace）；[codex-app-server-agent.ts](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts)（3590 `connect`、7226 `spawnAppServer`） | JSONL、pending map、请求分流、退出清理；补字符串 ID、EOF、明确 deadline、未知请求交给 Server |
| R2 受理与竞态 | [Codex Session](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts)（911 错误白名单、4177 turn 参数、4349 `startTurn`、4430 `steerActiveTurn`、4971 `interrupt`）；[agent-manager.ts](../../../paseo/packages/server/src/server/agent/agent-manager.ts)（2470 受理排序、2700 屏障） | expected Turn 校验、turn id 识别、暂存早到事件；不继承 slash / skill 展开、replace fallback |
| R3 生命周期与所有权 | [Codex Session](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts)（3709 异常终止、5026 `close`）；[agent-manager.ts](../../../paseo/packages/server/src/server/agent/agent-manager.ts)（1675 close、2292 生命周期队列）；[tree-kill.ts](../../../paseo/packages/server/src/utils/tree-kill.ts) | 关闭确认、并发合并、失败保留所有权；Vibench 另保留进程级 ended、Server 恢复决策和 orphan 核验 |
| R4 模型与模式 | [Codex Provider](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts)（3823 collaboration override、4240 策略、4576 runtime info、5217 默认值、7418 目录、7511 available、7545 模型定义） | 用户选择覆盖模式预设；补分页/hidden、严格 effort、认证诊断、reroute 显示 |
| R5 事件映射 | [Codex 通知处理](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts)（5401 分发、6009 delta、6542 completed/补尾、6777 用户回显）；[tool-call-mapper.ts](../../../paseo/packages/server/src/server/agent/providers/codex/tool-call-mapper.ts) | item 关联、工具映射、子 Thread 路由；delta 与补尾因退订而不需要 |
| R6 提问 | [Codex 请求处理](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts)（1334 header 映射、3946 注册、4671 回答，其中拒绝时以空 answers 结束请求在 4768、7050 同步问题）；[async-questions.ts](../../../paseo/packages/server/src/server/agent/providers/codex/async-questions.ts) | RPC 配对、空回答后 steer 的做法；不复制回答规范化、补第一项、secret 进普通时间线 |
| R7 Plan | [Codex Plan 处理](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts)（1084 规范化、3879 synthetic approval、4798 批准、6130 成功终态、6192 进度兼容） | 借鉴 completed item → 回合成功的边界，以及“规划结束后合成一个待批准请求”的思路；请求放在 Server、执行开新会话、原文逐字保存按 Vibench 重写 |
| R8 恢复与只读历史 | [agent-storage.ts](../../../paseo/packages/server/src/server/agent/agent-storage.ts)、[agent-loading.ts](../../../paseo/packages/server/src/server/agent/agent-loading.ts)、[agent-manager.ts](../../../paseo/packages/server/src/server/agent/agent-manager.ts)（1303 恢复队列）；[Codex Session](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts)（3967 history-only、4061 resume、4911 persistence、7471 native archive） | 原 Thread 恢复、失败必清理；不自动 unarchive，不把 metadata 当完整快照 |

R9 测试素材：

| 测试 | 用来设计的断言 / 限制 |
|---|---|
| [app-server-transport.test.ts](../../../paseo/packages/server/src/server/agent/providers/codex/app-server-transport.test.ts) | pending、双向回写、dispose 等真实退出；fake child / stream |
| [codex-app-server-agent.test.ts](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.test.ts) | steer A/B、未知受理、turn id 晚到、历史失败清理；替换其中 Paseo 专属的 Plan / 回答语义 |
| [process-exit.test.ts](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.process-exit.test.ts)、[spawn-error.test.ts](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.spawn-error.test.ts) | 运行中/空闲崩溃、有意关闭、找不到程序、目录超时清理；不采用透明重连 |
| [local.e2e.test.ts](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.local.e2e.test.ts) | 真 CLI + 模拟 provider 的审批 / 提问往返；不证明真实模型会主动提问 |
| [codex-plan-mode.real.e2e.test.ts](../../../paseo/packages/server/src/server/agent/providers/codex-plan-mode.real.e2e.test.ts) | 原生 Plan 事件；要补非 medium effort、原文和跨 Agent 交接 |
| [codex-history-lifecycle.real.e2e.test.ts](../../../paseo/packages/server/src/server/agent/providers/codex-history-lifecycle.real.e2e.test.ts) | history-only 不改归档、成功失败都释放进程 |
| [send-during-tool-call-codex.real.e2e.test.ts](../../../paseo/packages/server/src/server/daemon-e2e/send-during-tool-call-codex.real.e2e.test.ts) | 工具运行中追加；按 Vibench 的受理契约另写断言 |

## 11. P2 实施后的验证更新

2026-10-09 已实现 Driver / Adapter / 能力目录，并完成真实 0.161.0、0.162.0 实验。0.162.0 是验收 TUI 启动时 CLI 自行更新得到的版本；对比生成协议后重跑真实场景，未直接放宽整个版本范围。结果、命令和脱敏记录路径见 P2 实现记录（私有归档 2026-10-09-codex-agent-model-selection-p2.md）。

- 整体想法选用 interrupt_then_message；迟到回答明确拒绝。default mode 实验未获得结构化提问，已确认的题目交互发生在 plan mode。
- 只对白名单 `-32600: no active turn to steer` 回退为 start；对应 idle interrupt 拒绝按无操作处理。其他错误、超时和断线不重发。旧 turn 响应不能覆盖新 turn。
- 每会话进程组在根进程 exit 时即清理，不能等 stdout close：工具继承管道会令 close 一直等。清理未确认保留所有权，支持明确重试；inspect shutdown 等待清理完成。
- 真二进制已覆盖指定模型 / low effort、Plan 两版、工作中和提问中强杀、审阅中正常重启、Server 单独重启及双向跨 Agent 原文实验。用户选择入口和执行覆盖仍在 P3。
