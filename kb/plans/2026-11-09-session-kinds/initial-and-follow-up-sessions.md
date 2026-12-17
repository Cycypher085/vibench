---
created: 2026-11-09
tags:
  - sessions
  - agents
  - planning
  - design
  - follow-ups
  - prompts
  - web
  - server
---

# A · 初始会话与后续会话

总 plan：[Issue 先选初始会话，做完之后的会话各自开关](index.md)。概念（初始会话、后续会话、执行的配置、规划会话）的定义在总 plan 里，这里不重复。

## PRD

### 背景

见总 plan「背景」。这一期改 Issue 的开法和 Agents 区块，不包括「不用 plan mode 的规划」（B 期）。

### 目标

- 新建 Issue 时选初始会话（规划、设计、默认），并单独配置它的模型和开法。
- 执行有自己的配置，和初始会话无关。
- 后续会话（执行、Code Review、验收、合并）在一张列表里，各自开关、各自选 Agent。
- 规划、设计、执行三段提示词在提示词页可以改。
- 讨论或设计之后，可以用新建会话的「规划」模板接着规划。

### 功能与交互

设计稿：[`mockups/agents-section.dc.html`](mockups/agents-section.dc.html)，是 Design 画布 <https://claude.ai/artifact/QFztpXJHuVCwn4T4e9NrTH> 上「B2」那一张的源文件。它要在画布里才能运行，直接打开只能读标记。画布上另外三张（A、B、C）是第一轮的备选，没有采用。

#### Agents 区块的布局

- 新建 Issue、草稿和已启动 Issue 的设置页共用同一个 Agents 区块，分三组：初始会话、后续会话、运行方式（不变）。
- 「工作区」挪到 Agents 区块上面，因为后续会话里的「合并」跟着它走。
- 表单里原来单独的「以 plan mode 启动」开关去掉，挪进初始会话的配置卡片。

#### 初始会话

- 组标题「初始会话」，右边是去提示词页的链接（新标签页打开）。
- 三张卡片排成一行：
  - 规划：「先出 plan 再执行」
  - 设计：「出几版设计稿」
  - 默认：「原样交给 Agent」

  新 Issue 默认选「规划」。卡片上不另标「默认」字样，免得和「默认」这一类型混淆。卡片下面一句话说明选中的类型做什么：
  - 规划：Agent 先写 plan、不改代码；你在审阅页批注、发回，满意了点「执行」另开一条执行会话。
  - 设计：按描述出几版设计稿，交成产物给你挑，不改项目代码。
  - 默认：不加提示词和配置，把 Issue 的描述原样交给 Agent，由它自己决定怎么做：直接开发、先和你讨论都行。
- 卡片下面是一张配置卡片：
  - 标题「规划会话的配置」「设计会话的配置」「默认会话的配置」，下面一句「启动时按这里开第一条会话：用哪个模型、怎么开、首条消息发什么」。
  - **模型配置**：标签固定写「模型配置」，不随类型变。用的是现有的 Agent 选择组件（下拉框加「细选」）。默认值和现在新 Issue 执行行的规则相同：最近用过的 preset；它在这台设备上用不了或没有时，是 Claude Code · claude-opus-5-5 · xhigh（模型没有 xhigh 时取它最高的一档）。
  - **规划**：「plan mode」开关，开着，这一期不能关（关掉要等 B 期）。说明写：Agent 自己的 plan mode，交出 plan 后等你审阅。Claude Code 和 Codex 都能用；所选 Agent 在设备上不支持 plan mode 时，照现在的规则标出原因，不能启动。
  - **设计**：用 Claude 时有「设计 skill」开关，新 Issue 默认开。说明写：开了这条会话带上 artifact-design、artifact-diagramming，发描述原文；关了用「设计」提示词。用 Codex 时没有这个开关，写一句「Codex 没有设计 skill，用「设计」提示词」。
  - **首条消息**一行：写明这条会话第一条消息发什么——「描述原文，以 plan mode 启动」「描述原文；这条会话带上设计 skill」「按「设计」提示词生成，描述原样代入」或「描述原文」。用到提示词时带一个提示词链接，在新标签页打开。
- 切换类型时，plan mode 和设计 skill 各自保留自己的值，切回来不变。
- **已启动的 Issue**：选中的那张卡片照常显示，另外两张变灰、不能选；配置卡片的说明改成「第一条会话已按这里开出，启动后不能再改」，模型配置只读，显示当时的配置和开法（如「Claude Code · claude-opus-5-5 · xhigh · plan mode」）。

#### 三种初始会话发什么

| 初始会话 | 第一条消息 | 怎么开 |
|---|---|---|
| 规划 | 描述原文 | 以 plan mode 启动，交出 plan 后进审阅页 |
| 设计，开设计 skill | 描述原文 | 这条会话的 Claude 运行方式里，Artifact 是「只要设计 skill」；Issue 或账号已经是「全开」时保持全开 |
| 设计，关设计 skill 或 Codex | 「设计」提示词生成，描述原样代入 | Claude 运行方式照 Issue 的设置 |
| 默认 | 描述原文 | 和现在不开 plan mode 一样 |

- 设计 skill 只影响这一条设计会话。之后执行、新建、接力的会话照 Issue 的 Claude 运行方式。
- 描述里的附件照旧：占位符换成附件在设备上的路径，没引用的附件列在末尾。描述代入提示词时也一样。
- 用提示词生成的第一条消息，时间线和回合卡上写「按设计提示词生成的消息」，不显示成你写的话。
- 第一条会话的名字：`planning`、`design`、`default`。已有会话的名字不改。
- Issue 表单里的「预览」显示实际要发的第一条消息：用提示词时是渲染后的全文。
- 失败重试照旧发同一条第一条消息、用同一份配置。

#### 后续会话

