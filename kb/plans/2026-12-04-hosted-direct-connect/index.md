---
created: 2026-12-04
tags:
  - hosted
  - relay
  - direct-connect
  - tailscale
  - web
  - connection
---

# 托管 Web 能直连就直连，连接状态看得见、提示不打扰

## PRD

### 背景

手机和别的电脑经托管 Web（`app.vibench.dev`）用 Vibench，所有请求和推送都经香港的中转转到用户的 Mac。2026-12-04 用户在使用中提出了三类问题：

1. **绕路**：即使就坐在 Mac 前打开托管 Web，也一样先到香港再回来。Mac 上的本机入口（`vibench-live.localhost`）是直连的，但托管 Web 本身不认识直连，页面上也看不出当前走的是哪条路。用户的 Mac、iPhone 都在同一个 Tailscale 网络里，本来可以不经中转。
2. **连接提示打扰人**：
   - 连接一出问题，顶部和顶栏下方会同时出现两条黄条，一条说连接、一条说推送通道，说的是同一件事。
   - 手机上切到别的 App 超过 10 秒再回来，页面会主动重新握手，这次计划内的重新握手被说成「连接中断，正在重连」，几乎每次切回来都闪一下。
   - 黄条占高度，出现和消失时整页上下跳。
3. **Coordinator 闪屏**：新建 Coordinator（或刷新后第一次打开某个 Coordinator）时，页面先闪出主产品的顶栏和「正在加载页面…」，再变回 Coordinator 的样子。

### 目标

- 首次连接时试一次直连，按结果记住连接方式。菜单显示当前的连接方式和状态，用户可以在连接页切换。
- 连接出问题时，提示说清楚是什么、要不要做什么，但不改变页面布局、不挡住页面；一两秒就恢复的不提示。
- 进 Coordinator 页面不再闪出别的页面。

### 共用的概念

- **连接方式**：托管 Web 在每台设备上、对每次配对，记着一种连接方式，只有两种：
  - **中转**：经 `relay.vibench.dev`，和现在一样；
  - **直连**：经 Mac 的 Tailscale 地址直接连到 Mac，不经中转。

  两种方式的安全性相同：都核对配对时记下的 Mac 公钥，内容都端到端加密。
- **直连地址**：Mac 在 Tailscale 网络里的 https 名字加一个路径（形如 `https://atlas.<tailnet>.ts.net/vibench/…`）。Mac 上运行一条命令开启后才有；没开启的 Mac 只有中转。
  - **不用 IP**：用 100.x 这种 Tailscale IP 直连，iPhone 和 Safari 会拦掉，只有 ts.net 名字在 Chrome、Safari、iPhone 上都能连，见 [research/browser-limits.md](research/browser-limits.md)。
  - **不用 127.0.0.1**：Safari 拦它。Mac 本机也连自己的 ts.net 名字，流量不出这台机器。
  - **第 3 期的结果**：Atlas 连自己的 ts.net 名字是通的，以前超时是 Clash 的 fake-IP 把名字解析错了；Atlas 已经写了 hosts。别的 Mac 开着同类代理时要自己把 ts.net 排除出去（[research/spike-results.md](research/spike-results.md) 第 0 题）。
- **第一次的选择**：配对之后，第一次连上一台已经开启直连的 Mac 时，页面悄悄试一次直连。通了就设成直连，不通就设成中转，记下来。之后由用户在连接页切换。
- **直连不通时不退回中转**：设成直连而直连不通时，页面保持断开并说明原因，给出「改用中转」，由用户决定。
- **本机入口不变**：Mac 上的本机入口本来就直连 Server，没有连接方式可选。菜单里显示「本机入口」。

### 分期

| 期 | spec | 内容 |
|---|---|---|
| 1 | [coordinator-page-loading.md](coordinator-page-loading.md) | Coordinator 页面代码还在加载时，不再闪出主产品的顶栏 |
| 2 | [connection-notices.md](connection-notices.md) | 连接提示改造：2 秒内恢复不提示；顶栏变色、菜单按钮上的小灯和浮层提示，不占高度；推送通道并进同一套。菜单里的连接区和连接页（这一期只显示状态，还不能切换） |
| 3 | [direct-spike.md](direct-spike.md) | 直连实验：在 Mac 的 Chrome、Safari 和 iPhone 的主屏幕 App 上实测 ts.net 直连，结论决定第 4 期的细节 |
| 4 | [direct-connection.md](direct-connection.md) | Mac 上开启 Tailscale 直连的命令、首次选择连接方式、连接页切换、直连失败时的统一说明 |

