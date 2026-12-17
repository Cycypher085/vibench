---
created: 2026-11-11
tags:
  - plan-review
  - reporter
  - sessions
  - issue-items
---

# plan 成为 Issue 的数据：哪种会话都能交新版本，只有新版本让旧版作废，可以整份删除

来源：#55（#41 的讨论会话改了 plan，却没有交成第二版）。

## PRD

### 背景

plan 是 Issue 上的一样东西（一个 Issue 一份，分 V1、V2……），但现在它的去留跟着会话走，用起来有三处不顺：

1. **只有「规划」会话能交 plan。** 没开 plan mode 时，plan 由 Reporter 在回合结束后交上，但只认用途是「规划」的会话。
   - #41：在规划会话交出 V1 之后，用空白模板开了一条讨论会话，讨论完让它改 plan 文件。文件改了，Reporter 只能把它交成产物，Issue 上多出一个同名产物，plan 还是 V1。
   - #53：会话类型是「默认」，写出了第一份 plan，也只能交成产物。要执行时只能另开一条会话，让它照着文件做。
   - 这条 #55 的会话也是「默认」，它写的这份 plan 同样会变成产物。
2. **plan 会被和它无关的操作作废。** 新建会话会先停掉原来的会话，停的时候那条会话交的、还在等审阅的 plan 一起作废。#41 的 V1 就是在开讨论会话的那一刻变成「已作废」的，之后这个 Issue 没有一版能执行。给规划会话再发一条消息、结束 Issue，也会作废还在等的 plan。删除会话会把它交的 plan 版本一起删掉。
3. **没办法从头做 plan。** 一份 plan 走偏了，只能在后面不断加版本。

### 目标

plan 是 Issue 的数据，不随会话变化：
- 哪种会话写好或改好了 plan，都能交成下一版；
- 一版 plan 一直等你审阅，直到你发回或执行它，或者有了更新的一版；
- 想从头做时，可以把整份 plan 删掉。

### 功能与交互

#### 1. 哪些会话能交 plan

- **能交**：所有没开 plan mode 的初始会话（规划、设计、默认），和所有手动新建的会话（空白、返工、规划、设计、自建模板）。
- **不交**：执行、Code Review、验收、合并会话。
- **开着 plan mode 的会话**：照旧由 Agent 自己在 plan mode 里交。
- **什么时候交**：这一回合写好或改好了一份 Markdown plan，没有改项目代码，并且停下来请你审阅，Reporter 就把它交成下一版。由 Reporter 判断，判断标准和现在的规划会话一样：只讨论、只提问、plan 没写完、改了项目代码，都不交。
- **不要求是原来那个文件**：讨论会话改原文件可以，默认会话第一次写 plan 也可以。
- **交上之后**：
  - 是第 N+1 版，Issue 上出现「plan 等你审阅」，有推送；
  - 卡片写「由 Reporter 从 <文件路径> 交上」；
  - 能批注、发回（发给交它的那条会话），也能执行；
  - 不自动开 Code Review 和验收。
- **设计会话**：设计稿照旧交成产物；如果这一回合也写了 plan 请你审阅，plan 另外交成一版。

#### 2. 一版 plan 什么时候不再等你审阅

只有两种情况：

- 你发回了它、执行了它；
- 交上了更新的一版，这时旧版变成「已作废」。这是「已作废」以后唯一的来由。

下面这些都**不再**影响 plan，版本照旧等你审阅：
- 新建会话；
- 合并；
- 停止或打断会话（包括 plan mode 里交的 plan）；
- 给交 plan 的会话接着发消息；
- Dispatcher 重启；
- 删除会话；
- Issue 结束。Issue 重新打开后，可以接着审阅和执行。

**会话上的「在等你」**：一条会话交了 plan 之后又开始了新的回合，这条会话就不再显示在等你审阅 plan。plan 本身仍是「等你审阅」，在 plan 的入口处照常能看到、能执行。

**已经作废的历史版本不恢复**：#41 的 V1 仍是「已作废」，要执行就交一版新的。

#### 3. 交 plan 的会话被删除之后

- 那一版留着，版本号不再被复用。
- **能执行**：新的执行会话接在当前主会话后面，在主会话的目录里运行。
- **不能发回**：发回是把批注发给交 plan 的那条会话，它已经不在了。点发回时提示「交这一版的会话已删除，不能发回；可以执行这一版，或者新开会话修订 plan」。
- **会话全删光**：Issue 回到草稿，plan 留着，可以看，也可以删除。草稿状态不能执行，要先启动 Issue。

#### 4. 删除 plan

- **入口**：审阅页的工具栏，「删除 plan」。
- **确认弹层**：「删除这个 Issue 的全部 N 版 plan，连同批注，不能恢复。之后交上的 plan 从第 1 版开始。」
- **删除之后**：
  - 审阅页回到 Issue 页，Issue 上不再有 plan；
  - 会话记录里这几张 plan 卡片不再显示；
  - 动态里交 plan、执行 plan 的几条删掉，另记一条「删除了 plan（共 N 版）」；
  - 如果 Issue 的关注是「plan 等你审阅」，一并清除；
  - 执行过的会话照常保留，它们的首条消息里仍有当时的 plan 原文。
