---
created: 2026-11-24
tags:
  - plan-review
  - artifacts
  - deletion
  - issue-items
---

# 审阅页能只删一版 plan，产物区能删掉一批产物，版本号不再复用

## PRD

### 背景

- **plan 只能整份删**：plan 走偏时，用户常常只想去掉其中一版。例子是 桌面 App 项目 #4：V1 已执行，V2 是另一条会话后来交的，那条会话已经删了，V2 一直挂着等审阅。审阅页的「删除 plan」只能整份删，会连 V1 和它的执行记录一起删掉。
- **产物的批次删不掉**：产物区按批次列出 Agent 交的产物，交错的、没用的一批没法删。唯一的间接办法是删掉交它的会话，但那条会话交过的所有批次、它的时间线和别的记录会一起删掉。
- **版本号会复用**：删掉一个产物的最新一版之后（现在删会话就会这样），同名再交上来会用回同一个版本号，旧链接、截图和 Agent 会话记录里的「第 N 版」会指到新内容。plan 能单删一版之后也会这样。

### 目标

用户在审阅页可以只删正在看的这一版 plan，在产物区可以删掉 Agent 交的某一批产物。删掉的版本号不会被之后的版本用回。

### 功能与交互

#### 1. 审阅页：删一版或删全部

- **入口不变**：审阅页工具栏的「删除 plan」（窄屏是垃圾桶图标），点了在 plan 上方出确认框，和现在的位置一样。
- **两版以上时**，确认框标题「删除 plan？」，三个按钮：
  - 「删除这一版（Vn）」：n 是页面上正在看的那一版。说明写：只删这一版和它的批注，动态里这一版的记录一起删掉，其余版本不变；这个版本号以后不会再用。
  - 「删除全部 N 版」：说明和现在整份删除的一样。
  - 「先不」。
- **只有一版时**和现在完全一样：只有「删除 plan」，删了就是整份。
- **任何状态的版本都能单删**：等待审阅、已发回、已执行、已作废都可以。已执行的那版删掉后，执行它的会话不受影响，那条会话的第一条消息里有这一版的全文。
- **删完这一版**，页面留在审阅页，换成剩下版本里最新的一版，地址跟着变。在别的标签页或设备上删掉了正在看的这一版，也一样换到剩下最新的一版。整份删除仍然离开审阅页，和现在一样。
- **删的恰好是唯一剩下的一版**（比如别处刚删了另一版，这边的页面还没更新），就当作整份删除。
- **拒绝的情况**，和现在一样在确认框里写出原因，什么都不改：
  - 有会话的进程还在等这一版的回复：「有会话还在等这一版 plan 的回复，先打断它」。
  - 这一版正在发回或执行：「正在发回或执行这一版，等它结束再删除」。
  - 只删一版时只看这一版：别的版本在等，不妨碍删这一版。删全部时，任何一版是上面的情况都拒绝（现状）。
  - Issue 已经结束：先重新打开（和现在删除 plan 一样）。
- **删掉以后，其他地方的变化**：
  - 时间线上交这一版的那次请求不再显示 plan 卡片。请求还在等的，改成已作废，会话不再显示在等你。和整份删除现在的做法一样。
  - Issue 正因为这一版在「待你处理」里等审阅 plan 的，这条关注清除。因为这一版搁置的，去掉搁置。
  - 动态里这一版的「交了 plan」「执行了 plan」两条删掉，另记一条「删除了 plan 的 Vn」。
  - Agent 用命令行读 plan，读到的是剩下的版本。

#### 2. 产物区：删除一批产物

- **入口**：产物区里每一批 **Agent 交的产物**，标题行右边有一个「⋯」按钮，菜单里只有一项「删除这批」。「全部产物」弹窗里的每一批也有这个按钮。验收批次和 Code Review 批次没有。手机和桌面一样。
- **确认框**：
  - 标题「删除这批产物？」，下面是批次名和文件数。
  - 列出删掉以后从产物区整个消失的产物：它们只有这一批交过的版本。没有就不列。
  - 其余产物退回它们剩下的最新一版，这句也写出来。
  - 说明：设备上的文件、代码和会话都不动，删除后不能恢复。
  - 按钮「删除这批」「先不」，拒绝或出错时原因写在确认框里。
