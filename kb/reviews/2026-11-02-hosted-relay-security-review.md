---
created: 2026-11-02
tags:
  - hosted-pwa
  - relay
  - tunnel
  - pairing
  - security
  - review
---

# 托管 PWA 第 3、4 期安全审阅（T15b）

## 协调者摘要（hpr-sec-review）

- **结论**：加密层、配对与登录的授权模型站得住。以下都没有发现缺陷：Noise NK（F1–F3、nonce、密钥所有权）、隧道帧编解码、隧道入口的路径与来源判断、通行密钥的 RP/UV/handle 校验、撤销即时关闭存量流、配对 token 的一次性事务，以及 P5-S 的推送归属与撤权。问题集中在**可用性**和**Web 的两处凭据保护**：
  - 中转可以被单个匿名连接打崩；
  - 主机可以被「只知道 hostId」的攻击者反复踢掉全部合法通道；
  - 匿名上传没有上限；
  - SVG 缩略图在 Chromium 里有一条以 app 源执行脚本的路径；
  - 托管页退出登录在离线时不清本地登录。
  - 没有高危。
- **建议**：主机加入生产中转之前先修 1–5。第 1 条影响的是**已经部署在 vibench-hosted 的生产中转**（`fee13b6`）；升级它要按决定 3 走用户批准。
- **基线**：第 3、4 期是 `fa9f0e2`。P5-S 是 `fa9f0e2..091b1b6`，按决定 37 单列在第 5 节。
- **发现**（严重度从高到低。来源编号指子审阅区域：A＝Noise/帧/主机数据通道，B＝Server 入口与认证，C＝托管 Web，D＝中转与部署链）：

| # | 严重度 | 位置 | 一句话 |
|---|---|---|---|
| 1 | 中 | `apps/relay/src/server.ts:42-43,79-83`（D-1） | 匿名客户端连上 `/ws` 后只发 WS 层 ping、自己不读，自动回的 pong 在中转内存里无界堆积。单连接 16 MiB 就让堆涨到 614 MiB，可以 OOM，所有主机和设备一起断开 |
| 2 | 中 | `apps/server/src/relay/data.ts:83-92`、`connector.ts:156-162`；`apps/relay/src/relay.ts:119,207-226`（A-1） | 只需知道 hostId：先占住握手名额，再狂发必被拒的设备连接。主机的 `reject` 会耗尽中转给它的控制额度，中转随即关掉主机 control，全部合法通道（含已登录）被销毁，可以反复触发 |
| 3 | 中 | `apps/server/src/relay/http-tunnel.ts:180-233`；`apps/server/src/http/app.ts:177-203,561-563`（A-2） | 匿名请求的上传总量没有上限，正文被 `c.req.text()` 整体读进内存。单个 240 MiB 请求，堆峰值 985 MiB；8 条匿名通道并发可能让本机 Server OOM |
| 4 | 中 | `apps/web/src/lib/tunnel/preview.ts:223-233`、`features/acceptance/hosted-artifacts.tsx:55-57`（C-2） | SVG 缩略图是 app 源下 `image/svg+xml` 的原样 blob。在 Chromium 里由浏览器发起顶层打开时，SVG 脚本以 app 源运行，能读 IndexedDB 里的登录 cookie 和 pin |
| 5 | 中 | `apps/web/src/app/use-logout.ts:19-29`、`lib/tunnel/connection.ts:259-260,394-405`（C-1） | 托管页「退出登录」的请求没发出时（Mac 不在线、中转不通、版本闸门挡下），IndexedDB 里的登录不清、其他标签页不通知，页面却显示已退出；重新加载后又是登录状态 |
| 6 | 低 | `apps/server/src/relay/data.ts:85-90,203`；`apps/relay/src/relay.ts:42-48,72-97`、`config.ts:2-9`（A-3、D-2、D-3） | 匿名准入可被少量 IP 占满：主机 2 个握手名额（只要 hostId）、中转每主机 8 个匿名名额、全局 pending 256、限流键表 8192。不驱逐已有连接，但挡住已配对设备的重连、attach 和主机 control 重连 |
| 7 | 低 | `apps/web/src/lib/tunnel/preview.ts:35-36,226`（C-3） | GIF 只按逻辑屏尺寸检查像素：35 字节的 GIF 算 1 像素，Chromium 按首帧解码，内存约 +2.2 GiB；缩略图自动读取，打开 Issue 即触发 |
| 8 | 低 | `deploy/hosted/proposal/deploy-repo.patch:259-291`（D-4，next-up 另加项） | 中转上游 5xx 时，Caddy 的 error 日志带客户端 IP、端口、带 query 的 URI、UA 等请求头，经 `caddy` unit 进 Vector/VictoriaLogs（保留 100 年），不符合决定 18 |
| 9 | 低 | `deploy/hosted/remote.py:166-181`；`deploy-repo.patch:83-95`（D-5） | 发布前快照和每 6 小时的备份，都以 root 在 vibench-relay 可写的目录里跟随 symlink；中转进程失陷后，可以借此让 root 往任意目录写文件，或拷走别的 SQLite |
| 10 | 低 | `apps/web/src/app/runtime.ts:241-262`、`lib/tunnel/disconnect.ts:41-55`（C-4，A4-I 观察 3） | 「断开这台主机」不结束主机上的登录；之前泄露的 cookie 仍可用到 180 天到期 |
| 11 | 低 | `apps/web/src/features/acceptance/hosted-artifacts.tsx:105-106`（C-5，next-up 另加项） | PDF 预览 iframe 不带 sandbox，blob 与 app 同源，不可信字节的隔离完全靠浏览器自带的 PDF 查看器 |
| 12 | 低 | `apps/server/src/relay/management.ts:33-41`、`host.ts:155-161,185`；`http/app.ts:148-150`（B-1，A4-I 观察 2） | 离线 `relay leave/join` 不结束通行密钥登录；本机入口的鉴权不看登录来源，旧托管登录在本机入口继续有效（远程经隧道无效） |
| 13 | 低 | `apps/server/src/relay/streams.ts:23-31`；`management.ts:23-32`、`state.ts:102-110`、`host.ts:72-86`（B-2） | 存量 SSE/隧道只在登记那一刻复查登录。绕过进程内撤销钩子的改库（CLI 与 Server 的 state dir 不一致、中转模块启动失败后 CLI 走离线）留下活着的流，直到到期计时器 |
| 14 | 低 | `apps/server/src/relay/ingress.ts:99-100`、`http-tunnel.ts:170`（A-4、B-3） | 非规范的百分号编码被当成同一路由：`/api/%73tream` 绕过「每隧道 SSE ≤2」（预算兜在 3 条）；`%ff` 走 internal_error，不是 route_not_allowed |
| 15 | 低 | `deploy/hosted/proposal/deploy-repo.patch:321-338`（D-6） | 中转的 systemd 沙箱缺 `IPAddressDeny`、`RestrictAddressFamilies`、`CapabilityBoundingSet=`、`SystemCallFilter` 等（纵深防御） |
| 16 | 低 | `packages/noise/THIRD_PARTY_NOTICES.md:3-12`；托管构建的 `third-party-licenses.md`（C-6） | 托管包含派生自 Paseo（Apache-2.0）的 NK 状态机，但发布物的许可文件里没有 Paseo 声明（合规） |
| P-1 | 观察 | `apps/server/src/domain/push.ts@091b1b6:222-224` | P5-S：subscribe 事务只复查钥匙行还在，不比对钥匙的 hostId。换身份竞态下会留下一条永不发送、`hostChanged` 也删不掉的订阅。授权不受影响 |

- **观察**（不算缺陷，第 4 节）：
  - 托管登录是 180 天、JS 可读、哪里都能用的 bearer token；
  - 配对流程里删钥匙的判定用了未经认证的 `offer.hostId`；
  - 中转可伪造粘住的 `identity_failed`；
  - 意外的中转消息会把主机永久停在 `invalid_message`；
  - prologue 没有已知答案测试；
  - Caddy reload 会断掉全部中转 WS；
  - 远端不核对审批过的 tar 哈希；
  - 其余见第 4 节。
