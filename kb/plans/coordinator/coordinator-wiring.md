---
created: 2026-12-01
tags:
  - coordinator
  - server
  - mcp
---

# 把 Coordinator 接到 Server 上：MCP 的端口、几个接口、试验台

总 plan 是 [index.md](index.md) 的第 7 期。依赖第 1 期 [session-start-options](session-start-options.md)、第 4 期 [sessions-recovery](sessions-recovery.md)、第 5 期 [coordinator-loop](coordinator-loop.md)、第 6 期 [coordinator-core](coordinator-core.md)。正式的提示词和对着真实的 claude 走完整个故事在第 8 期 [coordinator-prompts](coordinator-prompts.md)。

第五轮 review（2026-12-01）之后改过：这一版只支持 Server 所在的这台机器，别的设备上的项目新建时被拒绝，`/mcp` 不经子设备入口放行（D234）；Worker 会话的 item 经会话包的读接口取；对 Router 说话的接口返回 `{ entry }`。

## PRD

### 背景

第 5、6 期的 Coordinator 包只在测试里跑过。这一期把它接到 Server 上：有 MCP 的端口，有几个接口，Router 和 Worker 是真实的会话，有一个命令行的试验台。这一期只管「管道是通的」，不管 Router 做得好不好：那要改提示词，是下一期的事，不能让它挡着接线合进去。

### 目标

在试验台上新建一个 Coordinator、对 Router 说一句话，真实的 claude 作为 Router 收到它、调得到 Coordinator 的工具、开出一个真实的 Worker，Worker 的回复回到 Router。Server 和 Dispatcher 在中间任何时候重启，都接得上。

### 功能与交互

**试验台**是一个命令行脚本，对着 `pnpm stack` 起的那套环境（`kb/docs/stack.md`）。它从 stack 的状态文件里读 Server 的地址和登录用的账号，不用另外给。

| 命令 | 做什么 |
|---|---|
| `project <目录>` | 把一个目录登记成这套环境里的项目（用现有的接口），打印项目的 ID |
| `new <项目 ID>` | 新建一个 Coordinator，打印它的 ID |
| `say <ID> <一句话>` | 对 Router 说 |
| `watch <ID>` | 持续打印 Thread 上新出现的 entry，一条一段：ID、谁发的、哪一种、内容；Router 的工具调用带参数和 Thread 上存的返回。每条写明「不送」（本来就不送给 Router 的）还是「待送」。每建一个 batch 打印一行：第几个 batch、第几次尝试、里面是哪几条 entry。Router 的状态变了也打印一行（它是每秒看一次的，很短的状态可能看不到；要准确的经过看 `show` 里各次尝试的时间） |
| `show <ID>` | 打印全貌：概况、Status、Tasks、Decisions、Flags；Worker 的列表、各自的 state、现在的会话 ID；Router 的状态和原因、第几条会话和会话 ID；最近几个 batch 和它们的各次尝试（什么时候开始、结束、结果） |
| `worker <ID> <名字>` | 打印这个 Worker 的信息、它各条会话的 ID、现在这条会话里的内容 |
| `retry <ID>` | Router 停着或在等的时候重试；被拒绝时打印原因 |

**新建的规则**：选一个项目，设备和默认目录取项目的主设备和它的路径。下面几种被拒绝，各有明确的原因：

- 那台设备现在不在线。
- 它在线，但不是 Server 所在的这台机器（它的 Dispatcher 不是经本机回环连上来的）。这一版的 Coordinator 只在主设备上开发和验证，别的设备上的不支持（D234）。
- 它的 Vibench 根目录不知道（设备既没报根目录，也没报 HOME）。
- 它上面的 Claude 用不了：没装、没登录、问设备时没有答复，或者没有 Router 和 Worker 默认要用的 Model。Router 第一版只用 Claude，没有它这个 Coordinator 一步都走不了。Worker 的默认里有 Codex 的，Codex 用不了同样拒绝。

新建时把各 role 默认的 Agent、Model、Effort 定成具体的值存下来：Router 用 Claude 的 Sonnet（这一版固定）；Worker 按 role 取新建者账号里已有的默认（执行、Code Review、验证），没设时是 Claude 的 Opus（D278，用户 2026-12-02）。之后改账号的默认只影响新建的 Coordinator。

除了试验台，界面上没有变化。**设备页的接口列出 Coordinator 的会话的进程**，写着它是哪个 Coordinator 的 Router 或哪个 Worker；没有到 Issue 的链接，也没有「释放」和「结束」：停它要经 Coordinator。设备页上画出这一行推到了第 12 期（用户 2026-12-02，`web.md`「从第 7 期挪来的」），这一期 Web 只收窄到能编译，有 `coordinator` 的行照旧不显示。

### 不做的事

- 第 8 期的：正式的提示词，用真实的 claude 走完故事。
- 第 9 期起的交互、时钟、推送、界面。
- 给界面用的那一整套接口：这一期只做试验台用得着的几个，界面要什么样的到第 11 期再定。
- 试验台不是产品的一部分，不做成 `vibench` 命令行的子命令，不进安装版。

### 验收标准

