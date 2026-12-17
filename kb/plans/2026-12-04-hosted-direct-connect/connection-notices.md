---
created: 2026-12-04
tags:
  - web
  - hosted
  - connection
  - notices
---

# 连接提示改造，菜单里的连接区和连接页

总 plan：[index.md](index.md)。这一期不依赖其他期；第 4 期的切换开关加在这一期做的连接区和连接页上。

## PRD

### 背景

现在的连接提示有三个问题（2026-12-04 用户反馈，分析见总 plan「背景」）：

1. **两条黄条说同一件事**：托管 Web 的推送通道跑在连接里面。连接一断，顶部先出一条「连接中断，正在重连」，2 秒后顶栏下方再出一条「推送通道断开了」。两条同时在，手机上占掉一大块屏幕。
2. **计划内的重新握手被说成中断**：手机上切到别的 App 超过 10 秒再回来，页面会主动换一条新连接（旧的不一定还在）。这一步立刻显示「连接中断，正在重连」，通常一秒内又消失，几乎每次切回来都闪一下。
3. **黄条挤动整页**：顶部的黄条有标题、正文和按钮，在页面里占高度。它出现和消失时，整页跟着上下跳；Workbench、Issue 页、Coordinator 这些铺满窗口的页面，会整页重新排一次。

另外，页面上看不到现在走的是中转还是本机入口、连接好不好，出了问题只能等黄条。

### 目标

- 一两秒就恢复的连接问题不打扰用户。
- 连接出问题时，提示说清楚是什么、要不要做什么，不改变页面布局、不挡住页面。
- 当前怎么连的、连接好不好，在菜单里一眼能看到，点进去能看到详情。

### 功能与交互

#### 提示分四档

| 档 | 什么时候 | 用户看到什么 |
|---|---|---|
| 不提示 | 连接正常；或者断开后 2 秒内恢复（包括切回前台时的重新握手、推送通道换订阅时的短暂重连） | 什么都没有 |
| 轻 | 连接或推送通道在恢复中，超过 2 秒还没好 | 顶栏底边变成黄色，菜单按钮上出现一个黄色小灯，顶栏下方浮出一个浮层：「正在重新连接…」（托管 Web 的连接断了），或「推送通道断开了，页面可能不是最新的」（只有推送通道断了，本机入口也是这条）。恢复后浮层换成「已重新连接」，约 2 秒后淡出，顶栏和小灯复原 |
| 重 | Mac 不在线、连不上中转、中转繁忙 | 同上，浮层写明原因和自动重试的倒计时，带「现在重试」。Mac 不在线满 2 分钟，再加「断开这台主机」（和现在一样，先确认）。中转不认这个网页（要刷新）时，颜色是红色 |
| 结果未确认 | 操作发出后连接断了，不知道 Mac 有没有执行 | 单独一个浮层，写明是几个操作、现在以页面为准，点「知道了」才消失。和连接浮层同时在时上下叠放 |

轻档用上表里的两句（原来的「连接中断，正在重连」「推送通道连接中…」「推送通道断开了，稍后自动重连」不再用）；重档和结果未确认沿用原来的说法，只换显示的位置和方式。

#### 浮层和顶栏

- **不改变布局**：
  - 顶栏的高度不变，只有底边换颜色；
  - 菜单按钮上的小灯叠在按钮上，按钮宽度不变；
  - 浮层盖在页面内容上，固定在顶栏下方、水平居中，手机上左右留边；
  - 浮层出现和消失时，页面一个像素都不动。
- **没有顶栏的页面**（Workbench、Coordinator 的两个页面、登录页；herdr 的两页有顶栏）：窗口顶端出现一道同色的细线，同样不占高度。浮层位置照样在页面上方，不挡页面自己的栏头按钮。Coordinator 两页没有账号菜单，所以没有小灯和连接区。
- **可以收起**：「重」档的浮层有 ×。收起后只剩顶栏颜色和小灯；状态变了（例如从「正在重新连接」变成「Mac 现在不在线」）再浮出来。「轻」档不需要收起（自己会消失或升到「重」）。「结果未确认」只能点「知道了」。
- **点小灯**：打开菜单（菜单最上面就是连接区，见下）。