- **删掉以后**：
  - 这一批从产物区、「全部产物」弹窗和「回合结束」卡片里消失，不用刷新，别的标签页和设备也一样。
  - 别的批次里同名产物的版本照旧显示自己的版本号。
  - 查看器正开着这批里的文件，就显示这个产物版本已删除，不再显示内容。
  - plan 正文里指向这批产物版本的链接，按现在的规则打开产物最新的一版，并写明原版本已删除。产物整个没了，链接就不再显示成产物标签，和现在删掉交它的会话之后一样。
  - 动态里这一批的「交了产物」删掉，另记一条「删除了一批产物：<批次名>（N 个文件）」。
  - Agent 用命令行读产物，读到的是剩下的版本。产物整个没了，就和没交过一样。
- **拒绝的情况**：Issue 已经结束时先重新打开，和删除 plan 一样。

#### 3. 版本号不再复用

- plan 和每个产物的版本号都只往上加：单删 plan 的一版、删一批产物、删会话时带走的产物版本，之后的新版本都接着曾经出现过的最大号往后编，中间留空号。例如删了 V2，下一版是 V3，版本列表显示 V1、V3。
- 整份删掉的 plan、所有版本都删光的产物，以后再交是新的，从 V1 开始（和现在整份删除一样）。
- 版本切换器、产物版本列表、命令行里「第几版，一共几版」的文字，按实际还在的版本显示，有空号也不出错。
- 已有的数据从现在剩下的最大版本号接着编。以前已经被复用掉的号补不回来。

### 不做的事

- 恢复删掉的版本或批次：没有回收站。
- 删一批里的单个文件，或者单删某个产物的某一版。
- 删除验收批次和 Code Review 批次（删验收另有命令行 `remove-verification`），删除附件。
- 改批次的名字。
- 让已发回、已作废的旧版本重新可以执行或发回。
- 删设备上的文件、工作目录里的 plan 文件。
- 验收和 Code Review 的「第 N 次」在删会话后会复用，这次不处理。
- 直接改 live 的库删 桌面 App 项目 #4 的 V2：等这个功能发布后，用户自己在审阅页删。

### 验收标准

1. 两版以上的 plan，审阅页点「删除 plan」，确认框给出「删除这一版（Vn）」和「删除全部 N 版」；只有一版时只有「删除 plan」。
2. 一个 plan 有 V1（已执行）和 V2（等待审阅），在 V2 的页面上删除这一版：页面换到 V1，版本切换器只剩 V1；V1 的执行会话和它的消息不变；动态里有「删除了 plan 的 V2」，V2 的「交了 plan」不见了；Issue 不再因为 V2 等审阅。
3. 已执行的那一版也能单删，执行会话不受影响。
4. 有会话的进程在等 V3 的回复时，删 V3 被拒并写明原因；同时删 V1 成功。
5. 在另一个标签页删掉正在看的这一版，这边的页面不用刷新就换到剩下最新的一版。
6. 删掉最新的 V2 之后再交 plan，新的一版是 V3，版本切换器显示 V1、V3。
7. 产物区里 Agent 交的批次有「⋯ → 删除这批」，验收和 Code Review 批次没有；「全部产物」弹窗里也有。
8. 删除一批产物：确认框列出会整个消失的产物；删完这一批从产物区、「全部产物」弹窗和「回合结束」卡片里消失，别的标签页不用刷新也同步；只在这批里有版本的产物不见了，其余产物退回上一版。
9. 删掉一批里某个产物的最新一版之后，同名产物再交上来，版本号接着原来最大的号往后编。
10. 删除后，设备上的产物文件还在。
11. 已结束的 Issue 上，两种删除都被拒，提示先重新打开。
12. 有空号时，Agent 用命令行读 plan 和产物，看到的版本信息是对的（不会出现「第 3 版，一共 2 版」）。

## Tech Design

### 现状

