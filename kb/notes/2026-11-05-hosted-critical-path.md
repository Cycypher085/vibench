---
created: 2026-11-05
tags:
  - hosted
  - web
  - performance
  - bundle-analysis
---

# 托管 Web：已配对冷启动的加载路径

对应 [分析 brief](../plans/2026-11-05-hosted-critical-path-analysis.md) 和 KI-101。只做源码、构建和隔离浏览器分析，没有改产品代码、部署或操作真实配对。

最值得先处理的代码依赖是首页对 `IssueColumn` 的引用：只为复用一个结束确认组件，却把 Issue 栏、产物预览等带进首页。临时构建拆开后，首页启动所需 JS 从 **364,765 B 降到 314,140 B gzip，少 49.4 KiB、8 个模块请求**。另一方面，两个看起来很可疑的大块绝大部分是共享基础设施：不能把 `pairing-browser` 的 53.6 KiB 和 `DisconnectSheet` 的 102.0 KiB 全算成可以延后的代码。

体验上应先补 HTML 加载文字，再拆上述依赖，并把首页代码的下载提前到连接、认证期间。静态站线路或部署地域仍需单独判断：减少几十 KiB 不能保证解决丢包连接卡几分钟的问题。

## 1. 分析口径与复现

- 源码基线：`50a63ad93d84e9f92b20e0e13a738d58c784b629`，不是 brief 中的线上 `5ccb3769`。本轮没有下载线上产物，因此下文数字不冒充那次 iPhone 记录的精确复算。
- Node `v24.18.0`，Vite `8.3.1`，实际打包器是 Rolldown `1.2.11`；配置中没有 `manualChunks`。这里沿用「代码块」叫法，不把它误认为文件名对应的单个源模块。
- **原始大小**指磁盘上最终的、已经压缩命名过的 JS/CSS 文件长度，不是开发源码长度。gzip 用 Node `gzipSync` 默认 level 6；Brotli 用 `brotliCompressSync` 默认 quality 11；每个响应独立压缩后相加。下文 KiB = 1,024 B。线上压缩等级、响应头和 TLS 开销没有测量，Brotli 数字只是本地对照。
- WOFF2 已压缩，汇总传输量时直接用文件长度，不再叠一层 gzip。字体不作为可交互的先决条件。
- 路径假设：打开 `/`，IndexedDB 有完整配对、没有遗留断开标记，主机可连、版本相同、已保存登录仍有效。只有配对但登录过期会转登录页；通知入口、Issue 深链接不是本文的首页路径。
- 产物、脚本全部在根目录 `tmp/bundle-analysis/`，没有写 `apps/web/dist-hosted/`。临时变体只用构建插件在内存中变换源码，以及在 tmp 中生成一个提取组件；没有更改 `apps/`、`packages/` 或依赖文件。

复现主命令：

```bash
sh tmp/bundle-analysis/run.sh
mise exec -- node tmp/bundle-analysis/verify.mjs
```

主要文件：

| 路径（都在 `tmp/bundle-analysis/`） | 内容 |
|---|---|
| `build.mjs` | 生产配置的独立构建；记录每个 chunk 的 imports、dynamicImports、模块 ID 和 renderedLength；构建后重新读取磁盘文件计算大小 |
| `report.mjs` | 从入口、hosted-app、HomePage 分别遍历静态依赖闭包，去重并分轮；列出 gzip 超过 20 KB 的全部 JS 块及其模块 |
| `compare.mjs`、`metrics.mjs` | 输出逐文件大小、变体净收益和依赖占比 |
| `verify.mjs` | 核对九组构建的固定源码、JS 总大小和模块数，以及已保存的浏览器文件集合与提取变体首页记录 |
| `baseline/`、`baseline.json`、`baseline-report.json` | 基线产物、完整模块清单、分轮明细；其他变体同名目录及 JSON |
| `comparison.txt`、`metrics.txt` | 下文表格的原始数值 |
| `browser-server.ts` | 本机静态站与合成主机，复用测试中的真实 Noise responder，只提供空首页数据 |
| `browser-read.js`、`baseline.har`、`browser-resources.json`、`evidence.mjs`、`evidence.txt` | 浏览器请求、字体、WebSocket 时点，以及与静态闭包的核对 |
| `home-extract-browser-resources.json` | 拆 EndConfirm 变体也能到空首页的浏览器记录 |

