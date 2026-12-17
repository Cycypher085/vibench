---
created: 2026-11-16
tags:
  - privacy
  - tcc
  - macos
  - install
  - dispatcher
  - cli
  - device-checks
---

# 安装版的隐私授权：主动提示用户去点授权框，并在真实环境里验证

> **状态：未开工，等条件。** 剩下的工作要多台机器联动，还要有人在 Orbit 或 Atlas 的屏幕前（或开着屏幕共享），现在没有条件。「风险与待定」里的 (a)–(f) 六个点用户都还没定，正文里凡是依赖它们的地方都标了「取决于待定 x」。
>
> 这份 plan 接替 `kb/known-issues.md` 原来的 KI-123（2026-11-16 删除）。KI-123 的现状、证据和没验证的事都搬进来了，不用再回去找那个条目。盘点报告 `tmp/2026-11-16-ki-batch/kib-tcc-explore.md` 不进 git，要点都在本文。

## PRD

### 背景

macOS 有隐私授权（TCC）：一个程序第一次读 iCloud 云盘、文稿、桌面、下载、外接盘里的文件时，系统弹框问用户允不允许。框没人点之前，读文件的那一步一直挂着，既不成功也不报错。

安装版的 Vibench 由 launchd 在后台运行，claude、codex 是 Dispatcher 起的，授权算在 `vibench` 这个程序名下。点过一次「允许」以后，同一个签名团队的升级不会再问；第一次必须有人点，这一点 macOS 不给绕。

会被卡住的情形：

- **新机器装完就走开，或经 ssh 远程装**：Dispatcher 一连上，Server 就去读 Agent 的模型目录，claude、codex 启动时读自己的配置。配置在受保护的位置里，框当场就弹出来，可是 setup 不提，用户也不知道。
- **Agent 的配置链接到 iCloud 云盘**（作者自己就是这样）：2026-11-14 Atlas 切到安装版的当晚，框弹出来时 Atlas 锁着屏，没人点，之后所有项目读模型都卡满 25 秒，Web 上显示「设备离线或目录已过期」。用户人在外面，只能临时改成在终端里前台跑 Dispatcher，第二天回到 Atlas 前点了允许才恢复。
- **项目放在文稿、桌面里，或在外接盘上**：第一次在这个项目上启动 Issue 时卡住。

已经做到的：**卡住时的报错看得懂了。** Web 上会说「Atlas 在等你允许 vibench 访问「iCloud 云盘」」，告诉用户到 Mac 屏幕前（或用屏幕共享）点「允许」，弹框不见了就去系统设置里打开；读模型约 25 秒报出来，工作目录和仓库约 3 秒报出来。

还缺两样，就是这份 plan 要补的：

1. **主动提示**：没有人在该点的时候告诉用户「现在去点」。setup 不提也不等，设备页的检查清单里没有这一项，`vibench status` 也不显示。
2. **真实环境的验证**：这一整套从没在一台真的没授权的 launchd 主机上跑过。新的报错在 live 上一次都没出现过（修复上线时 Atlas 已经点过允许）；完全磁盘访问权限能不能一次免掉所有的框不知道；外接盘没试过。

### 目标

- 装机时，用户被明确告知「Mac 上弹了框，去点允许」，并且能看到点成了没有。
- 之后任何时候，设备页和 `vibench status` 都能看到这台设备每个受保护位置的授权状态和补救办法。
- 在一台真的没授权的主机上把整条路径走一遍：弹框的时机和文字、报错、提示、授权归属都和预期一致，结果写进部署文档。

### 功能与交互

**1. 真机实测（T0，用户看不到变化）**

在 Orbit 上造一个没授权的环境（怎么造取决于待定 a），按现有流程装一遍、用一遍，记下：框在什么时候弹、写的是什么；不点时 Web 上的报错；点了以后能不能恢复；拒绝以后的报错；文稿、桌面、外接盘里的项目；完全磁盘访问权限能不能免掉这些框。要有人在 Orbit 屏幕前或开屏幕共享。实测结果决定后面几步的细节。

**2. 设备检查里的「隐私授权」（T1）**

- 设备页的检查清单多出「隐私授权」条目，每个受保护的位置一条，比如「隐私授权：iCloud 云盘」。只列这台设备真会碰到的位置：Agent 的配置链接进去的，本机项目所在的（项目路径算不算取决于待定 b）。一个都碰不到时不出现。
- 每条有三种样子：
  - **已允许**：通过。说明里照样写出是哪些东西在里面（「~/.claude/settings.json 在 iCloud 云盘里」），让用户知道这台设备依赖这项授权。
  - **在等授权**：未通过，办法是「到这台 Mac 屏幕前（或用屏幕共享）在弹框上点允许；弹框不见了，就去 系统设置 → 隐私与安全性 → 文件与文件夹 → vibench 打开这一项」，然后点「重新检查」。
  - **被拒绝**：未通过，办法是去系统设置里打开这一项，然后点「重新检查」。
- 什么时候检查：和其他检查项一样，设备每次连上和用户点「重新检查」时（每次连上都查取决于待定 b）。外接盘没插着时这一条不出现，不算问题。
- 授权没给时设备算不算「未就绪」、挡不挡启动：取决于待定 c。不算的话，启动照旧由现在的报错拦住。

**3. setup 等授权，status 显示授权（T2）**

