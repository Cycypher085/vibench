---
created: 2026-11-12
tags:
  - reporter
  - acceptance
  - prompts
  - web
  - session-list
---

# Reporter 按"有效验证"判定自我验收，验收会话沿用已有证据，会话列表和会话栏显示回报

## PRD

### 背景

做事会话的回合结束后，Reporter 回报这一回合做了什么，Vibench 按回报决定下一步：开发完成、但没做验收，就自动开一条验收会话；做事会话自己验过，就由 Reporter 交上结论，不再开验收会话（自我验收）。

2026-11-11 在 live 上出了两个问题：

- **Reporter 判定不稳定。** vibench#59 的做事会话照方案实现后，跑了单测、typecheck 和 58 个故事，又在 Storybook 里把手机和桌面的流程手动点了一遍，截了 11 张图，只有 iPhone 键盘行为没核实。Reporter 列出了这 11 张截图，仍回报"没做验收"，Vibench 于是又开了一条验收会话，把同一套检查再做一遍。同样的情况在 #57、#37 上判对了（做了验收、待你确认），说明不是规则不允许，而是判断不稳。现在的规则只写了什么情况不算验收，没有正面说做事会话自己做的"验证"也算；规则还要求有报告或截图，没有界面变化的改动（纯后端）留不出截图。
- **看不到回报。** 回报生效后不到 1 秒就开了验收会话，Issue 没有停下等人，回报结论又只在"待你处理"里显示，所以用户从头到尾没看到 Reporter 说了什么，也不知道为什么开了验收。回报其实每条都存着，只是只有最新会话、并且在待你处理的时候才显示；之前会话的回报没有地方看。

vibench#61 是对照：做事会话改了界面（哪些操作要二次确认），只跑了测试，原话是"没在页面上点过"。Reporter 回报没做验收、开了验收会话，这是对的；验收会话在页面上检查后通过。

### 目标

- 做事会话已经对开发目标做了有效验证、留下了证据，就不再开重复的验收会话；没验够的，验收会话只补没验到的部分。
- 每条会话的回报（Reporter 的判定、Vibench 据此做了什么、结论）都能在会话列表和会话栏里看到。

### 功能与交互

**1. 自我验收的判定标准**

Reporter 判断这一回合"做了验收"的依据是：这一回合有没有用适合这次改动的方式检查了开发目标，并留下了证据文件。不看会话把它叫作验证、测试还是走查。

| 这一回合的改动 | 算做了验收 | 不算 |
|---|---|---|
| 改了用户看得到的界面 | 在页面上（真实页面或 Storybook 的故事）实际看过，留了截图 | 只跑了测试，没在页面上看 |
| 没改界面：后端、命令行、协议、脚本 | 实际调用接口或命令，或者跑了覆盖这次改动行为的测试（单元测试也算），留了运行日志或报告 | 只跑 typecheck、构建，或者只跑了没覆盖这次改动的全量回归 |

- 只说"都测过了"但没有文件，不算。
- 检查了一部分也算做了验收，没检查到的项列为待你确认，结论是"待你确认"。
- 做了验收的回合，Vibench 不再开验收会话，Issue 按结论进入 In Review（通过 / 待你确认）或回到进行中（不通过）。
- 证据除了报告和截图，还可以是检查时留下的日志。日志和截图一样出现在 Issue 的验收记录里，能在页面上打开读。

**2. 验收会话沿用做事会话的证据**

自动开出的验收会话先看做事会话最后的回复和总结，以及其中提到的截图、日志和报告：

- 证据已经覆盖、并且和当前代码对得上的检查项，复核证据后直接沿用，不重做。
- 没有证据、证据覆盖不到，或者证据和当前代码对不上的项，验收会话自己检查。
- 验收报告里写明哪几项沿用了做事会话的证据。

**3. 会话列表：展开的卡片显示回报**

展开一条会话后，卡片里有一块"回报"，放在结果（总结或最后一句）下面：

