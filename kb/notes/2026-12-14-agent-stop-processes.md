---
created: 2026-12-14
status: unused
tags:
  - dispatcher
  - process
  - codex
  - claude
  - KI-83
  - KI-129
---

# Agent 停下之后，它起的命令还在不在（KI-83、KI-129 实测）

2026-12-14 在隔离的 `pnpm stack --codex` 里实测（代码 `e4edd4cf`，claude 2.1.337 走代理、模型 claude-sonnet-5-5 / low；codex-cli 0.177.4、gpt-6.2-sol / low）。所有操作走 Server 的正式 HTTP 接口和 `pnpm stack dispatcher kill|stop|start`，没有碰 dev、live。

证据在 `tmp/2026-12-14-known-issues/ki-p5/`（本仓库不提交，只在这台机器上）：

| 文件 | 内容 |
|---|---|
| `marks/<标签>.log` | 每个探针命令的标记文件：`start`（pid、ppid、pgid、sid）、每秒一行 `tick`、跑完写 `done`；收到 TERM/HUP/INT 写 `sig <名字>`。没有 `done` 也没有 `sig` 的是被收掉了，信号未知（SIGKILL 只是推断，也可能在 `sleep 1` 中被整组杀掉） |
| `evidence/actions.log` | 每次 HTTP 调用、等待、`dispatcher kill/stop/start` 的时刻（UTC） |
| `evidence/snapshots.txt`、`snapshots.jsonl` | 关键时刻的进程表：登记的进程组（按 Dispatcher 的规则算成员）和每个探针的 pid/ppid/pgid、在不在登记组里 |
| `evidence/samples.jsonl` | 全程每 2 秒一次的采样 |
| `evidence/native-claude.txt`、`native-codex*.txt` | Agent 原生记录的摘录（工具调用、结果、`turn_aborted`、`CommandExecution`） |
| `evidence/envcheck-EC.txt`、`envcheck-EX.txt` | 被收养的 node 进程能读到哪些环境变量（只列名字和两个非机密的值） |
| `stack-logs/2026-12-14T04-32-09-662Z/` | stack 的全部日志、Server 库、claude 记录、Codex 记录；Dispatcher 日志里有重启清理那一行 |
| `bin/` | 探针（`loop.sh`）、采样（`snap.mjs`）、驱动（`exp.ts`），`prompts/` 是发给 Agent 的原文 |

探针命令：`sh loop.sh <标签> <秒数>`。三类后台写法由 Agent 在一次 shell 调用里照抄执行：`cmd &`（下表「&」）、`nohup cmd &`（「nohup」）、`perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV' cmd &`（「setsid」，macOS 没有 setsid 命令）。前台命令是另一次 shell 调用里的 `sh loop.sh … 120`。Claude 另加一类 Bash 工具的 `run_in_background: true`（「后台任务」）。

## 1. 两种 Agent 怎么起命令（决定了后面的一切）

- **Claude**：Bash 工具的每条命令单开一个**会话**（sid = pgid = 那个 zsh 的 pid，比 G7 写的「单开进程组」更进一步）。命令的 shell 退出后，`&`、`nohup`、`setsid` 起的进程被 1 号进程收养，不在 claude 的组里、也不是它的后代。`run_in_background` 的任务一直是 claude 的子进程，算在登记组里（设备页的成员数包括它）。
- **Codex（0.177.4，unified exec）**：每条命令同样单开会话，是 app-server 的子进程。**命令一结束，Codex 就把这条命令的整组进程收掉**：`&`、`nohup` 起的进程只活到启动它的那条命令结束（X2 用 `…& sleep 3; echo launched` 时活了 3 秒，同组探针在命令结束附近消失，没有 TERM/HUP 记录，信号未知）；不带 `sleep` 时（X1）三个后台进程连第一行都没写出来，无法判断 `setsid` 那个是否成功启动，所以 X1 这一格没有结论。能确认留下的只有 X2 里真的换了会话、命令结束后还在写标记的 `setsid`。超过 yield 时间还在跑的前台命令成为 unified exec 的「后台会话」（`<command_sessions>running …</command_sessions>`），仍是 app-server 的子进程，模型可以 `write_stdin` 去等它。

## 2. 实测矩阵

还在 = 操作之后还在跑；已停 = 操作之后几秒内没了。时刻都是 UTC。