- `vibench setup` 第 3 步 Dispatcher「在线」之后查一次授权：
  - 一个受保护位置都不碰：打一行「Agent 配置和项目都不在受保护的位置，不需要授权」，往下走。
  - 都已允许：逐项打「已允许」，往下走。
  - 有在等的：说清楚「这台 Mac 上应该弹出了 vibench 想访问 iCloud 云盘的框，请到屏幕前（或用屏幕共享）点允许」，然后等用户：点完按回车再查一次，输入 s 跳过。用 `--yes` 跑、或者没有终端可问时不等，打印提示后往下走。
  - 有被拒绝的：说怎么去系统设置里打开，往下走。
  - 跳过或没等到时，告诉用户以后去哪看（`vibench status`、设备页），setup 照常成功结束，不因为授权失败。
- 第 5 步在终端里查 Claude、Codex 是否登录，那一步弹的框算在终端名下，可能和 vibench 的框接连出现（T0 确认）。确认会出现的话，setup 在第 5 步前说一句这两个框的区别。
- `vibench status` 的「要处理」里，本机每个没给的授权一行，带做法和检查时间。子设备的授权在设备页看。

**4. 完全磁盘访问权限的引导（T3）**

做不做、怎么做取决于 T0 的结果和待定 d。做的话是一个用户自己选的入口（`vibench privacy` 或 setup 里默认「否」的一问）：打开系统设置的「完全磁盘访问权限」页面，在访达里选中 `vibench`，提醒隐藏目录要按 Cmd-Shift-G。文字要讲明代价：打开以后所有会话都能读这台 Mac 上的全部文件，包括邮件、信息和 Safari 的数据。

**5. 设备级推送（T4）**

做不做取决于待定 e，建议先不做。做的话：某台设备开始等授权时，手机收到一条「Atlas 在等你点授权框」，同一段等待只推一次。

**6. 读模型时更快报出（T5）**

Agent 的配置在受保护位置、上次检查没有通过时，「刷新模型目录」约 3 秒就报出「在等授权」，不再等满 25 秒。用户看到的文字不变。

### 不做的事

- 不绕过系统授权：不改 TCC 的数据库，不用 `tccutil` 替用户授权，不做 MDM 描述文件（只有企业版经 MDM 下发才可能用上，以后再说）。
- 不默认打开完全磁盘访问权限，也不在 setup 的默认流程里推它。
- 不在终端里替 Dispatcher 探：在终端里读，授权会算到终端名下，launchd 下的 vibench 还是没有。
- 不改已经上线的报错文字和错误码。
- 不处理旧形态（`pnpm live`、process-compose 开机自启）的授权：旧形态只供回退，从终端起，授权跟终端走。
- 不预先下载 iCloud 里只剩占位的文件（误报的风险记在「风险与待定」）。
- 不替作者挪 `~/.claude`、`~/.codex` 的配置（待定 f，用户自己的事）。

### 验收标准

- [ ] **T0**：Orbit 上没授权的环境里走完一遍，以下每项都有记录（截图或日志）：框弹出的时间和原文；不点时 Web 上模型目录和启动的提示（带设备名、位置）；点允许后「刷新模型目录」恢复；拒绝后显示「没有访问…的权限」；文稿或桌面里的项目启动时约 3 秒报出；外接盘项目报出的位置名；完全磁盘访问权限能不能免掉 iCloud 云盘、文稿、桌面、外接盘的框。结果写进部署文档。
- [ ] **T1**：Agent 配置链接到 iCloud 且已允许的设备，检查清单里有一条通过的「隐私授权：iCloud 云盘」，说明里写出配置文件；在等授权时这一条未通过、带做法；拒绝时未通过、带做法；什么都不碰的设备上不出现；点「重新检查」后状态跟着变；外接盘没插着时不出现。旧版本的 Dispatcher 连上新 Server 时不报错，只是没有这一项。
- [ ] **T2**：有在等的授权时，setup 提示去点并等回车，点完回车后打印「已允许」继续；输入 s 或用 `--yes` 时不等，打印以后去哪看，setup 成功结束；什么都不碰时一行带过。`vibench status` 的「要处理」列出本机没给的授权。
- [ ] **T3**（如果做）：入口能打开系统设置的对应页面并在访达里选中 `vibench`，文字写明代价。
- [ ] **T4**（如果做）：设备开始等授权时手机收到一条推送，同一段等待不重复。
- [ ] **T5**：配置在 iCloud 且没点允许时，「刷新模型目录」约 3 秒报出在等授权；已允许的设备读模型的时间不变。

## Tech Design

### 现状

#### 授权记在谁名下（实测）