1. **真实的一圈**：用试验台新建、说一句「开一个 Worker，让它回一句指定的话」。证据要连得起来：Thread 上 Router 的 `open_worker`（参数里的 Agent）、这个 Worker 的会话（确实是那个 Agent）、它的回复（那句指定的话）、送给 Router 的那个 batch 里有这条回复、Router 之后的回复。Worker 用 claude 走一遍，用 codex 走一遍（`pnpm stack up --codex`）。
2. **两种 harness 都收下了真实的工具表**：Claude 的 Router 的会话：`session.started` 上 Coordinator 的 MCP 是 `connected`，第一个回合的 `system/init` 里 Coordinator 的工具和表里 Router 的一组一致（不带 `prompt` 启动的 claude 在第一条输入之前没有 `system/init`，K28）；一个普通的 Claude Worker 第一个回合的 `system/init` 里直接有 Coordinator 的工具，不用先搜（K16：它开着全部内置工具，才是会被藏到搜索后面的那一种）；Codex 的 Worker 的会话里有一次成功的读取调用，Server 的日志里给这条会话回的 `tools/list` 是 Worker 的那一组、之后没有 schema 的错误。
3. 存下 Status、component 和 Thread 现在的样子，关掉试验台、重启 Server，再打开：都和存下的一样，接着说话能继续（`prd.md` 第 10 节 21 的数据部分）。
4. 一个 Claude 的 Worker 正在做一件要几分钟的事、Router 空着时重启 Dispatcher：Worker 自己回来接着做（还是同一条会话），Thread 上是一条「恢复了」的记录，没有「交出去了、多半看不到」那一条，Router 没有因此多一个 turn（重启前后数它的回合），也没有重发；Worker 只做了一遍，做完后 Router 收到下一个 batch，它的会话也回来了（19）。第一次走（`1639f152`）开启回合的那句被记成了 `act`，Router 多了一个回合并重发。D277 在 `bb832971` 补完实现。2026-12-04 在 `1e7fd494` 用真实 Sonnet Worker 补验通过，见下方记录。Codex 的 Worker 照旧会有那一条、叫醒 Router（它的适配层不报 `inHistory`），不在这一条里验。走这一条时确认 stack 开着 `VIBENCH_AUTO_RESUME`，重做时两次重启 Dispatcher 之间隔 5 分钟以上：同一条会话 5 分钟内第二次丢进程不再自动恢复，会记一条叫醒 Router 的「没有恢复」。
5. 用假 Dispatcher 的测试，每条的最后 Thread 上都没有重复的 entry、每次尝试只有一条输入：
   - Router 调了一个工具之后重启 Server。
   - Router 的输入发出去、还没有回执时重启 Server（第 5 期验收标准 6 在 Server 这一层再走一遍；假 Dispatcher 重连时补发什么由每一条自己定）：
     - 假 Dispatcher 重连后补发的原生消息里有这条输入：Router 一直是 `processing`，没有进过 `stopped`，回复到了照常记上。
     - 补完了仍然没有这条输入：这时 Coordinator 才显示「不确定送到没有」。之后回复到了、回合结束的消息列着这条输入：照常记上，batch 做完。没有列（只能推断）：记成不属于任何 batch 的回复，Router 还是 `stopped`。
     - 同样到了「不确定送到没有」，改成先重试：旧会话被停掉，新的一条会话收到 Status、那个 batch 和已经做了的调用；旧会话之后来的回复和工具调用没有记。
   - Router 的回合出错：显示 Router 停了；重试后在同一条会话里接着走。
   - 启动时设备还没连上：Thread 上没有多出「在等设备」「回来了」的记录。
6. `/mcp`：
   - 不带凭据或凭据算错，回 401。`GET` 回 405，带不带凭据都一样。
   - 凭据对、但对不上：路径说的是 Router 而会话是一个 Worker 的；会话是另一个 Coordinator 的；那条会话已经被换掉、Worker 已经归档、Coordinator 已经 `ended`（这一期没有 end，测试里直接把状态写进库）。每种得到的都是一个写明原因的工具错误，HTTP 是 200，Thread 上没有记录，数据没有变。
   - 经浏览器入口到不了（`GET` 也是 404，不是网页）；经中转的隧道到不了；经子设备入口也到不了（404）。
7. 新建时每种被拒绝的情况各有各的原因和错误码，库里没有留下 Coordinator。Claude 被暂停时新建也被拒（409 `claude_halted`）。
8. 旧的 Issue 会话照常：启动、回合中说话、打断各走一遍。
9. 迁移之后的表和两个包的 schema 没有差异。
10. 设备页的接口：真实的一圈跑着时，进程列表的接口里有 Router 和 Worker 各一行，带着 Coordinator 的名字和它是谁；释放、结束对它们不通；它们不在「没人管的」里。Coordinator 的会话结束之后进程还赖着的，和旧会话一样列成没人管的、可以结束。界面上的那一行（设备页的故事、在 stack 的设备页上看一眼）推到第 12 期，见 `web.md`「从第 7 期挪来的」。

### 判据 4 的真实补验（2026-12-04）

在 `1e7fd494` 的隔离 stack 跑了一次。Router 空闲、Worker 正在执行第一步时重启该 stack 的 Dispatcher。Worker 的应用会话和 Claude 原生会话均连续，`runSeq` 从 1 增到 2。结束事件的 `handed` 与 `inHistory` 都包含原输入 item 81，Worker 只收到一次自动接续语，原输入没有重发。仓库只有一行 `START`、一行 `DONE` 和一笔提交 `e2619d0`。

重启前和恢复中，Router 回合数和 batch 尾号都仍是 1。Thread #6 记录 `recovered`，归为 `info`。Worker 交付的 #7 唤起 batch 2，Router 在原会话汇报。证据在 `tmp/2026-12-01-coordinator-backend/evidence/sonnet-follow-up/20261204T015722Z/` 的 `p7-*`。

## Tech Design

### 现状

