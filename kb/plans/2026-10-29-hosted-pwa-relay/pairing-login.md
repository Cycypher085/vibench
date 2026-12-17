---
created: 2026-10-29
tags: [hosted-pwa, pairing, passkey, specification]
---

# 配对与登录：托管域名、撤权与断开主机

属于[总 plan](index.md)第 4 期，依赖[隧道 spec](tunnel.md)。改造[上一轮通行密钥](../2026-10-28-public-access/passkey-login.md)，不新建云端账号。以下为待实施设计。

## PRD

### 目标与范围

账号页或终端生成 15 分钟一次性配对链接，托管 Web 确认主机身份后添加通行密钥并直接登录。已持有通行密钥的设备可以恢复连接；退出保留配对和通知，断开清除当前浏览器全部主机资料。删除通行密钥立即结束所有相关设备的连接。旧公网入口文字和可伪造的来源判断一并清理。

### 验收标准

1. 主屏幕 App 粘贴/电脑直接打开链接，确认主机后一次系统验证即注册并登录；取消不消费链接，过期/已用/被新链接取代分别显示。iPhone 实机操作交第 6 期（总标准 2、3、20）。
2. 已有钥匙、清网站数据、注册回包丢失都有已有通行密钥登录路径；已配对不覆盖，换主机必须先断开。
3. 本机密码登录不变；托管端没有密码入口，直接构造请求也不能用密码登录（21）。
4. 删除通行密钥后，完全不发新请求的存量 SSE/隧道也被关闭；同钥匙多设备全部失权，其他钥匙不受影响（6、15）。
5. 退出只结束登录；断开即使离线也清资料、通知、草稿、blob，并同步其他标签；旧响应不恢复旧凭据（7）。
6. 未加入/资格撤销的账号页和 CLI 拒绝生成链接，说明不同原因（23）；临时网络离线不伪称资格已撤销。
7. 每种配对、存储错误、删除确认、资格提示都有故事及断言（20）。

## Tech Design

### 现状与任务边界

`auth/passkeys.ts` 已有 15 分钟 token 哈希、新链接事务撤旧、注册后直接 `startLogin`、按 rpId 筛凭据、验签后复查并发删除/计数器；`auth/challenges.ts` 是五分钟无状态签名 challenge 加预认证 cookie 绑定。`auth/service.ts` 的 logins 已有 passkeyId，删除凭据级联删登录，但当前流不会随之关闭。HTTP 来源仍由 `isPublicIngress` 读取 header。`packages/http/src/auth.ts` 目前 `AuthMethods.ingress='public'|'local'`，PasskeyLinkState 只有 expiresAt。

- **A4-S（后端 Astra）**：`packages/http` auth 契约、connection API_VERSION/指纹、`apps/server` auth/HTTP/CLI/迁移/流撤销，必要 `deploy/live.ts` pair-link 转接与测试单独提交。使用 H2 的在线 owner/Unix socket 管理接口，不猜其内部文件名。契约签收后才能开 Web。
- **A4-W（前端 Claude Code）**：仅 `apps/web/**` 配对、账号、登录、断开与多标签、FakeServer/故事；复用 T3 存储/传输与 V1 闸门。通知断开接口先接现有 push-client，完整送达身份归 P5。
- **A4-I（后端 Astra）**：两端结束后独占 `apps/e2e` 的 hosted 配对/撤权验收、最终安全审阅 brief；不碰 web 文件。独立安全审阅按 T3 清单另派。
- 本期不改推送载荷；passkey 删除后推送的完整授权绑定依赖 P5-S，不能在 P5 前声称所有旧订阅已可按钥匙撤销。A4 暴露事务/撤销事件供 P5 接入，同一行删除只发生在一个事务中。

### 配对信封与本地解析

正式格式固定为 `https://app.vibench.dev/#offer=<base64url(JSON UTF-8)>`。JSON 严格且只含 `{format:1,relayUrl,hostId,hostPublicKey,token}`，不含主机名、cookie 或私钥。

