---
created: 2026-11-05
tags:
  - hosted
  - web
  - pwa
  - service-worker
  - performance
---

# 托管 Web 的离线外壳和加载提示

## PRD

### 背景

用户在 iPhone 上把托管 Web（`app.vibench.dev`）添加到主屏幕，当作 App 用。现在每次打开，页面都从网上取。平时能用浏览器缓存，看不出问题；但每发布一个新版本，App 下一次打开就要重新下载代码。2026-11-05 晚上，从大陆连到静态站的线路丢包严重，App 打开后白屏好几分钟，屏幕上什么提示都没有，看起来就是打不开（`kb/known-issues.md` KI-101）。

静态站已经另外安排从新加坡搬到香港（`kb/plans/2026-11-05-hosted-web-to-hk.md`），但线路总有差的时候，手机在 4G 下也一样。只要打开 App 还要先从网上下载页面，这个问题就会再出现。原来的 plan 已经留了这一步：先实测冷启动速度，再决定要不要做离线外壳（`kb/plans/2026-10-29-hosted-pwa-relay/index.md` 决策 10）。实测结果就是上面这次。

### 目标

装好以后，打开 App 不再等网络下载页面，最多等连上中转。只有第一次安装，或者本机存的页面被系统清掉时，才需要从网上下载；这时屏幕上有明确的提示，不会白屏。

### 功能与交互

**1. 离线外壳**

- 第一次打开托管页面时，这个版本页面的全部文件都存到本机。之后再打开，包括从通知点进来，页面直接从本机出来，然后照常连中转、显示连接状态。
- 断网时也能打开：显示现有的连接状态（连不上中转、主机不在线等），不会出现 Safari 的「无法打开网页」。
- 本机只存页面本身，不存主机的业务数据。断网时看到的是连接状态，不是上次的数据。
- 文件只存了一部分（下载到一半断了、存储空间不够）时，不算存好，下次打开照旧从网上取，并重新尝试存。

**2. 新版本：后台下载，下载好后提示刷新**

- 打开 App 时，在后台检查静态站有没有新版本。有的话在后台下载，用户照常使用当前版本。
- 新版本的文件全部下载好以后，页面顶部出现一条提示「新版本已就绪」，带一个「刷新」按钮。点了就刷新到新版本，写到一半的内容按现在版本变化时的规则交接（`kb/docs/web/data.md`「刷新前的草稿交接」）。
- 不点也行：下一次打开 App 时就是新版本。
- 提示可以关掉；关掉后这次打开不再出现，下次打开已经是新版本。
- 下载失败（断网、空间不够）时不提示，下次打开再试。

**3. 主机要求更新页面时**

- 主机升级了、页面太旧（接口版本闸门判定「网页旧」）时，现在会自动刷新一次。有了离线外壳以后，如果新版本还没下载好，刷新后打开的仍是本机存的旧版本，所以改成：
  - 新版本已经下载好：照现在的规则自动刷新一次。
  - 还没下载好：顶部的版本提示说「正在下载新版本」，下载好以后自动刷新一次。读到的数据留在页面上、写操作不能做，这些和现在版本不一致时一样。
  - 静态站上也还没有更新的版本（主机比静态站先升级）：和现在一样提示，不刷新，不来回刷。

**4. 加载提示**

- 需要从网上下载页面时（第一次打开、本机存的被清掉、断网又没有存好），屏幕上马上显示「正在加载…」，背景和文字跟随当前主题。
- 8 秒后还没加载完，加一行「网络较慢，仍在加载」，并给一个「重新加载」链接。
- 这段提示不依赖页面的脚本：脚本还没下载下来、或者下载失败时也能显示。

**5. 保持不变的行为**

- 产物的下载、通知的显示和点击、多个标签页之间的同步、断开和退出登录，行为都不变。
- `/probe` 测试 App 照常可用。
- 本机页面和 live 页面不做离线外壳，行为不变：它们由用户自己的 Mac 提供，没有这个问题。

### 不做的事

- 不缓存主机的业务数据，断网时不显示上次的数据。
- 不改本机页面和 live 页面。
- 不拆分、不合并代码块，减小下载量另外分析（`kb/plans/2026-11-05-hosted-critical-path-analysis.md`）。
- 不改推送通知。
- 不做「强制立即更新」：静态站没有办法让已经打开的 App 马上换版本，只有主机的版本闸门可以要求（第 3 条）。

