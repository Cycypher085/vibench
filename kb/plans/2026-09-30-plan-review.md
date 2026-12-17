---
created: 2026-09-30
tags:
  - m2
  - plan-review
  - web
  - server
  - protocol
  - dispatcher
  - storybook
  - plan
---

# 任务说明：Plan 审阅，在独立页面上批注 plan、发回给 claude、执行 plan

> 执行者：两个 agent 同时在当前 checkout 的 master 上工作，不开 worktree，不开分支。
> - `plan-review-web`：Web 的 Plan 审阅页、时间线上的小卡片、Issue 页显示多条会话、故事、最后的验收走查。
> - `plan-review-server`：Server 的接口和多会话、迁移、协议和 Dispatcher 的一处小改（上报会话记录的路径）、对着真实 claude 的测试（Dispatcher 的驱动测试、`apps/e2e`）。
>
> 写这份说明的是 herdr tab `plan-review-plan`（Fable）。标明"用户决定"的是用户 2026-09-30 用提问工具定的，其余是我定的；你有依据认为我定错了，照你认为对的做，并在会话总结里写明。
>
> 开始前阅读：`AGENTS.md`；`kb/notes/2026-09-30-plan-review-requirements.md`（用户的原话）；`kb/notes/2026-09-30-clear-context-and-run-plan.md`（"执行"的依据）；PRD（`kb/plans/2026-09-28-mvp-prd.md`）5.2、5.6（本计划已按下面的决定改过）；`kb/plans/2026-09-29-question-card.md` 和两份会话总结（`私有归档·2026-09-29-question-card-*.md`），这次的做法照它们。
> - Web 另读：`kb/notes/2026-09-30-annotation-library-research.md`（全文，批注的库和坑都在里面）；`apps/web/README.md`、`kb/docs/storybook.md`、`apps/web/DESIGN.md`、`apps/server/README.md`「会话」。
> - Server 另读：`apps/server/README.md`、`kb/docs/dispatcher-protocol.md`、`kb/docs/claude-code-behavior.md`（E 组、F 组、H 组）；改协议前读 AGENTS.md「改协议先改示例消息」；进 `apps/dispatcher` 前读 `apps/dispatcher/AGENTS.md`；写联调场景前读 `apps/e2e/README.md`。

## 背景

提问卡片做完后，勾选 plan mode 的 Issue 能回答完提问，走到 claude 请求退出 plan mode（`ExitPlanMode`），然后停在那里：时间线上只能看 plan 的全文，没有批准、驳回的接口，用户只能打断（`kb/known-issues.md`「claude 请求退出 plan mode 时，用户无法批准或驳回」）。

两件已经查清的事决定了这次的做法：

- **驳回就是把批注发给 claude。** 回调返回 `deny` 加 `message`，`message` 原样成为 `ExitPlanMode` 的工具结果，回合不结束，claude 改同一个 plan 文件后再次请求退出 plan mode（`kb/docs/claude-code-behavior.md` E10）。plan 全文在请求的 `input.plan` 里，与 plan 文件逐字相同（E7），路径在 `input.planFilePath`（E6）。
- **终端的"清空上下文并执行"不是在原会话里退出 plan mode，而是另起一个新会话。** 原会话停在 `ExitPlanMode` 上，新会话以最大权限启动，第一条消息是 `Implement the following plan:` 加 plan 全文加一句指向原会话记录的话（`kb/notes/2026-09-30-clear-context-and-run-plan.md`）。写计划时读了 Agent SDK 的类型定义和 Claude Code 2.1.283 的二进制：`PermissionResult` 只有 `allow`、`deny` 两种，终端里选这一项时对工具返回的就是不带理由的 `deny`，清空上下文、拼第一条消息、另起会话都是终端界面自己做的（`showClearContextOnPlanAccept`、`resetTrigger: "plan_mode_exit"`）。SDK 没有对应的办法，所以由 Server 结束规划会话、再启动一个新会话。

## 目标

用户在手机或电脑上：看到 claude 给出了 plan（时间线上一张小卡片）；打开独立的审阅页，读 Markdown 渲染的 plan，选中任意一段文字写批注，批注列在旁边；点"发送给 Claude"，批注连同整体意见拼成一段文字发给 plan mode 里的 claude，claude 改 plan 后再次请求退出 plan mode，出现新的小卡片，如此反复；觉得没问题时在 Issue 页上点"执行 Plan"，规划会话结束，新会话以最大权限开始执行。

## 已经定下的事

