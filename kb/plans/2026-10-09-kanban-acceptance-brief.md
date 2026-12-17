---
created: 2026-10-09
tags: [kanban, acceptance]
---

# 看板验收任务

执行者：新的 Codex，在 `/Users/alice/Code/vibench` 的 master，沿用当前 checkout，不开分支或 worktree。先读根 AGENTS.md、apps/web/AGENTS.md、apps/web/DESIGN.md、kb/docs/storybook.md、kb/docs/acceptance.md、kb/docs/stack.md、apps/e2e/AGENTS.md。使用 agent-browser skill。这是主会话根据用户计划写的验收 brief；实现已提交，主会话负责代码修复和 kb 收尾。

目标：用截图和真实 Claude 证明看板、移动启动、类别状态说明及既有会话行为可用，最后清理自己启动的资源。

已知：当前 master 的 `ab04460` 含 Web，看板有 12 个故事，说明组件 2 个。Web 全部 660 测试通过，typecheck 全仓库通过；根 pnpm test 正在跑，结果在 tmp/tests-kanban.log。Server 632 测试通过。dev 组在主任务开始前就在运行，不可停止它或重启 dispatcher；storybook 当时是 Completed，可以启动它，用完仅停自己启动的 storybook。迁移已有备份，原 dev 数据 17 个 draft → backlog、2 个 running → in_progress，原行完整保留，正式 dev 迁移完成。

完成条件与范围：

1. 确认根 pnpm test 完成且成功（无需重复整组），执行 `apps/e2e` 的 `pnpm e2e`，日志归档。若失败，写明实际错误与证据。
2. Storybook 用 390×844 各截亮、暗两色：`page-board` 全部新故事、`enum-info` 两个故事、`page-issue--category-and-status`、`page-project--issues` 和 `page-project--open-board`。截图在用户指定的 `tmp/2026-09-30-kanban/`。另补看板宽屏一组，实际用 view_image 检查截图，检查无阴影、横向列露边、说明和卡片无溢出。stories 的 play 自动操作，用 index.json 找真实 id。
3. dev 浏览器 http://127.0.0.1:4621 登录 dev / vibench-dev，看已有 Issue 分类是否正确。新建一个验收草稿，描述只要求“不要修改任何文件，不要调用工具或提问，只回复：看板验收完成。”，agent 保持 Claude。通过页面的拖拽（键盘可用）Backlog → To Do → In Progress，确认是真实 Claude 会话且回复出现；点 Issue 页看类别、状态及两组说明。不要启动用户已有草稿或修改已有 Issue。验收自己的 Issue 可保留，记录 ID。
4. 用 `apps/e2e` 的 `pnpm stack` 做 kb/docs/acceptance.md 规定的完整受影响走查：这次更改会话状态写入和启动路径，因此按会话逻辑行做全部步骤（1–18），有证据表、截图和 check-transcripts 结果。只操作临时仓库和自己 stack 的 dispatcher/server。可运行脚本辅助，但必须落脚本文件到 tmp/，交互仍需经过页面；不要跳过需要真实 Agent 的项目。若已有真实实验限制造成不符，具体记录，不把未做当通过。
5. stack down、status、残留进程与会话目录确认，关闭自己的 agent-browser sessions，并 mac-dev-cleanup --only browser --min-age 2；原先 dev 组保留。

不改源代码、不要提交，不改 AGENTS、kb 的 living files 或会话总结。发现本次问题，写到 `tmp/2026-09-30-kanban/findings.md` 并用 `herdr agent prompt` 通知主 pane；主 pane 可通过 `herdr agent list` 查询，本任务主会话 session 是 `01a11f85-bb51-73a0-b71a-19db24a48d23`。主会话等待验收结论后修复，避免双方同时写文件。

结束时把完成结果写进 `tmp/2026-09-30-kanban/acceptance.md`：测试命令与结果、每步看到的和实际核对结果、截图名、自己启停了哪些资源、发现与未完成项。证据必须可核验；失败时继续有用的独立验收，不默认停下来索要许可。最终回复路径及结论。
