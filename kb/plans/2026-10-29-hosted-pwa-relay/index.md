---
created: 2026-10-29
tags:
  - public-access
  - relay
  - pwa
  - e2e-encryption
  - passkey
  - web-push
  - versioning
---

# 托管 PWA 与端到端加密中转：在任何设备上使用自己 Mac 上的 Vibench

## PRD

### 背景

**要解决的问题。** Vibench 的 Server 和全部数据都在用户家里的 Mac mini 上，正式环境（live）只能在这台 Mac 上打开。主 PRD 的目标是让用户在手机上看到需要介入的事项、做决定、启动任务，这件事到现在还做不到。

**2026-10-28 的方案和它的问题。** 上一轮（总 plan [`2026-10-28-public-access/index.md`](../2026-10-28-public-access/index.md)）分了四期：通行密钥登录、live 无人值守、VPS 中转、主屏幕 App 与推送。四期的开发和自动测试都签收了，但都没有部署到 live。其中 VPS 中转的做法是：手机打开 `i.vibench.dev`，VPS 按 SNI 把加密的 TCP 流原样转给 Mac，Mac 用 frp 隧道接住，自己持有这个域名的证书并解开 TLS。做下来发现它不适合继续：

- **一台 Mac 一个域名。** 每台主机都要有自己的域名、DNS 记录和证书，没法给第二个人用，和"以后做成产品"的方向冲突。
- **安全靠一串前提。** 控制了 VPS 就能为这个域名签到证书，所以还要加一条 CAA 记录，把签发权绑定到 Mac 的 ACME 账号。即使这样，VPS 仍然能看到元数据，CAA 也撤销不了已经签出的证书。
- **运维重。** 用户的 VPS 上已经有一个 Caddy 在跑别的站点，要按 SNI 分流，就得重新编译带 layer4 模块的 Caddy，替换二进制并重启，其他站点都会受影响。
- **网页和主机绑死。** 页面的 origin 就是这台 Mac 的域名，通行密钥和推送订阅也都绑在上面，做不出一个统一的 Web 入口。

**同类产品的做法。** 2026-10-29 调研了几个"在手机上远程操作自己电脑上的软件"的产品，详见下文「参考资料」。Paseo（agent 编排工具，有托管的 Web 版 `app.paseo.sh`）和 iTerm2 的手机伴侣 App 用的是同一个模式：

- 电脑和手机都主动连接一个公共的中转（relay），中转只负责把两条连接接起来、转发字节；
- 加密在两端完成：电脑的公钥由配对二维码或配对链接交给手机，中转被当作不可信的一方；
- Paseo 的 Web 版是一个托管在厂商域名下的静态页面，打开后通过配对链接连接自己的电脑。

上一轮没有抓住"中转"这个概念，把信任绑在了域名和 TLS 证书上。改为把信任绑在 Mac 的公钥上之后，中转就只是一个普通的 WebSocket 转发服务：它可以部署在任何现有的反向代理后面，不需要 layer4，不需要 Mac 签证书，也不需要 CAA。

旧的 frp/Caddy 中转代码已于 2026-10-29 删除（`eb3f5a8`、`054e9f7`），VPS 上从未安装过。

### 目标

- 用户在任何设备上打开 `https://app.vibench.dev`，用 Mac 给出的配对链接连上自己的 Mac，之后就像在本机一样使用 Vibench；可以加到主屏幕当 App 用，有事时收到推送。
- 只控制了中转的人，既解不开内容，也冒充不了主机。能不能访问这台 Mac，只由 Mac 自己决定。
- 中转只对管理员邀请过的主机开放，别人自己部署一个 Vibench 也用不了它。
- 自部署和以后做成产品用同一套机制：托管 Web 加公共中转，用户的 Server 始终留在自己的机器上。

### 共用的概念

- **主机**：运行 Vibench Server 的那台 Mac，也就是 live 所在的机器。一个用户只有一台主机；其他 Mac 作为子设备，通过 Dispatcher 接受分配的工作。
- **本机入口**：在主机上直接打开 live 的网页（现在是 `https://localhost:10443`）。网页由主机自己提供，和 Server 的版本永远一致，登录方式照旧是密码。
- **托管 Web**：`https://app.vibench.dev` 上的静态网页（PWA）。代码和本机入口是同一套，但不由主机提供，而是通过中转连接主机。
- **中转（relay）**：`relay.vibench.dev` 上的 WebSocket 服务。主机和托管 Web 都主动连它，它只把两边接起来、转发密文。第一版中转部署在香港 VPS `vibench-hosted`，托管 Web 部署在新加坡 VPS `legacy-web`。
- **中转资格与邀请码**：只有加入过中转的主机才能用它。中转的管理员（现在就是用户本人）生成一次性的邀请码，主机用它加入中转，得到一个主机 ID 和只属于自己的凭据。邀请码授权的是一台**主机**使用中转，配对链接授权的是一台**设备**访问某台主机，两者互不替代。设备连中转不需要资格，因为它只能连到已经加入的主机。
- **隧道**：托管 Web 和主机之间、穿过中转的端到端加密通道。网页的所有请求和实时推送都走它。
- **配对链接**：主机生成的一次性网址，15 分钟内有效，只能用一次。它告诉托管 Web 去连哪台主机、这台主机的公钥是什么，并允许这台设备添加一把通行密钥。它取代上一轮的"注册链接"。
- **通行密钥（passkey）**：用户在托管 Web 上用 Face ID 等方式登录，由主机校验。
- **接口版本**和**隧道协议版本**：两个只增不减的整数。前者表示 Web 和 Server 之间的接口是哪一版，后者表示隧道的握手和消息格式是哪一版。托管 Web 和主机的这两个版本都一致才能使用，见功能 8。

### 功能与交互

**1. 本机入口：不变**

在主机上打开本机入口，和现在完全一样：用密码登录，不经过中转。托管 Web 不可用时（中转出问题、版本不一致），本机入口始终可用。中转连不上、凭据失效，都不能影响主机上 Vibench 的启动和本机入口。

**2. 第一次在一台新设备上使用**

iPhone 上的流程是先装 App，再在 App 里配对，全程只需要一次 Face ID：

1. 在 iPhone 的 Safari 里打开 `app.vibench.dev`。还没配对时，页面显示"连接你的 Mac"：一段说明，以及「通过链接配对」按钮。在 iPhone Safari 里，页面提示先点分享按钮、选「添加到主屏幕」，再从主屏幕打开。原因是 iPhone 上 Safari 和主屏幕 App 的存储是分开的，只有主屏幕 App 能收推送。
2. 从主屏幕打开 App，同样显示"连接你的 Mac"。
3. 在主机上（本机入口，或者另一台已经连上的设备上）打开账号页，点「连接新设备」，得到配对链接和二维码，写明"15 分钟内有效，只能用一次。请当作密码对待，只通过自己的设备传递"，旁边有复制按钮。也可以在主机的终端里用一条命令生成。
4. 在 App 里点「通过链接配对」，把链接粘贴进输入框。在 Mac 上点复制后，可以借助苹果的通用剪贴板直接在 iPhone 上粘贴。
5. App 连上主机、确认它的身份之后，才显示要连接的主机名称（例如"Atlas"）；名字输入框默认填上猜出的设备名（例如"iPhone"），下面是「添加通行密钥并连接」按钮。
6. 点按钮，系统弹出通行密钥面板（Face ID）。成功后直接登录，进入首页，看到的是主机上的项目和 Issue。

其他情况：

- **在电脑浏览器里**：直接打开配对链接，在当前浏览器里完成配对，步骤 5、6 相同。读取链接后，地址栏里的配对信息立刻清除，不留在浏览历史里。
- **在 iPhone Safari 里直接打开了配对链接**：页面说明 Safari 和主屏幕 App 是分开的，建议先添加到主屏幕，在 App 里粘贴这条链接，并提供复制按钮。这时还没有用掉这条链接。用户也可以选择仍在 Safari 里配对。
- **这台设备已经有这台主机的通行密钥**（例如清过网站数据后重新配对）：不再新建通行密钥，改为用已有的那把登录。
- **链接有问题**：过期、已经用过、被新生成的链接作废时，分别说明是哪种情况，提示回到主机上重新生成。粘贴的内容不是配对链接时，说明格式不对。
- **用户在系统面板里取消**：留在配对页，可以再点。链接在过期前仍然有效。
- **结果未知**：添加通行密钥时断了线、不知道成功没有，先尝试用这台设备上的通行密钥登录，不直接要求重新配对。
- **已经配对了一台主机**：「通过链接配对」不可用，提示先断开当前主机（功能 5）。
- **主机还没有加入中转，或者中转资格已被撤销**：主机账号页的「连接新设备」不能点，写明"这台主机还没有加入中转，需要邀请码"或"这台主机的中转资格已被撤销"（功能 13）。终端命令同样拒绝生成配对链接，并说明原因。

**3. 之后每次打开**

- 打开 `app.vibench.dev` 或主屏幕上的图标，自动连接已配对的主机。
- 登录还有效就直接进入；登录过期，显示「用通行密钥登录」，Face ID 之后回到原来要去的页面。登录有效期和续期规则与本机入口相同：长期有效，用着就续期。

**4. 连接状态与出错**

托管 Web 按情况显示下面的状态。"已连接"以外的状态，都是整页说明或顶部提示，并附上能做的事。几种状态各自独立显示，不能都显示成"网络错误"。

| 状态 | 用户看到什么 |
|---|---|
| 连接中 | 加载中；几秒内没连上就显示"正在连接 Atlas…" |
| 已连接 | 正常使用。断线后自动重连，期间顶部提示"连接中断，正在重连"，重连后数据自动刷新 |
| 主机不在线 | "Atlas 现在不在线"：Mac 关机、睡眠、断网，或者 Vibench 没在运行。自动重试，不用操作 |
| 中转连不上 | "连不上中转服务"：手机自己的网络有问题，或者中转出了故障。自动重试 |
| 无法验证主机身份 | "无法验证 Atlas 的身份"：连上的一方拿不出配对时的那把公钥。可能是主机重装或换了密钥，也可能有人冒充，所以不自动信任新身份，也不自动删掉旧的配对。只提供「断开并重新配对」，说明要到主机上生成新的配对链接 |
| 没有能用的通行密钥 | 主机上删掉了这台设备用的通行密钥，或者设备上的通行密钥被删了：说明要回到主机上生成配对链接，重新添加 |
| 结果未确认 | 发出一个修改操作（发消息、启动 Issue 等）后断了线，不知道主机执行了没有：提示"结果未确认"，重连后先刷新状态，让用户看到实际结果，不自动重发 |
| 版本不一致 | 见功能 8 |

