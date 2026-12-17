---
created: 2026-11-04
tags:
  - issue-items
  - attachments
  - web
  - server
  - dispatcher
  - protocol
---

# Issue 描述支持附件：粘贴、拖拽、点按插入图片和任意文件，并送到 Agent

## PRD

### 背景

写 Issue 时经常要给 Agent 看东西：界面截图、设计稿、报错日志、一份 PDF。现在描述只能写文字，用户要么把问题用文字描述一遍，要么自己把文件放到 Mac 上、再把路径敲进描述。手机上更难：截图就在相册里，却没办法交给 Agent。

PRD 5.13 早就定下 Issue 的 item 有三种类型：plan、artifact（验收产物）、attachment（Issue 描述里附带的截图和文件）。前两种已经做了，这次做 attachment。

### 目标

用户写 Issue 描述时，可以在光标处插入任意文件：桌面端粘贴或拖进来，手机上点按选择。Issue 启动后，Agent 能直接看到其中的图片，并能按路径读到每一个文件。

### 功能与交互

#### 1. 在哪里编辑

- 附件是描述的一部分，跟描述在同一个地方编辑：新建 Issue 的表单，以及还没启动的 Issue（草稿）的修改表单。
- 和描述一样，点【保存】（或【保存并启动】）才生效。添加、删除附件以后不保存就离开，Issue 的附件保持原样。
- Issue 启动以后描述就不能再改，附件也随之只读：修改表单里不再出现附件区域，Issue 页上照样能看。

#### 2. 附件区域

- 位于描述输入框正下方。
- 最上面是一个虚线小按钮「＋ 添加附件」，图标和文字在同一行，点按后调起系统的文件选择器，可以一次选多个文件。手机上（640px 以下）按钮更高更宽（40px 高、至少 128px 宽），方便点按；桌面上 32px 高。有附件时按钮右边写「3 个附件，最多 20 个」。（2026-11-11 Issue #37 改：原来按钮是附件格里的第一格，和附件一样大。）
- 附件格在按钮下面一行排开，放不下时换行。每个附件一格：
  - 图片显示缩略图。
  - 其他文件显示与类型相符的图标（文本、代码、PDF、其他）、文件名和大小。
- 删除：桌面端鼠标悬停在某一格上时，右上角出现 ×；手机上没有悬停，× 一直显示。点 × 立即从区域里移除，不再确认，因为没保存就离开可以撤回。
- 点按一格打开预览：图片放大看，其他文件按现有产物的方式打开或下载。
- 没有附件时，区域里只有「＋ 添加附件」按钮。

#### 3. 插入附件

三种方式效果完全相同：在描述里插入占位符，同时把文件上传到附件区域。

- **粘贴**（桌面端）：在描述输入框里粘贴文件或截图（比如系统截图到剪贴板、浏览器里「复制图片」、在 Finder 里复制一个文件）。剪贴板里只有普通文字时照常粘贴文字。
- **拖拽**（桌面端）：把一个或多个文件拖到描述输入框上，拖动过程中输入框有高亮提示，松开后插入。
- **点按**（手机和桌面端都有）：点「＋ 添加附件」选择文件。手机上由系统提供「照片图库 / 拍照 / 选取文件」。

插入位置：

- 粘贴、拖拽插在当前光标处；选中了一段文字时替换掉这段文字。
- 点按「＋」时输入框会失去焦点，插在失焦前光标所在的位置。从没点进过输入框，就插在描述末尾。
- 一次插入多个文件时，占位符依次排列，每个占一行。

#### 4. 占位符

- 样式是 `![[文件名]]`，例如 `![[design-login.png]]`。编辑时用户看到并可以移动、剪切的就是这串文字。
- 一个名字只对应一个附件。插入的文件和这个 Issue 已有的附件重名时（例如两张都叫 `image.png` 的截图），自动在扩展名前加序号：`image-2.png`、`image-3.png`。附件区域和占位符用同一个名字。
- 只有名字对得上本 Issue 某个附件的 `![[...]]` 才算占位符。用户自己写的其他 `![[...]]` 是普通文字，原样保留、原样发送。

#### 5. 描述和附件区域保持对应

- 点 × 删除附件时，描述里引用它的占位符一起删掉。
- 用户在描述里手动删掉了某个占位符时，附件留在区域里，那一格标出「未在描述中引用」，并提供「插入到描述」，可以一键放回光标处。这样的附件保存后依然属于 Issue，启动时照样交给 Agent（见第 8 条）。
- 同一个占位符可以出现多次，都指向同一个附件。

#### 6. 上传中、失败和限制

- 插入后文件马上开始上传，那一格显示「上传中」。上传完成之前，【保存】和【保存并启动】不可用，按钮旁提示「附件上传中」。
- 上传失败时，那一格标成失败并显示原因，提供「重试」；点 × 放弃这个文件，同时删掉它的占位符。
- 不限文件类型。
- 单个文件不超过 16 MB；一个 Issue 最多 20 个附件。超出的文件不上传、不插入占位符，提示是哪个文件、超了哪条限制。一次选了多个文件时，没超限的照常插入。
- 断网或连不上主机时，和其他保存操作一样提示连接问题；已经上传的不受影响。

#### 7. Issue 页只读展示

- Issue 页（含桌面 Workbench）的描述下方显示附件区域，格子和编辑时一样，但没有 × 和「＋」。
- 描述里的占位符显示成一个可点的小标签（类型图标加文件名），点开就是这个附件的预览。对不上附件的 `![[...]]` 照原文显示。
- 托管 Web（手机经 `app.vibench.dev` 访问）上同样能看到缩略图和预览。

#### 8. Agent 收到什么

Issue 启动时，在 Agent 开始工作之前：

