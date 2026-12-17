---
created: 2026-09-28
tags:
  - m1
  - dispatcher
  - bun
  - claude-agent-sdk
  - plan
---

# M1 任务说明：Dispatcher

> 执行者：Dispatcher tab。分支 `m1-dispatcher-ts`，只修改 `apps/dispatcher/`。
> 开始前阅读：`AGENTS.md`、`apps/dispatcher/AGENTS.md`、`kb/plans/2026-09-28-mvp-prd.md`（第 2、3、5.2 节）、`kb/docs/dispatcher-protocol.md`、`packages/protocol/src/` 和 `packages/protocol/fixtures/`。

## 目标

用 TypeScript 做出 Dispatcher：连接 Server，执行命令，通过官方 Claude Agent SDK 驱动 claude，上报会话事件。用 Bun 编译成单个二进制文件。

完成的标志：

1. 不启动真实的 Server，用测试里的假 Server 就能跑通"握手 → 启动会话 → 上报事件 → 追加消息 → 回答提问 → 打断 → 停止"的全过程。
2. 编译出的二进制连接假 Server，驱动一次真实的 claude 会话，过程和结果记录在会话总结里。

## 技术选型（已确定）

| 项目 | 选择 |
|---|---|
| 语言 | TypeScript |
| 运行时 | Bun 1.4（版本固定在根目录 `mise.toml`），不是 Node |
| 驱动 claude | 官方 Claude Agent SDK 的 TypeScript 版 |
| 协议 | 引用 workspace 里的 `@vibench/protocol`，不要自己再定义一遍消息类型 |
| 测试 | `bun test` |
| 产物 | `bun build --compile` 编译的单个二进制文件，macOS arm64 |

命令该用哪个、哪些不能用，见 `apps/dispatcher/AGENTS.md`。其余的库自行选择，数量尽量少，优先用 Bun 自带的能力。

## 关于如何驱动 claude

SDK 的用法以官方文档为准，动手前先查最新文档，不要凭记忆写。

下面这些行为已经实测过，结论在 `kb/notes/2026-09-28-tech-verification.md`，用 SDK 写的实验脚本在 `experiments/`。**写驱动 claude 的部分之前先读这两处。**

| 事实 | 对实现的要求 |
|---|---|
| 最大权限下，只有提问和退出 plan mode 会交给权限回调。 | 回调里收到请求就上报 `session.request`，等 `session.answer` 到了再返回。 |
| 不给 SDK 传权限回调时，claude 没有提问工具。 | 每个会话都必须传回调。 |
| 通过程序发送 `/plan ` 前缀会让会话直接结束。 | `planMode` 为 true 时用 SDK 的 plan 权限模式启动。不要往 `prompt` 里加任何前缀。 |
| 批准 plan 后，claude 默认退回逐个工具请求许可。 | `session.answer` 的 `decision` 原样作为回调的返回值，包括其中的 `updatedPermissions`。要不要切回最大权限由 Server 决定，Dispatcher 不自己加。 |
| 编译后 SDK 自带的 claude 不在二进制里。 | 必须把配置里的 claude 路径显式传给 SDK。 |
| SDK 会打印一条警告，说最大权限下回调不会被调用。 | 这条警告有误，忽略它。 |

另外两条要求：

- 会话要让用户自己的 claude 设置生效（用户级和项目级的设置、插件、hook）。SDK 默认是否加载这些设置，查文档确认后显式指定。
- 驱动 claude 的代码集中在一个模块里，对外只暴露"启动、发消息、打断、停止、回答请求、事件流"这几个操作。会话管理的代码只依赖这个接口，不直接引用 SDK。

## 范围

### 1. 连接

握手、心跳、断线重连（间隔从 1 秒翻倍到 30 秒）、协议版本不一致时报错退出，全部按协议文档实现。收到的每条消息用 `@vibench/protocol` 校验。

### 2. 会话

