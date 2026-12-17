---
created: 2026-11-13
tags:
  - release
  - hosted
  - relay
  - channels
  - spec
---

# P5：GitHub Release 上的 stable 和 nightly、nightly 站、自建指南、提升出 1.0.0

属于[总 plan](index.md) 的第五期前半，依赖 [P3a](release-package.md)（发布包与安装）、[P3b](live-switch.md)（作者的 live 已是安装版）和 [P4](open-source.md)（仓库已经公开）。P5 按用户 2026-11-13 的决定拆成两份：本期让 nightly 站和只服务最新一个稳定版的 app 站上线；app 站同时服务多个版本的主机在 [P5b](hosted-multiversion.md)，邀请别人之前做完。

## PRD

### 背景

- **P3a、P3b 之后有了发布包，作者的 live 也用它，但还没有公开的下载地址。** 别人装不了，也升级不了。
- **作者每天部署 1 到 2 次**，这个节奏要保留下来。
- **没有邀请的用户没有托管站可用。**

### 目标

- 用户按通道从 GitHub Release 安装和升级。
- 作者用一条命令发布 nightly。稳定版由某个 nightly 原样提升而来，第一版是 1.0.0。
- 没有邀请的用户可以照着指南自建中转和托管站。

### 功能与交互

- **通道**
  - `vibench setup` 时选通道，默认 stable。
  - `vibench upgrade` 取所在通道的最新版本。
  - 换通道要明确执行命令，执行前提示：要在新的托管站上重新配对所有设备。
  - 安装命令的地址固定下来，写进 README。
- **发布 nightly（作者用）**
  - 一条命令完成：在本机用当前 master 构建发布包，装到作者的主机，发布 nightly 托管站，需要时发布中转，最后上传为 GitHub 上的 nightly 预发布。
  - 它取代现在的 `deploy_all.sh`。
  - 中间哪一步失败就停在哪一步，并说明停在了哪里。
- **提升稳定版（作者用）**
  - 选一个已经发布过的 nightly，原样提升成稳定版，版本号例如 1.0.0。不重新构建，包的内容和校验和都不变。
  - 然后发布到 GitHub Release，并让 app.vibench.dev 提供这个版本的页面。
- **托管站和主机的版本**
  - app.vibench.dev 本期只服务最新一个稳定版的主机，旧的提示升级。同时服务最近 2 个稳定版在 P5b。
  - nightly.vibench.dev 只保证最新一个 nightly 的主机，旧的提示升级。
  - 两个托管站共用同一个中转。
  - nightly 托管站有自己的页面沙箱站点，打开 HTML 产物的效果和 app 上一样。
- **作者的切换**
  - 作者的 live 改到 nightly 通道，手机等设备在 nightly.vibench.dev 上重新配对一次。
  - app.vibench.dev 改为提供稳定版。
  - 动手之前先征得用户同意。
- **自建指南**
  - 给没有邀请的用户。写清楚：用一台 Linux 服务器跑中转；托管站和页面沙箱站点用静态站提供；主机在 `vibench setup` 时填自己的地址。
  - 中转和托管站的发布包也放在 GitHub Release 上。
- **邀请**：仍由作者手工生成邀请码，发给受邀用户。P5b 上线之后才开始邀请。

### 不做的事

- 不做自动升级，不开放中转注册，不做多区域中转。
- 不做通道之间的自动迁移。换通道就要重新配对。
- 不做自建部署的自动化脚本，只写指南。
- 不做托管站多版本（P5b）。

### 验收标准

- 在一台新 Mac 上，照 README 的命令装上 stable 1.0.0，经 app.vibench.dev 配对、启动 Issue、收到推送。
- 作者一条命令发布 nightly：自己的主机、nightly 托管站和 GitHub 上的预发布同时更新到同一个构建。
- 提升出来的 1.0.0 和它来自的那个 nightly，包的校验和一致。
- 作者的手机经 nightly.vibench.dev 正常使用，推送正常，能打开 HTML 产物。
- 照自建指南在一台服务器上起好中转和托管站，一台主机经它和手机配对成功。

## Tech Design

### 现状

- **托管站的构建**：`apps/web/vite.config.ts` 的 `hostedPage()`、`serviceWorker()`、`hostedRelease()` 配合 `apps/web/build/web-build.ts`。
  - 站点地址、中转、沙箱站点是构建参数（`webBuildFrom()` 读 `VIBENCH_WEB_ORIGIN`、`VIBENCH_RELAY_URL`、`VIBENCH_SANDBOX_ORIGIN`），写进页面的 `__VIBENCH_WEB__`、`index.html` 的 CSP meta、`build.json`、`sw.js`，以及沙箱壳 `frame.js`（`build/sandbox-shell.ts` 的 `__VIBENCH_APP_ORIGIN__`）。
  - 构建号是 `VIBENCH_BUILD_ID`（发布时是 40 位 git SHA，`WEB_BUILD.build`）。
  - **页面代码里只有这几处写死的网址**：`web-build.ts` 的 `HOSTED_ORIGIN`、`HOSTED_RELAY_URL`，`deploy/hosted/cli.ts` 的 `sandboxOrigin` 和构建时传的 `VIBENCH_WEB_ORIGIN`、`VIBENCH_RELAY_URL`，`deploy/hosted/remote.py` 的 `SITE`、`SANDBOX_SITE`、`validate()` 里对 `origin`、`relayUrl` 的核对，`apps/relay/src/server.ts` 里 Origin 检查的默认值 `['https://app.vibench.dev']`。
