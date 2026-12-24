---
created: 2026-12-17
updated: 2026-12-18
tags:
  - tcc
  - permissions
  - dispatcher
  - protocol
---

# 二期：在网页上看到每项系统授权，点一下就能去打开

> 属于[新用户引导总 plan](index.md)的第二期。授权的名字按[一期](app-identity.md)的结果写，下文用「Vibench」。
>
> 2026-12-22：本地网络改成查得到，查不到的项点完不再等待，见[后续 plan](../2026-12-22-local-network-check.md)。下文「本地网络查不到」和相关的等待说明以那份为准。
>
> 2026-12-18 按 Orbit 实测（[调查](research/permissions-survey.md)）、D39/D40 和 T61 的复查改写，拆成两个 Task：**二期a（T66）** 只做探测，做完 T73（`use-app`）就能开工；**二期b（T70）** 把网页接上。1.0.0 的发布门槛要求二期完成。

## PRD

### 背景

授权缺了，Agent 只会报一句看不懂的错，或者干脆卡住。现在没有地方能看到缺什么，授权框又可能弹在一台没人看的 Mac 上。

三期已经把向导第 1 步和授权面板的样子做好（`apps/web/src/features/devices/PermissionRows.tsx`、`lib/permissions.ts`），但设备还不会报告授权，六项只能照着说明自己去系统设置里开，点不出系统框（T61）。

### 目标

- 在网页上看到每台设备每项授权的状态、缺了会怎样。
- 点一下，那台 Mac 就弹出授权框或打开系统设置对应的一页；打开开关后网页自己更新。
- 已有安装换身份时（一期 `use-app`），能分别查新旧两个身份的授权。

### 功能与交互

**授权面板**，用在设置向导第 1 步和设备页，两处同一份内容。行的样子和各状态见[三期](setup-guide.md)「一项授权的状态」，这里不改布局。

| 项 | 分组 | 写给用户的用途 | 缺了会怎样 |
|---|---|---|---|
| 完全磁盘访问（**排第一**，可以跳过） | 建议打开 | Agent 能读这台 Mac 上的文件，不用一个文件夹一个文件夹地问。**打开后，所有会话里的 Agent 都能读你的邮件、信息和 Safari 数据** | 读桌面、文稿、iCloud 云盘时弹框；没人点，会话就一直卡着 |
| 辅助功能 | 建议打开 | Agent 能点按钮、输入文字，用来操作和测试桌面 App | 桌面 App 的自动测试做不了 |
| 屏幕录制 | 建议打开 | Agent 能截屏，把界面拿给你看 | 截图失败，带截图的验收做不了 |
| 控制其他 App（System Events、访达） | 趁现在点掉 | Agent 能用脚本让别的 App 做事 | 第一次用时弹框，没人点会等 2 分钟后失败 |
| 本地网络 | 趁现在点掉 | Agent 能连你局域网里的机器 | 连不上局域网的机器和 NAS |
| 开发者工具 | 可选 | 新编译的程序第一次运行不用等系统检查 | 只是慢一点 |

- **麦克风和摄像头不列，向导里也不提这两个词**。正式 App 不声明、不请求（D39、D40）。通讯录、日历和照片保留[一期的用途说明](app-identity.md)，不提前授权。页面底部写：「当会话里的 Agent 首次请求访问通讯录、日历或照片时，macOS 会单独询问。请核对正在运行的任务，确认需要这项权限后再允许。授权对其他 Vibench 会话也生效。」
- **第 1 步每项按钮**（Orbit 实测后定的）：

  | 项 | 能查到状态吗 | 点「去打开」时 Mac 上发生什么 | 拒绝过 / 没看到框时 |
  |---|---|---|---|
  | 完全磁盘访问 | 能（有没有，分不清拒绝和没问过） | **没有系统框**。打开「完全磁盘访问」那一页，同时在访达里选中授权主体。**列表里通常没有 Vibench**（Orbit 首次查看就没有），要按「+」添加或从访达拖入 | 同左 |
  | 辅助功能 | 能（同上） | 第一次弹系统框（「打开系统设置」/「拒绝」），Vibench 同时出现在列表里 | 再点只打开那一页 |
  | 屏幕录制 | 能（同上） | 第一次弹系统框，Vibench 出现在列表里。打开后 Vibench 截一次屏，**会再弹一个「绕过窗口选择器」的确认框**（按钮 Allow / Open System Settings），提前说是同一件事 | 再点只打开那一页 |
  | 控制其他 App | 能，分得清允许、拒绝、没问过；目标没运行时查不到 | 依次弹「控制访达」「控制 System Events」两个框 | 拒绝过的不再弹，打开「自动化」那一页 |
  | 本地网络 | **查不到**。Orbit 上点选前和拒绝后都是 `errno 65`，不能凭连接失败判断 | 连一次局域网网关，第一次弹框。点完收成「点过了，系统不让查结果」 | 打开「本地网络」那一页。没连局域网时说「现在没连局域网，连上后再点」 |
  | 开发者工具 | 查不到 | 没有系统框，打开那一页并在访达里选中授权主体，要按「+」添加 | 同左 |

