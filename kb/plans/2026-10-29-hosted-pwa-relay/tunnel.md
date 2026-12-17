---
created: 2026-10-29
tags: [hosted-pwa, tunnel, noise, specification]
---

# 端到端隧道：HTTP、实时推送与产物

属于[总 plan](index.md)第 3 期，依赖[版本契约](api-version.md)、[中转服务](relay-service.md)与 [Noise 选型](../../notes/2026-10-29-noise-implementation.md)。本文是待实施契约；第 4 期才开放正式配对。总 plan 的跨期约束继续适用。

## PRD

### 目标与范围

托管网页通过已固定主机身份的加密通道读写业务、接收实时更新、预览和下载产物。中转故障不影响本机入口；重连不重复执行修改操作。先用隔离环境的配对资料和合法测试登录验收，本期不向用户提供绕过配对的生产入口。

### 验收标准

1. 中转解开外层 TLS 后的帧中没有业务、cookie、token 明文；伪造主机、运输记录重放/乱序/篡改都关闭通道，保留原 pin（总标准 11–13）。
2. 隧道不能访问 Dispatcher、Agent CLI、下载管理入口或密码登录，伪造头和路径无效；匿名只可访问必要引导接口（14）。
3. 写操作已执行但回复丢失时显示“结果未确认”，重连刷新数据而不重发（17）。
4. 慢读、巨帧、匿名连接不挤掉既有合法设备；中转重启自动恢复，本机服务独立可用（18、19）。
5. 两个版本不一致时停用；自动刷新只由加密后版本触发；后台返回和重握手重查（16）。
6. 各连接状态、异步产物的加载/失败/取消/超限都有故事和断言（20）；二进制、Range、状态码、取消和背压不丢。
7. 大文件下载按流处理，不因文件变大而线性增长内存；主动内容不执行脚本、不开放新标签 blob。WebKit 不支持时明确记为未完成，不能改用无限 blob 冒充通过。

## Tech Design

### 现状、任务与交接

已落地 `@vibench/connection/version` 的严格解析、比较、两个版本头；Server 428/400/409 闸门和 SSE ready 版本见 V1-S 交接（私有归档 2026-10-29-hosted-relay-ver-server.md）。`connection/relay` 已有 `RELAY_SUBPROTOCOL`、首帧/control/server schema、close codes，见 R2 交接（私有归档 2026-10-29-hosted-relay-relay.md）。不得复制另一套常量。

- **T3-S（后端 Astra）**：新增 `packages/noise/**`、`packages/connection` 的 tunnel fixtures/schema/codec；`apps/server` 的 relay data handler、可信请求入口、流与认证上下文；`apps/e2e` 的无 Agent transport harness。共享包、根配置单独提交；依赖通过 pnpm add，manifest/lockfile 立即提交。
- **T3-W（前端 Claude Code）**：T3-S 实际契约签收后，只改 `apps/web/**`，注入传输、IDB、连接 UI、产物、SW 下载及故事。承接 V1-W 已实现的版本闸门，不重写。
- **T3-I（后端 Astra）**：T3-W 后独占 `apps/e2e` 完成 hosted stack、浏览器跨端/故障/资源验收。可与下一期后端之前的只读审阅并行，不和 T3-S 同改 e2e。
- H2 仍在实现；只依赖下述适配接口，不规定其内部文件名。T3-S 开始前读取最终 H2 总结，验证 on/off/leave、control generation、state dir 的实际接口。

### Noise 实现与生命周期

采用选型报告锁定的 `@noble/curves`、`@noble/ciphers`、`@noble/hashes` 2.4.0，专用 `Noise_NK_25519_ChaChaPoly_SHA256`。生产只导出 `createInitiator(pinnedPublicKey)`、`createResponder(staticPrivateKey)` 和总 plan 的 NkInitiator/NkResponder/SecureTransport 窄接口；不暴露 nonce、ephemeral、CipherState、算法协商或 rekey。固定 prologue 为 UTF-8 `vibench-tunnel-bootstrap-v1`，无结尾 NUL。业务版本不写入 prologue，以允许加密后报告不匹配。

