---
created: 2026-11-17
tags:
  - plan-review
  - cli
  - reporter
  - prompts
---

# Agent 从 Vibench 取 plan、在固定位置修订：不再把 plan 文件路径交给 Agent

## PRD

### 背景

live 上 vibench #33 的 plan（V1、V2）是 2026-11-09 规划会话在 plan mode 里写的，文件在 `~/.claude/plans/issue-delightful-moon.md`。2026-11-16 用户新建了一条不开 plan mode 的会话，让它把 plan 和现在的代码对齐。结果：

1. 会话说明里没有「最新 plan 在哪、要修订就改它」那句：这句只在 plan 文件位于工作目录里时才写，而 plan mode 的文件总在 `~/.claude/plans/` 下。
2. Agent 用命令行读 plan，输出里有一行 `File: /Users/alice/.claude/plans/issue-delightful-moon.md`，这是它唯一的线索，于是在这个文件上原地改成了 v3。
3. Reporter 判断对了，要把它交成新的一版，但 Server 只收工作目录里的文件，拒收。Reporter 不能改文件，只好不带 plan 交了回报，在结论里写了路径。
4. Issue 上没有出现 V3，也没有「plan 等你审阅」，用户不知道 plan 没交上。

这不只是一次拒收。根子在于：**我们把一个不归 Vibench 管的文件路径当成了 plan 交给 Agent**。plan mode 的文件由 Claude Code 管，可能已经被改过、被别的会话覆盖、或者不在了，Vibench 对它没有任何保证；它唯一的价值是 plan mode 第一次交 plan 时说明来源。#33 里那个文件现在已经是没审过的 v3，而 Vibench 记的最新版仍是 V2、来源也指着这个文件，验收、返工的提示词照着路径去读，读到的就是 v3。

### 目标

- plan 的正文只以 Vibench 存的版本为准。Agent 一律通过命令行查看、读取、下载 plan，不再拿到任何 plan 文件路径。
- 修订 plan 有一个固定、由 Vibench 管理的位置，回合结束后能稳定地交成下一版。
- #33 上线后点「重新回报」，就能把那份 v3 交成 V3。

### 功能与交互

#### 1. 命令行：`vibench plan` 的三种用法

| 命令 | 输出 |
|---|---|
| `vibench plan [--version N]` | 概况：第几版、共几版、这一版的状态、字数和行数，每一版的状态、批注、整体意见和决定，最后一行告诉 Agent 用 `plan show` 读全文、用 `plan download` 取一份来改。**不印正文，不给任何 plan 文件路径。** |
| `vibench plan show [--version N]` | 这一版的完整正文，原样。 |
| `vibench plan download [--version N] [--force]` | 把这一版存成文件，输出文件位置、第几版和字数。 |

- 三种都能加 `--issue N` 读同一项目的别的 Issue，都能加 `--json`。不带 `--version` 时是最新一版。
- 读不到（没有 plan、没有这一版）时的说明和现在相同。

#### 2. 下载的位置和规则

- **位置固定**：`<Vibench 根目录>/issues/<Issue ID>/plan.md`，例如 live 上是 `~/.vibench/issues/iss_…/plan.md`。根目录就是放 worktree 和附件的那个目录，每套环境各有自己的（live 是 `~/.vibench`，dev 是 `~/.vibench.dev`），不碰用户的项目目录。
- 同一个 Issue 只有这一个文件，Issue 从主分支改成 worktree、会话换了工作目录，位置都不变。在子设备上的会话下载到子设备自己的根目录。
- **不覆盖没交的改动**：
  - 文件还不存在：直接写。
  - 文件内容就是这个 Issue 某一版 plan 的原文（之前下载过、或者改完已经交成了一版）：直接覆盖成要下载的那一版。
  - 文件内容和任何一版都不同（有改动还没交成版本）：不覆盖，说明文件里有还没交的改动，要丢掉这些改动就加 `--force`。
- 这台设备没有上报 Vibench 根目录时（很旧的 Dispatcher），下载失败并说明原因，`plan show` 照常可用。

