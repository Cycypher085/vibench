---
created: 2026-11-12
tags:
  - prompts
  - packages
  - refactor
  - sessions
---

# 入口与按会话的拼装：每种会话收到什么，在一个入口里看得见

总 plan：[发给 Agent 的文字集中到一个包](index.md)，这是第 3 期。先读它的「共用概念」「必须保持不变的行为」。依赖第 2 期 [建包，搬入全部文字](prompts-package.md)：零件已经在包里。

## PRD

### 背景

第 2 期之后，文字只有一份了，但「哪种会话用哪段提示词、拼进哪些部分」的规则仍散在 Server 各处，有的还写了不止一遍：

- 初始会话的首条消息，真实启动时拼一遍，新建 Issue 的预览又拼一遍，Storybook 的假 Server 再拼一遍；
- 执行 plan 的第一条消息，联调检查为了核对又自己重建了一遍；
- 系统说明由会话说明、worktree 说明、子设备说明拼成，拼的地方在会话启动的流程里。

要回答「设计会话到底收到了什么」，仍要从启动流程一路追下去。

### 目标

- 每种「Agent 收到的东西」在包的入口有一个接口，读入口就知道有哪几种、各由哪些零件拼成。
- 每种会话的拼装规则在包里自己的模块中，只有一份；Server、预览、Storybook、联调检查都调用它。
- Server 只负责取值和调用入口，不再自己拼文字。

### 功能与交互

用户看不到变化：

- Agent 收到的所有文字与开工前录下的快照逐字相同。
- 新建 Issue 时看到的首条消息预览，和启动后真正发出的，出自同一处拼装；规划、设计、默认三种类型，带不带设计 skill，用 Claude 还是 Codex，有没有附件，都一致。
- 新建会话的模板草稿、合并弹层的预览、提示词页的预览不变。
- 重试、恢复照旧发会话上存的原文，不重新拼。
- **命令行的读命令说明只有一份**：会话说明里列的读命令，和 `vibench --help` 里列的读命令，现在是两套说法。改为同一张表：会话说明的文字不变，`--help` 里读命令的说明改成和会话说明一样（命令行自己的写命令说明、文件大小限制等照旧）。命令行随之升一个版本。

### 不做的事

- 不改措辞。
- 不改「什么时候开哪种会话」的业务决定（自动接力、排队、主分支持有都不动），只改文字在哪里拼。
- 不改会话上存的内容和时机。

### 验收标准

- [x] 逐字快照全部一致。
- [x] 入口文件列出所有种类的接口：初始会话（规划、设计、默认）、执行、合并、Code Review、验收、会话模板草稿、Reporter、系统说明、代发消息（发回、回答、继续）；每个接口的实现只是拼装，读得出用了哪些零件。
- [x] 新建 Issue 的预览和真实启动调用的是同一个接口；Storybook 的假 Server 也调用它。
- [x] 联调检查核对执行消息、发回和回答时，用的是包里的接口，不再自己重建。
- [x] Server 里除了取值和调用入口，搜不到拼提示词文字的代码。
- [x] `vibench --help` 里读命令的说明和会话说明里的逐条相同。
- [x] `kb/docs/agent-messages.md` 讲规则、指向包里的模块，不再逐字引用原文。

## Tech Design

跨期的决定见总 plan 的 Tech Design。第 2 期之后，文字和纯函数都在 `packages/prompts` 里，`src/index.ts` 是平铺导出；这一期把入口换成按种类的接口，把「用哪段、拼哪些」的规则收进包。

### 现状

拼装的决定散在这些地方（行号以 2026-11-12 的 master 为准，第 2 期之后会有偏移，动手前重新核对）：

