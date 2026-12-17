---
created: 2026-10-26
tags:
  - plan
  - acceptance
  - artifacts
  - agent-cli
  - prompts
---

# 每条会话都能自我验收，产物按路径保存

后续：[做完后自动开启 Code Review 和验收](2026-10-26-follow-up-sessions.md) 依赖本 plan。前作：[Agent 验收与验收产物（M3）](2026-10-23-session-naming-and-acceptance/agent-acceptance.md)。

## PRD

### 背景

- 现在只有专门的验收会话能把结论、报告和截图交到 Issue 上。要走到这一步，先得填验收标准、打开「完成后自动验收」，再由会话申请验收，开出验收会话。
- 大多数 Issue 不填验收标准。dev 上的 26 个 Issue 一个都没填，所以一条验收记录、一个产物都没有。Agent 按用户的习惯做完自己的验收后，截图和报告存在项目的 `tmp/` 下，只留在本机，网页上看不到。
- 这个功能的目的，是让用户不在电脑前时，能通过远程访问网页看到这些文件。
- 「验收标准」只拼在第一条消息后面，后面开的会话看不到它；Issue 启动后也不能再改。
- 产物整个存进数据库，单个最多 10 MB，一批 50 MB。如果每条会话都交，库会很快变大。

### 目标

- 除了 plan mode，每条做事的会话都知道什么时候、怎么把结论、报告和文件交到 Issue 上，交上去的东西在网页上能看到。
- 数据库只存结论、文件路径和小文件的内容。大文件在查看时，从它所在的设备上读。
- 「验收标准」改为选填的「额外验收要求」，只在需要额外的交付物或检查时填写。

### 功能与交互

#### 哪些会话会自我验收

| 会话 | 带不带自我验收说明 |
|---|---|
| 启动 Issue 的会话，没开 plan mode | 带 |
| 启动 Issue 的规划会话（plan mode） | 不带 |
| 执行 plan 的会话 | 带 |
| 在会话条上新建的会话，包括返工 | 带；新建时打开了 plan mode 的不带 |
| 合并会话 | 不带 |
| 验收会话 | 不带，它照旧交验收结论 |
| 找总结的 Side Agent | 不带 |

- 说明在会话创建时写下，之后重试和恢复都沿用这一份。已经开过的会话不补。
- Issue 开着「完成后自动验收」时，说明里写的是申请独立验收，不写自我验收。见「和完成后自动验收的关系」。

#### 验收怎么做

自我验收说明和验收会话的第一条消息（提示词页的「自我验收」和「验收」）默认都按这个做法写。重点是先理解、再检查，最后审视证据：

1. **先理解需求和设计**：读 Issue 的原始需求，也就是描述和额外验收要求；再读这次工作依据的 plan：最新一版的全文，以及各版的批注和用户的决定。看改动之前，先弄清用户要的是什么、设计上定了什么。
2. **再对照改动检查**：读做事的那条会话的记录和总结，看实际的改动，也就是这个 Issue 的提交。逐条对照需求和 plan，看有没有漏做、有没有偏离 plan、有没有做了没要求的事。需要时跑测试、启动应用、截图。
3. **审视产出的证据**：截图和文件产出之后，逐个打开看一遍，判断它们展示的内容是否真的符合最初的需求和设计。页面打开了、命令执行成功了，不等于需求满足了。证明不了需求被满足的截图不算证据，对应的那一条记为不满足或无法确认。
4. **报告逐条写**：需求和 plan 里的每个要点，都写明是否满足、依据是哪个文件、在里面看到了什么。全部满足才算通过。

#### 自我验收说明

- 放在会话的系统说明里，和会话说明在一起。它不是一条消息，时间线上看不到。
- 默认内容告诉 Agent：
  1. **什么时候验收**：Issue 的工作做完了，自己检查过，改动已经提交。
  2. **怎么验收**：按上面「验收怎么做」的四步。
  3. **交什么**：结论（通过或不通过）；一份 markdown 报告，逐条写明检查了什么、依据是什么；截图、日志等证据文件。
  4. **文件放在哪里**：放在 Issue 结束前不会被清理的地方，比如项目下的 tmp 目录。大文件交上去之后，网页仍从原路径读它。
  5. **用哪条命令交**：给出命令的完整路径。
  6. **额外验收要求**：有的话，原文附在后面，并说明交付物要满足它。
- 提示词页新增一项「自我验收」，可以修改。改动只影响之后新开的会话。

#### 交上结论之后

- 结论在这个回合结束时生效，效果与验收会话相同：
  - **通过**：Issue 进入待验收，看板移到 In Review。待处理区显示「验收通过了，等你确认」，附上报告的开头，有「验收通过」按钮。
  - **不通过**：Issue 保持进行中。待处理区显示「验收没通过」，有「开返工会话」。
- 一条会话可以交多次，每交一次，验收记录里就多一个版本。用户接着发消息让它改，改完再交，就是下一个版本。
- 同一个回合里交了几次，以最后一次为准。
- 一个回合没交结论，就按普通的回合结束处理，只出现「回合结束」的关注。「验收会话没有给出结论」只对专门的验收会话出现。
- 只有主会话能交，旧会话交会被拒绝，并说明原因。Issue 结束后也不能再交。
- 验收会话的规则不变：只能交一次。

#### 在网页上查看

- 会话条、小卡片、会话栏顶部、Issue 栏的「验收记录」，都和现在显示验收会话的方式一样。交过结论的普通会话，在会话条上也按结论着色。
- 「第几次验收」按 Issue 计数，不分是哪条会话交的。验收记录的每个版本写明是哪条会话交的。
- 打开一个文件时：
  - **交的时候存下了内容**（不超过 1 MB 的文件）：显示存下的内容，也就是交上来那一刻的样子。
  - **没存内容**（超过 1 MB 的文件）：由文件所在的设备从原路径读出来显示。
    - 正在读：显示加载中。
    - 文件在交上之后被改过：照样显示现在的内容，上方提示「这个文件在交上之后被改过，显示的是现在的内容」。
    - 文件已经不在了（被删除，或者 worktree 已回收）：显示「文件已经不在原来的位置」和原路径。
    - 设备离线：显示「设备离线，暂时读不到这个文件」，有「重试」。
