---
created: 2026-10-29
tags:
  - relay
  - hosted-pwa
  - deployment
  - specification
---

# 中转服务、主机准入与托管 Web 发布

属于 [托管 PWA 与端到端加密中转](index.md)第 2 期，依赖 [版本契约](api-version.md)。以下是待实施设计，不是已部署状态。按用户最新决定：relay 在香港 `vibench-hosted`，静态 Web 在新加坡 `legacy-web`。

## PRD

### 目标与范围

管理员能邀请/撤销主机，主机能加入、查看状态、持久关闭或重开中转，错误不影响本机 Vibench。中转只转发不透明字节，有资源上限。托管 Web 有独立可构建、原子发布和回滚的产物，发布不调用 live deploy。

本期还没有 Noise 隧道与配对业务，托管壳只能说明连接能力尚未开放，不假装可登录；主机收到设备连接可以明确拒绝 `tunnel_unavailable`，下一期接入数据适配。relay 本身的双 WS 字节转发用假主机验证。完整端到端密文、配对/撤销 UI、真实推送分别归第 3–5 期。

VPS 上任何写入、上传、装服务、reload 都要先交命令/文件/回滚方案，经协调者转用户批准。当前任务只完成开发与可审方案；iPhone 验证交给用户，live 不操作。

### 验收标准

1. 邀请码 7 天有效、一次性；失效原因分开；两个主机并发兑换只有一个成功，名单只保存凭据哈希。
2. 无效凭据不能挤掉在线主机；有效凭据重连替换旧连接；匿名端不能自行指定可抢占的设备连接 ID。
3. 撤销后立即关闭全部关联连接，不再接受原凭据；匿名设备只看到主机不在线。
4. 限流/超长/慢消费者只影响肇事连接，不淘汰已有合法连接。状态能看到最近在线、累计流量、当前连接数。
5. join 失败不修改原注册；on/off 跨重启保留；中转不可达或资格被撤销仍能启动本机服务。加入响应丢失有明确结果未知和人工恢复路径。
6. 同源码分别构建 local/hosted；hosted 不向静态站请求业务 API，不含私钥/邀请码，manifest/SW/哈希资源完整。
7. 上传/校验失败不改变线上；切换失败回到原版本；旧页面可继续加载旧哈希资源；两台服务器的配置、回滚与备份方案可审。

## Tech Design

### 文件与任务边界

- R2：`packages/connection/src/relay.ts`、fixtures/schema/test（新增），`apps/relay/**`（新增），自己的 `AGENTS.md`。共享包先单独提交再实现服务；Node 24、TypeScript、ws，SQLite 采用 Server 已在用的 `node:sqlite` DatabaseSync + Drizzle node-sqlite 路线，独立库/迁移，不引用 Server。
- H2：`apps/server/src/relay/**`、`src/cli/relay.ts`（新增）、runtime/config 对接、相关测试；`deploy/live.ts` 的 relay 转接和测试、`process-compose.live.yaml` 的 state dir 注入。根/部署改动与 Server 分开提交。
- W2：仅 `apps/web/**` 的托管构建、模式注入、启动壳、构建测试/故事；必须等第 1 期 Web 结束。
- D2：`deploy/hosted/**`、根 hosted 命令、发布测试、部署文档；外部 deploy 仓库 Ansible 的待批方案。必须在 H2 交还 deploy/live 后开始。两个后端任务不同时改 connection 的入口/package.json。

### relay 的 wire contract

外层版本 `relayProtocol:1`，与 API_VERSION/TUNNEL_VERSION 分开。仅 `wss://relay.vibench.dev/ws`；拒绝 query，WebSocket subprotocol 固定 `vibench-relay-v1`。JSON 都是 UTF-8 text message，最多 8 KiB，严格校验字段和长度。升级后 5 秒未收到首条消息就关闭。只允许下表四种首条消息；第一条之后不能换角色。

| 客户端 → relay | relay → 客户端 / 说明 |
|---|---|
| `{kind:'join',relayProtocol:1,invite}` | `{kind:'joined',hostId,credential,joinedAt}`，随后正常关闭；relay 分配两个独立 32-byte CSPRNG base64url 值，hostId 前缀 `rh_`，credential 前缀 `rc_` |
| `{kind:'host',relayProtocol:1,hostId,credential,versions:VersionInfo}` | `{kind:'host_ready',generation,heartbeatMs:20000}`；generation 为本次随机 128-bit ID |
| `{kind:'device',relayProtocol:1,hostId}` | 成功时等待 attach，再 `{kind:'paired',connectionId,versions:VersionInfo}`；没有在线主机立即 host_offline |
| `{kind:'attach',relayProtocol:1,hostId,generation,connectionId,attachToken}` | 只接受仍有效的 control 发出的 ticket；接上后 `{kind:'paired',connectionId,versions:VersionInfo}` |

