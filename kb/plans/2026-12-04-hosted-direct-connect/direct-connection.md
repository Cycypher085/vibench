---
created: 2026-12-04
tags:
  - hosted
  - direct-connect
  - tailscale
  - relay
  - tunnel
---

# 直连：经 Tailscale 不走中转

总 plan：[index.md](index.md)（连接方式、直连地址、第一次的选择这几个概念在那里）。总规划里是 11.3。依赖：

- [connection-notices.md](connection-notices.md)（已交付）：浮层、顶栏颜色、菜单的连接行和连接页；
- [research/spike-results.md](research/spike-results.md)（已做完）：真机实验的结论，已经并进这份 spec。

**2026-12-11 修订两次**：第一次并入实验结论，按当天的代码核对（`API_VERSION` 102，Server 在 Bun 上，运行时分层已发到 live），按用户 12-09 说的「手机平时不开 Tailscale」收了范围，拆成 D1–D11；第二次按审阅（6 条阻断、6 条建议）修订。改了什么列在文末「修订记录」。

## PRD

### 背景

托管 Web 现在只经香港的中转连 Mac。在同一个 Tailscale 网络里的设备本来可以直接连：实验里直连的往返是 0.3–4 ms，中转是 108 ms 左右。

**谁用得上**（用户 2026-12-09）：iPhone 平时不开代理、也不开 Tailscale，主要经中转。所以：

- **用得上的是 tailnet 里的 Mac 浏览器**：在 Atlas 上或另一台 Mac 上打开托管 Web。
- **手机默认用不上**：第一次试直连会失败，记成中转，之后一直是中转。手机上要直连，得先开 Tailscale，再到连接页手动切。

这对范围的影响：

- **主机这边的工作量不变**（直连入口、命令行、连接层），它不随手机用不用而减少。
- **手机这边只要求一件事**：试直连对手机没有任何可见的影响（不弹东西、不拖慢、不打断正在用的中转）。
- **界面和验收以 Mac 浏览器为主**。切换放在连接页，直连失败使用统一说明。手机实测只看关闭 Tailscale 时的中转体验。见「要用户定的事」第 4、6 条。

### 目标

- 在 Mac 上用一条命令开启直连。
- 设备第一次连上开了直连的 Mac 时自动试一次，记住结果。
- 之后用户在连接页里随时切换中转和直连。
- 直连不通时说清楚原因和出路，不悄悄换成中转。

### 功能与交互

#### 在 Mac 上开启直连

- **`vibench direct on`**，按这个顺序：
  1. 检查 Vibench 的 Server 在运行、这台 Mac 已经加入中转，Tailscale 装了、登录了、tailnet 开了 HTTPS 证书。
  2. 查出本机的 Tailscale 名字和主机 ID，拼出直连地址 `wss://<机器>.<tailnet>.ts.net/vibench/<主机 ID 前 8 位>`。
  3. 在 `tailscale serve` 里加 Vibench 自己的一条转发：这个路径 → 本机只给直连用的端口。只加这一条；这个路径上已经有别人的转发就停下报告，不覆盖。
  4. 自己请求这个地址，等证书签下来（tailnet 刚开 HTTPS 时第一次要约 18 秒，最多等 60 秒）。
  5. 告诉正在运行的 Vibench 开始提供这个地址，不用重启。
  6. 打印：

     ```
     已开启直连：wss://atlas.example.ts.net/vibench/AbCd1234
     已配对的设备下次打开托管 Web 时会自动试一次直连；试过没通的设备在「连接」页里手动切换。
     ```

  任何一步失败，撤掉这次加上的转发，说明原因和下一步，不留半截。重复运行是安全的：已经开启就只打印地址。
- **这台 Mac 自己连不上时提醒**：`on` 的最后查一次本机把自己的 ts.net 名字解析成了什么。不是 Tailscale 的地址（例如 Clash 的 fake-IP `198.18.x.x`）就加一句：「这台 Mac 上的浏览器直连会失败：代理软件把 ts.net 的名字解析成了 198.18.1.146。处理办法见部署说明『Tailscale 直连』」。只提醒，不算失败（别的设备不受影响）。
- **出错时的说明**：

  | 情况 | 说明 |
  |---|---|
  | Server 没在运行 | Vibench 的 Server 没在运行：先 `vibench service start server` |
  | 这台 Mac 还没加入中转 | 直连要用加入中转时登记的主机身份，设备也要先经中转配对：先 `vibench relay join` |
  | 没装 Tailscale | 没有找到 tailscale 命令：先安装 Tailscale 并登录 |
  | 没登录或没在运行 | Tailscale 没有登录（或没在运行）：先在 Tailscale 里登录 |
  | tailnet 没开 HTTPS 证书 | 这个 tailnet 还没开 HTTPS 证书：在 Tailscale 后台的 DNS 页打开「HTTPS Certificates」后再运行一次 |
  | 路径已被别人的转发占用 | `tailscale serve` 里 `/vibench/<前 8 位>` 已经指向 `<目标>`，没有覆盖 |
  | `tailscale serve` 自己报错 | 加转发失败：`<tailscale 的原话>` |
  | 证书 60 秒没签下来 | 证书还没签下来：稍后再运行一次 `vibench direct on` |
  | 直连端口监听不了 | 直连端口 `<端口>` 被占用：`vibench config set server.direct_port <端口>` 换一个，`vibench service restart server` 之后再运行一次 `vibench direct on` |

- **改了直连端口之后**：重启 Server，再运行一次 `vibench direct on`。它认得那条指向旧端口的转发是自己的（地址和 Vibench 记着的一样、目标是本机），直接换成新端口。
- **`vibench direct status`**：开没开、直连地址、本机端口在不在监听、现在有几台设备直连着、`tailscale serve` 里那条转发还在不在。转发被删了就写明，并提示重新 `vibench direct on`。Server 没在运行时照样能看，注明读的是文件。
- **`vibench direct off`**：Vibench 不再提供直连地址，正连着的直连通道立刻断开，再撤掉自己那条转发。Server 没在运行时也能关。已经设成直连的设备之后连不上，看到「直连连不上」，可以改用中转。
- **`vibench relay leave --yes`**：主机 ID 要变，旧的直连地址作废。离开成功之后，原来开着直连的话撤掉那条转发；撤不掉就打印要手动运行的 `tailscale serve … off` 命令。离开没成功（例如没带 `--yes`）时什么都不碰。
- **网页上不能开关 Mac 的直连。**

#### 第一次的选择

- **何时试**：设备登录之后问一次 Mac 有没有直连地址。有，而且这台设备对这次配对还没有记过连接方式，就在后台试一次。
- **试的时候用户看不到任何东西**：不显示提示，用的是另一条连接，正在用的中转不受影响。
  - **通了**：记成直连，换过去。正在进行的请求在旧连接上做完；推送通道立刻在新连接上重开，不提示。
  - **不通**（5 秒内没连上）：记成中转，之后不再自动试。
- **Mac Chrome**：试的那一刻浏览器会弹一次「访问本地网络」的权限框（用户 2026-12-09 定：照这样自动试）。
  - 框开着的时候不计 5 秒：等用户点了再算结果。允许是直连，拒绝记成中转。
  - 用户一直不点、把页面关了：什么都不记，下次打开再试。
  - 允许过之后浏览器记得，不再弹。
- **Safari、iPhone**：不弹框。在 tailnet 里就通，不在就不通。
- **Mac 还没开启直连时不试，也不记**：等它开启以后设备再登录时才试，仍然只试一次。
- **断开这台主机、重新配对**：连接方式一起忘掉，重新走一遍。

#### 连接页里的切换

- 连接页的「连接方式」一项是一个两段的切换：「中转 | 直连」，当前的一段亮着；下面一行小字是直连地址的主机名。
- 每次打开连接页都重新问一次 Mac 有没有直连地址：刚在 Mac 上 `vibench direct on`，不用刷新页面，进连接页就能选。
- **切到直连**：立刻改用直连。连不上就保持断开并说明原因（见下），不退回中转。Chrome 里第一次会弹权限框。
- **切到中转**：立刻改用中转。
- **「直连」不可选时**：灰着，旁边写「这台 Mac 还没开启直连。在 Mac 上运行 `vibench direct on` 开启」。
- **菜单的连接行**（点了进连接页，已有）：文字带上连接方式，「直连 · 已连接 · 12 ms」或「经中转 · 已连接 · 108 ms」。菜单里不放切换。
- **多个标签页**：一个标签页里切换，同一个浏览器的其他标签页跟着换。

#### 直连不通时

设成直连而连不上时，不退回中转，保持断开并说明，自动重试和中转一样按退避进行，重试成功就恢复：

- **打开页面时就连不上**（这次还没连上过）：整页说明。
- **用着用着断了**：浮层加顶栏颜色，页面照常可以看。

只有一种说法，带「现在重试」和「改用中转」：

- 标题：直连连不上 Atlas
- 正文：这台设备到不了 Mac 的 Tailscale 地址。可能是这台设备的 Tailscale 没开或不在同一个 tailnet、代理软件接管了 ts.net 的解析，也可能是 Mac 关机、睡眠了，或者 Mac 上关闭了直连。在 Chrome 里拒绝过「访问本地网络」的话，到网站设置里允许后再试。会自动重试，也可以改用中转。

