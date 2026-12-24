---
created: 2026-12-23
status: used
tags:
  - testing
  - flaky
  - dispatcher
  - bun
---

# agent-update 卡满 5 秒：限时排查（T72）

结论：**没有复现**。试了三个思路，都排除了各自能确定造出来的那几种时序。交付是在两个测试里加了两项记录，下次抓到就能在三种原因里分出是哪一种。产品代码没有动。

表里的行在[偶发的测试失败](../flaky-tests.md)，脚本和输出在主仓库 `tmp/2026-12-23-agent-update-hang/`。

## 现场说明了什么

12-23 那次（`tmp/test-runs/unit-20261223-000000.log`，负载峰值 45.9）记录点打印的是：

```
stuck  at 3503  steps: 5 started 57487, 38 started 57488   calls: 57487 --version   asked: []
processes at 3531  只有表头，没有任何子进程
```

对着 `apps/dispatcher/src/agents/maintenance.ts` 和 `run-command.ts` 读：

- 57487 是 `--version`，57488 是 `cat settings.json`。没有第三个 `started`，所以 `cat` 的 `runCommand` 没有返回。
- `runCommand` 在等 `cat` 的 `exit` 事件。等到之后最多再等 1 秒的 `close`，所以卡 3.5 秒只能是 **`exit` 一直没来**。
- 计时器在 3503 毫秒准时触发，说明事件循环在转，主线程没被堵住。
- `ps` 里两个进程都不在，连僵尸都没有，说明有人对它们调用过 `wait`。本进程里只有 Bun 会这样做。

所以是：`cat` 退出了，Bun 收走了它的退出状态，`exit` 事件却没有到 JavaScript。

读代码时另外看到两件和现象对得上的事：

- **只有 claude 的进程退出后会接着起别的进程**。`spawnClaude` 在 `exit` 时调用 `ProcessGroup.stop()`：先起一个 `kill -TERM` 等它结束，再连着 4 次 `Bun.spawnSync(kill -0)`。codex 和 agy 走 `startRecorded`，没有这一步。表里失败过的一直是 `claude >` 那条，`session-env` 那条也是走 `spawnClaude`。
- **两个文件前面的文件每次都一样**：`agent-update` 前面总是 `worktree.test.ts`，`session-env` 前面总是 `system-append.test.ts`（8 份有失败的日志都是）。

## 试过的三个思路

| | 思路 | 怎么试的 | 看到什么 |
|---|---|---|---|
| 1 | 兄弟进程在 `Bun.spawnSync` 进行中或刚要开始时退出，通知被它带走 | `sync-steal.ts`：六种时序各 40 轮。包括在 `spawnSync` 中途自然退出、被 `spawnSync` 跑的命令杀掉、主线程忙的时候先退出再 `spawnSync`、照 `spawnClaude` 的样子让另一个进程在 0–39 毫秒之间逐轮挪动着退出 | 240 轮一次没丢 |
| 2 | 机器忙时父进程被换下去，子进程在 Bun 登记退出监听之前就结束了 | `delay-spawn.c`：用 `DYLD_INSERT_LIBRARIES` 让 Bun 每次 `posix_spawn` 返回后先停 50 毫秒，子进程必然先结束。`early-exit.ts` 单独试 `cat` 不存在的文件；`version-loop.ts` 用产品的 `agentVersion` 分别只延迟 `cat`、`kill`、`--version`、`curl` 和全部 | `exit` 每次都来。五组各 6 轮没有卡住。延迟 `kill` 时一轮要 1.8 秒，是 6 次 `kill` 各停一下加起来的，不是丢通知 |
| 3 | `bun test` 换文件时做垃圾回收，子进程对象只被 Bun 自己引用（`runCommand` 就是这样），正好在管道已关、退出未到的窗口里被回收 | `gc-window.ts`：让子进程先关掉三个管道再活 0.3 秒，在窗口中间做一次完整回收；启动后立刻回收；每转一圈回收一次；只发起不等待的后台回收。`node:child_process` 和 `Bun.spawn` 各试一遍 | 五种情形 `exit` 都按时到 |

三个思路各自排除的是「空闲的机器上，这一种时序单独出现就会丢」。没有排除的是这些时序在负载 45 的机器上叠在一起的情形，那个造不出来。

