---
created: 2026-12-22
tags:
  - coordinator
  - search
  - router
  - tools
---

# 三期：给 Router 和 advisor 的回溯工具

总 plan：[index.md](index.md)。依赖一期 [thread-search.md](thread-search.md)（搜索的读取和匹配规则在那里）。来源：#134 的第 1、2 项；用户的回答 Q32–Q35 和 E:357 的说明。

## PRD

### 背景

对话进行久了以后，要找回之前说过的某件事，Router 没有工具可用（#134）。它现在只有两样：`read E:<编号>`（得先知道编号）和 `list entries`（按时间一页页往前翻）。在几千条的 Thread 里找「中间某次提到文档站的那句话」做不到；换了会话的新 Router 手里只有一份简报，更找不到。用户问「之前那个功能是在哪个 Coordinator 的哪个 Task 里讨论的」，它也答不了，因为它读不到别的 Coordinator。

### 目标

Router 和 advisor 能按**渐进式披露**的方式回溯（用户在 E:357 定的方向）：

1. 先搜：给几个词，得到可能相关的那几条，每条一行。
2. 再收窄：按谁说的、哪段时间、哪个 Coordinator 缩小范围。
3. 看上下文：像 `grep -C` 那样，看某一条上面和下面的几条；或者在收窄之后，一次看到几条命中和它们各自的上下文。
4. 最后读全文：对确定要看的那一条用现有的 `read`。

每一步返回的都尽量短，Agent 自己决定要不要走下一步。

### 功能

**搜索（新工具 `search`）**

- 给几个词，返回 Thread 里每个词都出现的条目，一条一行：编号、时间、谁说的、命中处前后的一小段。匹配规则和网页的搜索是同一条（按原文、空格分开的词都要出现、英文不分大小写）。
- 开头一行说一共多少条、按说话的人各多少条，让它知道该不该收窄。
- 默认最多给最近的 10 条，说明怎么要更早的。
- 可以收窄：
  - 谁说的：用户、Router、某个 Worker。
  - 时间：从哪天起、到哪天止。
  - 上下文：每条命中上下各带几条（0 到 5，默认 0）。带了上下文时，命中的那一行有记号，相邻命中的上下文连在一起不重复。
- 搜得到的内容：用户的话和回答、Router 的回复、Worker 的交回和发来的消息、各种操作里写的话（发给 Worker 的话、提问、Task、Decision、Flag、Status 等，和网页「全部消息」范围是同一张表）。操作的那一行带上它涉及的记录编号（T27、Q32、D5），所以「在哪个 Task 里讨论过」能从结果里直接看出来。

**默认搜当前 Coordinator，可以搜整个项目**（Q33）

- 加一个参数搜同一项目的全部 Coordinator，包括已经 End 的。
- 搜整个项目时先给概况：每个 Coordinator 一段，写它的名字、状态、命中多少条、最近的 3 条。要看其中一个的更多结果，再指定那个 Coordinator 搜。
- 别的 Coordinator 里的条目，同样可以看上下文、读全文、读它的 Task、Decision、Question、Flag、Artifact 记录。只能读，不能改。

**看某一条的上下文（`list` 加一个参数）**

- `list entries` 现在只能从某条往前翻。加「某一条前后」：给一个编号，返回它前后各几条，它自己那一行有记号。

**给谁**（Q34）：Router 和 advisor。别的 Worker 没有。

**看不到的东西**

- 对 Router 隐藏的照样隐藏：接管期间用户在 Worker 会话里说的话和它引起的回合、已取消的话。别的 Coordinator 里的也一样。搜不到，按编号读和读不存在的答得一样。
- 不搜 Worker 会话里的中间过程文字（二期给网页加的那部分）。Router 本来就只看得到 Worker 的交回，而且接管期间的会话内容不该让它看到。（方案定的，未经用户确认。）

### 不做的事

