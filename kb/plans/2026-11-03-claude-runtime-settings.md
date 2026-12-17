---
created: 2026-11-03
tags:
  - claude
  - agent-sdk
  - skills
  - artifact
  - token-usage
  - agents-page
---

# Claude 运行方式：账号默认配置与 Issue 覆盖

## PRD

### 背景

用户在终端里给 Claude Code 做过一轮精简（`../dotfiles/kb/notes/2026-11-03-claude-code-lean-settings-plan.md`，调研见同目录的 `2026-11-02-claude-code-harness-slimming.md`）：

- Artifact 默认关闭；
- claude.ai 同步的 skill 和插件关闭；
- 10 个内置 skill 改为只能手动调用；
- 去掉内置的 git 指令。

合计每次请求约省 15k tokens。Artifact 和同步 skill 需要单次重新打开，所以由 shell 函数 `cl` 处理，没有写进 `~/.claude/settings.json`。

Vibench 的会话不走 `cl`，由 Dispatcher 经 Agent SDK 启动 claude。所以 `cl` 带来的精简都不生效：

- 每条会话仍带着 claude.ai 同步的 skill，Artifact 的开关取决于 Dispatcher 是怎么启动的；
- 用户想换一种组合（比如为某个 Issue 打开 Artifact）时，也没有地方可以设置。

另一面，Artifact 自带的 `artifact-design` 等 skill 设计能力较好。做界面设计类的 Issue 时，用户希望临时打开它，其他 Issue 照旧精简。

### 目标

- Vibench 启动的每条 Claude 会话都按一份「Claude 运行方式」运行。默认配置照调优笔记尽量关闭，用户在一个页面里就能改。
- 单个 Issue 可以覆盖其中几项，例如给做设计的 Issue 打开 Artifact。
- 一条会话用的运行方式在它创建时定下，之后不随设置变化。

### 功能与交互

#### 1. 运行方式包含的 5 项

| 项 | 取值 | 内置默认 | 含义 |
|---|---|---|---|
| Artifact | 关 / 只要设计 skill / 全开 | 关 | 全开：Artifact 工具（发布到 claude.ai 的页面），加上 `artifact-design`、`artifact-diagramming`、`artifact-capabilities` 三个 skill。只要设计 skill：只带 `artifact-design`、`artifact-diagramming` 两个 skill（`artifact-capabilities` 没有工具时没用，设为只能手动调用），不带 Artifact 工具，Agent 按其中的设计规范写本地文件，每次请求只多约 320 字符（约 0.1k tokens，探针实测），全开约多 11k |
| claude.ai 同步的 skill | 开 / 关 | 关 | 用户在 claude.ai 上启用、同步到设备的 skill（`anthropic-skills:*`，例如 docx、pdf、pptx） |
| claude.ai 同步的插件 | 开 / 关 | 关 | 用户在 claude.ai 上启用、同步到设备的插件，包括其中的 skill、agent 和 command |
| 内置 git 指令 | 开 / 关 | 关 | Claude Code 自带的 git 规则（commit/PR 步骤；视模型而定，可能包括 Git 安全规则，如不要 push --force、reset --hard）、署名提醒，以及首条消息里的 git 状态快照 |
| 只能手动调用的 skill | skill 名字的清单 | 调优笔记 4.1 节的 10 个：code-review、simplify、security-review、init、fewer-permission-prompts、loop、schedule、keybindings-help、run、plugin-authoring | 清单里的 skill 不再出现在模型可见的列表里，Agent 不会自己选用；用户在消息里输入 `/名字` 仍然可以执行 |

关闭「内置 git 指令」会一起去掉Claude Code 自带的 git 规则（视模型而定，可能包括不要 force push 等安全规则）、署名提醒和 git 快照（探针实测：claude-opus-5-5 打开时只有简短的 `# Git` 一节，没有 Git Safety Protocol；sonnet 才有）。Vibench 的会话无人值守、跳过权限运行，这一项的代价比在终端里大，所以 Agents 页上的说明要写明这一点。默认值仍按调优笔记设为关。

「只要设计 skill」这一档要先验证可行（见验收标准 5）。如果不可行，Artifact 只做两档（关 / 全开），PRD 和界面都按两档改，不用再问用户。

#### 2. Agents 页

- **入口**：导航里新增「Agents」，和「提示词」并列。桌面顶栏、手机菜单、Workbench 侧栏菜单都有。
- **内容**：本次页面上只有「Claude 运行方式」一组。它是账号内一份，所有项目共用。今后其他和 Agent 有关的设置也可以放进这一页。
- **页面开头的说明**：
  - 改动只影响之后新开的会话，已有的会话（包括重试和恢复）照旧；
  - 设备上 Claude 自己的配置里已经关掉的功能，在这里打开不会生效。
- **各项的控件**：
  - Artifact：三段选择；
  - 两项同步和 git 指令：开关，git 指令旁边写明会一起去掉Claude Code 自带的 git 规则（视模型而定，可能包括不要 force push 等安全规则）、署名提醒和 git 快照；
  - skill 清单：可以逐个删除，也可以输入名字添加。名字可以带插件前缀，例如 `plugin:skill`。不合法的名字和重复的名字当场提示，不能保存。另有「恢复内置清单」。
- **保存**：
  - 有改动时「保存」才可用；保存中按钮显示进行中；成功后页面显示已保存的值。
  - 失败时保留填写的内容并显示错误，可以再试。
- **恢复内置默认**：整组回到第 1 节的内置默认值，确认后保存。
- **状态**：
  - 第一次打开、从没保存过时，显示内置默认，并标明「内置默认」；
  - 改过之后标明「已修改」和修改时间；
  - 读取中显示占位，读取失败显示错误和「再试一次」。

#### 3. Issue 上的覆盖

- **位置**：Issue 表单「会话与 Agent」区，执行、Code Review、验收三行下面新增一行「Claude 运行方式」。新建 Issue、草稿、已启动 Issue 的设置里都有这一行。
- **摘要**：
  - 没有覆盖时显示「跟随 Agents 页」，以及当前默认的简短摘要；
  - 有覆盖时显示「已改 N 项」，并列出改了的项，例如「Artifact 全开、git 指令 开」；
  - 这一行下面写明「只对 Claude 会话生效」。
