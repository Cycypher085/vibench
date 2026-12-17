---
created: 2026-11-10
tags:
  - new-session
  - session-templates
  - design-session
  - design-skills
---

# 新建会话加内置「设计」模板，开出的会话和初始设计会话一样

来源：Issue #53「新建会话中没有『设计』，怎么回事？」。

## PRD

### 背景

- Issue 启动以后，常常还想再出一轮设计稿：讨论完了想看几版方案，做到一半想换版式，验收后想重新出页面。新建会话的模板只有「规划」「返工」「验收」「Code Review」和自建模板，没有「设计」。
- 现在只能选「空白」，自己把设计提示词贴进去。这样开出来的会话和初始的设计会话不一样：
  - **带不上设计 skill**。要带只能改整个 Issue 的 Claude 运行方式，之后开的会话也都会带上，这正是当初给设计会话单独加设计 skill 开关要避免的。
  - **会被当成在目录里干活**：它在工作时，同一目录里其他 Issue 执行 plan 会被它挡住。真正的设计会话不占目录。
  - **Reporter 不知道它是设计会话**，不会按设计会话的规则把页面交成产物。
- 11-09 的计划（[初始会话与后续会话](2026-11-09-session-kinds/index.md)）把「新建会话不加『设计』模板」写进了不做的事，当时没有讨论理由，用户也没有单独决定过这一条。这次补上。
- 顺带盘点了其他会话：「默认」等于「空白」；Code Review、验收、返工、规划已经有模板；执行只能从审阅 plan 时点「执行」开，这次不加模板（用户 2026-11-10 决定）；合并有自己的入口，回报后还要由 Server 查 git 才算完成，不做成模板；Reporter 是辅助会话，不该手动开。

### 目标

在已启动的 Issue 上，用新建会话的「设计」模板开出一条设计会话，它和初始的设计会话一样：同一份设计提示词，同样的设计 skill 开法，同样被当作设计会话对待。

### 功能与交互

**入口**：会话列表最后一行「新建会话」，弹层里的「模板」下拉。

**模板下拉**

- 多一项内置的「设计」，显示为「设计（内置）」，排在「规划」后面。顺序为：空白、规划、设计、返工、验收、Code Review，然后是自建模板。
- 模板说明改成「验收和 Code Review 还会填好标题和 Agent 配置，『规划』『设计』填好 name 和初始会话的 Agent 配置……」，并说明设计模板的草稿是「设计」提示词。
- 选着「设计」时，「提示词」链接打开「设计」提示词页。

**选了「设计」之后**

- name 填 `design`，title 留空，都可以改。
- Agent 配置换成 Issue 初始会话的配置，和「规划」模板一样，不用执行的配置。弹层里还能改。
- plan mode 关着，不能打开，旁边写「设计会话不用 plan mode」。
- Agent 是 Claude 时出现「设计 skill」开关，默认和 Issue 的设计 skill 设置一致，说明文字和 Issue 表单相同：「开：这条会话带上 artifact-design、artifact-diagramming，按 skill 写页面。关：按『设计』提示词里写明的页面规范写。」Agent 是 Codex 时不显示开关，改为提示「Codex 没有设计 skill，按『设计』提示词里写明的页面规范写」。
- 第一条消息填上 Server 按这个 Issue 渲染的「设计」提示词，和初始设计会话收到的是同一份。只有「页面怎么写」那一句不同：带设计 skill 时点名 skill、写明不发布；不带时（开关关着或用 Codex）是页面规范。
- **草稿跟着开关和 Agent 换**：没改过时，切换设计 skill 开关，或者在 Claude 和 Codex 之间换 Agent，草稿换成对应的那一份；改过以后怎么切都不动，原样留着。跟着切换填进来的文字不算改过，所以之后换模板不会先问。
- 离开「设计」模板时，plan mode 恢复成可以开关，设计 skill 开关消失。

**换模板的确认**

- 改过 name、title 或正文再换模板时，仍在原处问「替换 / 先不」。确认文字改为「验收、Code Review、规划和设计还会替换 Agent 配置」。

**发出去**

- 框里最后留下的文字原样发出，算作用户写的，时间线上不标「按设计提示词生成」。这和「规划」模板一样，因为草稿可以改。
- 主会话在工作、设备离线、worktree 丢失、Claude 保护暂停、Agent 配置有问题时，照现有规则拦住或先打断。

