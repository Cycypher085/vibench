---
created: 2026-11-05
tags:
  - acceptance
  - artifacts
  - prompts
  - server
  - cli
  - web
---

# 只有开发工作才验收，调研和设计的结果按批次交到产物区

## PRD

### 背景

- 没勾 Code Review 和验收时，做事的会话一律带自我验收说明：做完、检查、提交之后自己验收，交「通过」或「不通过」。说明里没有「这次不用验收」的出口。
- live 上的 Issue「接入 herdr」（`iss_01M6KK1VT3Q1NTYCTS4JR171NF`）描述只写了一个调研问题：方案还没定，先调研。会话调研完、写好笔记后照说明做了自我验收：自己定了 5 项检查，其中一项只是对照文档论证，另一项来自全局规则「结论已提交」，判了通过。Issue 进了 In Review，待你处理写着「验收通过了，等你确认」，引导用户结束 Issue，而真正的接入还没开始。
- 按字面，Agent 没有判断错：描述只要求调研，调研做完了。问题在于说明只有一条路。
- 更根本的是，除了交验收结论，Agent 没有别的办法把文件交到 Issue 上。那份调研笔记能在网页上点开，是因为它作为验收证据交了上来。只改说明、不补交文件的路，结果会变成「不验收了，但手机上也看不到报告」。
- 以后 Issue 的第一条会话可能是做设计，产出同样是一份要用户去看的文件。
- 验收的范围也要说清：现在的说明写「只看这次改动」，但没说改动动到别的功能时怎么办，也没说完整走查什么时候才做。

### 目标

- 只有开发工作才验收。调研、设计等结果作为一批有名字的产物交到 Issue 上，回合结束后等用户决定下一步。
- Issue 栏有一个产物区，按批次列出这个 Issue 交过的全部文件，手机上也能点开。
- 验收只查这次改动和它影响到的功能，用户明确要求时才完整走查。

### 功能与交互

#### 1. 什么时候验收

- 做事的会话只有在它做的是开发工作（新功能、行为变更、修 bug），并且做完、自己检查过、提交了，才做自我验收；勾了 Code Review 或验收的，才申请接力。
- 判断看这条会话被要求做、实际做了什么，不看 Issue 的标题。标题是「接入 herdr」、描述只要求调研，这次会话做的就是调研，不验收。
- 调研、可行性检查、设计、回答问题、列出方案让用户选，都不验收，也不申请接力：把要给用户看的文件作为一批产物交上来，然后结束回合。
- 由做事的会话自己判断，Vibench 不另外判断。
- 同一条会话先调研，用户再让它照某个方案实现：实现的那一轮是开发工作，照常验收或申请接力。
- 改的是默认的自我验收说明（提示词页的「自我验收」）和会话说明里申请接力的那一段。只影响之后新开的会话；用户改过自我验收提示词的，保留他的版本。

#### 2. 验收的范围

自我验收和验收会话用同一套验收规则，下面三条两者都适用：

- 只查这次改动的功能，不做完整走查。
- 这次改动动到了别的功能（共用的部件、数据或流程），就为受影响的功能加几项检查，防止回归；没动到的不查。
- 只有用户明确要求时才完整走查：写在 Issue 描述、额外验收要求或 plan 的验证一节里。项目文档里「改到某处就要走全部步骤」这类规定不算用户的要求，只用来查某一步怎么做。

#### 3. Agent 交产物

- 会话说明里给出交产物的命令。启动 Issue 的会话、执行 plan 的会话、新建的会话（包括返工）和 Code Review 会话都能用；开发会话也可以顺带交设计说明之类的文件。规划会话（plan mode）、合并会话和验收会话没有这条。
- 一次交一批：一个批次名称（必填，比如「调研报告」「设计」）加若干文件。名称不能是空白，不能换行，最长 80 个字。每个文件可以另起显示名，默认用文件名。
- 限制和交验收结论相同：一批最多 20 个文件，单个不超过 50 MB，类型也相同（图片、文本和日志、markdown、json、pdf、html、svg、csv）。显示名不能用验收方案、验收报告和 Code Review 报告的三个固定名字，同一批里不能重名。有一项不合要求，命令在上传前报出原因，整批都不交。
- 交产物不改变 Issue 的状态和关注，也不等用户确认。同一回合可以交多批。
- 只有当前的主会话能交，Issue 结束后不能交；被拒时命令说明原因。
- 动态里记一条「交了产物「调研报告」（3 个文件）」，点了打开交它的会话（和「交上了验收结论」一样）。
- 交完产物、回合正常结束，Issue 照常出现「回合结束」的关注，保持进行中。