- **整份删除 plan**：
  - Server：`apps/server/src/domain/plan-removal.ts` 的 `plannedRemoval`（检查 item 是 plan、原生请求的进程还在等）和 `removePlan`（请求解绑并作废、删 `plan_version`/`plan_executed` 动态、清 plan 关注和搁置、清 `verificationPlanVersionId`、删版本和 item、记 `plan_deleted`）。
  - 入口是 `domain/sessions/service.ts` 的 `deletePlan`（`withIssueCommand`：`requireUnended` 加生命周期锁；`inFlight.isHeld({ kind: 'version' })` 拦正在发回或执行的），路由在 `http/app.ts` 的 `DELETE /api/issues/:issueId/items/:itemId`。
  - Web：`features/plan-review/use-plan-removal.tsx`。按钮在 `ReviewToolbar` 末尾，确认用的 `CautionBox` 在 `ReviewNotices` 里（`PlanReview.tsx:160,189`）；成功后 `sync.dropIssueItem` 记 item 墓碑。`useLeaveDeletedPlan` 在 item 被删时离开页面。
  - 假 Server 在 `storybook/fake-server/plans.ts:79-106`，故事是 `PlanReviewPage.stories.tsx` 的 `DeletePlan`。
- **版本号**：
  - `domain/issue-items.ts` 的 `addPlanVersion` 和 `addFileVersion` 都取 `max(version) + 1`；附件（`domain/attachments.ts:140`）固定是 1。
  - 删掉最大的那一版，号就会复用。删会话时 `sessions/removal.ts` 的 `removalScope`/`removeSessions` 会删掉产物版本，所以产物版本号现在已经会复用（`kb/known-issues.md` 第 11 行）。
- **产物批次**：
  - 一批是 `submissions` 里 kind 为 `artifacts` 的一行，文件在 `submission_files`。一个文件只属于一次提交（`fileId` 唯一），所以一批带来的产物版本就是 fileId 在这批里的那些版本。
  - 现在唯一会删批次的地方是删会话（`removeSessions`）：删 `submission_files`、`submissions`、版本、没有版本了的 item、按 `data.submissionId` 找到的 `artifacts_submitted` 动态，最后调 `deleteUnreferencedFiles`。
  - Web：`features/artifacts/{ArtifactsSection,SubmissionGroup,AllArtifactsDialog}.tsx`。提交不推送，`sync.touchSubmissions` 在产物 item 更新和交产物的动态到达时让 `['submissions', issueId]` 失效（`lib/sync.ts:540,563,640`）。
  - 组的标题行（`SubmissionGroup.tsx:38-69`）没有任何按钮。
- **Web 缓存不会少掉一版**：`lib/sync.ts` 的 `mergeVersions`（:1003）和 `freshIssueItems`（:647）按版本 id 取并集，推送或重读少了某一版，缓存里那一版照样留着。现在只能整个 item 记墓碑删除。
- **查看器**：`features/files/FileViewer.tsx:473,569` 读不到文件时显示通用的 `ApiFault`「读不到这个文件…」。
- **命令行**：`apps/cli/src/render.ts:224` 打印 `Plan version N of M`，`:257` 打印 `<name>: version N of M`。`domain/agent-api.ts:208,335` 的 404 写「一共 N 版」。有空号时这几处都会写错。

### 方案

给 item 加一个只增不减的版本计数器，新版本号都从它取。plan 单删一版是版本地址上的新 `DELETE`，删的恰好是最后一版时走整份删除。删一批产物是提交地址上的新 `DELETE`，只认 kind `artifacts`。两种删除都推送一个新事件 `issue.item.versions.deleted`，Web 给删掉的版本记墓碑，晚到的推送和重读不会把它们带回来。

关键决策：

