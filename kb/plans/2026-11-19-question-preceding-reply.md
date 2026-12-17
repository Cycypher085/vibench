---
created: 2026-11-19
tags:
  - web
  - server
  - attention
  - activity
  - question
---

# 提问时，把 Agent 在提问之前说的话一起给人看

## PRD

### 背景

Agent 经常先写一段完整的结论或分析，再用提问工具问你几个问题，问题本身只是从那段话里压缩出来的一两句。现在「待你处理」的提问卡片只显示问题和选项，那段话只有进了会话栏才看得到；回答以后，Issue 动态里「Agent 问了你 2 个问题」这一条也只有问题和回答，那段话在动态里哪儿都没有。

live 的 #83 就是这样：Agent 先写了 1136 字的结论，里面有时间线表格和对「漏洞」的具体举例，然后问了两个问题。用户在待你处理里只看到问题，没看到那段话，误解了问题的意思，给了错误的指示，只好打断并结束会话。

### 目标

- 回答提问之前，不进会话就能在待你处理里读完 Agent 在提问之前说的话。
- 回答以后，在 Issue 动态里也还能看到当时的那段话，不用进会话去翻。

### 功能与交互

**提问之前说的话指哪一段**：同一回合里、提问之前 Agent 写的最后一段话。这些情况都不算，没有就不显示：

- 上一回合说的话。
- 你在这之后发过的消息之前的话。
- 这一回合更早的提问或 plan 之前的话。比如先问了一次，你答完它没说话就接着问第二次，第二次就没有前文。

前面那些「正在查……」之类的进度话不显示，只取最后一段。

**待你处理的提问卡片**

- 那段话放在问题和选项的上面，读的顺序和会话里一样：先读话，再答题。
- 显示方式和「回合结束」卡片里 Agent 的最后一段话一样：按 Markdown 显示，不加框。超过一屏（1600 字或 24 行）就折叠，底部渐隐，下面有「展开全文（N 字）」，展开后变成「收起」。展开状态按这段话记住，后退回来时还在。
- 没有前文时，卡片和现在一样，只有问题和选项。
- 手机上的分题显示和切换题目时的滚动照旧。

**Issue 动态里「Agent 问了你 N 个问题」这一条**

- 有前文时，卡片里先是那段话的开头（和「Agent 回复了你」一样：最多四行，去掉 Markdown 符号，后面还有内容时以「…」结尾），下面照旧是每题和你的回答。
- 展开按钮写「展开全文和选项」（没有前文时仍是「展开选项和回答」）。展开后，开头换成整段话（按 Markdown 显示，要从会话里读；读的时候和读不到时照旧显示开头并说明只是开头，可以再试），下面照旧是每题的全部选项和你的回答。
- 还在等你回答时，这一条照旧只是指向上方待你处理的那一行，那段话在待你处理里看。
- 以前的提问也一样显示，包括 #83 那次，不用等以后的新提问。

**回合结束时不重复记**：你答完问题以后，Agent 没再说话就结束了回合，提问前的那段话不会再被记成一条「Agent 回复了你」。它已经在提问那一条里了，再记一条是重复，时间也不对。

**用到的地方**：Claude 和 Codex 的提问都一样。

### 不做的事

- 推送通知不变，提问的推送仍然写第一个问题。
- 首页的待你处理、Workbench 侧栏「待关注」的卡片不变，它们只写一行在等什么，点进去才是这张卡片。
- 会话栏里的提问卡片不变，会话里那段话本来就在上面。
- plan 审阅不变：交 plan 之前说的话不放进 plan 的卡片和动态。
- 较早会话（不是主会话）的提问不进待你处理，这次也不改。

### 验收标准

1. Agent 先写一段话再提问时，Issue 页的待你处理里，问题上面是那段话；超过 1600 字或 24 行时折叠，可以展开全文。
2. Agent 直接提问、前面没说话，或者只有上一回合说的话时，待你处理和现在一样，只有问题。
3. 同一回合里先问一次，答完后 Agent 没说话又问第二次，第二次的卡片上面不显示第一次之前的那段话。
4. 回答之后，动态里「Agent 问了你 N 个问题」这一条先是那段话的开头，再是每题的回答；「展开全文和选项」后能看到整段话和全部选项。
5. #83 那次提问在动态里显示它之前的那段结论。
6. 答完问题后 Agent 没说话就结束回合，动态里不多出一条「Agent 回复了你」。Agent 答完后说了话，照旧记那句话。
7. 提问的推送通知内容不变。

## Tech Design

### 现状

