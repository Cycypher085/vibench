---
created: 2026-10-13
tags: [refactoring, follow-up, herdr]
---

# 结构重构收尾的三项后续

## 执行者与必读

协调者编写此 brief。用户看过结构重构汇总（私有归档 2026-10-12-structure-refactoring.md）后决定：采纳各阶段的文档建议；修掉「旧格式 detached 提问一直显示在等回答」和「回答提交途中发消息/恢复返回的 409 不够清楚」两项。每项在 Herdr 新 tab 里由一个 claude 完成，执行目录 `/Users/alice/Code/vibench`，当前 master，不建分支或 worktree。下文「做法」里的具体方案是协调者的建议，执行者查证后有更好的做法可以改，在总结里写明理由。

每个执行者先读根 `AGENTS.md`、本文自己的小节和「共同约束」，以及小节里列出的材料。改 Server 前读 `apps/server/AGENTS.md`、`kb/docs/server-api.md`；改 Web 前读 `apps/web/AGENTS.md`、`kb/docs/storybook.md`。

## 共同约束

- **行为修复先写失败的测试**，确认它在当前代码上失败，再改，再确认通过。原因：这两项都是改变现有行为，测试要能证明改动前确实是旧行为。
- **提交测试前跑 `pnpm typecheck`**：vitest 和 Storybook 经 esbuild 去掉类型，不报类型错误。
- **改坏检查不要用 `git checkout` / `git restore` 还原**，从脚本内存里保存的原文还原，否则会连带丢掉同一 checkout 里别人未提交的改动。
- **格式化钩子会重排整个文件**：只改稠密旧文件的少数几处时，用脚本做局部替换。
- **同一 checkout 里可能有别的 agent 在工作**。`git add` 只加自己改的文件，不用 `git add -A`；不 push、不 merge、不改写历史。`kb/todo.md` 有用户未提交的改动，不要碰。
- **共享文件归协调者**：不改 `kb/known-issues.md`、`kb/next-up.md`、`kb/todo.md`、根 `AGENTS.md`、本文。范围外的问题写进自己总结的「交给协调者」。
- **dev 组是用户的**，不要重启或停止；需要环境用自己的 `pnpm stack` 或自己起的 Storybook（空闲端口），用完关掉。不碰 live，不读 `.live/`。
- **context 与交接**：进入浏览器或真实走查前运行 `agent-inspect-session.sh`，超过 40% 时用 herdr 技能在当前 workspace 开新的 claude tab（`--dangerously-skip-permissions`，不加 model/effort）交接，收尾仍由你负责。
- **清理**：关掉自己启动的 Storybook、stack、浏览器会话，运行 `mac-dev-cleanup --min-age 2` 并核对没有残留。
- **交付**：代码按模块分开提交；总结 `私有归档·2026-10-13-<slug>.md`（用 `/kb` 技能的格式）和代码一起提交，写明 SHA、做了什么、设计决定、验证命令与结果、截图目录、「交给协调者」。截图和证据放 `tmp/2026-10-13-<slug>/`。完成后在终端回复提交 hash、总结路径和清理结果。

## A · 文档建议（agent `followup-docs`）

只改 `kb/docs/` 下的文档，不改代码，不跑真实 Agent。来源：

- P7 汇总（私有归档 2026-10-12-structure-refactoring.md）「交给协调者」第 5 条：`kb/docs/acceptance.md` 加「夜间验收先 `caffeinate`」（这台 Mac 每天 1:30 定时睡眠，P7 两次被打断，见 `tmp/2026-10-12-structure-refactoring/p7/report.md`）和「第 11 步必须先刷新目录」（原因见 known-issues KI-77）；`kb/docs/stack.md` 的 Codex 核对方法加「RPC 顺序读 CODEX_HOME 的 `logs_2.sqlite`」，并说明不带 `--issue` 的 `check-transcripts` 会把 Codex Issue 报失败。
- P6 总结（私有归档 2026-10-12-structure-refactoring-p6-web.md）「交给协调者」第 3 条：`kb/docs/storybook.md` 的「断言」写明取操作区、取 claude 正文的稳妥写法（懒加载占位也是 `role="status"`，不限范围的查询依赖运行顺序）；第 7 条：「截图验收」写明 Storybook 在 play 抛异常时仍发 `storyFinished` 且 status 为 `success`，截图脚本要看 `playFunctionThrewException` 或 Interactions 面板。

