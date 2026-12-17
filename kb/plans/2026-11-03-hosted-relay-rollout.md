---
created: 2026-11-03
tags:
  - hosted-pwa
  - relay
  - live
  - deploy
  - acceptance
---

# 第 6 期上线计划与审批包：live 部署、加入中转、托管 Web 重发、实机验收

总 plan：[`2026-10-29-hosted-pwa-relay/index.md`](2026-10-29-hosted-pwa-relay/index.md)（PRD「分期」第 6 条、「验收标准」1–10、21、22）。任务：T25（`hpr-p6-plan`），brief 决定 49、50。本文写于 2026-11-03，只读查看，没有执行任何改 live 或 VPS 的命令。

**前提**：T24（`hpr-harden-apply`）已于 2026-11-03 11:46 上线（`9745c73`）：线上中转是 `b486339b5dc772901b3907a0f6e4204f9debcdc6`，回滚目标 `c21fde2`；中转 unit 收紧了沙箱（`IPAddressDeny=any`、系统调用白名单）。主机认证、配对、隧道、计量写库这些路径要到 live 加入后才第一次在新沙箱下走到，所以 2.6 加入之后专门复查一次（T24 总结「交给协调者」第 2 条）。两个版本的中转外层协议和 master 一致，中转万一回滚到 `c21fde2`，本计划照样能执行。

## 给用户的摘要

**要批的事**：把 live 从 10-27 的 `04d0700` 部署到 master，live 加入线上中转，托管 Web 按同一个提交重发，然后两轮验收：先由一个新 agent 在这台 Mac 上用真实浏览器验，再由你在 iPhone 上验。

| 步骤 | 动什么 | 影响 |
|---|---|---|
| 2.2 构建托管 Web | 只在本机构建，不上线 | 无 |
| 2.3 live.env | 加 `VIBENCH_WEB_ORIGIN=https://app.vibench.dev`，另有两项可选（第 5 节 Q2） | 下次 live 启动时生效 |
| 2.4 live 部署 | `pnpm live deploy --yes <R>`：停 live、备份库、换代码、编译、启动，执行 9 个迁移 | **结束 live 上正在跑的 claude 会话**（你已知道）。执行者先看 live 的 Dispatcher 有没有 Agent 子进程，有就先问你。停机几分钟（推测）。本机入口现在本来就打不开（第 1 节），部署后恢复 |
| 2.5 托管 Web 发布 | `pnpm hosted deploy` 到 legacy-web | `app.vibench.dev` 从「连接功能准备中」换成可配对的页面。还没有任何人用 |
| 2.6 加入中转 | 在 vibench-hosted 生成一个邀请码，经管道交给 `pnpm live relay join` | 从此可以从 `app.vibench.dev` 配对这台 Mac。不重启 Server、Dispatcher 和中转 |
| 2.7 身份文件备份 | 把中转凭据和 Noise 密钥复制一份到 `.live/backups/`（不打印内容） | 无 |
| 第 3 节 无人值守验收 | 新 agent 在本机浏览器里配对两台临时设备，验完删掉；`relay off/on` 一次；可选停一次 Server | 托管页面短暂不可用；本机入口和会话照常（第 5 节 Q4） |
| 第 4 节 iPhone 验收 | 你操作，33 项（P0–P32，其中几项可选），约 1.5–2 小时（推测） | — |

- **用户数据**：live 从没有过通行密钥和推送表，迁移里「删旧通行密钥、删旧推送订阅、撤销不属于本主机的通行密钥登录、缩短通行密钥登录」在 live 上都是空操作。密码登录不变（仍 180 天），本机入口已登录的浏览器部署后仍是登录状态。业务数据（项目、Issue、会话）只做加列、改名和表重建，不删行。详见 1.2。
- **回滚**：每一步单独可退，互相没有必须的先后。最快的止损是 `pnpm live relay off`（托管页面全部断开，本机入口照常，可随时 `on`）。live 本身出问题时，修好再部署通常比恢复库好；恢复库会丢掉部署之后写入的数据。见 2.9。
- **要批准的命令**：第 2 节、第 3 节代码块里的命令，原样执行；遇到和本文不一样的情况就停下问。汇总：
  - 本机：`envops set` live.env；`pnpm hosted build --ref <R>`；`pnpm live deploy --yes <R>`；`pnpm hosted deploy --host legacy-web --yes --archive <包>`；`pnpm live relay join --invite-stdin`；复制身份文件到 `.live/backups/identity-…`。
  - vibench-hosted：`relay-admin invite create --note "Atlas live"` 一次，失败时最多再生成一次；其余只读。
  - 验收 agent：`pnpm live relay pair-link`、`pnpm live relay off` / `on`；第 5 节 Q4 同意时 `pnpm live stop server` / `start server`；Q5 同意时经托管页面建一个验收项目和一条产物 Issue。
  - 只在出问题时：2.9 的回滚命令；Q10 同意时，2.6「沙箱异常」里退回中转 unit 的那几条（deploy 仓库工作区、Ansible `--limit vibench-hosted --tags vibench-relay`、重启中转）。
- **`<R>`**：部署的提交，执行时取 `git rev-parse master`。它和本文审过的代码（`e062b47`）之间只能有文档改动，否则停下问（2.1）。
- **要你定的**：十件，每件都有建议，见第 5 节。只回「照建议」也可以。

## 1. 现状

2026-11-03 11:40–11:48 只读查看，原始输出在 `tmp/hosted-pwa-relay/work/hpr-p6-plan/`。

### 1.1 live 与 master

| 项 | 值 |
|---|---|
| live | `04d0700468fd2144433df73a6889f8a4f06c7c55`，2026-10-27 部署 |
| master | `e062b479cc48688d0adb5e23c73425a695b6030d`，领先 live 157 个提交（48 个 feat），`live-master-log.txt` |
| master 的版本 | `API_VERSION` 7、`TUNNEL_VERSION` 1 |
| live 的版本 | **没有版本机制**：`04d0700` 里还没有 `packages/connection` 和 `/api/version`。按决定 15，这次部署是基线，已经打开的本机入口旧标签页不会自动提示，要手动刷新一次 |
| 进程 | `live-server`、`live-dispatcher` Running 6 天 13 小时；**`live-caddy` 是 Completed**；`live-tunnel`（旧的 cloudflared，新版本已删）Disabled |
| 本机入口 | **打不开**：`curl https://127.0.0.1:10443/api/auth/me` 是 000，直连 Server 的 `/healthz` 是 200。Caddy 在 2026-11-03 05:30:05 收到 SIGTERM 正常退出（`live-caddy-tail.txt`），正是这台 Mac 定时唤醒的时刻；`04d0700` 的进程策略是 `restart: on_failure`，退出码 0 不重启。谁发的 SIGTERM 没查。master 的 `process-compose.live.yaml` 改成了 `restart: always`，部署后不会再这样停着 |
| Dispatcher | 11:47 没有子进程（没有正在跑的 claude 或 codex） |
| 中转 | `management_unavailable`（旧版本没有中转连接器）；`.live/relay/` 还不存在 |
| 无人值守 | 自启关着（`autostart.enabled: false`）；停电来电后不会开机（`powerLossRestart: false`）；自动登录匹配；`systemSleepMinutes: 0` |
| live worktree | 在 `live` 分支，没有未提交的改动 |
| 磁盘 | 剩 23 GiB（95%） |
| 最近的库备份 | `.live/backups/<snapshot>`（10-27 那次部署前） |

这次部署一次带上 10-27 以来的全部功能，不只是托管：导航重做（首页、项目表、顶栏）、提示词页、接力会话（Code Review、验收）、自我验收、无人值守的自启和自动重启，以及第 1–5 期的托管相关部分。它们都在 dev 上用过。

### 1.2 迁移与用户数据

live 启动时会执行 9 个迁移（`migrations-new.sql`）。Server 自带三层保护：迁移前在库旁写一份 `VACUUM INTO` 快照，全部迁移在一个事务里，结束时外键或任何一张表的行数不对就整个撤销、Server 不启动（`apps/server/AGENTS.md`「迁移」）。`pnpm live deploy` 自己还会在停机后另做一份快照。