- **不能删的时候**，弹层里写明原因：
  - 正在发回或执行其中一版；
  - 有一条会话正在 plan mode 里等着某一版的回复，要先打断它。
- 之后开规划会话（或任何能交 plan 的会话）交上的 plan，就是新的第 1 版。

#### 5. Agent 知道该改哪个文件

- 已经有 plan 的 Issue 上开一条能交 plan 的会话，系统说明多一句：最新 plan 在哪个文件、是第几版，要修订就改这个文件，回合结束后会交成下一版。
- 这个文件不在这条会话的工作目录里时（比如改成 worktree 之后），不写这句。
- 作用是：Agent 会在原文件上改，也能对你说清楚改完会怎样，不会再像 #41 那样回答「不确定 Reporter 会不会交成新的一版」。

#### 6. 设计会话之后，空白会话按其中一个方案实现（只核对，不改）

现在已经能做到，这次只在走查里核对一遍：
1. 新会话的系统说明列出了之前的会话，以及命令行的读命令。
2. Agent 用命令行列出产物。命令行把每个文件送到这条会话所在的设备上，再给出本地路径，子设备上也一样。
3. Agent 读设计会话的回复，知道哪个文件是哪个方案。
4. Agent 直接读那个文件。设计会话写在工作目录 `tmp/` 下的原文件也还在。

### 不做的事

- 执行会话改了 plan 文件，不出新的一版。执行中途发现 plan 要改，回到规划会话或新开会话去改。
- 产物、验收和 Code Review 记录在删除会话时照旧一起删除，不随这次改动。只有 plan 不跟着会话走。
- 草稿 Issue 不能直接执行 plan。
- 只能整份删除 plan，不能单独删一版。
- 已经作废的历史版本不恢复。
- 设计稿的读取不改代码。

### 验收标准

- [x] 「默认」初始会话写好 plan 并请你审阅后，Issue 上出现 V1，状态「等你审阅」，可以批注、发回、执行。
- [x] 用空白模板新建一条会话时，原来的那一版仍是「等你审阅」，还能执行。
- [x] 在这条空白会话里讨论之后改了 plan 文件，回合结束后交成 V2；V1 变成「已作废」，Issue 上没有多出同名产物。
- [x] 给交 plan 的会话接着发一条普通消息，那一版仍是「等你审阅」；这条会话在新回合里不显示在等你。
- [x] 设计会话这一回合同时写了设计稿和 plan 时，设计稿是产物，plan 是新的一版。
- [x] 执行、Code Review、验收、合并会话改了 plan 文件，不出新版本。
- [x] 只讨论、只提问、没写完 plan 的回合，不出新版本。
- [x] 结束 Issue 再重新打开，等你审阅的那一版仍能执行。
- [x] 删除交 plan 的会话后，那一版还在，能执行，发回时提示会话已删除。
- [x] 删光会话回到草稿后，plan 还在，能删除，执行时提示先启动。
- [x] 「删除 plan」删掉全部版本，之后交上的 plan 是新的 V1；有会话在 plan mode 里等着回复时，不让删并说明原因。
- [x] 已有 plan 的 Issue 上开空白会话，系统说明写明最新 plan 的文件和版本号。
- [x] 设计会话之后开空白会话，让它按其中一个方案实现，它能找到并读到那个方案的文件。

## Tech Design

### 现状

**谁能交 plan**
- Reporter 交 plan 的入口在 `apps/server/src/domain/reports.ts`：
  - 第 91 行只认 `purpose === 'planning' && !planMode`，否则返回 422「--plan 只用于不开 plan mode 的规划会话」；
  - `applyPlan` 在会话时间线上插一条 `native: false, via: 'reporter'` 的请求，`insertVersionedItem` 再给它建一版。
- 回报结论由 `domain/report-decision.ts` 的 `decide()` 决定：只有 `context.planning` 时，交了 plan 才是 `attention: 'plan'`。
- Reporter 看到的命令说明由 `domain/prompts.ts` 的 `reportHint()` 和 `domain/agent-access.ts` 的 `reportUsage()` 拼出：只有 `'planning'` 才列出 `[--plan <path>]`，`'design'` 只说把页面交成产物。
- 命令行的帮助在 `apps/cli/src/args.ts` 第 80 行写着「--plan is only for a planning session without plan mode.」。命令行自己不拦，拦的是 Server。

**版本的状态从请求算出来**
- `domain/views.ts` 的 `versionState(decision, requestState)`：先看有没有决定（revise / execute），没有就跟着请求的状态（pending / cancelled / 其他算 closed）。
- 请求由 `domain/issue-items.ts` 的 `requestOfVersion` 按 `version.sessionId + requestId` 在 `session_items` 里找。`domain/sessions/requests.ts` 的 `requirePendingVersion` 用它判断能不能发回、执行。

