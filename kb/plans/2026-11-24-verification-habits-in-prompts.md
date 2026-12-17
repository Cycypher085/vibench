---
created: 2026-11-24
tags:
  - prompts
  - verification
  - code-review
  - rework
---

# 产品提示词补四处验证习惯：执行留证据、验证写明提交、返工先复现并计次、Code Review 分级

来由：[读验证文章之后的总结](../notes/verification-article-summary.md)「产品的提示词」四条，用户全部采纳。

## PRD

### 背景

Vibench 发给 Agent 的默认提示词里，和「怎么确认做对了」有关的地方有四个缺口：

1. **做事的会话没被要求留证据。** 验证会话被要求复用做事会话的证据，Reporter 也按「有没有证据」判这一回合验没验，但执行 plan 的会话只收到 plan 原文，没人告诉它结束时要交代验了什么。
2. **验证报告不说验的是哪一份代码。** 验证之后又有提交时，看报告分不出结论还算不算数。改动里删掉、跳过的测试，Agent 很少主动说。
3. **返工只要求先找原因。** 没要求先让问题重现，也不知道这是第几次返工。同一个问题修了几次还不过，多半是需求或验收标准本身有问题，这时该停下来问用户，现在的提示词不会让它停。
4. **Code Review 的发现不分轻重。** 必须改的、小问题、这次改动之前就有的问题混在一份报告里，用户得自己分。也没有要求看「这次改动有没有测试守着」。

### 目标

四段默认提示词各加一两句，让新会话默认带上这四个习惯。只加核心规则，不写具体怎么测：那是用户项目自己的说明该管的。

### 功能与交互

下面的英文是拟加的原文，实现时可以调整措辞，意思不变。

**1. 执行 plan 的提示词：结尾交代验了什么**

在 plan 原文和「规划会话记录在哪」那一句之后，另起一段：

> When you finish, end your last reply with: what you ran to check the work and what it showed, what you did not verify, and the commit that holds the work (or that it is not committed).

- 在另一台设备上执行时（没有「规划会话记录」那一句）同样带这一段。
- 用户决定放在执行提示词里，不放会话说明：默认的执行提示词不再和终端里 Claude Code 执行 plan 的消息逐字相同，开头到 plan 原文仍然相同，后面多这一段。时间线上这条消息看得到这一段。
- 不走 plan 的初始会话、手动新建的会话不经过执行提示词，这次不覆盖。

**2. 验证提示词：写明验的是哪个提交，单列被动过的测试**

在「报告怎么写」那一步加两句：

> State at the top of the report the commit you verified (`git rev-parse --short HEAD`) and whether the working directory had uncommitted changes.
>
> List separately every test this issue's changes deleted, skipped or loosened and every change to test configuration, each with whether its reason holds. This list alone does not change the verdict.

- 第二句只要求列出来，不改变通过与否的判法：判的仍然是用户看得到的行为。列出来是给用户看的。

**3. 返工模板：第几次返工、先复现、第三次起先回看**

- 开头加一句这是第几次返工：`This is rework #{{reworkNumber}} of the issue.` 次数按这个 Issue 里用返工模板开的会话来数，这一条算在内。
- 「动手前先找原因」改成先复现：

  > Reproduce each problem and find its cause before you change anything; where a test can show the problem, write that failing test first.

- 加一段第三次起的规则（用户选的做法：先回看，找不到新原因就停）：

  > From the third rework on, first write down what each earlier rework changed and why the problem was still there (the earlier sessions are listed in your system instructions). Go on only if you find a cause they missed. Otherwise do not try another fix: report what blocks the work and what the user needs to decide.

- 结尾的报告加上「怎么复现的」。
- 模板里没有条件判断，第三次起的规则每次返工都在文字里，由 Agent 按次数判断适不适用。
- 返工模板是新建会话时填进输入框的草稿，用户发出前可以改、可以删掉这几句；`reworkNumber` 是一个新变量，用户自己的会话模板也能用。