| 迁移 | 做什么 | 在 live 上的效果 |
|---|---|---|
| `20261027150000_acceptance_turns`、`…160000_acceptance_boundaries` | 验收批次加 `turnKey`、`invalidatedAt` 并回填 | 只改验收批次的记账，不删行 |
| `20261027170000_follow_up_sessions` | `issues.acceptanceRequest` 改名 `followUpRequest`，加 Code Review 的配置列和新表 | 数据保留 |
| `20261027180000_review_submissions` | 重建 `acceptance_submissions`（加 `kind`） | 逐列拷贝，不删行 |
| `20261028133731_passkeys` | 建通行密钥表，`logins` 加 `passkeyId` | 空表 |
| `20261028142142_web_push` | 建推送订阅和 VAPID 表；`attentionPushedSince = attentionSince` | 空表。已经在等的 Issue 被记为「推过了」，部署后不会为它们补发通知 |
| `20261102080941_pairing_hosts` | 删通行密钥登录和全部旧通行密钥（决定 16） | 空操作：live 没有通行密钥 |
| `20261102145030_push_scopes` | 删全部推送订阅、重建表（决定 16） | 空操作：live 没有订阅。总 plan 说的「每台设备要重开一次通知」对 live 不适用，live 上任何设备开通知都是第一次 |
| `20261103013127_login_verification` | `logins` 加 `verifiedAt`；通行密钥登录的到期缩到最后使用后 30 天（决定 42） | 加列；缩期是空操作。密码登录不受影响 |

另外两条启动时的规则：决定 41「Server 启动时撤销不属于当前 hostId 的通行密钥登录」在 live 上没有可撤的；密码登录的寿命仍是 `VIBENCH_LOGIN_TTL_DAYS` 默认 180 天，没变。

### 1.3 live.env

`envops list-keys` 只有 `VIBENCH_DISPATCHER_SECRET` 一个键（`live-env-keys.txt`）。master 的白名单（`deploy/live.ts:208`）：

- **必须加**：`VIBENCH_WEB_ORIGIN=https://app.vibench.dev`。没有它，生成配对链接报错，通行密钥的 RP 也没有（`私有归档·2026-11-02-hosted-relay-pair-server.md`「交给协调者」第 6 条）。值要和托管构建里的 origin 逐字相同，不带结尾斜杠。以后改它，所有托管设备的通行密钥和推送订阅都失效。
- **可选**：
  - `VIBENCH_HOST_NAME`：缺省取系统主机名去掉 `.local`，这台是 `Atlas`。
  - `VIBENCH_PUSH_SUBJECT`：缺省回落到 `VIBENCH_WEB_ORIGIN`（`https:` 主题，Apple 和 FCM 都接受）。
  - `VIBENCH_PUSH_PROXY`：缺省直连。本机 Clash 的 mixed-port 是 `http://127.0.0.1:7897`（`kb/docs/claude-safety.md`）。
- **不用加、也加不进**：`VIBENCH_BUILD_ID`、`VIBENCH_RELAY_STATE_DIR`、`VIBENCH_COOKIE_SECURE` 由 `process-compose.live.yaml` 设置。
- **不用删**：现有的键都在白名单里，部署第 1 步的检查能过。

### 1.4 两台 VPS（`vps-readonly.txt`）

| 部件 | 状态（11:42） |
|---|---|
| 中转 vibench-hosted | 11:42 还是 `c21fde2`；**11:57 复查**：`b486339` current（T24 发布），保留 `c21fde2`、`fee13b6`、`2f7e593`、`ed2582d`；11:46:23 启动，`NRestarts=0`；`IPAddressDeny` 是 `::/0 0.0.0.0/0`、`IPAddressAllow` 是回环；`stats` 全 0（`failures` 里一个 `rate_limited`，是 T21a/T24 的 ping 核对留下的）；`host list`、`invite list` 都是空的 |
| 托管 Web legacy-web | `ed2582d`，API 1、隧道 1，只有这一个 release |
| 站外 | `https://relay.vibench.dev/healthz` 是 `{"ok":true}`；`app.vibench.dev/build.json` 是 `ed2582d` |

和本计划有关的核对：

- **中转与主机协议**：`b486339` 到 master 之间 `apps/relay`、`packages/connection`、`packages/noise` 没有差异；`c21fde2` 到 master 只差中转自己的限额配置和 D-O6 日志。主机连哪一版中转都行。
- **托管 CSP**：`apps/web/build/web-build.ts` 的 `hostedCsp()` 从 `ed2582d` 起没变（这个文件只多了 `workspaceNotices`），和 旧静态主机 上 role 变量 `vibench_web_csp` 一致，所以**不用动 旧静态主机 的 Ansible**。2.2 仍逐字比一次。
- **发布工具**：`deploy/hosted/` 从 `b486339` 起没改，T21b 在 `b486339` 上跑过 `pnpm test:publish` 30/30。托管 Web 那半的发布事务从首发（`a2935e9`）起没变，只有中转快照那半改过。
- deploy 仓库：T24 的加固补丁已在本地提交为 `8af25fb`（不 push）。本计划正常执行时不碰 deploy 仓库；只有 2.6 发现沙箱挡住了主机的路径时，才按 2.6 的「沙箱异常」退回 unit。
- master 在 `e062b47` 之后只多了 T24 的两个文档提交（`9745c73`、`c398ac1`），2.1 的「只有文档改动」检查能过。

### 1.5 这台 Mac 的电源（`pmset.txt`）

- **每天 01:30 定时睡眠、05:30 定时开机/唤醒**（`pmset -g sched` 的重复事件）。11-02、11-03 两晚都是 01:40 由 loginwindow 发起睡眠，之后每 15 分钟左右一次 DarkWake，11-03 有五次 `Dark Wake Thermal Emergency`。这段时间托管页面会显示「Atlas 现在不在线」，推送也发不出。
- `autorestart 0`（停电来电后不开机），`womp 1`，`tcpkeepalive 1`，`sleep 0`（被 caffeinate 挡着），`displaysleep 20`。
- 验收 9（拔电源）需要 `autorestart 1` 和 live 自启，现在都没有（第 5 节 Q6）。

## 2. 上线步骤

### 2.0 约定

- **执行者**：按决定 50 默认是本任务的 agent（`hpr-p6-plan`）。第 3 节的验收另派新 agent（建议名 `hpr-p6-accept`），不让执行者自己验。第 4 节由你做。
- **记录**：执行的输出存 `tmp/hosted-pwa-relay/work/hpr-p6-plan/run/`，部署记录写进新的 `私有归档·2026-11-0X-hosted-relay-rollout.md`。邀请码、配对链接、credential 不写进任何文件和输出。
- **通用的停下条件**：任何一条预期不符；命令报了本文没写的错；需要 `sudo`、改 `pmset`、动 launchd、改 deploy 仓库或 旧静态主机 的 Ansible。停下后写清楚现象和已做到哪一步，交给协调者转你。
- 命令都在 `/Users/alice/Code/vibench` 里运行，`R` 在 2.1 里设定，后面每个 Bash 调用开头重新 `R=…`（shell 变量不跨调用）。

### 2.1 执行前的只读检查（执行者）

```sh
cd /Users/alice/Code/vibench
R=$(git rev-parse master); echo "R=$R"
git diff --stat e062b479cc48688d0adb5e23c73425a695b6030d "$R" -- . ':(exclude)kb/**' ':(exclude)**/*.md'   # 空
git diff --stat "$R" -- deploy/live.ts deploy/live.sh deploy/live-restart-delay.sh deploy/hosted         # 空：工作区的发布脚本就是 R 的
git show "$R:packages/connection/src/version.ts" | grep -E '^export const (API|TUNNEL)_VERSION'          # 7 和 1
git -C /Users/alice/Code/vibench-live status --short --branch                                            # "## live"，没有别的行
pnpm -s live status                                                                                     # live = 04d0700…，running: true
envops list-keys "$(pnpm -s live dir)/live.env"                                                         # 只有 VIBENCH_DISPATCHER_SECRET（或 2.3 已加的）
pnpm relay:release status --host vibench-hosted                                                              # current = b486339b5dc772901b3907a0f6e4204f9debcdc6
pnpm hosted status --host legacy-web                                                                      # current = ed2582d…，apiVersion 1
ssh vibench-hosted 'systemctl is-active caddy vibench-relay; A=/opt/vibench-relay/current/bin/relay-admin; for c in health stats "host list" "invite list"; do runuser -u vibench-relay -- $A $c; done'
df -h /Users/alice/Code/vibench-live | tail -1                                                           # 可用 ≥ 10 GiB
```

