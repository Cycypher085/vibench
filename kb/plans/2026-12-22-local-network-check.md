---
created: 2026-12-22
tags:
  - permissions
  - onboarding
  - dispatcher
  - web
  - tcc
---

# 本地网络查得到状态；查不到的授权不再假装等待

> 接着[授权二期](2026-12-17-onboarding/permissions.md)和[设置向导](2026-12-17-onboarding/setup-guide.md)做。改掉二期里「本地网络一律查不到」那条决定（用户 2026-12-22 定，Q15）。开发者工具仍然不查（Q16）。问题登记在 `kb/known-issues.md` 的 KI-192。

## PRD

### 背景

2026-12-22 收到反馈：在一台新装的 Mac 上走设置向导第 1 步，「允许」点了没有反应；本地网络权限其实在点之前就打开了，开发者工具那一项也一样。

事情的经过：

1. 这台 Mac 的本地网络之前已经允许过，系统不会再弹框。
2. 页面不知道这一点。点了按钮后它显示「等你在『这台 Mac』上点『允许』…」，写「弹出了一个框」，右边画一个带「不允许 / 允许」的弹框。
3. 用户就在那台 Mac 前，屏幕上找不到真的框，只看到页面里画的那个，去点它，没有反应。
4. 这个等待最长 2 分钟。页面在这段时间里每 2 秒查一次，但这两项永远查不到，只有一行小字「点好了」能提前结束。

开发者工具是同一个毛病：在系统设置里打开后，页面也不会变。

### 目标

- 本地网络和「控制其他 App」一样查得到：已经允许的一进页面就是「已允许」，点了「允许」几秒内自己变，拒绝过的直接带去系统设置。
- 系统不让查的项（开发者工具；本地网络读不到记录时），页面不再说自己在等，也不说「弹出了一个框」。
- 页面里画的系统界面，一眼看得出是示意图。

### 功能与交互

授权面板在设置向导第 1 步和设备页是同一份，两处一起变。

**本地网络**

| 这台 Mac 上的情况 | 页面显示 | 点按钮后 |
|---|---|---|
| 已允许 | 绿勾「已允许」，没有按钮 | — |
| 没问过 | 空心圆，「去打开」 | Mac 上弹框，页面「等你在『设备名』上点『允许』…」。点了允许，几秒内变「已允许」；点了不允许，变「拒绝过」，不用等满 2 分钟 |
| 拒绝过 | 「之前点过『不允许』，macOS 不会再弹框」，按钮「去设置里打开」 | 打开系统设置的「本地网络」。打开开关后几秒内变「已允许」 |
| 没问过，而且没连局域网 | 同「没问过」 | 「『设备名』现在没连局域网，连上后再点。」（现有行为） |
| 读不到系统的记录 | 问号，「系统不让查开没开」，「去点一下」（现有样子） | 见下面「查不到的项」 |
| Vibench 是从终端启动的 | 「不适用」（现有行为，终端的记录不拿来显示） | — |

等待时的说明改成：「『设备名』上弹出了一个框，点『允许』。点完这里几秒内会变成『已允许』。」「没看到框？打开系统设置」照旧。

**查不到的项**（开发者工具；读不到记录时的本地网络）

点了按钮后不进入等待，这一行直接变成「点过了」的样子，问号不变，不显示琥珀色的「等你…」，也不再有「点好了」：

- 开发者工具：「已在『设备名』上打开系统设置的『开发者工具』，并在访达里选中了 Vibench。列表里没有 Vibench 的话，点列表下面的『+』，按 ⇧⌘G 粘贴下面的路径，选中 Vibench 后打开开关。系统不让查这一项，打开后直接往下做就行。」下面是可复制的路径，右边是「再打开一次」。
- 本地网络：「已从『设备名』连了一次局域网。弹了框就点『允许』；没弹框说明之前选过，去系统设置 → 隐私与安全性 → 本地网络看 Vibench 的开关。」右边是「再点一次」和「打开系统设置」。

刷新页面后这一行回到问号加按钮，和现在一样。

**示意图**

等待时右边画的弹框和系统设置窗口保留，「允许」仍然描边。图的上方加一行小字，鼠标移上去不变成手形：

