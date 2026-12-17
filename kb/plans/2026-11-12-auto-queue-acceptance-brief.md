---
created: 2026-11-12
tags:
  - acceptance
  - brief
---

# 验收 #41 自动排队（brief）

执行：Codex，在主仓库 `/Users/alice/Code/vibench` 的 master 上，不建 worktree。brief 由协调者（Claude，做事会话）写。开始前读：`kb/docs/acceptance.md`（规则）、`kb/plans/2026-11-09-auto-queue.md`「验证」第 4 条、`kb/docs/acceptance-steps.md`「准备」「排队与自动合并」「主分支占用与改成 worktree」「15. 审阅、发回和执行 plan」「结束时的清理」、`kb/docs/stack.md`。

- **代码**：`f7ea6d1c`（http、connection，API 36）、`31b128f2`（Server）、`8e46b9c0`（Server：列表不再逐个查队列）、`a09ec0b1`（Web 与文档）；中间夹着的 `73050309`、`c294bfd8`、`79a60aef`、`8a09c639` 是另一项工作。做事会话在 `a09ec0b1` 上已跑：根目录 `pnpm test` 只有 Dispatcher 的 `claude-runtime.test.ts` 一条失败，原因是做事会话的环境里有 `CLAUDE_CODE_DISABLE_ARTIFACT=1`，`env -u` 后通过（日志 `tmp/test-runs/unit-20261112-080736.log`）；`pnpm typecheck` 通过；`STORIES=WorkbenchPage pnpm test:stories` 通过（`tmp/test-runs/stories-20261112-080021.log`），截图在 `tmp/2026-11-09-auto-queue/`。代码没再变就复用，不重跑。
- **要验**：plan「验证」第 4 条，对着真实 claude 走查。先回归第 15 步和「主分支占用与改成 worktree」，再走「排队与自动合并」1–10。每一步用 Issue 的 JSON（`queue`、`status`、`mainHold`、`mainReleasedAt`）、会话的 `writesCode`、`pnpm session:inspect`、`git log` 核对，不只看页面。
- **要跑**：无。
- **走查**：`pnpm stack`（只测 Claude）和 `stack new-repo` 的一次性仓库；不用 dev、live、Orbit。
- **证据**：`tmp/2026-11-09-auto-queue-acceptance/`，报告 `report.md`，加不超过 6 张截图（手机 390×844 浅色；锁标、排队块、审阅页的排队条在桌面 Workbench 上更清楚，可以用桌面宽度）。
- **时限**：先用一个最小的真实回合确认账号和额度；自己写的等待都有上限，卡住或超时就停下，存最后状态并报告。

已知的有意简化，不算失败（看到了写进「其他发现」即可）：释放确认只说「排在最前面的 Issue」不写序号；排队的新建会话没能开始后，重新打开的是空白的新建会话弹层；排队执行时会话列表那一行仍写「Plan V1 待审阅」、底栏仍是 Agent 在等你回答（plan 请求确实还在）。

约束：只验收，不改代码、不提交代码；发现的问题写进报告，不去修。不要改 `kb/known-issues.md`、`kb/next-up.md`、`AGENTS.md`，由协调者看过报告后更新。只清理自己启动的 stack 和浏览器（`mac-dev-cleanup --only browser --min-age 2`）。

结束时：报告开头写结论（通过 / 不通过 / 要用户确认），每一项写来源、结果、证据路径；最后一条消息只回报告路径和结论。

## 复验（第二轮）

第一轮报告：`tmp/2026-11-09-auto-queue-acceptance/report.md`（不通过：P2、P3，第 7–8 步时序未覆盖）。修复在 `2d7c46d5`（Server：不带消息的恢复和 Server 的自动恢复不再让排队中的 Issue 离开队列，只有用户的消息才会）和 `d3a657f4`（Web：排队块的句子不再写「自动自动合并」；新建会话排进队列后页面留在 Issue 上，不跳到旧会话）。

- **做事会话已跑**（代码 `d3a657f4`）：根目录 `pnpm test`，只有 Dispatcher 那条环境变量引起的失败（`tmp/test-runs/unit-20261112-083911.log`）；同一文件去掉 `CLAUDE_CODE_DISABLE_ARTIFACT` 单独运行 23/23 通过（`tmp/2026-11-09-auto-queue/dispatcher-claude-runtime-env-u.log`）；`pnpm typecheck` 退出 0（`tmp/2026-11-09-auto-queue/typecheck-0840.log`）；`STORIES=WorkbenchPage pnpm test:stories` 通过（`tmp/test-runs/stories-20261112-084017.log`）。P3 的文字由 `apps/web/test/main-branch.test.ts`「排队块里说轮到时做什么」守着。
- **要验**：
  1. P2：照第一轮的做法重走「排队与自动合并」第 4 步。重启 Dispatcher 后对规划会话做不带消息的恢复：A 仍在排队、位置不变、没有 `dequeued`；持有者放开后 A 照样准入。带着消息恢复会丢掉排队，这是规则，不算失败。
  2. 新建会话排队后的去向：手机 390×844 上用返工模板新建会话并选【排队】，页面留在 Issue 页，看得到排队块。
  3. 补第 7–8 步的时序：B 重新占用时 A 正持有；A 的 Agent 验收 pass 后 B 仍持有、C 不开始；B 验收通过（done）后 C 才开始。补充场景脚本里把 `executeEffort` 等 Agent 配置填全，第一轮停在这里是因为漏填了它。
  4. P3 只在顺手时看一眼页面文字，不为它重做第 10 步。
- **要跑**：无。**证据**：同一目录，报告写成 `report-round2.md`，截图不超过 3 张。其余约束同上。
