---
created: 2026-11-10
tags:
  - refactor
  - naming
  - submissions
  - evidence
  - schema
  - http
  - cli
  - web
---

# 统一成提交：验收、Code Review、产物合成一种，证据变成提交里文件的角色

总 plan：[把 Agent 交上来的东西统一成「提交」，文件单独成一层](index.md)。这是 B 期，建在 A 期 [文件单独成层](file-layer.md) 之上。用词见总 plan「各期共用的概念」。

## PRD

### 背景

验收、Code Review、产物三样东西现在分在两套表、三个接口、三种类型里，名字各不相同，页面、命令行、术语表又各有叫法。证据是 Issue 的一种 item，却只属于某一次验收或 Code Review。原因见总 plan「背景」。

### 目标

三样东西合成一种「提交」，按种类区分；证据和报告是提交里文件的角色；从数据库到页面只用总 plan 词表里的词。

### 功能与交互

用户看得到的变化只有两处文字，Agent 看得到的变化只有一条读命令。其余行为都不变。

**页面文字**

- 「验收记录」「Code Review 记录」两个区块里，每一条的标签从「版本 N」改成「第 N 次」。区块标题、「共 N 次」、待处理卡片上的「第 N 次验收」不变。
- 产物区不变：仍按批显示，标题是 Agent 给的批次名，「全部产物（共 N 批）」不变。产物提交在页面上仍叫「一批」。
- 未生效的验收仍标「未生效」，仍然保留在列表里。

**Agent 的命令行**

- 读验收和 Code Review 的命令从 `vibench record acceptance|review [--version N]` 改成 `vibench submission acceptance|review [--number N]`。输出里说「第 N 次」，不再说版本。
- 旧的 `vibench record … --version N` 继续可用，但不再出现在帮助里：正在进行的会话的说明、你保存过的提示词里写的都是旧命令，不能让它们断掉。等 live 上没有旧会话之后再去掉。
- 本机的命令行可能比 live 的 Server 新（dev 和 live 共用一个命令行）。新命令行连到还没升级的 Server 时，读验收和 Code Review 照样能用。
- `vibench artifacts`、`vibench artifact <名字>`、`vibench plan` 不变。`--version` 之后只用于 plan 和产物这两种真有版本的东西。
- `vibench report` 和它的全部参数不变。

**发给 Agent 的文字**

- 会话说明和提示词默认值里提到读验收、Code Review 结果的地方，换成新命令。
- 提示词里「第几次验收」「第几次 Code Review」两个变量改名：`{{acceptanceRound}}` 改成 `{{acceptanceNumber}}`，`{{reviewRound}}` 改成 `{{reviewNumber}}`。你保存过的提示词和会话模板里用到这两个变量的地方，升级时自动换成新名字，其余文字一个字不动。

**运维命令**

- 重跑独立验收的命令，指定第几次的参数从 `--round N` 改成 `--number N`（`pnpm acceptance:remove` 和 `pnpm live remove-acceptance`）。

**历史数据**

- 升级前的每一条验收、Code Review、产物批次都还在，序号、结论、待确认项、未生效标记、文件和顺序都不变。
- Reporter 上线前交的验收文件当时算作产物，升级后照样能在验收记录里打开。
- 动态里已有的「交了产物」「交了验收结论」「交了 Code Review 报告」照常显示，点开能跳到对应的那一条。

**术语表和文档**

- 术语表里「批次」改成「提交」，「版本」一条去掉验收的含义，新增「序号」「文件的角色」。接口文档、命令行文档、Web 文档同步改。

### 不做的事

- 不改 Reporter 的流程和 `vibench report` 的参数。
- 不把页面上的验收记录、Code Review 记录、产物区合成一个列表：三个区块各读各的种类。
- 不改产物的规则：按名字累加版本，内容相同跳过，全部相同不建空的提交。
- 不改验收的规则：结论什么时候生效、什么时候进入待验收、什么时候作废。
- 不给产物提交加序号的显示。
- 不新增提交的种类（比如合并结果）。

### 验收标准

- [x] 验收记录和 Code Review 记录里每一条写「第 N 次」，页面上不再有指次数的「版本 N」。
- [x] 升级前后，同一个 Issue 的验收记录、Code Review 记录、产物区逐条一致，每个文件都能打开。
- [x] 升级后走一遍真实的开发、Code Review、验收，并让 Agent 交一批产物：三种提交都出现，动态里的三条都能跳到对应位置。
- [x] 在会话里运行 `vibench submission acceptance`、`vibench submission review --number 1` 能读到结论、报告全文和证据的本机路径；`vibench record acceptance` 得到同样的内容；`vibench --help` 里没有 record。
- [x] 新命令行连到升级前的 Server，`vibench submission acceptance` 仍能读到内容。
- [x] 保存过的提示词里的 `{{acceptanceRound}}` 升级后变成 `{{acceptanceNumber}}`，渲染出的次数正确，其余文字不变。
- [x] 证据不再出现在 Issue 的 item 列表里；产物和 plan 的版本历史不变。
- [x] 删除会话、重跑独立验收之后，这条会话的提交和文件一起消失。
- [x] 术语表、接口文档、命令行帮助和代码标识符里，batch、record、指次数的 round、指产物提交的 upload 不再出现。例外只有命令行保留的 `record` 旧别名和它对旧 Server 的兼容代码。

## Tech Design

### 现状

**表**（`apps/server/src/db/schema.ts`，A 期之后）

- `acceptance_submissions`：验收和 Code Review 共用，`kind` 区分。`round` 在 `(issueId, kind)` 内唯一。`reportVersionId` 指向报告那一版，`planVersionId` 指向旧流程的验收方案。`settledAt`、`invalidatedAt`、`turnKey` 是 Reporter 之前「结论等回合正常结束才生效」留下的。
- `acceptance_files`：批次到证据版本的关联，`versionId` 是主键。
- `artifact_uploads`、`artifact_upload_files`：产物批次和它的版本，结构与上面两张相同，少了结论、多了 `title`。
- `session_reports` 上有 `submissionId`、`reviewSubmissionId`、`uploadId` 三个外键，指向这份回报生成的批次。
- `issue_items.type` 有 `evidence`：每个证据文件一个 item、一个第 1 版。唯一索引 `issue_items_name` 因此带 `WHERE type <> 'evidence'`。

