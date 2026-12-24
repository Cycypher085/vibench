---
created: 2026-12-22
tags:
  - local-web
  - lan
  - install
---

# 局域网里用「IP + 端口」访问本机网页

**T199 · 定稿（第 4 版）。** 用户在 Q235（E:3700）批准第 3 版，并定了一条：不允许 `0.0.0.0`，只能设具体的局域网 IP。方向来自 E:3627，「隐晦」的含义来自 E:3650。本稿只读调查得出，没有改仓库和 live。

## PRD

### 用户定的方向

1. 允许从局域网直接访问：放行这台 Mac 的局域网地址，用 `http://IP:端口` 打开。
2. 只能用命令行配置，是高级功能。「隐晦」指网页主功能界面上不加开关和入口，不是隐藏信息：`vibench status`、设置时的风险确认、文档都照常写清楚。
4. 只能设具体的局域网 IP，不接受 `0.0.0.0`。换了网络或地址要重设。
3. HTTP 页面不是安全上下文，受限的功能做降级：Service Worker 和推送可以不工作，主要功能必须正常。

### 与第 1 版的变化

| 第 1 版 | 本稿 |
|---|---|
| 两个键：多监听一个地址、自定义允许的地址 | 只留一个键 `server.web_bind`。自定义地址（域名、反向代理）移到「以后」 |
| 两个任务各写一份文档 | 公开文档并进 T201 的「远程访问」页（A101-1 的 B3 一节），这里只管 `kb/docs/` |
| 网页兜底只列了要点 | 逐项列出：哪些必须能用、哪些允许不工作、各自怎么处理 |
| 无 | 新增三处：安全上下文的区别、通行密钥入口和通知的判空、手机经代理回家 |

### 现状

- 「默认只允许回环和本机名」做了：T112，提交 `490784341`，API 158，在 live 1.2.5 里。
- 「其他 IP 要改某个设置」没做。现在挡了两层，都没有开关：网页入口写死绑 `127.0.0.1`（`apps/server/src/runtime.ts:651`）；允许的地址写死三类（`apps/server/src/http/web-entry.ts:24-26`）。
- 托管网页和 `vibench direct on` 都要求主机已加入中转（`kb/docs/deployment.md:175`）。没拿到准入码的用户，现在从别的设备用只有 `ssh -L` 转发。

### 为什么 localhost 没问题，192.168.x.x 有问题

浏览器把一部分功能只开放给「安全上下文」。判断规则是：HTTPS 页面算；**回环地址即使是 HTTP 也算**，因为流量不出这台机器，没有人能在中途看到或改掉。

| 地址 | 安全上下文 | 原因 |
|---|---|---|
| `http://localhost:4638`、`http://127.0.0.1:4638` | 是 | 回环地址，浏览器特例 |
| `https://vibench-dev.localhost`、`https://vibench-live.localhost` | 是 | HTTPS |
| `https://app.vibench.dev` | 是 | HTTPS |
| `http://192.168.1.20:4638` | **否** | 普通网络地址上的明文 HTTP |

所以开发和 live 至今用的地址全部是安全上下文，`crypto.randomUUID` 这些一直能用，问题从没出现过。局域网 IP 是 Vibench 网页第一次跑在非安全上下文里。

### 两个风险，开之前要知道

1. **Host 检查不是门禁。** 它防的是浏览器里的 DNS rebinding 和跨站请求；网络上的人可以随手写任意 Host。开了局域网，真正的门只有密码登录。
2. **本机入口登录后等于拿到这台 Mac。** 能启动带完整权限的 Agent，能配对新设备、往主设备装 SSH 公钥、存 Claude API Key，且本机入口从不要求补验。明文 HTTP 上被同网的人看到密码或 cookie，丢的是整台 Mac。

这两条不改变方向，决定的是：默认关、开的时候要确认、文档写明只在信任的网络上开。

### 功能与交互

```sh
vibench config set server.web_bind 192.168.1.20   # 这台 Mac 在局域网里的 IP
vibench service restart server
vibench status                                    # 多一行：局域网入口 http://192.168.1.20:4638
```

