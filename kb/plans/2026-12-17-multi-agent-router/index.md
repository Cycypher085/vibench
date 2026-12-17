---
created: 2026-12-17
tags:
  - coordinator
  - codex
  - agy
  - agent
  - dispatcher
  - sessions
---

# Codex 和 Antigravity 也能运行 Coordinator

Coordinator 里收用户的话、拆 Task、派 Worker 的那个 Agent，内部叫 Router，用户说的「主会话」就是它。本文沿用 Router，界面和用户会打开的文件一律写 Coordinator。

## PRD

### 背景

Router 现在只能用 Claude，没有 Claude Code 的人用不了 Coordinator。用户 2026-12-17 定下：这次发布前，Codex 和 Antigravity 都要能当主会话。[首次引导](../2026-12-17-onboarding/index.md)的最后两步、整体验收和发布都等本 plan。

### 目标

三家里登录了哪一家，就能用哪一家运行 Coordinator，包括派 Worker、提问、打断、重启后接着做。已经在用 Claude 的人感觉不到变化。

### 结论

**两家都做得到。** 2026-12-17 用真实的 Codex（0.178.0）和 agy（1.5.32），配上现在的 Router 提示词和整张工具表，各跑了三批：收需求、收 Worker 的方案、收用户的答复。`gpt-6.2-sol`、`gemini-4-neon`、`gemini-4-hydrogen` 都做对了：派规划、替 Worker 向用户提问、用户同意后建 Task 并派人实现，每批都正常结束，没有空等。工具的结果是替身给的，完整的 Coordinator 要到各期的走查才跑。

Router 的控制逻辑本来就不分 Agent，缺的在驱动和几处写死的限制：

| | Codex | Antigravity |
|---|---|---|
| 主要缺口 | 说不出一条输入由哪个回合处理，每批都会被当成「不确定」而重发 | 每次启动进程后的第一个回合，拿不到 Coordinator 的工具 |
| 解法 | 发送时带上编号，它会原样带回（已实测，含回合中追加） | 先发一条再立刻取消，之后的回合就有工具（已实测） |
| 风险 | 中：要关掉二十多个 Codex 自己的功能开关，升级后可能失效 | 较高：做法靠实测得出，官方文档没有写 |

### 用户看到的

- **选 Coordinator 的模型**：开工面板里能选三家，不再只有 Claude。
- **内置配置**：主会话、Worker 默认和每个角色都有三家的候选，按已登录的 Agent 自动选，见下表。
- **配置文件的键名**：`router:` 改成 `coordinator:`，旧键名一直能读。
- **选不出模型时**：说明每个候选为什么不能用，以及要登录哪一家。
- **已经在跑的 Coordinator** 不受影响，Agent 和模型沿用创建时的快照。

### 内置配置的候选

从左到右取第一个能用的。粗体是新加的。

| 会话 | 候选 | 只登录 Codex | 只登录 Antigravity |
|---|---|---|---|
| Coordinator | sonnet、**sol/medium、gemini-neon/medium、gemini-hydrogen/high** | GPT-6.2 Sol medium | Gemini 4 Neon medium |
| Worker 默认 | 同上 | GPT-6.2 Sol medium | Gemini 4 Neon medium |
| plan、advisor | fable/high、**astra/high、gemini-neon/high、gemini-hydrogen/high** | GPT-6.3 Astra high | Gemini 4 Neon high |
| design | opus/xhigh、**astra/high、gemini-neon/high、gemini-hydrogen/high** | GPT-6.3 Astra high | Gemini 4 Neon high |
| develop | astra/medium、opus/high、sonnet/high、sol/high、**gemini-neon/medium、gemini-hydrogen/high** | GPT-6.3 Astra medium | Gemini 4 Neon medium |
| ui-develop | opus/high、**astra/medium、gemini-neon/medium、gemini-hydrogen/high** | GPT-6.3 Astra medium | Gemini 4 Neon medium |
| core-develop | astra/high、opus/xhigh、**gemini-neon/high、gemini-hydrogen/high** | GPT-6.3 Astra high | Gemini 4 Neon high |
| review | opus/high、astra/high、sonnet/high、**sol/high、gemini-hydrogen/high、gemini-neon/high** | GPT-6.3 Astra high | Gemini 4 Hydrogen high |
| verify、chore | sonnet/high、sol/high、**gemini-hydrogen/high、gemini-neon/medium** | GPT-6.2 Sol high | Gemini 4 Hydrogen high |