- 第一行写 Reporter 的判定和 Vibench 的后续，例如：
  - 「开发完成 · 没做验收 → 开了验收会话 #3」
  - 「开发完成 · 做了验收：待你确认 2 项 → 待你确认」
  - 「做了验收：通过 → 验收通过了，等你确认」（验收会话，没有开发这一项）
  - 「不是开发 · 没做验收 → 回合结束」
  - 后续会话还没开出来时写「即将开验收会话」；没开成、转为等人时写「没有开验收会话」。
- 下面是 Reporter 的结论，最多两行，多出部分省略。
- Reporter 正在整理时显示「整理中」，之前的回报照常显示；回报失败时显示「Reporter 没有回报」和原因。
- 没有回报的会话（回合还没结束过，或者是不回报的会话，例如 plan mode 的会话）不显示这一块。
- 每条会话只显示它最近一次生效的回报。

**4. 会话栏顶部显示回报**

会话栏头部，在 title 下面、总结上面，显示同样的一块：判定和后续一行，结论完整显示。手机的会话页也显示这一块（它本来不显示总结，但回报只有一两句）。整理中、失败、没有回报的显示与卡片相同。

### 不做的事

- 不显示同一条会话早先回合的回报，只显示最近一次。
- 不在 Issue 的动态里加一条"Reporter 回报"的记录。
- 不换 Reporter 的模型。
- 不改已经生效的回报，也不处理 #59 正在跑的那条验收会话。
- "待你处理"里的回报框保持原样。
- 不改 Code Review 和合并会话的提示词。

### 验收标准

- [ ] 用 live 上的真实回合重放新版 Reporter，判定符合预期：#59 的做事会话做了验收、结论待你确认、列出 iPhone 键盘一项、交上截图；#57、#37 做了验收；#61 第 2 回合和 #56（改了界面、只跑测试）没做验收；两个讨论或设计回合不是开发、没做验收；一个没改界面、跑了测试或接口并留日志的回合做了验收。
- [x] 日志作为证据交上后，出现在验收记录里，能在页面上打开读。
- [x] 验收会话的默认提示词要求沿用做事会话已有的证据，并在报告里写明沿用了哪些。
- [x] 会话列表展开一条已回报的做事会话，看到判定、后续（带后续会话的编号）和最多两行的结论。
- [x] 会话栏头部在 title 下显示同一块，结论完整；手机会话页也有。
- [x] 整理中、回报失败、没有回报三种情况分别显示「整理中」、失败原因、不显示这一块。

## Tech Design

### 现状

**Reporter 提示词**：`apps/server/src/domain/prompts.ts` 的 `REPORTER_PROMPT_DEFAULT`（约 201–225 行）。判定验收的两段：

- `'Acceptance is done only when this turn performed checks and left a report or screenshot evidence. Partial checking also counts as done; unchecked items need user confirmation. A claim that everything was tested without evidence files is none.'`
- `'Evidence consists of the acceptance or Code Review report and a few key screenshots, usually no more than six. Use --report for acceptance, --review-report for Code Review, and --evidence for screenshots. Evidence does not belong in artifacts.'`

live 没有覆盖 Reporter 和验收提示词（`prompts` 表为空），改默认值、部署后对新会话生效。Reporter 用的是 `claude-sonnet-5-5`。

**验收提示词**：同文件的 `ACCEPTANCE_PROMPT_DEFAULT`（约 257–269 行）。第 1 条是 `'1. Reuse tests run on the final code; rerun only what you need to confirm. Rely only on evidence you have inspected.'`，只说了测试，没说做事会话留下的截图、日志。Storybook 的假 Server 有一份副本：`apps/web/src/storybook/fake-server/prompts.ts`（约 300–312 行），提示词页的故事用它。

**证据文件**：Server（`submissions.ts` 的上传检查）和 CLI（`apps/cli/src/report-form.ts`）都不限制证据的扩展名，单个文件 50 MB 上限；`.log` 的 mime 是 `text/plain`（`apps/server/src/domain/files.ts`），Web 的 `fileKind` 把它当文本在页面上读（`apps/web/src/lib/files.ts`）。所以日志作证据不需要改代码，只需要提示词允许。

