---
created: 2026-09-30
tags:
  - dispatcher
  - dev
  - plan-review
  - plan
---

# 任务说明：重启 dev 组的 Dispatcher，先确认用户那条等待中的 plan 会话之后还能用

> 执行者：`dispatcher-restart`，一个 agent，在当前 checkout 的 master 上，不开 worktree，不开分支。
> 写这份说明的是 `plan-review-plan`。"用户决定"是用户 2026-09-30 定的，其余是我定的；你有依据认为不对，照你的判断做，在会话总结里写明。
>
> 开始前阅读：`AGENTS.md`（特别是「本地开发环境」：`.pc_env`、只用 `up -D`、dispatcher 改了代码不自动重启）；`kb/plans/2026-09-30-plan-review.md`「执行」「多条会话」「协议和 Dispatcher」；`私有归档·2026-09-30-plan-review-server.md`；`apps/server/README.md`「会话」「回答提问」「发消息、打断、恢复」；`kb/docs/dispatcher-protocol.md`「会话的一生」「Dispatcher 重启」；`kb/docs/claude-code-behavior.md` 的 F 组；`apps/e2e/README.md`「验收环境」；`kb/known-issues.md`「旧的 Dispatcher 启动的会话没有会话记录的路径」所在的那一条。

## 背景

Plan 审阅的 Server 部分已经合入（`私有归档·2026-09-30-plan-review-server.md`）。Dispatcher 现在会在 `session.started` 里上报 claude 会话记录的路径 `transcriptPath`，"执行 Plan"用它拼新会话第一条消息的最后一句（指向规划会话的记录）。dev 组的 Dispatcher 是这次改动之前启动的，没有重启过，所以它手里的会话都没有这个路径。

用户自己在 dev 组里有一条 plan mode 会话：claude 会话 `14a1fb06-045b-4f53-8d79-b9120a522899`，plan 是看板（`~/.claude/plans/issues-issue-eventual-lemon.md`），claude 正停在 `ExitPlanMode` 上等用户审阅。用户打算用新的 Plan 审阅功能去审它、执行它。

## 用户的决定

- **重启 dev 组的 Dispatcher**，让它开始上报 `transcriptPath`。
- **但重启之前，先确认重启之后用户去回复这个 Issue 时，会话还能正常工作。** 确认不了，就不重启，停下来汇报。

## 重启会发生什么（写计划时的理解，要你核实）

`restart-resilience`（`kb/plans/2026-09-30-restart-resilience.md`）还没有开始做，所以现在的行为还是 M1 那一套：

- `process-compose process restart dispatcher` 是 SIGTERM：Dispatcher 结束每个 claude，上报 `session.ended(shutdown)`。会话变为"已中断"（`interrupted`），等待中的请求（包括那条 `ExitPlanMode`）变为已作废（`cancelled`）。时间线上 plan 的小卡片会是"已作废"。
- 用户要在 Issue 页上点"恢复会话"（可以同时带一条消息）。恢复用 claude 的会话 ID 起新进程（F1），会话的 `planMode` 仍是 true，claude 以 plan mode 恢复，上下文还在。
- 已作废的请求不能再审阅、不能执行。用户要让 claude 再请求一次退出 plan mode，才会有新的、可以审阅和执行的小卡片。

要核实的是：这条路真的走得通，而且走通之后审阅、发送批注、执行 Plan 都正常，执行时第一条消息带着会话记录的路径。

## 步骤

### 1. 看清现状（只读）

- `process-compose process list -o wide`：dev 组是否在运行、Dispatcher 的状态。不在运行就停下来汇报，不要自己启动。
- 读 `apps/server/data/dev.sqlite`（用 `sqlite3 -readonly`，不要写）：用户那条会话的 `sessions` 行（`status`、`planMode`、`claudeSessionId`、`transcriptPath`、`lastSeq`），它的 Issue，时间线里那条 `ExitPlanMode` 请求（`state`、有没有 `review` 草稿）。记下来，重启后对照。
- `git status apps/dispatcher packages/protocol`：dev 组的 Dispatcher 跑的是工作区的代码，重启会带上未提交的改动。这两个目录必须干净，并且 `apps/dispatcher` 的 `pnpm test` 通过。有别的 agent 在改（`herdr agent list` 看有没有在做 `restart-resilience` 的），就停下来汇报。
- 确认会话记录文件 `~/.claude/projects/-Users-alice-Code-vibench/14a1fb06-045b-4f53-8d79-b9120a522899.jsonl` 存在。