- **证据**：本人的取证在 `tmp/hosted-pwa-relay/work/hpr-sec-review/b/`（隧道路径与 Hono 路由 27 例），子审阅的在 `a/`、`c/`、`d/`（脚本和输出）。第 1、2、3、4、5 条都对照代码复核过；第 1 条本人独立复现过（`d/ping-flood-recheck.log`）。
- **方法**：本人审 B 区域，另派 3 个只读子审阅（同一模型）审 A、C、D；中危全部复核代码和取证输出，低危抽查。清单里每一项都有结论（第 3 节）。
- **未验证**：
  - VPS 上实际渲染的配置（没上去看）；
  - 第 1、2 条在生产上的门槛（IPv6 计数、带宽）；
  - WebKit/iPhone/Firefox 上的第 4、11 条；
  - 第 4 条的右键菜单路径。
- **交给协调者**：修复分派与是否记入 `kb/known-issues.md` 见第 6 节。本报告不提交。

## 1. 范围、方法与严重度

**范围**：

- 第 3、4 期按任务文件：`apps/relay`、`apps/server/src/relay/`、`packages/noise`、`packages/connection`、`apps/server/src/auth/` 和 `http/app.ts`、`http/version.ts` 的相关部分、`apps/web/src/{hosted,lib/tunnel,lib/pairing,lib/connection}`、`apps/web/sw`、产物预览组件、`deploy/hosted/`。
- 审阅清单：
  - `kb/plans/2026-10-29-hosted-pwa-relay/tunnel.md`「安全审阅要点」1–9；
  - next-up 另加的两条（PDF iframe、Caddy 错误日志）；
  - `私有归档·2026-11-02-hosted-relay-pair-server.md`「交给协调者」第 4 条；
  - pair-web「决定」；
  - A4-I「给安全审阅的观察」1–10。
- P5-S（决定 37）只看 push-server 总结「交给协调者」第 4 条列的点，见第 5 节。

**基线与读法**：

- 第 3、4 期读 `fa9f0e2` 的 `git archive` 快照（`tmp/hosted-pwa-relay/work/hpr-sec-review/base/`），行号都按快照；P5-S 用 `git show 091b1b6:<路径>`。
- 需要运行的取证，都先确认相关目录与基线无差异，再在主 checkout 跑单个文件或独立脚本。
- C 区域的一次 hosted 构建，跑在工作区里别人未提交的 `packages/connection`、`packages/http` 改动之上（`apps/web` 与基线一致），只作辅助证据，不影响引用了它的结论。
- 没跑任何全量测试；没碰 VPS（连只读 SSH 都没有）、live、`pnpm stack`、dev 组。

**分工与可信度**：

- 本人审 B（Server 入口、认证、撤销、owner socket）。
- A（Noise、帧、主机数据通道）、C（托管 Web）、D（中转与部署链）交给 3 个只读子审阅，都是同一模型，被审代码也是同一模型家族写的；所以实现者总结只当线索。
- 子审阅的中危结论，本人逐条对照基线代码和取证输出复核。第 1 条另外独立重跑过一次。低危和观察是抽查，标「子审阅取证」的来自子审阅的脚本。

**严重度**：

| 级别 | 含义 |
|---|---|
| 高 | 无需受害者配合的远程攻击者（含中转运营者）能越权访问业务或凭据，或能破坏加密、身份 |
| 中 | 需要一定前提（受害者操作、知道 hostId 和公钥等）的越权或凭据泄露；或者能挤掉已建立的合法连接、拖垮本机或中转的 DoS |
| 低 | 纵深防御缺口、少量信息泄露、需要很强的前提 |
| 观察 | 不算缺陷，但和 spec 不一致或值得记录 |

## 2. 发现详情

### 1（中）中转：WebSocket ping 洪泛让内存无界增长（D-1）

- **前提**：能连 `wss://relay.vibench.dev/ws`，不需要任何凭据；几秒内发出约 20 MiB。
- **路径**：
  1. 升级后不发首条 JSON（pending 状态可以保持 5 秒），连续发空的 ping 帧，掩码后每帧 6 字节，自己从不读。
  2. `startRelay` 建 `WebSocketServer` 时没有关 `autoPong`（`apps/relay/src/server.ts:42-43`；ws 8.22.0 默认开，`ws/lib/websocket.js:1265`），也没有监听 `ping`，于是每个 ping 都自动回一个 pong。
  3. 对端不读，pong 就以 Writable 缓冲条目留在 JS 堆里。
  4. 中转的转发预算（记录队列、bufferedAmount 水位、64 MiB 全局）、`sendJson` 的 256 KiB 熔断、限流桶，都只计记录或 JSON，不管控制帧。
- **证据**：
  - 本人复现：`d/run-ping-flood.sh 16 0 1 8` 跑基线中转，结果在 `d/ping-flood-recheck.log`。单连接 1.6 秒写完 16 MiB ping，中转堆峰值 614 MiB、RSS 263→821 MiB。
  - 子审阅经 Caddy 2.11.4（照补丁的 vhost）复现：24 MiB ping 让堆涨到 867 MiB，合法回显延迟最高 1.8 秒。加 `--max-old-space-size=400` 时中转报 `heap out of memory` 后退出，合法 control/device/attach 全部 1006。
  - 修法演练（`run-caddy-flood-fix.sh`）：堆 89 MiB，合法延迟 ≤21 ms。
- **影响**：
  - 生产 unit 是 `MemoryMax=512M`，推测会被 OOM 杀掉，所有主机和设备一起断开。反复打可能撞上 `StartLimitBurst=10/60s`，中转就停着不再拉起（推测）。
  - 违反中转 spec「超限不会正常触发 OOM、保护既有合法连接」。
  - **当前部署在 vibench-hosted 的 `fee13b6` 已受影响**。还没有主机加入，所以目前只是可用性问题。
- **修法**：
  - `new WebSocketServer({ …, autoPong: false })`，并加 `ws.on('ping', () => ws.terminate())`。主机、浏览器和测试都只用应用层 ping/pong，不发 WS 层 ping，关掉不影响兼容。
  - 补回归测试：pending、device、paired 三种状态各发 N 个 ping、不读，断言连接被断开、堆有界、已有配对照常传输。
  - 修好后升级生产中转，范围同决定 24/33，要用户批准。
- **置信度**：已确认（本机）；生产上被 OOM 杀和撞上 StartLimit 是推测。

### 2（中）主机：拒绝洪泛耗尽中转控制额度，驱逐全部合法通道（A-1）

- **前提**：
  - 知道 hostId（在配对链接里，旧设备、看过链接的人、中转运营者都知道），不需要公钥；
  - 有多个源 IP：按每 IP 每主机突发 5 推算，约 13 个 IP 打一轮，13–26 个可以持续打（推测）。
- **路径**：
  1. 用 2 条连接 paired 之后不发首条 NK，占住主机的 2 个握手名额（`data.ts:88,118,203`）。
  2. 再连续发起设备连接。主机对每一个都经 control 发 `reject host_busy`（`data.ts:84-92`，经 `connector.ts:160-162`），发送频率没有任何限制。
  3. 中转对主机发来的**每条**控制消息都从主机控制桶里扣（`relay.ts:119`，30/s、突发 60）。桶空就 `fail` → `closeHost`，全部 pair 以 `host_offline` 关闭（`relay.ts:207-209,221-226`）。
  4. 主机收到 `rate_limited` 后 `closeData()`（`connector.ts:96-99,130-133`），之后退避重连。`rate_limited` 不在终止码里（`connector.ts:16-22`），所以能恢复，但攻击者每次重连后都能再打一遍。
