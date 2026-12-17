---
created: 2026-11-04
tags:
  - live
  - deployment
  - portless
  - server
---

# live 的本机入口改成 `https://vibench-live.localhost`，不再用 Caddy

## PRD

### 背景

正式环境（live）在这台 Mac 上只有一个入口 `https://localhost:10443`。地址带端口，不好记；证书由 live 自己的 Caddy 签发，系统不信任，每次打开浏览器都会警告。为了这一个本机入口，live 还要单独维护一份 Caddy 配置和进程。

dev 早就用 Portless 给了好记的域名（`vibench.localhost`），证书受信任。用户希望 live 也这样，并且趁这次把 live 的 Caddy 去掉（协调记录决定 54、55）。

iPhone 不走这个入口：它经 `app.vibench.dev` 和中转连到 live，这条路这次不变。

### 目标

在 Mac 的浏览器里用 `https://vibench-live.localhost` 打开 live，证书受信任，用起来和现在一样。live 少一个要维护的组件。

### 功能与交互

1. **新入口 `https://vibench-live.localhost`**
   - 用户在 Mac 的浏览器里打开它，看到 live 的登录页，用密码登录。登录后的一切（项目、Issue、实时刷新、通知、添加到程序坞）和现在的本机入口一样。
   - 证书受信任，不弹警告。
   - 在用户把 Portless 换到 443 之前，地址带 `:1355`（`https://vibench-live.localhost:1355`）；换了之后不带端口。换端口由用户自己在终端里做，不在本计划里。
   - 发布新版本后，刷新一次就是新页面，不会卡在旧版本。
   - Safari 解析不了 `.localhost` 域名时，用户运行一次 `portless hosts sync`。
2. **旧入口 `https://localhost:10443` 取消**。发布后打开它连不上。
3. **Portless 不在时的后路**：Portless 的代理没起来、被停了或者坏了，新域名打不开。这时用 Chrome 直接打开 `http://127.0.0.1:4638`，照样能用密码登录、正常使用。Safari 走这条后路登录不上（Safari 不在本机的 http 地址上保存安全 cookie），排查文档里写明「后路用 Chrome」。
4. **内部接口不可见**：Dispatcher 和 Agent 命令行用的接口，从这个浏览器入口访问一律是「找不到」。
5. **不受影响的**：
   - iPhone 经 `app.vibench.dev` 和中转使用 live，和现在完全一样。
   - dev 环境（`vibench.localhost`、Storybook）和现在完全一样。
   - live 的 Dispatcher、正在运行的 Agent 会话不受这次改动本身影响（发布时照常会重启，见「不做的事」）。

### 不做的事

- 把 Portless 换到 443（影响这台 Mac 上所有用 Portless 的项目）：用户自己在终端里做。
- 两台 VPS 上托管 Web 和中转的 Caddy：不动。
- 让 Safari 也能走后路。
- 对页面内容做压缩（只在本机传输，没有收益）。
- 发布到 live：发布要用户另行批准。下一次发布会同时带上「Claude 运行方式」（接口版本升到 8），要一起重发托管 Web、做验收 22，时机另定。

### 验收标准

1. Mac 上 Chrome 和 Safari 打开新入口，能打开，没有证书警告。
2. 在新入口用密码登录成功。
3. 登录后打开一个 Issue，在另一处改动它，页面不用刷新就更新。
4. 发布一个新版本后，刷新一次看到的是新版本。
5. 关掉 Portless 代理，用 Chrome 打开后路地址能登录、能用。
6. 在新入口和后路地址上，打开 Dispatcher、Agent 命令行用的地址，都是「找不到」。
7. iPhone 经 `app.vibench.dev` 照常连上 live、照常使用。
8. dev 的 `vibench.localhost` 和 Storybook 照常可用。
9. `https://localhost:10443` 已经连不上。

## Tech Design

### 现状