- 附件先被存到运行这个会话的那台 Mac 上的一个固定目录里（不放进代码仓库，不会被 git 看到）。
- 第一条消息里的每个占位符换成这个文件在那台 Mac 上的完整路径。Agent 按路径就能读文件，也能对它做别的事，比如把设计稿复制进仓库。
- 图片额外直接附给 Agent（Claude Code 和 Codex 都支持），Agent 不用读文件就能看到图片。格式不受支持或太大的图片不直接附，只给路径，不能让整个启动因此失败。
- 未在描述中引用的附件，在第一条消息末尾逐个列出路径。
- 规划（plan mode）启动和直接启动一样处理。

同一个 Issue 后面的会话（Code Review、验收、合并、用户在会话列表里新建的）开始前，附件也会同步到那台 Mac 上。Agent 用 `vibench issue` 查看 Issue 时，能看到附件列表和它们在本机的路径。这样验收会话可以拿用户给的截图做对照。

这次把「用户写的内容原样发送」规则新增一处固定的例外：占位符换成路径、末尾附上未引用附件的列表。除此之外，描述原样发送。

时间线上的第一条消息显示的就是实际发给 Agent 的文字，即替换成路径之后的样子。启动前的「首条消息预览」照描述原样显示占位符，并说明启动时会换成文件路径、图片会直接附上。

#### 9. 手机

- 不能粘贴、拖拽，靠「＋ 添加附件」插入，点一下就能从相册选图或直接拍照。
- × 一直显示，格子大小足够手指点按。
- 插入位置按第 3 条：先在描述里点一下要插入的位置，再点「＋」。

### 不做的事

- Issue 启动后增删附件或改描述。
- 在会话消息、回答提问、plan 批注里贴图或附文件（可以是下一步）。
- 富文本编辑器：描述仍是纯文本输入框，占位符就是文字。
- 时间线里的消息显示缩略图。
- 在附件区域里给附件改名、调整顺序。
- 自动清理 Mac 上保存的附件副本。
- 图片压缩、裁剪、格式转换。

### 验收标准

1. 新建 Issue 时，在桌面端粘贴一张截图：光标处出现 `![[image.png]]`，附件区域出现它的缩略图，保存后再打开修改表单两者都还在。
2. 把两个文件一起拖进描述：在光标处依次插入两个占位符，区域里出现两格。非图片的那一格显示类型图标、文件名和大小。
3. 再粘贴一张同样叫 `image.png` 的截图，占位符和区域里的名字都是 `image-2.png`。
4. 桌面端悬停出现 ×，点了之后附件从区域消失，描述里它的占位符也消失；不保存就离开，再进来附件还在。
5. 手动删掉描述里的一个占位符：那一格标出「未在描述中引用」，点「插入到描述」能放回去。
6. 手机上点「＋ 添加附件」能从相册选图、拍照、选文件。占位符插在之前光标所在处，× 一直显示。
7. 选一个超过 16 MB 的文件，或者让附件超过 20 个：提示超限，不插入占位符；同时选的其他文件正常插入。
8. 上传完成前保存按钮不可用；上传失败能重试，点 × 能放弃并删掉占位符。
9. 已启动的 Issue：修改表单里没有附件区域。Issue 页的描述下方显示附件，占位符显示成可点的标签，在托管 Web 上也能看到缩略图。
10. 用 Claude Code 启动一个带截图和一份 `.log` 文件的 Issue：Agent 不读文件就能描述截图内容，按第一条消息里的路径能读到日志。时间线第一条消息里占位符已换成路径。
11. 用 Codex 启动同样的 Issue，结果与第 10 条相同。
12. 未引用的附件出现在第一条消息末尾的列表里。
13. 同一 Issue 的验收会话里执行 `vibench issue`，能看到附件和本机路径，路径上的文件可读。
14. 描述里一个对不上附件的 `![[foo]]` 原样送到 Agent。

## Tech Design

### 现状

- **Issue 的 item**（`apps/server/src/db/schema.ts`）：
  - 三张表：`issue_items`（`type`、`name`，唯一索引 `(issueId, type, name)`）、`issue_item_versions`、`issue_item_files`（`mime`、`size`、`sha256`、`bytes` 可空、`deviceId`、`modifiedAt`）。
  - `ISSUE_ITEM_TYPES = ['plan', 'artifact']`，注释里写着 attachment 做到时再加。
  - 产物写入在 `domain/issue-items.ts` 的 `addArtifactVersion`。文件下载走 `GET /api/issues/:issueId/items/:itemId/versions/:version/file`（`domain/artifact-files.ts` 的 `ArtifactFiles.serve`，响应头在 `http/artifact-file.ts` 的 `artifactHeaders`，带 sandbox CSP 和 nosniff）。
  - 现在没有删除 item 的途径，外键不级联。
- **Issue 的写入**（`domain/issues.ts`）：
  - `createDraft` 和 `update`，请求体 `IssueInput`（`packages/http/src/issues.ts`）是 JSON。
  - 已启动的 Issue 只能改 `STARTED_FIELDS` 里的字段，description 不在其中（409 `issue_not_editable`）。
  - 改动写成 `edited` 活动（`IssueEditChange`，`packages/http/src/activities.ts`）。
- **请求体上限**：`http/body.ts` 的 `BODY_LIMITS.authenticated = MAX_FRAME_BYTES`（16 MiB），超了是 413 `request_too_large`。设备隧道按同一上限放行上传额度（`relay/http-tunnel.ts`）。
- **第一条消息**：
  - `domain/prompt.ts` 的 `composePrompt` 原样返回 description。
  - `domain/sessions/launch.ts` 的 `prepareStart` 在事务里把它存进 `sessions.prompt`，写时间线条目，放进 `session.start` 的 `prompt`。重试沿用 `existing.prompt`。
  - 首次启动和重试都从 `service.ts` 的 `startSelectedIssue` 进入。异步的预检（子设备、worktree）做完才进事务。所有 `session.start` 都经 `service.ts` 的 `launch()` 发出。