#### 页面照常可用

- 连上过一次之后，不论连接怎样，页面都不挡住：可以滚动、阅读、换页面。发出的操作在连不上时失败，说法和现在一样（「连不上主机」加原因）。
- 整页说明的情况不变：
  - 托管 Web 打开后还从没连上过；
  - Mac 的身份验证失败；
  - 一打开就版本不一致。

#### 菜单里的连接区

菜单（电脑上的下拉菜单、手机上的底部弹层）最上面加一行：

- 托管 Web：灯 + 「经中转 · 已连接」+ 延迟（如「82 ms」）。有问题时这一行写当前状态（「正在重新连接」「Mac 现在不在线」），灯跟着变色。
- 本机入口：灯 + 「本机入口」。推送通道断开时写「推送通道断开」。
- 点这一行进连接页。

#### 连接页

从菜单的连接区进入，是一个普通的页面（带顶栏，面包屑「连接」）。

托管 Web 上显示：

- **连接方式**：经中转，中转地址（`relay.vibench.dev`）。第 4 期在这里加切换。
- **主机**：名字。
- **状态**：已连接 / 正在重新连接 / 不在线……，以及持续了多久（「已连接 12 分钟」）。
- **延迟**：最近一次往返的毫秒数，约每 20 秒更新一次；还没有测到时写「测量中」。
- **这次打开以来**：重连了几次，最近一次断开的原因和时间（「3 分钟前 · Mac 不在线」）；没有断开过就写「没有断开过」。
- **推送通道**：已连接 / 连接中 / 断开。
- **版本**：网页的构建号、接口版本、主机的版本。
- 断开时有「现在重试」。

本机入口上显示：「本机入口，直接连到 Server，不经中转」，推送通道的状态和版本。

#### 其他顶部提示不变

版本不一致、「新版本已就绪」、Claude 保护这三条，仍是顶部的条，位置和样子不变：它们少见，而且要用户做决定。

### 不做的事

- 改版本不一致、「新版本已就绪」、Claude 保护提示的样子。
- 断线时遮住整页或禁用按钮。
- 连接问题发系统通知。
- 连接页里列出完整的断线历史（只给次数和最近一次）。
- 连接方式的切换（第 4 期）。

### 验收标准

- 手机（或桌面 Chrome）上切到别的 App / 标签页超过 10 秒再回来，没有任何连接提示，顶栏不变色。
- 断开网络 3 秒以上：顶栏底边变黄，菜单按钮上有黄灯，浮层说正在重新连接；页面没有上下移动（顶栏下第一行内容的位置和断网前相同）。恢复网络后浮层变成「已重新连接」并消失。
- 停掉 Mac 的 Server：浮层说 Mac 不在线、有倒计时和「现在重试」，可以收起；满 2 分钟后出现「断开这台主机」。
- 任何时候屏幕上最多一个连接浮层；推送通道的提示不再单独出现第二条。
- 写操作发出后断开连接：出现「结果未确认」浮层，点「知道了」才消失。
- 断线期间页面可以滚动、换页面。
- Workbench 和 Coordinator 页面断线时，顶端有细线和浮层，页面不移动。
- 本机入口上停掉 Server：推送通道的提示也是顶栏颜色 + 浮层，不再是顶栏下方的黄条。
- 菜单最上面显示「经中转 · 已连接 · xx ms」（托管）或「本机入口」（本机），点进连接页，各项和实际一致。
- 版本不一致的提示照旧在顶部。

## Tech Design

### 现状

- **两条提示的来源**：
  - `apps/web/src/app/ConnectionBanner.tsx`：托管 Web 的连接（`connectionView(...).banner`）和结果未确认（`unknownNotice`）。挂在 `AppLayout.tsx:40,61` 的 `TopBanners` 里，`LoginPage.tsx`（`LoginFrame`）里另挂一份。
  - `apps/web/src/components/StreamBanner.tsx`：推送通道不是 `open` 超过 2 秒（`GRACE_MS`）就显示，版本不一致时不显示。挂在三处：`components/panel.tsx:152`（`TopBar` 的 header 里）、`features/coordinator/DesktopOnly.tsx:16`、`pages/WorkbenchPage.tsx:116`。
