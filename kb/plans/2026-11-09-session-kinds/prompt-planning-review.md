---
created: 2026-11-09
tags:
  - planning
  - plan-review
  - reporter
  - prompts
  - cli
  - server
  - web
---

# B · 不用 plan mode 的规划进审阅

总 plan：[Issue 先选初始会话，做完之后的会话各自开关](index.md)。依赖 [A · 初始会话与后续会话](initial-and-follow-up-sessions.md)：规划会话、「规划」提示词、「执行」提示词和执行的配置都在 A 里。

## PRD

### 背景

A 期的规划会话一直以 plan mode 运行。有时你不想用 plan mode：想让 Agent 按项目的约定把 plan 写成仓库里的文件，或者想让 plan 按你自己写的「规划」提示词来写。不用 plan mode 时，Agent 写出的 plan 只是一个文件，进不了审阅页，没法批注、发回，也没有「执行」按钮。

### 目标

规划会话可以关掉 plan mode。关了之后 Agent 按「规划」提示词写 plan，Reporter 把写好的 plan 交上来，成为 Issue 的 plan 的一版。之后的审阅、批注、发回、执行都和 plan mode 一样。

### 功能与交互

#### 在哪关 plan mode

- Issue 的初始会话选「规划」时，配置卡片里的 plan mode 开关可以关。关了，首条消息一行写「按「规划」提示词生成，描述原样代入」，带提示词链接；时间线上这条消息写「按规划提示词生成的消息」。
- 所选 Agent 在设备上不支持 plan mode 时，开关自动关上、不能打开，写一句「这个 Agent 不支持 plan mode，用「规划」提示词」。这样的 Agent 也能选「规划」，不再被拦下。
- 新建会话的「规划」模板也能关 plan mode。关了，草稿填上「规划」提示词按这个 Issue 渲染出的内容，可以改。草稿没动过时，开关来回切换，草稿跟着在「空」和「规划提示词」之间换；改过草稿就不动它。
- 「规划」提示词页面上的说明改成「plan mode 关闭时，规划会话的第一条消息」。

#### Agent 写 plan，Reporter 交 plan

- 默认的「规划」提示词要求 Agent：先读代码、弄清需求，不改项目代码；把 plan 写成一个 Markdown 文件，放在 Issue 的工作目录里（项目有放 plan 的约定就照约定，没有就放在工作目录的 `tmp/` 下；放在工作目录以外的文件交不上来），写完结束回合，回复里写明文件路径。
- 回合结束后 Reporter 照常整理这一回合。它看到这一回合写好了 plan，就把 plan 文件交上来。
- 交上来后：
  - 文件的内容原样成为 Issue 的 plan 的新一版，和 plan mode 交的 plan 放在一起、连着编号；审阅页显示这份文件的路径。
  - Issue 出「等你审阅 plan」，和 plan mode 一样进「待你处理」、发推送和系统通知。
  - 这条规划会话不开 Code Review、验收；它这一回合的开发结论按 Reporter 的事实照记，但不触发后续会话。
- 这一回合没写出 plan（比如 Agent 在回复里问了你问题，或者只做了一半）：Reporter 不交 plan，照常是「回合结束」，等你回复。
- Reporter 失败：照旧显示「Reporter 没有回报：<原因>」和「重新回报」，重新回报时同样会交 plan。
- 只有关了 plan mode 的规划会话能这样交 plan。默认会话、设计会话、执行会话写出的 plan 文件不当成 plan。

#### 审阅、发回、执行

- 审阅页、plan 卡片和 plan mode 的完全一样：批注、整体意见、发回、执行，审阅页同样能在手机和桌面上用。
- **发回**：你的批注和整体意见拼成一条消息发给这条规划会话，时间线上标成代发的审阅意见。Agent 改好 plan 文件、结束回合，Reporter 再交一版。前一版标「已发送」。
- **执行**：另开一条执行会话，按「执行」提示词，用执行一行的配置（弹层里还能改），和 plan mode 的 plan 一样。规划会话照旧停下。
- 一版还在等你审阅时，你直接在规划会话里发了别的消息：这一版作废（标「已作废」），Agent 再写出 plan 时交新的一版。这和 plan mode 里回合被打断时一样。

#### 说法