- 缩略图也按这些规则显示，读不出来时显示文件图标和文件名。
- 网页只能打开交上来的文件，不能按任意路径读设备上的文件。
- 文件在哪台设备上就从哪台读。在子设备上运行的会话，交的文件从子设备读。

#### 文件类型与限制

- 现有类型之外，新增 HTML、SVG、CSV。现有类型是：png、jpg、gif、webp 图片，txt、log、md 文本，json，pdf。
- HTML 和 SVG 在页面里一个隔离的框中打开。脚本可以运行，但碰不到 Vibench 的登录状态和接口。也可以在新标签页里打开，同样是隔离的。CSV 按文本显示。
- 一次最多交 20 个文件，单个文件不超过 50 MB。报告必须是 markdown，不超过 1 MB。
- 文件超过限制或类型不对时，命令行在上传之前就报出具体原因。

#### 额外验收要求

- Issue 表单上的「验收标准」改名为「额外验收要求」，选填。说明文字是：Agent 默认会自己验收，交上报告和截图；只在需要额外的交付物或检查时填写，比如"写一份 HTML 报告"。
- 不再拼在第一条消息后面。它出现在三个地方：自我验收说明、验收会话的第一条消息、命令行查 Issue 的输出。
- Issue 启动后仍然可以修改，改动只影响之后新开的会话，已经开过的会话保留当时的说明。修改照常记进 Issue 活动。
- 原来显示「验收标准」的地方都改成新名字：Issue 页、手机页、第一条消息的预览、提示词页的变量说明、命令行的输出。

#### 和「完成后自动验收」的关系

- 开关保留，默认仍是关闭。打开它不再需要先填额外验收要求。
- 打开时，会话说明里写的是申请独立验收。回合结束后由验收会话检查，会话自己不交结论。
- 验收会话按「验收怎么做」检查，依据是 Issue 的描述、plan 和额外验收要求，不再按验收标准。
- [后续 plan](2026-10-26-follow-up-sessions.md) 会把这个开关改造成「做完后自动开启的会话」里的「验收」一项。

### 不做的事

- 视频这类需要边下载边播放的文件。
- 按任意路径浏览设备上的文件。
- 交上去之后修改或删除产物。
- 把已经存进库里的旧产物迁出数据库。
- 自动返工。
- 手机端的验收记录，维持现有的限制。
- 给已经开过的会话补上自我验收说明。

### 验收标准

1. 不开 plan mode 启动的 Issue，会话的系统说明里有自我验收说明和提交命令。plan mode 的规划会话没有，执行 plan 的会话有，合并会话没有。
2. 执行会话做完后，自己交上「通过」、报告和 3 张截图，其中 1 张超过 1 MB。回合结束后，Issue 进入待验收，待处理区出现「验收通过」按钮，会话条上那一块是绿色，验收记录里有「版本 1」。
3. 小于 1 MB 的截图交上之后，在设备上改掉或删掉原文件，网页仍然显示交上那一刻的内容。
4. 超过 1 MB 的截图：
   - 原文件没变时，正常显示；
   - 改过之后，显示新内容，并提示改过；
   - 删掉之后，提示文件已经不在；
   - 设备离线时，提示离线。
5. 交「不通过」时，待处理区出现「开返工会话」。在同一条会话里让它修好，再交「通过」，验收记录出现「版本 2」，Issue 进入待验收。
6. 普通会话的回合没交结论，只出现普通的回合结束关注。
7. 以下情况都在上传之前被拒绝，并说明原因：旧会话交、Issue 结束后交、超过 20 个文件、单个文件超过 50 MB、报告不是 markdown 或超过 1 MB、类型不对。
8. 交一个 HTML 文件：在页面里能打开，脚本能运行；里面的脚本读不到 Vibench 的登录状态，也调不了 Vibench 的接口。
9. Issue 表单上显示的是「额外验收要求」，不填也能启动，第一条消息里不再有它。启动后修改它：之后新开的会话，说明里是新内容；之前的会话不变。
10. 打开「完成后自动验收」不需要填额外验收要求。打开后，会话申请验收、开出验收会话、验收会话交上结论，流程与现在相同。
11. 在子设备上运行的会话交的大文件，从子设备读出来显示。
12. 提示词页上「自我验收」和「验收」的默认内容，都写着「验收怎么做」的四步。实机验收时，Agent 交上的报告确实是逐条写的：每条写明依据的文件和在里面看到的内容；没能证明的那一条，没有被算作满足。

## Tech Design

### 现状

- **会话说明与 CLI 用法**：
  - `domain/session-note.ts` 的 `composeSessionNote` 在会话创建时渲染 `session_note` 提示词，存进 `sessions.sessionNote`，重试和恢复沿用。调用点有两个：`domain/sessions/launch.ts` 的 `prepareStart`（启动）和 `prepareAppend`（执行 plan、合并、新建、验收）。
  - `{{cliUsage}}` 由 `domain/agent-access.ts` 的 `cliUsage(cli, acceptance)` 拼出：先是只读命令表，再按 `AcceptanceUsage`（`'request' | 'submit' | null`）追加申请或交结论的命令。
  - `session-note.ts` 的 `acceptanceUsage` 用 `acceptanceRefusal` 判断会话能否申请；`NoteSubject` 里没有 `planMode`。
- **第一条消息**：`domain/prompt.ts` 的 `composePrompt` 在描述后面拼 `\n\n验收标准：\n…`（MVP PRD 5.2）。`prepareStart` 和预览接口（`previewBody`）都走它，重试沿用 `existing.prompt`。
- **验收**（`domain/acceptance.ts`）：
  - `acceptanceRefusal` 要求有验收标准并打开 `autoAcceptance`。
  - `submissionRefusal` 只放行 `source === 'acceptance'`，并且只能交一次（`acceptance_submissions.sessionId` 唯一）。
  - `afterIdleTurn` 在主会话回合正常结束、空闲时调用：验收会话走 `settleAfterTurn`；申请了验收的会话什么也不做；其他会话触发 `turn_end`。调用点是 `sessions/activity-events.ts` 和 `SessionService.scheduleIdleCheck`。
