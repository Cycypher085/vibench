---
created: 2026-11-13
updated: 2026-11-14
tags:
  - release
  - live
  - launchd
  - multi-device
  - spec
---

# P3b：作者的 live 换成安装版，删掉 live worktree 和 live 分支

属于[总 plan](index.md) 的第三期后半，依赖 [P3a](release-package.md)（发布包、`vibench` 命令、后台服务，2026-11-14 在 Orbit 上验收通过）和 [P2](live-data-move.md)（live 的数据已经在 `~/.vibench`）。

本期分两段（用户 2026-11-14，决定 P17）：

- **准备阶段（现在做）**：不碰 live 的代码改动，包括切换要用的两处代码和 P3a 验收后定下的三项 CLI 改动（P19–P21），以及 Atlas 上 dev 的 Portless 入口改名。
- **切换窗口（以后做）**：P2 完成之后，由用户定时间。P2 和本期的停机窗口各开一次。切换是一次性的换形态和清理，要用户在场，之后还要等一段稳定运行。

## PRD

### 背景

- **作者的 live 现在这样运行：**
  - 跑在 `vibench-live` 这个 git worktree 和 `live` 分支上，由 `process-compose.live.yaml` 管进程；
  - 每次部署都在现场 `pnpm install` 并编译；
  - 管理命令都在 `pnpm live` 里；
  - 主设备的 Dispatcher 靠共享密钥接上 Server。
- P3a 之后已经有了发布包、`vibench` 命令和 launchd 服务，在 Orbit 上从零安装验收过。验收之后 Orbit 留作**独立的第二台主机**（跑安装版和自己的 Server，经中转配对），和 dev、live 都没有关系。dev 现在也没有子设备，所以子设备接到安装版主机上还没实测过。
- P3a 验收留下三件事：
  - 升级时只拿两份 `build.json` 里写的签名团队比一下，不同只打印一句注意，不调用 `codesign`。而隐私授权是按真实签名记的（KI-123）。
  - `setup` 发现 Portless 时默认登记 `vibench-live.localhost`，这对别人的主机是误导（验收发现 2）。
  - `vibench config unset dispatcher.claude_proxy` 的报错理由已经过时。

### 目标

- 作者的 live 改用和别人一样的发布包安装，由 `vibench` 命令管理。
- 仓库里不再有 live worktree 和 live 分支，`pnpm live` 停用。
- 日常发布改成：在本机构建签名的发布包，然后 `vibench upgrade --from <包>`。
- 升级前核对新包的签名：签名团队和现在装的不同，或者新包没签名，就拒绝并说明原因（P19）。
- `setup` 默认登记 `https://vibench.localhost`，不覆盖别人已经登记的同名路由；Atlas 上 dev 的入口改名为 `vibench-dev.localhost`，让出这个名字（P20）。
- 把 node（tailnet 上的另一台 Mac）接到切换后的 live 当子设备，跑通一个子设备会话（P18）。Orbit 保持独立主机，不动。

### 功能与交互

- **准备阶段**（现在做，不碰 live）
  - `vibench upgrade` 核对签名：新包两个程序的签名团队和现在 `bin/vibench` 的相同才继续。团队不同、新包是 ad-hoc 签名或签名校验不过，都拒绝，并说明隐私授权会全部失效。开发时要装未签名的本地包，必须显式放行。
  - `vibench setup` 默认登记 `vibench.localhost`：这个名字已经指向别的端口时不覆盖，换一个名字或者跳过。Server 每次启动前的登记也不覆盖别人的路由。
  - `vibench config import-live-env` 照旧写 `portless.name = vibench-live`，所以 Atlas 上 live 的地址不变。
  - Atlas 上 dev 的浏览器入口改为 `https://vibench-dev.localhost`。
  - `config unset dispatcher.claude_proxy` 的报错改成现在的含义。
  - CLI 升一个版本。
- **切换**
  - 一次维护窗口，动手之前先征得用户同意。数据已经在 `~/.vibench`（P2），这次不搬数据。
  - 切换以后手机继续连 app.vibench.dev，不用重新配对，账号、项目、Issue、会话记录都在。
  - 主设备的 Dispatcher 改成经配对接上，设备 id 不变，原来的共享密钥失效。
  - 窗口里正在进行的会话会被结束，之后自动恢复，和每次部署一样。
- **回退**：清理之前，旧的 worktree 和 `pnpm live` 都还在。切换后发现问题可以回到旧形态，切换之后写入的数据不丢。
- **清理**：稳定运行一段时间（用户定多久）后，删掉 live worktree 和 live 分支，`pnpm live` 停用。
- **日常发布**：在本机构建发布包（用同一个 Developer ID 签名），然后 `vibench upgrade --from <包>`。托管站和中转的发布方式不变，到 P5 再合进同一条命令。
- **子设备（node）**：
  - 切换之后，在 live 上打开子设备入口，把 node 按子设备的正常流程接上，跑通一个子设备会话。
  - 这一步要 node 在线，并且用户在场：要在 node 上补工具、登录 Claude，还要授权它访问 Atlas。
  - dev 仍然没有子设备。
- **Orbit**：保持独立主机，不连 live，也不连 dev，这一期不动它。

### 不做的事

- 不搬数据（P2 已经搬好）。
- 不改托管站和中转的发布方式，不换手机连的站点（换到 nightly 在 P5）。
- 不改 dev 环境，只有 Portless 入口的名字改成 `vibench-dev`（P20）。
- 不动 Orbit。它 `config.toml` 里的 `portless.name = vibench-live` 也不替它改。
- 子设备的 Dispatcher 自动升级、命令行自我替换不加签名核对。P19 只管主机上的 `vibench upgrade`。

### 验收标准

- 准备阶段：
  - 签名：
    - `vibench upgrade --from` 一个换了签名团队的包或 ad-hoc 签名的包时，在 Developer ID 签名的安装上被拒绝，什么都没改，报错说明原因和放行办法。
    - 同一团队的包照常升级。
    - 现在装的是 ad-hoc 签名时，换成签名包照常升级，并提示授权要再给一次。
  - Portless：
    - `vibench setup` 在 `vibench.localhost` 空着时登记它。
    - 名字已经指向别的端口时，`setup` 不覆盖；Server 启动时的登记也不覆盖。
  - `import-live-env` 写出 `portless.name = vibench-live`、`server.secure_cookie = true`。
  - Atlas 上 `portless list` 有 `vibench-dev.localhost → 4621`，没有 `vibench.localhost`，dev 在新地址能用密码登录。
