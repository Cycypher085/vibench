### A2 Router 试验台

**目的**：验证设计里最没把握的一处。一个没有项目上下文、只有 MCP 工具的 Router，能不能给每一次回合结束定对去向、把用户的话转对、不自己动手、处理好同时到的一批条目。

**做什么**：

1. 在 `experiments/coordinator-router/` 下单独建一个包（自己的 `package.json`），不动 `experiments/` 现有的脚本。先读 `experiments/AGENTS.md`。
2. 写一个状态放在内存里的 MCP 服务。Router 的工具照 `brainstorm-2.md` 第 2.5 节：`overview`、`thread_read`、`worker_read`、`worker_spawn`（按 Task 的 ID）、`worker_send`、`worker_interrupt`、`worker_archive`、`worker_rotate`、`ask_user`、`focus`、`remind`。Leader 的工具照第 2.3 节。工具都立刻返回。
3. Worker 用假的：按场景脚本，过一段时间产生回合结束、汇报或提问，不起真的会话。Leader 先用假的（按脚本交提议、回答），只测 Router；再换真的（只读工具加 Leader 的那组 MCP 工具，对着一个样例仓库）。
4. Router 用真的：用 Claude Agent SDK 起一条会话，只留这个 MCP 的工具，不加载项目设置，工作目录是仓库外的空目录。条目按 `brainstorm-2.md` 第 3.5 节的信封、`brainstorm-1.md` 第 6.5 节的规则送进去：空闲时立刻送，工作中攒着合成一批。Router 回合结束的返回记成它对用户说的话，不加专门的工具。Router 用强模型，用户不赞同用轻量模型做 Router。
5. Router 和 Leader 的提示词初稿写在试验目录里。
6. 按场景跑，每个场景跑几次，存下完整记录。
7. 有余力时换 Codex 当 Router 跑同一组场景，核对「任何 harness 都能跑」。

**看什么**：

- 每一次回合结束定的去向对不对：给用户、给 Leader、给另一个 Worker、回给它自己、只记下。
- 用户的话走对了吗：自己从组件里答、直接做、转给 Leader、转给某个 Worker。
- 执行提议时是不是按 ID，有没有重写任务说明；用户最近的话和提议冲突时会不会搁置。
- 有没有想自己动手，或者不问 Leader 就回答项目内部的问题。
- 一批条目同时到时有没有漏处理的。
- 回合结束的返回：回用户的话说清了吗；被 Worker 叫醒的那些回合，返回是不是够短。
- 问用户的卡片有没有写清影响和选项。
- 中途换掉 Leader，新的那个能不能从组件和简报接上。
- 找 Leader 的次数；每个决定用了几个回合、多少 token、多久。

**产出**：试验代码；`a2-router-testbed.md` 写结果、失败的例子、对工具和提示词的修改建议。

**注意**：起 claude 之前读 `kb/docs/claude-safety.md`，带上配置的代理。只结束自己起的进程，不 `pkill` 任何 claude。不改 `apps/` 和 `packages/`。