- **完全磁盘访问**的等待说明写成：「列表里通常没有 Vibench。点列表下面的「+」，按 ⇧⌘G 粘贴 `<授权主体的路径>`，选中 Vibench 后打开开关；也可以把访达里已经选中的 Vibench 直接拖进列表。」路径可复制。名称和路径都用这台设备报告的授权主体（dev 里是终端）。
- **按钮变成「等你在『Atlas』上打开…」**，打开后几秒内变成「已允许」。等 2 分钟没等到，恢复按钮，给出手动路径，并提示「『Atlas』上可能还开着系统授权窗口。先处理它，再点『重新检查』。」（Orbit：请求进程退出后弹窗仍在。）不自动再弹。
- **永远写设备名**：用户可能正拿着手机。屏幕锁着时不弹，提示「『Atlas』锁着屏，先解锁」。
- **屏幕录制打开时要不要退出重开**：Orbit 没有要求。万一系统要求，页面提醒已有会话的用户先选「稍后」，重启 Dispatcher 会结束正在运行的会话。
- **没有完全磁盘访问时**，多一行「Agent 的配置文件」（三期已做）：配置在 iCloud 云盘等位置又没授权时标红，写明哪个 Agent 会卡住。
- **查不到的**（本地网络、开发者工具）写「查不到」，不写「已允许」。授权记在终端名下时本地网络「不适用」。

其他入口：

- `vibench status` 多一行授权记在谁名下，列出没打开的建议项和在哪打开（二期a）。
- **挪后**：会话因为授权卡住时，报错后面加「去授权」链接。1.0.0 之后再做，记进 `kb/next-up.md`。

### 不做的事

- 不替用户点开关，不改系统的授权数据库，不用私有接口。
- 缺授权不算设备「未就绪」，不拦开工。
- 不推送通知。
- 不猜 Agent 的输出里哪句是授权错误。
- 子设备的面板（四期）。macOS 27 上的系统行为不专门测（D41）；走查在 node（macOS 27）上顺带看到的差异照记。

### 验收标准

真机上只确认按钮接通了（见「真机走查」）。系统本身的行为（弹窗归属、换版保留、本地网络的 65、弹窗不随进程消失、截屏再确认框）2026-12-18 已在独立主机上实测过，不再重复验。

- [x] 真机上走完六项授权。可查询的项显示「已允许」，本地网络和开发者工具显示「点过了」。实测记录见下文 F6。
- [ ] 完全磁盘访问是第一项，代价那句话不用展开就能看到；照着页面的话用「+」能加上；不打开也能继续。
- [ ] 屏幕录制打开后的再确认框，页面在它出现前说过。
- [ ] 锁屏、离线、拒绝过、查不到、等不到各有说法（自动测试和故事验，不上真机）。
- [ ] 从终端起的 dev 环境，页面写的是终端的名字，不是 Vibench。
- [ ] 向导和设备页里没有「麦克风」「摄像头」。
- [ ] `use-app` 能分别拿到旧身份（正在运行的 Dispatcher）和新身份（App 启动的探测）的结果（T73 验）。

## Tech Design

### 方案

协议加两条命令。Dispatcher 收到后用自己的隐藏入口 `permission-probe` 起一个子进程，由它调用系统接口，打印一行 JSON。`use-app` 用临时 LaunchAgent 经 `Vibench.app` 启动同一个入口，得到新身份下的结果。

```
Web ─HTTP→ Server ─permission.check / request→ Dispatcher ─spawn→ vibench-dispatcher permission-probe   （旧身份 = Dispatcher 所在的那棵树）
vibench service use-app ─launchctl→ Vibench.app/Contents/MacOS/Vibench permission-probe → vibench-dispatcher permission-probe   （新身份，T73）
vibench status / use-app ─owner socket permission_check→ Server → 本机 Dispatcher
```

| # | 决定 | 理由 / 否决的备选 |
|---|---|---|
| P1 | 系统接口经 `bun:ffi` 在子进程里调用 | dev、`pnpm stack`、子设备都没有 App，也要能查。写进一期的原生程序就只有安装版能用。Dispatcher 已在签名包里用 `bun:ffi`（`durable-sync.ts`，靠 `allow-jit`） |
| P2 | 命令只接受枚举的授权名，系统设置的地址写死在设备侧 | 设备不执行 Server 给的任意地址 |
| P3 | 查询**绝不弹框**，弹框只发生在用户点了按钮之后 | 会弹框的查询不能自动做，更不能定时做 |
| P4 | 面板打开且有项在等时，每 2 秒复查一次，最多 2 分钟 | 系统没有授权变化的通知。平时只在设备连上和点「重新检查」时查 |
| P5 | 哪些「建议」、文案怎么写，都在 Web 和 Server | 设备只报系统的事实，不出现向导、步骤、建议（「设备侧不出现业务的名字」） |
| P6 | 探测的输入走 stdin、输出走 stdout，命令行不带参数 | 一期的 `main.c` 只认 `permission-probe` 一个词、拒绝附加参数（A4）；它 fork 后原样留下 stdin/stdout，LaunchAgent 用 `StandardInPath`/`StandardOutPath` 接上。**不改 App、不重签** |
| P7 | 请求先预检再动手 | 已允许的直接回 `already_granted`；拒绝过的直接开设置页；只有真会弹框时才回 `prompted` |

