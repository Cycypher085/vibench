---
created: 2026-12-22
updated: 2026-12-23
tags:
  - multi-device
  - dispatcher
  - release
  - installation
  - linux
---

# 设备程序按平台发布：只装 Dispatcher 就能接入，先支持 Linux

Issue #175。状态：用户已批准（第三版，2026-12-23）。第 1、2、4 步已做（T78、T79、T92，2026-12-23），第 3 步等第一个带设备程序的稳定版。实施中和本文不同的地方见[第 1 步](#第-1-步的实施记录)、[第 2 步](#第-2-步的实施记录)、[第 4 步](#第-4-步的实施记录)的实施记录。

已定的：这一次做 Linux 设备（我们有 Linux 机器，没有 Intel Mac）；x64 和 arm64 都出，没实测的标「试用」；设备程序不进主安装包；在目标设备上运行一条命令，由它自己下载、安装、连接主机，主机不用事先下载什么；Intel Mac 设备在 Linux 做完后加一个小任务。设备侧代码的平台清点在 [笔记](../notes/2026-12-22-linux-device-inventory.md)。

## PRD

### 背景

- Vibench 现在只有一种包：给 Apple Silicon Mac 的主安装包，里面是 Server、网页、Dispatcher 和命令行。
- 第二台机器接入时其实只装两个程序：Dispatcher 和 Agent 用的命令行 `vibench`。它们从主机下载，主机只有自己那个平台的一份，所以别的平台接不进来：安装命令第一步就拒绝。
- 两件事都在等「设备的程序按平台出」：
  - 用户 2026-12-18 记的「用一台 Linux 当子设备，测多平台」（`kb/todo.md`）。
  - 公开仓库的 PR #2：作者想让一台 Intel Mac 常开着跑 AI。完整版要不要支持 Intel 的决定不变（那边的 Q318），PR 不合并。
- 只当设备接入不需要完整版：装上 Dispatcher 和命令行就能干活。项目可以登记在这台设备上，Issue 就在它上面执行；别的项目的 Coordinator 也能把 Worker 放到它上面。

### 目标

一台 Linux 机器，在它的终端执行设备页给的一条命令，就下载、安装并接入一台 Apple Silicon 主机；主机上不用为它做任何准备。之后和 Mac 设备一样用：跑会话、重启后自己起来、主机升级后自己跟着换版本。主安装包不变大。

### 概念

- **主机**：装了主安装包的 Mac，仍然只支持 Apple Silicon。
- **设备**：运行 Dispatcher 的机器。以前只能是 Mac，现在也可以是 Linux。
- **平台**：系统加芯片。主机自己的平台是 Apple Silicon Mac；这一期新增两个：Linux x64、Linux arm64。
- **设备程序**：某一个平台的 Dispatcher 和命令行两个文件。每个版本、每个平台各一份，和主安装包一起发布在 GitHub 上，版本一一对应。

### 功能与交互

**1. 在 Linux 上安装**

- 和 Mac 设备一样：设备页「添加设备」生成一条命令，在新机器的终端执行。
- 命令自己认出系统和芯片，向主机问到「该装哪个版本、文件的校验值是多少」，从 GitHub 下载这个平台的两个程序，核对无误后安装、配对、装成后台服务。主机上不用事先运行任何命令。
- 下载不了（连不上 GitHub）：什么都不装，说明原因，提示设代理后重跑。校验值对不上：同样什么都不装。
- 开始之前检查，不满足就说明原因、什么都不装：
  - 用 root 运行：拒绝，要求换成普通用户，并写出建用户的做法（Agent 在 root 下不能按 Vibench 的方式运行；很多云服务器只有 root，所以要写清楚）。
  - 系统不带 systemd 的用户服务，或者是 Alpine 这类不用 glibc 的系统：拒绝，说明支持哪些。
  - 缺必需的系统工具（git、ssh、rsync、curl 等）：列出缺哪些。
- 不用 sudo。后台服务装成这个用户的 systemd 用户服务：崩溃后自动重启，自动升级后自动起来。
- 「退出登录后继续运行、开机自动启动」要系统允许这个用户的服务常驻（linger）。安装时替用户打开；系统不让普通用户自己开的，安装照常完成，最后打印要管理员运行的那一条命令和不运行的后果。
- 「添加设备」面板的说明从「新 Mac」改成「新设备」，写明支持 Mac（Apple 芯片）和 Linux。

**2. Linux 设备在设备页上**

- 上线、检查清单（git、提交身份、rsync、mise 或 uv、Agent 是否装好并登录）、进程和资源曲线、释放和结束进程、Agent 的版本检查和更新，和 Mac 设备一样。
- macOS 才有的东西不出现：隐私授权那几行不显示；文字里的「这台 Mac」「系统设置」按设备的系统换说法。
- 整机内存：显示已用和总量；「内存压力」这一项 Linux 上这一期没有，显示为没有数据。
- 这一期在 Linux 上不提供：herdr 接管终端、Agent 命令的降优先级。配置里打开了也不生效，启动日志里说明。

**3. 主机升级时**

- 主机什么都不用多做。主机换版本之后，设备连上来发现版本不对，自己问主机要新版本的校验值、从 GitHub 下载、核对、换掉、重启，不需要人动手。回滚同理。
- 设备当时连不上 GitHub：保留旧程序，10 分钟后再试；设备页显示升级未完成。在设备的终端里重跑安装命令（可以带代理）也能补上。

**4. 设备上不能装主机**

- 装在 Linux 上的 `vibench` 是同一个命令行。在它上面运行装主机、升级主机这类命令时，直接说明：这台机器只能作为设备接入，主机要装在 Apple Silicon 的 Mac 上。
- 主机的安装脚本在 Linux 上的提示也改成这句，并指到设备接入的说明。

**5. 文档和对外说法**

- 多设备接入的说明加 Linux 一节（要求、安装、常驻、日志、停止和卸载、排查）。部署说明、README 的系统要求、官网常见问题里「Linux：不支持」改成「不能装主机，可以作为设备接入一台 Apple Silicon 主机」。
- 两种 Linux 都写「试用」（2026-12-23 用户在 Q118 选了这次不实测会话）：x64 实测过安装、后台服务、进程识别和自动升级，**没有跑过真实的 Agent 会话**；arm64 只编译过。说明里写明这一点。

### 用起来的限制（要让用户知道）

- 设备要能访问 GitHub：安装和每次跟着主机换版本都从那里下载。
- 设备离不开主机：主机关机或合盖睡眠时，设备上正在跑的会话还能撑一小段，新的事做不了。
- 两台机器要互相连得上（同一局域网或同一个 Tailscale 网络），主机要按多设备说明打开设备入口。这是现有要求，没有变。云服务器通常要装 Tailscale 才连得上家里的主机。
- Linux 上的 Agent 要用户自己装好、用同一个用户登录好，和 Mac 设备一样。

### 之后：Intel Mac 设备（用户已定）

Linux 做完后加一个小任务：发布时多出 Intel Mac 的两个程序，文档写「试用」，请 PR #2 的作者在真机上试装。这一期不做。已经验证过的事实记在「方案」里。

