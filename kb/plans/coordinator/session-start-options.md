---
created: 2026-11-30
tags:
  - coordinator
  - protocol
  - dispatcher
  - mcp
---

# 启动会话时能带 MCP 服务、限制工具、不加载项目的说明；输入带上自己的 ID

总 plan 是 [index.md](index.md) 的第 1 期，不依赖别的期。

## PRD

### 背景

Coordinator 里有三种和现在不一样的会话（`kb/docs/coordinator/foundation/05-composer.md`「启动参数」）：

- `isolated` 的 Router：在项目之外的一个空目录里，没有任何内置工具，不读任何说明和设置，只连 Coordinator 的 MCP。
- `in-project` 的 Router 和 `advisor` role 的 Worker：在项目里只读加 Bash，只连 Coordinator 的 MCP。
- 普通的 Worker：和现在的会话一样什么都能做，另外多连一个 Coordinator 的 MCP，并且没有 harness 自带的提问和 plan mode。

现在启动一条会话只能选三种固定的权限预设，这几种一个都开不出来。

另有一件事要协议配合：Server 送进会话的一条输入，后来被哪个回合收下了，现在只能靠 `session.send` 的回执知道。回执在 Server 重启时会丢，丢了之后这条输入和它引起的回合就对不上了。Coordinator 要靠这个对应关系认出「Router 的这个回合处理的是哪个 batch」（第 5 期），所以它必须经得起重启。

### 目标

Server 启动一条会话时能逐项指定：连哪些 MCP 服务、内置工具给到哪一档、加载不加载 Agent 的设置和项目的说明、有没有 harness 自带的提问和 plan mode、目录不存在时要不要建。Dispatcher 只把它们翻译成 harness 的选项。Server 送一条输入时能给它一个 ID，这个 ID 会出现在 harness 报回来的原生消息里。

### 功能与交互

用户看不到变化。这一期没有任何代码用这些新参数，Issue 的会话照旧。

### 不做的事

- 不给 Codex 做「没有内置工具」「只读加 Bash」「不加载设置」：带着这几个参数启动 Codex 的会话，直接报这台设备做不到。
- Server 不发这些参数：会话包在第 3 期才用。
- 不动现有的三种 `role` 和它们的行为。

### 验收标准

1. 对着真实的 claude：只带 MCP、没有内置工具的会话，工具列表里只有 MCP 的工具，读不到项目的 CLAUDE.md。
2. 对着真实的 claude：只读加 Bash 的会话，没有 `Edit` 和 `Write`，读得到 CLAUDE.md。
3. 对着真实的 claude：关掉提问和 plan mode 的会话，没有这三个工具，读、写、Bash 这些干活的工具和用户自己配的 MCP 都在。claude 另外还会少 `SendToProject`、`SendToProjectContext` 两个（跟着「不传 `canUseTool`」一起没的，`kb/docs/claude-code-behavior.md` N11），Worker 用不到，接受。
4. 在这台必须走代理的 Mac 上，上面三种会话都连得上本机的 MCP 服务，服务收到的每个请求都带着凭据头；凭据的值不出现在 claude 或 codex 进程的参数里。模型的请求照旧走代理。
   - MCP 的地址不是回环、也不是 Dispatcher 连 Server 用的主机时，启动被拒绝，没有起进程。
5. 对着真实的 codex：带 MCP 的会话调得到工具，请求带着凭据头；恢复这条会话之后还调得到。同一条会话还带着 `systemAppend`（里面放一个暗号）：问它暗号，答得出；恢复之后再问，还答得出。
6. 目录不存在、又在 Vibench 根目录下时，会话启动前它被建出来；不在根目录下时启动被拒绝，什么都没建。路径上有一段是指到根目录外面的链接时也被拒绝。
7. 现有的会话（不带新参数）的启动选项和代理环境一个字不变。
8. 对着真实的 claude：带着 `inputId` 送一条输入，报回来的原生消息里有一条带着同一个 ID；回合中再送一条，同样。不带 `inputId` 时和现在一样。
9. 对着真实的 claude：带 MCP、不带 `prompt` 启动的会话，`session.started` 上有每个 MCP 服务连上没有，这时一条输入都还没送。服务在听时是连上了；把服务关掉再启动一条，是没连上。

## Tech Design

### 现状