**会把 plan 请求改成 cancelled 的地方**
- `domain/sessions/agent-plans.ts` 的 `applyAgentPlans`：会话开始新回合（`turnActive === true`）或 `session.ended`（原因不是 lost / shutdown / halted）时，非原生 plan 的待审阅请求作废。
- `agents/claude/view.ts`、`agents/codex/view.ts`：`session.request_cancelled` 原因是 shutdown（Claude 还有 halted）时进 `detachedRequests`，其他原因进 `cancelledRequests`。`domain/sessions/ingest.ts` 第 271 行起执行作废。第 104–110 行已经有一个先例：提问在某种情况下从作废改成 detached。
- `domain/sessions/lifecycle.ts`：
  - `finishSessionStop`：Dispatcher 说会话已经不在时，所有待处理请求作废；
  - `stopIssueSessions`：Issue 结束时，所有会话的待处理请求作废。
- `domain/sessions/service.ts` 的 `deliverAnswer`：Dispatcher 回 `request_not_found` 时作废。

**删除会话会删 plan 版本**
- `domain/sessions/removal.ts` 的 `removalScope` 收集 `issueItemVersions.sessionId` 属于被删会话的版本（plan 和产物都算），item 的版本全被删时连 item 一起删，相关的 `plan_version` / `plan_executed` 动态也删。
- 被删的是执行会话时，`reopenExecution` 把执行过的那一版恢复成待审阅、请求标 detached；它要求版本有 `sessionId` 和 `requestId`。

**执行和发回都依赖交 plan 的会话**
- 执行：`service.ts` 的 `executeSelected`。
  - 按请求是否 detached 选 `requireReachable` 或 `requireAlive`，取到交 plan 的会话；
  - 放置（设备、目录）从这条会话来；
  - `requireMainIdle` 检查主会话没在工作；
  - `carryOut` 先 `markExecuted(tx, planning.id, requestId)`，再停掉交 plan 的会话，然后 `launch.ts` 的 `prepareExecution(tx, planning.id, …)`。新会话的 `previousSessionId` 指向交 plan 的会话，执行提示词里带这条会话的记录路径。
- 发回：`reviseSelected` 用 `requireReachable(sessionId)` 找交 plan 的会话。各 Agent 适配器的 `revisePlan` 决定送法：非原生和 detached 的 plan 作为消息送（进程不在就带着恢复送过去），原生 plan 用 deny 回答。
- `addPlanVersion`（`domain/issue-items.ts:191`）只追加新的一版，不处理更早还在等的版本。同一条会话里，旧版靠上面「新回合作废」那条规则清掉。

**会话「在等你」**
- `domain/waiting.ts` 的 `waitingForSessions`：
  - 没 detached 的待处理请求，只在会话 running / starting 时算在等；
  - detached 的不看会话状态，一直算在等；
  - detached 提问回答过之后，靠 `continuation-evidence.ts` 判断已经接着说下去，就不再算。

**系统说明**
- `domain/session-note.ts` 的 `sessionNoteValues` 拼出之前的会话和 `cliUsage`。
- `followUpUsage` 只给 plan mode 会话加「Vibench 会保存 plan」那句（`agent-access.ts` 的 `cliUsage`）。
- `NoteSubject` 有 `source`、`planMode`、`deviceId`、`cli`，没有 `cwd`。

**Web**
- `apps/web/src/lib/plan-review.ts`：
  - `planView(version)` 按版本状态决定审阅页能做什么；
  - 时间线上的 plan 卡片（`planCard`，`features/timeline/PlanCard.tsx`、`features/workbench/RequestMarker.tsx`）显示的也是版本状态；
  - 请求没指向版本时不出卡片。
- `features/plan-review/PlanReview.tsx` 用 `version.sessionId` 判断 Claude 是否被暂停（`useSessionClaudeBlocked`），也用它做发回的 mutation key。`packages/http/src/items.ts` 里 `sessionId: string | null` 本来就允许为空。
- 删除确认的写法可以参照 `features/workbench/use-session-removal.tsx`。动态的措辞在 `lib/activities.ts`。
- 推送里没有「item 被删」的事件（`packages/http/src/stream.ts`）。

**设计稿的读取**（这次不改）
- 读产物的接口是 `apps/server/src/http/agent.ts` 的 `/artifacts`。它经 `deliverFile` 先把文件送到会话所在的设备，再返回本地路径。
- 普通会话以 `bypassPermissions` 运行（`apps/dispatcher/src/agents/claude/sdk-driver.ts`），能直接读这个路径。
- 设计提示词让会话把文件写在工作目录的 `tmp/` 下（`prompts.ts` 的 `DESIGN_PROMPT_DEFAULT`）。

### 方案

整体做法有三处：
- 版本的状态存到版本自己身上，不再从请求算。
- 「作废」只在交上新版本时发生。会话生命周期里原来会作废 plan 请求的地方，改成不动它；原生 plan 在进程没了时标 detached，沿用 Dispatcher 重启后的做法。
- 执行和发回不再要求交 plan 的会话还在：执行退到主会话，发回在会话被删后明确拒绝。

Reporter 交 plan 的资格从「用途是规划」改成「初始会话或手动新建会话、没开 plan mode」。另外加整份删除 plan 的接口和 Web 入口。

关键决策：

1. **状态存在版本上，新增 `endedAs`。**
   - 删除会话必须删掉 `session_items`（外键指向 `sessions`），所以版本状态不能再靠请求那一行算。
   - 备选是「plan 请求那一行不随会话删除」，被否决：外键不允许。
   - `decision` 已经在版本上，只缺「没做决定就结束」这一种。所以加一列 `ended_as`（`'cancelled' | 'closed' | null`），不把整个状态冗余存一份。
