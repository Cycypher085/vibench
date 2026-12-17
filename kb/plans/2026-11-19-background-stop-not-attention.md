---
created: 2026-11-19
tags:
  - attention
  - background-tasks
  - reporter
  - workbench
  - verification
---

# 后台任务超时不再作为等待原因，改成待你处理上的提示条；卡片里的验证记录和证据分开显示

## PRD

### 背景

live demo-app#4：执行会话做完了开发和验证，回合结束时还挂着一条被 Claude Code 自动转到后台的命令（Python 报错后没退出）。20 分钟后 Server 停掉它、让 Agent 收尾，Agent 确认这条命令和结果无关。Reporter 回报「开发完成、验证完成、还有 1 项要你确认」，Issue 上也写进了第 1 次验证，但等待原因被换成了「后台任务超时被停止」：Issue 停在 In Progress，卡片只有「回复」，没有「确认通过」。

原因是 2026-11-12 的规则（`kb/plans/2026-11-12-background-task-timeout.md`）：后台任务被停过之后，回合的结论一律换成「后台任务超时被停止」，只有 plan 例外。等待原因说的应该是「Agent 交回来的东西要你做什么」；后台任务超时是会话上发生过的一件事，不是要你决定的事，会话上本来就记着，不需要经 Reporter 再报一遍。

另外，待你处理卡片底部列出验证的证据文件时，没有任何标题，看不出这些文件是什么；验证报告的开头最多占 320px 高，卡片偏长，又只在报告被截断时才有去完整记录的入口。

### 目标

- 后台任务被停过之后，Reporter 的结论照常生效：验证完成的照常进 In Review、出「确认通过」，开发完成的照常自动开验证或 Code Review。
- 你仍然能在待你处理上一眼看到「这条会话的后台任务超时被停过」，自己判断结论是否受影响。
- 卡片里的验证（和 Code Review）记录只占一行，证据有明确的标题，随时能跳到完整记录。

### 功能与交互

**1. 等待原因里没有「后台任务超时被停止」了**

- 后台任务等满时限被停、Agent 收尾之后，这一轮按普通规则结算：
  - 回报里有验证结论：待你确认、验证通过了等你确认、验证没通过，和平常一样（进 In Review 的照常进）。
  - 开发完成：开着自动 Code Review 或自动验证的照常自动开；都没开的是「开发完成，等你看」。
  - 没有开发、Agent 没调用工具、Reporter 没交成：「回合结束」。
  - 交了 plan：plan 等你审阅（和现在一样）。
- 推送通知按实际的等待原因发，不再有「后台任务超时被停止」的推送和被停任务的文字。
- 「待你处理」的分类设置（外观设置里按原因归类）里不再出现这个原因。
- 会话时间线不变：仍有 Server 代发给 Agent 的那条消息，和「后台任务在回合结束后等了 N 分钟，已停止：…」那一行。

**2. 待你处理最上方的提示条**

- 待你处理卡片对应的那条会话（卡片标题右边写着的那条）上次回合结束后有后台任务超时被停过，卡片最上方、在原因的说明之前，显示一条和卡片底色不同的提醒色提示条：

  > 这条会话的回合结束后，后台任务过了 20 分钟还没结束，Server 停掉了它们：Inspect the failed check detail。Agent 交回的结论可能受影响，请留意它的说明。

  分钟数取当时的时限；旧数据没有记分钟数的写「过了时限还没结束」。被停的任务多条时用「；」连接，过长截断。
- 不管卡片是什么原因（待你确认、开发完成、回合结束、提问、plan……）都显示，只看这条会话有没有超时记录。
- 你对这条会话的下一次输入（发消息、回答提问、发回或执行 plan、恢复、重试）送到之后，提示条消失，和现在超时记录被清掉的时机一样。Server 自己代发的消息不清。
- 自动接力的验证或 Code Review 会话结束后，卡片对应的是新会话，它没有超时，提示条不出现；之前那条会话的超时只留在它的时间线上。
- 手机 Issue 页和桌面 Workbench 一样（两处用同一张卡片）。

**3. 卡片里的验证记录和证据**

由回报引起的卡片（开发完成、回合结束、各种验证结论、合并验证、Code Review 没有报告等）里，回报交了验证时：

