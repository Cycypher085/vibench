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
- iTerm2 能申请的权限，Vibench 都能申请。
- 以后升级不用重新授权。已经授过权的机器换过来时，会话不会卡在授权框上。

### 功能与交互

- **新装的用户**感觉不到这件事：授权框上写的就是「Vibench」。
- **已经在用的机器**（开发主机 Atlas、独立主机 Orbit）升级后一切照旧，继续用旧的身份。用户自己找一个在电脑前的时间，在终端运行 `vibench service use-app`：
  1. 说明要做什么：重新打开几个开关，最后重启一次 Dispatcher，会结束正在跑的会话。
  2. **会话照常跑着**，逐项弹出授权框或打开系统设置，列出旧身份有、新身份还没有的权限。用户点完，列表更新。
  3. 全部补齐后，问「现在切换吗？会结束 N 个进行中的会话」。确认后切换。
  4. 没补齐就停在那里，什么都没有切换。可以以后再运行。
- **反悔**：`vibench service use-app --undo` 换回旧身份，旧的授权还在。
- `vibench status` 多一行，写明当前授权记在谁名下。

### 不做的事

- 不做界面、菜单栏图标、Dock 图标。双击 `Vibench.app` 什么也不发生。
- Server 不换：它不读用户的文件，也不碰别的 App。
- 子设备留到第四期。
- 不做公证。安装包由命令行下载，没有隔离标记，不会被拦。

### 验收标准

- [ ] 新装后，辅助功能、屏幕录制的授权框和系统设置里显示「Vibench」和图标。
- [ ] 会话里的程序请求麦克风、日历时，系统弹出授权框并显示用途说明。
- [ ] 装一个更新的版本后，已有授权都还在，不再弹框。
- [ ] 旧安装升级后，不运行 `use-app` 时没有任何变化；运行过程中会话不断，权限没补齐时不切换。
- [ ] `--undo` 之后，会话照常能读 iCloud 里的配置。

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
  - entitlements 和用途说明按 iTerm2 的清单，去掉定位：自动化、麦克风、摄像头、通讯录、日历、照片；另写提醒事项、语音识别、蓝牙、本地网络的用途说明。
- **构建**：`steps.ts` 加编译（`clang`，arm64），`build.ts` 组装目录、签名，签名后再算哈希。App 用自己的版本号，内容不变就不改，升级时相同则不替换。
- **安装**：新函数 `installApp`，复制到临时名字再改名；由 `switchTo` 和 `setup` 调用。`install.sh` 归[分发 plan](../2026-12-17-distribution/index.md)，这里不改。第 2–4 步合并后按它的交接清单核对一遍，再交给分发一期。
- **plist**：`launchdServices.start` 决定 Dispatcher 用哪个程序，规则见「数据变动」。加 `AssociatedBundleIdentifiers`。`unattended.ts` 的比对用同一个函数，避免误报。
- **`use-app`**：装好 App，用一个临时 LaunchAgent（`com.vibench.permission-probe`）启动 `Vibench permission-probe`，它在新身份下查询和请求权限；旧身份的状态问正在运行的 Dispatcher。两边比较，另外实际读一遍 Claude、Codex 的配置（复用 `privacy.ts` 的位置探测）。切换后 Dispatcher 在 `health_seconds` 内没有在线，自动写回旧 plist。
- **签名检查**：`checkSigners` 把 App 的标识和团队也纳入；旧包没有 App 时跳过。
- **回滚**：旧版本的代码会写回旧 plist，授权还在旧身份上。新版本之间回滚沿用 App。
- **卸载**：删掉 App，并打印清理授权记录的命令（`tccutil reset All dev.vibench.host`），不替用户执行。

### 实施步骤

- [ ] 1. **真机实测**。在 Orbit 上用单独的标识 `dev.vibench.spike` 做一个最小的 App 和 LaunchAgent，不碰已装的 Vibench。用户在屏幕前。完成后 `tccutil reset All dev.vibench.spike` 并删干净。要回答：

  | 问题 | 不成立时 |
  |---|---|
  | 授权框和系统设置显示 App 的名字、图标、用途说明吗 | 停，报告用户 |
  | 孙进程（Bun 程序、python）请求麦克风、Apple Events，记在 App 名下并能弹框吗 | 停，报告用户 |
  | 换一个不同内容、同标识的版本，授权还在吗 | 停，报告用户 |
  | 完全磁盘访问打开后，读 iCloud 云盘、`Containers`、可移除卷还弹吗 | 改二期的说法和检查项 |
  | 没试过读受保护文件时，「完全磁盘访问」列表里有没有它 | 没有就在打开设置时同时在访达里选中它，让用户拖 |
  | 打开屏幕录制时要不要退出重开；第一次截屏的再确认框长什么样 | 改二期文案 |
  | 没有本地网络授权时，连局域网地址报什么 | 二期不做这项检查，只说明 |
  | 弹框时结束请求授权的进程，框会不会消失 | 二期改子进程的存活时间 |

  结论写进[调查](research/permissions-survey.md)。
- [ ] 1b. **在 node（macOS 27）上再跑一遍**。Orbit（macOS 26）全部通过后，用同一个测试 App 把上表逐项重做，**需要用户在 node 屏幕前或开屏幕共享**。两台系统版本不同，不能等到整体验收才发现授权行为变了。
  - 不碰 node 上已装的子设备，做完同样清理干净。
  - 判断标准和上表相同，标了「停」的不过就停下报告用户。两台结果不一样的，在调查里分系统版本记，页面文案按版本写。
  - 这一步做完再开始第 2 步。
- [ ] 2. 原生程序和它的测试
- [ ] 3. 构建、签名、`deploy/release/verify.ts` 的检查
- [ ] 4. `installApp`、plist、`unattended`、卸载
- [ ] 5. `use-app` 和 `--undo`（依赖二期的探测入口 `permission-probe`）
- [ ] 6. Orbit 上用真实的包走一遍，再在 Atlas 上切换（**先问用户**）

### 测试与验证

- **先写的测试**：
  - 原生程序：信号转给子进程、退出码一致、拒绝没列出的子命令、子进程先死时自己也退。用替身子程序，真的编译出来跑。
  - `plistContent` 和「用哪个程序」：新装、旧 plist、已切换三种；`unattended` 不误报。
  - `use-app`：缺一项时不停服务、不写 plist；切换后没在线会写回旧 plist；`--undo`。用现有的假 `ServiceControl` 和假 `launchctl`。
  - 旧版本升级到带 App 的包：沿用 `apps/cli/test/admin/` 的升级用例，确认 plist 没变。
- **命令**：`pnpm test:deploy`、`apps/cli` 的相关测试，收尾 `pnpm test --changed` 和 `pnpm typecheck`。
- **核对清单**：R2（新文件进提交，包括 App 目录里的每个文件）、R3、R8（子进程的环境变量仍是 `service-run` 的白名单）、R11（对着真实的 `launchctl`、`codesign` 跑）、R12、R13（停机时信号多传一层）。
- **真机**：Orbit 上装旧版 → 升级 → 会话照常 → `use-app` → 重启 Dispatcher → `verification-steps.md` 第 9 步（工作中重启，自动恢复）→ 再升一版，不弹框 → `--undo`。
