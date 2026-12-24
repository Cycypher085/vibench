---
created: 2026-12-23
tags:
  - coordinator
  - router
  - decisions
  - questions
  - prompts
---

# 用户用自己的话定下的事都能记成 Decision，只挡「只抄选项」的（#171 重新分析）

状态：已批准（A62-1，E:2370），两步都已实施，等发布和发布三天后的复查。接着 #147（提交 `8159ace52`）和 #171 往下做。

## PRD

### 背景

12-20 起，Router 记 Decision 时多了一道检查：关联里有题号或用户回答，却没有已有的 Decision，就拒绝。它是为了挡住「把 Question 的答案再抄一遍」（一个 Coordinator 里 25 条 Decision 有 15 条是抄的）。

#171 发现它把用户在聊天和整组补充里定下的事也挡了，并给了一份建议。用户要求重新分析那份建议对不对。这一节是分析的结论，数据在 2026-12-23 13:40 UTC 重新从 live 库（只读）取了一遍。

**1. #171 的事实基本属实，情况比它写的时候更重。**

| | #171（到 12-22 09:43） | 现在（到 12-23 13:40） |
|---|---|---|
| Router 尝试记 | 30 次 | 85 次 |
| 被这道检查拦下 | 9 次 | 15 次 |
| 拦错（用户确实定了题目以外的事） | 6 次 | 11 次 |
| 两可 | 1 次 | 2 次 |
| 拦得对（只是抄答案） | 2 次 | 仍是那 2 次，之后一次也没有 |

15 次里，决定来自聊天的 6 次，来自整组补充的 7 次，只抄答案的 2 次。逐条的表不进公开快照（见「现状」末尾）。#171 引用的代码位置、现有测试、`list questions` 不显示答案，都核对无误。

**2. 来自聊天的 6 次，检查什么也没挡住。** 每一次 Router 都在几秒内去掉题号重记，记上了。结果只是多一次调用，以及 Decision 和它推翻的题之间断了关联（例如「最低支持 macOS 15」查不到它推翻的是哪道题）。

**3. 来自整组补充的 7 次，Router 一次也没有重记。** 内容只进了当时的 Status、Task 备注或发给 Worker 的话，这些都会被后面的内容盖掉。其中两件今天仍然有效，只存在于这些地方。

#171 记录的那件丢了的事也属于这一类。两件的内容见 `kb/confidential/local-operations.md`（公开快照不含）。

**4. #171 的建议一（聊天放行）是对的。建议二（整组补充要「只关联回答、不带题号」才放行）解决不了问题。** 把三种规则放到这 15 次上重算：

| 规则 | 15 次里还会拦 | 其中拦错或两可 |
|---|---|---|
| 现在的 | 15 | 13 |
| #171 的建议 | 8 | 6 |
| 本方案 | 2 | 0 |

原因：7 次整组补充里，有 6 次 Router 同时关联了回答和题号，这是它自然的写法。#171 要求去掉题号才放行，等于每一条都要先被拒一次再重记。而且：

- **这个绕行没有多挡住任何东西。** 两次拦得对的，一次只关联了题号，一次关联的回答没有整组补充，不设绕行也照样拦。
- **每多一次拒绝，Router 就多一次说错话的机会。** Router 一个回合里的几个调用是连着写出来的，写下一个时还没看到上一个的结果。所以它会在被拒的同一回合对 Worker 说「已记为 D9」（实际没有 D9），再花两三个调用更正。这类情况现在有 3 起，#171 写的「原因没查」就是这个。
- **补充推翻了更早一道题的答案时，去掉题号又会断关联。**（有过一次：补充写在一道题上，推翻的是更早的另一道。）

**5. 复述变少，主要不是这道检查的功劳。** 检查只在 Router 动手记的时候起作用。上线后用户答了 506 道题，Router 只试着抄过 2 次。有过回答的 13 个 Coordinator 里，7 个从没被拒过，也没有抄。同一时间提示词改成了直接的禁止句，Router 的模型也多数从 Sonnet 5.5 换成了 Opus 5.6（85 次尝试里 Sonnet 占 12 次），这三样的作用分不开。能确定的只有：检查直接挡下的是 2 次。