- 网页上搜所有 Coordinator（Q35：不要）。
- 普通 Worker 用这个工具（Q34）。
- 语义搜索、模糊匹配。Agent 可以自己换词多搜几次。
- #134 的第 3 项「按记录引用反查」。
- Worker 用 `add_task_note` 写的进度备注：它们不进 Thread，这次不搜。Router 用 `read T<n>` 能读到一个 Task 的全部备注。
- 为了让正开着的 Router 会话立刻有这个工具而强制换会话。新开的会话才有；旧会话换会话以后就有。
- 跨项目搜索。

### 验收标准

1. 在一个上千条的 Coordinator 里问 Router「我之前说文档站那句话是怎么说的」，它用 `search` 找到那一条并引用编号回答，不用一页页 `list`。
2. 结果多时，它能用「谁说的」或时间收窄；带上下文搜时，每条命中上下的条目和 Thread 里的先后一致，命中行有记号。
3. `list` 给一个编号取前后几条，中间那条就是它。
4. 问「某某功能是在哪个 Coordinator 的哪个 Task 里讨论的」（答案在另一个已 End 的 Coordinator 里），它搜整个项目，说出是哪个 Coordinator、哪个 Task，并能读出那一条的全文。
5. 接管期间在 Worker 会话里说过的一句暗号，Router 在本 Coordinator 和从别的 Coordinator 都搜不到、读不到。
6. 普通 Worker 的工具里没有 `search`；advisor 有。
7. 另一个项目的 Coordinator 里的内容搜不到、读不到。

## Tech Design

### 方案

在一期的读取 `searchThread` 上加「谁在看」是 Router 的那一支，再包成工具表里的一个工具。不建索引、不改表：整个 live 库的 Thread 扫一遍是 24 ms。

关键决定（除标明 Q 号的，都是方案定的，未经用户明确确认）：

1. **一个新工具 `search`，`list` 加 `around`，`search`、`list`、`read` 三个各加 `coordinator`。** 不另开「看上下文」的工具：上下文按时间取相邻的条目，本来就是 `list` 的事；全文本来就是 `read` 的事。跨 Coordinator 只有一条规则：这三个读取带上 `coordinator` 就是读同项目的另一个 Coordinator。
   - 否决「一个大工具包办搜索、上下文、全文」：返回会变长，违背一步一步披露。
   - 否决给别的 Coordinator 的条目另造一种编号（如 `crd_…/E:12`）：`E:12` 在各处的含义是「本 Coordinator 的条目」，换一种写法要改所有认编号的地方。
2. **Router 只搜 Thread，不搜 Worker 会话文字。** 见 PRD「看不到的东西」。
3. **「同一个项目」按 `crd_coordinators.host_tag` 相等来认。** 包仍然不解释这个值的含义，只比较是否相等。别的项目、不存在的 ID、对 Router 隐藏的条目，一律答「没有」，不区分。
4. **隐藏规则复用 `visibleToRouter()`**，对每个被读的 Coordinator 都加。advisor 和 Router 用同一条。
5. **返回的长度有上限**：`search` 默认 10 条、最多 30 条；上下文每边最多 5 条；一次返回最多 60 行，放不下就少给几条命中并说明怎么取剩下的。片段是命中处前后共约 120 个码点。
6. **调用怎么记**：是读取，和 `list`、`read` 一样只记参数和返回了哪些编号，不记全文。`links` 只放本 Coordinator 的条目编号；别的 Coordinator 的不放（`links` 里的 `E:` 在页面上指的是本 Thread）。
7. **`search` 这个调用自己不可搜**：它的参数就是搜索词，不然每次搜都会搜到上一次搜索。把它加进一期「不收」的名单。
8. **不强制换会话**：新开的 Router 和 advisor 会话才有这个工具。
9. **Worker 的操作记录（`worker.call`）搜得到、按编号读得到**（实施时提出，和 message-search-plan 对过，用户同意：Q52）。之前它只给用户看。`search` 收它，`read E:n` 和 `list` 的 `around` 认它的编号，`list entries` 平常翻页和简报仍不列，也仍不主动送给 Router。它写下的 Task、Artifact 和 Issue 评论，Router 本来就读得到；不放开的话，搜索结果里会出现一条读不了全文的编号。接管期间的不另外隐藏，理由相同。
10. **advisor 的 `list` 加 `entries`**（实施时提出，和 message-search-plan 对过）。之前它只能按编号读 entry，搜到以后没法看前后。它看得到什么以它 `read E:n` 的规则为准，搜索、`list`、上下文三处一致：提醒是 Router 自己的，对它不存在。

