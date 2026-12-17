---
created: 2026-10-23
tags:
  - spec
  - acceptance
  - agent-cli
  - issue-items
---

# Agent 验收与验收产物（M3）

属于[总 plan](index.md) 的第三期，依赖 [M1](session-naming.md) 的新建会话和 `source`，以及 [M2](agent-cli-and-summary.md) 的 CLI 和凭据。「Agent 验收」「人工验收通过」「验收产物」「批」这几个词的定义见总 plan 的「概念」。

## PRD

### 背景

Issue 可以填验收标准，但现在它只是拼在第一条消息的后面。没有人按标准去检查 Agent 的工作，用户只能自己读对话、跑一遍。「待验收」这个状态一直没有启用。`kb/todo.md` 里记着一条：「Agent 完成后提交验收材料（报告、截图等附件），然后自动进入 In Review」。

### 目标

- 有验收标准的 Issue，Agent 做完后自动交给一条验收会话，按验收标准检查。
- 验收会话交上结论、报告、截图和日志，存在 Issue 上。通过了，Issue 进入待验收，等人确认；不通过，用户一键开返工会话。
- 每一轮验收的产物都留着，可以按批次切换查看。

### 功能与交互

#### Issue 上的设置

- Issue 表单里，验收标准下面加两项：
  - **完成后自动验收**：开关。填了验收标准时默认打开；没填验收标准时关闭，而且不能打开。
  - **验收用的 Agent / Model / Effort**：默认「与 Issue 相同」，也可以单独选，比如让 Codex 来验收 Claude 做的活。
- 已启动的 Issue 也可以修改这两项，修改对之后的验收生效。

#### 申请验收

- 会话在完成了 Issue 的工作之后，自己用 CLI 申请验收（`vibench acceptance request`）。会话说明里告诉 Agent 什么时候申请：工作已经完成、自己检查过了、改动已经提交。只有这个 Issue 开着自动验收时，会话说明里才会写这一段。
- **能申请的条件**：
  - Issue 有验收标准，并且开着自动验收；
  - 申请的是主会话；
  - 申请的不是验收会话本身；
  - Issue 还没有结束。
  - 不满足时，CLI 报出具体原因。
- **申请之后**：
  - 先登记下来。CLI 告诉 Agent「已登记，结束这个回合后开始验收」。
  - 会话条上，申请的这条会话那一块显示「待验收」标记；小卡片上写「回合结束后开始验收」，旁边有「取消」。
  - 同一个 Issue 同时只有一条登记。重复申请不会多开，CLI 会说已经登记过了。
- **什么时候开始验收**：申请的会话这个回合正常结束、没有待回答的提问和 plan、后台任务也清空之后，立即开始。
  - 回合结束时还有待回答的提问或 plan：登记保留，等用户回答之后、下一个回合正常结束时再开始。
  - 回合出错、被打断或者撞到额度上限：这次登记作废。会话条上的标记消失，Issue 活动里记一条「验收申请已取消：回合没有正常结束」。
  - 用户在回合结束前点了「取消」：登记作废，活动里记下是用户取消的。

#### 验收会话

- 开始验收就是新建一条会话：
  - name 是 `acceptance`，title 是「按验收标准验收」；
  - Agent 配置用 Issue 上的验收设置；
  - 在主会话所在的设备和目录里运行。
  - 原来的主会话停下，验收会话成为主会话，和平时新建会话一样。
- 第一条消息由提示词页的「验收」提示词生成，时间线上标明是系统生成的。默认内容让 Agent：
  1. 读 Issue 的描述和验收标准；
  2. 读申请验收的那条会话的记录和总结；
  3. 逐条核对验收标准，需要时运行测试、启动服务、截图；
  4. 不修改代码，不提交；
  5. 最后用 CLI 交上结论、报告和产物。
- 验收会话以完整权限运行，需要时可以跑测试、启动服务。「不修改代码」靠提示词约束。
- 验收会话在别的方面和普通会话一样：提问、出错、打断、额度等待、恢复，都照常处理。

#### 交结论和产物

- 验收会话用 CLI 一次交上全部内容：`vibench acceptance submit --verdict pass|fail --report <报告文件> [--file <文件> ...]`。
  - 结论只有「通过」和「不通过」两种。
  - 报告是一份 markdown 文件，逐条写明每条验收标准是否满足、依据是什么。
  - 产物可以是截图、日志、文本、PDF，最多 20 个文件，每个不超过 10 MB。
