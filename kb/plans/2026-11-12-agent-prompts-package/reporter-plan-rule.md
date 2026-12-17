---
created: 2026-11-12
tags:
  - reporter
  - prompts
  - plan-review
---

# Reporter 交 plan 的规则合成一条：各种会话看到同一套判断，用途只做补充

总 plan：[发给 Agent 的文字集中到一个包](index.md)，这是第 1 期。先读它的「背景」「共用概念」。

## PRD

### 背景

没开 plan mode 的初始会话和新建会话写好 plan 后，由 Reporter 判断这一回合要不要把它交成一版（[plan 属于 Issue](../2026-11-11-plan-as-issue-data.md)）。判断依据是 Reporter 提示词里的一段说明，现在按会话用途分成三句，各自手写：

| 规则要素 | 规划会话 | 设计会话 | 其他会话 |
|---|---|---|---|
| 这一回合写好或改好了 plan | ✓ | ✓ | ✓ |
| 停下来等你审阅 | ✓ | ✓ | ✓ |
| 没改项目代码 | ✗ | ✗ | ✓ |
| 交成 plan，不要再交成产物 | ✗ | ✗ | ✓ |
| 只讨论、只提问、plan 没写完就不交 | ✓ | ✗ | ✓ |
| 这一回合不算开发 | ✓ | 由设计那句代说 | ✓ |

设计会话那句最薄。#68 这种「设计会话里顺手写 plan」的回合，Reporter 很可能把 plan 同时交成一版 plan 和一个产物，或者在 plan 还没写完、只是在问你确认大纲时就交上来。原因不在设计会话特殊，而在于每种用途各写各的，补规则时只补到了一句。

### 目标

- 能交 plan 的会话，Reporter 看到的都是同一条完整的规则。
- 用途相关的话只做补充：设计会话说设计稿怎么交，规划会话说 plan 是哪个文件；不再各自重述规则。
- 以后加用途或改规则，只改一处。

### 功能与交互

- **哪些会话能交 plan 不变**：没开 plan mode 的初始会话（规划、设计、默认）和用户新建的会话能交；执行、Code Review、验收、合并会话不能交；开着 plan mode 的会话照旧由 Agent 自己交。
- **能交的会话，Reporter 都看到同一条规则**，六项都在：
  - 这一回合写好或改好了一份 Markdown plan；
  - 回合结束时它已经可以请你审阅；
  - 这一回合没改项目代码或配置；
  - 交成 plan，不要再交成产物；
  - 只讨论、只提问、plan 没写完，都不交；
  - 交 plan 的回合不算开发。
- **用途的补充**：
  - **设计会话**：这一回合写或改的设计稿照旧交成产物，按回复里列出的顺序，没有 `<html>` 的页面片段也算。这句只讲设计稿；同一回合写的 plan 由后面那条规则管，规则里已经写明 plan 不交成产物。
  - **规划会话**：要交的 plan 是首条消息让它写的那个文件。
  - **其他会话**：没有补充。
- **不能交 plan 的会话**：Reporter 看不到这条规则，也看不到交 plan 的参数，和现在一样。设计会话一定能交 plan（它总是不开 plan mode），所以设计稿的那句总是和 plan 规则一起出现。
- **同一个文件既交成 plan 又交成产物**：Server 拒收这次回报，说明 plan 只能作为 plan 交；Reporter 按提示改正后再交（它本来就会在被拒时改正重交）。
- **上线后处理 #68**：部署 live 后，对 #68 的设计会话点「重新回报」。期望 Issue 上出现 Plan V1，来源写「由 Reporter 从 kb/plans/2026-11-12-model-picker-redesign/index.md 交上」，可以批注、发回给设计会话、执行；已经交过的那几个产物不变，不多出新的产物提交。

### 不做的事

- 不改哪些会话能交 plan。
- 不改做事会话自己看到的说明（会话说明里「这个 Issue 最新的 plan 在哪个文件」那一行）。
- 不改发回 plan 时发给会话的文字（只有批注，没有说明这是对 plan 的意见）。等出现默认会话收到批注后直接开始实现的情况，再在新结构上补。
- 不改 Reporter 提示词模板（提示词页上那份）的默认文字；这条规则仍跟着回报命令的用法一起出现，用户改过模板也能收到。
- 不搬代码位置，搬家是第 2、3 期的事。

### 验收标准

