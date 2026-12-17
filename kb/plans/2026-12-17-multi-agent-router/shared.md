---
created: 2026-12-17
tags:
  - coordinator
  - server
  - web
  - prompts
---

# 第一期：公共部分

总 plan：[index.md](index.md)。不依赖别的期。

## PRD

### 目标

Coordinator 的代码里不再有「一定是 Claude」的假设，配置和接口为三家准备好。这一期合并后 `ROUTER_AGENTS` 仍然只有 Claude，用户能感觉到的只有配置键名和更完整的候选。

### 功能与交互

- **内置配置**：按总 plan 的表写三家候选，键名用 `coordinator:`。
- **还没开放的 Agent**：候选会被跳过，原因写「还不能运行 Coordinator」，取代现在的「只能用 Claude」。当 Worker 不受影响。
- **没有 Claude 的设备**：能走到「选模型」这一步，再按候选逐个说明为什么不能用，不再一上来就报 Claude 没登录。
- **Worker 的最后退路**：角色和 Worker 默认都选不出模型时，用 Coordinator 自己的那个模型，不再固定退回 Claude。
- **没有项目时的预览**：给一台设备，说出 Coordinator 和每个角色最后会用什么模型；选不出时说明原因，包括要登录哪一家。只有 Claude API Key 的人，Claude 算没登录。

### 验收标准

- [ ] 三家都登录时，内置配置每个角色选出的模型和改动前相同。
- [ ] 只有 `router:`、只有 `coordinator:`、两个都有，三种文件的结果符合总 plan M7。
- [ ] 把 `ROUTER_AGENTS` 在测试里换成三家，只登录 Codex 或只登录 agy 的目录能开出 Coordinator，启动参数里没有 Claude 专属的设置。
- [ ] 没有项目时能拿到预览；一家都没登录时，返回的是原因，不是错误。
- [ ] 预览说得出每一家是可用、没装、没登录还是没问到；只有 Claude API Key 时，Claude 是没登录。
- [ ] 改动前创建的 Coordinator 照常工作，包括重新读取配置。
- [ ] `coordinator-smoke` 不带参数时行为不变，用 Claude 通过一次。

## Tech Design

### `packages/coordinator`

- **`ROUTER_AGENTS`**（新，`preference/router-agents.ts`）：能当主会话的 Agent，初值 `['claude']`，从包入口导出。
- **`preference/resolve.ts`**
  - 选 Router 时，`claude_only` 换成 `router_unsupported`，按 `ROUTER_AGENTS` 判断。已经存进快照的 `claude_only` 仍要能读和显示。
  - `catalog_unknown` 的判断里，`router && a !== 'claude'` 改成「不在 `ROUTER_AGENTS` 里的不算」。
  - 简写匹配（M8）：现在是简写的各段连续出现在型号里；加一条，去掉型号里的数字段以后连续出现也算。`gemini-neon` 因此对上 `gemini-4-neon`，对不上 `gemini-pro-orchestrator-neon`。
- **`preference/schema.ts`、`parse.ts`、`effective.ts`**：文件认 `coordinator` 和 `router`，读进来后统一成内部的 `router`。两个都有时按 M7 给提示（不算错误，文件照用）。`set_preference` 的参数不变。
- **`preference/runtime.ts`**
  - `applyPreference`：Worker 默认的退路改成 `router` 的选择；`provider: 'api'` 只在选中 Claude 时写入。
  - `previewPreference`：`cwd` 可以没有，这时只读全局文件。
- **`commands.ts` 的 `checkDefaults`**：按 `ROUTER_AGENTS` 判断。
- **`control/router-harness.ts`、`composer/launch.ts`**：`claudeRuntime` 只在 Router 是 Claude 时取，和 `workers/sessions.ts` 一致。
- **自带工具的识别**：`isBuiltinTool` 现在靠 `mcp__` 前缀，Codex 和 agy 的条目名不是这个样子。改成问会话包「这条工具调用属于哪个 MCP 服务器」，由各适配层回答，没有就是自带的。一期先加这个读取口和 Claude 的实现，二、三期补自己的。`KEY_ARGS` 找不到工具名时已经会用摘要，不用改。

### `packages/prompts`

- `builtin-preference.ts`：新内容。
- `preference.ts` 的 `initialInstructions`：去掉「Router runs Claude.」，改成列出当前能当 Router 的 Agent；示例和字段说明改用 `coordinator:`，写明它对应 `set_preference` 的 `router`。改之前读 `kb/docs/agent-messages.md`。

### `apps/server`

`domain/coordinators.ts`：

- `prepare`：按 `ROUTER_AGENTS` 检查 `routerModel.agent`，拼模型名时用它的 Agent，不再写死 `claude/`。
- `readCatalog`：三家都按「问不到就当未知，没登录就当不可用」处理。`inspectCatalog` 不再要求 Claude 一定有答复。Claude 用 API Key 时的检查不变。
- `checkPrepared`：`assertClaudeAllowed` 传选中的 Agent，只有 Claude 会被它拦。
- 中途换模型、重新读取配置走同一套判断。

**没有项目时的预览**：`GET /api/devices/:id/coordinator-preference`