- **调整**：点「调整」打开一个面板，逐项显示和 Agents 页相同的控件，初始值是当前生效的值。
  - 和账号默认不同的项标「已改」，旁边写出默认值；
  - 「全部跟随默认」清空这个 Issue 的覆盖；
  - 面板里不能编辑 skill 清单本身，只能选「隐藏清单里的 skill」开或关。关表示这个 Issue 的会话不隐藏任何 skill。面板里给出去 Agents 页的链接。
- **覆盖范围**：这个 Issue 之后新开的全部 Claude 会话：首次启动（规划或执行）、执行 Plan、新建会话、Code Review、验收、合并。
  - 执行行选了 Codex 时这一行照样可用，因为接力环节可能用 Claude；
  - Codex 会话不受影响。
- **保存时机**：覆盖随 Issue 的其他设置一起保存（存草稿、启动、保存设置）。已启动的 Issue 改了覆盖，只影响之后新开的会话。
- **只记差异**：保存时，和当时账号默认相同的项不算覆盖，以后账号默认变了，这些项跟着变。

#### 4. 会话的快照与显示

- 每条 Claude 会话创建时，把「账号默认 + Issue 覆盖」合成一份完整的运行方式，存在会话上。之后改 Agents 页或 Issue 覆盖，都不影响这条会话；重试、恢复（包括 Dispatcher 重启后的自动恢复）沿用这份快照。
- 会话的配置区（会话页里显示 Agent、模型、Effort 的地方）增加「运行方式」一行，显示这条会话的快照：哪些项是开的，几个 skill 只能手动调用。
- 这个功能上线之前就有的会话没有快照，显示「运行方式未记录」。它们照原来的方式运行，重试、恢复也不补上快照。Codex 会话不显示这一行。

#### 5. 和设备上 Claude 配置的关系

- Vibench 的设置只对 Vibench 启动的会话生效，不改设备上的任何配置文件，也不把同步的 skill 和插件挪走。用户在终端里运行 claude 不受影响。
- 设备上的 Claude 配置（例如用户自己的 `~/.claude/settings.json`）关掉的功能，Vibench 打不开：
  - Artifact、两项同步：设备配置里关了，这里开也无效；
  - 设备配置里设成只能手动调用的 skill，这里从清单里去掉也不会重新出现。
- 内置 git 指令例外：这里设为开时，即使设备配置关了它，Vibench 的会话也会带上。

### 不做的事

- Codex 的运行方式。
- 把提示词页上的 Code Review / 验收默认 Agent、找总结模型搬到 Agents 页。
- 按设备分别配置运行方式。
- 在执行 Plan、新建会话的弹窗里，为单条会话另外覆盖。
- 找总结的 Side Agent 不套用运行方式，它本来就只有只读工具。
- 检测设备配置是否和这里的设置冲突，或者提示某一项在设备上实际没生效。
- 在时间线里专门展示 Artifact 发布出的页面；工具调用照现有方式显示。
- 运行方式之外的精简项（compact 时机、Explore/Plan 子 agent、权限 deny 清单等）。

### 验收标准

1. 导航里有「Agents」，打开后看到「Claude 运行方式」的 5 项，从没保存过时显示内置默认并标明「内置默认」。
2. 在 Agents 页改动并保存后，刷新页面值仍在；「恢复内置默认」「恢复内置清单」生效；不合法或重复的 skill 名字不能保存，并有提示。
3. 没有覆盖的 Issue 新开 Claude 会话后，核对 claude 实际收到的请求：
   - 没有 Artifact 工具，没有 artifact 的三个 skill；
   - 没有 claude.ai 同步的 skill，也没有同步插件带来的 skill；
   - 没有 git 状态快照；
   - 清单里的 skill 不在列表里。
4. Issue 覆盖为 Artifact 全开后，这个 Issue 新开的 Claude 会话里有 Artifact 工具和三个 artifact skill；同一时间别的 Issue 新开的会话里没有。
5. Artifact 选「只要设计 skill」时，会话里有 `artifact-design`、`artifact-diagramming`，没有 `artifact-capabilities`，没有 Artifact 工具。如果验证不成立，界面上 Artifact 只有两档，plan 里写明原因。
6. Issue 表单显示「跟随 Agents 页」或「已改 N 项」及改了哪些项；「全部跟随默认」后回到跟随。新建、草稿、已启动的 Issue 都能改；保存时和默认相同的项不算覆盖。
7. 已启动的 Issue 改了覆盖后：新开的会话用新设置；之前的会话重试、恢复时仍用原来的快照。改 Agents 页的默认，效果也一样。
8. 会话配置区显示这条会话的运行方式；功能上线前的会话显示「运行方式未记录」；Codex 会话不显示这一行。
9. 执行行是 Codex、验收是 Claude 时，验收会话按这个 Issue 的覆盖运行；Codex 会话的启动不变。
10. 跑过精简的 Vibench 会话以后，用户终端里的 claude 不受影响，`~/.claude/skills/synced`、`~/.claude/plugins/synced` 里的文件都还在原处。
11. 内置 git 指令设为开时，即使设备的 user settings 关了它，会话里也有 git 状态快照。

## Tech Design

### 现状

**Dispatcher 怎么启动 claude**：都在 `apps/dispatcher/src/agents/claude/sdk-driver.ts` 的 `SdkSession.sdkOptions()` 里。

- `settingSources: ['user', 'project', 'local']`：用户自己的 settings、CLAUDE.md、插件、hook 都生效；
- `systemPrompt` 用 `claude_code` 预设，加上 `append`；
- `env: this.env`，由 `claudeEnvironment(proxy, agentEnvironment(options.env))` 加上 `CLAUDE_AGENT_SDK_CLIENT_APP` 组成，继承 Dispatcher 自己的进程环境（去掉 `VIBENCH_*`）；
- `settings: { env: claudeEnvironment(proxy, {}) }`：只用来在 flag settings 层固定代理（`kb/docs/claude-safety.md`）；
- side 会话另加 `tools: READ_ONLY_TOOLS`、`strictMcpConfig`。

`OpenOptions`（`apps/dispatcher/src/agents/interface.ts`）由 `session-manager.ts:54` 从 `session.start` 的 payload 逐字段拷出来。

**claude 2.1.311 和 SDK 0.3.283 的相关事实**（本次核实，探针待实施时补测）：

