---
created: 2026-11-13
tags:
  - release
  - live
  - migration
  - backup
  - spec
---

# P2：live 的数据从 worktree 里的 `.live/` 搬进 `~/.vibench`

属于[总 plan](index.md) 的第二期，依赖 [P1](vibench-home.md)：dev 已经搬出 `~/.vibench`。

2026-11-14 修订（`ri-p2-spec`，经过见 `私有归档·2026-11-14-ri-p2-spec.md`）：按用户决定 P27 去掉「窗口前做完 #68」的前提，还在用的任务 worktree 随搬迁一起走（方案 9、10，「数据变动」里的「任务 worktree」「库里的路径」）；按 P1 两批、P3a、P3b 准备阶段的现状核对了一遍。

## PRD

### 背景

- **live 的库、主机身份、密钥和本机备份都放在 `vibench-live/.live/` 里。**
  - 在 live worktree 里运行 `git clean -x`、`git stash --all`，或者强制删掉这个 worktree，它们会一起没了（KI-72）。
  - 磁盘整理工具也把这个目录当作项目文件处理：较旧的快照已经被挪到 备份盘，原处只留下符号链接。
- **用户已经决定**：正式数据放在 `~/.vibench`。
- P1 之后，`~/.vibench` 里只剩下 live 自己在用的东西：命令行、附件和 SSH 目录。

### 目标

- live 的数据放到 `~/.vibench` 里，用的就是正式安装的目录布局，P3b 不用再搬一次。
- 搬完以后，在仓库和 worktree 里做任何 git 操作都碰不到正式数据。
- 使用上没有任何变化：账号、项目、Issue、会话、手机的配对、通行密钥和推送都照旧，手机不用重新配对。唯一的例外是搬走的任务 worktree 里的旧会话，见下面「一次维护窗口」。

### 功能与交互

- **一次维护窗口。**
  - 停机预计不到 1 分钟。
  - 正在进行的会话会被结束，之后自动恢复。
  - 还在用的任务 worktree（现在只有 #68）随数据一起搬到 `~/.vibench/worktrees/`。git 的登记和库里记的路径在同一次停机里改好，这些 Issue 之后开的会话（执行 plan、新建会话、合并）都在新路径上。
  - 搬迁之前就有的旧会话可能接不上：Claude 按工作目录存会话记录，目录变了就恢复不了。要继续就新开一条会话（执行 plan 本来就是新会话）。用户 2026-11-14 已接受（P27）。
  - 动手之前先征得用户同意。
- **搬完以后。**
  - `pnpm live dir` 打印 `~/.vibench`，`pnpm live` 的全部命令照常可用。
  - 部署方式不变，live 仍然在 worktree 里编译和运行，直到 P3b。
  - live worktree 里不再有 `.live/`。
- **备份。**
  - 部署前的快照写到 `~/.vibench/backups/`。
  - 已经挪到 备份盘 的旧快照，原处的符号链接照样能用。
  - 磁盘整理的规则改到新位置，三件事和现在一样：保护库和身份文件不被挪动，把较旧的快照归档到 备份盘，每天在 备份盘 上做一份库的快照。
- **出了问题。** 搬完、还没写入新数据之前，可以原样搬回去，什么都不丢。
- **主仓库里 2026-09-29 留下的旧 `.live/` 不动。**

### 不做的事

- 不改部署方式，不去掉 process-compose，不去掉 live 分支和 worktree。这些在 P3b。
- 不处理 备份盘 上的副本加密，也不处理身份文件的离机备份。这两件事另行决定。
- 不清理旧备份。

### 验收标准

- live worktree 里没有 `.live/`；`git clean -ndx` 列出的东西里没有任何 live 的数据。
- 搬完之后，用原来的账号登录本机入口，项目、Issue 和会话记录都在。
- 中转显示已连接，手机打开托管站不用重新配对，推送照常。
- 搬迁前还在用的任务 worktree（#68）在 `~/.vibench/worktrees/` 下：`git worktree list` 里是新路径，不是 prunable；Issue 页的 worktree 卡片显示新路径，之后新开的会话在新路径运行。
- 搬完之后做一次部署：部署成功，新的快照出现在 `~/.vibench/backups/`。
- 磁盘整理工具的预演里，规则作用在新位置，库和身份文件在保护名单里。
- 记录实际停机时长。

## Tech Design

### 现状

- **控制器 `deploy/live.ts`**（入口 `deploy/live.sh`）
  - `home = canonical(VIBENCH_LIVE_HOME ?? <checkout>/.live)`；`backups`、`database`、`identityFile` 都从 `home` 推出。
  - `validatePaths` 里有一条检查：`home` 不得与 `~/.vibench/dispatcher`、`~/.vibench/worktrees` 重叠，用来隔开 dev 共用的目录。P2 之后 `home` 就是 `~/.vibench`，这条必然触发，必须改写。
  - `prepareHome`（只被 `init` 调）建 `data dispatcher worktrees run backups`、`live.env`、`run/identity.json`（随机的 `dsp_live_<hex>`）。
  - `configure()` 每次 `start()` 时写 `dispatcher.toml`：`state_dir = <home>/dispatcher`（平铺）、`worktree_root = <home>/worktrees`。
  - `backup()` 用 `VACUUM INTO` 写 `<home>/backups/<UTC>-<sha12>/`；`serverCli`、`relayStatus` 用 `<home>/relay`；`plistMatches`、`autostart` 把 `home` 写进 plist 的 `VIBENCH_LIVE_HOME`；`deploy` 末尾 `installLocal` 装 CLI 到 `~/.vibench/bin/vibench`。
- **`process-compose.live.yaml` 和 `deploy/live-restart-delay.sh` 只靠 `$VIBENCH_LIVE_HOME` 引用数据**（`env_file`、`VIBENCH_DB_PATH`、`VIBENCH_RELAY_STATE_DIR`、Dispatcher 的 `working_dir` 和配置文件、`run/restart`），不写死 `.live`。所以 live worktree 里现在这份 yaml 和构建，在换了 `VIBENCH_LIVE_HOME` 之后照样能起。
- **Dispatcher 默认状态目录**（`apps/dispatcher/src/config.ts` 的 `defaultStateDir`）是 `~/.vibench/dispatcher/<id>@<server 主机端口>`，非字母数字 `._-` 换成 `_`。dev 的现例：`dsp_Atlas@127.0.0.1_4620`。live 把 `state_dir` 显式写成平铺的 `.live/dispatcher`，所以与 D3 的 `dispatcher/<id>@<host>/` 不一致。live 现在的 Dispatcher id 是 `dsp_Atlas`（2026-11-13 部署后 Dispatcher 的 `starting` 日志，`tmp/2026-11-13-release-install/ri-p1-live.md`；id 来自 `run/identity.json`，不是 `prepareHome` 随机生成的那种 `dsp_live_<hex>`），所以这个名字是 `dsp_Atlas@127.0.0.1_4630`（Server 端口 4630）。它和 dev 的 `~/.vibench.dev/dispatcher/dsp_Atlas@127.0.0.1_4620` 根目录、端口都不同，不冲突。
- **现场布局**（2026-11-13，只用 `ls` 看过名字，没读内容）
  - `.live/` 共 1.9G，0700：`backups data dispatcher relay run worktrees caddy cloudflared live.env dispatcher.toml`。
  - `backups/` 里约 33 项是指向 `/Volumes/Backup/Archive/demo/Code/vibench-live/.live/backups/…` 的绝对路径符号链接，本机真实目录只有 `20261112…` 两份和 `identity-20261103T050436Z-5fe87fc7ba68`；`data/` 里约 21 项 `vibench.sqlite.bak-*` 同样是链接，本机还有两份 403M 的真文件，库 422M。
  - `dispatcher/` 只有 `sessions/`（1 个 jsonl）和 `herdr-controls/`；`relay/` 有 `control.sock noise-identity-established noise-key.json owner.sqlite owner.sqlite-journal registration.json`（文件 0600）；`run/` 有 `identity.json` 和 `restart/`，没有 `boot.json`。
  - `caddy/`（48K，Caddy 本机 CA 的旧证书，已不用）和 `cloudflared/`（空）是旧版本留下的。
  - 主仓库的 `git worktree list` 里有 `…/.live/worktrees/vibench/68`（分支 `vibench/68`），是 #68 的 worktree，git 登记在主仓库的 `.git/worktrees/68/`。2026-11-14 只读核对：没有未提交的改动，也没有被忽略的文件；HEAD `741d19a3` 已在 master 里，master 领先 87 个提交。按 P27，它随搬迁一起走。
  - `~/.vibench` 是 0755，只有 `attachments bin ssh`：P1 把 dev 的状态目录搬到了 `~/.vibench.dev`，空的 `~/.vibench/dispatcher/` 已在 2026-11-13 删掉（`ri-p1-live`）。`bin/vibench` 是 live 部署装的 CLI 0.15.1。`.live` 与 `~` 在同一个 APFS 卷（`/System/Volumes/Data`）。
  - `~/Library/LaunchAgents` 里没有 `dev.vibench.live.plist`。
