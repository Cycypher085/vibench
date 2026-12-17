---
created: 2026-10-28
tags:
  - public-access
  - relay
  - frp
  - caddy
  - deploy
  - live
---

# VPS 中转与公网入口

> 2026-10-29：本 spec 已作废，代码已删除（`054e9f7`），VPS 上从未安装。替代方案见 [托管 PWA 与端到端加密中转](../2026-10-29-hosted-pwa-relay/index.md)。留作记录。

属于 [自部署公网访问](index.md)，共用的概念见总 plan。公网入口要等 [通行密钥登录](passkey-login.md) 上线后才打开。

## PRD

### 背景

- 用户想让手机在外面也能用 live，但不想依赖 Cloudflare、Tailscale 这类第三方入口服务。
- 用户有一台公网 VPS。它要在境外或香港：大陆的 VPS，没备案的域名开不了 80 和 443。
- 域名用 `i.vibench.dev`。DNS 在 Cloudflare，只做解析，不经过 Cloudflare 的代理。
- 用户希望 VPS 只是个简单的转发，服务和数据都留在 Mac 上。
- live 里原本为 Cloudflare Tunnel 准备的那套，一直没有用上，这次删掉。

### 目标

- 在 Mac 上运行一条命令，就能把一台全新的 VPS 配成 live 的公网入口。之后手机打开 `https://i.vibench.dev`，就是 Mac 上的 live。
- VPS 只看到加密的流量，上面没有证书私钥、cookie，也没有任何业务数据。

### 功能与交互

**1. 前提**

文档写明下面这些前提。安装命令会逐项检查。

- VPS：
  - 运行 Linux，用 systemd 管理服务；
  - 能用 SSH 登录，账号有 sudo 权限；
  - 443 和 80 端口空闲；
  - 另外开放一个端口，给隧道用。
- 域名 `i.vibench.dev` 的 A 记录指向这台 VPS。在 Cloudflare 上要选"仅 DNS"，不能开代理（橙色云朵）。

**2. 安装**

在 Mac 上运行一条命令，参数是 VPS 的 SSH 地址和域名。命令按下面的顺序执行，每一步打印进度：

1. **检查**：SSH 能连上、有 sudo、端口空闲、域名解析到这台 VPS。有一项不满足，就说明原因和改法，然后退出，VPS 和 Mac 上都不做任何改动。
2. 在 VPS 上安装转发程序，注册成系统服务。生成连接凭据，只有 VPS 和这台 Mac 两端知道。
3. 写好 Mac 这一端的配置，包括 live 的公网网址。
4. 启动隧道。
5. Mac 为这个域名申请证书。
6. 从外面访问一次，确认能打开登录页，最后打印公网网址。

某一步失败，就停在那一步，写明原因，以及修好后怎么继续。

命令可以重复运行：已经装好的部分不重复安装；换了域名，就更新配置和证书。

**3. 公网证书**

由 Mac 申请，到期前自动续期，用户不用管。

**4. 状态**

live 的状态命令多显示公网入口的几项：
- 地址；
- 隧道是否连上；
- 证书到期时间。

**5. 开关公网入口**

- 一条命令暂时关掉公网入口：隧道断开，公网上打不开。再用一条命令打开。
- live 重新启动、重新部署之后，公网入口保持上一次的开关状态。

**6. 卸载**

- 一条命令从 VPS 上删掉转发程序和服务，同时删掉 Mac 这一端的配置。
- 域名解析由用户自己删，命令会提示这一点。

**7. 公网入口能访问什么**

- 和现在本机的 HTTPS 入口一样：网页和网页用的接口可以访问；设备接入的接口、Agent 命令行的接口不能访问。
- 公网入口进来的请求，Vibench 都把它标为来自公网，例如只允许用通行密钥登录。从公网没有办法把请求伪装成来自本机入口。

**8. http 跳转**

用 `http://i.vibench.dev` 打开时，跳转到 https。

**9. 删除 Cloudflare Tunnel**

live 里原来的隧道进程、命令和文档，都换成新的中转。

### 不做的事

- 一台 VPS 服务多台 Mac 或多个用户。
- 在 VPS 上做缓存、加速、负载均衡。
- 自动配置 DNS（例如调用 Cloudflare 的接口）。
- 在 VPS 上加认证：门禁在 Mac 上，见通行密钥 spec。
- 子设备经公网接入。
- 大陆 VPS 的备案。

### 验收标准

1. 在一台全新的 VPS 上，从 Mac 运行一条安装命令就配置完成。手机走 4G 打开 `https://i.vibench.dev`，证书有效，能看到登录页。
2. VPS 上找不到这个域名的证书私钥；在 VPS 上抓包，只能看到 TLS 握手和加密数据。
3. 从公网访问设备接入和 Agent 命令行的接口，返回 404。
4. 从公网发来一个自称"本机入口"的请求，仍然被当作公网请求处理。
5. 状态命令显示隧道已连上和证书到期日。关掉公网入口后，手机打不开，状态显示已关闭；重新打开后恢复。
6. 断开 Mac 的网络一分钟再恢复，隧道自动重连，手机刷新后能打开。
7. VPS 重启后，转发程序自动启动，隧道自动重连。
8. 重复运行安装命令，不会破坏现有配置。运行卸载命令后，VPS 上不再有转发程序和服务。
9. `http://` 的访问跳转到 `https://`。
10. 安装时检查不通过（例如域名没指向这台 VPS、443 端口被占用），命令说明原因后退出，VPS 和 Mac 上都没有改动。

## Tech Design

### 共用现有 Caddy 的模式（2026-10-28 补充）

用户选定 `shared-caddy`：VPS 不终止 Vibench 的 TLS，保留产品化时服务端与中转的隔离。默认 `dedicated` 独占模式沿用下文原设计；共用模式的差异以下文为准，不自动合并或维护用户的 Caddy 配置。

| 模式 | VPS 公网入口 | frps 业务监听 | Mac |
|---|---|---|---|
| dedicated（默认） | frps TCP 80/443 | `0.0.0.0:80/443` | frpc → PROXY v2 → Caddy 4632/4633 |
| shared-caddy | 原 Caddy TCP 443 的 layer4 wrapper 按 SNI 透传；80 的目标 Host 处理跳转/HTTP-01；原 UDP 443 不动 | `127.0.0.1:18080/18443` | 同样的 frpc 与 Caddy 公网监听，来源变成 VPS 回环 |

两种模式控制口仍是公网 TCP 7000（可配置），TLS + token；共用模式只为控制口添加防火墙规则，绝不动现有 80/443/UDP 规则。共用 frps 不再需要低端口 capability，只允许注册 18080/18443。Mac 公网响应删除 Alt-Svc；Vibench 无 HTTP/3、无手机真实来源 IP，用户已接受。公网入口标记不根据来源 IP 判定，回环来源仍是公网登录限制。

`relay install SSH DOMAIN --mode shared-caddy [--control-port N]` 持久保存模式；旧配置缺 mode 时当作 dedicated；换模式须先卸载。check 允许现有 `caddy.service` 的进程占用 80/443，检查该进程的二进制含 layer4 listener、TLS matcher 和 proxy，缺模块明确要求先准备构建；两回环端口必须空闲或由本安装的 frps 占用。DNS、独立 Mac DoH CAA 与管理接口认证不变。

