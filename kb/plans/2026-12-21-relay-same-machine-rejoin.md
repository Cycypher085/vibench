---
created: 2026-12-21
tags:
  - relay
  - onboarding
  - uninstall
---

# 同一台 Mac 重装后，用原准入码重新加入中转

## PRD

### 背景

用户在测试机上彻底卸载后重装，在设置向导里填原来的准入码，页面显示「这枚准入码已用过。未能确认本机已加入。」

被拒的原因是准入码只能用一次，和旧安装是否还在线无关。中转兑换时只看这枚码用没用过，不记机器，也不看旧主机在不在线。这是 [准入码计划](2026-12-19-invite-access-code/index.md) 定下的规则（Q37、Q38）：同一台 Mac 再输入也不能重新加入，彻底清除身份要请维护者撤旧发新。卸载结束时也提示了「旧准入码不能复用」。

卸载后旧主机在中转上没有被撤销，仍占一个名额，而本机的凭据已经删掉。用户只能写信给维护者。丢了加入回包、`relay leave` 之后也是同样的处境。

### 目标

**同一台 Mac 可以再用已用过的准入码加入中转，并取代上一次登记。** 用户确认：Q151、Q152、Q153。本计划取代准入码计划里「同一台 Mac 也不能再用」「彻底清除身份要找维护者」两句；「转给别人用不了」「一个邮箱一台主机」不变。

### 功能与交互

1. **重装后加入。** 在向导或账号页粘贴原来的准入码，直接加入成功。不用找维护者，不用重新申请，官方中转满额时也不排队。手机要重新配对（彻底卸载后本来就要）。
2. **加入结果未确认时。** 再提交一次同一枚码即可。
3. **`vibench relay leave` 之后。** 同一台 Mac 可以用原码重新加入。
4. **已用的码过了七天有效期**，原机仍可重新加入（Q153）。有效期只管第一次使用。
5. **被取代的旧登记**立即作废，连接被断开，显示登记已失效，不自动重连。官方中转的已用名额数不变。
6. **仍然拒绝的情况**：别的 Mac 用这枚码；这台 Mac 当初加入时用的是不带本功能的旧版本，且之后没有用新版本连上过中转；主机被维护者撤销、成员被停用或已换机。提示联系维护者。
7. **认机器的依据**是这台 Mac 的硬件标识算出的哈希（Q152）。它不随卸载、重装系统改变。隐私说明写明中转保存了什么。
8. **卸载、`relay leave`、登记失效时的提示**改成：名额不会释放；这台 Mac 可以用原准入码重新加入；换一台 Mac 才联系维护者。

### 不做的事

- 卸载时联网登出、释放名额。断网卸载、手动删目录、重装系统都覆盖不到；释放后满额时重装的人要重新排队。
- 换一台 Mac 的自助流程。仍由维护者换机或发新码。
- 回收长期离线主机的名额。
- 给本功能上线前已经卸载的主机自动补救。中转没有记过它们的指纹，仍按现有人工流程处理。

### 验收标准

- A · 加入 → 彻底卸载 → 重装 → 同一枚码：加入成功。中转上旧主机已撤销，新主机一台，未撤销主机总数不变。
- B · 另一台机器，或不带指纹的旧版本，用同一枚已用码：被拒绝，旧主机不受影响。
- C · 主机被撤销、成员被停用或已换机后，原机用原码：被拒绝。
- D · 官方中转满额时原机重新加入成功，不访问调查站，成员状态和版本不变。
- E · 新版本连旧中转（1.2.3 的中转程序、未升级的自建中转），旧版本连新中转：加入和重连照常。
- F · 已加入的主机升级到新版本并重连后，中转记下它的指纹，之后卸载重装可以重新加入。
- G · 指纹不出现在中转的日志、管理输出和备注里；公开隐私页写明中转保存了什么。
- H · 300 台上限、调查站同步、排队和 v5 接口的行为都不变；中转可以回退到 1.2.3 的程序。

## Tech Design

### 方案

**主机每次连中转都带上本机指纹，中转把它记在这台主机名下。已用的码配上相同指纹，就在一个事务里撤旧主机、建新主机。**

