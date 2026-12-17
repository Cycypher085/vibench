---
created: 2026-12-04
tags:
  - hosted
  - direct-connect
  - tailscale
  - spike
---

# 直连实验：在真机上确认 ts.net 直连可行

总 plan：[index.md](index.md)。可以和第 2 期并行；第 4 期等这一期的结论。

## PRD

### 背景

直连只用 Mac 的 Tailscale https 名字，这个决定来自文档和浏览器源码的调研（[research/browser-limits.md](research/browser-limits.md)）。有几处关键行为没在真机上看过，其中一处直接关系到「Mac 本机能不能直连」：

- `kb/docs/multi-device.md`「现有的机器」记着：Atlas 上访问自己的 tailnet 地址会超时（当时是 4620 端口的 TCP 转发）。如果连自己的 ts.net https 名字也超时，Mac 上的浏览器就直连不了，只能走中转或本机入口。
- Chrome 147 以上连 ts.net 名字会弹「访问本地网络」的权限框。它长什么样，装成 App 后记不记得，拒绝后页面能不能分辨，都还不知道。
- iPhone 开着 iCloud 专用代理时，Safari 可能解析不了 ts.net 名字。
- 只转发一个路径时，经 ts.net 名字能不能绕到 Vibench Server 的其他接口。

### 目标

用一个最小的测试页和回声服务，在真机上回答下面这些问题，把结论和数据写下来，决定第 4 期怎么做。不写产品代码。

### 要回答的问题

| # | 设备 | 问题 |
|---|---|---|
| 0 | Atlas 本机 | Chrome、Safari 打开测试页，能不能连上 Atlas 自己的 `wss://atlas.<tailnet>.ts.net/<测试路径>`；多久连上或多久失败 |
| 1 | Mac（Atlas，若 0 不通则用 Orbit 连 Atlas） | Chrome 标签页和装好的 App：会不会弹本地网络权限框，框里写什么；允许后刷新、重开 App 还记不记得；拒绝后页面用 `navigator.permissions.query({ name: 'local-network' })` 能不能读出 `denied` |
| 2 | Mac | Safari 标签页和「添加到程序坞」的 App：不弹框直接连上 |
| 3 | iPhone 主屏幕 App | Tailscale 开着能连；Tailscale 关着时多久失败、页面看到的是什么；iCloud 专用代理开着和关着各试一次 |
| 4 | Mac、iPhone | 延迟：同一台设备上直连和中转各测 20 次往返，取中位数 |
| 5 | Mac | 连着不动 10 分钟（每 20 秒一次心跳），`tailscale serve` 不断开 |
| 6 | 另一台 tailnet 设备 | 只转发测试路径时，访问 ts.net 名字的根路径、`/api/version`，以及 `/<测试路径>/../api/version`、`%2e%2e` 等写法，都到不了 Vibench Server |

### 不做的事

- 任何产品代码，Server、Web、CLI 都不改。
- 动 live、dev 的 Server 和它们的配置。
- 动 `tailscale serve` 里已有的转发。

### 验收标准

- 7 个问题每个都有「是/否」的结论和数据（时间、版本号），关键画面有截图。
- 结论写在 `research/spike-results.md`，最后一节逐条写明对第 4 期的影响：哪些照计划做、哪些要改、哪些要先改 PRD。
- 测试用的转发、测试页和回声服务都已撤掉，`tailscale serve status` 和开始前的备份一致。

## Tech Design

### 现状

- Atlas 的 tailnet 名字是 `atlas.example.ts.net`（`kb/docs/multi-device.md:182`）。live 的子设备入口开在 tailnet 地址的 4631 端口上。`tailscale serve status` 里可能有别的转发，规定不能动（`multi-device.md:184`）。
- tailnet 是否开了 HTTPS 证书还不知道：`tailscale status --json` 里 `Self.CapMap` 或 `CertDomains` 有没有本机名字可以看出来，没开的话要用户去 Tailscale 后台打开（这一步只能用户做）。
- 托管 Web 的 CSP 只放行 `'self'` 和中转（`apps/web/build/web-build.ts:117`），测试页要模拟同样的限制，再加上 `wss://*.ts.net`。

