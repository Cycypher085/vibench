# Relay

独立 Node 24 中转，只做邀请码/主机名单、WS 配对与不透明记录转发；不引用 Server，不解析 Noise 或业务 HTTP。协议来自 `@vibench/connection/relay`，设计见 `kb/plans/2026-10-29-hosted-pwa-relay/relay-service.md`。H2 交接见 `私有归档·2026-10-29-hosted-relay-relay.md`。

## 运行与测试

在本目录用 `mise exec -- pnpm start -- --db <专用目录>/relay.sqlite --socket <专用运行目录>/admin.sock --port 4640`；仅监听 127.0.0.1。默认路径为 `/var/lib/vibench-relay/relay.sqlite`、`/run/vibench-relay/admin.sock`，不能用本机 live 的目录。目录会设为 0700，文件 0600，所以务必给专用目录，不要直接把数据库放进 `/tmp` 或仓库根目录。

Node 原生执行 TypeScript，只用可擦除语法，禁止 constructor 参数属性等需要 transpile 的写法。部署包必须保留 `drizzle/0001-initial.sql` 和 `drizzle/0002-members.sql` 相对 `src/store.ts` 的路径。改 bundle 路径时一起改打包资源定位并验证 Linux 产物。

`mise exec -- pnpm test` 跑临时库、fake clock 状态机、真实 WS/Unix socket/CLI、SIGKILL 恢复测试，不启动 Agent。资源测试（`test/resources.test.ts`，30 秒慢读和 100 MiB 流量）不在里面，用 `pnpm test:slow`，根目录的 `pnpm test:hosted` 也跑它。只跑一个文件用 `pnpm test test/<文件>.test.ts`，类型检查 `pnpm typecheck`。需要导出测量时设置 `RELAY_RESOURCE_REPORT=<绝对输出文件路径>`（仅测试使用）；默认不写仓库文件。

中转默认只允许 app 站的浏览器。传入可重复的 `--origin <HTTPS 源>` 会替换默认列表，须列全允许的站点，源不带路径或末尾斜杠。先发布支持参数的程序，再改 unit。回滚到旧程序前先撤掉参数。

外层协议与稳定版共用，只加可选字段，不直接改 `RELAY_PROTOCOL`。用 `test/network.test.ts` 核对冻结的稳定版消息和真实中转回复，旧客户端严格校验字段。样例只在发布稳定版时更新。

## 管理

在线管理仅通过 Unix socket，没有 TCP 管理路由。以下命令在仓库根目录运行：

```sh
pnpm --filter @vibench/relay admin -- --socket <path> invite create --note '家里的 Mac'
pnpm --filter @vibench/relay admin -- --socket <path> invite list
pnpm --filter @vibench/relay admin -- --socket <path> invite revoke <inviteId>
pnpm --filter @vibench/relay admin -- --socket <path> host list
pnpm --filter @vibench/relay admin -- --socket <path> host revoke <hostId>
pnpm --filter @vibench/relay admin -- --socket <path> member show <memberId>
pnpm --filter @vibench/relay admin -- --socket <path> member suspend <memberId> --revision <revision>
pnpm --filter @vibench/relay admin -- --socket <path> member replace <memberId> --revision <revision>
pnpm --filter @vibench/relay admin -- --socket <path> member resume <memberId> --revision <revision>
pnpm --filter @vibench/relay admin -- --socket <path> capacity show
pnpm --filter @vibench/relay admin -- --socket <path> capacity raise --from <现值> --to <目标>
pnpm --filter @vibench/relay admin -- --socket <path> stats
pnpm --filter @vibench/relay admin -- --socket <path> health
```

所有输出为 JSON，支持 `--json`；capacity 的错误码是 `capacity_conflict`、`capacity_invalid`、`capacity_not_enforced`；错误只在 stderr 输出固定 code，退出非零。只有 create 输出邀请码明文一次。已使用的邀请不能当作撤销主机，用 host revoke。离线使用 `admin -- --offline --db <path> <同样的子命令>`；在线进程占锁时拒绝，不能直接改业务库绕过。