1. **指纹。** `base64url(SHA-256("vibench-relay:machine:v1\0" + 中转主机名 + "\0" + IOPlatformUUID))`，43 个字符。带中转主机名，两个中转之间对不上同一台机器。在 `apps/server/src/relay/` 里读取和计算，网页加入、终端离线加入、后台重连共用。读不到就不带，加入照常。2026-12-21 在开发机实测 `sysctl kern.uuid` 和 `ioreg` 的 IOPlatformUUID 不是同一个值，用后者。
2. **怎么带。** 放在 WS 升级请求的头 `X-Vibench-Machine` 里，`join` 和 `host` 两种连接都带。格式不对的头当作没带。
   - 不加消息字段：中转对首条消息做严格校验，旧中转见到多出的字段回 `invalid_message`。
   - 不加子协议：1.2.3 的中转见到不认识的子协议直接 403（`apps/relay/src/server.ts` 的 `offered`）。
   - 请求头旧中转会忽略，新旧两边任意组合都不受影响。
3. **记录。** 首次兑换成功时写入；主机认证成功时，带来的指纹和已存的不同就更新。凭据是身份，指纹跟着凭据走，用迁移助理搬到新 Mac 后也对得上。中转只存再做一次域分隔的 SHA-256，和凭据同样对待。
4. **重入的条件。** `join` 遇到已用的码并且带了指纹，以下全部成立才放行：码未撤销；它指向的主机未撤销；有成员关联时成员在用、当前授权就是这枚码；指纹与那台主机名下的记录相等（常数时间比较）。不看码的有效期。任何一条不成立都回原来的 `invite_used`，不区分原因。
5. **重入做什么。** 一个立即事务里：旧主机标记撤销，建新的 `hostId` 和凭据，邀请改指新主机，指纹记到新主机名下，旧主机记下被谁取代。提交后按撤销的做法关掉旧主机的控制连接和配对（`host_revoked`），再回 `joined`。
6. **名额和成员。** 重入不进加入队列，不问调查站，不比上限（一撤一建，净变化为零）。成员保持 `redeemed`，版本不变，不写成员事件，不产生待回传记录。上限表读不出来时照旧回 `relay_checking`。

选新 `hostId` 而不是给旧主机换凭据：旧登记得到明确的 `host_revoked` 并停止重连；被取代的主机留下一行可查的记录；手机上旧的配对不会连到新安装。

否决的备选：

| 备选 | 为什么不用 |
| --- | --- |
| 卸载时通知中转登出 | 见「不做的事」。即使登出，码仍是已用，不改兑换规则就没有用 |
| 钥匙串里存随机密钥当指纹 | 更难冒充，但重装系统或换 macOS 用户就丢，彻底卸载后还留着东西 |
| 调查页验证邮箱后自助换码 | 换机也能自助，但手工码没有邮箱，要改调查站和同步。以后再议 |
| 已用的码谁拿到都能再用、后来者取代 | 违背「转给别人用不了」 |

### 数据变动

| 位置 | 内容 |
| --- | --- |
| 中转 SQLite | 新表 `host_machines(hostId 主键 引用 hosts, machineHash, replacedBy, updatedAt)`。照 `apps/relay/src/capacity.ts` 的做法，在启动事务里 `CREATE TABLE IF NOT EXISTS`，不新增 SQL 文件。**`user_version` 仍是 2**，快照读取器、发布冒烟、6 小时备份都不改。 |
| 主机的 `registration.json` | 不变。不加字段，`vibench rollback` 到旧版本照常读得了。 |
| Server 的库 | 不变，没有迁移。 |

回退到 1.2.3 的中转程序是安全的：它不读这张表；重入留下的主机行和邀请行都是原结构里合法的数据；上限表不受影响。

### 接口变动

- `packages/connection/src/relay.ts`：导出头的名字和取值格式（43 个 base64url 字符）。消息 schema、`RELAY_PROTOCOL`、`schema/relay.schema.json`、冻结的稳定版样例都不变。
- Web 与 Server 之间：`POST /api/relay/join` 的请求、响应、错误码都不变，**不加 `API_VERSION`**，不动 `packages/http` 和 `api-contract.ts`。只改 Web 里固定的提示文字。
- 中转管理：`host list` 每行多出 `machineBound`（布尔）和 `replacedBy`（主机编号或 null）。不输出哈希。
- 调查站与中转之间的同步、名额核对、v5 接口：不变。不新增出站访问。

### 风险与待定

