---
created: 2026-10-28
tags:
  - public-access
  - live
  - launchd
  - process-compose
---

# live 无人值守：重启、停电、进程退出后自己恢复

属于 [自部署公网访问](index.md)，共用的概念见总 plan。

## PRD

### 背景

用户人在外面，靠手机使用 Vibench，家里的 Mac mini 没人看着。现在 live 有三个缺口：

- **不随开机启动。** Mac 重启后，要有人在 Mac 上手动启动 live。
- **停电来电后 Mac 不会自己开机。**
- **进程正常退出后不会被拉起。** live 只在进程异常退出时才重启它，收到正常的停止信号退出后就一直停着。2026-10-28，live 的 HTTPS 入口就这样停了 3 个多小时，没人发现。

出了上面任何一种情况，公网入口会一起断掉。人在外面，没有办法补救。

### 目标

下面这些情况，都不需要有人碰这台 Mac，几分钟内 live 和公网入口就会恢复：

- Mac 断电后来电；
- 系统更新后重启；
- 某个进程退出。

用户自己用命令停掉的进程，保持停止。

### 功能与交互

**1. 开机自动启动**

- 一条命令打开或关闭开机自启。状态命令里能看到它现在是开着还是关着。
- 打开后，Mac 开机并自动登录用户后，live 自动启动；公网隧道配置过的话，也一起启动。
- 自动登录要用户自己在 macOS 的系统设置里打开。原因是 claude 的登录凭据存在钥匙串里，要用户登录后才能读到。用户已经接受这样做的代价：别人拿到这台 Mac 就能直接进桌面。文档里写明怎么打开，以及这个代价。
- 开机自启不管上次 live 是不是被手动停掉的：只要开着，开机就启动。不想让它启动，就关掉开机自启。
- 部署做到一半时 Mac 重启：开机后可能启动失败。状态命令里能看到失败，日志写明原因，重新部署一次即可。

**2. 停电来电后自动开机**

- 文档写明怎么打开这一项。它要输入管理员密码，由用户自己执行，agent 不替用户执行。
- 状态命令显示这一项是否已经打开。

**3. 进程退出后自动拉起**

- Server、Dispatcher、HTTPS 入口、隧道，不管因为什么退出，几秒后都会被重新拉起。
- 反复退出时，拉起的间隔逐渐拉长，不会无限地快速重启。
- 用户用命令停掉的进程，不会被拉起，再用命令启动后才恢复。

**4. 不进入睡眠**

- 状态命令检查系统会不会进入睡眠。会的话，显示一条提醒，并写明怎么关掉。
- 显示器可以照常关掉。

**5. 状态**

live 的状态命令多显示这几项：
- 开机自启是否开着；
- 停电来电自动开机是否开着；
- macOS 的自动登录是否开着（读得到的话）；
- 系统是否会睡眠；
- 每个进程最近一次被自动拉起的时间。

不满足无人值守条件的项，在状态里标出来。

### 不做的事

- Mac 整台离线时的告警。
- 部署失败后自动回退（维持现状）。
- macOS 系统更新的安排。
- 定时重启、看门狗：进程卡住但没有退出的情况，这次不处理。
- 替用户修改系统设置，包括自动登录、停电自动开机、睡眠。

### 验收标准

1. 打开开机自启和停电自动开机后，拔掉 Mac 的电源再插上，不碰键盘鼠标：几分钟内本机入口和公网入口都能打开，设备页显示本机在线。
2. 系统重启（不断电）后，结果同第 1 条。
3. 让 HTTPS 入口的进程正常退出：几秒后自动恢复，本机入口能打开。
4. 用命令停掉某个进程后，它不会被拉起；用命令启动后恢复。
5. 关闭开机自启后重启：live 不启动，状态显示开机自启是关着的。
6. 状态命令能显示开机自启、停电自动开机、自动登录、睡眠这几项，以及每个进程最近一次被自动拉起的时间；不满足的项被标出来。

## Tech Design

### 现状

**live 的控制脚本**

