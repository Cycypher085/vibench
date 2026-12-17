---
created: 2026-11-13
tags:
  - release
  - open-source
  - security
  - spec
---

# P4：当前仓库做泄漏扫描和整理，补许可证和 README，然后公开

属于[总 plan](index.md) 的第四期，依赖 [P3a](release-package.md)：README 里写的安装方式在 P3a 定下。P5 要往 GitHub Release 发包，所以仓库必须在 P5 之前公开。

## PRD

### 背景

- **仓库（GitHub 上的 `reorx/vibench`）现在是私有的。** 用户决定直接公开这个仓库，保留历史，不另建新仓库（2026-11-13 再次确认；讨论中一度选过「新建公开仓库，历史压成一个提交」，已否决）。
- **当前文件和历史里有不少作者的个人和基础设施信息：**
  - tailnet 主机名和 IP、子设备 Orbit；
  - VPS 的名字、deploy 仓库的路径、OSS；
  - 本机路径和用户名；
  - `AGENTS.md` 里写着作者个人的工作方式和机器配置；
  - 提交记录里有作者的邮箱。
- **仓库根目录没有 LICENSE，也没有面向用户的 README。**

### 目标

- 安全地公开当前仓库：
  - 当前文件和历史里都没有能用的密钥；
  - 当前文件里没有作者的个人基础设施信息；
  - 有许可证，有给开发者看的 README。
- 作者和 Agent 在这个仓库里照常开发，需要的本机信息仍然读得到。

### 功能与交互

- **泄漏扫描**
  - 用扫描工具扫全部历史和当前文件。
  - 再人工过一遍 `kb/`、`AGENTS.md`、`deploy/`、测试数据和示例。
  - 发现按类别列给用户：密钥、个人基础设施、个人信息、其他。
- **真密钥**（如果有）
  - 先作废、换新，再从当前文件里去掉。
  - 历史里的那份要不要改写，由用户决定。改写历史会让现有的 clone 和 worktree 都要重新来过。
- **个人和基础设施信息**
  - 从当前文件里挪走，文档里换成通用的说法。
  - 作者自己要用的那部分（机器名、tailnet、VPS、deploy 仓库、Orbit 的规则），放进不提交的本地文件。作者和 Agent 在本机照样能读到。
  - 历史里的这类信息保留，不改写历史。具体有哪些，在扫描报告里列给用户确认。
- **许可证**：Apache-2.0，第三方代码的许可照现在的方式随附。
- **README**：面向开发者，写这几项：
  - Vibench 是什么，配截图；
  - 要求：Apple Silicon Mac，装好并登录了 Claude Code 或 Codex；
  - 安装和 `vibench setup`；
  - 手机怎么访问：受邀的用托管站，没有邀请的自建；
  - 子设备、升级与回滚、卸载；
  - 克隆仓库自己开发的人怎么把 dev 环境跑起来（Portless 入口就是给他们的）。

  P5 之前，安装地址先留占位。
- **公开**：扫描报告和整理结果经用户确认后，由用户在 GitHub 上把仓库改成公开，或者由用户确认后代为操作。

### 不做的事

- 不改写历史，除非发现真密钥、并且用户同意。
- 不公开 deploy 仓库。
- 不发布包，不设下载地址（P5）。
- 不加贡献指南、Issue 模板这类社区配置。

### 验收标准

- 扫描报告里没有未处理的密钥；如果有过，已经作废并换新。
- 当前文件里搜不到扫描清单列出的个人和基础设施信息，比如 tailnet 主机名和 IP、VPS 名、deploy 仓库路径、作者的本机路径。
- 作者在本机开 Agent 会话，Agent 仍然能读到本地文件里的机器信息和规则。
- 仓库根目录有 LICENSE 和 README。
- 公开以后，不登录也能 clone；照 README 能把 dev 环境跑起来。

## Tech Design

本节为历史方案。会话记录已整体移入仓库外的私有归档，发布工具使用固定 SSH 角色别名，许可以根目录 LICENSE 为准。

### 现状

2026-11-13 调研（只读 grep 和一次本机 gitleaks 试扫，结果不进仓库）。

**仓库规模**：2440 个跟踪文件，1851 个提交（`gitleaks` 数的所有本地 ref），都由同一个作者邮箱提交（作者名 Reorx）。远端只有 `origin/master`，所以公开后别人能看到的历史是 master 的历史；本地另有 8 个分支和 1 个 tag，不推送就不会公开。pack 约 18 MiB。没有 `.github/`、LICENSE、NOTICE、根 README、`CLAUDE.md`。

