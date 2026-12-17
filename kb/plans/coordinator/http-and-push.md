---
created: 2026-11-30
tags:
  - coordinator
  - http
  - push
---

# 界面要的其余接口：推送、通知、首页的汇总

原 11a 的桌面读接口、粗刷新与补读由[第 9 期](first-ui.md)交付。水位、多页验证、预算限制与保留已加载历史按该 spec，验收覆盖三种漏推送的情况。精确推送按需，已读和通知的批次见[总计划](index.md)。产品需求见 `kb/docs/coordinator/prd.md` 5.4、5.5 和 5.8，页面见 `kb/docs/coordinator/ui/`。

第五轮 Astra 的 review（2026-12-01）之后改过：读和推送带可比的版本、entry 带着归属、Worker 的 item 走现有的会话读接口、通知按订阅记投递并且不再承诺恰好一次。Neon review 了重写后的这一版，按它的意见又改了一遍：分两步合入、`stableSeq` 的算法、Worker 拆成两部分、读的代次、通知的 `check` 和记账。结论在 `kb/docs/coordinator/tech-design-1.md` 第 11 节。

## PRD

### 背景

第 7、9、10 期各自带了试验台要用的接口：新建、说话、回答、打断、读 Thread 和 component。界面还要三样试验台用不着的：数据变了马上知道、人不在时收到通知、一眼看到所有 Coordinator 里等自己处理的事。

### 目标

界面上画的每一样东西都有出处：要么在某个读接口里，要么在某个推送的事件里，第 12 期只写界面。第 7 期那几个给试验台的接口，这一期按界面的需要重新定形状。

### 功能与交互

1. **推送**：一个打开着的 Coordinator 页面，下面这些变了马上收到：Thread 上新的 entry 和已有 entry 的去向（排着、Router 在看、留着、没送出）、五个 component 的任何一条、Worker 的列表和每个 Worker 的 state、Router 的状态（在处理、排着几条、在等什么、停下了）、打开着的那个 Worker 的会话里新的内容。
2. **页面手上的数据最后和 Server 的一样**：读接口的结果和推送谁先到都行，旧的不会盖掉新的；断线重连、换了订阅之后，断开期间的 entry 不漏，断开期间变了去向的 entry 也改过来。
3. **通知**（Web Push）只有四种：
   - 新的 Question，指向那张答题卡。等久了再发的那一次也是它，写明等了多久。
   - Router 回了用户对它说的话，指向 Thread 上那条回复。Worker 触发的回合不通知；用户 `@名字` 直通给 Worker 的话不算对 Router 说的。例外：回复之后事情都停下来了（D245，`prd.md` 5.8），这条回复也通知。同一种通知还有一处（D249）：Worker 回了用户在它会话里说的话，指向那个 Worker 的会话里那条回复；这种回合不叫醒 Router，没有它用户不知道 Worker 回了。
   - 一条 Flag 开始挡路（建成 `blocking`，或者改成 `blocking`），指向那条 Flag。
   - Router 停下了、程序不再自己试，指向那条错误。

   通知里写明是哪个 Coordinator、什么事。一件事只记一次，在它还成立的时候尽力送到每个订阅了通知的浏览器；可能重复送到，每条带着稳定的 ID，同一件事在手机上后来的替换掉先到的。页面开没开着都发。
4. **首页的汇总**：所有 Coordinator 的列表，每个带 `title`、属于哪个项目、`open` 还是 `ended`、几个 Worker 在工作、最近一次活动的时间，和它身上等用户处理的事：`open` 的 Question、挡路的 Flag、要人来管的 Router，每条写明什么事、有什么影响、等了多久。只有 `open` 的 Coordinator 有等用户处理的事。任何一个 Coordinator 的这些变了，首页马上知道。
5. **上次看到哪**：用户在每个 Coordinator 的 Thread 上看到了哪一条，存在 Server 上，换一个浏览器也在。只往后挪。
6. **Thread 的分页**：从上次看到的地方开始取，能往前、往后翻，能直接跳到某一条。任何一页都画得成块：页上每条 entry 写着它属于哪一块，块的头尾不在这一页时也知道这一块处理完了没有、回复在哪。
7. **历史上的定位**：从一条 Task、Flag、Decision、Question 跳到 Thread 上建它的那一处；从 Thread 上 Worker 的一条回复跳到它那条会话的那个回合，反过来也行；看 Worker 以前的会话。
8. **输入的状态**：用户发出的一句话是还排着、Router 正在看、处理完了、因为附件留着，还是附件送不过去所以没有送出。
9. **Worker 的会话**：分页读它的内容，读一条工具调用的全文，用的是现有会话的那两个读接口。

### 不做的事

- 现有的首页、项目页、Workbench 里不出现 Coordinator 的数据。
- 离开期间的自动摘要。
- 通知在手机上显示成什么文字、点开跳到哪个页面：页面在第 12 期才有，这一半和页面一起做。这一期到「通知发出去了，内容里有界面定位要的全部 ID，同一件事的两条在手机上互相替换」为止；两期之间收到的通知显示的是现有的通用文字。
- 「页面开着就不发通知」：没有可靠的办法知道用户是不是正看着（后台开着的页面、锁着屏的手机、试验台都连着推送）。要做也是第 12 期让在前台的页面自己报上来（D239）。
- 推送的事件不存历史、不按序号补发：重连之后重新读。
- 命令行客户端的凭据不能用这些接口。
- 第二台设备上的任何验证（D234）。
- 附件的预览和下载：Thread 上的附件只画图标和文件名（`ui/02-work.md`），这一版不给读附件字节的路由。要做时加一条 `GET /api/coordinators/:id/files/:fileId`。

### 验收标准

1. 推送的过滤，接口的测试，真的开几条 HTTP 的推送连接：
   - 四条连接：只订阅 Coordinator A、只订阅 A 的一个 Worker 的会话、两样都订阅、都不订阅。说一句话、Router 处理、开一个 Worker、Worker 回合结束、建一条 Task、提一个 Question、回答它。订阅了 A 的收到每一步对应的部分和 Thread 的事件；只订阅会话的只收到那条会话的 item，收不到 A 的部分；都不订阅的只收到 A 的汇总。同一个 Coordinator 的另一个 Worker 的 item 谁都没收到。
   - 每一步之后，订阅了 A 的那条连接按「页面怎么用这些」的规则攒出来的数据，和这时直接读库拼出来的期望值一样（期望值是测试自己写的，不经过读接口的那套映射）。
   - 事务回滚的写入、savepoint 里回滚的写入，都没有推出不存在的东西。
   - 一个 Worker 连着做二十次工具调用：`workerStates` 的事件被合并成几条，最后一条的内容是做完之后的值；`workers`（带着会话清单的那一半）一条都没有发。
   - 只是时间过去了：一个 Worker 的缓存到期、过了停滞的线，订阅着的连接在下一次 `tick` 之后收到新的 `workerStates`。
2. 先后和断线：
   - 读接口扣着不返回，这时回答了一个 Question、推送先到，然后放行那个旧的读结果：页面手上这个 Question 还是 `answered`。
   - 手上到第 100 条，断开期间写了 101 到 109，重连后先收到第 110 条：最后手上是 1 到 110，一条不缺。
   - 断开期间一个早先的 batch 处理完了、之后又过了十个 batch：重连之后手上那一页上它的 entry 和这一块都是处理完的样子。
   - 换订阅（A 换成 B 再换回 A；同一个 Coordinator 里换三次 Worker）：每次重连每个订阅的对象最多读一次全貌、一页 Thread、一页 item。
   - Server 重启之前发出的一个读，结果在重启后的 `ready` 之后才回来：被丢掉，手上的值没有被它盖掉，之后的推送照常生效。
   - 一次送出去 200 条排着的话，Thread 的事件超了大小的上界：页面收到 `stale` 之后重读，这 200 条都变成「Router 正在看」。
   - 空的 Thread 打开着，来了第一条 entry：接上了。
   - `in-project` 的 Router 自己开过一个回合（`stray`）、里面调了内置工具：之后 `stableSeq` 照常往前走。
3. Thread 的一页：
   - 一页全是 Router 的工具调用（它的输入和回复都在别的页）：页上带着这一块的摘要，看得出是哪一块、处理完了没有、回复在第几条。
   - `around`：`limit` 是 1 时只有那一条；靠近两头时另一边补满；那一条不存在是 404。空的 Thread 返回空页。
   - 一条因为附件没有送出的话，过了很久从旧的一页读到它：还是「没有送出」和原因。
4. 四种通知各触发一次，内容里有通知的 ID、Coordinator 的 ID 和名字、事由和定位用的 ID。不该发的都没发：Worker 触发的回合、batch 里只有用户 `@名字` 直通的话和 Worker 的回复，而回复之后事情没有停下来（还有 Worker 在工作、还有没做完的 Task、还有 `open` 的 Question、Router 留着没到点的提醒，各一种）；不采信的、失败的回合；一条已经挡路的 Flag 又被改了一次；用户点 end；Router 还会自己重试的时候；知道几点继续的等额度（要人来管的那几种发 `router_stopped`）；设备够不着。
   - 一条 Flag 挡路、不挡了、又挡路：两条通知。
   - （2026-12-14 加，同日更正）Router 在同一次尝试里提了 Question 又回复：只有 `question` 一条，没有 `reply`。一次尝试提了问题、回合出错，重试那次只回复：`question`、`reply` 各一条；重试那次也提了问题：仍然没有 `reply`。回答之后下一个 batch 的回复照发 `reply`。被拒绝的 `ask_user` 不算提了。
   - 在一个 Worker 的会话里对它说一句，它正常回复了：一条 `reply`，`why` 是 `worker`，带着它的名字；Router 没有被叫醒，没有第二条。这个回合被打断了：不发。
   - 事情都停下来了（D245）：最后一个 Worker 交了、Task 都 `done`，Router 的那条回复发了一条 `reply`，`why` 是 `settled`。没有 Task 的 Coordinator 里唯一的 Worker 交了：也发。之后空闲的提醒叫醒 Router、它归档了 Worker 再回复：不发。用户的话和 Worker 的回复在同一个 batch、回复之后也停下来了：一条，`why` 是 `answer`。
   - Question 等久了的那一次：内容里有等了多久和第几次，和第一次用同一个 `topic`、同一个显示用的 `tag`。
   - 内容超长：按最长的那种信封算，截短到装得下，ID 都在；文字是空的也装得下；截断不落在一个多字节字符中间。
5. 通知的投递，用真的 `PushService` 和一个受控的发送函数：
   - 两个订阅，一个成功一个暂时失败：之后只对失败的那个再发，成功的那个没有收到第二条。
   - 写下之后、发出之前 Server 重启：重启后发出去了。发送函数已经收下、结果还没记上时重启：重启后又发了一次，两条的通知 ID 和 `tag` 一样。
   - Question 已经回答了、Flag 已经不挡了、Router 已经又在工作了、Coordinator 已经 end 了：还没送到的不再发。
   - 订阅被撤了、推送服务说它不存在了：不再对它发，这条通知照样了结。一个订阅都没有：了结，不留着。
   - 停机超过一小时再起来，Router 还停着：通知照样发出去；超过 24 小时的不发。
   - 提交之后的那一次和同一刻的 `tick` 都看到了这条通知：只发了一次。
   - 一次发送拖到认领过期之后才返回暂时失败，这期间另一次已经发成了：这一行还是 `sent`，没有被改回去再发。
