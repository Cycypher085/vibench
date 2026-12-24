# Next up

> 接下来要做的事，按时间排。做完一项就删掉，结果记到条目指定的 kb 文档，这里不留记录。

## 额度提醒 · Claude 的 7 天额度下一次重置后看一次恢复

额度提醒已上 live（T102，[方案](plans/2026-12-23-quota-alert.md)）。额度真的重置后 Coordinator 会不会把模型改回来，还没见过。重置后在提醒过的 Coordinator 上看：Thread 有「额度已重置」那一行，之后新开的 Worker 用回原来的模型。这期间没有任何一个提醒过，就删掉这一条。

## 随下一个稳定版切 app 站 · 官网第一次由 Actions 发布

T189（2026-12-23）：令牌和变量已写入私有仓库，`action=check` 在 Actions 上通过。上传、切流量和退回只在本机用假的 Cloudflare 接口和真实的 Wrangler 演练过。**从现在起，向私有仓库推送的 master 里只要有 `landing-design/publish/worker/**` 的改动，就会真实发布**，第一次发布之前推送先核对这个目录。做法见[官网发布说明](../landing-design/publish/README.md)「自动发布」，每次先告诉用户时间：

1. 第一次真实发布要有人看着，经用户同意才做，选一次只换静态文件的 `action=all`，不为验证造改动。看回读通过，线上版本的说明是 `worker=… pages=…`。
2. 下一次 Worker 代码合入 master：自动只发 Worker，首页和文档不变。
3. 下一次带 D1 迁移的改动：`plan` 停在「D1 迁移 … 线上还没应用」，人应用后重跑通过。

都看过后删掉这一条，并删掉那份说明里的「还没有真实发布过」。

## 第一个由 GitHub Actions 发布的稳定版 · 核对整条流程，真实跑一次 `switch-app`

- **发布 workflow**（T185，2026-12-22）只在一次性的试跑仓库里跑过。这几处试跑时跳过了，第一次真实发布时逐项看：
  1. `pnpm release tag <版本> --dry-run` 通过，去掉 `--dry-run` 后运行开始，私有仓库里没有任务运行。
  2. `draft` 任务里「The app site, the sandbox and the website are ready for it」核对了官网安装地址，`preflight.ts` 的输出不是 `"installer":null`。
  3. 批准页面的摘要里「下一步」的命令能照着做。
  4. 「macOS 15 SQLite (others)」的日志里，`apps/dispatcher/test/access.test.ts` 的这 3 条通过：「source authorize downloads…」「bad download cannot install a key」「the gate it installs carries its version…」。它们是 #172 的修复（`71fca90ec`，T241）第一次在真实的 macOS 15 上跑，试跑的代码里没有这个修复。这组不拦发布，任务显示通过与否都要打开日志看。通过后在 #172 写上结果；两台真实的 Mac 之间授权还没走过，关不关由用户定。
- `pnpm release switch-app`（T186，2026-12-22）只在替身上切过站，`--dry-run` 对着试跑仓库里真实公开的不可变 Release 通过过一次。这个版本公开后，先告诉用户，再在开发主机上按[「切 app 站」](docs/deployment.md)做：
  1. `pnpm release switch-app <版本> --dry-run`：能找到 `app-site-<版本>` 产物，不可变 Release 的发布证明能验过。
  2. 去掉 `--dry-run`：切站成功，从官网安装地址真实安装并核对 `contentId`。
  3. 再跑一次：输出 `"switched":false`，不重复切站。
  4. 官网随它发布（T189，2026-12-23）：先把 `source/v<版本>` 推到私有仓库。`--dry-run` 打印「官网会从私有提交 … 发布」，真实运行最后打印官网的运行链接，摘要里公布前核对七项通过。上面「官网第一次由 Actions 发布」的第 1 条要先做完。
- 有不对的修完再发下一版，结果记到 `docs/deployment.md` 的「自动发布」和「切 app 站」，删掉那里的「还没有用它发过真实版本」。

## 第一个带设备程序的稳定版 · 核对 Release 的附件，让一台 Linux 设备经跳转安装一次

Linux 和 Intel Mac 设备的程序随稳定版发布（#175，T79、T92，2026-12-23）只在替身的 GitHub 和本机的假下载地址上走过。自动发布里试运行 Intel 程序的任务 `intel` 还没有在 GitHub 上跑过，发这一版之前先跑一次预演。

1. 批准前看摘要和草稿：
   - 摘要里说这一版带不带 Intel Mac 的设备程序。`intel` 任务的结果和用时记到[部署说明](docs/deployment.md)「自动发布」的表里。
   - 附件共十个，其中六个是 `vibench-dispatcher-<版本>-<平台>`、`vibench-cli-<版本>-<平台>`，平台是 `darwin-x64`、`linux-x64`、`linux-arm64`。不带 Intel 时是八个。
   - `compile`、`intel`、`sign`、`draft` 几个任务的用时：每次多传约 690 MB。
