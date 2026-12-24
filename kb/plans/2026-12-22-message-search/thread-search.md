---
created: 2026-12-22
tags:
  - coordinator
  - thread
  - search
  - web
  - server
---

# 一期：搜索接口、Thread 里的三个范围、新界面

总 plan：[index.md](index.md)。范围的定义、匹配规则、接口的类型都在那里，这里不重复。

## PRD

### 这一期做什么

- Server 多一个搜索接口，在一个 Coordinator 的全部 Thread 条目里找。
- 「我的消息」的入口改成搜索消息的入口，有三个范围，列表和搜索都向 Server 要，不再受页面读到哪里的限制。桌面和手机都做。
- 「全部消息」范围这一期包括：你的全部的话（含在 Worker 会话里直接谈的）、Coordinator 的回复、Worker 的交回和发来的消息、Worker 之间互发的消息、Coordinator 和 Worker 各种操作里写的文字。Worker 会话里的中间过程文字留到二期。

### 不做

- Worker 会话文字、它的索引（二期）。
- 给 Router 和 advisor 的回溯工具（三期，[router-search-tool.md](router-search-tool.md)）。
- 刻度条的任何改动。

### 验收

总 plan「验收标准」的第 1–11 条。

## Tech Design

决定都在总 plan 的「方案」「数据变动」「接口变动」「风险与待定」。这一期不改表，`API_VERSION` 加一。

> 以上是确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- **Thread 条目**：`packages/coordinator/src/schema.ts` 的 `crdEntries`，主键 `(coordinator_id, seq)`，正文在 JSON 列 `content`，写入后不变。各种条目的文字在哪：

  | kind | 文字 |
  |---|---|
  | `user.message` | `content.text`；`content.recap`、`content.overview` 是命令；`content.via === 'session'` 是在 Worker 会话里说的 |
  | `user.answer` | `content.answers[]` 每项的 `n`、`option`、`text`，或旧格式的单题 `option`、`text`；`content.note` |
  | `router.turn_end`、`worker.turn_end` | `content.reply` |
  | `worker.message` | `content.text`；`to` 是 `router` 的是发给 Coordinator 的，别的是 Worker 之间互发 |
  | `router.call`、`worker.call` | `content.tool`、`content.args`；`rejected` 列；内置工具调用 `isBuiltinCall(content)`（`src/types.ts`） |

- **现有的读取**：`src/reads.ts` 的 `readThread`、`readThreadPage`、`readEntry`，经 `src/index.ts` 的 `Coordinators`（`thread`、`threadPage`、`entry`）给 host。取消的话用 `src/entries.ts` 的 `cancelled`、`notCancelled` 排除（包的 `AGENTS.md`「取消的话等于没说过」）。
- **Server**：`apps/server/src/domain/coordinators.ts` 的 `CoordinatorService`（`thread`、`entry`），路由在 `apps/server/src/http/app.ts`（`/api/coordinators/:id/thread` 一带）；先例 `POST /api/coordinators/:id/context/search` 用 `readBody(c, zod)`。
- **Web**：
  - `apps/web/src/lib/coordinator-my-messages.ts`：`myMessages(entries, questions)` 从已读条目筛（规则在 `mine()`：`user.answer` 都算；`user.message` 去掉 `isCancelled`、`talkedInSession`（`expects === null`）、`recap`、`overview`），`findMine` 在网页里搜，`mineNote` 拼附注，`railSlots`、`newBelow` 给刻度条和「回到最新」。
  - `apps/web/src/features/coordinator/MyMessages.tsx`：`MineBody`（搜索框和列表）、`MineButton`（桌面的弹出层）、`MineSheet`（手机的层），数据是 `MineReading`（`list`、`older`、`onOlder`、`onPick`、`onMark`）。
  - `ThreadColumn.tsx`：`mineList = myMessages(entries, questions)` 同时给列表和 `MessageRail`；`pickMine` 经 `toEntry(seq)` 跳转；手机在 `use-mobile-work.ts` 的层 `'mine'`，从 `TitleMenu` 的 `onMine` 打开。
  - 跳转：`CoordinatorPage.tsx` 的 `onAt` → `sync.coordinators.loadAt(id, seq)`，只读了开头的条目再 `onFull`。
  - 故事和测试：`apps/web/src/pages/CoordinatorLongThread.stories.tsx`（打开「我的消息」、搜索、点一句）、`test/coordinator-thread-follow.test.tsx`（「从『我的消息』跳到最早的一句」）、`test/coordinator-my-messages.test.ts`。
  - 假 Server：`apps/web/src/storybook/fake-server/coordinators.ts`，投影在 `storybook/coordinator/project.ts`，和真 Server 的对照样例在 `test/coordinator-fake-contract.test.ts`。

