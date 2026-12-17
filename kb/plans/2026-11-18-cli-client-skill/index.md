---
created: 2026-11-18
tags:
  - cli
  - server
  - web
  - auth
  - skill
---

# vibench 命令行在会话外登录使用，并能装成终端 agent 的 skill

> **变更（2026-11-18，一期审阅后，用户决定）**：放弃「只在这台 Mac 上用」。审阅发现前面有 TCP 转发（如 `tailscale serve --tcp`）时，Host 头能把远端请求造成「本机」；用户选择不再限制本机，让别的设备也能用。申请、轮询、令牌访问都不再要求本机，仍不收经中转隧道来的令牌和申请；子设备入口（默认 4631）对带客户端令牌的白名单路由和登录申请放行，密码登录和其余 `/api` 仍不在上面。下文「只在这台 Mac 上用」「只认本机」和「不做的事」里「子设备和别的机器上的命令行」一条以此为准作废。批准页路径改为 `/account/cli/authorize`（托管 Web 的 Caddy 把 `/cli/*` 列为私有）。二期起登录申请的有效期改为 20 分钟（一期发布后实测，用户两次没赶上 10 分钟），CLI 加 `login --new`；一期 spec 里的「10 分钟」以此为准。

## PRD

### 背景

`vibench` 命令行现在只在 Vibench 启动的会话里能用：会话里的 Agent 用它读本项目的 Issue、写评论、交 report。你在终端里直接开的 Claude Code（或别的 agent）用不了它。想让终端里的 agent 看看 Vibench 里各项目的情况，翻某个 Issue 的 plan 和评论，或者把刚讨论出来的事建成一个 Issue，现在只能你自己在网页上来回搬。

### 目标

终端里的 agent 装一个 skill（`skm install --cmd "vibench skill"`）以后，就能用同一个 `vibench` 命令行做这些事：了解 Vibench 的整体情况，回顾和查看任意项目的 Issue，创建 Issue（可以带图片），留评论。主机知道每个这样的客户端是谁，随时能改它的权限，也能撤销。

Vibench 自己启动的会话也能用命令行在本项目建草稿 Issue（二期），比如你在会话里说「把这个拆成一个 Issue」。

### 共用的概念

- **命令行客户端**：在会话外使用的 `vibench` 命令行。它和网页一样要先登录：命令行发起申请，打印验证码和批准链接，你在 Web 上（本机浏览器或手机）批准以后，它才拿到登录。每个客户端有自己的名字，列在账号页里。
- **两种模式**：命令行在 Vibench 的会话里运行时是会话模式：读、评论、交 report 和现在一样，二期加上在本项目建草稿 Issue。在会话外运行时是客户端模式，没登录就提示怎么登录。登录、退出这类客户端命令，在会话里一律拒绝。
- **三档权限**，批准时选，之后可以在账号页改：
  - 只读：看概况、项目和 Issue。
  - 读 + 创建：在只读之外，还能创建草稿 Issue、写评论。
  - 读 + 创建 + 启动：创建时还能直接启动会话。
- **只在这台 Mac 上用**：发起登录和用登录访问都只限主机本机；批准和管理在本机浏览器、手机上都能做。
- **默认建草稿**：客户端建的 Issue 默认是草稿，明确要求才启动。会话建的 Issue 只能是草稿。

### 分期

三期各自实现、各自验收，按顺序做。

| 期 | spec | 内容 |
|---|---|---|
| 一 | [login-and-read.md](login-and-read.md) | 登录与只读：登录、批准，账号页的客户端列表；看概况、项目、Issue 及其会话、plan、评论；只讲读的 skill |
| 二 | [create-and-comment.md](create-and-comment.md) | 创建与评论：客户端建 Issue（带图片，可以直接启动）、写评论；会话在本项目建草稿 Issue；时间线上显示是哪个客户端或哪条会话建的、写的；skill 和会话说明加上写的部分 |
| 三 | [session-cli-usage.md](session-cli-usage.md) | 精简会话里的命令行说明：会话说明和 Reporter 提示词去掉读命令全表，只留规则和点名的命令；要用没点名的命令时，用法看 `vibench skill`（在会话里给出会话里的用法），全部命令看 `--help` |