- 整个输入 UTF-8 ≤8192 bytes；允许粘贴输入首尾空白（仅 URL 解析），不修改任何用户业务文字。拒绝 JSON 未知字段、重复键、无效 UTF-8、非 canonical 无 padding base64url。
- URL 必须精确匹配构建的 Web origin、path=/、无 query/userinfo，仅一个 offer fragment；不得自动跳转去输入指定的新页面。
- relayUrl 精确匹配本构建允许列表中的完整 `wss://…/ws`，无 userinfo/query/fragment；只在测试构建允许明确 loopback ws。hostId 按 `connection/relay` 的 `rh_`+43 base64url 校验；公钥 canonical 32 bytes；token canonical 32 bytes（43 字符）。不允许从 relay 下发替代 pin。
- 粘贴内容只进内存；直接访问时，在 analytics/路由和任何网络动作前用 replaceState 清 fragment，包括格式错误、已配对冲突。原链接仅当前页内存用于 Safari 复制；无日志/错误追踪/IDB/草稿保存，不写 manifest/start_url。
- 尚无配对时建立 candidate，不立即覆盖持久槽；Noise 验主机和加密 versions 完成后才发 link。有效 token 返回主机确认的名称，不能从 offer/relay 猜名称当身份。
- 已配对（同主机也一样）拒绝导入覆盖，提示先断开。candidate 在登录或注册成功、且 IDB 原子保存成功后才成为唯一 active pairing；保存失败停留错误页，不能导航业务或假装下次会自动连接。

### Server 配对资料、HTTP 与 CLI

复用现有路由名减少搬迁，统一用户文字为“配对链接”；错误 code 中 passkey_link 前缀保留。先改 http 类型、版本和可读契约清单，再实现，API_VERSION 从实施时最新值 +1，追加指纹，不写死 2。

| 接口/类型 | 本期契约 |
|---|---|
| GET /api/auth/methods | AuthMethods.ingress 改为 local/tunnel；local password=true/passkey=false，tunnel 反之（RP 未配置 passkey=false）；webOrigin 保留，无主机名 |
| GET /api/relay/status（新增，已登录） | `{host:{id:string|null,name:string},membership:'unjoined'|'joined'|'revoked',enabled:boolean,connection:'stopped'|'connecting'|'connected'|'error',pairing:{available:boolean,reason:null|'relay_unjoined'|'relay_revoked'|'relay_disabled'|'web_origin_missing'|'host_identity_unavailable'}}`；不得含 credential/key/token；错误离线不改变 membership；已有钥匙登录后通过此处确认名称 |
| POST /api/passkey-links | 仍 `{url,expiresAt}`；本机密码登录或隧道 passkey 登录可调用（后者要 5 分钟内的 UV，见「登录寿命与敏感操作」）；事务先检查资格/开关/RP/key，再撤旧生成 |
| POST /api/auth/passkey/link | `{token}` → `{expiresAt,host:{id,name,publicKey}}`；只有有效 token 返回名字；字段由 Server 当前注册/公钥与配置名称（缺省 OS hostname）取得 |
| POST passkey register/options、register | body 保留 token/name/response；信封 token 对应的当前 host/key 必须匹配；成功仍 `{user}` + session cookie |
| POST passkey login/options、login | body/成功结构保留，验证本机当前 RP 和记录的 host/handle；仍不需要配对 token |
| GET /api/passkeys | 每项新增 `usable:boolean`（是否当前 RP 与主机身份可用）；名称与日期保留，不泄露 userHandle/credential/publicKey |

生成错误：409 relay_unjoined/relay_revoked/relay_disabled；503 web_origin_missing/host_identity_unavailable。控制连接暂离线但 joined+enabled 且有完整身份可生成，UI 说明主机连接恢复后才能配对；不能拿旧状态快照推断 revoked。status 的 pairing 判断与生成共用服务，不另写 UI 判断。

`passkey_links` 新增 nullable hostId/hostPublicKey 快照。迁移将旧未使用链接标 revoked（旧格式不得继续注册），保留已用记录。新记录强制两字段齐全；link/options/register 都重查当前身份、资格和开关，身份不匹配返回 410 passkey_link_revoked。有效 token 仍 32-byte CSPRNG，仅哈希入库；状态优先 used、revoked、expired。生成新链接同事务撤销之前未消费链接；注册事务重查 link、身份与 credential 是否仍允许后 consume challenge、写 passkey/login、消费 token，任一步失败回滚。

