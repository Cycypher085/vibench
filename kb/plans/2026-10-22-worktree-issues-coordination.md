---
created: 2026-10-22
tags:
  - worktree
  - merge
  - coordination
---

# worktree Issue：执行协调记录

本文由 Claude coordinator 编写，主计划是 [worktree Issue：隔离执行、合并与回收](2026-10-22-worktree-issues.md)（下称"主计划"）。coordinator 只拆分、派发、审阅、维护共享文件，不写代码，也不运行应用。所有任务都在当前 checkout（`/Users/alice/Code/vibench`，master）上做，不建 worktree，不建分支，不发布 live。

下表"决策者"一栏写 coordinator 的，都没有经过用户确认。执行者不同意的，写进自己总结的「交给 coordinator」。

## 决定

| 问题 | 决定 | 决策者 |
|---|---|---|
| 产品范围和行为 | 按主计划的 PRD，不重开讨论 | 用户（PRD 已确认） |
| Tech Design | 按主计划。实现时发现做不到、或者与 PRD 冲突，停下来告诉 coordinator，不悄悄偏离。措辞（系统说明、默认合并提示词）可以随实现调整 | coordinator |
| 执行者类型 | 全部用 Claude Code，默认模型和 effort（`--kind claude -- --dangerously-skip-permissions`），包括返工和接手 | 用户（2026-10-22：「全部让 claude 来工作」） |
| 拆分 | 按接口两侧一起改来拆：协议和 Dispatcher 一个任务；HTTP 契约和 Server 数据层一个任务；Server 的启动、合并、结束三段各一个任务；Web 三个任务；最后实机验收。见「任务」 | coordinator |
| 并行 | 按目录并行，同一个 checkout：R ∥ P ∥ H；H 签收后 Web 线（W1 → W2 → W3，只改 `apps/web`）和 Server 线（S1 → S2 → S3，不碰 `apps/web`）同时做。同一条线里一项签收后再派下一项 | 用户（2026-10-22） |
| 顺序 | R ∥ P ∥ H → S1（等 P、H）→ S2 → S3；W1 → W2 → W3 在 H 签收后开始；全部签收后 V。S3 还要等 R 的结论 | coordinator：S1 要用 P 的协议类型和 H 的表；Web 只依赖 H 定好的 `packages/http`，用 FakeServer 开发，不需要 Server 的实现 |
| 迁移 | H 一次做完主计划「数据变动」里的全部表和列（`issue_worktrees`、`prompts`、`sessions.phase`），一个迁移。后面的任务发现要改，就加一个新迁移，不改 H 的迁移 | coordinator：迁移一旦在 dev 上执行过，就不能再改 |
| 协议版本 | 只在 P 升到 8。后面的任务要加字段，就加进 v8，不再升版本，单独提交 | coordinator：v8 没有发布到 live，dev 的 Server 和 Dispatcher 来自同一个 checkout |
| `packages/http` | H 定下整个功能要用的全部类型：主计划「数据变动」里的字段和新类型，以及新接口的请求和响应（合并、预览、刷新、重建、回收、提示词、结束请求的 `acknowledgeUnmerged`），照包里现有的写法。后面的 Server 任务只加**可选字段或新类型**，单独提交；要改已有的，先告诉 coordinator | coordinator：Web 线照 H 的契约和 Server 线同时做，契约中途变了两边就会对不上 |
| H 对 `apps/web` 的改动 | 为了全仓 typecheck 通过，H 可以顺带改 `apps/web` 的 API client 类型和 FakeServer 的数据（只补字段和默认值），不做界面 | coordinator |
| 文档 | 模块文档和代码放在同一个提交里：<br>• P：`kb/docs/dispatcher-protocol.md`（协议 v8 一节，重写「读文件与 worktree」）、`kb/docs/worktrunk.md` 开头的说明、`apps/dispatcher/AGENTS.md`（如有需要）。<br>• H、S1、S2、S3：`kb/docs/server-api.md` 中各自的部分。<br>• W1–W3：`kb/docs/storybook.md`（新故事和 FakeServer 能力）。<br>• 加了联调场景的，同步 `kb/docs/e2e-scenarios.md`。<br>根 `AGENTS.md`（「用户写的内容原样发送」两项、worktrunk 那条索引）、`kb/known-issues.md`（删 KI-16.1）归 coordinator | coordinator |
| 真实 claude | 开发任务（P、H、S1–S3、W1–W3）不跑真实的 claude，不在 dev 的真实项目上建 worktree Issue。真实运行只在 R 的实测和 V、Q 的验收里 | coordinator：dev 的 Dispatcher 一建 worktree 就落在真实的 `~/.vibench/worktrees` 和真实仓库里 |
| R 实测失败 | Claude 或 Codex 在删除、原路径重建 worktree 后不能恢复会话：R 写进笔记，coordinator 问用户，S3 等用户决定再派 | 主计划「风险与待定」 |
| R 的结论：恢复 | Claude 和 Codex 在删除、原路径重建 worktree 后都能恢复会话（R 笔记第 4 节）。S3 按主计划做，不需要问用户 | coordinator（依据 R 的实测） |
| R 第 1 条：`wouldConflict` | `worktree.status` 先确认任务分支和目标分支都存在；有一个不存在时 `wouldConflict`、`ahead`、`behind`、`integrated`、`head` 都为 null。两个都在时 `merge-tree` 退出 0 不冲突、1 冲突，其他按 `git_failed`。已在 P 进行中告诉 P | coordinator |
| R 第 2 条：暂存区挡住合并 | 项目目录里**已暂存**的改动即使不重叠也会让 `merge --no-ff` 失败，默认提示词已经要求 Agent 停下来问，流程不改。主计划「风险与待定」补上这一点；V 造"不重叠的改动"时用未暂存的改动 | coordinator |
| R 第 3 条：默认合并提示词 | S2 的默认提示词：合并命令用 `git -C {{projectPath}} merge --no-ff --no-edit {{branch}}`；第 4 步用 `git merge-base --is-ancestor {{target}} HEAD` 判断目标分支有没有动 | coordinator |
| R 第 4 条：目录缺失时拒绝恢复 | S3 的 `requireUsable` 在 `state === 'missing'` 时拒绝（`recycledAt` 有值而 Issue 未结束，或最近一次观测 `exists === false`），错误码 `worktree_missing`。Codex 在 cwd 不存在时照样能 `thread/resume`，只能由 Server 拦 | coordinator |
| R 第 5 条：合并后"落后 1" | W2 的 `WorktreeCard`：`integrated` 时不显示落后数（`--no-ff` 的合并提交本身让目标分支领先 1） | coordinator |
| R 第 6 条：会话记录保留期 | Claude Code 按 `cleanupPeriodDays` 删除旧记录，超过期限重新打开的 Issue 恢复不了会话。写进主计划「风险与待定」，不在本期处理；收尾时再看要不要进 known-issues | coordinator |
| H 与主计划不同的地方 | 认可 H 总结「自己的决定」1–7：`IssueWorktree` 多 `baseCommit`、`deviceId`；观测值的 null 规则照 P 的协议；`state` 推导里已结束的 Issue 只有 `recycled`/`recycle_failed`/`recycling`，`recycling` 的条件是 `problem.action` 不是 `recycle`；提示词接口的响应形状。以 `私有归档·2026-10-22-worktree-h.md` 和代码为准 | coordinator |
| P 与主计划不同的地方 | 认可 P 总结「自己做的决定」1–11（`私有归档·2026-10-22-worktree-p.md`）：`dirty` 跟目录走，`head`/`ahead`/`behind`/`wouldConflict`/`integrated` 跟两个分支走；`base` 必须是有提交的本地分支；restore 可重复调用；remove 遇到不是本仓库 worktree 的路径报 `path_occupied` 等 | coordinator |
| `worktree.create` 的回执丢失（P 交出） | 不做自动收回。S1 给 `worktree_branch_exists` 的启动错误写清楚：分支 `vibench/<issueId>` 已存在；如果是上次启动中断留下的，在终端里删掉这个分支和对应目录后再启动。收尾时写进 `kb/known-issues.md` | coordinator：worktree 命令很快，回执丢失少见；收回逻辑要区分"自己建的"和"用户建的"，PRD 要求后者报错 |
| 重建后的 `baseCommit`（P 交出） | S3 只在 `worktree.create` 返回 `createdBranch: true` 时更新 `baseCommit`，沿用已有分支时保留原值 | coordinator：否则合并后再重建，卡片会显示"无新提交"而不是"已合并" |
| S1 与主计划不同的地方 | 认可 S1 总结里的决定（`私有归档·2026-10-22-worktree-s1.md`）：新增 409 `no_worktree`（刷新没有 worktree 的 Issue）；启动时的设备限制只在要新建 worktree 时生效；查看失败不覆盖回收、重建留下的 `problem`；草稿一旦有了 worktree（或正在建）就不能改回主分支 | coordinator |
| W1 与主计划不同的地方 | 认可 W1 总结里的决定（`私有归档·2026-10-22-worktree-w1.md`）：接替的会话是合并时，旧会话下的交接说明写"开始合并"；锁住的旧草稿（worktree 加子设备）在表单里不能保存；操作区和看板上的启动失败也显示原因 | coordinator |
| S2 与主计划不同的地方 | 认可 S2 总结里的决定（`私有归档·2026-10-22-worktree-s2.md`）：新错误码 `issue_not_mergeable`（有 worktree 但从没启动过）；确认打断后被停的回合记为打断；`requireUsable` 已由 S2 加上（不带 tx），S3 直接调用；提示词预览和保存做同样的校验 | coordinator |
| `apps/server/AGENTS.md` 目录表 | S3 在自己的提交里补上 `worktrees.ts`、`prompts.ts` 两项 | coordinator：模块文档和代码同提交 |
| S3 与主计划不同的地方 | 认可 S3 总结里的决定（`私有归档·2026-10-22-worktree-s3.md`）：重试遇到目录不在返回 `startError`；执行 plan、额度用完后的继续也检查目录；重新打开后的重建排在回收之后；新错误码 `worktree_busy`、`issue_not_ended`。已告诉 W2 | coordinator |
| known-issues 候选 | 收尾时写进 `kb/known-issues.md`：`worktree.create` 回执丢失后一直报分支已存在（P）；Dispatcher 重启后的自动恢复被 `worktree_missing` 拒绝时只写日志，会话停在中断、没有关注（S3）；回收超时后重试，卡片上看不到第一次复制 `tmp/` 的位置（S3） | coordinator |
| 实机验收的拆分 | 拆成 V（worktree 的 PRD 验收项）和 Q（`acceptance.md` 的合并前全量走查加 `pnpm e2e`），W3 签收后同时派，各用自己的 stack state 和浏览器 session。都不改产品代码，缺陷由 coordinator 派原任务的 agent 修 | coordinator：两件都要真实 claude、都很长，放一个 agent 里 context 不够；stack 端口由系统分配，可以并行 |
| W2 与主计划不同的地方 | 认可 W2 总结里的决定（`私有归档·2026-10-22-worktree-w2.md`）：标记多了「回收中」「使用中」「未创建」，「还没有新提交」和「已合并」分开；合并弹层没有 preset 下拉；Agent 工作时「重建」置灰。手机 Issue 页本来没有验收、取消入口，结束提醒只在 Workbench，这一期不新加，收尾时问用户 | coordinator |
| V、Q 的派发时机 | 10 月 23 日 07:00 派。W3 签收时 Claude 的 5 小时额度只剩 5% | 用户（2026-10-22：2 点电脑在休息，改到 07:00） |
| W3 与主计划不同的地方 | 认可 W3 总结里的决定（`私有归档·2026-10-22-worktree-w3.md`）：编辑和预览分两个 Tab；空内容和未知变量由页面先拦，Server 的 400 也能显示；预览可选的 Issue 来自 Workbench 列表（未结束和 14 天内结束的） | coordinator |
| Q 交出的旧问题 | Codex 联调 C1、C3 还按 `26a4e3a` 之前的自动恢复在等，`acceptance.md` 第 10、16、17 步和文案也过时：都只是测试和文档，交回 Q 改掉并真实复跑 C1、C3。浏览器前进回到提问 Issue 时卡片停在第 1 题：没查清，收尾时记进 known-issues | coordinator：Q 已在仓库外验证改法；留着会让以后每次验收都撞上同一个失败 |
| V 交出的 4 个问题（`私有归档·2026-10-22-worktree-v.md`） | 全部要修，交回原任务的 agent，三处同时改（文件互不重叠），都签收后 V 复验：<br>• **V-1 → W1**：`SessionConfiguration.tsx` 按 `systemAppend` 有没有值判断子设备，worktree 会话被显示成"运行在子设备"、按钮叫"子设备说明"。改成按设备判断主/子设备，说明按种类命名（worktree 说明 / 子设备说明），加故事和断言。<br>• **V-2、V-4 → S2**：默认合并提示词写明：对项目目录的操作一律 `git -C {{projectPath}}`，不 cd 进项目目录；合并之后的工作回到这个 worktree、在任务分支上提交。第 4 步的检查改成不依赖当前目录（如 `git merge-base --is-ancestor {{target}} {{branch}}`）。S2 同步改 Server 的样本和 Web 假 Server 里的模板（`apps/web/src/storybook/fake-server/worktrees.ts`，只改模板），跑 `apps/web/test/fake-worktree.test.ts`。<br>• **V-3 → Q**：`apps/e2e/src/transcript-check.ts` 把合并会话当成执行 plan 的会话核对。改成认出 `phase: 'merge'` 的会话，第一条消息按合并提示词（`origin: merge`）核对；用 V 归档的日志离线重新核对，结果应全部通过 | coordinator：V-2 是"Agent 跑到 worktree 外面"这条风险的实际发生，合并之后用户继续发的消息都进合并会话，必须在提示词里写死 |
| worktree 系统说明的例外 | `composeWorktreeAppend` 的 "Do not modify it unless you are told to" 收紧成只有合并那一步可以改项目目录，交给 S2（V 的建议） | coordinator：V-2 里 Agent 自己跑去项目目录提交，宽松的例外给了它余地 |
| 本记录与主计划冲突时 | 以本记录的「决定」为准 | coordinator |
| 总的 session 总结 | coordinator 收尾时写；每个任务另写自己的总结 | coordinator |