- Reporter 的框（结论、「还有 N 项要你确认」和待确认项）和 Agent 的话保持原样。
- 下面一条分隔线，分隔线下：
  - 一行：「验证报告」标签，后面是报告的第一段，压成一行、超出截断；这次验证没有报告文件（只交了证据）时这一行只有按钮。
  - 按钮「看完整的验证记录」：只要这次回报交了验证就有，点了滚到 Issue 页的验证记录区（那里显示最新一次的全部内容）。
  - 标题「验证记录中的证据」，下面是证据文件的格子，和现在一样能打开、下载。没有证据时标题和格子都不出现。
- 原来的「报告的开头」大块（最多 320px 高）不再出现在卡片里。
- 回报交了 Code Review 时同样处理：「Code Review 报告」一行、「看完整的 Code Review 记录」、「Code Review 报告中的证据」。
- 交的产物照旧显示在最后。

**4. 已有的数据**

升级后，库里还停在「后台任务超时被停止」的 Issue 按引起它的那次回报重新结算，不重新跑 Reporter、不多出一次验证：

- 回报有验证结论的，换成对应的验证结论原因；待你确认和通过的进 In Review。
- 回报说开发完成的，换成「开发完成，等你看」，不补开当时被拦下的自动验证或 Code Review（要的话手动开）。
- 其余换成「回合结束」。
- 这些会话的超时记录还在，提示条照常显示。

demo-app#4 升级后应当是：In Review，「待你确认」，有「确认通过」，最上方是提示条，验证记录仍然只有第 1 次。

### 不做的事

- 不改后台任务的计时、停孤儿、等满时限后代发消息再停的规则，也不改代发给 Agent 的文字。
- 不改重新回报会重复提交的问题（KI-140）。
- Issue 页头部、看板、侧栏、首页的「待你处理」那一行不加超时标记，只在待你处理卡片上提示。
- Issue 页的验证记录区、Code Review 记录区本身不变。
- 不给历史上已经结束或已经离开这个原因的 Issue 改写结论。

### 验收标准

- [x] 后台任务超时被停后，回报「验证完成、待你确认」：Issue 进 In Review，卡片是「待你确认」，有「确认通过」和「返工」。
- [x] 后台任务超时被停后，回报「开发完成」、Issue 开着自动验证：验证会话自动开始。
- [x] 后台任务超时被停后，回报「开发完成」、自动验证关着：卡片是「开发完成，等你看」，有「完成」。
- [x] 后台任务超时被停后，Agent 收尾的回合没调用工具：卡片是「回合结束」。
- [x] 上面几种卡片最上方都有提醒色的提示条，写出分钟数和被停的任务；对这条会话发一条消息后提示条不再出现。
- [x] 推送通知、外观设置的分类、等待原因的显示名里都没有「后台任务超时被停止」。
- [x] 卡片里有验证时：分隔线、一行验证报告、「看完整的验证记录」（点了滚到验证记录区）、「验证记录中的证据」标题和格子；没有报告文件时只有按钮和证据；Code Review 同样。
- [ ] 升级后 demo-app#4 是 In Review、待你确认、有「确认通过」和提示条，验证记录仍是 1 次。

## Tech Design

### 现状

