---
created: 2026-12-17
tags:
  - install
  - tcc
  - signing
  - launchd
---

# 一期：macOS 把权限授给「Vibench」这个 App，而不是一个隐藏目录里的文件

> 属于[新用户引导总 plan](index.md)的第一期。用户 2026-12-17 定了包成 App（Q10）。

## PRD

### 背景

会话里的 Agent 能做什么，取决于 macOS 把权限给了谁。现在认的是 `~/.vibench/bin/vibench`，一个没有图标、没有用途说明的文件。结果是麦克风、摄像头、日历等权限系统连问都不问就拒绝；系统设置里显示的是小写的 `vibench`；在 macOS 26.1、26.2 上，它根本不出现在「屏幕录制」列表里。详见[调查](research/permissions-survey.md)。

### 目标

- 系统设置和授权框里显示「Vibench」和它的图标，说清楚为什么要这个权限。
- 参照 iTerm2 声明需要的权限。正式 App 不声明、不请求麦克风和摄像头（D39、D40）。目前没有功能需要录音或拍摄，避免会话里的程序意外触发敏感弹窗。以后有需要时再一并添加用途说明和授权声明。
- 以后升级不用重新授权。已经授过权的机器换过来时，会话不会卡在授权框上。

### 功能与交互

- **新装的用户**感觉不到这件事：授权框上写的就是「Vibench」。
- **已经在用的机器**（开发主机 Atlas、独立主机 Orbit）升级后一切照旧，继续用旧的身份。用户自己找一个在电脑前的时间，在终端运行 `vibench service use-app`：
  1. 说明要做什么：重新打开几个开关，最后重启一次 Dispatcher，会结束正在跑的会话。
  2. **会话照常跑着**，逐项弹出授权框或打开系统设置，列出旧身份有、新身份还没有的权限。用户点完，列表更新。
  3. 全部补齐后，问「现在切换吗？会结束 N 个进行中的会话」。确认后切换。
  4. 没补齐就停在那里，什么都没有切换。可以以后再运行。
- **撤回**：`vibench service use-app --undo` 用于换回旧身份。旧授权能否沿用尚无真机验证，见 [KI-186](../../known-issues.md)。
- `vibench status` 多一行，写明当前授权记在谁名下。

### 不做的事

- 不做界面、菜单栏图标、Dock 图标。双击 `Vibench.app` 什么也不发生。
- Server 不换：它不读用户的文件，也不碰别的 App。
- 子设备留到第四期。
- 不做公证。安装包由命令行下载，没有隔离标记，不会被拦。

### 验收标准

- [ ] 新装后，辅助功能、屏幕录制的授权框和系统设置里显示「Vibench」和图标。
- [x] 正式 App 的签名不含 `com.apple.security.device.audio-input` 和 `com.apple.security.device.camera`，各语言的用途说明和 Info.plist 均不含 `NSMicrophoneUsageDescription` 和 `NSCameraUsageDescription`，程序不请求麦克风或摄像头。
- [ ] 会话里的程序首次请求通讯录、日历、照片时，系统弹出授权框并显示对应的用途说明。
- [ ] 装一个更新的版本后，已有授权都还在，不再弹框。
- [x] 旧安装升级后仍沿用旧身份。权限没补齐时输入 `q` 取消，Dispatcher 不重启，plist 不变。
- [x] 实际补授权期间，进行中的会话不中断。
- **发布后另验（D62）**：撤回后旧身份能否读取 iCloud 配置、再切换是否免授权。两项均不列入 1.0.0 验收。

## Tech Design

### 方案

`Vibench.app` 里只有一个很小的原生程序。launchd 启动它，它启动现在的 `bin/vibench service-run dispatcher`，转发停止信号，用子进程的退出码退出。系统把整棵进程树的责任记在它名下。

```
launchd → ~/.vibench/Vibench.app/Contents/MacOS/Vibench dispatcher
            → ~/.vibench/bin/vibench service-run dispatcher → vibench-dispatcher → claude / codex
```

