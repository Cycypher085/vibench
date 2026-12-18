---
created: 2026-12-17
tags:
  - release
  - install
  - upgrade
  - hosted
  - distribution
---

# 别人一行命令就能装上 Vibench 稳定版，以后知道有新版、一行命令升级

> 状态：用户已定 Q10、Q17–Q20（D4、D7），已按四期拆成 Task：一期 T12、二期 T13、三期 T14、四期 T15。
>
> 机器用角色称呼，和 `kb/docs/multi-device.md`「现有的机器」一致：**Atlas** 是开发主机，跑着作者的 live；**node** 是稳定版的验收机（SSH 别名 `node.ts`），原是 live 的子设备，2026-12-18 定为解除（D48）；**Orbit** 是另一台独立主机。
>
> 后台服务包成 `Vibench.app`（用户 2026-12-17 定，Q10、D4），由 [onboarding 一期](../2026-12-17-onboarding/app-identity.md)做；两条线的次序见「和 `Vibench.app` 的先后」。

接着[发布总 plan](../2026-11-13-release-install/index.md) 的 [P5](../2026-11-13-release-install/release-channels.md) 写，只取稳定版这一半，取代它的「阶段 A–C、E」。P5 里公开的 nightly 通道、自建指南，以及 [P5b](../2026-11-13-release-install/hosted-multiversion.md)（托管站多版本）照旧推迟。

## PRD

### 背景

- **别人装不上。** 安装脚本没有默认的下载地址，包只能在本仓库里打，再手工指定。
- **装上了也不知道怎么更新。** `vibench upgrade` 必须给一个本地的包；哪里都看不到有没有新版。
- **手机会被停用。** app.vibench.dev 只有一个版本，网页和 Mac 的接口版本必须完全相等。12 月 1 日到 17 日，接口版本从 78 涨到 133；作者每次发布都会让受邀者的手机用不了。

### 目标

- 在一台新 Mac 上，一行命令装好，并直接进入设置。
- 有新版时在界面上看得到，一行命令升级，失败自动回到原来的版本。
- 作者照常每天发自己的版本，受邀者不受影响。
- 发一个稳定版是一条命令，受邀者装到的就是作者已经在用的那个包。

### 四个问题的结论

| 问题 | 结论 |
|---|---|
| 产物怎么来、放哪 | 从作者 live 上正在跑的那个包原样提升，不重新构建。包放 **GitHub Releases**；「最新稳定版是哪个」由 **app.vibench.dev** 上的一个小文件说 |
| 安装命令 | `curl -fsSL https://vibench.dev/install.sh \| sh`，落地页上的占位地址就是正式地址 |
| 怎么更新 | 主机每天查一次，首页和菜单里出现「可以更新」；在终端运行 `vibench upgrade` |
| 托管站固定在稳定版 | app.vibench.dev 只在发稳定版时更新；作者自己改用 nightly.vibench.dev |

### 用户看到的更新过程

1. **知道有新版**：首页出一张小卡片「Vibench 1.1.0 可以更新」，有变更说明和可复制的命令。可以关掉，同一个版本不再出现；菜单里一直留着。`vibench status` 也会说。不发推送，不自动升级。
2. **升级**：在 Mac 的终端运行 `vibench upgrade`。它下载、校验、先在库的副本上试一遍，然后问「会打断 2 条正在工作的会话，升级后自动接着做。现在升级吗？」。
3. **会话**：升级要重启后台服务。
   - 正在工作的会话被打断，服务回来后自动接着做一次。
   - 在等你的会话不受影响，你回复时照常继续；没答的问题还在。
   - 会话用 `&` 放到后台的命令不保证保留。
4. **失败**：自动回到原来的版本和数据，说明原因。装好后觉得不对，用 `vibench rollback`。
5. **手机**：已经配对的手机，等 Mac 升级后自己换成新网页。Mac 没升级之前继续用旧网页，不会被停用（[做法](updates.md)）。

### 两种版本号

| | 例子 | 什么时候发 | 手机 |
|---|---|---|---|
| 常规版 | 1.1.0 | 攒了一批功能，作者自己用过几天 | 网页和 Mac 要一起换 |
| 修复版 | 1.0.1 | 稳定版上有必须马上修的问题 | 不受影响，升不升都能用 |

第一个稳定版是 **1.0.0**。修复版不许改接口、协议和表结构，发布命令会拦。

### 分期