**开出来的会话**

- 是设计会话，配置区按快照显示。
- 带设计 skill 时，只有这条会话的 Artifact 从「关」提到「只要设计 skill」，已经是「全开」的保持全开。Issue 的设置不变，之后新建的会话照常按 Issue 的运行方式，不带设计 skill。
- 不占目录：它在工作时，同一目录里其他 Issue 执行 plan 不会被它挡住。
- 回合结束后，Reporter 按设计会话的规则回报：设计稿交成产物，开发算「没有」，所以不会自动开 Code Review 和验收。

**其他情况**

- 渲染失败：和其他模板一样，在模板旁显示原因，保留原草稿，可以重试或换模板。
- 刷新前交接：设计模板写到一半，因为版本更新而刷新页面，下次打开空白表单时回到设计模板，正文和设计 skill 开关都保留。
- 重名：已经有自建模板叫「设计」的，下拉里两项都在，内置那项带「（内置）」。之后要保存那个自建模板，得先改名，和其他内置名的规则一样。
- 提示词页：「设计」提示词的说明写明它也是新建会话「设计」模板的草稿。

### 不做的事

- 不加「执行」模板（用户 2026-11-10 决定）。
- 不加「合并」模板，也不能手动开 Reporter。
- 「空白」、返工和自建模板不加设计 skill 开关。
- 不改初始设计会话的任何规则。
- 设计会话写出的 plan 文件，不当成 plan 进审阅。

### 验收标准

- [x] 已启动 Issue 的新建会话下拉里有「设计（内置）」，排在「规划」后面。
- [x] 选「设计」：name 是 design；Agent 是初始会话的配置；plan mode 关着且不能开；用 Claude 时有设计 skill 开关，默认和 Issue 一致；用 Codex 时没有开关，显示说明。
- [x] 草稿是「设计」提示词，带不带设计 skill 各用对应的「页面怎么写」；没改过时跟着开关和 Agent 换，改过以后不动。
- [x] 发出后，Agent 收到的就是框里的文字，时间线上不标代发。
- [x] 开着设计 skill 用 Claude 开出的会话，Artifact 是「只要设计 skill」，全开时保持全开；之后用「空白」新建的会话不带设计 skill。
- [x] 设计模板开出的会话在工作时，同一目录里其他 Issue 执行 plan 不被它挡住。
- [x] 回合结束后，Reporter 把设计稿交成产物，开发算「没有」，不自动开 Code Review 和验收。
- [x] 选着「设计」时，「提示词」链接打开「设计」提示词页；提示词页的说明提到这个模板。
- [x] 刷新前写到一半的设计模板草稿，刷新后回来，设计 skill 开关的状态也保留。

## Tech Design

### 现状

**Server**

- 内置模板写在 `apps/server/src/domain/session-templates.ts`：
  - `BUILTIN_IDS = ['planning', 'rework', 'acceptance', 'review']`，`list()` 按这个顺序把内置模板排在自建模板前面。
  - `builtinTemplate()` 决定每个内置模板的 `sessionName`。
  - `render()` 对 `planning` 返回 `purpose: 'planning'`、`planMode: true`，`selection` 取 Issue 的 `agent / model / effort`，也就是初始会话的配置；`text` 用 `templateValues()` 渲染。
  - `checkTemplate()` 判断重名时把 `BUILTIN_IDS` 的标题也算进去。
- 新建会话的请求体是 `apps/server/src/http/schemas.ts` 的 `createSessionBody`：`purpose: z.literal('planning').optional()`，两个 refine 分别拦「purpose 与 kind 同时出现」和「kind 与 planMode: true 同时出现」。
- 新建会话的执行路径：`SessionService.createSelected`（`domain/sessions/service.ts`）把 `purpose` 放进 `Append`，交给 `prepareAppend`（`domain/sessions/launch.ts`）。
  - `Append.purpose` 的类型是 `'planning'`。
  - `claudeRuntime` 一律是 `newSessionClaudeRuntime(tx, userId, issue.claudeRuntimeOverride, selection.agent)`。
  - 第一条消息带 `append.origin`，新建会话传的是 `undefined`。
- 初始设计会话在 `prepareStart` 里：
  - 首条消息是 `designPrompt(tx, userId, issue, description, designSkillsOn(agent, issue.designSkills))`，origin 为 `design`。
  - 快照在 `initialKind === 'design' && issue.designSkills` 时套 `withDesignSkills(runtime)`（`domain/claude-runtime.ts`；Codex 的 runtime 是 null，套了也还是 null）。