- 右边两列是 2026-12-17 这台机器上的模型目录算出来的。配置里不写版本号，有新版本会自动用上。
- 只登录 Claude 时：Coordinator、Worker 默认是 Sonnet 5.5，plan、advisor 是 Fable 5.2 high，design 是 Opus 5.5 xhigh，develop、ui-develop、review 是 Opus 5.5 high，core-develop 是 Opus 5.5 xhigh，verify、chore 是 Sonnet 5.5 high。
- **Neon 在 Google 的 Free 和 Plus 套餐里没有**，所以每一行都留了 Hydrogen，它也实测过能当 Router。
- 新候选只加在后面，所以原来选得出模型的角色结果不变。原来选不出、退回 Worker 默认的会变：例如登录了 Claude 和 Codex 但用不了 Fable 的人，plan 从 Sonnet 变成 Astra high。

### 三家必须一样的

做不到任何一条，Coordinator 就不可用，这也是每家的验收线。

1. 系统提示整个换成我们的，Agent 自带的那份不在。
2. Coordinator 的工具直接能调，第一个回合就有。
3. 默认模式（不读项目）下，没有别的工具能读写文件、执行命令或上网。
4. 每个回合处理了哪几条输入，说得准，不靠推断。
5. 进程重启、空闲释放之后恢复，上面几条仍然成立，上下文还在。
6. 工具没连上就算启动失败，不让它在没有工具的情况下回答用户。
7. 能打断，打断后的下一批正常。
8. 每一批都能带图片。
9. 报得出上下文占用，到 15 万 token 照常换会话。

### 允许不一样的，和怎么告诉用户

向导第 2 步每家旁边写一句（交给 onboarding，文字可以再润色）：

| | 给用户的话 |
|---|---|
| Claude Code | 不写 |
| Codex | 「你写在 `~/.codex/AGENTS.md` 里的个人说明，Coordinator 也会读到。」 |
| Antigravity | 「额度用完时不会自动等到恢复，需要你回来点重试。Neon 模型需要 Google AI Pro 或 Ultra。」 |

不写进向导、只写进文档的：

- Codex 留着一个只能算 JavaScript 的工具，较新的模型还有一个提前发一段话的工具，都碰不到文件、命令和网络。
- Antigravity 留着 `manage_task`、`list_resources`、`read_resource`，同样碰不到项目。
- 允许 Coordinator 读项目时，「只读」在这两家只靠说明约束，和它们当只读 Worker 时一样。
- Claude 的 API Key、运行方式和「暂停 Claude」只管 Claude。Claude 被暂停时，别家的 Coordinator 照常跑。

### 分期

| 期 | 做完以后 |
|---|---|
| 一：[公共部分](shared.md) | 各处不再写死 Claude；内置配置、键名、没有项目时的预览、冒烟检查都就位。对用户还没有开放新的 Agent |
| 二：[Codex](codex.md) | 能用 Codex 运行 Coordinator |
| 三：[Antigravity](agy.md) | 能用 Antigravity 运行 Coordinator |

二、三互不依赖，可以并行。它们的驱动部分也不依赖一期，只有「开放」和冒烟检查要等一期做完。

### 用户定过的事（2026-12-17）

- **直接按三期派人**，不再过目 plan。
- **额度用完**：Codex 自动等到额度恢复再继续，对 Codex 的 Worker 和 Issue 会话同样生效。Antigravity 停下来等用户点重试，因为还没见过它额度用完时的真实报错，认不准就不自动等。见到以后再补。
- **实现在 git worktree 里做**，见「在哪做」。

### 各期都不做的事

- 不放开「只有 Claude API Key」的情况（用户已定，Q32）。这时 Claude 算没登录。
- 不支持 Codex 的 API Key 登录和别的模型供应方。
- 单独 Issue 的整理回报仍然只用 Claude。
- 不改 Router 的提示词和工具表，也不把提示词里的 Router 改名。唯一例外是说明配置文件格式的那一段。
- 不做一个 Coordinator 中途自动换家。用户可以对 Coordinator 说要换，走现有的换会话。

