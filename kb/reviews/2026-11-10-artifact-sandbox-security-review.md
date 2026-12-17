---
created: 2026-11-10
tags:
  - security-review
  - artifact-pages
  - sandbox
  - hosted-web
---

## 协调者摘要（dsap-c-sec）

- 已完成 C 期独立安全核对，审阅提交 `bb937b87`、`47e2a463`；未发现高、中风险问题，凭据、隧道调用与消息隔离边界通过本次核对。
- SEC-C01｜低｜`apps/web/build/web-build.ts:138`、`apps/e2e/src/hosted/sandbox-pages.ts:224`：WebKit 的外站 preconnect 绕过预期的零连接约束，实测建立 TCP/TLS、无 HTTP；需另记残余风险。
- SEC-C02｜建议｜`deploy/hosted/remote.py:253`、`:293`：探活不核对 Referrer-Policy，缺失或放宽该头仍通过；当前 role 和 HTML 另有保护。
- SEC-C03｜建议｜`apps/e2e/test/hosted-sandbox.test.ts:184`、`:211`：主机 fetch 主要断言 JS 失败，缺主机收端请求计数；建议补充零送达证据。
- 自行验证：两引擎 × 7 场景；定向逻辑测试 3 文件、88 项通过；发布探活 8 变体；预连接额外重复 2 轮、关 DNS 预取头 1 轮、HTTPS 1 轮。
- 证据：`tmp/2026-11-10-design-session-artifact-pages/dsap-c-sec/`；所有浏览器和临时服务均已关闭，没有启动 dev、stack、真实 Agent 或修改线上。
- 未验证：真实 iPhone/PWA、生产 DNS/Caddy 已部署状态、DNS 侧发包、浏览器进程隔离；本次使用 Playwright Chromium 153.0.8010.12、WebKit 26.6。
- 交协调者：登记 SEC-C01，决定是否接受该新出口；SEC-C02/03 交开发补强。用户已接受的 STUN 与 WebKit 后退不重复报，也未发现其影响扩大。
- 交付仅本报告及 tmp 证据；不改产品代码、不提交。按现有威胁边界可继续 C 期验收，不应再将沙箱描述为绝对无外站连接。

## 范围与结论的前提

依据 [任务文件](../../tmp/2026-11-10-design-session-artifact-pages/tasks/dsap-c-sec.md)、[计划](../plans/2026-11-10-design-session-artifact-pages.md) 及 dsap-c0/c1/c2 总结，核对不可信 HTML 在托管 Web 中运行时的隔离，以及相应构建、发布与测试边界。旧安全报告的“不跑脚本、不加载外部资源”已被 C 期明确更改，不能继续作为本功能的安全说明。

攻击者可以控制产物全部 HTML/JS/CSS，也可控制一个外部站点；不假设其已控制托管 Web、静态壳、构建发布链或浏览器引擎。白名单 CDN 及 `unsafe-eval` 是用户已批准的取舍。本报告不重开这些决定，不把白名单资源请求自身带查询参数当成新的白名单绕过。

生产隔离成立的部署前提是：`artifact.vibench.dev` 只提供构建中的两个静态壳文件，所有响应发送规定 CSP；app 端使用匹配的 sandbox origin。仓库内 Caddy role 是提案 patch，本次核对它与构建/探活的一致性，没有操作或证明线上已经采用该 role。

## 1. 登录、配对、Noise、存储与主机接口

**结论：未发现产物脚本能取得上述秘密、调用隧道或诱使 app 任意请求的路径。**

