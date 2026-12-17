---
created: 2026-11-13
tags:
  - hosted
  - service-worker
  - release
  - channels
  - spec
---

# P5b：app.vibench.dev 同时服务多个版本的主机

属于[总 plan](index.md) 的第五期后半，依赖 [P5](release-channels.md)（GitHub Release、nightly 站、app 站改为稳定版）。P5 按用户 2026-11-13 的决定拆成两份：P5 先让 nightly 站和只有一个稳定版的 app 站上线；本期让 app 站同时服务多个稳定版的主机。**邀请别人用托管站之前，本期必须完成。**

## PRD

### 背景

- **托管站同一时间只有一个版本。** 页面和主机的接口版本对不上时，页面就停用，提示「主机旧」或「网页旧」。
- 作者自己用的时候，主机和托管站一起发布，不成问题。受邀用户的主机不会和作者同步升级：作者一发新的稳定版，app.vibench.dev 换成新页面，他们的主机就用不了了，直到他们自己升级。
- 不能让主机自动升级来解决：升级会中断正在进行的会话。

### 目标

- app.vibench.dev 让最近 2 个稳定版的主机都能正常使用，每台主机看到和自己版本相符的页面。
- 比这更旧的主机看到明确的升级提示。

### 功能与交互

- 用户什么都不用做：打开 app.vibench.dev（浏览器或主屏幕 App），连上自己的主机后，页面自动换成和主机相符的版本，最多刷新一次。
- 换版本以后，主屏幕 App 照常全屏打开；通知不用重新开启。
- 离线打开时，仍然打开上次用的那个版本。
- 新设备配对一台受支持的旧版本主机，能正常完成配对。
- 主机比所有受支持的版本都旧时，提示「这台主机的 Vibench 版本已不在托管站支持的范围，请升级主机」。
- nightly.vibench.dev 不变：只服务最新一个 nightly 的主机。

### 不做的事

- nightly 站不做多版本。
- 自建的托管站不做多版本（自建指南可以写「保留旧 release」，但不提供选版本的服务）。
- 不让主机自动升级。
- 受支持的旧主机发来的推送，文案不保证和新版本一样完整（见「风险与待定」）。

### 验收标准

- app.vibench.dev 上同时有两个稳定版时，两台不同版本的主机各自经它正常使用：登录、看 Issue、启动会话、收到推送、打开 HTML 产物。
- 比它们更旧的主机看到升级提示。
- 在 iPhone 的主屏幕 App 里，换版本之后从主屏幕再打开仍是全屏、仍是换过的版本，推送不用重新开启。
- 新设备经 app.vibench.dev 配对一台受支持的旧版本主机，配对成功。

## Tech Design

### 现状

见 [P5](release-channels.md)「现状」里托管站的构建、发布、页面启动、离线外壳、推送、通行密钥和配对几条。和本期直接相关的是：

- `/sw.js` 作用域是 `/`，由 `current` 里的构建提供，清单在构建时写死，**一个 worker 只管自己这一个构建**；`prune()` 只留这一代和前一代。
- 页面在 Noise 握手后的版本发现里拿到主机的 `apiVersion`、`tunnelVersion`，版本闸门只在两者相等时放行。
- 托管站的服务器上 `releases/<SHA>/` 全部保留、共享 `assets/`，但 Caddy 只提供 `current`，旧 release 没有 URL。
- P5 之后：app 站和 nightly 站都由 `pnpm hosted deploy --profile app|nightly` 发布；app 站的 `current` 是最新稳定版。

### 方案