### 数据变动

无。

### 接口变动

给 Agent 的工具（说明文字是草稿，定稿在 `packages/prompts`，按 `kb/docs/agent-messages.md`）：

```
search
  query        string, required   Words to find. All must appear in the same entry; case of ASCII letters is ignored.
  from         string, optional   "user", "router" or a Worker's name.
  since        string, optional   Local date or date and time, e.g. 2026-12-18 or 2026-12-18T14:00.
  until        string, optional   Same form; inclusive of that day when only a date is given.
  context      integer 0–5, optional   Entries to show before and after each hit. Default 0.
  project      boolean, optional  Search every Coordinator of this project. Default: this Coordinator only.
  coordinator  string, optional   Search one other Coordinator of this project, by its id.
  before       string, optional   An entry id: hits older than it.
  limit        integer 1–30, optional   Default 10.

list   (what: "entries")
  around       string, optional   An entry id: the entries before and after it, `limit` in all. Not with before.
  coordinator  string, optional   Another Coordinator of this project.

read
  coordinator  string, optional   Another Coordinator of this project. Entries and records only (E:, T, D, Q, F, A).
```

`search` 的说明（草稿）：`Find Thread entries containing the given words, newest hits, one line each: id, time, who, and the words around the hit. Narrow with from, since and until. Add context to see the entries around each hit, or use list with around for one entry. Use read for an entry's full text.`

返回的样子（草稿，行的写法沿用 `threadEntry`）：

```
14 entries match "文档站": 5 USER, 6 ROUTER, 3 @docs-site. The latest 10:
  640 12-12 09:10 USER: … 官网要有一个文档站，放安装和 …
  …
  812 12-18 14:32 USER: … 文档站这件事是不是被忽略了 …
  813 12-18 14:33 create_task({"title":"文档站 …"}) → T40
More before these: search with before "E:640".
```

带 `context: 1` 时命中行以 `>` 开头，不相连的两段之间一行 `--`。

`project: true` 时：

```
"文档站" in this project: 23 entries in 3 Coordinators.
This Coordinator: 14.
  (最近 3 条)
crd_01MA0T… "发布 1.0" (ended 12-15): 6
  (最近 3 条)
crd_01M9X0… "文档站" (open): 3
  (3 条)
For more of one: search with coordinator "<id>".
```

没有 HTTP、协议的变化。`router.call` 的 `tool` 是字符串，多一个取值不改类型；实施时核对 Web 的调用行对没见过的工具名怎么显示，显示不出来才需要改 Web 并加 `API_VERSION`。

Coordinator 包的读取：`searchThread` 的输入多 `from`、`since`、`until`、`coordinatorIds`，`viewer: 'router'` 开始可用。

### 风险与待定

- **泄漏**：这是第一个让 Agent 读到别的 Coordinator 的入口。隐藏规则漏加一处，接管期间的私密话就会被另一个 Coordinator 的 Router 读到。每个新读取都要进泄漏测试（见下），这一条不过不合入。
- **Router 会不会用**：只靠工具说明，不在系统提示词里加话（提示词要短）。真实 claude 走查时看它在「找之前说过的话」时是否先用 `search`；不用再考虑在 Router 的说明里加一句，加之前问用户。
- **时间的时区**：`since`、`until` 按主机的本地时间解释，和给 Router 看的条目时间（`components/recap.ts` 的 `localTime` 那一套）一致。
- **输出长度**：60 行的上限和每行的截断要和 host 的截断上限（默认 6000 个字符）对得上，实施时按实际输出调，调了写进这里。
- **`host_tag` 的注释**：`schema.ts` 里写着「包不读它」。这一期改成「包只比较它是否相等」，注释一起改。