## 所有执行者先读

根 `AGENTS.md`、本记录、主计划全文。

- R 再读 `kb/docs/claude-safety.md`、`apps/dispatcher/AGENTS.md`「Codex」、`apps/dispatcher/scripts/codex-real.ts`、`apps/dispatcher/src/agents/claude/proxy.ts`。
- P 再读 `apps/dispatcher/AGENTS.md`、`kb/docs/dispatcher-protocol.md`、`kb/docs/worktrunk.md`。
- H、S1、S2、S3 再读 `apps/server/AGENTS.md`（改表之前读「迁移」）、`kb/docs/server-api.md`、`kb/docs/dispatcher-protocol.md`。
- W1、W2、W3 再读 `apps/web/AGENTS.md`、`apps/web/DESIGN.md`、`kb/docs/storybook.md`。
- V、Q 读 `kb/docs/acceptance.md`、`kb/docs/stack.md`、`kb/docs/claude-safety.md`。
- 每个任务读它依赖的任务的总结（R 的笔记 `kb/notes/2026-10-22-worktree-spike.md`，其余是 `私有归档·2026-10-22-worktree-<任务>.md`），尤其是其中「交给后面任务的实际接口」。

## 共同约束

- **只做分派给你的任务**：不开始下一项，不改本记录。
  - 原因：后一项要照前一项审过的实际结果来写。