- [x] 默认、规划、设计初始会话和空白新建会话的 Reporter 提示词里，交 plan 的规则逐字相同，六项都在。
- [x] 设计会话的 Reporter 提示词里，设计稿交产物的那句仍在，后面接的是同一条 plan 规则。
- [x] 规划会话的 Reporter 提示词里有「plan 是首条消息让写的那个文件」的补充。
- [x] 执行、Code Review、验收、合并会话和开着 plan mode 的会话，Reporter 提示词里没有这条规则，也没有交 plan 的参数。
- [x] 同一个文件同时作为 plan 和产物交上来，回报被拒收，说明写明 plan 只能作为 plan 交。
- [x] 测试和文档不再逐字抄写这条规则；Storybook 里的拷贝与 Server 一致（拷贝本身在第 2 期删除）。
- [x] 部署 live 后对 #68 重新回报：出现 Plan V1；Reporter 交的回报里 plan 文件只作为 plan 交，没有同时作为产物交；没有新的产物提交。

## Tech Design

### 现状

- **说明怎么拼**：`apps/server/src/domain/agent-access.ts` 的 `reportUsage(cli, kind, hint)` 在回报命令的用法后接一段 `after`，由 `ReportHint { purpose, plan }` 的三元表达式选出：设计会话是 `DESIGN_HINT`，能交 plan 时再接 `DESIGN_PLAN_HINT`；其余不能交 plan 时什么都不接；能交时规划会话用 `PLANNING_HINT`，其他用 `PLAN_HINT`。四个常量都没有导出。
- **hint 从哪来**：`apps/server/src/domain/prompts.ts` 的 `reportHint(session)`（约 852 行）：`purpose` 只取 planning、design，其余为 null；`plan` 是 `report-decision.ts` 的 `canSubmitPlan(session)`（做事会话、来源 start 或 manual、没开 plan mode）。实际出现的组合：设计会话总是 `plan: true`（设计用途只出现在 start、manual，且从不开 plan mode）；规划会话开 plan mode 时 `plan: false`、什么都不接；用途为 null 的会话按 `canSubmitPlan`。
- **校验**：`apps/server/src/domain/reports.ts` 的 `checkedFiles` 校验 `--plan`：资格、development 必须为 none、Markdown、1 MiB、UTF-8 非空。没有检查同一个文件同时出现在 `--plan` 和 `--artifact` 里。
- **抄写**：
  - `apps/server/test/design-prompt.test.ts` 约 167–199 行把 `DESIGN_HINT` 和 `DESIGN_PLAN_HINT` 的原文敲了一遍；
  - `apps/web/src/storybook/fake-server/prompts.ts` 约 120–135 行抄了四个常量和 `reportUsage`，约 744 行抄了 `reportHint`；
  - `kb/docs/agent-messages.md`「命令拒绝时的说明」最后几段逐字引用了三句。

### 方案

把 `after` 拆成两个互不相干的部分，按条件依次接上，用空格连接，位置不变（仍在命令用法后、`Read commands:` 前，前后各一个空行）：

1. **用途补充**：设计会话接 `DESIGN_FILES`（就是现在的 `DESIGN_HINT`，文字不变，改名以说明它只讲设计稿）；规划会话且能交 plan 时接 `PLANNING_PLAN_FILE`。
2. **plan 规则**：能交 plan 时接 `PLAN_RULE`，一条，所有用途共用。

组合结果：设计会话 = `DESIGN_FILES` + `PLAN_RULE`；规划会话 = `PLANNING_PLAN_FILE` + `PLAN_RULE`；其他能交的 = `PLAN_RULE`；不能交的什么都不接（设计会话不会不能交，但代码不依赖这一点：设计会话不能交时只接 `DESIGN_FILES`）。

文字（英文，与其余 Reporter 文字一致；措辞照用户「提示词只写核心规则」的偏好，一条规则一句话）：

```
PLANNING_PLAN_FILE = 'This is a planning session: its plan is the file the first message asked for.'
PLAN_RULE = 'Submit a plan with --plan <path> only when this turn wrote or revised a Markdown plan for this issue and ended with it ready for the user to review, without changing project code or configuration; development is then none. Discussion, questions or an unfinished plan: no --plan. A plan file goes only with --plan, never with --artifact.'
```

`PLAN_RULE` 覆盖 PRD 的六项：写好或改好（wrote or revised）、等审阅（ready for the user to review）、没改代码（without changing project code or configuration）、不交成产物（only with --plan, never with --artifact）、讨论提问没写完不交、development 为 none。

关键决定：

