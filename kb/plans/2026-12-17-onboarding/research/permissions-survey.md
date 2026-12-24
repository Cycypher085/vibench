---
created: 2026-12-17
updated: 2026-12-22
tags: [onboarding, permissions, tcc, macos]
---

# 系统授权实地调查

## 2026-12-17 · 开发主机 Atlas，macOS 26.7.1

给[总 plan](../index.md) 用的调查结果。测的是 live 0.33.7（构建 `f8ce4a7d`）。全程只读，没有触发弹框，没有改任何授权。机器名是示例名：Atlas 是开发主机，Orbit 是独立主机，node 是 Atlas 的子设备。

## 怎么测的

- 这次会话就跑在 live 的 Dispatcher 下面，进程链是 `launchd → ~/.vibench/bin/vibench → vibench-dispatcher → claude`。系统把授权记在最上面那个程序名下（「责任进程」），所以在会话里做预检，读到的就是 live 的 Agent 实际有的权限。
- 用 [permission-preflight.py](permission-preflight.py) 逐项预检，同时录 `tccd` 的日志，看系统每次判定的依据。
- 本地网络不归 TCC 管，从 `/Library/Preferences/com.apple.networkextension.plist` 读。
- 两个 TCC 库没有完全磁盘访问就读不了（`authorization denied`），所以拿不到每一项授权的时间。
- 在 live 的会话记录里查了真实的授权报错（只读查库），再逐条排除「只是读到了文档里的同一句话」。

## live 现在有什么、缺什么

| 授权 | live 的 `vibench` | iTerm2 | 说明 |
|---|---|---|---|
| 辅助功能 | ✅ 有（系统设置里打开的） | 待对照 | 输入监听、合成事件跟着一起有了 |
| 屏幕录制 | ✅ 有（系统设置里打开的） | 待对照 | 系统会定期再确认，见下文 |
| 完全磁盘访问 | ❌ **没有** | 有（2026-10-28 的记录） | 和 iTerm2 最大的差别 |
| 桌面、文稿、下载、可移除卷、网络卷 | ✅ 有，逐项点过「允许」 | 被完全磁盘访问覆盖 | 新用户每一项都要单独撞一次 |
| 其他 App 的数据 | ❌ 没决定，碰到就弹 | 被完全磁盘访问覆盖 | `~/Library/Containers`、`Group Containers` |
| App 管理（改别的 App） | ✅ 有 | 待对照 | 更新、替换 `/Applications` 里的 App |
| 本地网络 | ✅ 允许 | ✅ 允许 | 终端天生豁免，后台服务不豁免 |
| 自动化：Finder、Spotify | ✅ 有 | 待对照 | 按「谁控制谁」一对一对记 |
| 自动化：Chrome、iTerm2 | ❌ 没决定 | 待对照 | 第一次用时弹 |
| 自动化：System Events | 没测到（当时没在运行） | 待对照 | `osascript` 最常用的目标 |
| 开发者工具 | ❌ 没有 | 有（旧记录） | 只影响速度：新编译的程序第一次运行要多等 0.2–1 秒 |
| 麦克风、摄像头、通讯录、日历、照片 | ❌ 没决定，**而且弹不出来** | 声明了 | 见下一节 |
| 提醒事项、语音识别、蓝牙 | ❌ 没决定 | 声明了 | — |

「待对照」是因为在 Vibench 的会话里查不到 iTerm2 自己的授权。在 iTerm2 窗口里跑一次同一个脚本就能补齐：

```
python3 kb/plans/2026-12-17-onboarding/research/permission-preflight.py
```

## 三个以前不知道的事

### 1. `vibench` 的签名让一部分授权框根本弹不出来

两个程序都开了 Hardened Runtime，但 `deploy/release/entitlements.plist` 里只有 `allow-jit`。系统日志原话：

> Prompting policy for hardened runtime; service: kTCCServiceMicrophone requires entitlement com.apple.security.device.audio-input but it is missing for responsible={… identifier=dev.vibench.cli …}

麦克风、摄像头、通讯录、日历、照片、自动化都是这样：没有对应的 entitlement，系统直接拒绝，不弹框，用户也没有地方可以打开。iTerm2 这几项全都声明了，另有 14 条用途说明（`NS…UsageDescription`）。

