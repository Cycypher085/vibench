---
created: 2026-11-12
tags:
  - prompts
  - packages
  - refactor
  - storybook
  - e2e
---

# 建包，搬入全部发给 Agent 的文字：一份正本，拷贝改为引用

总 plan：[发给 Agent 的文字集中到一个包](index.md)，这是第 2 期。先读它的「共用概念」「必须保持不变的行为」。依赖第 1 期 [Reporter 交 plan 的规则合成一条](reporter-plan-rule.md)：那一期改过的说明按改后的文字搬。

## PRD

### 背景

发给 Agent 的文字（提示词默认值、变量说明和示例值、命令行用法、Reporter 的交付说明、设计页面规范、附件占位符的写法、worktree 与子设备说明、发回和回答时加的引语、`Continue.` 等）现在散在 Server 的十来个文件里，和读数据库的代码混在一起，Storybook 和联调检查要用时只能整段抄过去。抄过去的没有任何东西核对，正本一改就悄悄过期。

### 目标

- 这些文字和渲染它们的规则在一个独立的包里，只有一份。
- Server、Storybook 的假 Server、联调检查直接引用这一份；原来抄的删掉。
- 这一期只搬家，不改结构上的拼装方式（那是第 3 期），也不改任何一个字。

### 功能与交互

用户看不到变化：

- Agent 收到的每条首条消息、系统说明、代发消息和 Reporter 提示词，与搬家前逐字相同。
- 提示词页显示的默认文字、变量说明、示例值、预览不变；用户改过的提示词照旧生效，「恢复默认」恢复的还是同样的文字。
- Storybook 里提示词页、新建 Issue 预览、合并弹层预览显示的文字，从此和真实 Server 一致（现在如果有偏差，以 Server 为准）。

### 不做的事

- 不重组拼装逻辑：哪种会话用哪段提示词、怎么取值，仍在 Server 原来的地方，第 3 期再收进入口。
- 不改措辞，不删看起来多余的文字。
- 不碰 Agent 协议的结构（例如 Claude 拒绝一次请求时的响应格式），只把里面的文字换成从包里取。

### 验收标准

- [x] 开工前录下的逐字快照，搬家后全部一致。
- [x] 提示词页的默认文字、变量和示例在 Server 与 Storybook 里一致，且都来自包里的同一份。
- [x] Storybook 的假 Server 和联调检查里，搜不到任何一段提示词或引语原文。
- [x] 包能在 Server（Node）、Storybook（浏览器）、联调检查和命令行（Bun）里引用。

## Tech Design

跨期的决定（包名、只引用入口、取值与拼装的分工、e2e 改为引用、外部原句的处理）见总 plan 的 Tech Design，这里不重复。

### 现状

文字本身大多已经是纯函数或常量，只是放在会读数据库的文件里（行号以 2026-11-12 的 master 为准，动手前重新核对）：