- 组标题「后续会话」，下面一句：执行在你审阅 plan 后点「执行」时开；Code Review、验收在 Reporter 回报开发完成后开，都勾上时先 Code Review；合并在你点 Merge 时开。勾上才开，勾上后可以换 Agent。
- 四行在一张卡片里，从上到下：执行、Code Review、验收、合并。**不编号**，不暗示必然的先后。
- 每一行：左边勾选框；名字；名字下面一行摘要。勾上时摘要写现在用的配置，跟随时写「跟随提示词页 · 当前实际的配置」；右边一个「改」按钮，点了展开 Agent 选择组件，按钮变成「收起」。没勾的行不显示「改」，摘要写不开会怎样。
- **执行**：勾选框固定勾上、不能改，名字旁标「有 plan 时由你开始」。行下说明：用「执行」提示词开一条会话实施 plan，和初始会话用的模型无关。
- **Code Review**：默认不勾。没勾时写「不开。勾上后做完先审查改动，交一份报告」。
- **验收**：默认勾上，勾选框代替原来「自动 / 不验收」的下拉，意思不变。没勾时写「不验收。开发完成后等你自己看」。这一轮已经验收过时直接显示结论、不重复验收，照旧。
- **合并**：勾选框跟随工作区（To Merge 已定的规则不变），名字旁标「跟随工作区」；主工作区时整行变灰，写「主分支的 Issue 不用合并」。
- 卡片下一句：验收这一轮已经验收过时不重复；合并在验收通过后进 To Merge，点 Merge 才开始，合并成功后 Issue 自动完成。
- 设备上用不了的配置照旧标出原因；新建 Issue 和草稿不能启动，表单底部写「不能启动：执行：<原因>」之类；已启动 Issue 的设置页照样能保存。开着的行才检查，执行一行总是检查。

#### 执行的配置

- 执行一行默认「跟随提示词页」：用提示词页「执行」上选的默认 Agent；那里没选时用内置默认 Claude Code · claude-opus-5-5 · xhigh（模型没有 xhigh 时取它最高的一档）。
- 执行 plan 的弹层默认取执行一行的配置，弹层里还能改，只影响这一次。
- 新建会话的空白、返工和自建模板，默认也取执行一行的配置。
- Code Review、验收、合并的「与执行相同」照旧指执行这一行。
- 已启动 Issue 的设置页可以改执行一行，只影响之后开的执行会话和新建会话。

#### 提示词页

- 新增三个提示词：「规划」「设计」「执行」。
  - **规划**：B 期才会用到（关掉 plan mode 的规划会话的第一条消息），这一期可以先改，页面上说明「plan mode 关闭时使用」。
  - **设计**：设计会话关掉设计 skill（或用 Codex）时的第一条消息。
  - **执行**：执行 plan 的会话的第一条消息。默认内容就是现在执行 plan 发的原话：`Implement the following plan:`、plan 原文，以及指向规划会话记录的那一句（在另一台设备上执行时没有这一句）。
- 规划和设计必须带 Issue 描述的变量，少了不能保存，页面先拦：没有它，第一条会话就看不到描述。执行必须带 plan 原文的变量。
- 列表分组改成：
  - 初始会话：规划、设计
  - 后续会话：执行、Code Review、验收、合并
  - 新建会话：返工
  - 每条会话都带：会话说明
  - Reporter：Reporter
- 「执行」的页面上可以选默认 Agent，和 Code Review、验收、合并一样；没选时写明「内置默认：Claude Code · claude-opus-5-5 · xhigh」。列表里执行这一行写着默认 Agent。
- 预览：规划、设计选了 Issue 时按它的描述渲染；执行选了有 plan 的 Issue 时按最新一版 plan 渲染；不选是示例值。
- 执行 plan 的第一条消息改由「执行」提示词生成，时间线上写「按执行提示词生成的消息」。你没改过提示词时，Agent 收到的内容和现在一字不差。
- 会话模板列表多一个内置模板「规划」，规则同其他内置模板：只能在「规划」提示词页改，不能删。

#### 新建会话的「规划」模板

- 新建会话弹层的模板下拉多一项内置的「规划」。
- 选了它：会话名 `planning`，plan mode 开着，Agent 预填 Issue 初始会话的配置（不是执行的配置），弹层里还能改。
- 草稿留空，占位提示写「写要规划什么，比如：按 #1 会话的讨论结论写 plan」。发出的是框里最后留下的文字，原样发，不带代发标记。
- 这一期 plan mode 开关在「规划」模板下固定开着；B 期起可以关，关了草稿填上「规划」提示词渲染的内容。
- 开出来的会话是规划会话：交出 plan 后进审阅页，审阅、执行和初始会话的规划一样。
- 新建会话弹层里原有的 plan mode 开关（空白模板）照旧。

#### Issue 上怎么显示

- Issue 信息、Workbench 卡片里原来写 plan mode 的地方，改写初始会话：「规划 · plan mode」「设计 · 设计 skill」「设计」「默认」。
- 草稿的动态里，改了初始会话类型、plan mode、设计 skill，照旧记进「改了 Issue」。
- 会话配置区照会话的快照显示，开设计 skill 的设计会话写明带了设计 skill（Artifact 一项照快照显示）。

#### 已有的 Issue

- 升级后，开着 plan mode 的 Issue 变成「规划」，没开的变成「默认」。
- 初始会话和执行一行都取原来「执行」的配置。执行一行存成这个具体的值，不跟随提示词页，所以执行 plan、新建会话用的模型都不变。
- 已经开出的会话不变：名字仍是 `planning` / `execution`，快照不补。
- 草稿也一样迁移，启动后照新规则运行。

### 不做的事

