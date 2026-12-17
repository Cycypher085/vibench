---
created: 2026-10-23
tags:
  - spec
  - agent-cli
  - side-agent
  - sessions
---

# Agent 命令行工具与会话总结（M2）

属于[总 plan](index.md) 的第二期，依赖 [M1](session-naming.md) 的 name、title、`source` 和会话说明。

## PRD

### 背景

M1 之后，用户可以在 Issue 后面开任意用途的会话。可是新会话里的 Agent 只知道第一条消息和会话说明里写的内容。Issue 的描述、验收标准、plan 的全文和批注、前面会话做了什么，它都要靠用户贴进来。

会话做完时，Agent 通常会用 kb skill 写一份总结，放在仓库的 私有会话归档 下面。但这份总结只在文件里，在 Vibench 上看不到；以后打开一条做完的会话，也只能从头翻对话记录。

### 目标

- Agent 在任何一条会话里，都能用一个命令行工具查到所属 Issue 的全部信息。
- 会话写好的总结文件，自动出现在这条会话的详情里和小卡片上。

### 功能与交互

#### 命令行工具 `vibench`

- 在 Agent 运行的每台设备上安装，可以在任何一条 Vibench 会话里使用。会话说明里写着它的路径和用法，Agent 不用自己找。
- 它只能看到当前会话所属的这个 Issue，看不到其他 Issue，也不能修改任何东西（M3 会加验收用的两个写命令）。
- 命令：

| 命令 | 输出 |
|---|---|
| `vibench issue` | Issue 的标题、描述、验收标准、状态；worktree Issue 还有任务分支、目标分支、工作目录 |
| `vibench sessions` | 每条会话的序号、name、title、状态、summary 的第一句、记录文件路径；标出主会话和当前这条 |
| `vibench session <序号>` | 这条会话的第一条消息、summary 全文、记录文件路径、开始和结束时间 |
| `vibench session <序号> --messages N` | 这条会话最近 N 条消息：用户的消息、Agent 的正文、工具调用的一行摘要 |
| `vibench plan [--version N]` | plan 的正文，默认最新版本；以及每个版本的批注、整体意见和用户的决定 |

- 默认输出给 Agent 读的纯文本；加 `--json` 输出结构化数据。
- 出错时说清原因，输出到标准错误，以非零状态退出。几种情况：
  - 不在 Vibench 会话里运行：「这个命令只能在 Vibench 启动的会话里使用」。
  - Server 连不上：给出地址和原始错误。
  - 序号或版本不存在。
- **安装**：
  - 配对新设备的安装命令，会把它和 Dispatcher 一起装好。
  - 主设备上运行一条项目命令安装。
- **升级**：每次运行时，如果发现 Server 带着更新的版本，就自己下载新版本替换掉自己，然后继续执行。只升不降。
- 用户在终端里 `claude --resume` 接手一条会话时，没有会话的身份信息，这个工具会报「只能在 Vibench 启动的会话里使用」。这是预期的行为。

#### 会话说明里的用法

M1 的会话说明里多出一段：命令的路径和上面的命令表。提示 Agent 需要了解 Issue 的背景、plan 或前面会话的情况时，先用这个工具查。这一段的位置可以在提示词页的「会话说明」模板里调整。

#### 会话总结

- **什么时候去找**：
  - 有新会话接在这条会话后面时，给被接替的那条找；
  - Issue 验收通过或取消时，给主会话找；
  - 用户在会话栏点「刷新总结」时。
- **怎么找**：
  - 第一次找时，由一个只读的辅助 Agent（Side Agent）看这条会话最后几段回复和最近的工具调用，判断总结文件在哪里。它只负责找文件，不写总结。
  - 找到之后，Vibench 读出文件内容存下来。
  - 以后再触发时，直接重新读这个文件，不再调用辅助 Agent。所以会话后来更新了总结文件，刷新一下就能看到新内容。