| 期 | spec | 内容 | 1.0.0 之前必须 |
|---|---|---|---|
| 一 | [安装与升级](install-and-upgrade.md) | 安装脚本和 `vibench upgrade` 接上默认地址、校验签名者 | 是 |
| 二 | [两个托管站](hosted-sites.md) | 作者搬到 nightly.vibench.dev，app.vibench.dev 不再跟着每天的发布走 | 是 |
| 三 | [更新提示与手机](updates.md) | 可以更新的提示、版本不一致时的说法、手机等 Mac 升级 | 是 |
| 四 | [发布稳定版](publish.md) | 一条发布命令，发出 1.0.0 | — |

三必须赶在 1.0.0 之前：手机「等 Mac 升级」靠的是旧网页里已经有这段逻辑，1.0.0 没带，1.1.0 时就来不及了。

### 和 onboarding 的交接

[onboarding plan](../2026-12-17-onboarding/index.md) 和本 plan 的分界是 `vibench setup` 启动的那一刻：

- **归本 plan**：安装命令、下载、校验、装到位、启动 `vibench setup`；以后的升级和回滚、更新提示、网页与 Mac 版本不一致的提示。
- **归 onboarding**：`vibench setup` 的内容、浏览器里的向导、授权、Agent 接入；升级后多出来的检查项；`Vibench.app` 本身怎么做、怎么装到位。

### 各期都不做的事

- 不做公开的 nightly 通道、`vibench channel`、自建指南、托管站多版本。
- 不自动升级，不在网页上点一下就升级。
- 不支持 Intel Mac 和 Linux 主机，不做 Homebrew，不做公证（命令行下载的包没有隔离标记）。
- 不做下载镜像。能用 Claude 和 Codex 的网络一般都连得上 GitHub；连不上时脚本提示设代理，或手工下载后指定文件。

### 整体验收标准

- [ ] 在验收机归零后的账号里，只运行落地页上的那一行命令，进入设置，最后在手机上经 app.vibench.dev 打开（怎样才算数见[发布稳定版](publish.md)「验收机」）。
- [ ] 装着 1.0.0 的主机，在下一个版本发布后一天内，首页出现更新提示；`vibench upgrade` 不带参数就升上去。
- [ ] 升级时正在工作的会话，升级后自己接着做完。
- [ ] 升级失败的主机回到原来的版本，数据还在。
- [ ] 作者每天用 `deploy_all.sh` 发布，受邀者的手机和 app.vibench.dev 没有任何变化。
- [ ] 主机还是旧版时，已配对的手机照常可用；主机升级后，手机自己换成新网页。
- [ ] GitHub 上的 1.0.0 和作者 live 上跑过的那个包，SHA-256 相同。

## Tech Design

### 方案

```
作者每天：master ──deploy_all.sh──> 中转、live、nightly.vibench.dev
                                       │ 用过几天
发稳定版：live 正在跑的 tar ──pnpm release stable 1.0.0──> GitHub Release v1.0.0
                                                └─最后─> app.vibench.dev（网页 + release.json + install.sh）
用户：vibench.dev/install.sh、vibench upgrade、主机每天的检查
        ──> app.vibench.dev/release.json（版本、SHA-256）──> GitHub 下载包
```

| # | 决定 | 理由 / 否决的备选 |
|---|---|---|
| S1 | 包放 GitHub Releases，tag `v<版本>`，按版本号取，不用 `releases/latest` | 免费、带源码 tag，AGPL 要的对应源码就在旁边。否决放托管站的服务器：每个包约 61 MB，占中转的带宽 |
| S2 | **「最新稳定版」的唯一说法是 `https://app.vibench.dev/release.json`**，和 app 站的网页在同一个发布包里 | 安装、升级、每日检查、手机网页四处在同一刻一起换，不会出现「提示有新版，但网页还没好」。回滚网页时它也跟着回去。国内一般能直连（推测，没有实测）。取代 P5 的 T3（用 GitHub 的 latest）：那样两处各换各的 |
| S3 | `install.sh` 也在 app 站的包里，`vibench.dev/install.sh` 只是跳转过去 | 落地页用什么部署都行，改落地页也碰不坏安装脚本 |
| S4 | 稳定版取 live 正在跑的 tar，一个字节不改，只写一份新的 `release.json` | 沿用 P5 的 T4、T5。受邀者拿到的是作者真正用过的包，重新构建做不到（签名带时间戳） |
| S5 | 安装脚本和升级都核对签名团队。团队 ID 写在安装脚本里，它本来就随每个签名公开 | SHA-256 和包都由我们自己的站点说，站点被改就一起假了；签名私钥在作者的钥匙串里，是独立的一道。`codesign` 是系统自带的 |
| S6 | 构建和签名在作者的 Mac 上，不上 CI | 现有命令约 10 秒，证书不用交给 GitHub |
| S7 | app 站和 nightly 站共用一个中转 | 沿用 P5 的 T12：中转的外层消息对现行稳定版只增不改 |
| S8 | `deploy_all.sh` 留着，只把托管站换成 nightly | P5 的 T9 要用新命令取代它，是为了公开的 nightly；不做 nightly 就没有理由重写一条每天在用的脚本 |
| S9 | Dispatcher 按现状带着 Claude Agent SDK 随包分发 | 用户 2026-12-17 定（D3） |
| S10 | 包里有 `app/Vibench.app` 和两个程序，下载形态仍是一个 `.tar.gz` | 用户 2026-12-17 定（D4）。否决 dmg：要公证，也放不进一行命令 |