| 决定 | 真实的地方 | 同一个决定在别处又做了一遍 |
|---|---|---|
| 初始会话的首条消息与 origin | `apps/server/src/domain/sessions/launch.ts` 约 92–99、139 行：重试用存下的原文；否则附件占位符 → 规划且关 plan mode 用规划提示词，设计用设计提示词（`designSkillsOn(selection?.agent ?? issue.agent, …)`），其余原文 | `domain/issues.ts` 约 155–171 行的新建 Issue 预览（同一套判断，取值优先用表单的输入）；假 Server `fake-server/sessions.ts` 的 `promptedBy` |
| 执行的第一条 | `launch.ts` 约 254–277 行：用正在执行的那一版；只有在交 plan 的设备上执行才带记录那句 | 提示词页的预览（`prompts.ts` 约 422–427 行，用最新一版、总带那句）；e2e `plan-review.ts` 的 `executionPrompt` |
| 合并的第一条 | `prompts.ts` 的 `PromptService.merge`，预览和启动都用它 | 假 Server `worktrees.ts` |
| 自动 Code Review、验收的第一条 | `sessions/service.ts` 约 1926–1930 行 | `session-templates.ts` 约 118–131 行（手动模板的草稿）；提示词页的预览 |
| 会话说明 | `launch.ts` 约 130 行（初始）、约 340 行（`prepareAppend`）调 `session-note.ts` 的 `composeSessionNote` | 提示词页的预览；假 Server 的 `composeSessionNote`；e2e `session-note.ts` |
| 系统说明的拼接 | `launch.ts` 约 388–391 行 `joinAppend(session.systemAppend, session.sessionNote)`；worktree 说明每次启动重新拼（`worktrees.ts` 约 447 行），子设备说明用快照（`sub-device.ts` 约 69 行） | 假 Server 合并会话的 `systemAppend` 是 null |
| Reporter 的第一条 | `reporter.ts` 约 132 行 → `prompts.ts` 的 `reporterPrompt`/`reporterValues`（读库和格式化混在一起） | 提示词页的预览；假 Server 的 `issueLocatorValues` |
| 回答、发回、权限、拒绝 | `agents/claude/adapter.ts`、`agents/codex/adapter.ts`，由 `service.ts` 的 `answerQuestion`、`revisePlan`、`decidePermission`、`declineRequest` 调 | 假 Server `plans.ts`、`questions.ts` 发的是中文占位文字；e2e 的核对 |
| `Continue.`、额度重置后继续 | `sessions/recovery.ts` 约 172 行、`service.ts` 约 333–348 行 | — |
| 会话模板草稿 | `session-templates.ts` 的 `render`（约 103–134 行） | 假 Server `session-templates.ts` |

另外，几处取不到值时的兜底文字各写各的：Server 用 `'None.'`，假 Server 有的用空串、`'(no replies)'`，总结没找到时两边的句子也不一样（第二份调研的表 1e）。这些兜底是 Agent 读到的文字，应当只有一份。

### 方案

包的入口按「Agent 收到的东西」给出四组接口；每种会话的规则在 `src/sessions/` 里各自一个模块；第 2 期的零件和默认文字不动。Server 改成「取值 → 调入口」：一个新文件专门从数据库取值、整理成包定义的输入类型；启动、预览、模板、接力、Reporter、适配层都只调入口。假 Server 和 e2e 用自己的数据组出同样的输入，调同一个入口。

入口（`packages/prompts/src/index.ts`，示意，名字以实现为准）：

```ts
// 会话启动时 Agent 收到的：首条消息，加上系统说明。启动、重试前的预览、各处预览都调它。
export function composeLaunch(input: LaunchInput): Launch;
type LaunchInput = { message: MessageInput; system?: SystemInput };
type MessageInput =
  | InitialInput     // kind 'initial'：规划 / 设计 / 默认；附件占位符；origin
  | ExecuteInput     // kind 'execute'
  | MergeInput       // kind 'merge'
  | ReviewInput      // kind 'review'
  | AcceptanceInput  // kind 'acceptance'
  | ReporterInput    // kind 'reporter'
  | ManualInput;     // kind 'manual'：用户写的原文，原样
interface Launch { text: string; images: SessionImage[]; origin: MessageOrigin | null; systemAppend: string | undefined }

// 系统说明的两块：会话说明；worktree 或子设备说明。会话上存的是拼好的这两块，重试原样用。
export function composeSessionNote(input: SessionNoteInput): string;
export function composePlacementNote(input: WorktreePlacement | SubDevicePlacement): string;

// 会话进行中 Server 发给 Agent 的文字：回答、发回、权限、拒绝、继续、额度重置后继续。
export function composeReply(input: ReplyInput): string;

// 新建会话的草稿（内置模板和用户的模板）。
export function composeDraft(input: DraftInput): Draft;

// 提示词页：每段提示词的默认文字、变量、示例；渲染与检查。各输入的值类型。
export { PROMPT_CATALOG, renderPrompt, checkPrompt, READ_COMMANDS };
export type { PromptValues, InitialInput, /* … */ };
```