host control 后续接收 `{kind:'incoming',generation,connectionId,attachToken}`；ticket 32-byte 随机、10 秒过期、一次消费，存在内存，绑定 generation/host/device。主机可回 `{kind:'reject',connectionId,code:'tunnel_unavailable'|'host_busy'}`，relay 对设备回 service_unavailable，不暴露主机内部错误。第 2 期主机 connector 默认 reject，不开放未加密业务。

paired 后 data WS 只收 binary。一 message 一 record，最大 **65535 bytes**（遵循 Noise 原生上限）；relay 不解析首个 record 是什么。本期 relay 测试可用随机字节，但生产主机不接入这种测试 echo。control 仍只收 JSON：双向 `{kind:'ping',nonce}` / `{kind:'pong',nonce}`，及主机 `{kind:'device_state',connectionId,state:'authenticated'|'anonymous'}`。device_state 只是受邀主机给 relay 的资源分类提示，不是密码学认证结论；relay 自己不认识 passkey。主机验证业务登录后才报 authenticated，登出先降级或关连接。匿名占位最多 60 秒；Noise 握手 10 秒上限由两端执行，不让 Face ID 界面无限占 relay 连接（options 后可以重连，challenge 的绑定不能依赖旧 WS）。

所有失败：`{kind:'error',code,retryAfterMs?}`，不回显输入或原始异常。先尽力发信封，再 close；close reason 只放 code：

| code | close | 谁看到、是否重试 |
|---|---|---|
| `invalid_message` / `unsupported_relay_protocol` | 4400 / 4406 | 当前连接；修实现/升级，不循环重试 |
| `invite_invalid` / `invite_expired` / `invite_used` / `invite_revoked` | 4403 | join；命令失败，不自动重试 |
| `host_unauthorized` | 4401 | host；未知 ID 或凭据错误同码，暂停自动连接，需排查 |
| `host_revoked` | 4403 | 仅对出示正确原凭据的主机；持久 revoked，不再重试 |
| `host_offline` | 4404 | 匿名设备，未知/离线/撤销统一；自动退避 |
| `attach_invalid` | 4401 | attach；不影响原 host/device 配对之外的连接 |
| `host_replaced` | 4409 | 旧 control，旧 generation 数据端收到 host_offline；旧主机进程停止重试防抢占循环，状态显示被替换 |
| `rate_limited` / `capacity` | 4429 | 新连接或自身越限的控制连接（数据配对超速只暂停，不用这个码，见「数据速率」）；retryAfterMs 1–60000，客户端钳制后退避 |
| `service_unavailable` | 4503 | 暂无 tunnel handler 等；显示暂不可用，不降级明文 |
| `timeout` | 4408 | 当前握手/attach/control；允许重新连接 |
| 二进制超长、paired 后 text | 1009 / 4400 | 当前 data pair，两端关闭 |

替换事务顺序：核验 credential 哈希与未撤销 → 分配新 generation 并换 map → 通知旧 control、释放其全部 tickets/data。旧连接的 close 回调只有在 generation 仍相同时才能删在线记录。ticket 消费先原子标记再配对；晚到 attach 永远不能接到新 generation。

管理员撤销先落 SQLite、再断该主机所有连接；进程重启后从 SQLite 仍拒绝。错误凭据不能利用 revoked 错误探测名单：先校验哈希，只有正确 credential 才区分 revoked。

### 限流、队列与计量

下列默认值写进显式 config，并用 fake clock/小限值测试；修改这些工程参数不等于接口版本变化。