- **托管站的发布**：`pnpm hosted build|deploy|status|rollback`（`deploy/hosted/cli.ts`，`targets.hosted` 固定 `vibench-hosted:/srv/vibench-web`）把 tar 交给 `remote.py` 的事务。
  - 解到 `releases/<40 位 SHA>`，哈希 assets 复制到共享的 `assets/`（`shared_assets()`），原子替换 `current`，探活失败切回（`transaction()`、`probe_hosted()`、`probe_sandbox()`）。
  - **旧 release 和 assets 全部保留**，Caddy 只提供 `current` 和共享的 `/assets/*`，旧 release 没有 URL。
  - 沙箱站点 `artifact.vibench.dev` 提供 `current/sandbox/` 的两个文件，响应头 CSP 来自 role 变量，必须等于 `build.json` 的 `csp`、`sandboxCsp`。
- **托管页面怎么启动**（`src/hosted/main.tsx`）：先清掉地址里的配对链接；读 IndexedDB（库 `vibench-hosted`，`src/lib/tunnel/store.ts` 的 `PairingStore`）里的配对，没有就显示「连接你的 Mac」；有就加载 `src/app/hosted-app.tsx`、建隧道（`TunnelConnection`）。
  - **知道主机版本的那一步**：Noise 握手后双方各发的第一条加密消息（版本发现，`packages/connection/src/tunnel.ts` 的 `encodeDiscovery`），页面在 `onDiscovered` 里让版本闸门重查（`version.check()`）。
  - 配对页在握手后、交出 token 之前也比一次（`src/lib/pairing/flow.ts` 的 `step: 'version'`）。
  - 版本相等才放行；不等就按 `compareVersions()` 分 `web_older`、`host_older`、`mixed`（`src/lib/connection/versions.ts`、`version-control.ts`）。
  - 比较的只有 `apiVersion` 和 `tunnelVersion`（现在 44 和 1）；发现帧是永久固定的，所以版本不一致时也读得出对方的版本。
- **离线外壳**（`sw/shell.ts` 的 `OfflineShell`，`sw/sw.ts`，`src/lib/shell-protocol.ts`、`shell-update.ts`）：`/sw.js` 作用域是 `/`，由 `current` 里的构建提供，**清单（`__VIBENCH_SHELL__`）在构建时写死，一个 worker 只管自己这一个构建**。
  - 导航直接用缓存里的 `index.html`；文件先查自己的缓存、再查接管过的前一代；`prune()` 只留这一代和前一代。
  - 页面问 `SHELL_ASK`，worker 答 `SHELL_READY{build}`；build 和页面自己的不同就是「新版本已就绪」。
  - 主机比网页新时，`VersionControl.toNewerWeb()` 让外壳去找新的 `sw.js`（`ShellUpdates.search()`），装好后 `reloadOnce()` 刷新一次。
- **推送**：`sw/handlers.ts` 的 `onPush` 经 `src/lib/push-notice.ts` 的 `pushDisplay` 显示；信封里的 `apiVersion` 和 worker 自己的不同就显示通用文案（`pushDisplay` 里的 `envelope.apiVersion !== apiVersion`）。
- **通行密钥和配对**：`rpId` 取主机配置 `VIBENCH_WEB_ORIGIN` 的主机名（`apps/server/src/auth/ingress.ts` 的 `rpOf`）。
  - 通行密钥按 `(rpId, hostId)` 存，登录核对 `row.passkey.rpId === scope.rpId`（`auth/service.ts`）。
  - 配对链接只认构建时的站点和中转（`src/lib/pairing/offer.ts` 的 `parseOffer`）。
- **中转**：`apps/relay/src/server.ts` 里 WebSocket 升级时核对 Origin，`StartOptions.origins` 没传就只许 `https://app.vibench.dev`；`apps/relay/src/main.ts` 没有传它的命令行参数。
- **现在的发布**：`deploy_all.sh` 比较 master 和线上三处（中转、live、托管 Web）的提交，按「中转 → live → 托管 Web」顺序发布，发布前整套 `pnpm test:hosted`。
- **版本号**：`API_VERSION` 44、`TUNNEL_VERSION` 1（`packages/connection/src/version.ts`）。

### 方案

**整体做法**：每个构建在 GitHub 上是一个 Release（nightly 是预发布，稳定版是正式发布），资产名固定。安装脚本和 `vibench upgrade` 按通道从 GitHub 找最新的那个。托管站分成 app（稳定）和 nightly 两个，各有自己的沙箱站点，共用中转。稳定版由 nightly 提升：发布包的内容不变，只改清单；托管站的构建是同一个提交按两个站点各构建一份，提升时取现成的 app 那份。app 站同时服务多个版本的主机在 P5b。

**关键决定**