`build.mjs` 的 load hook 固定从上述 commit 读取 Web、connection、noise 的源文件，避免共享工作区内其他 agent 的并行改动污染 JS 结果；配置文件、已安装依赖和 Tailwind 扫描环境仍来自当前工作区。锁定源码后额外构建的 `baseline-pinned` 与最初基线的文件名、大小一致。日后配置或依赖变化时，应先恢复同一基线的构建环境再比较，不能只换源码就保证相同产物。

浏览器复现：运行 `mise exec -- node tmp/bundle-analysis/browser-server.ts baseline`，从 `browser-url.txt` 读取打印出的随机端口；用独立 agent-browser session 打开 `/seed`，等 `seeded`，开启 HAR，再打开 `/`，等「没有在等你的」。用 `eval --stdin < tmp/bundle-analysis/browser-read.js` 导出资源记录，用 `evidence.mjs` 核对。结束时关闭该 browser session，并停止自己启动的 server。重新复现须重新保存 HAR 和 resources，脚本不会替你连接真实中转。

浏览器环境是 Chromium、本机无压缩 HTTP、`Cache-Control: no-store`，测试脚本把 WebSocket 改接本机合成主机；生产 CSP 保留。它验证**触发关系和文件集合**，不用于推算 iPhone、跨境线路或 h2 丢包时的毫秒数。基线与提取变体均到达空首页，没有未捕获 JS 异常；没有做真实 iPhone 验收或完整交互回归，也没有截图。

## 2. 从打开到首页交互，实际经过什么

```text
HTML → 入口及共享依赖、CSS
              ↓ 执行 main，补断开、读 IndexedDB
         hosted-app 及静态依赖
              ↓ 全部加载并求值后 mountHostedApp
         connection.start + startRuntime
              ├─ 注册 sw.js；ConnectionGate 首次渲染 → 按需字体
              └─ WebSocket → 中转准入 → Noise/加密版本发现
                                      ↓ ConnectionGate 放行业务页面
                                  AppLayout → /api/auth/me
                                      ↓ 有登录数据才渲染 Outlet
                                  HomePage lazy + 静态依赖
                                      ↓ 页面渲染、查询启动
                                  workbench / projects / devices → 各区可用
```

这里有 **3 轮模块下载**，HTML 是之前的一次文档获取。字体是 CSS/实际字形驱动的旁路；连接和业务数据还构成另外的串行等待，不能把「3 轮代码」说成只有 3 个网络 RTT。

### 第 0 轮：HTML、主题和样式

HTML 直接声明入口 `<script type="module">`、3 条 `modulepreload` 和 CSS；主题脚本是外置的经典同步脚本，在 head 内。浏览器预扫描能提前发现后续资源，但主题脚本仍会阻塞 HTML 解析，CSS 也参与首帧条件。

| 文件 | 原始 B | gzip B | Brotli B | 触发与作用 |
|---|---:|---:|---:|---|
| `index.html` | 1,664 | 692 | 510 | 导航；`#root` 为空 |
| `assets/theme-EzRa5CZG.js` | 739 | 436 | 337 | head 的同步脚本，首帧主题 |
| `assets/index-B6yu7pJc.css` | 95,117 | 16,695 | 13,798 | HTML stylesheet；包含字体声明 |

### 第 1 轮：托管入口，4 个模块

| 文件（assets/） | 原始 KiB | gzip KiB | Brotli KiB |
|---|---:|---:|---:|
| `index-CQGclOz0.js` | 262.25 | 82.43 | 71.21 |
| `dist-e5_aO9X-.js` | 35.36 | 14.23 | 12.41 |
| `preload-helper-C8Tqvh8k.js` | 24.13 | 9.24 | 8.25 |
| `connection-notice-BsCI2n9r.js` | 20.14 | 7.40 | 6.32 |
| **合计** | **341.88** | **113.29** | **98.19** |

