---
created: 2026-11-13
tags:
  - release
  - install
  - live
  - open-source
  - plan
---

# 把 Vibench 做成开发者一行命令就能装上的正式版本，作者自己的正式环境也照此安装和升级

讨论经过和现场调查见 `tmp/2026-11-13-release-install/briefing.md`。

## PRD

### 背景

- **现在只有作者这台 Mac 能用 Vibench。** 正式环境（live）跑在开发仓库旁边的一个 git worktree 里，每次部署都在那里现场安装依赖、编译。部署要用到 mise、pnpm、process-compose、envops 和 Portless。Claude 的代理默认指向作者本机的 Clash。加入中转的邀请码只能由作者在 VPS 上手工生成。
- **正式数据放在项目目录下的 `.live/` 里，不安全。** 在这个 worktree 里运行 `git clean -x` 会把库、主机身份和本机备份一起删掉（KI-72）。磁盘整理工具也把它当成项目文件处理。另外，开发环境和正式环境在 `~/.vibench` 里共用命令行、附件和 SSH 目录。
- **作者准备公开发布**：面向开发者开源，托管站只给受邀用户用。

### 目标

- 开发者在 GitHub 上找到 Vibench，用一行命令安装，照着 README 做完就能在手机上用。
- 作者自己的正式环境也用同一套安装和升级方式。开发和测试碰不到正式数据。
- 提供两个通道：nightly 是作者每天在用的构建；稳定版从跑过一段时间的 nightly 原样提升，第一版是 1.0.0。

### 各期共用的概念

| 概念 | 含义 |
|---|---|
| Vibench 根目录 | 一台 Mac 上 Vibench 全部文件所在的目录。正式安装用 `~/.vibench`，作者的开发环境用 `~/.vibench.dev`，自动测试各用自己的临时目录。正式数据只放在 `~/.vibench` |
| 主机 | 装了 Server 的那台 Mac，项目、数据和主机身份都在它上面。子设备只装 Dispatcher，接到主机上 |
| 发布包 | 一个版本的全部可运行文件，自带运行时，不需要在用户的机器上编译 |
| 通道 | stable 或 nightly，主机安装时选定。通道决定从哪里取更新，以及手机连哪个托管站（app.vibench.dev 或 nightly.vibench.dev）。通行密钥、推送订阅和配对都是按托管站存的，所以换通道要重新配对所有设备 |
| `vibench` 命令 | 只有一个命令。人在安装后用它做管理：setup、upgrade、rollback、status、配对等；Agent 在会话里用它查 Issue。Agent 的会话里不能运行管理子命令 |

### 分期

| 期 | spec | 内容 |
|---|---|---|
| P1 | [根目录与开发隔离](vibench-home.md) | 引入可配置的 Vibench 根目录；dev、`pnpm stack` 和测试搬出 `~/.vibench`；Claude 代理默认不用，改为读配置 |
| P2 | [live 数据搬进 `~/.vibench`](live-data-move.md) | live 的数据从 worktree 里的 `.live/` 搬到 `~/.vibench`，停机不到 1 分钟；备份规则跟着改 |
| P3a | [发布包与安装](release-package.md) | 发布包、`vibench` 命令、后台服务、安装脚本、升级与回滚、子设备接入；在一个测试账号上验收，不碰 live |
| P3b | [作者的 live 换成安装版](live-switch.md) | 作者的 live 改用发布包安装；稳定运行后取消 live worktree 和 live 分支；node 接到 live 当子设备（Orbit 保持独立主机，P3b 决定 P18） |
| P4 | [公开仓库](open-source.md) | 在当前仓库上做泄漏扫描和整理，补许可证和 README，然后公开 |
| P5 | [发布通道与 1.0.0](release-channels.md) | GitHub Release 上的 stable 和 nightly、nightly 托管站、自建指南、提升出 1.0.0；app 站只服务最新一个稳定版 |
| P5b | [托管站多版本](hosted-multiversion.md) | app.vibench.dev 同时服务最近 2 个稳定版的主机；做完才开始邀请别人 |

### 各期都不做的事

- 单个二进制、Homebrew、菜单栏 App。
- Intel Mac 和 Linux 主机。只支持 macOS Apple Silicon。
- 自动升级。升级始终由人发起。
- 把 Server 部署到云上。
- 中转开放注册。托管站只给受邀用户；没有邀请的用户自建中转和托管站。