**密钥**
- 历史里新增过的文件名中没有 `.env`、私钥、`registration.json`、`noise-key.json`、`.sqlite`；只有 `apps/server/.env.example`、`apps/web/.env.example`（空模板）和协议、认证相关的源码和示例消息。`.gitignore` 已排除 `.env*`、`*.sqlite*`、`.live/`、`tmp/`。
- 本机已装 gitleaks 8.30.1（`/opt/homebrew/bin/gitleaks`），trufflehog、detect-secrets 没装（不装）。试扫全部历史：8 条 `generic-api-key`，全是测试常量：`SIGNALS_KEY`（`apps/web/src/lib/signal-cache.ts` 及抄进 plan 的一份）、`Sec-WebSocket-Key` 头（`apps/relay/test/network.test.ts`、`deploy/test/hosted.test.ts`、`deploy/hosted/proposal/approval.md`）、`VIBENCH_SESSION_AUTH` 示例值（`packages/protocol/fixtures/valid/command.session.start.env.json`、`packages/protocol/test/protocol.test.ts`、`apps/dispatcher/test/session-env.test.ts`）。目前没有发现疑似真密钥；这 8 条仍要人工逐条复核。

**个人和基础设施信息**（`git grep` 的文件数，每个文件只算一次）

| 位置 | 文件数 | 内容 |
|---|---|---|
| 私有会话归档（413 个文件） | `/Users/alice` 51、Orbit 72、Atlas 43、VPS 名 29、邮箱 6、tailnet 3 | 会话流水账，最多 |
| `kb/plans/`（187） | 路径 49、Orbit 20、Atlas 14、VPS 名 8、`Mobile Documents` 5 | 历史 plan |
| `kb/notes/`（32）、`kb/reviews/`（14）、`kb/refs/`（29，worktrunk 参考） | 路径 8、备份盘 2、VPS 名 3 | |
| `kb/docs/`（26） | `deployment.md`（VPS、deploy 仓库路径、备份盘 备份、tailnet 转发）、`multi-device.md`（Orbit 一处）、`acceptance.md`（一处 Orbit） | 现行文档 |
| `kb/next-up.md`、`kb/known-issues.md` | 各 1 | |
| `AGENTS.md` | 一份文件里 tailnet 主机名、`100.64.0.1`、`alice@`、Orbit 的设备 id、`vibench-hosted`、Portless 443 的 LaunchDaemon、live 的 worktree 和 `.live/` 规则、VPS 与 deploy 仓库的规则 | 第 90–125 行最集中 |
| `deploy/`、`deploy_all.sh` | `deploy/hosted/cli.ts` 的 `targets` 写死 `vibench-hosted`（`--host` 必须等于它，见 `values.host !== target.host`），`deploy_all.sh` 的 `HOST=vibench-hosted`，`deploy/test/hosted.test.ts` 的 `vibench-hosted`、`legacy-web` 和 deploy 仓库的 iCloud 默认路径，`deploy/test/relay-publish.py` 注释，`deploy/hosted/proposal/approval.md` | 发布工具本身；VPS 上的 Ansible 在 deploy 仓库，不在这里 |
| 测试、示例、Storybook 假数据 | tailnet 主机名 8 处（`apps/server/test/agent-api.test.ts`、`agent-messages/{reporter,summary,system}.test.ts`）；`'Atlas'` 作主机或设备名（`apps/e2e/src/hosted/harness.ts`、`apps/server/test/support/passkeys.ts`、`apps/web/src/storybook/fake-server/account.ts`、`apps/web/test/api-client.test.ts`、`apps/web/test/devices.test.ts`）；`/Users/alice/...` 路径 17 处（`apps/dispatcher/test/transcript.test.ts`、`apps/server/test/{background-tasks,permission-request}.test.ts`、`apps/server/test/fixtures/{background-tasks-55,exit-plan-mode}.json`、`apps/web/src/storybook/data/exit-plan-mode.json`、`apps/web/test/plan-review.test.ts`、`packages/prompts/test/…`） | 其中 `packages/prompts/test/fixtures/clear-context-first-message.json`、`packages/prompts/test/execution.test.ts`、`apps/server/test/permission-request.test.ts` 带着作者其他项目的真实 plan 文字和路径 |
| 其他 | `apps/web` 一处邮箱 | |

提交里的邮箱：所有 1851 个提交都是同一个作者邮箱。`OSS` 的命中几乎都是 "foss"、"OSS 对象存储" 一类，扫描时要和真实的对象存储信息分开看。

**第三方许可**
- `packages/noise/THIRD_PARTY_NOTICES.md` 和 `packages/noise/LICENSE.{paseo,noble-ciphers,noble-curves,noble-hashes,cacophony,snow-apache,snow-mit}` 已经齐全，Paseo 没有 NOTICE 文件，笔记里写了。`kb/refs/worktrunk/LICENSE` 是被收录的参考资料。
- 托管 Web 的第三方许可：`apps/web/vite.config.ts` 用 `build.license: { fileName: LICENSES }` 让 Vite/Rolldown 生成依赖的许可证清单，再在清单后面追加 Noise 的那几份，缺了就构建失败（`kb/docs/web/hosted.md`「构建产物」）。这条已经满足 Apache-2.0 第 4 条对再分发的要求，不用改。
- 所有 `package.json`（根、`apps/web` 等）都是 `"private": true`，没有 `license` 字段。

