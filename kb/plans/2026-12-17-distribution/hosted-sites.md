---
created: 2026-12-17
tags:
  - hosted
  - relay
  - deploy
---

# 二期：作者搬到 nightly.vibench.dev，app.vibench.dev 只在发稳定版时更新

> 属于[分发总 plan](index.md)。取自 [P5 的 spec](../2026-11-13-release-install/release-channels.md)「逻辑变动」1、2、8 和「切换步骤」，删掉了公开 nightly 要的部分。

## PRD

### 背景

`deploy_all.sh` 每次都把 master 的网页发到 app.vibench.dev。受邀者的 Mac 装的是稳定版，接口版本对不上，手机就停用。一个地址只能放一个版本，所以作者要有自己的地址。

### 目标

作者照常每天发布，发到 nightly.vibench.dev；app.vibench.dev 停在稳定版，只有发布稳定版的命令能动它。

### 功能与交互

- **作者**：`deploy_all.sh` 的用法不变，计划里「托管 Web」写明是 nightly.vibench.dev。
- **作者的手机和其他浏览器**要在新地址上重新配对一次：打开新的配对链接，注册通行密钥，添加到主屏幕，开通知，删掉旧图标。旧地址上的登录不能带过来。
- **受邀者**：没有任何变化。nightly.vibench.dev 不写进任何公开的文档；别人打开它也只是一个连不上的网页。
- **打开 HTML 产物**在两个地址上效果一样。

### 不做的事

- 不做通道的概念：没有 `vibench channel`，设置里也不出现。作者用现有的配置命令改一次地址。
- 不给 nightly 站加监控和备份，和现在的 app 站一样。

### 验收标准

- [ ] `deploy_all.sh` 发布之后，app.vibench.dev 的版本没有变。
- [ ] 作者的 iPhone 在 nightly.vibench.dev 上能用、能收到推送、能打开 HTML 产物。
- [ ] 连着 app.vibench.dev 的主机和连着 nightly.vibench.dev 的主机，同时经同一个中转正常使用。
- [ ] 中转拒绝这两个地址以外的网页。

## Tech Design

### 方案

| # | 决定 | 理由 / 否决的备选 |
|---|---|---|
| H1 | 发布工具加站点档案 `app`、`nightly`，**没有默认值，必须写明** | P5 原定默认 `app`。现在 app 站是受邀者在用的，手误发错的代价最大 |
| H2 | 每个站点各有自己的沙箱站点 `artifact.vibench.dev`、`artifact-nightly.vibench.dev` | 沙箱壳和页面的地址在构建时互相写死，是安全约束 |
| H3 | 中转用可重复的 `--origin` 启动参数放行两个网页地址 | 现有的 `StartOptions.origins` 已经支持，只缺命令行入口 |
| H4 | **中转对现行稳定版保持兼容**：外层消息只加可选字段；`RELAY_PROTOCOL` 不直接改 | 双方对它是严格相等判断，一改受邀者当场全断，也没有界面能说明原因 |
| H5 | 发布工具只认固定的 SSH 别名 `vibench-hosted`，两个站点和中转都用它；真实地址由维护者写在本机的 SSH 配置里 | 采纳隐私清理（T10）的建议。仓库公开后不出现真实机器，发布工具原有的「目标不对就拒绝」也还在。取代 P5 里用环境变量传主机名的做法 |
| H6 | 读服务器配置的测试用 `VIBENCH_DEPLOY_DIR` 指定外部仓库 | 同上。外部仓库不在时照旧跳过这些测试；发布前必须指定，不能靠跳过算通过 |

### 数据变动

- 服务器多一个目录 `/srv/vibench-web-nightly/{releases,assets,current}`，形状和 `/srv/vibench-web` 相同。
- 作者的 live：`server.web_origin = https://nightly.vibench.dev`。旧地址的通行密钥和推送订阅留在库里，可以在设备页移除。

### 接口变动

- `pnpm hosted build|deploy|status|rollback --profile app|nightly`。
- 中转：`--origin <https 网址>`，可重复，不传时和现在一样只许 app。

