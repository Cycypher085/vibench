---
created: 2026-10-08
tags:
  - research
  - codex
  - app-server
  - agent-lifecycle
  - vibench
---

# Paseo 的 Codex 调用与生命周期：给 Vibench 的接入参考

Paseo 使用独立的 `codex app-server` 子进程，通过 stdio 双向 JSONL RPC 管理 Codex Thread 和 Turn。它为 Vibench 已选定的技术路径提供了完整实现参考，尤其是消息受理、追加与打断竞态、进程关闭、原生历史恢复。Plan 审阅、提问回答、模型观测和事件持久化需要按照 Vibench 自己的业务契约实现，不能直接移植。

## 调研依据与证据边界

- 需求：[Vibench Codex / Agent / Model 选择计划](../plans/2026-10-08-codex-agent-model-selection.md)。重点是 Issue 默认选择、Session 配置快照、指定 Plan 版本跨 Agent 执行、长期交互和故障恢复。
- Paseo 源码基线：`d0bc188a5b1be72f170f7db850716b7006f12f7e`，根包版本 `0.11.1`。
- Vibench 源码基线：`dcc81296e421cab33bc44d759546ed26e7ee039a`。除需求计划，还核对了 Dispatcher driver、session-manager、Server launch 和 plan-review 的接入点。
- 证据来自 Paseo 的 [docs/](../../../paseo/docs/)、实现和现有测试定义。本次没有启动 Codex 推理、修改登录或配置、操作运行中的 daemon，也没有重跑需求计划中的无推理探针。计划里的 CLI `0.161.0` 实测仍属于原计划的证据。
- 文中的“实现了”表示代码存在；“测试覆盖”表示已检查测试定义，不表示本次运行通过。调研时 Paseo checkout 无 `node_modules`，运行校验结果见文末。

这是一份实现调研，不对所有 Codex 版本的官方协议兼容性作承诺。源码中的旧协议适配和版本注释尤其需要与 Vibench 锁定版本区分。

## 根据需求确定调研范围

| Vibench 的需求 | 本次追踪的问题 | Paseo 给出的参考 / 边界 |
| --- | --- | --- |
| 接入本机 Codex | 启动什么程序、谁拥有进程、如何握手 | 每个 interactive session 独立启动 App Server；不是 Codex SDK 或 `exec --json` |
| Agent / Model / Effort 选择 | 目录来源、参数位置、默认值、运行时信息 | `model/list`、配置读取、Thread/Turn 参数完整；实际模型观测弱于需求 |
| 长期会话 | Process、Thread、Turn 是否分离 | 明确分离，回合结束后进程和 Thread 继续保留 |
| 运行中追加 | steer 受理和回合结束竞态 | 有严格的 expected turn 校验和不确定错误处理，可优先借鉴 |
| 打断、停止 | 原生 Turn 尚未识别时怎么办，何时算关闭 | 等待 native Turn ID；进程树 TERM/KILL；关闭失败保留所有权 |
| 流式输出与工具 | delta / completed 重复、子 Thread 污染 | 有 item 去重、文本补尾和子 Thread 路由；不等价于持久化重放幂等 |
| 提问 | 原生 RPC 回答、失效、非阻塞问题 | 有同步 RPC 和另一种 async message 问题；回答规则不能直接照搬 |
| Plan 版本与跨 Agent 执行 | 正式 Plan 来源、审阅、执行创建 | Paseo 合成审批并原会话继续；Vibench 应独立建模 |
| 恢复与历史 | 原生 ID、配置、归档、失败清理 | 按原 Thread 恢复、失败不换新 Thread；历史读取单独拥有临时进程 |
| 异常反馈 | 未安装、认证、超时、未知请求 | 有基础异常处理；能力诊断、未知请求拒绝及错误分类仍需补齐 |

调研顺序是先读架构、provider、agent-lifecycle、data-model 和 testing 文档，再追 `provider-registry → AgentManager → Codex client/session → transport`，最后反查测试和 Vibench 接入点。未扩展到 Relay、移动端布局、其他 Provider 或发布流程。

## 1. 调用链与职责划分

```mermaid
flowchart LR
  UI[App / CLI] --> API[Daemon WebSocket API]
  API --> M[AgentManager]
  M --> C[CodexAppServerAgentClient]
  C --> S[CodexAppServerAgentSession]
  S --> T[CodexAppServerClient transport]
  T <-->|stdio JSONL| P[codex app-server]
  P --> H[Codex 原生 Thread 历史]
  M --> D[Paseo Agent 快照与 Timeline]
```

