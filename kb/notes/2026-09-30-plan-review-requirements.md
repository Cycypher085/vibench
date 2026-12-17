---
created: 2026-09-30
tags:
  - m2
  - plan-review
  - requirements
---

# Plan 审阅：用户的需求，以及写计划的会话要做的事

用户 2026-09-30 提出的 Plan 审阅需求，整理给负责写开发计划的会话（herdr tab `plan-review-plan`，Fable）。整理的是统筹会话（`vibench: cl`，tab 3），它刚带完提问卡片（`kb/plans/2026-09-29-question-card.md`）。"用户"开头的条目是用户的原意，"统筹会话"开头的是我的补充和推测，你有依据认为不对，照你的判断写进计划，并告诉用户。

## 用户的需求

1. **plan 文件的小卡片**：claude 在 plan mode 里给出最终结果（请求退出 plan mode）时，要解析出 plan 文件的位置。Issue 页的时间线上只显示"有这样一个 plan 文件"的小卡片，不直接显示原文，因为在 Issue 页下方显示全文太局促。
2. **独立的 Plan 审阅页面**：点这张小卡片，打开一个独立的 Plan 审阅页面：
   - 用 Markdown 渲染 plan 的内容；
   - 可以批注：选中一段文字后，弹出批注按钮，或者直接弹出输入框；
   - 输入内容、点确认后，批注就加上了，显示在右侧的侧边栏里。
3. **参考实现**：批注在另一个项目 `../reference-app`（`/Users/alice/Code/reference-app`）里有成熟的实现，直接参考它用的库和代码写法。唯一的不同：那边有高亮，我们不需要高亮，只做批注。**用 subagent 去调研那个项目和它的批注实现，不要自己去读。**
4. **发给 Claude，多轮修改**：批注做完后，用户点页面顶部的"发送给 Claude"。后台把所有批注连同用户的评论生成一段完整的文字，格式是 Markdown 的引用块（被批注的原文）加下一行文字（用户的评论），发给 plan mode 里的 claude，让它继续改进 plan。这个过程可以循环多次，直到用户觉得 plan 没有问题。
5. **执行 Plan**：用户觉得没问题时，在 Issue 页上点"执行 Plan"。它相当于终端里 claude 请求退出 plan mode 时的 "Yes, clear context and bypass permissions"。
6. **更正之前的判断**：不需要改 plan mode，也不需要在批准时把会话的 `planMode` 改为 false，因为 plan mode 本身就带有"结束并执行 plan"的功能。
7. **计划由新的会话来写**：统筹会话的上下文已经太多。

## 统筹会话已经查清的事

- **"清空上下文并执行"会另起一个新会话**：原会话停在 `ExitPlanMode` 上。新会话以最大权限启动，第一条消息是 `Implement the following plan:` 加 plan 全文，再加一句指向原会话记录的话。详细格式和对 Vibench 的含义见 `kb/notes/2026-09-30-clear-context-and-run-plan.md`。
- **把批注发给 claude，就是驳回 `ExitPlanMode`**：`deny` 带的 `message` 原样成为 claude 收到的工具结果，回合继续，claude 修改同一个 plan 文件后再次请求退出 plan mode。这些都有测试守着，见 `kb/docs/claude-code-behavior.md` 的 E10。plan 全文就在请求的 `input.plan` 里，与 plan 文件逐字相同（E7）；文件路径在 `input.planFilePath`（E6）。
- **真实数据现成**：dev 组里有一个 plan mode 的会话，claude 正在请求退出 plan mode：
  - claude 会话 ID 是 `14a1fb06-045b-4f53-8d79-b9120a522899`，plan 文件是 `~/.claude/plans/issues-issue-eventual-lemon.md`；
  - 它的提问是 9/29 17:11 发出的，用户 9/30 10:05 在新的提问卡片上回答，中间机器睡眠过，claude 照常继续；
  - 请求的 `input` 可以从 `~/.claude/projects/-Users-alice-Code-vibench/14a1fb06-045b-4f53-8d79-b9120a522899.jsonl` 里取出来，照上次的做法固化成测试数据（`tmp/2026-09-29-question-card/sources/` 是上次的样子）。
  - **不要重启 dev 组的 dispatcher，也不要替用户回答它**：那是用户自己的会话，重启会结束它。