- 切换后，手机经 app.vibench.dev 不重新配对就能用：原账号登录，项目、Issue、会话记录都在；启动一个 Issue 并收到推送。
- 主机的 Dispatcher 经配对接上，设备 id 和切换前相同，旧的共享密钥连不上。
- 重启 Mac 并自动登录以后，live 的服务自己起来。
- 用 `vibench upgrade --from <包>` 完成一次日常发布，没有签名提示。
- 清理之后：仓库里没有 live worktree 和 live 分支；`pnpm live` 不存在。
- node 作为 live 的子设备在线，跑通一个子设备会话。

## Tech Design

### 前提

准备阶段：P3a 已合并。不需要 P2，不碰 live。

切换窗口：

- P2 已完成：live 的数据在 `~/.vibench`，`vibench-live/.live` 只剩空壳或不存在，`live.env` 在 `~/.vibench/live.env`。
- 准备阶段的代码已合并到 master，切换用的提交 C 包含它们。
- live 还在用的任务 worktree（#68）已随 P2 搬到 `~/.vibench/worktrees/`，git 登记和库里的路径已改好（P27，P2 spec 方案 9、10）。切换不再动它们：`import-live-env` 保留 `worktree_root`。
- 用户在场并同意。
- 切换包用作者的 Developer ID 签名（`VIBENCH_CODESIGN_IDENTITY`）。切换之后，每次日常发布都要用同一个团队签名（P19）。

node 那一步（步骤 13）：

- node 在线：`ssh -o ConnectTimeout=15 node.ts true`。
- 用户能在 node 前操作：补工具、登录 Claude、点授权框。
- 2026-11-14 只读查过 node 的现状（`私有归档·2026-11-14-ri-p3b-spec.md`）：
  - macOS 27.0.1、arm64，登录用户不是 alice，登录 shell 是 fish；
  - claude 2.1.287 在 `~/.local/bin`（fish 的登录 PATH 里有它），没有 codex，git 是 Apple 的 2.54.0；
  - 没有 `~/.vibench`、`~/.config/vibench`，launchd 里没有 Vibench 的任务；
  - 在 Atlas 的 `tailscale status` 里在线、直连。

### 现状

- live 的进程和命令见 P3a「现状」第一、二条：`deploy/live.ts`、`deploy/live.sh`、`deploy/live-restart-delay.sh`、`process-compose.live.yaml`、开机自启的 `dev.vibench.live` LaunchAgent、`pnpm live` 的各子命令。
- `deploy_all.sh` 用 `git -C "$LIVE_DIR" rev-parse HEAD` 查 live 的版本，部署 live 一步调 `pnpm live deploy --yes`。
- live 的 Dispatcher 用 `live.env` 里的 `VIBENCH_DISPATCHER_SECRET`（共享密钥）连 Server，设备行没有 `tokenHash`。P1 在 `process-compose.live.yaml` 里给它加了放行开关 `VIBENCH_INSTALLED=1`。
- **签名**：
  - P3a 的包用 Developer ID 签名，标识固定为 `dev.vibench.cli`、`dev.vibench.dispatcher`（`deploy/release/sign.ts`）。
  - Orbit 上实测（KI-123）：launchd 下的隐私授权记在责任进程 `bin/vibench`（`service-run` 值守进程）名下，同标识同团队的升级之后授权还在。
  - `upgrade.ts` 的预检只比较 `current` 和新包两份 `build.json.signing.teamId`，不同时打印一句注意，不调用 `codesign`。
- **Portless**：
  - `setup` 的默认名是 `vibench-live`（`config.ts` 的 `DEFAULT_PORTLESS_NAME`）。启动器在每次起 Server 之前运行 `portless alias <名> <web 端口>`（`launcher.ts` 的 `prepareServer`，3 秒时限，失败只记日志）。
  - 读 portless 0.15.8 的源码（`RouteStore.addRoute`）确认：alias 用 pid 0 登记，同名的旧路由也是 alias 时**直接覆盖，不报错**；`--force` 只在旧路由属于一个活着的进程时才有用。所以现在的启动器会悄悄抢走别人的同名 alias。
  - `portless list` 没有机器可读的输出，每条路由一行：`https://<主机名>[:代理端口]  ->  localhost:<端口>  (alias)`，或者结尾是 `(pid N)`；没有路由时打印 `No active routes.`。
  - Atlas 上现在的路由：dev 的 `vibench → 4621`、`storybook.vibench → 4610`（`process-compose.yaml` 的 `portless-routes`），live 的 `vibench-live → 4638`（`process-compose.live.yaml`）。
- **`config import-live-env`** 只翻 `live.env` 的白名单。live 的 `portless alias vibench-live` 和 `VIBENCH_COOKIE_SECURE=true` 写在 `process-compose.live.yaml` 里，不在 `live.env`，所以它现在不写 `portless.name`、`server.secure_cookie`。
- `config-command.ts` 拒绝 `config unset dispatcher.claude_proxy` 的理由还写着「没有它 Dispatcher 会假定有代理」。D6 第二批之后，没有这个键就是直连。
- CLI 版本 0.18.0。
- Orbit：独立的第二台主机，安装版 0.18.0-local，自己的 Server 经中转配对，不在 dev、live 的设备列表里。dev 没有子设备：Atlas 的 `tailscale serve` 转发已经不在，不恢复（P11）。

### 方案

用 P3a 已经写好的三样东西完成切换：

- **`vibench config import-live-env`**（P3a「数据变动」第 4 条）：把 `live.env` 的白名单逐项翻成 `config.toml`，本期再补上 live 形态的两个固定值（P20）。`VIBENCH_DISPATCHER_SECRET` 原值变成 `secrets.agent_key`，所以进行中的会话给 Agent 的凭据不变。
- **领养**（P3a 的 T10，`vibench setup --adopt-device <设备 id>`）：配对码带上 live 现有的设备 id，兑换时给这一行设令牌，而不是新建设备。项目、会话、worktree 都挂在这个 id 上，所以库里不用改任何引用。领养之后旧的共享密钥连接被拒（`allowDevice` 现有的规则）。
- **`vibench-dispatcher pair --replace`**（P3a 的 A3，领养时由 `setup` 调用）：只替换 `server_url`、`token`、`dispatcher_id`、`dispatcher_name`，保留 `state_dir`、`worktree_root`、显式的 `claude_proxy`。

另外在准备阶段做五处代码改动，见下面「代码与文件改动」：

- `db-tools clear-device-token`；
- `deploy_all.sh` 的 live 一步；
- P19 升级验签；
- P20 Portless 的默认名和不覆盖；
- P21。

**本期的关键决定**