#### 4. 产物区

- Issue 栏新增「产物」区块，在 worktree 之后、验收记录之前。Workbench 和 Issue 页（包括手机）一样。Issue 没交过任何产物时不出现。
- 按批次分组，最新的批次在前。每组写着批次名称、交的时间和交它的会话（#n 会话名）；文件按交的顺序排，显示缩略图或图标和名字。
- 批次有三种：
  - **Agent 交的产物**：名称是 Agent 起的。
  - **验收**：验收会话交的叫「验收 · 第 N 次」，做事的会话自己交的叫「自我验收 · 第 N 次」，名称旁标出状态，和验收记录一致（验收中、通过、不通过、没有交结论、作废）。文件包括验收方案、报告和证据。组里有「看验收记录」，点了滚到验收记录里的这一版。
  - **Code Review**：「Code Review · 第 N 次」，有「看 Code Review 记录」。
- **控制篇幅**：区块里最多显示最近 3 批。一批不超过 4 个文件就全部显示，超过 4 个时显示前 3 个，再加一个「还有 N 个文件」。超过 3 批时，最下面显示「全部产物（共 N 批）」。
- **弹窗**：点「还有 N 个文件」或「全部产物」，打开弹窗（手机上铺满屏幕），列出全部批次和每批的全部文件，每个文件带大小和版本号。从「还有 N 个文件」打开时，直接滚到那一批。
- **打开文件**：在区块或弹窗里点单个文件，都用现有的产物查看器打开。超过 1 MB 从设备读取、文件改过、文件不在、设备离线这些提示都和现在一样。
- **同名文件**：同一个 Issue 里同名的文件交过多次，是同一个产物的不同版本；每一批显示的都是它自己交的那一版。
- **实时**：新交的一批不用刷新就出现在产物区。

#### 5. 「回合结束」卡片上的产物

- 待你处理里的「回合结束」卡片，在 Agent 最后一段话下面，列出这一回合交的产物批次：批次名称和文件，篇幅规则同产物区（多了显示「还有 N 个文件」，点了打开弹窗）。点文件直接打开。
- 这一回合没交产物就不显示。之前的回合交的不算。
- 通知的内容不变。

#### 6. 以前的数据

以前的验收和 Code Review 批次自动出现在产物区，不用做任何处理。live 上「接入 herdr」那次自我验收显示为「自我验收 · 第 1 次 · 通过」。

### 不做的事

- 对产物批注、发回或确认（以后的设计流程也许需要）。
- 删除、改名已交的产物或批次。
- 用户在网页上自己上传产物。
- 规划会话交产物：它交的是 plan。
- 由 Vibench 另起一个 Agent 判断该不该验收；在 Issue 上加「只调研」之类的开关。
- 改动验收记录和 Code Review 记录两个区块。它们原样保留，和产物区对照着用，以后再定要不要合并。
- 处理 live 上已经停在 In Review 的「接入 herdr」。

### 验收标准

1. 新开一条没勾接力的做事会话，会话说明写明：只有开发工作才自我验收，调研、设计等改为交产物、结束回合，并给出交产物的命令。
2. 勾了接力的做事会话，会话说明同样写明只有开发工作才申请接力，其他情况交产物、结束回合。
3. 自我验收说明和验收会话的第一条消息都写明：只查这次改动；动到别的功能时为受影响的功能加检查；只有用户在描述、额外验收要求或 plan 里明确要求时才完整走查。
4. 用真实的 claude 跑一个只要求调研、没勾接力的 Issue：会话交了一批产物，没交验收结论；Issue 保持进行中，关注是「回合结束」。
5. 用真实的 claude 跑一个小的开发 Issue，没勾接力：照常自我验收。
6. 交产物时批次名称为空、文件超过 20 个、类型不支持、用了固定名字或同一批重名，命令都在上传前报错，Issue 上没有多出任何东西。
7. 旧会话或已结束的 Issue 交产物被拒，命令说明原因。
8. 交产物之后，产物区出现这一批（名称、时间、会话、文件），动态多一条，Issue 的状态和关注不变。
9. 产物区里最新的批次在前；一批 5 个以上文件时显示前 3 个和「还有 N 个文件」；超过 3 批时显示「全部产物（共 N 批）」；点了打开的弹窗列出全部批次和文件，从「还有 N 个文件」打开时停在那一批。
10. 验收和 Code Review 批次在产物区的名称和状态正确，点「看验收记录」「看 Code Review 记录」到对应区块里的那一版；两个记录区块和以前一样。
11. 在产物区和弹窗里点单个文件，都能打开查看器；超过 1 MB 的文件从设备读取时的各种提示和以前一样。
12. 同名文件分两批交，两批各显示自己那一版。
13. 「回合结束」卡片列出这一回合交的产物；没交时不显示；之前回合交的不显示。
14. 没交过产物的 Issue 不显示产物区。
15. 以前的验收批次出现在产物区。
16. 在手机上经托管 Web 打开产物区和弹窗，能点开文件。

