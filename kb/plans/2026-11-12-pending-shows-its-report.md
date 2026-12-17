---
created: 2026-11-12
tags:
  - reporter
  - attention
  - artifacts
  - acceptance
  - web
---

# 待你处理显示引起它的那一次回报：结论、报告、证据和产物在一张卡片里

## PRD

### 背景

做事会话、设计会话、验收会话的回合结束后，Reporter 整理这一回合，交一份回报：结论、要你确认的项目、验收或 Code Review 的报告和证据、产物。回报生效后 Issue 停下来等你，「待你处理」告诉你发生了什么、要你做什么。

2026-11-12 在 live 上看 vibench#68（重新设计模型选择）时发现三个问题：

- **产物不在待你处理里。** #68 只有一条设计会话，它写了三版可以点着试的设计稿，Reporter 把它们作为产物交了。待你处理里只有 Reporter 的结论和 Agent 的最后一段话，Agent 在话里写了三份设计稿的路径，但点不开；要看设计稿，得越过会话卡片，到下面的产物区去找。待你处理里本来有一块「这一回合交的产物」，但产物改由 Reporter 在回合结束后交之后，这一块再也没出现过。
- **结论可能是上一回合的。** 待你处理里 Reporter 的结论，取的是「这条会话最近一次的回报」。如果这一回合没有回报，比如你只问了一句，Agent 没动手直接回答（这种回合不跑 Reporter），或者 Reporter 失败了，卡片上显示的就是上一回合的结论，像是在说这一回合。产物如果也按「最近一次」去取，同样会把上一回合的设计稿当成这一回合的。
- **验收结论卡片看不到产物。** 验收结论的卡片只显示验收报告的开头和证据；同一次回报如果还交了产物，在卡片上看不到。

验收结论、回合结束、设计稿走的都是 Reporter 这条路，应该用同一种方式显示。

### 目标

待你处理显示的，就是引起它的那一次回报交的全部内容：结论、要你确认的项目、报告、证据和产物，在卡片里就能点开。没有回报的回合不显示回报的内容。Agent 话里提到的、这次回报交上来的文件，点路径就能打开。

### 功能与交互

**1. 卡片里显示什么、按什么次序**

凡是由回报引起的待你处理，都按「这次回报里有什么」从上到下排，没有的那一项不出现：

1. 系统的说明（现在每种卡片各自的那一句，比如「第 2 次验收……结论是通过」，不变）。
2. Reporter 的框：结论；要你确认的项目和「还有 N 项要你确认」。
3. Agent 最后一段话，超过一屏折叠，和现在一样。
4. 报告的开头：这次回报交了验收报告或 Code Review 报告时显示，后面还有内容时有「看完整的报告和证据」，和现在验收结论卡片上的一样。
5. 证据：验收或 Code Review 交的截图、日志，点开用查看器。
6. 产物：这次回报交的那一批，标题和文件格子，数量和产物区一样（最多 4 格），多出来的写「还有 N 个文件」，点了打开全部产物的弹窗，定位到这一批。点开文件用现在的查看器，设计稿是页面查看器。
7. 按钮（各卡片现在的按钮，不变）。

**2. Agent 话里的路径能点开**

Agent 最后一段话里写的文件路径（以代码样式显示的那种），如果正好是这次回报交上来的某个文件（证据、产物或报告），就画成能点的样子，点了打开那个文件的查看器，和点下面的格子一样。对不上的路径照原样显示，不能点。

**3. 没有回报时显示什么**

- 回合没有回报（Agent 没调用工具、直接回答；或者回合不需要回报）：只有系统说明、Agent 的话和按钮，没有 Reporter 的框，也没有报告、证据和产物。
- Reporter 失败：照旧写「Reporter 没有回报」和原因，有「重新回报」；同样不显示之前回报的结论和文件。
- Reporter 正在整理时 Issue 不停下等你，没有待你处理，不变。

**4. 各种卡片**

| 待你处理 | 显示回报的内容 |
|---|---|
| 回合结束（含设计会话、规划会话没交 plan） | 有回报时显示 |
| 开发完成 | 显示 |
| 验收通过、待你确认、不通过（含自我验收） | 显示 |
| 合并时的验证不通过、已合并待你确认 | 显示 |
| 合并没有完成 | 显示 |
| 验收会话没有结论、Code Review 没有报告 | 显示（通常只有结论和 Agent 的话） |
| plan 审阅、提问、出错、等额度、被打断、要恢复、排队失败、可以合并 | 不变 |

