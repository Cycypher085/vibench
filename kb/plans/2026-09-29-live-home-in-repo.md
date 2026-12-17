---
created: 2026-09-29
tags:
  - deploy
  - live
  - plan
---

# 任务说明：live 的目录从 home 挪到项目目录下的 .live

> 执行者：`live-home` tab。在当前 checkout 的 master 上直接工作，不开 worktree，不开分支。
> 写这份说明的是负责统筹的会话（`vibench: fable`，tab 4）。标明"用户决定"的是用户定的，不要重新讨论；其余是我定的，你有依据认为我定错了，照你认为对的做，并在会话总结里写明。
> 开始前阅读：`AGENTS.md`（重点"正式环境（live）"）、`kb/docs/deployment.md`、`私有归档·2026-09-29-live-environment.md`、`deploy/live.sh`、`deploy/Caddyfile`、`process-compose.live.yaml`。
> 操作 env 文件一律用 `envops` skill，不用 `cat`、`grep`、Read。改文档前用 `/kb` skill。

## 背景

今天搭好的正式环境（live）把数据放在 `~/.vibench/live`：数据库、`live.env`、Dispatcher 二进制的拷贝、Web 打包结果的拷贝、Caddy 的数据、cloudflared 的凭据。

用户看过之后的决定：放在 home 目录是最终的生产版本该用的做法，现阶段把这个目录放回项目目录下面。

`~/.vibench` 现在还不存在（用户还没有启动过 live），所以没有数据要搬，只是改默认位置。

## 目标

不设置 `VIBENCH_LIVE_HOME` 时，live 的全部文件都在仓库根目录的 `.live/` 下，home 目录里不产生任何文件。

## 完成的标志

- 不设置 `VIBENCH_LIVE_HOME`，`pnpm live up` 之后：live 的文件都在 `<仓库>/.live/` 下；`~/.vibench` 不存在（Dispatcher 创建 worktree 用的默认目录不算在内，M1 还不会创建它）；Caddy 默认的 `~/Library/Application Support/Caddy` 没有新文件。
- `.live/` 里有密钥和数据库时，`git status` 是干净的，`git check-ignore .live` 有输出。
- 在 `deploy/`、`process-compose.live.yaml`、`kb/docs/deployment.md`、`AGENTS.md`、`kb/known-issues.md` 里搜 `.vibench/live`，没有结果。
- `VIBENCH_LIVE_HOME=<临时目录>` 仍然有效。
- 经过 Caddy 能登录、能看到 Web、推送通道有数据（一次简短的检查，不用重做上一次的全部走查）。
- 根目录 `pnpm test` 和 `pnpm typecheck` 通过。
- 记录归档在 `tmp/2026-09-29-live-home-in-repo/`，会话总结写在 `私有归档·2026-09-29-live-home-in-repo.md`。

## 已经定下的事

| 问题 | 决定 | 谁定的 |
|---|---|---|
| live 的目录 | 项目目录下的 `.live` | 用户 |
| 放在 home 目录的做法 | 留给最终的生产版本，现在不做 | 用户 |
| 在 git worktree 里运行 `pnpm live` 时 `.live` 指哪里 | 主仓库的 `.live`，不是 worktree 自己的。live 的端口固定，一台机器上只有一套，多出一个 `.live` 只会让人以为有两套数据。主仓库的位置用 `kb/docs/acceptance.md` 里的办法得到 | 我 |
| 上一次的会话总结 | 不改。它是历史记录，里面的 `~/.vibench/live` 保持原样，这次的总结写明位置变了 | 我 |

## 范围