- **不开辅助 tab，不派子 agent**：需要新的上下文就回报 coordinator，由 coordinator 派。
  - 原因：你自己开的 tab，coordinator 跟踪不到。
- **只提交自己改的文件**：先 `git add <自己的文件>`，再用 `git commit -m ... -- <自己的文件>` 提交，提交前看 `git diff --cached --stat`。不用 `git add .`、`git add -A`、不带路径的 `git commit`。
  - 原因：可能有两个 agent 同时在这个 checkout 里工作，coordinator 也会在这里提交记录。不带路径提交会把对方暂存的文件一起提交。也不要还原别人的内容。
- **不改写已有的提交**：不用 `git commit --amend`、`git rebase`、`git reset`，也不用 `git update-ref` 改 master。提交错了就再加一个提交来修正。
  - 原因：coordinator 和别的 agent 随时可能在你之后提交，改写会吞掉别人的提交。
- **并行期间不修别人的文件**：全仓 `pnpm typecheck` 或测试因为对方没做完的文件失败时，不要去改它。先跑自己包里的 typecheck 和测试，过一会儿再跑全仓的；还是失败就写进总结，交给 coordinator。
- **共享文件归 coordinator**：根 `AGENTS.md`、主计划和本记录、`kb/known-issues.md`、`kb/next-up.md`、`kb/todo.md`。要改的内容写进总结的「交给 coordinator」。范围外发现的问题也写在那里，不要去修别人负责的目录。
- **`packages/protocol`、`packages/http` 和根目录配置文件**的改动各自单独提交，提交说明写明原因（根 AGENTS.md 规定）。改协议的顺序：示例消息和测试 → zod → `pnpm gen:schema`。
- **数据和逻辑先写行为测试，再写实现**，保留"先红后绿"的证据：命令、退出码、失败和通过的数量。界面用故事加断言验收。不主动跑 formatter 或 lint。
- **cc-format 钩子会重排整个文件**：Edit/Write 之后 cc-format 会格式化整个文件。改 `schema.ts`、`workbench.ts`、`migration.test.ts` 这类紧凑写法的已有文件时，用 Edit 改一行会带出上百行的格式改动。改完先看 `git diff --stat`；格式改动明显多于实际改动时，改用脚本修改这个文件（H 的做法，见 `tmp/2026-10-22-worktree-issues/h/edit-*.py`），让提交里只有实际改动。新文件照常用 Write。
- **测试不碰真实的仓库和用户目录**：git 的测试在临时目录里建仓库；`worktree_root`、`state_dir`、HOME 一律用临时目录。
  - 原因：dev 的 Dispatcher 正在用 `~/.vibench/`，用户的项目仓库是真实的。
