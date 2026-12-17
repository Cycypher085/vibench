---
created: 2026-12-07
tags:
  - push
  - web
  - server
  - coordinator
  - hosted
---

# 切换正在看的会话不重连；量一量手机上的刷新代价

[总 plan](index.md) 的第 2 期。不依赖别的期。

## PRD

### 背景

页面靠一条推送连接知道数据变了。会话时间线的更新只推给「订阅了这条会话」的连接，而订阅是连接建立时定下的：换一条会话看，页面就要断开连接再连上。连上之后页面不知道断开期间漏了什么，于是把可见的内容全部重读一遍。

Issue 页面上这不常发生。Coordinator 的工作页上，在几个 Worker 之间来回点是最频繁的操作，每点一次都是一次重连加一轮重读。

另一件事：Coordinator 的页面靠粗刷新，Worker 工作时桌面上大约每 3.7 秒重读一次全貌（第 9 期验收时 107 秒里 29 次）。经托管 Web 在手机上这样做要多久、花多少流量，没有量过，所以「要不要做精确推送」一直定不下来。

### 目标

- 换一条会话看，推送连接不断，页面不重读别的内容。
- 拿到手机上的实测数字，按事先写好的阈值定精确推送做不做。

### 功能与交互

**1. 切换会话不重连**

- 在 Coordinator 工作页切换 Worker，在 Issue 页切换会话：已经显示的内容原样不动；新选中的会话的时间线按现在的方式读出来；连接状态的提示不出现。
- 同时看着的几条会话（比如 Issue 页上会话卡片和待处理的卡片各看一条）照常都收得到更新。
- 关掉右栏、离开页面：不再接收那条会话的更新，同样不重连。
- 订阅没改成功时（连接恰好断了、Server 重启了），页面按现在的办法重连并补读，用户看到的和今天一样。
- 版本不一致、登录失效、断线重连这些情况的表现不变。

**2. 手机上的实测**

用一个开关打开页面里的记录功能，在 iPhone 上经托管 Web（蜂窝网络）打开一个有 5 个以上 Worker 正在工作的 Coordinator，看两分钟，把记录导出来。要拿到的数：

- 工作页每分钟发了多少次请求、各读什么。
- 全貌、Thread 一页、Worker 时间线一页各有多大。
- 每种请求从发出到读完的耗时。
- 从页面收到「变了」到页面更新完的耗时。
- 每分钟的下行流量。

同样的记录在桌面本机上做一次，当对照。

**3. 精确推送做不做**

按手机上的数字判断。下面是提议的阈值，数字出来后由用户确认：

- 从收到「变了」到页面更新完，中位数超过 1 秒，或 90% 的情况超过 3 秒：做。
- Worker 工作期间每分钟下行超过 1 MiB：做。口径按正文字节（流量记录器量的数，不含 SSE 包装、Noise 和 WebSocket 的开销），不另估开销（用户 2026-12-07 定）。
- 两条都没超过：不做，把数字记在这份 spec 里；以后 Coordinator 的规模明显变大时再量一次。

要做的话，另写一份 spec，方案沿用 Coordinator 的[推送设计](../coordinator/http-and-push.md)里已经写好的那一套。

### 不做的事

- 这一期不实现精确推送，只定做不做。
- 不改时间线怎么分页、怎么补读。
- 不改推送里有哪些事件、各带什么内容。

### 验收标准

1. Coordinator 工作页上连续切换 5 次 Worker：推送连接始终是同一条，除新选中的 Worker 的时间线外没有别的重读。
2. Issue 页上切换会话，同上。
3. 切换之后，新选中的会话里新出现的条目会实时显示；切走的那条不再推送。
4. 切换的那一刻让订阅请求失败：页面自己重连并补齐，不丢条目。
5. 切换过几次之后让网络断一下再恢复：当前选中的会话仍然实时更新，断开期间的条目补齐。
6. 经托管 Web 在手机上重复第 1、3、5 条，结果相同。
7. 这份 spec 的「量出来的数」一节填上了手机和桌面两组数字，并写明精确推送做还是不做。

## Tech Design

### 现状

**Server**