- 入口是 `deploy/live.sh`：先清掉 `NODE_OPTIONS`、`NODE_PATH`，再用 `mise exec -- node` 运行同一个 checkout 里的 `deploy/live.ts`。
- `deploy/live.ts` 只用 Node 自带的模块，全程同步执行（`spawnSync`）：
  - `cleanEnv()` 去掉宿主环境里的 `VIBENCH_*`、`PC_*`、`npm_*`、`pnpm_*` 和 Claude Code 的会话变量，并从 PATH 里去掉 `node_modules` 路径，结果作为 `baseEnv`。
  - `start()`：确认已经编译，调用 `configure()` 写好 `dispatcher.toml`，然后 `process-compose up -f process-compose.live.yaml -D --disable-dotenv`。接着 `waitHealthy()` 轮询，直到 `https://127.0.0.1:<https>/api/auth/me` 返回 401。最后，`cloudflared/` 里有凭据的话启动 `live-tunnel`。
  - `stop()`：先停 `live-dispatcher`，再 `down`。
  - `status()`：打印一段 JSON（checkout、home、live 和 master 的提交、是否在运行、最近一份备份、端口）。在运行时再打印 `process list -o wide`。
  - `main()` 的 `restart`、`stop`、`start` 分支把命令原样转给 process-compose。`tunnel` 分支也是原样转发，没有凭据也照样启动隧道。
- 机器重启后，live 只能靠人手动运行 `pnpm live up`（`kb/docs/deployment.md`「命令」）。仓库里没有任何 launchd 相关的代码。

**进程的重启策略**

- `process-compose.live.yaml` 里的四个进程，`availability` 都是 `restart: on_failure`、`max_restarts: 5`；`backoff_seconds` 是 3，隧道是 10。
- 正常退出（exit 0）不会被拉起。2026-10-28 15:15，Caddy 收到 SIGTERM 后以 0 退出，一直停着。
- 连续失败 5 次之后也永远不再拉起，这在无人值守时同样不行。

**process-compose v1.122.0 的实测**（2026-10-28，`tmp/2026-10-28-unattended-live/pc-always.yaml`，独立端口，没碰 live）

- `restart: always` 会拉起以 0 退出的进程，也会拉起被外部 SIGTERM 结束的进程。
- 用 `process stop` 停掉的进程停在 Completed，不会被拉起，之后用 `process start` 能恢复。
- 每次拉起，process-compose 自己的日志里都有一行 `Restarting <name> in N second(s)... Restarts: K`。`process list -o json` 里有 `restarts` 计数，但 `process_start_time` 一直是第一次启动的时间。
- 文档只给了固定的 `backoff_seconds`。没有逐渐拉长的退避；`max_restarts` 默认是 0，即不限次数。

**这台 Mac 的状态**（2026-10-28 只读查询）

- 自动登录：已经开着。`defaults read /Library/Preferences/com.apple.loginwindow autoLoginUser` 返回 `alice`。
- FileVault 关着。
- 电源：`pmset -g custom` 的 AC Power 一段里，`sleep 0`、`autorestart 0`、`displaysleep 20`。
- 钥匙串：里有 `Claude Code-credentials` 这一项。claude 的登录凭据确实在登录钥匙串里。
- 代理：
  - Clash Verge 自己是一个 LaunchAgent。
  - live 的 Dispatcher 走的代理是 `apps/dispatcher/src/agents/claude/proxy.ts` 的 `DEFAULT_CLAUDE_PROXY`，即 `http://127.0.0.1:7897`。原因是 live-dispatcher 的启动命令清掉了全部 `VIBENCH_*` 环境变量，`configure()` 也不写 `claude_proxy`，所以 `apps/dispatcher/src/config.ts` 里的覆盖项在 live 上不起作用。
- 工具的位置：
  - `mise` 在 `~/.local/bin/mise`（交互式 shell 里它是一个函数）；
  - `process-compose` 在 `/opt/homebrew/bin`；
  - `envops`、`claude` 在 `~/.local/bin`；
  - `frpc` 在 `/opt/homebrew/bin`。
- launchd 给 LaunchAgent 的默认 PATH 只有 `/usr/bin:/bin:/usr/sbin:/sbin`，上面这些一个都找不到。

**测试**

`deploy/test/live.test.ts` 在临时 Git 仓库里运行。假工具（`mise`、`pnpm`、`process-compose`、`curl`）放在 PATH 最前面，把每次调用记进 `TEST_CALLS`；process-compose 是否"在运行"用 `TEST_PC` 文件表示。

### 方案

一共三层：