## Tech Design

### 现状

- **产物的存储**：`issue_items` 的 `artifact` 类型，按名字一个 item，每交一次加一版（`domain/issue-items.ts` 的 `addArtifactVersion`），文件在 `issue_item_files`，不超过 1 MiB 的存字节（`domain/acceptance.ts` 的 `artifactFile`）。批次只有 `acceptance_submissions`（`kind` 为 `acceptance` / `review`）加 `acceptance_files`，由 `submit()` 写入、`batches()` 读出；Web 经 `GET /api/issues/:issueId/acceptances`、`/reviews`（`http/app.ts`，`domain/issues.ts` 的 `listAcceptances`、`listReviews`）读取。
- **Agent 的上传**：`http/agent.ts` 的 `POST /agent/v1/submissions`、`/reviews`、`/acceptance-plans`。清单 multipart 由 `readManifestSubmission` 读，先 `checkFiles()`（`acceptance.ts:386`）查数量、大小、类型和名字，再核对 part。`checkFiles` 和清单都假定有一份报告。保留名 `RESERVED_NAMES`（`acceptance.ts:114`）。
- **会话说明**：`session-note.ts` 的 `followUpUsage` 决定用法段落（plan mode、合并、找总结没有；验收是 `submit`；Code Review 是 `review`，没有下一环再加 `self`；其余有下一环是 `handoff`，没有是 `self`），`agent-access.ts` 的 `cliUsage` 拼出文字。自我验收段是提示词页的 `self_acceptance`，默认 `SELF_ACCEPTANCE_DEFAULT`（`prompts.ts:155`），和验收会话的 `ACCEPTANCE_PROMPT_DEFAULT`（`prompts.ts:269`）共用 `ACCEPTANCE_RULE_1..3`（`prompts.ts:151`）。
- **回合结束**：`sessions/activity-events.ts:50` 在正常回合结束时记 `agent_reply` 活动，`acceptance.ts` 的 `afterIdleTurn` 以它为锚置位 `turn_end`；后台任务清空后的补置位走 `service.ts` 的 `scheduleIdleCheck`，锚的是最近的 `agent_reply`。逻辑回合的标识是 `acceptance-turn.ts` 的 `acceptanceTurnKey`（发起这一回合的用户消息条目 id）。
- **Web**：`features/workbench/IssueColumn.tsx` 依次渲染待你处理（`PendingAction`）、会话、额度、worktree、`SubmissionRecord kind="acceptance"`、`SubmissionRecord kind="review"`、Issue 信息、动态，Workbench 和 Issue 页（含手机）共用。`SubmissionRecord` 选中哪一版是 `Batches` 里的局部 state，外面只能滚到区块（`PendingAction.tsx` 的 `toRecord`），不能指定版本。产物的格子和查看器是 `features/acceptance/ArtifactViewer.tsx` 的 `ArtifactList`、`ArtifactDialog`，附件那边已经复用它们。回合结束卡片是 `PendingAction.tsx` 的 `TurnEndTask` → `LastWords`（从时间线取最后一段话）。验收、Code Review 列表不推送，`lib/sync.ts` 看到 artifact 的 `issue.item.updated` 和相应活动后防抖重读。
- **CLI**：`apps/cli/src/args.ts`（`Command`、`USAGE`、`parseArgs`、`VALUE_FLAGS`、`handIn`），`submission.ts`（`problems`、`entry`、`submissionForm`，同样假定有报告；本地不查保留名），`main.ts`（`route`），`render.ts`。版本号只在 `apps/cli/package.json`（0.6.0）。

### 方案

产物仍然是 `artifact` 类型的 item；新增一张批次表记录「谁、在哪个回合、以什么名字交了哪几版」，和验收的批次表并列。Agent 用新命令 `vibench artifact upload` 交一批，Server 写版本、批次和活动，不改 Issue 的状态和关注。会话说明的自我验收段和接力段加上「只有开发工作才……，否则交产物、结束回合」，验收规则加上范围的三条。Web 新增产物区，把三种来源（单独交的批次、验收批次和未交结论的方案、Code Review 批次）在前端合成一个按时间排的批次列表；回合结束卡片从回合结束活动的快照里拿到这一回合交的批次。