点「改用中转」就是在连接页切到中转：记成用户选的中转，立刻用中转连。

#### 和中转一样的地方

- 主机身份的核对：直连连到的若不是配对时那台 Mac，和中转一样整页说明，不信任新身份。
- 版本不一致、登录、结果未确认、文件预览和下载、推送：全部一样，不另做。
- 没登录的连接最多留一分钟（登录页放着不动），到时主机关掉它，页面不提示，下次要用时再连。

#### 本机入口

不变。连接行显示「本机入口」，没有切换。

### 不做的事

- 经 127.0.0.1、Tailscale IP、局域网 IP 直连。
- 直连不通时自动退回中转；第一次试失败后定期再试。
- 在网页上开关 Mac 的直连；在菜单里放切换；在账号页显示直连的状态。
- 把直连不通分成几种原因（「Mac 关闭了直连」「浏览器没允许访问本地网络」）：设备分不出或只有 Chrome 在很窄的情况下分得出，说法里一并提到。
- 替用户安装或登录 Tailscale、打开 tailnet 的 HTTPS 证书、改代理软件的配置。
- Dispatcher、子设备走直连。Tailscale Funnel（公网可达）。
- dev 环境开直连（`process-compose.yaml` 不给直连端口）；`pnpm stack` 里开关直连的命令（端到端测试自己开）。
- `vibench status` 里显示直连（看 `vibench direct status`）。
- iCloud 专用代理下的表现（用户和目标用户都不用）。

### 验收标准

主机：

1. `vibench direct on` 成功后打印直连地址；`status` 显示开启、端口在监听、转发在；`off` 之后转发撤掉。前后 `tailscale serve status --json` 里别的转发一字不差。
2. Server 没在运行、没加入中转、没装 Tailscale、没登录、没开 HTTPS 证书、路径被别人占用，`on` 各给出对应的说明，不留下半截的转发。
3. 经 ts.net 名字只到得了直连入口：别的路径是 tailscaled 的 404；直连端口上普通的 HTTP 请求一律 404；来源不是托管 Web、子协议不对的升级被拒。主端口、子设备入口、浏览器入口上没有直连入口。
4. `relay off` 之后直连照常能用；不带 `--yes` 的 `relay leave` 被拒，直连和转发原样；`relay leave --yes` 之后直连地址没了，转发也撤了。

设备（Mac 浏览器）：

5. Atlas 上的 Safari：登录后连接行变成「直连」，不弹任何东西、没有任何连接提示，连接页的延迟明显低于中转。
6. Atlas 上的 Chrome：第一次登录后弹一次权限框。允许后是「直连」，刷新不再弹；另开一个 Chrome 个人资料重新配对、点拒绝，记成中转，手动切到直连时看到「直连连不上」。
7. 设成直连后让直连不通（Mac 上 `vibench direct off`，或关掉这台设备的 Tailscale）：页面保持断开，说明是「直连连不上」，有「改用中转」。点了之后用中转恢复，连接行显示「经中转」。Mac 上再 `vibench direct on`，进连接页不用刷新就能切回直连。
8. 在一个标签页里切换，另一个标签页跟着换。
9. 断开这台主机再重新配对，重新走第一次的选择。
10. 直连下的身份核对、版本不一致、登录和退出、文件预览和下载、推送，和中转表现一样（自动化的对照测试）。

手机：

11. iPhone 不开 Tailscale：升级后第一次打开，连接行是「经中转」，没有弹任何东西，打开速度和以前没有可感的差别；之后再打开不再试。

### 要用户定的事

用户于 2026-12-11 同意以下八项建议。D8 的 VPS 操作和 `./deploy_all.sh` 在 D7 通过后另行确认。

