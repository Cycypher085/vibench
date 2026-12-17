---
created: 2026-09-30
tags:
  - plan-review
  - data-model
  - issue
  - issue-items
  - migration
  - server
  - web
  - e2e
  - plan
---

# 任务说明：plan 成为 Issue 上的 item，带版本和批注

> 执行者：两个 agent 在**同一个 worktree、同一个分支**上工作（用户决定），不在 master 上做。验收完由统筹会话一次合入 master。
> - `plan-item-server`：新表和迁移（带回填）、Server 的接口和逻辑、`apps/e2e` 的联调场景和 `check-transcripts`。
> - `plan-item-web`：Web 的数据层、小卡片和审阅页的版本号、假 Server 和故事、最后的验收走查。
>
> 写这份说明的是 herdr tab `plan-data-model`（Fable），和用户讨论后定的。标明"用户决定"的是用户 2026-09-30 用提问工具定的，其余是我定的；你有依据认为我定错了，照你认为对的做，并在会话总结里写明。
>
> 开始前阅读：`AGENTS.md`；`kb/notes/2026-09-30-plan-as-issue-data.md`（起因、现状、用户的原意）；`kb/plans/2026-09-30-plan-review.md`（现在这套做法是它定的，驳回理由和执行的拼法不变）；`私有归档·2026-09-30-plan-review-server.md`、`-web.md`、`2026-09-30-restart-resilience.md`；PRD（`kb/plans/2026-09-28-mvp-prd.md`）第 4 节、5.6、5.9、5.13（本计划已按下面的决定改过）。
> - Server 另读：`apps/server/README.md`「会话」「审阅 plan」「Dispatcher 重启之后」「迁移」；`apps/e2e/README.md`。
> - Web 另读：`apps/web/README.md`、`apps/web/DESIGN.md`、`kb/docs/storybook.md`、`kb/docs/acceptance.md`。

## 背景

Plan 审阅 2026-09-30 做完。现在"一版 plan"就是时间线上的一次 `ExitPlanMode` 请求：全文、批注草稿、发出的批注、执行结果都在 `session_items` 那一行的 `data` 里（`input.plan`、`review`、`answer`）。用户在 dev 组里审完自己的看板 plan 的第一版、收到第二版之后，想在卡片上看到 V1、V2，由此看清了现状，提出把 plan 做成附加在 Issue 上的一种有类型的数据。

要重构的理由有三条：

- **没有"这个 Issue 的 plan"这个东西**，只有一次次请求。所以没有版本号，Issue 页上方也放不了 plan 的入口。Web 现在靠已加载的时间线判断"是不是改过的版本"（`planCard`），时间线分页后不准。
- **批注只能挂在请求上**。用户之后要做"规划阶段"：默认用自定义提示词规划，plan 写进文件，同样要批注和确认。那种 plan 没有 `ExitPlanMode` 请求，现在的结构装不下。
- **会话的事实和 Issue 的事实混在一行**。请求的生命周期（等待、已回答、已作废、`detached`）属于会话；plan 的内容、版本、批注、"执行了哪一版"属于 Issue。

用户之后还要在 Issue 页上做一个区域，列出附加在 Issue 上的东西：plan、验收产物、描述里的截图和文件。新表要装得下这些，这次只做 plan。

## 目标

做完之后：

- 每个 Issue 的 plan 是一个 item，每次 `ExitPlanMode` 请求是它的一个版本，编号 V1、V2…；全文、批注、整体意见、用户对这一版做了什么，都在新表里。
- 时间线那一行只留 claude 的原始请求和请求的生命周期，用一列指向对应的版本。
- 小卡片和审阅页显示版本号，审阅页可以切到上一版、下一版。
- 审阅、发送批注、执行的行为与现在完全相同：claude 收到的文字一个字不变，`detached`、自动恢复、多条会话照旧。
- dev 库里已有的 plan（现在 4 版，合入时可能更多）回填进新表，批注和草稿都在。

## 已经定下的事