**5. 一台托管 Web 只连一台主机**

- 一个浏览器（或一个主屏幕 App）上的托管 Web，同一时间只配对一台主机。要换主机，先断开再配对。
- 账号菜单里有「断开这台主机」，确认后：
  - 这台设备上的配对信息、登录、缓存的数据和草稿全部清除；同一浏览器里开着的其他标签页一起断开；
  - 这台设备的通知关闭；
  - 回到"连接你的 Mac"页。
- 主机不在线时也可以断开：本地照样全部清除，并说明主机那边的记录要等它上线后才能清理（主机下次发通知时会发现这台设备已失效，自动移除）。
- 「退出登录」只结束登录，不断开配对，也不关通知；下次打开用通行密钥登录即可。

**6. 撤销设备的访问**

- 在主机的账号页删除一把通行密钥：
  - 所有用这把通行密钥登录的设备立刻失去访问权：正在进行的连接被切断，下一次操作回到登录页；
  - 用这把通行密钥登录时开启的通知，一并删除，那些设备不再收到通知。
- iCloud 钥匙串会同步通行密钥，一把通行密钥可能同时在 iPhone、iPad、Mac 上。删除确认框写明"所有使用这把通行密钥的设备都会失去访问权，并且不再收到通知"。删的是最后一把时，再加一句"删除后只能在 Mac 上重新生成配对链接"。
- 已经送到手机通知中心的通知不会被撤回。

**7. 主屏幕 App 与推送通知**

沿用上一轮推送 spec（[`2026-10-28-public-access/web-push.md`](../2026-10-28-public-access/web-push.md)）的产品设计，变化如下：

- 加到主屏幕的是 `app.vibench.dev`。iPhone 上只有主屏幕 App 能收推送。
- 在账号页的「通知」一段开启。通知由主机直接发出，内容加密，推送服务看不到。
- 点开通知，在托管 Web 里打开对应的 Issue；没有登录时先登录，登录后回到这个 Issue。
- 通知里带着主机标识。点开一条来自其他主机的旧通知（例如断开后又配对了别的主机），不会跳到当前主机的同名页面，只提示这条通知来自之前的主机。
- 推送不经过隧道，所以收到通知的那段网页代码，可能和主机不是同一个版本。遇到不认识的通知格式，显示一条通用通知（"Vibench 有新的待处理事项"），点开后照常走功能 8 的版本检查。
- 退出登录后仍然收通知，和上一轮一样；断开主机或删掉通行密钥后不再收（功能 5、6）。
- 本机入口也能开启通知（Mac 上的浏览器），规则不变。

**8. 版本规则**

托管 Web 和主机分开发布，两边的版本会不一致。规则如下：

- **每次改动 Web 和 Server 之间的接口，接口版本号加一。** 接口包括 HTTP 接口的请求、响应和错误、实时推送的事件，以及 Web Push 通知的内容。加字段、改字段、改含义都算。**隧道的握手和消息格式变了，隧道协议版本加一。**只改前端、不动接口的发布，版本号不变，不影响任何主机。
- **统一的版本查询**：返回主机的接口版本、隧道协议版本，另附 Dispatcher 协议版本和构建号（只用来排查，不参与比较）。这个查询的格式永远固定，不随版本变化；否则旧网页连新主机的版本都问不出来。遇到看不懂的回复，显示"这个版本的网页无法连接这台主机"，不去猜哪边新。
- **两个版本都一致**：正常使用。
- **托管 Web 比主机新**（主机落后）：整页提示"Atlas 上的 Vibench 版本较旧，需要先在 Mac 上升级"，写明两边的版本。不能继续使用。
- **主机比托管 Web 新**（托管 Web 落后）：
  1. 先自动重新加载一次，拿到最新发布的托管 Web。iPhone 上，主屏幕 App 可能几天都停在内存里的旧页面，很多时候托管 Web 其实已经更新了。重新加载前保存草稿。对同一台主机的同一个版本，只自动重新加载一次，避免反复刷新。
  2. 重新加载后仍然落后，整页提示"网页端还没有发布与 Atlas 匹配的新版本，暂时不可用"，并提示在 Mac 上可以照常用本机入口。不能继续使用。
- **不只在第一次连接时检查**：重连、从后台回到前台、主机重启后，都要重新检查。任何请求发现两边版本不一致，同样停下来，按上面的规则提示。
- **本机入口也受益**：本机入口的网页和 Server 同版本发布，但 live 部署后，已经打开的旧标签页会继续跑旧代码。这时同样会发现版本不一致，提示刷新页面。
- **防止忘了加版本号**：自动测试记录接口类型定义的指纹和当时的版本号，定义变了而版本号没变，测试就失败。它只能发现结构上的变化；路由、错误码、字段含义的变化，要靠代码审阅时对照这条规则检查。

**9. 发布托管 Web**

- 托管 Web 用一条独立的命令发布：构建，然后上传到提供静态网页的 legacy-web；中转单独部署在 vibench-hosted。它和 live 的部署是两条命令，互不调用。
- 改了接口版本的改动，用户自己决定先后执行两条命令；只改前端的改动只需要发布托管 Web。
- 发布要整体切换，不能出现传了一半的状态。旧版本的静态资源保留一段时间，保证正在使用的页面还能加载它需要的文件。
- 发布失败时，线上保持原来的版本，并说明失败原因。

**10. 托管 Web 上的验收产物**

- 图片、PDF、文本照常预览和下载。
- HTML、SVG 这类能执行脚本的产物，只在页面内的隔离预览区里显示，其中的脚本不执行；不提供"在新标签打开"，只能下载。要完整交互，在本机入口打开。
- 特别大的产物，托管 Web 上只提供下载，不在手机内存里整个读进来预览。具体的大小上限在 Tech Design 里定。

**11. 主机端的设置与状态**

- 用一条命令带上邀请码加入中转（功能 13）。加入后自动连接，以后不用再操作。
- live 的状态命令里多一项中转：中转地址；资格（未加入、已加入并显示主机 ID、已被撤销）；是否已连上；当前有几台设备连着。
- 一条命令断开中转连接，托管 Web 就全部连不上，本机入口不受影响；再一条命令重新连上。live 重启、重新部署之后，保持上一次的开关状态。断开只是暂停，不会放弃中转资格。
- 配对链接可以在账号页生成，也可以在主机终端里用命令生成，后者用于只能 SSH 进主机的时候。

**12. 安全与隐私的承诺**

这些也写进以后的用户文档：

- **中转能看到什么**：主机和设备的 IP 地址、主机 ID、哪台设备在什么时候连了哪台主机、连接时长和数据量、两边的版本号，以及管理员给主机写的备注和它的累计流量（功能 13）。看不到任何请求、回复或通知的内容，也冒充不了主机。
- **托管 Web 的服务器**：只提供静态文件，正常情况下不接收任何业务内容。配对信息和登录凭据只存在用户自己的设备上。
- **网页代码的发布方必须被信任**：网页代码由发布方下发，代码一旦被篡改，就能读到页面上的内容、使用登录凭据。这是所有网页版端到端加密应用的共同限制，Paseo 也一样。因此托管 Web 不加载任何第三方脚本，用严格的 CSP；中转与静态网页分在两台机器，中转进程不持有静态站的发布权限或凭据；静态站与发布链路仍须受信任。整台服务器或跨机运维凭据被拿下不在这个进程隔离的保护范围内。
- **登录凭据能被网页脚本读到**：隧道由网页脚本驱动，所以登录凭据存在网页脚本能读的地方，这和 Paseo 的做法一样（它把连接资料和密码存在 localStorage 里）。相比现在本机入口的 HttpOnly cookie，这是一个有意的退让：一旦出现 XSS，凭据可能被带走。应对办法是严格的 CSP、凭据不写进任何日志，以及在主机上删掉通行密钥就能立刻撤销（功能 6）。
- **没有云端账号**：谁能访问主机，只由主机上登记的通行密钥决定。

**13. 谁能使用中转**

中转占用 VPS 的带宽和连接数，还可能被当成通用隧道转发别的流量，所以只对管理员邀请过的主机开放。托管 Web 是静态文件，谁都可以打开，不需要管。

中转管理员 SSH 进 VPS，用中转自带的命令行操作。中转没有对外的管理接口：

- **生成邀请码**：可以写一句备注（例如"家里的 Mac mini"）。邀请码 7 天内有效，只能用一次。
- **查看主机**：列出每台主机的备注、主机 ID、加入时间、最近在线时间、累计流量和当前连接数。
- **撤销主机**：中转立刻断开这台主机和经过它的所有设备连接，之后这台主机再连会被拒绝。要恢复，就给它一个新的邀请码，重新加入。
- **查看和作废邀请码**：列出还没用掉的邀请码；可以提前作废其中一个。

主机端：

- 主机的主人运行"加入中转"的命令并带上邀请码。主机连上中转、用掉邀请码，拿到主机 ID 和凭据并保存起来，之后自动连接。
- 邀请码无效、过期、已经用过，命令分别说明是哪种情况，主机上什么都不改。
- 已经加入过的主机再次加入，要先明确放弃原来的资格。放弃之后主机 ID 会变，已经配对的设备都要重新配对。
- 中转资格被撤销后，状态命令显示"中转资格已被撤销"，主机不再尝试连接中转，本机入口照常。已经配对的设备看到的是"主机不在线"：设备在中转上是匿名的，中转不告诉它们更多信息。

### 关键技术决策

这一节按用户要求写进 PRD，每条写明选择、理由和被否决的备选。2026-10-29 Astra 审阅后已经修订，审阅报告见 [`kb/reviews/2026-10-29-hosted-pwa-relay-prd-review.md`](../../reviews/2026-10-29-hosted-pwa-relay-prd-review.md)。

**1. 拓扑：托管静态 PWA + WebSocket 中转 + 主机主动外连**

```
手机 / 其他电脑                  app.vibench.dev（静态 PWA，legacy-web 上的 Caddy 提供）
   │ wss（外层 TLS 由 VPS 上的 Caddy 终止，里面是 Noise 密文）
   ▼
relay.vibench.dev     vibench-hosted 上的中转：按主机 ID 把两边的连接接起来，转发密文帧
   ▲ wss（主机主动外连，断线自动重连）
   │
主机：Server 进程里的中转连接器 ──进程内调用──> Server 的 /api 路由

主机上的浏览器：本机入口直连，不经过中转
```

被否决的备选：