- `apps/web/sandbox/frame.ts:19` 只接受受信 app 父窗口的 render；内页创建为 `sandbox="allow-scripts"` 的 srcdoc，未给 `allow-same-origin`。内页是 opaque origin，不能读 app、壳或自己的常规 origin 存储。外层 `allow-scripts allow-same-origin` 仅给跨源的受信静态壳，不给产物。
- `apps/web/src/lib/tunnel/preview.ts:245` 的 `acquireDocument` 通过原有 loader 读取受大小限制的 HTML 文本，再交给沙箱。`apps/web/src/app/runtime.ts:203` 将 loader 接到当前版本的隧道 fetch。沙箱消息只有握手/渲染，没有让产物提交 URL、HTTP 方法或 RPC 的入口；没有在 app DOM 中执行产物。
- `apps/web/src/lib/tunnel/store.ts:5` 的配对/登录存储属于 app origin；Noise 运行状态留在 app 上下文；`apps/web/src/lib/tunnel/cookies.ts:31` 的主机 cookie 保存在 jar，拒绝 Domain，不写成父域浏览器 cookie。same-site 不会令这些 JS 对象或 IDB 跨 origin 可读。
- 独立原型在 app 中放置合成 localStorage/IDB 标记，经真实壳和真实 `SandboxView` 打开攻击产物。两个引擎均未读出 parent/top 文档、位置、存储或 app 全局标记，内页 origin 为 `null`。WebKit 的 cookie getter 可返回空字符串，这不代表读到了 app cookie。脚本的网络调用失败，外站 HTTP/upgrade 收端无请求。
- 嵌套 srcdoc 仍继承限制；补测 app、壳、CDN、blob、data Worker，两个引擎均未运行 worker 代码。WebKit `new Worker()` 或 Chromium `new WebSocket()` 的构造返回不能当成连接/执行成功，补测包含异步失败与收端计数。

未放宽的旧 HTML fallback 仍是无脚本沙箱；SVG 路径也未因 C 期获得脚本权限。CSP 通过响应头继承到 srcdoc，产物自己的 meta CSP 只能继续收紧，不能放宽响应头策略。

## 2. 消息的来源、版本、一次性与竞态

**结论：未发现伪造、重放、多个框串话或导航竞态可以泄露 HTML/凭据或触发额外渲染。**

- 壳 `apps/web/sandbox/frame.ts:19–34` 同时核对固定 `APP_ORIGIN`、`event.source === window.parent`、协议版本、消息类型和 HTML 字符串。先设置 `rendered` 再插入内框；后续 render 全部忽略。ready/rendered 都用固定 app origin 发给 parent。
- app `apps/web/src/lib/page-sandbox.ts:115–147` 同时核对配置的 sandbox origin、当前 iframe WindowProxy、版本及 opening/ready/rendered 状态；文档与发送都仅一次。内页发出的伪 ready/rendered 因 `origin === "null"` 且 source 不符被拒。
- `apps/web/src/features/files/hosted-files.tsx:132–200` 在 layout effect 中先装 listener，发送明确指定 sandbox origin，卸载关闭旧 view 并移除监听；重试重建框。`FileViewer.tsx:434` 的 `key={url}` 在换文件时重建内容。
- 原型验证了内页伪造消息、重复 render、两个并存 view 各拿自己的 HTML、壳在握手前尝试换到外站。替换导航被 app CSP 阻止；即使 WindowProxy 随导航保留，来源核对和 `postMessage` 的精确 targetOrigin 仍阻止将 HTML 送到外站。这个结果没有假装覆盖“沙箱静态源已失陷”的场景。

当前只承载固定受信壳，增加 nonce 不是本次发现所需的修复。若以后沙箱源提供用户上传文件、重定向或可变 HTML，这个前提变化，必须重审同源攻击文档和握手替换。

## 3. CSP、响应头与外部资源

**结论：app 的脚本策略未放宽，沙箱的资源授权符合决定表；发现一条新的低风险连接出口 SEC-C01。**

`apps/web/build/web-build.ts:98–113` 的 app `script-src` 仍只有 self，既无 unsafe-inline 脚本也无 unsafe-eval；新增的只是指定 sandbox origin 的 frame-src。沙箱 `:138–151` 才允许内联脚本、eval、规定 CDN 脚本、Google Fonts 样式与字体，以及 data/blob 图片媒体。`connect-src/object-src/base-uri/form-action` 均为 none；未列的 frame/worker 受 fallback 与浏览器限制，不因省略独立 directive 自动开放。本次嵌套框、外站导航及 worker 补测未发现绕过。

`script-src 'self'` 供壳加载 frame.js；内页即使请求这份公开脚本，仍不获得壳 origin 或 app 权限。srcdoc 内白名单 CDN 脚本也在 opaque origin 中执行。

Caddy patch 中 app 禁止公开 `/sandbox/*`；sandbox 站只允许 `/frame.html`、`/frame.js`，其余 404。sandbox 响应统一 CSP、nosniff、no-referrer、no-cache，`frame-ancestors` 仅 app origin。没有 X-Frame-Options 是为了允许这个跨源嵌入，现有 frame-ancestors 承担准入。HTML 中的 no-referrer meta 与外框的 referrerPolicy 另有防护；CSP 的 frame-ancestors 必须靠响应头，不能靠 meta 替代。