- 一个键同时做两件事：Server 在这个地址上多开一个监听，并放行 `http://这个IP:网页端口`。只放行不监听没有用，别的设备连不上端口。
- 设置时要确认（`--yes` 跳过，tailnet 地址不问）：

  > 网页入口在 192.168.1.20 上是明文 HTTP：登录密码和页面内容会以明文经过这个网络，拿到密码的人能在这台 Mac 上运行 Agent。只在你信任的网络上打开。仍然要这样设吗？

- 关闭：`vibench config unset server.web_bind` 后重启 Server。怀疑密码泄露就改密码，改密码会让已有的登录全部失效（`apps/server/src/auth/service.ts:87-101`）。
- **网页主界面不加开关和入口**，安装向导不问。该说的信息都说：
  - `vibench status` 始终有这一行。没开时是「局域网入口：没有开（vibench config set server.web_bind <IP>）」，写法同子设备入口。
  - 拒绝页把「目前不支持通过局域网 IP 访问，也不能自行添加允许的地址」换成：「要从局域网里的其他设备访问，在这台 Mac 上运行 `vibench config set server.web_bind <这台 Mac 的 IP>`，说明见文档的『远程访问』。」不显示当前配置，不反射请求内容。
  - 公开文档「远程访问」页讲清怎么开、为什么不推荐、有哪些限制。

**允许的地址：**

| 收到的 Host | 条件 |
|---|---|
| `127.0.0.1:P`、`localhost:P`、`N.localhost` | 同现在，不变 |
| `IP:P`，IP 就是 `server.web_bind` 的值 | 设了 `server.web_bind`，连接来自局域网监听器 |
| 其余 | 403 |

放行的地址只来自配置，不从请求头推。DNS rebinding 的 Host 是域名，命中不了第二行。回环监听器上写局域网 IP 的 Host 不放行。

**其余行为：**

- **Cookie**：局域网地址的登录 cookie 不带 `Secure`（带了浏览器不存，表现为登录后又回到登录页）。现有三类本机地址沿用 `server.secure_cookie`，不变。
- **登录节流**：现在全机一个计数器，错 5 次锁 10 分钟。开了局域网，同网任何人能一直把主人锁在外面。改成回环连接和非回环连接各一个计数器，主人在 Mac 上始终能登录。
- **登录页**：页面不在安全上下文时，表单下一行字：「这个连接没有加密，同一网络里的人可能看到你的密码。」
- **权限**：局域网入口就是本机入口，密码登录，权限相同。登录后已经能运行 Agent，再限制几个接口没有实际作用。
- **访问日志**：局域网监听器的请求行多记对端 IP，登录失败查得到来源。

### 非安全上下文下的功能

**必须能用，要补：**

| 功能 | 现在会怎样 | 处理 |
|---|---|---|
| 保持登录 | live 的 cookie 带 `Secure`，存不下 | 见上面 Cookie |
| 对话框暂存、附件草稿 | `crypto.randomUUID` 不存在，直接抛错（`features/form-dock/dock-store.ts:137,154`、`features/attachments/use-attachment-draft.ts:106`） | 一个生成本地 id 的函数，改用 `crypto.getRandomValues`（非安全上下文可用） |
| 复制按钮 | `navigator.clipboard` 不存在。本机页面用到 13 处，其中 10 处没有判空，点了复制不上 | 一个复制函数：没有剪贴板接口时退回隐藏输入框加 `document.execCommand('copy')`，再不行提示「复制不了，请手动选中」 |
| 其余主流程 | 依赖的库里可能还有只在安全上下文存在的接口，读代码查不全 | 用真实浏览器在局域网地址上走一遍主流程，页面零未捕获错误才算过，见「验证」 |

**允许不工作，只要不报错、说清原因：**

