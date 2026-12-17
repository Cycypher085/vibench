---
created: 2026-12-17
tags:
  - release
  - github
  - hosted
---

# 四期：一条命令把作者正在用的版本发成稳定版，发出 1.0.0

> 属于[分发总 plan](index.md)，依赖前三期。开始前仓库已公开；onboarding 的 `Vibench.app` 已经在 live 上，而且 Atlas 已用 `use-app` 换过去。机器的角色见总 plan 开头。

## PRD

### 背景

发稳定版要同时换 GitHub 上的包、app.vibench.dev 的网页和「最新版本是哪个」。手工做容易漏一处，漏了受邀者就连不上。

### 目标

作者用一条命令发布稳定版。中间任何一步失败，受邀者看到的仍是上一个版本。

### 功能与交互

**发常规版**

1. 用 `deploy_all.sh` 照常发布到自己的 live，用上几天。
2. 写变更说明：`CHANGELOG.md` 加一节 `## 1.1.0`，写给用户看，三到六行。
3. `pnpm release stable 1.1.0`。它找出 live 正在跑的那个包，打印计划：
   - 版本、来源提交、这个包在 live 上跑了几天、变更说明
   - 和上一个稳定版比：接口、协议、表结构变没变，手机会不会受影响
   - 要做的步骤
4. 命令准备好包后停下，给出在验收机上升级的命令。在 node 的长期账号里升级、看过，回来确认。
5. 它上传到 GitHub、更新 app.vibench.dev，再从外面实际下载核对一遍，打印结果。
6. 安装、设置或授权有改动的版本（1.0.0 一定算），再在 node 上开一个全新账号，用公开的命令装一遍。**通过之后才通知受邀者或发邀请码。**

**发修复版**（用户已定，Q20）：

1. 修复先合进 master。
2. 从最新稳定版的 tag 开临时分支 `stable/1.0`，只挑修复的提交。
3. `pnpm release stable 1.0.1 --ref stable/1.0`。这种包作者的 live 没跑过，所以命令会构建一个新包，跑完整的托管检查，并要求先在验收机的长期账号里升级过。改了接口、协议或表结构就拒绝。
4. 发完删掉分支，本地和远端都删。tag `v1.0.1` 留着，源码不会丢；下一次急修从它开。

**发错了**

| 情况 | 怎么办 |
|---|---|
| 发布命令中途失败 | 打印停在哪一步。更新 app.vibench.dev 之前失败，用户那边什么都没变；重跑同一条命令接着做 |
| 刚发就发现有问题 | `pnpm release withdraw 1.1.0`：网页和「最新版本」退回上一个，GitHub 上标成预发布。没升级的人不会再看到它 |
| 已经有人升级了 | 优先发修复版。受影响的人可以 `vibench rollback`，命令会说明数据的影响 |

**和 `deploy_all.sh` 的关系**：两条命令互不调用。`deploy_all.sh` 管作者自己的三处，不碰稳定版；`pnpm release stable` 只碰 GitHub 和 app.vibench.dev，不碰 live、nightly 站和中转。稳定版需要的中转，作者的日常发布已经先发上去了。

**发布节奏**（建议，命令不限制）：常规版两周一次左右，来源包在 live 上至少跑三天，不足时命令提醒一句。

### 不做的事

- 不做 CI 自动发布，不做定时发布。
- 不从 master 直接发：常规版只能来自 live 正在跑的包。
- 变更说明不自动从提交生成。

### 验收标准

- [ ] GitHub 上的包和 live 上跑的那个包，SHA-256 相同。
- [ ] 在更新 app.vibench.dev 之前的任意一步中断，`release.json` 和网页都还是上一个版本。
- [ ] 发布之后，用落地页的命令装到的就是新版本，app.vibench.dev 能连上它。
- [ ] 改了接口的包不能发成修复版。
- [ ] 撤回之后，`vibench upgrade --check` 不再提示那个版本。
- [ ] 1.0.0 发布，落地页的安装命令可用。

## Tech Design

### 方案