### 验收标准

- [ ] 只登录 Codex、只登录 Antigravity、只登录 Claude，三种情况都不改配置就能开一个 Coordinator，派出 Worker 并收到结果。
- [ ] 三家各通过一次 `coordinator-smoke`。
- [ ] 「三家必须一样的」九条，每家都有对着真实 Agent 的证据。
- [ ] 只有 `router:` 的旧配置文件照常能用，选出的模型不变。
- [ ] 三家都登录的机器上，内置配置选出的模型和改动前完全相同。
- [ ] 一家都没登录时，说得出每个候选为什么不能用。
- [ ] 升级前就在运行的 Claude Coordinator，升级后接着工作。

### 发布时的退路

**哪家没通过自己那一期的验收，就只关掉那一家的主会话。** 发布当天照这张表做，不用再讨论做法：

| | 做法 |
|---|---|
| 怎么判断 | 那一期的验收标准有一条没过，或者 `coordinator-smoke` 在发布候选版本上不能通过 |
| 怎么关 | 从 `ROUTER_AGENTS`（`packages/coordinator`）里去掉那一家，一行改动 |
| 用户看到 | 选 Coordinator 的模型时没有那一家；配置里写了它的候选会跳过，原因是「还不能运行 Coordinator」 |
| 向导 | 只登录了那一家时显示「还不能运行 Coordinator，请再登录另一个」，不用改代码 |
| 不受影响 | 那一家照常当 Worker、跑单独的 Issue；另外两家的 Coordinator 照常 |
| 配置文件 | 已经写进用户文件的候选留着，以后开放了自动生效 |
| 要不要问用户 | **要**。这改了用户定下的「三家都能当主会话」，关之前告诉用户是哪家、卡在哪一条，由用户选先发布还是等 |

> 以上是用户确认过的方向和这次调查的结论，实现时要偏离先问用户。以下是实现细节，实现中发现更合适的做法可以直接改，改了在这里记一笔。

## Tech Design

### Router 依赖 Claude 的哪些能力

| 依赖 | Claude 现在怎么做 | Codex | Antigravity |
|---|---|---|---|
| 系统提示整个替换 | `systemPrompt` | 能：`baseInstructions` | 能：自定义 agent 文件，加 `excludeDefaultComponents` |
| 工具表，直接可调 | MCP，`mcp__coordinator__x` | 能：默认是延迟加载，要列进 `direct_only_tool_namespaces` | 能：agent 文件里逐个写 `eager`，名字变成 `mcp_coordinator_x` |
| 去掉自带工具 | `builtinTools: none` | 能：逐个关功能开关，`environments: []` | 能：`tools: []` |
| 不读用户和项目的说明 | `loadSettings: false` | 基本能，`~/.codex/AGENTS.md` 去不掉 | 能 |
| 只连我们的 MCP | `mcpStrict` | 能：读出用户配的逐个关掉 | 能：自定义 agent 只有自己文件里的 |
| 输入属于哪个回合 | 回合结束时列出 | 能：`clientUserMessageId` 带回 | **已有**：驱动自己记 |
| MCP 必须连上 | 启动时报状态 | 能：`required=true`，连不上直接拒绝启动 | 要做：由设备上的 MCP 中转判断 |
| 恢复 | 会话号 | 已有，隔离设置要再传一次 | 已有，同左 |
| 打断 | 已有 | 已有 | 已有 |
| 上下文占用 | 已有 | 已有（刚压缩完是估计值） | 已有 |
| 每批带图片 | 已有 | 驱动已支持，会话包拦着 | 已有 |
| 额度用完自动等 | 已有 | 要做：有明确的错误码和重置时间 | 不做：停下来等用户点重试，因为还没见过它的真实报错（用户已定） |
| 一次工具调用能等多久 | 690 秒 | 已有 | 从 180 秒提到 690 秒：写在 agent 文件里的服务器可以设 |
| 启动耗时 | — | 几秒 | 通常 2–5 秒，见过一次 47 秒 |

