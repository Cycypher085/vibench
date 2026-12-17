---
created: 2026-10-26
tags:
  - plan
  - acceptance
  - code-review
  - agent-presets
  - prompts
---

# Issue 的会话与 Agent 配置，做完后自动开启 Code Review 和验收

依赖 [每条会话都能自我验收](2026-10-26-self-acceptance.md)：自我验收、按路径保存的产物、「额外验收要求」都由它提供。

## PRD

### 背景

- 第一个 plan 让每条会话都能自我验收。但验收和写代码在同一条会话里完成，等于 Agent 检查自己的工作，缺少独立性。
- 现在的「完成后自动验收」能开出独立的验收会话，但它默认关闭，而且只有验收这一种。
- 写完代码后另开一条会话做 Code Review 是常见的做法（`kb/todo.md` 里记着一篇 Anthropic 讲 code review 的文章）。现在只能手动新建会话来做。
- Agent 配置很分散：
  - Issue 表单上完整展开了 Agent、模型和 effort 的选择，这其实就是执行用的配置；
  - 验收用的 Agent 在另一块设置里；
  - 执行 plan、新建会话、合并、提示词页各有一套选择界面，行为也不一致：执行 plan 有 preset 下拉框和「保存为 preset」，新建会话和合并只用 preset 决定默认值，提示词页又是另一套。

### 目标

- Issue 上可以设置做完之后自动接着开哪些会话：Code Review 和验收，顺序固定。验收默认打开，所以默认情况下由一条独立的会话来验收。
- 执行、Code Review、验收三件事的 Agent 配置放在一节里。每一项都用 preset 快速选，需要时打开对话框细选，或者存成新的 preset。
- 全站选 Agent 的地方都用同一个组件。

### 概念

- **接力会话**：做事的会话完成后自动接着开的会话，有 Code Review 和验收两种。
- **下一环**：按 Code Review → 验收 的顺序，从当前会话往后数，第一个勾选了的。
- **做事的会话**：启动 Issue（包括规划）、执行 plan、在会话条上新建的会话。Issue 的「执行」配置用于这些会话。

### 功能与交互

#### Issue 表单的「会话与 Agent」

原来的「Agent 与模型」和验收设置合成一节，共三行：

| 行 | 开关 | 默认 | 用于 |
|---|---|---|---|
| 执行 | 没有开关，始终在用 | 与现在相同 | 做事的会话 |
| Code Review | 勾选框 | 不勾 | Code Review 会话 |
| 验收 | 勾选框 | 勾选 | 验收会话 |

- 每行平时只显示一个 preset 下拉框，列出账号的全部 preset，显示为 `agent • 模型 • effort`。
- Code Review 和验收两行的下拉框，第一项是「跟随提示词页（当前：…）」，默认选它。
- 当前配置不对应任何 preset 时，下拉框显示「自定义：agent • 模型 • effort」。
- 下拉框旁边有一个按钮，打开对话框：
  - 完整的 provider、模型、effort 选择，按这个 Issue 运行的设备列出可用的选项；
  - 「存为 preset」：存下后回到表单，这一行选中新的 preset，其他行的下拉框里也有它；
  - 「只用于这一行」：不存 preset，下拉框显示「自定义：…」。
- 没勾选的行，下拉框和按钮变灰，也不做检查。
- 某一行选的配置在这台设备上不能用时，这一行标出问题，启动按钮不可用。这是现有的预检，只是扩展到了每一行。

#### 已启动的 Issue

- Issue 页上可以改这一节的三行和两个勾选框。改动只影响之后新开的会话，正在运行的会话、重试和恢复都沿用原来的配置。
- 执行这一行改了之后，执行 plan 和新建会话的弹层默认选它。在弹层里仍然可以临时换成别的。

#### 做完后的接力

- 做事的会话和 Code Review 会话做完工作后：
  - **后面还有勾选的环节**：会话说明告诉它用命令行申请下一环，它自己不验收。
  - **后面没有了**：按第一个 plan 自我验收。
- 下一环由 Server 决定，Agent 只是申请。Server 按 Issue 当时的设置决定下一环是 Code Review 还是验收，并在命令的回复里告诉 Agent。Agent 跳不过 Code Review：只要勾选了它，申请总是先开 Code Review。
- 会话开出之后设置改过的情况：
  - 下一环换了：按新的设置开；
  - 已经没有下一环了：回复里告诉 Agent 改为自我验收，并附上怎么交。
- 从申请到开始，规则沿用现在的申请验收：
  - 回合正常结束、没有待回答的提问和 plan、后台任务也清空之后，立即开始；
  - 回合出错、被打断或撞到额度上限，这次申请作废，活动里记下原因；
  - 用户可以在小卡片上点「取消」。
- 新会话接替主会话，原来的主会话停下。新会话在原来主会话的设备和目录里运行。
- 规划会话（plan mode）不参与接力，执行 plan 的会话参与。合并会话不参与。

#### Code Review 会话

- name 是 `review`，title 是「Code Review」，Agent 配置按 Code Review 这一行。
- 第一条消息由提示词页的「Code Review」提示词生成，时间线上标明是系统生成的。默认内容让 Agent：
  1. 读 Issue 的描述、plan、额外验收要求，以及申请的那条会话的记录和总结；
  2. 审查这个 Issue 的改动：是否正确、有没有遗漏的情况、是否符合项目的规范；
  3. 有把握的问题直接修掉，跑相关的测试，然后提交；没把握的写进报告，不改；
  4. 写一份 markdown 报告：发现了什么，修了什么，没修的是什么、为什么；
  5. 用命令行交上报告，可以附文件。