#### 3. Agent 修订 plan 的流程

能交 plan 的会话（没开 plan mode 的初始会话和新建会话），在已经有 plan 的 Issue 上创建时，会话说明里写一句：这个 Issue 已有第 N 版 plan，要修订就 `plan download`，改它写出的那个文件，改好、等审阅时结束回合，Vibench 会交成下一版。

- 不再要求原 plan 文件在工作目录里：只要 Issue 有 plan、这条会话能交 plan，就有这句。
- 这句里不出现原 plan 文件的路径。
- 和现在一样，这句只在会话创建时写；之后别的会话交了新版，已有的会话说明不变。

回合结束后，Reporter 照现有规则判断：这一回合改好了 plan、等你审阅、没改项目代码，就交成下一版。Issue 上出现新的一版，来源写「由 Reporter 从 `<根目录>/issues/<Issue ID>/plan.md` 交上」。

#### 4. Reporter 能交哪里的 plan 文件

交 plan 的文件仍以「在工作目录里」为原则，另外只多认两处，**只对 plan，不对报告、证据、产物、总结**：

1. 这台设备的 `<Vibench 根目录>/issues/<本 Issue 的 ID>/`：上面下载、修订的文件。别的 Issue 的目录不认。
2. 这台设备的 `~/.claude/plans/`：plan mode 留下的文件（#33 这种原地改过的情况）。

整个 `~/.vibench`（里面有配置、密钥和数据库）和整个 `~/.claude`（Claude 的配置和历史）都不放开：Reporter 交的文件会上传到 Server、在托管 Web 上能看到，误交的代价太大。

Reporter 的说明里写明这两处例外，免得它照「路径都要在工作目录里」的说法放弃交 plan。

#### 5. 其他发给 Agent 的文字

验收、返工、Code Review、合并、rebase 的提示词，和 Reporter 的提示词里，凡是现在写 plan 文件路径或让 Agent 用 `vibench plan` 读全文的地方：

- 不再写 plan 文件路径，改成「最新 plan 是第几版」；
- 读全文改成 `vibench plan show`，要改才用 `download`。

执行 plan 的第一条消息本来就带着那一版的全文，不变。

提示词页上，模板变量「plan 最新一版的文件路径」换成「plan 最新一版是第几版」。用户保存过的提示词里如果用了旧变量，保存时会提示变量不存在（live 和 dev 现在都没有人用）。

#### 6. 保持不变

- Web 上 plan 的每一版照旧显示「从哪个文件交上」，只作来源记录。
- plan mode 会话照旧由 Agent 自己在 plan mode 里交 plan，第一次交 plan 不受影响。
- 执行、Code Review、验收、合并会话照旧不能交 plan。

### 不做的事

- 不放宽其他文件（报告、证据、产物、总结）只收工作目录里的规则。
- 不改 plan mode 交 plan 的方式，不去改动或清理 `~/.claude/plans/` 里的文件。
- 不给已经存在的会话补发新的会话说明。
- 不处理「Reporter 想交 plan 却被拒、最后没交上时没有任何提示」：新流程下很少再发生，登记为 [KI-134](../known-issues.md)。
- 不做「做事会话自己交 plan」的写命令，写操作仍只归 Reporter。

### 验收标准