- **提问卡片已经做完**，这次可以照着做：接口的约定、故事的组织、两个 agent 的分工、验收走查。见 `kb/plans/2026-09-29-question-card.md`、`私有归档·2026-09-29-question-card-web.md`、`私有归档·2026-09-29-question-card-server.md`。

## 统筹会话看到的、计划里要定的问题

下面是我能想到的，不全，你读完代码会有更多。关键的几个请用提问工具问用户，不要自己定。

- **一个 Issue 两个会话**：执行时另起新会话，Server 现在是一个 Issue 一个会话。时间线怎么显示两段、恢复会话恢复哪一个、Issue 的状态怎么变，都要定。
- **批注的粒度与 PRD 不同**：用户要的是选中任意一段文字，PRD 5.6 写的是按块批注、"不支持任意文本高亮"。计划要按用户的要求写，并改 PRD 5.6。
- **发给 claude 的文字的确切模板**：
  - 每条批注是"引用块 + 下一行评论"。被引用的原文跨多行时，每一行都要加 `>`。
  - 除了逐条批注，要不要再有一段整体意见，问用户。
  - 这是 Server 拼出来的文字，AGENTS.md「用户写的内容原样发送」要多写一处；"执行 Plan"的第一条消息也是。
- **批注存在哪里**：是存进 Server（换设备还在，也是 PRD 里"决策记录"的一部分），还是只在浏览器里。多轮修改之间，旧的 plan 和它的批注要不要保留成历史（PRD 5.6 的"再审"）。
- **手机上怎么办**：右侧侧边栏是宽屏的样子。上一轮用户明确要求手机和宽屏分开设计（手机上一题一个 Tab），这次手机上的选中文字、批注列表怎么放，要问用户。
- **执行的选项**：终端里除了"清空上下文并执行"，还有"保留上下文并执行""不改，继续规划"等。只做清空上下文这一种，还是也给其他选项，问用户。
- **SDK 能不能直接做到"清空上下文并执行"**：查 Agent SDK 的类型定义和 Claude Code 的代码（方法见 `kb/notes/2026-09-29-ask-user-question-answer-format.md` 末尾）。做不到就由 Server 结束旧会话、启动新会话。
- **工作区写锁**：PRD 5.3 说批准 plan 时申请写锁，这属于 M4 的调度。统筹会话认为这次不做，在计划里写明。

## 你（写计划的会话）要做的

1. 读：`AGENTS.md`；PRD（`kb/plans/2026-09-28-mvp-prd.md`）5.2、5.4、5.6；本文件；上面提到的两份笔记；`kb/plans/2026-09-29-question-card.md`（接口约定和分工都可以参考）；`kb/docs/claude-code-behavior.md` 的 E 组；`kb/known-issues.md` 里和 plan、提问有关的条目；`apps/server/README.md`「会话」；`kb/docs/storybook.md`；`apps/web/DESIGN.md`。
2. 起一个 subagent 调研 `../reference-app` 的批注实现：用了哪些库，选中文字怎么定位、怎么弹出输入框，批注怎么存、怎么和原文对应，侧边栏怎么排，手机上怎么处理，去掉高亮要改哪些地方。结论写进 `kb/notes/2026-09-30-annotation-library-research.md`。你自己不要去读那个项目。
3. 把关键的设计问题问用户，得到答案后写开发计划：`kb/plans/2026-09-30-plan-review.md`，写法照 `kb/plans/2026-09-29-question-card.md`（执行者、已经定下的事、两边共同遵守的约定、各自的步骤、完成的标志、不做的事）。像上次一样，先在 Storybook 里做出来、用户确认样式后再接进页面，除非用户另有安排。
4. 计划写完、提交后告诉用户，**不要开始实现，也不要派 agent**，等用户决定。

约束：在当前 checkout 的 master 上，只写 `kb/` 下的文件，`git add` 写具体路径，不 push。不读 `.live/`。`kb/next-up.md`、`AGENTS.md` 由统筹会话改，你不要动；需要改的写在计划里。