> 以上是确认过的决定（Q32–Q35、Q52）和方案定的决定（已标明），实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- 工具表：`packages/coordinator/src/tools/table.ts` 的 `ToolDef`；`src/tools/router-tools.ts` 的 `routerTools(ctx, worker, fullContext)` 给出 `write_status`、`record_decision`、`read_status`、`list`、`read` 等。`src/index.ts` 里分三组登记：`ctx.tools`（Router）、`ctx.workerTools`（Worker，取 `routerTools(ctx, true)` 里没有副作用的）、`ctx.fullContextTools`（advisor，即 `crd_workers.full_context` 为真的 Worker，取 `routerTools(ctx, true, true)` 里没有副作用的）。
- `list entries`：`before`、`limit`（默认 20，最多 100），条件带 `visibleToRouter()`、去掉 `worker.call`、只列本次调用之前的（`context.seq`）；每行由 `composer/batch.ts` 的 `entryLine` 和 `@vibench/prompts` 的 `threadEntry` 拼。Worker 的 `list` 没有 `entries`。
- `read`：`readRecord(ctx, tx, coordinatorId, id, worker, notesAll)`。
- 工具的说明文字：`packages/prompts/src/coordinator/tools.ts` 的 `ROUTER_TOOL_TEXT`、`composeRouterList`，`work-tools.ts` 的 `readToolText(worker, fullContext)`。逐字快照在 `packages/coordinator/test/messages/`。
- 隐藏规则：`src/entries.ts` 的 `hiddenFromRouter`、`visibleToRouter`；泄漏测试 `test/direct-leak.test.ts`，取数和断言在 `test/support/leak.ts`，每个测试结束时 `test/support/hidden.ts` 再查一遍。
- 项目：Server 建 Coordinator 时把项目 ID 放在 `crd_coordinators.host_tag`（`apps/server/src/domain/coordinator-views.ts` 里读成 `projectId`）。

### 逻辑变动

**`packages/coordinator`**

- `src/search.ts`：
  - `searchThread` 支持 `viewer: 'router'`：条件加 `visibleToRouter()`，范围固定为一期的 `all`（不含会话文字，二期合并会话文字的那一步在 `viewer` 是 Router 时跳过），只算本次调用之前的条目（传入 `beforeSeq`，只对调用者自己的 Coordinator）。
  - 加过滤：`from`（`user` 对 `user.message`、`user.answer`；`router` 对 `router.turn_end`、`router.call`；别的当 Worker 名，对它的 `worker.*`）、`since`、`until`（比较 `at`）。
  - `coordinatorIds`：一个或多个。新函数 `sameProject(tx, coordinatorId)` 返回 `host_tag` 相同的全部 Coordinator（含已 End）。
  - 一期「不收」的名单加 `search`。
- `src/tools/router-tools.ts`：
  - 新的 `searchTool`（`sideEffect: false`）。`worker && !fullContext` 时不给。`coordinator` 给了就先核对它在 `sameProject` 里，不在就 `not_found`。`project` 和 `coordinator` 不同时给。
  - `list`：`entries` 时收 `around`（和 `before` 互斥）和 `coordinator`。`around` 取那一条和它前后各一半 `limit` 条可见的条目；那一条不可见或不存在是 `not_found`。
  - `read`：收 `coordinator`，只认 `E:`、`T`、`D`、`Q`、`F`、`A`。读别的 Coordinator 时按 Router 的可见规则读（不带调用者的 Worker 身份）。
  - 三个工具带 `coordinator` 时都不写别的 Coordinator 的任何东西，调用记在调用者自己的 Thread 上。