- **每台主机一个 HTTPS 子域名，由中转解开 TLS**（ngrok 的做法）：Web 端不用改，但中转能看到 cookie 和全部内容，拿到登录就等于拿到主机。
- **每台主机一个子域名，按 SNI 透传**（上一轮做法的推广）：要给每台主机签证书，还要 CAA；托管 Web 和主机跨域，而 Safari 默认拦截第三方 cookie。
- **把 Server 放到云上**：Dispatcher 本来就主动外连 Server，这样连中转都不需要。但云端会存着全部数据，还能指挥用户 Mac 上的 claude；服务方一旦被入侵，所有用户的 Mac 都会被远程执行代码。
- **Tailscale、Cloudflare Tunnel**：用户不想依赖第三方入口，而且两者都做不到"打开网页就能用"。
- **WebRTC 点对点**：中转只做信令，用 DTLS 端到端加密。但大陆 4G 普遍在运营商级 NAT 后面，打洞成功率低，最后还是要走中转。以后可以作为优化。

**2. 加密：Noise NK，主机公钥由配对链接固定**

- 采用 `Noise_NK_25519_ChaChaPoly_SHA256`，和 Paseo 现行版本一样。NK 的意思是：发起方（浏览器）事先知道响应方（主机）的静态公钥，发起方自己没有长期身份。
- 浏览器从配对链接拿到主机的静态公钥，从此固定这把公钥。中转换不了公钥，也就做不了中间人。
- NK 只认证主机，不认证浏览器：任何拿到主机公钥的人都能完成握手，但只能用到未登录时开放的那几个接口（决策 3）。用户身份由隧道内的通行密钥登录确定。
- 握手完全完成、主机身份已经验证之后，才发送登录凭据和任何业务请求。NK 的第一条握手消息可以被重放，不能在里面带凭据。
- 消息被篡改、重复或乱序，直接关闭这条通道。不降级到别的模式，也不清除固定的公钥。
- Noise 的实现要先选型：Paseo 是在 noble 加密原语之上自己写的 Noise 状态机，不是现成的库。要验证候选库在浏览器和 Node 下都能用、有人维护、通过官方测试向量；找不到合适的库，就照 Paseo 的做法基于 noble 自己实现，并用测试向量覆盖。
- 被否决：
  - **用 X25519 + NaCl box 自己拼**：Paseo 的第一版就是这样，因为没有防重放，后来改成了 Noise（paseo issue #359）。
  - **Noise XK**（iTerm2 的选择，浏览器也有长期密钥）：要在浏览器里长期保存一把私钥，而浏览器的身份已经由通行密钥证明了，多这一层收益不大。

**3. 主机端：中转连接器放在 Server 进程里，只开放 /api**

- Server 启动时主动连接中转。每条隧道里的请求，解密后拼成标准的 HTTP 请求对象，在进程内交给 Server 的路由处理，业务路由不用改。
- **只开放 Web 用的 `/api/*`。** Server 的 HTTP 应用里还有 Dispatcher 配对、安装和下载、Agent 命令行（`/agent/v1`）、`/cli/download` 等不走登录的入口，隧道一律拒绝这些路径。没登录时，只允许版本查询、通行密钥登录和配对用到的几个接口。
- "这个请求来自隧道"的标记由连接器在进程内设置，隧道里的请求无论带什么请求头、路径或网址，都改不了它，也不能借此把自己伪装成本机入口去用密码登录。这个标记取代上一轮由 Caddy 加的 `X-Vibench-Ingress` 请求头。
- 实时推送（现在的 SSE 推送通道）作为一种流式消息在隧道里传输。登录被撤销时，主机主动关闭这条登录名下所有的隧道连接和推送流。现在的推送流只在建立时检查一次登录，这一点要改。
- 中转连不上、主机凭据被拒，只影响托管 Web，不能让 Server 退出，也不能阻塞启动。
- 被否决：**单独起一个隧道进程，再经本机 HTTP 转给 Server**：又回到"靠请求头标记来源、请求头可能被伪造"的老问题，还多一个要守护的进程。
- 这不违反"Server 不碰用户的机器"：Server 只是主动建立了一条网络连接。

**4. Web 端：复用业务路由和数据层，另加连接层**

- 网页的 API 客户端可以注入发请求用的 `fetch`，推送通道可以注入建连接用的 EventSource，托管 Web 换成走隧道的实现。业务路由和大部分数据层（查询、缓存、页面）可以复用。
- 要新增的部分：
  - 连接的生命周期，对应功能 4 的各种状态；
  - 登录凭据的保存；
  - 多个标签页之间的同步：断开、退出要通知同一浏览器里的所有标签页；
  - 产物的异步读取状态；
  - 以及对应的 Storybook 故事。
- 登录凭据：主机返回的登录 cookie，由隧道层保存在 IndexedDB，之后的请求在隧道里带上，做法和 Paseo 一样，见功能 12。这里只实现本项目需要的一小部分规则（一个登录 cookie、通行密钥的签名票据、续期与删除），不是一个通用的浏览器 cookie 实现。
- 隧道要原样保留请求和响应的二进制内容、状态码、必要的响应头、Range 请求、中途取消和流式读取，内存占用有上限。现在读产物文本时只读前 1 MB 就取消（`readArtifactText`），这个行为要保持。
- 写操作在断线后不自动重发（功能 4 的"结果未确认"），读操作可以重试。以后要透明重试的写操作，由 Server 提供幂等保证。
- 产物：按功能 10，能执行脚本的产物经隧道取回后转成 blob 地址，放在不带 `allow-scripts` 的 `sandbox` iframe 里显示：脚本不执行，文档得到一个隔离的 origin。blob 文档还会继承托管 Web 的 CSP，即使以后放开 `allow-scripts`，内联脚本也会被拦住，这也是第一版不执行脚本的原因之一。以后要支持交互式产物，再加一个独立的隔离域名（例如 `usercontent.vibench.dev`），用 postMessage 把内容交给它渲染。
- 托管 Web 上任何一处 XSS 都等于拿到主机，所以 `app.vibench.dev` 要用严格的 CSP，不加载第三方脚本。

**5. 登录：通行密钥在隧道里由主机校验，不做云端账号**

- 沿用上一轮的通行密钥实现：WebAuthn 校验、通行密钥表、一次性链接、账号页的管理。要改的地方：
  - RP 改成托管 Web 的域名，origin 是 `https://app.vibench.dev`；
  - "公网入口"改成"来自隧道"（决策 3）；
  - 签名票据原本绑定在 HttpOnly cookie 上，改为经隧道里保存的凭据传递。
- 挑战由主机经隧道发出，签名由主机校验，中转伪造不了。托管 Web 的代码是可信的一方，它能用到用户在页面上做的一次真实验证（功能 12）。
- 通行密钥的 user handle（WebAuthn 里网站存在通行密钥上的用户标识）改为"主机 ID + 用户 ID"，保持稳定，并且不同主机之间不会冲突。现在用的是数据库里的用户 ID，多个主机共用同一个托管域名时可能重复。
- 配对时如果这台设备已经有这台主机的通行密钥，主机发来的排除列表会让新建失败，这时改为用已有的那把登录（功能 2）。
- 用户说的"保留注册逻辑"，指的就是主机上的通行密钥登记和登录，不做云端账号。本机入口仍然用密码。
- 被否决：**把登录绑定到浏览器里一把不可导出的密钥上，防止 XSS 带走凭据**。这样做更安全，但第一版照 Paseo 的做法，接受这一点退让；以后可以再加。

**6. 配对链接：由上一轮的注册链接升级而来**

- 内容：中转地址、主机 ID、主机的静态公钥、一次性 token。
- 放在网址的 `#` 后面，浏览器不会把这部分发给托管 Web 的服务器，也不会写进 VPS 的访问日志，和 Paseo 的做法一样。在主屏幕 App 里是粘贴，不经过地址栏；在浏览器里打开时，读取后立刻从地址栏清除。token 用完就不再保存。
- **主机 ID 由中转在主机加入时随机分配（功能 13），不由公钥推算**，和 Paseo 的 `serverId` 一样，独立于公钥。这样主机换了 Noise 密钥 ID 不变，旧设备能连上它，并得到明确的"无法验证主机身份"，而不是永远显示"不在线"。
- 浏览器连中转时，把主机 ID 放在第一条消息里，不放在网址路径里，避免进入访问日志。iTerm2 把房间名放在请求头里，但浏览器的 WebSocket 不能设置自定义请求头。
- 有效期、一次性、生成新链接时作废旧链接、主机终端命令生成，这些规则和原来的注册链接相同。

**7. 推送：主机直接发**

- 一个托管 Web 只连一台主机，所以由主机自己持有 VAPID 密钥、直接发推送，和上一轮的实现一样。
- 推送订阅记下是用哪一把通行密钥登录时开启的。删除这把通行密钥，就删除这些订阅（功能 6）。现在的订阅只挂在用户上，要加上这层关系。
- 通知内容带上主机 ID 和接口版本（功能 7）。
- 大陆的主机直连不了 Chrome 的推送服务，继续用推送一期的代理配置。iPhone 走 Apple 的推送服务，主机到 Apple 这条线路也要在大陆网络下实测。
- 被否决（以后可能需要）：**由中转代发推送**。只有一个托管 Web 要接多台主机时才有必要，因为浏览器的一个推送订阅只认一把 VAPID 公钥。它还能顺带做到"主机离线时告警"。

**8. 版本：严格一致，不做向后兼容**

- 接口版本和隧道协议版本是两个整数，名字里不用"schema"，免得和数据库迁移混淆。Dispatcher 协议版本只放在版本查询里供排查。
- 版本不一致就拒绝，不做兼容窗口，这一点和 Dispatcher 协议现有的 `PROTOCOL_VERSION` 相同。不同的是加版本号的规则：Dispatcher 协议加一个可选字段可以不升版本（`kb/docs/dispatcher-protocol.md`），Web 接口这边任何改动都要升。理由是这是一个快速迭代的项目，维护多个版本的兼容，成本远高于让用户升级。
- 版本查询分两步：
  - 主机连中转时，把两个版本号以明文报给中转，托管 Web 在握手前就能做初步比较；
  - 握手完成后，在加密通道里再核对一次，以这一次为准。

  中转报来的明文版本只用来提示，不会让网页去下载任何东西、降级或改动配对。中转谎报版本，最多导致一条错误的提示；它本来就能中断连接，所以没有新增风险。
- 不一致的检查覆盖每一次请求和每一条推送流，不只在第一次连接时做（功能 8）。
- 指纹测试只守结构上的变化，其余靠审阅时对照规则（功能 8）。
- 被否决：
  - **托管多份按版本区分的 Web**（`/b/<构建号>/`，按主机的版本跳转）：没有兼容负担，但每次部署都要上传一份，托管 Web 变成多个版本并存。
  - **由主机经隧道下发整套前端**：版本天然一致，但要用 service worker 拦截加载，在 iOS 上不可靠，复杂度高。