- **Artifact 的开关**：判断函数在二进制里，`strings` 后搜 `artifact_env_off` 可以找到。
  - 先看 settings 层：任意一层的 `enableArtifact: false` / `disableArtifact: true`，或 `CLAUDE_CODE_DISABLE_ARTIFACT` 为真，就关。
  - 再看原因函数：不是 first-party 时返回 `third_party_provider`；`CLAUDE_CODE_ARTIFACT` 为假值时返回 `artifact_env_off`；没有设 `CLAUDE_CODE_ARTIFACT=1`、并且入口是 `sdk-ts|sdk-py|sdk-cli`（或 github action / mcp）时返回 `sdk_default_off`。
  - 所以 SDK 模式下 Artifact 默认就是关的，要开必须在进程环境里设 `CLAUDE_CODE_ARTIFACT=1`。
- **入口变量可能被继承**：SDK 只在 `CLAUDE_CODE_ENTRYPOINT` 未设置时才补成 `sdk-ts`（`sdk.mjs`：`if(!c.CLAUDE_CODE_ENTRYPOINT)c.CLAUDE_CODE_ENTRYPOINT="sdk-ts"`）。
  - 现在 dev 和 live 的 Dispatcher 进程都没有这个变量，`ps eww` 已核对。
  - 但从 claude 会话里启动的 `pnpm stack` / e2e 会继承 `cli`，Artifact 就变成默认开。
  - 同样，从 `cl` 启动的会话的子进程会继承 `CLAUDE_CODE_DISABLE_ARTIFACT=1`。
  - 所以运行方式必须显式写这两个变量，不能依赖默认值。
- **只有最后一个 `--settings` 生效**：调优笔记第 6 节实测。SDK 的 `options.settings` 就是 `--settings`，所以新加的键必须和已有的代理 env 合并进同一个对象。
- **同步开关经 `--settings` 只作用于本次运行**：`syncClaudeAiSkills` / `syncClaudeAiPlugins` 只认 `false`。按 SDK 的说明，经 `--settings` 传入时只是隐藏、停止下载，不移动文件，写在 user settings 里时才会挪进 `.trash`。
- **git 指令**：判断函数是 `CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS` 优先，否则看合并后的 `includeGitInstructions ?? true`。flag 层优先于 user 层，所以 flag 设 `true` 可以盖过 user 的 `false`。它关掉时，Bash 工具描述里整段 commit/PR 说明连同 Git Safety Protocol 一起去掉，首条消息里的 git 快照也去掉。
- **`skillOverrides`**：取值有 `on`、`name-only`、`user-invocable-only`、`off`。对象按层合并，同名键 flag 优先。只发 Vibench 清单里的名字，不会撤销 user settings 里已有的隐藏。
- **`disallowedTools`**：SDK 选项，被列出的工具从模型上下文中去掉，等同于权限 deny。调优笔记 3.3 节记录：用 deny 去掉 `Artifact` 工具后，三个 artifact skill 仍然留在列表里。这就是「只要设计 skill」的依据，尚未实测。
  - Artifact 相关的工具名至少有 `Artifact`、`ArtifactComments`、`ArtifactData`，本会话的工具列表里还见到 `ArtifactCheck`。实施时以 `system/init` 的 `tools` 为准，把 `Artifact*` 全部列入。
  - 二进制里还有一句「the `artifact-design` skill is not available in this session, so its rules follow here」，说明 Artifact 工具和这个 skill 是分开提供的。
- **本机现状**：本机 user settings 已有 `syncClaudeAiPlugins: false`、`includeGitInstructions: false` 和 10 个 `skillOverrides`，所以现在的 Vibench 会话已经没有同步插件，也没有 git 指令，但仍带着 14 个 `anthropic-skills:*`。

**Server 怎么创建会话**：会话都在 `apps/server/src/domain/sessions/launch.ts` 里写下。

- `prepareStart`：首次启动；重试时用已有的那一行。
- `prepareAppend`：执行 Plan（`prepareExecution` 调它）、新建会话、合并、Code Review / 验收接力，调用方在 `sessions/service.ts:744/834/882/1051`。
- 这两个函数在 insert 时写下 `agent/model/effort` 快照，并组出 `session.start` 的 payload。
- `prepareResume` 从会话行组 payload。
- Side 会话在 `domain/summary.ts` 里单独创建（`role: 'side'`）。

**账号级的 Agent 设置已有两份，可以照它们的写法**：

- `followUpAgentSettings` 表，配 `domain/follow-up-agent-settings.ts`；
- `sideAgentSettings` 表，配 `domain/prompts.ts` 里的服务；
- 路由在 `http/app.ts:409-412`，`GET/PUT /api/…-settings` 返回 `{ settings }`；
- HTTP 类型在 `packages/http/src/follow-ups.ts`、`prompts.ts`。

**Issue 字段**：`db/schema.ts` 的 `issues` 表；`http/schemas.ts` 的 `createIssueBody` / `updateIssueBody`；`packages/http/src/issues.ts` 的 `Issue` / `IssueInput`。

**Web**：

- Issue 表单的「会话与 Agent」是 `apps/web/src/features/issue/SessionAgents.tsx`。新建、草稿、已启动 Issue 的设置共用它，在 `pages/IssueFormPage.tsx` 里用两次。
- 会话配置区是 `features/session/SessionConfiguration.tsx`。
- 导航在 `components/app-header.tsx`：顶栏约 211–223 行，菜单约 370–390、483–494 行。
- 路由在 `app/routes.tsx` 和 `app/paths.ts`。
- 假 Server 在 `src/storybook/fake-server/`，`side-agent.ts` 可以照着写。

### 方案

一句话：Server 按「内置默认 ← 账号设置 ← Issue 覆盖」合成一份完整的 `ClaudeRuntime`，在会话创建时存成快照，经 `session.start` 的新字段 `claudeRuntime`（协议 v11）发给 Dispatcher。Dispatcher 只把它机械地翻译成 SDK 的 `settings`、`env` 和 `disallowedTools`。

关键决策：

1. **协议里用有类型的字段，不透传任意 settings**。
   - 做法：`claudeRuntime` 只有 5 个固定字段，翻译规则写在 Dispatcher。
   - 否决：透传 `settings` JSON。这样 Server 能给设备上的 claude 加 hook、改代理，和 v9 的「Server 只能加 `VIBENCH_` 变量」是同一个原则。
   - Dispatcher 不做判断，只翻译，符合「Dispatcher 不含业务逻辑」。