- **dev 组**（正在运行，4629 控制端口）：
  - 不停 `server`、`web`、`storybook`，不 `down`，不碰 live（`pnpm live` 一律不用）。
  - dev 的 Server 一改代码就自动重启，执行新迁移，所以 Server 代码不要长时间停在跑不起来的状态。迁移严格按 `apps/server/AGENTS.md`「迁移」：先对拷贝生成，再对 `data/dev.sqlite` 的拷贝演练，最后才放进 `drizzle/`。
  - Server 运行在 Node 的类型剥离上，不能用构造器参数属性、`enum`、`namespace`，写了就会让 dev 的 Server 停掉。发现 dev 的 `server` 已经停止（`process list` 里是 Completed），修好后用 `process-compose process start server` 恢复，写进总结。
  - 改了 Dispatcher 或协议之后可以 `process-compose process restart dispatcher`（根 AGENTS.md 的常规做法）。重启会结束所有 claude 进程，重启前看一眼 dev 有没有运行中的会话，写进总结。
  - Storybook 用正在运行的共享实例（`http://127.0.0.1:4610`），不要停它；它卡住时 `process-compose process restart storybook`。
- **Claude 的进程一律走代理**（`kb/docs/claude-safety.md`）：只有 R 和 V 跑真实的 claude。R 直接用 claude CLI 时见 R 一节；V 经过 `pnpm stack` 的 Dispatcher。
- **复杂操作先写成脚本再执行**：脚本和证据放在 `tmp/2026-10-22-worktree-issues/<任务>/`，不在命令行里塞大段内联代码。
- **截图验收和真实走查之前，先跑 `agent-inspect-session.sh` 看 context 占用**：做了开发的执行者准备做实机验收时，如果超过 40%，回报 coordinator，由 coordinator 换新 tab，不要自己开。Storybook 的故事截图不算实机验收，照常做。V 本来就是新的上下文，不受 40% 的限制，快用完时先把进度写进总结再告诉 coordinator。
- **释放自己启动的资源**：`pnpm stack`、额外的 Storybook、浏览器会话、临时仓库。浏览器用 `mac-dev-cleanup --only browser --min-age 2`，不要清别人的。
- **不读 `.live/` 里的敏感文件，不读 `.env`**（env 文件一律用 envops），不用 `git clean -x/-X`、`git stash --all`，不跑 docker，不 push，不 merge。

## 交付物

- **提交**：代码、测试和对应的模块文档在同一个提交里；`packages/protocol`、`packages/http` 单独提交。
- **总结**：`私有归档·2026-10-22-worktree-<任务>.md`（R 的是笔记 `kb/notes/2026-10-22-worktree-spike.md`），和代码一起提交。包括：
  - 做了什么、提交列表。
  - 先红后绿的证据和测试数量（命令、退出码、通过/失败数）。
  - 自己做的决定，以及和主计划不一样的地方。
  - 没有验证的项。
  - 交给后面任务的实际接口（函数名、字段、错误码、FakeServer 的能力）。
  - 交给 coordinator：要写进共享文件的内容、对本记录决定的异议、范围外发现的问题。
- **证据**：脚本、日志、截图放在 `tmp/2026-10-22-worktree-issues/<任务>/`。
- **tab 里的最后回复**：提交 hash 和总结路径。

## 任务

| 任务 | Agent 名 | 类型 | 依赖 | 范围 | 验证方式 |
|---|---|---|---|---|---|
| R | wt-r-spike | Claude Code | 无 | 主计划步骤 0 | 实验脚本和原始输出，结论写成笔记 |
| P | wt-p-dispatcher | Claude Code | 无（和 R 并行） | 步骤 1、2 | 协议测试；Dispatcher 用真实 git 的测试先红后绿；全仓 typecheck；`pnpm build` 成功；dev 的 Dispatcher 重启后在线 |
| H | wt-h-data | Claude Code | 无（和 P、R 并行） | 步骤 3、4 | `state` 推导等行为测试先红后绿；迁移测试和 dev 库拷贝演练；Server 全量测试；全仓 typecheck |
| S1 | wt-s1-start | Claude Code | P、H 签收 | 步骤 5 | 行为测试先红后绿；Server 全量；全仓 typecheck |
| S2 | wt-s2-merge | Claude Code | S1 签收 | 步骤 6 | 同上，执行 plan 的原有测试不改断言 |
| S3 | wt-s3-end | Claude Code | S2 签收、R 的结论 | 步骤 7 | 同上 |
| W1 | wt-w1-base | Claude Code | H 签收 | 步骤 8 | 故事断言；Web 全量测试；全仓 typecheck；故事截图 |
| W2 | wt-w2-worktree | Claude Code | W1 签收 | 步骤 9 | 同上 |
| W3 | wt-w3-prompts | Claude Code | W2 签收 | 步骤 10 | 同上 |
| V | wt-v-accept | Claude Code | 全部签收 | 步骤 12：PRD 验收标准的实机部分 | 每项的实机证据和已查看的截图；`check-transcripts` |
| Q | wt-q-walkthrough | Claude Code | 全部签收（和 V 并行，不改代码） | 根 AGENTS.md 要求的合并前真实走查：`kb/docs/acceptance.md` 全部步骤和 `pnpm e2e` | 走查结论表、截图、`check-transcripts`、e2e 输出 |