- `/api/stream` 在 `apps/server/src/http/app.ts` 第 997–1017 行。订阅是请求闭包里的一个集合：`const subscribed = new Set(c.req.queries('sessionId') ?? [])`（第 998 行），别处拿不到。过滤只有一条：`session.item.*` 只发给订阅了该会话的连接（第 1000 行）。
- 连接的流由 `createEventStream`（`apps/server/src/relay/streams.ts` 第 102 行）生成，先发 `ready`（只带 `versions`）。`StreamRegistry` 里一条连接只记身份和关闭函数（`interface Entry { identity; expiresAt; close }`），连接没有自己的 ID。
- 有一个可以照着做的先例：herdr 的终端流在 `ready` 里带 `viewerId`（`app.ts` 第 481 行），之后用 `POST /api/herdr/terminal/:viewerId/...` 对这条连接操作（第 498–513 行）。
- 每条连接的待发上限是 1 MiB（`streams.ts` 的 `BUDGET`）。经隧道时，`/api/stream` 是一条不结束的 response（`apps/server/src/relay/http-tunnel.ts` 第 172 行按路由字面认出它），一条隧道最多 2 条（`TUNNEL_LIMITS.sse`）。

**Web**

- 通道是 `PushStream`（`apps/web/src/lib/stream.ts` 第 54 行）。`subscribe(sessionId)`（第 129 行）按引用计数；增减都调 `queueReconnect`（第 155 行，用微任务把同一轮的变化合成一次）；`wanted()`（第 296 行）和当前连接的集合不同就 `connect()` 重连。
- 收到 `ready`（`receive`，第 220–227 行）后调 `onReady`，接到 `sync.afterReady`（`apps/web/src/lib/sync.ts` 第 931 行）：代次加一、调 `coordinators.ready()`（`coordinator-sync.ts` 第 194 行，清掉进行中的补读并全部重来）、让所有不靠推送维护的查询失效重读、给有缓存的时间线 `startCatchUp`。这就是「切一次 Worker，整页重读」的来源。
- **断线后是浏览器自己重连的**，连的还是建立时的那个地址。`open()`（第 186–203 行）把当时的会话集合拼进地址，并把同一份集合留在 `onmessage` 的闭包里交给 `receive`；`lost()`（第 230 行）的注释写着「The browser reconnects by itself」。所以重连之后 Server 拿到的订阅、页面记下的「已就绪」集合，都是建立连接那一刻的。现在没问题，因为订阅一变就整条重建；有了不重连的换订阅之后，这里会把订阅悄悄退回旧的。
- 订阅的唯一入口是 `useTimeline`（`apps/web/src/app/queries.ts` 第 444–470 行）。它用 `stream.isReady(sessionId)` 等「这条会话已在连接的订阅里」再做首读，等不到时 `STREAM_WAIT_MS`（2500 ms）之后照样读。Coordinator 工作页经 `useWorkerSession`（`pages/CoordinatorPage.tsx` 第 266–281 行）调它。Coordinator 自己的查询另有一处同样的等待（`apps/web/src/app/coordinator-queries.ts` 的 `useStreamWaited`），等的是连接开着，不看具体会话。
- 经隧道时新路由不用另外放行：`tunnelRoute`（`apps/server/src/relay/ingress.ts` 第 99 行）按 `/api/` 放行；认 SSE 的两处（`http-tunnel.ts` 第 172 行和 Web 的 `TunnelHttp`）都是和 `/api/stream` 严格相等才算，新路由不会占 SSE 的名额。

**量测**

- 仓库里没有统计请求次数、大小和耗时的现成工具。第 9 期那组「107 秒 29 次」是用 `agent-browser network requests` 数的，不分标签页，缓冲会满，不能用在手机上。
- 开发模式下有 `window.vibench`（`apps/web/src/app/runtime.ts` 第 264 行），只能看状态。

### 方案

给每条推送连接一个 ID，随 `ready` 告诉页面；页面要换订阅时，用一个普通的请求把「现在要看的全部会话」交给 Server，Server 换掉这条连接的订阅集合。连接建立时仍然可以在地址里带订阅，所以重连的路不变，改不成功就退回重连。

