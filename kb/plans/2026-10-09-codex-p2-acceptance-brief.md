---
created: 2026-10-09
status: completed
tags: [codex, acceptance]
---

# P2 的 Claude 浏览器回归委托

主 agent 编写此任务说明。执行者在当前 checkout、当前分支做验收，只写 `tmp/2026-10-09-codex-p2/acceptance/` 下的截图和报告，不改代码、不提交其他人的文件。用户的 AGENTS.md 要求主会话上下文超过 30% 时通过 Herdr 新开 tab 验收，因此委托给独立会话。

先读根 AGENTS.md、`apps/e2e/AGENTS.md`、`kb/docs/acceptance.md`、`kb/docs/stack.md`、`kb/plans/2026-10-08-codex-agent-model-selection.md` 的 P2。需要操作浏览器时使用 agent-browser 技能。

目标：在独立临时 stack 按 acceptance 文档完成 Claude 全链路浏览器回归，保留截图、transcript 核对和清理结果。功能范围：直接启动、追加、打断、恢复、提问、Plan 批注与执行、Server/Dispatcher 重启后的 detached 交互。详细记录实际做过的项目，不能把未测的算通过。

主 agent 正在补 Codex 边界与联调。先做阅读和验收脚本准备；只有 `tmp/2026-10-09-codex-p2/ready-for-acceptance` 出现后再启动 stack，主 agent 会在全套测试及类型检查通过后创建它。等待期间可以用短轮询，不要询问用户。独立使用 `VIBENCH_STACK_STATE=/Users/alice/Code/vibench/tmp/2026-10-09-codex-p2/acceptance/stack.json`；所有 stack 命令都带此环境变量，避免与别的会话冲突。使用系统分配端口，不能动 dev 或 live。

不得操作 `.live/`、全局 Codex daemon、其他会话的浏览器或测试进程。发现任何问题写进报告，不自行修代码；主 agent 统一修复。若修复后需重新验收，由主 agent 通知。只对自己创建的 stack 和浏览器做清理，最后运行 `mac-dev-cleanup --only browser --min-age 2`，但不要杀正在工作的其他 session。

完成后把结果写到 `tmp/2026-10-09-codex-p2/acceptance/report.md`，标明覆盖、失败、未覆盖、截图目录、临时 stack 日志、transcript 核对结果、清理结果，并在回复里报路径。无需等待确认，持续完成。

验收已由 gpt-6-astra / high 完成。报告：`tmp/2026-10-09-codex-p2/acceptance/report.md`；第 1–18 步和 61 项 transcript 核对通过，资源已清理。浏览器 stack 为 Node 26.9，固定 Node 24 的自动联调由主会话另行记录。

最终发送竞态修复后，又用 Node 24.18 的独立 stack 补查未登录时重复发送及登录后重试，5 项 transcript 核对通过，截图在 `acceptance/send-race/`，资源已清理。回执晚于错误的顺序由主会话新增的确定性测试复现并守住，浏览器此次未直接重现这一顺序。