6. 首页的汇总：
   - 里面有全部 Coordinator 和三类等用户处理的事，每条带影响和从什么时候（`prd.md` 第 10 节 25 的数据部分）；期望值是测试自己写的。
   - 新建了还没说过话的 Coordinator 在列表里，标着还没开始。
   - 一个 Worker 从在工作变成空闲，没有任何新的 entry：所有连接都收到这个 Coordinator 新的汇总，工作数少了一。只是「正在做的那一步」变了：没订阅的连接什么都没收到。
   - 回答一个 Question 之后汇总里没有它了；end 之后等用户处理的事是空的，reopen 之后还成立的又回来了。
7. 上次看到哪：没写过时是空；写一次、换一个登录（同一个用户）再读是同一个值；写一个更小的值不生效；两个请求同时写一大一小，最后是大的；写一个比 Thread 最后一条还大的数、写一个不是整数的：拒绝；`ended` 的 Coordinator 也能写，写了不产生任何事件。
8. Worker 的会话：两条会话里各有一条 ID 相同的 item 时，各读各的；换了会话之后读上一条会话的 item 和工具调用的全文，读到的是上一条的；只带命令行客户端的凭据、只带会话的凭据读，都被拒绝。
9. 经中转和隧道：用 `apps/e2e` 里现有的隧道客户端（`test/tunnel.test.ts`）真的经一次中转，同时订阅一个 Coordinator 和一个 Worker 的会话，读、收推送、换订阅、断开重连，都和直连一样。浏览器里的那一遍归第 12 期：这一期 Web 的 `PushStream` 还不会订阅 Coordinator，托管的浏览器检查里没有入口。
10. `API_VERSION` 在 11a、11b 收尾时各加过一次，接口的指纹各记录过一次；试验台按新的形状改过，第 7、9、10 期用试验台的那些步骤照样走得通（Worker 用 claude 和 codex 各一遍）。
    - **11b 收尾时没走完（2026-12-14，ki-p7-fix 补记，未勾选）**：`API_VERSION` 110 → 111、指纹已记。11b 的走查只走了「Coordinator 的时钟」的 X3 和下面「11b 的走查」那三处（Router 用 Sonnet）；第 7 期的「真实的一圈」、第 9 期的附件、回答、end 和 reopen、第 10 期的换会话和重试没有按本条重走，Worker 用 claude 和 codex 各一遍都没走，也没有开着 `stream` 走。手机真机上的显示和点开由用户在 iPhone 上做。

## Tech Design

### 现状

- **推送只有一条通道** `GET /api/stream`（`apps/server/src/http/app.ts`、`apps/server/src/relay/streams.ts`）。事件没有序号，不存历史，断线不补发（`apps/server/src/bus.ts`，同步地发给每个监听者）。领域代码在事务里攒 `WebEvent[]`，提交之后 `bus.publish`。连上时先发一条 `ready`，现在只带版本。
- **过滤只有一条规则**：`session.item.*` 只发给连接时 URL 里带了那个 `sessionId` 的连接；别的事件所有连接都收到。换订阅就要重连。
- **Web 这边**（`apps/web/src/lib/stream.ts`、`sync.ts`）：`PushStream` 按引用计数攒会话的订阅，变了就按新的 URL 重连，同一轮里的几次变化合成一次。每次 `ready` 之后 `afterReady` 把会话时间线之外的查询都作废重读；已订阅的时间线从最新一页往回翻，接上手里最早的一条（`catchUp`），读的是 `GET /api/sessions/:sessionId/items`。读的途中到的推送先攒着（`reads`），读回来之后合进去；跨了一次重连的读结果丢掉重读（`generation`）。`reads` 里的 item 只按数字 ID 认，不分会话。
- **会话的 item**：`@vibench/http` 的 `Item.id` 是数字，也是分页的游标；Web 的 `isItem` 不认字符串的 ID。列表和详情是 `GET /api/sessions/:sessionId/items`、`…/items/:itemId`，Server 先 `requireSession`，只认旧表的会话。第 3 期的会话包给的 item 同形，ID 是 `as_items` 里自增的整数，包给了 `items(sessionId, { before, after, limit, upToTurn, detail })` 和 `item(sessionId, itemId)`，`onChange` 报这次新建和改了的 item 的 ID。
- **新开一条 SSE 路由很贵**：版本闸门的白名单（`apps/server/src/http/version.ts`）、隧道两端按字面 `/api/stream` 计 SSE 名额（一条隧道 2 条）、30 秒没动静被切断、托管 Web 自己实现的 EventSource。往现有通道里加事件不用动这些。隧道保留路径里的 query，路径最长 4096 字节（`packages/connection/src/tunnel.ts`）。
- **限额**：`createEventStream` 按编码后的字节数算，一个事件、一条连接排着没发出去的总量都是 1 MiB，超了连接被关，同一条连接上别的订阅跟着断。
- **Web Push**（`apps/server/src/domain/push.ts` 的 `PushService`）：现在四种 `kind`（`enabled`、`test`、`attention`、`herdr`），内容的类型是 `packages/http/src/push.ts` 的 `PushNoticeContent`。信封（`packages/connection/src/push.ts`）三个字段不改，整条不超过 3000 字节，内容超了要自己截短（`fits`）。内容里不带路径：点开去哪由 service worker 按 `kind` 和 ID 从白名单里拼（`apps/web/src/lib/push-notice.ts`、`notice-intent.ts`）。
  - 发送是对每个订阅各发一次，超时 10 秒；每一次都重新读这个订阅，授权的 `revision` 变了或者主人不在了就不发。失败（没有状态码、429、5xx）用内存里的定时器 30 秒后再试一次，调用的人拿不到第二次的结果。
  - `topic`（`pushTopic(scope, hostId, key)`，定长的散列）只让推送服务里还没送到的同一个 `topic` 的消息被新的替换；已经显示出来的通知要靠 service worker 给的 `tag` 才替换（`apps/web/sw/handlers.ts`）。
  - 去重现在记在 Issue 上。只有 herdr 有一条抑制：终端有人看着时不发，它查的是具体哪个终端有观看者。
- **没有「上次看到哪」的先例**：Server 上没有按用户存的已读位置。按用户一行的设置表有先例（`appearance_settings`）。
- **首页「轮到你」没有专门的接口**：Web 从 `GET /api/workbench` 的全量结果里算，靠 `issue.updated` 就地修补。
- **一个 Server 只有一个用户**，可以在几个浏览器上登录。带 cookie 的登录能用全部 `/api/*`；命令行客户端的凭据只能用白名单里的几条（`apps/server/src/http/cli-access.ts`），连不上推送。隧道对 `/api/` 下的路由没有白名单，新路由不用登记。
- **`packages/http/src` 下任何类型变了，接口的指纹就变**，要加 `API_VERSION`。版本要严格相等，所以每加一次所有打开的页面都会提示重载，托管 Web 要一起发。指纹只管类型；路由、参数、状态码、错误码、事件的含义要在 `apps/server/src/http/api-contract.ts` 里逐个登记。
- **测试的搭法**：`apps/server/test/support/stream.ts` 能开真实的 HTTP 推送连接并等 `ready`；`harness.ts` 给一个临时的库文件就能用同一个库起两次 Server（默认的内存库不行）；`runtime.ts` 注入的是发送函数，`PushService` 是真的。Server 正常 `close()` 会等发送做完，不能拿来模拟崩溃。
- **Coordinator 这边已有的**：第 7 期的六个接口和「全貌」；第 9、10 期加的命令类接口；会话包的 `onChange`。Thread 的 entry 的内容写入后不改（`foundation/08-thread.md`），但它身上有几列是后来才填上的：`in_batch`（送给 Router 时）、`held`（附件送到或者送不过去时）、内置工具调用的归属（第 9 期）。batch 和它的各次尝试在 `crd_batches`、`crd_batch_attempts`。

### 方案

**总的做法**：不开新通道，往 `/api/stream` 里加三种事件。每个读接口的结果和每个事件都带一个可以比先后的数（`rev`），页面只留新的。Thread 的 entry 带着它现在的归属；断线之后只重读可能变过的那一段。通知的事由在业务的事务里落库，投递按订阅记账，由 Server 的一个调度者发。

分两步合入（见「实施步骤」，D241）：11a 是读的模型、推送和页面那一半的收敛，11b 是通知。两步之间除了 `crd_notices` 没有共用的东西，各自验得了，各加一次 `API_VERSION`。

**先后：`rev`**

Server 每读一次要给页面的值（汇总、一个部分、全貌、Thread 的一页或几条 entry），就从一个只增不减的计数里取一个数，和读出来的值一起交出去。读库是同步的，所以数大的那一份读得晚，看到的状态不会更旧。读接口的结果和推送的事件用的是同一个计数。

- 页面对每个 Coordinator 的每一部分、汇总、每条 entry、每一块各记着手上那一份的 `rev`；来了一份，`rev` 比手上的大才换。全貌一次带回所有部分，用的是同一个 `rev`，逐个部分比。
- 计数在内存里，Server 重启后从头数。所以 `rev` 只在同一次推送连接里比。页面记一个连接的代次：每次 `ready` 加一，并把记着的 `rev` 清掉；每个读在发出时记下当时的代次，回来时代次变了就整份丢掉、重读。现有的 `sync.ts` 只对时间线的读这样做（`readItems` 里的 `generation`）；别的查询在 `ready` 之后只是被作废，在途的那一次照样会写进缓存。所以这条规矩写进这一期的两个纯函数模块（见「页面怎么用这些」），不指望接它们的那一层。漏了它，重启之前发出、带着大数的读结果会盖掉新值，并且把后面的推送都挡住。
- 命令类接口（说话、回答、end、改名等）返回里的 entry、部分、汇总也经过同一个取数的函数、带着 `rev`，页面用同一套规则合进去，不用等推送回来。
- 不用存下来的版本号：Worker 的 state、Router 的 context 占用这些是从会话包的数据现算的，会话那边变了 Coordinator 包并没有写入；缓存到期更是什么都没写。按「读的先后」比，这些都不用特别处理。
- 同一个事务引起的几个事件分几条发出，先后固定：先各个部分，再 Thread，最后汇总。它们在同一段同步代码里发，页面可能在两条之间画一帧，各自都是对的。

**推送的三种事件**（加进 `PushEvent`）

| 事件 | 发给谁 | 内容 |
|---|---|---|
| `coordinator.updated` | 所有连接 | `rev`、一个 Coordinator 的汇总（见「首页的汇总」） |
| `coordinator.part.updated` | 订阅了这个 Coordinator 的连接 | `coordinatorId`、`rev`、`part`（是哪一部分）、`value`（这一部分现在的完整内容）。太大时不带 `value`，带 `stale: true`，页面去读这一部分 |
| `coordinator.thread.updated` | 订阅了这个 Coordinator 的连接 | `coordinatorId`、`rev`、`lastSeq`、`stableSeq`、`entries`（新建的和归属变了的 entry，各是完整的一条）、`blocks`（变了的块的摘要）。和 Thread 的一页同形，页面用同一个函数合进去。太大时不带这两样，带 `stale: true` |

