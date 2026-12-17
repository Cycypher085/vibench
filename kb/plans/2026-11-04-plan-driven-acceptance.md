---
created: 2026-11-04
tags:
  - acceptance
  - prompts
  - server
  - cli
  - web
---

# 验收照已确认的 plan 做，先交验收方案再执行

## PRD

### 背景

Issue 开着「完成后自动验收」时，做事的会话交接之后，Vibench 新开一条验收会话检查结果、交结论。没有下一环时，做事的会话自己做一遍同样的验收（自我验收）。两者用的是同一套验收说明。

用户在规划时已经确认过 plan，其中常有一节「验证」，写着这次怎么验收：跑哪些测试、走哪些场景、截哪些图、哪一步由验收会话来做。但现在的验收说明把验收会话定位成独立审计员：

- 不区分 plan 的验证一节和其他内容，而是从 Issue 描述和 plan 全文自己拆出一份很细的清单，plan 「改动」一节的每个实现细节都成了一项。
- 怎么验、验到什么程度由验收会话自己判断；项目文档里关于验收的规则也会读进来，和 plan 写的验收方式冲突时没有先后。
- 清单里任何一项没满足或确认不了，就必须判不通过。

两个实际例子：

- **condenser 的 Issue「ios: 重新整理详情页最下方的按钮区域」第二次验收**：plan 的验证一节都照做了，但清单列了 26 项，大半来自「改动」一节；它还自己测了 plan 没要求的「评论→转发」，发现一个崩溃，花了大段时间去改动前的版本复现，确认是原来就有的问题。最后判不通过的唯一原因，是一份文档里"Mac 上都保留图标"这句话和实测不符。
- **Vibench 的 Issue「现在没有办法对 issue 进行 workflow state 的调整」**：plan 写着"按验收走查文档走查三个场景，由验收会话来做"。而验收走查文档自己规定，改到 Issue 状态就要走全部 18 步，并且 context 超过 30% 要开新的终端 tab 交给另一个 agent 去走查。照文档做，范围会从 3 个场景放大到全部步骤，走查还会跑到 Vibench 看不到的地方去。

用户看验收记录时，只能看到结论、报告和证据，不知道验收会话是照什么去验的。

### 目标

验收照用户确认过的 plan 做，只看这次改动；验收会话先写出验收方案交到 Issue 上，用户在验收记录里能看到它照什么验收。

### 功能与交互

#### 1. 验收的依据和范围

- **结论只由三样决定**：Issue 的描述、额外验收要求、plan 的验证一节（plan 里写怎么验收的那部分，不管标题叫什么）。三样里的每一项都满足才通过，有一项没满足或确认不了就不通过。
- **plan 的验证一节就是验收方式**：写了什么就做什么，按它写的命令、场景、截图和范围去做，不另外设计验证手段，也不扩大范围。它引用的项目文档只用来查某一步怎么做，不决定要做多少。完整走查只在 plan 明确要求时才做。
- **plan 没有验证一节，或者没有 plan**：验收会话自己从描述和 plan 定出要查的东西，同样只看这次改动。
- **plan「改动」一节**：实现细节和 plan 有出入，但不违反上面三样的，不判不通过，记进「其他发现」。
- **Vibench 的规则优先于 plan 和项目文档**：验收在这条会话里做完，不开新的终端 tab，也不另起 agent 去做；验收会话除了下面第 4 点说的已知问题，不改代码、不提交。

#### 2. 验收方案

- **先交方案，再执行**：验收会话动手检查之前，先写一份验收方案，交到 Issue 上，再照它执行。方案写清楚：
  - 要查哪几项，每项来自描述、额外验收要求还是 plan 的验证一节；
  - 每项怎么查、用什么证据；
  - 复用做事会话的哪些结果（例如它在最终代码上跑过的测试）；
  - 哪些事不做。
- **不用用户确认**：交上去就算数，验收会话接着执行。用户看了觉得不对，可以像平时一样给这条会话发消息。
- **在验收记录里看**：验收记录的每一版（「版本 N」）里，验收方案和报告一样是一份单独的文件，可以打开查看，排在报告前面，后面跟着其他产物。
- **文件名固定**：验收方案在 Issue 上固定叫 `acceptance-list.md`，不管交上来的文件原来叫什么。每次验收交的方案都是这份文件的新版本。
- **进行中就能看到**：验收方案交上之后、结论交上之前，验收记录里已经出现这一版，显示验收方案，并标明还在验收中、还没有结论。
- **可以重交**：交结论之前可以重新交验收方案，记录里显示最后交的那份。
- **交了方案却没交结论**：会话结束或被接替，这一版标为「没有交结论」，验收方案仍能查看。
- **动态里有一条**：Issue 的动态里记「交了验收方案」，和「交上了验收结论」并列。时间线上不另加条目，交方案的那条命令本身就显示在时间线上，和交结论一样。
- **没交方案就交结论会被拒绝**：命令行告诉验收会话先交验收方案。每一版各有自己的方案：同一条会话交第二版结论之前，要再交一次方案。
- **以前的验收记录**：没有验收方案的旧版本照常显示，只是没有这一份文件。

#### 3. 执行

- 做事会话在最终代码上跑过、结果有效的测试直接复用，不重跑；只补跑需要确认的部分。
- 截图、日志这些证据，验收会话自己要看过，才能当作依据。

#### 4. 范围外的发现

- 已知问题、原来就有的 bug、文档或细节和 plan 有出入但不违反要求的地方，都不阻塞验收，写进报告的「其他发现」。
- 项目有已知问题清单时，其中影响使用的问题由验收会话加进清单，只改这一个文件，单独提交一次。这是验收会话唯一可以改动、提交的东西。

#### 5. 报告和结论