| 功能 | 在局域网地址上 | 处理 |
|---|---|---|
| Service Worker、PWA 安装 | 浏览器不提供 | 已有判空（`app/runtime.ts:299`），不注册。新版本靠刷新页面拿到 |
| Web Push | 开不了 | 账号页「通知」现在显示「这个浏览器收不到通知。」，原因不对。页面不在安全上下文时改成：「这个地址不是 HTTPS，浏览器不让开通知。要在手机上收通知，请用托管网页。」 |
| 旧版 Workbench 的系统通知 | Chrome 恒为拒绝，Firefox 和 iOS Safari 没有 `Notification` | 三处都已判空（`features/workbench/use-attention-alerts.ts:43,102`、`lib/push-client.ts:83-84`），不用改，加一条测试钉住 |
| 通行密钥登录 | 不出现 | 局域网地址是本机入口，只有密码登录。登录页的通行密钥分支只在设备通道出现；`webauthn.supported()` 在非安全上下文返回 false，不抛错。不用改 |
| 账号页添加和管理通行密钥 | 照常，不用隐藏 | 添加走「连接新设备」：生成的配对链接指向托管网页（HTTPS），通行密钥在那里登记，RP 是托管网页的域名，和局域网 IP 无关。列表、改名、删除只是普通接口。本机入口上没有任何一处调用 WebAuthn（调用方只有 `pages/LoginPage.tsx` 的设备通道分支、`features/account/PasskeyVerifySheet.tsx` 的补验、`lib/pairing/flow.ts` 的托管配对）。验证时点开看一遍 |

### 手机在外面，经代理或 VPN 回家

手机不在家，开着回家的 VPN 或代理（WireGuard、路由器自带的 VPN、代理软件的回家节点），浏览器打开 `http://192.168.1.20:4638`。

- **能用。** 请求到达 Mac 时目标仍是它的局域网 IP，Host 是 `192.168.1.20:4638`，和在家里一样通过。代理加的转发头不读。代理服务端跑在别的机器上还是这台 Mac 自己身上都行，前提是 `server.web_bind` 设的是这台 Mac 的局域网 IP。
- **比直接暴露安全。** 手机到家这一段由 VPN 或代理加密，只有家里最后一跳是明文。不在家时要用局域网入口，这是推荐的方式，写进 `kb/docs/deployment.md` 和公开文档。
- **降级相同。** 浏览器只看地址，仍是非安全上下文，没有通知和 PWA。
- **节流**：对端是代理出口，算非回环那一个计数器。
- **不通的情况**：路由器端口映射、DDNS、内网穿透。这时 Host 是公网 IP 或域名，一律 403。这是有意的，明文入口不上公网。

### 已定的做法（Q235）

- `server.web_bind` 只接受具体的私有网段 IPv4（`10.x`、`172.16–31.x`、`192.168.x`、`169.254.x`）和 tailnet 地址。不做 IPv6。
- **不接受 `0.0.0.0` 和 `::`，没有 `--allow-any`。** 回环地址和公网地址也不接受。
- 地址换了（DHCP 重新分配、换网络）就绑不上，入口自动消失，本机入口不受影响；`vibench status` 显示原因，Server 每 10 秒重试，回到原地址自动恢复。要在新地址上用就重设一次。文档建议在路由器上给这台 Mac 固定地址。
- 局域网地址上也能在「账号 → 连接新设备」里填准入码加入中转。准入码会明文经过局域网，文档建议在 Mac 本机上做这一步。
- 不缩短局域网登录的有效期。

### 不做

网页里的开关、二维码或自动发现、通配地址、自定义域名和反向代理的放行、Server 自带 TLS、IPv6、`.local` 名字、安装向导里询问、托管网页在局域网内直连。

### 验收标准

1. 默认安装的监听和放行与现在完全一样：只绑回环，三类地址之外 403。`vibench status` 多一行「局域网入口：没有开」。
2. 设了 `server.web_bind` 并重启后，另一台设备用 `http://IP:P` 能登录并保持登录（`secure_cookie = true` 的主机也行），能看 Deck、在 Coordinator 里发一条带附件的消息、新建 Issue、复制一段文字，页面没有未捕获的错误。
3. 账号页「通知」说明原因，「连接新设备」能生成链接；Service Worker 没注册，页面不报错。
4. 局域网监听器上 Host 是域名、公网 IP 或别的 IP 的请求 403；回环监听器上写局域网 IP 的 Host 也 403。
5. 局域网监听器绑不上不影响本机入口和 Server 其余部分，`vibench status` 说明原因。
6. 非回环来源连续输错密码，不锁回环来源的登录。
7. `/dispatcher/*`、`/agent/*`、`/cli/*`、`/healthz` 在局域网监听器上仍是 404；匿名健康探测的豁免仍只认真实的回环连接。