| # | 决定 | 理由 / 否决的备选 |
|---|---|---|
| A1 | 启动**子进程**，不用 `exec` | `exec` 之后进程就成了 `bin/vibench`，授权又记回它名下 |
| A2 | 单写一个原生小程序（C），不把 `bin/vibench` 放进 App | 放进去要多带一份 76 MB 的文件，还得另签一次。代价是仓库里多了一小段不是 TypeScript 的代码 |
| A3 | bundle id `dev.vibench.host`，装在 `~/.vibench/Vibench.app` | 跟着安装目录一起升级、卸载。id 定了就不能改，改了所有授权作废 |
| A4 | 只认两个固定的子命令：`dispatcher`、`permission-probe` | 它将来可能有完全磁盘访问，不能做成「替你以 Vibench 的身份跑任何命令」 |
| A5 | 切换是单独的命令，不跟着升级自动发生 | 升级由旧版本的代码执行，它只认识 `bin/` 下的两个文件，写出来的也是旧 plist。正好保证升级不丢授权 |

### 数据变动

- 安装目录多 `Vibench.app/`，包里多 `app/Vibench.app/`。
- 不另存「用的是哪个身份」：Dispatcher 的 plist 里写的程序就是答案。新装时没有 plist，用 App；已有 plist 的沿用它原来的。

### 接口变动

- 命令行新增 `vibench service use-app [--undo]`。没有 `--yes`：它需要人在屏幕前。
- `vibench status --json` 新增 `permissionHolder`（名字、路径、标识）。

### 风险与待定

- **实测可能不成立**。下面第 1 步标了「停」的任何一项不过，就停下报告用户，不自己换方案。
- **屏幕录制打开时系统可能要求「退出并重新打开」**，点了会结束 Dispatcher 和所有会话。实测后在二期页面上写明；新用户这时还没有会话，影响只在已有安装上。
- **launchd 的「后台项目已添加」通知**会因为程序变了再出现一次。属预期，`use-app` 里提前说一句。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `deploy/release/sign.ts` 的 `SIGNED_BINARIES` 签两个裸程序，`build.ts` 的 `buildRelease` 在算文件哈希前调用它。
- `apps/cli/src/admin/launchd.ts` 的 `plistContent` 写死 `bin/vibench service-run <服务>`；`PlistOptions.program` 已能替换程序，探针用过。
- `apps/cli/src/admin/package.ts` 的 `installBinaries` 在升级和回滚时把两个程序换进 `bin/`，这时服务已经停了。
- `signature.ts` 的 `checkSigners` 升级前核对签名；`unattended.ts` 拿 plist 和「这个版本会写的」比对，不一致就报问题。

### 逻辑变动