- 第一条 diff 不空：审过之后又有代码进了 master。停下，把 diff 交给协调者。
- 中转不是 `b486339`：有人动过中转，停下问；是回滚到了 `c21fde2` 的话本计划也能继续（1.4），但要先确认原因。
- `host list` 不空或 `stats.hosts` 不是 0：有别的主机加入了，停下问。
- 现在是 01:20–05:40 之间：不开始，避开定时睡眠。

### 2.2 先构建托管 Web，不上线（执行者）

先构建，live 停机时就不用等它；构建失败也不会碰到线上。

```sh
cd /Users/alice/Code/vibench; R=$(git rev-parse master)
pnpm hosted build --ref "$R"
T=/Users/alice/Code/vibench/tmp/releases/hosted/$R.tar
shasum -a 256 "$T"; cat tmp/releases/hosted/latest.json                                    # 两边 SHA-256 相同，testOnly: false
tar -xOf "$T" ./build.json | jq '{build, mode, apiVersion, tunnelVersion, origin, relayUrl}'  # build = R，hosted，7，1，https://app.vibench.dev，wss://relay.vibench.dev/ws
diff <(tar -xOf "$T" ./build.json | jq -r .csp) <(curl -sS https://app.vibench.dev/build.json | jq -r .csp) && echo csp-same
```

**停下**：CSP 不同（要先改 旧静态主机 的 role 变量并应用 Ansible，那是另一份审批）；版本不是 7/1；构建报错。

### 2.3 live.env（执行者）

```sh
cd /Users/alice/Code/vibench
E="$(pnpm -s live dir)/live.env"
printf 'https://app.vibench.dev' | envops set "$E" -k VIBENCH_WEB_ORIGIN
# 第 5 节 Q2 同意时才加：
printf 'http://127.0.0.1:7897' | envops set "$E" -k VIBENCH_PUSH_PROXY
envops show "$E" -k VIBENCH_WEB_ORIGIN VIBENCH_PUSH_PROXY
envops list-keys "$E"
```

预期：`VIBENCH_WEB_ORIGIN` 显示的是完整地址（不是密钥，envops 可能部分打码，看首尾即可）；键都在 1.3 的白名单里。正在跑的旧 live 不读它，下一步部署后生效。

**回滚**：`envops delete "$E" -k VIBENCH_WEB_ORIGIN`（加了 `VIBENCH_PUSH_PROXY` 的同样删掉）。

### 2.4 live 部署（执行者）

```sh
cd /Users/alice/Code/vibench; R=$(git rev-parse master)
D=$(pgrep -f 'vibench-live/apps/dispatcher/dist/vibench-dispatcher' | head -1); pgrep -lP "$D" && echo BUSY || echo idle
```

**是 `BUSY` 就停下问你**：live 上有正在工作的 Agent，部署会结束它。`idle` 才继续：

```sh
cd /Users/alice/Code/vibench; R=$(git rev-parse master)
pnpm live deploy --yes "$R" 2>&1 | tee tmp/hosted-pwa-relay/work/hpr-p6-plan/run/live-deploy.log
```

这一步按 `kb/docs/deployment.md`「部署」做六件事：检查、停 live（先停 Dispatcher）、把库快照到 `.live/backups/<UTC>-04d0700468fd/`、`reset --hard R`、`mise install` 和 `pnpm install --frozen-lockfile` 后编译 Web/Dispatcher/CLI、启动并等到 `/api/auth/me` 返回 401。依赖都在本机 pnpm store 里（主 checkout 用的是同一份锁文件），推测几分钟内完成。

部署后核对：

```sh
cd /Users/alice/Code/vibench; R=$(git rev-parse master)
pnpm -s live status
curl -sk https://127.0.0.1:10443/api/version; echo
curl -sk -o /dev/null -w 'me %{http_code}\n' https://127.0.0.1:10443/api/auth/me
curl -sk -H 'X-Vibench-Api-Version: 7' -H 'X-Vibench-Tunnel-Version: 1' https://127.0.0.1:10443/api/auth/methods; echo
LIVE=$(pnpm -s live dir); stat -f '%Sp %N' "$LIVE/relay" "$LIVE/relay/noise-key.json" "$LIVE/relay/noise-identity-established"; ls -d "$LIVE"/backups/*-04d0700468fd
L=/Users/alice/Code/vibench-live/tmp/process-compose
grep -E 'database backed up before migrating|migrat' $L/live-server.log | tail -5; grep -E '"level":(50|60)' $L/live-server.log | tail -5
tail -n 3 $L/live-dispatcher.log
pnpm live relay status
```

**预期**：

- `status`：`live` 等于 R；`live-server`、`live-dispatcher`、`live-caddy` 都是 Running；没有 `live-tunnel`；`unattended.problems` 仍有自启和停电两条（第 5 节 Q6）。
- `/api/version` 是 `{"apiVersion":7,"tunnelVersion":1,"dispatcherProtocolVersion":…,"build":"<R>"}`；`me 401`；`methods` 是 `{"ingress":"local","password":true,"passkey":false,"webOrigin":"https://app.vibench.dev"}`。
- `relay` 目录 `drwx------`，两个文件 `-rw-------`：Server 第一次在线启动时生成了 Noise 身份。只看权限，不读内容。
- Server 日志有 `database backed up before migrating`，没有 level 50/60 的错误；Dispatcher 最后一行是 `connected`。
- `relay status`：`membership: unjoined`，`lastError` 不是 `configuration_error` 或 `state_error`。

**本机入口**：部署后 `https://localhost:10443` 恢复。之前打开的标签页（如果还有）是旧代码，没有版本提示，要手动刷新一次（决定 15）。

**停下的条件与处理**：

| 现象 | 处理 |
|---|---|
| 第 1 步检查没过 | 什么都没动，live 照旧（Caddy 仍停着）。停下报告 |
| 安装或编译失败（多半是网络） | live 停着。看点名的日志，原因明确且与代码无关时重跑一次 `pnpm live deploy --yes "$R"`；再失败按 2.9 回滚 live |
| Server 启动失败，日志里是迁移被撤销 | 迁移没生效，库是原样的。不重试，按 2.9 回滚 live，停下报告 |
| 启动了但上面的核对有一项不符 | 不进入 2.5。先 `pnpm live relay status` 确认没有加入中转，停下问；能在 15 分钟内定位并修正就修，否则回滚 |

### 2.5 托管 Web 发布（执行者）

```sh
cd /Users/alice/Code/vibench; R=$(git rev-parse master)
T=/Users/alice/Code/vibench/tmp/releases/hosted/$R.tar
shasum -a 256 "$T"                                                  # 与 2.2 记下的相同
pnpm hosted deploy --host legacy-web --yes --archive "$T"
pnpm hosted status --host legacy-web
curl -sS https://app.vibench.dev/build.json | jq '{build, apiVersion, tunnelVersion}'
curl -sSI https://app.vibench.dev/probe | grep -i -E '^HTTP|^content-security-policy|^cache-control'
sh /Users/alice/Code/vibench/tmp/hosted-pwa-relay/work/hpr-relay-upgrade/offsite-probe.sh
```

这一步的发布事务见 `kb/docs/deployment.md`「发布事务」：解包核对、复制 assets、原子切换 `current`、在 旧静态主机 上逐项探活，失败自动切回 `ed2582d`。

**预期**：deploy 返回 `ok`，`current` 是 R、`previous` 是 `ed2582d…`；`status` 的 `versions` 是 API 7、隧道 1，`releases` 有两个；站外 `build.json` 的 `build` 等于 R、API 7；`/probe` 200，带 CSP、`no-cache`；`offsite-probe.sh` 和 T21a、T24 一样（中转 `/healthz` ok、`/ws` 带子协议 101、不带 403、`/other` 404，其他站点照旧）。`offsite-probe.sh` 在 tmp 里，不在了就只跑上面两条 curl。

**停下**：发布事务失败（线上自动保持 `ed2582d`），把 JSON 输出交回来；不手动重试第二次。

**回滚**：`pnpm hosted rollback ed2582d0168ead17aa424588351c1c1bba767c13 --host legacy-web --yes`。回到「连接功能准备中」，和 live 的 API 7 不一致，托管页面不可用。

### 2.6 生成邀请码、加入中转（执行者）

一个 Bash 调用里做完，邀请码只在管道里，不打印、不落盘：