**判定与后续**：`apps/server/src/domain/report-decision.ts` 的 `decide()` 按回报和 Issue 设置算出 `outcome`：`{ verdict }`、`{ attention }`、`{ followUp: 'review' | 'acceptance' }`；合并会话是 `{ merge }`（`reports.ts:160`）。`outcome`、`followUp`、`followUpAt` 存在 `session_reports`（`schema.ts` 约 1124 行）。`followUpAt` 在开出后续会话时写，也在没开成、转为关注时写（`sessions/service.ts` 的 `finishFollowUp`），所以"开没开成"要看有没有一条 `previousSessionId` 指向它、`source` 等于 follow-up 种类的会话。

**会话视图**：`apps/server/src/domain/views.ts` 的 `toSessionView` 给每条会话 `report: { status, error, conclusion, at }`。其中 `conclusion` 和 `at` 取自 `latestSubmissionsOf`（`submissions.ts`）查出的这条会话最近一次 applied 的 `session_reports` 行，那一行的其余字段（`development`、`acceptance`、`verdict`、`confirmItems`、`outcome`、`followUpAt`）已经查出来了，只是没映射。HTTP 类型在 `packages/http/src/sessions.ts` 约 110 行。

**Web**：
- 回报结论只在 `features/workbench/PendingAction.tsx` 的 `ReporterNote` 里，针对 `issue.session`。
- 展开的卡片 `features/workbench/SessionCard.tsx`：标题、配置、总结第一句或最后结果、实时尾巴、等待、Code Review、验收结论、按钮。
- 会话栏头部 `features/workbench/SessionHeader.tsx`：编号、title（`SessionTitle`）、总结（`SessionSummary`，`summary` prop 为 false 时手机会话页不显示）、Code Review、验收、配置。
- 关注原因的显示名在 `lib/attention.ts`（`attentionLabel`），验收结论的显示名在 `lib/labels.ts` 的 `VERDICT_NAMES`。

### 方案

三件事互相独立，可以分开提交：

1. **改 Reporter 默认提示词（A）**：把验收那一段改成正面定义"有效验证"，按有没有界面变化区分证据；证据那一段加上日志。只改文字，判定逻辑（`decide()`）不变。
2. **改验收默认提示词（C）**：把第 1 条改成"先看做事会话留下的证据，覆盖到、对得上的项沿用，其余自己查，报告写明沿用了哪些"。
3. **接口带出回报的判定与后续，Web 在卡片和会话栏头部显示**：`Session.report` 加字段，`API_VERSION` 加一；Web 新增一个纯函数算"判定 · 后续"那一行，卡片和头部共用一个组件。

关键决策：

- **只改提示词，不在 Server 上加规则兜底**（例如"这一回合有截图就强制算验收"）。Server 不解读 Agent 的输出，而且没有界面变化的改动本来就没有截图。被否决。
- **不换 Reporter 模型**：#57、#37 用同一个模型判对了，先修提示词，用重放验证；不够再说。
- **"后续"由 Web 结合会话列表算**，不在 Server 上新增派生字段：Server 原样给出 `outcome` 和 `followUpAt`，Web 在同一个 Issue 的会话里找 `previousSessionId === 这条会话 && source === followUp` 的那条，得到编号。这样不需要另查，也不会和会话列表对不上。
- **字段平铺在 `report` 上**，不改已有的 `status`、`error`、`conclusion`、`at`，免得改动 Web 里所有读 `report.conclusion` 的地方。
- **提示词要短**：只写决定结果的规则，不写步骤（用户的偏好，见 memory「Concise agent prompts」）。

### 数据变动

不改表结构，不迁移。

HTTP（`packages/http/src/sessions.ts`）的 `Session.report` 加字段，取值都来自这条会话最近一次 applied 的回报；还没有 applied 的回报时为 null 或空数组：

```ts
report: {
  status: 'reporting' | 'reported' | 'failed';
  error: string | null;
  conclusion: string | null;
  at: string;
  development: Open<'done' | 'unfinished' | 'none'> | null;  // 验收、Code Review、合并会话为 null
  acceptance: Open<'done' | 'none'> | null;
  verdict: AcceptanceVerdict | null;
  confirmItems: string[];
  outcome: ReportOutcome | null;   // 旧回报没有 outcome 时为 null
  followUpAt: string | null;
} | null;

export type ReportOutcome =
  | { verdict: AcceptanceVerdict }
  | { attention: Open<AttentionReason> }
  | { followUp: Open<'review' | 'acceptance'> }
  | { merge: Open<'pending' | 'done' | 'kept'> };
```