- 弹框：「示意图。真的框在『设备名』的屏幕上，这里点不了。」
- 系统设置窗口：「示意图。开关在『设备名』的系统设置里，这里点不了。」

**命令行**

`vibench service use-app` 里关于本地网络的两句话现在写「macOS 不允许自动查询授权结果」。新身份查得到时改成按查到的状态说；查不到时保留原话。切换的判断规则不变。

### 不做的事

- 开发者工具不查。能查的唯一办法是在已有完全磁盘访问时读系统授权库里的记录，现在的做法是只测能不能打开、不读记录，保持不变。
- 不读、不上报别的 App 的本地网络记录。设备只取授权主体自己那一条。
- 不改这个系统文件，不用私有接口，查询不发任何网络连接。
- 没有 bundle id 的授权主体（旧的命令行身份、子设备）仍然是查不到。`use-app` 的缺口判断因此不变。
- 不改面板的布局、分组和别的项。例外：「控制其他 App」拒绝过再去设置里打开时，说明和示意图也换成系统设置里的开关，因为 macOS 不会再弹框（用户 2026-12-22 同意，Q24）。
- 不根据连接成败判断授权。实测已允许时连网关 80 端口也会立即报 `No route to host`（见「现状」）。

### 验收标准

- [ ] 本地网络已经允许的 Mac 上，进向导第 1 步就看到「已允许」，没有按钮，没有等待。
- [x] 没问过时点「去打开」，替身把它改成允许后，页面 5 秒内变「已允许」，不用刷新。
- [x] 等待中状态变成拒绝，页面立刻变「拒绝过」。「控制其他 App」同样。
- [x] 开发者工具点「去打开」后，这一行没有「等你在…」，没有「弹出了一个框」，没有「点好了」；路径可复制。
- [x] 读不到记录时，本地网络点完按上面「查不到的项」显示。
- [x] 两种示意图上方都有「示意图…这里点不了」。
- [x] 从终端起的 dev 环境里本地网络仍是「不适用」。
- [x] 开发主机上用真实的系统文件核对：`dev.vibench.host` 读出已允许，一个没选过的 App 读出没问过，一个拒绝过的 App 读出拒绝过。
- [x] macOS 27 的验收机上读得出 Vibench 的状态（27.0.1，`granted`）；读不出就是「查不到」，页面按查不到的样子工作。

## Tech Design

### 方案

探测子进程在 check 时读 `/Library/Preferences/com.apple.networkextension.plist`，取授权主体那一条，报成协议里已有的四种状态。请求沿用现有的预检：已允许回 `already_granted`，拒绝过开设置页，没问过才连一次网关引出弹框。网页把「查不到」从按授权名写死改成看报告里的状态，查不到的项点完不进等待。

| # | 决定 | 理由 / 否决的备选 |
|---|---|---|
| L1 | 读系统文件查本地网络 | 用户定的（Q15）。文件所有用户可读，读它不弹框。否决：凭连接成败判断，已允许时路由器拒绝连接的错误和没授权时一样 |
| L2 | 只按 bundle id 找，没有 bundle id 就报 `unknown` | 旧命令行身份的记录是按路径记的，认它会让 `use-app` 多出一个缺口、拦住切换。子设备的面板不在这次范围 |
| L3 | 文件读不到、格式不认识、同一个 bundle id 的几条记录互相矛盾，都报 `unknown` | 格式没有文档。认不出时退回现在的行为，不猜 |
| L4 | 请求时仍连网关 80 端口，结果不看 | 连接只是为了引出弹框。弹不弹由系统在发包前决定，和路由器怎么回无关 |
| L5 | 「查不到」看报告里这一项是不是 `unknown`，不再按授权名判断 | 本地网络现在两种情况都有 |
| L6 | 查不到的项点完直接记成「点过了」，不等、不轮询；去掉「点好了」 | 等了也查不到。否决：保留等待、只改文案，用户仍会看到一个不会变的「等你…」 |
| L7 | 等待中查到 `denied` 就结束等待 | 本地网络现在分得清拒绝；「控制其他 App」原来要等满 2 分钟才显示「拒绝过」，一起改 |
| L8 | 从终端启动时，本地网络先判「不适用」，再看状态 | 终端天生豁免，它自己那条记录是允许还是拒绝都不说明问题 |