- **指纹是客户端自报的，中转无法验证，硬件标识也不是秘密。** 同时拿到某人的准入码和那台 Mac 硬件标识的人，可以把原主机挤下线并占用那一个名额。每枚码始终最多一台未撤销主机，名额不会被放大；手机固定了主机公钥，连不到冒充者；维护者可以用换机流程恢复。用户已接受（Q152）。
- **存量主机要先升级并连上一次，中转才有它的指纹。** 升级前就卸载的仍要人工处理，发布说明里写明。
- **同一台 Mac 上两份安装共用一枚码会互相取代。** 每次都要人手动输码，被取代的一方停在「已失效」，不会循环。
- **正式中转前面的 Caddy 要把这个头原样转给中转。** 默认会转；发布中转后用一次真实加入核对。若被剥掉，在外部 deploy 仓库放行，先问用户。
- **与并行工作的衔接。** 本计划不改 `API_VERSION`、不加 Server 迁移，和 T143（API 161）、T145（迁移、API 再加一）、T148 没有版本和迁移顺序上的依赖。唯一共同改的文件是 `kb/docs/glossary.md`，各改各的条目，合并前 rebase 到最新 master。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

基于 master `8a9aa9610`（1.2.3 已正式发布，来源 `30b05baf8`，API 160）。官方中转已带 `--host-limit 300`，上限只升不降。

- `apps/relay/src/store.ts`：`inspect` 查到 `usedAt` 就抛 `invite_used`，`screen` 和 `redeem` 都经过它。`redeem` 在立即事务里比上限、建主机、写 `invites.hostId` 和 `usedAt`、推进成员。`authenticate` 核对凭据和撤销。
- `apps/relay/src/relay.ts`：`join` 先 `store.screen`，有上限时进串行队列，向调查站核对后 `finishJoin`。管理撤销走 `revokeHost`：先落库，再 `closeHost(host, 'host_revoked')`。
- `apps/relay/src/server.ts`：升级时读 Origin、子协议和地址，交给 `relay.accept(peer, ip, outcomes)`。
- `apps/relay/src/members.ts`：`eligible` 要求成员没有未撤销的主机；`current` 靠「邀请已用则成员版本多一」核对一致。
- `apps/server/src/relay/join.ts` 的 `redeemInvite` 和 `connector.ts` 的 `connect` 各自 `new WebSocket(...)`，只带子协议。`host.ts` 的 `join` 命令在本机已有登记时回 `already_joined`；连接收到 `host_revoked` 后把登记标成 `revoked` 并停止重连。
- 文字：`apps/web/src/lib/pairing/relay-join.ts` 的 `invite_used`、`join_unknown`；`apps/cli/src/admin/uninstall.ts` 的 `IDENTITY`；`apps/cli/src/admin/ops.ts` 的 `leave` 提示和撤销提示。

### 逻辑变动

**甲 · 中转与连接契约**

- `packages/connection/src/relay.ts`：加头名常量和取值的校验函数。
- `apps/relay/src/server.ts`：升级时读这个头，格式对才传给 `relay.accept`。
- `apps/relay/src/store.ts`：
  - 建表并入启动事务，可放在新文件里，照 `capacity.ts` 的 `migrate`。
  - `redeem` 多收一个可选的指纹，同一事务里写入。
  - 新增重入事务，按「方案」第 4、5 条。不调用 `membership.consume`、`membership.revoked`。
  - 认证成功后按需更新指纹，值没变不写库。
  - `listHosts` 带 `machineBound`、`replacedBy`。
- `apps/relay/src/members.ts`：给重入一条只读核对（成员在用、当前授权是这枚码）。`eligible` 不改。
- `apps/relay/src/relay.ts`：`Client` 记下指纹。`join` 里 `screen` 抛 `invite_used` 且带了指纹时试重入；成功后关旧主机的连接再回 `joined`。`host` 认证后更新指纹。
- `apps/relay/AGENTS.md`、`kb/docs/deployment.md`「主机加入中转」「中转成员与准入码」「官方中转的硬上限」：写明同机重入、它不占新名额、回退边界、怎么从 `host list` 看取代关系。

**乙 · 主机侧、文案和公开说明**

- `apps/server/src/relay/`：新增读硬件标识并算指纹的小模块，读取函数可注入。`redeemInvite` 和 `Connector` 在升级请求里带头。`HostRelay` 把同一个值传给两处。
- `apps/web/src/lib/pairing/relay-join.ts`：
  - `invite_used` →「这枚准入码已用过，中转没有认出这台 Mac。只有当初用它加入的那台 Mac 可以再用。」
  - `join_unknown` →「加入结果未确认。请再提交一次同一枚准入码。」
  - 配套的「检查本机状态」和联系维护者的提示（`apps/web/src/features/account/RelayJoin.tsx`）跟着核对，去掉「不要重试」。