### 方案

一个放在公网 https 上的静态测试页，加 Atlas 上一个回声服务，经 `tailscale serve` 临时挂一个路径。

- **测试页必须在公网的 https 源上**：混合内容和本地网络权限，都只在「公网 https 页面连本地」时出现，本机打开的页面测不出来。
  - 用 tinyhost 发一个临时预览。发布前先经用户同意，它是外部服务。
  - 被否决：放进托管 Web 的 `/probe`，要发布托管 Web，动 VPS。
- **测试页**（`experiments/2026-12-04-direct-spike/page/index.html`，一个文件）：
  - 用 meta 标签设 CSP：`connect-src 'self' wss://*.ts.net wss://relay.vibench.dev`。
  - 输入框填直连地址。按钮：「连直连」「连中转」「测 20 次往返」「读权限状态」，日志区逐行写时间和事件（`open`、`error`、`close` 和 code、往返毫秒）。
  - 中转只测到 `onopen` 的时间：中转的外层协议要先认主机，测试页不实现它，只比较 TLS 和 WebSocket 握手的耗时。直连既测 `onopen`，也测回声往返。第 2 期已经完成的话，中转的往返直接看托管 Web 连接页的延迟。
- **回声服务**（`experiments/2026-12-04-direct-spike/echo.ts`，用 Bun 自带的 WebSocket，不装依赖）：只监听 `127.0.0.1`，端口由系统分配；收到什么回什么，带上服务端时间。
- **转发**：`tailscale serve --bg --https=443 --set-path=/vibench-spike http://127.0.0.1:<端口>`。开始前把 `tailscale serve status --json` 存进实验目录，结束后用 `--set-path=/vibench-spike off` 只撤这一条，再比对。准确的参数以 Atlas 上 `tailscale serve --help` 为准。
- 问题 6 的检查用 `curl -sv` 从 Orbit 或 iPhone 的浏览器发出，记下状态码。

### 实施步骤

- [x] 读 `kb/docs/multi-device.md`「现有的机器」，备份 `tailscale serve status --json`，确认 tailnet 开了 HTTPS 证书（没开就请用户打开）
- [x] **先经用户同意**：在 Atlas 上加 `/vibench-spike` 这一条转发；在 tinyhost 上发布测试页
- [x] 写回声服务和测试页，起回声服务，加转发
- [x] 依次回答问题 0–6，截图放 `research/spike-screenshots/`
- [x] 写 `research/spike-results.md`，最后一节写对第 4 期的影响
- [x] 撤掉转发和回声服务，比对 `tailscale serve status`；下线 tinyhost 上的测试页
- [x] 第 4 期的 PRD 需要改的，先请用户确认：唯一要定的 Chrome 第一次怎么试，用户 2026-12-09 定为照原计划自动试，PRD 不改；其余影响是 spec 层面的，第 4 期开工时按 [research/spike-results.md](research/spike-results.md)「对第 4 期的影响」改 spec

### 测试与验证

这一期本身就是验证，交付物是 `research/spike-results.md`。iPhone 和 Mac 上的操作要用户在真机上点（权限框、主屏幕 App、iCloud 专用代理的开关），实验时把每一步要点什么写清楚给用户。

### 风险与待定

- **问题 0 不通的话**（Atlas 连不上自己的 ts.net 名字）：Mac 本机就没有直连。可选的做法，等结论出来请用户定：
  - (a) Mac 上的 Chrome 另外试 `ws://127.0.0.1`。Safari 仍然不行，Chrome 147 以上还会多一个「访问本机应用」的权限框。
  - (b) Mac 上就用本机入口（`vibench-live.localhost`），托管 Web 在 Mac 上照旧走中转。
  - (c) 查 Tailscale 能不能让本机访问自己的 serve：macOS 上 App Store 版和独立版行为可能不同，可以查文档或换版本试。
- tinyhost 的页面如果自己带了更严的 CSP 或别的响应头（例如 `Permissions-Policy` 关掉了 `local-network`），结论会失真。先看一眼它的响应头。