### 验收标准

1. 在 iPhone 主屏幕 App 里打开过一次之后，把到静态站的网络限速或断开，再打开 App：几乎立刻出现页面，然后显示连接状态或业务页面，不白屏。
2. 断网（飞行模式）打开 App：显示连不上中转等连接状态，不是 Safari 的错误页。
3. 发布新版本后打开 App：先打开的是原来的版本；后台下载好后顶部出现「新版本已就绪 · 刷新」，点刷新后是新版本，写到一半的消息还在。
4. 第 3 条里不点刷新，关掉 App 再打开：是新版本，不再出现提示。
5. 主机先升级到新的接口版本、App 里的页面是旧的：顶部显示「正在下载新版本」，下载好后自动刷新一次，进入新版本；静态站上没有新版本时只提示、不刷新。
6. 第一次打开（或清掉网站数据后）且网络很慢：马上看到「正在加载…」，8 秒后出现「网络较慢，仍在加载」和「重新加载」链接；点链接会重新加载。
7. 产物下载、通知点开、`/probe` 测试 App 照常可用。
8. 本机页面（`vibench.localhost`）和 live 页面打开时的行为与现在一致。

## Tech Design

### 现状

- **service worker**：`apps/web/sw/sw.ts`，由 `apps/web/vite.config.ts` 的 `serviceWorker()` 在页面构建完之后单独打成经典脚本 `/sw.js`（托管构建之后再由 `writeBuildRecord` 写 `build.json`）。`install` 里 `skipWaiting`，`activate` 里 `clients.claim`；`fetch` 只接管同源的 `/__download/<id>`（`sw/download.ts`），其余请求不碰，什么都不缓存。`apps/web/AGENTS.md` 和 `test/build/hosted-build.test.ts`（「不缓存任何东西」两条）把这当成约束。
- **注册**：只有已配对的应用运行时（`src/app/runtime.ts` 里 `push.register()`，即 `src/lib/push-client.ts` 的 `register`）和探测页（`src/hosted/probe-browser.ts`）注册 `/sw.js`。没配对的托管页面不注册。
- **静态站**：`index.html`、`/sw.js`、`/probe` 都是 `Cache-Control: no-cache`，`/assets/*` 是 `immutable` 一年；不存在的路径回 `index.html`。浏览器检查 `sw.js` 更新时直接走网络，不经 service worker。
- **托管入口**：`src/hosted/main.tsx`。`#root` 是空的，入口脚本下载并运行之前什么都不显示；`index.html` 里唯一的内联脚本（首帧主题）在托管构建时被 `build/web-build.ts` 的 `moveInlineScripts` 挪成 `assets/theme-*.js`。托管页面的 CSP（`hostedCsp`）是 `script-src 'self'`、`style-src 'self' 'unsafe-inline'`。
- **版本闸门的自动刷新**：`src/lib/connection/version-control.ts` 在托管页面经加密通道确认「网页旧」（`mismatch` + `web_older`）时调 `reloadOnce`（`src/lib/connection/reload.ts`）：先 `flushDrafts`、再记下标记、再 `location.reload()`，同一标签页对同一目标只刷新一次。用户点的「刷新」走 `VersionControl.refresh`，同样先交接草稿。提示文字由 `src/lib/connection/version-notice.ts` 给出，`src/app/VersionBanner.tsx` 显示，放在 `src/app/TopBanners.tsx` 里（`AppLayout.tsx`、`ConnectionGate.tsx`、`LoginPage.tsx`）。
- **构建清单**：`writeBuildRecord` 给除 `build.json` 外的每个文件记 SHA-256。

### 方案

托管构建的 service worker 变成离线外壳：安装时把本构建的页面文件按构建清单下载、核对哈希后存进以构建号命名的缓存，全部成功才算安装完成；页面导航一律用缓存里的 `index.html` 回答，`/assets/*` 等先查缓存。新版本由浏览器自己发现（`sw.js` 变了），新的 worker 在后台存好新构建后接管，告诉页面「新版本已就绪」，页面比对自己的构建号后在顶部提示刷新。版本闸门要求刷新而新版本还没存好时，先等新 worker 就绪再刷新。没网络时 `index.html` 里有一段不靠脚本的加载提示。本机构建的 worker 行为不变。

