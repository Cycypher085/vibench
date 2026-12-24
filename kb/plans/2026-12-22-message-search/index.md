---
created: 2026-12-22
tags:
  - coordinator
  - thread
  - search
  - web
  - server
---

# 消息搜索：「我的消息」改成搜整个历史的入口

T22 · 用户的回答：Q25–Q27、Q32–Q35、Q38 · 实施：T28（一期后端）、T29（一期前端）、T30（二期）、T33（三期）、T39（没有交回的会话文字按时间排，Q64） · 相关 Issue：#134（Router 回溯 Thread）、#152（刻度条滚动）

## PRD

### 背景

Thread 输入框下面有一个「我的消息」按钮（手机在标题菜单里），打开是一张列表，列出你发过的话和回答，能搜、能点了跳过去（`kb/plans/2026-12-21-thread-time-nav/index.md`）。它有两个限制：

- **只看页面已经读进来的那一段**。Thread 是从最新往前一页一页读的，列表和搜索都在网页里做，所以顶上才有「更早的还没读到 · 往前读一页」。要找三天前说的一句话，得先一页页往前读。
- **只有你自己发的**。想找 Coordinator 回过的一句话、某个 Worker 交回里的一段，没有入口，只能手动往上翻。

Router 自己也有同样的缺口（#134）：它只能按编号读一条、按时间翻页，在几千条的 Thread 里找「中间某次提到文档站的那句话」做不到；换了会话的新 Router 连翻过的印象都没有。

### 目标

- 你在一个 Coordinator 里，输入几个字，就能在它的**全部历史**里找到对应的消息并跳过去，不管页面读到了哪里。可以只找自己发的、只找发给你的，或者全部消息。
- 搜索由 Server 在自己的库里做，设备离线也能用。
- 同一套搜索也给 Router 和 advisor 用，让它们能回溯（第三期，Q32）。

### 共用的概念

**三个范围**（Q25、Q26 已定）：

| 范围 | 包括 | 不包括 |
|---|---|---|
| 我的消息 | 你在 Thread 里说的话、你的回答。和现在的「我的消息」是同一个定义 | 已取消的、`/recap` `/overview` 命令、在 Worker 会话里直接谈的话 |
| 发给我的 | Coordinator 的回复、Worker 的交回、Worker 回合中发给 Coordinator 的消息 | Worker 之间互发的消息（不是发给你的，归「全部消息」。这一条是方案定的，未经你明确确认） |
| 全部消息 | 上面两类，再加：Coordinator 发给 Worker 的话；提问的题目和选项；Task、Decision、Flag、Status、Artifact、Issue 等操作里写的话（只收写了话的操作，逐个工具列在一期 spec 里）；你在 Worker 会话里直接谈的话；Worker 之间互发的消息；**Worker 会话里的中间过程文字**（第二期） | 见下 |

**哪里都不搜**：

- 工具调用的输入输出（命令、文件内容、搜索结果）。量大（live 上 400 多 MB），绝大多数是噪声。
- 系统记录（「换了一条会话」「提醒到点」这些行）。页面上的句子是网页拼出来的，Server 的库里只有结构化的字段，搜不到你看见的那些字。
- Coordinator 自己那条会话里的中间文字。页面上不显示，它最后的回复已经在 Thread 里。
- 已取消的话，被拒绝的操作，只有编号、状态或名字的操作（读取、归档 Worker、没写备注的改 Task 状态等）。

**怎么算搜到**（方案定的，未经你明确确认）：

- 按原文找连续的字，不分词。英文不分大小写。
- 用空格分开的几个词要**都出现**在同一条里，先后不限。
- 不做模糊匹配、拼音、同义词或语义搜索。

**网页只搜当前这个 Coordinator**（Q35：网页不加「搜所有 Coordinator」）。跨 Coordinator 只有第三期给 Router 的工具能做。

### 分期

