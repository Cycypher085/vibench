---
created: 2026-11-13
tags:
  - release
  - install
  - launchd
  - cli
  - spec
---

# P3a：发布包、`vibench` 命令和后台服务

属于[总 plan](index.md) 的第三期前半，依赖 [P1](vibench-home.md)（根目录）。P3 按用户 2026-11-13 的决定拆成两份：本期是代码，在一个测试账号上验收，不碰 live；作者的 live 切换和清理在 [P3b](live-switch.md)。

## PRD

### 背景

- **要用上 Vibench，现在得这样做：**
  - 克隆仓库，装 mise、pnpm、process-compose、envops；
  - 在本机编译，用 process-compose 运行；
  - 用 Portless 提供本机 HTTPS 入口。
- **作者的 live 也是这样运行的：**
  - 跑在一个 git worktree 和一个 live 分支上；
  - 每次部署都在现场 `pnpm install` 并编译。
- **管理命令分散在 `pnpm live` 里。** 主设备的 Dispatcher 和子设备的装法不一样：主设备靠共享密钥，子设备靠配对。

### 目标

- 一个发布包，用一行命令装进 `~/.vibench`，再用 `vibench setup` 完成初始化，后台服务开机自启。
- 升级和回滚都用 `vibench` 命令完成。

### 功能与交互

- **安装**
  - 运行 `curl -fsSL <地址>/install.sh | sh`。
  - 这条命令下载发布包、核对校验和、装进 `~/.vibench`，把 `~/.vibench/bin` 加进 shell 的 PATH，最后提示运行 `vibench setup`。
  - 不需要 sudo，不需要编译，也不需要事先装 Node、Bun 或 pnpm。
  - 本期还没有公开的下载地址，所以安装脚本也接受一个本地的包文件或一个网址。默认地址在 P5 接上。
- **`vibench setup`**，交互式，可以重复运行，已经做过的步骤会跳过：
  1. 建账号：用户名和密码。
  2. 中转：二选一。粘贴邀请码，加入 Vibench 的中转；或者填写自建的中转和托管站地址。也可以先跳过，以后再用 `vibench relay join` 加入。
  3. 本机的 Dispatcher：自动配对，和子设备一样，不再用共享密钥。
  4. 后台服务：注册并设为登录后自动启动。
  5. 检查 Claude Code 和 Codex 有没有装好、有没有登录，没有的给出办法。
  6. 打印手机的配对二维码和链接。
- **`vibench status`**
  - 显示版本、通道、各服务是否在运行、中转的状态、设备、最近一份快照。
  - 无人值守的条件没满足时，给出修复提示，例如自动登录、断电后自动开机。
- **`vibench upgrade [--from <包>]`**
  - 先说明会中断正在进行的会话，确认后（或带 `--yes`）开始。
  - 步骤：停服务、给库做快照、切到新版本、启动、检查健康。
  - 新版本起不来时，自动切回上一个版本和升级前的库，并说明原因。
  - 保留最近几个版本，以便回滚。升级前的快照也只保留最近几份，一次升级只留一份整库。
  - 拒绝装上比当前数据更旧的版本（表结构比库旧），要回到旧版本用 `rollback`。
- **`vibench rollback`**
  - 回到上一个版本。
  - 如果新版本改过表结构，同时恢复升级前的快照，并明确说出快照之后写入的数据会丢。
- **其他管理子命令**：配对链接、改密码、中转的加入/状态/开关/退出、看日志、启停服务、改配置（Claude 代理、子设备访问用的地址、推送代理），以及卸载。卸载默认保留数据，明确要求时才删除。
- **作者的运维子命令**：从 `pnpm live` 原样搬过来，包括导入 Issue、停掉一条会话、移除一次验收。它们只操作本机的主机。
- **Agent 的子命令**
  - 和现在的命令行一样。
  - 在 Vibench 的会话里运行任何管理子命令都会被拒绝，并说明原因。
- **本机入口**
  - 浏览器入口只监听本机，作为排障时的后路，用 Chrome 打开。
  - 机器上装了 Portless 的，额外登记 `https://vibench-live.localhost`，作者的 live 照旧用这个地址。没装 Portless 也不影响任何功能。
- **子设备**
  - 用 `vibench config` 设置子设备能访问到的主机地址（要求两台机器在同一个网络，例如同一个 tailnet）。设置好以后，设备页可以生成子设备的安装命令。
  - 子设备装上的 Dispatcher 和主机是同一个版本。
- **作者的 live**：本期不切换（见 P3b）。本期提供切换要用的东西：从 `live.env` 导入配置，以及保留原设备 id 的配对。

### 不做的事

- 不切换作者的 live，不删 live worktree 和 live 分支，`pnpm live` 照旧可用。这些在 P3b。
- 不做公开下载、通道、nightly 站，也不提升 1.0.0。这些在 P5。
- 不做自动升级，不做 Homebrew。
- dev 环境照旧用 process-compose 和 Portless。

### 验收标准

- 在一个从没装过 Vibench 的 macOS 用户账号上（没有 mise、pnpm、process-compose、envops、Portless）：用发布包安装、运行 `vibench setup`、手机配对，然后启动一个 Issue 并收到推送。
- 重启 Mac 并自动登录以后，服务自己起来。
- `vibench upgrade` 升到新包成功。故意给一个起不来的包，`upgrade` 自动回到原来的版本，数据不丢。
- `vibench rollback` 能回到上一版；改过表结构时，库也恢复到升级前的样子。
- 在 Vibench 会话里运行 `vibench upgrade` 被拒绝。
- 主机的 Dispatcher 是经配对接上的，不再使用共享密钥。
- 子设备用设备页给出的命令接入主机，跑通一个子设备会话。

## Tech Design

遵守总 plan 的 D3（根目录布局）、D7/D8（发布包与版本号）、D9（launchd）、D10（一个 `vibench`）、D11（`config.toml`）、D12（通道决定托管站）。P1 的 `VIBENCH_HOME` 解析和 hello 里的根目录字段是本期的前提；本期只沿用 D3 的布局，不要求 P2 已经把 live 的数据搬好，可以和 P2 同时进行；下文把 P1 的解析函数记作 `vibenchHome()`，实现时按 P1 实际的名字。

### 现状

- **live 的控制**全在 `deploy/live.ts`（754 行，由 `deploy/live.sh` 经 `mise exec -- node` 启动）：
  - `deploy()`：停机 → `backup()`（`node:sqlite` 的 `VACUUM INTO` 加 `pragma integrity_check`）→ `git reset --hard` → `build()`（`mise`、`pnpm install`、编译 web/dispatcher/cli）→ `start()`（`configure()` 每次生成 `dispatcher.toml`，`process-compose up`）→ `waitHealthy()`（浏览器入口的 `/api/auth/me` 返回 401）→ `installLocal()` 装主设备的 CLI。
  - 开机：`autostart()` 写 `dev.vibench.live` 的 plist（`AbandonProcessGroup`、`LimitLoadToSessionType=Aqua`），调 `boot()`：先 `waitForProxy()`（`nc` 探代理端口，最多 120 秒），再 `start()`；结果写 `run/boot.json`。
  - `unattendedStatus()` 检查 plist、PATH 里的工具、`pmset` 的 `autorestart` 和 `sleep`、`autoLoginUser`。
  - `serverCli()` 把 `relay`、`user`、`import-issues`、`stop-session`、`remove-acceptance`、`import-dev`、`sync-dev` 转给 `apps/server/src/cli/*`。
  - `configKeys()` 是 `live.env` 的白名单；`configure()` 把 `VIBENCH_DISPATCHER_SECRET` 写进 `dispatcher.toml` 的 `token`。
