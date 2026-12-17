---
created: 2026-12-04
tags:
  - coordinator
  - question
  - claude-code
---

# 参考：Claude Code 的 `AskUserQuestion` 一次问几个

给「`ask_user` 要不要改成一次问几个」做参考（回顾 `kb/reviews/coordinator/2026-12-04-tinyhost-version-download.md` 第 2、3 条）。

## Claude Code 的做法

**一次调用可以问 1 到 4 个问题。** 输入是 `questions` 数组，每一项：

| 字段 | 说明 |
|---|---|
| `question` | 完整的问题，以问号结尾 |
| `header` | 最多 12 个字的短标签，界面上当作这一题的标签页 |
| `options` | 2 到 4 个选项，每个是 `label` 加 `description`；单选时可以带 `preview`（代码、界面草图），界面左右并排比较 |
| `multiSelect` | 这一题能不能多选 |

「其他」（自己写）由界面自动加，不在选项里。推荐的选项放第一个，label 末尾写「(Recommended)」。工具说明要求：只问真正要用户定的事。

**回答一次交回。** 结果是 `answers`（问题原文 → 选的 label，多选时几个），可选的 `annotations` 按题带上用户的附注和选中的 preview。claude 收到这一个结果后才往下做，所以几题答完才算一次。Claude Code 的终端界面按题分标签页，可以来回切换，最后有一步核对再提交（这一句是凭使用经验，没有对照源码）。

依据：本会话里可以调用的 `AskUserQuestion` 工具定义（字段、条数上限、preview、Other 自动加）；`kb/docs/claude-code-behavior.md` E1（输入是 `questions` 数组，回答经 `updatedInput.answers` 交回）。

## 真实使用中一次问几个（live 库，只读）

Issue 会话里 claude 发起的 `AskUserQuestion`，共 43 次：

| 一次问几题 | 次数 |
|---|---|
| 1 | 8 |
| 2 | 15 |
| 3 | 10 |
| 4 | 10 |

81% 的调用不止一题，问到上限 4 题的有 10 次。多选题出现过 7 次。42 次被回答，1 次被取消。

Vibench 的 Issue 会话已经在显示和回答多题提问：时间线的提问卡片（`apps/web/src/features/timeline/QuestionForm.tsx`）几题加整体想法一次提交，Storybook 有手写的多选样例 `apps/web/src/storybook/data/multi-select-question.handwritten.json`。

## 和 `ask_user` 的对照

| | Claude Code `AskUserQuestion` | Coordinator `ask_user` |
|---|---|---|
| 一次调用 | 1–4 题 | 1 题 |
| 每题 | 问题、短标签、2–4 个选项、可多选、preview | 问题、`impact`、选项（`name`、`description`）、`recommend`、`for_worker`、`links` |
| 生命周期 | 整组一次答，答完才继续 | 每题一张卡、一个短 ID（Q1）、可以单独 `cancel_question`、单独通知 |
| 等待 | claude 停在这次调用上 | Router 不停，答案作为 `user.answer` 进下一个 batch |
| 回答送达 | 一次 | 每题一次（回顾里三题叫醒 Router 三次） |

## 可选的做法

- **A 工具不变，按回合推断成组**：同一个 Router 回合里提出的 Question 算一组（`crd_entries.by_batch`），界面成组显示、一次提交。不动工具和表；但组是推断出来的，Router 分两个回合问的相关问题不会成组。
- **B `ask_user` 改成问一组**：参数变成 `questions[]`，一次调用就是一组，组是数据。Question 的生命周期、短 ID、取消、通知都要改成按组，或者再分成「组」和「题」两层，改动大（第 9 期和 API 83 已经按单题做了界面）。
- **C 一次调用建几张卡，带同一个组号**（我推荐）：`ask_user` 接受 `questions[]`（1–4 题，各自有选项和 `recommend`，`impact` 和 `for_worker` 可以整组一份），每题仍是一个 Question（Q1、Q2…），`cancel_question` 仍按题；新加一列记它们来自同一次调用。界面按组展开、逐题作答、整组一次提交，回答进同一个 batch。组是用户看得见的结构（看在一起、答在一起），所以值得做成数据，而不是推断。

推测（没有实测）：Claude 的模型熟悉 `AskUserQuestion` 的数组形状，参数是数组时，Router 更可能把相关的问题放进同一次调用；改成 C 之后，提示词里只需要一句「相关的问题一次问」。