- **证据**（子审阅取证，本人核对了代码和输出）：`a/probe-reject-flood.ts`、`.out`。真实中转，每主机限额全部是生产默认值，只放宽了每 IP 限额来模拟多 IP；真实的 Connector、RelayData，主人设备做完了真实 NK 握手和版本发现。结果：2 个占位连接之后发起 64 个连接，61 个被主机拒绝；第 279 ms 主人通道收到 `4404 host_offline`；主机状态 `{"connection":"error","lastError":"rate_limited","devices":0}`。
- **影响**：已登录、正在下载、带 SSE 的合法通道全部被挤掉，托管入口可以被持续打断，违反 spec「满额拒新不淘汰旧」。主机侧的「拒新」放大成了中转侧的「驱逐全部」。
- **修法**：
  - 主机：control 出站加令牌桶（例如 ≤10/s、突发 20）；超额时直接丢掉 incoming，不发 reject，让中转的 10 秒 attach 期限自己关掉配对。
  - 中转：`reject` 不扣主机控制桶，或者桶空时只丢消息、不 `closeHost`；另外按主机限制新建配对的速率。
  - 补联调用例「持续 host_busy 时已登录通道不断」。
- **置信度**：已确认（本机，主人通道是已建立但匿名的状态；`closeHost`、`closeData` 都不区分是否登录，从代码可以确定已登录也一样）。

### 3（中）主机：匿名上传没有总量上限，正文整体缓冲（A-2）

- **前提**：知道 hostId 和主机公钥（都在配对链接里），能完成 NK。中转限每 IP 每主机 2 条匿名配对，凑满 8 条要 4 个 IP。
- **路径**：
  1. 匿名设备 POST `/api/auth/passkey/link`（或 `register/options`、`login`、`register`），不带 content-length。
  2. ingress 不转发 content-length（`ingress.ts:105`）；只有设备自己写了才有 `requestExpected`（`http-tunnel.ts:180-198`）。
  3. 处理器每读一块，主机就补 32 KiB credit（`http-tunnel.ts:219-233`）。
  4. 这些路由先 `requireTunnel`，然后直接 `readBody` → `c.req.text()` + `JSON.parse`（`app.ts:189-195,561-563`）。`/api/*` 上没有 bodyLimit。
  5. 中转 60 秒匿名窗口里，按 4 MiB/s 每方向能送约 240 MiB。
- **证据**：子审阅取证，本人核对了代码和输出。`a/probe-anon-upload.ts`、`.out`，用的是真实的 createRuntime + createTunnelDispatch + HttpTunnel + 匿名 ChannelAuth，省掉了 Noise 和中转：
  - 256 MiB 合法 JSON：全部收下（8192 次 credit），回 409；RSS 355→1332 MiB。
  - 240 MiB 无效 UTF-8：堆峰值 985 MiB、RSS 330→1544 MiB。
  - 需要登录的 `/api/projects`：0 字节，401 并 cancel（对照）。
- **影响**：本机 Server（同时承载本机入口和 Dispatcher 会话）内存压力达 GiB 级。4–5 路并发就超过 Node 默认堆上限，推测 fatal OOM 退出；每 60 秒可以重来一次。中转不可信时连 60 秒上限也没有（观察 A-O4）。
- **修法**：
  - HttpTunnel 给每个请求的上传总量设上限：匿名通道很小（例如 64 KiB），已登录通道按 Web 最大的实际提交定。超限只结束该流，并加墓碑。
  - `/api/*` 加 bodyLimit 作纵深防御。
  - 主机自己给匿名通道限时。
- **置信度**：缓冲已确认；8 路并发 OOM 是推测，没有实际跑，以免拖垮机器。

### 4（中）Web：SVG 缩略图是 app 源下可执行的原样 blob（C-2）

- **前提**：
  - 攻击者能让 Agent 交上一个带 `<script>` 的 SVG 产物，例如通过仓库内容或网页做提示注入。
  - 受害者用 Chromium 系浏览器，并以浏览器发起的导航把缩略图打开成顶层页面：复制图片地址粘贴到地址栏，或拖到标签栏。右键「在新标签页中打开图片」是否同样不继承 CSP，没能自动化验证（推测）。
- **路径**：
  - 托管模式下图片类（含 `image/svg+xml`）的缩略图走 `PreviewThumb` → `usePreview(url, 'image', mime)`（`hosted-artifacts.tsx:55-57`）。
  - `read()` 对 SVG 跳过像素检查；kind 为 image 时，blob 原样带着产物的 mime（`preview.ts:223-233`），不像查看器那样经 `svgDocument` 包一层 CSP。
- **证据**：
  - 本人核对了代码。
  - 子审阅逻辑测试 `c/tests/preview-blobs.test.ts`：缩略图 blob 是 `image/svg+xml`，正文原样带 `<script>`。
  - 浏览器取证 `c/tests/svg-blob-toplevel.log`：Chromium 新标签 `goto(blob)` 时，无论 app 页有没有 CSP（none、meta、header、both），SVG 脚本都运行，同源、能拿到 indexedDB。
  - 对照：页面发起的 `target=_blank` 会继承 CSP，脚本不运行（`svg-blob-open.log`）；WebKit 不能从别的页面导航到这个 blob（iOS 不受这条路径影响）。
  - 查看器用的 HTML/SVG 包装页带注入的 meta CSP，顶层打开也不执行（`html-blob-toplevel.log`）。
- **影响**：脚本以 `https://app.vibench.dev` 源运行，能读 IndexedDB 里的 relayUrl、hostId、pinnedKey 和 `session.value`，再经顶层导航外传。拿到这些就能从任何地方经中转登录主机，有效期最长 180 天（登录不绑设备，观察 B-O1）。
- **修法**：
  - SVG 缩略图改用 `data:image/svg+xml;base64,…`（不透明源），或者也走 sandbox iframe + `svgDocument`，或者托管模式下 SVG 只显示图标。
  - 再由 `read()` 统一保证：所有预览 blob 的类型，都是顶层打开也不会执行的类型。补测试守着。
- **置信度**：机制已确认（Chromium，浏览器发起的导航）；右键菜单路径是推测。

### 5（中）Web：托管页退出登录在请求没发出时不清本地登录（C-1）

- **前提**：共用或借来的设备上，用户在 Mac 睡眠、断网或中转不通时点「退出登录」；版本不一致、20 秒内没建起隧道也一样。之后另一个人用这个浏览器。
- **路径**：
  - `use-logout.ts:19` 托管模式下 `api.logout().catch(() => undefined)`，`onSuccess` 照常执行：清查询、清草稿、跳到登录页，不碰 IndexedDB。
  - `connection.ts` 的 `loggedOut()` 只在请求已交给隧道之后才调用（`:276,286-288`）。`:259 checkPairing()` 和 `:260 ensure()` 在 try 之外，host_offline、relay_unreachable、busy、version_blocked 时直接抛错，到不了 `loggedOut`。
  - 即使到了，墓碑写失败也被吞掉（`:396-404`）。
- **证据**：本人核对了代码；子审阅逻辑测试 `c/tests/logout-unsent.test.ts` → `review-tests.log`：
  - `logout fetch: refused: Atlas 现在不在线`；
  - 退出后 IndexedDB 仍是 `{"value":"tok_live",…}`；
  - 标签页信号 `[]`；
  - 模拟重新加载后带着 `vibench_session=tok_live` 请求，得到 200。
- **影响**：用户明确要求退出，页面也显示已退出，实际上本地凭据还在，别的标签页一直登录；Mac 上线后，下一个人就以原用户身份获得全部业务权限，包括让 Agent 在 Mac 上执行代码。这违反 spec「logout 本地清理视为明确用户意图」「不能假称成功」。
- **修法**：
  - TunnelConnection 加显式的 `logout()`：先取出当前 cookie 值；再在一个 IDB 事务里写墓碑并广播 `logout`，这一步失败时明确报「这台设备上的登录没能清除」；最后尽力发一次 `POST /api/auth/logout`，不重试。
  - 没发出时提示「Mac 上这次登录要等它上线后处理」。
  - 补测试：主机不在线、版本闸门拒绝、IDB 写失败三种情况。