| # | 决定 | 理由 / 否决的备选 |
|---|---|---|
| M1 | **同一个源、同一个入口 `/`，service worker 按配对记录选构建**。构建放在 `/builds/<SHA>/` 下供下载，哈希 assets 仍然共用 `/assets/`；站点根目录有 `supported.json`（受支持的构建清单）。页面握手后按主机的 `(apiVersion, tunnelVersion)` 在清单里找构建，找到且不是自己就把选择写进 IndexedDB、让 worker 装好那个构建、刷新，worker 对导航回答被选中的构建的 `index.html` | 否决「每个构建一个路径前缀（`/v/<构建>/`）」：service worker 的作用域跟着路径走，推送订阅属于注册，换版本就要重新订阅；iOS 主屏幕 App 的 `start_url` 和 scope 固定，跳出 scope 会弹出浏览器栏。否决「只留最新一版、主机必须同步升级」：就是 PRD 要解决的问题。否决「一个壳加按版本动态 import 的加载器」：要重写 `index.html` 的首帧处理（加载提示、样式表、主题脚本），收益和风险都比 M1 大 |
| M2 | **支持哪些构建由发布事务记录**：每次部署写 `meta/<SHA>.json`（版本、通道、`apiVersion`、`tunnelVersion`），再按站点规则生成 `supported.json`：app 站是版本号最高的 2 个稳定版；nightly 站只有最新一个。主机的 `(api, tunnel)` 与清单里哪个构建相同就用哪个，多个相同取版本最高的；所以 1.0.0 和 1.0.1 接口相同时，1.0.0 的主机自动用 1.0.1 的页面 | 按接口版本匹配，而不是按构建号：接口相同的构建本来就互相兼容，PRD 说的「最近 2 个稳定版」是保证的下限 |
| M3 | **先做原型，不过就停下**：阶段 A 在 Chromium、WebKit 和 iPhone 上验证 M1，任何一条不成立就停下问用户，不继续实现 | M1 没有先例，iOS 主屏幕 App 的行为只能实机看 |
| M3a | **原型阶段一并评估一条备选路线：页面由主机经隧道提供**（下面「备选路线」）。它没有验证过，不是本期的默认方案；评估结果和 M1 的原型结果一起交给用户选 | M1 的 service worker 已经是「按选择从缓存回答页面文件」，备选路线只是把文件的来源从站点的 `/builds/<SHA>/` 换成主机。如果成立，就不需要 `supported.json`、`meta/` 和「最近 2 个稳定版」的上限，值得在动手实现 M1 之前花半天看清楚 |
| M4 | **托管页面显示的版本号取自 `supported.json`**，不写进产物 | 提升稳定版时产物不变（P5 的 T4） |

**备选路线：页面由主机经隧道提供（推测，未验证；M3a）**

- 想法：发布包里本来就有和主机版本完全一致的 `web/`。托管站只提供一个很少变的外壳（配对、Noise 握手、service worker）。握手之后，service worker 经隧道向主机要页面文件的清单和文件，逐个核对哈希，按规范地址（`/index.html`、`/assets/…`）存进缓存，之后对导航和文件请求都从缓存回答。页面仍然是同源的，CSP 的 `script-src 'self'` 不用放宽。
- 如果成立，好处是：任何版本的主机都能用，没有「最近 2 个稳定版」的上限；站点不用保留多个构建，也不用 `supported.json`；自建的托管站自动得到同样的能力；提升稳定版不用再往 app 站发页面。
- 要先回答的问题，任何一条答案是否定的就放弃这条路线：
  1. **信任模型**：现在页面的代码来自站点，主机只提供数据；改了以后，主机提供的代码运行在 `app.vibench.dev` 这个源里。一个浏览器只有一个配对槽，所以主机的代码碰不到别的主机的配对；但同一个源下的通行密钥（`rpId` 是站点主机名）、推送订阅和缓存，一台有问题的主机能不能借此影响用户之后配对的另一台主机，要逐项过一遍。换主机时必须清掉前一台主机留下的全部缓存。
  2. **构建参数**：页面的站点、中转、沙箱源是构建时写死的（P5 的 T6）。主机带的 `web/` 是本机模式的构建，不是某个托管站的变体。要么发布包里再带托管变体（自建的站点用不了），要么把这几个值改成由外壳在运行时注入，这等于放松 P5 的 T6 所守的约束。
  3. **首次加载**：整个页面要经中转传一遍（几 MB），慢多少、占多少中转流量；离线打开和 iOS 主屏幕 App 的行为是否和 M1 的原型一样。
  4. **外壳和页面之间的接口**成为新的长期兼容面，比 M1 的「跨构建兼容的清单」大还是小。