安装器只管理自己的 frps/unit、Mac 配置和隧道，不修改 VPS Caddy 二进制、配置或运行状态。安装输出两份人工片段：全局 `servers :443` 中的 SNI wrapper（目标路由只 proxy，没有 tls handler），以及显式 HTTP-only 站点（HTTP-01 转 18080，其余 301）。不得把目标域名加入 VPS 的 TLS 站点或证书管理。共享安装等两条代理连上后记录 CAA，明确打印“公网尚未验证”，不等待还没配置好的外部 HTTPS；维护完成后必须 `relay check`。卸载只撤本安装，提示人工删除 SNI/HTTP 片段并 validate/reload，不替换整份旧 Caddyfile。

Caddy 构建、上传和一次重启属于单独批准的维护任务。固定构建保留 Cloudflare 插件与所有现有站点，TCP wrapper 不占用 UDP 443；TLS-ALPN-01 的 `acme-tls/1` 与普通目标 SNI 同样透传，HTTP-01 保留备用路径。片段由 `deploy/relay-shared.ts` 生成，并被真实 Caddy+l4 隔离测试直接复用。维护手册见 `kb/docs/deployment.md`「与现有 Caddy 共用：维护手册」。验收需覆盖原站点证书加载/续期、HTTP/3、HTTP 重定向及长连接，自动测试不替代 VPS 实机验收。

### 现状

**live 的入口**

- `deploy/Caddyfile` 只有一个站点：`https://localhost:10443, https://127.0.0.1:10443, https://:10443`。
  - `tls internal`，只监听 127.0.0.1（`default_bind`）。
  - `/api/*` 转给 Server（`flush_interval -1`）。
  - `/dispatcher/*`、`/healthz` 返回 404。
  - 其余路径走 `try_files {path} /index.html`。所以 `/agent/…`、`/cli/…` 现在得到的是 200 的 `index.html`，不是 404（`kb/docs/deployment.md`「Agent 命令行」）。这和本期 PRD 验收标准 3 不符。
- Caddy 来自 `mise.toml` 的 `caddy = "2.11"`，本机实际版本是 v2.11.4。live-caddy 的启动命令先 `mise which caddy`，再设 `XDG_*`。顺序不能反：设了 `XDG_CONFIG_HOME` 之后，mise 找不到自己的配置（2026-10-28 实测报错）。
- `process-compose.live.yaml` 的 `live-tunnel` 运行 cloudflared：`disabled: true`，凭据在 `$VIBENCH_LIVE_HOME/cloudflared/{token,config.yml}`，就绪检查看 `127.0.0.1:${VIBENCH_LIVE_METRICS_PORT}/ready`。

**`deploy/live.ts`**

只用 Node 自带模块。和本期有关的部分：

- `ports`：pc 4639、server 4630、https 10443、http 4638、metrics 4637。`validatePaths()` 要求这些端口各不相同、≥1024，并且避开 dev 的端口。
- `validatePaths()`、`prepareHome()` 里都写着 `cloudflared` 目录。
- `configKeys()` 用一条正则白名单限制 `live.env` 的键，不允许路由类的键。
- `configure()` 每次启动时生成 `dispatcher.toml`，权限 0600。
- `start()` 在 `cloudflared/token` 或 `config.yml` 存在时启动 `live-tunnel`。
- `status()` 打印一段 JSON，在运行时再打印进程表。
- `main()` 的 `tunnel` 分支把参数原样转给 `process <start|stop> live-tunnel`；`restart/stop/start` 的进程名单里有 `tunnel`。
- 帮助文字里有 `tunnel start/stop`。

**测试**

`deploy/test/live.test.ts` 在临时 Git 仓库里运行 `deploy/live.sh`。`mise`、`pnpm`、`process-compose`、`curl` 是假工具，每次调用都记进 `TEST_CALLS`；`envops` 用的是真的。`sandbox()` 复制整个 `deploy/` 目录，以及 `process-compose.live.yaml`、`mise.toml`、`.gitignore`。

**Server**

- 不检查 `Host`、`Origin`。
- 产物文件的隔离靠 CSP 的 `sandbox`（`apps/server/src/http/artifact-file.ts`），不靠单独的域名。
- 所以换成公网域名访问，Server 不用改。`VIBENCH_WEB_ORIGIN` 和 `X-Vibench-Ingress` 的读取归通行密钥 spec。

**process-compose 的环境变量**

process-compose 的文档写明：`.env` 和 `env_file` 里的值在 process-compose 启动时注入；只重启某一个进程，看不到改过的值，要整个 process-compose 重启才行。

- 整个重启 live 会结束 claude 会话。
- `project update` 会重启所有配置变了的进程。`live-dispatcher` 的 `env_file` 也是 `live.env`，所以它也会被重启。

**这台 Mac 的工具**

- brew 装过 frpc 0.68.1，本期不用它。
- mise 的 `aqua:fatedier/frp` 后端能装 0.71.1，同时提供 `frpc` 和 `frps`（2026-10-28 实测）。
- 这台 Mac 直连 GitHub API 会断开，要经 `http://127.0.0.1:7897` 的代理才能下载。

**还提到 cloudflared 或 Cloudflare Tunnel 的地方**

- `AGENTS.md` 第 108、137 行
- `kb/docs/deployment.md`（整节「Cloudflare Tunnel 和 Access」，以及 HTTPS、目录、排查表）
- `kb/docs/dispatcher-protocol.md` 第 172 行
- `kb/known-issues.md` KI-71、KI-72
- `kb/next-up.md`「2026-10-12 live 迁移后的公网与 Agent 补验」的"公网配置与补验"
- `process-compose.live.yaml` 和 `deploy/Caddyfile` 的注释

### 方案

```
手机 ──TLS──> VPS :443 / :80   frps：只转发字节，systemd 服务
                   ▲
                   │ frpc 主动连 VPS:7000（TLS + token），一条长连接里复用多个流
                   │
Mac  frpc ──PROXY v2 + 原始字节──> 127.0.0.1:4633  Caddy 公网 HTTPS（Let's Encrypt 证书）
                              └──> 127.0.0.1:4632  Caddy 公网 HTTP（跳转 + HTTP-01）
     Caddy ──X-Vibench-Ingress: public──> Server 127.0.0.1:4630
     本机 https://localhost:10443 ──删掉 X-Vibench-Ingress──> Server
```

VPS 上只跑 frps，用的是 TCP 代理：它不解析 TLS，也不解析 HTTP。

- 证书、私钥、ACME 账号都在 Mac 的 Caddy 存储里。证书主要用 TLS-ALPN-01 申请：手机和 Let's Encrypt 连的都是 VPS 的 443，透传到 Mac 的 4633。
- 公网请求只能从 4633、4632 两个监听进来，这两个监听只接受带 PROXY 头的连接，也就是只接受 frpc 转来的连接。Caddy 在这两个监听上设置 `X-Vibench-Ingress: public`，本机的 10443 上把这个头删掉。
- 安装、检查、卸载都在 Mac 上用 `pnpm live relay …` 完成：通过 SSH 往 VPS 的 `sh -s` 送一份脚本，不在 VPS 上留下脚本文件。