- **live 的组成**（`process-compose.live.yaml`）：`live-server`（Server，127.0.0.1:4630）、`live-dispatcher`、`live-caddy`。Caddy 的配置是 `deploy/Caddyfile`：在 10443 上用自己的 CA 提供 HTTPS；`b119753` 又加了一个只给 Portless 用的回环 HTTP 站点 127.0.0.1:4638，两者共用片段 `(vibench)`。片段里的全部职责就是本计划要接手的需求清单（逐条对照见调研报告 `tmp/hosted-pwa-relay/work/hpr-static-research/report.md` 第 2 节）。
- **Server 的 HTTP 入口**：`apps/server/src/http/app.ts` 的 `createHttpApp()` 建 Hono app；`apps/server/src/runtime.ts` 里 `createAdaptorServer({ fetch: app.fetch })` 建 Node `http.Server`，`upgrade` 只认 `DISPATCHER_WS_PATH`，`server.listen(config.port, config.host)`。Server 现在不提供 Web 的静态文件（dev 由 Vite 提供，live 由 Caddy 提供）。
- **设备隧道**：`runtime.ts` 里 `createTunnelDispatch((request) => app.fetch(request), …)`；`apps/server/src/relay/ingress.ts` 的 `validateTunnelPath()` 只放行规范化后以 `/api/` 开头的路径，再直接调 `app.fetch`，不经过 Node 的 `http.Server`。请求是否来自隧道由进程内的 WeakMap 标记，不看请求头，所以 Caddy 删 `X-Vibench-Ingress` 已无作用（Server 不读这个头）。
- **cookie**：`apps/server/src/config.ts` 的 `VIBENCH_COOKIE_SECURE`（`auto|true|false`），live 设 `true`。`app.ts` 的 `isHttps` 只在 `auto` 时看 `x-forwarded-proto`。
- **部署脚本**：`deploy/live.ts`（`pnpm live …`）有健康检查 `waitHealthy`（现在请求 10443）、`logs/restart/stop/start` 的进程名白名单（含 `caddy`）、建 `.live/caddy` 目录、`VIBENCH_LIVE_HTTPS_PORT`/`VIBENCH_LIVE_HTTP_PORT` 端口变量；`deploy/live.sh` 是入口。`deploy/test/live.test.ts` 有一组起真实 Caddy 的用例。
- **Portless**：本机 0.15.8，代理只监听 127.0.0.1:1355 和 [::1]:1355。静态路由 `vibench-live → 4638` 已登记（`portless alias` 只能指向明文 HTTP 端口）；dev 的两条由 `process-compose.yaml` 的 `portless-routes` 登记。
- **依赖**：`@hono/node-server` 已在 `f71c750` 升到 2.1.6。

### 方案

Server 在配置了 Web 目录和端口时，另开一个只监听 127.0.0.1 的 HTTP 服务（下称「浏览器入口」），用 `sirv` 提供 `apps/web/dist`，把 `/api/*` 交给同一个 Hono app，其余返回 404。live 不再启动 Caddy，Portless 的 `vibench-live` 路由指向浏览器入口的端口 4638。Dispatcher 和 CLI 继续连 4630，不变。

关键决策：

| 决策 | 理由 | 否决的备选 |
|---|---|---|
| 用 `sirv`（3.0.x），两个实例：`/assets/` 一个，页面一个 | 自带 ETag 和 304；不设 `single` 时缺文件交给下一个处理器，设 `single` 时默认不对带扩展名的路径回落，正好满足「assets 缺失 404、页面回落 index.html」；`setHeaders` 可按路径定缓存头；依赖极小，无安全公告 | `@hono/node-server` 的 `serveStatic`：没有 ETag/304，`no-cache` 的页面和 `/sw.js` 每次都整份重传，近期有 3 条安全公告。pillarjs `serve-static`：能用，但没有优势 |
| 浏览器入口单独一个端口（4638），不和 4630 共用 | 这个端口只认 `/api/*` 和静态文件，Dispatcher/CLI 的路由在这里天然 404，和 Caddy 的行为一致，不用维护黑名单；隧道只拿到 `app.fetch`，结构上碰不到静态文件 | 4630 上直接挂静态中间件：改动略小，但内部路由要靠黑名单挡，Portless 路由也要改指 4630 |
| `VIBENCH_COOKIE_SECURE` 保持 `true` | 经 Portless 时浏览器看到的是 HTTPS，登录正常；后路用 Chrome（把 127.0.0.1 当作安全来源） | 改 `auto` 让 Safari 也能走后路：要区分请求来自 Portless 还是直连，做不干净（用户已选不做） |
| 浏览器入口不加 `X-Forwarded-Proto` | live 是 `true`，不读它 | — |
| 不压缩，访问日志一行文本 | 回环上压缩没有收益；日志沿用 Server 现有的日志方式，一行包含方法、路径、状态、用时，不记 Cookie 和 Authorization | Caddy 的 JSON 访问日志随 Caddy 一起去掉 |

### 数据变动