**自动化有个例外**：`osascript` 是苹果自己的程序，带 `com.apple.private.tcc.allow-prompting`，由它发起就照常弹。这解释了为什么 Spotify 授得上，而换成 Python 或别的程序直接发 Apple Events，系统的判定就是拒绝。

用途说明要放在 Info.plist 里。`bin/vibench` 是裸的可执行文件，没有 Info.plist（`Info.plist=not bound`）。只补 entitlement、不补用途说明，麦克风这类请求系统仍会拒绝，`tccd` 里还有一条是让程序崩溃（按 `tccd` 的文字推断，没有触发过）。

### 2. 「vibench is requesting to bypass…」是屏幕录制的定期再确认

完整的话是「"vibench" is requesting to bypass the system private window picker and directly access your screen and audio」。它不是另一项授权：屏幕录制打开以后，程序第一次真正截屏时系统再问一次，之后每月问一次（[MacRumors](https://www.macrumors.com/2024/08/15/macos-sequoia-screen-recording-app-permissions/)、[TidBITS](https://tidbits.com/2024/08/19/apple-reduces-excessive-sequoia-permission-requests-shifts-to-monthly)，讲的是 macOS 15，26 上的周期没查到）。

- 系统设置里没有「以后别问」。没有公开接口能查下次什么时候问。
- 记录在 `~/Library/Group Containers/group.com.apple.replayd/`，读它会碰到「其他 App 的数据」，所以没读。
- Atlas 上次打开屏幕录制是 2026-11-19，一个月后就是这几天，可能会再弹一次（推测）。

### 3. 后台服务要「本地网络」授权，终端不用

[苹果 TN3179](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy)：从终端或 SSH 跑的命令行程序自动允许访问局域网，launchd 的 agent 不在豁免之列。Agent 在 Vibench 里连 `192.168.x.x` 的机器、路由器、NAS，第一次会弹框，没人点就连不上。Tailscale 地址走 VPN，不算本地网络。Atlas 已经允许过。

## 每一项缺了会坏什么

| 授权 | 真实遇到过的 |
|---|---|
| 文件访问（完全磁盘访问，或逐个位置允许） | **2026-11-14 Atlas**：`~/.claude/settings.json`、`~/.codex/config.toml` 等是指向 iCloud 云盘的软链接。框弹出时锁着屏，没人点，之后所有项目读模型都卡满 25 秒，页面显示「设备离线或目录已过期」。<br>**2026-12-11 发布演练**：隔离环境的后台服务读 iCloud 配置时又卡在等授权，只能改成从终端启动。<br>**2026-12-16**：`find` 读 `~/.Trash` 报 `Operation not permitted` |
| 辅助功能 | **2026-11-19 一个桌面 App 项目**：agent-desktop 报 denied，Agent 不能点按钮、不能读界面，桌面验收停住 |
| 屏幕录制 | **2026-11-16、11-19（两个会话）**：`screencapture` 报 `could not create image from display`，带截图的验收做不成。其中一次用户让它「唤醒屏幕再验收」，它只改了一份文档就结束了 |
| 自动化 | **2026-11-19 一个桌面 App 项目**：`osascript` 问 Spotify 的状态，挂 2 分钟后报 `AppleEvent timed out (-1712)`，框弹在没人的屏幕上 |
| 本地网络 | 没有查到真实的失败。按 TN3179 推断 |

**要更正 Issue #107 里的一处归因**：「带有软链接配置的 Claude Code 无法运行」是**文件访问**没授权，不是缺辅助功能。给了辅助功能也不会好。

**2026-11-19 的另一个教训**：用户当时先把 `vibench-dispatcher` 加进了列表，没有用，因为系统认的是 `vibench`。所以页面必须写明要打开的是哪个名字。

## 裸可执行文件在系统设置里看不看得到

- macOS 26.1 起，裸的可执行文件不出现在「屏幕录制」「完全磁盘访问」列表里（[苹果论坛 807898](https://developer.apple.com/forums/thread/807898)、[807323](https://developer.apple.com/forums/thread/807323)，只看了搜索摘要）。一家安全厂商说 [26.3 修好了](https://support.trellix.com/s/article/000015086?language=en_US)。
- Atlas 2026-10-14 起就是 26.7.1，11-19 把 `vibench` 拖进列表成功，和「已修好」一致。
- 停在 26.1、26.2 的用户打不开这两项。常见的绕法是包成 `.app`。

## 其他机器

| 机器 | 系统 | 系统认的程序 |
|---|---|---|
| Atlas（主机） | 26.7.1 | `~/.vibench/bin/vibench` |
| Orbit（独立主机） | 26.7.3 | 同上（按安装方式推断，没有上去测） |
| node（Atlas 的子设备） | 27.0.1 | `~/.vibench/bin/vibench-dispatcher`：子设备的后台服务直接运行它 |

主机和子设备要授权的程序**名字不同**，页面不能写死。

## Atlas 上还没查到的

- 完全磁盘访问能不能一并免掉 iCloud 云盘那个框。日志里系统总是先问完全磁盘访问、被拒才问 iCloud，所以多半可以（推测）。
- 打开屏幕录制时，系统会不会要求退出并重新打开 Vibench。会的话要结束正在跑的会话。
- 没有本地网络授权时，连接会报什么错。

这三项都放进[第一期](../app-identity.md)的实测。

## 2026-12-18 · 签名 App 的授权实测

临时 LaunchAgent 启动 Developer ID 签名的 **Vibench Spike**（`dev.vibench.spike`），由它的孙进程请求授权。用户在屏幕前核对弹窗和系统设置。下面的结果只适用于这个测试 App，正式安装仍沿用原来的程序。

macOS 27 的以下八项行为均可能与 26.7.3 不同，尚无实测结论。用户在发布后接入 node 时自行核对（D41）。

| [一期实测项](../app-identity.md) | Orbit · macOS 26.7.3 | node · macOS 27 |
|---|---|---|
| 名字、图标和用途说明 | 辅助功能弹窗和列表都显示 Vibench Spike 和图标，打开后新进程查到 `ax=1`。第一轮麦克风弹窗的名称、图标和用途说明正确，第二轮也显示测试 App 名称和说明 | 发布后再测 · 名称、图标、用途说明 |
| 孙进程的麦克风和自动化请求 | Bun 请求麦克风、控制访达，Python 请求麦克风、控制系统设置。四次都弹窗，责任 PID 都是当次 App 的 PID。两次麦克风均返回 `granted=1`，两次自动化均返回 `status=0`。用户确认麦克风和两个自动化开关都已打开 | 发布后再测 · 两种孙进程弹窗及授权归属 |
| 同标识换版 | 通过。用户确认辅助功能、麦克风、自动化、完全磁盘访问、屏幕录制的开关都保留，没有新弹窗。前后预检一致，见下表 | 发布后再测 · 换版后五处开关和再授权 |
| 完全磁盘访问打开后 | 用户用「+」添加并打开。iCloud 云盘和 Safari 容器均可打开并读取目录项（均为 `errno=0`）。是否另弹文件授权框未获用户确认。未接 U 盘，筛到 4 个候选挂载点，未尝试读取可移除卷 | 发布后再测 · 云盘、容器、可移除卷是否另弹窗 |
| 读取受保护文件前的完全磁盘访问列表 | 没有 Vibench Spike。引导时需在访达中选中 App，方便用户手动添加 | 发布后再测 · 是否需手动添加 |
| 屏幕录制和首次截屏 | 打开时没有要求退出重开。发起请求的进程已退出，新进程预检为 1，不能据此推断常驻进程会立即生效。首次截屏有再确认框，用户选 Allow。截屏退出 0，左上角 8×8 点生成 16×16 像素的非全黑图片，已删除 | 发布后再测 · 重开要求及首次再确认文案、选项 |
| 拒绝本地网络 | 连接局域网网关时弹出 Vibench Spike 的请求。用户操作前和点「不允许」后两次连接都立即返回 `errno=65 No route to host`。仅凭错误码无法判断是否已拒绝 | 发布后再测 · 拒绝前后的弹窗和错误码 |
| 请求进程退出后弹窗是否消失 | 没消失。摄像头请求进程约 15 秒后退出（`SIGALRM`，退出码 142），临时任务已卸载。用户在弹窗出现半分钟后仍能看到 Vibench Spike，随后点了「不允许」 | 发布后再测 · 退出后弹窗是否保留 |

两轮之间仅重置测试 App 的麦克风授权，让 Python 也能发起首次请求。麦克风只请求权限，不录音。自动化直接调用 `AEDeterminePermissionToAutomateTarget`，不经 `osascript`，不对目标 App 执行操作。

测试包的用途说明是「Vibench 授权测试只请求麦克风权限，不录音。」和「Vibench 测试自动化权限归属，不操作其他应用。」用户确认弹窗正确，未逐字转录。麦克风和摄像头仅供实测，正式 App 不声明也不请求（D39、D40）。

### Orbit 首次截屏的再确认框

这个额外的系统提示显示隐私和录屏图标，正文写明 App 名称。英文界面原文如下。

> “Vibench Spike” is requesting to bypass the system private window picker and directly access your screen and audio.
>
> This will allow Vibench Spike to record your screen and system audio, including personal or sensitive information that may be visible or audible.

按钮为「Allow」和「Open System Settings」。只观察了第一次，未验证重复询问的周期。

### Orbit 换版对照

两版均通过严格验签，标识、签名团队和指定要求相同。第二版替换到原路径后，只调用不发起请求的预检接口。完全磁盘访问由用户核对开关。

| 项目 | 第一版 | 第二版 |
|---|---|---|
| 主程序 SHA-256 前 12 位 | `bfa74587ebea` | `176836e92737` |
| 辅助功能 / 屏幕录制 | 1 / 1 | 1 / 1 |
| 麦克风 | 3（允许） | 3（允许） |
| 控制访达 / 控制系统设置 | 0 / 0（允许） | 0 / 0（允许） |
| 完全磁盘访问 | 开 | 开 |

已卸载临时任务，执行 `tccutil reset All dev.vibench.spike` 成功，并删除远端两版 App、截图及测试目录。

## 2026-12-22 · 本地网络的授权状态从哪读

给[本地网络查得到状态](../../2026-12-22-local-network-check.md)做的只读核对。没有改系统设置，没有发起请求。

### 系统文件里的三种取值

`/Library/Preferences/com.apple.networkextension.plist` 所有用户可读，是 NSKeyedArchiver 的二进制 plist。每个 App 一个字典，`SigningIdentifier` 指向 bundle id，两个布尔值合起来是用户的选择。

| `MulticastPreferenceSet` | `DenyMulticast` | 含义 | Atlas 26.7.1 | node 27.0.1 |
|---|---|---|---|---|
| 假 | 真 | 没选过 | 393 条，如 `dev.vibench.spike` | 62 条 |
| 真 | 假 | 允许 | 64 条，如 `dev.vibench.host`、iTerm2 | 9 条，含 `dev.vibench.host` |
| 真 | 真 | 拒绝 | 2 条，如 `org.python.python` | 没有 |

- 两台机器上每条记录都有这两个键，没见到别的组合，也没见到同一个 App 的两条记录互相矛盾。
- Atlas 上同一个 App 可能有两条，一条带路径，一条不带（459 条记录、425 个 App）。
- 文件 138 KB，读一次约 16 毫秒。

### 核对结果

| 在哪 | 怎么测 | 结果 |
|---|---|---|
| Atlas · 26.7.1 | 编译出的 `vibench-dispatcher permission-probe` 在「终端」里 check | 授权主体 `com.apple.Terminal`，本地网络 `not_determined`。文件里没有它的记录，一致 |
| Atlas · 26.7.1 | 对真实文件调 `localNetworkStatus` | `dev.vibench.host` → `granted`，`dev.vibench.spike` → `not_determined`，`org.python.python` → `denied`。425 个 App 逐个和 Python `plistlib` 的读法比，没有不一致 |
| node · 27.0.1（26A434） | 经 ssh 只读文件，做同一个调用 | `dev.vibench.host` → `granted`。格式和 26 相同，`plistlib` 的读法一致 |

macOS 27 上「拒绝」没有实例可看。拒绝、开关切换后文件多快更新，弹框还没点时是什么值，都要有人在场才能测，还没测。

### 不能用连接结果判断授权

Atlas 上 Vibench 的本地网络已经允许，从会话里连网关，80 和 9 端口仍立即返回 `errno=65 No route to host`，53 端口是 `Connection refused`，`ping` 通。这个 65 是路由器回的，和上文拒绝后的错误一样。