握手两条均空 payload，恰好 48 bytes；paired 后 10 秒内完成，第一次加密发现另限 5 秒。initiator 只有 finish 验证成功后能 seal；responder 的运输数据必须排在 reply 之后。双方复制输入密钥，destroy 不清掉主机持久私钥。失败、超时、断线永久 CLOSED，清两方向和临时材料；JS 仅尽力清零，不承诺消除 GC 副本。

原生 transport 明文 0–65519 bytes、密文 16–65535 bytes，先限长再分配/改变状态。nonce 用 bigint，合法 0…2^64−2，耗尽关闭；测试内部覆盖负数、2^32、2^53 和末端，生产不允许设置计数。F1 的 clear 后透传、F2 的失败复用/超长、F3 的低 32 位回绕均转成正式回归测试。连接边界集中捕获 `INVALID_STATE|INVALID_LENGTH|HANDSHAKE_FAILED|AUTHENTICATION_FAILED|NONCE_EXHAUSTED|CLOSED`，关闭 WS 和全部流，不把原语异常正文发送/写日志。

同向 seal 与 enqueue/send 是同一个串行操作；接收按线上顺序 open。seal 后 send 失败即销毁整隧道，不能回退 nonce。取消流后仍先认证其迟到 record 再丢正文。第一条 NK 可重放，但新 responder ephemeral 使旧运输数据无效；无早期 cookie/token/业务数据。

Paseo 派生核心保留 Apache-2.0、版权、修改说明与固定 SHA；noble 保留 MIT。第三方许可随 hosted 构建产出。两份向量从选型报告的固定 upstream SHA 提取，提交到正式 fixtures，不依赖 tmp 长期存在。

### 固定发现与业务帧

一条 WS binary message 对应一个裸 Noise record，无 base64 包装。第一条加密明文是 UTF-8 JSON `{"kind":"versions","versions":VersionInfo}`，双方各发一次、严格解析，最大 1 KiB。该引导格式固定，不用业务 frame codec；相等才进入 ready。relay paired 的 versions 只是提示，既不阻止尝试权威发现，也不驱动刷新/持久化/凭据发送。所有其他业务帧在 ready 前禁止。

后续明文：uint32 BE metadata 字节长度 + UTF-8 JSON metadata + 可选原始 bytes。metadata ≤8 KiB，整条明文 ≤48 KiB，body bytes ≤32 KiB。JSON 必须对象、已知 kind、严格字段，无尾部垃圾；长度是字节而非字符。先 fixtures 与拒绝用例，再 zod/codec、生成 schema，建立独立 tunnel v1 指纹；首次基线仍 TUNNEL_VERSION=1，之后格式/语义变更加版本。HTTP 语义变化另升 API_VERSION，更新路由清单并追加 API 指纹。

| kind | 冻结字段（除 kind 外）与约束 |
|---|---|
| request | id、method、path、headers、apiVersion、tunnelVersion；id 递增正安全整数，每连接不复用；method 仅 GET/HEAD/POST/PUT/PATCH/DELETE/OPTIONS，path ≤4096 UTF-8 bytes |
| response | id、status（200–599，不含 101/1xx）、headers、apiVersion、tunnelVersion；恰好一次 |
| body | id、direction=request/response、size（1–32768）及恰好 size 原始字节；非 body 不许附 bytes |
| end | id、direction；空 body 也 end；HEAD/204/304 不许正文 |
| credit | id、direction、bytes（正整数 ≤262144）；余额不得超过 256 KiB |
| cancel | id、reason=aborted/limit/timeout；终止双方向、reader 和 AbortController，不是业务回滚 |
| error | id、code=route_not_allowed/request_limit/timeout/internal_error；终止该流，不伪装 HTTP 响应 |
| ping/pong | nonce：最多 64 个 ASCII 字符；只回匹配 nonce；20 秒 ping，60 秒无匹配 pong 关闭 |