| 期 | spec | 内容 |
|---|---|---|
| 一 | [thread-search.md](thread-search.md) | 新的搜索接口；Thread 里的三个范围；新界面（桌面和手机）。不改表 |
| 二 | [worker-session-text.md](worker-session-text.md) | 「全部消息」范围加上 Worker 会话里的中间过程文字。加一条索引；点了跳到那一回合的交回（Q27） |
| 三 | [router-search-tool.md](router-search-tool.md) | 给 Router 和 advisor 的回溯工具（#134 的第 1、2 项）：搜索、看上下文、可选搜整个项目。不改表、不改网页 |

### 功能与交互

[打开原型](mockups/message-search.html) · T27。桌面和手机都能点、能打字。位置和样式以原型为准，下面写的是规则。

**入口**

- 名字叫「**搜索消息**」，放大镜图标。桌面在输入框下一行，原来「我的消息」按钮的位置；窄到放不下字时只留图标，鼠标移上去有提示。已 End 的 Coordinator 也有。
- 手机在标题菜单里，原来「我的消息」那一项。从底部升起一层，顶上留出 44px，不自动弹出键盘。
- 桌面刻度条顶上的「更早」打开同一张列表，总是从「我的消息」、不带搜索词开始。

**列表的样子**

- 从上到下：搜索框、一行三个范围、结果、一行按键说明（只有桌面）。桌面宽 540px、高 560px，贴在输入框上方；地方不够时跟着变小。**高度固定**，结果多少都不变，搜索框不会上下跳。
- 三个范围：「我的消息」「发给我的」「全部消息」，各写着**有几条**。没有搜索词时是这个范围一共几条，有搜索词时是搜到几条。
- 搜索框里的提示跟着范围变，说清楚在搜什么：「搜索你发过的消息和回答」「搜索 Coordinator 的回复、Worker 的交回」「搜索整个历史：消息、提问、Task、Decision…」。手机上只写「搜索」。
- **最新的在最上面**，按天分段，往下滚接着读更早的，一次 50 条，读完写「没有更早的了」。原来是最新的在最下面；改过来以后，结果紧挨着搜索框，接着读也不会让列表跳动。

**每条结果**

- 左边是时间。右边第一行写**是谁、是什么**，下面是正文。「我的消息」里都是你说的，不写第一行。
- 没有搜索词时，正文写开头，最多两行。有搜索词时，写第一处命中前后的一段，最多三行，命中的字标黄；不止一处时第一行行尾写「3 处」（「我的消息」里写在正文下面）。
- 正文里的 Markdown 记号（`**`、反引号、行首的 `#` 和 `-`、表格的竖线）去掉，换行并成空格。搜的就是这些记号时照原样。
- 正文下面的小字：「我的消息」里沿用现在的附注（回答 Q1–Q2、2 个附件、直接发给了 某某）；别的范围只写附件数。

| 是什么 | 第一行（粗体是谁，后面是灰字） |
|---|---|
| 你说的话 | **你**；**你** 直接发给 web-results；在 Worker 会话里谈的：**你** 在 web-results 的会话里说 |
| 你的回答 | **你** 回答 Q1–Q2 |
| Coordinator 的回复 | **Coordinator** 回复 |
| Worker 的交回 | **docs-site** 交回 T6（没有 Task 时只写「交回」）；你在它的会话里直接谈时的回复：**docs-site** 在会话里回复你 |
| Worker 发来的、互相发的消息 | **docs-site** 发给 Coordinator；**search-api** 发给 web-results |
| `message_worker`、`open_worker` | **Coordinator** 发给 docs-site；**Coordinator** 建了 Worker docs-site |
| `ask_user`、`cancel_question` | **Coordinator** 提问 Q1–Q2；取消了提问 Q5 |
| `create_task`、`set_task_status`、`drop_task` | **Coordinator** 建了 Task T6；更新了 Task T6；不做 Task T5。Worker 做的写 Worker 的名字 |
| `record_decision` | **Coordinator** 记了 Decision D1 |
| `open_flag`、`update_flag` | **Coordinator** 提了 Flag F2；更新了 Flag F2 |
| `write_status`、`set_reminder` | **Coordinator** 更新了 Status；设了提醒 |
| `comment_issue`、`create_issue` | **Coordinator** 评论了 Issue #157；建了 Issue #157。Worker 做的写 Worker 的名字 |
| `write_recap`、`write_overview` | **Coordinator** 写了 Recap；写了 Overview |
| `submit_artifact` | **docs-site** 提交了 Artifact A4-1 |
| Worker 会话里的中间文字（第二期） | **docs-site** 在自己的会话里写的；正文下面写「点了跳到这一回合的交回」，没有交回的写「这一回合没有交回，点了打开它的会话」，直接谈的写「点了跳到你和它直接谈的地方」 |