- 不用 plan mode 的规划：B 期。
- Codex 没有设计 skill。
- 初始会话启动后不能改类型、模型和开法。
- 提示词页不给规划、设计设默认 Agent。
- 新建会话的设计模板，见 [新建会话的「设计」模板](../2026-11-10-new-session-design-template.md)。
- 不改合并、Code Review、验收的触发规则，只改它们在表单里的样子。

### 验收标准

- [x] 新建 Issue：工作区在 Agents 上面；初始会话三张卡片一行，默认选中「规划」，卡片上没有「默认」字样；配置卡片标题是「规划会话的配置」，模型那一行叫「模型配置」，plan mode 开着。
- [x] 切到「设计」：标题变「设计会话的配置」；用 Claude 有设计 skill 开关、默认开；换成 Codex 时开关消失，写明用「设计」提示词；首条消息一行跟着变。
- [x] 切到「默认」：没有任何开关，首条消息一行写「描述原文」。
- [x] 来回切换类型，plan mode 和设计 skill 的值保留。
- [x] 后续会话四行不编号：执行固定勾上，Code Review 不勾，验收勾上，合并跟着工作区；勾上的行点「改」能展开 Agent 选择组件。
- [x] 执行一行默认写「跟随提示词页 · Claude Code · claude-opus-5-5 · xhigh」；在提示词页给「执行」选了默认 Agent 后，这一行跟着变；改初始会话的模型不影响它。
- [x] 执行一行的 Agent 在设备上用不了时，表单底部写「不能启动：执行：…」。
- [x] 规划 Issue 启动：第一条会话名 `planning`，以 plan mode 运行，发描述原文；审阅后执行，执行会话用执行一行的配置，第一条消息在时间线上写「按执行提示词生成的消息」，没改提示词时内容与升级前相同。
- [x] 设计 Issue 开设计 skill 启动：第一条会话名 `design`，发描述原文，会话配置区显示 Artifact「只要设计 skill」；Issue 运行方式是全开时显示全开。之后新建的会话按 Issue 的运行方式。
- [x] 设计 Issue 关设计 skill 启动：第一条消息是「设计」提示词渲染的全文，描述原样在里面，时间线写「按设计提示词生成的消息」；描述里的附件换成了路径。
- [x] 默认 Issue 启动：第一条会话名 `default`，第一条消息就是描述原文。
- [x] 已启动 Issue 的设置页：初始会话只读；执行和后续会话能改并保存。
- [x] 提示词页按新分组列出；规划、设计删掉描述变量后不能保存；执行删掉 plan 变量后不能保存；执行的页面能选默认 Agent。
- [x] 改了「执行」提示词后，之后执行 plan 的第一条消息用新内容。
- [x] 新建会话选「规划」模板：名字 `planning`，plan mode 开且不能关，Agent 是初始会话的配置，草稿是空的；发出后交的 plan 能审阅、执行。
- [x] Issue 信息和卡片上显示初始会话类型（「规划 · plan mode」等）。
- [x] 升级前开着 plan mode 的 Issue 显示「规划」，没开的显示「默认」；执行 plan、新建会话用的模型和升级前一样。

## Tech Design

### 现状

**Issue 与会话的数据**（`apps/server/src/db/schema.ts`）
- `issues`：
  - `agent` / `model` / `effort` 是「执行」一行，也就是现在的 Issue 执行配置；`planMode` 是表单的 plan mode 开关。
  - Code Review、验收、合并的自选配置是 `review*` / `acceptance*` / `merge*`，可空，空表示跟随提示词页；开关是 `autoReview`、`acceptanceMode`。
  - `claudeRuntimeOverride` 是 Issue 对 Claude 运行方式的覆盖。
- `sessions`：有 `source`、`name`、`planMode`、`prompt`、`claudeRuntime`。
  - 首条消息的 `origin` 不在会话行上，存在第一条 `user_message` 条目里：`domain/sessions/writes.ts` 的 `messageData` 写入，`launch.ts` 的 `firstMessageOrigin` 读回。
  - `SESSION_SOURCES` 只是 TS 枚举，加值不用迁移。
- `follow_up_agent_settings`：提示词页的默认 Agent，主键 `(userId, kind)`，`kind` 是 `review | acceptance | merge`。

**校验与可改字段**
- 表单的请求体由 `http/schemas.ts` 的 `issueFields`、`createIssueBody`、`updateIssueBody` 校验，`createIssueBody` 给 `planMode` 默认 false。
- 已启动的 Issue 只能改 `domain/issues.ts` 的 `STARTED_FIELDS` 里的字段：`agent` / `model` / `effort`、各后续会话的开关与配置、`extraRequirements`、`claudeRuntimeOverride`。
- plan mode 与 Agent 能力的检查只在开会话时做：`domain/agent-selection.ts` 的 `resolveSelection(…, planMode)`，不支持时报 `capability_unavailable`。

**第一条会话**（`domain/sessions/launch.ts` 的 `prepareStart`）
- 新开时 `prompt = composePrompt({ description, attachments })`（`domain/prompt.ts`），重试沿用旧行。
- `name` 按 `issue.planMode` 取 `planning` 或 `execution`，`source` 是 `'start'`，Agent 取 `issue.agent/model/effort`。
- `claudeRuntime = newSessionClaudeRuntime(tx, userId, issue.claudeRuntimeOverride, agent)`（`domain/claude-runtime.ts`），首条消息没有 `origin`。
- 两个预览接口：`GET /api/issues/:id/preview`（`IssueService.preview`）和 `POST /api/issues/preview`（`previewBody { description }`）都只拼描述。