**Server**

- 写入只有一处：`domain/reports.ts` 的 `applyReport`，调 `applyArtifacts`（产物批次）和 `applySubmission`（验收、Code Review 批次），两段结构相同。
- 读取：
  - `domain/acceptance.ts` 的 `batches`、`artifactRefs`，`domain/artifact-uploads.ts` 的 `uploads`、`turnUploads`，经 `domain/issues.ts` 的 `listAcceptances`、`listReviews`、`listUploads` 给三个路由（`http/app.ts`）。
  - `domain/queries.ts` 的 `acceptancesOf` 算出会话上的 `acceptance`、`review`、`report`（`views.ts` 的 `toSessionView`）。
  - `domain/prompts.ts` 的 `latestAcceptanceReport`、`acceptanceValues`、`acceptanceIssueValues` 读报告正文和次数；`domain/push.ts` 的 `noticeFor` 读待确认项的数量。
  - `domain/agent-api.ts` 的 `agentAcceptanceBatch`、`agentArtifact(s)`，路由在 `http/agent.ts`（`/records/:kind`、`/artifacts`）。
  - `domain/sessions/service.ts` 的 `keepMerge` 读 `report.submissionId`，`startFollowUp` 读 `report.reviewSubmissionId`。
- 已经没有效果的代码：
  - `domain/acceptance-turn.ts` 的 `reviewTurnInvalid`、`acceptanceTurnInvalid` 没有调用方。
  - `invalidateAcceptance` 在 `queries.ts` 的 `insertItem` 和 `sessions/ingest.ts` 的 `ingestEvent` 里被调用，但它只改 `settledAt` 为空的行，而唯一的写入处总是填上 `settledAt`，Reporter 的迁移又把历史上未生效的行都标了作废，所以它永远改不到行，`ingest.ts` 里的 `voided` 永远是 false。
  - `domain/acceptance.ts` 里 `checkFiles`、`AcceptanceSubmission`、`ReviewSubmission`、`MAX_SUBMISSION_BYTES` 没人用，文件头部有一批没用到的 import。
  - `planVersionId` 只会写入 null；`acceptance_plan_uploaded`、`acceptance_requested`、`review_requested` 三种活动没有代码再产生。
  - `test/support/acceptance-plan.ts` 调的是已返回 410 的接口，没有测试用它。
- 文件读取：`domain/artifact-files.ts` 的 `ArtifactFiles`、`http/artifact-file.ts` 的 `artifactHeaders`，地址是 `/api/issues/:issueId/items/:itemId/versions/:version/file` 和 `/file/state`。

**契约**（`packages/http/src`）：`acceptance.ts`（`AcceptanceBatch`、`AcceptanceList`、`ArtifactRef`、`SessionAcceptance`）、`follow-ups.ts`（`ReviewBatch`、`ReviewList`）、`uploads.ts`（`ArtifactUpload`、`ArtifactUploadList`）、`agent.ts`（`AgentAcceptanceBatch`、`AgentArtifact`）。已停用接口留下的类型没有生产代码使用：`AgentAcceptanceRequestResult`、`AgentAcceptanceSubmitResult`、`AgentSubmissionManifest`、`AgentAcceptancePlanManifest`、`AgentAcceptancePlanResult`、`AgentArtifactUploadManifest`、`AgentArtifactUploadResult`、`AgentReviewSubmitResult`、`ReviewFollowUp`；`AgentHandoffResult` 只有 Storybook 的假 Server 在用。`API_VERSION` 现在是 27。

**命令行**（`apps/cli`，0.11.0）：`record acceptance|review [--version N]` 请求 `/agent/v1/records/:kind`，`render.ts` 的 `renderRecord` 输出；`artifact` 的版本历史里有 `batchTitle`。

**Web**（`apps/web`）

- 三个查询 `useAcceptances`、`useReviews`、`useArtifactUploads`，三个缓存键，`lib/sync.ts` 里三个 `touch…`。报告正文用 `useVersionContent` 按「item 加版本号」读。
- 所有文件（产物、证据、附件）共用 `features/acceptance/ArtifactViewer.tsx`，地址由 `lib/api/client.ts` 的 `artifactFileUrl`、`readArtifactText`、`artifactFileState` 经 `versionPath` 拼出。附件用 `lib/attachments.ts` 的 `attachmentRef` 拿 item id 充当。
- 没有效果的代码：
  - `BatchGroup` 收下 `onRecord` 却从不调用，整条链（`ShowRecord`、`ArtifactBatchesDialog` 的 `toRecord`、`ArtifactsSection` 和 `PendingAction` 里层层传递的 prop、`IssueColumn` 的 `showRecord`、`recordPick`、`scrollToRecord`、`SubmissionRecord` 的 `pick`）都是死的。
  - `lib/artifact-batches.ts` 的 `artifactBatches` 有四个不用的参数，`ArtifactBatch.kind` 只有一个值，`lib/acceptance.ts` 的 `recordBatches` 原样返回。
  - `storybook/scenes/artifacts.ts` 的 `artifactsWithRecords`、`artifactsWithPlan` 没有调用方。

### 方案

把两套批次表合成 `submissions` 加 `submission_files`，关联表直接指向 A 期的 `files` 并带上角色；证据的 item 和版本删掉；HTTP、命令行、Web 换成一个 `Submission` 类型和一个文件地址；顺手删掉上面列出的死代码。

关键决定：

