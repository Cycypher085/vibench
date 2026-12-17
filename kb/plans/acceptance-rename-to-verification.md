# 术语改名：Agent 做的叫验证（verification），用户做的叫验收（acceptance）

## Context

Claude Code 团队的文章通篇用 verification 指 Agent 拿证据核对自己的工作。按这个词义，Vibench 现在的「Agent 验收」「自我验收」「验收会话」都是验证；只有用户确认结论、结束 Issue 的那一下才是验收。两件事共用一个词，术语表要专门解释，界面上才有「Agent 验收通过，等你确认」这种说法。开源之前改最便宜。

目标：代码和现行文档里，凡是指 Agent 一侧的 `acceptance` / 验收都改成 `verification` / 验证，落库的值一起迁移；最后用一份带理由的豁免清单证明没有漏。

已定的三件事：

- **按钮**：In Review 时用户点的「验收通过」改成「确认通过」。界面上 Agent 一侧说「验证」，用户一侧说「确认」；「验收」留作概念名（状态「待验收」、「额外验收要求」、术语表、代码里的 `accept` / `pending_acceptance`）。
- **开发流程**：本仓库自己的「验收 brief」「实机验收」「验收环境」也改成验证，单独一步、只动文档和几处测试名。plan 模板里的「验收标准」是人定的标准，保留。
- **历史记录**：私有会话归档、`kb/plans`、`kb/reviews`、`kb/notes` 的正文和文件名不动；只保证现行文档和代码注释里指向它们的链接、小节名不被脚本改坏。

## 调研结论（决定方案的几条）

- 表名不用改：`acceptance_submissions`、`acceptance_files` 在 11-10 已换成 `submissions`、`submission_files`。库里还剩 6 个列和一批枚举值、JSON 键。
- 枚举列没有 CHECK 约束，值迁移只要 `UPDATE`；列改名用 `ALTER TABLE … RENAME COLUMN`（先例 `20261027120000_self_acceptance_note`）。
- live 数据量很小：13 条验收会话、40 条提交、65 条动态、0 条自定义提示词、0 条自建模板。
- `PROTOCOL_VERSION` 不受影响。`apps/dispatcher` 里的 acceptance 指「原生 Agent 收下了输入」，是对的用法，保留。
- `verification` 现在被通行密钥补验占着（`verification_required`、`lib/verification.ts`、`API_VERIFICATION`）。`merge_verification_failed` 已经是 Agent 一侧的意思，不用动。
- 最近的同类改名是 11-10 的提交模型（`kb/plans/2026-11-10-submission-model/unified-submissions.md`）：脚本替换，顺序是契约 → 迁移 → Server → CLI → Web → e2e → 文档。事后补了两轮，漏的是注释、a11y 文案、要求逐字一致的提示词副本。这次用残留检查兜住。

## 命名表

### 改成 verification / 验证（Agent 一侧）

| 类别 | 现在 | 改成 |
|---|---|---|
| 会话 source、提交 kind、接力 kind、Agent 默认 kind、提示词 key、内置模板 id、消息 origin、`main_released.by` | `acceptance` | `verification` |
| 关注原因 | `acceptance_passed` / `_failed` / `_missing` / `_needs_user` | `verification_*` |
| 动态种类 | `acceptance_submitted` / `_requested` / `_plan_uploaded` | `verification_*` |
| 文件角色、HTTP 字段 | `acceptance_plan`、`acceptancePlan` | `verification_plan`、`verificationPlan` |
| 列 | `issues.acceptanceMode/Agent/Model/Effort`、`sessions.acceptancePlanVersionId`、`session_reports.acceptance` | `verification*` |
| 提示词变量 | `{{acceptanceNumber}}`、`{{lastAcceptanceReport}}` | `{{verificationNumber}}`、`{{lastVerificationReport}}` |
| HTTP 类型和字段 | `AcceptanceVerdict`、`SessionAcceptance`、`AcceptanceSubmission`、`Session.acceptance`、推送里的 `session.acceptance`、`packages/http/src/acceptance.ts` | `Verification*`、`verification`、`verification.ts` |
| 命令行 | `vibench report --acceptance`、`vibench submission acceptance`、`/agent/v1/submissions/acceptance`、回报清单字段 `acceptance` | `--verification`、`submission verification`，旧写法留一个版本的隐藏别名 |
| 运维命令 | `vibench remove-acceptance`、`acceptance:remove`、`acceptance-remove.{ts,mjs}` | `remove-verification`、`verification:remove`、`verification-remove.*` |
| 固定名字 | `acceptance-report.md`、会话名 `acceptance`、标题「按需求和 plan 验收」 | `verification-report.md`、`verification`、「按需求和 plan 验证」 |
| 路由 | `/prompts/acceptance` | `/prompts/verification`，不做跳转 |
| 中文 | 验收会话、验收报告、验收结论、验收记录、验收方案、验收提示词、第 N 次验收、自我验收 / 自验、自动验收、不验收、Agent 验收通过、验收没通过 | 同样的说法换成「验证」 |