### 数据变动

没有。`devices.permission_report` 的结构不变，`local_network` 那一项的取值从恒为 `unknown` 变成四种都可能。旧报告在设备下次连上时被新的覆盖。

### 接口变动

结构和枚举都不变，变的是含义，所以两个版本号都加：

- **协议** `PROTOCOL_VERSION` 45 → 46：`permission.check` 的 `local_network` 可以是 `granted`、`denied`、`not_determined`；`permission.request` 对 `local_network` 可以回 `already_granted`，拒绝过时回 `settings_opened`。旧 Dispatcher 报 `unknown`，Server 和网页照常显示成查不到。
- **HTTP** `API_VERSION` 164 → 下一个号（先合并的先取）：`DeviceDetail.permissions.items` 里 `local_network` 的状态含义同上。路由和类型不变。
- **探测子进程**新增一个纯函数（名字可调）：`localNetworkStatus(data: Uint8Array, bundleId: string | null): 'granted' | 'denied' | 'not_determined' | 'unknown'`。
- **网页组件**：`PermissionPanel` 去掉 `onSettle`，`useDevicePermissions` 不再返回它，`permissionAsks.settle` 删除。这是唯一删掉的入口（「点好了」）。

文件里怎么认（2026-12-22 在开发主机 macOS 26.7.1 上核对，459 条记录）：

- 文件是 NSKeyedArchiver 的二进制 plist。`$objects` 里每个 App 一个字典，`SigningIdentifier` 指向 bundle id 字符串，另有布尔值 `MulticastPreferenceSet`（用户选过没有）和 `DenyMulticast`（拒绝）。
- 找出 `SigningIdentifier` 等于授权主体 bundle id 的全部字典（同一个 id 可能有两条，一条带路径一条不带）：

  | 这些记录 | 状态 | 本机例子 |
  |---|---|---|
  | 没有记录，或都没选过 | `not_determined` | `dev.vibench.spike`（393 条是这种） |
  | 选过的都不拒绝 | `granted` | `dev.vibench.host`、iTerm2（64 条） |
  | 选过的都拒绝 | `denied` | `org.python.python`（2 条） |
  | 选过的里既有拒绝又有不拒绝 | `unknown` | 没见到 |

- 文件里一条带这两个键的字典都没有，当作格式变了，报 `unknown`。

### 风险与待定