- plan 卡片和审阅页在 plan 来源上加一行小字：plan mode 交的不写；Reporter 交的写「由 Reporter 从 <文件路径> 交上」。
- 动态：交上 plan 时记一条「交了 plan 第 N 版」，和 plan mode 一样。

### 不做的事

- 不支持一回合交两份 plan；同一回合 Reporter 交了几次，以最后一次为准（Reporter 的现有规则）。
- 不从别的会话（默认、设计、执行）识别 plan 文件。
- 不把 plan 文件的后续修改自动同步成新版本：只有 Reporter 交上的那一刻算一版。
- 不改 plan mode 规划的任何行为。

### 验收标准

- [x] Issue 初始会话选「规划」、关掉 plan mode 启动：第一条消息是「规划」提示词渲染的全文，描述原样在里面；会话不以 plan mode 运行。
- [x] Agent 写好 plan 文件、结束回合后，Issue 出「等你审阅 plan」并发推送；审阅页显示文件内容和「由 Reporter 从 … 交上」。
- [x] 批注后发回：规划会话收到一条代发的审阅意见；它改完结束回合后出现第 2 版，第 1 版标「已发送」。
- [x] 执行：开出执行会话，第一条消息按「执行」提示词生成，用执行一行的配置；规划会话停下。
- [x] 这一回合没写出 plan：没有新版本，Issue 是「回合结束」。
- [x] Agent 在设备上不支持 plan mode 时，「规划」照样能选，plan mode 开关关着、不能打开。
- [x] 新建会话的「规划」模板关掉 plan mode：草稿填上规划提示词的内容；草稿没改过时打开 plan mode，草稿变回空的。
- [x] 默认会话写了一个 plan 文件：不出现新的 plan 版本。
- [x] 一版在等审阅时直接给规划会话发消息：这一版标「已作废」。
- [x] plan mode 开着的规划会话：行为和升级前一样。

## Tech Design

### 现状

以下都是 A 期完成后的状态。

**plan 怎么进审阅**
- Claude 的 plan mode：ExitPlanMode 产生 `native: true` 的 plan 请求。
- Codex 的 plan mode：`domain/sessions/agent-plans.ts` 的 `applyAgentPlans` 在回合成功结束时，从本回合的事件里找 plan 候选，造一条 `native: false` 的 plan 请求，`requestId` 是 `plan_<seq>_<id>`。
- 两种请求都经 `ingest.ts` 的 `applyView` → `planVersionOf` → `issue-items.ts` 的 `addPlanVersion` 成为 Issue 的 plan 的一版。
- `activity-events.ts` 随后记 `plan_version` 动态；`waitingForUser === 'plan'` 时 `raiseAttention(…, 'plan')`，推送在 `push.ts`。
- `applyAgentPlans` 开头那段对**所有会话**生效：新回合开始（`turnActive === true`）或会话正常结束时，把还在等的非原生 plan 请求放进 `cancelledRequests`。所以「一版在等审阅时直接发消息，这一版作废」对非原生请求已经成立。

**发回与执行**
- 发回：`SessionService.reviseSelected` 调适配器的 `revisePlan`。
  - Codex 总是发一条 `origin: 'plan_review'` 的消息。
  - Claude 只在 `request.detached` 时发消息，否则 `respond` 一个 deny。Claude 不认识非原生请求的 requestId，Dispatcher 会回 `request_not_found`，请求被标成已取消。
- 执行：`executeSelected` 对非原生请求和原生请求一视同仁（`requireAlive`、`requireMainIdle`、`carryOut` → `prepareExecution`），A 期之后用执行一行的配置和「执行」提示词。

**Reporter**
- `domain/reporter.ts` 的 `reportable` 只认 `role === 'coding' && !planMode`，source 是做事、Code Review、验收、待合并的合并会话。
- `acceptance.ts` 的 `afterIdleTurn` 在本回合有工具调用、没有在等的请求时开 Reporter。
- Reporter 用 `vibench report` 交回报（`apps/cli/src/args.ts`、`submission.ts`），Server 端在 `http/agent.ts` 的 `readReport` 解析 multipart，`domain/reports.ts` 的 `stageReport` → `checkedFiles` 校验并暂存。
  - 所有文件的路径都要在会话的工作目录里（`checkedPath`）。
  - 不超过 1 MiB（`STORED_FILE_BYTES`）的文件必须上传完整内容。
