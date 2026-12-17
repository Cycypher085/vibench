---
created: 2026-09-28
tags:
  - tech-verification
  - claude-agent-sdk
  - dispatcher
---

# 技术验证结论（T1–T6）

> 对应 `kb/plans/2026-09-28-mvp-prd.md` 第 10 节。脚本在 `experiments/`，运行方法见 `experiments/README.md`。
> 环境：Claude Code 2.1.283，`@anthropic-ai/claude-agent-sdk` 0.3.283，Bun 1.2.6，macOS arm64。实验会话使用 `claude-sonnet-5`。
> 状态：实验已按用户要求于 2026-09-28 全部终止，没有残留进程。T1、T2、T3、T6 有结论；T5 只完成了 10 分钟一组；T4 没有做。

## 结论总表

| 编号 | 问题 | 结论 | 对实现的影响 |
|---|---|---|---|
| T1 | 最大权限下，提问和退出 plan mode 是否仍交给回调 | **是**。其他工具不经过回调。 | 每个会话都必须传权限回调，否则提问工具对模型不可用。 |
| T2 | 发送 `/plan ` 前缀能否进入 plan mode | **不能**。得到 `/plan isn't available in this environment.`，会话直接结束。 | plan mode 用 SDK 的 plan 权限模式开启，发送内容不加前缀。 |
| T3 | plan 文件路径能否可靠得到 | **能**。路径在退出 plan mode 请求的参数 `planFilePath` 里。 | plan mode 的路径不需要 Side Agent 判断。 |
| T4 | Side Agent 生成卡片补充内容的耗时 | **未验证**。 | 卡片补充内容的加载体验暂时没有数据支撑。 |
| T5 | 回调长时间挂起时会话是否稳定 | **10 分钟通过**，1 小时和 4 小时未验证。 | 数小时的等待仍需验证。 |
| T6 | Dispatcher 能否用 Bun 编译成单个二进制 | **能**，但必须显式传入 `claude` 的路径。 | claude 的路径要作为 Dispatcher 的配置项。 |

## 验证中发现的、PRD 没有预料到的事

1. **回合结束不等于会话停下来。** Claude 会把探索任务交给后台子 agent，然后结束当前回合（输出类似"探索在后台进行，完成后我会继续"）。后台任务完成后，会话自己开始下一个回合。5 次 plan mode 运行里出现了 2 次。判断会话真的停下来，要同时满足：收到 `result`；最近一条 `system/background_tasks_changed` 消息的任务列表为空。
2. **批准 plan 后权限模式默认变成 `default`，不是最大权限。** 此后每个工具调用都会来请求许可。批准时要在回调的返回值里带上 `updatedPermissions: [{type: "setMode", mode: "bypassPermissions", destination: "session"}]`，并且启动会话时传 `allowDangerouslySkipPermissions: true`。
3. **被打断的回合以"出错"的形式结束。** 打断后收到的 `result` 消息 `subtype` 是 `error_during_execution`，与真正出错时相同。要靠"自己刚发过打断"来区分两者。证据见下文"打断、追加消息、恢复"。
4. **不传权限回调时，提问工具不存在。** 模型会回答"这个环境里没有 AskUserQuestion 工具"，然后改用文字提问。
5. **SDK 会打印一条有误导性的警告**：`canUseTool will not be invoked: permissionMode 'bypassPermissions' auto-approves every tool call`。实际上提问和退出 plan mode 仍然会调用回调。这条警告可以忽略。

## T1 最大权限下的回调

| 场景 | 权限模式 | 回调 | 结果 |
|---|---|---|---|
| `t1-ask-bypass` | 最大权限 | 有 | 回调收到 `AskUserQuestion`，答案回传后 Claude 复述正确。 |
| `t1-ask-default` | 默认 | 有 | 同上。 |
| `t1-ask-bypass-user-settings` | 最大权限，加载用户设置 | 有 | 同上。用户的 hook 和插件没有干扰。 |
| `t1-ask-bypass-hook-only` | 最大权限 | 无 | 模型找不到提问工具，改用文字提问。 |
| `t2-plan-then-bypass` | plan → 最大权限 | 有 | 回调收到 2 次 `ExitPlanMode`；切到最大权限后，Edit、Bash 不再经过回调。 |

回答提问的方式：回调返回 `{behavior: "allow", updatedInput: {...原输入, answers: {"<问题原文>": "<选项标签>"}}}`。

工具调用前的 hook 在所有场景下都会触发，可以用来旁路记录，但不能代替回调。

未验证：用 hook 的 `defer` 决定让进程退出、之后再恢复的方式。

## T2 进入 plan mode 的方式