### 整体验收标准

- 一台没装过 Vibench 的 Apple Silicon Mac，只按 README 做（一条安装命令加 `vibench setup`），就能在手机上打开 Issue 列表并启动一个 Issue。受邀用户经 app.vibench.dev 连接；没有邀请的用户经自建的中转和托管站连接。
- 安装过程不需要 mise、pnpm、process-compose、envops、Portless，也不需要编译。
- 作者的正式环境装在 `~/.vibench`：用 `vibench upgrade` 升级到最新的 nightly，用 `vibench rollback` 回到上一版。仓库里不再有 live worktree 和 live 分支。在仓库里运行任何 git 清理命令都碰不到正式数据。
- 开发环境、`pnpm stack` 和自动测试在运行时写不进 `~/.vibench`。
- 子设备能用一条安装命令接到正式安装的主机上。
- 稳定版 1.0.0 发布在 GitHub Release 上，app.vibench.dev 是它的托管站；nightly 的托管站是 nightly.vibench.dev。
- 仓库已公开。当前文件里没有密钥，也没有作者的个人基础设施信息。

## Tech Design

### 现状

- **live 的控制脚本**：`deploy/live.sh` → `deploy/live.ts`。
  - 平行 worktree `vibench-live`，数据在 `.live/`。
  - 依赖 mise、process-compose、envops、git、curl、nc（`requiredTools`）。
  - 部署的步骤是：停机 → `VACUUM INTO` 快照 → `git reset --hard` → 就地安装、编译 → process-compose 启动（`process-compose.live.yaml`）。
  - 开机自启是 `~/Library/LaunchAgents/dev.vibench.live.plist`，调用 `pnpm live boot`。
- **`~/.vibench` 写死在约 24 个源文件里**：Server 的 `apps/server/src/domain/agent-access.ts`（`CLI_IN_HOME`）、`domain/sub-device.ts`、`http/dispatcher-install.ts`，Dispatcher 的 `config.ts`、`service.ts`、`ssh-gate.ts`、`commands/access.ts`，`apps/cli` 的安装和升级，`packages/prompts`，e2e，以及 Storybook 的假数据。
  - Server 拼路径的方式是「设备上报的 `home` + `.vibench/...`」。`home` 来自 hello 的可选字段（`packages/protocol/src/messages.ts`）。
- **Dispatcher 的配置**：子设备在 `~/.config/vibench/dispatcher.toml`；live 每次启动时由 `live.ts` 的 `configure()` 生成 `.live/dispatcher.toml`。
  - Claude 代理默认 `http://127.0.0.1:7897`，在 `apps/dispatcher/src/agents/claude/proxy.ts`，`live.ts` 里有一份同值的 `CLAUDE_PROXY`。
- **中转已经有打包的先例**：`deploy/hosted/cli.ts` 用 esbuild 打成纯 JS，带上固定版本的 Node（24.18.0 Linux x64）。
  - Dispatcher 和命令行是 Bun 编译的单文件，Server 运行时用 `node:sqlite`。
- **托管 Web 的版本**：构建时写死站点和中转。站上保留了全部 release 和 assets（`deploy/hosted/remote.py`）。
  - 接口版本对不上时页面停用（`kb/docs/web/data.md`「接口版本闸门」）。
  - 通行密钥的 `rpId` 取 `VIBENCH_WEB_ORIGIN` 的主机名（`apps/server/src/auth/ingress.ts`）。
- **版本号**：Server `0.1.0`、Dispatcher `0.1.0`、CLI `0.15.0`、`PROTOCOL_VERSION` 17、`API_VERSION` 44、`TUNNEL_VERSION` 1。

### 方案

一次性把形态换掉风险太大，所以分期，每期都能单独上线、单独验收。P3、P5 按用户 2026-11-13 的决定各拆成两份：

1. 先把开发和测试从 `~/.vibench` 里隔出去（P1）。
2. 再把 live 的数据搬进 `~/.vibench` 的最终布局（P2）。
3. 然后用发布包加 launchd 取代 worktree 加 process-compose：先做出来并在测试账号上验收（P3a），再把作者的 live 换过去（P3b）。
4. 公开仓库（P4）。
5. 接上 GitHub Release 和两个通道，提升出 1.0.0（P5）；最后让托管站同时服务多个版本的主机（P5b），之后才邀请别人。