2. **作废只有一处：`addPlanVersion`。**
   - 交上新的一版时，同一 item 里更早的、还在等的版本写 `ended_as = 'cancelled'`。它们的请求如果还在、还在等，一并改成 `cancelled`，会话就不再显示在等你。
   - 例外：原生请求、没 detached、会话还活着（Claude 的进程真的在等 `ExitPlanMode` 的回复）时，请求不动，只作废版本，避免会话卡在一个没人能回答的等待里却不知道。这种情况只在另一条会话交了新版、而旧会话还在 plan mode 里等着时出现，很少见，写在「风险与待定」。
3. **生命周期不再作废 plan 请求。**
   - 非原生 plan 请求（Reporter 交的、Codex plan mode 合成的）本来就没有进程在等，生命周期里一律不动它。
   - 原生 plan 请求在进程没了时标 detached，不作废。发回时适配器已经按 detached 改成发消息。
   - 不另造新状态。
4. **「在等你」只算还没往下走的 plan。**
   - plan 请求之后，同一条会话里如果又有了用户消息（开始了新回合），这条会话就不再因为这个请求显示在等你，判断方式照 detached 提问的 `questionWasContinued`；
   - 进程真的在等的原生请求照旧算；
   - 结束了的旧会话，没往下走的 detached plan 仍算在等：它确实还在等你审阅，删除会话后新主会话重算关注（`removal.ts` 第 229 行）也靠它。
5. **执行时，交 plan 的会话不在了就退到主会话。**
   - 放置、`previousSessionId` 和执行提示词的记录路径，用「交 plan 的会话，不在就用主会话」。
   - 草稿 Issue 没有主会话，拒绝执行。
   - 交 plan 的会话还在时，照旧要求它够得着（`requireReachable`），不再要求活着：执行反正会停掉它。
6. **发回要求交 plan 的会话还在。** `version.sessionId` 为空时返回 409 `plan_source_removed`。备选是自动开一条新的规划会话来接批注，被否决：会话由用户开，Server 不替用户决定配置。
7. **删除会话时，plan 版本留下。**
   - `removalScope` 只收产物版本，plan 版本不收；
   - 被删会话交的 plan 版本，`session_id`、`request_id` 置空；
   - 这些版本的 `plan_version` 动态仍按「属于被删会话」删掉，和其他会话动态一致，版本本身留着。
8. **删除 plan 是对 item 的操作。**
   - 接口 `DELETE /api/issues/:issueId/items/:itemId`，只接受 plan，产物和附件返回 422。以后要删产物也用这个地址。
   - 时间线上指向这些版本的请求，`issue_item_version_id` 置空，Web 就不再出卡片；还在等的改成 `cancelled`，会话不再显示在等你。
9. **Reporter 资格看会话来源，不看用途。**
   - 能交 plan 的条件：`role === 'coding' && ['start', 'manual'].includes(source) && !planMode`，写成一个函数，`reports.ts`、`reportHint`、系统说明共用。
   - 交 `--plan` 时 `development` 必须是 none（或不给），否则 422，让 Reporter 改了再交。
   - 不要求路径等于原 plan 文件：#53 和本 Issue 都是第一次写 plan，没有原文件可比。
10. **API_VERSION 34 → 35**：
   - 新接口；
   - 新错误码 `plan_source_removed`、`plan_busy`；
   - 新动态 `plan_deleted`；
   - 新推送 `issue.item.deleted`；
   - 版本状态的含义变了。

   协议（Server ↔ Dispatcher）不变。命令行帮助文字变了，升 CLI 版本。

### 数据变动

- **`issue_item_versions.ended_as`**：`text`，取值 `'cancelled' | 'closed'`，可空，写在 `apps/server/src/db/schema.ts`，枚举常量放在 `PLAN_DECISIONS` 旁边。
  - 迁移回填：plan 类型、`decision` 为空的版本，按它的请求（`session_items` 里 `request_id` 相同、`issue_item_version_id` 指向它的那一行）的 `json_extract(data, '$.state')` 来定：`cancelled` → `'cancelled'`，`answered` → `'closed'`，`pending` 保持空。
  - 找不到请求的 plan 版本，按现在的规则就是 closed，回填 `'closed'`。
  - 产物和附件的版本不回填，`versionState` 对非 plan 类型直接返回 closed。
- **`ACTIVITY_KINDS` 加 `plan_deleted`**：数据 `{ itemId, versions: number }`，类型写在 `packages/http/src/activities.ts`。
- **推送加 `{ type: 'issue.item.deleted'; issueId; itemId }`**：写在 `packages/http/src/stream.ts`。
- **`issue_item_versions.session_id`、`request_id`**：语义改成「交上这一版的会话，删了就为空」，列不变。
- 写迁移前读 `apps/server/AGENTS.md`「迁移」：先对拷贝生成，回填的每种情况在 `test/migration.test.ts` 写测试，对 `data/dev.sqlite` 的拷贝演练。

### 逻辑变动