- **交上报告就等于申请下一环**：
  - 勾选了验收：这个回合正常结束后开验收会话；
  - 没勾选验收：它的会话说明里同时有自我验收，交完报告接着自我验收。
- 一条 Code Review 会话只交一次报告。
- 回合结束了却没交报告：待处理区显示「Code Review 没有交报告」。用户可以发消息让它补交，补交之后接力照常继续。
- **显示**：
  - 会话条：Code Review 那一块用自己的中性样式，交过报告带标记；
  - 小卡片：报告的第一段，以及文件的缩略图；
  - 会话栏顶部：完整的报告和全部文件；
  - Issue 栏：新增「Code Review 记录」，放在「验收记录」后面。结构和验收记录相同，有版本切换、报告和文件，只是没有结论的颜色。
- Issue 活动记三种事件：申请 Code Review（含取消）、开始 Code Review、交上报告。

#### 验收会话

- 和现在一样，只是 Agent 配置改按验收这一行，第一条消息是提示词页的「验收」。
- 申请它的可能是做事的会话，也可能是 Code Review 会话。提示词里的变量指向申请的那条会话；前面有 Code Review 时，也给出 Code Review 报告。
- 不通过时，由用户点「开返工会话」。返工会话做完后，从第一个勾选的环节重新走：勾选了 Code Review 就先 Code Review，再验收。
- 不自动返工。

#### 提示词页

- 新增「Code Review」提示词。
- 「Code Review」和「验收」下面各有一个默认的 Agent 配置，用共用的组件选：
  - 初始是「与执行相同」，即使用 Issue 执行行的配置；
  - 可以选一个 preset，或者细选。
- 「找总结」下面的模型选择也换成这个组件，仍然只能选 Claude。
- 改动只影响之后开的会话。
- 一个接力会话用哪个 Agent 配置，按这个顺序取第一个有的：Issue 上这一行单独选的、提示词页的默认、Issue 的执行配置。

#### 共用的 Agent 选择组件

- 形式是 preset 下拉框加一个细选按钮，按钮打开对话框。
- 用在：Issue 表单和 Issue 页的「会话与 Agent」、执行 plan 的弹层、新建会话的弹层、合并的弹层、提示词页。
- 执行 plan 和新建会话的弹层，默认选 Issue 执行行的配置。原来默认选最近用过的 preset。
- 合并弹层的默认值规则不变。
- 原来分散的选择界面全部去掉，包括 Issue 表单上单独的验收 Agent 设置。

#### 已有的 Issue

- Code Review 不勾。
- 验收的勾选沿用原来的「完成后自动验收」。
- 原来单独选过验收 Agent 的，成为验收这一行单独选的配置；原来是「与 Issue 相同」的，改为「跟随提示词页」。提示词页的初始值是「与执行相同」，所以实际行为不变。

### 不做的事

- 用户自定义更多种接力会话，或者改变它们的顺序。
- 按钟点定时开会话。这里的「什么时候开」，指的是做事的会话完成的时候。
- 自动返工，以及返工和验收的自动循环。
- 手机上专门的布局。Issue 表单和已启动 Issue 的设置页由手机和桌面共用，这一节在手机上也能用，只按窄屏排版，不另做手机的样式；手机的 Issue 查看页不加这一节。
- preset 的改名、删除和排序。
- Code Review 会话以 plan mode 运行。

### 验收标准

1. 新建 Issue 时，「会话与 Agent」有三行：验收默认勾选，Code Review 默认不勾，这两行的配置默认是「跟随提示词页」。
2. 点细选按钮，在对话框里选一个新的配置并存为 preset。回到表单后，这一行选中了它，其他行的下拉框里也有它。
3. 只勾选验收：执行会话做完后申请下一环，回合结束后开出验收会话，原会话停下。执行会话自己不交结论。
4. 两个都勾选：执行会话申请后，开出 Code Review 会话。它修了问题、提交、交上报告后，回合结束开出验收会话。会话条上依次是 `execution > review > acceptance`。
5. 两个都勾选时，执行会话的申请总是先开 Code Review。
6. 两个都不勾：执行会话按第一个 plan 自我验收。
7. 会话开出之后关掉 Code Review，它申请时直接开验收。两个都关掉，命令的回复告诉它改为自我验收，并附上怎么交。
8. Code Review 会话没交报告就结束了回合，待处理区显示「Code Review 没有交报告」。发消息让它补交之后，接力继续。
9. 验收不通过后开返工会话。返工做完申请下一环，先开 Code Review，再开验收。
10. 提示词页上，「Code Review」和「验收」各有默认的 Agent 配置。把验收改成 Codex 后，新开的验收会话用 Codex；Issue 上单独选了配置的，用 Issue 上的。
11. 已启动的 Issue 改了执行行之后，新建会话和执行 plan 的弹层默认是新的配置，正在运行的会话不受影响。
12. 执行 plan、新建会话、合并、提示词页、Issue 表单的 Agent 选择是同一个组件，行为一致。
13. 已有的 Issue 迁移之后：开着「完成后自动验收」的，验收是勾选的；单独选过的验收 Agent 保留。
14. 在子设备上运行的 Issue，接力会话在同一台子设备上运行。

## Tech Design

本 plan 在[第一个 plan](2026-10-26-self-acceptance.md) 合并之后实施。下面的「现状」指那时的代码：`extraRequirements`、`acceptance_files`、`settledAt`、`AcceptanceUsage` 的 `'self'`、`/agent/v1/submissions`、`ArtifactFiles` 都已经存在。

### 现状

