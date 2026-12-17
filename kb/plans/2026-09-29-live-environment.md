---
created: 2026-09-29
tags:
  - deploy
  - caddy
  - cloudflare-tunnel
  - process-compose
  - plan
---

# 任务说明：正式环境（live）：Caddy、process-compose、Cloudflare Tunnel 的本机部分

> 执行者：`live-env` tab。在当前 checkout 的 master 上直接工作，不开 worktree，不开分支。
> 写这份说明的是负责统筹的会话（`vibench: fable`，tab 4）。标明"用户决定"的是用户定的，不要重新讨论；其余是我定的，你有依据认为我定错了，照你认为对的做，并在会话总结里写明。
> 开始前阅读：`AGENTS.md`（重点"本地开发环境"）、根目录 `process-compose.yaml`、`apps/server/README.md`、`apps/web/README.md`、`apps/dispatcher/AGENTS.md`、`apps/e2e/README.md`、`kb/docs/acceptance.md`、`kb/docs/dispatcher-protocol.md` 里"连接过程"和"正常退出"、`kb/known-issues.md` 里以"Web：正式部署的方式没有定""Web：没有在真实手机上试过""Server：登录失败的计数"开头的三条。
> 写文档前用 `/kb` skill，按它对 `kb/docs/` 的要求写。操作 env 文件一律用 `envops` skill，不用 `cat`、`grep`、Read。process-compose 的用法不确定时用 `process-compose` skill。

## 背景

M1 已经能用，但只在开发环境里跑过：Web 由 Vite 的开发服务器提供，靠它把 `/api` 代理到 Server。用户要在真实的手机上、经过公网走一遍，为此需要一套正式的运行方式。

Web 打包后是静态文件，要求和 `/api` 同源（登录 cookie、推送通道）。Web 用的是 `createBrowserRouter`，所以提供静态文件的一方要把不存在的路径回落到 `index.html`。Server 不提供静态文件，这一点不变。

这台机器就是用户的 Mac mini。

## 目标

一条命令启动一套与开发环境互不影响的正式环境（下面叫 live）：Server、编译出的 Dispatcher、提供 Web 并转发 `/api` 的 Caddy，都由 process-compose 管理。Cloudflare Tunnel 的进程也写进去，但这次不启动。用户照着文档就能完成 Cloudflare 那边的配置，然后在手机上打开 `https://atlas.vibench.dev`。

## 完成的标志

- live 和 `dev`、`demo` 两组可以同时运行。对其中一边执行启动、停止、`down`，另一边的进程不受影响。用实际操作验证，记录下命令和前后的进程列表。
- 通过 Caddy 的地址，在 agent-browser 的 390×844 视口里走通：登录 → 添加项目 → 创建 Issue 并启动 → 时间线实时更新 → 追加消息 → 刷新一个 Issue 页的地址（验证回落到 `index.html`）→ 退出登录。每一步有截图。
- 下面"要核对的事"每一条都有实测记录。
- 验证用的数据库、用户、项目、claude 会话记录都已清理，没有留下进程。live 的正式数据库是空的，或者还不存在。
- 文档 `kb/docs/deployment.md` 写好。检验标准：一个只拿到这份文档的人，能把 live 启动起来，能完成 Cloudflare 那边的配置，知道出了问题看哪里的日志。
- 根目录 `pnpm test` 和 `pnpm typecheck` 通过。
- 截图和日志归档在 `tmp/2026-09-29-live-environment/`，会话总结写在 `私有归档·2026-09-29-live-environment.md`。

## 已经定下的事

| 问题 | 决定 | 谁定的 |
|---|---|---|
| 谁提供静态文件 | Caddy，放在 Server 前面。Server 不提供静态文件 | 用户 |
| Caddy 的进程归谁管 | 归我们管：配置文件在仓库里，进程由 process-compose 启动 | 用户 |
| Caddy 监听哪里 | 不需要 root 的端口，用 10443，只监听 127.0.0.1。不用 80 和 443 | 用户 |
| 与机器上其他 Caddy 的关系 | 互不影响。别的服务可以再跑自己的 Caddy，系统里用 sudo 跑的 Caddy 也不冲突 | 用户 |
| 远程访问 | Cloudflare Tunnel，前面加 Cloudflare Access | 用户 |
| 域名 | `atlas.vibench.dev` | 用户 |
| Cloudflare 那边的操作 | 全部由用户自己做。你不碰用户的 Cloudflare 账号，只写出步骤 | 用户 |
| live 写在哪里 | 单独的 process-compose 文件，单独的控制端口。不放进现有的 `process-compose.yaml` | 用户 |
| 文件名和端口 | 根目录 `process-compose.live.yaml`；live 用 4630–4639 这一段（Server 4630，控制端口 4639），Caddy 10443 | 我 |
| 10443 上是 HTTPS 还是明文 | 默认 HTTPS，用 Caddy 自己签发的证书。理由见下面"TLS" | 我 |
| Caddy 怎么安装 | 优先用 mise 固定版本，和 Node、Bun 一样写进 `mise.toml`；mise 装不了时用 `brew install caddy`，只要二进制，不用 `brew services` | 我 |
| Dispatcher 用什么形式 | 编译出的二进制，这是产品的最终形式。live 用自己的一份拷贝 | 我 |
| 文档放哪里 | `kb/docs/deployment.md` | 我 |

