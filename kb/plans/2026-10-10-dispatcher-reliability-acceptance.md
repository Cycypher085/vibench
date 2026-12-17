---
created: 2026-10-10
tags: [dispatcher, codex, acceptance]
---

# Dispatcher 可靠性：只验收委派

执行者：Herdr 新 tab 中的 Codex，只负责验收，不能修改产品代码。目录 `/Users/alice/Code/vibench`，当前 master。由唯一实现者 `dispatcher-reliability` 编写本 brief；协调者负责最终清单，本验收者不编辑清单或提交代码。

先读 AGENTS.md、apps/e2e/AGENTS.md、kb/docs/acceptance.md、stack.md、server-api.md、apps/dispatcher/RELIABILITY.md，以及 agent-browser skill。实现者实机验收前 context 检查为 49%，故按项目规则开只验收 tab。源码当前已提交到 93e2d2c，另有 08fb986 / 8ab22ae / 491b747 / c956e23；启动 stack 时重新编译，不复用旧二进制。

## 目标与完成标准

用隔离 stack、真实 Codex、浏览器验证本轮公共退出/磁盘日志路径。用户明确跳过真实 Claude；不调用任何真实 Claude 会话或 Claude 测试（设施若只 probe --version 可说明）。所有用户业务操作通过浏览器，HTTP GET、原生记录、只读数据库用于独立核对。可以写 tmp 脚本做故障注入和取证，不改产品代码。

1. `stack up --codex`，本轮唯一 state 指向 `tmp/2026-10-10-dispatcher-reliability/acceptance/stack.json`。先查 status，若已有不属于本轮的环境绝不停。
2. 浏览器创建临时仓库项目和 Codex Issue（gpt-6.1-sol / low），发一个短回合，等 completed；核对配置与原生 turn_context，输入首尾空白逐字保留。
3. 同一 Issue 从 UI 发会运行工具约 10 秒的第二条消息；Server kill 后，让 Codex 在断线期间继续产生事件，再 Server start。核对同 thread、最终 completed、事件 seq 连续、条目没有重复。归档 Server 停机期间 outbox 副本作为证据，不读 `.live/`。
4. 空闲时正常 dispatcher stop/start：页面有中断/恢复，原 thread 不变，追加消息仍能完成。退出期间新启动拒绝和并发初始化竞态已有假驱动/真实 WS 回归，不必用随机浏览器时序假称精确竞态验证。
5. 新建独立 Codex Issue，完成首回合，避免上一会话的五分钟自动恢复节流。只对本轮 stack 的 `dispatcher-state/dsp_stack/sessions/<sessionId>.jsonl` 做故障注入：先 rename 原文件为 `.saved`，在原路径建目录，使追加失败（不能删除旧数据）。从 UI 追加短消息触发事件，等 Dispatcher 非零退出、设备离线、Agent 清理。归档日志与页面。恢复文件路径后 dispatcher start，核对 durable prefix、lost 和可见中断/恢复；若自动恢复不发生，核对原因后从 UI 恢复。原 thread 不能换，最终短回合完成。顶层 finally 务必恢复文件路径。明确失败当条事件本身无法保证持久化，不能声称它重发成功。
6. 按需要为新恢复状态截图手机/桌面、浅/深；这是公共可靠性修复而非 UI 改动，不需要跑无关 Storybook 矩阵。截图必须实际查看。
7. 归档原生记录、输入比对、事件/状态审计、截图和本轮脚本；stack down、关闭本轮浏览器、按归属运行 mac-dev-cleanup，并核对 PID/端口/临时目录，保留用户原有 dev、Storybook、live。

## 已决定与边界

- 一名实现者：验收发现产品问题只报告给 `dispatcher-reliability`（w1B:p3F），自己不改代码。
- 不运行真实 Claude、不操作 live、不重启原有 dev dispatcher、不 Docker、不 push、不建分支/worktree。
- 只写 `tmp/2026-10-10-dispatcher-reliability/acceptance/` 下的取证脚本/报告；不要编辑 root 文档、kb/known-issues.md、next-up.md 或任何 tracked 文件。
- 不占用固定 dev 端口，用独立 stack/浏览器 session `dispatcher-reliability-accept`。
- 磁盘/模型/进程故障必须保留失败证据；不要无限重试、不要放宽断言。额度阻塞时报告实际原文和已完成部分。

## 完成后

报告路径 `tmp/2026-10-10-dispatcher-reliability/acceptance/report.md`。逐项列实际运行条件、通过/失败/未验证、截图/原生证据、故障和重启后的可见状态、清理结果。不要提交。通过 Herdr 告知实现者报告路径与关键发现；持续执行到验收或真实阻碍，不等待确认。仅本轮验收者可操作自己的资源。