| 现在的位置 | 内容 | 搬家时的障碍 |
|---|---|---|
| `apps/server/src/domain/prompts.ts` | 9 段默认文字和它们的 `*_VARIABLES`、`*_SAMPLE`、`ACCEPTANCE_RULE_1..4`、`TEMPLATE_VARIABLES`/`TEMPLATE_SAMPLE`、`REQUIRED_VARIABLES`、`DEFAULTS`（标题、用途、内容、变量、示例是纯的，`issueValues` 读库）、`renderPrompt`、`checkPrompt`（抛 Server 的 `invalidRequest`）、`designPageFormat`、`designSkillsOn`、`executionValues`（纯）、`replyEnd`、`LOCATOR_*`、`NO_REPLIES`/`NO_TOOL_CALLS`、`summaryValue` 里的 `not found yet.` 两句 | 整个文件依赖 drizzle、`Tx`、`node:path`；和 `session-note.ts` 互相引用 |
| `domain/prompt.ts` | `composePrompt`（附件占位符）、`UNREFERENCED_ATTACHMENTS`、`CONTINUE_PROMPT`、`USAGE_LIMIT_CONTINUE_PROMPT` | 纯；`Delivered` 是从 `attachment-delivery.ts` 来的类型 |
| `domain/plan-review.ts` | `composeRevision`、`quoteBlock`、`EXECUTE_PREFIX`、`TRANSCRIPT_SENTENCE`；`composeExecutionPrompt` 没有生产调用，只有测试用 | `checkReview` 用 `Buffer` 和 `invalidRequest`，留在 Server |
| `domain/agent-access.ts` | `readCommands`、`cliUsage`、`FollowUpUsage`、`reportUsage`、`ReportHint`、第 1 期的三个常量、命令行不可用的那句 | 文件依赖 `node:crypto`、drizzle |
| `domain/session-note.ts` | `NO_EARLIER`、`ELSEWHERE`、`UNRECORDED`、`LINE_LIMIT`、`earlierLine`、`shownTitle`、`joinAppend` | `followUpUsage` 用 `posix.relative` 和库，留在 Server |
| `domain/worktrees.ts` | `composeWorktreeAppend` | 文件依赖 drizzle、`node:path` 等 |
| `domain/sub-device.ts` | `composeSubDeviceAppend`、`quote` | 同上 |
| `domain/question-answer.ts` | `answerText`（含 `listed`） | `checkSubmission` 是校验，留在 Server |
| `agents/claude/questions.ts`、`plans.ts`、`permissions.ts` | `DETACHED_ANSWER_INTRO`、`composeDetachedAnswer`、`questionsAsked`、`rejection`、`REJECTED_WITH_REASON`（与 `permissions.ts` 的 `REJECT_MESSAGE`/`REJECT_WITH_REASON_PREFIX` 是同一句）、`DETACHED_REVISION_INTRO`、`composeDetachedRevision`、`composePermission` | 纯；`composeDecision` 拼的是 Claude 的响应结构 |
| `agents/codex/adapter.ts`、`requests.ts` | Codex 的两句引语（和 Claude 的不同）、`answerMessage`（与 Claude 的 `questionsAsked` 同格式）、`unsupportedReason` 的几句 | 纯 |

包外的拷贝（第二份调研的结论）：

- **Storybook 假 Server**：`apps/web/src/storybook/fake-server/prompts.ts`（约 1000 行，默认文字、变量、示例、`renderPrompt`、`checkPrompt`、`DEFAULTS`、`cliUsage`/`readCommands`/`reportUsage`、设计页面规范、`TRANSCRIPT_SENTENCE`、`shownTitle` 都是逐字拷贝）、`worktrees.ts`（合并提示词和第三份填变量的正则）、`sessions.ts` 的 `SUB_DEVICE_NOTE`（**少了一行** rsync 路径带空格的说明）、`usage-limit.ts` 的继续原句。
- **e2e**：`apps/e2e/src/plan-review.ts`（`planRevision`、`executionPrompt`）、`detached.ts`、`session-note.ts`（会话说明和 `cliUsage`）、`codex-transcript-check.ts`、`transcript-check.ts` 的 `(No answer provided)`；`apps/e2e/test/` 里几处原句。
- **Dispatcher 的真实 claude 测试**：`apps/dispatcher/test/sdk-driver.real.test.ts` 抄了发回、执行、回答和引语，其中 `planRevision` 只按 `start` 排序，**已经和 Server 不一样**。
- **Server 自己的测试**：`agent-api.test.ts` 约 49–68 行手抄了整份 `cliUsage`；`usage-limit.test.ts`、`permission-request.test.ts`、`plan-review-requests.test.ts`、`question-answer.test.ts` 各抄了一句。

共享包的接法：`packages/connection` 用具名子路径导出，`packages/http` 用 `"."` 导出 `src/index.ts`；都继承 `tsconfig.base.json`（`allowImportingTsExtensions`、`verbatimModuleSyntax`），脚本是 `test: vitest run`、`typecheck: tsc -p tsconfig.json`。Server（Node 直接跑 `.ts`）、Web（Vite，没有 `@vibench` 别名，按 pnpm 链接解析）、e2e、Dispatcher（`bun build --compile` 已经能打包工作区包）都按 `workspace:*` 依赖。根目录 `pnpm test --changed` 按 `apps/*`、`packages/*` 自动发现包，依赖关系要写进各自的 `package.json` 才会带上下游。

### 方案

新建 `packages/prompts`（`@vibench/prompts`），把上表的文字原样搬进去，Server 和各处拷贝改为从它引用。这一期不重组拼装：Server 里「用哪段提示词、怎么取值」的代码留在原处，只把它用到的文字和纯函数换成从包里导入。动手前先录逐字快照，搬完逐字对上。

关键决定：