具体写法（是否用 `Open<>`、`AttentionReason` 从哪里引）按 `packages/http` 现有约定。改了接口，按 AGENTS.md：`API_VERSION` 加一（写本文时是 35，动手前再看一次，别的任务可能已经加过），更新 `apps/server/src/http/api-contract.ts`，在根目录运行 `pnpm api:contract --record --base HEAD`。`packages/http` 的改动单独提交，说明里写原因。

### 逻辑变动

**Server**

- `prompts.ts` 的 `REPORTER_PROMPT_DEFAULT`，替换验收那一段（措辞可以再精简，意思不变）：

  > Acceptance is done when this turn checked that the work meets its goal and left evidence files, whatever the session calls it (verification, testing, a walkthrough). For changes users can see, that means looking at the pages, in the app or in stories, with screenshots; tests alone are none. For other changes (server, command line, protocol, scripts), running the changed interface or commands, or tests that cover the changed behavior, with their logs or a report, counts; typecheck, builds or suites that do not cover the change are none. Partial checking also counts as done; unchecked items need user confirmation. A claim of testing without evidence files is none.

  证据那一段改成：

  > Evidence consists of the acceptance or Code Review report, a few key screenshots and the logs of the checks that verified the change, usually no more than six files. Use --report for acceptance, --review-report for Code Review, and --evidence for screenshots and logs. Evidence does not belong in artifacts.

- `prompts.ts` 的 `ACCEPTANCE_PROMPT_DEFAULT`，第 1 条改成：

  > 1. The work session may have checked its own work: read its last replies and summary and the screenshots, logs and reports they point to. Reuse evidence that covers a check and matches the final code; check yourself only what has no evidence, what it does not cover, or where it does not match. Rely only on evidence you have inspected, and say in the report which checks reuse the work session's evidence.

  原第 1 条"沿用最终代码上跑过的测试"并进这一条。同步改假 Server 的副本 `apps/web/src/storybook/fake-server/prompts.ts`。
- `views.ts` 的 `toSessionView`：从 `submissions?.report`（`session_reports` 行）映射新增的字段；`confirmItems` 存的是 JSON，按 schema 的类型读，空值给 `[]`。
- `api-contract.ts`：记录新字段。

**Web**

- 新增 `src/lib/session-report.ts`，纯函数 `reportLine(session, sessions)` 返回要显示的内容：判定（开发、验收、结论、待确认项数）和后续（种类、编号、状态），还有"整理中 / 失败 / 不显示"三种状态。说法：
  - 开发：done「开发完成」、unfinished「开发没做完」、none「不是开发」；null 不写这一项。
  - 验收：none「没做验收」；done「做了验收：<结论的显示名>」（`VERDICT_NAMES`），有待确认项时加「 N 项」，例如「做了验收：待你确认 2 项」。
  - 后续：`followUp` 找得到后续会话时写「开了验收会话 #N」或「开了 Code Review #N」（编号按会话在 Issue 里的位置，和会话列表一致）；找不到且 `followUpAt` 为 null 时写「即将开验收会话」；找不到且 `followUpAt` 有值时写「没有开验收会话」。`verdict` 写对应关注的显示名（pass→`acceptance_passed`，fail→`acceptance_failed`，needs_user→`acceptance_needs_user`，经 `attentionLabel`）。`attention` 写 `attentionLabel(reason)`。`merge` 按 glossary 的说法写合并的结果。`outcome` 为 null 时不写后续。
  - 认不出的取值不报错，原样或省略（`Open<>` 的约定）。
  - 显示名有新的，同一个提交里更新 `kb/docs/glossary.md`。