### 各期都不做的事

- 经 Tailscale IP（100.x）、局域网 IP 或 127.0.0.1 直连；给 IP 自签证书。
- WebRTC 打洞。
- 替用户安装、登录 Tailscale，或改 tailnet 的设置（HTTPS 证书要用户自己在 Tailscale 后台打开）。
- 直连不通时自动退回中转。
- 在网页上开启或关闭 Mac 的直连（只在 Mac 的命令行）。
- Dispatcher、子设备经直连接入。
- 改版本不一致、「新版本已就绪」、Claude 保护这几条顶部提示的样子和位置。

### 整体验收标准

- Mac 开启直连后，Mac 上的 Chrome（允许本地网络权限后）和 Safari 打开托管 Web，菜单显示「直连」，连接页里的延迟明显低于中转。
- iPhone 关闭 Tailscale 时，升级后第一次打开托管 Web 走中转，无弹框、无可感的延迟。之后打开继续走中转。
- 手机切到别的 App 超过 10 秒再回来，没有任何连接提示，页面不跳。
- 断网或 Mac 离线时，页面不上下跳，只有顶栏颜色、小灯和一个浮层；页面仍能滚动、阅读。
- 新建 Coordinator 时不闪出主产品的顶栏。

## Tech Design

### 跨期的关键决策

1. **直连复用同一套隧道，只换外层**：
   - 设备和 Mac 之间仍是 Noise NK（钉住主机公钥）、版本发现、隧道里的 HTTP 帧、一条隧道一个登录。直连只是去掉中转的外层（设备的 hello、中转的 `paired`、主机的 attach），设备直接把 WebSocket 连到 Mac 上只给直连用的一个端口（经 `tailscale serve` 的一个路径；第 3 期发现转发会去掉前缀，所以不能挂在 Server 的主端口上）。
   - 信任模型不变：中转本来就不被信任，直连只是少了一个转发方。
   - 被否决的做法：直连走普通的 HTTPS 请求加 cookie。要跨源 cookie，要放宽 CSP，凭据还会进 `document.cookie`，违反 `apps/web/AGENTS.md`「托管 Web」的规则。
2. **直连地址只用 Tailscale 的 https 名字**（`wss://<机器>.<tailnet>.ts.net/<路径>`，证书由 `tailscale serve` 提供）。依据是 [research/browser-limits.md](research/browser-limits.md)：
   - `ws://127.0.0.1` 在 Safari 和 iPhone 上被当成混合内容拦截；
   - `ws://100.x` 只有 Chrome 147 以上能连，而且要弹权限框；
   - 自签证书要每台设备装根证书，太重。
3. **连接提示由一个纯函数合成**：隧道状态、推送通道状态、版本状态和当前时间进去，出来是该显示什么（第 2 期的 `lib/connection-signal.ts`），说法仍只由 `lib/tunnel/connection-notice.ts` 给出。组件只负责显示，测试只测纯函数，用假时钟。
4. **不引入 toast 库**：浮层只有连接用，最多两个（连接、结果未确认），位置要贴着顶栏算，自己写比套库简单。
5. **第 4 期只有一处接口改动**：`GET /api/relay/status` 多一个 `direct` 字段，加 `API_VERSION`。中转协议、隧道协议、Dispatcher 协议都不变。

### 依赖和顺序

- 第 1、2 期可以独立验收。两期共用路由、Coordinator 桌面外框和 Web 页面说明，准备工作并行，共用文件按第 1 期、第 2 期的顺序落盘。
- 第 2 期交付连接页、浮层和顶栏颜色，第 4 期在连接页加切换并复用这套连接提示。
- 第 3 期在第 4 期之前，可与第 2 期并行。浏览器权限、连接耗时和转发路径的实测结果见 [直连实验结果](research/spike-results.md)。