**搜索**

- 输入停顿约 0.2 秒后开始搜。用输入法拼字的过程中不搜。
- 换范围时保留搜索词，立即按新范围重搜。新的搜索发出后，上一次还没回来的结果不再显示。
- 有搜索词时，搜索框右边有 ×，点了清掉词，范围不变。
- 不输入字时，「全部消息」不列 Status 的更新和 Worker 会话的中间文字，否则会被它们占满；输入了字才搜它们。
- 桌面 ↑↓ 选、Enter 跳、Esc 关，打开时选中第一条。鼠标在列表上移动时，刻度条上对应的那一条照旧标出（那一条已经读到时）。

**点一条**

列表关上，Thread 跳到那一条：没读到的先读那一段，落在离顶 24px 处，描一圈，放开跟随，「回到最新」出现。和现在从「我的消息」跳走是同一条路。另外要让人**看得到搜的那句话**：

- **Thread 里画了全文的**（你的话、你的回答、Coordinator 的回复、Worker 发来的和互发的消息、提问的组卡）：搜的字在那一条里标黄。Worker 的长消息折着时展开。第一处不在看得见的范围里时，滚到第一处。
- **Thread 里只画一行的**（Worker 的交回，和除了提问、Recap、Overview 以外的操作）：在那一行下面浮出一张卡，写着结果的第一行、时间和**原文**，搜的字标黄，卡里滚到第一处。点 ×、按 Esc 或点别处收起。没有搜索词时也浮出，因为那一行看不全。那一行折在「进行了 5 次调用」里时不展开，卡浮在折起的那一行下面。
- **你和 Worker 直接谈的话、它在会话里的回复**：Thread 里只有「你开始和 docs-site 直接谈」一行。跳到那一行，下面浮出的卡写搜到的这一条，和「打开 docs-site 的会话」。那一行比搜到的这条早很多、还没读到时，直接打开那个 Worker 的会话。
- **提交 Artifact**：Thread 里没有自己的行，跳到那一回合的交回，标签就在它下面。
- **Recap、Overview**：跳到那张卡片，收着的展开。
- **Worker 会话里的中间文字**（第二期）：跳到那一回合的交回（Q27），下面浮出的卡写搜到的这一段，和「打开 docs-site 的会话」。回合还没结束、没有交回可跳的，直接打开那个 Worker 的会话（方案定的）。

**跳走以后，还能回到结果**

第一条常常不是要找的那条，所以跳走以后搜索不丢：

- 桌面的按钮写着「「文档站」的结果」（蓝字，太长的省略），点开还是刚才的范围和词，停在刚才那一条。会重新搜一次，选中的还是那条。
- 手机在「回到最新」左边多一个小标签，写着搜索词，点了回到结果，点 × 结束这次搜索。
- 没有搜索词时按钮不变、没有标签，但再打开时仍停在刚才那一条。
- 点「回到最新」、发了一句话、离开这个 Coordinator 或刷新页面，搜索就结束，下次打开从「我的消息」、空搜索框开始。没有点任何一条就关上列表，也是这样。

**各种状态**