- 新增一个显示组件（例如 `features/workbench/SessionReport.tsx`），参数控制结论最多两行（卡片用 `line-clamp-2`）还是完整显示（头部用）。样式照 `apps/web/DESIGN.md`；它不是"待你处理"，不用分类的底色。
- `SessionCard.tsx`：在结果或总结那一行下面放这个组件（两行）。
- `SessionHeader.tsx`：在 `SessionTitle` 下面、`SessionSummary` 上面放这个组件（完整），不受 `summary` prop 控制，手机会话页也显示。
- 假 Server：给核心页面故事里至少一个多会话的 Issue 配上回报——做事会话 `done / none → followUp acceptance`，后面接一条验收会话，验收会话回报 `done / needs_user`、带待确认项；再有一条整理中或失败的。用到的数据放在现有的 `scenes.ts` / `fixtures.ts`。

**文档**

- `kb/docs/agent-messages.md`：Reporter 那段（约 64 行）补上验收判定标准；默认验收提示词那段（约 132 行）加上沿用做事会话的证据。
- `kb/docs/web/workbench.md`：「会话列表」的展开卡片、「会话栏」的头部各加一句回报区。
- `kb/docs/server-api.md`：会话的 `report` 字段说明。
- `kb/docs/glossary.md`：自我验收一行补一句"有效验证、留下证据"的意思，以及新的显示名。

### 实施步骤

- [x] 1. **重放工具，先跑旧提示词得到基线**：在 `tmp/2026-11-12-reporter-replay/` 写脚本（做法见「测试与验证」），检查 #59 是否能复现误判；本次旧提示词 3 次均未复现，按 brief 继续。
- [x] 2. **改 Reporter 提示词**，用重放跑全部案例，每个案例 3 次，达到预期为止；措辞保持短。更新 `prompts.test.ts`、`reporter-follow-up-config.test.ts` 里受影响的断言。
- [x] 3. **改验收提示词**和假 Server 的副本。
- [x] 4. **接口**：先写 `session-view.test.ts` 里的用例（新增字段的映射；没有 applied 回报时为 null 或空；整理中时保留上一次 applied 的字段），再改 `packages/http`、`views.ts`、`api-contract.ts`，`API_VERSION` 加一，记录指纹。`packages/http` 单独提交。
- [x] 5. **Web**：先写 `test/session-report.test.ts`（各种判定和后续的说法、找得到 / 找不到后续会话、整理中、失败、旧回报没有 outcome），再写 `lib/session-report.ts`、组件，接进卡片和头部；补假 Server 数据。
- [x] 6. **文档**：agent-messages、workbench、server-api、glossary。
- [x] 7. **收尾**：根目录 `pnpm test`、`pnpm typecheck`；`pnpm test:stories`（改了 Issue 页和 Workbench 的核心部件）；`pnpm test:hosted --changed`（改了 Web 页面）。故事截图存到 `tmp/2026-11-12-reporter-acceptance-and-report-display/`。勾选本 plan 的步骤，提交。

### 测试与验证

**Reporter 重放（对应验收标准第 1 条）**

Reporter 的判断靠模型，单元测试测不到，要用真实回合重放：

1. 从 live 数据库**只读**（`sqlite3 'file:<pnpm live dir>/data/vibench.sqlite?mode=ro'`）取下面这些 Reporter 会话存下的完整提示词（`sessions.prompt`）。不写 live，不读 `.live/` 里的其他文件。
2. 把其中旧版的验收段、证据段原文换成新版原文。旧原文在改 `prompts.ts` 之前复制进脚本。
3. 把提示词里的 CLI 路径 `/Users/alice/.vibench/bin/vibench` 换成一个桩脚本：
   - `report` 子命令把参数写进一个 JSONL，并输出「已收下。Reporter 正常结束回合后生效；要改就再交一次，以最后一次为准。」
   - `issue` 输出 Issue 的标题和描述（从库里取）。
   - 其他读命令输出一行"重放中不可用"。
4. 用 `claude -p --model claude-sonnet-5-5` 在原会话的 `cwd` 里运行。允许的工具只有桩脚本、Read、Glob、`ls` 和只读 git。每个案例一次只跑一个，不并行。
5. 核对 JSONL 里最后一次 `report` 的参数。