- **原生程序**（`deploy/release/app/`：源码、`Info.plist`、中英文用途说明、entitlements）：
  - 安装目录从自己的路径往上推，不读环境变量。
  - 启动子进程时不另开进程组。把 TERM、INT、HUP 转给它，等它退出。停止的时限由 `service-run` 管（它比 plist 的 `ExitTimeOut` 早 3 秒结束子进程），这里不再加一层。
  - `LSUIElement` 为真，不出现在 Dock。
  - entitlements 和用途说明包括自动化、通讯录、日历、照片。另写提醒事项、语音识别、蓝牙、本地网络的用途说明。不声明定位、麦克风和摄像头。
  - 系统显示 App 的固定用途说明，无法在弹窗里标出具体会话或模型。以下文案说明来自 Vibench 会话的 Agent、具体用途及授权范围。只写入时使用对应的写入说明。

    | 用途 | 简体中文 | English |
    |---|---|---|
    | 通讯录 | Vibench 会话中的 Agent 请求访问通讯录，以便查找联系人的邮箱或电话号码。授权对其他 Vibench 会话也生效。 | An agent in a Vibench session wants to look up a contact’s email address or phone number. This permission also applies to other Vibench sessions. |
    | 日历完全访问 | Vibench 会话中的 Agent 请求读取和修改日历，以便查找空闲时间、安排或调整日程。授权对其他 Vibench 会话也生效。 | An agent in a Vibench session wants to read and edit your calendars to find free time and schedule or reschedule events. This permission also applies to other Vibench sessions. |
    | 日历仅写入 | Vibench 会话中的 Agent 请求把你安排的日程添加到日历。授权对其他 Vibench 会话也生效。 | An agent in a Vibench session wants to add events to your calendar. This permission also applies to other Vibench sessions. |
    | 照片 | Vibench 会话中的 Agent 请求访问照片图库，以便查找和处理任务需要的照片。授权对其他 Vibench 会话也生效。 | An agent in a Vibench session wants to find and work with photos in your library for the current task. This permission also applies to other Vibench sessions. |
    | 照片仅添加 | Vibench 会话中的 Agent 请求把处理好的图片保存到照片图库。授权对其他 Vibench 会话也生效。 | An agent in a Vibench session wants to save images to your photo library. This permission also applies to other Vibench sessions. |

- **构建**：`steps.ts` 加编译（`clang`，arm64），`build.ts` 组装目录、签名，签名后再算哈希。App 用自己的版本号，内容不变就不改，升级时相同则不替换。
- **安装**：新函数 `installApp`，复制到临时名字再改名；由 `switchTo` 和 `setup` 调用。`install.sh` 归[分发 plan](../2026-12-17-distribution/index.md)，这里不改。第 2–4 步合并后按它的交接清单核对一遍，再交给分发一期。
- **plist**：`launchdServices.start` 决定 Dispatcher 用哪个程序，规则见「数据变动」。加 `AssociatedBundleIdentifiers`。`unattended.ts` 的比对用同一个函数，避免误报。
- **`use-app`**：装好 App，用一个临时 LaunchAgent（`com.vibench.permission-probe`）启动 `Vibench permission-probe`，它在新身份下查询和请求权限；旧身份的状态问正在运行的 Dispatcher。两边比较，另外实际读一遍 Claude、Codex 的配置（复用 `privacy.ts` 的位置探测）。切换后 Dispatcher 在 `health_seconds` 内没有在线，自动写回旧 plist。
- **签名检查**：`checkSigners` 把 App 的标识和团队也纳入；旧包没有 App 时跳过。
- **回滚**：旧版本的代码会写回旧 plist，授权还在旧身份上。新版本之间回滚沿用 App。
- **卸载**：删掉 App，并打印清理授权记录的命令（`tccutil reset All dev.vibench.host`），不替用户执行。

### 实施步骤

- [x] 1. **真机实测**。Orbit 的三项停止条件均通过，详见[实测表](research/permissions-survey.md)。现场没有 U 盘，未测可移除卷。iCloud 云盘和 Safari 容器可读，是否另弹授权框未确认。在 Orbit 上用单独的标识 `dev.vibench.spike` 做一个最小的 App 和 LaunchAgent，不碰已装的 Vibench。用户在屏幕前。完成后 `tccutil reset All dev.vibench.spike` 并删干净。要回答：

  | 问题 | 不成立时 |
  |---|---|
  | 授权框和系统设置显示 App 的名字、图标、用途说明吗 | 停，报告用户 |
  | 测试 App 的孙进程（Bun、Python）请求麦克风、Apple Events 时，授权记在测试 App 名下并能弹框吗？麦克风仅用于验证授权归属（D39） | 停，报告用户 |
  | 换一个不同内容、同标识的版本，授权还在吗 | 停，报告用户 |
  | 完全磁盘访问打开后，读 iCloud 云盘、`Containers`、可移除卷还弹吗 | 改二期的说法和检查项 |
  | 没试过读受保护文件时，「完全磁盘访问」列表里有没有它 | 没有就在打开设置时同时在访达里选中它，让用户拖 |
  | 打开屏幕录制时要不要退出重开；第一次截屏的再确认框长什么样 | 改二期文案 |
  | 没有本地网络授权时，连局域网地址报什么 | 二期不做这项检查，只说明 |
  | 弹框时结束请求授权的进程，框会不会消失 | 二期改子进程的存活时间 |

  麦克风和摄像头仅用于测试授权归属和弹窗行为。测试包保留上述权限（D40），正式 App 不声明。结论写进[调查](research/permissions-survey.md)。
