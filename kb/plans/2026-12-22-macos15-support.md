---
created: 2026-12-22
tags:
  - release
  - install
  - sqlite
  - macos
---

# 最低系统改回 macOS 15：修好 macOS 15 上装不了的问题，先发一版（T226，#163）

状态：用户已批准（Q283），并定了发急修 1.2.6、只带修复（Q281），同意把急修的改动推到公开的试跑仓库（Q282）。实施 Task：T229（A）、T230（B）、T232（C）、T231（D）。发布另写发布计划，由用户批准。

**已完成**：修复随稳定版 1.2.6 在 2026-12-22 发布，#163 已关。来源提交 `5cb0a9a52`（急修分支 `stable/1.2` 的 `28f660f1a` 加版本提交），公开提交和标签 v1.2.6 是 `8b46b378e`。结果和没验证的项见下面「实施步骤」。

**限制（用户 E:4666）：这次发布不重启、不升级开发主机上的 Vibench。** 急修这条发布路不需要动它，依据见「风险与待定」。

## PRD

### 背景

- 公开仓库的 [issue #1](https://github.com/reorx/vibench/issues/1)：一位用户在 macOS 15 上安装后，`vibench setup` 停在「Server 60 秒内没有起来」。日志是迁移报 `near "ORDER": syntax error`，和我们在 GitHub 的 macos-15 机器上复现的完全一样（#163）。
- 原因：Server 用系统自带的 SQLite。macOS 15.8.3 自带 3.43.2，有四条迁移在聚合函数里写了 `ORDER BY`，这个写法要 3.44。公开的 1.2.4、1.2.5 在 macOS 15 上都起不来。这四条迁移最早的写于 2026-11-16，推测 1.0.0 以来的公开版都有这个问题，所以 macOS 15 上不存在装好了的用户。
- 当天早些时候定过「不修，最低系统 macOS 26」（Q270），并已按它改了安装脚本和产品里的检查（T221，本地 master，未发布）、官网和 README 的文字（T219，官网已上线）。用户看到 issue #1 后改了决定：最低系统是 macOS 15（D38）。
- 用户已定：修好就先发一版，用现有的本机发布流程，不等发布自动化（Q278）；issue #1 发版后再回复（Q279）。

### 目标

macOS 15 的 Mac 能全新装上 Vibench 并用起来；安装脚本、产品、官网和文档说的最低系统都是 macOS 15；以后再写出旧系统跑不了的 SQL，在提交时或发布前就被拦住。

### 功能与交互

1. **macOS 15 上全新安装**：安装命令装完进入 `vibench setup`，Server 起得来，设置走完，网页能打开。
2. **比 macOS 15 旧的系统**：安装命令在下载之前拒绝，写明「Vibench 需要 macOS 15 或更新版本，这台是 macOS X」。读不出系统版本时也拒绝（沿用 T221 的做法）。
3. **已经在 macOS 15 上装了 1.2.4 或 1.2.5、卡在 setup 的 Mac**（issue #1 的用户就是）：更新说明里给出恢复办法。预期是 `vibench upgrade` 之后再运行 `vibench setup`，按 1.2.5 的代码推断走得通（见「现状」），但要在真实的 macOS 15 上走通才写进去。重新运行安装命令不行：库文件已经在了，安装脚本会拒绝换版本。升级失败会退回 1.2.5，而它在 macOS 15 上本来就起不来，所以说明里还要写失败时的退路：「先 `vibench uninstall --full` 再重新安装」，同样要走通。
4. **已经在 macOS 26 上用着的人**：没有可见变化，照常 `vibench upgrade`。走急修时手机网页不用动。
5. **官网、文档站、README**：系统要求改成「macOS 15 或更新」。修复版上线之后才改，之前保持「macOS 26」，因为线上的 1.2.5 在 macOS 15 上确实用不了。
6. **发版后**在 issue #1 回复，文字先给用户确认。

### 不做的事

- **不支持 macOS 14**。它自带的 SQLite 推测也是 3.43.2（凭印象，没查证），修好后很可能也能用，但 GitHub 已经没有 macos-14 机器，测不了。安装脚本照「低于 15 就拒绝」处理。
- **不随包带一份 SQLite**（理由见「方案」D1）。
- **不在 macOS 15 上验证要图形界面的部分**：权限引导、`Vibench.app` 的身份、本地网络检查、真实的 claude 会话。GitHub 的机器没有界面和登录态。这些记为没验证，见「风险与待定」。
- 不改发布自动化本身；只把结论交给 T185。

### 验收标准

- GitHub 的 macos-15 机器上：用修好的包全新安装，`vibench setup` 走完，Server 和 Dispatcher 都在运行。
- 同一台机器上：先装公开的 1.2.5（setup 失败），再按更新说明里的恢复办法操作，最后 setup 走完。
- macOS 26 上：1.2.5 升到修复版、回滚、再升，都通过（现有的验收步骤）。
- 在 SQLite 3.43.2 上，Server 的全部迁移和设备库的全部迁移逐条执行，零失败。
- 改写后的四条迁移，和原来的写法在同一份数据上结果一致。
- 低于 macOS 15 时安装脚本拒绝，文字如上；macOS 15 及以上放行。
- 修复版上线后，官网安装页、常见问题、首页安装段和 README 都写「macOS 15 或更新」。

## Tech Design

### 方案

四件事：改写四条迁移；把最低版本从 26 改成 15；加两道防再犯的检查；从 1.2.5 开急修分支发 1.2.6。

**D1 改写四条迁移，不随包带 SQLite。**

- 四条都是「聚合函数里写 `ORDER BY`」。改成先排好序的子查询再聚合，或窗口函数加完整的帧。上一轮已经验证过这两种写法在 3.43.2 和 3.51.0 上都保持顺序（`tmp/2026-12-22-macos15-install/scripts/window-form.ts`）。
- 改旧迁移不影响已经装好的库：`apps/server/src/db/client.ts` 交给 drizzle 的 `getMigrationsToRun`，上一轮查明它按名字判断执行过没有。已装好的库全在 macOS 26 上，都执行过原来的写法；改写后的版本只会在全新的空库上执行，这时四条迁移要回填的表都是空的。所以数据风险很小，但仍要求两种写法在有数据时结果一致。
- 被否决：**随包带一份 SQLite**（`Database.setCustomSQLite`，Bun 文档确认要在开第一个库之前调用，只在 macOS 上起作用）。好处是所有系统行为一致，这一类问题彻底消失。代价是发布包多一个要签名的动态库，Server 和 Dispatcher 的启动都要改；子设备现在只下载单个二进制，多一个文件要改下载和自动更新；还推翻了 `kb/plans/2026-12-07-runtime-layering/server-on-bun.md` 的 B10。作为急修太大。以后如果某个功能确实要更新的 SQLite，或者这类问题再出现，再单独立项。

**D2 发急修 1.2.6：从 1.2.5 的构建提交开分支，只带修复。（用户 Q281 选定）**

| | 急修 1.2.6（已选） | 从 master 发常规版（至少 1.2.9） |
|---|---|---|
| 带什么 | 四条迁移的改写、安装脚本的最低版本 14→15、更新说明 | master 比 1.2.5 多 112 个提交、516 个文件：局域网访问、Discord 入口、手机界面调整等，另有一条新迁移 |
| 手机 | 不受影响。接口版本不变，网页不用换 | 接口版本 162→170，用户要先升级 Mac 再开手机网页 |
| 多快 | 修好、验完就能发 | 当时的文档要求 live 先用这份包几天（建议三天，2026-12-22 已撤掉），发布前还要跑全量测试 |
| 流程 | 文档里的急修一路：`pnpm release stable 1.2.6 --ref <分支>`。它拒绝接口、隧道、协议或迁移条数有变化的包，这次都不变（只比条数，`deploy/release/candidate.ts`） | 常规一路 |
| 对 Q260 的影响 | 没有。下一个功能版仍然等发布自动化，用新流程发 | 这一版用本机流程发掉，新流程的第一次真实发布顺延到再下一版 |
| 风险 | 急修一路在 T183 拆步骤之后没有真实跑过；1.2.5 那个提交上没有 `scripts/discord/`，公告要从 master 渲染 | 改动面大，出问题的面也大 |

版本号用 1.2.6：急修分支上 `apps/cli/package.json` 是 1.2.5；master 已经是 1.2.9，以后的版本不会和它撞。

**D3 最低版本 15，两处各改各的。**

- master：T221 留下的检查全部保留，只把 26 换成 15。要一起改的文件 `apps/cli/src/macos.ts` 开头已经列了。`Vibench.app` 的 `LSMinimumSystemVersion` 和编译目标改成 15.0。
- 急修分支：1.2.5 只有安装脚本一处检查（低于 14 拒绝，文字是「Vibench.app 需要 macOS 14 或更新版本」），改成低于 15 拒绝，文字照「功能与交互」第 2 条。T221 的其余检查（setup、upgrade、子设备安装脚本）不挑进急修，随下一个功能版出去。`Vibench.app` 在急修里不动，它在 1.2.4 上已经在 macOS 15 装上并启动过。

**D4 防再犯，两道。**

1. **提交时**：Server 里加一条测试，扫 `apps/server/drizzle/` 和 `packages/sessions/drizzle/` 的全部迁移 SQL，出现 3.43.2 不认的写法就失败，报出文件和行。规则从上一轮的 `scan-sql.py` 搬：聚合函数里的 `ORDER BY`、`string_agg`、`concat`、`jsonb_*`、`json_pretty`、`unistr`、3.44 以后才有的 `strftime` 格式符等。`apps/server/AGENTS.md`「写迁移」加一句最低 SQLite 是 3.43.2（macOS 15 自带）。它是静态检查，只拦已知的写法。
2. **发布前**（交给 T185）：发布 workflow 在 macos-15 和 macos-26 两种机器上都跑验收（全新安装、升级、回滚，每遍约 1 分钟），都是硬闸。另在 macos-15 上跑碰数据库的几个包的单测（`apps/server`、`packages/sessions`、`packages/coordinator`、`apps/dispatcher`），这是唯一能在真的旧 SQLite 上覆盖运行期 SQL 的办法。它们先不当硬闸：GitHub 的 macOS 机器只有 3 核，这几个包在 macos-26 上已有多条超过 5 秒时限。T232 先在 macos-15 上跑一遍摸底，把「时限太紧」和「旧 SQLite 不支持」分开，再由 T185 定哪些当硬闸。编译和签名打包用 macos-26：Bun 编出的二进制不依赖系统 SDK，`Vibench.app` 用编译目标 15 即可，和现在在开发主机上编的一致。

**D5 这次怎么在真实的 macOS 15 上验证：把急修分支推到公开的 CI 试跑仓库，用它的 macos-15 机器。（用户 Q282 同意）**

- 那个仓库现在放的是公开的 1.2.5 快照。推上去的只比它多：四个改写后的 SQL 文件、一条测试、安装脚本的一行和它的测试、更新说明。这些内容发版时本来就会公开，提前一两天公开没有敏感内容。
- **不直接推急修分支。** 急修分支基于私有提交，带着私有历史。做法是在试跑仓库已有的 1.2.5 快照上加新提交，只放上面这些文件的改动，推之前逐个文件核对。
- **急修分支上另有两处文档不推到试跑仓库**：`kb/docs/deployment.md`「install.sh」一句和 `landing-design/docs/pages/install.md` 一条，原来写「macOS 14」，在急修分支上改成 15，免得 1.2.6 公开后文档和安装脚本自相矛盾。它们不在 Q282 同意的范围里，所以留在分支上，随 1.2.6 正式公开，届时在发布计划里请用户确认。
- 构建用 macos-26，验收用 macos-15，分成两个 job，包作为产物传过去；只改 workflow，不改产品代码。验收机上没有我们装的 Node 和 Bun，和用户的 Mac 一样。
- **试跑验不到签名这一段**：公开的 1.2.5 有 Developer ID 签名，试跑构建的包没有，升级时要带 `VIBENCH_ALLOW_SIGNER_CHANGE=1` 才不被拒绝。「签名的 1.2.5 升到签名的 1.2.6」留到发布时验，见 D6。
- 备选：在开发主机上起一台 macOS 15 虚拟机（tart 或 lume，要下载约 15 GB 的镜像，占几十 GB 磁盘）。好处是不用提前公开代码，有图形界面，能验权限引导；以后每次发版也能用。这次不推荐，因为现成的 runner 今天就能用。

**D6 发布时，GitHub Release 公开之后、切站之前，在 macos-15 上用签名包真实装一遍。（建议，写进发布计划由用户定）**

- 为什么：只有这时才有签名的 1.2.6 可以公开下载，而 `vibench upgrade` 和默认的安装命令在切站之前还看不到它，出了问题影响面最小。
- 验什么：`install.sh --version 1.2.6` 全新安装并走完 setup；先装 1.2.5、卡住后下载 1.2.6 的包用 `vibench upgrade --from <包>` 恢复（两边都有签名，不用带放行变量）。
- 怎么停在这两步之间（读 `deploy/release/stable.ts` 和 `stable-steps.ts` 的结论，没有实际跑过）：`pnpm release stable` 没有停在中间的选项，它只在公开之前问一次，问的是「推送标签、公开 Release 并更新 app 站」，答应了就一路做到切站。但每一步可以单独运行，状态都在候选目录里。所以：
  1. 运行 `pnpm release stable 1.2.6 --ref <分支>`，不加 `--yes`，到那句确认时不答应。它停下，进度记到摘要核对为止。
  2. `pnpm release step public 1.2.6 --yes`，只公开 Release 和标签。
  3. 在 macos-15 上验。
  4. 通过后重新运行第 1 条命令并答应：Release 已公开，它不会重复公开，接着切站和核对安装。
  5. 没通过就 `pnpm release withdraw 1.2.6 --yes`：app 站还是 1.2.5，它只把 GitHub Release 标成预发布。
- 代价：Release 公开到切站之间，关注仓库的人会收到新版本通知，并能用 `--version` 装到它。

### 数据变动

- 表结构不变，迁移条数不变（急修分支 114 条，master 115 条）。
- 四条迁移的 SQL 文本改写，语义不变：`20261116091032_agent_preset_usage`、`20261116153202_issue_choice_preset_usage`、`20261118101051_verification_history`、`20261212134500_coordinator_entry_refs`。
- 已装好的库不重跑它们，`__drizzle_migrations` 里存的旧 hash 不动、也不比对。

### 接口变动

- 没有 HTTP、推送或协议的变化，`API_VERSION` 不加。
- 用户看得到的文字：安装脚本、`vibench setup`、`vibench upgrade`、子设备安装脚本里的「macOS 26」改成「macOS 15」（后三处只在 master）。
- `apps/cli` 有改动，CLI 版本号照惯例加一（master）。

### 风险与待定

- **运行期的 SQL 没有在 3.43.2 上跑过。** 上一轮只做了静态扫描，686 个文件里没有发现更新的写法。实施时要用 3.43.2 把碰数据库的测试跑一遍。如果冒出迁移之外的不兼容，同类的（换个写法就行）一并修；不是同类的，或者要动的地方多于几处，停下报告，急修的范围要重新定。
- **卡住的 Mac 怎么恢复只有读代码的结论，没有实测。** 按 1.2.5 的代码，「setup 没走完、库是空的、Dispatcher 没配过」时 `vibench upgrade` 能成功（见「现状」），T232 在真实的 macOS 15 上验。没验过的一处：升级前的快照用的是 1.2.5 自带的工具，它在 SQLite 3.43.2 上能不能跑。另外这些 Mac 上 Server 每次重启都会在 `~/.vibench/data/` 留一份 `vibench.sqlite.bak-…` 备份（空库，很小，但会一直攒），恢复办法里要告诉用户可以删。
- **macOS 15 上要图形界面的部分没有验证**：权限引导（macOS 26.1 改过裸可执行文件在权限列表里的行为，15 上不同）、本地网络检查（读的系统文件只在 26.7.1 和 27.0.1 上核对过，设计上读不出就显示未知）、真实的 claude 会话。发版后可以请 issue #1 的用户反馈，或者以后用虚拟机补。
- **只验了 15.8.3。** 更早的 macOS 15.x 自带的 SQLite 版本没查，推测相同。
- **急修一路没有真实跑过现在的工具。** T183 之后 `pnpm release stable --ref` 没有真实发过版。发布计划的第一步用 `--dry-run` 把阻塞项列出来。已知要处理的：公告从 master 渲染；中转兼容样例的 `stableVersion` 在那个提交上是不是 1.2.5 要核对；`cut` 的「线上中转已经跟上」那一项拿急修提交去比，结果要看预演。
- **急修这条发布路不动开发主机上的 Vibench**（读 `deploy/release/stable.ts`、`stable-steps.ts`、`app-site.ts` 的结论）：
  - 带 `--ref` 时命令不读 live 的状态，包是从分支另行构建的，不要求 live 先换成这份包。1.2.5 那次升 live 是常规一路的要求（常规版发的就是 live 正在运行的包），急修没有这个要求。live 现在是 1.2.8-local，库比 1.2.6 新，本来也装不了 1.2.6。
  - 本机演练和最后的安装核对都装进临时目录，带 `--no-setup`，不注册后台服务，不碰 `~/.vibench`。
  - 表一（把长期安装升到候选包）按 `kb/plans/2026-12-17-distribution/publish.md` 在测试机的长期账号上做，不在开发主机上。那台机器上的长期安装是不是 1.2.5，发布计划里先核对。
  - 切站换的是 VPS 上的 app 站。
  - 会占开发主机资源但不重启任何东西的两步：构建签名包，和急修必须新跑的完整托管检查（约十分钟，在临时 worktree 里起自己的一套）。负载高时发布计划里安排错开。
  - 发布后 live 留在原来的版本，不需要也不应该升到 1.2.6。
- **试跑仓库的 macOS 机器很紧**，排队可能十几分钟以上，要插队先告诉 release-ci-probe。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- 开库和迁移：`apps/server/src/db/client.ts` 的 `openDatabase` / `migrateSafely`。待执行的迁移在一个事务里跑，失败整个撤销，Server 不启动；每次启动先 `VACUUM INTO` 备份一份。安装版里服务由 launchd 带退避地反复重启。
- 四条迁移里出问题的语句：
  - `20261116091032_agent_preset_usage` 第 1 句：`json_group_array(json_set(...) ORDER BY CAST(key AS INTEGER))`，对 `json_each(agent_presets.presets)`。
  - `20261116153202_issue_choice_preset_usage` 第 1 句：同样的形状，多一个 `JOIN issue_choices`。
  - `20261118101051_verification_history` 第 11 句：递归 CTE 末尾 `group_concat(..., char(10) ORDER BY n)`，`GROUP BY id`。
  - `20261212134500_coordinator_entry_refs` 第 1 句：临时视图里 `json_group_array(... ORDER BY pos)`，`GROUP BY src, rid, field HAVING max(old)`。后面的语句报错都是因为这个视图没建出来。
- 最低版本检查（T221，7719e3554）：`apps/cli/src/macos.ts`（`OLDEST = 26`，`macosRefusal`），调用处 `apps/cli/src/admin/context.ts` 的 `requireMacos`（`setup.ts`、`upgrade.ts`）、`apps/cli/src/entries.ts` 的 `refuseOldMacos`（`migrate-check`）；`deploy/release/install.sh`；`apps/server/src/http/dispatcher-install.ts`；`deploy/release/steps.ts`（`-mmacosx-version-min=26`）；`deploy/release/app/Info.plist`。测试在 `deploy/test/install.test.ts`、`deploy/test/release.test.ts`、`apps/cli/test/entries.test.ts`、`apps/cli/test/admin/{setup,upgrade}.test.ts`、`apps/cli/test/admin/support/context.ts`、`apps/server/test/cli-install.test.ts`。文档在 `kb/docs/deployment.md`「系统要求」「install.sh」「升级与回滚」、`kb/docs/multi-device.md`、`kb/docs/server-api.md`、`kb/docs/cli-internals.md`。
- 官网和 README（T219）：`landing-design/docs/pages/install.md`、`faq.md`，`landing-design/site/copy.toml` 的 `install.need`，`README.md`，以及它们生成的 HTML。线上 Worker fa637329。下一版发布之前不能从 master 整站发官网（E:4181），T219 是以线上版本为基线只换这几页发的。
- 1.2.5 的构建提交是 `8384b07603e1`（`tmp/release/1.2.5/`），那里安装脚本的检查在 `deploy/release/install.sh` 第 65 行。
- 2026-12-22 在当前 master 上复核：用 3.43.2 逐条执行 Server 的 115 条迁移（703 句），只有上面四条失败；设备库 4 条迁移（39 句）零失败。
- 1.2.5 在卡住的 Mac 上会怎么做（读 `8384b07603e1` 的 `apps/cli/src/admin/upgrade.ts`、`setup.ts`、`deploy/release/install.sh`）：
  - `vibench setup` 在启动 Server 之前就写好了 `config.toml`，Dispatcher 的配置在后面的步骤，还没写。
  - `vibench upgrade` 预检：库文件在，读出已执行 0 条迁移，用新包在副本上演练迁移。切版本后因为有 `config.toml`，会启动 Server 并等它健康；Dispatcher 没配置过就跳过，不算失败。
  - 再运行 `vibench setup`：读已有的配置，Server 已在运行就接着往下走。
  - 重新运行安装命令：库文件已存在而版本不同时，安装脚本拒绝并提示改用 `vibench upgrade`。
  - 升级失败会退回 1.2.5。
- 上一轮留下的材料：`tmp/2026-12-22-macos15-install/`（`lib/libsqlite3-3.43.2.dylib`、`scripts/run-migrations.ts`、`scripts/window-form.ts`、`scripts/scan-sql.py`、结果）。macOS 15 的运行记录：`tmp/2026-12-22-release-ci-probe/runs/mac15/`。
- Bun 的 `node:sqlite` 在 macOS 上用系统的 `libsqlite3.dylib`；`Database.setCustomSQLite(路径)` 在开第一个库之前调用，`node:sqlite` 也跟着换（`run-migrations.ts` 就是这么用的）。

### 逻辑变动

**任务 A（T229）：迁移修复和提交时的检查（master）**

- 改写四条迁移的出问题的语句，其余语句不动。提交只含 `apps/server/drizzle/` 下这四个 `migration.sql`，方便挑进急修分支。
- 新增 `apps/server/test/` 下一个测试文件，做 D4 第 1 条的静态检查。单独一个提交，同样挑进急修分支。
- `apps/server/AGENTS.md`「写迁移」加一句，再单独一个提交，不进急修：推到试跑仓库的内容不超出用户同意的范围。
- 不改 `apps/server/package.json`（T224 改过 test 那一行）和现有测试。

**任务 B（T230）：最低版本 26 → 15（master）**

- 改「现状」里列的 T221 全部位置和对应测试、文档。`kb/docs/deployment.md`「系统要求」的理由改写成：最低 macOS 15，它自带的 SQLite 3.43.2 是迁移和查询要兼容的下限。
- `apps/cli/package.json` 版本加一。

**任务 C（T232）：急修分支和 macOS 15 上的验证**

- 从 `8384b07603e1` 开分支，挑入任务 A 的前两个提交；改安装脚本那一处检查和它的测试；同一提交里两处写「macOS 14」的文档改成 15（不推到试跑仓库，见 D5）；`CHANGELOG.md` 加 `## 1.2.6`（修复说明、最低 macOS 15、卡住的 Mac 怎么恢复和失败时的退路），文字交用户过目。
- 在试跑仓库的 1.2.5 快照上加本次改动（不推私有分支），跑：
  - macos-15：全新安装本次构建的包并走完 setup。
  - macos-15：先装公开的 1.2.5，setup 失败（断言日志里是 `near "ORDER"`），`VIBENCH_ALLOW_SIGNER_CHANGE=1 vibench upgrade --from <包> --yes`，再 setup 走完。
  - macos-15：同样卡住后走 `vibench uninstall --full` 再全新安装。
  - macos-26：现有的验收。
  - macos-15：四个碰数据库的包的单测摸底。
- 本机不运行会装进 `~/.vibench` 的命令（E:4666）。

**任务 D（T231）：官网、文档站和 README 的文字**

- 「macOS 26」改回「macOS 15」，常见问题里「系统比 macOS 26 旧」那一行同改。提交到 master。**官网等 1.2.6 切站之后才发**，照 T219 的办法以线上版本为基线只换这几页，记回退点。

**发布（另写发布计划，用户批准后执行）**：不重启、不升级开发主机上的 Vibench（E:4666）；`cut` 和 `stable` 先 `--dry-run`；公开快照核准，其中两处「macOS 14」文档的改动请用户确认；签名包、托管检查、测试机上的表一；公告和更新说明一起给用户确认；公开后、切站前在 macos-15 上用签名包验一遍（D6，由用户定要不要）；切站；发官网文字；在 issue #1 回复（文字先确认）；master 补上 1.2.6 的更新说明和中转兼容样例的 `stableVersion`；关 #163。

**交给 T185**：D4 第 2 条。

### 实施步骤

- [x] 用户批准方案（Q283），定 D2（Q281：急修）和 D5（Q282：同意）
- [x] 任务 A（T229）：改写迁移并验证；加静态检查
- [x] 任务 B（T230）：最低版本改成 15（和 A 并行）。`a24ff37f7`，CLI 1.2.10
- [x] 任务 C（T232）：急修分支，macOS 15 上验证，定下恢复办法（等 A）。分支头 `28f660f1a`。没签名的包在 macOS 15.8.3 上全新安装、`vibench upgrade --from` 再 `vibench setup`、升级失败后 `vibench uninstall --full` 再重装都通过；macOS 26.7.3 上完整安装后升级、回滚、再升通过
- [x] 任务 D（T231）：改文字并提交，不发（可随时做）。`886ef9250`，官网随 1.2.6 发
- [x] 发布计划和发布（等 C）。计划 T233，用户批准（Q307）；发布 T245：GitHub Release v1.2.6 2026-12-22 20:45 公开，app 站 21:03 切到 1.2.6。切站后用公开的签名包在 macOS 15.8.3 上全新安装、照更新说明输入 `vibench upgrade` 和 `vibench setup` 恢复卡住的 1.2.5，都通过。没验证：工作中的会话升级后接着做（用户同意豁免，Q289）、macOS 15 上要图形界面的授权和真实的 claude 会话、早于 15.8.3 的 macOS 15。#172 不在这一版里
- [x] 发官网文字、回复 issue #1、关 #163（等发布）。官网 2026-12-22 21:06 上线（T246）：系统要求写 macOS 15，版本号 1.2.6，`/discord` 换成永久邀请。issue #1 已回复，没有关，等对方确认能用。#163 已关

### 测试与验证

任务 A：

- 静态检查的测试先在没改写的迁移上跑，要看到它报出这四处，改写后通过。
- 用 `tmp/2026-12-22-macos15-install/lib/libsqlite3-3.43.2.dylib` 和 `run-migrations.ts` 跑 Server 的全部迁移和设备库的全部迁移，零失败。
- 对照检查（两份实现必须一致）：给四条迁移各造一份覆盖各分支的数据（多行、乱序、要改和不要改的混着），分别用原来的写法（3.51.0）和改写后的写法（3.51.0 和 3.43.2）执行，比较表的内容。脚本和结果放任务的 tmp 目录，不留成常驻测试：照 `apps/server/AGENTS.md`，回填的测试在 live 执行过之后不保留，而原来的写法 live 早已执行过。
- 用预加载把 SQLite 换成 3.43.2，把 `apps/server`、`packages/sessions`、`packages/coordinator`、`apps/dispatcher` 的测试各跑一遍，一次一组，记下通过数和失败项。先确认预加载确实生效（`sqlite_version()` 是 3.43.2）。**不要用 `BUN_OPTIONS=--preload` 配 `pnpm test`**：它会无限自我调用，2026-12-22 因此拖垮过开发主机。预加载写在 `bun test` 后面并经过测试锁：在包目录里 `mise exec -- node ../../scripts/test-lock.ts bun test --isolate --preload <绝对路径> -- test/<一个文件>`，先跑一个文件、看进程数正常再往下。本机负载高就放到测试机。
- 收尾：`pnpm test:remote unit --changed`、`pnpm typecheck`。

任务 B：改掉的每条拒绝用例先失败再通过（15.x 放行、14.x 拒绝、读不出拒绝）；`pnpm test:remote unit --changed`、`pnpm test:deploy`、`pnpm typecheck`。

任务 C：「验收标准」前三条和「逻辑变动」里列的五组运行，在试跑仓库的运行记录里逐条对上，日志存进任务的 tmp 目录。急修分支上跑 `deploy/test/install.test.ts` 和 Server 的迁移测试。签名包的升级这里验不到，留给发布（D6）。

任务 D：正式构建和术语检查通过；发布时线上回读。

没有改 Server 的会话逻辑、Dispatcher 和协议，不需要按 `kb/docs/verification-steps.md` 对真实的 claude 走查。