- **进程**（`process-compose.live.yaml`）：Server 带 `portless alias vibench-live <web 端口>`，环境变量是 `VIBENCH_HOST=127.0.0.1`、`VIBENCH_PORT`、`VIBENCH_DB_PATH`、`VIBENCH_RELAY_STATE_DIR`、`VIBENCH_BUILD_ID`、`VIBENCH_WEB_DIST`、`VIBENCH_WEB_PORT`、`VIBENCH_COOKIE_SECURE=true`；两个进程都 `restart: always`，由 `deploy/live-restart-delay.sh` 做指数延迟（2 秒起，连续短命时 5、10、20…封顶 300 秒，状态在 `run/restart/<名>`）；Dispatcher 用 `shutdown.parent_only: true`（KI-33）并在命令里 `unset` 掉 `CLAUDECODE*`、`NODE_*`、`VIBENCH_*` 等（KI-30 的内容现在只剩在 `私有归档·2026-11-12-ki109-claude-runtime-test-env.md` 里：live 只清三个 Claude 变量，其余会话变量从 Claude Code 里 `pnpm live up` 时会被继承；`known-issues.md` 里已没有 KI-30 条目，写本期文档时先核对，再决定要不要重新记）。
- **打包先例**：`deploy/hosted/cli.ts` 的 `relayBuild()`：`git archive` → 解到临时目录 → `pnpm install --frozen-lockfile --ignore-scripts` → esbuild（`platform: 'node'`、`format: 'esm'`、`packages: 'bundle'`、`createRequire` 的 banner、外置 `bufferutil`/`utf-8-validate`）→ 固定版本的 Node（`nodeVersion`、`nodeSha`，下载后核对）→ `build.json`（含每个文件的 SHA-256）→ `release-smoke.ts` 冒烟 → `tar`。`apps/relay/AGENTS.md`：打包后资源（迁移 SQL）相对源码的位置要一起改并验证。
- **Server 里写死的位置**：
  - `apps/server/src/db/client.ts` 的 `MIGRATIONS_DIR = join(import.meta.dirname, '..', '..', 'drizzle')`，打成一个 bundle 后会指错。
  - `http/dispatcher-download.ts`：默认产物用 `import.meta.url` 找 `apps/dispatcher/dist/vibench-dispatcher`，版本头来自 `import pkg from '../../../dispatcher/package.json'`，esbuild 会把它**烤进 bundle**。
  - `http/cli-download.ts`：`DEFAULT_BINARY`、`DEFAULT_PACKAGE` 同样用 `import.meta.url`，运行时读 `apps/cli/package.json` 的 `version`。
  - `config.ts` 只读环境变量：`VIBENCH_BUILD_ID`（默认 `dev`）、`VIBENCH_DISPATCHER_SECRET`（必填）、`VIBENCH_PUBLIC_URL`、`VIBENCH_DISPATCHER_BINARY`、`VIBENCH_CLI_BINARY`、`VIBENCH_WEB_DIST` 加 `VIBENCH_WEB_PORT`（要么都设要么都不设）、`VIBENCH_COOKIE_SECURE`（`auto` 看 `isHttps`，见 `http/app.ts`）等。
  - `runtime.ts` 的 `listen()`：主端口绑 `config.host`，上面是全部路由（`/api/*`、`/dispatcher/*`、`/agent/v1`、`/cli/*`）；浏览器入口（`http/web-entry.ts`）是另一个只绑 `127.0.0.1` 的 http 服务器，只给 `/api/*` 和静态文件，`INTERNAL` 正则把 `/dispatcher|agent|cli|healthz` 挡成 404。
- **共享密钥有两个用途**：`gateway/gateway.ts` 的 `authenticate()` 接受 `Bearer <VIBENCH_DISPATCHER_SECRET>`（身份 `shared`，hello 里的 id 就是设备 id）；`domain/agent-access.ts` 的 `cliCredential()` 用它做 HMAC 派生每条会话给 Agent CLI 的凭据。`DevicesService.allowDevice(id, shared)`：设备行有 `tokenHash` 之后，共享密钥连接被拒。
- **配对**：`domain/pairing.ts` 的 `createCode()` 必须有 `publicUrl`，`redeem()` 返回的 `serverUrl` 也是 `publicUrl`；`apps/dispatcher/src/pair.ts` 要求这个值与 `--server` 一致，已有配置文件且 server 相同就直接当作配过；`/dispatcher/pair` 在主端口（`http/app.ts`）。owner socket 的命令（`relay/rpc.ts` 的 `HostCommand`：`stop_session`、`pair_link`、设密码；`cli/owner.ts` 的 `ownerCommand`）目前没有「生成设备配对码」。
- **Dispatcher**：`service.ts` 的 `installService()`（label `com.vibench.dispatcher`、`KeepAlive`、`ThrottleInterval 10`、PATH 快照、日志在 `<home>/.vibench/logs/`）；`self-update.ts` 只在协议版本不符时用 `download.ts` 的 `downloadBinary()` 从 Server 换二进制；`dispatcher.ts` 的 `VERSION = pkg.version`（编译时烤进去）。
- **CLI**：`apps/cli/src/update.ts` 的 `isNewer()` 只认纯数字 `x.y.z`，`installUpdate()` 用 `<新二进制> --version` 比版本；`version.ts` 的 `VERSION` 来自 `package.json`；`scripts/install.ts` 的 `installLocal()` 被 `live.ts` 引用。
- **Server 的命令行入口**（`apps/server/src/cli/`）：`relay.ts`、`set-user.ts`、`session-stop.ts`、`acceptance-remove.ts`、`dev-to-live.ts` 都是独立脚本，靠环境变量（`VIBENCH_DB_PATH`、`VIBENCH_RELAY_STATE_DIR`、`loadConfig(env)`）工作；`pair-link` 和设密码先找运行中 Server 的 owner socket，没有才在 owner 锁下自己做。
- **会话环境变量**：`VIBENCH_URL`、`VIBENCH_SESSION`、`VIBENCH_SESSION_AUTH`（`apps/cli/src/client.ts` 的 `SESSION_VARIABLES`），由 Server 经 `session.start` 的 `env` 注入。
- **文档**：`kb/docs/deployment.md`（部署、无人值守、隔离、HTTPS 与 cookie、多设备入口、Agent 命令行）、`kb/docs/multi-device.md`。

### 方案

**一句话**：用一个脚本（`deploy/release/`）从提交构建出不可变的发布包（esbuild 打好的 Server、固定版本的 Node、Web、迁移、两个 Bun 二进制）；`vibench`（Bun，`apps/cli`）既是 Agent 的只读命令行，也是管理命令；凡是要碰库的事交给包里的 Node 脚本；两个 LaunchAgent 经 `vibench service-run` 启动 Server 和主设备的 Dispatcher；升级是一个有快照、有健康检查、失败自动退回的事务。作者的 live 用同一个包，切换在 P3b。

**本期的关键决定**（与总 plan 的 D 编号不冲突，只在它们之内做选择）：

| # | 决定 | 理由 / 否决的备选 |
|---|---|---|
| T1 | **包清单拆成两份**：`build.json`（在 tar 里，不变：提交、构建时间、`contentId`、每个文件的 SHA-256、Node 版本和校验和、`apiVersion`/`tunnelVersion`/`protocolVersion`、迁移条数）和 `release.json`（在 tar 外：`version`、`channel`、`build`、`contentId`、tar 文件名和 SHA-256）。安装时两份都放进 `versions/<版本>/`，运行时的版本和通道只读 `release.json` | D8 要「原样提升」，P5 的验收要「提升前后包的校验和一致」。版本和通道放在 tar 里，提升就必须重打 tar，校验和变；放在 tar 外则 tar 一字节不变，提升只是发一份新的 `release.json`。否决：单一清单放进 tar（P5 的校验和验收做不到） |
| T2 | **版本号用 semver，本期的本地构建是 `0.16.0-local.<UTC yyyymmddHHMM>`**（2026-11-14 起 `0.16.0` 改为取被构建提交里 `apps/cli/package.json` 的版本，065d276e）（P5 的 nightly 是 `1.0.0-nightly.<日期>.<序号>`，稳定版 `1.0.0`）。**子设备上的命令行改成「跟主机同版本」**：主机报的版本和自己的不同就下载替换，不再只升不降 | 「只升不降」是为了 dev 和 live 共用 `~/.vibench/bin/vibench`（`update.ts` 开头的注释），P1 之后不再共用，这个理由没了；而回滚和换通道都会让主机的版本变小，只升不降会让子设备的命令行比主机新、卡在那里。旧的命令行（Orbit 的 0.15.x）的 `isNewer()` 只认纯数字，看到 semver 预发布号就不升级、照旧能用；Orbit 在 P3b 重新配对到 live 时重跑安装命令，会直接换上新的命令行。否决：纯数字 `0.16.<时间戳>`（稳定版 `1.0.0` 会小于它来自的 nightly，比较规则只能靠约定） |
| T3 | **二进制不烤版本号**：编译出的 `vibench` 和 `vibench-dispatcher` 的版本读紧挨着自己的文件 `<可执行文件路径>.version`（单行文本）。没有这个文件（开发、测试、老安装）就用编译时的 `package.json` 版本，行为和现在一样。Server 的版本从环境变量 `VIBENCH_VERSION` 来，由启动器读 `release.json` 后给；`VIBENCH_BUILD_ID` 来自 `build.json` 的 `build` | 二进制字节不能因提升而变（D8）。否决：把 `release.json` 放在二进制旁（子设备没有包，只有二进制） |
| T4 | **管理子命令放进 `apps/cli`（Bun）**，用动态 `import()` 加载，Agent 的读命令启动速度不变；凡是要打开 SQLite 的事（快照、完整性检查、迁移演练、`user`、`relay`、`stop-session` 等）由包里的 Node 脚本做，`vibench` 用包里的 `node/bin/node` 启动它们 | 否决「全部放进 Bun」：`node:sqlite` 在 Bun 下没有把握（总 plan D7 的结论），而且 Server 的 `src/cli/*` 已经是 Node 脚本，重写没有收益。否决「另做一个 Node 的 `vibench-admin`」：用户只想要一个命令（D10） |
| T5 | **SQLite 快照用包里 Node 的 `node:sqlite`**（`VACUUM INTO` 加 `pragma integrity_check`），和现在 `live.ts` 的 `backup()` 一样；不依赖系统的 `sqlite3` | 系统有 `/usr/bin/sqlite3`，但版本随 macOS，和 Server 用的不是同一个 SQLite；`bun:sqlite` 与 Node 的 WAL、锁行为没有对照过 |
| T6 | **`config.toml` 由 Bun 一侧解析，翻成环境变量再交给 Server**；Server 仍然只读环境变量，不加 TOML 解析 | Node 24 没有 TOML 解析器，加依赖不如在 Bun 里用 `Bun.TOML`；Server 的测试和 dev 也都是环境变量，一条路径 |
| T7 | **两个 LaunchAgent 都经 `vibench service-run <server\|dispatcher>` 启动**。它是一个值守进程：算重启延迟、等条件、清洗环境、启动子进程、写带时间戳的日志并轮转、把信号转给子进程。子设备的 Dispatcher 仍然用现在的 `service install`（直接启动二进制），不动 | 把 `live-restart-delay.sh`、开机等代理、`depends_on`、`unset` 环境变量这几件 process-compose 的活集中到一个可测的 TypeScript 里；launchd 自己只有固定的 `ThrottleInterval`，没有指数退避，也不轮转日志。否决「`exec` 替换自己」：之后没人轮转日志 |
| T8 | **升级由正在运行的（旧）`vibench` 编排**，新包只提供文件、迁移和自己的 `build.json`。事务开始前先在一份在线快照的拷贝上用新包的迁移演练一遍 | 编排逻辑放在新版本里，出 bug 时恰恰是回滚最需要它的时候。代价见「风险与待定」 |
| T9 | **Server 的 Agent 凭据密钥与共享密钥分开**：`config.ts` 新增 `VIBENCH_AGENT_KEY`（`cliCredential` 用它），`VIBENCH_DISPATCHER_SECRET` 变成可选，只留给 dev、`pnpm stack` 和测试；`DispatcherGateway.authenticate()` 在没有共享密钥时只认设备令牌。安装版只设 `VIBENCH_AGENT_KEY`，它放在 `config.toml` 的 `[secrets]` | 去掉共享密钥是 PRD 的要求；Agent 凭据还要 Server 自己的一个密钥，不然重启后恢复的会话凭据对不上 |
| T10 | **主设备的 Dispatcher 经回环地址配对**：owner socket 新增 `pair_code`（生成一次性配对码，不需要 `publicUrl`）；从回环连来的 `/dispatcher/pair` 请求，`serverUrl` 返回 `http://127.0.0.1:<主端口>`。作者的 live 已有设备行（共享密钥身份），用「领养」保留设备 id：配对码带 `adoptDeviceId`，兑换时给那一行设一个令牌，而不是新建设备 | live 的项目、会话、worktree 都挂在现有设备 id 上；新建设备就得改写库里所有引用。`allowDevice(id, shared)` 本来就会在设备有令牌之后拒绝共享密钥，所以领养之后旧的共享密钥自然失效 |
| T11 | **子设备入口是 Server 的第二个监听器**（`device_bind` 加 `device_port`，默认关闭），只提供 `/dispatcher/*`（含 WebSocket 升级）、`/cli/download/*`、`/agent/v1/*`、`/healthz`，其余 404；主端口和浏览器入口仍然只绑 127.0.0.1 | 否决「把 `VIBENCH_HOST` 改成 0.0.0.0」：会把 `/api/*` 的密码登录暴露在局域网上。否决「靠 `tailscale serve --tcp` 转发」（dev 现在这样）：用户要多装一个东西、多做一步，作为替代做法仍然写进文档 |
| T12 | **`bin/vibench` 和 `bin/vibench-dispatcher` 是真实文件，不是符号链接**，由升级事务原子地从 `versions/<版本>/bin/` 复制过去（连同 `.version`）。launchd 的 plist 指向 `bin/` 下的路径，升级时不用改 plist | D3 的布局；子设备上的 Dispatcher 和 CLI 自己替换自己，符号链接会被 `rename` 换成普通文件。代价是主机上每个二进制有两份（约 60 MB 各），可以接受 |
| T13 | **浏览器入口的 cookie `Secure` 由配置决定**：`server.secure_cookie` 默认 `false`（任何浏览器都能在 `http://127.0.0.1:<web 端口>` 登录），`vibench setup` 发现 PATH 里有 `portless` 时设为 `true`（Portless 是 HTTPS，和现在 live 一样）；`true` 时后路只有 Chrome | PRD：没装 Portless 也不影响任何功能。Safari 不会在 http 地址上保存带 `Secure` 的 cookie（`kb/docs/deployment.md`「HTTPS 与登录 cookie」），所以不能无条件设 `true` |