**4. Code Review 提示词：看有没有测试守着，发现分三级**

- 审查范围加一项：改动的行为有没有一条「没有这次改动就会失败」的测试。
- 报告里每条发现标一级：

  > Label each finding must fix, minor or pre-existing. A pre-existing problem was there before this issue's changes: report it, do not fix it and do not count it against the change.

- 分级只写在报告正文里。卡片、动态、回报的结构都不变。

**对已有内容的影响**

- 只影响之后新建的会话。已经开始的会话，首条消息存在会话上，重试和恢复发的是原文。
- 在提示词页保存过自己版本的账号，继续用自己保存的，不会被改；点「恢复默认」才拿到新的。live 上现在没有保存过的提示词（2026-11-24 查过），发布后新会话直接用新的默认。
- 提示词页的默认文字和预览跟着变；返工和会话模板的变量表多一个 `reworkNumber`。

### 不做的事

- 不做自动返工和次数上限（`kb/todo.md` 里那一条）：这次只让 Agent 知道是第几次、第三次起先回看。以后做自动返工时沿用同一个数法。
- 不把「验的是哪个提交」做成结构化的字段，不做「验证之后又有提交就提示过期」。
- 不在卡片上按分级计数，不做「原来就有的问题一键转成 Issue」。
- 不改会话说明、Reporter、合并、规划、设计的提示词。
- 不替保存过自定义提示词的账号合并新句子。
- 不用历史 Issue 重放来评估新提示词（总结笔记「改之前先定怎么判断改好了」）。这次用下面的走查确认新句子起了作用。

### 验收标准

1. 执行一个 plan：新会话第一条消息在 plan 之后有那一段；会话最后一条回复写了跑了什么和结果、没验证什么、提交。
2. 在另一台设备上执行 plan：消息里没有「规划会话记录」那句，有新加的那一段。
3. 一次 Agent 验证：报告开头写了验的提交和工作目录有没有未提交的改动；改动里删了或跳过了测试时，报告单独列出并写了理由站不站得住，结论不因为这一列而变。
4. 第一次返工：草稿里写着 `rework #1`；Agent 先复现问题再改，报告里有怎么复现的。
5. 同一个 Issue 第三次返工：草稿里写着 `rework #3`；Agent 先写出前两次各改了什么、为什么没过，再决定继续修还是停下报告。
6. 一次 Code Review：报告里每条发现标了三级之一，「原来就有的」没有被改；报告说了改动有没有测试守着。
7. 提示词页里，执行、验证、返工、Code Review 四段的默认文字是新的；保存过自己版本的那一段不变。
8. 已经在跑的会话重试或恢复，发的还是原来的首条消息。

## Tech Design

### 现状

