---
created: 2026-11-18
tags:
  - cli
  - server
  - web
  - auth
  - skill
---

# 一期：命令行客户端的登录与只读

总 plan 见 [index.md](index.md)；共用的概念（命令行客户端、两种模式、三档权限、只在本机）在那里。这是第一期。

## PRD

### 背景

见总 plan。这一期先让会话外的命令行能登录、能读。

### 目标

终端里的 agent 登录以后，能看 Vibench 的概况和项目列表，能读任意项目的 Issue，以及 Issue 的会话、plan、评论、动态、产物。你在 Web 上批准和管理这些客户端。

### 功能与交互

**登录**

- agent（或者你自己）在终端运行 `vibench login --name <名字>`。命令行打印验证码（`XXXX-XXXX`）和批准链接，然后等你批准。可以指定最多等多久；到时没批就退出并说明，再运行一次会接着等同一个申请。
- 申请 10 分钟内有效，过期了要重新申请。
- 只能在这台 Mac 上发起，从手机连过来的请求不行。

**批准页**

- 在本机浏览器或手机上打开批准链接。页面显示客户端名字、申请时间和验证码。你核对验证码，选一档权限（默认只读），点批准，或者拒绝。
- 用通行密钥登录的（手机上），批准前要先验证一次，和管理通行密钥一样。
- 申请已过期、已批准或已拒绝的，页面会说明，不能再操作。
- 命令行那边：批准后打印登录成功和所给的权限；被拒绝、已过期各有对应的提示。

**账号页的「命令行客户端」一栏**

- 列出已批准的客户端：名字、权限、批准时间、最后使用时间。
- 可以改名字、改权限（改权限同样要先验证），也可以撤销（确认后生效，客户端的下一条命令报未登录）。
- 有个「输入验证码」的入口：在手机上点不了终端里的链接时，手动输入验证码，进到同一个批准页。
- 还没有客户端时，这一栏用一句话说明怎么在终端里登录。

**读命令（客户端模式）**

- `vibench whoami`：连的是哪个 Vibench、客户端名字、权限。
- `vibench overview`：全部项目的概况，包括等你处理的事和进行中的 Issue，和 Workbench 看到的是同一份数据。
- `vibench projects`：项目列表。
- `vibench issues`：一个项目的 Issue 列表。默认不列已完成和已取消的，`--all` 全部列出，`--status` 按状态筛选。
- `vibench issue N`，以及现有的全部读命令（会话、消息、plan、提交、产物、动态、评论）：用法和会话里一样，只是客户端模式下必须指明 Issue 的序号。
- **选项目**：`--project` 后面给项目 id 或项目名（不分大小写；有重名时把它们列出来，让它改用 id）。不给 `--project` 时，按当前目录匹配本机项目的目录；匹配不到就报错，并列出全部项目。
- `vibench logout`：撤销这个客户端，并删掉本机保存的登录信息。
- 出错时的提示：
  - 没登录，或者已被撤销：说明怎么登录。
  - 权限不够：说明要到账号页去改。
  - 命令行和 Server 的版本不一致：说明要用主机装的那份命令行。
  - 连不上 Server。

**skill**

- `vibench skill` 打印一份 skill 文本。在任何地方都能运行，不联网。内容包括：
  - 什么时候用它；
  - 先运行 `whoami`，没登录就运行 `login`，并把链接和验证码原样转告用户；
  - 怎么选项目；
  - 读命令表；
  - 在 Vibench 的会话里时，以会话说明为准。

  这一期的 skill 只讲读。
- 用 `skm install --cmd "vibench skill"` 把它装给终端里的 agent。

**会话里**

- 会话里命令行的行为和用法说明都不变。`login`、`logout`、`whoami` 在会话里一律拒绝。
- 在会话外看 `--help`，会多一段客户端模式的命令。

### 不做的事

- 创建 Issue、写评论：放到二期。一期里批准时即使选了「读 + 创建」，客户端也只能读。
- 其余见总 plan 的「不做的事」。

### 验收标准