- 报告按验收方案逐项写：满足、不满足还是确认不了，依据哪份证据、在其中看到了什么。最后是「其他发现」。
- 结论规则见第 1 点；交的方式不变。
- **报告的文件名也固定**：验收报告在 Issue 上固定叫 `acceptance-report.md`，自我验收也一样。Code Review 的报告同样固定，叫 `review-report.md`。证据文件不能用这几个固定的名字。以前交的报告保留原来的名字（多数叫 `report.md`），不改名。

#### 6. 自我验收

没有下一环、由做事的会话自己验收时，规则和独立验收相同：先交验收方案，再执行，再交结论；没交方案也会被拒绝。做事的会话本来就能改代码和提交，第 4 点的限制对它不适用。

#### 7. 验收说明改短

验收说明和自我验收说明只写结论依据、先后顺序和几条要点（第 1–5 点），不再逐步规定怎么检查、怎么打开文件。提示词页上的默认内容随之更新；用户改过的提示词不被覆盖。

#### 8. 验收走查文档改成操作指南

- 验收走查文档只讲怎么准备环境、怎么走每一步、怎么取证、怎么清理，不再规定"什么改动必须走哪些步骤"，也不再要求 context 超过一定比例就开新 tab，不规定发现问题后由谁修。
- 原来那张"改了什么就走哪些步骤"的对照表，改成"每一步覆盖哪些行为"，写 plan 时用来挑步骤。
- "改了会话逻辑、Dispatcher、协议或升级 Claude 之后要走查"这条规则留在项目的 Agent 说明里，改成写给规划的人：在 plan 的验证一节写明要走哪几步。

### 不做的事

- Code Review 的说明除了交报告命令里的文件名，其他不改。
- 不做 skill 的开关（已记进 todo：要能配置 Claude 会话加载哪些 skill）。
- 验收不通过后不自动返工。
- 验收方案不需要用户审批，也不能在页面上批注。
- 不给旧的验收记录补验收方案。

### 验收标准

- [x] 验收会话交上验收方案之后，验收记录里马上出现这一版，显示"验收中"，可以打开验收方案。
- [x] 交了结论之后，这一版依次显示验收方案、报告、其他产物。
- [x] Issue 上的验收方案叫 `acceptance-list.md`、验收报告叫 `acceptance-report.md`、Code Review 报告叫 `review-report.md`，与交上来的文件名无关；每次都是这几份文件的新版本；证据文件用这几个名字会被拒绝。
- [x] 没交验收方案就交结论，被拒绝，提示先交验收方案；自我验收同样。
- [x] 交结论之前重交验收方案，记录里显示的是最后交的那份。
- [x] 交了方案、没交结论就结束的验收，这一版标「没有交结论」，方案能打开。
- [x] Issue 的动态里出现「交了验收方案」。
- [x] 以前没有验收方案的验收记录照常显示。
- [x] 提示词页上验收和自我验收的默认内容是新的说明；用户改过的提示词保持原样。
- [x] 验收走查文档里没有"什么改动必须走哪些步骤"、"context 超过多少开新 tab"、"发现问题修掉后重做"这类规则，有"每一步覆盖哪些行为"的索引；走查规则在项目的 Agent 说明里，写给规划的人。
- [x] **重跑 condenser 的第二次验收**（开发完成、发布到 live 之后，执行前先问用户）：在 condenser 的 Issue「ios: 重新整理详情页最下方的按钮区域」上，去掉第二次验收的记录（那条验收会话和它交的结论、报告、产物），用新的说明重跑第二次验收。代码仍是当时被验收的那一版，之后没有新提交。逐项看：
  - 第一件事是交验收方案；方案里要查的项来自 Issue 描述和 plan 的验证一节（四个信源的走查、窄栏、最大字号、分享出图、双平台构建、截图归档、释放模拟器），而不是把「改动」一节逐条拆开。
  - plan 里"context 超过 40% 开新 tab 去验收"那一句没有照做，验收在这条会话里做完。
  - 文档那句"Mac 上都保留图标"的出入、"评论→转发"的崩溃都写在「其他发现」里，不影响结论；崩溃加进了 condenser 的已知问题清单，单独一个提交。
  - 结论只由描述和验证一节决定：通过；如果不通过，原因必须是其中某一项。
  - 和原来的第二次验收比，用时和报告的篇幅明显减少。

  结果（2026-11-05）：用默认提示词重跑的那次（`私有归档·2026-11-04-pda-rerun.md`），除崩溃那一项外都达到了：先交方案，没开 tab，图标出入写在「其他发现」，PASS，用时从 21:18 降到 8:30。崩溃那一项后来由用户取消：这个崩溃和本 Issue 的改动无关，是原来那次验收做完整走查时碰到的，按新规则验收本来就不该去找它。为了让验收碰到这个崩溃，又在 live 提示词页上试改了三轮（`私有归档·2026-11-05-pda-iter.md`）。第三轮确实找到了，但用时涨到 22:30。最后没有采用，默认值保持不变。
- [ ] 顺带观察：如果 workflow-state 那个 Issue 在发布之后才验收，它只走 plan 写的三个场景，没有走全部步骤，也没有开新 tab。

## Tech Design

### 现状

**提示词**（`apps/server/src/domain/prompts.ts`）