- **置信度**：已确认（逻辑测试复现）。

### 6（低）匿名准入可被少量 IP 占满（A-3、D-2、D-3）

三处叠加，都不驱逐已有连接，但挡住新连接。注意每台已配对设备重连时都先以匿名身份进来，所以被挡住的不只是「新设备」：

1. **主机握手名额（A-3）**：只有 2 个，paired 后最多被占约 10 秒（`data.ts:85-90,118,203,246`）。只需 hostId、不需要公钥，1–2 个 IP（中转每 IP 每主机 2 条匿名、10 次/分钟）就能让新连接几乎一直被 `host_busy` 拒绝。子审阅取证 `probe-reject-flood.out`：2 个占位之后 61/64 被拒。这也是第 2 条的第一步。
2. **中转每主机匿名名额（D-3）**：8 个，每 IP 2 个。知道 hostId，用 4–5 个 IP 就能长期占满（`relay.ts:92-97,132-137`）。`anonymousGlobal=128` 恰好等于全局配对预算（64 MiB / 512 KiB），匿名连接能吃光整个中转的新配对额度。
3. **中转准入资源（D-2）**：首帧前的 pending 全局 256、每 IP 8、可占 5 秒；限流键表 8192，而且 `host:${ip}` 键在验凭据之前就建好（`relay.ts:77`）；join 全局 60/分。占满后，主机掉线后的 control 重连、主机开的 attach 都进不来。

- **修法**：
  - 主机：paired 后等首条 NK 的期限缩到 2–3 秒；握手名额只计正在做 NK 的连接（NK 计算不到 1 ms）。
  - 中转：`firstMessageMs` 缩到 1–2 秒；限流键在凭据验过之后再建；先收首帧再按角色记账，给 host/attach 留余量；`anonymousGlobal` 明显低于配对预算；`anonymousPerIpHost` 小于主机的握手名额。
  - spec 写明「hostId 泄露后只能 leave 再 join 来轮换」。
- **置信度**：代码路径已确认；所需 IP 数是推算。

### 7（低）Web：GIF 像素上限可被首帧尺寸绕过（C-3）

- **路径**：`imageSize` 对 GIF 只取逻辑屏宽高（`preview.ts:35-36`），`:226` 拿它和 20,000,000 比。Chromium 会把图片尺寸扩到首帧大小。
- **证据**（子审阅取证，本人核对了代码）：
  - `c/tests/gif-bounds.log`：首帧 6000²/20000² 时 `naturalWidth` 为 6000/20000，imageSize 却是 1×1。
  - `gif-memory.log`：16/64/256 MP 时浏览器 RSS 分别 +140/+582/+2258 MiB。
  - WebKit 对样本报加载错误。
- **影响**：恶意 GIF 产物让页面内存暴涨乃至崩溃；缩略图自动读取，打开 Issue 就触发。
- **修法**：解析到第一个图像描述符，取逻辑屏和首帧矩形的并集来比较；解析不出就只给下载。补首帧大于逻辑屏的测试向量。

### 8（低）部署：中转的 Caddy error 日志进 Vector 和 VictoriaLogs（D-4，next-up 另加项）

- **事实**：
  - 补丁里中转 vhost 的 `log` 块只把 access log 改到本机文件，而且删掉了 URI 和头（`deploy-repo.patch:275-290`）。
  - 上游出错时的 `http.log.error.log0` 落到默认日志器，进 `caddy` unit 的 journal。外部 deploy 仓库的 Vector 白名单包含 `caddy`（`ansible/playbook.yml:106`），VictoriaLogs 保留 100 年。
- **证据**：子审阅用本地 Caddy 2.11.4 复现（`d/run-caddy-errorlog.sh`）。error 行里有 `remote_ip`、`remote_port`、`"uri":"/ws?probe=QUERY-SECRET"`、UA、Origin、客户端自带的 X-Forwarded-For；Cookie 和 Authorization 被 redact。**URI 不只是 `/ws`**，客户端带的 query 会原样记下。
- **影响**：发布重启、崩溃（可以用第 1 条人为制造）的窗口里，连接者的 IP/UA/时间会进集中日志并长期保存，违背决定 18；攻击者还能往集中日志里灌任意 query 和头。凭据不受影响：凭据在 WS 首帧里，升级失败时还没发出。
- **修法**：中转 vhost 加 `handle_errors { respond {err.status_code} }`。本地验证过：默认日志器的 error 行变成 0，本机 access.log 仍记 502（不含 URI 和头）。要改外部 deploy 仓库，需用户批准。

### 9（低）部署：root 在 vibench-relay 可写的目录里跟随路径（D-5）

- **前提**：中转进程已失陷，攻击者以 vibench-relay 身份执行代码。这正是独立用户要防的场景。之后运维发布或回滚一次，或者等到定时备份。
- **路径**：
  - `remote.py:166-181` 以 root 做三件事：`backups.mkdir(exist_ok=True)` 跟随 symlink；以 `mode=ro` 打开 `relay.sqlite`（也跟随 symlink）；在 `backups/` 里先以默认权限新建快照，写完才 `chmod 0600`。而 `/var/lib/vibench-relay` 归 vibench-relay。
  - 外部备份脚本（`deploy-repo.patch:93`）每 6 小时以 root 做 `sqlite3 … .backup`，同样跟随 symlink。
- **影响**：「中转用户失陷」被放大成「root 在任意目录写文件（内容部分可控）」，以及「把别的 SQLite 当中转库拷走、或者上传到 OSS 备份」。要真正拿到 root 还需要额外条件，没有构造出来（推测）。
- **修法**：快照放到 root 自己的 `/var/backups/vibench-relay/`；`O_NOFOLLOW` 加 `lstat` 检查属主；读库改为在 vibench-relay 身份下执行；新建文件前设 `umask 077`。

### 10（低）Web：断开这台主机不结束主机上的登录（C-4，A4-I 观察 3）

- **事实**：`disconnectHere`（`runtime.ts:241-262`）只做删订阅、退订、清 IDB、清页面，不调 logout；Server 上那次登录有效到 180 天到期。
- **影响**：
  - 之前泄露的 cookie（第 4 条、恶意扩展、设备被入侵），或者 IDB 删除后磁盘上的残留（推测），仍然能在本机入口和任何新隧道上使用（A4-I `observe.log`：两边都是 200）。
  - DisconnectSheet 的文案说「登录…全部清除」。
  - Mac 账号页只能删通行密钥，删了会连带同步了这把钥匙的所有设备一起失权。
- **修法**：在断开的 3 秒窗口里、`forget()` 之前，尽力并行发一次 `POST /api/auth/logout`；离线时文案注明「Mac 上这台设备的登录仍有效」。
- **结论**：按 spec 字面「断开清资料」不算违规，判为低危的纵深防御缺口。

### 11（低）Web：PDF 预览 iframe 不带 sandbox（C-5，next-up 另加项）

- **事实**：`hosted-artifacts.tsx:105-106` 的 PDF iframe 没有 `sandbox`（HTML/SVG 在 `:116-121` 是 `sandbox=""`）。blob 与 app 同源。
- **缓解因素**：
  - 类型固定为 `application/pdf`（`preview.ts:233`），不会被当成 HTML 渲染；
  - 父页面的 `frame-src blob:` 挡住了框内导航到 http(s)；
  - Chromium 的 PDF 查看器在独立进程里，Safari 不执行 PDF 里的 JS。