- [x] `vibench plan` 只显示概况和取全文、下载的提示，没有正文，没有任何 plan 文件路径。
- [x] `vibench plan show` 显示的正文和 Web 上那一版逐字相同；`--version`、`--issue`、`--json` 都能用。
- [x] `vibench plan download` 把这一版写到 `<根目录>/issues/<Issue ID>/plan.md`，输出位置和版本；文件已是某一版原文时覆盖；有没交的改动时不覆盖并说明，加 `--force` 才覆盖。
- [x] 在已有 plan 的 Issue 上新建不开 plan mode 的会话：会话说明里有「第 N 版，要修订就下载后改」那句，即使原 plan 是 plan mode 写的；没有 plan 的 Issue、plan mode 会话、执行等会话没有这句。
- [x] 所有发给 Agent 的文字里都不再出现 plan 文件路径。
- [x] Reporter 交 `<根目录>/issues/<本 Issue>/plan.md` 和 `~/.claude/plans/` 下的 plan 能收下；别的 Issue 的目录、`~/.vibench` 和 `~/.claude` 的其他位置、以及把这两处的文件当报告、证据或产物交，都拒收。
- [x] 走一遍 #33 的情形（验收环境里用真实的 claude）：plan mode 交 V1；新建默认会话，让它把 plan 改一改；Agent 下载、修改；Reporter 交成 V2，来源是下载位置，等你审阅；plan mode 的原文件没被动过。
- [x] 上线后，live 上 #33 的第 2 条会话点「重新回报」：出现 V3，来源是 `~/.claude/plans/issue-delightful-moon.md`，内容就是那份 v3，等你审阅。

## Tech Design

### 现状

- **命令行**（`apps/cli`，Bun）：`args.ts` 把 `plan [--version N] [--issue N] [--json]` 解析成 `{ kind: 'plan', issue, version, json }`；`main.ts` 请求 `GET /agent/v1[/issues/:n]/plan[?version=N]`，文字输出前加 Issue 的标题行；`render.ts:162` 的 `renderPlan` 输出版本、状态、`File: ${plan.filePath}`、正文和各版的批注。读命令的用法和说明表是 `packages/prompts` 的 `READ_COMMANDS`（`src/blocks/cli-usage.ts`），会话说明、Reporter 提示词和 `vibench --help` 共用。
- **Agent 接口**：`apps/server/src/http/agent.ts:77` 路由到 `apps/server/src/domain/agent-api.ts:89` 的 `agentPlan`，返回 `packages/http/src/agent.ts:111` 的 `AgentPlan { version, content, filePath, versions }`，`versions` 不带正文。
- **会话说明的那句**：`apps/server/src/domain/prompt-inputs.ts:307` 的 `followUpUsage`：plan mode 会话给「Vibench 会保存 plan」；`canSubmitPlan` 为真且 `latestPlanFile`（`domain/issue-items.ts:177`）的路径在 `cwd` 里时给 `latestPlan: { path, version }`，由 `cli-usage.ts:30` 拼成「This issue's latest plan is <path> (version N). To revise it, edit that file; …」。
- **提示词里的 plan 路径**：模板变量 `planPath`（`packages/prompts/src/blocks/facts.ts:38`、`defaults/template.ts:14`），取值是 `latestPlanPath`（`prompt-inputs.ts:62/183/230`）。用到它的默认文字：Reporter（`defaults/reporter.ts:13`「Latest plan: {{planPath}}」）、验收（`defaults/acceptance.ts:21`「Latest plan file: {{planPath}}」）、返工（`defaults/rework.ts:11`）。Code Review、合并、rebase 的默认文字（`defaults/review.ts:14`、`merge.ts:18`、`rebase.ts:19`）让 Agent 用 `vibench plan` 读全文。Storybook 的假 Server 在 `apps/web/src/storybook/fake-server/prompts.ts:180/190/275/304` 也传 `planPath`。
- **Reporter 的说明**：`packages/prompts/src/blocks/report-usage.ts` 的 `reportUsage` 在命令用法后接 `DESIGN_FILES` / `PLANNING_PLAN_FILE` / `PLAN_RULE`；默认 Reporter 模板 `defaults/reporter.ts:34` 写「Keep every path within the working directory.」。
- **工作目录检查有两处**：
  - `apps/server/src/domain/report-input.ts` 的 `verifyReportFiles`：在事务外，对每个文件做 `checkedPath(cwd, path)`，再经 Dispatcher 的 `fs.stat { hash: true }` 核对大小和哈希。`fs.stat`（`apps/dispatcher/src/commands/fs.ts`）对路径没有限制，Dispatcher 不用改。
  - `apps/server/src/domain/reports.ts:73` 的 `checkedFiles`：在 `stageReport` 的事务里校验 `--plan` 的资格、Markdown、大小，`plan` 与 `artifact` 同路径拒收（按 `posix.resolve(cwd, …)` 比较），最后对所有文件 `checkedPath`（`reports.ts:129`）。
  - 调用顺序在 `apps/server/src/domain/sessions/service.ts:2138` 的 `report`：先 `verifyReportFiles`，再在事务里 `stageReport`。