- Reporter 正常结束后 `applyReport` 生效：
  - 交产物、验收和 Code Review 记录；
  - 用 `report-decision.ts` 的 `decide` 决定下一步：开 Code Review、开验收、`development_done` 或 `turn_end`。
- Reporter 的提示词里，回报命令的写法来自变量 `{{reportUsage}}`（`agent-access.ts` 的 `reportUsage(cli, source)`），自定义过的 Reporter 提示词也保留着这个变量。
- 规划会话的系统说明：`session-note.ts` 只在 `planMode` 时给 `cliUsage` 加「Vibench 替你保存 plan，不要另存到项目里」那段。

**A 期留下的限制**
- `createIssueBody`、`updateIssueBody`、`createSessionBody` 拒绝「规划且 plan mode 关」。
- 规划会话的首条消息总是描述原文。

### 方案

规划会话关了 plan mode，它的首条消息就由「规划」提示词渲染，带 `origin: 'planning'`。规划会话是会话行上 `purpose === 'planning'` 的会话。

Reporter 多一个参数 `--plan <path>`，只有「`purpose === 'planning'` 且 `planMode` 关」的会话能用。交上来的文件在 `applyReport` 里：
- 变成一条 `native: false`、`via: 'reporter'` 的 plan 请求，走和 Codex 的 plan 相同的 `planVersionOf` / `addPlanVersion`；
- 记 `plan_version` 动态，拉起 `plan` 关注；
- `decide` 对规划会话不开后续会话。

审阅、执行、作废都复用非原生 plan 已有的路径。只有 Claude 的 `revisePlan` 要改成对非原生请求发消息。

关键决策：

| 决策 | 理由 | 否决的备选 |
|---|---|---|
| Reporter 交 plan，造一条非原生 plan 请求 | Codex 的 plan 已经证明非原生请求能走完审阅、发回、执行、作废、推送；新代码只在「什么时候造」 | 新增一种不依附请求的 plan 版本：审阅页、执行、作废都按请求做，要另起一套 |
| 交 plan 在 `applyReport` 里做，不在 `stageReport` | Reporter 的现有规则：暂存的回报只在 Reporter 正常结束、主会话仍空闲且没有新输入时生效（`applicable`），同一回合交几次以最后一次为准 | 暂存时就加版本：Reporter 失败或被新消息作废时要撤回版本 |
| `--plan` 只在规划会话、plan mode 关时接受，其余报 422 | PRD：默认、设计、执行会话写的 plan 文件不当成 plan；规则看 `purpose` 和 `planMode`，不看会话名或文件名 | 让 Reporter 自己判断哪个会话的文件算 plan：不可控 |
| 交 plan 的说明写进 `reportUsage` 的返回值 | 用户自定义过的 Reporter 提示词也带 `{{reportUsage}}`，说明能到达；默认提示词不用改 | 改 `REPORTER_PROMPT_DEFAULT`：已自定义的账号收不到 |
| 规划会话的回报不开 Code Review、验收；交了 plan 时关注是 `plan`，没交时是 `turn_end` | PRD；`development` 照 Reporter 的事实记下，只是不触发后续会话 | 按 `development` 照常决定：规划会话写 plan 文件常被判成 done，会误开验收 |
| Claude 的 `revisePlan` 对非原生请求发消息，文字是 `composeRevision(review)`，不加「断开后」的引语 | 和 Codex 对非原生请求的写法一致；原来的 `respond deny` 会让请求变成已取消 | 给 Reporter 的 plan 单开一个发回接口：重复 |
| plan 来源记在请求数据上（`via: 'reporter'`），版本的视图从请求带出 | Claude 原生 plan 也有 `filePath`（`~/.claude/plans/…`），不能用「有没有文件路径」区分来源；放在请求上不用改 `issue_item_versions` 的表 | 版本表加列：要迁移，且和请求的数据重复 |

### 数据变动

不改表。

- `session_items` 里 plan 请求的 JSON 多一个可选字段 `request.via`，取值 `'reporter'`，旧行没有，就是 Agent 交的。
- `session_report_files.role` 是 text 列，多一个取值 `plan`。
- `session_reports.outcome` 是 JSON 列，`ReportDecision` 的 attention 多一个取值 `plan`。
- 请求的 `toolName` 是 `'Plan'`，`requestId` 是 `plan_report_<reportId>`：每次回报的 id 唯一，同一版重新回报不会撞号。

