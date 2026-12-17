---
created: 2026-12-04
tags:
  - coordinator
  - question
  - web
---

# 成组提问与答题面板

总 plan 见 [index.md](index.md)（背景、「一组 Question」的定义、两期共同不做的事）。

## PRD

### 背景

Router 常常一次有几个问题要问。现在每题是一张独立的卡，放在 Thread 里提问的位置；点一个选项就立刻发出，并叫醒 Router。真实走查里三个问题答了三次，Router 多跑了三个回合，提问的 Worker 也多跑了一个回合。用户是对照着 Thread 上 Router 的总结来答题的，卡片却和总结在同一列里，只能来回滚动。

参考：Claude Code 自己的提问工具一次能问 1 到 4 题，一次交回；Issue 会话里 claude 发起的提问 81% 不止一题，Vibench 的 Issue 页面已经能一次答完几题（`kb/notes/2026-12-04-ask-user-question-reference.md`）。

### 目标

Router 一次提出的问题，用户在一个浮在 Thread 上的面板里逐题作答，可以跳过不想答的，最后一次提交；Router 为这一组只醒一次。答题时 Thread 上 Router 的总结仍然看得见。

### 功能与交互

**Router 一次提一组**（D301）

- Router 一次提问可以提 1 到 4 个问题，这几题是一组。每题照旧有问题、影响、选项和说明、建议，照旧有自己的短 ID（Q1、Q2、Q3），Router 照旧可以单独取消其中一题。
- 一组是替同一个 Worker 问的，或者都不是替哪个 Worker 问的。
- Router 的说明里写：相关的问题放在同一次里问。
- 一组只通知用户一次（系统通知和 Web Push），文字是「Router 问了 3 个问题」，只有一题时照旧写那一题。

**「等你回答」条**

- 每组一行（不再是每题一行）：琥珀色的 state 图标、「app-download-planning 问了 3 个问题：第一题的问题…」、等了多久。只有一题的组照旧写「…问：问题」。
- 组里有的题在草稿里答了、或者被 Router 取消了，这一行照样在，直到这一组提交或者全部取消。
- 点一行，打开这一组的答题面板（不再是滚到卡片）。

**答题面板**（D302）

- 位置：Router 栏下部，盖住 Thread 的下面一截，高度约为 Thread 区域的三分之一，下沿贴着「等你回答」条的上沿。上面露出的 Thread 照常能读、能滚动；面板有阴影，看得出是浮在上面的。
- 头部一行：「来自 app-download-planning · 3 个问题」（不是替 Worker 问的写「Router 的问题」），提问的 Worker 名字是链接；右边「×」收起面板。
- 下面按顺序列出这一组的题。一次只展开一题：
  - 展开的那题：Q 编号、问题、影响、选项（一行一个，字母、名字、说明，建议的那个带「建议」）、「或者自己写…」、建议的说明、「看 X 的回复」（和现在的答题卡一样）。
  - 点一个选项是**选中**它，不是发出。选中后这一题收成一行：「Q1 ✓ 后台和 Agent 都做」，下一题自动展开。写了一段话按 Enter 也一样。选了选项又写了话，两样都交。
  - 每题有「跳过这题」，点了收成一行：「Q2 跳过」，下一题展开。
  - 收起的那一行点了重新展开，可以改。
  - 被 Router 取消的题收成一行「Q3 已取消」，写取消的原因，不能答，不算进进度。
- 底部一行：进度「已答 2 / 3」，右边「提交」按钮。
  - 随时可以提交，没碰过的题算跳过。有没答的（跳过的和没碰过的）时，按钮上方一行提示「还有 1 题没答，Router 会看到它没有回答」（D303）。
  - 一题都没答也能提交，提示写「一题都没答，Router 会看到都没有回答」。
  - 发送中按钮显示「正在提交」，不能再点；失败时面板留着、写明原因，可以再试。
- 提交之后面板收起。这一组离开「等你回答」条。Thread 上多一个用户气泡「回答 Q1–Q3」，里面一题一行：选了什么或写了什么，跳过的写「没回答」。Router 为这一组只醒一次。
- 草稿：答到一半收起面板、换到别的组、刷新页面，已经选的和写的都留着，和现在的答题卡一样。
- 几组同时等着：面板一次只显示一组；在「等你回答」条上点另一行，面板换成那一组，原来那组的草稿留着。
- 打开面板时这一组被 Router 全部取消：面板写「这组问题已经取消」和原因，几秒后收起。
- Coordinator 已经 end：没有面板，「等你回答」条也没有，组卡只能看。

**Thread 里的组卡**

- Router 提问的位置不再是能作答的答题卡，而是一张小卡，代表这一组：
  - 头部「Router 问了 3 个问题 · 来自 app-download-planning」。
  - 每题一行：状态图标（等着、已答、没回答、已取消）、Q 编号、问题；答了的在后面写答了什么。
  - 还有没提交的题时，右下「去回答」，点了打开面板；整张卡也能点。
- 从别处点 `Q2`（Router 回复里的短 ID、首页的「等你处理」、通知）：打开面板，展开 Q2。
- 在一个 Worker 的 session 里，替它问的那一组同样显示成组卡，点了在当前这一栏下部打开同样的面板。

**首页的「等你处理」**

- 每组一行，写法和「等你回答」条一样；点了进到工作页并打开这一组的面板。

### 不做的事