- **结算改写**：`apps/server/src/domain/reports.ts` 的 `applyReport` 在 `decide()` 之后，用 `stoppedSettlement(subject)`（`domain/sessions/background-watch.ts`）判断会话上有没有 `backgroundStop`，有就把除 plan 以外的结果换成 `{ attention: 'background_stopped' }`，`raiseAttention` 时带 `note`。验证提交在这之前已经写了，所以出现「有验证记录、Issue 不在 In Review」。`domain/reporter.ts` 的 `turnEnded`（没有工具调用的回合、Reporter 最终失败）同样换成 `background_stopped`。
- **超时记录**：`sessions.backgroundStop`（`db/schema.ts` 的 `BackgroundStop { at, tasks }`），在 `domain/sessions/service.ts` 的 `timeOutBackground` → `background-watch.ts` 的 `claimTimeout` 写入；用户输入送到时 `clearBackgroundStop` 清掉（`service.ts` 发消息处跳过 `SERVER_MADE` 的 origin、回答等；`launch.ts:443` 用户发起的启动成功）。现在只在 Server，`Session` 视图不给（`kb/docs/server-api.md`「回合结束后的后台任务」）。分钟数只在时间线条目 `background_stopped.minutes` 里。
- **原因本身**：`db/schema.ts` 的 `ATTENTION_REASONS`；`domain/attention.ts` 的 `PRIORITY`、`ACTIONS`、`NOTED`；`domain/push.ts` 两处 note 处理；`http/api-contract.ts` 的 `API_BACKGROUND_TASKS.attention`；`packages/http/src/issues.ts` 的 `AttentionReason` 与 `attention.note` 注释；`apps/e2e/src/types.ts`、`packages/http/test/workbench.test.ts` 的原因清单。
- **Web**：`apps/web/src/lib/attention.ts` 的 `attentionTasks`、分类（`stopped`）、标题、`glance` 文字；`features/workbench/PendingAction.tsx` 的 `background_stopped` 分支（`TurnEndTask` 加系统说明）；Storybook 的 `storybook/scenes/reports.ts` 有一个后台任务超时的场景，`pages/IssuePage.stories.tsx` 用它。
- **卡片的回报内容**：`PendingAction.tsx` 的 `ReportWords` 依次渲染 `ReporterNote`、`LastWords`、`ReportText`（验证或 Code Review 报告的开头，`lib/submissions.ts` 的 `reportOpening`，`max-h-80`，被截断时才有「看完整的报告和证据」，`toRecord` 滚到 `#verification-submissions` / `#review-submissions`）、`FileGrid compact label="证据"`（`label` 只是 `aria-label`，页面上看不到）、`ReportArtifacts`。`reportParts`（`lib/attention-report.ts`）给出这次回报的验证、Code Review 提交，提交带 `number`。一行的报告摘要已有 `lib/submissions.ts` 的 `reportParagraph`（会话卡片在用）。`PendingAction` 只在 `IssueColumn.tsx` 里用，手机 Issue 页和 Workbench 共用。

### 方案

把「后台任务超时」从结算里拿掉，只作为会话上的事实交给 Web 显示：

- Server 删掉 `stoppedSettlement` 和三处结算改写，`decide()` 的结果原样生效；删掉 `background_stopped` 这个等待原因。`backgroundStop` 的写入和清除不变，加上分钟数，经 `Session.backgroundStop` 发给 Web。
- Web 在 `PendingAction` 里按 `issue.session.backgroundStop` 画提示条，与等待原因无关。
- 迁移按 `attentionReportId` 指向的回报重新结算现有数据，不重跑 Reporter（避免 KI-140 的重复提交）。
- 卡片里的验证、Code Review 部分改成「分隔线 + 一行报告 + 去完整记录的按钮 + 带标题的证据」。

被否决的备选：

- **只放过不会自动推进的结论**（验证结论、开发完成不带自动接力），自动接力仍然拦。否决：用户认为超时本身不是要用户决定的事；自动验证会话正好独立检查结果。
- **给 `background_stopped` 卡片补一个结束按钮**。否决：Issue 不在 In Review，按钮只能叫「完成」并记成直接完成，验证结论仍被盖住。
- **让用户重新回报来恢复 #4**。否决：会多出第 2 次验证和一份证据（KI-140）。
- **提示条放在 Issue 级**（任一会话超时过就显示）。否决：超时是那条会话的事，接力会话的结论是独立做出的；按卡片对应的会话判断最简单，清除时机也现成。

### 数据变动

