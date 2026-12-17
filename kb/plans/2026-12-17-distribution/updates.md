---
created: 2026-12-17
tags:
  - upgrade
  - hosted
  - pwa
  - version
---

# 三期：用户知道有新版，手机不会因为发布而停用

> 属于[分发总 plan](index.md)。升级命令本身在[一期](install-and-upgrade.md)。「手机等 Mac 升级」（下文标「等待」）用户已定要做（Q17），必须随 1.0.0 发出。

## PRD

### 背景

- 现在没有任何地方告诉用户有新版。
- 网页和 Mac 的接口版本必须相等。app.vibench.dev 换成新版之后，没升级的 Mac，手机下次打开就停用，而人可能不在 Mac 旁边。
- 停用时的提示写的是「API 133 · 隧道 1」和「在主机上升级 Vibench」，没说怎么升级。

### 目标

有新版时用户在自己常看的地方看到，照着做就能升级；已经配对的手机在 Mac 升级之前一直能用。

### 功能与交互

**可以更新的提示**

- 主机每天查一次最新稳定版，开机后也查一次。
- 首页出一张小卡片：

  > **Vibench 1.1.0 可以更新**
  > （变更说明，几行）
  > 在这台 Mac 的终端运行 `vibench upgrade` [复制]
  > 会打断正在工作的会话，升级后自动接着做。

- 点「以后再说」收起，同一个版本不再出卡片。菜单里一直有「可以更新到 1.1.0」，点开是同样的内容。
- 手机上也显示，命令那句写成「在 <Mac 的名字> 的终端运行」。
- 查不到（断网、站点不可用）不打扰，只在 `vibench status` 里写上次查到的时间和原因。
- 不想联网检查可以关掉：`vibench config set update.check false`。检查只下载一个公开文件，不带任何主机、账号或版本信息。
- 作者自己的 live 装的不是稳定版，不检查。

**手机等 Mac 升级（等待）**

- 手机上的网页和 Mac 对得上时，即使 app.vibench.dev 有了更新的版本，也先不换。用户没有感觉。
- Mac 升级完，手机下一次连上时自己下载新网页并刷新一次，没发出的内容留着。这是现有的流程。
- 等待最多 14 天（从最后一次连上这台 Mac 算起），超过就换成新网页。

**版本不一致时的提示**

| 什么时候 | 标题 | 正文 | 按钮 |
|---|---|---|---|
| Mac 比网页旧 | 这台 Mac 上的 Vibench 需要更新 | 网页已经是新版，Mac 更新之前这里不能操作。Mac 上的会话照常进行。在这台 Mac 的终端运行 `vibench upgrade`，完成后这里自动连上。 | 复制命令、重新检查 |
| Mac 比网页新，新网页正在下载 | 现有的几种说法不变 | — | — |
| Mac 比网页新，站上没有对应的网页 | 网页还没有这个版本 | Mac 上的 Vibench 比这个网站新。等网站发布后会自动恢复，现在可以在 Mac 上用浏览器打开 Vibench。 | 重新检查 |
| 一高一低 | 网页和 Mac 的版本对不上 | 先在这台 Mac 的终端运行 `vibench upgrade`，再回来重新检查。 | 复制命令、重新检查 |
| Mac 上自己的浏览器页面 | 现有说法不变（「页面版本已变化，请刷新」） | — | — |

- 版本号、构建号收进「详细信息」，默认折叠。
- 配对页的同类提示用同样的说法，另写一句「更新后再用新的配对链接」。

### 不做的事

- 不发「有新版」的推送，不自动升级。
- 不在网页上点一下就升级：要 Server 去启动升级程序，而升级会停掉 Server 自己。先看用户是不是真的觉得终端麻烦。
- 不做托管站多版本（P5b）。

### 验收标准

- [ ] 指针换成新版本后一天内，首页出现卡片；收起后同一版本不再出现，再新的版本会出现。
- [ ] 断网、指针返回乱码时，页面没有任何变化。
- [ ]（等待）已配对的手机，在网站换成新接口版本后关掉重开，照常可用；Mac 升级后自动换成新网页，草稿还在。
- [ ]（等待）接口版本没变的网页更新，手机照常立即拿到。
- [ ] Mac 比网页旧时，提示里有命令，升级完成后不用手动刷新。

## Tech Design

### 方案

| # | 决定 | 理由 / 否决的备选 |
|---|---|---|
| U1 | 检查由 Server 做，结果存在内存，Web 来问 | 手机、Mac 上看到的一致；网页自己去查会让每个浏览器都请求一次，而本机页面的 CSP 也不放行 |
| U2 | 只有通道是 `stable` 的安装才查 | dev、作者的 live 装的是 `local` |
| U3 | 「等待」由**新版本的 service worker 在安装时自己拒绝**实现 | 现有的规则就是「装不完整就失败，旧的继续用」，拒绝等于走这条已有的路。否决「装好但不接管」：所有窗口一关，浏览器就会让它接管，拦不住 |
| U4 | 拒绝的条件：页面记下的「我和 Mac 的版本相等」，且新 worker 的接口或隧道版本和它不同 | 接口没变的修复照常送达。Mac 一旦更新，页面记下的就不再相等，立即放行 |
| U5 | 记录 14 天没刷新就失效 | 留一条出路：万一旧网页坏了连不上，不会永远拒绝新版 |

### 数据变动