关键决策：

- **frp 用 `tcp` 类型，不用 `https`、`http` 的 vhost 类型。**
  - TCP 代理只转发字节，VPS 上的配置里没有域名，换域名不用动 VPS，攻击面也最小。
  - 被否决：vhost 类型按 SNI 或 Host 分流，只有一台 VPS 承载多个域名时才有用。那是以后 SaaS 阶段的事，那时的中转会另做。
- **TLS 在 Mac 上终止，证书由 Caddy 向 Let's Encrypt 申请。**
  - Caddy 的文档（Automatic HTTPS「TLS-ALPN challenge」）写明：Caddy 不监听 443 时，把外部 443 转发到它的端口即可，用 `alt_tlsalpn_port` 指定。
  - 公网站点设 `alt_tlsalpn_port 4633`、`alt_http_port 4632`。`caddy adapt` 生成的配置里有 `"challenges":{"bind_host":"127.0.0.1","tls-alpn":{"alternate_port":…},"http":{"alternate_port":…}}`（实测）。这个端口已经被 Caddy 自己占着，certmagic 绑不上时会当作由自己的监听来应答挑战。这一点出自源码记忆，没有实际签过证书，实机验收时确认（见风险）。
  - 签发方只写 Let's Encrypt（`issuer acme { dir https://acme-v02.api.letsencrypt.org/directory }`），关掉 Caddy 默认的 ZeroSSL 备选，下面的 CAA 限制才说得通。
  - 被否决：
    - DNS-01：要把 Cloudflare 的 API 令牌放在 Mac 上，还要自己编译带 DNS 插件的 Caddy；
    - 证书放在 VPS 上：那是总 plan 已经否决的方案 (a)。
- **CAA 记录绑定 Mac 的 ACME 账号（RFC 8657 `accounturi`）。**
  - 透传只能防住被动的偷看。谁控制了 VPS 的 443，谁就能用 TLS-ALPN 为 `i.vibench.dev` 申请一张自己的、公开受信的证书，然后做中间人。
  - 在 `i.vibench.dev` 上加一条 `CAA 0 issue "letsencrypt.org; accounturi=<Mac 的账号 URI>"`：Let's Encrypt 会拒绝给其他账号签发，其他 CA 也不在名单上。账号的私钥只在 Mac 上。
  - 安装命令签到证书后，从 Caddy 存储里读出账号 URI，打印出这条记录要怎么加。`relay check` 和安装的最后一步会核对这条记录有没有加上。没加时只警告，不阻止使用。
  - 总 plan 里"VPS 被入侵，最多只能让访问中断"这句话，要靠这条记录才成立。
- **用 PROXY protocol v2 传手机的真实 IP。**
  - 两条 frpc 代理都设 `transport.proxyProtocolVersion = "v2"`。Caddy 给 4633、4632 两个 server 设 `listener_wrappers { proxy_protocol { fallback_policy require } tls }`；4632 不用 `tls`。
  - 这样 Caddy 的访问日志和转给 Server 的 `X-Forwarded-For` 都是手机的真实 IP。不带 PROXY 头的连接会被拒绝，本机进程也就没法冒充公网入口以外的什么。
  - 实测（`tmp/2026-10-28-vps-relay-td/run.sh`，真实的 Caddy 2.11.4，用 `tls internal` 代替 ACME）：
    - 带 PROXY 头访问 4633：上游收到 `X-Vibench-Ingress: public`，`X-Forwarded-For` 是 PROXY 头里的 198.51.100.7；
    - 不带 PROXY 头：连接失败；
    - 4632 返回 301，跳到 `https://i.vibench.dev/…`。
  - 被否决：不用 PROXY protocol。那样所有公网请求在 Caddy 和 Server 看来都来自 127.0.0.1。登录页直接面对公网，出了事查不到来源。
- **公网请求的标记**按总 plan 的约定：
  - 公网站点 `request_header X-Vibench-Ingress public`，覆盖客户端自己带来的值；
  - 本机站点 `request_header -X-Vibench-Ingress`；
  - 实测：本机站点收到伪造的 `public`，转出去时是空；公网站点收到伪造的 `local`，转出去时是 `public`。
  - Server 直接监听 127.0.0.1:4630，本机进程绕过 Caddy 时能自己带上这个头。本机本来就是受信的，这不算问题。
- **Caddyfile 拆成两个公共片段和一个可选的公网文件。**
  - 现有的处理规则移进片段 `(app)`，本机站点和公网站点都 `import app`。
  - 片段里新增 `/agent/*`、`/cli/*` 返回 404，满足验收标准 3。live 上 CLI 直连 `127.0.0.1:4630`，不经过 Caddy（`kb/docs/deployment.md`），所以本机站点也可以这样改。
  - 公网的两个站点写在新文件 `deploy/Caddyfile.public` 里。主文件最后一行是 `import {$VIBENCH_LIVE_PUBLIC_SITES}`，由 live-caddy 的启动命令在每次启动时选：`$VIBENCH_LIVE_HOME/run/web-origin` 非空，选 `deploy/Caddyfile.public`，否则选只有一行注释的 `deploy/Caddyfile.none`。
  - 实测：空文件和只有注释的文件都能导入，前者多一条警告。
  - 为什么在启动命令里读文件：process-compose 在 `up` 时就固定了环境变量。从文件读，安装和卸载之后只要 `process restart live-caddy`，不用整个重启 live，也就不碰 Dispatcher。
  - 被否决：
    - 由 live.ts 生成整份 Caddy 配置：不好审阅，也不好测；
    - 用 `processEnv()` 传主机名：要整个重启才生效。
- **公网站点加 HSTS**：`Strict-Transport-Security: max-age=31536000`。不带 `includeSubDomains`，因为 `vibench.dev` 的其他子域名不归这里管；不提交 preload。
- **frp 固定 0.71.1。**
  - Mac 上：`mise.toml` 加 `"aqua:fatedier/frp" = "0.71.1"`，启动命令里用 `mise which frpc` 找到它，和 Caddy 的做法一样。
  - VPS 上：脚本从 GitHub Releases 下载 `frp_0.71.1_linux_<amd64|arm64>.tar.gz`，校验 `deploy/relay.ts` 里写死的 SHA-256：
    - amd64 `1d9875210972a5d1a62b2dc4c48df45ab0af05d3ca1b5e494a014428259df803`
    - arm64 `8edf590b0c396fa42f9c147121a76af83cfc2002b08f5aef0ea1008c43482019`

    这两个值取自该版本发布的 `frp_sha256_checksums.txt`。哈希写死在仓库里，GitHub 上的文件被换掉时校验会失败。
  - 被否决：
    - brew：版本跟着 brew 走，不跟提交走；
    - 从 Mac 上传 Linux 二进制：Mac 上取 Linux 包反而更绕，境外的 VPS 访问 GitHub 也更顺。
  - 升级 frp 的做法：改常量和 `mise.toml`，重新运行 `relay install`。