- 正在搜：超过 0.3 秒还没回来，搜索框右边写「正在搜…」，已有的结果变淡，先留着。
- 当前范围里没有、别处有：「「我的消息」里没有 反向代理」，下面一个按钮「看「全部消息」里的 1 条」，点了换过去。
- 哪里都没有：「整个历史里都没有 登录页」。词不止一个时加一句「几个词要在同一条消息里都出现才算找到，可以少写一个词」。
- 出错：「没有搜成：」加原因，带「再试一次」。
- 这个范围里本来就没有消息：「还没有消息」。
- 设备离线、Coordinator 已 End：照常能搜。
- 设备的记录还没同步到主机时，Worker 会话里最新的几条可能暂时搜不到（第二期）。

**不变的**

- 桌面 Thread 右边的刻度条，仍按已读到的条目画。（刻度条的滚动另见 #152。）

### 不做的事

- 在整个 Thread 里标出命中的字。只标跳过去的那一条。
- 在 Thread 里「上一处、下一处」地走。要看别的，回到结果列表再点。
- 搜工具调用的输入输出、系统记录、Coordinator 会话的中间文字。
- 模糊、拼音、语义搜索。
- 按日期跳转（「跳到 12 月 19 日」）。
- Worker 会话栏里定位到某一条（Q27 定了跳交回）。
- Signal Box（`/v1`）的 Issue 会话搜索。
- #134 的第 3 项「按记录引用反查」：那是顺着记录之间的引用走，不是文字搜索。

### 验收标准

一期：

1. 在一个上千条的 Coordinator 里打开入口，不往前翻，列表里就有最早的那句话；点了能跳过去并描边。
2. 三个范围各搜一个只在该范围出现的词：「我的消息」搜不到 Coordinator 回复里的词，「发给我的」搜不到你自己说的词，「全部消息」两样都搜得到，并且搜得到 Coordinator 发给 Worker 的话和一道提问的题目。
3. 两个空格分开的词，只有两个都出现的消息被列出；英文大小写不同也搜得到；两个字的中文词搜得到。
4. 已取消的话在任何范围都搜不到。
5. 命中在一条很长的回复的后半段时，片段显示的是命中附近，点了能跳到那条回复。
6. 停掉 dev 的 Dispatcher（或选一个设备离线的 Coordinator），搜索照常。
7. 手机：从标题菜单打开，切范围、搜索、点一条后层收起并跳过去；右下角的标签点了回到结果，点 × 后没有了。
8. 刻度条照旧；「更早的还没读到」那一行没有了；最新的一条在最上面。
9. 跳过去看得到搜的那句话：跳到 Coordinator 的长回复，字标黄并在看得见的地方；跳到一条 Worker 的交回和一条建 Task 的操作，那一行下面浮出原文。
10. 跳走以后按钮写着刚才的搜索词，点开还是刚才的结果；点「回到最新」以后按钮变回「搜索消息」，再打开从头开始。
11. 在「我的消息」里搜一个只有 Coordinator 说过的词，写明这里没有，点按钮换到「全部消息」就有。

二期：

12. 「全部消息」范围能搜到某个 Worker 只在会话中间说过、交回里没有的一句话；结果写明是哪个 Worker；点了跳到那一回合的交回，下面浮出这一段。
13. 交回里本来就有的一段话，只列出一条（Thread 那条），不重复列会话里的同一段。

## Tech Design

### 方案

一个只读的搜索，放在 Coordinator 包里，直接查 Server 的库：Thread 条目在 `crd_entries`，Worker 会话条目的副本在 `as_replica_items`，都在 Server 自己的 SQLite 里（设备上的是原件，Server 的是同步来的副本），不向设备发任何命令。Server 加一个路由把它给 Web，Web 的列表改成向它要数据，不再从已读条目里筛。

关键决定（除标明 Q 号的，都是方案定的，未经用户明确确认）：

1. **Thread 不建索引，每次直接扫这个 Coordinator 的条目。** live 上 25 个 Coordinator 共 13,486 条、7.4 MB，整库扫一遍 24 ms，最大的一个 3,840 条、2.2 MB。主键是 `(coordinator_id, seq)`，只读到这个 Coordinator 的行。
   - 否决 FTS5（trigram）：三个字以上才用得上索引，中文最常搜的两个字的词（「方案」「搜索」）只能退回全扫；还要触发器、回填，以及迁移时「行数不能变少」的检查会把它的影子表算进去。这个数据量不值。
   - 否决另建一张「可搜文字」表：要在每个写入口同步，多一份要维护的数据。