关键决策：

| 决策 | 理由 | 否决的备选 |
|---|---|---|
| 预缓存清单在构建时写进 `sw.js`（文件路径 + SHA-256），装入时逐个核对哈希 | 缓存里的就是发布清单里的字节，不会存进下载到一半或发布中途混进来的文件；构建号和清单进了 `sw.js`，每次发布 `sw.js` 都会变，浏览器才会发现更新 | 安装时去取 `/build.json`：它可能已是下一次发布的，和这个 worker 对不上；不核对哈希：静态站给错文件时会长期留在本机 |
| 导航一律回缓存的 `index.html`，不先试网络 | 目标就是打开不等网络；新版本靠 worker 更新，不靠导航 | network-first 加超时：线路差时仍要等到超时，iOS 上表现不稳定 |
| 新 worker 存好后照旧 `skipWaiting` + `clients.claim`，然后给所有页面发消息 | PRD 要求下载好就提示刷新，不点也在下次打开时生效；接管旧页面不会打断它，旧页面要的旧代码块从上一代缓存里取 | 等所有页面关掉才接管（默认的 waiting）：iOS 主屏幕 App 很少真正关掉，用户点「刷新」也不一定换得过来 |
| 保留最近两代构建的缓存，更早的在 `activate` 时删掉；一代是 worker 真正接管过的构建，上一代按接管的先后认，不按缓存建的先后（2026-11-06 review 和修复复核后补上，见「风险与待定」第 1 条） | 被接管的旧页面还会懒加载自己构建的代码块，静态站上可能已经没有了 | 只留一代：旧页面切路由会加载失败 |
| 页面判断「新版本」靠比较构建号（worker 的消息 vs `WEB_BUILD.build`） | 首次安装时 worker 和页面是同一构建，不该提示；多标签页各自判断 | 监听 `controllerchange`：首次安装 claim 时也会触发 |
| 托管入口一打开就注册 service worker（不论有没有配对），在首屏渲染之后 | 第一次打开就把外壳存好；只访问同源的静态站，不连主机和中转，不违反「没配对的页面不连任何主机」 | 只在配对后注册：从添加到主屏幕到配对之间仍要靠网络 |
| 加载提示只放进托管构建的 `index.html`（`hostedPage()` 的 HTML 变换里加），用内联 `<style>` 和 CSS 动画延迟出现 | 托管 CSP 允许内联样式、不允许内联脚本；本机页面保持原样（PRD 第 5 条）；从缓存打开时几百毫秒内 React 就替换掉它，加延迟避免一闪 | 写进共用的 `index.html`：本机页面也会多出这一段 |
| 回到前台时调用 `registration.update()` | iOS 主屏幕 App 常常从后台恢复而不是重新导航，浏览器不会去查新版本 | 只靠导航时的检查 |

### 数据变动

- 新增 Cache Storage：每个托管构建一个缓存，名字带构建号（如 `vibench-shell-<build>`），内容是预缓存清单里的文件。只保留两代。
- `sw.js` 里多两项构建时常量：托管构建的预缓存清单（路径 → SHA-256）；本机构建为空清单，不建缓存。
- 不动 IndexedDB、sessionStorage 里的现有数据；`build.json` 格式不变。
- 不涉及 Web 与 Server 的接口，不加 `API_VERSION`。

### 逻辑变动

**构建（`apps/web/vite.config.ts`、`apps/web/build/web-build.ts`）**
- `serviceWorker()` 在打包 `sw.js` 之前，从 `outDir` 收集预缓存清单并经 `define` 交给 worker。清单包含页面会用到的文件：`index.html`、`assets/` 下全部、`manifest.webmanifest`、`probe.webmanifest`、`icons/`、字体；不含 `sw.js`、`build.json`、第三方许可证。收集和过滤写成 `web-build.ts` 里的纯函数，方便测。
- `hostedPage()` 的 HTML 变换在 `#root` 里放入加载提示：一段静态 HTML 加内联 `<style>`。约 300ms 后出现「正在加载…」，8 秒后出现「网络较慢，仍在加载」和「重新加载」链接；颜色按 `html[data-theme]` 取首帧主题脚本设好的主题（取值与 `src/lib/theme.ts` 的 `THEME_COLOR` 一致）。不放任何脚本和事件属性。链接重新加载时要保留地址里还没被页面读走的配对链接（实现时验证 `href` 的写法）。