**跨期的关键决定**（各期 spec 必须遵守，要改先改这里）：

| # | 决定 | 理由 / 否决的备选 |
|---|---|---|
| D1 | **根目录变量是 `VIBENCH_HOME`，默认 `~/.vibench`。** Server、Dispatcher、`vibench` 命令和安装脚本的路径都从它推出，代码里不再出现写死的 `~/.vibench` | 不用 XDG 三处分开、也不用 Application Support：用户决定一个产品只占一个目录，路径短，好讲清楚 |
| D2 | **Dispatcher 在 hello 里上报自己的根目录**（新字段，P1 定名，同时改协议）。Server 拼给 Agent 的路径（命令行、子设备的 SSH 配置）用这个字段，不再用 `home + '.vibench'` | 不能让 Server 假定根目录的位置：dev、live、子设备的根目录各不相同 |
| D3 | **根目录的最终布局**见下面的代码块。P2 搬 live 数据就按它放，P3a 的安装沿用。它和现在 `.live/` 的子目录一一对应，所以 P2 只是挪位置 | 布局只搬一次 |
| D4 | **dev 组用 `VIBENCH_HOME=~/.vibench.dev`；`pnpm stack`、e2e、单元测试用临时目录。** 开发和测试的入口都有守卫：解析出的根目录等于 `~/.vibench` 就报错退出。只有安装版的服务和 `vibench` 命令可以用 `~/.vibench` | 只靠约定挡不住（KI-94 就是例子）；临时目录也避免了测试之间互相影响 |
| D5 | **Dispatcher 配置的默认位置改为 `$VIBENCH_HOME/dispatcher.toml`。** 老位置 `~/.config/vibench/dispatcher.toml` 在新位置不存在时照样读，并提示搬过去 | Orbit 这类已经配对的设备升级后不能掉线 |
| D6 | **Claude 代理默认 `none`，分两批上线。** 第一批把「读配置」的机制做完，默认值仍是 7897，并给 Atlas 的 dev、live 写好显式配置。第二批是单独一个提交，只把默认值翻成 `none`，等 Orbit 也写好显式配置之后才合并，最迟在 P5 公开之前。`live.ts` 生成 `dispatcher.toml` 时写入 `claude_proxy`。开机时只在配了代理才等代理端口 | 默认值一翻，没写显式配置的机器就会直连。Orbit 必须走代理（`kb/docs/claude-safety.md`），而它不是一直在线。拆成两批以后，P1 的其余部分不用等它，别的任务升协议版本也不会让它直连 |
| D7 | **发布包** = esbuild 打好的 Server、固定版本的 Node darwin-arm64、Web 的 dist、迁移、Dispatcher 和命令行的二进制（**用 Developer ID 签名**，用户 2026-11-13 定，见 KI-123）、包清单。清单分两份（P3a 的 T1，待用户确认）：`build.json` 在 tar 里，记构建号、每个文件的 SHA-256；`release.json` 在 tar 外，记版本和通道。装在 `$VIBENCH_HOME/versions/<版本>/`，`current` 指向在用的版本 | 照中转的打包办法，已经验证过。单个二进制否决了：`node:sqlite` 在 Bun 下没把握，Node SEA 要把静态文件嵌成资源，收益小 |
| D8 | **用户能看到的版本号都只来自包清单**（Server、命令行、托管站显示的都是它），二进制里不另写一份产品版本号。提升稳定版时只换一份 `release.json`，tar 一个字节不变。版本号用 semver：稳定版 `1.0.0`，nightly `1.0.0-nightly.<日期>.<序号>`，P3a 的本地构建 `0.16.0-local.<时间戳>`。子设备上的命令行跟主机同版本，不再只升不降（P3a 的 T2、P5 的 T1，待用户确认） | P5 要求「原样提升」，二进制和 Web 产物的字节不能变 |
| D9 | **安装版用 launchd 管进程**：Server 和 Dispatcher 各一个 LaunchAgent，Dispatcher 沿用现在的 `service install`。dev 照旧用 process-compose | 让用户装 process-compose 太重；launchd 是系统自带的 |
| D10 | **一个 `vibench` 命令**（`apps/cli`，Bun 编译），装在 `$VIBENCH_HOME/bin/vibench`。管理子命令在会话的环境变量存在时一律拒绝 | 用户决定合并命令 |
| D11 | **主机配置是 `$VIBENCH_HOME/config.toml`**（0600），取代 `live.env` 的白名单；不依赖 envops。主设备的 Dispatcher 走配对，不再用共享密钥 | 用户机器上没有 envops；主设备和子设备装法一致 |
| D12 | **通道决定托管站**：stable → app.vibench.dev，nightly → nightly.vibench.dev，写进主机配置；自建的填自己的地址。换通道就是换 `VIBENCH_WEB_ORIGIN`，要重新配对。两个通道共用 relay.vibench.dev。**中转跟着 nightly 发布，所以它必须一直兼容受支持的稳定版主机和页面**：`RELAY_PROTOCOL` 不能直接改，规则和测试在 P5 | `rpId` 绑在托管站的主机名上，换站点不可能保留通行密钥。中转对 `RELAY_PROTOCOL` 是严格相等的判断（`packages/connection/src/relay.ts`），一改稳定版用户就全断 |
| D13 | **托管站按主机版本提供页面**（P5b）：站上保留受支持的构建，页面握手后按主机报出的版本加载对应的构建。stable 支持最近 2 个稳定版，nightly 只支持最新的 | 否决「主机自动升级」（会随时中断会话）和「放弃不做兼容的规则」 |
| D14 | **仓库**：当前的 `reorx/vibench` 扫描、整理后公开，保留历史；许可证 Apache-2.0 | 用户决定，2026-11-13 再次确认。否决「新建公开仓库，历史压成一个提交」：briefing 第三轮记过这个选择，已作废 |