- `deploy/live.sh`、`process-compose.live.yaml`、`deploy/Caddyfile`：默认位置和所有由它推出来的路径。路径从仓库的位置算出来，不依赖运行命令时所在的目录。
- `.gitignore`：加上 `.live/`。
- `kb/docs/deployment.md`：所有路径，包括 Cloudflare 路由里要填的 Caddy 根证书的路径、cloudflared token 的路径。这两个现在是绝对路径并且因仓库的位置而不同，文档里给出一条能打印出实际路径的命令，不要让用户自己拼。
- `AGENTS.md`"正式环境（live）"一节里的路径。这次你可以改这一节，只改路径和下面提到的一条规则，根目录文件单独提交。
- `kb/known-issues.md`：
  - 新增一条：live 的数据放在仓库的 `.live/` 下是现阶段的安排，最终的生产版本要放到 home 目录（用户 2026-09-29 的决定）。
  - 已有条目里提到 `~/.vibench/live` 的地方改过来。

## 要留意的事

放进仓库目录之后，有几件事和放在 home 时不一样。逐条确认，写下怎么确认的。

| # | 事 | 期望 |
|---|---|---|
| 1 | 仓库里的工具会不会扫到 `.live/`：vitest、tsc、pnpm workspace 的匹配、Vite、`node --watch`、process-compose | 都不会。`.live/web` 里有一份打包后的 JS，数据库文件会频繁变化，不能让它们触发重启或被当成源码 |
| 2 | 在这个仓库里工作的 claude（包括派发的 agent 和 live 自己启动的会话）读得到 `.live/live.env` 和隧道的 token。文件权限 600 挡不住，因为是同一个用户 | 这是有意的简化，记进 `kb/known-issues.md`。`AGENTS.md` 的 live 一节加一条：不要读 `.live/` 里的文件，要看 `live.env` 用 envops |
| 3 | `git clean -fdx` 会删掉 `.live/`，连同数据库 | 记进 `kb/known-issues.md` 和部署文档的"出了问题"一节 |
| 4 | 仓库换了位置（改名、移动）之后 | 文档里写明要重新生成哪些东西（例如 Dispatcher 的配置文件、Cloudflare 路由里的证书路径） |

## 不在范围内

- 不改 `apps/` 和 `packages/` 下的代码。
- 不改 live 的其他行为：端口、进程、TLS、命令都不变。
- 不碰用户的 Cloudflare 账号，不启动隧道。
- `live.env` 由脚本生成而不是用 envops 生成，这一点用户还没有决定，保持现状。

## 怎么工作

- 开始前先看仓库根目录有没有 `.live/`，live 是不是在运行（`pnpm live status`）。
  - 没有 `.live/`、live 没在运行：可以用默认位置验证，验证完 `pnpm live down --yes`，再把你产生的 `.live/` 整个删掉，让用户第一次启动时从空的开始。
  - 已经有 `.live/` 或者 live 在运行：那是用户的，不要停，不要删，不要读里面的文件。只用 `VIBENCH_LIVE_HOME=<临时目录>` 验证，并在总结里写明默认位置没有实际启动过。注意 live 的端口固定，用户的 live 在运行时你启动不了第二套，这时只做不需要启动的检查（路径的推导、`git check-ignore`、搜索），其余写进总结留给用户确认。
- 别的会话可能同时在这个 checkout 里工作。只 `git add` 你自己改的文件，写出路径，不用 `git add -A` 或 `git add .`。工作区里别人未提交的改动不要动。
- 根目录的 `pnpm test` 失败出在你没有改的目录时，先看 `git status` 确认是不是别人还没改完，是的话等几分钟重跑，不要去修。
- 验证时 claude 的会话记录从 `~/.claude/projects` 移到 `tmp/2026-09-29-live-home-in-repo/`。清理进程时只结束你自己启动的，按进程号。

## 限制

- 提交按目录分开，根目录的文件单独提交并写明原因。提交说明用英文，风格看 `git log`。不 push。
- `kb/known-issues.md` 改完立刻单独提交这一个文件。提交前 `git diff kb/known-issues.md` 看一眼，里面有别人的改动时不要还原，一起提交并在提交说明里写明。
- 不要改 `kb/next-up.md`。

## 做完之后

1. 会话总结 `私有归档·2026-09-29-live-home-in-repo.md`：改了什么，上面四件事各自怎么确认的，你自己做的决定。
2. 最后在终端里用几句话报告：结论、总结的路径、用户第一次启动 live 时要运行的命令。