| # | 决定 | 理由 / 否决的备选 |
|---|---|---|
| P1 | **GitHub 先公开，app 站最后换** | app 站一换，四处同时生效（总 plan S2），它前面的步骤都可以放弃 |
| P2 | 提升只复制 tar 并改名，另写 `release.json` | tar 一个字节不变，作者跑过的就是用户装的 |
| P3 | app 站的网页从同一个提交、用 `app` 档案构建 | 网页的地址写死在构建里，nightly 的那份不能用 |
| P4 | 每个 Release 的资产：包、`release.json`、`SHA256SUMS`、`install.sh` | 不再单独放网页和中转的包，它们是给自建用的，推迟 |
| P5 | 状态写在 `tmp/release/<版本>/state.json`，重跑时跳过做完的步骤并重新核对哈希 | 上传 61 MB 经代理，是最容易断的一步 |

### 数据变动

- 新文件 `CHANGELOG.md`（根目录，中文）。`release.json` 的 `notes` 取对应的一节。
- `apps/cli/package.json` 的 `version` 在发布 1.0.0 之后改成 1.1.0：日常包的版本取自它，之后是 `1.1.0-local.<时间>`，比 1.0.0 新。之后每发一个常规版加一次，由发布命令结尾提醒。

### 接口变动

- `pnpm release stable <x.y.z> [--ref <分支>] [--dry-run] [--yes]`
- `pnpm release withdraw <x.y.z> --yes`
- `pnpm hosted build --profile app --release <release.json> --install-script <install.sh>`：把两个文件放进网页的发布包，写进它的文件清单。`--profile app` 不给它们就拒绝构建，`nightly` 给了也拒绝。

### 风险与待定

- **发布和推 tag 都是公开动作**，每次发布由用户发起或同意。
- **`app` 那份网页没有被作者日常用过**，只有地址和安全策略和 nightly 不同。靠提交当时的托管检查、本机演练，以及在验收机上连一次来兜底。
- **首次发布时 app 站从旧网页跳到 1.0.0**：Orbit 还连着 app.vibench.dev，不升级手机就连不上它。它不再是验收机，什么时候升由用户定。它上次记录的版本早于 0.32.3，升之前先看 `vibench status`，是的话要先过 0.32.3 这个过渡版。
- **在 node 上建账号、登录 Agent、发邀请码都要用户动手**，见「验收机」。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `pnpm release build|verify` 在 `deploy/release/cli.ts`。构建的通道只许 `local`、`nightly`；清单类型已经有 `stable`。
- 作者每次发布的 tar 留在 `tmp/releases/vibench/`，旁边有它的 `release.json`。`vibench status --json` 给出 live 的版本和提交。
- `remote.py` 的探活会逐个核对网页包里每个非 asset 文件的状态码、字节和 Content-Type，所以新加的两个文件自动在核对之内。失败切回上一个。
- `apps/web/src/lib/shell-protocol.ts` 的 `NOT_IN_SHELL` 列出离线外壳不管的文件。

### 逻辑变动

新文件 `deploy/release/stable.ts`，步骤：

| 步 | 做什么 | 失败时 |
|---|---|---|
| 1 检查 | 版本号比上一个稳定版高；`gh auth status`；提交已推到远端；`CHANGELOG.md` 有这一节；`vibench.dev/install.sh` 跳转正确；仓库是公开的 | 什么都没动 |
| 2 取包 | 按 live 的版本找 `tmp/releases/vibench/` 里的 tar，核对它的 `contentId` 和 `~/.vibench/current/build.json` 相同；拒绝没签名、没带 `Vibench.app`、测试用的包。修复版改为构建 | 同上 |
| 3 比较 | 和上一个稳定版的 `build.json` 比接口、隧道、协议版本和迁移条数。修复版有一项不同就拒绝 | 同上 |
| 4 准备 | 写新的 `release.json` 和 `SHA256SUMS`，跑现有的 `verify`；构建 `app` 网页，核对两边提交、接口版本一致；本机演练 | 同上 |
| 5 验收机 | 打印在长期账号里运行的 `vibench upgrade --from`，等确认。有 `--yes` 时要求状态里已记录验收过 | 同上 |
| 6 GitHub | 建草稿，上传，核对 GitHub 返回的摘要，再公开 `v<版本>` | 草稿留着，重跑续传 |
| 7 app 站 | `pnpm hosted deploy --profile app` | 现有事务自动切回；GitHub 上多出一个没人被引到的版本 |
| 8 外部核对 | 取 `app.vibench.dev/release.json`；用落地页的命令加 `--no-setup` 装到临时的 `VIBENCH_HOME`，核对 `contentId` | 报告，由人决定撤不撤回 |