- **影响**：不可信字节的隔离完全靠浏览器 PDF 查看器。查看器一旦有漏洞，就直接落在同源上下文、能读 IDB 凭据（推测）。
- **修法**：
  - 实测 `sandbox="allow-scripts"`（不带 allow-same-origin）下 Chromium 和 Safari 能否显示 PDF：能就加上；不能就在托管模式下 PDF 只给下载，或者用 pdf.js 在 worker 里渲染。
  - 补「PDF 内含 URI 链接和 JS」的走查样本。

### 12（低）Server：离线 leave/join 不结束通行密钥登录，本机入口不看登录来源（B-1，A4-I 观察 2）

- **事实**：
  - 在线 leave/join 走 `hostChanged` 钩子 → `revokePasskeyLogins()`（`runtime.ts`、`host.ts:161,185`）。
  - 离线命令行在 `ownerCommand` 里新建的 `HostRelay` 没有设钩子（`management.ts:33-41`），`this.hooks.hostChanged?.()` 什么都不做，旧通行密钥登录留在库里。
  - 本机入口鉴权是 `auth.authenticate(token)`，不带 scope（`app.ts:148-150`），所以这些旧托管登录，以及任何通行密钥登录，在本机入口都有效。经隧道时有 scope 校验（`service.ts:123-126`），旧 hostId 的登录远程无效。
- **影响**：只限能连本机入口的人（127.0.0.1；dev 的 4620 经 tailscale serve 转发时，tailnet 也算本机）。被盗的托管 cookie 在本机入口一直可用，离线换身份之后也是。
- **修法**：
  - Server 启动时撤销 `passkeys.hostId ≠ 当前 hostId` 的通行密钥登录；或者离线 leave/join 直接在库里删除。
  - 本机入口是否接受通行密钥登录要做个明确决定：接受就写进 spec；不接受就本机只认密码登录。

### 13（低）Server：存量流只在登记时复查登录（B-2）

- **事实**：
  - `StreamRegistry.register` 登记后马上调 `isActive` 复查一次（`streams.ts:23-31`），之后完全依赖进程内的 `auth.revoked` 钩子；SSE 的 15 秒 ping 不重查登录。
  - 有两种情况会绕开这个钩子：
    - **state dir 不一致**：命令行和 Server 的 state dir 不同，命令行找不到 owner socket，就拿另一个目录的 owner 锁、走离线路径改库。owner 锁按 state dir 加，不按数据库（`state.ts:102-110`；`management.ts:23-32`）。
    - **中转模块启动失败**：Server 的中转模块启动失败时，会释放 owner 锁、不建 socket（`host.ts:72-86`），命令行同样会走离线路径。
  - 这两种情况下改密码，登录行被删了，但已开的 SSE/隧道活到到期计时器（最长 180 天），继续推送业务事件。
- **证据**：代码，已确认。live 的 `deploy/live.ts` 已给 `user` 带上 `VIBENCH_RELAY_STATE_DIR`（`:623-631`），正常使用撞不上。
- **修法**：
  - SSE 每次 ping 时、隧道 `maintain` 时，顺带 `auth.isActive(loginHash)`（一次索引读）；
  - 离线路径检测数据库是否正被另一个进程使用（锁放在数据库旁边）。

### 14（低）Server：非规范百分号编码的别名（A-4、B-3）

- **事实**：
  - `validateTunnelPath` 允许 `%XX` 编码非保留字符（`ingress.ts:99`），Hono 路由时会解码。本人的 `b/path-probe.log`：`/api/auth/%6dethods` 到达 methods（同一个匿名路由）。
  - `http-tunnel.ts:170` 判断 SSE 用的是原始字符串，所以 `/api/%73tream` 不计入「SSE ≤2」（子审阅取证 `a/probe-sse-alias.out`：10 条别名全部进了处理器）；每条 SSE 占 1 MiB 隧道预算，实际上限兜在 3 条，而且需要已登录。
  - `%ff` 让 `decodeURIComponent` 抛 URIError，走 internal_error、记 `source_error`，而不是 route_not_allowed。
  - 编码点段、编码斜线、`%00`、绝对 URL、`//`、反斜线、fragment、编码的 login，全部被拒，没有越权（27 例）。
- **修法**：只接受规范编码：拒绝非保留字符的 `%XX`，`decodeURIComponent` 的异常转成 route_not_allowed；SSE 判断用规范化之后的路径。

### 15（低）部署：中转 unit 的沙箱可以再收紧（D-6）

`deploy-repo.patch:321-338` 可以加：

- `IPAddressDeny=any` + `IPAddressAllow=localhost`（中转不需要出站连接）；
- `RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6`；
- `CapabilityBoundingSet=`；
- `PrivateDevices`、`ProtectKernel*`、`ProtectProc=invisible`、`RestrictNamespaces`、`SystemCallFilter=@system-service`（要实测）。

不要加 `MemoryDenyWriteExecute`，V8 JIT 需要它。用 `systemd-analyze security vibench-relay` 对比加之前和之后。

### 16（低，合规）托管发布物缺 Paseo 的 Apache-2.0 声明（C-6）

- **事实**：`packages/noise/THIRD_PARTY_NOTICES.md:3-12` 写明 NK 状态机派生自 Paseo（Apache-2.0），并要求「Distributors of the hosted Web must copy these notices and licenses into its release」。Vite 的许可输出不包含 workspace 包，hosted 构建的 `third-party-licenses.md` 里 `paseo` 出现 0 次；构建测试只断言了 react、react-dom、overpass。
- **修法**：`hostedPage()` 生成许可文件时并入 noise 的 NOTICES 和 `LICENSE.paseo`，并加一条断言。

## 3. 清单逐项结论

### 3.1 隧道 spec「安全审阅要点」

1. **F1–F3、前置限长、64 位 nonce、密钥所有权、无调试秘密出口**：**通过**（A）。
   - **F1 关闭后不透传**：`CipherState.clear()` 置 closed 并清零 key，之后加解密都抛 `CLOSED`（`packages/noise/src/internal/cipher-state.ts:24,39,47,65-70`）。
   - **F2 失败后不复用**：`Channel.run` 捕获异常后先 destroy 再抛固定码（`index.ts:21-29`）。
   - **前置限长**：握手恰好 48 字节，seal ≤65519，open 16–65535，都在加解密之前检查（`index.ts:38,42,43`，核心里还有一层）。
   - **64 位 nonce**：用 bigint，0…2^64−2，只有认证成功才前进；测试覆盖 2^32、2^53、两端（`cipher-state.ts:9,50-59`；`vectors.test.ts`）。
   - **密钥所有权**：输入密钥复制，destroy 只清副本；调用方的私钥实测不变（`a/probe-noise-codec.out`）。
   - **无调试秘密出口**：公开导出只有三个；错误对象只带错误码；网络边界吞掉异常文本。
   - 子审阅跑过 noise lifecycle/vectors 34 项、connection tunnel/relay 66 项、Server tunnel-http/tunnel-data/relay-connector 44 项，全过。
2. **握手、方向、prologue、发现帧、顺序、重放、取消竞态、seal 后失败**：**通过**（A）。
   - **握手与方向**：两条握手都是空 payload；两份上游向量核对了双向运输消息。
   - **发现帧**：主机先发 reply 再发 seal 过的发现帧；设备的第一条运输 record 必须是 ≤1 KiB、两个键的发现帧（`tunnel.ts:132-150`）；版本相等才创建 HttpTunnel。
   - **明文版本**：relay `paired` 里的 versions 主机不读，Web 也不用（`channel.ts:93`）。
   - **顺序与取消竞态**：record 按到达顺序 open，迟到帧也先 open 再进墓碑（≤256 个、30 秒）。
   - **seal 后失败**：seal 与 send 是同一个同步循环，失败就关闭，没有回退 nonce 的接口。
   - **缺口**：生产 prologue 没有已知答案测试（观察 A-O2）。