占 CPU 的运行：没有跑满 CPU 的。三个思路的脚本合计约 1.5 分钟，都是单线程起小进程，本机负载 6–7。

## 留下的记录点

加在 `agent-update.test.ts` 和 `session-env.test.ts` 的 `traceHang` 里，只在测试里。

1. **`stuck` 行多了 `left`**：对每个起过的 pid 发信号 0，不起任何进程。`there` 是进程还在（在跑，或者是没人收的僵尸），`ESRCH` 是已经被收走。它在 `ps` 之前做，因为 `ps` 是用 `Bun.spawnSync` 起的，本身可能改变现场。
2. **`steps` 里多了 `spawn …` 和 `sync …` / `sync done <退出码>`**：用例运行期间经 `Bun.spawn` 和 `Bun.spawnSync` 起的每个进程和时刻。`node:child_process` 的 `spawn` 内部也走 `Bun.spawn`，所以 `--version`、`cat`、`curl` 也在里面。用例结束时恢复原来的函数。只记命令行前 4 个参数的前 80 个字符，不记环境变量。

放慢 `--version` 到 4.6 秒时的真实打印（节选）：

```
"steps":["6 spawn …/claude","11 started 21697","12 spawn /bin/cat …","13 started 21698",
 "17 spawn /bin/kill -TERM -- -21698","18 spawn /usr/bin/curl -q --silent --show-error","18 started 21700",
 "20 sync /bin/kill -0 -- -21698","22 sync done 1", …共 4 次…,
 "32 spawn /bin/kill -TERM -- -21700", …],
"left":["21697 there","21698 ESRCH","21700 ESRCH"]
```

读法：`17 spawn /bin/kill -TERM -- -21698` 就是 21698（`cat`）的 `exit` 到了 JavaScript 的时刻。哪个 pid 没有这一步，它的 `exit` 就没到。

同一次运行里还看到上一条用例留下的事会跑进下一条：claude 那条超时之后，它的 `--version` 在 codex 那条用例里才退出，codex 的 `steps` 里出现了 `7 spawn /bin/kill -TERM -- -21697`。所以上一个文件留下的进程如果在这条用例里收尾，下次的 `steps` 里看得见。

## 下次抓到怎么判断

先看卡住的那个 pid（claude 是 `cat`）在 `left` 里是什么，再看 `steps`：

| 看到 | 说明 | 之后 |
|---|---|---|
| `left` 是 `ESRCH`，`steps` 里它 `started` 之后**有** `sync /bin/kill -0`（`--version` 先退出，或上一个文件留下的） | Bun 自己收走了状态，而且那时正有 `spawnSync` 在跑。是思路 1 那一类，只是要负载才出现 | 照 `steps` 里的时刻差写复现，加上 CPU 限制。原因在 Bun 的 `spawnSync` |
| `left` 是 `ESRCH`，`started` 之后到 `stuck` **没有任何** `sync` | 和 `spawnSync` 无关，Bun 在平常的路上收走状态却没通知 | 思路 1 整类排除。往 Bun 自己的退出通知查，可以带着 `steps` 给 Bun 报问题 |
| `left` 是 `there`，`ps` 里是 `Z` | Bun 根本没去收，是没收到内核的通知 | 查 Bun 的 kqueue 监听 |
| `left` 是 `there`，`ps` 里没有它 | 是 `ps` 那次 `spawnSync` 把它收走的 | 直接坐实 `spawnSync` 会收别人的子进程 |
| `steps` 里有不是这条用例起的命令（`git`、别的 pid 的 `kill`） | 上一个文件留下的事在这条用例里跑 | 查上一个文件（`worktree.test.ts` / `system-append.test.ts`）结束时没等完什么 |

## 原因在哪一层

还不能确定。现有证据指向 Bun（退出状态被收走却没有 `exit` 事件，产品代码和测试都只是在等这个事件），但没有复现就不算查清。

如果原因在 Bun，真实的 Dispatcher 也可能碰到：查 Claude 版本（`agent.version`）时偶尔一直等到 Server 的时限才报超时，再查一次就好。只在机器很忙时才可能出现，没有在真实环境里见过。这句是推测。