headers 是字符串二元组数组，最多 64 项，名 ASCII token、值无 CR/LF/NUL，metadata 总预算优先；多个 Set-Cookie 保留独立项，不按逗号合并。status/header/body 原样语义；content-length 存在则核对累计字节（HEAD 按响应语义不要求正文）。拒绝编码压缩的内层 content-encoding，传输使用解压后的 HTTP 实体，避免双解码与长度歧义。

请求流序列 request → request body* → request end；响应 response → response body* → response end，可在请求结束前拒绝并取消上行。只有 Web 发 request。未知未来 id、重复 response/end、未授信 body、方向错误、非法 credit 都关隧道。正常完成双方 end 后释放活动流；取消/早响应的迟到帧用有界 tombstone（最多 256、30 秒）吸收，仍验证格式和方向但不缓存正文；已分配旧 id 超出 tombstone 时只丢合法迟到流终止帧/正文，不重新建流、不再授信，发送新 request 复用旧 id 一律拒绝。这样取消竞态不需无限保留历史。

每方向初始 credit=0，消费后才补还；每流未消费 ≤256 KiB，每隧道 ≤16 请求（SSE ≤2），总收发队列 ≤4 MiB，其中 64 KiB 留控制帧。WS bufferedAmount 高/低=512/128 KiB，读取无 credit 时停 pull。先择控制帧再 seal，不重排已加密 record。控制帧速率有界（每隧道 100/s、burst 200），防零正文 CPU 洪泛。主机匿名/已登录池各限 16/16 通道（T18 从 8/16 改；NK 同步计算、一次一个，不再单设 2 个握手名额，配对后 3 秒不发首条握手消息即关闭，见 relay-service-spec「限流、队列与计量」）；满额拒绝新来的，不淘汰旧合法通道；队列 30 秒无进展关闭自身。实际 relay 的更小限额先起效，不修改 R2 预算来掩盖问题。

### H2 接口、身份文件与可信入口

H2 提供当前 `{relayUrl,hostId,credential,generation,enabled,membership}` 快照、incoming 事件、control send、关闭通知；秘密只在进程内。T3 handler 收到 incoming 后校验仍为当前 generation，10 秒票据内另建 attach WS，使用已落地 attach 字段与 subprotocol；paired 后运行 responder。off/leave/revoked/replaced/control 关闭立即 abort 所有该 generation data；迟到 attach 不得复活。首次成功验证 passkey login 后报 device_state authenticated；只握手/获取 options 不晋升。登出关闭或降为 anonymous，必须保留 relay 60 秒匿名累计上限。

收尾对照 H2 交接（私有归档 2026-10-29-hosted-relay-host.md）（9a60e10）：当前 control 仍直接 reject incoming，尚未导出上述 data handler 能力；这是 T3 要加的接口，不是 H2 已有 API。特别区分 registration.generation（本机持久配置整数）与 host_ready/incoming.generation（relay 每次 control 的随机字符串）；attach 使用后者，前者只防本地配置变更的迟到回调。不得把两者混用。管理封装已有 start/status/command/close 与唯一 owner，复用它，设备计数由 T3 data registry 补齐。实际管理 socket 为 `<stateDir>/control.sock`，没有在线快照文件；fresh 状态只取活 socket，离线生成 stale 状态，不按总 plan 早期草案另造 `.live/run/relay.sock`。

独立 `<relayStateDir>/noise-key.json`：`{schema:1,privateKey,publicKey}`，两 key 为 canonical base64url 32 bytes，加载验证派生公钥一致。0700 目录、0600 文件、原子写与独占 owner；只在从未建立身份且文件不存在时生成，坏文件停 connector，不自动换身份。on/off、升级、leave 保留 key；复制数据库/registration/key 的恢复演练在临时目录做。H2 配对/状态接口未来只取得 publicKey，不泄露私钥。

