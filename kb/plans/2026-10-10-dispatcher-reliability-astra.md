---
created: 2026-10-10
tags:
  - dispatcher
  - reliability
  - herdr
---

# Dispatcher 通用可靠性修复委派

执行者：Herdr 新 tab 中的 Astra（medium）。当前目录 `/Users/alice/Code/vibench`，当前分支 `master`；不建分支或 worktree。本任务由协调 agent 编写，用户要求协调者不做具体代码执行。

先读根 AGENTS.md、apps/dispatcher/AGENTS.md、kb/docs/dispatcher-protocol.md、kb/known-issues.md；涉及 Server、协议或真实验收时再读对应 AGENTS.md 与 kb/docs/acceptance.md、stack.md、e2e-scenarios.md。参考上一轮 私有归档·2026-10-10-non-claude-issues.md，避免重复劳动。

## 目标

按顺序解决 KI-31、KI-23.1、KI-23.2，保证 Dispatcher 退出期间不会启动新会话，运行中的事件日志与缓存有可解释的资源边界，持久化失败不会悄悄降级后丢失数据。先核实当前代码，若条目过时，以复现和测试证据为准。

## 完成标准

- KI-31：退出开始后拒绝新 session.start，包括并发竞态；Server 能正确处理拒绝，不留下虚假运行状态。
- KI-23.1：长时间存活的会话可回收已确认日志；断线期间内存使用有边界。优先从磁盘按需重发或背压，不能通过静默丢事件实现限额。验证压缩、重启、重发顺序、ACK 及未确认数据保留。
- KI-23.2：故障注入覆盖追加、压缩/替换等相关写入失败。明确定义可实现的保证：磁盘完全不可写时不能承诺持久化；不得继续宣称可靠落盘或让 Server 静默认为会话正常。验证失败和重启后的可见状态以及未确认事件处理。
- 每项先有失败测试再修复，保留测试前后结果；跑相关模块测试和类型检查。
- 用隔离环境和真实 Codex 验证关键公共路径，绝不调用真实 Claude。需要浏览器验收时先按根 AGENTS.md 检查 context；超过阈值可按规则另开相同 Astra 验收 tab，但只允许一个写代码的 agent，验收者不得改产品代码。
- 每个模块独立提交；协议、根配置独立提交说明原因；完成后无本任务未提交文件。

## 已决定

| 问题 | 决定与来源 |
| --- | --- |
| 模型 | 用户指定 Astra；按 Herdr skill 用 medium。 |
| 工作方式 | 用户指定新 tab，协调者不执行实现和测试；一个执行者顺序处理。 |
| Claude | 用户暂时无额度，跳过 Claude 专属修复与真实 Claude 验证；公共层仅以假驱动/真实 Codex 验证。不得顺手修 Claude adapter 或启动 Claude 测试。 |
| 优先级 | 协调者选择这三项，因为影响重复中断、资源耗尽及事件丢失。发现方案不合适可提出证据并调整实现，不盲目遵循旧条目的修法。 |

## 范围与约束

- 可修改 apps/dispatcher；必要的 Server 与 packages/protocol 配套变更遵循模块边界和先 fixture/test 后 schema 的规则。不要扩展到 M4 调度、worktree 功能或无关 UI。
- 不读写 `.live/`、不操作 live、不重启用户已有 dev dispatcher、不运行 Docker、不 push、不使用 git clean/stash --all。
- 正在运行的旧 Herdr agent 保持闲置；不主动派新实现者。若需要验收 tab，使用 Herdr，保持用户焦点。
- 根文档、kb/known-issues.md、kb/next-up.md 由协调者统一收尾，执行者不要编辑。可修改相关模块文档，创建自己的 session 总结。
- 不掩盖未验证部分；如果某项公共改动实质必须依赖 Claude 才能验证，将具体阻碍写入总结并通知协调者，不耗用 Claude 额度。
- 仅 git add 自己改动的文件；不要格式化或运行风格 linter。

## 完成后

写 `私有归档·2026-10-10-dispatcher-reliability-astra.md`（按 kb skill），列出每项问题、最终行为、实现选择、测试与真实 Codex 证据、提交、残余限制；明确哪些 known issue 可以删除、哪些只可缩小范围。新发现且超出范围的问题也放在总结，协调者决定如何更新清单。

截图、日志、脚本归档 `tmp/2026-10-10-dispatcher-reliability/`，清理自己启动的 stack、浏览器和其他测试进程，保留已有环境。完成后在最终回复列出结果、提交和总结路径。持续执行到上述标准满足，不在计划或测试后停下等待确认。