- `BackgroundStop` 加 `minutes?: number`（`claimTimeout` 写入时取 `Math.max(1, Math.round(backgroundTimeoutMs / 60_000))`，和代发消息、时间线条目用的同一个值）。旧行没有，视图给 `null`。
- `packages/http/src/sessions.ts` 的 `Session` 加 `backgroundStop: { at: string; minutes: number | null; tasks: { taskId: string; description: string }[] } | null`。`AttentionReason` 删掉 `background_stopped`；`attention.note` 的注释只剩 resume_needed。`ReportOutcome` 不变（`Open<AttentionReason>`）。
- `ATTENTION_REASONS` 删掉 `background_stopped`（只是 TS 的 enum，sqlite 不受影响）。`attentionNote` 的注释同步。
- 新迁移（`pnpm db:generate` 生成空迁移后手写 SQL；先读 `apps/server/AGENTS.md`「迁移」），对现有数据：
  1. `issues.attentionReason = 'background_stopped'`：用 `attentionReportId` 找 `session_reports`：
     - `verification = 'done'` 且 `verdict = 'needs_user'` → `verification_needs_user`，`status = 'pending_acceptance'`，`categoryId` 换成本项目 `type = 'in_review'` 的第一个类别（按 `position`、`id`，同 `firstCategoryOfType`）；
     - `verdict = 'pass'` → `verification_passed`，同上进 In Review（主分支持有不在迁移里放开，用户确认通过时照常放开）；
     - `verdict = 'fail'` → `verification_failed`，状态不变；
     - 否则 `development = 'done'` → `development_done`；
     - 否则（含找不到回报、`attentionReportId` 为空）→ `turn_end`。
     - 一律 `attentionNote = NULL`，`attentionSince`、`attentionActivityId`、`attentionReportId` 不动。
  2. `issues.shelvedReason = 'background_stopped'` → `turn_end`（live 没有，dev 可能有）。
  3. `session_reports.outcome = '{"attention":"background_stopped"}'` 的行按同一张表改成 `{"verdict":…}`、`{"attention":"development_done"}` 或 `{"attention":"turn_end"}`。
  4. `appearance_settings.settings` 里 `reasons` 有 `background_stopped` 键的，`json_remove` 掉（live 没有）。
  - `sessions.backgroundStop` 不动：提示条按它显示。
  - `apps/server/test/migration.test.ts` 加一组：needs_user、pass、fail、开发完成、无回报、搁置、outcome、外观设置各一行。

### 逻辑变动

**packages/http**（单独提交，说明原因）

- `issues.ts`：删 `background_stopped`，改注释。`sessions.ts`：`Session.backgroundStop`。`test/workbench.test.ts` 的清单。

**apps/server**

- `domain/reports.ts`：删 `stoppedSettlement` 的引用和 `outcome` 改写，`raiseAttention` 不再带 note；更新那段注释。
- `domain/reporter.ts`：`turnEnded` 一律 `turn_end`，删注释里的 background_stopped。
- `domain/sessions/background-watch.ts`：删 `stoppedSettlement` 和 `NOTE_CHARS`（只剩它用就删）；`claimTimeout` 写 `minutes`（把分钟数从 `service.ts` 传进去，或在 `WatchOptions` 里已有 `timeoutMs`，就地算）；`withdrawTimeout` 照旧。文件头注释同步。
- `domain/sessions/service.ts`：`timeOutBackground` 的注释（「settle with background_stopped」）改成只记录；`minutes` 与 `claimTimeout` 用同一个值。
- `domain/attention.ts`：删 `PRIORITY`、`ACTIONS` 的 `background_stopped`，`NOTED` 只剩 `resume_needed`。
- `domain/push.ts`：删两处 `background_stopped` 的 note 处理。
- `domain/views.ts`：`sessionView` 加 `backgroundStop`（`minutes ?? null`）。确认写入、清除 `backgroundStop` 的地方之后有 `session.updated`（或随 `issue.updated` 带出新的 `issue.session`）推给 Web；`claimTimeout`、`clearBackgroundStop` 用的是 `updateSessionRow`，看调用处有没有后续推送，没有就补。
- `db/schema.ts`：见「数据变动」。
- `http/api-contract.ts`：`API_BACKGROUND_TASKS` 删 `attention`，注释改成超时记录经 `Session.backgroundStop` 给出；加 API 66 的条目（`Session.backgroundStop`，删掉原因 `background_stopped`）。`packages/connection/src/version.ts` 的 `API_VERSION` 改 66，根目录 `pnpm api:contract --record --base HEAD`（先读 `packages/connection/AGENTS.md`）。

**apps/web**

- `lib/attention.ts`：删 `attentionTasks`、分类、标题、`glance` 里的 `background_stopped`。
- `features/workbench/PendingAction.tsx`：
  - 删 `case 'background_stopped'`；`TurnEndTask` 的注释去掉它。
  - `PendingAction` 里 `<Pending>` 之前加 `BackgroundStopNotice`：`issue.session?.backgroundStop` 非空时显示，`bg-caution-ground text-caution-ink`、圆角、内边距，和卡片里其他块对齐；文字用 `lib/labels.ts` 新增的 `backgroundStopNotice(stop)` 拼（任务用「；」连接，复用 `attentionNote` 的截断或按 300 字截），PRD 的原文为准。`role="status"`。
  - `ReportWords`：删 `ReportText` 和两个 `FileGrid`，换成 `RecordBlock`（验证、Code Review 各一次）：`border-t` 分隔线；一行 `<span>验证报告</span>` + `reportParagraph(报告文字)`（`truncate`，读报告用现有的 `useFileText`，读不到或没有报告文件时这一段不出现）+ 按钮「看完整的验证记录」（`toRecord(event, 'verification')`）；有证据时标题「验证记录中的证据」（可见文字，`FileGrid` 的 `label` 同文）加 `FileGrid compact`。Code Review 换成「Code Review 报告」「看完整的 Code Review 记录」「Code Review 报告中的证据」。`reportOpening` 只剩测试在用就一并删掉。
  - `LastWords` 的路径标签仍用 `reportFiles(parts)`，不变。
