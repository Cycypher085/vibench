---
created: 2026-11-05
tags:
  - brief
  - dispatcher
  - web
---

# 执行 brief：Claude 收下输入就算送达（KI-76）

- **执行者**：Astra（Codex），在 `/Users/alice/Code/vibench` 的 master 上直接工作，不建分支或 worktree。
- **brief 由协调者（Claude）写**：PRD 经用户确认；Tech Design 里的技术决策是协调者定的，用户没有逐条确认。你有不同意见，可以按自己的判断做，并在总结里写明理由。
- **开始前读**：
  1. 根目录 `AGENTS.md`
  2. plan：`kb/plans/2026-11-05-claude-input-receipt.md`（本任务的全部需求和设计，这份 brief 不重复它）
  3. `apps/dispatcher/AGENTS.md`、`apps/web/AGENTS.md`、`apps/web/DESIGN.md`、`kb/docs/storybook.md`
  4. `kb/docs/claude-code-behavior.md` 的 B2、`kb/known-issues.md` 的 KI-76
  5. 走查之前：`kb/docs/stack.md`、`kb/docs/acceptance.md`
- **证据**：`tmp/2026-11-05-send-unknown/`，里面有 live 库里 30 条输入的信号时序和查询脚本。

## 目标

Claude 会话里，用户发出的内容一经 claude 收下（排进它的队列）就显示已送达，不再要等它出第一条回复。真的无法确认时，Web 的发消息框、plan 审阅页和提问回答表单如实显示「不确定送到没有」，时间线上 Server 代发的消息写出真实原因。

## 完成标准

1. plan「实施步骤」的 8 项全部勾上。
2. plan「测试与验证」里的 D1–D5、R1–R2、W1–W6 都有对应的测试或故事，并且通过。每一项写在哪个文件、用例叫什么，列在总结里。
3. `pnpm stack` 走查中 plan 列出的四项（第 7 步、第 14 步的变体、第 16 步、长思考）都通过，并留下证据：截图、日志摘录、`check-transcripts` 的输出。
4. `apps/dispatcher`、`apps/web` 各跑一次 `pnpm test`，根目录跑 `pnpm typecheck`，全部通过；没过的写明原因，并说明是不是这次引入的。
5. KI-76 已从 `kb/known-issues.md` 删除，session 总结已写好，代码和文档在同一个提交里。

## 已定的决策

| 问题 | 决定 | 谁定的 |
|---|---|---|
| 什么算「送达」 | claude 收下，也就是同 UUID 的 `command_lifecycle`（`state` 不是 `cancelled`）或 user 回显，先到哪个算哪个。回合进行中排队也算送达 | PRD 用户确认；信号的选择是协调者定的 |
| 要不要按 `msg_lifecycle_v1` 能力开关 | 不按能力开关。第一条输入的 `queued` 比 `system/init` 早到 | 协调者 |
| 25 秒期限 | 不改 | PRD |
| 送达未知包括哪些错误码 | `send_unknown`、`command_timeout`、`dispatcher_disconnected`，与 Server `failureDelivery()` 一致 | 协调者 |
| Server、协议、HTTP 接口 | 都不改，不加 `PROTOCOL_VERSION` 和 `API_VERSION` | 协调者 |
| 送达未知时的文案 | 标题「不确定送到没有」，黄色提醒；正文写「Agent 可能已经收到，先看它之后有没有回应」；写的内容留着 | PRD 用户确认；具体措辞可以微调，与界面现有用词一致 |

## 不做

- Codex 的送达确认、自动重发、去重、撤回排队中的消息、「排队中」这种新状态。
- 改 `apps/server`、`packages/protocol`、`packages/http`。真的发现非改不可时停下来，写进总结的「交给协调者」，不要自己改。
- live 上的任何操作：不运行 `pnpm live …`，不碰 `vibench-live/` 和 `.live/`，不部署。live 上那条重复的整体意见也不处理。
- 改 `AGENTS.md`、`kb/next-up.md`、`kb/todo.md`：这几个共用文件由协调者在你完成后更新。确实需要改的，写进总结。

## 怎么做

- **先写测试**：Dispatcher 先写 D1–D5，确认在旧实现下是红的，再改实现。Web 的每种状态都要有故事和断言，截图看故事，不要在真实环境里造数据。
- **测试按改动跑**，规则见根目录 `AGENTS.md`「开发」：改的过程中只跑相关文件；真实 claude 测试只用 `-t` 跑 R1、R2，不跑整个文件（整个文件约 7 分钟）。全量只在收尾跑一次。这台机器上同时还有别的 agent，不要把全量放到后台、同时接着改代码。
- **走查用 `pnpm stack`**，不用 dev 组：dev 组的 Dispatcher 和数据是用户自己在用的。走查结束按 `kb/docs/acceptance.md`「结束时的清理」收拾，再运行 `mac-dev-cleanup --only browser --min-age 2`，把自己开的浏览器关掉（`--min-age 2` 是为了不关掉别的会话正在用的浏览器）。
- **格式化 hook**：在 `apps/web`、`apps/server` 里用编辑工具改 `.ts`、`.tsx`，post-edit 的 cc-format 会把整个文件重排，diff 会混进几百行无关改动。改这些文件时用脚本做精确替换（读文件，替换，写回），提交前用 `git diff --stat` 确认行数只是本次改动。`.md` 和 `apps/dispatcher` 不受影响。
- **共用的 checkout**：同一个 workspace 里还有别的 agent。一个在规划托管 Web 的缓存，一个在分析托管 Web 的打包体积，后者可能临时改动 `apps/web` 再构建。测试失败的位置不在你改的文件里时，先用 `git status`、`git diff` 看是不是别人的未提交改动，不要去「修」别人的文件。
- **实现中发现设计要改**：直接改 plan 的 Tech Design 对应段落，写一句原因。改动用户看得到的行为（PRD）之前停下来，写进总结。

## 提交

- 只提交你改的文件：`git commit -F <消息文件> -- <路径…>`，不要先 `git add` 再直接 `git commit`。其他 agent 和你共用 git index，直接提交会把别人暂存的文件一起带走。提交前用 `git diff HEAD -- <文件>` 确认每个文件里只有你的改动。
- 不要 `git stash`、不要重置 index、不要 `git clean`（`-x`/`-X` 会删掉 live 的数据）。
- 代码、测试、文档（plan 勾选、B2、协议文档、server-api、Web 文档、known-issues、session 总结）放在同一个提交里，提交说明用中文，写清楚改了什么、为什么改。不 push，不合并。

## 完成时留下

- **session 总结**：`私有归档·2026-11-05-claude-input-receipt.md`，格式照 私有会话归档 里已有的总结。必须包括：
  - 做了什么、各测试和故事的位置。
  - 「已解决的已知问题」：KI-76 的经过和修法。
  - 走查结果和证据路径。
  - 你自己做的决定，以及和 brief 或 plan 不一致的地方和理由。
  - 「交给协调者」：范围之外发现的问题，需要改共用文件的地方。
- **证据和截图**：`tmp/2026-11-05-claude-input-receipt/`。
- **最后在终端里回复**几行就够：提交的 hash、完成标准逐条的结果、总结文件的路径。