- **订阅**：连接 `/api/stream` 时带 `coordinatorId`（可以重复，最多 8 个，去重之后还超过是 400 `invalid_request`），和现有的 `sessionId` 并列。两类各管各的：后两种事件只给订阅了那个 Coordinator 的连接；`session.item.*` 只给订阅了那条会话的连接。订阅一个 Coordinator 不会收到它的会话的 item；只订阅一条会话收不到 Coordinator 的部分。`ready` 上带回这条连接订阅的两组 ID。
- **打开着的 Worker 的会话**：用现有的 `session.item.created`、`session.item.updated` 和 `sessionId` 订阅，会话 ID 是 `as_…`。Server 把会话包 `onChange` 报的 item 的 ID（新建的和改了的分开报）逐个用包的 `item(sessionId, itemId, { detail: false })` 读出来发出去。推送里的 item 和列表里的一样不带 `detail`：一次工具调用的全文最大 64 KiB，带着它几下就顶满连接的队列。只对属于某个 Coordinator 的会话这样做；这条会话没有连接订阅着就不读。

**entry 和块**

对外的一条 entry 分两半：

- 不变的：`seq`、`at`、`kind`、`from`、`to`、`expects`、`links`、`content`、`rejected`、是哪条会话的第几个回合产生的（`session`：是 Router 还是哪个 Worker、它的第几条会话、会话 ID；`turn`）；内置工具的调用另带那条 item 的 ID。`session` 说的是产生它的会话（第 5 期的 `session_id`、`turn`，写了不改）。这条 entry 作为输入进了哪条会话是另外两列（`input_session`、`input_item`），不对外给：第 10 期换会话时会把它们改指新会话，界面也用不着。
- 归属（`placement`），读的时候现取：`inBatch`（它被送给 Router 的那个 batch）、`byBatch` 和 `byAttempt`（它是哪次尝试产生的）、`held`（空、`attachments`、`dropped`）和 `heldDetail`（第 9 期的 `held_detail`：留着时最近一次的错误码、时间、试了几次；`dropped` 时的原因、哪个文件、原始的错误）。带附件的话另带每个附件送到了没有。

归属往一个方向走，到头就不再变（第 5、9 期保证）：`inBatch`、`byBatch`、`byAttempt` 从空变成有值，只填一次；`held` 从 `attachments` 变成空或 `dropped`，一条还排着的话也可能直接变成 `dropped`（Worker 归档了、end 时还排着），`dropped` 是终点。已经进了 batch 的 entry 不会再被标成 `dropped`（第 9 期：end 时没送到 Worker 的直通，Router 已经看过的不改 entry，另记一条给用户看的系统记录指向它）。留着的途中 `heldDetail` 每试一次变一次。一条 entry 的归属变了，它出现在下一条 `coordinator.thread.updated` 的 `entries` 里，同一个 `seq` 重读也读得到新的。

「输入的状态」直接从 entry 自己读：`held` 是 `attachments` 是留着；是 `dropped` 是没有送出；`expects` 有值而 `inBatch` 是空是排着；`inBatch` 指向一个还在处理的块是 Router 正在看；指向处理完的块是处理完了。旧的一页上读到的也是这条 entry 现在的归属，所以一条没送出的话不会在旧页上变回普通的气泡。

一块就是一个 batch。块的摘要：

- `n`、`state`（`processing`、`done`）、`createdAt`。
- 它的 entry 的范围：送进去的那几条的条数和头尾的 `seq`；它产生的 entry 的条数和头尾的 `seq`；回复那一条的 `seq`（没有是空）。
- 各次尝试，最多带最近 10 次和总次数：第几次、几点开始、几点结束、结果（`replied`、`failed`、`uncertain`，空表示还开着）、原因、原始的错误、用的是 Router 的第几条会话、是在原来的会话里再送还是换了一条。
- 处理到一半被 end 截断的、失败了等人重试的，都还是 `processing` 的块，画得出来。

Thread 的一页除了 entry，带着这一页上每条 entry 的 `inBatch`、`byBatch` 指到的每一块的摘要。所以一页全是工具调用时，页上也有它们那一块的头（输入在第几条到第几条、处理完了没有、回复在哪）；页面不用把整块的 `seq` 都拿到手。不属于任何块的 entry（没送给 Router 的、`stray` 回合产生的）没有块，`stray` 的按同一条会话的同一个回合归成一组。

`stableSeq` 是一条水位：`seq` 不大于它的 entry，归属都定了，属于的块都是 `done`。它是这三样里最小的 `seq` 减一：还排着或者留着的 entry（`expects` 有值、没进 batch、不是 `dropped`；第 9 期的 `pendingForRouter` 看的是同一批，这里连挡在后面的也算）；属于还没 `done` 的块的 entry；回合还没结束的内置工具调用（是 Router 现在这条会话的、回合号大于第 9 期记的 `last_turn` 的）。一样都没有时等于 `lastSeq`。它只增不减。

第三样不能写成「归属还是空的内置调用」：Router 自己开的回合（`stray`）里的调用归属永远是空，那样写的话出现一次 `stray`，水位就永远停在它前面，之后每次重连都要从那里重读。回合结束之后，内置调用要么填上了归属，要么是 `stray`，两种都不再变。

**页面怎么用这些**。以下是原增量推送方案，也是本文件验收标准 1、2 里那个「页面」的定义。桌面共用路径的合并与补读见[第 9 期](first-ui.md)。

- **代次**：两个模块各自记着连接的代次。`ready` 来了加一，清掉记着的 `rev` 和放在一边的 entry；读的结果带着发出时的代次合进来，对不上就丢；推送的事件不带代次，来了就合。
- **部分和汇总**：按 `rev` 取新的。收到 `stale: true` 就读那一部分，读回来同样按 `rev` 合。汇总的列表逐个 Coordinator 比 `rev`，不整份替换：一份晚到的列表不能抹掉推送刚带来的新 Coordinator。
- **Thread**：手上是一段一段连续的 entry（每段是几页接起来的），其中最多一段是「接着末尾的」（它的最后一页说后面没有了）。
  - 来了一页或者一个事件里的 entry：已有的 `seq` 按 `rev` 换成新的；新的 `seq` 等于末尾那一段的最后一条加一，接上；别的先放在一边，不画，并从末尾那一段的最后一条起用 `after` 往后读，读到接上为止。没有「接着末尾的」那一段时（用户停在很早的一页）新 entry 不留，只记 `lastSeq`，「有新内容」的提示靠它。空的 Thread 读回来的那一页（没有 entry、后面没有了）就是一段接着末尾的空段，末尾算第 0 条，第 1 条来了直接接上。
  - 事件带着 `stale: true`：照下面 `ready` 之后的办法重读一遍，代次不变。它出现在一次变化太大的时候，比如一下送出去两百条排着的话：这时没有新的 `seq`，只靠「往后读」补不到那些归属的变化。
  - 块：按 `n` 存，按 `rev` 换。`lastSeq`、`stableSeq` 也按 `rev` 取新的。
  - **每次 `ready` 之后**：记下重连之前手上的 `stableSeq`（设为 S）。手上每一段里 `seq` 大于 S 的部分重读一遍（它们的归属和块可能在断开期间变了）；`seq` 不大于 S 的不动。末尾那一段再用 `after` 读到没有为止。各段加起来要重读或者要补的超过 1000 条：把手上的段都丢掉，只重新取视口所在的那一页（没有视口就是最新的一页）。
  - 手上还 `processing` 的块，重连之后随它的 entry 所在的页一起读回来；它的 entry 都不在手上了就丢掉。
- **Worker 的时间线**：现有的 `catchUp`、`loadOlder` 和工具详情不改，它们调的 `GET /api/sessions/:sessionId/items` 这一期认 `as_…` 的会话（见「读接口」）。
- **换订阅**还是重连。一次路由切换里订阅的增减合成一次重连（`PushStream` 现有的做法，加上 `coordinatorId` 一组）。重连之后每个订阅着的 Coordinator 读一次全貌、按上面的规则读 Thread（平时就是一页），每条订阅着的会话 `catchUp` 一次（平时一页）。全局的那一轮作废重读照旧做一次：旧连接停下到新的 `ready` 之间全局的事件也可能漏。第 12 期可以让刚看过的两三个 Worker 的会话多订阅一会儿，在两个 Worker 之间来回点就不重连；这是页面的策略，接口不管。
- 第 12 期把这两个模块接进 `sync.ts` 时，Coordinator 的查询算作推送维护的（`query-keys.ts` 的 `isPushMaintained`），`ready` 之后由带代次的读去取，不走全局的那一轮作废重读：否则同一份会读两遍，在途的旧读还会绕过代次写进缓存。

**各个部分**（`part` 的取值，也是全貌里的字段）。「界面上哪一样从哪来」在后面的表里。

| `part` | 内容 |
|---|---|
| `meta` | `title` 和是谁起的；`state`（`open`、`ended`）；建的时间、end 的时间（第 9 期的 `ended_at`，reopen 之后是空）；项目的 ID、设备的 ID、目录；Router 的模式（下一条 Router 会话用的设置）；`features`；`defaults`。项目和设备的名字不带，页面按 ID 从自己已有的数据里取，改名不用这边管 |
| `status` | `goal`、`summary`、`next` 和最后一次写的时间 |
| `tasks` | 列表。每条：短 ID、`title`、`content`、`parent`、`dependsOn`、`status` 和从什么时候、是不是 ready、`notes`（D292，2026-12-03：全部，每条是作者（Worker 的名字，Router 为空）、时间、原文，按先后；原来的 `note` 去掉，要加 `API_VERSION`。按 D289 是几天的量，不另开读一个 Task 的接口）、谁建的、现在交给了哪几个 Worker、`dropped` 的原因、认可它的那条 entry（`seq`、`kind`、是谁、什么时候、`links`：卡片上「你 · 13:16 回答 Q1」那一行不用再读一次 Thread）、建它的那条 entry 的 `seq` |
| `decisions` | 列表。每条：短 ID、`chose`、`why`、`by`、`links`、时间、记它的那条 entry 的 `seq` |
| `flags` | 列表。每条：短 ID、`title`、`impact`、`state`（现在怎样）、`blocking`、这一次从什么时候开始挡路、`status` 和从什么时候、建的和最后改的时间、`links`、建它的那条 entry 的 `seq` |
| `questions` | 列表。每条：短 ID、`question`、`impact`、`options`、`recommend`、`status` 和从什么时候、`answer` 和谁答的、取消的原因、提它的那条 entry 的 `seq`；替哪个 Worker 问的，和那个 Worker 当时的第几条会话的第几个回合（提问的那个 batch 里它最近的一条回复；没有是空） |
| `workers` | 列表：每个 Worker 登记的那一半，很少变。见下 |
| `workerStates` | 列表：每个 Worker 现在怎样，变得勤。见下 |
| `router` | 见下 |
| `reminders` | 还没到点的提醒。每条：短 ID、到点的时间、原文、留它的时间。第 12 期中间栏的信息条用它（D296，2026-12-03） |

Worker 分成两部分，页面按名字对上。分开是因为大小差得远：登记的那一半带着会话的清单，二十个 Worker 有几十 KiB，而它几乎不变；变得勤的那一半一个 Worker 几百字节。合在一起的话，任何一个 Worker 换一步，所有人的会话清单都要重发一遍。（D282 之前这一半还带着 `charter`，现在没有了，分开的理由照旧成立。）

`workers` 的每一项：