- `lib/labels.ts`：`backgroundStopNotice`；`labels.test.ts` 加用例（有分钟、无分钟、多任务）。
- Storybook：`storybook/scenes/reports.ts` 的后台任务场景改成「超时被停后回报待你确认」：Issue 的 attention 是 `verification_needs_user`，`session.backgroundStop` 有值；`storybook/fixtures.ts`、假 Server（`fake-server/`）的 `Session` 带 `backgroundStop`（默认 null）。`pages/IssuePage.stories.tsx` 里引用它的故事改断言：提示条在、「确认通过」在、「验证记录中的证据」在。
- 测试：`test/attention.test.ts`、`issue-header.test.ts`、`appearance-page.test.ts`、`push-notice.test.ts` 删掉 `background_stopped` 的用例或改成新的期望。

**apps/e2e**

- `src/types.ts` 的原因清单。

**文档**（同一个提交）

- `kb/docs/server-api.md`：「需要关注」表删 `background_stopped` 一行，第 1117 行附近「`background_stopped` 也一样」删掉；「回合结束后的后台任务」里 `backgroundStop` 改成经 `Session.backgroundStop` 给 Web（含 `minutes`），「超时之后的结算」整段改成「只记录，不改结算；用户下一次输入清掉」；`Session` 字段表加 `backgroundStop`。
- `kb/docs/glossary.md`：删原因那一行、「停下来了」分类里的它、「完成（用户）」里的「后台任务超时被停止」；加「后台任务超时提示条」一词（若术语表收界面元素）。
- `kb/docs/web/workbench.md`「待你处理」：删后台任务超时卡片的描述，写提示条和卡片里的验证、Code Review 块；第 99 行表格去掉它。
- `kb/docs/verification-steps.md`「回合结束后的后台任务」③：按下面的走查改写期望。
- `kb/known-issues.md`：无需改（KI-140 另起）。

### 实施步骤

- [x] 1. `packages/http`：`AttentionReason`、`Session.backgroundStop`，及其测试清单；单独提交。
- [x] 2. Server 先写测试：`test/background-watch.test.ts` 里超时后的结算用例改成新期望（见「测试与验证」），加 `backgroundStop` 视图与推送的用例；`test/migration.test.ts` 加迁移用例；跑它们确认失败。
- [x] 3. Server 实现：结算、原因、推送、视图、`minutes`、迁移、`api-contract` 与 `API_VERSION`、指纹；第 2 步的测试通过，`test/idle-watch.test.ts`、`session-flow.test.ts`、`background-wait.test.ts` 里相关断言同步。
- [x] 4. Web：删原因；提示条；`ReportWords` 的记录块；`labels` 测试；Storybook 场景与假 Server；`pnpm test:stories` 跑 Issue 页和 Workbench 的故事，截图看提示条和记录块（宽屏和 390×844）。
- [x] 5. e2e 的原因清单；文档。
- [x] 6. 根目录 `pnpm test --changed`、`pnpm typecheck`，按打印的清单项核对。
- [x] 7. `pnpm stack` 走查（见下）。
- [x] 8. 提交（`Verified: unit, stories, walkthrough`）。live 的发布由用户决定（`./deploy_all.sh` 先问）。

### 测试与验证