```sh
cd /Users/alice/Code/vibench
ssh vibench-hosted 'date "+%F %T"'          # 记下来，是下面复查用的 <加入时间>
INV=$(ssh vibench-hosted 'runuser -u vibench-relay -- /opt/vibench-relay/current/bin/relay-admin invite create --note "Atlas live"')
printf '%s' "$INV" | jq '{id, expiresAt}'
printf '%s' "$INV" | jq -r .invite | pnpm live relay join --invite-stdin
unset INV
```

**预期**：先打印邀请 id（`inv_…`）和 7 天后的到期时间；join 打印 `membership: "joined"`、`hostId: "rh_…"`、`enabled: true`、`relayUrl: "wss://relay.vibench.dev/ws"`，`connection` 是 `connecting` 或 `connected`。join 不重启 Server 或 Dispatcher。

隔几秒再核对：

```sh
cd /Users/alice/Code/vibench
pnpm live relay status
pnpm -s live status
ssh vibench-hosted 'A=/opt/vibench-relay/current/bin/relay-admin; for c in "host list" "invite list" stats; do runuser -u vibench-relay -- $A $c; done; systemctl show vibench-relay -p NRestarts -p ActiveEnterTimestamp; sleep 60; journalctl --namespace=vibench-relay -u vibench-relay --since "-3min" --no-pager -o cat'
grep -i relay /Users/alice/Code/vibench-live/tmp/process-compose/live-server.log | tail -5
```

**预期**：

- `relay status` 是 `connected`，`hostId` 与 join 打印的相同，`devices` 0；`live status` 的 `relay` 一节相同、`stale: false`。
- 中转 `host list` 只有一台：`note` 是 `Atlas live`，`inviteId` 是上面打印的 id，`revokedAt` 为空，`connected: true`；`invite list` 是空的（用掉了）；`stats.hosts` 是 1。
- `NRestarts=0`，启动时间仍是 T24 发布时的 `11:46:23`；journal 没有 `relay_start_failed`、`relay_persistence_failed`，也没有别的操作失败的行。这是 T24 要的「第一台主机加入后再看一次」：主机认证、计量写库第一次在新沙箱（`IPAddressDeny=any`、系统调用白名单）下走到。配对、隧道和设备的计量要到第 3 节才走到，U13 再看一次。
- Server 日志里没有中转的错误。

复查命令同 T24 审批包第 9 节，范围换成加入以来（执行者把 `<加入时间>` 换成 join 前记下的 `date "+%F %T"`，中转主机 上是北京时间）：

```sh
ssh vibench-hosted 'systemctl show vibench-relay -p NRestarts -p ActiveEnterTimestamp; journalctl --namespace=vibench-relay -u vibench-relay --since "<加入时间>" --no-pager -o cat | sort | uniq -c'
```

**沙箱异常**：被白名单拒绝的系统调用返回 EPERM，不会让中转崩溃，表现是某个操作失败（journal 里有失败的行）、`NRestarts` 涨了、主机连不稳，或第 3 节里设备连不上。出现这些时：

1. 停下，不进入 2.7 之后的步骤。主机连不稳时先 `pnpm live relay off`，免得它反复重连。
2. 把 journal 和 `stats` 交回来，由协调者判断是不是沙箱。
3. 是沙箱的话，按 T24 审批包第 8 节「第 4 节」那一行退回旧的 unit。这一步改 中转主机，**请在批准本计划时一并批准**（第 5 节 Q10），只在协调者判断是沙箱时执行：

```sh
cd '/Users/alice/Code/deploy'
git status --short                      # 干净；有别人的改动就停下
git apply -R --include=ansible/roles/vibench-relay/templates/vibench-relay.service.j2 /Users/alice/Code/vibench/deploy/hosted/proposal/harden-deploy-repo.patch
cd ansible
ansible-playbook -i inventory.yml playbook.yml --limit vibench-hosted --tags vibench-relay --check --diff   # 只有 unit 少了沙箱那几行
ansible-playbook -i inventory.yml playbook.yml --limit vibench-hosted --tags vibench-relay
ssh vibench-hosted 'systemctl restart vibench-relay; sleep 3; systemctl is-active vibench-relay; systemctl show vibench-relay -p NRestarts -p IPAddressDeny; runuser -u vibench-relay -- /opt/vibench-relay/current/bin/relay-admin health'
```

重启中转会断开主机和设备，两边自动重连（`relay off` 过的要 `pnpm live relay on`）。之后在 deploy 仓库按它的习惯本地提交（不 push），说明里写明退回的原因；`kb/docs/deployment.md` 的沙箱描述跟着改。vhost 的 `handle_errors` 保留。

**join 失败时**（命令行只说明原因，主机上什么都不改，除了最后一种）：

| 错误 | 处理 |
|---|---|
| `invite_invalid`、`invite_expired`、`invite_used`、`invite_revoked` | 不该出现（刚生成的）。停下报告，不再生成第二个 |
| 连不上中转、TLS 错误 | 邀请码没用掉。`invite list` 里还在就作废它（`relay-admin invite revoke <id>`），停下报告 |
| `join_unknown` | 中转可能已经用掉邀请码而回包丢了。按 `deployment.md`「主机加入中转」：`host list` 里找 `inviteId` 等于这个 id 的主机，有就 `relay-admin host revoke <那个 hostId>`；再生成第二个邀请码重做本节一次（这是批准里的「最多再一次」）。第二次还失败就停下 |

**回滚**：见 2.9 的「中转」两行。

### 2.7 身份文件备份（执行者，加你选的那一种）

join 之后三个身份文件才齐。执行者做 A（本机一份），不打印内容：

```sh
cd /Users/alice/Code/vibench; R=$(git rev-parse master)
LIVE=$(pnpm -s live dir)
B="$LIVE/backups/identity-$(date -u +%Y%m%dT%H%M%SZ)-$(git rev-parse --short=12 "$R")"
(umask 077 && mkdir "$B")
cp -p "$LIVE/relay/registration.json" "$LIVE/relay/noise-key.json" "$LIVE/relay/noise-identity-established" "$B/"
stat -f '%Sp %z %N' "$B" "$B"/*
for f in registration.json noise-key.json noise-identity-established; do cmp -s "$LIVE/relay/$f" "$B/$f" && echo "$f same"; done
echo "$B"
```

预期：目录 `drwx------`，三个文件 `-rw-------`，三行 `same`。`owner.sqlite`、`control.sock` 是运行态，不备份。

第 5 节 Q3 选了 B 时，由你在自己的终端里做加密的离机备份（会两次提示输入口令；口令存进密码管理器，不和 dmg 放在一起）：

```sh
cd /Users/alice/Code/vibench
LIVE=$(pnpm -s live dir); B=<上面打印的目录>; DB=$(ls -d "$LIVE"/backups/*-04d0700468fd | tail -1)
S=$(mktemp -d); cp -Rp "$B" "$DB" "$S/"
hdiutil create -encryption AES-256 -fs APFS -volname vibench-live-backup -srcfolder "$S" "<你选的位置>/vibench-live-backup-$(date +%Y%m%d).dmg"
rm -rf "$S"
```

`<你选的位置>` 可以是 iCloud Drive 里的一个文件夹或移动硬盘。DB 那份是 2.4 部署前的库快照，带上它是因为库也只在这台 Mac 上；不想带就去掉 `"$DB"`。

**恢复**（只在身份文件丢了或坏了时）：`pnpm live down --yes`；`hdiutil attach <dmg>`（或直接用本机那份目录）；把三个文件 `cp -p` 回 `$LIVE/relay/`，`chmod 700 "$LIVE/relay"; chmod 600 "$LIVE/relay"/*`；`pnpm live up`。只恢复库不等于恢复身份，见 `deployment.md`「主机的身份文件」。

### 2.8 无人值守的前提（你，第 5 节 Q6 同意时）

决定 11 不让 agent 碰 launchd 和 `pmset`，这两条由你在自己的终端里运行（第二条要管理员密码）：

```sh
cd /Users/alice/Code/vibench
pnpm live autostart on
sudo pmset -a autorestart 1
pnpm -s live status        # unattended.problems 里只剩「任务未加载」一类（重新登录前是预期的）
```

`autostart on` 只写 `~/Library/LaunchAgents/dev.vibench.live.plist`，不重启当前的 live。要在 2.4 之后运行：plist 指向的启动脚本在 live worktree 里，旧版本没有它。

### 2.9 整期的回滚

没有必须的先后。只退坏了的那一部分；拿不准时先做第一行。