- **产物存储**：
  - `issue-items.ts` 的 `addArtifactVersion`：版本的 `content` 存文本文件的原文，`filePath` 存交上来时的绝对路径，只用来显示；`issue_item_files.bytes` NOT NULL，存全部字节。
  - 一批的其他文件，靠 `issueItemVersions.sessionId === submission.sessionId` 找到（`acceptance.ts` 的 `artifactsOf`）。这依赖「一条会话一批」。
  - 限制：单个文件 10 MB，一批 20 个、合计 50 MB（`MAX_SUBMITTED_*`）。类型表是 `ARTIFACT_TYPES`，CLI 的 `apps/cli/src/submission.ts` 有一份同样的表。
- **读文件**：
  - `GET /api/issues/:issueId/items/:itemId/versions/:version/file`（`http/app.ts`）→ `IssueService.getItemFile` → `artifactFileResponse`（`http/artifact-file.ts`）。响应头有 `nosniff`、`Content-Security-Policy: sandbox`、`immutable` 缓存。
  - Web 的 `ArtifactViewer.tsx` 直接用 `<img src>` 和 `api.readArtifactText`（读到 `TEXT_LIMIT` 就取消）。
- **Dispatcher 读文件**：协议 v9 只有 `fs.read`，返回 UTF-8 文本，`maxBytes` 默认 1 MB（`packages/protocol/src/commands.ts`、`apps/dispatcher/src/commands/fs.ts`），只给找总结用（`summary.ts`）。
  - 单帧上限 `MAX_FRAME_BYTES = 16 MB`。
  - 设备离线时，`DispatcherGateway.sendCommand` 返回 `failed('dispatcher_offline')`，不抛异常。
- **Issue 的修改**：`domain/issues.ts` 的 `update`：已启动的 Issue 只接受 `ACCEPTANCE_SETTINGS` 里的字段；`checkAcceptance` 在没有验收标准时拒绝打开 `autoAcceptance`（422 `acceptance_criteria_required`）。
- **Web 表单**：
  - `lib/acceptance.ts` 的 `acceptanceForm()` 对新 Issue 默认 `wanted: true`，但没有验收标准时不生效。
  - `AcceptanceSettings.tsx` 和 `IssueFormPage.tsx` 的 `StartedSettings`（已启动的 Issue 只显示验收标准、改验收设置）都依赖 `canAutoAccept(criteria)`。
- **字段名**：`acceptanceCriteria` 出现在 67 个文件里（Server、`packages/http`、Web、CLI、e2e、假 Server）。活动数据里也有：`created` 的 data 带这个键，`edited` 的 `changes[].field` 是这个值。提示词变量 `{{acceptanceCriteria}}` 用在返工模板、验收提示词和会话模板变量表里。dev 库里没有用户改过的提示词和会话模板，也没有填过验收标准的 Issue。
- **CLI 兼容**：新版 CLI 必须能用旧 Server 的接口（`apps/cli/AGENTS.md`「版本号」）。POST 命令升级后不重跑。

### 方案

总体做法分四块：

1. **会话说明**：按会话类型生成：`AcceptanceUsage` 多一个 `'self'`，它的文字由新的提示词 `self_acceptance` 渲染，接在 `{{cliUsage}}` 里。用户改过的 `session_note` 模板不需要新增变量。
2. **提交**：放开到主会话。结论仍然在回合结束时生效，用 `acceptance_submissions.settledAt` 记录是否已经生效过。
3. **存储**：每个文件都记下设备、路径、大小和 sha256，不超过 1 MB 的才存字节。CLI 换一个新接口提交：只上传小文件的字节，大文件只交元数据。
4. **读取**：没存字节的文件，Server 通过两个新的 Dispatcher 命令（v10 的 `fs.stat`、`fs.readBytes`）分块读出、流式返回。另有一个状态接口，告诉网页文件是否还在、有没有改过、设备在不在线。

关键决策：

1. **自我验收的说明放进 `{{cliUsage}}`，文字来自独立的提示词 `self_acceptance`。**
   - 用户改过 `session_note` 的话，新增变量会被漏掉（变量只替换写到的地方）。`{{cliUsage}}` 已经承载申请和交结论两段，放在这里旧模板也能收到。
   - 否决的做法：在 `session_note` 里加 `{{selfAcceptance}}` 变量。改过模板的用户收不到。
2. **一条会话可以交多次；验收会话仍然只能交一次。**
   - 一批的文件改用关联表 `acceptance_files` 记录，不再靠 sessionId 推出。
   - 去掉 `acceptance_submissions.sessionId` 的唯一约束。
   - 否决的做法：给 `issue_item_versions` 加 `submissionId` 列。它和 `acceptance_submissions.reportVersionId` 互相引用，插入顺序绕不开外键。
3. **结论在回合结束时生效，用 `settledAt` 区分。**
   - 普通会话的回合正常结束、空闲、没有待回答的请求时，取它 `settledAt` 为 null 的提交里 round 最大的一条，按结论生效（与 `settleAfterTurn` 相同），然后把这条会话所有未生效的提交都写上 `settledAt`。
   - 没有未生效的提交，就是普通的 `turn_end`。
   - 验收会话的逻辑不变，同样写上 `settledAt`。
4. **只存 1 MB 以内的字节，阈值由 Server 定，CLI 照着做。**
   - 常量：`STORED_FILE_BYTES = 1 MB`、`MAX_SUBMITTED_FILE_BYTES = 50 MB`、`MAX_REPORT_BYTES = 1 MB`、`MAX_SUBMITTED_FILES = 20`。
   - 不再有一批合计的上限：大文件不进库，请求体最多 21 个 1 MB 的 part。
   - 存了字节的文件以字节为准；没存的，以设备上的现状为准，用 sha256 判断有没有改过。
5. **新提交接口 `POST /agent/v1/submissions`，旧的 `/agent/v1/acceptance/submit` 保留。**
   - 新 CLI 遇到旧 Server（新接口 404）时退回旧接口，按旧的限制上传全部字节；文件超过 10 MB 时报「Server 版本较旧」。
   - 旧接口在新 Server 上照常工作（设备上还没升级的 CLI 用它），收到的文件同样按新规则保存：超过 1 MB 的只记路径。
   - 否决的做法：旧路径加一个格式字段。旧 Server 会照单全收，悄悄丢掉没上传字节的大文件。