**5. 已经在等你的 Issue**

更新上线时已经在等你的 Issue，只要是由回报引起的，也按新方式显示：#68 打开就能在待你处理里看到三份设计稿，点开能试。

### 不做的事

- 不改 Reporter 交什么、怎么判定。
- 不改产物区、验收记录、Code Review 记录和动态的内容。
- 不在动态里加一条「Reporter 回报」的记录。
- 不恢复 Agent 在回合中途自己交东西。
- 设计会话不单独调整次序，产物仍在 Agent 的话后面。
- Agent 话里的路径只认这次回报交的文件，不去读本机任意路径。

### 验收标准

- [ ] #68 部署后，待你处理里有它最新一次回报交的产物，点开能看。（写 plan 之后 #68 又跑了 5 个回合，最新的回报交的是「模型选择重设计 PRD 与 Tech Design」，不再是三份设计稿；迁移演练对 live 拷贝核对过能对上。三份设计稿的场景由故事和走查守着。）
- [ ] 设计会话再跑一回合、交了新的一版，待你处理里显示的是新交的这一批，不是上一批。
- [ ] Agent 话里写的设计稿路径能点，点了打开同一个查看器；话里其他对不上的路径不能点。
- [ ] 回合结束后只问一句、Agent 直接回答（没调用工具），待你处理里没有 Reporter 的框，也没有上一回合的产物。
- [ ] Reporter 失败时，待你处理写失败原因，不显示之前回报的结论和文件。
- [ ] 一次回报同时交了验收结论和产物：验收结论卡片上，报告开头、证据之后是产物。
- [ ] 验收结论卡片的结论、待确认项、报告开头和证据和之前一样。
- [ ] 合并验证、合并没有完成、验收会话没有结论、Code Review 没有报告这几种卡片，回报的内容按同一次序显示。

## Tech Design

### 现状

**回报怎么生效**：`apps/server/src/domain/reports.ts` 的应用回报（约 140–180 行）在一个事务里依次 `submit` 产物、Code Review、验收（每条提交的 `reportId` 指回这份回报，`submissions.turnKey` 记 `logicalTurnKey`），再按 `report-decision.ts` 的 `decide()` 结果调 `raiseAttention`，锚 `activityId` 取这条会话最新的 `agent_reply`（有验收结论时取 `acceptance_submitted`）。回报引起的关注还有三处：`sessions/service.ts` 的 `keepMerge`（合并验证、合并没有完成）、`finishFollowUp`（后续会话没开成）、`restoreAfterQueue`（排队失败后恢复排队前的关注，排队时在 `queueSession` 里存下 `restore.attention: { reason, activityId }`）。不经回报的 `turn_end`：`reporter.ts` 的 `afterIdleTurn`（回合没调用工具，不整理）和约 247 行 Reporter 最终失败。

**关注存在哪**：`issues` 的 `attentionReason`、`attentionSince`、`attentionActivityId`、`attentionNote`（`schema.ts` 约 361 行）。`domain/attention.ts` 的 `raiseAttention` 只在原来没有关注时写 `attentionSince` 和 `attentionActivityId`，原因相同直接返回；`clearAttention` 清空。HTTP 的 `Issue.attention` 只有 `{ reason, since, note }`（`packages/http/src/issues.ts` 约 141 行），不给锚。会话删除（`sessions/removal.ts` 约 226 行）和 `cli/acceptance-remove.ts` 会清这些列，`removal-references.ts` 记着逻辑引用的处理办法。

**回报给 Web 的样子**：`views.ts` 的 `toSessionView` 给 `session.report`，`conclusion`、`verdict`、`confirmItems` 等取自 `submissions.ts` 的 `latestSubmissionsOf` 查出的这条会话**最近一次** applied 回报；没有回报 id，也没有它交了哪些提交。`session.acceptance`、`session.review` 是这条会话最近一次没作废的验收、Code Review。

**回合快照**（已经失效）：`sessions/activity-events.ts` 约 94 行在回合结束记 `agent_reply` 时，用 `submissions.ts` 的 `turnSubmissions` 按 `turn-key.ts` 的 `logicalTurnKey` 查这一回合的产物提交写进 `data.submissions`。那时 Reporter 还没开始，查到的永远是空的。`turnKey` 和 `turn-key.ts` 只为这件事存在（只有 `reports.ts:210` 和 `activity-events.ts:94` 用）。Web 的 `lib/artifact-submissions.ts` 的 `turnAnchor`（拿 `attention.since` 去动态里比对锚）和 `turnSubmissions` 读这份快照，`PendingAction.tsx` 的 `TurnArtifacts` 显示；Storybook 的假 Server 还按 Agent 在回合中途交的旧顺序造数据（`fake-server/submissions.ts:507`、`activities.ts:132`），所以故事一直是好的。