1. 在终端运行 `vibench login --name X`，能看到验证码和链接；在本机浏览器打开链接，核对验证码、选只读后批准，终端显示登录成功；`whoami` 的结果对得上。
2. 在手机上（托管 Web），从账号页「输入验证码」批准另一次登录。
3. `overview`、`projects`、`issues` 的内容和 Web 上一致。在项目目录里不带 `--project` 能列出这个项目的 Issue；在无关的目录里报错，并列出全部项目。
4. 读出任意项目一个 Issue 的详情、plan 和评论，内容和 Web 上一致。
5. 在账号页改名字、改权限后，`whoami` 跟着变；撤销后，下一条命令报未登录。
6. 会话里 Agent 的读命令和以前一样；在会话里运行 `vibench login` 会被拒绝。
7. 从手机连过来的请求，既不能发起登录，也不能用客户端的登录访问（由单元测试守住）。
8. 装好 skill 的终端 claude 能自己完成登录（把验证码转告你），并回答「Vibench 里现在有什么在等我」。

## Tech Design

### 现状

- **`/api` 的登录**（`apps/server/src/http/app.ts`）：
  - `versionGate` 之后的中间件读 cookie `vibench_session`，交给 `auth.authenticate()`。按入口区分：隧道来的只收通行密钥登录，本机入口只收密码登录（安全评审 #12）。通过后把 `user`、`authenticated` 放进 context。
  - 不用登录的路由列在 `ANONYMOUS_PATHS`。
  - `verified(c, auth)` 调 `auth.requireRecentVerification()`：通行密钥登录要在 5 分钟内验证过，密码登录直接通过。哪些操作要验证，记在 `apps/server/src/http/api-contract.ts` 的 `API_VERIFICATION`。
  - 请求正文的上限按 `c.get('authenticated')` 区分已登录和未登录（`readBody`，`apps/server/src/http/body.ts`）。
- **本机判断**：`fromThisMachine(incoming)`（`apps/server/src/http/loopback.ts`）要求对端地址、Host、X-Forwarded-For 都是回环；`/dispatcher/pair` 已经在用。经隧道来的请求没有 node 请求。
- **`/agent/v1`**（`apps/server/src/http/agent.ts`）：
  - 挂在 `/api/*` 的中间件之外，不经隧道。中间件凭 `X-Vibench-Session` 加 `Authorization: Bearer <会话凭据>`（`domain/agent-access.ts` 的 `verifyCredential`）找到 `SessionRow`。
  - 读函数在 `apps/server/src/domain/agent-api.ts`，参数都是 `SessionRow`：项目取 `requireIssue(tx, session.issueId).projectId`，`current` 和 `session.issueId` 比较，文件投递用 `session.deviceId`。
  - 每个回答都带 `X-Vibench-Cli-Version`。
- **CLI**（`apps/cli`）：
  - 流程：`main.ts` 先看是不是管理命令，管理命令在会话里拒绝，是否在会话里由 `admin/commands.ts` 的 `inSession(env)` 判断。然后 `parseArgs`（`args.ts`），再由 `sessionAccess(env)` 从环境变量取会话凭据，经 `client.ts` 的 `send()` 访问 `/agent/v1`，最后由 `render.ts` 输出文字。
  - 读命令的用法来自 `@vibench/prompts` 的 `READ_COMMANDS`。
  - 自升级（`main.ts` 的 `upgrade()`）只替换 `ownership()` 为 `own` 的二进制。会话外没有 `VIBENCH_DEVICE_HOME`，结果是 `unknown`，所以客户端模式不会替换自己。
  - CLI 现在不依赖 `@vibench/connection`。
- **Web**：账号页 `apps/web/src/pages/AccountPage.tsx` 挂着 `PasskeySection`、`NotificationSection`；`features/account/` 下有 `VerifySheet`（通行密钥验证）、`EditableName`。路由在 `apps/web/src/app/routes.tsx`、`paths.ts`。Storybook 的假 Server 是 `apps/web/src/storybook/fake-server.ts`。
- **项目数据**：`Project`（`packages/http/src/common.ts`）带 `deviceId` 和 `path`（仓库根目录），`GET /api/projects` 返回它们。