- **VPS 的安装全程不交互：要求 SSH 账号是 root，或者有免密 sudo（`sudo -n true` 能通过）。**
  - 一份 POSIX sh 脚本 `deploy/relay-vps.sh`，live.ts 在它前面拼上变量，经 `ssh -o BatchMode=yes -o ConnectTimeout=10 <目标> sh -s` 的标准输入送过去。token 只出现在标准输入里，不出现在任何命令行参数里，`ps` 看不到。
  - 脚本按 `MODE=check|install|uninstall` 执行，输出一行行的 `key=value` 给 live.ts 解析。
  - 被否决：
    - 交互输入 sudo 密码：`ssh -t` 会把密码提示和要解析的输出混在一起；
    - 在 VPS 上 `curl … | sh`：这一期没有公开托管脚本的地方，还要多一步配对。
- **frps 的加固**：
  - 以专用的系统用户 `vibench-relay` 运行，用 `AmbientCapabilities=CAP_NET_BIND_SERVICE` 绑定 80 和 443，不以 root 运行；
  - systemd 沙箱：`NoNewPrivileges`、`ProtectSystem=strict`、`ProtectHome`、`PrivateTmp`；`Restart=always`；
  - frps 配置：
    - `allowPorts` 只开 80、443；
    - `maxPortsPerClient = 2`；
    - `transport.tls.force = true`；
    - `auth.method = "token"`；
    - 不开管理面板；
  - 控制端口默认 7000，可以用 `--control-port` 指定。
- **frpc 不校验 frps 的证书**：frps 用它自动生成的自签证书，frpc 用 frp 默认的 TLS。
  - 理由：用户的流量本身就是一直加密到 Mac 的。冒充 frps 的人只能让访问中断，读不到内容。token 也不以明文发送（frp 发的是 token 加时间戳的摘要）。
  - 被否决：自建 CA 并固定证书。要依赖 openssl，还要管证书的生命周期，收益只是防住中断。以后需要时再加。
- **断线重连**：
  - frpc 设 `loginFailExit = false`。Mac 开机时 VPS 恰好连不上，frpc 也会一直重试，不会退出。
  - 心跳和断线检测用 frp 默认的 TCP 复用保活。
  - frpc 进程很少退出，退出后由 process-compose 拉起（重启策略归无人值守 spec）。
- **配置和凭据放在哪里**：
  - `live.env`：
    - `VIBENCH_WEB_ORIGIN`（总 plan 的约定）；
    - `VIBENCH_RELAY_TOKEN`（32 字节随机数的十六进制，第一次安装时用 envops 生成，之后重复安装沿用）。

    两个键都加进 `configKeys()` 的白名单。`live-dispatcher` 的启动命令本来就清掉全部 `VIBENCH_*`，claude 看不到这两个值。
  - `.live/relay/relay.json`：不含密钥的中转设置。
  - `configure()` 每次启动时生成两个文件：
    - `.live/relay/frpc.toml`（0600，里面有 token）；
    - `.live/run/web-origin`（只有一行 origin）。

    `relay install`、`uninstall` 也会立即重写这两个文件。
  - live-server 的启动命令从 `run/web-origin` 导出 `VIBENCH_WEB_ORIGIN`，文件不存在时 `unset`，覆盖 `env_file` 在 `up` 时固定下来的值。这样安装和卸载之后，只要 `process restart live-server`。Server 重启不结束会话：Dispatcher 断线重连，事件在磁盘上等着重发（`kb/docs/dispatcher-protocol.md`）。
- **公网入口的开关**：
  - 开关状态记在 `relay.json` 的 `enabled` 里。
  - `start()` 只在 `relay.json` 存在、`enabled` 为 true 时启动 `live-tunnel`。
  - `relay off` 停掉 `live-tunnel` 并写 `enabled: false`，`relay on` 反过来。`up`、`deploy` 都按这个值来。
  - `pnpm live stop tunnel` 只是进程级的临时操作，不改开关。
- **DNS 检查在 VPS 上做**：VPS 用 curl 查 `https://cloudflare-dns.com/dns-query` 的 JSON 接口，查 A、AAAA、CAA 三种记录。
  - 原因：Mac 上开着 Clash，它的 fake-ip 模式会让本机解析出 198.18.x.x，检查就失真了。
  - A 记录必须落在 VPS 地址的候选里。候选有两个：`ssh -G <目标>` 解析出的 `hostname`（是 IP 字面量时直接用），以及 VPS 访问 `https://1.1.1.1/cdn-cgi/trace` 得到的出口 IP。
  - A 记录落在 Cloudflare 的 IPv4 网段里时（网段表写在 relay.ts，来源 `https://www.cloudflare.com/ips-v4`），提示"关掉橙色云朵，改成仅 DNS"。
  - 有 AAAA 记录也算不通过：frps 只监听 IPv4，手机优先走 IPv6 时会连不上。
- **从外面验证在 Mac 上做**：
  - `curl --resolve <域名>:443:<VPS IP> https://<域名>/api/auth/me` 期望 401，证书按系统 CA 校验；
  - `curl --resolve <域名>:80:<VPS IP> http://<域名>/` 期望 301 到 https。

  `--resolve` 绕开了本机 DNS。流量真的经过公网到达 VPS，所以云服务商的安全组也一起验到了。

### 数据变动

不涉及数据库。

**`live.env`**：新增 `VIBENCH_WEB_ORIGIN`、`VIBENCH_RELAY_TOKEN`。白名单正则加上 `VIBENCH_(WEB_ORIGIN|RELAY_TOKEN)`。

**`.live/relay/relay.json`**（新增，0600）：

```json
{ "ssh": "root@203.0.113.5", "serverAddr": "203.0.113.5", "controlPort": 7000,
  "frp": "0.71.1", "enabled": true, "installedAt": "…", "lastCheck": { "at": "…", "caa": "pinned" } }
```

- `ssh` 给 `check` 和 `uninstall` 用。
- `serverAddr` 是安装时核对过的 VPS IP，frpc 直接连它，不依赖 Mac 本机的 DNS。
- `lastCheck.caa` 的取值是 `pinned`、`missing` 或 `other`，供 `status` 显示，避免每次 `status` 都去 SSH。

**`.live/relay/frpc.toml`**（生成，0600）：

```toml
serverAddr = "203.0.113.5"
serverPort = 7000
loginFailExit = false
auth.method = "token"
auth.token = "…"
webServer.addr = "127.0.0.1"
webServer.port = 4637        # VIBENCH_LIVE_METRICS_PORT，原来是 cloudflared 的状态接口
log.to = "console"
log.disablePrintColor = true

[[proxies]]
name = "vibench-https"
type = "tcp"
localIP = "127.0.0.1"
localPort = 4633             # VIBENCH_LIVE_PUBLIC_HTTPS_PORT
remotePort = 443
transport.proxyProtocolVersion = "v2"

[[proxies]]
name = "vibench-http"
type = "tcp"
localIP = "127.0.0.1"
localPort = 4632             # VIBENCH_LIVE_PUBLIC_HTTP_PORT
remotePort = 80
transport.proxyProtocolVersion = "v2"
```