D3 说的根目录最终布局：

```
~/.vibench/                0700
  bin/vibench              统一的命令（P3a 之前是 Agent 用的命令行）
  bin/vibench-dispatcher   Dispatcher（P3b 起作者的主设备也装在这里）
  versions/<版本>/、current  P3a：解压的发布包
  config.toml              P3a：主机配置（作者的 live 在 P3b 之前还是 live.env）
  dispatcher.toml          Dispatcher 配置
  data/vibench.sqlite      库（含 -wal、-shm、迁移前副本）
  relay/                   主机身份与中转状态
  backups/                 升级前的快照、身份文件的备份
  dispatcher/<id>@<host>/  Dispatcher 未确认的事件
  worktrees/ attachments/ ssh/ ssh-gate/ logs/ run/
```

### 各期之间的依赖和顺序

- P1 → P2：dev 默认的 worktree 根就在 `~/.vibench/worktrees`，`live.ts` 的 `validatePaths` 不允许它和 live 的目录重叠。dev 搬走之后 live 才能搬进来。D6 的第一批也必须在 P1 做完，P2 生成的配置里才有显式的代理。
- D6 的第二批（翻默认值）不挡 P2、P3a、P3b，只要求 Orbit 在线一次写好显式配置。到 P5 公开之前它还没上线，就停下问用户。
- P1 → P3a：安装版的路径都从 `VIBENCH_HOME` 推出。P3a 只用 D3 的布局，不需要 live 的数据已经搬好，也不碰 live，可以和 P2 同时进行。
- P2、P3a → P3b：安装版直接用 P2 摆好的数据，这样 P3b 的维护窗口不用搬数据。
- P3a → P4：README 写的安装方式在 P3a 定下。
- P3b、P4 → P5：GitHub Release 要求仓库公开，匿名才能下载；作者换到 nightly 通道时，live 已经是安装版。
- P5 → P5b：多版本要用到 Release 上的稳定版和 app 站的发布事务。**P5b 上线之前不邀请别人**：P5 的 app 站只服务最新一个稳定版。
- ~~P2 开始之前，用户先做完并合并 #68~~：不再是前提（用户 2026-11-14，P27）。P2 的窗口把还在用的任务 worktree 随数据一起搬到 `~/.vibench/worktrees/`，同时修好 git 登记、改写库里的路径，见 P2 spec 方案 9、10。
- 每期结束都要实机走一遍。要动 live（维护窗口）、VPS、Orbit 之前，都先问用户。