- 每条验收会话只能交一次，再交会被拒绝。要重新验收，就重新申请一次。
- 只有验收会话能交，别的会话交会被拒绝。
- 产物按文件名归类：下一轮验收又交了同名的文件（比如 `login.png`），就是这个产物的新版本。CLI 可以用 `--name` 指定一个和文件名不同的名字。

#### 结论之后

结论在验收会话这个回合结束时才生效。

- **通过**：
  - Issue 进入「待验收」，看板上移到 In Review。
  - 待处理区显示「验收通过了，等你确认」，附上报告的开头。有「验收通过」按钮（就是现在结束 Issue 的那个，走同样的确认流程，包括 worktree 未合并的提醒），也可以不点，接着发消息。
  - 用户接着发消息让 Agent 做事，Issue 回到进行中。
- **不通过**：
  - Issue 保持进行中。
  - 待处理区显示「验收没通过」，附上报告的开头，有「开返工会话」按钮。
  - 点「开返工会话」，打开新建会话的弹层，模板选好「返工」。第一条消息里已经代入这次的验收报告。
- **没交结论**：验收会话的回合结束了却没交，待处理区显示「验收会话没有给出结论」。用户可以给它发消息，让它补交。这条会话还没交过，所以还能交一次。
- 不会自动返工，也不会自动再次验收。

#### 验收记录

- **会话条**：验收会话那一块按结论着色：通过是绿色，不通过是红色，还没有结论是灰色。
- **小卡片**：结论、第几次验收、报告的第一段、产物的缩略图（图片显示缩略图，其他文件显示图标和文件名）。
- **会话栏顶部**：在 summary 下面显示完整的报告和全部产物。图片点开放大，文本和日志在页面里直接查看，PDF 在新标签页打开。
- **Issue 栏的「验收记录」**，放在 Issue 信息之前：
  - 顶部是批次切换条：「版本 1」「版本 2」……每个版本就是一次验收。默认显示最新的一次。
  - 切到某个版本，显示这一批的全部内容：结论、交上来的时间、是哪条验收会话交的（点一下在会话栏打开它）、报告全文、全部产物。
  - 还没有任何验收时，不显示这一节。
- **Issue 活动**里记三种事件：申请验收（含取消）、开始验收、交上结论。

#### 提示词页

- 新增内置提示词「验收」：验收会话的第一条消息。可用变量有：
  - Issue 的 ID、标题、描述、验收标准；
  - 申请验收的那条会话的 name、title、记录路径、总结路径；
  - 工作目录、这是第几次验收。
- 内置的「返工」模板增加一个变量：最近一次验收的报告。默认内容里用上它。
- 会话说明里的 CLI 用法，按情况多出两条验收命令的说明：可以申请验收的会话，多出申请命令；验收会话，多出交结论的命令。

### 不做的事

- 自动返工，返工和验收自动循环（以后可以加一个次数上限再作为选项，记进 todo）。
- 由用户手动开始一次验收。现在只能由会话申请；没交结论时给验收会话发消息。
- 非验收会话交产物（PRD 预留给附件的 `attachment` 和「任何会话交付文件」，以后再说）。
- 修改或删除已经交上的产物。
- 手机端的验收记录。
- 验收结论让 Issue 自动完成。最后一步永远由人点「验收通过」。

### 验收标准

1. 填了验收标准的新 Issue，「完成后自动验收」默认打开；没填时关闭，而且不能打开。
2. 执行会话完成工作后运行 `vibench acceptance request`：CLI 回复已登记，会话条上显示「待验收」。这个回合结束后，出现一条 `acceptance` 会话，原会话停下；第一条消息和「验收」提示词渲染的结果一致，并标为系统生成。
3. 没填验收标准、关着自动验收、旧会话、验收会话自己申请时，CLI 报出对应的原因，不登记。
4. 申请之后，回合因为出错或打断结束：不开始验收，活动里记着登记取消的原因。
5. 回合结束前点「取消」：不开始验收。
6. 验收会话交「通过」，加报告和两张截图：回合结束后 Issue 进入待验收，看板移到 In Review；待处理区出现「验收通过」按钮；会话条上那一块是绿色。
7. 交「不通过」：待处理区出现「开返工会话」，点开之后，模板是「返工」，第一条消息里有这次的报告。
8. 验收会话第二次交，被拒绝；非验收会话交，被拒绝；超过 20 个文件或单个文件超过 10 MB，被拒绝，并说明原因。
9. 验收会话没交结论就结束回合：待处理区显示「验收会话没有给出结论」；发消息让它补交之后，结论生效。
10. 两次验收之后，「验收记录」里有「版本 1」「版本 2」，默认显示版本 2。切到版本 1，显示第一次的结论、报告和全部截图；两次都交了的同名截图，各自显示各自那一次的内容。
11. 小卡片和会话栏里能看到报告和缩略图，图片可以点开放大。
12. 验收设置里选了别的 Agent：验收会话用的是那个 Agent。
13. 在子设备上运行的 Issue，验收和交产物都可以正常进行。

