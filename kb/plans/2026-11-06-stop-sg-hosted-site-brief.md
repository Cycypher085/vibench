---
created: 2026-11-06
tags:
  - hosted
  - deploy
  - brief
---

# 执行 brief：停掉新加坡 legacy-web 上的旧托管站，文件留着

- 执行：Astra（Codex），工作目录是 deploy 仓库 `/Users/alice/Code/deploy`；Vibench 仓库 `~/Code/vibench` 的 master 上也有少量文档改动。
- brief 由协调者（Claude）写。「保留、但停掉」是用户 2026-11-06 的决定。
- 开始前读：deploy 仓库的 `AGENTS.md`、`kb/docs/vibench.md`；Vibench 仓库的 `私有归档·2026-11-05-hosted-web-to-hk.md`（搬迁经过和回退办法）、`kb/docs/deployment.md`「托管 Web 与中转的发布」。

## 背景

2026-11-05 托管 Web（`app.vibench.dev`）从 legacy-web 搬到了 vibench-hosted，DNS 已指向香港。legacy-web 上的 Caddy 站点、release、current 和历史 assets 原样留着作回退，现在仍在对外提供 `app.vibench.dev`（直接连它的 IP 还能拿到页面）。它停在旧构建上，证书 2027-01-27 到期后也续不了。

## 目标

legacy-web 不再提供 `app.vibench.dev`，但 release 目录、current、assets、发布用户和 role 的代码都留着，需要时能重新启用。

## 完成的标准

- 用 `curl --resolve app.vibench.dev:443:<托管机公网 IP>`（本机绕过代理的做法见 Vibench 仓库 `tmp/pwa-net/probe.sh`）拿不到 Vibench 的页面。
- legacy-web 上其他站点的响应和停之前一样（停之前先记下有哪些站点、各自的状态码）。
- 香港的 `https://app.vibench.dev` 和中转不受影响。
- legacy-web 上 release、current、assets 仍在磁盘上。
- 用 Ansible 再跑一次 `--check --diff` 是零变更。
- 文档写明现在的状态和怎么重新启用（重新启用站点、先同步香港之后发布的构建、DNS 指回、证书由 Caddy 重新申请）。

## 已定的决定

| 问题 | 决定 | 谁定的 |
|---|---|---|
| 旧站删不删 | 不删，停掉 | 用户 |
| 怎么停 | 只去掉 legacy-web 上 `app.vibench.dev` 的 Caddy 站点，经 Ansible 做，不在机器上手改了事；文件和用户不动 | 协调者 |

## 约束

- legacy-web 上还有别的服务：只动 `app.vibench.dev` 这一个站点，Caddy 先 validate 再 reload，不改主 Caddyfile。
- 不碰 vibench-hosted、中转、live。
- Vibench 仓库是共用的：只 `git add` 你改的文件，提交用 `git commit -- <路径>`。两个仓库都不要 push。
- Vibench 根目录的 `AGENTS.md`、`kb/known-issues.md`、`kb/next-up.md` 由协调者改；要改的地方写进总结。

## 完成后

- deploy 仓库：更新 `kb/docs/vibench.md`，提交。
- Vibench 仓库：`kb/docs/deployment.md` 里切回新加坡的回退说明改成先重新启用站点；在 `私有归档·2026-11-05-hosted-web-to-hk.md` 末尾加一节「停掉新加坡旧站」，写做了什么、核对结果、怎么重新启用。提交。