### 不做的事

- 不做 Linux 主机、Intel 主机：Server、网页、主安装包只有 Apple Silicon 版。Windows 不做。
- 不支持没有 systemd 的环境（容器、Alpine、WSL1）装成后台服务。文档写明可以自己用别的方式常驻运行 Dispatcher，不保证。
- Linux 设备给别的设备当主设备（别的设备经 SSH 访问它上面的仓库）这一期不验证。
- 主机不替设备下载、不保存别的平台的程序（只有我们自己用的本地构建例外，见方案 D3）。
- 不做下载镜像，不把两个程序合成一个来缩小体积，不压缩后再发。
- 已经发布的旧版本没有设备程序：主机要先升到带这个功能的版本。

### 验收标准

1. 没有 Linux 设备的主机：安装、升级、回滚、Mac 设备的接入和现在完全一样，主安装包大小不因这个功能变大（多一个几百字节的清单文件）。
2. 在 Linux 测试机上用普通用户执行设备页的安装命令，主机上事先什么都没做：装上对应平台的两个程序，配对成功，设备页显示上线，系统一栏是 `linux`。
3. 这台设备上：登记一个项目并用 Claude 跑完一个 Issue 的会话；回合进行中打断；工作中重启 Dispatcher 后会话自动恢复。
4. 结束 Dispatcher 进程（`kill -9`）：服务自己重启，上一个进程留下的 Agent 进程被新的 Dispatcher 收掉，设备页上没有残留。
5. 主机升级到下一个版本（协议版本变了）后，Linux 设备不经人手换成新版本并重新上线；主机回滚后跟着换回。
6. 下载的文件被改了一个字节、或设备连不上下载地址：安装命令失败并说明，什么都没装；已装好的设备保留旧程序，设备页显示升级未完成。
7. 用 root、在没有 systemd 用户服务的系统上运行安装命令，各自被拒绝并说明。
8. Linux 设备的设备页：没有隐私授权的行，没有「这台 Mac」字样，资源曲线有内存和负载。
9. Linux 上运行 `vibench setup`、`vibench upgrade`：拒绝并说明只能作为设备。
10. 发布流程每出一个版本，都同时出两个 Linux 平台的设备程序，主安装包里的清单钉住它们的哈希；稳定版把它们传到 GitHub Release。
11. Mac 设备（Apple Silicon）的安装、自动升级、进程清理行为不变。

第 2–8 条在真的 Linux 机器上走。第 3 条要真实的 Claude，这次不实测（Q118），改用替身的 codex 在测试机上走同样的几步。

## Tech Design

### 方案

两件事合在一起：让设备侧的两个程序能在 Linux 上正确运行；把它们按平台发布到 GitHub，设备向主机问到版本和哈希后自己去下载。

**为什么第二版让主机下载，为什么现在改掉。** 第二版里主机先把设备的程序下载到本机，再发给设备。那样设计是出于两个顾虑：设备的自动升级在后台运行，没有终端里的代理，连不上 GitHub 就升不了级；我们自己的 live 装的是本地构建的包，GitHub 上没有对应的文件。重新看，这两条都不值得让每个用户多走一步、让主机多一套取包和保存的机制：
- 分发方案早就定了「能用 Claude 和 Codex 的网络一般连得上 GitHub，不做镜像」（`kb/plans/2026-12-17-distribution/index.md`）。设备要跑 Agent，同样成立。连不上时保留旧程序、过后重试，或在终端里带代理重跑安装命令。
- 本地构建只有我们自己用，单独处理就够（D3）。

已在本机验证（2026-12-22/23，Atlas，Bun 1.4.5）：

- `bun build --compile --target=bun-linux-x64` 和 `bun-linux-arm64`：Dispatcher 和命令行各 2 秒内编完，是 glibc 的 ELF。没有原生模块，Agent 都用用户自己装的。Bun 的 x64 只有一个版本，运行时自己选指令集。
- 体积：每个 Linux 平台 Dispatcher 111 MB、命令行 124 MB（压缩后 52 和 58；各带一份约 100 MB 的 Bun 运行时）。
- 没有在 Linux 上运行过任何东西。Linux 上 Bun 用自己带的 SQLite，和发行版无关（Bun 文档）。
- Intel Mac（留给之后的小任务）：能交叉编译，产物自带的签名失效、必须重签，重签后经 Rosetta 能启动和建设备库；两个程序压缩后共约 94 MB。

**发布和下载这一半的决定**

**D1 平台名用「系统-芯片」：`darwin-arm64`（主机平台）、`linux-x64`、`linux-arm64`（用户已定两种都出）。** 名单是一个常量，Server 的路由、Dispatcher、命令行、发布脚本都从它来。Linux 只出 glibc 的。以后加 Intel Mac 是加一个名字和它的签名步骤。

**D2 设备程序是 GitHub Release 上的单个文件，不进主安装包，也不打成 tar。** 每个版本、每个平台两个：`vibench-dispatcher-<版本>-<平台>`、`vibench-cli-<版本>-<平台>`，原样不压缩。
- 理由：设备每次只要其中一个文件（Dispatcher 自动升级只换自己，命令行自我更新只换自己）；原样发，设备拿到的字节和现在从主机拿到的一样，三个下载的地方只需要学会「跟着跳转」。
- 代价：不压缩，Dispatcher 一次下 111 MB。以后嫌大再加压缩。

**D3 设备向主机问、从 GitHub 下。** 设备请求主机的下载地址（和现在同一个地址，多一段平台名）。主机按顺序：
1. 本机有这个平台的文件：直接发，和现在一样。主机自己的平台永远走这条，所以 Mac 设备的行为不变。
2. 本机没有，装的是稳定版，清单里有这个平台：回一个跳转到 GitHub Release 上那个文件的地址，同时在响应头里给出版本、协议版本和 SHA-256。设备跟着跳转下载，用主机给的 SHA-256 核对。
3. 都不是：404，说明原因。
- 本地构建的包（我们自己的 live、开发用的 stack）没有 GitHub 上的文件，走第 1 条：构建时设备程序就在包旁边，`vibench upgrade --from <包>` 把旁边的设备程序一起放到本机，开发时用环境变量指过去。这是只给维护者用的路，没有新命令、没有配置项。
- 被否决：主机代下载再转发（第二版）。原因见上。
- 被否决：安装脚本自己拼 GitHub 地址、不问主机。版本和哈希必须来自主机，设备才知道装的是和主机对得上、没被换过的文件。

**D4 文件的哈希由主安装包里的清单钉住。** 主安装包根目录多一个 `devices.json`，列出每个平台两个程序的 SHA-256 和大小。主机回给设备的 SHA-256 就读自它。信任的起点仍然是主安装包（它的 SHA-256 在 `release.json` 里，程序有签名），GitHub 上的文件被换掉也过不了核对。
- `devices.json` 是包里一个普通文件，记在 `build.json` 的 `files` 里；旧版本的 `vibench upgrade` 看到的只是多了一个文件。
- Linux 的程序没有代码签名（Linux 没有对应的机制），完整性只靠这份哈希。