- 设计提示词在 `domain/prompts.ts`：
  - `designValues(tx, issueId, skills)` 等于 `templateValues` 加上 `pageFormat: designPageFormat(skills)`。
  - `designSkillsOn(agent, designSkills)` 在 Claude 且开关开时为真。
  - 提示词 `design` 的 `purpose` 文字是「设计会话的第一条消息。」
- 已经按 `purpose === 'design'` 判断的地方，设计模板开出的会话会自动适用：
  - 目录占用：`domain/main-branch.ts` 的 `worksHere`。
  - Reporter：`domain/prompts.ts` 的 `reporterValues` 给出 `sessionKind: 'design session'`，`reportHint` 给出 `design`，回报说明要求把页面交成产物、开发为 none。
- 表结构里 `sessions.purpose` 的枚举 `SESSION_PURPOSES` 已经包含 `design`（`db/schema.ts`）。

**契约**

- `packages/http/src/sessions.ts`：`CreateSessionInput.purpose?: 'planning'`。
- `packages/http/src/prompts.ts`：`RenderedTemplate { name, text, kind?, purpose?: 'planning', planMode?, title?, selection? }`。
- `apps/server/src/http/api-contract.ts`：`API_CHECKING_TEMPLATES.builtins`、`API_SESSION_KINDS.createSession` 描述当前规则。
- `packages/connection/src/version.ts`：`API_VERSION = 30`。

**Web**

- `apps/web/src/lib/new-session.ts`：
  - `NewSessionForm`（含 `kind` / `purpose`）。
  - 规划草稿：`templateDraft`、`planningDraft`、`switchedPlanningDraft`。
  - plan mode：`templatePlanMode`、`planModeFixed`。
  - 请求：`newSessionRequest`。
- `apps/web/src/features/session/NewSessionDialog.tsx`：
  - `useTemplateChoice` 保存规划模板渲染出的 `planningText`，在 `pick()` 里用它判断草稿改过没有。
  - `switchPlanMode` 让规划草稿跟着开关换。
  - `TemplatePicker` 的说明文字和替换确认文字。
  - plan mode 开关下方的说明。
  - `keptForm` 校验刷新前交接的草稿，目前只认 `purpose: 'planning'`。
- 设计 skill 开关的说法在 `apps/web/src/lib/initial-session.ts`（`DESIGN_SKILLS_NOTE`、`CODEX_DESIGN_NOTE`），开关组件的用法见 `features/issue/InitialSession.tsx`。
- 假 Server：
  - `storybook/fake-server/session-templates.ts`：`BUILTIN_IDS` 和 `renderSessionTemplate`。
  - `storybook/fake-server/new-session.ts`：`body()` 只认 `purpose: 'planning'`，快照用 `sessionRuntime()`。
  - `storybook/fake-server/claude-runtime.ts`：`withDesignSkills`。
  - `storybook/fake-server/prompts.ts`：`designValues` / `designPageFormat`。

### 方案

照「规划」模板的做法加一个内置模板 `design`。渲染时一次给出两份草稿（带设计 skill / 不带），连同开关的默认值。Web 按「Agent 是 Claude 且开关开着」挑一份，开关或 Agent 变了、草稿没改过时就换成另一份。新建会话接口的 `purpose` 放开到 `design`，并加 `designSkills`。Server 在 `prepareAppend` 里遇到设计用途、且 `designSkillsOn` 为真时，给这条会话的快照套 `withDesignSkills`。首条消息不带 origin。

关键决策：

1. **一次渲染给两份文字（`designTexts`），不在切换时重新渲染**。切开关、换 Agent 是同步的本地操作，不必再发请求，也不用处理晚到的响应；规划模板同样是渲染一次、在本地切换。被否决的做法：render 接口加 `designSkills` 参数，每次切换都重新渲染，请求多一倍，还要处理先后到达的竞态。
2. **首条消息不带 origin**。沿用会话模板的规则：发出的是用户最后留下的文字，算用户写的。草稿可以改，标成「按设计提示词生成」不真实。初始设计会话的 `origin: design` 不变。
3. **Agent 预填初始会话的配置**（用户决定），和规划模板一样取 Issue 的 `agent / model / effort`。
4. **`designSkills` 只在设计用途时有意义**。没带时取 Issue 的 `designSkills`，和表单默认一致；带了但 purpose 不是 design，返回 400 `invalid_request`。用 Codex 时照收不报错，由 `designSkillsOn` 判定为不带，快照本来就是 null。
5. **设计用途不能配 plan mode**：purpose 为 design 且 `planMode: true`，返回和「kind 配 plan mode」相同的 422 `invalid_request`。purpose 与 kind 同时出现仍是 400。
6. **不做迁移**。`sessions.purpose` 已有 design。和自建模板重名的情况，见「风险与待定」。

