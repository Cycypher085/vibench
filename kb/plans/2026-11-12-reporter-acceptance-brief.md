---
created: 2026-11-12
tags:
  - reporter
  - acceptance
  - prompts
  - brief
---

# 执行 brief：Reporter 判定与验收提示词（第一段）

- **执行者**：Codex，在 `/Users/alice/Code/vibench` 的 master 上直接工作，不建 worktree、不建分支。
- **谁写的**：协调者（Claude）。plan 里的产品决定由用户确认过；技术做法和提示词措辞是协调者定的，你觉得不对可以改，并在总结里说明。
- **动手前读**：`AGENTS.md`、`apps/server/AGENTS.md`、[plan](2026-11-12-reporter-acceptance-and-report-display.md)（整份，尤其 Tech Design 的「现状」「逻辑变动 · Server」「测试与验证 · Reporter 重放」）、`kb/docs/agent-messages.md`。

## 目标

这次只做 plan 实施步骤的 1–3：

- 改 Reporter 和验收两份默认提示词。
- 用 live 上的真实回合重放 Reporter，证明新提示词判得对。

接口和 Web 显示（步骤 4–7）先不做：同一个 checkout 里另一个 agent（「queue」tab，自动排队 #41）正在改 `packages/http` 和 `API_VERSION`，现在动会互相覆盖。等它提交后，协调者会另外发消息让你继续。

## 完成标准

- 重放结果符合 plan「测试与验证」表里的预期：每个案例跑 3 次，3 次都对。如果调了三轮措辞还不行，就停下，在总结里给出每个案例每次的结果。
- `apps/server` 里和提示词相关的测试通过（至少 `pnpm test test/prompts.test.ts test/reporter-follow-up-config.test.ts`，以及你改到的其他测试文件）。
- 假 Server 的提示词副本（`apps/web/src/storybook/fake-server/prompts.ts`）和 Server 的默认值一致。
- `kb/docs/agent-messages.md` 里 Reporter 的验收判定和默认验收提示词两段已更新；`kb/docs/glossary.md` 的「自我验收」补上"有效验证、留下证据"的意思。
- plan 的实施步骤 1–3 已勾选，改动已提交。

## 已经定了的

| 问题 | 决定 | 谁定的 |
|---|---|---|
| 什么算做了验收 | 用适合这次改动的方式检查了开发目标，并留下证据文件。改了界面：要在页面或故事里看过、留截图，只跑测试不算。没改界面：调用接口、命令，或跑覆盖这次改动的测试（单元测试也算），留下日志或报告就算。typecheck、构建、没覆盖改动的全量回归不算 | 用户 |
| 验收会话 | 先看做事会话留下的证据；覆盖到、和最终代码对得上的项沿用，其余自己查；报告写明沿用了哪些 | 用户 |
| Reporter 模型 | 不换，仍用 `claude-sonnet-5-5` | 用户 |
| 兜底规则 | 不在 Server 上加"有截图就算验收"之类的规则，只改提示词 | 协调者 |
| 措辞 | plan 里给的是草稿，可以精简，意思不能变。提示词要短：只写决定结果的规则，不写步骤（用户的一贯要求） | 协调者 |

## 怎么做

1. **先做重放工具，再改提示词。** 脚本放在 `tmp/2026-11-12-reporter-replay/`，具体做法见 plan。先用旧提示词跑 #59 那个案例，确认能复现误判（回报了 `--acceptance none`）。复现不出来也照常往下做，在总结里写明。
2. **重放要贴近真实的 Reporter**：
   - 看 `apps/server/src/domain/reporter.ts` 的 `REPORTER_RUNTIME`，以及 Dispatcher 怎么以 reporter 角色启动 claude，`claude -p` 尽量用相同的设置。
   - 允许的工具只有桩 CLI、Read、Glob、`ls` 和只读 git。
   - 一次只跑一个案例，不并行：用户会注意到 CPU 被占满。
3. **改 `apps/server`、`apps/web` 的 `.ts` 文件时用替换脚本，不用编辑工具。** 这台机器上编辑这些目录的 `.ts` 会触发格式化钩子，把整个文件重排，产生大量无关的 diff。
4. **只跑相关的测试文件。** 根目录的 `pnpm test` 留到第二段收尾时再跑。

## 不能做的

- **live 只读。** 用 `sqlite3 'file:/Users/alice/Code/vibench-live/.live/data/vibench.sqlite?mode=ro'` 或 `session:inspect --db`。不写 live，不读 `.live/` 里数据库以外的文件，不部署，不停止或重启 live 的任何进程。
- 不改 `packages/http`、`packages/connection`、`apps/server/src/domain/views.ts`、`apps/server/src/http/api-contract.ts`，也不改 Web 的组件：那是第二段的事，而且 queue 正在改其中几处。
- 不改 Code Review、合并会话的提示词。
- 不碰 `kb/next-up.md`、`kb/known-issues.md`、`AGENTS.md`：有要记的事写进总结，协调者来记。
- **提交时只提交自己的文件**：`git commit -- <路径>`，不要裸 `git commit`，也不要 `git add -A`。几个 agent 共用 git 的 index，裸提交会把别人的改动带进来。不 push、不合并。
- 测试失败出在你没改的文件里（别的 agent 的改动），记下来报告，不去修。

## 做完之后留下

- `tmp/2026-11-12-reporter-replay/summary.md`：
  - 每个案例的预期，以及新旧提示词各次实际交的 report 参数。
  - 第 8 个案例（没改界面、留日志）用的是哪个回合；找不到就写明找不到。
  - 最终采用的措辞。
- 最后一段回复写清：
  - 改了什么，提交号是什么。
  - 重放汇总。
  - 你自己做的决定，尤其是措辞和 plan 草稿不同的地方。
  - 发现的范围外问题。
