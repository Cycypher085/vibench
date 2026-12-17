---
created: 2026-10-23
tags:
  - spec
  - sessions
  - workbench
  - prompts
---

# 会话命名、会话条与新建会话（M1）

属于[总 plan](index.md) 的第一期。name、title、主会话、旧会话、新建会话这些概念的定义见总 plan 的「概念」。

## PRD

### 背景

Issue 下的会话现在没有名字。Workbench 会话栏顶部用「1 规划」「2 执行」这样的 Tab 切换，名字由 plan mode 推出来。旧会话只能看，不能问。除了执行 plan 和合并，没有别的办法在 Issue 后面再开一条会话，所以返工、加测试这类事只能在主会话里接着说，上下文越来越长。

### 目标

- 每条会话有名字和一句话说明，在 Issue 栏顶部按顺序排成一条会话条，选中一块就能看到这条会话的概况。
- 会话栏只显示一条会话，顶部有这条会话的全部信息。
- 用户能随时在 Issue 后面新开一条会话，并且能用模板起草第一条消息。
- 旧会话可以接着问话、回答它的提问。
- 每条会话的 Agent 都知道自己属于哪个 Issue、是第几条会话、前面的会话记录在哪里。

### 功能与交互

#### name 和 title

- 内置流程的 name：
  - 启动 Issue 时的第一条会话：选了 plan mode 是 `planning`，没选是 `execution`。
  - 执行 plan：`execution`。
  - 合并：`merge`。
- 已有的会话按现在的显示补上 name：规划会话是 `planning`，执行会话是 `execution`，合并会话是 `merge`。
- 内置流程的 title 默认值：
  - 启动 Issue 时的第一条会话：Issue 的标题。
  - 执行 plan：plan 的标题，也就是 plan 正文里的第一个标题；没有标题时用 Issue 的标题。
  - 合并：「合并 <任务分支> 到 <目标分支>」。
- 已有的会话没有 title。没有 title 的会话，界面上显示第一条消息的第一行。
- name 创建后不能改。title 可以在会话栏顶部修改，清空后同样退回显示第一条消息的第一行。

#### 会话条

- **位置**：Workbench 中栏，Issue 标题栏下面，在待处理区、worktree 卡片和 Issue 信息之前。还没启动过的 Issue 不显示会话条。
- **样子**：一行，形如 `#1 planning > #2 execution > #3 merge  [+]`。用等宽字体，name 原样显示。放不下时这一行可以横向滚动，选中的那一块始终滚到看得见的位置。
- **每一块的状态灯**：
  - 工作中：琥珀色，呼吸。
  - 空闲：白色。
  - 出错：红色。
  - 已停止：灭。
  - 等你回答（有提问或 plan 待处理）时，块上另有一个点。旧会话也会亮这个点，它的提问不会出现在 Issue 的待处理区，这个点是唯一的提醒。
- **主会话**的那一块带「当前」标记。
- **选中**：默认选中主会话。在左侧切换 Issue 后，选中新 Issue 的主会话。
- **「+」**：见下面「新建会话」。

#### 小卡片

选中一块之后，会话条下方显示这条会话的小卡片：

- **title**：单行，超出省略。
- **回合数**、**开始时间**、**时长**（还在进行时算到现在）。
- **结果**：最后一个回合怎么结束的（完成、出错、被打断、等待额度），以及 Agent 最后一段话的开头。M2 之后，有 summary 时改为显示 summary 的第一句。
- **实时尾行**：会话正在工作时，卡片最下面一行显示它最新的动作：正在调用的工具和关键参数，或者最新一段正文的开头。随推送更新，不用刷新。
- **等你回答**：有提问或 plan 待处理时，显示「等你回答：3 个问题」或「Plan V2 待审阅」。
- **点卡片**：在右侧会话栏打开这条会话。会话栏收起着就先展开；窗口窄、会话栏是抽屉时就打开抽屉。

#### 会话栏

- **只显示一条会话**，由会话条决定。去掉现在顶部的会话 Tab。显示的是哪一条记在网址上，刷新后不变。
- **跟着 Issue 走**：左侧切换 Issue 时，会话栏切到新 Issue 的主会话。
- **顶部元数据区**，从上到下：
  - `#序号 name`，以及「当前」或「较早的会话」的标记。较早的会话旁边有「回到主会话」。
  - title，点一下就能编辑，回车保存。
  - 开始时间、Agent / 模型 / Effort、设备。
  - M2 之后，在这里显示 summary。
