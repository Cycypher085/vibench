---
created: 2026-11-27
updated: 2026-12-05
status: completed
tags:
  - claude
  - api-key
  - provider
  - agents-page
  - devices-page
  - coordinator
---

# 一期：Provider 选择与 API Key

本 spec 属于 [Claude 的两个 Provider：订阅与 API Key](index.md)，是第一期。共用概念与跨期约定见总 plan。2026-12-03 由原「API Key 配置、认证切换与自动回退」改写：去掉认证方式、Issue 覆盖、自动切换和 Base URL，改为在每一处选择上选 Provider。

## PRD

### 背景

用户想在订阅额度用完、或者某些任务值得花钱的时候，让 Claude 会话改用 Anthropic API Key 运行。订阅和 API Key 跑的是同一批模型，区别只在谁付钱，所以把它们当成 Claude 的两个 Provider：选模型之前先选 Provider，选择权始终在用户手里。

### 目标

- 在 Agents 页配置并测试账号级 API Key。
- 所有选 Agent 和模型的地方都能选「Claude 订阅」或「Claude API」。
- 会话的 Provider 创建时定下，重试和恢复沿用。
- 选择时看得到订阅额度和 API Key 的状态；设备页、首页同时展示两边。

### 功能与交互

#### 1. Agents 页：Claude API 凭证

在 Agents 页新增「Claude API 凭证」区块，账号内一份，通过受保护连接的设备共用：

- **API Key**：密码框输入。未配置时显示「未配置」；已配置时不回显明文，只显示脱敏预览（如 `sk-ant-…a1b2`）和更新时间，提供「更换」「清除」。
- **测试**：用已保存的 Key 或输入框里待保存的 Key 发一次最小的真实请求，反馈「可用」或具体错误（Key 无效、余额不足、网络或代理不通）。测试不改变已保存的配置。不需要设备在线。
- **清除**：确认弹层说明后果：之后选了「Claude API」的选择都启动不了（见第 3 节），已有的 API 会话重试或恢复会被拒绝。清除不改写任何已保存的选择。
- **余额不足提示**：某条 API 会话收到明确的余额不足错误后，这里显示告警条「最近一次 API 请求余额不足（时间）」。测试通过或之后有 API 会话的回合正常结束时自动消失。

#### 2. 选择 Provider

- **哪里能选**：Issue 表单里的各组选择（初始会话、执行、验证、Code Review、合并），执行 Plan 弹层，新建会话弹层，合并与 Rebase 弹层，提示词页的执行与接力默认，Side 设置，预设，新建 Coordinator 时的角色默认与 Router，Coordinator 里 Worker 的选择。
- **怎么选**：Agent 选 Claude 时，先在「Claude 订阅」「Claude API」之间选，再选模型和 Effort。Codex 没有这一步。卡片和摘要按 `Claude 订阅 · claude-opus-5-5 · xhigh`、`Claude API · claude-sonnet-5-5 · 默认` 写。
- **预设**：Provider 是预设的一部分，同一模型的订阅版和 API 版是两个预设。
- **看得见的状态**：
  - 「Claude 订阅」：目标设备最近已知的 5 小时或 7 天额度已达上限且未到重置时间时，标「已达上限 · 15:00 重置」。仍然可以选，选了就照现有规则等额度。
  - 「Claude API」：未配置 Key 时不可选，提示去 Agents 页配置；有余额不足标记时标「最近余额不足」，仍可选。
  - 本机未登录订阅时，「Claude 订阅」照现有规则不可用。设备装有 claude、账号配有 Key、当前 Dispatcher 连接受保护时，可用「Claude API」。
- **默认值**：内置执行默认、Router 默认都是「Claude 订阅」。账号默认、预设里保存的 Provider 原样沿用。

#### 3. 会话的 Provider