成员编号从调查站获取。变更用刚查到的 revision，冲突时重新核对主机，不能自动重试。尚未同步的编号显示 unknown、版本 0，可先停用来挡住在途申请。停用、换机先撤旧并断开中转连接。恢复只允许新申请。手工邀请无成员关联。成员变更和兑换在立即事务里写审计及待回传事件，旧的 host revoke、invite revoke 也要同步。只在官方实例显式启用 `--access-sync`，密钥、沙箱和停发见 `kb/docs/deployment.md`「中转成员与准入码」。

## 同一台 Mac 重新加入

WS 升级头 `X-Vibench-Machine` 是主机按中转主机名和硬件标识计算的指纹。只接受 43 个 base64url 字符，格式错误当作没带。旧版忽略这个头，首条消息和子协议不变。首次兑换时记录，之后只在主机凭据通过认证且指纹变化或缺失时更新。中转只保存再做一次域分隔 SHA-256 的结果。指纹由客户端自报，不能单独用来认证，不写日志、备注或管理输出。

`Store.rejoin` 只接受已用、未撤销、主机仍有效且指纹匹配的码。成员码还要核对成员在用、当前授权和版本。七天只限制首次使用。重入在一个立即事务里撤旧建新、改指邀请、转移绑定，不调 `membership.consume` 或 `membership.revoked`，不改成员和事件。主机行只追加或标记撤销，WS 升级时记下已提交的最大 rowid，避免并发请求再次取代刚建的主机。提交后先按撤销流程关旧控制连接和配对，再回 `joined`。条件不符一律回 `invite_used`。

`host list` 的 `machineBound` 表示是否存有绑定，旧行的 `replacedBy` 指向取代它的主机。启动事务原地创建 `host_machines`，`user_version` 保持 2。可保留现库回退到带硬上限的 1.2.3 中转，回退期间无法重入或更新指纹。

## 官方硬上限与加入核对

官方实例启动带 `--host-limit <n>`：数据库没有 `capacity` 行时写入，之后以库里的值为准（`src/capacity.ts`）；没有这一行就是自建，不设上限。上限只升不降（触发器），`capacity raise --from --to` 核对现值、只增到目标值，重复确认返回 `changed:false`。DDL 写在 `src/capacity.ts`，随启动事务原地创建，不新增 SQL 文件，`user_version` 仍是 2：部署包的文件清单、快照读取器和发布冒烟都按 2 写死，改了要连同 `deploy/` 一起改。

`Store.redeem` 在立即事务里数未撤销主机，满了抛 `relay_full`（有成员关联）或 `relay_full_manual`（手工码），所以所有入口都绕不过。`Store.screen` 做同样的只读检查，`Relay.join` 先用它筛掉无效码，同机重入一撤一建，不问调查站、不比上限、不进队列，上限读不出仍回 `relay_checking`。设了上限的首次兑换进一条串行队列（`joinQueue` 个、每个最多 `joinCheckMs`）：有关联的码经 `sync.ts` 的 `createChecker` 向调查站 `POST /access/admit`，答 `admit` 才 redeem，答 `queued` 回 `relay_full`（已满）或 `relay_waiting`（有空位但留给排在前面的人）；失败、超时、答复不合格回 `relay_checking`，不消耗码。网络等待不占数据库事务。`syncOnce` 末尾 `POST /access/capacity` 报告上限和已用数。请求体、签名和答复的样例是 `test/fixtures/admission-sync.json`，调查站侧测试读同一份；只含编号和计数。

客户端有没有带 `vibench-relay-join-outcomes-v1`（`server.ts` 的 `offered`）决定发新码还是旧通用码：没带的客户端收到 `capacity`、`service_unavailable`、`invite_expired`（`relay.ts` 的 `legacy`）。

## 安全与持久化