### 数据变动

- `devices` 加 `permission_report`（JSON，可空）：查询时间、授权主体、锁屏、每项状态。迁移只加一个可空列。

### 接口变动

**协议**（`PROTOCOL_VERSION` 41 → 42）：

| 命令 | 参数 | 结果 |
|---|---|---|
| `permission.check` | 无 | `holder { name, path, bundleId }`、`screenLocked`、`items [{ id, status }]` |
| `permission.request` | `id`，`mode`（`ask` 默认 / `settings`） | `outcome` |

- `id`：`full_disk_access`、`accessibility`、`screen_recording`、`automation_system_events`、`automation_finder`、`local_network`、`developer_tools`
- `status`：`granted`、`denied`、`not_determined`、`unknown`
- `outcome`：`already_granted`、`prompted`、`settings_opened`、`screen_locked`、`unavailable`（本地网络：没有局域网网关，弹不出框）
- `mode: settings` 和 `unavailable` 用户 2026-12-18 确认（Q143）。前者是因为辅助功能、屏幕录制的系统框每个身份只弹一次，之后再请求什么都不发生，网页得有「打开系统设置」这条路；后者是因为没连局域网时本地网络弹不出框，回 `prompted` 会让页面白等 2 分钟。

**探测子进程的约定**（Dispatcher 和 T73 的 CLI 共用，结构从 `@vibench/protocol` 导出）：

- 入口 `vibench-dispatcher permission-probe`，不带参数。从 stdin 读一个 JSON（≤4 KB，读到 EOF）：`{ "op": "check" }` 或 `{ "op": "request", "id": …, "mode": … }`。不认识的输入退出 64，不输出。
- check：打印一行 `permission.check` 的结果后退出 0，5 秒内完成。
- request：立刻打印一行 `{ "outcome": … }`；`prompted` 时进程留着等用户（最多 120 秒，自己计时退出），其余结果打印后就退出。
- 安装目录、授权主体从自己的可执行文件路径和父进程链推，不读环境变量。
- 替身：Dispatcher 看到 `VIBENCH_PERMISSION_PROBE` 就用它指的程序代替自己，约定相同。正式入口本身不读这个变量。

**owner socket**（CLI ↔ Server，同一个二进制里，不算 Web 的接口）：

- 新命令 `permission_check`：对本机（loopback）Dispatcher 现查一次，返回 `{ report, sessions: { working, waiting } }`；Dispatcher 不在线、超时报错，不回旧报告。
- `server_status` 的本机设备带上存着的 `permissions`，给 `vibench status` 用。

**HTTP**（`API_VERSION` 取下一个号，现在 139）：

- `DeviceDetail` 加 `permissions`（没查过为 `null`），带 `stale`（设备离线，或报告早于这次连上）。
- `POST /api/devices/:id/permissions/check` → 更新后的设备详情
- `POST /api/devices/:id/permissions/:permission/request`（body 可带 `mode`）→ `{ outcome }`。`:permission` 用协议的 id，另接受 `automation`：Server 对两个自动化目标里没允许的各发一次。
- 设备离线、命令超时沿用现有错误码，不新增。

### 风险与待定