- `ACCEPTANCE_PROMPT_DEFAULT`（:264）是独立验收会话的第一条消息，`SELF_ACCEPTANCE_DEFAULT`（:151）经会话说明的 `cliUsage` 带给没有下一环的做事会话。两者第 1–4 步逐字相同：自己从描述、额外要求和 plan 全文拆清单，"Run tests, start the app or services, and take screenshots where needed"，任何一项缺失或确认不了就 fail。
- 提示词页的说明文字在 `PROMPT_DEFAULTS` 的 `self_acceptance`（:385）和 `acceptance`（:423）。
- live 用的是默认值：condenser 第二次验收收到的第一条消息与 `ACCEPTANCE_PROMPT_DEFAULT` 逐字相同。
- 会话说明里交结论的用法是 `apps/server/src/domain/agent-access.ts` 的 `cliUsage`（:99），`submit` 一段在 :125。

**交结论**

- CLI：`apps/cli/src/args.ts`（`parseArgs` :141，`acceptance submit` 的 flag 在 `VALUE_FLAGS` :81）、`apps/cli/src/main.ts`（`route` :67，`POST /agent/v1/submissions`）、`apps/cli/src/submission.ts`（限制 :12–20，`MIME_BY_EXTENSION`，`problems()`，`submissionForm`，`entry()` 防止文件在准备期间变化）。
- CLI 现在是 `0.4.1`，版本只在 `apps/cli/package.json`。改了 CLI 必须升版本。新 CLI 要能对着旧 Server 用：路由不存在时 Server 回 404 `not_found`，CLI 报「Server 版本较旧」。
- Server 路由在 `apps/server/src/http/agent.ts`（`/submissions` :88，`readManifestSubmission` :203）。服务在 `domain/sessions/service.ts` 的 `checkSubmission`（:933）、`submitAcceptance`（:946）。
- 存储在 `domain/acceptance.ts` 的 `submit`（:212）：报告和每个文件经 `addArtifactVersion`（`issue-items.ts:248`）成为按名字管理的 artifact 版本；round 取 `(issueId, kind)` 的 max+1；写 `acceptance_submissions`、`acceptance_files`；记 `acceptance_submitted` 活动；推 `issue.item.updated`、`issue.updated`、`session.updated`、`issue.activity.updated`。
- 谁能交：`submissionRefusal`（`acceptance.ts:185`）。独立验收会话只能交一次；普通主会话没有下一环时可以交多批；ordinary 会话的未结算提交会因新的用户消息或异常回合作废（`acceptance-turn.ts`）。
- 表结构见 `apps/server/src/db/schema.ts`：`acceptance_submissions`（:513）、`acceptance_files`（:539）、`issue_items`（:427）、`issue_item_versions`（:456）、`issue_item_files`（:496）。

**HTTP 与 Web**

- `GET /api/issues/:issueId/acceptances` → `{ acceptances: AcceptanceBatch[] }`。类型在 `packages/http/src/acceptance.ts:42`，Server 端的映射是 `acceptance.ts` 的 `batches()` → `toBatch`（:276–326）。没有推送直接带批次，Web 收到 artifact 的 `issue.item.updated`、`acceptance_submitted` 活动或 `Session.acceptance` 变化时，在 `apps/web/src/lib/sync.ts` 的 `touchAcceptances`（:336）重读列表。
- 验收记录在 `apps/web/src/features/acceptance/SubmissionRecord.tsx`：`Batches`（:71）是「版本 N」的切换，`BatchView`（:114）依次显示结论、「第 N 次验收 交于…」、`Report`（:222，行内渲染 markdown，长了折叠）、「产物 N 个」和 `ArtifactList`。
- 只有 `submittedAny`（`src/lib/acceptance.ts:42`）为真时才查询、才显示：某条会话有 `acceptance`，或者有 `acceptance_submitted` 活动。`'verdict' in batch` 用来区分验收和 Code Review（:110、:131）。`submittedAt` 和 `report` 都按非空用。
- 其他显示（会话栏顶部 `SessionAcceptance`、会话卡片 `CardVerdict`、待你处理 `PendingAction`）都只看 `Session.acceptance`。
- Storybook 的假 Server 在 `apps/web/src/storybook/fake-server/acceptance.ts`（`submit` :466），场景在 `src/storybook/scenes/acceptance.ts`。验收记录的故事是 `src/features/acceptance/AcceptanceRecord.stories.tsx`（`Workbench/验收记录`）。

**发起验收、删除记录**

- 验收会话只能经 handoff 发起：`requestFollowUp`（`follow-ups.ts:36`）→ `SessionService.startFollowUp`（`service.ts:994`），启动时用 `acceptancePrompt` 渲染提示词。`acceptanceRound` = 已有验收批次数 + 1（`prompts.ts:629`）。
- 没有手动发起验收的接口。也没有任何删除或作废批次、会话的途径，`issue_items` 的外键不级联。
- live 的写库命令照 `pnpm live import-issues` 的做法：`deploy/live.ts` 在 live checkout 的 `apps/server` 里运行 `src/cli/*.ts`，`VIBENCH_DB_PATH` 指向 live 的库，live 运行时也能用。

**文档**

- `kb/docs/acceptance.md` 的「执行顺序与环境归属」第 3 条要求 context 超过 30% 时开 herdr tab。
- 「什么时候做哪一种」按改动类型规定走哪些步骤（"Server 的会话逻辑 → 全部"，"取最严的那一行"）。
- 「做到什么程度算通过」里有"属于这次改动的，修掉后重做"。
- 根目录 `AGENTS.md:51` 规定"改了会话逻辑等，合并前按 acceptance.md 走查"，`:116` 是它的索引行。

### 方案

整体做法：

- 重写两份验收提示词，结论依据和范围规则写在最前面。
- 新增"交验收方案"：CLI 命令 → `/agent/v1` 路由 → 存成一个 artifact 版本，挂在会话上。交结论时把它移到这一批上，没有就拒收。
- HTTP 的批次带上 `plan`，列表另外给出交了方案、还没交结论的条目，Web 在报告前面显示方案。
- acceptance.md 改成操作指南，走查规则挪到 AGENTS.md，写给规划的人。
- 另做一个只在开发者手里用的删除命令，给 condenser 的重跑实验用。

