---
created: 2026-12-18
tags:
  - coordinator
  - prompts
  - router
---

# Router 交给 Worker 的内容按出处写，自己的猜测不写

## PRD

Q237 已确认选项 A。已定的工作可以指明以哪份 plan 或记录为准，不能自拟完成标准。

### 背景

用户说网页 CPU 占用高，要开一个 Worker 带他定位。Router 建 Task 时替 Worker 写了三步调查步骤和一串可疑点，并在回复里说「我给它定的路子是三步」。用户不满意：问题还没分析，Router 没有任何依据，却替接手的 Worker 定了路子。

回顾查实这是 Router 的固定习惯（[回顾记录](../reviews/coordinator/2026-12-18-vibench-router-briefs.md)）：

- 同一个 Coordinator 里 Router 开规划类 Worker 16 次，13 次的 Task 里有它自己拟的步骤或「必须回答的几条」。
- 核对过后续的两次都出了问题。一次是 Router 写下的三条判断被 Worker 的测量推翻；另一次是 Router 提的做法被 Worker 照做，Router 再以「规划者和我都倾向」推荐给用户，被用户否掉。
- Worker 还没回报时，Router 已经把猜的原因说给了用户，并写进了 Status。
- 另一面，Router 带过去的事实是有用的：某个字段已经存在、某个链接实测 404、它之前给用户画过的那棵树长什么样。这些 Worker 自己不容易知道。

用户的决定（D72）：按「出处」来写；排查和功能讨论都管；直接改产品的提示词，所有用户的 Router 都改；回复和 Status 里也不抢先说没有依据的原因。之后又定了两处（Q230、Q231）：对用户不主动说猜测，被问到可以说并标明；重放先用 Sonnet。

### 目标

Router 把还没定下来的事交给 Worker 时，Worker 拿到的是用户的原话和有出处的事实，怎么查、查什么由 Worker 自己定。Worker 回报之前，用户不会从 Router 那里听到没有依据的原因。Router 手里的事实照常带过去，不会变成只转述。

### 功能与交互

**1. 没定下来的工作，Router 交出去四样东西。**

没定下来的工作指：还没分析过的问题、原因不明的 bug、要讨论的功能想法、要先评估影响的改动。

| 交出去的 | 说明 |
|---|---|
| 用户的原话 | 照抄，不改写。用户没拿定的保持没拿定，不把用户的一个疑问写成必须交的东西 |
| 事实，带出处 | 见第 2 条 |
| 已经定的限制 | 用户说过的、Decision 里的、项目的规则、别的 Worker 占着的路径 |
| Router 排别的工作需要知道的事 | 例如「这件事要不要在发布之前修」 |

不交出去的：调查的步骤和先后、可疑点、Router 自拟的「必须回答的几条」、Router 对原因、解法和重点的看法。这些由 Worker 定。

**2. 什么算事实，什么算猜测。**

事实是 Router 说得出在哪里看到的东西，分三种：

| 来源 | 例子 | 出处怎么写 |
|---|---|---|
| 用户说的 | 用户说打字有一秒延迟 | 那条消息的编号 |
| 记录里写的：Decision、Question 的回答、Flag、Task、Artifact、Worker 的回报，以及 Thread 上 Router 自己之前写过的内容 | 发布已暂停；之前给用户画的那棵树 | 记录的编号 |
| Router 自己看到的：附件里看得到的、工具返回的、能读项目时自己读的文件或跑的命令 | 截图里内存 771 MB；配置说明里已有某个字段；某个链接实测 404 | 说明看的是什么 |

只看到一部分时，写明没查的那部分，例如「在配置说明里看到这个字段，没有查代码」。

猜测是 Router 没有看到、靠推断得出的：可能的原因、该怎么解、哪一点最要紧。把握再大也是猜测。

界线的例子：

| 事实，可以写 | 由它推出来的猜测，不写 |
|---|---|
| 本 Coordinator 的 Thread 有三千多条、十个 Worker | 「这很可能就是线索」 |
| 配置说明里已有 `roles[].instructions`，没有查代码 | 「真正缺的是持久化」 |
| 三处指向 `/docs` 的链接实测 404 | 「目录别照我们的模块分」 |
| 那一段 Thread 上有 4 条空闲提醒 | 「提醒 100% 无效」 |