**service worker（`apps/web/sw/`）**
- 新增 `sw/shell.ts`：预缓存（下载、核对 SHA-256，任何一个失败就整体失败、删掉这次的缓存；`index.html` 最后存，有它的缓存才算装完整，同名的缓存已经装完整就原样留着）、回答请求（导航 → 当前构建缓存里的 `index.html`；同源且在清单里的路径 → 先查本构建、再按接管次序查接管过的缓存，没有再走网络；其他请求不接管）、接管（activate 时在本构建的缓存里记下接管次序）和清理旧缓存（上一代是另外接管过的里面最后接管的，没接管过的不算一代）。只用 worker 能用的 API，不 import DOM 相关的 `src/lib` 文件。
- `sw/sw.ts`：托管构建时，`install` 等预缓存完成后再 `skipWaiting`；`activate` 清理旧缓存、`clients.claim`，然后给所有窗口发 `{ type: 'shell-ready', build }`；`fetch` 先保留 `/__download/` 的处理，再交给外壳；另外回答页面的「你是哪个构建」询问（页面晚于消息打开时用）。本机构建保持原样。
- 消息的形状写在 worker 和页面共用的一个 `src/lib` 文件里（不含 DOM），两边都按它读。

**页面（`apps/web/src/`）**
- 托管入口 `src/hosted/main.tsx`：首屏渲染后注册 `/sw.js`（复用 `push-client` 的注册或抽出共用函数），回到前台时 `registration.update()`。
- 新增外壳更新的状态（如 `src/lib/shell-update.ts`）：听 worker 的 `shell-ready` 消息、开页时问一次 worker 的构建，构建号不同于 `WEB_BUILD.build` 就是「新版本已就绪」；用户关掉提示后这个页面不再提示。供 React 用 `useSyncExternalStore` 读。
- 新增顶部提示「新版本已就绪 · 刷新」（如 `src/app/ShellUpdateBanner.tsx`），放进 `TopBanners` 出现的几处；「刷新」先交接草稿再刷新，和 `VersionControl.refresh` 同一套（草稿写不下时同样提示）。
- 版本闸门（`version-control.ts`、`reload.ts`、`version-notice.ts`）：托管页面「网页旧」时，worker 已有更新的构建 → 照现在 `reloadOnce`；还没有 → 调 `registration.update()`，提示「正在下载新版本」，收到 `shell-ready` 后再 `reloadOnce`；更新检查没有找到新 worker → 维持现在的提示，不刷新。新增的结果值和文字都在这三个文件里，Storybook 的故事同步加上。
- 本机页面的这些逻辑都不启用（看 `WEB_BUILD.mode`）。

**文档**
- `apps/web/AGENTS.md` 里「service worker 不缓存任何东西」改成新规则（托管构建缓存本构建的页面文件，本机构建不缓存；`fetch` 接管的范围）。
- `kb/docs/web/hosted.md`：「构建产物」加离线外壳和加载提示，「隧道里的请求」里接口版本闸门那段补上等新版本的行为；`kb/docs/web/data.md`「接口版本闸门」同步。
- `kb/plans/2026-10-29-hosted-pwa-relay/index.md` 是历史，不改。

### 实施步骤

