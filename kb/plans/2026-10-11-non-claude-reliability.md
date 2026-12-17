---
created: 2026-10-11
tags:
  - reliability
  - codex
  - delegated-task
---

# 非 Claude 可靠性问题修复与验证

协调者编写本 brief；执行者为 Herdr 新 tab 的 Astra（medium）。在 `/Users/alice/Code/vibench` 当前 `master` 分支顺序执行，不建分支或 worktree。用户要求协调者不执行具体代码工作，由你完成实现、测试和提交。

开始前读根 AGENTS.md、kb/known-issues.md、各涉及模块的 AGENTS.md、kb/docs/dispatcher-protocol.md、server-api.md、acceptance.md、stack.md、e2e-scenarios.md；Web 工作另读 storybook.md 和对应技能。使用 kb 技能收尾。

## 目标与完成标准

按 KI-18、KI-28、KI-14.4 顺序解决或补齐验证。这三项是协调者选定的高价值可靠性问题，可根据代码证据纠正判断，但不要自行扩大到其他问题。

1. KI-18：断线期间对既有时间线条目的更新，重连后可靠补齐，尤其 interrupt.error；新增与更新混合、分页、重复推送及重连竞态不能漏数据或产生重复条目。先用失败行为测试证明缺口，再选择最小完整方案，不预设必须做全局事件历史。Web 状态改变须有 Storybook 断言与截图。
2. KI-28：实际 Bun WebSocket 的 pong 与静默超时路径有自动测试守护。模拟能握手但不回 pong 的对端，证明失联后重连；正常 pong 不误断。测试要覆盖实际连接实现，不能只测假时钟里的独立算式；控制耗时并清理 socket/进程。
3. KI-14.4：用隔离环境中的真实 Server、编译 Dispatcher 和真实 Codex 验证 shutdown 事件在 Server 不可达时落盘、进程重启后重发并恢复；保留原生与落盘证据，确认不丢用户内容、不重复执行。若只验证 Codex，文档必须明确这个范围，不宣称验证 Claude。尽量留可复用场景。若此条实际仅涉及 Claude 专属路径，跳过并报告，不为了关单改 Claude。

## 已决定与边界

- 用户明确：Claude 暂无额度，跳过一切 Claude 相关修复和真实 Claude 验证；禁止启动 Claude，不能运行会隐式调用它的测试。真实 Codex 与无模型测试在本任务范围内；检查每条命令的实际筛选。
- 协调者决定：一个执行 agent 顺序修改，避免共享 checkout 并发写；不要另起实现 agent。如仓库规则要求独立验收 tab，可用 Herdr 同为 Astra，先停自己的修改，确保不并发写。
- 不改变 live 配置或状态，不读 `.live/`，不操作真实用户会话，不重启用户现有 dev Dispatcher；验收使用隔离 stack。
- 初始已有 `kb/todo.md` 未提交改动，属于用户：不要修改、暂存或提交它。尊重后续出现的其他不属本任务的改动。
- 不处理 KI-05（尚无因果证据）、KI-61（上一轮大量组合未复现）、M4 调度/worktree 功能或 live 迁移。

## 工作方式与提交

先写复现/行为测试再实现，保留失败与通过的证据。依仓库规定完成相关类型检查、测试和浏览器验收，不运行 formatter/style linter。需要改协议时 fixtures/测试先行，再 zod，再生成 schema。数据库迁移先读 Server 保护规则。

可改与三项直接相关的 apps/server、apps/dispatcher、apps/web、apps/e2e 及必要协议文件。各模块提交分开；根配置与 packages/protocol 必须单独提交并说明原因。仅暂存自己改的明确文件，不 push、不 merge。协调者只做只读审查，不替你修代码或跑测试。

截图与日志归档至 `tmp/2026-10-11-non-claude-reliability/`。验收前按项目规则检查 context；结束清理自己启动的 stack、浏览器、子进程（遵循 mac-dev-cleanup 规则，勿伤其他会话）。如果不能验证，保留问题并明确证据边界，不能用假测试或一次重试成功当作修复。

## 完成时

写 `私有归档·2026-10-11-non-claude-reliability.md`：逐项结论、实现取舍、复现及测试命令/结果、截图路径、提交、残留问题、资源清理。你是本次唯一实现者，授权你同步更新 known-issues 中对应条目与计数，已解决删除，部分验证保留剩余范围；不要改 todo 或与本任务无关的 next-up 内容。范围外发现按 kb 门槛记录，勿顺手修复。

全部完成并提交后汇报。无需中途确认普通实现选择；遇到需要用户决定的真阻塞，给协调者明确原因及可选方案。协调者将审阅 commits、总结与证据，必要时交回你补修。
