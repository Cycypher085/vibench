---
created: 2026-10-20
tags:
  - research
  - claude
  - agent-sdk
  - usage-limit
  - auto-continue
---

# Claude 额度用完后自动继续：Claude Code 的做法与 Vibench 的方向

起因：dev 的 Issue `iss_01M3R8VF5NR6Y5CCE2YY21PB6N`（会话 `ses_01M5C86Z4YXEWBPYVHNR2NQYHN`，plan mode）16:54 撞到额度，回合以 `You've hit your session limit · resets 5pm (Asia/Singapore)` 结束。17:00 额度重置后会话没有继续。直接用 Claude Code 时，它会在重置后自己接着做。本记录查清这个机制，以及通过 Agent SDK 调用时该怎么做。已登记为 [KI-84](../known-issues.md)。

## 结论

- 交互式 Claude Code 在重置后自己补发一条继续消息。这个定时器在终端界面里，SDK 的 stream-json 模式没有它，也没有选项能打开。
- SDK 给出的事件足够让 Server 自己做：认出撞限、拿到重置时间、到点发同一条消息。
- 用户已确定：加一个"等待额度"状态；重置超过 24 小时的不自动等；把 `origin: auto-continuation` 传给 claude 先不做（记在 `kb/todo.md`）。

## 1. 交互式 Claude Code 怎么做

本机 `~/.claude/projects` 里有 31 份会话记录出现过 "hit your session limit"。交互式的（`entrypoint: cli`）都是同一个过程：

1. 撞限时写一条 `system/informational`：`Usage limit reached · continuing automatically at 10pm · esc to cancel`。
2. 到点时先写 `Usage limit reset · continuing automatically`，再入队一条用户消息，带 `isMeta: true`、`origin: {kind: "auto-continuation"}`，原文是：

   > Your claude.ai usage limit has reset. Continue the task you were working on when the limit was reached; do not repeat work that is already complete.

| 会话记录 | 重置时间 | 实际发出 |
|---|---|---|
| `-Users-alice-Code-reference-app/990639d7…` | 10-05 22:00 | 22:01:40 |
| `-Users-alice-Code-demo-app/067eef55…` | 10-05 17:00 | 17:00:50 |
| `-Users-alice-Code-vibench/4e370533…` | 10-12 16:00 | 16:01:23 |
| `-Users-alice-Code-example-config/6be1a78f…` | 10-15 15:40 | 15:41:03 |

claude 2.1.300 二进制里的实现（从压缩后的代码读出，名字是混淆过的，细节以行为为准）：

- **何时发**：重置时间加 30–90 秒随机延迟；界面里一个每 30 秒走一次的定时器到点发出，所以实际晚 50–120 秒。
- **再次撞限**：继续的回合又撞限时，按新的重置时间再等，至少隔 1 分钟、第二次 5 分钟；连续 2 次后停止，提示用户。
- **睡过重置**：两次检查之间隔了 30 分钟以上（机器睡眠），不自动发，改为提示"按回车继续"。
- **取消**：esc、ctrl-c、用户自己发消息（接管，接管的回合再撞限会重新等）、`/clear`、`--resume` 切换、进程退出、会话转到后台。转到后台的实例：`-Users-alice-Code-vocalflow-mac/9c1b9494…` 带 `sessionKind: "bg"`，没有继续。
- **前提**：claude.ai 订阅（不是按量计费）；重置在 24 小时以内；撞的限额和当前模型相关。
- **提前恢复**：额度在重置前就能用了（例如开了额外用量），提前发一条措辞略有不同的消息（`Your claude.ai usage is available again before the usage-limit reset. …`）。
- 对模型来说，`auto-continuation` 的消息和用户消息的框架相同，没有外加包装。`isMeta` 让它在 Claude Code 自己的界面里不显示成用户说的话。

## 2. 为什么 SDK 模式没有

- 到点检查的定时器写在交互界面的组件里，stream-json 模式不渲染这个界面，定时器从不运行。
- SDK 类型里的 `autoContinueAtUsageLimit` 是设置项，只决定交互界面的提示框是自动等还是让用户选，在 SDK 模式下不起作用。
- 实例：SDK 启动的会话（`entrypoint: sdk-ts`、`sdk-cli`）都没有继续过。这次的会话进程（pid 22178）从 16:52 一直活着，会话记录在 16:54:14 之后没有任何写入。

## 3. SDK 给出的信号