- **找不到时**：不代写，显示「没有找到总结」，可以点「刷新总结」再找一次。
- **title**：这条会话没有 title 时，辅助 Agent 顺便给一个，写进 title；已有 title 的不动。
- **在哪里显示**：
  - **会话栏顶部**，在 title 下面：
    - 正在找：「正在查找总结…」。
    - 找到了：summary 的全文（markdown 渲染，默认折叠到前几行，可以展开）、文件路径、读取时间、「刷新总结」。
    - 没找到：「没有找到总结」和「刷新总结」。
    - 出错（设备离线、辅助 Agent 失败、文件读不出来）：原因和「重试」。
    - 从没找过：不显示这一块，只有一个「查找总结」按钮。
  - **小卡片**：有 summary 时，结果一栏显示它的第一句。
- **辅助 Agent 用什么模型**：提示词页的「找总结」提示词下面有一个设置，默认 Claude Haiku。只能选 Claude，因为 Codex 不支持只读的辅助会话。辅助 Agent 的会话不出现在会话条上。
- 辅助 Agent 用的提示词在提示词页里可以改。

### 不做的事

- 修改类的 CLI 命令，除了 M3 的验收命令。
- CLI 读附件。
- 让 Side Agent 代写总结，或者从对话记录里生成总结。
- 每个回合结束都去找总结。
- 用户在终端里接手时也能用 CLI。
- 手机端显示总结。

### 验收标准

1. 新配对的子设备上，CLI 和 Dispatcher 一起安装好；主设备上运行安装命令后可以使用。
2. 在 Vibench 的会话里，Agent 运行 `vibench issue`，输出的标题、描述、验收标准与 Issue 一致；`vibench sessions` 列出全部会话，并标出主会话和自己。
3. `vibench plan` 输出最新版本的 plan 正文和批注；`--version 1` 输出第一版。
4. 在子设备上运行的会话里，CLI 同样可以使用。
5. 在会话之外运行 CLI，提示只能在 Vibench 的会话里使用，以非零状态退出。
6. 用一个会话的身份去请求另一个 Issue 的数据，被拒绝。
7. Server 带着新版本的 CLI 时，旧版本的 CLI 运行一次后被替换。
8. 会话用 kb skill 写了总结，然后用户新建一条会话：原会话的会话栏顶部出现这份总结和文件路径，小卡片显示总结的第一句。
9. 改了总结文件之后点「刷新总结」，显示新内容，不再调用辅助 Agent。
10. 没写总结的会话：显示「没有找到总结」。
11. 没有 title 的会话找到总结后，有了 title。
12. 辅助 Agent 的会话不出现在会话条上，也不会成为主会话。

## Tech Design

### 现状

- **Agent 进程的环境变量**：
  - Claude：`apps/dispatcher/src/agents/claude/sdk-driver.ts` 的 `this.env`，由 `claudeEnvironment(proxy)` 加上 `CLAUDE_AGENT_SDK_CLIENT_APP` 组成，传给 SDK 的 `env`。Bash 工具的子进程会继承它。
  - Codex：每个会话一个 app-server 进程（`agents/codex/transport.ts` 的 `StdioTransport`），`spawn` 时没有传 `env`，继承的是 Dispatcher 的环境。
  - Codex 给 shell 工具设置环境时，按 `shell_environment_policy` 处理（2026-10-23 用 context7 核对 `openai/codex`）：
    - `ignore_default_excludes` 默认 true，也就是默认**不过滤**名字里带 KEY、SECRET、TOKEN 的变量；
    - 但用户配置了 `inherit = core`、`include_only` 或 `ignore_default_excludes = false` 时，变量会被滤掉。
- **Claude 的代理**：`agents/claude/proxy.ts` 设置 `HTTP(S)_PROXY`，同时设 `NO_PROXY=''`。所以 Claude 里运行的命令访问 127.0.0.1 也会走代理。
- **协议**：
  - `session.start` 的 payload（`packages/protocol/src/commands.ts`）有 `systemAppend`、`role`，没有 env。
  - `role: 'side'`：Claude 只给只读工具，`permissionMode: 'dontAsk'`，`strictMcpConfig`；Codex 直接拒绝（`agents/codex/driver.ts:62`）。
  - 兼容规则（`kb/docs/dispatcher-protocol.md`「兼容规则」）：新增可选字段不需要升版本，当前是 v8。
