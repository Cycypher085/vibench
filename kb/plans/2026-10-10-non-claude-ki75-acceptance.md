---
created: 2026-10-10
tags: [codex, acceptance, reliability]
---

# KI-75 默认入口只验收 brief

由唯一实现者 Astra 编写。你是串行验收者，cwd `/Users/alice/Code/vibench`、master。主执行者 context 38%，按用户最新指示暂停产品代码写入直到你验收结束。你只运行验证、在本轮 tmp 写脚本和证据，不修改产品代码、不提交、不启动另一个 agent。先读根 AGENTS、kb/docs/acceptance.md、kb/docs/stack.md、apps/e2e/AGENTS.md、Web 的 AGENTS 与 API 文档，使用 agent-browser skill。

## 目标与完成条件

验收提交 `01d4972`（Codex 精确 allowlist 增加 0.162.1）。真实 Codex 默认 PATH，不加旧版本 shim、不改全局安装。不运行真实 Claude，不改 live 或已有 dev。

- 页面登录、新建隔离仓库项目、创建 Codex Issue，模型目录能列出并选 gpt-6.1-sol / low；描述含首尾空白，预览和原生输入逐字一致。
- 第一回合完成后从页面追加消息，确认完成；正常停止/重启本轮 Dispatcher，核实空闲自动恢复同一原 thread，页面再发消息完成。再结束该会话（或通过 stack down 收尾），确认进程退出。
- 截图手机/桌面、浅/深色，实际查看；核对 Server 快照、observedModel、原生 turn_context / user messages、恢复 thread ID。不得把 pending 截图当 completed。
- 默认 PATH `codex --version` 必须记录；目录响应含 0.162.1。原生直接 stdio 兼容探测已经通过，证据在 `tmp/2026-10-10-non-claude-reliability/native/`（三回合、idle RPC 拒绝、停止/恢复，认证链接已清除），可以复核不必重跑。
- 汇报通过/失败/阻塞、截图、原生核对与清理证据。KI-05 没有解决，不扩大结论。

## 已启动资源归属

唯一已启动的本轮 stack，由主执行者启动，现交给你验收并清理：

- 每条 CLI 都设置 `VIBENCH_STACK_STATE=/Users/alice/Code/vibench/tmp/2026-10-10-non-claude-reliability/stack.json`。
- 启动命令为 `mise exec -- pnpm --dir apps/e2e stack up --codex --logs /Users/alice/Code/vibench/tmp/2026-10-10-non-claude-reliability/stack-logs`，输出 `tmp/2026-10-10-non-claude-reliability/stack-up.log`。
- 自行从 status 读取 URL 和凭据，不输出凭据。启动时 Web 53233、Server 53222，临时根 `/private/var/folders/3n/07t8hb1950j76ryj2whfkc2m0000gn/T/vibench-stack-NRD7FG`，Server PID 18619、Dispatcher PID 18621。以实时 status 为准。
- 本轮尚未创建浏览器、项目或 Issue。你用独立命名浏览器，勿动他人会话。

## 工作与交付

全部证据和脚本放 `tmp/2026-10-10-non-claude-reliability/ki75-acceptance/`。复用历史脚本前核对参数和选择器；无需跑完整 Claude/跨 Agent 套件。遇到产品缺陷保留证据并报告主执行者，不自行改代码。以观察到的状态推进，不盲目重试超时回合。

验收完成先保存原生证据，再对同一 state `stack down`，确认本轮 PID/目录/state 消失、cleanup remaining 为空。关闭你创建的浏览器，依规则运行 mac-dev-cleanup（先核对归属，不能误清他人）。报告 `ki75-acceptance/report.md`，列精确命令、页面及独立证据、实际 agent/model、资源清理情况。不要改共享 kb 清单、根 AGENTS 或本 brief。