新增进程内 `dispatchTunnel(request, context)` 能力，只由 connector 持有，闭包或私有对象验证调用者；网络 listener 永远创建 local 上下文，任何 HTTP 头都不能创建 tunnel context。先验证原始 path，再构造 URL：拒绝绝对 URL、//、反斜线、NUL/control、fragment、点段（含编码）、编码斜线/反斜线、畸形百分号和二次解码别名。query 按路由正常解析，不把 query 内 URL 当目标。只路由明确 `/api/` 面，所有方法拒绝 `/api/auth/login` 和非 API；禁止跳转到外部 URL，redirect 响应按传输错误拒绝。

请求头只接收 content-type、accept、range、if-range、白名单 cookie；两个版本由 frame 显式字段写入版本头，与 path 中版本 query 冲突仍 400。丢 origin、referer、host、forwarded/x-forwarded-*、x-vibench-ingress、sec-fetch-* 和逐跳头。可信 origin 从 Server 配置设置；WebAuthn clientData.origin 仍独立验签。响应只传 content-type/length/disposition/range、accept-ranges、etag、last-modified、cache-control、retry-after、两版本头及 Set-Cookie，不向浏览器转任意 Location/执行型 header。

匿名放行仅 GET version/methods、POST passkey login/options、login、link、register/options、register；其他逐请求鉴权。隧道必须有 passkeyId 的登录，密码 cookie 拒绝，且不能触发 V1 的 loopback 健康豁免。T3 给现有 passkey 路由接通可信 tunnel 分支，旧 header 路径全面删除归 A4；不能靠设置 public header 实现隧道授权。

`Authenticated` 扩展内部 loginHash/passkeyId/expiresAt；隧道在首个有效登录绑定 loginHash，同通道不能切换另一个 loginHash。T3 提供 register/unregister/closeByLogin/closeByPasskey 流注册表接口，A4 接入事务撤销与到期。SSE 本地和 tunnel 都登记；ready 先写后订阅总线，有界事件队列 1 MiB，慢订阅关闭自己的流并 unsubscribe，不累计悬空 write promise。

### Web 连接、凭据和错误语义

在 runtime 注入 `{fetch,createEventSource,state,watch,connect,disconnect}`，local 保留原生适配。版本闸门置于 transport 外层，发现阶段有独立 bootstrap 通道，不能为探测绕开后续业务检查。fetch 在 response 头可返回流，但 JSON/正文消费中断必须保留送达状态异常，API client 不压成 network_error。

请求尚未交 WS.send 为 `not_sent`；交出后直到 response+end 完整且调用方完成预期解析前为 `outcome_unknown`。完整业务 HTTP 错误正常显示。mutation 不自动重试（含 options），显示结果未确认并保留草稿，重连先 ServerSync.afterReady 补拉。GET/HEAD 由查询层重试。AbortSignal 同步 cancel、清 reader 和队列；取消不声称事务没发生。

SSE 适配增量 UTF-8 解码，支持跨 chunk 换行/多行 data、注释 ping，限制单事件 ≤1 MiB。ready.versions 验过才通知 PushStream；错误后重新建隧道、重订阅与补拉。后台恢复先暂停新 mutation、读取 pairing generation、重握手/版本检查，再恢复；不复用冻结前 Noise。

IDB 单一配对槽：schema、relayUrl/origin、hostId、pinnedKey、确认后的 hostName、generation、loginRevision、session(value,expiresAt)；session 只接受 `vibench_session` Path=/。`vibench_preauth_login/register` Path=/api/auth/passkey，五分钟、仅标签内存。忽略或拒绝其他 cookie、Domain、非法 path；Max-Age 优先 Expires，删除即时生效；HttpOnly/Secure/SameSite 记录语义不等于 JS 存储具备这些隔离。Set-Cookie 被适配器消费后从业务 Response 删除，绝不写 document.cookie。所有写入以 IDB 事务比较 generation/revision，logout 墓碑胜过迟到续期，失败提示无法保存，不能假称成功。