## Tech Design

### 现状

- **状态和类别**：
  - `pending_acceptance` 在 `ISSUE_STATUSES` 里（`db/schema.ts`），`domain/categories.ts:46` 把它映射到 `in_review`，但没有代码会写入它。
  - 所有状态更新都经过 `categories.ts` 的 `setIssueStatus`。
  - `domain/sessions/writes.ts` 的 `markIssueRunning` 在用户输入和恢复时把状态改回 running。
- **结束 Issue**：`POST /api/issues/:id/accept` → `SessionService.endIssue(…, 'done')`。从 `pending_acceptance` 结束也是允许的，因为它只拒绝 draft、done、cancelled。
- **关注**：
  - `ATTENTION_REASONS` 和 `ATTENTION_ACTIONS` 在 `db/schema.ts`；
  - `PRIORITY` 和 `ACTIONS` 在 `domain/attention.ts`；
  - 回合结束时的关注在 `domain/sessions/activity-events.ts` 里触发（`turn_end` 原因）。
- **Issue item**：
  - 表是 `issue_items` 和 `issue_item_versions`。item 没有名字；版本的 `content` 是 NOT NULL 的文本。
  - `ISSUE_ITEM_TYPES = ['plan']`，注释里写着 `attachment` 和 `artifact` 已经预留。
  - 读取在 `domain/issue-items.ts`，HTTP 类型在 `packages/http/src/plans.ts`。
  - plan 的版本号按整个 Issue 计数。
- **Issue 表单**：
  - 字段在 `http/schemas.ts` 的 `issueFields`；
  - 页面是 `apps/web/src/pages/IssueFormPage.tsx`；
  - Issue 的默认 Agent 配置是 `issues.agent`、`model`、`effort`。
- **请求体**：`http/app.ts` 的 `readBody` 只读 JSON，没有处理上传的地方。
- **M1、M2 提供的基础**：
  - 新建会话的内部函数，`createSession` 走的那一套；
  - `sessions.source`；
  - 会话说明里的 `{{cliUsage}}`；
  - `/agent/v1` 的凭据中间件；
  - CLI（`apps/cli`）。

### 方案

申请验收是 Issue 上的一条登记。`SessionService.handleEvent` 在申请会话的回合结束时检查这条登记，满足条件就用新建会话的内部函数开一条 `source: 'acceptance'` 的会话。

验收会话通过 `/agent/v1/acceptance/submit` 上传文件：

- 一次提交是一行 `acceptance_submissions`，也就是一批；
- 每个文件是名字为它的 `artifact` item 的一个新版本，文件的字节存在 `issue_item_files` 里。

结论在验收会话回合结束时才生效：改状态，触发关注。

关键决策：

1. **登记存在 Issue 上（`issues.acceptanceRequest`），不存在会话上。**
   - 同一时间一个 Issue 只有一条登记。存在 Issue 上，「重复申请不多开」和「取消」都很直接。
   - 只有主会话能申请，所以不会出现「旧会话申请、开验收时把正在工作的主会话打断」的情况。
2. **开始验收不需要用户确认打断。** 申请会话的回合已经结束、没有后台任务，主会话是空闲的。旧会话正在工作也不影响，因为新建会话只停主会话。
3. **一批对应一条验收会话，每条验收会话只能交一次**（`acceptance_submissions.sessionId` 唯一）。
   - 「版本 N」就是这条提交的 `round`：按 Issue 计数，交一次加一。
   - 产物版本的 `sessionId` 指向它所属的那一批，不需要另外加批次字段。
   - 否决的做法：允许一条会话交多次。这样一批里可能有两份互相矛盾的结论，还得另加批次表来区分。