**Agent 如何加载说明文件**（用 context7 查的 Claude Code 和 Codex 文档，2026-11-13）
- Claude Code（v2.1.277 起）：没有 `CLAUDE.md`、`.claude/CLAUDE.md`、`CLAUDE.local.md`（从工作目录往上找）时直接读 `AGENTS.md`；只要有其中任何一个，就只读它们，不再读 `AGENTS.md`，除非设置 Project instructions 为 `claude-md-and-agents-md`。`CLAUDE.md` 里可以用 `@AGENTS.md`、`@相对路径`、`@~/…` 引入别的文件。不读 `AGENTS.local.md`、`AGENTS.override.md`。
- Codex：从项目根（`.git`）到工作目录，逐层取 `AGENTS.override.md`，没有才取 `AGENTS.md`（同一目录只取一个，override **替代**而不是追加），再依次拼接；没有引入语法；总量受 `project_doc_max_bytes`（默认 32 KB）限制。个人说明可以放 `~/.codex/AGENTS.md`，所有项目共用。
- 所以一份不提交的本地文件，两个 Agent 要各接一次线；Codex 的 override 必须是整份拷贝。

**worktree**：被 gitignore 的文件不会出现在 `git worktree add` 出来的目录里。本仓库平时在 master 上开发，偶尔有 worktree（现在有 `vibench/68`），Vibench 自己给 Issue 建的 worktree 也在其中。`kb/docs/worktrunk.md` 记着 wt 的 `copy-ignored`，Vibench 没采用。

### 方案

整体做法：先在本机跑一遍扫描，出三份本地报告；密钥问题清零后再整理文件。整理的原则是「通用说法留在仓库，作者自己的机器配置挪进一组不提交的本地文件，两个 Agent 都通过薄的转接文件读到」。历史不改写，保留作者邮箱。最后核对、由用户公开。

关键决定：

| # | 决定 | 理由和被否决的备选 |
|---|---|---|
| T1 | **一个工具两种规则**：用 gitleaks 扫密钥（默认规则），再用同一个二进制加一份自写的规则文件扫个人信息；规则文件放仓库外 | 个人信息的关键词本身就是要藏的东西，规则文件不能进仓库。否决：只靠 `git grep`（不看历史）；装 trufflehog（环境里没有，不装；作为可选的第二意见写在风险里） |
| T2 | **报告放 `tmp/open-source-scan/`，规则放 `~/.vibench-scan/`** | `tmp/` 被 gitignore，不进仓库；规则文件含个人字符串，放在主目录，不放 `tmp/`，免得被 `git clean` 之类误带出去。报告只在本机，不发给外部服务 |
| T3 | **本地说明三件套**：`AGENTS.local.md`（正文）、`CLAUDE.md`（`@AGENTS.md` 加 `@AGENTS.local.md`）、`AGENTS.override.md`（AGENTS.md 与 AGENTS.local.md 的拼接，由脚本生成）；三个都进 `.gitignore`；还有 `kb/local/` 放长篇的个人运维文档 | 见下「本地说明怎么接线」。否决：把个人说明放 `~/.claude/CLAUDE.md` 和 `~/.codex/AGENTS.md`（所有项目都会读，污染别的项目，而且 worktree 之外也读得到的好处用脚本也能拿到） |
| T5 | **替换而不是删除**：统一用一张替换表，值是通用说法，不在文字里留「已隐去」的标记 | 保持句子能读通。替换表在仓库外，见下 |
| T6 | **不改写历史**，作者邮箱留下；除非扫描发现真密钥且用户同意 | PRD 已定。邮箱见「风险与待定」 |
| T7 | **`deploy/` 保留在仓库里**，主机名改成环境变量 `VIBENCH_HOSTED_HOST`（必填，没有默认值），deploy 仓库路径只认 `VIBENCH_DEPLOY_DIR` | 发布工具是项目的一部分（README 说自建要用）；写死别人没法用，也泄露 VPS 名。否决：把整个 `deploy/` 移出仓库（`pnpm hosted`、`relay:release`、`live` 都依赖它，影响太大） |
| T8 | **LICENSE 是标准 Apache-2.0 全文；不加根 NOTICE** | Apache-2.0 的 NOTICE 是可选的；上游 Paseo 没有 NOTICE。第三方声明仍在 `packages/noise/`，托管 Web 构建照旧附带 |
| T9 | **README 用 Storybook 假数据截图**，放在 `docs/images/` | 假数据本来就是虚构的，不涉及真实账号；`docs/` 目前不存在，不和 `kb/` 混 |

**替换表**（保存在 `~/.vibench-scan/replace.json`，只列类别，具体值在文件里）