「能」「基本能」都是这次实测的结果，记录在 `tmp/2026-12-17-multi-agent-router/lab/`。可以直接复用的：Router 的控制接口（`control/router.ts` 的 `RouterRun`）、batch 和换会话、设备上的 MCP 中转、两家现有的会话驱动和适配层。

### 决定

| # | 决定 | 理由 / 否决的备选 |
|---|---|---|
| M1 | 哪家能当主会话只由 `packages/coordinator` 的 `ROUTER_AGENTS` 说了算，Server、Web、向导都从它派生 | 发布的退路要只改一处 |
| M2 | 隔离沿用 `session.start` 现有的四个选项（`systemPrompt`、`builtinTools`、`loadSettings`、`mcpStrict`），由驱动各自翻译 | 协议不加字段，设备侧也不会出现 Router 这类名字 |
| M3 | 做不到的选项仍然拒绝启动，不悄悄放宽 | 现有规则。放宽了会变成带着全部工具的 Router，没人看得出来 |
| M4 | Codex 的输入归属改用它带回的编号，Worker 和 Issue 会话一起受益 | 备选是让 Router 接受推断的结果：回合中追加消息时会认错 |
| M5 | agy 的预热放在驱动里，会话包和 Server 看不到 | 备选是发一个真的小回合：多花约 5 秒和一次额度，历史里还多一轮 |
| M6 | agy 的凭据不写进文件：文件里只有本机中转的地址（猜不出来，每条会话固定），中转转发时补上凭据 | 实测 agy 不展开文件里的环境变量 |
| M7 | 键名改成 `coordinator:`，`router:` 一直能读 | 发布后新用户的文件里都会有它，现在改代价最小 |
| M8 | 模型简写可以省掉版本号，`gemini-neon` 能对上 `gemini-4-neon` | 现在 `neon` 会同时对上 Orchestrator 的型号，被判为有歧义；写死 `gemini-4-neon` 又用不上以后的版本 |

M7 的具体规则：

- 内置配置和以后写进用户文件的都用 `coordinator:`。
- 文件里只有 `router:`：照常读，不提示。
- 两个都有：用 `coordinator:`，并提示「router 已改名为 coordinator，这一段没有使用」。
- 给 Agent 的 `set_preference` 工具，参数仍叫 `router`。`initial_instructions` 里说明文件格式的那一段改成 `coordinator:`，并写明两者对应。
- 接口字段、数据库里的快照不改名。

### 在哪做

三期都在同一个 worktree：分支 `t9-multi-agent-router`，位置是主项目旁边的 `vibench-t9`。Task：一期 T18，二期 T19，三期 T20。

- 三个 Worker 可能同时在里面工作：只提交自己的路径（`git commit -- <路径>`），不用 stash、reset、checkout 动别人的改动。每个提交都要能单独成立。
- 「等一期做完」指一期已经提交到这个分支、它的验收也过了，不用等合并到 master。
- 一期做完就可以先合并到 master，向导在等它。这时带过去的二、三期提交不会开放新的主会话，因为 `ROUTER_AGENTS` 还没有它们；但合并前要确认它们已有的提交各自通过测试。
- 合并由协调者安排。合并前先合入最新的 master，按那时的版本取号。

### 共享的路径归谁

| 路径 | 归 |
|---|---|
| `packages/coordinator`、`packages/prompts`、`packages/http`、`apps/server`、`apps/web`、`apps/e2e` | 一期 |
| `apps/dispatcher/src/agents/codex/`、`packages/sessions/src/adapters/codex/`、`packages/sessions/src/input.ts` | 二期 |
| `apps/dispatcher/src/agents/agy/`、`apps/dispatcher/src/agents/mcp-relay.ts`、`packages/sessions/src/adapters/agy/` | 三期 |
| `ROUTER_AGENTS` | 二、三期各加自己的一项，作为最后一步单独提交 |
| `PROTOCOL_VERSION`、`API_VERSION` | 在这个分支上各只加一次，二、三期共用一个协议号；已经合并到 master 的号不能再用，再改就取下一个。和别的分支之间谁先合并谁先取号。onboarding 的二、三期也会取号 |

`packages/coordinator` 在本 plan 期间只有一期改。二、三期发现要改它，先告诉协调者，不各自改。

### 和 onboarding 的衔接