**D5 Linux 的程序在 Apple Silicon 的发布机上交叉编译。** 不需要 Linux 构建机。发布机上运行不了它们，`verify` 只核对文件和哈希；能不能跑由 Linux 测试机上的走查保证。

**D6 命令行用同一份源码、同一个入口编各平台的版本**，不另做精简版。不是 `darwin-arm64` 时，会安装或运行主机的命令和隐藏入口（`setup`、`upgrade`、`rollback`、`service`、`config`、`__server` 等）直接拒绝；会话里的读写命令、`login`、帮助照常。

**Linux 这一半的决定**

**L1 后台服务用 systemd 的用户服务，行为对齐 launchd。** 单元文件在 `~/.config/systemd/user/vibench-dispatcher.service`：
- `Restart=always`、`RestartSec=10`（对应 KeepAlive 和 ThrottleInterval）。自动升级照旧「换文件后非零退出」，由它拉起。
- `KillMode=process`：停止和重启只给 Dispatcher 发信号，Agent 的进程组留给 Dispatcher 自己按登记收，和 macOS 上 launchd 的行为一致，「只对登记过的进程组发信号」这条规则不变。
  - 被否决：让 systemd 把服务里剩下的进程全杀掉。省掉孤儿清理，但 Agent 放到后台的命令（开发服务器等）会在每次 Dispatcher 重启和自动升级时被杀，和 Mac 上不一样。
- 环境只有 `HOME`、安装时的 `PATH`、非默认根目录时的 `VIBENCH_HOME`。不设 `VIBENCH_PROCESS_TYPE`，降优先级那条路在 Linux 上不走。
- 日志仍写 `<根目录>/logs/dispatcher.stdout.log`、`dispatcher.stderr.log`（`StandardOutput=append:`，要求 systemd 240 或更新，即 Ubuntu 20.04、Debian 10 及之后）。
- 常驻：`service install` 运行 `loginctl enable-linger`；失败不算安装失败，打印要管理员运行的命令。
- 只支持 systemd。没有它时 `service install` 报错并说明可以自己在前台运行 `vibench-dispatcher`。

**L2 进程表在 Linux 上直接读 `/proc`，不调 `ps`。** 进程的身份用 `/proc/<pid>/stat` 里的启动 tick 加这次开机的标识（`/proc/sys/kernel/random/boot_id`）。
- 理由：现在的身份是 `ps` 的 `lstart` 精确到秒的比对。Linux 的 `ps` 用开机时间推算启动时间，校时之后同一个进程可能差一秒，会被当成另一个进程；启动 tick 不会变。
- macOS 的读法和身份不变。

**L3 「这一组没人管了」在 Linux 上按「登记它的那个 Dispatcher 还在不在」判断。** 现在的规则是组长的父进程是 1（launchd）。Linux 上孤儿进程会被用户的 systemd 管理进程收养，父进程不是 1。
- 做法：登记时记下 Dispatcher 自己的 pid 和身份；Linux 上那个 Dispatcher 不在了才算没人管。设备页「结束进程」的同一条判断一起改。
- macOS 的规则不变（父进程是 1）；没有这个字段的旧登记也按旧规则。

**L4 整机内存在 Linux 上读 `/proc/meminfo`：已用 = `MemTotal − MemAvailable`。内存压力这一期报「没有」。** 压力可以以后用内核的 PSI 做（测试机上有 `/proc/pressure/memory`），阈值要有数据再定。

**L5 macOS 才有的功能在 Linux 上明确关掉，不装作在工作。**
- 隐私授权（TCC）：受保护位置的名单在 Linux 上是空的，不探测。`permission.check`、`permission.request` 由 Server 不发给非 macOS 的设备；Dispatcher 收到了回 `capability_unavailable`。Web 在非 macOS 的设备上不显示授权的行。
- herdr、降优先级：不启用，启动日志各一行说明。

**L6 Linux 上不用 root。** 安装脚本在 root 下拒绝。依据是 Claude Code 在 root 下不接受跳过权限确认的运行方式（凭已知情况写的，实施时在测试机上核实一次，核实结果不同就改成警告）。另一层考虑：Vibench 的会话不问权限，root 下的 Agent 能动整台机器。

**L7 最低要求**：glibc 的 64 位 Linux，内核 5.1 或更新（Bun 的要求），systemd 240 或更新。安装脚本检查 systemd 用户服务可用、不是 musl、必需的工具在固定路径上。

### 数据变动

- **主安装包**：根目录多 `devices.json`：

  ```json
  { "schema": 1, "platforms": { "linux-x64": { "dispatcher": { "sha256": "…", "size": 111495344 }, "cli": { "sha256": "…", "size": 124192944 } }, "linux-arm64": { "dispatcher": { "…": "…" }, "cli": { "…": "…" } } } }
  ```

- **GitHub Release 的文件**：每个 Linux 平台多两个（D2），共四个，记进 `SHA256SUMS`。文件里没有版本号（版本写在设备上的 `.version` 文件里，来自主机的响应头），提升（local → stable）时内容不变，只改文件名。
- **主机根目录**：只有装本地构建的包时才有的 `<根目录>/device-binaries/<版本>/<平台>/vibench-dispatcher`、`vibench`。跟着 `versions/` 走：某个版本的目录被清掉时一起清。稳定版的主机上没有这个目录。
- **设备上（Linux）**：`<根目录>` 的布局和 Mac 设备相同。新文件只有 `~/.config/systemd/user/vibench-dispatcher.service`。
- **进程登记**（`<state_dir>/agent-processes/<pid>.json`）：多一个可选字段，登记它的 Dispatcher 的 pid 和身份。只在本机用，不上报。Linux 上 `startedAt` 存的是 L2 的身份串。
- 主机的 `config.toml`、Server 的库、设备库、协议消息都不变。hello 和配对请求本来就带 `os`、`arch`。

### 接口变动

- **Server 路由**（设备入口和本机入口，和现有下载同一个边界）：
  - `GET /dispatcher/download/:platform`、`GET /cli/download/:platform`，`:platform` 取 D1 的名单。`darwin-arm64` 两条路径的行为和现在逐字节相同。
  - 按 D3：200 带文件；或 302，`Location` 是 `<下载基址>/v<版本>/<文件名>`；两种响应都带 `X-Vibench-Sha256`、`X-Vibench-Version`（或 `X-Vibench-Cli-Version`）、`X-Vibench-Protocol`。
  - 名单之外的平台：404 `platform_unsupported`。名单里但本机没有、也不能跳转（本地构建，或这个版本的清单里没有）：404 `device_binary_missing`，message 说明是哪一种。
  - 不是 Web 和 Server 之间的接口，按现有做法不加 `API_VERSION`；实施时照 `apps/server/src/http/api-contract.ts` 的规则核对一次。
- **Server 配置**：
  - `VIBENCH_DEVICE_BINARIES_DIR`（目录下是 `<平台>/vibench-dispatcher`、`<平台>/vibench`）。安装版由启动器按当前版本设成 `<根目录>/device-binaries/<版本>`；目录不存在就是没有。
  - `VIBENCH_DEVICE_DOWNLOAD_BASE`，默认 `https://github.com/reorx/vibench/releases/download`。测试和发布演练用别的地址。