- **下面是对话记录**，和现在一样。
- **输入框**：每条会话都有。
  - 主会话：和现在一样。
  - 旧会话：
    - 可以发消息。进程还在就直接发；进程不在了，就带着这条消息恢复，和现在「暂停连接」的会话一样。发消息不会停掉主会话，两条会话可以同时工作。
    - 输入框上方有一行提示：「这是较早的会话，实际改动建议在新会话里做」。
    - 旧会话正在工作时可以打断。
- **提问和 plan**：
  - 主会话的提问和 plan：仍然在 Issue 栏的待处理区回答，会话栏里显示一个小标记，和现在一样。
  - 旧会话的提问和 plan：不进入待处理区，直接在会话栏的对话记录里显示可以回答的提问卡片和 plan 卡片。plan 卡片可以打开审阅页。
  - 旧的规划会话再次提交 plan：这就是 plan 的一个新版本，照常审阅；执行时新开一条 `execution` 会话。
- 现在的「旧会话，只能查看」横幅和禁用的输入框都去掉。

#### 新建会话

- **入口**：会话条最右边的「+」。Issue 已启动、还没结束时才有。
- **弹层里的内容**：
  1. **模板**：下拉选择，列出提示词页里的全部会话模板（内置的「返工」和用户自己加的），以及「空白」。选了模板，name 和第一条消息随之填好。
  2. **name**：必填，单行，不超过 24 个字符。
  3. **title**：可以不填。
  4. **第一条消息**：大文本框。选了模板时，这里是 Server 按这个 Issue 填好变量之后的文本，可以修改。发出去的就是框里的文字，一个字不改，算作用户写的。
  5. **Agent / Model / Effort**：默认取上次使用的 preset，没有时取 Issue 的默认配置，和执行 plan 的弹层一样。
  6. **plan mode**：开关，默认关闭。
  7. 一行说明：新会话在主会话所在的设备和目录里运行。
- **确认之后**：
  - 如果主会话正在工作，按钮写「打断并新建」，确认后先打断它。
  - 原主会话的进程停下，新会话成为主会话，Issue 的需要关注清除。
  - 新会话启动出错时，和平时启动出错一样显示，可以重试。重试时发送的仍是同一条第一条消息。
- **不能新建的情况**：设备离线、所选的 Agent 配置不可用、Claude 处于保护暂停、worktree 目录丢失。这些情况的提示和执行 plan 时一样，不会新建会话。
- 「执行 plan」和「合并」的入口不变。

#### 提示词页

- **内置提示词**（能改内容、能恢复默认，不能删除）：
  - **会话说明**：新增，见下一节。
  - **合并**：已有。
  - **返工**：新增，是一个会话模板，默认 name 是 `rework`。默认内容的大意是：「前面的工作没有达到要求。先读前面会话的记录和下面写的问题，找到原因后修正，最后按验收标准自查。」M3 会在这里预填验收报告。
- **会话模板**区：列出内置的「返工」和用户自己的模板。
  - 「新建模板」：填模板名（不能和已有模板重名）、默认的会话 name、正文。
  - 可以修改和删除自己的模板，删除前要确认。
  - 正文里可用的变量：
    - Issue 的 ID、标题、描述、验收标准；
    - 最新 plan 的文件路径；
    - 主会话的 name、title 和记录文件路径；
    - 工作目录、项目目录。
  - 预览：选一个 Issue，显示渲染之后的全文。没有 Issue 时用示例值。
- **生效时机**：修改只影响之后新开的会话，已经开过的会话保留当时发出的原文。

#### 会话说明

- 每条新开的会话，系统说明里都带一段「会话说明」。内容包括：
  - 它属于哪个 Issue：ID 和标题；
  - 它是第几条会话，它的 name 和 title；
  - 前面每一条会话的序号、name、title，以及记录文件的路径。
- 它不是第一条消息，时间线上看不到。会话栏顶部的会话配置里可以展开看全文，和现在的子设备说明、worktree 说明放在一起。
- 它存在会话上，恢复和重试时沿用当时的原文。
- 用提示词页的「会话说明」模板渲染。修改只影响之后新开的会话。
- 已有的会话不补加。

#### 其他显示

- Workbench 侧栏卡片、待处理区、Issue 活动里现在写着「规划」「执行」「合并」的地方，都改成显示会话的 name。
- 手机端界面不改。原来显示「规划」「执行」的地方改为显示 name；旧会话在手机上仍然只能看。

### 不做的事

- 修改 name，以及 name 的翻译。
- 手机端的会话条、新建会话、在旧会话里对话。
- 新建会话时选设备或目录。
- 新会话沿用旧会话的上下文（fork）。
- summary 和 CLI（M2），验收（M3）。

### 验收标准

