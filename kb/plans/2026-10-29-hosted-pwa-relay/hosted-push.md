---
created: 2026-10-29
tags: [hosted-pwa, web-push, authorization, specification]
---

# 托管推送：订阅授权、版本与主机归属

属于[总 plan](index.md)第 5 期，依赖[配对登录](pairing-login.md)与[隧道](tunnel.md)，改造[上一轮 Web Push](../2026-10-28-public-access/web-push.md)。此文是待实施设计，不代表 iPhone 或生产线路已验。

## PRD

### 目标与范围

用户在托管 App 开启通知，由主机直接发送；点开回到同一主机的 Issue，未登录先登录。退出后继续通知，断开或删除授权钥匙后停止后续通知。旧主机和未知格式通知不能把用户带到当前主机的同名 Issue。本机入口继续支持通知。

沿用已有等待事项过滤、摘要、一次等待只发一次、代理、VAPID 和 PWA 图标。不新增云端推送中介、离线页面缓存或主机离线告警。已交推送服务的通知无法撤回。

### 验收标准

1. hosted 与 local 的订阅都有正确归属；hosted 订阅只能由有效通行密钥登录建立，删除钥匙删除其所有设备订阅及待重试任务（总标准 6）。
2. 退出登录保留通知；断开主机后停止该浏览器显示旧主机业务内容；离线退订未确认有说明（7）。
3. 正常通知显示既有内容，点击经连接/版本/登录闸门后到原 Issue；旧主机只提示来源已不同，不跳同名 Issue（4）。
4. 未知版本/格式只显示通用通知，点击回入口，不解析未知业务结构；页面和 SW 分别校验（版本规则）。
5. 开启/拒绝/不支持/旧主机/未知版本/退订失败均有逻辑测试和故事；本机通知不要求加入中转（20、21）。
6. hosted manifest/SW/图标和严格 CSP 构建通过；SW 除 T3 下载外不拦截业务/页面。iPhone 安装、通知时延、后台恢复与安全区由第 6 期逐项实测（1、4、5）。

## Tech Design

### 现状与任务边界

`domain/push.ts` 按用户保存订阅，endpoint unique，首次 enabled、人工 test、issue.updated 触发 attention；attempt 在发送前查行是否存在，30 秒重试一次。`sameSubscription` 目前只对 id/keys，尚不检查授权 revision。`noticeFor` 将旧业务 payload 控制在 3000 bytes。`sw/handlers.ts` 当前只保存 path，点击优先任意已有窗口；必须改成携带主机并双重核对。`push-client.ts`、账号 NotificationSection、manifest 与 SW 注册可复用。

- **P5-S（后端 Astra）**：`packages/http/src/push.ts`、connection API_VERSION/指纹、`apps/server` schema/迁移/PushService、删除 passkey 事务接入、HTTP 上下文、相关测试；契约先单独提交。可在 A4-S 签收后与 A4-W 并行，不改 Web。
- **P5-W（前端 Claude Code）**：P5-S 和 A4-W 签收后，仅 `apps/web/**` 的 push-client、IDB 非秘密通知归属、SW、通知路由、账号状态、故事/构建。
- **P5-I（后端 Astra）**：双方结束后独占 `apps/e2e`，假 sender+真实 hosted stack 验证完整授权与通知点击路径；协调者分配文档写者。安全审阅中推送部分在本期补验，不重跑已经同代码验证过的全量。

### 数据与授权

`push_subscriptions` 新增：

- `passkeyId` nullable，引用 passkeys.id ON DELETE CASCADE；`deliveryScope` 为 local/hosted（决定 16：没有 legacy）；`hostId` nullable，保存建立时的 hostId，绝不随着 relay 注册文件变化回填；`authorizationRevision` 正整数，初值 1。
- hosted 必须非空 passkeyId、hostId，并等于当前登录和主机；local 的 passkeyId、hostId 都为 null，由本机入口建立。数据库 CHECK 约束保证这两种组合。
- 归属只从 A4 的受信 ingress 与 Authenticated 推导，不接受 body 提供 passkeyId/hostId/scope。服务端方法 subscribe 接受完整认证上下文，不能再只传 userId。
- 同 endpoint upsert：同用户/同 scope/同 host/同 passkey 才更新 keys；keys 变化递增 revision。不同授权返回 409 push_subscription_scope_mismatch，要求本机 unsubscribe 后重新显式开启，不能悄悄把旧订阅换钥匙。
- rename/delete/test 仍校验用户归属；local 可管理该用户全部设备；hosted UI 可展示授权列表，但不能用伪造请求将某行改到另一主机。test/发送禁止已失效 hosted 身份（主机 ID 或钥匙不再是当前的）。