| 问题 | 决定 | 谁定的 |
|---|---|---|
| 表的结构 | 两张表：`issue_items`（Issue 上的一份东西）和 `issue_item_versions`（它的一个版本）。和 `session_items` 用同一个词 item | 用户 |
| 类型 | `type` 的取值：`plan`；`attachment`（Issue 描述里的截图和文件）；`artifact`（验收产物）。后两个名字定下来了，这次不做 | 用户 |
| 类型写进代码的范围 | 代码里的枚举这次只有 `plan`。`attachment`、`artifact` 写进 PRD 和 README，做到时再加进枚举，免得代码里有没人产生、没人处理的取值 | 我 |
| 内容以什么为准 | 每一版是 claude 提交那一刻的快照（请求的 `input.plan`），存进新表后不变。审阅和执行用的都是这一版。`filePath` 只是出处，这次不读文件 | 用户 |
| 版本号 | 按 Issue 连续编号，从 1 开始。每次 `ExitPlanMode` 请求是一版，作废的也占号，编了号不再变。换了 plan 文件、换了会话也接着编 | 用户 |
| 一个 Issue 几个 plan | 一个。Issue 的所有会话里的 `ExitPlanMode` 请求都是它的版本。表结构不禁止第二个，这次没有产生第二个的途径 | 我 |
| 批注存在哪里 | 版本行上：`annotations`（JSON 数组）和 `comment`（整体意见）。不另建批注表 | 用户 |
| 时间线那一行留什么 | 留 claude 的原始输入（`input`，含全文）、`state`、`detached`。`review`、`answer` 搬到版本行。**不在 `data` 里加属性**，而是在 `session_items` 表上加一列 `issueItemVersionId` 指向版本行 | 用户 |
| id | 带前缀的文本 id：`issue_items` 用 `ii_`，`issue_item_versions` 用 `iiv_` | 用户 |
| 版本行为什么有自己的 id | `session_items` 要用一列引用它。给已有的表加联合外键要重建表，`session_items` 是最大的一张，不为此重建。`(issueItemId, version)` 另有唯一索引，地址和接口里用的是"第几版" | 我 |
| 请求的生命周期放哪里 | 仍在时间线那一行（`state`、`detached`），提问和 plan 用同一套。版本的 `state` 是由它和 `decision` 算出来的，不另存一份 | 我 |
| 这次的范围 | 数据重构加版本号：卡片和审阅页显示 V1、V2，审阅页可以切上一版、下一版。Issue 页上方的 plan 入口和 items 区域不做 | 用户 |
| 接口和地址 | 改成挂在 Issue 的 item 和版本下，旧的三个写接口和旧的审阅页地址直接删掉，不并存。只有 dev 在用，没有外部链接指向旧地址 | 我 |
| 和看板 plan 的先后 | 这次重构先做，用户那份看板 plan 之后再执行 | 用户 |
| 在哪里做 | worktree 里做，验收后一次合入 master。dev 组在合入前不受影响 | 用户 |
| 协议和 Dispatcher | 不改 | 我 |
| 标题和行数 | 仍由 Web 从全文算（`planTitle`、行数），Server 不算。这次没有"不带全文却要显示标题"的地方 | 我 |
| 执行时没发出的草稿 | 留在版本行上，不再删掉（现在是删掉、停不掉规划会话时再放回去）。已执行的版本在界面上不显示批注，和现在一样 | 我 |
| live | 不考虑。`.live/` 的规则照旧 | 用户（之前定的） |

## 两边共同遵守的约定

两个 agent 同时开工，Web 先对着假 Server 做。下面的表、接口和规则定死，要改先告诉统筹会话。

### 表

```ts
// apps/server/src/db/schema.ts
export const ISSUE_ITEM_TYPES = ['plan'] as const;       // attachment、artifact 做到时再加
export const PLAN_DECISIONS = ['revise', 'execute'] as const;
```

`issue_items`：一行是 Issue 上的一份东西。

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | text，主键 | `ii_…` |
| `issueId` | text，非空，引用 `issues.id` | |
| `type` | text，非空 | `ISSUE_ITEM_TYPES` 之一 |
| `createdAt`、`updatedAt` | text，非空 | `updatedAt`：它或它的任何一版每次变化都更新，规则同会话的 `updatedAt`（`nextUpdatedAt`），Web 靠它丢掉旧的副本 |

索引 `issue_items_issue (issueId, createdAt)`。