- **设备的根目录和 HOME**：设备行有 `vibenchHome`、`home`，`apps/server/src/domain/devices.ts:17` 的 `vibenchHomeOf` 取根目录（没报根目录时用 `home` + `/.vibench`）；`agent-access.ts:80` 用它拼会话说明里的命令行路径。根目录的布局在 `packages/home/src/index.ts` 的 `vibenchPaths`，已有 `worktrees/`、`attachments/`，规矩是「只加不改」。Dispatcher 另给每个会话进程设 `VIBENCH_DEVICE_HOME`（`apps/dispatcher/src/agents/environment.ts:21`），命令行升级自己时用。
- **plan mode 交 plan** 走原生请求，`issue-items.ts:222` 直接记 `planFilePath`，不经过上面两处检查。

### 方案

plan 的正文只经 Agent 接口给出；Agent 接口不再给 `filePath`，改给「下载到哪」（Server 按调用会话的设备算出）和每一版正文的哈希。命令行把 `plan` 拆成概况、`show`、`download` 三种，`download` 在本机写文件。Server 的两处工作目录检查对 `--plan` 多认两个目录。所有提示词里的 plan 路径换成版本号。

关键决定：

- **下载位置由 Server 算，不由命令行算**。Server 用调用会话所在设备的 `vibenchHomeOf` 拼 `vibenchPaths(home).issues/<issueId>/plan.md`，放进 `AgentPlan.downloadPath`；Reporter 的例外也用同一个 `vibenchHomeOf`，两边同一个来源，不会出现「下载到 A、只认 B」。被否决：命令行读 `VIBENCH_DEVICE_HOME` 自己拼——两个来源，老 Dispatcher 还没有这个变量。
- **按 Issue ID 分目录，不按序号**：根目录是所有项目共用的，序号会重复。文件名固定 `plan.md`，不带版本号：Reporter 交上的来源路径在 Web 上显示，`plan-v2.md` 交成 V3 会让人误会。
- **覆盖与否按「是不是某一版的原文」判断**：`AgentPlanVersion` 加 `sha256`（正文 UTF-8 的 SHA-256），命令行算本地文件的哈希，在集合里就覆盖，不在就拒绝。被否决：只和要下载的那一版比——文件里是已经交上的 V3、要下载 V2 时也会被拦，而那里并没有会丢的改动。
- **例外只给 `--plan`、只给两个子目录**（PRD 第 4 节）。`~/.claude/plans/` 用设备行的 `home` 拼；设备没报 `home` 时这条例外不成立，没报根目录时第一条不成立，都退回只认工作目录。
- **模板变量 `planPath` 改名 `planVersion`**，值是「version N」，没有 plan 时照旧是兜底的 `None.`。不保留旧名：值的含义变了，留着旧名只会误导。live、dev 都没有保存过的提示词用到 `{{planPath}}`（2026-11-17 只读查询 `prompts` 表），改名不影响已有模板。
- **Reporter 的说明写具体路径**：`ReportHint` 带上本次的两个例外目录，`PLAN_RULE` 后接一句写明 plan 文件还可以在这两处；默认 Reporter 模板那句「Keep every path within the working directory.」补上「plan 文件按上面的规则」的例外。这条规则在 `{{reportUsage}}` 里，改过模板的用户也能收到。
- **不加 `API_VERSION`**：Web 与 Server 之间的 HTTP 结构没变。`GET /api/prompts` 的变量列表里少一个 `planPath`、多一个 `planVersion`，是数据不是结构，Web 不写死变量名（`apps/web/src` 里只有假 Server 用到 `planPath`）。改的 `AgentPlan` 是命令行与 Server 之间的接口，由命令行的版本头管（旧命令行遇到新 Server 会先升级自己再重跑）。