### 数据变动

新表 `cli_clients`。迁移按 `apps/server/AGENTS.md`「迁移」，对着拷贝生成。

| 列 | 说明 |
|---|---|
| `id` | `cli_…` |
| `userId` | 批准它的账号。令牌登录时，context 里的 `user` 就是这个账号：`/api` 的处理函数用 `c.get('user').id` 取「上次的选择」等数据。待批准时为空 |
| `name` | 申请时给的名字，可以改 |
| `permission` | `read` \| `write` \| `start`；待批准时为空 |
| `tokenHash` | 令牌的 sha256。批准后，第一次轮询取走令牌时生成 |
| `deviceCodeHash`、`userCode` | 申请时的 device code 的哈希，和验证码（`XXXX-XXXX`，不用容易混淆的字符）。令牌取走后两列都清空，所以同一个 device code 只能取到一次令牌 |
| `requestedAt`、`expiresAt` | 申请时间、过期时间（申请后 10 分钟） |
| `approvedAt`、`deniedAt`、`lastUsedAt` | 批准、拒绝、最后使用的时间 |

- 待批准和已拒绝的行过期后删除。在申请和轮询时顺手清理，不另起定时器。
- 同时待批准的申请最多 5 个，超过返回 429。
- `lastUsedAt` 在令牌鉴权时更新，按分钟节流，避免每个请求都写库。

### 逻辑变动

**`packages/http`（单独提交，提交说明写明原因）**

- 新增 `CliPermission = 'read' | 'write' | 'start'`、`CliClient`（id、名字、权限、批准时间、最后使用时间），以及 `CliAuthorization`（批准页看到的名字、验证码、申请时间、状态）。
- 新增申请、轮询、批准、修改客户端的请求和响应类型。
- `AgentIssueListItem`（`packages/http/src/agent.ts`）加两个可选字段：`attention`（`AttentionReason | null`，取 Issue 的 `attention.reason`）和 `updatedAt`。会话模式也带上，旧版命令行会忽略它们。

**`packages/connection`**

- `API_VERSION` 57 → 58。
- 更新 `apps/server/src/http/api-contract.ts`：加上新路由，`API_VERIFICATION` 里加批准和改权限。然后在根目录运行 `pnpm api:contract --record --base HEAD`。

**Server · `apps/server/src/auth/cli-clients.ts`（新）**

`CliClientService` 提供以下方法：

- `request(name)`、`poll(deviceCode)`：CLI 发起申请、轮询结果。
- `describe(userCode)`、`approve(userCode, userId, permission)`、`deny(userCode)`：批准页用。
- `list()`、`update(id, { name?, permission? })`、`revoke(id)`：账号页用。
- `authenticate(token)`：返回客户端和它的账号，同时更新 `lastUsedAt`。

**Server · 路由（`apps/server/src/http/app.ts`）**

| 路由 | 谁调 | 作用 |
|---|---|---|
| `POST /api/cli/authorizations` | CLI，匿名，只收本机 | 给名字，得到 device code、验证码、批准链接、过期时间和轮询间隔 |
| `POST /api/cli/authorizations/token` | CLI，匿名，只收本机 | 用 device code 轮询，结果是 `pending` / `denied` / `expired` 之一，或者令牌（只给一次） |
| `GET /api/cli/authorizations/:code` | Web | 批准页要显示的名字、申请时间、状态 |
| `POST /api/cli/authorizations/:code/approve`、`/deny` | Web | 批准（带上权限，要最近验证过）或拒绝 |
| `GET /api/cli/clients`，`PATCH`、`DELETE /api/cli/clients/:id` | Web | 列表；改名字或权限（改权限要最近验证过）；撤销 |
| `GET /api/cli/whoami` | CLI | 自己的名字和权限 |