| # | 要定什么 | 会动到什么 | 用户决定 | 落实步骤 |
|---|---|---|---|---|
| 1 | 托管 Web（`app.vibench.dev`）的 CSP 放行 `wss://*.ts.net` | 页面从此可以向任何 ts.net 主机开 WebSocket；实际连谁仍由代码限制为「配对的那台 Mac 给出、形状合规的地址」，连上后还要过 Noise 的公钥核对。要在 deploy 仓库改 `vibench-web` role 的 `vibench_web_csp` 并在 vibench-hosted 应用（Caddy 重载一次，经中转的连接断开一次后自己重连） | 同意放行 `wss://*.ts.net` | D4、D8 |
| 2 | 在 Atlas 的 live 上开启直连 | `tailscale serve` 增加 HTTPS 443 的单条路径转发 `/vibench/<前 8 位>` → `127.0.0.1:4632`，只在 tailnet 内可达。临时实验已验证 HTTPS 443 与本机的 Portless 并存。live 新增回环端口 4632 和 `~/.vibench/relay/direct.json`。证书已在 12-09 实验时签过，机器名当时已进入公开的证书透明日志 | D8 发布后由 agent 运行 `vibench direct on`，前后比对 `tailscale serve status` | D9 |
| 3 | 直连端口的默认值 | 安装版 `config.toml` 的 `server.direct_port`，可按主机配置 | 4632 | D2、D3 |
| 4 | 按「手机默认用不上」砍掉四处界面 | ① 菜单的切换；② 账号页的直连状态；③「Mac 关闭了直连」单列原因；④「浏览器没允许访问本地网络」单列原因 | 四处都砍。连接页提供切换和未开启提示，③④ 并入「直连连不上」的正文 | D4、D5 |
| 5 | 开工前做临时转发实验 | 在 Atlas 加一条临时路径转发到回声服务，验证 `Origin` 和 `Sec-WebSocket-Protocol`，撤掉后比对配置 | 做。已完成，两个头的值原样转发 | [握手头实测](research/spike-results.md#2026-12-11-握手头) |
| 6 | 手机上的实测范围 | 用户在 iPhone 上操作 | 只做验收 11，关闭 Tailscale 时检查中转 | D10 |
| 7 | 另一台 Mac 的代理软件 | 在别的 Mac 上用浏览器直连 Atlas，如果那台 Mac 的 Clash 开着 fake-IP，要用户自己把 ts.net 排除出去（`fake-ip-filter` 写 `+.ts.net`，或 ts.net 交给 `100.100.100.100`，或写 hosts）。Atlas 自己已经写了 hosts | 文档写清做法，用户用到时自己改 | D3、D11 的文档核对 |
| 8 | 什么时候发布 | D8 的 `./deploy_all.sh` 升级 live，会结束进行中的会话；同一条命令发布托管 Web | D7 过了之后照常问一次 | D8 |

已经定了的：Chrome 里第一次照原计划自动试、弹权限框（用户 2026-12-09）；iCloud 专用代理不在范围内（同日）。

## Tech Design

### 现状（2026-12-11 核对）

**主机这边**：

- 每条设备通道是 `apps/server/src/relay/data.ts` 的 `DataConnection`。它自己向中转开 WebSocket（`ws-npm`），发 `attach`，等中转的 `paired`，然后做 Noise NK 响应方、发版本发现、核对版本，再交给 `HttpTunnel`。它还管 `ChannelAuth`（登录绑定）、`TunnelBudget`、发送队列、心跳和控制帧限流。中转外层（构造函数里的 socket 和 `paired` 之前的文本消息）和通道本身（`receive` 起）写在同一个类里。
- `RelayData` 管一代控制连接下的全部通道，名额是 `DATA_LIMITS.anonymous`、`DATA_LIMITS.authenticated`（各 16）。`relay/host.ts` 的 `reconnect()` 用 `identity.privateKey`、`versions` 和 `setTunnelDispatch` 给的 `dispatch`、`streams` 创建它。
- **有几样保护在中转那一侧，不在主机这一侧**（`apps/relay/src/server.ts`、`relay.ts`）：没登录的连接满 60 秒关掉（`anonymousMs`，关之前发一条 `timeout` 的文本消息）；HTTP 监听器的头大小和超时（`maxHeaderSize: 8192`、`requestTimeout`、`headersTimeout`、`server.timeout` 都是 5 秒）、连接数上限；`WebSocketServer` 的 `autoPong: false` 和 `handleProtocols`；路径按原始的 `req.url` 精确比对。
- `runtime.ts` 的 `createTunnelDispatch((request) => app.fetch(request), config.webOrigin ?? 'https://app.vibench.dev')` 是隧道进入 API 的唯一入口。
- 监听器现在有三个：主端口（`config.host:config.port`）、子设备入口（`VIBENCH_DEVICE_BIND`，live 开在 tailnet 地址的 4631）、浏览器入口（`127.0.0.1:webPort`）。主端口和子设备入口的 upgrade 只认 Dispatcher 的路径（`dispatcherUpgrade`）。每个监听器的响应都包 `endAfterDrain`。
- `GET /api/relay/status`（`http/app.ts`，要登录）由 `auth/pairing.ts` 的 `relayStatusView(host, config)` 给出，类型是 `packages/http/src/auth.ts` 的 `HostRelayStatus`。`host` 是 `HostRelay.pairingState()`。
- 中转的命令走 owner socket：`relay/rpc.ts` 的 `relayCommands`（zod）和 `errorCodes`，`relay/management.ts` 的 `ownerCommand`。Server 没在运行时它拿 owner 锁、`new HostRelay(dir, versions)` 离线执行：这个离线的 `HostRelay` 拿不到 Server 的配置，`openOffline()` 也不读身份。只给运行中的 Server 用的命令（`pair_code`、`server_status`）离线时报 `management_unavailable`。状态在中转状态目录（`relay/state.ts`，`registration.json`，`writeAtomic`）。`leave` 缺 `yes` 时由 Server 回 `confirmation_required`。
- 安装版的命令行 `vibench relay …`（`apps/cli/src/admin/ops.ts`）另起进程跑当前版本的 `bin/vibench __server-cli relay`（`apps/server/src/cli/relay.ts`），不自己检查 `--yes`。脚本名单在 `apps/cli/src/entries.ts` 的 `SERVER_SCRIPTS`。端口这类配置在 `apps/cli/src/admin/config.ts` 的 `KEYS`，经 `serverEnv()` 变成 Server 的环境变量。`admin/context.ts` 的 `ctx.system.run` 丢掉子进程的标准错误；`admin/config-command.ts` 有 `inTailnet(address)`。

**页面这边**：

- `apps/web/src/lib/tunnel/channel.ts` 的 `TunnelChannel`：`createSocket(relayUrl, RELAY_SUBPROTOCOL)`，开了先发 `{ kind: 'device', hostId }`，等中转的 `paired`（`PAIR_MS` 15 秒），再发 NK 第一条消息。之后的发现、心跳、帧都和外层无关。`ChannelEnd` 里 socket 没配上对就关了是 `relay_unreachable`。
- `lib/tunnel/connection.ts` 的 `TunnelConnection`：
  - **`open()` 是同步的**，`adopt()`、`retry()`、`resume()`、`discovery()`、`ensure()`、`later()` 都同步调用它，并且靠「返回时 `this.live` 已经有值」防止重复开隧道。
  - 用 `pairing.relayUrl` 开隧道。状态见 `ConnectionStatus`，退避在 `later()`。
  - 换隧道时旧的交给 `retireWhenIdle`：上面没有请求了才关，最多等 5 秒（`RETAIN_LOGIN_CHANNEL_MS`）。推送通道（`GET /api/stream`）是一条长请求，所以登录之后旧隧道总要等满 5 秒。
  - 中转因为没登录关掉一条空闲隧道时（`relay_error` 的 `timeout`，已就绪、没带过登录、没有在途请求），`settle()` 直接返回，不重连，下次请求再开。
  - 配对流程（`lib/pairing/flow.ts`）自己也建一个 `TunnelConnection`。
- 推送通道 `lib/stream.ts` 的 `PushStream` 断了之后等 5 秒才重连（`DEFAULT_RETRY_DELAY_MS`）。切回前台不提示，是因为 `lib/page-presence.ts` 主动调了 `stream.reconnect()`；连接状态一直是 `connected` 时没有人调它。它在 `app/AppLayout.tsx` 里随 `loggedIn`（`me.data !== undefined`）启动。**没登录时连接的状态同样是 `connected`**，运行时里没有「登录了」这个事件。
- 配对存在 IndexedDB `vibench-hosted` 库的 `state` 表（`lib/tunnel/store.ts`），键有 `pairing`、`generation`、`notice`。`Pairing` 的 `schema: 1` 严格校验。库的版本是 1，一张表按键存，加键不用升级库。
- 标签页之间的信号（`lib/tunnel/tabs.ts`）有 `disconnect`、`logout`、`credentials-changed` 三种，`isSignal` 按名单校验。
- 说法都在 `lib/tunnel/connection-notice.ts`：`connectionView`（整页还是浮层）、`refusalReason`、`loginWait`、`STATUS_LABELS`（`Record<ConnectionStatus, string>`，加状态不补就编译不过）、`menuLine`（现在写死「经中转 · 已连接」）。什么时候显示在 `lib/connection-signal.ts`，由 `app/ConnectionSignals.tsx` 画。`ConnectionNotice` 有一个主动作 `action` 和第二出路 `disconnect`。
- 连接页 `pages/ConnectionPage.tsx` 的「连接方式」现在写死「经中转」加中转的主机名，没有故事。菜单的连接行在 `components/app-header.tsx`（下拉菜单和手机的抽屉各一处），点了进连接页。
- 托管构建的 CSP 在 `apps/web/build/web-build.ts` 的 `hostedCsp(relayUrl, sandboxOrigin)` 和 `pageCsp`，`connect-src` 只有 `'self'` 和中转的源。调用它们的有：`vite.config.ts`（两处）、`writeBuildRecord`、`apps/web/test/build/hosted-build.test.ts`、`apps/e2e/src/stack.ts`、`deploy/test/hosted.test.ts`（拿它和 deploy 仓库 role 的 `vibench_web_csp` 比）。`apps/e2e/src/hosted/web.ts` 构建托管 Web 时环境变量是白名单，不继承外层的。服务器上 Caddy 发的 CSP 头来自那个 role 变量，发布探活要求它和 `build.json` 的 `csp` 逐字相同（`kb/docs/deployment.md`「托管 Web 与中转的发布」）。
- `./deploy_all.sh` 一条命令依次升级 live、发布托管 Web。

### 方案

把设备通道从中转外层里拆出来，主机多一个直连入口：一个只听 `127.0.0.1`、只接受隧道升级的独立端口，直接跑同一个设备通道。

- 主机侧：`tailscale serve` 把 `https://<机器>.<tailnet>.ts.net/vibench/<主机 ID 前 8 位>` 转发到这个端口。转发时前缀会被去掉，后端看到的是 `/`。
- 页面侧：`TunnelChannel` 加一个「直连」外层，socket 开了就直接 NK，其余不变。`TunnelConnection` 按记下的连接方式选外层，并负责第一次的试探和切换。
- 直连地址由主机经 `/api/relay/status` 给出（加一个 `direct` 字段）。连接方式存在 IndexedDB 一条单独的记录里。

关键决策：

1. **拆出 `DeviceChannel`，而不是让直连假装成中转**：中转外层（attach、paired、`device_state` 控制消息）留在 `DataConnection`，通道本身成为不关心 socket 从哪来的类，两个入口共用。
   - 被否决：在直连入口里伪造中转的文本消息。会把中转协议的细节扩散到直连，以后中转协议升级时直连跟着坏。
2. **直连入口是独立的监听器，不挂在主端口**（实验结论 1）：`tailscale serve --set-path` 转发时去掉前缀，后端看到的路径和主端口上的接口同名；转到主端口等于把密码登录、Dispatcher 的 WebSocket 全挂到 tailnet 上。
   - 只听 `127.0.0.1:<直连端口>`，只在直连开启时监听。监听不了（端口被占）不影响 Server 启动，只是不提供直连地址，原因进日志和 `direct status`。
   - 被否决：挂在主端口加一道「带 `Tailscale-User-Login` 头就拒绝」的检查（12-04 版）。靠的是代理加不加某个头，错一次就是全部接口外露。
3. **中转替主机挡的，直连入口自己挡**。去掉中转之后，「现状」里列的那几样保护都要在 `DirectEntry` 里补上：
   - HTTP 监听器用和中转相同的头大小、超时和连接数上限；普通请求一律 404。这些选项在 Bun 的 `node:http` 上生不生效要用测试确认（慢的头、超长的头、连接数），不生效的自己在 `connection` 事件里给 socket 设超时和计数。
   - 升级过四道检查，不过就回状态码关掉，不带说明：原始的 `request.url` 恰好是 `/` 或挂载路径本身（不解析、不规整，带 query 的不算；后者是给没有 `tailscale serve` 去前缀的端到端测试用的）；`Origin` 等于托管 Web 的源（和 `createTunnelDispatch` 用同一个值）；`handleProtocols` 只认 `vibench-direct.v1` 并原样回写；没登录的名额没满。[Atlas 实测](research/spike-results.md#2026-12-11-握手头)确认 `tailscale serve` 原样转发这两个握手头的值。
   - `autoPong: false`。
   - **没登录的通道满 60 秒关掉**（和中转的 `anonymousMs` 同一个数；绑定成功就取消匿名计时，登出时保留登录名额以送达 204，通道关闭时释放），关闭码 4408。否则 16 条不登录的连接能一直占满名额。
   - 名额和中转分开计。直连升级时，匿名通道总计最多 16 条，每个来源最多 4 条，任一名额已满就返回 429。来源取 `tailscale serve` 用连接对端 IP 覆盖写入的 `X-Forwarded-For`；没有这个头的连接共用一份名额。本机上别的进程连得到这个端口，和它们连得到主端口一样，没有新增暴露。
4. **端口是配置，不是运行时挑的**：`VIBENCH_DIRECT_PORT`（安装版 `server.direct_port`，默认 4632）。`tailscale serve` 的转发要在 Server 重启之后仍然指得对。没给这个变量的 Server（dev）不提供直连，`direct_set` 报 `direct_unavailable`。
5. **开关在命令行，`tailscale` 由 CLI 调**，Server 不跑 `tailscale` 命令。CLI 加好转发、等到证书之后，经 owner socket 告诉 Server（`direct_set`），由 Server 写 `direct.json`、开始监听。
   - **`direct_set` 排在最后**：主机一给出地址设备就会来试，那时转发和证书必须已经就绪，否则设备会把一次本可以成功的试探记成中转。
   - **`direct_set` 只在 Server 运行时能用**，和 `pair_code` 一样没有离线的路：端口和身份只有运行中的 Server 知道，离线的 `HostRelay` 两样都拿不到；而且开启直连要当场确认端口监听得上。`direct_clear`、`direct_status` 只读写文件，离线照常。
6. **连接方式存在单独的一条 IndexedDB 记录**（键 `path`），不改 `Pairing` 的 schema：连接方式不是秘密，不该和登录放在一个事务里；`Pairing` 严格校验，加字段要动所有读它的地方。记录带 `generation`，配对换了就作废。
7. **直连地址只认构建时允许的形状**：托管构建多一个参数 `VIBENCH_DIRECT_ORIGINS`，正式构建是 `wss://*.ts.net`，测试构建是 `ws://127.0.0.1:*`。它同时进 CSP 的 `connect-src`，页面也拿它校验主机给的地址，不符就当主机没开启直连。主机说什么页面就连什么是不行的，和「配对只认构建时的中转」同理。
8. **`open()` 保持同步，它要的两样东西都放在内存里**：
   - 连接方式的记录和 `this.pairing` 一样缓存：`start()` 读一次，`resume()`、收到 `path` 信号时重读，`pairingChanged()` 清掉，`usePath()`、`probeDirect()` 先同步改内存、再写 IndexedDB，写入提交之后才发 `path` 信号（先发的话，另一个标签页可能读到改之前的记录，D6 端到端照出过）。写失败不报错，这次页面照改后的用，下次打开当作没记过。
   - 换配对时先读新配对的记录，读完才开第一条隧道（这期间 `open()` 不开，要隧道的请求等着），否则别的页已经选了直连时中转会先收到一次连接。读失败不当成没有记录：重读失败照内存里的用，启动或换配对时读失败是 `storage_failed`、不开隧道。主机的地址更新只写地址字段（`writePathAddress`），不带本页内存里的选择（审阅 B2–B4）。等新配对记录时排着的请求，配对又换了就以 `pairing_changed` 拒绝；`start()` 先等权限、再读配对，等的期间已经接管过配对就不再接管一遍（复审 B12、B13）。
   - Chrome 的权限状态由页面启动时查一次并订阅它的 `change` 事件，连接只同步地读最近的值；`start()` 等第一次查完。
   - 被否决：`open()` 改成异步去读 IndexedDB 和权限。等待期间 `this.live` 是空的，并发的 `ensure()`、`retry()` 会再开一条，`close()`、换配对之后迟到的那次会把旧隧道塞回来。
9. **换隧道时连接告诉运行时，运行时立刻重开推送通道**：试探成功、用户切换、收到 `path` 信号，只要是在已连接的状态下换了 `live`，就调 `onTunnelReplaced`，`app/runtime.ts` 接上 `stream.reconnect()`。
   - 新的推送通道马上在新隧道上打开，远在两秒的宽限之内，不提示。
   - 旧隧道不限时排空：上面的事件流（推送通道、终端，`accept: text/event-stream`）在换上时由连接主动结束、由各自的主人在新隧道上重开；别的在途和排队的请求在旧隧道上做完、只发一次，做完才关。5 秒上限只留给登录失效和退出登录换隧道（`RETAIN_LOGIN_CHANNEL_MS`）；就绪前已取消的事件流不发出（复审 B11、B14）。断开、换配对、`close()` 时所有排空中的旧隧道立即关掉（审阅 B1、B7）。
   - 已连接时手动切换或收到信号：新隧道在旁边握手，旧隧道照常接请求，状态、连接方式和延迟都以握手完成为准；新的方式连不上就是它的连不上，不退回旧隧道（审阅 B6）。这期间 `ConnectionState.switching` 是点中的方式，连接页亮这一段并写「正在切换到…，连上后自动换过去」；旧隧道先断了就显示正在重新连接；主机撤回或换了地址，正在换过去的那条也按记录重来（复审 B9、B10）。试探的结果只用于主机当前给的地址，主机撤回或换了地址，进行中的试探作废（审阅 B5、B8）。
   - 不这样做的话：旧隧道被推送通道占着等满 5 秒才关，推送通道再等 5 秒才重连，中间会弹「推送通道断开了」，顶栏变色，恢复后再闪「已重新连接」。
   - 连接状态不经过 `reconnecting`，不计入「重连了几次」。试探失败只关试探的那条。
10. **权限框开着时不计时**：缓存的权限状态是 `prompt` 时，直连的「连上」期限不启动，等浏览器给结果；用户点了之后，还没打开的直连 socket 从那时起计 5 秒。读不了这个权限的浏览器（Safari、iPhone 抛 `TypeError`，状态是 `unknown`）一律 5 秒。
11. **直连不通只有一种状态、一种说法**：`direct off` 之后设备看到的是升级被 tailscaled 拒绝，和 Mac 睡眠、Tailscale 没开分不出来；Chrome 拒绝权限的情况只在「拒绝过、又手动切直连」时出现，而且拒绝后读出来是不是 `denied` 没测过。都并进正文的一段话。
12. **没登录的直连隧道被关掉时不算断开**：已就绪、没带过登录、没有在途请求的直连隧道关了（不管是主机到 60 秒关的还是别的原因），和中转的 `timeout` 一样处理：不重连、不计断开，下一次请求再开。判断不依赖关闭码，否则登录页放着不动会每分钟重连一次。
13. **不做 `vibench status` 的直连行，`direct.json` 不存挂载路径**：挂载路径就是地址的 pathname，`off` 时从地址取。

### 数据变动

- **主机**：中转状态目录下新增 `direct.json`：`{ schema: 1, url: string, enabledAt: string }`，严格校验。
  - `url` 的两种形状，都不许带用户信息、query、fragment：
    - `wss://<名字>.ts.net/vibench/<8 个字符>`，不带端口；
    - `ws://127.0.0.1:<端口>/vibench/<8 个字符>`，只在托管 Web 的源本身是回环地址时接受（测试），端口必须等于正在监听的直连端口。
  - 路径里的 8 个字符必须是当前主机 ID 去掉 `rh_` 之后的前 8 位。
  - 没有这个文件就是没开启。文件坏了当作没开启并记日志，不影响别的。
  - `leave` 时删掉（主机 ID 变了）。`join` 不碰它。
- **Server 配置**：`VIBENCH_DIRECT_PORT`（整数 0–65535，可选；0 是系统分配，只给测试用）→ `config.directPort`。
- **安装版配置**：`config.toml` 新键 `server.direct_port`（整数，默认 4632，`port` 检查），`serverEnv()` 输出成 `VIBENCH_DIRECT_PORT`。
- **owner socket**：`relayCommands` 加三条，`errorCodes` 加 `direct_unavailable`、`direct_listen_failed`。

  | 命令 | 做什么 |
  |---|---|
  | `direct_set { url }` | 只在 Server 运行时（离线报 `management_unavailable`）。要求已加入中转（`not_joined`）、身份可用（`configuration_error`）、配了直连端口（`direct_unavailable`）、`url` 合规（`invalid_message`）。写 `direct.json`，开始监听；监听失败就删掉文件报 `direct_listen_failed`。已经是同一个地址、而且在监听时什么都不改 |
  | `direct_clear` | 删 `direct.json`；在线时关掉监听和全部直连通道。本来就没开启也算成功。离线可用 |
  | `direct_status` | 回 `{ enabled, url, port, listening, error, devices, stale }`。离线读文件：`port: null`、`listening: false`、`devices: 0`、`stale: true` |

- **HTTP**：`HostRelayStatus` 加 `direct: { url: string } | null`。主机开启了直连并且端口在监听才有值。先改 `packages/http/src/auth.ts`（单独提交），再改 `relayStatusView`，加 `API_VERSION`（现在 102），`pnpm api:contract --record --base HEAD`。路由清单 `api-contract.ts` 里这条路由已有，只是指纹变。
- **浏览器**：IndexedDB `state` 表新增键 `path`：`{ schema: 1, generation: number, choice: 'relay' | 'direct', decided: 'auto' | 'user', directUrl: string | null }`。
  - 没有记录、`generation` 和当前配对不同、或者校验不过，都当作「还没决定」：用中转，主机给了地址就试一次。
  - 断开这台主机、换配对的事务里一起删这一键（`store.ts` 里写 `pairing` 的那几个事务）。
  - `directUrl` 是最近一次主机给的地址，每次读到 `/api/relay/status` 就更新（Mac 在 Tailscale 里改了名字之后，改用中转、进一次连接页就拿到新地址）。
- **标签页信号**：`TabSignal.kind` 加 `'path'`，`isSignal` 的名单跟着加。收到的标签页重读 `path` 记录，和自己现在用的不同就换隧道。
- **构建**：
  - `web-build.ts` 加常量 `HOSTED_DIRECT_ORIGINS = ['wss://*.ts.net']`；`WebBuild` 加 `directOrigins: string[]`（托管构建默认是这个常量，本机构建是空的）。
  - `VIBENCH_DIRECT_ORIGINS`（空格分隔）严格校验，不合就构建失败：只接受 `wss://*.<域名>`、`wss://<域名>`，以及回环的 `ws://127.0.0.1:*`、`ws://localhost:*`；不许有分号、引号、裸的 `*`（它会原样进 CSP）。
  - `hostedCsp`、`pageCsp` 多一个第三参数 `directOrigins`，**默认值是 `HOSTED_DIRECT_ORIGINS`**，接在 `connect-src` 后面。只传两个参数的调用点自动得到和正式构建一致的 CSP；要别的值（回环、没有直连）的显式传。
  - `build.json` 不加字段（`csp` 已经带着这个变化，服务器上的发布校验不用改）。
- 中转协议、隧道协议版本（`TUNNEL_VERSION`）、Dispatcher 协议都不变；中转不用重新发布。

### 逻辑变动

**Server（`apps/server`）**：

| 文件 | 改动 |
|---|---|
| `src/relay/device-channel.ts`（新） | 从 `DataConnection` 搬出与外层无关的部分：NK 响应方、版本发现和核对、`ChannelAuth`、`HttpTunnel`、预算和发送队列、心跳、控制帧限流、握手之后的各段期限、退出登录后的逗留。外层给它三样：怎么发一条记录、怎么掐断 socket、现在积压了多少字节；外层收到的每条二进制记录交给它的 `receive`。`ChannelAuth` 要的连接 ID 由外层给（中转用中转发的，直连自己生成）。登录绑定时回调外层（中转用它发 `device_state`，直连不用） |
| `src/relay/data.ts` | `DataConnection` 只剩外层：开 WebSocket、`attach`、等 `paired`，之后把记录交给 `DeviceChannel`。`DATA_LIMITS` 留在这里，两边共用 |
| `src/relay/direct.ts`（新） | `DirectEntry`：自己的 `node:http` 监听器（响应包 `endAfterDrain`）和 `ws-npm` 的 `WebSocketServer({ noServer: true, maxPayload: 65535, perMessageDeflate: false, autoPong: false, handleProtocols })`，照关键决策 3 设限。`start(port, mountPath)`、`stop()`（关监听、关全部通道）、`state()`。`upgrade` 过四道检查后建 `DeviceChannel`，握手期限（`DATA_LIMITS.handshakeMs`）从升级完成起算；每条通道没登录满 `DIRECT_LIMITS.anonymousMs`（60 秒）就以 4408 关掉。计时用注入的时钟 |
| `src/relay/state.ts` | `direct.json` 的 schema、读写（沿用 `writeAtomic`），地址的校验 |
| `src/relay/rpc.ts` | 三条命令和两个错误码 |
| `src/relay/host.ts` | 构造时多收直连端口和托管 Web 的源（离线的那个不给）。`execute()` 处理三条命令，`direct_set` 不在线就报 `management_unavailable`。`start()` 读到 `direct.json` 且身份可用、配了端口就启动 `DirectEntry`（和 `RelayData` 共用 `privateKey`、`versions`、`dispatch`、`streams`）；`leave` 时停掉并删文件；`close()` 停掉。直连不看中转的开关和资格（`relay off`、被撤销都不影响，理由见「风险与待定」），只要求登记还在。`HostPairingState` 加 `direct: { url } \| null` |
| `src/cli/direct.ts`（新） | 脚本 `direct set --url <地址>` / `clear` / `status`，照 `cli/relay.ts` 的写法：经 `relay/management.ts` 的 `ownerCommand`，输出 JSON，错误是 `{ error, message }` 一行。加进 `apps/cli/src/entries.ts` 的 `SERVER_SCRIPTS`（这一处归 D3） |
| `src/config.ts`、`src/runtime.ts` | `VIBENCH_DIRECT_PORT`；创建 `HostRelay` 时传端口和源。主端口、子设备入口、浏览器入口都不改 |
| `src/auth/pairing.ts` | `relayStatusView` 加 `direct`；`UNJOINED_HOST` 补 `direct: null` |

**CLI（`apps/cli`）**：

| 文件 | 改动 |
|---|---|
| `src/admin/direct.ts`（新）、`src/admin/cli.ts`、`src/admin/commands.ts` | `vibench direct on \| off \| status`，进管理命令名单（会话里拒绝）；`on`、`off` 在 `run/vibench.lock` 下运行，`status` 算只读。调 `tailscale` 不用 `ctx.system.run`（它丢掉标准错误），自己起子进程并留着标准错误，失败时原话带进报错 |
| `on` 的步骤 | ① `relay status`：Server 没应答（`stale`）就停，没加入就停，拿到主机 ID。② 找 `tailscale`：PATH 里的，或 `/Applications/Tailscale.app/Contents/MacOS/Tailscale`。③ `tailscale status --json`：`BackendState` 不是 `Running` 就是没登录；`Self.DNSName` 去掉末尾的点是机器名；`CertDomains` 为空就是没开 HTTPS 证书（字段名以实际输出为准）。④ 读 `server.direct_port`。⑤ `tailscale serve status --json` 里这个路径：没有就继续；已经指向本机这个端口就跳过 ⑥；指向本机的另一个端口、而且 `direct status` 记着的地址和要开的一样，是自己的旧转发，先 `off` 掉它再继续；别的情况是别人的，停下。⑥ `tailscale serve --bg --https=443 --set-path=/vibench/<id8> http://127.0.0.1:<端口>`。⑦ 等证书：用 `node:https` 请求这个地址（连 `Self.TailscaleIPs[0]`，`servername` 和 `Host` 用机器名，不经系统解析，绕开 fake-IP），TLS 握手成功、拿到任何状态码就算就绪；连接被重置或超时就隔 2 秒再试，一共最多 60 秒。⑧ `direct set --url …`。⑥ 之后任何一步失败，`--set-path=… off` 撤掉这次加的转发再报错。⑨ `dns.lookup` 机器名，结果过不了 `inTailnet` 就打印提醒 |
| `off` | `direct status` 拿地址 → `direct clear` → `tailscale serve --https=443 --set-path=<地址的 pathname> off`。转发本来就不在也算成功 |
| `status` | `direct status`，再核对 `tailscale serve status --json` 里那条转发在不在、指的端口对不对 |
| `src/admin/ops.ts` | `relay leave`：先 `direct status` 记下地址（只读），照原样把命令交给脚本；**脚本成功之后**，记下的地址不是空的就撤那条转发。脚本失败（包括缺 `--yes` 的 `confirmation_required`）什么都不做 |
| `src/admin/config.ts` | `server.direct_port` |
| `src/entries.ts` | `SERVER_SCRIPTS` 加 `direct` |
| `package.json` | 升版本号 |

**Web（`apps/web`）**，D4 和 D5 的分界是「`src/lib`、构建和接线」对「组件和页面」：

| 文件 | 步 | 改动 |
|---|---|---|
| `build/web-build.ts`、`src/lib/web-build.ts`、`vite.config.ts` | D4 | 见「数据变动」的构建一条。`vite.config.ts` 的两处和 `writeBuildRecord` 传 `web.directOrigins` |
| `src/lib/tunnel/path.ts`（新，纯函数） | D4 | `allowedDirect(url, patterns)`：协议和主机合构建允许的形状；`*.后缀` 要求主机以 `.后缀` 结尾（`ts.net` 本身、`evilts.net` 都不算）并且不带端口；`主机:*` 要求主机相等；pathname 是 `/vibench/<8 个字符>`；没有用户信息、query、fragment。`pathDecision({ record, offer, allowed, generation })` → `{ open: 'relay' }` / `{ open: 'direct', url }` / `{ open: 'relay', probe: url }`。`afterProbe(ok)`、`afterChoice(choice)`、`withOffer(url)` 给出新的记录 |
| `src/lib/tunnel/channel.ts` | D4 | `ChannelOptions` 加 `outer: 'relay' \| 'direct'`、直连的 `url`、`connectDeadline: boolean`。直连：子协议 `vibench-direct.v1`，`onopen` 后直接发 `initiator.start()`，不发 hello、不等 `paired`，收到文本消息算违规；「连上」期限 5 秒（`connectDeadline` 为假时不设），之后是现有的握手和发现期限。socket 没打开就关了或超过「连上」期限，`ChannelEnd` 是新的 `{ kind: 'direct_unreachable' }` |
| `src/lib/tunnel/connection.ts` | D4 | `ConnectionState` 加 `path: 'relay' \| 'direct'`，`ConnectionStatus` 加 `direct_unreachable`；`ConnectionControl` 加 `directUrl`、`usePath(choice)`、`offer(url \| null)`。<br>`TunnelConnectionOptions` 加可选的 `paths`（读写 `path` 记录、构建允许的形状、同步读的权限状态和它「第一次查完」的 promise）和 `onTunnelReplaced`；不给 `paths` 就只走中转（配对流程自己的那个连接不给）。<br>记录缓存在内存里（关键决策 8）：`start()` 读，`resume()` 和 `path` 信号重读，`pairingChanged()` 清。`open()` 仍然同步：拿内存里的记录过 `pathDecision` 选外层，拿缓存的权限状态定 `connectDeadline`。<br>直连下打不开走 `later('direct_unreachable')`，从不开中转；连上之后断了是 `reconnecting`；身份、版本两种结局和中转相同；已就绪、没带过登录、没有在途请求的直连隧道关了直接返回（关键决策 12）。<br>`offer(url)`：主机给的地址（或没有）。更新 `directUrl`；`pathDecision` 说要试就 `probeDirect`。<br>`probeDirect(url)`：另开一条直连隧道，成功就换成 `live`、旧的 `retireWhenIdle`、改记录、发 `path` 信号、调 `onTunnelReplaced`；失败只关它、改记录。同一时间只有一次试探；试探途中配对换了、连接关了、用户切了，这次试探作废（关掉它，不改记录）。<br>`usePath(choice)`：改记录（`decided: 'user'`）、发 `path` 信号、丢掉当前隧道和进行中的试探、退避清零、按新的方式开；原来是已连接的就调 `onTunnelReplaced`。<br>`refusalError`、`ensure`、`discovery` 里按状态分支的地方加上 `direct_unreachable`（和 `host_offline` 同样对待） |
| `src/lib/tunnel/store.ts`、`tabs.ts` | D4 | `path` 记录的读、写、校验，清配对和换配对的事务里一起删；信号加 `'path'` |
| `src/lib/tunnel/connection-notice.ts`、`src/lib/connection-signal.ts` | D4 | `direct_unreachable` 的说法（一种），整页还是浮层照 `connectedOnce`，有 ×、过两秒才说（和 `host_offline` 一类）；`ConnectionNotice` 加第二个动作「改用中转」；`refusalReason`、`loginWait`、`STATUS_LABELS`、`END_REASONS` 加这个状态；`connecting` 的正文和 `menuLine` 的文字按连接方式分 |
| `src/app/direct-path.ts`（新）、`hosted-app.tsx`、`runtime.ts`、`AppLayout.tsx` | D4 | `direct-path.ts`：包住 `navigator.permissions.query`（依次试 `local-network-access`、`local-network`，抛错就是 `unknown`），订阅 `change`；`askHost()` 读一次 `/api/relay/status` 交给 `connection.offer`，失败不管。`hosted-app.tsx` 建连接时给 `paths`。`runtime.ts` 把 `onTunnelReplaced` 接到 `stream.reconnect()`。`AppLayout.tsx` 在启动推送通道的那个 effect 里（`loggedIn` 之后，托管模式）调一次 `askHost()`：没登录时不问，问了是 401 |
| 测试桩 | D4 | `ConnectionState`、`ConnectionControl` 加了必填的东西，手写桩的都要补到能编译：`src/storybook/runtime.ts`、`test/page-loading-menu.test.tsx`、`test/connection-toast.test.tsx`、`test/connection-signal.test.ts`、`test/connection-notice.test.ts`、`test/page-presence.test.ts` |
| `src/app/ConnectionGate.tsx`、`src/app/ConnectionSignals.tsx` | D5 | 整页说明和浮层画出「改用中转」（调 `connection.usePath('relay')`） |
| `src/pages/ConnectionPage.tsx` | D5 | 「连接方式」换成切换（`components/ui/toggle-group.tsx`）加直连地址的主机名；「直连」不可选时的说明（`connection.directUrl` 是空的）。打开页面时调一次 `askHost()` |

**D2 里顺带改的 Web 文件**（`HostRelayStatus` 加了必填字段，不补就编译不过）：`src/storybook/fake-server/` 的 `relayStatus`（默认 `direct: null`）、`test/pairing-status.test.ts`、`test/api-client.test.ts` 里手写的 `HostRelayStatus`。

**e2e（`apps/e2e`）**：

- `src/hosted/web.ts`：`BuildOptions` 加 `directOrigins`，构建的白名单环境加 `VIBENCH_DIRECT_ORIGINS`，静态站发的 CSP 头用同样的值。`src/stack.ts` 那处 `hostedCsp` 不用改（默认值和它的构建一致）。
- `src/hosted/harness.ts`：给 Server 一个空闲的直连端口；`hosted-direct.test.ts` 的构建带 `ws://127.0.0.1:*`；开关直连直接跑 Server 的 `cli/direct.ts`。
- 登记：`vitest.config.ts` 的 `HOSTED`；`src/hosted-changes.ts` 的 `E2E_FILES`，以及规则里补 `apps/server/src/cli/direct.ts`、`apps/web/src/app/direct-path.ts`、`apps/web/src/pages/ConnectionPage.tsx`（现在的规则按文件名列，这三个不在里面，改了不会触发托管检查）。

**deploy（`deploy/`）**：`deploy/test/hosted.test.ts` 不用改，默认值让它自动要求 role 里有 `wss://*.ts.net`。所以从 D4 合入起到 D8 改完 role 为止，`pnpm test:publish` 的这一项是红的，这是它该报的（role 和构建对不上，这时发布托管 Web 会被探活切回），不要去改测试让它变绿。

**文档**（各步在自己的提交里改）：

| 文档 | 哪一步 | 改什么 |
|---|---|---|
| `kb/docs/server-api.md` | D2 | 「设备隧道」加直连入口；`/api/relay/status` 的 `direct` |
| `kb/docs/server-internals.md` | D1、D2 | 「设备隧道」：通道和外层拆开；直连入口和它的限额、`direct.json`、三条 owner 命令 |
| `kb/docs/deployment.md` | D3 | 「主机加入中转」之后加「Tailscale 直连」：三条命令、`server.direct_port` 和改端口的步骤、代理软件 fake-IP 的处理办法（`+.ts.net`、ts.net 交给 `100.100.100.100`、写 hosts）、`relay off` 时直连照常但新设备不会自动试、被中转撤销资格不会停掉直连（要停就 `vibench direct off`）、回滚 live 到这一版之前要先 `direct off` |
| `kb/docs/deployment.md` | D8 | 「托管 Web 与中转的发布」：CSP 多了 `wss://*.ts.net`；回滚托管 Web 到这一版之前，要先退 deploy 仓库 role 的这处改动再 `rollback`（和「回滚到页面沙箱之前的版本」同一个道理） |
| `kb/docs/cli-internals.md` | D3 | `direct` 命令和假 `tailscale` 的测试写法 |
| `kb/docs/web/hosted.md` | D4、D5 | 「信任模型」加直连；「连接状态」加 `direct_unreachable`；新增「连接方式与直连」 |
| `kb/docs/glossary.md` | D4 | 「中转与托管 Web」：连接方式、直连、直连地址；「设备通道 / 隧道」改成经中转或直连 |
| `kb/docs/multi-device.md` | D9 | 「现有的机器」：Atlas 的 `tailscale serve` 多了 Vibench 的一条 443 路径转发 |

### 实施步骤

类别按总 brief 的分工：核心后端、简单后端、前端、验证；另有两类要人的。

| 步 | 做什么 | 类别 | 依赖 | 完成标准 |
|---|---|---|---|---|
| D1 | Server 拆出 `DeviceChannel`，纯重构 | 核心后端 | 无 | 先跑一遍 `apps/server/test/` 的 `tunnel-*.test.ts`、`relay-*.test.ts`、`herdr-terminal-tunnel.test.ts` 做基线；重构后这些测试文件一行不改全部通过；没有接口和行为变化 |
| D2 | Server 的直连入口：`DirectEntry` 和它的限额、`direct.json`、三条 owner 命令、`cli/direct.ts`、`VIBENCH_DIRECT_PORT`、`HostRelayStatus.direct`、`API_VERSION` 和指纹 | 核心后端 | D1 | 「测试与验证」里 Server 的三项通过（对照测试见过一次失败）；`packages/http` 单独提交，紧跟一个只补 Web 那三处的提交（假 Server、`pairing-status.test.ts`、`api-client.test.ts`），之后根目录 `pnpm typecheck` 是绿的；`server-api.md`、`server-internals.md` 同提交 |
| D3 | CLI：`vibench direct on/off/status`、`server.direct_port`、`relay leave` 成功后撤转发 | 简单后端 | D2 | `apps/cli/test/admin/direct.test.ts` 通过；版本号升了；编译后把三条命令各跑一次（假 `tailscale`、临时根目录）；`deployment.md`、`cli-internals.md` 同提交 |
| D4 | Web 的连接层、说法和接线（`src/lib`、构建、`direct-path.ts`、`AppLayout` 的那一行），不含连接页和「改用中转」的按钮 | 前端 | D2 的 `packages/http` 提交（可以和 D3 并行） | `tunnel-path`、`tunnel-channel`、`tunnel-connection`、`tunnel-store`、`connection-notice`、`connection-signal`、`web-build` 的新用例和 property test 通过；`pnpm test:build` 通过（CSP 变了，`hosted-build.test.ts` 里回环和没有直连的用例显式传参）；配对流程的测试不改就过；**这一步结束时根目录 `pnpm typecheck` 是绿的**（测试桩都补了）；`hosted.md`、`glossary.md` 同提交。做完之后直连已经能自动试、能连，只是界面上还切不了 |
| D5 | Web 界面：整页和浮层的「改用中转」、连接页的切换 | 前端 | D4 | 新写一个浏览器测试 `test/connection-page.test.tsx`（Chromium，和 `connection-toast.test.tsx` 一样用连接的替身）：挂连接页和 `ConnectionGate`，核对四种样子的文字和按钮（中转可切、直连已连、直连不可选、直连连不上的整页），点「改用中转」调到 `usePath('relay')`。截图从这个测试里出，浅色，390 宽和桌面各一，放 scratch 目录的 `screenshots/`。不为截图加故事（连接页不是核心页面）。 |
| D6 | e2e：`hosted-direct.test.ts` 和它要的构建参数、端口、登记 | 简单后端 | D2、D5 | 在 `apps/e2e` 里 `pnpm test:hosted test/hosted-direct.test.ts` 通过；四处登记做了（`HOSTED`、`E2E_FILES`、三条规则路径） |
| D7 | 收尾 | 验证 | D3、D6 | 根目录 `pnpm test --changed`、`pnpm typecheck`、`pnpm test:hosted --changed` 各一次，按 `kb/docs/reliability-checklist.md` 核对；看一遍 D5 的截图。`pnpm test:publish` 里 CSP 那一项这时是红的，写进总结，不处理 |
| D8 | 发布：deploy 仓库的 CSP，然后 `./deploy_all.sh` | D7 通过后请用户确认 VPS 和 live 操作（「要用户定的事」第 8 条） | D7 | 顺序：① 在 deploy 仓库改 `vibench_web_csp`，本仓库 `pnpm test:publish` 变绿；② 在 vibench-hosted 应用 role；③ `./deploy_all.sh` 一次（它先升级 live，再发布托管 Web，不另外发）。发完直连还没开，所有设备照旧走中转，行为和发布前一样。`deployment.md` 的回滚说明同提交 |
| D9 | Atlas 上开启直连，Mac 实机 | 已获用户同意开启（「要用户定的事」第 2 条），Chrome 的权限框由用户操作 | D8 | 先存 `tailscale serve status --json`；`vibench direct on`；验收 1、3、4 由 agent 做（3 用 `curl --path-as-is` 重跑实验的 13 种写法，外加直连端口上的普通请求和错的 `Origin`、子协议；4 里的 `relay leave --yes` 不在 live 上做，只做不带 `--yes` 的那一半）；验收 5 用 Safari；验收 6 的弹框要用户在 Chrome 里点；做完比对 serve 配置；`multi-device.md` 更新 |
| D10 | iPhone 关闭 Tailscale 时的中转体验（验收 11） | 用户在手机上操作（「要用户定的事」第 6 条） | D9 | 用户报告首次打开和后续打开的表现，包括首次打开有没有可感的延迟 |
| D11 | 文档收尾 | 简单后端 | D9 | 总 plan 和 [index.md](index.md) 的勾选归协调者；这一步只核对上表各文档都改了、`known-issues.md` 要不要记（交协调者） |

审阅放在哪由协调者定。建议两处：D2 之后（新的入口，安全相关），D5 之后（连接层和界面一起）。

这一期不改 Server 的会话逻辑、Dispatcher 和 Dispatcher 协议，不需要按 `kb/docs/verification-steps.md` 对着真实的 claude 走查。

- [ ] D1 拆出 `DeviceChannel`
- [ ] D2 直连入口和 `direct` 字段
- [ ] D3 命令行
- [ ] D4 Web 的连接层、说法和接线
- [ ] D5 Web 界面
- [ ] D6 e2e
- [ ] D7 收尾
- [ ] D8 发布
- [ ] D9 Atlas 开启直连，Mac 实机
- [ ] D10 iPhone
- [ ] D11 文档收尾

### 测试与验证

| 要守住的 | 测试 |
|---|---|
| 直连通道和中转通道行为一致 | `apps/server/test/tunnel-direct.test.ts`：对照测试。同一串请求（匿名读版本、通行密钥登录、带登录的读写、SSE、登出）分别经中转（现有测试的假中转）和直连入口发出，回答逐条相同；登录撤销时两边的通道都被关掉 |
| 直连入口只放行该放行的 | 同一文件：普通 HTTP 请求 404；路径不对（多一段、带 query、`//`）、`Origin` 不对、子协议不对、名额满，升级被拒；握手超期关闭；没登录满 60 秒以 4408 关闭，绑定后取消匿名计时，登出宽限内仍占登录名额，5 秒后关闭（假时钟）；16 条不登录的连接占满之后过 60 秒新的连得进来；慢的头、超长的头被掐断。主端口、子设备入口、浏览器入口上同样的升级请求仍是原来的拒绝 |
| `direct.json` 与 owner 命令 | `apps/server/test/relay-direct-state.test.ts`：`direct_set` 在线能写，**离线报 `management_unavailable`、不写文件**；`direct_clear`、`direct_status` 在线和离线锁两条路都能用；没加入、没配端口、地址不合规（带端口的 ts.net、带 query、主机 ID 对不上、源不是回环时给回环地址、回环端口和监听的不一样）各报对应的错误码；监听失败时文件不留；`leave` 删掉它；`relay off` 不影响；`/api/relay/status` 的 `direct` 跟着变；文件坏了当作没开启 |
| 命令行 | `apps/cli/test/admin/direct.test.ts`：假的 `tailscale` 是一个经解释器运行、**反复改写的同一个文件**（XProtect 会扫每个新的可执行文件）。覆盖：各种失败的说法，`tailscale` 自己的报错原话带出来；`DNSName` 末尾的点去掉了；成功时给 `tailscale serve` 的参数；第 ⑥ 步之后失败会撤掉转发，之前失败不碰；路径被别人占用不覆盖；自己的旧端口转发换成新的；重复 `on` 不重复加；证书那一步前几次连接被重置、后来成功（注入的请求函数和时钟，不真连网、不真等）；`off` 只撤自己那条；`status` 发现转发被删；`relay leave` 不带 `--yes` 时直连和转发原样，带 `--yes` 成功后撤转发 |
| 第一次的选择只发生一次 | `apps/web/test/tunnel-path.test.ts`：例子加 property test（固定种子）。随机生成事件序列（主机给不给地址、试探成败、用户切换、配对更换、收到标签页信号），检查四条不变式：① 每个 `generation` 最多写一次 `decided: 'auto'`；② `decided: 'user'` 之后不再自动改；③ `choice: 'direct'` 时 `pathDecision` 从不给出中转；④ 地址不合构建允许的形状时从不连、也不试。`allowedDirect` 的例子：`ts.net` 本身、`evilts.net`、带端口、带 query、路径不是 `/vibench/<8 位>` 都不行 |
| 直连外层 | `apps/web/test/tunnel-channel.test.ts`：直连下 `onopen` 后第一条就是 NK，不发 hello；收到文本消息关闭；5 秒没打开是 `direct_unreachable`，`connectDeadline` 为假时不超时（假时钟） |
| 直连失败不退回、试探成功换隧道 | `apps/web/test/tunnel-connection.test.ts`：假 socket、假时钟。直连下打不开，状态是 `direct_unreachable`，自始至终没有开过中转的 socket；试探成功后新隧道成为 `live`，状态没有经过 `reconnecting`，`onTunnelReplaced` 被调了一次，旧隧道上的长请求被取消后它立刻关闭（不等 5 秒）；试探失败不影响中转，记成中转；权限是 `prompt` 时试探不超时；直连下对方完不成 NK 是 `identity_failed`，和中转一样不自动重试；`usePath('relay')` 之后用中转连上；收到 `path` 信号后换隧道；不给 `paths` 的连接只走中转。**同步性**：`retry()`、`ensure()`、`resume()` 连着调，只开一条 socket；试探途中 `close()`、换配对、`usePath()`，试探的那条被关掉，不成为 `live`，不改记录。**没登录的直连隧道**：已就绪、没带过登录、没有在途请求时被对方关掉，状态不变、`reconnects` 不加、没有重连的定时器，下一次请求开新的 |
| 换隧道不提示 | `apps/web/test/connection-signal.test.ts` 加一条：隧道一直是 `connected`、推送通道断开不到两秒又好了，什么都不显示。`runtime` 把 `onTunnelReplaced` 接到 `stream.reconnect()` 由端到端测试 ① 守着 |
| 记录的读写 | `apps/web/test/tunnel-store.test.ts`：`path` 记录跟着断开和换配对清掉；别的 `generation` 的记录读成没有；坏记录读成没有 |
| 说法 | `apps/web/test/connection-notice.test.ts`：`direct_unreachable` 的标题、正文和两个动作；整页还是浮层；菜单行按连接方式 |
| 界面 | `apps/web/test/connection-page.test.tsx`（D5，浏览器测试） |
| CSP 与构建 | `apps/web/test/web-build.test.ts`：`VIBENCH_DIRECT_ORIGINS` 合规的接受，带分号、空白里夹引号、裸 `*`、非回环的 `ws://` 构建失败；`hostedCsp` 只传两个参数时含 `wss://*.ts.net`。`apps/web/test/build/hosted-build.test.ts`：产物的 `connect-src` 含它；本机构建的 `directOrigins` 是空的。`pnpm test:publish` 核对 role 和构建的 CSP 逐字相同（D8 变绿） |
| 托管 Web 端到端 | `apps/e2e/test/hosted-direct.test.ts`：① 新配对，主机先开了直连：登录后连接行变成「直连」，全程没有出现过连接浮层（推送通道那条也没有），之后中转上这台设备没有新的连接；② 主机 `direct clear` 后页面保持断开，说法对，点「改用中转」恢复，连接行是「经中转」；主机再 `direct set`，进连接页不刷新就能切回直连；③ 主机没开直连：不试，连接页「直连」灰着；④ 两个标签页同步切换；⑤ 配对了没登录，停在登录页超过一分钟（把 60 秒用测试钩子缩短）：没有连接提示，之后照常能登录。直连下的身份核对不在这里测（地址和主机 ID 绑在一起，造不出「同一个地址、另一个身份」），由上面 `tunnel-connection.test.ts` 的假 socket 覆盖 |
| 实机 | D9、D10 |

收尾：根目录 `pnpm test --changed`、`pnpm typecheck`、`pnpm test:hosted --changed`（改了 `apps/server/src/relay/` 和 `apps/web/src/lib/tunnel/`，属于托管专属的代码），按 `kb/docs/reliability-checklist.md` 对一遍。`Verified:` 尾注照测试命令通过时打印的建议值写。

### 风险与待定

- **`tailscale` 命令行的参数和 JSON 字段**：`serve --bg --https=443 --set-path`、`… off`、`status --json` 的 `CertDomains` 是照 12-09 实验时的 1.104.1 写的，D3 实现时以 Atlas 上 `tailscale serve --help` 和实际输出为准，假 `tailscale` 的样本从真实输出抄。
- **被中转撤销资格（`host_revoked`）不会停掉直连**：撤销的是中转那边的准入，主机的 Noise 密钥和通行密钥没变，直连走的是用户自己的 tailnet，不归中转的管理员管。要同时停掉直连，在 Mac 上 `vibench direct off`。写进 `deployment.md`。
- **Tailscale 关着时试直连多久失败没测**：推测解析不到名字会很快失败。页面自己设了 5 秒，最坏情况是后台多挂 5 秒一条不通的连接，用户看不到。D10 顺带看。
- **Chrome 拒绝之后的表现没测**：推测之后不再弹框、连接立刻失败。说法已经不依赖读出来的权限是什么。D9 验收 6 时看。
- **`tailscale serve` 的配置被别的程序整个覆盖**：`direct status` 会发现并提示重新 `on`。页面上表现为「直连连不上」。
- **dev 和 live 共用 Atlas 的 443**：挂载路径带主机 ID 前 8 位，两边的主机 ID 不同，不会撞。dev 不开直连。
- **直连期间中转关着（`relay off`）**：直连照常。但第一次的选择要先经中转拿地址，所以中转关着时新设备连不上、也就不会试；已经是直连的设备不受影响。写进 `deployment.md`。
- **回滚**：live 回滚到这一版之前，旧版本不认识 `direct.json` 和 `server.direct_port`（不认识的键原样保留），转发会指向一个没人听的端口，设成直连的设备连不上；回滚前先 `vibench direct off`，忘了的话设备上点「改用中转」。托管 Web 回滚到这一版之前，要先退 deploy 仓库 role 的 CSP 改动，否则探活因为 CSP 对不上切回来。都写进 `deployment.md`。
- **从 D4 合入到 D8，`pnpm test:publish` 有一项是红的**：见「逻辑变动」的 deploy 一段。想缩短这段时间，可以让 deploy 仓库的 role 改动先写好不应用（那个测试读的是工作区）；要不要这样做由协调者定。
- **Mac 在 Tailscale 里改了名字**：直连地址变了，要 `vibench direct off` 再 `on`。设成直连的设备会连不上，改用中转、进一次连接页就拿到新地址。
- **笔记本带出门**：在家自动试成了直连的 Mac，出门后没开 Tailscale 会看到整页的「直连连不上」，点一次「改用中转」之后就一直是中转。这是「不通时不退回」的直接结果，已知，不处理。

## 修订记录

### 2026-12-11 第一次：相对 12-04 版

| 改动 | 原因 |
|---|---|
| 直连入口从「主端口上的一个路径」改成独立的监听器，去掉「带 Tailscale 头就拒绝」的保险 | 实验结论 1：`serve` 转发去掉前缀 |
| `on` 里先等证书；`direct_set` 排在转发和证书之后 | 实验结论 2：第一次签证书约 18 秒，会让设备的第一次试探超时 |
| Chrome 的权限框开着时不计 5 秒 | 实验结论 3、7：照原计划自动试，但人点框的时间不该算超时 |
| 「到不了」的说法加上代理软件接管解析；`on` 里对本机提醒；文档写处理办法 | 实验结论 4 |
| 去掉 iCloud 专用代理的说法和风险 | 实验结论 9 |
| 切换只在连接页；账号页不显示；「Mac 关闭了直连」并进「到不了」；手机验收减到两项 | 用户 12-09：手机默认用不上。要用户点头（「要用户定的事」4） |
| `direct.json` 去掉 `mount`；`build.json` 不加 `directOrigins`；脚本独立成 `cli/direct.ts` | 少存能推出来的东西；`relay.ts` 的参数校验是给 `join` 写的 |
| 新增 `VIBENCH_DIRECT_PORT`、`server.direct_port` | 独立监听器要一个重启后不变的端口 |
| 「现状」重写 | 按 12-11 的代码核对 |
| 实施步骤拆成 D1–D11，带类别、依赖、完成标准 | 任务要求 |

### 2026-12-11 第二次：按审阅（`crd-hd-spec-rev`）

六条阻断都对着代码核实过，全部成立。B2、B3、B5 的改法和审阅建议的不一样，理由在表里。

| 审阅 | 怎么改的 |
|---|---|
| B1 试探切过去之后会弹「推送通道断开」 | 采纳。关键决策 9：`onTunnelReplaced` → `stream.reconnect()`；三处换隧道都调；单元测试和端到端 ① 守着 |
| B2 `open()` 改成异步会重入、泄漏 | 采纳问题，改法更简单：`open()` 保持同步，记录和权限状态都缓存在内存里（关键决策 8）。没有用审阅建议的代次加占位标志：把唯一的异步点挪到连接外面，就不需要它们。试探本身仍是异步的，作废规则写在 `probeDirect` |
| B3 离线的 `direct_set` 必然失败 | 采纳问题，改法相反：`direct_set` 不提供离线的路（关键决策 5），`direct on` 要求 Server 在运行。离线开启本来也没法当场确认端口监听得上。`clear`、`status` 离线照常，不需要端口和身份 |
| B4 直连入口缺中转那一侧的保护 | 采纳。关键决策 3：HTTP 限额、`autoPong: false`、`handleProtocols`、原始 URL 比对、没登录满 60 秒关。Web 这边（关键决策 12）不看关闭码，凡是「已就绪、没带过登录、没有在途请求」的直连隧道关了都不算断开 |
| B5 `relay leave` 没带 `--yes` 也会先拆直连 | 采纳问题，改法不同：不在 CLI 里查 `--yes`，改成先只读地记下地址，`leave` 成功之后才撤转发。`leave` 因为别的原因失败时同样不会动直连 |
| B6 CSP 的调用点没对齐；D2、D4 结束时编译不过 | 采纳。默认值照审阅建议用 `HOSTED_DIRECT_ORIGINS`，写明 `test:publish` 在 D4 到 D8 之间是红的；调用点列全；D2 补两个测试文件；说法和测试桩从 D5 挪到 D4，分界改成「`src/lib` 和接线」对「组件和页面」 |
| S1 没有「登录了」的事件 | 采纳。`askHost()` 挂在 `AppLayout` 的 `loggedIn`；打开连接页时再问一次 |
| S2 CLI 的细节 | 全部采纳：路径写对、`DNSName` 去尾点、证书循环重试、留标准错误、复用 `inTailnet`；改端口的情况由 `on` 认出自己的旧转发并替换 |
| S3 登记、截图、D8 | 全部采纳：`hosted-changes.ts` 补三个路径；截图从新的浏览器测试出；D8 只跑一次 `deploy_all.sh`，补回滚顺序 |
| S4 两处说明 | 采纳：「要用户定的事」加第 8 条和表头那句；撤销不停直连的理由写进风险 |
| S5 再砍两处 | 采纳。`permission_denied` 不单列（并进「要用户定的事」4 的第 ④ 项，等用户点头）；`pnpm stack` 的 `direct on | off` 和 D7 的隔离栈走查砍掉，D7 只剩收尾 |
| S6 校验加固 | 采纳：构建参数、`direct.json` 的地址、`allowedDirect` 三处的规则都写明了 |