1. 用 plan mode 启动一个 Issue：第一条会话的 name 是 `planning`，title 是 Issue 的标题。执行 plan 后出现 `execution`，title 是 plan 的标题。worktree Issue 合并时出现 `merge`。
2. 已有的 Issue：旧会话分别显示为 `planning`、`execution`、`merge`。
3. 会话条按顺序列出全部会话，状态灯正确，主会话带「当前」标记。默认选中主会话；切换 Issue 后选中新 Issue 的主会话。
4. 选中一块，小卡片显示 title、回合数、时间和结果；这条会话工作时，尾行实时更新。
5. 点小卡片，会话栏打开这条会话；刷新页面后仍然是它。
6. 会话栏顶部显示 name、title、时间、Agent 配置和设备。修改 title 后，会话条和小卡片同步变化。
7. 点「+」选「返工」模板：name 和第一条消息已经填好。修改第一条消息后新建，时间线上的第一条消息和框里的文字一字不差，不标为系统生成。
8. 主会话正在工作时新建会话：要求确认打断。确认后原主会话停下，新会话成为主会话，Issue 的关注被清除。
9. 在旧会话里发消息：进程不在时会先恢复，然后收到这条消息。主会话不受影响，继续工作。
10. 旧会话提问：Issue 的待处理区不出现这个提问，会话条上它那一块亮一个点。在会话栏里回答后，Agent 接着工作，点随之消失。
11. 旧的规划会话再次提交 plan：出现 plan 的新版本；执行之后新开一条 `execution` 会话。
12. 提示词页：能新建、编辑、预览、删除自己的会话模板；内置模板能改不能删；修改会话说明后，新开的会话的系统说明用新内容。
13. 新开的会话里问 Agent「你是哪个 Issue 的第几条会话，前面的会话记录在哪里」，它能答对。
14. 手机端 Issue 页仍然正常可用，会话显示的是 name。
15. 结束一个有旧会话正在运行的 Issue：所有会话的进程都停下。

## Tech Design

### 现状

- **会话表**（`apps/server/src/db/schema.ts` 的 `sessions`）：
  - `phase`：自由文本，只有合并写 `'merge'`。
  - `planMode`：规划还是执行由它推出（`domain/sessions/launch.ts:284` 的 `phaseOf`，Web 端是 `apps/web/src/lib/phases.ts`）。
  - `previousSessionId`：指向它接替的那条会话。
  - `role`：只用过 `'coding'`。
  - `systemAppend`：放子设备说明或 worktree 说明，由 placement 决定（`domain/sub-device.ts` 的 `composeSubDeviceAppend`、`domain/worktrees.ts` 的 `composeWorktreeAppend`）。
- **活动**：`session_started` 的 `phase` 字段（`packages/http/src/activities.ts`）在 `launch.ts` 里由 `phaseOf` 写入。`packages/http/src/sessions.ts` 的 `SessionPhase` 写死为三个值。
- **追加会话**：`launch.ts` 的 `prepareAppend`，由两处使用：
  - `prepareExecution`，经 `SessionService.carryOut` 调用；
  - `SessionService.mergeSelected`。
  - 调用方要先停掉上一条会话的进程（`stopProcess`）。启动 Issue 时的第一条会话由 `prepareStart` 建。
- **主会话的判定**：`domain/queries.ts` 的 `findSessionOfIssue`（最新一条）和 `isSuperseded`。用到它的地方：
  - `domain/sessions/service.ts` 的 `requireCurrent`：被 `resumeSelected`、`requireAlive`、`requireReachable` 调用，后两者又被发消息、打断、回答、发回批注、执行 plan 用到。旧会话一律返回 409 `session_superseded`。
  - `domain/views.ts` 的 `toSessionView(row, superseded)`：superseded 时把 `waitingForUser`、`canResume`、`paused` 清空。`toIssueView` 把最后一条以外的都当作 superseded；`queries.ts` 的 `issueView` 只给最后一条算 `waitingForSessions`。
  - `domain/sessions/ingest.ts`：额度等待（104 行）、Issue 状态和 `clearIssueError`（155 行起）只对主会话生效。
  - `domain/sessions/activity-events.ts`：活动每条会话都记，关注只由主会话触发。
  - `domain/sessions/recovery.ts`：自动恢复和 `resume_needed` 提示只针对主会话。
  - `domain/sessions/usage-limit.ts:68`：继续只对主会话。
  - `domain/attention.ts:66`。