### 逻辑变动

**`packages/coordinator`**（先读它的 `AGENTS.md`）

- 新文件 `src/search.ts`，只读，不属于四块里的哪一层（和 `entries.ts` 一样在顶层）：
  - `terms(query)`：先 `toWellFormed()`（半个代理对在库里和 JS 里会判得不一样），按空白分词，去空，最多 8 个；ASCII 小写。
  - `entryText(row)`：一条条目里可以搜的文字和它属于哪些范围。纯函数，按上表取：
    - `user.message`：未取消。`mine` 的条件和 Web 的 `mine()` 一致（不是命令、`expects` 不为空）；其余未取消的只进 `all`。从 Deck 开始的 Coordinator，第一句在库里是「Work on #12, #13.」加用户写的字：可搜的文字只取用户写的那段（Server 把「哪一条、从第几个字符起」传进来，和 Web 的 `firstMessage` 按 `deckStart.userTextStart` 切是同一刀）；没写字的是空文字，照样列出。片段和命中位置都按用户写的那段算。只对 `viewer` 是 `'user'` 的这一支这样切。
    - `user.answer`：每题一行 `Q<n> <选项或文字>`，`note` 另起一行 `整组补充 <note>`（和 Web 的 `answerText` 同一个拼法，选项文字直接取 `option`）。进 `mine`。「Q3」「整组补充」「没回答」这些字是拼出来的，库里的 `content` 没有，所以粗筛对 `user.answer` 一律放行，只由 JS 判定（live 全库 484 条）。
    - `router.turn_end`、`worker.turn_end`：`reply` 非空才算，进 `received`。
    - `worker.message`：`to` 是 `router` 进 `received`，否则只进 `all`。
    - `router.call`、`worker.call`：没被拒绝、不是内置调用，工具在下面「哪些操作可搜」的表里，而且表里的字段至少有一个非空。文字是这些字段按表里的顺序各占一行。只进 `all`。`write_status` 另有一条：只在有搜索词时收，空查询时不列、也不计入 `totals.all`（一个 Coordinator 里有几百次，浏览时会占满；二期的 Worker 会话文字是同一个待遇）。
    - `system.event`：不搜。
  - `searchThread(db, { coordinatorId, input, viewer, start })`（`start` 是 Deck 开始的那一条的 `seq` 和用户文字的起点 `userTextStart`，没有就不给）：
    1. 库里先粗筛：这个 Coordinator、kind 在范围允许的几种里、`notCancelled()`，每个词一条 `instr(lower(content), ?) > 0`。词先按 JSON 字符串的写法转义再比（`content` 是 `JSON.stringify` 写进去的，引号、反斜杠、换行在库里是转义过的）。空查询不加这一步。
    2. 取回的行过 `entryText`，在取出的文字上按同一条规则再判一次（粗筛会命中字段名和不搜的字段），算出每处命中的位置。
    3. 粗筛和判定都按 `all` 做，再按 `entryText` 给的范围分成三组，`totals` 是三组各自的条数。所问范围的那一组按 `seq` 倒序；`before` 是上一页最后一条的 key，取它之后的 `limit` 条。
    4. 片段：没有词时取开头 300 个码点；有词时从第一处命中前 20 个码点起取 300 个码点（列表一条最多显示 3 行，手机一行约 19 个汉字，前面留多了命中会落到第 4 行），不切开代理对，`hits` 换算成片段里的位置。第一处命中比这一段还长时，片段放长到包住它，免得有命中却标不出来。几个词的命中叠在一起时取先开始的，同一处开始取最长的，所以各段不重叠，`hitCount` 也按这个数。
    5. 每条另给 `inSession`：直接谈里用户说的话，和 `expects` 为空的 `worker.turn_end`。这两个条件是包里的规则，Server 只把它写成 `viaSession`。
  - `viewer` 是 `'user' | 'router'`。一期只实现 `'user'`；传 `'router'` 直接抛错（三期再做，届时走 `visibleToRouter`）。
- `src/index.ts` 的 `Coordinators` 加 `search(id, input, viewer, start?)`。`start` 由 Server 给：哪段字是它自己加的只有它知道，包不认识 Deck。
- 包的 `AGENTS.md`「入口」表的读取一行加上它。

**哪些操作可搜**（和 design 商定：只收写了话的，按工具列字段；表在 `src/search.ts` 里是一张常量）