- **路由**：`apps/server/src/http/app.ts` 的 `createHttpApp(deps)`，路由平铺着写；`/api/*` 先过版本闸门再过登录。登录按这个顺序认：有登录的 cookie 就按 cookie；没有才看会话头和命令行客户端的凭据，这两种只能调各自白名单里的接口（`apps/server/src/http/cli-access.ts`），别的回 403（`session_not_allowed`、`client_not_allowed`）。`app.ts` 没有罩住所有路径的中间件：没有全局的 CORS、访问日志、请求体限制。没登记的路径走 `app.notFound`，回 404。错误统一成 `{ error: { code, message } }`。
- **读请求体**：`app.ts` 里的 `readBody` 按登录状态选上限（没登录的 64 KiB，登录了的是一个 Dispatcher 帧的大小），认的是登录状态，`/mcp` 用不了。`apps/server/src/http/body.ts` 的 `readBodyText(req, 上限)` 可以自己给上限，超了抛 413。
- **四个入口**：主端口全部放行；子设备入口 `apps/server/src/http/device-entry.ts` 放行 `DEVICE_ROUTES` 里的路径（另放行命令行客户端授权用的几个 `/api/` 接口）；浏览器入口 `web-entry.ts` 对 `INTERNAL` 里的路径回 404，别的 `GET` 回网页；中转的隧道（`apps/server/src/relay/ingress.ts`）只放行 `/api/`，别的在进 app 之前就被拒绝。
- **接口的指纹**：算法在 `packages/connection/src/contract.ts`，输入是四样：`packages/http/src/` 下所有的类型、`apps/server/src/http/schemas.ts`、`apps/server/src/http/api-contract.ts`（手写的接口清单，测试核对它和 `app.ts` 一致）、`app.ts` 里字面写的 `app.xxx('/api/...')`。改了要加 `API_VERSION`（`packages/connection`），在根目录跑 `pnpm api:contract --record --base HEAD`：它只往历史里追加新版本的指纹，同一个版本记过了不能再记。
- **错误**：`apps/server/src/errors.ts` 里是 `AppError` 和 `notFound`、`invalidRequest` 几个帮手，不是错误码的清单。现有的：404 `not_found`、400 `invalid_request`、503 `dispatcher_offline`。
- **项目**：`projects` 表有 `deviceId`（主设备）和 `path`。
- **设备**：Vibench 根目录是 `apps/server/src/domain/devices.ts` 的 `vibenchHomeOf(device)`：设备报的根目录，没报就用它报的 HOME 下的 `.vibench`，两样都没有才是空。Server 给某台设备上的会话的地址是 `apps/server/src/domain/agent-access.ts` 的 `AgentAccess.serverUrl(deviceId)`：这台设备的 Dispatcher 是经回环连上来的就是回环地址，否则是配置的公开地址，没配是空。它不看设备在不在线。
- **Agent 和 Model**：`apps/server/src/domain/agent-directory.ts` 的 `AgentDirectory`。`list` 是异步的，去问设备；它的缓存是私有的，设备每次重新连上都会清。公开的同步读法只有 `lastAnswer(deviceId, agent)`：这个进程里上一次完整的答复，重新连上也留着。`agent-selection.ts` 的 `deviceDefaultSelection` 只给内置的默认补 Effort，不会在 Agent 之间换。内置的默认是 `claude-opus-5-5`（`follow-ups.ts` 的 `BUILT_IN_EXECUTION`），Reporter 的是 `claude-sonnet-5-5`（`prompts.ts` 的 `REPORTER_DEFAULT`）。测试用的假 Dispatcher 默认只报 Opus。
- **Claude 运行方式**的设置是按用户存的（`apps/server/src/domain/claude-runtime.ts` 的 `accountClaudeRuntime(tx, userId)`），旧会话在创建时取一份快照。
- **item**：`packages/http/src/sessions.ts` 公开的类型是 `Item`、`ItemWithDetail`、`ItemPage`（`ItemView` 是 Server 里面的别名，带着 Issue 的字段，不是公开的）。`MessageOrigin` 是一组取值，字段的类型是开放的，Web 遇到不认识的值也能显示；现有的约定是它只标 Server 代发的消息，用户自己说的话不带。
- **启动**：`apps/server/src/main.ts` 在监听之前调恢复，那时没有设备连着。测试的 harness（`apps/server/test/support/harness.ts`）用内存库、直接监听，不调恢复。
- **e2e**：`apps/e2e/src/stack.ts` 起一套真实的 Server、编译出的 Dispatcher，能单独重启 Server 和 Dispatcher；状态文件里有 Server 的地址和登录的账号；`up --codex` 才给 Codex 准备登录的凭据。`api.ts` 是带登录的 HTTP 客户端。`apps/e2e/src/hosted-changes.ts` 按路径决定托管的检查跑不跑，新的包要加进去。
- **`pnpm session:inspect`**（`apps/server/src/cli/session-inspect.ts`）只读旧的会话表，默认读 dev 的库，按 Issue 的字段格式化。

### 方案

Server 新加一个文件实现 Coordinator 包的 host interface，再加两组路由：给 Agent 的 `/mcp/...` 和给试验台的 `/api/coordinators/...`。包里不改逻辑。

**`/mcp` 的路由**