- **协议**（`packages/protocol`，`PROTOCOL_VERSION = 11`）：
  - `session.start` 只有文字 `prompt`，`session.send` 只有 `text`。
  - 带字节的命令只有反方向的 `fs.readBytes`（每块最多 `FS_READ_BYTES_MAX` = 4 MiB）。没有从 Server 往设备写文件的命令。
- **Dispatcher**：
  - `session-manager.ts` 的 `start()` 在打开会话后 `agent.send(payload.prompt)`，`AgentSession.send(text)` 只收字符串（`agents/interface.ts`）。
  - Claude：`agents/claude/sdk-driver.ts` 的 `InputQueue.push` 构造 `message: { role: 'user', content: text }`。SDK 0.3.283 的 `SDKUserMessage.message` 是 `MessageParam`，`content` 可以是块数组（含 `image`）。
  - Codex：`agents/codex/driver.ts` 的 `sendNow()` 构造 `input = [{ type: 'text', text }]`。本机 codex 0.166.0 生成的 `v2/UserInput.ts` 有 `{ type: 'localImage', path, detail? }`。
  - 配置里有 `worktreeRoot`（默认 `~/.vibench/worktrees`）和 `stateDir`（只存传输状态）。
  - Claude 以 `bypassPermissions` 或 `plan` 运行，Codex 以 `danger-full-access` 运行，读工作目录以外的文件不需要授权。plan mode 下读 cwd 之外的文件需要实测，见「风险」。
- **CLI**：`vibench issue` 读 `/agent/v1/issue`（`http/agent.ts` 的 `agentIssue`），由 `apps/cli/src/render.ts` 的 `renderIssue` 打印，验收和 Code Review 会话靠它看描述。
- **Web**：
  - 新建和草稿修改都是 `pages/IssueFormPage.tsx` 的 `IssueForm`，描述是普通的 shadcn `Textarea`，没有 paste 或 drop 处理。
  - 已启动的 Issue 走 `StartedSettings`，不显示描述。
  - 表单状态是本地 `useState`，版本闸门重载前由 `useReloadDraft` / `useHandedOverDraft` 交接 title、description、extraRequirements。
  - 只读描述在 `features/workbench/IssueMeta.tsx` 的 `Description`，是 `whitespace-pre-wrap` 的纯文本，不渲染 markdown。
  - 产物格子和预览在 `features/acceptance/ArtifactViewer.tsx`（`Tile`、`ArtifactDialog`，类型图标靠 `lib/acceptance.ts` 的 `artifactKind`）。托管页的缩略图走隧道（`features/acceptance/hosted-artifacts.tsx` 的 `PreviewThumb`），不能把 `<img>` 指向主机。
  - API client（`lib/api/client.ts` 的 `send()`）只发 JSON。托管页的隧道只转发 `content-type`、`accept`、`range`、`if-range` 几个头，所以 `FormData` 的 boundary 会丢。

### 方案

附件是 `type = 'attachment'` 的 Issue item：每个附件一个 item，只有第 1 版，字节存在 `issue_item_files.bytes`。

- **上传**：浏览器把文件以原始字节上传到 Server 的暂存区，得到 `upl_…`。
- **保存**：保存 Issue 时，`IssueInput.attachments` 给出完整的附件 id 列表（已有的 `ii_…` 加新的 `upl_…`）。Server 在同一个事务里把暂存转成 item，删掉列表里没有的附件。
- **启动**：Server 先经新的协议命令把附件分块写到运行会话那台设备的固定目录，拿到绝对路径，再把占位符换成路径拼出第一条消息，图片的路径另外放进 `session.start.images`。Dispatcher 再把图片换成 Claude 的 image 块或 Codex 的 `localImage`。
- **后续会话**：每次 `session.start` 之前尽力把附件补齐到那台设备上，`/agent/v1/issue` 返回附件在本机的路径。
- **共享规则**：占位符语法、文件名规则和上限是 Web 与 Server 共同遵守的运行时契约，放在 `@vibench/connection/attachments`。

关键决策：

1. **附件做成 item，同时作为 Issue 视图的一个字段**。附件只随草稿的保存变化，和 description 同生共死，所以 `Issue` 视图带一个 `attachments` 数组，随 `issue.updated` 推送和 Issue 读接口一起到达 Web。这样不用新的推送事件，也不用另起查询。底层仍然是 item，`GET /items` 也会返回它们（Web 要容忍新的 `type`），下载复用现有的版本文件接口。被否决的备选：
   - 只做成 item、靠 `/items` 查询：要新增推送事件或让 Web 自己失效缓存。
   - 新建独立的 attachments 表：和 5.13 的 item 模型重复。
2. **先上传到暂存区，保存时绑定**。新建表单在保存前没有 Issue id；而且 PRD 要求不保存就不生效，所以修改表单也用同一条路。暂存表 `attachment_uploads` 超过 24 小时自动清掉。被否决的备选：
   - 在浏览器里攒着、保存后再上传：「保存并启动」会在文件还没传完时启动，失败时 Issue 和附件不一致。
   - 把 `issue_items.issueId` 改成可空：要重建表，影响现有查询。