- `session.start`、`session.send`、`session.interrupt`、`session.stop`、`session.answer`。
- SDK 产生的每条消息原样作为 `session.message` 上报。发给 claude 的文本一字不差。
- `role` 为 `coding` 时以最大权限运行；为 `side` 时只允许读文件和搜索，不能修改文件、不能执行命令。
- 恢复会话：`session.start` 带 `resumeClaudeSessionId`，可以不带 `prompt`。
- 启动不了时 `session.start` 返回失败；启动之后出错或结束，上报 `session.ended`，claude 的标准错误输出原文放进 `error.detail`。
- 被打断时，等待中的请求要上报 `session.request_cancelled`。

### 3. 事件的顺序与重发

`seq` 的分配、未确认事件的缓冲、收到 `ack` 后释放、重连后按 `welcome` 重发、`firstSeq` 的处理，全部按协议文档实现。

### 4. 其他命令

- `project.validate`、`fs.read`。
- `worktree.create`、`worktree.remove`：属于 M4，工作量小，一并实现。worktree 的根目录来自配置。
- 不认识的命令返回 `invalid_command`，不断开连接。

### 5. 配置与运行

- 配置项：Server 地址、密钥、Dispatcher 的 id 和名称、claude 的路径（默认从 `PATH` 里找）、worktree 根目录。
- 配置来源：配置文件和环境变量，提供示例配置文件。不要读写真实的 `.env` 文件。
- 日志输出到标准错误。
- 在 `package.json` 里提供 `test`、`typecheck`、`build` 三个脚本。

## 不在范围内

任何业务判断（调度、卡片类型、回合是否结束的含义）、数据持久化、开机自启动的安装脚本。

## 做法要求

- 先写行为测试，再写实现。测试名描述行为，例如"重连后只重发 Server 没有确认的事件"。
- 写一个测试用的假 Server：接受连接、完成握手、按脚本发 command、回 ack、可以主动断开。它读 `packages/protocol/fixtures/` 里的示例消息。
- 会话管理的测试用一个假的 claude 驱动（实现上面说的那个接口），不依赖真实的 claude。
- 真正调用 SDK 的那个模块，用真实的 claude 验证。这类测试默认跳过，设置一个环境变量后才运行。本机的 claude 额度充足，可以放心运行。
- 用真实 claude 的测试和验证，**必须在临时目录里新建的 git 仓库中运行**，不要在 vibench 仓库或任何真实项目里运行。结束后清理进程。
- 你自己运行在一个 claude 会话里，环境变量里有这个会话留下的 `CLAUDE` 开头的变量。用真实 claude 验证时先去掉它们，模拟 Dispatcher 独立运行的情况。Dispatcher 的正式代码不要去掉这些变量，用户可能靠它们配置 claude。
- 涉及文件路径、子进程、环境变量的功能，测试通过后还要用编译出的二进制再验证一次。
- 错误只在最外层处理（命令处理函数、主循环），底层函数不写 try/catch。

## 约束

- 只修改 `apps/dispatcher/`。已有的 `apps/dispatcher/AGENTS.md` 可以补充，不要删减。
- 依赖用 `pnpm add` 安装，不要用 `bun add` 或 `bun install`。根目录的 `pnpm-lock.yaml` 会随之变化，这是允许的。
- 发现协议有缺陷或不够用时，不要自己改 `packages/protocol`。把问题和建议写到 `kb/notes/2026-09-28-protocol-feedback-dispatcher.md`，然后按现有协议继续做能做的部分。
- 不要运行 docker。
- 提交到 `m1-dispatcher-ts` 分支，可以多次提交。不要合并到 master，不要 push。

## 完成时

1. `bun test` 和类型检查在 `apps/dispatcher` 下通过，`build` 能产出二进制文件。
2. 写会话总结到 `私有归档·2026-09-28-m1-dispatcher.md`：做了什么、如何运行、用二进制和真实 claude 验证的过程和结果、哪些没做及原因。
3. 发现的问题和有意的简化写进 `kb/known-issues.md`。
4. 开发中发现的、下一个在这个目录工作的人需要知道的坑，补进 `apps/dispatcher/AGENTS.md`。
