@kb/docs/coordinator/AGENTS.md 开始 brainstorm-1

原始需求 (按时间顺序，反映了思想变化）:
- kb/docs/coordinator/requirements/foreman-deprecated.md
- /Users/alice/Library/Mobile Documents/iCloud~md~obsidian/Documents/Obsidian-Base/80 Zettelkasten Notes/20261006.18 herdr agent 使用痛点 pt2.md
- /Users/alice/Library/Mobile Documents/iCloud~md~obsidian/Documents/Obsidian-Base/80 Zettelkasten Notes/20261119.18 herdr agent 使用痛点 pt3.md
- /Users/alice/Library/Mobile Documents/iCloud~md~obsidian/Documents/Obsidian-Base/80 Zettelkasten Notes/20261125.12 coordinator architecture draft.md

参考文献:
- /Users/alice/Library/Mobile Documents/iCloud~md~obsidian/Documents/Obsidian-Base/90 Web Clips/Super-agent 设计探索：迈向更自主的 Agent 系统 (by DeepSeek).md
  - 批注: kb/notes/deepseek-harness-notes.md

已确定的：
Coordinator 必须是一个可以使用任何 Agent harness（包括 Claude Code、Codex、Antigravity 等）来运行的 Agent loop。

它的核心，即整套抽象数据和功能实现，都位于这个 MCP server（或者说 Coordinator server）中。它是核心，并暴露了一个 MCP 端口供 Agent 运行。因此，最终一个 Coordinator 的 Agent loop 是通过我们的提示词加上 MCP 作为工具，以标准用法传递给任意一个主流的 Agent loop，即可创建成功。

本次议题和目标：
需要从原始叙事中提炼出最核心的系统设计点，梳理出一份相对完整的需求定义，以及对 Coordinator 的产品和功能定义。

具体需要明确以下内容：
1. 系统设计的架构目标是什么，以及需要使用哪些术语。
2. 定义了系统的哪些功能和模块。
3. 对 MCP Server 所承载的功能做出大体设计，对其接口 interface 进行定义，并划分清楚它与自主运行的 Agent Loop 之间的边界在哪里。