- **先录快照，再搬家**。快照是这次重构唯一的判据，必须用搬家前的代码录：
  - 放在 Server 的测试里（`apps/server/test/agent-messages/`），尽量经公开的路径取文字：经测试 harness 启动会话、在假 Dispatcher 上截下 `session.start` 的 `prompt`、`images`、`systemAppend` 和消息的 `origin`，以及 `session.send`、请求回复里的文字；经 HTTP 取预览、会话模板草稿、提示词页的预览。没有公开路径的（Reporter 提示词、Codex 的回复），直接调用现在的 Server 函数；第 3 期函数改名时只改调用，不动快照文件。
  - 用 vitest 的 `toMatchFileSnapshot` 写到 `apps/server/test/fixtures/agent-messages/<区域>/<情形>.txt`，一种情形一个文件；会话 ID、Issue ID 这类随机值替换成占位符。
  - 这些文件同时是「每种会话收到什么」的可读目录，第 3 期的文档指向它。
- **第 2 期的入口先做平铺导出**：`src/index.ts` 按分组（默认文字、渲染、零件）重新导出各模块；第 3 期把它换成按种类的接口。`package.json` 只导出 `"."`，不开子路径，免得包外从一开始就依赖内部文件。
- **包里不出现 Node 专用的东西**：不引用 `node:*`，不用 `Buffer`。用到它们的（`followUpUsage` 的 `posix.relative`、`summaryValue` 的 `posix.join`、`checkReview` 的 `Buffer.byteLength`）是取值或校验，留在 Server。包里加一个边界测试，扫描 `src/` 里的 `node:` 和 `Buffer`，照 `packages/http/test/boundaries.test.ts` 的做法。
- **包不抛 Server 的错误**：`checkPrompt` 改成返回问题说明（`string | null`），Server 和假 Server 各自把它包成自己的错误。文字不变。
- **重复的句子合成一份，只在逐字相同时**：Claude 的 `REJECTED_WITH_REASON` 和 `REJECT_MESSAGE` + `REJECT_WITH_REASON_PREFIX`、Claude 的 `questionsAsked` 和 Codex 的 `answerMessage`、各处的 `'None.'`，逐字相同就合成一个常量；不相同（例如 Claude 和 Codex 的引语）就各留一份，名字写明是哪个 Agent 的。
- **`composeExecutionPrompt` 删掉**：它是没有生产调用的旧拼法，却是唯一和 Claude Code 录下的原文（`clear-context-first-message.json`）比对的函数。改为用生产路径（执行提示词默认值 + `executionValues` 渲染）去比对那份录音，比对测试搬进包里。
- **外部原句只在包的测试里留一份**：执行消息、拒绝原句、额度重置后继续的原句、「Questions asked」格式，是要和 Claude Code 本身逐字一致的，它们在测试里的字面值或录音是外部依据，不算重复，但只留在包的测试里一处；Server 测试里的其他手抄改为引用包的常量（措辞改动由快照拦下）。
- **Claude 响应的结构留在适配层**：`composeDecision` 拼的是 Claude 的 `allow`/`deny` 结构，这一期留在 `agents/claude/questions.ts`，里面的文字从包里取。

### 数据变动

无。数据库、协议、Web 与 Server 的接口都不变，不加 `API_VERSION`。

### 逻辑变动

**新包 `packages/prompts`**