### 数据变动

- 数据库不变。plan 版本上的 `filePath` 照存、照旧给 Web 显示来源。
- `packages/home` 的 `VibenchPaths` 新增 `issues`（`issues/`）。只加字段，不动已有字段。
- `packages/http/src/agent.ts`：
  - `AgentPlan` 删 `filePath`，加 `downloadPath: string | null`（调用会话的设备上下载到哪；设备没有根目录时为 null）。
  - `AgentPlanVersion` 加 `sha256: string`。

### 逻辑变动

**`packages/home`**
- `vibenchPaths` 加 `issues: at('issues')`，注释写明「每个 Issue 一个子目录，按 Issue ID；`plan download` 写 `plan.md`」。

**`packages/http`**
- 按「数据变动」改类型，注释写清 `downloadPath` 只是下载位置，不是 plan 的来源。

**`apps/server`**
- `domain/agent-api.ts` 的 `agentPlan`：多传调用会话（取它的设备行），去掉 `filePath`，加 `downloadPath = vibenchHomeOf(device) ? join(vibenchPaths(home).issues, issueId, 'plan.md') : null`（`issueId` 是被读的 Issue，`--issue N` 时就是那个 Issue），每一版加 `sha256`（`versionViews` 不带正文时另查 `content` 算）。`http/agent.ts:77` 把会话传进去。
- 新增一个小函数（放在 `domain/report-input.ts` 或单独的 `domain/plan-files.ts`）：`planRoots(device, issueId)` → 例外目录的数组（`<根目录>/issues/<issueId>`、`<home>/.claude/plans`，各自在缺值时省略），和 `checkedPlanPath(cwd, given, roots)`：先按工作目录解析，在工作目录或任一例外目录里就返回绝对路径，否则抛和现在相同的 422（说明里列出能交的位置）。
  - `report-input.ts` 的 `verifyReportFiles`：`input.plan` 用 `checkedPlanPath`，其他文件照旧 `checkedPath`。需要设备行：`service.ts:2142` 调用前查出 subject 的设备传进去。
  - `reports.ts` 的 `checkedFiles`：同样只对 plan 换成 `checkedPlanPath`（事务里查设备行）。plan 与 artifact 同路径的比较不变（例外目录里的路径是绝对路径，`posix.resolve` 结果不受影响）。
- `domain/prompt-inputs.ts`：
  - `followUpUsage`：去掉「在 cwd 里」的条件，`canSubmitPlan` 且 Issue 有 plan 就给 `latestPlan: { version }`（不再带 path）。
  - 三处 `planPath: latestPlanPath(...)` 改成 `planVersion: latestPlanVersion(...)`；`issue-items.ts` 加 `latestPlanVersion`，`latestPlanFile` / `latestPlanPath` 没有别的调用者就删掉。
  - Reporter 的输入（约 230 行，和 `canSubmitPlan: canSubmitPlan(session)` 放在一起）加 `planRoots`：能交 plan 时是 `planRoots` 算出的目录，供 `PLAN_RULE` 后那句使用。

**`packages/prompts`**（改之前读 `kb/docs/agent-messages.md`）
- `blocks/cli-usage.ts`：
  - `FollowUpUsage.latestPlan` 改成 `{ version: number }`；那一句改成（英文，和其余说明一致，一句话说清）：`This issue already has a plan, version N. To revise it, run <cli> plan download, edit the file it writes, and end your turn with it ready for review; Vibench submits it as the next version.`
  - `READ_COMMANDS`：`plan [--version <N>]` 的说明改成只说概况；新增 `plan show [--version <N>]`（全文）和 `plan download [--version <N>] [--force]`（存成文件、不覆盖没交的改动）两行。`--issue` 的那句把 show、download 算进去。