| 谁的操作 | 工具 | 取的字段 |
|---|---|---|
| Coordinator | `message_worker`、`open_worker` | `message` |
| | `ask_user` | 每题的 `question`、`impact`、`recommend`，每个选项的 `name`、`description` |
| | `create_task` | `title`、`content` |
| | `set_task_status` | `note`（没写就不收） |
| | `drop_task`、`cancel_question` | `reason` |
| | `record_decision` | `chose`、`why` |
| | `open_flag`、`update_flag` | `title`、`state`、`impact` |
| | `write_status` | `title`、`goal`、`summary`、`next`（只在有搜索词时收） |
| | `set_reminder` | `text` |
| | `comment_issue` | `text` |
| | `create_issue` | `title`、`description` |
| | `write_recap`、`write_overview` | 卡片里的文字，不含引用的编号（字段照 `CoordinatorRecap`、`CoordinatorOverviewCard` 的类型定） |
| Worker | `submit_artifact` | `title`、`path` |
| | `create_task` | `title`、`content` |
| | `drop_task` | `reason` |
| | `comment_issue` | `text` |
| | `create_issue` | `title`、`description` |

不收：`archive_worker`、`interrupt_worker`、`read`、`read_status`、`list`、`cancel_reminder`、`set_preference`、`set_issue_state`、`read_issue`、`read_issue_file`、`list_issues`、`get_recap_materials`、`get_overview_materials`、`initial_instructions`。不在两张表里的工具（以后新加的、host 注册的）一律不收。字段名以实施时的工具定义为准（`src/tools/` 和 Server 注册的工具），上表是 2026-12-22 从 live 的调用记录里读出来的。「不收」也是 `src/search.ts` 里的一张常量，和「可搜」一样按 Coordinator、Worker 分开：同一个工具两边可以不同，如 `message_worker` 由 Worker 调用时，话已经单独写成一条 `worker.message`。

**`packages/http`**（单独提交）

- `src/coordinators.ts` 加总 plan「接口变动」里的四个类型。一期的 `kind` 不含 `'session.text'`，`session` 字段二期再加。

**`apps/server`**

- `src/domain/coordinators.ts`：`CoordinatorService.search(id, input)`，先 `this.require(id)`，再调包的 `search(id, input, 'user')`（带上 `deckStartMetadata` 给的起点），把行映射成 `CoordinatorSearchHit`（`key` 是 `E:<seq>`；`links` 用 Thread 读取给条目 `links` 的同一个转换，编号写法和 `GET …/thread` 一致）。`RangeError` 转成 400。
- `src/http/app.ts`：`POST /api/coordinators/:id/search`，zod 校验（`query` 最长 256，`scope` 三选一，`limit` 1–100，`before` 字符串），放在 `/thread` 路由旁边。
- `src/http/api-contract.ts` 加这一条；`packages/connection/src/version.ts` 的 `API_VERSION` 加一；根目录 `pnpm api:contract --record --base HEAD`。
- `kb/docs/server-api.md` 的 Coordinator 路由表加一行，写明范围、匹配规则、不搜什么、错误。

**`apps/web`**（样子和文案按总 plan「功能与交互」和[原型](mockups/message-search.html)；原型里新写的样式在它的 `<style>` 里，类名以 `find-`、`found-` 开头，可以直接搬进 `thread-nav.css`）

- `lib/api/client.ts`：`searchCoordinator(id, input, signal)`，`request('POST', …)`，和 `inspectContext().search` 一样带 `signal`。
- `lib/coordinator-my-messages.ts`：
  - 留下 `myMessages`、`railSlots`、`newBelow`（刻度条和「回到最新」还在用）。
  - 删掉 `findMine`、`MineFound`。
- 新文件 `lib/coordinator-search.ts`，都是纯函数，测试在 `test/coordinator-search.test.ts`：
  - `hitLine(hit)`：第一行的「谁」和「是什么」，按总 plan 的表；编号从 `links` 取，几个 Question 用 `answerRange`。`hitNote(hit, scope)`：正文下面的小字，接替 `mineNote`。
  - `plainHit(text, hits)`：去掉 Markdown 记号、把换行并成空格，命中位置跟着换算；落在命中里的记号不去。
  - `entryWords(entry)`：一条 Thread 条目可搜的原文，字段和 Server 的「哪些操作可搜」同一张表；从 Deck 开始的第一句用 `firstMessage` 切掉前面 Server 加的字。落点的卡和假 Server 都用它，和真 Server 的对照样例守住两份一致。
  - `wordRanges(text, query)`：搜索词在一段文字里的位置，规则和 Server 相同（按空格分词，ASCII 不分大小写）。
  - 搜索状态：给定「发出过的请求序号、回来的是第几个」决定用不用这次结果（后发的先到时丢掉先发的）；把翻页回来的一页接到已有结果后面并按 `key` 去重。