1. **计数器存在 `issue_items.lastVersion`**，做法和 `projects.lastIssueNumber` 一样。否决软删除（版本行留着、标已删）：每处读取都要过滤，删掉的内容也还在库里。也否决保留 `max + 1`：号会复用。item 整个删掉时计数器跟着没了，再交是新 item，从 1 开始，和整份删除 plan 现在的规则一致。
2. **单删一版用 `DELETE /api/issues/:issueId/items/:itemId/versions/:version`**，和发回、执行一样按版本寻址，解析沿用 `versionAddress`。原来的 item `DELETE` 保持整份删除，不改。否决在 item 的 `DELETE` 上加 `?version=`：一个路由两种含义，拒绝的规则也不同。
3. **最后一版由 Server 改成整份删除**，返回里的 `deleted.itemIds` 带上 plan item。不会留下没有版本的 plan item，页面没刷新时点「删除这一版」也有确定的结果。
4. **新事件加版本墓碑，不改 `issue.item.updated` 的合并**。`mergeVersions` 取并集，是为了让写接口返回的较新副本不被之后到达的推送盖掉（`sync.ts:996-1001`）。改成以推送为准就破坏了这一点。
5. **删批次用 `DELETE /api/issues/:issueId/submissions/:submissionId`**：批次是用户看到、要删的单位。验收和 Code Review 的提交返回 422，它们影响结论和关注，删验收另有 `remove-verification`。
6. **两个接口都返回 `{ issue, deleted: { itemIds, versionIds } }`**，页面拿到后立刻记墓碑，不等推送。现在的 `deletePlan` 也是先在本地丢掉 item，道理相同。
7. **「会整个消失的产物」由 Web 算**：用缓存里的 item 版本，加上这批文件的 `FileRef.artifact`（`{ itemId, version }`）。数据都已经在页面上，不加预演接口。
8. **确认的样式沿用现有的**：plan 用现在的 `CautionBox`；批次的入口是「⋯」菜单，确认用底部 `Sheet`，和 Issue「⋯ 更多操作」里的清空会话一样（`IssueColumn.tsx:487-548`、`ClearSessionsConfirm.tsx`）。
9. **动态**：新增 `plan_version_deleted` 和 `artifacts_deleted`。被删版本自己的 `plan_version`、`plan_executed`，被删批次的 `artifacts_submitted` 都删掉，和整份删除、删会话现在的做法一样。新的两种动态是用户操作的记录，之后整份删除 plan 或删会话时不跟着删（同 `plan_deleted`）。

### 数据变动

- **`issue_items.lastVersion`**：`integer NOT NULL DEFAULT 0`，表示这个 item 出现过的最大版本号。
  - 迁移回填 `UPDATE issue_items SET lastVersion = COALESCE((SELECT max(version) FROM issue_item_versions v WHERE v.issueItemId = issue_items.id), 0)`。
  - 按 `apps/server/AGENTS.md`「迁移」写：对拷贝生成，在 `dev.sqlite` 的拷贝上演练，回填的情况在 `test/migration.test.ts` 里测（有版本的 plan、版本号有空号的产物、附件），先放迁移目录、再换 `schema.ts`。
  - 以前已经复用掉的号补不回来，在迁移旁边写一句注释说明。
- **写入**：
  - `addPlanVersion` 和 `addFileVersion` 改成取 `item.lastVersion + 1`，在 `touchItem` 或 `createItem` 的同一次写里把 `lastVersion` 一起更新。不再查 `max(version)`。
  - 附件插入 item 时写 `lastVersion: 1`。
- **新动态**（`packages/http/src/activities.ts` 的 `ActivityDataByKind`）：
  - `plan_version_deleted: { itemId: string; versionId: string; version: number }`
  - `artifacts_deleted: { submissionId: string; title: string; count: number }`，`count` 是这批的文件数。
- **不加外键**。`domain/removal-references.ts` 的盘点注释里补一行：这两种动态 `data` 里的 id 是删除时的快照，不随删除改写。

### 逻辑变动

**packages/http**（单独提交，说明里写原因：两种删除的接口和推送）：

- `stream.ts`：
  - 新增 `{ type: 'issue.item.versions.deleted'; issueId: string; versionIds: string[] }`。
  - 改 `issue.item.deleted` 的注释：现在是 plan，或者因为删批次没有版本了的产物。
- `items.ts`：
  - 新增 `ItemRemoval { itemIds: string[]; versionIds: string[] }`，以及两个接口的响应类型（`{ issue: Issue; deleted: ItemRemoval }`）。
  - 版本号的注释改成「只增不减，删掉的号不再用」。
- `activities.ts`：上面两种动态。`:167` 附近如果有按 kind 的状态表，也补上。

**Server**：