- `package.json`：`name: @vibench/prompts`，`type: module`，`exports: { ".": "./src/index.ts" }`；依赖 `@vibench/connection`（附件占位符、页面白名单）、`@vibench/http`、`@vibench/protocol`（只用类型），用 `pnpm add` 加；开发依赖照 `packages/http`（`typescript`、`vitest`、`@types/node`）。脚本 `test`、`typecheck` 同上。
- `tsconfig.json` 继承 `../../tsconfig.base.json`，包含 `src`、`test`；照 Server 打开 `erasableSyntaxOnly`（Node 直接跑源码）。
- `AGENTS.md`：包的规则（纯函数、不引用 Node 专用模块、发给 Agent 的文字只在这里、包外只引用入口、改措辞要同时更新快照和 `kb/docs/agent-messages.md`）。
- `src/` 结构：

  | 模块 | 从哪里来 |
  |---|---|
  | `render.ts` | `PromptValues`、`VARIABLE`、`renderPrompt`、`checkPrompt`（返回说明）、`NONE`（`'None.'`） |
  | `defaults/<key>.ts`，每段提示词一个：`planning`、`design`、`execute`、`merge`、`session-note`、`rework`、`reporter`、`review`、`acceptance` | 默认文字、变量、示例、必需变量；`ACCEPTANCE_RULE_*` 跟着验收 |
  | `catalog.ts` | 原 `DEFAULTS` 去掉 `issueValues`：每段提示词的标题、用途、默认文字、变量、示例、必需变量，按提示词页的顺序 |
  | `blocks/attachments.ts` | `composePrompt`、`UNREFERENCED_ATTACHMENTS`；`Delivered` 改为在这里定义的输入类型，Server 的 `attachment-delivery.ts` 引用它 |
  | `blocks/resume.ts` | `CONTINUE_PROMPT`、`USAGE_LIMIT_CONTINUE_PROMPT` |
  | `blocks/design-page.ts` | `DESIGN_PAGE_FORMAT_SKILL`、`DESIGN_PAGE_FORMAT_SPEC`、`designPageFormat`、`designSkillsOn` |
  | `blocks/execution.ts` | `TRANSCRIPT_SENTENCE`、`executionValues`（入参改成只要 `issue` 的 id、序号、标题） |
  | `blocks/plan-review.ts` | `composeRevision`、`quoteBlock` |
  | `blocks/answers.ts` | `answerText`、`listed`，以及合并后的「Questions asked」列表 |
  | `blocks/claude-replies.ts` | Claude 的两句引语、`composeDetachedAnswer`、`composeDetachedRevision`、拒绝原句、`composePermission` 的文字部分 |
  | `blocks/codex-replies.ts` | Codex 的两句引语、`unsupportedReason` 的几句 |
  | `blocks/cli-usage.ts` | `readCommands`、`cliUsage`、`FollowUpUsage`、命令行不可用的那句 |
  | `blocks/report-usage.ts` | `reportUsage`、`ReportHint`、第 1 期的 `DESIGN_FILES`、`PLANNING_PLAN_FILE`、`PLAN_RULE` |
  | `blocks/session-note.ts` | `earlierLine` 和它的几个常量、`shownTitle`、`joinAppend` |
  | `blocks/worktree.ts` | `composeWorktreeAppend` |
  | `blocks/sub-device.ts` | `composeSubDeviceAppend`、`quote` |
  | `blocks/reporter.ts` | `replyEnd`、`LOCATOR_*`、`NO_REPLIES`、`NO_TOOL_CALLS`，以及 `reporterValues` 里格式化回复（`<reply>…</reply>`）、工具调用、会话类型（`sessionKind` 那几种叫法）的纯函数部分 |
  | `blocks/summary.ts` | 总结还没找到时的两句 |
  | `index.ts` | 按上面的分组平铺导出 |

  `isBlank` 是 `shownTitle` 要用的。把它从 `apps/server/src/domain/text.ts` 搬进包（`src/text.ts`），Server 的 `text.ts` 改为从包里重新导出，不另写一份。

**Server**（`apps/server`，`pnpm add @vibench/prompts@workspace:*`）

- `domain/prompts.ts`：删掉搬走的文字和纯函数，改为从包导入；保留取值（`templateValues`、`designValues`、`acceptanceValues`、`reviewValues`、`mergeValues`、`reporterValues` 里读库的部分、`summaryValue`）、`PromptService`、`promptView`、`promptContent`、`ReporterSettingsService`。`DEFAULTS` 只剩每段提示词的 `issueValues`，其余从包的 `catalog` 取。`checkPrompt` 的调用处把返回的说明包成 `invalidRequest`。
- `domain/prompt.ts`、`domain/plan-review.ts`（除 `checkReview`）、`agents/claude/plans.ts`、`agents/claude/permissions.ts` 里的文字搬走；文件只剩适配和校验的，或整个删掉（`prompt.ts` 搬空就删，引用处改为引用包）。
- `domain/agent-access.ts`、`session-note.ts`、`worktrees.ts`、`sub-device.ts`、`question-answer.ts`、`agents/claude/questions.ts`、`agents/codex/adapter.ts`、`agents/codex/requests.ts`：文字和纯函数改为从包导入。`prompts.ts` 和 `session-note.ts` 互相引用的问题随之消失。
- Server 测试里手抄的 Server 自己的措辞改为引用包的常量；纯文字函数的单元测试（`plan-review.test.ts` 的 `composeRevision` 部分、`question-answer.test.ts` 的文字部分、`prompt.test.ts`、`design-prompt.test.ts` 的默认文字和页面规范部分）搬进包的 `test/`，用到的录音（`plan-annotations.handwritten.json`、`clear-context-first-message.json`、`chat-about-this.json`）只给它们用的跟着搬，Server 还有别的测试用的就留在 Server、包的测试从相对路径读。