**执行 plan**（`domain/sessions/service.ts`）
- 调用链是 `executeSelected` → `carryOut` → `prepareExecution` → `prepareAppend`。
- Server 端的默认 Agent 是 `executionSelection(planning, override)`，也就是**规划会话的快照**。
- Web 的 `ExecutePlanDialog` 先用 `defaultSessionSelection(issue)`（`apps/web/src/lib/new-session.ts`）取 Issue 的 `agent/model/effort`，总是把选择显式发过去，所以实际生效的是 Issue 的执行配置。
- 首条消息是 `plan-review.ts` 的 `composeExecutionPrompt(plan, transcriptPath)`，和终端逐字相同：`EXECUTE_PREFIX`、plan 原文；同一台设备时再加 `\n\n` + `TRANSCRIPT_SENTENCE` + 路径。没有 `origin`。

**后续会话的默认 Agent**（`domain/follow-ups.ts` 的 `followUpSelection`）
- 取值顺序：Issue 自选的 `${kind}*` → 提示词页的 `follow_up_agent_settings` → `executionSelection(issue, {})`，也就是 Issue 的执行配置。
- 提示词页的接口是 `GET/PUT /api/follow-up-agent-settings`，类型在 `packages/http/src/follow-ups.ts`（`AgentDefaultKind = FollowUpKind | 'merge'`）。

**提示词**（`domain/prompts.ts`）
- 每个提示词是 `DEFAULTS` 里的一项（`PromptDefault`：title、purpose、content、variables、sample、issueValues），key 在 `packages/http/src/prompts.ts` 的 `PromptKey`。
- `renderPrompt` 单遍替换，描述里用户写的 `{{…}}` 不会被二次替换；`checkPrompt` 只拦空白和不认识的变量。
- 内置会话模板是 `domain/session-templates.ts` 的 `BUILTIN_IDS = ['rework','acceptance','review']`：返工用 `templateValues`；验收、Code Review 用主会话渲染，并带 `followUpSelection` 算出的 selection。
- 新建会话走 `createSessionBody`（`schemas.ts`）→ `SessionService.createSelected`：`source = kind ?? 'manual'`，`planMode` 来自请求，`kind` 和 `planMode: true` 不能同时出现。

**Web**
- Agents 区块是 `apps/web/src/features/issue/SessionAgents.tsx`：执行行、`FollowUpRow`（Code Review 有勾选框，验收是「验收档位」下拉）、`MergeRow`、`ClaudeRuntimeGroup`，启动检查在 `sessionAgentsProblem`。
- 表单值是 `apps/web/src/lib/follow-ups.ts` 的 `FollowUpForm`；`followCurrent`、`rowsToCheck`、`followUpRequestBody` 负责跟随值、检查和请求体。
- `features/issue-form/IssueForm.tsx`：
  - 字段顺序是 设备 → `SessionAgents` → 工作区 → plan mode 的 `LatchButton` → 依赖 → `PromptPreview`（「发给 Agent 的内容」，调 `POST /api/issues/preview`）。
  - 已启动的设置页是同文件的 `StartedSettings`，不传 `planMode`，只发执行配置、后续会话和覆盖。
  - 草稿暂存的 zod 在 `lib/form-dock.ts`（`input.planMode` 带 `.catch(false)`）。
- 显示 plan mode 的地方：`features/workbench/IssueMeta.tsx`（工作区一行后接「plan mode 开/关」）、`IssueCard.tsx` 的 `NotStarted`、`lib/activities.ts` 的 `editLabels.planMode`。
- 提示词页：
  - 分组是 `lib/prompts.ts` 的 `PROMPT_GROUPS`；
  - 默认 Agent 是 `features/prompts/FollowUpAgentSettings.tsx`（`AGENT_DEFAULT_KINDS = ['review','acceptance','merge']`，跟随项写「与执行相同」）；
  - 列表行在 `pages/PromptsPage.tsx`。
- 新建会话：
  - `features/session/NewSessionDialog.tsx` 的 `useTemplateChoice` 渲染模板，plan mode 开关在 `form.kind` 存在时禁用；
  - 请求体是 `lib/new-session.ts` 的 `newSessionRequest`；
  - 空白、返工、自建模板默认用 `defaultSessionSelection(issue)`。
- 时间线的代发消息文字在 `features/timeline/entries.tsx` 的 `SERVER_MESSAGE`（缺 `review`），回合卡和动态在 `lib/activities.ts` 的 `messageOriginNote`。
- 故事：Agents 区块的状态都在 `pages/IssueFormPage.stories.tsx`（`SessionAgents*`、`Started*`、`Runtime*`）；另有 `NewSessionDialog.stories.tsx`、`ExecutePlanDialog.stories.tsx`、`IssueColumn.stories.tsx`、`Sidebar.stories.tsx`。

### 方案

- Issue 上保留 `agent/model/effort`，但它的含义改成**初始会话的配置**。
- 另加几列：`initialKind`（`planning | design | default`）、`designSkills`，以及**执行的配置** `execute*`。`execute*` 可空，空表示跟随提示词页，和 Code Review、验收、合并同一个套路。
- 会话加一列 `purpose`，记它是开来规划、设计还是默认工作的。`source` 照旧：第一条仍是 `start`。
- 新增 `planning`、`design`、`execute` 三个提示词：
  - 设计（关 skill 或 Codex）和执行的首条消息由提示词渲染，分别带 `origin: 'design'` / `'execute'`；
  - 规划提示词先建好，B 期才用来发消息。
- 开设计 skill 的设计会话，在合成的 Claude 运行方式快照上把 `artifact` 提到 `design_skills`（已是 `on` 不动）。
- 提示词页的默认 Agent 加 `execute` 一种，取值顺序变成：
  - 执行：自选 → 提示词页 → 内置默认；
  - Code Review、验收、合并：自选 → 提示词页 → 执行的结果。
- 新建会话加内置模板「规划」。

关键决策：

