---
created: 2026-10-10
tags:
  - known-issues
  - codex
  - delegation
---

# 非 Claude 已知问题修复任务

执行者：Herdr 新 tab 的 Astra（medium）。目录 `/Users/alice/Code/vibench`，当前分支 master，不建分支或 worktree。协调者编写本 brief，只做调度、文档及成果检查，不执行具体代码和测试。

先读根 AGENTS.md、kb/known-issues.md、kb/reviews/2026-10-09-known-issues-decisions.md、相关模块 AGENTS.md，以及各模块要求的文档。维护 kb 时使用 kb skill。

## 目标

顺序处理 KI-05、KI-06、KI-54、KI-61，优先完成可确定复现的后三项，再集中调查 KI-05。这些问题影响 Codex 启动、错误诊断、消息重复发送和时间线可读性。历史条目可能过时，先核实再动手。

## 完成条件

- KI-06：新生成的失败历史独立保留真实 message/detail；会话恢复后仍准确显示；不把当前错误套给历史，也不伪造旧数据。相关 Server 回归和 Web 故事通过。
- KI-54：恢复请求未完成时，状态切为 starting 也不能通过按钮或快捷键重复发送同一消息；失败仍保留用户输入。用通用或 Codex 故事验证。
- KI-61：长回复之后紧跟新条目能保持末尾可见；用户主动上滑阅读时不会被强拉回末尾。先用故事复现，再截图验收。
- KI-05：核实本机 Codex 启动方式和自动升级机制，查证是否有受支持的参数/env 禁用升级。证据充分时修复并做纯 Codex 验证；无法确认根因则保留问题，记录证据和未解决点，不以重试成功关闭，也不要无依据增加超时或重试。
- 所有实际改动按模块分别提交；报告测试结果、截图目录、提交 SHA、仍存在的限制。已解决问题从清单删除并更新数量。

## 已作决定

| 问题 | 决定及来源 |
| --- | --- |
| 执行方式 | 用户要求 Herdr 新 tab、Astra，协调者不做具体代码执行 |
| Claude | 用户明确暂时无额度；跳过所有 Claude 特定修复和真实 Claude 调用，不运行会隐式调用 Claude 的测试 |
| 范围 | 协调者选择以上四项；KI-54/61 是 Agent 无关 Web 行为，使用 Codex 故事，不修改 Claude 专属路径 |
| 仓库 | 当前 checkout 顺序工作，仅一名代码执行者；不 push、不 merge、不切分支 |

## 工作方式与限制

- Bug 修复先写失败回归测试，再实现。Web 使用 Storybook 加断言和截图，读 apps/web 的指南及相关 skill；不为看某种状态去用户数据造故障。
- 修改 Server 会话或 Dispatcher 时读 acceptance.md，并仅用隔离的纯 Codex 验收。已有 `VIBENCH_SKIP_CLAUDE_E2E=1 VIBENCH_CODEX_E2E=1` 路径可参考 私有归档·2026-10-09-skip-claude-e2e.md。不得将未执行的 Claude 验收写成通过。
- 开始实机验收前执行 agent-inspect-session.sh；若 context 超过 30%，按 AGENTS.md 使用 herdr 开同 Agent 新 tab 验收，无额外 model/effort 参数。验收 agent 仅验收，不并行修改代码。
- 不操作 live、不读 .live/、不停止或重启用户 Dispatcher，不升级用户全局 Codex。涉及 env 文件必须用 envops。保持用户原有服务。
- 只修改相关模块以及必要的 kb 文档。根配置和 protocol 如确需修改，独立提交且说明原因。git add 只点名自己的文件。
- 发现超范围问题记录证据到总结；确实影响使用且待处理的按 kb skill 入 known issues，不扩展到 M4 调度等功能。
- 不要为已授权工作再次询问，持续做到上述标准。确实阻塞则完整说明证据，不虚报完成。

## 收尾

- 截图和日志归档 `tmp/2026-10-10-non-claude-issues/`。
- 你是唯一执行者，授权你在收尾统一维护 kb/known-issues.md（删除已解决条目、更新统计），写 `私有归档·2026-10-10-non-claude-issues.md`，协调者期间不编辑这些文件。
- 总结写明各项最终决定、测试命令及结果、红绿证据、截图、遗留问题、提交 SHA。未解决的 KI-05 保留，列出后续所需证据。
- 清理自己启动的 stack、浏览器等资源；用 mac-dev-cleanup 按实际范围清理，不能关闭其他会话资源。
- 完成后提交并报告，由协调者检查成果。