删除 passkey 在 A4 同一事务删除关联订阅（外键/显式删除均可，测试覆盖），提交后撤销事件取消其订阅 ID 的 retry timer。logout 不删订阅；重设密码只撤销登录，既有通知规则保留。leave/rejoin 后 hostId 不同，旧 hosted 订阅停止发送并删除；只 relay off/临时离线不等同断开设备，通知仍由主机发送，仍可提醒用户有待办。

每次 attempt（包括 retry/test）重新读取当前行并验证 revision、keys、hostId 与 passkey 仍有效，然后才调用 sender；异步前后不复活旧行。重试任务携带 subscriptionId+revision，不携带永久有效的授权副本；移除、重新开启、钥匙删除后旧任务不发送。已经进入 sender 的请求无法撤回，在撤销测试中区分“提交前已开始发送”和“提交后新启动发送”。计数/失败写入带 revision 条件，旧 410 不能误删新的订阅。

### 旧订阅迁移与本机保留

按决定 16 改写（2026-11-02，P5-S）：上一轮的推送订阅从未部署到 live，旧行只在 dev 的测试数据里，不做迁移、legacy 状态和认领。迁移 `push_scopes` 删除全部旧订阅（`-- vibench:removes-rows push_subscriptions`），保留 VAPID 密钥和 Issue 的去重标记，不补发历史等待；表重建后带上新列和 CHECK 约束。各设备在账号页重新开启通知即可：浏览器里仍有的旧 PushManager 订阅在 Server 列表里找不到，按下文「开启、断开与主屏幕」的对账退订后重新开启（VAPID 没变，也可以直接用同一 endpoint 重新提交，得到一条新订阅）。没有「需要在原设备重新开启」的界面。迁移已在 dev 库的拷贝上演练，不读 live。

### HTTP、载荷与版本

先改 `packages/http`，API_VERSION 在实施时当前值上递增，更新 api-contract.ts、追加指纹；TUNNEL_VERSION 不变。沿用 push 五条 API 和输入 `{endpoint,keys,name}`，输出 PushSubscriptionView 新增 `deliveryScope:'local'|'hosted'`、`hostId:string|null`、`requiresReenable:boolean`（hosted 的主机 ID 或钥匙不再是当前的：不发送，要在那台设备上重新开启）；不输出 passkeyId/keys/revision。requiresReenable 的订阅 test 返回 409 push_reenable_required；scope 冲突使用上述 409。DELETE 不存在仍 204。

把现有业务联合体改名 `PushNoticeContent`，新的 `PushNotice` 为固定信封：

```ts
interface PushNotice {
  apiVersion: number;
  hostId: string | null;
  notice: PushNoticeContent;
}
```

信封三字段的类型/语义固定；apiVersion 是正安全整数，hostId 为合法 rh_ ID 或 null。notice 是旧 enabled/test/attention 联合体，仅在版本相等时解析。hosted 用订阅保存的 hostId，local 用 null，即使主机加入中转也不改变本机通知归属。不放任意 URL、relay 地址、token、cookie 或公钥；连接资料只从本机存储取得。

每条最终序列化信封 UTF-8 ≤3000 bytes（预算含外壳），多字节/转义字符须测。沿用内容截短与一次等待标记；不能只测内层 notice。hosted 与 local 的同一事件分别按订阅生成外壳。tag 用 `vibench:<hostId或local>:<issueId>`；推送服务 topic 用 `base64url(SHA256(UTF8('vibench-push-topic-v1\0'+scope+'\0'+(hostId??'local')+'\0'+issueId))).slice(0,32)`，满足 32 字符上限并跨主机隔离；enabled/test 不设 issue topic。TTL=86400、urgency=high、代理和 aes128gcm 不变。VAPID 密钥仍在主机库，正常升级不轮换。