- **结束 Issue**：`SessionService.endIssue` 只停主会话的进程（`stoppable`）。
- **回合结束后的探测**：`ingest.ts` 只给主会话算 `idleSince`，`SessionService.handleEvent` 再据此排队 worktree 观测或交付探测。
- **提示词**：
  - 表：`prompts`，主键是 `(userId, key)`。
  - 服务：`domain/prompts.ts` 的 `PromptService`，`DEFAULTS` 里只有 `merge`；`renderPrompt` 一次替换 `{{name}}`。
  - HTTP 类型：`packages/http/src/prompts.ts`，`PromptKey = 'merge'`。
  - 页面：`apps/web/src/pages/PromptsPage.tsx`。
- **Workbench**：
  - `apps/web/src/pages/WorkbenchPage.tsx` 用 `pinned` 状态记住选中的会话。
  - `features/workbench/SessionPane.tsx` 里有 `SessionTabs`；`ShownSession` 只有当前会话有输入框，旧会话显示禁用的输入框。
  - `features/workbench/Composer.tsx` 用 `useDeskActions(issue)`，绑定的是 `issue.session`。
  - `features/workbench/RequestMarker.tsx` 是会话栏里提问和 plan 的小标记。可以回答的卡片在 `features/timeline/QuestionCard.tsx` 和 `PlanCard.tsx`。
- **还按阶段显示的地方**：
  - `IssueActivity.tsx:142` 的 `sessionName`；
  - `IssueCard.tsx:163/179`，经 `lib/workbench.ts` 的 `phaseOf`、`phasesOf`；
  - `PendingAction.tsx:65`、`timeline/EarlierSession.tsx:33` 的 `stageLabel`；
  - `lib/activities.ts:180` 的 `phaseLabel`；
  - `lib/plan-review.ts:330` 的 `handoverNote`，它读的是 `next.phase === 'merge'`。
- **卡片摘要**：`domain/workbench.ts:58-61` 只给最新会话算 `lastText` 和 `activity`。
- **推送**：`session.updated` 推给每个连接；`session.item.*` 只推给订阅了这条会话的连接（`packages/http/src/stream.ts`）。

### 方案

1. 会话增加 `name`（必填）、`title`、`source`、`sessionNote`、`turnCount`，去掉 `phase`。
2. `prepareAppend` 改为接受 name、title、source。新建会话、执行 plan、合并三条路径都走它；`prepareStart` 也写这三项。
3. 系统说明由两段组成：`systemAppend`（设备或 worktree 说明，含义不变）和 `sessionNote`（新的会话说明）。发给 Dispatcher 时用空行把两段接起来，协议不用改。
4. 放开旧会话：把 `requireCurrent` 拆成两个检查，「Issue 未结束」和「必须是主会话」，逐个调用点决定用哪个。
5. Web 用 `SessionBar` 和 `SessionCard` 代替 `SessionTabs`。会话栏只收一个 session ID，这个 ID 记在网址参数里。

关键决策：

1. **`source` 记录会话为什么被创建，规则只看它，不看 name。**
   - 取值：`start`（启动 Issue）、`execute`（执行 plan）、`merge`、`manual`（「+」）。M3 加 `acceptance`，M2 的 Side Agent 是 `summary`。
   - 现在 `handoverNote` 读 `phase`，以后改读 `source`。
   - 否决的做法：像 `firstMessageOrigin` 那样从第一条消息的 `origin` 倒推。`manual` 会话的第一条消息没有 origin，推不出来。
2. **会话说明单独存一列，不和 `systemAppend` 合并。**
   - 新建会话时沿用的是主会话的 placement，也就是它的 `systemAppend`。如果两段合在一列里，新会话会把上一条会话的会话说明也带过来。
   - 分开存，每次启动、恢复、重试都现拼。
   - AGENTS.md 要求「原文存在会话上，恢复和重试时沿用」，两列都存在会话上，满足这一点。
3. **旧会话的提问在会话栏里回答，不进关注。**
   - 关注只有一个槽，接着由主会话独占，`activity-events.ts` 的 `current` 判断不用改。
   - 旧会话的 `waitingForUser` 要照常算出来，给会话条的点和会话栏的卡片用。
4. **新建会话只停主会话的进程。** 正在运行的旧会话照常运行。结束 Issue 时停掉所有还活着的会话。
5. **回合数存成计数列 `turnCount`。**
   - 在 ingest 插入 `turn_end` 条目时加一，迁移时用 COUNT 回填。
   - 否决的做法：在视图里现查。`issueView` 被调用得非常频繁，每次都对全部会话做 COUNT 太贵。
6. **小卡片的结果和尾行，由 Web 从选中会话的时间线里算出来。**
   - 选中的那条会话本来就要订阅时间线（`useTimeline`），只订阅这一条，代价很小。
   - 否决的做法：在 `Session` 视图里加 `lastActivity`。这样每次工具调用都要给所有连接推一次 `session.updated`。