一期做完就能单独用：终端里的 agent 能看 Vibench 的情况。一期上线后，可以先只读用一阵，再给写权限。

### 不做的事

- 有待批准的申请时不发手机推送：验证码在终端里看到，你自己去批。
- 子设备和别的机器上的命令行，只做主机本机。
- 开了沙箱的 agent（Codex、Claude Code 的沙箱）连不上本机，或读不到登录信息：不处理，只在报错里说清楚卡在哪一步。
- 在 Vibench 建的 worktree 目录里自动认出项目：只按项目目录认，在 worktree 里要指明项目。
- 会话里的 Agent 启动 Issue、在别的项目建 Issue：会话只能在本项目建草稿。
- 子设备上的会话建 Issue：子设备的入口不放行 `/api`，报错说明（见二期「风险与待定」）。

### 验收标准

1. 终端里的 claude 装好 skill 后，自己发起登录，把验证码和链接转给你；你在手机上批准后，它能说出 Vibench 里有哪些项目、哪些事在等你。
2. 它能读出任意项目里某个 Issue 的详情、会话、plan 和评论。
3. 它能按你的话建一个带截图的草稿 Issue。你在手机上能看到这个草稿、截图，以及它是哪个客户端建的。
4. 它写的评论在 Issue 的动态里显示客户端的名字。
5. 在账号页撤销这个客户端后，它的下一条命令报未登录。
6. Vibench 会话里的 Agent 读、评论、交 report 和以前完全一样；在会话里运行登录命令会被拒绝。
7. Vibench 会话里的 Agent 按你的话在本项目建一个草稿 Issue；网页上看得出是哪个 Issue 的哪条会话建的，原 Issue 的动态里也有一条记录。
8. 会话说明和 Reporter 提示词里不再列读命令全表。会话里的 claude 照样先读评论、改 plan 先下载、查得到上次的验证；只用得到点名命令时，它不去运行 `vibench skill` 或 `--help`。

## Tech Design

### 跨期的决定

- **命令行是一种要登录的客户端**：走 device authorization flow，用户在 Web 上批准。这样主机认识每个客户端，能改权限、能撤销。否决的做法是经主机的 owner socket 直接取凭据：主机不知道有谁在用，还要另加一组重复的子路由。
- **不加重复的路由**：项目列表、概况、上次的选择、上传附件、创建 Issue，直接用现有的 `/api`；读 Issue、会话、plan、评论，用现有的 `/agent/v1`，让它多认一种身份。新加的只有登录和客户端管理用的 `/api/cli/*`。
- **令牌按白名单放行**：`/api/*` 的鉴权中间件除了 cookie，也认 `Authorization: Bearer <客户端令牌>`，按权限查白名单，不在名单上的一律 403 `client_not_allowed`。白名单一期只有读的路由，二期加上写和启动的。
- **会话建 Issue 也走 `/api`（二期）**：会话凭据成为 `/api` 认的第三种身份，白名单只有读上次的选择、上传附件、在本项目建草稿。这样客户端和会话建 Issue 走同一条路由、同一段 CLI 代码，`/agent/v1` 不加创建。
- **三档权限一期就做全**：表、批准页、账号页的改权限都按三档做。一期期间，写和启动的路由不在白名单里，一期的 CLI 也没有写命令，所以用户看不出差别。这样二期不用再改表，也不用改这两处界面。
- **只认本机**：发起申请、轮询和用令牌访问，都要同时满足两条：
  - 请求不是经隧道来的。入口照现有规则只看隧道的可信上下文（`tunnelContextOf`）。
  - 现有的 `fromThisMachine`（`apps/server/src/http/loopback.ts`）判为本机。它还看 Host 和 X-Forwarded-For，但请求头只能让判断失败，造不出本机，所以不违反 `apps/server/AGENTS.md`「入口只看隧道的可信上下文」。它能挡掉经 `tailscale serve` 这类本机转发进来的远程请求。

  `/agent/v1` 本来就不经隧道（`apps/server/src/relay/ingress.ts` 只转发 `/api/`），客户端身份在这里同样要过 `fromThisMachine`。