- 第 4 步的托管检查：来源提交在 `deploy_all.sh` 发布时已经整套跑过，日志在就复用，不在就跑。
- 第 8 步的临时安装会往 `~/.zprofile` 加 PATH：安装时把 `HOME` 也指向临时目录。
- `withdraw`：`pnpm hosted rollback --profile app` 到上一个稳定版的提交，再把 Release 标成预发布。只有一个稳定版时拒绝。
- `NOT_IN_SHELL` 加 `release.json`、`install.sh`。
- 结尾打印要跟着做的：更新中转的稳定版样例（二期）、改 CLI 的版本号、通知受邀者。
- 用法和出错处理写进 `kb/docs/deployment.md`「发布稳定版」。

### 实施步骤

- [ ] 1. `hosted build` 的两个附加文件，`NOT_IN_SHELL`
- [ ] 2. `stable.ts`、`withdraw`（测试先行）
- [ ] 3. `vibench.dev/install.sh` 的跳转，随落地页一起配（先问用户，由 deploy 仓库的会话做）
- [ ] 4. `--dry-run` 走一遍，核对计划
- [ ] 5. **问用户**，在 node 的长期账号里升级到 1.0.0 的候选包，按「验收机」的表一走
- [ ] 6. **问用户**，发布 1.0.0。这时还没有邀请任何人
- [ ] 7. 在 node 的全新账号里按「验收机」的表二走，和 onboarding 的整体验收合并成一次（授权框点过就回不去）
- [ ] 8. 表二通过后，落地页放上安装命令，用户开始发邀请码
- [ ] 9. 用户定时间，升级 Orbit

### 测试与验证

- **`deploy/test/` 的新用例**，假的 `gh`、`pnpm hosted`、`vibench status`：
  - 步骤的先后；在每一步注入失败，断言 app 站那一步没有被调用，重跑从断点继续。
  - tar 换了一个字节、`contentId` 和 live 不同、没签名、测试包，都拒绝。
  - 修复版四项比较各拒绝一次。
  - `withdraw` 的目标和顺序。
- **`pnpm test:publish`**：带两个附加文件的网页包在真实 Caddy 下能取到，字节和 Content-Type 都对。
- **验收机**：见下面一节。
- 1.0.0 发布前，作为分期工作的最终验证在根目录跑一次 `pnpm test:all`，先和用户说明耗时。
- **1.1.0 时补验**（记进 `kb/next-up.md`）：首页出现更新卡片；不带参数升级；手机等 Mac 升级后才换网页。

### 验收机

用 node（用户定，Q18）。它是 live 的子设备，这带来两个限制：

- **它现在的安装不能当证据。** 子设备的程序是从 Atlas 下载、跟着 live 自动更新的，没走过安装脚本、`setup`、Server、中转，也没经过 GitHub 和 app.vibench.dev。
- **它原来的账号不能拿来装。** 那个账号的 `~/.vibench` 正在给 live 用，再装一套主机会互相覆盖。

所以在 node 上另建 macOS 账号，每个账号有自己的 `~/.vibench`、后台服务和系统授权，原来的子设备照常工作。

| 账号 | 用途 | 留多久 |
|---|---|---|
| 长期账号 | 发布前验升级。一直装着稳定版，经 app.vibench.dev 连接，像一个真实的受邀者 | 一直留着 |
| 全新账号 | 发布后验首次安装 | 用完就删，下次再建 |