- 默认文字在 `packages/prompts/src/defaults/`：`execute.ts`（`EXECUTE_PROMPT_DEFAULT`）、`verification.ts`（`VERIFICATION_PROMPT_DEFAULT`）、`rework.ts`（`REWORK_PROMPT_DEFAULT`）、`review.ts`（`REVIEW_PROMPT_DEFAULT`）。渲染是一次性的变量替换（`src/render.ts`），没有条件。
- **执行**：`EXECUTE_PROMPT_DEFAULT = 'Implement the following plan:\n\n{{plan}}{{planTranscriptNote}}'`。`blocks/execution.ts` 的注释、`packages/prompts/AGENTS.md`「要和 Claude Code 自己的输出逐字一致的原句」、`kb/docs/agent-messages.md`（「Server 代发的整条消息」表的执行一行、「初始会话与执行提示词」最后一段）都写着默认渲染与终端逐字相同；`packages/prompts/test/execution.test.ts` 第一条用例对着录音核对整条消息。
- **返工**是会话模板的草稿：`composeDraft({ kind: 'rework', facts })`，变量来自 `TemplateFacts`（`blocks/facts.ts`）和 `templateValues`，变量表是 `defaults/template.ts` 的 `TEMPLATE_VARIABLES`（返工、用户自己的模板、规划、设计共用）。Server 在 `apps/server/src/domain/prompt-inputs.ts` 的 `templateFacts` 取值，新建 Issue 表单用 `UNSAVED`；Storybook 的假 Server 在 `apps/web/src/storybook/fake-server/prompts.ts` 有同名的两处。
- **第几次**现在只有验证和 Code Review 有：`verificationInput` 数 `submissions`，`reviewInput` 数 `source = 'review'` 的会话。会话表有 `templateId`（`apps/server/src/db/schema.ts`，API 74 起；更早的会话是 null），`domain/session-names.ts` 按它给会话的名字编号。Web 的返工入口（待你处理的【返工】、新建会话选返工模板）都以 `REWORK_TEMPLATE = 'rework'` 开会话。
- **变量属于接口**：`apps/server/src/http/api-contract.ts` 里记着提示词的变量（`promptVariables`）。现在 `API_VERSION = 75`。
- 发出去的逐字样子有快照：`apps/server/test/fixtures/agent-messages/` 的 `follow-up/execute-*.txt`、`follow-up/verification*.txt`、`follow-up/review.txt`、`templates/rework.txt`、`templates/verification.txt`、`templates/review.txt`、`history/execute-retry.txt`、`previews/prompts-*.txt` 等。
- 用户保存的提示词是 `prompts` 表的一行，原样保存；没有行就用默认。

### 方案

只改四段默认文字，加一个模板变量 `reworkNumber`。不加新的会话种类、入口或条件渲染。

关键决定：

- **执行的那一段写进 `EXECUTE_PROMPT_DEFAULT` 末尾**（用户决定）。被否决的：放进会话说明，能覆盖所有做事的会话、保住与终端逐字相同，但用户选了只动执行提示词。后果是「逐字相同」降为「到 plan 原文和记录那一句为止逐字相同」，相关的测试和文档一起改。
- **返工的次数用一个普通变量加固定文字**，不做「第三次才出现的一段」。被否决的：像 `planTranscriptNote` 那样由包按次数拼出或省略一段。那样草稿里前两次看不到这条规则，用户也没法在提示词页改它的措辞；固定文字多三行，但所见即所发。
- **次数数「用返工模板开的会话」**，不数失败的验证。用户不经验证直接返工也是一次返工；验证失败后不返工、改走别的会话不算。数法复用 `session-names.ts` 判断一条会话属于哪种模板的规则，和名字的编号一致。
- **验证提示词不加基准提交的变量**。「这个 Issue 的改动」由验证会话从做事会话的记录和 `git log` 认，和 Code Review 在没有基准提交时的做法一样。加变量要多一处取值，主分支 Issue 也没有基准提交。
- **分级不进数据结构**：Code Review 报告是 Reporter 用 `--review-report` 交的 Markdown 文件，没有按条的结构。

### 数据变动

- 没有表结构变化，没有迁移。
- `TemplateFacts` 加 `reworkNumber: number`；`TEMPLATE_VARIABLES` 和 `TEMPLATE_SAMPLE` 各加一项（示例值 `'1'`）。
- `API_VERSION` 75 → 76：会话模板的变量表多一项，返工、执行、验证、Code Review 的默认文字和预览变了。

### 逻辑变动

**`packages/prompts`**