### 保留（用户一侧，或别的意思）

- `accept`、`accepted`、`pending_acceptance`、`POST /api/issues/:id/accept`、`API_ACCEPT_DIRECT`、`acceptLabel`、`AcceptanceRow`、`HomeAction 'acceptance'`（首页那一行是用户的动作）。
- 「待验收」、「额外验收要求」和英文 "Additional acceptance requirements"、plan 的「验收标准」。
- `apps/dispatcher` 里指「Agent 收下输入」的 acceptance、HTTP `Accept` 头、`LICENSE` 的法律用语。
- 结论的取值 `pass` / `fail` / `needs_user`，颜色项 `verdict-*`。

### 用户一侧的界面文字

| 现在 | 改成 |
|---|---|
| 按钮「验收通过」「验收中…」 | 「确认通过」「确认中…」 |
| 「打断并验收通过」「继续验收通过」 | 「打断并确认通过」「继续确认通过」 |
| 确认弹层「这个 Issue 验收通过了？」 | 「确认这个 Issue 通过？」 |
| 动态「验收通过」「验收通过，进入 To Merge 等待合并」 | 「确认通过」「确认通过，进入 To Merge 等待合并」 |
| 关注原因「验收通过了，等你确认」 | 「验证通过了，等你确认」 |
| In Review 的说明「Agent 验收通过，等你确认」、选项说明「Agent 验收通过后进入」 | 「验证结论等你确认」、「验证结论等你确认时进入」。`needs_user` 也进 In Review，不能写成「验证通过」；是通过还是待确认，由卡片按结论显示 |
| To Merge 的说明「验收通过，等着合回目标分支」、选项说明「worktree Issue 验收通过或完成后进入」 | 「等着合回目标分支」、「worktree Issue 确认通过或完成后进入」。经「完成」也能进 To Merge，说明里不写是怎么进来的 |
| 「不经验收，直接结束 Issue」「不经验收，进入 To Merge 等待合并」 | 「直接结束 Issue」「进入 To Merge 等待合并」。结论是不通过时也能直接完成，不能写「没有验证结论」 |
| 排队说明「前面的 Issue 结束、验收通过或释放后…」 | 「…结束、验证通过或释放后…」（放开主分支的是 Agent 的结论） |

### 通行密钥一侧让出 `verification`

Agent 一侧独占不带前缀的 `verification`，通行密钥一侧一律带 `passkey`。不改的话 `verification_required` 会和 `verification_passed` 排在一起，看着像关注原因。

- 错误码 `verification_required` → `passkey_verification_required`。
- Web：`lib/verification.ts` → `lib/passkey-verification.ts`，`useVerification` / `withVerification` / `VerificationDeclined` / `needsVerification` / `VerifySheet` 加 `Passkey` 前缀。
- Server：`API_VERIFICATION` → `API_PASSKEY_VERIFICATION`，`VERIFICATION_WINDOW_MS`、`requireRecentVerification` 同样加前缀。
- 界面上不带限定的「没有验证」「没能准备验证」改成「没有完成通行密钥验证」「没能准备通行密钥验证」。

## 做法：规则表 + 替换脚本 + 残留检查

全部放在 `tmp/2026-11-18-verification-rename/`。