每标签独立隧道；BroadcastChannel 只广播 generation 与 logout/disconnect/credentials-changed，无秘密，fallback 用无秘密 storage event；重新前台及 mutation 前必查 IDB。A4 调用这里的清理原语，清查询、草稿、流、计时器、blob；迟到响应必须按 generation 丢弃。测试资料注入只在隔离 harness，生产不含 seed endpoint。

连接状态：unpaired、connecting（3 秒后显示正在连接）、connected、reconnecting、host_offline、relay_unreachable、identity_failed、auth_required、version_blocked、storage_failed。identity_failed 不自动重试信任；host_offline/relay_unreachable 采用 1/2/4/8/16/30 秒 ±20% 退避，稳定 60 秒重置。配额/限流按 retryAfterMs 钳制后退避并显示暂时繁忙；外层协议不支持稳定停住。结果未知是独立操作提示，不被 connected 覆盖。

### 产物读取与下载

复用 `readArtifactText` 的前 1 MiB 限读和取消；图片/PDF/HTML/SVG 异步取回，预查大小，累计最多 10 MiB，未知大小也硬限。图片解码前确认像素 ≤20,000,000，否则只下载；不能预读尺寸的格式也只下载。加载/错误/超限/取消展示明确；同一可见预览请求最多 2 个，关闭即取消和 revokeObjectURL。2026-11-03 安全审阅修复（T20 总结（私有归档 2026-11-02-hosted-relay-sec-fix-web.md））之后：托管页的 PDF 只给下载，不在页面里预览（Chromium 的 PDF 查看器放进任何 sandbox 框都不显示，不带 sandbox 又让不可信字节和 app 同源）；SVG 缩略图在页面里画成 PNG 再显示，预览的 blob 只能是固定的几种类型，位图按文件头定类型。本机入口不变。

HTML/SVG 仅 sandbox iframe（无 allow-scripts、allow-same-origin、allow-top-navigation/popups/downloads），不能直接顶层打开 blob；嵌入内容禁止外部资源访问，继承严格 CSP之外给产物文档施加更严格的 `default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'`，不保留可放行外部请求的原 meta CSP。相对资源不代理回主机。恶意 HTML/SVG 实测不能读取 IDB、调用 API、导航顶层或外传；本机入口行为不扩大。

大文件通过 SW 唯一 fetch 例外 `/__download/<随机128-bit标识>`：注册时绑定 clientId/generation，30 秒内单次领取；页面经 MessageChannel、credit 提供流，SW 构造 attachment Response，文件名净化 CR/LF/路径。SW 不持凭据、不缓存响应、不自行建隧道；窗口关闭、断开、取消即终止。其他 fetch 一律原样网络，静态站同路径 404（D2 若未配置，由协调者安排 deploy 修正）。不得回退全文件 blob。

### 测试与验证

先写行为用例再实现。T3-S 交 fixture/schema、真实 Server 响应样本及 adapter contract；T3-W 不靠猜测对接。

| 层 | 必须覆盖 |
|---|---|
| noise 三端 | Node 24/Chromium/WebKit 两份上游向量；报告行为/保护项；握手状态/超时/destroy、全部长度、nonce 2^53、严格 CSP bundle |
| tunnel codec | 请求/流状态矩阵、UTF-8、多 Set-Cookie、二进制与 206/304/416/HEAD/204、非法字段/credit/id、取消余包、不限长分配回归 |
| Server | 绕路路径与伪造头、密码 cookie 拒绝、匿名权限、版本错位前无业务副作用、SSE slow consumer、off/control 替换/重启销毁 |
| Web 逻辑 | IDB 失败、并发续期/登出墓碑、generation 迟到响应、结果未知、SSE 分片、版本二次核对；缓存和草稿不串主机 |
| Storybook | 全部连接状态、未知结果、异步预览和下载进度/取消/超限/身份及版本错误；无真实数据造状态 |
| 集成 | TLS 终止后的 relay record 搜索特征秘密、伪 responder、旧首握手+旧运输重放、响应丢失 mutation 恰执行一次、半开/中转重启/洪泛、并发流顺序 |