**9. 部署：香港中转、新加坡静态 Web，各用现有 Caddy**

- `app.vibench.dev` 的静态文件由 legacy-web 上现有 Caddy 提供，`relay.vibench.dev` 由 vibench-hosted 上现有 Caddy 反向代理到本机中转进程。两台各自管理本站证书，都是普通站点。不需要 layer4，不用换 Caddy 二进制；各自验证配置后 reload，保留其他站点。
- 两个域名与服务器分开：中转换到别处、静态 Web 放到 CDN 可以各自迁移，CSP 里允许连接的地址也更清楚。中转进程仍用独立系统用户限制本机权限，不持有另一台静态站的发布凭据；静态发布权限与中转运维权限分别管理。跨机运维信任链仍要保护，不能把两个域名或两台机器等同于绝对隔离。
- 中转用 Node 写，作为 monorepo 里的一个新应用，在 VPS 上由 systemd 管理，崩溃后自动重启。
- 中转的准入，与 Noise 的主机认证、隧道内的用户认证是三件独立的事：
  - **主机：邀请码 + 每台主机独立的凭据**（功能 13）。
    - 加入时，中转分配主机 ID，生成一份随机凭据交给主机。中转只保存凭据的哈希，名单数据泄露了也冒充不了主机。主机把凭据存在 `.live/` 里，和其他密钥一样保护。
    - 之后每次连接，主机在第一条消息里出示主机 ID 和凭据。带着有效凭据的新连接替换同一主机的旧连接，这样断网后的半开连接不会挡住重连。凭据不对的连接，不能挤掉在线的主机。
    - 主机名单和邀请码由中转自己保存（一个小的 SQLite 文件），管理只通过 VPS 上的命令行，中转不开放管理接口。
    - 撤销立即生效：中转断开这台主机和经过它的设备连接，之后拒绝它的凭据。
    - 中转按主机累计流量、记录最近在线时间，用来发现滥用；第一版不做配额，只靠单台主机的连接上限（见下面的"设备"）加上撤销。
    - 被否决：
      - **所有主机共用一个口令**：不能单独撤销某台主机，口令泄露一次就等于对所有人开放；
      - **管理员签名的令牌**（中转只存管理员公钥，不存名单）：适合以后多台中转共用，但撤销要靠过期时间或黑名单，现在只有一台中转，收益不大；
      - **云端账号**：这次不做。

      产品化时，把"管理员手动发邀请码"换成"账号或订阅自动发"，主机加入以后的流程不变。
  - **设备**：不需要凭据就能连中转，但未完成握手的连接有时限；按"来源加主机"限制连接数、帧大小、排队和带宽，被限流的也只是新来的连接，不影响已经建立的合法连接。
- 运维：
  - 缓冲有上限，日志按期删除；
  - 日志里不出现 token、cookie 和配对链接；
  - 记录连接失败数、认证失败数、握手耗时、重连次数、积压字节等指标；
  - 静态站和中转可以各自发布、各自回滚。
- 中转选香港，是因为主机在大陆、手机走大陆 4G，两端都要连中转，香港的延迟和连通性是当前的最佳假设，按目标网络实测确认。静态 Web 按用户决定放新加坡，首次加载的大陆线路与中转不同；冷启动速度要单独实测，不能沿用香港的延迟假设。被否决：
  - **Cloudflare Workers + Durable Objects**（iTerm2 的选择，免运维）：大陆到 Cloudflare 的连接质量不稳定，`workers.dev`、`pages.dev` 在大陆打不开；
  - **直接用 Paseo 开源的 Elixir 中转**：技术栈不同，协议也要跟着它走。

**10. 缓存：第一版只用浏览器的 HTTP 缓存**

- HTML、manifest、service worker 每次都向服务器确认有没有更新；文件名带哈希的 JS、CSS 和图标长期缓存。service worker 不缓存页面，和上一轮的推送 spec 一致。
- 先测从新加坡静态站冷启动和热启动的实际速度，再决定要不要做离线外壳。就算不缓存页面，iOS 内存里的旧页面仍然存在，所以功能 8 的版本检查和一次性重新加载都不能省。

**11. 测试分三层**

全部放到 iPhone 上验收成本高，也不好复现，所以分三层：

1. **本地自动测试**：本地起一个隔离的中转、一个临时的 Server，Web 以托管模式运行，用固定的测试域名和 RP，配一个假的推送发送端，接入 `pnpm stack` 和 e2e。能模拟中转篡改内容、换公钥、掉线、重启、限流，以及两边版本不一致。上一轮遗留的"`pnpm stack` 演不了公网模式"由此解决。
2. **Storybook**：连接、配对、身份验证、版本、产物下载的每一种状态都有故事和断言。
3. **iPhone 真机**：添加到主屏幕、通行密钥、推送、从后台回来、下载、更新，以及大陆网络下的长连接。

大陆网络下的长连接（运营商中间设备的空闲超时、半开连接、切换网络、后台冻结）先在本地用故障注入测，上线后再记录成功率、恢复耗时和断线原因。主机到香港、手机到香港是两条要分别观察的线路。iOS 在后台不保证维持长连接，后台的提醒靠 Web Push。

### 与 2026-10-28 四期的关系

| 期 | 处理 |
|---|---|
| live 无人值守 | 和这次无关，原样保留，照常上线 |
| 通行密钥（Server + Web） | 大部分保留，按决策 5、6 改造：RP 和 origin、"公网入口"的判断、注册链接升级成配对链接、签名票据的绑定、user handle |
| 主屏幕 App 与推送（Server + Web） | 保留 service worker、manifest、图标、账号页的「通知」一段和发送逻辑。要改的是 origin、通知点开的地址、订阅和通行密钥的关系、通知内容的版本与主机标识 |
| VPS 中转（frp + Caddy SNI 分流 + Mac 签证书 + CAA） | 作废，代码已删，spec 留作记录 |

上一轮 handoff（`tmp/public-access/handoff.md`）里的待定事项：

- 不用再定了：VPS 维护窗口、Caddy 版本、CAA 的措辞；"`pnpm stack` 演不了公网模式"由决策 11 解决。
- 仍然有效：主屏幕图标的确认、Safari 推送实测（地址改成 `app.vibench.dev`）、KI-71 是否做真正的隔离。在后续 spec 里处理。
- 代码里还残留着指向旧中转的文字和判断，例如「先装好 VPS 中转」，以及 `X-Vibench-Ingress`（见 `054e9f7` 的说明），在第 4 期里一起改。

### 分期（草案，写 spec 时定）

1. **版本规则与版本查询**：两个版本号、统一的版本查询、指纹测试、本机入口旧标签页的刷新提示。不依赖中转，可以先做。
2. **中转服务与托管 Web 发布**：新的中转应用、中转资格（邀请码、主机加入、撤销、管理命令行）、限流与运维、中转部署到 vibench-hosted、托管 Web 构建与发布到 legacy-web 的命令。上线后先在 iPhone 上验证通行密钥和推送在主屏幕 App 里能用，作为第 3 期的前提。
3. **端到端隧道**：Noise 选型与握手、主机端连接器与路由白名单、Web 端连接层与登录凭据保存、产物读取、连接状态界面、本地中转测试环境。
4. **配对与登录**：注册链接升级为配对链接、通行密钥改到托管域名、断开主机、撤销时关闭连接、清理旧中转的残留。
5. **推送与主屏幕的适配**：origin 和通知地址、订阅和通行密钥的关系、通知内容的版本。
6. **上线与整体验收**：部署 live（先问用户）、无人值守实机验收、iPhone 整体验收。

### 不做的事

- 云端账号、注册 vibench.dev 账号、计费、多用户。
- 一个托管 Web 同时连多台主机、主机列表、在主机之间切换（只能断开后重新配对）。
- 在主屏幕 App 里扫二维码配对，第一版只支持粘贴链接。
- 托管 Web 上执行 HTML、SVG 产物里的脚本、在新标签打开这类产物、独立的产物隔离域名。
- 把登录凭据绑定到不可导出的密钥。
- 由中转代发推送、主机离线时由中转告警。
- 子设备经中转接入主机。Dispatcher 以后可以走同一个中转，但不在这次。
- WebRTC 点对点直连。
- 接口的向后兼容：版本不一致就停用（功能 8）。
- 让其他用户自己部署中转和托管 Web 的安装工具。主机上的中转地址可以配置，但这次只有 vibench-hosted 这一个部署。
- 中转的配额（每月流量、同时连接的设备数上限以外的限制）和计费、中转的管理网页、在 Mac 上远程生成邀请码。
- 离线使用、service worker 缓存页面。
- 托管 Web 上的密码登录。
- 自动撤回已经送达的通知。

### 验收标准

**真机（iPhone，手机走 4G，不连家里的 Wi-Fi）**

1. 未配对时打开 `https://app.vibench.dev`，显示"连接你的 Mac"；在 Safari 里提示先添加到主屏幕。
2. 从主屏幕打开 App，粘贴主机生成的配对链接，Face ID 一次后进入首页，看到主机上的项目。
3. 关掉 App 再打开，自动连上主机直接进入；让登录过期后再打开，Face ID 登录后回到原来的页面。
4. 开启通知后，主机上一个 Issue 开始等待，手机在一分钟内收到通知，点开直接进入这个 Issue。
5. 按上一轮总 plan 整体验收第 5 条的清单逐项走查：安全区、键盘弹出、切到后台再回来时实时推送恢复、长回复中途上滑阅读。每一项都写下"通过/不通过"。
6. 在主机的账号页删掉手机用的通行密钥：手机上已经打开的页面立刻断开，下一次操作回到登录页，无法再登录，之后也不再收到通知。
7. 「断开这台主机」后回到"连接你的 Mac"页，这台设备不再收到通知。
8. 主机断网或停掉 Vibench：手机显示"Atlas 现在不在线"；恢复后 1 分钟内自动重连，数据刷新。
9. 拔掉主机的电源再插上，不碰键盘鼠标，5 分钟内手机能重新连上。
10. 用命令关闭主机的中转连接后，手机显示主机不在线，本机入口照常；重新打开后恢复。

**本地自动测试（本地中转环境）**