- **责任进程是 launchd 任务的主程序** `~/.vibench/bin/vibench`（`service-run` 值守进程，签名标识 `dev.vibench.cli`）。真正去读文件的可能是 codex、git，授权仍记在责任进程名下。`vibench-dispatcher` 不是责任进程。
- **按程序的身份认**：Atlas 的日志里 `kTCCCodeIdentityIdentifier` 是 `bin/vibench` 的路径（IdentifierType 1），带 designated requirement（标识 + 团队 EXAMPLE123）。所以同一路径、同标识同团队的新版本沿用授权；换团队就全部失效；另一个账号下的安装路径不同，等于另一个程序。
- **升级保留授权**：P3a 在 Orbit 上实测（升到 0.17.2 后文稿、桌面、iCloud 云盘直接是 `Allowed (User Consent)`）；2026-11-15 Atlas 两次日常发布也实测（第一次升级后 Dispatcher 起来时申请过一次 iCloud，按已有授权放行；第二次连请求都没有）。换团队的包被 `vibench upgrade` 拒绝（`0ed2a209`，`apps/cli/src/admin/signature.ts`，部署文档「签名核对」）。
- **在终端里探无效**：同样的环境变量在终端里跑 claude、codex 都成功，授权算在终端名下；放进 launchd 任务就卡（ri-p3-admin1 实测 3）。
- **请求的顺序**（Orbit 2026-11-13 23:24，codex 读链接到 iCloud 的 `~/.codex/config.toml`）：sandboxd 先同步问 `kTCCServiceSystemPolicyAllFiles`，得到 `Denied (Service Policy)`（只是查询，不弹框，每次都这样）；再按路径解析出 File Provider 域 `com.apple.CloudDocs.iCloudDriveFileProvider/…`，发 `TCCAccessRequestIndirect`、服务 `kTCCServiceFileProviderDomain`，这一个弹框。文稿是 `kTCCServiceSystemPolicyDocumentsFolder`，桌面是 `kTCCServiceSystemPolicyDesktopFolder`，从 `Unknown` 到用户点了以后的 `Allowed (User Consent)` 约 3 秒。
- **Atlas 2026-11-14 卡住的那次**：`~/.claude` 下的 `settings.json`、`CLAUDE.md`、`agents`、`commands`、`hooks`、`projects` 和 `~/.codex/config.toml` 都是指向 iCloud 云盘的符号链接；每次失败日志里都有 sandboxd 代 `bin/vibench` 发的 `TCCAccessRequestIndirect`（`kTCCIndirectObjectFileProviderDomainID = com.apple.CloudDocs.iCloudDrive`），tccd 一直没回；屏幕锁着（`CGSSessionScreenIsLocked = true`）；TCC 库里没有 `bin/vibench` 的任何记录。旧形态从终端起，授权算在终端那边，所以以前没碰到。Atlas 的屏幕共享开着，tailnet 上 `100.64.0.1:5900` 能连。

#### 已经落地的代码

| 提交 | 模块 | 内容 | live（`6a5dbed2`）上有没有 |
|---|---|---|---|
| `c38210e5` | protocol | `ERROR_CODES` 加 `privacy_pending`、`privacy_denied`（`packages/protocol/src/common.ts`），带示例消息。补已知取值不升版本；协议现在是 v18，那是 `e7230ece` 的进程登记，和这里无关 | 有 |
| `9a96d2ba` | dispatcher | `apps/dispatcher/src/privacy.ts`：`protectedLocations`（iCloud 云盘、`~/Library/CloudStorage`、桌面、文稿、下载、`/Volumes`）、`agentEntries`（Claude 的配置目录和 `~/.claude.json`，Codex 的 `CODEX_HOME`）、`protectedTargets`（只在受保护位置外 lstat/readlink）、`probeAccess`（子进程 `/bin/sh` → `ls` 或 `head -c 1`，3 秒不答就 SIGKILL）、`privacyFailure`、`assertReachable`、`withDeadline`（inspect 和打开 Agent 各 25 秒，到期前 5 秒开始探）。`session.start` 的工作目录（`session-manager.ts:57-60`）和 `project.validate/status`、`worktree.*` 的仓库路径（`dispatcher.ts:347-349`）先探再动。只读 git 走 `gitQuery`，20 秒时限。未分类的错误不带堆栈 | 有 |
| `b8e61f79` | http | `ProtocolError` 的注释 | 有 |
| `10ba7604` | server | `privacy_*` 回 409（`errors.ts`）；启动时遇到 `privacy_*` 不回退到上次的答复（`agent-selection.ts` 的 `UNANSWERED` 不含它们）；离线时模型目录带 `dispatcher_offline`；`internal_error` 去掉 detail。API 45 | 有 |
| `09dbee03`、`912e7189` | web | `lib/selection-problem.ts`、`lib/device-error.ts`：按错误码给标题和做法（含「或用屏幕共享」，位置翻成中文）；添加项目、改成 worktree、合并、worktree 卡片、自动恢复失败、看板和「立即开始」都覆盖到；故事 `PrivacyPending` | 有 |
| `55765378`、`14dc9e4c` | http、server、web | 几处报错补设备名；`resume_needed` 的 Web Push 带设备名和 Agent。API 50 | **没有**（live 是 API 47） |
| `0ed2a209` | cli | `vibench upgrade` 拒绝签名团队不同或没签名的包 | 有 |

核对办法：`git merge-base --is-ancestor <提交> 6a5dbed2`；live 的构建看 `~/.vibench/bin/vibench status`（只读）。live 的 `~/.vibench/logs/dispatcher.log` 里 `privacy_` 一次都没出现过（2026-11-16 查）。

实现规则和测试写法在 `kb/docs/dispatcher-internals.md`「隐私授权与期限」，协议上的说法在 `kb/docs/dispatcher-protocol.md`「隐私授权的错误码」，运维结论在 `kb/docs/deployment.md`「后台服务」的「隐私权限（实测）」。

#### 弹框其实在连上时就出现了