新增 `pnpm live relay pair-link`，可保留原 passkey-link 命令作明确兼容别名，输出新格式。运行中走 Server owner/socket；停机拿同一 state dir/数据库写锁再做事务，锁被占且 socket 失败必须报错。输出链接是这条命令显式交付，日志不复制它；其他 status 不输出。无邀请码/未加入/撤销时不可通过 CLI 绕过。命令不重启 Dispatcher，不调用 live deploy。

### RP、user handle 与旧数据

生产 `VIBENCH_WEB_ORIGIN=https://app.vibench.dev`，rpId 为 hostname；只接受受信 Server 配置，不从 URL/请求头取 expectedOrigin/RP。测试仅隔离 localhost；探测页的测试钥匙不登记业务库。local 保持密码，passkey ceremony 只在可信 tunnel 上接受；local 也只认密码登录，passkey 登录的 cookie 在 local 当作未登录（安全审阅第 12 条，决定 41，API 6）。

新 user handle 精确定义：`SHA256(UTF8('vibench-passkey-user-v1\0') || U32BE(byteLength(hostId)) || UTF8(hostId) || U32BE(byteLength(userId)) || UTF8(userId))`，32 bytes；options userID 直接传 bytes，DB 以 canonical base64url 存。注册、登录都要求 UV；不自己实现 CBOR/验签。

`passkeys` 增非空的 `userHandle` 与 `hostId`，新凭据写当前 hostId 与新 handle。旧数据按协调决定 16 处理：上一轮的通行密钥从未发布到 live，只在 dev 测试数据里，迁移直接删除全部旧通行密钥行和用它们建的登录（迁移在语句里声明 `-- vibench:removes-rows logins, passkeys`），不做 legacy 状态、认领或「在原设备重新开启」，也不回填旧 handle。用户名相同不代表同一主机；hostId 或 RP 变化后旧钥匙不可用（usable=false），留在列表里，用户可手动删，重新配对创建新钥匙；注册 excludeCredentials 只列当前 RP+hostId 的记录，避免旧记录妨碍换主机身份。

登录查 credentialId+rpId+当前 hostId，核对返回 userHandle（本项目 resident/discoverable 登录要求非空且等于记录值）、expectedOrigin/RPID、UV 与 counter。验签 await 后事务复查记录仍存在/hostId 未变/计数器未变，防删除或 leave 竞态复活。注册 userName/displayName 可带主机可读名，名字只用于系统选择器展示，不替代 handle 校验。hostId 在重新加入后改变是重新配对边界，不靠复用 Noise key 延续旧授权。

### 预认证、恢复与错误流程

预认证两 cookie 路径与五分钟 TTL 沿用现状，T3 jar 在标签内存保存，challenge 绑定 cookie 而非 WS，匿名连接超过 60 秒可重新握手并继续。options 不消费链接；系统取消留原页，可重新取得 options。challenge 过期或 Server 重启后重新 options；不重放之前送达未知的 register。

有效 token 显示确认主机名和默认设备名，点按钮才调创建 API，成功自动登录，只一次用户验证。InvalidStateError（exclude 命中）转已有钥匙登录，不能把 NotAllowedError 一概说成“已有钥匙”；后者通常取消/超时，允许再试。明确提供“已有通行密钥，直接登录”。

已用/过期/被取代 token 可仅用于导入定位/pin 的 candidate，验证 Noise 后尝试已有钥匙登录；此路径不发新注册、不消费 token，也不依赖匿名主机名接口。成功后通过已登录数据确认名称；没有钥匙返回主机生成新链接的说明。无效/未知 token 不授权注册，合法格式的定位/pin 仍可供用户明确选择已有钥匙登录。

注册返回丢失：保留 candidate、显示结果未确认，先尝试已有钥匙登录，成功即保存配对；失败不循环注册，回主机生成新链接。身份错误保留 pin，停止自动信任，仅提供显式断开重配。next 只允许本 origin 的安全相对业务路径且绑定 candidate/generation，身份不同不沿用旧 Issue next。