- **接力的前身是 Agent 验收的申请**（`domain/acceptance.ts`）：
  - `requestAcceptance` 在 `issues.acceptanceRequest` 上写一条登记 `{ sessionId, requestedAt }`；
  - `requestAfterEvent` 在回合失败时作废登记，`cancelRequest` 处理用户取消，`takeRequest` 在开始时取走登记，`dropRequest` 处理开不成的情况；
  - `afterIdleTurn` 决定回合结束后是生效结论、等待验收开始，还是普通的 `turn_end`。
- **开始验收**：`SessionService.startAcceptance`、`acceptanceSelected`（`domain/sessions/service.ts`）。
  - 申请的会话回合正常结束、空闲时，在 `handleEvent` 里，或者申请时它已经空闲，就排队开始；
  - 开始前做预检（`resolveSelection`），然后停掉原会话（`stopToTakeOver`），再用 `prepareAppend` 开一条 `source: 'acceptance'` 的会话；
  - 验收会话用 `acceptanceSelection(issue)`：Issue 的 `acceptanceAgent/Model/Effort`，null 表示与 Issue 相同，经 `executionSelection` 合并；
  - 渲染提示词的账号是 `acceptanceUser`（最早的用户）。
- **Issue 的 Agent 配置**：`issues.agent/model/effort` 是启动会话用的（`prepareStart`）。已启动的 Issue 只能改 `STARTED_FIELDS`（第一个 plan 之后是验收设置加 `extraRequirements`）。
- **提示词页的 Agent 设置**：只有「找总结」有。表是 `side_agent_settings`，每个账号一行，只能是 Claude，默认 Haiku（`SIDE_AGENT_DEFAULT`）。接口是 `GET/PUT /api/side-agent-settings`，Web 组件是 `features/prompts/SideAgentSettings.tsx`。
  - 迁移保护会把「删掉一张有数据的表」当作丢了行，整个撤销（`db/client.ts` 的 `checkNothingLost`），所以这张表不能删。
- **Presets**：
  - `agent_presets` 每个账号一行，`presets` 数组加 `lastUsedId`（`domain/agent-presets.ts`）；
  - 接口：`GET /api/agent-presets`、`POST /api/agent-presets`（同 agent/model/effort 去重）、`POST /api/agent-presets/:id/use`。
- **Web 上选 Agent 的地方**：
  - `features/session/AgentSelector.tsx`：完整的 Agent、Model、Effort 三个下拉框，加「刷新模型目录」；
  - `IssueFormPage.tsx` 直接展开它；
  - `features/acceptance/AcceptanceSettings.tsx`：「与 Issue 相同 / 单独选择」，单独选择时再展开一个 `AgentSelector`；
  - `ExecutePlanDialog.tsx`：preset 下拉框、清空按钮、`AgentSelector`、「保存为 preset」，确认时 `useAgentPreset`；默认是最近用过的 preset，没有时用规划会话的配置；
  - `NewSessionDialog.tsx`、`MergeDialog.tsx`：读 presets 只为得到默认值（`lib/new-session.ts` 的 `defaultSessionSelection`、`lib/worktree.ts` 的 `defaultMergeSelection`），界面是 `AgentSelector`；
  - `SideAgentSettings.tsx`：`AgentSelector` 加 `agents={['claude']}`。
  - 三个弹层各自 `useQuery(['agent-presets', instance], { gcTime: 0 })`。
- **Issue 表单**是手机和桌面共用的页面（`app/routes.tsx`：`projects/:projectId/issues/new`、`issues/:issueId/edit`）。
- **worktree 的 base**：`issue_worktrees.baseCommit` 记着 worktree 从哪个提交建出来。主分支的 Issue 没有对应的记录。
- **Issue 栏**：`IssueColumn.tsx` 里「验收记录」（`AcceptanceRecord.tsx`）放在 `IssueMeta` 前面。另有一份 Issue 栏分区的原型在 Storybook 里等用户选定（`私有归档·2026-10-26-issue-sections-design.md`，推荐版本 A：统一的 `IssueSection` 外框）。

### 方案

总体做法分三块：

1. **接力的登记**：Agent 验收的申请推广为「接力」。
   - Issue 上的登记改名为 `followUpRequest`；
   - 下一环不在申请时定，而是在开始时按 Issue 当时的设置算：`nextFollowUp(issue, requesterSource)`；
   - 申请命令统一为 `vibench handoff`。
2. **Code Review 会话**：
   - 用 `vibench review submit` 交报告；交上报告时，Server 按设置替它登记下一环；
   - 报告和验收结论存在同一张提交表里，用 `kind` 区分。
3. **Agent 配置**：
   - 三行配置都在 Issue 上，接力会话按「Issue 单独选的 → 提示词页的默认 → Issue 的执行配置」取用；
   - 提示词页的默认存在新表 `follow_up_agent_settings`；
   - Web 做一个共用组件 `AgentPicker`，替换所有选 Agent 的地方。

关键决策：

1. **申请命令是一个通用的 `vibench handoff`，不是每种会话一个。**
   - Agent 不用知道下一环是什么，Server 说了算。这样「跳不过 Code Review」和「开出之后改了设置」都由 Server 统一处理：没有下一环时，回复里给出自我验收的用法。
   - 用户要的「CLI 能为 Issue 开一次 Code Review」，在勾选了 Code Review 时就是这条命令。
   - `vibench acceptance request` 保留为它的别名：已经开过的会话的说明里写的是旧命令，设备上还没升级的 CLI 也在用旧接口。
   - 否决的做法：`vibench review request` 加 `vibench acceptance request` 两条命令。要额外判断「勾了 Code Review 却申请验收」，设置改了以后会话说明里的命令就和实际对不上。