`apps/server/src/runtime.ts:142-147`：Dispatcher 连上（`onReady`）后，Server 先 `deviceAccess.onReady`，再 `deviceChecks.run(deviceId)`。`apps/server/src/domain/device-checks.ts` 的 `run()` 发 `device.check`，存下结果后 `await this.directory.list(deviceId, true)`（第 79 行）刷新两个 Agent 的模型目录，也就是对 claude、codex 各发一次 `agent.inspect`。Agent 启动就读配置，所以 setup 第 3 步打印「在线」时，框已经弹了，而且记在 launchd 任务名下，归属是对的。

这次 inspect 卡住时，25 秒后报 `privacy_pending`，但这个错误哪里都没存：`AgentDirectory.query` 失败时不写缓存（`agent-directory.ts`），`run()` 也不看 `list()` 的返回值，只有 Server 日志里一条 `agent check failed`。CLI 和设备页都看不到。

#### 还没有的

- **设备检查**：`apps/dispatcher/src/commands/checks.ts` 只查 git、rsync、mise、uv、Git 身份、Claude 代理、22 端口和主设备 SSH。Server 的 `present()` 只显示 `fixes` 里前 7 项（`Object.keys(fixes).slice(0, 7)`）和 `master:*`，Dispatcher 报了别的 id 也会被丢掉。`readiness()` 主设备只看在线和 Agent，子设备再看工具和主设备连通；只有子设备启动时 `sub-device.ts` 的 `assertReady` 会因此拒绝。
- **CLI**：`setup.ts`、`status.ts`、`unattended.ts` 没有一处提隐私授权。`setup` 第 4 步说「无人值守还要满足的条件见 vibench status」，`status` 的「要处理」只有 `unattended.ts` 的几项。CLI 经 owner socket（`<根目录>/relay/control.sock`，`apps/cli/src/admin/owner.ts`）只用 `pair_code` 和 `server_status` 两个命令；`server_status` 每台设备带 `readiness`，`status` 把它打出来。
- **推送**：Server 没有在看到 `privacy_*` 时推送的地方。间接有一条：自动恢复或排队准入被授权挡住时变成 `resume_needed`/`queue_failed` 关注，照常推送；推送里写明原因的说法在 `14dc9e4c`，还没上 live。
- **Web**：检查清单 `apps/web/src/features/devices/CheckList.tsx` 按 `title`、`detail`、`fix` 通用显示，`fix` 含中文时显示成文字（`lib/devices.ts` 的 `fixIsCommand`）。新加的检查项 Web 不用改。

#### 没验证的事

- 新错误码从没在真实的 TCC 下出现过；单元测试用的是假探针。
- 探针的子进程（`/bin/sh` → `/bin/ls`、`head`）能不能触发同一个框、归属是不是 `bin/vibench`。推测是：Orbit 上 git、codex 的请求都记在 `dev.vibench.cli` 名下。
- 探针 3 秒后被 SIGKILL，框还在不在；隔一会儿再探，会不会再弹一个。T1、T2 的设计依赖这一点。
- 完全磁盘访问权限能不能免掉 iCloud 云盘那一项（`kTCCServiceFileProviderDomain`）。有一条间接证据：sandboxd 每次先问 `AllFiles`，被拒才去问 `FileProviderDomain`，所以 `AllFiles` 允许时可能就不再问了。推测。桌面、文稿、下载、外接盘归它管，把握大。
- 外接盘（`/Volumes/Backup`）在安装版上没试过；它对应 `kTCCServiceSystemPolicyRemovableVolumes` 还是网络卷，和 iCloud 是两回事（推测）。
- 「文件与文件夹」里那条 `vibench-dispatcher` 从哪来：日志里只看到 `dev.vibench.cli` 的请求。
- setup 第 5 步在终端里跑 `claude auth status`、`codex login status`（`setup.ts` 的 `agentChecks`），授权算在终端名下。终端没有 iCloud 权限而配置在 iCloud 里时，新机器上可能先后出现两个框（一个问 vibench，一个问终端）。推测。
- iCloud 开了「优化 Mac 储存空间」后，只剩占位的文件 3 秒内下载不完，会被报成 `privacy_pending`（假阳性）；`head -c 1` 本身会触发下载。

#### 证据在哪

进 git 的：

- `私有归档·2026-11-13-ri-p3-admin1.md`「实测」实测 3：在终端里探无效，launchd 下卡在 TCC。
- `私有归档·2026-11-14-ri-p3b-switch.md`「第 3 项的问题」：Atlas 11-14 卡住的经过、日志要点、屏幕共享。
- `kb/docs/deployment.md`「隐私权限（实测）」：归属和升级保留的结论。

不进 git、可能被清掉的（要点已经写进上文）：

- `tmp/2026-11-13-release-install/ri-p3-accept.md` 第 4 节「TCC 与 KI-123」：Orbit 的请求表；原始日志在同目录 `ri-p3-accept/`（`05-tcc-raw.txt` 第 390–525 行是 AllFiles → FileProviderDomain 的顺序，`08-tcc-documents.txt`、`12-tcc-desktop-icloud.txt`）。
- `tmp/2026-11-13-release-install/ri-p3b-switch/issue3-tcc-window.txt` 等：Atlas 11-14 的 TCC 日志。
- `tmp/2026-11-13-release-install/ri-tcc-explore.md`：报错修复前的调研；`tmp/2026-11-16-ki-batch/kib-tcc-explore.md`：本 plan 的盘点报告。
- 查 TCC 日志：`/usr/bin/log show --info --debug --predicate 'subsystem == "com.apple.TCC"'`（zsh 里 `log` 是内建命令，要写全路径）。