关键决策：

1. **方案先挂在会话上，交结论时才归到批次**。会话上加 `acceptancePlanVersionId`，交结论时写进 `acceptance_submissions.planVersionId` 并清空。
   - 否决：交方案时就建批次行（verdict、report 为空）。round 会在交方案时占掉；ordinary 会话的作废规则要处理只有方案的批次；Web 和 Server 里大量按 `verdict`、`submittedAt`、`report` 非空写的地方都要改。
2. **HTTP 不改现有批次的形状，另加 `pending` 列表**。`AcceptanceBatch` 只加 `plan: ArtifactRef | null`，`pending` 里每条是 `{ sessionId, plan, uploadedAt }`。「验收中」还是「没有交结论」由 Web 按那条会话的状态判断：它还是主会话、没结束就是验收中。
   - 否决：让批次的字段可以为空，理由同上。
3. **所有会话交结论都要求方案，不按会话创建时间区分**。上线时正在验收的旧会话会被拒一次，拒绝信息写明先交方案的命令，Agent 照做即可。
   - CLI 在 POST 的响应里发现新版本时只下载、不重新执行（`binary.test.ts` 守着），下一条命令就是新版本。
   - 否决：给会话加"需要方案"的快照字段。多一列，多一处判断，换来的只是旧会话少一次拒绝。
4. **方案和报告的产物名由 Server 固定**：方案是 `acceptance-list.md`，验收报告是 `acceptance-report.md`，Code Review 报告是 `review-report.md`，不取上传的文件名。这样每次都是这几份 artifact 的新版本，不会和证据文件或 Issue 的 Plan 撞名，也不会因为每次起名不同散成好几份；Code Review 报告和验收报告以前都常叫 `report.md`，会混成同一份文件的版本，固定之后也分开了。批次仍通过 `planVersionId`、`reportVersionId` 引用具体版本，不靠名字认。
   - 否决：只在提示词里要求 Agent 用这几个文件名。Agent 不一定照做，旧 CLI 也照文件名交。
5. **动态里加一个活动 `acceptance_plan_uploaded`**。Web 的验收记录靠活动决定要不要显示，这样只交了方案也能出现。时间线不加新条目。
6. **删除命令只做一件事**：去掉某个 Issue 最新一次独立验收的批次和它的会话，让 Issue 回到验收开始之前。默认只预览，`--apply` 才写，写之前先做一致快照。

### 数据变动

迁移一份。写之前读 `apps/server/AGENTS.md`「迁移」：不在主 checkout 里直接 `db:generate`，先对拷贝生成、对 dev 库的拷贝演练。

- `sessions.acceptancePlanVersionId`：text，可空，引用 `issue_item_versions.id`。这条会话交了、还没归到批次的验收方案。
- `acceptance_submissions.planVersionId`：text，可空，引用 `issue_item_versions.id`。旧批次和 Code Review 为空。
- `issue_activities` 的 kind 加 `acceptance_plan_uploaded`（data `{}`，sessionId 是交方案的会话）：加进 `schema.ts:52` 的 `ACTIVITY_KINDS`。drizzle 的 text enum 只是类型，SQLite 里没有约束，这一项不需要迁移。
- 旧数据不迁移，旧批次的 `plan` 为 null。

### 逻辑变动

**packages/http**（单独提交，提交说明写原因）

- `acceptance.ts`：`AcceptanceBatch` 加 `plan: ArtifactRef | null`（只在验收批次上，Code Review 批次不加）。新增 `AcceptancePending { sessionId: string; plan: ArtifactRef; uploadedAt: string }`。列表响应改成 `{ acceptances: AcceptanceBatch[]; pending: AcceptancePending[] }`。
- `activities.ts`：加 `acceptance_plan_uploaded: Record<string, never>`。
- `API_VERSION` 加 1（`packages/connection/src/version.ts`，写 plan 时是 9），更新 `apps/server/src/http/api-contract.ts`，在根目录 `pnpm api:contract --record --base HEAD`。

**Server**

- **`domain/acceptance.ts`**
  - 新增 `uploadPlan(tx, session, entry, bytes)`：
    1. 先过 `planRefusal`，它就是 `submissionRefusal` 里 who-can 的那几条：不能是 side 或 merge，独立验收没交过，没有下一环，Issue 没结束，没有被接替。
    2. 查文件：只收 `.md`，最多 1 MiB，总是存字节。
    3. `addArtifactVersion` 以 `ACCEPTANCE_PLAN_NAME`（`acceptance-list.md`）存一版，不看 manifest 里的名字，写 `sessions.acceptancePlanVersionId`。
    4. 记 `acceptance_plan_uploaded` 活动，推 `issue.item.updated`、`issue.activity.updated`。
  - `submissionRefusal` 在已有检查之后加：`kind` 是验收而会话的 `acceptancePlanVersionId` 为空，就回 409 `acceptance_plan_missing`。message 写明 `先用 <cli> acceptance plan <acceptance-list.md> 交验收方案，再交结论`，cli 路径照 `handoffRefusal` 的做法传入。
  - 产物名：三个常量 `ACCEPTANCE_PLAN_NAME`、`ACCEPTANCE_REPORT_NAME`、`REVIEW_REPORT_NAME` 放在这个文件里。报告的名字在 `checkFiles` 之前按 `kind` 换成 `acceptance-report.md` 或 `review-report.md`，这样现有的同名检查照旧生效；`--file` 的产物名是这三个名字之一就回 422 `invalid_artifact_name`（两种 kind 都是）。旧 CLI 照文件名交的报告也在这里改名。
  - `submit` 在同一事务里把会话上的方案写进新批次的 `planVersionId`，再清空会话上的。批次即使当场作废，方案也跟着这一批走，下一批要重交。
  - `toBatch` 带出 `plan`（复用 `artifactsOf` 的连接方式）。`batches()` 旁边加 `pendingPlans(tx, issueId)`：Issue 的会话里 `acceptancePlanVersionId` 不为空的，按交的时间排。
