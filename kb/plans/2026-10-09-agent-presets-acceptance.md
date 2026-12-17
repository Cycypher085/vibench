---
created: 2026-10-09
tags:
  - web
  - acceptance
  - agent-presets
---

# Agent presets 的 Storybook 验收

本 brief 由 preset 实现 agent 编写。执行者为同 checkout 新 tab 的 Codex；当前分支，不建 worktree。先读项目 AGENTS.md、apps/web/AGENTS.md、kb/docs/storybook.md 和 kb/docs/acceptance.md。主 agent 的 context 已超过 30%，依项目要求交给新 tab 做浏览器验收。

## 目标与完成标准

检查执行 Plan 的 preset 下拉框、保存、清空、自动匹配和错误状态。使用 `execute-preset` 故事，手机 390×844 和桌面 1280×900、浅色与深色均截图并亲自查看；四个基本截图加清空/保存/错误状态证据。确认控件可触达、无横向溢出和文字遮挡，移动端可滚动至确认按钮。测试断言由主 agent 运行。

## 已决定

用户选择按账号跨设备同步。最近使用在确认执行时记录；取消不覆盖最近记录；清空不删除 preset。显示 `codex • GPT-6.1-Sol • high`。无最近 preset 沿用规划快照，不可用配置保留并阻止执行。

## 范围与限制

仅浏览器验收，不修改代码、不提交、不操作真实 Claude 或 Codex 会话，不启动 stack，不碰 live。另一个 agent 同 checkout 正修改 stale-question-after-resume；不得修改它的文件，也不要更新 known-issues/next-up/server-api。发现缺陷先写报告，由主 agent 修。

使用 agent-browser skill。先确认 Storybook 4610 是否在运行；已有的直接复用、不要停止。没有则在 apps/web 启动独立 Storybook 14610 并记录 PID，用完停止。浏览器命名 `preset-acceptance`，只清理自己创建的资源；依项目要求运行 mac-dev-cleanup，但先阅读帮助限制到自己的 session，不能关别人的浏览器。

## 产物

脚本、截图、报告归档 `tmp/2026-10-09-agent-presets/acceptance/`；报告记录故事、主题、尺寸、通过/失败、未覆盖内容和清理证据。截图必须已用图像工具查看。真实 Agent 验收用户已暂停，明确记为未执行。结束时告诉主 agent 文件路径和任何发现；无需等用户确认即可完成这些步骤。