- 1b. **发布后再测（D41）**。由用户在正式发布后接入 node，手测 macOS 27。以[八项对照表](research/permissions-survey.md)为准，逐项核对名称、图标、弹窗、权限归属、换版、文件访问、网络和退出行为。若复现麦克风和摄像头测试，使用独立的测试 App。Orbit 的结果足以开始第 2 步，node 不影响分发一期交接和首发。
- [x] 2. 原生程序和它的测试。父进程显式处理 `SIGCHLD`，避免子进程已退出却仍在等信号。只在等子进程时转发 TERM、INT 和 HUP。
- [x] 3. 构建、签名、`deploy/release/verify.ts` 的检查。App 独立版本在 `deploy/release/app/Info.plist`，程序、图标、权限或说明改变时一起升 `CFBundleVersion`。旧提交和旧包没有 `app/` 时按原规则处理。
- [x] 4. `installApp`、plist、`unattended`、卸载。升级复用已有版本目录时也检查将装入的副本。回滚到没有 App 的版本时恢复原启动方式。卸载只打印 `tccutil reset All dev.vibench.host`，由用户决定是否执行。

  **分发一期的前置工作到此完成**。第 5、6 步另需二期的探测入口和用户确认，不影响安装脚本与升级命令接手。
- [x] 5. `use-app` 和 `--undo`（依赖二期的探测入口 `permission-probe`）
- [x] 6. 在 Atlas 的 live 上实跑 `use-app`，核对 App 身份、配置读取和新会话，保持 App 身份（D48、D62）。

### 第 5–6 步交接：旧安装切换授权主体

**接手起点**：T16 在 `8ea8e635` 完成第 1–4 步及分发交接。两版 Developer ID 签名包已跑过「1 → 2 启动失败 → 自动退回 1 → 正常升到 2 → 手动回滚到 1」，每次检查标识和团队。另用真实 launchctl 跑过签名 App、签名 `service-run` 和替身 Dispatcher。证据在 `tmp/2026-12-17-app-identity/{switch,smoke,verify,verify-second}.log`。这些结果不能替代正式 App 的真人授权或真实服务切换。node 按 D41 发布后再测。

#### 第 5 步 · 等[二期](permissions.md)的二期a（T66），再实现命令

接手时先查二期协议、Dispatcher 入口及替身是否已合入。不必等网页。三处接口的约定已写进二期 plan「接口变动」：探测从 stdin 读一个 JSON、往 stdout 写一行，owner 命令 `permission_check`。当前 `deploy/release/app/main.c` 只会把固定命令转给同一安装目录的 `bin/vibench-dispatcher permission-probe`，没有实现系统查询或请求。二期和这里要对齐三处接口：

1. 旧身份由正在运行的本机 Dispatcher 做一次新的 `permission.check`。经 Server 的 owner socket 取本机结果、授权主体、锁屏状态和受影响会话数。核实二期是否已接通这条路径，缺了就和 Server 负责者补齐。`vibench status` 及 JSON 的 `permissionHolder` 与二期第 5 步共用结果。终端自己的权限、过期报告、其他设备在线都不能作证。
2. 新身份用临时 LaunchAgent `com.vibench.permission-probe` 启动 `<home>/Vibench.app/Contents/MacOS/Vibench permission-probe`。和二期明确这一固定入口如何接收查询或单项请求、回传 JSON 和结束等待。原生程序拒绝附加参数，不能把权限名追加到命令行，不能开放任意命令。先用二期替身证明两种身份可以分别返回不同结果，再接真机。临时任务不设 KeepAlive，所有退出路径卸载自己创建的任务、删除临时 plist。
3. 两边按相同规则复用 `apps/dispatcher/src/privacy.ts` 检查 Claude、Codex 实际配置位置（含软链接指向的 iCloud 路径）。只在已有完全磁盘访问或用户主动要求重新检查时读，只报告可读性。系统授权和配置可读性分开核对。