2. **下一环在开始时决定，不在申请时决定。**
   - 登记只记 `{ sessionId, requestedAt }`。Issue 视图里的 `followUpRequest.next` 是读的时候算出来的，所以会话条上的「待 Code Review」「待验收」总是与当前设置一致。
   - 开始时下一环已经是 null（用户把两个都关了）：作废登记，原因是 `settings_changed`，然后触发普通的 `turn_end`。
3. **交上 review 报告就等于申请下一环。** Code Review 会话少一个要记住的命令，也就少一种漏掉的情况。
   - 交了报告、后面还有验收：Server 写登记，回合正常结束后开验收。
   - 后面没有了：它的会话说明里另有自我验收段，交完报告再自我验收。
   - 一条 Code Review 会话只交一次报告。回合结束时没交，触发 `review_missing`。
4. **提交表加 `kind`，不另建 review 表。**
   - `acceptance_submissions` 加 `kind`（`'acceptance' | 'review'`），`verdict` 改为可空（review 为 null），round 按 Issue 和 kind 分别计数。
   - 文件、版本、存储、读取全部复用第一个 plan 的做法。
   - 否决的做法：建 `review_submissions`。存储和批次的代码要复制一份。
5. **提示词页的默认存新表 `follow_up_agent_settings`，主键是 `(userId, kind)`。**
   - 没有这一行就是「与执行相同」，不需要另存一个标记。
   - `side_agent_settings` 保留给「找总结」：语义不同（总有值，只能用 Claude），而且迁移保护不允许删掉有数据的表。
   - 否决的做法：把 `side_agent_settings` 改成按 key 存。要重建表，还要把「总有值」和「可以没有」两种语义塞进同一张表。
6. **接力会话的 Agent 配置按三层取，每一层都是完整的选择。**
   - Issue 上单独选的（三个字段任一非 null 就算选了）→ 提示词页的默认 → Issue 的执行配置。
   - 第一层沿用 `executionSelection` 的合并规则：只选了 Agent 没选模型时，用该 Agent 的默认模型。
7. **已启动的 Issue 三行都能改。** `STARTED_FIELDS` 加 `agent`、`model`、`effort`、`autoReview` 和 review 的三个字段。
   - 重试用会话自己的快照（`prepareStart` 已经是这样）。
   - 执行 plan 和新建会话的弹层默认选 Issue 的执行配置，这只是 Web 的默认值，Server 不变。
8. **共用组件 `AgentPicker` 只管选，不管存。**
   - 值是 `AgentSelection | null`，null 表示「跟随」。可以没有「跟随」这一项：执行行、执行 plan、新建会话、合并、找总结都没有。
   - 「存为 preset」调现有接口。
   - 最近使用的记录仍由确认执行的那一方调用 `useAgentPreset`，和现在相同。
   - presets 用一个共用的查询 `useAgentPresets()`，存为 preset 之后让它失效重读，这样同一个表单里其他行的下拉框也能看到新的 preset。原来三个弹层各自 `gcTime: 0` 的查询都换成它。

### 数据变动

迁移一份。重命名列手写 SQL，其余可以对拷贝 `drizzle-kit generate` 后再读一遍。

- **`issues`**：
  - `RENAME COLUMN acceptanceRequest TO followUpRequest`；
  - 加 `autoReview integer NOT NULL DEFAULT 0`、`reviewAgent text`、`reviewModel text`、`reviewEffort text`；
  - `autoAcceptance` 的库默认值不变（仍是 0），由创建接口的默认值决定新 Issue 的初值，已有的行不改。
- **新表 `follow_up_agent_settings`**：`userId`（引用 users，级联删除）、`kind text`（`review` | `acceptance`）、`agent text NOT NULL`、`model text NOT NULL`、`effort text`，主键是 `(userId, kind)`。
- **`acceptance_submissions`**：
  - 重建表：加 `kind text NOT NULL DEFAULT 'acceptance'`，`verdict` 改为可空；
  - 唯一索引 `(issueId, round)` 改为 `(issueId, kind, round)`；
  - 旧行的 kind 是 `acceptance`。
- **常量**：
  - `SESSION_SOURCES` 加 `review`；`MessageOrigin` 加 `review`；
  - `ATTENTION_REASONS` 加 `review_missing`；
  - `ACTIVITY_KINDS` 加 `review_requested`（data 与 `acceptance_requested` 相同：`{ cancelled?: 'user' | 'turn_failed' | 'settings_changed' }`）和 `review_submitted`（`{ round }`）；
  - `acceptance_requested` 的 `cancelled` 也加 `settings_changed`；
  - `PromptKey` 加 `review`。
- `test/migration.test.ts`：列改名后登记还在；旧提交的 kind 是 acceptance；行数不少。

**HTTP 契约**（`packages/http`，单独提交）：

- `Issue` 和 `IssueInput`：
  - `acceptanceRequest` 改名为 `followUpRequest: { sessionId; requestedAt; next: 'review' | 'acceptance' | null } | null`；
  - 加 `autoReview`、`reviewAgent`、`reviewModel`、`reviewEffort`；
  - `acceptanceAgent/Model/Effort` 的注释改为「null：跟随提示词页」。