- `src/composer/tools.ts`：搜索结果的拼法（取值、截片段、算上下文窗口并合并相邻的），文字交给 prompts。
- `src/schema.ts`：`hostTag` 的注释。包的 `AGENTS.md`「入口」和工具几段补上。

**`packages/prompts`**（先读 `kb/docs/agent-messages.md`）

- `src/coordinator/tools.ts`、`work-tools.ts`：`search` 的说明和参数说明；`list` 的 `around`、`coordinator`；`read` 的 `coordinator`；搜索结果的三种样子（普通、带上下文、整个项目）和没搜到时的一句。

**`apps/server`**：不用改。核对 `coordinator-issues.ts` 注册的工具都在一期「不收」或「可搜」的名单里（一期的测试已经守着）。

**`apps/web`**：核对 Thread 上 `search` 这次调用的那一行显示正常。

**文档**：`kb/docs/agent-messages.md`（新工具和三处新参数）、`kb/docs/coordinator/` 下讲 Router 工具的那篇（实施时按目录找到对应的一篇）、`kb/docs/server-api.md` 里讲 `read`、`list` 编号写法的那一段补上 `coordinator`。#134 的评论里写明第 1、2 项完成、第 3 项还开着。

### 实施时定的（2026-12-22，T33）

和上面「逻辑变动」不同的，各写原因：

- **不加 `coordinatorIds`**：整个项目的搜索逐个 Coordinator 调 `searchThread`。每个都要各自的条数和最近三条，合成一次查询以后还得按 Coordinator 分开，没有省下什么。
- **隐藏规则分成三个函数**，都在 `src/entries.ts`：`visibleTo(reader)` 是查询条件，`listedTo` 是 `list` 和上下文列哪些，`readableBy` 是按编号读得到哪些。advisor 的提醒规则（原来在 `router-tools.ts`）移过来，加了一份 SQL 写法，两份由 `test/search.test.ts` 的 property test 对照。
- **被拒绝的 `worker.call` 读不到**：第 9 条的理由是「它写下的东西本来就读得到」，被拒绝的那次没有写下东西。搜索本来就不收被拒绝的调用。
- **新代码放在 `src/tools/thread-tools.ts` 和 `src/composer/search.ts`**，不塞进 `router-tools.ts` 和 `composer/tools.ts`。`placeOf` 是找到「读哪个 Coordinator」的唯一入口。
- **返回以 `Found 14 entries with "…"` 开头**，不是草稿的 `14 entries match …`：以数字开头的行都是条目，读的人不会把条数看成编号。
- **操作的命中行写成 `create_task(命中的文字) → T40`**，不是 `list entries` 的 JSON：JSON 从头截到 160 个码点，命中处常在后面，看不到。Worker 的操作前面带它的名字。
- **命中行有记号只在带 `context` 时**。片段是命中处前 40、共 120 个码点。
- **一页放不下时从最旧的命中开始减**，最少留一条，`before` 指向留下的最旧那条。上限是 60 行，并且总长不超过长内容的截断上限（默认 6000 个码点）。上下文里碰巧也命中、但这一页没轮到的条目不加记号，它在下一页出现。
- **整个项目**：本 Coordinator 在最前，命中 0 条也列；其余按最近一次命中排，最多列 30 个。先给每个都留标题行，再从前往后放条目。放不下的合成一句「15 more Coordinators have 45 entries」。`limit` 在这时不起作用。
- **查询空白或超过 8 个词都拒绝**，不悄悄丢掉后面的词。网页的搜索会丢，Agent 看不出来。
- **回答里的「没回答」「整组补充」给 Agent 时换成英文**，判断命中仍用网页那一份，两边搜同一个词得出同一组条目。