### 方案

把探测从「命令卡住时才探」扩到「设备检查时也探」：由 launchd 里的 Dispatcher 在 `device.check` 里探 Agent 的配置和本机项目路径，每个受保护的位置报一个检查项；Server 把它显示在检查清单里并附做法；setup 和 `status` 经 owner socket 读同一份结果，setup 还能让 Server 立即重新检查。T0 先在真机上把这套设计依赖的前提验掉。

关键决定：

1. **在 Dispatcher 里探，不在 CLI 里探。** CLI 跑在终端里，探了授权也算到终端名下（ri-p3-admin1 实测 3）。只有 launchd 任务里的进程探，结果才有意义。
2. **「提前识别配置在受保护位置」并进检查项，不另开字段。** 盘点报告的 C 方案（hello 时识别、设备页提示）单做要给 hello 和 `Device` 加字段，要升 `API_VERSION`，可能还要迁移；而且它只是静态提示，看不出授权给没给，Atlas 这种已经给过的会一直挂着。检查项的说明里写出「入口 → 目标」，通过时也显示，提示就有了，也不吵。
3. **不升 `PROTOCOL_VERSION`（实现时请审阅确认）。** 检查项的 id 本来就是任意字符串；`device.check` 的 payload 加一个可选的 `paths`。新 Server 配旧 Dispatcher：旧的一方把 `paths` 丢掉（`command()` 用的 `z.object` 不是 strict），照旧只回原来那几项，Server 就不显示隐私授权；旧 Server 配新 Dispatcher：命令里没有 `paths`，新 Dispatcher 只探 Agent 配置。两种组合都不报错，只是少一项或少了项目路径。按「兼容规则」第 1 条可以不升；要确认这不算 v9、v11、v12 那种「悄悄失效」：这里不影响任何会话，只是少一条提示。
4. **不升 `API_VERSION`（实现时请审阅确认）。** `DeviceCheck` 的结构不变，只多了 id 的取值，Web 本来就通用显示。实现后跑一次 `pnpm api:contract` 确认指纹不变；如果待定 c 选了算进就绪，`DeviceReadiness.reasons[].id` 也是任意字符串，同样不变。
5. **setup 按回车再查，不定时轮询。** 盘点报告建议轮询 2 分钟。改成「点完按回车」：不用猜用户要多久，经 ssh 时用户开着屏幕共享也一样用；也避开了「反复探会不会叠出好几个框」这个还没验证的问题（见「没验证的事」）。代价是用户要多按一下回车。
6. **owner socket 加命令，不走 HTTP。** owner socket 是同一个安装包里 CLI 和 Server 之间的接口，不是 HTTP 契约，也不是 Dispatcher 协议，两边一起升级，不涉及版本号。

### 数据变动

- **协议**：`packages/protocol/src/commands.ts` 的 `deviceCheckPayload` 加可选的 `paths: absolutePathSchema[]`（本机要探的项目路径）。先加示例消息和测试，再改 zod，`pnpm gen:schema`（根 `AGENTS.md`「改协议先改示例消息」）。结果的形状不变。
- **检查项**：id 是 `privacy:<位置>`，位置用固定的英文键 `icloud`、`cloud_storage`、`desktop`、`documents`、`downloads`、`volumes`。`ProtectedLocation` 加一个 `key` 字段，`label` 照旧用于报错。
  - `status`：`pass`（都打开了）、`fail`（有在等或被拒绝的），其他错误也是 `fail`。
  - `detail`：第一行是状态（`allowed`、`waiting for permission`、`denied`，和 `privacyFailure` 的说法一致），后面每行一个「入口 -> 目标」。只读到「不存在」（外接盘没插、配置文件没有）的目标不报。Dispatcher 只报事实，中文由 Server 写。
- **Server 的库**：不变。`devices.checkReport` 是 JSON，原样存 Dispatcher 的结果。不加迁移。
- **owner socket**：`apps/server/src/relay/rpc.ts` 的 `hostCommands` 加 `{ command: 'device_check', deviceId }`；`server_status` 每台设备的条目加可选的 `privacy`（本设备的隐私授权检查项和检查时间，从存下的结果读，不触发探测）。CLI 的 `ServerStatus` 类型（`apps/cli/src/admin/owner.ts`）同步。

### 逻辑变动

**T1 · Dispatcher**

- `src/privacy.ts`：新函数 `privacyChecks(entries, options): Promise<DeviceCheckItem[]>`。用 `protectedTargets` 找出落进受保护位置的目标，并行 `probeAccess`，按位置分组，每个位置一条，状态取最差的。复用 `privacyFailure` 的状态文字。
- `src/commands/checks.ts`：`deviceCheck` 多收一个 `privacy: PrivacyOptions`，入口是 `agentEntries('claude')`、`agentEntries('codex')` 加 `payload.paths ?? []`，结果追加到 `items`。`dispatcher.ts` 里 `case 'device.check'` 把 `this.privacy` 传进去。
- 探测最多多花 3 秒（并行），Server 等 `device.check` 60 秒，不用改。
- 文档：`kb/docs/dispatcher-internals.md`「隐私授权与期限」加「设备检查」一条；`kb/docs/dispatcher-protocol.md`「设备检查与账号（v7）」写 `paths` 和 `privacy:*` 检查项，说明为什么不升版本。