2. **升协议到 v11**。理由和 v9 一样：旧 Dispatcher 会悄悄丢掉这个可选字段，功能失效又难以察觉。升版本后，旧 Dispatcher 握手时被 4426 拒绝，开了 auto_update 的会自动升级。
3. **Artifact 的开和关都显式写环境变量**（见「现状」：入口变量可能被继承）。
   - 关：设 `CLAUDE_CODE_DISABLE_ARTIFACT=1`，删掉 `CLAUDE_CODE_ARTIFACT`。
   - 开或只要设计 skill：设 `CLAUDE_CODE_ARTIFACT=1`，删掉 `CLAUDE_CODE_DISABLE_ARTIFACT`。
   - 只写进程 `env`，不写进 `settings.env`：settings 的 env 里出现 `CLAUDE_CODE_DISABLE_ARTIFACT` 本身就算一个「关」的来源。
   - 删除用 `delete`，不要设成 `undefined`：要确认 Bun / Node 的 spawn 不会把它变成字符串 `"undefined"`。
4. **只要设计 skill = 打开 Artifact + `disallowedTools` 列出全部 `Artifact*` 工具 + `skillOverrides` 把 `artifact-capabilities` 设为 `user-invocable-only`**（用户 2026-11-03 选定，见「风险与待定」）。
   - 否决：在 settings 里写 `permissions.deny`。它会和用户的 deny 数组合并，效果相同，但 SDK 的 `disallowedTools` 更直接。
   - 实施第一步用探针验证。不成立时按 PRD 退回两档：删掉这一档的枚举值、翻译规则、界面选项，并在本节写明原因。
5. **只记差异的覆盖存在 Issue 上，完整快照存在会话上**。
   - Issue 存 `Partial<ClaudeRuntime>`，Server 在保存时去掉和当时账号默认相同的键（PRD 3「只记差异」）。
   - 会话存完整的 `ClaudeRuntime`，重试、恢复原样发出；历史会话为 null，不发这个字段，行为和现在相同（「历史未知值不补造」）。
6. **执行 Plan 的会话重新合成，不沿用规划会话的快照**。用户常常是审 plan 时才决定执行阶段要不要 Artifact，所以在执行会话创建时按当时的账号默认和 Issue 覆盖重新合成。Agent 选择沿用规划会话的做法只适用于 `agent/model/effort`。
7. **Issue 覆盖里，skill 清单只有开或关**。
   - 覆盖里的 `manualOnlySkills` 要么不出现（跟随账号清单），要么是 `[]`（不隐藏）。
   - Server 拒绝其他非空数组：清单只在 Agents 页编辑，避免两处维护。
8. **Side 会话不带 `claudeRuntime`**：它只有 Read/Grep/Glob，没有 `Skill` 和 Artifact 工具，带不带没有区别。Codex 会话的快照为 null，payload 不带这个字段。
9. **内置默认只在 Server 的代码里有一份**（`BUILT_IN_CLAUDE_RUNTIME`）。`GET /api/claude-runtime-settings` 同时返回它，供 Web 的「恢复内置默认 / 清单」使用，Web 不再写一份。

### 数据变动

**类型**：两条边界各声明一份，和 `AgentId` 的做法相同。`packages/http` 是纯类型包，按约定不引用 `@vibench/protocol`（`packages/http/src/index.ts` 开头的说明）。

- `@vibench/protocol`：zod 的 `claudeRuntimeSchema`，以及由它推出的类型，用于 Dispatcher 边界和 Server 存快照。
- `@vibench/http`：同构的 `ClaudeRuntime` / `ClaudeRuntimeOverride`，用于 Web 边界。`artifact` 按该包的约定写成 `Open<…>`，同时导出封闭的取值。
- 两份不一致时，Server 把快照映射到视图的地方会在类型检查时报错，不需要另加断言。

```ts
type ClaudeArtifactMode = 'off' | 'design_skills' | 'on';
interface ClaudeRuntime {
  artifact: ClaudeArtifactMode;
  claudeAiSkills: boolean;
  claudeAiPlugins: boolean;
  gitInstructions: boolean;
  /** skillOverrides 里设为 user-invocable-only 的名字；去重，按用户给的顺序 */
  manualOnlySkills: string[];
}
type ClaudeRuntimeOverride = Partial<ClaudeRuntime>; // manualOnlySkills 只允许 []
```

skill 名字的规则：`^[A-Za-z0-9][A-Za-z0-9._-]*(:[A-Za-z0-9][A-Za-z0-9._-]*)?$`，每个不超过 128 字符，清单最多 100 个。

**协议（`packages/protocol`）**：

- `PROTOCOL_VERSION` 改为 11，`common.ts` 的版本注释加一行。
- `commands.ts` 的 `sessionStartPayload` 增加可选字段 `claudeRuntime: claudeRuntimeSchema.optional()`。在已有的 `.refine` 旁再加一条：只有 `agent === 'claude'` 时允许出现。

**数据库（`apps/server`，一份迁移）**：

- 新表 `claude_runtime_settings`：
  - `userId`：主键，引用 `users.id`，`onDelete: 'cascade'`；
  - `settings`：JSON，`$type<ClaudeRuntime>()`，非空；
  - `updatedAt`：text，非空。
  - 没有行时用内置默认。
- `issues` 加 `claudeRuntimeOverride`：JSON，可空。null 表示没有覆盖，空对象存成 null。
- `sessions` 加 `claudeRuntime`：JSON，可空。null 表示历史会话、Codex 会话或 side 会话。
- 只加表和可空列，不搬数据，不需要 `vibench:removes-rows`。按 `apps/server/AGENTS.md`「迁移」在拷贝上生成，再对 `data/dev.sqlite` 的拷贝演练。

**HTTP（`packages/http`，`API_VERSION` 7 → 8）**：

- `GET /api/claude-runtime-settings` 和 `PUT /api/claude-runtime-settings` 都返回 `{ settings: ClaudeRuntime; builtIn: ClaudeRuntime; customized: boolean; updatedAt: string | null }`。
- PUT 的请求体是 `{ settings: ClaudeRuntime | null }`，null 表示恢复内置默认，即删除那一行。
- `Issue`、`IssueInput` 增加 `claudeRuntimeOverride?: ClaudeRuntimeOverride | null`。`createIssueBody` 默认 null，`updateIssueBody` 可选。
- `Session` 增加 `claudeRuntime?: ClaudeRuntime | null`。
- 更新 `apps/server/src/http/api-contract.ts` 的路由清单，根目录运行 `pnpm api:contract --record --base HEAD`。