- **live 在 `139f6fa3`**（2026-11-13 部署，P1 第一批，`live.env` 有 `VIBENCH_CLAUDE_PROXY`）。master 上的 P1 第二批 `ac9a80a3`（Claude 代理默认改为不用）还没部署。2026-11-14 核对：`139f6fa3` 到 master 之间 `process-compose.live.yaml`、`deploy/live-restart-delay.sh` 没有变化，`deploy/live.ts` 只差第二批删掉 `CLAUDE_PROXY` 那几行。
- **`deploy_all.sh` 的 live 一步**从 P3b 准备阶段（`59c9bc5f`）起已经是安装版的 `vibench upgrade`。live 切换到安装版之前，`deploy_all.sh` 要加 `--skip-live`，live 只用 `pnpm live deploy` 部署。
- **库里存了绝对路径**（`apps/server/src/db/schema.ts`），按谁会再用到分三类：
  - `issue_worktrees.path`（schema 注释：「Never changes; a rebuild makes it again at the same path」）：执行 plan、新建会话、合并、接力和验收这些**新会话**的 `cwd` 和放置说明都从这里取（`WorktreeService.placement`，说明按路径、分支、目标和项目目录重新生成）。查看、回收、重建 worktree 也按它发命令。重新打开一个已回收 worktree 的旧 Issue，Server 让 Dispatcher 在这个路径重建（`apps/server/src/domain/worktrees.ts`）。
  - `sessions.cwd`、`sessions.systemAppend`（放置说明，含 JSON 引起来的 worktree 路径）、`sessions.sessionNote`（会话说明，可能含最新 plan 文件的路径）：**重试和恢复**原样沿用（`domain/sessions/launch.ts`），Reporter 的会话也在被回报会话的 `cwd` 里运行。`requireUsable` 拿 `sessions.cwd` 和 `issue_worktrees.path` 比，判断这条会话是不是在 worktree 里。`issue_item_versions.filePath`：最新 plan 在会话目录里时，会话说明让 Agent 改那个文件（`followUpUsage`）。`files.path`、`session_report_files.path`：超过 1 MB 的文件不存内容（`bytes` 为空），看的时候按路径去设备上读。`issue_queue.cwd`：主分支排队的目录，都是项目目录，不在 worktree 下。
  - 只做展示或历史、不会拿去用的：`sessions.prompt`（第一条消息原文）、`transcriptPath`（在 Claude 的配置目录里，不在 worktree 下）、存了内容的文件的路径、时间线、活动、`problem` 里的文字。
- **Agent 的旧会话怎么恢复**：Claude 按工作目录找会话记录（`<配置目录>/projects/<工作目录换成 ->/<会话 ID>.jsonl`，`kb/docs/claude-code-behavior.md` H1），恢复时工作目录变了就找不到这份记录。Codex 的 `thread/resume` 按 thread id 找，`cwd` 只是参数，换了目录预计照样能恢复（推测，没实测）；恢复时不接受新的 developerInstructions，线程里还是原来的放置说明（`apps/dispatcher/src/agents/codex/handshake.ts`）。
- **git 的 worktree 登记是双向的**：worktree 里的 `.git` 文件指向主仓库的 `.git/worktrees/<名>/`，那里的 `gitdir` 文件反过来写着 worktree 的绝对路径。只挪 worktree 目录时，前者仍然对，后者失效；`git worktree prune` 会删掉失效的登记，之后这个目录就不再是 git 仓库了。Dispatcher 每次 `worktree.create` 之前都在项目仓库里跑一次 `git worktree prune`（`apps/dispatcher/src/commands/worktree.ts`），而 dev 和 live 共用主仓库 `/Users/alice/Code/vibench`。所以从挪走到修好之间，dev 新建任何 worktree 都会把它的登记删掉。
  - 2026-11-14 在一次性仓库里用 git 2.54 实测：`git worktree lock` 过的登记，目录不在了也不会被 prune；在挪过去的 worktree 里运行 `git worktree repair`（或在主仓库里运行 `git worktree repair <新路径>`）会把 `gitdir` 改成新路径，重复运行无害，退出码 0；加锁、解锁在 worktree 里面运行也行。没加锁、先被 prune 掉的，`repair` 报 `fatal: not a git repository` 救不回来。
- **dev-space**（另一个仓库 `~/Code/scripts/skills/systools`，每天 06:00 由 `mac-dev-cleanup` 跑）
  - `[projects.vibench]` 的 `related` 有 `~/Code/vibench-live`，`protect` 和三条规则（`live-deploy-snapshots`、`live-migration-backups`、`live-db-offsite`）的路径写死 `~/Code/vibench-live/.live/…`。
  - 引擎只动落在 `root` 或 `related` 里的路径（realpath），跳过符号链接和 `protect` 命中的；归档目标是 `<archive_root>/<项目>/<相对 $HOME 的路径>`；`sqlite-backup` 的 `source` 不存在就报 `source missing`；`~/.vibench` 不是 git 目录，默认规则不会作用到它，也没有「未被 git 忽略」的拦截。
  - `dev-space restore <路径>` 读符号链接的目标，只要目标在归档根下就能复制回来，所以旧链接换了位置照样能恢复。

### 方案

搬迁就是**同一个卷上的 `rename`**：库、符号链接、身份文件都不复制，inode 不变，所以几毫秒完成，也不会跟随链接把 备份盘 上的几十份整库拉回来。停机时间主要花在停 Dispatcher 和重新起来，不花在搬上。做成一个一次性的控制器命令 `pnpm live move-data`（默认只预演），带预检、搬迁清单、核对、回退。