1. **登录后启动**：一个 LaunchAgent 在用户登录后运行一次 `deploy/live.sh boot`。
2. **进程级的拉起**：process-compose 改用 `always`，不限次数。
3. **逐渐拉长的间隔**：每个进程的启动命令前加一段小脚本，按最近是否频繁重启来决定先等多久。

开机自启的开关只写或删 plist 文件，不加载、不卸载 launchd 任务，所以开关时不会碰到正在运行的 live。状态命令把无人值守需要的几项读出来，有问题的列进 `problems`。

关键决策：

- **LaunchAgent 只做一次性的启动，不让 launchd 守护 process-compose。**
  - `boot` 跑完 `start()` 就退出，留下后台运行的 process-compose（`up -D`），进程的拉起由 process-compose 负责。
  - 被否决：让 launchd 以 `KeepAlive` 前台运行 process-compose。这样 `deploy`、`down`、`up` 现有的"脚本自己起停 process-compose"的模型要整体重写：deploy 停掉 live 时，launchd 会立刻把它拉起来；`up -D` 会和 launchd 的实例冲突。
  - 代价：process-compose 自己崩溃时没人拉它（见风险）。
- **用 LaunchAgent，不用 LaunchDaemon。**
  - LaunchDaemon 在登录之前运行，那时登录钥匙串还锁着，claude 读不到凭据。
  - 用户已经接受自动登录，而且这台 Mac 已经开着自动登录。
  - plist 里写 `LimitLoadToSessionType: Aqua`，让任务运行在图形登录会话里，能用钥匙串。
- **`AbandonProcessGroup: true`。** launchd 默认在任务退出时结束它的整个进程组。`boot` 退出后，后台的 process-compose 和它下面的 claude 不能被连带结束。`up -D` 是否已经换了会话，没有核实，所以显式写上这一项，并在实施的第一步实测（见实施步骤）。
- **plist 由 `pnpm live autostart on` 生成**，放在 `~/Library/LaunchAgents/dev.vibench.live.plist`。
  - 运行的是 **live worktree 里**的 `deploy/live.sh boot`，用的是已部署那个提交的控制脚本，不是开发 checkout 的。
  - `WorkingDirectory` 是 live worktree，让 `mise` 读到它的 `mise.toml`。
- **PATH 在 `autostart on` 时从当前 shell 取。** 取的是 `baseEnv.PATH`，已经去掉了 `node_modules`。另外只写 `VIBENCH_LIVE_CHECKOUT`、`VIBENCH_LIVE_HOME` 和被覆盖过的端口变量。
  - 不写代理变量和密钥：Dispatcher 的代理由它自己决定，live.env 的内容由 `start()` 读取。
  - 被否决：用 `zsh -lc` 加载登录 shell。mise 的激活在 `.zshrc` 里，`-l` 读不到；而且 shell 配置里的任何输出和慢操作都会混进开机流程。
  - 代价：工具换了位置后要重新运行 `autostart on`。状态命令会用 plist 里的 PATH 检查工具是否都找得到。
- **`autostart off` 等于 `launchctl disable` 加删除 plist；`on` 等于写 plist 加 `launchctl enable`。** 两者都不调用 `bootstrap`、`bootout`、`kickstart`。原因：
  - `bootout` 一个曾经运行过的任务，可能连带向它留下的进程发信号，这一点没核实，会结束 claude 会话。
  - plist 放进 `~/Library/LaunchAgents` 后，下次登录自动加载，`RunAtLoad` 只在加载时运行一次。
  - `enable`、`disable` 写的是 launchd 的覆盖记录，不影响当前加载的任务。
- **`boot` 是 `up` 的开机版本**：
  - 先等 Claude 的代理端口能连上，最多 120 秒，超时后照样启动，并记下警告。
  - 然后执行和 `up` 相同的逻辑：已经在运行就什么都不做。
  - 结果写进 `run/boot.json`。
  - 为什么要等代理：Clash Verge 和 live 都在登录后由 launchd 启动，先后顺序不固定。Dispatcher 连上 Server 后，Server 会自动恢复正在工作的会话。这时代理还没起来的话，claude 会失败，而自动恢复失败正是 KI-85 那种无声停住的情况。
  - 代理地址写成 live.ts 里的一个常量，和 `DEFAULT_CLAUDE_PROXY` 相同，用一个测试读 `proxy.ts` 核对两者一致。live.ts 只用 Node 自带模块，不 import Dispatcher 的源码。
  - 等待用 `nc -z -G 2 <host> <port>`，和 `waitHealthy()` 用 `curl` 的同步写法一致。
  - 网络本身不用等：Server、Caddy、Dispatcher 都只连 127.0.0.1；隧道进程自己重连，失败退出了也会被 `always` 拉起。