| 要退的 | 命令 | 结果 |
|---|---|---|
| **止损：停掉托管访问**（最快，可逆） | `pnpm live relay off`；恢复用 `pnpm live relay on` | 所有托管设备显示「Atlas 现在不在线」；本机入口照常；开关跨重启和部署保留 |
| 中转：放弃资格（凭据可能泄露，或要彻底撤回） | `pnpm live relay leave --yes`，再 `ssh vibench-hosted 'runuser -u vibench-relay -- /opt/vibench-relay/current/bin/relay-admin host revoke <hostId>'` | 结束全部通行密钥登录；以后再加入得到新 hostId，所有设备要重新配对。Noise 密钥不动 |
| 托管 Web | `pnpm hosted rollback ed2582d0168ead17aa424588351c1c1bba767c13 --host legacy-web --yes` | 回到「连接功能准备中」。设备上的配对资料不删，重新发布 API 7 的页面后接着用 |
| live：功能上的问题 | 修好后部署新提交，不回滚 | 不丢数据 |
| live：起不来，或数据有风险 | 下面这段 | 部署之后写入的数据全部丢失；通行密钥和推送订阅表随旧库一起没有，托管设备以后要重新配对；`.live/relay/` 不动，主机身份和中转资格都还在 |

```sh
cd /Users/alice/Code/vibench
pnpm live relay off                      # 已经加入过中转时；live 停着也能执行
pnpm live down --yes
LIVE=$(pnpm -s live dir)
B=$(ls -d "$LIVE"/backups/*-04d0700468fd | tail -1); jq . "$B/backup.json"     # sha = 04d0700…，deploying = R
KEEP="$LIVE/data/replaced-$(date +%Y%m%d%H%M%S)"
mkdir "$KEEP" && mv "$LIVE"/data/vibench.sqlite* "$KEEP"/
cp "$B/vibench.sqlite" "$LIVE/data/vibench.sqlite"
pnpm live deploy --yes 04d0700468fd2144433df73a6889f8a4f06c7c55
```

这条回滚没有演练过：是用 master 的 `deploy/live.ts` 部署 157 个提交以前的代码（`deploy` 支持指定提交，测试只覆盖同一代）。旧代码的 Caddy 仍是 `on_failure`。回滚之后 live.env 里多出的 `VIBENCH_WEB_ORIGIN` 旧代码不读，可以留着。

中转不在本计划里回滚。T24 的回滚目标 `c21fde2` 和 master 的主机兼容（1.4）。

## 3. 无人值守实机验收（新 agent）

### 3.1 能验什么

一个 agent 在这台 Mac 上用 Playwright 的完整 Chromium（`apps/e2e` 的 1.63，本机已装 `chromium-1243`），经真实的 `app.vibench.dev` → 中转 → live 验收。通行密钥用 CDP 的虚拟验证器（`apps/e2e/src/hosted/harness.ts:301` 的参数，`isUserVerified: true`），网络是家里的宽带，不是 4G。

| 验收 | agent 能验的 | 留给 iPhone 的 |
|---|---|---|
| 1 | 未配对时「连接你的 Mac」 | Safari 的「添加到主屏幕」提示、主屏幕 App |
| 2 | 粘贴配对链接 → 显示主机名 → 虚拟验证器注册 → 首页看到项目；页脚构建号等于 R、API 7、隧道 1 | 通用剪贴板粘贴、Face ID |
| 3 | 关掉再开自动连上；在 Issue 页上删掉 IndexedDB 里的登录再刷新 → 登录页 → 登录后回到这个 Issue（模拟过期；真正的服务端到期由 e2e 的 login-ttl-hook 守着） | 退出后点通知回到 Issue |
| 4、5 | — | 全部 |
| 6 | 两台临时设备 A、B：A 删 B 的通行密钥（经 Face ID 补验的确认层）→ B 开着的页面立刻断开、下一次操作回登录页、登录不上 | 删钥匙后不再收到通知 |
| 7 | B「断开这台主机」→「连接你的 Mac」，IndexedDB 清空 | 断开后不再收通知 |
| 8 | 可选：`pnpm live stop server` 约 70 秒 → 「Atlas 现在不在线」→ `start server` → 1 分钟内自动连上、数据刷新 | 拔网线（真正的断网） |
| 9 | — | 全部 |
| 10 | `pnpm live relay off` → 不在线、本机入口照常 → `on` → 1 分钟内恢复 | 快速复核一次 |
| 21 | 托管页面没有密码登录；本机入口 `https://localhost:10443` 的登录页只有用户名和密码（只看登录页，不登录） | 本机入口登录后「连接新设备」不弹确认层（要你的密码） |
| 22 | **这次验不了**：live 旧版本没有版本机制（决定 15）。等下一次改 `API_VERSION` 的 live 部署时验，记进 next-up | — |
| PRD 功能 10（产物） | Q5 同意时：图片预览、PDF 只给下载且哈希一致、SVG 缩略图、HTML 在沙箱里不执行脚本、近 50 MiB 的文件经 `/__download` 下载三轮哈希一致 | iPhone Safari 上的同一组 |

另外顺带记录：

- 冷启动和热启动：Playwright 的 navigation timing（新 context 一次、同一 context 再开一次，各 3 次）；`relay-admin stats` 的 `attach` 耗时。家里宽带的数值，只作基线，不代表 4G（总 plan 风险 5）。
- 验收前后中转的 `stats` 和 journal 汇总，live 的 Server 日志里有没有错误。

### 3.2 怎样不弄乱你的数据

- **默认不写业务数据**：只读浏览项目和 Issue，不点任何会改状态的按钮（启动、发消息、回答、拖动、改设置）。截图里会有项目名和 Issue 标题，存 `tmp/2026-11-0X-p6-acceptance/`，不提交。
- **写的只有认证相关的行，结束时清掉**：两把临时通行密钥（名字 `p6-agent-A`、`p6-agent-B`）和它们的登录、用过的配对链接。B 的在第 6 项删掉，A 的最后自己删掉并断开；删通行密钥会连带删掉它的登录。结束后 `pnpm live relay status` 和 `host list` 的设备数回到 0。脚本中途崩了、A 的钥匙没删掉时，在总结里列出名字，由你在本机入口账号页删除（密码登录删钥匙不要求补验）。
- **配对链接**：`pnpm live relay pair-link` 只打到终端；生成新链接会作废旧的未用链接，所以这一轮放在你开始配对 iPhone 之前做。链接几秒内用掉，不写进文件。
- **对 live 的打扰**：`relay off/on` 期间托管页面不可用约 1 分钟，本机入口和会话不受影响。`stop server` 期间本机入口也不可用约 70 秒；Dispatcher 和 claude 不停，Server 回来后 Dispatcher 重发没确认的事件（`server-api.md`「Server 自己重启时」），停的那一刻正在发出的消息会记成「送达未知」。所以这一项也先查 Dispatcher 有没有子进程，有就跳过。
- **中转限额**：同一主机同一地址的设备连接突发 5 条、每分钟 10 条，匿名同时 2 条。两个 context 依次操作，每次断开重连之间隔一分钟以上；出现「中转服务暂时繁忙」先等，不当成缺陷。
- Q5 同意时多出来的数据：一个项目（不能删除，只能留着）和它的 Issue（结束后移到 done，看板上不显示）。

### 3.3 你要先做的

- 批准本节（第 5 节 Q4、Q5）。不用你给浏览器配对：agent 自己用 `pnpm live relay pair-link` 生成第一条链接，B 的链接在 A 的账号页「连接新设备」里生成（顺带验收 B-O1 在桌面上的补验）。
- 这一轮做完、签收之后再开始 iPhone 验收。

### 3.4 步骤