- 名字、role、`active` 还是 `archived` 和归档的时间、Agent、Model、Effort、目录、手上的 Task 的短 ID。
- 现在是第几条会话和它的 ID（订阅 item 用）；它的各条会话的清单（第几条、会话 ID、开始和换掉的时间、为什么换的：第 10 期记在 `crd_worker_sessions.ended_reason` 上），最多最近 20 条和总数。
- 用户要求过换会话没有（第 10 期的 `switch_requested`）。

`workerStates` 的每一项：

- 名字。
- state 和从什么时候；state 的原因：在等什么（`usage_limit` 带几点继续、几点重置、要不要人来管和为什么；`device_offline`；`claude_halted`）和从什么时候，或者出了什么错（原因的代码和原始的错误）。`claude_halted` 是设备够不着的一种，没有「要人批准」这个状态（D233）。
- 是不是 `stalled`，从什么时候（第 10 期那张表里的起点：从那时起没有输出，或者这个回合从那时开始。不是越过线的那一刻，界面写的是「15 分钟没有输出」）、过的是哪道线。
- 现在这条会话的：正在做的那一步和这一步从什么时候开始（第 3 期的 `activity_since`）、后台任务数、上一个回合什么时候结束的、能不能打断（会话包的 `interruptible`）、context 占用（百分比、token 数、窗口、观测的时间）、缓存几点过期。
- 下一条输入会不会进一条新会话、为什么。这是第 10 期给的函数，和它送输入时判断换不换用的是同一个，界面不自己拿缓存过期和用掉的 token 去猜。
- 最近一次回合结束时观测到的 git 的事实，带着是第几条会话的第几个回合、观测的时间。它只说那一刻那个目录的样子；每个回合各自的见「Worker 的回合」。

`router`：

- 状态（`idle`、`processing`、`waiting`、`stopped`）、从什么时候、原因：代码、给人看的细节、原始的错误、到几点、几点重置、要不要人来管和为什么、`final`、记下这次错误的那条 entry 的 `seq`、是不是要人来管（见「通知」里的定义）。
- 现在的会话：第几条、会话 ID、这条会话的模式、Agent、Model、Effort、context 占用、从什么时候、已经处理到第几个回合结束（第 9 期的 `last_turn`）；一共几条。`in-project` 的 Router 回合还在进行时，它的内置工具调用归属是空的，界面按「是这条会话的、回合号大于 `last_turn`、有还开着的尝试」把它们画进处理中的那一块，和以前 `stray` 回合留下的分开。还没有会话时是空。用户要求过换会话没有（第 10 期的 `router_switch`）。
- 现在的块：`n`（没有是空）、程序自己试过几次（第 10 期的 `crd_batches.auto_retries`）。
- 排着的：几条、最早一条的 `seq`、被哪条留着的话挡着（第 9 期 `pendingForRouter` 的 `blockedBy`）。留着的：最多 20 条的 `seq` 和 `heldDetail`，另带总数。正文在 Thread 里，按 `seq` 用 `around` 去读。没送出的不列在这里，它们各自的 entry 上写着。

**怎么知道该发什么**。Coordinator 包加一个 `onChange(fn)`，和会话包的同名函数一个做法：提交之后（K11）交出一份清单，里面只有名字和 `seq`，没有内容。Server 收到之后现读、现取 `rev`、现发。

- **按表记，不按函数记**。包里对 `crd_` 表的写都经过第 5 期的 `src/store.ts`；这一期在这一层上挂一个钩子。哪张表动了要标哪些部分，在 `src/changes.ts` 里声明一次：

  | 写了哪张表 | 标成动了的 |
  |---|---|
  | `crd_coordinators` | `meta`、`status`、`router`（按改的是哪一组列）、汇总 |
  | `crd_entries` | Thread（这条 `seq`）、`router`（排着几条、留着的那几条是从 entry 现算的）、`workerStates`（最近一次的 git 事实读的是最新一条 `worker.turn_end`，它比会话行的变化晚几秒落库）、汇总（最近一次活动） |
  | `crd_batches`、`crd_batch_attempts` | Thread（这一块）、`router` |
  | `crd_router_sessions` | `router` |
  | `crd_workers`、`crd_worker_sessions`、`crd_assignments` | `workers`、`workerStates`、`tasks`、汇总 |
  | `crd_tasks` | `tasks`、`workers` |
  | `crd_task_notes`（D292） | `tasks`。只插入一条 note 时也刷新对应 Task，界面更新最新进度，Thread 不新增 entry |
  | `crd_decisions` | `decisions` |
  | `crd_flags` | `flags`、汇总 |
  | `crd_questions` | `questions`、`workerStates`、汇总 |
  | `crd_attachments` | Thread（它的那条 entry） |
  | `crd_reminders` | `reminders` |
  | `crd_notices` | 新写的一行：通知（见下），不是给页面的。改它了结的那两列不标任何东西 |
| `crd_read_marks` | 什么都不标（见「上次看到哪」） |

  宁可多标：值是提交之后现读的，多标的那一份和上一次发的一样，会被下面的比较挡掉。新加一个写函数的人不用记得这件事；新加一张表不声明，写函数直接报错。一条语句改了几条 entry 时（`pump` 给一批 entry 填 `in_batch`、回合结束时给内置调用补归属），钩子要拿到每一条的 `seq`（`RETURNING seq`）：少一条，它归属的变化就推不出去。

  Task notes 交付时，用一次独立的 Worker note 写入验左栏与该 Task 卡片更新。该操作不应增加 Thread entry 或打开 Router 回合。D294 的会话顶条按 Worker 的最近分派给出 Task 顺序。交叉测试先分派 T9、再分派 T2、然后重新分派 T9，顶条把 T9 放回前面。当前分派与历史分派的权限边界由 notes 的 spec 在开工前定清。
- **会话那边的变化**。Server 把会话包的 `onChange` 接过来，按会话 ID 查出它是哪个 Coordinator 的 Router 或者 Worker：会话行变了，标 `workerStates` 或 `router`，再标汇总（几个在工作是从它算的）；item 的变化只变成 `session.item.*`。
- **只是时间过去了**（缓存到期、过了停滞的线、额度到点）没有任何写入。Server 的 `tick` 对有人订阅着的每个 Coordinator 把 `workerStates` 和 `router` 标一次。
- **先比再发**。Server 对每个 Coordinator 的每一部分和汇总记着上一次发出去的内容的摘要（散列）；现读出来的和它一样就不发。没人订阅的 Coordinator 不读各个部分，只管汇总；最后一个订阅者走了就把它各部分的摘要丢掉。汇总里没有「正在做的那一步」，所以 Worker 每换一步不会给所有连接广播一次。
- **合并**。Coordinator 包的写入引起的，提交之后立刻发。会话那边和 `tick` 标的 `workerStates`、`router`、汇总，按 Coordinator 攒着，每 500 毫秒发一次：窗口到了才读，所以发的是那一刻的值，最后一次变化一定会发出去。两种来源互不覆盖。`close()` 时清掉定时器。定时是注入的：测试里手动触发那一次发送，不等真实的 500 毫秒（harness 的 `Clock` 只管 `now()`，管不到 `setTimeout`）。
- **回滚**。清单是在内存里攒的，事务回滚了它还在。因为只把它当提示：部分读到的是没变的值，被比较挡掉；entry 按 `seq` 读，读不到就不发。savepoint 里回滚的那条 entry 的 `seq` 被外层后来写的另一条用了：读到的是真的那一条，按 `seq` 去重之后发一次。
- **大小**。一个事件编码之后超过 256 KiB：部分改发 `stale: true`；Thread 的事件里把超长的 entry 的 `content` 截短并标上 `truncated`，还是超就不带 `entries` 和 `blocks`，只发 `lastSeq`、`stableSeq` 和 `stale: true`，页面照「页面怎么用这些」重读。截短只截文字的字段（说的话、回复、工具调用的参数和结果），git 的事实、工具名、附件的清单这些结构不动；每种 `kind` 截哪个字段在 `reads.ts` 里列一次，列表的 64 KiB 用同一张表。汇总的 `attention` 最多 20 条，另带总数。连接消费得慢、排着的总量顶到 1 MiB 被断开，是现有的行为，页面按重连的规则恢复。

**读接口**（第 7 期的六个里改形状的标「改」）

| 接口 | 做什么 |
|---|---|
| `GET /api/coordinators` | 新。`rev`、全部 Coordinator 的汇总。`open` 的在前，各按最近一次活动的时间倒排，还没有 entry 的按建的时间 |
| `POST /api/coordinators` | 改。返回的全貌是下面的新形状 |
| `GET /api/coordinators/:id` | 改。`rev`、汇总、上表的每一部分、Thread 的 `lastSeq` 和 `stableSeq`、`readSeq`（上次看到哪，没有是空）。不带 batch 的清单 |
| `GET /api/coordinators/:id/parts/:part` | 新。`rev` 和这一部分。推送说 `stale` 时用。不认识的 `:part` 是 400 `invalid_request` |
| `GET /api/coordinators/:id/thread` | 改。见下 |
| `GET /api/coordinators/:id/thread/:seq` | 新。`rev`、一条 entry，`content` 是全文，带它的块的摘要。不存在是 404 `entry_not_found` |
| `GET /api/coordinators/:id/blocks/:n` | 新。`rev`、一块的摘要，带全部的尝试。试验台的 `show` 用；页面在 `router` 现在的那一块不在手上任何一页里时（Router 停着的时候后面又来了很多 entry）也用它补 |
| `PUT /api/coordinators/:id/read` | 新。见「上次看到哪」 |
| `GET /api/coordinators/:id/workers/:name/items` | 不变（试验台用）。`session` 给第几条，返回里多一个这条会话的 ID |
| `GET /api/coordinators/:id/workers/:name/turns` | 新。见「Worker 的回合」 |
| `GET /api/sessions/:sessionId/items`、`…/items/:itemId` | 改：认 `as_…` 的会话。见「Worker 的 item」 |

Thread 的一页：

- 参数：`after`、`before`（都不含那一条）、`around`、`limit`（1 到 200，默认 50）。`after` 可以是 0（从头读），`before`、`around` 是正整数。前三个最多给一个，给了两个是 400；都不给是最新的一页。
- `after`：`seq` 比它大的里最小的 `limit` 条。`before`：比它小的里最大的 `limit` 条。给的数超出范围就是空页，不是错。
- `around`：那一条必须存在，不存在是 404 `entry_not_found`。页里一定有它；它前面取 `limit − 1` 的一半（向上取整）、后面取剩下的；一边不够，另一边补到满。`limit` 是 1 时只有它。
- 返回：`rev`、`entries`（按 `seq` 从小到大）、`blocks`（这一页涉及的块的摘要）、`hasBefore`、`hasAfter`、`lastSeq`、`stableSeq`。空的 Thread：空页，`hasAfter` 是假，`lastSeq` 和 `stableSeq` 都是空。
- 列表里一条 entry 的 `content` 超过 64 KiB 就截短、标 `truncated`，全文用 `…/thread/:seq` 读。
- `ended` 的 Coordinator 照常可读。

第 9、10 期的命令类接口（说话、回答、打断、end、reopen、换会话、重试）不改路径和参数；它们返回的「记下的那条 entry」「Router 新的状态」跟着用这里的形状，带着 `rev`。没有「继续」这个接口（D233）。

**Worker 的 item**。实时的、补读的、详情，三样用同一套标识：会话 ID 加 item 的整数 ID。