- **待你处理**：`apps/web/src/features/workbench/PendingAction.tsx` 的 `QuestionTask` 用 `useTimeline(issue.session?.id)` 取主会话的时间线，`awaitingAnswer`（`lib/timeline.ts`）找到在等的请求，只渲染 `QuestionForm`。回合结束一类的卡片经 `ReportWords` → `LastWords` 显示 Agent 的最后一段话：`lastReply(items)`（`lib/workbench-view.ts`）找最后一个 `turn_end` 之前的 `assistant_text`；折叠阈值是同文件的 `FOLD_CHARS = 1600`、`FOLD_LINES = 24`，展开状态是 `useEntryState(\`last-words:${reply.id}\`)`。`LastWords` 里还有把回报文件的路径画成 `PathChip` 的逻辑，提问没有回报，用不上。
- **动态记录**：`apps/server/src/domain/sessions/activity-events.ts` 的 `activityEvents` 在请求条目到来时记 `question`，`data` 是 `{ requestId, count }`（`packages/http/src/activities.ts` 的 `ActivityDataByKind`）。`turn_end`（`outcome: 'completed'`）时由同文件的 `replyOfTurn` 取「上一个 `turn_end` / `session_ended` / `session_interrupted` 之后最后一条 `assistant_text`」记成 `agent_reply`。`replyOfTurn` 不在请求处停下：答完提问后 Agent 没再写字，提问前的那段话会在回合结束时被记成 `agent_reply`。
- **动态读取**：`apps/server/src/domain/activities.ts` 的 `toActivityView` 给 `question` 现算 `subject`（`ActivitySubjectByKind['question']`：`state`、`questions`、`comment`、`viaMessage`），subject 不入表。Web 的 `lib/activities.ts` 把它变成 `ActivityContent` 的 `question`（`rows`）；`features/workbench/IssueActivity.tsx` 的 `Content` 对 `question` 渲染 `QuestionRows`，`expansion` 给「展开选项和回答」，`Detail` 渲染 `QuestionDetail`。`agent_reply` 的预览和全文是 `TextContent` / `FullText`：预览用 `plainPreview` 加 `line-clamp-4`，全文用 `api.getItem(sessionId, itemId)` 读（`queryKeys.itemText`）。
- **Storybook**：`apps/web/src/storybook/fake-server/activities.ts` 的 `updateSubject` 照 Server 拼 question 的 subject。`scenes/questions.ts` 的 `asked()` 已经在请求前写了一句 `.text('开始之前有一个问题需要你决定。')`；`pages/IssuePage.stories.tsx` 用 `scenes.waitingQuestion()`（`scenes/workbench.ts`）。

### 方案

规则只有一条，叫「提问前的回复」：从提问的请求条目往前找，遇到的第一个 `assistant_text` 就是它。遇到下面这些条目先停下，就没有前文：`turn_end`、`session_ended`、`session_interrupted`、`user_message`、`request`（更早的提问或 plan）。工具调用之类的其他条目跳过。

两处各自用这条规则：

- **待你处理**由 Web 在已有的时间线上找，不改接口。
- **动态**由 Server 在 `toActivityView` 里现算，放进 question 的 subject（`reply`），Web 照 `agent_reply` 的方式显示预览和全文。

`replyOfTurn` 加上「遇到提问请求就停」，避免重复记。

关键决策：

- **subject 里现算，不写进 data 快照**：那段话写下后不会变，现算和快照结果一样。现算的好处是历史上的提问（包括 #83）不用迁移数据就能显示。代价是每条 question 活动读的时候多一次按会话、按 id 范围的查询，question 活动本来就要查两次。被否决的做法：写进 `data` 再加一个回填迁移，要多做一次数据迁移，换来的只是少一次查询。
- **放进提问那一条，不单独记一条「回复了你」**：这是用户在讨论里定下的，两条分开以后，话和问题读起来就接不上了。
- **Web 和 Server 各写一份规则，不另开接口**：待你处理手上已经有整段时间线，按 id 往前找几条就够了。让待你处理去读动态，会多依赖一份数据。两处规则一样，在两处的注释里互相指明，各自都有单元测试（`lib/timeline.ts` 的 `ENDS_TURN` 和 Server 的 `TURN_ENDING_KINDS` 就是这样互相指的）。FakeServer 直接引用 Web 的那份。
- **`replyOfTurn` 只在提问请求处停，plan 请求照旧**：plan 的卡片和动态不显示交 plan 之前的话，在 plan 请求处也停的话，那段话会从动态里消失。PRD 说了这次不碰 plan。
- **推送不变**：PRD 定的，不动 `domain/push.ts`。

### 数据变动

