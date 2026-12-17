---
created: 2026-12-16
tags:
  - agy
  - server
  - web
  - coordinator
---

# 第二期：界面和 Coordinator 里能选 Antigravity

总 plan：[index.md](index.md)。依赖第一期：[device-session.md](device-session.md)。

## PRD

### 目标

用户能像选 Codex 一样选 Antigravity，Coordinator 也能派它做 Worker。

### 功能与交互

**选 Agent**

- Issue 的初始会话、执行、Code Review、验证、合并，以及新建会话，选 Agent 的地方多出「Antigravity」，模型和档位来自设备的实际目录。
- 能存成 preset，preset 列表多一组「Antigravity」。
- 没有 Provider 可选。
- 第一版没有标志，只写名字。
- 规划模式在第三期之前不可用，选了 Antigravity 时按现有的提示说明「所选 Agent 不支持规划模式」。
- 只列 Gemini 的模型，agy 提供的 Claude 等第三方模型不出现。
- 默认的 Agent 不变。

**设备页和安装**

- 设备页多一行 Antigravity：版本、有没有登录。
- 没安装或没登录：Antigravity 不能选，写明原因；提示在终端运行 `agy login`。
- `vibench setup` 的检查多一项 agy，没装时说明「只用别的 Agent 可以不装」。

**Coordinator**

- 用户可以在 Preference 里写 `agy/gemini-4-neon/high`，或者直接说「用 Gemini」。
- 不带前缀也可以，写 `gemini-4-neon` 就选到 Antigravity。现有 Preference 里的 `opus`、`sonnet` 等名字选到的不变。
- 只读的 Worker 用 Antigravity 时，和 Codex 一样只靠说明约束，界面上写明。
- Coordinator 自己的模型仍然只能选 Claude。

**会话里**

- 每次发送都可以附图。
- 上下文占用、空闲释放、恢复、压缩和其他 Agent 一样。

### 不做的事

- 不做 Side Agent 的选择，不做标志，不改任何默认值。
- 额度显示放在第三期，这一期设备页不显示 Antigravity 的额度。

### 验收标准

1. 用 Antigravity 建一个 Issue，从开工到合并走完。
2. 同一个 Issue 里，Claude 的会话之后可以接 Antigravity 的会话，反过来也行。
3. Coordinator 开一个 Antigravity 的 Worker，它做完任务并交付。
4. 现有的 Preference 在有 agy 的设备上选出的模型不变。
5. 设备没有 agy 时，选项不可用并说明原因，其他 Agent 照常。
6. 设备离线、目录读不到时的表现和 Codex 一样。
7. 发布之后，live 上的一个 Antigravity 会话能不走代理、正常回答。

## Tech Design

### 方案

在 Server 的适配器登记表里注册 agy，其余是把写死的 `claude`、`codex` 两个取值逐处改成三个。改的时候分清两种判断：「是不是 Claude」的保持不变，「是 Codex，否则就是 Claude」的要改。

关键决策：

- **模型名的查找规则不变**，只多一个 agent。只列 Gemini，所以和 Claude Code、Codex 没有重名；以后要是放开 agy 的 Claude 模型，`opus` 会变成「名字不明确」（已复现），那时要先定谁优先。
- **Coordinator 读目录时，agy 失败不影响其他 Agent**，和 Codex 现在一样。

### 数据变动

无。表里的取值第一期已经加好。

### 接口变动

- 请求校验开始收 `agy`，设备的 agent 列表多一项。`API_VERSION` 加一，更新 `apps/server/src/http/api-contract.ts`，运行 `pnpm api:contract --record --base HEAD`。
- `provider` 对 agy 必须为 null，和 Codex 一样在请求校验里拒绝。
- Coordinator 工具 `open_worker` 的 `agent` 加 `agy`。
- `AgentCatalog` 加 `agy`。
- Server 的 `agyAdapter.capabilities`：`planMode: false`、`questions: false`、`side: false`。

### 风险与待定

- **升级后回滚**：见总 plan。发布前在 live 库的拷贝上演练。
- **live 上的第一次使用在发布之后**，而发布要先问用户。所以验收第 7 条不挡这一期完成：合入时在 `kb/next-up.md` 记一条，发布的人照着做。live 的隐私授权和第一期的临时 LaunchAgent 不是同一个程序，不能用那次的结果代替。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- 目录和能力检查已经按登记表循环：`domain/agent-directory.ts`、`domain/agent-selection.ts`。
- Coordinator 的目录是手写的两份：`domain/coordinators.ts` 的 `readCatalog`。
- `preference/resolve.ts` 的 `matches` 在全部 agent 里找，不同 agent 命中就返回 `ambiguous_model`。

