---
created: 2026-12-22
tags:
  - multi-device
  - dispatcher
  - linux
status: used
used_in:
  - kb/plans/2026-12-22-device-pack.md
---

# 设备侧代码里和 macOS、芯片绑定的地方：Intel Mac 和 Linux 各要改什么

2026-12-22 为 [设备包方案](../plans/2026-12-22-device-pack.md)（Issue #175）做的清点：读了 `apps/dispatcher/src`、`packages/sessions/src`、`packages/home/src` 和 `apps/cli/src`，在 Apple Silicon 的 Mac 上做了几项只读检查。没有在 Intel Mac 或 Linux 上运行过任何东西；标「常识」的是没有从代码或实测得到的判断。行号是当天 master 的。

结论：

- **Intel Mac**：运行时代码几乎没有芯片假设，要改的是写死 `darwin-arm64` 的下载、编译、安装几处。方案这一期不出 Intel Mac，Linux 做完后加一个小任务：加平台名和重签步骤。
- **Linux**：后台服务要重新设计，另有十来处要改。设备程序方案（2026-12-23 起的版本）按这份清点写了 Linux 的做法，`kb/todo.md` 里 2026-12-18 那条「用一台 Linux 当子设备」对应的就是它。

## Intel Mac

| 位置 | 现在 | 要改 |
|---|---|---|
| `apps/dispatcher/src/download.ts:12` | 下载路径写死 `/dispatcher/download/darwin-arm64`，自动升级和闸门安装共用 | **危险**：Intel 的 Dispatcher 会把自己换成 Apple Silicon 的文件（校验能过），之后起不来。配对时写了 `auto_update = true`，第一次协议版本变化就会发生 |
| `apps/cli/src/update.ts:78` | `/cli/download/darwin-arm64` | 要改。不改也不会坏：下载的文件要先能报出版本才替换 |
| `apps/dispatcher/package.json`、`apps/cli/package.json` 的 `build` | `--target=bun-darwin-arm64` | 加 x64 的编译 |
| `apps/server/src/http/app.ts:354,356`、`config.ts:299-300` | 两条下载路由，主机只有一份 Dispatcher、一份命令行 | 按平台发 |
| `apps/server/src/http/dispatcher-install.ts:25,38-39,68` | 不是 Darwin arm64 就拒绝 | 按平台选 |
| `deploy/release/manifest.ts:10`、`steps.ts:38-39`、`install.sh` | 发布平台、`Vibench.app` 的 `-arch arm64`、主机安装 | 只有做 Intel 主机才要改 |
| `apps/dispatcher/src/agents/releases.ts:37` | agy 的清单已按 `arm64`/`amd64` 分 | 不用改 |

实测（经 Rosetta，见设备包方案「方案」）：交叉编译、重签、启动、建设备库都正常。要真机确认的：Hardened Runtime 下 `bun:ffi`（只有 `permissions/probe.ts` 的子进程用）、`monitor.ts` 的 `sysctl` 键、`taskpolicy` 的效果、隐私授权在升级后是否保留。

Agent 都用用户自己装的：claude 是 `claude_path` 或 PATH 里的（`sdk-driver.ts:397` 明说不用 SDK 自带的），codex、agy 同理。运行时依赖里没有原生模块。

## Linux：要重新设计的

1. **后台服务**（`apps/dispatcher/src/service.ts`）：现在是 LaunchAgent（`launchctl` 的 print、bootout、bootstrap、kickstart，靠退出码 113 判断）。自动升级换完文件就退出，靠 `KeepAlive` 拉起来。Linux 上要 systemd 用户服务或同类东西：安装、守护重启、日志位置都要有。无人登录时用户服务不运行（要 `loginctl enable-linger`，常识）。
2. **分发**：编译目标、下载路由、安装脚本（`shasum` 换 `sha256sum`、没有 `sw_vers`）、主机持有多个平台的文件。设备包方案做完后，这一项只剩加平台名和安装脚本的分支。

## Linux：要改的

| 位置 | 现在 | Linux 上 |
|---|---|---|
| `orphans.ts:238,431`、`commands/process.ts:48` | 孤儿进程按 `ppid === 1` 认 | `systemd --user` 下孤儿可能被别的进程收养（常识），收不掉，设备页上结束它也会被拒 |
| `orphans.ts:199` | 进程身份按 `lstart` 的秒精确比对 | procps 的启动时间从开机时间推算，可能漂移（常识，未验证） |
| `orphans.ts:306,311,346` | `/bin/ps -o pid=,ppid=,pgid=,lstart=,time=,rss=,command=` | procps 大概能用，没跑过 |
| `monitor.ts:179-187` | `/usr/sbin/sysctl`、`/usr/bin/vm_stat` 读整机内存 | 程序不存在时 `Bun.spawn` 直接抛错（Bun 1.4.5 实测），`readMachine` 失败，整台设备不再发 `monitor.state`。要写 Linux 的读法 |
| `agents/priority.ts:22` | `/usr/sbin/taskpolicy -c utility` | `VIBENCH_PROCESS_TYPE` 没设时不走这里；设了就启动失败。要这个功能得换 `nice`/`ionice` |
| `commands/storage.ts:41` | `/usr/bin/sqlite3 -readonly -json` | 常常没装，会退成 `storeError: 'unavailable'` |
| `herdr/pane-size.ts:20-39` | 要求 tty 是 `ttysN`，`/bin/stty -f` | tty 是 `pts/N`，GNU stty 用 `-F`（常识）。herdr 默认关 |
| `permissions/probe.ts`、`permissions/local-network.ts`、`privacy.ts` | TCC 和本地网络授权的探测 | 不适用。探测会退成 `unknown`，功能要隐藏，文字里的「macOS」要改 |
| `packages/home/src/index.ts:104` | `/usr/bin/id -P` | GNU id 没有 `-P`（常识）。装在 `<根目录>/bin/` 下的程序跳过这项检查，影响的是开发运行和管理命令 |
| `apps/cli/src/login.ts:73-97`、`admin/state.ts:133` | 用 Darwin 的 `O_EXLOCK`（0x20）加锁 | 这个值在 Linux 上不是加锁标志，没有互斥 |
| `agents/releases.ts:37` | agy 清单 `darwin_{arm64,amd64}.json` | `linux_amd64`、`linux_arm64` 存在（都返回 200），加分支 |
| `agents/maintenance.ts:27-29,88`、各处 `/bin/kill`、`/usr/bin/rsync`、`/usr/bin/ssh-keygen` | 按固定路径调用 | 要这些程序装在同样的路径；`curl` 不在时整个 `agent.version` 失败。安装时检查 procps、curl、openssh、git、rsync |
| `agents/maintenance.ts:103-107` | 认 Homebrew 和 npm 的安装位置 | 不认 apt、snap |

不用改的：`bun:sqlite`（Linux 上 Bun 用自己带的 SQLite，和发行版无关）、git、会话包（不起进程、没有平台判断）、claude 和 codex 的版本检查。`boot.ts` 已经在非 darwin 时不取开机信息。

## 和别的方案的关系

- [自带 SQLite](../plans/2026-12-22-bundled-sqlite.md)（已批准未排期）要求「加载的 SQLite 不是我们那份就不启动」。Bun 的文档说 `setCustomSQLite` 在 Linux 上不起作用，那条检查在 Linux 上要有例外。
- 主机的管理命令（`apps/cli/src/admin/`：launchctl、codesign、tccutil、plutil、pmset 等）是另一件事，Linux 只当设备时用不到。