**待你处理的卡片**（`apps/web/src/features/workbench/PendingAction.tsx`）：
- `TurnWords`：`ReporterNote(session.report.conclusion)` 加 `LastWords`，用于回合结束、合并没有完成、验收会话没有结论、Code Review 没有报告。
- `VerdictTask` 和 `VerdictWords`：系统说明里的「第 N 次验收，交于…」取 `session.acceptance`；正文用 `useSubmission(…'acceptance', session.id, session.acceptance.number)` 取验收提交，显示结论、待确认项、`LastWords`、`ReportText`（报告开头）、证据 `FileGrid`。
- `TurnEndTask` 在 `TurnWords` 下面挂 `TurnArtifacts`：`SubmissionGroup bare` 加 `AllArtifactsDialog`。
- `LastWords` 用 `LazyMarkdown` 渲染最后一段话，`components/Markdown.tsx` 只覆盖了 `a`（react-markdown 10）。

**附件的可点占位符**：`features/attachments/IssueAttachments.tsx` 的 `DescriptionText` 和 `Chip` 已经做了「文中对得上的文件画成能点的标签、点开 `FileDialog`」，不能在查看器里看的文件按托管下载、PDF 新标签、直接下载处理。

### 方案

以回报为单位，关注直接记下引起它的回报。回报引起关注时，`issues.attentionReportId` 写这份回报的 id，HTTP 的 `issue.attention.reportId` 给出它；会话视图的 `session.report` 加上 `id` 和这份回报写的提交（`submissions: { id, kind, number }[]`）。待你处理只在 `attention.reportId === issue.session.report.id` 时显示回报的内容，按 `submissions` 去提交列表里取验收、Code Review 和产物，几种卡片共用一个组件 `ReportWords`。回合快照整套删掉（`agent_reply.data.submissions`、`turnSubmissions`、`turnAnchor`、`submissions.turnKey`、`turn-key.ts`）。Agent 最后一段话里的行内代码对得上这份回报的文件时，画成能点的标签。

关键决策：

1. **关注直接指向回报，不靠推断，也不改写动态。**
   - 否决「回报生效后把产物 id 补写到回合结束的 `agent_reply` 上」：动态是按发生时间记的事件，事后改写会让它的含义变成「这一回合后来产生了什么」；同一件事已经有自己的 `artifacts_submitted` 事件，等于存两份；还要再推一次活动更新。
   - 否决「取主会话最近一次回报」：没调用工具的回合和 Reporter 失败时没有新回报，取到的是上一回合的。
   - 否决「Web 按动态自己划回合」：artifact-batches plan 决策 3 已经否决过，规则会在前端再写一遍。
2. **`attentionReportId` 跟原因走，不跟锚走。**
   - `raiseAttention` 每次写入原因时同时写 `reportId`（调用方没给就写 null），更高优先级的非回报原因（出错等）顶掉回报原因时，`reportId` 跟着变成 null。
   - 原因相同、`reportId` 不同时只更新 `reportId`，不动 `attentionSince`，不重新通知。
   - `attentionActivityId` 仍然只在第一次写，它的用处（动态里那一条标「在等你」）不变。
3. **回报的内容放在会话视图上，关注只带 id。**
   - `session.report` 已经是「这条会话最近一次 applied 回报」，加 `id` 和 `submissions` 后，卡片不读提交列表就知道有没有东西要显示，验收的「第 N 次」也不用等列表；「交于」用 `report.at`（提交和回报生效是同一时刻）。
   - 否决「把整份回报嵌进 `attention`」：和 `session.report` 重复。
   - 否决「只给 `Submission` 加 `reportId`」：卡片要先读整个列表才知道这份回报交了什么。
   - `attention.reportId` 对不上 `session.report.id` 时不显示回报的内容（正常情况下不会出现，两者在同一个 Issue 视图里一起推送）。