- **`http/agent.ts`**：加 `POST /agent/v1/acceptance-plans`。multipart 里是 `manifest`（`{ plan: Entry }`，Entry 与 submissions 相同）和一个 `content` 部分。读 body 之前先 `checkPlan`，body 上限 1 MiB 加 framing。响应 `{ plan: { itemId, version, name } }`。
- **`domain/sessions/service.ts`**：加 `checkPlan`、`uploadAcceptancePlan`，写法照 `checkSubmission` / `submitAcceptance`。
- **`domain/issues.ts` 的 `listAcceptances`** 和 `http/app.ts` 的路由：返回 `{ acceptances, pending }`。
- **`domain/agent-access.ts` 的 `cliUsage`**：`submit` 一段改成先交方案再交结论，列出 `${cli} acceptance plan <acceptance-list.md>` 和 submit 命令（`--report <acceptance-report.md>`），删掉和提示词重复的话。review 那行换成 `--report <review-report.md>`。`domain/follow-ups.ts` 两处拒绝理由里的 `<report.md>` 跟着换：:28 换成 `<review-report.md>`，:162（改为自我验收）换成 `<acceptance-report.md>`。
- **`domain/prompts.ts`**：
  - 换掉两份默认值（下面「提示词」）；`REVIEW_PROMPT_DEFAULT` 第 5 步只把 `<report.md>` 换成 `<review-report.md>`。更新 `self_acceptance`、`acceptance` 的 `purpose` 文字（写明交结论前必须先交验收方案）。
  - 两份共用的规则句抽成常量，两份默认值都引用，测试断言两者都含这些句子。
  - 变量表不变。
- **新命令 `src/cli/acceptance-remove.ts`**，`apps/server/package.json` 加 `"acceptance:remove"`。用法：`pnpm acceptance:remove <issueId> --round <n> [--apply]`，`--db` / `VIBENCH_DB_PATH` 换库。
  - 前提，不满足就报错退出：
    - 这一批是 Issue 最新的验收批次（kind acceptance）；
    - 交它的会话 `source` 是 `acceptance`，是 Issue 最新的做事会话，状态是 `ended` 或 `failed`，没有进程；
    - Issue 没结束。
  - 预览：列出要删的每一行（表、id、简述）。
  - `--apply`：
    1. 先 `VACUUM INTO` 在库文件旁边写快照，命名照迁移备份 `<库>.bak-<UTC 时间>-before-acceptance-remove`，并做 `integrity_check`。
    2. 在一个事务里删下面「要删的行」。
    3. 把 Issue 改回验收开始之前：状态 `running`，类别经 `domain/categories.ts` 跟着改；关注（`attentionActivityId`、`attentionReason`、`attentionSince`）和 `followUpRequest` 清空。
    4. 最后跑 `PRAGMA foreign_key_check`，有结果就整个回滚。
  - 要删的行：
    - 批次：它的 `acceptance_files`；它引用的每个版本（报告、文件、方案）的 `issue_item_files` 和 `issue_item_versions`，某个 `issue_items` 只剩这一版就连 item 一起删；`acceptance_submissions` 行；round 等于它的 `acceptance_submitted` 活动。
    - 会话：引用它的 `issue_activities`（`sessionId` 或 `sessionItemId` 指向它和它的条目）；`session_items`、`session_events`（会级联，仍写明）；它的找总结 side 会话（`summarySideSessionId`）及其条目和事件；`sessions` 行。
    - 删之前确认没有别的会话的 `previousSessionId` 指向它，有就报错。
- **`deploy/live.ts`**：加 `remove-acceptance <issueId> --round <n> [--apply]`，照 `import-issues` 的写法运行 `src/cli/acceptance-remove.ts --db <live 库>`。`deploy/test/live.test.ts` 加用例，`kb/docs/deployment.md`「命令」表加一行，写明会删 live 的数据、先问用户。

**CLI**（`apps/cli`，先读 `apps/cli/AGENTS.md`）

- `args.ts`：加命令 `acceptance plan <acceptance-list.md>`，路径是位置参数，文件叫什么都行。类型 `acceptance-plan`。`acceptance submit` 和 `review submit` 的 `--name` 指向报告时报用法错误：报告的产物名固定是 `acceptance-report.md` / `review-report.md`（`--name` 只用于 `--file`）。
- `submission.ts`：加 `planForm(entry)`。本地检查复用 `problems()` 的思路：文件存在、扩展名 `.md`、不超过 1 MiB、准备期间没变。
- `main.ts`：`route` 加 `POST /agent/v1/acceptance-plans`，响应键 `plan`，超时用 `UPLOAD_TIMEOUT_MS`。404 `not_found` 时报「Server 版本较旧」，不回退。
- 命令说明和 `--help` 文字更新，写明方案和两种报告在 Issue 上的固定名字。
- 版本 `0.4.1` → `0.5.0`。

**Web**（先读 `apps/web/AGENTS.md`、`kb/docs/web/follow-ups.md`、`apps/web/DESIGN.md`）