| # | 决定 | 理由 / 否决的备选 |
|---|---|---|
| S1 | **切换分成「装包」和「清理」两步**：装包有回退（旧 worktree、`live.env`、`pnpm live` 原样保留，直到用户确认）；清理（删 worktree、删分支、停用 `pnpm live`、删 `deploy/live*`）在稳定运行一段时间后单独做 | 删 worktree 和分支不可回退，不该和换进程放在同一个窗口里（原 P3 的 T14） |
| S2 | **切换只换形态，不换代码**：窗口开始前先用 `pnpm live deploy` 把 live 部署到要打包的那个提交，包也从这个提交构建。窗口里新 Server 起来时没有要跑的迁移，库的表结构和旧形态的代码一致 | 这样回退不用动库。否决「包用最新的 master、live worktree 停在旧提交」：新包会跑迁移，回退到旧代码就必须连库一起放回去，切换之后写入的数据全丢 |
| S3 | **`deploy_all.sh` 在本期改成调 `vibench`**，直到 P5 用 `pnpm release` 取代它 | 切换之后到 P5 之间还要日常发布 |
| S4 | **子设备的实机测试用 node，按子设备的正常流程配对一台新设备；Orbit 不动**（P18） | Orbit 在 P3a 验收后留作独立的第二台主机（P9），有自己的 Server，和 live 没有关系。node 上没装过 Vibench，配对不会碰到旧配置 |
| S5 | **回退只清掉领养时设的令牌，不放回库**：领养给主设备那一行设了 `tokenHash`，旧形态的共享密钥连接会被拒（`allowDevice`）。回退时用 `db-tools clear-device-token` 把这一行的令牌清掉，旧形态就能照常连上，切换之后写入的数据都在。窗口前的库快照照样做，只在库本身出问题时才用 | 否决「回退时把窗口前的库放回去」：会丢掉切换之后写入的数据，回退的决定因此只能很早做 |
| S6 | **`vibench upgrade` 用 `codesign` 核对新包的真实签名，签名团队变了（包括换成 ad-hoc）就拒绝**。开发用的未签名包靠一个环境变量显式放行（P19，原 P13） | 授权记在 `bin/vibench` 名下，按标识加团队认（KI-123）。团队一变，文稿、桌面、iCloud 云盘的授权全部失效，无人值守的主机会卡在授权框上。`build.json.signing` 只是声明，可能和真实签名不一致，0.17 之前的包也没有这个字段。否决「只警告」（现在的做法）：`--yes` 跑的脚本里没人看警告 |
| S7 | **`setup` 默认登记 `vibench.localhost`，从不覆盖同名的别的路由**。Atlas 的 live 仍用 `vibench-live`（由 `import-live-env` 写入），dev 改用 `vibench-dev`，让出 `vibench`（P20，原 P14） | `vibench-live` 是作者自己 live 的名字，对别人的主机有误导（P3a 验收发现 2）。Portless 遇到同名 alias 会悄悄覆盖，只能由我们自己先查 |

### 代码与文件改动

#### 准备阶段（现在做，在切换窗口之前合并，不影响还在旧形态上的 live）

**1. `db-tools clear-device-token`**

在 `apps/server/src/cli/db-tools.ts`（P3a 新建的）加子命令 `clear-device-token <库> <设备 id>`：

- 要求 Server 没在运行（owner 锁）；
- 把这一行设备的 `tokenHash` 置空，打印设备 id 和改了几行；
- 设备不存在或令牌本来就是空的，退出码非零。

只给 S5 的回退用。测试先行：清掉之后共享密钥连接重新被接受，设备 id 和别的列不变。

**2. `deploy_all.sh`**

中转和托管 Web 的逻辑原样不动，live 一步改为：

- 查线上版本：`"$HOME/.vibench/bin/vibench" status --json | jq -r .build`（取代 `git -C "$LIVE_DIR" rev-parse HEAD`），去掉 `LIVE_DIR` 的查找。
- 计划里 live 仍用 `LIVE_PATHS` 判断有没有相关改动。
- 执行：先 `pnpm release build`（在中转、托管 Web 构建之后），再 `vibench upgrade --from tmp/releases/vibench --yes`，仍排在中转 → live → 托管 Web 的位置。
- 要发布 live 而 `VIBENCH_CODESIGN_IDENTITY` 没设时，在列计划时就拒绝：没签名的包会被升级拒绝（P19），不要等到构建完。
- 最后的版本打印改为 `vibench status --json | jq -c '{version, build}'`。
- 加 `--dry-run` 的检查：没有 live worktree 时也能列出计划。
- 这个改动在切换窗口之后才用得上；窗口之前不要运行 `deploy_all.sh` 的 live 一步。

**3. P19：`vibench upgrade` 核对签名**

改 `apps/cli/src/admin/upgrade.ts` 的预检，新建 `src/admin/signature.ts`，`context.ts` 的 `SystemFacts` 加 `signature(file)`。

- **在哪一步**：预检里，`openPackage` 之后。它已经核对过 tar 的 SHA-256 和每个文件对 `build.json`，也做过「已有同名版本」的检查。签名核对放在运行新包的 `bin/vibench --version` **之前**，签名不对的程序不执行。核对失败和别的预检失败一样，删掉 `versions/.incoming-<pid>`；服务、库、`bin/` 都还没动过。
- **怎么读签名**：对每个文件运行两条 `codesign`：
  - `/usr/bin/codesign --verify --strict <文件>`：签名完整，内容没被改过；
  - `/usr/bin/codesign -dv --verbose=2 <文件>`：输出在 stderr，取 `Identifier=`、`TeamIdentifier=`（`not set` 算没有团队）、有没有 `Signature=adhoc`、第一行 `Authority=`。
  - 这和 `deploy/release/sign.ts` 的 `readSignature` 是同一种解析。`src/` 不能 import `deploy/`（理由见 `package.ts` 开头），所以在 `signature.ts` 里另写一份，测试拿同一段 `codesign` 输出核对两边的结论一致（照 `package.test.ts` 对 manifest 的做法）。
  - 经 `ctx.system.signature(file)` 调用，测试注入假的。
- **拿谁和谁比**：
  - 现在的签名取 `<根目录>/bin/vibench`：launchd 运行的、TCC 记授权的责任进程就是它。不取 `current/build.json.signing`，那只是声明。
  - 新的签名取 `.incoming-<pid>/bin/vibench` 和 `bin/vibench-dispatcher`：两个都要通过 `--verify --strict`，团队相同，并且和这个包自己的 `build.json.signing` 一致（`signing: null` 就必须是 ad-hoc）。有团队时，标识必须是 `dev.vibench.cli`、`dev.vibench.dispatcher`：designated requirement 里有标识，标识变了，授权一样失效。