- **占高度**：`apps/web/src/app/TopBanners.tsx` 是文档流里的 sticky 块，它的高度写进 `--top-banners-height`。`TopBar`、`DesktopOnly`、`WorkbenchPage`、`issue-page.tsx`、`HerdrPage`、`FormDock`、`AppearancePage` 都按这个变量算位置或高度。
- **切回前台的重新握手**：`apps/web/src/app/runtime.ts:249-262`，离开超过 `BACKGROUND_RECONNECT_MS`（10 秒）回来时调 `connection.resume({ handshake: true })`。`apps/web/src/lib/tunnel/connection.ts` 的 `resume` 扔掉旧隧道、调 `open()`，`open()` 在 `connection.ts:601` 把 `connected` 改成 `reconnecting` 并重置 `since`。`connectionView`（`lib/tunnel/connection-notice.ts`）对 `reconnecting` 立即给出提示，没有宽限。
- **说法**：全部在 `lib/tunnel/connection-notice.ts`（`connectionView`、`unknownNotice`、`refusalReason`、`loginWait`），测试 `apps/web/test/connection-notice.test.ts`。推送通道那句在 `StreamBanner.tsx` 里。
- **推送通道状态**：`lib/stream.ts` 的 `StreamState = 'connecting' | 'open' | 'closed'`，`app/queries.ts:463` 的 `useStreamState()`。
- **隧道心跳**：`lib/tunnel/channel.ts` 每 20 秒发一次 ping（`PING_MS`），`pings` 记着发出时间；收到 pong 时只删除记录，没有算往返时间。
- **菜单**：`components/app-header.tsx` 的 `AccountMenu`，电脑是 `DropMenu`，手机是 `PhoneMenu`（`app-header.tsx:600`）。托管 Web 上只多一项「断开这台主机」。
- **e2e**：`apps/e2e/test/hosted.test.ts`、`hosted-security.test.ts` 用 `banner(page, 标题)`（就是 `getByText(标题, { exact: true })`）等提示出现和消失。文字不变的话，大多不用改，但要注意新的 2 秒宽限。

### 方案

用一个纯函数把隧道、推送通道和版本的状态合成「该显示什么」。页面上只有一处挂载（显示浮层，并给顶栏、菜单按钮、细线提供当前的档），去掉 `ConnectionBanner`、`StreamBanner` 和它们的四处挂载。隧道多记几个数（往返时间、重连次数、最近一次断开），给连接页用。

关键决策：

1. **宽限放在合成的函数里，不改连接的状态机**：`reconnecting` 照旧在 `open()` 时就设，合成函数看 `now - since < 2000` 就判为「不提示」。连接状态仍如实反映隧道，测试和别的使用方（`refusalReason`、`loginWait`、`runtime.ts` 里重连后重读查询的逻辑）不受影响。
   - 被否决：在 `resume` 里不改状态。这样重新握手失败时，状态会晚一步才变。
2. **推送通道和隧道合成一条**：托管 Web 上，隧道不是 `connected`/`auth_required` 时，推送通道一定也断了，只显示隧道那条；隧道正常而推送通道断了，才显示推送通道那条。本机入口只有推送通道。
3. **浮层固定定位，不进文档流**：顶栏的颜色只换 `border-b` 的颜色（宽度不变），没有顶栏的页面用固定定位的细线，小灯绝对定位叠在菜单按钮上。`--top-banners-height` 只剩版本、新版本、Claude 保护三条在用。
4. **连接页是一个路由**（`/connection`）：菜单里其他入口也都是页面，手机上也自然。
   - 被否决：弹层。要另管焦点、手机上的高度和返回键，不值得。
5. **不加依赖**：浮层自己写，见总 plan 决策 4。

