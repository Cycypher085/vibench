---
created: 2026-12-09
tags:
  - issue
  - refactor
  - kanban
---

# 解耦：看板和 Issue 执行会话各成一个旁路的功能

总 plan 在 [index](index.md)。这一期是重构，没有新功能。它依赖 runtime-layering 第 6 期（`kb/plans/2026-12-07-runtime-layering/issue-on-sessions.md`）先做完：真正被它挡着的是 Issue 执行会话那一半（第 6 期要删掉旧的会话模块，在那之前拆表要做两遍）；看板那一半技术上不依赖它，放在一起是为了只动一次 Issue 表。

## PRD

### 背景

Issue 原来是工作的载体，所以它身上长满了为「在 Issue 上直接跑 Agent 会话」服务的东西：十种状态，六种类别，规划、执行、验证各一套 Agent 和模型的设置，plan mode、工作区、任务分支，关注和搁置，排队。Issue 的状态一变，Server 还要统一去改它的类别。

产品的重心换成 Project 和 Coordinator 之后（[index](index.md)「背景」），Issue 是轻的记录。在 Issue 上跑会话和看板都还要留着，但它们不该再压在 Issue 这个核心的数据结构上。

### 目标

做完以后：

- Issue 本身只有它自己的东西：编号、标题、描述、附件、来源、三个状态、「准备做」、依赖、动态。
- 看板是一个独立的功能：有自己的数据、自己的逻辑、自己的页面，基于 Issue 工作。
- Issue 执行会话是一个独立的功能：在 Issue 上启动会话、阶段、plan 审阅、独立验证、合并、排队，都在它里面；它有自己的状态。
- 以后改 Issue、改 Deck，不用碰这两样；这两样出了问题，不影响 Issue 和 Deck。

### 必须保持不变的

用户看得到的行为一样都不变：

- 看板照原样能看、能拖。
- 已经带着会话的 Issue，它原来的页面、Workbench、会话、plan 审阅、验证、合并、排队照原样工作。
- 已有的数据都在：每个 Issue 的会话、状态、类别、关注、产物。
- 推送和通知的内容不变。

变的只有一处，而且是 [deck](deck.md) 要的：Issue 自己的状态对外只有三个值。原来十种状态说的事，在 Issue 执行会话那一边照旧看得到。

### 不做的事

- 删掉 Issue 执行会话的任何功能，或者给它加功能。
- 改看板的玩法。看板的列以后怎么和三个状态、「准备做」对应，另外再定。
- 重新设计 Workbench。

### 验收标准

1. Issue 的主表上没有类别，没有执行的状态，没有 Agent、模型、验证、关注、搁置的列。
2. 把一个草稿 Issue 在看板上从 Backlog 拖到 To Do，Issue 本身的数据一个字都没变。
3. 一个带着会话、正在等用户审阅 plan 的 Issue：Issue 的状态是 `open`；在它原来的页面上看到的仍然是等审阅。
4. 重构前后，对同一份真实数据导出每个 Issue 在旧页面上显示的状态牌、类别和关注，逐个相同。
5. 现有的 e2e 检查全部通过，没有改它们的期望。

## Tech Design

### 方案

三样东西分开：

- **Issue**：核心。只管自己的字段和动态。
- **看板**：读 Issue，自己存「哪个 Issue 在哪一类」。
- **Issue 执行会话**：读 Issue，自己存执行的状态和设置，自己管会话、阶段、关注、排队。

关键决策：

- **方向反过来。** 现在是 Issue 的状态一变，Server 去改它的类别（`apps/server/src/domain/categories.ts`）。之后是看板和执行会话读 Issue、订阅它的变化，Issue 不知道它们存在。
- **原来的十种状态归 Issue 执行会话**，是它自己的执行状态。Issue 的三个值和它的对应：没启动过的是 `open`；启动了没结束的也是 `open`；确认完成的是 `done`；取消的是 `dropped`。
- **Issue 被关和执行会话的关系按零约束的准则办**（[index](index.md) 的 K1、K2）：Issue 的状态是 Issue 自己的事，执行会话结束可以去关 Issue，但 Issue 被别人关了不会反过来强行结束会话。具体到每种情况怎么显示，实现时列出来问用户。
- **逻辑收进一个模块。** 现在散在 Server 各处、按 Issue 写的规则（主分支持有与排队、空闲释放之外的会话规则、关注的升降、类别的同步）归到 Issue 执行会话的模块里；根目录 `AGENTS.md` 里对应的几条硬约束挪到那个模块的 `AGENTS.md`。

### 数据变动

原则，不是方案（迁移方案开工前对着那时的表写）：

- Issue 主表留下的列：编号、Project、标题、描述、状态（三个值）、`planned`、创建和更新的时间、结束的时间。来源现在不是一列，记在 `created` 那条动态里（见 [deck](deck.md)「数据变动」）。
- 挪到 Issue 执行会话的表（2026-12-09 对着 `apps/server/src/db/schema.ts` 核过，`issues` 表有五十来列，下面是除了留下的和类别之外的全部）：
  - 设备、任务分支、工作区。
  - 五套 Agent、provider、模型、Effort：初始会话的、执行的、验证的、Code Review 的、合并的。
  - 初始会话的类型、设计用的 skill、plan mode、额外要求、验证的方式、自动 Code Review、自动合并、Claude 运行方式的覆盖。
  - 执行的状态、错误原文。
  - 关注的各列（原因、从什么时候起、推送到哪、关联的动态和报告、备注）和搁置的两列。
  - 合并和主分支的标记：进 To Merge 的时间、主分支放开和收回的时间。
- 挪到看板的表：Issue 属于哪个类别。类别本身的表归看板。
- **两张混着存的表要剖开，不只是搬列**：
  - Issue 的条目表（`issueItems`）里，附件是 Issue 自己的，plan 和产物是执行会话的。
  - Issue 的动态（`issueActivities`）三十多种里，Issue 自己的只有创建、修改、评论、关和重新打开几种，其余（会话启动、提问、plan、额度、验证、Code Review、产物、排队、主分支、worktree）都是执行会话的。动态在界面上是一条时间线，剖开之后旧页面要能照原样合着显示。
- 另有十来张表本来就只属于执行会话（会话、worktree、排队、选择、提交、报告等），不用拆，归到那个模块名下。
- 迁移是不可逆的那一类：先备份，分步做，每步之后旧页面上显示的东西要和之前逐个相同（验收标准 4）。dev 的 Server 启动时执行迁移，改之前读 `apps/server/AGENTS.md`「迁移」。

### 接口变动

- Web 和 Server 之间，Issue 的结构拆成两层：Issue 本身（三个状态、`planned`），和可选的执行会话那一部分（原来的状态、关注、设置）。要加 `API_VERSION`。
- Deck 只用第一层。原来的 Issue 页和 Workbench 两层都用。
- 命令行客户端读 Issue 的输出会跟着变，要看兼容旧 Server 的规则（`apps/cli/AGENTS.md`「版本号」）。

### 风险与待定

- **范围大。** Issue 表有五十来列，另有两张混着存的表要剖开，引用它们的地方遍布 Server、Web、CLI、e2e。要先把引用按「Issue 本身的」和「执行会话的」分一遍，才知道这一期有多大，可能要再拆。
- **和 runtime-layering 第 6 期的边界。** 第 6 期把 Issue 的会话改到会话包上，这一期动 Issue 表。两期连着做时，中间那一刻的代码要能发布。
- **看板的列和三个状态的对应没有定。** 这一期只搬数据、不改玩法，所以原来「类别跟着状态变」的规则原样搬进看板自己的逻辑里。
- **live 的数据。** live 暂停使用期间做最合适；迁移 live 之前照 `kb/docs/deployment.md` 备份。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

2026-12-13 对着 `af6a14c8` 的代码和 dev 库（只读）核过。runtime-layering 第 6 期已上线，旧会话模块已删；[issue-access](../coordinator/issue-access.md) 已发布。下面的行号和数量开工时再看一眼，分类不会变。

下文的叫法：**Issue 本身**指 Issue 自己的字段和动态；**执行**指「Issue 执行会话」这个功能（代码目录 `apps/server/src/domain/issue-sessions/`，已经有）；**看板**指类别和 Issue 在哪一列。「执行会话」在术语表里已经是「执行一版 plan 的那条会话」（`source: execute`），所以功能名一律写全「Issue 执行会话」，表和类型用 `run`（`issue_runs`、`IssueRun`）。

#### `issues` 表的 53 列

`sqlite3` 查 `pragma_table_info('issues')` 是 53 列，下表每一列都在。

| 归属 | 列 | 数量 | 之后在哪 |
|---|---|---|---|
| Issue 本身 | `id`、`projectId`、`number`、`title`、`description`、`createdAt`、`updatedAt`、`endedAt` | 8 | 留在 `issues` |
| 看板 | `categoryId` | 1 | `kanban_placements.categoryId` |
| 执行：在哪跑 | `deviceId`、`taskBranch`、`workspace` | 3 | `issue_runs` |
| 执行：初始会话 | `agent`、`provider`、`model`、`effort`、`initialKind`（库里列名 `initial_kind`）、`designSkills`（`design_skills`）、`planMode`、`extraRequirements` | 8 | `issue_runs` |
| 执行：执行 plan 用的 | `executeAgent`、`executeProvider`、`executeModel`、`executeEffort`（库里 `execute_*`） | 4 | `issue_runs` |
| 执行：验证 | `verificationMode`、`verificationAgent`、`verificationProvider`、`verificationModel`、`verificationEffort` | 5 | `issue_runs` |
| 执行：Code Review | `autoReview`、`reviewAgent`、`reviewProvider`、`reviewModel`、`reviewEffort` | 5 | `issue_runs` |
| 执行：合并 | `autoMerge`、`mergeAgent`、`mergeProvider`、`mergeModel`、`mergeEffort`、`toMergeAt` | 6 | `issue_runs` |
| 执行：Claude 运行方式 | `claudeRuntimeOverride` | 1 | `issue_runs` |
| 执行：状态 | `status`、`errorText` | 2 | `issue_runs` |
| 执行：关注 | `attentionReason`、`attentionSince`、`attentionPushedSince`、`attentionActivityId`、`attentionReportId`、`attentionNote` | 6 | `issue_runs` |
| 执行：搁置 | `shelvedReason`、`shelvedAt` | 2 | `issue_runs` |
| 执行：主分支 | `mainReleasedAt`、`mainReclaimedAt` | 2 | `issue_runs` |

8 + 1 + 44 = 53。

归属不清、要单独说的：