4. **产物按名字成为 item。**
   - `issue_items` 加 `name` 列，`(issueId, type, name)` 唯一。
   - 版本号按 item 计数，从 1 开始；plan 的版本号仍按 Issue 计数，两者互不影响。
5. **文件的字节存 SQLite BLOB。**
   - live 的备份、迁移、清库都是对整个数据库做一致性快照，存进库里这些流程都不用改。
   - 限制：单个文件 10 MB，一批 20 个，一批合计 50 MB。
   - 否决的做法：存在数据目录下的文件夹里，数据库只存引用。要改 live 的备份脚本，否则文件会漏备。等数据库真的变大了再迁移过去。
6. **不接受 SVG 和 HTML。** 下载接口按存下的 MIME 返回，并加 `X-Content-Type-Options: nosniff` 和 `Content-Security-Policy: sandbox`，避免在 Vibench 的域名下执行脚本。
   - 允许的类型：`image/png`、`image/jpeg`、`image/gif`、`image/webp`、`text/plain`、`text/markdown`、`application/json`、`application/pdf`，以及 `.log`（按 text/plain 处理）。
   - MIME 由扩展名决定，CLI 和 Server 各检查一次。
7. **结论在回合结束时才生效，不在交的那一刻生效。**
   - 交完之后 Agent 往往还要说几句话。要是交的那一刻就改状态、触发关注，随后的回合结束又会走一遍普通的 `turn_end` 关注逻辑，两者会打架。
   - 统一在验收会话的 `turn_end` 时处理：交过了，按结论走；没交，就是「没有结论」。
8. **新增的关注原因比 `turn_end` 优先。** 加三个原因：`acceptance_passed`、`acceptance_failed`、`acceptance_missing`，`PRIORITY` 都设为 1。
   - 验收会话的回合结束时，`activity-events.ts` 用它们代替 `turn_end`。
   - 它们由 `message` 和 `append` 清除。结束 Issue 时由 `ended` 清除。

### 数据变动

**`issues`**：

- `autoAcceptance integer NOT NULL DEFAULT 0`。迁移时，有验收标准的已有 Issue 保持 0，不替它们打开。
- `acceptanceAgent text`、`acceptanceModel text`、`acceptanceEffort text`：都可空，null 表示与 Issue 相同。
- `acceptanceRequest text`（JSON）：`{ sessionId, requestedAt } | null`。

**新表 `acceptance_submissions`**：

```ts
export const acceptanceSubmissions = sqliteTable('acceptance_submissions', {
  id: text().primaryKey(),                                   // acs_…
  issueId: text().notNull().references(() => issues.id),
  sessionId: text().notNull().unique().references(() => sessions.id),
  round: integer().notNull(),                                // 按 Issue 计数，从 1 开始
  verdict: text({ enum: ['pass', 'fail'] }).notNull(),
  reportVersionId: text().notNull().references(() => issueItemVersions.id),
  createdAt: text().notNull(),
}, (t) => [uniqueIndex('acceptance_submissions_round').on(t.issueId, t.round)]);
```

**`issue_items`**：加 `name text`，plan 为 null；`uniqueIndex('issue_items_name').on(issueId, type, name)`。`ISSUE_ITEM_TYPES` 加 `'artifact'`。

**`issue_item_versions`**：不改结构。artifact 的版本：

- `content`：文本类文件放原文，二进制放 `''`。
- `filePath`：Agent 交上来时的原始路径，只用来显示。
- `sessionId`：所属那一批的验收会话。
- `annotations` 是 `[]`，其他 plan 专用的字段都是 null。

**新表 `issue_item_files`**：`versionId`（主键，引用 `issue_item_versions.id`）、`mime`、`size`、`sha256`、`bytes blob`。文本文件也存一份字节，下载时按原样返回。

**`sessions.source`** 加取值 `acceptance`。

**常量**：

- `ATTENTION_REASONS` 加上面三个原因。
- `ACTIVITY_KINDS` 加 `acceptance_requested`（data 是 `{ cancelled?: 'user' | 'turn_failed' }`）和 `acceptance_submitted`（data 是 `{ round, verdict }`）。开始验收沿用 `session_started`。
- `PromptKey` 加 `acceptance`；`rework` 加变量 `lastAcceptanceReport`。

**HTTP 契约**（`packages/http`，单独提交）：

