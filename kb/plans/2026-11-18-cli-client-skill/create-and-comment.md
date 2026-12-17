---
created: 2026-11-18
tags:
  - cli
  - server
  - web
  - skill
---

# 二期：创建 Issue 与评论（命令行客户端与会话）

总 plan 见 [index.md](index.md)，依赖一期 [login-and-read.md](login-and-read.md) 做好的登录、白名单、`AgentScope` 和 CLI 的客户端模式。这一期还让 Vibench 启动的会话在本项目建草稿 Issue（2026-11-18 定：并进二期，不能启动，没给的设置用上次的选择，只限本项目）。

## PRD

### 背景

一期做完后，终端里的 agent 能读但不能写。你在终端里和 agent 讨论出一件事，还得自己去网页上建 Issue、贴截图；agent 看完某个 Issue 有想法，也没法留在那个 Issue 上。

Vibench 自己启动的会话也一样：你在会话里说「把这个拆成一个单独的 Issue」，它只能写在回复里，你再去网页上建。

### 目标

- 有「读 + 创建」权限的客户端能建草稿 Issue（可以带图片），也能写评论。
- 有启动权限的客户端，建完可以直接启动。
- Vibench 启动的会话能在本项目建草稿 Issue（可以带图片）。
- 在时间线上看得出是哪个客户端、哪条会话建的 Issue，哪个客户端写的评论。

### 功能与交互

**创建 Issue**

- 命令是 `vibench issue create`，标题必填，描述直接给或者从文件读。
  - 图片可以带多张，在描述里用 `![[名字]]` 指定每张出现的位置。
  - 可以选在主分支还是 worktree 里做，可以加额外要求，可以指定依赖的 Issue。
- 没给的设置（设备、Agent、Model 等），和在网页上新建时一样：用你上次的选择，没有再用默认值。客户端建 Issue 不会改动你「上次的选择」。
- 默认建成草稿。加 `--start` 就建完直接启动，这需要启动权限。
- 描述原样保存，不改写，也不去掉首尾空白。
- 图片：
  - 发送之前先在本地全部检查一遍：文件存在、每张不超过 16 MiB、最多 20 张、名字不重复、描述里引用的名字都有对应的文件。有一处不对就一张都不上传、Issue 也不建，并说清楚是哪个文件、什么问题。
  - 支持 PNG、JPEG、GIF、WebP。上传时带上图片的宽高，这样 Agent 能看到图本身，而不只是路径。
- 建成后输出项目、序号、标题，以及是草稿还是已启动。
- 带了 `--start` 但没能启动（比如主分支被别的 Issue 占着）：Issue 已经建好，照常输出，另起一行说明没启动的原因。
- 权限不够：说明要在账号页给这个客户端相应的权限。

**评论**

- `vibench comment --issue N --text ...`：在任意项目的 Issue 上留评论，需要「读 + 创建」或以上的权限。
- 评论在 Issue 的动态里显示客户端的名字。

**会话里建 Issue**

- 同一个 `vibench issue create`，参数、图片的规则和客户端一样。
- 只能建在这条会话所属的项目，不接受 `--project`。
- 只能建草稿，不接受 `--start`：启不启动由你在 Web 上决定。
- 没给的设置用你上次的选择，没有再用默认值，和客户端一样；也不改动你上次的选择。
- 一条会话最多建 10 个，超过报错。
- 做事的会话才能建，和写评论一样；Reporter 不能。
- 子设备上的会话建不了，报错说明原因（见「风险与待定」）。
- 什么时候建，写进会话说明，就一句：你要求时建；自己发现的、不属于本 Issue 的事，先在回复里提出，你同意再建；建完把序号告诉你。

**时间线**

- 客户端建的 Issue，在「创建」那条记录里显示是哪个客户端建的。
- 会话建的 Issue，在「创建」那条记录里显示是哪个 Issue 的哪条会话建的；原 Issue 的动态里也记一条「建了 #N」，能点到新 Issue。
- 客户端撤销或改名、会话删除或改名以后，已有的记录仍显示当时的名字。

**skill**