后三项既是入口的静态 import，又被 HTML 的 modulepreload 提前发现，不是先取入口再等它们。都完成后执行 `hosted/main.tsx`：清掉地址里的配对信封，`finishPendingDisconnect`，然后 `PairingStore.read()`。正常存储读取不发网络请求。

这四个名字同样不是纯供应商块：`dist` 中有 React 和 `cn` 的 class 合并引擎；`preload-helper` 中还有 Button、signals、Radix Slot、React DOM 的公共部分、推送支持判断和通知意图；`connection-notice` 中还有 API client、版本常量、passkey 转换等。完整来源见 JSON。

### 第 2 轮：读到 paired 后，3 个新模块

触发点是 `mountApp()` 中的 `import('@/app/hosted-app.tsx')`。构建出的 Vite helper 同时插入本块及其传递依赖的 modulepreload；已下载的第一轮依赖和 CSS 被复用。

| 文件（assets/） | 原始 KiB | gzip KiB | Brotli KiB |
|---|---:|---:|---:|
| `hosted-app-BGMXKB7U.js` | 38.36 | 13.06 | 11.16 |
| `pairing-browser-CZnn6HEg.js` | 173.69 | 53.59 | 46.70 |
| `DisconnectSheet-DEaenzxV.js` | 317.83 | 102.01 | 88.19 |
| **合计** | **529.88** | **168.67** | **146.04** |

helper 对 JS preload 本身不逐个等待 load；真正的动态 import 仍要等静态依赖加载并求值完成。不是先下载完 hosted-app 再一个一个取后两块，但后两块任何一块卡住，`mountHostedApp` 都不会执行。

`hosted-app` 的静态图包含 `router.tsx → routes.tsx → AppLayout`，还直接包含 LoginPage、ProjectsPage；HomePage 才是 lazy。它也静态引入 `browserPairing`。全部就绪后才创建 `TunnelConnection`，先 `connection.start()`，再 `startRuntime()`，最后 `root.render()`。连接会再次从存储读配对，再开 WebSocket。

**白屏的代码原因**：已配对分支在等待上述 import 时没有调用 `shell()`；因此从入口下载、执行、读存储到第二轮完成，`#root` 一直空。ConnectionGate 的「正在加载…」和三秒后的「正在连接」都在此后才可能出现，覆盖不到下载卡住的阶段。

### 连接与认证：在第 3 轮代码之前

WebSocket 经过中转设备准入、Noise NK、加密版本发现。托管连接的 `/api/version` 由这次 discovery 在本地合成 Response，不另外向静态站或主机发一次版本 HTTP 请求。版本通过后 ConnectionGate 显示 RouterProvider，AppLayout 调 `useMe()`；`me` 未返回时没有 Outlet，因此 HomePage 的 lazy 此时还没有触发。

`/api/auth/me` 成功后才会挂载 Outlet；推送 stream 同时由 AppLayout 的 effect 启动，ClaudeGuardBanner 也会请求 devices。HomePage 挂载后请求 workbench、projects、devices；devices 用同一个 QueryClient/key，可复用顶栏已在进行或刚完成的查询。三个区分别展示骨架、结果或错误，不必等全部返回才有任何交互。

这几次业务读取都在加密 WebSocket 内，不是额外从 `app.vibench.dev` 下载的 HTTP 文件。已配对也不代表已认证：401 时改走登录页，就没有本文的首页第三轮。

### 第 3 轮：HomePage lazy，22 个新模块

Vite 在 lazy import 触发时一次预加载这组传递依赖，并非 22 轮请求。