- `blocks/report-usage.ts`：`ReportHint` 加 `planRoots?: string[]`；能交 plan 且有例外目录时，在 `PLAN_RULE` 后接 `The plan file may also be in <a> or <b>; nowhere else outside the working directory.`（只列实际有的目录）。`sessions/reporter.ts` 的输入加 `planRoots`，第 65 行传进 `reportUsage`。
- `defaults/reporter.ts`：`Latest plan: {{planVersion}}`；第 34 行改成 `Keep every path within the working directory, except a plan file where the plan rule allows. …`。
- `defaults/acceptance.ts`：`Latest plan file: {{planPath}}` 改成 `Latest plan: {{planVersion}}`；读 plan 的说法改成 `vibench plan show`。
- `defaults/rework.ts`、`defaults/review.ts`、`defaults/merge.ts`、`defaults/rebase.ts`：路径换成版本号，`vibench plan` 读全文的地方换成 `vibench plan show`。
- `blocks/facts.ts`、`defaults/template.ts`、`sessions/reporter.ts`、`sessions/acceptance.ts`、`catalog.ts`：变量 `planPath` → `planVersion`（说明「Issue 的 plan 最新一版是第几版，没有 plan 时为空」，示例 `version 2`）。

**`apps/cli`**（Bun）
- `args.ts`：`plan` 后可跟 `show` 或 `download`；`Query` 的 plan 加 `mode: 'overview' | 'show' | 'download'` 和 `force`。`--force` 只认 `plan download`，放错位置的报错照现有 `misplaced` 的写法。帮助文字由 `READ_COMMANDS` 生成，不另写。
- `main.ts`：三种都请求同一个 plan 接口。`download`：
  - `downloadPath` 为 null 时退出码 1：`这台设备没有上报 Vibench 根目录，不能下载；用 vibench plan show 读全文`。
  - 文件存在：内容哈希等于要下载的那一版 → 不写；在 `versions[].sha256` 里 → 覆盖；都不在且没有 `--force` → 退出码 1：`<路径> 里有还没交成版本的改动，没有覆盖；要丢掉这些改动就加 --force`。
  - 写之前 `mkdir -p` 目录；写完输出 `Plan version N (C characters) → <路径>`，没写时说 `already there`。`--json` 输出 `{ path, version, written }`。
- `render.ts`：`renderPlan` 拆成概况（删 `File:` 和正文，加字数、行数和最后一行提示）和 `renderPlanText`（`show` 用：一行 `Plan version N of M` 加正文，正文原样，只补末尾换行）。
- `package.json` 版本升到 0.20.0（新命令，`apps/cli/AGENTS.md` 的版本规则）。

**`apps/web`**
- `src/storybook/fake-server/prompts.ts`：`planPath` → `planVersion`，取值与 Server 一致。

**文档**
- `kb/docs/server-api.md`「Agent 命令行」：会话说明里那句的条件和内容、`/agent/v1` 表里 plan 一行（三种命令）、`AgentPlan` 的字段、`--plan` 能交的位置。
- `kb/docs/agent-messages.md`：那句会话说明、Reporter 的例外说明、变量改名。
- `kb/docs/cli-internals.md`、`apps/cli/AGENTS.md`：plan 的三种用法和下载规则。
- `packages/home/AGENTS.md` 不用改（规则没变）；`kb/docs/acceptance-steps.md` 15B 加下面「测试与验证」里的走查。
- `kb/docs/glossary.md`：如果有「plan 文件」之类的条目，按新说法改。

### 实施步骤