- `Issue` 加 `autoAcceptance`、`acceptanceAgent`、`acceptanceModel`、`acceptanceEffort`、`acceptanceRequest`。
- `Session` 加 `acceptance: { round; verdict; submittedAt } | null`，只有交过结论的验收会话才有。
- `plans.ts` 改名为 `items.ts`，旧文件保留一行重新导出：
  - `IssueItemType` 加 `'artifact'`；
  - `IssueItem` 加 `name: string | null`；
  - 版本加 `file: { mime; size; sha256 } | null`。
- 新增 `AcceptanceBatch`：

  ```ts
  { round; sessionId; verdict; submittedAt;
    report: ArtifactRef;
    files: ArtifactRef[] }
  ```

  `ArtifactRef` 是 `{ itemId; version; name; mime; size }`。
- `AttentionReason` 和活动类型同步增加。

### 逻辑变动

**Server**

- 新文件 `domain/acceptance.ts`：
  - `requestAcceptance(tx, session)`：
    - 检查：
      - Issue 未结束；
      - `isBlank(acceptanceCriteria)` 为假，并且开着 `autoAcceptance`；
      - 是主会话（`!isSuperseded`）；
      - `source !== 'acceptance'`。
    - 已有登记时，返回现有的那条。
    - 写 `issues.acceptanceRequest`，记 `acceptance_requested` 活动，推 `issue.updated`。
  - `cancelRequest(tx, issueId, cause)`：清掉登记，更新活动的 data。
  - `submit(tx, session, input)`：
    - 检查：`source === 'acceptance'`、这条会话还没交过、Issue 未结束、文件的数量和大小、MIME。
    - 在一个事务里写入：
      - 每个文件：按名字找 artifact item，没有就新建，然后加一个版本，再写 `issue_item_files`；
      - `acceptance_submissions`，`round` 取 `max + 1`；
      - `acceptance_submitted` 活动。
    - 推 `issue.item.updated` 和 `session.updated`。
  - `settleAfterTurn(tx, session)`：在验收会话的回合正常结束、空闲时调用。
    - 交过且通过：`setIssueStatus(…, { status: 'pending_acceptance' })`，触发 `acceptance_passed`；
    - 交过但不通过：触发 `acceptance_failed`；
    - 没交：触发 `acceptance_missing`。
  - `batches(tx, issueId)`：给「验收记录」用。
- `domain/sessions/service.ts`：
  - `handleEvent`：`result.idleSince` 出现，并且这条会话就是 `acceptanceRequest.sessionId` 时，排队调用 `startAcceptance(issueId)`。`startAcceptance` 走新建会话的内部函数：
    - `name: 'acceptance'`、`title: '按验收标准验收'`、`source: 'acceptance'`、`origin: 'acceptance'`；
    - Agent 配置是 Issue 的验收设置，没设置就用 Issue 的默认值；
    - 第一条消息用 `PromptService` 渲染；
    - `actions: ['append']`。
    - 启动成功或失败都清掉登记；失败时，验收会话照常是 `failed` 状态，可以重试。
  - 申请会话的回合以 error、interrupted、usage_limit 结束，或者会话 ended、failed：调用 `cancelRequest(…, 'turn_failed')`。
  - 回合结束时还有待回答的请求（`waitingForUser` 不为 null）：什么都不做，等下一次 `idleSince`。
- `domain/sessions/activity-events.ts`：`session.source === 'acceptance'` 并且是主会话时，`completed` 的回合结束改为调用 `settleAfterTurn`，不触发 `turn_end`。
- `domain/attention.ts`：
  - `PRIORITY` 和 `ACTIONS` 加三个原因，清除动作是 `['message', 'append']`。
  - `reasonStillApplies`：`acceptance_passed` 要求状态仍然是 `pending_acceptance`。
- `domain/categories.ts`：`setIssueStatus` 进入 `pending_acceptance` 时，类别移到 `in_review`，`typesAllowedFor` 里已经有这一条。之后的 `markIssueRunning` 把它带回 `in_progress`。
- `domain/prompts.ts`：
  - `DEFAULTS` 加 `acceptance`，默认是英文，内容按 PRD 列的那五步。
  - `templateValues` 加 `lastAcceptanceReport`：最近一批报告版本的 `content`。
