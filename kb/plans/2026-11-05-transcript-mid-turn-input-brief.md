---
created: 2026-11-05
tags:
  - brief
  - e2e
  - claude-code
---

# 执行 brief：check-transcripts 认出 Claude 回合中途收下的消息（KI-82）

- **执行者**：Astra（Codex）。直接在 `/Users/alice/Code/vibench` 的 master 上工作，不建分支，也不建 worktree。
- **brief 由协调者（Claude）写**：PRD 已经用户确认，补充 6 这个真实场景是用户选定要加的。Tech Design 里的技术决策是协调者定的，用户没有逐条确认。你有不同意见，可以按自己的判断做，并在总结里写明理由。
- **开始前按顺序读**：
  1. 根目录的 `AGENTS.md`。
  2. plan：`kb/plans/2026-11-05-transcript-mid-turn-input.md`。本任务的需求、设计和测试都在里面，这份 brief 不重复。
  3. `apps/e2e/AGENTS.md`。
  4. `kb/docs/stack.md` 的「check-transcripts」一节，`kb/docs/claude-code-behavior.md` 的 H 组和第 2、4 节，`kb/known-issues.md` 的 KI-82。
  5. 参照的测试：`apps/e2e/test/transcript-check-commands.test.ts`。
- **证据**：`tmp/2026-11-05-claude-input-receipt/`。要看的有四样：`queued-command-evidence.json`（附件和 remove 两条记录的原样）、`check-transcripts.log`（误报的输出）、`verify-evidence.py`（当时补核用的脚本），以及原始记录 `logs/2026-11-05T14-50-05-954Z/transcripts/`。

## 目标

`check-transcripts --agent claude` 和 `pnpm e2e` 的断言，把 Claude 回合中途收下的用户追加也算作「claude 收到的消息」，同样逐字比较、按次数比较。Claude Code 自己插入的通知不算；遇到认不出的形状要明确报不通过。另外新增一个真实 claude 场景来守住这种记录形状。

## 完成标准

1. plan「实施步骤」的 6 项全部勾上。
2. plan「测试与验证」表里的 1–9 每一项都有对应的用例，并且通过。总结里写明每一项在哪个文件、用例叫什么。
3. 在 `apps/e2e` 里运行 `pnpm exec vitest run test/transcript-check-queued.test.ts` 和其余 `test/transcript-check*.test.ts`，全部通过。`apps/e2e` 的 `pnpm test` 跑一次，通过；`pnpm typecheck` 通过。
4. `pnpm e2e -t "补充 6"` 通过；`pnpm e2e` 全量跑一次，通过。日志目录（`apps/e2e/tmp/<时间>/`）的路径写进总结，补充 6 的 `notes.jsonl` 那一段复制到证据目录。
5. KI-82 已从 `kb/known-issues.md` 删除，并改了分类计数。plan 列出的四份文档都已更新，session 总结已写好。代码、测试、文档在同一个提交里。

## 已定的决策

| 问题 | 决定 | 谁定的 |
|---|---|---|
| 规则放在哪里 | 改共用的 `userTexts`：新增 `userInputs()`，`userTexts` 基于它实现。`userMessages()` 不变，只多一句注释 | 协调者 |
| 算哪些 | 只算 `queued_command` 中 `commandMode: "prompt"` 的；`"task-notification"` 跳过；子 Agent 里的不算 | PRD 用户确认 |
| 认不出时 | 抛错，check-transcripts 报「无法核对」，`pnpm e2e` 的断言直接失败。和 Codex 解析器的做法一样 | PRD 用户确认；用抛错实现是协调者定的 |
| 去重 | 按输入 UUID：附件的 `source_uuid` 等于某条 user 的 `uuid` 时只算一次；缺 `source_uuid` 当作认不出 | PRD 用户确认；字段是协调者选的 |
| 要不要 `absorbed_mid_turn` | 不要求，只写进行为文档作为观察 | 协调者 |
| 真实场景 | 加「补充 6」，并在行为清单里登记 H3 | 用户 |
| 要不要 stack 走查 | 不需要：只改 e2e 的读取，没改 Server、Dispatcher 和协议 | 协调者 |

## 不做

- 不改 `apps/server`、`apps/dispatcher`、`apps/web`、`packages/*`。真的发现非改不可时停下来，写进总结的「交给协调者」。
- 不核对 system reminder 的包装文字，也不核对中途收下的时机。回合中途发斜杠命令或带图片的追加，这次都不处理。
- 不碰 live：不运行 `pnpm live …`，不进 `vibench-live/` 和 `.live/`。
- 不改根目录的 `AGENTS.md`、`kb/next-up.md`、`kb/todo.md`。这几个共用文件由协调者在你完成后更新；确实需要改的，写进总结。

## 怎么做

- **先写测试**：先写 `test/transcript-check-queued.test.ts` 的全部用例，确认针对新规则的用例在旧实现下是红的，再改实现。记录的形状照证据目录里的原样写，不要凭印象编字段。
- **测试按改动跑**，规则见根目录 `AGENTS.md`「开发」：改的过程中只跑相关文件。
  - 真实 claude 的部分先用 `-t "补充 6"` 单独跑；全量 `pnpm e2e` 只在收尾跑一次，大约 5 分钟、30 个 claude 回合，用的是用户自己的额度。
  - 不要把全量放到后台、同时接着改代码。
  - 补充 6 失败时，先看是不是模型没照做（回复里没带暗号），单独重跑一次再下结论（`kb/docs/claude-code-behavior.md` 第 2 节）。
- **共用 checkout**：同一个 workspace 里还有别的 agent。`apps/e2e` 的 hosted 测试会构建 `apps/web`，如果失败的位置不在你改的文件里，先用 `git status`、`git diff` 看是不是别人的未提交改动，不要去「修」别人的文件。
- **改文件后确认 diff**：提交前用 `git diff --stat` 确认每个文件只有本次的改动，没有被格式化工具整体重排。
- **实现中发现设计要改**：直接改 plan 的 Tech Design 对应段落，写一句原因。要改用户看得到的行为（PRD）之前停下来，写进总结。

## 提交

- 只提交你改的文件：新文件先 `git add <路径>`，然后 `git commit -F <消息文件> -- <路径…>`。不要先 `git add` 一批再直接 `git commit`：其他 agent 和你共用 git index，直接提交会把别人暂存的文件一起带走。
- 不要 `git stash`，不要重置 index，不要 `git clean`。`-x`、`-X` 会删掉 live 的数据。
- 提交说明用中文，写清改了什么、为什么改。不 push，不合并。

## 完成时留下

- **session 总结**：`私有归档·2026-11-05-transcript-mid-turn-input.md`，格式照 私有会话归档 里已有的总结。必须包括：
  - 做了什么；
  - 测试对应表；
  - 「已解决的已知问题」：KI-82 的经过和修法；
  - 真实场景和全量的结果，以及日志路径；
  - 你自己做的决定，以及和 brief 或 plan 不一致的地方和理由；
  - 「交给协调者」：范围之外发现的问题，需要改共用文件的地方。
- **证据**：放在 `tmp/2026-11-05-transcript-mid-turn-input/`，包括测试输出、补充 6 的 notes、check 报告。
- **最后在终端里回复**几行就够：提交的 hash、完成标准逐条的结果、总结文件的路径。