- `session.start` 的字段在 `packages/protocol/src/commands.ts` 的 `sessionStartPayload`。`PROTOCOL_VERSION` 是 22（`packages/protocol/src/common.ts`）。`env` 只接受 `VIBENCH_` 开头的名字（`sessionEnvSchema`）。
- Dispatcher 收到后在 `apps/dispatcher/src/session-manager.ts` 的 `start` 里先检查目录存在（不存在报 `path_not_found`），再手工挑出一组字段拼成 `OpenOptions`（`apps/dispatcher/src/agents/interface.ts`）交给驱动。
- Claude 的驱动在 `apps/dispatcher/src/agents/claude/sdk-driver.ts` 的 `sdkOptions` 里按 `role` 分三支：`reporter` 是 `settingSources: []`、`tools: [...READ_ONLY_TOOLS, 'Bash']`、`strictMcpConfig: true`，`side` 是只读的三个工具，其余是全部权限。三支共用的 `common` 里固定传 `canUseTool`、`settingSources: ['user','project','local']` 和 Claude Code 预设的系统提示词（`systemAppend` 追加在后面）。从来没有传过 `mcpServers`。
- claude 进程的代理环境出自 `apps/dispatcher/src/agents/claude/proxy.ts` 的 `claudeEnvironment`：四个代理变量设成代理，`NO_PROXY`、`ALL_PROXY` 清空。一条会话里它被调三次：构造时算 `this.env`、`sdkOptions` 里的 `settings.env` 那一层、`spawn` 时的进程环境。`test/claude-guard.test.ts`、`test/claude-runtime.test.ts` 钉着 `NO_PROXY` 是空的。
- Codex 的驱动每条会话起一个 app-server 进程（`apps/dispatcher/src/agents/codex/transport.ts` 的 `StdioTransport`，参数里已有一个 `-c service_name=…`），再在 `handshake.ts` 的 `openThread` 里发 `thread/start` 或 `thread/resume`，`approvalPolicy: 'never'`、`sandbox: 'danger-full-access'` 是写死的。
- **输入**：`session.send` 只有 `sessionId` 和 `text`，成功的结果是空的（`packages/protocol/src/commands.ts` 的 `sessionSendPayload`）。Claude 的驱动在 `send` 里自己生成一个 uuid 交给 SDK（`sdk-driver.ts`），等 claude 报回一条带着这个 uuid 的消息（`type: 'user'` 的回显，驱动开着 `replay-user-messages`；或者 `command_lifecycle`）才算收下、回执成功。这条原生消息本身也照常转发给 Server，但 Server 不知道这个 uuid 对应哪条输入。Codex 的 `turn/start`、`turn/steer` 不带自定义的 ID；它的 `turn/completed` 可能比 `turn/start` 的回执先到（`codex/driver.ts` 里有注释）。
- Vibench 根目录的布局在 `packages/home/src/index.ts` 的 `VibenchPaths`，只加不改。Dispatcher 的根目录是 `config.vibenchHome`，它连 Server 用的地址是 `config.serverUrl`（`apps/dispatcher/src/config.ts`）。`packages/home` 里有一个沿着最近存在的上级目录解析链接的函数 `realPath`，现在没有导出。

实测过的事实在 [spikes/README.md](spikes/README.md)：选项各叫什么、`NO_PROXY` 的问题、凭据头。

### 方案

`session.start` 加七个可选字段，都不给时和现在完全一样。它们只在 `role` 是 `coding` 时允许出现，和 `planMode: true`、`reporterCli` 互斥。`session.send` 加一个可选字段 `inputId`。升协议到 23。

| 字段 | 取值 | 不给时 |
|---|---|---|
| `mcpServers` | 数组，每项 `{ name, url, bearerTokenEnv? }`。`name` 只含小写字母、数字、下划线；`url` 是 http 或 https，主机只能是回环或 Dispatcher 连 Server 用的那个（Dispatcher 检查，见下）；`bearerTokenEnv` 是 `env` 里一个变量的名字 | 不连 |
| `mcpStrict` | 布尔。真：只连 `mcpServers` 里列的，忽略用户和项目自己配的 | 假 |
| `builtinTools` | `all`、`read_bash`、`none` | `all` |
| `loadSettings` | 布尔。假：不加载 Agent 的设置和项目的说明（CLAUDE.md、hooks、插件、skills） | 真 |
| `interactive` | 布尔。假：没有 harness 自带的提问和 plan mode | 真 |
| `systemPrompt` | 字符串：整段系统提示词，取代 Claude Code 的预设。和 `systemAppend` 互斥 | 用预设 |
| `ensureCwd` | 布尔。真：`cwd` 不存在就建 | 假 |