| 文件（assets/） | 原始 KiB | gzip KiB | Brotli KiB |
|---|---:|---:|---:|
| `HomePage-B4R6YvH3.js` | 17.03 | 5.07 | 4.43 |
| `IssueColumn-Nwc6rxe8.js` | 102.58 | 29.08 | 24.12 |
| `use-session-title-D_HzdWUl.js` | 34.44 | 10.73 | 9.49 |
| `file-search-S9s955Im.js` | 0.67 | 0.39 | 0.36 |
| `ArtifactViewer-Dne99Iw6.js` | 17.25 | 5.58 | 4.87 |
| `use-reload-draft-DET-5gv-.js` | 9.62 | 3.73 | 3.17 |
| `desk-notice-B_cPF4A3.js` | 4.40 | 2.14 | 1.81 |
| `x-BJkpnJmw.js` | 0.19 | 0.17 | 0.16 |
| `devices-jdkDsJBC.js` | 3.21 | 1.74 | 1.47 |
| `mutation-keys-jcQNp9UQ.js` | 4.57 | 2.35 | 1.96 |
| `AgentPicker-BwWpmmhG.js` | 8.79 | 3.47 | 2.94 |
| `agent-picker-CZHTBg4p.js` | 1.13 | 0.57 | 0.50 |
| `git-branch-CGm3KMZ7.js` | 0.26 | 0.21 | 0.18 |
| `git-merge-BQZZ4P2x.js` | 0.26 | 0.21 | 0.18 |
| `pencil-BBwLc4h6.js` | 0.31 | 0.24 | 0.22 |
| `rotate-ccw-5GBCPCZp.js` | 0.23 | 0.20 | 0.17 |
| `AttachmentStrip-ClZAdC0d.js` | 8.32 | 3.51 | 3.13 |
| `trash-BnxqjtoQ.js` | 0.38 | 0.25 | 0.23 |
| `issue-state-DxWbr19D.js` | 2.04 | 0.97 | 0.79 |
| `worktree-U6TjFxa9.js` | 2.30 | 1.08 | 0.89 |
| `follow-ups-RDDeEoKK.js` | 2.29 | 0.96 | 0.84 |
| `device-parts-C4ygHceE.js` | 3.63 | 1.58 | 1.37 |
| **合计** | **223.89** | **74.26** | **63.30** |

文件数和首页是否有 Issue 无关：空首页一样加载整组。浏览器捕获的 29 个模块恰好等于三轮静态闭包，没有漏文件；另有外置 theme 脚本。

### 字体、service worker 和其他文件

本次页面真正请求的字体只有两个 Latin 子集：

| 文件（assets/） | 文件 B | KiB |
|---|---:|---:|
| `overpass-latin-wght-normal-qAR8M_co.woff2` | 39,380 | 38.46 |
| `overpass-mono-latin-wght-normal-CujxpGkb.woff2` | 22,012 | 21.50 |

CSS 虽然还产出 Cyrillic、Latin-ext、Vietnamese 等字体文件，但浏览器按 unicode-range 和用到的字体选择下载；不能把输出目录中所有字体都计入普通首页。中文走系统字体。`Vibench Backtick` 引用同一个 Mono Latin 文件，没有第三份文件。

字体已经是 `font-display: swap`。它们不是 JS 的静态依赖，也不阻挡查询或按钮事件；等字体完成才定义「首页可交互」会高估关键路径。在本机捕获中，两字体在约 65.8 ms 启动，WebSocket 创建约 67.2 ms，首页代码在约 116.1 ms 启动：连接壳首次渲染就能请求字体，**字体不固定是最后一轮**。这些时间只说明这个样本的先后，不代表线上耗时。

`startRuntime()` 异步注册 `/sw.js`（17,188 B 原始 / 6,852 B gzip / 5,943 B br），不等待它才连接或展示首页。它不缓存页面代码，更新站点后的新 hash 仍要下载。worker 的请求不在 page resource timing 中，本机静态站日志确认取到了。

manifest（529 B / gzip 237 B）、favicon 和 manifest 图标由浏览器按需取；主屏幕 PWA 与普通标签页会有差异。`build.json`、许可证清单、其他路由块不是正常首页自动请求的文件。