- **规则**：

| 现在的 `bin/vibench` | 新包的两个程序 | 结果 |
|---|---|---|
| 团队 T | 团队 T，标识对 | 通过，不提示 |
| 团队 T | 别的团队、ad-hoc，或标识不对 | **拒绝**；设了放行变量才继续，打印醒目的警告 |
| ad-hoc（自己构建的未签名包，或签名之前的安装） | 团队 T | 通过，提示「第一次换成签名的版本：隐私授权会再问一次，之后同团队的升级不再问」 |
| ad-hoc | ad-hoc | 通过，提示「新旧都没签名：每次升级后隐私授权都要重新点」 |
| 读不出（文件不在，或 `codesign -dv` 报错） | — | **拒绝**，附 codesign 的原话；放行变量可以放行 |
| 任何 | `--verify --strict` 不过，或和 `build.json.signing` 不一致 | **拒绝**；放行变量也不放行（包被改过或损坏） |

- **放行**：`VIBENCH_ALLOW_SIGNER_CHANGE=1`，照 `VIBENCH_ALLOW_TEST_PACKAGE` 的做法，不写进 `--help`。它只放行「签名者变了」（换团队、换成 ad-hoc、读不出现在的签名），`--force` 不放行这一项。开发者在签名的安装上试未签名的本地包时用它。现在装的就是 ad-hoc 时（开发自己的测试安装），装未签名包本来就不用它。
- **报错文字**（定稿，实现时只改标点）：
  - 换团队：`没有升级：新包 <版本> 的程序由团队 <U> 签名，现在装的是团队 <T> 签名的。macOS 的隐私授权（文稿、桌面、iCloud 云盘等位置的访问）按签名团队记，换了团队这些授权全部失效，之后的会话会停在授权框上，没人点就卡住。确实要换（例如改用自己构建的包），设 VIBENCH_ALLOW_SIGNER_CHANGE=1 再运行，升级后在这台 Mac 前把弹出的授权都点一遍。`
  - 换成 ad-hoc：同上，前半句换成 `新包 <版本> 的程序没有 Developer ID 签名（ad-hoc），现在装的是团队 <T> 签名的。`，结尾的例子换成 `（例如开发时试未签名的本地包）`。
  - 校验不过：`没有升级：新包的 <bin/…> 签名校验不过（codesign：<首行>）：包被改过或损坏。`
  - 和清单不符：`没有升级：新包的 <bin/…> 实际由 <团队或 ad-hoc> 签名，它的 build.json 写的是 <…>：包不完整或不是这个版本。`
  - 读不出现在的：`没有升级：读不出现在的 <根目录>/bin/vibench 的签名（codesign：<首行>），没法确认隐私授权会不会失效。确认无妨就设 VIBENCH_ALLOW_SIGNER_CHANGE=1 再运行。`
  - 放行时的警告：`!!! 警告：签名者变了（<T> → <U 或 ad-hoc>），因为设了 VIBENCH_ALLOW_SIGNER_CHANGE=1 才继续。升级后隐私授权要在这台 Mac 前重新给 !!!`
- 删掉现在按 `build.json.signing.teamId` 比较的那句「注意：…可能要重新给」，由上面的规则取代。
- `rollback` 和 `upgrade --recover` 不拒绝：它们回到的是这台机器上跑过的版本，恢复不能被挡住。`rollback` 在上一个版本的 `bin/vibench` 团队和现在的不同时，打印一行提示。
- `install.sh` 不改：全新安装没有「现在的版本」可比；有数据时它本来就只装同一个包。
- **测试**（先写，`test/admin/upgrade.test.ts`、新 `test/admin/signature.test.ts`，用假的 `signature`）：
  - 上表每一行；
  - 拒绝之后 `versions/` 里没有 `.incoming-*`，`bin/`、`current`、库、服务都没动，没有快照；
  - 设了放行变量就照常升级，输出里有警告；`--force` 不放行；
  - 解析：`codesign -dv` 的输出分 Developer ID、ad-hoc、`not set` 三种（用 `sign.ts` 的测试同一种格式），和 `deploy/release/sign.ts` 结论一致；
  - 再对 `/usr/bin/true` 跑一次真实的 `codesign`，只证明调用和解析通得过。

**4. P20：Portless 的默认名，不覆盖别人的路由**

`apps/cli`：

- `config.ts` 的 `DEFAULT_PORTLESS_NAME` 改为 `vibench`，注释改为「给每台主机的默认入口」。
- 新建 `src/admin/portless.ts`：
  - `parseRoutes(text)`：按行认 `https://<主机名>[:端口]  ->  localhost:<端口>  (alias|pid N)`，得到「主机名 → 端口」；`No active routes.` 是空表。有输出、但一行也认不出时返回「认不出」，不去猜。
  - `portlessRoutes(...)`：带 `NO_COLOR=1` 运行 `portless list`，退出码非零或认不出时返回原因。
- **setup**：PATH 里有 portless、还没问过、`portless.name` 没设时，先查 `<默认名>.localhost`：
  - 没有登记，或者已经指向本机的 `server.web_port`：照现在问「找到了 Portless：登记 https://vibench.localhost 作为本机的浏览器入口吗？」。
  - 指向别的端口：先说「https://vibench.localhost 已经指向 localhost:<端口>（这台 Mac 上别的程序在用），不覆盖它。」，再问「换个名字登记吗？输入名字（小写字母、数字和连字符），直接回车跳过：」。新名字照 `portless.name` 的规则校验；它也被占，就跳过并说明。
  - `--yes` 时不问，直接跳过，并提示「以后可以 vibench config set portless.name <名字>」。
  - 查不了（`portless list` 失败或认不出）：说明原因，跳过。
  - 跳过时 `run/setup.json` 记 `portless: 'declined'`，以后不再问；`server.secure_cookie` 不改。
- **启动器**（`launcher.ts` 的 `prepareServer` / `defaultProbes().portless`）：`alias` 之前先查。
  - 同名指向别的端口：不登记，日志写「portless：<名>.localhost 已经指向 localhost:<端口>，没有覆盖；换名字用 vibench config set portless.name <名字>」，Server 照常启动。
  - 查不了也不登记，日志写原因。宁可没有 `.localhost` 入口，也不覆盖别人的路由；`http://127.0.0.1:<web 端口>` 不受影响。
  - 查和登记共用现在的 3 秒时限。
