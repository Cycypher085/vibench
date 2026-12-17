---
created: 2026-10-10
tags: [acceptance, codex, known-issues]
---

# 非 Claude 修复的独立验收

本 brief 由唯一代码执行者 Astra 编写。验收者在当前 master、当前目录工作，只验收不修改产品代码、不提交；主执行者继续调查 KI-05 并维护全部 kb。用户授权跳过所有 Claude 特定修复和真实 Claude 调用。主执行者 context 34%，依 AGENTS.md 开独立 Herdr tab。

先读 AGENTS.md、apps/web/AGENTS.md、apps/e2e/AGENTS.md、kb/docs/storybook.md、kb/docs/acceptance.md、kb/docs/stack.md，按需使用 agent-browser、envops。主计划为 `kb/plans/2026-10-10-non-claude-issues-astra.md`。

## 验收目标

- KI-06：新 Codex session_ended 独立保留 errorMessage / errorDetail；Web 恢复后显示旧原因。故事 `session-register--saved-failure-after-resume`、`--historical-failure`、`--codex-failure-reason`、`--failure-without-reason`。历史字段不回填，Claude adapter 未修改，不宣称整个 KI-06 关闭。
- KI-54：`session-desk--resume-pending-starting` 在恢复请求 pending、推送 starting 后，输入原文保留且发送禁用；Ctrl/Meta Enter 不重复发送。`--resume-failure-keeps-input` 覆盖失败原文保留。
- KI-61：`page-issue--long-reply-followed-by-end` 与 `--long-reply-while-reading`。当前代码下两故事通过（没有改 Register 滚动代码），尚未复现历史缺陷。独立检视实际视口、末尾是否在 desk 上方、上滑位置保留。必要时用临时浏览器脚本扩展 0/16/50/100ms 间隔、长文本与新条目；不要修改产品/故事代码。有缺口详细反馈，不无证据声称修复。
- 用独立纯 Codex stack 在浏览器走一次创建、发消息、结束/恢复，核对原生记录；可以运行 `VIBENCH_SKIP_CLAUDE_E2E=1 VIBENCH_CODEX_E2E=1 mise exec -- pnpm e2e`（apps/e2e），但 e2e 不能替代浏览器验收。完全禁止真实 Claude。若 startup routing timeout 再现，保留首次错误，不以重试成功证明修好。

## 约束

- 只允许在 `tmp/2026-10-10-non-claude-issues/acceptance/` 创建脚本、截图、报告；不编辑 kb、产品源码、测试、用户配置，不升级 Codex，不操作 live 或用户 Dispatcher。
- 使用独立 VIBENCH_STACK_STATE，端口由 stack 分配。Storybook 若已有可复用，否则独立空闲端口。自己的服务用完停，原有服务保留。按实际归属清理浏览器并使用 mac-dev-cleanup。
- 截图至少手机浅/深色；KI-61 增加桌面。使用故事实际 play 后状态，读截图，不仅保存。
- 无需等待确认，完成范围内验收后报告：命令/结果、截图路径、原生证据、是否复现、资源清理；不编造通过。临时报告保存在上述 acceptance 目录，向主执行者回报摘要。主执行者负责改代码、统一文档和提交。