每条先到证据里核对说法和命令是真的（读报告、脚本、`apps/e2e` 的 stack 源码），再写进文档；按 `/kb` 技能「Project Documentation」的规则写成文档的当前状态，不写「P7 发现」这类经过，原因可以保留。更新各文档的 `updated` 日期。总结 slug 用 `refactoring-doc-followups`。

## B · 旧格式 detached 提问不按「会话继续后失效」处理（agent `followup-legacy-question`）

材料：P4 总结（私有归档 2026-10-12-structure-refactoring-p4-compat.md）「交给协调者」第 2 条，旧提问失效修复（私有归档 2026-10-09-stale-question-after-resume.md），`kb/docs/server-api.md`「detached 提问的有效期」。

问题：`apps/server/src/domain/sessions/continuation-evidence.ts` 的 `isClosableQuestion` 依赖 `request` 正文，2026-10-09 之前存下、没有 `request` 的提问条目不满足它，于是会话继续之后也不失效：列表和看板一直显示「在等你回答」，也仍然可以回答。`waiting.ts`、`continuation.ts` 都经过它。

做法：先确认旧格式的提问条目能可靠地认出是提问（P4 建的 `domain/stored-items.ts` 是读入边界，`legacy-formats.test.ts` 里有旧行样本），再让失效规则对它们同样适用：等待摘要不再算它们，读取修复把它们关掉，回答被拒绝（与新格式的失效提问同一错误）。新格式提问的行为不变。写失败测试覆盖：旧格式 detached 提问在会话继续后 ①不再出现在 waitingForUser ②读取时被关闭且推送一次 ③回答被拒绝；以及旧格式但会话没有继续时仍可回答。确认没有需要额外数据迁移；不补造旧条目缺的字段。只改 `apps/server`（文档如需改 `server-api.md` 一并提交）。不需要浏览器走查，用 Server 测试和 P4 的历史样本验证；如果 P4 的 dev 库副本对比脚本还在 `tmp/2026-10-12-structure-refactoring/p4/`，可以复用它确认真实旧数据下除预期的失效外没有别的差异。总结 slug 用 `legacy-detached-question-expiry`。

## C · 回答提交途中发消息或恢复，返回更清楚的错误（agent `followup-answer-busy`）

材料：P2 总结（私有归档 2026-10-12-structure-refactoring-p2-session.md）「交给协调者」第 1 条，`apps/server/src/domain/sessions/in-flight.ts`、`requests.ts:70`，`kb/docs/server-api.md` 的错误码表与「detached 提问的有效期」。

问题：某个请求的回答正在提交时，用户普通发消息或点恢复，Server 返回 409 `request_not_pending`「这个请求已经回答过、已经作废，或者正在提交回答」。对发消息的人来说，他没有在回答请求，这句话看不懂，也不知道等一下就可以了。

做法：给这种情况一个自己的错误码和文字（例如 409 `answer_submitting`「正在提交对提问的回答，稍后再发」，名字由你定），只用于发消息和恢复这两条路径。**回答同一请求的第二次提交仍返回 `request_not_pending`**：Web 的 `QuestionForm.tsx:98` 靠这个错误码重读条目，不能变。检查 Web 发消息和恢复的错误展示是否需要按新码处理（操作区的提示文字、保留草稿），需要的话改 Web 并在对应故事里加这个状态的断言和截图；FakeServer 若要演出它，按 `kb/docs/storybook.md` 加。错误码是 HTTP 契约：`kb/docs/server-api.md` 的错误码表和有效期一节同步更新；如果 `packages/http` 里有错误码类型，改动单独提交并写明原因。写失败测试覆盖：回答在途时发消息、恢复各得到新码且不多发命令；回答在途时第二次回答仍是 `request_not_pending`。Server、Web 分开提交。总结 slug 用 `answer-submitting-error`。

## 协调者收尾

读提交和总结，有问题让同一 agent 继续；完成后更新 known-issues（如有）并向用户汇报。

## 第二批（2026-10-13，用户要求由 Astra 执行）

用户看过 A–C 的结果后，要求再开两项，各在 Herdr 新 tab 里由 Codex（Astra）完成。共同约束同上，另外：