| 资源 | 默认值 / 超限动作 |
|---|---|
| 首消息前 pending | 每来源地址 8，全局 1024（T18 从 256 提高）；新来的拒绝，不淘汰旧连接。「地址」：IPv4 按单个地址，IPv6 按 /64，IPv4 映射地址按 IPv4（T18），下同 |
| join 尝试 | 每 IP 5/分钟，burst 5；邀请码至少 256-bit 熵；全局 60/分钟独立桶 |
| host 认证尝试 | 每 IP 30/分钟，burst 10；不能用匿名 data 桶耗尽已认证 control 的心跳；限流键表满时跳过本地址的限额、直接验凭据，凭据对的主机总能重连（T18） |
| device 新建 | 每 `(IP,hostId)` 10/分钟 burst 5；每 IP 60/分钟；pending/匿名每组合 2、每地址（跨主机）4、每主机 16、全局 128（T18 从每主机 8 提高、加每地址 4） |
| authenticated data | 每主机 16，全局 256；匿名保留在独立池，不占已认证池，晋升满额只拒绝当前晋升 |
| 控制帧 | 每 control 30/秒 burst 60；单帧 8 KiB；不传业务 payload；主机对 incoming 的回复（reject、device_state）每条 incoming 有两次不扣这个桶，设备先走、回复迟到也算（T18） |
| WS 层 ping | 协议的心跳都是 JSON 或隧道帧，不用 WS ping；关 `autoPong`，偶尔的 ping 照回，每连接 1/秒 burst 5，超了或这条 socket 待写超过 512 KiB 就以 `rate_limited` 关这条连接（T18） |
| 数据速率 | 每 pair 每方向 4 MiB/s、burst 1 MiB；超速时暂停读源端（背压），欠额还清再继续，不关闭配对，计入 `stats.throttles`（D3，`fee13b6`）；已认证设备不共用易被耗尽的匿名带宽桶 |
| 用户态待转发队列 | 每方向 256 KiB，每 pair 512 KiB；目标 WS bufferedAmount 高 256 KiB/低 64 KiB，暂停源 socket；超上限或连续 30 秒不能排空关闭该 pair |
| 进程预算 | 所有待转发 payload 队列合计 64 MiB；达到水位不接受新 pair，按各 pair 自己预算暂停；systemd 内存上限 512 MiB，超限测试须证明不会正常触发 OOM |

ws 关闭 permessage-deflate；处理库的 maxPayload 在解码/分配前拒绝超大帧；JSON 中长度、对象深度与未知字段也限制。不按客户端提供的 X-Forwarded-For 限流：relay 只监听 loopback，Caddy 在该站点覆盖 `X-Real-IP` 为 socket remote host，relay 只从 loopback 反代读此值，直接测试由注入 peer 地址提供。Web 的 Origin 只允许 app.vibench.dev 或测试显式 origin；Origin 是浏览器减滥用手段，不能代替 host 认证。

host 最近在线时间每 30 秒及 disconnect 时持久化；累计 flow 按从源成功交给目标 send 的 payload 字节计一次（两方向相加，不把一次接收和一次发送重复加）；5 秒批量刷库 + 正常退出 flush。crash 最多丢最近 5 秒计量，不把它说成账单。当前连接数是设备 pair 数，不计 control/attach 两次；列出 anonymous/authenticated/pending，在线状态只来自当前进程。

指标在 Unix 管理 socket 的 stats 中返回：连接/认证失败按 code 的计数、attach 耗时、排队字节/峰值、断线与替换、流量；Noise 握手耗时由主机/Web 测量，relay 不编造。日志只写事件码、短 host ID、计数/耗时，不记录首条消息、帧正文、credential、ticket、cookie、完整 IP 或配对 URL；生产应用日志保留 7 天，host 累计数据长期保存；访问日志不输出 query/headers，可能看到来源 IP，沿用两站严格大小轮转并注明其元数据可见性。

### SQLite 与管理 CLI

relay 数据库 `/var/lib/vibench-relay/relay.sqlite`，目录 0700、文件 0600；WAL + foreign_keys，独立迁移与 busy timeout。时间 UTC ISO。

- `invites(id,tokenHash UNIQUE,note,createdAt,expiresAt,usedAt,revokedAt,hostId)`；invite 前缀 `ri_`，随机 32 bytes，明文仅 create 时输出。id 为另一个非秘密随机标识，用于 revoke/list。
- `hosts(id,credentialHash,note,joinedAt,revokedAt,lastSeenAt,bytesUp,bytesDown)`；note 从 invitation 复制，最多 200 字符，不允许客户端自由覆盖管理员备注。
- 不存 Noise 公钥、用户、业务路由、浏览器 cookie。SHA-256 输入加固定种类域前缀，比较固定长度哈希；哈希不能当 bearer 使用。
- 兑换用单 SQLite 事务：检查 token（used → revoked → expired → invalid 的已知状态）、插 host、条件消费 invite；两个并发请求不能都提交。明文 credential 在事务成功之后仅发一次。

CLI 入口拟为 `pnpm --filter @vibench/relay admin -- <子命令>`，打包后为 `/opt/vibench-relay/current/bin/relay-admin`：