- **一张表，三种 kind。** `acceptance`、`review`、`artifacts`。各自独有的列（`verdict`、`confirmItems`、`invalidatedAt`、`title`）可空。被否决的做法：验收和 Code Review 一张、产物一张。那只是把现在的两套表改了名，回报生效时仍要写两种形状。
- **旧的 id 原样保留。** 历史行继续用 `acs_…`、`aup_…`，新行用 `sub_…`。动态里存着产物批次的 id，换掉 id 就要改动态的快照。
- **关联表带角色，取消专用指针。** `role` 取 `report`、`evidence`、`artifact`、`acceptance_plan`。`reportVersionId`、`planVersionId` 两列变成关联表里的行。`acceptance_plan` 只有旧数据有。
- **来源外键反过来放。** `submissions.reportId` 取代 `session_reports` 上的三个外键，Reporter 之前的旧行为空。
- **证据不再是 item。** 迁移把证据文件挂到提交上，删掉证据的版本和 item，`ISSUE_ITEM_TYPES` 去掉 `evidence`，唯一索引去掉例外。
- **Reporter 之前以产物类型存的验收文件，两边都保留。** 它们的文件既被提交指向，也仍是产物 item 的一版。不把它们转成纯证据：同一个产物 item 可能混着验收交的版本和后来单独交的版本，版本号不能改，拆开没有收益。
- **`settledAt` 删掉，`invalidatedAt` 留着。** 前者没有读它的地方；后者是页面上「未生效」的依据。连带删掉 `invalidateAcceptance` 和两处调用。`sessions.acceptancePlanVersionId` 不删：它是外键列，删它要重建 `sessions` 表，为一个空列不值得冒这个险。
- **Web 一次读一个 Issue 的全部提交**，页面上的三个区块在客户端按 kind 过滤。一个路由、一个缓存键、一个失效函数。被否决的做法：带 `kind` 参数分三次读，那样又是三套。
- **文件地址改成 `/api/issues/:issueId/files/:fileId`。** 报告正文也按文件读，不再经版本的 `content`。有文件的版本，`content` 以后写空串，迁移把已存了字节的清空。
- **动态的种类和快照字段跟着改名**（见「数据变动」）。快照本来不改，这次是改名不是改内容，用 SQL 一次改完，避免代码里长期留着两套名字。
- **命令行保留 `record` 别名，并能回退到旧接口。** 原因是三件事同时成立：dev 和 live 共用一个命令行，开发期间本机的命令行会比 live 的 Server 新；命令行只升不降，live 回滚后也是新命令行配旧 Server；进行中的会话的说明里写的是旧命令。回退只做一层：新路由返回旧 Server 的「接口不存在」时改请求旧路由，把旧字段名换成新的。
- **已停用接口留下的类型和假 Server 入口一起删。**
- **错误码和响应头里的 artifact 改成 file**（证据超限不该报「产物」）：见「逻辑变动」。

### 数据变动

`schema.ts`：

```ts
export const SUBMISSION_KINDS = ['acceptance', 'review', 'artifacts'] as const;
export const SUBMISSION_FILE_ROLES = ['report', 'evidence', 'artifact', 'acceptance_plan'] as const;

export const submissions = sqliteTable('submissions', {
  id: text().primaryKey(),                       // sub_…；历史行保留 acs_… / aup_…
  issueId: text().notNull().references(() => issues.id),
  sessionId: text().notNull().references(() => sessions.id),
  kind: text({ enum: SUBMISSION_KINDS }).notNull(),
  number: integer().notNull(),                   // 同一 Issue、同一 kind 内从 1 起
  reportId: text().references(() => sessionReports.id),   // 旧行为 null
  conclusion: text(),
  verdict: text({ enum: ACCEPTANCE_VERDICTS }),  // 只有 acceptance
  confirmItems: text({ mode: 'json' }).$type<string[]>(), // 只有 acceptance
  title: text(),                                 // 只有 artifacts
  turnKey: integer().notNull().default(0),
  invalidatedAt: text(),
  createdAt: text().notNull(),
}, (t) => [
  uniqueIndex('submissions_number').on(t.issueId, t.kind, t.number),
  index('submissions_session').on(t.sessionId, t.turnKey),
  index('submissions_report').on(t.reportId),
]);

export const submissionFiles = sqliteTable('submission_files', {
  submissionId: text().notNull().references(() => submissions.id),
  fileId: text().notNull().references(() => files.id),
  role: text({ enum: SUBMISSION_FILE_ROLES }).notNull(),
  position: integer().notNull(),
}, (t) => [primaryKey({ columns: [t.submissionId, t.fileId] }), index('submission_files_file').on(t.fileId)]);
```

- 删除 `acceptanceSubmissions`、`acceptanceFiles`、`artifactUploads`、`artifactUploadFiles`。
- `sessionReports` 去掉 `submissionId`、`reviewSubmissionId`、`uploadId`（drizzle-kit 会生成重建表的迁移，`INSERT … SELECT` 要列全其余每一列）。
- `ISSUE_ITEM_TYPES` 去掉 `evidence`；`issue_items_name` 去掉 `WHERE`。
- `ACTIVITY_KINDS`：`artifacts_uploaded` 改成 `artifacts_submitted`。`IdPrefix` 加 `sub`，去掉 `acs`、`aup`。

迁移 `<时间>_submissions`，建表之后手写的部分按这个顺序：

1. **提交**：`acceptance_submissions` 每行一条，`number = round`；`artifact_uploads` 每行一条，`kind = 'artifacts'`，`number` 用 `row_number() OVER (PARTITION BY issueId ORDER BY createdAt, rowid)`。`reportId` 从 `session_reports` 的三个外键反查。
2. **文件关联**：都经版本的 `fileId` 取文件。先写报告（`reportVersionId`，`role = 'report'`，`position = 0`），再写验收方案（`planVersionId`，`acceptance_plan`），再写证据（`acceptance_files`，排除已作为报告写入的），最后写产物（`artifact_upload_files`，`artifact`）。
3. **核对**（做法同 A 期的 CHECK 表，任何一条不成立就整个撤销）：
   - `submissions` 行数等于两张旧表之和；
   - `submission_files` 行数等于旧的两张关联表加非空的 `reportVersionId`、`planVersionId` 之和，减去第 2 步排除的重复；
   - 每个 `evidence` 类型的版本，它的文件都已在 `submission_files` 里。