- **设备侧的三处下载**（安装脚本、Dispatcher 的 `downloadBinary`、命令行的 `update`）：按自己的平台请求；跟着一次跳转，只接受 HTTPS 的目标；版本、协议版本和 SHA-256 只认主机那一次响应里的，不认跳转之后的响应头。
- **设备安装脚本** `GET /dispatcher/install.sh`：按 `uname` 选平台；先用 HEAD 问一次主机，404 就在建目录之前退出并打印原因。Linux 分支：做 L6、L7 的检查，用 `sha256sum`，不查 macOS 版本。`--cli-only` 同样按平台。
- **Dispatcher**：`vibench-dispatcher service install` 在 Linux 上写 systemd 单元并启用。命令行参数不变。
- **主机管理命令**：只有 `vibench upgrade --from <包>` 变：包旁边有同版本的设备程序时，对 `devices.json` 核对后放进 `device-binaries/`。没有新命令、新参数、新配置键。
- **发布命令**（`deploy/release/cli.ts`）：`build`、`compile`、`package`、`verify` 默认带上名单里所有非主机平台的设备程序，输出在包旁边。稳定版各步骤把它们当作 Release 的文件。
- **编译脚本**：`apps/dispatcher`、`apps/cli` 的 `package.json` 各加 `build:linux-x64`、`build:linux-arm64`（输出到 `dist/<平台>/`）。现有 `build` 不变。
- **协议**：没有消息变化。Mac 设备上对 Server 可见的行为不变，`PROTOCOL_VERSION` 不加；实施时按 `kb/docs/reliability-checklist.md` 再核对一次。

### 风险与待定

1. **Linux 测试机的情况（2026-12-23 只读查看；机器和它的现状记在 `kb/confidential/local-operations.md`「Linux 设备的测试机」，公开快照不含）和它带来的四件事。** Ubuntu 24.04，x86_64，glibc 2.39，systemd 255；必需的系统工具都在，`/bin` 是指向 `/usr/bin` 的链接，能访问 GitHub。
   - **测试不改这台机器原有的状态。** 所以：不重启它，「开机不登录自动上线」只核对配置（linger 已开、服务已启用），不实测；测试时同时只跑一个会话；Agent 没有 sudo。
   - **要另建用户。** 用户已同意：新建一个专用的普通用户（没有 sudo），其余不改；测完把这个用户和 Vibench 的文件一起清掉。
   - **没装 Claude Code、Codex，也没有 mise、uv。** Claude Code 由用户自己在新用户下安装和登录：建好用户、能给出具体步骤时先交回去请用户做，不依赖它的部分继续。Claude 在那里要怎么连（写进那台设备的 `claude_proxy`）只有用户能定。
   - **走查用 SSH 反向转发。** 从测试机连开发主机上的 stack，不用装别的东西，测完就拆。要不要长期接到 live，功能用过之后再定。
2. **没有在 Linux 上运行过。** 下面几项靠读代码判断，第一个 Task 一开始就要在测试机上确认：Bun 的 `process.execve`（命令行自我更新后重新执行）、`/bin/kill` 对进程组的报错文字（代码按 `No such process`、`Operation not permitted` 匹配）、三家 Agent 在 Linux 上的登录状态怎么探测、L6 的依据。
3. **写死平台的下载必须先改再发任何非 `darwin-arm64` 的程序。** `apps/dispatcher/src/download.ts` 现在只会取 `darwin-arm64`：别的平台的 Dispatcher 第一次自动升级会把自己换成 Mac 的文件，之后起不来。Task 1 修掉它，Task 2 才开始往外发。
4. **设备的自动升级现在依赖 GitHub。** 连不上时设备停在旧版本、连不上主机（协议不同），直到网络恢复或人工重跑安装命令。设备页显示升级未完成。Mac 设备不受影响（仍从主机取）。
5. **rsync 选项的白名单。** Linux 设备经 SSH 闸门从 Mac 主设备拷文件时，Linux 的 rsync 发来的选项串和 macOS 的不一样，`ssh-gate.ts` 的白名单可能拒绝。走查里覆盖。
6. **进程身份换了算法（L2）和孤儿判断换了依据（L3）是这次最容易出错的两处。** 错了的后果是杀错进程或留下进程。各写规则测试，并在测试机上做「强制结束 Dispatcher」的实测。macOS 的路径不动。
7. **常驻（linger）不一定能由用户自己打开。** 打不开时设备在用户退出登录后掉线、开机不自启。安装时说清楚，设备页不专门显示。
8. **和「自带 SQLite」方案（`kb/plans/2026-12-22-bundled-sqlite.md`，已批准未排期）有交集。** 那份方案的路由写死了 `darwin-arm64`，并且要求加载的 SQLite 不是我们那份就不启动；Linux 上 Bun 的 SQLite 是静态链接的，换不了。谁后做谁适配：Linux 上那条检查要有例外，路由里的平台改成参数。
9. **稳定版是把 live 正在用的本地包提升上去的。** 所以设备程序必须每次构建都出、和主安装包放在一起留着，哈希才对得上包里的清单。`deploy_all.sh` 的构建多十秒左右；每个版本多约 470 MB 文件（两个平台、不压缩），live 上跟着版本目录清理。
10. **下载时限。** Dispatcher 是 111 MB（Mac 的 64 MB），自动升级的 45 秒时限要求约 2.5 MB/s、安装脚本的 120 秒要求约 0.9 MB/s，比 KI-150 记的更紧。Task 1 里按 KI-150 的处理方向改成「多久没收到数据」。
11. **Linux 上的 agy、Codex 没有把握。** agy 的登录信息在 Mac 上存钥匙串，Linux 上存哪里不清楚。走查以 Claude 为准；Codex、agy 能跑就写支持，不能跑的写进文档和 `kb/known-issues.md`。
12. **发布机验证不了 Linux 程序能不能跑。** 每个版本的保证是「同一份源码、测试通过、哈希对得上」。有长期接入的 Linux 设备时，发布核对表加「它自动升级了一次」。
13. **GitHub 的 Release 发布后不能改文件**：设备程序必须在发布那一步一起上传，漏了只能发下一个版本。发布的核对里加这一项。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- **编译**：`apps/dispatcher/package.json`、`apps/cli/package.json` 的 `build` 写死 `--target=bun-darwin-arm64`。`apps/e2e/src/cli.ts`、`apps/server/src/cli/sessions-real.ts` 里各有一处同样的编译命令。
- **Server 发文件**：`apps/server/src/http/app.ts` 只有 `/dispatcher/download/darwin-arm64`、`/cli/download/darwin-arm64` 两条；`dispatcher-download.ts`、`cli-download.ts` 经 `binary-download.ts` 的 `binaryResponse` 发 `config.dispatcherBinary`、`config.cliBinary`。`config.ts` 里 `update.channel` 来自 `VIBENCH_CHANNEL`，`version` 来自 `VIBENCH_VERSION`，`resourceDir` 来自 `VIBENCH_RESOURCE_DIR`（包的根目录是它的上一级）。
- **安装脚本**：`apps/server/src/http/dispatcher-install.ts` 的 `SCRIPT`：不是 `Darwin` + `arm64` 就退出，查 `sw_vers`，用 `shasum`，两处下载地址写死平台；校验值取响应头里最后一次出现的。
- **设备侧取文件**：`apps/dispatcher/src/download.ts` 的 `downloadBinary`（自动升级和闸门安装共用，45 秒时限）、`apps/cli/src/update.ts` 的 `download`，路径都写死，`fetch` 默认自动跟跳转。
- **后台服务**：`apps/dispatcher/src/service.ts` 的 `installService` 只会写 LaunchAgent 的 plist 和调 `launchctl`；`main.ts` 的 `service install` 调它。
- **进程**：`apps/dispatcher/src/orphans.ts` 用 `/bin/ps -o pid=,ppid=,pgid=,lstart=,time=,rss=,command=` 读进程表（`processTable`、`readProcessTable`、`startTimeOf`），`groupOf` 按 `startedAt` 相等认进程，`reapOrphans` 和 `commands/process.ts` 按 `ppid !== 1` 判断有人管，另有 herdr control 的同类判断。`agents/process-group.ts` 用 `/bin/kill` 发信号。
- **整机资源**：`apps/dispatcher/src/monitor.ts` 的 `readMachine` 调 `/usr/sbin/sysctl`、`/usr/bin/vm_stat`；程序不存在时 `Bun.spawn` 直接抛错，整个采样失败。
- **macOS 专有**：`privacy.ts` 的 `protectedLocations`；`permissions/`（探测用 `bun:ffi` 和系统框架）；`agents/priority.ts` 的 `taskpolicy`（`VIBENCH_PROCESS_TYPE` 没设就不走）；`herdr/pane-size.ts`；`boot.ts`（已按平台跳过）；`agents/releases.ts` 的 agy 清单只有 `darwin_*`；`agents/maintenance.ts` 认 Homebrew 和 npm 的安装位置。
- **根目录守卫**：`packages/home/src/index.ts` 的 `accountHome` 调 `/usr/bin/id -P`（macOS 才有）。
- **命令行**：`apps/cli/src/login.ts` 的凭据锁用 Darwin 的 `O_EXLOCK`；`main.ts` 自我更新后用 `process.execve` 重新执行；管理命令在 `src/admin/`，名单在 `src/admin/commands.ts`；`admin/download.ts` 从 `https://github.com/reorx/vibench/releases/download/v<版本>/` 取主安装包；`admin/upgrade.ts` 做升级。
- **发布**：`deploy/release/` 的 `manifest.ts`、`compile.ts`、`steps.ts`、`unsigned.ts`、`sign.ts`、`package.ts`、`verify.ts`、`candidate.ts`（`candidateFiles` 的 `uploads`）、`stable-steps.ts`；主机安装脚本 `install.sh` 拒绝非 Apple Silicon。
- **界面**：`apps/web/src/features/devices/` 的 `AddDeviceSheet.tsx`、`PermissionRows.tsx`、`ProcessPanel.tsx`，`apps/web/src/pages/DevicePage.tsx`（已显示 `os · arch`）。
- 逐项清点见 [笔记](../notes/2026-12-22-linux-device-inventory.md)。