- `app.ts` 里现有的两条读路由先问 `agentSessions.owns(sessionId)`：是会话包的会话、而且它的 `owner` 是 Coordinator，就用包的 `items(sessionId, { before, after, limit })`（不带 `detail`）和 `item(sessionId, itemId)`（带 `detail`）答，形状和旧会话的一模一样，含 `turnsBefore`。Server 不直接查 `as_items`。会话 ID 是 `as_…` 的样子而包不认识它、或者它不属于任何 Coordinator：404 `not_found`，不是空页。`/api/sessions/:sessionId/` 下别的路由对 `as_…` 的会话照旧是 404：它们是 Issue 的会话才有的操作。
- 这两条路由只认带 cookie 的登录（含托管 Web 经隧道的）。命令行客户端的白名单里没有它们；只带会话凭据的请求拒绝。
- 地址里带着会话 ID，所以 Worker 换了会话之后，上一条会话的第 5 条 item 和现在这条的第 5 条各读各的；`workers` 里的会话清单给出每一条的会话 ID。
- item 的 ID 只在 `as_items` 里唯一，会和旧表 `session_items` 的撞。Web 的 `sync.ts` 在读的途中攒推送的那张表（`reads`）现在只按数字 ID 认：改成按会话分开。这是这一期在 `apps/web` 里为了不坏而改的。
- Router 的会话也是 `as_…` 的。`in-project` 的 Router 调内置工具的那条 entry 上带着 item 的引用（会话 ID 和 item 的 ID，第 9 期记），卡片要看结果时用同一条详情路由读；没有引用的只显示调用。

**Worker 的回合**。`GET /api/coordinators/:id/workers/:name/turns`，参数 `session`（第几条，默认现在的）、`before`（回合的编号）、`limit`（最多 200）。每行是这条会话的一个回合结束：回合的编号、Thread 上那条 `worker.turn_end` 的 `seq`、时间、怎么结束的、这个回合结束时观测到的 git 的事实（没有观测是空）、会话里这个回合最后一条 item 的 ID（用包的 `items(sessionId, { upToTurn, limit: 1 })` 取；取到的那条不是这个回合的就给空，一个没有产生 item 的回合不能指到上一个回合去）。

- Worker 的会话里每条回复下面的 git 的事实从这里按回合对上，不拿 `workerStates` 里最近的那一份去填旧的回复。
- 从会话跳到 Thread：用这一行的 `seq` 做 `around`。从 Thread 上一条 Worker 的回复跳到会话：entry 上有是它的第几条会话的第几个回合，读这一行拿到 item 的 ID，再按现有时间线的办法读到那一条。
- 两条会话之间的分界和换的原因在 `workers` 的会话清单里。
- 这张表不推送。页面开着一个 Worker 的会话时，看到这个 Worker 新的 `worker.turn_end`（在 Thread 的事件里，entry 上有第几条会话的第几个回合）就重读最新的一页。回合号以这张表为准，页面不从时间线上自己数。

**界面上哪一样从哪来**。对着 `ui/00-layout.md` 到 `03-workers.md` 列的；没列的都是页面本地的状态（主题、收栏、放大、折叠）。

| 界面上的 | 从哪来 |
|---|---|
| 首页的列表、分组、Home 上的提示点 | 汇总。项目的名字页面按 `projectId` 从已有的项目数据取。新建后还没说话的：汇总的 `started` 是假，按建的时间排 |
| 首页「等你处理」的每一条 | 汇总的 `attention`：Question 的开头、影响、来自谁、从什么时候；Flag 的标题、影响、从什么时候开始挡路；Router 的原因代码、一句话、从什么时候。怎么处理的说明是页面按原因代码写的文字 |
| 新建时选项目 | 现有的项目和设备的数据 |
| 工作页头部、`title ⌄` 的菜单、Router 的模式 | `meta`（下一条会话的模式）和 `router` 现在的会话（这一条的模式、Agent、Model、第几条、会话 ID、context 占用）。Router 还没有会话时 `router` 的会话是空 |
| End 的确认里列的名字、end 的时间 | `workers`、`workerStates`（哪几个在工作）、`meta` |
| 左栏和浮窗：Status、Tasks 的树、Decisions、Flags | 同名的部分。条数、树、折叠是页面从列表算的；Task 被哪条 Flag 挡着从 `flags` 的 `links` 算 |
| `done` 的 Task 上「谁认可的」 | `tasks` 每条里认可它的那条 entry 的 `seq`、`kind`、是谁、什么时候、`links` |
| Flag 卡片上的「现在怎样」和时间 | `flags` 每条的 `state`、建的和最后改的时间 |
| 气泡里的附件 | entry 的 `content` 里附件的名字和类型。只画图标和文件名，不能点开（见「不做的事」） |
| component 卡片上的「在 Thread 里看」 | 那一条带的 entry 的 `seq`，用 `around` 跳 |
| Thread 的块、展开和折叠、每块的条数 | entry 的归属和页上带的块的摘要 |
| 「处理中」的那一块、重试到第几次 | `router` 现在的块，和那一块摘要里的各次尝试；那一块不在手上的页里时用 `blocks/:n` 读。`in-project` 的 Router 回合进行中的内置调用按 `router` 会话的 `last_turn` 归进来 |
| 排着的话、留着的话、没送出的话 | entry 自己的归属；底部的条数和「最早一条」从 `router` |
| 答题卡：能答、答过了、取消了、end 时没答 | `questions` 的那一条加 `meta.state`；卡片的位置是提它的那条 entry。回答是一条新的 `user.answer`，原来的 entry 不改 |
| 底部的「等你回答」条 | `questions` 里 `open` 的 |
| Worker 的回复行尾的 git 事实 | 那条 `worker.turn_end` 的 `content`（第 6 期记在里面） |
| Router 的内置工具调用的卡片 | entry 的 `content`（工具和参数）；结果按 entry 上的 item 引用去读 |
| Router 停下了的那条错误、重试和换会话的按钮 | `router` 的原因（代码、原始的错误、`final`、那条 entry 的 `seq`）和程序自己试过几次；Thread 上那条 `system.event`。没有「继续」这个按钮 |
| Router 在等什么（等额度到几点、要不要人来管；设备不在线；Claude 被暂停） | `router` 的原因。后两种是设备够不着，好了它自己接着走 |
| Router 和 Worker 的「要求过换会话」 | `router`、`workers` 里的那一项 |
| 还没到点的提醒 | `reminders` |
| end 之后只读的样子、reopen 之后接着 | `meta.state`；没处理完的块还是 `processing`，排着的还在；reopen 之后同一块接着更新 |
| Workers 列表每行、窄条、state 的图标和次序 | `workers` 和 `workerStates`；替谁在等回答从 `questions` 算；和默认不同的 Agent、Model 对着 `meta.defaults` 算 |
| Worker 在等什么、出了什么错 | `workerStates` 里 state 的原因 |
| 停滞的 Worker | `workerStates` 里的 `stalled`、从什么时候、过的是哪道线（没有输出，还是总时长）。它是现算的，过线的那一刻靠 `tick` 推出来 |
| 正在做的那一步、做了多久 | `workerStates` 里那一步和它开始的时间 |
| Worker 的 ⋯ 里的目录、「是 worktree 就标出来」 | `workers` 的目录。是不是 worktree 这一期不给：第 12 期先按「和 `meta` 的目录不同」标，不够再加 |
| `advisor` 的「缓存已过期」「下一条输入会进新会话」 | `workerStates` 里的缓存几点过期，和「下一条输入会不会进新会话、为什么」（第 10 期的函数）。两句话各说各的：缓存过期了而用掉的 token 还少，下一条不换 |
| Worker 的会话：气泡、工具步骤、回复 | 现有的会话读接口和 `session.item.*` |
| Worker 的会话里每个回合的 git、「在 Thread 里看」 | 「Worker 的回合」 |
| Worker 以前的会话、换会话的分界 | `workers` 的会话清单，逐条用会话 ID 读 |
| Worker 的会话里的答题卡 | `questions` 里那一条带的第几条会话的第几个回合；是空就放在会话的末尾 |
| 「上次看到这里」的线、「有新内容」 | `readSeq`（打开时读一次）；`lastSeq` 和页面自己的视口 |

**首页的汇总**。一个 Coordinator 的汇总：

- `id`、`title`、`projectId`、`deviceId`、`state`、建的时间、end 的时间、最近一次活动的时间（最后一条 entry 的时间，没有是空）、`started`（有没有过 entry）。
- Router 的状态、原因的代码、是不是要人来管。
- 几个 Worker 在工作、一共几个没归档的。
- `attention`：等用户处理的事，最多 20 条，另带总数；`router_stopped` 排最前，别的按从什么时候排，截掉的是最晚的。三种：
  - `question`：短 ID、替谁问的、问题的开头 200 字、影响的开头 200 字、从什么时候、提它的那条 entry 的 `seq`。
  - `flag`：短 ID、标题、影响的开头 200 字、这一次从什么时候开始挡路。只有没关而且 `blocking` 的。
  - `router_stopped`：原因的代码、一句话、从什么时候、记下这次停下（或者这次撞额度）的那条系统记录的 `seq`。条件是第 10 期的「Router 是不是要人来管」，和发通知的条件是同一个。
- `ended` 的 Coordinator 的 `attention` 是空的。它是现算的，reopen 之后还成立的自己就回来了。

首页「等你处理」的那一栏是 Web 把各个汇总的 `attention` 摊平、按时间排出来的，不另给接口。「等了多久」界面按时间自己算，不靠推送刷新。汇总里不带未读数：首页的画稿上没有它。

**上次看到哪**。一张表，每个用户每个 Coordinator 一行，存一个 `seq`。一个 Server 只有一个用户，几个浏览器共用这一行，这正是要的。

- 没写过：`readSeq` 是空，页面打开时取最新的一页。写过：用 `around=readSeq` 取第一页。
- `PUT …/read`，参数 `seq`：必须是整数，在 1 和这时 Thread 最后一条的 `seq` 之间，否则 400。写的时候在一条 SQL 里取现有的值和新值里大的，返回现在的值。不设上界的话，一个写错的大数会让以后所有的新消息都算看过了。
- `ended` 的 Coordinator 也能写。写它不动 Coordinator 的任何别的数据，不产生事件，不影响 `attention`。
- 不推送。「上次看到这里」的线用的是打开那一刻读到的值，之后的 `PUT`、另一个浏览器的进度都不挪它；下次打开时对齐。它落在一块的中间时画在哪由第 12 期定。「有新内容」的提示不看它，看 `lastSeq` 和视口。

**通知**。

业务上的一件事记一行，在它发生的那个事务里写进 `crd_notices`；发给哪个订阅、发成了没有，是 Server 的账。

`crd_notices` 和 `src/notices.ts` 的 `record(tx, { event, ref, occurrence, payload })` 是第 9 期（9a）建的，前面的期已经在往里写：9a 记新的 Question，10a 记 Router 停下了，10b 记 Question 的再通知。这一期不建表，加另外两种的 `record`、「还成不成立」的判断和投递。四种一共是：

