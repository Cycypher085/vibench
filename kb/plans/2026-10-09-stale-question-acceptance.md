---
created: 2026-10-09
status: completed-offline
tags: [questions, acceptance]
---

# 旧提问失效：独立 Storybook 验收 brief

已完成：独立 Codex tab 验证全部 20 个视口/主题组合及复制成功、拒绝路径，归档 23 张截图与同名 snapshot。自己启动的浏览器和 Storybook 已清理。结果见 `tmp/2026-10-09-stale-question-after-resume/findings.md`；真实 Agent 验收仍按用户要求暂停。

主 Agent 编写；执行者为独立 Codex 验收 tab。工作目录 `/Users/alice/Code/vibench`，当前分支，不建 worktree。先读根 AGENTS.md、apps/web/AGENTS.md、kb/docs/storybook.md、kb/docs/acceptance.md，并使用 agent-browser 技能。

## 目标与完成标准

验证 `session-question-card` 下 `continued-with-draft`、`continued-while-sending`、`continued-missed-push`、`continued-saved-submission` 和仍等待的 `detached` 故事。手机 390×844 与桌面 1280×900、浅色与深色，DPR 2；至少草稿失效故事四种组合。看图确认只读、无溢出、草稿和复制按钮可用。复制权限不允许时须有手动复制说明。截图和同名 snapshot 保存到 `tmp/2026-10-09-stale-question-after-resume/`，写 findings.md 和截图索引。

## 已决定与限制

- 用户暂停真实 Claude 验收：绝不启动 Claude/Codex 真实会话，不跑 e2e，不操作 dev/live 会话。
- 只做 Storybook 截图与验证，不编辑产品代码、共享 kb、AGENTS.md，不提交别人的改动。发现问题写 findings.md 通知主 Agent。
- Preset Agent 同 checkout 并行。可直接复用已运行的 Storybook 4610；若不可用，在独立端口 14611 启动仅 Storybook（不要启动 process-compose 全组）。不得停止别人已有进程。
- 使用专属 agent-browser session `stale-question-acceptance`，用完关闭；运行 mac-dev-cleanup --only browser --min-age 2 前检查其他会话，避免影响 Preset 验收。自己启动的 Storybook 必须清理。
- 已有故事 play 会自动执行，等待期望状态后再截图；必须用图像查看工具实际看图。
- 测试断言由主 Agent 负责，截图验收不声称真实 Agent 行为已验证。完成后写明真实验收仍暂停，并通知主 Agent 证据目录和结论。
