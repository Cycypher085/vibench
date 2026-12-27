# 偶发的测试失败

> 一条测试一行，2026-12-22 建表。碰到了照下面三条记一笔，不排查。怎么排查、怎么修见[测试](docs/testing.md)「修偶发失败」，这样做的理由见[方案](plans/2026-12-22-parked-failures.md)。

## 碰到时怎么记

1. **没改过的文件失败、单独跑通过**：在表里找这条测试，「见过」加一，更新「最近一次」和「现场」。没有就加一行，类填「未分」。不排查，照旧在回复里报告。
2. **日志在 worktree 里的**，记的时候拷一份到主仓库的 `tmp/test-runs/`，文件名不变。worktree 删掉时里面的日志也没了。
3. **「原因不明」的行满 3 次**，在回复里单独说一句「〈用例〉满 3 次了」。

两种失败不记：每次都失败的，不是偶发，登记到[已知问题](known-issues.md)；在 Vibench 会话里跑浏览器测试才有、用 `pnpm test:remote stories` 核对就通过的，是[会话里的假失败](docs/testing.md)。

## 四类各去哪

| 类 | 意思 | 之后 |
|---|---|---|
| 知道原因 | 查到了原因，或者从代码和报错看得出来。写着「推断」的没有复现证明过 | 攒成修复 Task，推断的先做出确定的复现再改。修完删行 |
| 忙时超时 | 只在机器忙的时候等不到或超过时限 | 不逐条查，只记次数。负载 15 以下也失败了，改归「原因不明」 |
| 原因不明 | 负载解释不了，或者没查过 | 见过满 3 次，或者见过 2 次而且两次的日志都在，可以开限时排查 |
| 未分 | 刚记下，还没归类 | 每周扫表时归类 |

只见过一次、14 天没再出现的删行，从 2026-12-22 起算。写着「可能已修」的，到 2027-01-05 没再出现也删行。

## 表

- 「见过」是下限：建表时取各处记录和留下的日志里数得出的较大值，之后每次加一。
- 「最近一次」写日期和那次的 1 分钟负载峰值。
- 「现场」只写文件名的，都在主仓库的 `tmp/test-runs/`。写「没有了」的，当时的日志已经删掉。

