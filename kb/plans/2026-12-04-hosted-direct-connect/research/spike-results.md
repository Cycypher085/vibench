---
created: 2026-12-09
tags:
  - hosted
  - direct-connect
  - tailscale
  - spike
---

# 直连实验结果（第 3 期，总规划 11.2）

按 [direct-spike.md](../direct-spike.md) 做，2026-12-09。测试页（tinyhost 临时预览，CSP 照托管 Web 加 `wss://*.ts.net`）加 Atlas 上的回声服务，经 `tailscale serve --https=443 --set-path=/vibench-spike` 临时挂出。脚本和测试页在 `experiments/2026-12-04-direct-spike/`，原始记录（回声服务收到的报告 `echo-log.jsonl`、问题 5、6 的输出）在 `tmp/2026-12-07-runtime-layering/rl-conn-direct/`。

环境：Atlas macOS，Tailscale 1.104.1，Chrome 159，Safari 27；iPhone iOS 18.7（Safari 27.2）、iOS 版 Chrome 158。tailnet 的 HTTPS 证书是这次实验前由用户在 Tailscale 后台打开的。

## 结论一览

| # | 问题 | 结论 | 数据 |
|---|---|---|---|
| 0 | Atlas 连自己的 ts.net 名字 | **通**，前提是名字解析到 Tailscale IP | TLS 12–19 ms；第一次请求 18 s（现场签证书） |
| 1 | Mac Chrome 的本地网络权限框 | **会弹**；之前读得出 `prompt`，允许后 `granted`，刷新后记得、不再弹 | 允许前后直连用时 1102 ms（含点框）/ 16 ms |
| 2 | Mac Safari | **不弹框，直接通** | 直连 32 ms |
| 3 | iPhone | Chrome 标签页、Safari 标签页、主屏幕 App **都不弹框，直接通** | 直连 757 / 63 / 62 ms，往返中位数都是 4 ms |
| 4 | 延迟 | 直连远低于中转 | 见下文 |
| 5 | 挂 10 分钟 | **不断开** | 29 次心跳，往返中位数 0.7 ms |
| 6 | 只转发一个路径时能否绕到别处 | **绕不过去** | 13 种写法，只有前缀内的到回声服务，其余都是 tailscaled 的 404 |

## 各题细节

### 0. Atlas 本机

- 系统 DNS 被 Clash Verge 的 TUN（fake-IP 模式，`dns-hijack: any:53`）接管，`atlas.example.ts.net` 被解析成 `198.18.1.146`，TLS 立即失败（`SSL_ERROR_SYSCALL`）。配置里的 `fake-ip-filter` 写的是 `*.ts.net`，mihomo 的 `*` 只匹配一级，盖不住 `<机器>.<tailnet>.ts.net` 两级的名字，`nameserver-policy` 也没有把 ts.net 交给 `100.100.100.100`。
- 直接指定 Tailscale IP（`curl --resolve …:100.64.0.1`）就通。用户随后在 `/etc/hosts` 里写了 `100.64.0.1 atlas.example.ts.net`，之后系统解析、Chrome、Safari 都通。
- `multi-device.md` 里「本机访问自己的 tailnet 地址会超时」很可能是同一个原因（推测，没有回头复现当时的 4620 转发）。
- 打开 HTTPS 证书后，第一次 https 请求花了 18 s，是 tailscaled 现场向 Let's Encrypt 签证书；之后都在 20 ms 以内。

### 1. Mac Chrome（159）

- 第一次连 ts.net 名字时弹「访问本地网络」的权限框（用户确认，没截图）。
- `navigator.permissions.query({ name: 'local-network' })` 和 `'local-network-access'` 都能读：弹框前是 `prompt`，允许后是 `granted`；`'loopback-network'` 一直是 `prompt`（没连过 127.0.0.1）。
- 刷新后状态还是 `granted`，不再弹框，直连 16 ms。
- **没测**：拒绝之后读出来是不是 `denied`（推测是）；装成 App 后的表现（测试页的 manifest 没带图标，Chrome 不给「安装」，是测试页的问题；权限按源记，推测 App 和标签页共用）。

### 2. Mac Safari（27）