**live 库只读实测**（用真实的工具处理函数，15 轮的中位数）：最大的 Coordinator 4202 条，它的项目 9 个 Coordinator、12738 条。

| 调用 | 行 | 码点 | 中位 |
|---|---|---|---|
| `文档站` | 13 | 1860 | 20 ms |
| `文档站`，`context: 5`、`limit: 30` | 50 | 5825 | 67 ms |
| `e`，`context: 5`、`limit: 30` | 40 | 5874 | 72 ms |
| `文档站`，`project` | 15 | 1795 | 63 ms |
| `e`，`project`（命中 9965 条） | 38 | 4321 | 90 ms |

两个上限都起作用，没有调整。整个项目的第一次搜索读冷数据用了 564 ms。

### 实施步骤

- [x] 测试先写：`test/search.test.ts` 加 Router 和 advisor 这一支；新文件 `test/router-search.test.ts`；泄漏场景
- [x] `src/search.ts` 的过滤、Router 可见规则
- [x] `search` 工具、`list around`、三处 `coordinator`
- [x] prompts 的文字，录逐字快照（`VIBENCH_UPDATE_SNAPSHOTS=1 pnpm test test/messages.test.ts`，看过 diff 再提交）
- [x] 文档
- [x] 真实 claude 走查（Sonnet，`pnpm stack`，1200 条的 Thread）：没有提示它用哪个工具，四个问题它都先用了 `search` 或 `list` 的 `around`，没有一页页翻。问原话，引用了对的编号；问前后，用 `around`；限定某天某人说的，用 `from`、`since`、`until`；从另一个 Coordinator 问，用 `project` 找到已经 End 的那个，再带 `coordinator` 读那条和它的 Task。系统提示词不用加话

### 测试与验证

- **可见性是对任意输入都要成立的规则** → `test/direct-leak.test.ts` 加场景，覆盖 `search`（本 Coordinator、`project`、`coordinator`）、`list around`、带 `coordinator` 的 `list` 和 `read`：接管期间的私密话、它引起的回合、已取消的话，在调用者自己的和别的 Coordinator 里都读不到；按编号读隐藏的和读不存在的答得一样。另一个 `host_tag` 的 Coordinator 整个读不到。
- **两份实现要一致** → 对照测试：在没有隐藏条目的 Thread 上，Router 的 `search`（不带过滤）和用户的搜索（范围 `all`、不含会话文字）对同一个词得出同一组 `seq`。
- **上下文窗口的规则** → 例子加固定种子的 property test：返回的行按 `seq` 递增、不重复；每条命中都在、都有记号；每条非命中行离某条命中不超过 `context`；总行数不超过上限；不够放时说明里给的 `before` 接着取，各次接起来不漏命中。
- `list around`：例子（在开头、在末尾、那一条被隐藏、不存在）。
- 工具给谁：Router 有、advisor 有、普通 Worker 没有（`toolsFor` 的结果）。
- 逐字快照：`test/messages/` 加搜索的三种返回和没搜到。
- **真实的 claude**（改了发给 Agent 的工具）：按 `kb/docs/verification-steps.md` 用 `pnpm stack` 起一套，模型用 Sonnet。走三步：
  1. 一个有几十条记录的 Coordinator 里问 Router「我之前提到 <某个词> 那句话是怎么说的」，看 Thread 上它调了 `search`，回答里引用了对的编号。
  2. 接着问「那句话前后发生了什么」，看它用 `list around` 或带 `context` 的 `search`。
  3. 同项目另开一个 Coordinator 问「<某个词> 是在哪个 Coordinator 的哪个 Task 里讨论的」，看它用 `project`，说出对的 Coordinator 和 Task。
  它不用 `search` 而是翻 `list` 的话，记下来报告，不自行改系统提示词。
- 收尾：`pnpm typecheck`、`pnpm test:remote unit --changed`，按 `kb/docs/reliability-checklist.md` 对一遍。