**`.live/run/web-origin`**（生成）：例如 `https://i.vibench.dev`，`configure()` 根据 `live.env` 写入或删除。

**端口**：
- 新增 `VIBENCH_LIVE_PUBLIC_HTTPS_PORT`（默认 4633）和 `VIBENCH_LIVE_PUBLIC_HTTP_PORT`（默认 4632），本机检查过没有被占用；
- `ports` 对象和 `validatePaths()` 的检查一起加上它们，隔离验证要覆盖的端口从五个变成七个；
- `VIBENCH_LIVE_METRICS_PORT` 改作 frpc 的管理接口。

**目录**：
- `validatePaths()`、`prepareHome()` 里的 `cloudflared` 换成 `relay`；
- 真实 live 已有的 `.live/cloudflared/` 是空目录，不再使用，文档里注明可以删。

**Caddy 存储**（不归我们写，只读）：
- 证书在 `caddy/data/caddy/certificates/acme-v02.api.letsencrypt.org-directory/<域名>/<域名>.crt`；
- ACME 账号在 `caddy/data/caddy/acme/acme-v02.api.letsencrypt.org-directory/users/<邮箱或 default>/`，账号 URI 取自那里的 JSON 的 `location` 字段（实现时核对字段名，见风险）。

**VPS 上的文件**：

| 路径 | 内容 |
|---|---|
| `/opt/vibench-relay/0.71.1/frps`，`/opt/vibench-relay/frps` → 当前版本 | 二进制 |
| `/etc/vibench-relay/frps.toml` | `root:vibench-relay`，0640 |
| `/etc/systemd/system/vibench-relay.service` | 服务 |
| 系统用户 `vibench-relay` | nologin |
| ufw 规则（ufw 启用时） | 80、443、控制端口 |

**`mise.toml`**：加 `"aqua:fatedier/frp" = "0.71.1"`。

### 逻辑变动

**`deploy/Caddyfile`**

- 全局选项里加两个 `servers` 块。地址要和实际监听的一字不差，带上 `127.0.0.1`，否则配置会悄悄不生效（Caddy 文档「servers」，以及 `kb/docs/deployment.md` 的旧教训）：
  - `servers 127.0.0.1:{$VIBENCH_LIVE_PUBLIC_HTTPS_PORT} { listener_wrappers { proxy_protocol { fallback_policy require } tls } protocols h1 h2 }`
  - `servers 127.0.0.1:{$VIBENCH_LIVE_PUBLIC_HTTP_PORT} { listener_wrappers { proxy_protocol { fallback_policy require } } }`
- 现有的处理规则（访问日志、安全响应头、压缩、`/dispatcher/*`、`/healthz`、`/api/*`、`/assets/*`、页面回落）移进片段 `(app)`，加上 `/agent/*`、`/cli/*` 返回 404。
- 本机站点保留 `tls internal`，加 `request_header -X-Vibench-Ingress`，然后 `import app`。
- 文件末尾 `import {$VIBENCH_LIVE_PUBLIC_SITES}`。
- 注释里的 cloudflared 改成 frpc。

**`deploy/Caddyfile.public`**（新增）

```caddy
https://{$VIBENCH_LIVE_PUBLIC_HOST}:{$VIBENCH_LIVE_PUBLIC_HTTPS_PORT} {
	tls {
		issuer acme {
			dir https://acme-v02.api.letsencrypt.org/directory
			alt_tlsalpn_port {$VIBENCH_LIVE_PUBLIC_HTTPS_PORT}
			alt_http_port {$VIBENCH_LIVE_PUBLIC_HTTP_PORT}
		}
	}
	request_header X-Vibench-Ingress public
	header Strict-Transport-Security "max-age=31536000"
	import app
}

http://{$VIBENCH_LIVE_PUBLIC_HOST}:{$VIBENCH_LIVE_PUBLIC_HTTP_PORT} {
	redir https://{host}{uri} permanent
}
```

**`deploy/Caddyfile.none`**（新增）：只有一行注释，说明没有配置公网入口时导入它。

**`process-compose.live.yaml`**

- 头部注释：端口加上 4632、4633，4637 改成 frpc 的管理接口，`cloudflared/` 换成 `relay/`。
- `live-server` 的 `command` 改成两行：
  1. `if [ -s "$VIBENCH_LIVE_HOME/run/web-origin" ]; then export VIBENCH_WEB_ORIGIN=$(cat …); else unset VIBENCH_WEB_ORIGIN; fi`
  2. 原来的 `exec mise exec -- node src/main.ts`
- `live-caddy` 的 `command`：
  - 在 `mise which caddy` 之后、设 `XDG_*` 之前，按 `run/web-origin` 导出 `VIBENCH_LIVE_PUBLIC_HOST`（去掉 `https://`）和 `VIBENCH_LIVE_PUBLIC_SITES`（`$VIBENCH_LIVE_CHECKOUT/deploy/Caddyfile.public` 或 `…/Caddyfile.none`）；
  - 两个公网端口由 `processEnv()` 传入。
- `live-tunnel` 的 `command`：
  - `cfg="$VIBENCH_LIVE_HOME/relay/frpc.toml"`；
  - 文件存在时 `exec "$(mise which frpc)" -c "$cfg"`，否则打印"没有配置 VPS 中转，运行 pnpm live relay install"后退出。
  - 由于 `start()` 和 `relay on` 只在配置好时才启动它，在 `always` 策略下也不会反复打印。
- `live-tunnel` 的就绪检查改成 exec：`curl -sf http://127.0.0.1:${VIBENCH_LIVE_METRICS_PORT}/api/status`，要求两条代理的 `status` 都是 `running`。用 grep 还是 node 由实现定，但要按 JSON 判断，不依赖字段的顺序。
- `depends_on live-caddy` 保留。重启策略和启动前的等待脚本归无人值守 spec，两边谁后合入，谁按对方的写法合并。

**`deploy/relay.ts`**（新增，只用 Node 自带模块）

由 live.ts 导入。live.ts 把用到的东西作为一个参数对象传进来，relay.ts 不反过来导入 live.ts：
- 路径：`home`、`checkout`；
- 端口：`ports`；
- 函数：`command`、`envValue`、envops 的 set 和 delete、`pc`、`running`、`start`。

导出这些函数：

- `relayConfigured()`、`relayEnabled()`：读 `relay.json`。
- `writeRelayFiles()`：由 `configure()` 调用。根据 `live.env` 和 `relay.json` 写出或删除 `frpc.toml`、`run/web-origin`。没有 `relay.json` 时两个文件都删掉，`VIBENCH_WEB_ORIGIN` 单独存在时也照写 `web-origin`，方便测试通行密钥。
- `relayInstall(args)`：`pnpm live relay install <ssh 目标> <域名> [--control-port N]`。步骤见下。
- `relayCheck()`：只读，执行安装的第 1 到 3 步，外加第 8、10 步的验证。写 `lastCheck`。
- `relayUninstall(args)`：
  1. 先在 VPS 上以 `MODE=uninstall` 运行脚本。VPS 连不上时停下，提示加 `--local-only` 只清理本机。
  2. 本机：停 `live-tunnel`，删 `relay/`、`run/web-origin`，用 envops 删掉两个键，`process restart` live-server 和 live-caddy。
  3. 提示用户自己删除 A 和 CAA 记录。