7. **会话模板**：内置的「返工」是一个 `PromptKey`（`rework`），用户自己的模板存在新表 `session_templates`。模板列表接口把两者合在一起返回。
   - 否决的做法：把用户模板也塞进 `prompts` 表，用随机 key。`prompts` 的 key 是给内置提示词的固定集合，`requireKey` 依赖这一点。

### 数据变动

**`sessions`**（一份迁移）：

- `name text NOT NULL`，代替 `phase`。回填：`COALESCE(phase, CASE WHEN planMode THEN 'planning' ELSE 'execution' END)`。
  - SQLite 加 NOT NULL 列要重建表，按 `apps/server/AGENTS.md`「迁移」的做法：先对拷贝生成，`INSERT INTO __new_… SELECT` 列全旧表的每一列。
- `title text`，可空，旧数据不回填。
- `source text NOT NULL`，取值 `start | execute | merge | manual`（M2、M3 再加取值，只是 TypeScript 枚举，不需要迁移）。回填规则：
  - `phase = 'merge'` 的回填 `merge`；
  - id 出现在 `issue_item_versions.executionSessionId` 里的回填 `execute`；
  - 其余回填 `start`。
- `sessionNote text`，可空，旧会话为 null。
- `turnCount integer NOT NULL DEFAULT 0`。回填：`(SELECT count(*) FROM session_items WHERE sessionId = sessions.id AND kind = 'turn_end')`。
- 在 `test/migration.test.ts` 里给每一种回填情况写断言。

**新表 `session_templates`**：

```ts
export const sessionTemplates = sqliteTable('session_templates', {
  id: text().primaryKey(),               // stp_…
  userId: text().notNull().references(() => users.id, { onDelete: 'cascade' }),
  title: text().notNull(),               // 模板名，同一用户内唯一（含内置「返工」的标题）
  sessionName: text().notNull(),         // 默认的会话 name
  content: text().notNull(),             // 原样保存
  createdAt: text().notNull(),
  updatedAt: text().notNull(),
}, (t) => [uniqueIndex('session_templates_title').on(t.userId, t.title)]);
```

**`prompts`**：不改表。`PromptKey` 增加 `session_note` 和 `rework`。

**活动**：新记的 `session_started` 写 `name`，不再写 `phase`。旧活动是不可变的快照，不改。

**HTTP 契约**（`packages/http`，单独提交）：

- `sessions.ts`：
  - `Session` 去掉 `phase`，增加：
    - `name: string`
    - `title: string | null`
    - `source: Open<SessionSource>`
    - `sessionNote: string | null`
    - `turns: number`
  - 删除 `SessionPhase`。
  - `canResume` 的注释改成「已结束的 Issue 的会话总是 false」。
- `activities.ts`：`session_started` 改为 `{ name?: string; phase?: Open<'planning' | 'execution' | 'merge'>; … }`。新数据只有 name；Web 显示 `name ?? phase`。
- `issues.ts`：`Issue.session` 的注释改为「主会话」，去掉「只有它能收消息」。
- `prompts.ts`：
  - `PromptKey` 加两项；
  - 新增 `SessionTemplate { id; builtin: boolean; title; sessionName; content; variables; updatedAt }`、`SessionTemplateList`、`SaveSessionTemplateInput`、`RenderedTemplate { name; text }`。
- 新增 `CreateSessionInput { name; title?: string | null; prompt; agent; model; effort?: string | null; planMode?: boolean; interrupt?: boolean }`。返回 `StartResult`（沿用）。

### 逻辑变动

**Server**

- `db/schema.ts`：上面的列和表。
- `domain/sessions/launch.ts`：
  - `Append` 的 `phase` 换成 `name`、`title`、`source`。`prepareAppend` 写入这三项，并调用 `composeSessionNote` 写 `sessionNote`。
  - `prepareStart` 写 `name`（按 `issue.planMode`）、`title = issue.title`、`source: 'start'`、`sessionNote`。重试时沿用会话上的值。
  - `prepareExecution`：`name: 'execution'`，`title` 用 `domain/activities.ts` 的 `planTitle(version.content) ?? issue.title`，`source: 'execute'`。
  - 删除 `phaseOf`。活动 data 改写 `name: session.name`。
  - `prepareResume`：恢复的是旧会话时，不调用 `markIssueRunning`，因为旧会话不能改 Issue 的状态；也不结束主会话的等待。是不是旧会话用 `isSuperseded` 判断。
  - 发给 Dispatcher 的 `payload.systemAppend` 改为 `joinAppend(session.systemAppend, session.sessionNote)`：两段都有时中间隔一个空行，都没有时不发这个字段。`prepareStart`、`prepareResume`、`prepareAppend` 三处都要改。