`issue_item_versions`：一行是它的一个版本。

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | text，主键 | `iiv_…` |
| `issueItemId` | text，非空，引用 `issue_items.id` | |
| `version` | integer，非空 | 从 1 开始，同一个 item 里不重复、不再变 |
| `content` | text，非空 | 全文，原样（plan 是 `input.plan`，一个字不改） |
| `filePath` | text，可空 | claude 把它写在哪个文件里（`input.planFilePath`），只用来显示 |
| `sessionId` | text，可空，引用 `sessions.id` | 哪条会话产生的 |
| `requestId` | text，可空 | 哪次 `ExitPlanMode` 请求带来的 |
| `annotations` | JSON，非空 | `Annotation[]`。等待中时是草稿，可改；发出之后是发出去的那一份，不再变 |
| `comment` | text，可空 | 整体意见，规则同上 |
| `decision` | text，可空 | 用户对这一版做了什么：`revise`（批注发给了 claude）、`execute`（执行了）、null（还没做，或者没做就作废了） |
| `decidedAt` | text，可空 | |
| `executionSessionId` | text，可空，引用 `sessions.id` | `decision` 为 `execute` 时，执行它的那条会话 |
| `createdAt`、`updatedAt` | text，非空 | |

唯一索引 `issue_item_versions_number (issueItemId, version)`；索引 `issue_item_versions_request (sessionId, requestId)`。

`session_items` 加一列 `issueItemVersionId`（text，可空，引用 `issue_item_versions.id`）：这一行是哪一版 plan 的请求。只有读得出 plan 的 `ExitPlanMode` 请求有值，写入后不变。

- 新的外键都**不带 `ON DELETE CASCADE`**：现在没有删除 item 的途径；之后看板 plan 的迁移会重建 `issues` 表，不带级联的话，万一外键没关，`DROP TABLE` 会报错而不是悄悄删行。
- `Annotation` 的形状不变（`apps/server/src/domain/plan-review.ts`）。
- `src/ids.ts` 的 `IdPrefix` 加 `ii`、`iiv`。

### 版本是怎么来的

`session.request` 事件入库、`toolName` 为 `ExitPlanMode`、`input.plan` 是字符串时，在写时间线条目的同一个事务里：

1. 找这条会话的 Issue 的 plan item（`type` 为 `plan`、最早的一条），没有就建一个。
2. 插入一个版本：`version` 是这个 item 已有的最大版本号加 1；`content` 是 `input.plan`；`filePath` 是 `input.planFilePath`（是字符串才存）；`sessionId`、`requestId` 是这次请求的；`annotations` 是 `[]`。
3. 时间线条目的 `issueItemVersionId` 指向它。

`input.plan` 不是字符串（读不出的 plan）：不建版本，那一列为 null，Web 照现在的办法原样列出请求的内容。

### 版本的状态（算出来的，不存）

| `decision` | 请求的 `state` | 版本的 `state` | 含义 |
|---|---|---|---|
| `revise` | 任意 | `revised` | 批注发给了 claude |
| `execute` | 任意 | `executed` | 执行了 |
| null | `pending` | `pending` | 等用户审阅：可以改草稿、发送、执行。`detached` 的也算 |
| null | `cancelled` | `cancelled` | 已作废，草稿留着 |
| null | `answered` | `closed` | 回答送到 claude 时 Server 正在重启，内容没有保存下来（现有的情况，照旧） |

请求的 `state` 变了（作废、工具结果到达后记为已回答、`request_not_found` 后作废、执行失败后改回等待），对应的版本和它的 item 的 `updatedAt` 跟着更新，并推送 `issue.item.updated`。漏了这一步数据不会错，只是页面要重新读取才更新，所以要有测试守着。

### 时间线条目

`request` 条目：

- 每个条目多一个字段 `issueItemVersionId: string | null`（表上的列，放在 `ItemBase` 里，和 `seq` 一样）。
- plan 的请求不再有 `review` 和 `answer`。`answer` 只剩提问的 `{ answers, comment? }`。
- 其余不变：`input` 原样（含 `plan` 全文）、`state`、`detached`，请求状态变化时照旧推送 `session.item.updated`。

### 接口

```ts
interface IssueItem {
  id: string;               // ii_…
  issueId: string;
  type: 'plan';
  createdAt: string;
  updatedAt: string;
  versions: IssueItemVersion[];   // 从旧到新，不带 content
}

interface IssueItemVersion {
  id: string;               // iiv_…
  issueItemId: string;
  version: number;
  filePath: string | null;
  sessionId: string | null;
  requestId: string | null;
  state: 'pending' | 'revised' | 'executed' | 'cancelled' | 'closed';
  annotations: Annotation[];
  comment?: string;         // 没有整体意见时不带这个字段
  decision: 'revise' | 'execute' | null;
  decidedAt: string | null;
  executionSessionId: string | null;
  createdAt: string;
  updatedAt: string;
}
```