| # | 做什么 | 怎么算通过 | 编号 |
|---|---|---|---|
| U0 | `pnpm live relay status`、`host list`、`stats` 记一份；`app.vibench.dev/build.json` 是 R | 主机 connected，设备 0 | — |
| U1 | 新 context 打开 `https://app.vibench.dev` | 「连接你的 Mac」，「通过链接配对」可点 | 1 |
| U2 | `pnpm live relay pair-link` 取链接 → 粘贴 →「连接」→ 名字填 `p6-agent-A` →「添加通行密钥并连接」 | 页面显示「连接 Atlas」；进首页、能看到项目；页脚构建号是 R、API 7、隧道 1；`relay status` 设备 1 | 2 |
| U3 | 关掉页面，同一 context 新开 | 不经登录直接进首页 | 3 |
| U4 | 打开一个 Issue 页，删掉 IndexedDB `vibench-hosted` 里配对记录的登录值，刷新 → 登录页 →「用通行密钥登录」 | 登录后回到同一个 Issue 地址 | 3 |
| U5 | 看 U4 里的托管登录页；再开一个新 context 打开 `https://localhost:10443/login`（忽略本机 CA 的证书提示） | 托管登录页只有通行密钥登录；本机入口只有用户名和密码 | 21 |
| U6 | `pnpm live relay off`，等页面变化；本机 `curl -sk -o /dev/null -w '%{http_code}' https://127.0.0.1:10443/api/auth/me`；`pnpm live relay on` | 页面显示「Atlas 现在不在线」；本机 401；`on` 后 1 分钟内回到正常、数据刷新 | 10 |
| U7 | （Q4 同意且 Dispatcher 没有子进程时）`pnpm live stop server`，70 秒后 `pnpm live start server` | 页面「不在线」；`start` 后 1 分钟内自动连上；`live status` 里 dispatcher 仍 Running，RESTARTS 没涨 | 8 |
| U8 | A 闲置 6 分钟后，账号页「连接新设备」 | 出现「用通行密钥确认」→ 虚拟验证器 → 链接和二维码出现 | B-O1 |
| U9 | 新 context B 用这条链接配对，名字 `p6-agent-B`；B 停在首页 | B 进首页 | 2 |
| U10 | A 的账号页删除 `p6-agent-B`（确认层 → 补验） | 删除确认写着「所有使用这把通行密钥的设备都会失去访问权，并且不再收到通知」；B 的页面立刻断开，下一次操作回登录页，登录提示没有能用的通行密钥 | 6 |
| U11 | B「断开这台主机」 | 回到「连接你的 Mac」，B 的 IndexedDB 没有配对 | 7 |
| U12 | （Q5 同意时）在 A 上新建项目「第 6 期验收」，目录 `~/Code/vibench-p6-scratch`（agent 先 `git init` 一个空仓库），新建一条 Issue，用最便宜的模型，让 Agent 生成 PNG、PDF、SVG、带脚本的 HTML 和一个略小于 50 MiB 的随机文件（单个产物上限 50 MiB，决定 27；产物只收 `.png .jpg .jpeg .gif .webp .txt .log .md .json .pdf .html .svg .csv`，T27 用 `big.pdf` 装随机字节）并作为产物交上；等它结束后在 A 上逐个打开 | 图片预览；PDF 只有「下载」且哈希一致；SVG 有缩略图；HTML 在沙箱里、脚本不执行、没有「新标签打开」；大文件下载三轮，大小和 SHA-256 都一致；Issue 移到 done | PRD 10 |
| U13 | 冷/热启动计时；中转 `stats`、journal 汇总（2.6 的复查命令，范围从加入时间起）和 `NRestarts`；live 的 Server 日志里的错误 | 计时只记录数值；`NRestarts` 仍是 0，journal 里除了 `listening`、`failures` 汇总和连接相关的行，没有操作失败。这是配对、隧道、设备计量第一次在新沙箱下走到；异常按 2.6「沙箱异常」 | 风险 5；T24 复查 |
| U14 | A 删除自己的 `p6-agent-A`，再「断开这台主机」；关浏览器，`mac-dev-cleanup --only browser --min-age 2` | `relay status` 设备 0，`host list` 设备 0；live 账号页（经 A 删之前截一张）没有剩下 `p6-agent-*` | 清理 |

脚本放 `tmp/hosted-pwa-relay/work/hpr-p6-accept/`，参照 `apps/e2e` 里托管场景的写法和 `私有归档·2026-11-02-hosted-relay-pair-int.md` 的按钮名。总结写清每项通过与否、截图路径和测得的数值。

### 3.5 agent 验不了的

Face ID 与系统面板、主屏幕 App、iPhone 上的 Safari/WebKit、真实推送（Playwright 的 Chromium 没有 FCM 凭据，订阅不到真实推送服务）、4G 与运营商网络、拔电源、真正的断网、通用剪贴板、iCloud 钥匙串同步。全部在第 4 节。

## 4. iPhone 验收清单（你）

合并了这几份：`私有归档·2026-11-03-hosted-relay-push-int.md`「第 6 期真机清单」1–20，`私有归档·2026-11-03-hosted-relay-login-web.md`「第 6 期真机清单补充」21–29，`私有归档·2026-11-02-hosted-relay-pair-web.md` 两份 iPhone 清单，`私有归档·2026-11-02-hosted-relay-sec-fix-web.md`「交给协调者」第 4 条，T3-I 第 9 条，探测页（`私有归档·2026-10-29-hosted-relay-hosted-web.md`「iPhone 上验证探测页」），WebKit 连续下载（tunnel-spec 资源验收、决定 36），以及上一轮整体验收第 5 条（KI-61）。重复的合成一项。方括号里是对应的编号：数字是总 plan 验收标准；`push-int n`、`login-web n` 是上面两份清单的编号。

**记录**：开始前记 iPhone 型号、iOS 版本；每项记时间、通过或不通过，不通过的截图。构建号和 API（应为 API 7、隧道 1）只在未配对的「连接」页、链接用不了的页和 `/probe` 上显示，配对后的首页和账号页没有（T27 发现 1）：在 P5 配对那一步和 `/probe` 上各记一次。全部做完把结果贴回来，协调者整理进记录。

**本机入口**：下文的「本机入口」在 live 部署到 `d942f1d` 或之后是 `https://vibench-live.localhost`（Portless 不在时用 Chrome 打开 `http://127.0.0.1:4638`），之前是 `https://localhost:10443`（[live 浏览器入口 plan](2026-11-04-live-web-entry.md)）。

**前提**：第 3 节已签收；避开 01:30–05:30（Mac 定时睡眠）；**iPhone 关掉 Wi-Fi 用 4G**，标着「Wi-Fi 可以」的除外；Q5 同意时验收项目里已经有产物 Issue；做 P13 之前已完成 2.8。

**补验窗口**：生成配对链接、删通行密钥、生成安装命令、授权访问、开启通知这五个操作，登录、配对或补验之后 5 分钟内不再要 Face ID。要验补验的项（标着「闲置 6 分钟」）先让 App 闲置或锁屏 6 分钟。

**A. 探测页（先做，确认平台前提）**

- **P0** Safari 打开 `https://app.vibench.dev/probe`，写「浏览器标签页」→ 添加到主屏幕（名字应为「Vibench 探测」）→ 从图标打开，写「主屏幕 App」→「新建测试通行密钥」过 Face ID →「用它登录」→「请求权限并订阅」，推送服务应是 `web.push.apple.com` →「复制结果」贴回来。收尾：「密码」App 里删掉「Vibench 探测（可删除）」，删掉主屏幕的「Vibench 探测」。通过：通行密钥能建能用，推送能订阅。卡住或推送一节一直灰着也记下来。〔决定 14、总 plan 风险 2〕

**B. 安装与配对（4G）**

- **P1** Safari 打开 `app.vibench.dev`：「连接你的 Mac」，按钮上方有「先添加到主屏幕」；图标、名字、启动画面、刘海和底部横条的安全区正常。〔1；push-int 1〕
- **P2** 在 Mac 本机入口账号页「连接新设备」（密码登录，不弹确认层），复制链接；在 iPhone Safari 里直接打开它：页面说「先添加到主屏幕，在 App 里配对」，「拷贝配对链接」能拷贝。这时链接还没用掉。〔push-int 2；login-web 29〕
- **P3** 添加到主屏幕，从图标打开：「连接你的 Mac」，没有添加提示；回 Safari 看仍是未配对（存储分开）。〔1；push-int 3〕
- **P4** App 里「通过链接配对」长按粘贴（通用剪贴板；离 P2 生成超过 15 分钟就在 Mac 上重新生成）→「连接」：3 秒内显示「连接 Atlas」，名字默认 iPhone。慢网下反复「连接中断」的话记下网络。〔2；push-int 4〕
- **P5** 「添加通行密钥并连接」→ Face ID 面板里先取消一次：留在页面、能再点；再点 → Face ID 只出现一次 → 进首页看到 Mac 上的项目。构建号、API 7 在点「连接」之前的配对页上看。〔2；push-int 5〕

**C. 日常使用（4G）**

