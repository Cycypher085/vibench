# Known Issues

> 当前会影响使用或系统稳定、还有待处理的问题，按六类整理。有意的设计取舍、明确不做的功能、改不了的限制不记在这里。只反映最新状态：解决了就删掉条目，经过记到 私有会话归档。

每条的「安排」由用户决定：处理 · 常规、处理 · 以后，或暂缓；新登记的在括号里写上登记日期。编号从 2026-10-09 的审阅（[用户完整意见](reviews/2026-10-09-known-issues-decisions.md)）开始，之后登记的接着往下编。较早的条目没有逐项重新验证过，动手处理前先核对现状。

## 会话与执行

### KI-191 · Coordinator 从 Claude API 切到其他 Agent 再切回时使用订阅（2026-12-18 登记）

用 Claude API 开工后，通过「换个模型」或 `set_preference` 切到 Codex 或 Antigravity，再切回 Claude，会消耗订阅额度。Provider 只存在当前模型快照里，切走后丢失。需要继续用 API 时，重新用 Claude API 开工。后续可把 Provider 单独存在 Coordinator 上。

### 删除会话的有意简化（2026-11-06）

按「删除会话与清空会话」计划保留以下边界，不列为待修故障：被删会话不能从 Vibench 恢复，Agent 本地记录仍保留且不自动清理；验证 / Code Review 的序号（第 N 次）复用，旧截图或链接可能指向新内容（plan 和产物的版本号不复用，见 `server-api.md`「版本是怎么来的」；产物整个删光后同名再交从 V1 重来）；活动的 sessionItemId 暂无索引，删除先按 issueId 过滤；新主会话只重算提问、plan 审阅或 error 关注，不恢复其他历史关注原因。

### 主分支持有与排队的有意简化（2026-11-12）

按「自动排队」计划（`kb/plans/2026-11-09-auto-queue.md`，#41）保留以下边界，不列为待修故障：发消息、回答提问、恢复、重试、重新打开都不查占用也不排队，给已释放的 Issue 里改代码的会话发消息会马上重新占用，可能和期间准入的 Issue 同时写项目目录（输入框上方只提示、不拦）；「改代码」开关默认勾上、靠用户取消，取消了却让 Agent 改了代码的会话不占用，勾着却只是讨论的会话占用到释放为止，历史上的手动会话一律按不改代码算，自定义模板不能设这个默认值；自动接力的验证不查占用，Issue 不持有时（比如接在讨论会话后面）也马上开始并因此持有；主会话还在工作时不能排队新会话，要先等它停下或打断；已经在 To Merge 里再打开自动合并不会入队；没有项目级的排队页面，看板和侧栏卡片上没有排队标记，没有占用过久的提醒（列表、Issue 头部和项目页的排队条、排队卡片见 Issue #88）；Issue 依赖（PRD 规则二）不做。验证（`tmp/2026-11-09-auto-queue-acceptance/`）确认的界面简化：释放确认只说「排在最前面的 Issue」不写序号；排队的新建会话没能开始时，重新打开的是空白的新建会话弹层；排队执行期间，会话列表里规划会话那一行仍写「Plan V1 待审阅」，底栏仍写 Agent 在等你回答（plan 请求确实还在，会话栏的 plan 卡片写「已排队执行」）。

### worktree rebase 与快进的有意简化（2026-11-17）

按「worktree 的 Rebase、快进与落后提示」计划（`kb/plans/2026-11-14-worktree-rebase.md`，#77）保留以下边界，不列为待修故障：落后和快进都只对比本机的目标分支，不 fetch；`baseCommit` 按两条规则跟着分支走，两次查看之间在终端里提交、又把它快进合并进目标分支时读成「还没有新提交」；To Merge 里 Web 不给 Rebase 和快进，Server 不另外拦，开 rebase 会话照返工的规则清掉 `toMergeAt`；打开时查看的 60 秒间隔和顶部提示的「先不」只在当前页面记住，换个标签页或刷新会再查看、再提示；rebase 会话不跑 Reporter，成没成看 git（卡片上的领先、落后）。

处理 7 项 · 暂缓 4 项 · 待用户安排 6 项。

### KI-189 · 文件读取：iCloud 里只在云端的文件，Agent 读不到，只报一个看不懂的 `EDEADLK`（2026-12-18 登记）

- **安排**：待用户安排（2026-12-18 登记，#136）
- **现象**：用户开了 iCloud「优化 Mac 储存空间」时，项目文件夹里没下载到本机的文件，Agent 的 Read 工具报 `EDEADLK: unknown error, read`，`cat`、`head`、git 报 `Resource deadlock avoided`。用户和 Agent 都看不出是「这个文件只在 iCloud 上」。项目可以不是 git 仓库以后（`kb/plans/2026-12-18-non-git-projects.md`），把 iCloud 里的文档文件夹当项目用会很常见。
- **原因**：macOS 默认不让命令行进程下载只在云端的文件（`setiopolicy_np` 的 `IOPOL_MATERIALIZE_DATALESS_FILES` 系统默认关），Vibench 的进程链（Vibench.app → vibench → dispatcher → claude）都没改这项。好的一面是 Vibench 不会替用户把文件下载回来。
- **处理方向**：见 #136（认出这个错换成人话、建项目时探测提醒；倾向不主动触发下载）。实测和小程序在 `tmp/2026-12-18-non-git-projects/`（`iopol.c`、`icloud_exclude.sh`）。

### KI-183 · Coordinator 中途改 role 的 `instructions` 会整段盖掉原有内容，没有人看得到（2026-12-17 登记）

- **安排**：待用户安排（2026-12-17 登记）
- **现象**：`set_preference` 带 `instructions` 时直接替换原文，返回、`read_status` 和名字卡片都不显示它。2026-12-17 live 上调整 `plan` 的模型时，「交付结论和 plan，不要实现」被换成了选模型的说明，之后三个 plan Worker 都没收到原来那句。
- **处理方向**：返回里写出被换下的原文，卡片显示各 role 的 `instructions`。已写进 `kb/plans/2026-12-17-coordinator-memory.md`。
- 依据：`packages/coordinator/src/preference/effective.ts` 的 `roleSettings`。

### KI-166 · Coordinator 写 Issue：Worker 的附件占用户的暂存配额，拒绝原因是中文原文（2026-12-13 登记）

- **安排**：待定（2026-12-13 登记）
- **现象**：Coordinator 的 Worker 用 `create_issue` 带附件时，占的是 Coordinator 创建者的暂存配额（40 个、320 MiB），和用户在 Web 上还没绑定到 Issue 的上传共用；Worker 带附件多了，用户在页面上传可能被拒。另外 `comment_issue`、`create_issue` 的拒绝原因（10 个上限、评论空白或超长、暂存已满）直接把 Server 的中文错误消息发给 Agent，不在 `@vibench/prompts` 里，和「发给 Agent 的文字都在 prompts」的规则不一致。
- **处理方向**：Worker 附件另给一份配额，或建完立即释放；拒绝原因改成 prompts 里的文字。
- 依据：`tmp/2026-12-12-coordinator-issue-access/summaries/ia-p3-review.md` N2、N3（`apps/server/src/domain/coordinator-issues.ts:160,180,186`）。

### KI-87 · worktree：第一次创建 worktree 的回执丢失后，原来的分支和目录留下来没人管

- 安排：处理 · 以后（2026-10-23 登记；2026-11-16 核对后按现状改写，用户定保留为低优先级）
- 记录：2026-10-22 worktree Issue 开发中由 P 指出（P 总结（私有归档 2026-10-22-worktree-p.md）「交给 coordinator」）。2026-11-16 核对现状的报告在 `tmp/2026-11-16-ki-batch/kib-wt-receipt.md`。
- 现象：worktree Issue 第一次启动时，Server 让 Dispatcher 建 worktree 和分支 `vibench/<N>`，命令已经执行、回执却丢了（超时、断线）。再启动时 `vibench/N` 报已存在，Server 接着试 `vibench/N-2`（一直到 `-20`，`5fdc5cab` 起）并正常启动，不再像原来那样一直报 `worktree_branch_exists`。原来的 `vibench/N` 分支和目录留在磁盘上，Vibench 没有记它，Issue 回收时也不删。只有用假 Dispatcher 的测试推演过，没有实机出现过。
- 影响：多留一个 worktree 目录和一个分支，用户要自己在终端里删；这个 Issue 的分支名带 `-2`。不挡启动。
- 有意的简化：Dispatcher 分不清这个分支是上次中断留下的，还是用户在终端里建的同名分支（PRD 要求后者不能被 Vibench 接管）。Issue 序号的 plan 接受了这个风险，`kb/docs/server-api.md`「worktree Issue 的 worktree」也写明了。
- 处理方向：送达未知时记下「可能已建」，下次启动先让 Dispatcher 核对目录确实是这个分支的 worktree，是就收回接着用。核对的 agent 判断严格做需要升 `PROTOCOL_VERSION`，理由见上面报告的「要不要接着修」。

### KI-90 · 总结：会话用拼接或相对的路径写总结时，Server 认不出是它自己的

- 安排：处理 · 常规（2026-10-24 新发现）
- 记录：会话命名 M2 的 S2 返工时写明的漏判（S2 总结（私有归档 2026-10-23-session-naming-m2-s2.md）「返工」一节）。
- 背景：为了不把别的会话的总结认成这条会话的，Server 只接受这条会话的写文件工具、运行过的命令或最后 3 段回复里完整出现过的路径。
- 现象：路径没有完整出现时被当成「没有找到总结」：`cd kb/sessions && cat > x.md`、用 `$PWD/` 或 `~/` 拼出来的路径、经符号链接写的。再点「重新查找」结果一样，用户没有办法指定。
- 处理方向：Dispatcher 的 `fs.read` 回报规范化后的真实路径，Server 用它和会话写过的文件比较；或者在会话栏让用户手动指定总结文件。

### KI-05 · Codex：启动阶段偶发路由发现超时，原因未查清