- 每条 Claude 会话创建时记下 Provider，与 Agent、Model、Effort 一起显示在会话配置区。
- 失败重试、手动恢复、Dispatcher 重启后的自动恢复、额度重置后的继续都沿用原 Provider。
- 原 Provider 是「Claude API」而账号的 Key 已清除或解不开：启动、重试、恢复都拒绝，原因写「这条会话用 Claude API 运行，当前没有可用的 API Key。请到 Agents 页配置；会话不能换成订阅继续」。
- 订阅会话撞了额度：照现有流程进「等待额度」。想立刻接着做，用户自己新建一条会话并选「Claude API」。
- **Reporter** 用它回报的那条会话的 Provider。
- **认证来源不一致**：claude 启动时报告的实际认证来源和 Provider 对不上（订阅会话报告用了 API Key，或 API 会话没用上配置的 Key），会话配置区显示红色告警「实际认证来源与所选 Provider 不一致」，并记一条时间线条目。
- 上线前的历史会话显示「Provider 未记录」，按订阅运行。
- Codex 会话不显示 Provider。

#### 4. Coordinator

- Router 的 Provider 在新建 Coordinator 时选，默认「Claude 订阅」，存进 Coordinator 的快照。
- 角色默认带 Provider，来自提示词页的账号默认。
- Worker 的 Provider：Router 开 Worker 时如果用户明确要求了 Provider，Router 可以在 `open_worker` 里传；没传就用这个 role 默认的 Provider。Worker 的配置处显示它的 Provider。（2026-12-03 用户确认：Router 可以传，限制只写在工具说明里，不做强制。）
- Router 或 Worker 撞了订阅额度，照现有规则等待，不自动换 Provider。

#### 5. 设备页与首页