- **`config set portless.name <名字>`**：名字已经指向别的端口时提示一句（不拒绝，旧路由可能是没清掉的），说明启动器不会覆盖它。
- **`import-live-env`**：除了 `live.env` 的白名单，再写两个 live 形态在 `process-compose.live.yaml` 里给的固定值：`portless.name = vibench-live`、`server.secure_cookie = true`。去向照别的键打印，标「（live 的固定值）」；原来有不同的值时，照 `secrets.agent_key` 的写法标「（替换了原有的值）」。`server.port`、`server.web_port` 的默认值本来就是 4630、4638，不写。
- 已有的主机不迁移：`config.toml` 里已经写了 `portless.name` 的，原样保留（例如 Orbit 的 `vibench-live`）。要改就运行 `vibench config set portless.name vibench`。
- 测试（先写）：
  - `parseRoutes` 用 0.15.8 的几种行（alias、pid、带代理端口、`No active routes.`、认不出的文字）；
  - setup 的四种情况（空着、指向自己、被占后换名、被占时 `--yes` 跳过）；
  - 启动器被占时不运行 `alias`；
  - `import-live-env` 的两个新去向。
  - portless 用假的（`system.run` 或探针），不碰真实的全机路由。

**Atlas 上 dev 让出 `vibench`**（grep 过整个仓库，不算 私有会话归档、`kb/plans` 这些历史文档）：

- 要改的：
  - `process-compose.yaml` 第 19 行：`portless alias vibench 4621` → `portless alias vibench-dev 4621`，`storybook.vibench` 也跟着改成 `storybook.vibench-dev`（P23）。这是根目录配置，单独提交并写明原因。
  - 根 `AGENTS.md`「本地开发环境」表格里 dev、storybook 两行（第 76、77 行）：`https://vibench.localhost` → `https://vibench-dev.localhost`，`https://storybook.vibench.localhost` → `https://storybook.vibench-dev.localhost`。
  - `apps/web/AGENTS.md` 第 10、11 行，`kb/docs/storybook.md` 的 Storybook 地址：同上。
  - Atlas 上做一次：`portless alias --remove vibench`、`portless alias --remove storybook.vibench`（`portless-routes` 只登记不删）；再 `process-compose process start portless-routes`（dev 组在运行时），或者直接 `portless alias vibench-dev 4621`、`portless alias storybook.vibench-dev 4610`；最后 `portless hosts sync`（Safari）。
- 查过、不用改的：
  - dev Server 的 `VIBENCH_WEB_ORIGIN` 是 `http://localhost:4621`，和这个域名无关。通行密钥的 `rpId` 取它的主机名 `localhost`，不受影响。
  - dev 没设 `VIBENCH_COOKIE_SECURE`。cookie 只认登记它的主机名，所以换地址后要用 `dev` / `vibench-dev` 重新登录一次。
  - Server 认「本机」接受任何 `*.localhost`（`apps/server/src/http/loopback.ts`）。
  - Vite 默认放行 `.localhost`（`apps/web/vite.config.ts` 的 `allowedHosts` 只额外加 `TUNNEL_HOST`）。
  - e2e 和 `pnpm stack` 都用 `localhost:<端口>`。
  - `kb/docs/storybook.md` 只提到 Storybook 的地址。
- 会丢的（只在 dev 的浏览器里）：旧地址下的 localStorage 草稿和 Web Push 订阅（service worker 按 origin 注册）。新地址要用推送就重新开。dev 库里的旧订阅等发送失败时再说，不专门清。

**5. P21：`config unset dispatcher.claude_proxy` 的文字**

`apps/cli/src/admin/config-command.ts`：

- 仍然拒绝 unset：显式的值让 `config list` 和设备页看得出是有意的选择。理由改为 `dispatcher.claude_proxy 不能清掉：要直连（不走代理）就设成 none，效果和没有这个键一样，但写明了是有意不用代理`。
- `config list` 在没设置时显示 `dispatcher.claude_proxy = （没有设置，不走代理）  （dispatcher.toml）`。
- `kb/next-up.md` 里对应的一条在合并后删掉（归协调者）。

**6. CLI 版本**：3、4、5 一起把 `apps/cli/package.json` 升到 0.19.0，只升这一次（`apps/cli/AGENTS.md`「每次改 CLI 都要升版本号」）。不用 `pnpm --filter @vibench/cli build` 编译。dev 的 `/cli/download` 什么时候换新版本，由协调者安排。

**文档**（和代码同一个提交）：

- `apps/cli/AGENTS.md` 的管理命令；
- `kb/docs/deployment.md`「安装版」：升级预检那一段把「签名团队不同时警告」改成 P19 的规则和放行变量；`setup` 的 Portless 一段；`config` 一段；`deploy_all.sh` 一段；
- `apps/server/AGENTS.md` 的 `db-tools` 一句。

#### 清理阶段

一个提交；根目录配置的改动单独提交，写明原因。

- 删除 `deploy/live.ts`、`deploy/live.sh`、`deploy/live-restart-delay.sh`、`process-compose.live.yaml`、`deploy/test/live.test.ts`，以及根 `package.json` 的 `live` 和 `typecheck:live` 脚本。`apps/cli/scripts/install.ts` 保留给开发用的 `install-local`。
- `apps/dispatcher/src/home.ts`（P1 的守卫）：删掉 `VIBENCH_INSTALLED=1` 这条放行，只留「二进制就在 `<根目录>/bin/vibench-dispatcher`」。切换之后 live 的 Dispatcher 就是 `bin/` 下的二进制，不再需要它。
- 文档（同一个提交）：
  - 根 `AGENTS.md`：
    - 「正式环境（live）」整节改成安装版：`pnpm live` 换成 `vibench`；「不要擅自 upgrade、service stop、不要停 live 的 Dispatcher」这类规则保留。
    - 「本地开发环境」里 live 的部分。
    - 多设备一节：node 是 live 的子设备（步骤 13 之后用户决定保留的话），Orbit 仍是独立主机。
  - `kb/docs/deployment.md`：live 的部署、回滚、排查、无人值守、隔离各节按安装版重写。P3a 已经加了「安装版」一节，这里把 live 专属的旧内容删掉。
  - `kb/docs/server-cli.md`：`pnpm live …` 换成 `vibench …`。
  - `kb/docs/claude-safety.md`：live 那一侧 process-compose 的 `parent_only` 换成值守进程转发信号。
  - `kb/docs/multi-device.md`：主设备一条里「live 的 `~/.vibench/bin/vibench` 由 `pnpm live deploy` 安装」改成发布包；写上 live 的子设备入口怎么开（步骤 13 的前提）。
  - `kb/known-issues.md`：
    - KI-33 按切换后的实测更新；
    - KI-123 按步骤 11、12 的实测更新（外接盘、作者账号里的真实配置）；
    - KI-30 先核对（P3a 写过：known-issues 里已无条目，值守进程的白名单环境按构造消除了继承问题），结论写进 session。