3. **上传用原始字节，不用 multipart**。`POST /api/attachments?name=…&width=…&height=…`，body 是文件字节，`Content-Type` 是文件类型或 `application/octet-stream`。托管页的隧道会丢掉 multipart 的 boundary 头，原始字节两条路径都能走。上限沿用 `BODY_LIMITS.authenticated`（16 MiB）：PRD 的「16 MB」就是它，不用为上传单开更大的口子，也不用动隧道。
4. **文件经协议推给 Dispatcher**。新命令 `attachment.stat`（是否已有、路径）和 `attachment.write`（分块写入），只能写进 Dispatcher 自己的附件目录（新配置项 `attachment_root`，默认 `~/.vibench/attachments`），路径是 `<root>/<issueId>/<itemId>/<name>`。
   - 用 itemId 一层：删了 `image.png` 又传一张新的同名图，不会覆盖旧会话引用的那个文件。
   - 保留原文件名，Agent 看到的名字有意义。
   - 这是投递副本，数据仍以 Server 为准，符合「Dispatcher 不保存业务数据」。
   - 被否决的备选：Dispatcher 用 HTTP 从 Server 拉，要多一套凭据和 Server 地址；Agent 用 `vibench` 自己下载，做不了原生图片，也依赖 Agent 照做。
5. **哪些图片原生附上由 Server 决定，Dispatcher 只做格式翻译**。条件：
   - 类型是 PNG、JPEG、GIF 或 WebP。Server 在上传时按文件头识别这四种，不信扩展名，否则 Claude 会因 media type 不符拒绝整个请求。
   - 不超过 3.75 MiB（base64 后不超过 Claude 的 5 MB）。
   - 宽高已知且都不超过 8000 像素。宽高由 Web 上传时用 `createImageBitmap` 量出，量不出就是 null。
   - 一个 Issue 最多 20 个附件，正好落在 Claude 单次请求 20 张图的宽松尺寸限制以内。
   - 不满足条件的图片只给路径。Codex 用同一套条件，省一套规则。
6. **第一条消息的拼法**（`domain/prompt.ts`，英文固定句，和 `Continue.` 等一样）：
   - 对得上附件名的 `![[name]]` 按出现顺序替换：
     - 原生附上的图片换成 `[Image #N: <路径>]`。N 从 1 编，同一张图重复出现用同一个号，image 块按 N 的顺序发送。
     - 没原生附上的图片换成 `[Image: <路径>]`。
     - 其他文件换成 `[File: <路径>]`。
   - 没被引用的附件在末尾追加 `\n\nAttachments not referenced above:\n`，每个一行，同样用上面的格式。原生附上的未引用图片也接着编号。
   - 对不上附件的 `![[...]]` 原样保留。
   - 没有附件时结果与现在逐字相同。
   - 预览接口不知道路径，仍原样返回 description，由 Web 加一句说明。`composePrompt` 的注释改为「启动与预览的区别只在占位符」。
7. **快照**：
   - 第一条消息照旧存在 `sessions.prompt`。原生图片列表存进新列 `sessions.promptImages`（JSON，`{ path, mime }[]`，没有时为 null），重试照样带上。
   - Issue 启动后附件不能再变，重试再投递一次得到的路径相同。
   - 投递要在 `prepareStart` 的事务之前完成，所以放在 `startSelectedIssue` 里 worktree 预检之后。失败时 `startError` 为 `attachment_delivery_failed`，不建会话。
8. **后续会话尽力投递**。`launch()` 在发 `session.start` 前调用同一个投递函数，失败只记 warn，不挡启动：大多数情况下 `stat` 一下发现已有就结束了。`/agent/v1/issue` 再投递一次并返回路径，所以就算前面失败了，Agent 看 Issue 时也能补上。
9. **编辑器仍是纯文本 `Textarea`**。占位符就是文字，用户写的其他内容一字不动，手机上输入可靠。被否决的备选：用 contenteditable 或 TipTap 显示成内嵌标签，代价大，而且发出的文字不再是用户看到的样子。
10. **新增一处「Server 拼的文字」**：占位符换路径、末尾附未引用附件的列表。写进 `kb/docs/agent-messages.md` 的「拼进用户消息的」一节，并在 `AGENTS.md`「用户写的内容原样发送」的例外列表里加上。时间线上的第一条消息不标 `origin`，它仍是用户的消息。

### 数据变动

**Server 表**（`apps/server/src/db/schema.ts`，按 `apps/server/AGENTS.md`「迁移」在拷贝上生成和演练）：

- `ISSUE_ITEM_TYPES = ['plan', 'artifact', 'attachment']`，同时改写上面的注释。确认 `issue_items.type` 在库里没有 CHECK 约束（drizzle 的 enum 只是类型）；有的话就要重建表，按迁移规则来。
- `issue_items` 上的注释「Nothing deletes one」改成：只有草稿的附件会被删除，连同它的版本和文件一起删。
- `issue_item_files` 加两列 `width integer`、`height integer`，都可空，只有图片附件才填。
- 新表 `attachment_uploads`：

  | 列 | 说明 |
  |---|---|
  | `id` | `upl_…`，主键 |
  | `name` | 已经过名字规则 |
  | `mime` | |
  | `size` | |
  | `sha256` | |
  | `bytes` | 非空 |
  | `width`、`height` | 可空 |
  | `createdAt` | |

  没有外键，也不属于哪个 Issue。
- `sessions` 加列 `promptImages`（json，可空）。
- 迁移只加表和列，旧数据不用回填。`test/migration.test.ts` 加对应断言。

**HTTP 类型**（`packages/http`，单独提交）：

```ts
// items.ts
type IssueItemType = 'plan' | 'artifact' | 'attachment';
interface IssueItemVersion { file: { …; width: number | null; height: number | null } | null; … }

// issues.ts（或新文件 attachments.ts）
interface IssueAttachment {
  id: string;            // ii_…，也是 item id；文件在 versions/1/file
  name: string;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  createdAt: string;
}
interface AttachmentUpload {
  id: string;            // upl_…
  name: string;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
}
interface Issue { …; attachments: IssueAttachment[] }   // 按 createdAt 从旧到新
interface IssueInput { …; attachments?: string[] }      // 完整列表；不给就不变
type IssueEditChange = … | { field: 'attachments'; before: string[]; after: string[] }  // 名字列表

// agent.ts
interface AgentIssue {
  …;
  attachments: { name: string; mime: string; size: number; path: string | null; error: string | null }[];
}
```