- **真机走查在 node 的原账号上做**（D47、D48）：先在 Atlas 的 live 上移除它这台子设备、把原账号的 `~/.vibench` 挪去备份，再用本地签名包和 `install.sh --package` 装主机，不依赖落地页的安装命令，见「真机走查」。移除改的是 live 的数据，动手前问用户。一期的 `use-app` 第一次实跑在 Atlas 的 live 上（D48），见一期第 6 步。
- **macOS 分不清「拒绝过」和「没问过」**：辅助功能、屏幕录制、完全磁盘访问只查得到有没有，没有时一律 `not_determined`。网页先请求，等待说明里一直有「没看到框？打开系统设置」。
- **本地网络只保留「去点掉」和 `unknown`**。Orbit 在用户处理弹窗之前和拒绝之后都返回 `No route to host`（65）。
- **请求进程退出后系统框可能还在**（Orbit 摄像头那次）。超时只结束等待，不判断拒绝，不自动再请求。
- **系统设置的地址没有文档保证**。打开失败或开错页时，页面上始终有文字路径兜底。
- **`bun:ffi` 读系统常量**：`AXIsProcessTrustedWithOptions` 的参数字典要用系统的 `kAXTrustedCheckOptionPrompt` 和 `kCFTypeDictionaryKeyCallBacks`（数据符号，不是函数），自己造的字符串键查不到。用 `dlsym` 取地址再读指针；实现时第一件事是在本机 check 里证明这条路通。不通就停下报告，不换成私有接口。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- 协议 v41，API 139。`device.check` 是现有的设备检查（`apps/dispatcher/src/commands/checks.ts`），Server 的 `DeviceChecks.run`（`apps/server/src/domain/device-checks.ts`）在设备连上和手动时跑，结果存 `devices.check_report`。
- `apps/dispatcher/src/privacy.ts` 已能判断一个位置是不是在等授权，用会被结束的子进程去读。
- `apps/dispatcher/src/main.ts` 已有 `ssh-gate` 这类只给程序用的入口。
- `deploy/release/app/main.c` 收到 `permission-probe` 就启动同一安装目录的 `bin/vibench-dispatcher permission-probe`，不带别的参数，不动 stdin/stdout。
- owner socket 的命令在 `apps/server/src/relay/rpc.ts`（`hostCommands`），CLI 一侧在 `apps/cli/src/admin/owner.ts`；`server_status` 已有本机设备和会话数。
- Web：`lib/permissions.ts` 有状态推导和文案，`PermissionRows.tsx` 有面板，`PermissionsStep.tsx` 现在传的是 `UNASKED`（没有报告，只写手动路径）。类型是 Web 自己声明的，二期b 换成 `@vibench/http`。
- 各项的查询方法在 [permission-preflight.py](research/permission-preflight.py) 和 Orbit 的 `probe.m`（`tmp/2026-12-17-app-identity/`）里跑通过。

### 每一项怎么查、怎么请求

| id | 查（不弹框） | 请求 |
|---|---|---|
| `full_disk_access` | 能不能打开用户的 `~/Library/Application Support/com.apple.TCC/TCC.db`：能 `granted`，否则 `not_determined` | 打开「完全磁盘访问」那一页 + `open -R <授权主体路径>`，回 `settings_opened` |
| `accessibility` | `AXIsProcessTrusted` | 已允许回 `already_granted`；否则 `mode=ask` 调 `AXIsProcessTrustedWithOptions(prompt)` 回 `prompted`，`mode=settings` 开那一页 |
| `screen_recording` | `CGPreflightScreenCaptureAccess` | 没允许：`mode=ask` 调 `CGRequestScreenCaptureAccess` 回 `prompted`。**已允许**：截左上角 8×8 点（照 Orbit 的做法，写到私有临时目录后立刻删），引出「绕过窗口选择器」的确认框，回 `prompted` |
| `automation_finder`、`automation_system_events` | `AEDeterminePermissionToAutomateTarget(ask=false)`：0 `granted`，-1743 `denied`，-1744 `not_determined`，目标没运行 `unknown` | 先确保目标在运行（System Events 用 `open -gj -b com.apple.systemevents`），预检：允许回 `already_granted`，拒绝开「自动化」那一页，没问过则打印 `prompted` 后以 `ask=true` 调用（会一直等到用户点） |
| `local_network` | 一律 `unknown` | 从 `ipconfig getoption <默认网卡> router` 取网关，不在 10/8、172.16/12、192.168/16 里回 `unavailable`；否则打印 `prompted`，TCP 连一次 80 端口（20 秒超时）。`mode=settings` 开「本地网络」那一页 |
| `developer_tools` | 一律 `unknown` | 打开「开发者工具」那一页 + `open -R <授权主体路径>`，回 `settings_opened` |

- 锁屏看 `CGSessionCopyCurrentDictionary` 的 `CGSSessionScreenIsLocked`。锁屏时所有请求回 `screen_locked`，不弹也不开设置。
- **授权主体**：沿父进程链往上找第一个在 `*.app/Contents/MacOS/` 里的程序，读它的 `Info.plist` 取名字和 bundle id；找不到时取 launchd 下面的第一个程序（旧安装是 `bin/vibench`，`bundleId` 为 null）。
- 系统设置的地址用 `x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_AllFiles` 这一类（`Privacy_Accessibility`、`Privacy_ScreenCapture`、`Privacy_Automation`、`Privacy_LocalNetwork`、`Privacy_DevTools`），写死在设备侧。真机走查时逐个核对开对了页。

### 逻辑变动

**二期a（T66）**

- `apps/dispatcher/src/permissions/`：探测入口、每一项的查和请求、授权主体、调起子进程。Dispatcher 起子进程时环境走现有白名单（R8），只结束自己起的子进程；Dispatcher 停机时结束还在等的请求子进程。
- 请求子进程：同一项同时只有一个，重复请求直接回 `prompted`；Dispatcher 这一侧 125 秒强制结束。命令本身拿到第一行就返回。
- 子进程崩溃、超时、输出不是 JSON：那一项（check 时是全部）报 `unknown`，不影响别的项，不当成命令失败。
- 替身 `apps/dispatcher/test/support/fake-permission-probe.ts`：状态来自 `VIBENCH_FAKE_PERMISSIONS` 指的 JSON 文件，请求后按设定的延迟把那一项改成 `granted`，也能设成锁屏、崩溃、超时。`pnpm stack` 默认设 `VIBENCH_PERMISSION_PROBE` 指向它。
- Server `apps/server/src/domain/device-permissions.ts`：查询、请求、存报告、推送设备变化（沿用现有的设备推送，结构变化归二期b）。设备连上时和 `deviceChecks.run` 一起跑，两者互不影响；重新连上后丢弃上一条连接晚到的结果（和 `DeviceChecks` 同样的规则）。owner 命令 `permission_check`。
- CLI：`status.ts` 读 `server_status` 里存的报告，`--json` 加 `permissionHolder`；终端里不自己查（那会查到终端的授权）。