- 两条匿名路由加进 `ANONYMOUS_PATHS`。处理函数里检查请求不经隧道、且 `fromThisMachine` 判为本机，否则 403 `local_only`。测试里怎么给出 node 请求，参照 `/dispatcher/pair`。
- Web 用的批准和管理路由只收 cookie 登录，客户端令牌来调一律 403 `client_not_allowed`。本机入口和隧道都能用，所以手机经托管 Web 也能批。
- 批准链接，Server 尽量给两条：
  - 托管 Web 的：`config.webOrigin` + `/cli/authorize?code=…`，在手机上点。
  - 本机浏览器入口的：Server 现在不一定知道本机 Web 的地址，实现时先确认。不知道就只给托管的那条加验证码。

  CLI 把链接原样打印出来。

**Server · `/api/*` 中间件**

- 带 `Authorization: Bearer` 且没有 cookie 的请求：
  - 只收本机来的（不经隧道，且 `fromThisMachine`）。
  - 用 `CliClientService.authenticate()` 验证令牌，失败返回 401 `unauthorized`，和没登录同一个码，CLI 统一提示重新登录。
  - 成功后在 context 里放 `user`，另加一个新的 `client`。`authenticated` 不放：用到它的路由（通行密钥、推送、终端）都不在白名单里。
  - `readBody` 的上限改成：有 `authenticated` 或 `client` 都算已登录。二期创建时，长描述靠这一条才不会被匿名上限挡掉。
- 白名单：按「方法 + 路由模式」列成一张表，二期往里加。一期只有：
  - `read` 及以上：`GET /api/projects`、`GET /api/workbench`、`GET /api/issue-choices`、`GET /api/cli/whoami`。
  - 不在表里的一律 403 `client_not_allowed`。

**Server · `/agent/v1` 的第二种身份（`apps/server/src/http/agent.ts`、`domain/agent-api.ts`）**

- **先重构**：新增 `AgentScope { projectId, issueId: string | null, sessionId: string | null, deviceId: string | null }`，读函数改成收它。会话凭据算出的范围是 `{ projectId: 会话所属 Issue 的项目, issueId, sessionId, deviceId }`。现有测试原样通过，就说明重构没改行为。
- **中间件**：带 `X-Vibench-Session` 的照旧走会话凭据。没有的，看 `Authorization: Bearer <客户端令牌>` 加 `X-Vibench-Project: <项目 id>`：
  - 只收本机来的。
  - 缺项目头返回 400，项目不存在返回 404。
  - 客户端权限要 `read` 及以上（一期所有读路由都允许）。
- **客户端的范围**：`issueId`、`sessionId` 为 null。`deviceId` 取这台 Mac 上在线的本机设备：gateway 的 `isLoopback`，`apps/server/src/runtime.ts` 已经把它传给了 owner 命令。没有在线的本机设备时为 null，文件投递按现有规则返回 `path: null` 加原因。
- **客户端没有「本 Issue」**：
  - `current` 一律为 false。
  - 不带序号的 `GET /issue` 返回 400。
  - `POST /reports` 和 `POST .../comments` 返回 403 `client_not_allowed`，评论到二期再放开。
- 列表加上 `attention`、`updatedAt`。
- `X-Vibench-Cli-Version` 照常给；客户端模式的 CLI 不会替换自己（见「现状」）。

**Web**

- 新页面 `/cli/authorize?code=…`（`routes.tsx`、`paths.ts`）：
  - 显示名字、验证码、申请时间，三档权限单选（默认只读），批准、拒绝两个按钮。
  - 申请已过期或已处理时显示对应状态。
  - 需要验证时走现有的 `VerifySheet`。
  - 托管 Web 也要能打开这个路由。
- `apps/web/src/features/account/CliClientSection.tsx`，挂在 `AccountPage` 的 `PasskeySection` 旁边：客户端列表、改名字（`EditableName`）、改权限、撤销、输入验证码后去批准页。
- API client 和 FakeServer 加上对应的函数和示例数据。
- 措辞定稿前对一遍 `kb/docs/glossary.md`；「命令行客户端」和三档权限的显示名先写进术语表。

**CLI**

模式判断沿用 `inSession(env)`：会话模式行为不变；客户端模式下没登录就报错，并说明怎么登录。新增的命令：