| 接口 | 请求 | 响应 |
|---|---|---|
| `GET /api/issues/:issueId/items` | — | `{ items: IssueItem[] }`，按 `createdAt` 从旧到新 |
| `GET /api/issues/:issueId/items/:itemId/versions/:version` | — | `{ version }`：`IssueItemVersion` 加 `content`（全文）。`:version` 是版本号 |
| `PUT /api/issues/:issueId/items/:itemId/versions/:version/review` | `Review` | `200 { version }`。整份替换草稿 |
| `POST /api/issues/:issueId/items/:itemId/versions/:version/revise` | `Review` | `200 { version }`。把批注发给 claude |
| `POST /api/issues/:issueId/items/:itemId/versions/:version/execute` | — | `200 { issue, startError, version }` |

三个写接口的响应里 `version` 不带 `content`（全文不会变，Web 读一次就够）。

删掉：`PUT /api/sessions/:id/requests/:requestId/review`、`POST …/revise`、`POST …/execute`。`GET /api/sessions/:id/requests/:requestId` 留着（它对提问也有用），plan 的条目照上一节的形状返回。

规则：

- 行为与现在的三个接口相同，只是对象换成版本：Server 由版本找到它的请求（`sessionId`、`requestId`），请求还在等就驳回（`composeRevision`），`detached` 就发消息（`composeDetachedRevision`），执行照 `carryOut`。`apps/server/src/domain/plan-review.ts` 里拼文字的函数**一个字不改**。
- 成功之后写版本行，时间线条目只改 `state`：
  - `review`：`annotations`、`comment` 整份替换。
  - `revise`：`annotations`、`comment` 换成提交的内容（发的是请求里的内容，不是存着的草稿），`decision: 'revise'`，`decidedAt`；请求 `answered`。
  - `execute`：先记 `decision: 'execute'`、`decidedAt`、`executionSessionId`，请求 `answered`，再停规划会话（先记再停的原因不变）。停不掉时 `decision`、`decidedAt`、`executionSessionId` 改回 null，请求改回 `pending`。草稿不动。
- 校验（`checkReview`）、长度上限、"原样保存、原样发送"都不变。
- 错误：Issue、item、版本不存在，或者 item 不属于这个 Issue：404 `not_found`。版本不在等待（已发回、已执行、已作废、`closed`），或者这一版正在发送、正在执行：409 `version_not_pending`（新的 code，代替 plan 接口上的 `request_not_pending`；提问的回答接口仍用 `request_not_pending`）。其余沿用：`session_not_running`、`session_starting`、`dispatcher_offline`、`command_timeout`、`request_not_found`（请求变为 `cancelled`，版本随之是 `cancelled`）、`invalid_request`。
- 检查的顺序：对象是否存在 → 是否还在等待 → 提交的内容 → 会话和 Dispatcher 是否在。
- 同一版同时发送两次、或发送和执行同时，只有先到的一次发出（现有的 `answering` 集合，键换成版本的 id）。

### 推送

新的消息 `issue.item.updated`：`{ issueId, item: IssueItem }`，整个 item 连同它的全部版本（不带 `content`）。所有连接都会收到，和 `issue.updated` 一样。何时推送：item 新建、多了一版、草稿保存、发送或执行（以及执行失败后改回）、版本对应的请求状态变了。

- 新的 plan 请求到达时，同一批里 `issue.item.updated` 在 `session.item.created` 之前。
- Web 按 `item.updatedAt` 留较新的副本。卡片找不到它的版本时（推送丢了、顺序反了），重新读取这个 Issue 的 items。
- 断线重连后重新读取当前页面用到的 Issue 的 items。

### Web 的地址

`paths.planReview(issueId, itemId, version)` = `/issues/:issueId/items/:itemId/versions/:version`。旧的 `/sessions/:sessionId/plans/:requestId` 删掉。

### 迁移（带回填）

一份迁移，不重建任何表：

