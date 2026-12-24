---
created: 2026-11-04
updated: 2026-12-23
tags:
  - web
  - notifications
  - push
  - service-worker
---

# 通知：Vibench 怎么提醒人

给想知道 Vibench 什么时候提醒人、通知里显示什么、点开去哪的人。接口见 `kb/docs/server-api.md`「Web Push 通知」；它和页面取数据用的推送通道（`kb/docs/server-api.md`「推送」）是两回事。

## 两条通道

| 页面的情况 | 怎么提醒 |
|---|---|
| Workbench 开着 | 标签页标题上的数字；页面在后台时弹系统通知 |
| 页面关着，或开着别的页面 | Web Push，要在账号页开启 |

## Workbench 开着的时候

- **标签页标题**写着有几个 Issue 在等你，按全部卡片数，不只是当前 Tab。选中 Issue 后为 `(3) #12 标题 · Vibench`，没有关注数时省略前缀，离开恢复；Issue 页为 `#12 标题 · Vibench`。
- **系统通知**：新开始等你的 Issue，只在页面在后台或没有焦点、而且用户允许了通知时弹。标题是「项目 / #N Issue 标题」，正文是原因。每次等待只通知一次，弹不出来就算了，不重试。
- **「等你合并」不通知**：worktree Issue 确认通过或完成后进 To Merge 出的这一条（`merge_ready`），是你自己刚点出来的，不弹系统通知，Server 也不为它发 Web Push。它照样算在标题的数字里、在「轮到你」里；这次等待记作已经看过，之后同一个 Issue 的合并结果（合并没有完成、合并后验证没通过、已合并还有项目要你确认）照常提醒。
- 权限在 Workbench 里第一次点按时请求一次；浏览器没有这个功能或者被拒绝，就什么都不做。
- 点通知回到这个窗口，打开 Workbench 等你的那个 Tab 里的这个 Issue。
- 在 Workbench 里换 Issue、换 Tab、打开 plan 都不会重新开始计算。离开 Workbench 才丢掉记下的状态，同时还原标题、关掉它弹出的通知。

Web Push 的 attention 通知标题是 `#N 标题`，序号来自主机的 notice；旧 API 版本的信封按版本门禁处理。

## Web Push

### 开启

账号页通行密钥下面是「通知」一段，按这台浏览器的情况显示五种状态之一，从上往下先符合的算：

| 状态 | 显示 |
|---|---|
| 地址不是安全上下文（局域网入口的 `http://IP`） | 这个地址不是 HTTPS，浏览器不让开通知，要在手机上收通知请用托管网页 |
| iPhone 上的网页 | 先添加到主屏幕，从主屏幕打开才能收通知 |
| 浏览器不支持 | 这个浏览器收不到通知 |
| 拒绝过 | 到系统设置里允许，然后回来（回到前台时重新判断） |
| 可以 | 本机的订阅在 Server 的列表里是「本机已开启」，不在是「还没开启」 |

- 已开启的设备列表在哪种状态下都显示，这样手机丢了也能在别处把它移除。每一行写着是「托管网页」还是「Mac 的网址」；停发的写「已停发」，要在那台设备上重新开启。
- **开启要在用户的点按里做**，系统这时才会问权限。浏览器留着用别的公钥做的订阅时先退订；退订不了就说「没能开启这台主机的通知」，不说已开启。成功后把订阅和设备名交给 Server，再告诉 service worker 通知开着，再读一次列表。
- 用户没允许时：拒绝了就换成「拒绝过」的说明；还没决定就说一句可以再点。
- 新建订阅是敏感操作，托管页面上可能要先补验（`kb/docs/web/login.md`「敏感操作前的补验」）。
- 「在本机关闭」和在列表里移除本机，都先告诉 service worker 关了、在本机退订，再让 Server 删掉。浏览器退订不了单独说「这个浏览器的订阅没能取消」，不和 Server 的结果混在一起。
- 可以发一条测试通知；发送失败时列表上显示失败的时间。

### 以 Server 的列表为准

页面打开后，拿本机的订阅和 Server 的列表核对一次：

| 本机的订阅 | 做什么 |
|---|---|
| 不在列表里，或者是别的公钥做的 | 在本机退订，断开主机时留下的清理标记一并清掉；退订不了而又有标记时，说明之前那台主机的订阅还没清掉，可以再试 |
| 在列表里，但已停发 | 在本机退订、移除那一行，请用户重新开启 |
| 在列表里，还在发 | 把订阅再交一次，告诉 service worker 通知开着 |