| 问题 | 决定 | 谁定的 |
|---|---|---|
| 时间线上怎么显示 plan | 只显示"有这样一个 plan 文件"的小卡片，不显示全文；点开是独立的审阅页 | 用户 |
| 批注的粒度 | 选中任意一段文字。PRD 5.6 原来写的"按块批注、不支持任意文本高亮"作废，PRD 已改 | 用户 |
| 批注的参考实现 | 照 `../reference-app`：`@recogito/text-annotator` 加现有的 react-markdown，搬它的定位、重锚、弹层、状态机；不要高亮，只要批注。细节见调研笔记 | 用户（参考它）、我（笔记里的取舍） |
| 执行 plan 的方式 | 相当于终端的 "Yes, clear context and bypass permissions"：结束规划会话，以最大权限另起新会话。不做"保留上下文并执行"，不改会话的 `planMode`，不在批准时带 `updatedPermissions` | 用户 |
| 一个 Issue 两个会话 | **一个 Issue 多条会话记录**：执行时新建一条 `sessions` 行，Issue 页按先后显示两段时间线。要去掉 `sessions.issueId` 的唯一约束，迁移要重建表（见"迁移"） | 用户 |
| 批注存在哪里 | 存进 Server：每一版 plan（每次 `ExitPlanMode` 请求）带自己的批注和整体意见，边写边保存；发送后随请求冻结成历史，旧版的审阅页只读 | 用户 |
| 整体意见 | 有。审阅页上一个可以不填的输入框，发出的文字里放在逐条批注之前 | 用户 |
| 手机上的布局 | 正文加底部弹层：选中文字后弹"批注"按钮，输入在底部弹层里；已批注的文字在正文里有标记，点标记在底部弹层里看、改、删；顶部一个按钮显示批注数量，点开是全部批注的列表。宽屏才是右侧侧边栏 | 用户 |
| "执行 Plan"按钮 | 只在 Issue 页的小卡片上。审阅页顶部只有"发送给 Claude" | 用户 |
| 执行时附一句话 | 不做。终端里的 `User feedback on this plan: …` 不搬 | 用户 |
| 分工 | 照上次：两个 agent 在 master 上同时做；Web 先在 Storybook 里做出审阅页和小卡片，用户确认样式后再接进页面 | 用户 |
| live | 暂时不考虑。开发和试用都在 dev 组上，不写发布到 live 的步骤，不考虑 live 的稳定性。AGENTS.md 里不读 `.live/`、不删它的规则照旧 | 用户 |
| plan 的内容从哪里来 | 直接用请求的 `input.plan`，不再 `fs.read`。E7 实测两者逐字相同，用 `input.plan` 不依赖 Dispatcher 在线。`planFilePath` 只用来显示 | 我 |
| 发给 claude 的引用是什么 | 用户选中的、**页面上显示的文字**（渲染后的纯文本），不是 Markdown 源码。选区落在渲染后的 DOM 上，反推源码不可靠；claude 自己写的 plan，引用显示文字它找得到 | 我 |
| 发给 claude 的文字不加英文前缀 | 驳回理由就是整体意见和批注，不加"The user doesn't want to proceed…"那一句。这是 `ExitPlanMode` 的工具结果，claude 知道上下文；提问卡片加那句是为了照终端的格式，plan 这里终端的格式（`deny` 的 `feedback`）没有录到，不猜 | 我 |
| 执行的第一条消息 | 照终端逐字：见"两边共同遵守的约定"。指向规划会话记录的那句需要会话记录文件的路径，由 Dispatcher 在 `session.started` 里上报（协议加一个可选字段） | 我 |
| 谁能被恢复、发消息 | 只有 Issue 最新的那条会话。旧会话（执行后的规划会话）返回 409 `session_superseded` | 我 |
| 工作区写锁 | PRD 5.3 说批准 plan 时申请写锁，属于 M4 的调度，这次不做 | 统筹会话、我 |
| Issue 的状态 | 不变：规划和执行期间都是 `running`。回合结束后 Issue 仍显示运行中是已知问题，这次不碰 | 我 |
| 协议 | 只加一个可选字段 `session.started.transcriptPath`。`session.answer` 的 `deny`、`session.stop`、`session.start` 现有的都够用 | 我 |

## 两边共同遵守的约定

两个 agent 同时开工，Web 先对着假 Server 做。所以接口和规则在这里定死，要改先告诉统筹会话。

### 数据：一版 plan 就是一个 `ExitPlanMode` 请求

时间线上 `toolName` 为 `ExitPlanMode` 的 `request` 条目就是一版 plan。它的 `input.plan` 是全文，`input.planFilePath` 是路径。每一版有自己的批注。条目多两个字段：

```ts
interface Annotation {
  id: string;        // Web 生成，条目内唯一
  quote: string;     // 选中的文字，页面上显示的原样
  start: number;     // 在可标注文本里的字符偏移，规则见调研笔记第 2 节
  end: number;       // end > start
  comment: string;   // 用户的评论，原文；不能为空或只有空白
  createdAt: string;
  updatedAt: string;
}

// request 条目（toolName 为 ExitPlanMode）新增：
review?: { annotations: Annotation[]; comment?: string };   // 还没发出的批注和整体意见，等待中时可改
answer?:                                                    // 已回答时才有
  | { kind: 'revise'; annotations: Annotation[]; comment?: string }   // 发给了 claude
  | { kind: 'execute'; sessionId: string };                           // 执行了，sessionId 是新会话
```

- `review` 是工作中的草稿，用户每改一次 Web 就整份保存。发送或执行之后 `review` 删掉，内容进 `answer`。
- `answer` 对提问仍是原来的 `{ answers, comment? }`。Web 按 `toolName` 分辨形状。
- 不改表结构：都在 `session_items.data` 这个 JSON 字段里。

### 接口

| 接口 | 请求 | 响应 |
|---|---|---|
| `GET /api/sessions/:sessionId/requests/:requestId` | — | `{ item }`，这个请求的条目。审阅页直接打开时用它取 plan 和批注 |
| `PUT /api/sessions/:sessionId/requests/:requestId/review` | `{ annotations: Annotation[], comment?: string }` | `200 { item }`。整份替换草稿，推送 `session.item.updated` |
| `POST /api/sessions/:sessionId/requests/:requestId/revise` | `{ annotations: Annotation[], comment?: string }` | `200 { item }`。发给 claude：驳回请求，理由按下面的模板生成 |
| `POST /api/sessions/:sessionId/requests/:requestId/execute` | — | `200 { issue, startError, item }`。结束规划会话，启动执行会话。`issue`、`startError` 的含义与启动接口相同（`apps/server/README.md`「启动的结果」） |

规则：