**量级核对**：29 个模块 JS 合计 **1,121,948 B 原始 / 364,765 B gzip / 314,914 B br**。加 HTML、theme、CSS、两个 WOFF2，34 个核心静态文件约 **443,980 B（433.6 KiB）gzip 口径**；Brotli 口径约 390,951 B。再加 manifest、图标、SW，会多几个请求和少量传输。本机 HAR 是 38 个请求，其中一个是 fixture 注入脚本，并且不含 SW；所以它不能直接等同 iPhone 的约 36 个请求，但与 brief 的「约 400 KB」量级一致。

## 3. 大代码块到底装了什么

下面是构建中 **全部 gzip 超过 20 KB 的 7 块**。依赖占比按 chunk.modules 的 `renderedLength` 相加，表示 tree shaking 后、最终压缩前的相对代码量；不是 gzip 字节归因，不能用占比乘 gzip 当作实测可节省量。完整模块 ID 清单在 `baseline.json`，按包汇总和源模块列表在 `baseline-report.json` 的 large。

| 块 | 原始 / gzip / br KiB | 大头与主要源模块 | 已配对、已连上首页的用途 |
|---|---|---|---|
| `index` | 262.25 / 82.43 / 71.21 | react-dom 83.6%，Web 11.1%；托管 main、PairingStore、Unpaired、ConnectPage、PairPage、ProbePage、probe-browser、ThemeProvider | React DOM 和存储必要；探测页、链接配对界面不参与正常已配对首页 |
| `pairing-browser` | 173.69 / 53.59 / 46.70 | zod 47.0%，Web 17.1%，noble curves 13.1%、ciphers 6.8%、hashes 4.2%，simplewebauthn 6.1%；TunnelConnection、channel、HTTP、SSE、cookies、VersionGate、PairingFlow、browserPairing，connection 的 relay/tunnel schema，noise 实现 | TunnelConnection、握手加密、协议校验必要；PairingFlow、重新配对和登录 WebAuthn 操作不用于已有有效登录的正常首屏 |
| `DisconnectSheet` | 317.83 / 102.01 / 88.19 | react-router 31.6%，Web 24.6%，query-core 9.9%；其余大头是 Radix Menu/Dialog/Collection/Focus/Popper、Floating UI、remove-scroll；runtime、queries、sync、API 周边、下载/预览、panel、app-header、Sheet、DropdownMenu、ToggleGroup | 路由、查询、顶栏用得上；断开弹层、菜单内容、产物预览/下载、部分编辑控件本身首次显示用不上，但依赖大量共用 |
| `IssueColumn` | 102.58 / 29.08 / 24.12 | Web 96%；IssueActivity、PendingAction、IssueColumn、WorktreeCard、NewSessionDialog、IssueMeta、SessionList、ArtifactsSection、ArtifactBatchesDialog、MergeDialog、UsageLimitPanel 等 | 首页只引它导出的 EndConfirm，其余是 Issue/工作台内容；模块整体仍被下载 |
| `Markdown` | 150.56 / 44.65 / 38.95 | micromark/CommonMark/GFM、mdast/hast、unified、property-information、react-markdown、remark-gfm；Web 只有薄封装 `components/Markdown.tsx` | 普通首页没有加载，已经延后到会话/plan 等使用处；不能再计作首页节省 |
| `WorkbenchPlanReview` | 88.77 / 30.49 / 26.63 | Web 37.9%，text-annotator 18.7%、annotorious/core 15.7%、hotkeys 10.4%、rbush 7.0%、colord 5.5%；PlanReview、PlanDocument、PlanMarkdown、AnnotationEditor/List/Popup、VersionRail 等 | 普通首页没有加载；是 plan 审阅路径成本 |
| `WorkbenchPage` | 62.50 / 20.24 / 18.04 | react-resizable-panels 68.5%，Web 27.5%；WorkbenchPage、Sidebar、use-workbench-layout 等 | 普通首页没有加载；桌面 Workbench 才要 |

首页误带依赖的确切链是：

```text
HomePage
  → features/home/WaitingBlock.tsx
    → 从 features/workbench/IssueColumn.tsx 导入 EndConfirm
      → IssueColumn 的其他被其他路由使用的导出和静态依赖
        → 产物/附件、会话、新建/合并、Agent 选择等共享块
```