- 一题里的多选。
- 一组超过 4 题。
- 在 Thread 的卡片上直接作答（只在面板里答，D302）。
- 跳过的题过一段时间自动再问：要不要再问由 Router 决定。

### 验收标准

1. Router 一次提三个问题时，「等你回答」条上只有一行「…问了 3 个问题」，系统通知只来一次。
2. 点那一行，答题面板浮在 Thread 下部，上面的 Thread 能读、能滚动。
3. 面板里一次只展开一题；点选项只是选中，下一题自动展开；收起的题点了能改。
4. 跳过一题、答两题后提交，Router 只醒一次，收到的回答里跳过的那题写着没有回答；Thread 上的气泡写「回答 Q1–Q3」，跳过的那行写「没回答」。
5. 提交前有没答的题时，看得到「还有 N 题没答」的提示。
6. 答到一半收起面板、刷新页面，再打开，已经选的还在。
7. 答题中途 Router 取消了其中一题，面板里那题变成「已取消」，不挡提交。
8. Thread 里提问的位置是组卡，不能直接作答；点它打开面板。
9. 两组同时等着时，在两行之间切换，各自的草稿都在。
10. 只有一题的组，「等你回答」条照旧写那一题，面板里只有这一题和「提交」。
11. 已 end 的 Coordinator 不能打开面板。

## Tech Design

### 现状

- **Router 一次问一题**：`packages/coordinator/src/tools/work-tools.ts` 的 `ask_user`（参数 `question`、`impact`、`options`、`recommend`、`for_worker`）调 `components/questions.ts` 的 `askQuestion`，写一行 `crd_questions`（`schema.ts` 的 `crdQuestions`），同事务经 `store.ts` 的 `recordQuestionNotice` 往 `crd_notices` 记一行意图。返回文字是 `Q1` 这样的短 ID，`links` 也是它。一次 `ask_user` 调用就是一条 `router.call` entry，它的 `seq` 存在 Question 的 `askedEntry` 里；Thread 上画答题卡的位置靠它（`apps/web/src/lib/coordinator-thread.ts` 的 `asksQuestion`、`ThreadColumn.tsx` 的 `AskedAt`）。
- **状态只有三个**：`crdQuestions.status` 是 `open`、`answered`、`cancelled`；`cancel_question` 只取消 `open` 的。
- **回答一题一次**：`commands.ts` 的 `answerQuestion` 在一个事务里调 `saveAnswer`（改状态）并 `appendEntry` 一条 `user.answer`（`links: ['Q'+n]`，`content: {option?, text?}`，`expects: 'reply'`，所以叫醒 Router）。Server 是 `domain/coordinators.ts` 的 `answer`，路由 `POST /api/coordinators/:id/questions/:n/answer`（`http/app.ts`，请求体 `schemas.ts` 的 `coordinatorAnswerBody`，登记在 `http/api-contract.ts`）。
- **回答进 Router 的文字**：`packages/prompts/src/coordinator/work-tools.ts` 的 `questionAnswerText(links, option, text)` 拼成 `Q1\nOption: b\n<原文>`，`composer/batch.ts` 的 `entryText` 调它；一行摘要是 `questionAnswerSummary`。用户的原文不改、不截断（`batch.ts` 的 `entryBody` 对 `user.answer` 不截断）。
- **Web 的答题卡**：`features/coordinator/QuestionCard.tsx` 的 `QuestionCard`（Thread 里和 Worker 的 session 里是同一个组件）点选项就调 `Answering.send` 发出；`AskBar` 每个 `open` 的题一行（最多三行，`lib/coordinator-question.ts` 的 `askBar`、`BAR_ROWS`）。草稿存在内存里的 `coordinatorDrafts`（`lib/coordinator-draft.ts`，键 `answerDraftKey`）。这份草稿只在版本变化要求的那种刷新里经 `createKeptDraftStore` 交接；**普通刷新不保留**。
- **首页的「等你处理」**：Server 的 `domain/coordinator-views.ts` 的 `coordinatorSummary` 把每个 `open` 的 Question 列成一条 `attention`（`packages/http/src/coordinators.ts` 的 `CoordinatorAttention`，`kind: 'question'`），Web 的 `lib/coordinator-home.ts` 的 `inboxItem` 每条一行。
- **假 Server**：`apps/web/src/storybook/fake-server/coordinators.ts` 的 `answerCoordinatorQuestion` 实现同样的回答规则，由 `apps/web/test/coordinator-fake-contract.test.ts` 和 Server 的 `apps/server/test/coordinator-api.test.ts` 对着同一批规则守着。
- **通知只有记录**：`crd_notices` 现在只被写，没有任何代码读它去发系统通知或 Web Push（`packages/http/src/push.ts` 也没有 Coordinator 的内容类型）。投递在 `kb/plans/coordinator/http-and-push.md` 的 11b，还没做。

### 方案

一次 `ask_user` 调用写出 1 到 4 行 `crd_questions`，它们靠同一个 `askedEntry` 成组；回答改成「提交一组」：一个接口、一个事务、一条 `user.answer`；Web 把答题卡拆成 Thread 里的组卡和浮在 Thread 下部的答题面板，面板里的选择先存在本标签页的草稿里，提交时才发。

关键决定：