- 新增 `FollowUpKind = 'review' | 'acceptance'`。
- 新增 `FollowUpAgentSettings`：`{ review: AgentSelection | null; acceptance: AgentSelection | null }`，null 是「与执行相同」。
- `SessionSource` 加 `review`。`Session` 加 `review: { round; submittedAt } | null`，交过报告的 Code Review 会话才有。
- 新增 `ReviewBatch`：`{ round; sessionId; submittedAt; report: ArtifactRef; files: ArtifactRef[] }`。新增 `ReviewList`。
- `AgentHandoffResult`：`{ registered: boolean; requestedAt: string; next: FollowUpKind }`。
- 关注原因、活动类型同步增加；错误码注释加 `no_follow_up`、`not_review_session`、`review_already_submitted`。

### 逻辑变动

**Server**

- **新文件 `domain/follow-ups.ts`**：从 `acceptance.ts` 搬出申请相关的函数并改名，验收结论相关的留在 `acceptance.ts`。
  - `FOLLOW_UP_ORDER = ['review', 'acceptance']`。
  - `nextFollowUp(issue, source)`：
    - `start`、`execute`、`manual` 从头找；
    - `review` 从 acceptance 找；
    - 其余（acceptance、merge、summary）是 null；
    - 勾选的条件：review 看 `autoReview`，acceptance 看 `autoAcceptance`。
  - `handoffRefusal(issue, session)`，按顺序：
    1. Issue 已结束；
    2. 不是主会话；
    3. 规划会话（`planMode`）：409 `planning_session`；
    4. source 是 `review`：409 `review_session`，提示用 `vibench review submit`；
    5. source 是 `acceptance`：沿用 `acceptance_session`；
    6. source 是 `merge` 或 `summary`；
    7. `nextFollowUp` 为 null：409 `no_follow_up`，消息里写明改为自我验收，以及 `<cli> acceptance submit …` 的用法。
  - `requestFollowUp(tx, session)`：
    - 已有登记就返回它；
    - 写 `followUpRequest`，按当时的 next 记 `review_requested` 或 `acceptance_requested`；
    - 返回 `{ registered, requestedAt, next }`。
  - `followUpRequestAfterEvent`、`cancelFollowUp(cause)`、`takeFollowUp`、`dropFollowUp`：即原来的 `requestAfterEvent`、`cancelRequest`、`takeRequest`、`dropRequest`，`markCancelled` 按登记时的活动类型找。
  - `followUpSelection(tx, userId, issue, kind)`：按决策 6 的三层取。
- **`domain/acceptance.ts`**：
  - `afterIdleTurn` 的顺序改为：
    1. 有待回答的请求 → `turn_end`；
    2. 验收会话 → `settleAfterTurn`；
    3. Code Review 会话没有 review 提交 → `review_missing`；
    4. 有这条会话的登记 → 不触发关注，等开始；
    5. 有未生效的自我验收提交 → 生效；
    6. 其余 → `turn_end`。
  - 提交改为按 kind 处理：
    - `submit(…, kind)`：`kind: 'review'` 时，`reviewRefusal` 要求 `source === 'review'`、只交一次、是主会话、Issue 未结束；verdict 为 null；round 在 `(issueId, 'review')` 内计数。
    - 交上之后，`nextFollowUp(issue, 'review')` 非 null 就调用 `requestFollowUp`。
    - 记 `review_submitted` 活动。
  - `batches(tx, issueId, kind)` 给两种记录共用。
  - `submissionRefusal` 里第一个 plan 的 `self_acceptance_off`，条件从「开着 `autoAcceptance`」推广为「`nextFollowUp(issue, session.source)` 不为 null」，消息改为「这个 Issue 勾选了做完后自动开启的会话：用 `<cli> handoff` 交给下一环」。
  - `acceptanceSelection` 换成 `followUpSelection(…, 'acceptance')`。
- **`domain/sessions/service.ts`**：
  - `requestAcceptance` 改为 `handoff(sessionId)`；
  - `startAcceptance` 和 `acceptanceSelected` 改为 `startFollowUp` 和 `followUpSelected`，开始时先算 `kind = nextFollowUp(issue, requester.source)`：
    - null：在事务里 `cancelFollowUp('settings_changed')`，然后像 `dropRequest` 那样，空闲的主会话触发 `turn_end`；
    - `review`：name `review`、title `Code Review`、source `review`、origin `review`，提示词是 `reviewPrompt(tx, userId, requester, cli)`，配置是 `followUpSelection(…, 'review')`；
    - `acceptance`：和现在一样，只是配置改由 `followUpSelection` 取。
  - `handleEvent` 和 `submitReview` 里触发开始的条件改看 `followUpRequest`。
  - 被接替的会话照常排队找总结。
- **`domain/session-note.ts` 与 `agent-access.ts`**：`AcceptanceUsage` 改名 `FollowUpUsage`，是若干段的列表：
  - 做事的会话：`nextFollowUp` 非 null → `handoff` 段（「做完、检查过、提交之后运行 `<cli> handoff`，然后结束回合；Vibench 会开一条 Code Review 或验收会话接替你；不要自己验收」）；否则 → `self` 段（第一个 plan）。
  - Code Review 会话：`review` 段（`<cli> review submit --report <report.md> [--file <file>]...`，交一次，交上就开始下一环）；没有下一环时再加 `self` 段。
  - 验收会话：`submit` 段，不变。
  - 规划、合并：没有。
- **`domain/prompts.ts`**：
  - 新增 `REVIEW_PROMPT_DEFAULT`（英文，内容按 PRD 的 5 步）。变量有：
    - `issueId`、`issueTitle`、`issueDescription`、`extraRequirements`；
    - `requesterName`、`requesterTitle`、`requesterTranscript`、`requesterSummary`；
    - `workdir`；
    - `baseCommit`：worktree Issue 是 `issue_worktrees.baseCommit`，主分支 Issue 为空，提示词让 Agent 从申请会话的记录和 `git log` 判断这个 Issue 的提交；
    - `reviewRound`。
  - `DEFAULTS` 里排在 `acceptance` 前面。
  - `ACCEPTANCE_PROMPT_DEFAULT` 加变量 `reviewReport`：申请的会话是 Code Review 会话时，是它交的报告原文，否则为空。