### 逻辑变动

**`packages/protocol`**：

- 先加示例和测试：
  - `fixtures/valid/command.session.start.claude-runtime.json`：带全部 5 个字段；
  - `fixtures/invalid/` 两个：Codex 会话带了 `claudeRuntime`；`artifact` 取值未知。
- 再改 zod，最后 `pnpm gen:schema`。

**`apps/dispatcher`**：

- 新文件 `src/agents/claude/runtime.ts`：
  - 纯函数 `claudeRuntimeOptions(runtime: ClaudeRuntime): { settings: Record<string, unknown>; setEnv: Record<string, string>; unsetEnv: string[]; disallowedTools: string[] }`。
  - `settings` 规则：
    - `claudeAiSkills` 为 false 时加 `syncClaudeAiSkills: false`，为 true 时不写，因为只认 false；
    - 插件同理，对应 `syncClaudeAiPlugins`；
    - 总是写 `includeGitInstructions: <gitInstructions>`；
    - 清单不空时加 `skillOverrides: { [name]: 'user-invocable-only' }`；
    - `artifact` 为 `design_skills` 时，`skillOverrides` 另加 `'artifact-capabilities': 'user-invocable-only'`，与清单无关（Issue 覆盖把清单设为 `[]` 时也加）。
  - env 和 `disallowedTools` 按「方案」第 3、4 条。
  - Artifact 的工具名放在一个常量里，注释写明来源：探针看到的 `system/init` 的 `tools`。
- `interface.ts` 的 `OpenOptions` 加 `claudeRuntime?: ClaudeRuntime`；`session-manager.ts:54` 把 `payload.claudeRuntime` 拷过去。
- `sdk-driver.ts`：
  - `SdkSession` 构造时，有 `claudeRuntime` 就在 `this.env` 上应用 `setEnv` / `unsetEnv`。要在 `claudeEnvironment` 之后应用，但不能碰代理变量。
  - `sdkOptions()` 把 `settings` 合并成一个对象：`{ ...runtime.settings, env: claudeEnvironment(...) }`，代理的 env 键始终在最后，不能被覆盖。
  - 有 `disallowedTools` 时传 `disallowedTools`。
  - 没有 `claudeRuntime` 时，选项和现在完全一样。
  - `spawnClaudeCodeProcess` 收到的 `env` 是 SDK 合并过的。要确认 `unsetEnv` 的变量没有被 SDK 从 `process.env` 补回来：SDK 用 `options.env` 时不合并 `process.env`（`Ot=Z?{...Z}:{...process.env}`），但实施时要用测试锁住这一点。
  - `inspect()` 探测不变。
- Codex 驱动不读这个字段。

**`apps/server`**：

- 新文件 `src/domain/claude-runtime.ts`：
  - `BUILT_IN_CLAUDE_RUNTIME`；
  - `ClaudeRuntimeSettingsService`：`get(userId)` / `save(userId, settings | null)`，照 `FollowUpAgentSettingsService` 的写法，挂到 `runtime.ts` 和 `http/app.ts` 的依赖上；
  - `accountClaudeRuntime(tx, userId)`；
  - `resolveClaudeRuntime(account, override)`：合并，`override.manualOnlySkills` 为 `[]` 时清空清单；
  - `diffOverride(account, override)`：去掉和账号默认相同的键，结果为空时返回 null。
- `http/schemas.ts`：
  - `claudeRuntimeSchema`：严格对象，校验 skill 名字和数量，去重；
  - `claudeRuntimeOverrideSchema`：`partial().strict()`，`manualOnlySkills` 只接受 `[]`；
  - 两者加进 `createIssueBody` / `updateIssueBody`；
  - 新的 `saveClaudeRuntimeSettingsBody`。
  - 错误码沿用现有的 400 校验错误。
- Issue 的创建和更新：在 `domain/issues.ts` 里写入 `claudeRuntimeOverride` 之前，先用当前账号默认过一遍 `diffOverride`。已启动的 Issue 也允许改，和 follow-up 设置一样。
- `domain/sessions/launch.ts`：
  - `prepareStart`：新建会话、并且 `agent === 'claude'` 时，写 `claudeRuntime: resolveClaudeRuntime(accountClaudeRuntime(tx, userId), issue.claudeRuntimeOverride)`。重试时不改已有行的 `claudeRuntime`。
  - `prepareAppend`：`selection.agent === 'claude'` 时同样合成并写入。
  - 三个函数（含 `prepareResume`）组 payload 时，会话行有 `claudeRuntime` 就带上，可以抽一个小函数 `claudeRuntimeOf(session)`，和 `systemAppendOf` 并列。
  - `prepareExecution` 走 `prepareAppend`，自然是重新合成，符合「方案」第 6 条。
- `domain/summary.ts` 的 side 会话不写，不发。
- 视图：`issueView` 带 `claudeRuntimeOverride`，`sessionView` 带 `claudeRuntime`。映射在 `domain/queries.ts`、`domain/session-view.ts`，引用 `@vibench/http` 的类型。
- `http/app.ts` 加两条路由，`api-contract.ts` 同步更新。

**`packages/http`、`packages/connection`**：按「数据变动」加类型。`API_VERSION` 改为 8，追加接口指纹，规则见 `packages/connection/AGENTS.md`。

**`apps/web`**：

- `app/paths.ts` 加 `agents: () => '/agents'`；`app/routes.tsx` 加路由；`app/queries.ts` 加 `useClaudeRuntimeSettings()` 和保存用的 mutation，保存后让它失效。
- 新页面 `pages/AgentsPage.tsx`，加上 `features/agents/ClaudeRuntimeForm.tsx`：
  - 页面结构照 `PromptsPage` 的 `TopBar` + `Page`；
  - 控件用现有的 shadcn 组件：三段选择用 `ToggleGroup`，开关用现有的 `LatchButton` 或 Switch，跟随表单里已有的用法；
  - skill 清单是一列名字，每个带删除按钮，下面是输入框加「添加」；
  - 名字校验的规则和 Server 一致，写在 `lib/claude-runtime.ts`；
  - 动手写样式之前读 `apps/web/DESIGN.md`。