- `API_VERSION` 10 → 11。在 `apps/server/src/http/api-contract.ts` 加 `API_ATTACHMENTS`：上传路由、两个上限、新错误码。在根目录运行 `pnpm api:contract --record --base HEAD`。
- 新错误码：
  - 400 `invalid_attachment`：上传时文件名不合规。
  - 409 `attachments_invalid`：保存时有过期或不存在的 `upl_`、不属于这个 Issue 的 `ii_`、重名、超过 20 个；文字说明具体是哪一种。
  - 超过 16 MiB 沿用 413 `request_too_large`。
  - 投递失败作为 `startError`：`attachment_delivery_failed`。

**连接契约**：`packages/connection/src/attachments.ts`，新入口 `@vibench/connection/attachments`，只依赖纯 TS，单独提交：

- `ATTACHMENT_MAX_BYTES = 16 * 1024 * 1024` 和 `ATTACHMENTS_PER_ISSUE = 20`。Server 的测试断言前者不超过 `BODY_LIMITS.authenticated`。
- `attachmentName(raw)`：
  - 去掉首尾空白，把 `/ \ [ ] |`、换行和控制字符换成 `-`。
  - 空的变成 `file`。
  - 保留扩展名，截到 120 个字符。
- `uniqueAttachmentName(name, taken)` → `image-2.png`、`image-3.png`…
- `attachmentPlaceholder(name)` → `![[name]]`。
- `findPlaceholders(text, names)`：返回对得上 `names` 的出现位置和名字，正则 `/!\[\[([^\[\]\n|]+)\]\]/g`，大小写敏感。

**协议**（`packages/protocol`，先改 `fixtures/` 和测试，再改 zod，再 `pnpm gen:schema`，单独提交）：

- `PROTOCOL_VERSION` 11 → 12。
- `attachment.stat { issueId, itemId, name, sha256, size }` → `{ path, present }`。`present` 表示文件已经在那里，且大小和 sha256 都相同。
- `attachment.write { issueId, itemId, name, sha256, size, offset, base64 }` → `{ path, complete }`：
  - 每块最多 `FS_READ_BYTES_MAX` 字节。
  - Dispatcher 写到 `<path>.part` 的 `offset` 处。最后一块写完后校验大小和 sha256，对就改名成 `<path>`，不对就删掉 `.part` 并报 `checksum_mismatch`。
  - `offset` 为 0 时先清掉旧的 `.part`。
- `issueId`、`itemId` 用 `idSchema`。`name` 在 Dispatcher 这边再按名字规则校验一遍（不能含 `/`、不能是 `.` 或 `..`、不能有 NUL），保证路径落在 root 里面。
- `session.start` 加 `images?: { path: absolutePath, mime: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp' }[]`（最多 20 个），只在带 `prompt`、且不是 `resume` 时有意义。
- `kb/docs/dispatcher-protocol.md` 加「协议 v12：附件」一节，写这两个命令和 `images`。

**Dispatcher 配置**：`attachment_root`（环境变量和配置文件的命名照 `worktree_root`），默认 `~/.vibench/attachments`。

### 逻辑变动

**`packages/connection`**

- `src/attachments.ts`：内容见上，加 `package.json` 的 exports 入口和 `test/attachments.test.ts`。
- `AGENTS.md` 加一段说明这个入口。

**`packages/protocol`**

- `commands.ts`：两条新命令的 payload 和 result、`session.start.images`，注册进命令表。
- `fixtures/` 加示例消息，`common.ts` 升版本号。

**`apps/dispatcher`**（先读 `apps/dispatcher/AGENTS.md`，测试用 Bun）

- `config.ts`：`attachmentRoot`。
- `commands/attachments.ts`（新）：
  - `attachmentStat` 和 `attachmentWrite`。用 `Bun.file` 或 `node:fs` 的 `open` + `write(position)`，sha256 用 `node:crypto` 流式计算。
  - 目录不存在就建。
- `dispatcher.ts`：两条命令的分派。
- `agents/interface.ts`：`send(text: string, images?: ImageInput[])`，`ImageInput = { path, mime }`。
- `session-manager.ts`：`start()` 里 `agent.send(payload.prompt, payload.images)`，`send()` 不变。
- Claude `sdk-driver.ts`：
  - `send` 和 `InputQueue.push` 接受 images。
  - 有 images 时读文件转 base64，`content` 为 `[...images.map(i => ({ type: 'image', source: { type: 'base64', media_type: i.mime, data } })), { type: 'text', text }]`。没有 images 时仍是字符串，与现在逐字相同。
  - 读文件失败时抛 `CommandError('path_not_found', …)`，启动失败、显示给用户。
- Codex `driver.ts`：
  - `sendNow` 的 `input` 在 text 之后追加 `{ type: 'localImage', path }`。
  - 按「Codex 按协议契约准入」在兼容性测试里加上 `localImage` 的检查：生成的 `UserInput` 里要有它，否则明确失败。
- 测试：
  - 写入分块、续写、sha 不符、名字越界被拒、已存在时 `present`。
  - Claude 和 Codex 构造的输入。
  - 不带 images 时输入与现在相同。
- `AGENTS.md`：说明附件目录是投递副本，不清理。

**`apps/server`**