### 登录寿命与敏感操作（安全审阅第 12 条、B-O1，T22）

决定 41、42 的实现，API 6。HTTP 细节以 `kb/docs/server-api.md`「登录」为准。

- **本机入口只认密码登录**：`AuthService.authenticate` 按入口取登录，local 只取 passkeyId 为空的登录，tunnel 只取当前 scope 的 passkey 登录；不取的在续期和删过期行之前就当作没有。被盗的托管 cookie 在 127.0.0.1（和 dev 的 tailnet 转发）上无效。
- **不属于当前身份的通行密钥登录不留**：在线 leave/join 沿用 `hostChanged`，改为「删掉当前 scope 以外的全部」（结果与原来的全删相同）；Server 启动时，读出中转状态之后、开始接受请求之前做同一件事，覆盖 Server 停着时的离线 leave/join、换 `VIBENCH_WEB_ORIGIN`、从备份放回状态目录；中转状态读不出（注册文件坏、状态目录被占）时不知道当前身份，不删。离线命令行的 `HostRelay` 现在也有 `hostChanged`：命令行带着 `VIBENCH_DB_PATH` 时当场删，没有时在标准错误里说明、留给下次启动（`pnpm live relay join/leave` 传 live 的数据库，T22b）。只删登录，推送订阅仍按第 5 期的规则（离线换身份只停发、列表里 `requiresReenable`）。
- **寿命**：passkey 登录 30 天（`VIBENCH_PASSKEY_LOGIN_TTL_DAYS`），密码登录仍 180 天；都在每次使用时从这一刻重算（最多每小时写一次），续期的 cookie Max-Age 随各自期限。已有的按 180 天签的 passkey 登录，迁移 `login_verification` 把到期缩到 `min(原到期, 最后使用 + 30 天)`：新规则从它们最后一次使用起本来会给的期限，不多给也不一刀切地踢掉还在用的。理由：托管 cookie 在 IndexedDB 里、经中转在哪都能用、不绑设备，期限是被盗之后能用多久的上限；30 天不使用的手机本来也该重新面容 ID。
- **敏感操作要 5 分钟内的 UV**：登录本身算一次（`logins.verifiedAt` = 登录时间），之后由 `POST /api/auth/passkey/verify/options` + `/verify` 补验：选项的 allowCredentials 只有这个登录的钥匙，挑战绑定这个登录（用途 `verify`，不用预认证 cookie），验签后事务里复查钥匙、计数器、scope 和登录仍是这把钥匙的，再写计数和 `verifiedAt`。过期的敏感操作在找对象和读正文之前返回 403 `verification_required`，不是 401，Web 不当作退出。清单（`api-contract.ts` 的 `API_VERIFICATION`）：生成配对链接、删通行密钥、生成 Dispatcher 配对码、授予子设备 SSH 访问，以及新建托管推送订阅（只在新建时，API 7，决定 46）。原则是「发放比被盗登录活得久的访问，加上删钥匙」：
  - 不算业务操作（让 Agent 在 Mac 上做事就是这个应用的用途，每次都 UV 不可用；它们在时间线上看得到）；
  - 推送订阅只在新建时算：账号页的后台对账会对主机已有的 endpoint 自动重交钥匙，那时不能弹面容 ID，这条路不要求。它借不来新的访问：endpoint 是推送服务的投递地址，知道它只能发、收不到；重交只能换已有 endpoint 的钥匙，且只对同一账号、入口、主机 ID 和通行密钥开的订阅（否则 409）；指向攻击者推送服务的 endpoint 主机上一定没有，只能新建；
  - 不算只收窄访问的撤销（删设备、撤授权、删订阅；断开主机时 Web 会自动删订阅）和改名；
  - 不算改设备的 SSH 地址：子设备核对的主机公钥是授权时主设备 Dispatcher 报的，改地址只会连不上，引不到别的主机。
- **不做**：按登录列出和撤销（决定 42）。

### 撤销与存量流