不在每次打开时自动重新订阅：那样会悄悄撤销用户在别的设备上做的移除。这次核对不补验，被要求补验只当没交上。

## 通知里显示什么

每条推送带着接口版本、来自哪台主机和要说的事。service worker 每次收到推送、每次被点开，都重新读**这个页面的通知归属**：本机页面只认本机入口的通知；托管页面读配对旁边的一份公开记录（配对了哪台主机、通知开着没有），不读登录。

| 情况 | 显示 |
|---|---|
| 版本相同、属于这台主机、通知开着 | 具体内容，说法和 Workbench 卡片上的原因一样 |
| 来自别的主机（或这台主机已经断开） | 「这条通知来自之前的主机」 |
| 通知关了、版本不同、读不出归属、读不懂 | 「Vibench 有新的待处理事项」 |

- 同一台主机同一个 Issue 的通知互相替换，两台主机上同一个 Issue ID 的通知分开；来自之前主机的通知共用一个，互相替换。开启、测试的通知和「Vibench 有新的待处理事项」各是各的，不替换。
- 页面用到的文字在 service worker 里也要能算，所以拼通知的那部分代码不能碰 DOM（`apps/web/AGENTS.md`）。

待确认的通知用 Server 给的 `confirmCount` 写「还有 N 项要你确认」；开发完成的通知写「开发完成，等你看」。普通 Issue 卡片没有数量时不编造 0 项。主页面和 service worker 共享这套文字。

提问、请你审阅和回复由 Server 先等 5 秒。你在这个 Coordinator 里前一分钟有过操作，最多等到通知后 60 秒。期间你在前台有焦点的工作页操作、发言或答题就不推，已弹出的不收回。只开着页面、自动滚动、已读位置前进、在别处操作都不算。未答题从最后一次操作起再等当前间隔。再通知、阻塞 Flag 和 Router 停下不等这几秒。

Coordinator 的通知（`lib/push-notice.ts` 的 `coordinatorDisplay`）标题是「〈Coordinator 的标题，没有就是「新的 Coordinator」〉 · 〈什么事〉」：

| 事 | 标题后半 | 正文 | 点开去 |
|---|---|---|---|
| 一组 Question | 「有问题等你回答」，几题时「N 个问题等你回答」 | 第一题，替 Worker 问的写「〈Worker〉 问：…」 | 那一组（`?question=n`）：桌面是工作页上展开的回答卡；手机直接打开答题层，首次进入停在这一组的第一道待答题，有草稿时可恢复到上次的题目或核对页 |
| 请你审阅文件（`review`，一次请求一条） | 「请你审阅 N 个文件」 | 第一个文件的标题，几个时后面写「，另有 N 个文件」。另起一行「要你看：…」，Worker 没写就没有 | 那一次请你看的文件（`?request=<seq>`）：查看器，停在第一个还没处理的 |
| 再通知（`question_reminder`） | 全部待答题共「N 个问题等你回答」，只有一题时「有问题等你回答」 | 最早仍待答的一组里第一道待答题，替 Worker 问的写「〈Worker〉 问：…」。另起一行「最久的已经等了 N 分钟」，只有一题时「已经等了 N 分钟」。有文件在等时合成一条：标题「N 个文件和 M 个问题还在等你」或「N 个文件还在等你审阅」，正文「最久的已经等了 N 分钟：〈文件标题或那道题〉」。搁置的文件不算 | 最早仍待答的那一组（`?question=n`，n 是这组首题的编号），最久的是文件时是那一次请求（`?request=<seq>`） |
| Router 的回复（这一回合里也提了问题的不记，只有问题那一条；这组问题在发出前都被取消了的话，两条都不发） | 「Coordinator 回复了你」，回完事情都停下来了是「Coordinator 回复了，事情都停下来了」 | 回复的开头 | 工作页（`?reply=<seq>`）：手机滚到那条回复；桌面还不认这个参数，停在末尾 |
| Worker 回复你在会话里说的话（无论是否接管，无输入的自动续跑不算） | 「〈Worker〉 回复了你」 | 回复的开头 | 工作页上那个 Worker 的会话（`?worker=`） |
| 挡住进展的 Flag | 「F1 挡住了进展」 | Flag 的标题 | 那个 Flag（`?flag=n`）：桌面打开它的详情弹窗；手机没有左栏，工作页底部出现它的卡（标题、影响、已阻塞多久，看现场、直达 Flag 文字里提到的 Worker，或「全部 Worker」，见 `data.md`「Coordinator 页面」） |
| Router 停下要人管 | 「Coordinator 停下了，要你处理」，在等额度是「Coordinator 在等额度，要你处理」 | 错误的第一行，没有就是「打开看看怎么继续」 | Router 停下的地方（`?focus=router`） |