## Tech Design

### 现状核查

路径默认相对 `apps/server/src/`。

| 位置 | 现在 | 要改 |
|---|---|---|
| `runtime.ts:611-626,651-653` | 一个 `webServer`，绑 `127.0.0.1`，监听成功后用实际端口建地址表 | 同一个 `createWebEntry` 处理器再挂一个监听器，绑 `config.webBind` |
| `http/web-entry.ts:16-36` | `webAddresses(port, portlessName)` 建 Host 到 Origin 的表，`match(host, target)` 逐字匹配 | 局域网监听器用自己的一张表：三类旧地址之外多一条 `http://<web_bind>:P`。回环监听器的表不变。匹配仍是纯函数 |
| `http/web-entry.ts:69-70` | 拒绝页写着不支持局域网 | 换成怎么开的那一句 |
| `http/device-entry.ts:84-135` | `DeviceEntryListener`：绑不上记原因、定时重试、给状态 | 抽成两个入口共用，日志里的入口名做成参数 |
| `http/app.ts:1588-1596` | `setLoginCookie` 的 `secure` 取 `config.cookieSecure` | 请求经局域网那一行匹配时不带 `Secure`（看 `webRequestOrigin(request)`） |
| `auth/throttle.ts`、`auth/service.ts:105-118` | 一个 `LoginThrottle` | 两个实例，`login()` 多收「对端是否回环」，按 TCP 对端地址 |
| `config.ts:164,172` | `VIBENCH_WEB_PORT`、`VIBENCH_WEB_DIST` | 加 `VIBENCH_WEB_BIND`，只在开了网页入口时有效。Server 自己也只接受私有网段 IPv4 和 tailnet 地址，不靠命令行把关 |
| `runtime.ts:528-532`、`auth/owner-commands.ts:54` | 状态里有 `listeners.web` | 加局域网监听器的状态 |
| `apps/cli/src/admin/config.ts:142,515` | 键表和环境变量映射 | 加 `server.web_bind` |
| `apps/cli/src/admin/config-command.ts:62-77` | `checkBind` 只管 `devices.bind` | `server.web_bind` 自己的检查：私有网段 IPv4 或 tailnet 才收，通配、回环、公网、IPv6 直接报错并说明原因；非 tailnet 要确认（`--yes` 跳过） |
| `apps/cli/src/admin/status.ts:170-176` | 只有子设备入口一行 | 加局域网入口一行，没开时写怎么开 |
| `http/api-contract.ts:2-5` | `API_WEB_ENTRY.hosts` 写着三类地址 | 改写。允许的地址是接口语义，按 A61-2 的先例加一次 `API_VERSION` 并追加指纹 |

不用改、只加测试钉住的：`http/loopback.ts` 的 `fromThisMachine` 和 `http/version.ts` 的健康探测豁免都按真实的 TCP 回环判断，局域网请求不享受；`http/relay-join.ts` 的 `checkJoinOrigin` 读入口绑定的 Origin，局域网地址自动适用同源要求。

### 实施第一步先确认

Bun 上同一个端口同时监听 `127.0.0.1` 和一个具体的局域网 IP（两个 `node:http` 服务，同一个处理器）。预期没有问题；不行就停下报告，不改成通配。

### 网页（`apps/web`）

- 本地 id 函数，替换三处 `crypto.randomUUID`。
- 复制函数，替换本机页面的 13 处 `navigator.clipboard.writeText`。托管专属的三处（`hosted/OpenedLink.tsx`、`hosted/CopyUpgrade.tsx`、`hosted/probe-browser.ts`）不动。
- 登录页的明文提示、账号页通知一栏的原因说明，只看 `window.isSecureContext`，不加接口。
- `lib/connection/version-notice.ts` 里地址被拒的提示，跟着拒绝页改。

### 文档