**二期b（T70）**

- HTTP 路由、输出映射、`api-contract.ts`。
- `setup-guide` 的 `permissionsGranted`：三项建议都 `granted`。
- Web：`lib/permissions.ts` 改用 `@vibench/http` 的类型。自动化一行的合并：两个都 `granted` 为允许；有一个 `denied` 为拒绝过；其余（含目标没运行的 `unknown`）为没打开。请求 `automation` 时页面说会先后弹两个框（已有）。
- 一个 hook 管查、请求、等待（`PermissionAsks`，同时只有一项在等），等待时每 2 秒复查，2 分钟没等到转 `late`；面板重新挂载后仍在等（R9）。outcome 到状态：`prompted`/`settings_opened` 进等待；`screen_locked` 进锁屏；`unavailable` 显示没连局域网；`already_granted` 立刻复查。
- 屏幕录制在等待中变成 `granted` 时，自动发一次 `request(screen_recording)` 截屏，行上留一句「『Atlas』上可能弹出『绕过窗口选择器』的框，点『允许』（Allow）」。
- 等待说明里「没看到框？」的链接发 `mode=settings`。
- 设备页加「系统授权」一节，用同一个面板。

**文案改动**（二期b，文字在 `lib/permissions.ts` 和 `PermissionRows.tsx`）

| 位置 | 现在 | 改成 |
|---|---|---|
| `PermissionsStep` 底部 | 麦克风、摄像头、日历等现在不用给。用到时 macOS 会单独问你。 | PRD 里通讯录、日历、照片那句 |
| 完全磁盘访问的等待说明 | 在系统设置里打开 Vibench 旁边的开关 | PRD 里「列表里通常没有 Vibench…」那段，路径可复制 |
| 开发者工具的等待说明 | 同上 | 列表里没有就按「+」添加，同样给路径 |
| 没等到（`late`） | 等了 2 分钟，还没看到它打开… | 加「『Atlas』上可能还开着系统授权窗口。先处理它，再点『重新检查』。」 |
| 本地网络 `unavailable` | 无 | 「『Atlas』现在没连局域网，连上后再点。」 |

### 实施步骤

- [x] **二期a（T66）**：协议、Dispatcher 探测和替身、Server 存报告和 owner 命令、`vibench status`。
- [x] **二期b（T70）**：HTTP 契约 `1e116e5d`，向导、设备页、故事和文档 `79949e56`。
- [x] **真机走查**：2026-12-18 用户在 node 的原账号上完成 F6，见下文。

T73 开工的条件，即二期a 交付到这个程度：

1. 协议和探测子进程的约定已合入，结构能从 `@vibench/protocol` 引用（T73 给 `apps/cli` 加这个依赖）。
2. `vibench-dispatcher permission-probe` 的 check 和 request 是真实现（本机 check 核对过），替身程序能按配置返回不同结果，证明「两种身份分别返回不同结果」。
3. owner 命令 `permission_check` 能拿到本机 Dispatcher 的新结果和会话数；`vibench status --json` 有 `permissionHolder`。
4. 写进了 `kb/docs/dispatcher-protocol.md`。

### 共享的路径归谁

| 路径 | 归 | 说明 |
|---|---|---|
| `packages/protocol`、`apps/dispatcher/src/{permissions/,main.ts}`、Dispatcher 的命令接线 | T66 | |
| `apps/server/src/domain/device-permissions.ts`、`db/schema.ts` 与新迁移、`relay/{rpc,host}.ts` 的 owner 命令 | T66 | |
| `apps/cli/src/admin/{owner,status}.ts`、`apps/e2e/src/stack.ts` 的替身变量 | T66 | T73 之后在 `owner.ts` 只调用，不改 |
| `packages/http`、`apps/server/src/http/`、`api-contract.ts`、`apps/server/src/domain/setup-guide/` | T70 | `API_VERSION` 先合并的先取号 |
| `apps/web/src/{lib/permissions.ts,features/devices/,features/setup-guide/PermissionsStep.tsx,storybook/fake-server/}`、`app/queries.ts` 新增的 hook | T70 | 不碰 `lib/shell-protocol.ts`（T15） |
| `apps/cli/src/admin/{cli,ops}.ts`、新的切换模块、`apps/cli/package.json` 的依赖 | T73 | `package.json` 的版本号归 T15，1.0.0 之后才改 |
| `deploy/release/app/` | 不改 | 一期的 App 已够用（P6） |