### R：实测（步骤 0）

**目标**：在 S3 依赖之前，确认删除、原路径重建 worktree 后 claude 和 codex 都能恢复会话；确认默认合并提示词里的 git 命令得到 PRD 要的历史。不改仓库里的代码。

**范围**：

1. **Claude 的恢复**：
   - 临时仓库建在 vibench checkout **之外**（例如 `$TMPDIR/vibench-wt-spike-*/`），否则 claude 会读到 vibench 的 `AGENTS.md`/`CLAUDE.md`。
   - `git worktree add -b` 建 worktree，在里面跑一个 claude 回合：告诉它一个暗号，让它改一个文件并提交，记下 session id。
   - 删掉 worktree（分别试 `git worktree remove --force`，以及直接删目录再 `git worktree prune`），在原路径重建：分支还在时 `git worktree add <path> <branch>`；再试一次分支被删、从目标分支 `-b` 新建同名分支的情况。
   - 在重建的目录里 `claude --resume <id>`，问它暗号，确认上下文还在。
   - 说明 Dispatcher 用的 Agent SDK `resume` 是否读同一份记录（`~/.claude/projects/<cwd 编码>/`），给出依据。
   - **安全**：每次起 claude 之前确认 `~/.halt.claude` 不存在；代理变量和 `apps/dispatcher/src/agents/claude/proxy.ts` 一致（HTTP_PROXY、HTTPS_PROXY 及小写设为 Dispatcher 的代理，默认 `http://127.0.0.1:7897`；NO_PROXY、ALL_PROXY 及小写清空）。不起不带代理的 claude。
   - 结束时删掉临时仓库，以及这次在 `~/.claude/projects/` 下新产生的记录目录（只删自己产生的，路径写进笔记）。
2. **Codex 的恢复**：照 `codex-real.ts` 用临时 `CODEX_HOME`（符号链接复用登录），`codex app-server` 的 `thread/start` 以 worktree 为 cwd 跑一个回合；删除并原路径重建后，换一个新的 app-server 进程 `thread/resume`，问暗号。Codex 周额度不多，回合数尽量少；额度不够就写成未验证。
3. **合并的 git 流程**：在临时仓库里手动走一遍默认合并提示词的命令：
   - 任务分支 2–3 个提交，目标分支另有不重叠的新提交。
   - worktree 里 `git rebase <target>`；项目目录有不重叠的未提交改动时 `git -C <project> merge --no-ff <branch>`。
   - 确认：任务分支的每个提交都在目标分支的历史里，有一个合并提交，项目目录的未提交改动原样保留。
   - 再试项目目录有**重叠**的未提交改动时，`git merge` 拒绝的输出。
   - 顺带确认 `worktree.status` 要用的几条命令在合并前后的结果：`rev-list --left-right --count`、`merge-tree --write-tree`（冲突和不冲突时的退出码）、`merge-base --is-ancestor`，以及本机 git 版本。
4. **笔记** `kb/notes/2026-10-22-worktree-spike.md`：按上面三项逐项写结论和证据路径。最后一节「对主计划的影响」逐条写：哪个风险已经排除；哪一条需要改主计划、怎么改；哪一条仍然没有验证。

**不做**：改仓库里的代码和文档（笔记除外）；动 dev 组；在真实项目或 `~/.vibench/worktrees` 下建 worktree。

**完成标准**：笔记写完并提交（只提交这篇笔记，R 不另写 私有会话归档 总结）；原始输出和脚本在 `tmp/2026-10-22-worktree-issues/r/`；临时仓库和临时记录清理掉。Claude 或 Codex 恢复失败时，在笔记里写清楚，最后回复里明确说"恢复失败"。

### P：协议 v8 与 Dispatcher（步骤 1、2）

**范围**：

- **协议**（单独提交）：按主计划「协议」一节。`PROTOCOL_VERSION = 8`；重写 `worktree.create`、`worktree.remove`，新增 `worktree.status`；`WorktreeObservation` 的结构（不含 `checkedAt`）定义在协议里；新错误码加进 `ERROR_CODES`。每个命令加 `fixtures/valid` 示例，非法形状加 `fixtures/invalid` 示例，然后 `pnpm gen:schema`。
- **Dispatcher**：按主计划「Dispatcher」一节改写 `src/commands/worktree.ts`，`src/dispatcher.ts` 接上三个命令。全部用 `src/git.ts` 的 `git()`。
- **测试**：在临时目录里用真实的 git 建仓库，覆盖主计划「测试与验证」里 Dispatcher 的部分：第 1、5、6、14、15、16、17 行。包括 detached HEAD、分支已存在、路径占用、ahead/behind/dirty/wouldConflict/integrated 各一种仓库状态、`tmp/` 复制且不复制 `node_modules/`、目标已存在的文件不覆盖、目录被手动删除后 restore 在原路径重建。
- **文档**：`kb/docs/dispatcher-protocol.md` 加「协议 v8：worktree」，重写「读文件与 worktree」；`kb/docs/worktrunk.md` 开头写明 Vibench 不依赖 wt、它建的是标准 git worktree、终端里可以用 wt 接手，本文留作终端使用和以后初始化阶段的参考。

**dev 的切换**：
- 改 `PROTOCOL_VERSION` 后，dev 的 Server 自动重启成 v8，dev 的 Dispatcher 会掉线，直到重启它。所以版本号放在最后改，改完尽快 `process-compose process restart dispatcher`，确认它重新在线。
- 子设备 Orbit 从 dev 下载 Dispatcher 二进制自动升级（`kb/docs/multi-device.md`）。提交后 `pnpm build`，让 dev 提供的二进制也是 v8。Orbit 在线时，看它能不能自己升级回来（`GET /api/devices`）；不在线就写明没有观察。