**先写失败测试，再实现。** 在 `apps/cli/test/admin/` 用假 launchctl、ServiceControl、探测替身和可控时钟，覆盖下列顺序和失败分支。先读 `apps/cli/AGENTS.md`，核对 T12 合入后的命令解析、锁和 owner socket，再改 `src/admin/cli.ts`、`ops.ts`、服务代码及独立切换模块。涉及分发接手的文件先协调。

1. 只在会话外的交互终端接受 `vibench service use-app [--undo]`，拒绝 `--yes`。按现有管理命令加锁，检查未完成的升级。读取 Dispatcher plist 的程序、参数和 PATH，核对实际运行身份。已在目标身份时直接说明。旧 CLI 执行过升级的机器可能只有 `current/app/Vibench.app`，复用 `installApp` 装好并核对签名。不要为安装 App 停服务。
2. 查询不弹窗。逐项列出旧身份已允许、新身份缺失的权限和配置读取差异，仅由用户主动发起请求。锁屏、离线、取消、缺项或无法确认已具备旧能力时保留原服务和 plist，列出原因。遇到 `unknown` 说明如何手动核对，尤其本地网络不能凭 errno 65 判定。请求超时后不要自动重弹，进程退出后原框可能仍在。用户处理完再查。
3. 补齐后重新取受影响会话数，明确告知终止风险及可能出现的后台项目通知，问「现在切换吗？会结束 N 个进行中的会话」。未确认不切换。保存原 plist 原文，确认后只停止本机 Dispatcher。用 `launchd.ts` 的 `plistContent` 和 `writePlist` 明确写入目标程序，保留原 PATH。App 方式带 `AssociatedBundleIdentifiers = [dev.vibench.host]`，旧方式为 `bin/vibench service-run dispatcher`，移除该关联。直接调用 `start` 会沿用旧 plist，不能代替这一步。Server 不切换。
4. 启动 Dispatcher，在 `service.health_seconds` 内用 `services.ts` 的 `dispatcherOnline` 核对本机上线，复查实际授权主体。启动失败、超时或身份不符时停下本次启动的 Dispatcher，原样写回切换前的 plist，重启并验证恢复。恢复也失败时明确报告原配置、运行状态及日志位置，停止后续操作。`--undo` 走同样的确认、切换和失败恢复，目标为旧 CLI，保留两边授权。分别测试成功、取消、重复执行、失败恢复及恢复失败。

#### 第 6 步 · 在 Atlas 的 live 上切换并保留 App 身份（D48、D62）

2026-12-18 用户决定（Q196 / D62，取代 Q154 / D51）：开发主机 Atlas 按 D48 完成首次切换后保留 App 身份。首发前不做撤回和再切换，也不移到 node 上验证。两次额外重启各会打断一轮会话，再切回 App 还可能导致 live 不可用。首次切换已有授权主体、服务、配置读取和新会话的实证，满足 T15 对开发主机的要求。node 的[二期授权走查](permissions.md)仍独立进行，Orbit 按 D43 等 1.0.0 再升级。

每次操作前读 [多设备清单](../../docs/multi-device.md)、[安装版运维](../../docs/deployment.md)、`~/.claude/docs/DESKTOP_APP_TESTING.md` 和维护者的本地运维清单（真实机器名），核实安装目录、版本、签名团队。操作从不会被 live 的 Dispatcher 停掉的独立终端执行（不在 Vibench 的会话里跑）。

