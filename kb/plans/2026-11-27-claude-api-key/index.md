---
created: 2026-11-27
updated: 2026-12-05
status: completed
tags:
  - claude
  - api-key
  - provider
  - agent-sdk
  - quota
  - agents-page
  - devices-page
---

# Claude 的两个 Provider：订阅与 API Key

> 2026-12-05 开发已完成。[一期 Provider 选择与 API Key](providers-and-api-key.md) 已实现并通过有效 Key 走查。[二期账单方案](admin-billing-quota.md#关闭决定) 已取消，个人使用场景的美元费用与余额在 Anthropic Console 查看。

> 2026-12-03 改写：原稿把订阅和 API Key 做成「认证方式」，挂在「Claude 运行方式」上，靠账号默认、Issue 覆盖和「额度用完自动切换」决定会话用哪个。审阅后改为：两者是 Claude 的两个 **Provider**，凡是选模型的地方都先选 Provider 再选模型，由用户自己选，**不做任何自动切换**；去掉自定义 Base URL；补上 Coordinator 的会话。

## PRD

### 背景

目前 Vibench 只支持用本机已登录的 Claude Code（订阅 plan）运行 Claude 会话。日常使用中有两个痛点：

1. **订阅额度耗尽后只能干等**：5 小时或 7 天窗口用完后，会话停在「等待额度」直到重置，紧急任务没有别的路可走。
2. **想按需花 API 的钱**：用户有 Anthropic API Key，有时希望某个 Issue、某次执行或某个 Coordinator 的 Worker 直接用 API Key 跑，并能看到订阅额度和 API Key 的可用状态。

### 目标

- Claude 有两个 Provider：**Claude 订阅**（本机 `claude login` 的订阅额度）和 **Claude API**（账号里配置的 Anthropic API Key，按量计费）。模型相同，计费来源不同。
- 凡是选 Agent 和模型的地方（Issue 的各组选择、执行 Plan 与新建会话的弹窗、账号的各项默认、预设、Side 设置、Coordinator 的角色默认与 Worker），都是先选 Provider 再选模型。用哪个永远是用户明确选的。
- 选择时看得见两边的状态：订阅额度已达上限、何时重置；API Key 未配置、最近观测到余额不足。
- 设备页与 Agents 页展示订阅额度和 API Key 状态。

### 共用概念

- **Provider**（`ClaudeProvider`）：只属于 Claude 的一层选择，取值 `subscription`「Claude 订阅」、`api`「Claude API」。Codex 没有这一层。
  - **Claude 订阅**：用设备上 `claude login` 授权的订阅额度。Vibench 显式清掉会把 claude 带去别的计费来源的变量和设置，避免静默扣费。
  - **Claude API**：用账号在 Vibench 配置的 API Key，走 Anthropic 官方接口。
- **Claude API 凭证**：账号级一份，所有设备共用。API Key 加密存储。配置后用户可选「Claude API」，默认 Provider 由用户单独设置。
- **选择 = Agent + Provider + Model + Effort**：Provider 和 Agent、Model、Effort 一样进会话快照；失败重试、恢复、额度重置后的继续、Dispatcher 重启后的自动恢复都沿用快照，**不跨 Provider 恢复**。
- **不自动切换**：订阅额度用完时，Vibench 不替用户改用 API；只在选择器和会话上把「订阅已达上限 · 几点重置」标清楚，由用户决定新开的会话选哪个。
- **Reporter 跟随它回报的会话**：主会话用哪个 Provider，它的 Reporter 就用哪个。
- **旧数据读作订阅**：功能上线前保存的选择、预设、账号默认和会话都没有 Provider，一律按「Claude 订阅」处理；历史会话显示「未记录」。不写数据迁移去补。

### 分期表

| 期次 | Spec | 内容 | 交付后可用状态 |
|---|---|---|---|
| 一期 | [Provider 选择与 API Key](providers-and-api-key.md) | Agents 页配置 API Key（含真实请求的测试）；所有选择处增加 Provider；会话快照、重试与恢复沿用；Coordinator 的 Router / Worker 同样可选；选择器与会话上显示订阅额度与 API Key 状态；设备页、首页展示 | 完整可用：配好 Key 后，任何会话都能选 Claude API 运行；订阅耗尽时一眼看出、自己改选 |
| 二期 | [Admin API 组织花费与剩余美元额度](admin-billing-quota.md) | 调研组织花费报表与剩余美元估算 | 已取消。调研确认个人账号及个人组织无法用 Admin API 拉取账单报表 |

### 不做的事

- 任何形式的自动切换 Provider（额度用完、余额不足、设备未登录都不替用户改选）。
- 跨 Provider 恢复或中途更换已有会话的 Provider。
- 自定义 Base URL、第三方兼容网关（`ANTHROPIC_AUTH_TOKEN` / Bearer）。
- 按设备分别配置不同的 API Key、多把 Key 轮换。
- Codex 的 API Key。
- 通过 Admin API 同步组织花费或估算 API 美元余额。
- 按金额自动熔断的预算上限。

### 整体验收标准

1. 一期完成后，用户在 Agents 页配好 API Key 并测试通过；在 Issue、执行 Plan、新建会话、账号默认、Coordinator 的 Worker 等任一处选「Claude API」，会话就用 API Key 运行，选「Claude 订阅」就用订阅；已有会话的重试与恢复不换 Provider。
2. 订阅额度用完时，选择器里「Claude 订阅」标出已达上限与重置时间；Vibench 不自动改用 API。
3. API Key 明文不在界面回显，也不写进普通日志、数据库明文列、会话记录和推送。Claude 会话进程及其工具继承的环境、进程参数里不含 API Key。同一系统用户主动读取临时凭证的风险见 [KI-145](../../known-issues.md#ki-145--claude-api同一系统用户运行的会话工具可以主动读取-key)。

## Tech Design

### 关键决策

1. **Provider 是选择的一部分，不是运行方式**：
   - `AgentSelection`（`packages/http/src/follow-ups.ts`）、Coordinator 的 `AgentChoice`（`packages/coordinator/src/types.ts`）加 `provider`；所有存选择的表加一列（或 JSON 字段），会话加 `provider` 快照。
   - `ClaudeRuntime`（Artifact、同步 skill 等五项）**不动**：它管 claude 带哪些工具和指令，和计费来源无关。原稿把认证方式塞进它，会让会话快照里出现两份互相矛盾的记录，已放弃。
2. **凭证独立表与静态加密**。
   - `claude_api_credentials` 按 `userId` 存一行。密钥由 `config.agentKey` 经 HKDF-SHA256 派生（不同 info 字符串隔离），凭证使用 AES-256-GCM 加密。
   - 明文只在两处出现：Server 发 `session.start` / `agent.inspect` 的那一刻（内存里），和 Dispatcher 交给 claude 的方式（见一期「密钥交付」）。会话的 `launch`、事件、日志里一律不放。
3. **协议升到 v25，Dispatcher 只做翻译**：`session.start` 和 `agent.inspect` 加类型化字段 `claudeAuth`（`{ mode: 'subscription' } | { mode: 'api_key', apiKey }`），不放宽 `env` 只许 `VIBENCH_*` 的边界。Dispatcher 不知道 Provider 是怎么选出来的，只把它翻译成 claude 的环境和设置。
4. **配置与观测分开**：会话除了快照里的 Provider，还记 claude 实际报告的认证来源（`system/init` 的 `apiKeySource`），两者不一致时在会话上报警。这是「订阅会话不会静默扣 API 的钱」的兜底，不只靠事先清变量。
5. **Server 直接测试 Anthropic 连接**。Server 经 `VIBENCH_ANTHROPIC_PROXY`（未设时用 `VIBENCH_PUSH_PROXY`）调用 `api.anthropic.com`，不依赖设备在线。Atlas 上 Claude 的流量必须走代理（`kb/docs/claude-safety.md`），live 部署要确认这个变量指向代理。

### 实施步骤

- [x] **一期**：完成 [Provider 选择与 API Key](providers-and-api-key.md) 的探针、实现、自动化测试与 `pnpm stack` 真实订阅和有效 Key 走查。协议版本由 23 升至 24，HTTP API 版本由 82 升至 87。剩余实测场景见一期「走查结果」。
- **二期已取消**。[关闭决定与探针结果](admin-billing-quota.md#关闭决定)

### 一期更新的文档

| 文档 | 内容 |
|---|---|
| `kb/docs/server-api.md` | 「Agent、Model 与 Effort」加 Provider；`/api/claude-api-credentials*`、错误码、推送 `claude_api.updated`、`Session.provider` 与观测来源、新 `API_VERSION` |
| `kb/docs/glossary.md` | Provider 及两个显示名、Claude API 凭证、余额不足标记、认证来源不一致 |
| `kb/docs/dispatcher-protocol.md` | 协议 v25：`claudeAuth` 字段与安全边界 |
| `kb/docs/claude-code-behavior.md` | 探针结论：settings env 覆盖、`apiKeySource`、密钥交付方式、`billing_error` 的形状 |
| `kb/docs/claude-safety.md` | 订阅模式清掉的变量与设置、`VIBENCH_ANTHROPIC_PROXY` |
| `kb/docs/coordinator/` 相关文档 | Router / Worker 的选择带 Provider |

### 风险

1. **加密依赖 `VIBENCH_AGENT_KEY`**：换了它旧密文解不开。解密失败要降级为「凭证无法读取，请重新录入」，不能让 Server 启动或页面报错。
2. **上游行为变动**。settings 层级、`apiKeySource` 和 `billing_error` 依赖 Anthropic 的实现，已在一期探针中核验。