- `domain/attachments.ts`（新）：
  - `stageUpload(db, { name, bytes, declaredMime, width, height })`：
    - 用 `attachmentName` 规整名字（规整后与原名不同也接受，返回规整后的名字）。
    - 按文件头识别 PNG/JPEG/GIF/WebP，其余按扩展名查 `ARTIFACT_TYPES`，查不到就是 `application/octet-stream`。
    - 非图片的 width、height 存 null。
    - 顺带删掉超过 24 小时的暂存。
  - `bindAttachments(tx, issueId, ids, timestamp)`：
    - 校验（见错误码），删掉列表外的 attachment item（先删 files，再删 versions，最后删 items）。
    - 把 `upl_` 建成 item、第 1 版（`content` 为 `''`，`filePath`、`sessionId` 为 null）和文件行，再删掉暂存。
    - 返回绑定前后的名字列表，供 `edited` 活动使用。
  - `isNativeImage(file)`：决策 5 的条件。
- `domain/attachment-delivery.ts`（新）：
  - `deliverAttachments(db, gateway, deviceId, issueId): Promise<Delivered[]>`，`Delivered = { itemId, name, mime, size, path, native }`。
  - 对每个附件先 `attachment.stat`，`present` 为 false 时再分块 `attachment.write`。
  - 底层函数不 try，错误交给调用方。
  - 实施时调整：字节只在 `attachment.stat` 说副本不在时才从库里读（`attachmentBytes`），免得每次启动把全部附件读进内存；同一设备同一附件的投递同时只跑一个。另加 `deliverEach`，给 `/agent/v1/issue` 逐个返回路径或原因。
- `domain/prompt.ts`：
  - `composePrompt(parts)` 的 `PromptParts` 加可选 `attachments?: Delivered[]`，返回 `{ text, images }`；预览调用不给 `attachments`，只取 `text`。
  - 拼法见决策 6，用 `findPlaceholders`。
- `domain/issues.ts`：
  - `createDraft`、`update` 在事务里调用 `bindAttachments`。
  - `attachments` 不进 `STARTED_FIELDS`。
  - `update` 在名字列表变化时往 `changed` 里加 `attachments` 一项。
- `domain/queries.ts` 的 `issueView`：附带 `attachments`（attachment item 连 files 表，按 createdAt 排序）。注意列表接口不要变成 N+1 的慢查询，可以一次按 issueId 批量取。
- `domain/issue-items.ts`：
  - `versionViews` 的 `file` 带上 width、height。
  - 确认 `findPlanItem` 等只看 `type = 'plan'` 的地方不受影响。
  - `GET …/file` 对附件照常可用。
- `domain/sessions/service.ts`：
  - `startSelectedIssue` 在 worktree 预检之后、`updatedAt` 检查之前（实施时放在建 worktree 之前：投递失败不留下 worktree）`await deliverAttachments(...)`，失败时返回 `startError`（code `attachment_delivery_failed`，message 带 Dispatcher 的说明）。结果交给 `prepareStart`。
  - `launch()` 在发 `session.start` 前，对有附件的 Issue 再调用一次，失败只 warn。
- `domain/sessions/launch.ts`：
  - `prepareStart` 多一个参数 `delivered`。新会话用 `composePrompt({ description, attachments: delivered })`，把 `text` 存进 `prompt`、`images` 存进 `promptImages`。重试沿用 `existing.prompt` 和 `existing.promptImages`。
  - payload 带上 `images`（非空时）。
- `http/app.ts`：
  - `POST /api/attachments`：用 `readBodyText` 同样的分块读法读字节，上限同一个，加一个读 bytes 的版本，放在 `http/body.ts`。返回 `201 { upload: AttachmentUpload }`。
  - `createIssueBody`、`updateIssueBody`（`http/schemas.ts`）加 `attachments`。
- `http/agent.ts`：`/issue` 变成 async，对当前会话的设备 `deliverAttachments`，把路径放进 `attachments`。单个失败时 `path` 为 null、`error` 为原因；设备离线时整体 `path` 都为 null，不报错。
- 启动时（或者每次上传时）清理过期暂存，二选一，实现时定。

**`apps/cli`**（先读 `apps/cli/AGENTS.md` 的版本号规则）

- `render.ts` 的 `renderIssue`：在 Description 之后加 `Attachments:` 段，每行 `- <name> (<mime>, <size>): <path>`，取不到路径时写 `unavailable: <error>`；没有附件时不打印这一段。
- 测试照现有 `renderIssue` 的写法。

**`apps/web`**（先读 `apps/web/AGENTS.md`、`kb/docs/storybook.md`、`apps/web/DESIGN.md`）

- `lib/api/client.ts`：
  - `uploadAttachment(file, { name, width, height })`：body 直接用 `File`，`content-type` 用 `file.type || 'application/octet-stream'`，经现有的请求通道（本机和托管页的隧道都要走通）。
  - FakeServer 同步实现。
- `features/attachments/`（新目录，名字按 `apps/web/AGENTS.md` 的目录规则调整）：
  - `useAttachmentDraft`：
    - 表单里的附件状态：已有的 `IssueAttachment`，加上本次新增的 `{ localId, file, name, objectUrl, status: 'uploading' | 'failed' | 'done', upload?, error? }`。
    - 提供 add(files)，包括去重命名、上限检查、量宽高、上传；还有 retry、remove 和 `ids()`（提交用）。
    - 卸载时 `URL.revokeObjectURL`。
  - `AttachmentStrip`：「＋ 添加附件」格子（隐藏的 `<input type="file" multiple>`，不设 `accept`），以及各附件的格子。
  - `AttachmentTile`：
    - 缩略图：新加的用 objectURL；已有的本机用 `api.artifactFileUrl(issueId, id, 1)`，托管页用 `PreviewThumb`。
    - 类型图标复用 `artifactKind`。有余力的话从 `ArtifactViewer` 的 `Tile` 抽出共用的缩略图部分，不要复制一份。
    - × 用 `@media (hover: hover)` 控制只在悬停时显示，`(hover: none)` 时常显。
    - 「未在描述中引用」标记和「插入到描述」。
    - 上传中和失败（重试）的状态。
    - 点开预览复用 `ArtifactDialog`。
  - `DescriptionText`：只读描述，把对得上的占位符渲染成可点的小标签，其余照原文，保持现在的 `whitespace-pre-wrap` 和折叠逻辑。
  - `classifyPaste(dataTransfer)`：
    - 有文件，且没有 `text/plain` 或没有 `text/html` → 当附件。截图、浏览器「复制图片」、Finder 复制文件都属于这类。
    - 有文字 + html + 图片（Excel、Word、Keynote 这类富文本复制）→ 照常粘贴文字。
    - 实现时在 Chrome 和 Safari 上核对这几种来源。
  - `insertAt(text, selection, placeholders)`：替换选区；多个占位符以 `\n` 连接。
  - `removePlaceholders(text, name)`：删掉 token，整行只剩 token 时连同这一行一起删。