### 测试与验证

- **先写的测试**：
  - 二期a：每种探测结果到状态的映射（含 AE 的错误码）；子进程崩溃、超时、输出不是 JSON 时报 `unknown`，不影响别的项；锁屏时不发起请求；同一项重复请求只起一个子进程；120 / 125 秒上限用假时钟；stdin 不认识时退出 64；授权主体从一串假的父进程推出来（App、旧 `bin/vibench`、终端三种）；Server 离线报错、旧报告标 `stale`、重新连上时丢弃晚到的结果；owner 命令在 Dispatcher 离线时报错，不回旧报告。
  - 二期b：状态推导（自动化合并、`unavailable`、终端名下本地网络不适用）；hook 的 2 秒 / 2 分钟用假时钟；重新挂载仍在等；对照测试：协议的 `id` 列表和 Web 文案表一一对应，少一项就失败；建议项只有一处来源或两边对照。
- **故事**：全部允许、全部没有、等待中（含屏幕录制的再确认说明、完全磁盘访问的「+」说明）、锁屏、离线、没查过、拒绝过、查不到。
- **命令**：相关文件；二期a 收尾 `pnpm test:remote unit --changed`；二期b 另跑 `pnpm test:remote stories`；根目录 `pnpm typecheck`。
- **核对清单**：R1（FakeServer 和 e2e 跟上）、R2、R3、R5（命令超时时用户可能已经看到框）、R6、R7（状态文字只推导一次）、R8、R9、R12、R13。
- **对着真实的 claude 走查**（`pnpm stack`、替身，不用 dev 组；按 `kb/docs/verification-steps.md`）：
  - 二期a：第 1 步登录后，库里本机设备有 `permission_report`；第 9 步工作中 `dispatcher stop/start`，会话照常自动恢复，报告在重新连上后更新，旧连接晚到的结果不覆盖新的。
  - 二期b：「设置向导」A 走到底，第 1 步改成逐项点而不是先跳过；新加的 D：每一项点一下 → 等待 → 替身改成允许后 5 秒内变「已允许」；第 9 步重启 Dispatcher 后面板照常。锁屏、离线、拒绝过、等不到只在故事和自动测试里验。
- **本机只读的真机检查**（二期a，agent 自己做，在开发主机 Atlas 上）：编译出的 `vibench-dispatcher` 在终端跑 check，结果和这台机器终端已知的授权对得上。不发 request。

### 机器

plan 里的机器名是示意名。真实机器名和登录方式在维护者的本地运维清单（仓库外 kb.private 的 `vibench/kb/docs/local-operations.md`「机器」表），执行前按它对上，报给用户的结论和步骤一律写真实机器名。

| 示意名 | 是哪台 | 本期用到的地方 |
|---|---|---|
| Atlas | 开发主机，Mac mini，同时跑 dev 和 live | T66 的只读 check；构建签名包、经 ssh 拷给 node；在它的 live 上移除 node 这台子设备。授权面板不在它的 live 上走查（D47）。一期的 `use-app` 第一次实跑在它的 live 上（D48，见[一期](app-identity.md)第 6 步） |
| Orbit | 独立主机，MacBook，单独的安装版，经中转配对；2026-12-18 的授权实测就在它上面 | 本期不用，照 D43 等 1.0.0 再升级 |
| node | macOS 27。**原是 Atlas 的 live 子设备，按 D48 解除**，原账号改装主机，作稳定版的验收机（Q18、D42）。这个账号也是 `pnpm test:remote` 的远程测试机（`git config vibench.remoteTestHost`） | **本期的授权真机走查在它的原账号上做**（D47、D48）。T71 的整体验收也在它上面，1.0.0 之后 |

**以后换 Linux 当子设备**（用户 2026-12-18 说的，本期不做）：目前子设备链路**只支持 macOS arm64**，要另起 plan。依据：Server 只提供 `/dispatcher/download/darwin-arm64` 和 `/cli/download/darwin-arm64`；子设备安装脚本（`apps/server/src/http/dispatcher-install.ts`）和 Dispatcher 的 `service install`（`apps/dispatcher/src/service.ts`）只会用 `launchctl`；发布包只编 `darwin-arm64`（`deploy/release/manifest.ts` 的 `PLATFORM`）。协议的 hello 已经报 `os`、`arch`，Server 记了这两个字段，但没有按它分支。要做的至少有：交叉编译 Linux 的两个二进制并提供下载、systemd 用户服务、Linux 的安装脚本，再逐一排查只在 macOS 上成立的部分（`privacy.ts` 和本期的授权探测、进程登记读的启动时间、Claude 代理和 herdr 的假设）。已记进 `kb/todo.md`。

### 真机走查（用户必须在场）

二期b 的最后一步。只确认网页上的按钮接通了：按 2026-12-18 实测时的方式操作，每项点一下能弹出系统框或打开对的设置页，打开后页面变「已允许」。系统本身的行为那次已经测过，不重复；手机上点、锁屏、等不到、关掉再查都不上真机。