| # | 决定 | 理由 / 否决的备选 |
|---|---|---|
| 1 | **控制器的默认 home 是 `~/.vibench`，只认 `VIBENCH_LIVE_HOME` 覆盖，不读 `VIBENCH_HOME`** | dev 的会话环境里会有 `VIBENCH_HOME=~/.vibench.dev`（P1），控制器读它会把 live 指到 dev 目录。D1 说的是 Server、Dispatcher、命令行、安装脚本，控制器不在其中。启动子进程时由控制器显式传 `VIBENCH_HOME=<home>` |
| 2 | **`validatePaths` 改成「结构上保证数据不在任何 git 工作区里」**：`home` 不得在 live checkout、主仓库或任何开发 worktree 里面；不得与 `~/.vibench.dev` 重叠；live checkout 也不得在 `home` 里面。删掉与 `~/.vibench/dispatcher`、`~/.vibench/worktrees` 重叠的那条 | 这是 KI-72 的根治：以后有人把 `VIBENCH_LIVE_HOME` 指回 worktree 里也会被拒绝。home 下 `worktrees/` 里的任务 worktree 仍然豁免（现有逻辑）。旧根目录 `legacyHome/worktrees` 下的任务 worktree 也豁免：搬迁前它们就在那里；搬迁后按方案 10 不会再有，这条只是兜底（风险 1 选 A 时必需） |
| 3 | **状态目录用 D3 的 `dispatcher/<id>@<host>/`**：搬迁时把 `.live/dispatcher` 整个改名成这个子目录；`configure()` 仍显式写 `state_dir`（算法与 Dispatcher 的 `defaultStateDir` 相同），`worktree_root = <home>/worktrees` | 显式写而不是靠默认值，是因为演练时 `VIBENCH_LIVE_HOME` 指向临时目录，默认值会指到真实的 `~/.vibench`。算法重复了一份，用测试对着 `config.ts` 守住（仿现有「boot proxy agrees with the Dispatcher default」） |
| 4 | **先搬后部署**：窗口里只做停、搬、起，起用的是 live worktree 里现有的构建和 yaml（靠环境变量，路径无关）；新 yaml 和新控制器随之后的一次 `deploy` 进 live worktree | 窗口里不编译，停机才能在一分钟以内。PRD 的验收也要求搬完再部署一次。2026-11-14 核对：live 所在的 `139f6fa3` 和 master 之间 yaml 没变（见「现状」），新控制器起旧 yaml 的前提成立；实施时如果 live 又部署过，按当时的提交再核对一次 |
| 5 | **搬迁前先拍快照，再停机**：运行中用现成的 `backup()`（`VACUUM INTO` + 完整性检查）写一份快照，并把 `relay/` 三个身份文件按「主机的身份文件」的做法再备份一份（`cp -p` 加 `cmp`）。两者都在 `.live/backups/` 里，随后一起被搬走 | 快照不占停机时间；搬迁本身可逆，快照是对「搬完发现库有问题」的第二道保险。顺带修正一处旧账：现有 `identity-20261103…` 里的 `registration.json` 是 225 字节，现在的是 242 字节（11-03 13:14 改过），那份备份已经落后 |
| 6 | **未搬迁时控制器沿用旧目录，只拒绝 `init` 和 `deploy`。** 判定未搬迁：没设 `VIBENCH_LIVE_HOME`，`<checkout>/.live` 下有 `data/vibench.sqlite` 或 `run/identity.json`，而 `~/.vibench` 里没有。这时 `home` 取 `<checkout>/.live`，布局按旧的来（`state_dir` 平铺），每条命令在标准错误里提示一行「数据还在旧位置，运行 `pnpm live move-data`」。`status`、`logs`、`up`、`down`、`stop-session`、`relay`、`user` 等照常可用。搬迁标记是进行中时，只放行 `help` 和 `move-data` | `pnpm live` 跑的是主仓库的 `deploy/live.ts`，P2 的代码一合并，新控制器就生效，而窗口可能在几天之后。这期间如果默认 home 直接指向 `~/.vibench`，`init/deploy/up` 会在那里建一套全新的空 live，这是本期最危险的误操作。否决「未搬迁时拒绝一切命令」：同样防得住，但窗口之前 `status`、`logs`、`stop-session`、`up` 全都不能用，live 出事只能进 worktree 用旧控制器。`deploy` 要拒绝，是因为它会把新的 yaml 带进 live worktree，新 yaml 把 `VIBENCH_HOME` 设成 `$VIBENCH_LIVE_HOME`，在旧目录上会让 Dispatcher 把 `.live` 当成根目录；`init` 要拒绝，是因为旧目录上不该再初始化 |
| 7 | **旧位置的 dev-space 归档不迁**：备份盘 上 `Archive/demo/Code/vibench-live/.live/…` 原样留着，新归档写到 `Archive/demo/.vibench/backups/…`（引擎按相对 `$HOME` 的路径定位）；`restore` 对两边都有效 | 迁移要在 exFAT 上改名并重做约 54 个链接，风险大于收益。代价：备份盘 上有两棵目录树，文档里写明 |
| 8 | **迁移代码是一次性的，放在 `live.ts` 里，不抽包**；P3b 取消 live worktree 时随 `live.ts` 一起删。改库也在这里用 `node:sqlite` 直接写 SQL（`live.ts` 已经这样做 `integrity_check` 和 `VACUUM INTO`） | 它只用一次，抽象层不值。否决在 Server 加一条 `db-tools` 子命令：`pnpm live` 的 Server 命令从 live worktree 运行，窗口时那里还是旧代码，要另走主仓库的代码，反而多一条路。列名靠测试守住：沙箱的库用 `apps/server/drizzle/` 的迁移建（见「测试与验证」） |
| 9 | **还在用的任务 worktree 随 `worktrees/` 整体 rename，停机期间、`start()` 之前修好 git 登记并改写库里的路径**。rename 之前给旧位置下每个已登记的 worktree 加 `git worktree lock`，rename 之后在新位置 `git worktree repair` 再解锁；然后在一个事务里把「库里的路径」那张表里以 `<L>/worktrees/` 开头的值换成 `<H>/worktrees/` | P27：#68 不再是前提。放在同一次停机里，不用再停一次；Server 起来时看到的就是一致的路径，第一次查看 worktree 就对。库只有在 Server 停着时能安全地改。加锁是因为 dev 和 live 共用主仓库，Dispatcher 建 worktree 前都会 prune（见「现状」）。否决「不改库，搬完让用户在 Issue 页重建」：重建按库里的旧路径建，而分支已经在新路径检出，`git worktree add` 会失败 |
| 10 | **已回收的 worktree 的路径也按同一条规则改写**（需用户决定，见「风险与待定」1） | 一条规则覆盖所有行，代码最简单。重开老 Issue 时在新根目录重建，旧 `.live/` 不会再出现在 live worktree 里，P3b 删 live worktree 时也不会连带删掉嵌在里面的重建目录，`validatePaths` 的旧位置豁免变成纯兜底。代价：重开的老 Issue 如果用的是 Claude，旧会话恢复不了，要新开会话（和 #68 一样，用户已接受） |

### 数据变动

**搬迁映射**（`<L>` = `<checkout>/.live`，`<H>` = `~/.vibench`，全部是 `rename`，核对 inode 不变）：

| 旧 | 新 | 说明 |
|---|---|---|
| `<L>/data/` | `<H>/data/` | 库、`-wal`、`-shm`、`.bak-*`（含指向 备份盘 的链接，链接目标是绝对路径，不用改） |
| `<L>/relay/` | `<H>/relay/` | 0700，文件 0600 不变；`control.sock` 是运行态，Server 停了不在监听，起来时重建 |
| `<L>/backups/` | `<H>/backups/` | 含 `identity-*`、链接、本次的两份预备份 |
| `<L>/run/` | `<H>/run/` | `identity.json`、`restart/`（`start()` 会清掉 `restart/`） |
| `<L>/live.env` | `<H>/live.env` | P3b 起由 `config.toml` 取代 |
| `<L>/dispatcher.toml` | `<H>/dispatcher.toml` | 搬完 `configure()` 立即重写（`state_dir` 变了） |
| `<L>/worktrees/` | `<H>/worktrees/` | 含还在用的任务 worktree（现在是 `vibench/68`）。rename 前加锁，rename 后 `repair`、解锁，见下面「任务 worktree」 |
| `<L>/dispatcher/` | `<H>/dispatcher/<id>@127.0.0.1_4630/`（现在是 `dsp_Atlas@127.0.0.1_4630`） | 目录名由 `run/identity.json` 的 id 和 `ports.server` 算；`<H>/dispatcher/` 不存在就先建（0700） |
| `<L>/caddy/`、`<L>/cloudflared/` | 不搬 | 见下，需用户决定；`<L>` 为空时 `rmdir` |

- `<H>` 本身 `chmod 0700`（D3；现在是 0755，同一个用户读写，不影响 `bin/`、`attachments/`、`ssh/`）。目标名已存在（`data relay backups run worktrees live.env dispatcher.toml`，或目标子目录）就整体拒绝，不合并。
- **搬迁标记** `<H>/.data-move.json`（0600）：`{ state: 'moving'|'moved', from, entries: [{from, to, ino, dev}], worktrees: [{from, to, admin, lockedByUs}], rehome: {from: F, to: T, preexisting: {<表.列>: [rowid]}, changed: {<表.列>: 行数}}, steps: {...时间戳} }`。第一次 rename 之前写，`state:'moving'`；全部完成并核对后改成 `moved` 并挪进 `<H>/run/data-move.json`，供 `--revert` 使用。它不属于 D3 的布局，P3b 核对完后删。
- **任务 worktree**（P27，方案 9）
  - **找**：预检在 `<L>/worktrees` 里找含 `.git` 文件的目录（Dispatcher 的布局是 `<仓库目录名>/<编号>`，找三层以内）。读 `.git` 里的 `gitdir:` 得到登记目录，登记目录的 `gitdir` 指回这个 worktree 的才算「已登记」。其余的（登记已被删掉的残留目录）照样随 `worktrees/` 搬走，只打印，不修。主仓库用 `git -C <worktree> rev-parse --path-format=absolute --git-common-dir` 求，不靠库，所以别的项目的仓库同样适用。
  - **加锁**：停机之后、rename 之前，对每个已登记的 worktree 运行 `git -C <旧路径> worktree lock --reason 'vibench move-data' <旧路径>`。已经被别人锁住的（命令退出码非 0）不动，之后也不替它解锁。
  - **修登记**：rename 之后，对每个已登记的 worktree 运行 `git -C <新路径> worktree repair`，再核对：登记目录的 `gitdir` 等于 `<新路径>/.git`；主仓库的 `git worktree list --porcelain` 里有新路径，没有旧路径。然后 `git -C <新路径> worktree unlock <新路径>`，只解本命令加的锁。
  - 标记里记下每个 worktree 的新旧路径、登记目录、是否由本命令加锁。
  - 加锁防的是：rename 和 repair 之间，以及 rename 到一半失败、等人处理的那段时间里，dev 或 live 的 Dispatcher 在共用的主仓库里建 worktree 前先 prune，把登记删掉。