**Server：版本状态**
- `domain/views.ts`：`versionState(decision, endedAs, type)`，顺序是 revise → revised，execute → executed，`endedAs` → 同名，plan → pending，其他 → closed。`toIssueItemVersionView` 不再收 `requestState`，所有调用跟着改。
- `domain/sessions/requests.ts`：
  - `requirePendingVersion` 只看版本，请求可以不存在；
  - `markExecuted`、`restorePending` 改成以版本为主：写版本的 `decision / decidedAt / executionSessionId`，请求还在时再同步它的状态；
  - `setRequestState` 的 `changes.version` 继续可用。
- `domain/sessions/ingest.ts` 的 `recordUnseenAnswer`：plan 请求改成 answered 时，同时给版本写 `ended_as = 'closed'`。`requestVersionChanged` 照旧推送。

**Server：作废与生命周期**
- `domain/issue-items.ts` 的 `addPlanVersion`：
  - 插入新版本后，把同一 item 里 `decision` 为空、`ended_as` 为空、版本号更小的写成 `'cancelled'`；
  - 它们的请求还在、还是 pending，并且不是「原生、没 detached、会话活着」，就改成 cancelled；
  - 返回需要推送的事件，`insertVersionedItem` 带出去。
- `domain/sessions/agent-plans.ts`：删掉 `applyAgentPlans` 前半段作废非原生 plan 的循环。合成 Codex plan 的后半段不动。
- `domain/sessions/ingest.ts`：在 `deriveView` 之后（第 104 行那个先例旁边），把 `cancelledRequests` 里 plan 类请求的 id 移到 `detachedRequests`。
- `domain/sessions/lifecycle.ts`：
  - `finishSessionStop`、`stopIssueSessions` 遇到 plan 请求不作废：原生的标 detached，非原生的不动；
  - 其他请求照旧作废；
  - Issue 结束时，attention 照旧清除。
- `domain/sessions/service.ts` 的 `deliverAnswer`：`request_not_found` 时，plan 请求标 detached，其他照旧作废。
- `domain/waiting.ts`：plan 请求在同一会话里之后有 `user_message` 时不算在等。原生、没 detached、会话活着的除外，那时回合还没结束，后面不会有用户消息。用 `continuation-evidence.ts` 现有的查询方式，不要一行行读整条时间线。

**Server：执行与发回**
- `service.ts` 的 `executeSelected`：
  - `const source = version.sessionId ? this.requireReachable(version.sessionId, false) : null`；
  - `const main = findSessionOfIssue(...)`，`source` 和 `main` 都没有时，返回 409 `issue_not_startable`「Issue 还没启动，先启动再执行 plan」；
  - 放置和 `checkBusy` 里原来用 `planning` 的地方改用 `source ?? main`；
  - `requireMainIdle` 改成接 Issue 和 `source`。
- `carryOut`：只在 `source` 存在且活着时 `stopProcess`；`markExecuted` / `restorePending` 用新的以版本为主的写法；`prepareExecution` 改成接 `previousId` 和 `transcriptSource`。
- `domain/sessions/launch.ts` 的 `prepareExecution`：`prepareAppend` 的前一条会话用 `source ?? main`，`executePrompt` 的记录路径只在 `source` 存在且同设备时给。
- `reviseSelected`：`version.sessionId` 为空时返回 409 `plan_source_removed`，message 是「交这一版的会话已删除，不能发回；可以执行这一版，或者新开会话修订 plan」，错误码加进 `apps/server/src/errors.ts` 的约定和 `server-api.md` 的错误表。

**Server：删除会话**
- `domain/sessions/removal.ts`：
  - `removalScope` 的 `versions` 只取非 plan 类型；
  - 另取被删会话交的 plan 版本（`planVersions`），`removeSessions` 里把它们的 `session_id`、`request_id` 置空，要在删 `session_items` 之前做；
  - `reopenExecution` 对没有请求的版本只恢复版本；
  - 删除后重算关注（第 229 行）不变。

**Server：删除 plan**
- 新文件 `domain/plan-removal.ts`（或放进 `issue-items.ts`），`removePlan(issueId, itemId)`：
  1. 检查：
     - Issue 存在；
     - item 属于它，并且是 plan，否则 422 `invalid_request`「只能删除 plan」；
     - 没有任何一版正在发回或执行（`inFlight` 的 `{ kind: 'version' }`），否则 409 `plan_busy`；
     - 没有原生、没 detached、会话活着的 pending 请求指向这些版本，否则 409 `plan_busy`「有会话还在等这一版 plan 的回复，先打断它」。
  2. 同一事务里：
     - 指向这些版本的请求，`issue_item_version_id` 置空，还在等的改成 cancelled；
     - 删掉这些版本的 `plan_version` / `plan_executed` 动态；
     - 关注是 plan 时清除；
     - 删版本，删 item；
     - 记 `plan_deleted` 动态。
  3. 推送：`issue.item.deleted`、被改的 `session.item.updated`、`issue.updated`、新动态。被删动态怎么让 Web 知道，照 `session.deleted` 现有的处理：先查 Web 收到它之后怎么刷新动态，同样处理。
- `http/app.ts`：`app.delete('/api/issues/:issueId/items/:itemId', …)`，走 `withIssueCommand`，返回 `{ issue }`。`http/api-contract.ts` 跟着加。