- `packages/http/src/activities.ts`：`ActivitySubjectByKind['question']` 加可选字段 `reply?: { itemId: number; excerpt: string; length: number }`。`itemId` 是那条 `assistant_text` 的会话条目 id，`excerpt` 取前 300 个字符（和 `agent_reply` 一样用 `slice(0, 300)`），`length` 是全文长度。没有前文时不带这个字段。
- 表结构和活动的 `data` 都不变，不用迁移。
- 接口：response 加了字段，`API_VERSION` 加一（写 plan 时 `packages/connection/src/version.ts` 是 62，实现时以当时的值为准）。`apps/server/src/http/api-contract.ts` 加一条，例如 `API_QUESTION_REPLY = { activities: ['question.subject.reply'] }`，在根目录跑 `pnpm api:contract --record --base HEAD`。

### 逻辑变动

**Server**

- `apps/server/src/domain/activities.ts`：
  - 新增 `replyBeforeRequest(tx, sessionId, requestItemId)`：在 `sessionItems` 里查同一会话、`id < requestItemId`、kind 属于 `assistant_text` 和上面那几种停止条目的最后一条。它是 `assistant_text` 就返回，否则返回 undefined。注释写明和 Web 的 `replyBefore` 是同一条规则。
  - `toActivityView` 的 question 分支：`row.sessionId` 和 `row.sessionItemId` 都在时调用它，有结果就在 subject 里加 `reply`。
- `apps/server/src/domain/sessions/activity-events.ts`：`replyOfTurn` 找边界时，除了 `turn_end` / `session_ended` / `session_interrupted`，也把 `request` 且 `data.request.kind === 'question'` 的条目当边界，可以用 `json_extract(data, '$.request.kind')`，写法以 `sessionItems` 里请求条目的实际 data 形状为准。注释说明为什么在提问处停、为什么不在 plan 处停。
- `subjectActivityEvents` 不用改：前文写下后不会变，question subject 的推送时机照旧。

**Web**

- `apps/web/src/lib/workbench-view.ts`：在 `lastReply` 旁边新增 `replyBefore(items: Item[], requestId: string): AssistantTextItem | undefined`，按上面的规则从那条请求往前找；找不到请求、或前文不在已读到的时间线里，都返回 undefined。注释指向 Server 的 `replyBeforeRequest`。
- `apps/web/src/features/workbench/PendingAction.tsx`：
  - 把 `LastWords` 里显示一段回复的部分（Markdown、折叠、渐隐、「展开全文（N 字）」、`useEntryState` 记住展开）抽成一个只吃 `reply` 条目的组件，例如 `ReplyText({ issueId, reply, files })`。`LastWords` 改用它，行为不变。
  - `QuestionTask`：拿到 `request` 后用 `replyBefore(timeline.data.items, request.requestId)` 找前文，有就在 `QuestionForm`（或未知形状时的 `RequestEntry`）上面放 `ReplyText`，`files` 传空。两者之间的间距照回合结束卡片里话和按钮的间距。
- `apps/web/src/lib/activities.ts`：`ActivityContent` 的 `question` 加 `reply?: { excerpt; length; truncated; fullTextTarget }`。在 question 分支里由 `subject.reply` 拼出来，`fullTextTarget` 是 `{ sessionId: activity.sessionId, itemId: reply.itemId }`，没有 `sessionId` 时为 null。
- `apps/web/src/features/workbench/IssueActivity.tsx`：
  - `Content` 的 question 分支：有 `reply` 时，先显示预览，展开时显示全文，复用 `TextContent` / `FullText` 的显示，把它们改成能接这几个字段就行，不复制一份。下面再显示 `QuestionRows`。
  - `expansion`：有 `reply` 时返回「展开全文和选项」，没有时照旧。
- `apps/web/src/lib/attention.ts`：`attentionTasks.question.content` 改成「提问前的回复、全部问题和选项」。
- `apps/web/src/storybook/fake-server/activities.ts`：`updateSubject` 的 question 分支用 `replyBefore` 在 `stage.items(item.sessionId)` 里找前文，拼出 `reply`。

**文档**

- `kb/docs/web/workbench.md`：「待你处理」里补提问卡片显示前文的规则（取哪一段、放在哪、怎么折叠）。「动态」里补提问那一条的预览和「展开全文和选项」。
- `kb/docs/server-api.md`：活动 kind 表里 `agent_reply` 那行补「不取提问之前的那段话」。question subject 那段补 `reply` 及其规则。
- `kb/docs/glossary.md`：先查有没有现成的说法。没有就加一条「提问前的回复」：同一回合里提问之前 Agent 写的最后一段话。

### 实施步骤

