---
created: 2026-12-16
tags:
  - coordinator
  - artifact
  - prompts
---

# Worker 回合结束时，程序查出写了却没提交的文件，并告诉 Router

状态：Q87 已确认只查本回合写过的文档。

## PRD

### 背景

12-16 一天里有三份规划写好了却没提交 Artifact：`huawei-box-planning`、`sidebar-list-plan`、`topbar-quota-plan`。Worker 只在回复里给了路径，用户在左栏看不到文件，Router 也没发现。

提示词已经改过一次（T26），T36 正在改第二次。提示词靠模型自己记得，所以再加一道程序检查：程序查出来，Router 判断，Worker 补交。

### 目标

Worker 写了文档、在回复里提到它、却没有提交时，Router 收到这条回复的同时就知道，并能让 Worker 补交。

### 功能与交互

1. Worker 的一个回合正常结束后，程序检查它的回复里提到的文件。
2. 同时满足下面三条的文件算「可能漏交」：
   - 是文档：Markdown、HTML、PDF、Word。代码、日志、配置和截图不算。
   - 是这一回合里新写或改过的。只是引用一份已有的文档不算。
   - 没有对应的 Artifact。交过、之后又改了的，也算没有。
3. 有这样的文件时，程序在转给 Router 的回复后面附上检查结果：列出路径，写明这是系统查到的。交过旧版的，带上旧版的编号。
4. Router 判断要不要交。是规划、设计稿或用户需要打开的文件，就让 Worker 提交；只是顺手更新的项目文档，就不用管。
5. 没有这样的文件时什么都不附，Router 看到的和现在一样。
6. 设备离线或查得太慢时，回复照常转给 Router，不附检查结果。

用户在页面上看不到新东西，Worker 的回复原文也不变。

### 不做的事

- 程序不替 Worker 提交，也不直接给 Worker 发消息。
- 页面上不显示检查结果。
- 回复里没提到的文件不查。
- 不补查以前的回合。

### 验收标准

- [ ] Worker 写了一份规划，回复里只给路径：Router 收到的那一批里有这份文件的检查结果，Router 让 Worker 补交，左栏出现 Artifact。
- [ ] Worker 写了规划并提交了：没有检查结果。
- [ ] Worker 提交后又改了同一份文件、没有再交：检查结果里有它，并带旧版编号。
- [ ] Worker 只是提到一份没动过的文档，或只改了代码：没有检查结果。
- [ ] 设备离线：Router 照常收到回复。

## Tech Design

### 方案

程序已经有大半：每个正常结束的回合，`files/reply-files.ts` 会从回复里取路径、到设备上查是不是文件、对上同路径的 Artifact，记在 `crd_reply_files`。当初的决定 D272 是这些结果只给界面用、不送给 Router。本次补上三件事：判断哪些可能漏交、等查完再组 batch、把结果写进给 Router 的文字。

**决定一：只标「本回合写过的文档」，不标所有提到的路径。** 用 live 的 337 个回合（12-12 到 12-16）量过：

| 规则 | 会附检查结果的回合 | 说明 |
|---|---|---|
| 提到任何文件且没有 Artifact | 174（52%） | 大多是源码、日志和引用的已有文档 |
| 只看文档 | 123（36%） | 多数是引用 `todo.md`、`AGENTS.md` 这类 |
| **文档，且本回合写过（采用）** | **约 62（18%）** | 今天三次漏交都在里面 |

第三行是事后按文件时间、写文件的调用和 git 记录估的。剩下的误报主要是顺手更新的 `AGENTS.md`、`known-issues.md`、`todo.md`，交给 Router 判断，不按文件名排除。一半的回合都带提醒，Router 很快会当成噪音，所以不用第一种。

也不按角色筛（只查 plan、design）：角色由用户配置，名字不固定。

**决定二：先查完再转给 Router，最多等 3 秒。** 现在是先转、后查，结果赶不上那一批。live 上 183 次查询的耗时：中位数 0.13 秒，95% 在 0.36 秒内，最长 1.2 秒。等的时候，排在它后面的内容（包括用户的话）也一起等，顺序不变。Router 正忙时本来就要排队，没有额外等待。