- **文件读取**：协议里已有 `fs.read`（`apps/dispatcher/src/commands/fs.ts`），返回内容、大小、是否截断、修改时间。
- **分发**：
  - `GET /dispatcher/download/darwin-arm64`（`http/dispatcher-download.ts`）带 `X-Vibench-Sha256` 和版本头；
  - `GET /dispatcher/install.sh`（`http/dispatcher-install.ts`）下载、校验、配对、安装服务；
  - Dispatcher 的编译命令在 `apps/dispatcher/package.json` 的 `build`。
- **认证**：
  - `/api/*` 一律要求登录 cookie（`http/app.ts` 的中间件）；
  - 配置里有 `dispatcherSecret`（`VIBENCH_DISPATCHER_SECRET`）、`publicUrl`、`port`（`config.ts`）；
  - 网关（`gateway/gateway.ts`）没有记录连接的来源地址。
- **Issue 的会话查询**：`queries.ts` 的 `findSessionOfIssue`、`sessionsOfIssue` 不区分 role。`domain/workbench.ts` 以及 attention、recovery 等处，都假设一个 Issue 的会话全部是 coding。

### 方案

1. **新包 `apps/cli`**：Bun 编译成单个二进制 `vibench`，装到 `~/.vibench/bin/vibench`。
2. **凭据**：Server 在每次启动、恢复、重试会话时，经 `session.start` 新增的 `env` 字段注入三个变量：
   - `VIBENCH_URL`：Server 的地址；
   - `VIBENCH_SESSION`：会话 ID；
   - `VIBENCH_SESSION_AUTH`：这条会话的凭据。
   Dispatcher 只是把它们合并进 Agent 进程的环境。
3. **接口**：CLI 调用 Server 新增的 `/agent/v1/*`。这组接口不走登录 cookie，而是校验会话凭据，并且只返回这条会话所属 Issue 的数据。
4. **summary**：`SummaryService` 负责找和读。
   - 已知路径时直接 `fs.read`。
   - 未知路径时，在 `sessions` 表里起一条 `role: 'side'`、`source: 'summary'` 的会话，第一条消息是「找总结」提示词。它回合结束后，Server 解析它最后一段正文里的 JSON，得到路径和 title，停掉它，再 `fs.read`。

关键决策：

1. **凭据由 HMAC 推出，不入库。**
   - 算法：`base64url(HMAC-SHA256(dispatcherSecret, 'vibench-cli:' + sessionId))`。
   - 恢复和重试时 Server 要再次注入同一个凭据，这样推一遍就行，不用存明文，也不用存哈希。
   - 凭据只能读自己所属的 Issue，所以不设过期，也不需要撤销。
   - 否决的做法：随机 token 存哈希。恢复时没法再给出明文。
2. **变量名避开 KEY、SECRET、TOKEN。** 用户的 Codex 配置启用默认过滤时，这样的名字会被滤掉。CLI 读不到变量时，报错里说明可能的原因：Codex 的 `shell_environment_policy`。
3. **Server 地址按设备的连接方式决定。**
   - 网关在 WebSocket 升级时记下对方是不是回环地址。来自回环地址的设备用 `http://127.0.0.1:<port>`，其他设备用 `VIBENCH_PUBLIC_URL`；没有配置公开地址时不注入，会话说明里写明 CLI 不可用。
   - 本机访问自己的 tailnet 地址会超时，所以主设备不能用公开地址。
   - 否决的做法：比较 hostname。准确性不如连接地址，而且同名的机器会判错。