- `/mcp/:coordinatorId/router` 和 `/mcp/:coordinatorId/worker`，在 `/api/*` 的中间件之外。
- 一个请求依次：
  1. 不是 `POST`：回 405，带 `Allow: POST`。这一步在验凭据之前：claude 连上来会先发一个 `GET` 想开 SSE，不能让它得到 401。
  2. 取 `Authorization: Bearer` 里的凭据，调会话包的 `verifyCredential`，得到会话 ID。不对回 401，不带 `WWW-Authenticate`。HTTP 的 401 只用在这一种情况：harness 的 MCP 客户端可能把 401、403 当成「要重新认证」，从此不再用这个服务。
  3. 用 `readBodyText(req, 1 MiB)` 读请求体，超了是 413。不是合法的 JSON：HTTP 200，JSON-RPC 的 `-32700`；是 JSON 但不是 JSON-RPC 的请求：`-32600`。
  4. 调 Coordinator 包的 `resolveCaller(coordinatorId, 路径上说的是谁, 会话 ID)`。被拒绝：照包的规则回（`tools/call` 是一个标了出错的工具结果，别的有 `id` 的方法是 JSON-RPC 的错误，通知不回），都是 HTTP 200，写明原因。
  5. 交给包的 MCP 转接，把它的响应原样回去；它说没有响应（全是通知）就回 202。
- 身份只从第 2 步验出来的会话 ID 来（K25），路径只用来找到是哪个 Coordinator、说的是谁。
- 入口：`web-entry.ts` 的 `INTERNAL` 加 `mcp`（浏览器入口回 404）。子设备入口 `device-entry.ts` 不登记它：没登记的路径那里本来就回 404，这一版 Coordinator 的会话都在 Server 这台机器上，经回环进来（D234）。隧道不用动。
- 给一条会话回 `tools/list` 时记一行日志：哪条会话、是谁、几个工具。验收标准 2 看它。

**`/api/coordinators` 的接口**（K14：字面写在 `app.ts`，类型在 `packages/http/src/coordinators.ts`，请求的 schema 在 `apps/server/src/http/schemas.ts`）。只有试验台要的六个：

| 接口 | 成功 | 做什么 |
|---|---|---|
| `POST /api/coordinators` | 201，这个 Coordinator 的全貌 | 参数是项目的 ID。检查见下，调包的 `create` |
| `GET /api/coordinators/:id` | 200 | 全貌：概况；Router 的状态、原因、从什么时候、它现在的会话；Status、Tasks、Decisions、Flags；Worker 的列表，每个带 state 和现在的会话 ID；最近几个 batch，每个带里面的 entry 的 `seq` 和各次尝试 |
| `POST /api/coordinators/:id/messages` | 201，`{ entry }`：记下的那条 entry。包一层是给第 9 期留的，那时要在旁边加字段 | 对 Router 说话。参数只有 `text`，原样存 |
| `GET /api/coordinators/:id/thread` | 200，一页 entry 和「那个方向还有没有」 | 按 `seq` 分页：`after`、`before`（都不含那一条）、`limit`（1 到 200，默认 50）。都不给是最新的一页。页内按 `seq` 从小到大。每条带它归在哪个 batch |
| `GET /api/coordinators/:id/workers/:name/items` | 200，`ItemPage` | 这个 Worker 一条会话里的 item，分页的参数和现有的会话接口一样（`before`、`after` 是 item 的 ID，整数）。默认是它现在的那条，`session` 给第几条。不带 `detail` |
| `POST /api/coordinators/:id/router/retry` | 200，Router 新的状态 | 重试 |

- 鉴权走现有的登录，不为它们加规则：带着登录 cookie 的请求照常；没有 cookie、带会话头或命令行客户端凭据的请求，因为这几个接口不在那两份白名单里，得到 403。
- 错误：Coordinator、Worker 不存在是 404 `not_found`；参数不对是 400 `invalid_request`；新建被拒绝的几种见下；重试被包拒绝是 409 `coordinator_retry_refused`，`message` 是包给的原因。新的错误码登记在 `api-contract.ts` 和 `kb/docs/server-api.md`。
- Worker 会话的 item 经会话包的 `items(sessionId, { before, after, limit })` 读，Server 不直接查 `as_items`：分页的键、`turnsBefore` 的算法都在包里，和旧会话的 `listItems` 是同一个形状（第 3 期）。第 11 期的 item 详情用包的 `item(sessionId, itemId)`。
- 界面要的更细的接口（各个 component 单独取、推送）在第 11 期定，那时改这六个里几个的形状：`packages/http` 里「全貌」「entry」「batch」三个类型按界面的需要重定（全貌不再带 batch 的清单，entry 分成写入后不变的一半和现取的归属）。`POST /api/coordinators` 的返回、试验台里每个解析全貌或 entry 的命令（`new`、`show`、`watch`）跟着改，这一期的「真实的一圈」那时用改过的试验台回归一遍。
- `messages` 的 `text` 这一期不能是空白。第 9 期的第二步（9b）允许带附件，带了附件时 `text` 可以是空白，schema 那时放开。
- Worker 的 item 这一期只有上表那一条 Coordinator 下的路由，按名字和第几条会话找，给试验台用。界面的时间线、补读、工具详情不走它：第 11 期让现有的 `GET /api/sessions/:sessionId/items` 和 `…/items/:itemId` 认 `as_…` 的会话（按 `agentSessions.owns` 分流），Web 现有的那套代码原样能用。那时这一条路由留着不变，只在返回里多一个这条会话的 ID。两条路底下都是会话包的 `items`、`item`，形状相同。这一期不动 `/api/sessions/` 下的路由。

**新建时的检查**，按这个顺序，各回各的错误：