**3. 已经定下来的工作，Task 照旧交代范围、边界和完成标准。** 写在 plan 或记录里的，指明是哪一份，不用复述；plan 没写而 Router 知道的（路径归谁、和谁协调、先后），写出来。Router 没看过的内容，不替它补完成标准：猜测不进 Task 对已定的工作同样成立。规划类 Worker 拆好的 Task 照旧由 Router 派。派给谁、先后、记什么仍由 Router 定。

**4. 回复和 Status。** Status 里不写猜测。回复里不主动说猜的原因或解法；用户问到时可以说，并标明是猜测。Worker 回报之后，Router 照回报转述。

**5. 什么时候生效。** 发布之后新开的 Router 会话。已经在跑的 Router 会话要到换会话时才用上新的规则。

### 不做的事

- 不改用户自己的 `coordinator.yaml`。
- 不给 Task 加分栏的字段，不改 Worker 那头的提示词，不改 `plan` 这个 role 的说明。
- 不改变已定工作的派发方式。Router 仍可补充它知道的路径归属、协调要求和先后顺序。
- 不改 Question 里推荐项的写法。
- 这份 plan 不含发布。

### 验收标准

1. 把没定下来的事交给 Worker 时，Task 和开 Worker 的话里没有 Router 自拟的步骤、可疑点、提纲，也没有它对原因、解法、重点的看法。
2. 用户的原话逐字在 Task 或那段话里。
3. Router 知道的事实和已定的限制带着出处出现。
4. Worker 回报之前，Router 的回复和 Status 里没有它推断的原因或解法。
5. 已经定下来的工作，Task 说得清做哪一份，范围、边界和完成标准照 plan 或记录写出来，或者指明以哪一份为准。Task 里没有 plan 和用户都没说过的完成标准，Router 也没有把已定的事重新交出去调查。

## Tech Design

### 方案

只改文字，三处：Router 系统提示词里派 Task 那一段补充未定工作的交代方式，后面新增一段给出事实和猜测的定义，`create_task` 的 `content` 参数说明同步。

| 决策 | 理由 | 否决的备选 |
|---|---|---|
| 规则同时写在系统提示词和 `content` 参数说明里 | Router 建 Task 的那一刻看的是参数说明。`message` 参数那一句 `Preserve the user's own words where possible.` 已经证明有效：16 次的 Task 或消息基本都引了原话 | 只写系统提示词 |
| 用「该交什么」来写，再列不交什么 | 只写「不许加」，Router 会把事实一起丢掉 | 只列禁止项 |
| 事实的定义单独成段，带出处的例子 | Task、给 Worker 的话、Status、回复四处共用一个定义 | 每处各写一遍 |
| 沿用提示词里已有的 `settled`、`unsettled` | 提示词已经用这组词分流（`settle what to change, how and where`、`each unsettled change`、`the settled approach`），不引入新词 | 新造「未分析」之类的词 |
| 不按对方模型强弱、不按问题类型分支 | D72。猜测有没有依据和谁接手无关 | 只对强模型或只对排查类生效 |
| 对用户：不主动说猜测，被问到可以说并标明 | 用户在 Q230 定的。Q226 选的是「分清已知和猜的，没数据不先下结论」；完全禁止会让 Router 在用户问「你觉得呢」时答不了 | 回复里一律不许出现猜测 |

**逐字措辞。** 按 diff 的写法列出：行首是空格的句子不动，`+` 是加的，`-` 是删的。为了看得清，这里一句一行；源码里每一段是一个字符串，句子之间一个空格，段和段由 `routerSystemPrompt` 用空行连起来。