- dev-space 规则在另一个仓库（`<维护工具仓库>/config/dev-space.toml`）：按 `versions/`、`backups/<UTC>-<版本>/` 的命名改，删掉指向 `vibench-live` 的旧条目。动手前先问用户。

### 切换步骤

窗口预计停机 10 分钟左右。每一步都在用户同意之后做。步骤 13 不在窗口里。

1. **选定提交、部署旧形态、打包。**
   - 选定要切换的提交 C：master 上已含 P3a 和上面「准备阶段」的代码。
   - 先 `pnpm live deploy --yes`，把旧形态的 live 部署到 C（S2）。这是一次普通部署，会结束会话，先问用户；可以和窗口连着做。确认它在 C 上正常。
   - 然后 `VIBENCH_CODESIGN_IDENTITY='<Developer ID>' pnpm release build --ref C`（版本按 P3a 的 T2），再 `verify`：签名者是 Developer ID，不是 ad-hoc。
   - 核对包的 `build.json.migrations` 等于 live 库里已应用的迁移条数。
2. 确认没有正在进行的验收或接力（问用户，或登录 Web 看）。
3. `pnpm live down --yes`，`pnpm live autostart off`（卸载 `dev.vibench.live`，不再自启旧形态）。
4. `sh deploy/release/install.sh --package <tar>`：建 `bin/`、`versions/`、`current`，不碰数据。`bin/vibench` 原来是 `pnpm live deploy` 装的未签名命令行，这一步换成包里签名的。
5. 手动备份（不打印内容），放进 `~/.vibench/backups/pre-p3b-<时间>/`，权限 0700：
   - 库：用刚装好的 `current/server/cli/db-tools.mjs snapshot`，由 `current/node/bin/node` 运行；
   - `live.env`、`dispatcher.toml`、身份文件。
6. `vibench config import-live-env ~/.vibench/live.env`：
   - 生成 `config.toml`：`secrets.agent_key` 沿用旧共享密钥，`web_origin` 与现在相同；`portless.name = vibench-live`、`server.secure_cookie = true` 是 P20 补的固定值；`server.port = 4630`、`server.web_port = 4638` 是默认值。
   - 合并 `dispatcher.toml`：保留 `state_dir`、`worktree_root`、显式的 `claude_proxy`、设备 id。
   - 核对打印出的去向，不打印值。
7. `vibench service enable server`，等 Server 起来：
   - 本机入口 `https://vibench-live.localhost` 能用原账号登录；Server 的日志里 Portless 一行是登记成功，不是「已经指向」。
   - `vibench status` 里中转已连接，Web 的构建号是新包的。
8. **领养 Dispatcher**：`vibench setup --adopt-device <live 的设备 id>`。
   - `setup` 经 owner socket 取带 adopt 的配对码，运行 `vibench-dispatcher pair --replace --server http://127.0.0.1:4630`，启动 Dispatcher 的 LaunchAgent，等它在线。
   - 第 1 步问账号时直接回车跳过；中转已经加入，自动跳过；最后打印的配对链接不用。
   - 验证：设备在线，设备 id 不变，被打断的会话自动恢复（`auto_resume`）。
9. **验证**：
   - 手机经 app.vibench.dev 不重新配对就能用；`vibench pair-link` 只用于新设备。
   - 启动一个小 Issue 并收到推送。
   - `vibench status` 的 `unattended.problems` 为空，或只剩用户要自己配置的项。
10. **回退办法**（S5）。清理之前、并且还没用 `vibench upgrade` 升到带新迁移的版本之前有效：
    - `vibench service disable`（两个任务都停）；
    - `current/node/bin/node current/server/cli/db-tools.mjs clear-device-token ~/.vibench/data/vibench.sqlite <主设备 id>`，清掉领养时设的令牌；
    - `pnpm live autostart on --replace`、`pnpm live up`。

    旧 worktree 停在提交 C，`live.env` 也还在，库不用动，切换之后写入的数据都在。`pnpm live up` 会重新生成 `dispatcher.toml`（令牌换回共享密钥）。已经升过带新迁移的版本之后要回到旧形态，先 `vibench rollback` 回到 C 的包（它会恢复升级前的快照，并说明丢什么），再做上面几步。
11. **开机验收**：用户决定时间，重启 Mac，自动登录后检查 `vibench status`、手机、一个 Issue。同时看隐私权限：
    - P3a 在 Orbit 上验过文稿、桌面、iCloud 云盘，以及同团队升级后授权还在；这里是作者真实的环境。
    - 在 iCloud 云盘里的 deploy 仓库起一个会话，读一个文件，记下有没有弹授权框、弹窗里是哪个程序。
    - 外接盘（`/Volumes/Backup`）也试一次。
    - 步骤 12 升级之后再跑一次，看授权还在不在。
12. **一次日常发布**：master 上有新提交时，用改过的 `deploy_all.sh` 发布一次（先 `--dry-run`）。
    - 确认 live 一步走的是 `vibench upgrade --from`。
    - 包用同一个 Developer ID 签名，升级不出签名提示（P19）。