- **重启策略：四个进程都改成 `restart: always`、`backoff_seconds: 2`，去掉 `max_restarts`**（默认 0，不限次数）。
  - 用户用命令停掉的不拉起，这是 process-compose 本来的行为（实测）。
  - `down` 和 `deploy` 里的 `process stop live-dispatcher` 也属于主动停止。
- **逐渐拉长的间隔用新增的 `deploy/live-restart-delay.sh <进程名>` 实现**，放在每个进程启动命令的第一行。
  - 状态文件是 `$VIBENCH_LIVE_HOME/run/restart/<进程名>`，一行 `key=value`：`last_start`、`streak`、`auto_restarts`、`last_auto_restart`，时间用 epoch 秒。
  - 规则：
    - 文件不存在：这是 `start()` 或用户的 `start`、`restart` 之后的第一次启动，不等，写入 `streak=0`、`auto_restarts=0`。
    - 文件存在：这是 process-compose 的自动拉起，`auto_restarts` 加 1，记下 `last_auto_restart`。
    - 上一次启动距现在不到 60 秒，说明上次只活了不到一分钟，`streak` 加 1，先等 `min(5 × 2^(streak-1), 300)` 秒，然后写 `last_start` 再 exec。否则 `streak` 归零，不等。
  - 连续崩溃时的间隔：2+5、2+10、2+20……最长约 5 分钟。正常运行超过一分钟后再退出，又从 2 秒开始。
  - 被否决的备选：
    - 只用 process-compose 的固定 backoff：不满足 PRD 的"逐渐拉长"，崩溃循环时每小时会重启上千次；
    - 在 live.ts 里另起一个守护进程：多了一个要被守护的东西。
- **"最近一次被自动拉起的时间"从上面的状态文件读**，不解析 process-compose 的日志。日志带 ANSI 颜色，格式不受我们控制。
  - live.ts 在 `start()` 之前清空 `run/restart/`；用户的 `start`、`restart <进程>`、`tunnel start` 之前删掉那个进程的文件。这样文件里记的只有真正的自动拉起。
  - 计数在 live 重新启动或部署后归零；开机时间看 `run/boot.json`。
- **`tunnel start` 在没有隧道凭据时拒绝执行**，判断和 `start()` 相同。改成 `always` 之后，yaml 里"没有凭据就打印说明并以 0 退出"那条分支会被反复拉起。这条分支的内容交给 VPS 中转 spec，但这一期要先让 live.ts 不去启动它。
- **系统状态的读法**：
  - 自动登录：`defaults read /Library/Preferences/com.apple.loginwindow autoLoginUser`，与 `os.userInfo().username` 比较。
  - 停电后自动开机和睡眠：`pmset -g custom` 里 AC Power 一段的 `autorestart` 和 `sleep`。Mac mini 只有 AC；没有这一段时取第一段。要按完整的键名匹配，因为还有一个 `autorestartatconnect`。
  - 都不需要 sudo。命令失败时记为 `null`（读不到），不报错。

### 数据变动

不涉及数据库。新增的文件：

| 文件 | 内容 | 谁写 |
|---|---|---|
| `~/Library/LaunchAgents/dev.vibench.live.plist` | `Label`、`ProgramArguments`（`/bin/bash`、`<live worktree>/deploy/live.sh`、`boot`）、`WorkingDirectory`、`EnvironmentVariables`（PATH、`VIBENCH_LIVE_CHECKOUT`、`VIBENCH_LIVE_HOME`、被覆盖的端口）、`RunAtLoad: true`、`AbandonProcessGroup: true`、`LimitLoadToSessionType: Aqua`、`StandardOutPath` 和 `StandardErrorPath`（都指向 `<live worktree>/tmp/process-compose/live-boot.log`）。不写 `KeepAlive` | `autostart on` 生成，`off` 删除 |
| `$VIBENCH_LIVE_HOME/run/boot.json` | `{ startedAt, finishedAt, ok, message, proxyWaitSeconds }`。`ok` 为 `null` 表示还在进行，或者进行到一半时 Mac 断电了 | `boot` |
| `$VIBENCH_LIVE_HOME/run/restart/<进程名>` | `last_start=… streak=… auto_restarts=… last_auto_restart=…` | `live-restart-delay.sh` 写；live.ts 清空和读取 |
| `<live worktree>/tmp/process-compose/live-boot.log` | `boot` 的输出 | launchd |