### 逻辑变动

**Server**

- `agents/agy/adapter.ts`，在 `agents/registry.ts` 注册。`answerQuestion`、`revisePlan`、`declineRequest` 这一期走到就报不支持。
- 取值：`db/schema.ts` 的各个 enum、`http/schemas.ts`、`domain/devices.ts:263`、`domain/follow-up-agent-settings.ts`。
- 「只有 Claude 能选 Provider」的判断从 `=== 'codex'` 改成 `!== 'claude'`：`http/schemas.ts:26`、`issue-sessions/service.ts:803`、`issue-sessions/drafts.ts`（三处）。
- `domain/views.ts` 的上下文百分比：agy 直接算，不套 Codex 的基线。
- `readCatalog`：Codex 那一段改成对 Codex 和 agy 各做一次。

**Coordinator 和提示词**

- `packages/coordinator/src/host.ts`、`preference/resolve.ts`、`tools/work-tools.ts`（取值；只读提示的判断改成「不是 Claude」）。
- `resolve.ts`：agent 列表和前缀加 `agy`。Router 仍只认 Claude；判断目录是否未知时，Router 像忽略 Codex 一样忽略 agy。
- `packages/prompts/src/coordinator/`：`status.ts` 的目录多一行；`work-tools.ts` 的只读提示带上 Agent 的名字；`preference.ts` 说明 `agy/` 前缀。改之前读 `kb/docs/agent-messages.md`，重录受影响的逐字快照。

**Web**

- 名字：`lib/labels.ts`、`lib/devices.ts`、`lib/activities.ts`、`lib/home.ts`。
- 取值校验：`lib/form-dock.ts`、`lib/deck-composer.ts`、`lib/new-session.ts`。
- 选择器：`features/agents/AgentPicker.tsx`、`PresetList.tsx`、`features/session/AgentSelector.tsx`、`NewSessionDialog.tsx`。没有标志时 `markWidth` 已经返回 0。
- 只读说明：`features/coordinator/PreferenceSection.tsx`。
- 假 Server：`storybook/fake-server/` 的设备、preset、新建会话和提示词。

**命令行**：`admin/setup.ts` 的 `agentChecks`，agy 用 `agy models` 的退出码判断登录；`admin/config.ts` 加 `agy_path`、`agy_proxy`，`agy_proxy` 的校验和 `claude_proxy` 一样。

**e2e**：`stack up --agy`，用第一期的包装脚本；`start-agent` 认 `agy`。`check-transcripts` 不支持 agy。

### 实施步骤

- [ ] Preference：先写测试，再加 agy
- [ ] Server 适配器、取值、目录，接口版本
- [ ] Coordinator 和提示词
- [ ] Web 和假 Server
- [ ] 命令行、`stack`
- [ ] 按下面的清单走查
- [ ] 回滚演练
- [ ] `kb/next-up.md` 记下发布后的 live 检查
- [ ] 文档，`pnpm test --changed`、`pnpm typecheck`

### 测试与验证

**自动测试**

- Preference：`resolve` 的现有用例加上 agy 的 Gemini 目录，结果逐条相同；`gemini-4-neon`、`agy/gemini-4-neon/high` 选到 agy。
- Server：给 agy 传 Provider 被拒；agy 没登录时，启动返回原因，Claude 的不受影响；agy 目录读取失败时，Coordinator 照常能开。
- Coordinator：用户点名 agy 开 Worker，会话的快照是 agy。
- Web：选择器里选 Antigravity 并存成 preset；设备没有 agy 时的提示。改到的核心页面跑 `pnpm test:stories`。

**走查**（`kb/docs/verification-steps.md`，`stack up --agy`，模型用 `gemini-4-neon-low`）：第 4–10 步，「双 Agent 选择走查」里把 Codex 换成 agy，「空闲释放」，Coordinator 的 C0 用一个 agy 的 Worker。

**发布后在 live 上**（记进 `kb/next-up.md`，发布先问用户）：设备页显示 Antigravity 已登录；不设 `agy_proxy`，开一个会话问一句话并让它执行一条命令，得到回答，没有隐私授权的弹窗卡住。不通时先报告，由用户决定要不要设 `agy_proxy`。

核对清单预计命中 R1、R2、R4、R6、R7。