**T1 · Server**

- `src/domain/device-checks.ts`：
  - `run()`：payload 带上 `paths`，取这台设备上的项目路径（`projects.deviceId` 等于它的）和它准备好的工作目录（`project_workspaces`）。带不带项目路径取决于待定 b。
  - `present()`：原样收下 `privacy:` 开头的项，像 `master:*` 一样追加在后面；`item()` 的标题从一张「位置键 → 中文名」的表来（「隐私授权：iCloud 云盘」，中文名和 Web `lib/device-error.ts` 的 `PLACES` 一致），说明改写成中文（「已允许」「在等你点允许」「被拒绝」加入口列表），`fix` 按状态给做法。
  - `readiness()`：取决于待定 c。选「算」就在 `agentReasons` 里把 Agent 配置那几项算成这个 Agent 不可用，项目路径那几项算进 `project` 分支。
- `run()` 拆出一个只等到「检查结果存下」的 promise，给 owner 命令用；模型目录的刷新照旧在后面跑，不让 setup 跟着等 25 秒。
- 文档：`kb/docs/server-api.md`「设备详情与检查清单」加这一类检查项。

**T2 · Server 的 owner 命令**

- `src/relay/rpc.ts`：`hostCommands` 加 `device_check`（`z.strictObject`），和 `server_status` 一样只在 Server 运行时可用。
- `src/auth/owner-commands.ts`：`device_check` 调 T1 拆出来的那段，回 `{ checkedAt, items }`（只含 `privacy:*` 项，已经是中文）；设备不在线回错误码 `dispatcher_offline`。`server_status` 的每台设备加 `privacy`。

**T2 · CLI**

- `src/admin/owner.ts`：加 `deviceCheck(relayDir, deviceId)`，时限要盖住探测（比如 20 秒）。
- `src/admin/setup.ts`：`dispatcherStep` 打印「在线」之后调一个新的 `privacyStep`，按 PRD 的交互走；设备 id 从 `dispatcher.toml` 的 `dispatcher_id` 取（和 `services.ts` 的 `dispatcherOnline` 一样）。`--yes` 或 `ctx.io` 不能提问时不等。第 5 步前的提示取决于 T0 的结果。
- `src/admin/status.ts`：本机设备的 `privacy` 里不是 `pass` 的项，各加一行到「要处理」，带检查时间。
- 文档：`kb/docs/cli-internals.md`「管理命令」；`kb/docs/deployment.md`「`vibench setup`」和「隐私权限（实测）」。

**T3 · CLI（取决于 T0 和待定 d）**

- 新子命令 `vibench privacy`（或 setup 里默认「否」的一问）：`open 'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles'`，再 `open -R <根目录>/bin/vibench`，打印 Cmd-Shift-G 的提示和代价。只测文案和调用的命令，授权本身测不了。
- 文档：`kb/docs/deployment.md`、`kb/docs/cli-internals.md`。

**T4 · 推送（取决于待定 e）**

- `packages/http/src/push.ts` 的 `PushNoticeContent` 加一种 `kind`；`packages/connection/fixtures/push.ts` 加示例；Server 在检查项或任何命令失败里看到 `privacy_pending` 时推送，每台设备每段等待一次（检查项变回 `pass` 时清掉）；Web service worker 的文案。
- **要升 `API_VERSION`**，更新 `apps/server/src/http/api-contract.ts`，`pnpm api:contract --record --base HEAD`。托管 Web 要和 live 一起发。

**T5 · Dispatcher**

- `src/dispatcher.ts` 的 `case 'agent.inspect'`：`protectedTargets(agentEntries(agent))` 不为空、而且这个 Agent 上次的探测结果不是全部打开时，先 `assertReachable` 再跑 inspect，和 `session.start` 的工作目录一样约 3 秒报出。上次的结果记在 Dispatcher 内存里（启动时视为未知，先探一次），已经授权的设备每次 inspect 不多跑子进程。T1 落地后，设备检查的结果也可以更新这份记录。

### 实施步骤

- [ ] **T0 · Orbit 真机实测**（不改代码）
  - 条件：Orbit 在线（`ssh orbit.ts`）；**用户在 Orbit 屏幕前或开屏幕共享**；用户定了怎么造「没授权」的环境（待定 a）。不要在 Atlas 上造，live 正在用。不在 Orbit 上装卸工具、不改它的代理和 Clash 配置（根 `AGENTS.md`「多设备」）。
  - 做：造环境 → 让 Agent 配置链接到 iCloud 云盘（新账号的话要先登 iCloud，见待定 a）→ `vibench setup`，记下框什么时候弹、原文、第 5 步有没有第二个框 → 不点，在 Web 上「刷新模型目录」和启动一个 Issue，截图 → 等框消失后再刷新，看会不会再弹（探针被杀后的行为）→ 点允许，确认恢复 → 拒绝一次（在设置里关掉），看 `privacy_denied` → 文稿、桌面里各建一个项目启动 → 插外接盘或 U 盘建项目 → 删掉所有授权，只给 `bin/vibench` 开完全磁盘访问权限，重复 iCloud、文稿、桌面、外接盘 → 查「文件与文件夹」里 `vibench-dispatcher` 那条的来历。可选：把一个配置文件「移除下载」，看占位文件的误报。
  - 每一步留 TCC 日志、Dispatcher 日志、截图，放在这次任务的 tmp 目录。
  - 产出：私有会话归档 一份总结；`kb/docs/deployment.md`「隐私权限（实测）」改成实测结论；回答「没验证的事」里的各项，按结论修改本 plan 的 T1–T3。
  - 版本：不涉及。