`relay.sqlite.owner` 是专用 SQLite OS 排他锁，服务和离线 CLI 都持有 `BEGIN EXCLUSIVE` 到退出，异常退出也自动释放。不删运行中的 owner 文件。主库使用 WAL、外键、busy timeout，Drizzle node-sqlite。新库和 v1 库启动时在单事务内升到 v2，离线 CLI 也会迁移。新增迁移前必须补备份、恢复和失败回滚测试，既有 SQL 不改写。发布前快照读取器（`deploy/hosted/remote.py` 的 `SNAPSHOT_READER`）接受 v1、v2。先升级外部 deploy 仓库 6 小时备份的同一段程序，再升级中转。v2 写入后保留现库，只用 v2 停发回退。灾难恢复先停服务，保存库及 WAL/SHM，核清快照后的登记、撤销与成员事件，再按部署文档恢复。一致备份用 SQLite backup 或 `VACUUM INTO`，不能只复制运行中的主文件。

重启仅恢复名单、撤销、计量，不恢复 control/ticket/pair；客户端重新连、重新握手。凭据只存域分隔 SHA-256，管理输出不含 hash；撤销先落库，再清所有连接。最近在线 30 秒刷新及断开落库；流量 5 秒批量及正常退出 flush，crash 最多丢最近批次，不作为账单。bytesUp 是主机 → 设备，bytesDown 是设备 → 主机，只计目标 send callback 成功的 payload 一次。

默认不相信任何转发头。生产 Caddy 必须覆盖 X-Real-IP 为真实 remote host，且仅经 loopback 转发，再显式传 `--trust-proxy`；无效/缺失 X-Real-IP 拒绝升级，X-Forwarded-For 永不使用。Origin 默认仅 app.vibench.dev，非浏览器可以没有 Origin；它不代替 credential 认证。无 query、关闭压缩，WS 解码硬上限 65535，JSON 进一步限制 8192 字节。

所有容量在 `src/config.ts`。匿名和 authenticated 独立计数，晋升/降级越限只关闭对应 pair。还限制零长度帧的队列条数、限流键数量、socket 总数；排队字节包含正在 send 的 payload。数据背压通过 ws.pause/resume，最多 30 秒不排空；不同 pair 不共用匿名带宽桶。每 pair 每方向的字节桶（4 MiB/s、突发 1 MiB）不够时不关 pair，只暂停读源 socket，让 TCP 背压传回发送方；已经读进来的记录照常排队，仍受队列上限约束。等 `tick`（100 ms）看到欠额还清，再按队列状态恢复读取。暂停次数计入 `stats.throttles`；`failures.rate_limited` 只剩 join/host/device 准入、控制帧洪泛和 WS ping 洪泛的拒绝（D3，决定 26；T18）。不要记录输入、原始异常、credential、ticket、完整 IP 或业务字节。拒绝和失败不按次写日志：`tick` 每 `logMs`（60 秒）最多汇总一行 `{"code":"failures","counts":{…}}`（上一行之后各码新增的次数），`shutdown` 补报最后不足一分钟的。按次写的话，匿名客户端决定失败的频率，能刷掉 journal namespace 的 100 MB 配额（安全审阅 D-O6）；新加的日志也必须是有界的，像 `host_ready` 这样只有凭据对的主机才能触发。日志保留/轮转与 systemd 限制由 D2 配置。

## 准入与洪泛（安全审阅第 1、2、6 条，T18）