### 数据变动

**1. 根目录增量**（在 D3 的布局上。`data/`、`relay/`、`backups/`、`dispatcher/`、`worktrees/` 在全新安装时由 `setup` 和各进程自己建，作者的 live 由 P2 摆好）：

```
~/.vibench/
  bin/vibench  bin/vibench.version  bin/vibench-dispatcher  bin/vibench-dispatcher.version
  versions/<版本>/       build.json release.json node/ server/ web/ bin/（含 .version）
  current -> versions/<版本>        previous -> versions/<上一版>（符号链接，原子切换）
  config.toml            0600，主机配置，含密钥
  dispatcher.toml        0600，P1 定的位置；由 pair 写
  run/state.json         {current, previous, upgrades:[{from,to,snapshot,at}]}
  run/upgrade.json       升级或回滚进行中才有：{from,to,snapshot,phase,startedAt}
  run/vibench.lock       管理命令互斥（O_EXCL 的 pid 文件，过期自动清）
  run/boot.json  run/restart/<server|dispatcher>   沿用 live 的格式
  logs/server.log  logs/dispatcher.log  logs/launchd-*.log     值守进程写，各 10 MB × 3 份
  backups/<UTC>-<旧版本>/{vibench.sqlite,backup.json,config.toml,dispatcher.toml}
```

**2. `build.json`**（`schema: 1`）：`build`（提交的 40 位 SHA）、`builtAt`、`contentId`（对排序后的 `files` 取 SHA-256）、`platform: "darwin-arm64"`、`node: {version, sha256}`、`apiVersion`、`tunnelVersion`、`protocolVersion`（构建时从 `packages/connection`、`packages/protocol` 读）、`migrations`（`apps/server/drizzle` 里的迁移条数）、`files`（相对路径 → SHA-256，不含 `build.json` 自己）、`testOnly?`（只有测试用的坏包才有，`upgrade` 拒绝它）、`signing`（`{identity, teamId}`：两个 Bun 二进制用哪个 Developer ID 签的名；构建时没给 `VIBENCH_CODESIGN_IDENTITY` 就是 `null`，构建会警告，见决定 P8、KI-123）。

**3. `release.json`**（`schema: 1`）：`version`、`channel`（`local`｜`nightly`｜`stable`，本期只产出 `local` 和 `nightly`）、`build`、`contentId`、`archive`（文件名）、`sha256`（tar 的）、`size`、`createdAt`。提升（P5）只改 `version` 和 `channel`。

**4. `config.toml`**（`version = 1`；`vibench config` 读写，写入时校验，原子替换，保持 0600）：

| 键 | 默认 | 对应的 Server 环境变量 / 去向 |
|---|---|---|
| `channel` | `stable` | 只决定 `web_origin` 的默认值（D12）和升级取包的位置（P5） |
| `host.name` | 系统主机名 | `VIBENCH_HOST_NAME` |
| `server.web_origin` | 按通道：`https://app.vibench.dev`；自建时填自己的 | `VIBENCH_WEB_ORIGIN`（改它会让所有托管设备的通行密钥和推送订阅失效，命令里要确认） |
| `server.port` | 4630 | `VIBENCH_PORT`；`VIBENCH_HOST` 固定 `127.0.0.1` |
| `server.web_port` | 4638 | `VIBENCH_WEB_PORT`；`VIBENCH_WEB_DIST` 固定为 `current/web` |
| `server.secure_cookie` | `false` | `VIBENCH_COOKIE_SECURE`（T13） |
| `server.push_proxy`、`server.push_subject` | 无 | `VIBENCH_PUSH_PROXY`、`VIBENCH_PUSH_SUBJECT` |
| `server.login_ttl_days`、`login_max_failures`、`login_lock_minutes`、`command_timeout_ms`、`auto_resume` | 与 `config.ts` 的默认相同 | `VIBENCH_LOGIN_TTL_DAYS`、`VIBENCH_LOGIN_MAX_FAILURES`、`VIBENCH_LOGIN_LOCK_MINUTES`、`VIBENCH_COMMAND_TIMEOUT_MS`、`VIBENCH_AUTO_RESUME` |
| `devices.public_url` | 无 | `VIBENCH_PUBLIC_URL`（子设备能访问到的地址） |
| `devices.bind`、`devices.port` | 无（关闭）、4631 | 新增 `VIBENCH_DEVICE_BIND`、`VIBENCH_DEVICE_PORT`（T11） |
| `portless.name` | `vibench-live` | 启动 Server 前 `portless alias <名> <web_port>`，失败不影响 |
| `agent_env.<NAME>` | 无 | 只传给 Dispatcher 进程，从而传给 Agent：`ANTHROPIC_*`、`CODEX_HOME`、`CLAUDE_CONFIG_DIR`、`NO_PROXY`、`*_PROXY` |
| `service.keep_versions`、`service.keep_snapshots`、`service.proxy_wait_seconds`、`service.health_seconds` | 3、5、120、60 | 本期新增，见「逻辑变动」。`keep_snapshots` 是 `backups/` 里保留的升级快照份数 |
| `secrets.agent_key` | `setup` 生成 | `VIBENCH_AGENT_KEY`；`config list` 里遮住 |

上表之外，`serverEnv()` 按根目录固定给出 `VIBENCH_DB_PATH=<home>/data/vibench.sqlite`、`VIBENCH_RELAY_STATE_DIR=<home>/relay`、`VIBENCH_RESOURCE_DIR=<home>/current/server`、`VIBENCH_WEB_DIST=<home>/current/web`，它们不是用户可改的键。Server 自己不读 `VIBENCH_HOME`，所以没有 P1 那样的守卫：开发进程不经 `service-run`，拿不到这些路径。