| 决定 | 理由 | 否决的备选 |
|---|---|---|
| **组的标记就是 `askedEntry`**，不加列、不迁移 | 一次调用一条 entry，同组的题 `askedEntry` 必然相同，不同组必然不同；旧数据每题都是自己的 entry，自动是只有一题的组。Thread 上画组卡的位置本来就按它找 | 加 `crd_questions.group` 列并把旧行回填成 `asked_entry`：多一次迁移，值和 `askedEntry` 永远相等，没有新信息 |
| `ask_user` 参数改成 `questions[1..4]`（每项 `question`、`impact`、`options`、`recommend`），`for_worker` 提到最外层 | 一组替同一个 Worker 问，PRD 要求；`for_worker` 放在每题里会允许一组里混着问，要另外校验 | 保留旧的平铺形状并存：Router 要在两种形状里选，提示词变长；这个功能没有对外的兼容要求 |
| 整个调用原子：任何一题不合格，整组不写，调用记成被拒绝 | `callTool` 的处理函数本来在 savepoint 里，抛 `refuse` 就整体回滚；不会出现「Q1 问出去了、Q2 没有」 | 部分成功：Router 要对账哪些问出去了 |
| 新增 `status` 值 **`skipped`** | 跳过的题要离开等待、不再通知，又不是回答也不是取消；Router 在 `list`、`read` 里要能看出来；`kb/docs/coordinator/foundation/00-terms.md` 已写成 `skipped`（那里留给 Tech Design 定的值的名字） | 记成 `answered` 加空回答：Router 和界面都要靠「回答为空」猜；`cancelled`：原因字段是 Router 写的，语义不对 |
| 回答接口按组：`POST /api/coordinators/:id/question-groups/:group/answer`，`:group` 就是 `askedEntry`，请求体 `{ answers: [{ n, option?, text? }] }` | 一次提交一个事务；没出现在 `answers` 里的 `open` 题算跳过，所以「没碰过」和「跳过」在线上是同一件事，Web 不用发多余的字段 | 每题仍一个接口、提交时连发：几个请求可以只成功一部分，Router 会被叫醒几次，正是要解决的问题 |
| 旧的单题接口**删掉** | Web 是唯一调用者（e2e 试验台是另一处，见逻辑变动），这类接口改动不做向后兼容（根目录 `AGENTS.md`） | 保留：两条路径写同一份状态，要同时守着 |
| 提交时只处理 `open` 的题；`answers` 里指向已取消的题的项**忽略**，不报错 | PRD 验收 7：答题中途 Router 取消一题「不挡提交」。用户填的那一项对应的题已经不需要回答了 | 整个提交被拒绝：用户要重开面板重来 |
| 一条 `user.answer` 的内容：`{ answers: [{ n, option?, text? } \| { n, skipped: true }] }`，`links` 是提交时还 `open` 的那几题（按 `n` 排） | 和 `kb/docs/coordinator/foundation/08-thread.md` 的「`links` 是提交时还 `open` 的那几题」一致；旧 entry 的 `{option?, text?}` 形状不动，读的地方认两种 | 把旧形状也迁成新形状：要改历史 entry，而 entry 写入后不改 |
| 给 Router 的文字：每题一段，段内格式和现在一样（`Q2\nOption: b\n<原文>`），跳过的写 `Q2\n(No answer provided)`，段与段之间空一行 | 只有一题时和现在逐字相同，旧快照不变；`(No answer provided)` 复用 `packages/prompts/src/blocks/answers.ts` 的 `NO_ANSWER`，Issue 页面的多题提问已经这样告诉 Agent | 新写一句「用户跳过了」：又多一处固定文字 |
| 通知：一组只记**一行** `crd_notices`，`ref` 是组里第一题的短 ID，`payload` 加 `count`；投递不在本期 | 通知意图和题在同一个事务，一组一行就是「一组只通知一次」；投递还不存在（见现状）。这条要在 PRD 验收 1 的验收方式里写明 | 每题一行再让投递去并：投递还没写，现在就把并的责任留给它 |
| 摘要的 `attention` 里 Question 按**组**列：一组一条 | 首页和「等你回答」条每组一行（PRD） | Web 自己按 `askedEntry` 合并：首页的计数 `attentionCount`、最多 20 条的截断都在 Server 算，合并要在 Server |
| Web 的面板草稿存 `sessionStorage`（键含 Coordinator ID 和组），不进 `coordinatorDrafts` | PRD 验收 6 要求刷新页面后已选的还在。现有的答题卡草稿只在版本变化的刷新里交接，普通刷新会丢，所以「和现在的答题卡一样」做不到，要新做；Issue 页面的提问草稿已经是这个做法（`lib/question-draft.ts`，`sessionStorage`，登出时清） | 并进 `coordinatorDrafts` 并加 `localStorage`：它是给 Router 的话的草稿，生命周期不同（End、换主机清空的规则不同） |
| 面板打开的是哪一组、哪一题展开，放在 `CoordinatorWorkPage` 的状态里，不存草稿 | 这是视图状态；刷新后回到没打开面板，符合 PRD（「再打开」） | 写进地址的 query：地址已经有 `question`、`flag`、`worker`，再加会让「点 Q2」的语义难读 |

### 数据变动

不加表、不加列，**没有 SQL 迁移**（`apps/server/AGENTS.md`「迁移」不适用）。变的都是 JSON 或文本值的类型：