被否决的做法：先转，查到了再补一条通知。Router 会多跑一轮，而且它可能已经告诉用户「写好了」。

**决定三：用文件大小判断 Artifact 是不是最新的。** 同一路径交过、大小也相同，算交过。路径不同但文件名和大小都相同，也算交过：从 worktree 交了规划、合入后回复里写主目录的路径，就是这种情况。不重新读文件算哈希，省一次传输。代价是改动后大小恰好不变时会漏报，很少见。

### 数据变动

`crd_reply_files` 加一列 `unsubmitted`（布尔，非空，默认否），查完时写入。旧行都是「否」，不会补出旧提醒。生成一份迁移，只加列。

「本回合写过」和「旧版编号」不另存：前者只在查的时候用，后者就是已有的 `artifact` 列。

### 接口变动

- 给 Router 的 `worker.turn_end` 文字，在已交的 Artifact 那几行之后加（有才加）：

  ```text
  Documents without an Artifact: /abs/plan.md, /abs/design.html (A30 is an earlier version)
  The system found these in the reply; this turn wrote or changed them. If one is a plan or design, or the user needs to open it, have the Worker submit it.
  ```

- 包内的上限加 `replyFilesWaitMs`，默认 3000。
- Web 的接口、协议和 `API_VERSION` 都不变。Router 的系统提示词不变，T36 改的那句已经说了只给路径时先让 Worker 提交。

### 风险与待定

1. **检查范围（Q87 已定）**：采用「本回合写过的文档」。你的原话是「提到文件路径但没有对应 artifact」，照字面做就是上表第一行，一半的回合都会带提醒。
2. **「写过」看的是文件修改时间。** 几个 Worker 共用主目录时，别人这段时间改的、它又恰好提到的文档也会被标上。后果只是 Router 多看一行。
3. **会漏的情况**：回复里完全没提文件；写的是相对路径，而文件在别的 worktree 里（335 个回合里有 5 个带着查不到的相对路径，多数不是漏交）；设备离线。这些仍靠 T36 的提示词。
4. **D272 的「不送给 Router」被部分改掉**：只有可能漏交的文档会送，其余仍不送。实施时同步改 `foundation/08-thread.md`。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `packages/coordinator/src/events.ts`：写 `worker.turn_end` 的事务里，`withReplyCheck` 先用纯函数取路径，取不到就当场写 `files_checked_at`；取到了才 `scheduleReplyFiles`，在微任务里异步查。
- `src/files/reply-files.ts` 的 `lookUp`：逐个 `ctx.files.statFile`（返回 `size`、`modifiedAt`），再在新事务里 `recordReplyFiles`，最后 `ctx.changed`。设备够不着时在 `ctx.pending.lookupAfter` 记下次重试时间，默认 60 秒后，一天后放弃。
- `src/control/thread.ts` 的 `pendingForRouter`：决定下一批送什么，`pump`、`tick` 和静默时钟都只问它。已有 `blockedBy`：第一条附件没送到的 entry 和它之后的都等着。
- `src/composer/batch.ts` 的 `entryBody` 调 `packages/prompts/src/coordinator/worker.ts` 的 `workerTurnText`，组 batch、换会话简报和 `read E:n` 共用它。Router 回读已入批的回合时用存下的 batch 原文。

### 逻辑变动