- `features/coordinator/MyMessages.tsx`：
  - `MineReading` 去掉 `list`、`older`、`onOlder`，改成拿 Coordinator 的 ID 和一个搜索函数；`onPick` 收整条结果和搜索词（落点要用），不只是 `seq`。
  - `MineBody` 持有结果、是否在搜、错误。打开时发一次查询。输入 200 ms 后才发，「正在搜…」300 ms 后才出现（计时都可注入，测试不用真实等待），`isComposing` 期间不发。每次新请求 abort 上一次。
  - 范围、搜索词、选中的那条、已经读了几页，放在 `ThreadColumn`（按 Coordinator 分开，不进地址，不存浏览器），列表关上后还在。点了一条才留着；没点就关上、点「回到最新」、发出一句话、从刻度条的「更早」打开时清空。按钮的字和手机的标签都从它推出。
  - 最新的在最上面：打开和换搜索词时滚到顶，读下一页接在下面，不再需要滚到底的那段。再打开时把选中的那条滚进来。
  - 手机这一层高 `calc(100dvh - var(--keyboard, 0px) - 44px)`，键盘弹出时结果仍在键盘上方；手指滚列表时收起键盘。
  - 搜索结果不进 `sync` 的缓存：它是一次性的读取，不随推送更新。请求必须走 `api`（过版本闸门）。
  - 文件和导出的名字随新入口的名字改不改，由实施的人定；改了就把 CSS 类名的测试（`test/coordinator-css-names.test.ts`）一起改。
- `ThreadColumn.tsx`：`mineList` 只给 `MessageRail`；列表的 props 换成新的。`MessageRail` 的 `onOlder`（顶上「更早」）仍是打开列表。
- **落点**（新文件 `features/coordinator/FoundAt.tsx`，`ThreadColumn` 只接一处）：现有的跳转落到位之后（`reached`），
  - 画了全文的：在落到的元素里按 `wordRanges` 建 `Range`，放进 `CSS.highlights`，样式用 `::highlight()`。正文重画（读全、折叠）后重建一次。第一处不在可见范围里就滚过去。`worker.message` 折着时展开（`LongWords` 的 `useEntryState`）；回复没读全的先等 `onFull`。
  - 只画一行的：一个 `Popover`，用 `virtualRef` 锚在落到的那一行，`side="bottom"`，宽度跟着那一行，不抢焦点。内容是 `hitLine`、时间和 `entryWords(entry)`，按原文显示，不渲染 Markdown；条目没读全时先读全（`readEntry`）。它不插进 Thread 的块里，块不重画（`test/coordinator-redraw.test.tsx`）。
  - `entryPlace` 找不到自己的行时，会落到后面最近的一行，对下面两种是错的，要先换成对的编号再跳：直接谈的（`viaSession`）换成已读到的条目里同一个 Worker 最近的那行「你开始和 某某 直接谈」，没有就打开它的会话；`submit_artifact` 换成那一回合的交回。
  - 从刻度条、Recap 出处跳过去的不走这里，和现在一样只描边。
- `storybook/fake-server/coordinators.ts`：加 `searchCoordinator`，用假数据的条目实现同一套范围和匹配（「我的消息」用 `myMessages`，正文用 `entryWords`）。`test/coordinator-fake-contract.test.ts` 加样例。
- `kb/docs/coordinator/ui/02-work.md`「跳到我的消息」改名「搜索消息」，按总 plan「功能与交互」改写；`kb/docs/glossary.md` 登记「搜索消息」和三个范围「我的消息」「发给我的」「全部消息」。

### 实施步骤

后端：

- [x] `packages/coordinator/test/search.test.ts`：先写，看到失败
- [x] `src/search.ts`、`index.ts` 的入口
- [x] `packages/http` 的类型（单独提交）
- [x] Server 的 `search`、路由、契约、`API_VERSION`（169）；`apps/server/test/coordinator-api.test.ts` 加路由用例
- [x] `server-api.md`、包的 `AGENTS.md`
- [x] 用 live 库只读实测耗时（见下）

前端（后端合入、设计定稿之后）：

- [x] `test/coordinator-my-messages.test.ts` 去掉 `findMine` 的用例（`mineNote` 刻度条还在用，留着）；新写 `test/coordinator-search.test.ts`，看到失败
- [x] 接口封装、假 Server、对照样例
- [x] 新列表（桌面、手机），跳走以后留着搜索（`MyMessages.tsx` 改名 `SearchMessages.tsx`）
- [x] 落点：标黄和浮出的原文。画了全文却看不到搜的字时也浮出原文：Markdown 记号、提问的选项、长消息收起的中段
- [x] 故事和浏览器测试（`CoordinatorLongThread` 的故事不进测试，另写 `CoordinatorSearch.stories.tsx`）
- [x] `02-work.md`、`glossary.md`