- `domain/issue-items.ts`、`domain/attachments.ts`：计数器，见「数据变动」。
- `domain/plan-removal.ts`：
  - 新增 `plannedVersionRemoval(tx, address)` 和 `removePlanVersion(tx, address, ts)`。
  - 先把 `removePlan` 里能共用的部分抽成函数：给一组 versionIds 解绑并作废请求、按谓词删 plan 动态、清 `verificationPlanVersionId`。
  - 检查：item 和版本不存在 404；不是 plan 422；这一版的原生请求还在等、会话活着，409 `plan_busy`「有会话还在等这一版 plan 的回复，先打断它」。只看这一版。
  - 只剩这一版：交给 `removePlan`。
  - 否则：
    - 解绑并作废这一版的请求。
    - 删 `data.versionId` 是它的 `plan_version`、`plan_executed`；`attentionActivityId` 指向它们的置空。
    - 作废之后，如果 `attentionReason === 'plan'`，而主会话（`findSessionOfIssue`）按 `waitingForSessions`（`domain/waiting.ts`）已经不在等 plan，就 `clearAttention(…, { by: 'agent' })`。过滤掉被删动态的推送，写法同 `removePlan`。`shelvedReason === 'plan'` 按同一个条件清掉。
    - 清 `verificationPlanVersionId`，删版本行；touch item，`lastVersion` 不动；记 `plan_version_deleted`。
  - 推送顺序：`issue.item.versions.deleted`、plan item 的 `issue.item.updated`、请求条目、会话、动态、`issue.updated`。
- **新文件 `domain/submission-removal.ts`**：`removeArtifactsSubmission(tx, issueId, submissionId, ts)`。
  - 检查：不存在或不属于这个 Issue 404；kind 不是 `artifacts` 422「只能删除产物批次」。
  - 要删的版本：产物版本里 `fileId` 在这批 `submission_files` 中的那些。删光了的 item：全部版本都在里面的。这一步和 `removalScope` 里算 `itemIds` 的逻辑抽成一个函数，两边共用。
  - 删：`submission_files`、`submissions` 这一行、版本、删光了的 item、`data.submissionId` 是它的 `artifacts_submitted`（`attentionActivityId` 指向它就置空），然后 `deleteUnreferencedFiles`。
  - 其余受影响的 item 推后 `updatedAt`；记 `artifacts_deleted`。
  - 推送：`issue.item.versions.deleted`；每个删光的 item 一条 `issue.item.deleted`；其余受影响的 item 各一条 `issue.item.updated`；交这批的会话一条 `session.updated`（它的 `report.submissions` 变了）；动态；`issue.updated`。
- `domain/sessions/service.ts`：
  - 在 `deletePlan` 旁边加 `deletePlanVersion(address)` 和 `deleteArtifacts(issueId, submissionId)`，都走 `withIssueCommand`。
  - 前者另外用 `inFlight.isHeld({ kind: 'version', versionId })` 拦，返回 409 `plan_busy`「正在发回或执行这一版，等它结束再删除」。
  - 都不向 Dispatcher 发任何命令。
- `http/app.ts`：两个路由。`http/api-contract.ts`：在路由清单（`:252`、`:468`、`:545` 附近）加上这两条。`packages/connection/src/version.ts` 的 `API_VERSION` 改成 77，然后在根目录 `pnpm api:contract --record --base HEAD`。
- `domain/agent-api.ts:208,335`：404 改成列出现有的版本，例如「issue #4 的 plan 没有第 2 版，现有的版本：1、3」。

**CLI**（`apps/cli/src/render.ts`）：

- `renderPlanText` 改成 `Plan version 3 (versions: 1, 3)`，`artifactHead` 同样。
- 测试放在 `apps/cli/test`。改完要 `pnpm --filter @vibench/cli build`。

**Web**：

- `lib/api/client.ts`：加 `deletePlanVersion(issueId, itemId, version)` 和 `deleteArtifacts(issueId, submissionId)`。
- `lib/sync.ts`：
  - 版本墓碑 `deletedVersions`。
  - `dropVersions(issueId, versionIds)`：记墓碑；从 `issue-items`、`issue-items-pushed` 里滤掉；对这些版本的 `issue-item-version`、`held-review` 查询，没人用的删掉，有人用的重置；重置动态；让 workbench 失效；`touchSubmissions`。
  - `mergeVersions`、`freshIssueItems`、`upsertIssueItem` 跳过有墓碑的版本。
  - 推送的 `switch` 里处理新事件。
  - 新增 `isDeletedVersion(id)`，和 `applyRemoval(issueId, deleted)`：`itemIds` 逐个 `dropIssueItem`，`versionIds` 交给 `dropVersions`。
- `features/plan-review/use-plan-removal.tsx`：
  - 传入正在看的版本。版本多于一个时出两种删法，各自一句说明，再加「先不」；只有一版时保持现在的样子。
  - 成功后 `applyRemoval` 加 `storeIssue`。
  - 拒绝和出错的显示不变。