### 数据变动

只有页面内存里的状态，不碰存储和接口。

- `ConnectionState`（`lib/tunnel/connection.ts`）加：
  - `rttMs?: number`：最近一次 ping 的往返时间；
  - `reconnects: number`：这个页面里连上之后又断开的次数；
  - `lastEnd?: { kind: string; at: number }`：最近一次隧道结束的原因（`ChannelEnd` 的 kind，中转错误带上 code）和时间；
  - `connectedAt?: number`：这一次连上的时间。
- 推送通道：`lib/stream.ts` 的状态加离开 `open` 的时间（例如 `stream.changedAt`），给宽限用，不再在组件里开定时器判断。

### 逻辑变动

| 文件 | 改动 |
|---|---|
| `apps/web/src/lib/connection-signal.ts`（新） | 纯函数 `connectionSignal({ tunnel?: ConnectionState, stream: { state, changedAt }, versions: version.state.status 的值, now, dismissed? })`，返回 `{ level: 'none' \| 'caution' \| 'danger'; toast?: ConnectionNotice & { key: string; transient?: boolean }; unknown?: ConnectionNotice; menu: { tone, label, detail? } }`。规则：宽限 2 秒；隧道断了时不出推送通道那条；版本不一致时推送通道不提示（沿用 `StreamBanner` 的规则）；`key` 随状态变，用来实现「收起后状态变了再浮出」。另给一个「已重新连接」的短暂状态：上一刻显示过提示、这一刻恢复，`transient: true` |
| `apps/web/src/lib/tunnel/connection-notice.ts` | 加推送通道的说法（从 `StreamBanner.tsx` 搬来）、菜单那一行的说法 `menuLine(...)`、连接页各项的说法（状态名、持续时间、断开原因的中文）。说法仍只在这里 |
| `apps/web/src/lib/tunnel/channel.ts` | `ChannelOptions` 加 `onRtt?(ms)`：收到 pong 时用 `pings` 里的发出时间算往返时间 |
| `apps/web/src/lib/tunnel/connection.ts` | 接 `onRtt` 写 `rttMs`；`ready()` 写 `connectedAt`；`ended()` 在隧道连上过时加 `reconnects`，写 `lastEnd`。不改状态的转换 |
| `apps/web/src/lib/stream.ts` | 记离开 `open` 的时间 |
| `apps/web/src/app/ConnectionSignals.tsx`（新） | 读三个来源，调 `connectionSignal`，显示浮层（最多两个：连接、结果未确认），固定定位在顶栏下方；用一个只在非 `none` 时运行的每秒定时器刷新 `now`（倒计时、宽限到期）；提供 `useConnectionLevel()` 给顶栏、菜单按钮和细线 |
| `apps/web/src/app/AppLayout.tsx` | `TopBanners` 里去掉 `ConnectionBanner`；挂 `ConnectionSignals` 一次，加没有顶栏的页面用的顶端细线（只在 `level !== 'none'` 时出现） |
| `apps/web/src/pages/LoginPage.tsx` | `LoginFrame` 去掉 `ConnectionBanner`，挂 `ConnectionSignals`（登录页在 `AppLayout` 外面，`routes.tsx:36`） |
| `apps/web/src/components/panel.tsx` | `TopBar` 去掉 `StreamBanner`；header 的 `border-b` 颜色按 `useConnectionLevel()` 换（`border-panel-edge` → 提示色），宽度不变 |
| `apps/web/src/features/coordinator/DesktopOnly.tsx`、`apps/web/src/pages/WorkbenchPage.tsx` | 去掉 `StreamBanner`（细线由 `AppLayout` 统一画） |
| `apps/web/src/components/StreamBanner.tsx`、`apps/web/src/app/ConnectionBanner.tsx` | 删除 |
| `apps/web/src/components/app-header.tsx` | 菜单按钮叠一个小灯（复用 `components/signals.tsx` 里的灯）；`DropMenu` 和 `PhoneMenu` 最上面加连接区那一行，链接到 `paths.connection()` |
| `apps/web/src/pages/ConnectionPage.tsx`（新）、`app/routes.tsx`、`app/paths.ts` | 连接页（懒加载，`AppLayout` 下）。托管 Web 读 `hosted.connection.state`、`version.state`；本机入口只显示推送通道和版本 |
| `apps/e2e/test/hosted.test.ts`、`hosted-security.test.ts` | 文字没变的断言照旧，按 2 秒宽限调整等待；推送通道那条（`hosted.test.ts:242`）改成等浮层消失；加一条：切到后台超过 10 秒再回来，没有浮层 |