11. 中转收发的每一帧都记录下来，里面找不到请求、回复、凭据、配对 token 的明文。
12. 中转冒充主机（拿另一把公钥响应握手）：托管 Web 拒绝连接，显示"无法验证主机身份"，固定的公钥没有被改动。
13. 重放录下来的第一条握手消息和之后的密文帧，不能让主机执行任何操作。
14. 经隧道请求 `/dispatcher/*`、`/agent/v1`、`/cli/*`，以及用密码登录，全部被拒绝；不管隧道里的请求带什么请求头，都不会被当成本机入口。
15. 删除通行密钥时，一个已经打开、之后不再发任何请求的推送流也被关闭。
16. 主机的接口版本比托管 Web 旧、比托管 Web 新两种情况，分别显示功能 8 规定的提示；"托管 Web 落后"时只自动重新加载一次。本机入口不受影响。
17. 写操作在主机已经执行、回复丢失时，Web 显示"结果未确认"，重连后看到实际结果，没有重复执行。
18. 伪造主机 ID 注册、抢占在线主机、大量匿名连接、慢速读取、超大的帧：在线主机不被挤掉，已经建立的合法连接不受影响。
19. 中转重启后，主机和设备自动重连。中转连不上时，主机上 Vibench 照常启动，本机入口可用。

**Storybook**

20. 功能 4 的每一种连接状态、配对页的每一种情况、版本不一致的两种提示、托管模式下的产物预览、主机未加入中转或资格被撤销时账号页的提示，都有故事和断言。

**本机入口**

21. 照旧用密码登录；托管 Web 上没有密码登录。
22. 本机入口开着一个标签页时部署新版本 live，这个标签页提示刷新。

**中转资格（本地中转环境）**

23. 没有加入中转的主机连中转被拒绝；它的账号页「连接新设备」不能点，终端命令也拒绝生成配对链接，并说明原因。
24. 管理员生成的邀请码能让一台主机加入，用过一次后再用、过期后再用、被作废后再用，分别被拒绝并说明原因，主机上没有任何改动。
25. 撤销一台在线主机：它和经过它的设备连接立刻断开；之后它再连被拒绝，状态命令显示"中转资格已被撤销"，本机入口照常。
26. 中转的数据文件里只有凭据的哈希，拿其中的内容连中转冒充主机会被拒绝。
27. 查看主机的命令能看到每台主机的备注、最近在线时间、累计流量和当前连接数。
28. 设备连接一个不存在的主机 ID，立刻被拒绝。

### 风险与待验证

标「推测」的需要实测。

1. **Noise 的实现选型**：要找到在浏览器和 Node 下都能用、有人维护、通过测试向量的实现；找不到就基于 noble 自己写（决策 2）。放在第 3 期最前面做。
2. **通行密钥在 iOS 主屏幕 App 里能不能注册和登录**（推测能）：第 2 期托管 Web 上线后，先用一个测试页在 iPhone 上验证。
3. **大陆网络下 WebSocket 长连接的稳定性**（推测会被运营商中间设备断开）：需要心跳和快速重连，按决策 11 的方式测。
4. **通用剪贴板粘贴配对链接的体验**：Mac 上复制、iPhone 上粘贴依赖两台设备登录同一个 Apple ID，并开着接力（Handoff）。其他情况下需要别的办法传递链接（例如 AirDrop）。如果实测体验不好，再考虑在 App 里扫码。
5. **托管 Web 的冷启动速度**（静态站改在新加坡，推测在大陆 4G 下偏慢，需与香港中转分别测量）：决定以后要不要做离线外壳（决策 10）。

### 参考资料

2026-10-29 的调研。Paseo 和 Happy 的源码 clone 下来逐行核对过，iTerm2 的结论来自官方文档。

- **Paseo**（Apache-2.0，Web 版 `app.paseo.sh`）：
  - 安全说明：https://paseo.sh/docs/security ，以及仓库里的 `docs/relay-endpoint-security.md`。
  - 配对：链接格式是 `https://app.paseo.sh/#offer=<base64url JSON>`，JSON 里有 `serverId`、daemon 公钥和中转地址（`packages/server/src/server/connection-offer.ts`）。`serverId` 是独立生成的（`getOrCreateServerId`），不由公钥推算。
  - 加密：现行的是 `Noise_NK_25519_ChaChaPoly_SHA256`，Noise 状态机是在 noble 原语之上自己写的。旧版用 X25519 + NaCl box，没有防重放，issue #359 后改成 Noise；客户端用新模式连过某台主机后，就不再接受旧模式。登录凭据在握手完成后的应用层 hello 里发送。
  - 凭据保存：连接资料和用户设置的 daemon 密码都存在 AsyncStorage 里（在 Web 上就是 localStorage），没有用安全存储（`packages/app/src/runtime/host-runtime.ts`、`packages/app/src/types/host-connection.ts`）。
  - 中转：开源的 Elixir 服务 `getpaseo/paseo-relay`，部署在 Fly.io。daemon 先连一条控制连接，每个客户端连进来时，再为它单独开一条数据连接（`packages/server/src/server/relay-transport.ts`）。
  - 账号：没有账号，官方原话是"二维码就当密码看"。推送只发给原生 App（经 Expo），没有 Web Push。
- **iTerm2 Buddy**（iOS 伴侣 App，原生应用，不是网页）：
  - 文档：https://iterm2.com/documentation-companion.html 、https://iterm2.com/companion-relay-design.html
  - 中转是 Cloudflare Worker，每个配对一个 Durable Object 作为房间，用户可以部署到自己的账户。
  - 加密是 `Noise_XK_25519_ChaChaPoly_BLAKE2s`。房间名是"带域分隔的 Mac 公钥加上每次配对的随机数"的哈希，放在请求头里，不进日志。
  - 配对时要在 Mac 上输入手机显示的 6 位码确认；未配对的连接要先过 Apple App Attest。这些靠原生 App 的能力实现，网页做不到。
  - 推送不带内容，只唤醒手机，手机再经加密通道取回正文。
- **Happy Coder**（MIT）：不是透传中转，而是存密文的同步服务器。"账号"就是一把公钥，配对用二维码交换临时公钥，可以自建。据代码推断，推送内容对服务器可能是明文。https://happy.engineering/docs/guides/self-hosting/
- **Warp Remote Control**：会话状态上传到 Warp 云端，不是端到端加密。https://docs.warp.dev/agents/cli-agents/remote-control/
- 以上产品证明的是"双方外连中转、固定主机公钥"这个结构可行，并不说明浏览器里的凭据保存、网页代码的信任这些问题已经解决。Happy 和 Warp 只是对照，没有做逐行的安全审计。
- **标准**：
  - Noise Protocol Framework（https://noiseprotocol.org/noise.html ），其中 §7.7 讲握手各条消息的安全属性；
  - RFC 8291（Web Push 消息加密）、RFC 8292（VAPID）；
  - WebAuthn Level 3；
  - File API 中 blob 地址的 origin 规则、CSP3 中 CSP 的继承规则（产物预览要用到）。
- **本仓库**：
  - 上一轮的总 plan [`2026-10-28-public-access/index.md`](../2026-10-28-public-access/index.md)；
  - 通行密钥 spec [`2026-10-28-public-access/passkey-login.md`](../2026-10-28-public-access/passkey-login.md)；
  - 推送 spec [`2026-10-28-public-access/web-push.md`](../2026-10-28-public-access/web-push.md)；
  - 无人值守 spec [`2026-10-28-public-access/unattended-live.md`](../2026-10-28-public-access/unattended-live.md)；
  - 已作废的 VPS 中转 spec [`2026-10-28-public-access/vps-relay.md`](../2026-10-28-public-access/vps-relay.md)；
  - Dispatcher 协议的版本规则 `kb/docs/dispatcher-protocol.md`；
  - PRD 审阅报告 [`kb/reviews/2026-10-29-hosted-pwa-relay-prd-review.md`](../../reviews/2026-10-29-hosted-pwa-relay-prd-review.md)。
- 调研时 clone 的源码和抓取的网页放在会话的临时目录里，没有存进仓库，会话结束后可能被清理。

## Tech Design

### 设计边界与代码依据

本节定跨期契约；第 1、2 期实现细节分别见 [版本 spec](api-version.md)、[中转服务 spec](relay-service.md)。第 3–5 期见 [隧道 spec](tunnel.md)、[配对与登录 spec](pairing-login.md)、[托管推送 spec](hosted-push.md)；不能把下文的接口设计当作已实现。Noise 选型已由 `hpr-noise` 交付；本节对齐它的对外形状，不在此重写状态机或编写第 3 期 spec。

当前可复用的入口：

- `apps/server/src/http/app.ts:createHttpApp` 同时装配 `/api`、Dispatcher、Agent CLI、健康检查；不能把整个应用无条件暴露给隧道。登录读取 `vibench_session`；`/api/stream` 只在进入路由前鉴权，之后直接订阅总线。
- `apps/server/src/auth/{service,passkeys,challenges,ingress}.ts` 已有登录哈希、passkey 与登录的关联、一次性链接、预认证绑定；来源仍是可伪造的 `X-Vibench-Ingress`。`AuthService.authenticate` 尚不返回登录标识和 passkey ID。
- `apps/web/src/lib/api/client.ts:createApiClient` 支持注入 fetch，`src/lib/stream.ts:PushStream` 支持注入 `EventSourceLike`；`app/runtime.ts` 创建单例、重连与查询缓存。适配必须保留这些边界，同时防止 client 把版本/送达未知异常统一改成 `network_error`。
- `readArtifactText` 已发送 Range 并通过流限量读取；普通产物 URL 仍由浏览器直接读取，托管模式需要异步资源层。
- `deploy/live.ts` 的 `serverCli`、`status` 和启动配置可扩展；`.live/` 不随代码 reset 删除。不得再起一个独立的主机隧道进程，也不得让加入/开关操作重启 Dispatcher。

### 模块、契约与信任边界