### 实施步骤

- [x] P1：[根目录与开发隔离](vibench-home.md)（2026-11-14，第二批随 P2 窗口后的 live 部署上线）
- [x] P2：[live 数据搬进 `~/.vibench`](live-data-move.md)（2026-11-14 窗口，停机 3.2 秒，见 `私有归档·2026-11-14-ri-p2-window.md`）
- [x] P3a：[发布包与安装](release-package.md)（2026-11-14，Orbit 验收部分通过，要人在场的几项延后，见 `kb/next-up.md`）
- [ ] P3b：[作者的 live 换成安装版](live-switch.md)
- [ ] P4：[公开仓库](open-source.md)
- [ ] P5：[发布通道与 1.0.0](release-channels.md) 的稳定版部分已由[分发四期](../2026-12-17-distribution/publish.md)接替。
- [ ] P5b：[托管站多版本](hosted-multiversion.md)

### 各期都要更新的文档

- 根 `AGENTS.md`：「正式环境（live）」、「本地开发环境」、多设备一节。
- `kb/docs/deployment.md`、`kb/docs/multi-device.md`、`kb/docs/claude-safety.md`、`kb/docs/stack.md`、`kb/docs/web/hosted.md`（P5、P5b）。
- `apps/cli/AGENTS.md`、`apps/dispatcher/AGENTS.md`。
- `kb/known-issues.md`：KI-72（P2 解决）、KI-71（仍在，同一个用户读得到）、KI-94（P1 去掉 dev 和 live 共用命令行这条路；Agent 手写正式路径的缺口见 P1 spec）、KI-33（P3b 按 launchd 下的实测更新）。KI-30 已经不在清单里，P3a 的值守进程用白名单环境消除了它说的问题，P3b 核对后写进 session。
- dev-space 的规则（`<维护工具仓库>/config/dev-space.toml`）：P2、P3b 跟着改路径。这个文件在另一个仓库，要先问用户。

### 跨期的风险

- **P1 改协议（D2），但只加可选字段、不升 `PROTOCOL_VERSION`**（待用户确认，理由见 P1 spec）：Orbit 不会被自动升级，要等它在线时由人在上面重跑安装命令。
- **Orbit 是 P1 和 P3b 的硬依赖，而它上次在线是 2026-10-22。** P1 要它在线才能写显式代理、做子设备的实机验收，P3b 要它在线才能改配对。（2026-11-14 更新：Orbit 改装成独立的第二台主机，P1 第二批已按它的安装版配置核对后合并；P3b 不再依赖 Orbit，子设备改用 node。）D6 拆成两批就是为了不让它卡住其余的工作：默认值没翻之前，它无论因为什么自动升级，都仍然走 7897。
- **launchd 下的隐私权限（TCC）**：P3a 的探针实测（2026-11-13）证实，作者账号里 `~/.claude`、`~/.codex` 的配置指向 iCloud 云盘，launchd 启动的 claude、codex 读它们要等授权，授权记在任务主程序 `bin/vibench` 名下（KI-123）。用户决定两个 Bun 二进制用 Developer ID 签名，让授权按签名身份记、跨版本保留（推测，P3a 的新账号验收和 P3b 实测确认）；公证这期不做。P3a 在 Orbit 上证实授权跨同团队签名的版本保留；P3b 起 `vibench upgrade` 拒绝签名团队不同或没签名的包（决定 P19）。P5 在 CI 上构建时也要签名，而且必须是同一个团队，否则已装的主机升级会被拒；证书怎么交给 CI 在 P5 定。
- **备份的体积**：库约 420 MB，每次升级留一份整库。P3a 给升级快照加保留份数，并让 Server 的迁移前副本和升级快照合成一份。身份文件的离机备份和 备份盘 副本的加密不在这次改造里，另行决定。
- **托管站多版本（D13）没有原型**：页面握手以后再换构建，要和离线外壳、版本闸门、草稿交接配合，P5b 的第一步是原型，不过就停下问用户。
- **原样提升（D8）**：Web 的构建号现在由 `VIBENCH_BUILD_ID` 写进产物，Server 的版本号来自各 `package.json`。P3a、P5 的解法：构建号一直是提交 SHA（提升不变），Server 的版本由启动器从 `release.json` 传入，两个 Bun 二进制读旁边的 `.version` 文件。代价是子设备上的二进制每次自我替换都要连同 `.version` 一起换。
- **公开以后**：历史里的基础设施信息仍然看得到。用户已经决定不改写历史，除非扫描发现真密钥。
- **KI-71 不因这次改造消失**：Agent 和 Server 以同一个用户身份运行，`~/.vibench` 里的库和密钥照样读得到。