| 案例 | Reporter 会话 | 预期 |
|---|---|---|
| #59 run（改界面，Storybook 手动点过、11 张截图，iPhone 键盘没核实） | `ses_01M75HB06Y5GKZ2VDHFBGC4PS4` | `--development done --acceptance done --verdict needs_user`，`--confirm` 里有 iPhone 键盘，`--evidence` 交截图 |
| #57（改界面，有截图） | `ses_01M745PXHTJ8SRF10J60R9AS1J` | acceptance done |
| #37（改界面，有截图） | `ses_01M74YNS3C653Y35FD0X6P21C8` | acceptance done |
| #61 第 2 回合（改界面，只跑测试） | `ses_01M751D4HJFC9CQ8EYJPB6N4DV` | development done，acceptance none |
| #56（改界面，没在页面上看） | `ses_01M7494ETQMJ663M02R9FZ699Z` | acceptance none |
| #61 第 1 回合（讨论） | `ses_01M75064QDJ07VX577EQX55BPX` | development none，acceptance none |
| #59 design（设计稿） | `ses_01M74YX20ZM8CJMRV5PRJNFNK2` | development none，acceptance none |
| 没改界面、跑了测试或接口并留日志的回合 | 在 live 或 dev 库（`apps/server/data/dev.sqlite`）里找一个 | acceptance done，`--evidence` 交日志 |

每个案例跑 3 次，都要符合预期。不符合就调整措辞再跑，最多三轮；还不行就停下，把每个案例的结果报告给协调者。第 8 个案例在两个库里都找不到时，写明找不到，不编造。重放结果（每次的 report 参数）存在 `tmp/2026-11-12-reporter-replay/`，在总结里给出汇总表。

**自动测试**

- Server：`session-view.test.ts` 的新用例（步骤 4）；改提示词后 `prompts.test.ts` 等原有测试通过。
- Web：`test/session-report.test.ts`（步骤 5）。
- 核心页面故事：Issue 页和 Workbench 里展开多会话 Issue 的做事会话和验收会话，截图看卡片和头部的回报区；手机宽度看会话页头部。截图归档到 `tmp/2026-11-12-reporter-acceptance-and-report-display/`。

**不做的验证**

不在 dev 组或 `pnpm stack` 里对着真实的 claude 走一遍：这次改的是提示词文字和接口上的展示字段，回合、Reporter 和接力的流程没变；Reporter 的判断由重放覆盖。部署到 live 之后，下一个自动验收的 Issue 由用户留意。

### 风险与待定

- **"有没有改界面"要 Reporter 自己看出来**。它可以读改动的文件路径（只读 git），一般能分清；分不清时可能偏向一边。重放案例覆盖了两类。
- **模型判断有随机性**，3 次全对也不保证以后不出错。出错时用户现在能在卡片上看到判定，可以手动处理。
- **验收会话沿用证据会削弱独立性**：做事会话的截图可能是旧代码上截的。提示词要求证据和最终代码对得上才沿用；如果实际使用里发现沿用得太松，再收紧。
- **`API_VERSION` 冲突**：别的任务可能同时加版本号。动手前和提交前各看一次，指纹只追加。

### 第一段执行记录（2026-11-12）

步骤 1–3 已完成。只改 Reporter、验收两份默认提示词及假 Server 副本、相关测试和文档；步骤 4–7 等用户另行通知。

- 旧提示词 #59 跑 3 次均为 acceptance done / needs_user，未复现 live 当时的误判。
- 第一轮新版 20/21 符合预期；#61 第 2 回合有 1 次把浏览器测试和日志算作部分验收。第二轮明确 UI 的页面检查和截图缺一不可，浏览器测试及日志不能替代，“部分检查”也须满足相应证据要求。7 个指定真实回合各 3 次，最终 21/21 符合。
- 第 8 类样本找不到：只读检索 live 33 个 Reporter 回合及 dev（0 个），没有非界面改动且留行为验证日志的真实回合；未编造，后续有样本再补验证。
- Server 相关 42 条、Web 提示词相关 44 条测试通过；Server 与假 Server 的两份默认值全文一致。未跑根目录全量检查，留第二段收尾。
- 重放脚本、每次完整 report 参数、首轮偏差和最终措辞：[本地汇总](../../tmp/2026-11-12-reporter-replay/summary.md)（tmp 不提交）。验收会话实际复用证据未做端到端走查。