**Storybook 假 Server**（`apps/web`，`pnpm add @vibench/prompts@workspace:*`）

- `fake-server/prompts.ts`：删掉所有拷贝的文字、变量、示例、`renderPrompt`、`checkPrompt`、`DEFAULTS` 的标题和用途、`cliUsage`、`readCommands`、`reportUsage`、设计页面规范、`TRANSCRIPT_SENTENCE`、`shownTitle`，改为从包导入；它自己的取值（按假数据算变量）这一期不动，第 3 期再收。
- `fake-server/worktrees.ts`：删 `MERGE_PROMPT_DEFAULT` 和 `renderMergePrompt` 里的正则，改用包的默认文字和 `renderPrompt`。
- `fake-server/sessions.ts`：`SUB_DEVICE_NOTE` 改为调用包的 `composeSubDeviceAppend`（补上那一行）。
- `fake-server/usage-limit.ts`：改用 `USAGE_LIMIT_CONTINUE_PROMPT`。

**e2e 和 Dispatcher 测试**

- `apps/e2e`（`pnpm add @vibench/prompts@workspace:*`）：`src/plan-review.ts`、`detached.ts`、`session-note.ts`、`codex-transcript-check.ts`、`transcript-check.ts` 里的文字改为从包导入；删掉文件头「独立写一份」的说明。`test/` 里的原句同样改为引用。
- `apps/dispatcher`（开发依赖）：`test/sdk-driver.real.test.ts` 抄的发回、执行、回答和引语改为从包导入，顺带修掉排序和 Server 不一致的问题。
- `apps/e2e/src/hosted-changes.ts`：把 `packages/prompts/**` 加进「日常开发」那条规则（不触发托管检查）。

**文档**

- `apps/e2e/AGENTS.md`「不引用 Server 的代码」那条改为：接口类型仍按文档另写；Server 发给 Agent 的文字从 `@vibench/prompts` 引用，核对的是 claude 实际收到的和包按同样输入拼出的是否一致。
- `apps/server/AGENTS.md` 第 5 行「Web 的假 Server 和 e2e 的检查都照它手写」补一句：发给 Agent 的文字除外，它们从 `@vibench/prompts` 引用。
- 根目录 `AGENTS.md` 的模块表加一行 `packages/prompts`；「用户写的内容原样发送」那条写明 Server 拼的文字都在这个包里。
- `kb/docs/agent-messages.md`「相关文件」改为指向包里的模块。

### 实施步骤

- [x] 1. **录快照**：在 Server 写快照测试，覆盖下面「快照覆盖」里的全部情形，用现在的代码录下（`pnpm test test/agent-messages -u`），单独提交。之后除非有意改措辞，不再加 `-u`。
- [x] 2. **建包**：目录、`package.json`、`tsconfig.json`、`AGENTS.md`、边界测试。根目录配置和锁文件的改动单独提交，说明里写原因。
- [x] 3. **搬零件和默认文字**：按「逻辑变动」的模块表搬，包的单元测试跟着搬。每搬一组，跑包的测试和 Server 的快照测试。
- [x] 4. **Server 改为引用**：删掉 Server 里的原文，改导入；`checkPrompt` 的包装；`isBlank` 的重新导出。快照全过。
- [x] 5. **Storybook 假 Server 改为引用**，跑 `pnpm test:stories`（新建 Issue 页是核心页面）。
- [x] 6. **e2e 和 Dispatcher 测试改为引用**；`hosted-changes.ts` 加规则。
- [x] 7. **文档**：见「逻辑变动」的文档一节。
- [x] 8. **收尾**：根目录 `pnpm test`（改了锁文件，`--changed` 自己会跑全部）、`pnpm typecheck`；按「测试与验证」核对。提交按模块分：包、Server、Web、e2e 和 Dispatcher 测试、文档跟着各自的代码。

### 测试与验证

**快照覆盖**（第 1 步录下，第 2、3 期都靠它）：