- `packages/coordinator/src/schema.ts`：`crdQuestions.status` 的类型加 `'skipped'`；`crdNotices.payload` 的类型加 `count?: number`（旧行没有，读的人当 1）。跳过的题 `answer` 为 `null`，`answeredBy` 记提交的人，`statusSince` 是提交时刻。
- `crd_entries.content`（`user.answer`）多一种形状 `{ answers: [...] }`；旧形状继续存在、继续能读。
- `packages/http/src/coordinators.ts`：
  - `CoordinatorQuestion.status` 加 `'skipped'`。
  - 新类型：`CoordinatorQuestionGroupAnswerInput`（`{ answers: { n: number; option?: string; text?: string }[] }`）、`CoordinatorQuestionGroupAnswerResponse`（`{ rev, questions, entry }`，`questions` 是这一组的全部题）。删 `CoordinatorQuestionAnswerResponse`；`CoordinatorQuestionAnswerInput` 留着（`CoordinatorQuestion.answer` 和旧 entry 的内容用它）。
  - `EntryContent['user.answer']` 改成旧形状和 `{ answers: ({ n; option?; text? } | { n; skipped: true })[] }` 的联合。
  - `CoordinatorAttention` 的 `question` 项改成一组一条：`{ kind: 'question', n（组里最小的还 open 的题号）, askedEntry, count（这一组一共几题）, question（组里第一题的问题）, impact（同一题的）, forWorker, since（这一组提出的时刻）}`。`attentionCount` 数组数。
- `API_VERSION` 加一，`apps/server/src/http/api-contract.ts` 里换路由、记新路由的响应状态，运行 `pnpm api:contract --record --base HEAD`。

### 逻辑变动

**`packages/prompts`**（发给 Agent 的文字都在这里，改之前读 `kb/docs/agent-messages.md`，同一次提交更新它的第五组那几行）

- `coordinator/work-tools.ts`：
  - `workToolsText.ask_user` 改成说明「一次 1 到 4 题，相关的问题放在同一次里问；`for_worker` 对整组」；`workParam` 加 `questions`，其余沿用。
  - `questionAnswerText`、`questionAnswerSummary` 换成按条目的版本：`questionAnswersText(items)`、`questionAnswersSummary(items)`，`items` 是 `{ ref, option?, text?, skipped? }[]`。`skipped` 用 `blocks/answers.ts` 的 `NO_ANSWER`。
- `coordinator/refusals.ts`：`invalid_question` 的话改成「每一题都要……」，并说明至多 4 题（数量不对由 zod 在工具边界拒绝，文字是 `issues()` 给的，见 `tools/table.ts`）。
- `coordinator/router.ts`：系统提示词里 `ask_user` 那一句补半句「相关的问题一次问完」。
- 提示词快照：`packages/coordinator/test/messages/` 的 `router-tools.json`、`router-system-prompt.txt` 会变，加一份 `group-answer.txt`（给 Router 的组回答文字）；看过 diff 再 `-u`。

**`packages/coordinator`**

- `src/tools/work-tools.ts`：`ask_user` 的参数用 `z.array(item).min(1).max(4)`；`tool()` 辅助只给最外层的键加说明，所以 `item` 里每个字段要自己 `.describe(workParam[...])`。`for_worker` 的检查（`unknown_worker`、`archived_worker`）不变，对整组做一次。处理函数调 `askQuestions`，返回 `text: refs.join(', ')`、`links: refs`（只有一题时仍是 `Q1`）。
- `src/components/questions.ts`：`askQuestion` 换成 `askQuestions`：先对每一题做现有的校验（非空、至少两个互不相同的选项名、`recommend` 在选项里），再按 `max(n)+1` 起连续插入，同一个 `askedEntry`，`links`（Worker 最近一条已送达的回复）只算一次；调一次 `recordQuestionNotice`。`saveAnswer` 换成 `saveGroupAnswer(tx, id, group, items, by, at)`：
  - 取 `askedEntry === group` 的行；没有 → `question_not_found`；没有 `open` 的 → `question_not_open`。
  - `items` 里 `n` 不在这一组、重复、选项不属于那一题、既没选项也没有非空白文字 → `invalid_answer`；指向非 `open` 的题的项忽略。
  - 对每个 `open` 的题：有项就写 `answered`（选项和文字原样），没有就写 `skipped`；返回 `links` 和 `answers`（按 `n`）。
  - `waitingSince` 等只看 `open`，跳过之后 Worker 的 `waiting_user` 自然结束。
- `src/commands.ts`：`answerQuestion` 换成 `answerGroup(ctx, id, group, items, by)`：`requireState(open)`，调 `saveGroupAnswer`，`appendEntry` 一条 `user.answer`（`from: 'user'`、`to: 'router'`、`expects: 'reply'`，所以只叫醒一次）。`src/index.ts` 的 `Coordinators.answerQuestion` 同步换名。
- `src/store.ts`：`recordQuestionNotice` 改成收一组行，`ref` 用第一题，`payload` 加 `count`。
- `src/composer/batch.ts`：`entryText` 和 `lineText` 里 `user.answer` 的分支经一个小函数 `answerItems(entry)` 取条目：新形状直接用，旧形状用 `links[0]` 加 `option`、`text`；再交给 prompts 的两个新函数。`entryBody` 对 `user.answer` 仍不截断。
- `AGENTS.md` 的入口表、「Question 由 Router 的 `ask_user` 和 `cancel_question` 维护……」那段改成按组。

**`apps/server`**