| 列或表 | 为什么不清 | 怎么办 |
|---|---|---|
| `status` | 十个值里 `done`、`cancelled` 说的是 Issue 结束了，其余八个说的是执行走到哪 | 十个值原样留在 `issue_runs.status`，是执行自己的状态；`issues` 新加 `state`（三个值）。对应见「逻辑变动」第 3 节 |
| `endedAt` | 现在只有一个，既是「Issue 什么时候结束的」，又被 Workbench 用来算「最近 14 天结束的」（`domain/workbench.ts:21`） | 两边各一份：`issues.endedAt` 是 Issue 关的时间，`issue_runs.endedAt` 是执行结束的时间。迁移时两边都抄旧值 |
| `updatedAt` | 现在兼做整份 Issue 数据的版本号：关注、排队、worktree、plan 删除等十来处为了让 Web 收下新数据去改它（`nextUpdatedAt`）；Web 用它丢掉旧的推送、给列表排序、判断表单有没有被别处改过（`apps/web/src/lib/sync.ts:495,1154`、`issue-list.ts:140`、`form-dock.ts:99`） | `issues.updatedAt` 只在 Issue 本身变的时候变；整份数据的版本号单独存（`issue_revisions`），接口上叫 `revision`。见「逻辑变动」第 4 节 |
| `updatedAt`（续）：Server 自己也读它 | 四处：项目列表的「最近活动」取每个项目里最大的那个（`domain/projects.ts:64`，决定 `ProjectSummary.lastActivityAt` 和项目的排序）；启动前准备 worktree 是异步的，回来时比一下它变没变，变了就拒绝启动（`issue-sessions/service.ts:499-511`、`worktrees.ts:78-110`）；`/agent/v1` 的 Issue 列表把它当 `updatedAt` 给出去（`agent-api.ts:46`）；清空会话时拿它算新的时间（`removal-scope.ts:116`）。另有两处**故意不推进它**就发 `issue.updated`：只是看了一眼 worktree（`worktrees.ts:328`，为了列表不因为有人打开 Issue 就挪位置；契约里写着 `checkedAtOnly`）、排队位置变了（`queue-pump.ts:135`） | 这四处都改成读版本号，值和现在逐个相同；版本号只在现在推进 `updatedAt` 的地方推进，那两处照旧不推进。见第 4 节 |
| `extraRequirements` | 是给验证用的验收要求（执行的），但 `created`、`edited` 两种动态的快照里记着它 | 列归执行；动态里的照旧记，Issue 本身不解释这个字段 |
| `deviceId`、`taskBranch` | 看着像 Issue 的属性 | 只有启动会话、建 worktree 时用，归执行 |
| `issue_dependencies`（依赖） | PRD 定了依赖是 Issue 本身的；但界面上依赖项旁边显示的是它的执行状态（`IssueGlance.dependencies[].status`） | 表归 Issue 本身；依赖项的状态由合成视图去执行那边读 |
| `files`（文件层） | 附件的文件是 Issue 本身的，提交和产物的文件是执行的，都在这一张表里，`issueId` 是清理没人指向的文件用的（`domain/files.ts` 的 `deleteUnreferencedFiles`） | 不拆。它是两边共用的底层存储，留在 `domain/files.ts`，三张表（附件、item 版本、提交）谁指向它由它自己查 |
| `attachment_uploads` | 附件保存前的暂存；Coordinator 的附件也从这里搬走 | 归 Issue 本身，不动 |

#### `issue_items` 和 `issue_item_versions`

| `type` | 归属 | 用到版本表的哪些列 |
|---|---|---|
| `attachment` | Issue 本身 | 只有一个版本：`fileId`、`createdAt`；`content` 等 plan 的列都空着（`domain/attachments.ts:130-141`） |
| `plan` | 执行 | 全部（`content`、`filePath`、`sessionId`、`requestId`、批注、决定、`executionSessionId`、`endedAs`、`artifactVersions`） |
| `artifact` | 执行 | `fileId`、`sessionId` |

附件的 ID（`ii_…`）出现在接口上（`IssueAttachment.id`，保存草稿时 `IssueInput.attachments` 传回来），要原样保留。`GET /api/issues/:id/items` 现在把附件也当 item 列出来（`listIssueItems` 不分类型），契约里也这样写着（`api-contract.ts:72` 的 `itemTypes`）。Web 的页面只用 `plan` 和 `artifact`（`use-session-removal.tsx:36`、`IssueMeta.tsx:396`、`plan-artifacts.ts:27`）；命令行的材料树读附件走的是 `attachmentFiles`，不经 item；附件没有 `issue.item.updated` 推送。

把附件当 item 的地方：

- Server 的三条测试断言 `/items` 里有 `type: 'attachment'`：`test/attachments.test.ts:226`、`test/invariants-removal-contents.test.ts:141`、`test/session-removal.test.ts:106`。
- `packages/http/test/agent-verification.test.ts:97` 断言 `IssueItemType` 有三个值。
- Web：`test/sync.test.ts:1397`；假 Server 把附件存成 item（`src/storybook/fake-server/` 的 `attachments.ts`、`files.ts`、`issue-tree.ts`，`scenes/workbench.ts:264`）。
- `apps/e2e/src/hosted/plan-seed.ts:36-47` 用原生 SQL 直接查 `issue_items` 里 `type = 'attachment'` 的行，再把它改成 `artifact`（托管检查 `hosted-sandbox`、`hosted-changes` 用它造数据）。

#### `issue_activities` 的 34 种动态

行上除了 `kind` 和 `data`，还有 `sessionId`、`sessionItemId`（指向会话里的一条）和 `attentionSince`、`attentionUntil`、`attentionOutcome`（这条动态引起的关注从什么时候到什么时候、怎么了结的）。后三列是关注的东西，属于执行。

| 归属 | 种类 | 谁记的 |
|---|---|---|
| Issue 本身 | `created` | `domain/issues.ts` 的 `createDraftInTx`；导入脚本 |
| Issue 本身 | `edited`（改了标题、描述、依赖、附件的） | `IssueService.update` |
| Issue 本身 | `comment` | `domain/comments.ts`；`sessionId` 永远是空 |
| Issue 本身 | `issue_created`（这个 Issue 的会话建了另一个 Issue，记在来源 Issue 上） | `createDraftInTx` |
| Issue 本身 | `accepted`（`stage` 不是 `to_merge` 的）、`cancelled`、`reopened` | `issue-sessions/lifecycle.ts` |
| 执行 | `edited`（只改了执行设置的：Agent、模型、工作区等） | `IssueService.update`；`domain/worktrees.ts:104`（改成 worktree） |
| 执行 | `accepted`（`stage: 'to_merge'`：确认通过但分支没合，Issue 没有关） | `lifecycle.ts` 的 `enterToMerge` |
| 执行 | `shelved` | `IssueService.shelve` |
| 执行：会话 | `session_started`、`plan_executed`、`interrupt`、`error`、`session_interrupted`、`agent_reply`、`user_message`、`question` | `issue-sessions/launch.ts`、`commands.ts`、`reactions/` |
| 执行：plan | `plan_version`、`plan_deleted`、`plan_version_deleted` | `domain/reports.ts`、`plan-removal.ts` |
| 执行：额度 | `usage_limit`、`usage_limit_continued`、`usage_limit_auto_cancelled` | `issue-sessions/` |
| 执行：验证与 Code Review | `verification_requested`、`verification_submitted`、`verification_plan_uploaded`（只有旧数据）、`review_requested`、`review_submitted` | `domain/reports.ts` |
| 执行：产物 | `artifacts_submitted`、`artifacts_deleted` | `reports.ts`、`submission-removal.ts` |
| 执行：排队与主分支 | `queued`、`dequeued`、`main_released`、`main_reclaimed` | `domain/queue.ts`、`main-branch.ts` |
| 执行：worktree | `worktree_fast_forwarded` | `domain/worktrees.ts:282` |

Issue 本身 7 种（其中 `edited`、`accepted` 按内容分到两边），只归执行的 27 种，合起来 34。这个分法和代码里已有的一处一致：清空会话回到草稿时，留下的正是 `sessionId` 为空的 `created`、`edited`、`comment`、`issue_created`（`issue-sessions/removal-scope.ts:232`），`accepted`、`cancelled`、`reopened` 连同其余的一起删掉。

三处跨着边界的：

- **只改了执行设置的 `edited` 归执行，但清空会话时它也留着**：`removal-scope.ts:232` 留的是所有 `sessionId` 为空的 `edited`，不分改了什么。所以「清空会话时执行删掉自己的全部动态」不成立，见「逻辑变动」第 3 节。
- **`reopened` 是 Issue 本身的动态，但关注挂在它上面**：重新打开时置关注 `reopened`，区间写在这条动态的 `attentionSince` 上（dev 库里就有一条）。关注了结时这一行的 `updatedAt` 也跟着推进（`attention.ts:106-111`），Web 靠它分辨哪份更新（`sync.ts:1123`）。
- **同一个事务里两边各记一条，时间戳相同**：结束一个排队中的 Issue 先记 `dequeued`（执行）再记 `accepted`（Issue 本身）；搁置先记 `shelved`（执行）再记 `comment`（Issue 本身）。现在靠同一张表的 `rowid` 排先后（`listActivities` 按 `createdAt`、`rowid`）。

#### 本来就只属于执行的表

`sessions`、`session_items`、`session_reports`、`session_report_files`、`submissions`、`submission_files`、`issue_worktrees`、`issue_queue`、`removed_plan_requests`、`issue_choices`、`follow_up_agent_settings`，以及会话包的代理表（`as_replica_*`、`as_commands`）。不拆，归到执行名下；它们指向 `issues.id` 的外键照旧。

#### 引用它们的地方

数量是正则数的，当量级看。

| 位置 | 引用 | 量 |
|---|---|---|
| Server `src/` | 直接用 `issues` 表的文件 | 32 个 |
| | 写状态：`setIssueStatus`（`domain/categories.ts`），同时改类别 | 11 个文件调用 |
| | 直接 `update(issues)` | 15 个文件，其中约 10 处只是为了把 `updatedAt` 往前推 |
| | 发 `issue.updated` 推送（`queries.ts` 的 `issueView` 现算整份） | 约 40 处 |
| | 合成读取：`views.ts` 的 `toIssueView`、`workbench.ts`、`IssueService.listByProject`、`agent-api.ts`、`push.ts` | 5 处 |
| | 读动态表的：`activities.ts`（`listActivities`、`toActivityView`、`activityUpdated`）、`agent-api.ts:359` 的 `agentActivity`（给 `/agent/v1`，按 `createdAt`、`id` 取最近若干条） | |
| | 发 `issue.activity.updated`：都经 `activities.ts` 的 `activityUpdated` 现算整条（含关注区间和指向的会话内容），调用方在 `attention.ts`、`issue-sessions/commands.ts` 和 `reactions/` 下 5 个文件 | |
| | `push.ts` 的 `noticeFor` 用 `listWorkbench` 取卡片来拼通知内容；`attentionPushedSince` 也在这个文件里写 | |
| Server `test/` | 共 306 个文件；直接读写 `issues` 表的约 48 个，断言 Issue 状态的约 114 个、关注的约 98 个、`categoryId` 的 28 个 | |
| Server `src/cli/` | `dev-to-live.ts`（导出整行，没有格式版本号；`import-json` 读平铺的 `status`、`title`、`description`、`extraRequirements`）、`issue-move.ts`、`verification-remove.ts`（两个都用原生 SQL 写 `issues` 的列） | 3 个脚本 |
| Web | `issue.<执行的字段>` | 至少 420 处：`lib/` 约 218，`features/workbench/` 89，表单和 dock 约 55，排队、会话、worktree 33 |
| | `categoryId` 4 处，`glance.category` 3 处，`updatedAt` 16 处，`endedAt` 18 处 | |
| | 直接造 `Issue` 对象的测试和故事 | 约 53 个文件；工厂两份（`src/storybook/fixtures.ts:256`、`test/support/items.ts:124`） |
| | 从 Issue 推导显示的纯函数：`lib/workflow-state.ts`（工作流状态牌）、`components/issue-state.tsx`（状态牌、灯）、`lib/attention.ts`、`lib/workbench.ts`（`tabOf`）、`lib/issue-header.ts`、`lib/main-branch.ts` | |
| CLI | 会话里的读命令走 `/agent/v1`，类型是 `AgentIssue`、`AgentIssueListItem`（有 `status`、`workspace`、`attention`） | 不受 `Issue` 类型影响 |
| | `overview`（`GET /api/workbench`）、`issue create`（返回 `StartResult`）、`projects`（`categoryCounts`）用的是 Web 那份完整的 `Issue`，`--json` 原样打印。`overview`、`projects` 只在会话外用；`issue create` 会话里外都走 `/api`（会话里是 `POST /api/projects/current/issues`，`apps/cli/src/create-issue.ts:63`） | 3 个命令 |
| Coordinator 的 Issue 工具 | `domain/coordinator-issues.ts` 复用 `agentIssue`、`agentIssues`；`list_issues` 的参数直接用 `ISSUE_STATUSES` 十个值；`packages/prompts/src/coordinator/issues.ts` 打印 `[status]` | |
| e2e | 44 个测试文件，全部经 HTTP 断言；类型是 `apps/e2e/src/types.ts` 里另写的一份；断言 Issue 状态约 22 处、关注约 40 处、类别 2 处、搁置 5 处 | |
| | 直接读写库的只有一处：`src/hosted/plan-seed.ts`（见上面附件一节） | 1 个文件 |
| 设备侧 | `packages/sessions`、`packages/coordinator`、`packages/protocol`、`apps/dispatcher` 都不认识 Issue 的状态和类别 | 不用动 |