1. `CREATE TABLE issue_items`、`CREATE TABLE issue_item_versions` 和它们的索引。
2. `ALTER TABLE session_items ADD issueItemVersionId text REFERENCES issue_item_versions(id)`。
3. 回填，对象是 `kind` 为 `request`、`toolName` 为 `ExitPlanMode`、`input.plan` 是字符串（`json_type(data, '$.input.plan') = 'text'`）的条目：
   - 每个有这种条目的 Issue 插入一个 `issue_items`：`type` 为 `plan`，`createdAt` 是最早那条的 `createdAt`，`updatedAt` 是最晚的 `updatedAt`。
   - 每个条目插入一个版本：`version` 是 `row_number() OVER (PARTITION BY issueId ORDER BY session_items.id)`；`content`、`filePath` 取自 `input`；`annotations` 取 `answer.annotations`（`answer.kind` 为 `revise` 时），否则 `review.annotations`，都没有是 `[]`；`comment` 同理；`decision` 取 `answer.kind`（只认 `revise`、`execute`）；`decidedAt` 在有 `decision` 时取条目的 `updatedAt`（回答之后条目不再变）；`executionSessionId` 取 `answer.sessionId`；`createdAt`、`updatedAt` 取条目的。
   - 更新这些条目：`issueItemVersionId` 指向刚插入的版本（按 `sessionId`、`requestId` 对上），`data` 用 `json_remove` 去掉 `$.review` 和 `$.answer`。
   - id 在 SQL 里生成：`'ii_' || upper(hex(randomblob(13)))`、`'iiv_' || upper(hex(randomblob(13)))`（26 位，和 ULID 一样长，不含时间；顺序看 `createdAt`）。
4. 提问（`AskUserQuestion`）的条目、读不出 plan 的条目一个字都不动。

在 worktree 里可以直接 `pnpm db:generate`（dev 组的 Server 运行的是主 checkout，不会执行 worktree 里的迁移），生成后手工加上回填的 SQL，并读一遍生成的部分。`apps/server/README.md`「迁移」的三层保护（备份、关外键、事务里检查）自动生效，这次没有行会减少。

测试（先写，`apps/server/test/migration.test.ts` 加一组）：用迁移前的 schema 建库，写入下面每一种，跑 `openDatabase`，逐条断言。

| 迁移前的条目 | 迁移后 |
|---|---|
| 等待中，有草稿（两条批注加整体意见） | 版本 `pending`，草稿在 `annotations`、`comment`；条目没有 `review` |
| 等待中、`detached`，没有草稿 | 版本 `pending`，`annotations` 是 `[]`；条目的 `detached` 还在 |
| 已回答，`answer.kind` 为 `revise`（带整体意见） | `decision: 'revise'`，批注和整体意见与 `answer` 里的相同；条目没有 `answer` |
| 已回答，`answer.kind` 为 `execute` | `decision: 'execute'`，`executionSessionId` 是那条会话 |
| 已作废，有草稿 | 版本 `cancelled`，草稿还在 |
| 已回答，没有 `answer` | 版本 `closed` |
| `input` 里没有 `plan` 字符串 | 没有版本，`issueItemVersionId` 为 null，`data` 不变 |
| 已回答的提问（带 `answer`） | `data` 不变，`issueItemVersionId` 为 null |

另外断言：同一个 Issue 的版本号按条目的先后是 1、2、3…，跨两条会话（规划会话重试过、或者 Issue 有两条会话）也连续；两个 Issue 各有自己的 item、各自从 1 开始；每个版本的 `content` 与迁移前的 `input.plan` 逐字相同；其余每张表每一行不变；`foreign_key_check` 为空；迁移后新到的 `ExitPlanMode` 请求接着编号。

**用真实数据演练**（`plan-item-server`）：脚本放 worktree 的 `tmp/2026-09-30-plan-as-issue-item/rehearsal/`。用只读连接把主 checkout 的 `apps/server/data/dev.sqlite` `VACUUM INTO` 拷出来（路径是 `/Users/alice/Code/vibench/apps/server/data/dev.sqlite`，只读，不要在主 checkout 里写任何东西），迁移前先把全部 plan 请求列成清单（条目 id、Issue、状态、字数、草稿和已发批注的条数），对拷贝跑 `openDatabase`，再逐条对照。写这份计划时 dev 库里有 4 个（合入时以当时的为准）：

| 条目 | Issue | 迁移后应该是 |
|---|---|---|
| 26 | issues 分类 + kanban | V1，`revised`，2 条批注，8650 字 |
| 72 | issues 分类 + kanban | V2，`pending`，10796 字；当时有草稿就带着草稿 |
| 35 | 计算器加上减法和乘法 | V1，`revised`，2 条批注 |
| 39 | 计算器加上减法和乘法 | V2，`executed`，`executionSessionId` 是执行会话 |

## Server（`plan-item-server`）