- 评估的做法：纸面过一遍 1、2；过了再在阶段 A 的原型站上加一个最小验证（service worker 从一个假的「主机」取文件并提供页面），量 3。不为它单独排期。

### 数据变动

- **托管站的服务器目录**（每个站点同样的形状）：`/srv/vibench-web/`（nightly 站是 `/srv/vibench-web-nightly/`）下原有的 `releases/`、`assets/`、`current`，新增：
  - `meta/<SHA>.json`：`{version, channel, apiVersion, tunnelVersion, deployedAt}`，由发布事务写，`deploy` 带 `--version`、`--channel`；
  - `supported.json`：`{schema: 1, current: "<SHA>", builds: [{build, version, channel, apiVersion, tunnelVersion}]}`，最新在前，事务切换后写（先写临时文件再 `os.replace`，探活失败时换回原来的）。
  - 没有 `supported.json` 的站点（自建的、本期上线前的老站点）：页面把 404 当成「只有当前这个构建」。
  - 本期上线前已经部署的稳定版没有 `meta`：上线时由发布工具按 Release 的 `release.json` 补写，而不是靠下一次部署。
- **`build.json` 不变**（不加版本号）。
- **IndexedDB `vibench-hosted`**：新增一条小记录 `shell-build`：`{schema: 1, build, hostId, generation}`，页面写，service worker 读；`generation` 或 `hostId` 对不上当前配对就当没有。断开主机、重新配对时在同一个事务里清掉。库版本不升（新记录是新的 key），旧构建照常能开。

### 逻辑变动

**1. 发布事务（`deploy/hosted/cli.ts`、`deploy/hosted/remote.py`）**
- `deploy` 新增 `--version`、`--channel`（写 `meta/`）；`pnpm release nightly|promote`（P5）调用时带上。
- `remote.py` 的事务在 `switch()` 之后写 `meta/`、重算 `supported.json`；探活 `probe_hosted()` 增加：
  - `/supported.json` 的内容等于刚写的；
  - 对清单里每个构建，`/builds/<SHA>/index.html` 和 `build.json` 是 200 且字节对得上，`/builds/<SHA>/sandbox/…` 和 `/builds/<SHA>/assets/…` 是 404；
  - 清单里所有构建的 `build.json.csp` 与当前的相同（响应头只有一份），不同就报错回切。
- `NOT_THE_SANDBOX` 再加 `supported.json`、`builds/x`。

**2. 托管页面选构建（`apps/web`）**，原型通过后才做
- `src/lib/shell-protocol.ts`：新增 `SHELL_PROTOCOL = 1`；消息 `SHELL_USE`（页面 → worker：`{build}`，要求装好这个构建并作为本配对使用）和回答 `SHELL_USED{build, ok}`；`SupportedIndex` 类型和 `bestBuild(index, host)`（按 M2 选）；`BUILD_PREFIX = '/builds/'`。`SHELL_READY` 的 `build` 含义改成「worker 现在为这个页面提供的构建」（选中的那个，没选或没装好就是自己的）。
- `sw/shell.ts` 的 `OfflineShell`：
  - 一个 worker 管多个构建的缓存：自己的（构建时写死的清单）加被选中的。被选中的构建的清单运行时取 `/builds/<SHA>/build.json`，按和 `shellManifest()` 同样的规则去掉 `NOT_IN_SHELL` 和 `sandbox/`，缓存名同样 `vibench-shell-<SHA>-<摘要>`。非 asset 文件从 `/builds/<SHA>/<path>` 下载、assets 从共享的 `/assets/` 下载，都校验 SHA-256，**都按规范地址（`/index.html`、`/assets/…`）存进缓存**，`index.html` 仍然最后存。
  - `respond()` 对导航：读 IndexedDB 的 `shell-build`，对应缓存装完整就回它的 `index.html`，否则回自己的；非 asset 文件（`manifest.webmanifest`、图标）同样先查被选中的缓存；assets 按内容哈希命名，在所有保留的缓存里找。导航的路径不是页面的清单再加 `builds`、`supported.json`。
  - `takeOver()`/`prune()`：保留自己的、被选中的、以及现有规则下「接管次序最近的前一代」。
  - `SHELL_USE` 的处理：取清单、安装（失败整个不要）、成功回 `ok`。