新增 `pnpm stack up --hosted`：guardian 托管临时 relay、Server、hosted Web，loopback 随机端口、独立 state dir/数据库/临时邀请与测试 pin；localhost origin/RP，仅测试允许 ws。原 dev/live 不停不改，生产 build 不允许这些覆盖。普通 transport 测试默认无 Agent；真实 Agent 场景保留原 E2E 开关，按 acceptance.md 走隔离 stack。

`pnpm stack relay kill|start`、`relay fault <mode>|clear` 仅 harness 实现；mode 为 tamper/replay/reorder/wrong-key/drop-response/device-drop/host-drop/half-open/slow-consumer/quota/plain-version/encrypted-version，支持选方向和第 N 个 record；不复用已有 `tunnel pause`。生产 relay 不增加故障管理端口。

资源验收用 10/100/500 MiB 可重现流，各跑快/慢消费与取消；记录 Web/Server/relay 峰值 RSS、队列峰值、耗时、reader 与 socket 残留。内部队列不得超预算；峰值不应随总量线性增长，按平台比较：同一页面不停顿地连下几轮 500 MiB（第一轮兼作暖机），后面每轮的峰值比第一轮多出的不超过同环境阈值 32 MiB，超出须定位并记录，不能只报告吞吐。不拿 100 MiB 与 500 MiB 的绝对峰值相比：100 MiB 全速只下约 25 秒，Server 还在爬向平台，比出来的差是爬升期，不是持有（2026-11-02 用户定，原因见下方 T3-I 重测）。Chromium/WebKit 分别验证 SW 下载文件大小/hash、取消、页面关闭。匿名压力时已有认证流和本机健康请求持续成功。测试后关闭自建 stack/browser，截图归 `tmp/<date>-hosted-tunnel/`。

### 实施步骤

- [x] 1. T3-S：固定 fixtures、标准向量和失败测试，建 noise 与 tunnel codec，三端向量/长度/生命周期通过。
- [x] 2. T3-S：对齐 H2 最终接口，接 data、身份文件、可信入口、认证上下文与有界 SSE；无 Agent 集成通过，提交实际接口给 Web。
- [x] 3. T3-W：存储、连接、版本与 fetch/SSE 注入；结果未知和多标签原语的逻辑测试通过。
- [x] 4. T3-W：产物与 SW 下载原型先验 Chromium/WebKit，再完成 UI/故事和截图；local/hosted build 通过。
- [x] 5. T3-I：hosted stack 与故障矩阵、流内存/取消/安全负载；补真实 Agent 走查，不能以替身代替。
- [x] 6. 更新所属模块说明、server-api、stack/e2e 场景及 storybook 文档（协调者指定单一写者）；各包收尾全量仅一次、全机串行，类型检查。实现者只回写本 spec 风险结果，步骤勾选由协调者。

### 安全审阅要点

第 3、4 期完成后安排独立只读审阅，逐项记录证据/代码位置/未验证项；向量通过不代替审阅。

1. F1–F3：关闭不透传、失败不复用、前置限长、64 位 nonce、临时密钥与持久密钥所有权、无调试秘密出口。
2. 首握手无早期数据、两方向正确、固定 prologue、versions 在业务前、明文版本无信任副作用；record 顺序/重放/取消竞态和 seal 后失败处理。
3. connector 的 generation、attach ticket、off/revoke/restart 销毁；匿名晋升来自真实 passkey login；握手/认证/队列均有界，本机独立启动。
4. 所有路由编码绕过、HTTP 头/网络 listener 不能伪造 tunnel 标记；密码 cookie 与 loopback 健康例外拒绝；origin/RP/UV 仍验证。
5. A4 的 token 一次性事务、生成新链接撤旧、hostId/key 绑定、重加主机与旧 RP/handle 迁移、取消不消费与未知结果恢复。
6. 删除 passkey/logout/到期/重设密码同步关闭静默 SSE 和隧道，注册/登录异步验签竞态不能复活；删订阅与重试无撤权窗口。
7. cookie 白名单/期限/多个 Set-Cookie、IDB generation/revision、跨标签迟到响应、断开离线清理、通知与下载无旧主机跳转。
8. CSP、第三方脚本/许可、HTML/SVG 外传和 blob 顶层执行、图片解码炸弹、大文件背压、SW client 绑定与资源释放。
9. 日志/错误/配对 URL/构建产物不含秘密；故障/seed/软认证器不进生产；部署链的受信边界不扩大为“整个 VPS 失陷也安全”。