- **`domain/issues.ts`**：
  - `STARTED_FIELDS` 加 `agent`、`model`、`effort`、`autoReview`、`reviewAgent`、`reviewModel`、`reviewEffort`；
  - `checkAcceptance` 推广为对 review 和 acceptance 两组都检查「Agent 与执行不同时要有模型」；
  - 「切换 Agent 时清掉 effort」的规则对 review 组照做。
- **`http/schemas.ts`**：
  - `createIssueBody` 的 `autoAcceptance` 默认改为 `true`，加 `autoReview` 默认 `false` 和 review 的三个字段；
  - `updateIssueBody` 随之扩展。
- **`http/agent.ts`**：
  - `POST /handoff`，以及旧的 `POST /acceptance/request` 作为它的别名；
  - `POST /reviews`：与第一个 plan 的 `/submissions` 同样的 multipart，没有 verdict。
- **`http/app.ts`**：
  - `DELETE /api/issues/:issueId/acceptance-request` 改名为 `…/follow-up-request`，旧路径保留为别名；
  - 新增 `GET /api/issues/:issueId/reviews`；
  - 新增 `GET/PUT /api/follow-up-agent-settings`：PUT 的 body 是 `{ kind, selection: AgentSelection | null }`，null 删掉这一行，保存前做与 Issue 相同的配置校验。
- **新文件 `domain/follow-up-agent-settings.ts`**，结构参照 `SideAgentSettingsService`，在 `runtime.ts` 里组装。

**CLI（`apps/cli`，升版本号）**

- `vibench handoff`：POST `/agent/v1/handoff`，打印「已登记：回合结束后开始 Code Review」或「…验收」；`no_follow_up` 时把 Server 的消息原样打印出来，以非零状态退出。遇到 404（旧 Server）时退回 POST `/agent/v1/acceptance/request`。
- `vibench acceptance request` 改为 `handoff` 的别名，帮助里注明。
- `vibench review submit --report <file.md> [--file <path>]... [--name <path>=<name>]...`：复用 `submission.ts` 的清单和检查，POST `/agent/v1/reviews`；旧 Server 报「Server 版本较旧」。
- POST 升级后不重跑的规则照旧，`binary.test.ts` 加上这两条命令。

**Web**

- **新组件 `features/agents/AgentPicker.tsx`**：
  - props：`directory`、`value: AgentSelection | null`、`onChange`、`follow?: { label: string; current: AgentSelection | null }`、`agents?`、`planMode?`、`effortOptional?`、`disabled?`、`label`。
  - 界面：一个 `<select>`，选项依次是：
    1. 跟随项（有 `follow` 时，显示「跟随提示词页（当前：…）」或「与执行相同（当前：…）」）；
    2. 全部 preset（按 `agents` 过滤）；
    3. `value` 不对应任何 preset 时的「自定义：agent • 模型 • effort」。
  - 旁边是「细选」按钮，打开 `AgentPickerDialog`。
  - 下面一行显示 `selectionProblem`。
- **新组件 `features/agents/AgentPickerDialog.tsx`**：
  - 里面是 `AgentSelector`；
  - 「存为 preset」：调 `saveAgentPreset`，成功后让 `useAgentPresets` 失效，并以这个 preset 作为值关闭；
  - 「只用于这一行」：以自定义值关闭；
  - 「取消」。
- **`app/queries.ts`**：新增 `useAgentPresets()`，以及 `useFollowUpAgentSettings()` 和它的保存。
- **新组件 `features/issue/SessionAgents.tsx`**（「会话与 Agent」）：
  - 三行：执行（`AgentPicker`，没有跟随项）；Code Review、验收（勾选框加 `AgentPicker`，跟随项是「跟随提示词页（当前：…）」，当前值来自 `useFollowUpAgentSettings`，没有时显示执行行的值）；
  - 没勾选的行 `disabled`；
  - 每行的问题分别报告，表单汇总成「不能启动」。
  - `lib/acceptance.ts` 的 `AcceptanceForm` 推广为 `FollowUpForm { review: { on, own }, acceptance: { on, own } }`，请求体由 `followUpRequestBody(form, entries)` 生成，effort 的默认处理照旧。
- **`IssueFormPage.tsx`**：
  - 新建和草稿：用 `SessionAgents` 替换 `AgentSelector` 和 `AcceptanceSettings`；新 Issue 验收默认勾选。
  - `StartedSettings`：标题改为「设置」，内容是「会话与 Agent」加额外验收要求。说明改为「改动只影响之后新开的会话，正在运行的会话和重试沿用原来的配置」。
- **删掉** `features/acceptance/AcceptanceSettings.tsx`；`SideAgentSettings.tsx` 改为用 `AgentPicker`（`agents={['claude']}`）。
- **`ExecutePlanDialog.tsx`、`NewSessionDialog.tsx`**：
  - 用 `AgentPicker` 替换各自的 preset 下拉框、清空按钮、`AgentSelector` 和「保存为 preset」；
  - 默认值改为 Issue 的执行配置（`lib/new-session.ts` 的 `defaultSessionSelection` 改为只看 Issue）；
  - 确认时，值对应某个 preset 就照旧 `useAgentPreset`。