- `relayOn()`、`relayOff()`：改 `enabled`，然后启动或停止 `live-tunnel`。live 没在运行时只改 `enabled`，下次 `up` 时生效。
- `relayStatus()`：给 `status()` 的 JSON 加上 `public` 字段：

  ```json
  { "origin": "https://i.vibench.dev", "enabled": true,
    "tunnel": "connected | connecting | stopped | not_installed",
    "certificate": { "expires": "…" }, "caa": "pinned | missing | other | null" }
  ```

  - `tunnel` 的取值：管理接口两条代理都在运行是 `connected`，接口能连上但代理不在运行是 `connecting`，进程没在运行是 `stopped`。
  - 证书到期时间用 `node:crypto` 的 `X509Certificate` 读 `validTo`。
  - 都不发网络请求。

`relayInstall` 的步骤。每一步先打印 `[n/10] …`；失败时说明原因、该看哪个日志，以及修好后重新运行同一条命令。全部用英文输出，和 live.ts 一致。

1. 本机检查：
   - live 已经 `init`；
   - 域名是一个裸主机名，符合 `^[a-z0-9.-]+$` 且至少有一个点；
   - 控制端口在 1024 到 65535 之间。
2. `ssh -G <目标>` 取出 `hostname`。以 `MODE=check` 在 VPS 上运行脚本，得到：
   - `root_ok`、`systemd`、`arch`、`has_curl`、`has_tar`、`has_sha256sum`；
   - 80、443、控制端口各自的占用情况。被 `vibench-relay` 的 frps 占着算正常，这是重复安装的情况；
   - `ufw` 和 `firewalld` 的状态；
   - `egress_ip`；
   - DoH 查出的 `a`、`aaaa`、`caa`。
3. 汇总判断。DNS 的规则见方案。有任何一项不通过就把所有问题一起列出来，以 1 退出，到这里为止什么都没改。
4. `live.env` 没有 `VIBENCH_RELAY_TOKEN` 时生成一个。
5. 以 `MODE=install` 在 VPS 上运行脚本，变量包括版本、架构对应的 SHA-256、token、控制端口。脚本是幂等的：
   - 建用户；
   - 版本目录不存在时下载、校验、解压；
   - 写配置和 unit；
   - `daemon-reload`、`enable`；
   - 配置有变化时 `restart`，否则 `start`；
   - ufw 启用时加规则；firewalld 启用时只打印要运行的命令，不替用户改；
   - 输出 `installed=1`、`restarted=0|1`。
6. 本机：
   - 写 `relay.json`（`enabled: true`）；
   - `envops set VIBENCH_WEB_ORIGIN https://<域名>`；
   - `writeRelayFiles()`。
7. live 在运行：`process restart` live-server、live-caddy，再 `process start` 或 `restart` live-tunnel，**不碰 live-dispatcher**。live 没在运行：调用 `start()`，启动 live 不会结束任何会话。
8. 等隧道连上：轮询 frpc 的管理接口，最多 60 秒。超时的话，多半是云服务商的安全组没开控制端口，提示去查，并给出 `pnpm live logs tunnel`。
9. 等证书和外部访问：轮询外部检查，期望 401，最多 180 秒。之后再查 80 端口的跳转。超时的话，提示查 `pnpm live logs caddy` 里的 ACME 错误，以及安全组有没有开 80 和 443。
10. 读 ACME 账号 URI。用 VPS 的 DoH 结果核对 CAA：
    - 没加或者不符：打印要加的那条记录，以及"在 Cloudflare 的 DNS 里给 i.vibench.dev 加一条 CAA 记录"的说明；
    - 最后打印公网网址和证书到期时间。

**`deploy/relay-vps.sh`**（新增，POSIX sh）

- 开头约定由 live.ts 拼进来的变量：`MODE`、`FRP_VERSION`、`FRP_SHA256`、`CONTROL_PORT`、`TOKEN`、`ROOT`。
- `ROOT` 默认为空；测试时指向临时目录，所有绝对路径都写成 `"$ROOT/etc/…"`。
- 非 root 时，每条需要权限的命令前加 `sudo -n`。
- 从不 `echo` token。frps 的配置用 here-doc 写入，`umask 077`。
- `uninstall`：
  - `systemctl disable --now vibench-relay`；
  - 删除 unit、`/etc/vibench-relay`、`/opt/vibench-relay`、用户、自己加过的 ufw 规则；
  - `daemon-reload`。

**`deploy/live.ts`**

- `ports` 加 `publicHttps`、`publicHttp`；`processEnv()` 传 `VIBENCH_LIVE_PUBLIC_HTTPS_PORT`、`VIBENCH_LIVE_PUBLIC_HTTP_PORT`。
- `validatePaths()`、`prepareHome()`：`cloudflared` 换成 `relay`。
- `configKeys()`：白名单加两个键。
- `configure()`：最后调用 `writeRelayFiles()`。
- `start()`：隧道的启动条件改成 `relayConfigured() && relayEnabled()`。
- `status()`：加 `public` 字段。
- `main()`：
  - 新增 `relay` 分支，子命令有 `install`、`check`、`uninstall`、`on`、`off`；
  - 删掉 `tunnel` 分支；`restart/stop/start tunnel` 保留，作为进程级的操作；
  - 帮助文字同步改。

**`deploy/tsconfig.json`**：`include` 加 `relay.ts`、`test/relay.test.ts`。

**根目录的配置**

- `package.json` 的 `test:live` 改成 `node --test deploy/test/live.test.ts deploy/test/relay.test.ts`；
- `mise.toml` 加 frp。

这两处要单独提交，并在提交说明里写明原因（AGENTS.md「各模块只改自己的目录」）。

**文档**

- `kb/docs/deployment.md`：
  - 「Cloudflare Tunnel 和 Access」整节换成「VPS 中转」，内容包括前提、安装、CAA、开关、卸载、实机检查；
  - 「HTTPS 与登录 cookie」里 cloudflared 的路径换成 frpc 加 PROXY protocol，并补上公网站点的证书来自 Let's Encrypt；
  - 「目录与进程」两张表；
  - 「命令」表加 `relay`，删 `tunnel start/stop`；
  - 「出了问题看哪里」的 Cloudflare 行换成隧道连不上、证书签不下来、手机连不上；
  - 隔离验证的端口数改成七个。
- `AGENTS.md`：
  - 第 108 行"有凭据时才启动的 cloudflared"改成"配置了 VPS 中转时才启动的 frpc"；
  - 第 137 行的说明改成"VPS 中转"。
- `kb/docs/dispatcher-protocol.md` 第 172 行："经过 Cloudflare Tunnel 时"改成"经过代理或隧道时"。
- `kb/known-issues.md`：KI-71 的隧道 token 换成 `VIBENCH_RELAY_TOKEN` 和 `relay/frpc.toml`，并写明后果：拿到它的人可以在 Mac 离线时占用 VPS 的 443，没有 CAA 时还能签到证书。KI-72 的 Cloudflare CA Pool 一句删掉。
- `kb/next-up.md`："公网配置与补验"一条换成本期的实机验收。这一项由总 plan 统一处理。