1. 项目存在，否则 404。
2. 项目的主设备现在在线，否则 503 `dispatcher_offline`。
3. 这台设备的 Dispatcher 是经回环连上来的（`gateway.isLoopback(deviceId)`，`AgentAccess.serverUrl` 现在就靠它选地址），否则 422 `coordinator_device_not_local`，写明这一版只支持 Server 所在的这台机器（D234）。过了这一条，给会话的 Server 地址一定是回环地址，不会是空。
4. `vibenchHomeOf(device)` 不是空，否则 422 `coordinator_device_home_unknown`。
5. 问一次这台设备的 Claude（`AgentDirectory.list`，异步）：没装是现有的 `agent_not_found`，没登录是 `agent_not_authenticated`，没有答复是 `agent_check_unanswered`；Claude 这时被暂停是现有的 409 `claude_halted`（`AgentDirectory.list` 暂停时不去问设备，直接给这个错误）；它的 Model 里没有下面 `defaults` 要用的，是 422 `coordinator_model_unavailable`，写明缺哪个、是哪个 role 的。同时顺带问一次 Codex，不等结果、不影响新建：只为让 `agentCatalog` 之后说得出这台设备上 Codex 有什么。例外（D278）：解析出的 `defaults` 里有 Codex 的，就等 Codex 的答复，规则和 Claude 的一样（没装、没登录、没答复、缺 Model 各回各的错误）。存下的 Effort 不在设备报的档位里，也是 422 `coordinator_model_unavailable`，写明是哪个 role 的哪个 Effort，不自动降档（和 Issue 的规则一样）。
6. 第 5 步是异步的：回来之后再同步地查一遍第 2 到 4 步，然后在一个事务里调 `create`。

这只是新建那一刻的检查。地址在每次启动会话时由会话包重新向 host 要（K21）；那时拿不到，是一次启动失败，按第 5、6 期的规则记。Claude 被暂停时新建被拒（第 5 步），和暂停时启动 Issue 一样，不为它另写一条路（D233、D242）。新建之后才暂停的：Router 的输入留着，过了宽限显示在等，解除之后自己发出去（第 5 期）。

**新建时的 `defaults`**：`router` 是 Claude 加 `claude-sonnet-5-5`，Effort 不给，这个 Model 的 ID 是这个文件里的常量（D278：这一版固定，第 12 期在新建的「高级」里能选）。

Worker 的按 role 取新建者账号里已有的默认（D278，用户 2026-12-02；改掉了原来写死的 Opus）。现在的读法在 `apps/server/src/domain/follow-ups.ts` 的 `followUpSelection`，接口是现有的 `GET`、`PUT /api/follow-up-agent-settings`：

| role | 取哪一份 |
|---|---|
| 不带 role、`design`、`plan`、`execute` | 执行：账号存的 `execute`；没存是内置的 `BUILT_IN_EXECUTION`（Claude、`claude-opus-5-5`、Effort 按设备的档位取，`builtInEffort`，和现在一样） |
| `review` | 账号存的 `review`；没存跟着执行的那一份 |
| `verify` | 账号存的 `verification`；没存跟着执行的那一份 |
| `advisor` | 执行的那一份是 Claude 就用它，不是就用内置的（`advisor` 只用 Claude） |

- 写成一个纯函数（账号存的几份、内置的默认 → `RoleDefaults`），和 `followUpSelection` 共用「每一层是一份完整的选择、只有内置的那一份按设备补 Effort」的规则，没有 Issue 那一层。`merge` 不用。
- 解析的结果照旧存进 `defaults`（快照）。之后改账号的默认只影响新建的 Coordinator，已经开着的不变。
- 不加接口，不改 HTTP 的结构，不加 `API_VERSION`：`follow-up-agent-settings` 的字段和含义（「这个账号做这件事默认用什么」）都没变，只是多了一个读它的地方。`kb/docs/server-api.md`「Agent、Model 与 Effort」和 Coordinator 新建那一段写明这一点。Web 的提示词页上那几个默认要不要写一句「也是 Coordinator 的 Worker 的默认」，第 12 期定。
- `stack` 和试验台用现有的 `PUT` 改它：stack 有自己的库和账号，改了不碰 dev、live。试验台加一个命令设这几个默认（`defaults --execute <agent>/<model>[/<effort>] …`），也能读出来；走查的记录里写明设了什么。

**host 的实现**（`apps/server/src/domain/coordinators.ts`）

| 包要的 | 怎么给 |
|---|---|
| 数据库连接、`now`、`newId`、日志 | Server 现有的；`IdPrefix` 加 `crd` |
| `random` | 第 4 期接给会话包 host 的那一个，两个包共用 |
| `host_tag` | 新建时传项目的 ID。包只存不读；以后接进现有的页面（`prd.md` 第 7 节）靠它 |
| 会话包的实例 | 第 3 期造的那个 |
| `routerDir(deviceId, coordinatorId)` | 取设备那一行，`vibenchHomeOf` 是空就返回空（包按启动失败处理）；否则是 `vibenchPaths(根目录).coordinators` 下的 `<ID>/router`。目录由那台设备的 Dispatcher 在启动会话时建（第 1 期的 `ensureCwd`），Server 不建 |
| `claudeRuntime(createdBy)` | `accountClaudeRuntime`：那个用户此刻的设置。包只在新开一条 claude 的会话时要一次，存进会话的启动选项；同一条会话恢复时用存下的，不再来要 |
| `agentCatalog(deviceId)` | `AgentDirectory` 新加一个同步的方法：按 Agent 给出 `lastAnswer` 里的 Model 和各自的 Effort。哪个 Agent 没有答复过，那个 Agent 就是「不知道」；只问过 Claude 不等于知道没有 Codex。三种结果的形状见第 6 期 |
| 截断的上限、batch 的条数上限 | 不给，用包的默认值（6000、200）。第 13 期要调时改默认值，不做成环境变量，和第 10 期的阈值一个做法 |

