---
created: 2026-11-26
updated: 2026-12-16
tags:
  - coordinator
  - foundation
  - sessions
---

# 05 Composer

Coordinator 包里负责「拼」的一块：所有由程序送进 session 的东西都出自它。它取数据，调 `@vibench/prompts` 里的函数；文字的规则在那个包里。用户的话不经它改写，原样放进去；只有附件的占位符换成设备上的路径，见 `08-thread.md`「附件」。

## 拼四样

| 拼什么 | 什么时候 |
|---|---|
| 启动参数 | 开一条 session 时。见下 |
| 第一条输入 | 一条新 session 的第一条输入。给新 Worker 的见「Worker 的第一条输入」。换 session 时是简报，见 `12-sessions-clock-faults.md` |
| 之后的输入 | Router 发的话、用户的话：原样送。Router 发话时带了 Task 的 ID，话后只附一行编号、标题和在不了解内容时用 `read` 读全文的提示 |
| batch | 每次送给 Router 的一批 entry，见 `11-main-loop.md` |

## 从 Deck 开工

Server 把第一条消息交给 Coordinator，Composer 照常把它编进 Router 的 batch。没带 Issue 时只发用户原文。带了 Issue 时，Server 按标签顺序加一句 `Work on #12, #34.`。有用户文字就接两个换行和完整原文，只有标签就只发这句。标题、描述和评论不拼进去。手写的 `#12` 不产生关联。Thread 按开工时记下的文字边界区分「系统附加」和用户原话。

Router 和 Worker 每开一条新 session，host 都给系统说明补上项目名、设备、目录和项目内编号的含义。恢复已有 session 沿用原快照。提示词要求先读 Issue 和评论，判断工作告一段落时给每个做过或影响到的 Issue 留评论，写清结果和停在哪，没做完也写。程序不会在 End 时代写评论。

文字见 [开工和 Issue 工具的提示词](../../../../packages/prompts/src/coordinator/issues.ts)，权限见 [MCP 端口](04-mcp.md)。

## 启动参数

参数是通用的，不带业务的名字；协议不为 Coordinator 加新的 role。现有的：目录、提示词、Agent、Model、Effort。新加四项：

| 参数 | 取值 |
|---|---|
| MCP 服务 | 名字和地址 |
| 内置工具 | 全部、只读、没有 |
| 项目的说明和设置 | 加载、不加载 |
| harness 自带的提问和 plan mode | 关掉。要用户回应的事写在回复里，由 Router 提问 |

Composer 按下表给出参数，会话包原样传下去，Dispatcher 只把它翻译成 harness 的选项，不做判断。

| | 目录 | 内置工具 | 说明和设置 | MCP |
|---|---|---|---|---|
| Router，`isolated` | 项目之外的空目录 | 没有，也没有 Bash | 都不加载 | 只有 Coordinator 的 |
| Router，`in-project` | Coordinator 的默认目录 | 只读，加 Bash | 加载 | 只有 Coordinator 的 |
| Claude Worker（`read_only`） | 项目目录 | 只读，加 Bash | 加载 | 只有 Coordinator 的 |
| Worker | 项目目录 | 全部 | 加载 | 用户和项目自己配的，加 Coordinator 的 |

- 「只读，加 Bash」没有 `Edit`。Router 也没有 `Write`，Claude Worker 可以用 `Write` 交长答复。Codex Worker 的只读约束仅靠提示词。Bash 不加命令白名单，靠提示词：不改代码，不跑耗时的测试和构建。
- `isolated` 不给 Bash：有了 Bash，模型看到项目的路径就会进仓库去读去改，隔离就没有意义了。
- Router 的模式怎么选、怎么换，见 `07-coordinator-worker.md`「Router 的模式」。

## Worker 的第一条输入

一组固定的 key-value，按这个顺序拼。别的决定要往这条输入里加东西，加在这张表里。

| key | 内容 |
|---|---|
| name | 它的名字 |
| role | 它的 role，和这个 role 的方法 |
| 现状 | 别的 `active` 的 Worker，每个一行：名字、role、手上的 Task 的短 ID、目录。只有它一个时不出现 |
| Task | 仅 `open_worker` 带了 Task 的 ID 时附全文 |
| Router 的话 | 原样 |

另加一句说明有哪些 Coordinator 工具，需要时查。开启 `notify_router` 时，Worker 的第一条输入和换 session 的简报也会说明何时在回合中知会 Router。普通进度写 Task note，最终结果仍在回合结束时回复。

名字和 role 的方法另外也放进追加在系统提示词后面的那一段：它每次启动都原样再传，context 被 harness 压缩之后还在。第一条输入会被压缩掉，所以那一段里写明：它的工作在分给它的 Task 和发给它的话里，丢了上下文就用 `read` 重读手上的 Task。Task 的内容不放进那一段：手上的 Task 会变，那一段是启动时定的。

- **Router 不用把差不多的内容写两遍**：Worker 身上只有名字（D282）。做什么、不能碰什么、什么算做完写在 Task 里，话里写这一次要它做什么。
- **话和输入**（D284）：Router 写的那段叫 `message`（话），原样送；Composer 把它和上面几项拼成的、真正送进 session 的叫输入（input）。
- **「现状」是开工那一刻的快照**，之后不更新；要最新的，Worker 自己读 Status。只有后来的知道先来的。
- Router 每次都要给一段话，可以很短。Task 的 ID 是可选的，带了程序就记一笔 assignment（`09-task.md`）。

## Agent 和 Model

- 启动时，项目的 `.agents/coordinator.yaml` 整份替换主机的 `~/.agents/coordinator.yaml`。两份都不可用时取内置配置。开工面板只覆盖用户选过的 Router 各项。文件用 `coordinator:`，同时有旧键 `router:` 时提示并忽略旧键。Router 支持的 Agent 由 `ROUTER_AGENTS` 指定，Worker 独立选择。
- Router 的系统提示词包含本次配置的使用方法，最后原样附上 guidelines。没有配置文件时先用 `initial_instructions` 引导用户选择。有文件写错时先说明路径和原因。
- Worker 的角色说明、工作方法和行为开 Worker 时保存（字段见 `07-coordinator-worker.md`「role」）。换会话仍用自己的快照。是否附完整记录看 `full_context`。
- `set_preference` 修改本次配置。重新读取丢弃中途修改，保留仍有效的启动选择。新设置影响新开的 Worker 和下一条 Router 会话，通知开关即时生效。

Router 的 Claude Provider 在创建时保存，默认 `subscription`，只有 `api` 记进快照的 `router`。角色默认是 Coordinator 自己的模型快照（D299），不读账号的执行、Code Review 和验证设置；快照里的 Claude 项没有 `provider` 就跑订阅。Worker 按角色的 Provider 启动。Router 只有在用户明确要求时才向 `open_worker` 传 `provider`。角色默认是 Codex 而指定 Claude 时，用 `default` 角色的 Claude Provider，最后回退到订阅。

API Router 和 Worker 按 Coordinator 创建者的凭证启动及恢复。会话包只保存 Provider、账号和凭证版本，在每次发送前向宿主解析 Key。余额不足按同一凭证版本记录，API 会话跳过订阅额度等待。

## 协议

`session.start` 加上面四个可选字段，升一次版本。旧的会话模块照旧用它的三种 role。Router 的两种模式只是 Composer 里多一行，不动会话包和协议。