### 实施步骤

- [x] 1. 根目录配置单独提交：`mise.toml` 加 frp 0.71.1，`package.json` 的 `test:live` 加上 `deploy/test/relay.test.ts`。先在开发 checkout 里经代理 `mise install` 一次，live 部署时的 `mise install` 就能用上缓存。
- [x] 2. Caddyfile 拆出片段，加 `/agent/*`、`/cli/*` 的 404 和本机删头；新增 `Caddyfile.public`、`Caddyfile.none`；live-caddy 的启动命令按 `run/web-origin` 选文件。测试：`caddy adapt` 两种情况的断言，以及真实 Caddy 的请求头和 PROXY 测试（见下）。`pnpm test:live` 通过，本机 `https://localhost:10443` 的行为不变。
- [x] 3. `deploy/relay-vps.sh`，带上 `ROOT` 前缀。测试：用假的 `systemctl`、`ss`、`useradd`、`curl`、`sha256sum`、`id`、`sudo` 在临时目录里跑 check、install、uninstall 三种模式。
- [x] 4. `deploy/relay.ts` 和 live.ts 的接线：端口、白名单、`configure()`、`start()`、`status()`、`relay` 子命令；`process-compose.live.yaml` 里 live-server、live-tunnel 的改动；删掉 cloudflared。测试：见下面的 `relay.test.ts`。
- [x] 5. 文档，按上面的清单。
- [ ] 6. 实机验收。前提：通行密钥 spec 已经合入并部署到 live（部署前先问用户）；用户提供 VPS 和 SSH 账号。步骤见下。

### 测试与验证

**自动测试**

`deploy/test/relay.test.ts`。复用 `live.test.ts` 的沙箱写法（必要时把 `sandbox()` 抽到 `deploy/test/sandbox.ts`），另加几个假工具：

- 假 `ssh`：
  - `-G` 返回 `hostname 203.0.113.5`；
  - 其他调用：把参数和标准输入记进 `TEST_CALLS`，从标准输入里认出 `MODE`，按 `TEST_VPS`（JSON：架构、被占用的端口、A、AAAA、CAA、出口 IP、能否 sudo、`fail` 的阶段）输出 `key=value`。
- 假 `curl`：
  - 带 `--resolve` 的公网检查按 `TEST_PUBLIC` 返回 401 或 000；
  - 80 端口的检查返回 `301 https://…`；
  - `…/api/status` 按 `TEST_TUNNEL` 返回 frpc 的 JSON；
  - 其余调用照旧返回 401。

| PRD 验收标准 | 用例 |
|---|---|
| 1 一条命令完成配置 | 正常安装：<br>- 依次有 check、install 两次 ssh 调用；<br>- 写出 `relay.json`（`enabled: true`）；<br>- `frpc.toml` 是 0600，`serverAddr`、`serverPort`、两条代理的 `remotePort` 443/80、`proxyProtocolVersion = "v2"`、`webServer.port` 等于 metrics 端口；<br>- `live.env` 里有 `VIBENCH_WEB_ORIGIN=https://i.example.test` 和 token；<br>- `run/web-origin` 正确；<br>- process-compose 收到 `restart live-server`、`restart live-caddy`、`start live-tunnel`，**没有任何针对 live-dispatcher 的调用**；<br>- 输出里有公网网址 |
| 1 live 没在运行 | 安装时调用了 `start()`（有 `up`） |
| 2 VPS 上没有私钥 | 静态检查：`relay-vps.sh` 里没有写证书、密钥的地方；install 模式写出的文件只有二进制、`frps.toml`、unit。实机再查一遍 |
| 2 token 不泄露 | 所有调用的 argv、命令的 stdout 和 stderr 里都没有 token，token 只出现在 ssh 的标准输入里 |
| 3 设备接入、Agent 命令行的接口 | `caddy adapt` 的断言：两个站点的路由里，`/dispatcher/*`、`/agent/*`、`/cli/*`、`/healthz` 都返回 404 |
| 4 伪装本机入口无效 | 真实 Caddy 测试：本机站点删掉伪造的 `public`，公网站点把伪造的值覆盖成 `public`；没有 PROXY 头的连接被拒；上游收到的 `X-Forwarded-For` 是 PROXY 头里的 IP |
| 5 状态和开关 | `status` 的 `public` 字段：`TEST_TUNNEL` 两条都在运行时是 `connected`；证书到期时间来自 `deploy/test/fixtures/` 下的测试证书（自签 PEM，复制到假的 Caddy 存储路径）。`relay off`：`stop live-tunnel`，`enabled: false`；之后 `down`、`up` 不启动隧道，`deploy` 也不启动；`relay on` 恢复 |
| 6、7 断线和 VPS 重启 | 自动测试只检查配置：`loginFailExit = false`；unit 里有 `Restart=always`、`WantedBy=multi-user.target`。其余靠实机 |
| 8 重复安装、卸载 | 再运行一次 install：token 不变，`relay.json` 只更新 `installedAt`；换了域名，`VIBENCH_WEB_ORIGIN` 跟着更新。uninstall：VPS 端以 `MODE=uninstall` 运行，本机的文件和两个键都删掉，restart 了 server 和 caddy；ssh 失败时以 1 退出，加 `--local-only` 时只清本机 |
| 9 http 跳转 | 真实 Caddy 测试：4632 带 PROXY 头访问，返回 301 到 `https://<域名>/<原路径>` |
| 10 检查不通过不改动 | 分别测 A 记录不符、A 记录落在 Cloudflare 网段（提示橙色云朵）、有 AAAA、443 被别的程序占用、没有免密 sudo、不是 systemd、架构不支持：<br>- 以 1 退出，输出写明原因；<br>- 没有 install 模式的 ssh 调用；<br>- `relay.json` 不存在，`live.env` 的键不变 |

另外几项：

- `relay-vps.sh` 的测试：
  - install 写出的 `frps.toml` 里有 `allowPorts` 80/443、`transport.tls.force = true`、`maxPortsPerClient = 2`、token；
  - 文件权限 0640；
  - unit 里有 `AmbientCapabilities=CAP_NET_BIND_SERVICE`、`User=vibench-relay`；
  - SHA-256 不符时以非 0 退出，什么都没装；
  - 第二次 install 不重新下载，配置不变时不 restart。
- live.ts 已有的用例继续通过，`sandbox()` 的环境变量加上两个公网端口。
- 新增一条静态检查：`process-compose.live.yaml`、`deploy/Caddyfile`、`deploy/live.ts` 里都不再出现 `cloudflared`。
- 真实 Caddy 测试的写法：
  - 照 `tmp/2026-10-28-vps-relay-td/run.sh`，起一个回显请求头的 node 服务，用 `mise which caddy` 运行真实的 Caddy；
  - 公网文件由测试生成一份变体，把 `issuer acme {…}` 换成 `issuer internal`，用 `curl --haproxy-protocol --haproxy-clientip` 发请求；
  - Caddy 不可用时 `skip`，不算失败。

**实机验收**