主要代码集中在 Paseo 的 [packages/server/src/server/agent/](../../../paseo/packages/server/src/server/agent/)，下文相对源码链接均从本笔记出发。

| 层 | 源码入口 | 职责 |
| --- | --- | --- |
| Provider 注册 | [provider-registry.ts:194](../../../paseo/packages/server/src/server/agent/provider-registry.ts#L194) | 构造 Codex client、应用 Provider 配置 |
| 通用接口 | [agent-sdk-types.ts:587](../../../paseo/packages/server/src/server/agent/agent-sdk-types.ts#L587)、[AgentSession:664](../../../paseo/packages/server/src/server/agent/agent-sdk-types.ts#L664) | Session 配置、start、steer、interrupt、close、persistence |
| 通用生命周期 | [agent-manager.ts:1232](../../../paseo/packages/server/src/server/agent/agent-manager.ts#L1232) | 创建/恢复/关闭、状态、事件排序、受理边界和持久化 |
| Codex Provider client | [codex-app-server-agent.ts:7150](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L7150) | 创建/恢复 Session、启动 App Server、目录和 native archive |
| Codex Session | [codex-app-server-agent.ts:3426](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L3426) | Thread/Turn、流式事件转换、权限、Plan、历史 |
| JSONL transport | [app-server-transport.ts:170](../../../paseo/packages/server/src/server/agent/providers/codex/app-server-transport.ts#L170) | RPC ID、pending、请求/响应/通知分流、退出与清理 |

Paseo 在同一个 daemon 中同时拥有传输和业务解释。Vibench 的 Dispatcher / Server 已分开部署：应把进程和 RPC 配对放在 Dispatcher，把事件解释、Plan 版本、提问和恢复决策放在 Server。不要把 Paseo Session 的整套事件转换搬进 Dispatcher。

## 2. 进程、Thread、Turn 是不同生命周期

### 启动和握手

`createSession()` 构造 Session 后调用 `connect()`；`spawnAppServer()` 使用可配置 executable / argv 前缀，实际追加 `app-server`，版本支持 goals 时追加 `--enable goals`。stdout/stdin/stderr 都用 pipe，非 Windows 使用 `detached: true`。没有连接用户的共享 Codex daemon，也没有启动 `app-server proxy`。源码没有显式传 `--listen stdio://`，实际按 stdio transport 使用；Vibench 可保留计划中的显式参数。

`connect()` 用一个共享 Promise 合并并发连接；握手顺序如下：

1. 创建 transport，先安装通知、server request、异常退出 handler。
2. `initialize`，启用 `experimentalApi: true` 和 MCP form elicitation capability。
3. 收到响应后发送 `initialized` notification。
4. 读取 `model/list`、cwd 对应的 workspace-write 配置、`collaborationMode/list`、skills。
5. 恢复场景加载原 Thread、历史并解析缺省 model / effort；新会话等待需要 Thread 时再创建。

AgentManager 注册过程中会读取 runtime info，所以正常创建 Agent 可以在首条用户输入之前建立 Thread。Vibench 的 `session.started` 可以参照这个边界：握手与 Thread 创建/恢复成功、获得原生 ID 后发布，再开始发送普通事件；不要只凭 PID 存在就宣布 ready。

来源：[spawn / createSession:7226](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L7226)、[connect:3590](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L3590)、[initialize 参数:3333](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L3333)、[注册:3490](../../../paseo/packages/server/src/server/agent/agent-manager.ts#L3490)。

### 身份和状态

| 身份 | Paseo 中的含义 | Vibench 应保留的对应物 |
| --- | --- | --- |
| Agent ID | Paseo 持久业务实体 | Vibench `sessionId` |
| PID / transport 实例 | 某次 App Server 进程 | spawned PID + 进程代次 |
| `currentThreadId` | Codex 原生会话 ID，跨进程恢复 | `agentSessionId`，Agent 判别不可丢 |
| `activeForegroundTurnId` | adapter 自己生成的前台运行 ID | 本地受理 / 调度关联 ID，按需保留 |
| `currentTurnId` | `turn/started` 中的 Codex Turn ID | RPC 中用于 steer / interrupt 的 native Turn ID |
| item ID / RPC request ID | 工具或消息实体 / 双向调用实体 | 保留各自命名空间，不混为全局 request ID |

Manager 的生命周期是 `initializing / idle / running / error / closed`；pending permissions 是独立集合。`turn/completed` 的 completed、failed、interrupted 分别转换成 `turn_completed / turn_failed / turn_canceled`。成功或打断会让前台运行回到 idle，失败进入 error，但这些事件本身都不关闭 App Server。

对 Vibench：`turnActive`、等待回答、进程是否存活应分别表达。`turn/completed` 不能映射为 `session.ended`，pending question 也不能一律视为模型停止工作。

来源：[Turn 处理:6098](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L6098)、[Manager 终态处理:4460](../../../paseo/packages/server/src/server/agent/agent-manager.ts#L4460)。

## 3. 消息受理、运行中追加和打断

### 新 Turn

`startTurn()` 先占住 pending start，阻止并发启动；确保连接和 Thread，再构造 `turn/start`。普通字符串直接成为 `{type:'text', text, text_elements:[]}`，不 trim。每回合显式带 model、effort、cwd、service tier、collaboration mode 及需要的策略。

它在 `turn/start` RPC 成功后才返回本地 Turn ID。Manager 把启动期间先到的事件暂存，受理后先发布通用 `turn_started` 和 canonical 用户消息，再释放暂存事件，避免文本先出现而 Session 还未开始。

注意：Paseo 还会解析 slash command 并展开 prompt / skill；Vibench 的原样输入通道不应顺便继承这种改写。

来源：[input:3270](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L3270)、[turn 参数:4177](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L4177)、[startTurn:4349](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L4349)、[Manager 受理排序:2470](../../../paseo/packages/server/src/server/agent/agent-manager.ts#L2470)。

### Steer

`steerActiveTurn()` 同时记住 transport、Thread、native Turn 和本地前台 Turn。解析输入等异步步骤前后都检查身份未变化，随后发送 `turn/steer`，带 `expectedTurnId` 和可选 `clientUserMessageId`。响应的 Turn ID 必须与原 native Turn 一致才算 accepted。

它只把几种确定未受理的 RPC 错误变为 unavailable：method 不存在、明确没有 active turn、expected turn 不匹配、明确不可 steer 的状态等。超时、断连和一般 server error 都继续抛出，防止把可能已经受理的消息作为新 Turn 再发一次。

Manager 还有每 Agent 的前台 mutation 队列和事件屏障；旧 Turn A 的 steer 失败不能去取消或替换已经开始的 Turn B。Paseo 存在 unavailable 后的 replace 策略，Vibench 应保留自己的决策规则，不把这个 fallback 当作协议要求。

这是本次最值得借鉴的实现：Vibench 当前 `ClaudeSession.send(): void` 及 session-manager 的立即返回需要升级为异步受理。结果未知应独立保存，不能等同于失败后自动重试。

来源：[steer:4430](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L4430)、[错误白名单:911](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L911)、[Manager 受理屏障:2700](../../../paseo/packages/server/src/server/agent/agent-manager.ts#L2700)。

### 打断

打断可能发生在启动前、`turn/start` 请求期间、受理成功但 `turn/started` 尚未到达、正常运行或刚结束五个时间点。Paseo 为 pending start 设置取消标记；若已受理但 native Turn ID 尚未知，就等该前台 Turn 的 identification Promise，不能拿本地 ID 发 `turn/interrupt`。

`turn/interrupt` 有单独的 2 秒 RPC deadline，只有明确的“no active turn to interrupt”被当作已经空闲。通常仍由 `turn/completed(status=interrupted)` 驱动结束。RPC 受理与终态通知是两件事；Vibench 应分别测试和等待。

来源：[interrupt:4971](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L4971)。

## 4. 停止、崩溃与进程所有权

### 正常关闭

Session `close()` 标记 closed，取消待决权限、释放订阅和 pending Turn identification，再 dispose transport。transport 拒绝所有 pending RPC，关闭 stdin，按 PID 清理进程树：SIGTERM 等 2 秒，仍未退出则 SIGKILL 再等 1 秒。没有观察到退出时抛错。

Manager 先 drain 事件，再 `await session.close()`；只有关闭成功才持久化 closed 并释放运行时所有权。重复 close 合并为同一个 Promise。恢复、归档、关闭等生命周期 mutation 共用每 Agent 的串行队列，关闭失败时不允许另一个恢复进程抢占原 Thread。

初始化、resume 或历史加载失败时，尚未注册到 Manager 的 Session 自己 dispose 进程。这是重要的所有权边界：Manager 无法清理一个它从未收到的 Session。

来源：[Session close:5026](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L5026)、[transport dispose:259](../../../paseo/packages/server/src/server/agent/providers/codex/app-server-transport.ts#L259)、[进程树:tree-kill.ts](../../../paseo/packages/server/src/utils/tree-kill.ts)、[Manager close:1675](../../../paseo/packages/server/src/server/agent/agent-manager.ts#L1675)、[生命周期队列:2292](../../../paseo/packages/server/src/server/agent/agent-manager.ts#L2292)。

### 异常退出

transport 监听 child error / exit，收集 stderr 最后 8192 字符，拒绝 pending RPC，并只触发一次意外终止回调。

- 有 active root Turn：Session 发 `turn_failed`，Manager 结束当前运行并记录错误。
- 空闲时退出：不伪造一个失败 Turn。Session 回到 disconnected，后续输入可以建立新 App Server 并恢复原 Thread。
- 有意 close：提前移除异常回调，避免 SIGTERM 被当成额外失败。

Vibench 的驱动还必须发布进程级 `exited → session.ended`，让 Server 决定是否恢复。不要直接移植 Paseo 的空闲透明重连，从而绕过已有 lost/shutdown、outbox 和重放顺序。

这些代码证明正常关闭和可见退出的处理方式，不能据此断言 Dispatcher 被 SIGKILL 时一定没有 orphan。独立进程、detached 和正常 tree-kill 不等于崩溃后的所有权回收；Vibench 应继续复用自己的 spawned PID / orphan 机制，并在恢复前核验旧进程。

来源：[transport 退出处理:199](../../../paseo/packages/server/src/server/agent/providers/codex/app-server-transport.ts#L199)、[Session 异常终止:3709](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L3709)、[进程退出测试](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.process-exit.test.ts)。

## 5. 模型、effort 与规划 / 权限模式

### 可借鉴的配置应用

目录查询启动一个临时 App Server，握手后 `model/list`，读取 Codex 配置中的默认模型和 effort，最后在 finally 中关闭进程。每个 model 生成自己的 `thinkingOptions`。Session 缺值时依次读已保存配置、`config/read`、模型目录默认值。

`thread/start` 显式传 model；首个及后续 `turn/start` 都传 model / effort。Collaboration mode 的预设先写入 settings，再用显式 Session model / effort 覆盖，因此用户选择不会被 Plan 预设中的 medium 覆盖。

规划开关 `plan_mode` 和权限 `modeId` 分开。`auto` 使用 workspace-write / on-request，`full-access` 使用 danger-full-access / never；Plan 是 collaboration mode，不是只读 sandbox 的同义词。Vibench coding / side 的权限边界应沿用自身计划。

来源：[模型目录:7418](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L7418)、[模型定义:7545](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L7545)、[默认值:5217](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L5217)、[collaboration override:3823](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L3823)、[策略:4240](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L4240)。

### Vibench 需要做得更严格

| Paseo 当前行为 | 为什么不满足 Vibench 契约 | Vibench 处理 |
| --- | --- | --- |
| `model/list` 只请求一次，schema 未读取 hidden / nextCursor | 可能漏掉后续页或展示隐藏项 | 遍历目录分页；使用锁定协议规定的可调用 model 值 |
| picker 使用 `model.id`，`model.model` 只放 metadata | 不能假定目录 id 永远等于 RPC model | 分别保留目录身份与调用值，用生成类型和实验核对 |
| 目录默认读取按 host 缓存，忽略 cwd | 不覆盖项目配置差异 | device + agent 能力查询，启动时按目标 cwd 验证 |
| configured effort 会加入 options，即使不在模型支持列表 | 目录展示不等于严格校验 | 按 selected model 的 supported efforts 拒绝非法组合 |
| 缺失 model / effort 的恢复会读取当前配置默认值 | 有可能与旧会话运行时配置不同 | 新 Session 固化明确值；旧历史保留未知，不补造快照 |
| `getRuntimeInfo()` 返回 adapter config 中的 model / effort | 不是服务端确认，更不是逐回合实际模型证明 | 分开保存 requested、启动/恢复返回值和 reroute 事件 |
| 未看到 `allowProviderModelFallback:false` 或 `model/rerouted` 处理 | 不满足禁止静默偏离选择 | 按原计划禁用对应 fallback，观测 reroute 并由 Server 打断 |
| `isAvailable()` 检查 binary 可用，不查询 `account/read` | 安装、认证、模型权限、额度不是同一个状态 | 独立能力诊断和启动错误分类，不用模型列表证明可推理 |
| 模式探测失败返回空目录，`setFeature(plan_mode)` 本身不拒绝 | 直接调用时可能缺少规划能力校验 | Server 启动前校验能力，显式失败并保留草稿 |

以上是需求差异和本次代码边界，不表示已经复现了 Paseo 用户故障。特别是本次没有用模型生成验证 model / effort 是否实际生效。

来源：[runtime info:4576](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L4576)、[模式探测:3727](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L3727)、[available:7511](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L7511)。

## 6. 流式输出、工具与事件重放

adapter 将原始通知映射成通用 `AgentStreamEvent`，包含文本、reasoning、tool call、usage、turn 和 permission。工具映射单独在 [tool-call-mapper.ts](../../../paseo/packages/server/src/server/agent/providers/codex/tool-call-mapper.ts)。

可借鉴的处理：

- assistant delta 按 item ID 缓存并流式发送；completed 全文已经显示时不重发，只补缺少的后缀。
- item started / completed 和 legacy `codex/event/*` 可能镜像同一工具，使用各类 ID 集合避免重复。
- userMessage 回显按 provider message ID 去重，关联 `clientMessageId`，不按文本相等去重。
- `turn/diff/updated` 是整回合累计 diff，不能当作一次新的文件修改工具。
- 子 Thread 独立路由；子 Turn 完成不结束 root Turn。映射尚未建立时有限缓存早到的 child 通知，再按归属回放。

Vibench 还需要补足：

- Paseo 的 raw event 主要进入 trace logger，未知 notification 记日志后忽略；这不具备 Dispatcher outbox 的先落盘、seq / ACK 和跨重启重放契约。
- 去重集合多为进程内、回合内状态。Vibench 应在 Server 以稳定来源键保证重放不重复生成消息、问题和 Plan 版本。
- assistant mapper 没有保留 `phase=commentary/final_answer`。最终文本若不以 delta 拼接结果开头，补尾函数会返回完整最终 item；不能把这个分支当作最终全文纠正已展示内容的完整方案。
- 未见 standalone `error` 的专门解释；失败主要来自 `turn/completed` 和 transport。Vibench 要区分重试中的 error 与终止失败，并合并重复失败信息。
- adapter 的事件投影不能成为原文存档的唯一来源，尤其是 Plan、错误和未知 item。Server 保留原始事件后再生成 timeline。

来源：[通知分发:5401](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L5401)、[delta / Turn:6009](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L6009)、[completed / 文本补尾:6542](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L6542)、[用户回显:6777](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L6777)、[raw trace:381](../../../paseo/packages/server/src/server/agent/providers/codex/app-server-transport.ts#L381)。

## 7. 提问：同步 RPC 与异步消息不能混淆

### 同步 server request

Paseo 注册 `item/tool/requestUserInput`，同时保留旧名 `tool/requestUserInput`。收到问题后生成 question permission 和 running tool call，把 RPC handler 挂在 Promise 上。用户回答使 Promise resolve，transport 用原 RPC ID 回写 `{answers:{[questionId]:{answers:string[]}}}`。

可借鉴“业务 request ID 与原 RPC ID 分离、请求等待用户、按原 ID 回复”的结构，但回答策略与 Vibench 有明显冲突：

1. Paseo 以 `question.header` 读取 UI answer，再映射到 question ID；header 重复时无法表达独立答案。
2. 字符串被 trim；multiSelect 用逗号拆分。不能用于 Vibench 原样自由输入，也不能假设当前 Codex schema 支持 multiSelect。
3. `allow` 但无法映射答案时会取每题第一项。Vibench 必须拒绝不完整回答，不能把确认、默认项或超时当作用户已选。
4. 同步 handler 未读取 `isBlocking`；`isSecret` 虽被保留，却没有专门秘密答案存储策略，回答还会写入普通 tool timeline。
5. `serverRequest/resolved` 的主动清理只映射了 MCP elicitation，不能作为普通问题取消和迟到回答处理的完整参考。

因此 Vibench 应直接用稳定 question ID，保留 blocking 与 secret 语义，并用进程代次 / Thread / Turn / item / 原 RPC ID 校验响应归属。整组反馈仍按原计划取消旧请求后发新 Turn；Paseo 的 permission deny 不能代替这个业务流程。

来源：[handler 注册:3946](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L3946)、[同步问题:7050](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L7050)、[header 回答映射:1334](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L1334)、[回答与默认项:4671](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L4671)、[resolved:5401](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L5401)。

### Paseo 另有 async agentMessage 问题

[async-questions.ts](../../../paseo/packages/server/src/server/agent/providers/codex/async-questions.ts) 识别 `agentMessage` 中 `delivery:'async' + questions`。这种问题不是挂起的 server RPC：待答状态保存在 Session metadata，回答被拼成普通文本，在 active Turn 中 steer，空闲时作为后续 prompt。它可以在原 Turn 完成后仍等待用户。

这与原计划中 `item/tool/requestUserInput.isBlocking=false` 是两种不同形态。本次没有对 `0.161.0` 运行时验证 async message 形态，Vibench 首期不应因为 Paseo 存在该代码就新增第二套问题协议。阶段 0 若实际观察到它，再决定是否支持。

命令审批、文件审批、MCP elicitation 仍是独立请求类型，不能都变成业务问题卡。Paseo 对 URL elicitation 或必填 form 有明确 decline，可借鉴这种显式处理方式。

## 8. Plan：借鉴事件边界，重写业务模型

Paseo 的过程是：completed plan item 被记为 latest Plan；成功 `turn/completed` 后合成 `CodexPlanApproval` permission 和 `plan_approval` timeline 卡。批准时关闭 `plan_mode`，生成 implementation prompt，由 Manager 在同一个 Session / Thread 发起下一 Turn。

这证明审阅状态可以由宿主应用管理，不需要 Codex 原生 `ExitPlanMode` RPC；也提供了“成功结束后才可执行”的顺序参考。其具体行为不满足 Vibench 版本化交接：

| Paseo 行为 | Vibench 应采用的行为 |
| --- | --- |
| Plan 合成为 pending permission，持有本地 handler | `source='codex_plan_item'` 的持久版本 / 审阅状态，无虚构待回复 RPC |
| Plan mode 下允许把 `turn/plan/updated` 步骤转 Markdown 当旧版 proposal | 仅 completed 的原生 plan item 创建版本；进度列表不是正式 Plan |
| `normalizePlanMarkdown()` 去行尾空格并 trim | 保留 completed plan item 的完整 text，格式化展示不能污染版本原文 |
| 只维护 latest Plan，批准后原 Thread 继续 | 按来源 ID 去重、保存各版本，执行确认的 version ID |
| 使用 Paseo 的 implementation prompt 前后缀 | 复用 Vibench `composeExecutionPrompt`，逐字传指定版本 |
| 新 prompt 会撤销旧 synthetic approval | 版本和批注不删除；新规划有独立来源关联 |
| 同一 Agent / Thread 切回 code | 创建独立执行 Session，可选另一 Agent / Model / Effort；原生 ID 不跨 Agent resume |

Plan 预设覆盖顺序可借鉴，Plan approval 模型不能复制。`item/plan/delta` 展示、completed text 最终权威、失败/打断候选不可执行等逻辑仍需 Vibench 自己实现与实测。

来源：[Plan 规范化:1084](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L1084)、[synthetic approval:3879](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L3879)、[成功终态:6130](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L6130)、[进度兼容路径:6192](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L6192)、[批准:4798](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L4798)。

## 9. 持久化、恢复与历史读取

Paseo Agent JSON 保存 provider、cwd、config、runtimeInfo、persistence handle 和生命周期摘要。Codex `describePersistence()` 保存原 Thread ID、model、thinking option、mode、system prompt、MCP 和 async 问题记录。featureValues / providerOptions 等还有通用 Agent config 承担，不应只复制 handle metadata 就声称恢复完整。

加载走 `ensureAgentLoaded()`：等待已有 close、合并并发加载、读持久记录；有 handle 用原 provider resume，没有 handle 才创建首个 Session。Manager 在生命周期队列里重新读取归档状态后决定 interactive 或 history purpose，避免过期读取启动了不该存在的 writer。

Interactive Codex resume 新建 App Server，`thread/loaded/list` 后必要时 `thread/resume`，再 `thread/read(includeTurns:true)` 转历史。恢复失败直接报错，不悄悄换新 Thread。active Paseo Agent 对应原生 archived Thread 时，会显式 unarchive 后再 resume。

历史浏览走另一条路径：临时进程只握手、`thread/read` 和子 Thread history，然后在返回前 dispose，不 resume、不 unarchive，也不要求已删除的工作目录仍可执行。这个分离可避免仅打开历史就占用 Codex writer 或改变归档状态。

对 Vibench 的约束：

- 沿用原 Session 的 Agent 和配置快照。Paseo resume request 本身没有完整显式 model / effort 回传核对，不足以证明 Vibench 的固定模型恢复契约。
- 原生历史读取用于补展示和查背景，不是重放执行。Codex 记录与 Server DB / Dispatcher outbox 无共同事务，不能承诺工具副作用恰好一次。
- 同步 RPC handler 是进程内 Promise，不会因为存了 permission 就在新进程复活。Paseo async 问题持久化不能证明同步问题可恢复；Vibench 仍要区分 Server 重启、Dispatcher 重启和 detached 请求。
- 主创建/恢复 handle 未保存可供跨 Agent 交接的 `thread.path`，没有给 Claude ↔ Codex 指定版本交接提供现成实现。按原计划单独验证路径可读性，缺失时保留 Server 记录关联。
- archive、close、history read 语义各自独立。Vibench 若只需要 stop，不应额外调用 Codex native archive。

来源：[持久化 schema](../../../paseo/packages/server/src/server/agent/agent-storage.ts)、[describePersistence:4911](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L4911)、[loader](../../../paseo/packages/server/src/server/agent/agent-loading.ts)、[恢复队列:1303](../../../paseo/packages/server/src/server/agent/agent-manager.ts#L1303)、[resume:4061](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L4061)、[history-only:3967](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L3967)、[native archive:7471](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L7471)。

## 10. Transport 适合参考，但不宜整份复制

该模块小，容易抽取出 JSONL framing、pending map、server request Promise 回答和进程退出拒绝逻辑；它仍有与 Vibench 需求不同的边界：

| 当前实现 | Vibench 要求 |
| --- | --- |
| 只识别数字 RPC ID | 按锁定协议接受数字 / 字符串 ID，并保留原值 |
| 未注册 server request handler 时返回成功 `{}` | 明确返回协议适用的错误 / 拒绝 / 取消，保存原因 |
| 通用 RPC 默认超时 14 天；start 90 秒；interrupt 2 秒 | 初始化、目录、read、启动和停止分别有可解释的 deadline；用户待答与控制 RPC 分开 |
| 监听 child error / exit，没有独立处理 stdout EOF | 测试 EOF 但进程未退出、管道写失败 / 背压、分片及无效 JSON |
| 非 JSON 行仅记录并忽略 | 明确诊断策略，避免一直等一个已失去协议连接的进程 |
| 使用固定 `codex_app_server_daemon` clientInfo，注释解释用途是保持请求 originator 身份 | 使用 Vibench 自己的 clientInfo；不把特殊名字当作接入前提 |
| 手写 Zod schema，含大量旧事件 / 字段兼容 | 采用计划锁定版本生成的协议绑定，再只暴露 Vibench 自己的跨端消息 |

默认超时长不等于可以取消长推理；应该区分 RPC 受理、回合运行和人工回答三种时限。Vibench 仍需验证 Bun 编译产物的 stdio 和进程树清理，Node 源码无法替它证明兼容。

来源：[transport 全文](../../../paseo/packages/server/src/server/agent/providers/codex/app-server-transport.ts)、[clientInfo:147](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.ts#L147)。

## 11. 给 Vibench 的落地建议

保留现有计划的独立 stdio 路径与 Dispatcher / Server 分工。每 Session 一个进程可以先采用；Paseo 提供了对应代码结构，但本次没有资源占用数据，不能宣称它比共享进程更省内存或启动更快。

建议把改造集中在现有窄接口，不引入 Paseo 的整个 Provider / plugin 系统：

| Vibench 位置 | 建议改造 |
| --- | --- |
| [claude/driver.ts](../../apps/dispatcher/src/claude/driver.ts) | 提取 AgentDriver；通用原生 ID、配置快照、spawned / started / raw event / exited；send 与回答支持异步受理 |
| [session-manager.ts](../../apps/dispatcher/src/session-manager.ts) | Agent 判别选择驱动；保留 outbox、seq、PID 和 pending；started 顺序与重启失效规则保持明确 |
| [sessions/launch.ts](../../apps/server/src/domain/sessions/launch.ts) | `prepareStart / prepareResume / prepareExecution` 全部从正确的 Session 快照取配置；retry 不重套 Issue 新默认值 |
| [plan-review.ts](../../apps/server/src/domain/plan-review.ts) | 扩展 Plan 来源，解除只有 ExitPlanMode request 才能有 Plan 的假设；执行始终绑定用户确认版本 |
| [sessions/recovery.ts](../../apps/server/src/domain/sessions/recovery.ts) | 进程结束与 Turn 结束分开；恢复原 Agent / native ID / 配置；RPC detached 与 Plan 审阅分别处理 |
| Server 新增 Codex 事件解释器 | 原始事件先持久化，再生成 timeline / question / Plan，稳定来源键保证幂等 |

### 阶段 0 的实验优先顺序

原计划的实验清单仍有必要。根据 Paseo 暴露的实现难点，建议按以下顺序减少返工：

1. **驱动最小闭环**：真实 Bun 产物启动 / 初始化 / 能力查询 / Thread 创建；确认 first started 顺序；无效模型、未登录、未知请求都有显式结果；测试初始化失败后 PID 已退出。
2. **受理与竞态**：真实普通 Turn 的原文回读和 model / effort；steer 前后 Turn 切换、response 丢失、start 成功但 native ID 晚到时打断。受理未知不自动重发。
3. **Plan 与提问**：非 medium effort 的 plan mode；completed plan 原文逐字保存；进度更新不建版本；question ID、isBlocking、secret 拒绝、取消、迟到回答、整体反馈分别核对。若看到 async agentMessage，再记录实际版本和范围。
4. **持久化与故障**：Server 单独重启、Dispatcher 重启 / 强杀、工具运行中退出；重放不生成第二张问题卡或第二份 Plan；恢复原 Thread 和配置，确认 orphan 清理。
5. **跨 Agent 指定版本执行**：Claude → Codex、Codex → Claude，以及同 Agent 换模型；失败可重试且不换版本、不把旧 Agent ID 当 resume 输入；记录路径不可用时有明确退化。

每个实验保存脱敏 RPC、CLI 版本、断言、进程清理结果和资源开销。fake transport 适合稳定重现竞态，真实 CLI 负责验证 schema 与行为；两种证据都保留。

## 12. 可复用的测试素材与本次校验

| 现有文件 | 值得迁移的行为断言 | 证据限制 |
| --- | --- | --- |
| [app-server-transport.test.ts](../../../paseo/packages/server/src/server/agent/providers/codex/app-server-transport.test.ts) | 非 JSON 行不丢 pending、dispose 拒绝 pending、等真实退出、双向请求回写 | fake child / stream，不验证本机 CLI |
| [codex-app-server-agent.test.ts](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.test.ts) | steer A/B 竞态、不确定错误不 fallback、native ID 晚到的 interrupt、历史失败清理、回显去重、文本补尾 | 主要为注入 / fake 事件；Plan 和提问断言含 Paseo 专属语义 |
| [codex-app-server-agent.process-exit.test.ts](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.process-exit.test.ts) | active crash、intentional close、idle reconnect、reconnect 失败后的下一次运行 | fake App Server，不能替代强杀实验 |
| [codex-app-server-agent.spawn-error.test.ts](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.spawn-error.test.ts) | executable 不存在、目录刷新超时后关闭进程 | 未验证所有 OS / Bun 行为 |
| [codex-app-server-agent.local.e2e.test.ts](../../../paseo/packages/server/src/server/agent/providers/codex-app-server-agent.local.e2e.test.ts) | 真 CLI 接本地模拟 provider、审批 / 提问的传输往返 | 模拟模型响应，不等于真实模型主动提问 |
| [codex-plan-mode.real.e2e.test.ts](../../../paseo/packages/server/src/server/agent/providers/codex-plan-mode.real.e2e.test.ts) | 原生 Plan 输出及 timeline 映射 | 固定 medium、旧模型场景，不覆盖指定版本跨 Agent 执行 |
| [codex-history-lifecycle.real.e2e.test.ts](../../../paseo/packages/server/src/server/agent/providers/codex-history-lifecycle.real.e2e.test.ts) | history-only 读后释放进程、不改变 native archive，失败也释放 | 不覆盖 Vibench outbox / Server 双重故障 |
| [send-during-tool-call-codex.real.e2e.test.ts](../../../paseo/packages/server/src/server/daemon-e2e/send-during-tool-call-codex.real.e2e.test.ts) | 工具运行中追加与 daemon 状态 / timeline | Paseo 的通用调度语义，不直接证明 Vibench 的投递状态 |

本次只交付 research note，没有修改业务代码。未运行单元测试、真实 CLI 推理、浏览器或模拟器验收；没有为调研安装整个 monorepo 依赖。

当时在 Paseo checkout 中的校验结果（以下命令相对 Paseo 根目录）：

- 文档 frontmatter、代码围栏、末尾换行及 77 个本地引用的目标存在性 / 行号范围检查通过；`git diff --cached --check` 空白检查通过。
- `npm run typecheck` 无法执行类型检查：缺少 `tsgo` 等本地依赖。
- `npm run lint` 无法执行：`oxlint: command not found`。
- `npm run format:check:files -- kb/notes/2026-10-08-codex-integration-lifecycle-research.md` 无法执行：`oxfmt: command not found`。未运行会改写文件的全仓库格式化。
- 检查脚本和命令日志保存在 [Paseo 的 tmp/2026-10-08-codex-lifecycle-research/](../../../paseo/tmp/2026-10-08-codex-lifecycle-research/)，不提交临时材料。这些检查不构成 Codex 运行时验收。

阅读顺序建议：先读 transport，再读 Session 的 `connect / startTurn / steerActiveTurn / interrupt / close`，最后按需求阅读 model、Plan、question、history。`codex-app-server-agent.ts` 约 7600 行，包含长期积累的兼容与产品行为；以职责和测试断言为单位提取经验，避免从整份拷贝开始。