- **设备页 → Claude Code 卡片**：保留订阅的账号、套餐、保护状态和 5 小时 / 7 天额度；下方加「Claude API」子块，显示配置状态和余额不足告警。本机未登录订阅但账号配了 Key 时写「本机未登录订阅 · Claude API 可用」。当前卡片还有原二期的剩余美元占位文案，[二期已取消](admin-billing-quota.md#关闭决定)。
- **首页 → 设备与额度**：保留订阅额度条；配了 Key 时在 Claude 行加一个「API」小标签，有余额不足标记时标出。

### 不做的事

- 自动切换 Provider；跨 Provider 恢复或重试。
- 自定义 Base URL 与第三方网关。
- 统计 API 花费或估算剩余美元额度。
- 多把 Key 轮换、按设备配置 Key。

### 验收标准

1. **凭证**：配置 Key 后刷新仍显示已配置与脱敏尾号，任何响应里没有明文；测试用真实请求区分「可用」「Key 无效」「余额不足」「网络不通」，不覆盖已保存的配置。
2. **选择**：上面列出的每一处都能选 Provider，保存后再打开仍是原来的选择；没配 Key 时「Claude API」不可选并给出原因。
3. **运行**：选「Claude API」的会话实际用账号的 Key 完成对话（claude 报告的认证来源对得上），设备未 `claude login` 也能启动；选「Claude 订阅」的会话实际走 OAuth，即使设备的 shell 环境或仓库的 Claude 设置里有 `ANTHROPIC_API_KEY` 等配置。
4. **快照**：订阅会话在账号默认改成 API 之后，重试、恢复、额度继续都仍是订阅；API 会话在 Key 清除后重试或恢复直接被拒，不降级成订阅；历史会话按订阅运行并显示「未记录」。
5. **可见**：订阅额度达上限时，选择器上的「Claude 订阅」标出上限与重置时间；Vibench 不改用户的选择。余额不足标记的出现与清除符合第 1 节。
6. **Coordinator**：Router 和 Worker 按各自的 Provider 运行，Worker 未指定时取 role 默认。
7. **Reporter**：API 会话的 Reporter 用 API，订阅会话的 Reporter 用订阅。
8. **安全**：`~/.halt.claude` 对两个 Provider 同样生效；Agent 在会话里执行 `env`、`printenv` 看不到 API Key；日志、`as_sessions.launch`、会话事件、推送里没有明文。
9. **设备页与首页**：同时显示订阅额度与 Claude API 的状态。

## Tech Design

### 现状（2026-12-03 核对）

- **协议**：`PROTOCOL_VERSION = 23`（`packages/protocol/src/common.ts:28`）。`session.start` 的 `env` 只许 `^VIBENCH_[A-Z_]+$`；`agent.inspect` 只有 `{ agent }`。
- **API**：`API_VERSION = 79`（`packages/connection/src/version.ts:3`）。
- **选择**：`AgentSelection { agent, model, effort }`（`packages/http/src/follow-ups.ts`）。存选择的地方：
  - `issues` 的 `agent/model/effort`，以及 `execute*`、`verification*`、`review*`、`merge*` 四组列；
  - `sessions.agent/model/effort`；
  - `follow_up_agent_settings`、`side_agent_settings`、`agent_presets.presets`（JSON）；
  - Coordinator：`crd_coordinators.defaults`（`RoleDefaults` JSON）、`crd_workers.agent/model/effort`、`as_sessions.agent/model/effort` 与 `as_sessions.launch`（`LaunchOptions` JSON）。
- **Dispatcher 拼环境**：`agentEnvironment()` 继承宿主机环境（去掉 `VIBENCH_*`），经 `withRuntimeEnv`、`claudeEnvironment(proxy, …)` 拼出。`SdkSession` 用 `settingSources: ['user','project','local']`，`--settings` 的 env 层只放代理变量（`sdk-driver.ts:314-328`）。**settings 的 env 会覆盖进程环境**（`proxy.ts` 注释里 NO_PROXY 的教训），所以只删进程环境变量挡不住仓库 `.claude/settings*.json` 或 `~/.claude/settings.json` 里的 `ANTHROPIC_*` 和 `apiKeyHelper`。
- **认证判断**：`SdkDriver.inspectWith()` 读 `accountInfo()` 和 `supportedModels()` 来定 `authenticated`。它们多半不真正向 API 发请求验证 Key（探针确认），所以不能用来「测试连接」。
- **消息解析**：Claude 的视图在 `packages/sessions/src/adapters/claude/view.ts`；`apps/server/src/agents/claude/{view,quota}.ts` 只是转发。SDK 0.3.283 的余额不足是 assistant 消息上的 `error: 'billing_error'`（`SDKAssistantMessageError`），`system/init` 带 `apiKeySource`（`'ANTHROPIC_API_KEY' | 'apiKeyHelper' | '/login managed key' | 'none'`；Bearer token 也报 `none`）。
- **两套会话**：Issue 会话走 `apps/server/src/domain/sessions/`（`launch.ts`、`service.ts`）；Coordinator 的 Router / Worker 走 `packages/sessions`（`lane.ts:130-148` 拼 `session.start`）。会话包不引用 `apps/`，宿主能力经 `host` 注入。
- **额度**：`agent_quota` 按（设备、Agent、账号、窗口）存，`presentQuota()` 给出未过期的 `exhausted`。

### 方案

`AgentSelection` 和 `AgentChoice` 加 `provider`，选择与两套会话保存 Provider。Server 在发送 `session.start` 或 `agent.inspect` 的边界解密 Key，经协议 v25 的 `claudeAuth` 交给 Dispatcher。订阅模式清理可能改变计费来源的变量和设置。API 模式用文件 helper 交付 Key，会话工具的环境和进程参数中没有 Key。Server 记录 claude 报告的认证来源，对不上就报警。

关键决策：

1. **Provider 随选择保存**。当前 Claude 选择会给出实际 Provider，Codex 的值为 `null`。输入省略时按对应选择的继承规则取值，内置默认是订阅。Codex 请求带非空 Provider 时返回 400。迁移只加可空列和 JSON 字段，历史 Claude 会话继续走订阅，页面显示「未记录」。
2. **密钥交付使用文件 helper**。Dispatcher 在 `state_dir/claude-auth/` 为每次启动或探测创建权限为 `0700` 的临时目录，凭证文件权限为 `0600`。`--settings` 设置 `apiKeyHelper`，环境与 settings 的 env 层将优先于 helper 的 `ANTHROPIC_API_KEY`、`ANTHROPIC_AUTH_TOKEN` 置为空串。凭证明文不进入内联 JSON、进程参数或子进程环境。正常结束、停止和启动失败会清理文件，启动 Dispatcher 时也检查前次残留。2026-12-04 用户接受同一系统用户的工具仍能主动读出 Key，见 [KI-145](../../known-issues.md#ki-145--claude-api同一系统用户运行的会话工具可以主动读取-key)。
3. **订阅模式清理外部认证配置**。进程环境清除外部 Key、自定义 Bearer、OAuth token 环境覆盖、Base URL 和外部 Provider 开关等值，同时以 `--settings` env 层覆盖下层设置。`apiKeyHelper` 单独设为空串。省略 `claudeAuth` 的 `agent.inspect` 沿用订阅模式。探针范围见 [Claude Code 行为](../../docs/claude-code-behavior.md#p-claude-认证来源v25)。
4. **记录认证来源**。Server 从 `system/init` 读 `apiKeySource`。订阅会话期望 `none`，还需结合实际回合才可确认 OAuth 生效。API 会话期望 `apiKeyHelper`。发现不一致时在会话上标记并写时间线条目。
5. **测试连接由 Server 发真实请求**。`POST https://api.anthropic.com/v1/messages`，`claude-haiku-5-5`、`max_tokens: 1`，经 `VIBENCH_ANTHROPIC_PROXY`（默认取 `VIBENCH_PUSH_PROXY`）。按状态码与 `error.type` 区分 `authentication_error`、余额不足（`billing_error` 或 400 的 credit balance 文本，探针确认）、网络或代理错误。
6. **「Claude API」在设备目录里是单独一项**：`GET /api/devices/:id/agents` 的 `AgentEntry` 加 `provider`。账号配了 Key 时多返回一项 `{ agent: 'claude', provider: 'api' }`，它的 inspection 来自带 `claudeAuth` 的 `agent.inspect`，缓存键带 Provider，不写 `device_agents` 表（那张表只记本机订阅的登录状态，额度按它的账号存）。凭证变动时作废这一项的缓存。
7. **余额不足会标记在当前凭证**。API 会话出现 `billing_error` 时写 `claude_api_credentials.balanceLowAt` 并推送，会话照常结算失败。测试成功或当前凭证的会话观测到 helper 且正常完成回合时清掉标记。余额标记只供查看，选择仍然可用。
8. **托管入口改凭证要新近验证**：`PUT` / `DELETE /api/claude-api-credentials` 和改 Key 的测试，在隧道入口复用通行密钥 5 分钟内的补验（`passkey_verification_required`）。
9. **凭证从受保护的 Dispatcher 连接发送**。安装版的本机配对默认走 owner Unix socket，普通 TCP 回退仍可运行订阅和 Codex。子设备发 Key 要显式开启，使用独立设备监听器的原生 TLS 和受信的 HTTPS 地址。检查以当前连接为准，不满足时在写帧前返回 `claude_api_transport_unprotected`。见 [安装版配置](../../docs/deployment.md#安装版) 和 [多设备](../../docs/multi-device.md)。

### 数据变动

#### 1. 协议（`packages/protocol`，单独提交）

- `PROTOCOL_VERSION` 23 → 24，补版本注释：「24: claudeAuth in agent.inspect and session.start」。
- `commands.ts`：
  - `claudeAuthSchema`：discriminatedUnion，`{ mode: 'subscription' }` 或 `{ mode: 'api_key', apiKey: z.string().min(1) }`。
  - `agentInspectPayload`、`sessionStartPayload` 各加 `claudeAuth: claudeAuthSchema.optional()`，refine 只许 `agent === 'claude'` 带。
  - `claudeRuntimeSchema` 不动。
- 先改 `fixtures/` 与测试，再改 zod，然后 `pnpm gen:schema`。

#### 2. HTTP 契约（`packages/http`、`packages/connection`，单独提交）

- 实施分支的 `API_VERSION` 基线是 82。API 83 登记凭证，84 登记 Provider，85 收齐选择类型和必返字段，86 登记 Coordinator 认证观测，87 提供 Router 历史登记。rebase 到 `coordinator-rethink`（基线 85）后依次改为 86–90，Dispatcher 协议的 `claudeAuth` 改为 v25（v24 已被 `read_bash_write` 占用）。每次更新 `apps/server/src/http/api-contract.ts` 并运行 `pnpm api:contract --record --base HEAD`，先前指纹保留。
- `follow-ups.ts`：`ClaudeProvider = 'subscription' | 'api'`；`AgentSelection` 加 `provider?: Open<ClaudeProvider> | null`（输出：Claude 必有，Codex 为 null）。`AgentPreset`、`SaveAgentPresetInput` 随之带上。
- Web 的 `AgentEntry` 加 `provider: Open<ClaudeProvider> | null`。
- `sessions.ts`：`Session` 加 `provider: Open<ClaudeProvider> | null`（Codex 和历史会话为 null，Web 对 Claude 的 null 显示「未记录」）、`authSource: string | null`（观测值）、`authMismatch: boolean`；`KnownItem` 加 `auth_mismatch`。
- `claude-runtime.ts` 不动。新增 `claude-api.ts`：
  ```ts
  export interface ClaudeApiCredentialsView {
    configured: boolean;
    keyPreview: string | null;      // sk-ant-…a1b2
    unreadable: boolean;            // 存着但解不开（换了 VIBENCH_AGENT_KEY）
    balanceLowAt: string | null;
    updatedAt: string | null;
  }
  export interface SaveClaudeApiCredentialsInput { apiKey: string }
  export interface TestClaudeApiCredentialsInput { apiKey?: string }  // 省略：测已保存的
  export interface TestClaudeApiCredentialsResult {
    ok: boolean;
    error?: { code: 'invalid_key' | 'balance_low' | 'network' | 'upstream'; message: string };
  }
  ```
- `stream.ts`：`PushEvent` 加 `{ type: 'claude_api.updated'; credentials: ClaudeApiCredentialsView }`。
- Coordinator 的创建输入与 Router、Worker 配置带 `provider`。Router 视图和 Worker 状态返回 `authSource` 与 `authMismatch`。Router 启动失败保留底层 `errorCode`（有值时）。`router.sessions` 提供当前及以往的登记，历史不一致项经现有会话条目接口读取。

#### 3. 数据库（`apps/server`，按 `apps/server/AGENTS.md`「迁移」生成并演练）

- 新表 `claude_api_credentials`：`userId`（主键，cascade）、`apiKeyEncrypted`（`v1:<iv>:<tag>:<ciphertext>`）、`keyPreview`、`balanceLowAt`、`createdAt`、`updatedAt`。
- 加可空列：`issues.provider`、`executeProvider`、`verificationProvider`、`reviewProvider`、`mergeProvider`；`sessions.provider`、`sessions.authSource`；`follow_up_agent_settings.provider`；`side_agent_settings.provider`。
- `agent_presets.presets` 的 JSON 元素加可选 `provider`，预设的同一性比较带上它。
- `packages/coordinator`：`crd_workers.provider` 加列；`RoleDefaults` 的 `AgentChoice` 加可选 `provider`（JSON，不迁移）。
- `packages/sessions`：`as_sessions` 加 `provider` 列（只存 mode）。`LaunchOptions` **不放** `claudeAuth`，因为 `launch` 整份存库。
- 新活动或时间线条目 `auth_mismatch`。

### 逻辑变动

#### `apps/dispatcher`

- `agents/claude/runtime.ts`（或新建 `auth.ts`）：`claudeAuthLaunch(auth, sessionId)` 返回 `{ setEnv, unsetEnv, settingsEnv, settings, cleanup }`，按上面决策 2、3 实现。`settingsEnv` 并进 `--settings` 的 env 层，排在代理变量之前（代理仍最后覆盖）。
- `agents/interface.ts`：`OpenOptions.claudeAuth?`；`AgentDriver.inspect(signal, { claudeAuth? })`。
- `sdk-driver.ts`：`inspectWith` 与 `SdkSession` 都用 `claudeAuthLaunch`。inspect 在 API 模式下按 `apiKeySource` 判 `authenticated`，`account` 返回 `{ label: 'API Key' }`。会话结束、进程组结束、启动失败三条路径都调 `cleanup`。
- `session-manager.ts`、`dispatcher.ts`：透传 `claudeAuth`；日志只记 `authMode`，不记 Key。
- 测试：`session-env.test.ts`（R8）覆盖两种模式下进程环境与 `--settings` env 层的取值；`claude-guard.test.ts` 覆盖 halt 阻断带 `claudeAuth` 的启动和探测；Key 文件的权限与清理。

#### `packages/sessions`

- `host.ts`：加 `claudeAuth(sessionRow): ClaudeAuth | { error }`，由 Server 实现（解密）；`lane.ts` 发 `session.start` 时按 `as_sessions.provider` 取用，拿不到就按启动前失败结算（不重试，原因同 PRD 第 3 节）。
- `adapters/claude/view.ts`：`isBillingError(message)`（`message.error === 'billing_error'`，以探针结果为准），`DerivedView.billingError`；从 `system/init` 取 `apiKeySource`。
- `host.recordQuota`：API 会话不记订阅额度。

#### `packages/coordinator`

- `AgentChoice.provider`；`chooseAgent` 在 Router 没传 `provider` 时取 role 默认的 Provider；role 默认不是 Claude 而 Router 指定了 Claude 时取 `default` 角色的 Provider，再没有就用 `subscription`。
- `open_worker` 加可选 `provider`，工具说明文字在 `packages/prompts`（`workToolsText`）里写明「只在用户要求时传」。
- Router 的 Provider 存进 Coordinator 快照，Router 会话按它启动。

#### `apps/server`

- **新增 `domain/claude-api-credentials.ts`**：`encryptSecret` / `decryptSecret`（HKDF info `vibench-claude-api-key-v1`）；`maskApiKey`；`ClaudeApiCredentialsService`：`getView`、`resolveKey(userId)`（解不开返回错误，不抛到页面）、`save`（清 `balanceLowAt`）、`remove`、`test`、`markBalanceLow`、`clearBalanceLow`。每次变动推送 `claude_api.updated`、作废设备目录里 API 那一项、`devices.publish`。
- **新增 `domain/anthropic-http.ts`**，提供带代理的 `fetch`（`undici` `ProxyAgent`）与 `testKey(apiKey)`。
- `config.ts`：`VIBENCH_ANTHROPIC_PROXY`（可选，URL 校验同 `VIBENCH_PUSH_PROXY`，缺省取后者）。
- **选择的解析**：`agent-selection.ts`、`follow-ups.ts`、`coordinator-defaults.ts`、`sessions/launch.ts`：所有读写选择的地方带 `provider`。`resolveSelection(…, provider)`：`subscription` 照旧要求 `authenticated`；`api` 要求已安装、凭证存在且解得开，再查 API 那一项目录里的模型。新会话把 Provider 写进 `sessions.provider`；重试、恢复只读快照。
- `SessionService.launch()`、`ReporterService.begin()`：发 `session.start` 前按会话的 Provider 组 `claudeAuth`。Reporter 取被回报会话的 Provider。拿不到 Key 时返回 `startError: { code: 'claude_api_key_missing' }`。按 R5，这属于「没有发出去」。
- `sessions/ingest.ts`：记 `authSource`，比对后写 `auth_mismatch`；API 会话不记订阅额度；`billingError` 时调 `markBalanceLow`；API 会话的回合 `completed` 时调 `clearBalanceLow`。
- `device-checks.ts`：Claude 的就绪分两项给出：订阅照旧；API 只要求已安装、保护未暂停、代理检查通过、账号有可用的 Key。
- HTTP：`GET/PUT/DELETE /api/claude-api-credentials`、`POST /api/claude-api-credentials/test`；新建 Coordinator 接口接受 Router 的 `provider`；`views.ts` 映射 `provider`、`authSource`、`authMismatch`。

#### `apps/web`

- API client、Query hook `useClaudeApiCredentials()`，`sync.ts` 处理 `claude_api.updated`。
- `features/agents/ClaudeApiCredentialsCard.tsx`（新）放进 `AgentsPage`。
- 选择器：`lib/agent-picker.ts`（`agentLine` 改成按 Provider 写名字、预设同一性带 Provider）、`AgentPicker`、`AgentPickerDialog`、`AgentSelector`、`lib/selection-problem.ts`（「未配置 Key」「订阅已达上限」）、`lib/new-session.ts`、`lib/follow-ups.ts`、`lib/side-agent.ts`。用到这些组件的弹层与表单随之带上 Provider：`IssueForm`、`InitialSession`、`SessionAgents`、`FollowUpList`、`NewSessionDialog`、`ExecutePlanDialog`、`MergeDialog`、`RebaseDialog`、`FollowUpAgentSettings`、`SideAgentSettings`，以及 Coordinator 的新建与 Worker 视图。
- `SessionConfiguration.tsx` 显示 Provider 与不一致告警；时间线渲染 `auth_mismatch`。
- `AgentList.tsx`、`DeviceQuota.tsx`：「Claude API」子块与首页小标签。
- `storybook/fake-server/`：凭证 CRUD、测试、目录里的 API 项、选择带 Provider（R1）。

### 实施步骤

- [x] **1. 真机探针**（结论见 `kb/docs/claude-code-behavior.md`，有效 Key 和实际 OAuth 另见真实走查）：
  - `--settings` 的 env 层置空串能否压住 user / project settings env 里的 `ANTHROPIC_API_KEY`、`ANTHROPIC_AUTH_TOKEN`、`ANTHROPIC_BASE_URL`，以及来自 user / project 的 `apiKeyHelper`；
  - `apiKeyHelper: "cat <0600 文件>"` 能否让会话用上 Key（`apiKeySource === 'apiKeyHelper'`），会话里的 Bash `env` 看不到 Key；
  - SDK 内联 `settings` 是否出现在 `ps` 的命令行里；
  - 余额不足时 SDK 消息的确切形状；用无效 Key 时 `accountInfo()` 是否仍报认证成功。
- [x] **2. 协议**（单独提交）：v25、`claudeAuth`、fixtures、`pnpm gen:schema`。
- [x] **3. HTTP 契约**（单独提交）：`provider`、凭证类型、推送、`API_VERSION` 87。
- [x] **4. Dispatcher**：`claudeAuthLaunch`、inspect、透传、清理与测试。
- [x] **5. Server 存储与凭证**：迁移、`claude-api-credentials.ts`、`anthropic-http.ts`、路由、`api-contract.ts`。
- [x] **6. 选择与会话**：两套会话与 Coordinator 的 Provider、预检、Reporter、观测来源、余额标记、设备就绪。
- [x] **7. Web**：凭证卡、选择器与各弹层、会话配置、设备页、首页、假 Server。
- [x] **8. 走查与文档**：真实订阅和有效 Key 走查已完成，证据与剩余实测见「走查结果」，文档随实现更新。

### 测试与验证

| 验收 | 测试 |
|---|---|
| 1 凭证 | Server 单测：加解密 round-trip 与换 `agentKey` 后解不开的降级、`maskApiKey` 的例子加 property test（任何输入都不含原文超过前 7 位和后 4 位）、响应与日志不含明文；`testKey` 用注入的 `fetch` 覆盖四种结果 |
| 2 选择 | `packages/http` / Server 单测：缺 Provider 读作订阅、Codex 带 Provider 400、预设同一性带 Provider；Web 选择器组件测试与核心页面故事 |
| 3 运行 | Dispatcher 单测（`session-env.test.ts`）：两种模式下进程环境与 `--settings` env 层；Server + FakeDispatcher：未登录设备选 API 能启动、选订阅被拒 |
| 4 快照 | Server 行为测试：改账号默认后重试、恢复、额度继续仍发原 Provider；Key 清除后 API 会话的重试和恢复返回 `claude_api_key_missing`；历史会话发 `subscription` |
| 5 可见 | Web 测试：额度达上限、未配 Key、余额不足三种标记；Server 测试：`billing_error` 置标记，测试通过或 API 回合 completed 清标记 |
| 6 Coordinator | `packages/coordinator` 测试：Router 传与不传 Provider、role 默认非 Claude 时的取值；`packages/sessions` 测试：`as_sessions.provider` 进 `session.start`，拿不到 Key 时启动前失败，`launch` 里没有 Key |
| 7 Reporter | Server 测试：Reporter 的 `session.start` 与被回报会话同 Provider |
| 8 安全 | Dispatcher：halt 阻断两种模式；Key 文件 0600、结束即删；日志无 Key |
| 9 设备页与首页 | Web 组件测试（`AgentList`、`DeviceQuota`） |

**真实 Claude 走查**（`kb/docs/verification-steps.md`，用 `pnpm stack`，模型用 Sonnet 或 Haiku 控制费用）：
- 第 1–7 步用「Claude 订阅」走一遍，再用「Claude API」走一遍，核对 `authSource`；
- 第 11 步「Claude 未登录时启动」：未登录设备选「Claude API」能启动；
- 订阅会话在账号默认改成 API 后恢复，仍是订阅；
- 在 stack 的仓库里放一个带 `env.ANTHROPIC_API_KEY`（假值）的 `.claude/settings.local.json`，订阅会话仍走 OAuth；
- API 会话里让 Agent 执行 `env | grep -i anthropic`，看不到 Key。

**可靠性核对清单会命中**：R1（假 Server）、R4（`claude_api_key_missing` 的 `startError`）、R5（新错误码属于「没有发出去」）、R6（三处入口都能选 Provider）、R7（Provider 的显示名、`auth_mismatch`，同提交改术语表）、R8（Dispatcher 子进程环境）。

### 走查结果（2026-12-05）

- `f9eb6ef2` 的隔离 stack 使用 API 87、Dispatcher 协议 24 和 Claude Code 2.1.333。Haiku 4.5 的订阅和 API 都完成走查第 1–7 步及 Reporter。订阅走 OAuth，仓库和 shell 中的合成凭证没有改变来源。未登录订阅的 Dispatcher 能用有效 Key 启动并完成 API 会话，认证来源为 `apiKeyHelper`，未出现认证来源告警。未登录时选择订阅则保留草稿并拒绝启动。
- 账号执行默认改成 API 后，原订阅会话沿用同一原生 ID 恢复。清除 Key 后，API 会话恢复返回 `claude_api_key_missing`，Dispatcher 未重新启动该会话。API 会话的 `env` 和 `printenv` 没有 Key。走查后清除了隔离凭证，归档库对应表为零行，临时栈和浏览器已关闭。
- 全仓类型、283 条核心故事、66 条托管回归通过，托管有 1 条原有跳过。全仓单测首轮失败。本期引起的契约断言及故事样本问题修正后定向通过，仍有一条版本号属性测试超时和七条基线已有的文档术语命中。
- 真实余额耗尽、实际 API 重试、真实 Router 和 Worker 混用 Provider 计费有替身或定向测试，仍待补实测。独立设备 TLS 入口已有隔离联调，实际跨机另行走查。实测报告和脱敏证据在本仓库 `tmp/2026-12-04-claude-api-key/capi-verify-summary.md`。

### 风险与待定

1. **Router 传 `provider` 只靠提示约束**（已确认允许）：工具说明写「只在用户要求时传」。如果实际出现 Router 擅自选 API 花钱的情况，记进 `kb/known-issues.md` 再议。
2. **同一系统用户能主动读取凭证**。探针已确认 `apiKeyHelper` 生效，`env` 和 `printenv` 不显示 Key。同一系统用户的工具还可以主动读取凭证文件或调用 helper。用户决定登记 [KI-145](../../known-issues.md#ki-145--claude-api同一系统用户运行的会话工具可以主动读取-key)，暂缓进一步隔离。
3. **改动面大**：Provider 要穿过约 10 张表和列、两套会话、Coordinator 和十来个 Web 组件。步骤 6、7 内部按「Issue 会话 → 账号默认与预设 → Coordinator」分批提交，每批都能单独跑测试。
4. **API 低等级的速率限制**：低 tier 组织的每分钟输入 token 上限可能让长上下文会话频繁 429。claude 自己会退避重试；如果实测影响大，再记进 `kb/known-issues.md`。