- 加上创建、带图片、写评论的用法。
- 加上几条约定：默认建草稿，用户明说了才用 `--start`；建完把序号告诉用户。

### 不做的事

- 其它写操作：改已建的 Issue、取消、搁置等。
- 会话建 Issue 时启动它，或者建到别的项目。
- Issue 之间的父子关系：只记来源，不做层级，不影响状态和关注。
- 其余见总 plan 的「不做的事」。

### 验收标准

1. 「读 + 创建」的客户端建一个带一张 PNG、一张 JPEG 的草稿，描述里两张图在指定的位置。在 Web 上能看到这个草稿、两张图和创建来源。
2. 不指定 Agent、Model 时，用的是你上次的选择；建完以后，网页上新建 Issue 的默认选择没有变。
3. 只读的客户端建 Issue、写评论都被拒绝，并提示去账号页改权限。
4. 「读 + 创建」的客户端带 `--start` 被拒绝；改成可以启动后再运行，会话启动，Agent 收到的第一条消息里有那两张图。
5. 客户端写的评论在 Web 的动态里显示客户端的名字，用 `vibench comments` 能读回来。
6. 有一张图片不存在或超过大小时，一张都不上传，Issue 也不建，报错说清是哪一张。
7. 终端里的 claude 按你的话建一个带截图的草稿，你在手机上核对。
8. Vibench 会话里的 claude 按你的话在本项目建一个带图的草稿：新 Issue 的「创建」记录显示来源 Issue 和会话，原 Issue 的动态里有「建了 #N」；网页上新建 Issue 的默认选择没变。
9. 会话带 `--start` 或 `--project` 建 Issue 被拒绝；Reporter 会话、已达上限的会话建 Issue 被拒绝（由单元测试守住）。

## Tech Design

### 现状

- **创建**：`POST /api/projects/:projectId/issues`（`apps/server/src/http/app.ts`）按 `createIssueBody`（`apps/server/src/http/schemas.ts`）读正文。字段有 `deviceId`、`agent`、`model`、`effort`、`title`、`description`、`initialKind`、`planMode`、`workspace`、`extraRequirements`、`dependsOn`、`attachments` 等，另有 `start`。
  - 处理函数调 `IssueService.createDraft(projectId, input, userId)`（`apps/server/src/domain/issues.ts`）。它会：
    - 调 `rememberChoices`（`domain/issue-choices.ts`），写下账号「上次的选择」；
    - 调 `markPresetUsed`（`domain/agent-presets.ts`）；
    - 记一条 `created` 活动，数据是 `{ title, description, extraRequirements }`。
  - `start` 为 true 时，接着调 `sessions.startIssue()`，返回结果里带 `startError`。
- **附件**：`POST /api/attachments` 直接收文件字节，名字和图片宽高放在 query 里（隧道传不了 multipart），返回 `upload`，创建时在 `attachments` 里引用。规则在 `packages/connection/src/attachments.ts`：`ATTACHMENT_MAX_BYTES`（16 MiB）、`ATTACHMENTS_PER_ISSUE`（20）、`attachmentName`、`uniqueAttachmentName`、`attachmentPlaceholder`、`findPlaceholders`。
- **评论**：会话的 `POST /agent/v1/.../comments` 由 `SessionService.comment()`（`apps/server/src/domain/sessions/service.ts`）处理。只允许做事的会话，作者存一份快照 `{ type: 'agent', … }`，经 `recordComment` 记成活动。
  - `CommentAuthor`（`packages/http/src/activities.ts`）现在只有 `user` 和 `agent` 两种，`AgentComment.author`（`packages/http/src/agent.ts`）也一样。