`process-compose.live.yaml` 的四个 `availability` 改成 `restart: always`、`backoff_seconds: 2`，不写 `max_restarts`。每个 `command` 的第一行是：

```sh
"$VIBENCH_LIVE_CHECKOUT/deploy/live-restart-delay.sh" live-server || exit 1
```

Dispatcher 那段要放在 `unset … VIBENCH_*` 之前，因为后者会清掉 `VIBENCH_LIVE_CHECKOUT`。

### 逻辑变动

**`deploy/live-restart-delay.sh`（新增）**

- bash 脚本，参数是进程名，读 `VIBENCH_LIVE_HOME`。按上面的规则计算要等多久，sleep 之后写状态文件，然后以 0 退出，由调用它的命令接着 exec 真正的程序。
- 为了测试，支持两个环境变量：`VIBENCH_LIVE_RESTART_NOW`（覆盖当前的 epoch）和 `VIBENCH_LIVE_RESTART_DRYRUN=1`（打印要等的秒数，不 sleep）。
- 写文件先写临时文件再 `mv`，避免断电时留下半行。

**`process-compose.live.yaml`**

- 四个进程按"数据变动"改 `availability` 和 `command`。
- `live-tunnel` 的命令由 VPS 中转 spec 替换。这一期只给它加上第一行，不动它的其余内容。
- 文件开头的注释补一句重启策略和延迟脚本的说明。

**`deploy/live.ts`**

- 新增常量 `LAUNCHD_LABEL = 'dev.vibench.live'`、`CLAUDE_PROXY = 'http://127.0.0.1:7897'`（注释指向 `proxy.ts`），以及 plist 路径 `join(homedir(), 'Library/LaunchAgents', LAUNCHD_LABEL + '.plist')`。`homedir()` 读的是 `HOME`，测试可以覆盖它。
- `start()`：调用 `configure()` 之前清空 `run/restart/`。
- `main()`：
  - `start`、`restart` 分支在转发之前删掉 `run/restart/live-<名字>`。
  - `tunnel` 分支：`start` 时先检查隧道凭据，没有就以 `fail()` 退出，提示怎么配置；同时删掉它的状态文件。
- **`boot()`（新增）**：
  - 写 `boot.json`，`ok: null`。
  - 如果 `running()`，结果是 `already running`。
  - 否则调用 `waitForProxy()`，再调用 `start()`。
  - 成功写 `ok: true`；捕获异常写 `ok: false` 和 `message`，然后重新抛出，以退出码 1 结束。
  - `waitForProxy()`：解析 `CLAUDE_PROXY` 的主机和端口，每 2 秒 `nc -z -G 2` 一次，直到 `VIBENCH_LIVE_PROXY_WAIT_SECONDS`（默认 120）。返回等了多少秒；超时打印警告，不 `fail`。
  - `boot` 不需要 `--yes`：它只在 live 没运行时启动，不会结束任何会话。
- **`autostart(args)`（新增）**：
  - `on [--replace]`：
    1. 要求 `<checkout>/deploy/live-restart-delay.sh` 存在。不存在说明 live 还是没有这些功能的旧版本，提示先部署。
    2. 用 `baseEnv.PATH` 逐个查找 `mise`、`process-compose`、`envops`、`git`、`curl`、`nc`，缺一个就 `fail`，并说出缺的是哪个。
    3. 已有 plist、但其中的 checkout 或 home 和当前的不一样时，要求加 `--replace`。这防止隔离测试时覆盖掉真实 live 的配置。
    4. 写 plist（权限 0644，XML 转义），然后 `launchctl enable gui/<uid>/dev.vibench.live`。
    5. 打印"下次登录时生效；当前运行的 live 不受影响"。
  - `off`：`launchctl disable gui/<uid>/dev.vibench.live`，删除 plist。