- 不弹框，直接通，直连 32 ms，往返 0 ms 量级（同机）。三个权限名都不支持（`TypeError`）。
- 「添加到程序坞」的 App 没测：用户认为不是会用到的场景。

### 3. iPhone

- iOS 版 Chrome 标签页、Safari 标签页、Safari 添加到主屏幕的 App（`standalone=true`）都直接连上，不弹框；iOS 的 WebKit 不支持读这几个权限名。
- **iCloud 专用代理（Private Relay）不测**：用户和目标用户都不用它，不在范围内。
- **没测**：Tailscale 关着时多久失败、页面看到什么。用户为了把现象分清只测了上面三项。推测：解析不到名字会很快失败，解析到了 100.x 但不在 tailnet 里会一直等到超时；第 4 期的试直连要自己设超时，不能指望浏览器。
- 测的时候 iPhone 和 Atlas 应该在同一个局域网（往返 4 ms），不在家时的延迟没测。

### 4. 延迟

| 设备 | 直连往返中位数 | 中转 |
|---|---|---|
| Atlas Chrome / Safari | 0.3 ms / 0 ms（同机） | 托管 Web 连接页显示 108 ms（用户 12-09 的截图） |
| iPhone（三种方式） | 4 ms | 测试页没测成，见下 |

测试页的「中转握手」五次都被中转拒绝（1006，约 300 ms）：中转只接受来源为 `app.vibench.dev`、带 Vibench 子协议的升级（`apps/relay/src/server.ts`），测试页两样都不满足。这约 300 ms 是到香港走一遍 TLS 和升级再被拒的时间，可以粗略对比直连连上的 16–63 ms。中转的真实往返以托管 Web 连接页为准。

### 5. 挂 10 分钟

在 Atlas 上用 Bun 的 WebSocket 经系统解析连直连地址，每 20 秒一次心跳，挂 600 秒。结果见 `q5-output.txt`：**600 秒 29 次心跳，没有断开**，往返中位数 0.7 ms，最后由脚本正常关闭（1000）。只测了 Mac 本机；iPhone 锁屏、切到后台时连接会被系统挂起，这是托管 Web 已有的「切回来重新握手」处理的范围，不是 serve 的问题

### 6. 路径

`tailscale serve --set-path=/vibench-spike` 时，从 tailnet 里用 `curl --path-as-is` 试了根路径、`/api/version`、`/vibench-spike/../`、`%2e%2e`、`%2E%2E`、`..%2f`、`%2f..%2f`、`//`、多级 `..`、`/vibench-spikex`、大写的 `/VIBENCH-SPIKE/`：只有前缀内的到回声服务，其余都是 tailscaled 自己的 404（`q6-output.txt`）。

**转发时前缀会被去掉**：`/vibench-spike/x` 到后端是 `/x`。

Orbit 不在线，问题 6 是从 Atlas 自己经 Tailscale IP 发的，走的同样是 tailscaled 的 serve 处理。

## 2026-12-11 握手头

Atlas 上用 Tailscale 1.104.1 和无头 Chrome 159.0.8154.58 补测。独立浏览器上下文在本地拦截并返回 `https://app.vibench.dev` 源下的测试页，只给该上下文授予本地网络权限。页面用浏览器自带的 `WebSocket` 连 Atlas 的 ts.net 地址。Serve 通过 HTTPS 443 的单条临时路径转发到 `127.0.0.1` 上的回声服务，服务只回显要比较的两个请求头。

| 请求头 | Chrome 发出 | 回声服务收到 |
|---|---|---|
| `Origin`（两次） | `https://app.vibench.dev` | `https://app.vibench.dev` |
| `Sec-WebSocket-Protocol`（单项） | `vibench-direct.v1` | `vibench-direct.v1` |
| `Sec-WebSocket-Protocol`（列表） | `probe-first.v1, vibench-direct.v1, probe-last.v1` | `probe-first.v1, vibench-direct.v1, probe-last.v1` |

两次升级均返回 `101`，浏览器收到后端选定的 `vibench-direct.v1`，随后收到服务端的正常关闭码 `1000`。直连入口保留来源和子协议检查。