| `event` | 谁记 | 条件 | 指向（`ref`） | 第几次（`occurrence`） | `text` |
|---|---|---|---|---|---|
| `question` | 9a、10b | 一个 Question 建出来；第 10 期的 Question 时钟到点而它还 `open`、Coordinator 还 `open`。到点和回答撞在同一刻，看谁的事务先提交 | 短 ID，`payload` 里带提它的那条 entry 的 `seq` | 建出来时是 1；再通知从 2 起，和 `notify_count` 在同一个事务里加 | 问题的开头 |
| `reply` | 这一期 | 一次尝试以 `replied` 结束、回复不是空，而且下面两条有一条成立。一、这个 batch 里有用户对 Router 说的话（`user.message`，`to` 是 Router）或者用户的回答（`user.answer`）。二、回复之后事情都停下来了（D245，定义在表下面）。batch 里同时有 Worker 的回复：照发，一条。只有用户 `@名字` 直通的话（它是给 Router 参考的）和 Worker 的回复：第一条不成立，看第二条。`stray` 的、失败的、被取代的尝试晚到的回复：不发。这一次成功尝试（以这次 `replied` 结束的那一次）里 Router 用 `ask_user` 提了 Question（自己问或替 Worker 问，提了又取消的也算，被拒绝的调用不算）：不记，只留 Question 那一条；回复在提问之前还是之后说的都一样（同一回合里工具调用总在回合结束之前提交）。这一条是用户 2026-12-14 定的「同一回合提了问题就不发回复通知」，推翻了原来「回了用户的话就发」：Router 提问的那个回合多半再回一句「已经向你提出这几个问题」，手机上 1.4 秒内收到两条，而点开 Question 那条就能直接答题。「同一回合」按这一次尝试算，不按 batch：同一个 batch 前一次尝试提了问题、回合出错（出错也是回合结束），重试是新的输入、新的回合，它只回复的话照记 `reply`，不然用户只有上一次的问题，收不到这次的回复；别的 batch 各按各的算。对的是 `ask_user` 那条 `router.call` 记的 batch 和尝试编号（调用进来时记给还开着的尝试），不比回合号（调用的回合号可能落后一）。这里说的都是记不记下意图；记下的通知发出之前不成立了就不发（Question 那一组在发出前都被取消了，`question` 不发，这次的回复也没记，两条都收不到，见 `kb/docs/web/notifications.md`）。**另一处**（D249）：一个只由用户在 Worker 的会话里说的话引起的回合正常结束（第 9 期记成 `expects` 是空的那种 `worker.turn_end`；被打断的不算）、回复不是空，在记这条 entry 的事务里记一行，`payload` 的 `why` 是 `worker`，带 Worker 的名字，点开到那个 Worker 的会话 | 回复那条 entry 的 `seq` | 1 | 回复的开头 |
| `flag` | 这一期 | 一条没关的 Flag 从不挡路变成 `blocking`：建成 `blocking`，或者改成 `blocking`。已经挡着时再改它别的字段：不记。挡路、不挡了、又挡路：两行 | 短 ID | 引起这次变化的那条 entry 的 `seq` | 标题 |
| `router_stopped` | 10a | Router 变成要人来管的那一刻，两处：程序已经放弃（自动试过两次，标上了 `final`，第 10 期「Router 的故障」）；撞了额度而计划是要人来管的（重置时间读不出、超过 24 小时、连着撞到第 4 次）。用户点 end、还在自动重试中的停下、知道几点继续的等额度、等设备和 Claude 被暂停，都不记 | 记下这次停下（或者这次撞额度）的那条系统记录的 `seq` | 1 | 原因的一句话 |

「Router 是不是要人来管」是第 10 期给的一个函数：`stopped` 而且程序不会再自己试，或者在等额度而计划是要人来管的。汇总的 `attention`、`router` 那一部分里的那个字段、下面判断 `router_stopped` 的通知还成不成立，三处用它。它是第 10 期 `src/attention.ts` 的 `routerNeedsUser(tx, coordinatorId)`，这一期只引用。等额度而要人来管的和程序放弃的一样发通知：两种都是用户不动手就不会再往前走。

「事情都停下来了」（D245）在记回复的那个事务里、控制层处理完这次 `replied` 之后查，只查这一刻：没有没做完的 Task（`todo`、`doing`、`submitted`），而且第 10 期「球在某处」的几条都不成立（`src/clocks/quiet.ts` 的 `ballSomewhere`，和全局静默用同一个函数）。Router 这时已经回到 `idle`；它接着又送出了下一个 batch 的话是 `processing`，第 5 条成立，不发。它这个回合里刚发了话的 Worker 已经有 `busy_since`，算 `working`，也不发。还有没做完的 Task 时不发，那归全局静默的时钟：它叫醒 Router，Router 接着派，或者提 Question（Question 自己有通知）。另有一种不发：这个 batch 里只有第 10 期空闲的提醒。五种时钟里只有它在事情已经停下来之后还会响，Router 这时多半只是把空闲的 Worker 归档，上一条回复已经通知过了。记下的 `payload` 里带 `why`：`answer`（batch 里有用户的话或回答）或 `settled`；两条都成立记 `answer`。Worker 回用户的那一处是 `worker`。

`crd_notices` 的唯一键是（Coordinator、`event`、`ref`、`occurrence`），同一件事写不进第二行。每行有一个稳定的 ID。这一期给它加两列记了结（见「数据变动」）。

这一期上线的时候表里可能已经攒着前几期写下的行，那时没有人读它。它们和新写的行走同一条路：第一次扫到时先看期限和 `check`，过了 24 小时的、Question 已经答了的、Router 已经又在工作的，直接了结，不发；还在期限里而且还成立的（比如 Router 一小时前停下、现在还停着）照样发，这正是该发的。

一条通知还成不成立，包给一个 `notices.check(id)`：

- 先看 Coordinator 还是不是 `open`：`ended` 了，四种都不成立。end 不动 Router 停着的状态和原因，也不动挡路的 Flag，所以这一条不能只写在 `question` 上。
- `question`：这个 Question 还 `open`，而且没有更新的一次再通知。
- `flag`：还没关、还 `blocking`，而且表里没有同一条 Flag、`occurrence` 更大的一行（有就是它中间不挡过、又挡上了，那一次有自己的通知）。不拿 `blocking_since` 的时间去比。
- `router_stopped`：`routerNeedsUser` 还是真，而且 `router_reason.entry` 还是这条通知的 `ref`。
- `reply`：Coordinator 还 `open` 就成立；`why` 是 `settled` 的另外要这条回复之后没有新的 batch（有了就是事情又动起来了）。
- 另有期限：`reply` 是 1 小时，别的是 24 小时，从记下算起。

Server 的投递（`apps/server/src/domain/coordinator-notices.ts`，Coordinator 的通知只有它一个调度者）：

1. 包的 `onChange` 清单里有新的通知，或者 `tick` 扫到还没了结的通知（Server 重启之后靠它；它按通知的表扫，不看 Coordinator 是不是 `ended`）。
2. 先 `check`。不成立了、过期了：把这条通知了结，写明原因，没发完的不再发。
3. 第一次处理这条通知时，给这时每个有效的 Web Push 订阅各建一行投递（通知的 ID、订阅的 ID、订阅的授权 `revision`）。一个订阅都没有：了结。之后才加的订阅不补。
4. 对每一行还没了结的投递：在一个事务里认领（只有没被认领、或者认领过期了的才认领得到；认领 60 秒过期），提交，再调 `PushService` 新加的 `sendCoordinator(订阅, 内容)`。它只对这一个订阅发一次，不用 `PushService` 自己那个 30 秒后的重试，并且把结果交回来：`sent`、`skipped`、`rejected`、`retryable` 四种之一，带着状态码。现有的 `Delivery` 只有成没成和 `gone`，分不出后三种。推送服务说 404、410 时照现有的做法删掉订阅，算 `skipped`。这一次发送也登记进 `PushService` 等着收尾的那一组，`close()` 等它。
5. 按结果记账：

   | 结果 | 这一行 |
   |---|---|
   | 推送服务收下了 | 了结，`sent` |
   | 订阅不存在了（404、410）、被撤了、授权的 `revision` 变了 | 了结，`skipped` |
   | 推送服务明确拒绝（别的 4xx） | 了结，`rejected` |
   | 没有状态码、超时、429、5xx | 留着，记下一次再试的时间：30 秒、2 分钟、10 分钟，之后每 30 分钟，直到通知不成立或者过期 |

   记账只在这一行还是自己认领的那一次时才写（比对认领时写下的 `claimed_until`）：一次拖过了 60 秒才回来的发送，这一行可能已经被另一次认领并且记成了 `sent`，不能被它改回去再发。

6. 每一行都了结了，这条通知了结：至少一行是 `sent` 记 `delivered`，一行都没发成（都是 `skipped`、`rejected`）记 `no_targets`。

做不到恰好一次：推送服务收下了、结果还没记上 Server 就退出，重启后认领过期，会再发一次；超时也分不清是没送到还是回执丢了。所以承诺是「落一次、尽力投递、可能重复」，重复的靠展示那一侧去掉：

- 同一件事的两条（包括 Question 的各次再通知）用同一个 `topic`：`pushTopic(scope, hostId, "crd:" + Coordinator 的 ID + ":" + event + ":" + ref)`。推送服务里还没送到的那一条被新的替换。
- 已经显示出来的靠 `tag`。service worker 给 `coordinator` 这一种通知的 `tag` 用同一串（带着 host 的 ID，两台主机的不会互相替换），组成照 `push-notice.ts` 里 herdr 那一种。
- service worker 对每一条推送都显示一次，后到的按 `tag` 替换先到的，不比 `occurrence`。迟到的旧的一条换掉新的，差别只是 Question 那句「等了多久」旧一点；为了它跳过显示的话，Safari 攒够几次不显示的推送就会吊销这个订阅（`push-notice.ts` 里写着这条）。`occurrence` 留在内容里，给第 12 期写文字用。

内容（加进 `PushNoticeContent`，`kind` 是 `coordinator`）：`noticeId`、`coordinator`（`id`、`title`）、`event`、`ref`、`occurrence`、`text`；`question` 另带替谁问的、等了几分钟（第一次是空）、提它的那条 entry 的 `seq`；`reply` 另带 `why`（`answer`、`settled`），给第 12 期写文字用。截短按序列化之后的字节数、对着最长的那种信封（托管的）算：`title` 最多留 80 个字，再不够就截 `text`，截在字符的边界上；ID 都不截；`text` 是空也要装得下。

内容里没有路径。第 12 期在 `notice-intent.ts` 的白名单里加目标时，这些 ID 够拼出去处：Question 是 Coordinator 加提它的那条 entry 的 `seq`；Flag 是 Coordinator 加短 ID（开左栏的那一条）；`reply` 和 `router_stopped` 是 Coordinator 加 `seq`。点开时那件事已经了结了、Coordinator 已经 `ended` 了，照样跳到那一处。真机上显示成什么样、点了跳到哪，归第 12 期验。

**鉴权和托管**。所有接口只认带 cookie 的登录，和第 7 期一样，不进命令行客户端的白名单。推送走现有的通道，经隧道时不占新的名额；新的路由不用在隧道那边登记，中转和 `TUNNEL_VERSION` 不动，版本闸门照旧。订阅的 ID 都在路径的 query 里，受 4096 字节的限制，所以 `coordinatorId` 限 8 个。

被否决的：