13. **node 接到 live 当子设备**（S4）。稳定运行期间、node 在线时做，每一步先问用户：
    - **打开 live 的子设备入口**（安装版的 Server 平时只听 127.0.0.1）：
      - `vibench config set devices.bind <Atlas 的 tailnet IPv4>`（`tailscale ip -4`）；
      - `vibench config set devices.public_url http://<同一个地址或 Atlas 的 MagicDNS 名>:4631`；
      - `vibench service restart server`；
      - `vibench status` 显示「子设备入口：监听 …:4631」；从 node 上 `curl -fsS http://<地址>:4631/healthz` 能通。
    - **主设备的 SSH**：
      - Atlas 的「远程登录」开着；
      - 在 live 设备页给 Atlas 填子设备能访问的 SSH 地址 `alice@<tailnet 地址>:22`（Vibench 不读 `~/.ssh/config`）；
      - 先备份 Atlas 的 `~/.ssh/authorized_keys`（根 `AGENTS.md`「多设备」）。
    - **在 node 上安装**：
      - 在 live 设备页「添加设备」，复制安装命令 `curl -fsSL 'http://<地址>:4631/dispatcher/install.sh' | sh -s -- <码>`。
      - 在 node 自己的终端里运行（fish 里管道写法一样）。安装命令把**运行它的 shell 的 PATH** 记进 plist：fish 的登录 PATH 里有 `~/.local/bin`（claude 就在这里）。所以不要用 `ssh node.ts '<命令>'`：那是非登录 shell，PATH 里连 `/opt/homebrew/bin` 都没有。要经 ssh 做，就把命令送进 `/opt/homebrew/bin/fish -l` 的标准输入。
      - 之后在 node 上重跑 `vibench-dispatcher service install`（例如写了 `claude_proxy` 之后）同样要经 `fish -l`，否则 plist 的 PATH 会被非登录 shell 的 PATH 覆盖（2026-11-14 实测）。
      - 结果：node 的 `~/.vibench` 里有和 live 同版本的 `bin/vibench-dispatcher`、`bin/vibench`（签名包里的）和 `dispatcher.toml`。
    - **Claude 的代理**：node 的 Claude 要不要经代理访问 API，问用户。Dispatcher 默认直连；Atlas、Orbit 都要走 7897。要走代理，就在 node 的 `~/.vibench/dispatcher.toml` 写 `claude_proxy`，再 `~/.vibench/bin/vibench-dispatcher service install`。只写 Vibench 自己的配置，不碰 node 的代理和 Clash。
    - **补齐**：设备在线后看检查清单：Git 的姓名和邮箱、rsync、mise 或 uv 至少一个、claude 已登录。node 没有 codex，这台只用 Claude。缺的由用户在 node 上补，agent 不在 node 上装卸工具。node 的 claude 2.1.287 比 Atlas 的 2.1.321 旧，`kb/docs/claude-code-behavior.md` 里有的行为只在 2.1.288 以后验过，建议用户先在 node 上 `claude update`。
    - **授权**：两台都在线后，在 node 的设备详情对 Atlas 点「授权访问」，检查免交互连接和项目仓库可读。
    - **跑一个子设备会话**：
      - 选一个主设备是 Atlas 的小项目（用户指定；要新建测试项目也先问）。
      - 建一个**主分支** Issue（worktree Issue 只能在主设备上运行），设备选 node，Agent 选 Claude。让它读一个文件、改一行、提交。
      - 核对：
        - 时间线显示运行在 node，从主设备取代码成功；
        - 会话说明里的命令行是 node 的 `~/.vibench/bin/vibench`（node 用户的主目录下），Agent 用它读得到 Issue；
        - 推回的 `vibench/…` 分支出现在 Issue 信息里，Atlas 的仓库里也有。
    - **收尾**（问用户）：
      - node 留不留在 live 的设备列表；
      - SSH 授权撤不撤：按根 `AGENTS.md` 的规则，平时撤销，撤销后和备份比对 `authorized_keys`；
      - `devices.bind` 关不关：开着时子设备入口一直在 tailnet 上监听。
14. **清理**（稳定运行用户定的时长之后，先问用户）：
    - 确认 `vibench-live/.live` 已不存在或为空（P2），`git -C /Users/alice/Code/vibench-live status` 没有未提交的东西；
    - `git worktree remove /Users/alice/Code/vibench-live`，`git branch -D live`（有远端的 `live` 分支时再问用户），`git worktree prune`；
    - 合并「清理阶段」的提交。

### 实施步骤

- [x] 1. 准备阶段的代码（2026-11-14：a1df5192 server、0ed2a209 cli、257e3192 和 59c9bc5f deploy），在「代码与文件改动」的准备阶段 1–6，拆分建议见 `私有归档·2026-11-14-ri-p3b-spec.md`。合并到 master。
- [x] 2. （2026-11-14 完成，10709b71；正在跑的 dev 组下次 `down` 再 `up -D` 才用新的 `portless-routes` 命令）Atlas 上 dev 让出 `vibench`：P20 那张清单的最后一项（`portless alias --remove vibench`、登记 `vibench-dev`、`hosts sync`），然后在新地址登录一次。
- [x] 3. 准备阶段的验收（2026-11-14 通过，`tmp/2026-11-13-release-install/ri-p3b-accept.md`；附带发现：没跑过 `setup` 的根目录里 `upgrade` 换完版本仍以退出码 1 结束，因为缺 `config.toml`。切换步骤里 `import-live-env` 在任何 `upgrade` 之前，不受影响）：
  - 单元测试复用做事会话的结果；
  - 在临时根目录里用真实的 `codesign` 走一遍 P19：装一个签名包，`upgrade --from` 一个未签名包被拒，设放行变量后通过。
    - `VIBENCH_HOME` 和 `HOME` 都指向临时目录：`install.sh` 会往 `~/.zprofile` 写 PATH。
    - `launchctl` 用假的（`VIBENCH_LAUNCHCTL`）：标签 `com.vibench.*` 是全机按用户共用的。
  - Portless 只用假的 `portless`：真的是全机共享的代理，不往里登记测试路由。
- [x] 4. 等 P2 完成、用户定好窗口时间。（2026-11-14 P2 完成，用户定当晚做，P36）
- [x] 5. 切换窗口：「切换步骤」1–10。（2026-11-14 22:45，停机约 50 秒，见 `私有归档·2026-11-14-ri-p3b-switch.md`；launchd 的 Dispatcher 缺 iCloud 授权，当晚临时在 herdr tab 前台运行，第二天用户点允许后恢复，见 `kb/next-up.md`；步骤 9 的推送待用户确认）
- [x] 6. 开机验收：步骤 11。（2026-11-15 用户定不做：Orbit 上验过开机自起，P40）
- [x] 7. 一次日常发布：步骤 12。（2026-11-15 `deploy_all.sh --skip-relay` 发 f0a786c2，live 0.19.0-local.202611150232，升级后 iCloud 授权还在，见 `私有归档·2026-11-15-ri-release.md`）
- [ ] 8. node：步骤 13（要 node 在线、用户在场；不在线就等，不影响其他步骤）。2026-11-14 只做了连接（P37）：子设备入口 `100.64.0.1:4631`，node 在线（`dsp_node`），代理 7897；SSH 授权和子设备会话（mdnotate，P38）等 node 的 claude 配好。
- [x] 9. 清理：步骤 14 和「清理阶段」的代码、文档、dev-space 规则。根目录跑 `pnpm test --changed`、`pnpm typecheck`、`pnpm test:deploy`。
  - 2026-11-16：代码、文档、worktree、`live` 分支已清理（`78fe6707`、`d0191736`、`fa9e568e`，`私有归档·2026-11-16-p3b-clean.md`）。dev-space 规则经用户同意后在 scripts 仓库 `b17aa40` 应用：删掉 `vibench-live` 条目和 `live-deploy-snapshots` 归档规则，保护 `~/.vibench` 的 `versions`、`current`、`previous`、`backups/20*`、`backups/live.env.*`，版本和升级快照的保留交给安装版。`backups/before-rollback-*` 两边都不清理，目前 0 个。