| # | 决定 | 理由 / 否决的备选 |
|---|---|---|
| T1 | **一个构建一个 Release，tag 是 `v<版本号>`**。稳定版 `v1.0.0`；nightly 版本号 `<下一个稳定版>-nightly.<UTC 日期>.<当天序号>`，例如 `1.0.0-nightly.20261113.1`，tag `v1.0.0-nightly.20261113.1`，标预发布。下一个稳定版 = 最新稳定版的补丁号加 1（还没有稳定版时是 1.0.0），可以用 `--base` 覆盖 | 滚动的 `nightly` tag 否决：GitHub 的不可变发布（immutable releases）一旦打开，发布后的 tag 不能移动、资产不能改。每个 nightly 单独发布，两种设置下都能用。版本号符合 semver，`vibench upgrade` 在通道内按 semver 比较；稳定版 `1.0.0` 按 semver 大于它来自的 `1.0.0-nightly.*`。子设备上的命令行改成「跟主机同版本」而不是「只升不降」（P3a 的 T2），所以通道切换和回滚不会卡住它。P3a 的本地构建用 `0.16.0-local.<UTC 时间戳>`，比第一个 nightly 小 |
| T2 | **固定资产名，版本只在 tag 里**。每个 Release 都有：`vibench-darwin-arm64.tar.gz`（发布包）、`release.json`（P3a 的包外清单：版本、通道、构建号、tar 的 SHA-256；`upgrade` 不用下载整个包就知道版本和哈希）、`SHA256SUMS`、`install.sh`、`vibench-web-app.tar`（托管站的 app 变体）、`vibench-relay-linux-x64.tar.gz`；nightly 另有 `vibench-web-nightly.tar`。用 `gh release create --draft`、`gh release upload` 上传，最后 `gh release edit --draft=false` 发布 | 固定名让 `releases/latest/download/<名>` 这类地址直接可用，不用解析 JSON（刚装好的 Mac 没有 jq） |
| T3 | **按通道找最新版本，不放指针文件**。稳定版：`https://github.com/<owner>/<repo>/releases/latest/download/…`（GitHub 的 latest 只指向非预发布、非草稿的最新一个）。nightly：`GET https://api.github.com/repos/<owner>/<repo>/releases?per_page=30`（按创建时间倒序），取第一个 tag 以 `v` 开头且含 `-nightly.` 的。**固定入口**是稳定版 Release 里的 `install.sh`：`https://github.com/<owner>/<repo>/releases/latest/download/install.sh`，nightly 用 `… \| sh -s -- --channel nightly`。`vibench upgrade` 用同一套规则（CLI 里用 JSON 解析）。仓库名按 P4 定的写 | 否决「`channels` 分支上放可变的指针文件」：要多一条写路径，raw 缓存还有 5 分钟延迟，没有收益。代价：匿名 API 每 IP 每小时 60 次，安装和升级够用 |
| T4 | **构建号永远是 git SHA，版本号不进任何产物，只在包外的 `release.json` 里**。P3a 把清单拆成两份：tar 里的 `build.json`（构建号、逐文件的 SHA-256，提升时不碰）和 tar 外的 `release.json`（`version`、`channel`、`build`、`contentId`、tar 的 SHA-256）。提升时只写一份新的 `release.json`：改 `version`、`channel`，加 `promotedFrom`。Web、Server、命令行里已经写进去的构建号是 SHA，提升前后相同，所以不用为「原样」改任何构建流程 | 总 plan 的风险条说「构建号要改成读包清单」，调研后不需要：那条的前提是构建号含版本，而这里构建号一直是 SHA。托管页面显示的版本号到 P5b 取自站点的 `supported.json`，不写进产物 |
| T5 | **「原样」就是 tar 字节相同**：提升出的 Release 上传的 `vibench-darwin-arm64.tar.gz` 就是来源 nightly 的那个文件，SHA-256 相同，正是 PRD 验收的字面意思；不同的只有 `release.json` 和随之重算的 `SHA256SUMS` | 靠 P3a 的 T1（清单拆到包外）。否决「清单在包里、提升时重打包，只比 payload」：PRD 的字面要求做不到，还要保证重打包可复现 |
| T6 | **托管站每个提交构建两份**：`nightly` 变体（站点 nightly.vibench.dev、沙箱 artifact-nightly.vibench.dev）和 `app` 变体（app.vibench.dev、artifact.vibench.dev）。两份都作为 nightly Release 的资产上传，nightly 站部署第一份；**提升时取 `vibench-web-app.tar` 原样部署到 app 站，不重新构建**。托管页面的站点、中转、沙箱源是构建时写死的安全约束（`kb/docs/web/hosted.md`「构建产物」：页面从不按地址栏或主机的说法换站点），所以同一份产物不能同时属于两个站点 | 否决「页面运行时读 `location.origin`」：放松了 CSP、配对链接的校验和沙箱壳的写死源，改动大而且削弱安全约束。否决「提升时重新构建」：违背「不重新构建」，而且要冒构建不可复现的险 |
| T7、T8 | **托管站多版本挪到 [P5b](hosted-multiversion.md)**（那里的 M1、M2） | 用户 2026-11-13 决定拆分 |
| T9 | **一条命令 `pnpm release`** 取代 `deploy_all.sh`：`nightly`（构建、装本机、发布 nightly 站、必要时发布中转、发布 Release）、`promote`（提升）、`verify`、`status`、`prune`。每一步的结果写进 `tmp/release/<版本>/state.json`，失败后可以 `--resume` 接着做 | 一个入口，状态可见 |
| T10 | **自建的人自己构建托管站，不提供预构建包**。中转的 Linux 包放在 Release 里（T2）。两者理由见「自建指南」 | 托管站的站点、中转、沙箱源和 CSP 是构建时写死的（T6 的理由），预构建的包要么只能用一组网址，要么要提供改写产物并重算哈希的工具，两者都不如让他们照指南构建 |
| T11 | **换通道 = 换托管站，所有设备重新配对**，不迁移。旧站点下注册的通行密钥和登录因为 `rpId` 不同，在新站点下核对不通过（`auth/service.ts` 的 `rpId` 核对），不用额外代码；旧的行留在库里，设备页里可以移除 | 与总 plan 的 D12 一致 |
| T12 | **中转对受支持的稳定版保持兼容**（总 plan 的 D12）。中转跟着 nightly 发布，而连它的有稳定版的主机和页面。从 1.0.0 提升那一刻起：`RELAY_PROTOCOL` 不直接改；外层消息（首消息、control、服务端消息）只加可选字段，不删、不改含义。确实要改 `RELAY_PROTOCOL` 时分三步：中转先同时认新旧两个版本 → 新版本随稳定版发出去 → 最旧的受支持稳定版也用上新版本之后，中转才去掉旧的 | 现在双方对 `relayProtocol` 是严格相等的判断（`packages/connection/src/relay.ts` 的 `z.literal(RELAY_PROTOCOL)`），一改，所有还没升级的稳定版主机和它们的页面当场断开，而且没有版本闸门能给出提示。否决「每个通道一个中转」：多一套服务器、邀请和名单，现在没有必要；真要做不兼容的改动而三步走不通时再起 |