- `invite create --note <文字>` → `{id,invite,expiresAt}`；只此输出含 invite。
- `invite list` → 未用未撤销未过期的 id/note/createdAt/expiresAt，绝不回 token/hash。
- `invite revoke <id>` → 幂等成功；已兑换不能撤销主机，明确说明用 host revoke。
- `host list` → id/note/joinedAt/lastSeenAt/revokedAt/bytesUp/bytesDown/connected/devices。
- `host revoke <hostId>` → 持久撤销与关闭完成后确认；重复幂等。
- `stats`、`health`；`--json` 输出机器格式，错误退出非零，stderr 去敏。

在线 CLI 只连接 `/run/vibench-relay/admin.sock`（0600，同服务用户或 root），不直改运行中数据库，确保 revoke 立即可见。服务未运行时，`admin --offline --db <path>` 可以改名单，但须持有与服务相同的独占 owner lock；锁被占则拒绝，不能绕过。无 TCP/HTTP 管理路由。`GET /healthz` 仅 `{ok:true}`，不返回名单/版本机密，供 loopback 和站外探活。

join 回包丢失：邀请码可能已经消费，中转不持久明文 credential，因此不能重新下载同一凭据。主机命令打印“加入结果未确认；请管理员按邀请 id/备注查名单，撤销可能已创建的主机后发新邀请码”，退出非零，不自动再用旧 invite。不是把 used 解释成自己加入成功。管理员 list 关联 inviteId 可用于排查（不展示 hash）。主机凭据文件必须在本地先预检目录权限/可写与原子 rename 能力；写盘仍失败时同样按未知处理，不能把 credential 打进日志。

### 主机命令、状态与持久化

新增 Server `relay` CLI，live wrapper 为：

| 命令 | 行为 |
|---|---|
| `pnpm live relay join --url wss://relay.vibench.dev/ws --invite-stdin` | 从 stdin 读邀请码（避免 shell history/argv 泄密）；默认 URL 如左；仅未加入可用；成功原子保存 registration，enabled=true，通知运行中 connector |
| `pnpm live relay status` | 去敏 JSON；不输出 credential、公私钥、invite |
| `pnpm live relay off` / `on` | 持久关闭/打开，热更新 connector；不重启 Server/Dispatcher；未加入或 revoked 时 on 明确拒绝 |
| `pnpm live relay leave --yes` | 明确放弃当前注册，关闭全部连接、清 registration，提示 hostId 将改变、所有设备须重配；尽力本地忘记不等于删除 relay 名单，管理员另行 revoke |

already joined 的 join 在联网前失败，必须先显式 leave；网络/邀请码失败不覆盖原文件。重新加入分配新 hostId，不复用旧 credential。Noise key 独立文件不随 on/off 变化，leave 后是否复用主机 key 不改变“hostId 变、须重配”的规则，第 3 期默认保留以免丢失备份身份。

状态固定形状（本机 CLI，不是 Web API）：

```ts
interface RelayStatus {
  relayUrl: string | null;
  hostId: string | null;
  membership: 'unjoined' | 'joined' | 'revoked';
  enabled: boolean;
  connection: 'stopped' | 'connecting' | 'connected' | 'error';
  devices: number;
  lastError: string | null; // 去敏 code，例如 host_replaced
  observedAt: string;
  stale: boolean;
}
```

registration 内容与目录见总 plan。配置 `VIBENCH_RELAY_STATE_DIR` 由 live 脚本和 stack 显式注入，不放 live.env 白名单；dev 缺省用其 DB 所在目录下独立 relay 子目录。`VIBENCH_BUILD_ID` 同理由发布 SHA 注入。Server relay Unix socket 的管理请求只限 status/join/on/off/leave，不能接受任意路径或执行命令；在线 Server 是唯一 writer。停机 CLI 获取同一 state dir 独占锁后写文件；锁占用但 socket 不可用时报错，不通过文件绕开运行进程。CLI 的 timeout/错误是顶层处理，不重试未知 join。

runtime.listen 成功后后台启动 connector，不 await 网络准入；close 取消重连 timer 并释放 WS。registration 损坏显示配置错误、停止 connector，本机仍启动；不自动覆盖或生成新身份。host_revoked 原子落状态并停重连；普通断线保留 membership=joined。只有 fresh socket status 的 connected/devices 可报在线；进程离线时 CLI 读取注册，connection=stopped/devices=0/stale=true。`pnpm live status` 增 relay 字段，用短超时读取，不能拖死 status 或打印秘密。

第 2 期不新增 Web 的 relay status API，账号页禁用理由由第 4 期扩展 http 契约；也不提前开放原注册链接为托管配对链接。新 `relay pair-link` 在第 4 期实现，沿用原 `passkey-link` 入口作兼容别名时要明确它返回新格式。