4. **删证据的 item 和版本**：`-- vibench:removes-rows issue_item_versions, issue_items`，只删 `type = 'evidence'` 的 item 和它的版本。文件留在 `files`。
5. **清空重复的正文**：`UPDATE issue_item_versions SET content = '' WHERE fileId IN (SELECT id FROM files WHERE bytes IS NOT NULL)`。
6. **动态**（`issue_activities`，JSON 用 `json_set`、`json_remove`）：

   | 旧 | 新 |
   |---|---|
   | `acceptance_submitted` 的 `data.round` | `data.number` |
   | `review_submitted` 的 `data.round` | `data.number` |
   | `kind = 'artifacts_uploaded'`，`data.uploadId` | `kind = 'artifacts_submitted'`，`data.submissionId` |
   | `agent_reply` 的 `data.uploads` | `data.submissions` |

7. **保存过的提示词**：`prompts.content` 和 `session_templates.content` 里，`{{acceptanceRound}}` 换成 `{{acceptanceNumber}}`，`{{reviewRound}}` 换成 `{{reviewNumber}}`（`replace()`）。
8. **删旧表**：四张旧表各带 `-- vibench:removes-rows`；重建 `session_reports`；重建索引 `issue_items_name`。

已有会话存下来的会话说明（`sessions.sessionNote`）不改，里面的旧命令靠命令行的别名继续可用。

### 逻辑变动

**`packages/http`（单独提交，说明里写原因）和 `packages/connection`**

| 文件 | 改动 |
|---|---|
| `src/submissions.ts`（新） | `SubmissionKind`、`FileRole`、`FileRef`、`AcceptanceSubmission`、`ReviewSubmission`、`ArtifactSubmission`、`Submission`（三者的联合，按 `kind` 区分）、`SubmissionList`、`FileState`（原 `ArtifactFileState`）。 |
| `src/acceptance.ts` | 只留 `AcceptanceVerdict` 和 `SessionAcceptance`（`round` 改 `number`），其余删除，文件头注释重写。 |
| `src/uploads.ts` | 删除。 |
| `src/follow-ups.ts` | 删 `ReviewBatch`、`ReviewList`、`AgentReviewSubmitResult`、`ReviewFollowUp`、`AgentHandoffResult`。 |
| `src/items.ts` | `IssueItemType` 去掉 `evidence`；`IssueItemFile` 加 `id`、`path`；`IssueItemVersion.filePath` 只表示 plan 的位置；注释里「acceptance sessions submitted」的旧说法重写。 |
| `src/attachments.ts` | `IssueAttachment` 加 `fileId`。 |
| `src/sessions.ts`、`src/push.ts` | `Session.review.round`、推送通知里的 `round` 改 `number`。 |
| `src/activities.ts` | 按「数据变动」第 6 项改种类和字段。 |
| `src/agent.ts` | `AgentAcceptanceBatch` 改 `AgentSubmission`（`round` 改 `number`，`batches` 改 `submissions`）；`AgentArtifact.versions[].batchTitle` 改 `submissionTitle`；`AgentSubmissionEntry` 改 `AgentFileEntry`；删掉「现状」列出的五个停用类型。 |
| `src/prompts.ts`、`src/common.ts` | 变量名和错误码的注释。 |
| `packages/connection/src/version.ts` | `API_VERSION` 改 28，按 `packages/connection/AGENTS.md` 运行 `pnpm api:contract --record --base HEAD`。 |

```ts
export interface FileRef {
  id: string;                 // fil_…：GET /api/issues/:issueId/files/:id
  name: string;
  mime: string;
  size: number;
  stored: boolean;
  deviceId: string | null;
  path: string | null;
  /** 这个文件同时是某个产物的一版时：全部产物里显示「第 N 版」用。 */
  artifact: { itemId: string; version: number } | null;
}
interface SubmissionBase { id: string; number: number; sessionId: string; submittedAt: string; files: FileRef[] }
export interface AcceptanceSubmission extends SubmissionBase {
  kind: 'acceptance'; verdict: Open<AcceptanceVerdict>; conclusion: string | null; confirmItems: string[];
  report: FileRef | null; acceptancePlan: FileRef | null; invalidatedAt: string | null;
}
export interface ReviewSubmission extends SubmissionBase { kind: 'review'; conclusion: string | null; report: FileRef }
export interface ArtifactSubmission extends SubmissionBase { kind: 'artifacts'; title: string }
```

`files` 对验收和 Code Review 是证据（不含报告和验收方案），对产物是这一批的产物文件，都按 `position` 排。

**`apps/server`**