6. **读设备上的文件用两个新的通用命令，协议升到 v10。**
   - `fs.stat { path, hash? }` → `{ path, size, modifiedAt, sha256? }`；
   - `fs.readBytes { path, offset, length }` → `{ path, offset, size, modifiedAt, base64, eof }`，`length` 不超过 `FS_READ_BYTES_MAX = 4 MB`（base64 后约 5.4 MB，远低于 16 MB 的帧上限）。
   - 新增命令要升版本（`kb/docs/dispatcher-protocol.md`「兼容规则」）。Dispatcher 只做读文件和算哈希，不判断业务。
   - 否决的做法：给 `fs.read` 加 `encoding` 和 `offset`。旧 Dispatcher 会忽略这两个字段、照样返回文本，问题被悄悄吞掉。
7. **网页按版本读文件，从不按路径读。**
   - 路径和设备都取自版本的记录（`issue_item_files.deviceId` 和 `issue_item_versions.filePath`），接口只认 issueId、itemId、version。
8. **HTML 和 SVG 用 `Content-Security-Policy: sandbox allow-scripts` 加 iframe `sandbox="allow-scripts"`。**
   - 文档是不透明源。登录 cookie 是 `HttpOnly; SameSite=Lax`，从不透明源发起的子请求属于跨站，不带 cookie；没有 `allow-same-origin`，就读不到父页面，也不能顶层跳转。
   - 其他类型的响应头保持 `sandbox`。
   - HTML 的响应头加 `X-Frame-Options: SAMEORIGIN` 和 `frame-ancestors 'self'`，允许被 Vibench 自己的页面嵌入。
   - `deploy/Caddyfile` 全局写死了 `X-Frame-Options DENY`，要改成 `?X-Frame-Options DENY`（只在上游没给时补上），否则 live 上打不开。
   - SVG 在缩略图和查看器里仍用 `<img>`，`<img>` 本来就不执行脚本。
9. **代码字段改名为 `extraRequirements`**：库列、HTTP 字段、提示词变量、活动数据一起改。
   - 含义变了：它不再是自动验收的门槛，也不再拼进第一条消息。改名让编译器把每一处旧用法都指出来，逐个重新判断，比留着旧名字加注释可靠。
   - 否决的做法：只改界面文字。代码里的 `acceptanceCriteria` 会继续误导之后的 Agent。
10. **自动验收打开时，普通会话不能自我提交**（409 `self_acceptance_off`），回复里提示改用 `vibench acceptance request`。这和会话说明一致，第二个 plan 的接力规则也依赖它。

### 数据变动

迁移只有一份，手写 SQL。改列名时 `drizzle-kit generate` 会交互地询问是改名还是删了重建，在非 TTY 下没法回答。按 `apps/server/AGENTS.md`「迁移」对拷贝演练。

- **`issues`**：`ALTER TABLE issues RENAME COLUMN acceptanceCriteria TO extraRequirements`。
- **`issue_item_files`**：
  - 重建表：`bytes` 改为可空；
  - 加 `deviceId text`（文件所在的设备，旧行回填该版本所属会话的 `deviceId`）；
  - 加 `modifiedAt text`（交的时候文件的修改时间，旧行为 null）；
  - 旧行的字节都保留。
- **`acceptance_submissions`**：
  - 重建表，去掉 `sessionId` 的 UNIQUE，加普通索引；
  - 加 `settledAt text`，旧行回填为 `createdAt`。`settleAfterTurn` 不看这一列，所以迁移时还没结束回合的验收会话不受影响。
- **新表 `acceptance_files`**：`submissionId`（引用 `acceptance_submissions.id`）、`versionId`（主键，引用 `issue_item_versions.id`）、`position integer`。
  - 回填：每条提交，取 `sessionId` 相同、类型是 artifact、不是 `reportVersionId` 的版本，`position` 按 rowid。
- **活动数据改键**：
  - `created`：`json_set(json_remove(data, '$.acceptanceCriteria'), '$.extraRequirements', json_extract(data, '$.acceptanceCriteria'))`；
  - `edited`：`replace(data, '"field":"acceptanceCriteria"', '"field":"extraRequirements"')`。
- **提示词和会话模板**：`prompts.content`、`session_templates.content` 里的 `acceptanceCriteria` 替换为 `extraRequirements`，大括号里可以有空格，所以直接替换标识符本身。
- **常量**：
  - `ARTIFACT_TYPES` 加 `.html`（`text/html`）、`.svg`（`image/svg+xml`）、`.csv`（`text/csv`）；
  - `TEXT_TYPES` 加 `text/csv`；
  - `PromptKey` 加 `self_acceptance`。
- `test/migration.test.ts` 断言以上每一项回填，以及迁移前后各表行数不少。

**HTTP 契约**（`packages/http`，单独提交）：

- `Issue`、`IssueInput`、`AgentIssue`（`agent.ts`）、活动的 `created` 和 `edited`：`acceptanceCriteria` 改为 `extraRequirements`。
- `ArtifactRef` 加：
  - `stored: boolean`：库里存了字节；
  - `deviceId: string | null`；
  - `path: string | null`。
- `IssueItemFile` 加 `stored`、`deviceId`、`modifiedAt`。
- 新增 `ArtifactFileState`：

  ```ts
  { state: 'stored' | 'same' | 'changed' | 'gone' | 'offline' | 'unreadable';
    size: number | null; modifiedAt: string | null; message?: string }
  ```

- `SessionAcceptance` 的注释改为「这条会话最近一次提交」。`AcceptanceBatch` 不变。
- 新增 `AgentSubmissionManifest`：

  ```ts
  { report: Entry; files: Entry[] }
  ```

  `Entry` 是 `{ path, name, size, sha256, modifiedAt }`。
- 新错误码写进注释：`self_acceptance_off`、`not_submitting_session`、`artifact_manifest_mismatch`、`artifact_file_gone`、`device_offline`。