关键决策：

1. **批次单独建表，不进 `acceptance_submissions`**。那张表的 `verdict`、`round`、`settledAt`、`invalidatedAt` 都是验收语义，生效、作废和 `acceptance:remove` 都按它写的；交产物没有结论，也不随回合作废。否决：给它加 `kind: 'upload'`（用户明确不要放进验收的表，验收各处的查询都得排除它）；把三种批次合进一张通用表（要迁移 live 上的验收数据，牵动生效和作废逻辑。等以后产物区真的取代两个记录区块时再考虑）。
2. **产物区在 Web 合成，Server 不提供合并后的列表**。验收批次的名字和状态（自我验收还是验收、验收中、没有交结论、作废）Web 的验收记录已经在算，合成在前端可以复用同一套判断。否决：Server 新增统一接口，会和两个已有列表重复，状态逻辑也要搬一份到 Server。
3. **「这一回合的产物」快照在 `agent_reply` 活动上**：记 `agent_reply` 时，把同一会话、同一逻辑回合的批次 id 写进 `data.uploads`。回合结束的关注锚在这条活动上，Web 按关注的区间找到它。否决：Web 用时间线自己划回合（要在前端重复「哪些消息算接着原回合」的规则）；放进 Issue 的 `attention`（关注行没有附带数据的位置）。
4. **交产物不随回合作废**：它不是结论，回合出错或被打断，已交的文件仍然有效。批次也记下 `turnKey`，只用来生成上面的快照。
5. **该不该验收由 Agent 判断，Server 不检查**：Server 不知道一次工作是不是开发工作。Server 只管谁能交产物。
6. **命令沿用交结论的写法**：`vibench artifact upload --title <批次名称> --file <file>... [--name <file>=<name>]...`，文件用重复的 `--file`，和 `acceptance submit`、`review submit` 一致。
7. **活动叫 `artifacts_uploaded`**，避开 Storybook 里当作「不认识的活动」示例的 `artifact_submitted`（`storybook/scenes/workbench-history.ts:295`、`IssueActivity.stories.tsx`）。
8. **改了 Web 与 Server 的接口**：`API_VERSION` 11 → 12。只改 Agent 与 Server 之间的接口和会话说明，Dispatcher 协议不变。

### 数据变动

新表（`apps/server/src/db/schema.ts`，迁移按 `apps/server/AGENTS.md`「迁移」先对拷贝生成、演练，再放进 `drizzle/`）：

```ts
export const artifactUploads = sqliteTable('artifact_uploads', {
  id: text().primaryKey(),                // aup_…
  issueId: text().notNull().references(() => issues.id),
  sessionId: text().notNull().references(() => sessions.id),
  title: text().notNull(),                // 批次名称，原样保存
  turnKey: integer().notNull(),           // 交它的逻辑回合（acceptanceTurnKey）
  createdAt: text().notNull(),
}, t => [index('artifact_uploads_issue').on(t.issueId, t.createdAt), index('artifact_uploads_session').on(t.sessionId, t.turnKey)]);

export const artifactUploadFiles = sqliteTable('artifact_upload_files', {
  uploadId: text().notNull().references(() => artifactUploads.id),
  versionId: text().primaryKey().references(() => issueItemVersions.id),
  position: integer().notNull(),
});
```

- 不回填：以前的验收和 Code Review 批次仍从原表读。
- `agent_reply` 活动的 `data` 多一个可选的 `uploads: string[]`（批次 id，按交的先后），没有就不写，旧活动不补。
- 新活动 `artifacts_uploaded`：`data` 为 `{ uploadId, title, count }`，`sessionId` 为交它的会话，`sessionItemId` 为 null。
- `acceptance:remove` 只删「没有剩余版本的产物」，item 上还有单独交的版本时会保留。实现时补一个测试确认。

### 逻辑变动

**`packages/http`**（单独提交，说明原因）

- 新文件 `src/uploads.ts`，由 `index.ts` 导出：
  - `ArtifactUpload { id; title; sessionId; submittedAt; files: ArtifactRef[] }`
  - `ArtifactUploadList { uploads: ArtifactUpload[] }`（从旧到新）
  - `AgentArtifactUploadManifest { title: string; files: AgentSubmissionEntry[] }`
  - `AgentArtifactUploadResult { upload: ArtifactUpload }`