### 托管 Web 构建与发布交接

W2 从同一代码构建 local/hosted；默认本机不变。hosted 使用公开编译参数而非 `.env` 隐式读取；生产 origin/relay 必须 HTTPS/WSS 且无 query/credentials。产物 `dist-hosted/` 含：index、manifest、sw.js、icons、assets、第三方许可，以及 `build.json`（build、apiVersion、tunnelVersion、mode、origin、relayUrl、文件 SHA-256 清单）。build.json 不包含自身哈希，清单顺序稳定。SW 不缓存页面；第 3 期流式下载适配尚不在本期实现。

第 2 期 hosted 未配对壳不得调用 `/api/auth/methods` 等同源业务接口、不得出现密码输入，也不加载本机 artifact URL。开发入口可显示“连接功能准备中”；生产正式开放配对等第 4 期。用构建/浏览器测试拦截所有请求验证没有业务打向静态站，不能只 grep 打包字符串。

D2 从干净 Git 提交构建，调用 Web 正式 build:hosted；不复制主仓库 .env、node_modules 或整个源码到静态站。命令：

- `pnpm hosted build`：仅本地构建和校验。
- `pnpm hosted deploy --host legacy-web --yes`：上传、校验、切换、探活，独立于 live。
- `pnpm hosted rollback <build> --host legacy-web --yes`：切回保留的发布；不得接受任意路径。
- `pnpm hosted status --host legacy-web`：只读当前 build/版本与保留列表。
- relay 独立 `pnpm relay:release build` / `deploy --host vibench-hosted --yes` / `rollback <build> …`；命令只构建/发布 relay，绝不调用 hosted/live。

这些 --yes 是命令自身的事故保护，不代表任务拥有 VPS 授权。实施者只演练本地假 SSH/临时目录；实际 deploy 前按下节交审批包。

### 双机部署方案（待用户批准，当前不执行）

已读外部部署仓库 `/Users/alice/Code/deploy/AGENTS.md`、两台机器 README、Ansible Caddy 模板。2026-10-29 只读检查 中转主机：Caddy active，ExecStart 为 `/usr/local/bin/caddy-custom`、Restart=on-failure，x86_64，非交互 PATH 未找到 Node。不能假设系统已有可用 Node；不替换现有 Caddy。旧静态主机 同日只读检查为 Caddy active，ExecStart `/usr/bin/caddy`、Restart=on-failure、x86_64，已有 decky-mirror/vocalflow-api 两个独立 vhost。保留两机各自现有二进制与其他站点。