- [ ] **T1 · 设备检查加隐私授权条目**（Dispatcher、protocol、Server）
  - 依赖：待定 b、c 定了。可以和 T0 并行，真机验收放进 T0 或之后。
  - 版本：不升 `PROTOCOL_VERSION`、`API_VERSION`（审阅确认）。
  - 动手前：核对第二批的 KI-86 有没有改 `apps/server/src/domain/device-checks.ts`，有就排在它后面。
  - 测试：`apps/dispatcher/test/privacy.test.ts`（临时目录里的链接、假探针：通过、挂住、EPERM、不存在）；`apps/dispatcher/test/device-checks.test.ts`（`deviceCheck` 带上隐私项、`paths` 可选）；`packages/protocol` 的示例消息和测试；`apps/server/test/device-checks.test.ts`（`present()` 显示、标题和做法、旧 Dispatcher 没有这一项、`run()` 带 `paths`、按待定 c 的 readiness）。
  - 实机：用 `pnpm stack`（不用 dev 组）走 `kb/docs/acceptance-steps.md` 的第 1、3、4 步（登录、添加仓库、创建 Issue 并启动），确认设备检查和启动照常；stack 的 Dispatcher 从终端起，只能看到「通过」或「不出现」。「在等」「被拒绝」的样子要在 T0 的环境里看，要人在屏幕前。
- [ ] **T2 · setup 等授权、status 显示**（CLI、Server 的 owner 命令）
  - 依赖：T1。第 5 步前的提示等 T0。
  - 版本：不升。
  - 测试：`apps/cli/test/admin/setup.test.ts`（假的 owner 响应：不碰、已允许、在等后回车变允许、输入 s、`--yes`、设备离线）；`apps/cli/test/admin/status.test.ts`（「要处理」的行）；Server 的 owner 命令照 `apps/server/test/device-entry.test.ts` 里 `server_status` 的写法加 `device_check`。
  - 实机：Orbit 上没授权的环境（同 T0 的条件），人在屏幕前跑一遍 setup。
- [ ] **T3 · 完全磁盘访问权限的引导**（CLI、文档）
  - 依赖：T0 证明它有用，用户定了待定 d。
  - 版本：不升。
  - 测试：文案和调用的命令；实机在 Orbit 上加一次、看一次。
- [ ] **T4 · 设备级推送**（http、connection、server、web）
  - 依赖：用户定了待定 e；排在第二批 KI-122、KI-86 之后，免得 `API_VERSION` 撞号。
  - 版本：**升 `API_VERSION`**。
  - 测试：Server 单测（何时推、去重、恢复后清掉），Web 的推送内容测试；实机要手机和一台没授权的主机。
- [ ] **T5 · inspect 先探**（Dispatcher，可选，随时可以做）
  - 版本：不升。
  - 测试：`apps/dispatcher/test/privacy-commands.test.ts` 的 inspect 用例（假探针挂住时约 3 秒报 `privacy_pending`；上次通过时不先探）。不需要真机。

### 测试与验证

| PRD 验收标准 | 怎么验 |
|---|---|
| T0 | 只能实机：Orbit，人在屏幕前或屏幕共享；证据是截图、TCC 日志、Dispatcher 日志，结论写进 私有会话归档 和部署文档 |
| T1 各种状态 | Dispatcher、Server 单元测试覆盖通过、在等、拒绝、不出现、旧 Dispatcher；「已允许」在 Atlas（配置在 iCloud、已授权）的 dev 或 live 设备页上能直接看到；「在等」「拒绝」要 T0 的环境 |
| T2 setup 和 status | CLI 单元测试覆盖各分支；实机同 T0 的条件 |
| T3 | 文案测试；Orbit 上实机加一次 |
| T4 | Server 和 Web 单元测试；手机加没授权的主机 |
| T5 | Dispatcher 单元测试 |

收尾照根 `AGENTS.md`「测试」：在包目录里只跑相关文件，最后在根目录跑一次 `pnpm test --changed` 和 `pnpm typecheck`。T4 改了托管 Web 推送的内容，按 `apps/e2e/src/hosted-changes.ts` 的规则决定要不要跑 `pnpm test:hosted --changed`。

### 风险与待定

**待用户定**（2026-11-16 时都还没定，原样从盘点报告搬过来）：

- **(a) 做不做 T0，怎么造「没授权」的环境**
  - 选项：① Orbit 上新建一个 macOS 账号装一套：授权按程序路径加签名认，新账号的路径不同，最干净；但要在那个账号里登录 iCloud 才能测 iCloud 云盘，等于在 Orbit 上多一个登录了 Apple ID 的账号。② 在 Orbit 的「文件与文件夹」「完全磁盘访问权限」里删掉 `vibench`（ri-p3-accept 记过这个办法）：最省事，不动现有安装；删掉后是不是回到「未决定」、会不会重新弹框要当场看。③ `tccutil reset <服务> dev.vibench.cli`：日志里 `bin/vibench` 是按路径认的（IdentifierType 1），按标识重置不一定有效（推测）。
  - 建议：做 T0，先用 ②，不行再用 ①。T1、T2 的细节都依赖它的结论。
