# 系统授权实地调查（2026-12-17，开发主机 Atlas，macOS 26.7.1）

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

## 没查到的

- 完全磁盘访问能不能一并免掉 iCloud 云盘那个框。日志里系统总是先问完全磁盘访问、被拒才问 iCloud，所以多半可以（推测）。
- 打开屏幕录制时，系统会不会要求退出并重新打开 Vibench。会的话要结束正在跑的会话。
- 没有本地网络授权时，连接会报什么错。

这三项都放进[第一期](../app-identity.md)的实测。