**Server：Reporter**
- 新函数 `canSubmitPlan(session)`，放在 `domain/report-decision.ts` 或 `reports.ts`，三处共用。
- `reports.ts` 第 91 行：
  - 不满足 `canSubmitPlan` 时返回 422「--plan 只用于没开 plan mode 的初始会话和新建会话」；
  - `input.development` 是 done / unfinished 时返回 422「交 plan 的回合 development 应为 none」。
- `report-decision.ts` 的 `decide()`：
  - 验收结论之后，先判断 `if (report.plan) return { attention: 'plan' }`；
  - 原来的 `context.planning` 分支只剩没交 plan 时的 `turn_end`；
  - `DecisionReport.plan` 的含义不变。
- `prompts.ts` 的 `reportHint()`：返回 `{ plan: boolean; purpose: 'planning' | 'design' | null }` 之类的结构，或者加一个取值，写法自定。`agent-access.ts` 的 `reportUsage()`：
  - 能交 plan 的会话都列出 `[--plan <path>]`；
  - 规划会话的说明照旧；
  - 设计会话的说明后面加一句：`If this turn also wrote or revised a plan for the user to review, submit that Markdown file with --plan <path>.`；
  - 其他能交的会话加：`If this turn wrote or revised a plan for this issue (a Markdown file; the latest plan is listed above) and ended with it ready for the user to review, without changing project code or configuration, submit it with --plan <path> instead of --artifact; development is none. Discussion, questions or an unfinished plan: no --plan.`
  - 措辞照 `kb/docs/agent-messages.md` 的规则，改之前先读它。

**Server：系统说明**
- `session-note.ts`：
  - `NoteSubject` 加 `cwd`，调用处（`launch.ts` 的启动、新建会话）都传；
  - `followUpUsage` 改成也能带「最新 plan」：会话满足 `canSubmitPlan`、Issue 有 plan、最新一版有 `filePath`、这个路径在 `cwd` 里面时，`cliUsage` 末尾加一行：`This issue's latest plan is <path> (version N). To revise it, edit that file; when your turn ends with it ready for review, Vibench submits it as the next version.`
  - plan mode 会话那一句不变。

**CLI**
- `apps/cli/src/args.ts` 第 80 行改成 `--plan is for an initial or new session without plan mode, not for execution, Code Review, acceptance or merge.`
- `package.json` 版本 0.12.0 → 0.13.0，`pnpm --filter @vibench/cli build`（见 `apps/cli/AGENTS.md`「版本号」）。

**Web**
- `packages/http`：`ActivityKind` 加 `plan_deleted` 及其数据；`stream.ts` 加 `issue.item.deleted`；`IssueItemVersionView` 字段不变。
- `packages/connection`：`API_VERSION` 35。
- `lib/api/client.ts`：加 `deletePlan(issueId, itemId)`。
- 数据层：
  - 收到 `issue.item.deleted` 时，从 Issue 的 items 缓存里去掉这个 item，再照 `session.deleted` 的做法刷新动态；
  - 审阅页正开着这个 item 时，回到 Issue 页（见 `kb/docs/web/data.md`）。
- `features/plan-review/ReviewToolbar.tsx`：工具栏加「删除 plan」，确认弹层照 `use-session-removal.tsx` 的写法，正文写版本数；409 时在弹层里显示 Server 的 message。
- `PlanReview.tsx`：`version.sessionId` 为空时，发送按钮禁用，旁边写「交这一版的会话已删除，不能发回」，执行照常；`useSessionClaudeBlocked(null)` 和 mutation key 要能接 null。
- `lib/activities.ts`：`plan_deleted` 的措辞是「删除了 plan（共 N 版）」。
- `storybook/fake-server` 的 plan 部分支持删除。按 `kb/docs/storybook.md`，在「Plan 审阅」核心页面的故事里加「来源会话已删除」和「删除 plan」两个状态，截图看一眼。

**文档**（同一个提交里改）
- `kb/docs/glossary.md`：
  - item 表里 plan 一行（谁能交）；
  - 版本状态表（状态存在版本上，「已作废」只来自新版本，旧数据保留原值）；
  - 「删除会话」一行（plan 版本保留）；
  - 动态列表加 `plan_deleted`。
- `kb/docs/server-api.md`：
  - Reporter 提交 plan 一节（第 1757、1759 行附近）、`--plan` 校验（第 2152 行附近）、reportUsage（第 2019 行附近）；
  - 「Dispatcher 重启之后」里「回合被打断、进程自己结束、用户停止会话造成的作废照旧是 cancelled」那句；
  - 删除会话（第 667 行附近）；
  - 执行 plan、发回的新规则和错误码；
  - 删除 plan 的接口和推送。
- `kb/docs/agent-messages.md`：reportUsage 的两段新说明和系统说明的新一行。
- `kb/docs/web/workbench.md`：审阅页的删除入口、来源会话已删除时的显示。
- `kb/known-issues.md` 第 11 行：删除会话后 plan 版本号复用那半句删掉（产物和提交序号的复用仍在）。
- `kb/docs/acceptance-steps.md`：
  - 15B 第 ⑤ 步「新回合开始后旧版已作废」改成「旧版仍等你审阅，交上新版后作废」；
  - 加下面「走查」一节作为新步骤。

### 实施步骤