### 风险与待定

- WebKit 流式下载已证实（桌面 Playwright WebKit）：T3-W 原型和生产代码按 credit 流式写盘，1 GiB 大小与 SHA-256 一致、内存不随大小增长（T3-W 总结（私有归档 2026-10-29-hosted-relay-tunnel-web.md））；T3-I 重测经真实中转 10–500 MiB 在 Chromium、WebKit 都一致，取消与关页面生效（联调总结（私有归档 2026-10-29-hosted-relay-tunnel-e2e.md）「续：D1、D3 重测」）。iPhone Safari 真机仍是第 6 期。
- H2/V1-W 正在并行实现，内部组织不冻结；签收时以实际接口核对，发现契约冲突先记交接，不偷偷改第 2 期 spec。
- 资源默认值是工程预算，须记录实测；匿名洪泛时不承诺新合法设备必能入场，但不能驱逐已建立的合法连接。T3-I 重测（2026-10-30，D1 `b4f302f`、D3 `fee13b6` 之后，本机环回上的真实中转、Server、Dispatcher 与 Playwright Chromium/WebKit，不打补丁、不限速，见 联调总结（私有归档 2026-10-29-hosted-relay-tunnel-e2e.md）「续：D1、D3 重测」）：按决定 27 接受单个验收产物 50 MiB 上限，100/500 MiB 走「交上后原址变大」的原址文件路径测。10/20/100/500 MiB 两种浏览器大小与 SHA-256 全部一致，全速一律 4.0 MiB/s（中转每配对上限，500 MiB 约 125 秒），下载途中没有配对或隧道被关（`rate_limited` 0，背压 `throttles` 每 MiB 约 2.5 次）；取消 10–11 ms、关页面 10–45 ms 生效，Server 最多提前读一块（4 MiB）后停读；中转队列峰值 64 KiB；独立探针测本机 `/healthz` 4,815 次全 200，下载时 p95 ≤ 39 ms。**32 MiB 规则**：按原来的比法（100→500 MiB 绝对峰值），Server 增量 Chromium +38.9、WebKit +45.5 MiB，超出——100 MiB 只下 25 秒、Server 还在爬向全速平台（205–273 MiB）。按平台比较（上面的规则，2026-11-02 改）：Chromium 同一页面连下 3 × 500 MiB，每轮峰值 256.9 / 267.0 / 257.1 MiB，比第一轮最多多 10.1 MiB，通过；WebKit 没做连续几轮，单次 500 MiB 在 10 秒后停在 214–259 MiB、斜率 −8.9 MiB/min，下次资源验收补上。判断为 GC 平台而非持有，属间接证据（没有堆快照）；平台比第一轮补丁时高，推测是读块从 1 MiB 回到 4 MiB 后每秒的垃圾更多，不为压平台把读块改小（Dispatcher 往返会变 4 倍）。中转、Web、Dispatcher 的增量在阈值内（按绝对峰值）。
- 托管构建只认构建时的中转地址（安全审阅 C-O9 的修复）：以后换中转域名，已配对的设备都会读不出配对，换之前要先设计迁移。
- 设备通道上 `/api` 的请求正文有上限（未登录 64 KiB，已登录 16 MiB），超出回 413 `request_too_large`（安全审阅第 3 条，T19 总结（私有归档 2026-11-02-hosted-relay-sec-fix-server.md））；按每主机 16 条匿名通道算，最坏情况上传字节约 16 MiB。
- 第 3 期测试配对不代表正式配对完成；撤权完整保证在 A4 接入前不能宣称交付。正式安全审阅必须在 A4 后完成。