### 逻辑变动

**Task 1：设备侧的程序能在 Linux 上运行，并按平台取文件**

- `packages/protocol`（单独提交）：导出 `DEVICE_PLATFORMS` 和 `devicePlatform(os, arch)`，名单外返回 undefined。
- `apps/dispatcher`：
  - `download.ts` 按 `devicePlatform` 拼路径，不认识的平台抛错、不下载；`redirect: 'manual'`，自己跟一次 HTTPS 跳转，头只读第一次响应的；时限改成按「多久没收到数据」。
  - `service.ts` 按平台分成 launchd 和 systemd 两个实现；systemd 的写单元文件（内容变了才重载）、`systemctl --user daemon-reload`、`enable --now` 或 `restart`、`loginctl enable-linger`。launchd 的实现原样。
  - 进程表抽成按平台的两个读法，返回同一个形状：macOS 仍是 `ps`，Linux 读 `/proc`（L2）。`orphans.ts`、`monitor.ts`、`commands/process.ts` 都经它。
  - 登记加可选的 Dispatcher 身份字段；「有没有人管」抽成一个函数，按 L3 分平台。herdr control 的同类判断不动（Linux 上不启用 herdr）。
  - `monitor.ts` 的 `readMachine` 按平台分（L4）；读不到某一项时那一项为 null，不让整个采样失败。
  - `privacy.ts` 非 macOS 返回空名单；`permission.*` 非 macOS 回 `capability_unavailable`；herdr、降优先级在非 macOS 不启用并各记一行日志。
  - `agents/releases.ts` 的 agy 清单加 `linux_amd64`、`linux_arm64`；`agents/maintenance.ts` 不认识的安装位置照现有的「不知道怎么更新」处理。
  - `ssh-gate.ts` 的 rsync 选项白名单按走查结果调整（风险 5）。
  - `package.json` 加两个 Linux 的 `build:` 脚本。
- `packages/home`：`accountHome` 在非 macOS 用系统用户库里的家目录（`os.userInfo()`）。
- `apps/cli`：`update.ts` 按平台、同样处理跳转；`login.ts` 的锁在 Linux 上换一种同样能互斥、进程被强杀后不会永久卡住的做法；D6 的拒绝放在 `main.ts` 分到管理命令之前；`package.json` 加两个 `build:` 脚本。
- `apps/server`：下载路由带平台参数；`dispatcher-download.ts`、`cli-download.ts` 按 D3 的三步解析（读包根目录的 `devices.json`，没有这个文件就没有第 2 步）；`config.ts` 加两个变量；`dispatcher-install.ts` 的脚本加平台选择、Linux 分支、跟跳转、校验值取第一次出现的；不向非 macOS 的设备发 `permission.*`。
- `apps/web`：`AddDeviceSheet.tsx` 的说明；设备页和检查清单里和 macOS 绑定的文字按 `device.os` 换；非 macOS 不渲染 `PermissionRows`；`ProcessPanel.tsx` 的内存说明按系统换、压力为空时显示没有数据。只用已有字段，不改接口。
- `apps/e2e`：编译命令行和 Dispatcher 的地方允许选平台，stack 能把一个目录当作 `VIBENCH_DEVICE_BINARIES_DIR`（给走查出 Linux 程序用）。
- 文档（同一个提交）：`kb/docs/multi-device.md` 加 Linux 一节和「设备要能访问 GitHub」，`kb/docs/dispatcher-internals.md`（服务、进程表、孤儿判断、整机资源的平台差异，风险 2 的实测结果），`kb/docs/dispatcher-protocol.md`（`permission.*` 在非 macOS），`kb/docs/server-api.md`（下载路由、跳转和安装脚本），`kb/docs/glossary.md`（设备的定义、平台、设备程序），`apps/dispatcher/AGENTS.md`（按平台分的模块和规则）。