### 测试与验证

按代码的形状选（`kb/docs/testing.md`）：

- **匹配和范围是对任意输入都要成立的规则** → `packages/coordinator/test/search.test.ts`：每种 kind 各几个例子（含旧格式的回答、搜「Q3」和「整组补充」能搜到回答、只有附件的话、Deck 开始的第一句只搜用户写的那段、被拒绝的调用、内置调用、没写 `note` 的 `set_task_status`、`archive_worker`、空查询时没有 `write_status` 而有词时有、互发的消息、半个代理对的查询），加固定种子的 property test：
  - 每条结果取出的全文都含每一个词（ASCII 不分大小写）；
  - `mine` 和 `received` 不相交，都是 `all` 的子集；
  - 把各页接起来等于不分页的结果，没有重复、没有遗漏；`totals` 的每一项等于按那个范围问时的条数，问哪个范围 `totals` 都一样；
  - `hits` 的每一段在 `text` 里截出来都等于某个词；
  - 取消的话的文字不出现在任何结果里（对应包里「取消的文字不出现在任何输入和读取里」）。
- **工具表要覆盖每一个工具** → 同一个文件里：包的工具表（`src/tools/table.ts`）里每个工具要么在「可搜」的表里，要么在「不收」的名单里，新加工具时这条测试会失败，逼着做一次决定。Server 注册的工具（Issue 那几个）在 Server 的测试里同样核对。
- **库里的粗筛和 JS 的判定是两份实现** → 同一个文件里的对照测试：随机条目（含引号、反斜杠、换行、中文、大小写混合）上，粗筛选出的行包含 JS 判定命中的每一行。
- **Server 的「我的消息」和 Web 的 `myMessages` 是两份实现** → `apps/web/test/coordinator-fake-contract.test.ts` 的样例：同一批条目（带一条 Deck 开始的），Server 范围 `mine` 的 `seq` 集合和每条的文字等于 `myMessages` 的。
- **Web 的几个纯函数对任意输入都要成立** → `apps/web/test/coordinator-search.test.ts`，例子加固定种子的 property test：`plainHit` 换算后每一段命中的字和换算前相同；`wordRanges` 找到的位置和假 Server 判定的命中一致。每个可搜的工具在 `hitLine` 里都有说法，没有的让测试失败。
- **和时间有关**（200 ms 的停顿、300 ms 的「正在搜…」）→ 假时钟。
- Server：`coordinator-api.test.ts` 加 404、三种 400、已 End 能搜、取消的搜不到。
- Web 浏览器测试：`test/coordinator-thread-follow.test.tsx` 里「从『我的消息』跳到最早的一句」改成从新入口走，并且那一句在打开时**还没读到**（现在的用例要先读到）；加三条：跳到一条 Worker 的交回，那一行下面有原文，按 Esc 收起；搜到直接谈里的一句，落到「你开始和 某某 直接谈」那一行；跳走后再打开，还是刚才的范围、词和选中的那条，点「回到最新」后再打开是空的。`CoordinatorLongThread.stories.tsx` 的故事改成：打开，切到「全部消息」，搜一个词，点一条，落到那一条并描圈。手机流程 `CoordinatorMobileFlow` 按需要更新。
- **耗时**：在 `tmp/` 里写一个脚本，只读打开 `~/.vibench/data/vibench.sqlite`（`mode=ro`），对最大的 Coordinator 跑三个范围 × 空查询、两个字的中文词、两个词，各 20 次取中位数。单次超过 50 ms 停下报告。
  - 2026-12-22 的结果：最大的两个 Coordinator（3744 条、3995 条，正文各约 3.8 MB）上，三个范围里最大的中位数：空查询 31 ms，两个字的中文词 19 ms，两个词 11 ms。另试了多数条目都命中的单字母 `e`，46 ms，离 50 ms 不远。当时机器很忙（load 约 11–20），个别次数超过 50 ms，平均 CPU 时间都不到 37 ms。
- 收尾：`pnpm typecheck`、`pnpm test:remote unit --changed`，前端另跑 `pnpm test:remote stories`。按 `kb/docs/reliability-checklist.md` 对一遍。
- 不用对着真实的 claude 走查：没有改会话逻辑、Dispatcher 或协议。在 dev（`https://vibench-dev.localhost`）上按总 plan 验收第 1–11 条走一遍，桌面宽、窄和 390px 手机各截一张图。