- 安排：处理 · 常规
- 记录：2026-10-09，JSONL 修复后的真实验证中，C1 和 Codex stack 首次均在原生启动阶段报 `workspace routing discovery timed out`，分别单独重跑通过。2026-10-12 结构重构 P1 的真实驱动实验（`apps/dispatcher/scripts/codex-real.ts`）中，第三个 app-server 在 `account/read` 报同一错误，失败进程正常退出、未发出 started，重跑通过：超时不只出现在打开 thread 时。证据 `tmp/2026-10-12-structure-refactoring/p1/real/`。
- 2026-10-27 在 Herdr 里直接启动交互式 Codex（`codex --yolo -m gpt-6-astra …`），当天两轮协调共启动 17 次，有 4 次在 TUI 启动时报 `account/read failed during TUI bootstrap: workspace routing discovery timed out` 后退出，在同一个 pane 里重新启动就正常。这几次没有经过 Vibench，说明原生 Codex 或本机环境自己就会出现这个问题。
- 2026-10-27 接力会话的实机验证中，`pnpm stack` 自动开出的 Codex Code Review 会话在 `account/read` 遇到同样的超时（fu-accept 总结（私有归档 2026-10-27-fu-accept.md）「F1」）。那时页面把它显示成普通结束；e63d025 修好后，这类失败显示为启动失败，可以点「从头重试」。
- 2026-11-13 Orbit 安装版（0.17.2）验证：KI-33 的重启测试中，第 3 次启动的 Codex 会话在 `account/read` 报 `rejected (-32603): failed to reload workspace requirements: deadlock`，Issue 进 error；当时 Orbit 负载约 13、ssh 反复超时。同一晚 Dispatcher 的 `agent.inspect` 另有 6 次在 `account/read` 被拒（16:05–20:35Z，日志截断，只看得到 `failed to lo…`）。报错文字和路由超时不同，阶段相同，先记在这里。证据 `tmp/2026-11-13-release-install/ri-p3-accept.md`「过程与发现」KI-33 一段、`ri-p3-accept/30-recheck-state.txt`。
- 该现象会阻止本次会话正常启动；目前只确认重跑成功，原因在原生 Codex 还是本机环境仍未确定，也未证明已修复。它与已修复的 Unicode JSONL 分帧错误分开跟踪。
- 再次发生时保留启动日志与原生记录，对照直接启动 Codex 和隔离 stack 定位，不因单次重试成功关闭问题。证据见 修复总结（私有归档 2026-10-09-codex-json-parse-fix.md） 及 `tmp/2026-10-09-codex-json-parse-fix/` 下的 `codex-e2e.log`、`codex-c1-retry.log`、`codex-stack-retry.log`。
- 用户意见（2026-10-09）：codex 自动升级导致的，应该通过 env或 args 禁止该行为
- 已核实本机 standalone 0.162.0；Dispatcher 直接运行 stdio app-server，没有调用更新或 daemon 管理命令。官方支持 `-c check_for_update_on_startup=false`，只读对照确认 false 回读有效，但两种启动都成功，未建立更新与路由超时的因果关系。暂不改启动参数、不增加超时/重试；下次故障需留存原生路由请求和更新活动的同期证据。见 [启动调查](notes/2026-10-10-codex-startup-investigation.md)。

### KI-02.2 · 看板：列内不能排序，已启动的 Issue 不能换列

- 安排：处理 · 以后
- 列内不能排序；已启动的 Issue 不能换列，In Review 需点入处理。

### KI-16.2 · Server：Issue 依赖只记录，不阻止提前启动

- 安排：处理 · 以后
- 记录：2026-09-28（M1 不做调度，有意为之；`kb/plans/2026-09-28-m1-server.md`）
- 依赖字段已保存，但启动时不检查依赖是否完成。Web 选依赖处提示“目前只记录，启动时不会等它们完成”。
- 处理方向：M4 做依赖检查与调度。

### KI-34 · Dispatcher：用户消息没有标注来源为人

- 安排：处理 · 以后
- 记录：2026-09-28（M1 Dispatcher 开发；`kb/notes/2026-09-28-protocol-feedback-dispatcher.md` 第 8 条）
- SDK 建议包装键盘输入的宿主给用户消息加 `origin: {kind: 'human'}`，否则在某些"严格判断是否为人"的地方会被拒绝。Dispatcher 没有加，影响范围不明，目前没有观察到问题。
- 处理方向：后续在协议里区分用户写的消息和 Server 拼的消息，并按 SDK 的来源约定传给 Agent。

### KI-02.1 · 看板：In Review 暂不能自动生成完成报告卡片

- 安排：暂缓
- In Review 在 M2/M3 完成报告启用之前不会自动有卡片；当前只有状态变成待验收时自动归类的规则。

### KI-38 · Server：出错但进程还在时，claude 自己开始的回合不会让 Issue 回到运行中

- 安排：暂缓
- 记录：2026-09-28（处理协议反馈时的有意简化；`kb/docs/server-api.md`「出错但进程还在」）
- 回合以错误结束后，Issue 只在用户发消息送达、重试或恢复时回到"运行中"。如果 claude 之后自己开始了一个回合（例如后台任务完成）并且正常结束，Issue 仍显示"出错"，直到用户操作。
- 处理方向：M2 由卡片驱动 Issue 状态时一起处理。

### KI-47 · Server：打断标记在时，以错误结束的工具调用一律记为"未完成"

- 安排：暂缓
- 记录：2026-09-29（M1 收尾，有意的简化；`apps/server/src/domain/session-view.ts` 的 `toolCallState`）
- claude 被打断时，会给正在运行的工具一条出错的结果（"The user doesn't want to proceed with this tool use…"，Claude Code 2.1.283 实测）。Server 从发出打断到这个回合结束之间，把所有出错的工具结果都记为 `unfinished`，与判断"用户打断的回合不算出错"用的是同一个标记。如果某个工具恰好在这几毫秒里自己出错，也会显示为"未完成"而不是"出错"；展开后仍能看到原始结果。
- 处理方向：出现误判时，再按结果的原文区分（会随 Claude Code 版本变化，所以现在没有这样做）。

### KI-129 · 进程监控：Claude 用 `&`/`nohup`、任何 Agent 用 `setsid` 放到后台的命令不在登记的进程组里，设备页看不到，结束会话和清理都收不到

- **安排**：待用户安排（2026-11-15 新登记，2026-12-14 实测后改；用户决定先只写文档，盲区已写进 `kb/docs/dispatcher-internals.md`「进程登记与监控（v18）」，设备页列出遗留进程以后再看）
- **记录**：进程监控第 2 期（`kb/plans/2026-11-15-idle-reclaim-and-process-monitor/process-monitor.md`「验收结果」）；2026-12-14 隔离环境实测见 [笔记](notes/2026-12-14-agent-stop-processes.md) 和 会话记录（私有归档 2026-12-14-known-issues.md）。
- **现象**：Vibench 只收得到 Agent 进程的后代。实测（claude 2.1.337、codex 0.177.4）：Claude 的 `&`、`nohup`、`setsid` 命令，shell 退出后被 1 号进程收养，打断、结束会话、释放、Dispatcher 重启后的清理、设备页【结束】都收不到，设备页也不列。Claude 的 `run_in_background` 任务仍是它的子进程，结束会话时会收。Codex 自己在每条命令结束时收掉那条命令的整组，`&`、`nohup` 只活到启动它的命令结束，只有 `setsid` 脱离的会留下。
- **影响**：Agent 为自测用 `&` 起的开发服务器、监视脚本，会话结束或释放后一直留着，占内存和端口，下一条会话起同一个端口会冲突。Vibench 里没有任何提示，用户只能在终端里找。
- **新发现**：启用了命令行环境（`launch.cliEnv`，Issue 会话在设备上有命令行凭据时启用，Reporter 也启用）的会话，Agent 进程环境里带 `VIBENCH_SESSION` 和 `VIBENCH_DEVICE_HOME`，被收养的 node 进程读得到，不用另加标记变量；没启用的会话没有，现有标记不能覆盖所有会话（Coordinator 的 Router、Worker 会话是否启用没验证）。`/bin/sh` 起的进程读不出环境，认不出。读全表环境会碰到别的进程的凭据，只能取两个变量，不能记日志或展示。
- **处理方向**（按代价）：① 先改文档，说清楚收不到什么、用户要自己在终端里找（不贴具体的 `ps axeww` 命令）；② 设备页列出带标记、不在任何登记组里的遗留进程，只手动结束（重读标记、核对 pid 和启动时间再发信号；这是「只对登记过的进程组发信号」规则的扩展，要在根 `AGENTS.md` 里改写）；③ 结束会话时自动收、释放时不收，暂不做，先看第 ② 步之后真实留下的是什么。实测没覆盖的见笔记「没验证的」。

### KI-136 · worktree：目标分支有了新提交后，Issue 页的「会不会冲突」观测可能不刷新，仍显示不冲突

- 安排：待用户安排（2026-11-18 新登记，真实走查里见到一次，没有追查）
- 记录：术语改名的走查（`tmp/2026-11-18-verification-rename/summary-vr-accept.md`「其他发现」第 3 条、「做法与偏离」）。
- 现象：`pnpm stack` 里一个 worktree Issue 在 To Merge 之前，直接在 main 上提交了和它冲突的改动。之后打开 Issue 页，worktree 的观测时间停在那次提交之前，`wouldConflict` 是 `false`；`git merge-tree` 确认两边确实冲突，合并会话 rebase 时也遇到了冲突。没查是观测没重新触发，还是页面没取新值。
- 影响：用户在页面上看到「不会冲突」，合并时才发现有冲突。合并本身由 Agent 处理、成败看 git，结果不受影响，错的是合并前给用户的预期。
- 处理方向：先复现并分清是 Dispatcher 没重新观测还是 Web 没刷新；观测要在打开 Issue 页和目标分支变化时重做（`kb/docs/server-api.md`「worktree Issue 的 worktree」）。

### KI-140 · Server：对已经生效的回报重新回报，验证或 Code Review 记录和证据会再交一份，plan 多出一个相同的版本

- 安排：待用户安排（2026-11-19 查 live demo-app#4 时登记）
- 记录：讨论 [后台任务超时不再作为等待原因](plans/2026-11-19-background-stop-not-attention.md) 时，确认 #4 不能靠重新回报恢复。
- 现象：会话的「重新回报」对同一个回合再跑一次 Reporter，生效时（`apps/server/src/domain/reports.ts` 的 `applyReport`）验证和 Code Review 的提交每次都新写一份，证据文件也重新存一份；交了 plan 的再加一个版本，还在等审阅的上一版被作废。只有产物按内容去重：和最新一版相同的文件不再交。
- 影响：用户为了刷新等待原因或结论而重新回报，Issue 上多出「第 N+1 次验证」，内容和上一次几乎一样；设计、规划会话重新回报后 plan 多出一个内容相同的版本，正在审阅的那一版被作废。
- 处理方向：重新回报的回合已经有生效的回报时，和那一次交的比对，内容相同的验证、Code Review、plan 不再新建；不同的照常交新的一份。