#### 和这次有关的几条现有行为

改的时候要原样保住的：

- **结束 Issue**（`IssueSessionService.endIssue`、`lifecycle.ts` 的 `finishIssueEnd`）：Agent 在工作要先确认打断；worktree 上有没合并的工作，「完成」不结束而是进 To Merge，「取消」要确认；然后停掉所有会话进程、关掉会话的自动恢复、清关注和搁置、撤排队、写 `endedAt`、记动态、回收 worktree。
- **重新打开**（`reopenIssue`）：有会话的回到 `running`、置关注 `reopened`、不启动进程；从没启动过的回到 `draft`。
- **清空会话**：已结束的 Issue 不能清（Web 的 `clearState`）；清完回到 `draft` 和第一个 Backlog 列，只留上面说的四种动态。
- **类别跟着状态变**（`typesAllowedFor`）：`draft` 在 Backlog 或 To Do，`pending_acceptance` 在 In Review，有待合并标记的在 To Merge，`done`、`cancelled` 在 Done，其余在 In Progress；当前列的类型不对才挪，挪到那个类型的第一列。
- **排队的启动被取消时回到原来那一列**：入队时把当时的类别记在排队条目里（`restoreCategoryId`），取消或启动失败时还回去（`guards.ts:183`）。
- **拖进 In Progress 就是启动**（`POST /api/issues/:id/move`），启动成功后落在拖到的那一列。
- 类别只有建项目时种下的六个，没有增删改的接口；dev 库里每个项目每种类型都只有一列。

### 逻辑变动

#### 1. 四个模块，谁依赖谁

都在 `apps/server/src/domain/` 下，依赖只能从下往上指：

```
issues/          Issue 本身          不引用下面三个
issue-sessions/  Issue 执行会话      引用 issues/
kanban/          看板                引用 issues/、issue-sessions/
issue-views/     旧页面的合成读取    引用上面三个
```

| 模块 | 管什么 | 对外的函数（名字可调） |
|---|---|---|
| `issues/` | `issues`、`issue_dependencies`、`issue_attachments`、`issue_activities`（Issue 本身的那几种）、`attachment_uploads`；评论；「Issue 变了」「一条动态变了」的通知和整份数据的版本号 `issue_revisions` | `createIssue`、`updateIssue`、`closeIssue`、`reopenIssue`、`recordComment`、`listOwnActivities`、`coreView`、`requireIssue`；`changes.ts` 的 `issueChanged`、`onIssueChanged`、`activityChanged`、`onActivityChanged`、`revisionOf`、`latestRevisionByProject`；`timeline.ts` 的 `nextPosition` |
| `issue-sessions/` | 现有的全部，加上 `issue_runs`（设置、执行状态、关注、搁置、主分支标记）、执行自己的动态、关注区间、plan 和产物的 item、排队、主分支持有、worktree、Reporter 与回报、提交、关注的推送 | 现有的 `IssueSessionService`；`runOf`、`setRunStatus`（取代 `setIssueStatus`）、`onRunStatusChanged`；建带执行设置的草稿（现在的 `createDraftInTx`）、改设置 |
| `kanban/` | `categories`、`kanban_placements`；「类别跟着状态变」的规则；移动 | `seedCategories`、`listCategories`、`placementOf`、`moveCard`、`categoryCounts`；`follow.ts` 订阅上面两个模块 |
| `issue-views/` | 把三样合成旧页面要的 `Issue`、Workbench 列表和卡片摘要、合在一起的动态列表和单条动态的完整内容、`/agent/v1` 的 `AgentIssue` 和动态、导出。自己没有表，两种推送（`issue.updated`、`issue.activity.updated`）都由它拼 | `issueView`、`listByProject`、`listWorkbench`、`listActivities`、`activityView`、`agentIssue`、`agentIssues`、`agentActivity` |

现在散在 `domain/` 下的文件归到哪：`issues.ts`、`comments.ts`、`attachments.ts` 进 `issues/`（其中建草稿和改设置的部分进 `issue-sessions/`）；`attention.ts`、`main-branch.ts`、`queue.ts`、`worktrees.ts`、`reports.ts`、`reporter.ts`、`report-*.ts`、`submissions.ts`、`submission-removal.ts`、`issue-items.ts`、`plan-*.ts`、`issue-choices.ts`、`follow-ups.ts` 进 `issue-sessions/`；`categories.ts` 进 `kanban/`；`views.ts` 里 Issue 的映射、`queries.ts` 的 `issueView` 和 `mainViewOf`、`workbench.ts`、`agent-api.ts`、`activities.ts` 的 `toActivityView` 进 `issue-views/`。

留在 `domain/` 原处、不属于四个模块的：

- `files.ts`（文件层）：在四个模块下面，谁都可以引用。
- `push.ts`、`projects.ts`：在四个模块上面，可以引用它们。`push.ts` 的 `noticeFor` 要用 `listWorkbench`（合成读取），所以整个文件不能搬进 `issue-sessions/`；它读写 `attentionPushedSince` 改成调执行给的两个函数（读、记下已推送）。`projects.ts` 的项目列表从 `kanban/` 取各列的数量，从 `issues/changes.ts` 取最近活动时间。

边界靠一条测试守：`issues/` 下的文件不 import 另三个目录，也不引用它们的表；`issue-sessions/` 不 import `kanban/` 和 `issue-views/`；`kanban/` 不 import `issue-views/`。表的定义在 `src/db/schema.ts` 里按模块分成几段（或拆成几个文件再转出，实现时定），让这条测试查得出来。

#### 2. 表

| 表 | 模块 | 列 | 说明 |
|---|---|---|---|
| `issues`（重建） | Issue 本身 | `id`、`projectId`、`number`、`title`、`description`、`state`、`planned`、`createdAt`、`updatedAt`、`endedAt` | `state` 是 `open`、`done`、`dropped`。`planned` 布尔，默认假，这一期没有地方写它（PRD 把它列在留下的列里；二期加入口） |
| `issue_dependencies` | Issue 本身 | 不变 | |
| `issue_attachments`（新） | Issue 本身 | `id`（沿用原来的 `ii_…`）、`issueId`、`name`、`fileId`、`createdAt` | 一个附件一行，不再有版本。按原来的 `rowid` 顺序插入，保住显示顺序 |
| `issue_activities`（重建） | Issue 本身 | `id`、`issueId`、`kind`、`data`、`position`、`createdAt`、`updatedAt` | 只有 Issue 本身的那几种。没有 `sessionId`、`sessionItemId` 和三列关注 |
| `issue_timeline_counter`（新） | Issue 本身 | 一行：`last` | 给两张动态表发同一串递增的 `position` |
| `issue_runs`（新） | 执行 | `issueId`（主键）、上表 44 列、`endedAt` | 一个 Issue 最多一行。这一期每个 Issue 都有；二期的轻 Issue 可以没有 |
| `issue_run_activities`（新） | 执行 | `id`、`issueId`、`kind`、`sessionId`、`sessionItemId`、`data`、`position`、`createdAt`、`updatedAt` | 执行的动态 |
| `issue_attention_spans`（新） | 执行 | `activityId`（主键）、`issueId`、`since`、`until`、`outcome`、`updatedAt` | 原来动态行上的三列关注。不分那条动态在哪张表：`reopened` 是 Issue 本身的动态，关注区间照样记在这里。`updatedAt` 是这一行自己的更新时间，执行不去改 Issue 本身那张表的行，见第 6 节 |
| `issue_items`、`issue_item_versions` | 执行 | 列不变，去掉 `attachment` 的行 | |
| `categories` | 看板 | 不变 | |
| `kanban_placements`（新） | 看板 | `issueId`（主键）、`categoryId`、`previousCategoryId`、`updatedAt` | 每个 Issue 一行。`previousCategoryId`：被规则从 Backlog 或 To Do 挪走时记下原来那一列，取代排队条目里的 `restoreCategoryId` |
| `issue_revisions`（新） | Issue 本身（`changes.ts`） | `issueId`（主键）、`revision` | 整份数据的版本号：这个 Issue 连同挂在它上面的东西最后一次变的时间。见第 4 节 |

`ISSUE_STATUSES` 十个值不变，是 `issue_runs.status` 的取值；新加 `ISSUE_STATES` 三个值。`ISSUE_ITEM_TYPES` 去掉 `attachment`。

#### 3. 三个状态和十种状态的对应

| 执行状态（`issue_runs.status`） | Issue 的状态（`issues.state`） |
|---|---|
| `draft` | `open` |
| `waiting`、`running`、`needs_attention`、`error`、`usage_limited`、`pending_acceptance`、`pending_merge` | `open` |
| `done` | `done` |
| `cancelled` | `dropped` |
| 没有执行行（这一期不会出现） | 三个值都可能 |

这一期里这张表是恒等的：能关、能重新打开 Issue 的只有旧页面的「确认通过 / 完成」「取消」「重新打开」，它们是执行的操作，做法是：

- **结束**：执行照现在的步骤结束自己（停会话、清关注、撤排队、`issue_runs.status` 写 `done` 或 `cancelled`、写 `issue_runs.endedAt`），然后调 `closeIssue` 把 Issue 关成 `done` 或 `dropped`。`accepted`、`cancelled` 这条动态由 `closeIssue` 记，内容（`stage`、`direct`）由调用方给，Issue 本身不解释。进 To Merge 不关 Issue，`accepted{stage:'to_merge'}` 记在执行自己的动态里。Issue 已经被外部关了的（这一期到不了），只结束执行、不再调 `closeIssue`，见第 8 节规则 3。
- **重新打开**：调 `reopenIssue`（记 `reopened`），执行回到 `running`、`error` 或 `draft`，关注 `reopened` 挂在那条动态的 ID 上。
- **清空会话回到草稿**：执行删自己的动态和它们的关注区间，但留下 `sessionId` 为空的 `edited`（只改了执行设置的那些编辑记录）；并让 Issue 本身删掉它的 `accepted`、`cancelled`、`reopened` 和它们的关注区间（`issues/` 给一个专门的函数，只做这件事）。留下来的正好是现在留的那四种（`created`、`edited`、`comment`、`issue_created`），原样保住。另一种做法是把所有 `edited` 都记在 Issue 本身，执行就可以整张清掉；但那样 Issue 本身的动态里会混进只和执行有关的记录，没有采用。

二期 Deck 和 Coordinator 的改状态工具会直接调 `closeIssue`、`reopenIssue`，那时两边才可能对不上。各种对不上的情形怎么办见第 8 节，用户已定（2026-12-13）。

#### 4. 订阅：Issue 不知道另外两个

`issues/changes.ts` 里有两个登记表、两个通知函数和版本号：

- `onIssueChanged(listener)`：登记。listener 拿到事务、Issue 的 ID、时间、变了什么，返回要推给 Web 的事件。
- `issueChanged(tx, issueId, timestamp, what)`：先推进版本号（`what` 是 `refreshed` 时不推进），再依次调登记的 listener，把它们返回的事件合起来返回。同步、在调用方的事务里。
- `onActivityChanged(listener)`、`activityChanged(tx, issueId, activityId)`：同样的做法，管 `issue.activity.updated`。两边记动态、改动态的函数都调它，把返回的事件照现在的样子交给调用方（现在 `recordActivity` 返回的 `webEvents`）。动态行和关注区间的 `updatedAt` 由写的那一方自己推进（第 6 节），这个函数只管通知。
- `revisionOf(tx, issueId)`、`latestRevisionByProject(tx)`：读版本号。

`what` 的取值：

| 值 | 谁用 | 推进版本号 |
|---|---|---|
| `created`、`edited`、`state` | Issue 本身的写入（建、改、关和重新打开） | 是 |
| `touched` | 执行和看板改了自己的东西，要旧页面知道 | 是 |
| `refreshed` | 只重发一份，列表里的位置不该动。只有现在不推进 `updatedAt` 就发推送的那两处用：看了一眼 worktree、排队位置变了 | 否 |