- `src/activities.ts`：`ActivityDataByKind` 加 `artifacts_uploaded: { uploadId: string; title: string; count: number }`；`agent_reply` 加 `uploads?: string[]`。

**Server**

- 新文件 `domain/artifact-uploads.ts`：
  - `uploadRefusal(tx, session)`，按顺序：
    1. 找总结、合并、验收会话：403 `not_submitting_session`，「找总结、合并和验收会话不能交产物」
    2. plan mode 会话：409 `planning_session`
    3. Issue 已结束：409 `issue_ended`
    4. 不是主会话：409 `session_superseded`
  - `checkUpload({ title, files })`：
    - 名称：`isBlank`、含换行、超过 80 个字符时 422 `invalid_artifact_name`。
    - 文件：至少 1 个，其余规则同证据文件（数量、单个大小、类型、空白名和换行名、保留名、同批重名），错误码和文字沿用 `checkFiles`。做法是把 `checkFiles` 里针对证据文件的部分抽成 `checkEvidence(files)`，`checkFiles` 和它共用，验收的报错文字不变。
  - `upload(tx, session, upload, timestamp, turnKey)`：
    - 先查 `uploadRefusal`、`checkUpload`。
    - 每个文件 `addArtifactVersion(…, artifactFile(…))`（从 `acceptance.ts` 导出）。
    - 写 `artifact_uploads` 和 `artifact_upload_files`。
    - `recordActivity('artifacts_uploaded')`，推进 Issue 的 `updatedAt`（同 `submit()`）。
    - 推送每版的 `versionAdded`、`issue.updated` 和活动的事件。
    - 不改会话、状态和关注。
  - `uploads(tx, issueId)`：读出 `ArtifactUpload[]`，文件用 `acceptance.ts` 的 `artifactRefs`（导出）。
  - `turnUploads(tx, sessionId, turnKey)`：返回批次 id。
- `domain/sessions/service.ts`：
  - `checkUpload(sessionId): number`：拒绝时抛出，否则返回 `acceptanceTurnKey`，读 body 前调用。
  - `uploadArtifacts(sessionId, upload, turnKey)`：事务里调 `upload()`，然后 `publish`。
- `http/agent.ts`：
  - `POST /artifacts`：先 `checkUpload`，`bodyLimit` 为 `MAX_SUBMITTED_FILES * STORED_FILE_BYTES + FRAMING_BYTES`，再 `readManifestUpload(c)`。
  - 清单 schema 为 `{ title: string, files: entry[] }`，strict。
  - 把 `readManifestSubmission` 里核对 part 的部分抽成 `readParts(body, entries, allowedFields)` 共用。
- `http/app.ts`：`GET /api/issues/:issueId/artifact-uploads` → `{ uploads }`。在 `domain/issues.ts` 加 `listUploads`，Issue 不存在 404。
- `sessions/activity-events.ts:50`：记 `agent_reply` 时带上 `uploads: turnUploads(tx, session.id, acceptanceTurnKey(tx, session.id))`，为空就不带。
- `session-note.ts` 的 `followUpUsage`：start、execute、manual（非 plan mode）和 review 加上 `'artifact'`，放在 `handoff`、`self`、`review` 之前；plan mode、合并、找总结、验收不变。
- `agent-access.ts`：
  - `FollowUpUsage` 加 `'artifact'`，`cliUsage` 输出：

    ```
    Files the user should read — research findings, a design, a report — go to the issue as a named batch of artifacts:
    {cli} artifact upload --title <batch name> --file <file>... [--name <file>=<name>]...
    ```
  - 接力段改为：

    ```
    One command of it does more than read. Hand off only when your work is development work — a new feature, a change in behavior, a bug fix — that you finished, checked yourself and committed: run it, then end your turn. Vibench starts a Code Review or acceptance session to take over. Do not perform self-acceptance.
    {cli} handoff
    Research, a feasibility check, a design, an answer or options for the user to choose from are not handed off: upload what you produced as artifacts, then end your turn.
    ```
- `prompts.ts`：
  - `SELF_ACCEPTANCE_DEFAULT` 的第二行换成两句：
    - 「Accept your work yourself only when it is development work — a new feature, a change in behavior, a bug fix — that you finished, checked yourself and committed.」
    - 「Research, a feasibility check, a design, an answer or options for the user to choose from are not accepted: upload what you produced as artifacts, then end your turn.」
  - 范围规则：
    - `ACCEPTANCE_RULE_3` 改为「Without a plan or a verification section, choose the checks yourself: what this issue changed, plus a few checks of other features the change touches (shared components, data or flows) to catch regressions.」
    - 新增 `ACCEPTANCE_RULE_4`「Do a full walkthrough only when the user asks for one in the issue description, the additional acceptance requirements or the plan.」
    - 自我验收和 `ACCEPTANCE_PROMPT_DEFAULT` 都接上第 4 条。后者现有的「run a full walkthrough only when the plan asks for one」删掉，由第 4 条代替。
  - 用户保存过的 `self_acceptance` 不动。