- **`/agent/v1` 的读函数按范围取，不再按会话取**：一期引入 `AgentScope`，两种身份各自算出自己的范围，二期的评论也用它。
- **第三种登录**：这是在「本机入口只收密码登录」（安全评审 #12）之外有意加的一种登录，写进 `kb/docs/server-api.md` 和 `apps/server/AGENTS.md`。
- 数据和逻辑的每一步都先写测试再实现。

### 顺序与依赖

1. 按一、二、三期的顺序做。二期要用一期的 `cli_clients` 表、令牌鉴权、`AgentScope` 和 CLI 的客户端模式。三期要用一期的 `vibench skill`，并精简二期刚加过建 Issue 的会话说明。
2. 一期、二期都改 Web 与 Server 之间的接口：一期 `API_VERSION` 57 → 58，二期 58 → 59（以开工时的值为准，每期加一）。`packages/http` 的改动每期单独提交。三期只改发给 Agent 的文字，不加 `API_VERSION`。三期都不改协议，Dispatcher 不动。
3. CLI 的版本：一期 0.21.0 → 0.22.0，二期 → 0.23.0，三期 → 0.24.0。
4. 发布：每期验收后可以单独发布，也可以等二期做完一起发。`./deploy_all.sh` 会结束进行中的会话，发布前先问用户。`skm install --cmd "vibench skill"` 会写用户的 `skills.yaml`，一期发布后经用户确认再做。二期、三期发布后 skill 的文字都要跟着更新，用 skm 的更新还是重装，以 skm 的实际行为为准。

### 各期都要更新的文档

跟代码在同一个提交里。每期只写自己那部分。

- `kb/docs/server-api.md`：新增一节「命令行客户端」（登录流程、权限白名单、错误码）；「Agent 命令行」一节加上第二种身份。
- `kb/docs/cli-internals.md`、`apps/cli/AGENTS.md`：命令行的第三种用途；登录与凭据文件、选项目、图片、skill；`skill` 按模式输出（三期）。
- `apps/server/AGENTS.md`：本机入口能用的登录种类（一期）；「Agent 的写入统一经过 Reporter」的例外里加上命令行客户端的评论和创建、会话建的草稿（二期）。
- `kb/docs/glossary.md`：命令行客户端、三档权限（一期）；评论作者、创建来源和「在原 Issue 上记的那条」的显示名（二期）。
- `kb/docs/agent-messages.md`：注明 skill 的文字是 CLI 自己的输出，不在 `packages/prompts` 里（一期）；会话说明加上建 Issue 的那句（二期）；会话说明和 Reporter 不再列读命令表（三期）。
- `packages/prompts/AGENTS.md`：`READ_COMMANDS` 只给 `--help` 和 `skill` 用（三期）。
- `kb/docs/acceptance-steps.md`：新增一节「会话外的命令行」，每期加上自己的走查步骤。
- 根目录 `AGENTS.md`：`apps/cli` 那一行；「正式环境」写明，经批准的客户端读 live、往 live 建 Issue、写评论，是这个功能的正常用途。

### 实施步骤

- [x] 一期：[login-and-read.md](login-and-read.md)
- [x] 二期：[create-and-comment.md](create-and-comment.md)
- [x] 三期：[session-cli-usage.md](session-cli-usage.md)

### 风险

- **凭据文件**：令牌存在 `~/.config/vibench/credentials.json`（0600），同一用户下的进程都读得到。约束它的是三档权限和随时可撤销。
- **沙箱里的 agent**：可能连不上 127.0.0.1，或者读不了凭据文件。这次不处理，报错里写清楚卡在哪一步。
- **子设备和别的机器**：登录模型不用变，缺的只是让它们能连到 Server 的入口。
- **会话借用客户端的登录**：`inSession` 只防误操作，`env -u` 能绕过（`apps/cli/src/admin/commands.ts` 的注释）；会话和你是同一个 macOS 账号，读得到凭据文件。二期正式支持会话建 Issue 以后，这条路就没有理由走了。会话说明和 skill 都写明，在会话里用会话自己的命令。Vibench 启动的 claude 会加载用户级 skill（`apps/dispatcher/src/agents/claude/sdk-driver.ts` 的 `settingSources`），所以装好的 vibench skill 在会话里也看得到，skill 正文要先说这一条。