- **凭据不进 `mcpServers`，也不进进程的参数**：它的值只在 `env` 里，`mcpServers` 里只写变量的名字。交给 harness 的配置里写的是对这个变量的引用，由 harness 自己展开。Server 用 `VIBENCH_MCP_TOKEN`。
- **这个字段只用来连 Server 自己的服务**。Dispatcher 拒绝别的主机：它的作用之一是在代理上开口子，开给谁不能由 Server 说了算（协议里 `env` 只许 `VIBENCH_` 开头，是同一条约定）。
- **`systemPrompt` 是比 foundation 多出来的一项**：`isolated` 的 Router 没有内置工具，Claude Code 的预设提示词讲的全是怎么写代码，和它的角色相反，也白占每个 turn 的输入。实测时 Router 用的就是一段自己的系统提示词。
- **恢复时 Server 把这些字段原样再传一遍**：Dispatcher 不存会话的配置，现有字段也是这样。

**输入的 ID**（总 plan 的 K24）。`session.send` 的 `inputId` 是一个 uuid，由 Server 生成。

- Claude 的驱动拿它当这条输入交给 SDK 的 uuid，不再自己生成；不给时照旧自己生成。claude 报回的 user 回显和 `command_lifecycle` 上带着它，这些原生消息本来就转发给 Server。Server 因此能从事件里认出「这条输入被收下了」，不靠回执：回执丢了、Server 重启了，事件还会补发。
- Codex 的驱动不用它：Codex 的协议没有地方带。Server 对 Codex 的会话用别的办法认（第 3 期）。
- Dispatcher 不解释它，也不存它。

被否决的：让 Dispatcher 另发一种「输入被收下了」的事件。原生消息里已经有这个事实，再报一遍是让 Dispatcher 解释 Agent 的输出。

实测的结果（`kb/docs/claude-code-behavior.md` N8、N9）：回合结束的 `result` 上有 `user_message_uuids`，列着这个回合处理的全部输入，回合中途并进来的也在；一上来就出错的回合也有。第 3 期靠它定一条输入归哪个回合，回执和 `command_lifecycle` 只说明输入被收下了。

**MCP 服务的状态**（第四轮 review 之后加的）。带 `mcpServers` 的 claude 会话，`session.started` 多一个可选字段 `mcpServers`：数组，每项 `{ name, status }`，`status` 原样是 SDK 给的字符串（`connected`、`failed`、`pending` 等）。

- 为什么要它：这些会话不带 `prompt` 启动，claude 要到第一条输入才发 `system/init`，在那之前没有任何消息说 MCP 服务连上没有。Server 要在送第一条输入之前知道（第 3 期的「必须连上的 MCP 服务」）：没有工具时模型会把调用编成文字（N4）。
- 做法：驱动在初始化完成之后、上报启动成功之前调一次 SDK 的 `mcpServerStatus()`，把结果放进去。还是 `pending` 的等它有结果，最多等 5 秒，到时原样报 `pending`。
- Dispatcher 只转述，不判断哪个服务必须连上、没连上怎么办。
- Codex 的会话不带这个字段：app-server 没有对应的查询。
- 没带 `mcpServers` 的会话不查，事件和现在一样。

**翻译成 Claude 的选项**（`sdkOptions` 的全部权限那一支）

| 字段 | 选项 |
|---|---|
| `mcpServers` | `mcpServers: { [name]: { type: 'http', url, alwaysLoad: true, headers } }`。有 `bearerTokenEnv` 时 `headers` 是 `{ Authorization: 'Bearer ${<变量名>}' }`，字面写成这样，不展开：claude 读配置时自己从环境里取（实测过）。SDK 会把这份配置放进 claude 的 `--mcp-config` 参数，所以值不能写在这里。`env` 里没有这个变量就拒绝启动 |
| `mcpStrict` | `strictMcpConfig: true` |
| `builtinTools` | `none`：`tools: []`。`read_bash`：`tools: [...READ_ONLY_TOOLS, 'Bash']`。`all`：不传 |
| `loadSettings: false` | `settingSources: []` |
| `interactive: false` | 不传 `canUseTool`；`disallowedTools` 里加 `AskUserQuestion`、`EnterPlanMode`、`ExitPlanMode`（和 `claudeRuntime` 给的合在一起） |
| `systemPrompt` | `systemPrompt: <字符串>` |

