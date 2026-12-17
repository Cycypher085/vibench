---
created: 2026-12-17
tags:
  - tcc
  - permissions
  - dispatcher
  - protocol
---

# 二期：在网页上看到每项系统授权，点一下就能去打开

> 属于[新用户引导总 plan](index.md)的第二期。授权的名字按[一期](app-identity.md)的结果写，下文用「Vibench」。

## PRD

### 背景

授权缺了，Agent 只会报一句看不懂的错，或者干脆卡住。现在没有地方能看到缺什么，授权框又可能弹在一台没人看的 Mac 上。

### 目标

- 在网页上看到每台设备每项授权的状态、缺了会怎样。
- 点一下，那台 Mac 就弹出授权框或打开系统设置对应的一页；打开开关后网页自己更新。

### 功能与交互

**授权面板**，用在设置向导第 1 步和设备页，两处同一份内容。每项一行：名字、状态、一句用途、一个按钮。

| 项 | 分组 | 写给用户的用途 | 缺了会怎样 |
|---|---|---|---|
| 完全磁盘访问（**排第一**，可以跳过） | 建议打开 | Agent 能读这台 Mac 上的文件，不用一个文件夹一个文件夹地问。**打开后，所有会话里的 Agent 都能读你的邮件、信息和 Safari 数据** | 读桌面、文稿、iCloud 云盘时弹框；没人点，会话就一直卡着 |
| 辅助功能 | 建议打开 | Agent 能点按钮、输入文字，用来操作和测试桌面 App | 桌面 App 的自动测试做不了 |
| 屏幕录制 | 建议打开 | Agent 能截屏，把界面拿给你看 | 截图失败，带截图的验收做不了 |
| 控制其他 App（System Events、访达） | 趁现在点掉 | Agent 能用脚本让别的 App 做事 | 第一次用时弹框，没人点会等 2 分钟后失败 |
| 本地网络 | 趁现在点掉 | Agent 能连你局域网里的机器 | 连不上局域网的机器和 NAS |
| 开发者工具 | 可选 | 新编译的程序第一次运行不用等系统检查 | 只是慢一点 |

- **麦克风、摄像头、日历等不列**：页面底下一句话说明「用到时 macOS 会单独问你」。
- **点按钮之后**：
  - 能弹框的，Mac 上弹出系统的框。
  - 只能去设置里开的，打开那一页，网页写明：「在『Atlas』的系统设置里，打开 **Vibench** 旁边的开关」。
  - 按钮变成「等你在『Atlas』上打开…」，打开后几秒内变成「已允许」。一直没动静就恢复按钮，并给出手动的路径。
- **永远写设备名**：用户可能正拿着手机。屏幕锁着时不弹，提示「『Atlas』锁着屏，先解锁」。
- **拒绝过的**：系统不会再弹第二次，按钮直接打开设置。
- **屏幕录制打开后**，Vibench 立刻截一次屏（不保存），让系统那个「绕过系统私有的窗口选择器」的确认框当场出现，并说明「macOS 每隔一段时间会再问一次，这是系统的规定」。
- **没有完全磁盘访问时**，多一行「Agent 的配置文件」：配置在 iCloud 云盘等位置又没授权时标红，写明哪个 Agent 会卡住。
- **查不到的**（本地网络、开发者工具）写「查不到」，不写「已允许」。

其他入口：

- `vibench status` 列出没打开的建议项和在哪打开。
- 会话因为授权卡住时，现有的报错后面加一个「去授权」的链接，到设备页的面板。

### 不做的事

- 不替用户点开关，不改系统的授权数据库。
- 缺授权不算设备「未就绪」，不拦开工。
- 不推送通知。
- 不猜 Agent 的输出里哪句是授权错误。

### 验收标准

- [ ] 没授过权的 Mac 上，六项都能从网页点开，授权后 5 秒内网页更新，不用刷新。
- [ ] 完全磁盘访问是第一项，代价那句话不用展开就能看到；不打开也能继续。
- [ ] 在手机上点，Mac 上弹框，手机上看到结果。
- [ ] 锁屏时点，不弹框，说明原因。
- [ ] 在系统设置里关掉一项，回到页面能看到变化。
- [ ] 从终端起的 dev 环境，页面写的是终端的名字，不是 Vibench。

## Tech Design

### 方案

协议加两条命令。Dispatcher 收到后用自己的隐藏入口 `permission-probe` 起一个子进程，由它调用系统接口，打印一行 JSON 后退出。

| # | 决定 | 理由 / 否决的备选 |
|---|---|---|
| P1 | 系统接口经 `bun:ffi` 在子进程里调用 | dev、`pnpm stack`、子设备都没有 App，也要能查。写进一期的原生程序就只有安装版能用 |
| P2 | 命令只接受枚举的授权名 | 设备不执行 Server 给的任意系统设置地址 |
| P3 | 查询**绝不弹框**，弹框只发生在用户点了按钮之后 | 会弹框的查询不能自动做，更不能定时做 |
| P4 | 面板打开且有项在等时，每 2 秒复查一次，最多 2 分钟 | 系统没有授权变化的通知。平时只在设备连上和点「重新检查」时查 |
| P5 | 哪些「建议」、文案怎么写，都在 Web | 设备只报系统的事实 |

### 数据变动

- `devices` 加 `permission_report`（JSON，可空）：查询时间、授权记在谁名下、每项的状态。
- 迁移是加一个可空列，只增不改。

### 接口变动

**协议**（`PROTOCOL_VERSION` 取下一个号，现在是 38）：