| 测试 | 类 | 见过 | 最近一次 | 现场 | 已知的 |
|---|---|---|---|---|---|
| `apps/dispatcher/test/session-env.test.ts`「Claude auth clears both layers…」 | 原因不明 | 17 | 12-24，14.4 | `unit-20261224-000006.log`（有 `VBTRACE`，停在 `stopping`，`left` 是 `ESRCH`）、`unit-20261223-134014.log`（有 `VBTRACE`，同样停在 `stopping`）、`unit-20261222-235510.log`（有 `VBTRACE`）、`unit-20261222-124213.log` | 是卡住，不是变慢：没卡的都在 0.4 秒内跑完，卡的都是整 5 秒。升到 Bun 1.4.5 没有修掉（6 次卡 2 次），超时那一刻没有还活着的子进程。用产品代码在空闲的本机跑约 700 轮没有卡过，真实的 Dispatcher 会不会这样没有排除。12-22 12:53 之后留下的 46 次整组都通过。**12-22 23:55 留下了记录**：停在第 20 毫秒的 `stopping`，之后没有 `close`，输出已读到结尾，3.5 秒时子进程已经不在，对应下面的 ⑤，在等一个没有来的 `close`。**记录点已在测试里（T55）**：超过 3.5 秒就打印 `VBTRACE` 行。找法：在跑测试的工作区根目录运行 `grep -rl "VBTRACE {" tmp/test-runs`，本机的在 `unit-<时间>.log`，测试机的在 `remote-<任务 ID>/1/tmp/test-runs/unit-<时间>.log`，通过的那几次也要找。读法：①没有 `stuck` 行、只有 `end` 行，或者 `stuck` 的 `at` 明显超过 3500：主线程被同步调用堵住了。最后一步是 `open` 而且在 `auth api_key` 那轮，是测试里读 Key 的命令，其余先看 `ProcessGroup.alive()` 的 `kill -0`。②最后一步是 `opening`：卡在打开会话，还没起子进程。③最后一步是 `started <pid>`，看 `processes` 里这个 pid：在、状态不是 `Z`，是子进程自己没跑完；状态是 `Z`，是它退出了而 Bun 没去回收；不在、也没有 `exit` 那步，是回收了却没通知到代码。④有 `exit`，没有 `output read to its end`：输出的管道没等到结尾，先看 `processes` 里还剩谁占着它。⑤最后几步有 `stopping`，没有 `close`：`session.stop()` 在等 `close` 事件；`close` 也有了，就是卡在驱动的收尾，和子进程无关。⑥`end` 的 `at` 不到 5000、用例通过了，而且 `stuck` 之后马上接着走：多半是起 `ps` 把它唤醒的，说明通知来过但没人处理。⑦12-23 起（T72）`stuck` 行多了 `left`，`steps` 里多了 `spawn …` 和 `sync …`，读法见下一行 |
| `apps/dispatcher/test/agent-update.test.ts`「claude > reads the installed and the latest version…」 | 原因不明 | 14 | 12-23，16.0 | `unit-20261223-131615.log`、`unit-20261223-010347.log`、`unit-20261223-005032.log`、`unit-20261223-004814.log`（都有新加的两项）、`unit-20261223-000000.log`、`unit-20261222-191550.log` | 和上一行看着是同一个现象：一个文件里最先起子进程的用例卡满 5 秒。升到 1.4.5 之后还在出现。单独起 138 个新进程、同一进程里 600 轮都没再现，脚本在 `tmp/2026-12-22-model-refresh/update/`。**记录点已在测试里（T55）**，三种 Agent 的第一条都有，找法和①③⑥的读法同上一行。`started` 依次是 `--version`、`cat settings.json`（只有 claude 有）、`curl`。`calls` 有内容，说明 `--version` 那个命令跑起来了；`asked` 有内容，说明 `curl` 的请求到了。claude 只有两个 `started`，就是卡在 `cat`。`started` 齐了、进程都不在：退出了但代码没收到通知，分不出是 `--version` 还是 `curl`。**12-23 记录点第一次抓到现场**：`stuck` 在 3503 毫秒，只有两个 `started`，卡在 `cat`；28 毫秒后列进程，两个都不在，按上一行的③是退出并回收了，却没通知到代码。**12-23 限时排查（T72）没有复现**：`spawnSync` 进行中兄弟进程退出、子进程在 Bun 登记监听之前就结束、管道已关退出未到时做垃圾回收，三种时序单独造出来都不丢，过程在[笔记](notes/2026-12-23-agent-update-hang.md)。**记录点加了两项**：`stuck` 行的 `left` 是 `ps` 之前对每个 pid 发信号 0 的结果，`there` 是还在（在跑或是僵尸），`ESRCH` 是已被收走；`steps` 里的 `spawn …`、`sync …` 是用例期间经 `Bun.spawn`、`Bun.spawnSync` 起的每个进程，`spawn /bin/kill -TERM -- -<pid>` 就是那个 pid 的 `exit` 到了代码的时刻。下次抓到看卡住的 pid：`left` 是 `ESRCH` 而且它 `started` 之后有 `sync /bin/kill -0`，是 `spawnSync` 进行时丢的，照 `steps` 的时刻写复现；`ESRCH` 而之后没有任何 `sync`，和 `spawnSync` 无关，是 Bun 平常的退出通知丢了；`there` 而 `ps` 里是 `Z`，是 Bun 没收到内核通知；`there` 而 `ps` 里没有它，是 `ps` 那次 `spawnSync` 收走的；`steps` 里有不是这条用例起的命令，是上一个文件（`worktree.test.ts`）留下的事在这里跑。**12-23 第一次带着新加的两项抓到**（`unit-20261223-004814.log`，还没排查）：卡住的 `cat` 是 6866，`left` 是 `ESRCH`，第 13 毫秒 `started`，第 74 到 91 毫秒有四次 `sync /bin/kill -0 -- -6864`，对得上「`spawnSync` 进行时丢的」那一种。之后一刻钟里又抓到两次（`unit-20261223-005032.log`、`unit-20261223-010347.log`），一模一样：卡住的都是 `cat`，`left` 是 `ESRCH`，它 `started`（第 72、56 毫秒）之后有四次 `sync /bin/kill -0`（第 219 到 234、59 到 113 毫秒）。`unit-20261223-131615.log` 也一样：`cat` 第 9 毫秒 `started`，四次在第 30 到 44 毫秒 |
| `apps/web/src/pages/CoordinatorQuota.stories.tsx` 的 `Panel`「两种 Agent：停上去就开，移开就关…」 | 知道原因 | 2 | 12-17，7.5 | `stories-20261217-115329.log`、`stories-20261217-092849.log` | 可能已修。原因有确定的复现（[笔记](notes/2026-12-22-quota-panel-flaky.md)）：别的测试文件把真鼠标留在面板出现的位置，移开后面板不关。2026-12-22 起故事和别的浏览器测试各用各的页面（T67），同一个复现改前失败、改后通过。12-17 那两次是不是这个原因是推断，日志里没有鼠标位置，所以先留着观察。再出现时看 `stories.test.tsx` 的第一条「故事的页面里没有别的测试文件留下的真鼠标」：它也失败就是页面又共用了，它通过就是另有原因 |
| `apps/dispatcher/test/claude-auth.test.ts`，整个包停在这个文件中途 | 原因不明 | 1 | 12-22，53.3 | `unit-20261222-170839.log` | 包不再有输出，8 分钟时限到了才被结束。前后两次同样的代码 80 秒内跑完。那次已经是 Bun 1.4.5，不是同步起进程的空转。下次要抓：对测试进程跑 `sample`，看还有哪些子进程 |
| `apps/web/test/coordinator-question-return.test.tsx`「进来时还等着的题，自己答完…」 | 原因不明 | 2 | 12-17，12–18 之间 | 没有了 | 在 master 和一个分支上各失败过。之后留下的 73 次都通过。下次要抓：报错原文 |
| `apps/web/test/coordinator-question-return.test.tsx`「回首页再去同一道答过的题…」（#124） | 原因不明 | 1 | 12-15，没记 | `tmp/2026-12-15-long-message-build/verify/return-parent.log` | Chromium 里只失败过一次，之后留下的 93 次都通过。另外在 WebKit 里每次都差 1 px（期望 24，实际 25），日志是 `tmp/2026-12-15-release-merge-2/recheck.log`；日常的 stories 不跑 WebKit |
| `apps/server/test/push-hosted.test.ts`「主机身份换代」 | 原因不明 | 1 | 12-11，没记 | 没有了 | 列表顺序不一样。下次要抓：两份列表的内容，看是不是同一毫秒写入的 |
| `apps/web/test/coordinator-answer-panel.test.tsx`「退出登录清掉这个标签里的答题草稿」 | 原因不明 | 1 | 12-11，没记 | 没有了 | 报 `reading 'includes'`，没有堆栈。下次要抓：堆栈 |
| `apps/server/test/issue-session-commands.test.ts`「Issue 在排队时回答主会话的提问…（B-5）」 | 原因不明 | 1 | 12-11，没记 | 只剩摘要 `tmp/2026-12-11-coordinator/fix-a-changed.log` | 249 毫秒就失败，不是超时。下次要抓：断言的期望和实际 |
| `apps/dispatcher/test/claude-auth.test.ts`「a late inspection initialization cannot read…」 | 原因不明 | 2 | 12-22，63.2 | `unit-20261222-061822.log`、`unit-20261217-122801.log` | 平时 7 毫秒，失败时都是整 5 秒，是卡住，不是变慢。看着像开头两行那种现象，没有核实；两次都在 Bun 1.4.2 上。下次要抓：停在哪一步，记录点可以照开头两行的做 |
| `apps/server/test/activities.test.ts`「detached 回答消息失败时…」 | 原因不明 | 2 | 12-22，76.5 | `unit-20261222-162711.log`、`unit-20261217-122733.log` | 不是超时：回答接口该答 422，两次都答了 200。下次要抓：假设备那时有没有收到 `session.start`、答的是不是那条错误 |
| `apps/web/test/coordinator-prefetch.test.tsx`「鼠标停留 100 毫秒才读，只读一次…」 | 原因不明 | 2 | 12-22，56.5 | `stories-20261222-163026.log`、`stories-20261222-152145.log` | 两次报错不同：一次停够 100 毫秒还没读，一次 `getCoordinatorThread` 读了两次。前一次负载只有 12.0。测试用的是假时钟。下次要抓：两次读各是谁发起的 |
| `apps/server/test/verification-remove.test.ts`「目标库不存在时拒绝，不自动创建数据库」（#149） | 知道原因 | 4 | 12-22，30.8 | `unit-20261222-130306.log`、`unit-20261221-231610.log` | 可能已修。推断：测试用 `spawnSync` 起命令行，撞上 Bun 1.4.2 同步起进程的空转（[笔记](notes/2026-12-22-bun-spawnsync-hang.md)），整 10 秒超时，和负载无关（有一次只有 11.5）。12-22 13:32 升到 1.4.5，之后留下的 60 次都通过。另有一次整个文件挂住 429 秒 |
| `apps/server/test/verification-remove.test.ts`「apply 删除完整引用、恢复状态并生成快照：ended」（#149） | 知道原因 | 3 | 12-22，30.8 | `unit-20261222-130306.log` | 可能已修，同上一行。文件里只有这两条起子进程 |
| `apps/web/test/coordinator-question-return.test.tsx`「手机上点开待答组的通知…」（#124） | 知道原因 | 12 | 12-22，12.0 | `stories-20261222-152145.log`、`stories-20261216-113159.log` | 可能已修。推断：从通知打开的层刚画出来时按关闭会被丢掉，报错正是答题层还在。产品这一处由 `236bb54af` 修好，12-22 19:15 进 master，之后留下的 5 次都通过 |
| `apps/web/src/pages/CoordinatorMobile.stories.tsx` 的 `CloseToWork`（#124） | 知道原因 | 23 | 12-22，69.5 | `stories-20261217-115643.log`、`tmp/2026-12-22-process-priority/stories/现在.log` | 可能已修，同上一行：报错是点 X 后 Worker 层还在（`expected 'worker' to be null`）。会话里还有另一种报错（`container … got null`），那是等不到元素。GitHub 的 macOS 上 9 次失败 8 次 |
| `apps/web/test/tunnel-connection.test.ts`「另一个标签页断开了主机…」 | 知道原因 | 2 | 12-22，26.1 | `unit-20261222-105715.log` | 推断：断开要等几步异步操作，测试只空转三次事件循环（`flush()`）就断言，忙的时候还是 `connected`。12-18 那次的日志没有了 |
| `apps/cli/test/admin/use-app.test.ts`「works end-to-end with real launchdServices…」 | 忙时超时 | 5 | 12-23，42.3 | `unit-20261223-191509.log`、`unit-20261222-170839.log`、`unit-20261222-162711.log` | 都是整 5 秒，平时 1 秒。出现时负载 41.9 以上，之后留下的 22 次都通过 |
| `apps/cli/test/admin/app.test.ts`「Dispatcher registration and unattended agree after upgrade…」 | 忙时超时 | 5 | 12-23，35.9 | `unit-20261223-191020.log`、`unit-20261222-162711.log`、`unit-20261222-141123.log` | 都是整 5 秒，`legacy plist` 的 true 和 false 各 4 次。最低一次负载 23.3，之后留下的 29 次都通过 |
| `apps/cli/test/admin/upgrade.test.ts`「below macOS 15: refused before anything is downloaded…」 | 忙时超时 | 2 | 12-22，76.5 | `unit-20261222-162711.log`、`unit-20261222-160450.log` | 5.5 秒，平时不到 1 秒。失败时叫「below macOS 26」，12-22 改的名 |
| `apps/server/test/usage-limit.test.ts`「A7: dispatcher reconnect and overdue wakeup…」 | 忙时超时 | 2 | 12-22，31.8 | `tmp/2026-12-22-spawnsync-hang-fix/full-1.log`、`full-2.log` | 2 秒内没等到假设备收下第一句输入。下面两行 Server 的等的也是这一句 |
| `apps/server/test/coordinator-admission.test.ts`「… MCP 占用后两种角色都只记拒绝，不影响准入」 | 忙时超时 | 1 | 12-22，69.5 | `unit-20261222-160903.log` | 同上：没等到第一句输入 |
| `apps/server/test/issue-session-commands.test.ts`「Codex 的 detached 提问 > 带整体想法…」 | 忙时超时 | 1 | 12-22，47.5 | `unit-20261222-202352.log` | 同上：没等到第一句输入 |
| `apps/server/test/issue-session-commands.test.ts`「打断 > 设备回答了…」 | 忙时超时 | 1 | 12-22，47.5 | `unit-20261222-202352.log` | 紧跟在上一行后面，连接被断开（`ECONNRESET`）。推断是上一条超时后收尾带出来的 |
| `apps/server/test/coordinator-inspect.test.ts`「inspects a Coordinator session in a file database…」 | 忙时超时 | 1 | 12-11，没记 | 只剩摘要 `tmp/2026-12-11-coordinator/hd-flaky/final-changed.log` | 10 秒超时。它会另起进程跑命令行 |
| `apps/web/test/device-permissions-page.test.tsx`「设备页的系统授权不与检查清单重叠…」 | 忙时超时 | 6 | 12-22，56.5 | `stories-20261222-163026.log`、`stories-20261222-162708.log` | 2 秒内等不到「系统授权」标题。最低一次负载 23.3，负载 6.8 到 12.8 时 0.4 到 0.8 秒通过 |
| `apps/web/src/features/setup-guide/SetupGuidePage.stories.tsx` 的 `PermissionsLater` | 忙时超时 | 2 | 12-22，69.5 | `stories-20261222-161034.log`、`stories-20261222-124228.log` | 等的是上一行的同一个标题 |
| `apps/web/test/coordinator-call-fold.test.tsx`「在中间切换：正在看的那条留在原处…」 | 忙时超时 | 1 | 12-22，69.5 | `stories-20261222-161034.log` | 用了 17 秒，补跑 2.8 秒 |
| `apps/web/test/coordinator-page-scroll.test.tsx`「全文独立滚动，复制保留原文…」（#124） | 忙时超时 | 7 | 12-18，没记 | `stories-20261217-120611.log`、`tmp/2026-12-16-cancel-queued/ab-1-cancel-queued.log` | 等不到「第 30 个任务做完了。」这句。WebKit 里也有过一次 |
| `apps/web/test/coordinator-step-detail.test.tsx`「固定后运行结束，原步骤已收进工具行…」 | 忙时超时 | 3 | 12-22，56.5 | `stories-20261222-163026.log`、`tmp/2026-12-16-cancel-queued/ab-1-master.log` | 页面还停在加载中，等不到那个工具行 |
| `apps/web/test/issue-form-start.test.tsx`「附件未就绪不能确认启动…」（#124） | 忙时超时 | 2 | 12-17，46.5 | `stories-20261217-115040.log`、`stories-20261215-161439.log` | 重试和删除两种各一次，等不到「仍然启动」按钮 |
| `apps/web/src/pages/CoordinatorMobile.stories.tsx` 的 `AccessLost` | 原因不明 | 8 | 12-23，6.8 | `tmp/2026-12-23-questions-column/test-runs/stories-access-lost.log`、`tmp/2026-12-22-process-priority/stories/session-stories.log` | 等不到「关闭全局」按钮，页面停在「正在加载…」。12-23 那次负载不高，同时在跑全仓类型检查，单独补跑通过。只在开发主机的会话里见过，测试机上没有 |
| `apps/web/src/pages/CoordinatorMobile.stories.tsx` 的 `OldReply`（#124） | 忙时超时 | 3 | 12-16，57.4 | `tmp/2026-12-16-topbar-fold/coordinator-stories.log` | 已读序号停在 9，要求至少 10 |
| `apps/web/src/pages/CoordinatorMobile.stories.tsx` 的 `Navigation`（#124） | 忙时超时 | 6 | 12-22，34.8 | `stories-20261222-052935.log`、`stories-20261217-115040.log` | 等不到「Coordinator 停下了…」按钮或「尚未解除」。5 次在 GitHub 的 macOS（3 核），1 次在开发主机 |
| `apps/web/src/pages/CoordinatorPages.stories.tsx` 的 `CancelInSession` | 忙时超时 | 2 | 12-22，4.9 | `tmp/2026-12-16-topbar-fold/coordinator-stories.log` | 等不到「已经收到，取消不了」。最近一次在 GitHub 的 Linux（4 核），前一次在开发主机，负载 57.4 |
| `apps/dispatcher/test/worktree.test.ts` 起 git 多的十来条，最常见的是「wouldConflict…」「integrated…」「路径上是一个普通目录…」 | 忙时超时 | 13 | 12-23，28.9 | `unit-20261223-011141.log`、`unit-20261222-065904.log`、`unit-20261222-061822.log` | 都是超过 5 秒，一次常有好几条，平时每条约 0.7 秒。之后留下的 70 次都通过。原来记在 KI-130 |
| `apps/relay/test/capacity.test.ts`「the private command line shows and confirms the limit…」 | 忙时超时 | 11 | 12-22，42.6 | `unit-20261222-234109.log`、`unit-20261222-162711.log` | 超过 10 秒。它一次接一次地起 9 个命令行进程。9 次在 GitHub 的机器上（macOS 3 核、Linux 4 核），测试机上只有 1 次 |
| `apps/server/test/issue-queue.test.ts`「准入后启动失败，队列继续往前走」 | 忙时超时 | 4 | 12-22，76.5 | `unit-20261222-162711.log`、`unit-20261217-122801.log` | 等 Issue 变成 `error`，到时限还是 `running`。最低一次负载 27.2 |
| `apps/web/test/sync.test.ts`「范围外旧推送不拉低分页边界…」 | 忙时超时 | 3 | 12-17，46.5 | `unit-20261217-114715.log`、`unit-20261216-202650.log` | 超过 5 秒，它要造一万条 item。负载都在 46 以上，之后留下的 135 次都通过 |
| `apps/server/test/herdr-terminal.test.ts`「输入重置 10 分钟空闲…」 | 忙时超时 | 2 | 12-21，23.9 | `unit-20261221-114801.log`、`unit-20261217-122733.log` | 超过 10 秒，平时约 2.5 秒，通过的最长一次 9.5 秒 |
| `apps/server/test/issue-session-events.test.ts`「turn_ended and settled > a completed turn records the reply…」 | 未分 | 1 | 12-23，20.1 | `unit-20261223-000739.log` | `settle` 之后马上读，`attentionReason` 该是 `turn_end`，读到 `null`。118 毫秒就失败，不是超时。之前留下的日志里通过 28 次，单独跑也通过 |
| `apps/server/test/coordinator-clocks-api.test.ts`「projects a Worker’s stall at the default threshold」 | 未分 | 1 | 12-23，没记负载 | 没有了 | 本机上和全仓库类型检查、`packages/coordinator` 的测试同时跑，3.2 秒时失败，报错没有留下。单独跑、和另外三个 Server 测试文件一起再跑都通过，测试机整组也通过。 |
| `apps/web/src/features/deck/DeckPage.stories.tsx` 的 `Filter`（#124） | 未分 | 1 | 12-22，没记 | 没有了 | 像是负载高时超时，单独跑三次都通过 |
| `apps/web/src/pages/CoordinatorMessages.stories.tsx` 的 `Folded`（#124） | 未分 | 1 | 12-15，没记 | `stories-20261215-161439.log` | 等不到「第 30 个任务做完了。」这句。失败的那个分支当时正在改消息折叠，复核通过 |
| `packages/coordinator/test/quiet.test.ts`「a whole turn just before the first span is over (a round every 1000 ms)…」 | 未分 | 1 | 12-23，18.1 | `unit-20261223-012744.log` | 整 5 秒超时，平时 0.6 到 1.2 秒。单独补跑整个文件 1.3 秒通过。`Failed query: begin` 是超时后收尾关了库带出来的 |
| `apps/dispatcher/test/session-env.test.ts`「agy: only the variables of env in a session…」 | 未分 | 2 | 12-24，9.8 | `unit-20261224-212850.log`、`unit-20261223-012744.log` | 整 5 秒超时，平时约 2.5 秒。单独补跑通过。和表里第一行同一个文件，是不是同一个现象没有查 |
| `packages/coordinator/test/task-check.test.ts`「7: nothing done: after 40 minutes, then 80…」 | 未分 | 1 | 12-23，28.9 | `unit-20261223-011141.log` | 超过时限，同一次共 8 条都是这样。同时有另一组测试在跑。单独跑文件通过 |
| `packages/coordinator/test/in-project.test.ts`「more than a page (100) of calls in one turn read at its end…」 | 未分 | 1 | 12-23，28.9 | `unit-20261223-011141.log` | 超过时限，同一次共 8 条都是这样。同时有另一组测试在跑。单独跑文件通过 |
| `packages/sessions/test/codex-input.test.ts`「Codex 0.178 echoes clientId on both item notifications…」 | 未分 | 1 | 12-23，28.9 | `unit-20261223-011141.log` | 超过时限，同一次共 8 条都是这样。同时有另一组测试在跑。单独跑文件通过 |
| `apps/server/test/issue-queue.test.ts`「没被挡住时 queue 不起作用…」 | 未分 | 1 | 12-23，28.9 | `unit-20261223-011141.log` | 超过时限，同一次共 8 条都是这样。同时有另一组测试在跑。单独跑文件通过 |
| `apps/server/test/deck-http-admission.test.ts`「execute now HTTP 已提交仍在等设备时只关闭 Issue」 | 未分 | 1 | 12-23，28.9 | `unit-20261223-011141.log` | 超过时限，同一次共 8 条都是这样。同时有另一组测试在跑。单独跑文件通过 |
| `apps/cli/test/admin/refusal.test.ts`「invalid uninstall combinations rejected…」 | 未分 | 1 | 12-23，28.9 | `unit-20261223-011141.log` | 超过时限，同一次共 8 条都是这样。同时有另一组测试在跑。单独跑文件通过 |
| `apps/cli/test/admin/refusal.test.ts`「dir works without an installation…」 | 未分 | 1 | 12-23，28.9 | `unit-20261223-011141.log` | 超过时限，同一次共 8 条都是这样。同时有另一组测试在跑。单独跑文件通过 |
| `apps/web/test/coordinator-send-keys.test.tsx`「手机：没发出去的放回输入框…和等答复时加的同名附件不撞名…」 | 未分 | 2 | 12-23，15.4 | `stories-20261223-174526.log`、`stories-20261223-163048.log` | 用了 4.1 秒，报 `Unable to find role="textbox" and name "对 Coordinator 说，或用 @名字 对某个 Worker 说"`，DOM 里还停在「正在读 Coordinator」。`b37b3d14e` 上的 `test:remote all`，同一台测试机另有托管检查在跑。单独跑这个文件 14 条全过，这一条 0.8 秒。和那次发布带的改动有没有关系没查出来：读取中的这段页面没改，`CoordinatorPage.tsx` 读到之后的部分改过（T91）。第 2 次在 `853b3d038` 的 `test:remote all`：同一句报错、同样停在读取中，同时有托管检查在跑，单独跑 14 条全过 |
| `apps/server/test/issue-lifecycle.test.ts`「启动失败无 Agent 会话 ID，重开回到 error…」 | 未分 | 1 | 12-23，64.6 | `unit-20261223-190625.log` | 重试之后 `attention` 应当是空的，读到的还是 `reopened`，用了 1.0 秒。同一次别的都通过，前一次几乎相同的代码整组里它也通过。单独跑文件 25 条全过 |
| `apps/dispatcher/test/session-env.test.ts`「none of the variables the dispatcher reads…」 | 未分 | 1 | 12-24，9.8 | `unit-20261224-212850.log` | 单独补跑通过 |
| `apps/server/test/device-install.test.ts`「安装脚本 Linux x86_64」 | 未分 | 6 | 12-25，6.2 | `unit-20261225-173055.log`、`unit-20261225-160838.log`、`unit-20261225-155505.log`、`unit-20261225-025148.log`、`unit-20261225-001411.log`、`unit-20261224-212850.log` | 10 秒超时，单文件补跑 35 条通过 |
| `apps/dispatcher/test/herdr-bridge.test.ts`「缺少二进制、socket 不在、方法不支持和 snapshot 错误分别报告原因」 | 未分 | 1 | 12-24，9.8 | `unit-20261224-212850.log` | 约 2 秒超时，补跑本条通过，文件仍有其他超时 |
| `apps/dispatcher/test/herdr-bridge.test.ts`「初次订阅的 pane 已退出时重读快照，空 session 也能接上」 | 未分 | 1 | 12-24，9.8 | `unit-20261224-212850.log` | 约 2 秒超时，补跑本条通过，文件仍有其他超时 |
| `apps/web/test/coordinator-send-keys.test.tsx`「答题：按住 Enter 只前进一题…」 | 未分 | 1 | 12-24，4.5 | `stories-20261224-214522.log` | 单文件 14 条补跑通过 |
| `apps/cli/test/install.test.ts`「explicit development installation can replace a newer version」 | 未分 | 1 | 12-25，8.6 | `unit-20261225-001411.log` | 5 秒超时，单文件 6 条补跑通过 |
| `apps/dispatcher/test/session-env.test.ts`「Codex: only the variables of env, and none without env」 | 未分 | 1 | 12-25，8.6 | `unit-20261225-001411.log` | 3 秒超时，单文件 36 条补跑通过 |
| `apps/dispatcher/test/herdr-bridge.test.ts`「disconnect 后清空目录、退避重连并重新准入」 | 未分 | 1 | 12-25，8.6 | `unit-20261225-001411.log` | 2 秒超时，单文件 22 条补跑通过 |
| `apps/e2e/test/hosted.test.ts`「uses the app with a passkey login…」 | 未分 | 3 | 12-25，2.9 | `hosted-20261225-152459.log`、`hosted-20261225-084457.log` | 300 秒超时，结束挂起的该轮 Vitest 后原文件 20 项通过，该项本次 2.97 秒 |
| `apps/web/test/build/hosted-build.test.ts`「WebKit：样式表在入口运行前就下载失败了…」 | 未分 | 1 | 12-25，3.9 | `hosted-20261225-084457.log` | locator.waitFor 15 秒超时，单文件原样补跑 50 项通过 |
| `apps/e2e/test/hosted-pairing.test.ts`「cancelling the system verification leaves the page as it was…」 | 未分 | 3 | 12-25，7.3 | `hosted-20261225-151006.log`、`hosted-20261225-030616.log`、`hosted-20261225-014034.log` | 首轮 300 秒超时，停止挂起测试，单文件 20 通过、1 跳过，本项本次 3.68 秒 |