| # | 决定 | 理由 | 否决的备选 |
|---|---|---|---|
| S1 | `ready` 带 `streamId`，用 `PUT /api/stream/:streamId/sessions` 换订阅，正文是全部要看的会话 | 交整份集合是幂等的，不用管增减的先后；herdr 终端流是同样的做法 | 改用 WebSocket 双向通道：隧道、限额、托管 Web 的客户端都要重做。分别发「加」和「减」：两条请求的先后会乱 |
| S2 | 换订阅成功后，页面只给新加的会话补读，不走 `afterReady` | 连接没断，别的数据没有漏 | 成功后照样触发 `afterReady`：那就白做了 |
| S3 | 换订阅失败（连接不在了、不是这个登录的、网络错误）一律退回现在的重连 | 重连的路已经验证过，补读规则不变 | 失败后重试：要多一套状态 |
| S4 | 页面同一时间只发一条换订阅的请求，期间又变了就在它回来之后再发一次最新的 | 保证 Server 最后拿到的是最新的集合 | 每次变化都发：两条在途的请求可能后发先至 |
| S5 | 一条连接最多订阅 32 条会话，超过返回 400 | 现在没有上限；给一个远大于实际用量的界 | 不设上限 |
| S6 | 量测做成运行时的开关：地址里带一个参数打开，记在 `localStorage` 里，生产构建里也在，默认关 | 手机上跑的是托管 Web 的生产构建，接不了调试工具 | 只在开发模式下可用。照 `apps/web/src/lib/feature-flags.ts` 做：那是构建时写死的常量，线上打不开 |
| S7 | 页面分开记两个集合：这条连接的地址里带的（`opened`），和 Server 现在记着的（`connected`）。每次收到 `ready`（含浏览器自己重连之后的）都把 `connected` 设回 `opened`、换上新的 `streamId`，然后和 `wanted()` 比，不同就走换订阅。`lost()` 里清掉 `streamId` | 浏览器重连用的是旧地址，Server 的订阅会退回建立时的集合；不处理的话，换过订阅之后一次网络闪断就再也收不到新选中的会话 | 一断线就关掉浏览器的自动重连、自己用最新的集合重建：也行，但多一条重建的路；这里选只留一条同步订阅的路 |
| S8 | 换订阅成功后，对新加的会话不管时间线读没读完都记一次「还要补读」 | 首读最多等 2.5 秒就开始；换订阅比这慢时，首读发出之后、订阅生效之前的事件既不在读回的那一页里，也没被推下来。只给「已有缓存」的补读会漏掉正在读的 | 把 2.5 秒调大：只是让它更少发生 |

接口改了，`API_VERSION` 加一（合入时的下一个号）。隧道的帧和限额不变，`TUNNEL_VERSION` 不动。

### 数据变动

没有表的改动。接口的变化：

- `ready` 事件多一个字段 `streamId: string`。
- 新路由 `PUT /api/stream/:streamId/sessions`，正文 `{ sessionIds: string[] }`，成功返回 200 `{ sessionIds: string[] }`（Server 现在记着的集合）。
  - 404 `stream_not_found`：这条连接不在了，或者不属于发请求的这个登录。
  - 400：超过 32 条，或正文不合格式。
- 类型写在 `packages/http/src/stream.ts`；`apps/server/src/http/api-contract.ts` 的 `API_ROUTES` 加这一行，按 `packages/connection/AGENTS.md` 的规则追加指纹。

### 逻辑变动

**Server**

- `apps/server/src/relay/streams.ts`：`StreamRegistry` 的每条记录加 `id` 和一个换订阅的函数；提供「按 ID 和身份找到一条连接并换掉它的订阅」的入口。连接关闭时记录照现在的方式删掉。
- `apps/server/src/http/app.ts`：`/api/stream` 的处理里，订阅集合从闭包里的常量改成可以被上面那个入口替换的变量；`ready` 带上 `streamId`。新路由字面写在这个文件里（接口指纹只认这种写法），校验身份和上限后调入口。
- 换订阅只影响之后的事件。换之前已经排进这条连接待发队列的事件照发，页面按会话 ID 丢掉不要的。

**Web**

- `apps/web/src/lib/stream.ts` 的 `PushStream`：
  - 按 S7 分开记 `opened` 和 `connected`，记下 `ready` 里的 `streamId`。`receive` 收到 `ready` 时不再用闭包里的集合直接当结果：先 `setReady(opened)`、`connected = opened`，调 `onReady`，再比 `wanted()`，不同就发换订阅的请求。`lost()` 里清掉 `streamId`。
  - `queueReconnect` 之后的判断改成：连接开着、有 `streamId`、只是订阅集合不同时，发换订阅的请求（按 S4 串行）；成功就更新 `connected`、`setReady` 成新的集合并 `notify()`，再用新加的会话 ID 调一个新的回调 `onSubscribed`；失败就 `connect()`。连接没开着时照旧。
- `apps/web/src/lib/sync.ts`：加 `afterSubscribed(sessionIds)`，给这几条会话的时间线补读，不动代次，不调 `coordinators.ready()`。按 S8，已经读完的走 `startCatchUp`，正在读的记进 `catchUpAgain`（第 77 行，现有的「读完之后再补一轮」的标记）。`apps/web/src/app/runtime.ts` 把它接到 `onSubscribed`。
- 时间线的首读不用另改：`useTimeline` 等的是 `stream.isReady(sessionId)`，换订阅成功后 `setReady` 加 `notify()` 就会放行。`coordinator-queries.ts` 的 `useStreamWaited` 等的是连接开着，不受影响。
- Storybook 的 FakeServer 照 `packages/http` 的类型补上新路由和 `streamId`。
- 托管 Web 不用另改：换订阅的请求经 `TunnelHttp`（`apps/web/src/lib/tunnel/http.ts`）走隧道，和别的请求一样。