- 三个写接口只接受 `toolName` 为 `ExitPlanMode`、`state` 为 `pending` 的请求。提问返回 400 `invalid_request`；已回答、已作废、或者另一次 `revise`/`execute` 正在进行返回 409 `request_not_pending`（与提问相同）。
- `annotations` 的校验（不符合返回 400，`message` 里写明哪一处）：`id` 不重复；`quote` 非空；`0 <= start < end`；`comment` 不能为空或只有空白，判断规则与现有的相同（`apps/server/README.md`「约定」）；`comment`（整体意见）不写就不要带这个字段，带了就不能只有空白。`PUT …/review` 允许 `annotations` 为空数组（用户删光了）。`revise` 要求至少一条批注或写了整体意见。
- 长度：每条 `comment` 和整体意见各不超过 8192 个字符（沿用提问卡片的上限）；拼出来的驳回理由不超过 64 KiB。Claude Code 对驳回理由有没有上限没有测过，这只是先挡住。
- 通过的内容原样保存、原样发送，不裁剪首尾空白。`quote` 是 plan 的文字，不是用户写的，拼进引用块时按下面的规则整理。
- 错误的 code 沿用现有的：会话或请求不存在 404 `not_found`；会话的进程不在了 409 `session_not_running`；Dispatcher 离线 503 `dispatcher_offline`；命令超时 504；`revise` 时 Dispatcher 已经没有这个请求 409 `request_not_found`，条目变为 `cancelled`。失败时条目仍是 `pending`，草稿还在，可以再试。
- 同一个请求同时 `revise` 两次、或 `revise` 和 `execute` 同时，只有先到的一次发出，另一次 409。做法照 `answering` 那个集合。

### 发给 claude 的驳回理由（`revise`）

Server 按请求原来的 `input` 和提交的内容生成 `session.answer` 的 `decision`：`{ behavior: 'deny', message }`，不带 `interrupt`，回合继续。`message` 按下面的模板：

```
{整体意见原文}

> {第 1 条批注的引用，第一行}
> {第 1 条批注的引用，第二行}
{第 1 条批注的评论原文}

> {第 2 条批注的引用}
{第 2 条批注的评论原文}
```

- 整体意见在最前面，后面空一行；没写就从第一条批注开始。
- 批注按 `start` 从小到大排。每条是引用块加评论，条与条之间空一行。
- 引用块：`quote` 按 `\n` 拆行，去掉开头和结尾的空行，每行去掉末尾的空白，然后每行前面加 `> `（空行写成 `>`）。选区跨段落、跨列表项时 `quote` 里会带上块之间的换行，这样处理后是几行引用，不会出现空的引用行。
- 评论紧跟在引用块的下一行，原文原样，里面的换行保留（多行评论就是多行）。
- 整体意见和评论都是用户写的内容，一个字都不改，首尾空白也在。`message` 整体不加结尾换行。

用户写的内容原样发送这条规则（AGENTS.md）要多写一处：Server 把整体意见和各条批注拼成驳回理由。这一处和下面的第一条消息都由统筹会话写进 AGENTS.md，你们不要动它。

### 执行（`execute`）

顺序：

1. 请求必须是等待中的 `ExitPlanMode`，规划会话在运行，Dispatcher 在线。
2. 先把请求记为已回答：`state: 'answered'`，`answer: { kind: 'execute', sessionId }`（新会话的 id 此时已经生成），删掉 `review`，推送。**先记再停**，因为停进程时 Dispatcher 会上报 `session.request_cancelled`，已回答的请求不会被它改成作废（现有规则）。
3. `session.stop` 规划会话。成功时 `session.ended(stopped)` 已经入库，规划会话 `ended`。`session_not_found` 当作已经停了。其他失败：请求改回 `pending`（`answer` 删掉，`review` 放回去），返回错误。
4. 新建一条 `sessions` 行：`issueId` 相同，`previousSessionId` 指向规划会话，`planMode: false`，`prompt` 是下面拼出的第一条消息，`status: 'starting'`，其余照 `prepareStart`。时间线上第一条是这段消息的 `user_message`。用 `session.start` 启动，`planMode: false`，不带 `resumeClaudeSessionId`，`firstSeq` 不带（新会话从 1 开始）。
5. 响应、失败处理照 `launch`：启动失败时新会话 `failed`、Issue `error`，用户可以在新会话上重试；规划会话已经结束，不会回去。

第一条消息（逐字，与 2026-09-30 的实验记录 `~/.claude/projects/-Users-alice-Code-demo-app/881b4917-7508-40c5-a0ec-7e6417292bac.jsonl` 第一条用户消息一致，写计划时核对过）：

```
Implement the following plan:

{input.plan 原文，它本身以换行结尾}

If you need specific details from before exiting plan mode (like exact code snippets, error messages, or content you generated), read the full transcript at: {规划会话记录的绝对路径}
```

- 拼接：`'Implement the following plan:\n\n' + plan + '\n\nIf you need … at: ' + path`。plan 以换行结尾时，plan 和最后一句之间就是空一行；结尾没有换行。
- 路径来自规划会话的 `sessions.transcriptPath`（下面的协议改动）。旧的会话没有这个值时省略最后一句和它前面的空行，消息以 plan 结束。
- 这段文字是 Server 拼的，属于"原样发送"的第三处拼接，plan 原文一字不改。

### 多条会话