- **Web 的措辞**：在 `apps/web/src/lib/activities.ts`，包括评论的 `elsewhere`，以及 `actorOf` 一类判断是谁做的（`Actor = 'you' | 'agent' | 'system'`）。Workbench 的故事断言了评论的措辞。
- **会话凭据**：只在 `/agent/v1` 用（`X-Vibench-Session` 加 `Authorization: Bearer`，`domain/agent-access.ts` 的 `verifyCredential`）。`agentEnv` 给会话的 `VIBENCH_URL`，主机上的会话是 `http://127.0.0.1:<端口>`，子设备上的是 `publicUrl`。
- **子设备的入口**（`apps/server/src/http/device-entry.ts`）只放行 `/dispatcher`、`/agent/v1`、`/cli/download`、`/healthz`，`/api` 一律 404。2026-11-18 查 live：204 条会话全在 Atlas 上。
- **评论作者的快照**：`CommentAuthor` 的 `agent` 是 `{ issueId, issueNumber, sessionId, sessionName }`。
- **一期之后**：客户端令牌经 `/api` 的白名单（只有读的路由）和 `/agent/v1` 的 `AgentScope` 访问；评论和写路由对客户端返回 403 `client_not_allowed`；`readBody` 已经把客户端当成已登录。

### 逻辑变动

**`packages/http`（单独提交，提交说明写明原因）**

- `CommentAuthor` 加一种 `{ type: 'client'; clientId: string; name: string }`；`AgentComment.author` 加 `{ type: 'client'; name: string }`。
- `created` 活动加可选的 `by`：`{ type: 'client'; clientId; name }` 或 `{ type: 'agent'; issueId; issueNumber; sessionId; sessionName }`。和 `CommentAuthor` 里除 `user` 以外的两种同形，定义成一个类型，两处共用。
- 新增一种活动，记在原 Issue 上：这个 Issue 的会话建了别的 Issue。数据是 `{ issueId, issueNumber, title, sessionId, sessionName }`，快照。kind 的名字对过术语表再定。
- 新错误码 403 `session_not_allowed`（会话凭据调了白名单之外的，或者建到别的项目、带了 `start`）、429 `issue_limit`（这条会话建的已满 10 个）。
- `API_VERSION` 58 → 59；更新 `api-contract.ts`；运行 `pnpm api:contract --record --base HEAD`。

**Server**

- 白名单加上：
  - `write` 及以上：`POST /api/attachments`、`POST /api/projects/:projectId/issues`。
  - `start`：创建时的 `start` 为 true。中间件看不到正文，所以这一项在路由的处理函数里查。不够时返回 403 `client_not_allowed`，message 说明缺启动权限。
- **`/api` 认会话凭据**：带 `X-Vibench-Session` 和 `Authorization: Bearer` 的请求，用 `verifyCredential` 验证。
  - 不收经隧道来的。子设备的入口本来就不放行 `/api`，不另加判断。
  - 和评论用同一个判断，只放行做事的会话，Reporter 不行。
  - 成功后 context 里放 `user`（会话所属 Issue 的账号）和新的 `session`，`readBody` 也把它当已登录。
  - 白名单：`GET /api/issue-choices`、`POST /api/attachments`、`POST /api/projects/:projectId/issues`。创建时 `projectId` 必须是会话所属的项目，`start` 必须为 false，在处理函数里查，不符返回 403 `session_not_allowed`。
  - 上限：数这条会话建过的 Issue（`created` 的 `by.sessionId`），满 10 个返回 429 `issue_limit`。
- `IssueService.createDraft` 多收一个可选的 `by`（客户端或会话）：
  - 记进 `created` 活动；
  - 有 `by` 时不写账号的偏好，即不调 `rememberChoices`、`markPresetUsed`；
  - `by` 是会话时，同一事务里在原 Issue 记那条新活动。
- `/agent/v1` 的评论：
  - 客户端要有 `write` 权限。
  - 在 `AgentCommands` 里把评论的第一个参数从 `SessionRow` 换成作者：会话或客户端。作者是 `{ type: 'client', clientId, name }`，照样调 `checkComment`，经同一个 `recordComment` 记录。
  - `agentComment()` 的映射也要认 `client`。
- `apps/server/AGENTS.md`「Agent 的写入统一经过 Reporter」的例外里加上：命令行客户端的评论和创建，会话建的草稿。

**Web**

- `apps/web/src/lib/activities.ts`：
  - 评论作者是客户端时：显示名用客户端名，归在 Agent 一侧，因为写它的是终端里的 agent。最后定下来之前，先对一遍术语表。
  - `created` 带 `by` 时，显示创建来源：客户端名，或「#N 的会话名」。
  - 原 Issue 上的新活动：「会话名 建了 #M 标题」，链接到新 Issue。