3. **connector generation、attach ticket、off/revoke/restart 销毁、匿名晋升、有界、本机独立启动**：**部分不通过**。
   - **generation**：两种 generation 没有混用（`connector.ts:125,134-137,156`；`host.ts:189-193,222`）。
   - **attach ticket 与销毁**：票据 10 秒；on/off/leave/control 替换或断开都 `closeData`，迟到的 incoming 被拒（A）。中转侧票据用 CSPRNG、一次性、绑 generation（D）。
   - **匿名晋升**：`device_state authenticated` 只在 `ChannelAuth.authenticate` 绑定登录时发出。登录要么来自经 scope 校验的通行密钥 cookie，要么来自刚完成的 passkey 仪式；options 不晋升（`ingress.ts:55-72`，`data.ts:158-162`，`app.ts:148-152,620-629`）（B）。
   - **有界**：数值都按 spec 实现了，但有四处缺口：WS 控制帧无界（第 1 条）、主机的「拒新」被放大成驱逐全部（第 2 条）、匿名上传无上限（第 3 条）、准入可被占满（第 6 条）。
   - **本机独立启动**：先 listen，回调里才 `relay.start()`，start 捕获全部异常（`runtime.ts:215-221`，`host.ts:72-86`）。
4. **路由编码绕过、头和 listener 不能伪造 tunnel 标记、密码 cookie 与 loopback 健康例外、origin/RP/UV**：**通过**，另有第 14 条。
   - **路由编码**：路径先按原始字符串校验，再构造 URL 并要求与原文一致（`ingress.ts:94-103,154-155`）；27 例实测没有绕过。
   - **tunnel 标记**：只在 `createTunnelDispatch` 里写进进程内的 WeakMap（`ingress.ts:80-85,162`）；网络 listener 每次新建 Request，任何头都进不了这张表。
   - **密码 cookie**：隧道鉴权要求通行密钥登录，而且属于当前 RP 和 hostId（`service.ts:123-126`）；`/api/auth/login` 在入口和路由里被拒两次。
   - **健康豁免**：只在非隧道、无 cookie、socket 地址是回环时才有，而且结果仍是 401（`version.ts:36-41`）。
   - **origin/RP/UV**：WebAuthn 的 expectedOrigin、expectedRPID、requireUserVerification 来自受信配置（`passkeys.ts:93-103,206-215`）；`VIBENCH_WEB_ORIGIN` 只接受 https 或 http://localhost（`config.ts:13-20`）。
   - **转发的头**：只转白名单头和 3 个 cookie，origin 由 Server 配置写入，3xx 和 content-encoding 被拒（`ingress.ts:139-175`）。
5. **A4 token 一次性事务、新链接撤旧、hostId/key 绑定、重加主机与旧 RP/handle、取消不消费、未知结果恢复**：**通过**，另有第 12 条。
   - **token 一次性**：只存哈希；状态按 used→revoked→expired 的顺序判断。注册在同步事务里重查链接和身份、核对 credential 不重复、消费 challenge 后才写入，并发注册一成一败（`passkeys.ts:223-258,332-347`）。
   - **新链接撤旧**：在同一事务里（`:146-161`）。
   - **hostId/key 绑定**：链接存了 hostId 和公钥快照，与当前身份不同就算作废（`:342`）。
   - **重加主机与旧 RP/handle**：
     - 在线 leave/join 撤销通行密钥登录；
     - 旧钥匙因为 scope 不同不可用、留在列表里；
     - 迁移删掉了旧钥匙和登录（`20261102080941_pairing_hosts`，外键 cascade 有效）；
     - user handle 的算法与 spec 逐字一致（`packages/connection/src/passkey.ts`）。
   - **取消不消费**：options 不消费链接。
   - **未知结果恢复**：Web 侧 register 结果未知后不重发、改走已有钥匙登录（C）。
6. **删除 passkey、logout、到期、重设密码同步关闭静默 SSE 和隧道；异步验签竞态不复活；删订阅与重试无撤权窗口**：**通过**，有边界。
   - **删钥匙**：同一事务收集登录、删钥匙，外键级联删掉登录，提交后同步 `closeByLogins`/`closeByPasskey`（`passkeys.ts:279-292`，`runtime.ts`）。
   - **logout**：先让这条通道退出登记、retire 同通道的其他流，再撤销这次登录（`app.ts:224-230`，`http-tunnel.ts:256-259`，`data.ts:163-167`）；之后这条通道还能停留 5 秒，但已无法发任何已登录请求。
   - **到期**：单个计时器，超过 2^31−1 毫秒时分段等待。
   - **改密码**：在同一事务里删全部登录。
   - **验签竞态**：登录验签之后在事务里复查钥匙、计数器、RP 和 hostId（`passkeys.ts:111-124`）；绑定前登录被删，就 `auth.logout` 后 401；登记之后再复查一次 `isActive`。
   - **A4-I 实测**：页面在 107 ms 内断开。
   - **推送**：`fa9f0e2` 时订阅还不关联钥匙，删钥匙不停发（载荷带 Issue 标题），这是 P5 的已知缺口；`091b1b6` 已修，见第 5 节。
   - **边界**：第 12、13 条（绕过钩子的路径），以及第 5 条（Web 的退出）。
7. **cookie 白名单、期限、多个 Set-Cookie；IDB generation 和 revision；跨标签迟到响应；断开离线清理；通知和下载不跳到旧主机**：**通过**，另有第 5、10 条（C）。
   - **cookie 与 Set-Cookie**：只认 3 个 cookie，固定 Path；拒绝 Domain；Max-Age 优先；多个 Set-Cookie 逐条处理，消费后从业务 Response 里删掉；构建产物里没有 `document.cookie`（`cookies.ts:31-65`，`connection.ts:357-376`）。
   - **generation 与 revision**：每次读写在 readwrite 事务里比较，logout 墓碑胜过迟到续期（已有测试）。
   - **跨标签迟到响应**：generation 一变就丢弃回答。
   - **BroadcastChannel**：只传 `{generation, kind}`。
   - **断开**：离线也清理，IDB 失败时停在 `disconnect_failed`，重开时补做。
   - **下载**：SW 领取时核对 generation 和登记者。
   - **通知点击**：不核对主机，A4-W 已列为 P5-W 的差异（观察 C-O7）。
   - **Server 侧 cookie 属性**：会话 cookie 是 HttpOnly、SameSite=Lax、Secure、Max-Age；preauth 是 SameSite=Strict、Path=/api/auth/passkey、5 分钟（`app.ts:570-578,634-648`）。
8. **CSP、第三方脚本与许可、HTML/SVG 外传与 blob 顶层执行、图片解码炸弹、大文件背压、SW 绑定与资源释放**：**部分不通过**。
   - **CSP**：header 与 spec 原文 13 条指令一致（只是顺序不同）。meta 版去掉了 frame-ancestors；没有内联脚本；发布探活逐字核对 header 与 build.json（C、D）。
   - **第三方脚本与许可**：没有第三方脚本；许可缺 Paseo（第 16 条）。
   - **HTML/SVG 查看器**：sandbox="" 加注入的 meta CSP。实测 20 种被动加载和 5 种导航都 0 命中，顶层打开也不执行（`c/tests/html-*.log`）。
   - **SVG 缩略图**：不通过（第 4 条）。
   - **PDF**：第 11 条。
   - **图片炸弹**：PNG、JPEG、WebP 通过；GIF 不通过（第 7 条）。
   - **背压**：
     - 下载方向：主机端 credit 为 0 时不 pull，D1 没有引入新的无界缓冲（A），只是上界是「队列 4 MiB + 每流一个源块」（观察 A-O3）；
     - 上传方向：第 3 条；
     - 中转：数据通路有界（`d/run-zero.sh`：40 万条零长度记录在 1024 条处关闭配对，堆约 68 MiB），控制帧无界（第 1 条）。
   - **SW 下载**：128 位 id，30 秒单次领取，核对 clientId 和 generation；文件名去掉控制字符和路径；SW 不持凭据、不用 Cache API；静态站上 `/__download/*` 返回 404（`deploy-repo.patch:448-451`）。
