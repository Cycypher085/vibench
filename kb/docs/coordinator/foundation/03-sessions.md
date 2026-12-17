---
created: 2026-11-26
updated: 2026-12-16
tags:
  - coordinator
  - foundation
  - sessions
---

# 03 会话包

`packages/sessions`（`@vibench/sessions`）：开和管理 Agent 会话的入口，Coordinator 和 Issue 的会话都经它。不依赖 Issue，包里不出现任何业务的名字。

## 分两步

两步都做完了（2026-12-11 上线）。

1. 先只服务 Coordinator，和旧的会话模块并存。
2. 补全之后让 Issue 也用它，旧模块已删。升级前的旧 Issue 会话只读。

## 包里有什么

| 部分 | 来源 |
|---|---|
| 生命周期 | 重写，只做下面的范围 |
| Agent 适配层、session item 的结构 | 从 Server 搬进来，旧模块改成从包里引用 |
| 表 | 自己的，不用现有的 `sessions` 表 |

## 第一版的范围

这是只服务 Coordinator 时定的范围。Issue 的会话搬进来之后，包里另有提问、plan 和权限请求、手动压缩等，Coordinator 的会话仍然不用它们。现在的能力见 `packages/sessions/AGENTS.md`。

| 做 | 不做 |
|---|---|
| 启动（带 MCP 配置和工具限制）、送输入、打断、停 | plan mode、harness 自带的提问、权限请求 |
| 送输入时 session 正在一个 turn 里：回合中送达，不等它结束 | Reporter、关注、活动 |
| turn end 的判定，含后台任务还在跑的情况，见下 | 主分支排队、合并、worktree |
| turn end 时的 git 观测，见下 | 手动压缩、会话模板 |
| 恢复：空闲释放后、Dispatcher 重启后、额度到点后。Agent 进程自己出错退出的不自动恢复，再有输入时回来 | |
| context 占用、事件入库和 session item | |
| 附件：把文件的副本放到 session 所在的设备上，返回路径（和它的使用者一起做，在 Tech Design 的第 9 期） | |
| 读设备上的文件：给一个路径，查它是不是文件、把字节读回来。Artifact 的快照和「回复里提到的文件」用它（和它的使用者一起做，在 Artifact 那一期） | |

**回合中送达**：两种 harness 现有的驱动已经这样做。Claude Code 在两次工具调用之间收下新的输入（`kb/docs/claude-code-behavior.md` H3），Codex 用 `turn/steer`。送达的时机不保证：session 卡在一条很长的命令里时，输入要等命令跑完才进得去。先打断再送输入时，包保证输入在打断之后送到。

**一条输入被哪个回合处理了**（D219、D226）：包送进 session 的每条输入有自己的 ID，随命令发下去。一条输入有两件分开的事。送达：harness 收下了它，回执或者任何提到它的原生消息都算；这时它可能只是进了队列。归属：哪个回合处理了它，只在回合结束时定。Claude Code 回合结束的那条消息自己列着这个回合处理的全部输入，回合中途并进来的也在；原生消息会补发，所以这个对应关系经得起重启。Codex 没有这张清单，包靠推断：回合结束时恰好有一条交出去了、还没有归属的输入，就归给它，否则不标（D227）。turn end 的事件带着这个回合处理了哪几条输入、哪几条是推断的。

**回合结束时后台任务还在跑**（D212）：Agent 可以在后台起一个任务，然后结束这个 turn；任务跑完 harness 会自己再起一个 turn，有的任务不会结束（比如 dev server）。包在回合结束时照常发 turn end 的事件，带上还有几个后台任务在跑；后台任务清零是另一个事件。业务怎么用这两个事件，见 `07-coordinator-worker.md`「状态」。

**turn end 时的 git 观测**：turn end 的事件带一小段 git 的事实，看的是这条 session 启动时的目录：分支、HEAD 的 commit、有没有没提交的改动、这一回合里 HEAD 变没变。包判断出回合结束后经 SessionRunner 去取（Vibench 里是发给 Dispatcher 的一条查询命令），和上一次记下的 HEAD 比；取不到就不带。不是 git 仓库就不带。Agent 自己换到别的目录（比如自己开的 worktree）工作时看不到那边，这是已知的局限。

## 接口

- **向上**：命令（开、送输入、打断、停、恢复）和事件（启动、失败、turn end、恢复、context 占用、新的 session item）。业务只通过订阅事件接入，Coordinator 和 Issue 都这样用。
- **向下**：**SessionRunner**，真正把 session 跑起来的那一方，由 host 实现。会话包向它发命令（启动、送输入、打断、停），它报回事件。什么时候启动、恢复、重试由会话包决定，它只执行。Vibench 里是设备上的本地 runner：Dispatcher 的 `SessionManager` 加 driver，驱动 Claude Agent SDK 或 Codex。

## 跑在哪里（第 5 期起）

会话包跑在**设备上**，不在 Server 里：一条会话的全部事实（会话行、item、原生事件、回合结束的判定、输入归属、恢复）和规则都在它所在设备的库里（`<state_dir>/sessions.sqlite`，设备库）。Server 和设备之间传的是「发生了什么」，不是原生消息加推断：

- **设备推上来**：改过的行（副本）和 outbox 里的事件（`turn_ended`、`settled`、`ended`、`recovered`……）。
- **Server 往下送**：四条命令，`open`、`send`、`interrupt`、`stop`，按键幂等（开会话按会话 ID，送输入按输入 ID）。
- **Server 这边的代理**实现会话包向上的同一个接口：命令写成「待送的命令」，读的是**副本**（设备推来的行，Server 的库里的 `as_replica_*`），事件存进自己的表再由 Coordinator 在自己的事务里认领。Coordinator 照旧调接口，不知道会话在设备上。
- 结果：Server 重启不影响正在跑的会话；设备重启或升级后，会话由设备自己恢复；Server 不在线时，离不开 Server 的会话（Coordinator 的全部会话：带指向 Server 的 MCP 服务、或用 Claude API 凭证）不启动、留在设备的恢复队列里等，Server 回来自动恢复，不记成失败。
- **原生消息只留在设备上**（保留 30 天），Server 不存；排查读设备库（`kb/docs/server-cli.md`）。

Issue 的会话从第 6 期起也跑在设备上的会话包里。

## 留在 Server 的

全机只有一份的三处：Claude 保护状态（设备上的会话包直接看自己设备的保护，Server 的显示用状态仍来自 `claude.guard` 消息）；额度（设备上观测、随副本带上来，Server 去重后记）；会话的归属（会话开在哪台设备、用不用 Claude API 凭证、用谁的，设备盖不到）。