- `src/lib/tunnel/store.ts`：`buildChoice()`、`setBuildChoice(build)`（读写 `shell-build`，对 `generation` 做和 `setNotifications` 同样的核对）；`sw/` 能 import，所以不用 DOM。
- `src/lib/shell-update.ts`、`src/hosted/shell-worker.ts`：`ShellWorker` 加 `useBuild(build)`，`ShellUpdates` 加 `useBuild()` 和取 `/supported.json`（`fetchSupported()`）；`SHELL_READY` 的比较改成「worker 为我提供的构建与我自己的构建不同」才提示新版本。
- `src/lib/connection/version-control.ts`：`changed()` 在 `state.status === 'mismatch'` 且 `mode.trusted` 时，先 `bestBuild(index, host)`：
  - 找到且不是自己：`reloadOnce()`（含刷新前草稿交接）前先 `useBuild` + `setBuildChoice`；新的 `ReloadOutcome`：`switching_build`（装构建和刷新中）、`build_unavailable`（清单读不到或装不下，提示重新检查）。**刷新标记（`reloadMarkKey`）加上目标构建**，避免两个构建互相刷新。
  - 找不到：主机新于清单里所有构建走原来的 `toNewerWeb()`（找新的 `sw.js`）；主机旧于清单里所有构建，提示改成「这台主机的 Vibench 版本已不在托管站支持的范围，请升级主机」（`version-notice.ts` 的 `host_older` 文案；`kb/docs/web/data.md` 同步）。
- `src/lib/pairing/flow.ts`：`step: 'version'` 发现不一致且 `bestBuild` 找到其他构建时，不报「主机旧」，而是把配对链接放进 sessionStorage 的 `vibench:pending-offer`（带时间，60 秒内有效），`setBuildChoice` 后刷新；`src/hosted/main.tsx` 启动时若没有地址里的链接就读一次 `pending-offer` 并立刻删掉，当作 `opened`。
- **跨构建兼容的清单**（`SHELL_PROTOCOL` 管的东西，改任何一项要先发一个兼容版）：`SHELL_ASK/READY/USE/USED` 的形状、`vibench-hosted` 库的 schema 和记录、下载代理的消息（`src/lib/tunnel/download-protocol.ts`）、`vibench:notice` 的消息（`src/lib/notice-intent.ts`）、推送信封（`@vibench/connection/push`）、沙箱消息的 `v`（`src/lib/page-sandbox.ts`）、刷新草稿的 sessionStorage 键和格式（读不懂的项丢掉，不报错）、`build.json` 与 `supported.json` 的形状。这些在 `apps/web/AGENTS.md` 里写成规则，并有 `test/build` 的用例守着（见测试）。中转的外层契约不在这份清单里，它的兼容规则和测试在 P5 的 T12；本期上线后，那里的「最旧的受支持稳定版」从 1 个变成最近 2 个里较旧的那个。
- **推送**：不改 `pushDisplay`。主机的接口版本和 worker 的构建不同时，通知用通用文案（现有行为），点开进首页。这是受支持的旧主机的已知退化（风险第 2 条）。

**3. 托管站的 Caddy（由 deploy 仓库里的会话执行，先经用户确认，见根 `AGENTS.md`「托管 Web 与中转的发布」；这里不写补丁）**
- 两个页面站点（app 和 nightly）都加：
  - `/builds/<40 位 hex>/<路径>` 提供 `releases/<SHA>/<路径>`，`sandbox/` 和 `assets/` 子路径返回 404，不回落到 `index.html`，`no-cache`，带和页面一样的安全头；
  - `/supported.json` 提供站点根目录的同名文件，`no-cache`，不回落；
  - 其余规则不变。