- **P6** 从多任务里划掉 App 再打开：直接进首页，不用登录。冷启动（划掉后打开）和热启动（切走再回来）各计时 3 次。〔3；风险 5〕
- **P7** 「退出登录」：仍是已配对，Face ID 登录回来。〔push-int 8；pair-web 12〕
- **P8** 在验收项目（或你自己的项目）里新建一条 Issue 并启动，发一条要求长回复的消息：键盘弹出时输入框位置正确、安全区正常；回复过程中上滑阅读，不被拉回末尾；回复中途切到后台 30 秒再回来，实时内容接着更新。〔5；KI-61〕
- **P9** 快速切后台再回来 8 次（一分钟内），再开关飞行模式 3 次：有没有出现「中转服务暂时繁忙」，出现了就记时间。之后正常使用一天，留意同一句。〔T3-I 第 9 条〕
- **P10** Mac 在终端 `pnpm live relay off`：App 显示「Atlas 现在不在线」，本机入口照常；`pnpm live relay on` 后 1 分钟内自动恢复。〔10〕
- **P11** 拔掉 Mac 的网线（或关掉它的网络）2 分钟以上：App 显示不在线，超过 2 分钟后多一个「断开这台主机」（不要点）；接回后 1 分钟内自动连上、数据刷新、提示消失。〔8；pair-web 补 2〕
- **P12** Mac 不在线时（同 P11 的办法）「退出登录」：黄框「已在这台设备上退出」下面只有一句「Atlas 回来后才能登录…」，没有红框和 `network_error`；Mac 回来后不碰页面，「用通行密钥登录」自己出现。〔login-web 28；push-int 8；sec-fix-web 4〕
- **P13** （Q6 同意并做完 2.8）拔掉 Mac 的电源，10 秒后插回，不碰键盘鼠标：5 分钟内 App 自己连上，记下用了多久；之后 Mac 上 `pnpm -s live status` 的 `unattended.lastBoot` 是 ok。〔9〕

**D. Face ID 补验（闲置 6 分钟后各做一次）**

- **P14** 账号页「连接新设备」→ 底部弹层「用通行密钥确认」→「用通行密钥验证」→ **Face ID 面板正常弹出** → 弹层收起，链接和二维码出现。不弹或报错就记下弹层里的原文。〔login-web 21〕
- **P15** 同上，在 Face ID 面板里取消：弹层留着、没有红框，再点能弹出。〔login-web 22〕
- **P16** 同上，点确认层的「取消」：弹层收起，下面一行灰字「没有生成配对链接：通行密钥验证没有完成…」。〔login-web 23〕
- **P17** （可选）设备页「添加设备」→「生成安装命令」、子设备的「授权访问」各走一次补验。〔login-web 27〕

**E. 通知（4G）**

- **P18** 闲置 6 分钟后，账号页「在这台设备上接收通知」→ 系统只问一次通知权限 → 允许 →「用通行密钥确认」→ Face ID →「本机已开启」，收到「通知已开启」；Mac 账号页列表里多一台，写着「托管网页」。取消验证时显示「没有开启：…」，再点能走通。Safari 报错的话记原文。〔login-web 25；push-int 11〕
- **P19** 通知开着，App 闲置 6 分钟后打开账号页：不出现任何 Face ID 面板或确认层。〔login-web 26〕
- **P20** Mac 上让一条 Issue 进入等待（例如让 Agent 问你一个问题）：一分钟内收到通知，标题是 Issue 标题、两行正文。App 在后台、锁屏各试一次，记下时延。〔4；push-int 12〕
- **P21** 划掉 App 后点通知：经连接、登录（如需要）进到那个 Issue；App 开着时点通知：直接跳过去。〔4；push-int 13〕
- **P22** 「退出登录」后点一条新通知：先到登录页，Face ID 后回到那个 Issue。〔3；push-int 14〕
- **P23** 「在本机关闭」后让 Issue 再等待一次：不来通知；再开启（会再要一次补验）后恢复。〔push-int 15〕

**F. 产物与下载（Q5 同意时；Wi-Fi 可以）**

- **P24** 产物 Issue 里：SVG 有缩略图（Safari 把 SVG 画到 canvas 若被当成污染就只剩图标，推测，要看）；图片能预览；HTML 在页面里显示、没有「新标签打开」。〔PRD 10；push-int 19；sec-fix-web 4〕
- **P25** PDF 只有「下载」：下载后能在「文件」或下载列表里用快速查看打开。〔PRD 10；push-int 20；sec-fix-web 4〕
- **P26** 那个近 50 MiB 的文件（「第 6 期验收」项目里的 `big.pdf`，内容是随机字节，PDF 只给下载）在同一页面连续下载三次：每次都完成、「文件」里大小相同，App 没有重新加载或闪退。〔WebKit 连续下载，决定 36〕

**G. 换设备、重装（可选）**

- **P27** 有 iPad 时：iPhone 建的通行密钥出现在 iPad 的 `app.vibench.dev` 选择器里；iPad 用新链接配对后能登录；再在 iPhone 账号页删掉 iPad 那把：确认层叠在删除确认上面，两层都在屏幕内，Face ID 后两层都收起、那一行消失。〔push-int 7；pair-web 9；login-web 24〕
- **P28** 删掉主屏幕 App 重新添加，用新链接配对：提示已有通行密钥，「已有通行密钥，直接登录」能用；用过的旧链接也能直接登录。〔push-int 6；pair-web 8〕

**H. 撤权与断开（会让这台 iPhone 失去访问，放最后）**

- **P29** 菜单「断开这台主机」：回到「连接你的 Mac」；Mac 再让 Issue 等待，不来通知，或只来一句「这条通知来自之前的主机。」，点开是「连接你的 Mac」和同一句说明。Mac 关着时（P11 的办法）再断开一次：照样断开，确认弹层写着 Mac 上那边的登录仍有效。〔7；push-int 16〕
- **P30** 用新链接重新配对并开启通知：能开启（旧订阅被换掉）；断开前排着的通知只说来自之前的主机。自动重订那一步若报错（两次订阅在同一次点按里，iOS 是否允许第二次没实测），记原文。〔push-int 17、11〕
- **P31** 在 Mac 本机入口账号页删掉 iPhone 那把通行密钥：确认框写着设备会失去访问权、不再收到通知，是最后一把时多一句「删除后只能在 Mac 上重新生成配对链接」；iPhone 上开着的页面立刻断开，下一次操作回登录页，登录不上；Mac 再让 Issue 等待，iPhone 不再收到通知。〔6；push-int 9〕
- **P32** 恢复日常使用：「断开这台主机」，用新链接重新配对，重新开启通知。

**这次不做的**（写在这里，免得以为漏了）：

- push-int 10「身份验证失败页」：要让主机的 Noise 身份变掉才看得到，代价是所有设备重配；e2e 已覆盖，真遇到时再看。
- push-int 18「网页更新后点旧通知」：等下一次托管 Web 发布。
- pair-web 补 1「两台 Mac 共用 RP 的选择器」：只有一台主机。
- pair-web 补 3「不支持通行密钥的浏览器」：少见，Storybook 已覆盖。
- 验收 22：等下一次改 `API_VERSION` 的 live 部署。

**做完之后**（agent 只读）：读中转 `stats`（`failures.rate_limited`、`disconnects`、`replacements`、`attach`）和 journal 的汇总，和 P9 的时间对一下，给 T3-I 第 9 条和总 plan 风险 3（4G 长连接）一个实测结论。

## 5. 要你定的事

只回「照建议」也可以，第 2–3 节按建议执行。