| Agent | 操作 | 前台命令 | & | nohup | setsid | 后台任务（只 Claude） |
|---|---|---|---|---|---|---|
| Claude | 打断回合（C1，04:33:25.644 打断） | **已停**：同一秒收到 SIGTERM（`C1-fg: sig TERM`；记录里 `The user doesn't want to proceed…`、`[Request interrupted by user for tool use]`） | 还在（跑满 400 秒到 `done`） | 还在（同） | 还在（同） | **还在**（直到后面结束会话才 `sig TERM`） |
| Claude | 结束会话：取消 Issue（`interrupt: true`，C2，04:34:11–14） | **已停**：SIGTERM（记录 `Exit code 137`） | 还在（跑满到 `done`） | 还在 | 还在 | **已停**：SIGTERM（C1、C2 两个任务同一秒） |
| Claude | 释放（设备页【释放】接口，RC，04:40:40） | （空闲，没有） | 还在（跑满） | 还在 | 还在 | （没测：有后台任务时不让释放，见文档） |
| Claude | Dispatcher 正常停止 SIGTERM（GC，04:44:03） | **已停**：SIGTERM | 还在 | 还在 | 还在 | **已停**：SIGTERM |
| Claude | Dispatcher 被 SIGKILL（KC，04:42:12） | 还在：claude 被 1 号进程收养，11 个成员 8 秒后都在（F6） | 还在 | 还在 | 还在 | 还在 |
| Claude | 再启动 Dispatcher（KC，04:42:24） | **已停**：清理收掉整组，日志 `ending an agent process group … leaderAlive:true, members:11`，SIGTERM | 还在 | 还在 | 还在 | **已停**：SIGTERM |
| Codex | 打断回合（X1，04:35:16.463 打断） | **还在**（KI-83）：一直跑到 78 秒后结束会话；仍是 app-server 的子进程，设备页的成员数算它；记录 `aborted by user after 17.9s`、`turn_aborted`，开发者消息写明 `Any running unified exec processes may still be running in the background` | 命令结束时已被 Codex 收掉 | 同 & | 没观测到（X1 的 setsid 探针没写出第一行，无法判断是否启动成功） | — |
| Codex | 结束会话：取消 Issue（X2，04:36:34.254） | **已停**：打断后留下的 X1-fg 和正在跑的 X2-fg 一起没了，无信号记录（信号未知）；记录里两条 `CommandExecution` 都是 `failed`、`exit_code: -1` | 命令结束时已被收掉 | 同 | 还在（跑满到 `done`） | — |
| Codex | 释放（RX，04:41:34） | （空闲，没有） | 命令结束时已被收掉 | 同 | 还在 | — |
| Codex | Dispatcher 被 SIGKILL（KX，04:43:08.741） | **已停**：app-server 立即退出并收掉命令（推断是读到 stdin 关闭）（记录 04:43:08.985 `turn_aborted`、KX-fg `failed`）；8 秒后组里 0 个进程 | 命令结束时已被收掉 | 同 | 还在 | — |
| Codex | 再启动 Dispatcher（KX） | 没有可收的（日志里没有 `ending an agent process`） | — | — | 还在 | — |
| Codex | Dispatcher 正常停止 | 没测，原因：走和结束会话同一个 `transport.stop`，被 SIGKILL 时都已经收掉 | — | — | 推断还在 | — |

**看得到吗**：设备页（`GET /api/devices/dsp_stack/monitor`）的成员数只算登记组和它的后代：Claude 会话时是 8（claude、4 个 MCP 进程、后台任务的 zsh/loop/sleep），`&`、`nohup`、`setsid` 不算；Codex 打断后留下的前台命令算。04:44:41 的采样里有 8 个存活的探针，清单 0 行、未归属 0 行。

**实验结束后的清理**：到期的探针自己写了 `done`；剩下 8 个（RX-sid、KC-amp/nohup/sid、KX-sid、GC-amp/nohup/sid）和 3 个 node 环境探针由我在 04:46:30 按 pid 结束（`marks` 里最后的 `sig TERM 1797223590` 是这次清理）。之后 `pgrep -f ki-p5` 没有进程；`stack down` 的 `cleanup.json` 是 `remaining: 0`。

## 3. 用户现在能控制到哪