4. **卡片只有一个回报组件。** `ReportWords` 取代 `TurnWords`、`VerdictWords`、`TurnArtifacts`；`VerdictTask` 的系统说明改取这份回报里的验收提交。`session.acceptance`、`session.review`、`useSubmission` 还有会话卡片、会话栏在用，保留。
5. **路径只认这份回报的文件**：行内代码（不在 `pre` 里的 `code`）的文字和某个文件的 `path` 完全相同，或者是以 `/` 接在 `path` 末尾的相对路径，并且只对上一个文件，才画成标签。目录、对上多个、对不上的照原样。只在待你处理的 `LastWords` 里做，时间线和会话栏不变。
6. **旧数据**：迁移给已经在等你的 Issue 回填 `attentionReportId`（规则见下），清掉历史 `agent_reply` 里的 `submissions`，删 `turnKey`。

### 数据变动

`apps/server/src/db/schema.ts`：

- `issues` 加 `attentionReportId: text()`，注释写「逻辑引用 `session_reports.id`，回报引起的关注才有；跟着原因写」。
- `submissions` 删 `turnKey`；索引 `submissions_session` 改为只按 `sessionId`（删会话按它查）。`submissions_report` 已有。
- `issueQueue` 的 `restore.attention` 类型（约 891 行）加 `reportId: string | null`；旧行没有这个字段，读作 null。

迁移（按 `apps/server/AGENTS.md`「迁移」：对拷贝生成、读一遍 SQL、对 `data/dev.sqlite` 的拷贝演练，再放进 `drizzle/`）。生成的语句后面手工加：

1. **回填 `attention_report_id`**：`attention_reason` 是回报引起的那几种（`turn_end`、`development_done`、`acceptance_passed`、`acceptance_needs_user`、`acceptance_failed`、`acceptance_missing`、`review_missing`、`merge_incomplete`、`merge_verification_failed`、`merge_needs_user`、`plan`）时，在同一 Issue 的 applied 回报里找，满足以下任一条件、取最新的一份：
   - `applied_at = attention_since`：`reports.ts` 用同一个时间戳生效和拉起关注。
   - `follow_up_at = attention_since`：后续会话没开成，由 `finishFollowUp` 拉起。
   - `outcome` 里 `merge = 'kept'`，`attention` 等于 `attention_reason`，并且它是这条会话最新的 applied 回报：由 `keepMerge` 拉起。

   都对不上的不补（不经回报的 `turn_end`、排队恢复的关注），这些卡片按新规则不显示回报的内容。
2. `UPDATE issue_activities SET data = json_remove(data, '$.submissions') WHERE kind = 'agent_reply'`。
3. 每种回填情况写进 `test/migration.test.ts`；迁移在 live 执行后删掉这些回填测试。

HTTP（`packages/http`）：

- `issues.ts`：`attention: { reason; since; note; reportId: string | null } | null`。
- `sessions.ts`：`report` 加 `id: string | null`（最近一次 applied 回报的 id，没有时 null）和 `submissions: { id: string; kind: SubmissionKind; number: number }[]`（那份回报写的提交，按写入顺序，没有时 []）。
- `activities.ts`：`agent_reply` 去掉 `submissions`。
- `API_VERSION` 37 → 38，`apps/server/src/http/api-contract.ts` 同步，根目录 `pnpm api:contract --record --base HEAD`。

### 逻辑变动

**Server**

| 文件 | 改动 |
|---|---|
| `domain/attention.ts` | `raiseAttention` 的 `options` 加 `reportId?: string`，按决策 2 写；`clearAttention` 清 `attentionReportId`。 |
| `domain/reports.ts` | 两处 `raiseAttention` 传 `reportId: report.id`（包括 `plan`）；`submit` 不再写 `turnKey`，去掉 `logicalTurnKey` 的 import。 |
| `domain/sessions/service.ts` | `keepMerge` 传 `report.id`；`finishFollowUp` 传 `reportId`；`queueSession` 的 `restore.attention` 存 `reportId: before.attentionReportId`，`restoreAfterQueue` 传回去。 |
| `domain/sessions/activity-events.ts` | `agent_reply` 不再带 `submissions`，去掉 `turnSubmissions`、`logicalTurnKey`。 |
| `domain/submissions.ts` | 删 `turnSubmissions`；`latestSubmissionsOf` 再查一次最新 applied 回报写的提交（`reportId IN (…)`，按 `createdAt`、rowid），放进 `SessionSubmissions`。 |
| `domain/views.ts` | `toSessionView` 的 `report` 映射 `id`、`submissions`；`toIssueView` 的 `attention` 加 `reportId`。 |
| `domain/turn-key.ts` | 删除。 |
| `domain/sessions/removal.ts` | 清关注时一并清 `attentionReportId`。 |
| `cli/acceptance-remove.ts`、`domain/removal-references.ts` | 清的列加 `attentionReportId`；引用盘点加一行「`issues.attentionReportId` → `session_reports`（无 FK），本 Issue 置空，其他 Issue 拒绝」，`checkLogicalReferences` 同样检查被删的回报。 |