**在 node 的原账号上做**（D47、D48）。先解除它的子设备身份，再装本期的包。不在 Atlas 的 live 上走查；Orbit 照 D43 不动。node 上是新装，一开始就是 App 身份，所以一期的 `use-app` 不在这一场（它在 Atlas 的 live 上，见[一期](app-identity.md)第 6 步）。

**为什么不等安装命令**：落地页的 `install.sh` 要 1.0.0 发出才有，而本期是 1.0.0 的门槛。所以用 Atlas 上构建的签名包，拷到 node 上，用安装脚本的 `--package` 装。这条路作者日常发布就在用（`kb/docs/deployment.md`「`install.sh`」），没有硬障碍：不需要先发版、不需要公证（`scp` 拷过去的文件没有隔离标记，脚本也会清一次），签名团队照常核对。发布 plan 里说「用 `--package` 装只算预演」，指的是不能当 T71 的首次安装证据，不影响本期只看按钮的走查。

#### 第一段：解除 node 的子设备身份

**要先问用户**：这一段改 live 的数据（Atlas 的 live 库里把这台设备标成已移除），还要挪 node 上的文件。用户在 D48 定了要解除，但按 `AGENTS.md`「改 live 的数据先经用户明确同意」，动手前把下面「会改什么」发给 Router，用户点头后再做。

**会改什么，不会改什么**（2026-12-18 只读查过 live 库，动手前再查一次）：

- live 库里 node 这台设备：不是任何项目的主设备、没有会话、没有设备库副本会话、没有对主设备的访问授权，四项都是 0。移除只把这一行标成已移除、清掉它的凭据、断开连接（`DeviceService.remove`），这行和它的采样、存储记录都留着，不删。
- live 上别的设备、项目、会话都不受影响；不重启 live 的 Server 和 Dispatcher，正在跑的会话不中断。
- Atlas 的 live 留着子设备入口（`devices.bind`）不动：关它要重启 live 的 Server，现在没必要。以后要关另说。

**步骤**（「agent」是执行 T70 的 Worker）：

1. **agent，Atlas，只读**：`sqlite3 -readonly 'file:<live 库>?mode=ro'` 按 node 的设备 id 再数一遍 `projects`、`sessions`、`as_replica_sessions`、`device_access`，都是 0 才继续；不是 0 就停下报告。在 Atlas 上 `pnpm test:remote status` 确认 node 上没有远程测试在跑或排队。
2. **用户，Atlas 的 live 页面**：在设备页（旧版 `/v1` 的设备页）打开 node，点「移除」。用户也可以明确授权 agent 用 `pnpm live-browser` 代点（先读 `kb/docs/live-browser.md`）。之后设备列表里 node 显示已移除，Atlas 自己照常在线。
3. **agent，经 ssh 到 node 的原账号**：
   - `launchctl bootout "gui/$(id -u)/com.vibench.dispatcher"` 停掉子设备的 Dispatcher（移除后它连 Server 会收到 4401）。ssh 里停不掉就请用户在 node 的终端里跑同一条。
   - 建 `~/vibench-subdevice-backup-<日期>/`，把 `~/.vibench` 整个移进去（`mv`，不删），把 `~/Library/LaunchAgents/com.vibench.dispatcher.plist` 也移进去；有旧位置 `~/.config/vibench/` 的也一并移走。**必须移走**：新装主机的 `vibench setup` 看到 `~/.vibench/dispatcher.toml` 里已有凭据和 Server 地址就不再配对，会接着连 Atlas 的 live；两边的 LaunchAgent 名字也相同。
   - 不读 `dispatcher.toml`（有凭据），不动 `~/.zprofile` 里的 PATH 行（新装用的是同一行），不碰 `~/vibench-remote/`（远程测试的目录）。
   - 备份留到 1.0.0 发完再说，删不删由用户定。
4. 以后要把 node 重新接成子设备，按 `kb/docs/multi-device.md`「安装、重跑和重新配对」重新配对，不用这份备份。

#### 第二段：装本期的包，走向导第 1 步

1. **agent，Atlas**：T66、T70 合入 master 后，从那个提交构建签名包：
   ```bash
   VIBENCH_CODESIGN_IDENTITY='<Developer ID Application 身份>' pnpm release build --ref <提交>
   pnpm release verify tmp/releases/vibench/vibench-<版本>-darwin-arm64.tar.gz
   ```
   版本号自动是 `<x.y.z>-local.<时间>`，比 1.0.0 小，以后能正常升到 1.0.0。不发 live，不跑 `deploy_all.sh`。
