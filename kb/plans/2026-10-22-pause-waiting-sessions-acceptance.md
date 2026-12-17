---
created: 2026-10-22
tags:
  - acceptance
  - dispatcher-restart
  - session
---

# 验收 brief：Dispatcher 重启时在等你的会话「暂停连接」

- **执行者**：herdr tab 里的 Claude Code。工作目录 `/Users/alice/Code/vibench`，分支 master，不开 worktree。
- **写 brief 的人**：实现这个功能的 Claude Code 会话。
- **开始前读**：
  - `kb/plans/2026-10-22-pause-waiting-sessions.md`：PRD 的「验收标准」1–8 是本次要验的，Tech Design 讲改了哪里；
  - `kb/docs/acceptance.md`：走查的做法、环境隔离、取证和清理，照它做；
  - `kb/docs/stack.md`、`apps/e2e/AGENTS.md`：`pnpm stack` 和 `pnpm e2e` 的命令；
  - `kb/docs/server-api.md`「Dispatcher 重启之后」。

## 背景

Dispatcher 重启时，Server 以前会把所有被中断的会话自动恢复，在等用户的也不例外。每次重启都白起一个空闲的 claude，动态里多一对「中断了」「自动恢复了」。现在改成：

- 中断时 Agent 不在工作（在等提问、在等 plan、回合已结束）的会话「暂停连接」：不起 claude，之后再重启也不多记录。用户回答、发回批注或发消息时，带着这条内容恢复。
- 正在工作的照旧自动恢复，并代发 `Continue.`。

实现已提交：`b794d15`（HTTP 契约）、`26a4e3a`（Server、Web、e2e、文档）。自动测试已通过：Server 1002 项，Web 1510 项（含故事断言），e2e 包 89 项（真实场景跳过），全仓 typecheck 通过。还没有对着真实的 claude 跑过。

## 目标

用真实的 claude 确认暂停连接在真实环境里按 PRD 工作，正在工作的会话的自动恢复没有被弄坏，并留下逐条结论和证据。

## 完成的标准

1. 真实联调通过（每条单独跑，`-t` 过滤）：
   - S13（SIGTERM）
   - S13（SIGKILL）
   - S16
   - S15：正在工作时被杀，自动恢复并继续，用来确认没有回归
2. 用 `pnpm stack` 在浏览器里走查验收标准 1、2、5、7、8，每条有截图和一条独立核对（API 返回、时间线条目或 claude 的会话记录），至少包括：
   - 在等提问的会话：重启 Dispatcher 后，会话栏底部写「暂停连接」，动态里一条「暂停连接了」，时间线上一行「会话暂停连接…」，没有「已恢复」，没有新的 claude 进程；
   - 再重启 Dispatcher 两次：时间线和动态的条数不变；
   - 回合结束后空闲的会话：重启后在输入框直接发消息，会话恢复，claude 回复，并且记得之前的对话；
   - 不进待关注；没有【恢复会话】按钮；回合卡上写「暂停连接」。
3. 验收标准 3、4、6 由第 1 点的 e2e 覆盖，在总结里对应写明。
4. 写好总结 `私有归档·2026-10-22-pause-waiting-sessions-acceptance.md`（写法见 `/kb` skill 的 summarize-session）：
   - 逐条写验收标准 1–8 的结果：通过、失败、阻塞或未执行；
   - 截图归档在 `tmp/2026-10-22-pause-waiting-sessions-acceptance/`。

## 已经定下的，不要重开

| 问题 | 决定 | 谁定的 |
|---|---|---|
| 状态叫什么 | 「暂停连接」 | 用户 |
| 暂停时动态记不记 | 记一条「暂停连接了」，之后再重启不再记 | 用户 |
| 哪些会话暂停 | 中断时不在工作的：等提问、等 plan、回合结束空闲；正在工作的照旧自动恢复 | 用户同意的方案 |
| 怎么存 | 复用 `sessions.autoResume = 'idle'`，不加列、不加状态 | 实现者 |
| 发消息怎么恢复 | Web 对暂停的会话调用恢复接口带上消息；Server 的发消息接口不变 | 实现者 |

实现者定的两条如果你在验收中发现有问题，可以在总结里提出不同意见，但不要自己改设计。

## 不做

- 不改动 dev 组（`process-compose` 4629）和 live。dev 是用户日常在用的环境，验收一律用 `pnpm stack` 的独立环境。不要重启 dev 的 Dispatcher。
- 不跑 Codex 联调。Codex 走同一条 Server 路径，这次不验。
- 不改与这个功能无关的代码。

## 怎么做

- 照 `kb/docs/acceptance.md` 的「执行顺序与环境归属」：
  - 本轮的独立 state 文件和唯一的浏览器 session 名；
  - 先跑一个最小回合，确认账号有额度；
  - 每做完一步就留证据。
- 发现缺陷：
  - 属于暂停连接这个功能的，先写能复现的测试，再修，单独提交，提交说明写清是验收发现的；
  - 不属于这个功能的，写进总结的「遗留问题」，不要修。
- 结束时清理：
  - `stack down`；
  - `agent-browser close`；
  - `mac-dev-cleanup --only browser --min-age 2`；
  - 没有留下 claude 进程。

## 约束

- 只 `git add` 你自己改或新建的文件。同一个 checkout 里可能还有别的会话在提交。
- 不 push，不合并分支。
- 不要改 `AGENTS.md`、`kb/known-issues.md`、`kb/next-up.md`。需要改的写进总结，由写 brief 的会话来改。

## 结束时留下

- 总结文件和截图目录（见「完成的标准」4）。
- 一个提交：总结，加上验收中修的代码（如果有）。
- 回到终端时用几句话报告：哪些通过，哪些没通过，修了什么，有什么要我处理。