| onboarding 需要的 | 由哪一期交付 | 在哪取 |
|---|---|---|
| 主会话可以选三家 | 二、三 | `ROUTER_AGENTS` |
| 内置配置每个角色都有三家候选 | 一 | `BUILTIN_PREFERENCE_YAML`，向导在前面加上几行说明后写进文件，原文由向导自己的接口给 |
| 没有项目也能算出最后用哪些模型、每家的登录状态、选不出的原因 | 一 | 新接口（已和向导对过，定稿），见 [shared.md](shared.md)「没有项目时的预览」 |
| 每家差别的一句话 | 本页「允许不一样的」 | 文字归向导 |
| 三家的冒烟检查 | 一做参数，二、三各自跑通 | `coordinator-smoke --agent` |

- **一期合并后**，向导第 3 步就能全部做完：配置内容、键名、预览接口都定了。第 6 步用 Claude 先做，二、三期合并后不用改代码就支持另外两家。
- 键名改完，向导里写在文件开头的那句权宜解释可以去掉。

### 测试与验证

各期的自动测试写在各自的 spec。和真实 Agent 有关的走查用 `pnpm stack`，不用 `dev`，用低档模型（Codex 用 `sol`，agy 用 `neon`，Claude 用 Sonnet）：

| `verification-steps.md` 的步骤 | 一期 | 二期 | 三期 |
|---|---|---|---|
| Coordinator 冒烟检查（八步） | Claude | Codex | Antigravity |
| C0 基本一圈 | Claude | 走 | 走 |
| C1 重启 Server、C2 重启 Dispatcher、C3 两边都停 | — | 走 | 走 |
| C5 打断（会话这一层，`sessions-real.ts` 换成那一家） | — | 走 | 走 |
| C6 空闲释放后说话 | — | 走 | 走 |
| W3 处理一批话时丢了会话、W4 手动换会话、W7 两种模式 | — | 走 | 走 |
| W5 暂停 Claude：这一家的 Coordinator 应当不受影响 | — | 走 | 走 |
| Y4 打断（产品入口） | — | 走 | 走 |
| 双 Agent 选择走查 | 走 | — | — |

这些步骤里写死的 Sonnet 换成那一家的低档模型，`coordinator-bench` 的选模型参数由一期补上。

冒烟检查里的 Worker 和 Router 用同一家，正好是「只登录一家」的用户会遇到的情况。

三期都合并后，在发布候选版本上三家各跑一次冒烟检查，再交给 onboarding 的整体验收。`pnpm test:all` 和 onboarding 的最终验证合并成一次。

### 要更新的文档

`server-api.md`（新接口、「只能用 Claude」的说明）、`glossary.md`（Coordinator 的配置键名）、`dispatcher-internals.md`（两家的隔离做法）、`verification-steps.md` 和 `stack.md`（冒烟检查的参数）、`kb/docs/coordinator/foundation/05-composer.md` 和 `07-coordinator-worker.md`、[agy 指南](../../notes/2026-11-19-agy-integration-guide.md)（自定义 agent、直接可调的工具、第一个回合没有工具）。

### 风险

- **Codex 升级后开关失效**：不认识的开关可能被悄悄忽略，Router 会多出工具而没人发现。二期交一个不花额度的检查，升级 Codex 后跑。
- **agy 升级后预热失效**：表现是 Router 第一句话说自己没有工具。中转能看出它有没有来取过工具表，但看不出模型有没有真的拿到，所以冒烟检查要在升级 agy 后跑一次。
- **agy 的会话记着创建时的提示和工具名单**：升级 Vibench 后，已有的主会话到下一次换会话才用上新的。
- **agy 偶尔启动失败**：没返回模型目录，或没来取工具表，各见过一两次。用户的话这时还没发出，Router 会自动换一条新会话重试，代价是这条主会话的上下文换成简报。
- **agy 偶尔很慢**：实测的几十个回合里，有一次用了两分钟，还有一次八十秒没有回答，被测试脚本停掉了，原因没有查。Router 现有的 30 分钟回合上限兜得住，用户会觉得卡。三期走查时记下每批用时。
- **派活的质量**：三批的对话说明它们会按规矩做事，说明不了长时间协调的质量。发布后从真实使用里看，需要调提示词时另开任务。