- 你是 Codex。上文「context 与交接」里开新 tab 时用同类 agent：`--kind codex`，参数 `--yolo`，不加模型或 effort 参数。
- 没有 `/kb` 技能时，总结照 私有会话归档 里已有文件的格式写（frontmatter 的 `created`、`tags`，以及「相关文档」一节）。
- Web 的 `pnpm test` 目前有一项已知失败（KI-81，D 项在查）。E 项判断自己的改动时，以「除这一项外全部通过」为准，并在总结里写明。

### D · 批注节流检查每次都失败（KI-81，agent `followup-throttle-test`）

材料：`kb/known-issues.md` 的 KI-81 与 KI-80，P6 总结（私有归档 2026-10-12-structure-refactoring-p6-web.md）「注意事项」与「交给协调者」第 1 条，C 项总结（私有归档 2026-10-13-answer-submitting-error.md）「遗留问题」，`apps/web/test/plan-annotator.test.tsx`、`apps/web/src/features/plan-review/annotation-library.ts`。

问题：「滚动时最多每 150 毫秒重画一次标记，最后一次滚动之后总会再重画一次」在本机连续 8 次失败（2 秒内没有最后一次滚动之后的重画，最后一次重画比最后一次滚动早约 10ms）。2026-10-12 夜里 P7 在 `3090c11` 上跑 Web 全量时它通过，此后批注相关代码和依赖都没改过。

做法：先稳定复现并记录失败时的时间线（每次滚动、每次重画请求、每次实际重画、节流与 10 毫秒防抖各自的定时器）。确认它在 `3090c11` 上现在是否也失败：用 `git archive` 导出到 `tmp/` 再装依赖运行，不要切换当前 checkout 的分支或提交，也不要建 worktree。然后查清「最后一次滚动之后的重画」为什么没有发生，分清是产品代码的缺陷（例如节流的尾随重画被防抖丢掉，可能与 KI-80 同源）、测试本身的计时假设，还是环境变化（浏览器版本、本机计时）。

- 是产品缺陷：先写一个可靠复现的失败测试，再修产品代码，单独提交；顺带判断 KI-80 是否同源、是否一起修好（修好要有对应的测试和截图证据）。
- 是测试的计时假设：按实际耗时重写断言，保留它要守的行为（节流上限和尾随重画都要守住），不要只是放宽时限或加重试。
- 是环境：给出证据（版本、对照实验），让测试对这类差异稳健，同样不能放宽到守不住行为。

无论哪种，改完连续多次（含 3–4 路并行）运行该文件和 Web 全量，确认稳定通过。只改 `apps/web`。总结 slug 用 `annotation-throttle-check`，写明根因、证据、KI-81 能否关闭、KI-80 是否受影响。

### E · `answer_submitting` 的三处体验改进（agent `followup-answer-busy-ux`）

材料：C 项总结（私有归档 2026-10-13-answer-submitting-error.md）「遗留问题」与「交给协调者」第 3 条，`apps/web/DESIGN.md`，`kb/docs/storybook.md`，`kb/docs/server-api.md` 的 `answer_submitting`。只改 `apps/web`，不改 Server 的行为。

1. **同一页面回答提交途中，操作区的发送和恢复不可用。** 提问卡片（或 plan 的批注发送）正在提交回答时，操作区不再让用户点发送和恢复，并让用户看得出原因（按 DESIGN.md 的提示规则）；提交结束后恢复可用。C 项建议用 TanStack Query 的共享状态（例如给回答的 mutation 一个 key，操作区用 `useIsMutating`）；先读 `apps/web` 现有的数据层写法，用最简单、与现有代码一致的方式。Server 的 `answer_submitting` 仍是兜底（别的页面或设备提交时），保留 C 项的提醒显示。
2. **恢复遇到 `answer_submitting` 时，提醒标题不叫「恢复失败」**，换成与实际情况相符的说法（例如「没有恢复」），颜色仍是提醒。
3. **plan 审阅页遇到 `answer_submitting` 显示为提醒而不是红色故障框**，与操作区一致；其他错误仍是故障框。

每种新状态在对应故事里加上并写断言（`kb/docs/storybook.md`），手机和桌面截图验收、实际看图，放 `tmp/2026-10-13-answer-busy-ux/`。数据和逻辑的部分先写测试。总结 slug 用 `answer-busy-ux`。

### F · `check-transcripts` 按 Agent 核对，接上 Codex（agent `followup-transcripts`，Astra）