- `sessions.issueId` 不再唯一，加索引 `(issueId, createdAt)`；新列 `previousSessionId`（可空，引用 `sessions.id`）、`transcriptPath`（可空）。
- `IssueView` 加 `sessions: SessionView[]`，从旧到新；`session` 仍在，是最新的那条，Web 现有的代码不用改。`SessionView` 加 `previousSessionId: string | null`。
- 发消息、打断、恢复只对最新的会话开放：对旧会话返回 409 `session_superseded`（新的 code，写进 README 的错误表）。`startIssue` 里"已有会话"的判断改成看最新的那条。
- `reconcile`、事件入库按会话 id 走，不受影响。

### 迁移（用户要求：不能丢数据，必须可恢复）

`issueId` 的唯一约束是内联在 `CREATE TABLE` 里的（`drizzle/20260928093955_tired_firebird/migration.sql` 第 83 行），SQLite 去不掉，drizzle-kit 会生成重建表的迁移（建 `__new_sessions`、拷数据、`DROP TABLE sessions`、改名）。危险在于 `openDatabase` 先 `PRAGMA foreign_keys = ON` 再 `migrate`，而 `session_events`、`session_items` 引用 `sessions` 且 `ON DELETE CASCADE`：外键打开时 `DROP TABLE sessions` 会先隐式 `DELETE`，级联删光两张表；`migrate` 在事务里执行，事务里设 `PRAGMA foreign_keys` 无效。

数据库里有进行到一半的会话（运行中、有等待中的请求、用户还要恢复的），这次迁移**一行都不能丢，而且出了问题要能原样恢复**。用户 2026-09-30 明确要求。做法是三层保护，缺一不可：

1. **迁移前自动备份**。`apps/server/src/db/client.ts` 的 `openDatabase`：文件数据库（不是 `:memory:`）有待执行的迁移时，先用 `VACUUM INTO '<数据库文件>.bak-<时间>-before-<迁移名>'` 备份一份完整的快照（WAL 里的内容也在里面），备份成功才执行迁移；备份失败就抛错，Server 不启动。日志打印备份的路径。判断"有待执行的迁移"：比较 `drizzle/` 下的迁移和库里的 `__drizzle_migrations`，照 drizzle 自己的判断方式。备份文件不自动删除。
2. **迁移本身不会级联删除**。`migrate` 之前 `PRAGMA foreign_keys = OFF`，之后 `PRAGMA foreign_key_check`，有结果就抛错（此时库已经变了，靠第 1 步的备份恢复），通过后再 `PRAGMA foreign_keys = ON`。迁移 SQL 里 `INSERT INTO __new_sessions … SELECT … FROM sessions` 要列全所有旧列，新列 `previousSessionId`、`transcriptPath` 为 NULL。
3. **迁移后自检**。同一个函数里：迁移前记下 `sessions`、`session_events`、`session_items` 三张表的行数，迁移后再数一次，任何一张变少就抛错并在错误里写明备份的路径。

测试（先写，失败了再实现）：

- 用旧 schema 建库（照第一、二份迁移的 SQL），写入：一个 Issue；一条 `running` 的会话，带 `claudeSessionId`、`turnActive`、`lastSeq`；它的几条事件；时间线条目里有一条 `pending` 的 `ExitPlanMode` 请求和一条 `answered` 的提问。跑 `openDatabase`，断言：三张表逐行内容与迁移前相同（新列除外）；`foreign_key_check` 为空；备份文件存在，用它打开能读出迁移前的全部数据。
- 故意让自检失败（例如测试里注入一个会删行的迁移），断言抛错、错误里有备份路径、备份完好。
- **用真实数据演练**：把 `apps/server/data/dev.sqlite`（连同 `-wal`、`-shm`，或者先 `VACUUM INTO` 出一份）拷到 `tmp/2026-09-30-plan-review/rehearsal/`，对拷贝跑 `openDatabase`，核对三张表的行数、每条会话的 `status`、`claudeSessionId`、`lastSeq`、等待中的请求都与迁移前一致。用户自己在等的那个 plan mode 会话（claude 会话 `14a1fb06-045b-4f53-8d79-b9120a522899`）要在里面，状态仍是运行中，`ExitPlanMode` 请求仍是等待中。核对结果写进会话总结。

放进 dev 组的顺序：

- **dev 组的 Server 改了代码会自动重启并执行 `drizzle/` 下的迁移**，用的是 `apps/server/data/dev.sqlite`。所以迁移文件和 `client.ts` 的三层保护、上面的测试和演练都通过之后，才把迁移文件放进 `drizzle/`；之前在别处写，不要把写了一半的文件留在那里。
- 放进去之前再手工备份一次：`sqlite3 apps/server/data/dev.sqlite "VACUUM INTO 'tmp/2026-09-30-plan-review/dev.sqlite.before-migration'"`，并确认能打开。
- 放进去之后看 dev 组 Server 的日志（备份路径、迁移成功），打开 Issue 页，确认会话记录、用户那个等待中的 plan 都在；Dispatcher 重连后那条会话仍是运行中（Dispatcher 的 `hello` 里有它，`reconcile` 按会话 id 匹配）。
- **恢复办法**写进 `apps/server/README.md`「开发」：停掉 Server，用备份文件替换数据库文件（同时删掉旧的 `-wal`、`-shm`），把代码退回迁移之前，再启动。
- dev 组里有用户自己的 plan mode 会话在等（`kb/notes/2026-09-30-plan-review-requirements.md`）：**不要重启 dev 组的 Dispatcher，不要替用户回答它**。Server 重启没关系，进程在 Dispatcher 手里。

### 协议和 Dispatcher：会话记录的路径