- **`MergeDialog.tsx`**：用 `AgentPicker`，默认值规则不变。
- **新组件 `features/prompts/FollowUpAgentSettings.tsx`**：在 `PromptsPage` 的 `review` 和 `acceptance` 两项下面，`AgentPicker` 加跟随项「与执行相同」，保存后提示「只影响之后开的会话」。
- **会话条和卡片**：
  - `SessionBar.tsx`：`source === 'review'` 的块用中性样式，`session.review` 不为 null 时带「已交报告」的标记；登记的标记按 `followUpRequest.next` 写「待 Code Review」或「待验收」。
  - `SessionCard.tsx`：Code Review 会话显示报告的第一段和缩略图；登记时写「回合结束后开始 Code Review / 验收」加「取消」。
  - `SessionHeader.tsx`：新增 `SessionReview`（参照 `SessionAcceptance`），显示完整报告和文件。
- **Issue 栏**：
  - `AcceptanceRecord.tsx` 抽出通用的 `SubmissionRecord({ kind })`，「验收记录」用 kind acceptance（有结论着色），「Code Review 记录」用 kind review（没有着色），放在验收记录后面，id 是 `#review-record`。
  - 如果 Issue 栏分区的正式实施先合并，就用它的 `IssueSection` 包起来。
- **待处理和文案**：`PendingAction.tsx` 加 `review_missing` 的卡片：「Code Review 没有交报告」，可以发消息。`lib/attention.ts`、`lib/activities.ts` 加上新原因和新活动的文案（申请、开始、交上报告、因设置改变而作废）。
- **`lib/plan-review.ts`**：执行 plan 之后的提示文案对 review 同样处理。
- **假 Server 和故事**：
  - 假 Server：接力的登记和它的 next、Code Review 会话和它的报告、`review_missing`、提示词页的默认配置、presets 的保存和失效；
  - 故事，每种状态一个，带断言：
    - `AgentPicker`：preset、自定义、跟随、问题提示，以及对话框里存为 preset 后另一行也能看到；
    - `SessionAgents`：新建时的默认值，没勾选时变灰，某一行有问题时不能启动；
    - `IssueFormPage`：已启动的 Issue 三行可改；
    - `ExecutePlanDialog`、`NewSessionDialog`：默认是执行配置；
    - `SessionBar` 和 `SessionCard`：Code Review 的块、待 Code Review 的标记；
    - `SubmissionRecord`：Code Review 记录；
    - `PendingAction`：`review_missing`；
    - `PromptsPage`：两项的默认配置。

**e2e（`apps/e2e`）**

- 新增 S22「接力」：
  1. 打开 Code Review 和验收，Code Review 的 effort 单独设成 `medium`；
  2. 执行会话的说明末尾是 `handoff` 段；
  3. 让它按消息里写明的命令写好文件、提交、`handoff`：回合结束后开出 `review` 会话，name、source、origin、`previousSessionId`、effort 都对，第一条消息与独立渲染的 Code Review 提示词逐字相同；
  4. 测试关掉 Code Review，用执行会话的凭据申请：被拒（`session_superseded`）；再打开；
  5. Code Review 会话第一个回合不交报告：`review_missing`；
  6. 让它交报告（带一张截图）：回合结束后开出验收会话，提示词里的 `reviewReport` 是这份报告；
  7. 验收会话交「通过」：`pending_acceptance`；
  8. 会话条依次是 `execution > review > acceptance`；
  9. `check-transcripts` 按各自的提示词核对。
- 再测一次：两个都关掉，`handoff` 返回 `no_follow_up`，消息里带自我验收的命令。
- S20、S21 跟着命令改名。
- `kb/docs/e2e-scenarios.md` 同步登记。

### 实施步骤

- [x] 1. **HTTP 契约**（单独提交）：`followUpRequest`、review 的字段、`FollowUpAgentSettings`、`ReviewBatch`、`Session.review`、来源、关注原因、活动类型、错误码。
- [x] 2. **Server 行为测试先行**，新文件 `apps/server/test/follow-ups.test.ts`：
  - 各种勾选组合下 `nextFollowUp` 的结果，以及会话说明里出现哪几段；
  - `handoff` 的登记和被拒的情况；
  - 开始时按当前设置决定开什么，`settings_changed` 时作废；
  - Code Review 会话交报告、只交一次、没交时 `review_missing`、交上后自动登记验收；
  - 三层的 Agent 配置；
  - 已启动的 Issue 修改执行配置和接力设置；
  - `acceptance.test.ts`、`self-acceptance.test.ts` 跟着改名。
- [x] 3. **迁移**：对拷贝演练，在 `migration.test.ts` 里断言。
- [x] 4. **Server 实现**：`follow-ups.ts`、`acceptance.ts`、`service.ts`、会话说明、提示词、Issue 规则、接口、`follow-up-agent-settings.ts`。
- [x] 5. **CLI**：`handoff`、别名、`review submit`、升版本号、编译。
- [x] 6. **Web 共用组件**：`AgentPicker`、`AgentPickerDialog`、`useAgentPresets`，替换三个弹层和找总结的选择，并补上故事。这一步单独提交，可以先合并。
- [x] 7. **Web 接力**：`SessionAgents`、表单、已启动 Issue 的设置、会话条和卡片、会话栏的 review、`SubmissionRecord`、待处理、提示词页的默认配置、假 Server 和故事。
- [x] 8. **e2e**：S22，S20 和 S21 跟着改。
- [x] 9. **文档**：
  - `kb/docs/server-api.md`：接力、Code Review、配置的三层、新接口、错误码、关注原因；
  - `kb/docs/storybook.md`、`kb/docs/e2e-scenarios.md`；
  - `apps/cli/AGENTS.md`：新命令和退回规则；
  - AGENTS.md：
    - 「用户写的内容原样发送」加上 Code Review 提示词（`origin: 'review'`）；
    - 「Agent 配置按会话保存」那条补一句「Issue 有执行、Code Review、验收三组默认，接力会话按 Issue 单独选的、提示词页、执行配置的顺序取」；
  - `kb/todo.md` 里 code review 那条链接，问过用户再勾（收尾时已问，等用户回复）。