- `http/api-contract.ts`：加 `API_ARTIFACT_UPLOADS`（上传与列表的路径、活动名、名称上限 80、保留名），然后运行 `pnpm api:contract --record --base HEAD`。
- `packages/connection` 的 `API_VERSION` 改为 12（单独提交）。

**CLI**（`apps/cli`，Bun）

- `args.ts`：
  - `Command` 加 `{ kind: 'artifact-upload'; title: string; files: HandedIn[]; json: boolean }`。
  - 子命令检查加上 `artifact`。
  - `VALUE_FLAGS` 加 `--title`，归 `artifact upload`。
  - `--file`、`--name` 改成可以归多个命令（列出允许的命令），取代 `reviewFileFlag` 这个特例。
  - `handIn` 拆出不带报告的 `handInFiles`。
  - 缺 `--title` 或没有 `--file` 时是用法错误（exit 2）。
  - `USAGE` 加一行。
- `submission.ts`：
  - `problems` 拆出不带报告的检查。
  - 新增保留名检查（交产物用）。
  - 名称检查：空白、换行、超过 80 个字符。
  - `uploadForm(title, files)` 生成 `manifest: { title, files }` 和不超过 1 MiB 的 part。
- `main.ts`：`route` 加 `artifact-upload` → `POST /agent/v1/artifacts`，key `upload`，`UPLOAD_TIMEOUT_MS`。Server 太旧时 404，沿用 `refusal()` 的「Server 版本较旧」。
- `render.ts`：`renderUploaded` 输出「已交产物「<title>」：N 个文件」和文件列表（`renderArtifact`）。
- `package.json` 版本改为 0.7.0；`apps/cli/AGENTS.md` 的规则清单加上这条命令。

**Web**（`apps/web`）

- `lib/api/client.ts` 加 `listArtifactUploads(issueId)`；`lib/query-keys.ts` 加 `artifactUploads(issueId)`；`app/queries.ts` 加 `useArtifactUploads(issueId, enabled)`。
- `lib/sync.ts`：
  - `storeIssueItem`（artifact）和 `storeActivity`（`artifacts_uploaded`）都触发防抖重读 uploads。
  - 重连时它不在 `isPushMaintained` 里，照常重读。
- 新文件 `lib/artifact-batches.ts`（纯函数，写逻辑测试）：
  - `artifactBatches({ uploads, acceptances, pending, reviews, sessions })` → `ArtifactBatch[]`：
    - 字段：`key`、`kind: 'upload' | 'acceptance' | 'review'`、`title`、`state?`、`round?`、`sessionId`、`at`、`files`。
    - 按 `at` 新到旧。
    - 验收批次的文件按方案、报告、证据排；名称按会话来源取「验收 · 第 N 次」或「自我验收 · 第 N 次」；状态和验收记录用同一个判断（`lib/acceptance.ts`）。
  - `visibleBatches(batches, { batches: 3, files: 4 })`：给出区块里显示的部分，以及「还有 N 个文件」「全部产物（共 N 批）」的数字。
  - `turnBatches(activity, uploads)`：取 `agent_reply.data.uploads` 对应的批次。
- 新组件 `features/artifacts/ArtifactsSection.tsx`：
  - 在 `IssueColumn` 里插在 worktree 和 `SubmissionRecord kind="acceptance"` 之间，没有批次时返回 null。
  - 每组显示名称、状态、时间、会话（沿用会话列表的编号和 name），文件用 `ArtifactList`。
  - 验收组和 Code Review 组带「看验收记录」「看 Code Review 记录」。
- 新组件 `features/artifacts/ArtifactBatchesDialog.tsx`：
  - Radix `Dialog`，桌面 `fixed inset-8`，手机 `inset-0` 铺满。
  - 列出全部批次，文件带大小和「第 N 版」；可以传入要滚到的批次。
  - 点文件打开 `ArtifactDialog`（叠在上面）。