- `pnpm test:publish`（`deploy/test/hosted.test.ts`）扩成新路由的 404 与回落核对。

### 实施步骤

**阶段 A：原型（先做，不过就停下问用户）**
- [ ] 在 `tmp/` 里做一次性原型，不提交：用测试配置把 `@vibench/connection/version` 换成低一个 `API_VERSION` 的垫片，构建出构建 B；当前代码构建出构建 A；两者放进一个本机静态站（扩展 `apps/web/test/build/static-site.ts`），按 `/builds/<SHA>/`、共享 `/assets/`、`supported.json` 的形状摆好。
- [ ] 改出最小的 `OfflineShell`（多缓存、按 IndexedDB 的 `shell-build` 回答导航、`SHELL_USE`）和页面一侧的切换，在 Chromium 和 WebKit（Playwright）里验证：
  1. 第一次打开是 A；写入选择 B 并装好后刷新是 B；
  2. 站点断开后再打开是 B（离线外壳）；
  3. B 的懒加载块在线、离线都能加载；
  4. 站点发布了新的 `sw.js`（A′）后，B 仍然是 B，页面没有「新版本已就绪」；
  5. B 的页面里下载代理（`/__download/`）、推送显示和点击（通用文案）、断开/退出登录照常；
  6. 草稿在 A→B 和 B→A 之间交接成功。
- [ ] 在 iPhone 上验证（主屏幕 App，经 tailnet 的 HTTPS 地址提供原型站点；要用 `tailscale serve` 加一条转发，先问用户，用完撤掉）：切换后从主屏幕再打开仍是 B，不弹浏览器栏，推送订阅不用重订。
- [ ] 评估备选路线（M3a）：按「备选路线」的四个问题过一遍，1、2 过了再做最小验证。结论写成几句话：成立与否、卡在哪一条。
- [ ] 通过标准：M1 的各条全部成立。**不通过就停下，把结果和备选（页面由主机经隧道提供；`/v/<构建>/` 前缀方案及其 iOS 代价；或放弃多版本、受邀用户的主机跟着稳定版升级）告诉用户**，不继续阶段 B。M1 通过、备选路线也成立时，同样停下让用户选一条，再进阶段 B。

**阶段 B：实现**
- [ ] `remote.py`：`meta/`、`supported.json`、`/builds/` 探活、CSP 一致检查；`deploy/test/hosted.test.ts` 的失败注入覆盖「supported.json 写了但探活失败要换回」；给已部署的稳定版补写 `meta` 的命令。
- [ ] `shell-protocol.ts`、`sw/shell.ts`、`store.ts`、`shell-update.ts`、`shell-worker.ts`、`version-control.ts`、`version-notice.ts`、`pairing/flow.ts`、`hosted/main.tsx`（`apps/web/test/*.test.ts` 的逻辑测试先行，`sw-shell.test.ts` 加多构建用例）。
- [ ] `apps/web/test/build/` 的多构建浏览器用例（Chromium 加 WebKit，见测试）。
- [ ] `apps/web/AGENTS.md` 写「跨构建兼容」规则；`kb/docs/web/hosted.md`、`data.md` 更新。

**阶段 C：上线（每一项先问用户）**
- [ ] 由 deploy 仓库里的会话按「逻辑变动 3」改 Caddy 并应用（先 `--check --diff`），先 `pnpm test:publish`。
- [ ] 给 app 站已部署的稳定版补写 `meta`，生成 `supported.json`；之后的 `pnpm release promote` 自动维护。
- [ ] `kb/next-up.md` 记下「第二个稳定版发布后做一次两版本实机验收」。
- [ ] 收尾：`pnpm test --changed`、`pnpm typecheck`、`pnpm test:hosted --changed`、`pnpm test:deploy`、`pnpm test:publish`；勾选总 plan 的 P5b。

### 测试与验证

遵守根 `AGENTS.md`「测试」：动了托管外壳、service worker、Web 构建配置，跑 `pnpm test:hosted --changed`；`deploy/` 改了跑 `pnpm test:deploy` 和 `pnpm test:publish`。