- `components/app-header.tsx`：三处导航在「提示词」后面加「Agents」，`aria-current` 的写法照 `onPrompts`。
- `features/issue/SessionAgents.tsx`：
  - 三行下面加「Claude 运行方式」一行，显示摘要和「调整」按钮；
  - 面板 `features/issue/ClaudeRuntimeOverrideDialog.tsx`，照 `features/agents/AgentPickerDialog.tsx` 的弹层写法，手机上从底部升起；
  - `SessionAgents` 的 props 增加 `override` / `onOverride`。
- `pages/IssueFormPage.tsx`：
  - 新建、草稿、已启动 Issue 的设置都要把 `claudeRuntimeOverride` 放进请求体；
  - 草稿载入时从 `draft.claudeRuntimeOverride` 初始化；
  - Web 侧也做一次和默认相同即去掉的处理，让摘要的「已改 N 项」与保存后一致，Server 仍是准绳。
- `features/session/SessionConfiguration.tsx`：Claude 会话加「运行方式：…」一行。`claudeRuntime` 为 null 时显示「运行方式未记录」，Codex 不显示。
- 摘要文字由 `lib/claude-runtime.ts` 的 `claudeRuntimeSummary(runtime)` 和 `overrideSummary(account, override)` 生成，表单和会话配置共用。手机上一行放得下：
  - 先列开着的项，例如「开：Artifact（只要设计 skill）、git 指令」；
  - 再写「N 个 skill 只能手动调用」；
  - 全部关闭时写「精简：全部关闭」。
- 假 Server：`src/storybook/fake-server/` 加 `claude-runtime.ts`（GET/PUT），并在 `world.ts` 里为 Issue 和会话补上新字段的默认值。

**文档**：

- `kb/docs/server-api.md`：在「Agent、Model 与 Effort」附近新增「Claude 运行方式」一节，写合成顺序、只记差异、快照规则、两条接口、和设备配置的关系。
- `kb/docs/dispatcher-protocol.md`：新增「协议 v11：Claude 运行方式」，写字段、翻译规则、为什么升版本；更新「兼容规则」里 v9 那句的举例。
- `kb/docs/claude-code-behavior.md`：在 A 组加几行，写探针实测的行为。
  - 内容：SDK 默认关 Artifact、入口变量的继承、只有最后一个 `--settings` 生效、`--settings` 关同步时不移动文件、flag 层的 `includeGitInstructions` 盖过 user 层、`disallowedTools` 去掉 Artifact 工具后 skill 仍在；
  - 「依据」列写新的探针脚本；
  - 「怎么读依据」表里加一行解释这种依据。
- 根目录 `AGENTS.md`：在「Agent 配置按会话保存」那条里补一句：Claude 运行方式同样按会话快照，规则见 `kb/docs/server-api.md`。Web 模块说明不用改。
- `kb/docs/storybook.md`：如果新加了假 Server 能演出的状态，按它的约定登记。

### 实施步骤

- [x] **1. 探针：验证 SDK 下的 5 项开关和「只要设计 skill」**。
  - 写 `apps/dispatcher/scripts/claude-runtime-probe.ts`，保留下来，升级 Claude Code 后可以重跑：
    - 起一个本地 HTTP 服务假装 Anthropic API，只记录第一个 `/v1/messages` 请求，然后返回错误；
    - 用 `SdkDriver`（或同样的 SDK 选项）和 `ANTHROPIC_BASE_URL` 指向它，按用例逐个启动；
    - 从请求里数 Artifact 工具、skill 列表（按前缀统计 `artifact-*`、`anthropic-skills:*`、同步插件的前缀、清单里的名字）、有没有 git 快照，同时记下 `system/init` 的 `tools`。
  - 用例：
    - 不带运行方式（现状基线）；
    - 内置默认；
    - Artifact 全开；
    - 只要设计 skill；
    - `gitInstructions: true`，用来核对能盖过本机 user settings 的 false；
    - 清单加上 `dataviz`；
    - 继承 `CLAUDE_CODE_ENTRYPOINT=cli` 加 `CLAUDE_CODE_DISABLE_ARTIFACT=1` 时，「全开」和「关」仍然按设置生效。
  - 安全要求：遵守 `~/.halt.claude` 门禁，真实流量必须走代理（`kb/docs/claude-safety.md`），不能用 `claude_proxy=none`。如果代理到不了本地假服务，只给探针进程设 `NO_PROXY=127.0.0.1,localhost`，放行本地地址。
  - 跑完后检查 `~/.claude/skills/synced`、`~/.claude/plugins/synced`、两个 `.trash` 目录没有变化。
  - 结果写进这份 plan 的「风险与待定」，并决定 Artifact 是三档还是两档。

- [x] **2. 协议 v11**：示例和测试 → zod → `pnpm gen:schema`。单独提交，说明里写原因。

- [x] **3. Dispatcher**：
  - 先写 `test/claude-runtime.test.ts`：用假的 `queryFactory` 捕获 options，照 `claude-guard.test.ts` 的写法；
  - 再写 `runtime.ts`，接进 `session-manager` 和 `sdk-driver`；
  - `mise exec -- bun test test/claude-runtime.test.ts test/claude-guard.test.ts test/session-env.test.ts`。

- [x] **4. HTTP 类型和 API_VERSION**：`packages/http` 单独提交；`packages/connection` 按其 AGENTS.md 处理。

- [x] **5. Server**：
  - 先写行为测试 `test/claude-runtime.test.ts`，覆盖「测试与验证」列出的 Server 用例；
  - 再做迁移（拷贝上生成、演练）、服务、schemas、Issue 读写、launch、视图、路由和接口契约；
  - `pnpm exec vitest run test/claude-runtime.test.ts`，再跑受影响的 `test/migration.test.ts`，以及启动、接力、合并相关的已有测试文件。

- [x] **6. Web**：
  - 先加假 Server 和故事断言，再实现 Agents 页、导航、Issue 覆盖、会话配置；
  - `STORIES=<相关故事> pnpm test:stories`、`pnpm test:logic test/<相关>.test.ts`；
  - 截图验收看故事，截图归档到 `tmp/2026-11-03-claude-runtime-settings/`。

- [x] **7. 文档**：按「逻辑变动 / 文档」更新。