| 决策 | 理由 | 否决的备选 |
|---|---|---|
| 现有 `agent/model/effort` 当作初始会话的配置，执行另加可空的 `executeAgent/executeModel/executeEffort` | `prepareStart`、设备选择（`useDeviceChoices` 按 agent 过滤设备）都已用这三列开第一条会话；执行要能表达「跟随提示词页」，必须可空，和 `review*`/`acceptance*`/`merge*` 同构，`followUpSelection` 直接多一种 kind | 新增 `initial*` 三列、把现有三列留给执行：三列是 notNull，表达不了跟随；开第一条会话、设备选择、编辑记录都要改指向 |
| 会话加 `purpose: 'planning' \| 'design' \| 'default' \| null`，`source` 不变 | `start` 承载「第一条会话、重试沿用」和「一轮从 start/execute/manual 开始」（`report-decision.ts` 的 `roundOf`）等规则，换掉要改一串判断；B 期的 Reporter 交 plan 要认「不用 plan mode 的规划会话」，规则只能看结构化字段，不能看 name | 新增 source `planning`/`design`/`default`：所有看 `start` 的地方都要扩；按 name 判断：违反「规则看 source，不看 name」 |
| 设计 / 执行的首条消息由提示词渲染，带新 origin；规划、设计必须含 `{{issueDescription}}`，执行必须含 `{{plan}}` | 和验收、合并同一个做法，时间线能区分代发；必填变量防止用户改提示词时把描述或 plan 弄丢 | 把提示词放进系统说明、首条消息仍是描述：设计会话里「不改代码」会一直压着，之后让它动手会打架 |
| 执行提示词默认 `Implement the following plan:\n\n{{plan}}{{planTranscriptNote}}`，`planTranscriptNote` 的值是 `\n\n` + `TRANSCRIPT_SENTENCE` + 路径，或空 | 提示词没有条件段；把前导空行放进变量值里，默认渲染才能和 `composeExecutionPrompt` 逐字相同（有路径、无路径两种） | 只给 `{{planTranscript}}` 路径、句子写在模板里：没有路径时会留下半句话 |
| 设计 skill 只改这一条会话的快照：`artifact = runtime.artifact === 'on' ? 'on' : 'design_skills'` | 用户要求全开不降；只影响设计会话，之后的会话照 Issue 覆盖重新合成（`prepareAppend` 本来就重新合成） | 写进 Issue 的 `claudeRuntimeOverride`：之后所有会话都带上 |
| 执行的内置默认 Claude Code · `claude-opus-5-5` · xhigh，开会话时按设备目录调整：模型没有 xhigh 取最高档，没有 effort 取 null | 和 Web `lib/agent-picker.ts` 的 `newIssueEffort` 同一条规则，Issue 表单显示的「当前」与 Server 实际用的一致 | 最近用过的 preset：用户已否决（会随别处的使用变） |
| 已启动 Issue 不能再改 `agent/model/effort`，改为能改 `execute*` | 初始会话启动后只读；之后执行、新建的默认都看执行一行 | 继续可改：改了没有任何效果，只会误导 |
| 新建会话的「规划」是内置模板 `planning`，渲染结果多带 `purpose: 'planning'`、`planMode: true`，selection 取 Issue 的 `agent/model/effort` | 复用模板的「按 Issue 起草、可再改」机制；A 期 Web 用空草稿，B 期 plan mode 关时换成渲染文字 | 新加一种 `kind`：`kind` 决定 source，规划会话不需要新 source |

### 数据变动

迁移 `apps/server/drizzle/<时间戳>_session_kinds/`，按 `apps/server/AGENTS.md`「迁移」在 tmp 里生成、对着 dev 数据库的副本演练：

- `issues` 加：
  - `initial_kind text NOT NULL DEFAULT 'default'`；
  - `design_skills integer NOT NULL DEFAULT 1`；
  - `execute_agent text`、`execute_model text`、`execute_effort text`。
- 数据：
  - `UPDATE issues SET initial_kind = 'planning' WHERE plan_mode = 1`；
  - `UPDATE issues SET execute_agent = agent, execute_model = model, execute_effort = effort`（已有 Issue 的执行一行存成具体值，行为不变）。
- `sessions` 加 `purpose text`，旧行保持 null（历史未知值不补造）。
- `follow_up_agent_settings.kind` 的 TS 枚举加 `execute`。列是无 CHECK 的 text，不用改表。
- 新建 Issue 的默认值由 `createIssueBody` 给：`initialKind: 'planning'`、`planMode: true`、`designSkills: true`、`execute*: null`。数据库默认值只服务迁移。

`packages/http`：
- `issues.ts`：`Issue`、`IssueInput` 加 `initialKind`、`designSkills`、`executeAgent/Model/Effort`。新类型 `InitialKind`。
- `sessions.ts`：
  - `Session` 加 `purpose`；
  - `CreateSessionInput` 加 `purpose?: 'planning'`；
  - `MessageOrigin` 加 `'planning' | 'design' | 'execute'`（`planning` 给 B 期用，这一期先声明）。
- `follow-ups.ts`：`AgentDefaultKind` 加 `'execute'`，`FollowUpAgentSettings` 加 `execute`。
- `prompts.ts`：`PromptKey` 加 `'planning' | 'design' | 'execute'`。
- 会话模板的渲染结果加 `purpose?`、`planMode?`。
- 预览请求加可选的 `initialKind`、`designSkills`、`agent`、`title`、`extraRequirements`、`issueId`。

`API_VERSION` 22 → 23：
- `packages/connection/src/version.ts`；
- `apps/server/src/http/api-contract.ts` 的 `API_ROUTES`、`API_CHECKING_TEMPLATES`（内置模板加 `planning`），并新增一段 `API_SESSION_KINDS` 说明这些字段；
- 在根目录运行 `pnpm api:contract --record --base HEAD`。

### 逻辑变动