- **Server 配置**（`apps/server/src/config.ts`）新增两项，要么都设、要么都不设，只设一个时启动报错：
  - `VIBENCH_WEB_DIST`：Web 编译产物目录的绝对路径。启动时目录里必须有 `index.html`，否则报错退出。
  - `VIBENCH_WEB_PORT`：浏览器入口的端口，只绑 127.0.0.1。
- **live 的环境**（`process-compose.live.yaml`）：`live-server` 加 `VIBENCH_WEB_DIST=${VIBENCH_LIVE_CHECKOUT}/apps/web/dist`、`VIBENCH_WEB_PORT=${VIBENCH_LIVE_HTTP_PORT}`（4638）；去掉 `live-caddy` 和 `VIBENCH_LIVE_HTTPS_PORT`。
- `.live/caddy/`（Caddy 的证书和数据）不删，留给用户以后自己清理；文档里写一句。
- 不改数据库，不改 HTTP 接口，`API_VERSION` 不变。

### 逻辑变动

**Server（`apps/server`）**

- `pnpm add sirv`。
- 新文件 `src/http/web-entry.ts`：导出一个函数，参数是 dist 目录、Hono 的 `fetch` 和日志函数，返回 Node 的请求处理函数。处理顺序：
  1. 所有响应加 `X-Content-Type-Options: nosniff`、`Referrer-Policy: same-origin`，`X-Frame-Options: DENY` 只在响应没有时加（先核对 Server 的 `/api` 响应是否已带这些头，避免重复）。
  2. 响应结束时写一行访问日志。
  3. 路径以 `/api/` 开头：交给 `getRequestListener(fetch)`（`@hono/node-server`）。推送流 `/api/stream` 要逐条立即写出。
  4. `sirv(dist/assets 或带前缀判断)`：`maxAge: 31536000`、`immutable: true`、`etag: true`，不设 `single`；未命中时落到最后的 404，404 不带缓存头。
  5. `sirv(dist, { single: true, etag: true, setHeaders })`：`setHeaders` 统一写 `Cache-Control: no-cache`（`index.html`、`/sw.js` 和其他根目录文件）。
  6. 其余 404。
  - 实现中发现：页面回落会把 `/dispatcher/x`、`/agent/x` 这类没有扩展名的路径答成首页（200），所以 `web-entry.ts` 里仍有一条很短的内部路径前缀（`dispatcher`、`agent`、`cli`、`healthz`）直接 404，不是完全「天然」。
- `src/runtime.ts`：配置了两项时，用上面的处理函数再建一个 `http.Server`，`listen(webPort, '127.0.0.1')`；就绪日志写出地址；关闭流程里一并关掉（推送流是长连接，关闭时和 4630 一样处理）。不处理 `upgrade`。
- 隧道、Hono app、路由都不改。

**live 与部署**

- `process-compose.live.yaml`：删 `live-caddy`；`live-server` 加上面两个变量；把 `portless alias vibench-live "$VIBENCH_LIVE_HTTP_PORT" >/dev/null 2>&1 || true` 挪到 `live-server` 的启动命令里（幂等，失败不影响启动）；就绪检查和头部注释改成新端口。
- 删 `deploy/Caddyfile`。
- `deploy/live.ts`：`waitHealthy` 改为请求 `http://127.0.0.1:<VIBENCH_LIVE_HTTP_PORT>/api/auth/me` 期望 401（同时证明浏览器入口和 Server 都起来了）；进程名白名单去掉 `caddy`；不再建 `.live/caddy`；去掉 `VIBENCH_LIVE_HTTPS_PORT`；输出给用户的入口地址改成新域名和后路。`deploy/live.sh` 里有同样引用的一并改。
- `deploy/test/live.test.ts`：删起真实 Caddy 的那组用例和对 Caddyfile、`caddy` 进程的断言，改为断言 yaml 里的新变量和 `portless alias` 行；静态行为的断言移到 Server 的 `test/web-entry.test.ts`。

**文档**

- `kb/docs/deployment.md`：live 的组成表、两个本机入口那段（改成一个入口加后路）、「HTTPS 和 cookie」、日志表、故障排查（新域名打不开时查 Portless；后路用 Chrome，Safari 不行；`portless hosts sync`），以及「Caddy 不能被 Portless 取代」那句（已不成立）。
- 根 `AGENTS.md`「正式环境（live）」里 `Caddy https://localhost:10443` 的说法；模块表里 Server 一行加半句「live 时另开浏览器入口提供 Web」。
- `私有归档·2026-11-03-live-portless.md` 加一句「已被本计划取代」。
- 仓库里其他描述 live 现状、提到 10443 或 live Caddy 的文档一并改（私有会话归档 的历史记录不改）；`kb/plans/` 里的提到之处列给协调者。

