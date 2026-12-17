---
created: 2026-12-16
tags:
  - agy
  - antigravity
  - agent
  - dispatcher
  - sessions
  - coordinator
---

# 接入 Antigravity CLI（agy），作为第三个 Agent

agy 的协议、报文和实测行为在 [agy 的 ACP 协议与实测行为](../../notes/2026-11-19-agy-integration-guide.md)（下文写作「指南」），各期 spec 只引用，不重复。

## PRD

### 背景

Vibench 现在能用 Claude Code 和 Codex。用户还有 Google AI Pro 订阅，其中的 Gemini 额度只能经 Antigravity 使用，在 Vibench 里用不上。Google 已明确允许第三方界面经 ACP 调用官方的 agy。

### 目标

Antigravity 和 Claude Code、Codex 并列：建 Issue、开会话、让 Coordinator 派 Worker 时都能选它，用的是用户自己的订阅。

### 分期

| 期 | 做完以后 |
|---|---|
| 一：[设备上跑通会话](device-session.md) | 设备能用 agy 开会话、送输入、打断、恢复，由真实检查脚本验证。界面上还看不到 |
| 二：[界面和 Coordinator 里能选](agent-choice.md) | 用户能在 Issue、会话和 Coordinator 的 Worker 里选 Antigravity，日常可用 |
| 三：[规划审阅、提问和额度](plan-question-quota.md) | 规划模式、提问表单和额度显示与 Codex 一致 |

第二期合并后就可以发布，第三期不挡它。

### 各期都不做的事

- Coordinator 自己（Router）仍然只用 Claude。
- Reporter 等 Side Agent 不用 agy，和 Codex 一样。
- 额度用完后不自动等到重置再继续。Codex 现在也没有；agy 额度用完时报什么错还没见过，见到以后再定。
- 不替用户登录 agy，不读它的凭据，不清理用户自己的 agy 历史。
- 不列 agy 提供的 Claude 等第三方模型，只列 Gemini。
- 不支持 `session/fork`、自定义 agent 和沙箱。

### 验收标准

1. 设备上装了 agy 并且登录了，就能选 Antigravity 的模型建 Issue，改代码、执行命令、完成回合，时间线上看得到命令输出和文件改动。
2. 回合进行中能追加消息，能打断；打断后发的消息正常得到回答。
3. Dispatcher 重启或会话空闲释放以后，会话能接着做，模型不变。
4. Coordinator 能按 Preference 或用户的话开 Antigravity 的 Worker，Worker 能用 Vibench 的工具交付。
5. 没装 agy 或没登录时，界面说明原因和怎么办，Claude 和 Codex 不受影响。
6. 现有的 Preference 选出的 Agent 和模型不变。
7. 正式环境（launchd 启动、不走代理）里的 Antigravity 会话能正常回答。

## Tech Design

### 方案

设备上加一个 agy 驱动，每个会话一个 `agy acp` 进程；`packages/sessions` 加一个 agy 适配层；其余地方把 agent 的取值从两种扩成三种。Codex 是最接近的模板。

**用户的决定**（2026-12-16）：

- **用用户自己的 `~/.gemini`**（Q70）。全局规则、skill、MCP 都生效，和 Claude、Codex 一样；会话会出现在用户的 agy 历史里。
- **默认直连 Google**（Q71）。不跟随 `claude_proxy`，也不沿用 Dispatcher 继承来的代理变量，这样从终端启动的 dev 和 launchd 启动的 live 走同一条路。保留可选的 `agy_proxy`，不设就是直连：哪台设备直连不通时，改配置就行，不用改代码。
- **只列 Gemini**（Q72）：ID 以 `gemini-` 开头的模型，包括名字是 Orchestrator 的几个。这样和 Claude Code 不会重名。

**已经由现有规则决定的**：

- **全部权限**：启动时带 `--dangerously-skip-permissions`。Vibench 的每个会话都有全部权限（KI-101），Codex 也是这样。
- **名字**：代码里的取值是 `agy`，界面上显示「Antigravity」。
- **版本不设门槛**：检查实际读取的字段，和 Codex 一样。

