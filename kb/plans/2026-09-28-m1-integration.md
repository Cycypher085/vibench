---
created: 2026-09-28
tags:
  - m1
  - integration
  - server
  - dispatcher
  - plan
---

# M1 任务说明：Server 与 Dispatcher 联调

> 执行者：integration tab。分支 `m1-integration`。
> 前提：`protocol-feedback` 分支已经合并到 master。
> 开始前阅读：`AGENTS.md`、`kb/docs/dispatcher-protocol.md`、`apps/server/README.md`、`apps/dispatcher/AGENTS.md`、`私有归档·2026-09-28-protocol-feedback.md`、`kb/known-issues.md`、`kb/plans/2026-09-28-mvp-prd.md` 第 9 节。

## 目标

Server 和 Dispatcher 各自只和假的对端一起测试过。这个任务把真实的 Server、编译出的 Dispatcher 二进制、真实的 claude 连在一起，跑通 PRD 第 9 节里属于 M1 的验收场景，并把这套检查留下来，以后可以重复运行。

完成的标志：一条命令启动全部三者，依次跑完下面的场景，输出每个场景通过与否。

## 场景

操作全部通过 Server 的 HTTP 接口进行，和 Web 将来做的一样。

| 编号 | 场景 | 怎么判断通过 |
|---|---|---|
| S1 | 创建 Issue 并启动，未填验收标准 | claude 收到的第一条用户消息与 description 一字不差。description 要故意带上首尾空白、空行、中文和特殊字符。 |
| S2 | 勾选 plan mode 启动 | 发送内容与未勾选时相同；会话处于 plan mode。 |
| S2a | 填写验收标准后启动 | claude 收到的内容等于预览接口返回的 `text`。 |
| S12 | Claude Code 未登录 | Issue 变为"出错"，`errorText` 是 claude 的原始错误文本。之后重试和恢复的行为与 `apps/server/README.md` 写的一致。 |
| S13 | 重启 Dispatcher | 会话显示"已中断"；恢复后 claude 记得重启之前的对话。S13 里"未处理的卡片仍在"属于 M2，这次不测。 |
| 补充 1 | 追加消息 | 回合结束后发一条消息，claude 在同一个会话里回答。 |
| 补充 2 | 回合进行中打断 | 时间线上这个回合的结果是"用户打断"，Issue 不变成"出错"。 |
| 补充 3 | 空闲时打断 | 结果与协议文档"打断"一节写的一致，Issue 不变成"出错"。 |
| 补充 4 | 密钥错误 | Dispatcher 报错退出，不反复重连。 |
| 补充 5 | Dispatcher 断线重连 | 会话进行中断开 Dispatcher 的连接（不杀进程），重连后 Server 的事件序号连续，没有丢失和重复。 |

"claude 收到的内容"以 claude 自己保存的会话记录文件为准，不要用 Server 或 Dispatcher 记录的内容来证明它们自己。

## 做法

- 新建 `apps/e2e`，作为 pnpm workspace 里的一个包，运行在 Node 上，测试用 vitest。它把 Server 和 Dispatcher 作为子进程启动，不引用它们的源码。
- 这套检查会启动真实的 claude，默认跳过，设置环境变量 `VIBENCH_E2E=1` 后才运行。根目录的 `pnpm test` 不应该因为它变慢或失败。
- Server 的数据库用临时文件，端口选空闲的，不要用默认端口（其他会话可能正在运行 Server）。配置通过环境变量传入，不要读写 `.env` 文件。
- Dispatcher 用编译出的二进制（`apps/dispatcher` 的 `pnpm build`），不要用 `bun run` 源码。
- 模拟未登录的办法参照 `apps/dispatcher/test/sdk-driver.real.test.ts` 里已有的做法。
- 每个场景的提示词要短、结果确定，例如让 claude 只回答一个词。需要回合持续一段时间的场景（打断、断线重连）让 claude 运行一条 `sleep` 命令。

## 安全要求

- claude 以最大权限运行。**每个会话的工作目录必须是临时目录里新建的 git 仓库**，不要在 vibench 仓库或任何真实项目里运行。
- 你自己运行在一个 claude 会话里，环境变量里有 `CLAUDE` 开头的变量。启动 Dispatcher 子进程时去掉它们。
- 每次运行结束（包括失败和中途退出）都要停掉自己启动的 Server、Dispatcher 和 claude 进程。结束后检查一遍，确认没有留下进程。
- 不要运行 docker。

## 发现问题时

| 情况 | 怎么做 |
|---|---|
| Server 或 Dispatcher 的缺陷，改动明确而且小 | 先在对应的包里加一个能复现的测试，再修。按目录分开提交。 |
| 改动大，或者要改协议 | 不要动。记到 `kb/known-issues.md`，对应的场景标为未通过，继续跑其他场景。 |
| claude 的行为与文档写的不一样 | 以实测为准，改文档，并在会话总结里写明。 |

## 约束

- 新建 `apps/e2e` 需要在根目录 `AGENTS.md` 的模块表里加一行，单独提交，提交说明里写明原因。
- 你在 worktree 里工作。开始前运行 `pnpm install`。
- 提交到 `m1-integration` 分支，可以多次提交。不要合并到 master，不要 push。

## 完成时

1. 根目录 `pnpm test` 和 `pnpm typecheck` 通过；`VIBENCH_E2E=1` 时 `apps/e2e` 的检查结果写进会话总结，逐个场景列出。
2. 写 `apps/e2e/README.md`：怎么运行、需要什么前提、大约多久。
3. `kb/known-issues.md`：全部场景通过后删除"Server：只用假 Dispatcher 验证过"一条；新发现的问题加进去。
4. 写会话总结到 `私有归档·2026-09-28-m1-integration.md`。
5. 不要改 `kb/next-up.md`，由派发任务的会话在合并后更新。