### SW、点击与多标签

P5-W 与 T3/A4 共用 IDB schema 的公开小记录：`{generation,activeHostId,mode,notificationEnabled}`；SW 只读这条，不读取 session、pin/token 或业务缓存。disconnect 事务将 notificationEnabled=false、activeHostId=null；开启通知成功才置 true。不能因为 SW 读存储失败默认信任当前通知。

收到 push：限载荷大小（≤8 KiB 输入）、解析固定信封，先查版本再解业务。未知格式/缺外壳/版本不同只显示“Vibench 有新的待处理事项”，点击入口；若能从固定壳识别合法 hostId，仍保留用于点击归属检查。known hosted 的 hostId 与 activeHostId 不符或通知已关闭，不展示 Issue/项目正文，改“这条通知来自之前的主机”；无法读取归属用通用通知。实现先看外壳归属、再看版本（P5-W `0083de1`，P5-I 核对）：外壳是别的主机（或托管页收到 null）时，即使版本不同也说「这条通知来自之前的主机」，同主机版本不同才是通用通知；两种都不带正文。local 只接受 hostId=null；hosted 不接受 null 为当前主机。浏览器 userVisibleOnly 情况仍显示一条无业务内容的通用/旧主机提示，不承诺已排队通知静默消失。

Notification.data 固定为 `{kind:'vibench-notice',hostId,apiVersion,path}`；path 由已验证 notice 的 Issue ID 在本地生成，未知格式为 `/`。不把 payload 的任意 path/URL直接传 openWindow。点击时关闭通知，再读当前归属，核对 generation；用同源 `/notification?host=<编码ID或local>&version=<正整数>&issue=<已校验ID>` 作安全入口（未知 notice 只到 `/`），该入口没有秘密。旧 host 跳旧主机说明页，不能自动配对/切换/读取当前同名 Issue。通知 click 与页面接消息都校验，不能仅在收到 push 的时刻判断一次。

已有窗口只选同 origin/scope 的 WindowClient，发送结构化 intent 后 focus；页面收到时重新读 IDB/generation，经 Noise→版本→登录闸门后才导航。无窗口 openWindow 同源通知入口；URL 里的 host/issue 仅为意图，不改变配对。登录 next 保留的是主机绑定 intent，换主机即失效。SW 与页面任一旧版不认识 intent 时退回入口；不为了支持旧通知恢复旧业务格式解析。收到旧版 `{path}` 消息也不能盲跳。

### 开启、断开与主屏幕

沿用账号页权限检测：iOS Safari 提示先加到主屏幕，standalone 才允许开启；请求权限/subscribe 必须用户点击。使用 hosted 构建的同 origin `/sw.js`、manifest id/start_url/scope=/ 和图标，无配对 fragment。保留安装探测页与生产账号流程的明确区别。

一个 origin 的 PushManager 订阅只能用一把 VAPID key。配对 B 前先处理 A 的浏览器订阅：比较 applicationServerKey，不相同先 unsubscribe 成功再 subscribe；失败显示通知尚未关闭/无法开启新主机通知，不能覆盖说已开启。A4 断开即本地关闭通知标记，无网也清凭据；远端 DELETE 尽力 3 秒、浏览器 unsubscribe 结果分别记录。unsubscribe 失败只保留“需清理浏览器订阅”非秘密标记，不保留 A cookie 来重试远端管理。以后打开账号页再尝试退订；旧通知由 SW 归属保护。在线服务端已删与浏览器已退订是两件事，UI 不混为一谈。

账号页读取 PushManager 与 Server 列表对账：Server 无该 endpoint 则本机退订；该 endpoint 是 requiresReenable 的托管订阅时，先退订再在当前登录下重新开启。退出不关闭标记，未登录时照收，点击后重新登录。删除钥匙后浏览器未收到主动事件也无新业务推送；已经送达的通知不声称撤回。

SW 原来的 push/click 能力与 T3 下载 fetch 例外共存，不能以旧 spec “没有 fetch listener”的断言误删下载功能；新断言是只有 `/__download/` 被处理、不缓存页面/业务。local 与 hosted 同源码分别构建，`sw.js`/manifest no-cache，哈希 assets immutable（发布配置归 D2，不在 Web 任务越界改 deploy）。