**Web**

| 文件 | 改动 |
|---|---|
| `lib/attention-report.ts`（新） | 纯函数：`attentionReport(issue)` 在 `attention.reportId` 非空且等于 `issue.session.report.id` 时返回这份回报，否则 null；`reportParts(report, list)` 按 `report.submissions` 从提交列表里取出验收、Code Review、产物，并告诉调用方有没有没取到的；`reportFiles(parts)` 列出报告、证据、产物的全部 `FileRef`；`pathTarget(text, files)` 实现决策 5。 |
| `app/queries.ts` | 新 `useReportSubmissions(issueId, ids)`：`ids` 非空才读 `useSubmissions`，有 id 没取到时重读一次（同 `useSubmission` 的做法）。 |
| `features/workbench/PendingAction.tsx` | 新 `ReportWords({ issue })`，次序见 PRD：`ReporterNote`（结论、待确认项，`verdict === 'needs_user'` 时加「还有 N 项要你确认」），`LastWords`（带 `reportFiles` 做路径），验收、Code Review 各自的 `ReportText` 和证据 `FileGrid`，产物（从 `TurnArtifacts` 搬来的 `SubmissionGroup bare` 加 `AllArtifactsDialog`，用 `visibleSubmissions`）。没有回报时只有 `LastWords`。`TurnEndTask`、`MergeIncompleteTask`、`acceptance_missing`、`review_missing`、`VerdictTask` 都用它；删 `TurnWords`、`VerdictWords`、`TurnArtifacts`。`VerdictTask` 的「第 N 次验收，交于…」取 `report.submissions` 里的验收和 `report.at`。`ReportText` 的「看完整的报告和证据」按 kind 滚到 `#acceptance-submissions` 或 `#review-submissions`。 |
| `components/Markdown.tsx`、`LazyMarkdown.tsx` | 加可选的 `renderInlineCode?: (text: string) => ReactNode \| null`，只作用于行内代码（用 `pre` 覆盖加 context 区分），返回 null 时照原样。 |
| `features/files/`（新 `FileChip.tsx`） | 把 `IssueAttachments.tsx` 的 `Chip` 的打开逻辑挪过来共用。路径标签保留 Agent 写的文字（等宽字体），加文件类型图标和下划线，`aria-label` 写「查看 <文件名>」；`DescriptionText` 改用它。 |
| `lib/artifact-submissions.ts` | 删 `turnAnchor`、`turnSubmissions`，注释里关于回合结束卡片的说法改掉。 |
| `storybook/fake-server/` | 删 `world.turnSubmissions`。回合结束时把这一回合里故事交的提交（`submit`、`submitReview`、`uploadArtifacts`）合成一份回报：生成 `rep_…`，写进 `session.report` 的 `id`、`submissions`，`attend` 带上 `reportId`；没调用工具、没交东西的回合不生成回报，关注的 `reportId` 为 null。`agent_reply` 不再带 `submissions`。 |

### 实施步骤

- [x] 1. `packages/http` 的类型（单独提交，说明里写原因）。
- [x] 2. Server：先写测试（见下），再改 schema、生成并演练迁移、改上表各文件，删 `turn-key.ts`；`api-contract.ts`、`API_VERSION` 38、记录指纹（`packages/connection` 单独提交）。只跑改到的测试文件。
- [x] 3. Web：先写 `test/attention-report.test.ts`，再写 `lib/attention-report.ts`、`useReportSubmissions`、`FileChip`、`Markdown` 的行内代码、`ReportWords`；删回合快照相关代码和 `test/artifact-submissions.test.ts` 里对应的用例。
- [x] 4. 假 Server 和故事：改造假 Server 的回报；`IssuePage.stories.tsx` 加或改两个故事（见下），截图存 `tmp/2026-11-12-pending-shows-its-report/`。
- [x] 5. 文档：
  - `kb/docs/server-api.md`：「需要关注」写 `reportId`；会话 `report` 的字段；「产物」一节删掉 `agent_reply` 记 id 的那句。
  - `kb/docs/web/workbench.md`：约 70 行卡片次序改成 `ReportWords`；「产物」一节回合结束卡片那条；约 366 行的代码位置。
  - `kb/docs/glossary.md`：约 206 行 `agent_reply` 的 `submissions`；关注带回报。
  - `apps/server/AGENTS.md`：目录表里删 `turn-key.ts` 那句。
  - `kb/known-issues.md`：如果已经登记了本问题，删掉那一条。