### KI-143 · 会话包：在受保护目录里启动时，探测途中设备断线重连，启动被当成失败

- 安排：待用户安排（2026-12-01 新登记）
- 记录：Coordinator 第 3 期代码审阅第三轮（`tmp/2026-12-01-coordinator-backend/summaries/cb-p3-rv.md`「开发者自定的四件」第 ④ 条），不是这一期引入的。
- 现象：工作目录在受保护位置时，Dispatcher 先探测目录（最多约 3 秒）再登记会话（`apps/dispatcher/src/session-manager.ts` 的 `probing`）；连接建立时的 hello 只列已经登记的会话。探测途中断线重连，`@vibench/sessions` 会以为启动没送到而重发；第二次 `session.start` 拿到 `session_exists`，包按启动失败处理，之后起来的进程被结束。
- 影响：只影响会话包开的会话（第 5 期起 Coordinator 用），而且要正好在这 3 秒里断线。使用者看到一次启动失败，重开就好。
- 处理方向：hello 也列出探测中的会话，或者包把重发启动拿到的 `session_exists` 当成「已经在启动」继续等。

### KI-145 · Claude API：同一系统用户运行的会话工具可以主动读取 Key

- 安排：暂缓（2026-12-04 用户确认，记录后继续一期）。
- 现象：Dispatcher 用权限为 `0600` 的临时文件和 Claude Code 的 `apiKeyHelper` 交付凭证。会话工具与 helper 使用同一系统用户。工具主动访问文件或调用 helper 时可以读到 Key。常规结束会清理文件，Dispatcher 被强制终止时会在下次启动清理残留。
- 影响：运行 Claude API 会话的工具能主动读出 Key，读取结果可能进入模型上下文。继承环境及进程参数中没有 Key。探针用合成凭证验证了这一点。见 [Claude Code 的认证来源与凭证探针](docs/claude-code-behavior.md#p-claude-认证来源v25) 和 [一期密钥交付](plans/2026-11-27-claude-api-key/providers-and-api-key.md#方案)。

### plan 下载与修订的有意简化（2026-11-17）

Reporter 交 `--plan` 时多认的两处目录（`<根目录>/issues/<本 Issue>/`、`~/.claude/plans/`）和原来的工作目录一样，只按路径字面判断。Dispatcher 核对文件时跟随符号链接，所以这两处放一个指向别处的链接，就能把别的 Issue 的 plan 或目录外的文件交成本 Issue 的一版（2026-11-17 代码审阅的发现，[plan](plans/2026-11-17-plan-download.md)）。用户 2026-11-17 决定不修：目录边界防的是 Reporter 交错文件，链接不会意外出现；会话本来有完整权限，Agent 能把任何文件复制进工作目录再交。要真正封住，得让 Dispatcher 报出真实路径、改协议，那时连工作目录的检查一起改。

处理 0 项 · 暂缓 3 项 · 待用户安排 2 项。

### KI-142 · herdr：跨手机与桌面宽度切换会丢失网页输入草稿

- 安排：待用户安排（2026-11-30，#122 验证时登记）
- 记录：`tmp/2026-11-30-agy-scroll-verification/resize-before.txt`、`resize-after.txt`、`resize-reopened.txt`；验证提交 `9f42a75b`。
- 现象：在 390×844 的 Agent 详情页输入网页草稿，切到 1440×900 后输入框变空；反向切换会回到列表，重新进入同一 Agent 后草稿也为空。用户调整窗口或切换布局会丢失尚未发送的文字。终端内的草稿仍保留；同一布局中上下滚动不会清空网页草稿。
- 原因与方向：手机详情页与桌面列表详情通过路由切换，Composer 的本地状态随重新挂载丢失。按设备与 pane 保存草稿，跨路由恢复。此问题在 #122 的滚动验证范围之外，本轮未改代码。

### KI-134 · Server：Reporter 想交 plan 却被拒、最后没交上时，用户看不到任何提示

- 安排：待用户安排（2026-11-17 查 live vibench #33 时登记）
- 记录：#33 第 2 条会话（`ses_01M7JK5V6E6E3EHBTQSHDHEEJT`）把 plan 改成 v3，Reporter 交 `--plan` 被拒（文件在工作目录外），不带 plan 重交，只在结论里写了路径；Issue 上没有新的一版，也没有「plan 等你审阅」。根因的修复见 [plan 下载与修订](plans/2026-11-17-plan-download.md)。
- **plan 改好了却没交成版本时，Issue 页和关注都不说**，用户只有读 Reporter 的结论才知道。上面的修复已上线（#33 的 V3 由重新回报交上），被拒的情况会很少，但 Reporter 交 plan 被拒（路径、大小、格式）后放弃时仍是同样的结果。
- 处理方向：Reporter 交 `--plan` 被拒、最终生效的回报不带 plan 时，在 Issue 上留一个关注或在会话卡片上标明「plan 没交上」及原因。

### KI-12.2 · Server：提问回答送达超时或与重启重叠时，答案内容可能没有保存

- 安排：暂缓
- 记录：2026-09-29（提问卡片的 Server 部分；`私有归档·2026-09-29-question-card-server.md`）
- **回答超时、或者回答送到时 Server 正在重启，提交的内容不在条目里**。回答的命令超时（504）时条目仍是等待中，但 Dispatcher 可能已经把回答交给了 claude。claude 收到之后的工具结果一到，Server 把条目记为已回答（2026-09-30 起），但没有 `answer`：页面上写"回答已送到 claude，内容没有保存下来"。工具结果到达之前再提交一次，Dispatcher 答复 `request_not_found`，条目仍会先显示"已作废"。根因是命令超时不能证明 Dispatcher 尚未执行。
- 处理方向：后续处理回答送达状态与内容保存的一致性；需要协议配合确认命令是否已执行。

### KI-12.3 · Server：扩展题型和不认识的 input 不能在提问卡片回答

- 安排：暂缓
- 记录：2026-09-29（提问卡片的 Server 部分；`私有归档·2026-09-29-question-card-server.md`）
- **带 `kind` 的扩展题型、`input` 形状不认识的提问不能回答**，接口返回 400，用户只能打断或发消息。每题的补充说明（Claude Code 的 `annotations.notes`）、选项的 `preview` 也没有做（PRD 5.5 有）。
- 处理方向：用到时补扩展题型、补充说明和选项预览。

### KI-59.1 · Web：Plan 审阅从只读变回等待时，新增批注可能覆盖 Server 草稿

- 安排：暂缓
- 记录：2026-09-30（Plan 审阅的 Web 部分；`私有归档·2026-09-30-plan-review-web.md`）；同日补充草稿被覆盖的一条（评审 `PlanReview.tsx` 的拆分方案时读代码发现）
- **审阅页在这版 plan 不在等待时打开、之后它又回到等待中，写一条批注会覆盖 Server 上的草稿**（读代码推出，没有复现）。页面自己的草稿在挂载时定下，当时不在等待就从空的开始（`PlanReview.tsx` 的 `openedPending`、`use-review-draft.ts`）。执行 plan 时停不掉规划会话，Server 会把请求改回等待中并把草稿放回去；这时页面显示的是 Server 上的草稿，保存的却是页面自己那份，只有新写的这一条。手机上"批注 N"按钮数的也是页面自己那份，和列表对不上。要在"已执行"到"改回等待中"之间的一两秒里打开审阅页才会遇到。修法：这一版从不在等待变为等待中时，页面的草稿从 Server 的那份重新开始。

## 界面与性能

处理 4 项 · 暂缓 2 项 · 待用户安排 4 项。六项交付、历史证据与关闭依据见协调总结（私有归档 2026-10-11-ui-performance-coordination.md）；2026-10-12 另补齐并关闭 KI-52（私有归档 2026-10-12-ki52-claude-followup.md）、KI-06（私有归档 2026-10-12-ki06-claude-followup.md） 与 KI-40（私有归档 2026-10-12-ki40-claude-followup.md）；2026-11-12 修好并关闭 KI-108（私有归档 2026-11-12-ki108-disconnect-dialog.md）（加载占位顶栏里打开的「断开」弹层，页面到了被卸载，`1dfb7e2f`）。2026-11-15 修好并关闭 KI-126（私有归档 2026-11-16-plan-artifact-links.md）（plan 里指向产物的相对链接点开是「地址不对」，[plan 里的产物](plans/2026-11-14-plan-artifact-links/index.md)第一期，`6e9891fb`）。

### KI-190 · Web：Coordinator 工作页读进近千条时，每次推送后的补读仍让页面按条数重算（2026-12-18 登记，同日第一期后改写）

- 安排：处理，1.0.0 之前（2026-12-18 用户定；第一期 T134、T135、T136 已做，[plan](plans/2026-12-18-coordinator-page-render-cost.md)；T141 也已做完，剩真实页面复测）
- 记录：2026-12-18，用户在 nightly 上发现 CPU 93%、打字卡，T127 测量定位（[诊断结论](notes/2026-12-18-coordinator-page-cpu-diagnosis.md)）。修前读进 935 条时每个按键 0.3–1 秒才出字。
- 第一期之后（长 Thread 故事，Storybook 开发模式，无头 Chromium，约 900 条，每秒一条内容没变的推送）：按键到出字中位 56–104 ms（三次），修前 480 ms；约 50 条时 40–48 ms。不打字 20 秒里脚本 3.6–3.7 秒（修前 19.2 秒），约 50 条时约 1 秒。
- T141 之后（同样条件，约 900 条两次）：页面经 `select` 只拿看得见的部分，内容没变的推送和读取不再重画页面最上层。不打字 20 秒脚本 0.32、0.50 秒（T136 后 3.6–3.7 秒），按键中位 56 ms 两次。
- 「不打字时长帧占比不超过 5%」在无头浏览器里量不出来：转圈动画的软件绘制让约 50 条时也有三成多的长帧。发布到 nightly 后由用户在真实页面上复测（`tmp/2026-12-18-web-cpu-profiling/profiling-steps.md`）。
- 临时办法：刷新页面。

### KI-165 · Coordinator 手机版的几处小毛病（2026-12-12 登记）

- **安排**：待定（2026-12-12 登记）
- **桌面的浏览器返回**：桌面（1280×800）上看附件预览时按浏览器返回，直接离开 Coordinator，不是只关预览；用预览的「关闭」按钮正常。手机已按 PRD 做成先关预览。Issue 新建表单的附件预览同样。
- **首页偶发一直「正在加载…」**：快速连续打开四个外链后有一次回首页停在加载超过 10 秒，刷新立即恢复，没复现。
- **Worker 条临界宽度**：「另有 N 个」按估算宽度留位，全部刚好放得下时可能多省略几个。不横向溢出。
- **子设备时钟偏差**：交回的「已发起 / 已送达」比较设备端和 Server 端的时间，子设备时钟比 Server 慢时，写总结阶段可能只显示「已发起」，不会谎报送达。同一台机器上验过没有问题，跨机器没验。
- 依据：`tmp/2026-12-12-coordinator-mobile/summaries/cmob-p2-review.md`、`cmob-p3-review.md`、`cmob-p4-verify.md`、`cmob-p3-flow.md`。

### KI-144 · Web：登出前发出的请求晚到，可能在登录后显示旧协调列表

- 安排：待用户安排（2026-12-04 登记）
- 在真实客户端同步层和缓存的受控复现中，普通登出清理之后，旧列表和详情请求仍然可以写回。再次登录读取新列表时，合并逻辑保留了新响应里已经没有的旧条目。同一主机的账号共用列表。托管页面在本标签页重新配对时会重载，跨标签页重新配对待核实。
- 处理方向：登出和忘记主机时让先前发出的请求失效，并核对同页重登与两标签页重新配对。复现见 `tmp/2026-12-01-coordinator-backend/evidence/first-ui-web-fix/10-n2-probe.log`。

### KI-141 · Web：Agent 一个回合工作很久时，Issue 概况和 Issue 信息的「N 分钟前更新」停着不动

- 安排：暂缓（2026-11-24 用户定：先不管）
- 记录：2026-11-24（[Issue 头部改成一行](plans/2026-11-24-issue-header-nav/index.md)「风险与待定」第一条，ihn-content 查实，`tmp/2026-11-24-issue-header-nav/ihn-content-summary.md`「决定 5」）
- 时间取 Issue 和各条会话 `updatedAt` 里最晚的一个。Server 每收到一个会话事件都会更新库里的 `updatedAt`，但只在会话视图有看得见的变化时才推送 `session.updated`（`apps/server/src/domain/sessions/ingest.ts` 的 `hasVisibleChange`，为了不让推送流量翻倍）。所以 Agent 长时间只输出、视图不变时，灯在呼吸，概况却写着「30 分钟前更新」，看着像卡住了；直到下一次看得见的变化、Issue 本身更新或重新读取才往前走。Issue 信息的会话一行另写「Agent 在工作 · 已进行 N 分钟」，不受影响。
- 处理方向：Server 给 Issue 或会话加一个节流推送的「最近活动」字段（改接口，加 `API_VERSION`）；或者只改 Web，Agent 工作时概况的时间改写「已进行 N 分钟」。

### KI-61 · Web：会话记录的末尾跟随在 iOS 真机上、以及真实长回复中途上滑阅读时没有完成通行密钥验证过

- 安排：处理 · 常规
- 记录：2026-09-30（Plan 审阅 W2 在 dev 组里发现长回复后结束标志被遮挡 39px，`tmp/2026-09-30-plan-review/w2/dev-trial/16-execution-end.png`）；2026-10-28 导航重构第四期后按新页面改写。
- 原来的场景（旧 Issue 页滚动整个窗口，底部控制台挡住结束标志）已随旧页面删除不再存在，那次 39px 事故的原因也不再追查。现在会话记录在手机会话页和 Workbench 会话栏各自的滚动容器里，由同一套末尾跟随逻辑处理。2026-10-28 修了容器自己变高变矮被当成用户上滑、因而放开末尾的问题（`5f7f36b`，`test/scroll-follow.test.tsx` 的 KI61ViewportFollow）：手机上弹出键盘就是这种情况。
- 还缺两项：①iOS Safari 真机上，会话页输入框弹出键盘时的位置（靠 visualViewport 计算）、安全区、末尾跟随，目前只在 Chromium 的手机视口里看过；②真实 Claude 输出长回复的过程中，用户上滑阅读不被新输出拉回末尾。②曾被 KI-76 阻断，见补验（私有归档 2026-10-12-ki61-claude-followup.md）、[review](reviews/2026-10-11-ki-61-acceptance.md)。
- 处理方向：有可用的 iPhone 或已开启的 Safari 远程自动化时，和 next-up 的「在真实的手机上走一遍」一起看；②在 KI-76 定位后补。

### KI-46 · Web：偶尔有请求或推送晚到 25 秒以上，原因不明

- 安排：暂缓
- 记录：2026-09-28（M1 Web 验证快速切页后，预览空白与 plan 等待指示分别迟到超过 25 秒，之后自行恢复）。
- 本轮两轮 20 次导航、10 次预览未复现；独立离线审计确认采样结论，未改产品。目录请求尾段缺失，不能用已完成请求最大值排除目录迟到；真实等待推送、长时 SSE、Safari/后台/真实网络仍未覆盖。
- 连接占用与 Vite/SSE 等假说均无根因证据，不凭请求减少或 HTTP/2 关闭问题。再次出现时采集请求前 queue、Server/推送→缓存→DOM/像素及完整目录尾段，依原失败段再决定修复。见[独立 review（58f4a11）](reviews/2026-10-11-ki-46-acceptance.md)。

### KI-99 · Web：iOS 相册选图和 Safari 粘贴附件没有实测

- 安排：处理 · 常规（2026-11-05 新登记，待用户确认）
- 记录：2026-11-05 Issue 附件走查（[附件 plan](plans/2026-11-04-issue-attachments.md)「风险与待定」，`kb/docs/web/workbench.md`「附件」）。
- 粘贴的分类只在 Chromium 里用真实剪贴板测过（截图、复制图片、富文本、纯文字都对）；手机视口只在 Playwright 的 iPhone 模拟里看过。iOS 相册选出的照片是 JPEG 还是 HEIC 没核对：是 HEIC 的话那一格没有缩略图，图片也不会直接附给 Agent，只给路径。Safari（Mac 和 iOS）的粘贴事件类型可能和 Chromium 不同，分类不对时截图会被当文字丢掉，或富文本被当成附件。
- 处理方向：有 iPhone 或开了 Safari 远程自动化时，和 KI-61 一起看：相册选一张照片、粘贴一张截图和一段富文本，记下拿到的类型；不符就调 `classifyPaste` 并改测试注释。

### KI-131 · Web：托管手机上，首屏 100vh 的设计稿在视野外挂上时，滚进视野那一刻预览卡片变矮、正文上跳

- 安排：待用户安排（2026-11-16 新登记；用户：发布后在 iPhone Safari 上看实际情况再定）
- 记录：「plan 里的产物」第二期修补的验证（`tmp/2026-11-15-plan-artifact-links/pal-p2-acc2.md`「要用户定的发现」），`pnpm stack --hosted`、Playwright Chromium 390×844 触摸模拟，三次里出现一次：landing 在一屏以内被挂上但在视野外，10 秒里框停在 2800、缩略图 422 高；滚进视野后 100ms 内判定为「只显示首屏」，卡片 461→297，下面的正文上跳 164px。桌面本机同样的 plan 在视野外 2.5 秒内就判定完，不跳。
- 原因（推测）：Chrome 暂停视野外跨源框的渲染。托管上 app 改的是外层沙箱壳 iframe 的尺寸，内层页面要等壳渲染一次才收到 resize，发不出新视口下的那条报告，converge 停在等回答的状态，直到卡片进入视野。
- 影响：只有首屏跟着视口变的页面（`100vh` 这类），只在一次页面加载里第一次挂上时；之后按文件 id 记住，滚远再回来不跳。iPhone Safari 上会不会这样没有完成通行密钥验证。
- 处理方向：先在 live 上用 iPhone 看。要改的话，候选是托管上卡片进入视野后才开始量（跳动仍在视野里，只是更早、更可预期），或在新视口的报告到来前按改框前的高度算（普通长页面会反过来从矮长高）。

## 协议与数据可靠性

处理 0 项 · 暂缓 2 项 · 待用户安排 3 项。

### KI-168 · Coordinator 创建的 Issue 移到另一项目后，重放原请求可能返回错误编号

- 安排：待用户安排（2026-12-13）
- 记录：Deck 二期审阅 RB4，按 API 108 已有的代码路径推断，尚未实机复现。
- 现象：Coordinator 在项目甲创建未关联的 Issue，离线移动工具把它移到乙并重新编号。同一回合若重放创建请求，原来的回执键仍可命中，但返回的是乙的编号。在甲打开这个编号可能看到无关的 Issue。
- 处理方向：用两个有同号 Issue 的项目验证移动后重放和普通重放。检查 `coordinator-issues.ts` 和 `issues/activities.ts` 读取回执时的项目归属，已迁走时明确拒绝，不返回另一项目的编号，也不重复创建。

### KI-116 · Web：两个标签页同时修改同一份钉住表单时，后写的会覆盖另一页的内容

- 安排：待用户安排（2026-11-07，计划明确登记；原编号 KI-102，和权限请求那条重号，2026-11-13 改，较早的 session 总结里写的还是旧编号）
- 记录：2026-11-07，按[钉住 Issue 计划](plans/2026-11-06-pinned-issues.md)「持久化」登记。
- 现象：钉住的条目以整条记录的 `updatedAt` 合并，`storage` 事件不改本页正在展开的表单，避免输入时光标跳动。但两个标签页同时编辑同一份时，没有冲突合并或历史版本；最后写入浏览器的那份成为恢复内容，另一页未保存的修改可能丢失。取消钉住的墓碑只防止条目复活，不能保住并发编辑。
- 处理方向：需要用户决定同一份表单的跨标签页编辑方式，再考虑冲突提示、保留双方副本或限制同时编辑。

### KI-117 · Web：刷新时还在上传的附件会丢失，描述里的占位符留作普通文字

- 安排：待用户安排（2026-11-07，计划明确登记；原编号 KI-103，和 herdr 列数那条重号，2026-11-13 改，较早的 session 总结里写的还是旧编号）
- 记录：2026-11-07，按[钉住 Issue 计划](plans/2026-11-06-pinned-issues.md)「持久化」登记；普通表单的刷新交接也有相同限制（`kb/docs/web/data.md`「刷新前的草稿交接」）。
- 现象：钉住后页面卸载不会中断上传，但刷新、关闭页面会丢掉内存里的文件和上传任务；持久化只恢复已上传完成的附件。描述里的 `![[文件名]]` 仍在，恢复后成了普通文字，用户需要重新添加附件，才能随 Issue 发给 Agent。
- 处理方向：需要用户安排后再决定是否持久保存待上传文件、恢复上传任务，或在恢复表单时明确标出未完成的附件引用。

### KI-19 · Server：会话视图在事件入库时生成，改了生成规则后旧会话不会变

- 安排：暂缓
- 记录：2026-09-28（有意的简化；`apps/server/src/domain/sessions/ingest.ts`）
- 时间线条目保存在 `session_items` 表里，不是读取时从原始事件算出来的。调整折叠规则（例如工具调用显示哪个参数）只对之后的事件生效。
- 子 agent 内部的消息不进时间线，只显示启动它的那次工具调用。
- 处理方向：原始事件都在，需要时写一个按原始事件重新生成时间线的脚本。用户消息只存在于时间线里，重新生成时要保留。

### KI-25 · Dispatcher：`state_dir` 按 Dispatcher id 和 Server 地址分目录，换地址后旧目录没人清理

- 安排：暂缓
- 记录：2026-09-30（重启不丢会话）
- 默认目录是 `<根目录>/dispatcher/<id>@<Server 的主机_端口>/`（根目录是 `VIBENCH_HOME`，默认 `~/.vibench`）。带上 Server 地址是因为本机 dev 和 live 的 Dispatcher id 相同（都是 `dsp_<主机名>`），共用目录会互相把对方的会话补报成 `lost`。代价是：改了 `server_url` 的主机或端口，就换到一个新的空目录，旧目录里没确认的事件不再发送，文件留在那里。
- 2026-11-13 P1 之后：dev 的根目录是 `~/.vibench.dev`，live 的 `state_dir` 显式配置，两者不再共用目录，但仍按地址分（spec 决定暂时保留）；`pnpm stack` 已改成只按 id 分（`<run>/vibench-home/dispatcher/<id>`）。
- 处理方向：Dispatcher id 改成每个环境不同之后，目录可以只按 id；或者启动时清理太旧的目录。

## 部署、环境与安全

### KI-158 · Coordinator：设备报了 Worker 会话已死、随后丢库时，发给它的话一直被拒（2026-12-11 登记）

- **安排**：待用户安排（2026-12-11 用户定记为已知问题，不在 10a 里修）
- **现象**：会话已死的副本先到 Server，缺着的回合记录和终局记录还没传到，设备库在这个当口丢失。代理见副本已经死了，不再补任何终局事件（`packages/sessions/src/remote/proxy.ts` 的 `markLost`），Worker 一直等那个丢掉的回合，之后每次发话都回 `worker_settling`。
- **影响**：这个 Worker 靠正常发话恢复不了：Router 的话和用户直接说的话（`@名字`、在它的会话里说）都被拒绝。触发窗口很窄，没在真实环境见过。
- **处理方向**：确认设备库已丢后补一个可幂等消费的终局事实，并分清终局事件是否已经交付过，避免双计和重复换会话。要改代理和 Coordinator 两层。
- 依据：`tmp/2026-12-11-coordinator/summaries/crd-10a-rev-ki158.md` 的 B2，复现 `rev-ki158-checkout/packages/{coordinator,sessions}/test/rev-ki158.test.ts`。

### KI-150 · 多设备：子设备下载 Dispatcher 的时限在慢链路上余量不大（2026-12-09 登记）

- **安排**：处理 · 以后（2026-12-09 登记）
- **现象**：Server 现在不会再截断慢速下载（`7228f2c5`），但客户端自己有时限：Dispatcher 自升级 45 秒，64 MB 至少要 1.5 MB/s；安装脚本 120 秒，至少要 0.55 MB/s。node 实测约 2 MB/s，够，余量不大。
- **影响**：更慢的链路（子设备在外网、经代理）自升级和装机会超时失败，Dispatcher 写 10 分钟退避后重试同样失败。
- **处理方向**：时限改成按「多久没收到数据」算，而不是整次下载的总时长；或让二进制变小。Bun 的 `node:http` 在 `res.end()` 后按 keep-alive 计时截断大响应，Server 已用 `end-after-drain.ts` 绕开，最小复现在 `tmp/2026-12-07-runtime-layering/rl-p5-dl/repro2.ts`，可以报给上游。
- 依据：`私有归档·2026-12-09-rl-p5-dl.md`、`rl-p5-ship.md`「交给协调者」1。

### 页面沙箱的有意简化（2026-11-10）

按设计会话计划（[plan](plans/2026-11-10-design-session-artifact-pages.md)「风险与待定」第 11–13 条，用户 2026-11-10 接受）保留以下出口，不列为待修故障：HTML 产物的脚本能经 WebRTC 向任意主机发 STUN 包；WebKit 里外站的 preconnect 能建立 TCP/TLS（没有 HTTP）；WebKit 里查看器框中的 `history.back()` 能让 app 沿历史后退（本机和托管的查看器都会，C 期验证实测，Chromium 挡住了）。都拿不到登录、配对和隧道，能带出去的是观看者的 IP 和页面自己的内容。所以不要把页面沙箱说成「对外站零连接」（[安全核对](reviews/2026-11-10-artifact-sandbox-security-review.md)）。

处理 7 项 · 暂缓 1 项 · 待用户安排 10 项。

### KI-193 · Server 停止且本机库尚未初始化时，终端加入中转成功却报 JSON 解析错误（2026-12-21 登记）

- **安排** 待用户安排。
- **影响** 安装目录已有配置但还没有数据库，Server 没有运行时，`vibench relay join` 可能在中转已兑换、本机已保存登记后报 `JSON Parse error` 并退出 1。先运行 `vibench relay status` 查看登记，已加入就不要再用同一码。隔离环境用 1.1.2 源码和当前代码均复现，已初始化数据库或 Server 在线时正常。
- **原因** 离线登记后，`apps/server/src/cli/owner.ts` 的 `endPasskeyLoginsOffline` 打开数据库，首次迁移的日志和状态 JSON 一起写到标准输出。`apps/cli/src/admin/ops.ts` 的 `relayJoin` 把整段输出当作一个 JSON 解析。后续应隔离日志和命令结果，覆盖离线首次建库后的退出码及登记状态。

### KI-186 · 安装版：尚无人实走过 `vibench service use-app --undo`（2026-12-18 登记）

- **安排**：处理 · 以后。按 Q196 / D62 留到 1.0.0 发布后，在可中断会话且用户在场的维护窗口补验。
- **影响**：1.0.0 提供撤回命令和文档，仅有替身测试。需要恢复旧 CLI 身份时，尚不能保证旧授权仍然生效、iCloud 配置可读、新会话能启动，或再切回 App 时无需重新授权。每次操作都会结束本机正在进行的会话，恢复失败可能使 Dispatcher 离线。
- **补验**：在有旧授权的升级安装上，按[一期第 6 步](plans/2026-12-17-onboarding/app-identity.md)分别确认撤回和再切换，核对身份、服务、配置读取、弹框和新会话。两次均通过后移除此条。

### KI-96 · 中转：OSS 备份只演练了取回和起服务，放回线上的那一半没做过

- 安排：处理 · 常规（2026-11-04 新登记，2026-12-14 演练了一半）
- 记录：2026-12-14 演练（私有归档 2026-12-14-known-issues.md）：最新 OSS 备份在 vibench-hosted 的隔离端口恢复成功，`integrity_check` ok、`user_version` 1，起服务探活通过，`host list` 里的 2 台主机（Atlas live、Orbit）及各自的 `inviteId` 与线上一致，线上中转的 PID 和启动时间前后不变。取回命令和坑已写进 `kb/docs/deployment.md`「中转的备份与身份恢复」。
- 还没验证：放回线上那一半（停线上服务、覆盖 `/var/lib/vibench-relay/relay.sqlite`、改成服务账号所有、启动，包括旧的 `-wal`、`-shm` 要不要同时清）；线上服务账号对恢复文件的读写；恢复后撤销记录还在（线上库现在没有被撤销的主机或邀请，没有真实数据可核对）；整机重装；经 Caddy 的 `relay.vibench.dev` 指向恢复出的中转。
- 影响：中转的库坏了或机器重装时，退路是重新发邀请，主机重新加入后 hostId 变了，所有设备要重新配对。取回和起服务已确认能走通，最后一步没演练过。
- 处理方向：下一次计划内的停机里走完放回线上那一半，deploy 仓库 `kb/docs/vibench.md`「备份与恢复」已在 2026-12-14（deploy 仓库 `71dc161`）补上取回命令、演练方法和放回步骤（放回步骤整段没演练过）。

### KI-103 · herdr：0.9.5 释放跑着 Agent 的 pane 后列数多 1，靠 Dispatcher 用 stty 改回

- 安排：处理 · 以后（2026-11-06 新登记，用户确认保留补偿并向 herdr 报 bug）
- 记录：2026-11-06 herdr 二期验证（[二期 spec](plans/2026-11-06-herdr-remote/herdr-terminal.md)「方案」第 6 条）。
- 现象：herdr 0.9.5 在跑着 Agent（实测 Codex）的 pane 上，control 释放后把 PTY 设成 layout 的宽度，比接管前多 1 列（123×44 → 124×44）；shell pane 能精确恢复。不经 Vibench、直接用 `herdr terminal session control` 打开再 release 也复现。
- 现状：Dispatcher（`apps/dispatcher/src/herdr/pane-size.ts`）打开 control 前记下 pane 的 TTY 和 PTY 尺寸，正常释放、control 退出后，只在行数相同、列数恰好多 1 时用 `stty` 改回。它绕过 herdr 直接改桌面终端的 TTY，依赖的假设是这一列只来自这个 bug。影响：herdr 内部的网格可能仍按多出的一列算，桌面上可能右边空一列，直到下次布局变化；被抢走、异常退出、pane 被替换时不补偿，会留下多出的一列。
- 处理方向：herdr 修好后，在命名 session 里用原生 control 打开、release 一个跑着 Codex 的 pane，对照 `stty size` 确认，再删掉补偿和 Dispatcher `AGENTS.md`、`kb/docs/dispatcher-protocol.md` 里的例外说明。

### KI-130 · 测试：根目录全量测试「满载下一次跑绿」只验证过几次；cli 的二进制测试约 20 秒；`scripts/` 不在类型检查里

- 安排：待用户安排（2026-11-16 新登记，同日处理了大部分）
- 记录：原现象是改了 `packages/connection` 这类底层包后，`pnpm test --changed` 带上大半个仓库，负载 47–50（10 核），两次分别十几条超时，逐个重跑全过（`tmp/test-runs/unit-20261116-092846.log`、`unit-20261116-093536.log`）。处理见 kib-test-load 总结（私有归档 2026-11-16-kib-test-load.md）、kib-test-quiet 总结（私有归档 2026-11-16-kib-test-quiet.md）。
- 已做：
  - 根目录同时跑的包从 6 个降到 4 个（`88207d46`），Web 的逻辑测试只用一半的核（`3377d576`）；同类的 KI-120（relay 固定等 3 秒）、KI-124（dispatcher 每次新写假 ssh 等 XProtect 扫描）按根因修掉（`3bf35119`、`7e9d91c1`）。改后一次全量 `pnpm test` 0 条失败，2 分 25 秒，峰值负载 35（当时别的项目占着约 8）；同一天另外两个任务改了 `packages/connection` 后的 `pnpm test --changed`（8 个包）也都一次通过。
  - 安静模式（`--quiet` 或 `VIBENCH_TEST_QUIET=1`，用法见根 `AGENTS.md`「测试」）：全量 6 分 14 秒，自己的进程最多 1.8 核（并发 4 时 5.0 核）。
- 还剩：
  - 满载下一次跑绿只有这几次的证据，再遇到满载下的超时，把日志路径补到这里。
  - 2026-12-15 发布前合并自检（`17d61280`，平均 4.0 核）中，`packages/coordinator/test/clock-pace.test.ts` 的 1000 ms 一档超过 5 秒，随后报数据库已关闭。该文件未改，单跑 3 条全过，原用例 2.91 秒。日志在 `tmp/2026-12-15-release-merge-2/` 的 `worktree/tmp/test-runs/unit-20261215-172806.log` 和 `clock-pace.log`。
  - 2026-11-20 Issue #114 的 `pnpm test --changed` 中，Server 有 5 条用例超时，Dispatcher 有 2 条握手用例超时。超时都发生在本次未修改的测试文件，详见 `tmp/test-runs/unit-20261120-164536.log`。
  - 2026-12-01 Coordinator 第 2 期改了锁文件后跑全量（平均约 3.5 核），`apps/dispatcher/test/worktree.test.ts` 的「wouldConflict：两边改了同一行时为 true」「路径上是一个普通目录时 exists 为 false」两条 5 秒超时；单独跑这个文件 43 条全过，4.08 秒。这一次没改这个文件，输出在 `tmp/2026-12-01-coordinator-backend/evidence/p2/c1-test-changed.txt`。
  - cli `test/binary.test.ts` 里会下载新二进制的两组用例改成了顺序跑（`a1025f3c`）：原来并行时几份新的 60 MB 二进制同时等首次执行的扫描，`src/update.ts` 跑 `--version` 的 10 秒时限会超。这是按机制改的，没有确定性复现；再出现「下载的 CLI 运行不了」就把日志路径补到这里。
  - cli `test/binary.test.ts` 加 `test/update.test.ts` 约 20 秒，超过单个文件 5 秒的线：真实编译和新二进制的首次执行省不掉。要压到线内，得决定哪些二进制检查挪到发布前的验证里（vp-flaky-cli 总结（私有归档 2026-11-18-vp-flaky-cli.md）「交给协调者与限制」第 3 条）。
  - `scripts/` 不在任何 typecheck 里，`scripts/test-run.ts` 改错类型只有运行时才发现；`scripts/test/test-run.test.ts` 一个文件约 6 秒，超过 5 秒线（原有三条各等满 1 秒）。

### KI-33 · 部署：claude 单独收到 SIGTERM 时，会话记为出错，不会自动恢复

- 安排：处理 · 常规
- 记录：2026-09-30（dev 组 Dispatcher 重启前的演练；2026-09-30 重启不丢会话时改了 dev 的配置）
- process-compose（1.122.0）停止、重启进程时默认把信号发给整个进程组。Dispatcher 启动的 claude 以 `detached` 启动，各自一个进程组（pgid 等于自己的 pid，2026-11-15 在 Bun 1.4.2 下实测），不和 Dispatcher 同组，所以发给 Dispatcher 那一组的信号碰不到 claude。dev 使用 `shutdown.parent_only: true`；安装版 live 由 launchd 的值守进程只向 Dispatcher 转发信号，只有 Dispatcher 收到信号，claude 由它结束（`shutdown`）。剩下的出错路径是别的程序直接给 claude 发信号，例如按名字 `pkill claude`。
- 实测（编译出的二进制加真实 claude）：信号同时发给两者时 3 次都是 `shutdown`，Dispatcher 的信号处理是同步的，claude 要 0.6–1.2 秒才退出；只发给 claude 时是 `session.ended { reason: "failed", exitCode: 143 }`，等待中的请求以 `withdrawn` 作废，Issue 出错，Server 不会自动恢复。所以没有 `parent_only` 的环境里，只有 Dispatcher 的事件循环卡住半秒以上才会出错；别的程序直接 `kill` claude 则一定出错。
- 2026-10-12 真实 live 已整体切换，配置与发布产物一致；本次没有运行真实 Agent。直接给 claude 发 SIGTERM 的行为不变，不因配置补丁关闭整个 KI-33。
- 2026-11-14 安装版（launchd）在 Orbit 上实测：会话进行中 `kickstart -k` 3 次、`bootout` 后 `service start` 3 次，6 次都是 `shutting down` → `session ended exitCode 0`，launchd 只把信号给值守进程，和 `parent_only` 一样。用的是 Codex 会话（Orbit 没登录 Claude），真实 claude 在 launchd 下没测。证据 `tmp/2026-11-13-release-install/ri-p3-accept2.md` 第 5 项。

- 2026-11-15 Atlas 第一次签名包日常发布：Dispatcher 收到 SIGTERM 后约 5 秒重新连接（`私有归档·2026-11-15-ri-release.md`）；现有记录未明确覆盖一条进行中的真实 Claude 会话的结束原因，因此不据此关闭 KI-33。

### KI-71 · 部署：在这个仓库里工作的 claude 读得到 live 的密钥

- 安排：暂缓
- 记录：2026-09-29（有意的简化；live 的目录挪进仓库时确认）
- live 的数据 2026-11-14 起在 `~/.vibench`（P2），不在仓库里了：`~/.vibench/config.toml`（Agent 密钥）、`~/.vibench/dispatcher.toml`（设备令牌）。但在这个仓库里工作的 claude，包括开发用的会话、派发的 agent、live 自己启动的项目是本仓库的会话，都以同一个用户运行，文件权限 600 挡不住，Read、`cat` 能直接读。
- 目前只靠一条规则：`AGENTS.md` 的 live 一节要求不读密钥和主机身份文件，配置用 `vibench config list` 查看遮住密钥的结果。live 的库允许只读查看（2026-11-17 用户决定），写库要用户明确同意。
- 安装版 CLI 0.33.7 起，会话内的管理命令只放行帮助、`status [--json]` 和显式确认的发布包升级（见 [会话内限制](docs/deployment.md#入口与配置)）。这些限制只能防误操作，同一用户运行的 Agent 仍能直接读取配置、设备令牌和数据库。
- 处理方向：把 live 数据放到 home 目录只是不在 agent 的工作目录里，同一个用户照样读得到。推测（未核实）更有效的做法：密钥放进 macOS 钥匙串，启动时由值守进程取出；或者在仓库的 `.claude/settings.json` 里用 `permissions.deny` 挡住 针对 `~/.vibench` 的 Read 规则，但它挡不住 Bash 里的 `cat`。

### KI-176 · 测试：几条随机偶发，满载或整套跑得慢时才失败（2026-12-14 登记）

- **安排**：待用户安排（2026-12-14 登记）
- **现象**：本轮收尾的全量确认里和各任务里出现了三条，都不是本轮改的文件，只重跑失败的那个文件通过：
  - `apps/server/test/issue-session-launch.test.ts`「删除 > 结束的会话：业务行删掉，代理里只留 sessions.forget，设备做了之后放开它」：第 205 行 `commandsOf(...)` 期望 `['forget']`、实际 `[]`，满载 4.0 核时出现一次，重跑 17 条全过。嫌疑：那一步只等了 `detached`，没等 `forget` 命令入队（没验证）。
  - `IssuePage` 的 `DeleteReportedBatch`：Escape 时「全部产物」弹层还没卸载，12 月 9 日起就有。
  - `apps/web/test/merge-start.test.tsx`：Coordinator 故事里偶发一次，单独重跑通过。
- **处理方向**：按 `kb/docs/testing.md`「修偶发失败」逐个先造出确定的复现再改（不 skip、不加 sleep、不放宽时限）；时间依赖的用故事时钟。
- 依据：`tmp/2026-12-14-known-issues/summaries/ki-final-verify.md`、`ki-p3-review.md` S2、`ki-web-hints.md`。

### KI-182 · 测试：Coordinator 额度面板故事在测试机上偶发超时（2026-12-17 登记）

- **安排**：待用户安排（2026-12-17 登记）
- **现象**：`apps/web/src/pages/CoordinatorQuota.stories.tsx` 的 `Panel`（两种 Agent）在测试机整组运行时失败，单独在测试机和开发机运行都通过。尚未定位超时发生在哪一步。
- **处理方向**：保留整组运行的失败现场，确定是哪次打开、关闭或焦点检查没有完成，再按 `kb/docs/testing.md`「修偶发失败」控制事件顺序复现。
- 依据：T95 的 `../vibench-t95/tmp/2026-12-17-remote-test/` 下的 `stories.log`、`remote-isolated.log`、`dev-isolated-2.log`。

### KI-181 · 测试：Coordinator 的 `quiet.test.ts` 按 1 秒一轮推进假时钟的用例，机器负载高时超过 5 秒时限（2026-12-16 登记）

- **安排**：待用户安排（2026-12-16 登记）
- **现象**：`packages/coordinator/test/quiet.test.ts`「a whole turn just before the first span is over (a round every 1000 ms)」在多个包并行跑 `pnpm test --changed`、机器负载高时超过 5 秒时限；单独跑约 1.7 秒通过。2026-12-11 做过一次提速（`52eff4d6`，整包里当时从超时降到约 1.3 秒），之后又出现。
- **原因**：判断是负载所致，根因没有实测。
- **处理方向**：按 `kb/docs/testing.md`「修偶发失败」先造出确定的复现再改（不 skip、不加 sleep、不放宽时限）。
- 依据：`tmp/2026-12-11-coordinator/summaries/crd-flaky-stall.md`（上一次提速）。

### KI-139 · 测试：Dispatcher 的测试读本机真实的 `~/.halt.claude`，主机暂停 Claude 时整组失败

- 安排：待用户安排（2026-11-18 新登记）
- 记录：命令行客户端一期（[计划](plans/2026-11-18-cli-client-skill/index.md)），P1-S 收尾的 `pnpm test --changed`（`tmp/test-runs/unit-20261118-205517.log`）。
- 现象：`ClaudeGuard` 默认用 `homedir()` 拼出 halt 文件路径（`apps/dispatcher/src/agents/claude/guard.ts`），`SdkDriver` 等不注入 guard 的测试就读真实的 `~/.halt.claude`。那次运行时文件存在，Dispatcher 83 条测试以 `claude_halted` 失败；事后文件已不在。
- 影响：主机的 Claude 保护触发期间，任何改动只要选中 Dispatcher，`pnpm test --changed` 都是红的，做事的 agent 会误以为自己改坏了，或把真失败当成环境问题放过。
- 处理方向：测试一律给 `ClaudeGuard` 传临时目录（或在测试 setup 里把 `HOME` 指到临时目录），加一条守卫测试：真实 home 下有 halt 文件时 Dispatcher 的单测照常通过。

### KI-146 · Server：停掉后 `-wal`、`-shm` 留在原处，只拷 `vibench.sqlite` 的手工备份会丢最近的写入（2026-12-07 登记）

- **现象**：Server 换到 Bun 之后（2026-12-07 起 live 也是），停服后 `data/` 里的 `-wal` 不再清掉（演练里 66 KB）；Node 版停掉会清掉。
- **影响**：升级快照和异地备份用 `VACUUM INTO`，不受影响；停服后只复制库文件会丢数据。
- **现在的做法**：手工备份用 `VACUUM INTO`。可以让 Server 退出时 checkpoint。
- 依据：`私有归档·2026-12-07-rl-p4-drill.md`「交给协调者」2。

### KI-152 · 会话同步：Server 库和设备库都回退到同编号的两段历史，副本可能悄悄分叉（2026-12-10 登记，同日兜住冲突的那一种）

- **安排**：待用户安排
- **现象**：设备库和 Server 库各自被回退（恢复旧备份，或设备交替恢复两份分叉的备份），两边的变更编号被重新用，`reconcileSession`（`packages/sessions/src/device/sync.ts`）只凭单调的 `changeSeq` 判断谁新，没有分支号，相遇后部分帧被套在另一段历史上。**剩下的只有不冲突的那一种**（故障测试种子 1045）：两段历史在同一个编号上的 item 号相同、只有时间不同，部分帧照常落下，`seq` 之前的几条永远停在另一段历史的样子（时间对不上），代理不报错。现有字段（编号、item 号、ord、会话行的各计数）都认不出，`test/proxy-diverged.test.ts` 的 1045 用例钉着这个已知差别。
- **已兜住的一种**（rl-p6-ki152，决定 33）：部分帧里改动的 item 的 ord 或输入 ID 被副本里别的 item 占着（种子 1051，原来是唯一约束冲突、同步抛未捕获异常），代理在写之前认出，只把那条会话标丢失（同 `markLost`：只读、`dead`，等着的命令失败，用户收到 `ended` 和 `recovery_failed`），记一条 warn，回设备「不认识」让它停掉并 detach；别的会话照常同步。
- **影响**：要两边都回退（或设备交替恢复两份分叉的备份）才出现，日常发布和回滚不触发；剩下的那一种出现时是那条会话的时间线里几条条目的内容停在另一段历史，需要手动恢复。深跑（`VIBENCH_PROXY_SEEDS=60`）的第二组预期 59/60，只剩种子 1045。
- **处理方向**：要根治得给同步加分支号（协议改动：设备每次整条重推或启动后进入新历史时换一个分支令牌，两边不一致就整条重推）；协议 29 发布前不做（决定 33）。
- 依据：`kb/reviews/2026-12-10-rl-p6-rev3.md` 第 5 点；`tmp/2026-12-07-runtime-layering/rl-p6-a6/deep-faults-preexisting.md`；`私有归档·2026-12-10-rl-p6-ki152.md`。
### KI-156 · 测试：Server 的「删除 > 结束的会话」偶发失败（2026-12-11 登记）

- **安排**：待定（2026-12-11 登记）
- **现象**：`apps/server/test/issue-session-launch.test.ts`「删除 > 结束的会话」偶发失败，断言处 `commandsOf(...)` 是 `[]`。干净 clone 上用 `BUN_OPTIONS=--max-concurrency=1` 跑 3 次失败 1 次，单独跑能过。
- **同类**：`apps/server/test/push-hosted.test.ts`「主机身份换代」偶发失败（列表顺序不一样，单独重跑能过；`tmp/2026-12-11-coordinator/summaries/crd-10a-s6.md`）。
- **同类**：Server 的 `invariants-requests.test.ts`「原生回答带 answerDelivery」全量里失败过一次（期望 `pending`，实际 `failed`），单独跑两次都过，原因没查（2026-12-11）。`clear-device-token.test.ts` 全量里失败过一次（`unable to open database file`），单独重跑能过（`tmp/2026-12-11-coordinator/summaries/crd-10a-fix-s10.md`）。Web 故事 `IssueFormPage` 的 `ClaudeApiDraft` 全量里失败过一次（找不到 Provider 标签），单独重跑能过（`summaries/crd-10b-fix-b.md`）。
- **同类**：Web 故事 `coordinator-answer-panel` 的「退出登录清掉…」全量里失败过一次（`reading 'includes'`，没有堆栈），单独跑和再跑全量都过（`summaries/crd-direct-g8.md`）。
- **同类**：Server「排队时回答主会话的提问（B-5）」全量里失败过一次，没单独查（`summaries/crd-direct-fix-a.md`）。
- **同类**：`apps/web` 的 `test:stories`，机器负载 18 以上时 `coordinator-question-return`「手机上点开待答组的通知」、`coordinator-page-scroll`「全文独立滚动…」、`coordinator-step-detail`「固定后运行结束…」轮流失败。2026-12-16 交替跑 master 和取消发送的分支各 4 轮，master 失败 3 轮、分支失败 2 轮。原因没查。日志在 `tmp/2026-12-16-cancel-queued/ab-*.log`。2026-12-17 负载 12–18 时，同一文件的「进来时还等着的题，自己答完」在 master 和 T88 分支上都失败过。`CoordinatorQuota` 的「两种 Agent：停上去就开…」在全量里失败过一次，等面板关上超时，单独跑 3 次都过。
- **同类**：Web 浏览器测试 `coordinator-thread-follow.test.tsx`「贴底时窗口缩窄、变矮再还原：一直看得到最后一条」偶发失败。窗口缩到 1100×900 后，距底部应不超过 2 px，2026-12-15 实测 179 px，12-16 验证取消发送时实测 223 px，同一版代码在另一组通过。原因未查。日志见 `tmp/test-runs/stories-20261215-121321.log` 和 `tmp/2026-12-16-cancel-queued/test-runs/` 下的 `stories-20261216-172642.log`（失败）、`stories-20261216-172218.log`（通过）。
- **同类**：Dispatcher 的 `session-env.test.ts` 发布前全量里超过 5 秒一次，单跑 31 毫秒（`summaries/crd-release.md`）。
- **同类**：Server 的 Issue 附件并发测试期望一次 stat、观测到两次，全量里一次，单跑文件 11/11（`summaries/crd-att-core.md`）。
- **同类**：Server 的 `gateway.test.ts`「按时发 ping 的连接不会被断开」发布前全量里收到关闭码 1006 一次，单跑 43/43（`summaries/crd-release2.md`）。
- **同类**：Server 的 `agent-messages/replies.test.ts` 后台任务超时消息和 `background-timeout.txt` 快照对不上，全量里一次，单文件 13 项全过（`summaries/crd-hd-d1.md`）。
- **同类**：Web 故事 `IssuePage` 的 `DeleteReportedBatch` 全量里失败过一次（按 Escape 后「全部产物」仍在），单跑 1/1（`summaries/crd-hd-d7.md`）。Server 的 Coordinator inspect 超时、usage-limit 快照在负载下各失败过一次，单独重跑 14/14（`summaries/crd-hd-flaky.md`）。
- **影响**：只影响测试结果，会让开发任务收尾时的 `pnpm test --changed` 偶尔红一条。
- **处理方向**：看起来是 forget 命令在断言之前就被确认并删掉了（推断，未证实）。按 `kb/docs/testing.md`「修偶发失败」处理。
- **同类**（2026-12-13，解耦一期收尾）：全量里各失败过一次、再跑或单跑都过：Server 的 `old-sessions.test.ts:307`、`invariants-requests.test.ts:198`、`issue-session-rev5.test.ts:446`、`clear-device-token.test.ts:31`（SQLite 错误码 14，同时有多个 agent 在这台机器上跑测试时出现）；Web 故事 `MergeHoldingInfo` 和时间有关：数据在模块导入时按「10 分钟前」造好，导入后超过约 1 分钟才运行就显示「11 分钟」而失败（`tmp/2026-12-13-deck/summaries/dk-p1-a4b.md`）。
- **同类**（2026-12-16）：机器忙时（负载约 15 以上）Coordinator 包的 `clocks-together.property.test.ts` 会超过 5 秒，Web 故事 `CoordinatorMobile` 的 `CloseToWork`、`AccessLost`、`OldReply` 会等不到返回上一层或已读位置。`clocks-together` 和 `CloseToWork` 在 master 上同样失败过，另两条只在一个分支上见过，那个分支没改它们走到的产品代码。负载降下来后两边都全过（`tmp/2026-12-16-title-menu-config/mobile-runs.sh`）。Server 的 `issue-state.test.ts`「U10」全量里失败过一次（会话的 `updatedAt` 在两次读取之间晚了 14 毫秒），单跑 7/7。同日晚负载 20 到 37 时，`CloseToWork`、`OldReply` 和 `CoordinatorPages` 的 `CancelInSession`（等不到「已经收到，取消不了」）又各失败一次，只重跑这三条全过；`apps/web/test/coordinator-fake-contract.test.ts`「同批多个回复和明确链接的题」超过 5 秒一次，单跑 2.8 秒（`tmp/2026-12-16-topbar-fold/coordinator-stories.log`、`three.log`）。
- 依据：`tmp/2026-12-11-coordinator/summaries/crd-10a-s2.md`。

### KI-169 · Reporter：默认 Reporter 偶发漏交 `--summary`，回报应用了但 `summaryPath` 是空的（2026-12-14 登记）

- **安排**：处理 · 常规（2026-12-14 登记）
- **现象**：全量 e2e 里 S19 失败一次（7 次运行漏 1 次）：默认 Reporter 完成回合、回报已应用，却没交 `--summary`，`summaryPath` 为空。单独复跑 S19 通过。
- **影响**：偶发时用户看到的回报没有总结。e2e 测试要干等 180 秒才报错。
- **处理方向**：看 `apps/server/src/domain/issue-sessions/reporter.ts:305` 和 `packages/prompts/src/defaults/reporter.ts:31` 是否该在漏交时提示或重试；`reporter-scenarios.ts:82` 在回报已应用而 `summaryPath` 为空时立刻报出原因。全量 e2e 是在 `VIBENCH_E2E_REPORTER_MODEL` 设为 Sonnet 下跑的（只写在 `kb/docs/e2e-scenarios.md`，`apps/e2e/AGENTS.md` 讲默认模型的一段没提），没设变量时默认的 Haiku 没有完整跑过一次。
- 依据：`tmp/2026-12-14-known-issues/ki-p2-s19-summary-evidence.txt`、`summaries/ki-p2-review.md` F1、F4。

### KI-172 · 测试：`--quiet` 下 Server 包单 worker 要跑约 17 分钟，装不进 20 分钟时限（2026-12-14 调查）

- **安排**：处理 · 常规（2026-12-14 登记；用户决定改 `--quiet` 的 worker 数和撞时限的摘要，见 会话记录（私有归档 2026-12-14-known-issues.md））
- **现象**：`pnpm test --changed --quiet` 里 Server 一个包 16 到 18.5 分钟，次次如此，不是排队也不是偶然：`--quiet` 是包串行加 Server 单 worker，排队等锁不计入时限。20 分钟的限值是 2026-11-16 按「Server 3.5 分钟」定的。同样的 313 个文件，非 quiet 约 222 秒、quiet 约 1009 到 1114 秒。
- **处理**：`--quiet` 给 Server 2 个 worker（推算约 9 到 10 分钟、CPU 约 1.1 核，仍低于 1.8 核上限）；撞时限时摘要列出已通过和没跑完的包；`kb/docs/testing.md` 补「撞时限怎么办」。治本见 KI-174。撞时限摘要按日志文本推断，是尽力而为：复核（Astra）找到两种人为构造的反例会误判 ✓（普通输出里的 `Tests …` 加同前缀的 `Done`；同一个包第二轮的启动行被截断），平时不会出现，已写进 `kb/docs/testing.md`，没有再返工。
- 依据：`tmp/2026-12-14-known-issues/summaries/ki-test-timing.md`、`ki-test-timing/`。

### KI-174 · 测试：Server 启动会话的固定等待已减少，三个代表文件仍超过 5 秒（2026-12-14 登记）

- **根因**：副本变化通知可能先于业务事件提交，等待者要到下一次 100 ms 轮询才读到结果。另一些测试先等 HTTP 启动答复，之后才让假设备报告已启动，每次耗尽 500 ms 时限。
- **现状**：事件提交后按会话唤醒，正常启动测试让设备先答复。T98 删减后在同机逐文件测量，`session-create` 13.89 → 5.76 秒、`agent-api` 39.32 → 5.44 秒、`session-flow` 12.09 → 5.85 秒。
- **剩余**：三个文件仍超出单文件 5 秒目标。保留专测超时和启动中状态的用例，后续分析其余开销。整包耗时及 `--quiet` 时限余量（KI-172）尚未复测。

### KI-173 · 联调：`pnpm stack` 没有推送接收端的开关，验证 Web Push 只能用 preload 绕过（2026-12-14 登记）

- **安排**：待用户安排（2026-12-14 登记）
- **现象**：stack 会去掉子进程的 `VIBENCH_*`，Server 的 Web Push 没法交给 e2e 的 `PushSink`。11b 的走查用 `BUN_OPTIONS=--preload` 只给 Server 进程加载 `push-hook.ts` 才做到。
- **处理方向**：给 `pnpm stack up` 加一个把 Server 的推送交给 `PushSink` 的开关，加一条查看已收通知的命令。
- 依据：`tmp/2026-12-14-known-issues/summaries/ki-p7-push.md`「走查（独立 stack）」。

### KI-177 · Codex：配置里没有两项设置的机器上，Issue 的提问不会变成提问卡片（2026-12-14 登记）

- **安排**：待用户安排（2026-12-14 登记）
- **现象**：Codex 0.177.4 在没有 `developer_instructions`（要求同步 `request_user_input`）和 `default_mode_request_user_input = true` 的配置下，提问只发一条异步 `agentMessage`，没有阻塞请求，回合随即结束。Atlas 用的是用户真实配置，所以不受影响；子设备（node）或别的机器的 Codex 配置里没有这两项时，Codex 的 Issue 看不到提问卡片，也不会显示等你回答。
- **处理方向**：先看 node 和 Orbit 的 Codex 配置是否有这两项；要么在 Dispatcher 起 Codex 时显式传这两项，要么把这个前置条件写进 `kb/docs/multi-device.md`。
- 依据：`tmp/2026-12-14-released-questions/summaries/rq-p0-probe.md`「交给协调者」第 1 条（1 次实测）。

### KI-178 · Reporter：「提问、中间回合、补答」这条路上，补答的回合没有回报（2026-12-14 登记）

- **安排**：待用户安排（2026-12-14 登记）
- **现象**：提问挂着（含释放后 detached）期间用户发了别的消息、那一回合跑完，之后补答：补答的回合不触发 Reporter，Issue 补答后只是回合结束的关注，没有整理好的回报。原因是 `apps/server/src/domain/issue-sessions/reporter.ts:87` 的 `turnHasTools` 只数上一个 `turn_end` 之后的工具调用，`AskUserQuestion` 在更早的回合里。没有中间回合的补答有回报。提问挂着期间的普通回合不触发 Reporter 是 plan 接受的取舍，这条是补答回合也没有。
- **处理方向**：`turnHasTools` 把补答所对应的提问之后的整段都算上，或让补答的回合直接算有工具；改前先看 Reporter 触发条件的其他调用方。
- 依据：`tmp/2026-12-14-released-questions/summaries/rq-p3-verify.md`「发现」第 4 条（Q1、Q5 两次）。

## Agent 验证与技术验证

处理 2 项 · 暂缓 0 项 · 待用户安排 1 项。

### KI-95 · Agent 验证：Claude 的自我验证报告会把没有核实的检查写成满足

- 安排：处理 · 常规（2026-10-27 新发现）
- 记录：2026-10-27 自我验证的实机复验（T6 总结（私有归档 2026-10-27-sa-accept.md）「R2 报告质量」）。默认提示词加了交付清单之后，漏交的问题没有再出现，Codex 的 3 份报告也都合格。
- 现象：Claude 的两次自我验证结论碰巧是对的，交付物和功能都没问题，但报告里有没做过的检查：
  - 把「只在指定目录里工作」写成满足，实际上它自己往仓库的 `tmp/` 里写了报告和截图；
  - 生成的 `calculation.txt` 写完就提交，没有重新打开看过；
  - 报告写着执行过 `agent-browser get title`，原生记录里没有这次调用。
  用户看到 pass 和逐条的依据，会以为每一条都查过。那次 stack 里的 Claude 用的是 `claude-sonnet-5`、effort high。独立验证会话（两种 Agent）在证据不足时都如实判了 fail。
- 处理方向：接力会话（`plans/2026-10-26-follow-up-sessions.md`）上线后，新 Issue 默认勾选验证，由独立的验证会话判定，自我验证只在 Code Review 和验证都不勾时才用，这个问题的影响面小了。剩下的可以考虑计划「风险与待定」里写明这次不做的一件事：提交时由 CLI 列出报告里提到、但会话没打开过的文件。也值得对照一次 Opus 的表现。

### KI-138 · 提示词：Issue 没有 plan 时，验证和返工的提示词里 plan 那一句渲染得不通

- 安排：待用户安排（2026-11-18 新登记，用户要求记录）
- 记录：术语改名的走查（`tmp/2026-11-18-verification-rename/summary-vr-accept.md`「其他发现」第 2 条）。改名之前就是这样。
- 现象：验证模板写的是 `Latest plan: {{planVersion}}.`，没有 plan 时变量取 `NONE = 'None.'`（`packages/prompts/src/render.ts` 12 行），渲染成 `Latest plan: None..`，多一个句号。返工模板在没有 plan 时渲染成 `Latest plan, if the issue has one: .`，冒号后面是空的。
- 影响：只是发给 Agent 的文字不通顺，走查里 Agent 都读懂了，没有看到它因此做错。
- 处理方向：`NONE` 去掉自带的句号，或模板里这一句在没有 plan 时整句不出现；两个模板一起改，重新生成 agent-messages 快照，同一个提交里改 `kb/docs/agent-messages.md`。

### KI-11 · Claude Code：一部分依赖的行为没有测试守着，升级后变了不会被发现

- 安排：处理 · 常规
- 记录：2026-09-29（整理 `kb/docs/claude-code-behavior.md` 时发现）
- 那份文档的清单有 59 条，其中 22 条只观察到过或只有 SDK 的说明。升级 Claude Code 后跑完三组真实 claude 测试，这 22 条仍然确认不了。M3 会直接建在其中一条上：side 会话里没有 MCP 工具（J2）。另有几条设计依赖从来没有确认过：以不同的权限模式恢复会话、未登录以外的出错形式。全部列在文档第 3 节。
- 2026-09-29 已补上 E7、E10、E11、D1、D4，E12（挂起 1 小时、4 小时）由单独的长挂起检查实测（`私有归档·2026-09-29-m2-pretests.md`）。同一天把"用户消息里的斜杠命令"补进二进制检查（B3），并新增有检查守着的 A9（项目的 AGENTS.md）、A10（项目和用户的 skill）。
- `experiments/` 里技术验证的脚本运行的是 SDK 自带的 claude（锁定在 2.1.283），不是 `PATH` 里的，不能用来复查升级后的版本（`experiments/AGENTS.md` 开头已写明）。
- 处理方向：M3 动工前把 J2 加进 `apps/dispatcher/test/sdk-driver.real.test.ts`；"以不同的权限模式恢复会话"（执行会话以最大权限恢复、规划会话以 plan mode 恢复）目前只有 Server 的测试守着发出的 `planMode`，claude 恢复后的权限模式还没有对着真实 claude 测，下次动恢复时补；其余条目在依赖它们的功能动工时补。补上一条就从文档第 3 节移走。