- `src/defaults/execute.ts`：`EXECUTE_PROMPT_DEFAULT` 在 `{{planTranscriptNote}}` 之后加 `\n\n` 和 PRD 第 1 条的那一段。把这一段提成一个导出给本包测试用的常量（像 `TRANSCRIPT_SENTENCE` 那样放在 `blocks/execution.ts`），注释写明它不是终端的原话。
- `src/blocks/execution.ts`：开头的注释改成「到 plan 和记录那一句为止与终端逐字相同，之后是 Vibench 加的一段」。
- `src/defaults/verification.ts`：第 4 步加 PRD 第 2 条的两句。
- `src/defaults/rework.ts`：第一行之后加 `This is rework #{{reworkNumber}} of the issue.`；第 2 步的「Find the cause…」换成先复现的那一句，后面加「From the third rework on…」一段；第 5 步的报告加 how you reproduced each problem。文件开头的注释补一句次数怎么来。
- `src/defaults/review.ts`：第 2 步的审查范围加测试那一项；第 4 步加分级的两句。
- `src/defaults/template.ts`：`TEMPLATE_VARIABLES` 加 `{ name: 'reworkNumber', description: '这是 Issue 的第几次返工：用返工模板开的会话数，加上正要开的这一条，从 1 开始' }`，`TEMPLATE_SAMPLE` 加 `reworkNumber: '1'`。
- `src/blocks/facts.ts`：`TemplateFacts` 加字段，`templateValues` 代入（转成字符串）。

**`apps/server`**

- `src/domain/prompt-inputs.ts`：`templateFacts` 加 `reworkNumber`：这个 Issue 里属于返工模板的会话数加一。「属于返工模板」用 `session-names.ts` 里判断会话种类的那个函数，不另写一套；`UNSAVED` 里是 1。
- `src/http/api-contract.ts`：记下 API 76（模板变量加 `reworkNumber`）；`packages/connection/src/version.ts` 的 `API_VERSION` 改成 76；根目录 `pnpm api:contract --record --base HEAD`。

**`apps/web`**

- `src/storybook/fake-server/prompts.ts`：`templateFacts` 和 `UNSAVED` 加 `reworkNumber`（假数据里按场景里的会话数，或固定 1）。

**文档**（和代码同一个提交）

- `kb/docs/agent-messages.md`：「Server 代发的整条消息」表的执行一行、「初始会话与执行提示词」最后一段改成新的规则；讲返工模板的那一段补次数和第三次起的规则。
- `kb/docs/server-api.md`：「提示词」「会话模板」的变量表加 `reworkNumber`；返工、验证、Code Review 默认内容的描述各补一句；「Web 接口版本」记 API 76。
- `packages/prompts/AGENTS.md`：「要和 Claude Code 自己的输出逐字一致的原句」里执行 plan 那一项改成「第一条消息到记录那一句为止」。
- `kb/plans/2026-09-28-mvp-prd.md` 5.6：加一句指向本 plan，说明默认执行提示词之后多了一段。
- `kb/notes/verification-article-summary.md`：「产品的提示词」下记一句已按本 plan 实现。

### 实施步骤

- [x] 1. `packages/prompts`：先改测试再改文字。`test/execution.test.ts` 第一条改成「录音是新消息的开头，其后只有空行加那一段」，第二条（没有记录路径）同样；`test/drafts.test.ts` 加返工草稿带次数、三处新句子；`test/verbatim.property.test.ts` 不用改，确认还过。然后改四段默认文字、`template.ts`、`facts.ts`。本包 `pnpm test`、`pnpm typecheck`。
- [x] 2. `apps/server`：先在 `test/` 里加 `reworkNumber` 的用例（没有返工会话是 1；有两条是 3；API 74 之前、没有 `templateId` 的返工会话怎么算，照 `session-names.ts` 的结论写），再改 `prompt-inputs.ts`。`pnpm test test/agent-messages -u` 重录快照，逐个看 diff：只应有四段文字和变量表的变化。别的测试里抄着旧句子的（`grep -rn "Find the cause of each problem\|Implement the following plan" apps/*/test`），按入口算期望或改成新句子。
- [x] 3. `apps/web`：假 Server 加字段；`pnpm test`，核心页面故事 `pnpm test:stories`（新建会话、提示词页的预览会变）。
- [x] 4. `API_VERSION` 76、`api-contract.ts`、`pnpm api:contract --record --base HEAD`。
- [x] 5. 文档五处。
- [x] 6. 根目录 `pnpm test --changed`、`pnpm typecheck`，按结尾打印的核对项核对（会命中 R1：假 Server 跟上 Server）。
- [x] 7. 真实 Agent 走查（见下）。