| 原内容 | 换成 |
|---|---|
| tailnet 主机名（`<主机>.example.ts.net`） | `mini.example.ts.net` |
| 作者 tailnet 的 `100.` 开头 IP | `100.64.0.1`（文档里本来就有 `100.64.0.7`、`100.64.0.10` 作示例，不动） |
| 子设备名 Orbit 及它的设备 id | `Sub`、`dsp_SUB` |
| 主设备名 Atlas（含 `dsp_Atlas`、`alice@Atlas.local`） | `Main`、`dsp_Main`、`alice@Main.local` |
| `/Users/alice`、`-Users-alice-`（Claude 项目目录的编码） | `/Users/alice`、`-Users-alice-`（两种写法同时替换，否则 `transcriptPath` 之类用路径推出另一个路径的测试会对不上） |
| `vibench-hosted`、`legacy-web` | `<托管主机>`（文档）、`hosted.example`（测试和脚本里的取值）；`legacy-web` 在文档里写成「旧的托管主机」 |
| `Code/deploy` | `<deploy 仓库>` |
| `备份盘`、`/Volumes/Backup/...`、`dev-space` | 「备份盘」 |
| 作者邮箱（只出现在当前文件里的） | `alice@example.com` |
| 其他项目名及其真实 plan 文字 | 改成虚构项目名；fixtures 里整段真实 plan 文字换成一段自己写的短 plan |

`reorx` 本身不进替换表：它是 GitHub 用户名，克隆地址和 `reorx/vibench` 都要用。

**`AGENTS.md` 怎么拆**

保留在 `AGENTS.md`（项目规则，对任何贡献者和 Agent 都成立）：开头的模块表、「必须遵守」、「开发」、「测试」、`Documentation` 列表；「本地开发环境」里 `dev` 与 `storybook` 两组、`process-compose` 命令、`.pc_env`、「agent 只用 `up -D`」、重启规则、CLI 二进制、日志位置、「一台机器只能运行一套」；Portless 一段保留一句话（`.localhost` 域名由 Portless 提供，`portless list` 查路由，Safari 解析不了运行 `portless hosts sync`）；live 一段保留通用规则（用 `pnpm live <命令>`，不要擅自 `deploy`、`down`，不要动 dispatcher；live 只是 master 的发布指针；不要读或删 `.live/` 里的敏感文件；`git clean -x/-X`、`git stash --all` 不要用），不写机器名、路径和迁移历史。

挪进 `AGENTS.local.md`（作者的机器和关系）：
- Portless 的 443 LaunchDaemon、不要停、不要动 1355 旧代理、升级命令（一台机器的状态，不是项目规则）；
- 「多设备：tailnet 转发和子设备 Orbit」整节：`tailscale serve` 转发、`VIBENCH_PUBLIC_URL`、Orbit 的 id、不一定在线、实机测试条件、`ssh orbit.ts` 与 `alice@100.64.0.1`、授权和撤销 `authorized_keys`、不要在它上面装卸工具和改代理；
- 「正式环境（live）」里的具体：控制端口、`vibench-live/` 平行 worktree、`live` 分支、`.live/` 路径、托管 Web 与中转在哪台 VPS、`pnpm hosted`/`pnpm relay:release`、VPS 改动要先经用户确认、deploy 仓库的会话规则和 2026-11-10 的约定、`test:publish` 读 deploy 仓库工作区。

`AGENTS.md` 里被挪走的位置留一行通用指针：「本机特有的设备、正式环境和 VPS 规则在 `AGENTS.local.md`（不提交；没有这个文件说明是别人的机器，按 `kb/docs/` 里的通用说明操作）」。这样公开读者知道有这个约定，不泄露内容。

**`kb/docs/` 的处理**
- `deployment.md`（约 550 行）：按段拆。
  - 通用并保留（换成通用说法）：「部署」「命令」「目录与进程」「无人值守」「隔离」「接 herdr」「主机加入中转」「主机的身份文件」「HTTPS 与登录 cookie」「浏览器入口」「Web Push」「出了问题看哪里」「已知的限制」「多设备安装与升级入口」「Agent 命令行」，以及「托管 Web 与中转的发布」整节（命令、发布事务、服务器上的布局、日志与监控、备份与身份恢复）里的 `vibench-hosted` 换成 `<托管主机>`。这些是自建者要用的知识。
  - 挪进 `kb/local/ops-author.md`：「备份归档到 备份盘」整节（84–108 行）及其他段落里对 备份盘 的引用（151、152、216、347 行）、「`Mobile Documents` 的 deploy 仓库默认路径」、`legacy-web` 迁移的回退副本说明、沙箱站点上线日期和 `3dac19a` 回退步骤这类仅对作者有意义的运维流水。原处改成通用说法（「备份盘」「离机备份」），不留指向本地文件的链接。