### 数据变动

- 表结构不变。
- HTTP 契约（`packages/http`，单独提交，提交说明写明原因）：
  - `CreateSessionInput.purpose?: 'planning' | 'design'`，新增 `designSkills?: boolean`（只用于 design）。
  - `RenderedTemplate.purpose?: 'planning' | 'design'`，新增两个字段，只在设计模板上出现：
    - `designSkills?: boolean`：开关的默认值，等于 Issue 的 `designSkills`。
    - `designTexts?: { skills: string; plain: string }`：两份渲染结果。`skills` 用 `designValues(tx, issueId, true)`，`plain` 用 `designValues(tx, issueId, false)`。
  - 设计模板的 `text` 等于按预填配置挑出的那一份：`designSkillsOn(issue.agent, issue.designSkills) ? skills : plain`。
  - 设计模板的 `planMode` 为 `false`。
- 接口版本：`API_VERSION` 改为 31。在 `api-contract.ts` 新增一个 API 31 常量（例如 `API_DESIGN_TEMPLATE`），写明以下各项，然后在根目录运行 `pnpm api:contract --record --base HEAD` 追加指纹，规则见 `packages/connection/AGENTS.md`：
  - 内置顺序 `['planning', 'design', 'rework', 'acceptance', 'review']`。
  - 渲染结果的 `purpose` / `designSkills` / `designTexts`。
  - 新建会话的 `purpose: ['planning', 'design']` 和 `designSkills`。
  - 三条校验：designSkills 不配 design 是 400，design 配 planMode 是 422，purpose 配 kind 是 400。
  
  `API_CHECKING_TEMPLATES.builtins`、`API_SESSION_KINDS.createSession` 也照现行规则同步。

### 逻辑变动

**`packages/http`**

- 按上面的「数据变动」改 `sessions.ts`、`prompts.ts` 的类型和注释。

**Server**

- `domain/session-templates.ts`：
  - `BUILTIN_IDS` 改为 `['planning', 'design', 'rework', 'acceptance', 'review']`。
  - `builtinTemplate()` 里 `design` 的 `sessionName` 为 `'design'`。
  - `render()` 加 `design` 分支：读 Issue，`skills = designSkillsOn(issue.agent, issue.designSkills)`，两份文字分别用 `designValues(this.db, issueId, true / false)` 渲染 `template.content`，返回：

    ```
    { name: 'design', text: skills ? skillsText : plainText, purpose: 'design', planMode: false,
      designSkills: issue.designSkills, designTexts: { skills, plain },
      selection: { agent: issue.agent, model: issue.model ?? '', effort: issue.effort } }
    ```

    `selection` 的写法和 planning 分支相同。
  - `checkTemplate()` 不用改，它遍历 `BUILTIN_IDS`，「设计」自然算进内置标题。
- `http/schemas.ts` 的 `createSessionBody`：
  - `purpose: z.enum(['planning', 'design']).optional()`，`designSkills: z.boolean().optional()`。
  - 新增两个 refine：`designSkills` 出现时 `purpose` 必须是 `design`，否则 400；`purpose === 'design' && planMode === true` 时报错，和 kind 配 plan mode 用同一条路径：refine 的 `path: ['planMode']`，`http/app.ts` 的 `sessionNameError` 会把 path 为 planMode 的 custom 错误映射成 422 `invalid_request`。
- `domain/sessions/service.ts` 的 `createSelected`：
  - 把 `purpose` 和 `designSkills: input.purpose === 'design' ? (input.designSkills ?? issue.designSkills) : undefined` 传进 `Append`。
  - 预检 `resolveSelection(..., planMode)` 不变，设计用途的 `planMode` 为 false。