2. **Worker 会话文字加一条索引（Q26，第二期）。** 它和 400 多 MB 的工具输出在同一张表里，不加索引时最大的 Coordinator 冷盘搜一次 2.8 秒。Server 用的是同步的 SQLite，这段时间不处理别的请求。加一条只含 `assistant_text` 文字的部分表达式索引，SQLite 自己维护，不用触发器和回填代码。临时库实测：一次搜索要读的页从 13,726 页（54 MB）降到 576 页（2.3 MB），索引本身约 12 MB。
3. **每次请求按「全部消息」算出全部命中，分到三个范围，排序后切出所问范围的一页。** 三个范围的条数一次都给（界面要在范围按钮上写条数，在一个范围没搜到时说「全部消息里有 12 条」）。「我的消息」和「发给我的」都是「全部消息」的子集，所以只扫一遍。不输入字时，Status 的更新和二期的 Worker 会话文字不列、也不计入条数。不做按游标的增量查询：量级小，翻页不会因为中间来了新消息而错位得难以理解。变慢了再改。代价是二期起每次带词的请求都要查一次会话文字的索引（实测最大的 Coordinator 7 ms），算在 50 ms 的预算里。
4. **匹配规则只有一份，在 Coordinator 包里**：按空格分词，每个词按字面子串匹配，只对 ASCII 字母不分大小写（SQLite 的 `lower()` 只管 ASCII，两边用同一条规则，避免库里筛掉了 JS 认为命中的）。查询最长 256 个字符，最多 8 个词。
5. **「我的消息」的规则 Server 和 Web 各有一份，用对照测试守住。** 刻度条仍在网页里从已读条目算（`lib/coordinator-my-messages.ts` 的 `myMessages`），列表改由 Server 给。两边对同一批条目必须得出同一组编号。
6. **接口用 POST，查询词放在正文里**，和现有的 `POST /api/coordinators/:id/context/search` 一样，搜的字不进 URL 和访问日志。
7. **搜索是给用户的读取，不对 Router 隐藏任何东西。** 接管期间你在 Worker 会话里说的话照常搜得到（它在页面上本来就看得见）。第三期给 Router 的工具另走 `visibleToRouter`。
8. **跳转沿用现有的路**：Thread 条目经 `onEntry(seq)` → `setJump({ entry })` → `sync.coordinators.loadAt`，不为搜索另写。

### 数据变动

- 一期：无。
- 二期：`as_replica_items` 加一条索引 `as_replica_items_said`，`(session_id, id, json_extract(data,'$.text')) WHERE kind = 'assistant_text'`。只加在 Server 的副本表上，设备库的 `as_items` 不加。迁移是一条 `CREATE INDEX`，不删行、不改列。

### 接口变动

`packages/http/src/coordinators.ts` 新增（一期）：