- **离开被删的版本**：新增 `useLeaveDeletedVersion`。正在看的版本有了墓碑、item 还在时，用 `replace` 跳到剩下最大的版本（`paths.planReview` / `paths.workbenchPlan`）。`PlanReviewPage.tsx` 和 `WorkbenchPlanReview.tsx` 都接上；item 不在了仍由 `useLeaveDeletedPlan` 处理。
- **产物批次**：
  - `SubmissionGroup.tsx` 加可选的 `onDelete`，标题行右边是「⋯」（`DropdownMenu`，`Ellipsis` 图标，`icon-sm`），只有一项「删除这批」。只给 kind `artifacts`，`bare` 模式（`PendingAction.tsx` 的回合结束卡片）不出。`ArtifactsSection` 和 `AllArtifactsDialog` 都传。
  - 确认用 `Sheet`，写法照 `ClearSessionsConfirm.tsx`，列出会整个消失的产物（`lib/artifact-submissions.ts` 新增纯函数：这批里出现的 item，它的每一版的 `(itemId, version)` 都在这批文件的 `artifact` 里）。
  - 成功后：从 `['submissions', issueId]` 里去掉这一批，`applyRemoval`，`storeIssue`。
- `features/files/FileViewer.tsx`：读文件返回 404 `not_found` 时显示「这个文件已经删除」，不显示通用的 `ApiFault`。
- `lib/activities.ts`：两种动态的标题和句子。`plan_version_deleted` 是「删除了 plan 的 Vn」，`artifacts_deleted` 是「删除了一批产物「title」（N 个文件）」。
- **假 Server**：`fake-server/plans.ts` 加 `deletePlanVersion`，`fake-server/submissions.ts` 加 `deleteArtifacts`，规则和推送按 `server-api.md` 写，不引用 Server 的代码。假 Server 的产物版本号同样不复用（`files.ts:228` 现在是 `max + 1`）。
- **故事**（核心页面）：
  - 改 `PlanReviewPage.stories.tsx` 的 `DeletePlan`，让它出两种删法。
  - 加 `DeletePlanVersion`：play 里删掉这一版，落到剩下最新的一版，版本切换器少了一版。
  - `IssuePage.stories.tsx` 加一个删批次的故事：只有产物批次有菜单；`Sheet` 列出会消失的产物；删完这批不见了。

**文档**（和代码同一批提交）：

- `kb/docs/server-api.md`：
  - 「版本是怎么来的」（:2135、:2138），`IssueItemVersion.version` 的注释（:2095），:2166 的版本号一句。
  - 「删除会话与清空会话」里「产物版本号……会复用」那句（:802）。
  - 重写「删除 plan」（:2311-2318），写上单删一版。在「交产物」之后新开「删除一批产物」。
  - 错误表里 `plan_busy` 那一行（:128），推送事件和动态的列表。
- `kb/docs/glossary.md:212`：动态列表加两种。
- `kb/docs/web/workbench.md`「审阅页」（:487 删除 plan 那一条），`kb/docs/web/follow-ups.md`「产物」（:91）。
- `kb/known-issues.md:11`：产物的版本号不再复用（产物整个删光后从 V1 重来），验收和 Code Review 的「第 N 次」仍会复用。
- `kb/docs/verification-steps.md`「plan 跟着 Issue 走」：第 5 步先「删除这一版」，再「删除全部」，「看到」⑤ 跟着改；第 6 步之后加删一批产物。

### 实施步骤

- [x] 1. `packages/http` 的类型、新事件、新动态；`API_VERSION`、`api-contract.ts`、指纹。单独提交。
- [x] 2. 版本计数器：先写迁移回填测试和版本号的 property test，看它们失败；再写迁移和写入。
- [x] 3. plan 单删一版：先写测试，再做 `plan-removal.ts` 的抽取和新增、service、路由。
- [x] 4. 删一批产物：先写测试，再做 `submission-removal.ts`（和 `removalScope` 共用 item 计算）、service、路由。
- [x] 5. `agent-api.ts` 的两处 404 和 CLI 的显示，带测试。
- [x] 6. Web：API client、`sync` 的版本墓碑，带单元测试。
- [x] 7. Web：审阅页的两种删法和离开被删的版本；假 Server；故事。
- [x] 8. Web：批次菜单、`Sheet`、查看器的「已删除」、动态文字；假 Server；故事。
- [x] 9. 按上面的清单改文档。
- [x] 10. 收尾：根目录跑 `pnpm test --changed`、`pnpm typecheck`、`pnpm test:stories`，再按 `apps/e2e/src/hosted-changes.ts` 决定要不要跑 `pnpm test:hosted --changed`；用 `pnpm stack` 走下面的实机步骤。在 `kb/next-up.md` 加一条：发布到 live 之后，提醒用户在 桌面 App 项目 #4 的审阅页删 V2。（这一条由协调者加，执行者不改 `kb/next-up.md`。）