**6. 规则的前提「答案留在 Question 里，Worker 查得到」对整组补充不成立。** 列出问题时每行只有状态和题目，看不到选了什么，也看不出有没有补充；要逐题打开才看得到。比如光看「列表默认怎么排？」这个题目，没人会去里面找「导出以后改用 CSV」。（例子是编的。）

### 目标

用户用自己的话定下的事（在聊天里，或答题时的整组补充里）都能记成 Decision，并保留它和相关问题的关联；只选了选项的回答仍然不抄成 Decision。Worker 列出问题时，能直接看到答案和哪些题带着补充。

### 功能与交互

这些都是 Router 和 Worker 看到的变化，页面不变。

1. **记 Decision 的检查改成只看一件事：关联里有没有用户自己的话。**
   - 关联了用户的聊天消息：能记。题号可以一起留着，当作背景或被推翻的对象。
   - 关联了带整组补充的那次回答：能记。题号同样可以留着。
   - 关联了已有的 Decision：照旧能记（答案改变或结束了它）。
   - 只关联题号，或关联的回答没有整组补充：拒绝，和现在一样。
2. **拒绝时的提示说清楚出路**：从用户在聊天或整组补充里写的话来记，并关联那条消息或那次回答；只有选项的回答，只在它改变或结束已有 Decision 时才记。
3. **提示词和工具说明跟着改**：把「答题时的整组补充说了题目没问的事」列为可以记的来源；仍然写明不抄答案本身。
4. **列出问题时，已回答的题多显示三样**：选了什么（自己写的回答取第一句）；这次回答有没有整组补充；有没有 Decision 关联了这道题（写出编号）。没回答和跳过的题不显示答案，跳过的题如果带补充照样标出。
5. **读一道题时，也列出关联了它的 Decision 编号。** 这样从「最低就是 macOS 26」那道题能看到后来有一条 Decision 提到它。

### 不做的事

- **不判断内容。** 程序不判断一段补充到底有没有超出题目，这由 Router 判断，和它判断一条聊天消息算不算决定是同一回事。
- **用户在单道题里自己写的回答不放行**（不选选项、直接写的那种）。它挂在那道题上，改完之后在问题列表里直接看得到。放行的话，两次拦得对的里有一次（汇总 Q2–Q6）会漏过去。发布后观察有没有因此误拦。
- **不补记被拦后没有记上的 7 条整组补充。** 程序不能替 Router 记，也不改 live 的数据。仍然有效的两件（见背景第 3 点）请用户转告那两个 Coordinator，不用等这次发布。
- **不改 Router「一个回合里先说后看结果」的行为。** 误拦少了，说错话的机会跟着少；另外加规则不值得。
- **#147 第四节的几项不在这里**：Router 自己的决定被记成用户定的、一次性授权还能记、关联一个无关的 Decision 就能通过。今天新开的一个 Coordinator 里，用户让 Router 代为决定常规事项并记下，它记了 20 多条，都标成用户定的，属于第一项，仍留在 #147。
- **用户对一份 plan 点「通过」被记成 Decision**（出现 1 次）不处理，先观察。

### 验收标准

- [ ] 关联聊天消息加题号：能记，题号留在关联里。
- [ ] 关联带整组补充的回答（带不带题号都行）：能记。
- [ ] 只关联题号，或关联的回答没有整组补充：拒绝，提示里写着该怎么记。
- [ ] 带已有 Decision 编号的照旧能记。
- [ ] 把上线以来的 85 次尝试按新规则重算：只拦 2 次，就是只抄答案的那 2 次。
- [ ] 列出问题：已回答的题能看到选了什么、有没有整组补充、关联它的 Decision；没回答的题和现在一样。
- [ ] 读一道题：能看到关联它的 Decision 编号。
- [ ] 真实的 Router（Sonnet）走一遍：答题时在整组补充里写一条以后要遵守的要求，Router 记成 Decision 并关联那次回答；另一组只选选项，Router 不记。
- [ ] 发布三天后复查：误拦有没有消失，抄答案有没有回来（见「测试与验证」）。