- **`rename.ts`**：对 `git ls-files` 的结果按顺序套规则，`--dry` 打印每条规则命中几处、哪些文件，`--apply` 才写。文件改名用 `git mv`。手工句子也写成「文件 + 原文 + 新文」的精确规则由脚本执行，不用 Edit（`apps/web`、`apps/server`、`apps/e2e` 的 `.ts` 一经 Edit 会被整文件重排）。
- **规则表**分四份：通行密钥、产品标识符、产品中文、开发流程。每份里最具体的在前；先用占位符保护保留清单，再替换，最后还原。
- **排除路径**（脚本不碰）：
  - `apps/server/drizzle/**`：迁移按目录名记录，改名会重跑并让 Server 起不来。
  - `packages/connection/contracts/api-history.json`：只追加。
  - 私有会话归档、`kb/plans`、`kb/reviews`、`kb/notes`、`kb/refs`。
  - `apps/web/src/storybook/data/*.json`：录下来的真实会话。
  - `apps/server/test/fixtures/agent-messages/**`：改完用 `pnpm test test/agent-messages -u` 重新生成，改名的用例同步改 `cases.ts`、删旧文件。
  - `apps/server/test/migration.test.ts` 里给旧迁移造数据的段落：要保留旧值。
- **`residual.ts`**：列出排除路径之外所有还含 `acceptance|验收` 的行，每行必须命中豁免清单里的一条（正则 + 理由），否则报出来并以非零退出。改之前跑一次留基线，每步之后再跑。

要手工改的句子（脚本分不清两种意思的）：

- `apps/web/src/lib/attention.ts` 26、147、296；`labels.ts` 35、203；`workflow-state.ts` 114、115、134–135。
- `apps/web/src/features/workbench/PendingAction.tsx` 670、686–687；`FollowUpList.tsx` 106；`IssueForm.tsx` 247。
- `packages/prompts/src/defaults/reporter.ts` 25：原文是 "Acceptance is done when … whatever the session calls it (verification, testing, a walkthrough)"，直接替换会变成循环定义，要重写。
- `packages/prompts/src/defaults/review.ts` 29：`replaceAll('验收', 'Code Review')` 的参数跟着改。它现在把「额外验收要求」也换成了「额外Code Review要求」，改完这个错顺带消失。
- 代码里拿字面量 `'验收'` 做比较的两处要和名字一起换：`SubmissionSection.tsx` 299、`activities.ts` 568。

## 步骤

开工前先看 `git status`：这次要动约 500 个文件，工作区里有别的 agent 没提交的改动就停下问用户（是否改在 worktree 里做）。提交一律 `git commit -- <路径>`。

1. **存 plan，搭脚本**。用 `/kb` 把本 plan 存进 `kb/plans/`；写 `rename.ts`、规则表、`residual.ts`，跑 `--dry` 和残留基线。
2. **契约**（单独提交，写明原因）。`packages/http`、`packages/connection`：上面命名表里的类型、字段、取值，加通行密钥的错误码；`API_VERSION` 57 → 58；推送示例 `packages/connection/fixtures/push.ts`。这一步之后到第 6 步之前类型检查不过，中间不推送、不发布。
3. **Server**。
   - 先写迁移测试（`apps/server/test/migration.test.ts`）：给下面每个存放位置造一条旧值，断言迁移后是新值、用户写的正文没被动。另加三个用例：一个名叫 `acceptance-report.md` 的用户附件（迁移后名字不变）；一份旧的暂存报告（迁移后让它生效，文件名是新的）；一段带空格的 `{{ lastAcceptanceReport }}`（迁移后能渲染、能保存）。
   - 迁移在 `tmp/` 的副本上用 drizzle-kit 生成（列改名用 `--hints`），不在主目录跑 `pnpm db:generate`；手写的 `UPDATE` 接在生成的语句后面。
   - **放回主目录的前置条件**：迁移测试通过，并且对 `data/dev.sqlite` 和 live 库各 `VACUUM INTO` 一份到 `tmp/` 上演练成功：前后按存放位置数行数（live 基线：13 条会话、40 条提交、65 条动态、12 条 origin、73 条回报），迁移后这些列里查不到 `acceptance`，`foreign_key_check` 通过。dev Server 一见源码变化就重启并迁移，放回去之后 dev 库就没有旧状态可演练了。条件满足后先放迁移目录，再换 `schema.ts`。
   - 迁移要改的位置：
     - 列：`issues` 4 个、`sessions.acceptancePlanVersionId`、`session_reports.acceptance`。
     - 值：`sessions.source` / `name` / 默认标题、`submissions.kind`、`submission_files.role`、`issues.attentionReason` / `shelvedReason`、`issue_activities.kind`、`follow_up_agent_settings.kind`、`session_reports.followUp`、`prompts.key`。
     - 报告文件名 `acceptance-report.md`：不按名字找，用户上传的附件也在 `files` 表里，可以同名。已生效的按提交种类和文件角色定位（验证提交里角色为 `report` 的文件）；暂存的改 `session_report_files` 里 `role = 'report'` 的行，否则它生效时会把旧名再写进 `files`。
     - JSON：`session_reports.outcome`、`issue_choices.choices` 的键、`appearance_settings.settings.reasons` 的键（保存时严格校验，留旧键会让之后的保存报 400）、`issue_queue.payload`、`session_items.data.origin`、动态里 `shelved.reason`、`main_released.by`、`session_started.name`。用 `json_set` 按键改，不对整列做文本替换：`agent_reply`、`user_message`、`created` 里有用户和 Agent 写的正文。
     - 文字：`prompts.content`、`session_templates.content` 里的两个变量和两种命令写法。变量按名字替换（`lastAcceptanceReport`、`acceptanceNumber`），不按 `{{…}}` 整串替换：渲染器接受括号里带空格的写法，SQLite 的 `replace()` 只能精确匹配。`sessions.sessionNote` 里的命令写法（恢复会话时会重发）。`sessions.prompt` 是已发出的原文，不改。
   - 代码：`schema.ts`、`domain/**`、`http/**`、`api-contract.ts`；类型检查查不到的原始 SQL 字符串（`cli/acceptance-remove.ts` 97、101、142、203，`removal-references.ts` 的外键策略键，`apps/e2e/test/support/reporter-scenarios.ts` 143）。
   - Agent 接口同时接受旧的 `:kind` 值和清单字段 `acceptance`，留一个版本。
   - 类别的默认说明如果存在库里，迁移只改和旧默认值完全相同的行。