### 数据变动

- **新的共享常量** `packages/connection/src/channels.ts`（入口 `@vibench/connection/channels`，没有依赖，不进 API 与隧道的指纹）：`CHANNELS = { stable: { webOrigin: 'https://app.vibench.dev', sandboxOrigin: 'https://artifact.vibench.dev' }, nightly: { webOrigin: 'https://nightly.vibench.dev', sandboxOrigin: 'https://artifact-nightly.vibench.dev' } }`，`RELAY_URL = 'wss://relay.vibench.dev/ws'`，`DEFAULT_CHANNEL = 'stable'`，`RELEASE_REPO`（`<owner>/<repo>`，P4 定）。`web-build.ts` 的 `HOSTED_ORIGIN`、`HOSTED_RELAY_URL`，`cli.ts` 的 `sandboxOrigin`，`remote.py`（读一份由 `cli.ts` 随命令传入的站点档案，不自己再写）都改成引用它。
- **主机配置**（P3a 的 `config.toml`，键名以 P3a 为准）：`channel`（`stable` 或 `nightly`）、`web_origin`、`relay_url`。`vibench setup` 选通道时按 `CHANNELS` 填 `web_origin`；自建的人手填，同时 `channel` 仍然决定从哪里取更新。
- **包清单**（P3a 的两份）：tar 里的 `build.json` 不变；tar 外的 `release.json` **允许多一个可选键 `promotedFrom`**（P3a 的解析不能拒绝它）。
- **托管站的服务器目录**：nightly 站和 app 站同样的形状（`releases/`、`assets/`、`current`）。`meta/`、`supported.json` 在 P5b。
- **`build.json` 不变**（不加版本号）。
- **GitHub 上**：Release 和资产如 T1、T2。Release 说明里写版本、SHA、`promotedFrom`、发布包的 SHA-256。

### 逻辑变动

**1. 构建参数与站点档案（`apps/web/build/web-build.ts`、`deploy/hosted/cli.ts`、`deploy/hosted/remote.py`）**
- `web-build.ts` 的默认值引用 `CHANNELS.stable`；构建参数不变（`VIBENCH_WEB_ORIGIN`、`VIBENCH_RELAY_URL`、`VIBENCH_SANDBOX_ORIGIN` 已经是自建要用的接口）。
- `cli.ts` 的 `targets.hosted` 变成站点档案表：`app`（根 `/srv/vibench-web`，来源 `CHANNELS.stable`，保留 2 个稳定版）和 `nightly`（根 `/srv/vibench-web-nightly`，来源 `CHANNELS.nightly`，保留最新 1 个）。`pnpm hosted build|deploy|status|rollback` 都加 `--profile app|nightly`（默认 `app`，行为不变）。
- `build --profile` 用该档案的三个参数构建，产物 `tmp/releases/hosted-<档案>/<SHA>.tar`。新增 `build --origin <网址> --relay-url <wss> --sandbox-origin <网址> --out <文件>`：不连服务器，给自建的人用（档案 `custom`），`build.json` 的 `origin` 校验用传入的值。
- `deploy` 的 `--profile` 决定 SSH 目标的根目录；`remote.py` 的 `ROOTS`、`SITE`、`SANDBOX_SITE`、`validate()` 里的 `origin`/`relayUrl`/`sandboxOrigin` 核对都按档案来；本机演练（`--local-target`）不变。
- `PRIVATE_PATHS`、`NOT_THE_SANDBOX` 保持。

**2. 中转（`apps/relay/src/main.ts`、`server.ts`）**
- `main.ts` 的 `parseArgs` 加可重复的 `--origin <网址>`，传给 `startRelay({ origins })`；不传时行为不变（只许 app）。每个值必须是 https 源（环回可以 http），格式不对启动失败。
- **兼容（T12）**：`packages/connection/fixtures/` 里加一份「最旧的受支持稳定版」的外层消息样例（`relay.stable.ts`：那个版本的主机和页面会发的首消息、control，以及它们要能读懂的服务端消息），`apps/relay/test` 加一组用例：现在的中转接受这些首消息和 control，发给它们的服务端消息能被那份样例对应的 schema 读懂。样例在第一次 `promote` 时从 1.0.0 的 `fixtures/relay.ts` 复制出来，以后每次提升时由 `pnpm release promote` 提示更新成「最近 2 个稳定版里较旧的那个」。规则写进 `packages/connection/AGENTS.md`（`relay` 入口那一段）和 `apps/relay/AGENTS.md`：改外层契约之前先看这份样例还过不过。
- 测试：`apps/relay/test` 里加两个源都放行、第三个源被拒的 WS 升级用例。改的是中转，要发布中转（`RELAY_PATHS` 命中），对应 `test:hosted` 的 `relay-slow` 和 e2e 规则已覆盖（`apps/e2e/src/hosted-changes.ts`「中转」）。

**3. 托管页面**：本期不改。app 站和 nightly 站都只服务各自最新的构建；按主机版本选构建在 P5b。