`live.env` 白名单逐项的去向（`vibench config import-live-env <文件>` 做，只打印键名和去向，不打印值）：`VIBENCH_DISPATCHER_SECRET` → `secrets.agent_key`（沿用旧值，进行中的会话凭据不变）；`VIBENCH_WEB_ORIGIN`、`VIBENCH_HOST_NAME`、`VIBENCH_PUSH_PROXY`、`VIBENCH_PUSH_SUBJECT`、`VIBENCH_LOGIN_*`、`VIBENCH_COMMAND_TIMEOUT_MS`、`VIBENCH_AUTO_RESUME` → 上表同名的键；`VIBENCH_CLAUDE_PATH`、`VIBENCH_CODEX_PATH`、`VIBENCH_HERDR` → `dispatcher.toml` 的 `claude_path`、`codex_path`、`herdr`（`live.ts` 的 `configure()` 现在就是这样翻的）；`ANTHROPIC_*`、`CODEX_HOME`、`CLAUDE_CONFIG_DIR`、`NO_PROXY` 和其余 `*_PROXY` → `agent_env`（现在 `env_file` 把它们给了 Dispatcher）。Claude 代理本身仍是 `dispatcher.toml` 的 `claude_proxy`（D6，P1 已写成显式值）。

**密钥的生成与权限**：`secrets.agent_key` 由 `setup` 用 `crypto.randomBytes(32)` 生成（base64url），`config.toml` 创建时 `mode: 0o600`、临时文件加 `rename`；根目录 0700。`dispatcher.toml` 的令牌由配对写入（`pair.ts` 已经是 0600）。同一个用户读得到它们，和 KI-71 一样的边界，本期不解决（候选是钥匙串，未核实）。

**5. 数据库**：`pairing_codes` 加一列 `adopt_device_id`（可空，外键指向 `devices.id`），一个迁移。`createCode()` 可传它，`redeem()` 见到它就更新那一行设备的 `tokenHash` 而不是插入，且该设备必须存在、未移除、`tokenHash` 为空。写迁移前先读 `apps/server/AGENTS.md`「迁移」。

**6. 旧数据**：不迁移库内容。作者 live 的旧东西（`dev.vibench.live` 的 plist、`live.env`、`process-compose.live.yaml`）本期不动，在 P3b 处理。

### 逻辑变动

**`deploy/release/`（新，Node，不依赖 `apps/*` 运行时）**

- `cli.ts`（根目录脚本 `"release": "mise exec -- node deploy/release/cli.ts"`）：
  - `build [--ref COMMIT] [--version X.Y.Z] [--channel local|nightly] [--out DIR] [--test-break server-start]`：默认 `HEAD`、版本按 T2、输出到 `tmp/releases/vibench/`。
  - `verify <tar>`：解到临时目录，逐文件核对 `build.json`，再跑冒烟。
- 构建顺序（沿用 `relayBuild()` 的写法）：
  1. `git archive <sha>` → 临时目录 → `pnpm install --frozen-lockfile --ignore-scripts`。
  2. Web：`VIBENCH_BUILD_ID=<sha> pnpm --filter @vibench/web build`（本地模式，Web 的构建号仍是提交 SHA，提升时不变）。
  3. Bun 二进制：`pnpm --filter @vibench/cli build`、`pnpm --filter @vibench/dispatcher build`（`bun build --compile --target=bun-darwin-arm64`）。
  4. Server：esbuild 打 `server/main.mjs` 和 `server/cli/{relay,set-user,session-stop,acceptance-remove,dev-to-live,db-tools,smoke}.mjs`（每个一个入口，不改现有脚本的结构），`packages: 'bundle'`、外置 `bufferutil`/`utf-8-validate`；复制 `apps/server/drizzle` 到 `server/drizzle`。
  5. Node：下载 `node-v<版本>-darwin-arm64.tar.xz`，核对写死的 SHA-256（实现时从 nodejs.org 的 `SHASUMS256.txt` 取），放 `node/bin/node` 和 `node/LICENSE`。版本与 `mise.toml` 的 `node = "24"` 兼容，常量放 `deploy/release/node.ts`。
  6. 写 `build.json`，冒烟：用包里的 Node 跑 `server/cli/smoke.mjs`（临时库、跑全部迁移、起 Server 监听 0 号端口、带 `web/`、请求 `/healthz` 和 `/cli/download/darwin-arm64`、关闭）；运行 `bin/vibench --version`、`bin/vibench-dispatcher --version`；再 `tar -czf`，记 SHA-256，写 `release.json`。
- 不依赖 `pnpm live` 或任何 worktree；构建机要求 Apple Silicon、mise 已装好 Bun 和 Node（作者的开发机本来就是）。

**`apps/server`**

- `db/client.ts`：`MIGRATIONS_DIR` 先看环境变量 `VIBENCH_RESOURCE_DIR`（启动器设为 `current/server`），没有再用现在的 `import.meta.dirname` 算法。`OpenOptions` 加 `backup?: boolean`（默认真）：为假时迁移前不再 `VACUUM INTO` 一份 `.bak-…`。`main.ts` 在环境变量 `VIBENCH_MIGRATION_BACKUP=off` 时传假。它只由升级事务用（见 `upgrade` 第 6 步）：升级刚做过一份核对过的快照，Server 再复制一份整库就是重复。dev、live 的旧形态和别的启动方式都不设它，行为不变。
- `config.ts`：加 `VIBENCH_VERSION`（`x.y.z`，可选）、`VIBENCH_AGENT_KEY`、`VIBENCH_DEVICE_BIND`、`VIBENCH_DEVICE_PORT`；`VIBENCH_DISPATCHER_SECRET` 改可选；两者都没有就启动失败；`Config.dispatcherSecret` 拆成 `agentKey`（用于 `agent-access.ts`、`http/agent.ts`）和可选的 `dispatcherSecret`（只给网关）。
- `http/dispatcher-download.ts`、`http/cli-download.ts`：版本优先取 `config.version`；去掉对 `dispatcher/package.json` 的静态 import（改成运行时按需读，找不到时报错的方式和 `cliVersion()` 一样）；响应头不变。
- `gateway/gateway.ts`：`secret` 可选，没有时 `authenticate()` 只走设备令牌。
- `domain/pairing.ts`：`createCode(name, options)` 支持 `adoptDeviceId` 和不要 `publicUrl` 的模式（返回 `{id, code, expiresAt}`，不拼安装命令）；`redeem()` 增加「来自回环」参数，回环时返回 `http://127.0.0.1:<主端口>`，并处理领养。「来自回环」复用 `gateway.ts` 里 `fromThisMachine()` 的判断（提到一个共用的小模块里导出）。
- `relay/rpc.ts`、`auth/owner-commands.ts`、`cli/owner.ts`：owner socket 增加 `pair_code`（参数 `name`、`adoptDeviceId`）和 `status`（版本、构建号、已应用的迁移条数、设备在线情况、设备检查结果、监听器状态）。`pair_code` 在没有运行中的 Server 时不提供离线回退（需要 Server 在线才有意义）。
- `runtime.ts`：`config.deviceBind` 设了就多开一个 `http` 服务器，处理器是新文件 `http/device-entry.ts` 的 `createDeviceEntry()`（和 `web-entry.ts` 反过来的白名单：`^/(dispatcher|agent/v1|cli/download|healthz)(/|$)`，其余 404），并挂同样的 `upgrade` 处理（`DISPATCHER_WS_PATH`）；`close()` 一并关闭。
- `src/cli/db-tools.ts`（新）：子命令 `snapshot <库> <目标目录>`（`VACUUM INTO` 加前后 `integrity_check`，打印 JSON：路径、`__drizzle_migrations` 条数）、`integrity <库>`、`migrations <库>`（已应用的条数）、`migrate-check <库>`（对一份库调 `openDatabase()` 跑迁移，用完删除它产生的 `.bak`，失败时退出码非零并写明表和原因）。`src/cli/smoke.ts`（新）：见构建的冒烟。

**`apps/dispatcher`**

- `pair.ts`：新增 `--replace`：已有配置文件时只替换 `server_url`、`token`、`dispatcher_id`、`dispatcher_name`，其余键（`state_dir`、`worktree_root`、`claude_proxy`、`claude_path` 等）原样保留；不带 `--replace` 的行为不变。
- `version`：新的 `src/version.ts` 提供 `resolveVersion(execPath, fallback)`（T3），`dispatcher.ts` 的 `VERSION` 和 `pair.ts` 的上报版本都改用它。
- `download.ts`、`self-update.ts`：`downloadBinary()` 同时返回响应头 `X-Vibench-Version`；`replaceBinary()` 在换好二进制之后写 `<可执行文件>.version`。
- `service.ts`：不变（子设备）。主设备的 plist 由 `vibench` 生成，不走它。

**`apps/cli`**（Bun）