**量测**

- 在 Web 发请求的那一层（`apps/web/src/lib/api/` 和隧道版的 `TunnelHttp`）加一个记录器：每个请求记路由的样式（ID 换成占位）、响应字节数、耗时。字节数按实际读到的算，不看 `Content-Length`（压缩或分块时没有）。在 `PushStream` 里记每条 `coordinator.updated` 的到达时刻，在 Coordinator 的补读完成处记完成时刻，两者相减。
- 推送连接本身收到的字节数也记，按事件的种类分开。这样粗刷新的流量和推送的流量可以放在一起比，桌面和手机也可以比。
- 开关按 S6：地址里带参数打开一次之后记在 `localStorage`，再带一次关掉。打开后在页面上给一个「导出记录」的入口，把汇总（各路由的次数、字节数、耗时的中位数和 P90，推送各种事件的条数和字节数，每分钟流量）复制成一段 JSON。关着时不记、不占内存。
- 记录器不上报任何地方，数据只在这个页面里。

### 实施步骤

- [x] Server 的测试（`apps/server/test/stream.test.ts`，用 `test/support/stream.ts` 的 `openStream`）：`ready` 带 `streamId`；换订阅后新会话的 item 事件收得到、旧的收不到，连接没有重开；别的登录拿这个 `streamId` 得 404；连接关了得 404；超过上限得 400。先看它们失败。
- [x] Server 实现，上面的测试通过。
- [x] `packages/http` 的类型、`api-contract.ts`、`API_VERSION`、指纹（按路径单独提交）。
- [x] Web 的测试（`apps/web/test/stream.test.ts`、`sync.test.ts`）：连接开着时改订阅发的是换订阅的请求，不重连，`onReady` 不触发；同一轮多次变化只发一次；在途时又变了，回来后补发最新的；失败后重连；`afterSubscribed` 只补读新加的会话，代次不变。另外两条对着 S7、S8：换过订阅之后让连接断开、由替身的 EventSource 用旧地址重连，页面在新的 `ready` 之后自己把订阅同步成最新的；换订阅的答复晚于 2.5 秒、首读已经发出时，订阅生效后还会补读一轮。先看它们失败。
- [x] Web 实现，FakeServer 跟上。
- [x] 托管的浏览器检查（`apps/e2e/test/hosted.test.ts`）加一条：经隧道订阅一条会话、换成另一条，新会话的条目实时出现，隧道里 `/api/stream` 始终只有一条。
- [x] 量测的记录器和导出入口，带单元测试（汇总的算法）。
- [ ] 桌面和手机各量一次，把数字和结论写进下面「量出来的数」。（2026-12-07 桌面已量；手机未量：live 还是 2026-11-24 的构建，没有 Coordinator）
- [x] 更新 `kb/docs/server-api.md`「推送」和 `kb/docs/web/data.md`「时间线」「Coordinator 页面」。

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 1、2、3 | Server 和 Web 的单元测试；再用 `pnpm stack` 起环境，在浏览器里切换 Worker 和 Issue 的会话，看网络面板里 `/api/stream` 只有一条、没有成片的重读 |
| 4 | Web 的单元测试（让换订阅的请求失败）；`pnpm stack` 里切换的同时重启 Server，页面自己恢复 |
| 5 | Web 的单元测试（S7 那一条）；`pnpm stack` 里切换几次后在浏览器里断网再恢复 |
| 6 | 托管的浏览器检查；手机上人工看一次 |
| 7 | 读这份 spec 的「量出来的数」 |

这一期改了推送和页面取数据的路径，收尾跑 `pnpm test --changed`、`pnpm test:stories`，以及 `pnpm test:hosted --changed`（改到了经隧道的推送）。真实走查按 `kb/docs/verification-steps.md` 里和时间线、推送有关的步骤，用 `pnpm stack`。

### 风险与待定