4. **CLI 自己不走代理。** 用 `fetch(url, { proxy: undefined })` 并忽略环境里的 `HTTP(S)_PROXY`，否则在 Claude 里会被送进代理。Bun 的 fetch 支持单独指定代理，实现时先确认 `proxy` 设为空时真的直连。
5. **协议加可选的 `env` 字段，同时升到 v9。**
   - 按兼容规则，只加可选字段不需要升版本。但旧的 Dispatcher 会静默丢掉 env，CLI 就会失效，又不容易查出原因。
   - 升版本可以让旧的 Dispatcher 在握手时被拒绝，从而触发自动升级。
6. **Side Agent 的会话存在 `sessions` 表里**，复用事件管道、事件重发和 `session:inspect`。
   - 代价是：所有「Issue 的会话」查询都要加 `role = 'coding'`。
   - 否决的做法：另建一张表、走另一条事件路径。等于把会话的事件处理再写一遍。
7. **Server 解析 Side Agent 的输出**，这不违反「不解释 Agent 的输出」。
   - 那条原则说的是用户的 Coding Agent。Side Agent 是 Server 自己编排的工具，它的输出格式由我们的提示词规定（MVP PRD「3. 系统组成」：Side Agent 的编排在 Server，执行在 Dispatcher）。
   - 路径必须在会话的 `cwd` 里面，否则当作没找到。
8. **CLI 的升级逻辑放在 CLI 自己身上。**
   - 每个响应带 `X-Vibench-Cli-Version`。CLI 发现比自己新，就从同一个 Server 的 `/cli/download/darwin-arm64` 下载，校验 sha256，原子替换自己，然后重新执行原来的命令。
   - 只升不降，所以 dev 和 live 两个 Server 共用 `~/.vibench/bin/vibench` 时不会来回替换。
   - 新版本的 CLI 必须兼容旧 Server 的 `/agent/v1` 接口。
   - 否决的做法：靠 Dispatcher 的自动升级捎带 CLI。用户要求 Dispatcher 不耦合这件事。

### 数据变动

**`sessions`**（一份迁移）：

- `summary text`：文件的全文，按读到的原样保存；超过 256 KB 时截断，并记下截断了。
- `summaryPath text`：相对于 `cwd` 的路径。
- `summaryStatus text`：`locating | found | not_found | failed`；null 表示从没找过。
- `summaryError text`：失败时的原始错误。
- `summaryReadAt text`：最后一次读取的时间。
- `summaryTruncated integer NOT NULL DEFAULT 0`。
- `summarySideSessionId text`：正在找总结的 Side 会话，引用 `sessions.id`。

**新表 `side_agent_settings`**：`userId`（主键）、`agent`（只允许 `claude`）、`model`、`effort`。没有记录时用默认值 `claude`、`claude-haiku-5-5`、`null`。

**`prompts`**：`PromptKey` 加 `summary_locator`。

**协议**（`packages/protocol`，单独提交，先改示例消息）：

- `sessionStartPayload` 加 `env: z.record(z.string().regex(/^VIBENCH_[A-Z_]+$/), z.string()).optional()`。只允许 `VIBENCH_` 开头的变量，Dispatcher 不能被用来改 `PATH` 之类的变量。
- `PROTOCOL_VERSION` 改为 9。
- `fixtures/` 里 `command.session.start*.json` 补一份带 env 的示例。然后 `pnpm gen:schema`。

**HTTP 契约**（`packages/http`，单独提交）：

- `Session` 加 `summary: SessionSummary | null`：

  ```ts
  { status: 'locating' | 'found' | 'not_found' | 'failed'; path: string | null; text: string | null;
    truncated: boolean; readAt: string | null; error: string | null }
  ```

  从没找过的会话是 null。
- 新增 `SideAgentSettings`。
- 新文件 `agent.ts`：CLI 接口返回的 JSON 类型，包括 `AgentIssue`、`AgentSessionSummary`、`AgentSessionDetail`、`AgentMessage`、`AgentPlan`。

### 逻辑变动

**协议与 Dispatcher**