- `src/version.ts`：`VERSION` 改为 `resolveVersion(process.execPath, pkg.version)`（T3）；`--version` 照常输出。
- `src/update.ts`：`download()` 同时取 `X-Vibench-Cli-Version`；把它写成 `<临时文件>.version` 之后再运行 `<临时文件> --version` 比较；`renameSync` 换好二进制后再把 sidecar 换到 `<可执行文件>.version`（先二进制后 sidecar，中途崩溃的结果是 sidecar 偏旧，下次多下载一次，不会偏新）。按 T2 把 `isNewer()` 换成 `differs()`：服务端报的版本和自己的不同就下载；下载下来的二进制自报的版本必须等于服务端报的版本，否则不替换（防止 Server 报的和它实际给的不一致）。重试记录（`.vibench-update.json`）的退避照旧。`scripts/install.ts` 只给开发用的 `install-local`，仍是只升不降，改成按 semver 比较。
- `src/main.ts`：在解析参数之前判断命令是不是管理子命令（名单在 `src/admin/commands.ts`）；是就先 `refuseInSession(env)`：只要 `VIBENCH_SESSION`、`VIBENCH_SESSION_AUTH`、`VIBENCH_URL` 任何一个存在，就向标准错误写「这是管理命令，不能在 Vibench 的会话里运行：它会停止或改动正在为你工作的服务」，退出码 1，**不读配置、不发请求**；`--help`、`--version` 和 Agent 的读命令/`report` 不受影响。这是防误操作，不是权限边界（`env -u` 能绕过，同 KI-71 的边界）。
- `src/admin/`（新）：
  - `home.ts`：根目录解析（`vibenchHome()`；若可执行文件在 `<home>/bin/vibench`，则以它为准），要求 `<home>/current` 存在，否则报「这不是安装版的目录」。
  - `config.ts`：`config.toml` 的 zod 模式、`Bun.TOML` 读、手写序列化（键固定顺序）、原子写、遮蔽；`serverEnv(config, release, build, home)` 生成 Server 的环境变量；`config import-live-env`。
  - `package.ts`：解 tar 到 `versions/.incoming-<pid>`、核对 `release.json` 的 tar 校验和、`build.json` 每个文件的 SHA-256、`platform`、`testOnly`；`--from` 接受 tar 路径（旁边的 `<tar去掉扩展名>.release.json`）或一个目录（里面有 tar 和 release.json）。
  - `launchd.ts`：plist 生成（`xml()` 转义沿用 `live.ts` 的写法）和 `launchctl` 封装（`bootstrap`/`bootout`/`print`/`kickstart`/`enable`/`disable`；环境变量 `VIBENCH_LAUNCHCTL` 可换成假命令，供测试）。
  - `launcher.ts`：`service-run`，见下。
  - `upgrade.ts`：升级、回滚、恢复，见下。
  - `setup.ts`、`status.ts`、`unattended.ts`（`live.ts` 的 `unattendedStatus()`、`powerValue()` 搬过来）、`node-admin.ts`（用 `current/node/bin/node` 启动 `server/cli/*.mjs`，环境变量由 `serverEnv()` 给）、`ops.ts`（运维子命令）、`portless.ts`。
- 子命令（`vibench help --all` 才列出运维那几个）：`setup`、`status [--json]`、`upgrade [--from <包>] [--yes]`、`rollback [--yes]`、`pair-link`、`user <名字>`、`relay join|status|on|off|leave|pair-link`、`logs [server|dispatcher] [-f] [-n N]`、`service start|stop|restart|status|enable|disable [server|dispatcher] [--yes]`、`config get|set|list|import-live-env`、`uninstall [--purge-data --yes]`、`dir`；运维：`import-issues`、`stop-session`、`remove-acceptance`、`import-dev`、`sync-dev`（从 `pnpm live` 原样搬来，参数不变；`import-dev`/`sync-dev` 的 `--from` 必填，不再猜开发库的位置）；`passkey-link` 这个旧名不搬。会停 Dispatcher 的（`upgrade`、`rollback`、`service stop|restart dispatcher`、`uninstall`）都要 `--yes` 或交互确认，说明「会结束所有正在进行的会话，之后自动恢复」。
- **`service-run <server|dispatcher>`（值守）**：
  1. 取锁式的重启延迟：沿用 `live-restart-delay.sh` 的算法（读 `run/restart/<名>`，距上次启动不足 60 秒则连续计数加一，延迟 `5·2^(n-1)` 封顶 300 秒，写回），移植成 TypeScript，时钟和睡眠可注入。
  2. 条件：`server`——先 `portless alias`（有 `portless` 且配置了才做，超时 3 秒，失败只记日志）；`dispatcher`——`GET http://127.0.0.1:<server.port>/healthz` 通过才继续（等价于 `depends_on: process_healthy`，最多 `service.health_seconds`，超时也继续，Dispatcher 自己会重连），`dispatcher.toml` 里配了 `claude_proxy`（且不是 `none`）才等代理端口最多 `service.proxy_wait_seconds`，超时记警告继续（等价于 `waitForProxy()`，没配代理不等）。结果写 `run/boot.json`。
  3. 环境**用白名单重建**，不是黑名单：Server 只有 `HOME`、`USER`、`LOGNAME`、`PATH`、`TMPDIR`、`LANG`/`LC_*` 加 `serverEnv()`；Dispatcher 是 `HOME`、`USER`、`LOGNAME`、`SHELL`、`PATH`、`TMPDIR`、`LANG`/`LC_*`、`SSH_AUTH_SOCK` 加 `config.toml` 的 `agent_env`。没有任何 `VIBENCH_*`、`CLAUDE*`、`NODE_*`、`npm_*`、`PC_*`（KI-30 对应的泄漏在这里按构造消除：launchd 启动的任务本来就不继承调用者的 shell 环境）。
  4. 子进程：Server 是 `current/node/bin/node current/server/main.mjs`（工作目录 `<home>`）；Dispatcher 是 `<home>/bin/vibench-dispatcher --config <home>/dispatcher.toml`。标准输出和错误逐行加时间戳写 `logs/<名>.log`，超过 10 MB 轮转，保留 3 份；信号（`SIGTERM`、`SIGINT`）只转给子进程（等价于 `parent_only`），子进程退出码原样作为自己的退出码。
- **launchd 任务**（`launchd.ts` 生成）：
  - Server：label `com.vibench.server`；`ProgramArguments = [<home>/bin/vibench, service-run, server]`；`WorkingDirectory = <home>`；`EnvironmentVariables = {HOME, PATH, VIBENCH_HOME（仅非默认时）}`，PATH 是 `setup` 时终端 PATH 的快照；`RunAtLoad`；`KeepAlive` 无条件为真；`ThrottleInterval 10`；`ExitTimeOut 30`；`LimitLoadToSessionType = Aqua`（要登录钥匙串）；`AbandonProcessGroup = false`（实测：主进程退出后 launchd 只给同组的残留进程发 SIGTERM、不发 SIGKILL，到 ExitTimeOut 才 SIGKILL 主进程，不理 SIGTERM 的子进程会成孤儿；所以值守进程在 ExitTimeOut 前 3 秒自己 SIGKILL 子进程，见 `私有归档·2026-11-13-ri-p3-admin1.md`）；`StandardOutPath`/`StandardErrorPath = logs/launchd-server.log`（只有值守进程自己的早期输出）。
  - Dispatcher：label 沿用 `com.vibench.dispatcher`（Orbit 和文档都用这个名），参数 `service-run dispatcher`，`ExitTimeOut 15`（Dispatcher 退出前最多等 5 秒让 Server 确认事件，`Timing.shutdownAckMs`），其余同上。
  - 「停止」是 `launchctl bootout`（不会被拉起，下次登录 `RunAtLoad` 仍会启动，等价于现在的「手动停过 live，下次登录仍会启动」）；`service disable` 是 `launchctl disable` 加删除 plist；`service enable` 写 plist 并 `launchctl enable`、`bootstrap`。
  - 停 Dispatcher 要先于 Server（Dispatcher 退出前要等 Server 确认最后的事件）；起 Server 先于 Dispatcher。
  - KI-33 的对应：launchd 的 `bootout`/`kickstart -k` 只给任务的主进程（值守进程）发 `SIGTERM`，值守进程转给 Dispatcher，claude 由 Dispatcher 自己结束（claude 在 Dispatcher 自己建的进程组里，`kb/docs/claude-safety.md`），和 `parent_only: true` 一样。已用探针实测成立（2026-11-13，ri-p3-admin1）；用真实 claude 对照 KI-33 留给 E1。E1 在 Orbit 上用的是 Codex 会话（Orbit 没登录 Claude）：6 次都是 `shutting down` → `exitCode 0`（`tmp/2026-11-13-release-install/ri-p3-accept2.md` 第 5 项）；真实 claude 在 launchd 下的对照还没做。
- **`vibench setup`**（交互，可重复，每步先检查是否已完成；`--yes`/各步参数也可非交互，供测试）：
  1. 前置：根目录和 `current` 存在（安装脚本已建）；生成 `config.toml`（缺的键补默认、`secrets.agent_key` 生成）；检查端口没被占用；有 `portless` 就问是否登记。内部要先把 Server 的 LaunchAgent 装好并启动（它是后面各步的前提），用户看到的顺序仍是 PRD 的六步。
  2. 账号：Server 在线时经 owner socket 设用户（`user` 同一条路径），已有账号就跳过；密码在终端里读，不进 argv。
  3. 中转：粘贴邀请码 → `relay join --invite-stdin`（邀请码经 stdin 交给 Node 脚本）；或填自建的中转地址和托管站地址，写进 `server.web_origin` 和 `relay` 的 URL；或跳过。
  4. 本机 Dispatcher：owner socket `pair_code` → `bin/vibench-dispatcher pair --server http://127.0.0.1:<端口> --code <码>`，再装并启动 Dispatcher 的 LaunchAgent（PATH 快照取当前终端）；等 owner socket `status` 报它在线（最多 `service.health_seconds`）。
  5. 检查 `claude`、`codex`：在 PATH 里（和 `apps/dispatcher/src/commands/checks.ts` 同一套办法）、能运行 `--version`；登录状态用 `claude auth status`、`codex login status`（命令是否存在、退出码含义要先验证，不确定时只提示「第一次启动 Issue 时确认」并指向设备页的检查清单）；给出办法，不自动安装。
  6. `pair-link`：打印托管配对链接和终端二维码（没加入中转时说明如何本机登录）。