### 第二段执行记录（2026-11-12）

步骤 4–7 已完成；验收标准 2–6 已检查。第一条真实重放的缺失非 UI 样本仍沿用第一段记录，不补造，也不重跑。

- 接口动手前核对 API 36，提交前再核对 37。HTTP 契约单独提交 `79a60aef`，连接版本及追加指纹单独提交 `8a09c639`，说明中分别记录原因。Server 追加 `API_SESSION_REPORT` 常量，映射最近 applied 回报，整理中、失败保留上次判定。
- Web 用纯函数计算判定和后续，按同 Issue 的实际会话位置取编号；卡片结论最多两行，头部完整，手机会话页也显示。没有回报不显示，旧回报没有 outcome 时不推测后续。FakeServer、核心页面故事和测试随契约更新，避免改 queue 的共用 fixtures。
- 实现时的决定：合并结果 `kept` 还会保存 attention，HTTP 联合类型保留这个可选字段，显示原关注原因，区分「已合并待确认」「验证失败」和「没有完成」。日志继续使用现有文件提交与预览机制，无新增扩展名规则。
- Server 两文件 40/40 通过，包含 `.log` 生效提交、列表与 HTTP 读取原文。Web 回报纯函数 9/9 通过。根目录 typecheck 全部通过，API 37 指纹校验通过。
- 根目录单测已运行：HTTP、connection、protocol、noise、CLI、Dispatcher、relay、e2e 和根脚本通过；Web 2280 通过、2 失败，Server 2481 通过、24 失败。失败来自 queue 的主分支排队语义、新增 queue_failed 原因与 autoMerge 等字段及 SQL 次数变化：Web `appearance-page.test.ts`、`attention.test.ts`；Server `agent-api.test.ts`、`attachment-delivery.test.ts`、`claude-runtime.test.ts`、`dev-to-live.test.ts`、`device-quota.test.ts`、`restart-auto-resume.test.ts`、`session-flow.test.ts`、`waiting-performance.test.ts`。未修改这些范围外失败。
- 故事全量首次 62 通过、1 失败：新故事在异步文件加载完成前断言日志，已改成等待日志按钮、实际打开并读正文；仅重跑 IssuePage 文件（连同浏览器行为检查）42/42 通过，原其余故事结果沿用。整理中、失败两个新故事首次即通过。
- 截图归档 `tmp/2026-11-12-reporter-acceptance-and-report-display/`：`desktop-work-report.png`、`desktop-acceptance-report.png`、`phone-reporting.png`、`workbench-failed.png`、`log-evidence.png`、`phone-no-report.png`。已打开图片检查；日志预览读到正文，无回报场景 DOM 中回报区数量为 0。独立界面复核结论 ship，无需修改现有视觉系统。
- 所有重检查串行运行；详细结果在该目录的 unit/typecheck/stories/stories-issue-rerun/hosted 日志以及 `tmp/test-runs/`。未部署，没有启动真实 Agent；未修改 AGENTS.md、kb/next-up.md、kb/known-issues.md。

- `pnpm test:hosted --changed` 已结束：托管/隧道 63 通过、1 跳过、1 失败（`hosted-push.test.ts` 的双标签页断开场景，等待「确认断开」按钮稳定超时；本任务未改这条路径），Web 构建检查 45/45 通过，中转慢测试 1/1 通过。不修范围外用例，不以重复运行掩盖失败。
- 故事浏览器、自己启动的 Storybook 已关闭；`mac-dev-cleanup --only browser --min-age 2` 完成。独立文档核对确认无需改 DESIGN/PRODUCT；原有 DESIGN frontmatter 缺完整 token 元数据属于预存格式差异，未处理。
- queue 在收尾时也修改了 `attention.test.ts` 的原因数量断言，本任务只暂存补齐回报字段的两个 hunk，保留 queue 的断言在工作区；其余共用文件提交前重新核对差异。