`session.started` 的 payload 加可选字段 `transcriptPath`（绝对路径）：claude 自己的会话记录文件，`<配置目录>/projects/<目录名>/<claude 会话 ID>.jsonl`，规则见 `kb/docs/claude-code-behavior.md` H1（配置目录是 `CLAUDE_CONFIG_DIR`，没有就 `~/.claude`；目录名是 `cwd` 把字母和数字以外的字符都换成 `-`），`apps/e2e/src/transcript.ts` 里已经有同样的实现。Dispatcher 按这条规则算出来上报，不读文件；Server 存到 `sessions.transcriptPath`。

- 按 AGENTS.md 的顺序改：`packages/protocol/fixtures/valid/event.session.started.json` 加上这个字段并加测试 → zod 定义 → `pnpm gen:schema`。旧的 Dispatcher 不带这个字段也合法（兼容规则）。协议和 Dispatcher 的改动各自单独提交，提交说明写明原因。
- Dispatcher 的驱动测试（真实 claude）加断言：第一回合结束后 `transcriptPath` 指向的文件存在，并且里面的会话 ID 就是它。`kb/docs/claude-code-behavior.md` H1 的依据加上这条。

### 审阅页的地址

`paths.planReview(sessionId, requestId)` = `/sessions/:sessionId/plans/:requestId`。页面用 `GET /api/sessions/:sessionId` 取 Issue id（返回键和标题）、用上面的 `GET …/requests/:requestId` 取条目，再订阅这个会话的推送，条目更新时跟着变。

## 测试数据

真实数据在 `tmp/2026-09-30-plan-review/sources/`（`tmp/` 不进仓库），由第一个动手的 agent 固化，都带 `source` 字段写明来源：

| 文件 | 从哪里取 | 用途 |
|---|---|---|
| `exit-plan-mode.json` | dev 组里用户自己的 plan mode 会话，`~/.claude/projects/-Users-alice-Code-vibench/14a1fb06-045b-4f53-8d79-b9120a522899.jsonl` 最后一行（第 115 行）的 assistant 消息里 `name` 为 `ExitPlanMode` 的 `tool_use` 块：记下 `toolUseId`、`timestamp`、整个 `input`（`plan` 8650 字、131 行，含标题、表格、代码、列表；`planFilePath` 是 `~/.claude/plans/issues-issue-eventual-lemon.md`）。写计划时核对过 `input.plan` 与文件逐字相同 | 审阅页和小卡片的故事，选区和偏移的测试，Server 拼驳回理由的测试 |
| `clear-context-first-message.json` | `~/.claude/projects/-Users-alice-Code-demo-app/881b4917-7508-40c5-a0ec-7e6417292bac.jsonl` 第一条 `type` 为 `user` 的记录：`message.content`（全文）和 `planContent` | Server 拼第一条消息的测试：用 `planContent` 和记录里的路径拼出来，要与 `content` 逐字相同 |

- 用脚本取（放 `tmp/2026-09-30-plan-review/`），照 `tmp/2026-09-29-question-card/sources/` 的样子。各模块把需要的那份拷进自己的目录（`apps/web/src/storybook/data/`、`apps/server/test/fixtures/`），保留 `source` 字段。两份拷贝是有意的。
- 批注没有真实数据，手写：至少一条在段落中间、一条跨两个列表项（`quote` 里带换行）、一条评论是多行的、一条评论带首尾空白。文件名或 `source` 里写明是手写的。

## Web（`plan-review-web`）

### W1：审阅页和小卡片，先在 Storybook 里做（做完停下来等用户确认）

1. **装库**：`pnpm add @recogito/text-annotator`（4.2.x，会带上 `@annotorious/core`）。单独提交。不装 streamdown、floating-ui。
2. **先写逻辑的行为测试**（`apps/web/test/`，用真实的 plan 和手写的批注），覆盖：
   - 从条目读出 plan、批注、整体意见，`answer` 的两种形状，形状不认识时分辨出来；
   - 可标注文本和偏移：`annotatableText` 的规则（从调研笔记搬来），一条批注的 `quote` 与 `text.slice(start, end)` 相同；按 quote 重锚（精确 → 最近的出现 → 空白折叠 → 未定位），未定位的要有标记；
   - 批注列表的排序、增删改，草稿变成 `PUT …/review` 的请求内容；
   - 能不能发送（至少一条批注或整体意见；评论只有空白时那一条不能保存）；
   - 小卡片显示成哪一种：等待中、已发送 N 条、已执行、已作废。

   逻辑放在 `src/lib/plan-review.ts`（纯函数）和 `src/lib/annotation-text.ts`。