- `domain/session-note.ts`：`{{cliUsage}}` 按会话加上验收命令：
  - 能申请的会话：多出 `vibench acceptance request` 的说明，以及什么时候申请。
  - 验收会话：多出 `vibench acceptance submit` 的说明。
  - 条件和 `requestAcceptance` 的检查一致，用同一个函数判断。
- `http/agent.ts`：
  - `POST /agent/v1/acceptance/request`：成功返回 `{ registered: true, requestedAt }`，已登记过返回 `{ registered: false, requestedAt }`。
  - `POST /agent/v1/acceptance/submit`：`multipart/form-data`，字段有：
    - `verdict`；
    - `report`：一个文件；
    - `files`：可以有多个；
    - `names`：JSON，原文件名到产物名的对应。
    - 用 Hono 的 `c.req.parseBody({ all: true })` 解析。超过限制返回 413 `artifact_too_large`；类型不允许返回 415 `artifact_type_not_allowed`；已经交过返回 409 `acceptance_already_submitted`；不是验收会话返回 403 `not_acceptance_session`。
- `http/app.ts`：
  - `DELETE /api/issues/:issueId/acceptance-request`：用户取消。
  - `GET /api/issues/:issueId/acceptances`：返回 `AcceptanceBatch[]`，最新的在最后。
  - `GET /api/issues/:issueId/items/:itemId/versions/:version/file`：返回文件，带 `Content-Type`、`Content-Disposition: inline`、`nosniff` 和 sandbox CSP。
  - Issue 的创建和修改接口：加上自动验收和验收 Agent 的字段，同样做 Agent 配置的预检。`autoAcceptance` 为 true 而验收标准为空时，返回 422。
- `domain/issue-items.ts`：
  - `listIssueItems` 和 `versionViews` 带上 `name` 和 `file`。
  - plan 相关的函数只找 `type = 'plan'` 的 item：`findPlanItem` 已经是这样，要确认其他地方也是。

**CLI（`apps/cli`）**

- `vibench acceptance request`：打印 Server 的回复。被拒绝时打印原因，以非零状态退出。
- `vibench acceptance submit --verdict pass|fail --report <path> [--file <path>]... [--name <path>=<name>]...`：
  - 先在本地检查文件存在、数量、大小和扩展名，再上传。
  - 成功后打印「第 N 次验收的结论已提交」。
- 以上命令加进 M2 的帮助信息。

**Web**

- `pages/IssueFormPage.tsx`：开关「完成后自动验收」和验收 Agent 选择器（复用 `AgentSelector`，多一个「与 Issue 相同」选项）。验收标准清空时，开关自动关闭并禁用。
- `features/workbench/SessionBar.tsx`：
  - 验收会话按 `session.acceptance?.verdict` 着色；
  - 有登记的会话显示「待验收」标记。
- `features/workbench/SessionCard.tsx`：
  - 有登记时显示「回合结束后开始验收」和「取消」；
  - 验收会话显示结论、第几次、报告第一段和缩略图。
- `features/workbench/SessionPane.tsx` 的 `SessionHeader`：验收会话显示完整报告（markdown）和产物列表。
- 新组件 `features/acceptance/AcceptanceRecord.tsx`：Issue 栏的「验收记录」。
  - 版本切换条：样式参照 `features/plan-review/VersionRail.tsx`，默认最新。
  - 报告、产物网格；会话链接，点击时设置网址的 `session` 参数。
  - 放在 `IssueColumn.tsx` 里 `IssueMeta` 的前面。
- 新组件 `features/acceptance/ArtifactViewer.tsx`：
  - 图片：灯箱放大；
  - 文本和日志：用等宽字体显示，超过 1 MB 时只显示开头，并给出下载链接；
  - PDF：在新标签页打开。
- `features/workbench/PendingAction.tsx`：三个新原因的卡片。
  - 「验收通过」复用 `use-lifecycle.ts` 里结束 Issue 的流程。
  - 「开返工会话」打开 `NewSessionDialog`，预先选好 `rework` 模板。
- `lib/attention.ts` 和 `lib/activities.ts`：新原因和新活动的文案。
- `app/queries.ts`：`useAcceptances(issueId)`。收到 `issue.item.updated` 里的 artifact 或者 `acceptance_submitted` 活动时，让它失效重读。
- Storybook 假 Server：登记、取消、开始、几种结论、批次和产物（用 `storybook/data/` 下的小图片）。

### 实施步骤