**启动的顺序**。`runtime.ts` 里造出两个包、Coordinator 包向会话包注册好处理函数；然后依次：旧会话模块的恢复、会话包的 `recoverAfterRestart()`、Coordinator 包的 `recover()`，最后监听。这几步放进一个函数，`main.ts` 和测试都调它：现在测试的 harness 自己直接监听，测不到恢复。`listen()` 里的定时器在会话包的 `tick` 之后调 Coordinator 包的 `tick`。

恢复时设备还没连上，排着的启动命令和输入由会话包留着，设备连上、对完账之后发；宽限之内连上的不会在 Thread 上留下「在等设备」（第 4 期）。

**item 的 `origin`**。`MessageOrigin` 加三个取值：`coordinator_batch`（送给 Router 的 batch）、`coordinator_router`（Router 发给 Worker 的话）、`coordinator_first_input`（Worker 的第一条输入）。恢复时和额度到点时程序送的那两句用现有的 `auto_resume`、`usage_limit_auto`。用户直接说的话（第 9 期）不标。

**设备页**（D230，从第 3 期挪来）。第 3 期起这些会话活着的进程不进「没人管的」，但也没有列出来：`DeviceProcess.session` 必填 Issue 的字段。这一期把它列出来：

- `packages/http/src/monitor.ts` 的 `DeviceProcess` 多一种归属：`session` 之外加一个可选的 `coordinator`（Coordinator 的 ID 和 `title`、`who` 是 `router` 或 Worker 的名字、会话 ID；`title` 在 Router 第一次写 Status 之前是空，界面这时照首页对没有 `title` 的 Coordinator 的写法），两个有且只有一个。`state`、`idleSince` 照旧填：在工作看会话包的「在不在工作」，空闲的起点是它的 `quiet_since`。`waitingFor` 对它是空。
- `apps/server/src/domain/monitor.ts`：`as_` 开头的进程问会话包的 `describe` 拿 `owner`，是 `coordinator` 的再问 Coordinator 包的 `ownerOfSession(sessionId)`（第 6 期）这条会话是谁；查不到（数据不对）当成没人管的。设备页的释放、结束两个入口对它本来就不通，不加新的错误码：释放（`POST /api/sessions/:sessionId/release`）对 `as_` 的 ID 是现有的 404，结束只对没人管的进程组，对它是现有的 409 `process_not_unattributed`。各加一条测试守住，不动这两条路由。
- 设备页上画出这一行（`apps/web/src/features/devices/ProcessPanel.tsx`、`scenes/devices.ts` 的假数据）：推到第 12 期（用户 2026-12-02），挪进了 `web.md`「从第 7 期挪来的」。这一期 Web 只收窄到能编译：`session` 变成可选之后，有 `coordinator` 的行照旧不显示，`apps/web/src/storybook/fake-server/devices.ts` 里用到 `session.id` 的地方跟着收窄，没有加故事。
- 这是 HTTP 契约的改动，和六个接口并在同一次 `API_VERSION` 里。

**试验台**：`apps/e2e/src/coordinator-bench.ts`，`apps/e2e/package.json` 加一个脚本。用 `api.ts` 的客户端；Server 的地址和账号从 stack 的状态文件读，不把口令和 cookie 写进走查的记录。`watch` 每秒取一次全貌和 Thread 上 `after` 之后的；「待送」还是「不送」看 entry 的 `expects` 有没有值；batch 那一行从全貌里的 batch 来。

**`session:inspect`** 加一条读新表的路：ID 是 `as_` 开头时读会话包的三张表，输出概况、事件、item 三段（列名和旧表不同，格式化的函数分开写）。`--db` 指到 stack 的库。同一台机器上有文件时再读 harness 的原生记录：claude 的照旧；Codex 的格式不同，这一期只打印文件的路径。

**先验工具的 schema**。这一期第一件事，在接线之前：`packages/coordinator/scripts/dump-tools.ts` 把工具表按调用者各出一组（Router、普通的 Worker、`advisor`、开了 Task 开关的普通 Worker；每组有名字、说明、转出的 JSON Schema）写成一个文件；第 1 期的 `apps/dispatcher/scripts/mcp-real.ts` 加一个参数，让它的示例服务按这个文件回 `tools/list`。claude 和 codex 各跑一次，看有没有哪个工具被拒收。Dispatcher 的脚本只读一个 JSON 文件，不引用 Coordinator 包。有不收的回第 5、6 期改。它验的只是 schema 这一层；真实的身份和调用由验收标准 1、2 在 stack 上验。

被否决的：

- 把 `/mcp` 放在 `/api/` 下：要过版本闸门和登录，harness 的 MCP 客户端带不了；还会经隧道暴露出去。
- 业务上的拒绝用 HTTP 403：见上，可能让整条会话从此没有工具。
- 现在就把界面要的接口都做出来：界面还在改，做了也要重做，每改一次都要加 `API_VERSION`、连托管 Web 一起发。
- 试验台直接读数据库：验不到接口，而且和 Server 抢同一个库文件。
- 没有 Claude 的设备上让 Worker 退到别的 Agent：Router 只用 Claude，没有它连第一句话都处理不了，这个分支永远走不到。
- 给这六个接口另写「只认 cookie」的规则：现有的登录顺序已经是这个结果。