**Server**
- `db/schema.ts`：上面的列；`INITIAL_KINDS`、`SESSION_PURPOSES` 枚举，注释指回 glossary。
- `http/schemas.ts`：
  - `issueFields` 加 `initialKind`、`designSkills`、`executeAgent/Model/Effort`（同 `followUpSettings` 的形状）。
  - refine：`initialKind === 'planning'` 时 `planMode` 必须为 true（这一期；B 期去掉）。
  - `createSessionBody` 加 `purpose: z.literal('planning').optional()`，refine：`purpose` 与 `kind` 不能同时出现；`purpose === 'planning'` 时 `planMode` 必须为 true（这一期）。
  - `saveFollowUpAgentSettingsBody` 的 kind 加 `execute`；`previewBody` 加上面的可选字段。
- `domain/issues.ts`：
  - `createDraft`、`update` 存新字段；
  - `execute*` 照 review 的循环处理：换 Agent 必须带模型，换模型清 effort；
  - `STARTED_FIELDS` 去掉 `agent/model/effort`，加 `executeAgent/Model/Effort`；
  - `edited` 活动记 `initialKind`、`designSkills`（`planMode` 照旧），`execute*` 不记（和其他后续会话设置一样）。
- `domain/follow-ups.ts`：`followUpSelection` 按 kind 分两条：
  - `execute`：自选 → 提示词页 → `BUILT_IN_EXECUTION`（新常量，`{ agent: 'claude', model: 'claude-opus-5-5', effort: 'xhigh' }`）；
  - 其余：自选 → 提示词页 → `followUpSelection(…, 'execute')`。

  `executionSelection` 的合并基准随之从 `issue` 换成上面的结果。
- `domain/agent-selection.ts`：
  - 加 `builtInEffort(entry, model)`：xhigh、最高档或 null。开执行会话时，取到的是内置默认才用它调整 effort。
  - `resolveSelection` 不变。
- `domain/follow-up-agent-settings.ts`：`get` 多返回 `execute`。
- `domain/prompts.ts`：
  - `DEFAULTS` 加 `planning`、`design`、`execute`。
    - 规划和设计用 `TEMPLATE_VARIABLES`，初始会话渲染时主会话相关的值为空。
    - 执行的变量：`plan`、`planTranscriptNote`、`planTranscript`、`issueId`、`issueNumber`、`issueTitle`。
    - 默认内容见下。
  - 加 `REQUIRED_VARIABLES = { planning: ['issueDescription'], design: ['issueDescription'], execute: ['plan'] }`。`checkPrompt` 多一个参数，缺了报 400 `invalid_request`，文字「提示词里必须有 {{issueDescription}}」。
  - 加 `designPrompt(tx, userId, issue, description)` 和 `executePrompt(tx, userId, issue, version, transcriptPath)`，按账号保存的内容渲染。
  - `reporterValues` 的 `sessionKind` 按 `purpose` 多出 `planning session`、`design session`。
- 三个默认提示词的内容，英文，和其他默认提示词同一风格：
  - `design`：说明这是设计会话；按 Issue 出 2–3 版可对比的设计稿（HTML 或图片），放在工作目录的 `tmp/` 下，不改项目代码和配置；写完结束回合，回复里列出文件和各版的差别；后面接 `{{issueDescription}}`、`{{extraRequirements}}`。
  - `planning`：说明这是规划会话；读代码、弄清需求，不改项目代码；plan 写成工作目录里的一个 Markdown 文件（有约定照约定，否则 `tmp/`）；写完结束回合，回复里写文件路径；后面接 `{{issueDescription}}`、`{{extraRequirements}}`。
  - `execute`：`Implement the following plan:\n\n{{plan}}{{planTranscriptNote}}`。
- `domain/session-templates.ts`：
  - `BUILTIN_IDS` 加 `planning`，排在 `rework` 前；
  - `render('planning')` 返回 `{ name: 'planning', text: <规划提示词按 templateValues 渲染>, purpose: 'planning', planMode: true, selection: { agent, model, effort } of issue }`。
- `domain/sessions/launch.ts`：
  - `prepareStart` 按 `issue.initialKind` 定：
    - name：`planning` / `design` / `default`；
    - `purpose` 同 `initialKind`；
    - `planMode`：规划为 `issue.planMode`，其余为 false；
    - 首条消息：先 `composePrompt` 拼好描述（附件规则照旧），设计且（Codex 或 `!designSkills`）时，用 `designPrompt` 代入 `issueDescription`，并带 `origin: 'design'`；其余直接用拼好的描述；
    - Claude 运行方式：设计、`designSkills`、Claude 三者都满足时，把合成好的快照的 `artifact` 提到 `design_skills`（`on` 不动），新函数 `withDesignSkills(runtime)` 放在 `domain/claude-runtime.ts`。
    - 重试照旧沿用旧行的一切。
  - `prepareExecution`：首条消息改用 `executePrompt`，带 `origin: 'execute'`。
  - `Append` 加 `purpose`，`prepareAppend` 写入会话行。
- `domain/sessions/service.ts`：
  - `executeSelected` 的默认 selection 从 `executionSelection(planning, override)` 改成 `executionSelection(followUpSelection(tx, userId, issue, 'execute'), override)`，取到内置默认时用 `builtInEffort` 调 effort；
  - `createSelected` 把 `input.purpose` 带进 `Append`；
  - `startSelectedIssue` 的 plan mode 检查改为只在 `initialKind === 'planning' && planMode` 时传 true。
- `domain/issues.ts` 的 `preview` 和 `POST /api/issues/preview`：按 `initialKind`、`designSkills`、`agent` 决定是描述原文还是设计提示词渲染。有 `issueId` 时用 `templateValues`，再盖上请求里的 title、描述、额外验收要求；没有时只填请求里有的，其余为空。返回值加 `origin?`，Web 据此写「按设计提示词生成」。
- `domain/session-note.ts`：不变（plan mode 的提醒照旧只看 `planMode`）。