- [x] 10. **实机验收**：按 `kb/docs/acceptance.md` 用 `pnpm stack`，Claude 和 Codex 交叉走一遍（比如 Claude 执行，Codex 做 Code Review，Claude 验收）：
  - 两个都勾，走 PRD 验收标准 4；
  - 不通过之后返工，走标准 9；
  - 观察 Code Review 会话会不会改出新问题，以及会不会忘了交报告；
  - 子设备在线时补跑标准 14；
  - 截图存到 `tmp/<日期>-follow-up-sessions/`。

实施记录（2026-10-27，协调总结（私有归档 2026-10-27-follow-up-sessions.md））：

- 迁移写了两份，不是一份：Server 拆成两段实施，①改列名、review 的配置列和 `follow_up_agent_settings`，②提交表加 `kind`。
- 审阅和实施中补了三条规则，都写在 `kb/docs/server-api.md`：
  - Code Review 会话交过报告后，可以用 `handoff` 重新申请下一环（登记被取消或作废后的恢复路径）；
  - 报告上传期间所在回合失败、被打断或撞到额度，报告照存，但不登记、不接力；
  - `POST /agent/v1/reviews` 的响应带 `followUp: { registered, next, message }`，没有下一环时 `message` 给出自我验收的用法，CLI 原样打印。
- 实机验收发现启动失败被显示成普通结束：Agent 初始化失败时，Dispatcher 先报 ended 再回启动失败，Server 跳过了失败回执。修在 Server 通用的启动收尾，所有新会话的启动路径都受益，并用故障注入实机复验过。
- 实机验收的结果：PRD 验收标准 1–7、9–12 满足；8、13 由自动测试守着；14 因为 Orbit 离线没做，记在 `kb/next-up.md`。真实 Agent 拿到 `no_follow_up` 和 `self_acceptance_off` 时，都按拒绝消息自己改了做法。三次 Code Review 都交了报告，但都没在代码里找到要修的问题，「Code Review 会不会改坏代码」还没有实机观察。

### 测试与验证

| PRD 验收标准 | 怎么验 |
|---|---|
| 1、2 | Storybook：`SessionAgents`、`AgentPicker`、`AgentPickerDialog`；Server：创建接口的默认值 |
| 3、4、5、6 | `follow-ups.test.ts`；e2e S22；实机 |
| 7 | `follow-ups.test.ts`（开始时按当前设置、`no_follow_up` 的消息）；e2e S22 的第二次 |
| 8 | `follow-ups.test.ts`；Storybook：`PendingAction` 的 `review_missing`；e2e S22 |
| 9 | `follow-ups.test.ts`（返工会话的 `nextFollowUp` 从头算）；实机 |
| 10 | `follow-ups.test.ts`（三层取值）；Storybook：`PromptsPage`；实机用 Codex 验收一次 |
| 11 | `follow-ups.test.ts`（已启动 Issue 的修改）；Storybook：`IssueFormPage`、`ExecutePlanDialog`、`NewSessionDialog` 的默认值 |
| 12 | Storybook：几个弹层和提示词页里都是 `AgentPicker` |
| 13 | `migration.test.ts` |
| 14 | 实机，只在 Orbit 在线时做；不在线时在总结里写明没做 |

### 风险与待定

- **Code Review 会话改坏了代码**：它有完整的权限，并且会提交。后面的验收会话能发现一部分问题；没勾选验收时，只能靠它自己的自我验收。实机时看它的改动范围，必要时在提示词里收紧（「只改有把握的问题」）。
- **主分支 Issue 的审查范围**：没有记录这个 Issue 从哪个提交开始，Code Review 只能从申请会话的记录和 `git log` 判断。如果实机发现它审到了别的改动，再考虑在 Issue 第一次启动时记下 HEAD（`issues.baseCommit`），这次不做。
- **会话说明是快照**：会话开出之后改了勾选，说明里的段落还是旧的。两个方向都由 Server 按当前设置兜住：
  - 原来有下一环、后来都关了：`handoff` 返回 `no_follow_up`，并附上自我验收的用法；
  - 原来没有、后来勾上了：会话照说明自我提交，被 `self_acceptance_off` 拒绝，拒绝消息让它改用 `handoff`。
  - 代价是多一个来回，Agent 是否照着拒绝消息去做，要在实机时看一次。
- **改名的面比较广**：`acceptanceRequest` 改为 `followUpRequest`，牵涉 Server、HTTP 契约、Web、e2e、假 Server。旧的 HTTP 路径保留别名，CLI 的旧命令也保留，所以设备上还没升级的 CLI 不受影响。
- **和 Issue 栏分区的实施撞车**：两边都改 `IssueColumn.tsx` 和 `AcceptanceRecord.tsx`，后合并的一方负责适配。如果分区的实施已经开始，先告诉用户，商量合并顺序。
- **共用组件替换得多**：五个地方换成 `AgentPicker`，涉及的故事断言要逐个改。这一步作为实施步骤 6 单独提交，有问题时可以单独回退。