- `domain/sessions/launch.ts`：
  - `Append.purpose` 改为 `'planning' | 'design'`，加 `designSkills?: boolean`。
  - `prepareAppend` 里，`runtime = newSessionClaudeRuntime(...)`；当 `append.purpose === 'design' && designSkillsOn(selection.agent, append.designSkills ?? false)` 时快照用 `withDesignSkills(runtime)`，否则用 `runtime`。
  - origin 仍取 `append.origin`，新建会话传 undefined。
- `domain/prompts.ts`：提示词 `design` 的 `purpose` 文字改为「设计会话的第一条消息；新建会话的『设计』模板也用它起草。」，具体措辞和 Web 的提示词页一致。
- 不用改的地方，在测试里各验一次：`main-branch.ts` 的 `worksHere`、`reporterValues` / `reportHint`、`report-decision`（设计会话开发为 none，不自动开后续会话）。

**Web**

- `lib/new-session.ts`：
  - `NewSessionForm.purpose` 的类型随契约放宽，新增 `designSkills?: boolean`，只在 purpose 为 design 时出现。
  - `templateDraft(rendered)` 加 design 分支：name、title 照返回值，`purpose: 'design'`，`designSkills: rendered.designSkills ?? true`，`prompt: rendered.text`。
  - 新增纯函数 `designDraft(texts, agent, designSkills)`，按 `agent === 'claude' && designSkills` 挑 `skills` 或 `plain`；`switchedDesignDraft(prompt, texts, before, after)` 在 `prompt === designDraft(texts, ...before)` 时换成 `after` 对应的那一份，否则原样返回。写法照 `switchedPlanningDraft`。
  - `planModeFixed(form)`：`form.purpose === 'design'` 时返回 `false`。
  - `templatePlanMode`：`rendered.purpose === 'design'` 时为 false；离开设计模板时也为 false，和离开规划模板一样。
  - `newSessionRequest`：purpose 为 design 时带上 `designSkills: form.designSkills`。
  - 文件头的注释补上设计模板。
- `features/session/NewSessionDialog.tsx`：
  - `useTemplateChoice` 除了 `planningText`，再存一份 `designTexts`（渲染结果是 design 时才有）。`pick()` 判断草稿改过没有时，期望值用当前 Agent 和开关下的 `designDraft`。
  - 设计用途下，在 plan mode 那一行之前或之后显示「设计 skill」开关（Agent 为 Claude 时），或者 Codex 的说明。复用 `lib/initial-session.ts` 的 `DESIGN_SKILLS_NOTE`、`CODEX_DESIGN_NOTE`，开关组件和 Issue 表单用同一个。
  - 切换开关时更新 `form.designSkills`，草稿按 `switchedDesignDraft` 跟着换。Agent 选择变了（`AgentPicker` 的 `onChange`）也要这样做：用一个处理函数包住 `setValue`，前后 Agent 都要拿到。
  - plan mode 说明加设计分支：「设计会话不用 plan mode。」
  - `TemplatePicker` 的说明文字、替换确认文字加上「设计」（见 PRD）。
  - `keptForm` 接受 `purpose: 'design'` 和布尔的 `designSkills`；`useReloadDraft` 的交接值在设计用途时带上 `designSkills`。
  - 模板渲染回来后 `fill()` 里，`rendered.selection` 照旧替换 Agent 配置。
- 假 Server（`src/storybook/fake-server/`）：
  - `session-templates.ts`：`BUILTIN_IDS` 加 `design`，排在 planning 后面；`renderSessionTemplate` 加 design 分支，用 `prompts.ts` 的 `designValues` 渲染两份，返回字段和 Server 相同。
  - `new-session.ts`：`body()` 接受 `purpose: 'design'`，照 Server 补上 designSkills 和 planMode 两条校验；快照在 design 且 `agent === 'claude' && designSkills` 时用 `withDesignSkills(sessionRuntime(...))`；文件头注释补上设计模板。
  - `prompts.ts`：内置提示词 `design` 的 purpose 文字和 Server 一致。
- 提示词页：`lib/prompts.ts` 的 `promptAudience('design')` 的 `role` 加上「也是新建会话『设计』模板的草稿」（`later`「之后的设计会话」已经包括模板开出的会话），`test/prompts.test.ts` 跟着改。

**文档**（和代码同一个提交，`packages/http` 单独提交）

- `kb/docs/glossary.md`：
  - 会话来源表里 `manual` 一行写上「设计」模板（purpose 为 design）。
  - 「规划会话」一段旁边加一句设计会话的两种来源。
  - 「设计 skill」一段写明新建会话的设计模板也可以带。