需要用户的 VPS。证据存到 `tmp/2026-10-28-vps-relay/`，结果写进总 plan 和 私有会话归档。

1. 在一台全新的 VPS（Ubuntu 或 Debian、systemd、root 或免密 sudo）上，把 A 记录指过去，确认是灰云，然后运行 `pnpm live relay install <目标> i.vibench.dev`，截下全部输出。手机关掉 Wi-Fi，打开 `https://i.vibench.dev`，证书有效，看到登录页。（验收标准 1）
2. 在 VPS 上：
   - `sudo ls -R /etc/vibench-relay /opt/vibench-relay`，只有 `frps.toml` 和二进制；
   - `sudo find / -xdev -name '*.key' -newer /etc/vibench-relay/frps.toml` 没有结果；
   - `sudo tcpdump -i any -A -c 200 'tcp port 443'` 的同时用手机打开页面，抓到的内容里没有 `GET /`、cookie、页面文字。（验收标准 2）
3. 手机上分别打开 `/dispatcher/install.sh`、`/agent/v1/issue`、`/cli/download/darwin-arm64`、`/healthz`，都是 404。（验收标准 3）
4. `curl -H 'X-Vibench-Ingress: local' https://i.vibench.dev/api/auth/methods` 返回的 `ingress` 是 `public`。这个接口由通行密钥 spec 提供，不在的话看 Server 日志。（验收标准 4）
5. `pnpm live status` 的 `public.tunnel` 是 `connected`，证书到期日约 90 天后。`relay off` 后手机打不开，`status` 显示 `stopped`；`relay on` 后恢复。（验收标准 5）
6. 在 Mac 上 `networksetup -setnetworkserviceenabled <服务> off` 一分钟后再打开（或者由用户拔网线），记下隧道恢复用的秒数，手机刷新能打开。（验收标准 6）
7. `sudo reboot` VPS，等它回来，隧道自动连上。（验收标准 7）
8. 再运行一次 install，输出说明没有改动；运行 uninstall，VPS 上 `systemctl status vibench-relay` 显示不存在，`/opt/vibench-relay` 也不存在。最后重新 install，恢复使用。（验收标准 8）
9. `curl -sI http://i.vibench.dev/x` 返回 301 到 https。（验收标准 9）
10. 故意把 A 记录改成一个错的 IP，运行 `relay check`：说明 A 记录不符，VPS 上什么都没变。然后改回来。（验收标准 10）
11. 按安装命令打印的内容加上 CAA 记录，`relay check` 显示 `pinned`。用 `dig CAA i.vibench.dev @1.1.1.1` 核对，并在 crt.sh 上确认只有 Mac 签的那张证书。

### 风险与待定

- **TLS-ALPN-01 经透传和 PROXY 头之后能否签下证书，没有实际签过。**
  - 依据有三条：Caddy 文档（外部 443 转发到 `alt_tlsalpn_port`）、`caddy adapt` 的输出、对 certmagic 的记忆（端口被自己占着时不报错，由现有的监听应答 `acme-tls/1`）。
  - 实机第 1 步签不下来时，先看 `live-caddy.log` 里的 ACME 错误。
  - HTTP-01 是备选：Caddy 在 4632 的明文 server 上能不能处理挑战请求，同样没核实。
  - 两种都失败时，退回 DNS-01。代价是 Cloudflare 的 API 令牌放在 Mac 上，还要自己编译带 DNS 插件的 Caddy。
- **ACME 账号存储字段已核对（2026-10-28，T4）**：官方 [acmez Account](https://github.com/mholt/acmez/blob/master/acme/account.go) 的 `Location` JSON 标签是 `location`；[CertMagic account.go](https://github.com/caddyserver/certmagic/blob/master/account.go) 把账号 JSON 存在 `acme/<CA>/users/<邮箱或 default>/`，空邮箱使用 `default`。实现遍历账号目录的 JSON，不读取私钥；fixture 验证账号绑定和竞争 CAA 记录，未访问 live 的账号存储，未实际申请公网证书。源码证据在 `tmp/public-access/work/pubacc-relay/{acmez-account,certmagic-account}.md`。
- **Cloudflare 的 DNS 面板能不能填 `accounturi` 参数，没核实。** 不行就用 Cloudflare 的 API 加，或者先不加：只警告，PRD 的功能照样能用。但总 plan 里"VPS 被入侵最多只能让访问中断"这句话要加上前提。**这一条建议回写到总 plan 和 PRD 的前提里**，因为它是用户要做的一步。
- **安全组和云防火墙在安装之前查不到。** 第 2 步只能看到 VPS 本机的端口占用和 ufw、firewalld 的状态。云服务商的安全组没开端口时，要到第 8 步（控制端口）或第 9 步（80、443）才发现：命令会停下说明原因，但 VPS 上已经装好了 frps。所以 PRD 验收标准 10 只对能提前查的项成立（域名、端口占用、sudo、系统）。改好安全组后重新运行同一条命令即可。
- **从 Mac 访问 GitHub 要走代理。** live 部署时的 `mise install` 碰到没缓存的 frp 会失败，实施第 1 步先装好缓存。以后升级 frp 时也要记得这一点。VPS 在境外，下载不受影响。
- **到境外 VPS 的长连接可能受到干扰（推测）。** Mac 在大陆，frpc 到 VPS:7000 是一条长期的 TLS 连接，可能被限速或重置。备选：
  - frp 的 `transport.protocol = "websocket"`，或者 `wss`；
  - 控制端口改用 443 以外的常见端口；
  - QUIC。

  Clash 的 TUN 模式也可能接管这条连接，必要时给 VPS 的 IP 加一条 DIRECT 规则。实机第 6 步的重连时间是判断依据。
- **与无人值守 spec 的重叠**：两边都改 `process-compose.live.yaml` 的 `live-tunnel` 和 live.ts 的 `tunnel` 分支。无人值守 spec 的"`tunnel start` 在没有凭据时拒绝执行"，到这一期变成"没有 `relay.json` 或 `enabled` 为 false 时不启动"。后合入的一方按对方的写法合并，包括每个进程启动命令前的等待脚本。
- **与通行密钥 spec 的依赖**：
  - 公网入口要等通行密钥上线后才能打开；
  - 本期可以先合入，但真实 live 上的 `relay install` 要等那时才运行；
  - `GET /api/auth/methods` 是实机第 4 步要用的接口，由那一期提供。
- **Let's Encrypt 的频率限制**：同一个主机名，每小时最多失败 5 次验证。安装反复失败时可能撞上。certmagic 失败后会退避重试（据记忆还会先试 staging），实机调试时留意 `live-caddy.log`。证书签下后存在 Caddy 存储里，重新安装、卸载再安装都不会重新签。
- **VPS 看得到的元数据**：手机的 IP、SNI（`i.vibench.dev`）、连接的时间和流量大小。这是转发本身避免不了的，文档里写明。
- **KI-71 的范围变了**：`VIBENCH_RELAY_TOKEN` 和 `frpc.toml` 在 `.live/` 里，同一个用户的 claude 读得到。拿到 token 的人可以在 Mac 离线时向 frps 注册 443。加了 CAA 之后，他签不到证书，只能让访问中断。