这次会话的原始事件（`pnpm session:inspect ses_01M5C86Z4YXEWBPYVHNR2NQYHN events --type rate_limit_event,result`）：

- 撞限前每次请求一条 `rate_limit_event`，`status: allowed_warning`，`utilization` 从 0.94 涨到 0.98，`resetsAt: 1792486800`（17:00 SGT），`rateLimitType: five_hour`，`unifiedWindows` 里同时有 `five_hour` 和 `seven_day`。utilization 是 0–1 的比例，撞限那条为 1。
- 撞限时一条 `status: rejected` 的 `rate_limit_event`。
- 回合结果 `result/success`，但 `is_error: true`、`api_error_status: 429`、`api_error: usage_limit_reached`、`terminal_reason: api_error`，`result` 是给人看的那句。
- 随后三个子 agent 的失败通知各自产生一条 `num_turns: 0` 的空结果。
- SDK 另外导出 `USAGE_LIMIT_ERROR_PREFIXES`（alpha），列出撞限的几种文字开头，可作为没有 `api_error` 时的退路；优先用结构化字段。

## 4. 已卡住的会话

进程还在时，在会话里发一条消息即可（Server 允许"出错但进程还在"时发消息，Issue 回到运行中）。可以用 Claude Code 那句原文。不用"重试"：它新开会话从头开始。

## 5. Vibench 的方向

判断和定时放在 Server，Dispatcher 只转发事件、执行 `session.send` 或恢复，符合"Dispatcher 不含业务逻辑"。

- **认出撞限**：claude 的回合以 `usage_limit_reached` 结束，从最近一条 `rejected` 的 `rate_limit_event` 取 `resetsAt` 和 `rateLimitType`。
- **等待额度状态**（用户已定）：Issue 和会话进入"等待额度"，显示重置时间，而不是普通的"出错"。
- **到点继续**：重置在 24 小时以内的，Server 在重置后约一分钟发 Claude Code 那句原文。进程在就 `session.send`，不在就带着这条消息恢复。重置时间和等待状态存数据库，Server、Dispatcher 重启后照样到点。时间线上标一个新的 `origin`，AGENTS.md「用户写的内容原样发送」的清单要加一项。
- **超过 24 小时**（用户已定）：不自动等，只给手动继续。
- **手动继续按钮**：发同一条消息，由 Server 拼，不显示成用户的话。另有取消自动继续。
- **再次撞限与取消**：可参照 Claude Code，连续重新等待有上限；用户发消息、打断、重试，会话被取代或 Issue 结束时取消等待。
- **测试**：拿这次的真实事件作测试数据，配合假时钟写 Server 的行为测试。真实 429 无法按需触发；强制代理（`kb/docs/claude-safety.md`）能否伪造 429 用于走查，未验证。

## 6. 写 PRD 前还要定的

- 超过 24 小时、不自动等的情况，Issue 算"等待额度"还是进关注列表。
- "等待额度"是否进关注列表；自动继续放弃（连续撞限到上限）之后怎么显示。
- 额度在同一账户的所有会话间共享：一个会话撞限后，其他会话和新启动的 Issue 怎么办（设备级提示、暂缓启动）。
- 重置前按手动继续：允许（可能再被拒）还是禁用。
- 同一时刻多个会话等待时，是否错开发出。
- Codex 的额度用完是否同样处理（本次只查了 Claude）。

## 7. 与多设备额度调研的关系

[多设备调研](2026-10-20-multi-device-research.md)第 9 节已确定额度从已有会话被动采集，来源同样是 `rate_limit_event`。两件事应共用一份额度观察的入库与解释，不要各自解析。本次的样本也回答了那里留下的问题：Claude 的 `utilization` 是 0–1 的比例。

## 证据

- 扫描会话记录的脚本：`tmp/limit-resume/scan_limit_resume.py`（输入文件列表 `tmp/limit-resume/files.txt`）。
- 在二进制的字符串里取模块：`tmp/limit-resume/extract_chunk.py`、`tmp/limit-resume/grep_context.py`。用法：`strings -n 8 ~/.local/share/claude/versions/2.1.300 > cc.strings`，再以 `var F="later",H="Your claude.ai usage limit has reset` 为标记取出继续逻辑所在的模块。
- Dispatcher 的 SDK 选项：`apps/dispatcher/src/agents/claude/sdk-driver.ts` 的 `sdkOptions`；Server 现有的重启后自动 `Continue.`：`apps/server/src/domain/prompt.ts`，规则见 `kb/docs/server-api.md`「Dispatcher 重启之后」。