| 文件 | 改动 |
|---|---|
| `src/domain/submissions.ts`（新） | 取代 `acceptance.ts` 的读取部分和 `artifact-uploads.ts`：`submissionsOf(tx, issueId)`（全部 kind，按 `createdAt`、rowid）、`insertSubmission`、`turnSubmissions`（原 `turnUploads`，只取产物提交的 id）、`latestSubmissionsOf`（原 `queries.ts` 的 `acceptancesOf`）；文件的校验 `checkSubmittedFiles`（原 `checkEvidence`）、`checkArtifactTitle`（原 `checkUpload` 里对标题的部分）；限额常量和 `SubmittedFile`。 |
| `src/domain/files.ts` | 加 `fileRefs(tx, fileIds)`（原 `artifactRefs`，带出 `artifact`）、`fileText(tx, fileId)`（存了字节的文本文件解码，其余返回 null）、`newFile`（原 `acceptance.ts` 的 `artifactFile`，不再产出 `content`）、类型表 `FILE_TYPES`（原 `ARTIFACT_TYPES`）。`deleteUnreferencedFiles` 把 `submission_files` 指向的也算作有人指向。 |
| `src/domain/reports.ts` | `applyArtifacts` 和 `applySubmission` 合成一个按 kind 写提交的函数：证据、报告用 `insertFile` 直接建文件再挂到提交上；产物仍走 `addArtifactVersion`（按名字累加版本、sha256 相同跳过、全部相同不建提交），再把那一版的文件挂上。写入 `reportId`，不再回写 `session_reports` 的三个外键。 |
| `src/domain/issue-items.ts` | 删 `addEvidenceVersion`；`addArtifactVersion` 的 `content` 写空串。 |
| `src/domain/acceptance.ts` | 删除。`afterIdleTurn` 搬到 `reporter.ts`（它决定要不要开始回报，顺便解开两个文件的互相引用）；`acceptanceUser` 改名 `ownerUserId` 搬到 `queries.ts`（它返回的是这台 Server 的主人，Reporter 和合并也在用）；`ACCEPTANCE_SESSION_NAME`、`ACCEPTANCE_SESSION_TITLE` 搬到 `session-templates.ts`。 |
| `src/domain/artifact-uploads.ts` | 删除。 |
| `src/domain/acceptance-turn.ts` | 改名 `turn-key.ts`：`acceptanceTurnKey` 改 `logicalTurnKey`，`isAcceptanceContinuation` 改 `continuesTurn`；删 `acceptanceTurnInvalid`、`reviewTurnInvalid`、`invalidateAcceptance`。 |
| `src/domain/queries.ts`、`src/domain/sessions/ingest.ts` | 去掉 `invalidateAcceptance` 的调用和 `voided` 分支。 |
| `src/domain/views.ts` | `SessionSubmissions` 的行类型换成 `submissions` 的；`toSessionView` 输出 `number`；`IssueAttachment` 带 `fileId`；版本的 `file` 带 `id`、`path`。 |
| `src/domain/issues.ts` | `listAcceptances`、`listReviews`、`listUploads` 合成 `listSubmissions`；删没人用的 `getItemFile`。 |
| `src/domain/prompts.ts` | `latestAcceptanceReport`、`acceptanceValues`、`acceptanceIssueValues` 改读 `submissions` 和 `fileText`；变量名改 `acceptanceNumber`、`reviewNumber`；合并提示词默认值里的 `vibench record acceptance` 改 `vibench submission acceptance`、「record was invalidated」改 submission。改之前读 `kb/docs/agent-messages.md`。 |
| `src/domain/agent-access.ts` | `cliUsage`、`readCommands` 里的 `record` 两行和末尾一句换成 `submission … [--number <N>]`。 |
| `src/domain/agent-api.ts` | `agentAcceptanceBatch` 改 `agentSubmission`；报告全文用 `fileText`；`agentArtifact` 的标题从 `submissions.title` 取；`DeliverAgentFile` 的最后一个参数改成文件 id。 |
| `src/domain/attachment-delivery.ts` | `deliverVersionFile` 改 `deliverFile`，按文件 id 取文件，送达目录的键用文件 id；附件仍用 item id（旧路径不能变，`apps/cli/AGENTS.md`）。 |
| `src/domain/sessions/service.ts` | `keepMerge`、`startFollowUp` 改成查「这份回报有没有某种 kind 的提交」；`versionFile` 改 `deliverFile`。 |
| `src/domain/sessions/activity-events.ts` | `agent_reply` 写 `submissions`。 |
| `src/domain/sessions/removal.ts` | 范围和删除顺序换成 `submission_files`、`submissions`；动态按 `kind` 加 `data.number` 匹配，另加 `artifacts_submitted` 按 `data.submissionId` 匹配。 |
| `src/domain/removal-references.ts` | 说明表、`removalTables`、两张策略表按新外键重写。 |
| `src/domain/push.ts` | `noticeFor` 改读 `submissions`。 |
| `src/domain/artifact-files.ts` | 改名 `file-serving.ts`，类改 `FileServer`，地址从版本换成 `{ issueId, fileId }`；响应头 `X-Artifact-Changed` 改 `X-File-Changed`。 |
| `src/http/artifact-file.ts` | 改名 `file-headers.ts`，`artifactHeaders` 改 `fileHeaders`。 |
| `src/http/app.ts` | 三个列表路由换成 `GET /api/issues/:issueId/submissions`；文件路由换成 `GET /api/issues/:issueId/files/:fileId` 和 `…/state`，删掉版本下的 `/file`、`/file/state`。 |
| `src/http/agent.ts` | `/records/:kind?version=` 换成 `/submissions/:kind?number=`，响应的键是 `submission`。 |
| `src/http/api-contract.ts` | `API_ROUTES` 按新路由改；`API_ACCEPTANCE_PLANS`、`API_ARTIFACT_UPLOADS` 两个常量删掉或改成提交的。 |
| `src/errors.ts` 及抛出处 | 错误码 `artifact_too_large`、`artifact_type_not_allowed`、`invalid_artifact_name`、`artifact_manifest_mismatch`、`artifact_file_gone`、`artifact_file_unreadable` 的前缀 `artifact` 一律改 `file`（`file_too_large`、`file_type_not_allowed`、`invalid_file_name`、`file_manifest_mismatch`、`file_gone`、`file_unreadable`）；提示文字里指证据的「产物」改成「文件」。 |
| `src/cli/acceptance-remove.ts` | 原始 SQL 换成新表；参数 `--round` 改 `--number`。 |
| `test/support/acceptance-plan.ts` | 删除。 |

**根目录 `deploy/`（单独提交）**：`deploy/live.ts` 的 `remove-acceptance` 把 `--number` 转给 Server 的命令，`deploy/test/live.test.ts` 跟着改。

**`apps/cli`**（改之前读 `apps/cli/AGENTS.md`；版本升到 0.12.0）