### 各期的依赖

三期依次做，不并行：第二、三期都要改 `packages/sessions/src/adapters/agy/`，第三期还要改第二期接好的 Server 适配器和 Web。每期一个 worktree，合并后再开下一期。

| 共用的路径 | 归哪一期 |
|---|---|
| `packages/protocol`、`packages/http` 的 agent 取值，各处 `Record<AgentId, …>` 的补全 | 一 |
| `apps/server/src/agents/registry.ts` 注册 agy、请求校验的取值、Web | 二 |
| `API_VERSION` | 每期各加一次。接口指纹覆盖整个 `packages/http`，所以第一期也要加 |
| `PROTOCOL_VERSION` | 一加一次，三加一次（设备的行为变了，子设备靠它升级） |

**和同时进行的其他工作**（版本号都取合入时的下一个；谁后合入，谁先同步 master、重新取号，再重跑 `pnpm api:contract --record --base HEAD` 或 `pnpm gen:schema`）：

| 工作 | 重叠 | 先后 |
|---|---|---|
| 取消排队消息（T22） | `packages/coordinator/src/host.ts`、`apps/server/src/domain/coordinators.ts`、`API_VERSION`、Web 的假 Server | 第二期在它合入之后开工。第一期只有版本号会碰到 |
| 提示词（T26） | `packages/prompts/src/coordinator/` 和它的逐字快照 | 第二期在它合入之后开工 |
| recap（T24、T25） | `packages/coordinator`、`packages/prompts`、`apps/server` 的接口契约、假 Server，基本是不同的文件 | 不互相等。后合入的一方同步 master 并重录快照 |
| 拼音选字（T23） | 没有 | 无 |
| `title-menu-config` 分支（不是本 Coordinator 的 Task） | 协议版本和示例消息、`agents/interface.ts`、`codex/driver.ts`、`packages/sessions` 的 `ingest.ts`、`runner-events.ts`、`schema.ts`、`testing.ts` | 第一期可以先开工，合入前同步。它给 `started` 加了 `effort`，合入后 agy 也要报 |

### 跨期的风险

- **升级后回滚**：有了 agy 会话以后回滚到旧版，旧的设备端不认识 `agy`（副本核对和进程登记都只认两种）。第二期发布前在 live 库的拷贝上演练一次，把结论写进发布说明。
- **agy 每周更新**：字段可能变。驱动检查它读的每个字段，不符合就结束会话并写明是哪个字段。
- **没测过的**：额度错误、launchd 启动的 agy，见指南第 14 节。直连在本机从终端启动时是通的，launchd 下还没试过：第一期先用一个临时的 LaunchAgent 验证，第二期发布后再在 live 上确认一次。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 实施步骤

- [ ] 第一期：[device-session.md](device-session.md)
- [ ] 第二期：[agent-choice.md](agent-choice.md)
- [ ] 发布（先问用户），在 live 上开一个 Antigravity 会话，确认钥匙串、直连和隐私授权。不挡第三期
- [ ] 第三期：[plan-question-quota.md](plan-question-quota.md)

### 文档

各期在自己的提交里改：

- 一：`kb/docs/dispatcher-internals.md` 加「agy」一节，`kb/docs/dispatcher-protocol.md` 的版本，`packages/sessions/AGENTS.md`、`apps/dispatcher/AGENTS.md` 的结构。
- 二：`kb/docs/glossary.md` 的 Agent 取值，`kb/docs/server-api.md`「Agent、Model 与 Effort」，`kb/docs/web/agent-config.md`，根 `AGENTS.md` 开头的一句话。
- 三：`kb/docs/agent-messages.md`，`kb/docs/server-api.md` 的提问、plan 和额度。

### 测试与验证

每期的测试在各自的 spec 里。真实检查用 `pnpm stack`，不用 dev 或 live；agy 的 prompt 消耗订阅额度，选低档位的模型。
