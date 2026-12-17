# 实测：两种 harness 连不记连接的 HTTP MCP 服务（2026-11-30）

环境：Atlas，claude 2.1.332（Agent SDK 0.3.283，就是 `apps/dispatcher` 装的那份），codex-cli 0.172.0。
脚本在本目录，从这里运行；日志写到 `logs/`（SDK 的原始消息和 MCP 服务收到的每个请求），不进仓库。

- `mcp-server.ts`：不用 MCP SDK 手写的服务，约 100 行。只处理 `POST`，JSON 响应，不发 `Mcp-Session-Id`，`GET` 回 405。地址是 `/mcp/<id>/router` 和 `/mcp/<id>/worker?role=&name=`，工具列表按地址返回。
- `claude-run.ts <场景>`：用 Agent SDK 起真实的 claude，选项照 Dispatcher 的驱动（代理环境用 `claudeEnvironment`）。
- `codex-run.ts`：用 Dispatcher 的 `CodexDriver` 起真实的 codex app-server，MCP 写在临时 `CODEX_HOME` 的 `config.toml` 里。

## 结论

| # | 要核实的（`prd.md` 第 12 节） | 结果 |
|---|---|---|
| 1 | Codex 的 Worker 挂 HTTP MCP | **可以。** `[mcp_servers.coordinator] url = "http://…"` 就够，不需要别的开关。工具名是 `mcp__coordinator__<tool>`。 |
| 2 | 两种客户端对不记连接的服务 | **都可以。** 服务不发 session id，两边都照常 `initialize` → `notifications/initialized` → `tools/list` → `tools/call`。claude 会先试一次 `server/discover`（协议 2026-07-28），收到「method not found」就退回 `initialize`；还会发一个 `GET` 想开 SSE，收到 405 就算了。codex 不发 `GET`。 |
| 3 | 服务重启 | **都能接着用，不用重连。** 服务停着时调用：工具返回错误（claude：`ECONNREFUSED`；codex：`Transport send error … error sending request`），模型看得到这段错误。服务回来后下一次 `tools/call` 直接成功，客户端没有重新 `initialize`。 |
| 4 | 地址里的 query（`?role=&name=`） | 两边都原样带着，每次请求都有。 |
| 5 | 按地址返回不同的工具列表 | 可以。`role=advisor` 多一个 `task_create`，`role=execute` 没有；Router 的地址是另一组。 |
| 6 | claude：没有内置工具（`isolated` 的 Router） | `tools: []`。init 里的工具只剩 MCP 的两个。`settingSources: []` 时读不到项目的 CLAUDE.md。 |
| 7 | claude：只读加 Bash（`advisor`、`in-project` 的 Router） | `tools: ['Read','Grep','Glob','Bash']`。init 里正好这四个加 MCP 的；CLAUDE.md 读得到。 |
| 8 | claude：关掉提问和 plan mode（普通 Worker） | 不传 `canUseTool`，`disallowedTools: ['AskUserQuestion','EnterPlanMode','ExitPlanMode']`。三个工具都没有，`Edit`、`Bash` 在。用户自己配的 MCP（context7、shadcn）照常连着。 |
| 9 | `isolated` 的 Router 每个 turn 的延迟（sonnet，context 很小） | 调一次工具的 turn 3.4 到 3.7 秒；不调工具的 1 秒左右。 |
| 10 | MCP 请求带凭据头 | **两边都可以，每个请求都带。** claude：MCP 配置里 `headers: { Authorization: 'Bearer …' }`。codex：`bearer_token_env_var = "<环境变量名>"`，它从环境变量里读出来放进 `Authorization: Bearer`。 |

## 两个要进 Tech Design 的发现

**A. 现在的 Claude 代理环境下，claude 连不上本机的 MCP 服务。**
Dispatcher 给 claude 的环境是 `HTTP_PROXY`、`HTTPS_PROXY` 都指向代理，`NO_PROXY` 清空（`apps/dispatcher/src/agents/claude/proxy.ts`）。这样起的 claude，MCP 的状态是 `failed`，服务一个请求都没收到。加上 `NO_PROXY=127.0.0.1` 之后正常（上表 claude 的各项都是带着它测的）。
所以 Dispatcher 给带 MCP 的会话起 claude 时，要把 MCP 地址的主机放进 `NO_PROXY`。这动到 `kb/docs/claude-safety.md` 里「NO_PROXY 清空，避免继承值绕过」那一条：现在是整个清空，要改成只放 Server 给的那一个主机。

**B. 普通 Worker 里 Coordinator 的工具默认是「延后加载」的。**
开着全部工具的 claude 会话里，MCP 的工具藏在 ToolSearch 后面，模型要先搜一次才调得到（实测多了一次 `ToolSearch` 调用）。MCP 配置里加 `alwaysLoad: true` 就直接在工具列表里（Router 和 advisor 的场景是这样测的）。`notify_router` 这类要模型「想得起来」的工具，延后加载时更容易被忽略。

## 没测的

- Codex 上拿掉内置工具、不读 AGENTS.md：第一期 Router 和 `advisor` 只用 Claude，用不到。实测里 Codex 的 Worker 照常读到了项目的 AGENTS.md，这正是普通 Worker 要的。
- `in-project` 的 Router 的延迟、它会不会照着项目说明做事；Worker 在密集调用工具时听不听回合中递进去的话；`notify_router` 会不会被拿来报进度。这几项要有提示词之后才测得了。
- 子设备上的会话连 Server（地址是 `publicUrl`）：没有接子设备测。

## 怎么重跑

```bash
cd kb/plans/coordinator/spikes
SPIKE_NO_PROXY=127.0.0.1 mise exec -- bun run claude-run.ts router-isolated   # 或 advisor、worker、restart
mise exec -- bun run claude-run.ts router-isolated                           # 不带 NO_PROXY：复现发现 A
mise exec -- bun run codex-run.ts
```