1. **先写行为测试**（`apps/server/test/`）：
   - 迁移和回填（见上）。
   - 版本的产生：第一次 `ExitPlanMode` 请求建 item 和 V1；发回之后的第二次是 V2；作废之后再来的是下一个号；执行会话里又出现的请求接着编；读不出的 plan 不建版本；重发的事件不会多出版本；推送的顺序。
   - 现有的 `plan-review-requests.test.ts`（66 个用例）改到新接口上，断言从"条目的 `review`、`answer`"换成"版本的 `annotations`、`comment`、`decision`、`state`"，覆盖面不减；加上 404（item 不属于这个 Issue、版本号不存在）和 `version_not_pending`。
   - `restart.test.ts` 里 plan 的用例同样改：`detached` 的版本仍是 `pending`，发送改发消息，执行照常。
   - 请求状态变化带动版本：打断回合后版本是 `cancelled`、item 的 `updatedAt` 变了、有 `issue.item.updated`；`request_not_found`；工具结果到达后记为已回答的是 `closed`。
   - claude 收到的文字：驳回理由、`detached` 的消息、执行的第一条消息，与改之前逐字相同（现有的断言保留）。
2. **实现**：
   - schema、迁移、`src/ids.ts`。
   - 新模块 `src/domain/issue-items.ts`：建版本、读 item 和版本、算 `state`、写草稿和决定、请求状态变化后的更新和推送。`plan-review.ts` 只留批注的规则和拼文字。
   - `sessions.ts` 的 `reviewPlan`、`revisePlan`、`executePlan` 改成以版本为对象；`markExecuted`、`restorePending`、`setRequestState` 里 plan 的部分跟着改。`ingest.ts` 在写入 plan 请求时建版本，在请求作废、记为已回答时带动版本。
   - `views.ts`：条目的 `issueItemVersionId`；`session-view.ts` 的 `ItemData` 去掉 plan 的 `review`、`answer`。`bus.ts` 加 `issue.item.updated`。
   - `src/http/`：五个接口，删掉旧的三个。
   - `src/cli/session-inspect.ts`（2026-09-30 别的 agent 加的，可能还在改）：看一眼它有没有读 plan 条目的 `review`、`answer`，有就改成读版本；合入前把 master 合进分支时再看一次。
   - `src/cli/dev-to-live.ts` 不复制会话，所以也不复制 plan 的 item；在它开头的说明里加一句。
3. **`apps/server/README.md`**：新的一节「Issue 的 item」（两张表的含义、`type` 的三个名字和现在只有 `plan`、版本怎么来、`state` 的算法、接口、推送）；「审阅 plan」改写成以版本为对象；「会话」的接口表、「会话视图」里 `request` 的说明、推送表、错误表（`version_not_pending`）、开发目录表。
4. **联调**（`apps/e2e`）：`src/api.ts`、`src/types.ts` 换成新接口和类型；`src/transcript-check.ts` 按 Issue 的 item 找每一版，`revised` 的对照驳回理由或 `detached` 的消息，`executed` 的对照执行会话的第一条消息；S5、S16 改用新接口，并加断言：两版的版本号是 1、2，条目的 `issueItemVersionId` 指向对应的版本，`GET …/items` 里第一版 `revised`、第二版 `executed`。`test/transcript-check.test.ts`、`README.md` 的场景表跟着改。`VIBENCH_E2E=1 pnpm e2e` 全量通过。
5. **`kb/known-issues.md`**：「Server：审阅和执行 plan 的几处简化」里说到条目的地方改成版本；新发现的简化另记。改之前重新读一遍文件。

## Web（`plan-item-web`，与 Server 同时开始）

1. **先写逻辑的行为测试**（`apps/web/test/`）：
   - 从版本读出审阅页显示成哪一种（`state` 由 Server 给，`planView` 不再从条目的 `review`、`answer` 推）；形状不认识时分辨出来。
   - 小卡片：条目加它的版本得到卡片；版本号；标题（V1 是"claude 给出了 plan"，之后的是"claude 改好了 plan"，不再看已加载的时间线）；版本还没读到时的样子。
   - "新的 plan 已到"：同一个 item 里更新的、`pending` 的版本（代替 `newerPlan`）。已执行的规划阶段露哪张卡片：`executionSessionId` 等于新会话的那一版（代替 `executedPlan`）。
   - 缓存：`issue.item.updated` 按 `updatedAt` 留较新的；卡片找不到版本时重新读取。