- `kb/docs/server-api.md`：
  - 「新建会话」：`CreateSessionInput` 加上 purpose design、designSkills，写明校验和快照规则。
  - 「会话模板」：加内置「设计」一条，更新渲染结果的字段、内置顺序、重名时算进的内置标题（变成五个）。
  - Web 接口版本那一句改为 API 31。
- `kb/docs/agent-messages.md`：在会话模板那几行写明设计模板的草稿由设计提示词渲染、`{{pageFormat}}` 按 Agent 和开关代入，发出的是用户最后留下的文字，没有 origin。
- `kb/docs/web/workbench.md`「新建会话」：加一条「『设计』模板」，写清草稿跟着开关和 Agent 换的规则；更新换模板确认的说法。
- `kb/docs/web/prompts.md`「会话模板」：内置模板依次为「规划」「设计」「返工」「验收」「Code Review」；设计提示词那一段写明也用于模板。
- `kb/docs/acceptance.md`：在「手动验收与 Code Review 模板走查」里加一节「设计模板：开工后再出设计稿」（见「测试与验证」），覆盖表也加一行。
- 三份旧 plan 里「新建会话不加设计模板」那一条，改成一句话指向本 plan：
  - `kb/plans/2026-11-09-session-kinds/index.md`「各期都不做的事」。
  - `kb/plans/2026-11-09-session-kinds/initial-and-follow-up-sessions.md`「不做的事」。
  - `kb/plans/2026-11-10-design-session-artifact-pages.md` 第 125 行附近。

### 实施步骤

- [x] 1. 契约：改 `packages/http` 的 `CreateSessionInput`、`RenderedTemplate`，单独提交。
- [x] 2. Server 行为测试先写（见「测试与验证」），再改 `session-templates.ts`、`schemas.ts`、`service.ts`、`launch.ts`、`prompts.ts` 让它们通过；`pnpm exec vitest run` 只跑相关文件。
- [x] 3. 接口版本：`API_VERSION` 改为 31，`api-contract.ts` 加 API 31 常量并同步旧常量，`pnpm api:contract --record --base HEAD` 追加指纹。
- [x] 4. Web 逻辑：`lib/new-session.ts` 的新函数和分支，先写 `test/new-session.test.ts` 的用例；假 Server 的渲染、校验和快照，补 `test/fake-new-session.test.ts`。
- [x] 5. Web 界面：`NewSessionDialog.tsx` 的开关、草稿跟随、说明文字、刷新前交接，故事和断言（见「测试与验证」）。
- [x] 6. 文档：上面列出的 docs 和三份旧 plan。
- [x] 7. 收尾：改到的包（http 只有类型、server、web）各跑一次 `pnpm test`，加上 `pnpm typecheck`。
- [x] 8. 真实走查：按 `kb/docs/acceptance.md` 新加的「设计模板」一节，在 `pnpm stack` 里对着真实的 claude 走一遍。

### 测试与验证

**Server 行为测试**

`apps/server/test/session-templates.test.ts`：

- 模板列表的内置顺序是 planning、design、rework、acceptance、review；design 的标题是「设计」，`sessionName` 是 design。
- 渲染 design：
  - 返回 `purpose: 'design'`、`planMode: false`、`designSkills` 等于 Issue 的值，`selection` 是 Issue 的初始配置。
  - `designTexts.skills` 含 `DESIGN_PAGE_FORMAT_SKILL`，`designTexts.plain` 含 `DESIGN_PAGE_FORMAT_SPEC`，两份都代入了 Issue 描述。
  - `text` 按「Issue 是 Claude 且开关开」挑选：Claude 开时是 skills，Claude 关或 Codex 时是 plain。
  - 账号保存过的设计提示词被用上。
- 自建模板标题「设计」保存时返回 409 `template_title_taken`。

`apps/server/test/session-create.test.ts`：

- purpose design + designSkills true + Claude：会话 `source` 为 manual，`purpose` 为 design；快照 Artifact 从 off 提到 design_skills，Issue 为 on 时保持 on；首条消息与请求逐字一致，没有 origin；Issue 的运行方式设置不变。
- 再新建一条空白会话：快照回到按 Issue 合成，不带 design_skills。
- designSkills false 和 Codex：快照不提档；Codex 的快照为 null。
- designSkills 没带：按 Issue 的 designSkills。
- 校验：designSkills 配 planning 或不带 purpose 是 400；design 配 `planMode: true` 是 422 `invalid_request`；design 配 kind 是 400。