它们取代现在那四十来处 `{ type: 'issue.updated', issue: issueView(tx, id) }`，以及各处为了版本号去改 `issues.updatedAt` 的语句（单独一条的约 10 处，和别的列写在同一条 `UPDATE` 里的更多）。改的时候逐处对：这一处现在推进了 `updatedAt` 就用 `touched`，没推进就用 `refreshed`。**版本号在哪些操作之后变大，要和现在 `issues.updatedAt` 完全一样**：Web 的列表按它排序，项目列表的「最近活动」取它的最大值，多推进一次旧页面的顺序就变了。

谁登记（集中在一个文件里，import 即生效，顺序写死）：

1. 执行：`state` 从 `open` 变成 `done` 或 `dropped`、而执行状态是 `waiting`（排队中）时，撤掉排队（第 8 节 U2）。其余情况什么都不做。
2. 看板：`created` 时把 Issue 放进第一个 Backlog 列；`state` 时按规则重算在哪一列。排在执行后面，算的时候执行已经反应完了。
3. 合成读取：返回一条带整份 `Issue` 的 `issue.updated`（里面的 `revision` 读 `revisionOf`）。`created` 时不发推送：这时执行行还没建。建带执行设置的草稿的函数（`issue-sessions/`）建完执行行再通知一次 `refreshed`，那一次才发，版本号仍等于创建时间（现在也只有命令行和 Agent 建的草稿才推送，照旧）。

执行另有一个自己的登记表 `onRunStatusChanged(listener)`，`setRunStatus` 写完状态后调，带上改之前和之后的状态；看板登记在上面，在同一个事务里把类别挪好。这样 `setRunStatus` 之后马上读类别，读到的和现在一样。

`onActivityChanged` 上只登记合成读取一个：它读那条动态（在两张表的哪一张都行）、贴上关注区间和指向的会话内容，返回 `issue.activity.updated`。这样 `issues/` 和 `issue-sessions/` 都不用引用 `issue-views/`。

**版本号为什么单独存**：三个部分各有各的更新时间，Web 需要一个每次变化都严格变大的值。取三者的最大值不行：一处的时间已经被推到前面、另一处后改时，最大值不变，一份改之前读到的旧数据就会和新的分不出先后。所以统一由 `issueChanged` 推进（`nextUpdatedAt`）。

**为什么放在 `issues/changes.ts` 而不是合成读取里**：Server 自己有四处要读它（现状表「`updatedAt`（续）」），其中启动前的并发检查在执行里，执行不能引用合成读取。`issues/` 不解释这个值，也不知道是谁让它变的；它不是 Issue 的内容，看板上拖动时变的只有它（和看板自己的表），`issues` 等四张表的行不变。

那四处改成：

- 项目列表的最近活动：`max(issues.updatedAt)` 改成 `latestRevisionByProject`，和会话更新时间取较大值的写法不变。
- 启动前的并发检查：`expectedIssueUpdatedAt` 改成比 `revisionOf`；`worktrees.ts` 写回分支名之后用新的 `revisionOf` 对齐期望值。Issue 的任何一部分在准备期间变了都照旧拒绝启动。
- `/agent/v1` 列表里的 `updatedAt`：给 `revisionOf`，值和现在一样。
- 清空会话时算时间：拿 `revisionOf` 当基准。

#### 5. 看板的规则

`typesAllowedFor` 搬进 `kanban/follow.ts`，输入从一个状态变成三样：Issue 的状态、执行状态、有没有待合并标记。

| 情况 | 允许的列类型 |
|---|---|
| 执行还在进行（执行状态不是 `draft`、`done`、`cancelled`）且有待合并标记，或执行状态是 `pending_merge` | `to_merge` |
| 执行状态 `pending_acceptance` | `in_review` |
| 执行还在进行的其余情况 | `in_progress` |
| 执行没在进行，Issue 是 `done` 或 `dropped` | `done` |
| 执行没在进行，Issue 是 `open` | `backlog`、`todo` |

对这一期能出现的数据，结果和现在的 `typesAllowedFor` 逐个相同（「执行没在进行」的两行在这一期就是 `done`/`cancelled` 和 `draft`）。只有第 8 节那些对不上的情形才用得到新的输入，那几行就是用户定下的规则 2。

其余照旧：当前列的类型在允许的里面就不动，否则挪到那个类型的第一列。两处要换做法：

- **排队的启动被取消**：执行状态从 `waiting` 回到 `draft` 时，回到 `previousCategoryId`（它还是 Backlog 或 To Do 类型的话）。别的回到草稿的路（清空会话、重新打开从没启动过的）照旧去第一个 Backlog。Issue 已经关了的不走这一条，按上表进 Done 列（U2 撤掉一个排队中的启动就是这种情况）。
- **拖进 In Progress**：`moveCard` 先让执行启动（不再把类别 ID 传进执行的函数），成功后再把卡片放到拖到的那一列。每种类型只有一列时和现在没有区别；有两列 In Progress 时会多推一次 `issue.updated`（先落在第一列再到拖的那列），现在没有这样的数据，记作已知差别。

`ProjectSummary.categoryCounts` 由 `kanban/` 的 `categoryCounts` 算。

#### 6. 动态拆开之后怎么合着显示

- 两张表的每一行都有 `position`，从 `issue_timeline_counter` 取，全局递增。迁移时 `position` 取旧表的 `rowid`，计数器取最大的那个。
- `GET /api/issues/:id/activities`（`issue-views/`）读两张表，按 `createdAt`、`position` 合起来，和现在按 `createdAt`、`rowid` 的顺序逐条相同。关注区间从 `issue_attention_spans` 按 `issueId` 一次读出来贴上去。返回的结构和 `issue.activity.updated` 推送都不变。
- `/agent/v1` 读动态的 `agentActivity` 也要合两张表，照它现在的顺序（`createdAt`、`id` 倒着取最近若干条）。
- **一条动态对外的 `updatedAt`** 取动态行的和它的关注区间的两个里较大的。两边写的时候都以这个对外的值为基准往前推（`nextUpdatedAt`）：执行开、关一段关注时写区间那一行的 `updatedAt`，不碰动态行；动态行自己变（会话里那一条变了、投递失败）时写动态行。这样关注了结后 Web 一定收到一个更大的 `updatedAt`，执行也不用改 Issue 本身那张表。带关注的 Issue 本身的动态只有 `reopened`，它的行记下之后不再变。然后调 `activityChanged` 发推送（第 4 节）。
- `accepted`、`cancelled` 关了 Issue 的才记在 Issue 本身。执行结束时 Issue 已经被外部关了（第 8 节 U7、U12），这一次的 `accepted`、`cancelled` 记在执行。这一期的数据里没有这种行，迁移不受影响。
- 一种动态只记在一张表里，例外两个，按内容分：`edited` 的改动里有标题、描述、依赖、附件任何一项就记在 Issue 本身（同一次保存里改的执行设置跟着记在同一条里，和现在一样是一行），只有执行设置的记在执行；`accepted` 的 `stage` 是 `to_merge` 的记在执行，其余记在 Issue 本身。
- `created` 里的 `extraRequirements`、`edited` 里执行设置的改动，由调用方交给 `createIssue`、`updateIssue` 原样存，Issue 本身不读。
- 删会话、删 plan、删提交时删的都是执行的动态，同时删掉它们在 `issue_attention_spans` 里的行（`removal-scope.ts`、`removal-references.ts` 的清单要加这张表）。

附件：`issue_attachments` 取代 `attachment` 类型的 item。分两步，接口先改、表后改：

- **107（A2）**：`GET /api/issues/:id/items` 不再列出附件（`listIssueItems` 过滤掉，表还没动），`IssueItemType` 去掉 `attachment`，契约里的 `itemTypes` 跟着改。现状里列的那几条把附件当 item 的测试和假 Server 在这一步改写。库里的 `ISSUE_ITEM_TYPES` 这时还是三个值。
- **M3（A3）**：拆表。这时接口上已经没有附件 item，M3 不改任何返回的内容。`deleteUnreferencedFiles` 多查一张 `issue_attachments`；`apps/e2e/src/hosted/plan-seed.ts` 改成从 `issue_attachments` 取那个附件、删掉这一行、照原样建 `artifact` 的 item 和版本，和 M3 同一个提交。

#### 7. 接口

**Web 和 Server 之间**（`packages/http`）。用户已确认（2026-12-13）：照 PRD 拆成嵌套的两层（`issue.run.*`），107 加新字段、108 删旧字段。

```ts
type IssueState = 'open' | 'done' | 'dropped';

/** 第一层：Issue 本身。二期 Deck 的接口只返回这一层。 */
interface IssueCore {
  id; projectId; number; title; description; attachments; dependsOn;
  state: Open<IssueState>; planned: boolean;
  createdAt; updatedAt; endedAt;
}

/** 第二层：Issue 执行会话那一部分。 */
interface IssueRun {
  status; errorText; attention; shelf; endedAt;
  deviceId; taskBranch; workspace; worktree; delivery;
  agent; provider; model; effort; initialKind; designSkills; planMode; extraRequirements;
  // execute*、verification*、review*、merge* 四套，verificationMode、autoReview、autoMerge、claudeRuntimeOverride
  toMergeAt; queue; mainHold; mainReleasedAt;
  session; sessions;
}

/** 旧页面用的：两层加看板的位置。 */
interface Issue extends IssueCore {
  run: IssueRun;
  board: { categoryId: string };
  /** 这份数据的版本：和现在的 updatedAt 在同样的操作之后变大。Web 原来用 updatedAt 的地方改用它。 */
  revision: string;
}
```

- `IssueStatus` 十个值不变，是 `run.status` 的类型。`IssueChoices` 改成从 `IssueRun` 里取那二十几个字段，`GET /api/issue-choices` 的内容不变。`BranchHolder.status`、`IssueGlance.dependencies[].status` 仍是执行状态。`IssueGlance.category` 不变。
- 现有路由一个不加、一个不删，返回 `Issue` 的地方（现状里列的那些）都是上面这个结构。动态、提交、会话的结构不变；item 的结构不变，只是列表里不再有附件（第 6 节）。
- 请求不变：`IssueInput`、`PATCH /api/issues/:id`、`POST …/move` 等照旧是平铺的字段，Server 里面分给两个模块。轻 Issue 的新建接口二期加。
- `run` 在这一期的接口上不会是空的：迁移给每个已有的 Issue 建执行行，现有的每条创建路径也都建。二期出现没有执行行的 Issue 时旧页面怎么显示，是二期的事（第 11 节）。
- Web Push 的内容（`PushNoticeContent`）不变，它有自己的结构，不引用 `Issue`。

**分两次改，每次都能发布**：

| 版本 | 改什么 |
|---|---|
| `API_VERSION` 107 | 只加：`Issue` 多出 `state`、`planned`、`run`、`board`、`revision`；原来平铺的字段照发，类型上标成 deprecated。这时 Server 还在旧表上，`state` 由执行状态按第 3 节映射出来。平铺的 `updatedAt` 在 108 之前发的一直是 `revision` 的值：M1 比 Web 先改完也不会让还在用它的页面收不到更新。同一版里改掉的一处：`GET /api/issues/:id/items` 不再列出附件，`IssueItemType` 去掉 `attachment`（接口上所有的改动都在 107、108 两次里，迁移那几步不碰接口） |
| `API_VERSION` 108 | 删掉平铺的执行字段和 `categoryId`；`updatedAt` 的含义收窄成 Issue 本身的更新时间 |

两次都要：更新 `apps/server/src/http/api-contract.ts`（各加一块说明，107 写清 `state` 的对应、`run` 一定有、`revision` 的含义、`itemTypes` 少了 `attachment`；108 把写着 `issue.updatedAt unchanged` 的 `checkedAtOnly` 改成说 `revision`），根目录跑 `pnpm api:contract --record --base HEAD`。`packages/http` 的改动单独提交。Web、假 Server、CLI、e2e 的辅助代码在 107 和 108 之间改成读新结构，108 删字段时 TypeScript 会指出漏改的。