`ConnectionGate.tsx` 不变：从没连上过、身份失败、版本不一致仍是整页。

### 实施步骤

- [x] `connection-signal.ts` 的测试先写（例子 + property test），看它失败，再实现
- [x] `channel.ts` 的往返时间、`connection.ts` 的计数，补到 `test/tunnel-connection.test.ts`
- [x] `connection-notice.ts` 加说法，补 `test/connection-notice.test.ts`
- [x] `ConnectionSignals` 和浮层；顶栏颜色、菜单按钮的灯、细线；去掉两个旧组件和它们的挂载
- [x] 浏览器测试「浮层出现前后布局不变」
- [x] 菜单的连接区、连接页和路由
- [x] 改 e2e 的断言和 `hosted-changes.ts` 的分类
- [x] 跑 `pnpm test:hosted --changed` 和收尾的根级检查，结果见下方走查记录
- [x] 更新文档：`kb/docs/web/hosted.md`「连接状态」、`kb/docs/web/home-and-projects.md` 顶栏一节、`kb/docs/glossary.md`（连接页、连接区）

### 测试与验证

| 验收标准 | 测试 |
|---|---|
| 切回前台不提示、2 秒宽限 | `apps/web/test/connection-signal.test.ts`：例子覆盖每一档、宽限内外、推送通道和隧道同时断、版本不一致、本机入口。property test（固定种子）：随机生成一串状态变化和时间，检查四条不变式：① 任何状态进入后 2 秒内 `level === 'none'`，除非之前已经在提示；② 连接浮层最多一个；③ `unknown` 有且只有在 `tunnel.unknown > 0` 时出现；④ 本机入口的输出不出现「中转」。用假时间，不真实等待 |
| 往返时间、重连次数 | `apps/web/test/tunnel-connection.test.ts`：假 socket 回 pong，`rttMs` 是两次时间之差；连上后断开，`reconnects` 加一、`lastEnd` 对 |
| 布局不变 | `apps/web/test/connection-toast.test.tsx`（Chromium）：渲染带 `TopBar` 的页面，记下 header 高度和第一行内容的 `getBoundingClientRect().top`，让状态进入「重」，再量一次，二者相等。Workbench 的外框再测一次 |
| 浮层最多一个、可收起、结果未确认要点 | 同上的浏览器测试 |
| 托管 Web 端到端 | `pnpm test:hosted --changed`：现有的断线、不在线、结果未确认用例改完后通过；新加切到后台再回来的用例 |
| 菜单和连接页 | 一个核心页面的故事加「连接区」的截图（按 `kb/docs/storybook.md` 判断放在哪个故事），连接页本身实机看 |
| 实机 | `pnpm stack` 的托管环境，或发布后在 iPhone 主屏幕 App 上：切 App 超过 10 秒回来；开飞行模式 5 秒再关；Mac 上 `vibench service stop server` 之前先问用户（会影响正在用的人），不行就只在 stack 上做 |

收尾：`pnpm test --changed`、`pnpm typecheck`、`pnpm test:hosted --changed`，按 `kb/docs/reliability-checklist.md` 对一遍。

### 实施中和上面不同的地方

按实际代码改的，规则以 `kb/docs/web/hosted.md`「连接状态」为准：