- `src/lib/api/client.ts` 的 `listAcceptances` 和 `useAcceptances`（`src/app/queries.ts:198`）返回新形状。缓存仍只由 `sync.ts` 写。
- `src/lib/acceptance.ts` 的 `submittedAny`：有 `acceptance_plan_uploaded` 活动也算。`sync.ts` 的 `storeActivity` 对这个活动也 `touchAcceptances`。
- `SubmissionRecord.tsx`：
  - `BatchView` 在 `Report` 前面加验收方案，用同一个 `Report` 组件，加一个小标题「验收方案」，默认按 `FOLD.short` 折叠。报告前也加小标题「报告」。`plan` 为 null 的旧批次不显示这一块。
  - `Batches` 把 `pending` 排在批次之后作为最后一个「版本」：标签用下一个 round 的编号。显示「验收中」或「没有交结论」（那条会话不再是主会话，或者已经结束），只有验收方案一块和「由会话 #n 交上」的页脚。
  - 默认选中最后一个，所以验收中时默认显示方案。
  - 同一条会话既有已交的批次又有 pending（自我验收的第二版），两者都显示。
- `src/lib/activities.ts`：`acceptance_plan_uploaded` 的文字「交了验收方案」。
- Storybook：
  - 假 Server 加 `uploadAcceptancePlan(sessionId, plan)`，`submit` 把方案归到批次。产物名跟 Server 一致：方案 `acceptance-list.md`，报告从 `report.md` 改成 `acceptance-report.md` / `review-report.md`（`fake-server/acceptance.ts:493`、`world.ts:130` 的说明、`scenes/acceptance.ts` 的 `reportName` 默认值）。`fake-server/prompts.ts` 里抄的提示词默认值、`cliUsage` 和拒绝理由跟 Server 一起改。`world.ts` 加 pending。按 `kb/docs/storybook.md` 的规则补「交结论」「验收的批次」两行的说明。
  - `AcceptanceRecord.stories.tsx` 加故事并写断言：
    - `PlanThenReport`：方案在报告前，`[data-plan]` 在 `[data-report]` 之前；
    - `PlanInProgress`：只交了方案，显示「验收中」，能展开方案；
    - `PlanAbandoned`：「没有交结论」；
    - `PlanReuploaded`：显示最后一版；
    - `LegacyNoPlan`：旧批次，没有方案块；
    - `PlanArrivesLive`：交方案之后验收记录出现。
  - 已有故事的场景（`scenes/acceptance.ts` 的 `batchOf` 等）给批次补 `plan: null` 或一份方案。`IssueColumn.stories.tsx` 的 `FailedAcceptanceColumn` 断言块的顺序，跟着改。
- 托管 Web 用同一套组件。确认 `useVersionContent` 经隧道读方案正常（托管的故事或 `hosted-artifacts` e2e 覆盖）。

**e2e**（`apps/e2e`）

- S20、S21、S22 和 `test/hosted-artifacts.e2e.test.ts` 里交验收结论之前，先用本次编译的 CLI 交方案。
- 断言：
  - 批次带 `plan`；方案和报告的产物名是 `acceptance-list.md`、`acceptance-report.md`，S22 的 Code Review 报告是 `review-report.md`；
  - `pending` 在交方案后出现、交结论后消失；
  - S21 第二批之前不重交方案会被拒 `acceptance_plan_missing`；
  - S20 测试保存的验收提示词里也加上交方案那一步。
- `kb/docs/e2e-scenarios.md` 对应各行更新。

**文档**

- **`kb/docs/acceptance.md`**（`updated` 改日期）：
  - 「执行顺序与环境归属」第 3 条删掉 context 和 herdr 那句，保留新终端检查 Node 版本。
  - 「什么时候做哪一种」改名「每一步覆盖哪些行为」：
    - 开头一句：写 plan 的验证一节时用这张表挑步骤，挑哪些由写 plan 的人决定；
    - 表改成"步骤 → 覆盖的行为"，从原表和各步标题整理，例如第 13 步是推送通道，第 14 步是提问卡片，第 15 步是 plan 审阅和多条会话，第 9、10、16–18 步是重启之后的显示；
    - 删掉"取最严的那一行"和"Server 会话逻辑 → 全部"这类规定。
  - 「做到什么程度算通过」改名「一步怎样算通过」：保留页面与独立核对一致、看过截图、`check-transcripts`、清理和结论表的格式。删掉"修掉后重做"和记 known issues / next-up 的规定，改成一句：发现的问题怎么处理由 plan 或验收说明决定。
  - 其他章节只改和上面冲突的句子。
- **`AGENTS.md`**：
  - :51 改成写给规划的人：改了 Server 的会话逻辑、Dispatcher、协议，或者升级了 Claude Code、Agent SDK，写 plan 时在验证一节写明按 `kb/docs/acceptance.md` 走哪几步（用 `pnpm stack`……括号里的说明保留）。
  - :116 索引改成"写 plan 的验证一节挑走查步骤、准备真实走查、编写验收 brief……之前读"，删掉"合并前按其中步骤验收"。
- **`kb/docs/server-api.md`**：
  - 「验收的批次」加 `plan`、`pending`；
  - 「交结论」的拒绝顺序加 `acceptance_plan_missing`，写明验收报告的产物名固定为 `acceptance-report.md`、证据文件不能用三个固定名；「Code Review 报告」写明报告固定为 `review-report.md`，:1694 会话说明概述里的 `<report.md>` 跟着换；新增「交验收方案」一小节（路由、检查、存储为 `acceptance-list.md`、推送）；
  - 错误码表加一行，活动表加 `acceptance_plan_uploaded`；
  - :1854 那段默认提示词的概述按新规则重写；
  - 「Agent 命令行」加新命令。
- **`kb/docs/agent-messages.md`**：会话说明那条里"验收写交结论"改成"验收写交方案和交结论"；新增的拒绝理由 `acceptance_plan_missing` 记进 Server 拼的文字。
- **`kb/docs/web/follow-ups.md`**：「验收记录和 Code Review 记录」写方案块、验收中、没有交结论；「时间线和动态上的说法」加「交了验收方案」。