**4. 发布工具 `deploy/release/`（新，Node，`pnpm release`，根 `package.json` 加脚本，单独提交）**
- `version.ts`：生成 nightly 版本号（当天的序号取 `gh release list` 和本机 `tmp/release/*/state.json` 里出现过的最大值加一：上传排在最后，本机可能有已经装上但还没发布成功的版本，不能和它撞号）；semver 比较；`next stable`。
- `assets.ts`：组装资产、算 `SHA256SUMS`、对上传后 GitHub 返回的资产摘要核对。
- `nightly.ts`：见第 6 条。`promote.ts`：见第 7 条。`verify.ts`（`pnpm release verify <nightly> <stable>`：下载两个 Release 的资产，打印并比较发布包、托管站包、中转包的 SHA-256，以及两份 `release.json` 的差别）、`status.ts`、`prune.ts`。
- 路径规则（`RELAY_PATHS`、`WEB_PATHS`、`LIVE_PATHS` 原样从 `deploy_all.sh` 搬来，另加它们的并集 `NIGHTLY_PATHS`，用来判断相对上一个 nightly 有没有要发的）放 `deploy/release/paths.ts`，有单元测试。
- 删除 `deploy_all.sh`；`kb/docs/deployment.md` 与根 `AGENTS.md` 里的引用一起改。

**5. 安装与升级的默认地址（`apps/cli`、`install.sh`，文件属于 P3a，这里只定接口）**
- 按 T3 的规则解析最新版本：`install.sh` 用 `curl` 加 `sed`/`grep`（不依赖 jq），CLI 用 JSON；下载 `release.json` 和 `vibench-darwin-arm64.tar.gz`，核对 tar 的 SHA-256 与 `release.json` 一致，再按包内 `build.json` 逐文件核对；支持 `HTTPS_PROXY`。
- `vibench setup` 选通道（默认 stable）；`vibench upgrade` 取 `config.toml` 的 `channel` 的最新；P3a 已有的 `--from <包或网址>` 不变。
- 新子命令 `vibench channel [stable|nightly]`：不带参数显示当前通道；带参数先打印「会换到 <新站点>，所有设备（手机、其他浏览器）要在新站点重新配对，旧站点上的通行密钥和推送不迁移」，要求确认或 `--yes`，然后改 `channel`，当 `web_origin` 等于旧通道的默认值时改成新通道的（自建的地址不动），重启 Server（`web_origin` 启动时读）；之后建议立即 `vibench upgrade`，并打印新的配对链接。**从 nightly 换到 stable 时**，先取 stable 最新的 `release.json` 比一下：它的版本比现在装的旧，就在提示里写明「stable 的最新版本比你现在的旧，换过去之后要等下一个稳定版才能升级；现在这个版本的页面只在 nightly 站上有，换了以后托管站会提示版本不一致」，要求再确认一次。真去装那个更旧的包时，由 P3a 的降级保护（迁移条数比库里少就拒绝）挡住，不会让旧 Server 跑在新表结构上。

**6. 一条命令发布 nightly（`pnpm release nightly [--yes] [--resume] [--skip-relay] [--force]`）**

前置检查（任何一项不过就不动）：在 master 上；HEAD 已推送到远端（Release 的 tag 要指到远端存在的提交）；`gh auth status`；`VIBENCH_HOSTED_HOST`（P4 的 T7 起主机名只从这个环境变量来）已设置且 `ssh` 可连；距上一个 nightly 没有相关路径的改动就退出（`--force` 例外）。然后打印计划并确认，计划里写明：版本号、要不要发布中转（线上中转的提交对 `RELAY_PATHS`，用 `pnpm relay:release status` 取）、要不要装本机（本机 `vibench status` 的构建对 `LIVE_PATHS`）、要不要发布 nightly 站（站点的 `current` 对 `WEB_PATHS`）。中转、本机、nightly 站各自无改动就跳过，**Release 总是发**。

| 步 | 做什么 | 失败时 |
|---|---|---|
| 1 检查 | 整套 `pnpm test:hosted`（中转或托管站要发布时，同现在的 `deploy_all.sh`，约 8 分钟） | 什么都没动 |
| 2 构建 | 对 `git archive <SHA>` 构建：发布包（P3a 的构建命令，`--version`、`--channel nightly`）、托管站两个变体、中转 bundle | 什么都没动，临时目录删掉 |
| 3 中转 | `pnpm relay:release deploy`（自带发布前快照、探活失败自动切回） | 停；中转已回到原版本 |
| 4 本机 | `vibench upgrade --from <包> --yes`（P3a：停服务、快照、切换、健康检查，失败自动回原版本） | 停；说明本机留在原版本，**中转已是新版本**，给出 `pnpm relay:release rollback <SHA>` 的命令 |
| 5 nightly 站 | `pnpm hosted deploy --profile nightly --version … --channel nightly`（事务自带探活、失败切回） | 停；列出已完成的 3、4，给出回滚命令 |
| 6 草稿 | `gh release create v<版本> --draft --prerelease --target <SHA>`，上传全部资产，核对 GitHub 返回的资产摘要 | 作者自己的三处已经是新版本，只是 Release 没发出去：草稿留着，`--resume` 续传，不用重新构建 |
| 7 发布 | 草稿改成正式发布，核对 `releases?per_page` 的第一个 nightly 就是它 | `--resume` 只做这一步 |
| 8 汇总 | 打印中转、本机、nightly 站、Release 的版本和 SHA，三处 SHA 相同才算成功 | 只报告 |

- **上传排在作者自己的三处之后**：一个 nightly 的资产有几百 MB，要经代理传到 GitHub，是整条命令里最慢、最容易断的一步。放在前面，作者每天一两次的部署都要先等它；放在后面，上传失败不耽误自己用，之后 `--resume` 补上。
- 别人能看到的 nightly 仍然一定是已经在作者的主机和 nightly 站上跑起来的那一个：先草稿、最后公开，第 6、7 步之前别人什么都看不到。
- 上传一直没补上时，下一次 `pnpm release nightly` 开始前提示「上一个版本 <版本> 还没发布」，让作者选先补发还是放弃它（放弃就删草稿；它不会被提升，因为提升只认已发布的 Release）。
- 步骤 3 到 5 的失败都不自动回滚前面已成功的步骤（它们各自有回滚命令，且中转向后兼容），只停下来说明。
- `state.json` 记每一步的状态和产物路径；`--resume` 跳过已完成的步骤、核对产物哈希没变。