- `src/http/schemas.ts`：删 `coordinatorQuestionNumber`、`coordinatorAnswerBody`；加 `coordinatorQuestionGroupParam`（正整数，同 `coordinatorOrdinalParam`）和 `coordinatorGroupAnswerBody`（`{ answers: z.array({ n, option?, text? }) }`，`strict`，允许空数组：全部跳过）。
- `src/http/app.ts`、`src/http/api-contract.ts`：路由换成 `POST /api/coordinators/:id/question-groups/:group/answer`，状态 `200`；错误码沿用（`400 invalid_request`、`404 not_found`、`409 question_not_open`、`409 coordinator_ended`）。
- `src/domain/coordinators.ts`：`answer` 换成 `answerGroup(id, group, input, by)`，调 `api.answerGroup`，读回这一组的题和新写的 entry，返回 `{ rev, questions, entry }`；`coordinatorCommand` 的错误映射不变。
- `src/domain/coordinator-views.ts`：`coordinatorSummary` 读出这个 Coordinator 的全部题（不只 `open`），按 `askedEntry` 分组，留下至少有一题 `open` 的组，组装成上面的 `attention` 项；`coordinatorAttention` 的类型随之改。`questionView` 不变。
- `src/cli/coordinator-inspect.ts`：`describeEntry` 的 `user.answer` 分支认新形状；「Question」一节给 `skipped` 写「没回答」；「值得看的」里「回答分 N 次送达」的算法按 `links` 判断，同一条 entry 里的几题只算一次，不用改，加一条测试守着。

**`packages/http`**：上面「数据变动」的类型。根目录 `AGENTS.md` 要求这个包的改动单独提交，提交说明写明原因（Server 和 Web 共用的契约）。

**`apps/e2e`**

- `src/coordinator-bench.ts`：`answer <ID> <题号> ...` 改成按组：`answer <ID> --q <n> [--option <名>] [--text <原文>] [--q <n> ...]`，没列出的题算跳过，组由第一个 `--q` 所在的题查出来（读全貌里的 `askedEntry`）。`USAGE` 和 `kb/docs/stack.md`「Coordinator 试验台」的表同步。`apps/e2e/test/coordinator-bench.test.ts` 的 `answers a numbered Question…` 改写。
- 顺带：`defaults` 命令还在写账号的 Issue 默认，D299 之后新建的 Coordinator 不读它，`stack.md` 里那段「需要让……先运行 `defaults`」已经过时。本期不改，记在风险里。

**`apps/web`**

- `src/lib/coordinator-question.ts`（纯函数，所有地方的字都从这里出，R7）：
  - `questionGroups(questions)`：按 `askedEntry` 分组，每组按 `n` 排；`openGroups` 按等得最久的在前；`askBar` 改成按组、仍最多三行，「还有 N 个」写成「还有 N 组」；`groupHead(group)`（「app-download-planning 问了 3 个问题：第一题…」，一题时「…问：问题」）供「等你回答」条和首页共用；`groupRows(group)`（组卡每题一行：状态、Q、问题、答了什么）；`answerRange(links)`（`Q1–Q3`，不连续写 `Q1、Q3`）。
  - `closedWords`、`answerWords`、`optionKey`、`recommendWords`、`replySeq` 保留。`answerDraftKey` 删。