### 各期的依赖与并行

- 一排在 onboarding 一期的打包部分之后，见下一节。
- 二等 T10（隐私清理）合并：它正在改 `deploy/hosted/cli.ts`、`deploy_all.sh` 和部署测试。
- 三的 iPhone 实测不依赖任何人。其余代码也等 T10 合并，它在改 `launcher.ts` 和一批 Web 测试、故事。之后二、三可以并行。
- 配置键 `update.manifest_url` 由三加，一只读取，所以三先做第 4 步。
- 四依赖一、二、三，另外要等：
  - **GitHub 仓库已公开**，否则匿名下载不了。源码先公开，下载晚几天再上（D6）；这段时间 README 和落地页不放安装命令。公开前要做的见[审计报告](../../notes/2026-12-17-open-source-audit.md)；其中「下载」两项（首装核对发布者、随包带第三方声明）由一期做。
  - **onboarding 一到三期完成，而且 Atlas 已经用 `vibench service use-app` 换到新身份**。1.0.0 是 live 上的包原样提升，live 没换过去，App 就等于没被用过。
  - **Codex 和 Antigravity 也能作为 Coordinator 主会话**（D4 定为发布前完成，T9 在做 plan）。

### 和 `Vibench.app` 的先后

两条线改同一批打包和升级的文件，**先 onboarding 一期，后本 plan 一期，不并行**：

| 顺序 | 谁 | 做什么 |
|---|---|---|
| 1 | onboarding 一期第 1 步 | 真机实测授权记在 App 名下、换版本后还在 |
| 2 | onboarding 一期第 2–4 步 | 原生程序、构建和签名、`installApp` 和服务的启动方式，合并进 master |
| **交接点** | onboarding 一期交，本 plan 一期收 | 下面的清单全部成立 |
| 3 | 本 plan 一期 | 从这里起 `deploy/release/`、`upgrade.ts`、`package.ts`、`signature.ts` 归本 plan |
| 4 | onboarding 一期第 5、6 步 | `use-app` 只动服务和它自己的新文件，可以和第 3 步并行；要再改上面几个文件，先和本 plan 一期的 Worker 说 |

**交接清单**（收的一方开工前逐项核对，缺一项就退回，不自己补）：

- [ ] onboarding 一期第 2–4 步已合并进 master，测试通过。
- [ ] 带签名身份运行 `pnpm release build`，包里有 `app/Vibench.app`，标识 `dev.vibench.host`，团队和两个程序相同；`pnpm release verify` 会核对它。
- [ ] 全新的根目录里，`vibench setup` 把 App 装到 `~/.vibench/Vibench.app`，Dispatcher 由它启动。
- [ ] 从一个带 App 的版本 `vibench upgrade --from` 到另一个带 App 的版本，App 跟着换；升级失败和 `rollback` 时也换得回来。
- [ ] 升级前的签名核对（`checkSigners`）已包含 App。

本 plan 一期在此之上只加两件和 App 有关的事：安装脚本核对 App 的签名，下载来的包走同一条升级路径。

- **为什么 App 要在前**：升级由旧版本的代码执行，它只搬运自己认识的文件。1.0.0 不认识 App，1.1.0 就没法随升级把它装上；以后换身份，每个用户还要重新授权。
- **产物形态**：下载的仍是 `.tar.gz`，App 是包里的一个目录，不是 dmg，也不让用户拖进「应用程序」。装在 `~/.vibench/Vibench.app`，跟着一起升级和卸载。没有公证不影响：命令行下载的包没有隔离标记，后台服务由 launchd 启动。
- **真机实测不成立时**：onboarding 一期会停下问用户。本 plan 一期跟着停，不自己改成别的形态；二、三期照常做。

### 共享的路径归谁