`packages/http`：
- `agent.ts`：`AgentReportManifest` 加 `plan?: AgentSubmissionEntry`。
- `requests.ts`：plan 请求（`{ kind: 'plan'; native; plan? }`）加 `via?: 'reporter'`。
- `items.ts`：`IssueItemVersion` 加 `via?: 'reporter'`。
- `ActivityDataByKind['plan_version']` 不变。

`API_VERSION` 23 → 24：版本视图和请求视图加了字段。`api-contract.ts` 的 `API_SESSION_KINDS` 补一句，然后 `pnpm api:contract --record --base HEAD`。

CLI 0.10.0 → 0.11.0：`apps/cli` 加 `--plan`，按 `apps/cli/AGENTS.md` 升版本号。旧 CLI 不认识 `--plan` 会报参数错误，Reporter 照错误改正、不交 plan，这回合就落到「回合结束」。CLI 随 Server 自我升级（只升不降），Reporter 的第一条命令 `vibench issue` 就会触发升级。

### 逻辑变动

**CLI**（`apps/cli`）
- `args.ts`：`--plan <file.md>`，最多一个；用法说明加一行「--plan is only for a planning session without plan mode」。
- `submission.ts`：
  - `--plan` 的文件走和 `--report` 相同的检查（存在、是普通文件、`.md`、不超过 `MAX_REPORT_BYTES`）；
  - 清单里放在 `reviewReport` 之后、`evidence` 之前；
  - 名字不进保留名单（plan 不当产物）。
- 测试：`test/args.test.ts`、`test/submission.test.ts`。

**Server**
- `http/schemas.ts`：去掉 A 期「规划必须开 plan mode」的两处 refine（Issue 和新建会话）。
- `http/agent.ts`：`reportSchema` 加 `plan: entrySchema.optional()`；`readReport` 按清单顺序取出 `plan`（`report`、`reviewReport`、`plan`、`evidence`、`artifacts`）。
- `domain/reports.ts`：
  - `ReportInput` 加 `plan?: SubmittedFile`。
  - `checkedFiles`：
    - `input.plan` 存在时要求 `subject.purpose === 'planning' && !subject.planMode`，否则 422「--plan 只用于不开 plan mode 的规划会话」；
    - 文件名以 `.md` 结尾、大小不超过 `MAX_REPORT_BYTES`、内容是合法 UTF-8 且不为空白；
    - role 为 `plan`。路径照旧过 `checkedPath`。
  - `applyReport`：
    - 在 `decide` 之前，有 `plan` 文件时调新函数 `applyPlan(tx, subject, report, file, timestamp, events)`。它造请求数据 `{ kind: 'request', requestId: 'plan_report_<id>', toolName: 'Plan', input: {}, state: 'pending', request: { kind: 'plan', native: false, via: 'reporter', plan: { plan: <内容>, planFilePath: <绝对路径> } } }`，然后：
      - `addPlanVersion` 加版本；
      - `insertItem(…, { issueItemVersionId })` 插进时间线；
      - `versionAdded`、`itemCreated` 事件；
      - `recordActivity('plan_version', …)`；
      - 返回动态 id，作为 `plan` 关注的 `activityId`。
    - 插入请求的这段和 `ingest.ts` 的 `applyView` 里「先版本、后条目」一样，抽成 `issue-items.ts` 或 `sessions/plan-requests.ts` 里的共用函数，两处都调它。
    - `decide` 的参数多 `plan: boolean`（`DecisionReport`）和 `planning: boolean`（`DecisionContext`，`purpose === 'planning' && !planMode`）。
- `domain/report-decision.ts` 的 `decide`：在 `acceptance === 'done'` 那一段之后、`source === 'acceptance'` 之前加 `if (context.planning) return report.plan ? { attention: 'plan' } : { attention: 'turn_end' }`。规划会话交了验收（`acceptance: 'done'`）照旧算验收结论：Reporter 的事实优先，这条规则不变。
- `domain/agent-access.ts`：`reportUsage(cli, kind, planning = false)`。`planning` 时：
  - 命令行多 `[--plan <path>]`；
  - 后面接一段说明：「This is a planning session. If this turn wrote or updated the plan file the first message asked for and ended with the plan ready for the user to review, submit it with --plan <path>. If the turn asked the user questions or left the plan unfinished, do not submit --plan. Development is none.」