- **格式没有文档**，只在 26.7.1 上核对过。macOS 27 在验收机上只读核对一次（见「测试与验证」）；读不出就是 `unknown`，页面按查不到的样子工作，不算失败，但要报告。
- **拒绝和开关切换后文件多快更新没有实测**。本机只看到三种取值都存在。等待时每 2 秒查一次，慢一两次不影响结果；有人在场的开关实测放在最后，没做就记进 `kb/next-up.md`。
- **弹框还没点时的取值**推测是「没选过」，没实测。即使不是，等待也会在 2 分钟后结束。
- **读到写了一半的文件**：解析失败报 `unknown`，等待中的下一次复查会纠正。
- **协议版本加 1 会让子设备自动升级**，这是规则要求的，不是副作用。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `apps/dispatcher/src/permissions/probe.ts`：`status()` 对 `local_network`、`developer_tools` 落到最后一行，恒为 `unknown`。`preflight()` 只在 `granted` 时回 `already_granted`，`denied` 时开设置页，所以状态查得到以后预检不用改。`request()` 对本地网络先取网关（`gateway()`，没有就 `unavailable`），打印 `prompted`，再 `runNetwork()` 用 `nc` 连 80 端口，不看结果。授权主体由 `holder()` 沿父进程链找 `.app`，读 `Info.plist` 得 `bundleId`。check 有 5 秒的 `alarm`。
- `apps/dispatcher/src/permissions/children.ts`：起子进程、取第一行、超时强杀，这次不动。
- `apps/dispatcher/test/support/fake-permission-probe.ts`：替身的每一项默认 `not_determined`，请求后按延迟改成 `granted`，`VIBENCH_FAKE_PERMISSIONS` 能逐项设状态。本地网络查得到的情形它已经能演，不用改。
- `apps/web/src/lib/permissions.ts`：`finishTimeout`、`applyReport`、`open` 三处都写着 `status === 'unknown' || id === 'local_network' || id === 'developer_tools'`。`open` 收到 `prompted` / `settings_opened` 一律设 `waiting`。`permissionState` 先判 `granted`，再判本地网络的「不适用」。`settle` 只给「点好了」用。
- `apps/web/src/features/devices/PermissionRows.tsx`：`wait` 一行的 `Waiting` 里，`words.asks` 那一支写死「弹出了一个框…系统不让查这一项」；`Dialog` 和 `SettingsWindow` 是 `aria-hidden` 的画，没有说明。`asked` 一行只有一句「点过了，系统不让查结果」和「再点一次」。面板用在 `features/setup-guide/PermissionsStep.tsx` 和 `features/devices/PermissionsSection.tsx`，hook 在 `app/queries.ts` 的 `useDevicePermissions`。
- 假 Server（`storybook/fake-server/devices.ts`、`storybook/scenes/setup-guide.ts`）把 `local_network` 和 `developer_tools` 都默认成 `unknown`。
- `apps/cli/src/admin/use-app.ts`：`renderManualUnknownGuide` 和请求后的提示里各有一句本地网络「不允许自动查询」。`evaluateDiff` 里旧身份 `granted`、新身份不是才算缺口；旧身份没有 bundle id，本地网络仍是 `unknown`，不会多出缺口。
- 实测：开发主机上 Vibench 的本地网络已允许，从会话里连网关，80 和 9 端口立即 `No route to host`，53 端口 `Connection refused`，另一个网段的网关 80 端口连得上，`ping` 通。所以 80 端口的 65 是路由器回的。脚本 `tmp/2026-12-22-local-network-permission/read_ln.py` 能把文件里的记录打出来。
- 文件 138 KB，`plutil -convert xml1` 转出来约 895 KB、耗时 20 毫秒，接近 `spawnSync` 默认的 1 MB 输出上限。`plutil -convert json` 不行（文件里有 JSON 放不了的类型）。

### 逻辑变动

**设备侧（Task A）**

- 新文件 `apps/dispatcher/src/permissions/local-network.ts`：`localNetworkStatus` 和它用的解析。建议直接读二进制 plist（只认字典、数组、字符串、布尔、整数和 UID，别的类型跳过），不起 `plutil`：没有输出上限的问题，也不依赖子进程。UID 只认真正的 UID 对象：实现时核对过，`plutil` 从 XML 转二进制时会把 `{ "CF$UID": n }` 字典变成 UID 对象，和系统文件一样，不用另认字典写法。不加依赖。
- `probe.ts`：`status()` 给 `local_network` 接上，bundle id 用 `holder(api).bundleId`；check 里授权主体只算一次。读文件放在 `try` 里（和 `fullDiskAccessStatus` 同一种写法），任何异常报 `unknown`。文件路径做成可注入的参数，方便测试。
- `request()`：状态现在传得进 `preflight`，已允许和拒绝过两支自然生效；`unknown` 和 `not_determined` 走原来的网关加 `nc`。
- `packages/protocol`：`PROTOCOL_VERSION` 加 1；`fixtures/valid/result.permission.check.json` 里把 `local_network` 换成一个查得到的值，说明它不再恒为 `unknown`；`pnpm gen:schema`。单独提交。
- `packages/connection/src/version.ts` 的 `API_VERSION` 加 1，`apps/server/src/http/api-contract.ts` 加一条说明，`pnpm api:contract --record --base HEAD`。单独提交。
- `apps/cli/src/admin/use-app.ts`：两句本地网络的话按新身份查到的状态说，`unknown` 时保留原话。`evaluateDiff` 不动，补一条测试守住「旧身份 `unknown`、新身份 `not_determined` 不算缺口」。

**网页（Task B）**