2. **agent，Atlas → node**：经 ssh 在 node 原账号里建 `~/vibench-candidate/<版本>/`，用 `scp` 拷进三个文件：包 `vibench-<版本>-darwin-arm64.tar.gz`、旁边的 `vibench-<版本>-darwin-arm64.release.json`、同一提交的 `deploy/release/install.sh`（`git show <提交>:deploy/release/install.sh` 导出）。在 node 上 `shasum -a 256` 核对包和 `release.json` 里的一致。不装工具。
3. **用户，坐在 node 前或开屏幕共享**（图形界面里打开「终端」，**不要经 ssh 装**：后台服务和授权框都要图形登录）：
   ```bash
   sh ~/vibench-candidate/<版本>/install.sh --package ~/vibench-candidate/<版本>/vibench-<版本>-darwin-arm64.tar.gz
   ```
   新装时脚本自己进入 `vibench setup`：
   - 账号：随便设一个用户名和密码，记下来。
   - 中转：选「先跳过」，本期不用手机，不消耗邀请码。
   - Claude 代理：回车（写 `none`）。
   - 启动 Dispatcher 前提示「可能会弹出几个授权框，先别急着点」：先别点，记下弹了什么，再进向导。
   setup 结束会打开浏览器到设置向导。
4. **用户，浏览器**：在向导第 1 步走下表，每行回一句话给 agent。agent 把结果和 node 的系统版本、包版本写回本节下面。
5. **之后**：第 1 步之后的向导可以关掉（「以后再说」）。这份安装留着，1.0.0 时由 T15 从它升级验收。改 `kb/docs/multi-device.md`「现有的机器」里 node 的角色（不再是 live 子设备），提醒维护者改本地运维清单。

| # | 做什么（用户点，做法同 12-18 实测） | 通过条件 |
|---|---|---|
| 1 | 看向导第 1 步 | 授权主体写的是 Vibench；六项都是没打开或查不到 |
| 2 | 逐个点一下：完全磁盘访问用「+」添加（⇧⌘G 粘贴页面给的路径，或从访达拖入），辅助功能、屏幕录制、控制其他 App、本地网络在弹框里允许，开发者工具用「+」添加 | 每项都弹出了框或打开了对的设置页；屏幕录制的再确认框出现前页面已说明 |
| 3 | 看页面 | 能查的几项几秒内变「已允许」，不用刷新；本地网络、开发者工具收成「点过了」 |

- **node 是 macOS 27**，2026-12-18 的实测在 26.7.3 上。某个按钮在 27 上弹不出框或开错页，停下报告，不当场改方案；看到的和 26.7.3 不同的地方顺手记进[调查](research/permissions-survey.md)的 node 那一列（D41 原定发布后再测的那些项）。
- 授权按账号记，原账号里旧的子设备程序（`dev.vibench.dispatcher`）以前拿到的授权不算到新 App 头上，所以这里仍是从零开始。
- 正式 App 不测麦克风、摄像头，不预先请求通讯录、日历、照片。
- 每次操作前按 `~/.claude/docs/DESKTOP_APP_TESTING.md`、`kb/docs/multi-device.md` 和本地运维清单核对。远程测试和这份安装共用一个账号，测试的守卫本来就不写 `~/.vibench`；装好后跑一次 `pnpm test:remote unit --changed` 之类的远程命令前先看 `vibench status`，确认测试没有动它。

#### F6 结果（2026-12-18）

用户在 node 原账号的图形终端上走完安装和授权。系统为 macOS 27.0.1，使用本地签名包 `0.33.12-local.202612180915`（`cfba5d8d`）。用户已添加第一个项目并启动首个 Coordinator 会话，反馈当时运行正常。会话仍在运行，尚无最终结果。

第一次用 `0.33.11-local.202612180525` 安装时，输入用户名后只剩空行。伪终端对照复现了 Bun 从 `/dev/tty` 异步读不到输入的问题。T94 让安装脚本沿用实际终端，管道安装则打开控制终端的设备节点。密码和邀请码先关回显，再提示「输入不显示」。新包通过 `install.sh --package` 自动进入设置，密码提示正常，KI-187 关闭。

| 走查 | 用户确认的结果 |
|---|---|
| 1. 进入向导第 1 步 | 通过。安装后进入授权面板，未报告授权主体或初始状态异常。 |
| 2. 逐项授权 | 通过。用户确认六项授权均已处理，未报告按钮无响应或设置页打开错误。 |
| 3. 回看面板 | 通过。用户确认授权完成，已继续添加项目并启动会话。 |

用户整体确认三步完成，没有逐项记录弹框原文、初始值或刷新耗时。「点过了」只表示用户已处理，不能据此确认系统开关值。锁屏、离线、拒绝、超时等由故事和自动测试覆盖。此次未在真机上测试手机操作、关闭后复查、跨版本保留授权或从公开站点安装。稳定版安装与升级仍按发布计划单独验证。

### 要更新的文档

`kb/docs/dispatcher-protocol.md`（两条命令、探测约定、替身，T66）、`dispatcher-internals.md`（T66）、`deployment.md`「隐私权限」（status 那一行，T66）、`server-api.md`（T70）、`glossary.md`（T70）、`verification-steps.md`「设置向导」D（T70）、`kb/next-up.md`（「去授权」链接挪到 1.0.0 之后，T70）。