**7. 提升（`pnpm release promote <nightly 版本或 tag> --version 1.0.0 [--yes]`）**
- 检查：来源是 nightly Release；`--version` 比最新稳定版高、不含预发布标记；来源的 nightly 站部署成功过（`pnpm hosted status --profile nightly` 里有这个 SHA，或 `--force`）。
- 做法：
  1. `gh release download` 来源的资产，核对 `SHA256SUMS`；
  2. 写新的 `release.json`：从来源的复制，只改 `version`、`channel`，加 `promotedFrom`；不解开、不重打发布包；
  3. **验证「原样」**：要上传的 `vibench-darwin-arm64.tar.gz`、`vibench-web-app.tar`、中转包与来源资产的 SHA-256 相同；新旧 `release.json` 只有这三个键不同；
  4. 草稿 Release（`v1.0.0`，非预发布，`--target` 为同一个 SHA，说明里写 `promotedFrom`），上传 `vibench-darwin-arm64.tar.gz`、`release.json`、`SHA256SUMS`、`install.sh`、`vibench-web-app.tar`、`vibench-relay-linux-x64.tar.gz`；
  5. 本机演练 `app` 档案（`--local-target` 加 Caddy）；
  6. 部署到 app 站（`pnpm hosted deploy --profile app --version 1.0.0 --channel stable`，用来源资产里的 `vibench-web-app.tar`）；
  7. 发布 Release，标为 latest。
- 失败的停法与 nightly 一样；6 之前都可以放弃，什么线上的东西都没动。

**8. 托管站和 VPS 的需求清单（由 deploy 仓库里的会话执行，先经用户确认，见根 `AGENTS.md`「托管 Web 与中转的发布」；这里不写补丁）**
- **DNS**：`nightly.vibench.dev`、`artifact-nightly.vibench.dev` 的 A 记录指向 vibench-hosted（仅 DNS、TTL 300，和 app 一样）。
- **`vibench-web` role 变成两个站点**（各自的变量：根目录、页面域名、沙箱域名、CSP）：
  - nightly：`/srv/vibench-web-nightly/{releases,assets,current}`，`vibench-web` 用户拥有，Caddy 只读；`nightly.vibench.dev` 和 `artifact-nightly.vibench.dev` 两个 vhost，访问日志各一份；
  - nightly 的 CSP 变量：页面 `vibench_web_nightly_csp`（`frame-src` 是 `https://artifact-nightly.vibench.dev`，`connect-src` 是 `wss://relay.vibench.dev`）、沙箱 `vibench_web_nightly_sandbox_csp`（`frame-ancestors https://nightly.vibench.dev`）；值必须与 `pnpm hosted build --profile nightly` 产出的 `build.json` 的 `csp`、`sandboxCsp` 逐字相同；
  - `/etc/hosts` 本机探活条目加两个新域名。
- **中转**：`vibench-relay.service` 的 `ExecStart` 加 `--origin https://app.vibench.dev --origin https://nightly.vibench.dev`。**先发布带 `--origin` 的中转，再改 unit**，顺序反了会因为不认识的参数起不来（`main.ts` 的 `parseArgs` 默认严格）；两次重启各让隧道断一次。
- `pnpm test:publish`（`deploy/test/hosted.test.ts`）读这些 role，要扩成两个站点的渲染核对和 CSP 逐字核对。
- 不要求：备份（托管站无状态）、站外监控（用户的既有决定，nightly 同样不加）。

**9. 自建指南（`docs/self-hosting.md`，P4 已定了公开文档的位置就放那里；README 链接过去）**
- 前提：一台能开 80/443 的 Linux x64 服务器、两到三个域名（中转、托管站、页面沙箱站点，后两个必须是不同的源）、Caddy、一台 Mac 主机。
- **中转**（从 Release 取 `vibench-relay-linux-x64.tar.gz`，自带固定版本的 Node 24，不装 Node）：核对 `SHA256SUMS`；解到 `/opt/vibench-relay/releases/<SHA>`、`current` 符号链接；systemd unit 示例（取现行 unit 的加固项，`--port 3470 --trust-proxy --origin https://<托管站>`）；Caddy 只反代 `/ws`、`/healthz` 并**覆盖 `X-Real-IP`**；`relay-admin invite create` 发邀请码。
- **托管站和沙箱站点**：
  - 在一台有 Node 24 和 pnpm 的机器上，克隆仓库、检出对应的 tag，运行 `pnpm hosted build --origin https://<托管站> --relay-url wss://<中转>/ws --sandbox-origin https://<沙箱站点> --out web.tar`；
  - 上传解开：`releases/<SHA>/`、哈希 assets 复制到共享 `assets/`、`current` 符号链接，不删旧的 assets 和 release；
  - Caddy 示例：页面站点（`/api` 等路径 404、`/assets/*` 来自共享目录且 immutable、其余回落到 `current/index.html`、`no-cache`）和沙箱站点（只答 `/frame.html`、`/frame.js`）；**两处 CSP 响应头的值从 `build.json` 的 `csp`、`sandboxCsp` 原样取**（指南给出取值的命令），换构建时同时更新；
  - 升级的次序：先发布新的托管站，再升级主机（反过来会先看到「网页还没有新版本」，等站点发布后自动恢复）。
- **主机**：`vibench setup` 选「自建」，填中转地址和托管站地址；`vibench upgrade` 仍从 GitHub 取同一通道。
- 指南里声明范围：不提供自动化脚本；中转只有 Linux x64 的包；站点不做多版本（可选：保留旧 release，按本期的目录形状）。

### 实施步骤