- `multi-device.md`：第 62 行「例如 Orbit」改成「例如较早配对的子设备」；`acceptance.md` 第 48 行「不用 dev、live 或 Orbit」改成「不用 dev、live 或子设备」。其他内容是通用的接入指南，保留。
- `kb/next-up.md`、`kb/known-issues.md`：各一处，直接按替换表替换。

**`kb/plans/`、`kb/notes/`、`kb/reviews/`**：用脚本按替换表批量替换（T5），不手改。`kb/refs/worktrunk/` 是别人的参考资料，保留；扫描时排除 `LICENSE`。

**本地说明怎么接线**

文件（全部加进 `.gitignore`）：

```
AGENTS.local.md      作者的机器配置和规则（正文）
CLAUDE.md            @AGENTS.md
                     @AGENTS.local.md
AGENTS.override.md   由脚本生成：AGENTS.md + AGENTS.local.md 的拼接
kb/local/            长篇的个人运维文档（ops-author.md 等）；AGENTS.local.md 里指向它
私有会话归档         仓库外保存
```

- Claude Code：本地 `CLAUDE.md` 存在，Claude 就读它，用 `@` 引入 `AGENTS.md` 和 `AGENTS.local.md`，两份都读到。别人没有这个文件，直接读 `AGENTS.md`。
- Codex：`AGENTS.override.md` 在同一目录里优先于 `AGENTS.md` 且替代它，所以必须是完整的拼接。放一个生成脚本（本机文件 `scripts/sync-local-agents`，不放进仓库，放在 `~/.vibench-scan/` 里也行；约定：作者改了 `AGENTS.md` 或 `AGENTS.local.md` 后跑一次）。32 KB 的 `project_doc_max_bytes`：现在的 `AGENTS.md` 约 20 KB，拼上本地部分接近上限，实现时先量一下，不够就在作者的 `~/.codex/config.toml` 里调高，不改仓库。
- 否决：给 Codex 用 `project_doc_fallback_filenames`（只在没有 `AGENTS.md` 时才轮到，用不上）；用符号链接（`AGENTS.override.md -> AGENTS.local.md` 会丢掉 `AGENTS.md`）。
- worktree：脚本带 `--worktrees` 参数，对 `git worktree list` 里的每个目录把这三个文件拷过去（`kb/local/` 和 `AGENTS.local.md` 用符号链接指回主目录，保持单一来源）。Vibench 自己给 Issue 建的 worktree 不会有这些文件，Agent 在那里只读到公开的 `AGENTS.md`，缺机器配置；这些规则本来就是针对主目录上的运维动作（live、多设备测试），在 worktree 里的开发会话用不到，可接受。
- 验证 Agent 读到：Claude 用 `/memory` 看加载列表里有 `AGENTS.md` 和 `AGENTS.local.md`；Codex 在仓库里起一个会话问「说明里写的子设备叫什么」，答 Sub 或本机的真名，且知道项目规则（例如「Dispatcher 不含业务逻辑」）。

**LICENSE、NOTICE、第三方许可**
- 根目录 `LICENSE`：Apache-2.0 全文（从 apache.org 取标准文本，版权行写 `Copyright 2026 <作者名>`，作者名由用户确认）。
- 不加根 `NOTICE`（T8）。
- 保留 `packages/noise/THIRD_PARTY_NOTICES.md` 与 `LICENSE.*` 原样；`kb/refs/worktrunk/LICENSE` 保留。
- 根 README 的末尾「许可」一节：Apache-2.0，Noise 实现含第三方代码，见 `packages/noise/THIRD_PARTY_NOTICES.md`。
- 各 `package.json` 保持 `"private": true`，加 `"license": "Apache-2.0"`（根、`apps/*`、`packages/*`）。这是为了工具和 GitHub 识别一致；`"private": true` 保证不会被误发布到 npm。
- 托管 Web 构建的许可证清单不变；公开仓库后要在 P5 的发布验收里确认发布包里仍有清单（P5 的事，这里只在风险里记一笔）。

**README 结构**（面向使用者，开发细节放 `AGENTS.md` 和 `kb/docs/`，按 `~/.claude/docs/GITHUB_README.md`）

1. 一句话介绍和一张主截图（手机和桌面两张并排，深浅各一版）
2. 它能做什么（项目、Issue、会话、手机审阅 plan）
3. 要求：Apple Silicon Mac，装好并登录 Claude Code 或 Codex
4. 安装：一条命令加 `vibench setup`。**P5 之前**写 `curl -fsSL <安装地址>/install.sh | sh`？不行：README 规则是不给带占位符的命令。改为：这一节写「安装包随首个发布提供，地址将在发布后补上」，并在 `kb/next-up.md` 记一条「P5 完成后补 README 安装命令」；P5 的 spec 里要把这一步列进它的实施步骤。公开时用户看到的是这句话，不是坏命令
5. 手机怎么访问：受邀用户用托管站；没有邀请的自建中转和托管站（指向 `kb/docs/deployment.md`）
6. 添加子设备、升级与回滚、卸载
7. 自己开发：克隆、`mise install`、`pnpm install`、`process-compose up -D`、`https://vibench-dev.localhost` 登录 `dev` / `vibench-dev`、Storybook 的地址、Portless 说明
8. 限制和致谢（Paseo、noble、cacophony、snow）
9. 许可