| 路径 | 归 | 和谁有交叉 |
|---|---|---|
| `deploy/release/`（`app/` 除外）、`apps/cli/src/admin/{upgrade,package,signature}.ts` | 交接点之前归 onboarding 一期，之后归本 plan 一期，再之后归四期 | **先后改，不并行** |
| `deploy/release/app/`、`apps/cli/src/admin/{launchd,services,uninstall}.ts` | onboarding 一期 | 本 plan 不改 |
| `deploy/release/install.sh`、新文件 `apps/cli/src/admin/download.ts` | 一期 | onboarding 一期不改 `install.sh` |
| `apps/cli/src/admin/setup.ts` | onboarding 三期 | 本 plan 只启动它，不改 |
| `apps/cli/src/admin/{config,launcher,status}.ts` | `status` 归 onboarding 二期，另两个归三期 | 三期在 `status` 里加一行：onboarding 二期正在改就等它合并，还没开工就先加 |
| `deploy/hosted/`、`deploy_all.sh`、`apps/relay/src/main.ts` | 二期 | 四期在它之后加 app 站的两个文件 |
| `apps/web/src/lib/connection/`、`apps/web/src/hosted/`、`apps/web/sw/` | 三期 | — |
| `packages/http`、`api-contract.ts` | 三期，单独提交 | onboarding 二、三期也改；`API_VERSION` 先合并的先取号 |
| 首页的小卡片位置 | 三期先放更新卡片 | onboarding 四期的检查项卡片排在它下面 |

### 实施步骤

- [x] 用户评审，Q17–Q20 已定
- [ ] iPhone 实测「拒绝安装新网页」（三期第 1 步，现在就能做）
- [ ] 二期（T13）：[两个托管站](hosted-sites.md)（动服务器和作者的手机，先问用户）
- [ ] 三期（T14）：[更新提示与手机](updates.md)，可以和二期并行
- [ ] onboarding 一期到达交接点，交接清单全部成立
- [ ] 一期（T12）：[安装与升级](install-and-upgrade.md)
- [ ] 四期（T15）：[发布稳定版](publish.md)，发出 1.0.0（先问用户）；T71 在 node 上归零后从落地页的命令装一遍，通过后才发邀请
- [ ] 1.0.0 之后的第一个常规版：在线上看一次手机等 Mac 升级，记进 `kb/next-up.md`

### 各期都要更新的文档

`kb/docs/deployment.md`（「安装版」「一次发布全部」「托管 Web 与中转的发布」，新增「发布稳定版」）、`kb/docs/multi-device.md`（node 改作验收机）、`kb/docs/web/hosted.md`、`kb/docs/server-api.md`、`kb/docs/glossary.md`（稳定版、常规版、修复版）、根 `AGENTS.md`「正式环境」、`landing-design/AGENTS.md`（安装地址已定，由落地页的 Worker 改）。发布总 plan 的 P5 标上「稳定版部分由本 plan 接替」。

### 风险与待定

**用户已定（2026-12-17，D7）**：

| 事项 | 决定 | 写在哪 |
|---|---|---|
| 已配对的手机 | 等 Mac 升级后再换新网页。赶在 1.0.0 之前做，先在 iPhone 上实测 | [三期](updates.md) |
| 稳定版的验收机 | node，用它原来的账号，不另建账号；解除它的子设备身份（2026-12-18，D42、D48 改掉了原定的单独账号） | [四期](publish.md)「验收机」 |
| 版本号 | 从 1.0.0 开始 | [四期](publish.md) |
| 急修 | 从稳定版的 tag 开临时分支，发完就删 | [四期](publish.md)「发修复版」 |

**跨期的风险**：

- **中转跟着作者每天发布，受邀者的稳定版也连它。** 改坏外层消息会让所有人断线，二期加一组用稳定版样例跑的测试。
- **回滚之后手机会连不上**：主机退回 1.0，app 站已经是 1.1。`vibench rollback` 会提前说明，Mac 上的浏览器不受影响。
- **已经升级的库不能无损退回**：新版改过表结构时，回滚要恢复升级前的快照，之后的数据会丢。这是现有行为，命令会先说清楚。
- **iOS 上的离线外壳没有实测过「拒绝安装新版」**，三期第一步先在真机上验证。不成立就停下报告用户，1.0.0 不带着没验过的做法发。
- **验收机不是一台空白的 Mac**：node 上已有 Homebrew、代理和 Agent 程序，系统也只有一个版本。首次安装是在原账号上归零后做的，不是全新账号。它证明不了「什么都没装的 Mac」、旧版 macOS 和从没用过 Vibench 的账号，第一批受邀者里要有人补上。