- `apps/dispatcher/src/session-manager.ts`：把 `payload.env` 放进 `OpenOptions`。
- `agents/claude/sdk-driver.ts`：`env: { ...this.env, ...options.env }`。代理变量仍由 `claudeEnvironment` 决定，env 里不允许出现代理变量，所以盖不掉它们。
- `agents/codex/transport.ts`：`spawn(..., { env: { ...process.env, ...env } })`。`TransportFactory` 要多接一个 env 参数。
- `kb/docs/dispatcher-protocol.md`：写明 env 字段的用途、`VIBENCH_` 前缀的限制，以及 v9。

**Server**

- `gateway/gateway.ts`：升级连接时记下 `loopback: boolean`，并提供 `isLoopback(deviceId)`。
- 新文件 `domain/agent-access.ts`：
  - `cliCredential(secret, sessionId)` 和 `verifyCredential`，比较用 `timingSafeEqual`；
  - `agentEnv(deviceId, sessionId)`：返回那三个变量，没有可用地址时返回 undefined。
- `domain/sessions/launch.ts`：`prepareStart`、`prepareResume`、`prepareAppend` 的 payload 加 `env`。需要 `config` 和 `gateway`，由 `SessionService` 传进来。
- `domain/session-note.ts`：
  - 新增变量 `{{cliUsage}}`：可用时是 Server 拼好的 CLI 用法段（绝对路径 `<设备 home>/.vibench/bin/vibench` 和命令表），不可用时是一句「本会话不能使用 vibench 命令」。
  - 默认的会话说明模板里加上这个变量。
- `domain/queries.ts`：
  - `findSessionOfIssue`、`sessionsOfIssue` 加 `eq(sessions.role, 'coding')`；
  - 同时检查所有直接 `from(sessions).where(eq(sessions.issueId, …))` 的地方（`workbench.ts`、`waiting.ts`、`usage-limit.ts` 的列表），都要排除 side。
- `domain/sessions/ingest.ts` 和 `activity-events.ts`：side 会话的事件照常存储，但不记 Issue 活动，不改 Issue 状态，不触发关注，也不做探测。开头判断一次 `session.role === 'side'`，把 `quiet` 置为真即可。
- 新文件 `domain/summary.ts`，`SummaryService`：
  - `queue(sessionId)`：按会话串行，同一会话已在找时忽略。
  - 有 `summaryPath` 时：对 `session.deviceId` 发 `fs.read({ path: join(cwd, summaryPath), maxBytes: 262144 })`，写入 `summary`、`summaryReadAt`、`found`。
  - 没有路径时：
    1. 写 `locating`。
    2. 起 side 会话：`role: 'side'`、`source: 'summary'`、`name: 'summary'`，`cwd` 和设备同原会话。
    3. 第一条消息用 `summary_locator` 提示词渲染。变量有：`cwd`；`lastReplies`：最后 3 段 `assistant_text`，每段截到 4000 字符；`recentTools`：最近 40 个 `tool_call` 的 `name summary` 一行摘要；`sessionTitle`。
    4. 用 `side_agent_settings` 的模型，`resolveSelection` 预检。
  - 处理 side 会话的事件：在 `SessionService.handleEvent` 之后，如果是 side 会话的 `turn_end`，取最后一段正文，截取第一个 `{` 到最后一个 `}` 之间的文本，用 JSON 解析成 `{ path: string | null, title?: string }`，然后 `session.stop`。
    - path 在 `cwd` 内：读文件，写 `found`。
    - path 为 null 或不合法：写 `not_found`。
    - title 有内容、原会话又没有 title 时，写入 title。
    - 解析失败、side 会话失败、3 分钟内没有结果、设备离线：写 `failed` 和原因。
  - 触发点：
    - `prepareAppend` 成功启动后，对 previous 调用 `queue`；
    - `finishIssueEnd` 之后对主会话调用；
    - `POST /api/sessions/:id/summary/refresh`：已有路径就重读，传 `{ relocate: true }` 时重新找。
  - 每次状态变化都推 `session.updated`。
