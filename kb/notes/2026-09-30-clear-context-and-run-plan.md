---
created: 2026-09-30
tags:
  - claude-code
  - plan-mode
  - m2
  - research
---

# 终端里"清空上下文并执行 plan"做了什么（Claude Code 2.1.283）

做 Plan 审阅之前的调研。用户要的"执行 Plan"，对应终端里 claude 请求退出 plan mode 时的选项 "Yes, clear context (13% used) and bypass permissions"。这份笔记记录这个选项实际做了什么，依据是用户 2026-09-30 在 `demo-app` 项目里的一次实验。

## 结论

**它不在原来的会话里退出 plan mode，而是另起一个新会话。**

- 原来的规划会话（`09822648-b00f-4c13-9864-f7530a30b9a9`）停在 `ExitPlanMode` 这次调用上，会话记录里没有它的工具结果，之后没有新的内容，这个会话就此结束。
- 新会话（`881b4917-7508-40c5-a0ec-7e6417292bac`）大约 1.5 分钟后开始：
  - 会话 ID 是新的；
  - 记录开头的模式是 `normal`，权限模式是 `bypassPermissions`；
  - 第一条用户消息由 Claude Code 自己生成（见下一节）；
  - 这条消息的记录带有 `origin: { kind: "auto-continuation" }` 和 `planContent`（plan 全文），`slug` 与规划会话相同（`swirling-forging-milner`，也是 plan 文件的名字）。
- 新会话里 claude 直接开始执行：读代码、跑命令，没有再请求许可。

所以，此前"批准 plan 时带 `updatedPermissions` 切到最大权限，并把会话的 `planMode` 改为 false"的设想可以放弃：规划会话不需要切换模式，结束它，再以最大权限启动一个新会话即可。

## 新会话的第一条消息

全文结构如下（逐字核对过）：

```
Implement the following plan:

{plan 文件的全文}

If you need specific details from before exiting plan mode (like exact code snippets, error messages, or content you generated), read the full transcript at: {规划会话的会话记录的绝对路径}
```

- `{plan 文件的全文}` 与 `~/.claude/plans/swirling-forging-milner.md` 逐字相同，也与记录里的 `planContent` 相同。结合 `kb/docs/claude-code-behavior.md` 的 E7（`ExitPlanMode` 的 `input.plan` 与 plan 文件逐字相同），plan 全文可以直接取自请求的 `input.plan`，或者经 Dispatcher 读 `planFilePath`。
- plan 与最后一句之间隔一个空行；最后一句之后有一个换行。
- 最后一句指向规划会话的记录文件（`~/.claude/projects/<项目目录名>/<会话 ID>.jsonl`）。新会话里的 claude 需要规划时的细节，可以自己去读。

## 对 Vibench 的含义（推测，待计划确认）

- "执行 Plan"大致是：结束规划会话的 claude 进程（它等待中的 `ExitPlanMode` 请求随之作废），再以最大权限、不带 plan mode 启动一个**新的** claude 会话，第一条消息按上面的格式生成。
- 这会让一个 Issue 先后有两个 claude 会话。Server 现在是一个 Issue 一个会话，数据怎么表示要在计划里定。
- 规划会话记录的路径由 claude 的会话 ID 和项目目录决定，Server 不碰用户的机器，路径要由 Dispatcher 提供或按规则推出。
- 第一条消息是 Server 拼出来的文字，属于 AGENTS.md「用户写的内容原样发送」里的拼接，要在规则里写明。
- 没有核实的：SDK 是否有直接触发"清空上下文并执行"的办法（例如权限回调的某个返回值）。要在计划阶段查 SDK 的类型定义和 Claude Code 的代码。如果有，优先用它，和终端的行为一致。

## 相关

- `kb/notes/2026-09-29-ask-user-question-answer-format.md`：同一次实验的前半段（提问和 Chat about this）。
- `kb/docs/claude-code-behavior.md`：E5–E10（plan mode 启动、plan 文件、批准和驳回）。
- `kb/notes/2026-09-30-plan-review-requirements.md`：据此整理的 Plan 审阅需求。