| 验收标准 | 测试 |
|---|---|
| 超时后验证待你确认 → In Review、确认通过 | `background-watch.test.ts`：拨到时限、代发、停任务后，回报 `verification: done, verdict: needs_user` → Issue `pending_acceptance`、attention `verification_needs_user`、`reportId` 为该回报、`outcome` 为 `{ verdict: 'needs_user' }` |
| 超时后开发完成 + 自动验证 → 自动开 | 同文件：`verificationMode: 'auto'` 时回报 `development: done` → `followUp: 'verification'`、验证会话启动 |
| 超时后开发完成、自动验证关 → 开发完成 | 同文件：`verificationMode: 'off'` → `development_done` |
| 超时后没调用工具 / Reporter 失败 → 回合结束 | 同文件：`turn_end`，note 为 null |
| 提示条：显示与消失 | Server：超时后会话视图 `backgroundStop` 有 `at`、`minutes`、`tasks`，并推送；用户发消息送到后为 null 且推送；`background_timeout` 代发不清。Web：`labels.test.ts` 的文字；Issue 页故事断言提示条 |
| 推送、分类、显示名里没有这个原因 | 类型检查（原因删除后残留的引用编译不过）；`push-notice.test.ts`、`appearance-page.test.ts` 改后的期望 |
| 卡片的验证与 Code Review 块 | Issue 页故事：有报告、无报告只有证据两种；按钮点了滚到验证记录区（已有的浏览器测试若覆盖 `toRecord` 就复用） |
| 迁移后 #4 的样子 | `migration.test.ts`；live 升级后用 `sqlite3 -readonly` 查 #4 的 `status`、`attentionReason`、`submissions` 数量 |

**真实走查**（改了 Server 的会话结算，按 `kb/docs/verification-steps.md`「回合结束后的后台任务」）：`stack up --background-timeout 1`，第 ① ② 场景照旧走一遍确认没受影响；第 ③ 场景拆成两个 Issue：

- C（验证「关」）：超时、代发、停任务、Agent 收尾、整理后，卡片是「开发完成，等你看」，最上方有提示条（「过了 1 分钟」「<任务>」），有「完成」；会话的 `report.outcome` 是 `{ attention: 'development_done' }`。在会话栏发一条消息后提示条消失。
- D（验证「自动」）：同样超时之后，Reporter 回报开发完成，验证会话自动开始；验证结束后的卡片没有提示条。
- 再在 C 或 D 的验证卡片上看记录块：分隔线、「验证报告」一行、「看完整的验证记录」滚到验证记录区、「验证记录中的证据」。

**走查结果（2026-11-19，`pnpm stack`，Claude Code 2.1.327，截图和日志在 `tmp/2026-11-19-background-stop-not-attention/`）**：

- C：「已启动」后 1 分钟超时、代发、停掉 `Sleep 600 seconds in background`。Reporter 这次把收尾回合判成没有开发，卡片是「回合结束」，最上方提示条「过了 1 分钟…Sleep 600 seconds in background」；会话的 `backgroundStop` 是 `{ minutes: 1, tasks: [1 条] }`，`outcome` 是 `{ attention: 'turn_end' }`。发消息后关注清掉、`backgroundStop` 变 null，SSE 里这条会话的 `backgroundStop` 依次是 null → 记录 → null；新回合回报「开发完成，等你看」，没有提示条，greeting.txt 是 hello、bye 两行。走查文档已改成两种 Reporter 结论都算对。
- D（改成 worktree：C 持有主分支的目录，D 放主分支会排队）：超时后做事会话回报 `{ followUp: 'verification' }`，验证会话自动开始并交了「通过」，Issue 进 In Review，卡片对应验证会话、没有提示条；做事会话的 `backgroundStop` 仍在。记录块：分隔线、「验证报告」一行、「看完整的验证记录」（点了「验证记录」区滚到视口顶部）、「验证记录中的证据」三个格子。
- 场景 ①（孤儿）②（时限内完成）没有重走：这两条路径这次没改，`background-watch.test.ts` 覆盖。

清单（`kb/docs/reliability-checklist.md`）预计命中：R1（假 Server 的 `Session` 字段）、R6（手机 Issue 页与 Workbench，同一个组件，各看一眼）、R7（删掉一个原因，Web 各处显示一起改）。

### 风险与待定

- `backgroundStop` 的写入和清除目前不一定伴随推送（`updateSessionRow`）。超时写入时 Agent 正在收尾，之后的回报会推 `issue.updated`；清除时等待原因也被清掉、卡片消失，所以即使漏推也看不出来。仍按「逻辑变动」补齐，以免以后有在等待中清除的路径。
- 迁移里重新结算只看回报的字段，不知道当时会不会自动接力；开发完成一律落成 `development_done`，不补开验证。live 只有 #4 一条（验证结论），影响面小。
- 卡片里报告压成一行之后，长报告的要点只能去验证记录区看；待确认项仍在 Reporter 的框里，决定所需的信息不受影响。