### 实施步骤

- [x] 1. P5-S：先写绑定/迁移/撤权/重试/最终载荷预算行为测试；改 http/版本基线，契约单独提交。
- [x] 2. P5-S：迁移（决定 16：删除旧订阅，无 legacy 认领）、上下文授权、passkey 删除事务与 retry 取消、hostId 换代过滤；交实际 HTTP 与通知 fixtures 给 Web。
- [x] 3. P5-W：先写信封/归属/点击/旧 SW 消息/VAPID 冲突逻辑测试；接 IDB 与 SW、页面 intent 路由。
- [x] 4. P5-W：通知设置/失效订阅（requiresReenable）/断开状态/主屏幕故事与断言，local/hosted 构建、截图。
- [x] 5. P5-I：真实 Server + 假 sender 的 hosted 测试、浏览器通知处理与多标签竞态；文档和第 6 期清单交接，各改动包一次串行全量与类型检查。

### 测试与验证

| 场景 | 必须断言 |
|---|---|
| 授权 | body 伪造 host/passkey 不生效；密码 cookie 不能建 hosted；同一钥匙多设备订阅删除、另钥匙与 local 保留 |
| 重试竞态 | 第一次 5xx 后删钥匙/断开/换 keys/leave-rejoin，30 秒任务不发送；旧失败结果不删新订阅；发送前重新读 revision |
| 迁移 | 旧订阅全部删除（决定 16），VAPID 与去重标记保留；新列与 CHECK 约束；删钥匙连带删订阅；历史等待不补推 |
| 信封 | enabled/test/attention 的 hostId/version 全覆盖，local null；emoji/控制符最终 ≤3000 bytes，topic ≤32 且主机隔离 |
| SW | 旧裸 payload、未知版本/损坏壳、hosted null、旧 host、存储失败只通用/旧主机提示；未解析未知 notice 的字段 |
| 点击 | 冷开/已有窗口/未登录/版本不匹配/多标签/点击前换主机，同名 Issue 不误开；恶意 path、反斜线、外部 URL 和旧 path-only 消息不导航 |
| 生命周期 | logout 仍可收；disconnect 无网仍关本地显示；unsubscribe 失败不假称成功；A/B VAPID 切换；Server 已删后本机对账退订 |
| PWA/构建 | standalone/权限状态；SW 不缓存页面，仅下载例外；两种构建无秘密、无第三方脚本，通知入口同源 |

使用隔离 hosted stack 的假 PushSender 记录最终加密前 payload，不向真实用户设备发测试通知。它验证授权/载荷，不代表 Apple/FCM 网络送达。浏览器测试直接触发已构建 SW handler 和点击流程，带虚拟通知适配的证据单列；macOS Safari/Chrome 真实 push 可在后续已授权 dev 验收做，不能凭 fake sender 宣称真实送达。

第 6 期交用户的清单：app.vibench.dev 安装/图标/安全区、主屏幕注册登录、Apple 路线一分钟通知、后台/4G 切换、冷开点击回原 Issue、退出后点击登录、删除钥匙/断开后的后续通知停止、旧主机通知、旧页面/SW 更新。记录设备/OS/浏览器、时间、API/build、每项通过/失败，截图归 `tmp/<date>-hosted-push/`，不把 Chromium 手机视口当 iPhone。

### 风险与待定

- 按决定 16，旧订阅（只在 dev 测试数据里）在迁移时全部删除，不做 legacy 与认领；升级后每台设备要在账号页重新开启一次通知。live 从未有过推送订阅，发布说明里写一句即可。
- Browser unsubscribe 失败、已交推送服务的旧消息不能保证撤回；本地关闭标记与 host 检查阻止新页面误开和旧业务正文显示，通用提示仍可能出现。
- iPhone/Apple/大陆网络、SW 更新和 focus/openWindow 行为尚未实测；不在本轮操作 live/VPS 或系统设置。
- 已有图标沿用，不以旧 spec 未勾选的图标决定阻塞本期；若用户要换图另行安排。