**动手前经 Router 告知用户并取得同意。** 每次发布和首次切换各重启一次 Dispatcher，会结束当时的会话。工作中的会话按[走查第 9 步](../../docs/verification-steps.md)的规则自动恢复一次，等人的会话下次回复时恢复，正在进行的步骤可能需要重做。用户须在场授权和确认。切换前会话数非零就停下再问。

| 顺序 | 做什么 | 确认什么（不成立就停） |
|---|---|---|
| 1. 挑时机 | `~/.vibench/bin/vibench status` 看进行中的会话数 | 是 0；不是 0 就先问用户，等会话停下或用户明确同意结束它们 |
| 2. 发布 | 用户同意后 `./deploy_all.sh --dry-run` 看计划，再 `./deploy_all.sh --detach --yes`，把含二期a 和本命令的包发到 live。记录前后 `vibench status --json` 和 Dispatcher plist 的程序 | 升级后仍是旧身份（plist 程序是 `bin/vibench`），Dispatcher 在线，会话照常。身份意外改变就停 |
| 3. 补授权 | 用户在终端运行 `vibench service use-app`，照它列出的差异逐项授权（完全磁盘访问用「+」或拖入，其余在弹框里允许）。中途取消一次 | 取消后旧服务没停、plist 没改。系统要求退出重开时先停下问用户。不测麦克风、摄像头，不预先请求通讯录、日历、照片 |
| 4. 切换 | 再运行 `vibench service use-app`，核对它报的会话数后由用户确认 | 授权主体是 Vibench（`vibench status --json` 的 `permissionHolder`），plist 程序是 `Vibench.app`，Dispatcher 在线，能读 iCloud 里的 Agent 配置，开一个新会话能回复 |

- **切换失败时**，若 Dispatcher 在 `health_seconds` 内没上线或身份不符，命令自动写回原 plist 并恢复原身份。恢复也失败就停下，按第 5 步报告原配置、运行状态和日志位置，不自行再重启。
- 原计划里的「工作中重启自动恢复」「同团队换版不弹框」不在这一场做：前者是 `verification-steps.md` 第 9 步的老功能，后者 2026-12-18 已在 Orbit 实测过。

验收时按机器记录系统版本、包版本、授权主体、各项前后状态、用户确认和恢复结果，不记录密钥或配置内容。只有实测通过才勾选第 5、6 步及对应验收项。

#### 2026-12-18 开发主机 Atlas 实测（macOS 26.7.1，25G241）

第 5 步实现见 `d76deebb`、`d1354d01`。首次探测把 launchd 的 `xpcproxy` 启动态误判为退出，`61503300` 修复后切换模块测试 21 项通过。第 6 步按 D62 完成全部四行，首次切换后新会话能正常回复。