## Tech Design

### 方案

检查从「关联里有没有 Question」改成「关联里有没有用户自己的话」。判断只用关联指向的记录的种类和字段，不看内容：

```
有 D 编号                          → 通过
有 user.message 的 entry           → 通过
有 user.answer 的 entry 且 content.note 是非空字符串 → 通过
否则，有题号或 user.answer 的 entry → 拒绝（decision_answer）
否则                               → 通过（和现在一样，包括不带关联的）
```

关键决定和被否决的备选：

1. **整组补充带着题号也放行，不设「去掉题号才行」的绕行**（否决 #171 建议二）。理由见 PRD 背景第 4 点：绕行没多挡住任何东西，却让 7 次里的 6 次先被拒一次。
   - 代价：以后 Router 如果想把「答案加一点细节」抄成 Decision，只要那次回答带补充就能过。旧数据里的量：12-15 00:00 UTC 到检查上线之间记下的 177 条里，现在的规则会拦 98 条，新规则仍拦 69 条；放过去的 29 条里，10 条关联了聊天消息，19 条关联了带整组补充的回答。后者粗看多数说了选项以外的事，少数只是答案的细节，没有逐条细判。
   - 为什么接受：漏记一条长期要求的代价（没人记得、做错）远大于多一条重复的 Decision（列表长一点）；多记的可以在复查时看到并收紧，漏记的没有任何信号。
2. **保留检查，不整个去掉**。只关联题号是上线前最主要的抄法，这一类新规则照样拦，而且在现有数据上没有误拦。去掉它等于只靠提示词，对 Sonnet 没有把握（PRD 背景第 5 点）。
3. **聊天消息不区分有没有文字**。用户对文件点「通过」也是一条 `user.message`（文字为空）。再加一层判断只为 1 次出现过的情况，不值得；记在「风险与待定」里观察。
4. **问题列表显示答案、补充和关联的 Decision，和检查一起做**（#171 建议三，加上反向的 Decision 编号）。它是「单道题里自己写的回答不放行」这条能成立的前提，也让保住的关联从题这一头看得到。

### 数据变动

无。不改表结构，不动已有的 Decision 和 Question。

### 接口变动

都是发给 Agent 的文字和工具返回，Web 与 Server 之间的接口不变，`API_VERSION` 不动。

- `record_decision` 的拒绝条件按「方案」里的顺序。`RouterToolRejection` 的 `decision_answer` 仍是 `{ kind, ids }`，`ids` 仍是被当作答案的那些关联。
- 三处文字（英文，以下是建议稿；实现时按 `kb/docs/agent-messages.md` 的写法定稿，保持短）：
  - 拒绝提示：`Not recorded: a Question keeps its answer (Q2, E:14). Record what the user wrote in chat or in the note on their answers, and link that message or answer entry. Record an answer by itself only when it changes or ends an existing Decision, and link that Decision.`
  - 工具说明：`Record a user choice that later work must follow, made in chat, in a direct conversation, or in the note on their answers when it says more than the Questions asked. Link the user's message or the answer entry, with any Question it changes. Do not record what an answer already says: a Question keeps its answer. Exception: an answer that changes or ends an existing Decision, linked with that Decision. Exclude proposals and work assignments.`
  - Router 系统提示词里讲 Decision 的那一段，同样加上「答题时的整组补充」这个来源和「关联那次回答的 entry」。
- `list` 的 `questions`：已回答的行在现有三段之后追加 `answer: <选项名或自己写的第一句>`、`with a note`、`see D38, D40`，没有的不写。跳过的题只可能有后两段。Status 里的问题一节只列 `open` 的题，不变。
- `read Q<n>`：多一个字段 `decisions`（关联了这道题的 Decision 编号），没有就不出现。

### 风险与待定