- FakeServer 的示例数据加一条客户端的评论、一条客户端创建的 Issue、一条会话创建的 Issue 和原 Issue 上的那条记录。

**CLI**

```
vibench issue create --title T (--description <text> | --description-file <path>)
        [--attach <path>]... [--workspace main|worktree] [--requirements <text>]
        [--depends-on N]... [--start] [--project P]
vibench comment --issue N --text T [--project P]
```

- **`src/attachments.ts`（新）**：
  - 在本地一次查完：文件存在；不超过 `ATTACHMENT_MAX_BYTES`；总数不超过 `ATTACHMENTS_PER_ISSUE`；用 `attachmentName` 清洗名字，再用 `uniqueAttachmentName` 去重；描述里的 `![[名字]]`（用 `findPlaceholders` 找）都有对应的文件。
  - 读文件头，量出 PNG、JPEG、GIF、WebP 的宽高，不加依赖。
  - 逐个调 `POST /api/attachments`（超时用 `UPLOAD_TIMEOUT_MS`），全部上传完再创建。
- **默认值**：没给的设备、Agent、Model、起始方式等，先读 `GET /api/issue-choices` 填上，和 Web 的新建页做法一样；还没有的，再退到 Server 的默认值。
- **原样**：`--description-file` 读出的内容不做任何裁剪。
- **结果**：
  - 返回里有 `startError`：照常输出 Issue，另起一行说明原因，退出码 0。
  - 403 `client_not_allowed`：说明要到账号页给这个客户端相应的权限。
- **`comment`**：客户端模式下走 `/agent/v1/issues/N/comments`，带上项目头；会话模式不变。
- **会话模式的 `issue create`**：
  - 地址用 `VIBENCH_URL`，请求头换成会话凭据，同样带一期加的版本头。上传、默认值、结果的输出和客户端模式共用一段代码。
  - `--project`、`--start` 在本地就拒绝（退出码 2），说明会话只能在本项目建草稿。
  - `/api` 回 404 时（子设备的入口），说明子设备上的会话不能建 Issue。
  - 会话里的 `--help` 加上这条命令，标明只有做事的会话能用。
- `render.ts` 加创建结果的输出。
- **skill**：加上创建、带图片、写评论的用法，以及约定（默认建草稿，用户明说才 `--start`，建完把序号告诉用户）。
- 版本 0.22.0 → 0.23.0。

**`packages/prompts`**

- `cliUsage` 开头那句「the only thing it writes is comments」改成能写评论、能在本项目建草稿 Issue；写评论那段之后加两行：`issue create` 的用法（标题、描述、`--attach`，图片的写法指向 `--help`），和「什么时候建」那一句（见 PRD）。三期还会再精简这一段。
- Server 的逐字快照用 `-u` 重录一次，看过 diff 再提交；`kb/docs/agent-messages.md` 的「会话说明」跟着改。旧会话保存的说明不改写。

**文档**：按总 plan「各期都要更新的文档」中属于二期的部分，跟代码在同一个提交里。

### 实施步骤

- [x] `packages/http` 和 `API_VERSION`（单独提交，写明原因）
- [x] Server：白名单加写和启动 → `createDraft` 记录来源（客户端、会话）和原 Issue 上的活动 → `/api` 认会话凭据、上限 → `/agent/v1` 的客户端评论
- [x] Web：三处措辞、FakeServer
- [x] CLI：`attachments.ts` → `issue create`（两种模式）→ `comment` → skill、会话里的 `--help`
- [x] `packages/prompts`：会话说明加建 Issue，重录快照
- [x] 文档
- [x] 收尾：根目录 `pnpm test --changed`、`pnpm typecheck`、`pnpm test:stories`（Workbench 的故事断言了评论的措辞）；按 `kb/docs/reliability-checklist.md` 逐项核对
- [x] 审阅与返工：登录申请有效期 20 分钟、`login --new`、`--wait 0` 查一次；客户端启动的会话记发起者、暂存上传按调用方限额（API 最终 62，CLI 0.24.0）
- [x] `pnpm stack` 走查
- [x] 发布（16730036，API 62，0.24.0，Orbit、node 同步升级）；`skm update vibench`；终端 claude 按用户的话建了带截图的草稿（vibench #98）并留评论，用户在手机上核对通过

