---
created: 2026-11-19
tags:
  - tcc
  - privacy
  - macos
  - dispatcher
  - agent-desktop
  - verification
---

# 安装版里 Agent 做桌面验收：辅助功能、屏幕录制、自动化三种授权

2026-11-19，一个桌面 App 项目的会话由 Vibench 恢复后，Agent 要用 agent-desktop 截图、动鼠标做桌面验收，又用 `osascript` 读 Spotify 的状态，先后碰到三种授权问题。这里记下前因后果、实测和查不实的地方。

文件类的授权（iCloud 云盘、文稿、外接盘）已经写在[隐私授权 plan](../plans/2026-11-16-privacy-consent-prompts.md)和 `kb/docs/deployment.md`「隐私权限」里，本文不重复，只补桌面操作这一类。

## 结论

- **授权仍记在 `~/.vibench/bin/vibench` 名下**，和文件类授权一样，辅助功能、屏幕录制、自动化也是这样。agent-desktop、`screencapture`、`osascript` 都是 claude 的子孙进程，系统按「责任进程」判权限，也就是 launchd 直接拉起的 `vibench service-run dispatcher`。给 `vibench-dispatcher` 授权没有用。
- **辅助功能和屏幕录制要手动加**：系统设置 →「隐私与安全性」→「辅助功能」/「屏幕录制」，把 `~/.vibench/bin/vibench` 拖进去。`.vibench` 是隐藏目录，用 `open -R ~/.vibench/bin/vibench` 在 Finder 里选中它再拖最方便。加完下一次调用就生效，不用重启服务。
- **自动化（Apple Events）是另一类授权**，按「谁 → 控制哪个 app」逐对记，第一次使用时弹框。辅助功能、屏幕录制、完全磁盘访问都不覆盖它；也不能事先手动添加（「自动化」列表没有「+」，只能开关已有的条目）。终端也一样，它之所以不弹，只是以前对每个目标 app 都点过一次「允许」。
- **Agent 在无人值守时不要临时用 `osascript` 控制或查询别的 app**：框没人点，`osascript` 会挂 2 分钟后报 -1712（AppleEvent timed out），框还会弹到用户面前。

## 前因后果

### 1. 授权给错了程序

会话恢复后，`agent-desktop permissions` 报辅助功能、屏幕录制都是 denied，`screencapture` 报 `could not create image from display`。上一个会话能截图，是因为当时的宿主不同。

用户先把 `vibench-dispatcher` 加了进去，还是 denied。触发一次截图，再看 tccd 的日志：

```
/usr/bin/log show --last 10s --predicate 'process == "tccd"' --style compact | grep AUTHREQ_ATTRIBUTION
```

`com.apple.screencapture` 那条请求里写的是 `responsible_path=/Users/alice/.vibench/bin/vibench`。进程链是：

```
launchd → vibench service-run dispatcher（LaunchAgent com.vibench.dispatcher，gui/501 域，用户本人，不是 root）
        → vibench-dispatcher → claude → zsh → agent-desktop / screencapture / osascript
```

把 `vibench` 加进两个列表后，两项立刻变成 granted，验收照常进行。真实光标的 hover、点击、合成滚轮、右键菜单都正常，非 key 的 NSPanel 也能收到 `mouseMoved`。

### 2. 自动化的授权框

Agent 先后跑了两条 `osascript`：

- 09:42:14，`tell application "System Events" to (name of processes) contains "Spotify"`：立刻返回 `true`。tccd 日志里 System Events 发的 `TCCAccessRequestIndirect` 用了 2.6 秒，紧接着 09:42:16 系统设置的隐私面板（`SecurityPrivacyExtension`）刷新了一次。**推测**是弹了「vibench 想控制 System Events」，用户当场点了允许，不过没有直接证据。
- 约 09:44，`tell application "Spotify" to …`：挂了 2 分钟，报 `-1712`。这和「框弹着、没人点」的表现一致，是推测：tccd 那段日志已经查不到了（见下文「查不实的地方」）。

做不到的办法（都核实过或有明确依据）：

| 想法 | 为什么不行 |
|---|---|
| 把 `vibench` 加进「辅助功能」 | 自动化是单独的服务（`kTCCServiceAppleEvents`），辅助功能不覆盖 |
| 在「自动化」列表里手动添加 | 没有「+」按钮，条目只能由弹框产生 |
| `tccutil` | 只能 reset，不能授予 |
| 描述文件（PPPC）预授权 | 从 Catalina 起只认 MDM 下发的，自己装的不行 |
| 直接改 TCC 数据库 | 要关 SIP，不考虑（隐私授权 plan 的「不做的事」也排除了） |