用户 2026-10-13 决定：采用「接上 Codex」的方案，并且命令必须明确带上 Agent 名。材料：`kb/docs/stack.md`「check-transcripts」与「双 Agent 选择与原生记录」，`kb/docs/acceptance.md`（第 92 行附近的 Codex 识别规则，以及各步骤的 `check-transcripts` 用法），文档后续总结（私有归档 2026-10-13-refactoring-doc-followups.md）「交给协调者」第 2 条，`apps/e2e/AGENTS.md`，`apps/e2e/src/transcript-check.ts`、`src/codex.ts`（`codexUserTexts`）、`src/transcript.ts`，`test/transcript-check.test.ts`、`test/stack.e2e.test.ts`、`test/codex-stack.e2e.test.ts`；P7 的 Codex 走查报告 `tmp/2026-10-12-structure-refactoring/p7/codex-walk/report.md`（有真实 Codex 记录的样子和逐字核对的做法）。

问题：`check-transcripts` 不区分 Agent，每条会话都到 claude 的 `projects/` 下找记录，Codex 会话一律报 `FAIL 找到 claude 会话 <thread id> 的记录`，`up --codex` 环境里全量检查必然不通过，Codex 只能手工核对。

已定的行为（用户定了前两条，其余是协调者的建议，查证后有更好的做法可以改，在总结里说明）：

| 问题 | 决定 |
|---|---|
| 怎么选 Agent | 必须带 `--agent <claude\|codex>`。缺少或写错时报用法错误、退出码非 0，并列出可用的名字；不再有隐含的「全部」。 |
| Codex 怎么核对 | 读 Codex 自己的原生记录，按 Codex 记录的形态做与 Claude 同等的核对：首条消息（预览或 `--expect`）、时间线上的消息（送达与否）、自动恢复的 `Continue.`、提问回答（常规与 detached）、plan 批注与执行、恢复沿用同一 thread。识别真实用户输入要过滤 environment_context 等非用户文本（规则见 acceptance.md 第 92 行），格式认不出时报不通过，不把空结果当通过。 |
| 一个 Issue 里有两种 Agent | 按会话过滤，不按 Issue：执行 Plan 可以换 Agent（例如 Claude 规划、Codex 执行）。`--agent claude` 只核对 Claude 会话，另一种 Agent 的会话列成「跳过（codex，用 --agent codex 核对）」，不计入失败；`--agent codex` 反之。跨 Agent 执行时，执行会话的首条消息照 Server 实际拼的内容核对（`apps/server/src/domain/prompt.ts` 一带）。 |
| 什么都没核对到 | 选定范围（全部，或 `--issue` 指定的 Issue）里没有这种 Agent 的会话时报不通过并说明，避免空跑通过。 |
| Codex 记录在哪 | 环境运行中在 stack 的隔离 `CODEX_HOME`（`stack status` 打印的临时目录下），从 stack 状态里取，不要让用户传路径。 |

做法：新行为先写测试（`transcript-check.test.ts` 的写法，记录由测试自己写；Codex 记录的样例以 P7 归档的真实记录为准，去掉无关和敏感字段），覆盖上表每一行，再实现。`stack.e2e.test.ts` 里现有的调用改成带 `--agent claude`，并加上缺少 `--agent` 时的用法错误；`codex-stack.e2e.test.ts` 加一次 `check-transcripts --agent codex` 的真实核对（跑 Codex 真实联调，命令见 `kb/docs/acceptance.md` 的命令表；Claude 的 stack 检查按 `apps/e2e/AGENTS.md` 跑）。改完同步更新 `kb/docs/stack.md`、`kb/docs/acceptance.md`（所有 `check-transcripts` 用法都带上 `--agent`，删掉「Codex 一律不通过、逐个带 `--issue`」的绕法）、`apps/e2e/AGENTS.md`。

只改 `apps/e2e` 和上面这几份文档，不改产品代码。核对中发现产品的真实问题（例如 Codex 收到的内容和页面不一致）时，保留证据、写进「交给协调者」，不要顺手修。你这周的 Codex 额度不多（约 17%）：按「测试 → 实现 → 文档」分步提交，每一步自身完整，额度中断时已提交的部分仍然可用，并在总结或终端里写清做到了哪一步。总结 slug 用 `check-transcripts-by-agent`。