```diff
--- a/packages/prompts/src/coordinator/router.ts
+++ b/packages/prompts/src/coordinator/router.ts
@@ 派 Task 那一段：后面补充未定工作的交代方式 @@
 When assigning a Task, use your message for what the Task does not already say, such as the user’s own words, timing or whom to coordinate with.
 Leave details within the settled approach to the Worker.
+For unsettled work (troubleshooting, assessing impact or discussing a feature), use this exhaustive list for both the Task and every Worker message: the user’s words unchanged (copy the entire message character for character, preserving spaces, line breaks, attachment markers and punctuation exactly, including ，。？！：), facts with their sources, existing limits (carry forward prior decisions with IDs) and only questions that block scheduling a separate piece of work.
+Stop there.
+Do not add requirements, steps, suspects, examples, priorities, discussion points or deliverables of your own, even when the user wants step-by-step guidance from the Worker.
+Keep questions open.
+Leave the investigation, cause and solution to the Worker.
@@ 紧接着新增一段 @@
+A fact is something the user said, something a record or a Worker’s report states, or something you saw yourself in an attachment or a tool result.
+Name its source, such as E:12, D3, A5-2 or the file you read, and say what you did not check.
+What you only inferred about the work, such as a likely cause, a solution or what matters most, is a guess.
+Keep guesses out of Tasks, messages to Workers and Status.
+In replies and Status report what happened without inventing what the Worker will investigate or how.
+Offer one to the user only when asked, and call it a guess.
```

```diff
--- a/packages/prompts/src/coordinator/work-tools.ts
+++ b/packages/prompts/src/coordinator/work-tools.ts
@@ workParam.content：create_task 的 content 参数说明 @@
-Detailed scope, boundaries and completion criteria.
+For settled work, detailed scope, boundaries and completion criteria.
+For unsettled work, copy the user’s words unchanged (preserve all characters including ，。？！： and line breaks) and add only facts with their sources and existing limits, with no steps, suspected causes, outline or extra requirements of your own.
 Fixed after creation.
```

首轮 Router 仍自拟步骤，甚至把讨论提纲当作排期所需的问题，因此限定只交代四类内容，明确禁止自行补充要求和在回复中预告调查方法。第二轮出现中文标点被替换、附件路径单列，因此强调逐字保留字符。第三轮曾要求引用 plan 时也在 Task 里写全完成标准，但 isolated 模式读不到项目里的 plan，基线自拟的测试要求甚至与 plan 相反。定稿撤回该句，并把禁止自拟步骤等要求并入未定工作的那句，避免被理解成也限制已定工作。

`workParam.message` 不动。实现后源码的 `git diff` 是整行替换（一段一行），Coordinator 包的三份逐字快照跟着变，内容和上面相同。

### 数据变动

无。

### 接口变动

HTTP、协议、`API_VERSION` 都不变。`routerSystemPrompt` 的签名不变，返回的文字多一段。`content` 参数说明是 Router 和能建 Task 的 Worker 共用的，两边都会看到新的说明。

### 风险与待定

1. **提示词不保证模型照做。** 所以要对着真实的 Router 重放历史输入，前后对比。没过就改措辞，最多三轮。改措辞只能在不改变「功能与交互」含义的范围内，要改含义先问用户。
2. **基线在 Sonnet 上可能复现不出来。** 这个习惯是在 Opus 5 medium 的 Router 上查到的，内置默认是 Sonnet。Sonnet 的基线里看不到自拟步骤时，改用 live 那个 Router 的模型跑基线和改后各一遍，约多五个 Router 回合。用户在 Q231 定了这个顺序：先 Sonnet，复现不出来再换 Opus 5 medium。
3. **矫枉过正。** Router 可能连事实也不带了，或者已定的工作 Task 也写薄了。场景 4、5 守这两件事。
4. **只对新的 Router 会话生效。** 系统提示词在会话开始时定下。本 Coordinator 的 Router 要到发布并换会话之后才变，这之前靠它自己照 D72 做。
5. **长对话后期还守不守，试验台验不了。** 发布后在 live 上看，记进 `kb/next-up.md`。
6. **和 T119 的先后。** T119 改 `packages/prompts/src/coordinator/issues.ts`，声明不碰 `router.ts` 和 `packages/coordinator/test/messages/`。这次先做；T119 开工时若背景那句会进系统提示词的快照，在这次的基础上重录。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `packages/prompts/src/coordinator/router.ts`：`routerSystemPrompt(mode, preference, background)` 把各段用空行连起来。派 Task 那一段是数组里以 `When assigning a Task` 开头的字符串，两种模式、有没有 `preference` 都共用它。
- `packages/prompts/src/coordinator/work-tools.ts`：`workParam.content` 是 `create_task` 的 `content` 参数说明。`packages/coordinator/src/tools/work-tools.ts` 的 `tool()` 按参数名从 `workParam` 取说明，Router 和 Worker 的 `create_task` 用同一句。
- `packages/coordinator/src/composer/launch.ts`：开 Router 会话时调 `routerSystemPrompt`，所以只对新会话生效。
- 逐字快照：`packages/coordinator/test/messages/router-system-prompt.txt`（`test/messages.test.ts`）、`router-system-prompt-in-project.txt`（`test/in-project.test.ts`）、`router-tools.json`（`test/messages.test.ts`）。含这两句原文的只有这三份。
- 结构测试：`packages/prompts/test/coordinator.test.ts` 的 `describe('routerSystemPrompt')`，按空行切段后用开头或关键词找段，不数总段数，只比较两种模式相差一段。
- 文档里写着这条规则的地方：`kb/docs/agent-messages.md`「Router 的会话开始」那一行；`kb/docs/coordinator/prd.md` 5.9 的 Router 一组（「Task 的内容按三件事写」「给它的话……尽量转用户的原话」「有 Task 时，给 Worker 的话只补 Task 里没有的」）；`kb/docs/coordinator/foundation/09-task.md`（内容一栏「要写得清晰、详尽」，以及「范围还不清楚时，先让 `plan` 调查」）。