| 区域 | 情形 |
|---|---|
| 初始会话 | 规划（开 / 关 plan mode）、设计（Claude 开设计 skill、Claude 关、Codex）、默认；描述里引用附件、有没引用的附件、原生图片；带额外验收要求 |
| 后续会话 | 执行（同一台设备带记录那句、另一台设备不带）、合并（worktree Issue）、自动开的 Code Review 和验收 |
| 新建会话 | 内置模板草稿：返工、规划、设计（两份）、验收、Code Review；用户自建模板 |
| 账号自定义提示词 | 9 段可编辑提示词分别保存带可识别标记的自定义内容，经实际消费路径取结果：首条消息、Reporter、系统说明或模板草稿；同时核对预览。覆盖自定义设计提示词省略 `pageFormat`、用户文字首尾空白及字面 `{{issueId}}` 不被二次渲染；不能只测默认值或只测提示词页 |
| 历史会话重试与恢复 | 先创建会话并记录发出的文字及存储字段，再修改账号提示词、Issue 描述与配置，分别重试和恢复；核对 `prompt`、`promptImages`、`origin`、`sessionNote` 和子设备说明仍沿用原值，新会话使用修改后的值。worktree 说明按每次启动时的路径和分支重新生成，单独核对，不断言它冻结不变 |
| 系统说明 | 会话说明（第一条会话、有前面的会话、记录在别的设备、有最新 plan、开 plan mode）、worktree 说明、子设备说明、两者与会话说明拼在一起 |
| Reporter | 来源 start（默认、规划、设计）、manual、execute、review、acceptance、merge；没有回复和工具调用时；命令行不可用时 |
| 代发消息 | Claude：回答提问（进程在等、detached）、发回 plan（原生在等、原生 detached、Reporter 交的）、权限拒绝（带 / 不带理由）；Codex：回答、发回（原生 detached、Reporter 交的）、不支持的请求；`Continue.`；额度重置后继续 |
| 预览 | 新建 Issue 的首条消息预览（三种类型）；提示词页 9 段的示例预览和按 Issue 的预览；合并弹层预览 |

| PRD 验收标准 | 怎么验 |
|---|---|
| 快照全部一致 | 第 4 步后 `apps/server` 里 `pnpm test test/agent-messages` 不加 `-u` 全过；`git status` 里快照文件没有改动。 |
| 自定义提示词和会话快照语义不变 | 上述自定义提示词快照及重试／恢复行为测试在搬家前建立，通过真实 Server 启动和恢复路径截取发送结果；第 2、3 期持续运行。恢复路径没有重新发送首条消息时，核对存储原文未变、恢复命令未重新注入新模板，不能为比对而改变恢复行为。 |
| 提示词页 Server 与 Storybook 一致、都来自包 | Server 的 `prompts.test.ts`、假 Server 的提示词页故事照常通过；`grep` 假 Server 里没有默认文字的原句。 |
| 假 Server 和 e2e 里搜不到原文 | 用几个有代表性的原句（`Implement the following plan`、`You are the Reporter`、`This is a design session`、`When you need the background of this issue`、两种引语的开头）在 `apps/web/src`、`apps/e2e`、`apps/dispatcher/test` 里 `grep`，只应在 `packages/prompts` 里找到。 |
| 四处都能引用 | 根目录 `pnpm typecheck` 通过；`pnpm test:stories` 通过（浏览器里加载包）；e2e 的单元测试通过；`pnpm --filter @vibench/dispatcher build` 编译通过。 |

只是搬家、快照逐字对上，不走 `pnpm stack` 的真实走查；真实走查放在第 3 期（拼装的位置变了）。

### 风险与待定

- **快照要覆盖得够全**：漏掉的情形搬错了也拦不下。第 1 步写完后，对照 `kb/docs/agent-messages.md` 的每一节核一遍覆盖表，缺的补上再录。
- **`toMatchFileSnapshot` 第一次会自动写文件**：之后的运行如果某个快照文件不存在，它也会静默写出来、不报错。快照测试里加一条：列出的情形与目录里的文件一一对应，多出或缺少都失败。
- **改锁文件会跑全部测试，Web 加依赖可能触发托管检查**：`hosted-changes.ts` 对 Web 依赖的规则要看一下；它说要跑就跑一次 `pnpm test:hosted --changed`。
- **和并行的工作冲突**：这一期改到 Server 的十来个文件，master 上别的会话也在改 Reporter、提示词。开工前确认没有别的会话在改这些文件；一期做完尽快合入，不拖。
- **编辑会被格式化**：在这台机器上用 Claude Code 的 Edit/Write 改 `apps/server`、`apps/web` 的 `.ts`，格式化钩子会重排整个文件，diff 会混进无关改动；用替换脚本改这些文件。