- [x] 1. **HTTP 契约**（单独提交）：Issue 和 Session 的新字段，`items.ts`，`AcceptanceBatch`，关注原因，活动类型。
- [x] 2. **Server 行为测试先行**，在 `apps/server/test/acceptance.test.ts`：
  - 申请的条件；登记；回合正常结束后开始验收；回合出错时取消；有待回答的请求时等待；用户取消。
  - 提交的检查；按名字归成产物，同名文件成为新版本；`round` 依次增加；交第二次被拒绝。
  - 回合结束时三种结论分别带来的状态和关注；之后发消息，状态回到 running。
  - 下载文件的响应头。
- [x] 3. **迁移**：按 `apps/server/AGENTS.md` 的做法先对拷贝演练；在 `test/migration.test.ts` 里断言已有 Issue 的 `autoAcceptance` 是 0。
- [x] 4. **Server 实现**：`acceptance.ts`、`service.ts` 的触发、`activity-events.ts`、`attention.ts`、提示词、会话说明、`agent.ts` 的两个接口、`app.ts` 的接口。
- [x] 5. **CLI**：两个命令，以及对假 Server 的测试，包括 multipart 的内容和本地检查。
- [x] 6. **Web**：Issue 表单、会话条和小卡片、会话栏、验收记录、产物查看、待处理区。每种状态写一个故事并加断言。
- [x] 7. **文档**：
  - `kb/docs/server-api.md`：验收的规则、几个接口、新错误码、新关注原因；
  - `kb/docs/storybook.md`；
  - AGENTS.md「原样发送」加上验收提示词（`origin: 'acceptance'`）；
  - `kb/todo.md`：「Agent 完成后提交验收材料」这一条打勾，把「自动返工加次数上限」作为新条目，问过用户再加；
  - MVP PRD 5.7「验收只由人完成」那一段后面，加一行指向本 spec 的说明。
- [x] 8. **实机验收**：按 `kb/docs/acceptance.md` 用 `pnpm stack`，对着真实的 claude 走 PRD 验收标准 2、6、7、9、10。
  - 验收 Agent 再用 Codex 跑一次，覆盖标准 12。
  - 子设备在线时补跑标准 13。
  - 截图存到 `tmp/<日期>-agent-acceptance/`。

### 测试与验证

| PRD 验收标准 | 怎么验 |
|---|---|
| 1 | Storybook：`IssueFormPage` 的开关；Server：`autoAcceptance` 为 true 而标准为空时返回 422 |
| 2–5 | `acceptance.test.ts`（申请、触发、取消）；实机看会话条和第一条消息 |
| 6、7、9 | `acceptance.test.ts`（结论的效果）；Storybook：`PendingAction` 的三种卡片；实机走一遍 |
| 8 | `acceptance.test.ts`；CLI 的测试（本地检查） |
| 10、11 | Storybook：`AcceptanceRecord` 的版本切换、`ArtifactViewer`；`acceptance.test.ts` 的批次接口 |
| 12 | `acceptance.test.ts`：验收会话用的 Agent 配置；实机用 Codex 跑一次 |
| 13 | 实机，只在 Orbit 在线时做；不在线时在总结里写明没有做 |

`apps/e2e` 加一个场景：申请验收 → 验收会话 → 提交。真实的 claude 是否严格照提示词运行 CLI 不稳定，所以这个场景只断言 Server 一侧的状态变化，CLI 的调用由提示词明确指示（`kb/docs/e2e-scenarios.md` 同步登记）。

### 风险与待定

- **Agent 不按时申请或者忘了交**：靠会话说明和验收提示词来约束。漏申请时，用户可以在主会话里提醒它；漏交时，有「没有给出结论」的关注兜底。实机验收时要观察 Claude 和 Codex 各自会不会主动执行这两个命令。
- **验收会话改了代码**：只靠提示词约束。worktree Issue 可以在回合结束后的观测里看出来（领先的提交数或改动变化），但这一期不做检测，记录在 `kb/docs/server-api.md` 的「有意的简化」里。
- **数据库变大**：每一批最多 50 MB。实际使用一段时间后看 `dev.sqlite` 的大小，超过 1 GB 时考虑把文件迁到磁盘上（决策 5 里否决的那个做法）。
- **Hono 的 multipart 解析会把整个请求体读进内存**：按 50 MB 的上限，单用户可以接受。实现时在读请求体之前先检查 `Content-Length`，超过上限直接返回 413。
