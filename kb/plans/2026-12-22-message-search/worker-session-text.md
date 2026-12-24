---
created: 2026-12-22
tags:
  - coordinator
  - search
  - sessions
  - server
---

# 二期：「全部消息」范围搜到 Worker 会话里的中间过程文字

总 plan：[index.md](index.md)。依赖一期 [thread-search.md](thread-search.md)。

## PRD

### 这一期做什么

Worker 干活时会在会话里一段一段地说话（「我先看一下……」「问题在……」），只有每个回合最后那一段作为交回进了 Thread，中间的只在 Worker 的会话栏里看得到。这一期让「全部消息」范围也能搜到这些中间文字（Q26）。

- 结果写明是哪个 Worker 在会话里说的，和 Thread 的结果按时间排在一起。
- 点了跳到那一回合的交回（Q27）。回合还没结束、Thread 上还没有它的交回时，打开那个 Worker 的会话（方案定的）。
- 和交回正文一样的那一段不重复列。

### 不做

- Worker 会话栏里定位到某一条。
- 搜工具调用的输入输出、Coordinator 自己那条会话。
- 「我的消息」「发给我的」两个范围不变。

### 验收

总 plan「验收标准」的第 12、13 条，加上：

- 搜一个只在某次工具输出里出现的词（例如一条命令的输出），搜不到。
- 一期的第 1–11 条照旧。

## Tech Design

### 方案

- 文字在 Server 库的 `as_replica_items`（设备上会话条目的副本），`kind = 'assistant_text'` 的行，`data` 列 JSON 里的 `$.text`。只搜这个 Coordinator 的 Worker 会话（`crd_worker_sessions` 登记的），不搜 Router 的。
- 加一条部分表达式索引，搜索只读索引，不碰表里那 400 多 MB 的工具输出。
- 命中的条目按它的 `session_id` 和 `turn`，找 Thread 上同一会话、同一回合的 `worker.turn_end`，那一条的 `seq` 就是跳转的目标，也用它排序（排在那条交回的后面）。找不到的 `seq` 为 `null`，按它自己的时间和其他结果一起排（Q64，T39 改；原来排在最前）。

### 数据变动

`as_replica_items` 加索引：

```sql
CREATE INDEX as_replica_items_said
  ON as_replica_items (session_id, id, json_extract(data, '$.text'))
  WHERE kind = 'assistant_text';
```

live 现有 8.7 万行，其中 `assistant_text` 约 1 万行，索引约 12 MB。迁移只有这一条，不删行。

### 接口变动

- `CoordinatorSearchHit.kind` 多一个 `'session.text'`，这种结果带 `session: { worker, n, item, turn }`，`key` 是 `S:<sessionId>:<itemId>`，`from` 是 Worker 的名字。
- 只出现在 `scope: 'all'`（界面上的「全部消息」）的结果里，也只计入 `totals.all`。`links` 是空数组。带查询词的请求不管问的是哪个范围都要查一次（`totals.all` 要它）。
- `API_VERSION` 再加一。

### 风险与待定

- 索引要查询里的表达式和它逐字一致才用得上；不同 Mac 的系统 SQLite 版本不同。用不上时结果仍对，只是慢。用测试守住（见下）。
- 条目的 `turn` 可能是空的或推断的（`turn_inferred`、`turn_unknown`）。空的按「没有交回可跳」处理；推断的照常用。
- 副本会整段重推，条目的 `id` 可能被重用（副本表注释里的 D25）。搜索是一次性的读取，不存 `id`，只有结果的 `key` 用到它，重搜即可。
- 建索引要把整张表读一遍。上线前在 live 库的拷贝上量一次迁移耗时，写进提交说明。

> 以上是确认过的决定（Q26、Q27、Q64）和方案定的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- 副本表：`packages/sessions/src/remote/schema.ts` 的 `asReplicaItems`，列来自 `packages/sessions/src/schema.ts` 的 `itemColumns()`；主键 `(session_id, id)`。Server 的迁移从三个 schema 文件生成（`apps/server/AGENTS.md`「迁移」）。
- 读取：`packages/sessions/src/reads.ts` 的 `listItems(tx, t, sessionId, page)` 按表参数化，代理（`packages/sessions/src/remote/proxy.ts`）用副本表调它。
- Coordinator 包里 Worker 的会话登记在 `crdWorkerSessions`（`coordinator_id`、`name`、`n`、`session_id`），读会话的地方在 `src/workers/sessions.ts`。
- Thread 的 `worker.turn_end` 行上有 `session_id` 和 `turn` 两列。

### 逻辑变动

**`packages/sessions`**（先读它的 `AGENTS.md`）

- `src/remote/schema.ts` 给 `asReplicaItems` 加上面的索引。drizzle 写不出这种索引或生成的 SQL 不对时，迁移手写，schema 里留注释说明。
- `src/reads.ts` 加一个按表参数化的读取：给一组会话 ID 和几个词，返回 `assistant_text` 里每个词都出现的条目（`sessionId`、`id`、`turn`、`createdAt`、文字）。条件里的 `json_extract(data, '$.text')` 和索引逐字一致，并带 `kind = 'assistant_text'`。只在代理上开放；会话包的公共接口两边共用时，设备侧同样实现、不加索引。
- 设备侧不出现业务的名字：这个读取只认会话 ID 和词，不认识 Coordinator。

**`apps/server`**