截图来源：`pnpm storybook -p <空闲端口>`（`apps/web`）里的核心页面故事（首页、项目页、Issue 页、Workbench、Plan 审阅），按 `kb/docs/storybook.md`「截图」用 `agent-browser` 截；手机尺寸 390 px，桌面 1100 px 左右，深浅各一版；图放 `docs/images/`，每张不超过 1 MB；README 注明截图里的内容均为虚构展示数据。截完要先检查图里没有作者真名主机名（替换表已把 `Atlas` 换成 `Main`）。

**公开操作**
1. 前置：扫描报告全绿、整理已提交、核对通过、用户确认。
2. 用户在 GitHub 的 Settings → General → Danger Zone 把 `reorx/vibench` 改成 Public；或用户同意后由 Agent 执行 `gh repo edit reorx/vibench --visibility public --accept-visibility-change-consequences`。
3. 公开后：用 `git ls-remote https://github.com/reorx/vibench.git`（不带凭据）确认能匿名访问；在空目录里匿名 `git clone` 并按 README 的「自己开发」走一遍。
4. 关闭仓库的 Wiki、Projects 等没用的功能（可选）。

### 数据变动

无数据库或协议变动。新增仓库内文件：`LICENSE`、`README.md`、`docs/images/*.png`；`.gitignore` 增加 `AGENTS.local.md`、`CLAUDE.md`、`AGENTS.override.md`、`kb/local/`、私有会话归档；各 `package.json` 增加 `license` 字段。仓库外（本机）：`~/.vibench-scan/{gitleaks-personal.toml,replace.json,sync-local-agents.ts}`，`tmp/open-source-scan/` 下的报告，`AGENTS.local.md`、`kb/local/`。

### 逻辑变动

- **`deploy/hosted/cli.ts`**：`targets` 的 `host` 改读 `process.env.VIBENCH_HOSTED_HOST`，没设置就报错并提示该变量；`values.host !== target.host` 的校验保留。
- **`deploy_all.sh`**：`HOST=${VIBENCH_HOSTED_HOST:?设置 VIBENCH_HOSTED_HOST}`。
- **`deploy/test/hosted.test.ts`、`deploy/test/relay-publish.py`**：主机名换成 `hosted.example`，测试里给子进程设 `VIBENCH_HOSTED_HOST=hosted.example`；deploy 仓库路径去掉 iCloud 默认值，没设 `VIBENCH_DEPLOY_DIR` 时跳过读 deploy 仓库的那几条（`pnpm test:publish` 本来就是改 role 时才跑）。
- **`deploy/hosted/proposal/approval.md`**：按替换表处理。
- **测试、fixtures、Storybook 假数据**：按替换表改，不改逻辑。`packages/prompts/test/fixtures/clear-context-first-message.json` 里的真实 plan 文字换成一段自写的短 plan，改后 `packages/prompts/test/` 里依赖它的断言（长度、片段）同步。
- **`AGENTS.md`**：按上面的拆法瘦身，加指向 `AGENTS.local.md` 的一句话，加一条规则「README 只写给用户，开发信息放 `AGENTS.md` 或 `kb/docs/`，改了用户能感知的行为要同步 README」，`Documentation` 列表里的 `kb/docs/deployment.md` 说明改成通用说法。
- **根目录配置（`.gitignore`、各 `package.json`）、`LICENSE`、`README.md`**：按「各模块只改自己的目录」，这批根目录文件单独一个提交，说明写明原因。`deploy/`、`kb/`、各 `apps/*` 的替换各自分开提交，不要混。

### 实施步骤

阶段 A：扫描（只读，不改仓库）
- [ ] 建 `~/.vibench-scan/`（0700），写 `gitleaks-personal.toml`：每个类别一条 `[[rules]]`（tailnet 主机名和 `100.` IP、Orbit、Atlas、两个 VPS 名、`/Users/alice`、`Mobile Documents`、备份盘、其他项目名、作者邮箱）。验证：对一个含这些词的临时目录跑 `gitleaks dir`，每类都命中
- [ ] 全部历史、密钥：`gitleaks git --redact --report-format json --report-path tmp/open-source-scan/history-secrets.json .`。验证：报告里的 8 条逐条对应上面的测试常量
- [ ] 当前文件、密钥：`gitleaks dir --redact … .`（含未跟踪文件，排除 `node_modules`、`tmp`、`.live`）
- [ ] 全部历史、个人信息：`gitleaks git --config ~/.vibench-scan/gitleaks-personal.toml --redact …`，另扫当前文件。按类别和目录汇总成 `tmp/open-source-scan/summary.md`（只含计数和文件名，不含值）
- [ ] 人工过一遍：`AGENTS.md`、`deploy/`、`kb/docs/`、`kb/next-up.md`、`kb/known-issues.md`、测试数据、`apps/web/src/storybook/data/`；对每条疑似密钥确认是常量。再看一次历史里的大文件和二进制（`git rev-list --objects --all` 按大小排序前 20 个）有没有实际数据。结果追加到汇总
- [ ] 把汇总按「密钥、个人基础设施、个人信息、其他」四类给用户。**停下来等用户确认**（含邮箱、其他项目名是否要处理）