`composeLaunch` 的实现就是一个按 `message.kind` 分到 `sessions/` 各模块的 `switch`，再用 `systemAppend` 把系统说明接上，读它就能看到每种会话由哪个模块拼。

关键决定：

- **每种输入带 `template?`**：用户在提示词页保存的那段文字，Server 用 `promptContent` 读出来传进来；没传就用包里的默认值。预览传正在编辑的文字。这样默认值的选择也在包里，假 Server 和 e2e 不用知道。
- **输入里放原始值，兜底文字由包加**：例如 `requesterReport: string | null`，为 null 时包写 `None.`；回复和工具调用传原始列表，由包格式化（`<reply>`、截断、`NO_REPLIES`）；Reporter 的「会话类型」叫法由包按 `source`、`purpose` 定。值的类型由包按每段提示词的变量表定义，Server 和假 Server 的取值函数都按这个类型返回，类型检查替它们对齐。
- **业务判断留在 Server**：能不能交 plan（`canSubmitPlan`）、设计 skill 是否生效、执行是不是在同一台设备、命令行路径在不在，这些是 Server 的事，作为布尔值或可空值传进来（例如 `ExecuteInput.transcriptPath` 在另一台设备上执行时为 null，`ReporterInput.plan`）。被否决：把 `canSubmitPlan` 搬进包（它同时管校验，是业务规则，不是文字）。
- **协议结构留在适配层**：Claude 的 `allow`/`deny` 响应、Codex 的错误结构仍由适配层组装，里面的文字一律调 `composeReply`。
- **会话上的快照语义不变**：首条消息、`origin`、`sessionNote`、子设备说明照旧在创建时存下；worktree 说明照旧每次启动重新拼（它依赖 worktree 当时的路径和分支）。`composeLaunch` 只负责拼，存什么、什么时候存仍由 Server 决定。
  重试和恢复不能把历史会话重新作为新输入交给默认模板选择逻辑；需要发送已存文字时直接沿用快照。第 2 期建立的「创建后修改提示词和 Issue，再重试／恢复」测试守住这一边界，自定义模板的实际消费路径也必须继续通过。
- **读命令只有一张表**：`READ_COMMANDS` 是 `{ usage, description }` 的列表，会话说明里的 `readCommands` 和命令行 `--help` 都从它生成。以会话说明现在的措辞为准（Agent 收到的文字不变），命令行帮助随之改。
- **包外只引用入口**：第 2 期平铺导出的零件，这一期结束时从 `index.ts` 去掉，包外还要用的只保留上面列出的几项。

### 数据变动

无。

### 逻辑变动

**`packages/prompts`**

- `src/sessions/`（新）：

  | 模块 | 负责 |
  |---|---|
  | `initial.ts` | 三种初始会话：附件占位符（`blocks/attachments.ts`）→ 规划关 plan mode 时用规划提示词、设计用设计提示词并代入 `pageFormat`、其余原文；给出 origin |
  | `execute.ts` | 执行提示词渲染，`transcriptPath` 为 null 时不带记录那句 |
  | `merge.ts` | 合并提示词渲染 |
  | `review.ts`、`acceptance.ts` | Code Review、验收提示词渲染，带兜底文字 |
  | `reporter.ts` | Reporter 提示词：格式化本回合的用户消息、回复、工具调用，会话类型的叫法，`reportUsage` 和第 1 期的交 plan 说明 |
  | `manual.ts` | 原样返回 |
  | `system.ts` | 会话说明（前面的会话、命令行用法、plan mode 提醒、最新 plan 那一行）、worktree 说明、子设备说明、两块的拼接 |
  | `replies.ts` | 回答、发回、权限、拒绝、`Continue.`、额度重置后继续；按 `agent`、`native`、`detached` 选文字 |
  | `drafts.ts` | 会话模板草稿：内置的返工、规划、设计（开 / 关设计 skill 两份）、验收、Code Review，和用户的模板 |

- `src/index.ts`：改为上面「方案」里的入口；去掉第 2 期的平铺导出。
- `src/blocks/cli-usage.ts`：加 `READ_COMMANDS`，`readCommands` 由它生成，输出逐字不变。

**Server**