| 新增或改造位置 | 职责与边界 |
|---|---|
| `packages/http/src/version.ts`（新增） | HTTP 类型 `VersionInfo`；本包继续只有类型。版本常量不混进类型包 |
| `packages/connection`（新增，`@vibench/connection`） | 浏览器与 Node 共用的 `API_VERSION`、`TUNNEL_VERSION`、固定发现信封、relay 信封/校验、隧道帧/校验。导出子路径 `version`、`relay`、`tunnel`，relay 不依赖密码学实现。无 Node/React/数据库依赖 |
| `packages/noise`（新增，`@vibench/noise`） | 独立的专用 NK 与 SecureTransport，只由 Server/Web 使用，接口对齐 [Noise 报告第 6 节](../../notes/2026-10-29-noise-implementation.md#6-给第-3-期-spec-的输入)；第 3 期实现 |
| `packages/protocol` | 仍仅负责 Dispatcher 协议，`PROTOCOL_VERSION` 不作 Web 或 relay 的准入版本 |
| `apps/relay`（新增，Node 24） | WS 配对、邀请码与主机名单、计量、限流；小 SQLite；本机 Unix socket 管理 CLI。绝不接收业务 HTTP，也不解密 |
| `apps/server/src/relay/`（新增） | 主机注册持久化、控制连接、每设备数据连接、可信隧道入口、流生命周期。业务逻辑仍交给 Server domain/auth |
| `apps/web/src/lib/connection/`（新增） | 隧道生命周期、版本闸门、cookie 窄适配、IDB 配对；通过 runtime 注入 fetch/事件源。组件内部组织归 Web 任务 |
| `deploy/hosted/`（新增） | 静态发布/回滚和 relay 发布产物；VPS 配置的 SSOT 是外部 deploy 仓库的 Ansible role，此处不另养一份可直接安装的配置 |

三层认证独立：relay 凭据仅授权主机占用 relay；Noise 固定公钥认证主机；隧道内 cookie/passkey 授权业务访问。匿名设备知道主机公钥也能握手，因此握手成功不是登录成功。

托管构建为 `pnpm --filter @vibench/web build:hosted`，输出 `apps/web/dist-hosted/`；本机构建仍输出 `dist/`。编译期 `VIBENCH_WEB_MODE=hosted|local`（缺省 local），托管默认 origin 为 `https://app.vibench.dev`、relay 为 `wss://relay.vibench.dev/ws`。这些是公开构建参数，不是密钥。RP 由 Server 配置的 `VIBENCH_WEB_ORIGIN` 推导，WebAuthn 以 options 为准；不由客户端指定期望 RP。生产构建不包含本地测试入口、软认证器或来源伪造开关。

CSP 在静态站响应上设置：`default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self' wss://relay.vibench.dev; worker-src 'self'; manifest-src 'self'; frame-src blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`。inline style 是现有组件动态定位所需，脚本不得加 unsafe-inline/unsafe-eval。无第三方脚本，生产无 sourcemap；如 Noise 选型需要 WASM，第三期必须显式审阅 CSP 变化，不悄悄放宽。自定义 relay 地址须在该托管发布的 connect-src 允许列表内；配对链接不得把凭据引导到任意新地址。

### 中转外层协议

第 2 期 spec 定字段和错误码。这里固定架构：一台主机一条 control WS，每台设备单独一对 data WS；不把全部设备复用到一个主机 WS，避免一个慢设备堵住其他设备。只有 `/ws` 接受升级，全部路由/凭据在首条 JSON 消息中，不在 URL、query 或日志。入网 `join` 也用首条 WS 消息；外层全程 TLS。

首条 `kind` 为 `join`、`host`、`device` 或 `attach`。`host` 带主机 ID/凭据/版本；`device` 只带主机 ID；relay 生成短命、一次性的 `connectionId + attachToken`，经已认证 control 通知主机；主机另建 `attach` WS 接这台设备。两端得到 `paired` 后，只许二进制 opaque record，relay 原样转发，不能解释内层帧。`paired` 内的版本只是提示，不能触发自动刷新、改 pin 或发送凭据。

有效主机凭据的新 control 替换旧 control，旧 generation 的 attach 全部失效；认证失败不得先关旧连接。撤销先提交 SQLite，再关闭 control 与全部 data，并对主机返回 `host_revoked`；匿名端统一收到 `host_offline`（未知 ID 也立即这样拒绝）。断开 control 时销毁本 generation 的所有数据连接，重建时重新握手，不续接旧密文序号。

control 与 relay 每 20 秒应用层 ping/pong，60 秒无回应断开；data 两端另有加密心跳。主机重连采用 1/2/4/8/16/30 秒封顶、±20% 抖动，稳定 60 秒重置，开关 off 或资格 revoked 不重试。外层协议有独立固定 `relayProtocol: 1`；它不属于 Web/Server 的两个业务版本，不参与它们比较。未来外层格式改变须单独升级并明确拒绝旧 control，不能误升 Dispatcher 版本。

### 加密层形状与隧道帧

对外接口采纳 [hpr-noise 报告第 6 节](../../notes/2026-10-29-noise-implementation.md#6-给第-3-期-spec-的输入)，放在独立 `@vibench/noise`：

```ts
interface NkInitiator {
  start(): Uint8Array;
  finish(reply: Uint8Array): SecureTransport;
  destroy(): void;
}
interface NkResponder {
  accept(first: Uint8Array): { reply: Uint8Array; transport: SecureTransport };
  destroy(): void;
}
interface SecureTransport {
  seal(plaintext: Uint8Array): Uint8Array;
  open(ciphertext: Uint8Array): Uint8Array;
  close(): void;
}
```

initiator 接受已固定的 32-byte 主机公钥，responder 接受静态私钥副本，双方用冻结的 prologue。密钥所有权不共享可变 buffer，destroy 不得清 Server 持久密钥；失败/关闭永久拒绝读写，绝无无密钥明文 fallback。错误分类采用报告的 INVALID_STATE、INVALID_LENGTH、HANDSHAKE_FAILED、AUTHENTICATION_FAILED、NONCE_EXHAUSTED、CLOSED；连接边界捕获后关闭 WS 和全部请求，不改 pin。首版不在线 rekey、不导出 nonce/ephemeral/CipherState，具体 noble 实现与依赖由第 3 期定，不在此移植原型。

每条 WS binary message 恰好一个裸 Noise record。产品两条 NK 握手均空 payload，严格 48 bytes，没有 0-RTT cookie/token/业务数据。Noise 原生 transport 密文上限 **65535 bytes**、明文 **65519 bytes**；在分配大缓冲和改状态前验证。nonce 使用 bigint，合法范围 0…2^64−2，耗尽关闭；正式测试覆盖 2^32、2^53 和终点，不能只照原型测试数量签收。隧道再收紧明文 record 到 **48 KiB**，正文 chunk 到 **32 KiB**，metadata 到 **8 KiB**；加 4-byte 长度头仍在上限内。密码学原生上限与应用较小的调度预算分别测边界，不把 64 KiB 当 65535。

同方向 seal+enqueue/send 必须一起串行，接收也按线上顺序 open；取消一个 HTTP 后余包仍必须 open 才能分流，不跳过 nonce。seal 后发送失败/结果未知就销毁整条通道，不回退计数或在原状态继续。握手失败、超时、断线同样销毁，重连全新 ephemeral；新的 responder 可接到被重放的第一条握手，但旧运输 record 无效，不能宣称首条握手本身不可重放。

prologue 建议冻结为 UTF-8 `vibench-tunnel-bootstrap-v1`，绑定协议身份和固定握手发现层版本，不随每次 TUNNEL_VERSION 变化。理由：若直接绑定可变业务帧版本，版本不一致会先变成握手认证失败，无法完成 PRD 要求的加密后权威版本核对。这是对 Noise 报告“绑定协议标识／版本”的具体化；第 3 期须用向量/互操作与错版本用例锁定，不自行协商/降级算法。
建立加密后先交换永久固定 JSON 发现帧 `{"kind":"versions","versions":VersionInfo}`，它在业务帧解码之前处理，即使 TUNNEL_VERSION 不匹配也能比较；双方严格相等后才接受业务帧。该发现 record 不带凭据。握手算法本身将来不兼容时，旧端只能报“无法验证/无法连接”，不得按未认证版本自动信任新算法。

业务 record 格式：前 4 字节 uint32 big-endian 是 UTF-8 JSON metadata 长度，其后 metadata，再后是可选原始 bytes。metadata 最大 8 KiB；只有 `body` 帧可带 bytes，长度须等于 `size`。字段和状态机第 3 期做 fixture → 校验器 → schema；下表是必须支持的语义：

| kind | 字段与语义 |
|---|---|
| `request` | `id`（本连接递增正安全整数，不复用）、`method`、`path`（含 query 的相对 `/api/…`）、`headers`（字符串二元组数组）、`apiVersion`、`tunnelVersion`；不含正文 |
| `response` | 同一 `id`，`status`、`headers`、两个版本；每请求一次；头不代表业务结果已完整收到 |
| `body` | `id`、`direction: request|response`、`size` 与原始 bytes；按方向顺序，受 credit 限制 |
| `end` | `id`、`direction`；空 body 也发 end；204/HEAD 禁止正文 |
| `credit` | `id`、`direction`、`bytes`；接收方消费后增量授信，不得负值/溢出 |
| `cancel` | `id`、`reason: aborted|limit|timeout`；双方终止请求/响应 reader、AbortController 与待发队列；不是事务回滚 |
| `error` | `id`、固定传输 `code`，不冒充 HTTP 业务响应；非法序列关闭整个隧道 |
| `ping` / `pong` | `nonce`；20 秒一次，60 秒未收到匹配 pong 关闭，独立于业务 SSE |

推送不另造第二套业务消息：`GET /api/stream` 的 `text/event-stream` body 经相同帧流式传送，Web 的事件源适配器解析 SSE；第一条 ready 含版本，验证后才向 `PushStream` 宣告 ready，业务事件不得先到缓存。原有 15 秒 SSE ping 保留。重新连接重新订阅并走 `ServerSync.afterReady` 补拉，relay 不存历史。

背压：每方向每流初始 credit 为 0；接收方允许接收时授信最多 256 KiB，消费后补还，未消费窗口不得超过 256 KiB。每隧道最多 16 个并发请求（其中最多 2 个 SSE），所有接收/待发队列合计最多 4 MiB；单 WS bufferedAmount 高水位 512 KiB、低水位 128 KiB。读不到 credit 时不 pull 上游，关闭释放所有 reader。控制帧预留 64 KiB，有限的 credit/cancel/ping 优先，但不改变 Noise record 顺序。超限只关肇事通道，不能淘汰别的设备。Server 的 SSE 总线目前是 fire-and-forget，第三期要加有界事件队列；慢订阅者超出 1 MiB 就关闭自己的流，让重连补拉，不能无限挂 write promise。

发送语义：业务 mutation 默认不重试。`request` 未交给 WS.send 前断线，报告“未发送”；交给 WS.send 后，直到完整收到 response + end 并成功读取预期响应，任何断流/超时/取消均为“结果未确认”。WS send callback、relay 确认和 response 头都不是执行确认。完整 HTTP 错误按业务错误显示；结果未知不推断失败、不自动再发。重连先补拉数据、保留该操作提示供用户判断。GET/HEAD 可由查询层重新请求，POST options 也不在通用隧道层自动重发。记录发送状态仅在内存，不创建假幂等键。

### Server 入口、凭据与撤销

第 3 期为 `createHttpApp` 加仅进程内可信的请求上下文（例如 Hono Env Bindings 的私有对象，由 runtime 闭包持有；网络适配器不能从请求构造该对象）。连接器只能通过 `dispatchTunnel(request, tunnelContext)` 调 API 子路由；本机 HTTP 与隧道均进入同一业务/鉴权层。第 4 期删掉 `isPublicIngress(header)` 作为安全决策的用法，header 不得覆盖上下文。

先验证原始 path 再构造 URL：拒绝绝对 URL、`//`、反斜线、NUL、fragment、点段、编码斜线/反斜线与畸形百分号；只接受一次规范编码后的 `/api/` 路径。拒绝 `/api/auth/login` 的所有方法、非 `/api` 路由和本机管理面。只转发 content-type、accept、range、if-range 及白名单 cookie；丢掉 host、origin、referer、forwarded、x-forwarded-*、x-vibench-ingress、connection/upgrade 等来源与逐跳头。内层 origin 由连接器根据受信配置设置，真实 WebAuthn clientData 的 origin 仍必须独立验签，不能因“来自隧道”跳过。

匿名只放行：`GET /api/version`、`GET /api/auth/methods`，以及现有 `POST /api/auth/passkey/{login/options,login,link,register/options,register}`。第 4 期的配对元数据仅由有效 token 的 link 接口返回（需先验 Noise）；不匿名泄露主机名。其余逐请求验证 cookie，连接建成不等于已登录。隧道只接受 passkey 创建的登录，不能把窃取的本机密码登录 cookie 当远程凭据。

保存分三处：

- 主机 `.live/relay/registration.json`：schema 1、relay URL、hostId、credential、enabled、membership、generation；目录 0700、文件 0600，原子写，输出与日志不含 credential。dev 用自己的 state dir，不能默认落到 live。
- `.live/relay/noise-key.json`：独立静态密钥，第 3 期生成；升级、开关不换密钥，损坏不自动重新生成。密钥恢复与数据库/注册备份一起演练；换密钥保留 hostId，设备会身份校验失败。
- `<stateDir>/control.sock`（live 下是 `.live/relay/control.sock`）：运行态管理入口，重启重建，不作资格真值。没有在线状态快照：只有 socket 活着、能应答时，状态命令才报告连接和计数；否则只报告持久化的资格。

第 2 期完成 registration 与 control；第 3 期接 data；第 4 期完成登录管理。连接器后台启动，失败只影响自身状态，本机 listener、Dispatcher 与健康检查不等待 relay。`pnpm live relay on|off|join|status|leave` 通过 Server CLI + Unix socket/离线持久文件执行，不停止 live。开关成功要持久化再确认；on 重启不改，off 立即切断所有 data。live deploy 只传入正确 state dir，不覆盖 registration，不隐式发布托管 Web。

登录撤销：扩展 Authenticated 带内部 `loginHash`、`passkeyId`、`expiresAt`，绝不返回给 Web。注册表以 loginHash/passkeyId 跟踪全部隧道与本地 SSE。删除 passkey 的事务同时删登录/关联推送订阅，提交后同步发撤销事件，关闭所有相关 reader/WS（包括不再主动发请求的客户端）。logout 仅撤销当前 login、不删 push；到期定时器关闭流；外部 CLI 重设密码须经运行中 Server 的本机控制入口触发撤销，离线改库下次启动自然无旧流。推送重试队列发送前重查订阅仍存在，已发给推送服务的通知无法撤回。

### 配对、登录与推送的跨期契约

第 4 期配对信封拟为 `https://app.vibench.dev/#offer=<base64url UTF-8 JSON>`，JSON 固定版本 `format:1`、`relayUrl`、`hostId`、`hostPublicKey`、`token`；不含主机名或登录 cookie。严格长度/URL/32-byte key 校验，整个粘贴输入最多 8 KiB；origin、relay allowlist 与构建配置核对，不能自动导航到 offer 指定的新网页。第 4 期 spec 再冻结具体校验与错误契约。浏览器清 fragment 前只读进内存，握手并验加密版本后才将 token 发给 link 接口；其成功结果可带经主机确认的名称。已配对时拒绝覆盖，存储清空后的新 offer 可以只导入定位/pin，再用已有 passkey 登录，不因 token 已用就强迫再注册。

user handle 为域分隔后的 `(hostId,userId)` UTF-8 长度前缀编码的 SHA-256（32 bytes），避免串联歧义和 WebAuthn 长度超限。注册/登录均查本机当前 RP；旧 RP 记录保留在列表但不可在新 RP 使用。迁移不能把旧 rpId 改成新值假装钥匙已迁移；当前 RP 下的旧 user handle 兼容规则由第 4 期按现存凭据记录显式决定。首次建立共享 RP 的新凭据用新 handle；重新加入 hostId 改变要重配，客户端不自动信任。

第 5 期 HTTP 契约先改 `PushNotice` 为稳定外壳 `{apiVersion,hostId,notice}`：hosted 订阅 hostId 非空且为注册时主机 ID，本机入口订阅可用 null（未加入 relay 也能通知）；notice 才是现有 enabled/test/attention 联合体。SW 先校验壳和版本，再读业务内容，未知版本显示通用通知且点击回入口。已知壳中的旧 hostId 只能提示来自旧主机，不得跳当前主机同名 Issue；null 仅本机模式接受。tag/topic 派生需按主机隔离，不能只用 Issue ID。订阅新增 passkeyId 与 deliveryScope/local-or-hosted、注册时 hostId，不能因重新加入中转把旧订阅悄悄归到新 hostId。退出保留订阅；断开尽力退订及本地清理；删除 passkey 删其所有设备的订阅和待重试任务。第 5 期 spec 负责迁移（既有本机订阅保留，无法可靠归属的旧远程订阅需重新开启）、固定载荷和完整测试。

### Web 对接与产物

runtime 注入 `transport.fetch` 和 `transport.createEventSource`；版本闸门包裹两者，包括直接读取产物。提供 `state/watch/connect/disconnect` 给 UI，具体 hooks/组件由 Web 任务设计。第 1 期先做通用版本闸门，第 3 期接到隧道，避免重写两套。

IndexedDB 按 `(relayOrigin, hostId, pinnedKey)` 保存唯一配对和登录。cookie jar 只支持 `vibench_session`、`vibench_preauth_login`、`vibench_preauth_register`：名称/路径固定，Max-Age/Expires 到期或删除，禁止 Domain 扩张与任意 cookie；预认证只在内存，长登录在 IDB。response.headers 中多个 Set-Cookie 保持数组，消费后从业务 Response 去掉；永不写 document.cookie。初始化 IDB 失败不得假装持久化成功；配对 token 只保存在当前流程内存，清 fragment 后不持久化它。

每标签自己建隧道，不引入 SharedWorker 兼容前提。BroadcastChannel 只传 `generation` 与 `disconnect/logout/credentials-changed`，不广播秘密；IDB 事务持久 generation，断开先递增并清资料，再取消各标签请求、清查询/草稿/blob。每次回前台及提交 mutation 前读 generation，迟到响应不得复活凭据或跨主机写缓存。BroadcastChannel 不可用时用无秘密 localStorage storage-event 通知并在前台重查；通知 SW 也读同一 host 归属。跨标签并发写 cookie 用 generation + 登录 revision 比较，logout 的墓碑优先于旧续期响应。

产物上限：文本仍只预览前 1 MiB；图片/PDF/HTML/SVG 预览下载前先查大小，最多 10 MiB，大小未知同样按累计 10 MiB 硬停止；图片在完整解码前读取尺寸，像素上限 20,000,000；无法先确认尺寸则只下载，第三期用超大尺寸小文件测试，避免压缩炸弹。HTML/SVG blob 仅无 allow-scripts/allow-same-origin 的 sandbox iframe，禁止新标签；移除 iframe 后 revoke blob。超出预览上限仍提供下载，不能改为无限 blob。

大文件下载使用本 origin 的一次性 `/__download/<随机标识>`：SW 仅拦截这条下载路径，从拥有隧道的页面经 MessageChannel、credit 流式取得字节，输出 attachment Response；标识短命、单次、绑定 client 与 pairing generation，不带凭据，页面关闭即失败。SW 不缓存页面或业务字节、不自行存放/使用登录凭据。服务器/Caddy 的同路径直接 404，不能 fallback 出登录页或把路径当外部代理。这是下载流适配，不是离线壳。第 3 期必须在 Chromium/WebKit 原型验证取消、背压和大文件内存；iPhone 仍待第 6 期真机。若目标浏览器不能流式落盘，不得无声回退大 blob；交协调者决定替代下载能力，不能声称大文件验收通过。

### 版本与发布

静态 Web 位于新加坡 legacy-web，中转位于香港 vibench-hosted，各自复用现有 Caddy。relay 独立系统用户仍限制香港本机权限；跨机后不持有静态发布密钥，静态发布方与 旧静态主机 root 仍是可信端点。旧静态主机 的 SSH 走 中转主机 跳板，须禁止 agent forwarding、保持 host key 校验，不能宣称两台 root 失陷风险彼此独立。

`API_VERSION`、`TUNNEL_VERSION` 从 1 开始只增不减，定义在 connection/version；`VersionInfo` 固定为 `{ apiVersion:number, tunnelVersion:number, dispatcherProtocolVersion:number, build:string }`，正安全整数，build 是非空短字符串（开发 `dev`，发布 git SHA）。`GET /api/version` 无登录、no-store、不受业务版本头限制。新旧格式都不得扩展这四字段的含义；解析失败显示无法连接。Dispatcher/build 仅诊断。

所有 `/api` 响应（含错误/文件/204）带 `X-Vibench-Api-Version`、`X-Vibench-Tunnel-Version`。发起业务请求带相同两个头，Server 在解析 body、鉴权副作用、业务执行前拒绝不相等；事件源用 query 传版本，ready 中再带 VersionInfo。版本缺失的引导与健康检查例外、固定错误格式、指纹清单见第 1 期 spec。Web 在解析 JSON/消费流/缓存写入前检查响应版本；后台回前台、重新建流、隧道重握手都重查。混合方向（API 新、tunnel 旧）不猜谁该升级，显示两组版本及“版本组合不匹配”。

只有加密后确认的主机版本能触发托管页面的一次自动 reload；记录键是 `(relayOrigin,hostId,apiVersion,tunnelVersion)`，跨刷新保存，先存草稿，失败则只提示手动刷新。主机新时一次 reload 后仍不符则阻止；主机旧时直接阻止；本机只提示刷新。版本 mismatch 不触发登录、mutation 重试或数据清空。首次引入版本机制之前的旧代码不会凭空懂新提示，部署该基线时需手动刷新一次；以后由机制保证。

结构指纹包含 `packages/http/src/**/*.ts` 的类型（HTTP、推送、Web Push）、Server 请求 zod/schema 文件和单独声明的路由/状态码契约清单；版本常量、格式/注释不进入指纹。它只防忘改结构，不能验证字段含义。每个 API_VERSION 对应不可覆写的已提交基线，不能同版本“更新快照”绕过。隧道帧/外层 relay 各有独立 fixture/指纹，不绑 Dispatcher。

发布布局、上传校验与失败回滚见第 2 期 spec。核心是 `/srv/vibench-web/releases/<build>/` + 原子 `current` symlink，所有版本 hashed assets 放共享只增资源池，保留至少 30 天且至少最近 5 个版本；回滚只切 shell 指针。HTML/manifest/SW no-cache，assets immutable；旧资源保留不是托管多份可选业务页面。两条独立命令：`pnpm hosted deploy` 与 `pnpm live deploy --yes`，互不调用。

### 测试环境与故障注入

第 2 期 relay 测试用临时 SQLite、loopback 随机端口、假主机/设备，不连真实 Mac。第 3 期新增 `pnpm stack up --hosted`，在现有 guardian 管理下增加 relay 与托管 Web，全部状态目录/端口独立，不读 `.live/`；localhost origin/RP 供浏览器，生产 build 禁止这些覆盖。无 Agent 的 transport 测试默认跑；真正启动 Agent 的场景保持原有 E2E 开关。

新增 stack 子命令为 `relay kill|start`、`relay fault <模式>|clear`；不复用现有 `tunnel pause`（它是 Vite 到 Server 的 TCP 中继）。模式包括篡改第 N 个 record、重复/交换 record、替换响应主机密钥、只断设备/主机方向、丢 response 后断线、半开、慢消费者、quota、明文版本谎报及真实端版本错位。生产 relay 无故障注入 HTTP 路由，控制仅在测试 harness。抓 relay 解 TLS 后的 WS 帧证明无业务明文；只抓外层 TLS 不算证据。

验收记录要区分：自动化、Storybook、本地真实 Agent、iPhone 4G。Server 会话相关改动按 `acceptance.md` 走隔离 stack；截图归档 `tmp/<date>-<task-name>/`，释放浏览器与子进程。第三期交接前必须验证大文件流内存不会随文件总长度增长、取消释放 reader、匿名连接不会拖死本机 API。

### 分期定稿与建议的任务拆分

PRD 分期段仅更新了用户授权的双机部署位置，其余保留；这里定本轮派发顺序。第 2 期生产部署仍需用户批准，iPhone 试验由用户操作，不成为当前无人值守任务的阻塞条件；完整 passkey/push 真机要等第 4/5 期。此差异交协调者回写 PRD。

| 期 | 范围 / 依赖 | 总 plan 验收编号 |
|---|---|---|
| 1 | 版本契约、Server 闸门、Web 旧页提示；独立 | 16、22 的版本基础，21 回归 |
| 2 | relay 准入/control/data 转发、主机加入/开关、托管构建发布与待批部署方案；依赖 1 的版本契约，Web 可在 1 Web 后串行 | 18、19（假端）、24–28；23/10 的控制基础，尚不含配对 UI |
| 3 | Noise、HTTP/SSE 隧道、版本二次核对、存储/产物、隔离 stack；依赖 1、2 与 Noise 报告 | 11–14、16–19；20 的连接/产物部分 |
| 4 | 配对、RP/user handle、登录/撤销、跨标签断开；依赖 3 | 2、3、6、7、15、20、21、23；真机项先自动等价测试 |
| 5 | push 订阅授权、通知版本/主机与 PWA；依赖 4 | 1、4、5、6、7、20 的推送部分；真机待 6 |
| 6 | live 部署、无人值守与 iPhone 4G；本轮不执行 | 1–10 全部实机 + 21、22 实际部署 |

建议任务（总同时写代码最多两人，根/共享包文件串行交接）：

| 任务 | 类型 / 文件归属 | 依赖、可并行关系 |
|---|---|---|
| V1-S | 后端：connection/version、http 契约，Server 版本，指纹 | 先交共享包，再交 Server；与 R2 可并行但不同时改共享包 |
| V1-W | 前端：apps/web 版本闸门、草稿、故事 | 签收 V1-S 后；可与 R2 并行 |
| R2 | 后端：connection/relay、apps/relay | V1-S 共享包之后；与 Web 任务并行 |
| H2 | 后端：apps/server/relay 准入与 CLI；deploy/live 控制转接 | R2 契约签收且 V1-S Server 结束；与 W2 并行 |
| W2 | 前端：apps/web 托管构建/启动壳、SW 构建验收 | V1-W 结束；可与 H2 并行，不写 deploy |
| D2 | 后端：deploy/hosted、根命令、运维仓库 Ansible 方案、部署文档 | R2/H2/W2 签收；deploy/live 交还后才能开始 |
| S3–5 | 后端：后续三份 spec | Noise 报告 + 本次设计 + 第 1/2 期实际接口；不替实现任务改共享文档 |
| T3-S → T3-W | 后端共享 crypto/tunnel、Server、e2e → 前端连接/产物/故事 | Server/协议签收后前端；e2e 单独约定所有权，勿与两端同时改 |
| A4-S → A4-W | 后端配对/登录/撤销 → 前端页面与跨标签 | T3 完成；顺序签收 |
| P5-S → P5-W | 后端推送授权/载荷 → 前端 SW/通知/主屏幕 | A4 完成；后端可与 A4-W 并行，Web 串行 |

### 实施步骤与文档责任

- [x] 第 1 期按 [版本 spec](api-version.md) 实现并签收。
- [x] 第 2 期按 [relay spec](relay-service.md) 实现，提交可审部署包（真实构建复演与 VPS 部署见下一条）。
- [x] 第 2 期 VPS 部署：2026-10-29 部署 `ed2582d` 到 vibench-hosted（中转）与 legacy-web（托管 Web），记录见 `私有归档·2026-10-29-hosted-relay-publish-cc.md`。
- [x] 结合 hpr-noise 结论及实际接口写第 3–5 期 spec，由协调者审阅。
- [x] 依次完成隧道、配对、推送（见上面三份 spec）。隧道（第 3 期）2026-10-30 签收，tunnel-spec 步骤全勾；配对（第 4 期）2026-11-02 签收，pairing-login-spec 步骤全勾（`e4d7ae7`…`efb4024`，总结 `私有归档·2026-11-02-hosted-relay-pair-*.md`）；推送（第 5 期）2026-11-03 签收，hosted-push-spec 步骤全勾（P5-S `37df15a` `091b1b6`、P5-W `0083de1`、P5-I `5d9dc03`，2026-11-02 起全由 Claude Code 做，不等 Astra）。安全审阅（`kb/reviews/2026-11-02-hosted-relay-security-review.md`）的中转、Server、Web 修复已签收（`c21fde2` `2072a96` `ed62dc9` `e8450ba`，`API_VERSION` 5）；部署那几条和生产中转升级另经用户批准。升级后每台设备要在账号页重新开启一次通知（旧订阅随迁移删除）：只对 dev 的测试数据成立，live 从没有过推送订阅表，第 6 期部署时这条迁移是空操作；真机清单见 `私有归档·2026-11-03-hosted-relay-push-int.md`「第 6 期真机清单」。
- [x] 第 1–5 期开发与 dev/stack 验收收尾，汇总未做的真机项目；第 6 期另行授权。2026-11-03 收尾：生产中转升级到 `c21fde2`（`adafe7a`）；按用户决定，本机入口只认密码登录、通行密钥登录 30 天并滑动续期、敏感操作和新建推送订阅要 5 分钟内的 Face ID（Server `045c633` `5fbcce8` `342cc28` `2e0b3a7`，Web `ad91dc4`，`API_VERSION` 7）；部署加固（审阅第 8、9、15 条、D-O6）出审批包 `deploy/hosted/proposal/harden-approval.md`（`b486339`），待用户批准。真机项目：`私有归档·2026-11-03-hosted-relay-push-int.md`「第 6 期真机清单」和 `私有归档·2026-11-03-hosted-relay-login-web.md`「第 6 期真机清单补充」。托管 Web 重发（API 7）随第 6 期的 live 部署一起做，版本要和 live 主机一致。
- [ ] 第 6 期上线与整体验收，按 [上线计划](../2026-11-03-hosted-relay-rollout.md)。2026-11-03：部署加固上线（中转 `b486339`，`9745c73`）；live 从 `04d0700` 部署到 `5fe87fc`、托管 Web 按同一提交重发（API 7）、live 加入线上中转（`da558e4`）；无人值守实机验收 U0–U14 全部通过（`私有归档·2026-11-03-hosted-relay-p6-accept.md`）。待：iPhone 验收（用户，上线计划第 4 节）；验收 9 和 22 推迟（`kb/next-up.md`）。

实现任务更新自己模块的 AGENTS、`server-api.md`、`storybook.md`、`stack.md`/`e2e-scenarios.md` 与 `deployment.md`；共享文档由协调者指定单一写者，不并行编辑。协议的 fixture/schema 与契约同步；共享包、根配置按项目规则单独提交，依赖与 lockfile 立即提交。

### 跨期风险与待定

- hpr-noise 已交付 noble 2.4.0 专用 NK 选型与三端向量证据；本设计已对齐其窄接口与原生长度限制。第 3 期仍需正式实现、集成测试与独立安全审阅，原型不代表产品通过。
- 大文件下载在 WebKit/iOS 的流式落盘行为尚未证实；第 3 期先原型，不能以 Chrome 成功替代 iPhone。
- relay 匿名资源隔离保证“不驱逐既有合法连接”，不保证洪泛时新合法设备永远能接入；IP 共享 NAT 也可能误伤新连接。限值是首版可调工程参数，需压力测试记录。
- 只撤销资格不能远程删除已配对设备资料；重新加入得到新 hostId，必须重配。invite 回包丢失可能留下孤儿资格，按第 2 期 spec 由管理员撤销处理。
- iPhone 安装、Face ID、推送、4G 长连接、冷启动与无人值守均未验证；本轮不操作 live、不改系统、不代替用户做真机。
- 共享部署仓库要求 Ansible、OSS 备份和站外监控；审批包必须覆盖这些，不能只上传二进制和改 Caddy 两行。

- 静态首次下载改走新加坡（用户最新决定），大陆 4G 的冷启动可能更慢（推测）；与香港业务连接分开测 DNS/TLS/TTFB/资源加载、冷热启动，不以 relay 延迟代替静态性能。
