---
created: 2026-12-11
tags:
  - research
  - coordinator
  - bot
  - agent-pins
---

# Olo Agent Armada 与 Vibench Coordinator 对照

两边都把多 Agent 协作从各自的会话提到同一个工作台。Armada 以 Project 为单位养一棵常驻 Agent tree。Vibench 的 Coordinator 围绕一个目标展开，做完由用户结束，同一个 Project 可以有多个 Coordinator。Armada 的 lead 在派活和收结果上像 Router，在生命周期上更像我们规划中的 Bot。Vibench 的 Bot 可以按 Trigger 和 Routine 长期跟进 Project，需要时再开一个 Coordinator。 [Armada 发布说明](https://github.com/benmyles/olo/releases/tag/v2026.12.10.3) · [Coordinator 定位](../docs/coordinator/foundation/01-overview.md#定位) · [Bot 定位](../docs/coordinator/foundation/14-bot.md#定位)

调研依据是 Armada 官网、`v2026.12.10.3` 发布说明、同版 Agent skill 和相关源码。Armada 未安装实测。Vibench 一侧以 `kb/docs/coordinator/foundation/` 为准，Deck 和 Bot 仍处于设计阶段。 [Armada 官网](https://olo-desktop.com/armada/) · [Coordinator 进度](../docs/coordinator/AGENTS.md)

## 协作机制

| 维度 | Armada | Vibench Coordinator |
| --- | --- | --- |
| 派活与回报 | 一个 Project 有一个 lead，Agent 可以再开下属。lead 用 `oa wait` 等下属结束回合、提问或退出。Daemon 保留事件并按游标交付，同一 Project 内的 Agent 可以互发消息。 [等待机制源码](https://github.com/benmyles/olo/blob/v2026.12.10.3/crates/armada-core/src/waits.rs) · [Agent skill](https://github.com/benmyles/olo/blob/v2026.12.10.3/.claude/skills/olo-agent-armada/SKILL.md) | 程序把需要行动的 Thread entry 批量送给 Router。Worker 经 Router 和共享 component 协作。Router 决定派给谁和先后顺序，重大判断交给有界的 Worker 或用户。 [主循环](../docs/coordinator/foundation/11-main-loop.md) · [分工](../docs/coordinator/foundation/01-overview.md#谁做什么) |
| 进度、依赖与验证 | Status Board 维护四类状态条目，主要字段是所属栏目、文字和负责人。Fleet 虚线表示某个 Agent 正在等谁。Jobs 是 daemon 托管的命令，有日志、退出状态、并发配额和锁。 [Board 数据结构](https://github.com/benmyles/olo/blob/v2026.12.10.3/crates/armada-core/src/db.rs#L2831) · [Fleet 等待线](https://github.com/benmyles/olo/blob/v2026.12.10.3/apps/armada/src/fleet.rs#L1391) · [Jobs 文档](https://github.com/benmyles/olo/blob/v2026.12.10.3/.claude/skills/olo-agent-armada/SKILL.md#slots-locks-and-jobs-sharing-a-machine-with-other-agents) | Task 定义工作范围、依赖和完成条件。`submitted` 表示交了、等验证。转 `done` 要引用执行者之外的认可。同一 Task 可以先交实施 Worker，再交验证 Worker。 [Task](../docs/coordinator/foundation/09-task.md#status) |
| 人工介入 | 用户可以进终端回答 harness 的权限提示，回复 Board 条目的负责人，或通过 Pin 的控件向其创建者发出操作。Activity 汇总需要人处理的事。 [Armada 发布说明](https://github.com/benmyles/olo/releases/tag/v2026.12.10.3) | Router 把需要用户判断的事整理成一组 Question，界面带出相关 Artifact，用户一次提交。用户也能直接和 Worker 谈，之后请它总结并交回 Router。 [Question 与 Artifact](../docs/coordinator/foundation/10-components.md#question) · [直接谈与交回](../docs/coordinator/foundation/11-main-loop.md#在-session-里和-worker-直接谈) |
| 会话延续 | Linux 主机上的 daemon 保留终端和原生会话，恢复时核对 conversation ID。支持 Claude Code、Codex、Antigravity、Pi。 [Armada 官网](https://olo-desktop.com/armada/) · [Harness 文档](https://github.com/benmyles/olo/blob/v2026.12.10.3/.claude/skills/olo-agent-armada/SKILL.md#supported-harnesses) | Claude Code 和 Codex 在设备上运行，空闲进程可以释放。协作历史保存在 Thread 等结构里，Router 可以在需要时带简报切换 session。 [会话与故障](../docs/coordinator/foundation/12-sessions-clock-faults.md) |

官网仍提到默认 bubblewrap 沙箱。`v2026.12.10.3` 的发布说明与同版 Agent skill 说明默认的逐 Agent 沙箱已移除，主机默认用独立的系统账户作为运行边界。 [发布说明](https://github.com/benmyles/olo/releases/tag/v2026.12.10.3) · [同版 Agent skill](https://github.com/benmyles/olo/blob/v2026.12.10.3/.claude/skills/olo-agent-armada/SKILL.md)

## Agent Pins 是持续维护的小组件

Pin 留在项目的 Agent Pins 页里，适合用户会反复回来看的东西，例如每日进度、剩余工作量、检查清单或发布状态。Agent 定义布局和更新数据，Armada 用自身的控件渲染。图片、文件和按钮可以放进 Pin。我们讨论时确认最值得记下的是**同一个组件可以不断接收新数据，长期用来展示或操作 Agent 在跟进的状态**。 [Armada 官网](https://olo-desktop.com/armada/) · [Agent Pins 文档](https://github.com/benmyles/olo/blob/v2026.12.10.3/.claude/skills/olo-agent-armada/SKILL.md#agent-pins-a-small-panel-of-your-own-pinned-in-the-app)

1. **创建。** `oa pin set` 保存两份 JSON。`view` 描述数字、进度条、列表、表格或按钮怎么排，`data` 提供数据。布局用 `{{done}}` 这类绑定读取对应字段。常见的进度、报告、计划和清单也可以选内置模板，由 Armada 根据数据生成布局。 [Agent Pins 文档](https://github.com/benmyles/olo/blob/v2026.12.10.3/.claude/skills/olo-agent-armada/SKILL.md#agent-pins-a-small-panel-of-your-own-pinned-in-the-app)
2. **更新。** 官网的 `standup` 从 `14/22` 变成 `15/22` 时，Agent 用 `oa pin data ... '{"done":15}' --merge` 只更新 `done`，数字和进度条重新读同一个值。Agent 还可以用 `oa pin source` 绑定一个输出 JSON 的命令，例如每 30 秒读一次 CI 状态，由 daemon 把输出更新到同一个 Pin。默认只在有人打开项目的 Pins 页时运行，也可以显式开启后台刷新。 [Armada 官网示例](https://olo-desktop.com/armada/) · [自动更新说明](https://github.com/benmyles/olo/releases/tag/v2026.12.10.3)
3. **操作。** 用户点击「请求更新」或提交表单时，事件回到创建 Pin 的 Agent。Agent 可以重新查状态、更新同一个 Pin，也可以用 `oa pin answer` 留一条回复。组件显示操作是否已送达，以及 Agent 随后给出的答复。表格里的行按钮还会告诉 Agent 是对哪一行操作。 [按钮事件和回执](https://github.com/benmyles/olo/releases/tag/v2026.12.10.3)

## 对 Vibench 的启发

- **长期状态最接近 Bot 和 Deck。** 一个可能的用法是给 Project 常驻一个发布状态面板，显示当前版本、CI、待合并 PR 和阻塞项。结构化数据可以随状态变化刷新，用户点「查这个失败」再交给 Bot 判断。Deck 现在规划了 Bot conversation、Inbox、Routines 和统计，Pin 展示的是 Agent 为某项工作定制一个用户会反复回来的界面。 [Bot 的界面](../docs/coordinator/foundation/14-bot.md#界面上) · [Deck 三栏](../docs/coordinator/foundation/13-deck.md#三栏)
- **Coordinator 已有两种各司其职的对象。** Question 记录这次要用户回答什么、答了什么，Artifact 保存这个回合交付的具体版本。两张设计稿并排让用户选，是这两者合起来的审阅场景。Pin 的独立启发是让同一个界面可以伴随工作持续更新，用户也能从已有的数据直接发起下一步。 [Question 与 Artifact](../docs/coordinator/foundation/10-components.md#question)
- **自动更新和需要判断的操作可以拆开。** 机器已经知道的事实可以直接刷新，解释失败原因、挑出值得看的变化或回答用户，再交给 Agent。这个分工符合 Coordinator 把确定性工作交给程序的设计，也适用于 Bot 把普通更新留在原处、把值得介入的事送进 Inbox。 [Coordinator 设计纲领](../docs/coordinator/foundation/01-overview.md#设计的纲领) · [Bot 的 Inbox](../docs/coordinator/foundation/14-bot.md#inbox)

以上是产品对照和候选用法，是否为 Bot 增加这种组件仍待讨论。