首次提问和其他事件的 tag 为 `vibench:<主机>:crd:<Coordinator ID>:<event>:<ref>`。再通知用 `vibench:<主机>:crd:<Coordinator ID>:question_reminder`，即使换组也替换上一条再通知并重新响，保留每组的首次通知。Coordinator ID、`ref`、Worker 名字的形状不对就当读不懂，显示「Vibench 有新的待处理事项」。从通知进到工作页之后回去：桌面点 Home 回到这个 Coordinator 所在项目的 Deck（没有从 Deck 带来的来源时用工作页读到的项目，Deck 第 22 条只管桌面）；手机（窄于 768 像素）没有 Home，左上角的返回（「回待办首页」）去 Coordinator 首页 `/`，那里是所有 Coordinator 的「等你处理」和列表，不是项目。

### 点开去哪

- Issue 打开 `/v1/issues/:id`，herdr 打开 `/v1/herdr/:device/:pane`，Coordinator 打开 `/coordinators/:id`。升级前已经显示的通知也认原来的 Issue 和 herdr 路径。版本 117 留下的这三类通知只提取经过校验的目标，重新生成当前版本的入口。主机和订阅归属照常检查。
- 点开打开本站的一个通知入口，带着主机、版本和 Issue（开启和测试的通知带的是账号页，Coordinator 的通知带 `coordinator=<ID>` 和至多一个位置：`question`、`request`、`flag`、`reply`、`focus=router` 或 `worker`）。入口只表示想去哪，不带秘密，也不改配对。
- 入口和别的页面一样先过隧道、版本和登录，然后再核对一次主机和版本：来自别的主机的只显示「这条通知来自之前的主机」，不会打开现在这台主机上同一个 ID 的 Issue。没登录时登录之后回到这个入口。
- 已经开着本站的窗口时，先告诉那个窗口再聚焦它；窗口重新读通知归属，和自己的配对对得上才去入口。
- 没有配对的托管页面被旧通知打开时，地址清回首页，「连接你的 Mac」上说明这条通知来自之前的主机。

## service worker 和主屏幕 App

- service worker 做三件事：显示和点开通知，托管页面的下载（`kb/docs/web/hosted.md`「文件的预览和下载」），以及托管构建的离线外壳（同一文档「构建产物」）。本机构建的 worker 不缓存任何东西，发版之后打开就是新页面；托管构建的 worker 存着当前构建的页面，发版之后在后台装好新版本，下一次打开才是新页面。
- 可以添加到主屏幕，作为独立的 App 打开，名字是 Vibench；iPhone 上只有这样才能收 Web Push。

## 代码在哪

- Workbench 的标题和系统通知：`apps/web/src/features/workbench/use-attention-alerts.ts`，候选来自 `apps/web/src/lib/attention.ts`。
- 账号页的通知：`apps/web/src/features/account/NotificationSection.tsx`；浏览器一侧只经过 `apps/web/src/app/runtime.ts` 的 `push`；四种状态、对账和设备名在 `apps/web/src/lib/push-support.ts`，浏览器订阅的封装在 `apps/web/src/lib/push-client.ts`。
- 显示和点开：`apps/web/src/lib/push-notice.ts`（归属、说法、tag）、`apps/web/src/lib/notice-intent.ts`（入口）、`apps/web/src/pages/NoticePage.tsx`；推送的信封在 `packages/connection` 的 `push`。
- service worker：`apps/web/sw/`，构建在 `apps/web/vite.config.ts`；主屏幕 App 的 manifest 和图标在 `apps/web/public/`，图标的生成命令写在 `apps/web/icons/icon.svg` 开头。
- 规格：`kb/plans/2026-10-28-public-access/web-push.md`、`kb/plans/2026-10-29-hosted-pwa-relay/hosted-push.md`。