### 数据变动

- 迁移：`drizzle.config.ts` 的 `schema` 在 Server 的、会话包的之外加上 Coordinator 包的文件，生成 `crd_` 各张表。第 3 期的 `test/migration.test.ts` 把 `crd_` 的表加进去比。
- `packages/http`：新的 `coordinators.ts`；`MessageOrigin` 加三个取值；`DeviceProcess` 加 `coordinator`。`API_VERSION` 加一。

迁移照 `apps/server/AGENTS.md`「迁移」做：dev 的 Server 一改代码就重启并执行迁移，半成品的迁移进了 `apps/server/drizzle/` 会被立刻跑进 dev 的库。在任务的临时目录里用一份指向三个 schema 的配置生成，读生成的 SQL（只该新建 `crd_` 的表，动了别的表先查原因），对一个空库和 dev 库的一份副本各跑一遍，再放进 `drizzle/`。

### 逻辑变动

提交分开（根 `AGENTS.md`）：

1. `packages/http`：`src/coordinators.ts`（全貌、entry 按 `kind` 分的内容（会话的列只给 `session_id`、`turn`，不给 `input_session`、`input_item`：后一组在 10a 会改指，进了指纹就成了写入后会变的字段）、Task、Decision、Flag、Worker 和它的 state、batch 和尝试、六个接口的请求和响应）、`src/sessions.ts` 的 `MessageOrigin`、从包的入口转出。单独提交，不加 `API_VERSION`。
2. `apps/server` 的路由、`schemas.ts`、`api-contract.ts`，加上 `packages/connection` 的 `API_VERSION` 和 `pnpm api:contract --record --base HEAD` 追加的历史。一起提交：指纹是对这四样的最终样子算的，分开会留下一个测试不过的提交。

**`apps/server`**

- `package.json`：加对 `@vibench/coordinator` 的依赖。
- `src/domain/coordinators.ts`（新）：host 的实现；新建时的检查和 `defaults`；把包的读取结果变成 `packages/http` 的类型；Worker 会话的 item 调会话包的 `items`。
- `src/domain/agent-directory.ts`：加同步读上一次答复的方法。
- `src/http/mcp.ts`（新）：`/mcp` 的那五步。`src/http/app.ts`：字面的路由。`src/http/schemas.ts`、`src/http/api-contract.ts`：六个接口。
- `src/http/web-entry.ts`：`INTERNAL` 加 `mcp`。`device-entry.ts` 不改。
- `src/runtime.ts`、`src/main.ts`：造出来、启动的顺序、定时器。
- `src/ids.ts`：`crd`。
- `src/cli/session-inspect.ts`：认 `as_`。
- `src/domain/monitor.ts`：列出 Coordinator 的会话的进程。

**`packages/coordinator`**：`scripts/dump-tools.ts`。全貌和设备页用第 5、6 期给 host 的读取（最近 n 个 batch、`ownerOfSession`），这一期不往包里加逻辑。**`apps/dispatcher`**：`scripts/mcp-real.ts` 的那个参数。

**`apps/e2e`**：`src/coordinator-bench.ts`，脚本；`src/hosted-changes.ts` 把 `packages/sessions`、`packages/coordinator` 加进日常开发的那一组路径。

**`apps/web`**：只收窄到能编译（见「设备页」，那一种行和 Storybook 的假数据推到第 12 期）。别的不改：`MessageOrigin` 的字段是开放的类型，不认识的取值有通用的显示。

### 实施步骤

