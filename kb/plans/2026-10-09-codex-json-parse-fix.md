---
created: 2026-10-09
status: completed
tags:
  - codex
  - bugfix
  - dispatcher
---

# 修复 Codex 工具输出 JSON 解析失败

完成记录：修复总结（私有归档 2026-10-09-codex-json-parse-fix.md）。代码提交 `4acd711`；未重启现有 dev / live，原失败会话仍留给用户恢复。

执行者：Herdr 新 tab 的 Astra（gpt-6-astra / medium）。简报由排查会话的主 Agent 编写。用户已明确要求 Astra 修复，不需要再确认是否开始。在 `/Users/alice/Code/vibench` 当前 master 分支工作，不创建分支或 worktree，不切分支。先读根 AGENTS.md、apps/dispatcher/AGENTS.md、kb/docs/dispatcher-protocol.md、kb/docs/server-cli.md、kb/docs/acceptance.md。使用 /kb 管理相关记录。

## 背景与证据

用户通过 dev Web 执行 Issue `iss_01M3P6E5S9P4GR9WPABGN1N5W2` 的看板 Plan，选择 Codex `gpt-6.1-sol / high`。规划会话已结束，执行会话为 `ses_01M4FRBBXJ82QVBF7FPFZP9TCW`，原生 thread 为 `01a11f85-bb51-73a0-b71a-19db24a48d23`。

2026-10-09 15:18（北京时间），用户短暂切到旧 master 再合并 codex-integration，旧 Server 协议 v3 拒绝新版 Dispatcher，Dispatcher fatal 退出。此问题单独记录在 kb/known-issues.md，不是本次主要修复对象。

15:22 主 Agent 应用户要求启动 dev Dispatcher，原 thread 自动恢复成功，配置未变。原问题 `item/tool/requestUserInput` 为 `isBlocking:false`，仍保留 pending/detached；Server 因而发送了自动 `Continue.`。用户没有重提回答或点击打断。

15:23:14，Codex 刚开始读取多份文件时再次失败。Server 保存的真正 errorMessage 是 **`JSON Parse error: Unterminated string`**，exitCode 为 0。Dispatcher 持续在线，只有 Codex 子进程结束。

- `apps/dispatcher/src/agents/codex/transport.ts` 使用 node:child_process 和 node:readline，line 回调中把 `JSON.parse(line)` 与 `receive()` 一起包在 try/catch；失败会主动 close Codex。所以目前尚不能断言是 readline、发送端损坏还是 receive 内部异常，必须复现找证据。
- 最后保存的原始事件 seq 65 是约 29 KB 的 completed commandExecution；seq 66 是失败结束。原生 transcript 同时有约 56 KB 的另一个工具结果，随后还有其他并发命令输出。
- 原生记录中的 `aborted by user` 和 `turn_aborted` 与清理时间一致，不代表用户操作。
- errorDetail 附带的是启动阶段的 stderr：service_name 不被识别和 model directory refresh timeout。它们发生在恢复成功之前，不应被当成 JSON 解析失败的根因。截图 UI 突出了 stderr 而没突出真实 errorMessage，此展示问题可另行记录，不要扩大为界面重构。
- 本次未保存出错的原始 stdio 行，不得伪称已确认传输分片根因。

取证命令（apps/server 下，只读）：

```bash
pnpm session:inspect ses_01M4FRBBXJ82QVBF7FPFZP9TCW
pnpm session:inspect ses_01M4FRBBXJ82QVBF7FPFZP9TCW events --tail 12 --max 1200
pnpm session:inspect ses_01M4FRBBXJ82QVBF7FPFZP9TCW transcript --tail 10 --max 1200
```

原生记录路径：`/Users/alice/.codex/sessions/2026/10/09/rollout-2026-10-09T15-17-00-01a11f85-bb51-73a0-b71a-19db24a48d23.jsonl`。不要复制或打印凭据。dev 日志可用 `process-compose -p 4629 process logs dispatcher -n 30`，Server/Web/Dispatcher 当前均运行中，用户的目标会话 failed。其他会话可能还活着。

## 目标与完成标准

定位并修复导致有效 Codex 工具输出变成 JSON 解析失败的问题，保留原有非法输出的明确失败与进程清理语义。先写可在旧实现失败的回归测试，再修复，并给出失败前后证据。覆盖实际相关的大帧、跨 chunk、UTF-8、并发输出情形，避免只写镜像实现的测试。

完成应有：可复现根因、回归测试通过、Dispatcher 相关测试及类型检查通过、按项目文档完成必要的编译产物和真实隔离验收。不能用生产会话做复现实验；如果原始原因无法复现，要明确说明已证实和未证实部分，不能用吞掉 JSON 异常来宣布修复。

## 范围与约束

- 主要修改 apps/dispatcher 的传输实现及测试，必要时增加不泄露原始内容的错误诊断。协议定义不应因本地 framing 修复而改动。
- 不修复看板业务，不替用户回答分支问题，不恢复或重新执行用户的目标 Plan。修复后原会话的恢复留给用户与主 Agent。
- 不停止、重启 live，不读 .live；不重启现有 dev Dispatcher（会影响其他会话）。验收用隔离环境，结束清理自己启动的进程。
- 不切分支：这次正是切换运行服务所在工作区导致首次故障。其他 Herdr agent 当前空闲，主 Agent 在交接后不并行改代码；若发现新并发改动先协调，不覆盖。
- 测试使用 Bun，依赖使用 pnpm，遵守 TDD 与仓库验收规则，不主动跑 formatter/linter。复杂临时脚本先写入项目 tmp/ 再执行。
- 仅提交自己的文件；各模块分别提交，根配置和协议若确需改动另行提交并写明原因。不要 merge/push。
- kb/known-issues.md、kb/next-up.md 和根 AGENTS.md 留给主 Agent 更新；额外发现写到本次总结中。

## 完成后

提交代码，使用 /kb 写总结到 `私有归档·2026-10-09-codex-json-parse-fix.md`，包括根因、测试与真实验收结果、提交号、未解决风险和原会话下一步恢复方法。截图及诊断归档在 `tmp/2026-10-09-codex-json-parse-fix/`。最终向用户用中文汇报；常规实现与验证自主推进直到完成。