### 风险与待定

- **动手前要用户确认的**：两条 DNS 记录、deploy 仓库里的 role、中转的启动参数、作者手机重新配对。
- **顺序错了中转起不来**：先发布认识 `--origin` 的中转，再改它的启动参数。两次重启各断线一次，会自动重连。
- **切换之后 app 站停在切换前的旧网页**，直到 1.0.0 发布。Orbit 还连着 app 站，这期间升级它，手机会用不了，所以它等 1.0.0。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

T10 正在把 `deploy/hosted/cli.ts`、`deploy_all.sh` 和部署测试换成 H5、H6 的写法，**本期等它合并后再改这几个文件**。

写死地址的地方：`deploy/hosted/cli.ts`（`sandboxOrigin`、构建时的三个变量、`targets.hosted`）、`deploy/hosted/remote.py`（`ROOTS`、`SITE`、`SANDBOX_SITE`、`validate()`）、`apps/relay/src/server.ts` 的 Origin 默认值、`apps/web/build/web-build.ts` 的 `HOSTED_ORIGIN`、`apps/cli/src/admin/config.ts` 的 `web_origin` 默认值、`apps/server/src/runtime.ts` 的 `hostedOrigin` 兜底。后三个的默认值就是 app，不用改。

`deploy_all.sh` 有四处用到托管站：查当前版本、构建、`--check-only`、发布。

### 逻辑变动

- **`deploy/hosted/cli.ts`**：站点档案一张表（根目录、页面地址、沙箱地址）。产物目录改成 `tmp/releases/hosted-<档案>/`。档案随命令传给 `remote.py`，`remote.py` 不另写一份地址；`ROOTS` 的白名单保留，加上新目录。
- **`deploy_all.sh`**：四处都加 `--profile nightly`，加一条测试保证它从不以 `app` 调用发布工具。
- **中转**：`main.ts` 加参数，值必须是 https 的源，不合格就拒绝启动。
- **中转兼容的测试**：`packages/connection/fixtures/` 加一份稳定版的外层消息样例，`apps/relay/test` 用它验证现在的中转仍然接受、回的消息它也读得懂。1.0.0 之前先用当前的样例；四期的发布命令提醒更新它。规则写进 `packages/connection/AGENTS.md` 和 `apps/relay/AGENTS.md`。
- **deploy 仓库**（由工作目录在那边的会话做）：`vibench-web` role 变成两个站点，各自的 CSP 取 `pnpm hosted build --profile <档案>` 产出的 `build.json`；`/etc/hosts` 加两个域名；中转的 unit 加两个 `--origin`。`pnpm test:publish` 扩成核对两个站点。

### 实施步骤

- [ ] 1. 站点档案、`deploy_all.sh`（测试先行）
- [ ] 2. 中转的 `--origin` 和兼容样例
- [ ] 3. 问用户：DNS 记录；deploy 仓库改 role，`pnpm test:publish` 通过后应用
- [ ] 4. 发布带 `--origin` 的中转，再改它的启动参数
- [ ] 5. nightly 站首次发布，用 `--local-target` 演练过再发
- [ ] 6. 用户在场：`vibench config set server.web_origin https://nightly.vibench.dev`，重启 Server，`vibench pair-link`，手机重新配对

第 6 步只重启 Server，会话照常工作。

### 测试与验证

- `deploy/test/hosted.test.ts`、`deploy-all.test.ts`：两个档案的构建参数、根目录、探活地址；漏写 `--profile` 时拒绝；`deploy_all.sh` 不碰 app。
- `apps/relay/test`：两个源放行、第三个拒绝、参数不合格不启动、稳定版样例。
- `apps/web/test/build/hosted-build.test.ts`：nightly 档案的 `build.json`、CSP、沙箱壳里的地址。
- 动了中转和托管构建，收尾跑 `pnpm test:hosted --changed`、`VIBENCH_DEPLOY_DIR=<deploy 仓库> pnpm test:publish`、`pnpm test:deploy`。
- 人工：作者的 iPhone 只看基本可用、推送、打开一份 HTML 产物。