**协议 v10**（`packages/protocol`，单独提交）：

- 顺序：先写 `fixtures/valid/command.fs.stat.json`、`result.fs.stat.ok.json`、`command.fs.readBytes.json`、`result.fs.readBytes.ok.json`，以及 `invalid/` 的相对路径和超长 length；再写 zod 定义；最后 `pnpm gen:schema`。
- `PROTOCOL_VERSION = 10`。
- 错误码沿用 `path_not_found`、`not_a_file`。

### 逻辑变动

**Dispatcher（`apps/dispatcher`，Bun）**

- `commands/fs.ts`：
  - `fsStat`：`statSync`；`hash` 为真时，用 `Bun.CryptoHasher('sha256')` 流式读整个文件。
  - `fsReadBytes`：`Bun.file(path).slice(offset, offset + length)`，转 base64；`eof` 表示 `offset + 实际长度 >= size`。
- `dispatcher.ts` 的命令分派加这两项。测试在 `test/` 里用临时文件，覆盖不存在、目录、跨块读、末块。

**Server**

- **`domain/session-note.ts`**：
  - `NoteSubject` 加 `planMode`。
  - `acceptanceUsage(issue, subject)` 按顺序判断：
    1. `source === 'acceptance'` → `'submit'`；
    2. `planMode` 为真，或 source 是 `merge` → `null`；
    3. 开着 `autoAcceptance`，并且 `acceptanceRefusal` 为 null → `'request'`；
    4. 其余 → `'self'`。
  - `sessionNoteValues` 把 `self_acceptance` 的渲染结果交给 `cliUsage`，为此多一个 `userId` 参数。
    - `composeSessionNote` 本来就有 `userId`。
    - 预览走 `PromptDefault.issueValues(tx, issueId, cli)`，它现在没有 `userId`。签名加上 `userId`，由 `PromptService.preview(userId, …)` 传进去；`nextSessionValues` 跟着改。
  - `launch.ts` 两个调用点传上 `planMode`：`prepareStart` 用 `issue.planMode`，`prepareAppend` 用 `append.planMode`。
- **`domain/agent-access.ts`**：
  - `cliUsage(cli, acceptance, selfText?)`：`'self'` 时追加 `selfText`。
  - `'submit'` 那段说明里的限制改为新常量（20 个文件、单个 50 MB、报告 1 MB）。
  - 第一行「issue — … acceptance criteria …」改为 additional acceptance requirements。
- **`domain/prompts.ts`**：
  - 新增 `SELF_ACCEPTANCE_DEFAULT`（英文，内容按 PRD「自我验收说明」的 6 点写，其中「怎么验收」按「验收怎么做」的四步展开，措辞与下面的验收提示词一致）。变量有：
    - `cli`：命令行的绝对路径；
    - `extraRequirements`：原文，没有时是 `None.`；
    - `planPath`：plan 最新一版的文件路径，没有 plan 时是 `None.`。
  - 在 `DEFAULTS` 里排在 `session_note` 后面，`issueValues` 用这个 Issue 的值。
  - `ACCEPTANCE_PROMPT_DEFAULT` 按 PRD「验收怎么做」重写，步骤依次是：
    1. **先理解**：
       - 读 Issue 的描述，以及附在消息末尾的额外验收要求；
       - 用 `vibench plan` 读 plan 的最新一版，以及各版的批注和用户的决定；新变量 `{{planPath}}` 给出最新一版的文件，没有 plan 时写明没有；
       - 看改动之前，先用自己的话写下用户要的是什么、设计定了什么。
    2. 读申请验收的那条会话的记录和总结：它改了什么，怎么检查的。
    3. 看这个 Issue 的提交（`git log`、`git diff`），逐条对照需求和 plan：漏做的、偏离的、多做的。
    4. 需要时跑测试、启动应用、截图。
    5. **逐个打开产出的截图和文件**：图片要真的看，日志和输出要读内容，判断它们是否真的符合需求和设计。证明不了的不算证据，对应的那一条记为不满足或无法确认。
    6. 不改代码，不提交。文件放在 Issue 结束前不会被清理、也不会被提交的地方。原来写的是「项目目录之外，比如临时目录」：大文件以后要从原路径读，临时目录可能会被清理。
    7. 报告逐条写：要点、是否满足、依据的文件、在里面看到的内容。全部满足才是 pass。
    8. 用命令行交上。
  - `ACCEPTANCE_VARIABLES` 加 `planPath`，取自 `issue-items.ts` 的 `latestPlanPath`。`acceptanceValues` 和 `issueAcceptanceValues` 都填上它。
  - `REWORK_PROMPT_DEFAULT` 和 `TEMPLATE_VARIABLES` 的变量改名，说明文字改为「额外验收要求」。
  - `purpose` 文案同步：`acceptance` 那一项去掉「只在 Issue 有验收标准」。
- **`domain/prompt.ts`**：`composePrompt` 只返回描述，`PromptParts` 去掉第二个字段，预览接口的 body 去掉 `acceptanceCriteria`。
- **`domain/acceptance.ts`**：
  - `acceptanceRefusal` 去掉验收标准的条件。
  - `submissionRefusal(tx, session)`：
    - `role === 'side'` 或 `source === 'merge'` → 403 `not_submitting_session`；
    - 验收会话交过了 → 409 `acceptance_already_submitted`；
    - 非验收会话、Issue 开着 `autoAcceptance` → 409 `self_acceptance_off`；
    - Issue 已结束、会话被接替：沿用现有的判断。
  - `submit`：
    - 先 `checkFiles`。新规则：报告是 `.md`，不超过 1 MB；文件不超过 20 个，单个不超过 50 MB；类型在表里；名字不重复。
    - 每个文件调用 `addArtifactVersion`，带上 `deviceId: session.deviceId`、`stored` 与否、`sha256`、`modifiedAt`。
    - 写 `acceptance_submissions`，`settledAt: null`；写 `acceptance_files`。
  - `afterIdleTurn`：在「验收会话」和「申请了验收」两个分支之后，加「有未生效的提交 → `settleSubmission`」。
    - 把 `settleAfterTurn` 里按结论改状态、触发关注的部分抽成 `applyVerdict(tx, issueId, submission, activityId)`，两条路共用。
    - 关注锚在那次提交的 `acceptance_submitted` 活动上。
  - `artifactsOf` 改为按 `acceptance_files` 取每一批的文件。`batches` 和 `batchOf` 随之改。
  - 新的 `SubmittedFile`：`{ path, name, size, sha256, modifiedAt, bytes: Uint8Array | null }`。
    - 新接口：`bytes` 只在 `size <= STORED_FILE_BYTES` 时有。Server 核对 part 的长度和 sha256 与清单一致，不一致返回 422 `artifact_manifest_mismatch`；小文件缺 part，或者大文件多传了 part，同样拒绝。
    - 旧接口：所有文件都有字节，Server 自己算 sha256，超过阈值的不存字节。