- [x] 1. 构建：预缓存清单的收集与过滤（纯函数 + 测试），经 `define` 交给 `sw.js`；本机构建为空清单。
- [x] 2. `sw/shell.ts` 的预缓存、回答、清理，先写 logic 测试（假的 `caches`、`fetch`、`crypto.subtle`）。
- [x] 3. `sw/sw.ts` 接上外壳和 `shell-ready` 消息；`test/build/hosted-build.test.ts` 改「不缓存」那两条：托管构建的 `sw.js` 带清单且与 `build.json` 对得上，本机构建仍不缓存。
- [x] 4. 页面：托管入口注册 worker、回到前台检查更新；外壳更新状态和「新版本已就绪」提示，加故事和断言。
- [x] 5. 版本闸门等新版本再刷新，补 logic 测试和故事。
- [x] 6. 托管 `index.html` 的加载提示，构建测试检查它在、没有脚本、本机构建里没有。
- [x] 7. 浏览器检查（「托管壳在浏览器里」那组，真实 Chromium + 本地静态站）：首次打开后断掉静态站再打开仍能出页面；静态站换成新构建后出现提示，点刷新后是新构建；第一次打开时静态站很慢，能看到加载提示。
- [x] 8. 文档；`apps/web` 跑一次 `pnpm test` 和 `pnpm typecheck`；写 session 总结。

### 测试与验证

| 验收标准 | 自动测试 | 实机 |
|---|---|---|
| 1 打开过后限速或断开仍立刻出页面 | 步骤 7：断掉静态站后重新打开 | iPhone：发布后打开一次，再用代理 App 或 Wi‑Fi 限速/断开静态站后打开 |
| 2 飞行模式打开显示连接状态 | 步骤 7：静态站和中转都不通 | iPhone 飞行模式 |
| 3 新版本提示刷新、草稿还在 | 步骤 2、4、7；草稿交接沿用现有测试，加一条从新提示刷新的 | 发布新构建后在 iPhone 上看 |
| 4 不点刷新、下次打开是新版本 | 步骤 7：新 worker 接管后重新导航 | 同上 |
| 5 主机先升级时等新版本再刷新 | 步骤 5 的 logic 测试 + 故事 | 用 `pnpm stack --hosted` 对着本地中转和静态站走一遍（`kb/docs/stack.md`） |
| 6 第一次打开很慢时的加载提示 | 步骤 6、7 | iPhone 上清掉网站数据后在慢网下打开 |
| 7 下载、通知、`/probe` 照常 | 现有 `sw-handlers`、`tunnel-download`、`probe` 测试不变且通过 | 发布后在 iPhone 上下载一个产物、点一条通知 |
| 8 本机和 live 页面不变 | 构建测试：本机 `sw.js` 不缓存、`index.html` 没有加载提示 | — |

iPhone 实机部分要等新构建发布到静态站之后由用户做；执行的 agent 不发布，把实机检查步骤写进总结。

### 风险与待定

- **iOS 对 service worker 安装时长的限制**：大陆网络下预缓存约 1 MB 可能要很久，iOS 可能中途终止 worker。终止就是安装失败，下次再试；但如果一直装不上，就等于没有外壳。被终止时来不及清理，会留下半套缓存（2026-11-06 review 发现 2，原来这里写的「不会留下」不对）：`index.html` 最后存，没有它的缓存不算装完整。装完整也不等于用过：上一代按 worker 接管的先后认（activate 时记下），没接管过的缓存不从它取文件，清理时删掉（最新建的那个可能正在装，留到下一次），不会顶替真正的上一代；回滚后复用的旧缓存重新接管后也排到最后（修复复核第 3、4 节）。发布后在 iPhone 上用远程检查器的 Storage 看缓存有没有建起来。
- **坏的 `sw.js` 发布出去**：浏览器检查 `sw.js` 更新时不经 worker，所以 `pnpm hosted rollback` 换回旧的 `sw.js` 后，下一次打开就会更新。发布前浏览器检查必须通过。在 `kb/docs/deployment.md` 的回滚说明里写一句（这个文件同时有别的 agent 在改，等它提交后再改，或交给协调者）。
- **旧构建的页面被新 worker 接管后**，加载的是上一代缓存里的旧代码块；隔了两代以上的页面再切路由可能加载失败。这时的报错和现在 chunk 404 的情况一样，不在这次处理。
- **`/probe` 测试 App** 和正式 App 在 iOS 上是两个主屏幕 App、各有存储，各自建自己的缓存，互不影响；`/probe` 导航同样回缓存的 `index.html`，由入口按路径区分，需在步骤 7 里确认。
- 加载提示的「重新加载」链接要保留地址里还没被读走的配对链接，`href` 的写法实现时验证。