阶段 B：真密钥（只在发现时做）
- [ ] 用户作废并换新，换新的值写进 `live.env` 等用 envops；确认旧值失效
- [ ] 从当前文件里去掉
- [ ] 历史里的那份要不要改写由用户定；决定改写的话另写一份计划，不在本期顺手做

阶段 C：整理当前文件
- [ ] 写 `~/.vibench-scan/replace.json` 和 `tmp/` 里的替换脚本：只处理跟踪文件，只做整词替换，默认干跑，输出将改动的文件数和每类替换数；验证：干跑数量与阶段 A 的汇总一致
- [x] 根目录 `AGENTS.md` 说明私有归档位置。
- [ ] 先把 `AGENTS.md` 里要挪走的段落存进 `AGENTS.local.md` 和 `kb/local/ops-author.md`（从原文剪出，不重写），再瘦身 `AGENTS.md`。验证：两份合起来逐段对得上原来的 `AGENTS.md`（`git diff` 看被删部分都在本地文件里）
- [ ] 建本地 `CLAUDE.md`、生成 `AGENTS.override.md`（含 `--worktrees`）；验证：见「测试与验证」
- [ ] 替换 `kb/plans`、`kb/notes`、`kb/reviews`、`kb/next-up.md`、`kb/known-issues.md`，一个提交
- [ ] 拆 `kb/docs/deployment.md`、`multi-device.md`、`acceptance.md`，一个提交
- [ ] 改 `deploy/` 和 `deploy_all.sh`（见「逻辑变动」），在 `deploy/` 跑 `pnpm test:deploy`，改了 role 相关测试就跑 `pnpm test:publish`，一个提交
- [ ] 改测试、fixtures、Storybook 假数据，按包分提交；每个包跑相关测试（`pnpm test test/<文件>`）
- [ ] 在根目录跑 `pnpm test --changed` 和 `pnpm typecheck`

阶段 D：许可证和 README
- [ ] 从 apache.org 取 Apache-2.0 文本写 `LICENSE`，版权行经用户确认；各 `package.json` 加 `license`（`pnpm` 命令不用，直接改字段），根目录配置一个提交
- [ ] 在 Storybook 里按 `kb/docs/storybook.md` 截图，存 `docs/images/`，同时归档到 `tmp/<日期>-open-source-readme/`
- [ ] 写 `README.md`（结构见上）；P5 之前的安装一节用「发布后补上」的说法，并在 `kb/next-up.md` 记「P5 完成后补 README 安装命令」，同时在 P5 的 spec 实施步骤里加这一条
- [ ] 重跑阶段 A 的四条扫描命令到新的报告文件；个人信息扫描对当前文件应为 0，历史里的命中数应和阶段 A 相同（证明没改写历史：`git rev-parse master` 之前的提交哈希未变）

阶段 E：公开
- [ ] 给用户：新的汇总、README 预览、历史里保留的内容清单（含邮箱），请用户确认
- [ ] 用户（或确认后由 Agent）改成 Public
- [ ] 匿名核对（见「公开操作」），按 README 在空目录里把 dev 环境跑起来
- [ ] 清理：`tmp/open-source-scan/` 的报告保留在本机；把本期结果摘要写进 私有会话归档 的本地记录，勾选总 plan 里 P4 那一步

### 测试与验证