T3 提供的流注册表由 loginHash/passkeyId/userId 索引，登记 tunnel（含空闲 WS）、本地/隧道 SSE、长响应与到期 timer。每个请求仍查数据库；登记前和登记后复查登录有效性，关闭“认证后、登记前被删”的竞态。续期更新绝对 expiresAt 和 timer，SSE ping 本身不续期。

- 删除 passkey：事务内收集其 login hashes，删除 passkey 与关联登录；P5 加入关联订阅删除。提交后同步发布撤销，立即 abort/close 所有关联连接、reader、bus listener、重连 server 状态，再确认删除结果；不等待远端 close ACK，不依赖浏览器合作。
- logout：删当前 login、发布撤销、清本地凭据和广播 logout，但保留 pairing/push。当前请求的 HTTP 204 尽力发送，撤销可使它在 tunnel 上表现为断流；Web 将 logout 本地清理视为明确用户意图，不自动重试，不清配对。其他已登录设备不删。
- 到期：timer 主动关闭，无请求也生效；下一次操作 auth_required，不恢复过期 cookie。
- setUser 重设密码：修改密码与删用户所有登录同事务，运行中 CLI 必须走本机 owner 通道发送撤销；离线独占修改，下次启动没有旧流。不能沿用直接改运行中库却无通知的旧路径。
- leave/hostId 变化：关闭全部 tunnel，并撤销旧 hosted passkey 登录；local 密码登录保留。旧 RP/hostId 登录即使仍有 hash 也不能经隧道进入，local 也不收（第 12 条）。Server 停着时的 leave/join、换 web origin，在离线命令行（有数据库时）和下次启动时撤销，见「登录寿命与敏感操作」。

删除确认明确同步钥匙可能涉及多个设备；最后一把**可用**钥匙额外提示只能回 Mac 生成链接。服务端不向网络暴露内部 loginHash/passkeyId，前端不依赖“最后一次请求 401”才断开。

### 断开与多标签一致性

确认后先冻结当前 generation 的新业务，捕获当前 push 订阅 id，限时尽力向 Server 删除该设备的订阅（3 秒），同时浏览器 unsubscribe；无网络仍继续。IDB 事务递增 generation、清 active pairing/session 和登录 revision 墓碑；清 QueryClient、所有草稿（含 V1 reload 草稿）、目标路径、blob、下载通道和隧道，广播 disconnect。其他标签处理相同本地清理，不再次发远程删除。回前台、mutation 前与 SW 点击都重读 generation，迟到 cookie/数据不可写回。

只清本应用键和存储，不删别的站点/其他 app 数据；保留单调 generation 墓碑避免 ABA。存储删除失败不显示“已断开完成”：关闭内存连接，展示清理失败和重试；重载时不得自动使用待清理旧状态。已有通知不承诺撤回。离线远端清理未知写明；P5 补推送抑制与重试队列清理，不能为了远端清理而保留旧 cookie。

### 清理旧入口与文档

删 `isPublicIngress` 安全判断、requirePublicIngress 和 x-vibench-ingress 信任逻辑，改为 T3 的受信上下文。移除 Web `dev-ingress` 伪公网 header 和相关 UI/测试种子；所有真公网等价测试改走 hosted stack。清除活跃代码、测试、部署说明中的“先装好 VPS 中转”、旧 `/passkeys/new#token`、i.vibench.dev/frp/CAA 安装指导；历史 spec/review 不改写历史，活跃文档链接指向本方案。

`rpOf` 可保留为纯受信配置解析器。版本中间件的健康检查例外从真实 local 网络条件判断，不再以 header 作为来源授权。local 人为加 public header 不开启远程权限；隧道删/改 header 不降为 local。更新 server-api、server-cli、deployment 由协调者指定单一写者，AGENTS 共享行交协调者。

### 实施步骤

- [x] 1. A4-S：先写配对/来源/handle/迁移/并发撤销行为用例；改 http 与版本契约，单独提交。
- [x] 2. A4-S：迁移旧链接/凭据，生成与兑换、RP/handle、CLI 和可信来源；复用 T3 注册表实现 logout/删除/到期/改密码撤销，交实际接口给 Web。
- [x] 3. A4-W：解析/立即清 fragment、Safari 安装提示、配对/恢复、账号资格与删除确认；逻辑和故事先断言，再接 UI。
- [x] 4. A4-W：断开/退出/存储失败/多标签和迟到响应测试；local 回归、截图、local/hosted build。
- [x] 5. A4-I：真实 Server/relay + 浏览器测试认证器的注册/登录/撤权/离线清理；独立安全审阅输入、文档交接与各改动包一次串行全量。