- [x] **8. 收尾**：
  - 改到的包各跑一次 `pnpm test`，根目录跑 `pnpm typecheck`；
  - 改动涉及会话逻辑、Dispatcher 和协议，所以合并前按 `kb/docs/acceptance.md` 用 `pnpm stack` 对真实 claude 走查一次，至少覆盖验收标准 3、4、7、9；
  - 用 `pnpm stack check-transcripts` 或探针核对 claude 收到的内容；
  - 写 session 总结，提交。

### 测试与验证

| 验收标准 | 测试 |
|---|---|
| 1、2 | Web 故事：Agents 页的读取中、读取失败、内置默认、已修改、名字不合法 / 重复、保存中、保存失败、恢复内置默认 / 清单。Server：`GET` 无行时返回内置默认且 `customized: false`；`PUT` 保存后 `GET` 一致；`PUT null` 删除那一行；非法名字、超过上限返回 400 |
| 3 | Dispatcher 单测：内置默认翻译出的 settings、env、`disallowedTools` 都正确，并和代理 env 合成一个 `settings`。探针用例「内置默认」。走查时用 `check-transcripts` / 探针核对 |
| 4、5 | Dispatcher 单测：三档各自的 env 和 `disallowedTools`；继承来的 `CLAUDE_CODE_ENTRYPOINT=cli`、`CLAUDE_CODE_DISABLE_ARTIFACT=1` 不改变结果。探针用例「全开」「只要设计 skill」。Server：覆盖为全开的 Issue，会话快照和 payload 的 `artifact` 是 `on`，同时另一个 Issue 是 `off` |
| 6 | Web 故事：`SessionAgents` 显示跟随、已改 N 项，面板逐项改动、全部跟随默认，在新建、草稿、已启动 Issue 三种表单里。Server：创建和更新时，和默认相同的键被去掉，空覆盖存成 null；`manualOnlySkills` 不是 `[]` 的非空数组返回 400 |
| 7 | Server：启动后改覆盖，再执行 Plan 或新建会话，新会话用新值；对旧会话重试、恢复、Dispatcher 重启后自动恢复时，payload 的 `claudeRuntime` 等于原快照。改账号默认后同样如此 |
| 8 | Web 故事：会话配置区的 Claude 会话有快照、快照为 null、Codex 会话三种情况。Server：历史会话（`claudeRuntime` 为 null）的重试、恢复，payload 里没有 `claudeRuntime` |
| 9 | Server：执行用 Codex、验收用 Claude 时，验收会话的快照按 Issue 覆盖合成，Codex 会话的快照为 null 且 payload 不带。协议：Codex 的 `session.start` 带 `claudeRuntime` 不合协议。Side 会话的 payload 不带 |
| 10 | 探针和走查之后，手工核对 `~/.claude/skills/synced`、`~/.claude/plugins/synced` 的文件列表没有变化，两个 `.trash` 里没有新增 |
| 11 | 探针用例 `gitInstructions: true`：本机 user settings 是 false，请求里仍有 git 快照。Dispatcher 单测：settings 里写出 `includeGitInstructions: true` |

### 风险与待定

- **「只要设计 skill」可能不成立**：
  - 用 `disallowedTools` 去掉 Artifact 工具后，claude 也可能把三个 skill 一起去掉；
  - skill 正文也可能假定 Artifact 工具一定存在，对写本地文件的 Agent 用处不大。
  - 第 1 步实测：skill 不在列表里，就退回两档；skill 在、正文明显依赖工具，在这里记下并告诉用户，由用户决定是否保留这一档。
  - **实测结果与决定**：skill 在列表里，正文有两个明显依赖工具。用户 2026-11-03 选 (b)：保留三档，「只要设计 skill」同时把 `artifact-capabilities` 设为只能手动调用；不在系统说明里另加「写完整本地 HTML」的提示，验收走查时观察模型写出的文件。PRD 和 Tech Design 已按此改。详见下面「探针结果」第 4、5 条。
- **Artifact 全开还有其他前提**：要 first-party 登录，`INe()` 一类判断要求 claude.ai 账号；不能设 `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`；user settings 里不能有 `enableArtifact: false`。不满足时这一档在设备上静默无效，PRD 已写明不做检测。另外，Artifact 在无人值守的会话里会不会尝试打开浏览器（二进制里有 `CLAUDE_CODE_ARTIFACT_AUTO_OPEN`），走查时要留意，必要时在翻译规则里为开启的那两档加上关闭自动打开的变量。
  - 实测：`ANTHROPIC_BASE_URL` 指向本地假服务不影响 first-party 判断（它看 Bedrock/Vertex 等开关和网关登录），「全开」测得出来。自动打开见「探针结果」第 8 条：不用加变量。
- **探针受代理影响**：探针请求本地假服务，强制代理可能连不上。处理办法见第 1 步，不能为此关掉代理。
  - 实测：claude 经代理请求 `127.0.0.1` 的假服务得到 502 并重试（同一代理下 curl 能通）。探针只在 flag settings 的 env 里设 `NO_PROXY=127.0.0.1,localhost`（驱动会把进程环境的 `NO_PROXY` 清空），claude 其余流量仍走代理。
- **同步开关的 `false` 只会让设备上的结果更关**：这个方向是确定的，但 SDK 的说明（经 `--settings` 不移动文件）要在第 1 步跑完后核对目录确认。
  - 实测确认，见「探针结果」第 7 条。

#### 探针结果（2026-11-03，crs-probe）

claude 2.1.311、Agent SDK 0.3.283，默认模型 claude-opus-5-5。脚本 `apps/dispatcher/scripts/claude-runtime-probe.ts`，用例名写在括号里，计数表和原始输出见 `私有归档·2026-11-03-claude-runtime-probe.md`。翻译规则照「方案」第 3、4 条和「逻辑变动 / apps/dispatcher」写，12 个用例都符合预期。