**`/agent/v1` 和 Coordinator 的 Issue 工具不变**：`AgentIssue`、`AgentIssueListItem` 的 `status` 还是十个值，从执行状态读；`list_issues` 的参数、`packages/prompts` 里的文字都不动。这样会话里的 CLI（含没升级的旧二进制）和 issue-access 刚发布的工具都不受影响。二期加改状态工具时再定它们要不要看到三个状态。

**CLI**：

- 会话里的读命令走 `/agent/v1`，不用改；`test/reads.test.ts` 守的旧 Server 兼容不受影响，`src/legacy.ts` 用不上（没有读接口改名）。
- `overview`（会话外）和 `issue create`（会话里外都能用，都走 `/api`）读的是 `Issue`，文本输出不变，代码改成读 `run.*`；`--json` 原样打印，结构跟着接口变。这几条本来就带版本头，版本不一致时直接提示换成和主机相同版本的命令行，不做兼容。`issue create` 的测试会话里、会话外两种都要有。
- 改了 CLI 就升 `apps/cli/package.json` 的版本号，dev 重新编译二进制（`apps/cli/AGENTS.md`「版本号」）。`apps/cli/src/skill.ts` 里要是写了 `--json` 的字段，一起改。

**导出和导入**（`src/cli/dev-to-live.ts`）：导出文件加 `formatVersion: 2`，内容是 Issue 本身、执行、类别类型三部分；`import-json` 两种都认，没有 `formatVersion` 的当旧格式读（平铺的 `status`、`title` 等）。`import`、`sync` 整行复制改成复制四张表的行（`issues`、`issue_runs`、`kanban_placements`、`issue_revisions`）；`addDraft` 记 `created` 动态改成调 Issue 本身记动态的函数，不直接插表（M2 之后每行要有 `position`）。`issue-move.ts`、`verification-remove.ts` 里的原生 SQL 三份迁移每份都要跟着改，各改什么见「实施步骤」A3。

**e2e**：`apps/e2e/src/types.ts` 自己那份 `Issue` 保持平铺，在 `src/api.ts` 取数据的地方把新结构摊平成它。测试文件里的断言一行不改（验收标准 5）。

#### 8. Issue 被关与执行会话：用户已定（2026-12-13）

这一期做完后，能关、能重新打开 Issue 的仍然只有旧页面，下面的情形到不了。二期在 Deck 上关 Issue、Coordinator 用改状态工具时才会发生。现在定，是因为「Issue 的状态变了，执行和看板各自怎么反应」的接口这一期要做出来。

「外部关」指不经过旧页面的按钮，由 Deck、Coordinator 或命令行直接把 Issue 改成 `done` 或 `dropped`。

**用户的决定**：U1 到 U13 都照当初推荐的做法，只有 U2 选了另一种（外部关的时候撤掉排队）。下表的「定下的做法」一列就是要实现的。

总规则三句，下表每一行都是它的直接结果：

1. **Issue 的状态变了，程序不动执行，只有排队中的会撤掉排队**：不停进程、不清关注、不放开主分支、不回收 worktree。
2. **旧页面和看板显示什么**：执行还在进行（执行状态不是草稿、已完成、已取消）就照执行显示，和现在一样；执行没在进行就照 Issue 的状态显示。
3. **执行结束时，Issue 还开着才去关它**；已经被关了就不再改 Issue 的状态。

| # | 情形 | 现在会怎样（只有旧页面一条路） | 零约束之后、不另加处理会怎样 | 定下的做法和界面上的显示 | 没选的另一种 |
|---|---|---|---|---|---|
| U1 | 草稿（没启动过）被外部关 | 草稿可以直接结束：状态 Done 或 Cancelled，进 Done 列 | Issue 关了，执行状态还是草稿 | 不动执行。牌子显示 Done / Cancelled，看板进 Done 列（规则 2）。和现在看到的一样 | 无 |
| U2 | 排队中（等主分支）被外部关 | 结束 Issue 会撤掉排队 | 还在队里，轮到时照常启动会话，在一个已关的 Issue 上工作 | 外部关的时候撤掉排队（还没开始，撤了没有损失）。多一条执行对 Issue 状态的反应。撤完执行回到排队之前的样子，再按那个样子对应的行显示（细节见表后） | 不动：牌子仍是 In Progress、「排队中」，用户不想让它跑就在旧页面取消排队 |
| U3 | Agent 正在工作时被外部关 | 结束要先确认打断，再停进程 | Issue 关了，会话继续工作到回合结束；回合结束后自动验证、自动 Code Review 照常接着开 | 不动：牌子和灯照执行显示（In Progress、工作中），看板留在 In Progress。Issue 页上加一行说明「Issue 已标为完成 / 放弃（谁、什么时候），执行还在进行」（这一行二期做） | 外部关之后不再自动开新会话（自动验证、自动 Code Review、自动合并），已经在跑的不打断 |
| U4 | 在等用户（提问、plan 待审阅、回合结束等回复）时被外部关 | 结束会清掉关注，提问作废，plan 留着 | 关注还在：仍在「等你处理」里，已推送的不重发，之后新的关注照常推送 | 不动：会话确实在等人。卡片照旧，用户不想管就在旧页面点「取消」或「完成」结束执行 | 外部关的时候清掉关注、不再推送。等于让 Issue 的状态管住执行 |
| U5 | 进程已释放或暂停时被外部关 | 同 U4 | 同 U4；不会自己恢复，用户回复才恢复 | 同 U4 | 同 U4 |
| U6 | 出错、等待额度时被外部关 | 结束会清关注 | 额度恢复后照设置自动继续；出错的等用户重试 | 不动 | 同 U3 没选的那种 |
| U7 | 待验收（验证通过，等用户确认）时被外部关 | 点「确认通过」才结束；worktree 上有没合并的工作则进 To Merge | 执行仍是待验收，关注 `verification_passed` 还在 | 不动：牌子 In Review。用户点「确认通过」时照常结束执行或进 To Merge，Issue 的状态不再改（规则 3） | 无 |
| U8 | 待合并（To Merge）时被外部关 | 不可能出现：有没合并的工作时「完成」不会结束 Issue | Issue 是 `done` 而分支还没合；合并排队照常，worktree 不回收 | 不动：牌子 To Merge，照常合并。合并完成时 Issue 已经关了，不再改 | 无 |
| U9 | 占着主分支的 Issue 被外部关 | 结束就放开，后面排队的进来 | 占用看的是执行状态，所以仍占着，后面的继续等 | 不动：占用标签照旧显示，执行结束或用户点「释放主分支」才放开 | 外部关的时候放开主分支 |
| U10 | 执行已结束的 Issue 被外部重新打开 | 重新打开只能从旧页面：执行回到运行中，置关注「重新打开」，不启动 Agent | Issue 开了，执行还是「已完成 / 已取消」，会话只读 | 不动执行，不置关注（多半是 Coordinator 要自己接着做）。牌子显示 Backlog，看板回到第一个 Backlog 列（规则 2）；会话照旧只读，旧页面的「重新打开」还能点，点了才把执行也重新打开 | 外部重新打开时执行也跟着重新打开（回到运行中、置关注「重新打开」）。会给「等你处理」多出一条 |
| U11 | 外部把 `done` 改成 `dropped`，或反过来 | 不可能出现 | 只有 Issue 的状态变 | 不动执行；执行没在进行时牌子跟着 Issue 变 | 无 |
| U12 | 旧页面结束执行（完成、取消）时 Issue 已经被外部关了 | 不可能出现 | 取决于实现：要么把 `done` 覆盖成 `dropped`，要么不动 | 不改 Issue 的状态，只结束执行（规则 3）；动态里记执行这边的结束 | 以后点的为准，覆盖 Issue 的状态 |
| U13 | 旧页面「重新打开」时 Issue 本来就开着（U10 之后） | 不可能出现 | 取决于实现 | 只重新打开执行，Issue 不变、不多记一条 `reopened` | 无 |

理由：这是 PRD「Issue 被别人关了不会反过来强行结束会话」的直接推论，几乎不加新逻辑；所有后果都在旧页面上看得见、一步能处理。代价是 U3、U9 两行：已关的 Issue 还会自己往下跑或占着位置，要用户自己去停。

**U2 的细节**（撤掉排队）：

- 「排队中」指执行状态是 `waiting`、有一条等着的排队条目。四种条目都算：启动、执行 plan、开一条会话、合并。排队失败了的（执行状态已经不是 `waiting`）不算。
- 做法和旧页面的「取消排队」是同一条路：删掉条目，执行回到排队之前的样子（`restoreAfterQueue`）。启动的回到草稿；执行 plan 的回到运行中、plan 重新等审阅；开会话的回到原来的状态和关注；合并的回到待合并、关注「可以合并」。记一条 `dequeued`，`outcome` 用现有的 `dropped`（不是用户点的取消），不加新的取值。
- 撤完之后按回到的样子套别的行：回到草稿的同 U1（牌子 Done / Cancelled，进 Done 列，不回原来那一列）；回到等人的同 U4；回到待合并的同 U8（牌子 To Merge，用户点合并才合）。U8 里说的「合并排队照常」指 Issue 被关之后用户再去排的合并，关的那一刻正排着的那一条按这里撤掉。
- 只在 Issue 从 `open` 变成关的那一下做。已经关了的 Issue 之后又排上队（用户在旧页面点的），不撤。

**显示用的状态**（规则 2 展开；Server 和 Web 各有一份实现，都照这张表）：

| 执行状态 | Issue 是 `open` | Issue 是 `done` | Issue 是 `dropped` |
|---|---|---|---|
| `draft` | 草稿（这一期只有这一种） | 已完成（U1） | 已取消（U1） |
| 在进行的七种（`waiting`、`running`、`error`、`usage_limited`、`pending_acceptance`、`pending_merge`，和不会出现的 `needs_attention`） | 照执行 | 照执行（U3 到 U9） | 照执行 |
| `done` | 草稿（U10） | 已完成 | 已取消（U11） |
| `cancelled` | 草稿（U10） | 已完成（U11） | 已取消 |

这一期的数据只落在对角线上（草稿配 `open`、已完成配 `done`、已取消配 `dropped`）和中间那一行，结果和现在相同。

用这张表的地方：看板在哪一列（第 5 节的表是它的另一种写法）；Workbench 列哪些 Issue、落在哪个 Tab（「已结束」看的是这张表的结果，最近 14 天按 Issue 关的时间算）；状态牌、灯和旁边的字；依赖项旁边的状态。**不用它的地方**：一切按执行状态决定能做什么的判断（会话是不是只读、能不能发消息、能不能启动），照旧看执行状态；`/agent/v1` 和 Coordinator 的 Issue 工具这一期仍给执行状态（第 11 节）。

旧页面的「重新打开」和「先重新打开才能改」（`workflowOptions` 里的 `ended`）：执行没在进行、并且不是「开着的草稿」，就算已结束。于是 U1（已关的草稿）不能直接编辑和启动，要先重新打开，和现在结束了的草稿一样；U10（Issue 开着、执行已结束）仍能点「重新打开」。Server 的重新打开两边各管各的：Issue 关着就把 Issue 打开，执行结束了就把执行重新打开（U13：Issue 本来开着就不再记 `reopened`，关注「重新打开」不挂在动态上）。Server 不因为 Issue 关了就拒绝启动或发消息（零约束），是旧页面自己不给入口。

Server 这边的实现是「实施步骤」的 A1e，Web 这边是 W2。这一期到不了这些情形，旧页面的行为和现在完全一样；这两步是给二期的外部入口备好的，二期加入口之前必须在。

#### 9. `AGENTS.md` 的挪动