3. **审阅页**（`src/pages/PlanReviewPage.tsx`，`src/features/plan-review/`）：
   - 顶栏：返回 Issue 页，标题是 plan 的第一个标题（没有就"Plan 审阅"），右边一个铭牌是状态（等你审阅 / 已发送 / 已执行 / 已作废）。等待中时顶栏下面一行操作条："发送给 Claude"按钮，写明发出什么："发送 3 条批注""发送整体意见和 3 条批注""发送整体意见"；一样都没有时不可用。
   - 正文：`react-markdown` + `remark-gfm` 渲染 `input.plan`，样式用现有的 `.md`。正文容器照调研笔记：`className` 是常量，库的覆盖层挂在容器末尾，弹层和标记带 `not-annotatable`；`mix-blend-mode` 和 `::selection` 的覆盖、`captureDocumentScrollListeners`、不注册 `clickAnnotation`、plan 内容变化时重建实例并重锚，笔记第 9 节的每一条都照做。深色模式下标记要看得见。
   - 已批注的文字在正文里有标记（细的下划线加淡底色，颜色从 `DESIGN.md` 的色板里取）。点标记打开这条批注。
   - **宽屏**（960 像素以上，实际的断点你定，汇报时说明）：正文左、侧边栏右，侧边栏上方是整体意见的输入框，下面是批注列表，按 `start` 排序，每条显示引用（最多两行）和评论，可以改、删；点一条正文滚到那里。选中文字后在选区下方直接弹出输入框（textarea、取消、保存），保存后批注出现在侧边栏。
   - **手机**（用户决定）：只有正文。选中文字后在选区附近弹"批注"按钮，点了在底部弹层（shadcn 的 Drawer 或 Sheet，输入法弹出时输入框要在可见范围）里写评论；点正文里的标记，底部弹层显示这条批注，可以改、删。顶栏的操作条上一个按钮"批注 3"，点开是底部弹层里的全部批注列表，整体意见的输入框在列表最上面；点一条关掉弹层、正文滚到那里。系统的选区菜单会和"批注"按钮抢位置，按钮放在选区下方，与系统菜单错开，真机上再看。
   - **草稿**：每次改动后 500 毫秒内 `PUT …/review` 整份保存，操作条上有"已保存 / 保存中… / 保存失败（原始错误）"。打开页面时以 Server 上的为准。同一个人在两台设备上改，后保存的覆盖先保存的，不合并。
   - **发送**：点"发送给 Claude"后按钮变"发送中…"不能重复点；成功后页面变只读，操作条写"已发送给 claude，它在改 plan"，并给一个回 Issue 页的链接；失败显示错误码和原始错误文本，草稿还在。发送后这个会话的推送里出现新的 `ExitPlanMode` 请求时，操作条上出现"新的 plan 已到，打开"。
   - **只读**（已发送、已执行、已作废）：正文和标记照常显示，批注不能改；`answer.kind` 为 `execute` 时操作条写"已执行，新会话见 Issue 页"。
   - 移动优先，390 宽下 8650 字的 plan（含表格和代码块）要好读，表格横向滚动不撑破页面。样式按 `apps/web/DESIGN.md`。
4. **小卡片**（`src/features/timeline/PlanCard.tsx`，替换现在 `RequestEntry` 里 `ExitPlanMode` 的全文显示）：
   - 标题"claude 给出了 plan"（第二版起"claude 改好了 plan"，看这个会话里前面有没有已回答的 `ExitPlanMode`），铭牌是状态，灯白色（等你审阅）。
   - 内容：plan 的第一个标题、`planFilePath`（等宽、截断）、行数；有草稿时"3 条批注还没发送"。
   - 按钮：等待中时"打开审阅"（链接）和"执行 Plan"。"执行 Plan"两步确认：第一次点变成"确认执行：结束规划，清空上下文，以最大权限开始"，再点才发 `POST …/execute`；点别处或几秒后恢复。执行中按钮不可用；失败显示错误码和原始错误文本。
   - 已回答时只读：`revise` 显示"已发送 3 条批注"和"查看"；`execute` 显示"已执行"和"查看"；已作废显示"已作废"和"查看"。
5. **假 Server**（`src/storybook/fake-server.ts`）实现四个接口和多条会话：`review` 保存并推送；`revise` 后条目变为已回答，claude 回一句"改好了"，同一个会话里出现新的 `ExitPlanMode` 请求（plan 是原文加一行"（第二版）"），回合继续；`execute` 后规划会话 `ended`，Issue 多出一条新会话，第一条 `user_message` 是按上面模板拼的（假 Server 可以拼，它不是"发给 claude 的内容"，只是显示），claude 回一句。`server.received` 照旧记录发给 claude 的文本；加 `server.receivedReviews`、`server.executed` 供故事断言。
6. **故事**：新组"会话/Plan 审阅"（审阅页，手机）、"会话/Plan 审阅（宽屏）"、小卡片放进"会话/时间线"。一种状态一个故事，每个都有 play 断言。至少：

   | 状态 | 要断言的 |
   |---|---|
   | 等待审阅，没有批注（真实 plan） | 正文渲染出标题和表格；"发送给 Claude"不可用 |
   | 选中一段文字（宽屏） | 弹出输入框；保存后侧边栏一条、正文一个标记；`PUT` 的请求内容里 `quote` 等于选中的文字 |
   | 选中跨两个列表项 | `quote` 带换行；侧边栏显示两行 |
   | 手机：选中后的"批注"按钮和底部弹层 | 保存后顶栏"批注 1"；点开列表，点一条正文滚到位 |
   | 改、删一条批注 | `PUT` 的内容跟着变 |
   | 写了整体意见 | 按钮文字变；`PUT` 的内容里有原文，首尾空白在 |
   | 评论只有空白 | 不能保存 |
   | 打开时 Server 上已有草稿 | 列表和标记都在 |
   | 一条批注的 quote 在正文里找不到（手写数据） | 显示为未定位，其他照常 |
   | 发送中、发送失败（409 已作废、503 离线） | 按钮不可用；错误原文；草稿还在 |
   | 已发送 | 只读；"新的 plan 已到"出现（假 Server 推送后） |
   | 已执行、已作废 | 只读 |
   | 深色模式 | 标记看得见（截图） |
   | 小卡片：等待中、有草稿、已发送、已执行、已作废 | 文案和按钮 |
   | 小卡片：执行的两步确认、执行失败 | 第一次点不发请求；失败原文 |

   故事里模拟选区的做法在调研笔记第 9 节第 12 条。
7. **截图**：每个故事浅色、深色各一张，手机 390×844、宽屏 1280×800，放 `tmp/2026-09-30-plan-review/w1/`。
8. **停下来汇报**：提交代码，在会话里汇报故事列表、截图目录、设计上拿不准的地方（断点、标记的颜色、手机上按钮的位置）。**用户确认样式之前不做 W2。**