- **`domain/issue-items.ts`**：
  - `ArtifactFile` 改为 `{ name, path, mime, size, sha256, modifiedAt, deviceId, bytes | null, content }`。
  - 只有存了字节的文本文件 `content` 才是原文，否则是 `''`。
  - `getVersionFile` 返回存储信息，不再要求必须有字节。
  - `versionViews` 带上新字段。
- **`domain/queries.ts`** 的 `acceptancesOf`：每条会话取 round 最大的那条提交，`Session.acceptance` 就是它。
- **新文件 `domain/artifact-files.ts`，类 `ArtifactFiles`**：依赖 gateway，在 `runtime.ts` 里组装。
  - `state(address)`：
    - 存了字节 → `stored`；
    - 否则 `fs.stat { hash: true }`：`dispatcher_offline` → `offline`；`path_not_found` → `gone`；其他错误 → `unreadable`（带原始消息）；sha256 相同 → `same`，不同 → `changed`。
  - `serve(address, { range, ifNoneMatch })`：
    - 存了字节 → 和现在一样，`immutable`。
    - 否则：
      1. 先 `fs.stat { hash: true }`。`ETag` 用现在的 sha256，和 `If-None-Match` 相同就返回 304。
      2. 用 `ReadableStream` 的 pull，按 4 MB 依次 `fs.readBytes`，浏览器取消时停止读取。
      3. 支持单段的 `Range: bytes=a-b`，返回 206；Web 读文本的开头时用它，不用拉整个大日志。
      4. 响应头：`Cache-Control: private, no-cache`；改过时加 `X-Artifact-Changed: 1`。
    - 读到一半出错：中止流，记 warn 日志。
    - 失败：离线 503 `device_offline`；文件不在 410 `artifact_file_gone`。
- **`http/artifact-file.ts`**：
  - CSP 按类型给：`text/html`、`image/svg+xml` → `sandbox allow-scripts; frame-ancestors 'self'`，加 `X-Frame-Options: SAMEORIGIN`；其他保持 `sandbox`。
  - 缓存头由调用方传入。
- **`http/app.ts`**：
  - `GET …/file` 改为 `ArtifactFiles.serve`；
  - 新增 `GET …/file/state` → `ArtifactFileState`。
- **`http/agent.ts`**：
  - 新增 `POST /submissions`：先 `checkSubmission`，再按 `21 × 1 MB + 框架余量` 设 `bodyLimit`。字段：`verdict`、`manifest`（JSON）、`content`（多个 part，文件名是绝对路径，和清单里的 path 对上）。
  - 旧的 `/acceptance/submit` 保留，`bodyLimit` 按旧的 50 MB，读完转成新的 `SubmittedFile`。
- **`domain/issues.ts`**：
  - `ACCEPTANCE_SETTINGS` 改名 `STARTED_FIELDS`，加 `extraRequirements`：已启动的 Issue 能改它，修改照常记 `edited` 活动。
  - `checkAcceptance` 去掉验收标准的条件，`acceptance_criteria_required` 不再出现。
- **`http/schemas.ts`**：字段改名；`filled('额外验收要求').nullable()`。

**CLI（`apps/cli`，Bun，升版本号）**

- `submission.ts`：
  - 常量与 Server 一致，类型表加 html、svg、csv。
  - 对每个文件 `stat`，流式算 sha256，记下 `modifiedAt`；不超过 1 MB 的才读出字节。
  - 清单的 `path` 是绝对路径。
  - 本地检查的内容和 Server 一样，一次列出全部问题。
- `client.ts` / 命令：
  - 先 POST `/agent/v1/submissions`；
  - 收到 404 `not_found`（旧 Server）时：每个文件都不超过 10 MB、合计不超过 50 MB、类型在旧表里，就退回旧接口上传全部字节；否则报「Server 版本较旧：交不了超过 10 MB 的文件或这种类型」。
  - POST 升级后不重跑的规则照旧。
- `render.ts`：`vibench issue` 显示「Additional acceptance requirements」，读 `extraRequirements ?? acceptanceCriteria`，兼容旧 Server。
- `args.ts`：帮助文字改为「任何主会话做完后都可以交，验收会话只能交一次」，并写明新的限制。
- 测试：
  - 清单和 part 的构造；
  - 大文件不带 part；
  - 404 之后退回旧接口；
  - 本地检查。

**Web**

- **改名**：`acceptanceCriteria` → `extraRequirements`，「验收标准」→「额外验收要求」。涉及 `IssueFormPage`、`IssuePage`（手机）、`IssueMeta`、`IssueActivity` 和 `lib/activities.ts`（编辑记录的字段名）、`PendingAction`、`lib/labels.ts`、`lib/forms.ts`、提示词页的变量说明、假 Server 和 fixtures。
- **`lib/acceptance.ts`**：
  - 去掉 `canAutoAccept`；
  - `acceptanceForm()` 对新 Issue 改为 `wanted: false`；
  - `autoAcceptanceOn` 只看开关；
  - `acceptanceSetting` 不再有 `unavailable`；
  - `verdictOf`：非验收会话有 `acceptance` 时返回 pass/fail，没有时返回 undefined；
  - `artifactKind` 加 `'page'`（`text/html`），`image/svg+xml` 算 `image`，`text/csv` 算 `text`。