`apps/server/test/main-branch-busy.test.ts`：

- 设计模板开出的会话在工作时，同一目录里另一个 Issue 执行 plan 不被它挡住；作为对照，空白模板开的会话在工作时会挡住。

Reporter（放进 Reporter 提示词或回报相关的现有测试文件）：

- 设计模板会话的 Reporter 提示词里 `sessionKind` 是 design session，回报说明带设计那句；回报 development none 之后，不自动开 Code Review 和验收。

**Web 逻辑测试**

- `apps/web/test/new-session.test.ts`：
  - `templateDraft` 的 design 分支。
  - `designDraft`：Claude 开取 skills；Claude 关、Codex 都取 plain。
  - `switchedDesignDraft`：没改过时随开关、随 Agent 换；改过时不动。
  - `planModeFixed`：design 为 false。
  - `templatePlanMode`：离开设计模板时为 false。
  - `newSessionRequest`：带上 purpose design 和 designSkills，空白模板不带 designSkills。
- `apps/web/test/fake-new-session.test.ts`：假 Server 的渲染字段、两条校验、快照提档，和 Server 的用例对齐。

**Web 故事**

`apps/web/src/features/session/NewSessionDialog.stories.tsx`，每个故事都写断言：

- `DesignTemplate`：
  - 下拉里「设计（内置）」在「规划」后面。
  - 选它：name design；Agent 换成初始配置；plan mode 关着、禁用，说明「设计会话不用 plan mode」；设计 skill 开关默认和 Issue 一致；正文是设计提示词、带 skill 那一句。
  - 提交请求里有 `purpose: 'design'`、`designSkills: true`、`planMode: false`，没有 kind。
- `DesignTemplateSkillsOff`：
  - 关掉开关，正文换成页面规范的那份；再打开，换回来。
  - 改一个字之后切开关，正文不动；换模板时先问，确认文字提到「设计」。
- `DesignTemplateCodex`：
  - Issue 初始配置是 Codex，或者把 Agent 换成 Codex：没有开关，显示 Codex 说明，正文是页面规范那份。
  - 换回 Claude，开关回来，正文跟着换（没改过时）。
- `PromptsLink` 补一条：选着「设计」时链接指向「设计」提示词页。
- `apps/web/src/app/VersionBanner.stories.tsx` 加「刷新后：设计模板的草稿和设计 skill 开关回来」。
- 提示词页的故事（`pages/PromptPage.stories.tsx` 的 `DesignPrompt`）：断言说明里提到新建会话的设计模板。

截图看故事：亮色和暗色、390 宽，存到 `./tmp/<date>-new-session-design-template/`。

**真实走查**

改了 Server 的会话逻辑，所以要对着真实的 claude 走一遍。用 `pnpm stack`，不用 dev 组。在 `kb/docs/acceptance.md`「手动验收与 Code Review 模板走查」里新加一节「设计模板：开工后再出设计稿」，内容如下：

1. 建一个初始会话为「默认」的 Issue。初始模型和执行模型设成不同的值，设计 skill 开着，Issue 的 Artifact 为关。启动后等回合结束。
2. 新建会话选「设计」：
   - 核对 name、Agent 是初始配置、plan mode 关且禁用、开关开着、正文是带 skill 的设计提示词。
   - 关开关，正文换成页面规范；再开，换回来。
   - 改一句以后提交，记下最终文本。
3. 核对 HTTP 请求带 `purpose: 'design'`、`designSkills: true`。
4. 用只读接口核对会话：`source` 为 manual，`purpose` 为 design，快照 Artifact 为 design_skills，首条消息没有 origin、与提交的文本逐字一致。用 `stack check-transcripts --agent claude` 核对原生记录收到的就是这段文字。
5. 等回合结束和 Reporter 生效：设计稿交成产物，开发为 none，没有自动开 Code Review 和验收；产物能打开，项目代码没改。
6. 再用「空白」新建一条会话：快照的 Artifact 回到 Issue 的设置（关）。
7. 有 Codex 时（`stack up --codex`）：选「设计」后把 Agent 换成 Codex，没有开关，正文是页面规范；开出的会话快照为 null。没有 Codex 时在总结里写明这一步没做实机，只由故事和自动测试守着。