```ts
interface DeviceCoordinatorPreferenceResponse {
  preference: CoordinatorPreference;             // 和现有预览同一个结构，files 里只有全局那份
  agents: {
    agent: AgentId;
    canRunCoordinator: boolean;                  // 支不支持这一家，来自 ROUTER_AGENTS，和登录无关
    login: 'ready' | 'not_installed' | 'not_logged_in' | 'unknown';   // 算这次预览时的登录状态
  }[];                                           // 三家都在，顺序固定
  /** 各会话最后会用的模型，退路已经算进去。Coordinator 选不出时为 null。 */
  models: {
    coordinator: CoordinatorModelChoice;
    worker: CoordinatorModelChoice;
    roles: { name: string; choice: CoordinatorModelChoice }[];   // 每个角色都有，顺序同 preference.roles
  } | null;
}
```

2026-12-17 和 onboarding 对过，已定稿：

- **`login` 和候选用同一次检查的结果**，不另查一遍，免得两处说法不一样。没答复、超时、结果过期都是 `unknown`。
- **Claude 按订阅登录算**：只配了 API Key 时是 `not_logged_in`，它的候选也不可用。一家能用来运行 Coordinator，要 `canRunCoordinator` 为真并且 `login` 是 `ready`。
- **`models` 由 `applyPreference` 得出**。它现在只列出自己选得出模型的角色，选不出的留给开 Worker 时再退；这里要把退路补全（角色 → Worker 默认 → Coordinator），并和开 Worker 时用同一个函数，网页不另算。
- **为什么选不出**，从 `preference.router.models` 的 `problem` 和 `agents[].login` 读。候选 `sonnet` 没写是哪一家，Claude 没登录时只会得到「这台设备上没有」，要靠 `login` 才说得出该登录哪一家。
- **不返回配置文件的原文**：写进文件的内容前面还有说明，原文由向导的 `GET /api/setup-guide` 给出，它引用 `BUILTIN_PREFERENCE_YAML`。

结构在 `packages/http` 声明，`API_VERSION` 加一，运行 `pnpm api:contract --record --base HEAD`。

### `apps/web`

- `features/coordinator/Models.tsx` 的 `agents={['claude']}`：改用接口给的列表，不在 Web 里另写一份。
- `lib/coordinator-models.ts`：加 `router_unsupported` 的文字「还不能运行 Coordinator」。
- `lib/claude-provider.ts` 的登录提醒：只在 Router 是 Claude 时出现。Codex、agy 没登录时，用设备页现有的说法。
- `storybook/fake-server/coordinators.ts`：同样的检查和新接口（R1）。

### `apps/e2e`

`coordinator-smoke --agent claude|codex|agy`，默认 `claude`：

- 环境检查按 Agent 分：Claude 查代理和订阅登录；另外两家查已安装、已登录。
- 模型：Claude 不变，Codex 用 `sol/medium`，agy 用 `gemini-neon/medium`。Router 和 Worker 都用它。
- `assertSonnet` 换成按所选的 Agent 和型号核对实际启动的模型。
- 出错时的提示（「Claude 无法运行」等）按所选的 Agent 写。检查本身只读 Thread 和会话包的记录，不用为别家另写。

### 实施步骤

- [ ] 1. 先写测试：现有角色选出的模型不变；三种键名；只登录一家时的选择
- [ ] 2. `packages/coordinator` 和 `packages/prompts`
- [ ] 3. `packages/http` 和接口版本（单独提交），`apps/server`
- [ ] 4. `apps/web` 和假 Server
- [ ] 5. 冒烟检查加参数，用 Claude 跑通
- [ ] 6. 文档，收尾检查；告诉 onboarding 接口和内置配置已定

第 2 步合并后，二、三期就可以接上自己的 `isBuiltinTool` 读取口。

### 测试与验证

- **先写的测试**
  - `resolve.ts`：例子覆盖总 plan 表里的每个简写，目录用 2026-12-17 三家的真实型号。加固定种子的 property test：原来选得出模型的简写，加了新规则后结果不变；带完整型号的写法永远选到它自己。
  - `parse.ts`：三种键名；`router:` 里原有的错误提示行号不变。
  - `runtime.ts`：七种登录组合（三家的非空子集）各算一遍内置配置，存成一张表来比。
  - `router-harness`：三家各开一次，核对启动参数；Claude 的和改动前逐字相同。
  - 预览接口：四种 `login`；只有 Claude API Key；Coordinator 选不出时 `models` 为 `null`；`models` 和真的开一个 Worker 时选的模型相同。
  - `deck-preference.test.ts`：只有 Codex、只有 agy、都没有、Claude 被暂停而选中的是 Codex。
  - `launch` 快照里带旧的 `claude_only` 的 Coordinator 能读、能重新读取配置。
- **命令**：相关文件、`pnpm test:stories`（改了开工面板），收尾 `pnpm test --changed` 和 `pnpm typecheck`。
- **核对清单**：R1、R2、R4、R5，其余按打印的命中项。
- **走查**：`verification-steps.md`「双 Agent 选择走查」；`coordinator-smoke`（Claude）。