- `pages/IssueFormPage.tsx` 的 `IssueForm`：
  - 描述 `Textarea` 加 `onPaste`、`onDragOver`/`onDragLeave`/`onDrop`（拖入时高亮）。
  - 用 `onSelect`、`onBlur` 记下最后的选区，「＋」插入时用它。
    - 实施时调整：`onChange` 里也记（93cb5fa）。输入法、听写打出的字没有按键，之后没有 select 事件，走查 W7 前「＋」会插到这些字前面。
  - 描述下方放 `AttachmentStrip`。
  - 有附件处于 uploading 时禁用两个提交按钮，并显示「附件上传中」。
    - 实施时调整：有上传失败、没重试也没删掉的附件时同样不能保存（「有附件上传失败：重试或删掉之后才能保存」），否则它会悄悄不在保存的列表里；这也是 PRD 验收标准 8「上传完成前保存按钮不可用」的字面意思。
  - 提交时 `attachments: draft.ids()`。409 `attachments_invalid` 显示在附件区域。
  - `useReloadDraft` 交接的内容加上已上传完成的附件（id 和显示信息），上传中的丢弃（连同占位符留在原处，标成未引用）。
  - 描述的 hint 改成说明占位符启动时会换成文件路径。
  - `PromptPreview` 下有附件时加一句：「启动时 `![[…]]` 会换成文件在设备上的路径，图片会直接附给 Agent」。
  - `StartedSettings` 不显示附件区域。
- `features/workbench/IssueMeta.tsx`：
  - `Description` 改用 `DescriptionText`。
  - 下方只读的 `AttachmentStrip`：无 ×、无「＋」，没有附件时不渲染。
- `lib/api` 里 `IssueEditChange` 的显示（`IssueActivity`）：加上 `attachments` 的增删。
- 不认识的 item type：检查用到 `useIssueItems` 的地方（plan 入口、产物列表等），确认附件不会混进去。
- Storybook（每个状态都写断言）：
  - 表单：空、有图片和非图片、上传中、失败、未引用、超限提示、重名改名；粘贴和拖拽用合成的 `ClipboardEvent` / `DragEvent` + `DataTransfer`。
  - 手机视口：× 常显，点「＋」在记住的位置插入。
  - 保存时 409 的显示。
  - Issue 页的只读附件，包括托管页的缩略图。
  - 活动记录里附件的变化。
  - FakeServer：`uploadAttachment`；`createIssue`、`updateIssue` 处理 `attachments`；world 里的 Issue 带 `attachments`。

**文档**（和代码同一批提交）：

- `kb/docs/server-api.md`：「Issue 的 item」改写 attachment 部分，补上传接口、`Issue.attachments`、`IssueInput.attachments`、错误码、删除规则。
- `kb/docs/agent-messages.md`：新增的拼法。
- `kb/docs/dispatcher-protocol.md`：v12。
- `kb/docs/claude-code-behavior.md`：新增「首条消息带 image 块」这条依赖和守它的测试。
- `apps/web/AGENTS.md`「文档」指向的那份 Web 文档（Issue 页与表单）：附件的交互。
- `AGENTS.md`：「用户写的内容原样发送」加上占位符这一例外。
- PRD 5.13 的表：attachment 的阶段改成已做，链接本 plan。

### 实施步骤

- [x] 1. `packages/connection` 的附件契约：先写测试（名字规整、去重、占位符解析、对不上的保留），再实现。单独提交。
- [x] 2. 协议 v12：fixtures 和测试 → zod → `pnpm gen:schema`，`PROTOCOL_VERSION` 升到 12。单独提交，写明原因。
- [x] 3. Dispatcher：附件目录配置、`attachment.stat` / `attachment.write`、`send(text, images)`、Claude image 块、Codex `localImage` 和兼容性检查。先写测试。
- [x] 4. `packages/http` 类型和 `API_VERSION` 11、`api-contract.ts`、`pnpm api:contract --record --base HEAD`。单独提交。
  - 实施时调整：类型先单独提交；`API_VERSION`、`api-contract.ts` 和指纹记录挪到第 6、7 步的 Server 接口改完之后。指纹也覆盖 `app.ts` 的路由和 `http/schemas.ts`，第 6 步还要加上传路由、改请求体，先记录就得再升一次版本（已提交的版本不能重录）。
- [x] 5. Server 表结构与迁移（在拷贝上生成、演练，`test/migration.test.ts`）。
- [x] 6. Server：上传接口、暂存清理、保存时绑定和删除、Issue 视图、`edited` 活动。先写行为测试。
- [x] 7. Server：投递、第一条消息的拼法、`startSelectedIssue` / `prepareStart` / 重试 / `launch()`、`/agent/v1/issue`。先写行为测试（假 gateway 断言命令序列）。
- [x] 8. CLI：`renderIssue` 的附件段，按 `apps/cli/AGENTS.md` 处理版本号。
- [x] 9. Web：client 与 FakeServer、`features/attachments`、表单、只读展示、活动记录、故事和断言。
- [x] 10. e2e：读 `kb/docs/e2e-scenarios.md`，加一个 `VIBENCH_E2E=1` 的场景，用真实的 claude 带一张小 PNG 和一个文本文件启动。断言会话记录里第一条用户消息带 image 块，文字里有两个路径，claude 的回复说得出图片里的内容（图片里写一个随机词）。
- [x] 11. 文档（见上），收尾时对改到的包各跑一次 `pnpm test`，根目录 `pnpm typecheck`。
  - 收尾时另修了两处测试：Server 的列表查询条数（附件多一次批量读，d09dd18），Web 通知设备故事在午夜后一小时内必然失败（与附件无关，7f892ac）。