**不做**：Server 侧对这些命令的使用（S1–S3）；改 Server 的 fake dispatcher 以外的 Server 代码。fake dispatcher 如果因为协议变化需要调整，可以只做让 Server 现有测试通过的最小改动。

**完成标准**：
- 协议包的测试通过，`pnpm gen:schema` 的产物已提交。
- Dispatcher 的新测试先红后绿，Dispatcher 全量测试通过，Server 全量测试通过（协议变化不能让它们失败），全仓 `pnpm typecheck` 通过。
- `pnpm build` 成功；dev 的 Dispatcher 重启后在线。
- 总结写明三条命令的实际 payload、result、错误码和 `path` 的生成规则，交给 S1。

### H：HTTP 契约与 Server 数据层（步骤 3、4）

**范围**：

- **`packages/http`**（单独提交）：见「决定」里 `packages/http` 那一条。包括 `Issue.worktree`、`IssueWorktree`（含 `state`）、`WorktreeObservation`、`WorktreeProblem`、`Session.phase`、`session_started` 活动 phase 放宽、`MessageOrigin` 加 `merge`、`PromptView`、`MergePreview`，以及新接口的请求和响应类型。
- **迁移**：`issue_worktrees`、`prompts` 两张表和 `sessions.phase` 列，一个迁移。严格按 `apps/server/AGENTS.md`「迁移」：先对拷贝生成，`test/migration.test.ts` 加断言，对 `data/dev.sqlite` 的拷贝演练，最后放进 `drizzle/`，再换上新的 `schema.ts`。
- **视图**：`views.ts`、`queries.ts`、`issues.ts`、`workbench.ts` 输出 `worktree` 和 `phase`。`toIssueView` 多一个 `worktree` 参数，在这里按主计划的表计算 `state`；三个调用点批量读取 `issue_worktrees`。
- **文档**：`kb/docs/server-api.md` 写 Issue 的 `worktree` 字段（含 `state` 的推导）和 Session 的 `phase` 字段。

**不做**：`WorktreeService`、`PromptService` 和任何新接口的实现（S1–S3）；`ATTENTION_ACTIONS` 的改动（S2）；界面。

**完成标准**：
- `packages/http` 单独提交，说明里写明原因。
- `state` 的五种情况、`phase` 的输出各有行为测试，先红后绿。迁移测试通过，演练记录在证据目录。
- Server 全量测试通过，全仓 `pnpm typecheck` 通过。dev 的 Server 执行迁移后正常运行（看 `process-compose process logs server` 里的备份和迁移日志）。
- 总结里列出 `packages/http` 新增和改动的每个类型的实际名字和路径，交给 S1–S3 和 W1–W3。

### S1：启动链路与观测（步骤 5）

**范围**：

- 新增 `src/domain/worktrees.ts`（`WorktreeService`）中的 `composeWorktreeAppend`、`placementForStart`、`placement`、`observe`/`queueObserve`，按 Issue 串行；`src/runtime.ts` 构造并注入 `SessionService` 和 HTTP。
- `service.ts`：`startSelectedIssue`（主设备限制、第一次启动建 worktree、错误转成 `startError`）、`executeSelected`（设备限制、改用 `worktrees.placement`）、`handleEvent` 回合结束时的观测、`requireCurrent` 的通用提示。
- `issues.ts` 创建和修改草稿时 worktree 加子设备返回 400。
- 接口 `POST /api/issues/:id/worktree/refresh`。
- `server-api.md`：worktree Issue 的启动、新的启动错误码、观测和刷新、设备限制。

**不做**：`requireUsable` 和重试分支的检查、回收、重建（S3）；合并和提示词（S2）。

**完成标准**：主计划「测试与验证」第 1、2、3、4、5、6、8 行中 Server 的部分各有行为测试，先红后绿；主分支 Issue、执行 plan、子设备交付的原有测试不改断言；Server 全量和全仓 typecheck 通过。

### S2：合并与提示词（步骤 6）

**范围**：

- `src/domain/prompts.ts`（`PromptService`）：默认合并提示词、变量、`list`/`save`/`reset`/`render`/`preview`。
- `launch.ts`：抽出 `prepareAppend`，`prepareExecution` 改为调它；`phaseOf`；`prepareStart` 重试时复制原第一条消息的 `origin`。
- `service.ts`：`mergeIssue`。
- `ATTENTION_ACTIONS` 加 `merge`，`domain/attention.ts` 的 `ACTIONS` 给每个原因加上 `merge`。
- 接口：`GET /api/issues/:id/merge/preview`、`POST /api/issues/:id/merge`、`GET /api/prompts`、`PUT`/`DELETE /api/prompts/:key`、`POST /api/prompts/:key/preview`。
- `server-api.md`：合并、提示词接口、`phase`、`origin: merge`。

**完成标准**：主计划「测试与验证」第 9、12、19 行中 Server 的部分各有行为测试，先红后绿；执行 plan 的原有测试不改断言；预览文本和合并会话第一条消息逐字相同有断言；Server 全量和全仓 typecheck 通过。

### S3：结束、回收与重建（步骤 7）

**范围**：`WorktreeService` 的 `requireUsable`、`checkUnmerged`、`queueRecycle`（含 `tmp/` 的目标路径）、`queueRebuild`；`endIssue` 的 `acknowledgeUnmerged` 和结束后回收；`reopenIssue` 的重建；`resume` 和重试分支的 `requireUsable`；接口 `POST /api/issues/:id/worktree/rebuild`、`/recycle`，accept/cancel 的 `acknowledgeUnmerged`；`server-api.md` 对应的部分。按 R 的结论处理恢复（见「决定」）。