tree shaking 已经做过；因为 IssueColumn 主组件也被其他路由使用，打包器把它保留在共享块里。浏览器不能只取共享文件中的 EndConfirm 几行。`use-session-title` 这个名字也不能按字面理解为只有标题 hook。

另外，WaitingBlock 还静态 import `ExecutePlanDialog`，因此拆出 EndConfirm 后，AgentPicker、DeviceSelector 等仍有部分留在首页路径。它们适合在用户点「执行 Plan」后再加载，不应误报成这次已经消失的字节。

重复依赖排查：对最终模块 ID 按 pnpm 包名和版本归组，本构建没发现同包多个版本并存。React/React DOM 的不同入口、zod 分布在两个共享块、多个不同的 Radix 包，都不等于下载了两套完整依赖。`zod` 里 to-json-schema 和 JSON-schema processors 的保留值得另行研究，但不能直接删除：它们由库的类/注册关系带入，不是已证实的重复版本问题。

## 4. 改进办法、净收益和风险

### 已做独立构建对照的办法

所有「节省」都是**基线首页完整 JS 闭包与变体闭包相减**，包含拆块后重复头部、import 路径、压缩率和共享关系变化；不是简单把某个原文件大小拿掉。各项不能相加，组合需重新构建。

| 变体 / 办法 | 首屏 JS gzip B | 对基线净节省 | 模块数 | 少几轮代码下载 | 代价与解释 |
|---|---:|---:|---:|---|---|
| baseline | 364,765 | — | 29 | — | 4 + 3 + 22 |
| `home-extract`：EndConfirm、UnmergedConfirm 与常量独立，首页和 IssueColumn 引用小模块 | 314,140 | **50,625 B，49.4 KiB** | 21 | 0，仍 3 轮 | 第三轮从 76,039 降到 25,349 B，22 → 14 块；总净值略受前轮共享文件变化影响。保持结束确认、未合并确认、合并按钮和无障碍行为；这轮只验了空首页，实施需补相关故事 |
| `lazy-routes`：LoginPage、ProjectsPage 也走 lazyPage | 360,253 | 4,512 B，4.4 KiB | 32 | 0 | 第二轮少 6,676 B，但部分共享代码移到第三轮，多出小块，所以全路径净收益更小；登录/项目页首次打开增加自身 lazy 等待 |
| `lazy-probe`：ProbePage 和 probe-browser 只在 `/probe` 动态加载 | 361,547 | 3,218 B，3.1 KiB | 34 | 0 | 入口轮净少 3,589 B，但共享图变碎，第一轮 4 → 9 块；应合并小共享块后再验，不宜只看入口文件变小 |
| `lazy-pairing`：去掉 hosted-app 对 browserPairing 的静态 import，重新配对时再 import | 363,208 | **1,557 B，1.5 KiB** | 29 | 0 | 原 pairing-browser 共享大块改名为 webauthn 等，连接、加密、校验仍在关键路径；断开后的重新配对多一次按需加载 |
| `lazy-dialog`：4 个入口都把 DisconnectSheet 改 React.lazy，条件出现时才渲染 Suspense | 364,125 | **640 B，0.6 KiB** | 29 | 0 | 原大块变成 panel 等，共享路由/缓存/Radix 仍要用；弱网下断开弹层应给明确加载和失败重试，实验 fallback=null 只用于测图，不是建议上线的 UX |
| `combined`：以上五项一起 | 303,971 | **60,794 B，59.4 KiB（16.7%）** | 29 | 0 | 不是 21 块：小拆分又增加块数；第二轮仍 164,142 B。构建对照，不代表整套业务行为已验收 |
| `vendor-all`：所有 node_modules 合并一个 vendor | 461,687 | **反而多 96,922 B，94.7 KiB** | 23 | 0 | 入口轮从 116,012 涨到 328,852 B，把 Markdown、批注、桌面分栏等提前带入；不建议 |