### 待用户决定（各期 spec 的汇总）

各期的 Tech Design 已按下面「推荐」一栏写成；用户选了别的，就改对应的 spec。已定的（用户 2026-11-13）：P3、P5 各拆成两份；公开现有仓库并保留历史，不新建仓库。动 live、Orbit、VPS 的每一步，到执行时仍要再问一次，不在这里一并同意。

| 期 | 事项 | 推荐 |
|---|---|---|
| P1 | 协议只加可选字段 `vibenchHome`，不升 `PROTOCOL_VERSION`：Orbit 不会自动升级，要在它在线时重跑安装命令 | 不升 |
| P1 | 新增 `packages/home`（动 `pnpm-lock.yaml`，单独提交） | 新增 |
| P2 | 库里指向旧 `.live/worktrees` 的 worktree 路径 | 已定（协调者受用户委托，2026-11-14）：A'，在用的和已回收的一起改成新路径（P2 spec 方案 10）；重开老 Issue 时 Claude 旧会话接不上，要新开 |
| P2 | 删除 `.live/` 里不再用的 `caddy/`、`cloudflared/` | 删 |
| P2 | 备份盘 上同时留着旧位置和新位置两棵归档树 | 接受 |
| P3a/P5 | 包清单拆成 tar 里的 `build.json` 和 tar 外的 `release.json`，提升时 tar 一字节不变 | 拆（已按此写） |
| P3a/P5 | 版本号用 semver，子设备的命令行跟主机同版本，不再只升不降 | 是（已按此写） |
| P3b | Orbit 改连 live 后，dev 没有子设备 | 作废：Orbit 留作独立主机，子设备用 node 接 live（用户 2026-11-14，P18） |
| P3a | 新 macOS 账号验收：建测试用户、占 4650 等端口、要一个中转邀请码、在该账号里登录 Claude。配对要用一个没配过 live 的浏览器或设备（托管页一个浏览器只有一个配对槽） | 同意后再做 |
| P3a | TCC：launchd 下授权记在 `bin/vibench` 名下，ad-hoc 签名换版本后很可能失效 | **已定（用户 2026-11-13）：两个 Bun 二进制用 Developer ID 签名** |
| P1 | 到 P5 公开之前 Orbit 还没上线，D6 的第二批怎么办 | 到时再问 |
| P4 | 历史里保留作者邮箱 | 保留 |
| P4 | 历史里保留基础设施名、本机路径、会话流水账等；公开前至少抽查一次 私有会话归档 | 保留，抽查 |
| P4 | 私有会话归档 不再跟踪，只留在作者本机。代价：worktree 里的会话总结要写到主工作区，指向它的链接要改成文字 | 不再跟踪 |
| P4 | 版权署名、仓库里出现的其他项目名怎么处理 | 见 P4 spec |
| P5b | 旧主机配对时把配对链接在 sessionStorage 暂存 60 秒（偏离 `hosted.md`「链接只留在内存」） | 接受 |
| P5b | 受支持的旧主机，推送文案退化成通用文案 | 接受 |
| P5b | 原型阶段是否一并评估「页面由主机经隧道提供」这条备选路线（没验证过，见 P5b spec） | 评估，结果出来再选 |
| P5 | 自建指南在哪台 Linux 上实走一遍 | legacy-web |
| P5 | 发布包的签名 | 两个 Bun 二进制用 Developer ID 签名（P3a 已定），另有 SHA-256；公证先不做；CI 上的证书怎么给在 P5 定 |
| P5 | 自建的托管站不提供预构建包，照指南从对应的 tag 构建（PRD 原写「托管站的发布包也放在 Release 上」，要改 PRD） | 自己构建 |