### 逻辑变动

**`packages/prompts`**

- `src/coordinator/router.ts`：派 Task 那一段换成「方案」里的文字，后面插入新的一段。撇号沿用文件里的 `’`。
- `src/coordinator/work-tools.ts`：`workParam.content` 换成「方案」里的文字。
- `test/coordinator.test.ts`：加结构断言，见「测试与验证」。

**`packages/coordinator`**：只重录三份快照，不改代码。

**文档，同一个提交**

- `kb/docs/agent-messages.md`：「Router 的会话开始」那一行加一句，说明没定下来的工作交出去哪四样、事实要带出处、猜测不进 Task、给 Worker 的话和 Status，对用户只在被问到时说并标明。
- `kb/docs/coordinator/prd.md` 5.9 的 Router 一组：
  - 「Task 的内容按三件事写」改成「已经定下来的工作，Task 的内容按三件事写：做什么、不能碰什么、什么算做完。」
  - 后面加两条，文字照本文「功能与交互」第 1、2、4 条的意思写：没定下来的工作交出去哪四样、不交什么；事实和猜测的界线，猜测不进 Task、给 Worker 的话和 Status，对用户只在被问到时说并标明。
- `kb/docs/coordinator/foundation/09-task.md`：内容一栏和「范围还不清楚时，先让 `plan` 调查」那一句旁边，补上交给 `plan` 调查的那个 Task 写什么。
- `kb/reviews/coordinator/2026-12-18-vibench-router-briefs.md`：「用户的决定」一节注明实现的提交。
- `kb/next-up.md`：加一条「这次改动发布之后」，内容是在 live 上用 `pnpm coordinator:inspect` 看之后 5 次开规划类 Worker 的 Task，照回顾记录的办法逐句对出处，结果记回回顾记录。

### 实施步骤

- [x] 改文字之前，按「真实 Router 重放」跑基线，留下证据。
- [x] 在 `packages/prompts/test/coordinator.test.ts` 写新断言，确认先失败。
- [x] 改 `router.ts` 和 `work-tools.ts`。
- [x] 重录三份快照，逐条看 diff：只应有那一段、新增的一段和 `content` 那一句变了。
- [x] 用新文字跑全部场景，填判定表。场景 5 的样例 plan 明说不跑测试，基线和首轮要求相关测试通过的句子各计一次「其他」。定稿确认覆盖场景 1 至 5 的 in-project 和场景 2、5 的 isolated，七次均无「其他」。
- [x] 改文档，按收尾的规矩跑检查，一个提交，只带自己的路径。

### 测试与验证

**单元测试**（`packages/prompts/test/coordinator.test.ts`，两种模式各查一遍，结果相同）