- 给 Coordinator 开一条自己的 SSE 路由：一条隧道只有两个 SSE 名额，现有的通道占一个；还要改版本闸门和隧道两端的计数。
- 给事件加序号、断线后按序号补发：要在 Server 上存事件的历史。`rev` 加重读已经让页面收敛。
- 在库里给每个 Coordinator 存一个版本号、每次写入加一：现算的东西（Worker 的 state）变的时候 Coordinator 包没有写入，要另找地方加；读的先后本来就是全序的，取一个数就够。
- 不重连就换订阅（给连接一个 ID，另发一个请求改它的过滤）：省掉重连，但要给现有的通道加一套按连接寻址的东西，Issue 的会话现在也是换一次重连一次。先把重连之后要读的量限住，第 13 期看实际。
- 每个 component 的每一条各一种事件（`coordinator.task.updated` 之类）：七八种事件、七八段合并的代码，换来的只是省一点流量。
- entry 不带归属，batch 的清单随页返回、正在变的放在 `router` 里（这份 spec 的上一版）：一页全是工具调用时拼不出块；断线期间处理完的旧块，重连后「往后取」补不回来；没送出的话在旧页上会变回普通的气泡。
- 重连之后把手上的 Thread 全部重读：换一次订阅就重读几百条。有 `stableSeq` 之后平时只读末尾的一页。
- 「哪一部分变了」由每个写入函数自己记，靠一条把故事走一遍的测试查漏：它只查得到走到了、而且值真的变了的路径。改成按表声明，漏不掉。
- 有人订阅着这个 Coordinator 就不发通知：后台开着的页面、锁着屏的手机、试验台的 `stream` 都会把通知吞掉；换订阅重连的那一下又会多发。
- 通知的一行上只记「发了没有」：两个订阅一个成功一个失败时，重试会再打给成功的那个。
- 通知不落库、提交之后直接发：dev 的 Server 一改代码就重启，「Router 停下了」这样的通知丢了没有第二次。
- 「等你处理」单独一个接口和一种事件：它就是各个汇总里那几项的并集。
- Worker 的 item 另开一组带 Coordinator 和 Worker 名字的读接口：Web 的时间线、往回翻、工具详情都按会话 ID 调现有的两条，另开一组就要给它们各写一份。

### 数据变动

Coordinator 包（迁移由 Server 生成，第 3 期的差异检查会比到）：

- 新表 `crd_read_marks`：`coordinator_id`、`user`（host 给的字符串，Server 给的是登录用户的 ID）、`seq`、`updated_at`。前两列是主键。
- `crd_notices`（第 9 期建的：`id`、`coordinator_id`、`event`、`ref`、`occurrence`、`payload`、`created_at`）加两列：`settled_at`、`settled_as`（空、`delivered`、`obsolete`、`expired`、`no_targets`）。`event` 多两种取值：`reply`、`flag`。
- `crd_flags` 的 `blocking_since`（这一次从什么时候开始挡路）和 `crd_tasks`、`crd_flags`、`crd_decisions` 的 `created_entry`（建它的那条 entry 的 `seq`）是第 5、6 期建表时就有的，这一期只读它们。

Server 的一张新表（`apps/server/src/db/schema.ts`）：

- `coordinator_notice_deliveries`：`notice_id`、`subscription_id`、`revision`、`state`（`pending`、`sent`、`skipped`、`rejected`）、`attempts`、`next_attempt_at`、`claimed_until`、`last_status`、`settled_at`。前两列是主键。不设指向订阅表的外键：订阅被删了，它的投递行留着当记录。通知了结超过 7 天的，`tick` 调包的 `notices.purge(cutoff)` 删掉通知（包自己删自己的表，经 `store.ts`），Server 再删它们的投递行。

这一期靠着前面各期的这些，不自己做：

| 哪一期 | 靠它的什么 |
|---|---|
| 第 3 期 | item 的整数 ID 和它属于第几个回合；`items`、`item(…, { detail })`；`onChange` 把新建的和改了的 item 分开报；会话行上正在做的那一步和它从什么时候开始（`activity_since`） |
| 第 5 期 | `src/store.ts`：对 `crd_` 表的写都经过它。entry 的 `seq` 在事务里取（最大的加一），提交了的没有空号；`in_batch`、`by_batch`、`by_attempt` 只填一次；batch 到了 `done` 不再变；每次尝试记着用的是哪条 Router 会话（和上一次不是同一条就是换了）；`router_reason` 里有记下这次错误的那条 entry 的 `seq`；entry 上「产生它的会话和回合」和「它作为输入进了哪条会话」是分开的两组列，前一组不改 |
| 第 6 期 | Worker 的 state 连同原因一起给（在等什么、出了什么错）；`worker.turn_end` 的 `content` 里有 git 的事实、第几条会话、第几个回合 |
| 第 9 期 | `crd_notices` 和 `record`；`held`、`held_detail`；内置工具调用的 entry 上带会话 ID 和 item 的 ID，它的回合号是 item 自己的；`pendingForRouter`；Router 会话的 `last_turn`；`crd_coordinators.ended_at`；已经进了 batch 的 entry 不再标 `dropped` |
| 第 10 期 | 全貌里已经加的几样（`stalled` 和哪道线、提醒、换会话的要求、缓存几点过期、`final`、自动试过几次）搬进这里的各个部分；「Router 是不是要人来管」（对 `ended` 的 Coordinator 是假）「这个 Worker 下一条输入会不会进新会话、为什么」两个函数；`crd_worker_sessions.ended_reason` |

`packages/http`：

- `src/coordinators.ts`：汇总、全貌、各个部分、entry（不变的一半和 `placement`）、块的摘要、Thread 的一页、Worker 的回合、已读的请求和返回。第 7 期的类型里「全貌」「entry」「batch」改形状。
- `src/stream.ts`：`PushEvent` 加三种；`ready` 加订阅的两组 ID。
- `src/push.ts`：`PushNoticeContent` 加 `coordinator`。

`API_VERSION` 在 11a 加一次（`coordinators.ts`、`stream.ts`），11b 再加一次（`push.ts`）。`packages/connection/fixtures/push.ts` 加样例：四种 `event` 各一条，本机的和托管的信封各一份，另加一条顶着长度上限的。信封不改。

### 逻辑变动

**`packages/coordinator`**

| 文件 | 内容 |
|---|---|
| `src/store.ts` | 第 5 期的那一层上加一个钩子：每次写表，按 `changes.ts` 的声明记下动了什么。遇到没声明的表报错 |
| `src/changes.ts`（新） | 表到部分的那张声明；一次事务里攒下的清单；`onChange(fn)`；提交之后交出去 |
| `src/reads.ts` | `summary(id)`、`summaries()`、`part(id, name)`、`detail(id)`、`threadPage(id, query)`、`entries(id, seqs)`、`block(id, n)`、`stableSeq(id)`、`workerTurns(id, name, query)`、`ownerOfSession(sessionId)`（是哪个 Coordinator 的 Router 或哪个 Worker）。第 5、6 期的读取函数原来就在这个文件里（`ownerOfSession` 是第 6 期的），这一期加其余的。它们不取 `rev`，那是 host 的事 |
| `src/read-marks.ts`（新） | 读和写上次看到哪 |
| `src/notices.ts` | 第 9 期的 `record` 之外加：`check(id)`、`open()`（还没了结的）、`settle(id, as)`、`purge(cutoff)` |
| `src/control/delivery.ts`、`src/components/flags.ts` | 记 `reply`、`flag` 两种通知 |
| `src/schema.ts` | 一张新表和上面的几列 |

host interface 不加东西：包不调 host 发通知，host 从 `onChange` 和 `tick` 里自己取。

**`apps/server`**

- `src/domain/coordinators.ts`：
  - `rev` 的计数；读接口和发布都经过「读一份、取一个数」的同一个函数。
  - 把包的 `onChange` 清单变成事件：读值、比摘要、发布；先部分、再 Thread、最后汇总。
  - 把会话包的 `onChange` 接过来：是 Coordinator 的会话的，item 的变化变成 `session.item.*`，会话行的变化标 `workerStates` 或 `router` 和汇总。
  - `tick` 里给有人订阅着的 Coordinator 标 `workerStates`、`router`。
  - 500 毫秒的合并；事件的大小上界。
- `src/domain/coordinator-notices.ts`（新）：通知的调度和记账。
- 「哪些 Coordinator、哪些会话有人订阅着」记在 `coordinators.ts` 的一张计数表上，`/api/stream` 的连接建立和断开时加减（只用来决定读不读各个部分、读不读 item，和通知无关）。不放进 `src/relay/streams.ts`：那里管的是登录被撤销时关连接。
- `src/http/app.ts`：`/api/stream` 读 `coordinatorId`，两条独立的过滤，`ready` 带回订阅；上面那张表里新的和改的路由；会话的两条读路由按 `owns` 分流。`src/http/schemas.ts`、`src/http/api-contract.ts`：见「契约和发布」。
- `src/domain/push.ts`：`sendCoordinator`（对一个订阅发一次、返回结果）、它的 `topic`、按最长信封截短。现有四种通知的发送不动。
- `src/db/schema.ts` 和迁移。

**`apps/web`**：不做界面，只做四处：

- `src/lib/coordinator/parts-cache.ts`、`thread-cache.ts`（新）：「页面怎么用这些」的两个纯函数模块，不引用 React 和 `sync.ts`。
- `src/lib/sync.ts`：`reads` 按会话分开。
- `src/storybook/fake-server/`：FakeServer 认得 `PushEvent` 新加的三种（类型上要全）。`stage.ts` 里发 `ready` 的那一处是用类型断言写的，`ready` 改了形状它不报错，要手动补上两组 ID。
- `src/lib/push-notice.ts`、`sw/handlers.ts`：`coordinator` 这种 `kind` 先落到通用文字的那一支，但 `tag` 按上面的规则给；每条推送照旧都显示。第 12 期换成真的文字和跳转。

**`apps/e2e`**：试验台按新的形状改：`new`、`show`（各次尝试从 `blocks/:n` 读）、`watch`（用全貌和 Thread 的 `after`），和每个解析全貌或 entry 的命令；加一个 `stream` 命令，连上推送、订阅一个 Coordinator，把收到的事件一行一行印出来。`test/tunnel.test.ts` 里加验收标准 9 的那一条。

### 契约和发布

- `API_VERSION` 加两次，11a、11b 各在收尾时加。指纹只能追加、不能重录已经提交的版本（`packages/connection/AGENTS.md`），记了之后再改形状就得再加一次，所以每一步都是全部写完才记。
- `api-contract.ts` 要登记的：每条字面的路由和它的参数、schema、每个状态码；新的错误码（`entry_not_found`）；`/api/stream` 的两类订阅、各自过滤哪些事件、`coordinatorId` 的上限、`ready` 的新字段；三种事件和 `part` 的取值；`rev` 的含义和只在一次连接里可比；Thread 分页的规则；已读位置的规则；通知的内容、`topic` 和 `tag` 的组成、可能重复；会话的两条读路由认 `as_…`、它的鉴权和 404；`…/workers/:name/items` 返回里多的会话 ID；`/api/stream` 路由上新读的 `coordinatorId`（清单和路由的比对会查到它）。
- 提交的顺序照第 7 期：`packages/http` 的类型先单独提交，再提交路由、清单、`API_VERSION` 和指纹的记录。中间那个提交单独过不了指纹检查：开发途中在各个包的目录里跑自己的测试，根目录的 `pnpm test --changed` 等这一步收尾、加了版本之后再跑。两个提交一起合进可以发布的分支。
- 主机和托管 Web 一起发；旧的开着的页面走正常的版本提示。