**Task 2：发布流程出设备程序**

- `deploy/release`：`steps.ts` 的 `binaries` 多跑各平台的 `build:` 脚本；`compile.ts` 把它们放进未签名目录里自己的位置（不在主安装包的文件里）；`package.ts` 写 `devices.json`、把设备程序按 D2 的名字放到包旁边（Linux 的程序不签名，`sign.ts` 不动它们）；`verify.ts` 核对它们对得上 `devices.json`、是对应平台的可执行文件；`candidate.ts`、`stable-steps.ts` 把它们列入要上传和核对的文件；`install.sh` 改非 Apple Silicon 上的提示。自己留一份平台名单，加对照测试保证和 `@vibench/protocol` 的一致。
- `apps/cli/src/admin/upgrade.ts`（和它用到的 `package.ts`）：`--from <包>` 时把包旁边同版本的设备程序核对后放进 `device-binaries/<版本>/<平台>/`，清理旧版本目录的地方一并清；启动器给 Server 设 `VIBENCH_DEVICE_BINARIES_DIR`。`packages/home` 的布局加这个目录。
- `deploy_all.sh`：`--dry-run` 的计划里列出设备程序；确认构建输出目录里有它们。
- 文档：`kb/docs/deployment.md`（包的内容、Release 的文件、本地构建时设备程序怎么到 live、发布核对表），`README.md` 的系统要求，`kb/todo.md` 里 Linux 那条。官网常见问题和安装页在 `landing-design/`，按它自己的流程改。

### 实施步骤

两个开发 Task 按顺序做；每个 Task 自己验证、自己改文档。共用路径的归属写在括号里，后面的 Task 用前面的产物，不改它。

- [x] **1. Linux 上能运行、按平台取文件**（2026-12-23，T78）（拥有：`packages/protocol` 的平台名单、`apps/dispatcher/src` 的上述改动、`packages/home` 的 `accountHome`、`apps/cli` 的 `update.ts`、`login.ts`、`main.ts` 的拒绝、两个 `package.json` 的 `build:` 脚本、`apps/server/src/http/` 的下载和安装脚本、`apps/server/src/config.ts` 的两个变量、`apps/web` 的设备页文字、`apps/e2e` 的平台选项）。做完后：手工编出 Linux 程序放进一个目录，测试机就能用安装命令接入一套 `pnpm stack`，验收 2–4、6–9、11 成立（跳转这条路用本机的假下载地址验证）。这个 Task 最大，Linux 专有的风险都在这里。
- [x] **2. 发布流程出设备程序**（2026-12-23，T79）（拥有：`deploy/release/`、`deploy/test/`、`deploy_all.sh`、`apps/cli/src/admin/upgrade.ts` 的那一处、`packages/home` 的布局）。做完后：`node deploy/release/cli.ts build` 的输出目录里有主安装包和四个设备程序，主安装包里有 `devices.json`，`verify` 通过；用临时根目录装上本地包后，测试机能从它接入并跟着升级、回滚。验收 1、5、10。
- [ ] **3. 第一个带这个功能的稳定版发出后**（不是开发任务）：确认 GitHub Release 上有四个文件；找一台稳定版主机（或临时根目录装稳定版）让 Linux 设备经跳转安装一次。结果记到 Issue #175。测试机这一期不长期接到 live。
- [x] **4. Intel Mac 设备**（2026-12-23，T92）（Linux 做完后的小任务，用户已定）：平台名单加 `darwin-x64`；两个 `package.json` 加 `build:darwin-x64`；`deploy/release/sign.ts` 给 Intel 的两个程序签名（和主安装包同一个身份、同样的标识和选项；没有证书时临时重签，因为交叉编译出来的签名是失效的）；`verify` 在发布机上经 Rosetta 运行它们的 `--version`；安装脚本在 macOS 上按芯片选，并用 `sysctl.proc_translated` 排除 Rosetta 终端；文档写「试用」。然后请用户在 PR #2 上回复对方试装。
  - 2026-12-23 对着第 1、2 步合入后的 master 补充，开发 Task 按这几条做：
  - **签名在打包这一步，`devices.json` 记签名之后的内容。** 现在 `devices.json` 在编译时算好、打包时原样写进包里；Intel 的两个程序在打包时才签名，签完内容就变了，所以这两项的哈希和大小要在签名之后重算，放到包旁边的也是签过的那一份。Linux 的程序照旧不签、不变。
  - **`verify` 核对 Intel 程序的签名**和 `build.json` 记的一致（同一个身份、团队、标识和 Hardened Runtime，没有证书时是临时签名），文件头是 x86_64 的 Mach-O，内容和 `devices.json` 一致。这几项对不上，`verify` 失败，和 Linux 的程序对不上时一样。
  - **Intel 的程序没通过运行检查，这一版就不带它，发布照常继续**（用户 2026-12-23 在 Q123 定的）。做法：
    - **检查放在签名打包之前。** 自动发布（`.github/workflows/release.yml`）加一个任务，跑在 GitHub 的 Intel Mac 上，排在 `compile` 之后、`sign` 之前，预演和正式发布都跑。它取没签名的编译产物，用和正式签名相同的标识、Hardened Runtime 和 `entitlements.plist` 临时签名（和打包那一步同一段代码），然后运行两个程序的 `--version`，用临时根目录把 Dispatcher 启动到建好设备库再正常结束。它读不到证书，不能写仓库。`sign` 任务仍然不运行包里的程序。
    - **没通过就在打包时去掉 `darwin-x64`**：打包多一个选项，去掉后主安装包的 `devices.json`、包旁边的文件、Release 的附件和 `SHA256SUMS` 里都没有它。后面各步本来就按 `devices.json` 列的平台核对，不用改。预演也一样，所以「去掉」这条路在预演里走得到。
    - **这个任务只记录，不让整次运行失败**：检查失败或运行超时都算没通过。批准前的摘要写明「这一版没有 Intel Mac 的设备程序」、原因，以及后果：这一版的主机装不了新的 Intel Mac 设备，已经接入的在协议版本变了之后会离线，直到主机升到带 Intel 程序的版本。`pnpm release watch` 不因为它停下。
    - **GitHub 没分到 Intel 机器**（任务被取消）不算没通过，照现有的做法整次重跑：`sign` 本来就跑在 Intel 的机器上，没有多出新的依赖。
    - **本机构建和本机整条发布同一条规则**：打包之前经 Rosetta 做同样的检查，没通过就去掉 `darwin-x64` 并打印醒目的提示，不停下；本机既不是 Intel 也没有 Rosetta 时照常带上，并写明没有运行。
    - **打包之后不再因为 Intel 的程序运行不了而拦住。** `verify` 在有 Rosetta 时运行正式签名的两个程序的 `--version`，结果只记录：没通过或没有运行都写进输出和批准前的摘要，由批准的人决定。原因是这时包里已经列了 Intel，要去掉只能重新打包、重跑试装。
    - **查得到和查不到的**：x86_64 的程序在真的 Intel 芯片上能不能运行、Hardened Runtime 下能不能启动，临时签名的那一份查得到（编译出来的内容相同，签名选项相同）。正式签名的那一份在真的 Intel 芯片上没有运行过，只核对签名、经 Rosetta 运行。
  - **两个安装脚本都认 Rosetta 终端。** Apple Silicon 的 Mac 在 Rosetta 终端里 `uname -m` 也是 x86_64：设备的安装脚本和主机的 `install.sh` 都先看 `sysctl.proc_translated`，是 1 就按 Apple Silicon 走。真的 Intel Mac 上，设备的脚本装 `darwin-x64`，`install.sh` 说「只能作为设备接入」（和 Linux 上同一句）。
  - **开发主机上经 Rosetta 走一遍**：一套 `pnpm stack` 分发 Intel 的程序，临时根目录、前台运行，不执行 `service install`（开发主机的后台服务是 live 的）。走配对、会话、协议版本变化后的自动换新。launchd、隐私授权在升级后是否保留、真实的 Intel 芯片上的会话，留给 PR #2 的作者试装。