```
vibench login [--name <名字>] [--server <地址>] [--wait <秒>]
vibench logout                           撤销这个客户端，删掉本机的令牌
vibench whoami                           Server、客户端名字、权限
vibench overview                         全部项目的概况（GET /api/workbench）
vibench projects                         项目列表（GET /api/projects）
vibench issues [--project P] [--status s1,s2] [--all]
vibench issue N [--project P]            以及现有的全部读命令，客户端模式下 --issue N 必填
vibench skill                            打印 SKILL.md（任何地方都能用，不发请求）
```

- **新模块**：
  - `src/login.ts`：申请、轮询、凭据文件。
  - `src/client-mode.ts`：确定 Server 地址、选项目、两套接口各自的请求头。
  - `src/skill.ts`。

  `render.ts` 加概况和项目两种输出。发请求前仍然先调 `bypassProxy()`。
- **登录**：
  - 在 `--wait` 的时长内，按 Server 给的间隔轮询；到时没结果，退出码 4。
  - 申请的 device code 存进凭据文件，再运行一次 `login` 会接着等同一个申请，过期了才重新申请。
- **凭据文件**：`~/.config/vibench/credentials.json`，权限 0600，按 Server 地址分条存。`VIBENCH_CONFIG_DIR` 可以换目录（测试用）。
- **Server 地址**，按优先级取：`--server` > `VIBENCH_SERVER` > 凭据文件里唯一的那一条 > 这台 Mac 上安装版的本机地址（动态 import `src/admin/config.ts`，读 `server.port`）。
- **版本头**：`/api` 有版本闸门，CLI 要带 `@vibench/connection` 的 `API_VERSION_HEADER` 和 `TUNNEL_VERSION_HEADER`。依赖用 `pnpm add` 加。版本不一致时报「命令行和 Server 版本不一致」，并说明要用主机装的那份（`~/.vibench/bin/vibench`）。
- **选项目**：
  - `--project` 给 id 或项目名，不分大小写；有重名时列出来，让它改用 id。
  - 不给时，用当前目录去匹配 `GET /api/projects` 里各项目的 `path`，取最长的前缀。CLI 不知道哪台设备是本机，所以同一路径对上多个项目时，也列出来让它用 `--project`。
  - 匹配不到就报错，并列出全部项目。
- **`issues`**：客户端模式默认不列 `done`、`cancelled`；`--all` 全部列出，`--status` 筛选，都在本地做。
- **`--help`**：会话里看到的用法不变；会话外多一段客户端模式的命令。`login`、`logout`、`whoami` 在会话里拒绝。
- **`vibench skill`**：
  - frontmatter：`name: vibench`；description 写清楚什么时候触发：用户问到 Vibench 里的项目、Issue、等自己处理的事，或者要回顾某个 Issue。
  - 正文：什么时候用；先 `whoami`，没登录就 `login --name … --wait 60`，并把链接和验证码原样转告用户；怎么选项目；命令表（读命令复用 `READ_COMMANDS`）；在 Vibench 会话里时以会话说明为准。
  - 命令写成这个二进制自己的绝对路径（`process.execPath`；从源码运行时退回 `vibench`）。
- 版本号 0.21.0 → 0.22.0。

**文档**：按总 plan「各期都要更新的文档」中属于一期的部分，跟代码在同一个提交里。

### 实施步骤

- [x] `packages/http` 和 `API_VERSION`（单独提交，写明原因）
- [x] Server：迁移 → `cli-clients.ts` → 路由 → `/api` 中间件的令牌鉴权和白名单
- [x] Server：`AgentScope` 重构（现有测试原样通过）→ `/agent/v1` 的客户端身份 → 列表加 `attention`、`updatedAt`
- [x] Web：批准页、账号页的一栏、API client、FakeServer；在 dev 组里截图看一眼
- [x] CLI：客户端模式、登录、读命令、skill、帮助
- [x] 文档
- [x] 收尾：根目录 `pnpm test --changed`、`pnpm typecheck`、`pnpm test:hosted --changed`（这一期改了登录和账号页，具体跑哪些由 `apps/e2e/src/hosted-changes.ts` 决定）；按 `kb/docs/reliability-checklist.md` 逐项核对
- [x] 审阅与返工：放弃只认本机、开放子设备入口、批准页改到 `/account/cli/authorize`（见 `index.md` 开头的变更说明），API 最终为 60
- [x] `pnpm stack` 走查（含子设备入口）
- [x] 发布到 live（a5838812，API 60，0.23.0）；`skm install`；Orbit、node 升级；终端 claude 登录与读、node 跨设备登录实测通过