**完成标准**：主计划「测试与验证」第 13、15、16、17、18 行中 Server 的部分各有行为测试，先红后绿；Server 全量和全仓 typecheck 通过。

### W1：Web 基础（步骤 8）

**范围**：

- `lib/phases.ts`（`phaseOf`、`phaseLabel`），主计划列出的六处和 `lib/workbench.ts` 都改用它；会话 Tab 能显示「合并」。
- `origin: merge` 的显示（"按合并提示词生成"）。
- 去掉三处"还不会创建"：`IssueFormPage.tsx` 改成 PRD「创建 Issue」里的说明，`IssueMeta.tsx` 和 `IssuePage.tsx` 删掉。
- 设备选择：`IssueFormPage.tsx` 选 worktree 时、`ExecutePlanDialog.tsx` 对 worktree Issue，子设备置灰并写原因。
- 启动错误：`startFaultTitle` 加上 S1 的新错误码的中文标题（错误码以 H 的总结和主计划为准）。
- FakeServer 补 `phase`、`origin: merge` 的数据，故事和断言覆盖：会话 Tab 出现「合并」、merge origin 的消息、设备置灰、表单的新说明。

**完成标准**：新故事都有断言；`apps/web` 的 `pnpm test` 全量通过；全仓 typecheck 通过；故事截图在证据目录。

### W2：Web 的 worktree 部分（步骤 9）

**范围**：API client 的合并、预览、刷新、重建、回收、结束确认接口；`features/worktree/` 的 `WorktreeCard`、`WorktreeBadge`、`MergeDialog`；结束时的提醒（`use-lifecycle.ts`、`EndConfirm` 和手机入口）；放置在 Workbench 中栏、手机 Issue 页、`IssueCard`、`BoardCard`；FakeServer 和故事覆盖主计划 Storybook 表里 `WorktreeCard`、`WorktreeBadge`、`MergeDialog`、结束确认的全部状态。

**完成标准**：同 W1。

### W3：提示词页（步骤 10）

**范围**：`pages/PromptsPage.tsx`、路由 `/prompts`、`paths.prompts()`；入口在 `ProjectsPage.tsx` 顶栏和 Workbench `Sidebar.tsx`；API client 的提示词接口；FakeServer 和故事覆盖默认、已修改、未知变量、预览。

**完成标准**：同 W1。

### V：worktree 实机验收（步骤 12）

**目标**：在真实的 Server、编译出的 Dispatcher 二进制、真实的 claude 和浏览器里，逐项确认 PRD「验收标准」1–20 中需要实机的部分。只验收，不改产品代码。

**先读**：`kb/docs/acceptance.md`（「执行顺序与环境归属」「浏览器操作与取证」「做到什么程度算通过」「结束时的清理」）、`kb/docs/stack.md`、R 的笔记、S1–S3 和 W1–W3 的总结（实际接口和错误码以它们为准）。

**环境**：
- 只用 `pnpm stack`，状态文件和日志放在 `tmp/2026-10-22-worktree-issues/v/`（`VIBENCH_STACK_STATE=$OUT/stack.json`），浏览器 session 名 `wt-v-acceptance`。启动前确认这个 state 没有在运行的环境。Q 同时在用另一个 state，不要动它的。
- stack 的 `worktree_root` 在它的临时目录里（启动日志的 `worktreeRoot`），核对后写进总结。
- 用 `stack new-repo` 建测试仓库；需要的提交、分支、冲突、`.gitignore` 里的 `.env` 用脚本在测试仓库里造，脚本放证据目录。`.env` 的值是假的，创建和查看用 envops。
- 手机上的操作（第 11 项回答提问）用手机尺寸的视口。

**范围**（编号是 PRD 验收标准；每项写清页面上看到的、独立核对的方式和结果）：
1. 启动 worktree Issue：worktree 和分支建在 `worktree_root` 下，Agent 在其中改文件；项目目录 `git status` 干净、HEAD 不变。
2. 两个 worktree Issue 同时运行、各自改文件，互不影响。
3. 以 plan mode 开始的 worktree Issue，执行 plan 后执行会话的 cwd 与规划会话相同。
4. 一个要 `.env` 才能跑的任务：Agent 从项目目录复制后继续。
5. 项目目录 detached HEAD、任务分支已存在时，启动失败并显示原因，Issue 仍是草稿。
6. worktree 卡片的各项内容；回合结束后自动更新；点刷新立即更新。
7. 看板和 Workbench 侧栏的标记。
8. 设备选择：stack 只有一台设备时写"不适用"，引用 W1 的故事。
9. 合并弹层：目标分支、Agent 选择、提示词预览；确认后出现「合并」会话，第一条消息与预览逐字相同（用 claude 的会话记录核对），标明由系统生成。
10. 合并完成：目标分支上有合并提交，任务分支的提交都在；卡片显示已合并、不显示"落后 1"；Issue 没有自动完成。项目目录里放一处**未暂存**、不重叠的改动，确认合并后原样保留（R 第 2 条）。
11. 在目标分支上造一个需要判断的冲突：Agent 提问，在手机视口回答后它接着合并。
12. 合并之后发的消息由合并会话接收；产生新提交后卡片显示领先，可以再合并。
13. 验收有未合并提交的 Issue：弹层提醒并提供「先合并」；选继续后目录删除、分支保留，卡片显示保留的分支名。
14. 已合并的 Issue 验收后，目录和任务分支都删除。
15. worktree 有未提交改动时验收：目录不删，卡片显示回收失败，强制回收可用。
16. 回收后 worktree 的 `tmp/` 出现在项目目录 `tmp/<日期>-<分支>/`，卡片显示这个位置；项目目录其他文件不变。
17. 重新打开已回收的 Issue：原路径重建；恢复会话后 Agent 记得之前的上下文。
18. 在终端里删掉 worktree 目录后刷新：卡片显示目录丢失；恢复被拒绝；点重建后恢复可用。
19. 提示词页：查看、编辑、预览、恢复默认；改过之后新开的合并会话用新内容，已开过的合并会话第一条消息不变。
20. 一个主分支 Issue 跑一个回合，行为与以前一致（完整的主分支走查由 Q 做）。
- **Codex**（额度允许时）：`stack up --codex`，一个 Codex 的 worktree Issue 启动并跑一个回合，核对 cwd 和系统说明（`check-transcripts --agent codex`）。额度不够就写"未执行"。