- [ ] 10. 勾选总 plan 的 P3b。

### 测试与验证

| PRD 验收标准 | 怎么验 |
|---|---|
| 升级拒绝换签名团队、拒绝未签名包；同团队照常；ad-hoc 换签名放行 | `test/admin/upgrade.test.ts`、`signature.test.ts`（假 `signature`）；实施步骤 3 用真实 `codesign` 走一遍；步骤 12 的日常发布不出提示 |
| `setup` 默认 `vibench`，被占时不覆盖；启动器不覆盖 | `test/admin/setup.test.ts`、`launcher.test.ts`、`portless.test.ts`（假 `portless list`） |
| `import-live-env` 写 `vibench-live` 和 `secure_cookie` | `test/admin/config-command.test.ts`；步骤 6 打印的去向 |
| dev 的入口改名 | 实施步骤 2：`portless list` 有 `vibench-dev.localhost → 4621`、没有 `vibench.localhost`，新地址能登录 |
| 手机不重新配对就能用，数据都在，启动 Issue 收到推送 | 步骤 9：手机打开 app.vibench.dev，Issue 列表和会话记录与窗口前一致，启动一个小 Issue，收到推送 |
| Dispatcher 经配对接上，设备 id 不变，共享密钥被拒 | 步骤 8：设备页的设备 id 与窗口前相同；`config.toml` 里没有共享密钥；P3a 的 B2 测试守着「领养后共享连接被拒」 |
| 重启并自动登录后服务自己起来 | 步骤 11 |
| 一次日常发布用 `vibench upgrade --from` | 步骤 12；`vibench status` 的构建号是新提交，没有签名提示 |
| 清理后没有 live worktree、live 分支和 `pnpm live` | `git worktree list`、`git branch --list live`、`pnpm live` 报找不到脚本 |
| node 作为子设备跑通会话 | 步骤 13；设备页 node 在线，会话运行在 node，会话说明里的命令行是 node 的 `~/.vibench/bin/vibench`，推回的分支在 Atlas 的仓库里 |

### 风险与待定

- **已定**：
  - 原 P13（升级时要不要验签）→ P19，见 S6 和准备阶段 3。
  - 原 P14（`setup` 的 Portless 默认名）→ P20，见 S7 和准备阶段 4。
  - 原来「Orbit 改连 live 之后 dev 没有子设备」那一条作废：Orbit 不连 live（P18）。
- **回退不丢数据的前提是没跑过新迁移**（S2、S5）：
  - 切换用的包和旧形态的 live 是同一个提交，回退只清令牌。
  - 切换之后一旦用 `vibench upgrade` 升到带新迁移的版本，再回旧形态就要先 `rollback`，会丢掉那次升级之后写入的数据。
  - 所以切换后的头几次日常发布，尽量等确认不回退了，再发带迁移的版本。稳定运行几天之后再出问题，应该修安装版，而不是回退。
- **隐私权限（TCC）**：
  - P3a 在 Orbit 上证实：授权记在 `bin/vibench` 名下，同团队升级后还在。P19 挡住换团队。
  - 还没验过的是作者真实的环境：iCloud 里的 `~/.claude`、`~/.codex` 配置，外接盘。步骤 11、12 看。
  - 授权失效的话，按 P3a「要先验证的点」里的候选做法停下问用户。
- **launchd 下的 KI-33**：P3a 在 Orbit 上用 Codex 测过 `kickstart -k` 和 `bootout` 各 3 次，都是 `shutdown`。Atlas 上第一次 `vibench upgrade` 时看一眼 Dispatcher 的日志，确认 claude 会话是 `shutdown` 而不是 `failed 143`。
- **`deploy_all.sh` 在窗口前后行为不同**：步骤 1 合并之后、窗口之前，不要运行它的 live 一步（它会找 `vibench` 命令而找不到）。窗口安排在 P2 之后尽快做。
- **dev-space 的规则在另一个仓库**，改之前先问用户；窗口之后的第一次 06:00 归档要看一眼结果。
- **Portless 只能读 `portless list` 的文字**：
  - 0.15.8 没有机器可读的输出。将来格式变了就认不出，`setup` 和启动器都不登记：`setup` 当场说明原因，启动器把原因写进 Server 的日志。宁可没有 `.localhost` 入口，也不覆盖别人的路由。
  - 升级 Portless 之后，核对 `parseRoutes` 的测试样本还对得上。
- **签名核对的边界**：
  - `rollback`、`upgrade --recover` 只提示不拒绝。
  - `install.sh` 在没有数据时换包不核对。
  - 子设备的 Dispatcher 自动升级和命令行自我替换不核对：它们从主机下载，主机装的是签名包时，下载到的就是同一份签名二进制。
  - 放行变量名 `VIBENCH_ALLOW_SIGNER_CHANGE` 是本 spec 定的。
- **node**（2026-11-14 只读查过）：
  - **新环境**：macOS 27.0.1，比 Atlas 新；P3a 的 launchd、TCC 实测都不是在 27 上做的。登录用户不是 alice，路径都在那个用户的主目录下（Server 用 hello 报的根目录拼路径，不受影响）。登录 shell 是 fish：`curl … | sh -s -- <码>` 可以照用；手动带 `VIBENCH_HOME=…` 的写法要 fish 3.1 以上，用默认根目录就不需要。
  - **没查的**（任务只授权了几条只读命令）：
    - claude 登录了没有；
    - 要不要代理；
    - Git 的姓名和邮箱、mise 或 uv、rsync；
    - Tailscale 的命令行不在 PATH 里，App 自带的命令行经 ssh 起不来。在线状态是从 Atlas 的 `tailscale status` 看的。
  - 这些步骤 13 的检查清单会列出来，由用户补。
- **用户已定（2026-11-14）**：
  - node 的 Claude 走它本机的 7897 代理（`claude_proxy = "http://127.0.0.1:7897"`，步骤 13 先确认 node 上 7897 有代理在听）（P24）；
  - 测完 node 留在 live，对 Atlas 的 SSH 授权也留着，设备入口（`devices.bind`）保持打开（P25）。
- **待用户决定**（步骤 13 之前问）：
  - node 先 `claude update` 吗；
  - 子设备会话用哪个项目。
- **本 spec 自己定的**（协调者可以改）：
  - ~~Storybook 不改名~~：用户 2026-11-14 定为跟着改成 `storybook.vibench-dev.localhost`（P23），由准备阶段 dev 改名的任务一起改；
  - 放行变量的名字和范围；
  - `rollback` 只提示；
  - Portless 查不了时不登记。