2. 公开并切站后，用装着这个稳定版的主机（或临时根目录）让一台 Linux 设备执行设备页的安装命令：经跳转从 GitHub 下载，装好后在线。测试机的做法见[接入一台 Linux 设备](docs/stack.md#接入一台-linux-设备)。
3. 结果记到 #175 和[设备程序方案](plans/2026-12-22-device-pack.md)「实施步骤」第 3 步。通过后改 `docs/multi-device.md`「Linux 设备（试用）」里的实测范围。
4. 这一版带了 Intel 的程序，就告诉用户可以请 PR #2 的作者试装了。消息草稿在 #175 的评论里，由用户决定什么时候发。试装结果记到同一个地方，再改「Intel Mac 设备（试用）」里的实测范围。

## 第一个用 xz 压缩的稳定版 · 批准前核对两处

- 包换成 xz（T263）之后的第一个稳定版。
  1. 运行页面里 `sign` 的用时：估计约 5 分钟（压缩实测 213 秒），时限 20 分钟。
  2. 批准摘要里「安装包」那一行：约 32 MB。上一版是 1.2.6 时，少约 29 MB。
- 结果记到 `docs/deployment.md` 的「自动发布」表格 `sign` 一行，换掉「还没有真实数字」。

## Agent 提速（2026-12-22 22:39 已发布（`5d3d9855f`，API 176、协议 49））· 随 #188 重量一次，要有 30 条新 Worker 会话

- 用户 2026-12-23 决定推迟，等有空再量，由 #188 跟。
- 在 `apps/server` 运行 `pnpm agent:latency --since 2026-12-22T22:46`，确认「Worker claude 新会话」的次数不少于 30，再和 [Agent 提速 plan](plans/2026-12-22-agent-speed.md) 的「目标」表对比。发布前（到 2026-12-22 13:37）同一条命令的读数，单位秒：

  | 目标表的行 | 看哪一格 | 发布前 |
  |---|---|---|
  | Worker 新会话发出第一个请求 | Worker claude 新会话，就绪 → 发出请求 | p50 1.80，p95 6.87，最长 30.1 |
  | `initial_instructions` 里等 Agent 检查 | 工具 `mcp__coordinator__initial_instructions` | p50 4.66（只有 5 次） |
  | Codex 新会话到进程就绪 | Worker codex 新会话，入队 → 就绪 | p50 2.45，p95 4.65 |
  | Dispatcher 重启 | 最近几次「启动 → 连上」 | 12–16 |
  | 新建 Task 并开 Worker 的一批 | 收到一批 → 新 Task 的第一个 Worker 开出来 | p50 13.7，p90 36.5 |

- 挑机器不太忙的时间段比。2026-12-22 当天多组 Agent 一起干活（负载 50 以上），同一格是 p50 2.23、p95 28.1。
- 新建 Coordinator 和启动 Issue 时等 Agent 检查的时间没有记录，这条命令量不到，在页面上各试一次。
- 结果写回 plan。达不到目标的，按读数继续查。

## 下一个稳定版切版本时 · 确认 `cut` 打印的 Discord 公告

- `pnpm release cut` 会渲染并打印这一版的 Discord 公告（T217，2026-12-22），只在仓库的克隆里用 `--dry-run` 走过。下一个稳定版真实运行时，看打印的全文和「下一步」的提示，把公告和更新说明、快照报告一起交用户确认。
- 自动发送（T220）上线之前，切站完成后手动发，做法见[「发布稳定版」](docs/deployment.md)的「发布前核对」。发出后核对 `#announcements` 里的文字和确认过的一致。

## 第一份真实的 v6 或 v7 答卷出现后 · 看它进表格

- 2026-12-22 问卷 v6 与答卷导出接口上线（T195），同日升到 v7、导出带邮箱（T209）。线上出现第一份真实答卷后（只查计数：`SELECT form_version,count(*) FROM answers WHERE form_version>=6 GROUP BY form_version`），确认它在一小时内进了 Google 表格的「答卷」和「选项」两个标签页，手写的「其他」和留言显示正常。v7 的答卷带邮箱、v6 的不带：第一份 v7 答卷在「答卷」页最后一列「邮箱」有值且与其他列不错位，「选项」页没有邮箱。做法见 `landing-design/publish/README.md`「答卷导出」。

## 本地网络查得到状态的版本发到 nightly 之后 · 开关实测（要有人在 Mac 前）

- 2026-12-22 设备改成读系统文件报本地网络的状态（协议 v46、API 166，[plan](plans/2026-12-22-local-network-check.md)）。只读核对过文件里的取值，没有实测开关切换后多快更新，请用户在自己的 Mac 上做：
  1. 打开设备页「系统授权」，本地网络应直接是「已允许」，没有按钮。
  2. 在系统设置里关掉 Vibench 的本地网络开关，点「重新检查」，应变「拒绝过」。
  3. 点「去设置里打开」，再打开开关，几秒内应自己变「已允许」。
- 有新装的 Mac 时看一眼弹框还没点时页面是什么状态，应是「等你点『允许』」。
- 请反馈「允许一直点不了」的用户再走一次设置向导第 1 步。
- 结果记进[授权调查](plans/2026-12-17-onboarding/research/permissions-survey.md)「本地网络的授权状态从哪读」，并勾上 plan 的第一条验收标准。

## 1.0.0 之后 · 会话因授权卡住时加「去授权」链接

- 来自[授权二期 plan](plans/2026-12-17-onboarding/permissions.md)「功能与交互」（挪后项）：当会话因 macOS 隐私授权卡住（如 `privacy_pending` / `privacy_denied`）时，在报错后面加直达设备页「系统授权」一节的「去授权」链接。

## 发布后补验 · 手机等 Mac 升级后才切换网页

- 用一部已配对稳定版主机的手机，验证手机在 Mac 升级后才切换到新网页并恢复连接。等有这样的手机时再做，不要为此降级测试用 Mac。

## 每周一（从 2026-12-28 起）· 扫一遍偶发失败的表，约半小时

- 按[方案](plans/2026-12-22-parked-failures.md)第四节，看[偶发的测试失败](flaky-tests.md)：
  1. 删过期的行：只见过一次、14 天没再出现的；写着「可能已修」、到 2027-01-05 没再出现的。
  2. 给「未分」的行归类。新出现的「知道原因」按包攒成修复 Task 的建议。
  3. 看测试里留的记录点有没有打印过东西，有就开限时排查。
  4. 对一下这周 Worker 的回复：报了偶发、表里没记的补上。
- 用一段话报告：表里多少行，这周进出多少，上一批排查的结果。
- 这一条每周都做，做完不删。

## 2026-12-29 之后 · 社区运营的两项后续

- 内容和做法记在 `kb/confidential/local-operations.md` 和 `scripts/discord/README.md`（公开快照都不含）。

## 2027-01-05 · 复查偶发失败的表用不用得起来

- 只读运行主仓库的 `tmp/2026-12-22-parked-problems/mention-rate.sql`（用法在文件开头），看回复里提到「偶发」的 Worker 占多少，和 2026-12-22 的 12% 比。把两处起始日期改成 `2026-12-23`，只数建表之后的。
- 数[表](flaky-tests.md)的行数，和建表时的 44 行比。
- 看第一批三个限时排查的结果。一条原因都没查出来，就停掉排查这一半，只留表和删行的规矩。
- 结果写回[方案](plans/2026-12-22-parked-failures.md)，勾掉最后一步。

## 2026-12-27 起 · 复查 Worker 互发消息和会叫醒的中途通知

- 2026-12-20 11:31 UTC 随 `1.2.0-local.202612201131` 上线。用过互发消息的 Coordinator 满 5 个，或者到 2026-12-27，先到哪个就做。12-21 已经初查过一次，见[计划](plans/2026-12-19-worker-messages.md)「发布后初查」，这次对着它看变化。
- 只读查 `crd_entries` 里 `kind = 'worker.message'` 的记录，按 `"to"` 是不是 `router` 分开：
  - 互发消息：一共多少条；有没有 Worker 还在请 Router 转话；有没有空闲的 Worker 来回发（看完全由互发消息引起的 `worker.turn_end`）；`verify`、`review`、`advisor` 各收到多少条；Router 有没有重转已经送到的话，尤其是 Worker 同时发了中途通知的情况（风险 8）。
  - 中途通知（`expects = 'act'`）：多少条，从发出到进 batch 用了多久，有多少其实只是进度，或者该直接发给别的 Worker。在关着通知的 Coordinator 里，看有没有 Worker 只为告诉 Router 一件事就提前结束回合。
- 根据结果定三件事：要不要轮次上限，要不要限制 `advisor`，中途通知的默认值要不要改。结论写进同一份计划，有问题的记进 `kb/known-issues.md`。

## Worker 写题上线 7 天后 · 再量一次提问

- 上线日期 2026-12-22 22:46（`5d3d9855f`）。满 7 天后，只读运行 `python3 -I scripts/question_stats.py ~/.vibench/data/vibench.sqlite --since <上线时间>`，和[规划](plans/2026-12-21-worker-questions-and-artifact-loop/worker-questions.md)「背景」里上线前的数对照：替 Worker 问的题里 Worker 自己提的（`proposed_entry` 不为空）占多少，放行、放行前取消、一直没发的各多少，`proposal_reminder` 几次，满 6 题的组后面紧跟另一组的次数。
- 结果记回那份规划的步骤 10 下面。Worker 很少用工具，或提醒很多，记进 `kb/known-issues.md` 并问用户要不要调提示词。

## 验收页（四期第二步，#150）· 2026-12-23 10:32 已发布（`837976224`）

- **2026-12-30 数一次**：交了几页、占做完的 Task 多少；有「要你看」的项的页占多少，每页几项；你点 LGTM 和提意见各多少；Coordinator 把页退回给 Worker 几次。做完的回复里带提交号的、说怎么查的各占多少；有没有为了结掉任务来问用户的（这两样 T47 改过，这次数到的是改之前的，那一版发布满 7 天再数一遍对比，写回[那份规划](plans/2026-12-21-worker-questions-and-artifact-loop/reporting-results.md)的「风险与待定」）。看「什么都标要你看」和「写得不好没人把关」有没有发生，结果写回[规划](plans/2026-12-21-worker-questions-and-artifact-loop/verification-evidence.md)的「风险与待定」。

## 验收页核对图和原文（四期第三步，#150）发布 7 天后 · 看误报

- 列出标过的页，逐条对着那个 Worker 的会话看标得对不对（`pnpm coordinator:inspect <ID> --db ~/.vibench/data/vibench.sqlite` 的「验收页」下面也写着没核对上的项）：

  ```sh
  sqlite3 -readonly "file:$HOME/.vibench/data/vibench.sqlite?mode=ro" "select coordinator_id, 'A'||n||'-'||version, worker, json_extract(page_checks,'$.unmatched') from crd_artifacts where json_array_length(page_checks,'$.unmatched') > 0"
  ```

- 误报：Worker 其实看过那张图，或那段文字确实是产品显示的。误报多，就改成只提醒写的 Worker，不标在页上、不告诉 Coordinator。
- 顺带数提醒有没有用：`submit_artifact` 的返回里有「Not opened」「Not found」的有几次，之后同一回合补上的有几次。
- 结果写回[规划](plans/2026-12-21-worker-questions-and-artifact-loop/verification-evidence.md)「风险与待定」第 7 条。

## Task 和 Flag 的检查发到 live 满 7 天后 · 看叫醒 Coordinator 值不值

[方案](plans/2026-12-22-coordinator-self-check.md)（T250、T251，#135），API 不低于 184 才算发了，2026-12-23 10:32 随 `837976224`（API 185）发到 live。只读查 live 的 `crd_entries`，结果写回方案的「风险与待定」：

- `task_check`、`flag_check` 各有多少条，Router 收到后那一轮做了什么。什么都没做的超过一半就调提示词，再不行请用户调阈值。
- `mute_check` 静音了多久、写了什么原因。总取上限（Task 24 小时、Flag 7 天）或原因含糊，就是在拿静音图省事。
- 默认的工作时段（9:00-13:00、15:00-23:00）用户要不要改。

## 工作页操作影响手机推送上线三天后

- 按[验收标准 C](plans/2026-12-18-idle-reminder.md)只读统计上线后三天内 `crd_notices` 的 `question`、`reply`，分别按 `settled_as` 计数，算出 `seen` 的占比。和用户核对有没有实际没看到却没推的通知，再定 5 秒和两个 60 秒是否调整。

## 界面提速（2026-12-22 22:39 已发布（`5d3d9855f`，API 176、协议 49））· 随 #188 在真实手机和中转上量一次（要用户的 iPhone）

- 用户 2026-12-23 决定推迟，等有空再量，由 #188 跟。
- 来自[界面提速 plan](plans/2026-12-22-ui-speed.md)（#84、#85）。发布前没有真实手机的读数：记录面板是这一轮才加的。本机模拟的读数（2026-12-22，机器安静，中位）供对照：

  | 再次打开 | 改之前 | 改之后 |
  |---|---|---|
  | 首页，模拟手机 | 1891 毫秒 | 857 毫秒 |
  | 首页，模拟手机，经本机起的中转 | 2751 毫秒 | 1906 毫秒 |
  | 最大的 Coordinator，模拟手机 | 3537 毫秒 | 2059 毫秒 |
  | 最大的 Coordinator，模拟手机，经本机起的中转 | 3687 毫秒 | 2542 毫秒 |

- 按[「在手机或电脑上量」](docs/ui-bench.md)打开记录面板，在 iPhone 上各量三次：同一个 Wi-Fi 和蜂窝网络经中转，再次打开首页、打开最大的 Coordinator，再滑动和打字各一段，看「卡住 0.1 秒以上」。导出的 JSON 贴到 #188。
- 同时看主机那一侧：`apps/server` 的 `pnpm perf:log --since <起算时间>` 里「经隧道来的请求」，起算时间见下面「Server 提速」。经中转重开首页约 2.3 秒里，第一个请求到主机时已经过去 1.8 秒，还嫌慢就先查这一段。
- 顺便在 iPhone 上从通知打开一个 Question，答题层刚出现就点「收起」，应该一次就关上（T28）。
- 结果写回 plan 和 #188。#84、#85 量过再关。

## Server 提速（2026-12-22 22:39 已发布（`5d3d9855f`，API 176、协议 49））· 随 #188 重量效果

- 用户 2026-12-23 决定推迟，等有空再量，由 #188 跟。
- **起算时间**：用当时 live 那个版本的升级时间（最近一份升级快照的时间，`~/.vibench/bin/vibench status` 会写，是 UTC，`--since` 用本地时间），之后要满一天、中间没有再升级。日志只留一两天，满一天后半天内就量，或先另存，见 [server-cli.md](docs/server-cli.md)「看 Server 的日志」。
- 来自[plan](plans/2026-12-22-server-speed.md)的验收标准第 6 条（T4，#84）。在 `apps/server` 运行 `pnpm perf:log --since <起算时间>`，对照：

  | 指标 | 发布前（2026-12-17 至 22，124 小时） | 预计 |
  |---|---|---|
  | `GET /api/coordinators/:id` | p50 135 毫秒，p95 346 毫秒 | p50 ≤ 50，p95 ≤ 150 |
  | 0.4 秒以上的停顿（看「从请求的时间推断」，前后口径相同） | 每小时 13.3 次 | 每小时 1 次以内 |
  | Coordinator 工具调用（用 agent-speed-planning 的 `ingest.py`、`overview.py` 重量） | p95 0.7–1.2 秒 | p95 < 0.3 秒 |

- 有 4–6 秒的停顿就看 `main thread stalled` 那一行是谁：`cpuMs` 远小于 `ms` 是机器太忙（抢不到 CPU、等磁盘或换页），不是代码慢。另看一眼「经隧道来的请求」，手机打开首页的时间花在处理、压缩还是传输上。
- **换 Router 会话时的长停顿已修**（`c6307597f`，[plan](plans/2026-12-22-router-switch-stall.md)）：2026-12-23 10:32 随 `837976224` 上了 live，真实效果还没核对。用 `tmp/2026-12-22-startup-stall/correlate.py` 列出换会话的时刻，对照停顿记录：换会话时不应再有 1 秒以上的停顿（名字是 `tick coordinators`、当时的请求，或没有名字），再出现就查。停机打断 Router 时，简报可能在停机途中写，停顿记录里没有，要看 Server 停得慢不慢（修之前的 2026-12-22 23:09 那次约 12 秒）。
- 达不到预计就按停顿日志里的名字继续查。结果写回 plan 和 #188。

## 使用记录发布两周后复查

- 发布日期（发布人填写）____。发布后先在 live 各打开一次本机和托管页面，用 `live-browser open` 再打开一次，核对对应页面和正常操作的来源、次数及走查隔离。确认表中只有日期、模板、来源和次数。
- 两周后在 `apps/server` 运行 `pnpm usage:report --days 14`，排除 `agent_check`，分开看网页、命令行和会话。结合[删减规划](plans/2026-12-17-usage-pruning.md)判断 plan 批注、搁置、Workbench、herdr、颜色和分类是否保留或迁移。共用写接口不能区分具体选项，须向使用者核实。`import-issues` 直接写库，另问使用者是否还需要。
- 向用户提交使用表，结合 Issue 的启动、发消息和执行 plan 等操作，决定是否整体删除 Issue 执行会话（Q169，Deck K5）。低频的登录和设备管理不按次数决定。

## 设备库瘦身发布、旧事件处理完成后，下次 Dispatcher 重启时

在日志确认 `finished reducing stored images and cumulative diffs` 后，等下一次正常发布重启。对比重启前后的存储页面和 `du -h ~/.vibench/dispatcher/*@127.0.0.1_4630/sessions.sqlite`。空闲页超过四分之一且空间足够时应看到 `vacuumed device store`，文件变小。若跳过则查日志里的所需和剩余空间。核对迁移备份只剩最近一份，结果记到[设备会话库瘦身](plans/2026-12-16-artifact-versions-and-storage/device-store-slimming.md)「发布后的顺序」。

重启前的基线（`f8ce4a7d` 发布后，2026-12-17 09:31 改写完成）：主设备库 1.11 GB，空闲页 113603 / 270732，按此整理后约 0.64 GB；`bak-20261217T012011Z-…background_task_details` 是改写前的 1.10 GB，要到下一次设备库迁移才会被删。node、Orbit 的库只有 160 KB，不用看。

## 2026-12-16 22:20 后复核 Antigravity 延迟回答

检查 `tmp/2026-12-16-agy-plan-quota/long.log` 和 `out/long.jsonl`（同目录）。20:19 发出的提问在两小时后自动回答，核对 agy 是否复述 Cocoa、Apple、Banana、Mango，结果写进 [指南第 6、14 节](notes/2026-11-19-agy-integration-guide.md)。如果进程提前结束，先区分实验中断和请求过期。若确认请求会过期，按[三期规划](plans/2026-12-16-agy-integration/plan-question-quota.md)对超时回答先打断再发消息。

## 2026-12-17 发布后（`01598907`，API 131、协议 37）· 在 iPhone 上看两处

- 存储页（菜单「存储」）：设备切换点得到，总览条、分类行、「最近 7 天」的图和「占用最多」列表不横向溢出。12-18 起再看一次，图里应有第二天，下面写出每一类多了多少。
- Artifact 查看器：打开一个「共 N 版」的文件，版本菜单不超出屏幕；切到旧版有「看最新版」提示条；HTML 原型能滚动、能关闭。
  → 结果记到 `kb/plans/2026-12-16-artifact-versions-and-storage/`，不符的记进 `kb/known-issues.md`。

## T86 发布后（2026-12-17 合入 `d4591da9`）· Worker 会话分段加载

- 重新测量打开 Worker 会话的用时，直连和经中转各 8 次，和 [plan](plans/2026-12-17-worker-session-open.md) 里的基线比（验收标准 5）。
- 在 iPhone 上打开一个长的 Worker 会话：打开时停在底部；往上滚，更早的内容接上时不跳。
  → 结果记到同一份 plan，勾掉第四步；不符的记进 `kb/known-issues.md`。

## 2027-12 · 续签名证书（现在这张 2028-01-22 到期）

Developer ID Application 证书现在由 G2 中间证书签发，只签一年，以后每年续一次。旧的不能延长，只能新建（要用户在开发者网站上做）。

1. 同一个账号、同一种证书新建一张，装进钥匙串，导出只含它和私钥的 `.p12`，换掉本机的证书备份（位置见 `kb/confidential/local-operations.md`「签名证书」）。开发者网站上不要 Revoke 旧证书。
2. 按[「仓库设置和证书」](docs/deployment.md)把新证书写进公开仓库的环境 `signing`，改本机运维清单里的指纹和到期日。
3. 删掉这一条，记下一年的。

## 2027-02-07 起 · 看第一次到期清理

live 最早结束的 Coordinator 是 2026-12-09，默认保留 60 天。查 `~/.vibench/logs/server.log` 的 `cleared expired Artifacts`（个数和字节），在页面上确认已清理的 Artifact 编号、记录还在。要改保留天数得在到期前改（[部署文档](docs/deployment.md)「入口与配置」），清掉的内容只能从备份库取回。

## 2026-12-14 已知问题处理顺序的剩余项（结果见 会话记录（私有归档 2026-12-14-known-issues.md））

1. **发布后在 iPhone 上验推送（KI-149 已关，`e7eb9cb2`、`f141354d`、`57a0808c`，API 111）**。需要先发布（会结束会话，先问用户）。清单：
   1. 新建 Coordinator，让 Router 在同一次提问中问两题，答完后再给一条非空确认回复。主屏幕的 Vibench App 已开通知。收到「〈标题〉 · 2 个问题等你回答」，正文是第一题；先别点开或清除。同一回合里 Router 提了问题，不再发「Router 回复了你」（用户 2026-12-14 决定，`e050eb61`），所以只应有这一条。
   2. 从提问起约 10 分钟再看通知中心：同一条通知被替换，不叠成两条，正文多一行「已经等了 N 分钟」。之后默认从提问算约第 30、70 分钟再提醒。
   3. 点开这组问题的提醒：进到工作页，底部答题层已打开，首次进入停在第一道待答题（有草稿时可恢复到上次的题目或核对页）。通知点开即关闭，所以替换要在第 2 步先看。
   4. 提交两题答案后，点新来的「Router 回复了你」：工作页滚到那条回复；这一组不再提醒。
   5. 在工作页点左上角返回（「回待办首页」）：到 `/coordinators`，是所有 Coordinator 的「等你处理」和列表，不回项目的 Deck（那是桌面行为，Deck 第 22 条只管桌面）。
   6. （可选）让 Router 开一个挡住进展的 Flag：收到「F1 挡住了进展」，点开工作页底部出现这个 Flag 的卡片（标题、影响、已阻塞多久、「看现场」或「查看 Worker」）。
   → 结果写进 `kb/plans/coordinator/http-and-push.md` 验收标准 10 旁；不符的记进 `kb/known-issues.md`。
2. **待用户定的几件事**：① KI-129（盲区已写进文档，设备页列出遗留进程那一档以后再看，见 [实测笔记](notes/2026-12-14-agent-stop-processes.md)）、KI-173、174、176 待安排。
3. **KI-96 剩下的一半**：下一次计划内的停机里把备份放回线上并重启。deploy 仓库 `kb/docs/vibench.md`「备份与恢复」已补好取回命令和放回步骤（`71dc161`，放回步骤整段没演练过），演练时按它走并校正。

## 释放后的提问发布之后（API 112、协议 30，[plan](plans/2026-12-14-released-questions/index.md)）

发布会结束会话，先问用户。Server、Dispatcher、Web 一起发，`API_VERSION` 对不上时 Web 停用。

- 在 iPhone 主屏幕 App 上看基本项：提问卡片上的「取消」点得到、输入框上方的提示不折行不溢出。复杂流程已在桌面 Chrome 窄屏走过。
  → 结果记进当次发布的会话记录；不符的记进 `kb/known-issues.md`。
- 在 live 上有一个释放后的提问时，补答和取消各走一次，确认和 stack 里表现一致（Dispatcher 重启后自动发的 `Continue.`、额度重置后的继续这两条只有单测，没有实机走过）。

## Deck 在 live 稳定几天后（2026-12-14 发布，`367e426c`，API 110）

- 按 `apps/server/AGENTS.md` 的迁移约定复查一期回填测试、合成旧库和 golden（`apps/server/test/fixtures/decoupling/`、`issue-display-parity`、Web 标签对照）。确认没有旧库升级回归后决定保留范围，结果记入 [Deck 发布记录](plans/2026-12-09-deck/index.md#发布记录)。

## 用户方便时 · 在 live 上用一次 Coordinator 读写 Issue（2026-12-13 发布，第 1、2 期 `2998870a`、第 3 期 `870f06e7`，API 106）

- 在 live 的「Issue 123 开发计划」（`crd_01M9MP7A60DRCG1YB21AEJAY1T`）或新开一个 Coordinator 里对 Router 说「在 #123 上工作」。**已开着的旧 Router 和 Worker 没有项目背景，要换会话（或新开）才有**。看它不问项目路径、读到 #123 的评论和材料，Thread 上出现「读了 #123」的卡片。发布时只验了隔离环境和 live 页面能打开，没在 live 上跑过真实会话。
- 看一次 Router 的体验：对它说「把某件事记成一个新 Issue」时，它先问了一句「只记原话还是展开」才建（隔离走查里的现象）。嫌多余的话，在 `create_issue` 的说明里写「描述按用户的话自己写，不为此提问」。
  → 结果记到 `kb/plans/coordinator/issue-access.md`，有缺陷登记 `kb/known-issues.md`。

## live 稳定几天之后 · 决定 `apps/server/test/coordinator-entry-upgrade.test.ts` 留不留

- live 迁移（`E:n`，85 → 87）已完成。这条测试直接读迁移 SQL，迁移文件按惯例删回填测试时要一起决定它留不留（第 1 期审阅 R4：direct-leak 在迁移后数据上的完整场景只在临时副本跑过）。
  → 记到同一 plan。

## 用户方便时 · 在 live 上看一眼兜底提醒和附件（2026-12-11 发布 `124bc7f4`，API 102）

- 进一个 Worker 会话带一张图和一个文件说话，看它读得出来；直接谈完不交回，30 分钟后 Thread 应出现一条记录、Router 有反应。发布时只做了探活。
- 顺带看 KI-151 的情形（Server 在 Router 启动瞬间重启）现在是否自己换会话重试：代码和包测试覆盖了，没有实机复现过。

## 走查修复发布之后 · 在 iPhone 上走基本项（[走查修复 plan](plans/2026-12-14-coordinator-walkthrough-fixes/index.md)）

- 2026-12-12 那份 iPhone 清单已在 2026-12-14 走完（结果见 会话记录（私有归档 2026-12-14-known-issues.md））。按用户同一天定的规则，以后真机只测基本可用和手机特有的细节，复杂流程用电脑 Chrome 的手机宽度测。
- 修复已在 2026-12-15 发布（`47fe62c7`、第 3 期 `128a24f6`，API 113，记录见 发布会话记录（私有归档 2026-12-15-walkthrough-fixes-release.md））。现在在主屏幕 App 上走 plan「验收标准」里的四条基本项（输入和选图、Worker 现场的边缘和 X、左缘右滑一次退一层、全屏材料和切后台）。
  → 结果记进当次发布的会话记录；不符的记进 `kb/known-issues.md`。

## 用户方便时 · 托管直连剩下的实机几项（2026-12-12 发布 `0ab0fdd2`，API 103，Atlas 已开启直连）

- **手机第一次打开时的退回（D10，spec 验收标准 11）**：2026-12-12 已在手机上验过验收标准 7（已选直连、关掉 Tailscale：整页「直连连不上」，点「改用中转」后恢复，现在是中转）。D10 要测的是另一种：一台还没做过选择的设备。做法：手机上断开这台主机、重新配对（验收标准 9），**Tailscale 关着**，再打开 PWA。应安静地走中转，连接行写「经中转」，没有弹任何东西，打开速度没有可感的变慢。
- **Atlas 上的 Chrome**：第一次登录应弹一次「本地网络」权限框，允许后是「直连」；另开个人资料点拒绝，手动切到直连应看到「直连连不上」（验收标准 6）。**Safari**：登录后连接行变「直连」，不弹东西（验收标准 5）。
- **手机上「这次打开以来重连了 1 次」**（2026-12-12 直连验收标准检查时看到，原因没查清）：看是不是手机锁屏或切后台造成；Server 目前不记录直连通道的建立和关闭，需要时先补日志。
  → 结果记到 `kb/plans/2026-12-04-hosted-direct-connect/direct-connection.md`「验收标准」，有缺陷就登记 `kb/known-issues.md`。

## runtime-layering 第 1–4 期已发到 live（2026-12-07，`1a28e77c`，0.33.1，API 91、协议 25）· 剩下的要用户定或动手

- **手机实测与精确推送的结论**（第 2 期验收标准 6、7）。本轮最后做 11b 时核对，按 `私有归档·2026-12-07-rl-p2-verify.md`「手机操作步骤」用 iPhone 横屏验证。
  → 数字和结论填进 `kb/plans/2026-12-07-runtime-layering/stream-subscriptions.md`「量出来的数」；定了才排 Coordinator 的通知和手机布局。
- **下次真要用 node 时：第 4 期验收标准 9 的剩余两项**（用户 2026-12-07 定现在不专门验）：用安装脚本新装一台子设备、子设备经 SSH 从主设备取一次代码。第三项「子设备从协议更旧的版本自升级」已在 2026-12-11 发第 6 期时验过（28 → 29）。
- **两处小修**（走查发现，不急）：断线自动重连后多读一次已经不看的会话；流量记录导出里 `projectId` 显示成 `:key`（`私有归档·2026-12-07-rl-p2-verify.md`「其他发现」2、3）。

## 第 6 期发到 live 之后（2026-12-11 发布，`219ec913`，API 94、协议 29）

- **用户动手：node 上登录一次 Claude**。登录之前这台子设备跑不了 Claude 会话（发布前就是这样，和第 6 期无关）。
- **复核提到旧会话模块的已知问题**：第 6 期删掉了 Server 的旧会话模块，`kb/known-issues.md` 里按旧代码写的条目（至少 KI-12.2、12.3、19、38、47、132、140）要逐条看现在还成不成立，不成立的删，成立的把位置改对。
- **看一眼 live**：升级前的 Issue 会话是「只能查看」，在原 Issue 里新建会话能接着做。
- 稳定之后删本地分支 `hotfix/queue-pump`（它的两处修复已在 master）。

## 第 6 期发到 live、稳定运行满 30 天之后 · 手工清理旧的事件日志

- **在哪**：每台设备的 `<state_dir>/sessions/` 目录里的 `*.jsonl`（还有压缩留下的 `*.jsonl.tmp`，开发版留下的 `.legacy-since`）。live 主设备是 `~/.vibench/dispatcher/dsp_<主机名>@127.0.0.1_4630/sessions/`，dev 是 `~/.vibench.dev/dispatcher/…/sessions/`，node 在它自己的 `~/.vibench/dispatcher/…/sessions/`（`ssh node.ts`）。**同一个 `<state_dir>` 下的 `sessions.sqlite*` 是设备库，不是它们，不能删。**
- **什么时候能删**：这台设备升到第 6 期（协议 29）之后连上过 Server，且确定不再回滚到第 6 期之前的版本。新版 Dispatcher 不读、不发也不删它们；只有回滚后的旧版会读、补发其中没被确认的事件，离线很久的设备上那可能是这些事件的唯一一份（审阅 rl-p6-rev9 B4，决定 32）。
- **怎么删**：先问用户；想留就先打包一份（里面是原生事件，按密钥同等对待，0600），再删这几类文件，不用通配符删整个目录。
  → 删完把这一条去掉；`kb/docs/dispatcher-internals.md`「旧的事件日志」那句「以后手工做」改成已清理。

## 下一次有 Claude API 测试凭证时

- 有专用额度已耗尽的 Key 时，在隔离 `pnpm stack` 里测试连接和发起 API 会话。连接测试应报告余额不足，会话应写入余额标记。同一 Key 的额度恢复后，验证成功回合清除标记。有专用有效 Key 时，补实测 API 重试沿用 Provider，以及 Coordinator 的 Router 和 Worker 混用订阅与 API 时各走自己的认证来源。
  → 结果记到[一期走查结果](plans/2026-11-27-claude-api-key/providers-and-api-key.md#走查结果2026-12-05)。

## 用户方便时 · 会话 Goal 与 Issue 材料树、Workbench Tab 重新分组、Issue 头部改成一行、验证习惯提示词都已在 live 和托管 Web（2026-11-24 发布 `68d505bc`，API 76，CLI 0.31.0；中转没变）

- dev 组下次启动时若会话编辑器的撤销表现像没打 `@codemirror/commands` 补丁，删 `apps/web/node_modules/.vite` 再启动。
- **发布后在 live 看一眼**（`pnpm stack` 走查已过）：一个有多版 plan、同名产物分属两批的 Issue 上新建会话，会话说明的材料树列出各版 plan 和产物的 `vN`，`vibench artifact --version N -- <name>` 能读到旧版；一条长 Goal 的会话在手机列表里是一行带省略号；重试一条旧会话，会话说明仍是原来的快照；在手机上用拼音在 Goal 标签里组一次字。
  → 结果记到[计划](plans/2026-11-21-session-goals-and-issue-materials.md)「实施步骤和验证」，不符的记进 `kb/known-issues.md`
- **Tab 重新分组发布后在 live 看一眼**（只在 Storybook 里截过图，暂留牌子由逐帧的单元测试守着）：在桌面 Workbench 的「轮到你」里搁置一个 Issue，卡片原地显示「已搁置」，切到「已结束」再切回来，牌子不再出现，「暂缓」里能看到这个 Issue；首页读数「工作中」的数字等于「工作中」块的个数；`vibench overview` 的标签是 `[轮到你 · …]`、`[工作中]`、`[暂缓 · 已搁置 …]`。
- **Issue 头部发布后在 iPhone 上看一眼**（只在 Chromium 的 Storybook 和浏览器测试里看过）：手机 Issue 页的顶栏是一行「‹ 项目 / #编号 标题」；往下滑头部不变高；点区块导航出目录弹层，点一项滚到那一块、弹层关上；点 ⓘ 出底部抽屉，在里面改一次工作流状态；从会话页后退回到 Issue，滚动位置和导航写的那一块都恢复。有问题记进 `kb/known-issues.md`。
  → 结果记到[计划](plans/2026-11-24-workbench-tab-regroup.md)「测试与验证」，不符的记进 `kb/known-issues.md`

## 「只删一版 plan、删一批产物」发布到 live 之后（2026-11-24 在 master `370037d8`，API 77，CLI 0.32.0，还没发布）

- **提醒用户删 桌面 App 项目 #4 的 V2**：用户定了不直接改库，等发布后自己在页面上删。打开 桌面 App 项目 #4「notch 优化」plan 的 V2（等审阅、交它的会话已删），「删除 plan」→「删除这一版（V2）」。应该落到 V1（已执行），动态有「删除了 plan 的 V2」，V1 的执行会话不变。
- **看一眼 `pnpm stack` 没走过的两个入口**：桌面 Workbench 的审阅页删一版；「全部产物」弹窗里删一批（要有超过 3 批产物的 Issue 才会出这个弹窗）。
- **删迁移 `20261124140140_item_last_version` 的回填测试**（`apps/server/test/migration.test.ts`），按 `apps/server/AGENTS.md`「迁移」：迁移在 live 执行过之后就删。
  → 结果记到[计划](plans/2026-11-24-delete-plan-version-and-artifact-batch.md)「测试与验证」，不符的记进 `kb/known-issues.md`

## 开源发布前 · 时间由用户定（协议 2026-11-16 定为 AGPL，调研在 `~/Documents/2026-11-16-vibench-开源协议调研.md`）

- **核实 Claude Agent SDK 的现行条款**：文档里是否仍有「未经批准，第三方产品不得提供 claude.ai 登录或订阅额度」一类的话，Vibench 驱动用户自己登录的 claude 算不算；公开、收费之前看清楚，必要时问 Anthropic。同时看条款是否允许把 SDK 打进我们分发的 Dispatcher 二进制（打进去的只有 SDK 的 JS 客户端，claude 用的是用户自己装的）；不允许就改成安装时从 npm 下载固定版本、校验后动态加载，不改成自己实现 claude 的控制协议（2026-11-16 和用户讨论过）。
- **THIRD_PARTY_NOTICES**：依赖的协议声明随 Dispatcher、CLI 二进制和托管 Web 一起分发（OFL 字体全文、CC-BY-4.0 署名、MIT 版权行），要一个生成脚本接进构建。
- **README**：仓库还没有，写之前读 `~/.claude/docs/GITHUB_README.md`；协议一节写「AGPLv3 + 商业授权」，链 `.github/COMMERCIAL.md`。
- **托管 Web 和中转的服务条款、隐私政策**：中转看得到 IP 和连接时间。
- **公开前再查一次**：泄漏扫描覆盖全部提交历史（`gitleaks`/`trufflehog` 带 `--all`）；`AGENTS.md` 和 `kb/` 里的机器名、Tailscale 主机名、VPS 名、部署路径确认可以公开。
- **用户自己办**：商标注册（第 9、42 类，要用真名或公司名，注册后把 `.github/TRADEMARK.md` 的持有人改成注册人；版权人仍是笔名 Reorx，用 GitHub 账号证明身份，2026-11-16 定）；需要的话请律师看一遍 `LICENSE` 的例外条款和 `.github/CLA.md`；CLA 要更强的留痕可以换 CLA Assistant。

## 回合回报已上线（2026-11-20）· 用 iPhone Safari 试一次刻度条

- 打开一条步骤较多的会话，展开步骤。直接划过刻度可以正常滚动，按住约 300ms 再拖动可以切换选中的刻度，松手定位并高亮对应步骤。普通点按也可以定位。iPhone 17 模拟器 Safari 已通过，物理 iPhone 还需确认。
  → 记到[回合回报计划](plans/2026-11-20-turn-reports/turn-report-display.md)「测试与验证」。

## 会话提示词编辑器已上线（2026-11-20）· 在手机上用拼音试一次（Issue #100）

- 从 `app.vibench.dev` 打开一个有 worktree 的 Issue，点 Merge：在变量标签前后用拼音打几个字（组字的过程中和选词之后）、长按选一段跨过标签的文字再删、在标签后面退格。看字落在标签外面、标签不变或整个删掉，拼音的候选没有被打断。模拟器里 XCUITest 绕过了输入法，没验到组字（`tmp/2026-11-19-prompt-template-editor/ios-uitest/`）。
  → 不对的记进 `kb/known-issues.md`，退路见[计划](plans/2026-11-19-prompt-template-editor/index.md)「风险与待定」的第一条（改成只读的 mark，先问用户）

## 用户方便时，或下一次改 API、协议的发布时 · Orbit、node 升到当前版本（2026-11-19 live 是 `aa2f87ce`，0.25.0）

- Orbit、node 停在 0.24.0-local.202611190223（API 62，能连）：缺三期的会话说明精简和按模式输出的 skill。照 `tmp/2026-11-18-cli-client-skill/tasks/cli-p1-hosts.md` 的做法升级，Orbit 经 ssh 时按 `kb/docs/multi-device.md`「现有的机器」防睡眠。会结束它们上的会话，先问用户。
  → 结果记到[命令行客户端计划](plans/2026-11-18-cli-client-skill/index.md)「实施步骤」

## 用户方便时 · 术语改名发布后在手机上看一眼（2026-11-18 四处都已到 `648fcb44`，API 58）

- 从 `app.vibench.dev` 用通行密钥分别连 Atlas 和 Orbit，各打开一个 Issue；In Review 的卡片上是「验证」和「确认通过」。Orbit 升级后还没有人从托管 Web 连过它。
  → 结果记到[术语改名计划](plans/acceptance-rename-to-verification.md)「发布情况」

## Goal 发布到 live 之后，下次真要返工时 · 核对待你处理的「返工」（用户 2026-11-19 定不专门造活来测）

- **live 上走一次**：找一个「待你确认」的 Issue，点「返工」：Goal 默认是「按本次验证结果返工」，直接「开始返工」；第一条消息以 `Goal: 按本次验证结果返工` 结尾，没有 `Problems:`；Agent 开头应先跑 `vibench submission verification` 和 `vibench session <n>` 再动手；第一回合后 Reporter 依据 Goal 写 Title。再在手机上点一次，把 Goal 改成一句要改什么，看那句原样在 `Goal: ` 后面，会话标题在 Reporter 写之前显示这句 Goal。
  → 不符的记进 `kb/known-issues.md`；规则见 `kb/docs/web/workbench.md`「返工」

## 用户方便时 · 「plan 里的产物」上线后看一眼（两期 2026-11-18 起已在 live）

- live 的 #68 Plan V1 里「设计稿」那条显示成标签、点开是 `d-cards-and-list.html`，那一段后面嵌着预览，能缩放、拖动；iPhone 托管 Web 上长按标签中间的文字能起选加批注、轻点打开查看器、预览是缩略图点一下全屏、单指滑过预览 plan 照常滚、关掉查看器后回到原位。
  → 结果勾进 `kb/plans/2026-11-14-plan-artifact-links/index.md`「验收标准」和 `artifact-links.md` 的 iPhone 那条；不符的记进 `kb/known-issues.md`。

## 用户方便时 · 模型选择改版已发到 live（2026-11-17 00:08，`78f2b41e`，API 53）

- **复验 live 上报的两个问题**：打开新建 Issue，「模型配置」默认选中的（上次新建 Issue 用的）在第 1 位；点外层别的卡片，外层的卡片和位置都不变；换一个模型新建 Issue 后再打开表单，原来那个在第 2 位。
- **补看两个弹层**：dev 库里没有能打开的 Issue，验证没看到。打开一个有 plan 的 Issue 的「执行 plan」和一个 worktree Issue 的合并弹层，选择组件是一行卡片加全部清单，选的值启动后在会话配置里一致。
  → 结果记到 `kb/plans/2026-11-12-model-picker-redesign/index.md`「实施步骤」第 9 步；不符的记进 `kb/known-issues.md`。

## 现在可以做 · 删 preset 迁移的回填测试

- live 已执行 `20261116091032_agent_preset_usage` 和 `20261116153202_issue_choice_preset_usage`，删掉 `apps/server/test/migration.test.ts` 里这两条迁移的回填用例，迁移本身留着。

## 空闲释放上 live 几天之后（2026-11-15 20:00 随 6a5dbed2 上线）

- **看释放后恢复花了多少 token**：默认 60 分钟是按提示词缓存最长保留 1 小时推的，没有实测。挑几条被释放后又恢复的会话，用 `pnpm session:inspect` 看恢复那一回合的用量，和没被释放时的回合比，决定时限要不要调。2026-11-19 的 live 样本 `ses_01M7N4R4YQ4WCVZDM059ZNRB74` 带 `/compact` 恢复时读了约 21 万未命中缓存的输入 tokens。
- **看有没有会话该释放没释放**：在 Atlas 上 `ps -axo pid,etime,command | grep -- '--permission-prompt-tool stdio'`，存活超过 2 小时的对照它的会话是不是在工作。
  → 都记到 `kb/plans/2026-11-15-idle-reclaim-and-process-monitor/idle-reclaim.md`「风险与待定」。

## 进程监控上 live 之后（2026-11-15 20:00 上线，发布当天的核对已做，见 `私有归档·2026-11-15-ri-release2.md`「4. 发布后核对」）

- **一周后**：7 天的曲线上空闲释放之后会话进程数有没有回落（总 plan 验收标准 3）；`device_samples` 只留 7 天，一台设备约 1 万行。
- **所有设备都带登记启动过之后的下一个 Dispatcher 版本**：删 `apps/dispatcher/src/orphans.ts` 的 `reapLegacy` 和 `isOrphanedAgent`。
  → 都记到 `kb/plans/2026-11-15-idle-reclaim-and-process-monitor/process-monitor.md`「验收结果」。

## 用户方便时 · Agent 用 `&` 起的后台命令看不到也收不到（KI-129）

- 二期验证查到：claude 的 Bash 工具每条命令单开进程组，`&` 起的后台命令在 shell 退出后和 Agent 脱了关系，设备页不显示，会话结束、空闲释放、Dispatcher 重启都收不到。2026-11-15 在 Atlas 上清掉的 7 个遗留进程都是被 1 号进程收养的后台进程，很可能是这一类（没法确认各是哪条会话起的）。要不要做第三期由用户定；量过的一条路是给每条会话的 Agent 一个标记环境变量、按它认后代：node 这类进程认得出，系统自带的命令（`sleep`、`/bin/zsh` 的循环）环境读不出、认不出。

## 用户方便时 · node 和 Atlas 上 P3b 留下的事（2026-11-14）

- 子设备页显示 blocked，claude 没登录、没装 codex、Git 姓名和邮箱没设，由用户在对应子设备上补（agent 不在该设备上装卸工具）。补好后继续 P3b spec 步骤 13 的主设备远程登录、SSH 地址和授权访问（P38）。
- 切换时 `install.sh` 往 Atlas 的 `~/.zprofile` 加了 `# Vibench` 和 `export PATH="$HOME/.vibench/bin:$PATH"`；它链接到 dotfiles 仓库的 `zprofile.arm64`，会出现在下次的 diff 里，留不留你定。

## 用户方便时 · P2 搬迁留下的两件小事（2026-11-14）

- 主仓库里还有 2026-09-29 迁移前的旧 `.live/`，里面有一份过期的 `live.env`。要不要删你定（现役数据 P2 起就在 `~/.vibench`；`pnpm live` 已在 P3b 删除）。
- 备份盘 上旧的 `Archive/demo/Code/vibench-live/.live/…` 归档树和新的 `Archive/demo/.vibench/…` 并存（P33）。P3b 之后要不要并进新树你定。

## 用户方便时 · Orbit 上 P3a 验证留下的东西（2026-11-14）

- Orbit 跑安装版 0.18.0-local.202611140241（master 2bb4adff 打的包），账号 `accept`，接电源时不睡眠（`pmset -c sleep 0`），没开自动登录。延后项已在 2026-11-14 补测通过（`tmp/2026-11-13-release-install/ri-p3-accept2.md`）。
- 留着的测试数据，要不要删你定：三个测试目录（`~/Documents`、`~/Desktop`、iCloud 云盘下的 `vb-accept-p`）、三个 `accept-*` 项目和它们的 Issue（都已取消）、Orbit Safari 里的登录和推送订阅。
- P3b 测「新设备配对」时注意：同一个 Apple ID 下 iPhone 注册的通行密钥会经 iCloud 钥匙串同步到别的 Mac 的 Safari，配对页会说已有密钥、只能直接登录，配对链接不会被用掉。要测真正的新设备，用没同步这把钥匙的浏览器。

## 已部署到 live · 待你处理显示引起它的回报（API 38）

- 打开 live 的 #68：待你处理里是它最新一次回报交的那一批（2026-11-12 重新回报后是 `rpt_01M77A61EMQ4FSS61S989G1APG` 交的 Plan V1，见 pp-p1-live（私有归档 2026-11-12-pp-p1-live.md）），点开能看；再看 #60 的验证结论卡片有第 N 次、证据。没对上就查 live 库里这两个 Issue 的 `attentionReportId` 和 `session_reports`。
  → 结果补到 [plan](plans/2026-11-12-pending-shows-its-report.md)「实施记录」。

## 已部署到 live（2026-11-12 `5efee69d`）· 后台任务超时（协议 16、API 39）

- live 已升到协议 16（发布总结（私有归档 2026-11-12-deploy-all.md））。
- 等一次真实的超时或孤儿：手机收到「后台任务超时被停止」的系统通知，正文是被停的任务（验证只测了推送正文，没在真机上收过）；孤儿被停后，Reporter 的结论仍然是那一回合真正做的事。
  → 结果记到 session 总结（私有归档 2026-11-12-background-task-timeout.md）「遗留问题」，没问题就删掉这一条。

## 2026-11-12～13 这几批（`kifix2`、KI-93、权限请求自动允许、worktree 丢失的故障状态）部署 live 后 · 协议 17、API 44、CLI 0.15.0

- 主仓库的 CLI 已编译成 0.15.0（2026-11-13，dev 的 `/cli/download` 发的就是它；遇到读不懂的参数先试一次升级，KI-100）；live 随部署编译。部署要先问用户：API 39 → 44，托管 Web 要一起发布；协议 16 → 17，Orbit 要另外升级 Dispatcher 到 v17（`kb/docs/multi-device.md`），不升就连不上。
- 部署后在 live 的一条会话里发一次 `/clear`，再聊一轮，之后任意一次 Dispatcher 重启或恢复后确认它接的是清空后的对话，时间线上有「上下文已清空」（KI-93，验证只在 `pnpm stack` 里走过）。
  → 结果记到 ki93-fix 总结（私有归档 2026-11-13-ki93-fix.md）「未验证」，没问题就删掉这一条。
- 部署后 plan mode 的会话要写别的文件时不再要点「允许」，时间线上是「已自动允许」（KI-101）。碰到一次就算验过。
  → 结果记到 perm-auto 总结（私有归档 2026-11-13-perm-auto.md）「未验证」，没问题就删掉这一条。
- 部署后等一次真实的 Dispatcher 重启后自动恢复被拒绝（没登录、worktree 目录丢失等）：手机收到「自动恢复失败：…」的推送，Issue 在待你处理里写着原因，点「恢复」后消掉。验证只在 `pnpm stack` 里走过，没在真机上收过推送。
  → 结果记到 kifix2-resume 总结（私有归档 2026-11-12-kifix2-resume.md）「未验证」，没问题就删掉这一条。

## 2026-11-14 · 测试精简之后，每条会话花在测试上的时间

- **对比改动前后**：用 `tmp/2026-11-11-test-slimming/` 的 `session-timeline.ts`、`codex-sessions.ts acc`，和 `tmp/2026-10-28-test-run-cost/` 的两个扫描脚本，扫 11-12 起的做事会话和验证会话。做事会话收尾的测试应在几分钟内（之前 37–48 分钟），普通验证不再跑 `test:all`、不再整套重跑。没改善就看是哪份文档或哪个 brief 把范围撑大了。
  → 结果补到 [测试耗时分析](notes/2026-11-11-test-time-analysis.md) 末尾。

## 2026-11-17 · 抽查 live 上 Reporter 的回报（上线一周）

- 看一周来 Reporter 的回报：开发、验证两项有没有判错（尤其纯聊天、纯文件交付、有工具但不是开发的回合），自动重跑出现了几次、重跑后还失败的原因，交的证据和产物多不多。
- 「按有效验证判定自我验证」（`c294bfd8`、展示 `b72072cf`，API 37，已部署到 live）另看三点，会话卡片上的回报一行就能看出判定：
  - 改了界面、在页面上看过并留了截图的做事回合判成做了验证、不再开验证会话（#59 那种）；只跑了测试的判成没做。
  - **第一个没改界面、留了测试或接口日志的做事回合**：应判做了验证、把日志交成证据。这条规则在 live 和 dev 里都找不到真实回合，重放没验证过（`tmp/2026-11-12-reporter-replay/summary.md`）。
  - 自动开的验证会话的报告有没有写明沿用了做事会话的哪些证据，沿用的证据是否和最终代码对得上。
  → 结果写回 [Reporter plan](plans/2026-11-07-reporter/index.md)「跨期的风险」和 [本次 plan](plans/2026-11-12-reporter-acceptance-and-report-display.md)「风险与待定」；判错多就收紧提示词或换模型。

## 用户方便时 · iPhone 上点一次顶栏的 ＋（Issue #59 速记面板，已部署到 live）

- Chromium 里核对过：手机宽度点 ＋ 升起速记面板、焦点在标题框、存为草稿后原地显示结果、没存就关再点接着写、「完整表单」带着内容过去；桌面 ＋ 打开钉住窗口、光标在标题里。没在 iPhone 上试过的两点：面板打开时键盘会不会直接弹出（标题框用 `autoFocus`，面板的代码预先取好，打开在同一次点按里），面板是否贴着键盘上沿。
- 在 live 上，或 dev 经 tailnet 用 iPhone Safari 打开一个会话页，点顶栏的 ＋ 看这两点。键盘不弹就改成在点按的处理函数里同步聚焦标题框。
  → 结果写到 [workbench.md](docs/web/workbench.md)「从顶栏新建」。

## 用户方便时 · Web 的几处小修和疑似死代码

- 文档清理时发现、没顺手改的（相邻文档清理总结（私有归档 2026-11-04-neighbor-docs-cleanup.md）「顺带发现」有全部）：
  - 提示词页的变量说明：有的提示词写额外验收要求「原样代入」，没填时实际代入的是 `None.`（`apps/server/src/domain/prompts.ts`）。
  - 疑似死代码：`lib/plan-review.ts` 的 `handoverNote` 只有测试在用；`WorktreeCard` 不传 `bare` 的样子没有页面在用。
  - 动态里「改了 Issue」不记设备的修改，是不是本意没查。
  → 修了的在提交说明里写明；`edited` 不记设备若是本意，写进 `kb/docs/server-api.md` 的动态表。

## 用户方便时 · 顶栏两种宽度都试过，定默认值（桌面宽屏页面，`22b84419` 起，已部署到 live）

- 默认是铺满窗口（Home 在每页左上角 x=8）。要试「跟正文」：用 envops 在 `apps/web/.env`（live 是 live 工作区里的那份）写 `VIBENCH_TOP_BAR=column`，dev 重启 `web`，live 要重新部署才生效。两种在 1440/1920 下量出的 Home 位置见 验证报告（私有归档 2026-11-11-wdp-accept.md）。
- 定了之后：留下的那种成为唯一行为，删掉 `VIBENCH_TOP_BAR`、`lib/top-bar.ts` 里另一条路径和对应测试、`.env.example` 与 `apps/web/AGENTS.md` 的说明，`.env` 里写过的那行一起删。
  → 结果记到 [桌面宽屏页面 plan](plans/2026-11-11-wide-desktop-pages/index.md)「风险与待定」末尾。
- 看完 dev 的 Issue 列表后，删掉验证建的 4 条 Issue：dev 库 vibench 项目 #21–#24（标题以 `[wdp-accept]` 开头，两条草稿、两条 To Do，都没启动）。

## 用户方便时 · Safari 打开 `vibench-live.localhost`（浏览器入口 plan 步骤 4 剩下的）

- Chrome 的部分 2026-11-04 全部通过（发布记录（私有归档 2026-11-04-live-deploy-api8.md））。剩 Safari：打开 `https://vibench-live.localhost`，没有证书警告，密码登录成功；解析不了先运行 `portless hosts sync`。Safari 直连 `http://127.0.0.1:4638` 登录不上是预期的。iPhone 那条随上线计划第 4 节的 iPhone 验收。
  → 结果记到同一份发布记录，勾 [浏览器入口 plan](plans/2026-11-04-live-web-entry.md) 步骤 4。

## 用户方便时 · 验收 22 后半剩下的托管页面

- 2026-11-04 API 8→10 的部署验了本机入口：原标签页提示刷新，点「刷新」后恢复（发布记录（私有归档 2026-11-04-live-deploy-api10.md）「验收 22 后半」）。剩下托管页面：要在已配对、已登录的浏览器里（手机或你自己的 Chrome），在下一次改 `API_VERSION` 的部署前开着 `app.vibench.dev`，托管 Web 发布后在原页面点「刷新」，看是否恢复。
  → 结果记到那次部署的总结，并勾 [上线计划](plans/2026-11-03-hosted-relay-rollout.md) 的验收 22。

## 用户方便时 · live 上核对 Issue 序号（2026-11-06 15:52 已部署）

- 迁移、Dispatcher 和 CLI 0.8.0 已随部署换上（发布记录（私有归档 2026-11-06-live-deploy-api15.md））。在 live 上看：
  - 项目页、看板、Workbench 的 Issue 标题前都有 `#N`，每个项目从 #1 连续。
  - 部署前已开始的 Issue，worktree 还在原来的 `…/vibench/vibench-iss_…`，继续工作不受影响。
  - 新启动一个用 worktree 的 Issue：分支 `vibench/N`，目录 `.live/worktrees/<仓库目录名>/N`。dev 和 live 共用 `/Users/alice/Code/vibench`，仓库里已有同号分支时会是 `vibench/N-2`，这是预期的。
  - 让一条会话运行 `vibench issues`、`vibench issue <另一个序号>`，能读到同项目的其他 Issue。
  → 结果记到发布记录（私有归档 2026-11-06-live-deploy-api15.md）；不符合的登记到 `kb/known-issues.md`。

## herdr 两期已部署到 live（2026-11-06，`db5ad2ab`）· 用户用手机验收

- 用户在 iPhone 主屏幕 App（`app.vibench.dev`）上看：一期标准 5（进入"在等你"推一次、不重复）、6（点通知落到对应 Agent）、7（托管 Web 完整走一遍）；二期标准 3（输入法中文、多行整段提交）、5（双指放大和拖动；滑动看历史改按下一条验收）、13（经中转从按键到画面的延迟，本机入口是约 60 ms），以及点终端不弹软键盘。
  → 记到 [二期 spec](plans/2026-11-06-herdr-remote/herdr-terminal.md)「实施步骤」最后一条，勾掉两份 spec 的最后一条。

## herdr 终端翻页、固定深色（`8a7861d0` 起，已部署到 live）· 用户用手机验收

- 用户在 iPhone 主屏幕 App（`app.vibench.dev`）上按[翻页 plan](plans/2026-11-07-herdr-terminal-swipe-paging.md)「验收标准」的手机部分走一遍：滑一下翻半页（Claude 翻对话历史区的一半，比 Codex 少）、连滑合并和提示；浅色主题下 Claude 的提问看得清；工具行圆点是文字；Claude 工作时 spinner 行和工具行不晃。另外看三件事：字号取整后会不会太小（plan「风险与待定」第 5 条，嫌小就改用缩放方案，先问用户）；24px 起翻的手感（第 3 条，只改常量）；Claude 权限对话框打开时滑动不改选项（实机没造出权限对话框，没测）。
  → 记到该 plan「实施步骤」第 12 条并勾掉；不符合的登记到 `kb/known-issues.md`。

## 2026-11-17 · 删命令行的 `record` 别名和对旧 Server 的回退

- 用户 2026-11-10 决定到这天一起删，不等 B 期之前开的会话都结束：那些会话的说明里还是 `vibench record acceptance`，删掉后 Agent 会碰到一次「未知命令」，一般自己看 `--help` 改用 `submission`，接受这个代价。
- **删之前先看 live 的提示词页**：合并提示词如果改过（`customized`），里面可能还写着旧默认值的 `vibench record acceptance`（B 期迁移只换了变量名，没换这句）。有的话先请用户改成 `vibench submission verification`，否则之后新开的合并会话也会被告知一个不存在的命令。
- 删 `apps/cli/src/legacy.ts`、`record` 别名和它的 `--version` 解析，`reads.test.ts` 里对应的用例一起删；命令行升小版本，按 `apps/cli/AGENTS.md` 编译。上线随下一次 `pnpm live deploy`，先问用户。
  → 记到 私有会话归档；[B 期 spec](plans/2026-11-10-submission-model/unified-submissions.md)「风险与待定」的命令行一条改成已删。

## To Merge 已部署到 live（`fe44677f` 起）· 补看 Reporter 和合并提示词改没改过

- 部署前该做的这一步还没做，现在补：在 live 的提示词页看 Reporter 和合并两份提示词是不是改过（`customized`）；改过的账号拿不到这次新加的合并段落，Reporter 可能把只跑检查报成验证，要告诉用户手动合并新段落（[To Merge plan](plans/2026-11-08-to-merge.md)「风险与待定」第二条）。
  → 结果记到该 plan「风险与待定」第二条。

## To Merge 部署后，第一批真实合并跑完时 · 抽查合并会话和 Reporter

- 和用户一起在 live 的页面上看最近几条合并会话（不直接读 `.live/` 的数据库）：没冲突的有没有跳过重新验证、只跑仓库检查；有冲突的有没有只验证冲突涉及的功能；Reporter 有没有把只跑检查报成 `verification done`。顺带看两件实机没见过的事：需要时合并 Agent 会不会打开旧的证据文件、Reporter 会不会用 `submission verification`（旧命令 `record verification` 是它的别名）读旧验证（验证报告（私有归档 2026-11-09-tomerge-accept.md） A1-05）；碰上 `merge_needs_user` 时手机通知是不是写「还有 N 项要你确认」。
  → 记到 [To Merge plan](plans/2026-11-08-to-merge.md)「风险与待定」第三条；判断错了的登记到 `kb/known-issues.md`。

## herdr 升级之后

- 重跑 `mise exec -- bun apps/dispatcher/scripts/herdr-probe.ts`，七项都应通过；再按 KI-103「处理方向」核对释放后多一列的 bug 还在不在，修好了就删补偿。
  → 结果写回二期 spec「探针」，KI-103 按结果更新或删除。

## live 上「现在没有办法对 issue 进行 workflow state 的调整」那个 Issue 验证时 · 顺带观察新的验证说明

- 它的 plan 写着按验证走查文档走三个场景、由验证会话来做。看验证会话是否只走这三个场景，没有走全部步骤，也没有开新 tab；如果验证用的是 Claude，顺带看它有没有照全局 CLAUDE.md 开 tab（herdr 已对执行会话隐藏，原 KI-97 已删）。
  → 记到 [验证照 plan 做](plans/2026-11-04-plan-driven-acceptance.md)「验收标准」最后一条，勾上；又开了 tab 就重新登记到 `kb/known-issues.md`。

## 产物批次部署到 live 后，第一个只要求调研或设计的 Issue 跑完时 · Agent 有没有改交产物

- 看那条做事会话：交了一批产物，没有交验证方案和结论；Issue 仍是进行中，关注是「回合结束」，卡片和产物区（包括手机）能打开文件。再看一个小的开发 Issue，确认它照常自我验证或申请接力。判断错了（调研去做验证，或开发只交产物）就记下会话 id，按 `kb/docs/server-cli.md` 用 `session:inspect` 看它为什么这样判断。
  → 记到 [产物批次计划](plans/2026-11-05-artifact-batches.md)「风险与待定」第一条。判断错得多，再和用户商量要不要在 Issue 上加显式开关（PRD 列为这次不做）。

## iPhone 上 4G 用满一周后 · 中转限额和启动时间

- 读一次中转的 `stats`（`ssh vibench-hosted 'runuser -u vibench-relay -- /opt/vibench-relay/current/bin/relay-admin stats'`），看有没有 `rate_limited`，给 T3-I 第 9 条（同一主机同一地址的设备连接突发 5 条、每分钟 10 条）和总 plan 风险 3、5 下结论。家里宽带的基线：冷启动约 1.85 s、热启动 0.9–1.4 s、`attach` 平均 163 ms（无人值守验证（私有归档 2026-11-03-hosted-relay-p6-accept.md））。
  → 结论写进总 plan「风险与待验证」。

## 再遇到网络差、主屏幕 App 打开慢或白屏时 · iPhone 上验收离线外壳

- 按 离线外壳总结（私有归档 2026-11-05-hosted-offline-shell.md）「iPhone 实机步骤」走：打开一次后限速或断网再开、飞行模式、新版本提示和刷新、首次打开的加载提示、产物下载和通知。用 Safari 远程检查器的 Storage 看 Cache Storage 里有没有建起本构建的缓存：应有 77 条（清单 76 个文件加一条接管记录）；建不起来说明 iOS 中途结束了 worker 的安装。新版本提示那两步要等再发布一个构建。
  → 结果记到同一份总结，勾 [plan](plans/2026-11-05-hosted-offline-shell.md) 的验收；有不通过的，在 `kb/known-issues.md` 重新登记。

## 用户方便时 · dev 的 4620 转发

- **恢复 tailnet 的 4620 转发**：2026-10-24 M2 的 S1 发现 `tailscale serve status` 只有 4621 和 5180，根 AGENTS.md 说 4620 常驻。没有它，Orbit 连不上 dev。恢复命令见 `kb/docs/deployment.md`（`tailscale serve --bg --tcp 4620 tcp://localhost:4620`），之后 `tailscale serve status` 应能看到 4620。

## Orbit 下次在线时 · 协议 v12、CLI、自我验证、接力和附件

- **看 Orbit 自动升级到 v12**：M2 把协议升到 v9（P 总结（私有归档 2026-10-23-session-naming-m2-p.md）），自我验证升到 v10（`fs.stat`、`fs.readBytes`），Issue 附件升到 v12（`attachment.stat`、`attachment.write`），几次 Orbit 都离线。它上线时用旧版本握手、被拒绝，然后从 dev 的 `/dispatcher/download` 自动升级。设备页应先显示升级中，再以 v12 连上。需要上面的 4620 转发；之前先 `pnpm --dir apps/dispatcher build`，让下载的产物是 v12。
- **补验自我验证的大文件读取**：在项目主设备上让会话交一张超过 1 MB 的截图，核对网页能显示原图，原文件改动或删除时提示相应原因。
- **补验接力会话的 PRD 验收标准 14**：在项目主设备上启动勾选 Code Review 和验证的 Issue，执行会话交接后，两条接力会话都应在同一目录运行。
  → 结果记到 `kb/plans/2026-10-26-follow-up-sessions.md`「实施记录」。
- **命令行 0.12（提交模型 B 期）**：Orbit 上的命令行要升到 0.12.0，会话里 `vibench submission acceptance` 能读；还是 0.11 时会报未知命令（KI-100）。
  → 结果记到 [B 期 spec](plans/2026-11-10-submission-model/unified-submissions.md)「风险与待定」。
- **Orbit 没有 CLI**：已经配对的设备不会自动装 CLI。要在它的会话里用 `vibench`，用安装脚本的 `--cli-only` 模式补装（`kb/docs/multi-device.md`）。2026-10-24 用户决定 M2 验证不碰 Orbit，装不装由用户定。
  → 结果记到 私有会话归档。

## 用户方便时 · 真 iPhone 上看页面沙箱（设计会话 C 期，2026-11-10 已上线）

- 照 C 期上线总结（私有归档 2026-11-10-dsap-deploy-c.md）「留给用户（真 iPhone）」走：先刷新或重开让托管 Web 换到 `b5584896`；Safari 和主屏幕 App 里各打开一个 HTML 产物，全屏显示、脚本运行、字体和 cdnjs 加载；飞行模式下约 8 秒显示「页面沙箱打不开」，恢复后「再试一次」能打开。最好用真实设计会话交的页面片段（live 上目前只有一个完整文档）。本机页面打开同一个片段：有外壳、零边距、脚本运行。
  → 结果记到 [计划](plans/2026-11-10-design-session-artifact-pages.md)「实施步骤」C 期最后一条；有异常按 `kb/docs/deployment.md` 回滚。

## Safari 能自动化时（用户启用 Allow remote automation）· 自我验证的 HTML 隔离

- **在 Safari 里补验 PRD 验收标准 8 和设计稿的页面片段**（2026-11-10 并进设计会话 A 期验证，Chrome 和托管 Chromium 已通过，Safari 没开远程自动化没做）：照 A 期验证总结（私有归档 2026-11-10-dsap-a-acc.md）「Safari 手动补验」走。打开页面片段，有外壳、脚本运行、字体和 cdnjs 加载；片段的框里 `fetch('/api/issues', { credentials: 'include' })` 不带 cookie，现在先被版本闸门挡下返回 428，`fetch('/api/auth/me', { credentials: 'include' })` 不带 cookie 返回 401，以 Network 面板为准。
  → 结果记到 私有会话归档。

## 用户方便时 · 多设备额度对照

- **A14 和 `/usage` 对照**：agent 不能在命令行里起 claude，所以由用户来做。在 Atlas 和 Orbit 的终端里各打开一次 `/usage`，同时看 dev 设备页上这台设备的额度，两边的 5 小时和 7 天用量应该一致。不一致时记下两边的值，用 `pnpm session:inspect <会话> events --type rate_limit_event` 看原始的 utilization（目前按 0–1 的比例乘 100 显示）。
  → 结果补到[主计划](plans/2026-10-20-multi-device-dispatcher.md)「风险与待定」里 utilization 单位那一条，以及 V3 总结（私有归档 2026-10-21-multi-device-v3.md）的 A14。

## dev 里有 Issue 在等你处理时 · Issue 栏的补验

- **头部收起的滚轮抽查**：在 Workbench 打开这个 Issue，用鼠标滚轮和触控板慢慢来回滚过「待你处理」的底边，头部应在滚过后收成一行，回到顶部 8px 以内才展开，不在分界附近来回跳。A1 验证时 dev 里没有这样的 Issue，只在 Storybook 里用 CDP 滚轮验过（A1 报告（私有归档 2026-10-26-icr-accept.md））。
  → 结果记到 `kb/plans/2026-10-26-issue-column-redesign/issue-column-layout.md`「风险与待定」
- **Safari 里看一眼**：会话列表用了 CSS subgrid、容器查询和 `1lh`，各执行者和验证都只在 Chromium 里看过。用 Safari 打开同一个 Issue，看会话行的列是否对齐、ctx 是否完整、展开的卡片和「⋯」菜单是否正常。
  → 有问题记进 `kb/known-issues.md`，没问题记到同一 spec「风险与待定」

## 下一次做 Web 布局时 · 窄屏的 Issue 栏和会话列表

- **为窄屏和移动端重新设计会话列表**：Workbench 在 1280 宽时，会话行的 info 很挤。最挤的那一行，模型名只剩「o…」，要展开卡片才看得到；名字超过 15 个字符、中间没有连字符，又同时带结论、「当前」和 100% 时，列表会横向溢出 3px。用户的判断是不在现有布局上微调，而是对窄屏和移动端整体重新设计。现状和测得的宽度见 T6 总结（私有归档 2026-10-26-ctx-web.md）「列宽」、A1 报告（私有归档 2026-10-26-icr-accept.md）「发现 A1-01」。
  → 先和用户讨论，定下来后写成 `kb/plans/` 下的 plan

## 2026-10-27 16:25 之后 · Codex 周额度重置

- **Codex 的子设备说明在上下文压缩后还在不在**（可选）：参考[风险实测](notes/2026-10-21-multi-device-spike.md)的脚本，用便宜的模型开一个带 `developerInstructions` 的 thread，在说明里放一个暗号。触发压缩后再问它暗号。app-server 没有办法触发压缩的话，就写明没法验证。
  → 结果补到[主计划](plans/2026-10-20-multi-device-dispatcher.md)「风险与待定」里 Codex developer instructions 那一条。

## 2026-10-16 · Claude 额度恢复后

- **强制代理与 halt 保护补验**：本次真实账户 session limit 到 17:00 才重置。补正常生成、运行中工具、等待提问/Plan 的暂停与手动恢复，以及完整 e2e；使用隔离 HOME，不触碰真实暂停文件，不重发已送达输入。代理 CONNECT、真实空闲进程停止、启动门禁及手动恢复状态已验。
  → 结果补到 实现记录（私有归档 2026-10-16-claude-proxy-halt.md），证据沿用 `tmp/2026-10-16-claude-halt/`。

## dev 下次自然撞到 Claude 额度时

- **核对额度等待与自动继续**：额度用完没法按需触发，验证只用了 2026-10-20 一份 5 小时窗口的样本加行为测试。下次 dev 里真实撞到时：
  1. 用 `pnpm session:inspect <会话> events --type rate_limit_event,result` 看原始事件。确认 `rejected` 的 `rate_limit_event` 在结果之前到达，结果带 `api_error: usage_limit_reached`。记下窗口：是 7 天窗口或按模型分开的窗口时，记下它的形状。
  2. 页面上 Issue 显示"等待额度"、原文、重置时间和"约 HH:MM 自动继续"（主计划 A1、A3）。
  3. 重置后 30–120 秒内，Claude 收到原句，时间线显示为"额度已重置，已让 Agent 继续"，Issue 回到进行中（A5；进程不在时是 A6）。
  4. 时间线和"经过"里各有对应的条目（A14）。
  截图和读数存 `tmp/2026-10-20-usage-limit/natural/`。
  → 结果补到额度等待总结（私有归档 2026-10-20-usage-limit.md）「遗留问题」。不符合的地方登记到 known-issues。

## KI-76 接收确认问题定位后

- **KI-61 最终动态阅读复验**：补最终版本真实 Claude 长回复的主动阅读，核对上滑位置不被新输出拉走；保留跟随、提问和提交 tab 保护。本轮该样本因 receipt unknown 未完成，不自动重发旧输入。已完成的公共流程与最终跟随无需无差别重跑。
  → 结果补到 KI-61 补验（私有归档 2026-10-12-ki61-claude-followup.md），沿用 `tmp/2026-10-12-ki61-claude-followup/` 下的新证据文件。

## KI-46：另行安排有限取证时

- **KI-46（继续暂缓）**：有额度且安排有限取证时，补真实等待指示的 Server/推送→cache→DOM/像素与 session/timeline；完整采集目录请求尾段及长时 SSE。没有原失败段/根因不做猜测补丁，不将 KI-40 的请求减少当作关闭依据。
  → 结果补到 [KI-46 review](reviews/2026-10-11-ki-46-acceptance.md)及调查记录（私有归档 2026-10-11-ki-46-investigation.md），沿用本轮证据目录。

## KI-61：有可用的 Safari 自动化或真实 iPhone 时

- **Safari/iOS**：系统 safaridriver 存在，但创建会话报告需启用 Allow remote automation，真实 iPhone 当时离线。待用户提供已启用的 Safari 自动化或可用真实 iPhone/手动走查条件，再测手机会话页（`/issues/:id/sessions/:sid`）的键盘、visualViewport、安全区、末尾跟随和主动阅读；不自动改系统设置/安装环境，Chromium 手机视口不代替 Safari。旧 Issue 页的 39px 事故取证随旧页面删除取消（2026-10-28）。
  → 结果补到 [KI-61 review](reviews/2026-10-11-ki-61-acceptance.md)，截图和原生证据归 `tmp/2026-10-11-ki-61-acceptance/`。
- **附件（KI-99）**：同一次顺带测 Issue 附件。在 iPhone 上用「＋」从相册选一张照片，记下拿到的是 JPEG 还是 HEIC：HEIC 时那一格没有缩略图，也不会原生附给 Agent。在 Safari（Mac 或 iOS）里分别粘贴一张截图和一段富文本：截图应成为附件，富文本应粘贴成文字。
  → 结果记到 `kb/docs/web/workbench.md`「附件」；分类不对就调 `classifyPaste` 并改 `apps/web/test/attachments.test.ts` 的注释。都对上就删掉 KI-99。

## 历史无关暂停项：仍待用户明确恢复

2026-10-09 19:29 已按用户新增授权尝试 Node 24 真实 e2e，随后因周额度耗尽中止；不是继续禁止该项运行，也没有完成它。原生提示 2026-10-12 06:00（Asia/Shanghai）重置，届时仍需确认实际额度；不自动等待或循环重跑。浏览器补验的暂停要求未撤销。

- **补验 Agent presets 的真实链路**：用隔离环境和两个独立浏览器上下文登录同一账号，验证保存的 preset 与最近使用配置同步、取消不覆盖最近使用；执行 Plan 后核对会话快照及原生 Agent / Model / Effort 与所选 preset 一致。当前只完成接口测试与 Storybook，继续遵守真实 Agent 验证暂停要求。
  → 结果补到 `私有归档·2026-10-09-agent-presets.md`，证据存 `tmp/2026-10-09-agent-presets/`。对应 known issue 已按 2026-10-09 审阅意见移出，补验结果仍记到上述总结。

- **补验旧 detached 提问失效修复**：按 `kb/docs/verification.md` 用隔离 stack，从浏览器覆盖正常等待、独立消息/自动 Continue 恢复、提交答案并恢复、迟到回答拒绝和 Plan 审阅；逐字核对原生记录，确认没有插入旧答案。不要拿用户现有看板会话造故障。代码及离线验证见 `私有归档·2026-10-09-stale-question-after-resume.md`，截图见 `tmp/2026-10-09-stale-question-after-resume/`。本项浏览器补验仍暂停，19:29 自动 e2e 因额度中止也未覆盖本项；对应 known issue 已按 2026-10-09 审阅意见移出，补验结果仍记到上述总结。

- **补完看板真实验证**：17:02 的独立 stack 已验证命令完成及追加消息回复，随后用户要求暂停 Claude 验证。按 `kb/docs/verification.md` 用 `pnpm stack` 补完打断、恢复、提问及 plan 的浏览器走查；第 12 步恢复认证后的实际启动也未验证。dev 的新验证 Issue `iss_01M4FVM76P7MY9B9S185HPY4RA` 仍在 In Progress / error，需验证预期回复。S15 失败路径中继恢复已修复并通过无 Agent 回归，额度可用后在 Node 24 下从 `apps/e2e` 运行 `pnpm e2e`。逐字核对原生记录，完成后清理自己的环境并保留原 dev。
  → 结果补到 `私有归档·2026-10-09-kanban.md`，证据存 `tmp/2026-09-30-kanban/`。对应 known issue 已按 2026-10-09 审阅意见移出，补验结果仍记到上述总结。本轮逐项结果见该目录的 `acceptance.md`、`findings.md`。
  17:02 补验与清理证据另存 `tmp/2026-10-09-claude-resume/`，修复记录见 `私有归档·2026-10-09-e2e-proxy-cleanup.md`。
  19:29 Node 24 补跑仅完成 S1/S2/S2a；S15、S12 及历史六项（S14、断线重连、S3 两项、S5、S16）仍待覆盖。下一轮保留完整结果与原生证据，更新 `私有归档·2026-10-09-node24-e2e-rerun.md`；本轮报告在 `tmp/2026-10-09-node24-e2e/report.md`，清理已确认无残留。
  19:38 已用新增 `VIBENCH_SKIP_CLAUDE_E2E=1 VIBENCH_CODEX_E2E=1` 完成纯 Codex 补跑：51 通过、30 跳过，包含 C2/C3/C5 和 Codex stack；不关闭上述 Claude 或浏览器缺口。命令及证据见 `私有归档·2026-10-09-skip-claude-e2e.md`。

## 2026-10-12 live 迁移后的公网与 Agent 补验

- **Claude 恢复补验**：本轮仅尝试一次即命中周额度，所有真实恢复分支 blocked；额度可用后另行获准再按 verification/stack 文档补验，不以 Codex 替代，不将协议替身测试当作真实 Agent 恢复。
  → 结果追加到 KI-62 总结（私有归档 2026-10-12-live-branch-isolation.md）。
- **独立实机补验**：实际 Web 已在502后自动新建200 SSE，但应用 ready 与断线期间业务补齐未直接验证；真实 Agent 未确认事件重放也未单独实机验证（`recover` 已随 2026-10-27 的部署流程简化删除）。后续在新的隔离环境补验，保留本轮证据，不操作已清理的旧实例。
  → 结果追加到 KI-62 总结（私有归档 2026-10-12-live-branch-isolation.md），不得将已有行为测试与协议替身结果记成真实 Agent 结论。
- **迁移后观察**：旧主仓库 `.live/`、外部迁移快照和 2026-10-13 清库备份持续保留（位置见维护者的私有备份清单）。清库前快照完整性与表行数已核验，不自动清理任何真实副本；后续真实 Agent/公网验证各自留证。

## 现在可以做，需要用户参与

- **在真实的手机上走一遍**：到目前为止都是在电脑上用 390×844 的视口验证的。原问题见[审阅归档](reviews/2026-10-09-known-issues-decisions.md) KI-41，已移出 known issues。要看：iOS Safari 的底部安全区、键盘弹出时操作区的位置、切到后台再回来时推送通道的恢复、cookie 的 `Secure`。提问卡片在手机上一题一个 Tab，也要看：点按、自己输入时输入法弹出的位置、离开再回来草稿还在。
  → 记到 私有会话归档，解决的条目从 `kb/known-issues.md` 删掉

## 现在可以做：M2（动工前的测试已于 2026-09-29 补齐）

- **M2 剩下的部分**：收件箱、决策记录在 Issue 页上的展示、ntfy 通知（PRD 第 12 节）。提问卡片 2026-09-29 做完（`私有归档·2026-09-29-question-card-*.md`），Plan 审阅 2026-09-30 做完（`私有归档·2026-09-30-plan-review-web.md`、`-server.md`）。开始前先看：
  - `私有归档·2026-09-29-m2-pretests.md` 里对 M2 设计有影响的发现：把 `system/init` 当作回合开始；
  - 真实 Server 的"60 秒收不到数据就断开"在长时间等待下没有测过。现在有了 `session.answer`，用真实的 Server 再跑一次 `apps/dispatcher/scripts/long-hold.ts` 对应的场景；
  - `kb/notes/2026-09-28-server-api-feedback-web.md` 第 6、7、9 条；
  - [审阅归档](reviews/2026-10-09-known-issues-decisions.md) KI-36 的"后台任务结束到下一回合开始之间，会话会短暂显示为空闲"（已移出 known issues；原观察见 `私有归档·2026-09-29-m2-pretests.md`）。它们都影响卡片的生成时机。
  → 任务说明写到 `kb/plans/`
- **plan 作为 Issue 的数据（`kb/plans/2026-09-30-plan-as-issue-item.md`）进行中**：把 plan 从时间线上的一次请求重构成附加在 Issue 上的一种有类型的数据，带版本号和批注，为之后的附件区域打底。2026-09-30 开始，在 worktree `~/.herdr/worktrees/vibench/plan-as-issue-item`（分支 `plan-as-issue-item`，herdr workspace `w2B`）里由 `plan-item-server`、`plan-item-web` 做，`plan-data-model` 跟到合入。
  → 合入后：worktree、分支、herdr workspace 一并删掉（先存下它的 `tmp/`）；核对 dev 库迁移后用户看板 plan 的两版都在、卡片带版本号

## M2 的 Web 部分动工之前

- **正式确认界面的设计方向**：方向（"信号楼控制台加行车日志"）是在用户没有参与的情况下选定的，`apps/web/PRODUCT.md` 里的产品信息是从 PRD 推出来的。用户 2026-09-29 看过截图（`tmp/2026-09-28-m1-web/`），认为符合需求，正式的确认放到这时再做。M2 会新增收件箱和两种卡片，之后再换方向返工更多。
  → 确认或调整后更新 `apps/web/DESIGN.md`、`apps/web/PRODUCT.md`；对应 known issue 已按 2026-10-09 审阅意见移出（归档 KI-44）

## 本机的 Claude Code 或 Agent SDK 升级之后

- **重新确认 claude 的行为**：Claude Code 默认自动更新。`claude --version` 不再是 2.1.288 时，按 `kb/docs/claude-code-behavior.md` 第 2 节跑三组检查。
  → 通过的条目在该文档里改成新版本号；有失败按它的第 4 节处理

## 2026-12-02 之后 · 看验证戳和核对提示这两周的情况（2026-11-18 起是观察模式）

- **验证戳**：`pnpm verified <2026-11-18 之后的范围>`（例如 `pnpm verified 83592f63..HEAD`），看改代码的提交有多少带了 `Verified:`、`none` 占多少。没带的集中在哪类会话（Vibench 自己开的、herdr 派的、手工的），决定要不要加提交时的检查。
- **核对提示**：翻几份 `tmp/test-runs/unit-*.log` 结尾的「改动核对清单」，对照当时的改动看误报和漏报（已知：R9、R13 要看语义会漏，R3 会把字符串里的示例当成代码）。误报多的项收窄 `scripts/reliability-checklist.ts`；这期间漏过验证的问题够两次的，往 `kb/docs/reliability-checklist.md` 加一项。
  → 结果记到 `kb/notes/2026-11-18-verification-article-product-ideas.md` 末尾加一节，或者新写一篇笔记。

## Coordinator 后续

- **附件与 Artifact 给设备加的命令不用业务名**（2026-12-07，runtime-layering）：新约束是「设备侧不出现业务的名字」，参数用不透明的键，别用 `coordinatorId` 之类。这一批由重构线的协调者在第 5 期实现前做（见上面「重构线接着做」）。

- **后续交互里的 Task notes**。接入重新启用和 `notify_router` 时，确认旧分派写权限、Router 只写 note 的审计及两种进度入口的分工（OA-08 至 10、12）。D294 会话顶条和最近分派排序按[界面 spec](plans/coordinator/web.md)交付。基础的静默追加、工作页刷新和 Router 读写已经[实测](docs/coordinator/prd.md#task-notes-的隔离栈实测)。改推送时补上只写 note、无会话 item 更新也发变更通知的用例。
- **Question 的后续界面和材料**。回到 [Artifact](plans/coordinator/artifacts.md) 和[桌面交互](plans/coordinator/coordinator-interactions.md)时，统一答题卡的回复定位、Worker 会话内的落点和左栏 `Q<n>` 链接。答题卡目前显示建议选项，建议理由来自选项说明，是否需要单列留给设计决定。问答推送和再次提醒按[推送 spec](plans/coordinator/http-and-push.md)及[时钟 spec](plans/coordinator/clocks-and-recovery.md)交付。

## 2026-12-18 测试排队复查

用 `tmp/2026-12-16-test-lock-review/` 的 `timeline.py` 和 `overlap.py` 复查合入后两天锁内外重测试重叠时间，目标接近 0。结果记入 `kb/docs/testing.md`。

## 2026-12-20 · 复查收尾测试切换后的三天

用 `git worktree list` 找到各工作区，查切换后三天的会话命令和起止时间，按 `pnpm test:remote` 的组别统计次数和从发起到结束的用时（排除 status、clean），单列退出 75 的次数与原因、130 的中断。用任务 ID 对照 `tmp/test-runs/remote-*/exit` 和子目录里的日志，all 算一次。按终端「排队 … 秒，等待 …」末次提示估算测试机排队时间，另看组内日志的排队和运行时间。记录缺失就注明样本范围。核对失败行、截图和单跑结果，列出偶发失败。若与另一个项目有任务重叠，向维护者核实对方耗时和超时情况，对比无重叠的同组耗时。未遇到就保留待测。结果记到[远程测试规划](plans/2026-12-17-remote-test.md)。

## 新的 Artifact 查看器发布之后 · 在真的 Safari 和 iPhone 上各试一次（T91）

自动检查里用的是 WebKit 测试浏览器和手机宽度，没在用户的 Safari 和 iPhone 上试过。做完删掉这一节，有问题记进 `kb/known-issues.md`。

1. Safari 里打开一个等你审阅的文件，点「在新窗口打开」。预期：开出单独的窗口，占满屏幕，原来的查看器关掉。
2. 在新窗口点 LGTM，再点「Send」。预期：窗口自己关上，Coordinator 里多一条消息。关不上时，那个窗口应回到这个 Coordinator。
3. iPhone 上打开几份一起请看的文件，写意见、点「好了」、点「Review」、「Send」。预期：按钮不被键盘和底部的横条挡住。
4. T95（API 188，2026-12-23 17:53 起在 live，当时只用桌面 Chromium 看过）。打开一份 plan 页，点开完整的 plan，再点「在新窗口打开」：Safari 里点一次，iPhone 上从「文件信息」点一次。预期：开出来的直接是完整的 plan，刷新后还是它，点「返回 plan 页」回到页上。再在 Safari 里对一段写几个字，把窗口拉到最窄再拉宽。预期：查看器一直开着，字还在。

## record_decision 新规则（#171）· 2026-12-26 22:24 以后看误拦有没有消失，抄答案有没有回来

已上 live：`999ebe99b`（API 190），发布时间按 `2026-12-23T14:24:27Z` 算（T112）。规则和做法见[方案](plans/2026-12-23-decision-answer-guard/index.md)「测试与验证」。只读 live，在方案的 `analysis/` 目录里：

1. `python3 dump.py <发布时间> --rejected-only`：被拦的应该都只是抄答案。单道题里用户自己写的回答有没有因此被误拦，也在这里看。
2. `python3 dump.py <发布时间>`：挑出关联了带整组补充的回答的新 Decision，逐条看是真说了题目以外的事，还是抄了答案。多数是抄的，就要收紧。
3. 在同一份输出里找 `links` 同时有 `worker.turn_end` 和题号、又没有用户自己的话的：用户在 Worker 会话里定的事由 Worker 转述，这样关联会被拒（T109，上线前没出现过）。出现了再决定要不要放行。
4. 分开看 Router 是 Sonnet 的 Coordinator。

结果记到 #171，再更新 #147 的「待观察」。都没问题就关掉 #171，删掉这一条。