- [x] 1. 行为测试先写（Server），见「测试与验证」，跑到失败为止。
- [x] 2. 迁移：`ended_as` 加回填，迁移测试，演练。
- [x] 3. 版本状态改为以版本为主：`versionState`、`requirePendingVersion`、`markExecuted` / `restorePending`、`recordUnseenAnswer`。
- [x] 4. 作废只在 `addPlanVersion`；去掉生命周期里的四处作废（agent-plans、ingest 的 cancelled → detached、lifecycle 两处、deliverAnswer）；`waiting.ts` 的新规则。
- [x] 5. 执行和发回不依赖交 plan 的会话；删除会话保留 plan 版本。
- [x] 6. Reporter 资格、`decide()`、reportUsage 说明、系统说明的新一行。
- [x] 7. 删除 plan 的接口、动态、推送；`packages/http`、`packages/connection` 的契约改动（`API_VERSION` 35，`pnpm api:contract --record --base HEAD`）。
- [x] 8. CLI 帮助文字和版本号，编译。
- [x] 9. Web：删除入口、来源会话已删除的显示、动态措辞、推送处理、故事。
- [x] 10. 文档。
- [x] 11. 收尾：根目录 `pnpm test`、`pnpm typecheck`；改了核心页面，加跑 `pnpm test:stories`。
  - 2026-11-11：`pnpm typecheck`、`pnpm test:stories` 通过；`pnpm test` 只有两个这次没改的文件失败（Dispatcher `claude-runtime.test.ts` 的 `CLAUDE_CODE_DISABLE_ARTIFACT` 环境变量、Server `device-checks.test.ts` 子设备就绪），日志 `tmp/test-runs/unit-20261111-223943.log`。
- [x] 12. 对着真实 claude 走查（改了 Server 的会话逻辑）。
  - 2026-11-11：`pnpm stack` 上第 15、15B、16 步回归通过（15B ⑤ 按新规则：发新消息旧版仍等你审阅，只有新版让它作废）；新走查「plan 跟着 Issue 走」①②③④⑥ 通过，⑥ 里空白会话自己跑了 `vibench artifacts` 再读方案 B 的文件。报告 `tmp/2026-11-11-plan-as-issue-data-acceptance/report.md`。
  - 走查发现三处，已修：⑤ 在关注已经不是 plan 时删除 plan 返回 500（`removePlan` 给 update 传了空对象）；手机上一版在等审阅却没有执行入口（交它的会话又跑了一回合或被删了），审阅页补上「执行 Plan」；`check-transcripts` 按 `previousSessionId` 重建执行的第一条消息、Reporter 交上的 plan 的发回按工具结果去找，两处误报。⑤ 在另一个关注是 plan 的 Issue 上重做通过；修复后的 500 和手机入口由单元测试和故事守着，没有再上 stack 重走。

提交：`packages/http`、`packages/connection` 的契约改动单独提交，说明里写原因；Server（含迁移）、CLI、Web 各自提交，文档跟着对应的代码。

### 测试与验证

**Server 行为测试**：在 `apps/server/test/` 已有的文件里加，或者新建 `plan-as-issue-data.test.ts`。
- Reporter 资格（`reports.test.ts`、`reporter-plan-flow.test.ts`）：
  - 默认初始会话、空白新建会话、返工模板、设计会话交 `--plan`，都出一版、`attention: 'plan'`，不自动开 Code Review 和验收；
  - 执行、review、acceptance、merge 会话交 `--plan` 返回 422；
  - plan mode 会话交 `--plan` 返回 422；
  - `--plan` 配 `--development done` 返回 422；
  - 设计会话同时交 `--artifact` 和 `--plan`，两样都生效；
  - reportUsage 在这几种会话里各自的文字（和 `prompts.ts` 的默认值对字面量）。
- 作废只在新版本：
  - 新建会话停掉交 plan 的会话后，那一版仍是 pending，能执行，执行会话的 `previousSessionId` 是交 plan 的会话；
  - 合并、`session.ended` 的 stopped / exited / failed、Dispatcher 说会话不在，那一版都仍是 pending；
  - 原生 plan 被打断后请求是 detached、版本 pending，发回作为消息送达；
  - 给交 plan 的会话发新消息后版本仍 pending，会话的 `waitingForUser` 不是 plan；之后这条会话交上新版，旧版 cancelled；
  - 另一条会话交上新版时，旧版 cancelled，旧请求 cancelled；旧会话活着、原生请求在等时，请求不动、版本 cancelled；
  - Issue 结束后版本仍是 pending，重新打开后能执行。
- 删除会话：
  - 删掉交 plan 的会话后版本还在，`sessionId` 为空，能执行（执行会话接在主会话后面、用主会话的目录），发回返回 `plan_source_removed`；
  - 删光会话后 plan 还在，执行返回 `issue_not_startable`；
  - 产物版本照旧随会话删除；
  - 删除执行会话后那一版恢复 pending（原有的测试仍通过）。
- 删除 plan：
  - 删掉全部版本和 item，请求的 `issueItemVersionId` 为空，还在等的请求改成 cancelled，plan 的动态删掉，记 `plan_deleted`，关注清除；
  - 之后交上的 plan 是 V1；
  - 删产物返回 422；
  - 发回或执行进行中、原生请求在等时返回 409 `plan_busy`。