- 新迁移：按「迁移」一节对拷贝生成，读一遍 SQL，对 `data/dev.sqlite` 的拷贝演练，再放进 `drizzle/`。

**`packages/coordinator`**

- `src/search.ts`：有查询词时（空查询不列会话文字，否则「全部消息」的浏览会被中间文字淹没；问的不是 `all` 也要查，`totals.all` 要它），取这个 Coordinator 的 Worker 会话 ID，调上面的读取；一次读出这个 Coordinator 全部 `worker.turn_end` 的 `(session_id, turn) → seq` 和 `reply`，给每条会话文字配上 `seq`；文字和同一回合交回的 `reply` 相同的丢掉。再和 Thread 的结果合并排序、切页。
- 会话文字经 `ctx` 的会话包读，不直接查 `as_` 表（包的边界）。

**`packages/http`、Server 的映射、契约、`API_VERSION`**：按「接口变动」。

**`apps/web`**

- 结果行多画一种：`session.text`，写法和落点见总 plan「功能与交互」：第一行「某某 在自己的会话里写的」。`seq` 不为空走原来的跳转，浮出的卡写搜到的这一段和「打开 某某 的会话」；为空时关上列表并打开那个 Worker 的会话（`WorkersColumn` 现有的打开方式）。
- 假 Server 和对照样例加这一种。
- `02-work.md`、`server-api.md` 补上。

### 实施步骤

- [x] 会话包的读取和测试（先写测试，看到失败）
- [x] 索引和迁移，对拷贝演练，量 live 拷贝上的迁移耗时
- [x] Coordinator 包合并两种结果和测试
- [x] HTTP 类型（单独提交）、Server 映射、契约、`API_VERSION`
- [x] Web 的结果行、假 Server、故事
- [x] 文档
- [x] 用 live 库的拷贝实测耗时

### 实施时定的

- **读取不排序**：查询里带 `ORDER BY session_id, id` 时，SQLite 改走主键、逐行读 `data`，不用新索引。`said()` 不保证次序，由 Coordinator 包排。查询计划的测试另看指令里没有 `json_extract`：文字是从索引里读的。
- **游标写位置，不写 `key`**：会话文字的位置是「交回的 seq、时间、会话、item」，没有交回的只写后三样，读下一页时按时间重新定位。用户的搜索在末尾再加第一页时最后一条的编号（`E:12@40`，T39）：翻页之间那一回合交回了，它剩下的段落会挪到新交回下面、在已经列过的位置之前，就漏了。所以后面各页只认第一页时已有的条目，条数也是。`searchThread` 的游标不变（`E:<seq>`），Agent 拿到的还是条目编号。
- **`viaSession`**：那一回合的交回只是你和 Worker 直接谈的（`expects` 为空）时也带上，跳转走直接谈的那条路。
- **三种小字**：有交回的写「点了跳到这一回合的交回」；没有交回的写「这一回合没有交回，点了打开它的会话」；直接谈的写「点了跳到你和它直接谈的地方」。
- **卡里写整段**：结果只带命中附近 300 个字，约三成的段落更长。截短了的，落到以后用现有的 `GET /api/sessions/:id/items/:itemId` 读全文，读不到就显示结果里的那一段。
- **没有交回的按时间排**（Q64，T39）：原来一直排最前，中途停掉的回合以后也不会有交回，它的旧文字就总在当天结果的前面，live 上有 8 段（7 条会话）。现在排在「第一条比它晚的条目」下面，正在跑的回合用同一条规则。取第一条，不取时间最近的：Thread 按编号排，时钟偶尔倒退（live 的 14866 条里有 18 条比前一条早，最多 17 秒），两两比时间得不出一致的先后。排在同一条下面的，有交回和没有交回的一起按时间排。
- **耗时**（live 拷贝，最大的 Coordinator：4236 条、227 条 Worker 会话）：两个字的词中位 10–14 毫秒，其中会话文字约 4 毫秒，三个范围一样。磁盘缓存全冷时第一次 80–105 毫秒，单个字母 200–230 毫秒。用户在 Q60 接受冷盘第一次超过 50 毫秒，条数照旧含会话文字。
- **迁移耗时**：live 三张表的拷贝（9.3 万行）上建索引 0.1–1.2 秒，看磁盘缓存；索引 12.8 MB。

### 测试与验证

- 会话包：读取的例子（多个词、大小写、只在 `tool_call` 里出现的词搜不到、别的会话的不出现），加一条**查询计划**的测试：对建了索引的测试库 `EXPLAIN QUERY PLAN`，结果里用的是 `as_replica_items_said`。
- Coordinator 包 `test/search.test.ts`：会话文字只在 `all` 出现；配到正确的交回 `seq`；没有交回的 `seq` 为空、按自己的时间排，时钟倒退时也有一致的先后；翻页之间来了交回，不漏也不重复；和交回相同的不重复；一期的 property test 加上这种结果后仍成立（各页接起来等于不分页的结果）。
- `apps/server/test/migration.test.ts`：迁移机制的测试照跑；这次没有回填，不加回填测试。
- 耗时：把 live 库 `as_replica_items`、`crd_entries`、`crd_worker_sessions` 拷到 `tmp/` 下的临时库（只读打开 live），跑迁移后对最大的 Coordinator 搜两个字的词，单次超过 50 ms 停下报告。方案阶段的实测：不加索引读 13,726 页，加了读 576 页。
- 收尾同一期。迁移上线属于发布，按 `kb/docs/deployment.md`。不用对着真实的 claude 走查。