### W2：接进页面（用户确认样式之后）

1. 路由加 `paths.planReview`；时间线上 `ExitPlanMode` 的请求改用小卡片；`RequestEntry` 只剩形状不认识的请求。
2. **Issue 页显示多条会话**：`issue.sessions` 从旧到新每条一个 `Register`，两段之间一条分隔："plan 已执行：上下文已清空，以最大权限开始了新会话"。操作区、"claude 在等你回答"、`working` 都只看最新的会话（`issue.session`）。旧会话的时间线默认折叠，只露最后一条和"展开规划阶段"。
3. 执行会话的第一条 `user_message` 很长（plan 全文），沿用时间线里长内容的折叠方式。
4. `src/storybook/scenes.ts` 加：plan 等待审阅、有草稿、已发送并有第二版、已执行（两条会话）。时间线、操作区、Issue 页的故事里用上。
5. Server 的接口完成后，在 dev 组里对着真实 claude 走一遍：建一个勾选 plan mode 的 Issue（描述让它直接给 plan，不提问），批注两条、写整体意见、发送，看第二版到达；再执行，看新会话开始改代码。不要碰用户自己的那个 plan mode 会话。
6. 验收走查：按 `kb/docs/acceptance.md`，这次改了 Server 的会话逻辑、协议和 Dispatcher，全部步骤都要走，用 `pnpm stack`。先在走查步骤里加第 15 步"审阅 plan"（批注、发送、核对 claude 收到的驳回理由全文；执行、核对新会话的第一条消息全文和权限模式），去掉「准备」里"不要让 claude 请求退出 plan mode"那条提醒，再按新的步骤走。记录放 `tmp/2026-09-30-plan-review/walkthrough/`。
7. 更新文档：`kb/docs/storybook.md`（新的组、假 Server 能演出什么）、`apps/web/README.md`、`apps/web/DESIGN.md`（审阅页和小卡片的规则）。

## Server（`plan-review-server`，与 W1 同时开始）

1. **先写行为测试**（`apps/server/test/`，用真实数据和 `test/support/harness.ts`），覆盖：
   - 迁移（见「迁移」：三层保护各自的测试，以及用 `dev.sqlite` 拷贝的演练）；
   - `review`：保存、推送、校验的每一种 400、对提问 400、对已回答 409；
   - `revise`：`message` 符合模板——整体意见在前、批注按 `start` 排、跨行引用每行都有 `> `、多行评论、带首尾空白的评论原样；没写整体意见时从批注开始；条目变为已回答并带 `answer.kind: 'revise'`、`review` 删掉；同时提交两次只发一次；Dispatcher 离线时仍是 `pending`；`request_not_found` 时变为 `cancelled`；
   - `execute`：拼出的第一条消息与 `clear-context-first-message.json` 里的 `content` 逐字相同；没有 `transcriptPath` 时的形式；先记已回答再停；`session.stop` 之后收到 `request_cancelled` 不改变已回答；新会话 `previousSessionId`、`planMode: false`、`prompt`；`session.start` 的 payload；停不掉时请求改回 `pending`；启动失败时新会话 `failed`、Issue `error`；
   - 多条会话：`IssueView.sessions` 的顺序，`session` 是最新的；对旧会话发消息、打断、恢复得到 409 `session_superseded`；执行会话中断后恢复以最大权限（`planMode: false`）；`startIssue` 看最新的会话；
   - `GET …/requests/:requestId`。
2. **实现**：
   - 迁移和 `client.ts`；schema 的两列和索引；
   - 四个接口；拼驳回理由和第一条消息的纯函数各一个模块（`src/domain/plan-review.ts`），规则写在开头的注释里；
   - `session.started` 入库时存 `transcriptPath`；
   - `apps/server/README.md`：接口表、`request` 条目的说明（`review`、`answer` 的两种形状，去掉"请求退出 plan mode 现在还只能看"）、错误表（`session_superseded`）、「会话」开头"一个 Issue 对应一个会话"改掉、`IssueView.sessions`。
3. **协议和 Dispatcher**（见「协议和 Dispatcher」）：示例消息和测试 → zod → `pnpm gen:schema` → Dispatcher 上报 → 驱动测试的断言。两个单独的提交。`kb/docs/dispatcher-protocol.md` 的 `session.started` 一节和"plan mode"一节跟着改（"plan 是否已经批准由 Server 记录……"那段改成：执行 plan 是新会话，规划会话不再恢复）。
4. **真实 claude 的测试**（`apps/dispatcher/test/sdk-driver.real.test.ts`，只加测试，不改 `src` 里除上报路径以外的东西）：
   - 驳回 plan 的用例（现有的「驳回 plan」）改用我们模板的 `message`（两条批注加整体意见），断言工具结果全文等于 `message`、`is_error` 为 true，第二次请求的 `input.plan` 反映了批注（记录，不断言措辞）；
   - 新用例：plan mode 的会话在 `ExitPlanMode` 等待时 `stop`，再用同一个 driver 以 `planMode: false`、prompt 为拼好的第一条消息启动新会话：`system/init` 的权限模式是 `bypassPermissions`，claude 直接改文件、没有请求许可，会话记录里第一条用户消息与 prompt 逐字相同。
   - `kb/docs/claude-code-behavior.md` 加条目（接着 E16 编号）：SDK 的 `PermissionResult` 没有清空上下文的办法，终端的实现是对工具返回 `deny` 后由界面另起会话（依据：本计划写作时读 SDK 类型定义和 2.1.283 二进制，"SDK 说明"一栏）；执行 plan 的新会话行为由上面的用例守着。第 2 节的覆盖表、开头的数字一并更新。整组连续跑 3 次，输出存 `tmp/2026-09-30-plan-review/driver/`。