```ts
export type CoordinatorSearchScope = 'mine' | 'received' | 'all';

export interface CoordinatorSearchInput {
  /** At most 256 characters; blank lists everything in the scope. */
  query: string;
  scope: CoordinatorSearchScope;
  /** The cursor a previous page gave: what is older than it. */
  before?: string;
  /** 1–100, default 50. */
  limit?: number;
}

export interface CoordinatorSearchHit {
  /** Unique in a result list: 'E:129', or from phase two 'S:<sessionId>:<itemId>'. */
  key: string;
  /** The Thread entry a click goes to. null (phase two): the turn has no record in the Thread yet. */
  seq: number | null;
  at: string;
  kind:
    | 'user.message' | 'user.answer'
    | 'router.turn_end' | 'worker.turn_end' | 'worker.message'
    | 'router.call' | 'worker.call'
    | 'session.text'; // phase two
  /** 'user', 'router' or a Worker's name. */
  from: string;
  to: string | null;
  /** The tool of a call. */
  tool?: string;
  /** Said in a Worker's session (a direct talk): the user's words there, and the turn ends only they caused. */
  viaSession?: true;
  /** The beginning without a query; else the stretch around the first hit. */
  text: string;
  cutStart: boolean;
  cutEnd: boolean;
  /** Where in `text` the words are, [start, end). */
  hits: [number, number][];
  /** How many places in the whole message; 0 without a query. */
  hitCount: number;
  /** user.message: how many attachments. */
  files: number;
  /** The entry's links as the Thread gives them (API 105): the Questions an answer covered, the Task, Question,
   * Decision, Flag, Artifact or Issue a call made or changed, a Worker's name. Empty for 'session.text'. */
  links: string[];
  /** Phase two, kind 'session.text': which session of which Worker. */
  session?: { worker: string; n: number; item: number; turn: number | null };
}

export interface CoordinatorSearchResponse {
  /** Newest first, of the scope asked for. */
  hits: CoordinatorSearchHit[];
  /** How many the same query finds in each scope, whichever was asked for. */
  totals: Record<CoordinatorSearchScope, number>;
  /** null: nothing older. */
  before: string | null;
}
```

- 路由：`POST /api/coordinators/:id/search`，正文是 `CoordinatorSearchInput`，回 200 和 `CoordinatorSearchResponse`。Coordinator 不存在 404 `not_found`；范围、条数、游标不合法或查询超长 400 `invalid_request`。和读 Thread 的路由同样的登录要求，已 End 也能搜。不增加 `rev`，不写任何东西，不推送。
- `API_VERSION` 一期加一，二期（多了 `session.text` 和 `session`）再加一，各取合入时的下一个号。三期不改 HTTP。
- Coordinator 包的入口多一个读取 `search(id, input, viewer)`，见一期的 spec。

### 风险与待定

- **同步的库**：搜索期间 Server 不处理别的请求。一期的收尾要用 live 库只读实测最大的 Coordinator（三个范围、空查询、两个字的词），单次超过 50 ms 就停下报告，不上线。二期因为三个范围的条数每次都算，会话文字的查询在「我的消息」范围里也会跑；二期实测超出预算时，停下报告，由用户在「条数不含会话文字」和「另想办法」之间定。
- **跳到合成一行或折着的操作**：`entryPlace` 已经会落到包着它的那一行（`data-holds`），原文由浮出的卡写，不必展开折着的调用。实施时逐种核对落点，落不到的写进报告。
- **二期的索引要查询和它写法完全一致才用得上**，而且不同 Mac 的系统 SQLite 版本不同（开发主机是 3.51）。用不上索引时结果仍然正确，只是慢。二期的测试用 `EXPLAIN QUERY PLAN` 守住用的是这条索引。
- **副本会落后**：设备离线期间 Worker 会话的新条目不在 Server 的库里，二期搜不到它们，等同步上来就有。
- **落点的标黄用 CSS Custom Highlight**（`CSS.highlights` 和 `::highlight()`），不改正文的 DOM，块不用重画。浏览器没有它时不标，只描边，不另写兜底。

### 第三期：和 #134 共用一套搜索（Q32–Q35 已定）

用户记过的需求（#134，以及 2026-12-22 补充的话）：Router 要能回溯 Coordinator 的会话和相关数据（Task、Question、Decision），能回答「之前那个功能是在哪个 Coordinator 的哪个 Task 里讨论的」，并定位到用户或 Agent 的那句话。

- **共用，作为第三期**（Q32）。底层是同一个读取：给几个词，在 Thread（含操作里的文字，所以 Task、Decision、Question、Flag 的内容都在内）里找，返回带编号的命中。给你的是一个路由加一张列表；给 Router 的是一个工具，返回一行一条、带 `E:129` 编号的文字。
- **默认搜当前 Coordinator，可选整个项目**（Q33）；**先给 Router 和 advisor**（Q34）；**网页不加搜所有 Coordinator**（Q35）。
- **方向是渐进式披露**（用户在 E:357 定的）：先搜到相关的几条，再看某一条的上下文（像 `grep -C`），或收窄后连上下文一起看，最后才读全文。
- 一期为它预留的只有一处：读取的函数收「谁在看」（用户或 Router），一期只实现用户。不为第三期提前写别的代码。