2. **数据层**：`src/lib/api/types.ts`（`IssueItem`、`IssueItemVersion`，条目的 `issueItemVersionId`，plan 的条目不再有 `review`、`answer`；现有的 `Item` 仍指时间线条目）、`client.ts`（五个接口，删掉旧的三个）、`query-keys.ts`、`app/queries.ts`（`useIssueItems(issueId)`、读一版的全文）、`sync.ts`（新的推送；只给审阅页用的请求缓存没人用了就删掉）。
3. **小卡片**（`PlanCard.tsx`）：加版本号的标记（"V2"），样式按 `DESIGN.md`；草稿条数、已发送、已执行、已作废取自版本；"打开审阅"去新地址；"执行 Plan"调新接口。
4. **审阅页**：地址换成新的；显示当前是第几版、一共几版，可以切到上一版、下一版（旧版只读，和现在的只读一样）；草稿保存、发送调新接口；`version_not_pending` 的显示。顶栏的返回可以直接回 Issue 页（地址里有 `issueId`），切换版本时替换浏览记录还是追加由你定，`kb/known-issues.md`「审阅页的"返回"沿着浏览记录走」能解决就删掉。
5. **Issue 页**：读这个 Issue 的 items；折起来的规划阶段、"claude 在等你回答"等照旧。不加 Issue 页上方的 plan 入口。
6. **假 Server**（`src/storybook/fake-server.ts`、`scenes.ts`、`fixtures.ts`）：世界里有 items 和版本，规则与上面的约定一致：plan 请求到达时建版本并推送、五个接口、发回之后第二版是 V2、执行后 `executed`。`server.receivedReviews`、`receivedRevisions`、`executed` 照旧。
7. **故事**：现有的 plan 故事（"会话/Plan 审阅"、宽屏、"会话/Plan 小卡片"、时间线、操作区、Issue 页）改到新数据上，断言不减。新增，每个都有断言：
   - 小卡片：V1 等你审阅；V1 已发送加 V2 等你审阅；版本还没读到。
   - 审阅页：在 V2 上切到 V1（只读，看到的是 V1 的全文和发出的批注），再切回 V2（草稿还在）；只有一版时没有切换；版本号不存在。
   - Issue 页：发回之后两张卡片分别是 V1、V2。
8. **截图**：新增和改动的故事，手机 390×844、宽屏 1280×800，浅色深色各一张，放 worktree 的 `tmp/2026-09-30-plan-as-issue-item/stories/`。做完第 7 步就把版本号的标记和审阅页的切换这两处的截图交给统筹会话请用户看，不用停下来等。
9. **验收走查**：Server 完成后，按 `kb/docs/acceptance.md` 用 `pnpm stack` 走全部步骤（改了 Server 的会话逻辑）。先改文档再走：第 15、16 步里的地址、版本号、切换版本，以及核对的内容从"条目的 `answer`"换成版本。记录放 `tmp/2026-09-30-plan-as-issue-item/walkthrough/`。
10. **文档**：`apps/web/README.md`、`apps/web/DESIGN.md`（版本号的标记、审阅页的切换）、`kb/docs/storybook.md`（假 Server 能演出的 item 和版本、新故事）、`kb/docs/acceptance.md`。

## 在 worktree 里工作

- worktree 和分支由统筹会话建，两个 agent 共用。只在 worktree 里写，**不改主 checkout（`/Users/alice/Code/vibench`）里的任何文件**，包括它的 `tmp/` 和 `apps/server/data/`；读 `dev.sqlite` 只用只读连接。
- 开工前把主 checkout 里不进仓库的配置拷过来（用 envops 看有哪些 env 文件），`mise install`、`pnpm install`。
- 不在 worktree 里启动 process-compose（端口固定，dev 组正在用）。要环境用 `pnpm stack`，Storybook 用 `apps/web` 里的 `pnpm storybook -p <空闲端口>`。
- 两个 agent 只改自己负责的目录和文件，`git add` 写具体路径，提交前看 `git status`。`kb/known-issues.md` 两边都可能改，改之前重新读。
- dev 组里有用户正在审的看板 plan（Issue「issues 分类 + kanban」）：不要替用户写批注、发送、执行，也不要重启 dev 组的任何进程。
- 清理：`pnpm stack` 结束时清干净；`mac-dev-cleanup --only browser --min-age 2`（别的会话可能在用浏览器）。

## 合入 master（统筹会话做，用户同意之后）