4. **提示词与命令行**。`packages/prompts` 的文件、常量、英文正文；`apps/cli` 的参数、帮助、输出，旧写法进 `src/legacy.ts` 做隐藏别名并配测试；CLI 版本 0.21.0 → 0.22.0；`deploy/release/steps.ts` 的脚本映射。重新生成 agent-messages 快照，同一个提交里改 `kb/docs/agent-messages.md`。
5. **Web**。标识符、中文规则、手工句子、fake server、故事名和故事里按按钮名找元素的地方（`/^(验收通过|完成)$/`）。`SessionAcceptance.tsx` → `SessionVerification.tsx`。读旧草稿时做转换，留一个版本：`keptNewSession`（`lib/new-session.ts`）把 `kind: 'acceptance'` 读成 `verification`，否则接口升级触发的刷新会丢掉正在编辑的提示词；停靠表单（`lib/form-dock.ts`）把 `followUps.acceptance` 换键并重算 `opening` 签名，否则没改过的草稿会显示成有修改。用旧版序列化的样本各测一条：改过的提示词逐字恢复，没改过的表单仍显示未修改。
6. **e2e、landing、产品文档**。`apps/e2e` 的类型镜像、`transcript-check*`、Reporter 场景；`landing-design/materials/acceptance/` → `verification/`，样稿里的按钮文字；`kb/docs/**`（先改 `glossary.md` 第 37 行那一格和「自动接力与验收」一节）、各 `AGENTS.md`、`known-issues.md`、`next-up.md`、`todo.md`、`apps/web/DESIGN.md`。改了名的小节标题同时改所有引用处（`server-api.md`「接力与 Agent 验收」被 `glossary.md`、`follow-ups.md` 和两处 Web 代码注释引用）。记录接口指纹：根目录 `pnpm api:contract --record --base HEAD`。第 3–6 步合成一个提交，这时整棵树恢复可编译。
7. **开发流程文档**（单独提交）。`kb/docs/acceptance.md` → `verification.md`，`acceptance-steps.md` → `verification-steps.md`；验收 brief、实机验收、最终验收、验收环境改成验证；`apps/e2e` 里「验收环境」的测试名和 `apps/dispatcher`、`apps/e2e` 里 "isolated acceptance" 的注释。「用户用手机验收」这类指人的保留。仓库外也用了这个词的地方（`~/.claude/CLAUDE.md` 的「Testing and Acceptance」一节、`herdr-coordinator` 和 `herdr` 两个 skill）列出清单交给用户决定，不自行改。
8. **守住结果**（单独提交，动根目录配置）。把 `residual.ts` 和豁免清单收进 `scripts/`，加一个单元测试：排除路径之外出现豁免清单以外的 `acceptance|验收` 就失败。agent 写代码时会从历史文档里学到旧词，没有这道检查过几周就会回来。
9. **收尾**。`kb/next-up.md` 记两件事：live 跑过迁移后删回填测试；下一个版本之后删 CLI 隐藏别名、Server 的旧值兼容、Web 读旧草稿的转换和已停用的 `acceptance request|plan|submit`，同时从豁免清单里去掉它们。`kb/notes/2026-11-18-verification-article-product-ideas.md` 第 9 条标上已定并指向本 plan。

   2026-11-19 已在提交 `Remove transitional verification aliases`（CLI 0.26.0）删除上述过渡代码和 9 个术语回填用例，`pnpm test --changed` 通过 6,213 项，术语检查未分类 0 行。