- [x] 12. 实机走查（见下），截图存到 `tmp/2026-11-04-issue-attachments/`。
  - 实施时调整：粘贴用真实剪贴板加真实快捷键在 Chromium 里测了（W8），不只靠故事的合成事件；手机视口用 Playwright 的 iPhone 14（agent-browser 的设备模拟不开触摸，`hover: none` 不成立）。没做：Safari 粘贴、iOS 相册（没有 iOS 设备）、多设备（Orbit 的 Dispatcher 要升级到协议 12，brief 不允许在 Orbit 上装卸）。

### 测试与验证

| 验收标准 | 自动测试 | 实机 |
|---|---|---|
| 1 粘贴插入并保存 | 故事：合成 paste → 占位符和格子，提交带 `upl_`；Server：create 绑定 | 走查 |
| 2 多文件拖入、非图片的格子 | 故事：合成 drop 两个文件 | 走查 |
| 3 重名改名 | connection 单测；故事 | — |
| 4 × 删除、不保存可撤回 | 故事；Server：update 删除列表外的附件，不给 `attachments` 时不变 | 走查 |
| 5 未引用标记与插入 | 故事 | — |
| 6 手机 | 故事（手机视口、× 常显、记住的光标） | `agent-browser` 手机视口选文件 |
| 7 超限 | 故事；Server：413、20 个上限的 409 | — |
| 8 上传中禁用、失败重试 | 故事 | — |
| 9 已启动只读、托管缩略图 | 故事；Server：已启动的 Issue 带 `attachments` 时 409 | `pnpm stack --hosted` 看托管页 |
| 10 Claude 看得到图、读得到文件 | Server：拼法和命令序列；Dispatcher：image 块；e2e 场景 | 走查 |
| 11 Codex 同上 | Dispatcher：`localImage`；兼容性测试 | 走查（双 Agent） |
| 12 未引用附件列在末尾 | Server：拼法测试 | — |
| 13 `vibench issue` 列出附件和路径 | Server：`/agent/v1/issue`；CLI 渲染 | 走查 |
| 14 对不上的 `![[foo]]` 原样发送 | connection 和 Server 测试 | — |

实机走查用 `pnpm stack --hosted`（不用 dev 组），按 `kb/docs/acceptance.md` 走：

- 「4. 创建 Issue」：新建时用文件选择器加一张写有随机词的 PNG 和一个 `.log`，在描述里手动删掉一个占位符，保存后再进修改表单核对。
- 「5. 回合进行中」「6. 回合结束」：Claude 启动，看时间线第一条里的路径，claude 回复里说出随机词；用 `pnpm session:inspect` 或会话记录核对 image 块。
- 「15. 审阅 plan」：用 plan mode 启动同样的 Issue，确认规划时能读到附件路径上的文件。
- 「双 Agent 选择走查」：用 Codex 重复 5、6。
- 验收会话里 `vibench issue` 的输出。
- 托管页上看 Issue 页的缩略图。

粘贴和拖拽在自动浏览器里难以真实触发，由故事里的合成事件覆盖，走查里注明。多设备只在 Orbit 在线时测（先查 `GET /api/devices`），不在线就在总结里写明没做。

### 风险与待定

- **Claude 对大图的处理**：Server 用 3.75 MiB / 8000 像素做保守判断。实现时要实测一张 9000 像素宽的 PNG 经 SDK 发出会怎样：若 Claude Code 自己会缩放，可以放宽；若整个回合失败，现有判断就是必要的。结论写进 `kb/docs/claude-code-behavior.md`。
- **plan mode 下读 cwd 之外的文件**：`bypassPermissions` 不受限，但 plan mode 读附件目录可能会触发许可请求，变成一张卡片。实测；需要时在 `sdk-driver.ts` 的 options 里加 `additionalDirectories: [attachmentRoot]`。这属于 Agent 的运行参数，不是业务逻辑。
- **Server 对 claude 回显的解析**：`agents/claude/view.ts` 等处理 `type: 'user'` 的地方，要确认 `content` 是数组（image 块 + text）时不出错。`pnpm stack check-transcripts`、`session:inspect` 只认字符串内容的地方也要同步。
- **Codex `localImage`**：0.166.0 有这个字段。版本不符时按契约明确失败，不要静默丢图。
- **iOS 照片**：不设 `accept` 时，Safari 从相册选图一般会转成 JPEG，但不确定。如果拿到 HEIC，它只是普通文件（没有缩略图，只给路径）。实机核对一次，记到 Web 文档。
- **数据库变大**：附件字节存在 SQLite 里（最多 20 × 16 MB / Issue）。live 只有一份数据库，备份照旧整库复制。真成问题时再考虑移到 Server 的数据目录，这次不做。
- **协议升级**：`PROTOCOL_VERSION` 升到 12 后，dev Dispatcher 会退出，要手动 start。子设备（Orbit）配对在 dev 上，下次上线时从 dev 自动升级（live 接不了子设备，部署 live 不牵涉它）。部署不在本 plan 里，由用户决定。
- **粘贴来源的分类**：`classifyPaste` 的规则来自对常见来源的推断，要在 Chrome 和 Safari 上核对；不符就调规则，并把核对结果写进测试注释。