**阶段 A：常量、构建参数与中转**
- [ ] `packages/connection/src/channels.ts` 与 `package.json` exports、单元测试（常量、`webOrigin` 与 `sandboxOrigin` 不同源）。
- [ ] `web-build.ts`、`deploy/hosted/cli.ts`、`remote.py` 引用常量，`--profile app|nightly` 与 `build --origin …` 自建构建；`pnpm test:publish` 通过。
- [ ] `apps/relay` 的 `--origin`（测试先行）；`pnpm test:hosted --changed`。
- [ ] 中转兼容（T12）：`fixtures/relay.stable.ts` 的机制和 `apps/relay/test` 的兼容用例（1.0.0 之前样例就取当前的 `fixtures/relay.ts`，用例先通过）；`packages/connection/AGENTS.md`、`apps/relay/AGENTS.md` 写规则；`promote` 里加更新样例的提示。
- [ ] 提交：根配置（`package.json` 脚本）单独一个。

**阶段 B：发布工具和通道**
- [ ] `deploy/release/` 的 `version.ts`、`assets.ts`、`paths.ts`（测试先行：版本号生成、semver 比较、路径判断）。
- [ ] `nightly.ts`、`promote.ts`（测试先行，用假的 `gh`/`ssh`/构建命令：步骤次序、每一步失败时停在哪、`--resume`、`promote` 在任何一个包与来源的 SHA-256 不同时拒绝）。
- [ ] 与 P3a 对齐接口：构建命令、`release.json` 的 `promotedFrom`、`install.sh` 与 `vibench upgrade`/`channel`/`setup` 的通道解析（假的 GitHub 本机服务器测试）。
- [ ] 删 `deploy_all.sh`，更新 `kb/docs/deployment.md`、根 `AGENTS.md`、`apps/cli/AGENTS.md`。

**阶段 C：服务器与站点（每一项先问用户）**
- [ ] 用户确认 DNS 记录；由 deploy 仓库里的会话按「逻辑变动 8」改 role 并应用（先 `--check --diff`），先 `pnpm test:publish`。
- [ ] 发布带 `--origin` 的中转，然后改中转 unit。
- [ ] 用 `--local-target` 加本机 Caddy 演练 nightly 档案的整套事务，然后向 nightly 站首次部署。

**阶段 D：自建指南**
- [ ] 写 `docs/self-hosting.md`；在一台干净的 Linux 服务器上照着做完（见测试第 6 条）。

**阶段 E：上线与切换（每一步先问用户）**
- [ ] 第一次 `pnpm release nightly`（先 `--dry-run` 看计划）。
- [ ] 作者切换：见下面「切换步骤」。
- [ ] 作者自己在 nightly 上用几天，观察。
- [ ] `pnpm release promote … --version 1.0.0`；app 站切到稳定版。
- [ ] 在干净的 macOS 用户账号上照 README 装 1.0.0，走完整条路径。
- [ ] 文档：`kb/docs/deployment.md`、`kb/docs/web/hosted.md`、`kb/docs/glossary.md`（通道、nightly）、`kb/docs/multi-device.md`、根 `AGENTS.md`。

**切换步骤（作者的 live 到 nightly，app 站改为稳定版）**
1. 前提：中转已放开 nightly 的 Origin（阶段 C），nightly 站和沙箱站点已上线并通过 `pnpm test:publish`。
2. 发第一个 nightly（`pnpm release nightly`）：本机装上，nightly 站有页面。此时 app 站仍然是切换前的老构建（S0），作者的手机仍连它。
3. 在作者的主机上 `vibench channel nightly --yes`：`web_origin` 变成 `https://nightly.vibench.dev`，Server 重启；设备页里旧站点的设备（手机、其他浏览器）不能再登录。**这一步之后手机必须重新配对。**
4. 手机（和其他浏览器）打开 nightly.vibench.dev，用新的配对链接配对、注册通行密钥、添加到主屏幕、开启通知；删掉旧的 app.vibench.dev 主屏幕图标。
5. 在 nightly 上用几天，确认推送、HTML 产物（nightly 的沙箱站点）。
6. 提升 1.0.0 并发布到 app 站：此时 app 站的 `current` 从 S0 变成 1.0.0 的构建；S0 的文件保留。作者此时已经不在 app 站上，没有主机被这次切换影响。
7. 邀请别人要等 P5b 上线：本期的 app 站只服务最新一个稳定版，受邀用户的主机一落后就用不了。

### 测试与验证

遵守根 `AGENTS.md`「测试」：改的过程中只跑相关文件；收尾 `pnpm test --changed` 和 `pnpm typecheck`；动了中转、隧道、托管外壳、service worker、Web 构建配置，就跑 `pnpm test:hosted --changed`（规则在 `apps/e2e/src/hosted-changes.ts`，它说不跑就不跑）；`deploy/` 改了跑 `pnpm test:deploy` 和 `pnpm test:publish`。不为这期跑 `test:all`，除非是分期的最终验收。