## 验证

- **残留检查**：`residual.ts` 零条未分类；豁免清单每条有理由。
- **迁移演练**：已是第 3 步放回迁移的前置条件；发布前对当时的 live 库副本再演练一次。
- **测试**：开工时记下基准 SHA。根目录 `pnpm typecheck`、`pnpm test --changed <基准>`、`pnpm test:stories`、`pnpm test:deploy`、`pnpm test:hosted --changed <基准>`。`--changed` 不带基准时和 HEAD 比，分步提交之后什么都不跑。一次只跑一组。
- **真实 claude 走查**（`pnpm stack`，按改名后的 `verification-steps.md`，交给另一个 agent 做）：
  - 自动接力：开发完成 → 自动开验证会话 → Reporter 用 `--verification done` 交结论 → In Review → 点「确认通过」。
  - 手动用「验证」模板开会话；验证不通过后「返工」，新会话读到 `{{lastVerificationReport}}`。
  - worktree Issue 合并后的验证，`vibench submission verification` 读得到先前的报告。
  - 旧 CLI 分两头测：旧二进制跑 `report --acceptance done`，只提交一次（POST 升级后不重跑），Server 收下旧字段；新二进制能解析 `--acceptance` 和 `submission acceptance`，用单元测试，因为旧二进制走不到新版的别名。
- **界面**：故事里截一张手机宽度的 In Review 卡片，确认卡片上只有「验证」和「确认」，不再有「验收通过」。结论是待确认（`needs_user`）和不通过（`fail`）的故事各看一次。
- **提交尾注**：第 2 步 `Verified: none`（说明里写契约先行、下一提交恢复）；第 3–6 步 `Verified: unit, stories, walkthrough`；第 7、8 步 `Verified: unit`。

## 发布

`API_VERSION` 变了。托管 Web 升级后，还在旧版本的主机会被版本检查挡住，所以三处一起发：

- **Atlas 的 live 和托管 Web**：`./deploy_all.sh`，会结束会话，发之前问用户。
- **node**：Atlas 的子设备，CLI 和 Dispatcher 跟着升级。
- **Orbit**：独立主机，有自己的 Server 和库。用安装版的升级流程（会执行迁移），升完从托管 Web 连它核对一次。动之前读 `kb/docs/multi-device.md`「现有的机器」。

### 发布情况（2026-11-18）

- **Atlas 的 live**：已发布 `648fcb44`，版本 `0.22.0-local.202611181145`。两份迁移在实库上执行成功（56 → 58 份）：13 条验证会话、40 条提交、65 条动态、12 条消息来源改名，75 条回报保全，旧值和外键违规为 0，和发布前在库副本上的演练逐行一致。升级前快照 `~/.vibench/backups/<snapshot>`。
- **托管 Web**：`deploy_all.sh` 里这一步第一次失败（归档权限，KI-135），用同一份归档补发成功。公网和主机的 build 都是 `648fcb44`，API 58。
- **Orbit**：同一天升级，`0.18.0-local.202611140241` → `0.22.0-local.202611181145`，迁移账本 51 → 58。升级前在它的库副本上演练通过，实库结果与副本一致；审阅担心的几种数据形状（排队记录、自建提示词和模板、含 NUL 的说明、同名自建产物）在它库里都是 0 条。
- **node**：同一天升级，Dispatcher `0.20.0` 和 CLI `0.19.0` 都到 `0.22.0-local.202611181145`，在 Atlas 上显示在线。
- 从托管 Web 用手机连 Atlas、Orbit 的确认还没做，见 `kb/next-up.md`。
- 迁移比步骤 3 写的多一份：独立审阅查出排队记录里保存的关注原因、旧的系统产物名、自建模板重名等遗漏，修复放进第二份数据迁移。三轮审阅报告、走查报告、发布总结都在 `tmp/2026-11-18-verification-rename/`。