能做的：用户在电脑前时，故意触发一次弹框（跑一条只读查询，比如 `tell application "Spotify" to player state`），点「允许」。之后「vibench → Spotify」留在列表里。`vibench` 是 Developer ID 签名（`dev.vibench.cli`，团队 EXAMPLE123），按 plan 里实测的「标识 + 团队」规则，升级后应该还在（**推测**：文件类授权实测过，自动化没测过）。代价是以后由 Vibench 拉起的任何 Agent 都能控制这个 app。

### 3. 会话中途两项权限又变回 denied

时间线（本机时间）：

- 约 09:30，用户把 `vibench` 加进辅助功能、屏幕录制，两项 granted。
- 09:43 前后，正常模式下的截图、悬停都还成功。
- 约 09:44 起，挂住的 Spotify `osascript` 期间及之后：agent-desktop 的点击没有生效（被测应用 日志里没有对应的事件）；之后截图报 `PERM_DENIED`，`agent-desktop permissions` 两项都是 denied。
- 10:23，`vibench upgrade` 装上 0.24.0-local.202611190223，服务重启。新会话挂在新进程下，两项又是 granted，用户没有再操作。

**原因没查实。** 排除掉的一个：一开始以为 09:43 升级替换了 `bin/vibench`，旧进程和磁盘上的新文件对不上，所以失权。这是看错了时间：

```
stat -f 'mtime %Sm | ctime %Sc | birth %SB' ~/.vibench/bin/vibench
mtime 11-19 09:43:39 | ctime 11-19 10:23:48 | birth 11-19 09:43:39
```

09:43:39 是构建时间，解包时保留了 mtime，macOS 把 birthtime 也跟着往前调。真正写进 `bin/` 的时间看 ctime，是 10:23:48。所以 09:43 时磁盘上的 `vibench` 没变。

剩下的可能（都是推测）：

- 用户在处理自动化弹框或系统设置时，改动了「辅助功能」「屏幕录制」里的条目；
- 某个授权框没点完（挂着）时，tccd 对同一个责任进程的其他服务也判否；
- 和 10:23 的重启无关，只是巧合恢复（比如用户在别处又打开了开关）。

用户没有提到自己改过。下次再遇到，按下面「下次怎么取证」现场抓。

## 查不实的地方与取证

- **tccd 的日志不落盘**：09:33 时实时查能看到 `AUTHREQ_ATTRIBUTION`、`AUTHREQ_RESULT`，事后再用 `log show` 查同一时段，一条都没有（加 `--info --debug` 也没有）。所以 09:43–09:50 的判定过程已经无从查起。
- **用户级 TCC 库读不了**：`~/Library/Application Support/com.apple.TCC/TCC.db`（自动化授权记在这里）要完全磁盘访问，经 Vibench 起的 Agent 没有。

下次怎么取证：

- 桌面验收开始前，后台开一个 `log stream --predicate 'process == "tccd"' --style compact > <scratch>/tccd.log`，一直开到验收结束，失权时对照时间点看 `AUTHREQ_RESULT` 的 `authValue` 和 `authReason`。
- 失权的那一刻同时记 `agent-desktop permissions`、`ps -o pid,lstart,command` 的进程链、`stat` 的 ctime，区分「授权被改」「责任进程换了」「二进制换了」。

## 对 Vibench 的建议（未排期，供以后取舍）

- **设备检查加一项「桌面操作授权」**：Dispatcher 自己就是责任进程，可以直接调 `AXIsProcessTrusted()` 和 `CGPreflightScreenCaptureAccess()` 报出自己的状态，不弹框、不用旁路探测。和隐私授权 plan 的「设备页检查清单」是同一个入口，可以一起做。
- **部署文档补一句**：`kb/docs/deployment.md`「隐私权限」现在只讲读文件，可以补上辅助功能、屏幕录制、自动化三类，以及「拖 `bin/vibench`，不是 `vibench-dispatcher`」。
- **自动化可以做成一次性的「预热」**：需要 Agent 控制某个 app 的用户，在设置里点一下触发弹框并当场点允许，而不是让 Agent 在无人值守时第一次撞上。
- **给 Agent 的约定**：在 Vibench 下做桌面验收，读别的 app 的状态优先看它自己的界面和日志，不临时发 Apple Events。