- 新文件 `domain/prompt-inputs.ts`：从 `prompts.ts` 搬来读库取值的函数，改为返回包的输入类型——`initialInput`、`executeInput`、`mergeInput`、`reviewInput`、`acceptanceInput`、`reporterInput`、`sessionNoteInput`、`draftInput`。`prompts.ts` 只剩提示词的保存与读取（`PromptService`、`promptView`、`promptContent`、`ReporterSettingsService`），`PromptService` 的预览改为调 `prompt-inputs.ts` + `composeLaunch`。
- `sessions/launch.ts`：初始会话、执行、`prepareAppend` 改为 `composeLaunch`；删掉 `planned`/`designed` 的判断和 `composeSessionNote` 调用；系统说明的拼接用包的 `systemAppend`。
- `issues.ts` 的预览：用表单的输入组 `InitialInput`，调 `composeLaunch`，和启动同一个函数。
- `session-templates.ts` 的 `render`：调 `composeDraft`。
- `sessions/service.ts`：自动 Code Review、验收、合并、手动会话改为 `composeLaunch`；额度重置后继续改为 `composeReply`。`sessions/recovery.ts` 的 `Continue.` 同样。
- `reporter.ts`：`reporterInput` + `composeLaunch`。
- `agents/claude/*.ts`、`agents/codex/*.ts`：文字全部来自 `composeReply`，自己只组装响应结构。
- `session-note.ts`：只剩取值（`sessionNoteValues`、`followUpUsage`），并入 `prompt-inputs.ts` 或保留为它的一部分。
- 结束时 Server 里应搜不到提示词原文和拼文字的代码；`worktrees.ts`、`sub-device.ts` 只组 `WorktreePlacement`、`SubDevicePlacement`。

**Storybook 假 Server**：`fake-server/prompts.ts`、`sessions.ts`、`plans.ts`、`questions.ts`、`session-templates.ts`、`new-session.ts`、`submissions.ts`、`worktrees.ts`、`usage-limit.ts` 里拼文字的代码删掉，按假数据组出同样的输入，调 `composeLaunch`、`composeReply`、`composeDraft`。假 Server 仍自己算业务判断（例如能不能交 plan），这是它模仿 Server 的本分；`plans.ts`、`questions.ts` 不再发中文占位文字，发真实的回复文字。

**e2e**：`transcript-check.ts`、`codex-transcript-check.ts`、`session-note.ts`、`plan-review.ts`、`detached.ts` 按从会话和版本读到的事实组输入，调入口算出期望的文字；第 2 期留下的零件引用改为入口。`src/` 里只剩取事实和比对的代码。

**命令行**：`apps/cli/src/args.ts` 的 `USAGE` 里读命令那几行由 `READ_COMMANDS` 生成（命令行自己的写命令说明、限制说明照旧写在 CLI 里）；`apps/cli` 加 `@vibench/prompts` 为运行时依赖（`pnpm add`）；按 `apps/cli/AGENTS.md`「版本号」升版本号，dev 用 `pnpm --filter @vibench/cli build` 重新编译。

**文档**

- `kb/docs/agent-messages.md`：保留规则（原样发送、Server 拼的范围、origin、存在会话上），各节指向包里的模块和 `apps/server/test/fixtures/agent-messages/` 的快照，不再逐字引用原文；「相关文件」换成包的入口和模块。
- `kb/docs/server-api.md` 里逐字引用的提示词原文（「会话说明」「额度用完之后」「审阅 plan」附近）改为指向快照文件。
- `packages/prompts/AGENTS.md`：写明入口的四组接口，新增一种会话要做的事（加 `sessions/` 模块、在 `composeLaunch` 里加一支、加快照情形）。
- `apps/e2e/AGENTS.md`：核对的期望文字由入口算出。

### 实施步骤