- 系统说明：已有 plan 且文件在 `cwd` 里时有那一行，没有 plan、文件不在 `cwd`、plan mode 会话都没有（`session-note` 相关测试）。
- 迁移（`migration.test.ts`）：回填的 cancelled、answered、pending 三种情况，以及产物版本不受影响。
- 改的过程中只跑相关文件，例如 `pnpm test test/reports.test.ts`。原有的 `plan-review-requests`、`reporter-plan-flow`、`session-stop`、`restart`、`agent-adapter`、`codex-adapter`、`worktree-merge`、`issue-items`、`session-create`、`main-branch-busy` 里，凡是断言「作废」的用例按新规则改，改之前确认它守的是旧规则，而不是别的东西。

**Web**
- `pnpm test test/<相关逻辑>`：`lib/plan-review.ts` 在 `sessionId` 为空时的视图、`lib/activities.ts` 的 `plan_deleted`、推送处理。
- 故事：「Plan 审阅」核心页面加两个状态，`pnpm test:stories` 跑这几个。截图存到 `tmp/2026-11-11-plan-as-issue-data/`，每张都实际看过。

**对着真实 claude 走查**：`pnpm stack`，只测 Claude；Codex 有就加一遍 15B。准备照 `kb/docs/acceptance-steps.md`「准备」。
1. 回归第 15、15B、16 步。15B 第 ⑤ 步按新规则看：一版在等时发新消息，旧版仍等你审阅，直到交上新版。
2. 新走查「plan 跟着 Issue 走」：
   1. 新建 Issue，初始「默认」，描述让 Agent 写一份简单改动的 plan 存进工作目录、写完请你审阅、不要动代码。看到 V1「由 Reporter 从 … 交上」，等你审阅。
   2. 「新建会话」选空白，名字 discuss，问一个关于 plan 的问题。看到 V1 仍是等你审阅；这一回合 Reporter 不交 plan。
   3. 在 discuss 里说「把讨论结果改进 plan 文件」。看到 V2 等你审阅，V1 已作废，Issue 上没有新产物。系统说明里有最新 plan 那一行（`stack check-transcripts` 看首条之前的系统说明）。
   4. 删除 discuss 会话（它是主会话，按删除会话的规则）。看到 V2 还在，审阅页发回禁用、有提示；执行 V2，执行会话接在剩下的主会话后面。
   5. 审阅页「删除 plan」，确认。看到 Issue 上没有 plan，动态有「删除了 plan（共 2 版）」；再开一条规划会话交上的是 V1。
   6. 设计接实现：新建 Issue，初始「设计」，等设计稿交成产物，然后用空白模板新建会话，写「按设计会话里的第二个方案实现」。用 `pnpm session:inspect` 核对：它运行了 `vibench artifacts`（或 `artifact <name>`），读了第二个方案的文件，实现和那个方案一致。没主动去查时，记下它是怎么找的，写进总结，不放宽结论。
3. 证据放到主仓库的 `tmp/2026-11-11-plan-as-issue-data-acceptance/`，按文档清理环境，用 `mac-dev-cleanup --only browser --min-age 2` 释放浏览器。

### 风险与待定

- **旧会话还在 plan mode 里等着时，另一条会话交了新版。** 这时旧版作废，但旧会话的原生请求不动，会话仍显示在等你，卡片却是「已作废」。用户打断或给它发消息就能解开。要不要在交新版时顺手给它发一个 deny，等真遇到再定。
- **detached 的 plan 让结束了的旧会话显示「在等你」。** 这是有意的，沿用 Dispatcher 重启后的显示。如果实际用起来觉得吵，可以只在主会话上显示。
- **Reporter 的判断。** 默认会话本来就常常先写 plan、问你「要执行吗」。放开之后这类回合会出一版 plan，关注从「回合结束」变成「plan 等你审阅」，这是预期的效果。但 Reporter 可能把普通的说明文档也当成 plan 交上。走查第 2 步专门看这一点。误判多的话，再收紧说明文字。
- **会话说明里的路径**只在会话创建时写一次。之后另一条会话交了新版，这条会话的说明不会更新。说明里写了版本号，Agent 可以用 `vibench plan` 核对。
- **来源会话删掉之后，那一版不进待你处理**（2026-11-11 实现后补记）。关注只跟着会话走，没有会话在等它，所以手机首页和 Issue 的待你处理里都没有它。只能在 Issue 栏 plan 那一行打开审阅页，在那里执行（走查后补了手机审阅页的「执行 Plan」）。审阅页上「由 Reporter 从 … 交上」那一行也没了，因为 `via` 是从请求读的，请求随会话删掉了。用起来觉得找不到，再让 Issue 的关注认「有一版在等、没有会话在等它」。
- **迁移回填**依赖 `session_items` 里请求那一行还在。正常数据都在，例外按 closed 处理。
- 并行的工作：执行前用 `git status` 和 `vibench issues` 确认没有别的 Issue 正在改 `reports.ts`、`removal.ts`、`agent-plans.ts`、`waiting.ts`、`PlanReview.tsx`。#41（自动排队）的 plan 也会改 `service.ts` 的执行路径，两者谁先合，另一方在 `executeSelected` 上重新对一次。