- [x] 1. 测试先写，跑到失败（见「测试与验证」）。
- [x] 2. `packages/home` 加 `issues`；`packages/http` 改 `AgentPlan`（单独提交，说明原因）。
- [x] 3. Server：`agentPlan` 的 `downloadPath` 和 `sha256`；两处检查的 plan 例外；`followUpUsage` 和 `planVersion` 的取值。
- [x] 4. `packages/prompts`：会话说明那句、`READ_COMMANDS`、`PLAN_RULE` 后的例外、各默认文字和变量改名，更新逐字快照（`apps/server/test/fixtures/agent-messages/`）。
- [x] 5. 命令行：`plan` 的三种用法和下载规则，升版本，`pnpm --filter @vibench/cli build`。
- [x] 6. Storybook 假 Server 跟着改。
- [x] 7. 文档。
- [x] 8. 收尾：根目录 `pnpm test --changed`、`pnpm typecheck`；`grep -rn "planPath\|filePath" packages/prompts/src apps/cli/src` 确认发给 Agent 的地方都没有 plan 路径了。
- [x] 9. `pnpm stack` 走查（见下）。
- [x] 10. 部署 live 前先问用户（`./deploy_all.sh` 会结束 live 上正在运行的会话）。部署前不要给 #33 的第 2 条会话（`ses_01M7JK5V6E6E3EHBTQSHDHEEJT`）发消息：重新回报只看最近一回合。
- [x] 11. live 上 #33 重新回报，核对结果（见下），写进会话总结。2026-11-19 只读查 live 库：第 2 条会话的第三次回报交上了 V3，来源 `/Users/alice/.claude/plans/issue-delightful-moon.md`，用户选了执行，#33 已完成。

实施记录（2026-11-17，协调记录在本机 `tmp/2026-11-17-plan-download/`）：

- 与上文不同的三处：API 指纹检查把 `AgentPlan` 算在内，加了 `API_VERSION`（55），「不加」的理由不成立；发给 Agent 的文字不提 `--force`（`vibench --help` 和被拦时的报错里有），走查里 claude 第一步就带了它，用户定的；两处例外目录只按路径字面判断，符号链接能指向别处，用户定为有意的简化（`kb/known-issues.md`）。
- 新的走查一步在 `kb/docs/acceptance-steps.md`「15C」。
- 第 10 步卡在本机：`deploy_all.sh` 的 `test:hosted` 里 WebKit 全部卡死（系统层的沙箱问题，不是代码），用户决定先不发布；第 10、11 步的做法记在 `kb/next-up.md`。后来本机恢复，已随之后的发布上线，第 10、11 步都已完成。

### 测试与验证