权限模式不变，还是 `bypassPermissions`：`read_bash` 的 Bash 不加命令白名单，靠提示词（`foundation/05-composer.md`）。

**代理环境**：`claudeEnvironment` 加第三个参数「不走代理的主机」，默认空。给了就把它们用逗号连起来放进 `NO_PROXY` 和 `no_proxy`；不给时和现在一样清空。驱动从 `mcpServers` 的各个 `url` 里取主机名（不带端口），一条会话里的三次调用都传：`this.env`、`settings.env`、`spawn`。漏了 `settings.env` 那一层，claude 会用它把进程环境里的值盖回空的。探测版本和能力的那几次调用不传。代理是 `none` 时不用管：代理变量本来都是空的。

**哪些主机可以**：`SessionManager.start` 在做任何事之前检查每个 `url` 的主机：是回环（`127.0.0.1`、`::1`、`localhost`），或者等于 `config.serverUrl` 的主机。不是就报 `invalid_command`。两种 Agent 都检查。

**翻译成 Codex 的选项**

- `mcpServers`：起 app-server 时每个服务多两个 `-c`：`mcp_servers.<name>.url="…"`，有 `bearerTokenEnv` 时再加 `mcp_servers.<name>.bearer_token_env_var="…"`。`env` 里的变量本来就进 app-server 的环境，Codex 自己读。一条会话一个进程，所以进程级的配置就是会话级的；恢复时进程是重新起的，参数跟着再给一遍。
- `interactive: false`：不用做什么。Codex 只在 plan mode 里才有提问的工具，这些会话不进 plan mode。
- `builtinTools` 不是 `all`、`loadSettings: false`、`mcpStrict: true`、`systemPrompt`：在起进程之前报 `capability_unavailable`。

被否决的：把 `mcp_servers` 放进 `thread/start` 的 `config`。那里现在放着 `skills.config`，已知恢复时不保留，`mcp_servers` 会不会保留没有测过；进程参数没有这个问题。

**建目录**：`SessionManager.start` 在检查目录存在之前，`ensureCwd` 为真时：把 `cwd` 和根目录都用 `packages/home` 的 `realPath` 解析（已有的部分跟着链接走，还没有的部分照原样接上），解析后的 `cwd` 必须在解析后的根目录之下，否则报 `invalid_command`；然后 `mkdirSync(cwd, { recursive: true })`；建完再解析一次、再比一次，不在根目录下就报错。现有的隐私位置检查照旧在它前面。根目录从 `dispatcher.ts` 传进 `SessionManager`。Server 拼这个路径时用的是那台设备在 hello 里报的根目录，不是 Server 自己的。

`packages/home` 的 `VibenchPaths` 加一项 `coordinators`（`coordinators/`）：每个 Coordinator 一个子目录，`isolated` 的 Router 的目录是它下面的 `router`。Server 第 7 期用它拼路径。

### 数据变动

没有库表。协议：`PROTOCOL_VERSION` 22 → 23，`session.start` 加七个可选字段，`session.send` 加 `inputId`，`session.started` 加 `mcpServers`。旧的 Dispatcher 连上来会被 Server 以版本不符关掉，安装版自己升级；dev 的要重启。

### 逻辑变动

**`packages/protocol`**（单独提交）

- `fixtures/valid/` 加三条示例：`command.session.start.mcp.json`（普通 Worker：`mcpServers` 带 `bearerTokenEnv`、`interactive: false`）、`command.session.start.isolated.json`（`builtinTools: 'none'`、`loadSettings: false`、`mcpStrict: true`、`systemPrompt`、`ensureCwd: true`）、`command.session.start.read-bash.json`。`fixtures/invalid/` 加：新字段配 `role: 'side'`、`systemPrompt` 和 `systemAppend` 同时给、`bearerTokenEnv` 指的变量不在 `env` 里、`mcpServers` 里名字重复。`command.session.send.json` 之外加一条带 `inputId` 的；`fixtures/invalid/` 加一条 `inputId` 不是 uuid 的。
- `src/commands.ts`：`sessionStartPayload` 加字段和四条 `refine`；`sessionSendPayload` 加 `inputId`。`src/common.ts`：版本号。`pnpm gen:schema`。
- `src/events.ts`：`session.started` 的内容加可选的 `mcpServers`。`fixtures/valid/` 加一条带它的 `event.session.started`。v23 还没发布，并进同一个版本。