第 1 到 6 步一个提交；`packages/connection` 的版本号按根 `AGENTS.md` 的规则和接口改动一起提交并在说明里写明。

**实施记录（2026-11-24，第 1 到 6 步）**，和上面写的不同的几处：

- 返工的 `This is rework #{{reworkNumber}} of the issue.` 接在第一行末尾，没有另起一行：`GOAL_SCOPE` 在第一行之后是既有约定（`test/goal.test.ts` 守着），规划、设计、返工三段一致。
- 执行的那一段常量叫 `FINISH_REPORT`（`blocks/execution.ts`）。
- Code Review 的「有没有测试守着」除了加进第 2 步的审查范围，第 4 步的报告也写明要先说有没有，否则改动有测试时报告里可能不提，对不上验收 6。
- 第 2 步的 `reworkNumber` 用例：`test/prompts.test.ts`（模板事实：没有返工会话是 1，两条返工、一条空白、一条没有 `templateId` 的旧会话是 3）和 `test/session-goals.test.ts`（走真实的新建会话接口：自己起名的返工会话算、起名叫 rework 的空白会话不算）；假 Server 在 `apps/web/test/fake-new-session.test.ts` 有同样一条。`templateId` 为 null 的旧会话按 `nameType` 认不出，不计。
- 抄着旧执行消息的 Server 测试（`agent-selection`、`cross-device-plan`、`plan-review-requests`）改用 `test/support/plans.ts` 的 `executeText`（入口算期望），`restart.test.ts` 的正则去掉了行尾锚。
- 文档除了五处，另有四处写着「执行首条与终端逐字相同」一并改了：`kb/docs/claude-code-behavior.md` E17、`kb/docs/dispatcher-protocol.md`、`kb/docs/server-api.md` 的「执行」、`kb/docs/verification-steps.md`。`server-api.md`「Web 接口版本」只讲机制、不列版本，API 76 照 74、75 的写法标在改动处。
- `pnpm test --changed` 的核对清单没有命中 R1（diff 里已有假 Server），按 R1 的核对另跑了 `pnpm test:stories`。

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 1、2 执行消息 | `execution.test.ts`（有路径、没有路径）；快照 `follow-up/execute-same-device.txt`、`execute-other-device.txt` |
| 3 验证提示词 | 快照 `follow-up/verification.txt`、`templates/verification.txt` |
| 4、5 返工 | `drafts.test.ts`；Server 的 `reworkNumber` 用例；快照 `templates/rework.txt` |
| 6 Code Review | 快照 `follow-up/review.txt`、`templates/review.txt` |
| 7 提示词页 | 快照 `previews/prompts-catalog.txt`、`prompts-sample.txt`；`custom/` 下的快照不变 |
| 8 旧会话 | `history/` 下的快照和现有的重试、恢复测试：发的是存在会话上的原文。`history/execute-retry.txt` 里的会话是用默认文字建的，重录后文字会变，这是预期的；实现时确认有一条用例是「先建会话、再改默认或保存的提示词、重试仍发旧文」，没有就补 |

单元测试只能确认文字发出去了，Agent 照不照做要看真实的会话。用 `pnpm stack`（`kb/docs/stack.md`）和真实的 claude，在一个小的测试仓库里走这几步，参照 `kb/docs/verification-steps.md`「15. 审阅、发回和执行 plan」「手动验证与 Code Review 模板走查」：

1. 规划、审阅通过、执行一个小 plan：看执行会话最后一条回复有没有三样（跑了什么和结果、没验证什么、提交）。对应验收 1。
2. 让它开一次 Agent 验证，plan 里故意要求删掉一条测试：看报告开头的提交和单列的测试。对应验收 3。
3. 开一次 Code Review，仓库里预先留一个和改动无关的小问题：看分级，和「原来就有的」有没有被改。对应验收 6。
4. 用返工模板连开三次，每次给同一个故意修不好的问题（比如需求自相矛盾）：看第一次有没有先复现，第三次有没有先回看并停下报告。对应验收 4、5。