### 第 1 步的实施记录

2026-12-23，T78。和上文不同的地方：

- **L2、L3**：登记里的 `startedAt` 仍是 ISO 时间（协议要求这个形状，也给人看），L2 的身份放在新的可选字段 `birth`，另有 `seenTicks`。上文写的是 `startedAt` 直接存身份串。
- **`accountHome`** 在 Linux 上用 `getent passwd`，没有用 `os.userInfo()`：根目录的守卫要的是系统用户库里的家目录，不能跟着 `HOME` 变。
- **跳转**最多跟 5 次，不是 1 次：GitHub 的 Release 文件本身还会再跳转一次。每一跳都只接受 HTTPS（本机回环除外）。
- **systemd**：每次都 `daemon-reload`、`enable`、`restart`，不用 `enable --now`（它不重启已经在运行的旧进程）；单元里多了 `OOMPolicy=continue`，否则某个 Agent 的命令被内核按内存不足杀掉时，整个服务会停。
- **下载时限**：安装脚本（Mac 也一样）和 Dispatcher 改成 30 秒没数据才放弃；命令行在会话里自我更新仍限 120 秒，因为 Agent 的命令在等它（KI-150）。
- **多做的一处**：检查清单的「远程登录」在 Linux 上按 sshd 配置的端口探测：sshd 不在默认端口时，按 22 探测会误报没有开启。
- **安装脚本的顺序**（Mac 也一样）：两个程序都下载并核对过才放进根目录，原来是装好一个再下另一个。

测试机上走过的（Ubuntu 24.04，x86_64，普通用户）：

| 验收 | 结果 |
|---|---|
| 2 安装、上线 | 通过。主机自己发文件、跳转到别处下载两条路都走过；后一条用本机的假发布地址，**没有连过真的 GitHub Release** |
| 3 会话 | 用替身的 codex：开始、追加消息、打断、重启后恢复都通过。真实的 Agent 没有跑 |
| 4 `kill -9` | 通过，两次。约 11 秒后重新在线，留下的 Agent 进程组被收掉，Agent 放到后台的命令还在 |
| 5 自动升级 | 通过。协议 51 → 52 → 51，升和降都自己换；经跳转也换过一次，命令行同样 |
| 6 文件不对 | 通过。安装拒绝且什么都没装，已装好的保留旧程序并退避 10 分钟 |
| 7 拒绝安装 | 没有 systemd 用户服务时拒绝，实测通过。root 和 musl 只有自动测试 |
| 8 设备页 | 通过 |
| 9 主机命令 | 通过，都以退出码 1 拒绝 |