- `domain/prompts.ts`：
  - `DEFAULTS` 加 `summary_locator`，默认是英文。要求 Agent 只回复一个 JSON，「找不到就回复 `{"path": null}`，不要自己写总结」。
  - 新增 `SideAgentSettingsService`。
- 新文件 `http/agent.ts`，挂在 `/agent/v1`：
  - 中间件：读 `X-Vibench-Session` 和 `Authorization: Bearer`，用 `verifyCredential` 校验，取出会话并放进 context。失败返回 401 `invalid_agent_credential`。
  - 每个响应带 `X-Vibench-Cli-Version`。
  - 路由：`GET /issue`、`GET /sessions`、`GET /sessions/:index`、`GET /sessions/:index/messages?last=N`（N 最大 200）、`GET /plan?version=N`。
  - 返回的都只是所属 Issue 的数据。`index` 是从 1 开始的序号，只算 coding 会话。
  - 消息：取 `session_items` 里的 `user_message`、`assistant_text`、`tool_call`，tool_call 输出 `name` 和 `summary`。
- 新文件 `http/cli-download.ts`：`GET /cli/download/darwin-arm64`，做法同 `dispatcher-download.ts`。路径来自 `config.cliBinary`（`VIBENCH_CLI_BINARY`），默认是 `apps/cli/dist/vibench`。
- `http/dispatcher-install.ts`：安装脚本在下载 Dispatcher 之后再下载 CLI，同样校验 sha256，放到 `$HOME/.vibench/bin/vibench`。
- `http/app.ts`：summary refresh 接口；`GET/PUT /api/side-agent-settings`。

**CLI（`apps/cli`，新包）**

- 依赖用 `pnpm add` 安装。运行时是 Bun，和 Dispatcher 一样，命令写在 `apps/cli/AGENTS.md`。
- `src/main.ts`：解析参数，读环境变量（缺失时报错并退出），调用 `/agent/v1`，渲染文本或 JSON。
- `src/client.ts`：直接连接，不走代理，超时 15 秒。
- `src/update.ts`：比较版本号，下载到同目录的临时文件，校验，`chmod 0755`，`rename`，然后 `execve` 重跑原命令。失败时继续用旧版本执行，并在标准错误里提示。源码模式（不是编译产物）时不升级。
- `package.json`：`build` 是 `bun build --compile --target=bun-darwin-arm64 src/main.ts --outfile dist/vibench`；`install-local` 编译后复制到 `~/.vibench/bin/vibench`，主设备和 dev 用这个。
- live：`pnpm live build` 同时编译 CLI，并把 `VIBENCH_CLI_BINARY` 指向编译产物。改 `process-compose.live.yaml` 之前先读 `kb/docs/deployment.md`。

**Web**

- `features/workbench/SessionPane.tsx` 的 `SessionHeader`：按 `session.summary` 的几种状态显示总结一块。summary 用现有的 markdown 渲染（`PlanMarkdown` 或时间线正文用的那个），默认折叠。
- `SessionCard`：有 `summary.text` 时，结果一栏显示它的第一句。取第一个句号、问号、叹号或换行之前的内容，最多 120 个字符。
- `pages/PromptsPage.tsx`：「找总结」提示词下面放 Side Agent 的模型设置，复用 `AgentSelector` 并限定只能选 Claude。
- Storybook 假 Server：summary 的几种状态、refresh、设置。

### 实施步骤

- [x] 1. **协议**（单独提交）：示例消息和测试 → zod 定义 → `pnpm gen:schema`；版本升到 v9。
- [x] 2. **Dispatcher**：把 env 传进 Claude 和 Codex 的进程。测试：payload 里的 env 出现在子进程环境里，不是 `VIBENCH_` 开头的变量被拒绝。
- [x] 3. **HTTP 契约**（单独提交）：`Session.summary`、`agent.ts`、设置。
- [x] 4. **Server 行为测试先行**：
  - `agent-api.test.ts`：凭据正确和错误；不能读别的 Issue；各个路由的输出；恢复时注入同一个凭据；回环设备和子设备分别得到的地址。
  - `side-sessions.test.ts`：side 会话不成为主会话，不出现在 `issue.sessions` 里，不触发关注。
  - `summary.test.ts`：几个触发点；找到、没找到、解析失败、路径越出 cwd、超时；已知路径时直接重读；补 title。