- [ ] 1. Web：在 `test/workbench-view.test.ts` 写 `replyBefore` 的用例（见下），实现 `replyBefore`。
- [ ] 2. Server：在 `test/activities.test.ts` 写 question subject 带 `reply` 的用例和 `replyOfTurn` 不重复记的用例，实现 `replyBeforeRequest`、question subject 的 `reply`，再改 `replyOfTurn` 的边界。
- [ ] 3. `packages/http` 加 `reply` 字段，`API_VERSION` 加一，更新 `api-contract.ts` 并记录指纹。这一步单独提交，提交说明写明原因。
- [ ] 4. Web 待你处理：抽出 `ReplyText`，改 `QuestionTask`。
- [ ] 5. Web 动态：`lib/activities.ts` 的 question content（在 Web 的 `test/activities.test.ts` 补 reply 的 truncated 和 fullTextTarget 用例），改 `IssueActivity.tsx` 的显示和展开文字。
- [ ] 6. FakeServer 的 subject 加 `reply`。在 `IssuePage.stories.tsx` 的等你回答故事里加断言，检查待你处理里有那句前文。另加或改一个已回答提问的场景，检查动态里那一条有前文的开头。截图看一眼。
- [ ] 7. 改文档：workbench.md、server-api.md、glossary.md、`attention.ts` 里的说明。
- [ ] 8. 收尾：根目录跑 `pnpm test --changed`、`pnpm typecheck`、`pnpm test:stories`，按 `kb/docs/reliability-checklist.md` 核对后提交（`Verified: unit, stories`，走查后再加 `walkthrough`）。

### 测试与验证

| 验收标准 | 测试 |
|---|---|
| 1、2、3 | `apps/web/test/workbench-view.test.ts` 的 `replyBefore`：①「进度话 → 结论 → 工具调用 → 请求」取「结论」；② 上一回合的话 + `turn_end` + 请求：undefined；③ 话 + `user_message` + 请求：undefined；④ 话 + 请求 1 + 请求 2：请求 2 为 undefined、请求 1 是那段话；⑤ 请求不在时间线里：undefined。故事：`IssuePage.stories.tsx` 等你回答的故事里，待你处理显示「开始之前有一个问题需要你决定。」（`scenes/questions.ts` 的 `asked()`）。折叠沿用 `LastWords` 的现有行为，不另写测试 |
| 4、5 | `apps/server/test/activities.test.ts`：用 `dispatcher.emitMessage` 写一段 350 字的话，再 `emitQuestion`，活动里的 question `subject.reply` 是 `{ itemId, excerpt: 前 300 字, length: 350 }`，`itemId` 对应的条目原文完整；没有前文、前文在上一回合时没有 `reply`。Web 的 `test/activities.test.ts`：有 `reply` 时 content 的 `truncated`、`fullTextTarget` 正确，`expansion` 是「展开全文和选项」。#83 那次在 live 发布后到 Issue 页看 |
| 6 | `apps/server/test/activities.test.ts`：写一段话 → 提问 → 回答 → `message.result` 结束回合，不多出 `agent_reply`；回答后再写一句「收到」再结束，`agent_reply` 是「收到」 |
| 7 | 不改 `domain/push.ts`，现有推送测试照过 |

**真实的 claude**：这次改了 Server 记录动态的逻辑（`replyOfTurn`），用 `pnpm stack` 按 `kb/docs/verification-steps.md` 第 14 步「回答 claude 的提问」走一次。提示词在「用 AskUserQuestion 工具……」之前加一句「先用三行以上的一段话说明你接下来要问什么、为什么，再提问」。核对三处：

- ① 待你处理里问题上面是那段话。
- ② 提交第一种回答后，动态里「Agent 问了你 3 个问题」先是那段话的开头，展开能看到全文和选项。
- ③ Agent 回「收到」后，动态里的「Agent 回复了你」是「收到」，不是那段话。

第 17 步（提问时强制结束 Dispatcher）选走：确认 detached 的提问，待你处理照样显示前文。

### 风险与待定

- **前文和请求不在同一页时间线里**：待你处理只读最新一页，前文正好在页外时不显示（`replyBefore` 返回 undefined）。提问通常就在最新几条里，暂不为此多读一页。实现时如果发现等你回答时第一页常常不够，再考虑读前一页。
- **Claude 一条 assistant 消息里先有工具调用、后有文字**：这样的文字会排在请求之后，不算前文。实现时用一次真实提问，看条目顺序是否确实是「话 → 工具调用 → 请求」（#83 是这样：10309 话、10312 工具调用、10313 请求）。
- **Codex 的提问**：规则只看会话条目，按理和 Claude 一样。实现时看一下 Codex 提问时条目的顺序是否也是先话后请求（`apps/dispatcher` 的 Codex 适配），不是的话在这里补说明。
- **`json_extract` 查请求类型**：`replyOfTurn` 边界里区分提问和 plan，要按 `sessionItems.data` 里请求的实际字段写，先在 schema 或现有查询（如 `domain/activities.ts` 里查 `answerRequestId` 的写法）里确认路径。