5. **联调场景**（`apps/e2e`，PRD 的 S5）：勾选 plan mode 的 Issue，提示词让 claude 直接写 plan、不提问、plan 里带一个列表。通过 HTTP：`PUT` 两条批注（一条跨两个列表项）和整体意见 → `revise` → 断言 claude 会话记录里 `ExitPlanMode` 的工具结果全文等于模板、`is_error`；等到第二个 `ExitPlanMode` 请求 → `execute` → 断言：规划会话 `ended`、`endReason: stopped`，请求 `answered` 且 `answer.kind: 'execute'`；`issue.sessions` 两条，新会话 `planMode: false`；新会话记录的第一条用户消息与模板逐字相同、权限模式 `bypassPermissions`；claude 在新会话里改了文件（plan 让它建一个文件）。`apps/e2e/README.md` 的场景表跟着改。`check-transcripts` 和 `src/transcript.ts` 按 `issue.sessions` 检查每一条会话（这次由你改，Web 不碰 e2e）。
6. **`kb/known-issues.md`**：「claude 请求退出 plan mode 时，用户无法批准或驳回」删掉；新发现的简化另记（例如驳回理由的长度上限没有测过、旧会话不能恢复）。

W2 的第 5、6 步要等这里的第 2、3 步完成。完成后告诉统筹会话。

## 完成的标志

- 根目录 `pnpm test`、`pnpm typecheck` 通过。
- 审阅页和小卡片的每种状态都有故事和断言，截图在 `tmp/2026-09-30-plan-review/`，用户确认过 W1 的样式。
- 迁移的三层保护（自动备份、关外键、行数自检）都有测试；用 `dev.sqlite` 的拷贝演练过，结果写进会话总结；dev 组迁移后会话记录、用户等待中的 plan 都在，备份文件留着。
- Server 的行为测试通过；真实 claude 的新用例连续 3 次通过；`pnpm e2e` 通过。
- 验收走查通过，记录在 `tmp/2026-09-30-plan-review/walkthrough/`。
- 文档都已更新：`apps/server/README.md`、`apps/e2e/README.md`、`apps/dispatcher/AGENTS.md`（如有）、`kb/docs/dispatcher-protocol.md`、`kb/docs/storybook.md`、`kb/docs/acceptance.md`、`kb/docs/claude-code-behavior.md`、`kb/known-issues.md`、`apps/web/README.md`、`apps/web/DESIGN.md`。`AGENTS.md`、`kb/next-up.md` 由统筹会话改。
- 各写一份会话总结：`私有归档·2026-09-30-plan-review-web.md`、`私有归档·2026-09-30-plan-review-server.md`。
- 没有留下进程和 agent-browser 会话（`mac-dev-cleanup`）；真实 claude 测试的会话记录没有留在 `~/.claude/projects`。

## 不做

- "保留上下文并执行"、执行时附一句话、其他终端选项（auto mode、accept edits）。
- 用户指定文件的 plan（PRD 5.6 的第二种来源，要 Side Agent 判断，M3）。
- 收件箱、通知、Side Agent 的补充内容、Session 上的 `waitingForUser`。
- 工作区写锁（M4）。
- plan 版本之间的 diff（PRD 第 8 节）。
- 引用 Markdown 源码（引用的是显示的文字）。
- 恢复已被执行会话取代的规划会话。
- 发布到 live。

## 两个 agent 同时在 master 上工作

- 只改自己负责的目录和文件。提交时 `git add` 写具体路径，不要 `git add -A`、`git commit -a`；提交前看一眼 `git status`，不要带上对方的改动。协议和 Dispatcher 的改动由 Server agent 做，单独提交。
- 两边都会改 `kb/known-issues.md`：Server 删"无法批准或驳回"那一条，Web 只加自己发现的新条目。改之前重新读一遍文件。
- dev 组（4620、4621）是共用的，里面有用户自己在等的 plan mode 会话：不重启 dev 组的 Dispatcher，不替用户回答。真实 claude 的测试和 `pnpm e2e` 用它们自己的临时环境。
- Storybook：本机 4610 的 `storybook` 组在运行就直接用；没有运行时在 `apps/web` 里 `pnpm storybook -p <空闲端口>`，不要为此启动或停止 process-compose。
- 只提交，不 push，不开分支。
- 不读 `.live/`，不删它，不 `pnpm live down`，不重启 live 的 dispatcher。live 本身这次不用管。

## 做完之后

- 统筹会话改 `AGENTS.md`「用户写的内容原样发送」：拼接变成四处（验收标准；提问的驳回理由；plan 的驳回理由；执行 plan 的第一条消息）。
- 统筹会话改 `kb/next-up.md`：M2 剩下收件箱、决策记录的展示、ntfy 通知。
- 用户自己那个在 dev 组里等着的 plan（看板）可以用这次的功能审阅和执行了。
- 下一个可能的改进（不在这次）：审阅页显示两版 plan 的差异；批注引用 Markdown 源码；plan 文件被用户在终端里改过时以 `fs.read` 为准。

## 相关

- `kb/notes/2026-09-30-plan-review-requirements.md`：用户的需求和统筹会话查清的事。
- `kb/notes/2026-09-30-clear-context-and-run-plan.md`：终端"清空上下文并执行"的实测。
- `kb/notes/2026-09-30-annotation-library-research.md`：批注实现的调研。
- PRD 5.2、5.6、5.9；`kb/docs/claude-code-behavior.md` 的 E6、E7、E10、H1。