- `kb/docs/deployment.md`「HTTPS 与登录 cookie」「浏览器入口做了什么」、`kb/docs/server-api.md`「安装版浏览器入口」和「登录」的节流一段、`kb/docs/server-internals.md`、`kb/docs/glossary.md`（新词「局域网入口」）。
- `deployment.md` 里写四件事：明文的后果、哪些功能没有、手机在外面经 VPN 或代理回家的用法、macOS 防火墙开着时第一次绑非回环地址可能弹窗或被拦。
- 公开文档不在这两个任务里：归 T201 的「远程访问」页（A101-1 的 B3 一节），等这个功能进稳定版后由那边补上具体命令。键名只有 `server.web_bind`，`server.web_origins` 第一期没有。

### 任务怎么分

| | 范围 | 独占的路径 |
|---|---|---|
| 任务一：Server 与命令行 | 监听、地址判断、cookie、节流、状态、配置键、拒绝页、接口版本、`kb/docs/` 文档、#156 | 上表全部 Server 和 CLI 文件，`apps/e2e/src/stack.ts`，`packages/connection` 的版本与指纹，上面列的文档，本规划存进 `kb/plans/` |
| 任务二：网页降级 | 本地 id、复制、登录页提示、通知原因、被拒提示，真实浏览器走查 | `apps/web` 里上面列的文件 |

- 两个任务不改同一个文件。任务二的真实浏览器走查要用任务一的监听，所以排在任务一之后，两者同一版发布。
- #156（`deployment.md:229` 的旧句）并进任务一。
- 任务一的 `API_VERSION` 在合入时按当时的 HEAD 加。

### 验证（各在自己的任务里）

- **地址判断**：`test/web-entry.test.ts` 现有的固定种子组合测试加局域网的行，上面那张表作独立预期。局域网监听器的表上：配置的 IP 加实际端口通过；别的 IP、域名、端口不符都 403。回环监听器的表上写局域网 IP 也 403。先看到新用例失败再实现。
- **Cookie**：三类旧地址乘 `secure_cookie` 两个取值的结果不变；局域网地址不带 `Secure`。
- **节流**：假时钟，非回环锁定后回环仍能登录，反过来也成立。
- **命令行**：`server.web_bind` 的私有 IP（确认和未确认）、tailnet（不问）、通配、回环、公网、IPv6（后四种报错）各一例。
- **真实监听**（任务一）：`pnpm stack` 带上这台机器的局域网 IP，用 curl 连局域网地址：登录成功且 `Set-Cookie` 不带 `Secure`，带 cookie 能读接口，Host 写别的地址 403，`/healthz` 404。
- **监听失败**：绑一个不属于本机的地址（`192.0.2.1`），本机入口照常，状态里有原因，到期重试。
- **网页单测**：去掉 `crypto.randomUUID` 和 `navigator.clipboard` 后，对话框暂存、附件草稿、复制各一例；去掉 `Notification` 和 `navigator.serviceWorker` 后通知一栏显示原因、不抛错。
- **真实浏览器走查**（任务二，任务一合入后）：`pnpm stack` 起一套并带上 `VIBENCH_WEB_BIND=<本机局域网 IP>`，Chromium 打开 `http://<局域网 IP>:<端口>`，这是真的非安全上下文。监听页面错误，依次走：登录并刷新后仍在登录、Deck、Coordinator 工作页发一条带附件的消息、新建 Issue、复制、账号页的通知和连接新设备、打开 `/v1`。零未捕获错误才算过。不动 live。
- **手机**：只看基本可用，发布到 live 之后由用户自己开关一次。
- 这次不改会话逻辑、Dispatcher 和协议，不需要按 `verification-steps.md` 对真实 claude 走查。

### 以后可以考虑（推测，未验证）

- **放行自定义地址**（`server.web_origins`）：给 `.local` 名字、自有域名和反向代理用。有 Tailscale 但没有准入码的用户可以用 `tailscale serve` 得到 HTTPS 地址，功能完整。
- **Server 自带 TLS**：子设备入口已有同样的证书加载，可以照搬。
- **托管网页在局域网内直连**：给每台主机签一张 `*.direct.vibench.dev` 下的证书，名字解析到它的局域网 IP（Plex 的做法）。手机在家里不绕中转，通行密钥、通知、PWA 都保留，也没有明文。要中转侧签发证书，工作量大。
