---
created: 2026-10-11
tags:
  - reliability
  - acceptance
  - codex
---

# 非 Claude 可靠性独立验收

实现者 `reliability-astra` 编写本 brief。由新的 Herdr Astra 验收 tab 在 `/Users/alice/Code/vibench` 当前 master 执行；实现者在此期间暂停修改和验收，只做协调、只读审查。用户明确要求 context >30% 后独立验收，本轮实现者已测得 48%。不要再将“唯一实现者”解释为豁免。

开始先读根 AGENTS.md、原 brief `kb/plans/2026-10-11-non-claude-reliability.md`、模块 AGENTS.md、`kb/docs/acceptance.md`、`stack.md`、`storybook.md`、`server-api.md`、`dispatcher-protocol.md`。用 agent-browser 技能截图；本机默认 Node 可能不符，命令前用 mise exec。

## 目标与完成标准

1. KI-18：检查实现及复现证据，运行必要的逻辑/故事/类型检查；独立截图并看图。使用隔离真实 Codex stack 确认断线补齐更新和新增记录、没有重复、页面不需刷新；不要为了造 interrupt.error 而修改真实 Server 数据，该特定错误在故事验证。
2. KI-28：确认新测试覆盖真实 Bun Connection 的 pong 与静默超时，耗时约 2 秒，清理 socket。类型检查已过；可再定向运行。无需启动任何 Agent 验此项。
3. KI-14.4：用隔离真实 Server + 编译 Dispatcher + 真实 Codex，验证 Server 不可达时 Dispatcher SIGTERM 产生 shutdown 事件并留在 state_dir，重启重发到 Server，原 thread 恢复。逐字核对用户输入、seq/payload、恢复次数与执行产物，证明不丢内容、不重复执行。建议同时建立已完成空闲会话和正在工具工作的会话，一次停机验证两个分支；只验证一种也必须明确边界。保留可复用 tmp 脚本、原生记录、停机期间 outbox 副本、恢复后 API 事件和清理结果。结束后实现者决定如何提升为版本管理内的自动场景。

## 已提交实现

- `8c12ec3` Web：去掉猜测哪些条目还能变化的 catchUpCursor；每次 ready 从最新页向前读（200 条/页），到缓存最早条目停止，合并而非替换。读取跨重连则重试；同一会话重连合并；读取期间的推送在相同 updatedAt 时优先。
- `15db3e5` Dispatcher：原始 HTTP upgrade / WebSocket 测试对端可不回应 pong，使用真实 Bun Connection、真实短时钟；正常 pong 超过两次静默限时仍不断，停 pong 后重连，再恢复。
- `322e538` e2e：设置 `VIBENCH_SKIP_CLAUDE_E2E=1` 时，启动 Dispatcher 强制将 Claude 路径指向临时目录不存在的 claude-disabled，连 hello 的 `claude --version` 探测也不能执行真实 Claude。新增失败→通过的设施测试。

## 边界与已决定事项

- 严格禁止启动真实 Claude，包括 CLI 版本探测。所有 stack/e2e 启动都显式设置 `VIBENCH_SKIP_CLAUDE_E2E=1`；需要 Codex 再加 `VIBENCH_CODEX_E2E=1`。不要运行未筛选的真实套件。
- `kb/todo.md` 是用户已有未提交改动，绝不修改、暂存、提交。其他人后来出现的改动也要保护。
- 不读 `.live/`，不改变 live，不重启任何已有 dev Dispatcher，不使用用户已有 stack state。
- 不改产品源码、不修缺陷、不提交代码。只可在 `tmp/2026-10-11-non-claude-reliability/acceptance/` 新增脚本和证据；发现失败记录清楚交回实现者。不要改 kb 共享文档，最终由实现者更新。
- 不另起实现/验收 agent。无需询问普通验收选择，真阻塞才汇报。

## 测试现状与待审查风险

归档目录 `tmp/2026-10-11-non-claude-reliability/`：