| PRD 验收 | 自动测试 | 实机 / 人工 |
|---|---|---|
| 1 新 Mac 照 README 装 stable 1.0.0，经 app 站配对、启动 Issue、收到推送 | `deploy/release` 的版本号与通道解析；`install.sh` 和 CLI 的解析对一个假的 GitHub（本机 HTTP 服务器模拟 `releases/latest/download` 重定向和 `releases?per_page`）：stable 取稳定版、nightly 取最新 nightly、没有 nightly 时报错、预发布不会被 stable 取到；`vibench channel` 的提示和 `web_origin` 联动 | 在干净的 macOS 用户账号上走：README 的命令 → `vibench setup` → 手机经 app.vibench.dev 配对 → 启动一个 Issue → 收到推送。这是阶段 E 的最后一步 |
| 2 一条命令发布 nightly，本机、nightly 站、Release 同一个构建 | `nightly.ts` 用假的 `gh`/`ssh`/构建命令：全成功时的次序（上传在中转、本机、nightly 站之后）；每一步失败时停下的位置、输出里的「停在第几步」和回滚命令；上传失败时前三处保持新版本、`--resume` 只补上传和发布；上一个版本没发布时下一次运行先提示；版本序号不和本机未发布的版本撞号；`--resume` 从中断处继续；无相关改动时退出；计划判断（中转/本机/站点各自要不要） | 作者真实执行一次，核对 `vibench status` 的构建、`pnpm hosted status --profile nightly` 的 `current`、Release 里 `release.json` 的 `build` 是同一个 SHA |
| 3 提升出的 1.0.0 与来源 nightly 包的校验和一致 | `promote.ts` 用小型假资产：新 `release.json` 只改三个键；三个包原样上传、SHA-256 与来源相同；任何一个包被换掉、`release.json` 多改一个键，都拒绝 | 真实提升后运行 `pnpm release verify <nightly> <stable>`，发布包、`vibench-web-app.tar` 和中转包的 SHA-256 两边相同 |
| 4 手机经 nightly 站正常使用、推送、HTML 产物 | 中转 `--origin` 的两源用例；`web-build.ts` 在 nightly 档案下的 `build.json`/CSP/`frame.js` 写死的源（`apps/web/test/build/hosted-build.test.ts` 加 nightly 档案用例）；`test:publish` 对 nightly 站点两个 vhost 的渲染与 CSP 核对；e2e 沙箱检查（`hosted-sandbox`）带非默认的页面源 | 作者的 iPhone 在 nightly.vibench.dev 上重新配对、开启通知收到推送、打开一份 HTML 产物（设计稿）能运行 |
| 5 照自建指南起中转和托管站，主机经它配对成功 | `build --origin … --out` 产出的 `build.json` 的值与参数一致，`validate` 对 `custom` 档案的核对；中转包能在 Linux 上自检（现有 smoke） | 在一台干净的 Linux 服务器上完全照 `docs/self-hosting.md` 做，主机用 `vibench setup` 选自建，手机配对成功。**用哪台机器要用户定**（风险第 6 条） |
| 通道（setup 选通道、upgrade 取所在通道、换通道前提示） | `vibench channel` 的提示文字、确认、`web_origin` 联动、自建地址不被覆盖；`upgrade` 只取所在通道 | 作者的切换步骤 3 是它的实机验证 |

另外：`prune`（保留最近 30 个 nightly 和所有被提升引用的）用假 `gh` 测试。

### 风险与待定

1. **需用户决定：自建的托管站要不要提供预构建的包。** PRD 写「中转和托管站的发布包也放在 GitHub Release 上」，本设计（T10）只给中转的 Linux 包，托管站要自建的人自己构建：页面的站点、中转、沙箱源和 CSP 是构建时写死的安全约束，一份预构建的包只对一组网址有效。Release 上的 `vibench-web-app.tar` 只能用于 app.vibench.dev。推荐按 T10 做，把 PRD 这句改成「中转的包放在 GitHub Release 上，托管站照指南从对应的 tag 构建」；不同意的话要另做一个「改写网址并重算哈希」的工具。
2. **「包的校验和一致」已按字面做到**：P3a 的 T1 把版本和通道拆到包外的 `release.json`，提升时 tar 一个字节不变（T5）。代价是安装和 `upgrade --from` 都要同时拿到 tar 和 `release.json` 两个文件，P3a 已按这个形状设计。
3. **app 变体在 nightly 阶段从没被部署过。** 它和 nightly 变体同一份代码，只有网址、CSP 不同；靠 `build.json` 的校验（`origin` 等于档案）和提升前的本机 Caddy 演练兜底，没有线上流量验证过。
4. **GitHub 的可达性和上传量。** 作者的网络走 Clash，`gh` 与 `curl` 要能用代理；一个 nightly 的资产大约几百 MB（Node、Bun 编译的二进制），一天发 1 到 2 次，上传是整条命令里最慢的一步，所以排在作者自己的三处之后，失败了用 `--resume` 补（逻辑变动 6）。`prune` 保留最近 30 个，删 Release 时用 `--cleanup-tag`。**如果将来打开仓库的 immutable releases，要先确认已发布的 Release 还能被删除**（本设计先草稿后发布，不受影响；已发布的 Release 能否删除没有核实）。
5. **不做签名。** 只有 `SHA256SUMS` 和清单里逐文件的哈希，信任根是 GitHub 的 TLS。以后要加可以放 `SHA256SUMS.minisig`，`install.sh` 里放公钥；现在不留接口。
6. **自建指南要在一台干净的 Linux 机器上走一遍，用哪台需要用户决定。** 备选：legacy-web（已停站的新加坡机，保留着）或用户另给的机器。本期不会碰 vibench-hosted 做这件事。中转包只有 Linux x64。
7. **匿名调用 GitHub API 有每 IP 每小时 60 次的限制**，只影响 nightly 通道的解析；`vibench upgrade` 失败时给出提示并支持 `GITHUB_TOKEN`。
8. **中转兼容是长期义务（T12）。** 从 1.0.0 起，改中转的外层契约要先过「最旧的受支持稳定版」的样例。样例和用例能挡住改坏消息格式，挡不住行为上的不兼容（限流、准入规则变严）；这类改动发布前，用一台装着稳定版的主机实测一次。P5b 之前 app 站只服务最新一个稳定版，「受支持」就是这一个；P5b 之后是最近 2 个。
9. **和总 plan 的关系**：D1–D14 无冲突。D7、D8 已按 P3a 的两份清单和 semver 版本号改写；总 plan「跨期的风险」里原样提升那一条也已改成 P3a、P5 的解法（构建号一直是 SHA）。