- `config.toml` 加 `update.check`（默认 true），启动器翻成 Server 的 `VIBENCH_UPDATE_CHECK`；`update.manifest_url` 也由本期加，同样传入，一期的 CLI 也读它。启动器另传当前的通道 `VIBENCH_CHANNEL`。
- 「以后再说」记在浏览器本地，按版本号。
- 托管页面的 IndexedDB 加一条记录 `versions`：`{schema: 1, hostId, page: {apiVersion, tunnelVersion}, host: {apiVersion, tunnelVersion}, at}`，和配对在同一个库。解除配对时一起清。

### 接口变动

- `GET /api/update` → `{ current, latest: { version, notes, affectsPhone } | null, checkedAt, error }`。`latest` 在没有新版或没查时是 null。要登录。
- `API_VERSION` 加一。

### 风险与待定

- **iOS 没有实测**。实施第 1 步先验证，通过之前不写「等待」的正式代码。任何一项不成立就停下报告用户，由用户决定换做法还是推迟 1.0.0。
- **iOS 可能清掉网站数据**。清掉以后手机拿到新网页，看到「需要更新」的提示，通行密钥还在但要重新配对，和现在一样。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `apps/web/src/lib/connection/version-notice.ts` 出全部提示文字，`version-control.ts` 决定刷不刷新，`versions.ts` 比较。`apps/web/src/hosted/PairPage.tsx` 另有一份配对时的说法。
- `apps/web/sw/sw.ts`：安装时 `shell.install().then(skipWaiting)`，一装好就接管。`shell.ts` 的 `install()` 失败时不留缓存，旧 worker 继续。
- 页面回到前台时 `ShellUpdates.check()` 让浏览器找新的 `sw.js`。Mac 比网页新时，`toNewerWeb()` 找新网页、装好、刷新一次。
- service worker 已经在读 `PairingStore`（推送用），所以读得到 IndexedDB。
- `GET /api/version` 的四个字段是固定契约，不动它。

### 逻辑变动

- **Server**：新文件 `apps/server/src/domain/update-check.ts`。启动 1 分钟后查一次，之后每 24 小时，时钟可注入。15 秒超时、64 KB 上限、只认一期定义的字段；`User-Agent` 固定写 `vibench`。失败保留上次的结果。
- **CLI**：`launcher.ts` 传三个变量；`config.ts` 加键；`vibench status` 显示是否有新版。
- **Web 卡片和菜单**：Coordinator 首页（桌面 Deck、手机列表）和应用菜单。旧版 `/v1` 不加。
- **版本提示**：改 `version-notice.ts` 的文字，动作加 `copy_command`；`PairPage.tsx` 复用同一组文字，不再各写一份。
- **等待**：
  - `PairingStore` 加 `writeVersions` / `readVersions`，格式不对当作没有。
  - 页面每次版本发现之后写一次。**写完才允许去找新网页**：`VersionControl` 触发 `search()` 之前等它落盘，否则新 worker 会按旧记录拒绝。
  - `shell.install()` 之前判断，纯函数 `holdsBack(record, mine, now)`。成立就抛错，一个文件都不下载。
  - 第一次安装（没有旧 worker 在用）不判断。

### 实施步骤

- [ ] 1.（等待）iPhone 实测。不依赖其他期，现在就能做。需要用户拿着手机
  - 一个最小的静态站：能添加到主屏幕的页面，加一个按开关拒绝安装的 service worker。放在 `tmp/`，不动产品代码。
  - iPhone 只在 HTTPS 下运行 service worker，用 Tailscale Serve 的一个空闲端口提供，已有的转发不动，测完撤掉。动之前先问用户。
  - 要看到的：

    | 做什么 | 应该看到 |
    |---|---|
    | 装好旧版，站点换成会拒绝安装的新版，打开、切后台、再打开，重复几次 | 一直是旧版页面，没有白屏 |
    | 彻底关掉 App 再打开；重启手机再打开 | 同上 |
    | 这期间发一条推送 | 照常显示，点开进旧版页面 |
    | 断网打开 | 旧版页面还能打开 |
    | 放行 | 新版装上，只刷新一次 |

  - 结果写进本 plan 目录的 `research/ios-hold.md`
- [ ] 2.（等待）`holdsBack`、记录、落盘顺序
- [ ] 3. 版本提示的文字
- [ ] 4. Server 检查、`GET /api/update`、CLI
- [ ] 5. 卡片和菜单

### 测试与验证

- **`holdsBack`**：几个例子加固定种子的 property test——接口和隧道都没变时从不拒绝；记录里两边不相等时从不拒绝；过期从不拒绝。
- **`sw-shell.test.ts`**：拒绝时不下载、旧缓存还在、旧 worker 仍回答导航；之后放行能装上。
- **浏览器测试**（`apps/web/test/build/`，Chromium 和 WebKit）：构建 A、B 接口差一，站点从 A 换到 B，主机先是 A 再是 B。断言 A 页面一直可用，主机换到 B 后恰好刷新一次。
- **`update-check`**：假时钟和假 HTTP。非稳定通道从不发请求；乱码、超时、超大、断网；请求里没有主机信息。
- **`version-notice`**：每种情况都有一句能照做的话；现有用例改断言。
- **故事**：首页卡片桌面和手机各一个，属核心页面，跑 `pnpm test:stories`。
- 动了 service worker，收尾跑 `pnpm test:hosted --changed`。改了 HTTP 契约，跑 `pnpm api:contract --record --base HEAD`。
- **真机**：iPhone 只看卡片和等待；完整流程在桌面 Chrome 的手机宽度下走。