- `src/args.ts`：命令 `submission acceptance|review [--number <N>]`，`Command` 里的 `record`、`recordKind`、`version` 改成 `submission`、`submissionKind`、`number`。`record` 和它的 `--version` 解析成同一个命令，不写进 `USAGE`。`--version` 的适用命令改成 plan、artifact（加别名 record）。`USAGE` 里 `[--title <batch name>]` 改 `<title>`。
- `src/main.ts`：请求 `/submissions/:kind?number=`。收到旧 Server 的 404 `not_found`「接口不存在」时，改请求 `/records/:kind?version=`，把 `round` 换成 `number`、`batches` 换成 `submissions`。`artifact` 的 `submissionTitle` 缺失时读 `batchTitle`。
- `src/render.ts`：`renderRecord` 改 `renderSubmission`，首行 `<kind> #<number> of <count>`，历史一节标题 `Submissions:`、每行以 `#<number>` 开头；`artifactHead` 的 `Batch:` 改 `Submission:`。
- `src/submission.ts`：这个文件是拼 `vibench report` 的表单的，改名 `report-form.ts`，免得和新概念撞名。

**`apps/web`**（改之前读 `apps/web/AGENTS.md`、`kb/docs/web/follow-ups.md`、`kb/docs/storybook.md`）

| 位置 | 改动 |
|---|---|
| `src/lib/api/client.ts`、`types.ts` | `listSubmissions`；`fileUrl(issueId, fileId)`、`readFileText`、`fileState` 取代 `artifactFileUrl`、`readArtifactText`、`artifactFileState`；删三个旧列表函数。 |
| `src/lib/query-keys.ts`、`src/app/queries.ts` | 一个键 `submissions(issueId)`，`fileText`、`fileState` 按文件 id；`useSubmissions`，以及按 kind 取的 `useSubmission(issueId, kind, sessionId, number)` 取代 `useAcceptanceBatch`、`useReviewBatch`；报告正文的四处（记录区块、`SessionAcceptance`、`SessionReview`、`PendingAction`）从 `useVersionContent` 改成 `useFileText`。验收方案的正文同样按文件读。 |
| `src/lib/sync.ts` | 三个 `touch…` 合成 `touchSubmissions`；触发条件：`acceptance_submitted`、`review_submitted`、`artifacts_submitted`、历史的 `acceptance_plan_uploaded`，会话的 `acceptance` 或 `review` 变化，`artifact` 类型的 item 推送。`dropSessions` 里的键跟着改。 |
| `src/lib/acceptance.ts` | 拆成 `lib/submissions.ts`（`verdictOf`、`reviewOf`、`submittedAny`、`voided`、`reportOpening`、`reportParagraph`）和 `lib/files.ts`（`fileKind`、`fileStanding`、`formatSize`、`TEXT_LIMIT`）；删 `recordBatches`。 |
| `src/lib/artifact-batches.ts` | 改名 `lib/artifact-submissions.ts`，直接用 `ArtifactSubmission`，删 `ArtifactBatch` 和 `artifactBatches` 的四个死参数；`visibleBatches`、`turnBatches`、`uploadedAny` 相应改名。 |
| `src/lib/attachments.ts` | `attachmentRef` 用 `fileId` 生成 `FileRef`。`AttachmentStrip.tsx` 里手拼版本号 1 的地方一起改。 |
| `src/lib/attention.ts`、`src/lib/activities.ts` | `round` 改 `number`；动态的新种类和字段。 |
| `src/features/acceptance/` | 拆成 `features/submissions/`（`SubmissionRecord.tsx` 改名 `SubmissionSection.tsx`，另有 `SessionAcceptance.tsx`、`SessionReview.tsx`、`verdict.tsx`）和 `features/files/`（`ArtifactViewer.tsx` 改 `FileViewer.tsx`，`hosted-artifacts.tsx` 改 `hosted-files.tsx`）。故事文件跟着搬，故事的标题不变。 |
| `SubmissionSection.tsx` | 标签「版本 {n}」改「第 {n} 次」，`aria-label` 同步；区块的 DOM id 改 `acceptance-submissions`、`review-submissions`，`IssueColumn.tsx`、`PendingAction.tsx` 里的选择器跟着改；删 `RecordPick`、`pick`、`nonce`。 |
| `src/features/artifacts/` | `BatchGroup.tsx` 改 `SubmissionGroup.tsx`，`ArtifactBatchesDialog.tsx` 改 `AllArtifactsDialog.tsx`，`use-artifact-batches.ts` 改 `use-artifact-submissions.ts`；删整条 `onRecord` 链。「第 N 版」从 `FileRef.artifact.version` 取。 |
| `src/features/workbench/` | `IssueColumn.tsx`、`PendingAction.tsx`、`SessionHeader.tsx`、`SessionCard.tsx` 跟着改名和删 prop。 |
| `src/features/prompts/prompt-fields.tsx` | 变量名。 |
| `src/app/runtime.ts`、`src/lib/tunnel/preview.ts`、`hosted-files.tsx` | 托管 Web 的预览和下载用新地址；先读 `kb/docs/web/hosted.md`「产物的预览和下载」。 |
| `src/storybook/` | `fake-server/acceptance.ts` 改名 `fake-server/submissions.ts`，世界里的 `acceptances`、`reviews`、`artifactUploads` 合成 `submissions`；`artifact()` 不再造 `evidence` item；删掉模拟已停用接口的入口（`handoff`、`submitReview` 对应的接口形状、`uploadAcceptancePlan`）和用它们的故事步骤，改用场景直接造数据；删 `artifactsWithRecords`、`artifactsWithPlan`；`fake-server/prompts.ts` 里的命令文字和变量名。 |
| `test/` | `acceptance.test.ts`、`artifact-batches.test.ts`、`sync.test.ts`、`workbench-sync.test.ts`、`api-client.test.ts`、`fake-acceptance*.test.ts`、`attachments.test.ts`、`attention.test.ts`、`activities.test.ts`、`push-notice.test.ts`，以及写死了 `/items/…/versions/N/file` 的 `version.test.ts`、`tunnel-download.test.ts`、`tunnel-connection.test.ts`。 |