- [x] 6. 收尾：根目录 `pnpm test --changed`、`pnpm typecheck`、`pnpm test:stories`、`pnpm test:hosted --changed`。
- [x] 7. 用 `pnpm stack` 对真实 claude 走查（见下）。

### 测试与验证

**Server**（vitest，新文件 `test/attention-report.test.ts`，以及修改已有文件）：

| 验收标准 | 用例 |
|---|---|
| 1、2 | 设计会话的回报只交产物：关注 `turn_end`，`attention.reportId` 是这份回报，`session.report.id` 相同，`submissions` 是这一批；再跑一回合交新的一批：`reportId` 和 `submissions` 都换成新的 |
| 4 | 先有一份 applied 回报，再来一个没调用工具的回合：关注 `turn_end`，`reportId` 为 null，`session.report` 仍是上一份 |
| 5 | Reporter 最终失败：`turn_end`，`reportId` 为 null |
| 6、7 | 一份回报交了产物和验收结论：关注 `acceptance_passed` 或 `acceptance_needs_user`，`submissions` 依次是产物、验收，`number` 与提交一致 |
| 8 | `keepMerge` 的三种原因、`finishFollowUp`、`acceptance_missing`、`review_missing` 都带回报 id |
| — | 排队后恢复关注时 `reportId` 原样恢复；`clearAttention`、删会话、`acceptance:remove` 清掉它；原因相同、回报不同时只换 `reportId`，`attentionSince` 不变；`agent_reply` 不再有 `submissions` |
| — | `session-view.test.ts`：没有 applied 回报时 `id` 为 null、`submissions` 为 []；整理中保留上一份的 `id` 和 `submissions` |
| — | `migration.test.ts`：回填的三种对上的情况和两种对不上的情况；`agent_reply.data.submissions` 被清掉；`turn_key` 列没了 |

**Web**（`test/attention-report.test.ts`）：

- `attentionReport` 在 id 相同、不同、`reportId` 为 null、没有 `session.report` 时的结果。
- `reportParts` 能按 kind 取出，并能报告没取到的 id。
- `pathTarget`：绝对路径完全相同、相对路径接在末尾、对上两个文件、目录、不相干的路径。

**故事**（`IssuePage.stories.tsx`，在 Chromium 里打开、关键内容在就够）：

- 设计会话回合结束：待你处理里有产物格子；Agent 话里的路径是按钮，点了打开查看器。
- 回报之后又一个没调用工具的回合：没有 Reporter 的框，没有产物。

验收结论卡片沿用现有故事，截图核对次序。

**真实走查**（`pnpm stack`，按 `kb/docs/acceptance-steps.md`）：

- 「6. 回合结束」：整理完出现一次关注；SSE 里 `attention.reportId` 等于 `session.report.id`。
- 「7. 回合结束后追加消息」①：只回答「好」的回合关注的 `reportId` 为 null，页面上没有上一回合的结论。
- 「设计模板：开工后再出设计稿」③：待你处理里就能打开设计稿，Agent 话里的路径能点。
- 「手动验收：回报生效后不再自动开」：验收结论卡片的「第 N 次」、报告开头、证据与之前一致。

上线后（部署前先问用户）在 live 上看 #68：待你处理里有它最新一次回报交的产物（见验收标准第 1 条的说明）。

### 风险与待定

- **回填靠时间戳相等**：`applied_at`、`follow_up_at` 和 `attention_since` 是同一个 `timestamp` 写的，按代码成立。迁移前对 live 数据库的拷贝跑一次（`pnpm live dir` 找路径，只读拷贝，不碰原文件），确认 #68 能对上。对不上的旧关注只是不显示回报的内容，不会显示错。
- **原因相同、回报不同**：正常流程里回报生效前关注已被清掉，这个分支按代码推断很少走到；写了测试守着，以免 `reportId` 停在旧回报上。
- **Reporter 之前的验收**：回报 id 为 null 的旧提交不会被关注指到。live 上应该已经没有这种还在等你的 Issue，迁移演练时顺带核对。
- **共用工作区**：`PendingAction.tsx` 刚被另一个任务改过（`18da7421`，`TurnWords`、`VerdictWords`），动手前看一眼 `git status`，有别人没提交的改动先问清楚。