- [x] 工具的 schema：`dump-tools.ts`、`mcp-real.ts` 的参数，claude 和 codex 各跑一次
- [x] `packages/http` 的类型（第一个提交）
- [x] 迁移（先读 `apps/server/AGENTS.md`「迁移」），`test/migration.test.ts` 加上 `crd_`
- [x] host 的实现，用 `apps/server/test/support/` 的 harness 测：新建和它的每种拒绝（假 Dispatcher 要能控制在线、连接是不是回环、报不报 HOME、Claude 报哪些 Model）；Router 的目录用的是设备报的根目录；`agentCatalog` 不知道的时候；先改用户的 Claude 运行方式、再恢复一条旧会话和新开一个 Worker，各用的是哪一份
- [x] 启动的那个函数；测试的 harness 加一种「用文件库、走真正的启动顺序」的起法，给重启的测试用
- [x] `/mcp` 的路由，先写测试：验收标准 6 的每一种；四个方法、数组、通知回 202、坏 JSON、超大的请求体；`web-entry`、`device-entry` 的测试各加一条（都是 404）；隧道的那一条用现有的隧道测试的搭法
- [x] 六个接口，每个一条测试，含带 cookie、只带会话头、只带命令行客户端凭据各得到什么。第二个提交，记指纹
- [x] 用假 Dispatcher 从头到尾走一遍：新建 → 说话 → 假 Dispatcher 扮 Router 调 `/mcp` 开 Worker → Worker 的回合结束 → Router 被叫醒。再加验收标准 5 的四条：在要重启的那一刻取一份库的副本，用同样的密钥起一个新的 runtime、走真正的启动顺序，假 Dispatcher 重新连上来报它的会话。假 Dispatcher 扮 Router 和 Worker 时两样不能少：`session.started` 带着 Coordinator 是 `connected` 的 `mcpServers`（否则按启动失败，K28）；回合结束的原生消息用会话包 `./testing` 里造回合的帮手、列着收到的那条输入的 ID（否则每个回合都是 `stray`，K24）。第 3 期已经给假 Dispatcher 加了的就沿用
- [x] 设备页：`monitor.ts` 的归属，两个入口对它不通（现有的 404 和 409，Server 的测试）。`ProcessPanel` 的那一种行和设备页的故事推到第 12 期（`web.md`）
- [x] `session:inspect`；试验台
- [x] 验收标准 1 到 4、8，用 `pnpm stack up --codex`。记录写进 `tmp/<日期>-coordinator-wiring/`
- [x] 文档：`kb/docs/server-api.md`（接口、错误码、`/mcp`）、`kb/docs/glossary.md`、`kb/docs/stack.md`（试验台怎么用）
- [x] D278（第 8 期走查之前补的）：Worker 的默认按 role 取账号的默认，见「新建时的 `defaults`」。先写测试：解析 `defaults` 的纯函数，例子按上面那张表各一行（含 `advisor` 遇到 Codex 的执行默认、只存了 `verification`）；加一条 property test（固定种子，随机生成账号存的几份）：`advisor` 总是 Claude，没存 `review`、`verification` 时 Worker 的各 role 都等于执行的那一份。Server 的测试：账号存了 Sonnet 时新建的 `defaults`；缺 Model、Effort 不在档位里、要 Codex 而 Codex 没装，各回 422 或对应的错误，什么都不写；新建之后再改账号的默认，已有的 Coordinator 的 `defaults` 不变。试验台的 `defaults` 命令；`kb/docs/server-api.md`、`kb/docs/stack.md` 跟着改
- [x] D282（2026-12-03，`kb/docs/coordinator/tech-design-1.md` 第 19 节，和第 6 期那一步一起做）：Worker 不再有 `charter`。`packages/http/src/coordinators.ts` 的 Worker 去掉 `charter`，`apps/server/src/domain/coordinator-views.ts` 跟着改；这是 HTTP 契约的改动，`API_VERSION` 加一、`pnpm api:contract --record --base HEAD`，和类型一起提交。删列的迁移放在 `apps/server/drizzle`。Server 的测试（`coordinator-api`、`coordinator-flow`、`coordinator-mcp`、`coordinator-host`、`monitor`）里的 `charter` 跟着去掉；试验台开 Worker 的命令不再要它

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 5、6、7、9 | Server 的测试 |
| 10 | Server 的测试（归属、拒绝）；真实的一圈跑着时取设备页的接口核对。设备页的故事和在 stack 的设备页上看一眼在第 12 期 |
| 2 | stack 上真实的会话：Claude 的看 `session:inspect` 里 `session.started` 的 MCP 状态和第一个回合的 `system/init`（Router 和一个普通 Worker 各一条）；Codex 的看它的 item 和 Server 的日志 |
| 1、3、4、8 | 试验台对着 `pnpm stack`，按 `kb/docs/verification-steps.md` 的写法记每一步的命令和看到的结果。项目用 e2e 的沙盒仓库（`stack new-repo` 建，再用试验台的 `project` 登记）。验收标准 8 走那份文档里 Issue 的启动、回合中说话、打断几步 |

这一期的提示词只有最短的一版，所以真实的那几条只验管道：话到了没有、工具调得到没有、回复回来没有。说的话都是明确的单步指令；它没照做时先分清是没收到、看不到工具，还是模型没有选它，前两种是这一期的问题。Router 做得对不对不在这一期看。

这一期动了 `web-entry.ts`、`config.ts`、`main.ts`，按 `apps/e2e/src/hosted-changes.ts` 要跑 `pnpm test:hosted --changed`。收尾在根目录跑 `pnpm test --changed` 和 `pnpm typecheck`。

### 风险与待定

- **Router 的会话启动时 Server 正好在重启**：MCP 连不上。「必须连上」的服务没连上按启动失败算，Coordinator 显示 Router 停了，`retry` 会换一条新的会话。验收标准 3 是在空着的时候重启，不一定撞得上；这一条用假 Dispatcher 发一条「MCP 没连上」的启动消息来定点验（第 5 期的验收标准 14 是包里的那一半）。
- **这一期合进 master 之后，发布要连托管 Web 一起发**（`API_VERSION` 变了）。接口暂时没有界面在用。
- **`/mcp` 在主端口上对连得到它的进程都开着**（默认只监听回环；子设备入口、浏览器入口、隧道都不放行它），靠凭据挡。凭据是按会话的，Server 不存；会话结束之后凭据还验得过，由包里「是不是现在的会话」挡住。
- **`agentCatalog` 靠上一次的答复**：Server 刚启动、还没问过设备时是「不知道」，那时 Router 写错的 Model 不会被工具拒绝。新建时问过一次 Claude，所以 Claude 的通常是知道的；写错的 Codex 的 Model 要到启动时才发现，那时它是不是真的报错、还是 harness 悄悄换成了默认的，验收标准 1 用 codex 走的时候顺带看。
- **只支持 Server 所在的这台机器**（D234）。别的设备上的项目新建时被拒绝；子设备上的会话连 MCP 要的几样（Server 给它的地址和 Dispatcher 那边的主机检查对不对得上、`/mcp` 经子设备入口放行）都没有做，也没有验证过。以后要支持，从第 1 期「风险与待定」里留的那一条开始。已经建好的 Coordinator，它的设备后来不再是经回环连上来的（配置改了），会话启动时拿到的是公开地址，会被 Dispatcher 的主机检查或者子设备入口挡住，表现成启动失败；不为它另做处理。
- **两个 Model 的 ID 是常量**：Claude 出了新的 Model 要改这里。和现有的两个内置默认是同一种维护方式。