| PRD 验收标准 | 验证 |
|---|---|
| 扫描报告里没有未处理的密钥；有过的已作废换新 | 阶段 A 的两条密钥扫描（历史和当前文件）：报告里每条都有结论（测试常量，或已处理）；阶段 D 末尾复扫后无新增；真密钥若有，记录作废时间和换新确认 |
| 作者开 Agent 会话，仍能读到本地文件里的机器信息和规则 | Claude：在仓库根目录起会话，`/memory` 列出 `AGENTS.md`、`AGENTS.local.md`；问「子设备怎么做实机测试」能答出本地规则。Codex：起会话问同一个问题，同时问一个公开规则。再在 `git worktree` 里测一次，确认读到的是公开 `AGENTS.md`（预期无本地部分）或脚本已拷入。别人的机器：移走本地三个文件的干净 clone 里 Claude 仍读到 `AGENTS.md` |
| 根目录有 LICENSE 和 README | `ls LICENSE README.md`；`LICENSE` 的 sha 与 apache.org 的标准文本一致（版权行除外）；GitHub 页面识别出 Apache-2.0（公开后） |
| 公开后不登录能 clone；照 README 能把 dev 环境跑起来 | 阶段 E：在空目录、没有 SSH 密钥的环境（`GIT_SSH_COMMAND=false` 并用 https 地址）匿名 clone，按 README 的开发一节依次跑；用 `curl -I https://vibench-dev.localhost` 和登录 `dev` / `vibench-dev` 验证；跑完 `process-compose down` |
| 回归 | `pnpm test --changed`、`pnpm typecheck`；改了 `deploy/` 就 `pnpm test:deploy`；`deploy/` 的 role 相关改动跑 `pnpm test:publish`；`apps/web` 的 `pnpm test:stories` 只在改了故事假数据时跑 |

实机验收：发布前用 `kb/docs/acceptance-steps.md` 里不涉及会话逻辑的部分不需要；本期没有改会话逻辑、Dispatcher 或协议，不走真实 claude 的走查。

### 风险与待定

- **作者邮箱留在历史里（需用户决定）**：1851 个提交都带同一个邮箱，公开后任何人 `git log` 都能看到。选项：（a）保留（推荐，PRD 已定不改写历史；GitHub 上该邮箱多半早已通过别的公开提交暴露，且可以在 GitHub 设置里把以后的提交换成 noreply）；（b）用 `git filter-repo --mailmap` 改写邮箱：所有提交哈希变化，`origin/master`、`live` 分支和 worktree、Vibench live 的 `deploy` 记录的提交号、plan 里引用的提交号（例如 `3dac19a`）全部失效，要强推，现有 clone 都要重来。
- **历史里保留的内容（需用户确认）**：tailnet 主机名和作者 tailnet 的 IP、子设备和主设备名、VPS 别名、本机路径、备份盘、其他项目名及部分真实 plan 文字、私有会话归档 的全部内容（413 个文件，仍可从历史取到）。其中会话流水账可能带有私人内容，用户公开前至少抽查一次。如果用户不接受，唯一办法是改写历史，同上一条的后果。
- **疑似真密钥（目前没有）**：gitleaks 默认规则对非标准格式的密钥可能漏报，Dispatcher 的密钥、VAPID 私钥、relay 邀请码、`registration.json` 的凭据都是项目自己的格式。人工复核要专门 grep 这些名字（`VAPID`、`credential`、`invite`、`PRIVATE KEY`、`Bearer`）。想要更强的保证，用户可以自己装 trufflehog 跑一遍（`trufflehog git file://. --only-verified`），结果只留本机。
- **改写历史的后果（若发生）**：见上；另外 私有会话归档 里引用的提交号、Vibench 的 worktree 记录和 `live` 分支的 `reset --hard` 跟随都要重新对齐，且 GitHub 的缓存视图和 fork 里仍可能留着旧提交。
- **会话归档已迁出仓库**。工作树里不保留副本，历史引用仅保留文件名。
- **`deploy/` 改读环境变量**：`VIBENCH_HOSTED_HOST` 作者需要在 shell 环境里设（可放 `~/.zshrc` 或 `AGENTS.local.md` 里记一笔）；没设时 `pnpm hosted ...`、`deploy_all.sh` 报错而不是默认发布到 VPS，这是有意的。此改动与总 plan 不冲突，P5 的发布流程要沿用同一变量。
- **`AGENTS.override.md` 超过 Codex 的 32 KB**：实现时先量；超了在本机配置里调高，不改仓库。
- **`AGENTS.override.md` 过期**：改了 `AGENTS.md` 后忘了重新生成，Codex 读到旧规则。缓解：脚本幂等、可挂在本地 git hook（`post-merge`、`post-checkout`）上，本期只做脚本，不强制。
- **本地 `CLAUDE.md` 会让 Claude 不再自己读 `AGENTS.md`**：靠里面的 `@AGENTS.md` 补回，见「方案」。已写进验证。
- **替换后测试的字符串长度或排序**：`Atlas`→`Main` 等改动可能影响断言（例如排序、截断、编码路径）；靠逐包跑相关测试发现。`packages/prompts` 的 fixture 改动要特别小心首条消息渲染的断言。
- **公开后的 P5 依赖**：README 安装一节要在 P5 补。公开后再改 README 不影响仓库的可见性，不是阻塞，但要记在 `kb/next-up.md`。
- **总 plan 的冲突**：无。D14（保留历史公开、Apache-2.0，用户 2026-11-13 再次确认）全部满足；本期只有「不改写历史」「不加 NOTICE」这两处与 D14 一致的选择。