### 实施步骤

每步先写测试。分两步合入，各自过 `pnpm test --changed`、各加一次 `API_VERSION`，做法和第 9、10 期一样（D236、D241）。

**11a：读的模型、推送和收敛**

- [ ] 拿 `ui/` 里几个真实的形状写成样例数据：一页全是工具调用的、跨页的块、没送出的话、end 截断的块、换过会话的 Worker、`stray` 的回合。期望值手写
- [ ] `packages/http` 的类型（`coordinators.ts`、`stream.ts`）；单独提交
- [ ] 读取：汇总、各个部分（`workers` 和 `workerStates` 分开）、全貌、entry 和它的归属、块的摘要、`stableSeq`（`stray` 的回合不卡住它）、Thread 的一页（`after`、`before`、`around` 的每条边界）、单条、Worker 的回合
- [ ] 上次看到哪：表、迁移（先读 `apps/server/AGENTS.md`「迁移」）、边界、同时写
- [ ] 会话的两条读路由认 `as_…`；鉴权；不认识的会话是 404
- [ ] 读接口的路由（先不加版本）；试验台的 `show`、`watch` 改过来，第 7 期「真实的一圈」走通
- [ ] `changes.ts`：表到部分的声明；`store.ts` 上的钩子（一条语句改几条 entry 时每条的 `seq` 都拿到）；清单；没声明的表报错
- [ ] Server：`rev`；清单变成事件；会话包的变化接过来；`tick` 标时间；先比再发；合并（定时是注入的）；大小上界和 `stale`；订阅的两条过滤、计数和 `ready`
- [ ] Web 的两个纯函数模块和它们的测试（代次、空的末尾段、`stale`、汇总逐个合）；`reads` 按会话分开；FakeServer
- [ ] `schemas.ts`、`api-contract.ts`，加 `API_VERSION`，`pnpm api:contract --record --base HEAD`
- [ ] 试验台的 `stream`；`tunnel.test.ts` 里验收标准 9 的那一条
- [ ] 文档：`kb/docs/server-api.md`（接口、「推送」的表）、`kb/docs/server-internals.md`（`rev`、变化怎么变成事件）、`kb/docs/glossary.md`

**11b：通知**

- [x] `packages/http` 的 `PushNoticeContent`、`packages/connection` 的样例；单独提交
- [x] `crd_notices` 的两列；`reply`、`flag` 两种的 `record` 和它们的每条条件；`check`（先看 Coordinator 还 `open`，再四种）；`purge`；表里攒着的旧行第一次扫到时怎么了结
- [x] Server 的投递表、调度、认领、记账（只记自己认领的那一次）、过期；`sendCoordinator` 的四种结果、`topic`、截短；harness 的 `crash()`
- [x] `push-notice.ts` 和 service worker 的那一处
- [x] `api-contract.ts`，加 `API_VERSION`，记指纹
- [x] 文档：`kb/docs/server-api.md`「通知的内容」、`kb/docs/server-internals.md`（通知的调度）
- [ ] 验收标准 10 在 `pnpm stack` 上走一遍

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 1 | Server 的测试，`apps/server/test/support/` 的 harness 和 `stream.ts`：真的开四条 HTTP 推送连接，假 Dispatcher 扮 Router 和 Worker。「没有收到」用一个确定的末尾标记界定（最后做一件所有连接都收得到的事），不靠等一会儿。合并的那一条：手动触发那一次定时的发送之后再比（定时是注入的）。观察的那条连接用一个最小的累加器（按 `rev` 留新的、entry 按 `seq`），期望值直接读库手拼 |
| 2 | 分两处。Server 的测试守 Server 这一半的保证：`rev` 和读的先后一致（扣住一个读的返回、中间插一次写、比两份的 `rev`）；页是连续的；`stableSeq` 只增。Web 的测试守页面那一半：两个纯函数模块对着一个模型（一个 Thread 加一串随机的写、任意晚到的读结果、任意位置的断线和重连），固定种子，最后手上的和模型一样。四个具体的反例各写成一条例子 |
| 3 | 包的测试，用第一步的样例数据；分页另用固定种子：任意的 Thread、任意的翻页次序，翻完不重不漏 |
| 4 | 包的测试：每个条件一条成立的、一条不成立的，包括和 `tick` 同一刻的回答、取消、end |
| 5 | Server 的测试：真的 `PushService`、受控的发送函数、可注入的时钟；用同一个临时库文件起两次 Server。崩溃用显式的故障点模拟：harness 加一个 `crash()`，停掉这个实例的定时器、关掉 HTTP 和库的句柄、不等在途的发送，并把它从 `afterEach` 的清理里摘掉（现在每个实例的 `close()` 都登记在那里；旧实例不摘掉，它的定时器和在途的发送会和新实例抢同一个库文件）。在「发送函数返回之后、记账之前」调它。样例的信封对着真的截短函数过一遍 |
| 6、7 | Server 的测试。两个登录属于同一个用户。期望值手写 |
| 8 | Server 的测试：同一个假 Dispatcher 上一个 Worker 的两条会话，造出 ID 相同的 item |
| 9 | `pnpm test:hosted --changed`（这一期动了推送的通道和 Web Push，`apps/e2e/src/hosted-changes.ts` 会要它跑）；另在 `apps/e2e/test/tunnel.test.ts` 里加一条：用那里的隧道客户端经中转订阅一个 Coordinator 和一条会话、换订阅、断开重连。只是本机的试验台连上 `stream` 不算；浏览器里的归第 12 期 |
| 10 | `pnpm test --changed`、`pnpm typecheck`；stack 上用试验台把第 7 期的「真实的一圈」、第 9 期的附件、回答、end 和 reopen、第 10 期的换会话和重试各走一遍，同时开着 `stream` |

**11b 的走查（2026-12-14，ki-p7）**：独立的 `pnpm stack`（`--coordinator-limits '{"questionRemindMs":60000}'`），Router 用 Sonnet，没有用 dev 和 live。Server 的 Web Push 经 e2e 的 `PushSink`（`apps/e2e/src/hosted/push-hook.ts`，只在 Server 进程里加载）收下，两个订阅。按 `kb/docs/verification-steps.md` 走了「Coordinator 的时钟」的 **X3 Question 的再通知**，另加三处：`stack server kill` / `start` 之后已了结的通知不再发；回答之后 Router 的回复发一条 `reply`（`why: answer`）、Question 不再提醒；浏览器里从 Question 通知的入口到那一组的回答卡，Home 回到 Coordinator 所在项目的 Deck。C0、C1–C7 和 X1、X2、X4、X5 没走：这一步没改会话、Dispatcher 和时钟。证据在 `tmp/2026-12-14-known-issues/ki-p7/walk/`。

**变化有没有漏**靠三层：

1. 结构上：写表只能经过 `store.ts`。一条测试扫 `packages/coordinator/src/`，别处出现对 `crd_` 表的 `insert`、`update`、`delete` 就失败；`store.ts` 遇到没声明的表报错。
2. 一串固定种子的随机命令（说话、Router 的各种工具、Worker 的回合、回答、归档、end、reopen、会话包那边的事件、拨时钟），每一步之后比：只靠推送攒出来的那一份，和直接读出来的。里面有跨包的写、savepoint 里回滚、外层回滚。
3. 没有人订阅时的汇总：同一串命令，比没订阅的连接攒出来的汇总。

第 2 层查不到「从来没走到的入口」，那由第 1 层兜着；第 1 层查不到「声明里少标了一个部分」，那由第 2 层兜着。

合进 master 之后发布要连托管 Web 一起发。

### 风险与待定

- **`rev` 是 Server 内存里的读序号，它成立靠三个前提**：
  - 读库是同步的（`node:sqlite` 的 `DatabaseSync`）：「读一份、取一个数」中间没有别的写插得进来，所以数大的一定读得不早。哪天读变成异步的（换了驱动、读里有 `await`），取数和读之间能插进一次写，旧值就可能带着大的数。
  - 给页面的值都出自同一个 Server 进程。有了第二个进程（另起一个只读的、把推送拆出去），两边各数各的，比不了。
  - 只在同一次推送连接里比。Server 重启后计数从头来，页面在每次 `ready` 之后清掉记着的数、跨了重连的读结果按代次丢掉重读。页面漏做其中一样，重启之后新的值会被手上旧的大数挡住，一直不更新。
  
  这三样破掉任何一样，都要换成存在库里的版本（每个 Coordinator 一列，写入和现算的变化都要加）。读接口和发布都只经过 `coordinators.ts` 里那一个函数取数，换的时候改一处。
- **各个部分「按表声明」靠第 5 期的 `store.ts` 是唯一的写入口**。绕过它直接写表的代码，页面不会刷新；那条扫源码的测试守着。
- **这一期上线时 `crd_notices` 里有攒下的行**：靠期限和 `check` 挡住过时的，见「通知」。第一次启动会集中发出还成立的那几条，最多是每个 Coordinator 一条 Router 停下了、每个还开着的 Question 一条。
- **归属「只填一次」是第 5、9 期的保证**，`stableSeq` 和重连之后只读末尾都靠它。第 9 期「已经进了 batch 的 entry 不再标 `dropped`」、第 5 期「产生它的会话写了不改」也是它靠着的。哪一期让归属能改第二次，这里要跟着改。
- **换订阅就重连**没有去掉，只是限住了重连之后读的量。在两个 Worker 之间来回点的代价是每次一份全貌加两三个小的读；第 13 期看实际，不行再做不重连的换订阅。经隧道时连着快点几个 Worker，旧的那条 SSE 的取消还没到主机、新的已经来了，可能撞上一条隧道两个 SSE 的名额，`PushStream` 要等 5 秒才重试。Issue 的会话现在也是这样；第 12 期让刚看过的会话多订阅一会儿能避开大半。
- **每加一次 `API_VERSION`，所有打开的页面都要重载**。这一期加两次（11a、11b）；第 12 期做界面时发现接口要改，攒着一起加。
- **`workerStates` 这一部分推得勤**：有 Worker 在工作时每 500 毫秒一份，二十个 Worker 大约十 KiB，只发给订阅着的连接。带着会话清单的那一半已经拆在 `workers` 里，很少发。第 13 期看流量，还嫌多再改成只发变了的那几个 Worker。
- **`tasks`、`decisions`、`questions` 整个列表推**。做上几周的 Coordinator 才会顶到 256 KiB，那时自动退成「提示加重读」，不会断连接；真成了常态再拆成分页。
- **通知可能重复**：只在 Server 恰好在两步之间退出、或者推送服务超时的时候。同一件事的两条在手机上互相替换，用户多半看不出。
- **两期之间的通知是通用文字**。试验台连的实例如果有真实的 Web Push 订阅（比如拿 dev 的 Server 走查），手机会收到几条只写着通用文字的通知。可以接受；嫌吵就在走查的环境里不订阅通知。
- **投递的目标在第一次处理时定死**：之后才订阅通知的浏览器收不到这一条。等久了的 Question 有再通知兜着。
- **真机上的替换和跳转没有在这一期验**：`topic` 和 `tag` 这一期只验到数据层，归第 12 期。
- **Thread 很长时第一页怎么取**由 `around` 解决；跳到很久以前的某一条（通知点进来、点一个短 ID）也用它。