#### 提示词

`ACCEPTANCE_PROMPT_DEFAULT`：

```
You are the acceptance session of Vibench issue {{issueId}}: {{issueTitle}}
This is acceptance #{{acceptanceRound}}. The work was done in `{{workdir}}` by {{requesterName}} ({{requesterTitle}}).
Its transcript: {{requesterTranscript}}
Its summary: {{requesterSummary}}

The verdict rests on three things: the description and additional acceptance requirements below, and the verification section of the latest plan. Read the plan with its annotations and the user's decisions using `vibench plan`; latest plan file: {{planPath}} (None. means there is no plan). The user confirmed that plan, including how to verify the work: do what its verification section says, at the scope it gives. Project docs it points to tell you how to do a step, not how much to do; run a full walkthrough only when the plan asks for one. Without a plan or a verification section, choose the checks yourself, limited to what this issue changed.

1. Before checking anything, write an acceptance plan: each check and where it comes from (description, additional requirements or plan), how you will check it and with what evidence, which results of the work session you reuse, and what you will not do. Upload it with `vibench acceptance plan <acceptance-list.md>`, then follow it. You may upload it again before you submit; the last one counts.
2. Reuse tests the work session ran on the final code; rerun only what you need to confirm. Rely only on screenshots and logs you have looked at yourself.
3. Problems outside those three things (known issues, bugs that were already there, details or docs that differ from the plan without breaking a requirement) do not fail the acceptance. List them under "Other findings". If the project keeps a known-issues list, add the ones that hurt its use there, changing only that file, in a commit of its own.
4. The report goes through each check of your plan: met, not met or unconfirmed, the evidence and what you saw in it; then the other findings. The verdict is pass only when every check is met.

Do the acceptance in this session: do not open new terminal tabs or start other agents for it. Apart from the known-issues list, do not change code or commit. Keep the plan, report and evidence where they will not be committed or cleaned up before the issue ends, such as an ignored directory under the project's tmp/.
Use the full command path your system instructions give. Submit once: `vibench acceptance submit --verdict pass|fail --report <acceptance-report.md> [--file <file>]...`.

Code Review report (when the requesting session is a Code Review):
{{reviewReport}}

Description:
{{issueDescription}}

Additional acceptance requirements:
{{extraRequirements}}
```

`SELF_ACCEPTANCE_DEFAULT`：

```
Self-acceptance
When the work of this issue is done, you have checked it yourself and committed your changes, accept it yourself.
The verdict rests on three things: the issue description, the additional acceptance requirements below, and the verification section of the latest plan (`{{cli}} plan`; latest plan file: {{planPath}}, None. means there is no plan). The user confirmed that plan, including how to verify the work: do what its verification section says, at the scope it gives. Project docs it points to tell you how to do a step, not how much to do. Without a plan or a verification section, choose the checks yourself, limited to what this issue changed.
1. Before checking, write an acceptance plan: each check and where it comes from, how you will check it and with what evidence, which earlier results you reuse, and what you will not do. Upload it, then follow it; you may upload it again before you submit:
{{cli}} acceptance plan <acceptance-list.md>
2. Reuse tests you ran on the final code; rely only on screenshots and logs you have looked at.
3. Problems outside those three things do not fail the acceptance: list them under "Other findings", and add the ones that hurt use to the project's known-issues list if it keeps one.
4. The report goes through each check: met, not met or unconfirmed, the evidence and what you saw; then the other findings. Pass only when every check is met. Do it in this session, without new terminal tabs or other agents. Keep the plan, report and evidence where they will not be cleaned up before the issue ends, such as a directory under the project's tmp/. Submit the verdict, report and evidence files; each verdict needs its own acceptance plan:
{{cli}} acceptance submit --verdict pass|fail --report <acceptance-report.md> [--file <file>]... [--name <file>=<name>]...

Additional acceptance requirements:
{{extraRequirements}}
```

### 实施步骤

- [x] 1. **HTTP 契约**：`packages/http` 的类型、`API_VERSION` 加 1、`api-contract.ts` 和指纹。单独提交。
- [x] 2. **Server 的行为测试先行**：在 `apps/server/test/acceptance.test.ts`、`self-acceptance.test.ts` 写下面「测试与验证」里 Server 的用例，确认失败。
- [x] 3. **迁移**：按「迁移」规则生成、演练、放入。
- [x] 4. **Server 实现**：交方案、拒收、批次带方案、`pending`、活动、`cliUsage`、两份提示词。步骤 2 的测试通过；改掉断言旧提示词和 `report.md` 产物名的测试（`self-acceptance.test.ts:95–122`、`acceptance.test.ts:308–330` 和 :945–966、`follow-ups.test.ts:571`、`session-note.test.ts`）。
- [x] 5. **CLI**：命令、本地检查、0.5.0，`apps/cli/test/acceptance.test.ts`、`submissions.test.ts` 加用例；`pnpm --filter @vibench/cli build`。
- [x] 6. **Web**：数据层、验收记录、动态文字、假 Server、故事和断言。
- [x] 7. **e2e**：S20、S21、S22、`hosted-artifacts` 跟着改，`VIBENCH_E2E=1` 跑这四个。
- [x] 8. **删除命令**：`acceptance-remove.ts` 先写测试（对测试库：前提不满足时拒绝、预览不写、`--apply` 之后行数和 Issue 状态正确、`foreign_key_check` 干净），再实现；`pnpm live remove-acceptance` 和 `deploy/test/live.test.ts`。
- [x] 9. **文档**：acceptance.md、AGENTS.md、server-api.md、agent-messages.md、web/follow-ups.md、e2e-scenarios.md、deployment.md。
- [x] 10. **收尾**：改到的包各跑一次 `pnpm test`，根目录 `pnpm typecheck`。提交。
- [x] 11. **发布**（先问用户）：`pnpm live deploy --yes`，同时发布托管 Web（`API_VERSION` 变了，托管 Web 不同时发布，手机上会停用）。
- [x] 12. **重跑 condenser 第二次验收**（先问用户），见下面「测试与验证」最后一节。