- `domain/prompts.ts` 的 `reporterValues`：`reportUsage(cli, session.source, isPlanning(session))`，`sessionKind` 已在 A 期按 `purpose` 写成 `planning session`。
- `agents/claude/adapter.ts` 的 `revisePlan`：
  - `!request.request.native` 时返回 `{ type: 'message', text: composeRevision(review), origin: 'plan_review' }`；
  - 原生请求的两条分支不变。
- `domain/sessions/launch.ts` 的 `prepareStart`：规划且 `!issue.planMode` 时，首条消息用 `planningPrompt(tx, userId, issue, description)` 渲染，带 `origin: 'planning'`，会话行 `planMode: false`。
- `domain/session-templates.ts` 的 `render('planning')` 照旧返回渲染好的文字（A 期 Web 没用），`planMode` 由请求决定。
- `domain/sessions/service.ts`：
  - `createSelected` 收到 `purpose: 'planning'` 且 `planMode: false` 时，消息就是请求里的文字，不再渲染（用户可能改过草稿），`origin` 不加：这是用户发的；
  - `startSelectedIssue` 的 plan mode 检查照 A 期，只在规划且开 plan mode 时检查能力。
- `domain/issues.ts` 的 `preview`：规划且 plan mode 关时返回规划提示词的渲染结果和 `origin: 'planning'`。
- `domain/session-note.ts`：不变。plan mode 关的规划会话不带「Vibench 替你保存 plan」那段，plan 写在工作目录里正是规划提示词的要求。
- `domain/issue-items.ts` 的版本视图：从关联的请求带出 `via`（已经 join 了请求的 `requestState`，再取 `request.via`）。

**Web**
- `features/issue/InitialSession.tsx`：
  - 规划的 plan mode 开关可以关；
  - 所选 Agent 的 `capabilities.planMode === false` 时开关关着、禁用，并显示「这个 Agent 不支持 plan mode，用「规划」提示词」；
  - 切换 Agent 回到支持的 Agent 时不自动打开（保持用户上一次的值，除非是因为不支持才被关的：记一个 `planModeForced` 状态，恢复时打开）。
- `lib/initial-session.ts`：首条消息一行，规划关 plan mode 时写「按「规划」提示词生成，描述原样代入」。
- `features/issue/SessionAgents.tsx` 的 `sessionAgentsProblem`：不再因为不支持 plan mode 而拦下规划（关着开关就不查）。
- `features/session/NewSessionDialog.tsx`：
  - 「规划」模板下 plan mode 开关可以关；
  - 关时草稿换成模板渲染出的文字，开时换回空；
  - 记一个「草稿是否改过」（与当前自动填入的文字比较），改过就不再替换。
- `features/timeline/PlanCard.tsx` 和 `features/plan-review/`（审阅页）：`via === 'reporter'` 时在来源处加一行「由 Reporter 从 <文件路径> 交上」。
- 假 Server：
  - `fake-server/` 的 plan 版本支持 `via`；
  - `src/storybook/fixtures.ts` 加一个 Reporter 交的非原生 plan（等审阅、已发送、已作废三种）；
  - `reports` 支持 `plan` 文件。

### 实施步骤

- [x] 1. `packages/http`：清单、请求、版本视图的类型；`API_VERSION` 24、合约指纹（单独提交，说明原因）。
- [x] 2. CLI `--plan`、版本 0.11.0，测试；`pnpm --filter @vibench/cli build`。
- [x] 3. Server 回报：`checkedFiles`、`readReport`、`applyReport` 的 `applyPlan`、共用的插入函数、`decide`；先写 `reports.test.ts`、`report-decision.test.ts` 的行为测试。
- [x] 4. Server 提示词与开会话：`reportUsage`、`prepareStart` 用规划提示词、新建会话、预览；去掉 A 期的 refine。
- [x] 5. Claude 的 `revisePlan` 非原生分支，`agents/claude` 的测试。
- [x] 6. Web：初始会话的开关与能力、新建会话的草稿切换、plan 卡片和审阅页的来源，故事和断言。
- [x] 7. 文档：`kb/docs/agent-messages.md`（`planning` origin、Reporter 的 `--plan` 说明）、`kb/docs/server-api.md`（plan 版本的来源、回报的 `--plan`）、`kb/docs/web/workbench.md`（plan 来源一行）、`kb/docs/acceptance.md`（新走查步骤）。
- [x] 8. 收尾：改到的包各跑一次 `pnpm test`，根目录 `pnpm typecheck`，按下面的走查对着真实 claude 和 codex 各走一遍。