| 命令 | 参数 | 结果 |
|---|---|---|
| `permission.check` | 无 | `holder { name, path, bundleId }`、`screenLocked`、`items [{ id, status }]` |
| `permission.request` | `id` | `outcome` |

- `id`：`full_disk_access`、`accessibility`、`screen_recording`、`automation_system_events`、`automation_finder`、`local_network`、`developer_tools`
- `status`：`granted`、`denied`、`not_determined`、`unknown`
- `outcome`：`already_granted`、`prompted`、`settings_opened`、`screen_locked`

**HTTP**（`API_VERSION` 取下一个号，现在是 132）：

- `DeviceDetail` 加 `permissions`（没查过为 `null`），带 `stale`。
- `POST /api/devices/:id/permissions/check` → 更新后的设备详情
- `POST /api/devices/:id/permissions/:permission/request` → `{ outcome }`
- 设备离线、命令超时沿用现有错误码，不新增。

### 风险与待定

- **macOS 不总是分得清「拒绝过」和「没问过」**：辅助功能、屏幕录制、完全磁盘访问只能查到有没有。这几项没有时一律报 `not_determined`，按钮的行为是「先请求弹框，同时打开设置」。
- **系统设置的地址没有文档保证**。打开失败或开错页时，页面上始终有文字路径兜底。
- **本地网络能不能查**看一期的实测。查不了就只保留「去点掉」和 `unknown`。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `apps/dispatcher/src/commands/checks.ts` 的 `deviceCheck` 是现有的设备检查；`apps/server/src/domain/device-checks.ts` 的 `DeviceChecks.run` 在设备连上和手动时跑，结果存 `devices.check_report`。
- `apps/dispatcher/src/privacy.ts` 已能判断一个位置是不是在等授权（`privacy_pending`、`privacy_denied`），用会被结束的子进程去读。
- `apps/dispatcher/src/main.ts` 已有 `ssh-gate` 这类只给程序用的入口。
- 各项的查询方法在 [permission-preflight.py](research/permission-preflight.py) 里跑通过。

### 逻辑变动

- **`apps/dispatcher/src/permissions/`**（新）：
  - 查询：辅助功能 `AXIsProcessTrusted`；屏幕录制 `CGPreflightScreenCaptureAccess`；完全磁盘访问看能不能打开用户的 `TCC.db`（不弹框）；自动化 `AEDeterminePermissionToAutomateTarget`，不询问，目标没运行时报 `unknown`；锁屏看 `CGSessionCopyCurrentDictionary`。调查脚本用的 `TCCAccessPreflight` 是私有接口，不用。
  - 授权记在谁名下：从安装的 plist 和父进程链推，不用私有接口。
  - 请求：辅助功能、屏幕录制用系统的请求接口；自动化先确保目标在运行，再以询问方式调用；本地网络连一次默认网关；完全磁盘访问、开发者工具打开设置页。屏幕录制已允许时截一次屏到内存。
  - 请求的子进程要活到用户点完（上限 2 分钟），命令本身立刻返回 `prompted`。同一项同时只有一个。
  - 子进程的环境走现有的白名单。
- **测试替身**：环境变量 `VIBENCH_PERMISSION_PROBE` 指向一个替身程序。`pnpm stack` 和 e2e 默认用它，绝不真的弹框。
- **Server**：`apps/server/src/domain/device-permissions.ts`（新），查询、请求、存报告、推送设备变化。设备连上时和 `deviceChecks.run` 一起跑，两者互不影响。
- **Web**：`apps/web/src/features/devices/PermissionPanel.tsx`（新），用在设备页和向导。状态的文字只在一处推导。
- **`vibench status`**：经 owner socket 读 Server 存的报告，不在终端里自己查（那会查到终端的授权）。
- **Agent 配置文件那一行**：用 `privacy.ts` 现有的探测，只在已有完全磁盘访问，或用户点「重新检查」时跑。

### 实施步骤

- [ ] 1. 协议：示例消息 → zod → `pnpm gen:schema`（单独提交）
- [ ] 2. Dispatcher 的查询和请求、替身
- [ ] 3. Server、HTTP 类型、`pnpm api:contract --record --base HEAD`
- [ ] 4. 面板、故事、设备页入口、会话报错里的链接
- [ ] 5. `vibench status`
- [ ] 6. 真机走查

### 测试与验证

- **先写的测试**：
  - Dispatcher：每种探测结果到状态的映射；子进程崩溃、超时、输出不是 JSON 时报 `unknown`，不影响别的项；锁屏时不发起请求；同一项重复请求只起一个子进程。等待用假时钟。
  - Server：离线、旧报告标 `stale`、重新连上时丢弃晚到的结果（和 `DeviceChecks` 同样的规则）。
  - 对照测试：协议的 `id` 列表和 Web 文案表一一对应，少一项就失败。
- **故事**：面板的六种状态（全部允许、全部没有、等待中、锁屏、离线、没查过）。
- **命令**：相关文件、`pnpm test:stories`，收尾 `pnpm test --changed` 和 `pnpm typecheck`。
- **核对清单**：R1（FakeServer 和 e2e 跟上新接口）、R2、R3、R5（命令超时时用户可能已经看到框）、R7（状态文字只推导一次）、R8、R9（面板重新挂载后仍在等）、R13。
- **走查**：在 `pnpm stack` 里用替身走 `verification-steps.md` 第 1 步后进设备页；第 9 步确认重启 Dispatcher 后报告会更新。
- **真机**（Orbit，一期装好之后，用户在屏幕前）：六项各走一遍「点 → 弹框或设置 → 打开 → 页面更新」，再各拒绝一次；iPhone 上点一次辅助功能；锁屏点一次。