- **`AcceptanceSettings.tsx`**：开关不再依赖额外验收要求。说明改为「打开后由一条独立的验收会话检查；关着时，会话做完后自己验收、交上报告和截图」。
- **`IssueFormPage.tsx`**：
  - 字段的提示文字按 PRD 写；
  - `StartedSettings` 改为可以编辑额外验收要求（一个 textarea），和验收设置一起保存；页面标题改为「验收设置与额外验收要求」；说明改为「改动只影响之后新开的会话」；
  - `PromptPreview` 只传描述。
- **`SessionCard.tsx`**：`CardVerdict` 的条件从 `source === 'acceptance'` 改为 `source === 'acceptance' || session.acceptance !== null`。
- **`SessionAcceptance.tsx`**：
  - 非验收会话有 `acceptance` 时也显示交上的内容；
  - 标题写「自我验收」，验收会话写「验收结论」；
  - 「还没有交上验收结论」只对验收会话显示。
- **`AcceptanceRecord.tsx`**：每个版本已经有「是哪条会话交的」链接，文案从「验收会话」改为「会话」。
- **`ArtifactViewer.tsx`**：
  - `stored === false` 的文件，先用 `useArtifactFileState(issueId, itemId, version)`（`app/queries.ts`）查状态：
    - 加载中：骨架；
    - `same`：按现在的方式显示；
    - `changed`：显示内容，上方加提示条；
    - `gone`：图标、「文件已经不在原来的位置」和路径；
    - `offline`：「设备离线，暂时读不到这个文件」和「重试」；
    - `unreadable`：`FaultBox` 显示原始消息。
  - 缩略图同样处理，读不到时显示图标和名字。
  - `page` 类型：在对话框里用 `<iframe sandbox="allow-scripts" src={url}>` 打开，另有「在新标签页打开」。
- **`lib/api/client.ts`**：
  - `readArtifactText` 带上 `Range: bytes=0-(limit)`；
  - 新增 `artifactFileState`。
- **假 Server**（`storybook/fake-server/acceptance.ts` 等）：
  - 普通会话的多次提交；
  - `stored` 为 false 的文件和它的几种状态；
  - 一个 HTML 产物（`storybook/data/` 下放一份小 HTML，里面的脚本改一段文字，用来断言脚本能运行）；
  - 提示词页的 `self_acceptance`。
- **故事**，每种状态一个，带断言：
  - `ArtifactViewer`：存了字节、`same`、`changed`、`gone`、`offline`、加载中、HTML；
  - `SessionCard`、`SessionBar`：普通会话交了通过或不通过之后着色；
  - `SessionAcceptance`：自我验收；
  - `AcceptanceRecord`：同一条会话交的两个版本；
  - `IssueFormPage`：额外验收要求和开关默认关闭；已启动的 Issue 修改额外验收要求；
  - `PromptsPage`：自我验收提示词。

**e2e（`apps/e2e`）**

- S20 跟着改：
  - Issue 只打开自动验收，不再需要验收标准，额外验收要求随意；
  - 第一条消息不再带它；
  - 会话说明末尾仍是申请命令；
  - 验收会话交的一张截图超过 1 MB，断言它 `stored: false`、下载的字节与原文件相同。
- 新增 S21「自我验收」：
  1. 不开自动验收；
  2. 执行会话的会话说明末尾是自我验收段；
  3. 让它按消息里写明的命令交「不通过」，带一张小于 1 MB 的 PNG 和一张大于 1 MB 的 PNG：回合结束后是 `acceptance_failed`；
  4. 再让它交「通过」：Issue 进入 `pending_acceptance`，有两批，都属于同一条会话；
  5. 测试在磁盘上改掉大图：状态接口返回 `changed`；删掉之后返回 `gone`；
  6. 删掉小图，下载的仍是交上时的字节。
- 不断言 Agent 自己选择的提交时机；这一点在实机验收时看。
- `kb/docs/e2e-scenarios.md` 同步登记。

### 实施步骤

- [x] 1. **HTTP 契约**（单独提交）：字段改名、`ArtifactRef` 和 `IssueItemFile` 的新字段、`ArtifactFileState`、提交清单、错误码注释。
- [x] 2. **协议 v10**（单独提交）：先 fixtures 和测试，再 zod，最后 `pnpm gen:schema`。
- [x] 3. **Dispatcher**：`fs.stat`、`fs.readBytes` 和测试。改完后 dev 要 `process-compose process start dispatcher`（Server 以 v10 重启后，源码运行的 Dispatcher 收到 4426 退出）。
- [x] 4. **Server 行为测试先行**，新文件 `apps/server/test/self-acceptance.test.ts`：
  - 各种会话的说明里是否有自我验收段、是哪一种用法（启动、规划、执行、新建且带 plan mode、合并、开着自动验收）；
  - 普通会话交一次、交两次、同一回合交两次；回合结束生效，没交时是 `turn_end`；
  - 被拒的几种情况；
  - 小文件存了字节、大文件只存路径；清单不一致被拒；
  - 读文件：存了字节、设备上的文件没变、改过、不在、离线、Range、304；HTML 的响应头；
  - 已启动的 Issue 修改额外验收要求，之后开的会话说明里是新内容；第一条消息里没有它。
  - `acceptance.test.ts` 里依赖「必须有验收标准」的用例改掉。
  - 假 Dispatcher（`test/support/fake-dispatcher.ts`）支持两个新命令。
- [x] 5. **迁移**：手写 SQL，对 `data/dev.sqlite` 的拷贝演练；在 `test/migration.test.ts` 里断言。
- [x] 6. **Server 实现**：会话说明、提示词、提交、生效、存储、`ArtifactFiles`、接口、Issue 修改规则。
- [x] 7. **CLI**：新接口、退回旧接口、帮助和 `issue` 的输出、升版本号、`pnpm --filter @vibench/cli build`。
- [x] 8. **Web**：改名、表单、会话卡片和会话栏、产物查看的各种状态、HTML、假 Server 和故事。
- [x] 9. **e2e**：S20 跟着改，新增 S21。
- [x] 10. **文档**：
  - `kb/docs/server-api.md`：自我验收、提交规则、存储与读取、状态接口、新错误码、额外验收要求；
  - `kb/docs/dispatcher-protocol.md`：v10 的两个命令；
  - `kb/docs/storybook.md`；
  - `kb/docs/e2e-scenarios.md`；
  - `apps/cli/AGENTS.md`：新接口和退回规则；
  - AGENTS.md「用户写的内容原样发送」：去掉「PRD 5.2 的验收标准」，在会话说明那句里加上自我验收说明（提示词页「自我验收」）；
  - MVP PRD 5.2 后面加一行，指向本 plan；
  - `deploy/Caddyfile` 的 `?X-Frame-Options`。