- [x] 5. **迁移**：按 `apps/server/AGENTS.md` 的做法，先对拷贝演练。
- [x] 6. **Server 实现**：网关、`agent-access.ts`、`launch.ts` 的 env、`queries.ts` 排除 side、`summary.ts`、提示词、路由、下载和安装脚本。
- [x] 7. **`apps/cli`**：命令、渲染、升级。在 `apps/cli/test` 里对一个假 Server 测试每个命令的输出和退出码。
- [x] 8. **Web**：会话栏的总结一块、小卡片、提示词页的设置。写故事和断言。
- [x] 9. **文档**：
  - `kb/docs/server-api.md`：summary 的规则、side 会话、`/agent/v1`；
  - `kb/docs/dispatcher-protocol.md`；
  - `kb/docs/multi-device.md`：安装和升级 CLI；
  - `kb/docs/deployment.md`：live 编译 CLI；
  - AGENTS.md：模块表加 `apps/cli`，写明它和 Dispatcher 一样运行在 Bun 上；新增 `apps/cli/AGENTS.md`。
- [x] 10. **实机验收**：按 `kb/docs/acceptance.md` 用 `pnpm stack`，在真实的 claude 和 Codex 会话里各运行一次全部 CLI 命令。
  - 写一份总结后新建会话，核对 summary 的显示。
  - Orbit 在线时，在子设备上的会话里运行 CLI。不在线时，只跑自动测试，并在总结里写明没有做实机。

### 测试与验证

| PRD 验收标准 | 怎么验 |
|---|---|
| 1 | 安装脚本的测试（下载、校验）；实机：`pnpm --filter @vibench/cli install-local` 之后，会话说明里的绝对路径 `~/.vibench/bin/vibench` 可以执行（它不在 PATH 上，`which` 找不到是正常的） |
| 2、3 | `agent-api.test.ts`；CLI 的测试；实机：Agent 运行命令 |
| 4 | `agent-api.test.ts` 子设备的地址；实机：Orbit 在线时验证 |
| 5、6 | CLI 的测试（缺少变量）；`agent-api.test.ts`（别的 Issue 返回 404，凭据错误返回 401） |
| 7 | CLI 的 `update` 测试：假 Server 带着更高的版本头 |
| 8–11 | `summary.test.ts`；Storybook：总结的几种状态；实机走一遍 |
| 12 | `side-sessions.test.ts` |

### 风险与待定

- **Bun 的 `fetch` 怎么不走代理**：要确认显式传 `proxy` 时是否真的不读环境变量。不行的话，就在 CLI 进程里先删掉 `HTTP(S)_PROXY` 和 `ALL_PROXY` 再发请求。
  - 结论（2026-10-24，C 总结（私有归档 2026-10-23-session-naming-m2-c.md））：Bun 1.4.2 上两种做法都仍走代理，运行时设 `NO_PROXY=*` 才直连，CLI 照此实现。
- **Side Agent 的额度**：它和用户共用 Claude 的额度。触发频率已经限定为「会话被接替、Issue 结束、手动」，用 Haiku，每次只有一个回合。
- **Claude 的保护暂停**（`kb/docs/claude-safety.md`）同样会挡住 side 会话。被挡住时写 `failed`，原因是「Claude 已暂停」，不排队重试。
- **dev 和 live 共用 `~/.vibench/bin/vibench`**：靠「只升不降」避免来回替换。新 CLI 遇到旧 Server 没有的接口时，要给出「Server 版本较旧」的提示。