1. **SDK 下 Artifact 默认关**：不带运行方式时没有 Artifact 工具和 `artifact-*` skill（baseline）。设 `CLAUDE_CODE_ARTIFACT=1` 后有 3 个工具、3 个 skill（artifact-on）。
2. **「现状」里继承入口变量的说法要更正**：继承来的 `CLAUDE_CODE_ENTRYPOINT=cli` 在 SDK 会话里会被 claude 改写成 `sdk-cli`，仍然算 SDK 入口，Artifact 默认还是关（inherited-baseline）。所以「从 claude 会话里启动的 stack/e2e 会变成默认开」不成立。但继承来的 `CLAUDE_CODE_DISABLE_ARTIFACT=1` 会让「开」失效，按方案第 3 条删掉它之后又能打开（inherited-on）；关的一档照样关（inherited-off）。结论：两个变量仍要显式写，方案第 3 条不变。`delete` 掉的变量没有被 SDK 从 `process.env` 补回来（inherited-on 能通过，就说明了这一点）。
3. **Artifact 工具名**：`system/init` 的 `tools` 里有 `Artifact`、`ArtifactComments`、`ArtifactData`，请求里 `Artifact` 是完整定义，后两个是延迟加载的名字；2.1.311 的 SDK 会话里没有 `ArtifactCheck`（artifact-on）。`disallowedTools` 里多列一个不存在的 `ArtifactCheck` 没有副作用，常量建议保留这 4 个。
4. **「只要设计 skill」在列表上成立**：`disallowedTools` 去掉 Artifact 工具后，`system/init` 和请求里都没有这些工具，三个 skill 都还在（design-skills）。请求比内置默认多 1,922 字符，约 0.5k tokens；全开多 40,733 字符，约 11.6k tokens。skill 是否启用只看 Artifact 有没有打开，正文也不随 `disallowedTools` 变化（读二进制）。
5. **但三个 skill 的正文对工具的依赖各不相同**：
   - `artifact-diagramming`（3.8k 字符）：通用的图示和内联 SVG 规范，不依赖工具（invoke-artifact-diagramming）。
   - `artifact-capabilities`（21.3k 字符）：讲的全是已发布页面的运行时能力（Artifact 工具的 `capabilities` 参数、`window.claude.*`），加载时还会联网取用户的能力清单。没有 Artifact 工具时没有用处（invoke-artifact-capabilities）。
   - `artifact-design`：前半是「Page contract」，即 Artifact 工具的发布规则。其中有「发布时会套上骨架，所以不要自己写 `<!DOCTYPE>`、`<html>`、`<head>`、`<body>`」，以及「写完、预览一次、发布」的流程，用在本地文件上会写出残缺的 HTML。后半的基础规范和编辑型设计规范是通用的。
   - 另外，`artifact-design` 注册为不能由用户调用：发 `/artifact-design` 时 claude 不发请求，结果为空。它只能由模型自己用 Skill 工具加载，描述写的是「写任何 artifact 之前加载」，在没有 Artifact 工具的会话里，模型写本地 HTML 时会不会去加载它，没有把握（推测）。
   - 用户可选的做法：
     - (a) 照现在三档；
     - (b) 三档，但「只要设计 skill」同时把 `artifact-capabilities` 设为只能手动调用。实测这样列表里只剩 `artifact-design` 和 `artifact-diagramming`，见 `tmp/2026-11-03-claude-runtime-settings/probe/run-design-no-capabilities/`；
     - (c) 退回两档。
   - (b) 不改协议，只多一条翻译规则。
6. **git 指令**：flag 层的 `includeGitInstructions: true` 盖过本机 user 层的 `false`。打开后多出三样：Bash 工具描述里的 git 一节、一条 git 署名提醒、首条消息里的 git 快照（git-on）。git 一节的内容随模型不同：
   - claude-opus-5-5 是简短的 `# Git`，共 5 条：不用 `-i`、用 `gh`、`@name` 会通知人、只在用户要求时提交或推送（在默认分支上先建分支）、署名；**没有 Git Safety Protocol**。
   - claude-sonnet-5 是完整的提交/PR 步骤加 Git Safety Protocol（`--model claude-sonnet-5` 跑 git-on，输出在 `tmp/2026-11-03-claude-runtime-settings/probe/run-sonnet/`）。
   - 设为 false 时两种都去掉。所以 PRD 第 1 节和 Agents 页「会一起去掉 Git 安全规则」的说法只对一部分模型准确，见总结「交给协调者」。
7. **同步 skill 与清单**：
   - `syncClaudeAiSkills: false` 经 `--settings` 传入，隐藏全部 14 个 `anthropic-skills:*`（built-in）；不写这个键时 14 个都在（ai-skills-on）。
   - 只跑关同步的 9 个用例，前后 `~/.claude/skills/synced`、`~/.claude/plugins/synced`、两个 `.trash` 的路径、大小、mtime 完全相同，验收标准 10 成立。
   - 开着同步的用例（baseline、ai-skills-on、inherited-baseline）会像终端里的 claude 一样跑一轮同步，改写 `synced/<账号>/` 里的 `.last-complete-round`、`manifest.json` 的时间，并清掉空的 `.staging`；skill 文件没有变化，`.trash` 也没有新增。
   - `skillOverrides` 按名字合并，`dataviz` 从列表里消失（manual-dataviz）。本机 user settings 已经隐藏了那 10 个，所以清单在这台机器上的实际作用只有 dataviz 这一项看得出来。
8. **自动打开浏览器**：二进制里只在有交互界面时才自动打开（`hasInteractiveUI`：交互会话、VS Code 或桌面版），SDK 会话不满足，不用加 `CLAUDE_CODE_ARTIFACT_AUTO_OPEN`。如果想多一层保险，可以在 `on` 这一档加 `CLAUDE_CODE_ARTIFACT_AUTO_OPEN=0`（值为 0/false/no/off 时跳过自动打开）。这一条是读二进制得出的，没有实测，因为探针不调用模型，不会真正发布。
9. **没测到的**：
   - 同步插件打开的方向：本机 user settings 已有 `syncClaudeAiPlugins: false`，`plugins/synced` 不存在，所以每个用例都是 0。
   - 清单里 10 个内置 skill 的隐藏：已被 user settings 隐藏，看不出差别。
   - Artifact 在真实回合里的表现：探针不调用模型。
- **旧 Dispatcher**：子设备 Orbit 的 Dispatcher 在 4426 后靠 auto_update 升级。它不在线时不影响本机开发；它在线时，留意升级后能重新连上（`kb/docs/multi-device.md`）。
- **`settings` 合并的顺序**：代理 env 必须在最后写，并有测试锁住，不能让运行方式的键盖掉代理，这是 `claude-safety.md` 的硬要求。