- 测完已删掉临时用户和它的文件。第 2 步的发布验证要用测试机时，照 [stack](../docs/stack.md#接入一台-linux-设备) 的「临时用户」重建。
- Mac 回归：同一套 stack 上用真实的 Claude（Sonnet）走了启动、回合进行和结束、工作中重启自动恢复，再强杀 Dispatcher，留下的进程组被收掉；`check-transcripts` 全部通过。
- 仓库授权用一个临时的 sshd 走（独立的主机密钥和授权文件），没有动开发主机的 `authorized_keys`。`device.check` 的 SSH 和仓库、clone、推送、rsync 都通过（风险 5 没有出现），撤销后授权行消失。
- 风险 2 的几项：`process.execve` 和 `/bin/kill` 的报错文字在 Linux 上和代码的假设一致；三家 Agent 的登录探测、L6 的依据（Claude Code 在 root 下拒绝跳过权限确认）没有核实。

### 第 2 步的实施记录

2026-12-23，T79。做法和用法在[部署说明](../docs/deployment.md#设备程序)，这里只记和上文不同的地方和实测结果。

- **第一次升级带不上设备程序**：升级由旧的 `vibench` 执行，它不认识包旁边的文件。`install.sh --package` 装的主机也没有。做法见部署说明。
- **旧提交**：平台取自那个提交的 `build:<平台>` 脚本，没有就不出设备程序，急修从旧来源打包时照常。
- **切 app 站时的核对**改成「附件和 `SHA256SUMS` 列的一致」，不写死个数，有没有设备程序的版本都能用。
- **`install.sh` 在 Intel 的 Mac 上**不说「只能作为设备接入」，因为 Intel 的 Mac 现在也不能当设备；Linux 上照上文。
- **多改的一处**：`vibench uninstall` 一起删 `device-binaries/`，不然卸载后会留下几百 MB。
- **没有改的一处**：设备页的磁盘占用把 `device-binaries/` 算进「其他」。单列要改 Web 与 Server 的接口。

| 验收 | 结果 |
|---|---|
| 1 主安装包不变大 | 通过。gzip 93 MB，和 1.2.10 相同，只多 649 字节的 `devices.json` |
| 5 跟着主机升级、回滚 | 通过。临时根目录装的主机从协议 51 升到 52，约 15 秒后测试机上的设备自己换好并重新在线；回滚后同样换回 |
| 10 每次都出两个平台的程序 | 真实编译四个程序，`verify` 通过，连同主包共 22–24 秒。上传到 GitHub 只在替身上走过 |

- 稳定版的跳转用真实包里的 `devices.json`、测试机自己的文件服务器走了一次安装。**没有连过真的 GitHub Release**，留给第 3 步。
- 临时主机的后台服务用替身 `launchctl` 起，因为真实的 launchd 里 `com.vibench.server` 是 live 的。两次测试包都没有签名。

### 第 4 步的实施记录

2026-12-23，T92。做法和用法在[部署说明](../docs/deployment.md#设备程序)和[多设备说明](../docs/multi-device.md#intel-mac-设备试用)，这里只记和上文不同或上文没写的地方，和实测结果。

- **`intel` 任务里只有试运行那一步允许失败**，任务本身照样通过，结果经输出 `without`、`reason` 交给后面。整个任务失败只剩一种意思：没试成（分不到机器、下载产物失败），和别的任务一样重跑。
- **预演的包在 `intel` 任务里打**：这时有没有 Intel 已经定了，这个任务又没有证书。
- **系统授权的探测**在 `intel` 任务里也跑一次，没有结果只打一条警告，不算没通过：没人登录的机器上 macOS 给不给回答，和程序好坏无关。
- **`verify` 分开报两组程序**：包里两个的 `--version` 不对照旧失败；Intel 两个的结果只写进 `intel`，并存进候选目录的 `candidate.json`，供批准前的摘要用。
- **`deploy_all.sh`** 也改了：平台名单多认 `build:darwin-*`，构建说了不带的平台不算少。
- **命令行自我更新在 Rosetta 下总是失败**：它只给新文件 10 秒回答 `--version`，Rosetta 第一次翻译要约 20 秒。真的 Intel 芯片不翻译，所以没有改时限。

真实构建和检查（本机，没有证书和用 Developer ID 各一次）：

| 查什么 | 结果 |
|---|---|
| 主安装包 | gzip 93 MB，和之前相同，`devices.json` 从 649 变成 954 字节 |
| Intel 的两个程序 | Dispatcher 101 MB，命令行 115 MB，x86_64，签名者、标识、Hardened Runtime 和包里的两个一致，经 Rosetta 都报出版本号 |
| 同一个提交编译两次 | 六个设备程序逐字节相同（ad-hoc 签名） |
| `intel` 任务的命令 | 在只有 `deploy/` 的稀疏检出里运行，21 秒通过；加 `--without darwin-x64` 打的包只有四个 Linux 程序，`verify` 通过。**没有在 GitHub 上跑过** |

经 Rosetta 走的一遍（`pnpm stack up --intel-mac`，临时根目录，前台运行，真实的 Claude Sonnet）：

| 查什么 | 结果 |
|---|---|
| 安装和配对 | 通过。用的是真的安装脚本，只去掉装后台服务的一行。设备页显示芯片是 x64 |
| 会话 | 启动、运行命令、回合结束、打断都通过 |
| 工作中停掉 Dispatcher 再启动 | 通过，自己恢复并做完，`check-transcripts` 全部通过 |
| 协议版本变化后换新 | 通过。主机恢复 4 秒后设备自己换好并重新在线，换上的文件和主机发的 SHA-256 相同 |
| 命令行自我更新 | 用临时放宽时限的版本走通 |

**没有做的**：真的 Intel 芯片上的安装和会话、launchd 后台服务、升级后系统授权是否保留、经 GitHub Release 的下载。前三项等 PR #2 的作者试装，最后一项和第 3 步一起做。

### 测试与验证

自动测试（先写，见过失败；都在 macOS 上能跑，Linux 专有的逻辑用样本数据）：

- 平台名单：`devicePlatform` 的几个例子；`deploy/release` 的名单和 `@vibench/protocol` 的一致（对照测试）。
- Linux 进程表：用几份真实的 `/proc/<pid>/stat`、`cmdline` 样本（含命令名带空格和括号的）解析出和 `ps` 读法同样形状的行；身份在样本的开机时间改变一秒后不变（规则测试，固定种子）。
- 孤儿判断：登记的 Dispatcher 还在时不动、不在时收、没有字段的旧登记按旧规则；macOS 的现有用例原样通过。
- systemd 服务：单元文件内容；假的 `systemctl`、`loginctl` 下的首次安装、内容没变、内容变了、linger 失败不算失败。launchd 的现有用例原样通过。
- `readMachine`：`/proc/meminfo` 样本；缺一项时那一项为 null、其余照常。
- Server（`apps/server/test/binary-download.test.ts`、`cli-install.test.ts`、`device-entry.test.ts`）：`darwin-arm64` 的响应和改动前相同；别的平台本机有文件时发出；本机没有、稳定版、清单里有时 302 且头齐全；本地构建时 404 `device_binary_missing`；名单外 404 `platform_unsupported`；安装脚本在假的 `uname` 下选对平台，root、没有 systemd 用户服务、主机回 404 时在建目录之前退出；跳转后的响应里带了假的校验值头时仍按主机给的核对；不向 `os` 不是 `darwin` 的设备发 `permission.*`。
- Dispatcher、命令行的下载（`apps/dispatcher/test/`、`apps/cli/test/update.test.ts`）：按平台拼路径；跟一次跳转；跳转目标不是 HTTPS 时拒绝（本机回环的测试地址除外）；跳转后的内容和主机给的 SHA-256 不符时不替换；非 `darwin-arm64` 上主机命令被拒绝（注入平台）。
- 发布（`deploy/test/release.test.ts`、`stable.test.ts`）：假步骤下产物里有设备程序和 `devices.json`；`verify` 在设备程序被改一个字节时失败；提升后设备程序的内容不变；上传清单里有它们。`apps/cli/test/admin/`：`upgrade --from` 带上旁边的设备程序、哈希不符时拒绝且什么都没改、旁边没有时照常升级；回滚后上一个版本的还在。
- 收尾命令：`pnpm test:remote unit --changed`，改了核心页面的跑 `pnpm test:remote stories`，改了 `deploy/` 的单独在本机跑 `pnpm test:deploy`，根目录 `pnpm typecheck`。按 `kb/docs/reliability-checklist.md` 对一遍。

Linux 测试机上的实测（Task 1；机器上的安排见风险 1）：

- 开头先做风险 2 的几项确认，结果写进 `kb/docs/dispatcher-internals.md`。
- 开发主机上起 `pnpm stack`（Claude 用 Sonnet），用 SSH 反向转发把 stack 的 Server 端口带到测试机上，不装 Tailscale，不改 `tailscale serve`，不动 dev 和 live。测试机上用临时的 `VIBENCH_HOME`。
- 用安装命令接入，按 `kb/docs/verification-steps.md` 走第 1、3、4–8 步（登录、加仓库、建 Issue、回合进行和结束、追加消息、打断）、第 9 步（工作中重启 Dispatcher 自动恢复）、第 17 步（强制结束 Dispatcher）。项目登记在测试机上。同时只跑一个会话。
- Linux 专有的：`kill -9` Dispatcher 后服务自己起来、留下的 Agent 进程组被收掉、Agent 放到后台的一条命令还在；让 stack 的 Server 把协议版本加一后重启，确认 Dispatcher 自己换成新文件并重连；授权这台设备访问开发主机上的一个测试仓库，`device.check` 的 SSH 和仓库两项通过（覆盖风险 5，先备份本机的 `authorized_keys`，测完撤销并比对）；linger 已开、服务已启用（不重启机器）。
- 另用 Apple Silicon 的程序在同一套 stack 上走第 4–6、9 步，确认没有回归。
- 测完停掉并删除测试机上的用户服务和临时根目录，核对没有残留进程，核对那台机器原有的服务都还在运行。

发布验证（Task 2）：在本机用 `--out` 到临时目录构建本地包，`verify` 通过；用临时根目录（不动 `~/.vibench`）装上、升级到第二个本地包、回滚，各一次，测试机跟着换版本。跳转这条路用 `VIBENCH_DEVICE_DOWNLOAD_BASE` 指向本机临时起的文件服务，把渠道设成稳定版走一遍。

稳定版上的确认：实施步骤 3。