9. **日志、错误、配对 URL、构建产物不含秘密；故障、seed、软认证器不进生产；部署链的受信边界不扩大**：**基本通过**，另有第 8、9、15 条。
   - **Server**：relay 和 auth 里只有一处日志，只记固定原因码；pair-link 的输出是 `stdio: inherit`，不进日志；生产代码里没有测试钩子，e2e 的钩子只经 `NODE_OPTIONS=--import` 加载。
   - **Web**：hosted 构建不读 .env，没有 sourcemap，grep 不到调试和测试入口；`/probe` 是有意保留的探测页（C）。
   - **中转**：应用日志只有错误码和 8 位短 hostId，进专用 journal（D）；但 Caddy 的 error 日志会进集中日志（第 8 条）。
   - **部署链**：
     - SSH 端到端，`StrictHostKeyChecking=yes`，`ForwardAgent=no`；
     - 旧静态主机 不持有中转密钥；
     - build 号在两端都校验成 40 位 hex；
     - tar 拒绝穿越和链接；
     - 回滚只接受已保留的版本；
     - 与 spec「两台 root 失陷不独立」的表述一致。
   - **缺口**：root 跟随路径（第 9 条）、沙箱（第 15 条）、远端不核对审批过的 tar 哈希（观察 D-O4）、跳板那一跳用 `accept-new`（观察 D-O5）。

### 3.2 next-up 另加的两条

- **PDF 预览 iframe 不带 sandbox**：成立，低危，见第 11 条。
- **Caddy 错误日志带 IP 和 URI 进 Vector**：成立，并且比原描述宽：还带 query、UA 和客户端自带的 XFF。低危，见第 8 条。

### 3.3 pair-server「交给协调者」第 4 条列的点

| 点 | 结论 |
|---|---|
| 迁移删行声明（`db/client.ts` 的 `removesRows`） | 是防丢数据的保护，不是安全控制；只放过声明了的表，外键检查和备份照旧（`client.ts:60-90,159-170`）。观察：声明对整批待执行的迁移生效 |
| owner socket 的新命令 | 通过。schema 是 strict 的，`set_user` 只收 argon2id 哈希；socket 在 0700 目录里、本身 0600；正文 ≤8 KiB；`safeError` 只回白名单里的错误码（`rpc.ts:23-74`，`state.ts:102-110`） |
| `authenticate` 的 scope 判断在续期写入之前 | 通过（`service.ts:122-133`）。删过期登录也在判断之后 |
| 注册事务里的二次身份核对 | 通过（`passkeys.ts:223-236`）。node:sqlite 的同步事务保证串行 |
| 退出时「先退登记再撤销」 | 通过（见 3.1 第 6 条）。停留的 5 秒里，这条通道已无法发任何已登录请求 |
| 离线 CLI 读 Noise 密钥 | 通过。`create: false` 不会生成新身份，私钥读出后立即 `fill(0)`（`host.ts:105-113`；JS 只是尽力清零） |

### 3.4 pair-web「决定」

- **决定 2**（排除列表命中不自动登录）、**决定 3**（配好后整页重新加载，不带 next）、**决定 9**（link 回答的 hostId 和公钥要与链接核对）：在安全上都是更保守的选择，通过。
- **决定 5**：localStorage 也不可用时，重开会读回旧配对。这是残余风险，实现者已经写明。
- **决定 7**（托管退出不显示失败）：就是第 5 条的成因。

### 3.5 A4-I「给安全审阅的观察」

| # | 结论 |
|---|---|
| 1 撤销由主机主动关闭而且快 | 与代码一致（StreamRegistry 加通道登记） |
| 2 通行密钥 cookie 在本机入口有效 | 确认是不对称的，代码里没有说明是有意为之。判低危，见第 12 条，建议做个明确决定 |
| 3 断开不结束主机上的登录 | 成立，低危，见第 10 条 |
| 4 跨主机 `signalUnknownCredential` | `825a09b`、`efb4024` 已修：Server 只在 handle 等于本机的时候回 `passkey_unknown`（`passkeys.ts:301-317`）；Web 用自己钉住的 hostId 复算 handle 后才发信号（`lib/passkey.ts:57-70`），主机伪造不了 SHA-256 原像。残留见观察 C-O1 |
| 5 中转看不到 token 等 | 与 Web 代码一致：握手前只发 `{kind,relayProtocol,hostId}`，之后都是密文 |
| 6 用过、作废的 token 不泄露主机名 | 通过：`linkState` 在返回名字之前就抛错 |
| 7 60 秒匿名上限与 WebAuthn | 通过：challenge 绑 cookie，不绑 WS；无状态签名，进程重启后旧 challenge 全部失效 |
| 8 注册回包丢失 | 通过 |
| 9 本机入口伪造头无效 | 通过（见 3.1 第 4 条） |
| 10 测试钩子 | 通过：生产代码里没有对应的分支 |

## 4. 观察（不算缺陷）

Server 与认证（B）：

- **B-O1**：托管登录是 180 天滑动续期的 bearer token，放在 JS 可读的 IndexedDB 里，经中转在任何地方可用，不绑设备、隧道或 Noise 会话。托管会话还能生成配对链接（`app.ts:221`）、删钥匙，所以脚本注入或设备被拿到之后，攻击者能把会话升级成一把持久的通行密钥（它会出现在账号页的列表里）。这会放大第 4、10 条的后果。建议：
  - 生成配对链接和删钥匙时要求新近的 UV；
  - 或者给托管登录更短的空闲期限；
  - 提供「按登录列出和撤销」。
- **B-O2**：`notHere` 对匿名调用者，只要给出的 handle 等于本机的 handle，就回 userId（`passkeys.ts:301-312`）。这是 Web 判断「是不是本主机的钥匙」必需的；而要算出这个 handle，本来就得先知道 userId，所以几乎不泄露什么。它是观察 C-O1 那条链上的一环。

Web（C）：

- **C-O1**：配对流程里删钥匙用的 `offer.hostId` 没经过 Noise 认证（`flow.ts:208-209`）。要利用，需要恶意中转、受害者打开攻击者构造的链接，并在选择器里选了真实主机的钥匙，前提非常强，影响只是可用性。建议配对流程不发 signalUnknownCredential，登录页已经覆盖了这个场景。
- **C-O2**：断开时 IDB 清不掉，只有发起断开的标签页停下；其他标签页继续用旧配对，直到重新加载。建议失败时也广播一个不带秘密的信号。
- **C-O3**：`forgetHost` 的 `history.replaceState('/')` 不会让 React Router 跟着走（`runtime.ts:233`）。另一个标签页换了主机之后，这个标签页会带着旧路径连到新主机，不泄露数据。
- **C-O4**：中转只要发一条解不开的记录，就能制造 `identity_failed`，而且这个状态粘住、不重试（`channel.ts:129-136`，`connection.ts:193,214`），页面只给「断开并重新配对」，会引导用户放弃配对。建议提供「用原来的公钥再试一次」。
- **C-O5**：预览内存只按单个预览限制，整页没有总量上限。
- **C-O6**：带 `#offer=` 的原始 URL 可能留在浏览器全局历史和同步历史里（推测）。token 15 分钟内有效、只能用一次。
- **C-O7**：通知点击不核对主机或 generation（`sw/handlers.ts:69-80`），留给 P5-W。
- **C-O8**：`dev:hosted` 开发服务器没有 CSP，开发时看不出 CSP 回归。
- **C-O9**：生产包里留着测试 harness 用的 `PairingStore.pair()`，没有生产代码调用。IDB 的校验允许 loopback ws 中转，连接时也不再与构建值比较，不过生产 CSP 的 connect-src 挡住了它。建议托管构建里 `checked()` 要求 relayUrl 等于构建值。

Noise、帧与主机数据通道（A）：