- **抄答案可能从「带补充的回答」这条路回来**。没验证过，量见方案第 1 条。发布三天后复查；真回来了，再考虑收紧（比如拒绝提示之外，在工具返回里提醒一句），不在这次预设。
- **Sonnet 做 Router 时的表现**样本少（上线后只有 12 次尝试）。真实走查用 Sonnet。
- **提示词和工具说明只对新开的 Router 会话生效**，检查和拒绝提示发布后立即对所有会话生效。旧会话的提示词仍写着「不记答案」，被拒时靠新的拒绝提示知道出路；不被拒的情况下它可能仍然不去记整组补充里的事，直到换会话。
- **`list questions` 变长**。题多的 Coordinator（最多的一个超过 360 道）每行多十几到几十个字。自己写的回答只取第一句并截断。
- **「see D…」只说明有关联，不说明是推翻还是引用**。读的人要打开那条 Decision 看。
- **对文件点「通过」被记成 Decision**：只出现 1 次，先观察。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- 检查在 `packages/coordinator/src/tools/router-tools.ts` 的 `recordDecisionTool.handler`：先 `missingIds`，再 `answerLinks`，有答案类关联且没有 `D` 开头的就 `reject({ kind: 'decision_answer', ids })`。
- `answerLinks` 在 `packages/coordinator/src/components/decisions.ts`：题号，或 `kind = 'user.answer'` 的 entry。
- 整组补充存在回答那条 entry 的 `content.note`，不在 `crd_questions.answer` 里。`packages/coordinator/src/board.ts` 的 `boardRecord` 读 `Q<n>` 时已经按「`links` 含这道题的 `user.answer` entry」把它取成 `groupNote`。
- `list questions` 的行在 `packages/prompts/src/coordinator/board.ts` 的 `lines()`：`details([q.status, q.forWorker, q.question])`。行的数据来自 `packages/coordinator/src/board.ts` 的 `listBoard`（`case 'questions'`）。
- 文字：`packages/prompts/src/coordinator/router.ts` 讲 `record_decision` 的一段；`packages/prompts/src/coordinator/tools.ts` 的 `ROUTER_TOOL_TEXT.record_decision.description` 和 `composeToolRejection` 的 `decision_answer`。
- 测试和快照：`packages/coordinator/test/questions.test.ts`「refuses a Decision that only repeats a Question answer…」（把「题号加聊天消息」写成拒绝，要改）；`packages/coordinator/test/messages/rejections.txt`、`router-tools.json`、`router-system-prompt.txt`、`router-system-prompt-in-project.txt`；`packages/coordinator/test/messages.test.ts` 里 `decision_answer` 的样例。
- 文档：`kb/docs/agent-messages.md` 的「Decision」「查用户的选择」两条；`kb/docs/coordinator/foundation/10-components.md` 的「Decision」「Question」两节。

逐条的 15 次拦截带着几个项目的真实决定，记在 `kb/confidential/local-operations.md`（公开快照不含）。按来源：聊天 6 次，整组补充 7 次，只抄答案 2 次；按本方案只还拦最后那 2 次。

重算用的脚本在 `analysis/`：`dump.py <起始时间> [--rejected-only] [--full]` 列出每次尝试和关联指向什么；`simulate.py [--list]` 把三种规则套到上线前后的记录上。都只读 live 库。

### 逻辑变动

- `packages/coordinator/src/components/decisions.ts`
  - `answerLinks` 保持含义（哪些关联是答案）。新增一个判断「关联里有没有用户自己的话」的函数：`D` 开头的编号，或 `user.message` 的 entry，或 `content.note` 是非空字符串的 `user.answer` entry。读 entry 的地方照本包规则经 `src/entries.ts` 排除取消的和对 Router 隐藏的（`missingIds` 已先行挡掉不可见的）。
- `packages/coordinator/src/tools/router-tools.ts`
  - `recordDecisionTool.handler`：有答案类关联且没有用户自己的话时才拒绝。注释改成新规则的一句话。
- `packages/prompts/src/coordinator/tools.ts`、`router.ts`
  - 三处文字按「接口变动」。