- [x] 1. **入口和类型先写**：`index.ts` 的接口和各输入类型；包里每个 `sessions/` 模块先写单元测试（用第 2 期搬进来的零件测试做底）。
- [x] 2. **`sessions/` 各模块**，从 Server 现有逻辑原样搬过来。
- [x] 3. **Server 取值**：新建 `prompt-inputs.ts`，从 `prompts.ts`、`session-note.ts` 搬取值函数，返回包的输入类型。
- [x] 4. **Server 调入口**：启动、预览、模板、接力、合并、Reporter、恢复、额度、适配层逐处替换；每换一处跑快照测试。
- [x] 5. **假 Server**：改为调入口；`pnpm test:stories`。
- [x] 6. **e2e**：改为调入口；跑 e2e 的单元测试。
- [x] 7. **命令行**：`READ_COMMANDS`、`USAGE`、版本号、编译。
- [x] 8. **收紧入口**：去掉 `index.ts` 的平铺导出，包外编译不过的地方改为用入口。
- [x] 9. **文档**。
- [x] 10. **收尾**：根目录 `pnpm test --changed`、`pnpm typecheck`、`pnpm test:stories`；真实走查（见下）。提交按模块分，文档跟着各自的代码。

### 测试与验证

| PRD 验收标准 | 怎么验 |
|---|---|
| 快照全部一致 | 第 2 期录下的快照测试，不加 `-u` 全过，快照文件没有改动。快照测试里调 Server 内部函数的地方（Reporter、Codex 回复）跟着改调用，期望文件不动。 |
| 自定义模板与历史会话保持原行为 | 沿用第 2 期自定义提示词及重试／恢复用例：新会话使用账号修改后的模板，历史会话保留原 `prompt`、图片、`origin`、`sessionNote` 和子设备说明；恢复不重新注入新模板。worktree 说明按启动时的路径和分支单独验证。 |
| 入口列出所有种类、实现只是拼装 | 人工读 `index.ts` 和 `sessions/`；包的单元测试每个 `sessions/` 模块至少覆盖它的分支（例如 `initial.ts` 的三种类型 × 设计 skill × 附件）。 |
| 预览和启动同一个接口 | Server 测试：同一个 Issue，新建预览的文字等于启动后 `session.start` 的 `prompt`（规划关 plan mode、设计开 / 关 skill、Codex、默认，各一条）；假 Server 的新建 Issue 故事照常通过。 |
| e2e 用入口 | `grep` e2e 的 `src/` 里没有提示词原文，也没有自己拼的文字；e2e 单元测试通过。 |
| Server 里没有拼文字的代码 | 用几个代表性原句和拼接关键字（`renderPrompt(`、`joinAppend(`、`composeRevision(`）在 `apps/server/src` 里 `grep`，只应出现在调入口的地方。 |
| `--help` 与会话说明一致 | CLI 测试：`USAGE` 里每条读命令的说明等于 `READ_COMMANDS` 的；Server 的快照（会话说明）不变。 |
| 文档不再引用原文 | 人工看 `agent-messages.md`、`server-api.md` 的 diff。 |

**真实走查**（改了 Server 的会话启动路径）：`pnpm stack`，按 `kb/docs/acceptance-steps.md` 走：

- 第 4 步「创建 Issue，填验收标准」和其中「三种初始会话的补充核对」；
- 第 9 步「工作中重启 Dispatcher：自动恢复」（`Continue.`）；
- 第 14 步「回答 claude 的提问」；
- 第 15 步「审阅、发回和执行 plan」、第 15B 步「不用 plan mode 的规划」；
- 「worktree 合并（To Merge）」的「1. 没有冲突」；
- 「手动验收与 Code Review 模板走查」的「设计模板：开工后再出设计稿」；
- 有 Codex 时加「双 Agent 选择走查」。

每一步之后跑 `stack check-transcripts`，核对 claude 实际收到的和入口按同样输入拼出的一致。

### 风险与待定

- **快照覆盖不到的取值差异**：取值从 `prompts.ts` 搬到 `prompt-inputs.ts` 时，兜底改由包来加，取值处少传或多传一个 null，快照里没有的情形就拦不下。第 3 步完成后，对照第 2 期的覆盖表再看一遍有没有漏掉的分支，缺的先补快照（用第 2 期的代码录），再继续。
- **假 Server 的兜底会变**：兜底统一由包加之后，Storybook 里几处预览会和现在不一样（例如没有主会话时显示 `None.` 而不是空或 `{{requesterReport}}`）。这是向 Server 看齐，故事的断言要跟着改。
- **命令行版本**：升了版本号，dev 和 live 共用的 `~/.vibench/bin/vibench` 会在下次连上更新后的 Server 时升级，只升不降；只影响 `--help` 的文字，不影响命令。
- **和并行的工作冲突、编辑被格式化**：同第 2 期。