- **WS 层 ping**：协议里的心跳都是 JSON（control）或隧道帧（data），客户端不需要 WS ping。`autoPong` 关着，由 `Relay.ping` 决定回不回：每连接 1/秒、突发 5，偶尔的 ping 照回；超过这个速率，或者这条 socket 还有超过 `pongBufferBytes`（512 KiB）没写出去（对端不读），就以 `rate_limited` 关这条连接（配对则两端一起关）。不要重新打开 `autoPong`：对端不读时自动回的 pong 会堆在堆里，单连接 16 MiB 的 ping 曾让堆涨到 600 MiB。
- **主机对 incoming 的回复不扣控制桶**：每发一条 `incoming`，主机多两次回复额度（reject，或晋升加一次降级），`reject`/`device_state` 先用额度，没额度才扣 30/秒、突发 60 的控制桶；设备先走、回复迟到也用额度。否则知道 hostId 的人连发必被拒的设备，就能借主机的 reject 让中转关掉主机 control 和它的全部配对。不按主机限制新建配对的速率：那会成为一个所有设备共用、攻击者能耗尽的桶，挡住主人的设备重连。
- **地址**：每地址的限额（pending、限流键、匿名名额）按 `addressKey` 计：IPv4 按单个地址，IPv6 按 /64，IPv4 映射地址按 IPv4。
- **限流键表满时**（8192 个键，被别的地址占满），主机认证跳过本地址的限额、直接验凭据：凭据对的主机总能重连，错的照样 `host_unauthorized`。设备的新地址这时被拒（`rate_limited`）。
- **门槛**（知道 hostId 的攻击者要多少个地址才挡得住，已建立的连接一律不被挤掉）：
  - 主人设备重连（新配对都先以匿名进来）：每主机匿名 16、每地址每主机 2，要 **8 个地址**同时占满一台主机，7 个及以下挡不住；占住的配对最长 60 秒，之后要重新连。主机侧匿名池同为 16，不再单设握手名额，配对后 3 秒不发首条 NK 就被主机关掉（`apps/server/src/relay/data.ts`）。
  - 整个中转的新配对：匿名全局 128、每地址跨主机 4，要 32 个地址。`anonymousGlobal` 不调低：所有新配对都先是匿名的，调低只会让更少的地址就能挡住所有人。
  - 主机 control 重连和 attach：首条消息前 pending 全局 1024、每地址 8，要 128 个地址；首条消息之前分不出角色，所以靠全局名额远大于单地址名额来留余量。`firstMessageMs` 保持 5 秒：占用是按个数的，缩短等待不减少一个地址能同时占的数量。
  - 新设备地址：限流键每地址最多 4 个（host、join、device、device+hostId），约 2048 个地址才能填满键表。
  - 持有整个 IPv6 /48 的攻击者有 65536 个 /64，上述门槛对他不成立。hostId 泄露后能做的只是 leave 再 join 换一个 hostId。

全局队列在准入时按每 pair 最大预算预留，不实际预分配 Buffer。默认 64 MiB / 512 KiB 允许最多 128 对 pending/paired；authenticatedGlobal=256 是该分类自身上限，仍受总预算限制。这一保守准入保证已有 pair 的额度不会被别的 pair 抢走；以后提升并发应一起调整内存预算并重新压测，不能只放大连接计数。

## 配对的关闭

- 主机对已关闭、已过期或不属于自己的配对发来 `reject` / `device_state` 时，忽略并计入 `stats.staleControl`，不关 control：设备可能在主机回复途中离开，主机无从知道。对自己还没 attach 的配对报 `device_state` 仍是主机的错，按 `invalid_message` 关 control。
- 一端正常断开（`disconnect`）时，它已经发出、还排在中转用户态队列里的记录先交给另一端，队列空了再以 1000 关另一端；排空期间不再接受另一端的新记录，最长 `closeDrainMs`（5 秒），超时以 `timeout` 关闭。已交给 socket 的记录排在 close 帧之前，不用等它的回调。越限、协议错误、撤销、主机离线仍立即关闭，不排空。剩下的风险：另一端读得很慢时，已交给 socket 但还没进内核的数据仍受 `SocketPeer.close` 的 1 秒 terminate 限制。
- 已知、不改：主机把配对降级为匿名时 `anonymousSince` 重新计时，不是累计。主机现在登出即关通道、不再降级，所以不影响使用（`私有归档·2026-10-29-hosted-relay-relay-fix.md`）。