| 入口 | 收得到 | 收不到 |
|---|---|---|
| 页面【打断】 | Claude 正在跑的前台命令 | Claude 的后台任务、`&`/`nohup`/`setsid`；**Codex 的前台命令**（继续跑，挂在会话名下，到结束会话、释放或 Dispatcher 停止才收） |
| 【完成】/【确认通过】/【取消】（会话在工作时带 `interrupt: true`，逐条 `session.stop`） | 两种 Agent 的前台命令（含 Codex 打断后留下的）、Claude 的后台任务 | Claude 的 `&`/`nohup`/`setsid`；两种 Agent 的 `setsid`/守护进程 |
| 设备页【释放】、空闲释放（同一条停止路径，`packages/sessions/src/idle.ts` 只是打标记后由 lane 发停止） | 同上（空闲时一般只剩 Codex 打断后留下的命令，按代码推断会被收，没实测） | 同上；Claude 有后台任务时根本不释放 |
| Dispatcher 正常停止或重启（SIGTERM → 以 `shutdown` 停全部会话） | 同结束会话 | 同结束会话 |
| Dispatcher 被强制结束后再启动（`reapOrphans`） | Claude：整组和按 ppid 找到的后代（前台命令、后台任务）；Codex：本来就没有剩的 | `&`/`nohup`/`setsid`（Claude），`setsid`（Codex） |
| 设备页「不属于任何会话的进程」的【结束】（`process.end`） | 只有登记过、没人握着的组和它的后代 | 从来不在登记里的东西，所以上面所有「收不到」的都不会出现在这里 |
| Claude 后台任务超时、孤儿停止（设备侧 `stopTask`，文档行为，没实测） | Claude 的后台任务 | 其余 |

一句话：**Vibench 收得到的只有 Agent 进程的后代**。Claude 用 `&`、`nohup` 放到后台的命令和任何 Agent 用 `setsid`/守护化脱离的进程，打断、结束会话、释放、Dispatcher 重启、设备页【结束】一个都收不到，设备页也看不到；Codex 自己在命令结束时就收掉 `&`/`nohup`，但它的前台命令打断不停，要等会话结束才收。

用户现在怎么发现和处理：Vibench 里没有任何提示。只能在终端里找：端口冲突时 `lsof -nP -iTCP:<端口> -sTCP:LISTEN`；按命令行 `ps -axo pid,ppid,command | grep …` 找 `ppid` 为 1 的；不要直接把 `ps axeww` 的输出打印或贴出来（里面有别的进程的凭据），也不要按文本匹配直接 `kill`；认出进程后先核对 pid、启动时间和命令行再结束。

## 4. KI-129 的标记方案：其实已经有标记了

**启用了命令行环境（`launch.cliEnv`）的会话**，Agent 进程环境里有 `VIBENCH_SESSION=<会话 ID>`、`VIBENCH_DEVICE_HOME=<这个 Dispatcher 的根目录>`（`packages/sessions/src/lane.ts`、`apps/dispatcher/src/agents/environment.ts`），子孙进程继承。Issue 会话在设备上有命令行凭据时启用（`apps/server/src/domain/issue-sessions/launch.ts:251`），Reporter 也启用；没启用的会话（例如没有命令行的设备上的会话）没有这两个变量，现有标记**不能覆盖所有会话**。实测被 1 号进程收养的 node 进程（Claude 的 `nohup`、`setsid` 各一个，Codex 的 `setsid` 一个）都带着这两个变量，值是本会话的 `ses_…` 和 stack 的根目录。所以对启用了命令行环境的会话，KI-129 里「归哪条会话」不用另加变量就能答：按 `VIBENCH_DEVICE_HOME` 认出是不是本 Dispatcher 的，按 `VIBENCH_SESSION` 归到会话。

限制（实测）：`/bin/sh` 起的探针 `ps eww` 读不出任何环境变量（0 条），node 读得到（127–192 条），和 2026-11-15 量的「系统自带的二进制读不出」一致。所以 shell 循环、`/bin/sleep`、系统 python（推测，没量）都认不出；开发服务器（node、bun、pyenv 的 python）认得出。另一个代价：环境里可能同时有会话的凭据类变量，全表 `ps axeww` 会把别的进程的环境读进 Dispatcher 的内存，只能取两个变量、绝不进日志，也不能原样展示。

## 5. 建议（只推荐，没有动手）

按代价从小到大：