**Web**
- `lib/follow-ups.ts`：
  - `FollowUpForm` 加 `execute: { own }`；
  - `FOLLOW_UP_ROWS` 依次为 执行、Code Review、验收、合并，显示名进 `FOLLOW_UP_NAMES`；
  - `followCurrent` 支持 `execute`（提示词页 → 内置默认，内置默认用 `newIssueEffort` 按目录取 effort），其余 kind 的回退从「执行行」改成 `followCurrent('execute')` 的结果；
  - `rowsToCheck` 总是检查执行；`followUpRequestBody` 发 `execute*`；
  - 新函数 `executeSelection(issue, defaults, entries)` 给弹层用。
- 新的 `features/issue/InitialSession.tsx`：
  - 三张卡片是 `role="radiogroup"`，每张是 `role="radio"` 的 button；
  - 下面是类型说明，再下面是配置卡片：标题「<类型>会话的配置」、说明、`AgentPicker label="模型配置"`、plan mode / 设计 skill 的 `LatchButton`、Codex 的说明、首条消息一行和提示词链接；
  - 已启动时只读。说法集中在 `lib/initial-session.ts`：类型、短句、说明、首条消息文字、显示名「规划 · plan mode」等。
- `features/issue/SessionAgents.tsx`：
  - 拆成「初始会话」（`InitialSession`）、「后续会话」（新 `FollowUpList`：四行、无编号、勾选框 + 名字 + 摘要 + 「改 / 收起」展开 `AgentPicker`）、「运行方式」（不变）；
  - 验收行的下拉换成勾选框；合并行沿用 `worktree` 的规则；
  - `sessionAgentsProblem` 加执行行，plan mode 只对初始会话的规划检查。
- `features/issue-form/IssueForm.tsx`：
  - 工作区挪到 Agents 前面；删掉 plan mode 的 `LatchButton`；
  - `input` 加 `initialKind`、`designSkills`，`EMPTY` 的默认是规划、plan mode 开、设计 skill 开；
  - `StartedSettings` 不再发 `agent/model/effort`，改发 `execute*`，把 Issue 的初始会话传给 `InitialSession` 只读显示；
  - `PromptPreview` 带上 `initialKind`、`designSkills`、`agent`、`title`、`extraRequirements`、`issueId`。
- `lib/form-dock.ts`：zod 加 `initialKind`（`.catch('planning')`）、`designSkills`（`.catch(true)`）和 `followUps.execute`，旧草稿照常读。
- `lib/new-session.ts`：`defaultSessionSelection` 改成执行的配置（`executeSelection`）。`ExecutePlanDialog`、`NewSessionDialog` 读 `useFollowUpAgentSettings()`，读到之前选择组件显示读取中。
- `features/session/NewSessionDialog.tsx`：
  - 模板「规划」：用渲染结果里的 selection、name `planning`，草稿置空并给占位提示；
  - plan mode 开关在这个模板下固定开、不能关；
  - `newSessionRequest` 带 `purpose: 'planning'`；`keptForm` 接受 `purpose`。
- `features/prompts/FollowUpAgentSettings.tsx`：`AGENT_DEFAULT_KINDS` 加 `execute`，跟随项写「内置默认」，「当前」写 Claude Code · claude-opus-5-5 · xhigh；`pages/PromptsPage.tsx` 的行写默认 Agent。
- `lib/prompts.ts`：
  - `PROMPT_GROUPS` 按 PRD 的五组；
  - 校验加必填变量，和 Server 同一套说法；
  - `promptAudience` 加三项：规划「plan mode 关闭时规划会话的第一条消息」，设计「设计会话不带设计 skill 时的第一条消息」，执行「执行 plan 的会话的第一条消息」。
- 显示：
  - `features/workbench/IssueMeta.tsx` 去掉工作区后的「plan mode 开/关」，加一行「初始会话：规划 · plan mode」；`FollowUpFact` 加执行；
  - `IssueCard.tsx` 的 `NotStarted` 换成初始会话的显示名；
  - `lib/activities.ts` 的 `editLabels` 加「初始会话」「设计 skill」，`messageOriginNote` 加 `design`「按设计提示词生成的消息」、`execute`「按执行提示词生成的消息」、`planning`「按规划提示词生成的消息」；
  - `features/timeline/entries.tsx` 的 `SERVER_MESSAGE` 加这三项，顺手补上缺的 `review`（`kb/next-up.md` 里那一条随之删掉）。
- 故事的假 Server（`src/storybook/fake-server/`）：
  - `prompts.ts` 加三个提示词；`session-templates.ts` 加规划模板；`follow-up-agents.ts` 加 `execute`；
  - `sessions.ts` 开第一条会话按类型取名；`new-session.ts` 接受 `purpose`；
  - `src/storybook/fixtures.ts` 的 Issue 加新字段。

**e2e**：`apps/e2e/src/api.ts`、`types.ts` 建 Issue 时把 `planMode` 换成 `initialKind` + `planMode`。用到 plan mode 的场景（`m1`、`codex` 等）改成 `initialKind: 'planning'`，不开 plan mode 的改成 `default`。`session-note.ts` 的期望照新会话名更新。

### 实施步骤