## 实施记录

2026-11-12，提交 `2ba7249c`（http）、`f60e8e9c`（web）、`3b5b1176`（connection，API 38）、`1b945465`（server）、`3718d04d`（导出用例）。

和上文不一致或实施时定下的：

- 迁移：库里的列是驼峰（`attentionReportId`、`appliedAt`、`followUpAt`），回填 SQL 按实际列名写。drizzle-kit 只生成了 `DROP COLUMN turnKey`，没处理包含它的 `submissions_session` 索引，手工改成先删索引、删列、再按 `sessionId` 重建。「会话最新的回报」按 `appliedAt DESC, id DESC`，和会话视图一致。
- 迁移演练：dev 拷贝没有在等你的 Issue；live 拷贝 7 个在等你的 Issue 回填 2 个（#60 `acceptance_needs_user`、#68 `turn_end`），4 个 `plan`、1 个 `error` 为 null，6 条 `agent_reply` 的 `submissions` 清掉。脚本和拷贝在 `tmp/2026-11-12-pending-shows-its-report/rehearsal/`。
- `restore.attention.reportId` 写成可选，更新前入队的条目恢复时当 null。关注推送展开 `issue.attention`，也带上 `reportId`。
- `acceptance:remove`：被删的回报如果被别的 Issue 的关注指着，拒绝删除。
- Web：路径标签认「完全相同」或「以 `/` 接在末尾」的路径，同一路径对上两个文件（不同的提交）也不认。`useArtifactSubmissions` 的 `all` 只给原来的回合结束卡片用，一并删掉。`waitingDetail`（Workbench 侧栏卡片、通知）里开发完成和合并没有完成仍取 `session.report.conclusion`，这两种原因只由回报引起，不改。
- 假 Server：`world.turnSubmissions` 换成 `world.turnReport`（这一回合交的提交），回合正常结束时由 `reportTurn` 合成回报。
- 收尾：`pnpm test --changed ff02d283` 里 `apps/server` 的 `device-checks`、`apps/relay` 的 `network` 在整组运行时各失败一次，单独跑都通过，与本次改动无关；`pnpm test:hosted --changed` 的 `hosted-push` 两条失败分别是 KI-92（重跑通过）和 KI-108（「确认断开」被卸载，已登记）。
- 截图：`tmp/2026-11-12-pending-shows-its-report/shots/`。
- 真实走查（`pnpm stack`，真实 claude）：第 6 步、第 7 步 ①、设计模板 ③、手动验收四项都通过，`check-transcripts --agent claude` 22 项通过。手动验收的结论是 pass，没有待确认项，「还有 N 项要你确认」只由故事守着。截图在 `tmp/2026-11-12-pending-shows-its-report/walkthrough/`，SSE 和 stack 日志在同目录的 `sse.log`、`sse-summary.txt`、`stack/`。
- 走查发现、已修：
  - 回报生效时先推了一次关注已指向新回报、会话的回报还在整理中的 Issue（`applyReport` 先拉起关注、后把回报标成 applied），Web 那一刻对不上。改成先标 applied 和 reported 再拉起关注，`test/attention-report.test.ts` 守着；`kb/docs/acceptance-steps.md` 第 6、7 步的核对加上 `reportId`。
  - 手机上 Reporter 框里不带空格的长路径横向溢出：`Conclusion`（待你处理和验收记录共用）的结论和待确认项加 `wrap-anywhere`，验收场景的结论里加了一条长路径。截图 `shots/phone-verdict-long-path.png`。

- 迁移上线：live 在 `2026-11-12T05:37:35.909Z` 执行了 `20261112035925_pending_report`（把 live 升到 `1dfb7e2f` 的那次部署，和 `plan_version_ended_as`、`auto_queue` 一起；见 全量发布总结（私有归档 2026-11-12-deploy-all.md）「迁移」）。按第 3 条约定，`test/migration.test.ts` 里它的回填用例（三种对上、几种对不上、`submissions` 清掉、`turnKey` 列和索引）已删掉。