- **库里的路径**（方案 9、10）。停机期间，在任务 worktree 修好之后、`start()` 之前，在一个事务里改。`F = <L>/worktrees/`、`T = <H>/worktrees/`，都是 `canonical` 之后的绝对路径，带结尾的 `/`。前缀比较用 `substr(列, 1, length(F)) = F`，不用 `LIKE`（路径里的 `_` 是通配符）。

  | 列 | 改法 | 为什么要改 |
  |---|---|---|
  | `issue_worktrees.path` | 前缀 F 换成 T | 新会话的 `cwd` 和放置说明、查看、回收、重建都按它 |
  | `sessions.cwd` | 前缀 F 换成 T | 重试、恢复、Reporter 会话的目录；`requireUsable` 拿它和上一列比 |
  | `sessions.systemAppend`、`sessions.sessionNote` | 文本里所有的 F 换成 T（`replace`） | 重试、恢复时原样再发给 Agent，不改就告诉 Agent 一个不存在的目录。都是 Server 拼的文字，不是用户写的 |
  | `issue_item_versions.filePath` | 前缀 F 换成 T | 最新 plan 在会话目录里时，会话说明让 Agent 改那个文件 |
  | `files.path`、`session_report_files.path` | 只改 `bytes` 为空的行，前缀 F 换成 T | 这些文件只存了路径，看的时候去设备上读。存了内容的行，路径只做展示，不改 |
  | `issue_queue.cwd` | 前缀 F 换成 T | 预计 0 行（排队的都是项目目录），为完整起见一起处理 |

  - 不改：`sessions.prompt`（第一条消息原文，用户写的内容原样保留；只影响重试一条从没发出去的第一条消息）；`transcriptPath`（在 Claude 的配置目录里，不随搬迁变，执行 plan 的第一条消息和会话说明里列的旧会话记录仍然读得到）；时间线、活动和 `problem` 里的文字（历史）。
  - 改写范围包括已回收的 worktree（方案 10，需用户决定）。只改还在用的那种做法见「风险与待定」1。
  - **预检**（live 在跑，只读打开库）：逐列数出以 F 开头的行数并打印，已回收、还在用的分开数。同时记下已经以 T 开头的行的 rowid（预期 0 行；从 dev 导入的老数据可能有 `~/.vibench/worktrees/…`），写进标记，`--revert` 不碰它们。
  - **执行**：改完逐列核对，以 F 开头的剩 0 行，改了的行数等于停机后按 F 数出的行数，`integrity_check` 为 ok。各列改了多少行写进 `run/data-move.json`。
  - **耗时**：`files`、`session_report_files` 的 `bytes` 排在 `path` 前面，按 `path` 扫全表可能要读过大部分 blob。演练时用一份 blob 合计几百 MB 的库量这一步；超过 5 秒，就改成预检时记下这两张表要改的行和最大 rowid，停机后只改这些行和 rowid 更大的新行。
- **`caddy/`、`cloudflared/`**：命令不碰它们，列在输出里。建议经用户确认后删除（均为 Caddy 本机 CA 的旧证书，Portless 取代后不再使用，合计 48K）。
- **开机自启 plist**：现在没装，不涉及。如果搬迁时发现 `~/Library/LaunchAgents/dev.vibench.live.plist` 存在，预检只提示，搬完后输出「运行 `pnpm live autostart on --replace`」（`plistMatches` 会因为 `VIBENCH_LIVE_HOME` 变了而判不匹配，`status` 的 `problems` 也会提示）；`autostart` 写出的 `VIBENCH_LIVE_HOME`、`WorkingDirectory`、日志路径不需要别的改动。
- **Portless**：`portless alias vibench-live 4638` 在 yaml 里按端口登记，与数据路径无关，不受影响；窗口里用 `portless list` 确认。
- **中转和手机**：主机身份（`registration.json`、`noise-key.json`、标记）、`VIBENCH_WEB_ORIGIN`（`live.env`）、通行密钥和推送订阅（库）都随目录原样搬过去，中转看到的是同一个主机重连，所以不用重新配对。

### 逻辑变动

**`deploy/live.ts`**

- `home` 默认值改成 `join(homedir(), '.vibench')`（仍 `canonical`）；新增 `legacyHome = join(checkout, '.live')`。派生路径收进一个 `pathsOf(root)`，让 `backup()`、`checkIntegrity` 和搬迁都能对旧根目录调用。
- 新增 `unmigrated()`（方案 6 的判定）。为真时 `home = legacyHome`、`legacy = true`；显式设了 `VIBENCH_LIVE_HOME` 时不做这个判断。
- `validatePaths`：按方案 2 改写。保留端口检查、`data dispatcher worktrees run backups relay` 的符号链接逃逸检查和 `node_modules` 检查。豁免范围：`home/worktrees` 下和 `legacyHome/worktrees` 下的任务 worktree 不算开发 checkout（后者在方案 10 下只是兜底）。`legacy` 为真时跳过「`home` 不得在 git 工作区里」这一条（旧目录本来就在 live checkout 里），其余照查。
- 新增 `dispatcherStateDir(id)`：`join(home, 'dispatcher', safe(id) + '@' + safe(host))`，`safe` 与 `config.ts` 一致，host 取 `127.0.0.1:${ports.server}` 经 `toDispatcherUrl` 后的 `URL.host`。`configure()` 用它写 `state_dir`；`legacy` 为真时仍写平铺的 `<home>/dispatcher`，和搬迁前一样。
- `prepareHome` 的目录清单加上 `relay`（Server 也会建，这里先建好权限）。
- `processEnv()` 加 `VIBENCH_HOME: home`（`legacy` 为真时不加：旧 yaml 不读它，Dispatcher 的根目录仍是默认的 `~/.vibench`）。`main()` 在 `validatePaths()` 之后加 `assertMigrated(cmd)`（方案 6）：`legacy` 为真时打提示，`init`、`deploy` 报错退出；搬迁标记是 `moving` 时只放行 `help` 和 `move-data`。
- 新增 `move-data`（参数 `--apply --yes`、`--revert --yes`、`--resume`；无参数是预演）：
  - **预检**（预演和执行都跑，任何一项不满足就退出，什么都没动）：
    1. `legacyHome` 存在且含库；`home` 下的目标名都不存在；`legacyHome` 与 `home` 的 `st_dev` 相同（否则 rename 变成复制，停机假设不成立）。
    2. 列出旧位置下的任务 worktree（「数据变动」的「任务 worktree」）：路径、分支、主仓库、是否已登记、是否已被别人锁住、未提交的改动数，打印。`git --version` 低于 2.29（没有 `worktree repair`）就退出。
    3. 库只读打开：`integrity_check` 为 ok；按「库里的路径」那张表逐列数出以 F 开头的行数并打印，已回收、还在用的分开数；记下已经以 T 开头的行。列出 `issue_worktrees` 里以 F 开头、没回收的行（Issue 编号、路径），每一行都要在上一项的已登记清单里，不在就打印提示（目录本来就不在，搬不搬都是 `missing`）。这些 Issue 有会话在回合中或有后台任务（`turnActive`、`backgroundTasks > 0`）就退出，请用户等它停下或打断：窗口里它会被结束、之后自动恢复，换了目录 Claude 的会话接不上。预检之后、停机之前才开始工作的，窗口后自动恢复会失败、会话进 `error`，按「风险与待定」9 新开会话。
    4. 磁盘剩余空间大于库的 1.5 倍（预快照）。
    5. 没有 `dev-space` 进程在跑（`pgrep -f dev-space`），当前时间不在 05:50–06:20（`mac-dev-cleanup` 的 06:00 任务）。
    6. 记录基线：每个顶层条目的 `ino`/`size`、`backups/` 和 `data/` 里每个符号链接的 `name -> readlink` 清单的 SHA-256、`relay/` 三个身份文件的 SHA-256（只在内存里算，不打印内容）。
    7. plist 是否存在（只提示）。
  - **执行**（`--apply --yes`，缺 `--yes` 报错，沿用 `confirm`）：预备份 → 写标记 → `stop()` → 确认 `running()` 为假且 `lsof -t <旧库>` 为空 → 给已登记的任务 worktree 加锁 → 按映射表逐项 `renameSync`，每项核对 `ino`/`dev` 不变 → 任务 worktree `repair`、核对、解锁 → 改写库里的路径并核对 → `chmod 0700 <H>` → 标记改 `moved` 并挪进 `run/` → `start()`（内部 `configure()` 写新的 `dispatcher.toml`）→ 轮询 `relayStatus()` 直到 `connected`（最多 30 秒，只记录，不让命令失败）→ 重新核对基线（链接清单哈希、身份文件哈希、新库 `integrity_check`）→ 输出计时和 `<L>` 里剩下的东西。
  - **计时**：写进 `run/data-move.json` 并打印：`stopSeconds`（`stop()` 用时）、`renameMs`、`worktreeMs`（任务 worktree 的加锁、repair、解锁）、`rehomeMs`（改库）、`startSeconds`（`start()` 到 `waitHealthy` 返回）、`downtimeSeconds`（Server 被停到浏览器入口重新答 401）、`relayConnectedSeconds`（到中转 `connected`，可能为 null）。
  - **`--resume`**：标记是 `moving` 时，对映射表里还在旧位置的条目继续 rename，然后接着往下走。任务 worktree 的 `repair`、解锁和库的改写都可以重复执行（改过的行不再以 F 开头），从头再做一遍。**`--revert`**（要求 live 已停止）：给新位置下标记里的任务 worktree 加锁，按标记里的清单反向 rename，在旧位置 `repair` 再解锁；库里以 T 开头、又不在预检记下的名单里的行改回 F（搬完以后新建的任务 worktree 也随 `worktrees/` 一起回去了，所以一并改回）；目录名还原成平铺的 `dispatcher/`，删掉标记，`<H>` 的权限不动。revert 之后控制器重新判为未搬迁，按旧目录工作。revert 只在搬完后的第一次 `deploy` 之前有意义（之后 live worktree 里是新的 yaml，它把 `VIBENCH_HOME` 设成数据目录，不能再配旧目录用）。
  - **失败**：停机之后、第一个 rename 之前失败，什么都没搬，`pnpm live move-data --revert --yes`（没有要还原的条目，只解开本命令加的锁、删标记）之后 `pnpm live up`（仍判为未搬迁，按旧目录启动）；它也起不来时，用 live worktree 自己的旧控制器：`cd /Users/alice/Code/vibench-live && bash deploy/live.sh up`。rename 到一半失败，标记保持 `moving`，任务 worktree 仍锁着，不会被 prune，用 `--resume` 或 `--revert`。`repair` 或改库失败同样保持 `moving`，查清原因后 `--resume`。rename 之后 `start()` 失败，数据已经在新位置，按 `deployment.md`「出错时」查日志，修好后 `pnpm live up`。