- **`status()`**：JSON 里新增 `unattended` 和 `processes` 两项。
  - `unattended`：
    - `autostart`：`{ enabled, plist, matches, loaded, lastExitCode, pathOk }`。
      - `enabled` 的条件：plist 存在、内容和当前的 checkout 一致、而且不在 `launchctl print-disabled gui/<uid>` 的禁用列表里。
      - `loaded` 和 `lastExitCode` 来自 `launchctl print gui/<uid>/dev.vibench.live`，命令失败时 `loaded: false`。系统设置的「登录项」里关掉了这一项，也会表现为没加载。
      - `pathOk`：用 plist 里的 PATH 查找上面那几个工具，全都找得到。
    - `lastBoot`：`boot.json` 的内容。
    - `powerLossRestart`：`true`、`false` 或 `null`。
    - `autoLogin`：`{ user, matches }` 或 `null`。
    - `systemSleepMinutes`：数字或 `null`。
    - `problems`：中文短句，每句带上改法。例如"停电来电后不会自动开机：在终端运行 sudo pmset -a autorestart 1"、"系统空闲 10 分钟后会睡眠：sudo pmset -a sleep 0"、"上次开机启动失败：<message>，见 live-boot.log"、"开机自启已关：pnpm live autostart on"。
  - `processes`（只在运行时有）：`process list -o json` 的 `name`、`status`、`restarts`，加上状态文件里的 `autoRestarts`、`lastAutoRestart`（ISO 时间）。
  - 原来打印的表格保留。
  - 没在运行时照样输出 `unattended`。
- 帮助文本加上 `autostart on|off`、`boot (launchd 调用)`。

**文档**

- `kb/docs/deployment.md` 新增「无人值守」一节，内容：
  - `autostart on/off`，以及它不碰正在运行的 live；
  - 自动登录的做法和代价；
  - `sudo pmset -a autorestart 1` 和 `sleep 0`，由用户自己运行；
  - 重启策略和延迟；
  - 状态里的各项；
  - `live-boot.log`；
  - 下面「风险」里的 TCC 注意事项。
- 「命令」表补上 `autostart` 和 `boot`。
- 「目录与进程」表补上 `run/boot.json` 和 `run/restart/`。
- 原来"`up`……机器重启后用它"一句改成：开着自启时不用手动运行。
- 根 `AGENTS.md` 的 live 段补一句：`autostart on/off` 不会停止 live，不需要 `--yes`。

### 实施步骤

- [x] 1. **实测 launchd 加 `process-compose up -D`。** 在 `tmp/2026-10-28-unattended-live/` 写一个 label 为 `dev.vibench.test-pc-detach` 的 plist，用独立端口跑一个只有 `sleep` 的 process-compose：
  - `bootstrap` 后确认 `boot` 那一层退出了，process-compose 和它的子进程还在；
  - 分别试有和没有 `AbandonProcessGroup` 的情况；
  - 再试一次 `bootout`，看会不会结束留下的进程；
  - 结束后 `bootout`、`down`，删掉 plist。
  - 结果写回本 spec 的「风险与待定」。如果 `bootout` 也会结束 process-compose，`autostart off` 就保持现在"只 disable 加删文件"的设计。
- [x] 2. 写 `deploy/live-restart-delay.sh` 和它的测试（见下一节）。
- [x] 3. 修改 `process-compose.live.yaml`：重启策略和第一行的调用。更新 `live.test.ts` 里解析 Dispatcher 命令的那个测试，在临时 checkout 里放上延迟脚本。再加一个用真实 process-compose 运行的测试，没装就跳过。这个根目录配置文件按 `AGENTS.md` 单独提交，并在提交说明里写明原因。
- [x] 4. `live.ts`：`start()` 清空状态；`start`、`restart`、`tunnel start` 删掉对应进程的状态文件；`tunnel start` 在没有凭据时拒绝执行。
- [x] 5. `live.ts`：`boot`、`waitForProxy()`、`boot.json`，以及代理常量和 `proxy.ts` 一致的测试。
- [x] 6. `live.ts`：`autostart on|off`。
- [x] 7. `live.ts`：`status()` 的 `unattended` 和 `processes`。
- [x] 8. 文档：`kb/docs/deployment.md`、根 `AGENTS.md`。
- [ ] 9. 实机验收（见下一节）。要部署 live 的那几步，先问用户。

### 测试与验证

**`deploy/test/live.test.ts`（`pnpm test:live`）**

假工具里加上 `launchctl`、`pmset`、`defaults`、`nc`：