- **A-O1**：帧解码接受 BOM 和重复键；两边都用 JSON.parse，没有利用路径。建议加 `ignoreBOM:true`。
- **A-O2**：生产 prologue 没有已知答案测试，改了它测试照样全过。
- **A-O3**：D1 之后，每条隧道的上界是「队列 4 MiB + 每流一个源块」（最坏 16×4 MiB，需要已登录），spec 里应写明。
- **A-O4**：主机自己不限制匿名通道的时长，全靠中转的 60 秒。
- **A-O5**：任何意外的中转消息都会走 `invalid_message`，这个码在终止码里，会被持久化（`connector.ts:16-22`，`host.ts:212-230`），之后不再自动重连，要人工 `relay on`。中转升级时新增一种消息，就可能让所有主机停住。
- **A-O6**：墓碑过期之后才到的 credit 会关掉整条隧道。
- **A-O7**：Server 进程没有 `unhandledRejection` 兜底；flush 回调里的 `budget.release` 不在 try 里。
- **A-O8**：每条通道每 20 ms 执行一次 maintain。

中转与部署（D）：

- **D-O1**：Caddy reload 会让中转的全部 WS 以 1001 断开（`d/run-caddy-reload.sh`）。中转主机 上的 Caddy 是共用的，任何站点 reload 都会让所有主机和设备掉线。建议在 reverse_proxy 里加 `stream_close_delay`。
- **D-O2**：CSP 与 spec 只差指令顺序。
- **D-O3**：没有 HSTS，但 `.dev` 整个 TLD 在 HSTS 预加载列表里；可以加 COOP。
- **D-O4**：`remote.py` 不核对审批过的 tar SHA-256，完整性只靠 SSH 和 `/tmp` 权限。建议把哈希作为参数传给远端，解包前核对。
- **D-O5**：命令行的 `StrictHostKeyChecking=yes` 不作用于 ProxyJump 那一跳；中转主机 用的是 `~/.ssh/config` 里的 `accept-new`，还有 `ControlPersist yes`。
- **D-O6**：每次匿名失败都写一行日志，攻击者可以冲掉 journal 的 100 MB 配额。
- **D-O7**：关闭路径上的 SQLite 写入没有被捕获，写失败时进程直接崩溃（`relay.ts:226`）。
- **D-O8**：旧静态主机 静态站访问日志里的 IP 和时间会长期进 VictoriaLogs，审批包里已写明，spec 也应写明。
- **D-O9**：attachToken 用 `!==` 比较，但先要知道 128 位的 connectionId 才能碰到，不需要改。

## 5. 追加：P5-S 推送改动（`fa9f0e2..091b1b6`，决定 37）

只看 push-server 总结「交给协调者」第 4 条列的点。读的是 `git show 091b1b6:<路径>`，`push.ts` 的副本存在 `b/push-091b1b6.ts`，行号按它。

| 点 | 结论 |
|---|---|
| `pushOwner` 只看可信上下文 | **通过**。入口只看 WeakMap 上下文（`isTunnel`）；钥匙取自已鉴权登录的 `passkeyId`，hostId 取自主机的 `passkeys.scope()`；请求体 schema 不是 strict 的，多余字段直接丢掉，伪造 scope、hostId、passkeyId、revision 都无效（`app.ts@091b1b6:612-618`，`schemas.ts:224-227`）。本机入口一律记成 local（决定 1），即使用的是通行密钥 cookie，所以这类订阅不随钥匙删除，依赖第 12 条，低 |
| `subscribe` 事务里复查钥匙 | **通过，有观察 P-1**。事务里复查钥匙行还在（`push.ts:222-224`），和 `remove()` 删订阅、删钥匙是同步事务，严格串行，外键 `ON DELETE CASCADE` 兜底（迁移 `20261102145030_push_scopes`）。**P-1**：没有比对钥匙的 hostId、RP 与 `owner.hostId` 是否一致。在线换身份恰好发生在读正文期间时，会写出一条 hostId=新、passkey=旧 的行：`current()` 为 false，永不发送；`hostChanged` 只删 hostId≠当前的行，删不掉它，它会一直作为 `requiresReenable` 留在列表里，直到用户手动删。不影响授权。建议在事务里同时比对钥匙的 hostId 和 rpId |
| `attempt` 的 revision 条件 | **通过**。每次（首发和重试）按 id 重读，revision 相等而且 `current()` 才发；结果只写同一个 id + revision（`sameRevision`），晚到的 410 删不掉换过 keys 的新行；重试用同一个 revision、只重试一次；`cancel` 清掉计时器（`push.ts:296-302,402-475`）。撤权后唯一的窗口，是已经交给发送端的那一次，文档已写明 |
| `hostChanged` 的删除范围 | **通过**。hostId 为空时删全部 hosted 订阅，非空时删 hostId 不等的 hosted 订阅，local 不动（`push.ts:304-313`）。只在在线 leave/join 时由钩子触发，排在 `revokePasskeyLogins` 之后，用的是更新后的 `hostPairing().hostId` |
| 离线换身份只停发（决定 3） | **可接受**。每次发送都过 `current()`（hostId、钥匙、RP 都要是当前的），安全性成立。代价与第 12 条一样：旧 hostId 从备份回来时，旧订阅、旧钥匙、旧登录一起复活。这和 A4 的决定 3 一致，建议写进 server-api 的说明 |

其他：

- 第 3 节第 6 条里「删钥匙不停发推送」的缺口，在 `091b1b6` 已经关闭：删钥匙在同一事务里删掉它开的订阅，并取消重试。
- 载荷只有 `{apiVersion,hostId,notice}`，不带 URL 或 token；topic 是 SHA-256 派生的；失败日志只记 endpoint 的主机名。

## 6. 交给协调者

1. **修复分派建议**：

   | 范围 | 条目 | 说明 |
   |---|---|---|
   | 中转（`apps/relay`） | 第 1 条、第 2 条的中转部分、第 6 条的中转部分 | 改完都要按决定 24/33 的范围升级生产中转，需用户批准。第 1 条影响已部署的 `fee13b6`，建议在任何主机加入生产中转之前修好 |
   | Server | 第 2 条的主机部分、第 3 条、第 6 条的主机部分、第 12、13、14 条，P-1 | — |
   | Web | 第 4、5、7、10、11、16 条，以及观察 C-O1、C-O4、C-O9 | — |
   | 外部 deploy 仓库 | 第 8、9、15 条，观察 D-O1、D-O4、D-O5 | 改动和 VPS 上线都需用户批准（决定 3） |

2. **`kb/known-issues.md`**：这一轮还没有发布给用户使用（第 6 期没做），按 /kb 的标准由你判断。如果要记，第 1 条最该记，因为它已经在生产中转上。
3. **决定待定**：本机入口是否接受通行密钥登录（第 12 条，A4-I 观察 2）；托管登录的寿命，以及敏感操作是否要求新近 UV（B-O1）。这两条需要你或用户拍板。
4. **未验证**：
   - VPS 上实际渲染的 vhost、unit，以及 Vector 的行为（建议批准后只读核对 `systemctl cat vibench-relay`、`journalctl -u caddy`、`systemd-analyze security vibench-relay`）；
   - 第 1、2 条在生产上的门槛（IPv6 计数粒度、带宽、cgroup）；
   - 第 3 条 8 路并发的 OOM；
   - 第 4 条的右键菜单路径，以及 Firefox；
   - 第 11 条 PDF 查看器里的链接和 JS；
   - WebKit/iPhone 上的第 7 条；
   - 浏览器全局历史里的 `#offer=`（C-O6）；
   - 磁盘上的 IDB 残留。
5. 本报告不提交。所有取证脚本和输出都在 `tmp/hosted-pwa-relay/work/hpr-sec-review/{a,b,c,d}/`；子审阅没有权限写 `findings.md`，A、C、D 的完整原文以本报告为准（`c/findings.md` 是一份指针）。
