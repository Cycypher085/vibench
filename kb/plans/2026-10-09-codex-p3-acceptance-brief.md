---
created: 2026-10-09
updated: 2026-10-09
status: completed
tags: [codex, acceptance]
---

# P3 验收任务

执行者：herdr 新 tab 中的 Codex gpt-6-astra。当前分支、当前目录 `/Users/alice/Code/vibench`，不创建分支或 worktree。本 brief 由主实现 agent 编写；用户要求执行 `kb/plans/2026-10-08-codex-agent-model-selection.md` P3，并规定上下文超过 30% 必须新 tab 实机验收。

先读根 AGENTS.md、主计划 P3、apps/e2e/AGENTS.md、kb/docs/{acceptance,stack,e2e-scenarios,server-api}.md。浏览器用 agent-browser skill。

## 目标

完成 P3 双 Agent 真实浏览器验收、真实联调和原生 transcript 核对，确认用户通过 UI 选择的 model/effort 确实运行、指定 Plan 版本跨 Agent 原文交接。所有证据归档到 `tmp/2026-10-09-codex-agent-model-selection-p3/acceptance/`。

## 交接时的现状

主 agent 正在完善 Server/Web 及其测试，已通过 Server 617 项测试、类型检查。新 Issue HTTP 接受 agent/model/effort，默认 Claude/claude-opus-5-5/null；新会话需明确模型，模型有 effort 但目录没有 defaultEffort 时要求显式选择。执行接口 POST .../execute 接受覆盖，默认取规划会话快照。恢复/重试保留快照。创建表单、执行弹层已接入。主 agent 会创建 `tmp/2026-10-09-codex-agent-model-selection-p3/ready-for-acceptance` 后才开始实际浏览器验收。在此之前你可以读文档、修 apps/e2e 测试设施。

Claude 2.1.288，本机已登录。旧 P2 inspect 错把没有 tokenSource 的 OAuth 账户判断为未登录，主 agent 已补测试修好，并去掉重复模型 ID；不要改 Dispatcher。Claude supportedModels 不报告 defaultEffort，UI 必须选。Codex 原支持 0.161/0.162。不要切换用户账号或设置。

## 范围

1. 只允许修改 `apps/e2e/` 代码。将 P2 通过直接 SQLite 插入假快照的 startWithAgent 改为使用正式 HTTP PATCH 草稿+start（函数签名可以兼容保留）。e2e Api.createIssue 默认显式 claude model/effort（测试原来依赖 ANTHROPIC_MODEL，现 Server 显式模型覆盖它；保持测试选定 claude-sonnet-5/high）。执行覆盖参数添加到 Api/types。增加真实跨 Agent 执行同一 Issue 的指定 Plan 版本测试/断言，替代 P2 使用独立 Issue 的捷径。所有逻辑改动先写测试。
2. 运行真实 Claude 联调和 Codex 联调。必要时调测试提示词确保真实行为触发，不能放宽断言宣称通过。
3. ready 文件出现后用临时 stack up --codex 从页面验收。按主计划及 acceptance.md 走两种 Agent：创建/选择/草稿编辑、工具输出、追加、打断、恢复/重启、提问、Plan 批注+新版本、Claude→Codex 和 Codex→Claude，至少一种同 Agent 换模型/effort 的执行。模型选择要区分受理和真实运行（从会话观测+原生 transcript 证明）。交接要求同一 Issue 的版本和 previousSessionId/executionSessionId 正确。原文逐字核对。已覆盖的机械回归可引用真实联调，但明确浏览器操作覆盖范围。
4. 截图新增选择相关故事：agent-selector--choose-codex / --offline / --unknown-default，page-issue-form--codex-selection，plan-card 的 ExecuteWithCodex/UnknownPlanningModel（查 index 获取准确 ID），session-configuration--rerouted。手机/桌面、浅/深色批量截图并视觉检查。使用已有 Storybook 或独立空闲端口，不能停用户的进程。

## 不做

不修改 Server/Web/Dispatcher、根配置、共享 kb 文档、next-up 或 known-issues，不提交他人的改动、不 merge/push。发现问题写到验收记录并用 `herdr agent prompt w1B:p2M` 告诉主 agent（如果主 agent 正在工作也可以发进度）。不要自行修其他模块；主 agent 负责修复。

## 完成条件

真实联调通过，UI 验收证据和 transcript 检查齐全；无法完成的项写明准确原因，不把未验收标通过。清理自己所有 stack / 浏览器，执行 mac-dev-cleanup --only browser --min-age 2，确认无遗留进程。不要碰 live 或 `.live/`。不停止用户的 dev 进程。

## 收尾

只提交 apps/e2e 自己的代码。验收结果写到 `tmp/2026-10-09-codex-agent-model-selection-p3/acceptance/report.md`，包含步骤、UI/实际证据、截图路径、测试日志、清理结论、遗留问题。主 agent 根据你的报告同步 kb 并最终提交交付。保持工作直到完成，不停在计划阶段。

## 完成结果

2026-10-09 完成。e2e 设施提交 `c952c12`；Claude 18 项真实业务、普通 stack 10 项、Codex 6 项和隔离专项均通过。Storybook 48 张、实机 43 张截图归档；实机原生核对 35/35，三条执行首条原文严格相等、版本关联和 Issue 默认值正确，产物 3/3。实机发现的固定 Claude 文案已修复并复核，没有确认的遗留产品缺陷。

自动联调临时目录、独立 Storybook、实机 stack 和浏览器均已清理，实机 `cleanup.remaining=[]`，`mac-dev-cleanup --only browser --min-age 2` 返回 `nothing to clean`。完整报告在上述目录的 `report.md`、`report-storybook.md`、`report-real-ui.md`；实现与验收摘要见 P3 会话记录（私有归档 2026-10-09-codex-agent-model-selection-p3.md）。