- `usage` 文本加上 `move-data`。`status` 里 `home` 就是新路径；无需别的改动。`deploy` 里 `installLocal` 现在传的是 `vibenchHome`（固定为默认的 `~/.vibench`），改成传 `home`：两者平时相同；`VIBENCH_LIVE_HOME` 指向临时目录演练时，命令行装进临时目录，和新 yaml 给 Dispatcher 的 `VIBENCH_HOME` 一致。`legacy` 为真时不会走到 `deploy`。

**`process-compose.live.yaml`**：文件头注释里「默认是 live worktree 自己的 .live」改成「默认 `~/.vibench`」；`live-server` 的 `environment` 加 `VIBENCH_HOME=${VIBENCH_LIVE_HOME}`；`live-dispatcher` 的命令在 `unset … VIBENCH_*` 之后加 `export VIBENCH_HOME="$VIBENCH_LIVE_HOME"`，紧跟 P1 已经加上的 `export VIBENCH_INSTALLED=1`（P1 的放行开关，没有它 P1 的守卫会把 `~/.vibench` 当成开发进程拒绝）。`live-server` 不需要放行开关：Server 不读 `VIBENCH_HOME`、没有守卫（库和中转状态都由 `VIBENCH_DB_PATH`、`VIBENCH_RELAY_STATE_DIR` 显式给出），这里设上只是让两个进程的环境一致，便于排查。这些改动随搬迁之后的第一次 `deploy` 进入 live worktree。

**`deploy/test/sandbox.ts`**：`db`、`backups()` 改用 `<root>/.vibench`（沙箱里 `HOME=root`，默认 home 正好落在这里；不再设 `VIBENCH_LIVE_HOME`）；返回值加 `home`、`legacy`（`<live>/.live`）；假工具每条调用记录加 `at: Date.now()`，用来断言先后顺序。`deploy/test/live.test.ts`、`relay.test.ts` 里的 `join(s.live, '.live/…')` 全部改成 `s.home`。

**dev-space 配置**（`<维护工具仓库>/config/dev-space.toml`，另一个仓库，**改之前先问用户**）：

```toml
[projects.vibench]
related = [
  "~/Code/vibench-live",            # P3b 取消 live worktree 后删
  "~/Code/vibench-backups",
  "~/Library/Application Support/vibench",
  "~/.vibench",                     # 新增：live 的正式数据
]
protect = [
  "~/.vibench/data/vibench.sqlite",
  "~/.vibench/data/vibench.sqlite-wal",
  "~/.vibench/data/vibench.sqlite-shm",
  "~/.vibench/backups/identity-*",
  "tmp/hosted-pwa-relay",
  "tmp/2026-10-16-claude-halt",
]
# live-deploy-snapshots:    paths = ["~/.vibench/backups/20*", "~/.vibench/backups/17*"]   （keep_newest = 2 不变）
# live-migration-backups:   paths = ["~/.vibench/data/vibench.sqlite.bak-*"]               （age_days = 1 不变）
# live-db-offsite:          source = "~/.vibench/data/vibench.sqlite"                      （保留份数不变）
```

三条规则的 `why` 里的路径同步改。`defaults_exclude = ["~/Code/vibench-live"]` 在 P3b 之前保留。`sqlite-backup` 的目标目录 `…/sqlite-backups/live-db-offsite/` 和文件名前缀（`vibench-<时间>.sqlite.gz`）不变，保留策略连续。

### 实施步骤

先写测试，看它们失败，再实现（BDD）。

- [x] 1. 改 `sandbox.ts`（`home`、`legacy`、调用时间），把现有 live 测试里的 `.live` 路径改成 `s.home`；运行 `pnpm test test/live.test.ts test/relay.test.ts`（在 `deploy/` 下），此时因为默认 home 还没改而失败。
- [x] 2. 写新测试（见「测试与验证」的表），确认都因为功能还不存在而失败。
- [x] 3. 改 `home` 默认值、`pathsOf`、`validatePaths`、`dispatcherStateDir`、`configure`、`processEnv`；第 1 步里改过的现有测试变绿。
- [x] 4. 实现 `unmigrated`、旧布局下的 `configure` 和 `assertMigrated`；对应测试变绿。
- [x] 5. 实现 `move-data` 的预检和预演（含任务 worktree 清单和库里各列的计数）；预演测试变绿（不写任何东西，不加锁）。
- [x] 6. 实现执行、任务 worktree 的加锁、`repair`、解锁、库的改写、`--resume`、`--revert` 和计时；其余新测试变绿。
- [x] 7. 改 `process-compose.live.yaml` 和对应的 yaml 文本测试。
- [x] 8. 用 `VIBENCH_LIVE_HOME` 加临时目录做一次演练（见下），记下 rename、任务 worktree、改库和预快照的耗时。
- [x] 9. 改文档：`deployment.md`、根 `AGENTS.md`、`kb/known-issues.md`（见「文档」）。文档的改动写成「窗口之后」的状态，窗口完成后再合并或标注。
- [x] 10. 在根目录跑 `pnpm test:deploy`（改了 `deploy/`），再跑 `pnpm test --changed` 和 `pnpm typecheck`；提交。`process-compose.live.yaml` 是根目录配置，按根 `AGENTS.md` 单独提交，说明里写明原因；`deploy/` 和文档一个提交。**代码合并到 master 后、窗口完成前，`pnpm live deploy` 会被控制器拒绝**（方案 6），其余 `pnpm live` 命令照常作用在旧目录上；`deploy_all.sh` 的 live 一步本来就要加 `--skip-live`（见「现状」）。这段时间 live 不能部署新代码，所以窗口安排在合并之后尽快做（P28）。
- [x] 11. 征得用户同意后，改 dev-space 配置（给用户看 diff），先 `dev-space rules vibench` 看规则列表。
- [x] 12. 维护窗口（下面的清单），**先征得用户同意**。
- [x] 13. 窗口之后：改 dev-space 配置并预演；做一次 `deploy`；核对；关 KI-72；写 私有会话归档。

**用 `VIBENCH_LIVE_HOME` 加临时目录演练**（只用假数据，不碰真实的 live 和 `~/.vibench`）

1. 写脚本 `tmp/rehearse-live-move.ts`（放进仓库的 `tmp/`）：建临时目录 `R`，在 `R/checkout`（一个 `git init` 出来的仓库，复制 `deploy/`、yaml、`mise.toml`）里造 `.live/`：一个 450M 的稀疏文件当库（外加一条真实的 `integrity_check` 通过的小库用于核对，大文件只用来量 `VACUUM INTO` 外的 rename 耗时）、60 条指向不存在的 `/Volumes/Backup-test/…` 的绝对路径符号链接、`relay/` 三个 0600 的假身份文件、`run/identity.json`、`live.env`、`dispatcher/sessions/x.jsonl`、`caddy/data`。另外：
   - 在演练用的仓库里给一个任务分支建真实的 worktree 到 `.live/worktrees/<仓库目录名>/7`，留一个未提交的改动。
   - 核对用的小库用 `apps/server/drizzle/` 的迁移建，在「库里的路径」那张表的每一列种几行：还在用的、已回收的、不以 F 开头的、`bytes` 有内容和为空的、`systemAppend` 里带 JSON 引号的路径。
   - 再用同样的迁移建一份 `files` 里 blob 合计几百 MB 的库，只用来量改库这一步的耗时。