**`apps/e2e`**：`src/types.ts`（它有自己的一套类型）、`src/api.ts`（`acceptances`、`artifactFile` 换成新路由，删没人用的 `pendingAcceptancePlans`、`artifactFileState`）、`src/session-note.ts`（会话说明的逐字副本）、`test/support/reporter-scenarios.ts`（S19 到 S22 的断言和模板里的变量名）、`test/hosted-artifacts.e2e.test.ts`、`test/api-version.test.ts`。Server 的 `test/fixtures/worktree/merge-prompt.txt` 是合并提示词的逐字副本，一起改。

**文档**（和代码同一批提交）

- `kb/docs/glossary.md`：按总 plan 的词表改「容易混的词」里的版本一行、「活动」「Issue 的 item 与版本」「Reporter 与回报」「自动接力与验收」里的批次一行。
- `kb/docs/server-api.md`：「Issue 的 item」「验收的批次」「交产物」合并重写成「提交」和「文件」两节；「错误」表的错误码；「通知的内容」「会话活动」「会话」里的 `round`；「提示词」里的变量；「`/agent/v1`」「读命令的文件投递」「Reporter 回报的数据规则」「附件」「删除会话与清空会话」。
- `kb/docs/server-cli.md`「重跑一次独立验收」；`kb/docs/agent-messages.md`「合并提示词」「系统说明」「命令拒绝时的说明」；`kb/docs/acceptance.md` 第 19 步、手动验收与 Code Review、worktree 合并几节里的命令和用词；`kb/docs/e2e-scenarios.md` 的 S19 到 S22 和托管产物一段（那一段本来就过时了）；`kb/docs/storybook.md` 假 Server 的表。
- `kb/docs/web/follow-ups.md`、`workbench.md`、`hosted.md`、`data.md` 里讲验收记录、产物、缓存失效和「代码在哪」的段落。
- `apps/server/AGENTS.md`、`apps/web/AGENTS.md`、`apps/cli/AGENTS.md`（「0.10.0 的读命令」一节）。
- `kb/known-issues.md`「删除会话的有意简化」里的「轮次」；`kb/next-up.md` 里提到 `record acceptance` 的一条；`kb/todo.md`「理顺 Issue 条目和批次的命名」勾掉。

### 实施步骤

第 2 步到第 8 步之间根目录的 `pnpm typecheck` 不会通过，要在一个分支上做完再合并。

- [x] 确认 A 期已在 live 上线，核对 A 期记下的盘点结果第 5、6、7、8、11、12 项。第 6 项不为 0（同一个文件被两条提交指向）时，关联表保持现在的联合主键；为 0 时给 `submission_files.fileId` 加唯一索引。第 7、12 项不为 0 时先停下来和用户商量。
- [x] Server 行为测试先行：新建 `test/submissions.test.ts`，写一份回报生效后三种提交的读取结果、序号、文件角色、`reportId`；把 `test/reports.test.ts` 里对旧表的断言改成对新表的。迁移测试按「测试与验证」写好。此时都失败。
- [x] `packages/http` 和 `packages/connection`：契约、`API_VERSION` 28、指纹。单独提交。
- [x] Server：`schema.ts` 和迁移（对拷贝生成），迁移测试通过。
- [x] Server：`submissions.ts`、`files.ts`、`reports.ts` 和各读取方，路由和 `api-contract.ts`，删除路径，死代码。相关测试文件逐个跑通，最后 `pnpm test`。
- [x] `deploy/live.ts` 的参数改名。单独提交。
- [x] 命令行 0.12.0：新命令、别名、对旧 Server 的回退。`mise exec -- bun test`，然后 `pnpm --filter @vibench/cli build`。
- [x] Web：数据层（client、queries、sync），再改组件和目录，再改假 Server 和故事。`pnpm test:logic` 和相关故事逐个跑通。
- [x] e2e 的类型、场景和逐字副本。
- [x] 文档、术语表、`kb/todo.md`。
- [x] 对 `data/dev.sqlite` 的拷贝演练迁移；用户同意时对 live 备份的拷贝再演练，对比前后的计数。
- [x] 收尾：改到的包各跑一次 `pnpm test`，根目录 `pnpm typecheck`，按「测试与验证」做实机走查，截图存到 `tmp/<日期>-unified-submissions/`。
- [x] 上线要和托管 Web 一起发（接口版本不一致时 Web 会停用）：`pnpm live deploy` 和 `pnpm hosted …` 都要先问用户。
- [x] 上线后在 `kb/next-up.md` 记一条：live 上没有 B 期之前开的会话在跑之后，删掉命令行的 `record` 别名和对旧 Server 的回退。

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 页面写「第 N 次」 | 故事「Workbench/验收记录」各状态的断言从「版本 N」改成「第 N 次」，并断言页面上没有「版本 1」；`kb/docs/storybook.md` 里的说明同步。截图看故事。 |
| 升级前后逐条一致 | 迁移测试：迁移前造两次验收（一次作废、一次带验收方案）、一次 Code Review、两批产物（其中一个产物有两版）、一批 Reporter 之前以产物类型存的验收文件。迁移后断言：每条提交的 kind、序号、结论、verdict、待确认项、作废时间、`reportId`；每条的文件、角色和顺序；证据的 item 和版本没有了而文件还在；旧式验收文件的产物 item 和版本还在；产物版本号不变；三种动态和 `agent_reply` 的字段改了名；提示词变量改了名；`foreign_key_check` 为空。 |
| 三种提交都出现，动态能跳转 | `test/submissions.test.ts`、`test/reports.test.ts`；Web 的 `test/sync.test.ts`（三种动态都让提交列表重读）；故事里的动态断言。实机走查见下。 |
| 命令行 | `apps/cli/test/reads.test.ts`：`submission acceptance`、`submission review --number 1`、`--number 9` 的报错；`record acceptance --version 1` 输出相同；`--help` 不含 record；假 Server 关掉新路由时回退到旧路由并把字段换成新名字。Server 的 `test/agent-records.test.ts` 改名 `agent-submissions.test.ts`。 |
| 证据不在 item 列表里 | `test/submissions.test.ts`：回报生效后 `GET …/items` 里没有证据，`issue.item.updated` 只为产物推送。e2e S20、S21 里「每份证据是独立的 evidence item」的断言改成「证据是提交里的文件，不是 item」。 |
| 删除 | `test/session-removal.test.ts`、`test/acceptance-remove.test.ts`、`test/reporter-removal.test.ts`：删除后提交、关联、文件、对应的动态都没了，别的会话的还在；两处外键盘点通过。 |
| 提示词变量 | `test/prompts.test.ts`：新变量渲染出次数；迁移测试断言保存过的文字被替换、其余不变。 |
| 旧词不再出现 | 收尾时在 `apps/*/src`、`packages/*/src`、`kb/docs` 里搜 `Batch`、`batchTitle`、`\bround\b`、`[Rr]ecord(Pick|Batches)`、`ShowRecord`、`artifactUploads`、`ArtifactRef`、`evidence'`（item 类型），剩下的逐个确认是「一轮开发」、命令行别名或无关的词。 |