- [x] 1. `packages/http`、`packages/connection`：类型、`API_VERSION` 23、合约指纹（单独提交，说明原因）。
- [x] 2. Server 迁移和 schema，迁移测试覆盖已有 Issue 的 `initial_kind`、`execute_*` 回填。
- [x] 3. Server 提示词：三个默认值、必填变量、规划模板；`prompts.test.ts`、`session-templates.test.ts` 先写行为测试。
- [x] 4. Server 取值顺序：`followUpSelection` 的 execute 与回退、内置默认的 effort 调整、Issue 的创建 / 修改 / 已启动可改字段。
- [x] 5. Server 开会话：`prepareStart` 三种类型、设计 skill 快照、预览；执行 plan 用执行配置和执行提示词；新建会话的 `purpose`。
- [x] 6. Web 逻辑：`lib/follow-ups.ts`、`lib/initial-session.ts`、`lib/prompts.ts`、`lib/activities.ts`、`lib/new-session.ts`、`lib/form-dock.ts`，配逻辑测试；假 Server。
- [x] 7. Web 表单：`InitialSession`、`FollowUpList`、`IssueForm`、`StartedSettings`，故事和断言。
- [x] 8. Web 其他：提示词页分组与执行的默认 Agent、新建会话的规划模板、执行 plan 弹层的默认、Issue 信息与卡片、时间线文字，故事和断言。
- [x] 9. e2e 适配；文档（见总 plan「各期要更新的文档」）。
- [x] 10. 收尾：改到的包各跑一次 `pnpm test`，根目录 `pnpm typecheck`；按下面的走查对着真实 claude 走一遍。

### 测试与验证

行为测试（Server，`apps/server/test/`）：

| 验收标准 | 测试 |
|---|---|
| 新 Issue 默认规划、plan mode 开、设计 skill 开，执行跟随 | `issues.test.ts`：不带新字段建 Issue，读回默认；`initialKind: 'planning'` + `planMode: false` 在这一期是 400 |
| 已启动只读初始会话、可改执行 | `issues.test.ts`：已启动 PATCH `agent` 是 409 `issue_not_editable`，PATCH `executeModel` 成功 |
| 执行取值顺序 | `follow-up-settings.test.ts`：自选 > 提示词页 > 内置默认；Code Review 跟随时落到执行的结果；改 `agent/model` 不影响执行 |
| 规划启动 | `session-flow.test.ts`、`session-naming.test.ts`：name `planning`，`purpose` `planning`，plan mode，首条消息等于描述原文，无 origin |
| 设计启动（带 skill / 不带 / Codex / 运行方式全开） | 同上：name `design`；带 skill 时快照 `artifact` 为 `design_skills`，全开时仍是 `on`；不带时首条消息等于设计提示词渲染结果、origin `design`、附件已换路径；下一条新建会话的快照不带 skill |
| 默认启动 | 同上：name `default`，首条消息等于描述 |
| 执行 plan | `plan-review.test.ts`：默认执行提示词渲染结果与 `composeExecutionPrompt` 逐字相同（有、无路径两种）；origin `execute`；selection 用执行配置；改过的执行提示词生效 |
| 提示词必填变量 | `prompts.test.ts`：规划、设计去掉 `{{issueDescription}}`、执行去掉 `{{plan}}` 保存 400 |
| 规划模板 | `session-templates.test.ts`：返回 name、purpose、planMode、selection 为初始会话配置；新建会话带 `purpose` 写进会话行 |
| 已有 Issue 升级 | `migration.test.ts`：plan_mode 1/0 的 Issue 迁移后是 planning/default，`execute_*` 等于原来的执行配置 |

Web：
- 逻辑测试：`test/follow-ups.test.ts`（execute 行、回退、请求体）、新建 `test/initial-session.test.ts`（首条消息文字、显示名、切换保留）、`test/prompts.test.ts`（分组、必填变量）、`test/activities.test.ts`（新 origin、编辑标签）、`test/new-session.test.ts`（规划模板请求体）。
- 故事：`IssueFormPage.stories.tsx` 加或改以下几个，每个都要写断言：
  - `InitialPlanning`、`InitialDesignClaude`、`InitialDesignCodex`、`InitialDefault`、`InitialKeepsLatches`；
  - `FollowUpsDefault`（四行无编号、执行固定、验收勾、Code Review 不勾）、`FollowUpsExpand`、`FollowUpsMain`（合并变灰）；
  - `ExecuteFollowsPrompts`、`ExecuteProblem`（底部「不能启动：执行：…」）、`StartedSettingsInitialReadOnly`。

  其他故事：
  - `NewSessionDialog.stories.tsx` 加 `PlanningTemplate`；
  - `ExecutePlanDialog.stories.tsx` 改 `IssueDefault` 为执行配置；
  - 提示词页的故事加分组和执行的默认 Agent；
  - `IssueColumn` / `Sidebar` 的显示名；
  - 时间线加三种 origin。

  截图看故事，存到 `tmp/2026-11-09-session-kinds/`。

对着真实 claude 的走查（`pnpm stack`，按 `kb/docs/acceptance.md`）：
- 第 4 步「创建 Issue」：分别建规划、设计（带 skill）、默认三个 Issue，核对首条消息、会话名、设计会话的运行方式快照（用 `pnpm session:inspect` 看 claude 收到的内容和工具）。
- 第 15 步「审阅 plan：批注、发回、执行」：执行会话用执行一行的配置（把执行设成和初始会话不同的模型），首条消息与升级前逐字相同。
- 「手动验收与 Code Review 模板走查」：新建会话选「规划」，核对 name、plan mode 和预填的 Agent。

### 风险与待定

- 内置默认的 effort 在 Server 端按设备目录调整，是新逻辑；要先确认 `resolveSelection` 拿到的目录项里有 effort 列表，没有时退到 null 是否能通过 `effort_unsupported` 检查。
- `STARTED_FIELDS` 去掉 `agent/model/effort` 后，旧 Web 发这三个字段会 409；`API_VERSION` 一变旧 Web 就停用，没有窗口期问题。
- 默认的设计提示词、规划提示词措辞要在走查里看 Agent 是否照做（不改代码、文件放在工作目录）。不照做先调提示词，不加机制。
- 草稿暂存在浏览器里的旧表单（没有新字段）靠 zod 的 `.catch` 回到默认；要有一个故事覆盖「旧草稿打开」。