### 实施步骤

- [x] 1. `@hono/node-server` 升到 2.1.6（`f71c750`）。
- [x] 2. Server 的浏览器入口：先写 `test/web-entry.test.ts` 的行为测试，再实现 `web-entry.ts`、配置和 `runtime.ts` 接入，`pnpm add sirv`。单独提交。
- [x] 3. live 去掉 Caddy 并更新文档：yaml、`deploy/live.ts`/`live.sh`、删 `deploy/Caddyfile`、`deploy/test/live.test.ts`、文档。和会话总结一个提交。
- [ ] 4. 发布与实机验收（用户批准后另派，和「Claude 运行方式」一起发布）：`pnpm live deploy --yes`，重发托管 Web（API 8），做验收 22 和本计划的验收标准；用户自行把 Portless 换到 443。

### 测试与验证

自动测试（`apps/server` 里 `pnpm exec vitest run test/web-entry.test.ts`，用临时 dist 目录）：

| PRD 验收 | 测试 |
|---|---|
| 2 登录 | 浏览器入口上 `GET /api/auth/me` 为 401，`POST` 登录接口能到达 Server（不必真登录成功，断言不是 404） |
| 3 实时刷新 | 经浏览器入口订阅 `/api/stream`，Server 发出一条事件后，在流结束前就收到 |
| 4 新版本 | `/`、`/some/page`、`/sw.js` 带 `Cache-Control: no-cache` 和 ETag，带 `If-None-Match` 再请求得 304；`/assets/x.js` 带 `immutable`；`/assets/缺失.js` 是 404、不回落、不带缓存头；`/manifest.webmanifest` 的类型是 `application/manifest+json` |
| 6 内部接口 | 浏览器入口上 `/dispatcher/x`、`/agent/x`、`/cli/x`、`/healthz` 都是 404 |
| 7 iPhone 不受影响 | 隧道请求 `/index.html` 仍被 `validateTunnelPath` 拒绝；设了 dist 时 4630 上 `GET /` 仍是 404 |
| 8 dev 不受影响 | 两项都不设时不开第二个端口；只设一项时启动报错 |
| — | 三个安全头都在；浏览器入口只监听 127.0.0.1 |

收尾：`apps/server` 里 `pnpm test`，根目录 `pnpm typecheck`，`node --test deploy/test/live.test.ts`。

可选的本机冒烟（步骤 2 或 3 之后）：用临时数据目录和非 live 端口起一个 Server，`VIBENCH_WEB_PORT=4638`，`curl -s https://vibench-live.localhost:1355/api/auth/me` 为 401、首页是 HTML；用完关掉。

发布后实机（步骤 4）：验收标准 1–9 逐条在 Chrome 和 Safari 里做；5 先停 Portless 代理（`portless proxy stop`，做完再 `portless proxy start`，会短暂影响 dev 的域名）；7 在 iPhone 上打开一次托管 App；4 看发布前后的构建号。

### 风险与待定

- **Chrome 在 `http://127.0.0.1` 上保存安全 cookie**：依据是浏览器把回环地址当作安全来源，没取到 Chrome 官方原文，发布后实测（验收 5）。不行的话后路只能改成 `localhost:4638` 或另想办法，再回来改 PRD。
- **Portless 转发推送流是否攒包**：dev 的推送流每天都经过 Portless，预计没问题，发布后看验收 3。
- **sirv 启动时缓存文件列表**：dist 重新编译后要重启 Server 才生效。`pnpm live deploy` 本来就是先停后启，不受影响；手动重编译 live 的 Web 时要记得重启 Server，写进 deployment.md。
- **重启后 Portless 不一定在**：已解决（2026-11-04）。用户把 Portless 改成 root 的 LaunchDaemon `local.portless.proxy-443`（RunAtLoad、KeepAlive），开机自启，不依赖 dev 的 process-compose。
- **把 Portless 换到 443**：影响这台 Mac 上所有 Portless 项目的地址，由用户决定时机。
- **下一次发布带上「Claude 运行方式」**：API 8，必须同时重发托管 Web，否则 iPhone 上的托管 App 停用。