- **中转不认这个网页**：原来即使连上过也整页挡住。`connectionView` 改成只看 `connectedOnce`，`ConnectionGate.tsx` 只改了注释。
- **账号信息重读失败**：`AppLayout` 原来只看 `me.error`，连过之后重读失败会整页换成「连不上主机」（浏览器测试复现过）。现在只在从没读到时整页。
- **宽限的起点**：`since` 换状态会重置，所以 `ConnectionState` 另有 `downSince`；`PushStream` 的同名字段就是方案里的 `stream.changedAt`。`lastEnd` 存断线走到的 `ConnectionStatus`（和菜单同一套说法），不是 `ChannelEnd` 的 kind。
- 浏览器先报告断网时马上记一次。隧道随后失败时更新这一笔的原因，保留首次断线的时间。恢复时重新握手成功也保留这笔记录。
- **合成函数的输入**多了 `offlineSince`（浏览器的 `offline`，隧道要到 pong 超时才发觉）和 `quietFrom`（离开超过 10 秒回来的时刻，在后台时就断了的重新给 2 秒）。两者在新的 `lib/page-presence.ts`，原来 `runtime.ts` 里的网络和前后台监听也搬到这里。
- **网回来时**：之前说过没网的，换一次握手而不只是 `retry()`；会结束旧隧道上没回完的请求。握手没完又断网时，旧握手的完成不撤掉后来的 `offline`。
- **隧道回来时**推送通道若已放弃就当即重连（隧道的 SSE 不自己重连，原来要等 5 秒）；推送从隧道接上起另给 2 秒，期间保持隧道的浮层。
- **颜色**用固定的黄和红，不用 `ask`/`fault` 灯槽（账号配色会改它们）；已连接仍是 `Lamp`。
- **中转地址**从配对取（`ConnectionControl.relayUrl`）。
- **浮层位置**：`TopBar` 量自己的高度给 `--top-bar-height`；Workbench 的根元素标 `data-tall-headers`（Issue 栏头部两行）。有顶栏时细线由 CSS 隐藏，不按路由判断。
- **登录页**写着什么时候能登录时，黄色连接浮层不显示。

### 风险与待定

- **浮层的位置**：顶栏高度在手机和电脑上不同（`h-13` 加安全区），Workbench 和 Coordinator 没有 `TopBar`。浮层的 `top` 要分情况算，实现时用一个 CSS 变量让各种外框给出自己的偏移，比在组件里判断页面种类可靠。
- **「已重新连接」可能太频繁**：只有显示过提示之后恢复才出，宽限内恢复不出，预计不会频繁。实机看一下。
- **推送通道在托管 Web 上偶尔单独断**（隧道还在，SSE 流被 Mac 关掉）：会出「推送通道断开了」，和现在一样，只是位置变了。
- **整页铺满的页面**（桌面 Issue 页）浮层在顶栏下方，会暂时盖住下面栏头的一部分；重档可以收起。
- **没在真机上看过**：iPhone 主屏幕 App 的切后台、飞行模式、安全区下的浮层位置。

### 2026-12-04 走查记录

- 在隔离栈用真实 Server、中转和托管生产构建打开连接页，核对主机、中转地址、延迟和断线记录。Chromium 断网后仍可在首页和连接页之间切换，只出现一条连接浮层。恢复时先显示「已重新连接」，随后撤掉提示。断网前、提示中、恢复后的顶栏高度和页面内容顶部均为 53 px。手机宽度 390 px 的菜单也已验证。
- 停止隔离 Server 后，托管入口约 2.5 秒显示主机不在线和重试倒计时。本机入口经隔离栈代理约 47 秒显示推送通道断开，走的是 SSE 沉默检测。恢复 Server 后重新连通。DEV 与 live 未重启。
- 根级类型检查通过，Storybook 298 条通过，托管端到端 57 条通过。3 条既有用例按各自的默认配置跳过。`pnpm test --changed` 在 7 条已有的未分类术语上停止，沿用同一包选择跑完 Web 和 e2e 单测，3592 条通过。
- 未验证 iPhone 主屏幕 App 和正式托管站的 `/connection` 直达。走查截图、坐标和日志保存在 `tmp/2026-12-04-hosted-direct-connect/`。