- `SubmissionRecord`：选中版本提到 `IssueColumn` 的 state，也就是 `{ kind, round, nonce }`。产物区的链接设好它、滚到区块；`Batches` 收到后切到那一版。现有的 `toRecord` 照旧只滚到区块。
- `PendingAction.tsx`：
  - `TurnEndTask` 在 `LastWords` 下面渲染这一回合的批次。
  - 用 `useActivities` 找到 `attention.since` 与 Issue 关注相同、`until` 为 null 的活动，就是锚点；它是 `agent_reply` 且带 `uploads` 时才显示。
  - 篇幅规则同产物区，「还有 N 个文件」打开同一个弹窗。
- `lib/activities.ts`：`artifacts_uploaded` 加上 `titles`、`ActivityContent` 变体、`knownContent`、`actorOf`（Agent）和 `deedOf`（「交了产物「<title>」（N 个文件）」）。
- Storybook：
  - `storybook/fake-server/acceptance.ts` 加 `listArtifactUploads`；`World` 加 `uploads`；`stage.answer('artifactUploads', …)`。
  - `storybook/scenes/acceptance.ts` 加场景：只有单独交的一批；三种批次混合；一批 6 个文件；5 批；同名文件两版；单独交的批次加上一个验收中的方案。
  - `scenes/workbench.ts` 的 `waitingTurnEnd` 加一个交了产物的版本。

**文档**

- `kb/docs/server-api.md`：
  - 「Issue 的 item」改为「产物来自验收、Code Review 和单独交的批次」。
  - 新增「交产物」一节，写接口、拒绝顺序、检查、存储和活动。
  - `/agent/v1` 表加一行；活动表加 `artifacts_uploaded`，`agent_reply` 写上 `uploads`。
  - 「会话说明与设置快照」写明 `artifact` 用法给哪些会话。
- `kb/docs/agent-messages.md`：「会话说明」和自我验收两处写上只在开发工作时验收、交产物的用法和验收范围规则。
- `kb/docs/web/workbench.md`：Issue 栏的区块顺序，新增「产物」小节（分组、篇幅、弹窗、回合结束卡片）。
- `kb/docs/web/follow-ups.md`：「产物」一节说明产物区和两个记录区块的关系。
- `apps/cli/AGENTS.md`（见上）。根 `AGENTS.md` 不用改。

### 实施步骤

- [x] 1. `packages/http`：类型和活动种类（单独提交）。（`7c860f5`）
- [x] 2. Server：先写行为测试（见下面「测试与验证」的 Server 部分），再做 schema、迁移（对拷贝生成，演练 `data/dev.sqlite` 的拷贝）、`artifact-uploads.ts`、路由、`agent_reply` 快照，跑相关测试文件。（`d7baed8`）
- [x] 3. Server：会话说明和提示词，先改 `session-note.test.ts`、`self-acceptance.test.ts`、`follow-up-note.test.ts` 的断言再改实现。`api-contract.ts`，`API_VERSION` 改为 12 并记录指纹（`packages/connection` 单独提交）。（`55a6a74`；api-contract 和 `API_VERSION` 在 `d7baed8`、`7f11007`）
- [x] 4. CLI：先写测试（fake server 加 `artifactRoutes`，`binary.test.ts` 加一行 POST），再实现；`pnpm --filter @vibench/cli build`。（`eab1bc1`）
- [x] 5. Web：先写 `lib/artifact-batches.ts` 的逻辑测试，再做数据层、产物区、弹窗、回合结束卡片、活动和故事。（`0dc5fca`）
- [x] 6. 文档。（随各任务的提交；术语表补 `141585b`）
- [x] 7. 收尾：改到的包各跑一次 `pnpm test` 和根目录的 `pnpm typecheck`。（验收总结（私有归档 2026-11-05-artifacts-accept.md）「全量测试与失败确认」）
- [x] 8. 用 `pnpm stack` 对真实 claude 做走查（见下）。（同一总结；验收发现的 FakeServer 提示词副本、手机查看器头栏已修：`23bcc88`、`036f043`）

### 测试与验证

**Server**（vitest，新文件 `test/artifact-uploads.test.ts`，以及修改已有文件）：