两次握手完成后按原路径执行 `tailscale serve --bg --https=443 --set-path=<临时路径> off`，关闭回声服务和浏览器。`tailscale serve status --json` 前后逐字一致，实验中的快照也确认了原有 5 条 TCP 转发保持一致。[Tailscale Serve 命令参考](https://tailscale.com/docs/reference/tailscale-cli/serve#disable-tailscale-serve)

复现脚本和握手日志分别是 `tmp/2026-12-11-coordinator/crd-hd-probe.mjs` 和 `tmp/2026-12-11-coordinator/crd-hd-probe-run.log`，三份 Serve 快照见同目录的 `crd-hd-probe-serve-{before,during,after}.json`。

## 对第 4 期的影响

> 2026-12-11：下表记录 12-09 实验对 spec 的影响，当前范围以 [direct-connection.md](../direct-connection.md) 的用户决定为准。Tailscale 关着时多久失败、Chrome 拒绝后读到的权限状态仍待实测。

| # | 影响 | 照计划 / 要改 / 先改 PRD |
|---|---|---|
| 1 | **转发目标必须是只提供直连隧道的独立监听**，不能是 Server 的主端口：前缀被去掉之后，后端看到的路径和主端口上的接口同名，转到主端口就等于把所有接口挂到 tailnet 上。这比 spec「风险与待定」里「Server 上另加一道检查」更进一步，建议直接定成独立端口、只认隧道的 WebSocket 升级 | 要改 spec |
| 2 | **`vibench direct on` 要先把证书签下来**：tailnet 刚开 HTTPS 时第一次请求要约 18 s，会让设备第一次试直连超时、被记成中转。`on` 里自己请求一次（或 `tailscale cert`）再提示「已开启」 | 要改 spec |
| 3 | **Chrome 的权限框会不请自来**：自动试直连就会弹。可以先 `permissions.query({ name: 'local-network' })`：是 `granted` 就直接试，是 `prompt` 就不自动试，改成显示「试试直连」由用户点（点了才弹框），Safari 和 iPhone 读不了这个权限、也不弹框，照常自动试 | **用户 2026-12-09 定：照原计划自动试**，PRD 不改 |
| 4 | **Mac 本机会被代理软件的 fake-IP 挡住**：Clash 一类开着 fake-IP 时 ts.net 名字解析不到 Tailscale IP，直连不通，第一次的选择会把它记成中转（照计划，不退回）。直连不通的说明里「到不了 Mac 的 Tailscale 地址」一条要加上「代理软件接管了 DNS」，文档里写怎么处理（fake-ip-filter 用 `+.ts.net`、ts.net 交给 `100.100.100.100`，或者写 hosts） | 要改 spec 的说法和文档 |
| 5 | iPhone、Safari 不弹框、不需要权限，照计划自动试 | 照计划 |
| 6 | 直连不通的原因：Chrome 能读到权限状态，所以「浏览器没允许访问本地网络」这一条在 Chrome 里分得出；Safari、iPhone 只能笼统说「到不了」 | 照计划，说法按浏览器分 |
| 7 | 试直连的超时：Mac、iPhone 连上都在 1.1 s 以内（含 Chrome 等人点框以外的部分只有几十毫秒）；Tailscale 关着时多久失败没测。建议自定超时 5 s 左右，不靠浏览器 | 照计划，超时取 5 s（待实测补） |
| 8 | 长连接：`tailscale serve` 挂 10 分钟不断，不需要额外的保活 | 照计划 |
| 9 | iCloud 专用代理不在范围内，spec 里相关的风险和说明可以删掉 | 要改 spec |

### 需要用户定的

- **第 3 条**：Chrome 里第一次怎么试直连。**用户 2026-12-09 选 (a)**，照原计划自动试，PRD 不改。
  - (a) 照原计划自动试：Chrome 用户一打开就会弹「访问本地网络」的框，不懂的人可能点拒绝，之后就是中转（和现在一样，能在菜单里改）。
  - (b) Chrome 里权限是 `prompt` 时不自动试，在菜单的连接区显示「试试直连」，点了才弹框。（当时的建议，未采用）
- **iPhone 上同时只能开一个 VPN（推测）**：平时开着 Shadowrocket、Stash 一类代理 App 的人开不了 Tailscale，手机上就只能走中转。这次实验 Tailscale 开着，没有碰到。