### 测试与验证

每条验收标准对应的测试：

| 验收 | 测试 |
|---|---|
| 1 | 故事 `DeletePlan`（两版以上出两种删法）、只有一版的故事（只有「删除 plan」） |
| 2 | Server：V1 已执行、V2 等审阅。删 V2，响应的 `deleted.versionIds` 是 `[V2]`，item 只剩 V1；V2 的 `plan_version` 没了，有 `plan_version_deleted`；plan 关注清除；执行会话的行和它的条目不变；推送按顺序到达。故事 `DeletePlanVersion` 落到 V1 |
| 3 | Server：V2 还在时删已执行的 V1。执行会话不变，`plan_executed` 没了，V2 还是 pending |
| 4 | Server：V3 的原生请求在等、会话活着，删 V3 返回 409 `plan_busy`，什么都没变；删 V1 成功，V3 仍在等，关注保留。`inFlight` 持有这一版时返回 409 |
| 5 | Web `sync` 单元测试：推送 `issue.item.versions.deleted` 之后版本被滤掉；之后到达的带着它的 `issue.item.updated` 和重读都不会把它带回来。`useLeaveDeletedVersion` 跳到剩下最大的版本 |
| 6、9 | property test（固定种子）：随机交错地新增 plan 版本、单删一版、交一批产物、删一批、删会话，每个 item 新出的版本号都大于它出现过的所有号；item 被整个删掉后从 1 开始。另加例子：删 V2 之后新交的是 V3 |
| 7 | 故事：产物批次有「⋯」，验收和 Code Review 批次没有，「全部产物」弹窗里也有 |
| 8 | Server：删一批之后表里的行、文件、删光与没删光的 item、动态、推送、提交会话的 `session.updated`。Web：「会消失的产物」纯函数的例子。故事：删完这批不见了 |
| 10 | Server：两种删除时假 Dispatcher 都没收到命令 |
| 11 | Server：已结束的 Issue，两种删除都返回 409 `issue_ended` |
| 12 | CLI 显示有空号的例子；`agent-api` 的 404 文字 |
| 引用不漏 | 每种删除之后 `PRAGMA foreign_key_check` 为空，`session_items`、`sessions`、`issue_activities`、`issues.attentionActivityId` 都不再指向被删的 id |

实机走查用 `pnpm stack`（不用 `dev` 组），真实的 claude，按 `kb/docs/verification-steps.md`「plan 跟着 Issue 走」：

- ①–④ 照旧。
- ⑤ 在 V2 的审阅页「删除这一版（V2）」：落到 V1，动态有「删除了 plan 的 V2」；再交一版是 V3。然后「删除全部」。
- 另开一条 plan mode 会话，claude 在等 Vn 的回复时：「删除这一版」被拒，写着先打断它；删更早的一版成功。
- ⑥ 设计 Issue 交了产物之后删一批：产物区和「全部产物」里不见了；新会话里 `vibench artifacts` 不再列出删光了的产物；设备上的文件还在。

### 风险与待定

- **墓碑不清理**：Web 的版本墓碑和 item 墓碑一样，页面打开期间一直留着。id 不重复，所以没有问题。
- **产物删光后同名再交从 V1 开始**：plan 的 `artifactVersions` 记的是版本 id，不会认错。命令行 `--version 1` 读到的是新的 V1，和整份删除 plan 之后一样，接受。
- **和回报同时到达**：Reporter 应用回报和删批次都在 SQLite 事务里，计数器在事务里递增，不会撞号。实现时用测试确认：删批次和回报应用前后紧挨着时，版本号仍然递增。
- **托管 Web**：改了 `FileViewer` 和 `sync`，要不要跑 `test:hosted`，以 `apps/e2e/src/hosted-changes.ts` 的判断为准。