- 新文件 `src/lib/coordinator-answers.ts`（纯函数）：面板草稿的形状 `{ [n]: { option?: string; text: string; skipped: boolean } }`；`pick`、`write`、`skip`、`reopen` 这几个变化；`isAnswered`（有选项，或文字非空白，且没跳过）；`progress`（已答几题、没答几题，只数 `open` 的）；`nextToExpand`（选中、跳过之后下一个还没处理的题，没有就都收起）；`submission(group, draft)`：只含 `open`、未跳过、有内容的题，文字一个字符不改；`warning(group, draft)`（「还有 N 题没答，Router 会看到它没有回答」「一题都没答，Router 会看到都没有回答」）。跳过一题会丢掉它已选的和已写的（用户明确不答了）。
- 新文件 `src/lib/coordinator-answer-draft.ts`：按（Coordinator ID，组）存草稿，后端是 `sessionStorage`（拿不到或写不进时不抛错、只是不留，照 `lib/question-draft.ts`），读出来时和这一组现在的题对一遍，对不上的项丢掉；`clear` 在提交成功、组里再没有 `open` 的题时调；登出和换主机的清理挂在 `clearQuestionDrafts` 的两个调用处（`app/runtime.ts`、`app/use-logout.ts`）旁边。提交中的状态（`sending`）只在内存里。
- `src/lib/coordinator-sync.ts`：`answer(id, n, input)` 换成 `answerGroup(id, group, input)`，回执里的 `questions` 逐个写进全貌（沿用「回执按题各记水位」，`storeQuestion` 对每题调一次），`entry` 进 Thread 缓存；失败、回执丢失的处理沿用（`lib/coordinator-error.ts` 的 `answerLost`、`question_not_open` 重读），没有自动重发。`lib/api/client.ts` 的 `answerCoordinatorQuestion` 换成 `answerCoordinatorQuestionGroup`；`lib/api/types.ts` 的导出同步。
- `src/features/coordinator/QuestionCard.tsx`：拆成 `GroupCard`（组卡，不能作答；整张可点；还有 `open` 的题时右下「去回答」）、`AskBar`（每组一行）和供面板用的 `QuestionMaterial`（现在的 `CardBody`、`OptionWords`、`QuotedReply`，「看 X 的回复」不变）；`Answering` 和卡里的选项按钮、文本框删掉。
- 新文件 `features/coordinator/AnswerPanel.tsx`：头部、逐题的展开和收起一行、选项、「或者自己写…」（Enter 同选中）、「跳过这题」、被取消的题收成「已取消」加原因、底部进度、提示、「提交」；发送中「正在提交」，失败留着、写原因。打开时这一组全部被取消：写「这组问题已经取消」和原因，几秒后收起：收起的延迟由页面传进来（测试和故事里注入假的），组件里不自己写真实的等待。
- `ThreadColumn.tsx`：`AskedAt` 画 `GroupCard`；`Input` 里 `user.answer` 的气泡按条目一题一行，下方写 `answerRange`，点了滚到组卡（沿用 `onQuestion`）；`dock` 里 `AskBar` 之上放面板的锚点：一个零高度的相对定位容器，面板绝对定位贴着它的下沿向上长，高度用容器查询单位取 Thread 栏高的三分之一，不用脚本量（R10）；面板有阴影。
- `WorkersColumn.tsx`：Worker 的 session 里替它问的组画 `GroupCard`；点了在这一栏下部放同一个面板。面板在哪一栏出现由页面状态里的 `host` 决定，同一时间只有一个。`workerLine` 仍写 `Q<n> 问题`（它的第一道还 `open` 的题）。
- `CoordinatorWorkPage.tsx`：`answering` prop 换成 `GroupAnswering`（读写草稿、`submit(group, answers)`、`readEntry`）；页面状态加 `panel: { group, n, host } | null`；`GoQuestion`（`parts.tsx`）里的 `goQuestion(n)` 改成打开 `n` 所在组的面板并展开它（`Q2` 的链接、`?question=` 地址、首页的行都走它）；已 end 时不能打开。`pages/CoordinatorPage.tsx` 接真实数据，换掉 `answerDraftKey` 那一段。
- `CoordinatorHomePage.tsx`、`lib/coordinator-home.ts`：`inboxItem` 的 `question` 项用 `groupHead`；`homeRow` 的「等你 N」数组。
- 假 Server：`storybook/fake-server/coordinators.ts` 的 `answerCoordinatorQuestion` 换成 `answerCoordinatorQuestionGroup`，规则逐条和 Server 一样（忽略已取消、没有 `open` 的 409、一个 entry）；`storybook/coordinator/build.ts` 的 `question()` 加按组构造；`scenes/coordinator-questions.ts` 加一个三题一组、替 Worker 问的场景和一个不替谁问的两题一组；`work-demo.ts` 里 `demoAnswer` 按组。

### 实施步骤

先 `packages/http` 单独一次提交，之后各步按 BDD 先写测试、看它失败再实现。

- [x] 1. `packages/http`：类型改动（数据变动一节），单独提交 `a6d93eaf`
- [x] 2. `packages/prompts`：先改 `test/verbatim.property.test.ts` 和 `packages/coordinator/test/messages/` 的期望（新的两个文字函数、`ask_user` 说明），再实现；`kb/docs/agent-messages.md` 同步
- [x] 3. `packages/coordinator`：先写 `test/question-groups.test.ts`（见「测试与验证」），再改 `questions.ts`、`work-tools.ts`、`commands.ts`、`store.ts`、`batch.ts`；`pnpm test` 在包里通过
- [x] 4. `apps/server`：改 `coordinator-api.test.ts` 的期望，再改路由、校验、`coordinators.ts`、`coordinator-views.ts`、`coordinator-inspect.ts`；API 85 指纹已追加
- [x] 5. `apps/e2e`：试验台的 `answer`，`stack.md` 的表
- [x] 6. `apps/web` 纯函数和草稿存储：`coordinator-answers.ts`、`coordinator-answer-draft.ts`、`coordinator-question.ts` 的组函数，各自带测试
- [x] 7. `apps/web` 数据层和假 Server：`client.ts`、`coordinator-sync.ts`、`fake-server/coordinators.ts`、场景；对照测试 `coordinator-fake-contract.test.ts`
- [x] 8. `apps/web` 界面：`GroupCard`、`AnswerPanel`、`ThreadColumn`、`WorkersColumn`、`CoordinatorWorkPage`、首页；`CoordinatorQuestions.stories.tsx` 的故事和浏览器测试
- [x] 9. 文档：已同步 `server-api.md`、`web/data.md`、`glossary.md`、`storybook.md`、`stack.md`、`server-cli.md`、`agent-messages.md` 和 `packages/coordinator/AGENTS.md`。Foundation 已写明 `skipped` 和按组计时。
- [x] 10. 收尾：根目录类型检查及全量中的浏览器组通过，实机走查完成。`pnpm test --changed` 被既有七行术语挡住，包测试和脚本的结果另记在走查记录。

### 测试与验证

**按验收标准**（编号同 PRD）：