- **`vibench status`**：安装版本（`release.json`）、构建号、通道、两个任务的 `launchctl print` 状态和最近一次自动重启、中转（`relay status`，1.5 秒限时，同现在）、设备（owner socket `status`）、子设备入口是否监听、最近一份快照、`unattended` 里的条件和修复提示（`live.ts` 的逻辑原样搬过来，plist 检查改为对照新生成的内容）、上次升级是否被中断。`--json` 给机器读，`deploy_all.sh` 用它取 `build`。
- **`upgrade`** 事务（`run/upgrade.json` 记录阶段，`run/vibench.lock` 互斥；任何阶段崩溃后，下一次任何管理命令先提示恢复，`vibench upgrade --recover` 或 `rollback` 按阶段收拾）：
  1. **预检**（服务不停）：`package.ts` 解到 `versions/.incoming-*` 并核对校验和；`release.json` 的 `version` 与当前相同则拒绝（`--force` 除外）；新包用自带的 `node` 运行 `bin/vibench --version` 和 `server/cli/db-tools.mjs migrate-check`——对象是用**当前** Node 脚本做的一份在线快照的拷贝，验证新迁移在真实数据上能跑通，失败则什么都没动就退出；这份拷贝放在 `run/` 下，检查完不论成败都删掉。**降级保护**：新包 `build.json.migrations` 少于库里已应用的迁移条数（迁移只追加，条数少就是表结构更旧）时拒绝，说明「这个版本比现在的库旧，装上会让旧 Server 跑在新表结构上」；`--force` 不能越过这一条。要回到旧版本只能走 `rollback`（它会恢复升级前的快照）。换通道后取到更旧的版本（P5 的 `vibench channel`）也由这一条挡住。
  2. 说明并确认（会中断会话）。
  3. 阶段 `stopping`：停 Dispatcher（`bootout`，等进程退出，最多 20 秒），再停 Server。
  4. 阶段 `snapshotting`：用当前版本的 `db-tools snapshot` 写 `backups/<UTC>-<旧版本>/`，同时拷 `config.toml`、`dispatcher.toml`，`backup.json` 记旧版本、旧构建、迁移条数、新版本。
  5. 阶段 `switching`：`.incoming` 改名为 `versions/<新版本>`；`previous` 指向旧版本、`current` 指向新版本（建临时符号链接再 `rename`）；把 `versions/<新>/bin/*` 连同 `.version` 原子复制到 `bin/`；plist 与新生成的内容不同就重写。
  6. 阶段 `starting`：`bootstrap` Server，等 `http://127.0.0.1:<web_port>/api/auth/me` 返回 401 且 `/healthz` 通过（迁移就在这时由新 Server 执行，`service.health_seconds` 内，库大时可调）。`run/upgrade.json` 的阶段是 `starting` 且记着本次快照时，值守进程给 Server 加 `VIBENCH_MIGRATION_BACKUP=off`，所以一次升级只留一份整库（第 4 步的快照）；别的时候启动 Server 不加，Server 照旧自己备份；再起 Dispatcher，等 owner socket `status` 报主设备在线。
  7. 成功：`run/state.json` 追加记录；按 `service.keep_versions`（默认 3）清理 `versions/` 里最老的（永远保留 `current` 和 `previous`）；清掉 `.incoming`。按 `service.keep_snapshots`（默认 5）清理 `backups/` 里最老的升级快照：只动本命令自己建的目录（里面有 `backup.json` 且名字是 `<UTC>-<版本>`），永远保留 `run/state.json` 里 `rollback` 还要用的那一份；符号链接（被归档工具挪走的）、`identity-*`、`pre-*`、`before-rollback` 和认不出来的东西一律不动。`data/failed-<时间>/` 不自动删，`vibench status` 列出它们和 `backups/` 各占多少。
  8. **失败**（阶段 3–6 任何一步出错）：停掉已经起来的；若库的迁移条数大于快照的（或迁移失败）→ 把 `data/vibench.sqlite*` 挪到 `data/failed-<时间>/`，从快照复制回来（0600）；`current`/`previous` 和 `bin/` 切回旧版本；重启旧版本并做同样的健康检查；打印原因、失败日志的位置、保留下来的失败库的位置。旧版本也起不来时停在原地，不循环，告诉用户 `vibench status` 和日志在哪。
- **`rollback`**：目标是 `previous`；流程同升级的 3–8，区别：先给当前状态做一份 `before-rollback` 快照；当前库的迁移条数大于 `previous` 的 `build.json.migrations` 时，要恢复的是 `run/state.json` 里记录的、升级到当前版本时的快照，并明确打印「快照是 <时间>，之后写入的数据（Issue、会话、配置变更）会丢，丢失的库留在 <路径>」，要求确认；表结构没变时不动库，不丢数据。`previous` 不存在或目录已被清理则报错。
- **`uninstall`**：停并删除两个任务、`bin/`、`versions/`、`current`、`previous`、`config.toml`；默认保留 `data/`、`relay/`、`backups/`、`dispatcher/`、`worktrees/`、`attachments/`、`ssh/`、`dispatcher.toml`（身份和数据），打印保留了什么；`--purge-data --yes` 才删整个根目录，并提醒「主机身份会丢，设备要重新配对」。

**`install.sh`（新，放在 `deploy/release/install.sh`，与包一起发布；P5 接公开地址）**：POSIX sh；检查 macOS、arm64；`--package <tar 或网址> [--release <release.json 或网址>]`，没有本地的包时报「默认地址在 P5 接上」；下载用 `curl -fsSL`，核对 `release.json` 里的 SHA-256；解到 `~/.vibench/versions/<版本>`；对解出的文件 `xattr -dr com.apple.quarantine`（浏览器下载的包会带隔离标记）；写 `.version`；复制 `bin/*`；建 `current`；往 `~/.zprofile`（以及已有的 `~/.bash_profile`）追加一行 `export PATH="$HOME/.vibench/bin:$PATH"`（只在没有时追加，打印改了什么）；提示运行 `vibench setup`。不需要 sudo。重复运行等价于「装这个版本」，已有 `config.toml` 和数据一律不动。

**`http/dispatcher-install.ts`**（子设备的安装脚本）：除 P1 已做的根目录变量外，下载 Dispatcher 和 CLI 之后各写一个 `.version`（取自响应头 `X-Vibench-Version`、`X-Vibench-Cli-Version`）。其余流程不变。

**文档**（同一个提交里改）：`apps/cli/AGENTS.md`（管理命令、版本来自 sidecar、`src/admin/`、会话内拒绝）、`apps/dispatcher/AGENTS.md`（`.version`、`pair --replace`）、`kb/docs/deployment.md` 加「安装版」一节（安装、`setup`、升级、回滚、服务、无人值守、入口；live 专属的旧内容到 P3b 再删）、`kb/docs/multi-device.md`（设备入口、`devices.*` 配置）、`kb/docs/server-api.md`（owner socket 命令、配对与领养、设备入口）、`kb/known-issues.md`（KI-71 补上 `config.toml`）。

### 实施步骤

先写测试再实现（`~/.claude/CLAUDE.md` 的 BDD 规则）。每一步结束都能单独验证。

**A. 包与版本**

- [x] A1 版本解析 `resolveVersion()` 在 `apps/cli/src/version.ts` 与 `apps/dispatcher/src/version.ts` 各写一份（两个 Bun 应用，逻辑只有几行，不值得为它新建共用包）。先写 bun 测试：有 sidecar 用 sidecar，没有用回退，sidecar 内容非法时用回退。验证：两个应用的 `bun test` 通过。
- [x] A2 `apps/cli/src/update.ts` 和 `src/main.ts` 的调用处：先写测试（假 Server 带 `X-Vibench-Cli-Version`，二进制没有内置新版本号；主机版本变小、变成预发布号时也替换；下载的二进制自报版本与主机报的不同时不替换），实现 sidecar 写入和 T2 的「跟主机同版本」；`binary.test.ts` 补「升级后 `--version` 读到 sidecar」。验证：`pnpm test test/update*.test.ts test/binary.test.ts`。
- [x] A3 `apps/dispatcher`：`pair --replace`、`download.ts`/`self-update.ts` 写 sidecar；先写测试。验证：dispatcher 的对应测试通过。
- [x] A4 `apps/server`：`MIGRATIONS_DIR`、`VIBENCH_VERSION`、cli/dispatcher 下载读 `config.version`、去掉 `package.json` 静态 import、`openDatabase` 的 `backup` 选项。先写测试（版本来自配置、没有配置时仍读 `package.json`；`backup: false` 时迁移照常执行但不留 `.bak-*`，默认仍然留）。验证：server 对应测试通过。
- [x] A5 `deploy/release/`：先写 `deploy/test/release.test.ts`（见测试），再实现 `build`/`verify`。验证：`pnpm release build --ref HEAD` 产出 tar 和 `release.json`，`verify` 通过；解包后的 Node 能跑 `server/cli/smoke.mjs`。