- **「不交成产物」写进通用规则，不写进设计那句**：这样设计那句只讲设计稿，两部分真正独立；以后加用途，只加一句用途补充。被否决：把 `DESIGN_PLAN_HINT` 补全成完整规则（仍是「用途 × 能否交 plan」的组合，下次放宽资格还要再写）。
- **去掉 `PLAN_HINT` 里「the latest plan is listed above」**：它依赖提示词模板里有 `Latest plan:` 那一行，用户改过的模板可能没有；判断要不要交 plan 不需要它，需要时 Reporter 能运行 `vibench plan`。
- **仍放在 `reportUsage` 里，不挪进模板**：规则只对能交 plan 的会话出现；放在 `{{reportUsage}}` 里，用户改过的 Reporter 模板也能收到。
- **Server 端兜底拒收「同一文件既是 plan 又是产物」**：提示词再清楚，Reporter 仍可能照「设计稿交产物」把 plan 也列进去；拒收的说明让它改正后重交（默认 Reporter 提示词已要求「If rejected, correct the stated problem and submit again」）。按解析后的绝对路径比较，不按哈希：归档到别处的同内容副本不是同一个 plan 文件，不拦。

### 逻辑变动

- `apps/server/src/domain/agent-access.ts`：
  - 删 `PLANNING_HINT`、`DESIGN_HINT`、`DESIGN_PLAN_HINT`、`PLAN_HINT`；新增并**导出** `DESIGN_FILES`、`PLANNING_PLAN_FILE`、`PLAN_RULE`。
  - 新增一个小函数（如 `reportNotes(hint)`）返回要接的部分（数组 join 空格，空则 null），`reportUsage` 的 `after` 改为调用它；命令用法本身、`[--plan <path>]` 的出现条件不变。
  - 更新 `ReportHint` 上方的注释。
- `apps/server/src/domain/reports.ts` 的 `checkedFiles`：在 `if (input.plan)` 块里，把 `plan.path` 和每个 artifact 的 `path` 按 `posix.resolve(subject.cwd, path.trim())` 比较，相同就 `invalid('plan 只能作为 --plan 交，不要同时作为 --artifact 交：<路径>')`。
- `apps/web/src/storybook/fake-server/prompts.ts`：四个常量和 `reportUsage` 的拼法改成与 Server 一致（逐字复制新常量，仍是拷贝，第 2 期删除）。
- 不改 `prompts.ts` 的 `reportHint`、`canSubmitPlan`、CLI。不涉及 Web 与 Server 的接口，不加 `API_VERSION`。

### 实施步骤

- [x] 1. 测试先写，跑到失败（见「测试与验证」）。
- [x] 2. 改 `agent-access.ts`、`reports.ts`。
- [x] 3. 改假 Server 的拷贝。
- [x] 4. 文档：`kb/docs/agent-messages.md`「命令拒绝时的说明」里交 plan 的那段改写为「说明 = 用途补充 + 交 plan 规则」，列出规则的六项和两个补充各在什么时候出现，写常量名（`agent-access.ts` 的 `DESIGN_FILES`、`PLANNING_PLAN_FILE`、`PLAN_RULE`），不再逐字引用原文；`kb/docs/server-api.md`「Reporter 回报的数据规则」加一句同一文件不能既是 plan 又是产物。
- [x] 5. 收尾：根目录 `pnpm test --changed`、`pnpm typecheck`。提交：Server（代码、测试、文档）一个提交，Web 的假 Server 一个提交。
- [x] 6. 部署 live（用户 2026-11-12 已同意部署；动手前仍报告计划）：
  - 记录 #68 设计会话的状态、`turnCount`、最近两个 `turn_end` 的 ID，以及目标回合写 plan 的工具调用和回复；确认最新完成的回合就是要重新回报的回合。部署到重新回报之间不向它发送新消息；如果最新回合已经变化，先查明情况，不把其他回合当作目标回合。
  - 先做 `kb/next-up.md`「下次部署 live 前」那条：看 live 上没结束的主分支 Issue，上线后谁会持有主分支，结果补到 `kb/plans/2026-11-09-auto-queue.md`「上线影响」，删掉那条。
  - live 的 `API_VERSION` 是 34、master 是 37，托管 Web 要一起发：用根目录 `./deploy_all.sh --dry-run` 看计划，再 `./deploy_all.sh --yes`（`kb/docs/deployment.md`「一次发布全部」）。会结束 live 上正在运行的会话，#68 的设计会话此时空闲。