- 新文件 `domain/session-note.ts`：
  - `composeSessionNote(tx, userId, issueId, sessionIndex, name, title)`：用 `PromptService` 的 `session_note` 模板渲染。
  - 变量：`issueId`、`issueTitle`、`sessionIndex`、`sessionName`、`sessionTitle`、`previousSessions`。`previousSessions` 是 Server 拼的多行文本，每行是 `#n name — title — 记录路径`。
  - 默认模板是英文，和合并提示词一样。
  - 新建会话需要 userId：从 HTTP 层传下来。启动和执行 plan 的接口现在没有传 userId，要补上。
- `domain/sessions/service.ts`：
  - 新增 `createSession(issueId, input, userId)`，做法照抄 `mergeSelected`：
    1. `withIssueCommand`，加上 `inFlight` 的 `start` 键。
    2. Issue 必须已启动、未结束。
    3. 取主会话的 placement：`{ deviceId, cwd, systemAppend }`。worktree Issue 先调 `worktrees.requireUsable`。
    4. 检查设备在线，`requireIdle(main, input.interrupt)`，再做 `resolveSelection` 预检。
    5. 预检之后再检查一次主会话，没换过才继续。
    6. 停掉主会话的进程。
    7. `prepareAppend`：`origin: undefined`，`actions: ['append']`，活动记 `session_started { name, trigger: 'start' }`。
    8. `launch`。
    - planMode 为 true 时，新会话以 plan mode 启动。`prepareAppend` 现在把 `planMode` 写死为 false，要改成参数。
  - `mergeSelected`：改为传 `name: 'merge'`、`title: 合并 ${branch} 到 ${target}`、`source: 'merge'`。
  - 把 `requireCurrent` 拆成两个：
    - `requireOpen`：会话存在，Issue 未结束。给 `resumeSelected`、`requireAlive`、`requireReachable` 用，于是发消息、打断、回答、发回批注、执行 plan 都对旧会话放开。
    - `requireCurrent`：保留，额外要求是主会话。只留给重试（`startSelectedIssue` 里对已有会话的分支）和 `usage-limit.ts` 的继续。
  - `endIssue` / `stoppable`：
    - 对 Issue 下所有活着的 `coding` 会话检查 busy，任何一条在工作且没带 `interrupt` 时返回 `issue_busy`。
    - 然后逐个 `session.stop`。有一条停不下来，就返回那条的错误，不进入结束。
  - `send` 里的 `clearIssueError` 已经只对主会话生效，不用改。
- `domain/views.ts`：
  - `toSessionView(row, ended, waitingForUser)`：参数语义从「被取代」改成「Issue 已结束」。`canResume`、`paused`、`waitingForUser` 对旧会话照常计算。
  - `toIssueView` 传 `ended`。
  - 输出 `name`、`title`、`source`、`sessionNote`、`turns`，去掉 `phase`。
- `domain/queries.ts`：
  - `issueView` 对全部会话算 `waitingForSessions`，不再只算最后一条。
  - `sessionView` 同样改。
  - `isSuperseded` 保留，用于主会话判定。
- `domain/attention.ts`：
  - `ATTENTION_ACTIONS` 加 `'append'`。
  - `ACTIONS` 里每个原因都加上 `'append'`，和 `'merge'` 一样，新建会话会清掉一切等待。
  - `reasonStillApplies` 不变，仍然只看主会话。
- `domain/sessions/ingest.ts`：
  - 在 `applyView` 新插入 `turn_end` 条目的地方给 `turnCount` 加一，事件重发时不重复加。
  - worktree Issue 的任意会话回合结束都返回 `idleSince`：旧会话也可能改了 worktree 里的代码。交付探测仍然只看主会话。具体做法：`turnEnded` 里的 `current` 只用来算交付探测，worktree 观测改为单独判断。
- `domain/sessions/recovery.ts`：不变。旧会话不会被自动恢复，也不会触发 `resume_needed`，用户下次发消息时恢复。要加测试确认这一点。
- `domain/prompts.ts`：
  - `DEFAULTS` 加 `session_note` 和 `rework`，各自带变量表和示例值。
  - `rework` 的变量：`issueId`、`issueTitle`、`issueDescription`、`acceptanceCriteria`、`planPath`、`mainSessionName`、`mainSessionTitle`、`mainTranscript`、`workdir`、`projectPath`。
  - 新增 `templateValues(tx, issueId)`，按上面的变量表取值：`planPath` 取 plan 最新版本的 `filePath`，`workdir` 取主会话的 `cwd`。
  - 新增 `SessionTemplateService`：
    - `list(userId)`：内置 `rework` 加上用户的模板；
    - `create`、`update`、`delete`：只能操作用户自己的模板；
    - `render(userId, templateId, issueId)`：返回 `{ name, text }`。
    - 检查规则和 `check` 相同：内容不能是空白，不能有未知变量。模板名不能重名。
