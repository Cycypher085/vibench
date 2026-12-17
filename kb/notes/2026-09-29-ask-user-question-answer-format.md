---
created: 2026-09-29
tags:
  - claude-code
  - ask-user-question
  - m2
  - research
---

# AskUserQuestion 的回答怎样交给 claude（Claude Code 2.1.283）

做提问卡片之前的调研：权限回调能用哪些字段回答提问，claude 最后收到的工具结果是什么文字，终端里的 Submit 和 "Chat about this" 各自做了什么。结论决定了 `kb/plans/2026-09-29-question-card.md` 的回传规则。

> **更正（2026-09-29，做提问卡片时对着真实 claude 实测）**：下面"回调可以用的字段"一节里的检查，是从二进制里读到的一套代码（`admitCardAnswer`），经过 SDK 的权限回调回答时**没有执行**。实测多选题的答案给数组时，Claude Code 接受，但放进工具结果时各项只用 `,` 连接，没有空格、不加引号（`"问题"="单元测试,类型检查"`）。所以 Server 没有照计划发数组，而是自己连成字符串：label 用 `", "` 连接，带 `", "` 或 `"` 的 label 写成 JSON 字符串（终端的格式），用户自己输入的放最后、不改动。"claude 收到的工具结果"一节的三种文字实测成立。现在的依据见 `kb/docs/claude-code-behavior.md` 的 E13–E16。

依据有三种：Claude Code 2.1.283 二进制里的代码（`strings` 导出后阅读，方法见文末）；两份真实会话记录；M2 动工前测试里的 E10。二进制里读到的部分没有测试守着，计划里会补真实 claude 的测试。

## 回调可以用的字段

SDK 的权限回调返回 `allow` 时，`updatedInput` 除了原样带回的输入，可以加这几个字段（Claude Code 检查后才接受，函数在二进制里）：

| 字段 | 内容 | 检查 |
|---|---|---|
| `answers` | `{ 问题原文: 答案 }`。单选是字符串（选项的 label，或用户自己输入的文字）；多选可以是字符串数组，Claude Code 用 `", "` 连接，label 里有 `", "` 或 `"` 时加引号 | 键必须是某一题的原文；多选的数组最多比选项数多 1 个（留给自己输入的）；每个答案不超过 8192 字符 |
| `annotations` | `{ 问题原文: { notes?, preview? } }`，每题的补充说明 | `notes` 不超过 8192 字符；`preview` 必须是某个选项的 preview |
| `response` | 整体的自由回应 | 不超过 8192 字符 |
| `followUp` | 用户要求再问一轮 | 只在题目带 `kind` 的扩展格式里允许 |

答案、补充说明、回应合计不超过 32768 字符。原有的字段不能改，不认识的字段不接受，`afkTimeoutMs` 不能由回调给出。检查不通过时 Claude Code 怎么处理，没有读到。

## claude 收到的工具结果

Claude Code 按下面的顺序决定工具结果的文字（`mapToolResultToToolResultBlockParam`）：

1. 有 `response`（非空白）：`The user responded: {response}`。**同时给的 `answers`、`annotations` 全部不出现。**
2. 否则，有回答或补充说明的题逐一写成 `"问题"="答案"`（有补充说明时后面加 ` notes: …`），用 `", "` 连接。没回答也没补充说明的题不出现。
   - 每个答案都是选项的 label，没有补充说明：`Your questions have been answered: {列表}. You can now continue with these answers in mind.`
   - 有自己输入的答案或补充说明：`The user answered: {列表}. Read the answers carefully — they may request clarification, changes, or that you not proceed — and follow what they actually say.`
3. 什么都没有：`The user did not answer the questions.`

所以"只答一部分"本身是支持的：没答的题 claude 看不到，也不会被告知跳过了。`response` 不能和已选的答案一起用。

## 终端里的两个操作

- **Submit**：`allow`，`updatedInput` 是原输入加上 `answers` 和 `annotations`。结果文字见上一节。
- **Chat about this**：`deny`，驳回理由由界面按模板生成。用户在 `demo-app` 项目里实测（会话 `09822648-b00f-4c13-9864-f7530a30b9a9`，第 1、2 题选了选项，第 3 题没答），claude 收到的工具结果是 `is_error: true`，全文：

```
The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file). To tell you how to proceed, the user said:
The user wants to clarify these questions.
    This means they may have additional information, context or questions for you.
    Take their response into account and then reformulate the questions if appropriate.
    Start by asking them what they would like to clarify.

    Questions asked:
- "列表里收藏按钮很小（手机上约 20×20 像素），点卡片本来就会打开菜谱。列表里点收藏按钮要怎样？"
  Answer: 收藏，同时留在列表 (Recommended)
- "收藏的动效要做成什么样？"
  Answer: 几种动效轮着来
- "动效还没放完时又点了一次，怎么办？"
  (No answer provided)

Note: The user's next message may contain a correction or preference. Pay close attention — if they explain what went wrong or how they'd prefer you to work, consider saving that to memory for future sessions.
```

  第一句是终端拒绝任何工具并附理由时的通用开头，"The user wants to clarify…" 到列表结束是 Chat about this 的模板，最后的 Note 是另外加的。回合没有结束：claude 回了一句"前两个已经记下了……第三个你想先弄清楚哪一点？"，然后回合结束，用户再发普通消息。整个过程是两步。

## 经过 SDK 驳回时

M2 动工前的测试（`kb/docs/claude-code-behavior.md` 的 E10）实测过：回调返回 `deny` 时，`message` 一字不改地成为 claude 收到的工具结果，`is_error: true`，SDK 和 claude 都不加前缀，回合继续。所以终端的两种文字，Server 都能自己拼出来交给 claude，Dispatcher 和协议不用改。

## 我们的选择

- 卡片上没写整体想法：照终端的 Submit，`allow` 加 `answers`，只放答了的题。
- 写了整体想法：一步完成（用户 2026-09-29 决定）。`deny`，驳回理由用终端拒绝工具时的通用开头，接着是整体想法原文，再列出各题的回答（格式同 Chat about this 的列表）。claude 在同一个回合里直接回应。
  - 没有照搬 Chat about this 的两步：终端要分两步，是因为它的界面不能先写想法再提交；卡片是一起填完再提交的，没必要让 claude 先反问一句。两步还要依赖"回合进行中发来的消息怎么处理"，这一点没有测过。
  - 没有用 `response`：它会让已选的答案全部丢失。

## 怎么复查

Claude Code 升级后这些文字可能变。二进制在 `~/.local/share/claude/versions/<版本>`：

```bash
strings -n 8 ~/.local/share/claude/versions/2.1.283 > claude-strings.txt
python3 tmp/claude-strings-context.py claude-strings.txt 1500 1200 "no option selected" "wants to clarify these questions"
```

`tmp/claude-strings-context.py` 打印一段文字前后的内容（`tmp/` 不进仓库，脚本很短，没有了就重写一个）。计划里的真实 claude 测试会断言上面几种结果的全文，升级后跑那组测试即可，不必再读二进制。

## 相关

- `kb/plans/2026-09-29-question-card.md`：据此制定的开发计划。
- `kb/docs/claude-code-behavior.md`：E1（提问经过回调）、E10（驳回的 `message` 原样到达）。
- 真实数据：`tmp/2026-09-29-question-card/sources/`（dev 组里一次 plan mode 的提问；上面那次实验的提问和 claude 收到的全文）。