| 方式 | 结果 |
|---|---|
| 第一条消息为 `/plan <任务>` | 失败。返回 `/plan isn't available in this environment.`，`num_turns=0`，没有调用模型。 |
| 启动时指定 `permissionMode: "plan"` | 成功。Claude 只读探索，把 plan 写入文件，然后请求退出 plan mode。 |

加载用户设置后，初始化消息里列出 136 个可用的斜杠命令，其中没有 `plan`。

驳回和批准的行为：

- 驳回：回调返回 `{behavior: "deny", message: "<批注内容>"}`。Claude 收到批注，修改 plan 文件，再次请求退出。实测一次驳回后 plan 按要求增加了章节。
- 批准：回调返回 `{behavior: "allow", updatedInput: <原输入>, updatedPermissions: [...]}`。工具结果为 `User has approved your plan. You can now start coding…Your plan has been saved to: <路径>`，Claude 随即开始执行。

两种批准方式的对比：

| 批准时是否带 `updatedPermissions` | 批准后的权限模式 | 执行阶段 |
|---|---|---|
| 不带（`t2-plan-mode-option`） | `default` | Edit、Bash 每次调用都经过回调。 |
| 带，设为最大权限（`t2-plan-then-bypass`） | `bypassPermissions` | 不再经过回调。 |

未验证：会话进行到一半时切入 plan mode。

## T3 plan 文件路径

plan mode 下，路径出现在四个位置，任取其一即可：

| 位置 | 示例 |
|---|---|
| 退出 plan mode 请求的参数 `planFilePath` | `/Users/alice/.claude/plans/add-js-subtract-ancient-hennessy.md` |
| 写 plan 时的 Write 工具调用参数 `file_path` | 同上 |
| 修改 plan 时的 Edit 工具调用参数 `file_path` | 同上 |
| 批准后的工具结果文本 | `Your plan has been saved to: …` |

5 次 plan mode 运行，每次的请求参数里都有 `planFilePath`，文件都在 `~/.claude/plans/` 下并且存在。请求参数里同时带有 plan 全文（`plan` 字段）。

用户指定路径的情况（`t3-plan-to-file`）：Claude 用 Write 工具写到了指定的 `docs/plan-subtract.md`，路径在工具调用参数里。这种情况没有退出 plan mode 的请求，回合以普通文字结束，需要 Side Agent 判断"这是一份等待确认的 plan"。

Dispatcher 需要能读取项目目录之外的 `~/.claude/plans/`。

## T4 Side Agent 耗时

未验证。实验终止时还没有开始测量。

## T5 回调长时间挂起

| 挂起时长 | 结果 |
|---|---|
| 10 分钟 | 通过。回调在第 6 秒收到提问，第 606 秒回答，Claude 在第 611 秒给出正确的复述。 |
| 1 小时 | 未验证。运行约 13 分钟时被终止，此时仍在正常挂起。 |
| 4 小时 | 未验证。同上。 |

SDK 类型定义里的注释写明许可请求没有等待期限：`permission prompts have no park deadline`。这是官方的说法，不是实测结果。

## T6 用 Bun 编译成单个二进制

```bash
bun build --compile bun-compile/minimal.ts --outfile logs/bun/dispatcher-bin
```

| 项目 | 结果 |
|---|---|
| 能否编译 | 能。 |
| 二进制大小 | 55 MB。 |
| 不指定 `claude` 路径 | 失败。报错 `Native CLI binary for darwin-arm64 not found`，因为 SDK 自带的命令行没有被打进二进制。 |
| 指定系统里的 `claude` 路径 | 成功。在仓库之外的目录运行，带提问的会话正常完成。 |

官方 Agent SDK 只有 Python 和 TypeScript 两个版本（来自文档检索子任务的报告，出处 `code.claude.com/docs/en/agent-sdk/overview`，我没有逐条复核）。

## 打断、追加消息、恢复

这三项是在一次不经过 SDK、直接与 `claude` 命令行通信的实验里验证的。该方案已废弃，脚本已删除，保留在提交 `ccece90` 里。

| 行为 | 观察到的结果 |
|---|---|
| 打断正在运行的回合 | 打断请求立即得到回应；回合以 `subtype` 为 `error_during_execution` 的 `result` 结束；之后会话仍可继续对话。 |
| 同一会话追加消息 | 第二条消息能引用第一条的内容。 |
| 用会话 ID 恢复 | 新进程里上下文仍在，会话 ID 不变。 |

技术验证没有用 SDK 复测这三项。之后 Dispatcher 的开发补上了：`apps/dispatcher/test/sdk-driver.real.test.ts` 用 SDK 驱动真实的 claude，覆盖了打断（回合以 `error_during_execution` 结束）、追加消息和恢复。