| 现在在哪 | 规则 | 去哪 |
|---|---|---|
| 根 `AGENTS.md`「必须遵守」 | 主分支按 Issue 持有 | `apps/server/src/domain/issue-sessions/AGENTS.md`（新建） |
| 根 `AGENTS.md`「必须遵守」 | 类别与状态分开 | `apps/server/src/domain/kanban/AGENTS.md`（新建），改写成：类别是看板的数据，行为只看 `type`；Issue 在哪一列由 `kanban/follow.ts` 跟着 Issue 的状态和执行状态改，别处不写 |
| `apps/server/AGENTS.md`「业务逻辑」 | 状态更新都经过 `setIssueStatus` | 改写：Issue 的状态只经 `issues/` 的 `closeIssue`、`reopenIssue` 写；执行状态只经 `issue-sessions/` 的 `setRunStatus` 写 |
| `apps/server/AGENTS.md`「业务逻辑」 | 关注、结束与重新打开、Workbench；Agent 的写入统一经过 Reporter；删 item 之后清文件；新增外键同时更新删除策略 | `issue-sessions/AGENTS.md` |
| `apps/server/AGENTS.md` | （新增）`issues/` 不引用另三个模块；别的模块想知道 Issue 变了就登记到 `issues/changes.ts` | 留在 `apps/server/AGENTS.md`，写明守它的测试 |
| `apps/server/AGENTS.md`「代码在哪里」 | `src/domain/` 那两行 | 按四个模块重写 |

留在根 `AGENTS.md` 的：Agent 配置按会话快照、空闲释放、worktree 以 git 为准、用户写的内容原样发送。它们跨着 Server、会话包或 Dispatcher。根 `AGENTS.md` 的模块表里 Server 那一行补一句四个模块。根文件由协调者改。

#### 10. 迁移

三份迁移文件，一份管一处，放在同一次发布里：Server 启动时把待执行的迁移放在一个事务里跑，三份要么都成要么都不成，live 上只有一次备份和一次迁移。

| 迁移 | 做什么 | 行数会变少、要声明的表 |
|---|---|---|
| M1 `issue_runs` | 建 `issue_runs`、`kanban_placements`、`issue_revisions`，从 `issues` 抄（`revision` 取旧的 `updatedAt`）；重建 `issues`（只留 10 列，`state` 由 `status` 算，`planned` 为假，`updatedAt` 原样带过来）；`issue_queue` 里等着的启动条目，把 `payload.restoreCategoryId` 抄进 `kanban_placements.previousCategoryId` | 无 |
| M2 动态 | 建 `issue_run_activities`、`issue_attention_spans`、`issue_timeline_counter`；按现状那张表的分法把行分到两边，`position` 取 `rowid`；关注区间那一行的 `updatedAt` 取旧动态行的 `updatedAt`（这样每条动态对外的 `updatedAt` 和迁移前相同）；重建 `issue_activities` | `issue_activities` |
| M3 附件 | 建 `issue_attachments`，从 `attachment` 类型的 item 和它的版本抄；先删这些 item 的版本（`issue_item_versions`），再删 item（`issue_items`）：迁移时外键关着，顺序反了结束时的外键检查会报 | `issue_items`、`issue_item_versions` |

每份都照 `apps/server/AGENTS.md`「迁移」：

- 对拷贝生成（`drizzle/` 和改好的 `schema.ts` 拷到 `tmp/2026-12-13-deck/` 下，临时配置里三个 schema 文件都写绝对路径），生成的 SQL 读一遍；重建表的 `INSERT INTO __new_… SELECT` 列全旧表的每一列。
- 搬数据的语句手工加在后面。搬完在同一份迁移里用 CHECK 表核对，对不上就整个撤销（例子 `drizzle/20261110022655_file_layer`）：
  - M1：`issue_runs`、`kanban_placements`、`issue_revisions` 的行数都等于 `issues` 的行数；把新三张表连回去，44 列加 `categoryId`、`updatedAt`（对 `revision`）逐列和旧行相等的行数等于总行数；`state` 和 `status` 符合第 3 节那张表的行数等于总行数。
  - M2：两张新表的行数之和等于旧表的行数；ID 没有重复；`issue_attention_spans` 的行数等于旧表里 `attentionSince` 不为空的行数，每行的 `activityId` 都在两张动态表之一里，`since`、`until`、`outcome`、`updatedAt` 和旧行相等；Issue 本身那张表里没有 `sessionId` 不为空的行（有就说明分错了）。
  - M3：`issue_attachments` 的行数等于旧的 `attachment` item 数，每行的 `fileId` 都在 `files` 里；`issue_item_versions` 里没有指向已删 item 的行。
- 要变少的表在语句开头写 `-- vibench:removes-rows …`。
- 回填的每种情况在 `test/migration.test.ts` 里写测试；迁移在 live 跑过之后再删这些测试（这一轮不发 live，所以它们留着）。

**备份和回退**：Server 自带的保护不变：迁移前 `VACUUM INTO` 备份并核对，外键关着跑，结束时外键检查和行数检查不过就整个撤销、Server 不启动。迁移跑完之后要退回去，照 `apps/server/AGENTS.md`「恢复到迁移之前」：停 Server、换回备份、代码退到迁移之前。备份之后写进库的东西会丢，这是不可逆的含义；所以三份迁移只在步骤 A0 到 A2 都稳了之后才进 `drizzle/`。

**每一步之后怎么对照**：见「测试与验证」的对照导出。迁移之前的每一步（A0 到 A2、W1）不动表，对照的是同一个库在改动前后的导出；M1 到 M3 每进一份，对照的是迁移前的库和迁移后的拷贝的导出。

**dev 库**：三份迁移各自在 `data/dev.sqlite` 的拷贝上用 `pnpm migration:drill` 演练过、对照导出相同之后，才把迁移目录放进 `drizzle/`、换上新的 `schema.ts`；dev 的 Server 下次启动时迁移 dev 库。live 这一轮不迁移。

#### 11. 留给二期和之后的

这一期不做，但做法已经为它们留好了位置：

- **没有执行行的 Issue 在旧页面怎么显示**（二期建轻 Issue 之后才有）。推荐：合成读取给它补一份用默认设置的草稿，旧页面不用知道它没有执行行；第一次保存设置或启动时才真的建行。二期 spec 定。
- **U3 那一行说明**（Issue 已被外部标为完成，执行还在进行）：等有了外部关的入口再做。
- **Agent 看到的状态**：`/agent/v1` 和 Coordinator 的 Issue 工具现在给的是十种执行状态。二期加改状态工具时，要定它们看三个状态还是两样都给。
- **Deck 要的「状态改动（谁、改成什么）」记录**（[deck](deck.md)「数据变动」）和现有的 `accepted`、`cancelled`、`reopened` 是同一件事。二期定是在这三种上加「谁」，还是另起一种。
- **只带第一层的推送**：这一期 Issue 本身变了，推的仍是整份 `issue.updated`。Deck 要的推送二期在 `onIssueChanged` 上再登记一个。
- **live 的迁移**：这一轮不发 live。发的时候照 `kb/docs/deployment.md` 备份，先在 live 的拷贝上演练并对照；跑过之后删 `test/migration.test.ts` 里这三份的回填测试、合成旧库和两份 golden。

### 实施步骤

范围太大，不能当一个任务派。拆成下面几个，每个各自提交、各自验证，做完的那一刻代码都能发布。顺序的原则：先把对照的基线录下来；再只挪代码、不动表也不动接口；然后动接口；最后才动表。不可逆的那一步放在最后，那时读写已经收在几个文件里，迁移的改动很小。

```
A0 ─> A1（a ─> b ─> c ─> d）─> A2 + W0 ─┬─> W1 ─> W2（前端）─────────────┬─> A4 ─> 审阅 ─> 验证
                                        ├─> A2b（CLI、e2e 辅助）────────┤
                                        └─> A3（M1 ─> M2 ─> M3）─> A1e ─┘
```

W1、A2b、A3 三条可以同时做：W1 只改 `apps/web`，A2b 只改 `apps/cli` 和 `apps/e2e/src`（不碰 `src/hosted/plan-seed.ts`），A3 只改 `apps/server` 加上 M3 里的 `apps/e2e/src/hosted/plan-seed.ts` 一个文件。这段时间没有人改 `packages/http`，接口也不变：接口上的改动全在 A2（107）和 A4（108）。后端的几步（A0、A1、A2、A3）改的是同一批文件，由同一个执行者顺着做，不并行。

**没有哪一步在等用户**：第 8 节的表和接口的形状用户都定了（2026-12-13）。A1e 和 W2 和别的步骤一样排期：A1e 排在 A3 之后，因为要有 `issues.state` 这一列才表示得出「Issue 关了、执行还在」（M1 之前 `state` 是从执行状态算出来的）；W2 排在 W1 之后，它只用接口上的 `state` 和 `run.status`，不等 A1e，和 A3 可以同时做。两步都在 A4 之前做完，一起审。

- [x] **A0 对照基线**（后端，小）
  - 导出脚本 `apps/server/src/cli/issue-display-export.ts`（`pnpm issue:display-export --db <库> --out <目录>`）：只读打开库、不迁移，写两个文件。`wire.json`：每个项目的类别，每个 Issue 接口上那份完整的 `Issue`、它的动态列表、item 列表。`display.json`：从上面摘出来的固定格式，一个 Issue 一条，只有显示用得到的值（执行状态、有没有待合并标记、类别的名字和类型、关注、搁置、错误原文、两个结束时间、版本号、排队、是否占着主分支、依赖、附件的 ID、动态的 ID 和种类按顺序、每条动态的关注区间和 `updatedAt`）；另外每个项目一条 `ProjectSummary`（各列的数量、`lastActivityAt`、`lastIssueCreatedAt`）和 Workbench 的卡片列表。摘的函数写成一张明白的字段表，接口结构怎么变它都摘出同样的格式。
  - **时间要固定**：导出脚本带 `--now <时间>`，传给 `listWorkbench`（最近 14 天结束的那个窗口）并写进 `wire.json`；Web 的标签脚本读这个值传给 `tabOf`、`holdLine`（占用了多久）等要 `now` 的函数，不取当前时间。合成库的 golden 用一个和 `legacy.sql` 里的数据配好的固定时间；真实数据上前后两次导出用同一个 `--now`。不这样做，golden 过几天自己就红了。
  - Web 的标签脚本（`apps/web` 里，读 `wire.json` 写 `labels.json`）：每个 Issue 用 Web 现有的纯函数算出工作流状态牌、状态牌的字、灯和旁边的字、关注的标签、搁置的标签、Workbench 的 Tab、排队和占用标签；每个项目的 Issue 列表顺序、项目列表的顺序。
  - 一份合成的旧库 `apps/server/test/fixtures/decoupling/legacy.sql`（迁移前的表结构加数据），覆盖：十种状态（`needs_attention` 除外，它不会出现）、19 种关注原因、搁置、待合并标记、等着的和失败的排队条目（含带 `restoreCategoryId` 的启动）、放开过主分支的、worktree Issue、带附件的、有 plan 和产物的、34 种动态各至少一条、同一时间戳两边各一条的、挂着关注的 `reopened`、两种 `edited`、三种 `accepted`。
  - 用改动前的代码录下 `display.golden.json` 和 `labels.golden.json`，连同两条测试提交：Server 的 `test/issue-display-parity.test.ts`（装入 `legacy.sql`，照 Server 打开，导出，等于前者）和 Web 的一条（标签等于后者）。之后每一步这两条都要绿。