| # | 测试 |
|---|---|
| 1 | 包：`question-groups.test.ts` 一次 `ask_user` 三题 → 三行同一个 `askedEntry`、一行 `crd_notices`（`count` 3）、返回 `Q1, Q2, Q3`。Server：`coordinator-api.test.ts` 摘要里一组一条 `attention`、`attentionCount` 为 1。**通知的投递不在本期**，系统通知和 Web Push 只能验到「记了一行」，见风险 |
| 2、8 | 故事加浏览器测试（新文件 `test/coordinator-answer-panel.test.tsx`）：点「等你回答」的行，面板出现在 Thread 栏下部、高度约三分之一、下沿贴着条的上沿，面板上面的 Thread 还能滚动；Thread 里提问的位置是组卡、没有选项按钮，点组卡打开面板 |
| 3 | `coordinator-answers.test.ts`：选中、写话 Enter、两样都交、收起的再展开能改；故事走一遍「一次只展开一题，选中后下一题展开」 |
| 4 | 包：两题答、一题不提，提交一次 → 一条 `user.answer`、Router 只醒一次（`w.router.unplayed()` 里一条输入，文字里有 `(No answer provided)`）、Question 状态是 `answered`、`answered`、`skipped`；`coordinator-api.test.ts` 的响应；故事里气泡写「回答 Q1–Q3」、跳过的一行写「没回答」 |
| 5 | `coordinator-answers.test.ts` 的 `warning`：没答 0、1、全部三种文字 |
| 6 | `coordinator-answer-draft.test.ts`：写入、读出、对不上的项丢掉、存储抛错不影响；浏览器测试里刷新（重新挂载并保留 `sessionStorage`）后面板里已选的还在 |
| 7 | 包：提交前 Router `cancel_question` 一题，提交里带着它 → 忽略，`links` 不含它，其余照常；全部取消 → `question_not_open`。故事：面板打开着时假 Server 取消一题，那题变「已取消」，提交按钮仍可用 |
| 9 | `coordinator-answer-draft.test.ts`：两组的草稿互不影响；故事里在两行之间切换 |
| 10 | 包：一题的组和旧行为一致（`Q1\nOption: b\n<原文>` 逐字相同）；故事：面板里只有一题和「提交」 |
| 11 | 包：已 end 时 `answerGroup` 抛 `coordinator_ended`（Server 409）；故事：已 end 的 Coordinator 没有「等你回答」条，组卡点不开面板 |

**按代码的形状选的测试**（`kb/docs/testing.md`）：

- property（固定种子，包里 `question-groups.test.ts`）：任意一组题加任意的回答集合（含全空白文字、含多行文字、含只指向部分题）→ 每个 `open` 的题恰好变成 `answered` 或 `skipped` 之一、非 `open` 的不动；`user.answer` 的 `links` 恰好是提交时 `open` 的那几题；提交的非空白文字在给 Router 的文字里一个字符不少；同一个提交第二次永远 `question_not_open`、不多写 entry。
- property（`apps/web/test/coordinator-answers.test.ts`）：任意草稿操作序列之后，`submission` 不含被跳过的题，含的题文字与最后一次写入逐字相同；`progress` 的已答加没答等于 `open` 的题数。
- 对照（假 Server 对 Server）：`coordinator-fake-contract.test.ts` 补组回答的各条规则，和 `coordinator-api.test.ts` 逐条一致（状态、忽略已取消、409、一条 entry）。
- 对照（新旧文字）：旧形状的 `user.answer` 经 `answerItems` 得到的文字，与改动前的 `questionAnswerText` 的输出逐字相同（用一批固定样本做黄金对照）。
- 新写的测试和 property 要见过失败：把 `saveGroupAnswer` 里「忽略已取消」去掉、把 `skipped` 写成 `answered`，看对应的测试变红。

**必查的核对项**（`kb/docs/reliability-checklist.md`，预计命中）：R1（假 Server 和试验台跟上 Server）、R5（提交的回执丢失：不重发，重读为准）、R7（组的文字、「还有 N 题没答」只在 `coordinator-question.ts`、`coordinator-answers.ts` 各一处）、R9（面板在 Thread 栏和 Workers 栏之间换位置时，草稿在存储里，不在组件里；换位置不丢已选的）、R10（面板高度不靠量）。

**实机走查**（改了 Server 的 Coordinator 逻辑和提示词，按根目录 `AGENTS.md` 对着真实的 claude；本期没改 Issue 会话、Dispatcher、协议，所以 `kb/docs/verification-steps.md` 的 Issue 走查步骤不跑；用 `pnpm stack`，不用 `dev` 组，Router 和 Worker 用默认的 Sonnet）：

1. 在 `apps/e2e` 起 `pnpm stack up`，`pnpm stack new-repo`，`pnpm coordinator-bench project <目录>`、`pnpm coordinator-bench new <项目 ID>`。
2. `pnpm coordinator-bench say <ID> '<一句让它一次问你三件事的话，例如：我要给这个仓库加三个功能，开始前请先把范围、命名、测试方式问清楚>'`，`watch` 等它 `ask_user`。
3. 在 stack 的 Web 上（`agent-browser`，不抢用户的焦点）看「等你回答」条是一行、写着问了几个问题；点开面板，答两题、跳过一题，提交。
4. `pnpm coordinator-bench show <ID>`：一条 `user.answer`，只进一个 batch。
5. `cd apps/server && pnpm coordinator:inspect <ID>`：Question 一节两题 `answered`、一题 `skipped`，「值得看的」里没有「回答分 N 次送达」。用 `flow --seq <a>-<b> --full` 看一条 `user.answer` 的各题内容，三个 `links` 在 `--json` 的 entry 中核对。Router 在这一组上只多一个回合。用 `--json` 检查入批尝试的输入与 `inputItem`，确认跳过的题送过去时写作 `(No answer provided)`。
6. 再让 Router 提一组替 Worker 问的题（先让它开一个 Worker），在 Workers 栏的 session 里点组卡，面板在那一栏下部；提交后 Worker 不再 `waiting_user`。
7. 收尾 `pnpm stack down`，`mac-dev-cleanup --only browser`。