### 测试与验证

| 范围 | 用例与明确结果 |
|---|---|
| offer | 超长/错误 base64/重复键/错误 origin/relay/公钥/hostId 拒绝；fragment 立即消失且网络/日志无 token；已配对不覆盖 |
| link | 生成撤旧、并发兑换一成一败、取消不消费、四种错误；leave/rejoin/key 改变令旧 token 失效；资格/开关/RP 错误 CLI 与 HTTP 一致 |
| WebAuthn | 两主机同 userId 不同 handle；长度前缀无串联碰撞；旧 RP/旧 handle 不启用；错误 origin/RP/UV、空/错 handle 拒绝；同步钥匙正常 counter 规则不回退 |
| 恢复 | register 执行后丢回包，已有钥匙登录成功；options 后匿名连接超时再连接可提交，过期/重启需新 options；无生产软认证器 |
| 撤销 | 同钥匙两 tunnel+local SSE、完全静默流、长文件同时关闭；其他钥匙仍通；验签中删除/登记中撤销不复活；到期/改密码同样生效 |
| 断开 | 两标签同时断开/续期响应晚到、关闭标签后再打开、BC 不可用、IDB 故障、离线退订失败、换主机同 Issue ID、旧 next/草稿不带入 |
| 本机 | 密码能登录，隧道密码 cookie/伪造 public/local header 均拒绝；匿名 auth/me 不享健康豁免 |

A4-S 先跑相关 passkeys/auth/stream/migration 测试；迁移先在 dev 数据副本演练，不读 live。Web 为每个产品状态写故事和断言，截图放 `tmp/<date>-hosted-pairing/`。集成使用隔离 hosted stack 和测试 WebAuthn credential，不能以故事或 stub 验签代替实际 Server 校验。iPhone 安装、Safari 与主屏幕存储分离、Face ID 一次、iCloud 同步路径留清单给用户，不标已验证。资源完成后清理。

### 风险与待定

- 旧通行密钥按决定 16 在迁移里直接删除（A4-S 实现时改写，`20261102080941_pairing_hosts`），不改 rpId 伪迁移；本机密码和业务数据不受影响。live 从未有过通行密钥，发布说明里提一句即可。
- 共用 RP 的系统选择器可能列出别的主机钥匙；错误钥匙必须拒绝且允许用户重选，不猜当前主机身份。iPhone 展示由第 6 期验证。
- A4 完成的是流撤权；通知订阅的 passkeyId 关系与旧订阅迁移在 P5-S，整体验收第 6 条必须两期都完成后签收。
- H2 的 CLI owner 接口与主机名来源最终签收时核对；不为 pair-link 绕过它的运行中唯一 writer 规则。
- （T22，T22b 已处理）live 的 `pnpm live relay join/leave` 原来只给命令行状态目录、不给数据库，live 停着时离线 leave/join 要到下次启动才删通行密钥登录。`deploy/live.ts` 的 `serverCli` 现在给中转命令也传 `VIBENCH_DB_PATH`（仍不传密钥），当场删。
- （T22，T22b 已处理）推送订阅不要求新近 UV：被盗的托管登录可以给攻击者自己的推送服务开一个订阅，它比登录活得久。决定 46 之后，通行密钥登录新建订阅要 5 分钟内的 UV，重交同一订阅的钥匙不要（API 7，理由见「登录寿命与敏感操作」）。
- （T22，推测，未在真机验证）iOS Safari 的 WebAuthn 要求用户手势：Web 在 403 `verification_required` 之后直接调 `navigator.credentials.get` 可能因为手势已经过期而得到 `NotAllowedError`。Web 应弹一层确认，出现时先取选项，用户点按钮时同步调 `get`。第 6 期真机验收要包括一次补验。
