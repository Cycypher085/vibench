---
created: 2026-11-05
tags:
  - hosted
  - deploy
  - brief
---

# 托管 Web 从新加坡 legacy-web 搬到香港 vibench-hosted

- 执行：Astra（Codex），工作目录是 deploy 仓库 `/Users/alice/Code/deploy`，在当前分支上做；Vibench 仓库 `~/Code/vibench` 的 master 上也有改动。
- brief 由协调者（Claude）写。搬到香港是用户决定的；下面「已定的决定」里标着「协调者」的几条，你有更好的理由可以不同意，写进总结里。
- 开始前读：deploy 仓库的 `AGENTS.md`、`kb/docs/vibench.md`；Vibench 仓库的 `kb/docs/deployment.md`「托管 Web 与中转的发布」、`kb/known-issues.md` 的 KI-101、`kb/plans/2026-10-29-hosted-pwa-relay/index.md` 的决策 9 和第 610 行附近关于两台机器权限的说明、`kb/reviews/2026-11-02-hosted-relay-security-review.md`。

## 背景

2026-11-05 晚上 22 点左右，从家里宽带直连实测：新加坡 legacy-web 的 RTT 约 470ms、丢包 20–25%；香港 vibench-hosted 是 63ms、不丢包。每次发布后，iPhone 主屏幕 App 第一次打开要重新下载 JS，在新加坡这条线路上会卡几分钟，一直白屏（KI-101）。中转已经在 vibench-hosted 上。

## 目标

`app.vibench.dev` 改由 vibench-hosted 的 Caddy 提供，返回的内容和响应头与现在完全一致；`pnpm hosted` 能发布到 vibench-hosted；文档改成新的位置。legacy-web 上的站点先留着，作为回退。

## 完成的标准

- 用 DoH 查 `app.vibench.dev`（例如 `curl 'https://dns.alidns.com/resolve?name=app.vibench.dev&type=A'`），得到的是 vibench-hosted 的地址。
- `pnpm hosted status --host vibench-hosted` 显示的当前版本是 master 上已发布的构建（现在是 `5ccb3769`），`https://app.vibench.dev/build.json` 和它一致。
- 对 `/`、`/sw.js`、`/manifest.webmanifest`、`/probe`、`/build.json`、一个 `/assets/*` 文件、一个不存在的路径，新旧两台机器的状态码和响应头（CSP、Cache-Control、各个安全头、Content-Type）逐项一致。对比时用 `curl --resolve` 分别指向两台的 IP。有差异的，在总结里列出并说明原因。
- 从本机绕过代理直连新地址，测 ping 和下载耗时，和 legacy-web 对照（做法见 Vibench 仓库的 `tmp/pwa-net/probe.sh`：用 `-b en0`、`--interface en0`，因为本机的 Clash TUN 会接管所有流量）。
- Vibench 仓库里 `pnpm test:publish` 通过，改到的包的测试通过。

## 已定的决定

| 问题 | 决定 | 谁定的 |
|---|---|---|
| 搬到哪 | vibench-hosted，用它现有的 Caddy | 用户 |
| 域名 | 不变，还是 `app.vibench.dev`。通行密钥、配对、推送订阅都绑在这个源上，换域名的话所有设备都要重新配对 | 协调者 |
| 中转的系统用户能不能写静态站的目录 | 不能。托管页面的代码负责核对主机的公钥，中转进程被攻破后如果能改页面代码，端到端加密就没有意义了。静态站用单独的发布用户和目录，和现在 legacy-web 上的做法一样 | 协调者 |
| legacy-web 上的站点 | 这次不删，切换后留作回退。要不要删、什么时候删，由用户决定 | 协调者 |
| 切 DNS | 用户已经同意搬迁，确认新机器的内容和响应头一致后可以直接切。切之前在 legacy-web 上留好回退的办法 | 协调者 |

## 范围

- deploy 仓库：让托管 Web 能部署到 vibench-hosted，可以给 `vibench-web` role 加一个 中转主机 的 play，也可以用别的方式，你来定。证书、发布用户、目录、Caddy 站点都按现有的改法做（只写 `/etc/caddy/sites/`，先 validate 再 reload，保留其他站点）。注意切 DNS 之前 Caddy 拿不到 `app.vibench.dev` 的证书，切换顺序要先想好。更新 `kb/docs/vibench.md` 和你用到的其他文档。
- Vibench 仓库：`deploy/hosted/` 现在写死了 `hosted` 只能发布到 legacy-web，改成 vibench-hosted；同步改 `deploy/hosted/proposal/` 里给 `pnpm test:publish` 用的补丁；改 `kb/docs/deployment.md`。plan 和 review 是历史记录，不要改；但安全审阅里如果有哪条依赖「两台机器分开」，在总结里写出来。
- 发布：把当前的构建发布到 vibench-hosted，按上面的标准核对，然后切 DNS。

## 不在范围内

- 不删除 legacy-web 上的站点、release 和 role。
- 不改 Vibench 的 Web 代码。离线外壳和加载提示另有 plan，由另一个 agent 做。
- 不动中转的服务和数据。

## 怎么做

- 对 VPS 的改动以 Ansible 为准，不在机器上手改了事。每一步先 `--check --diff`。
- 改动过程中，中转一直要能用：用户的 live 正经过它，手机在用。
- Vibench 仓库是共用的，别的 agent 同时在 master 上提交：只 `git add` 你改的文件，提交用 `git commit -- <路径>`，不要直接 `git commit`。两个仓库都不要 push。

## 完成后

- 在 Vibench 仓库写一份 session 总结 `私有归档·2026-11-05-hosted-web-to-hk.md`：做了什么、核对的结果（包括延迟对比的数字）、回退的办法、自己做的决定、和安全审阅相关的发现、还没做的事（例如 legacy-web 什么时候清理）。
- Vibench 根目录的 `AGENTS.md`、`kb/known-issues.md`、`kb/next-up.md` 由协调者改，你不要动。需要改的地方写进总结。