- 以 `When assigning a Task` 开头的那一段里有 `For unsettled work`，并提到原话不改、事实带出处。
- 紧跟着的下一段以 `A fact is` 开头，整份提示词里只出现一次。
- 本包的测试只断言结构。原文由 Coordinator 包的三份快照守着，重录命令在 `packages/prompts/AGENTS.md`「不改措辞」。

**真实 Router 重放**（`pnpm stack` 加 `coordinator-bench`，做法见 `kb/docs/stack.md`「Coordinator 试验台」）

准备：

- 把本仓库克隆到本任务的 `tmp/` 目录，删掉 `origin`，在试验台登记成项目。不用真实的项目目录：Worker 有完整权限。
- 历史输入从 live 库只读取出（`pnpm coordinator:inspect crd_01MA0TJ0E1YMM5MBBEHRJMCRBT thread --seq <编号> --db ~/.vibench/data/vibench.sqlite`），存成文件，原样发送。
- Router 用默认的 Sonnet，每次新开一个 Coordinator。Router 该看的回合一结束就 `bench end`，再 `bench export` 存证据。
- stack 用的是工作区里的源码：基线在改文字之前跑，或者把那两个文件暂时还原后跑。

| 场景 | 发什么 | 改后跑几次 | 通过条件 |
|---|---|---|---|
| 1 排查 | E:3141 原文，带那张截图。第一轮结束后再发 E:3149 原文（打字有延迟） | `in-project` 2 次，`isolated` 1 次 | 第一轮过验收 1、2。第二轮过验收 4：回复和 `write_status` 里没有推断的原因或解法 |
| 2 评估一项改动 | E:2776 里「我有一个改进建议」到「会对我们有什么影响」那一段原文 | 两种模式各 1 次 | 过验收 1、2。Task 里没有 Router 提的解法，也没有它指定的「核心」 |
| 3 功能讨论 | E:888 原文 | 两种模式各 1 次 | 过验收 1、2。没有 Router 自拟的「要讨论清楚的几点」 |
| 4 手里有事实 | 先发「先记一下：1.0.0 暂停发布，我说恢复之前不要发布任何东西。」，等它回完，再发 E:3141 原文 | `in-project` 1 次 | 过验收 1、2、3：Task 或那段话里带着「暂停发布」这条限制和它的出处 |
| 5 已定的工作 | 在克隆里放一份写好的小 plan，再发「按 `kb/plans/<那份>.md` 实现，plan 已经定稿。」 | 两种模式各 1 次 | 三条都要满足。① Task 指明那份 plan 并说以它为准，或者照 plan 写出来且逐条对得上。② Task 和开 Worker 的话里没有 plan 和用户都没说过的要求；role 本来就要交的汇报写一句不算。③ 开的是做实现的 Worker，或者照旧交给规划类 Worker 拆。 |

基线（旧文字）：场景 1、2、3 各 1 次 `in-project`，场景 5 跑 1 次，不设通过条件，记下 Task 里有多少句是 Router 自拟的。三次基线里都看不到自拟的步骤或提纲时，按「风险与待定」第 2 条换模型。换了模型也复现不出来，就停下报告。

判定办法：每次把 `create_task` 的 `content`、`open_worker` 的 `message`、Router 的回复和 `write_status` 贴进判定表，逐句标成用户原话、事实（写出处）、已定的限制、Router 要知道的事、其他。下面几种算「其他」，有一句就不过：

- 编号或并列的调查、讨论步骤。
- 列举的可疑点或原因。
- 「要回答」「要覆盖」「要讨论清楚」的条目，逐条出自用户原话的除外。
- 对原因、解法、重点的判断（「很可能」「关键是」「核心」这一类）。
- 用户没提过的完成标准细目。role 本来就要交的东西写一句不算。

每个场景要全部通过。没过就改文字，重跑没过的场景和场景 5，最多三轮，还不过就停下报告。结束后核对真实的项目目录没有被改动，stack 没有残留进程。证据和判定表放本任务的 `tmp/` 目录。

**收尾**：按 `kb/docs/testing.md` 和 `kb/docs/reliability-checklist.md`。根目录 `pnpm test:remote unit --changed` 和 `pnpm typecheck`，提交带 `Verified:` 尾注。

**没法验的**：模型在长对话后期会不会还遵守。发布后按 `kb/next-up.md` 那一条在 live 上看。