| 检查 | 结果 |
|---|---|
| 发布 | 用户在场并同意重启（Q160、Q167）。live 从 `0.33.7-local.202612170119` 升到 `0.33.11-local.202612180421`，再升到 `0.33.11-local.202612180525`（`61503300`）。两次升级后 Dispatcher 均在线，授权主体仍为旧 CLI。 |
| 授权差异 | 旧 CLI 已有辅助功能、屏幕录制和控制访达的权限，目标 Vibench（`dev.vibench.host`）三项均未授权。另因 Agent 配置位于受保护目录，命令要求 App 开启完全磁盘访问。旧 CLI 的该项状态为未确定。 |
| 手动核对 | System Events 在目标程序未运行时无法查询。本地网络和开发者工具无法自动查询。命令列出手动核对方法，未将三项判为拒绝，也未用 errno 65 推断本地网络权限。 |
| 授权前配置 | 识别出 iCloud 云盘中的 5 项 Claude 配置和 1 项 Codex 配置。App 尚无完全磁盘访问，首次取消前六项均未读取，无法据此判断此前是否可读。 |
| 取消 | 用户在独立终端输入 `q`。前后 Dispatcher plist 的 SHA-256 均为 `cb1f3a54fb25058965ac772fe8007c5243bc140581cd08e1161dd38631d614b7`，程序及参数仍为 `bin/vibench service-run dispatcher`。PID 均为 73649，取消后 launchd 显示运行中、启动次数 1，Dispatcher 在线，自动重启 0 次，授权主体仍为旧 CLI。临时探测任务及其 plist 均无残留。 |
| 补授权 | 用户在场（Q188）并补齐四项授权。确认切换前仍是旧 CLI，Dispatcher PID 73649、启动次数 1、plist 哈希均未变，终端提示 8 条会话。CLI 显示六项配置均可读。未单独确认是否输入过 `c`，该检查由终端进程执行。 |
| 首次切换 | 用户确认切换。授权主体变为 Vibench（`dev.vibench.host`），plist 启动 `Vibench.app/Contents/MacOS/Vibench dispatcher`，关联同一标识，SHA-256 为 `d704a27081cde3203d264238ec57f4735bb4f4dc8c86e17496cf44f839181332`。Dispatcher 在线，PID 7848，启动 1 次，自动重启 0 次。Server PID 73635 未变。 |
| App 下实际读取 | 核对进程链后，在 App 启动的 Codex 会话中逐项读取 iCloud 目标。Claude 的 settings.json、CLAUDE.md、agents、commands、hooks 和 Codex 的 config.toml 全部可读。文件读取一个字节，目录读取目录项，未输出内容。 |
| 新会话 | Router 在本机 live 新建 Codex Worker `app-identity-smoke`，2026-12-18 08:42:06 UTC 正常回复「OK」，完成一个回合后归档。 |

开发主机已使用 App 身份。收尾复查时，用户的 LaunchAgents 目录和 launchd 中均只有 Server、Dispatcher 两个 Vibench 项，旧 CLI 没有独立 plist，临时探测任务已清理。App 仍调用 `bin/vibench`，保留该程序和旧授权。

**发布后补验（[KI-186](../../known-issues.md)）**。`--undo` 有实现、文档和替身测试，尚无人完成真机撤回。获得用户同意并安排可中断的维护窗口后，从独立终端执行 `vibench service use-app --undo`，核对旧 CLI 身份、原 plist 参数和关联标识移除情况，验证旧授权、iCloud 读取和新会话。另行确认再切换，检查 App 授权是否保留、有无弹框，复核第 4 行。每次操作前确认会话数，记录前后 plist 哈希、Dispatcher PID、启动次数和 Server PID。

### 测试与验证

- **先写的测试**：
  - 原生程序：信号转给子进程、退出码一致、拒绝没列出的子命令、子进程先死时自己也退。用替身子程序，真的编译出来跑。
  - `plistContent` 和「用哪个程序」：新装、旧 plist、已切换三种；`unattended` 不误报。
  - `use-app`：缺一项时不停服务、不写 plist；切换后没在线会写回旧 plist；`--undo`。用现有的假 `ServiceControl` 和假 `launchctl`。
  - 旧版本升级到带 App 的包：沿用 `apps/cli/test/admin/` 的升级用例，确认 plist 没变。
- **命令**：`pnpm test:deploy`、`apps/cli` 的相关测试，收尾 `pnpm test --changed` 和 `pnpm typecheck`。
- **核对清单**：R2（新文件进提交，包括 App 目录里的每个文件）、R3、R8（子进程的环境变量仍是 `service-run` 的白名单）、R11（对着真实的 `launchctl`、`codesign` 跑）、R12、R13（停机时信号多传一层）。
- **真机**：Atlas live 升级 → 旧身份照常运行 → `use-app` 中途取消 → 补授权 → 切换并核对 App 身份、iCloud 读取及新会话（D48、D62）。