1. **文档说清楚**（推荐先做，代价约半天，无风险，不减少遗留）
   - KI-83 改成有意的简化：Codex 的打断只结束回合，unified exec 的命令继续跑、仍归这条会话，结束会话、释放、Dispatcher 停止时一起收。Codex 自己在下一回合也会告诉模型「可能还在跑」。不建议打断时去杀：模型可能故意把开发服务器当长命令留着，杀了反而破坏下一回合。
   - KI-129 改写：Claude 的 `&`/`nohup` 和任何 `setsid` 收不到；Codex 的 `&`/`nohup` 在命令结束时就被 Codex 收掉，不是问题。`claude-code-behavior.md` G7 补「单开会话」和 run_in_background 的表现，新增 Codex 的对应条目。
   - 设备页「不属于任何会话的进程」下面那句说明已经写了看不到，可以补一句「这类进程要在终端里自己找」，不写具体的 `ps axeww` 命令（会输出凭据）。
2. **加一个入口：设备页列出「会话留下的后台进程」，只手动结束**（推荐作为下一步，约 2–3 天：协议加字段、Server 分类、Web 一块列表和【结束】）
   - Dispatcher 采样时全表 `ps axeww`（约 60 ms，30 秒一次），挑 `VIBENCH_DEVICE_HOME` 等于自己根目录、不在任何登记组里的进程，按 `VIBENCH_SESSION` 归会话、按 pid + 启动时间 + 标记报上来；【结束】时重读一次标记再发信号。不按命令行认、不碰没有标记的进程，符合「只碰登记过的」的精神，但这是那条规则的扩展，要在 `AGENTS.md` 里改写清楚。
   - 风险：认不出系统二进制（shell 循环、`sleep`）；读环境会碰到凭据（只取两个变量、不记日志）；同一机器上 dev、live、stack 靠 `VIBENCH_DEVICE_HOME` 分开，要确认三套根目录永远不同（安装版和 dev 已经不同）。
3. **KI-129 的完整方案：结束会话、释放、重启时自动收带标记的进程**（不推荐现在做）
   - 待定问题的回答：「归哪条会话」用 `VIBENCH_SESSION` 就够；「收不收」我的建议是**结束会话（完成、确认通过、取消）时收，释放时不收**：释放是会恢复的暂停，用户回来时开发服务器还在才合理；Dispatcher 重启后的清理只收会话已经结束的。但这会让「Agent 起的开发服务器」在 Issue 结束时消失，有的用户想留着（例如手动验收），需要页面上能看到、能保留。代价比第 2 档多一套策略和一个设置，误杀用户自己用同一个会话环境起的进程（例如用户在 herdr 里接管终端起的服务，如果它继承了会话环境）的风险也在这里。先做第 2 档，看真实里留下的都是什么再定。
4. **不做**：接受盲区，只靠文档。Codex 已经自己收 `&`；Claude 的 `&` 在实际会话里多半是开发服务器，量不大但会占端口。

另一个便宜的办法（推测，没验证）：在会话说明里请 Claude 用 Bash 的 `run_in_background` 起长命令而不是 `&`。这样它是 claude 的后代：设备页看得到，结束会话、Dispatcher 重启都收。代价是 Vibench 把它当后台任务：回合结束后会话一直算在工作、不释放，20 分钟（`VIBENCH_BACKGROUND_TIMEOUT_MINUTES`）后被停掉并给 Agent 发一条超时消息，开发服务器不适合；而且改提示词要按 `kb/docs/agent-messages.md` 走。

## 6. 没验证的

- Codex 的 Dispatcher 正常停止（按代码同结束会话）、Codex 会话打断后留下的命令被**释放**收掉（按代码推断，实测的是被取消收掉）。
- Claude 有后台任务时的释放（文档说不释放，没点）；后台任务超时和孤儿停止。
- 系统 python（`/usr/bin/python3`）起的进程能不能读到环境；`bun` 起的开发服务器。
- Coordinator 的 Worker、Router 会话：用的是同一个会话包和驱动，结论应当相同，没单独测。
- 子设备（Orbit、node）：没测，进程规则相同。
- 每格只跑了一次；Codex 收命令用的是什么信号没有直接抓到：只观测到命令结束附近同组探针消失、没有 TERM/HUP/INT 记录，SIGKILL 和「读到 stdin 关闭后退出」都只是推断。