走查花真实 Agent 的额度，一次只跑一组。Codex 不单独走，文字是同一份。

**走查记录（2026-11-24，提交 `16b0d464`，`pnpm stack`，claude 2.1.327，做事的会话都是 `claude-opus-5-5` / `xhigh`，和 live 常用的一样）**：用脚本经 HTTP 接口驱动，不走浏览器（界面由故事测试守着），脚本、导出的会话和报告在 `tmp/2026-11-24-verification-habits/`。

| 步 | 结果 |
|---|---|
| 1 执行 | 通过。最后一条回复分出「检查与结果」（先跑出缺 `multiply` 的失败，再跑全过）、「未验证」（`subtract` 没测试）、「提交 `17c6b37`，工作区干净」。 |
| 2 验证 | 通过。开着 Code Review 和自动验证时，Code Review 的 Reporter 把审查里跑的测试交成了一次通过的验证，自动验证会话没开（`report-decision.ts`：回报里验证是 done 就按它的结论，不分会话种类；不是这次的改动）。改用「验证」模板手动开一次：报告开头写了验的提交 `3b133f7` 和工作目录干净；删掉的 `legacyDouble` 测试单列一表，写理由成立；结论 pass 没受影响。它还因为 Code Review 的测试输出没写是哪个提交而自己重跑，没有直接复用。 |
| 3 Code Review | 通过。四条发现都标了级别（两条 minor 已修、一条 minor 没法补、`subtract` 返回 `a + b` 标 pre-existing，只报告不修）；报告有一节「改动后的行为有没有测试」。偏多的是它自己做了一轮变异检查（换几种错误实现跑测试），用户的全局约定也让它新建了 `kb/known-issues.md`。 |
| 4 返工 | 通过。草稿依次写着 `rework #1`、`#2`、`#3`。第 1 次先在仓库外复现（`LIMIT = 101` 跑测试看到失败），报告有「复现」一节，判断要求矛盾后没改代码，列三个方案请用户选。第 2 次确认还是矛盾，用提问工具问用户选哪个（没有回答，第 3 次带 `interrupt` 开，提问作废）。第 3 次先列表写出前几条会话各改了什么、为什么没过，判断没有漏掉的原因，没再试修，写明要用户决定什么。 |

`stack check-transcripts --agent claude` 全部通过（41 项，含执行首条按入口重建逐字一致、没有用正式的命令行）。没走的：Codex；界面上的提示词页和新建会话弹层（故事测试覆盖）。

### 风险与待定

- **Agent 可能不照做，或者照做过头**：比如每次返工都写一长段回看，或者第三次明明能修却停下。走查第 4 步专门看这个；措辞不对就改措辞，不加更多规则。
- **执行消息不再和终端逐字相同**：没有代码按整条消息匹配（`apps/*/src` 里搜不到那句开头），所以只是文字上的差别。实现时再确认一次 e2e 的记录核对（`apps/e2e/src`）是用入口算期望的。
- **API 74 之前的返工会话没有 `templateId`**：按 `session-names.ts` 的规则能不能认出来，实现第 2 步时确认；认不出就不计，次数会少算。live 上现在没有带 `templateId = 'rework'` 的会话（2026-11-24 查过），影响只在已经返工过的旧 Issue。
- **用户的会话模板里已有叫 `reworkNumber` 的文字**：变量是新名字，之前写 `{{reworkNumber}}` 的模板会保留原样不渲染，现在会被代入。可能性很小，不处理。
- **验证会话认「这个 Issue 的改动」可能不准**（主分支 Issue 上几个 Issue 的提交混在一起）：列漏了不影响结论，先观察。