- 它们的输出由 `TEST_PMSET_AUTORESTART`、`TEST_PMSET_SLEEP`、`TEST_AUTOLOGIN`、`TEST_DISABLED`、`TEST_LOADED`、`TEST_NC_DOWN_UNTIL`（前 N 次连接失败）控制；
- `HOME` 指向沙箱，plist 就写在沙箱里。

| PRD 验收标准 | 测试 |
|---|---|
| 1、2：开机后自动启动 | `autostart on` 写出的 plist 能通过 `plutil -lint`（真实工具）。内容符合要求：`ProgramArguments` 指向 live worktree 的 `live.sh boot`；`AbandonProcessGroup`、`RunAtLoad` 为 true；没有 `KeepAlive`；PATH 不含 `node_modules`，也不含代理和密钥变量。同时调用了 `launchctl enable`，没有调用 `bootstrap`、`bootout`、`kickstart`，正在运行的 live 没收到 stop 或 down。<br>`boot`：live 没运行时，先等假 `nc` 成功，再调用 `up`，`boot.json` 里 `ok: true`；已经在运行时不调用 `up`；部署之前 `boot` 以 1 退出，`boot.json` 写明 not built；`nc` 一直失败时，在 `VIBENCH_LIVE_PROXY_WAIT_SECONDS=1` 之后照样启动并打印警告。<br>`CLAUDE_PROXY` 和 `proxy.ts` 的 `DEFAULT_CLAUDE_PROXY` 相同 |
| 3：正常退出后自动恢复 | 静态检查：yaml 里每个进程都是 `restart: always`，没有 `max_restarts`，`command` 的第一行是延迟脚本。<br>真实 process-compose 测试（没装就跳过）：用一个临时 yaml 和随机端口，确认以 0 退出的进程和被 SIGTERM 的进程都会被拉起。这个测试守着 process-compose 升级后行为不变 |
| 4：用命令停掉的不拉起 | 真实 process-compose 测试：`process stop` 之后过了 backoff 仍是 Completed，`process start` 后恢复。<br>假工具：`pnpm live stop caddy` 转发成 `process stop live-caddy`；`start` 之前删掉了状态文件 |
| 反复退出时间隔拉长 | 延迟脚本用 `DRYRUN` 和 `NOW` 测试：第一次启动是 0；60 秒内连续启动依次是 5、10、20……封顶 300；间隔超过 60 秒归零；`auto_restarts` 和 `last_auto_restart` 递增；没有 home 目录时报错退出。<br>live.ts 测试：`up` 之后状态目录是空的；`restart caddy` 只删 caddy 的文件 |
| 5：关闭自启 | `autostart off` 调用 `launchctl disable`，删除 plist，不碰正在运行的 live。之后 `status` 里 `autostart.enabled: false`，`problems` 里有提示 |
| 6：状态 | 假 `pmset` 返回 `autorestart 0`、`sleep 10`，假 `defaults` 没有 `autoLoginUser`，`boot.json` 里 `ok: false`：`problems` 里有对应的四句；全部满足时 `problems` 是空数组。有状态文件时，`processes` 带 `autoRestarts` 和 `lastAutoRestart`。`pmset` 失败时对应项是 `null`，不报错 |
| 安全检查 | 已有 plist 指向别的 home 时，`autostart on` 不加 `--replace` 被拒绝；live worktree 里没有延迟脚本时，`autostart on` 被拒绝；PATH 里找不到 `process-compose` 时，`autostart on` 被拒绝 |
| `tunnel start` | 没有凭据时以非 0 退出，没有调用 `process start live-tunnel` |

**实机验收**

agent 做的部分：

1. 跑实施步骤 1 的 launchd 实测，不碰 live。
2. 经用户同意后 `pnpm live deploy --yes`。部署会结束会话。
3. `pnpm live autostart on`，然后：
   - 运行 `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/dev.vibench.live.plist`。live 正在运行，所以 `boot` 只会记下 already running。这一步验证的是 launchd 环境里 PATH、mise、node 都找得到。
   - 用 `launchctl print gui/$(id -u)/dev.vibench.live` 查看 `last exit code = 0`；看 `live-boot.log` 和 `boot.json`。