### 测试与验证

行为测试：

| 验收标准 | 测试 |
|---|---|
| 规划关 plan mode 启动 | `session-flow.test.ts`：首条消息等于规划提示词渲染结果、origin `planning`、会话 `planMode` false、附件已换路径 |
| 交 plan → 等你审阅 | `reports.test.ts`：规划会话交 `--plan`，生效后出现 plan 第 N 版（内容等于文件、`filePath` 是绝对路径），时间线多一条非原生 plan 请求，Issue 的关注是 `plan`，动态有 `plan_version`，没有开 Code Review、验收 |
| 发回出第 2 版 | `plan-review.test.ts`：Claude 会话里非原生请求发回，Dispatcher 收到 `session.message`（不是 `session.answer`），origin `plan_review`；下一次回报交 plan 后第 1 版是已发送、第 2 版等审阅 |
| 执行 | 同上：非原生请求执行，开出执行会话，首条消息按执行提示词、配置是执行一行 |
| 没写出 plan | `report-decision.test.ts`：规划会话不交 plan 时是 `turn_end`，`development: 'done'` 也不开后续会话 |
| 不支持 plan mode 的 Agent | Server：`initialKind: 'planning'`、`planMode: false` 的 Issue 用没有 plan mode 能力的 Agent 能启动；Web 故事 `InitialPlanningNoCapability` |
| 新建会话的规划模板 | Web 故事 `PlanningTemplatePlanModeOff`：关开关草稿填入、再开变空、改过之后切换不动草稿；Server：请求里的文字原样发送、无 origin |
| 默认会话交 plan | `reports.test.ts`：默认、设计、执行、plan mode 开的规划会话交 `--plan` 都是 422 |
| 作废 | `plan-review-requests.test.ts` 补一条：Reporter 交的请求在新回合开始时变已取消，版本标已作废 |
| plan mode 规划不变 | 现有的 plan mode 测试全部不改、照常通过 |

CLI：`--plan` 解析、清单顺序、非 `.md` 和超过 1 MiB 的本地报错。

Web 故事：
- `IssueFormPage.stories.tsx` 加 `InitialPlanningOff`、`InitialPlanningNoCapability`；
- `NewSessionDialog.stories.tsx` 加 `PlanningTemplatePlanModeOff`；
- `PlanCard.stories.tsx` 与审阅页的故事加 `ReporterPlanPending`、`ReporterPlanSent`、`ReporterPlanVoid`，断言「由 Reporter 从 … 交上」。

截图看故事，存到 `tmp/2026-11-09-prompt-planning-review/`。

对着真实 Agent 的走查（`pnpm stack`，按 `kb/docs/acceptance.md`）：
- 新增一步「不用 plan mode 的规划」：
  1. 建规划、关 plan mode 的 Issue；
  2. 等 Reporter 交上 plan，核对审阅页的内容和来源一行；
  3. 批注发回，核对 claude 收到的消息（`pnpm session:inspect`）和第 2 版；
  4. 执行，核对执行会话的首条消息和配置。

  Claude Code 和 Codex 各走一遍。
- 第 15 步「审阅 plan：批注、发回、执行」照旧走一遍，确认 plan mode 不受影响。

### 风险与待定

- **Reporter 判断「plan 写好了」靠提示词**：Agent 回复里问问题、同时也写了半份 plan 时，Reporter 可能照样交。交了也只是多一版待审阅，你可以发回；走查时多看几种回合。
- **规划会话里直接让 Agent 动手**：你在规划会话里说「直接做吧」，Agent 改了代码，这一回合也不开 Code Review、验收（规划会话的规则）。PRD 让你用「执行」开执行会话，这里不另做识别；如果实际常这样用，再考虑「交了 plan 之后的回合恢复做事会话的规则」。
- **plan 文件在 Agent 之后又被改了**：版本内容是交上那一刻的快照，审阅页显示的就是它；执行会话收到的也是快照，不是磁盘上的新内容（PRD「不做的事」）。
- **Codex 的 plan mode 关时**：Codex 规划会话不开 plan mode 就和其他做事会话一样跑，`applyAgentPlans` 不会造 plan 候选（它只在 `planMode` 时找），不会和 Reporter 交的重复。