### 2. 在隔离的环境里演练（`pnpm stack`，不碰 dev 组）

按 `apps/e2e/README.md` 起一套 `pnpm stack`，建一个仓库，照用户那条会话的情况重现一遍：

1. 建一个勾选 plan mode 的 Issue，描述让 claude 直接写一份短 plan、不要提问。等它请求退出 plan mode。
2. 在审阅页上写一条批注，**先不发送**（验证草稿在重启后的去向）。
3. `pnpm stack dispatcher restart`。核对：会话 `interrupted`，请求 `cancelled`，草稿还在不在、审阅页怎么显示。
4. 照用户会做的那样恢复：Issue 页点"恢复会话"，带一条消息，例如"Dispatcher 重启了，请再调用 ExitPlanMode 提交你的 plan，plan 文件不用改"。核对：`session.started` 带 `transcriptPath`（恢复时是否上报这个字段，要确认；F2 说不带 prompt 恢复时 Dispatcher 自己上报 `session.started`），权限模式是 `plan`，claude 用同一个 plan 文件再次请求退出 plan mode，出现新的小卡片。
5. 在新卡片上发送两条批注。核对：claude 收到的驳回理由全文符合模板（`pnpm stack check-transcripts`），它改 plan、再次请求退出。
6. 执行 Plan。核对：规划会话结束，新会话以最大权限开始，第一条消息逐字符合模板，**最后一句的路径就是规划会话的记录文件**，文件存在。
7. 也试一次"不带消息恢复，再发消息"的顺序，看结果是否一样。

演练中发现任何一步走不通、或者与上面"重启会发生什么"不一致，记下原文和截图，**不要重启 dev 组的 Dispatcher**，停下来汇报：哪里不通、原因、建议怎么办（例如等 `restart-resilience` 做完再重启，或者先修 Plan 审阅里的某一处）。修代码不在这次的范围里。

演练结束 `pnpm stack down`，`mac-dev-cleanup --only browser`。

### 3. 重启 dev 组的 Dispatcher（演练全部通过之后）

- 再看一次第 1 步的三项，都没变才继续。
- `process-compose process restart dispatcher`（dev 组，控制端口 4629，`.pc_env` 没有就按 AGENTS.md 建）。**只重启 `dispatcher` 这一个进程。** 不碰 live，不用 `pnpm live`。
- 核对：Dispatcher 日志里连上了 Server；用户那条会话 `interrupted`、`canResume` 为 true，`ExitPlanMode` 请求 `cancelled`；时间线、草稿与第 1 步记下的一致；dev 组里其他会话的情况也记下来（它们同样会被中断）。
- **不要替用户恢复这条会话，不要发消息，不要审阅或执行它的 plan。** 那是用户自己的会话，由用户去回复。

### 4. 收尾

- `kb/known-issues.md`：那一条里"dev 组的 Dispatcher 在这次改动之后没有重启……"改成现状（重启过了；恢复之后的会话有路径）。演练里发现的新问题另记。
- 写会话总结 `私有归档·2026-09-30-dev-dispatcher-restart.md`：演练的每一步看到了什么、核对了什么，截图放 `tmp/2026-09-30-dev-dispatcher-restart/`；重启前后用户那条会话的状态对照；**用户回复这个 Issue 时要怎么做**（点哪里、带什么消息、之后会看到什么），写成用户能照着做的几步。
- 只 `git add` 你改的文件，提交，不 push。
- 在会话里汇报：结论（重启了没有）、用户要怎么回复那个 Issue、发现的问题。

## 不做

- 改 Server、Web、Dispatcher 的代码。发现要改的写进汇报和 `kb/known-issues.md`。
- 替用户恢复、回复、审阅、执行那条会话。
- 碰 live、`.live/`。

## 和别的 agent 的关系

- `plan-review-web-w2` 同时在做 Plan 审阅的 Web W2，最后会在 dev 组里对着真实 claude 走一遍。它不会重启 dev 组的 Dispatcher；你重启前在汇报里说一声，重启后它看到的 dev 组会话会是中断的。
- `restart-resilience` 的计划已写好、还没开始。它做完之后，Dispatcher 重启时等待中的请求会保留、自动恢复。这次的演练结论只对现在的代码成立，写进总结时注明。