另外留意主计划「风险与待定」里的"Agent 跑到 worktree 外面"：每个 worktree Issue 结束时看一眼项目目录有没有被改。

**发现缺陷**：不修产品代码。写清复现步骤、页面与核对结果、日志位置，在总结的「交给 coordinator」里列出，并在 tab 里的最后回复中说明。coordinator 派原任务的 agent 修，修完你再复验对应项。验收用的临时脚本可以自己改。

**完成标准**：
- 1–20 和 Codex 项逐项写结论（通过、失败、阻塞、未执行、不适用），每项有已查看的截图或核对输出；`check-transcripts --agent claude` 的结果。
- 按 `acceptance.md`「结束时的清理」清理并核对：stack 已 down、本轮浏览器已关、临时记录已归档。
- 总结 `私有归档·2026-10-22-worktree-v.md`；证据和截图在 `tmp/2026-10-22-worktree-issues/v/`。

### Q：合并前真实走查

**目标**：这次改了协议、Dispatcher 和 Server 的会话逻辑，按根 AGENTS.md，合并前要按 `kb/docs/acceptance.md` 对着真实的 claude 走查一次，确认 worktree 之外的原有行为没有退化。只走查，不改产品代码。

**范围**：
- `acceptance.md`「什么时候做哪一种」中"协议"一行要求的全部内容：Claude 的 `pnpm e2e`（`mise exec -- pnpm --dir apps/e2e e2e`），以及「走查步骤」1–18 全部，用主分支 Issue。
- 先在最终版本上跑全仓 `mise exec -- pnpm test` 和 `mise exec -- pnpm typecheck`，记下数量；这是各任务分别跑过之后第一次在合起来的代码上跑。
- `stack check-transcripts --agent claude`。
- Codex：额度允许时跑一次 Codex 真实联调（`acceptance.md` 表里的命令）；不够就写"未执行"。
- 状态文件、日志在 `tmp/2026-10-22-worktree-issues/q/`，浏览器 session 名 `wt-q-walkthrough`。V 同时在用另一个 state，不要动它的。

**发现缺陷**：同 V。另外区分是不是这次改动引入的：已有的问题也写清是否挡住了本轮走查。

**完成标准**：按 `acceptance.md`「做到什么程度算通过」写结论表；清理并核对；总结 `私有归档·2026-10-22-worktree-q.md`。

## 状态

只有 coordinator 改这一节。

审阅基线：`8d97f78`（全部任务签收；总的 session 总结 `私有归档·2026-10-23-worktree-issues.md`）。10-23 收尾：用户同意关闭全部 11 个 tab，已关闭；手机结束入口记到 `kb/todo.md`

| 任务 | 状态 | Agent / tab | 结果提交 | 备注 |
|---|---|---|---|---|
| R | 已签收 | wt-r-spike / `w1B:t68` | `db281a0` | 笔记 `kb/notes/2026-10-22-worktree-spike.md` |
| P | 已签收 | wt-p-dispatcher / `w1B:t69` | `3d8e3bc`、`9b62267`、`2b648a2` | 总结 `私有归档·2026-10-22-worktree-p.md`；dev 的 Dispatcher 在 v8 上在线 |
| H | 已签收 | wt-h-data / `w1B:t6A` | `3e87a5d`、`20c88c4` | 总结 `私有归档·2026-10-22-worktree-h.md`；Web 的 `pnpm test` 没跑，交给 W1 |
| S1 | 已签收 | wt-s1-start / `w1B:t6D` | `f0ad8fd`、`8da515d` | 总结 `私有归档·2026-10-22-worktree-s1.md` |
| S2 | 已签收 | wt-s2-merge / `w1B:t6E` | `dcddadb`、`76f16b8`、`31a41f3` | 合并提示词（V-2、V-4）和系统说明已收紧。总结 `私有归档·2026-10-22-worktree-s2.md` |
| S3 | 已签收 | wt-s3-end / `w1B:t6G` | `544d95f` | 总结 `私有归档·2026-10-22-worktree-s3.md` |
| W1 | 已签收 | wt-w1-base / `w1B:t6C` | `2ea558f`、`c58cc41` | V-1 已修。总结 `私有归档·2026-10-22-worktree-w1.md` |
| W2 | 已签收 | wt-w2-worktree / `w1B:t6F` | `002215b` | 总结 `私有归档·2026-10-22-worktree-w2.md`；截图 `tmp/2026-10-22-worktree-issues/w2/shots/` |
| W3 | 已签收 | wt-w3-prompts / `w1B:t6H` | `a6792fe` | 总结 `私有归档·2026-10-22-worktree-w3.md`；截图 `tmp/2026-10-22-worktree-issues/w3/shots/` |
| V | 已签收 | wt-v-accept / `w1B:t6J` | `dc04a68`、`8d97f78` | 1–7、9–20、Codex 通过，8 不适用；V-1–V-4 修复后复验通过。总结 `私有归档·2026-10-22-worktree-v.md` |
| Q | 已签收 | wt-q-walkthrough / `w1B:t6K` | `9e1258d`、`72d5380`、`0ba46e7` | 走查通过；C1/C3、acceptance.md、check-transcripts（V-3）已修，V 归档离线重核 54/54。总结 `私有归档·2026-10-22-worktree-q.md` |