- `http/app.ts` 和 `http/schemas.ts`：
  - `POST /api/issues/:issueId/sessions`：body 是 `createSessionBody`。
    - `name`：`filled`，最多 24 个字符，不能有换行。
    - `title`：可空，最多 200 个字符，不能有换行。
    - `prompt`：`filled`，按原样保存。
  - `PATCH /api/sessions/:sessionId`：body `{ title: string | null }`，空白字符串当 null。推 `session.updated`。
  - `GET /api/session-templates`；`POST /api/session-templates`；`PUT`、`DELETE /api/session-templates/:id`；`POST /api/issues/:issueId/session-templates/:id/render`。
  - 新错误码：`template_title_taken`（409）、`invalid_session_name`（422，由 zod 报出）。
- `domain/workbench.ts`：不变，仍然只看主会话。

**Web**

- 删除 `lib/phases.ts`。下面这些地方改为直接显示 `session.name`：
  - `IssueActivity.tsx`、`IssueCard.tsx`、`PendingAction.tsx`、`EarlierSession.tsx`；
  - `lib/activities.ts`：`session_started` 显示 `data.name ?? data.phase`；
  - `lib/workbench.ts`：`phaseOf` 改名为 `sessionNameOf`，`phasesOf` 改为取 name。
- `lib/plan-review.ts` 的 `handoverNote`：改读 `next.source`。`merge` 和 `execute` 保持现在的文案，`manual` 写「新建了会话：<name>」。
- 新组件 `features/workbench/SessionBar.tsx`：会话条，`role="tablist"`，每块是 tab，最后是「+」按钮。选中的块用 `scrollIntoView({ inline: 'nearest' })` 滚到可见。
- 新组件 `features/workbench/SessionCard.tsx`：
  - 订阅选中会话的 `useTimeline`。
  - 结果：从时间线最后一个 `turn_end` 和最后一段 `assistant_text` 算出来。
  - 尾行：最后一个 `tool_call`（`name` 加 `summary`）或最后一段正文，会话 `busy` 时显示。
  - 回合数用 `session.turns`。
- `features/workbench/IssueColumn.tsx`：在 `IssueHeader` 之后放 `SessionBar` 和 `SessionCard`。
- `pages/WorkbenchPage.tsx`：
  - 选中的会话改用网址参数 `session`（`useSearchParams`），代替 `pinned`。
  - 切换 Issue 时清掉这个参数。
  - `frame.locate` 和 `frame.reply` 改写这个参数。
  - `SessionCard` 点击时设置参数，并调用 `openSessionPane`。
- `features/workbench/SessionPane.tsx`：
  - 删除 `SessionTabs` 和旧会话的禁用输入框。
  - 顶部改为 `SessionHeader`：`#n name`、「当前 / 较早的会话」和「回到主会话」、可以编辑的 title（`PATCH`）、时间、`SessionConfiguration`（加上 `sessionNote` 那一段）。
  - `ShownSession` 每条会话都放 `Composer session={shown}`。
  - 旧会话的请求条目用 `QuestionCard` 或 `PlanCard`，主会话仍用 `RequestMarker`。在 `TurnCard` 或 `Entries` 里按会话是不是主会话来选。
- `features/workbench/Composer.tsx` 和 `features/session/use-desk-actions.ts`：
  - 改为接收一个明确的 `session`，不再隐含 `issue.session`。可用的动作（发消息、恢复、打断）按这条会话计算。
  - 旧会话上方加一行提示文字。
  - 重试、额度继续这些 Issue 级别的动作只对主会话出现。
- 新组件 `features/session/NewSessionDialog.tsx`：
  - 结构照 `MergeDialog`：Sheet，加载 presets 和 `AgentSelector`。
  - 模板下拉、name、title、第一条消息、plan mode 开关。
  - 选模板时调用 render 接口，得到 name 和文本后填进表单。用户改过文本之后再换模板，先确认是否覆盖。
  - 409 `issue_busy` 时把按钮切换成「打断并新建」。
- `pages/PromptsPage.tsx`：
  - 内置提示词仍用现有的 `PromptEditor` 列出。
  - 新增「会话模板」区：列表、新建、编辑、删除，复用 `PromptEditor` 的编辑框、变量插入和预览。