| PRD 验收 | 自动测试 | 实机 / 人工 |
|---|---|---|
| 两个稳定版的主机都能经 app 站使用，更旧的看到升级提示 | `remote.py`：`supported.json` 的生成（2 个稳定版、同接口取最高、nightly 站只 1 个、回滚后重算）、`/builds/` 探活、CSP 不一致时回切；`bestBuild` 的纯函数用例；`sw-shell.test.ts` 的多构建用例（缓存保留、导航按选择回答、选择对不上配对时回自己）；`apps/web/test/build/` 的多构建浏览器用例（Chromium 和 WebKit）：构建 A、B（接口差一）放进静态站，分别用 A 版和 B 版的假主机（可复用 `apps/e2e/src/hosted` 的 harness 的版本发现）验证各自得到对应页面；比两者都旧的主机看到升级提示；A→B 切换后刷新标记不再往回刷 | **真正的两个稳定版要等第二个稳定版发布后才能在线上验**，记进 `kb/next-up.md`，届时用 Orbit 和一台新装的主机各装一个版本 |
| iPhone 主屏幕 App 换版本后仍全屏、推送不用重开 | — | 阶段 A 的 iPhone 原型验证；上线后两版本实机验收时再看一次 |
| 新设备配对受支持的旧主机 | 配对页遇到旧主机时用 `pending-offer` 交接成功且读后删除、60 秒后失效 | 两版本实机验收时，用一台新浏览器配对旧版本的那台主机 |

### 风险与待定

1. **需用户决定：配对链接要在跨构建刷新时暂存在 sessionStorage。** 受支持的旧主机配对时，当前页面的版本不对，只能换构建后再读链接，而 `kb/docs/web/hosted.md` 写「链接只留在页面内存里，不存」。暂存是单标签页、60 秒、读后立即删，token 本来就是一次性的，和草稿交接用的是同一种存储，但仍然是对这条规则的偏离。备选是旧主机的配对一律提示「请在主机上升级后配对」，代价是新设备无法加入旧版本的主机（PRD 的一条验收要改）。推荐接受暂存。
2. **受支持的旧主机的推送文案会退化成通用文案。** worker 是最新构建的，只认识自己的接口版本的通知内容，旧主机的通知走现有的 `apiVersion` 不同就通用化的分支（点开仍进首页）。收到推送这一条不受影响。要让旧主机也有完整文案，worker 得保留旧版本的解析，会让「跨构建兼容」的范围更大，不建议。
3. **跨构建兼容是长期义务。** 从本期上线起，N−1 稳定版的页面必须能和 N 的 worker、IndexedDB schema、草稿格式一起工作（「跨构建兼容的清单」）。每次改这些要先发兼容版。用 `SHELL_PROTOCOL` 加测试和 `AGENTS.md` 规则守着，但守不住的是人。nightly 站只有最新一个构建，不受影响。
4. **CSP 要在受支持的构建之间一致。** 响应头只有一份（role 变量），所以新稳定版如果要改 CSP，前一个稳定版必须已经和新 CSP 兼容，否则发布事务回切。改 CSP 的步骤因此多一步：先发一个兼容的版本。
5. **本期上线前的老构建**：app 站上 P5 之前的老构建（S0）没有 `meta`，补写时也不补它（它不是稳定版），只作文件保留。S0 的页面在已装好的浏览器里会由 service worker 升级到稳定版的构建；那时主机如果还是 S0 的接口版本，会看到「主机旧」。作者在 P5 已经换到 nightly 站，所以只有未来可能存在的旧主机会遇到。
6. **需用户决定：备选路线（M3a）评估成立时走哪一条。** 它能去掉版本上限，但要改信任模型和 P5 的 T6；现在只是推测，评估之前不改本期的默认方案。
7. **在本期上线之前不能邀请别人**：P5 上线后 app 站只服务最新一个稳定版，受邀用户的主机一落后就用不了。总 plan 把这条写成了规则。