- [x] 7. #68 重新回报：先核对目标回合边界与部署前记录一致、没有新输入，并确认满足 `rerun` 的条件（未结束 Issue 的空闲主会话，状态为运行中或 `autoResume: 'idle'` 的中断状态，没有后台任务、待回答请求或正在运行的 Reporter）。在 live 页面上打开 vibench #68 的设计会话，点「重新回报」（`POST /api/sessions/ses_01M76P701E6F9YEYV953W7WN53/report`）。不符合条件时先查原因，保留目标回合，不通过发送新消息恢复来绕过条件。若必须由做事会话在新回合修改 plan，则单独记录并验收「新回合修改 plan 后交付」，原回合重新回报仍记为未完成。
- [x] 8. 核对并记录：见「测试与验证」最后一条；结果写进本期的会话总结。

### 测试与验证

| PRD 验收标准 | 测试 |
|---|---|
| 能交 plan 的会话规则相同、六项都在 | `apps/server/test/design-prompt.test.ts` 改写 `reportUsage` 那组：引用导出的常量，不再敲原文。用途 null / planning / design 且 `plan: true` 时，`after` 分别是 `PLAN_RULE`、`PLANNING_PLAN_FILE + ' ' + PLAN_RULE`、`DESIGN_FILES + ' ' + PLAN_RULE`，都以 `\n\n` 接在 `[--session-title <title>]` 后、`\n\nRead commands:` 前。另断言 `PLAN_RULE` 含 `never with --artifact`、`without changing project code`、`no --plan`、`development is then none`（六项的锚点，防止以后被删）。 |
| 设计那句仍在、后接同一条规则 | 同上；`reporterValues` 那组（约 189 行）对设计、规划、默认会话断言含 `PLAN_RULE`。 |
| 规划会话有补充 | 同上。 |
| 不能交的会话没有规则和参数 | 同上：来源 execute、review、acceptance、merge，以及规划会话开 plan mode，不含 `PLAN_RULE`、不含 `[--plan <path>]`。 |
| 同一文件既是 plan 又是产物被拒 | `apps/server/test/plan-as-issue-data.test.ts`「谁能交 plan」加一条，照「交 --plan 的回合 development 必须是 none」的写法：`plan` 与某个 `artifacts` 同路径（一个写相对路径、一个写绝对路径也算同一个）时 `stageReport` 抛出带「只能作为 --plan 交」的错误；不同路径照常通过。 |
| （已有测试跟着改） | `apps/server/test/reporter-plan-flow.test.ts` 约 35 行断言规划会话的 Reporter 提示词含 `Development is none.`，那是旧 `PLANNING_HINT` 的结尾；改为断言含 `PLAN_RULE`（引用常量）。`reporter-design-template.test.ts` 约 42 行的 `Development is none.` 来自 `DESIGN_FILES`，文字没变，照旧通过。 |
| 测试和文档不再抄写 | 人工看 diff：`design-prompt.test.ts` 没有规则原文，`agent-messages.md` 没有引号里的英文原句。 |
| #68 交成 Plan V1 | live 上实测（步骤 7 之后）：`cd vibench-live/apps/server && pnpm -s session:inspect <新 Reporter 会话 ID> --db <live 库> items --type tool_call --full`（live 的代码要用 live worktree 里的命令，master 的会读到 live 库没有的列）看回报命令：plan 文件只在 `--plan` 后面出现；Issue 上有 Plan V1，来源写「由 Reporter 从 …/kb/plans/2026-11-12-model-picker-redesign/index.md 交上」；只读查询 `submissions` 表，没有新的 `artifacts` 提交。plan 没交上时，先看 Reporter 的命令和被拒的说明，不放宽结论。 |

不走 `pnpm stack` 的真实走查：只改了 Reporter 看到的一段文字和一条校验，#68 在 live 上的重新回报就是真实 Reporter 对「设计会话 + plan」的走查，比在 stack 上另造一个更直接。

### 风险与待定

- **Reporter 仍判错**：规则写全之后，Reporter（Sonnet）还是可能在「先给大纲、等确认」的回合交 plan，或在真正写完时不交。#68 只能验证一次。上线一周的 Reporter 抽查（`kb/next-up.md` 2026-11-17 那条）顺带看交 plan 的回合。
- **重新回报的前提**：部署会结束 #68 设计会话的进程。`reporter.ts` 的 `rerun` 只接受运行中、或「空闲时被中断（`autoResume: 'idle'`）」的主会话；Dispatcher 重启后它应是后者，实际不是时先查原因。`reporterValues` 只读取最近两个 `turn_end` 之间的消息和工具调用，发送恢复消息并结束新回合会把原来写 plan 的回合移出范围；新规则又要求本回合写好或修改 plan，因此不能用恢复消息替代原回合重新回报。
- **部署内容远多于这一期**：live 落后 master 40 个提交（API 34→37，含主分支排队、Reporter 判定等），这一期只是其中一小块；部署前那条 next-up 必须先做。