**字体方案**另算：临时删两个 fontsource import 和 Backtick @font-face，改走现有系统回退，少两个请求和 61,392 B WOFF2，CSS gzip 从 16,695 降到 16,043 B；加上 JS 文件名变化的 15 B，核心传输净少 **62,029 B，60.6 KiB**。没有减少 3 轮模块下载；去掉了字体旁路。代价是拉丁字形、等宽排版和整体风格变化，需要产品与视觉确认。若只是推迟字体，则首屏少约 60 KiB、整次访问不省；也不要推迟完又立刻抢占低速连接。当前已有 swap，再加 swap 没收益。

只改为 Latin 子集 import 会缩小发布目录、减少没用的 @font-face 声明，但当前普通首页本就只下载两个 Latin 文件，不能宣称省掉其他所有字体的网络传输。强行 preload 两个字体省 0 B、占用首轮带宽；以交互速度为目标时优先级低。

### 缩短串行等待的办法：字节和轮次分开算

| 办法 | 字节 / 轮次的可量化影响 | 代价和边界 |
|---|---|---|
| **读到 paired 就预加载首页闭包**，与 hosted-app 下载、连接和 `/me` 重叠 | 基线提前第三轮 **76,039 B、22 块**；先拆 EndConfirm 后只需提前 **25,349 B、14 块**。不删字节，成功预加载时 3 轮模块发现可压到 2 轮，消除「握手 → me → 才开始取首页」的代码等待 | 必须预加载传递依赖，不能只盯 HomePage 的 5 KiB。构建时根据 manifest/import graph 生成带 hash 的清单；避免运行时先 fetch 清单又添一轮。深链接要按入口路由选；离线、登录过期、版本不兼容时会多取没用文件；慢线中和关键连接代码争带宽，应在拆依赖后做 |
| HTML 静态 modulepreload 整个已配对首页闭包 | 从首个 HTML 就能发现后两轮 **248,753 B、25 块**，理论上 3 轮模块下载合成 1 轮；省 0 B | 没配对的用户也下载完整应用。modulepreload 本身不执行应用，不等同于静态 import，但会损害未配对壳的轻量性；不建议全站无条件做。不要为知道配对而把完整应用 static import 到 hosted/main |
| 在完成配对读取后并行启动「纯连接 bootstrap」和应用下载 | 不删字节；成功解耦时握手不必等全部第二轮应用依赖，最有价值的是把约 102 KiB 的应用共享块下载与连接往返重叠；总体仍可维持 3 轮代码发现 | **未实现、未量化耗时**。需要把连接生命周期和 UI/runtime 解开，正确缓冲或接好配对变化、掉登录、版本发现回调，保持 connection.start 在 startRuntime 之前。不能让晚装载的 runtime 漏掉事件；不是简单换一行 import |
| 合并第一轮或真正必经的小共享块，按稳定基础库/使用边界调整 manualChunks 或 codeSplitting | 主要是请求数、压缩率和跨版本缓存命中收益，未测净字节；不会单靠改块名消掉 IndexedDB 条件和 React.lazy 时点 | 只合并同一阶段实际必需的模块，检查 imports 是否让入口反向依赖 runtime。当前 Vite 8 用 Rolldown，manualChunks 虽兼容，新增策略优先核对本机版本的 codeSplitting 行为。vendor-all 的反例不能外推成所有手动分块都无效 |
| HomePage 内 ExecutePlanDialog、菜单/预览/下载、WebAuthn 操作进一步按需加载 | 尚未做可靠变体，**不填假节省值**；提取后首页仍有 25,349 B gzip 的第三轮新增 JS，可以继续缩减其中的非首屏部分 | 按需弹层多失败状态，WebAuthn 需保护用户激活与系统面板时序；预览和下载不能为了减体积退回不安全的直链/blob 方案。不能把 25,349 B 整体当可省，因为首页展示和动作逻辑也在其中 |
| zod 的更小入口或等价校验实现 | zod 是 pairing-browser 的最大代码来源，但**没有得到可验证的 gzip 收益**；现有 crypto/帧校验不可跳过 | zod/mini API 不是现有 `.strictObject/.int/.max` 的无脑替换，涉及共享契约和安全边界，需单独提案和协议测试。不能为了启动绕过身份钉住或版本校验 |
| 依赖去重 / Brotli | 未发现重复版本，因此去重收益未证实。相同核心文件 Brotli 相比本地 gzip 口径可少 **53,029 B，51.8 KiB** | Brotli 不是这次发布配置的已证实缺口，需要先核实线上 `Content-Encoding`。不减少发现轮次，也不解决已存在的丢包；服务端调整另走部署流程 |