- [x] 11. **实机验收**：按 `kb/docs/acceptance.md` 用 `pnpm stack`，Claude 和 Codex 各走一遍：
  - 执行会话自我验收，交上的大截图在网页上能看；
  - 一次「不通过」后再交「通过」；
  - 打开一份 HTML 产物；
  - 打开自动验收，走一遍独立验收；
  - 观察 Agent 会不会过早或每个回合都交；
  - 读交上的报告和会话记录，看它有没有先读需求和 plan、有没有真的打开截图，报告是否逐条写了依据（PRD 验收标准 12）；
  - 子设备在线时补跑验收标准 11；
  - 截图存到 `tmp/<日期>-self-acceptance/`。

实施记录（2026-10-27，协调总结（私有归档 2026-10-27-self-acceptance.md））：

- 迁移写了四份，不是一份：①改名和文本，②产物存储，③④是审阅后补的，记下每条提交属于哪个回合。
- 审阅发现提交没有和回合绑在一起，规则补成：结论只在交它的那个回合正常结束时生效；回合出错、被打断，或者之后用户发了新指示，结论作废，验收记录里标「未生效」（`AcceptanceBatch.invalidatedAt`）；撞到额度后的继续、Dispatcher 重启后的自动 `Continue.`、detached 的回答和批注都算同一个回合。规则写在 `kb/docs/server-api.md`「结论生效」。
- 实机验收时 Claude 漏掉需求里的一项交付物仍判 pass，两个默认提示词因此加了交付清单：先列出需求和 plan 里的每一项交付物和要点，报告逐项对应，缺一项就不是 pass。
- 实机验收的结果：PRD 验收标准 1–10 满足，其中第 8 条只在 Chrome 里验过；第 11 条因为 Orbit 离线没做，Safari 和子设备的补验记在 `kb/next-up.md`。第 12 条，Codex 满足；Claude 不再漏交付物，但报告会把没核实的检查写成满足，登记为 KI-95。

### 测试与验证

| PRD 验收标准 | 怎么验 |
|---|---|
| 1 | `self-acceptance.test.ts`（各种来源的会话说明）；实机看系统说明 |
| 2、5、6 | `self-acceptance.test.ts`（提交、生效、多次）；e2e S21；Storybook 的 `SessionCard`、`SessionBar`、`AcceptanceRecord`；实机 |
| 3、4 | `self-acceptance.test.ts`（存储与读取，用假 Dispatcher）；e2e S21（真实磁盘）；Storybook 的 `ArtifactViewer` 各状态 |
| 7 | `self-acceptance.test.ts`；CLI 测试（本地检查） |
| 8 | `self-acceptance.test.ts`（响应头）；Storybook 的 HTML 故事（脚本改了文字）；实机在浏览器里确认 iframe 里 `fetch('/api/issues')` 返回 401 |
| 9 | `self-acceptance.test.ts`；Storybook 的 `IssueFormPage`；`migration.test.ts` |
| 10 | `acceptance.test.ts`；e2e S20 |
| 11 | 实机，只在 Orbit 在线时做；不在线时在总结里写明没做 |
| 12 | `self-acceptance.test.ts` 断言两个默认提示词里有「验收怎么做」各步的关键句，`planPath` 有值和没值时都能渲染；实机读 Claude 和 Codex 各一份报告，看是否逐条写了依据 |

### 风险与待定

- **Agent 交得太早或每个回合都交**：结论通过就会把 Issue 移到 In Review。提示词写明「做完、检查过、提交之后」才交；实机验收时观察 Claude 和 Codex。如果太频繁，再考虑「同一条会话两次提交之间要有代码改动」之类的约束，这次不做。
- **Agent 是否真的去看截图**：提示词要求逐个打开截图和文件，但 Agent 可能只看文件名或命令的退出码就下结论。实机时看会话记录：它有没有用读图的工具打开截图（Claude 的 Read、Codex 的看图工具），报告里写的「看到了什么」和截图对不对得上。做不到的话，再考虑在提交时让 CLI 提醒「这些文件你看过吗」，这次不做。
- **大文件的历史版本**：用户已经接受「大文件从原路径读」。同名的大截图下一轮被覆盖之后，旧版本显示的是新内容并标着「改过」。提示词建议每一轮放在不同的目录里，比如 `tmp/<日期>-<任务>/`，用户全局的 CLAUDE.md 本来就这样要求。
- **重建表的迁移**：`issue_item_files` 和 `acceptance_submissions` 要重建，`INSERT INTO __new_… SELECT` 要列全旧表的每一列；迁移保护会检查行数不能变少。
- **流式读的实现**：Hono 在 Node 上返回 `ReadableStream`，要确认浏览器取消时 pull 会停下来、不留下读到一半的命令。实现时写一个测试：读一个 3 块的文件，第一块后取消，断言只发出了一次 `fs.readBytes`。
- **缩略图的开销**：没存字节的图片每次显示都要 `fs.stat`，并在设备上算一次 sha256，命中 ETag 时不传字节。一屏十几张几 MB 的截图可以接受；实机看一下验收记录打开时的延迟。
- **HTML 隔离**：结论依赖浏览器对 sandbox 不透明源的 cookie 处理。实机在 Safari 和 Chrome 里各确认一次：iframe 里 `fetch('/api/issues', { credentials: 'include' })` 不带 cookie，返回 401。
- **live 的 Caddy**：不改 `X-Frame-Options` 的话，live 上 HTML 的 iframe 是空白。这次只改仓库里的配置，按「只在 dev 上开发」的约定不发布。