## 范围

### 一、Caddy

配置文件放在仓库里，位置你定（例如 `deploy/Caddyfile`）。

要做到：

- `/api/*` 转发给 live 的 Server。其余路径提供 `apps/web/dist` 里的文件，找不到时回落到 `index.html`。
- **不转发 `/dispatcher/ws`**。Dispatcher 在本机直接连 Server。这个接口只靠一个密钥保护，不应该出现在公网上。`/healthz` 也不需要对外。
- 推送通道（`/api/stream`，SSE）不被缓冲，事件到了就发给浏览器。
- 压缩打开。带内容哈希的静态文件长期缓存，`index.html` 不缓存，否则发布新版本后手机上还是旧页面。
- 与其他 Caddy 互不影响，至少包括：
  - 管理接口不用默认的 2019 端口（关掉，或者用 unix socket）；
  - 数据目录和配置目录用自己的，不用默认的 `~/Library/Application Support/Caddy`；
  - 不往系统钥匙串里安装根证书（那会弹出密码框，卡住进程）。
- 你想到的其他会冲突的地方也一并处理，写进文档。

**TLS**：我选 HTTPS 的理由是，Server 靠 `X-Forwarded-Proto` 判断要不要给 cookie 加 `Secure`（`apps/server/src/http/app.ts` 的 `isHttps`），Caddy 自己是 HTTPS 时这个头天然正确。代价是 cloudflared 连本机时要关掉证书校验，或者信任 Caddy 的根证书。另一种做法是 10443 上用明文，让 Caddy 信任来自本机的 `X-Forwarded-Proto`。两种你都可以实测，选一种，把理由和另一种为什么不选写进文档。不论选哪种，结果必须是：经过隧道访问时 cookie 带 `Secure`。

### 二、process-compose.live.yaml

进程：

| 进程 | 说明 |
|---|---|
| Server | `node src/main.ts`，不带 `--watch`。数据库放在固定的位置，不进仓库 |
| Dispatcher | 编译出的二进制的一份拷贝。开发时重新编译不应该替换掉正在运行的那一份 |
| Web 的打包 | 启动 Caddy 之前要有 `dist`。是每次启动时打包，还是单独一条命令，你定 |
| Caddy | 见上 |
| cloudflared | 写进去，但默认不启动。见下面"三" |

要求：

- 沿用现有 `process-compose.yaml` 的写法：日志的配置、就绪检查、Dispatcher 去掉 Claude Code 自己的环境变量、退出的等待时间。
- 日志写到 `tmp/process-compose/` 下，文件名与 dev、demo 的不重复。
- **密钥不进仓库**。Dispatcher 的密钥随机生成，放在不进仓库的 env 文件里，用 `envops` 操作。现有文件里 dev 的密钥是公开的，live 不能沿用。
- **操作 live 的命令要和操作 dev 的明显不同**，让人不会因为习惯敲错。现在 agent 被告知可以随手 `process-compose down`，它不能停掉 live：live 的 Dispatcher 里跑着用户真实的 claude 会话，重启会把它们全部结束。建议包成几条命令（例如 `pnpm live up`、`status`、`logs`、`down`），具体形式你定。
- 用户的账号由用户自己创建（密码要他自己输入）。文档里写明这一步。

### 三、Cloudflare Tunnel 和 Access（只做本机部分）

- 在 `process-compose.live.yaml` 里写好 cloudflared 的进程，凭据从不进仓库的 env 文件或凭据文件里读。没有凭据时它不启动，也不影响其他进程。
- **不要运行任何会改动用户 Cloudflare 账号的命令**：`cloudflared tunnel create`、`route`、`delete`、`login` 都不要运行。这次也不要启动隧道：Access 还没有配置时打开隧道，等于把登录页直接放到公网上，而登录后面是以最大权限运行的 claude。
- 本机 cloudflared 已经登录，已有一个名为 `atlas` 的隧道，没有连接。它是不是给这次用的，由用户决定，文档里两种情况（用已有的、新建一个）都写。
- 文档里写出用户要做的步骤，按顺序：
  1. 隧道和公开的域名 `atlas.vibench.dev`，指向本机 Caddy 的地址，以及与你选的 TLS 方式对应的选项；
  2. Access 应用和策略。**先配 Access，再启动隧道**；
  3. 把凭据放到本机哪里，怎么启动 cloudflared 这个进程；
  4. 怎么确认生效：没有通过 Access 的请求到不了 Caddy；通过之后能登录，cookie 带 `Secure`，推送通道在手机切到后台再切回来之后能恢复。
- Cloudflare 的界面和参数以官方文档为准，用 `context7` 或 `firecrawl-search` 查当前的写法，不要凭记忆写。查不到或不确定的地方在文档里标明"未核实"。

### 四、文档和已知问题