- [x] **A1 Server 的模块边界**（后端，最大的一步；不动表、不动接口）
  - a：`issues/`（含 `changes.ts`）和 `issue-views/`。那四十来处直接拼 `issue.updated` 的地方改成调 `issueChanged`，各处推进 `issues.updatedAt` 的语句收进它里面，逐处定 `touched` 还是 `refreshed`（第 4 节）；Server 里读 `issues.updatedAt` 当版本的四处（项目列表、启动前的并发检查、`/agent/v1` 列表、清空会话）改成读 `revisionOf`、`latestRevisionByProject`。这一步版本号还存在 `issues.updatedAt` 里，M1 只换 `changes.ts` 里面存的地方。只推进不发推送、或者推进的次数对不上的地方，列出来写进总结。
  - b：`kanban/`。`categories.ts` 搬进去，规则改成登记在 `onRunStatusChanged` 上。排队条目里的 `restoreCategoryId` 和各函数的 `targetCategoryId` 参数这一步先原样留着（执行读类别的那一处在边界测试里记一条例外，写明 M1 删）。
  - c：执行的读写收口。`issue-sessions/runs.ts` 提供 `runOf`、`setRunStatus`、改设置、改关注和搁置的函数；别处不再直接读写 `issues` 上那 44 列。测试里直接往 `issues` 插行的约 48 个文件，改成用 `test/support/` 里的一个建 Issue 的辅助函数，M1 时只改这个函数。
  - d：动态和附件的读写收口。两个记动态的函数（Issue 本身的、执行的）先写同一张表，分法集中写在一处；发 `issue.activity.updated` 的地方（`activityUpdated` 的全部调用方）改成调 `activityChanged`，拼整条动态的代码进 `issue-views/`；关注区间的读写收成几个函数；`agentActivity` 进 `issue-views/`；附件的读写进 `issues/`；`push.ts` 改成经执行的函数读写 `attentionPushedSince`。
  - （A1e 排在 A3 之后，见下面单独一项。A1 的 a 到 d 里，`closeIssue`、`reopenIssue` 只有旧页面的结束和重新打开在调，两边的状态总是一致的。）
  - 文件搬目录单独提交，只挪文件和改 import，不夹逻辑改动。最后加边界测试。
  - 每个小步跑覆盖它的测试；A1 整步收尾跑 `pnpm test --changed`，现有测试的期望一个不改。
- [x] **A2 接口加层，`API_VERSION` 107**（后端）
  - `packages/http` 加 `IssueState`、`IssueCore`、`IssueRun`、`Issue` 的新字段，平铺的旧字段留着标 deprecated；`IssueItemType` 去掉 `attachment`，`packages/http/test/agent-verification.test.ts:97` 跟着改（单独提交）。Server 的映射多发新字段。`api-contract.ts` 加说明、改 `itemTypes`，`pnpm api:contract --record --base HEAD`。
  - `listIssueItems` 不再返回附件。三条断言「`/items` 里有附件」的 Server 测试改写成断言附件在 `issue.attachments` 里、`/items` 里没有：`test/attachments.test.ts:226`、`test/invariants-removal-contents.test.ts:141`、`test/session-removal.test.ts:106`。这是接口有意的改动，是「现有测试的期望不改」唯一的例外，只限这三处。
  - **W0**（前端，紧跟着）：Web 的两份 Issue 工厂、假 Server 造 Issue 和改 Issue 的地方也发新字段；假 Server 不再把附件存成 item（`fake-server/` 的 `attachments.ts`、`files.ts`、`issue-tree.ts`，`scenes/workbench.ts:264`），`test/sync.test.ts:1397` 那一行去掉。A2 的 `packages/http` 提交到 W0 提交之间 Web 的类型检查是红的，这两个提交排在一起，中间不发布。
- [x] **W1 Web 改读新结构**（前端）
  - `issue.<执行的字段>` 改成 `issue.run.<字段>`，`categoryId` 改成 `issue.board.categoryId`，原来用 `updatedAt` 当版本和排序的地方改用 `revision`，用 `endedAt` 判断执行结束的地方改用 `run.endedAt`。测试、故事、场景里造 Issue 的地方跟着改。
  - 只改取字段的路径：`workflowStateOf`、`workflowOptions`、`tabOf` 等推导显示的函数照旧只看执行状态，不看 Issue 的 `state`（那是 W2）。不改任何显示的文字和布局。`labels.golden.json` 那条测试、`pnpm test:stories` 要绿。
- [x] **W2 Web 的显示规则看 Issue 的状态**（前端；在 W1 之后，可以和 A3 同时做）
  - 加一个纯函数，照第 8 节「显示用的状态」那张表，由 Issue 的 `state` 和 `run.status` 算出显示用的状态（十个值里的一个）。测试把 3 × 10 种组合全列出来。
  - 改成用它的：`lib/workflow-state.ts` 的 `workflowStateOf`（牌子，`cardWorkflowState` 跟着）；`components/issue-state.tsx` 的状态牌、灯和旁边的字；`lib/workbench.ts` 的 `tabOf`（「已结束」看它的结果，14 天的窗口用 Issue 的 `endedAt`）；依赖项旁边的状态。
  - `workflow-state.ts` 里的 `ended`（`workflowOptions` 用它决定给不给「重新打开」、要不要先重新打开才能改）改成第 8 节的写法：执行没在进行、并且不是开着的草稿。已关的草稿（U1）的表单和启动按钮跟着它：不能直接编辑和启动。
  - 不改的：按执行状态决定能做什么的判断（`lib/session-state.ts`、`lib/issue-header.ts` 等处的 `done` / `cancelled` 判断）照旧看 `run.status`。改的时候发现哪一处在对不上的情形下明显不对，列进总结，不顺手改。
  - 测试：`workflowStateOf`、`workflowOptions`、`tabOf` 对 U1、U3（代表 U3 到 U9）、U10、U11 各一条，断言牌子、可选的操作、Tab。说明条等新的界面元素不做（第 11 节）。
  - 这一期的数据上结果不变：`labels.golden.json` 那条测试不改就过，现有测试的期望不改。
- [x] **A2b CLI 和 e2e 的辅助代码**（后端）
  - CLI 的 `overview`、`issue create` 改读 `run.*`，升版本号，重新编译 dev 的二进制。`issue create` 会话里、会话外两条路都测。
  - `apps/e2e/src/api.ts` 把新结构摊平成 `src/types.ts` 那份；测试文件不改。
- [x] **A3 迁移**（后端，M1、M2、M3 依次做，每份单独提交）
  - 每份：改 `schema.ts`、改收口的那几个文件的内部、写迁移和 CHECK、写回填测试、在 dev 库的拷贝上演练并对照导出，都过了才把迁移目录放进 `drizzle/`。
  - 三个地方每份迁移都要看一遍，它们用原生 SQL 或按表名登记，类型检查指不出漏改：`src/cli/verification-remove.ts`、`src/cli/issue-move.ts`、`domain/removal-references.ts`（连同 `removal-scope.ts`）。下面各写了每份要改什么。
  - **M1** 同时做：
    - 版本号换到 `issue_revisions`（只改 `changes.ts` 里面）。
    - 看板的 `previousCategoryId` 取代 `restoreCategoryId`，去掉各函数的 `targetCategoryId` 参数和 A1b 记的那条例外。
    - `dev-to-live.ts`：导出加 `formatVersion: 2`，整行复制改成四张表。
    - `issue-move.ts`：那一条 `UPDATE issues`（`:134`）拆成三条：`projectId`、`number` 留在 `issues`，`taskBranch`、`mainReleasedAt` 到 `issue_runs`，`categoryId` 到 `kanban_placements`；推进 `updatedAt`（`:141`）改成同时推进 `issue_revisions`。读类别（`:96`）改读 `kanban_placements`。
    - `verification-remove.ts`：清 `issues` 上 `errorText` 和关注那几列（`:260-269`）、按 `attentionActivityId` 找别的 Issue（`:290-294`）都改到 `issue_runs`。
  - **M2** 同时做：
    - `removal-scope.ts`：删动态改到 `issue_run_activities`，同时删它们的关注区间；清空会话照第 3 节留下 `edited`，并调 Issue 本身那个删三种动态的函数。
    - `removal-references.ts`：`removalTables` 加 `issue_run_activities`、`issue_attention_spans`；`issue_activities.sessionId->sessions.id` 换成 `issue_run_activities.sessionId->sessions.id`。
    - `verification-remove.ts`：查删动态（`:233-245`）改到 `issue_run_activities` 并带上它们在 `issue_attention_spans` 里的行；按动态 ID 找 `attentionActivityId`（`:287`）的那批 ID 从新表取。
    - `issue-move.ts`（`:146-157`）：`main_released` 插进 `issue_run_activities`，`comment` 插进 `issue_activities`，两条都从 `issue_timeline_counter` 取 `position` 并推进计数器。
    - `dev-to-live.ts` 的 `addDraft` 经记动态的函数写 `created`；`agentActivity` 合两张表。
  - **M3** 同时做：
    - `verification-remove.ts`：找没人指向的 `files`（`:192-202`）多加一个条件，`issue_attachments` 指着的不算。漏了它会把附件的文件列进待删。
    - `removal-references.ts`：登记 `issue_attachments.fileId->files.id`（照 `issue_item_versions.fileId->files.id` 的写法）。漏了防漏检查会直接报错。
    - `domain/files.ts` 的 `deleteUnreferencedFiles` 多查 `issue_attachments`。
    - `apps/e2e/src/hosted/plan-seed.ts` 改到 `issue_attachments` 上（第 6 节），同一个提交；在 `apps/e2e` 里跑 `pnpm test:hosted test/hosted-sandbox.test.ts test/hosted-changes.test.ts`。
    - `ISSUE_ITEM_TYPES` 去掉 `attachment`。
- [x] **A1e 执行和看板对 Issue 状态变化的反应**（后端；在 A3 之后）
  - `closeIssue`、`reopenIssue` 可以不经执行直接调（二期的入口会这样调；这一期只有测试这样调）。
  - 执行登记在 `onIssueChanged` 上的反应：Issue 从 `open` 变成关、执行状态是 `waiting` 时撤掉排队，走「取消排队」那条路（`dequeue` 的 `outcome` 用 `dropped`，然后 `restoreAfterQueue`），四种排队条目都算。别的情况不动执行：不停进程、不清关注、不放开主分支、不回收 worktree；Issue 被重新打开时也不动、不置关注。
  - 登记的顺序改成执行、看板、合成读取（第 4 节）。
  - 看板的规则加上 Issue 的状态这个输入（第 5 节的表）；撤掉一个排队中的启动时，已关的 Issue 进 Done 列，不回原来那一列。
  - 执行结束（完成、取消、确认通过、合并完成）时：Issue 还开着才调 `closeIssue`；已经关了就只结束执行，Issue 的状态和结束时间不改，`accepted` / `cancelled` 记在执行的动态里（U7、U8、U12）。
  - 旧页面的「重新打开」：Issue 关着就调 `reopenIssue`，执行结束了就重新打开执行，两件事各看各的。Issue 本来开着的（U13）不记 `reopened`，关注「重新打开」不挂动态。已关的草稿（U1）重新打开只开 Issue。
  - 合成读取里用「显示用的状态」的地方：`listWorkbench` 列哪些 Issue（已结束的看这张表，14 天按 `issues.endedAt` 算）、依赖项的状态。`Issue` 上的 `run.status` 原样给，不改写。
  - 测试见「测试与验证」里「第 8 节定下的每一行」。这一期的数据上结果不变：两份 golden 和现有测试的期望不改。
- [x] **A4 收口**
  - `API_VERSION` 108：删平铺的旧字段（`packages/http` 单独提交；Server 映射、假 Server、契约说明、录指纹）。后端做 Server 和契约，前端收 Web 里类型检查指出的漏改。
  - 文档和代码同一个提交里改：`kb/docs/server-api.md`、`glossary.md`（Issue 的状态和执行状态分成两条、类别归看板、「Issue 执行会话」和「执行会话」的区别）、`server-internals.md` 的代码地图、`server-cli.md` 的导出格式；`apps/server/AGENTS.md` 和两个新的模块 `AGENTS.md`。`pnpm check:terminology`。
  - 根 `AGENTS.md`、`kb/known-issues.md`、`kb/next-up.md`、总 plan 的勾选由协调者改。

### 测试与验证

#### 每条验收标准对应的测试