- `apps/cli/src/admin/uninstall.ts` 的 `IDENTITY`、`ops.ts` 的 `leave` 提示和撤销提示：按「功能与交互」第 8 条改写。撤销提示要同时讲清两种来源（被维护者撤销；同一枚码在这台 Mac 上重新加入过）和下一步（`relay leave --yes` 后用原码再试，仍被拒就联系维护者）。
- `kb/docs/glossary.md`「准入码」、`kb/docs/server-internals.md`「主机中转与 owner socket」。
- `landing-design/docs/pages/` 的 `uninstall.md`、`install.md`、`phone.md`、`troubleshooting.md`、`glossary.md`、`privacy.md`：改掉「旧码不能复用」的说法，隐私页加一句中转保存了什么。只改源文件，不发布。
- `kb/plans/2026-12-19-invite-access-code/index.md`：在被取代的两句旁加一行指向本计划。

### 实施步骤

甲、乙各在独立 worktree 里做，分支基于当时的 master。进 worktree 先把主 checkout 的环境和配置文件拷过去。乙依赖甲合入 master。

- [ ] **甲 · 中转与连接契约。** 负责 `apps/relay/`、`packages/connection/src/relay.ts` 及其测试、`kb/docs/deployment.md` 上述三节。
- [ ] **乙 · 主机侧、文案和公开说明。** 负责 `apps/server/src/relay/` 及 `apps/server/test/relay-*.test.ts`、`apps/web/src/lib/pairing/relay-join.ts` 与 `apps/web/src/features/account/RelayJoin.tsx` 及其测试和故事、`apps/cli/src/admin/{uninstall,ops}.ts` 及其测试、`kb/docs/glossary.md`、`kb/docs/server-internals.md`、`landing-design/docs/pages/`、准入码计划里的指向。
- [ ] **丙 · 发布与实机验收。** 依赖甲、乙。发布会结束会话，先问用户。先发中转，再发客户端，最后在实机上走验收 A。

共享路径只有 `packages/connection/src/relay.ts`，归甲。

### 测试与验证

先写测试并见它失败，再实现。只跑相关文件，收尾按根目录 `AGENTS.md` 的表。不涉及 Dispatcher、协议包、会话逻辑和 HTTP 契约，不需要对真实 claude 走查。按 `kb/docs/reliability-checklist.md` 核对 R5、R7、R11。

| 任务 · 验收项 | 怎么验 |
| --- | --- |
| 甲 · A–D | `apps/relay/test/store.test.ts`：同指纹重入成功且一撤一建；不同指纹、没带指纹、没有记录都回 `invite_used`；主机撤销、成员停用、换机后拒绝；过期后仍可重入；两次并发重入只成一次；手工码和成员码各一遍；成员版本和事件不变。 |
| 甲 · 规则 | 一个固定种子的状态模型 property test：随机的加入、重入、撤销、停用、换机、认证更新指纹序列，核对每枚码最多一台未撤销主机、重入不改未撤销总数、撤销后永不可重入。故意改坏一次确认它会失败。 |
| 甲 · D、H | `apps/relay/test/capacity.test.ts`：满额时重入成功、不调用调查站核对；`sync.test.ts` 的样例和请求不变。 |
| 甲 · E、F、G | `apps/relay/test/network.test.ts`：真实 WS 带头和不带头的加入与重连；冻结的稳定版客户端消息照常；格式错误的头被忽略；重入后旧控制连接以 `host_revoked` 关闭。`engine.test.ts`：认证时更新指纹。核对日志和 `host list` 输出不含哈希。 |
| 甲 · H | 新库 `user_version` 为 2，原有表结构不变；已有的 v2 库启动后原地多出新表，失败则整体回滚。收尾 `pnpm test:remote unit --changed`、`pnpm test:remote hosted --changed`。 |
| 乙 · E、F | `apps/server/test/relay-host.test.ts`、`relay-connector.test.ts`、`relay-web-join.test.ts`：加入和重连都带头；读不到硬件标识时不带且照常加入；指纹对同一输入稳定、换中转主机名就不同。用假中转，不读真机。 |
| 乙 · A | 起一个真实的临时中转和隔离的状态目录：加入 → 删掉状态目录 → 同码再加入成功；换一个注入的硬件标识再试被拒。 |
| 乙 · 文字 | `apps/web/test/relay-join.test.ts` 和相关故事；终端提示的测试。网页和终端对同一种结果说法一致（R7）。收尾 `pnpm test:remote unit --changed`，改了故事跑 `pnpm test:remote stories`。 |
| 丙 · A、E、F、H | 发中转后核对：原主机全部重连、`capacity show` 的上限和已用数不变、同步无积压、带头的真实加入被记录（`host list` 的 `machineBound`）。发客户端后在实机上走：加入、`vibench uninstall --full`、重装、同码加入，`host list` 看到一撤一建、总数不变。 |