- `kb/docs/deployment.md`：写给要在自己的 Mac mini 上运行 Vibench 的人。
- `apps/web/README.md` 里"正式部署"那一句改成指向这份文档。
- `kb/known-issues.md`：
  - "Web：正式部署的方式没有定"解决了就删掉，经过写进会话总结。打包后 635 KB 没有拆分这件事还在，另起一条或并入合适的条目。
  - "Web：没有在真实手机上试过"保留，把"处理方向"改成现在的情况。
  - 新的简化和风险记进去。我能想到的：live 直接从工作目录的代码运行，不是某个发布版本；数据库没有备份；机器重启后 live 不会自己启动。

## 要核对的事

每一条写下怎么测的、看到了什么。

| # | 核对 | 期望 |
|---|---|---|
| 1 | 通过 Caddy 登录后的 cookie | `HttpOnly`、`SameSite=Lax`；按你选的 TLS 方式，说明经过隧道时为什么会带 `Secure` |
| 2 | 推送通道经过 Caddy | 事件从 Server 写入到页面收到的延迟与直连相比没有明显增加；15 秒一次的 ping 能到达页面 |
| 3 | 直接打开一个 Issue 页的地址并刷新 | 页面正常显示，不是 404 |
| 4 | 通过 Caddy 请求 `/dispatcher/ws` 和 `/healthz` | 到不了 Server |
| 5 | 静态文件的响应头 | 压缩生效；带哈希的文件长期缓存；`index.html` 不缓存 |
| 6 | 再启动一个默认配置的 Caddy（临时的，测完就停） | 两个都正常，互不影响 |
| 7 | live 运行时对 dev 执行 `process-compose down`，反过来也做一次 | 另一边的进程都还在 |
| 8 | live 的 Dispatcher 正常退出 | 会话显示"已中断"，重新启动后可以恢复 |

## 不在范围内

- 不改 `apps/server/src`、`apps/dispatcher/src`、`apps/web/src`、`packages/protocol`。发现必须改才能做成时，停下来，把原因写进总结。
- 不拆分 Web 的打包结果。
- 不做开机自启（launchd）、不做数据库备份、不做发布流程。
- 不在真实的手机上测试，那是用户配好 Cloudflare 之后的事。
- 不动现有 `process-compose.yaml` 里的 dev 和 demo 两组。

## 怎么工作

- 另一个 agent `m2-pretests` 正在这个 checkout 里工作，它有两组要跑 4 个小时的测试（`apps/dispatcher/scripts/long-hold.ts`），到下午 4 点多才结束。
  - **不要结束名字里带 `long-hold`、`vibench-hold`、`caffeinate` 的进程**，清理时只结束你自己启动的，按进程号，不按名字。
  - 只 `git add` 你自己改的文件，写出路径，不用 `git add -A` 或 `git add .`。工作区里别人未提交的改动不要动。
  - 根目录的 `pnpm test` 失败出在你没有改的目录时，先看 `git status` 确认是不是别人还没改完，是的话等几分钟重跑，不要去修。
- dev 和 demo 两组如果已经在运行，那是用户或别的会话在用，不要停。核对第 7 条需要 dev 在运行时，先看它是不是已经在运行：不在运行才由你启动，测完由你停掉；已经在运行的话，第 7 条里"对 dev 执行 down"这一半先问统筹的会话，不要自己做。
- 验证时用临时的数据库、临时的用户和系统临时目录里新建的 git 仓库，不碰用户的其他项目。验证完把它们删掉，claude 的会话记录从 `~/.claude/projects` 移到 `tmp/2026-09-29-live-environment/`。
- 用完浏览器后运行 `mac-dev-cleanup --only browser --min-age 2`，别的会话可能也在用浏览器。

## 限制

- 可以改的：根目录新增的部署文件（`process-compose.live.yaml`、放 Caddy 配置的目录）、`mise.toml`、根目录 `package.json`（新增命令时）、`.gitignore`、`apps/web/README.md`、`apps/server/README.md`（只在需要指向部署文档时）、`kb/docs/deployment.md`、`kb/known-issues.md`、私有会话归档。
- 根目录的文件单独提交，提交说明里写明为什么要改根目录（AGENTS.md 的要求）。提交说明用英文，风格看 `git log`。不 push。
- `kb/known-issues.md` 别的 agent 也在改。改完立刻单独提交这一个文件。提交前 `git diff kb/known-issues.md` 看一眼，里面有别人的改动时不要还原，一起提交并在提交说明里写明。
- 不要改 `kb/next-up.md` 和根目录的 `AGENTS.md`。`AGENTS.md` 需要加的内容（live 的命令、文档索引里的一行）写在会话总结里，由统筹的会话加进去。

## 做完之后

1. 会话总结 `私有归档·2026-09-29-live-environment.md`，格式参考 私有会话归档 里已有的。必须写明：
   - TLS 选了哪种，实测的依据。
   - 你自己做的决定，和你不同意这份说明的地方。
   - 建议加进 `AGENTS.md` 的内容，写成可以直接贴进去的文字。
   - 用户接下来要做的事，按顺序列出来。
2. 范围之外的问题记到 `kb/known-issues.md`，不要自己去修。
3. 最后在终端里用几句话报告：结论、文档和总结的路径、`tmp` 目录的路径。