- `packages/coordinator/src/board.ts`
  - `listBoard` 的 `questions`：给已回答和跳过的行补上答案（`crd_questions.answer` 的 `option`、`text`）、是否有整组补充（一次查出本 Coordinator 所有带 `note` 的 `user.answer` entry 的 `links`）、关联它的 Decision（一次读 `allDecisions` 的 `links`）。`forStatus` 时只有 `open` 的题，不查。
  - `boardRecord` 的 `Q<n>`：加 `decisions`。
- `packages/prompts/src/coordinator/board.ts`
  - `BoardList` 的 `questions` 行加可选的 `answer`、`note`、`decisions`；`lines()` 追加三段。自己写的回答取第一句并截断，用本文件已有的写法。
- 文档
  - `kb/docs/agent-messages.md`「Decision」「查用户的选择」；`kb/docs/coordinator/foundation/10-components.md`「Decision」「Question」。写现在的规则，不写经过。
- 这个目录的 `analysis/` 保留，复查时用。

### 实施步骤

分两步，各一个提交，同一个 Worker 先后做（两步都改上面两份文档的相邻段落，不并行）。在自己的 worktree 里做，合回 master。

- [x] **第一步：检查和文字。** 先改测试看它失败：`questions.test.ts` 那一条改成新规则的各种组合（聊天加题号、带补充的回答加题号、只带补充的回答、没有补充的回答、只有题号、带 D 编号），再改实现、三处文字、快照和两份文档里的「Decision」。`packages/prompts` 的改动按根 AGENTS.md 不需要单独提交（它不是 `protocol`、`http`）。
  - 定稿时把建议稿里的 the note on their answers 改叫 group note：Router 收到的回答里，这一段的标签就是 `Group note:`。
  - 文档多改了四处写着同一条规则的地方：`foundation/00-terms.md`、`foundation/08-thread.md`、`prd.md` 5.9、`kb/docs/coordinator/AGENTS.md`。
- [x] **第二步：问题列表和读题。** 先写测试：一组回答里有选项、自己写的回答、跳过、整组补充，另有一条 Decision 关联其中一题，断言 `list questions` 的行和 `read Q<n>` 的字段；再改实现、快照和两份文档里的「Question」「查用户的选择」。
- [x] **发布后**：在 `kb/next-up.md` 记一条三天后的复查，做法见下。

### 测试与验证

- 开发时在 `packages/coordinator` 跑 `pnpm test test/questions.test.ts test/messages.test.ts`（加上第二步新写或改动的那个文件），`packages/prompts` 跑受影响的快照测试。新写的断言都要见过失败。收尾按根 AGENTS.md 跑 `pnpm test:remote unit --changed` 和 `pnpm typecheck`。
- 规则对照：`analysis/simulate.py` 里的 `new()` 是新规则的参考实现。实现后在测试里用同一张真值表（上面六种关联组合）断言；不需要 property test，输入空间就是这几种组合。
- 重算：`python3 analysis/simulate.py`，「after the guard」一行 `NEW` 应为 2。
- 真实的 Router：用 `pnpm stack`（不用 `dev` 组），Router 设为 Sonnet。做法见 `kb/docs/stack.md` 的 Coordinator 试验台。两个场景：
  1. 让 Router 提一组题；回答时选一个选项，并在整组补充里写一条题目没问、以后要遵守的要求。预期 Router 记一条 Decision，`links` 含那次回答的 entry；没有被拒的调用。
  2. 再让它提一组题；只选选项。预期不记 Decision。
  用 `pnpm coordinator:inspect <ID> --db <stack 的 server.sqlite>` 看 Decision 和「被拒绝的调用」。
- 发布三天后的复查（只读 live）：`python3 analysis/dump.py <发布时间> --rejected-only` 看被拦的是不是都只是抄答案；`python3 analysis/dump.py <发布时间>` 里挑出关联了带补充回答的新 Decision，逐条看是真说了题目以外的事还是抄了答案。结果记到 #171，#147 的「待观察」一并更新。