2. `HOME=R/home`，`VIBENCH_LIVE_CHECKOUT=R/checkout`，端口三个都换成空闲端口，PATH 放测试用的假 `process-compose`、`curl`、`mise` 等（同 `sandbox.ts`），运行：预演 → `--apply --yes` → 核对 → `--revert --yes` → 再 `--apply`，每次都对照下面的核对项，外加：`git worktree list` 里的路径、`git worktree prune` 之后登记还在、未提交的改动还在、库里各列以 F 和 T 开头的行数。
3. 记录 rename、任务 worktree、改库的耗时；真实的停机时间只能在窗口里测（假工具不代表 Dispatcher 的退出等待）。
4. 演练全程不用真实的 Server 和 Dispatcher，所以不会启动 claude。演练后 `find R -delete` 清理。

### 维护窗口清单

**先征得用户同意**，并和用户约定时间：避开 05:50–06:20 的 dev-space 任务，选没有重要会话的时候。命令都在 `/Users/alice/Code/vibench` 里运行。预计停机 10–25 秒（Dispatcher 最多等 5 秒让 Server 确认事件，加上 process-compose 停止和重新起来、Server 打开 400M 的库、浏览器入口开始答 401）。任务 worktree 和改库预计再加 1–3 秒（推测，以演练量出的为准）。

窗口前（live 照常运行）

- [x] P1 的第一批已在 live 上线（2026-11-13 部署 `139f6fa3`，`live.env` 里有显式的 `VIBENCH_CLAUDE_PROXY`，见 `tmp/2026-11-13-release-install/ri-p1-live.md`；翻默认值的第二批不是前提）；本期代码已在 master，live worktree 停在本期合并之前的提交（合并之后 `deploy` 会被拒绝）。
- [x] 用户决定了「风险与待定」里需用户决定的三项。
- [x] `ls /Volumes/Backup` 能看到盘（预演要看到归档规则；盘没接上，归档和 offsite 规则会被跳过）。
- [x] `pnpm live move-data` 预演：检查输出里的预检全部通过、映射表、库里各列要改的行数（已回收、还在用的分开），贴给用户看。任务 worktree 清单里应当只有 #68：`/Users/alice/Code/vibench-live/.live/worktrees/vibench/68`，分支 `vibench/68`，已登记，没被别人锁住。多出来的项先和用户核对。
- [x] #68（以及清单里别的 Issue）没有 Agent 在工作。预检也会拦，这里是提前请用户停下。

窗口内（用户同意后）

- [x] `pnpm live move-data --apply --yes`。命令依次做：预备份 → 停机 → 给任务 worktree 加锁 → 搬 → 修 git 登记、解锁 → 改库 → 起 → 核对 → 计时。屏幕上记下 `downtimeSeconds`。
- [x] 命令非零退出时，不要重试，按「失败」一节的三种情况处理，并告诉用户。

窗口后核对（对应 PRD 验收标准，逐条打勾）

- [x] `ls -A /Users/alice/Code/vibench-live/.live` 只剩 `caddy cloudflared`（或不存在）；`pnpm -s live dir` 打印 `/Users/alice/.vibench`；`ls -la /Users/alice/.vibench` 权限 0700，有 `data relay backups run dispatcher worktrees live.env dispatcher.toml`，外加 `bin attachments ssh`。
- [x] `pnpm live status`：`running` 为真，`relay.membership` 为 `joined`、`connection` 为 `connected`，`processes` 里两个进程 `Running`。
- [x] `git -C /Users/alice/Code/vibench-live clean -ndx` 的输出里没有 `.live` 之外的 live 数据，也没有 `.live` 里的 `data relay backups live.env`（只可能列出 `caddy`、`cloudflared`）。
- [x] 用户用原来的账号登录 `https://vibench-live.localhost`（用户自己输密码），项目、Issue 和会话记录都在。
- [x] 用户在手机上打开 `app.vibench.dev`，不用重新配对；触发一条推送并收到。
- [x] 窗口前在运行的会话被标为已中断，随后自动恢复（`kb/docs/server-api.md`「Dispatcher 重启之后」）。
- [x] `git -C /Users/alice/Code/vibench worktree list --porcelain`：#68 在 `/Users/alice/.vibench/worktrees/vibench/68`，没有 `locked`、`prunable`，也没有任何 `…/.live/worktrees/…`；`git -C /Users/alice/.vibench/worktrees/vibench/68 status --short` 能正常运行。
- [x] 用户打开 live 的 #68：worktree 卡片上的路径是 `~/.vibench/worktrees/vibench/68`（点「重新检查」后状态正常），Plan V1 仍待审阅。之后什么时候执行 plan 由用户定，执行会话在新路径运行；恢复旧的规划会话预计失败（见「风险与待定」9）。
- [x] `portless list` 里仍有 `vibench-live → 4638`。
- [x] 经用户确认，删除 `caddy/`、`cloudflared/` 并 `rmdir` `.live`（需用户决定的第二项）。
- [x] 用户同意再停一次之后：`pnpm live deploy --yes`；`ls "$(pnpm -s live dir)/backups"` 里出现新的 `2026…` 目录（`status.latestBackup` 按名字排序会显示 `identity-…`，是已知的老问题，别以它为准）；部署成功后新的 yaml 在 live worktree 里。部署和窗口可以合并成一次停机，也可以分开，由用户定。
  - 这次部署同时带上 P1 第二批（`ac9a80a3`，Claude 代理默认改为不用）和 P3b 准备阶段的代码，部署前后按 `kb/next-up.md`「下一次部署 live 时」那条核对设备页的代理。`~/.vibench/bin/vibench` 会从 0.15.1 升到 master 的 CLI（0.19.0 起带安装版的管理命令，见「风险与待定」10）。
- [x] 部署后，用 `pnpm live status` 确认 `unattended.autostart.matches`（没装 plist 时 `enabled` 为假是预期的）。
- [x] 改 dev-space 配置（用户同意）后：`dev-space rules vibench` 看到三条规则和 `related` 里的 `~/.vibench`；`dev-space clean -n -v -p vibench` 里 `live-deploy-snapshots`、`live-migration-backups` 作用在 `~/.vibench/…`，`protect` 的四项（库、`-wal`、`-shm`、`backups/identity-*`）没有出现在可动的清单里，`live-db-offsite` 没有 `source missing`。
- [x] 把 `run/data-move.json` 里的计时抄给用户，并写进 私有会话归档。

回退（只在第一次 `deploy` 之前有效）

- [ ] `pnpm live down --yes` → `pnpm live move-data --revert --yes` → `pnpm live up`（控制器重新判为未搬迁，按旧目录和 live worktree 里的旧 yaml 启动；起不来时用 live worktree 自己的旧控制器 `cd /Users/alice/Code/vibench-live && bash deploy/live.sh up`）→ 核对登录和中转。数据在搬回前后写进的新内容都在，因为 revert 搬的是同一批文件。任务 worktree 的 git 登记和库里的路径由 `--revert` 一起改回；核对 `git worktree list` 里 #68 回到 `…/.live/worktrees/vibench/68`。dev-space 配置改过的话，一并改回。第一次 `deploy` 之后就不能 revert 了，要回到旧状态走 `deployment.md`「回滚」。

### 文档

- `kb/docs/deployment.md`
  - 开头两段：数据目录是 `~/.vibench`，不再是 `.live/`。
  - 「部署」第 3 步的路径、「第一次安装」里 `init` 的说明、「目录与进程」整张表（`.live/…` 全部改成 `~/.vibench/…`，加 `dispatcher/<id>@<host>/`、删掉 `caddy`、`cloudflared` 两行；原来「`~/.vibench` 是 live 的 Dispatcher 的根目录、状态目录和 worktree 由 `dispatcher.toml` 指到别处」那一行改成「数据目录本身」）、「隔离」里关于独立目录的第一条。
  - 「正式环境」开头或「隔离」：P2 之后到 P3b 之前，`~/.vibench` 已是安装版的布局，但 live 仍由 `pnpm live` 管，不要在它上面运行 `install.sh` 或 `vibench setup|upgrade|rollback|service`（见「风险与待定」10）。
  - 「命令」表加 `move-data`（一次性，窗口之后写成「已完成，P3b 删除」或直接删，看那时代码是否还在）。
  - 「备份归档到 备份盘」：规则表、对 live 的影响、「搬动 `.live/` 时」那条（改成「搬动 `~/.vibench` 时」）、备份盘 上有新旧两棵目录树。
  - 「主机的身份文件」里 `.live/relay`、`.live/backups/identity-…` 的路径；「主机加入中转」一节里「live 固定为 `.live/relay`」和「Noise 密钥的生成与校验」里的路径；「出了问题看哪里」最后一行（「`.live/` 被删了」改成 `~/.vibench` 被删）；「回滚」里的 `LIVE=$(pnpm -s live dir)` 不用改。
  - live 的「无人值守」（不是「安装版」下面那个）：plist 里的数据目录是 `~/.vibench`。
  - 新增「第一次搬迁（P2）」一小节，记录实际停机时间、rename 的做法、任务 worktree 的处理（加锁、`repair`、改库的列），供 P3b 参考。