持久配置必须通过外部 Ansible SSOT；拟新增 `roles/vibench-relay/`（仅 中转主机）与 `roles/vibench-web/`（仅 旧静态主机），分别挂到现有 play；修改 `roles/backup/` 增 relay SQLite 的 OSS 快照，监控加站外 UptimeFlare。两边 Caddy 已 import sites/*.caddy，role 只提供本站 vhost，不覆盖整个主配置，不加 layer4。所有 role/模板、远端文件 diff、固定 Node 下载 SHA 与命令输出先交协调者。

| 机器 / 路径 | 所有者与用途 |
|---|---|
| 中转主机 `/opt/vibench-relay/releases/<build>/`、`current` | root 写、relay 只读；Linux x64 Node 24 固定小版本 + 锁定依赖 bundle，SQLite 使用 Node 内置模块，无另装 native addon；仍不得上传 Mac node_modules，发布包须在 Linux x64 Node 下 smoke |
| 中转主机 `/var/lib/vibench-relay/` | vibench-relay 无登录用户独占写；SQLite、owner lock、备份快照暂存 |
| 中转主机 `/run/vibench-relay/` | systemd RuntimeDirectory；admin.sock，0700/0600 |
| 中转主机 `/etc/systemd/system/vibench-relay.service` | Ansible root 模板；绝对 Node 路径，监听 127.0.0.1:3470（应用前再次查冲突） |
| 中转主机 `/etc/caddy/sites/vibench-relay.caddy` | root；relay.vibench.dev 的普通反代 |
| 旧静态主机 `/srv/vibench-web/releases/<build>/`、`current`、`assets/` | 独立静态发布身份写，Caddy 只读；relay 用户/服务器无登录与写入凭据 |
| 旧静态主机 `/etc/caddy/sites/vibench-web.caddy` | root；app.vibench.dev 静态路由、CSP/缓存、download/API 404 |
| 中转主机 backup role 配置 | 6 小时 SQLite 一致快照上传现有 OSS 备份设施；恢复保留 host ID/credentialHash/invite 消费状态 |

relay unit：User/Group=vibench-relay，UMask=0077，NoNewPrivileges，ProtectSystem=strict，ProtectHome，PrivateTmp，仅 StateDirectory/RuntimeDirectory 可写，Restart=on-failure、RestartSec=3、合理 StartLimit，MemoryMax=512M、TasksMax=128。不赋予写 Caddy、静态文件、SSH/发布密钥权限。stdout/stderr 写进中转专用的 journal namespace（7 天 / 100 MB），不改全机 journald，也不接 Vector（用户决定，2026-10-29）。中转站的 Caddy 访问日志写在 `/var/log/vibench-relay/`，不在 Vector 收集的路径里，按天滚动、保留 7 天；不记 WS 首条帧，固定 /ws 无主机 ID；Cookie/Set-Cookie redact。实际部署见 `私有归档·2026-10-29-hosted-relay-publish-cc.md`「部署记录」。

两机分离降低“relay 进程失陷就能修改页面”的风险，但 **中转主机 是 旧静态主机 的 SSH 跳板**，两台都有运维信任链，不能宣称整台 中转主机 root 失陷仍完全隔离 旧静态主机。不开 SSH agent forwarding、不在 中转主机 存 旧静态主机 静态发布私钥、两站发布权限分开；跳板被控仍能阻断发布，旧静态主机 主机密钥验证必须开启。独立 relay 用户仍用于限制其读数据库之外的系统文件/改其他香港服务，与跨机静态发布隔离是两层不同措施。网页发布方、旧静态主机 root 与供应链仍须受信任。

Caddy：relay 站只放 `/ws` 到 loopback，普通 `/healthz` 可公开只回 ok，其余 404，覆盖 X-Real-IP；WS 不启用应用层压缩，不因短 upstream read timeout 断健康长连接。设备 WS 可带合法 Web Origin，host/join/attach 的非浏览器客户端允许没有 Origin，但一律不得凭 Origin 绕过角色认证。app 站 `/api/*`、`/dispatcher/*`、`/agent/*`、`/cli/*`、`/__download/*` 404；`/assets/*` 读共享 assets 目录，缺失 404；其他页面 fallback index，HTML/manifest/SW/build.json no-cache，hashed assets 一年 immutable。CSP 用总 plan 值，connect-src 指香港 relay；不是同源 API 反代。

审批包中的拟执行命令（在外部 deploy/ansible 目录；role 尚待 D2 实现，以下不是现在可以运行的安装脚本）：

```bash
ansible-playbook -i inventory.yml playbook.yml --syntax-check
ansible-playbook -i inventory.yml playbook.yml --limit vibench-hosted --tags vibench-relay --check --diff
ansible-playbook -i inventory.yml playbook.yml --limit legacy-web --tags vibench-web --check --diff
# 用户批准后才应用；角色先校验候选 Caddy 配置，再让 handler reload 现有 unit。
ansible-playbook -i inventory.yml playbook.yml --limit vibench-hosted --tags vibench-relay
ansible-playbook -i inventory.yml playbook.yml --limit legacy-web --tags vibench-web
# relay 专用备份 tag 由新增 role 定义，避免应用其他服务的备份改动。
ansible-playbook -i inventory.yml playbook.yml --limit vibench-hosted --tags vibench-relay-backup
```

安装先备份原站点文件/链接目标/服务 unit，再上传离线校验通过的 Linux 构建包与首份静态产物。Node 版本/校验和、目标 build 必须在实际审批包中给具体值，不能执行带 `<build>` 的范本。首次站点上线前先落有效产物，Caddy validate 必须使用 systemd 当前的二进制路径；不跑 apt upgrade、不替换 Caddy、不重启其他站点。syntax-check 可以本地做；check/diff、应用、首次上传、站外监控 push 都纳入用户批准范围。

### 发布事务、失败与回滚

静态发布：获取远端发布锁 → 本地构建/验清单 → 上传 `<build>.staging` → 远端逐文件校验与拒绝 symlink/路径穿越 → 原子改名 immutable release → 将哈希资源复制到共享 assets（同名不同 hash 拒绝）→ 创建 `current.next` symlink → 同文件系统 rename 到 current → HTTPS 探活 HTML/build.json/SW/深链/旧 assets。发布成功前不删任何旧资源。

上传/校验失败删自己 staging（不触碰 current）；切换后探活失败，在锁内切回保存的旧 current，打印失败与回滚结果。首次发布无旧 current 时恢复未发布状态并明确报错。所有非哈希公开文件必须由 current 指向，不出现半套 manifest/SW。SW 发布本身不缓存页面；回滚期间已装入内存的新代码仍会被版本闸门挡住，这是已知行为。

资源清理另行在成功发布之后：保留至少 30 天且至少最近 5 个 releases，收集所有保留 release 的清单后才删无引用资产；失败/当前/回滚目标不清。资源清理失败只警告，不把线上回滚。不允许 rsync --delete 当前站根目录。

relay 发布：在离线目录解包验证 Linux 产物 → 用临时 SQLite 运行 smoke → 现库一致备份（含迁移版本）→ 切 current 并仅 restart vibench-relay → 探活；旧 control/data 断线属于 relay 发布预期，客户端按退避恢复，不能结束 Mac 的 Agent。失败回旧程序；若迁移不向后兼容，不能直接旧代码读新库，须明确停服务、保存失败库、恢复快照后再启动，注明快照之后加入/撤销可能回退。第 2 期 schema 初版避免复杂破坏迁移。

首次部署整体回滚由 Ansible role `state=absent` 的待实现任务撤回此次两个 vhost 和 relay unit、validate 后 reload 各自 Caddy；不覆盖其他站点、不删除 SQLite/OSS/历史产物、不改 DNS、不停止共享 Caddy。恢复到历史服务则重新应用记录的 role revision 与 release 指针。日常静态 rollback 不需要 reload Caddy。备份恢复在临时路径演练 invite 状态、主机认证与撤销仍正确；复制运行中 WAL 文件不算合格备份。

### 实施步骤

- [x] 1. R2 先写 relay fixtures、错误/状态转换测试，再实现共享校验与 schema（按 fixture → zod → gen:schema）；契约单独提交。依赖用 pnpm add，package.json/lockfile 立即单独提交。
- [x] 2. relay 先写邀请码事务、认证替换/撤销、pair 路由/慢读行为测试，再实现 SQLite、WS、Unix 管理 socket/CLI、限流与指标，新增 AGENTS；跑包全量/类型检查一次。
- [x] 3. H2 等实际 relay 契约签收后，先写临时 state dir/假的 relay 行为测试，再实现主机 CLI/control、runtime 生命周期与 live 转接；测试不启动真实 live；第 2 期 incoming 明确拒绝。
- [x] 4. W2 等 V1-W 结束，完成模式/托管壳、构建 manifest 和请求边界测试，交付真实构建产物清单；新增状态写故事断言与截图。
- [x] 5. D2 接手发布脚本/根命令，先写失败注入和回滚测试，再完成原子发布/资产保留；产出两机 Ansible 文件 diff、具体命令与回滚审批包。只做本地演练，不上传。
- [x] 6. 更新部署/API/模块文档，收尾核对各任务的全量记录与资源清理；协调者审阅、勾选。VPS 部署批准后才执行，其实测结果只回写本 spec 对应风险条目。

### 测试与验证

必须先写行为用例，再实现逻辑；无需为静态措辞写镜像测试。

| 层 | 必测行为 |
|---|---|
| 准入/SQLite | 过期/用过/撤销分别返回；并发兑换单次；失败 rollback；DB/日志查不到原凭据；拿 hash 登录失败；管理员 CLI 重启持久、无 HTTP 管理面 |
| 替换/撤销 | 错 credential 不影响在线数据；正确 credential 替换全部旧 generation；晚 close 不删新主机；撤销立即断所有 pair；重启仍拒绝；匿名未知 host 立即拒绝 |
| WS 状态机 | 首帧超时/畸形/重复首帧/角色变更；ticket 抢用/过期/错 host/旧 generation；配对前 binary 拒绝；paired 后 text 拒绝；双向 byte-for-byte |
| 资源 | 超长、匿名洪泛、慢消费者、过量 control；已有合法 pair 仍传输、control 仍 pong；不驱逐它们；库/内存/队列有界；测峰值，不能只断言 close code |
| 主机 | join 失败原文件不变；回包丢失/写盘失败明确未知；already joined 拒绝；off/on 重启保留；revoked 停重连；普通掉线恢复；本机 listener 不等 relay；status stale；无 Dispatcher 重启 |
| 管理并发 | CLI 与服务 owner lock 排他；撤销提交后无新 attach；离线模式不能并发写；脏 registration 不覆盖 |
| 构建 | local 与 hosted 各 build；静态壳无同源业务请求；无 secret、外部脚本、sourcemap；SW 经典单文件与 manifest、哈希清单匹配 |
| 发布 | 任一步上传/校验/权限/rename/探活失败保持或恢复旧 current；并发发布锁；旧 assets；缺失 assets 404；不同机目标不得串用；rollback 只切目标组件 |
| 恢复/权限 | relay 非 root 用户不能写静态发布/系统配置；SQLite 一致备份恢复 invite/撤销；服务重启恢复；Caddy 候选失败绝不 reload |

本地 relay 用随机端口与临时库，默认包测试不启动真实 Agent；H2 Server 测试只用临时 runtime 和 fake relay。第 3 期才把这些接入 stack --hosted。资源测试记录：并发合法 4 + 攻击连接、传输 100 MiB、慢读 30 秒后的队列峰值、合法连接是否存活及吞吐/延迟，不凭测试机器单次结果承诺公网 SLA。收尾依改动包各一次全量；多人只由收尾者执行，不叠跑。

用户批准两机上线后，交付以下真机步骤而非代做：iPhone Safari 打开 app、添加主屏幕；测首次/二次加载资源字节和时间；能力探测确认 WebAuthn/Push API 存在（不等于完成注册/推送）；第 4/5 期再粘贴配对、Face ID、开启推送、4G 切网/前后台、下载和版本刷新。未完成这些时写“未验证”，不把 JS API 检测计为功能通过。

### 风险与待定

- **需要批准才能执行**：双机 role、上传、reload、relay 安装、备份与站外监控。当前只读和本地开发不受影响；实施者先交具体 build/命令/diff，再由协调者求批准。
- **两机 RTT**：静态首次加载走新加坡，业务 WS 走香港；大陆到新加坡冷启动可能比原香港方案慢（推测），不能拿香港 WS RTT 推断加载时间。验收分别测 DNS/TLS/TTFB/JS 下载/可交互、热启动与首个隧道请求；先保持无页面预缓存，数据决定后续优化。
- **跳板依赖**：legacy-web SSH 经 中转主机；中转主机 故障会同时影响 relay 和静态发布运维，但不应影响已经发布的 旧静态主机 HTTP 服务。保持 host key 验证、无 agent forwarding。
- **Node 与 Linux 产物**：中转主机 非交互 PATH 未找到 Node；D2 用受控固定 Node 24 Linux x64 产物和校验和。Server 当前用 Node 内置 SQLite，relay 沿用它，不额外引入 better-sqlite3。打包可在本机完成纯 JS bundle，但必须由 Linux x64 CI 或获批后的隔离环境验证 Node/SQLite/迁移，不能未经批准在 VPS 装工具。
- **第 2 期 iPhone 前提**：完整 passkey/push 依赖后续隧道；建议协调者把 PRD 分期里的“作为第 3 期前提”改为提前能力探测、完整流程第 4/5 期后实测。没有新增公共明文认证测试后门。
- **invite 结果未知**：只存 credential hash 意味着回包丢失不能无条件恢复凭据；明确管理员撤销孤儿资格后发新 invite，不自动重兑。
- **准入 DoS 边界**：保护既有合法连接，不承诺任何匿名攻击下新设备都可接入。R2 本地 Node 24 实测：4 对合法连接传输 100 MiB 用时 7.786 秒（12.8 MiB/s），并发慢读 30 秒和 64 次匿名新建后合法连接仍存活；用户态队列峰值 196,605 bytes，测试进程 RSS 峰值 329,220,096 bytes（含测试客户端），负载后 ping 52 ms（含轮询等待）。证据见 `tmp/hosted-pwa-relay/work/hpr-relay/resources.json`，不等于公网 SLA。实现按 pair 最大 512 KiB 在准入时预留 64 MiB 全局额度，默认实际总上限 128 对（包括 pending），避免攻击者挤掉既有 pair；分类上限仍独立生效。后续提高并发需联合调整内存预算并复测。已加入但恶意的主机由管理员撤销，不额外做计费配额。T18（安全审阅第 1、2、6 条，`私有归档·2026-11-02-hosted-relay-sec-fix-relay.md`）之后的门槛：知道 hostId 的攻击者要 8 个地址才能占满一台主机的匿名名额、挡住主人设备的重连，32 个地址占满整个中转的匿名名额，128 个地址占满首条消息前的 pending、挡住主机 control 重连和 attach；设备洪泛不再能让主机 control 被关；单个不读的连接发 WS ping 不再能让堆增长。持有整个 IPv6 /48 的攻击者不受这些门槛约束，hostId 泄露后只能 leave 再 join 换一个。细节和理由见 `apps/relay/AGENTS.md`「准入与洪泛」。
- **远端备份**：恢复旧快照可能复活之后撤销的 credential；灾难恢复须按备份时间核对撤销记录，无法确定时暂停 relay 接入并撤销受影响主机重发邀请码，不能恢复即公开接流。