### 2026-12-04 走查记录

- API 85 指纹通过。真实 Claude Code 2.1.333 在隔离栈一次调用提出 Q1–Q3，三题共用 `askedEntry=5`，组条只占一行，数据库只记一条 `crd_notices`，`count=3`。
- 空页模型选择把 Worker 设为 Haiku。实际打开的 `phase10-check` 会话使用 Haiku，Router 使用 Sonnet。浏览器选第一题后收起、刷新并重新打开，原选择仍显示。随后填写第二题原文、跳过第三题。在点击提交前，Thread 没有 `user.answer`。
- 浏览器提交产生 `#10 user.answer`，链接 Q1–Q3，在 B3 只有一次带 `inputItem=29` 的尝试，结果为 `replied`。Router 输入有第二题的首尾空白和换行，第三题写 `(No answer provided)`。回顾未报拆成多次送达。820×620 至 1440×960 缩放时面板处在 Thread 栏内并接在组条上沿。
- Router 再替同一个 Worker 提出 Q4–Q5，组内两题都指向它已送达的回复 `#7`。从 Workers 栏打开时页面只有一个面板，处于该栏。一次提交回答两题，Worker 从 `waiting_user` 回到 `idle`。Router 对这一组也只有一个已送达的回答 batch。
- 程序核对：假 Server 对照测试和试验台命令通过（R1）。取消计时用假时钟，缓存中缺题的深链用受控响应（R3）。响应丢失时只重读，已关闭的组返回 409（R5）。组摘要和提交提示使用同一套文案函数，`skipped` 显示「没回答」（R7）。跨组、跨栏、刷新后草稿保留，面板高度用容器单位（R9、R10）。
- `pnpm typecheck` 通过。`pnpm test --changed e0ecace5` 在术语关卡报出和开工前相同的七处，全部位于本期未改路径。`pnpm test:all` 的浏览器组 317 通过、2 跳过；托管端到端 67 通过、1 跳过，Web 构建、中转慢测试和发布脚本测试通过。包测试中本期新增或改写的测试通过；三处失败位于未修改的 `apps/cli` 的 `plan show`、`apps/dispatcher/test/privacy-commands.test.ts`、`apps/server/test/monitor.test.ts`。脚本组的术语用例报同一批七处，另有 `verification-output.test.ts` 的临时 Git 历史用例失败。完整日志为 `tmp/test-runs/all-20261204-202752.log`。
- 证据见 `tmp/2026-12-04-coordinator-questions-and-models/` 的 `grouped-joint-evidence.json`、`grouped-worker-inspect.json`、`grouped-joint-flow.txt` 和 `screenshots/10.3-*.png`。

### 风险与待定

- **PRD 与现状有出入（已按 PRD 目标处理，需要用户知道）**：PRD 说草稿「和现在的答题卡一样」刷新后还在，实际现在的 Coordinator 答题卡草稿只在版本变化的刷新里交接，普通刷新会丢。本期新做了 `sessionStorage` 的存储来满足验收 6，没有改 PRD 的要求。
- **通知投递不在本期（用户已定），PRD 验收 1 只验到记录**：见「现状」。「一组只通知一次」在本期落成「一组只记一行通知」；系统通知和 Web Push 的投递是 `kb/plans/coordinator/http-and-push.md` 的 11b，它读 `crd_notices` 时要认 `payload.count` 和「这一组还有没有 `open` 的题」。用户已定：11b 不并进本期，验收 1 只验「一组只写一行通知」。
- **Question 的时钟按组算**（用户已定）：代码里还没有 Question 的时钟（`occurrence` 一直是 1），不在这两期里。做时钟时：起点取组里最早的 `createdAt`，组里所有题都不再 `open`（答了、跳过、取消）才停；再通知也是一组一次。`foundation/12-sessions-clock-faults.md` 里「待定」的那条由另一个任务改成这个决定。
- **跳过丢掉已选的**：PRD 没写「选了又点跳过」会怎样，这里取「丢掉已选的和已写的」。如果用户希望保留文字，改 `skip` 一处。
- **「还有 N 组」**：「等你回答」条超过三行时的文字 PRD 没写，沿用 D140 的写法、数单位改成组。
- **长期开着的 Router 会话**：已经在跑的 Router 会话手里还是旧的 `ask_user` 形状，调用会被 zod 拒绝，拒绝文字里有哪个字段不对；换一条 session 就有新的形状。dev 上没有问题，写进走查前的准备（走查用新建的 Coordinator）。
- **`:group` 就是 `askedEntry`**：如果以后一次 `ask_user` 可能写出不止一条 entry，或者要把组和 entry 脱钩，才需要补 `group` 列。现在不需要，决定可逆（那时补一次迁移，回填 `asked_entry`）。
- **面板高度和位置**：用容器查询单位取三分之一高度、贴着 `dock` 里「等你回答」条的上沿，依赖 `ThreadColumn` 现在的结构（`dock-in` 里错误条、`RouterBar`、`AskBar`、输入框的顺序）。先在一个故事里把位置做对再接数据；窄窗口和矮窗口按 `coordinator-question-narrow.test.tsx` 现有的几种尺寸再测一遍。
- **试验台 `defaults` 命令和 `stack.md` 那段说明已过时**（D299 之后新建的 Coordinator 不读账号的 Issue 默认）：不在本期，选模型那一期的试验台会加 `models` 命令，到时一起处理。