- 根 `AGENTS.md`「正式环境（live）」：代码在 `vibench-live/`，数据和密钥在 `~/.vibench`（`pnpm live dir`）；改写「不要读或删 `.live/` 里的敏感文件」为「不要读或删 `~/.vibench` 里的 `data relay run live.env backups/identity-*`」；`git clean -x`、`git stash --all` 那句改成「现在碰不到正式数据；主仓库里 2026-09-29 的旧 `.live/` 是废弃的」。`.gitignore` 的 `.live/` 保留（主仓库里还有旧目录）。
- `kb/known-issues.md`：**KI-72 关闭条件**：窗口后核对里「`git clean -ndx` 不列 live 数据」「`dir` 打印 `~/.vibench`」「第一次部署成功、新快照在 `~/.vibench/backups/`」「dev-space 预演通过」四项都完成。条目整条删除，结果写进 私有会话归档。KI-71 的路径改成 `~/.vibench/live.env`、`~/.vibench/dispatcher.toml`，并写明「不在仓库里了，同一个用户仍读得到」（总 plan 已说明它不因这次消失）。风险 1 选 A 时，新登记一条「重开老 Issue 会在旧路径 `vibench-live/.live/worktrees/…` 重建 worktree」，选 A' 不用。
- `kb/next-up.md`：加两条后续——主仓库里 2026-09-29 的旧 `.live/` 里还有一份过期的 `live.env`，何时清理由用户定；备份盘 上旧的 `Code/vibench-live/.live/` 归档树在 P3b 之后是否并入新树。

### 测试与验证

测试都在 `deploy/test/live.test.ts`（沙箱用 `HOME=root`，假工具，git 是真的）；前缀「新」的是本期新增的。要真实表结构的用例，库按 `apps/server/drizzle/<目录>/migration.sql` 的目录名顺序建（现在 51 个），每个测试文件只建一次、各用例复制，免得超过 5 秒。

| PRD 验收标准 | 测试 / 验证 |
|---|---|
| live worktree 里没有 `.live/`；`git clean -ndx` 不列 live 数据 | 新：默认 home 是 `<HOME>/.vibench`，`init` + `deploy` 之后 live checkout 里没有 `.live`，`git -C <live> clean -ndx` 的输出不含 home 里的任何文件。新：`VIBENCH_LIVE_HOME` 指到 live checkout 里面、主仓库里面、开发 worktree 里面、`~/.vibench.dev` 上，都被 `validatePaths` 拒绝；符号链接别名同样拒绝（现有 alias 用例改路径）。新：`move-data --apply` 之后 `.live` 下只剩 `caddy`、`cloudflared`。窗口里：核对清单 |
| 原账号登录，项目、Issue、会话记录都在 | 新：往旧库里种几行（`seed`），搬完用新路径读到同样的行、`integrity_check` 为 ok、库文件 `ino` 与搬前相同。新：`dispatcher/` 下的文件搬到 `dispatcher/<id>@127.0.0.1_<端口>/`，且 `dispatcher.toml` 里的 `state_dir` 是这个路径、`worktree_root` 是 `<home>/worktrees`（改现有 `host configuration cannot redirect…` 用例的断言）。新：状态目录名与 `apps/dispatcher/src/config.ts` 的 `defaultStateDir` 一致（读源码做正则匹配）。窗口里：用户登录核对 |
| 中转已连接，手机不用重新配对，推送照常 | 新：搬迁前后 `relay/` 三个身份文件的 SHA-256 相同、权限仍是 0600，目录 0700，`owner.sqlite` 不变；`VIBENCH_RELAY_STATE_DIR` 指向新的 `relay/`（yaml 文本测试，改现有 `relay.test.ts` 的断言）。窗口里：`pnpm live status` 的 `relay.connection`、手机打开托管站、收一条推送 |
| 搬完之后做一次部署成功，新快照在 `~/.vibench/backups/` | 现有的 deploy 用例（快照标注代码版本、每次部署各留一份、先停再备份、失败保留备份）在新默认 home 下全部通过。新：`backups/` 里有指向不存在目标的绝对路径符号链接时，`deploy`、`status` 照常成功且不跟随链接，链接 `readlink` 不变（搬迁和部署各验一次）。窗口里：部署后 `ls` 新目录 |
| 任务 worktree 在新路径，git 登记正常，之后的会话在新路径运行 | 新：沙箱里用真实的 git，在 `<L>/worktrees/<仓库目录名>/7` 建一个登记的 worktree，留一个未提交的改动。`--apply` 之后：主仓库 `git worktree list --porcelain` 有新路径、没有旧路径，没有 `locked`、`prunable`；再跑一次 `git worktree prune`，登记还在；未提交的改动还在。`--revert` 之后回到旧路径，同样核对。新：库用 `apps/server/drizzle/` 的迁移建（守住列名），在「库里的路径」每一列种行：搬完以 F 开头的全部变成 T 开头，`systemAppend` 里 JSON 引起来的路径也换了；不以 F 开头的行、`prompt`、`transcriptPath`、`bytes` 有内容的文件路径一个字节不变；预先以 T 开头的行 `--revert` 不动，其余以 T 开头的改回 F。新：预演打印的各列行数和库里一致（已回收、还在用的分开）。窗口里：`git worktree list`、#68 的页面 |
| dev-space 预演里规则作用在新位置，库和身份文件受保护 | 无法在本仓库测试（另一个仓库）。窗口里按清单跑 `dev-space rules vibench`、`dev-space clean -n -v -p vibench`，并确认没有 `source missing`、没有 `protect` 的项被列为可动 |
| 记录实际停机时长 | 新：`--apply` 之后 `run/data-move.json` 有 `stopSeconds renameMs startSeconds downtimeSeconds`，是数字且 `downtimeSeconds >= stopSeconds`。新：假工具的调用顺序：预备份（`backup.json` 的 `at`）早于 `process-compose` 的 stop/down，rename 晚于 down、早于 up。窗口里：读真实数值 |

安全与回退（对应「出了问题」一条）

- 新：预演不写任何东西（home 里没有新文件、旧目录原样、没有 `process-compose` 调用、任务 worktree 没有被加锁、库的 `mtime` 不变）。
- 新：每项预检不满足都退出且什么都没动：库不存在、目标已存在、`st_dev` 不同（用 `statfs` 不好造，改成把设备比较抽成可注入的函数测）、还在用的任务 worktree 所属的 Issue 有会话在回合中、git 版本太旧（假 `git --version`）、live 在运行时直接 `--revert`。
- 新：任务 worktree 事先被别人锁住时，命令照样搬、照样 `repair`，结束后锁还在（不解别人的锁）。没登记的残留目录照样随 `worktrees/` 搬走，命令只打印它。
- 新：`move-data --apply` 缺 `--yes` 拒绝。
- 新：未搬迁时（旧目录有库，`~/.vibench` 里没有）：`init`、`deploy` 失败并提示 `move-data`；`status`、`dir`、`up`、`down` 作用在旧目录上，标准错误里有一行提示，`dir` 打印旧路径；`up` 写出的 `dispatcher.toml` 里 `state_dir` 仍是平铺的 `<旧目录>/dispatcher`，传给 process-compose 的环境里没有 `VIBENCH_HOME`；`~/.vibench` 里什么也没建。显式设了 `VIBENCH_LIVE_HOME` 时不走这条判断。
- 新：搬迁标记是 `moving` 时，除 `help` 和 `move-data` 外的命令都失败。
- 新：在第三个 rename 之后让假工具失败（`TEST_FAIL_MOVE_AT`，映射表的顺序要让 `worktrees/` 在前三个里），标记是 `moving`，除 `help` 和 `move-data` 外的命令被拒；这时任务 worktree 是锁着的，`git worktree prune` 不删它的登记；`--resume` 完成剩余、修好登记、解锁、改库，并通过核对；单独再测 `--revert` 还原到搬前的完全相同的树（逐文件 `ino`、链接目标、权限）。
- 新：搬迁后 `start()` 失败（`TEST_FAIL_START`）时数据停在新位置，命令非零退出，标记是 `moved`，任务 worktree 已在新路径登记、已解锁，库已改好。
- 新：改库时失败（注入，比如事务里第二条语句报错）：库原样（事务回滚），标记是 `moving`，`--resume` 之后改好。
- 新：旧位置若有任务 worktree 路径（`legacyHome/worktrees` 下）注册在 git 里，`validatePaths` 豁免，不让 `pnpm live` 整体报错。
- 新：plist 已存在且 home 不同时，`move-data` 输出 `autostart on --replace` 的提示；`plistMatches` 对新 home 仍工作（现有 autostart 用例换路径）。
- 新：yaml 文本测试：两个进程都设了 `VIBENCH_HOME`；`env_file`、`VIBENCH_DB_PATH`、`VIBENCH_RELAY_STATE_DIR` 仍是 `${VIBENCH_LIVE_HOME}` 开头，没有写死 `.live`。