- **浏览器自动重连那条路（S7）在托管 Web 里是替身实现的**（`apps/web/src/lib/tunnel/sse.ts` 的 `createTunnelEventSource`），它断线后怎么重连、用不用旧地址，实现时要对着它再核一遍，托管的浏览器检查里也要有一条断线后的。
- **换订阅前已排队的事件**：页面会收到已退订会话的几条 item 事件。现在的缓存按会话 ID 隔开，预计无害，测试里要有一条覆盖。
- **手机实测需要一个真的在工作的 Coordinator**，会花额度；Router 和 Worker 用 Sonnet。
- **阈值是提议值**，数字出来后由用户确认。

### 量出来的数

#### 桌面（2026-12-07，代码 `c3681fac`）

**量法**：`pnpm stack` 的本机页面（Vite 开发构建，无头 Chrome 1440×900，回环网络）。一个 Coordinator 开 6 个 Worker（Router 和 Worker 都是 Sonnet 5.5），每个 Worker 约每 17 秒跑一次 Bash（`sleep 15; seq 1 20`）并说一句话。开着记录开关打开工作页，约 4 秒后点开一个 Worker，之后不操作，记录走到 2:00 时导出（实长 120.6 秒，含打开页面的那几次读）。

| 要拿的数 | 值 |
|---|---|
| 每分钟请求数、各读什么 | 92 次/分。全貌 `GET /api/coordinators/:crd` 83 次/分（两分钟 167 次）；选中 Worker 时间线的定时补读 2 次/分（30 秒一次）；其余 13 次是打开页面和点开 Worker 时的一次性读取和一次换订阅 |
| 全貌 | 8,750 字节（中位数 = P90 = 最大） |
| Thread 一页 | 13,666 字节（这个 Coordinator 的 Thread 很短） |
| Worker 时间线一页 | 点开时 4,160 字节（开工约 1.5 分钟，条目还少）。另一次记录里满 50 条的一页是 13,205 字节 |
| 耗时（发出到读完，中位数 / P90 / 最大，毫秒） | 全貌 7 / 9 / 26；时间线定时补读 11 / 14 / 14；Thread 一页 20（1 次）；Worker 时间线一页 9（1 次） |
| 收到「变了」到读完 | 中位数 7 ms，P90 10 ms，最大 26 ms（162 次，作废 0） |
| 每分钟下行 | 797,027 字节（0.76 MiB）；不含打开页面的第 2 分钟 698,244 字节（0.67 MiB）。全貌占 91%，推送占 5%（`coordinator.updated` 162 条） |

口径：字节是浏览器读到的正文和推送的数据，不含 SSE 包装、Noise 和 WebSocket 的开销。「读完」是那一轮补读读完的时刻，不含渲染。

**这组数的局限**：这个 Coordinator 没有 Task、Decision、Flag，全貌接近最小。推测（未实测）：按每分钟 83 次全貌算，全貌超过约 12 KB 时每分钟下行就会过 1 MiB 的提议阈值。

**和手机组要可比**：

- 手机和桌面看**同一个** Coordinator 的**同一个** Worker，**同时**记录，两边同一版代码。桌面用同一台主机的本机页面。
- 步骤相同：开着记录开关刷新工作页，点开那个 Worker，不再操作，2:00 时导出。
- 每分钟下行看 `downlink.byMinute` 的第 2 格（不含打开页面）；同时记 `push.events` 里 `coordinator.updated` 的条数，用来确认两边面对的活动量相同。推测：手机延迟高时多条推送会并进同一次读取，全貌次数可能比桌面少。
- Coordinator 页要求窗口至少 768 像素宽（`DesktopOnly.tsx`），iPhone 竖屏打不开，要横屏。

#### 手机

2026-12-17 经中转测量，127 个 Worker、82 个 Task、151 个提问。每次读取概况约 656 KB，下载中位数 5.3 秒，收到推送到补读结束中位数 7.2 秒，最长 12.5 秒。忙时约 43 次变化/分。见[概况瘦身方案](../2026-12-17-coordinator-overview-slim.md)。

同日用 API 133 代码只读 live 库中同一条 Coordinator，已增至 133 个 Worker（活跃 8 个）、89 个 Task、155 个提问。按 JSON 正文字节测量，gzip 等级 6。首次 437,560 字节，压缩后 100,795 字节。模拟推送使汇总摘要失效，并在内存里更新一个活跃 Worker 的步骤，回答只含汇总和活跃观测，7,795 字节，压缩后 2,885 字节。只量了响应体，未计入隧道封装。

#### 结论

原有补读延迟超过门槛。先按用户认可的方案分份补读、合并推送引起的读取，并在隧道内压缩。这样仍可用同一条读取路径处理断线。Server 和托管 Web 同批发布后，经中转记录 10 分钟，再根据延迟和每分钟下行决定是否逐条推送。