| 文件 | 改动 |
|---|---|
| `packages/coordinator/src/schema.ts`、`store.ts` | `crd_reply_files` 加 `unsubmitted`；`recordReplyFiles` 收这个字段；表上「not sent to the Router」的注释改掉 |
| `apps/server/drizzle/` | 按 `apps/server/AGENTS.md`「迁移」生成一份加列的迁移，不在主 checkout 里直接跑 |
| `src/files/reply-files.ts` | 加纯函数 `isUnsubmitted`（下述）；`lookUp` 留住 `size`、`modifiedAt` 并写入结果；整次查询共用 `replyFilesWaitMs` 的时限，把剩余时间作为 `timeoutMs` 传给每个 `statFile`，到时按「可重试」处理；查完、可重试的失败、抛错三种结局都 `ctx.kick`，后两种都要写 `lookupAfter`（现在抛错时没写，会一直挡着） |
| `src/control/thread.ts` | `blockedBy` 取两者中较早的：附件没送到的 entry；或要送给 Router、`files_checked_at` 为空、还没有 `lookupAfter` 的 `worker.turn_end`。不看时钟：每种结局都会解除等待；Server 重启后由 `recover()` 重新查 |
| `src/composer/batch.ts` | `entryBody` 读这条 entry 里 `unsubmitted` 的行，传给 `workerTurnText` |
| `packages/prompts/src/coordinator/worker.ts` | `workerTurnText` 加上面那两行文字 |
| `src/context.ts`、`src/host.ts` | `replyFilesWaitMs` 及默认值 |

`isUnsubmitted` 的条件，全部满足才算：

1. 扩展名是 `.md`、`.markdown`、`.html`、`.htm`、`.pdf`、`.docx`，不分大小写。
2. `modifiedAt` 晚于这条会话上一条 `worker.turn_end` 的 `at`；第一个回合用这条会话的 `started_at`。
3. 这个 Coordinator 里没有早于本条 entry 的 Artifact 满足「文件名和大小都相同」。同路径、同大小已包含在内。

第 2 条的两个时间要确认是同一台设备的时钟。如果 `at` 是 Server 的时间，子设备上会有偏差，留 2 秒余量。

文档同一次提交里改：`kb/docs/agent-messages.md`（Worker 回合结束那一行）、`kb/docs/coordinator/foundation/08-thread.md`（第 55 行和「回复里提到的文件」一节）、`kb/docs/glossary.md`（「回复里提到的文件」）、`packages/coordinator/AGENTS.md`。

### 实施步骤

做成一个 Task，验证写在同一个 Task 里。等 T36 合入后再开工：两边都改 `packages/prompts/src/coordinator/worker.ts` 和 `packages/coordinator/test/messages/` 的快照。T24（recap）也可能改 prompts 和加迁移，后合的一方变基并重新生成迁移。

- [ ] 先写测试：`isUnsubmitted` 的各种情况、batch 里的文字、等待与解除
- [ ] 加列和迁移，`lookUp` 写入结果
- [ ] `pendingForRouter` 等查询，三种结局都解除
- [ ] 文字和快照
- [ ] 文档
- [ ] 真实走查一次

### 测试与验证

- **`packages/coordinator/test/artifacts.test.ts`**（已有假设备文件）：
  - 新写没交，进提醒；交了，不进；交后又改，进并带旧编号。
  - 换了路径、同名同大小，不进；没改过的文档、源码、图片，不进。
  - 假设备扣住 `stat` 时 Router 收不到这一批；放开后收到，且带结果。
  - `stat` 报离线、超时、抛错时，Router 都收到回复，不带结果。
  - 扣住期间用户又发了话：放开后两条按原顺序在同一批里。
  - 查询中重启：`recover()` 之后照常送出，只送一次。
- **`batching.property.test.ts`**：加上查询结局的随机顺序（固定种子）。任何顺序下，每条 entry 恰好送一次、顺序不变，不会一直等。
- **快照**：`packages/coordinator/test/messages/` 加有提醒的样例；没有提醒的快照不能变。
- **迁移**：按 `apps/server/AGENTS.md` 在库的拷贝上演练，行数不变。
- **收尾**：根目录 `pnpm test --changed` 和 `pnpm typecheck`，按打印的核对项核对。
- **真实走查**：`pnpm stack`，Router 和 Worker 都用 Sonnet。让 Worker 写一份规划、只回路径，确认 Router 那一批带着检查结果、它让 Worker 补交、左栏出现 Artifact。再让 Worker 只改一处 `AGENTS.md`，看 Router 会不会误让它提交。
- **发布后**：过两三天在 live 上只读统计带提醒的回合比例，和上面的 18% 对照，并看 Router 有没有照做。