| PRD 验收标准 | 测试 |
|---|---|
| `vibench plan` 只给概况 | `apps/cli/test/commands.test.ts` 改 plan 那组：输出里没有正文、没有 `File:`、没有任何路径，有版本、状态、字数、批注和最后一行提示；`--version` 选中的版本、`--issue` 的标题行照旧。 |
| `plan show` | 同文件：正文原样（带首尾空白的正文逐字相同），`--json` 是接口的 `AgentPlan`。 |
| `plan download` 的写入和覆盖规则 | 同文件，`downloadPath` 指向测试自己的临时目录：不存在 → 建目录、写入；内容等于要的那一版 → 不写、说 already there；等于另一版 → 覆盖；都不等 → 退出码 1、文件不变；加 `--force` → 覆盖；`downloadPath` 为 null → 退出码 1。`args.test.ts`：`--force` 用在别处报错，`plan show|download` 的解析。 |
| 接口的 `downloadPath`、`sha256`，没有 `filePath` | `apps/server/test/agent-api.test.ts`：设备有 `vibenchHome` 时是 `<它>/issues/<被读 Issue 的 ID>/plan.md`，只有 `home` 时是 `<home>/.vibench/issues/…`，都没有时为 null；`--issue` 读别的 Issue 时用那个 Issue 的 ID；每一版的 `sha256` 等于正文的哈希；响应里没有 `filePath`。 |
| 会话说明那句 | `apps/server/test/follow-up-note.test.ts`：plan 的来源在 `~/.claude/plans/`（工作目录外）时，能交 plan 的新会话说明里有那句、版本号对、句子里没有路径；没有 plan、plan mode 会话、执行会话没有。 |
| 发给 Agent 的文字没有 plan 路径 | `packages/prompts/test` 和 `apps/server/test/agent-messages/` 的快照跟着改；另加一条：用来源是 `/Users/me/.claude/plans/x.md` 的 plan 渲染所有入口（会话说明、Reporter、验收、返工、Code Review、合并、rebase），结果里都不含这个路径。 |
| Reporter 能交的位置 | `apps/server/test/plan-as-issue-data.test.ts`「谁能交 plan」加几条，同时覆盖 `verifyReportFiles` 和 `stageReport`：`<根目录>/issues/<本 Issue>/plan.md` 收下；`<home>/.claude/plans/x.md` 收下；`<根目录>/issues/<别的 Issue>/plan.md`、`<根目录>/config.md`、`<home>/.claude/notes.md` 拒收；这两处的文件作为 `--artifact`、`--evidence`、`--report` 拒收；设备没有 `home` 时 `~/.claude/plans/` 不认。Reporter 提示词里列出这两个目录（`reporter-plan-flow.test.ts`）。 |
| #33 的情形，真实 claude | 按 `kb/docs/acceptance-steps.md` 用 `pnpm stack`（不用 dev 组），在 15B 后加一步「修订 plan mode 交的 plan」：① 初始「规划」、开 plan mode，交出 V1，记下 V1 的来源文件的哈希；② 新建空白会话、不开 plan mode，消息「这个 issue 的 plan 和现在的代码对一下，需要的话就修改，改完等我审阅」；③ 等 Reporter 结束。看到：会话说明里有那句；Agent 运行了 `plan download`、改的是 `<stack 的根目录>/issues/<Issue ID>/plan.md`；出现 V2「由 Reporter 从 …/issues/…/plan.md 交上」、等你审阅；V1 的来源文件哈希不变。Codex 能用时再用 Codex 走一遍 ②。模型没改出 V2 时查 Reporter 的命令和被拒说明，不放宽断言。 |
| #33 重新回报 | 部署后，先核对第 2 条会话仍是 `interrupted`、`autoResume: idle`、`turnCount` 1、没有新输入、没有正在运行的 Reporter。在 live 页面上打开 vibench #33 的第 2 条会话点「重新回报」（`POST /api/sessions/ses_01M7JK5V6E6E3EHBTQSHDHEEJT/report`）。看到 V3，来源 `/Users/alice/.claude/plans/issue-delightful-moon.md`，等你审阅。核对：新 Reporter 会话的命令里 `--plan` 是这个路径（`apps/server` 里 `pnpm -s session:inspect <Reporter 会话 ID> --db ~/.vibench/data/vibench.sqlite items --type tool_call --full`，只读）；V3 的正文与文件逐字相同（文件 32,250 字节，2026-11-17 查）。 |

### 风险与待定

- **Claude 的配置目录改过**（`CLAUDE_CONFIG_DIR` 或 Claude Code 的 plan 目录设置）时，plan mode 的文件不在 `~/.claude/plans/`，第二条例外认不到。只影响「原地改了 plan mode 文件」这种旧做法，新流程不依赖它。
- **Reporter 仍可能交错文件**：同一回合既下载改了 `issues/…/plan.md`，又另写了一份 plan。规则只说交「这一回合写好的 plan」；真遇到再在规则里补「下载的那份优先」。
- **同一个 Issue 两条会话同时改下载的文件**：两条能交 plan 的会话同时修订很少见；先下载的那份有没交的改动时，后一条的 `download` 会被拦下并说明，不会悄悄覆盖。
- **旧会话**：#33 的第 2 条会话这类在上线前创建的会话，说明是快照，没有新那句；用户给它们发消息让改 plan 时，Agent 可能还按旧习惯去改 plan mode 的文件——第二条例外正好兜住这种情况。
- **重新回报的前提**：部署会重启 live 的 Dispatcher。第 2 条会话 2026-11-16 已被空闲释放（`interrupted`、`autoResume: idle`），部署不改变它；部署后若状态变了，先查原因，不靠发新消息绕过（发新消息会让「最近一回合」变成新的回合）。