4. 对 live 的 Caddy 发 `kill -TERM`：几秒内本机入口恢复；`status` 里 caddy 的 `autoRestarts` 是 1，`lastAutoRestart` 正确。
5. `pnpm live stop caddy`，等 30 秒仍是停止状态；`pnpm live start caddy` 后恢复。

用户做的部分（agent 不替用户执行）：

6. 运行 `sudo pmset -a autorestart 1`，然后看 `status` 的 `problems` 是不是空的。
7. 从系统菜单重启：不碰键盘鼠标，几分钟后本机入口和公网入口都能打开，设备页显示本机在线。`boot.json` 记着这次开机，`proxyWaitSeconds` 有值。再开一个简单的 Issue，确认 claude 能正常运行，这能同时验证钥匙串和代理。
8. 拔掉电源再插上：结果同第 7 条。
9. 可选：`pnpm live autostart off` 之后重启，live 不启动；验收完再 `autostart on`。

截图和输出存到 `tmp/2026-10-28-unattended-live/`。结果记进 私有会话归档。

### 风险与待定

- **launchd 会不会结束后台的 process-compose**：2026-10-28 已用 `dev.vibench.test-pc-detach`、独立端口 57373、process-compose v1.122.0 实测。有和没有 `AbandonProcessGroup` 两种情况下，启动层均以 0 退出，process-compose 和 sleep 子进程继续运行；随后 `bootout` 也未结束它们（前后子进程 PID 分别保持 82575、85236）。保留 `AbandonProcessGroup: true` 和开关只 enable/disable、不 bootstrap/bootout 的设计，不依赖当前版本的脱离行为。已 down、卸载测试标签、删除 plist，并确认两个子进程均消失。原始记录和复现脚本在 `tmp/2026-10-28-unattended-live/launchd-results.json`、`launchd-check.mjs`；这不代表真实 live 的登录、钥匙串或 TCC 已验收。
- **TCC（隐私权限）**：从终端启动时，权限算在 iTerm 头上（iTerm 有"完全磁盘访问"）；由 launchd 启动后，权限算在 `/bin/bash` 或 process-compose 头上。claude 访问「桌面」「文稿」「下载」或 iCloud 云盘（例如 `~/Library/Mobile Documents/...` 下的 deploy 目录）时，可能被系统拒绝，或者弹出一个没人点的授权框。`~/Code` 下的项目不受影响。
  - 处理：文档写明项目要放在不受保护的目录；实机验收第 7 步用 `~/Code` 下的项目。
  - 如果确实需要访问受保护的目录，备选方案是登录后由 iTerm 打开一个窗口运行 `boot`，让权限算在 iTerm 头上。这一期不做。这一点要用户知道。
- **自动登录后钥匙串是否已解锁**：按 macOS 的行为应该是解锁的，因为自动登录用的就是登录密码。由实机验收第 7 步确认。
- **代理的就绪**：只能确认 Clash 的端口能连上，确认不了它的上游已经通了。上游晚通时，自动恢复的会话仍可能失败，那就是 KI-85。
- **PATH 是写死的**：工具换了位置或者 mise 改了安装路径，开机启动会失败。`status` 的 `pathOk` 和 `problems` 会提示重新运行 `autostart on`。
- **process-compose 自己崩溃时没人拉起它**：PRD 把看门狗列为不做。发生时 `status` 显示没在运行，`boot.json` 是上一次开机的记录。
- **process-compose 升级后行为变了**：靠真实 process-compose 的那个测试守着；`brew upgrade process-compose` 之后跑一次 `pnpm test:live`。
- **系统设置里的「登录项」开关**：macOS 加 plist 时会弹出"已添加后台项目"的通知，用户可以在「登录项与扩展」里关掉它，`launchctl print-disabled` 不一定能看到这个开关。状态命令用 `loaded` 判断（登录后应该已加载），只在下一次登录之后才有意义。
- **macOS 更新会不会重置 `pmset autorestart`**：没把握。`status` 每次都读，被重置了能看出来。
- **和 VPS 中转 spec 的约定**：
  - 隧道进程在 `always` 下不能"没有配置就以 0 退出"，否则会以拉长的间隔反复重启。
  - 隧道的启动命令第一行要保留延迟脚本。
  - frpc 要配置成登录失败不退出、自己重连，开机时网络还没通也不至于反复退出。
  - `start()` 要按公网入口的开关状态决定启不启动隧道，`boot` 走的是同一个 `start()`。