### 测试与验证

**单元测试**（先写测试再实现）

- Server，新文件 `test/cli-clients.test.ts`：
  - 申请；轮询的四种结果；令牌只给一次；过期清理；申请数上限；拒绝；撤销后返回 401。
  - 经隧道来的和非本机的申请、轮询、令牌访问都被拒。
  - 三档权限各自能调和不能调的路由。一期三档都只能调读的路由。
  - 批准和改权限要最近验证过：用通行密钥登录、验证已过期的情况。
  - 客户端令牌调 Web 的管理路由被拒；`lastUsedAt` 节流。
- Server，`/agent/v1`：
  - 客户端能跨项目读。
  - 缺项目头 400，项目不存在 404，不带序号的 `GET /issue` 400，评论和 report 403。
  - `current` 为 false。
  - 没有在线的本机设备时，文件的 `path` 为 null。
  - 会话凭据的现有测试原样通过。
- CLI：
  - `test/support/fake-server.ts` 加上登录流程和客户端身份。
  - 新增 `test/login.test.ts`：申请；等待超时，退出码 4；再次运行接着等同一个申请；凭据文件权限 0600；`logout`。
  - 新增 `test/client-mode.test.ts`：Server 地址的优先级；选项目的各种情况；版本不一致的提示；会话里拒绝 `login`。
  - 新增 `test/skill.test.ts`：frontmatter、命令表、绝对路径。
  - `test/args.test.ts` 补上新参数。
  - `binary.test.ts` 加一条：编译出的二进制登录后跑通 `overview`。
  - CLI 的测试一律给子进程临时的 `HOME` 和 `VIBENCH_CONFIG_DIR`，不读写真实的 `~/.config/vibench`，也不会找到 live 的 Server。

**`pnpm stack` 走查**（这几步写进 `kb/docs/acceptance-steps.md`「会话外的命令行」）

1. 编译 CLI，运行 `login --server <stack 的地址> --name stack-check`。在 Web 打开链接，选只读并批准；`whoami` 的结果对得上。
2. 运行 `overview`、`projects`、`issues`。在项目目录里不带 `--project` 运行 `issues`；换一个目录，确认报错并列出了项目。
3. 运行 `issue N`、`plan --issue N`、`comments --issue N`，和 Web 上对得上。
4. 在一条真实会话里运行 `vibench issues`，会话模式的行为没变；`vibench login` 被拒绝。
5. 在账号页改名字、改权限后，`whoami` 跟着变；撤销后，下一条命令报未登录。

**发布到 live 之后**（`./deploy_all.sh` 先问用户）

1. 经用户确认，运行 `skm install --cmd "vibench skill"`。
2. 开一个终端 claude，让它登录（用户在手机上批准）、看概况、读一个 Issue。

**提交尾注**：Server、CLI 的提交写 `Verified: unit, walkthrough, hosted`，Web 的提交写 `Verified: unit, manual, hosted`。

### 风险与待定

- **本机浏览器的批准链接**：Server 现在不一定知道本机 Web 入口的地址，实现时先确认。不知道就只给托管 Web 的链接和验证码，在本机浏览器里可以从账号页输入验证码。
- **匿名的申请路由**：本机的任何进程都能发起申请。滥用由申请数上限挡住，而且每个申请都要人来批。
- **按目录选项目**：只匹配项目的根目录，在 Vibench 建的 worktree 目录里要带 `--project`（总 plan 里写了这次不做）。