| # | 要定的 | 建议 |
|---|---|---|
| Q1 | **部署时机**。部署会结束 live 上正在跑的会话 | 不另约时间：执行者部署前看 live Dispatcher 有没有 Agent 子进程（2.4），没有就部署，有就先问你。避开 01:30–05:40 |
| Q2 | **live.env 的可选项**：`VIBENCH_PUSH_PROXY`、`VIBENCH_PUSH_SUBJECT`、`VIBENCH_HOST_NAME` | 只加 `VIBENCH_PUSH_PROXY=http://127.0.0.1:7897`：Mac 上 Chrome 的通知走 FCM，大陆直连多半不通；iPhone 走 Apple，直连可能也通（推测），但走代理更稳。代价是推送依赖 Clash 在跑，Claude 本来就依赖它。另外两项不设：主题回落到 `https://app.vibench.dev`，主机名就是 Atlas |
| Q3 | **身份文件备份**：A 只在本机 `.live/backups/` 留一份；B 再由你做一份加密 dmg 放到 Mac 之外（可以连同部署前的库）；C 不备份 | **A**。丢了身份的代价是：你在 VPS 上发一个新邀请码，iPhone 等设备重新配对，几分钟的事；A 已经挡住「误删 `.live/relay/`」这类常见情况。真正值得离机备份的是 live 的库（现在只在这块盘上），那是另一件事：想做就选 B，带上库 |
| Q4 | **无人值守验收的授权**：agent 自己生成配对链接；注册并删除两把临时通行密钥；`relay off/on` 一次；`stop/start server` 一次（本机入口约 70 秒不可用） | 全部同意。`stop server` 只在 Dispatcher 没有子进程时做，否则跳过 |
| Q5 | **在 live 里建一个验收项目**（「第 6 期验收」，指向新的空仓库 `~/Code/vibench-p6-scratch`），agent 在里面跑一条产物 Issue（最便宜的模型），给 U12 和 iPhone 的 P8、P20、P24–P26 用 | 建。项目没法删，会一直留在列表里；不建的话这些项要用你自己的项目和真实产物来做 |
| Q6 | **验收 9（拔电源）的前提**：你运行 `pnpm live autostart on` 和 `sudo pmset -a autorestart 1`（2.8） | 做。这是第 6 期「无人值守」的核心一条；不做就把 9 推迟 |
| Q7 | **每天 01:30–05:30 的定时睡眠** | 先保留，知道这段时间托管页面不可用、推送不发就行；用一周后再看要不要改（`systools` 管这个计划）。如果你希望夜里也能用，去掉它 |
| Q8 | **本机入口现在打不开**（live 的 Caddy 05:30 起停着） | 随部署恢复。今天不部署的话，你可以先运行 `pnpm live start caddy` |
| Q9 | **验收 22 推迟** | 同意，记进 `kb/next-up.md`：下一次改 `API_VERSION` 的 live 部署时，部署前开一个本机入口标签页，部署后看它是否提示刷新 |
| Q10 | **中转沙箱挡住主机路径时，预先授权退回旧 unit**（2.6「沙箱异常」第 3 步：改 deploy 仓库的工作区、Ansible 只 `--limit vibench-hosted --tags vibench-relay`、重启中转一次） | 授权。只在协调者从 journal 判断是沙箱时执行；这时托管访问本来就坏着，少一轮来回。不授权的话，出事时停下等你 |

## 6. 风险与没验证的

1. **一次上 157 个提交**：dev 上都用过，live 的真实库没有做迁移演练。迁移有三层保护，失败时 Server 不启动、库原样（1.2），按 2.9 回滚。不在库拷贝上演练：要把你的库拷到别处，收益小（判断）。
2. **回滚到 `04d0700` 没演练过**（2.9）。真要回滚时如果 `deploy` 在构建旧代码时失败，live worktree 已在旧提交上，可以在 `/Users/alice/Code/vibench-live` 里运行 `pnpm live up` 启动那一份（推测可行）。
3. **停机时长**：上次 5 秒；这次依赖和编译都多了，推测 1–3 分钟。磁盘只剩 23 GiB。
4. **第一台主机走到中转沙箱的新路径**：主机认证在 2.6，配对、隧道、设备计量在第 3 节，两处都看 `NRestarts` 和 journal；异常时按 2.6「沙箱异常」（Q10）。T24 自己还有一次 11-04 11:47 以后的复查。
5. **推送线路**：Apple 推送从大陆直连通不通、FCM 走代理是否稳定，都只能在 P18–P23 里看（Q2）。
6. **夜里睡眠**：01:30–05:30 托管不可用（1.5）。05:30 唤醒时 live Caddy 收到 SIGTERM 的来源没查；部署后 `restart: always` 会把它拉起来，`stop/start` 手动停的不受影响。
7. **`pnpm live stop server` 会不会连带停 Dispatcher**：推测不会（`depends_on` 只管启动顺序），U7 前后核对 Dispatcher 状态。
8. **中转限额对 4G 的影响**（T3-I 第 9 条）是推测，靠 P9 和事后的 `stats`。
9. **iOS Safari 的 WebAuthn 手势要求**（T22、T23 的推测）：Web 已按需要手势设计，P14–P18 核对。真机结果出来后由协调者改写 `pairing-login-spec`「风险与待定」那一条。
10. **身份文件只在本机**（Q3 选 A 时）：整块盘坏了，身份和库一起没有。
11. **`hdiutil` 的两个源目录**：2.7 的 B 先拷到一个临时目录再打包，没有依赖 `-srcfolder` 能否重复。

## 7. 上线之后

- **部署记录**：`私有归档·2026-11-0X-hosted-relay-rollout.md`，写 R、各步的输出摘要、hostId 不必写进文档（`relay status` 随时能查）。
- **`kb/docs/deployment.md`**（由协调者指定写者；T24 已改过中转那部分）：「托管 Web 与中转的独立发布」的版本表换成托管 Web R（API 7）；「还没有使用者」改成 live 已加入；`live.env` 白名单一节写上 `VIBENCH_WEB_ORIGIN` 已设；「主机的身份文件」写上本机备份的位置约定。
- **`kb/next-up.md`**：删掉第一节（托管 Web 已重发，加固 T24 已上线）；T24 要的「第一台主机加入后复查」由 2.6 和 U13 做掉，不用另记；新增「验收 22：下一次改 `API_VERSION` 的 live 部署时验」和「4G 用一周后读中转 `stats`，给 T3-I 第 9 条和风险 3 结论」。
- **总 plan**：「实施步骤与文档责任」加第 6 期一条；「风险与待验证」2、3、5 按实测改写（协调者）。
- **`kb/known-issues.md`**：验收里不通过的项按 `/kb` 的门槛登记。

## 实施步骤

由协调者在执行和验收时勾选。

- [x] 0. 用户批准本计划，回答第 5 节（或「照建议」）；T24 已上线（`9745c73`，中转 `b486339`）
- [x] 1. 2.1 执行前的只读检查
- [x] 2. 2.2 构建托管 Web（不上线），CSP 一致
- [x] 3. 2.3 live.env 加 `VIBENCH_WEB_ORIGIN`（和 Q2 的可选项）
- [x] 4. 2.4 live 部署到 R，部署后核对
- [x] 5. 2.5 托管 Web 发布到 legacy-web，站外核对
- [x] 6. 2.6 生成邀请码、加入中转，两边核对，中转沙箱复查（journal、`NRestarts`）
- [x] 7. 2.7 身份文件备份（A；Q3 选 B 时加上用户的离机备份）
- [ ] 8. 2.8 无人值守前提（用户，Q6）——用户 11-03 定暂不做（决定 51），验收 9 推迟
- [x] 9. 第 3 节无人值守实机验收（新 agent），签收：U0–U14 全部通过（`私有归档·2026-11-03-hosted-relay-p6-accept.md`）
- [ ] 10. 第 4 节 iPhone 验收（用户），结果整理
- [ ] 11. 第 7 节文档和 next-up——部署记录、next-up、总 plan「实施步骤与文档责任」的第 6 期一条已做；`deployment.md` 的版本表在 11-04 文档审查时删掉，版本改看两边的 `status`，第 7 节那条不再适用。剩总 plan「风险与待验证」2、3、5 按实测改写，以及 iPhone 验收里不通过的项按门槛登记 known-issues：等第 10 步和 next-up「iPhone 上 4G 用满一周后」

## 证据

路径相对于仓库根，都在 `tmp/hosted-pwa-relay/work/hpr-p6-plan/`：

| 文件 | 内容 |
|---|---|
| `live-status.json` | 11:40 的 `pnpm live status` |
| `live-caddy-tail.txt` | live Caddy 日志的最后 15 行（05:30 的 SIGTERM） |
| `live-worktree.txt` | live worktree 状态、`.live/relay` 不存在、磁盘 |
| `live-env-keys.txt` | live.env 的键名 |
| `live-master-log.txt`、`live-master-deploy-diffstat.txt` | live..master 的提交和部署相关文件的差异 |
| `migrations-new.txt`、`migrations-new.sql`、`migrations-diffstat.txt` | 9 个新迁移的全文 |
| `vps-readonly.txt` | 两台 VPS 的发布状态、中转 `health`/`stats`/`host list`/`invite list`、站外探活 |
| `pmset.txt` | 电源设置、定时睡眠计划、最近的睡眠与唤醒 |