**`packages/home`**

- `src/index.ts`：`VibenchPaths` 和 `vibenchPaths` 加 `coordinators`；导出 `realPath`。`apps/cli/src/admin/home.ts` 的 `AdminPaths` 是把它整个展开的，确认多一项不影响 `status`、`uninstall` 的输出。

**`apps/dispatcher`**

- `src/agents/interface.ts`：`OpenOptions` 加 `mcpServers`、`mcpStrict`、`builtinTools`、`loadSettings`、`interactive`、`systemPrompt`。
- `src/session-manager.ts`：`start` 里检查 MCP 的主机、建目录；拼 `options` 的那一行带上新字段。构造函数多收根目录和 Server 的主机。
- `src/agents/claude/proxy.ts`：`claudeEnvironment` 的第三个参数。
- `src/agents/claude/sdk-driver.ts`：`sdkOptions` 的全部权限那一支按上表翻译；会话里三处 `claudeEnvironment`（构造函数、`sdkOptions` 的 `settings`、`spawn`）带上主机名。`reporter`、`side` 两支不动。`send` 多收一个可选的 `inputId`，有就用它当 uuid。`src/agents/interface.ts` 的 `send` 签名跟着加；Codex 的驱动收下不用。`src/session-manager.ts` 把它从命令里传下去。
- `src/agents/codex/transport.ts`：`StdioTransport` 多收一组额外的 `-c`。`src/agents/codex/driver.ts`：从 `OpenOptions` 算出这组参数，经 `TransportFactory` 传下去（工厂的签名要加一个参数，默认的工厂和测试里注入的都要改）；做不到的字段在起进程之前拒绝。
- `src/agents/claude/sdk-driver.ts`、`src/agents/interface.ts`：带 `mcpServers` 的会话在上报启动成功之前查一次 `mcpServerStatus()`，驱动的 `started` 事件带上结果；`src/session-manager.ts` 把它放进 `session.started`。恢复的启动同样查。
- `scripts/mcp-real.ts`：新的真实检查，从 [spikes/](spikes/) 的两个脚本改：经 `SdkDriver` 和 `CodexDriver` 走新的 `OpenOptions`，对着 `spikes/mcp-server.ts` 那样的服务。代理用 `test/support/claude-proxy.ts` 的 `claudeProxy()`。服务的日志只记凭据对不对，不记值；脚本另外读一次 claude 和 codex 进程的参数，确认里面没有凭据的值。
- `scripts/e2e-real.ts`：加一个场景，让假 Server 经协议发一条带新字段的 `session.start` 给编译出的二进制。只测驱动，测不到协议的解析和 `SessionManager` 传字段的那一行。

**`apps/server`**：不改。`PROTOCOL_VERSION` 是从协议包引用的。

### 实施步骤