- `ki18-red.log`：旧实现已证明 interrupt.error 和跨 ready 的首次/向上翻页读取失败。
- `ki18-green.log`：逻辑定向通过（之后又加了 afterReady 的旧请求失败时重试处理，需最终复验）。
- `web-tests.log`：699 通过，唯一失败为新增故事使用了错误的测试数据类型；已改为字符串，不是产品缺陷。
- `ki18-story-green.log`：修正数据后新故事通过。
- `web-tests-final.log`：第二次完整 Web 测试已启动，交接时尚未读取最终结果。只需查看结果，失败按范围定向复验。
- Web typecheck 在修正测试 items 数组类型后通过。Dispatcher typecheck 在 raw peer socket 类型改为 Duplex 后通过。
- `ki28.log`：2 pass / 0 fail，真实测试约 1.85 秒。
- `no-claude-red.log`、`no-claude-green.log`：严格跳过 Claude 的设施测试先失败后通过。
- 实现者此前已启动截图脚本 `screenshots.mjs`，四张 `ki18-{390,1280}-{light,dark}.png` 和同名 txt 已生成，但未看图；不算完成独立验收。独立验收请自行重拍/看图，新文件放 acceptance/。

协调审查明确要求：长会话/重复重连请求上界、旧响应不能覆盖新推送、同 updatedAt、补齐中又重连、向上翻页范围保留。当前正常稳定一轮请求数为 max(1, ceil((已加载条目+本次最新页快照前漏掉的新增条目)/200))，最后一页可能多读最多199条更早数据但不合并它们；按 before 向前，持续新增不能延长此轮。不是变化日志，完整载入一万条会每轮重读约50页，这是明确代价。多次连接更换会放弃/重读旧请求，同会话不并发多条扫描，不能承诺任意次数断网下固定总请求数。

实现者尚未补充的审查点：storeItem 原有行为允许推送旧于已加载范围的条目，这可能扩展最早ID并扩大补齐范围；应评估是否需要修复。旧请求 reject 后紧接再次 ready 的分支已在 afterReady 处理但未专门加测试。不要替实现者修复，反馈证据即可。

## 资源归属与验收设施

- 实现者启动的 Storybook 在 `http://127.0.0.1:14610`，PID 当时为 pnpm 5925 / Storybook 5999（退出前重新核对命令和端口），日志 `storybook.log`。4610 未有响应；14610 可复用，验收完由你停掉。不要使用 process-compose down。
- 先前截图浏览器 session `ki18-20261011`，脚本末尾已 close；你使用新唯一 session。清理命令按 acceptance.md 保护其他会话，不要批量误杀。
- 实现者尚未启动真实 stack，也没有跑真实 Codex。
- 新 stack 使用独立 state，例如 `$OUT/acceptance/stack.json`（OUT 为本轮归档绝对路径）；启动前 status，无环境才 up。所有控制命令保持同一 state，日志放 acceptance/logs。
- `pnpm stack up --codex` 使用隔离 CODEX_HOME，认证只以符号链接复用。`apps/e2e/src/stack.ts` 的 Stack 类也可嵌入脚本并通过 `state()` 获取临时根、URL/PID。`stopDispatcher('SIGTERM')` 在 Server 不在线时会额外等待离线检查10秒；这是设施行为，不是 shutdown ack 的5秒。
- outbox 路径 `<stack.root>/dispatcher-state/dsp_stack/sessions/<sessionId>.jsonl`；格式 `t:event` 的每行即完整协议事件，`t:ack` 是确认。拷贝 shutdown 后原文件再启动任一进程，防止重发后被删除。
- `Stack.killServer()`、`startServer()`、`stopDispatcher()`、`startDispatcher('normal')` 可编排；浏览器创建/启动/发消息走 UI，自动场景可用 HTTP，报告分别列明。
- 输入可先让空闲任务写一次 marker 并完成；工作中任务先向 executions.txt append 一行再 sleep，指示中断后不要重跑命令，只继续报告完成。停机前用工具事件和产物确认真正开跑；不要以 sleep 等固定时长猜测。
- 重放独立核对：保存停机前 lastSeq、outbox shutdown seq 和 payload，Server 回来后同 seq/payload 唯一；恢复后 agentSessionId 不变、配置不变，session.started resumed，working 仅一条 auto_resume Continue，idle 没有自动输入；用户提示原生只出现一次，append 产物恰一行。原生 JSONL 含 environment_context 的 user 消息，筛真实 user.text，勿误判。
- 范围只有 Codex，不宣称 Claude 的 shutdown 路径通过。用户许可跳过 Claude 剩余验证。

## 完成后

写 `tmp/2026-10-11-non-claude-reliability/acceptance/report.md`，逐项结论、命令退出码/结果、运行时、截图与原生/outbox证据、请求量观察、范围边界、失败原因和清理证明。全部自建资源清理后报告；如产品缺陷阻塞，可先保存证据并交回，不自行修产品代码。实现者之后完成必要修复、可复用场景、kb 文档和提交。