### 实施步骤

- [x] 第 1 期：[coordinator-page-loading.md](coordinator-page-loading.md)，总规划 10.1，`f321195a`。
- [x] 第 2 期：[connection-notices.md](connection-notices.md)，总规划 11.1，托管端到端测试和隔离栈走查已通过。
- [x] 第 3 期：[direct-spike.md](direct-spike.md)，总规划 11.2。2026-12-09 实测，结论和对第 4 期的影响在 [research/spike-results.md](research/spike-results.md)；那里「需要用户定的」用户当天已定，结论 2026-12-11 并进了第 4 期的 spec。
- [x] 第 4 期：[direct-connection.md](direct-connection.md)，总规划 11.3，D1–D9 做完，2026-12-12 发到 live（`0ab0fdd2`，API 103）并在 Atlas 开启；用户用手机直连验收通过。Chrome 权限框、Safari、关掉 Tailscale 的手机首次打开（D10）没有逐项验，见 会话总结（私有归档 2026-12-12-hosted-direct-connect.md）。

### 各期要更新的文档

| 文档 | 哪一期 | 改什么 |
|---|---|---|
| `kb/docs/web/home-and-projects.md` | 1、2 | 页面加载时的占位（Coordinator 例外）；顶栏的连接颜色和菜单的连接区 |
| `kb/docs/web/hosted.md` | 2、4 | 「连接状态」整节重写；「信任模型」加直连；新增「连接方式与直连」 |
| `kb/docs/web/data.md` | 2 | 推送通道断开时的提示改了位置（如果那里写了） |
| `kb/docs/server-api.md` | 4 | 「设备隧道」加直连入口；`/api/relay/status` 的 `direct` |
| `kb/docs/server-internals.md` | 4 | 「设备隧道」：设备通道和外层拆开 |
| `kb/docs/deployment.md` | 4 | 「主机加入中转」之后加「Tailscale 直连」：`vibench direct on/off/status` |
| `kb/docs/multi-device.md` | 4 | Atlas 上的 `tailscale serve` 多了 Vibench 自己的一条转发 |
| `kb/docs/glossary.md` | 2、4 | 「中转与托管 Web」：连接方式、直连、直连地址、连接页；「设备通道 / 隧道」的定义改成经中转或直连 |

### 跨期的风险

- **Mac 本机连不上自己的 ts.net 名字**：`multi-device.md` 记过 Atlas 访问自己的 tailnet 地址会超时。这会让「在 Mac 上打开托管 Web 也直连」落空，是第 3 期的第 0 个问题。不通的话请用户在 [direct-spike.md](direct-spike.md)「风险与待定」的三个做法里选，选了 127.0.0.1 要先改 PRD。**结果（2026-12-09）**：通，超时是代理软件的 fake-IP 造成的，见上文「直连地址」。
- **Chrome 的本地网络权限框**：Chrome 147 以上，连 ts.net 名字（解析到 100.64/10）会弹一次权限框。第一次的选择是在页面加载后自动试的，这个框会不请自来。第 3 期看它在 Chrome 标签页和装好的 App 里的样子、记不记得；不可接受的话，第 4 期改成在 Chrome 里先显示一个「试试直连」的提示，用户点了才试，这要先改 PRD。**结果（2026-12-09）**：会弹，允许后记得；用户定照原计划自动试，PRD 不改。
- **iCloud 专用代理**：iPhone 开着它时，Safari 可能解析不了 ts.net 名字（调研第 6 节）。这样的话 iPhone 第一次会被设成中转，第 3 期实测。**结果（2026-12-09）**：用户和目标用户都不用它，不在范围内，没测。
- **`tailscale serve` 只转发一个路径是否严密**：第 3 期实测绕不出前缀，但转发时前缀会被去掉，后端看到的路径和主端口上的接口同名。所以第 4 期把转发目标定成只接受隧道升级的独立端口，不转到主端口（第 4 期关键决策 2）。
- **dev 和 live 在同一台 Mac 上**：两边各自的转发路径不能撞，路径里带主机 ID。