收尾：在 `deploy/` 里只跑相关文件（`pnpm test test/live.test.ts`），根目录跑 `pnpm test:deploy`，再 `pnpm test --changed`、`pnpm typecheck`。`test:hosted` 不跑：本期没有碰托管专属的代码。按总 plan 的要求，本期改了 live 的数据位置，不涉及 Server 会话逻辑和协议，所以验收步骤不需要对着真实的 claude 走 `kb/docs/acceptance-steps.md`，只有窗口里的实机核对。

### 风险与待定

1. **需用户决定：已回收的 worktree 的旧路径要不要一起改**。还在用的 worktree 必须改（P27，方案 9）。`issue_worktrees.path` 是「永不改变，重建在原路径」，所以已回收的那些不改的话，重新打开它们的 Issue 时，Dispatcher 会在 `…/vibench-live/.live/worktrees/…` 重建。可选做法：
   - **A'（推荐，本设计的默认，方案 10）**：同一条前缀规则，已回收的也改。重开老 Issue 时在 `~/.vibench/worktrees/…` 重建，`.live/` 不会再出现在 live worktree 里（`git clean -x` 删不到），P3b 删 live worktree（步骤 14）时也不会连带删掉嵌在 `.live/worktrees` 里的重建目录。代价：重开的老 Issue 如果用的是 Claude，旧会话恢复不了，要新开会话；会话说明里列着旧会话记录的路径，Agent 读得到。Codex 的预计照样能恢复。这和 #68 是同一种代价，用户已接受。
   - A（原方案的变体）：只改还在用的（`recycledAt` 为空的 `issue_worktrees` 行，和这些 Issue 的会话、文件），已回收的不改，`validatePaths` 豁免旧根目录下的任务 worktree。重开老 Issue 在旧路径重建，Claude 的旧会话还能恢复。代价：`.live/` 会重新出现在 live worktree 里；P3b 删 live worktree 之前要先确认里面没有这种目录（P3b 步骤 14 已有这项检查）；改库的条件要按 Issue 区分，多一层；还要把「重开老 Issue 会在旧路径重建 worktree」登记为已知问题。
   - B（否决）：再挪 `~/.claude/projects/<按旧路径编码的目录>`，让旧的 Claude 会话能恢复。碰 Claude 的配置目录（`live.env` 允许 `CLAUDE_CONFIG_DIR`），用户已接受旧会话接不上，不做。以后真要救某一条，可以手动把那个目录复制（不是挪）一份到新路径对应的名字下，推测这样 `resume` 就能找到，没实测。
   预演会分开打印已回收、还在用的行数，用户据此选择。
2. **需用户决定：`caddy/`、`cloudflared/`**。建议删除（见数据变动），用户不同意就留在 `.live/`，那样验收标准「live worktree 里没有 `.live/`」要写成「`.live/` 里没有任何数据」。
3. **需用户决定（轻）：dev-space 归档的两棵树**。接受 备份盘 上同时有 `Archive/demo/Code/vibench-live/.live/…`（旧）和 `Archive/demo/.vibench/…`（新）。
4. **与 P1 的接口**（已按 P1 的 Tech Design 核对）：
   - 放行：Dispatcher 靠 `VIBENCH_INSTALLED=1`（P1 写进 `process-compose.live.yaml`，P3b 把 live 换成安装版后删掉）；Server 始终不读 `VIBENCH_HOME`，库和中转状态的路径都由启动方显式给出（本期是 yaml，P3b 是 `vibench service-run`），所以不需要守卫。
   - `installLocal(source, { home, permitProduction, onlyUpgrade })`：现在传 `vibenchHome`，改成传 `home`（平时都是 `~/.vibench`，见「逻辑变动」）和 `permitProduction: true`，仍是 `onlyUpgrade`（P3b 再改）。
   - P1 第二批（`ac9a80a3`，Claude 代理默认改为不用）已合并、没部署：它删了 `live.ts` 的 `CLAUDE_PROXY`，`waitForProxy` 没配就不等。窗口里新控制器起的是旧构建：`live.env` 显式写了 `VIBENCH_CLAUDE_PROXY`，`configure()` 照样写 `claude_proxy`，旧 Dispatcher 读它，行为不变。搬完后的第一次部署同时带上第二批，按 `kb/next-up.md` 那条核对。
   - Dispatcher 配置：live 仍用显式 `--config <home>/dispatcher.toml`，这个路径恰好就是 D5 的默认位置，两者不冲突；P3b 改成配对后去掉 `--config`。
5. **控制器不读 `VIBENCH_HOME`**（方案 1）与 D1 的字面不同，但 D1 只列了 Server、Dispatcher、命令行和安装脚本。若用户希望统一，要先解决 dev 会话环境里会带 `VIBENCH_HOME` 的问题。
6. **窗口里会中断会话**：正在进行的会话被结束后自动恢复，和每次部署一样；PRD 已写明。窗口前请用户确认没有不能中断的会话。旧位置任务 worktree 里的会话例外：它们在工作时预检直接拒绝，因为换了目录以后 Claude 的自动恢复会失败。
7. **偶发风险**：备份盘 没接上时，窗口后的 dev-space 预演会跳过归档规则，看不出来对不对，所以清单里把接盘放在前面；`owner.sqlite-journal`（512 字节）是旧的残留，随 `owner.sqlite` 一起搬，Server 起来时按原有逻辑处理；`~/.vibench/relay/control.sock` 的路径长度远小于 macOS 的 104 字节上限（沙箱里的临时目录要留意，用例里断言长度）。
8. **不在本期**：身份文件和 `live.env` 的离机备份、备份盘 副本加密、清理旧备份，沿用 PRD 的「不做的事」。`status.latestBackup` 按名字取最后一个（会显示 `identity-…`）的老问题不顺手改。
9. **#68 搬完以后**（P27，写给用户）：
   - Issue 页：worktree 卡片的路径是 `~/.vibench/worktrees/vibench/68`，分支、目标不变；状态以下一次查看为准，可以点「重新检查」。时间线里旧条目的文字还是旧路径（历史不改）。
   - 待审阅的 Plan V1 还在（`kb/next-up.md` 记的状态，没读库核对），内容存在库里。**执行 plan** 新开一条执行会话，`cwd` 和放置说明都按新路径生成；第一条消息指向的规划会话记录（Claude 的话在 `~/.claude/projects/` 下按旧路径起名的目录里）搬迁不动它，读得到。所以推荐用执行 plan（或新建会话）继续。
   - **给旧的规划会话发消息、发回 plan 批注、恢复它**，都要先恢复那条会话。Claude 的会话预计失败：找不到会话记录（`No conversation found`），会话进 `error`，Issue 显示出了问题（推测，没实测）。之后照样可以执行 plan 或新建会话。Codex 的会话预计能恢复，但线程里还是旧路径的放置说明。
   - #68 的分支在 2026-11-14 落后 master 87 个提交，和搬迁无关。
10. **P2 之后到 P3b 之前的 `~/.vibench`**：数据已经是安装版的布局，第一次部署后 `bin/vibench` 也换成带管理命令的 CLI（0.19.0 起），但 live 仍由 process-compose 运行。这段时间不要在它上面运行 `install.sh` 或 `vibench setup|upgrade|rollback|service`：
   - `setup` 因为没有 `current` 会拒绝；
   - `upgrade --from` 会先装进 `versions/`、给库拍快照，最后因为没有 `config.toml` 失败（P3b 准备阶段验收的附带发现），之后 `setup` 就不再拒绝了，可能在 4630 上再起一个 Server（推测，没实测）；
   - `deploy_all.sh` 读不到 `vibench status --json` 的构建号会拒绝，P3b 之前一律加 `--skip-live`。
   本期只在 `deployment.md` 写明这段时间只用 `pnpm live`，不改 CLI；P3b 的窗口安排在 P2 之后尽快做。
11. **与 P3a、P3b 的接口**（2026-11-14 核对）：
    - P3b 的回退用 `db-tools clear-device-token`（`a1df5192`），owner 锁目录默认是库上两级的 `relay/`：P2 之后库在 `~/.vibench/data/vibench.sqlite`，正好对上 `~/.vibench/relay`。
    - P3b 的 `config import-live-env ~/.vibench/live.env` 读的就是 P2 搬过去的 `live.env`；合并 `dispatcher.toml` 时保留 `state_dir`、`worktree_root`，P2 写的是 D3 布局的值。
    - P3b 前提里「#68 已回收」改成了「任务 worktree 已随 P2 搬好」（同日改）。P3b 步骤 14 删 live worktree 前确认 `.live` 不存在或为空：风险 1 选 A 时这一条要认真看。
    - P3a 的 D3 布局里另有 `versions/ current config.toml logs/ ssh-gate/`，P2 都不建、不碰；搬迁的目标名不和它们重叠。