no-cache 对这里只有公开静态壳的缓存策略足够：产物 HTML 经 postMessage 到 srcdoc，不成为静态站响应或共享缓存条目。旧壳/新 app 的不兼容协议明确失败，不会据此放松来源核对。

### SEC-C01｜低：WebKit 可向任意外站做 TCP/TLS 预连接

- **位置**：`apps/web/build/web-build.ts:138–151` 的策略边界；测试盲区在 `apps/e2e/src/hosted/sandbox-pages.ts:224–234`（只记 HTTP 和 upgrade）。
- **利用条件**：用户在 WebKit 打开含攻击 JS 的产物。攻击者控制一个外部地址即可，无需访问 app 状态。
- **复现链**：真实构建的壳、真实 `SandboxView` 与两份 CSP → 内层 srcdoc 执行 `document.head.append(Object.assign(document.createElement('link'), {rel:'preconnect', href: outsideOrigin}))` → 外站 server 的 `connection`/`secureConnection` 记录连接 → HTTP handler 与 upgrade handler 始终未收到请求。HTTPS 版本 app/sandbox 均为本机 HTTPS，外站为另一 HTTPS origin；自签证书仅在测试 context 忽略验证，没有修改系统信任。
- **实测**：各轮在产物渲染后观察 2.5 秒。主跑及两次独立重复里，Chromium 每轮 TCP 0、HTTP 0；WebKit 每轮 TCP 1、HTTP 0。加 `X-DNS-Prefetch-Control: off` 后 WebKit 仍为 TCP 1。HTTPS 补验 WebKit TCP 1、TLS 1、HTTP 0；Chromium 三项均 0。证据为 `results*.json`、`repeat-*.log`、`dns-off.log`、`https.log`。
- **影响与定级**：外站可观察查看时间和用户出口 IP；没有发现 app 凭据读取、HTTP/WS 送达或主机 API 调用。用目标选择或攻击者域名编码产物自身信息属于合理推断，本次没有 DNS/SNI 外传取证。它与已接受的 STUN 是不同机制，应单独登记，故定低风险。
- **建议**：协调者把预连接加入残余网络出口说明；e2e 增加 preconnect 并监听 TCP，HTTPS 监听 TLS，不再用“HTTP 零请求”推导“完全无对外连接”。`X-DNS-Prefetch-Control: off` 不是本次可用修复，静态剥离 link 也挡不住 JS 重建。若要求浏览器里绝对零外连，现有任意脚本方案不能据这些测试作出承诺，需改变运行容器或限制脚本能力。