### 测试与验证

**单元测试**（先写测试再实现）

- Server：
  - `write` 客户端能上传附件、建草稿；`start: true` 被拒绝。
  - `start` 客户端能建完直接启动。
  - `read` 客户端上传、创建、评论都返回 403。
  - 客户端建 Issue 以后，在 Web 的接口里能看到附件和创建来源，`GET /api/issue-choices` 的结果没变。
  - 客户端评论的作者存成快照：撤销客户端后，评论仍显示它的名字。
  - 会话凭据：能读上次的选择、上传附件、在本项目建草稿；`created` 的 `by` 和原 Issue 上的活动都对；`GET /api/issue-choices` 的结果没变。
  - 会话凭据被拒的：别的项目、`start: true`、白名单之外的路由（403 `session_not_allowed`），Reporter 的凭据，经隧道来的，第 11 个（429 `issue_limit`）。
- Web：`activities.ts` 的单元测试覆盖这两处措辞；`pnpm test:stories`。
- CLI：
  - `test/attachments.test.ts`：四种格式的宽高；超大；超过数量；名字重复时的清洗；文件不存在；描述引用了没给的图。
  - `test/client-mode.test.ts` 补上 `issue create`：没给的选项取自 `issue-choices`；有 `startError` 时退出码为 0；权限不够时的提示。另补 `comment`。
  - 会话模式的 `issue create`：用会话凭据的请求头；`--project`、`--start` 在本地被拒；404 时的子设备提示。
- `packages/prompts`：`cliUsage` 的新两行；Server 的快照。
  - `test/args.test.ts` 补新参数；`test/skill.test.ts` 补写的部分。

**`pnpm stack` 走查**（接着一期的客户端 stack-check，这几步写进 `kb/docs/acceptance-steps.md`「会话外的命令行」）

1. 在账号页把 stack-check 改成「读 + 创建」。
2. 运行 `issue create`，带一张 PNG、一张 JPEG，描述里写上 `![[…]]`。在 Web 的 Issue 页看到草稿、两张图和创建来源；网页上新建 Issue 的默认选择没变。
3. 运行 `issue create --start`，被拒绝，并说明缺启动权限。改成可以启动后再运行，会话启动，用 `pnpm session:inspect` 确认 claude 收到的第一条消息里有那两张图。
4. 运行 `comment`，在 Web 的动态里看到署客户端名字的评论；用 `comments` 读回来。
5. 在一条真实会话里让 claude「把 X 建成一个单独的 Issue，附上这张截图」：Web 上新草稿的「创建」记录显示来源会话，原 Issue 的动态里有「建了 #N」，网页上新建 Issue 的默认选择没变。再让它带 `--start` 建，被拒绝。

**live**（发布前先问用户）：更新 skill；让终端 claude 建一个带截图的草稿、写一条评论，用户在手机上核对。

**提交尾注**：Server、CLI 的提交写 `Verified: unit, walkthrough`，Web 的提交写 `Verified: unit, stories`。

### 风险与待定

- **客户端写的评论在时间线上归哪一侧**：上面建议归 Agent 一侧，显示名用客户端名。定稿前对一遍术语表，有疑问就问用户。
- **带 `--start` 的创建**：除了看权限，还受主分支持有与排队的影响。`startError` 里的各种原因原样转告 agent，不在 CLI 里另作解释。
- **子设备上的会话建不了 Issue**：要支持，得让设备入口放行这三条 `/api` 路由，或者在 `/agent/v1` 另加创建和上传，都是另一件事。live 现在没有子设备上的会话，先不做。
- **会话建得太多**：只靠会话说明里那一句和每会话 10 个的上限。上线后看 live 里会话建的 Issue 有多少是你没要求的，再决定要不要收紧。
- **上限 10 是暂定的**：你一次让它拆七八个 Issue 也够用；不够再调。