**「别人的 Mac 上能装上」要满足下面全部，才算数**：

- 账号是刚建的：没有 `~/.vibench`，没有给过 Vibench 任何系统授权，没有从别的账号或 Atlas 拷过文件。
- 在这个账号的图形界面里打开终端，粘贴落地页上的那一行命令。不给 `--package`，不设任何 Vibench 的环境变量。
- 包从公开的 GitHub 地址下载，不登录 GitHub，不经 tailnet 和 Atlas。
- 用一个新的邀请码加入中转，在手机上经 app.vibench.dev 打开。
- 走到第一个 Coordinator 给出回复，中间没有人去改文件或补命令。装 Agent、登录和点授权开关除外。

只经 ssh 装、在原来的账号里装、用 `--package` 装，都只算预演：后台服务和授权框要图形登录才有，`--package` 又跳过了下载这一段。

**表一：发布前，长期账号**

| 走什么 | 看什么 |
|---|---|
| 1.0.0 时先装上一个带 App 的日常包，再 `vibench upgrade --from <候选包>`；以后直接从上一个稳定版升 | 数据在，服务正常，授权没丢 |
| 会话工作中升级 | 升级后自动接着做（`verification-steps.md` 第 9 步） |
| `vibench rollback` 再升级 | 两次都正常，有关于手机的那句说明 |
| 回到原来的账号 | 子设备仍然在线，能跑一条会话 |

发布之后在这个账号里再看一次：经 app.vibench.dev 能连上。从 1.1.0 起，正式发布后也用不带参数的 `vibench upgrade` 升一次。

**表二：发布后、发邀请之前，全新账号**

| 走什么 | 看什么 |
|---|---|
| 落地页的命令 | 下载、校验、进入 `setup`，不用另开终端 |
| 向导走完 | 授权框显示「Vibench」，第一个 Coordinator 有回复 |
| 手机配对 | 经 app.vibench.dev 能用，收到一条推送 |
| 注销再登录 | 后台服务自己起来 |

**表二和 [onboarding 的整体验收](../2026-12-17-onboarding/index.md#测试与验证)是同一次**，不各走一遍：

- 先走表二，它就是那边的第一行「从安装命令到第一个 Coordinator 回复」。授权框点过就回不去，这一遍只有一次机会，脚本事先排好。
- 再接着走那边其余几行：会话里截屏、点按钮、连局域网；只登录 Codex、只登录 Antigravity 各走一遍。后两遍换新的 `VIBENCH_HOME`，开始前先 `vibench uninstall` 上一套，因为一个账号里后台服务的名字是固定的，两套会互相顶掉。
- 后两遍的授权已经给过，只验向导，不算首次安装的证据。

没通过就不发邀请，用 `pnpm release withdraw` 撤回，或发 1.0.1（1.0.0 是第一个稳定版，没有上一个可退，只能发 1.0.1）。

**用户要做的**：

1. 在 node 的系统设置里建这两个账号，用快速用户切换登录，**原来的账号保持登录**，注销它会让子设备离线。
2. 在新账号里登录一个 Agent，点授权开关。
3. 给每个账号一个中转邀请码。

**做之前和做完要注意的**：

- **两个账号的 Server 会抢同一组端口。** 验全新账号之前，先在长期账号里停掉服务并注销。原来的账号没有 Server，不冲突（2026-12-17 查过，4630、4638 都空着）。
- **Claude 在这台机器上要走本机代理**，`setup` 问到时照填，规则见 `kb/docs/claude-safety.md`。程序用机器上已有的，不为验收装卸工具。
- 删全新账号之前先 `vibench relay leave --yes` 和 `vibench uninstall`，再由用户删账号。

**它证明不了的**：什么都没装的 Mac（没有 Homebrew、代理和 Agent），以及比它旧的 macOS。第一批受邀者里挑一两个这样的人，装的时候在线陪着，结果记进 `kb/next-up.md`。