- `lib/api/client.ts`：加 `createSession`、`updateSessionTitle` 和模板的增删改查、render。
- `app/queries.ts`：加 `useSessionTemplates`。
- Storybook 假 Server（`storybook/fake-server/sessions.ts`、`prompts.ts`）：
  - 支持新建会话、改 title、模板的增删改查和 render；
  - 旧会话可以发消息和回答；
  - 会话带 name、title、source、turns。

**手机端**：`pages/IssuePage.tsx` 和 `features/timeline/EarlierSession.tsx` 只把阶段名换成 name，其他不动。

### 实施步骤

- [x] 1. **HTTP 契约**（单独提交）：`packages/http` 的 Session、activities、prompts、新建会话的输入类型。
- [x] 2. **行为测试先行**，放在 `apps/server/test/`：
  - `session-create.test.ts`：新建会话；忙时 409、打断后成功；name 校验；第一条消息原样发送；`source: manual`；关注被清除；planMode。
  - `old-sessions.test.ts`：旧会话发消息、恢复、打断、回答；主会话不停；旧会话的提问不进关注；重启后旧会话不自动恢复；结束 Issue 时停掉所有会话。
  - `session-note.test.ts`：说明的内容、恢复和重试沿用、和 worktree 说明拼在一起。
  - 模板接口的测试。
  - 这些测试此时应该失败。
- [x] 3. **迁移**：先对拷贝生成，按 `apps/server/AGENTS.md`；在 `test/migration.test.ts` 加回填断言；对 `data/dev.sqlite` 的拷贝演练。
- [x] 4. **Server 实现**：`launch.ts`、`service.ts`、`views.ts`、`queries.ts`、`attention.ts`、`ingest.ts`、`prompts.ts`、`session-note.ts`，以及路由。步骤 2 的测试全部通过，现有测试不回退。
- [x] 5. **Web 的名字替换**：删除 `lib/phases.ts`，各处改显示 name，`handoverNote` 改读 source。`pnpm test` 通过。
- [x] 6. **Web 的会话条、小卡片、会话栏、Composer**：每种状态在 Storybook 里各写一个故事并加断言。
- [x] 7. **Web 的新建会话弹层和提示词页的模板区**：写故事和断言。
- [x] 8. **文档**：`kb/docs/server-api.md`（会话列表的规则、新建会话、模板、Session 的字段、新错误码）、`kb/docs/storybook.md`、AGENTS.md（「原样发送」加上会话说明，合并会话的描述改为 name / source）。
- [x] 9. **实机验收**：按 `kb/docs/acceptance.md` 用 `pnpm stack`，对着真实的 claude 走 PRD 验收标准 7–11、13、15。截图存到 `tmp/<日期>-session-naming/`。

### 测试与验证

| PRD 验收标准 | 怎么验 |
|---|---|
| 1、2 | Server 测试：启动、执行 plan、合并后会话的 name、title、source；迁移测试：回填 |
| 3–6 | Storybook：`SessionBar`、`SessionCard`、`SessionPane` 的故事，覆盖工作中、空闲、出错、等你回答、旧会话有点、选中滚动、改 title |
| 7、8 | Server：`session-create.test.ts`。Storybook：`NewSessionDialog` 的模板填充、忙时按钮。实机：时间线上第一条消息逐字一致 |
| 9–11 | Server：`old-sessions.test.ts`。实机：旧会话恢复，主会话继续工作 |
| 12 | Server：模板接口测试。Storybook：`PromptsPage` 的模板区 |
| 13 | Server：`session-note.test.ts` 核对 payload 里的 `systemAppend`。实机：问 Agent |
| 14 | 手机 Issue 页现有的故事全部通过，阶段名换成 name |
| 15 | Server：`old-sessions.test.ts` |

`apps/e2e` 加一个场景：新建会话和在旧会话里发消息，查真实 claude 收到的第一条消息和系统说明（`kb/docs/e2e-scenarios.md` 同步登记）。

### 风险与待定

- **放开旧会话后的并发**：两条会话同时在同一个目录里工作，用户已经接受。`withIssueCommand` 按 Issue 串行化命令，所以给旧会话发消息时，会和主会话的命令排队，但不会互相阻塞太久。实现时要确认 `inFlight` 的键都是按会话分的，没有按 Issue 分的、会误挡的。
- **Codex 恢复时不发 `developerInstructions`**（`agents/codex/handshake.ts:118`）：thread 里保留的是创建时的说明，所以会话说明对 Codex 同样是「沿用原文」，符合要求。
- **旧会话碰到额度上限时**不会排定自动继续，只在它自己的时间线上显示。用户之后再发消息即可。这是有意的简化，写进 `kb/docs/server-api.md`。