- `lib/permissions.ts`：
  - 三处「查不到」的判断改成只看 `permissionRowStatus(id, report) === 'unknown'`（没有报告时按查得到处理，和现在的缺省一致）。
  - `open`：`prompted` / `settings_opened` 时，查不到的项只进 `asked`，不设 `waiting`，不起轮询；别的项照旧。
  - `applyReport`：等待中的项查到 `denied`，清掉 `waiting`，不进 `late`。
    - 实现时补：只在等待期间**变成** `denied` 才结束。点「去设置里打开」时本来就是 `denied`，照字面做会在第一次复查就结束等待，打开开关后不会自己变「已允许」。这时本地网络的等待说明和示意图用系统设置那一种，因为不会再弹框。
  - `permissionState`：本地网络的「不适用」提到 `granted` 之前。
  - 删 `settle`；`permissionWords` 里本地网络和开发者工具的 `blind` 按 PRD 的新话改。
- `PermissionRows.tsx`：
  - `asked` 一行按 PRD「查不到的项」重写：开发者工具带步骤、路径和「再打开一次」（发 `mode=settings`）；本地网络带那两句、「再点一次」和「打开系统设置」。
  - `Waiting` 里本地网络的说明改成「点完这里几秒内会变成『已允许』」；`addByPath` 那一支只剩完全磁盘访问会走到，删掉开发者工具的分支和「点好了」。
  - `Dialog`、`SettingsWindow` 上方加说明，带设备名；`setup-guide.css` 里给 `.sg-mac` 加 `cursor: default`。
  - 去掉 `onSettle`，连同 `PermissionsStep.tsx`、`PermissionsSection.tsx`、`app/queries.ts` 和故事里的传参。
- 假 Server 和场景：`local_network` 默认改成 `not_determined`，`developer_tools` 保持 `unknown`；保留一个本地网络 `unknown` 的故事（读不到记录），加一个本地网络已允许的。

**文档**

| 文档 | 改什么 | 归 |
|---|---|---|
| `kb/docs/dispatcher-protocol.md` | `permission.check` / `request` 两句、版本记录 | A |
| `kb/docs/dispatcher-internals.md`「系统授权探测」 | 本地网络从哪读、读不到怎么办 | A |
| `kb/docs/server-api.md`「设备系统授权」 | 状态含义、API 版本 | A |
| `kb/docs/glossary.md` | 「授权状态」一行归 A；「请求结果」「网页行状态」两行归 B | A、B |
| `kb/plans/2026-12-17-onboarding/research/permissions-survey.md` | 文件的三种取值、80 端口的 65、macOS 27 的核对结果 | A |
| `kb/docs/verification-steps.md`「设置向导」D | 本地网络由等待变已允许，开发者工具点完不等待 | B |
| `kb/known-issues.md` KI-192 | 先合入的把条目改成只剩另一半，后合入的删掉 | A、B |

### 共享的路径归谁

| 路径 | 归 | 说明 |
|---|---|---|
| `apps/dispatcher/src/permissions/`、`apps/dispatcher/test/` | A | |
| `packages/protocol`、`packages/connection/src/version.ts`、`apps/server/src/http/api-contract.ts` 和契约指纹 | A | 各自单独提交。`API_VERSION` 先合并的先取号，别的 Task 也可能在加 |
| `apps/cli/src/admin/use-app.ts` 和它的测试 | A | |
| `apps/web/src/{lib/permissions.ts,features/devices/,features/setup-guide/,app/queries.ts,storybook/}`、`apps/web/test/` | B | B 不改接口，不加版本号 |
| `kb/docs/glossary.md`、`kb/known-issues.md` | A、B 各改自己的行 | 提交时只带自己的路径 |

两个 Task 互不依赖：网页对查得到和查不到两种报告都能工作，`pnpm stack` 用的是替身。

### 实施步骤

- [x] **A1** 写 `localNetworkStatus` 的测试并看它失败，再实现。
- [x] **A2** 接进 `probe.ts`，补预检的测试（已允许回 `already_granted`、拒绝过开设置页、`unknown` 仍连网关）。
- [x] **A3** 协议版本和示例消息、API 版本和契约，各一个提交。
- [x] **A4** `use-app` 的两句话和测试。
- [x] **A5** 开发主机和 macOS 27 验收机上的只读核对，结果写进调查文档。文档。
- [x] **B1** 改 `lib/permissions.ts` 的测试并看它失败，再实现。
- [x] **B2** `PermissionRows.tsx`、样式、去掉 `onSettle`。
- [x] **B3** 假 Server、场景和故事。
- [x] **B4** `pnpm stack` 上走「设置向导」D。文档。

