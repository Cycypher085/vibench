### A3 Server 勘察

**目的**：给后面写 plan 估大小，并核实两次 brainstorm 里没核实的几件事。它的结果是 brainstorm-3 定架构和数据模型的依据。

**要回答的问题**：

1. **会话的归属**。Server、`packages/http`、Web 里有哪些地方假设会话属于一个 Issue：表结构、会话服务、视图、关注、Reporter、推送、界面。放宽成「属于一个 Coordinator，可以同时属于一个 Issue」要改哪些，按改动大小分组。
2. **主分支**。几个 Worker 同时写项目目录，Coordinator 整体算一个持有者（`brainstorm-1.md` 的 D9），怎么接进现有的持有与排队规则。给出两三种做法和各自的后果，供 brainstorm-3 定。
3. **MCP 服务**。在 Server 上出一个不在内存里记连接状态的 HTTP MCP 端点要做什么，Router、Leader、Worker 用不同的服务器名。Server 重启时 Claude Agent SDK 和 Codex 的 MCP 客户端各自怎么表现，写一个探针实测。
4. **驱动**。启动会话时带上 MCP 配置和工具限制，Dispatcher 和协议要改什么。Claude 上只留 MCP 工具的做法实测一次，看 init 里的工具列表。
5. **Codex**。能不能拿掉 shell 工具，怎样不读 AGENTS.md；Leader 的只读限制（Claude 上照 Reporter 的做法）在 Codex 上怎么做。
6. **对话记录**。不属于 Issue 的会话，`session_events` 到 `session_items` 这条链路和 `agentTranscript` 要改什么（`brainstorm-2.md` 第 3.2 节）。
7. **回合结束的入口**。Dispatcher 现有的回合结束事件和 harness 的 Stop hook 各带什么（最后一条回复、时间、会话 ID），能不能在 Server 并成一个入口（`brainstorm-2.md` 第 3.4 节）。
8. **压缩**。Claude 和 Codex 上能不能关掉自动压缩（`brainstorm-2.md` 第 3.6 节）。

**产出** `a3-server-survey.md`：每个问题的结论和依据（文件和行号），没能确认的写明。

**注意**：以读代码为主，不改 `apps/` 和 `packages/`。探针放在 `experiments/` 下，守 A2「注意」里的那几条。读 Server 之前先读 `apps/server/AGENTS.md`，协议见 `kb/docs/dispatcher-protocol.md`。