**B. Server 的配对、密钥和设备入口**

- [x] B1 `config.ts`/`gateway.ts`/`agent-access.ts`：`VIBENCH_AGENT_KEY`、共享密钥可选。先写测试：没共享密钥时共享令牌被拒、设备令牌可用、Agent 凭据用新密钥；dev 与 e2e（有 `VIBENCH_DISPATCHER_SECRET`）行为不变。
- [x] B2 迁移 `pairing_codes.adopt_device_id`（先读 `apps/server/AGENTS.md`「迁移」，在拷贝上生成）；`pairing.ts` 的领养和回环 `serverUrl`；owner socket `pair_code`/`status`。先写测试：领养后旧共享连接被拒、设备 id 不变；回环兑换返回回环地址；`publicUrl` 缺失时 `pair_code` 仍可用。
- [x] B3 `http/device-entry.ts` 和 `runtime.ts` 的第二个监听器。先写测试：白名单内的路径可用，`/api/*` 404，WebSocket 升级到 `DISPATCHER_WS_PATH` 可用，不配置时不监听。
- [x] B4 `src/cli/db-tools.ts`、`smoke.ts`。先写测试：`snapshot` 的快照可打开且条数对、`migrate-check` 对坏迁移失败、不留 `.bak`。
- [x] B5 因为 hello、协议和 HTTP 接口没变，不加 `API_VERSION` 和 `PROTOCOL_VERSION`；若实现中 `/dispatcher/pair` 的响应或 `/api/*` 变了，按根 `AGENTS.md` 加版本并追加指纹。验证：`pnpm api:contract` 无差异。

**C. `vibench` 管理命令**

- [x] C1 `src/admin/home.ts`、`config.ts`：先写测试（默认值、校验、原子写、权限 0600、遮蔽、`import-live-env` 的逐项去向，用假的 `live.env` 内容）。
- [x] C2 `launchd.ts`、`launcher.ts`：先写测试（plist 内容、XML 转义、假 `launchctl`；重启延迟 5·2^(n-1) 封顶 300 秒且稳定一分钟后归零，注入时钟；环境白名单：宿主里有 `VIBENCH_*`/`CLAUDE*` 时子进程看不到；等待条件超时继续；日志轮转；信号只转给子进程）。
- [x] C3 `package.ts`、`upgrade.ts`：先写测试，用假包（`node/bin/node` 指向测试进程的 Node，`server/main.mjs` 是个带 `/healthz` 的小服务，`bin/*` 是 shell 脚本）。覆盖：成功升级；起不来的包自动回到旧版本；迁移失败恢复旧库；表结构没变时回滚不动库；表结构变了时回滚恢复快照并打印损失说明；`testOnly` 包被拒；校验和不对被拒；中途崩溃后的恢复；预检失败时什么都没动，预检用的库拷贝已删；迁移条数比库里少的包被拒，带 `--force` 也被拒；带迁移的升级之后 `data/` 里没有新的 `.bak-*`（Server 收到了 `VIBENCH_MIGRATION_BACKUP=off`），平时启动 Server 不带这个变量；`keep_versions` 的清理不删 `current`/`previous`；`keep_snapshots` 的清理只删自己建的最老的快照，不删回滚要用的那份、符号链接和 `identity-*`。
- [x] C4 `setup.ts`、`status.ts`、`unattended.ts`、`ops.ts`、`uninstall`：先写测试（`setup` 重复运行跳过已做的步骤；`status` 的修复提示；`uninstall` 默认不删数据）。
- [x] C5 会话内拒绝：先写测试（三个变量任一存在，所有管理子命令退出 1 且不读文件不发请求；读命令和 `--help` 不受影响）；`binary.test.ts` 用编译出的二进制再验一次。
- [x] C6 编译 CLI（`pnpm --filter @vibench/cli build`），用编译出的二进制跑一遍 C3 的成功路径（单元测试通过不等于二进制可用）。

**D. 子设备**

- [x] D1 `vibench config set devices.bind/devices.port/devices.public_url`（校验：`bind` 必须是具体 IP，`0.0.0.0` 需要 `--allow-any`；非 Tailscale 网段打印明文传输的警告并要求确认）；`dispatcher-install.ts` 写 sidecar。先写测试。验证：见「测试与验证」里的子设备条目。

**E. 联调与验收**

- [x] E1 在新 macOS 账号上走完整验收（见「测试与验证」，先向用户确认）。2026-11-14 改在 Orbit 上做（决定 P9），**部分通过**：安装、配对、升级、坏包退回、迁移、降级保护、rollback、会话内拒绝、三处受保护目录和授权跨版本保留通过；注销重登、推送、手机端细节、KI-33 的 3+3 次延后，两个缺陷由 `ri-p3-fix` 修。同日用户在场补测（`ri-p3-accept2`），先升到 master 的包 0.18.0-local（授权跨 0.17→0.18 仍在），延后的几项**全部通过**：注销重登后两个服务自己起来；推送在 Orbit 的 Safari 收到；手机看到项目、建 Issue 并启动；Codex 会话各 3 次 `kickstart -k`、`bootout` 都是 `exitCode 0`。真实重启（要自动登录）和子设备留给 P3b。
- [x] E2 文档更新（上文列表），与代码同一个提交。
- [x] E3 收尾：根目录 `pnpm test --changed`、`pnpm typecheck`、`pnpm test:deploy`；勾选总 plan 的 P3a。2026-11-14 在 065d276e 上由 `ri-p3-fix` 跑过（test:deploy 75/75），见 `私有归档·2026-11-14-ri-p3-fix.md`。

### 测试与验证

**自动测试**（先写，再实现）：

- `deploy/test/release.test.ts`（node:test，加进 `scripts/test-run.ts` 的 `deploy` 组，根目录配置单独提交）：
  - 对一个只有几个文件的临时 git 仓库构建（Node 下载、`pnpm install`、编译替换成可注入的假步骤）：`build.json` 的每个文件校验和正确；`contentId` 只取决于内容；换 `--version`/`--channel` 后 tar 的字节不变，只有 `release.json` 变（对应 P5 的「原样提升」）；`--test-break` 的包带 `testOnly`；本地默认版本符合 `0.16.0-local.<时间戳>`，按 semver 小于 `1.0.0-nightly.*`；`git archive` 的构建不包含工作区里未提交的文件。
  - 真实构建只在 E1 里跑，不在日常测试里。
- `apps/cli/test/admin/*.test.ts`（Bun）：C1–C5 列出的全部场景，用假 `launchctl`（`VIBENCH_LAUNCHCTL`）、假包、临时根目录。
- Server 与 Dispatcher 的单元测试：A、B 各步列出的场景。
- 收尾按根 `AGENTS.md`：`pnpm test --changed` 和 `pnpm typecheck`；改了 `deploy/` 另跑 `pnpm test:deploy`；改了 `packages/connection` 以外的接口不触发 `test:hosted`。

**逐条对应 PRD 验收标准**：

| PRD 验收标准 | 怎么验 |
|---|---|
| 全新 macOS 账号上，包安装、`vibench setup`、手机配对、启动 Issue、收到推送 | E1 的新账号走查（下面）；自动部分：C4 的 `setup` 测试、A5 的真实构建、`install.sh` 在临时 `HOME` 下的测试 |
| 重启 Mac 并自动登录后服务自己起来 | 单元：C2 的 plist（`RunAtLoad`、`KeepAlive`、`Aqua`）；实机：新账号用注销再登录代替（不重启，不影响 live），作者的 live 在 P3b 真实重启一次 |
| `vibench upgrade` 成功；起不来的包自动退回，数据不丢 | C3 的假包测试；E1 里真实的 B 包和 `--test-break server-start` 的坏包，检查退回之后的库与升级前逐表行数一致 |
| `vibench rollback` 回到上一版；改过表结构时库也恢复 | C3 的两个分支；E1 里用一个临时分支上带了无害迁移的包（`ALTER TABLE … ADD COLUMN`，不合并）验证恢复和提示文字 |
| 在会话里运行 `vibench upgrade` 被拒绝 | C5；E1 里在一个真实会话里让 Agent 运行一次，看到拒绝信息，服务没被动 |
| 主机的 Dispatcher 经配对接上，不再用共享密钥 | B1、B2；E1 里检查新账号的 Server 没有设 `VIBENCH_DISPATCHER_SECRET`、`dispatcher.toml` 的 `token` 是配对得到的；live 上领养后 `allowDevice` 拒绝共享连接（B2 测试） |
| 子设备用设备页给出的命令接入主机，跑通一个子设备会话 | B3、D1 的自动测试；实机：新账号的主机配 `devices.bind`，另一台 Mac（Orbit 或第二个新账号）用命令接入并跑一个会话 |

**新账号走查（E1）要向用户确认的事**，确认之前不动手：