- **(b) 同不同意 Dispatcher 每次连上都主动探受保护的位置（包括项目路径）**
  - 选项：① 每次连上和「重新检查」时都探 Agent 配置和项目路径。② 每次都探 Agent 配置，项目路径只在「重新检查」和 setup 时探。③ 都只在「重新检查」和 setup 时探。
  - 影响：Agent 配置那一项，连上时的模型目录刷新本来就会让 claude、codex 去读，框本来就会弹，多探一次不增加新的框，只是结果看得见。项目路径是新的：项目在文稿、桌面里时，框从「第一次启动 Issue」提前到「开机、升级、断线重连」；每次连上多几个子进程；iCloud 里的占位文件会被 `head -c 1` 触发下载。
  - 建议：①。新的框只来自项目路径，而这个框早晚要弹，早一点、在设备页看得见更好。
- **(c) 授权没给时算不算设备「未就绪」（blocked）**
  - 选项：① 不算，只在检查清单和 `vibench status` 里显示，启动照旧由现在的 `privacy_*` 报错拦。② 算进就绪：Agent 配置那几项算这个 Agent 不可用（两个 Agent 都卡就是「没有可用的 Agent」），项目路径那几项算这个项目在这台设备上不就绪；子设备会被 `device_not_ready` 挡住启动。③ 只算 Agent 配置那几项。
  - 影响：算进去的话，用户在 Mac 上点了允许回到手机，设备还显示未就绪，直到下次连上或点「重新检查」；假阳性（iCloud 占位文件）也会挡住启动。不算的话，点完允许直接启动就能用。
  - 建议：①。
- **(d) 要不要推荐完全磁盘访问权限**
  - 选项：① 不推荐，只在部署文档里写一句。② 单独的 `vibench privacy` 入口加文档，用户自己选。③ setup 里问一句，默认「否」。
  - 影响：能不能免掉 iCloud 云盘那一项不知道（T0）。权限面很大：会话本来就是满权限，打开以后所有 Agent 会话和它们的 git 都能读邮件、信息、Safari 数据这类位置。授权跟着签名团队和标识走，升级不会失效。
  - 建议：等 T0。真能免掉 iCloud 的话选 ②，不放进 setup 的默认流程；免不掉就 ①。
- **(e) 要不要设备级推送**
  - 选项：① 不做。② 做，排在 KI-122、KI-86 升完 `API_VERSION` 之后。
  - 影响：授权给过以后，再弹框只有几种情况：新项目在新的受保护位置、外接盘、用户自己重置了授权。用户在手机上启动 Issue 或添加项目时，页面上已经直接显示原因；没人看着的那几条路（自动恢复、排队准入）已经会变成关注推出去，`14dc9e4c` 上 live 后推送里也写明是授权原因。
  - 建议：①。T1、T2 上线后真遇到「没人知道在等授权」的情形再做。
- **(f) 作者要不要把 `~/.claude`、`~/.codex` 的配置从 iCloud 挪出来**
  - 选项：① 保持现状。② 挪到 `~/Code` 下的 dotfiles 仓库，改用 git 同步。
  - 影响：Atlas 那次卡住的直接原因就是这些链接。授权已经给过，同团队升级保留，换团队的路被 `vibench upgrade` 挡住，所以现状下不会再卡；挪走则彻底不依赖这项授权。不用写代码，对别的用户没有帮助。保持现状还有个好处：Atlas 一直是「配置在 iCloud 里」的真实样本，T1 的「已允许」能在上面直接看到。
  - 建议：①，用户自己定。

**其他风险**：

- **探针被杀后框的去留**（T0 验证）：如果杀掉探针子进程会让框消失，或者每次探都叠出一个新框，T1 的「每次连上都探」和 T2 的「回车再查」都要改，比如只在上次结果不是 `pending` 时才探。
- **假阳性**：iCloud 占位文件 3 秒下载不完被报成在等授权。说明里可以写「也可能是 iCloud 的文件还没下载完」；要不要放宽时限，等 T0 看实际的下载时间。
- **setup 经 ssh 跑时屏幕前没人**：ri-p3-accept 就是 expect 加 ssh 跑的 setup。提示要说清楚「到这台 Mac 屏幕前或用屏幕共享」，`--yes` 时不等。
- **两个框**：setup 第 5 步在终端里查登录，可能弹第二个框，用户分不清（T0 验证，T2 加一句提示）。
- **和第二批的冲突**：T1 改 `apps/server/src/domain/device-checks.ts`，派之前核对 KI-86 的改动范围；T4 会和 KI-122、KI-86 抢 `API_VERSION`，必须排在后面。
- **兼容性审阅**：T1 的「不升版本」两条（`paths` 可选字段、新检查项 id）实现时要有人审阅确认，结论写进 `kb/docs/dispatcher-protocol.md`。
- **MDM 描述文件**：能按签名团队和标识预先给完全磁盘访问权限这类授权，但只在经 MDM 下发时生效，本地装的描述文件不算；能不能覆盖 `FileProviderDomain` 不知道。个人用户用不上，以后做企业版时再看（推测）。