[HTML 标准的 preconnect 定义](https://html.spec.whatwg.org/multipage/links.html#link-type-preconnect) 本身是取得连接的提示，连接不必伴随一次资源 fetch；因此 page request 事件和 HTTP 收端计数都不足以覆盖它。这里的实际放行结论来自上述 WebKit 实测，不把 Chromium 的阻止行为外推到所有浏览器。

白名单资源请求还可以带查询参数：两个引擎的路由截获补测均看到准许 CDN 的脚本请求可携带产物自己拼的内容。它是已批准外部脚本加载的固有能力，不是新发现，也没有获得 app 秘密。安全文案应区分“保护 app 的数据和能力”与“不让产物自己的内容发往任何外部服务”。

## 4. 构建、发布与 service worker

**结论：策略与文件可由探活核对，SW 未跨源承接沙箱内容；有一项响应头核验建议 SEC-C02。**

- `packages/connection/src/artifact-page.ts:31–41` 是 TS 资源白名单来源，build 的 CSP 与页面规范引用它。`apps/web/build/sandbox-shell.ts` 仅编译壳，以 JSON 字符串注入 app origin，输出固定两文件，不带 app runtime。
- `web-build.ts:328–358` 记录 sandbox origin、sandboxCsp 和文件哈希，同时从 SW 外壳清单排除 sandbox 目录。origin 配置拒绝与 app 同源、非 HTTPS（loopback 例外）、用户信息、路径、query 和 hash。
- `deploy/hosted/proposal/artifact-sandbox-deploy-repo.patch` 的 Caddy CSP 是固定文本副本，**不是 Caddy 在运行时读取 build.json**；本次比对两者一致。后续改白名单必须同步 role。`remote.py:104–147` 校验 manifest 与文件；`:253–306` 对实际响应逐字核对 CSP、缓存、nosniff，以及状态、MIME、文件哈希。role 未同步会使带 sandbox 的构建探活失败，切换后的失败会回滚 current。
- 独立 mutation 测试调用真实 `probe_sandbox`，基准通过，CSP、nosniff、cache、bytes、MIME 五种错误均被拒绝；它验证探活函数，不替代真实 Caddy 部署演练。
- `apps/web/sw/shell.ts:155–166` 对非 app origin 返回 undefined，只有 app 的外壳/资源路径参与缓存；`sw/sw.ts:80–87` 的下载处理也只接同源路径。即便 app 控制了发起请求的页面，当前 handler 不为沙箱跨源请求 respondWith。sandbox 没有 sw.js 路由，opaque 内页也无注册权限，未发现把产物缓存到 app 外壳的路径。

### SEC-C02｜建议：沙箱探活遗漏 Referrer-Policy

- **位置**：`deploy/hosted/remote.py:253–259` 的 `expect_headers`，由 `:293–306` 的 `probe_sandbox` 使用。
- **触发条件**：role 更新/漂移后 Referrer-Policy 缺失或变为 unsafe-url；其他检查项正确。
- **证据**：`probe-check.py` 将该头分别移除、改为 unsafe-url，两项仍被真实探活函数接受，见 `probe-results.json`。CSP 等五类错误均被拒，排除假 probe 无效。
- **影响**：当前 patch 已发送正确头，壳还含 no-referrer meta、外框显式 no-referrer；未据此证明当前页面发生 referrer 泄露，故列建议。
- **建议**：`probe_sandbox` 对成功与 404 响应均核对 `Referrer-Policy: no-referrer`，给缺失及错误值各加回归测试。发布验收继续核对实站响应，不只比文件。

## 5. 同站点子域名的取舍

**结论：对本次要求的 JS 数据和能力隔离足够，same-site 没有在当前实现里额外授予 app 存储或隧道权限；不构成浏览器进程隔离保证。**

`app.vibench.dev` 与 `artifact.vibench.dev` 不同 origin；内层产物更是 opaque origin。document.domain、parent/top DOM 和 IDB 不会因两者属于同 site 而开放，实测的 document.domain 设置也未解除限制。存储分区机制不是本实现安全所依赖的唯一保护，分区内仍有 origin 隔离。

同站点需要保留的约束：不要在 `.vibench.dev` 种敏感 Domain cookie，也不要将沙箱源当成 app 授权来源；不要依赖 SameSite cookie 单独防护兄弟子域。当前隧道 cookie jar 并不是这种浏览器父域 cookie，沙箱站也没有业务接口或 app 登录处理，因此未发现现存利用链。

[Chromium 的 Site Isolation 说明](https://www.chromium.org/developers/design-documents/site-isolation/) 按 scheme 与可注册域划分 site，子域、端口不等同于独立 site；不能承诺 app 与 artifact 各占一个隔离进程。改成独立可注册域可增强这一层防御，但不是当前 JS 同源规则失效的修复。本次没有检查进程分配，也不对引擎漏洞、推测执行或 CPU/内存耗尽作保证；未运行破坏性死循环。用户已批准的子域决定可以保留。

## 6. 恶意页面清单与补测建议

**结论：现有清单覆盖主要 DOM/存储/网络/导航/消息攻击；需补连接级观察和主机收端证据。**

`apps/e2e/src/hosted/sandbox-pages.ts:116–184` 已包含 parent/top、内页存储、fetch/XHR/WS/EventSource/beacon、图片/脚本/样式/prefetch/iframe、导航/表单/弹窗/下载和消息伪造。此次额外用真实生产壳补测嵌套 srcdoc、worker 异步结果、多个 view 和握手前导航，未找到新的权限穿透。

### SEC-C03｜建议：主机 fetch 的失败断言不能独自证明没有副作用

- **位置**：`apps/e2e/test/hosted-sandbox.test.ts:184–197` 断言 `fetch host` 失败，`:211–213` 的收端计数覆盖 outside、app 和 sandbox，未同样核对真实主机 HTTP 收端。
- **触发条件**：未来 CSP 或运行环境退化，请求已发到主机，但因 CORS 等原因 JS 仅得到 TypeError。测试仍可能满足“失败”的断言。
- **影响**：这是一处回归检测盲区，不是本次证明的绕过；当前 `connect-src 'none'` 和 origin/消息隔离未发现可将请求送入隧道的路径。
- **建议**：测试侧加主机 HTTP 代理/服务收端计数，证明没有到达目标路径；包含 no-cors POST、beacon 等不需要读取响应的形态。可用测试专属观测点，不需要扩张生产业务接口或记录敏感正文。

建议新增清单按优先级为：

1. SEC-C01 的 preconnect + TCP/TLS 收端计数；DNS 预取用独立 DNS 取证，不能由 HTTP 为零推断。
2. SEC-C03 的主机收端零请求，与 app/outside/sandbox 现有计数并列。
3. 两个同时打开的 view、同源但 source 不同的 frame、握手前导航和旧 frame 重放；断言每份 HTML 仅送一次且不串框。
4. 嵌套 srcdoc、Worker 的 app/sandbox/CDN/blob/data URL，并等待异步 error/message；不能只看构造是否抛错。

## 自行运行的验证与证据

证据根目录：`tmp/2026-11-10-design-session-artifact-pages/dsap-c-sec/`。临时 app 只含合成标记，不使用真实登录或 Noise 密钥。主脚本调用生产 `writeSandboxShell`、两份 CSP 生成函数和 `SandboxView`，通过 loopback 同站不同 origin 运行；未把简化的自写消息校验当成产品实现来验。

| 验证 | 结果 | 脚本/证据 |
| --- | --- | --- |
| Chromium/WebKit × isolation、preconnect、cdn、nested、multiple、race、workers | 14 场景完成；预连接结果见 SEC-C01，CDN 带查询为批准能力，其余边界未穿透 | `run-security.ts`、`app.ts`、`results.json`、`browser-run.log` |
| 预连接独立重复 2 轮 | 每轮 WebKit TCP 1/HTTP 0，Chromium 0/0 | `recheck.sh`、`results-repeat-1.json`、`results-repeat-2.json` |
| X-DNS-Prefetch-Control: off | 未阻止 WebKit TCP 预连接 | `results-dns-off.json`、`dns-off.log` |
| HTTPS 预连接 | WebKit TCP 1/TLS 1/HTTP 0；Chromium 0/0/0 | `check-https.sh`、`results-https.json`、`https.log` |
| 真实 probe_sandbox 的 8 个响应变体 | 基准通过，5 错误拒绝，2 referrer 错误仍通过 | `probe-check.py`、`probe-results.json`、`probe-check.log` |
| `apps/web`：`pnpm test:logic test/page-sandbox.test.ts test/artifact-preview.test.ts test/web-build.test.ts` | 3 文件、88 测试通过 | `logic-tests.log` |

原型主跑命令为 `mise exec -- node tmp/2026-11-10-design-session-artifact-pages/dsap-c-sec/run-security.ts`；探活脚本用 `uv run --no-project` 运行。两份复验 shell 脚本可重跑对应场景。C1/C2 总结已有构建/e2e/发布测试记录，本次按审阅任务规则未重跑全量，也不将其记为自己执行。

没有截图验收或改变 UI，不额外产生截图。所有自起 browser/server 均在 finally 关闭；未建立 agent-browser 会话、启动模拟器或改变 Safari/Chrome/系统设置。

## 未验证与交接

- 真实 iPhone Safari、添加到主屏幕后的 PWA、实际跨子域生产部署仍交 C 期验收。Playwright WebKit 的实测不等于已经跑过用户手机；低风险预连接应在手机侧保留验证项。
- 没有线上 DNS、TLS/Caddy role 应用状态的取证。上线仍需先落实独立 sandbox 站、app 禁止暴露 sandbox 文件，再以发布探活与实站响应核对。没有执行 VPS/DNS/Caddy 或 live 操作。
- 没有可控权威 DNS 接收端；DNS 预取尝试未得到充分发包证据，不能写成“已复现 DNS 外传”，也不能承诺没有。
- 已接受的 STUN 发包、WebKit `history.back()` 后退不作为本次新发现。未发现它们扩大到读取 app 数据或隧道执行。
- 协调者维护计划、known-issues、next-up；本报告不直接改这些共享文件。请把 SEC-C01 的新残余出口写入风险说明并作处置决定；SEC-C02/03 可交原开发补测试和探活。没有高、中风险返工阻断。