1. 是否同意建一个标准用户（例如 `vibenchtest`），由用户在系统设置里建并告诉我；要用快速用户切换让这个账号登录过图形界面，LaunchAgent 才有 `gui/<uid>` 域；我只经 `ssh vibenchtest@localhost` 或用户在那个账号里操作。
2. 同一台 Mac 上端口共享：live 占着 4630、4638、4639，测试账号的 `server.port`、`web_port`、`devices.port` 改成 4650、4658、4651，`portless.name` 改成 `vibench-test`，也不要碰 443 的 Portless 代理。要验「没装 Portless」时，该账号的 PATH 里不放 `portless`。
3. 中转需要一个邀请码（作者在 VPS 上手工生成，一次性），中转的主机名单里会多出一台测试主机。不想占用时先只验本机入口，再用自建中转的方式另验。我不碰 VPS。
   - **配对要用一个没配过 live 的浏览器或设备。** 托管页一个浏览器只有一个配对槽（`apps/web/src/lib/tunnel/store.ts`），用已经配着 live 的浏览器或主屏幕 App 去配测试主机，会顶掉 live 的配对，之后 live 要重新配对。iPhone 上主屏幕 App 和 Safari 的存储是分开的：live 用主屏幕 App 的话，测试主机在 Safari 标签页里配；或者换一台设备。
   - **A 包要从 app.vibench.dev 当前那个构建的提交打**（`pnpm hosted status` 看 `current` 的 SHA，`pnpm release build --ref <SHA>`），否则 `API_VERSION` 和托管页对不上，配对时直接进版本闸门。那个提交里还没有本期的代码时，先发布一次托管 Web（`deploy_all.sh`，先问用户）再打包。B 包用更新的提交，接口版本变了的话，升级之后只在本机入口上验，不再经托管页。
   - 走查结束后在测试账号里 `vibench relay leave`，并请用户在 VPS 上把这台主机从中转的名单里移除。
4. 测试账号里要装并登录 Claude Code（以及 Codex），要用户的订阅；这台机器上的 Claude 需要走 Clash，该账号的 `dispatcher.toml` 要写 `claude_proxy = "http://127.0.0.1:7897"`（这是测试用的显式配置，不是默认值）。
5. 不重启 Mac（会杀掉 live 的会话）；开机自启用注销/登录验证，真实重启留到 P3b。
6. 用完删除这个账号，清理 `mac-dev-cleanup` 的浏览器等资源。

走查的顺序：构建 A 包和 B 包（B 的版本更大）→ 账号里 `install.sh --package A` → 新开终端 `vibench setup` → 手机配对 → 启动 Issue 收到推送 → 受保护目录里的两个会话（TCC）→ `vibench upgrade --from B` → 再跑一次那两个会话 → 坏包 → 带迁移的包（之后 `data/` 里没有新的 `.bak-*`）→ `upgrade --from B` 被降级保护拒绝 → `rollback` → 会话内拒绝 → 注销再登录 → 子设备接入 → `relay leave`。

### 风险与待定

- **需用户确认：包清单拆成 `build.json`（在 tar 里）和 `release.json`（在 tar 外）。** 这是对 D7「包清单」的细化：不这样，D8 的「只改版本和通道」会改变 tar 的校验和，P5 的验收「提升前后包的校验和一致」做不到。副作用是发布时每个包要带一份 `release.json`，安装和 `upgrade --from` 要同时给两个文件。如果用户认为校验和指的是 `contentId`，可以合回单一清单。
- **需用户确认：版本号用 semver，子设备的命令行跟主机同版本**（T2）。和 P5 一起定的。代价：Orbit 上旧的命令行在 P3b 重新配对、重跑安装命令之前不会自动升级（它只认纯数字）；在那之前它连的是 dev，dev 报的仍是 `package.json` 里的纯数字，所以实际没有影响。
- **需用户决定：新账号验收会占用 4650 等端口、要一个邀请码、要登录 Claude**，见上。
- **要先验证的点（实现时第一时间做，结果写进文档）**：
  - **已验证**（2026-11-13 ri-p3-admin1 探针：只给主进程发，claude 所在的进程组不碰；用真实 claude 的 3 次对照留给 E1）launchd 对任务的 `bootout`/`kickstart -k` 是否只给主进程发 `SIGTERM`，且 claude（Dispatcher 自己建进程组）不被连带杀死——对照 KI-33，用编译出的二进制加真实 claude，各 3 次，期望 `shutdown` 而不是 `failed 143`。
  - **已验证**（ri-p3-admin1：不会误杀，只对任务自己的进程组发 SIGTERM；卡住的子进程由值守进程在 ExitTimeOut 前 3 秒 SIGKILL）值守进程转发信号后，Dispatcher 在 `ExitTimeOut` 内退出；`AbandonProcessGroup = false` 不会误杀 Dispatcher 外的东西。
  - **已验证**（ri-p3-admin1：不用加变量，`env -i` 下 claude、codex 都能用，launchd 下钥匙串已解锁；作者账号卡在 TCC 上是另一回事，见下一条）白名单环境下 claude 和 codex 都能用（登录钥匙串、`SSH_AUTH_SOCK`、代理）；少了变量就补进白名单，不退回黑名单。
  - **已验证**（2026-11-14 Orbit 验收，Developer ID 签名：授权记在责任进程 `bin/vibench`（`dev.vibench.cli`）名下，升级到 B 包后文稿、桌面、iCloud 云盘都没有新请求；第一次仍要人点，见 KI-123）**隐私权限（TCC）**：由 launchd 启动时，权限归到任务自己的程序（这里是 `bin/vibench`）名下，和从终端启动不同（`kb/docs/deployment.md`「无人值守」）。在测试账号里放一个位于「文稿」的项目和一个位于「桌面」的项目（测试账号没登录 Apple ID，iCloud 云盘留到 P3b 在作者的账号上看），各跑一个会话，记下：有没有弹授权、弹窗里写的是哪个程序、授权后能不能用。然后 `vibench upgrade` 到 B 包，同样的会话再跑一次，看授权还在不在。**原推测**（已按决定 P8 改为 Developer ID 签名）：两个 Bun 二进制只有 ad-hoc 签名（构建脚本里没有 `codesign`），系统很可能按二进制的哈希记授权，升级换了 `bin/vibench` 之后授权失效、要重新点，无人值守的机器上没人点。结果写进 `kb/docs/deployment.md`。授权确实随升级失效时停下问用户，候选做法：用 Developer ID 给包里的二进制签名（授权按签名身份记，跨版本保留；要在构建机上有证书，和 D7「不做签名」冲突，要改总 plan）；或者让 launchd 任务指向一个不随升级变化的小启动器；或者文档里要求项目放在非保护目录、需要时给「完全磁盘访问」。
  - 子设备入口绑在局域网地址上时，launchd 启动的进程会不会被「本地网络」权限拦住（经 tailnet 的地址 Orbit 已经在用，没问题；局域网地址没试过，**推测**可能要授权）。
  - `claude auth status`、`codex login status` 是否存在、退出码含义（`setup` 第 5 步）。
  - Bun 编译的二进制在包里 `rename` 之后、被 launchd 启动时不弹 Gatekeeper；`xattr -dr com.apple.quarantine` 够不够。
  - **已验证**（ri-p3-admin1 探针）`process.execve` 不用；值守进程 spawn 子进程的方式在 Bun 1.4 编译后的二进制里可靠（含信号转发）。
  - esbuild 打出的 Server 在包里的 Node 上跑 `drizzle-orm/node-sqlite`、`web-push`、`@simplewebauthn/server`（冒烟覆盖，但 Web Push 和通行密钥只有实机能全验）。
  - `lsof`/端口：`server.port` 被占用时 `setup` 给出的提示。
- **升级由旧版本编排**（T8）：编排步骤本身有 bug 或要加新步骤时，旧版本做不到。约束：编排步骤向后兼容；确实要改时分两次发布（先发一个只带新 `vibench` 的包）。`build.json` 可以加 `requiresOrchestrator` 字段让旧编排器明确拒绝，本期先不做。
- **包的体积**：Node（约 100 MB）加两个 Bun 二进制（各约 60 MB）加 Web，解压后 250 MB 上下，压缩后大概一半。主机上 `bin/` 与 `versions/<版本>/bin/` 各有一份。每次 nightly 都要下载整个包；P5 可以考虑 Node 不变时复用，本期不做。
- **备份的体积**：作者的库约 420 MB。本期让一次升级只留一份整库（预检的拷贝用完就删，Server 的迁移前副本在升级时关掉），并只保留最近 `service.keep_snapshots` 份。预检的拷贝和升级快照同时存在时，升级中途要多占两份库的空间，预检时先看磁盘剩余，不够就退出。库本身为什么这么大（附件和会话事件都在库里）不在本期。
- **降级保护按迁移条数判断**，前提是迁移只追加、不改已发布的迁移。P5 的稳定版和 nightly 来自同一条 master，这个前提成立；以后要是给稳定版单独打补丁分支，要改成比迁移的名字。
- **日志轮转只在值守进程里**；子设备上的 Dispatcher 日志（`service.ts`）仍然不轮转，是现状，不在本期。
- **LaunchAgent 要有图形登录会话**：没有自动登录时重启后服务要等人登录才起来，`vibench status` 的修复提示继续给出，和现在一样。
- **KI-71 不变**：Agent 和 Server 同一个用户，`config.toml`、库、令牌读得到。本期没有加钥匙串。
- **KI-30**：known-issues 里已无条目，本期按构造消除了「继承调用者环境」的问题，更新文档时核对后在 session 记录里写明。
- **根目录配置改动**（`package.json` 的脚本、`scripts/test-run.ts` 的 deploy 组）和 `packages/protocol`、`packages/http` 的改动要单独提交并写明原因；本期预计不改后两者。