### 测试与验证

**先写的测试**

- A，`apps/dispatcher/test/`：
  - `localNetworkStatus` 的例子：四种结果各一个；同一个 id 两条记录一致和矛盾；没有 bundle id；空文件、不是 plist、没有那两个键的 plist。
  - 一个固定种子的 property test：随机生成一批记录，用 `plutil` 从 XML 转成二进制，读出来的状态和按规则直接算的一致；随机截断或改坏字节时不抛异常，只会是四种状态之一。
  - 预检：本地网络 `granted` → `already_granted`，`denied` → `settings_opened`，`not_determined` 且有网关 → `prompted`，没有网关 → `unavailable`。
  - `use-app`：旧身份 `unknown`、新身份 `not_determined` 不算缺口；新身份查得到时不出现「不允许自动查询」。
- B，`apps/web/test/permissions.test.ts`（时间用假时钟）：
  - 查不到的项收到 `prompted` / `settings_opened`：`waiting` 为空，`asked` 有它，没有起定时器。
  - 本地网络 `not_determined` 收到 `prompted`：进等待；下一次报告 `granted` 变 `on`，`denied` 变 `denied` 且不进 `late`。自动化同样验 `denied`。
  - 本地网络 `granted`：`on`；授权主体是终端时不管状态都是 `na`。
  - 现有那条「unknown 项等满 2 分钟收成 asked」改成新行为。

**故事**：本地网络已允许、本地网络等待（看示意图的说明）、开发者工具点过了（步骤和路径）、本地网络查不到又点过了。

**命令**：改的过程中在包目录跑相关文件（`apps/dispatcher`、`apps/cli`：`pnpm test test/<文件>`；`apps/web`：`pnpm test test/permissions.test.ts`，`STORIES=SetupGuidePage pnpm test:stories`）。收尾：A 跑 `pnpm test:remote unit --changed`；B 跑 `pnpm test:remote unit --changed` 和 `pnpm test:remote stories`；都在根目录跑 `pnpm typecheck`。按 `kb/docs/reliability-checklist.md` 对一遍，预计命中 R1（假 Server 跟上）、R7（状态文字只推导一处）、R9（重新挂载后「点过了」还在）。

**真机只读核对**（A，不改任何系统设置，不发请求）

1. 开发主机：用编译出的 `vibench-dispatcher`，在终端里 `echo '{"op":"check"}' | vibench-dispatcher permission-probe`，授权主体是终端，本地网络应是终端那条记录的值。
2. 开发主机：对真实文件直接调 `localNetworkStatus`，`dev.vibench.host` → `granted`，`dev.vibench.spike` → `not_determined`，`org.python.python` → `denied`（2026-12-22 的值，变了就以 `read_ln.py` 打出来的为准）。
3. macOS 27 验收机：先按 `kb/docs/multi-device.md`「现有的机器」和本地运维清单核对机器，经 ssh 只读这个文件做同一个调用，看 `dev.vibench.host` 读不读得出。读不出就停下报告，不改方案。

**对着真实的 claude 走查**（B，`pnpm stack` 加替身，按 `kb/docs/verification-steps.md`）：「设置向导」D。替身的 `permissions.json` 里把 `developer_tools` 设成 `unknown`，本地网络留空。逐项点：本地网络进等待、替身改成允许后 5 秒内变「已允许」；开发者工具点完直接是「点过了」，没有等待；另把本地网络预先设成 `granted` 重进一次，直接是「已允许」。第 9 步（重启 Dispatcher）不走：起子进程和停机的代码没动。A 不走 `pnpm stack`：那里用的是替身，真探测由上面的只读核对验。

**有人在场才能做的**（改系统设置，放在发布到 nightly 之后，由用户在验收机上做）：关掉 Vibench 的本地网络开关，点「重新检查」应变「拒绝过」；点「去设置里打开」再打开开关，几秒内变「已允许」。没做就由后合入的 Task 记进 `kb/next-up.md`。发布后请反馈的用户再走一次第 1 步。