目录占用和重名由自动测试守着，走查不另造数据。走完按该文档的约定归档证据，执行 `stack down`。

### 风险与待定

- **和自建模板重名**：账号里已经有标题为「设计」的自建模板时，下拉里会出现「设计（内置）」和「设计」两项；之后保存那个自建模板会被 409 拦住，要先改名。加「规划」时也是这样处理的，没有迁移。dev 上验收时建过自建的设计模板；live 上有没有没查过（不读 `.live` 的数据库）。上线后如果用户遇到，在提示词页改名即可。
- **附件占位符**：模板渲染用的是 `templateValues` 里原样的描述，附件占位符不换成路径，这和「规划」模板相同；初始设计会话会换。这次不改，保持和规划模板一致。如果走查时 Agent 因为占位符读不到附件，另开 Issue 统一处理两种模板。
- **草稿跟着 Agent 换**：`AgentPicker` 的 `onChange` 也会在选同一个 Agent 的另一个模型时触发。只有前后的「带不带 skill」不一样时才换正文，单纯换模型不动正文。

## 实施记录

2026-11-11 做完。和上面写的不同的地方：

- **接口版本是 34，不是 31**：写 plan 之后 API 又升到了 33。`API_VERSION = 34`，常量叫 `API_DESIGN_TEMPLATE`，指纹已追加。
- **没有写故事**：11-11 的 `4d7b2c3c` 删掉了组件的故事，只留 6 个核心页面。`NewSessionDialog.stories.tsx`、`VersionBanner.stories.tsx`、`PromptPage.stories.tsx` 都不在了，上面「Web 故事」那一节没有对应的文件。换成：
  - 纯函数的单元测试：`designDraft`、`switchedDesignDraft`、`templatePlanMode`、`planModeFixed`、`newSessionRequest`、`keptNewSession`（刷新前交接，从 `NewSessionDialog.tsx` 挪到 `lib/new-session.ts` 才测得到）。
  - 假 Server 的测试 `test/fake-new-session.test.ts`。
  - 在 Issue 页的故事里打开「新建会话」走了一遍浏览器，亮色、暗色、390 宽的截图存在 `tmp/2026-11-11-new-session-design-template/`（`01`–`08`）。
- **走查的文档在 `acceptance-steps.md`，不在 `acceptance.md`**：新加的一节是「手动验收与 Code Review 模板走查」里的「设计模板：开工后再出设计稿」。
- **提示词页说明**：「设计」提示词的 `purpose` 文字由 Server 给，Web 不另写；`promptAudience('design').role` 跟着改了，页面没有用到它，只有测试守着。
- **刷新交接后草稿不再随开关换**：`designTexts` 没有跟着存，和「规划」模板（`planningText`）一样。开关的状态保留。
- 附带：`packages/http/test` 里两处类型相等断言也跟着改了。
- **`pnpm test`**：只有 `apps/dispatcher` 的 `SdkDriver … without a runtime the options are what they were before v11` 一条失败，这次没改 Dispatcher：它读到了运行 Claude Code 的环境变量 `CLAUDE_CODE_DISABLE_ARTIFACT=1`，没有追。

真实走查（`pnpm stack`，真实 claude 2.1.321 和 codex 0.167.0）按新加的一节走完，证据在 `tmp/2026-11-11-new-session-design-template/`：

- Claude：初始会话 sonnet/low，执行配置 opus/low。选「设计」后 name 是 design、Agent 是初始配置、plan mode 关着且禁用、开关开着、正文带 skill；关开关换成页面规范，再开换回，改过后不动。请求 `purpose: 'design'`、`designSkills: true`、`planMode: false`、没有 `kind`（`create-session-body.json`）。读回 `source` manual、`purpose` design、快照 Artifact 是 design_skills，Issue 的覆盖仍为空，首条没有 origin 且与提交的逐字相同；`check-transcripts --agent claude` 9 项通过。Reporter 把两版页面交成产物（`artifact-A.html` 能打开），没有自动开 Code Review 和验收，项目仓库没有改动。之后用「空白」新建的会话快照 Artifact 是 off。
- Codex（`stack up --codex`）：选「设计」后换成 Codex，开关消失、显示 Codex 说明、正文是页面规范；开出的会话 `claudeRuntime` 为 null，产物交成功，`check-transcripts --agent codex` 7 项通过。