| 验收标准 | 测试 |
|---|---|
| 1 主表上没有类别、执行状态、设置、关注、搁置的列 | Server 测试：`pragma_table_info('issues')` 正好是那 10 列。边界测试：`issues/` 不 import 另三个模块、不引用它们的表 |
| 2 看板上拖动，Issue 本身一个字不变 | Server 测试：建草稿，记下它在 `issues`、`issue_activities`、`issue_attachments`、`issue_dependencies` 里的全部行；经 `POST …/move` 从 Backlog 拖到 To Do；再读一遍逐字节相同；变了的只有 `kanban_placements` 和 `issue_revisions`（版本号，不是 Issue 的内容）；收到一条 `revision` 更大的 `issue.updated` |
| 3 等审阅 plan 的 Issue：状态是 `open`，旧页面仍是等审阅 | Server 测试：走到 plan 待审阅，`issues.state` 是 `open`，接口上 `run.status` 是 `running`、关注是 `plan`。旧页面上的显示由对照里的标签守（合成库里有这种情况） |
| 4 重构前后逐个相同 | 下面的对照测试，和真实数据上的对照 |
| 5 e2e 全部通过、期望不改 | 最终验证跑一次 `apps/e2e` 的 `pnpm e2e`；审阅时看 `apps/e2e/test/` 的 diff 是空的 |

#### 对照（验收标准 4）

两份实现必须一致，所以写成对照测试（`kb/docs/testing.md`「按代码的形状选测试」），两层：

1. **仓库里的，每步都跑**：A0 录的两份 golden。Server 那条装入合成的旧库、执行到当前为止的全部迁移、导出 `display.json`，要等于 `display.golden.json`；Web 那条从同一个库导出的 `wire.json` 算标签，要等于 `labels.golden.json`。接口结构变的两步（107、108）要用新代码重新生成 Web 测试读的 `wire.json`，golden 不许动。新写的时候把合成库里一个值改掉，看它变红一次。
2. **真实数据上的，开始和最后各一次**：用 live 库的只读副本（协调者提供，放在 `tmp/2026-12-13-deck/data/`；执行者不读 `~/.vibench`）。开始时用 A0 的代码导出，录下 `display.before.json` 和 `labels.before.json`，放在 `tmp/` 里不提交。A3 之后用 `pnpm migration:drill` 把副本的拷贝迁到新结构，用新代码再导出，两个文件逐字节相同才算过。同时记下演练打印的耗时、行数变化、外键和完整性检查。dev 库（现在 37 个 Issue，只有草稿、已完成、已取消三种状态）照同样的办法走一遍，但它覆盖不够，不能代替 live 的副本。

对照里比的是旧页面上显示的东西：状态牌、类别、关注（验收标准 4 点名的），加上搁置、排队和占用标签、动态的顺序和 `updatedAt`、版本号、项目列表（各列的数量、最近活动时间、顺序）、Workbench 的卡片和 Tab。会话里的内容不在这次改动里，不比。导出和算标签都用固定的 `now`（A0）。

#### 其余要写的测试

按代码的形状选：

- **看板规则**：三个输入的组合不多（3 × 10 × 2），全部列举；这一期能出现的组合上，新规则和旧的 `typesAllowedFor`（测试里留一份原样的拷贝）结果相同。`waiting` 回到 `draft` 回原来那一列、别的路回第一个 Backlog，各一条。
- **状态的对应**：十种执行状态逐个对一遍第 3 节的表；结束、重新打开、清空会话各一条，查两张表里写的值和记的动态。
- **版本号**：同一个事务里连着通知两次，得到两条 `revision` 递增的 `issue.updated`。先用「取三处时间的最大值」的写法看它失败一次。`refreshed` 不推进：看一眼 worktree、排队位置变了之后 `revision` 和项目的 `lastActivityAt` 都不变（这两条在 A1a 之前先写，对着现在的 `updatedAt` 是绿的，A1a、M1 之后仍然绿）。关注升降、排队、看板拖动、plan 审阅之后项目的 `lastActivityAt` 照现在那样变大。
- **启动前的并发检查**：准备 worktree 期间改了执行设置（只动 `issue_runs`，`issues` 的行没变），回来时拒绝启动（`issue_not_startable`）；分支名撞了、Server 自己写回新分支名的那一次不算变。用可注入的时机，不靠真的等。M1 之后把检查临时换成只比 `issues.updatedAt`，看它失败一次。
- **动态的合并**：合成库的动态列表顺序等于迁移前的；同一时间戳两边各记一条（结束一个排队中的 Issue、搁置加评论），顺序和现在一样。`/agent/v1` 读到的最近若干条动态和迁移前一样（两张表里的都有）。
- **动态的 `updatedAt`**：重新打开一个 Issue 再让它的关注了结，`reopened` 那条动态推出来的 `updatedAt` 比了结前的大，`issue_activities` 里那一行没被改；执行的动态同样测一条。先让关区间时不推进 `updatedAt` 看它失败一次。
- **迁移**：`test/migration.test.ts` 里每种回填情况一条：每种状态到 `state`、`endedAt` 两边都有、`previousCategoryId` 从排队条目来、两种 `edited` 和三种 `accepted` 各分到哪张表、带关注区间的动态（区间的 `updatedAt` 取旧行的）、带附件的 Issue；故意让一条 CHECK 对不上，整个撤销、库和迁移前逐表相同。
- **订阅**：listener 的顺序（执行先反应，看板再挪列，合成读取最后发推送，推送里已经是新的列）。
- **第 8 节定下的每一行**（A1e、W2）：这一期没有界面入口，只有这些测试守着。Server 在领域层直接调 `closeIssue`、`reopenIssue`，每行一条，断言执行的状态、排队、关注、主分支占用、看板的列、推送：
  - U1：草稿被关，执行仍是草稿，进 Done 列；旧页面重新打开后只有 Issue 打开，回 Backlog。
  - U2：四种排队条目各一条。关了之后条目没了，记了 `dequeued`（`dropped`），执行回到排队前的样子（启动的回草稿并进 Done 列；执行 plan 的回运行中、plan 等审阅；开会话的回原状态和关注；合并的回待合并、关注「可以合并」）。已关的 Issue 之后再排队不会被撤。排队失败了的不动。
  - U3：会话在工作时被关，进程没停，回合结束后自动验证照常开。
  - U4、U5：关注还在，`listWorkbench` 里还有这张卡片；进程已释放的不恢复。
  - U6：等待额度的到点照常继续。
  - U7：待验收时被关，之后「确认通过」只结束执行，Issue 的 `state`、`endedAt` 不变，`accepted` 在执行的动态里；有没合并的工作时照常进 To Merge。
  - U8：待合并时被关，在 To Merge 列，合并完成后 Issue 不变。
  - U9：占着主分支的被关，仍占着，后面排队的不动；「释放主分支」之后才放开。
  - U10：执行已结束的被重新打开，执行不动、没有新关注，回第一个 Backlog 列。
  - U11：`done` 改 `dropped`，只有 `issues` 的行和 Issue 本身的动态变，留在 Done 列。
  - U12：Issue 已关，旧页面取消执行，Issue 仍是 `done`，`cancelled` 记在执行的动态里。
  - U13：U10 之后旧页面重新打开，执行回到运行中、关注「重新打开」，Issue 没有多一条 `reopened`。
  - 「显示用的状态」3 × 10 种组合，Server 和 Web 各列举一遍，两边的期望值是同一张表。
  - Web 的三个函数的测试见 W2。
- **删除**：`test/session-removal.test.ts`、`test/verification-remove.test.ts` 的防漏检查认得新表和新外键。清空会话后留下的动态和现在一样：造一个 Issue，两种 `edited`、评论、`accepted`、`reopened`（带关注区间）和几条会话的动态都有，清空后剩 `created`、两种 `edited`、评论，关注区间表里没有它的行（这一条 A1 之前先写）。`verification-remove` 加一条：带附件的 Issue 删掉一次验证，附件的行和文件都还在（M3 之前先写；M3 之后把那个多加的条件去掉看它失败一次）。
- **附件不再是 item**（107）：`/items` 里没有附件，`issue.attachments` 里的 ID 和原来的 item ID 相同。
- **导出导入**：一份旧格式的导出文件还能导入；新格式导出再导入，三部分都在，版本号也在；`sync` 建的草稿动态有 `position`。
- **CLI**：`overview`、`issue create` 的文本输出不变，`issue create` 会话里、会话外各一条；`test/reads.test.ts` 不改就过。
- **托管检查**：M3 改了 `plan-seed.ts`，那一步在 `apps/e2e` 里跑用到它的两个托管文件。

#### 对着真实的 claude 走哪几步

改了 Server 的会话逻辑周边（写状态、结束与重新打开、排队、关注、类别），按 `kb/docs/verification-steps.md` 用 `pnpm stack` 走，模型用 Sonnet：

- 走查步骤 4（创建 Issue）、6（回合结束）、14（回答提问）、15（审阅、发回和执行 plan）。
- 「worktree 合并（To Merge）」第 1 步、「主分支占用与改成 worktree」、「排队与自动合并」。
- 「Issue 评论走查」第 5 步（取消时写评论）、第 6 步（清空会话后评论还在）。
- 「Coordinator 读写 Issue」（工具看到的状态没变）、「会话外的命令行」里的创建和评论。
- 「最后：核对全部 Issue」。另外在看板上拖一次草稿（Backlog 到 To Do 再拖进 In Progress），在项目列表、Workbench、Issue 页各看一眼状态牌。

这几步在 A3 和 A1e 都做完之后的代码上走一次；迁移过的 dev 库上再手工看一遍已有的 Issue（列表、看板、一个结束了的、一个带 plan 的）。

#### 收尾

每个任务收尾在根目录跑 `pnpm test --changed` 和 `pnpm typecheck`，总结里写固定的三行。W0、W1、W2 和 A4 加 `pnpm test:stories`。M3 加 `apps/e2e` 里那两个托管文件（它改了托管专用的造数据脚本）。`pnpm test:all` 和 `apps/e2e` 的 `pnpm e2e` 只在最终验证跑一次。会命中的核对项：R1（假 Server 和 e2e 的辅助代码跟上 Server）、R2（新文件进提交）、R7（状态的显示文字和术语表）。

#### 阻断标准

审阅时下面任何一条不过，就不签收：

1. **丢数据**：迁移的 CHECK、行数、逐列相等有任何一项对不上；任何 ID（Issue、动态、附件、item）变了；旧表的列没有全部搬到；合成库或真实数据副本上导出的 Issue 数、动态数和迁移前不同。
2. **旧页面显示变了**：仓库里的两份 golden 被改过；真实数据上 `display` 或 `labels` 前后不同；现有的 Server、Web 测试为了通过改了期望的值（只改取字段的路径不算；A2 点名的那几条「附件是 item」的测试和 W0 的 `sync.test.ts:1397` 是仅有的例外）；`apps/e2e/test/` 有改动；版本号在现在不推进 `updatedAt` 的操作之后变大了，或者现在推进的操作之后没变。
3. **迁移出错不能全身而退**：没有在拷贝上演练过；失败时没有整个撤销；重建表的 `INSERT … SELECT` 没列全旧列；要变少的表没有声明或声明多了；迁移之后外键检查、完整性检查有结果；某份迁移没有同时改 A3 点名的原生 SQL 脚本和删除策略。
4. **边界破了**：`issues/` 引用了另三个模块或它们的表；`issue-sessions/` 引用了 `kanban/` 或 `issue-views/`（包括为了发推送）；看板上拖动后 `issues` 的行变了；执行改了 `issue_activities` 的行；边界测试里留着没写理由的例外。
5. **接口**：改了结构或返回的内容没加 `API_VERSION`、没录指纹；A3 的提交改了接口上返回的东西；`/agent/v1` 的结构或 Web Push 的内容变了；107 的提交里删了旧字段。
6. **第 8 节**：实现和用户定下的做法不一致（包括 U2 以外的情形里动了执行，或者 U2 没撤排队）；某一行没有测试；Server 和 Web 对同一情形的显示口径不一致。

其余的（命名、文件怎么分、多余的抽象、测试写法）记成建议，不挡签收。