上述预加载方案是构建依赖图推算，不是这轮已实现并测得的加速。是否真能把串行等待压掉，还要在受控延迟、限速、失败和 iOS Safari 上验证。模块动态导入边界仍保留时，已下载不代表已执行；UI 的认证闸门也应保留。

### 先给白屏阶段一个可见的状态

`index.html` 的 root 放一段不依赖 JS、字体和应用 CSS 的「正在加载 Vibench…」，下载完成由 React 替换：**不新增网络文件，新增少量 HTML，省 0 B / 0 轮**，但直接覆盖数分钟没有文字的情况。只有放在 main 里的 React loading，依旧要等入口；放在 ConnectionGate 里依旧要等第二轮。严格 CSP 下不要内联脚本、onerror handler 或用 eval，加载失败重试若需要脚本应是外置小文件。

还要留意 head 中的同步 theme 脚本：即使 root 写了文字，它卡住仍可能挡住 body 解析。实施时应核对「主题脚本也延迟或失败」的场景，选择让静态文字先可见的文档顺序，或评估延迟主题脚本所带来的主题闪烁；不要只验证主入口 JS 被限速。

## 5. 建议先做哪两三项

按本轮证实的收益和改动范围，建议优先顺序：

1. **先补静态加载文字与可恢复的加载失败状态。** 它不加快下载，但当前用户看见的是「打不开」，这是风险很低、最直接的体验改善。覆盖入口、第二轮、主题脚本加载受阻；不让未配对壳引入 runtime，不降低 CSP。
2. **单独提取 EndConfirm 及 UnmergedConfirm。** 已证实少 49.4 KiB gzip / 8 个模块请求，约占全路径 JS 的 13.9%。原始代码净少 166,505 B，Brotli 少 43,245 B。不是把整个首页改写，比较容易用现有结束确认、未合并提醒和首页故事覆盖。
3. **在上述精简后，做 paired 条件下的首页预加载。** 把剩余第三轮约 24.8 KiB / 14 块的获取，与第二轮、握手、认证重叠，目标去掉一轮延迟发现。初版只覆盖 `/`，使用构建生成的正确 hash/依赖闭包，并补深链接/未配对/登录过期/版本不符的请求断言。

若目标严格按「少传多少数据」排序，允许改字体时，系统字体方案的 **60.6 KiB** 高于 EndConfirm 的 49.4 KiB；五项代码拆分组合为 59.4 KiB，代价和碎片数也更高。字体涉及视觉取舍，所以不替用户直接选。小项中 lazy 路由 4.4 KiB、lazy probe 3.1 KiB、lazy pairing 1.5 KiB、lazy DisconnectSheet 0.6 KiB 都排在之后，不应为块名看起来大就优先改。

不建议首轮做全 vendor、重写 React/路由、重写 Noise 或加缓存型 service worker。它们分别有实测反收益、范围过大或离线/版本/凭据生命周期的额外设计成本。对「发布才换 hash」的下载放大，稳定供应商块和减小 hash 级联值得后续研究，但本轮没有测相邻版本的缓存命中收益，不把它加到冷缓存节省数字里。

本文只完成分析。实施时至少补：构建测试的未配对无业务请求断言、已配对首屏静态请求集合、相关 Storybook 行为，以及冷缓存弱网下的首个可见文字、首页代码发现和首页可操作时点。真实 iPhone 和线路问题仍未在本轮复验；KI-101 保持原记录。