| 验收标准 | 用例 |
|---|---|
| 1、2 | `self-acceptance.test.ts`、`follow-up-note.test.ts`、`session-note.test.ts`：没勾接力的会话说明含 only-when 句和 `artifact upload` 用法；勾了接力的接力段含 only-when；plan mode、合并、验收会话不含 `artifact upload`；Code Review 会话含。用户保存过的 `self_acceptance` 原样使用 |
| 3 | 默认自我验收段和验收会话的第一条消息都含三条范围规则，不再有「run a full walkthrough only when the plan asks for one」 |
| 6 | 名称空白、换行、81 个字符，0 个文件，21 个文件，不支持的类型，保留名，同批重名：各自的错误码，没有新的 item、版本、批次或活动 |
| 7 | 找总结、合并、验收会话 403；plan mode 会话 409 `planning_session`；Issue 结束 409 `issue_ended`；被接替 409 `session_superseded`。都在读 body 之前拒绝 |
| 8 | 交了之后：每个文件一版，一个批次，一条 `artifacts_uploaded`，推送 `issue.item.updated`；Issue 的状态、类别、关注不变；`GET …/artifact-uploads` 返回这一批 |
| 12 | 同名文件分两批交，是同一个 item 的第 1、2 版，两批各指向自己那一版 |
| 13 | 回合内交了两批再正常结束：`agent_reply.data.uploads` 是这两批的 id，`turn_end` 锚在它上面；下一回合没交时不带 `uploads`；回合出错时批次仍在 |
| 4 | 交产物的回合正常结束：关注是 `turn_end`，Issue 仍是 running |
| — | 超过 1 MiB 的文件只存路径，从设备读（沿用 `tunnel-artifact.test.ts` 的做法补一例）；`acceptance:remove` 不删带有单独交的版本的 item |

**CLI**（`bun test`，新文件 `test/artifacts.test.ts`）：缺 `--title` 或 `--file` 时 exit 2；名称空白、换行、超长，保留名，同批重名，类型，数量，大小，都在上传前报错且 fake server 没收到请求；清单和 part 正确（不超过 1 MiB 的才上传字节）；输出和 `--json`；旧 Server 的 404 给出「Server 版本较旧」；`--help` 列出新命令。

**Web**：

- 逻辑测试 `test/artifact-batches.test.ts`：
  - 三种批次合成后的顺序和名称（标准 9、10、15）
  - 自我验收和验收的区分；验收中、没有交结论、作废的状态
  - 截断的数字（标准 9）
  - 同名文件取各自的版本（标准 12）
  - `turnBatches` 只取锚点活动里的批次（标准 13）
- 故事（`STORIES=<路径> pnpm test:stories`），每个都写断言并截图看过：
  - `ArtifactsSection`：没有产物不出现（标准 14）、一批、混合、6 个文件、5 批、点「看验收记录」切到那一版（标准 10）
  - 弹窗：从「还有 N 个文件」打开时停在那一批（标准 9）
  - 点文件打开查看器，超过 1 MB 的读取提示照旧（标准 11）
  - 回合结束卡片：有产物、没有产物（标准 13）
  - 动态里的 `artifacts_uploaded`
  - 手机宽度下的产物区和弹窗（标准 16）
  - 托管 Web 的产物故事（`HostedArtifacts.stories.tsx`）加一个从产物区打开的例子（标准 16）

**真实 claude 走查**（`pnpm stack --hosted`，按 `kb/docs/acceptance.md`「准备」准备环境）：

- 步骤 1（登录）、3（添加 git 仓库）、6（回合结束），用来确认基础链路。
- 另加两个 Issue，都不勾接力：
  - 只要求调研的：描述「调研一下这个仓库里 X 是怎么做的，写一份报告」。核对：会话交了一批产物，没有交验收方案和结论；Issue 仍是进行中，关注是「回合结束」，卡片列出这一批；产物区能打开报告（标准 4、8、13）。
  - 一个小的开发 Issue：核对照常自我验收（标准 5）。
- 托管 Web 上打开产物区和弹窗，点开报告（标准 16）。
- 截图存到 `tmp/2026-11-05-artifact-batches/`。

### 风险与待定

- **Agent 的判断**：「开发工作」以外的边界情况，比如写文档、改配置、带一点原型代码的调研，靠 Agent 判断，可能仍有误判。真实走查只覆盖两种典型情况；上线后在 live 上看一段时间，再决定要不要加 Issue 上的显式开关（PRD 已列为不做）。
- **回合结束卡片的锚点**：回合没有正文时没有 `agent_reply`，卡片不显示这一回合的产物，产物区仍然有。
- **后台任务期间交的产物**：回合已经结束、后台任务还在跑时交的批次不进 `agent_reply` 的快照，只出现在产物区。
- **CLI 只升不降**：新 CLI 可能遇到旧 Server（live 部署之前），`artifact upload` 会得到「Server 版本较旧」。旧会话的说明里没有这条命令，不受影响。
- **嵌套弹窗**：批次弹窗上再打开 `ArtifactDialog`，焦点和 Esc 的层级要在故事里核对。