具体的工具、参数、隐藏规则和验证在 [router-search-tool.md](router-search-tool.md)。

**从 Agent 的角度，回溯最需要什么**（用户问的，也是第三期这样排的理由）：

1. **全文搜索排第一。** 回溯几乎总是从一个词开始，很少从一个时间点开始。按时间翻页只有在已经知道大概位置时才有用。
2. **命中处前后几条**排第二。孤立的一句话没有用，要看的是它前面谁提的、后面怎么接的。这一步才用到时间顺序。
3. **按人和时间段过滤**：只看用户说的、只看某个 Worker 的、某两天之内的。结果多时靠它收窄。
4. 返回要短：一行一条、带编号和几十个字的片段，全文另读。Agent 的上下文有限，一次搜回来几万字等于没搜。
5. 不需要语义搜索：Agent 可以自己换几个词多搜几次，字面匹配加多试几次就够，而且结果可解释。（这一条是推测，没有实测过。）

> 以上是用户确认过的决定（标了 Q 号的）和方案定的决定（已标明），实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 实施步骤

- [x] 界面：原型和「功能与交互」、一期 spec 的 Web 部分（T27，待用户批准）
- [x] 一期：[thread-search.md](thread-search.md)
- [x] 二期：[worker-session-text.md](worker-session-text.md)（T30）
- [x] 三期：[router-search-tool.md](router-search-tool.md)（用户 Q43 批准，T33）

### Task

| Task | 内容 | 依赖 | 它独占的共享路径 |
|---|---|---|---|
| T28 一期后端 | Coordinator 包的搜索、Server 路由、HTTP 类型、`API_VERSION`、`server-api.md` | 方案批准 | `packages/http/src/coordinators.ts`、`packages/connection/src/version.ts`、`apps/server/src/http/api-contract.ts`、`apps/server/src/http/app.ts` 的新路由 |
| T29 一期前端 | 接口封装、假 Server、新列表（桌面和手机）、故事、`02-work.md` | T28、T27（设计定稿） | `apps/web/src/features/coordinator/MyMessages.tsx`、新的 `FoundAt.tsx` 和 `lib/coordinator-search.ts`、`ThreadColumn.tsx` 里「我的消息」的接线、`lib/coordinator-my-messages.ts` |
| T30 二期 | 索引和迁移、会话文字的读取、合并进搜索、Web 画这种结果、再加一次 `API_VERSION` | T28、T29 | `packages/sessions/src/remote/schema.ts`、`apps/server/drizzle/` 的新迁移 |
| T33 三期 | Router 和 advisor 的 `search` 工具、`list` 的 `around`、三个读取的 `coordinator`、prompts 的文字 | T28 | `packages/coordinator/src/tools/router-tools.ts`、`packages/prompts/src/coordinator/tools.ts` 里新加的部分 |

T33 和 T30 都改 `packages/coordinator/src/search.ts` 和它的测试：T33 只等 T28，先做先合入；T30 在它之后接着改。会话文字只并进给用户的结果，给 Router 的那一支不含，T33 留一条测试守着。各 Task 都在自己的 git worktree 里做，验证后合入 master（D1）。

`packages/http` 的改动单独提交，写明原因（根 `AGENTS.md`）。`ThreadColumn.tsx` 别的 Task 也常改，一期前端只动「我的消息」那几处接线。

### 各期都要更新的文档

- `kb/docs/server-api.md`：新路由和它的错误。
- `kb/docs/coordinator/ui/02-work.md`「跳到我的消息」：改成新入口。
- `kb/docs/glossary.md`：入口和三个范围的名字定了以后登记。
- `packages/coordinator/AGENTS.md`「入口」表的读取一行。