实机走查用 `pnpm stack`，按 `kb/docs/acceptance.md`：

- 第 6 步「回合结束」、第 19 步「重放 vocalflow #1」：验收记录、产物区、动态里的三条。
- 「手动验收与 Code Review 模板走查」：两个区块都写「第 1 次」，再做一次变成「第 2 次」。
- 「worktree 合并」的「有冲突」：合并会话里 Agent 运行 `vibench submission acceptance` 读到之前的报告和证据。
- 在一条会话里手动运行 `vibench record acceptance`，确认别名可用。
- `pnpm stack --hosted` 下在托管 Web 里预览和下载一个产物、一个证据。
- 设 `VIBENCH_E2E=1` 跑 S19 到 S22。
- 改了 Server 的会话逻辑（`ingest.ts`、`insertItem` 去掉了作废的调用），所以再走第 7 步「回合结束后追加消息」和第 8 步「回合进行中打断」，确认会话和 Issue 的状态与之前一样。

### 风险与待定

- **live 的数据形状（A 上线后）**：2026-11-10 对 live 的在线备份（`.live/backups/<snapshot>/`，live 在 `dd1c2bd1`）的拷贝运行 `tmp/submission-survey.sh`，另补一份按文件的核对（`tmp/2026-11-10-submission-model/b/sm-b-server/survey-*.txt`）。A 期的盘点见 [文件单独成层](file-layer.md)「风险与待定」，括号里是 A 期的数字：
  - 5 各关联指向的 item 类型：证据关联 artifact 167、evidence 9；报告 artifact 13、evidence 3；验收方案 artifact 10；产物批次 artifact 42（与 A 期相同）。
  - 6 被多处关联的版本：**0**（0）；按文件算也是 0，没有两个版本共用一个文件，被关联的版本都有 `fileId`。7 没有提交指向的 evidence 版本：**0**（0）。8 同时被验收批次和产物批次指向的 artifact item：11（11）。
  - 11 用到改名变量的提示词和模板：0、0（0、0）。12 仍指向验收方案的会话：**0**（0）。
  - 其余：提交仍是 acceptance 16 条、没有 review；产物批次 7；回报 9（8），生效成验收 3、产物 1；`files` 252 行，都有版本指向。A 期的第 2、3 项查的是已删的 `issue_item_files`，脚本里这两项报错，按文件的核对代替。
  - 结论：第 7、12 项为 0，不用停；第 6 项为 0，`submission_files.fileId` 加唯一索引。
- **同一个文件被两条提交指向。** 新写入不会出现，旧数据里验收方案可能被作废的那次和重交的那次共用。所以关联表用联合主键，文件靠「没人指向才删」清理。盘点第 6 项为 0 时可以收紧成唯一。
- **动态的快照被迁移改写。** 只改种类名和字段名。迁移测试要覆盖每一种；改写用 `json_set` 加 `json_remove`，库里 `data` 是 JSON 文本，写回后仍要能被 `JSON.parse`。
- **保存过的提示词被迁移改写。** 只替换两个变量名。盘点第 11 项为 0 时这一步实际不会改任何行。
- **命令行与 Server 版本交错。** 回退路径只为 `submission` 和 `artifact` 两个读命令做，`apps/cli/AGENTS.md` 里「新增命令时照这个规则处理」的说法要补上这次的做法。KI-100（旧命令行不认识新命令就不升级）仍然存在：会话说明里写了 `submission` 而设备上还是 0.11 的命令行时会报未知命令。上线后设备上的命令行由 Server 带着升级，子设备 Orbit 下次上线时要确认它升到了 0.12。
- **Web Push 的内容字段改了名**（`round` 改 `number`）。已安装的 service worker 可能比 Server 旧，改之前读 `kb/docs/server-api.md`「Web Push 通知」里信封和版本的规则，确认旧的 service worker 收到新内容时的表现。
- **托管 Web 和 live 必须同时是 API 28**，中间有一段不可用。发布顺序和回滚按 `kb/docs/deployment.md`，都要先问用户。2026-11-10 已一起发布 `6d008cd0`，迁移成功，部署备份 `.live/backups/<snapshot>/`，见 部署总结（私有归档 2026-11-10-sm-b-deploy.md）。用户当天在 live 页面上看了 demo-app #1（没通过的验收，「第 1 次」）和 vibench #38（两批产物），证据、报告、产物都能打开。命令行的 `record` 别名和回退改成 2026-11-17 一起删，不等旧会话结束（用户决定，见 `kb/next-up.md`）。
- **`sessions.acceptancePlanVersionId` 留着**，值全是 null（盘点第 12 项确认）。它仍是指向 `issue_item_versions` 的外键，`removal-references.ts` 里的那条策略要保留。
- **故事改动量大。** 假 Server 里模拟停用接口的入口被不少故事用来造数据（`Acceptance.stories.tsx`、`AcceptanceRecord.stories.tsx`）。这一步工作量超出预期时，可以先保留这些入口的函数、只删它们对停用类型的依赖，在这里记下没删的部分。