1. 在 worktree 里把 master 合进分支，重跑 `pnpm typecheck`、`pnpm test`。
2. 用当时的 `dev.sqlite` 再演练一次迁移，清单逐条对上。
3. 告诉用户要合入了：打开着的审阅页要刷新，地址会变。
4. `process-compose process stop server`（只停 Server；Dispatcher 和 claude 进程不动，事件留在 Dispatcher 的磁盘上，之后重发）。
5. 手工备份：`sqlite3 apps/server/data/dev.sqlite "VACUUM INTO 'tmp/2026-09-30-plan-as-issue-item/dev.sqlite.before-migration'"`，确认能打开。
6. 合入，`process-compose process start server`。看日志：`database backed up before migrating`、`database migrated`、Dispatcher 重连。
7. 核对：dev 库里的版本与演练的清单相同；用户的看板 plan 最新一版仍是等你审阅，草稿条数没变；Issue 页上卡片带版本号；打开审阅页能看到全文（只看，不写、不发、不执行）；「计算器加上减法和乘法」的两版和执行会话都在。
8. 出问题按 `apps/server/README.md`「恢复到迁移之前」处理。
9. 把 worktree 的 `tmp/` 存到主 checkout，再删 worktree 和分支。

## 完成的标志

- worktree 里根目录 `pnpm typecheck`、`pnpm test` 通过；`VIBENCH_E2E=1 pnpm e2e` 通过。
- 迁移的测试覆盖上表每一种条目；用 `dev.sqlite` 的拷贝演练过，清单逐条对上，结果写进会话总结。
- claude 收到的三段文字（驳回理由、`detached` 的消息、执行的第一条消息）与改之前逐字相同，由 Server 的测试和 e2e 的 S5、S16 守着。
- 每种新状态都有故事和断言；截图在 `tmp/2026-09-30-plan-as-issue-item/`；用户看过版本号的标记和审阅页的切换。
- 验收走查全部步骤通过，记录在 `tmp/2026-09-30-plan-as-issue-item/walkthrough/`。
- 文档已更新：`apps/server/README.md`、`apps/e2e/README.md`、`apps/web/README.md`、`apps/web/DESIGN.md`、`kb/docs/storybook.md`、`kb/docs/acceptance.md`、`kb/known-issues.md`。
- 各写一份会话总结：`私有归档·2026-09-30-plan-as-issue-item-server.md`、`-web.md`（日期用实际的）。
- 没有留下进程和 agent-browser 会话；真实 claude 的会话记录和 plan 文件没有留在 `~/.claude`。

## 不做

- Issue 页上方的 plan 入口、items 区域；`attachment`、`artifact` 两种类型，以及截图怎么存、怎么送到 claude。
- 从文件读取 plan（`fs.read`）成为新的一版；用户在终端里直接改了 plan 文件的情况；用户指定文件的 plan（M3）。
- 内容相同的重新提交沿用版本号；把没发出的草稿带到下一版。
- 版本之间的差异对比（PRD 第 8 节）。
- 在 Vibench 里直接改 plan 成为新的一版。
- 独立的批注表；把批注用在回复消息、验收报告上。
- Server 给出标题和行数。
- 协议、Dispatcher 的改动；发布到 live。

## 做完之后

- 统筹会话改 `kb/next-up.md`：「用户审阅自己的看板 plan」一条加上"等这次重构合入之后再执行"。看板 plan 的文字里引用的行号（`sessions.ts` 约 750–800 行、`ingest.ts` 约 91–98 行）在这次重构之后会移位，它写的是"约"，执行时按函数名找即可；它的迁移会重建 `issues` 表，新的两张表不带级联，外键关着时不受影响，它的迁移测试"其余每张表的每一行不变"会自动包括新表。
- 统筹会话看 `AGENTS.md` 要不要改：模块表和「必须遵守」都不受影响；「用户写的内容原样发送」里提到的文件名没有变。
- 之后可以在这套数据上做的（都不在这次）：Issue 页上方的 plan 入口和 items 区域；规划阶段里文件来源的 plan（版本的 `requestId` 为空，发送批注就是发消息）；从文件重新读取；版本之间的差异。

## 相关

- `kb/notes/2026-09-30-plan-as-issue-data.md`：起因、现状、用户的原意、讨论前列出的问题。
- `kb/plans/2026-09-30-plan-review.md`、`kb/plans/2026-09-30-restart-resilience.md`：现在的做法。
- PRD 第 4 节、5.6、5.9、5.13、第 11 节 Q15–Q19。
