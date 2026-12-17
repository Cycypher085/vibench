---
created: 2026-11-04
tags:
  - brief
  - attachments
---

# 执行 brief：Issue 附件

- **执行者**：claude，herdr tab `issue-attachments`。在当前 checkout 的 `master` 上工作，不建 worktree、不建分支。
- **brief 作者**：统筹会话（claude）。PRD 已和用户确认；Tech Design 是统筹会话调研代码后写的，用户没有逐条确认。
- **开工前读**：
  - `AGENTS.md`
  - `kb/plans/2026-11-04-issue-attachments.md`：全部要求都在这里，本文件只讲怎么做。
  - plan 里点到的各模块 `AGENTS.md` 和 `kb/docs/*`，进哪个目录前读哪个。
  - 本机 codex 0.166.0 生成的 app-server 类型在 `tmp/codex-ts/`（`v2/UserInput.ts` 里有 `localImage`），可以直接参考。

## 目标

按 plan 实现 Issue 附件：

- Web：描述里粘贴、拖拽、点按插入任意文件，描述下方显示附件区域。
- Server：存储、绑定、投递。
- Dispatcher：写附件文件；首条消息里的图片给 Claude 用 image 块、给 Codex 用 `localImage`。
- CLI：`vibench issue` 列出附件。

## 完成的标准

- plan「实施步骤」1–12 全部勾上；做不到的那一步写明原因，留在没勾的状态。
- plan「测试与验证」表里每条验收标准，都有对应的自动测试通过，或者有实机走查的截图或输出作证。
- 收尾时改到的包各跑一次 `pnpm test` 并全部通过，根目录 `pnpm typecheck` 通过。失败的就修好；修不好的写进总结和 `kb/known-issues.md`。
- 走查截图在 `tmp/2026-11-04-issue-attachments/`。会话总结写在 `私有归档·2026-11-04-issue-attachments.md`（用 `/kb ss`）。

## 已经定下的事

| 问题 | 决定 | 谁定的 |
|---|---|---|
| 占位符样式 | `![[文件名]]`；只有对得上本 Issue 附件名的才算 | 用户 |
| 描述里删掉了占位符的附件 | 保留，标「未在描述中引用」，启动时列在第一条消息末尾 | 用户 |
| 附件能否在启动后增删 | 不能，和描述一样只在草稿期可改 | 统筹（跟随现有的描述锁定规则，用户已确认 PRD） |
| 图片怎么给 Agent | 路径换进文字，符合条件的图片再原生附上 | 统筹（用户确认了 PRD） |
| 存储、上传、投递、协议的做法 | 见 plan「方案」的 10 条决策 | 统筹，未经用户逐条确认 |

- Tech Design 里的做法，实现时发现不对可以改：直接改 plan 对应段落，写一句原因，并在总结里列出。
- **会改变 PRD 里用户看得到的行为**的改动，先停下来，在终端里说明情况和可选做法，等用户回复。

## 范围之外

plan「不做的事」一节，另外：

- 不部署 live，不碰 `vibench-live/` 和 `.live/`，不发布托管 Web 和中转。
- 不在 Orbit 上装卸任何东西。多设备只在 Orbit 在线时测，按 `AGENTS.md`「多设备」的规矩来。
- 在会话消息、回答、批注里贴图是下一步的事，这次不做。

## 怎么做

- **先写测试**：数据和逻辑先写行为测试，再实现；Web 的状态用 Storybook 故事和断言验收。
- **测试按改动跑，全量只在收尾跑一次**：全量很重，会让机器过热。不要把全量放到后台跑着同时接着改代码。
- **dev 环境**：
  - `process-compose` 的 dev 组如果已经在运行，就直接用，别停。
  - `PROTOCOL_VERSION` 升级后 dev 的 dispatcher 会退出，用 `process-compose process start dispatcher` 拉起。
  - 改表结构前读 `apps/server/AGENTS.md`「迁移」：dev Server 一改代码就重启并执行迁移，所以迁移要在拷贝上生成和演练。
- **实机走查**：
  - 用 `pnpm stack --hosted`，不用 dev 组。按 plan「测试与验证」里列的 `kb/docs/acceptance.md` 步骤走。
  - 走查前按全局规则用 `agent-inspect-session.sh` 看 context 占用：超过 40% 时用 `/herdr` 开新 tab 交给别的 agent 验收（优先 codex），把 plan 和本 brief 给它。
  - 用完关掉自己起的 stack 和浏览器（`mac-dev-cleanup --only browser --min-age 2`）。
- **用户写的内容原样发送**是项目的硬规则。这次新增的例外只有 plan 里写明的那一处（占位符换路径、末尾列未引用附件），不要扩大。

## 约束

- **同一个 checkout 里还有别的 agent**（例如正在收尾验收的 `pda-rerun`），git 的 index 是共用的：
  - 提交一律 `git commit -- <路径>`，只带自己改的文件，不要 `git add -A`，也不要 `git commit -a`。
  - 不要动别人的 `tmp/` 子目录。
- **提交拆分**：
  - `packages/protocol`、`packages/http`、`packages/connection` 的改动各自单独提交，提交说明写明原因。
  - 各 app 按模块提交，文档和对应代码一起提交。
  - 不 push，不合并到任何别的分支。
- 每完成一步就提交，并勾选 plan 的步骤。
- **共用文件**：
  - `kb/known-issues.md` 由你按 `/kb` 规则维护。
  - `kb/next-up.md` 和 `kb/todo.md` 不要改：要留到以后的事写进总结的「后续」一节，由统筹会话转记。
  - `AGENTS.md` 只改 plan 里说的那一处。

## 做完时

- 会话总结写在 `私有归档·2026-11-04-issue-attachments.md`，内容包括：
  - 做了什么、各步的提交。
  - 自己改了 Tech Design 的哪些地方、为什么。
  - 「风险与待定」里每一条的实测结论（大图、plan mode 读文件、claude 回显解析、iOS 照片、粘贴分类）。
  - 测试结果、走查截图路径、遗留问题、后续。
- 提交总结之后，在终端里回复一段简短的汇报：总结路径、提交列表、有没有没做完的步骤。