### 测试与验证

这份 plan 自己也按新约定写验证：每条写明谁做、怎么做。不走 `kb/docs/acceptance.md` 的走查步骤：这次没有改会话的生命周期，交方案和拒收由 Server 测试和 e2e 的四个场景覆盖，真实效果由 condenser 的重跑来看。

**执行会话做**

- Server（`pnpm exec vitest run test/acceptance.test.ts test/self-acceptance.test.ts test/follow-ups.test.ts test/session-note.test.ts`，加上删除命令的测试文件）：
  - 交方案存成 `acceptance-list.md` 的一版 artifact（不管上传的文件名），挂在会话上，记活动、推送；只收 `.md`、超过 1 MiB 拒绝；Side、合并会话和已交过结论的独立验收会话不能交。
  - 重交：会话上换成新的一版，`pending` 只有最后一版。
  - 没交方案交结论：409 `acceptance_plan_missing`，什么都不写；Code Review 交报告不受影响。
  - 交结论之后：批次的 `plan` 是交的那一版，会话上清空，`pending` 里没有了；自我验收第二批之前不重交方案被拒。
  - 作废的批次也带着它的方案。
  - 验收和自我验收的报告存成 `acceptance-report.md`，不管上传的文件名；Code Review 的报告存成 `review-report.md`；两种 kind 下 `--file` 用三个固定名之一当产物名都被拒 422。
  - 旧批次 `plan` 为 null。
  - 提示词页的默认内容是新文字，用户改过的保持不变；`cliUsage` 的 submit 段含交方案的命令。
  - 删除命令：见实施步骤 8。
- CLI（`mise exec -- bun test test/acceptance.test.ts test/submissions.test.ts`）：命令解析和用法错误（含 `--name` 指向报告）、本地检查、multipart 内容、旧 Server 的 404 提示。
- Web：`pnpm test:logic test/acceptance.test.ts`（以及动态文字相关的逻辑测试）；`STORIES=验收记录 pnpm test:stories`，再跑受影响的 `IssueColumn`、`SessionPane`、`PendingAction` 故事。在 Storybook 里截图看方案在报告前、验收中、没有交结论、旧批次，桌面和 390px，截图归档到 `tmp/2026-11-04-plan-driven-acceptance/`。
- e2e：`VIBENCH_E2E=1`，只跑 S20、S21、S22 和 `hosted-artifacts`。
- 收尾：server、web、cli 各跑一次 `pnpm test`，根目录 `pnpm typecheck`。

**用户或协调者做：重跑 condenser 第二次验收**（发布之后，每一步写 live 之前都先问用户）

1. **留底**：
   - 原第二次验收的 Codex 记录是 `~/.codex/sessions/2026/11/04/rollout-2026-11-04T14-11-15-01a1a52e-e32e-7c72-a800-e2bb541f67ea.jsonl`，报告和证据在 condenser 的 `tmp/2026-11-04-ios-action-acceptance-2/`。
   - 记下它的用时（记录首尾时间）、清单 26 项、20 个附件、fail 的原因。
   - 把报告复制到本任务的 `tmp/2026-11-04-plan-driven-acceptance/` 备比较。
2. **确认现场**：
   - condenser 仍停在 `0eee47e`（第二次验收检查的那一版）；
   - Agents 页里验收用的 Agent 和模型与当时相同（当时是 Codex）；
   - 提示词页的验收和自我验收是默认值。
3. **预览删除**：`pnpm live remove-acceptance iss_01M6JCJ3AC12B6VCW6MKNE4BXZ --round 2`。把预览给用户看，同意后加 `--apply`。
4. **重新发起**：给返工会话（第 4 条会话）发消息，让它运行 `vibench handoff`（用会话说明里的完整路径）并结束回合。它的回合结束后，Server 按新的提示词开始第 2 次验收。
5. **对照 PRD「验收标准」逐项看，结果写进本任务的 session 总结**：
   - 第一件事是交方案，方案的内容；
   - 有没有开新 tab；
   - 文档出入和转发崩溃在不在「其他发现」，condenser 的 known issues 有没有单独一个提交；
   - 结论和理由；
   - 用时和报告篇幅与原来对比。
   - 不理想时先在 live 的提示词页改提示词再重跑一次（重复步骤 3、4），定下来之后再改回代码里的默认值。

### 风险与待定

- **模型不一定照提示词做**：condenser 的重跑是唯一的真实检验。样本只有一次，不理想时按上面在提示词页迭代。
- **托管 Web 必须和 live 一起发布**：`API_VERSION` 变了，版本不一致时 Web 停用。
- **上线时正在进行的验收会被拒一次**：拒绝信息告诉它先交方案，CLI 在下一条命令时已是新版本。
- **全局 CLAUDE.md 里"开 herdr tab 去验收"的规则仍会读进 Vibench 的 Claude 会话**：提示词明确不许开新 tab；根本解决是 todo 里的 skill 开关。
- **删除命令会删 live 的数据**：只在预览确认之后加 `--apply`，先快照，前提检查要严，只给这一次实验和以后同类的重跑用，不做成 Web 上的功能。
- **验收方案是行内显示的 markdown**：方案很长时会把报告挤下去，所以默认折叠；样式是否合适看 Storybook 截图。