- [x] 协议：示例消息和测试 → zod → `pnpm gen:schema` → `kb/docs/dispatcher-protocol.md` 的字段表和版本记录。单独提交
- [x] `packages/home` 加 `coordinators`，带测试
- [x] `claudeEnvironment` 的第三个参数，先改 `test/claude-guard.test.ts`：不给时还是空，给了只有这几个主机；带 MCP 的会话里 `options.env`、`options.settings.env` 和 `spawn` 的环境三处都断言
- [x] Claude 驱动的翻译，用假 SDK 断言每个字段变成的选项；不带新字段时选项和改之前逐项相同
- [x] Codex 驱动的翻译，用假 codex 断言启动参数；做不到的字段被拒绝、没有起进程
- [x] `SessionManager`：MCP 的主机不对就拒绝；建目录：根目录下的建、根目录外的拒绝、已存在的不动、上级是指到外面的链接、最后一段是链接、断掉的链接、根目录本身
- [x] `inputId`：假 SDK 断言它成了交给 SDK 的 uuid、回执按它对；不给时还是自己生成的
- [x] `session.started` 的 `mcpServers`：假 SDK 断言不带 `mcpServers` 的会话不查、带的查一次、`pending` 等到有结果或 5 秒；`mcp-real.ts` 加两个场景（服务在听、服务没起）
- [x] `scripts/mcp-real.ts`，跑一遍，结果记进 `kb/docs/dispatcher-internals.md`「真实 claude 的检查」
- [x] 文档：`kb/docs/claude-safety.md`「指定代理」写明带 MCP 的会话把 MCP 的主机放进 `NO_PROXY`；`kb/docs/claude-code-behavior.md` 记下实测到的几条（`tools: []`、延后加载、`server/discover`）

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 1、2、3、4 | `scripts/mcp-real.ts` 的 claude 三个场景：看 init 消息里的工具列表、问它知不知道 CLAUDE.md 里写的那个词、看服务的日志里每个请求的凭据对不对、读进程的参数。不加载设置的那个场景，在沙盒仓库里另放一个项目的 skill，确认它也不在。主机被拒绝的那一条在 `test/session-manager.test.ts` |
| 5 | 同一个脚本的 codex 场景：调一次工具，停掉会话，恢复，再调一次。启动时带一段含暗号的 `systemAppend`，恢复前后各问一次 |
| 8 | 同一个脚本的 claude 场景里，每条输入带一个 `inputId`，在收到的原生消息里找它；记下它出现在哪种消息上、在回合的哪个位置。另造一个一上来就出错的回合（比如一个不存在的 Model），看这种回合有没有回显：结果记进 `kb/docs/claude-code-behavior.md`，第 3 期按它定兜底的规则 |
| 9 | 同一个脚本：不带 `prompt` 启动，在送任何输入之前看 `started` 上的状态；服务在听和没起各一次。记下这时 `mcpServerStatus()` 返回的是不是已经有了结果、等了多久：结果记进 `kb/docs/claude-code-behavior.md`。这时查不到确定的结果（一直 `pending`）的话停下来报告，第 3 期要退到在第一个回合的 `system/init` 里看 |
| 6 | `test/session-manager.test.ts` 加三条 |
| 7 | 驱动的单元测试里「不带新字段」的那条；`pnpm test` 里现有的 Reporter 和代理的测试不改就过 |

收尾在根目录跑 `pnpm test --changed` 和 `pnpm typecheck`。这一期不动 Server 的会话逻辑，不用按 `kb/docs/verification-steps.md` 走查；改了 Dispatcher，要编译一次（`pnpm build`）并跑 `scripts/e2e-real.ts`，含新加的那个场景。

### 风险与待定

- **Codex 上追加的那一段和 MCP 一起用**没有实测过：`systemAppend` 只在新开 thread 时作为 `developerInstructions` 传，恢复时不再传，靠 thread 自己留着（`apps/dispatcher/test/system-append.test.ts`）。验收标准 5 的暗号测的就是这个。压缩之后它还在不在，两种 harness 都没有实测，这一期不测（要造一条很长的会话）。
- **出错很快的回合有没有 user 回显**：实测有（N9），`result` 上也有 `user_message_uuids`。没试过的出错方式（额度用完、网络断开、进程崩掉）不保证，第 3 期有兜底的规则。
- **第一条输入之前 `mcpServerStatus()` 给不给得出确定的结果**没有实测，验收标准 9 里看。
- **Codex 恢复会话后 MCP 还在不在**，脚本里测。不在的话退到把配置写进这条会话自己的 `CODEX_HOME`，那是另一个量级的改动，要先停下来报告。
- **`alwaysLoad: true` 会让 claude 启动时等 MCP 连上**，最多 5 秒（SDK 的说明）。Server 正在重启时起的会话可能连不上：实测服务回来后调用照常成功，但启动那一刻没连上的话工具列表里有没有它没测过，脚本里补一个场景（服务晚 3 秒起）。
- **`loadSettings: false` 说的是 claude 的 `settingSources: []`**：实测过读不到项目的 CLAUDE.md。hooks、插件、用户级的 skills 是不是也都不加载，这一期只用一个项目的 skill 抽查，不逐项证明；`isolated` 的 Router 没有内置工具，漏进来一个 hook 的影响有限。
- **子设备上 MCP 的主机**：Server 给子设备的地址来自 `VIBENCH_PUBLIC_URL`，Dispatcher 那边配的是 `server_url`。两个不是同一个主机的话，会话会被这一期加的检查拒绝。这一轮只在主设备上做和验（D234），子设备上不验；以后要支持时，不一致就在 Dispatcher 的配置里加一项「另外允许的 Server 主机」，由装这台设备的人写，不由 Server 给。
- live 上还有两台子设备（Orbit、node）的 Dispatcher 要跟着升级，随下一次发布走（`kb/docs/deployment.md`）。
