---
created: 2026-10-21
tags:
  - multi-device
  - dispatcher
  - coordination
---

# 多台 Mac 接入：执行协调记录

本文由 Claude coordinator 编写，主计划是[多台 Mac 接入：子设备从主设备取代码执行 Issue](2026-10-20-multi-device-dispatcher.md)（下称"主计划"）。coordinator 只拆分、派发、审阅、维护共享文件，不写代码，也不运行应用。所有任务都在当前 checkout（`/Users/alice/Code/vibench`，master）上做，不建 worktree，不建分支，不发布 live。

下表"决策者"一栏写 coordinator 的，都没有经过用户确认。执行者不同意的，写进自己总结的「交给 coordinator」。

## 决定

| 问题 | 决定 | 决策者 |
|---|---|---|
| 产品范围和行为 | 按主计划的 PRD，不重开讨论 | 用户（PRD 已确认） |
| Tech Design | 按主计划。调研发现做不到、或者与 PRD 冲突时，停下来告诉 coordinator，不悄悄偏离 | coordinator 写的，用户没有逐条确认 |
| 执行者类型 | 界面（W1、W2）用 Claude Code，默认模型；其余用 Astra（Codex，gpt-6-astra，effort medium） | 用户的默认分工 |
| 拆分 | 按接口两侧一起改来拆：每个任务把自己那部分的协议、Server、Dispatcher、HTTP 类型和文档一起做完。具体见「任务」 | coordinator |
| 并行 | R 和 A 同时做（R 不改代码）；Web 和后端两条线可以同时做：Web 的任务只改 `apps/web`，后端的任务不碰 `apps/web`。同一条线里一项签收后再派下一项。目前是 W1 ∥ D、E，W2 ∥ H、S | 用户（2026-10-21）同意了 W1 ∥ D、E，coordinator 按同样的规则用于 W2 ∥ H、S |
| 顺序 | R ∥ A → B → C → F → G → (D → E) ∥ W1 → H ∥ W2 → S → V ∥ Q | coordinator：设备页要用的接口都在 A、B、C、F、G 里，先做完它们，W1 才能照实际接口写，并且能和 D、E 并行 |
| 迁移 | A 一次做完主计划「数据变动」里的全部列和表。后面的任务发现要改，就加一个新迁移，不改 A 的迁移 | coordinator：dev 库只演练和迁移一次；迁移一旦在 dev 上执行过，就不能再改 |
| 协议版本 | 只在 A 升到 7。之后每个任务把自己的命令和字段加进 `packages/protocol`，版本仍然是 7，单独提交 | coordinator：v7 还没发布到 live，dev 的 Server 和 Dispatcher 来自同一个 checkout |
| `packages/http` | 每个任务改自己的那部分，单独提交，提交说明写明原因。W1 开始之前（A、B、C、F、G），为了让全仓 typecheck 通过，可以顺带改 `apps/web` 的 API client 和假 Server 的数据（只补字段和默认值，不做界面）。D、E 与 W1 并行，所以只加**可选字段或新类型**，不改 `apps/web` | 用户确认了并行方式，具体规则是 coordinator 定的 |
| 额度解析 | F 在 `apps/server/src/agents/claude/view.ts` 现有的 `rate_limit_event` 解析上扩展，抽成一处，让 `sessions.rateLimit`（KI-84 自动继续在用）和 `readQuota` 读的是同一份。`sessions.rateLimit` 的行为不变，它的测试必须照样通过 | coordinator：主计划写在 KI-84 落地之前，两边各写一份就会读出不同的结果 |
| 下载接口 `GET /dispatcher/download/darwin-arm64` 和 `VIBENCH_DISPATCHER_BINARY` | 归 C，不归 G | coordinator：C 的 `access.authorize` 在 dev（Dispatcher 从源码运行）里要从 Server 下载二进制，它是第一个用到下载接口的 |
| 设备移除时撤销授权 | A 实现移除，不处理授权（那时还没有授权）；C 把撤销接进移除流程 | coordinator |
| `device.check` 的主设备检查项 | B 定好整个命令的结构，Server 先发 `masters: []`，Dispatcher 只实现工具类检查项；C 实现 `master:<id>:ssh`、`master:<id>:repo:<path>`，并让 Server 填上 masters | coordinator：主设备检查测的是闸门，和闸门放在一起 |
| `kb/docs/multi-device.md`（给用户看的接入说明） | G 写接入、网络前提、闸门能做什么、出问题看哪里；D 补「在子设备上执行」一节 | coordinator |
| 真实 ssh 测试 | 允许改本机真实的 `~/.ssh/authorized_keys`：先备份，只加带 `vibench:test-` 标记的行，测完删除，再和备份比对 | 用户（2026-10-21） |
| rsync 3.x | R 用 `brew install rsync` 永久安装，openrsync（`/usr/bin/rsync`）和 rsync 3.x 两种客户端都抓样本 | 用户（2026-10-21） |
| Codex 追加系统说明 | R 实测字段和恢复时是否生效。不生效时，D 停下来告诉 coordinator，由用户决定 | 主计划「风险与待定」 |
| Codex 的子设备说明（R 实测） | `developerInstructions` 只在 `thread/start` 时生效：恢复时再传不生效，但原 thread 的说明一直保留。<br>• Server 照常在启动和恢复时都带上 `systemAppend`。<br>• Codex 驱动只在 `thread/start` 时传，恢复时不传，代码注释里写明 R 的结论。<br>• Claude 每次都传，包括恢复。<br>A11 不受影响，不需要用户决定。上下文压缩后说明是否还在，没有验证，留给 V 观察 | coordinator |
| rsync 闸门的解析（R 实测） | • **分词**：认普通词、单引号和反斜杠转义，解析后按 argv 执行，不经过 shell。<br>• **短选项**：openrsync 是分开写的（还带 `--dirs`），rsync 3.x 是合成一串、带 `e.` 后缀，两种都要认。<br>• **拒绝的选项**：`L`、`k`、`s` 出现在 `e.` 之前就拒绝，`--protect-args` 和 `--secluded-args` 也拒绝。`s` 会把路径放进传输协议里，闸门在命令行上看不到它。`e.` 之后的字母是能力标记，不检查。<br>• **路径**：`.` 之后的每个路径都检查。`~/` 开头的和相对路径按主设备的 HOME 解析，再做 realpath。<br>• **服务端**：固定用 `/usr/bin/rsync`，R 测过它和两种客户端都能互通 | coordinator |
| 闸门用的可执行文件和主机公钥 | • `access.authorize` 时解析 git 的绝对路径，写进 `allow.json`，不依赖强制命令的 PATH。sshd 的 PATH 里没有 Homebrew。<br>• `hostKeys` 只收 `ssh-keygen -lf` 能解析的公钥，排除遗留的 DSA。<br>• C 的真实测试核对 sshd 实际提供的主机公钥与 known_hosts 一致 | coordinator |
| D 的子设备说明里的 rsync 示例 | 用 A 上的绝对路径，路径里没有空格时不加引号；有空格时说明两种客户端的写法不同 | coordinator |
| Claude utilization 的单位 | 按 0–1 的比例处理，显示时乘 100。和同一时刻 `/usage` 的对照还没做，留到 V | coordinator |
| 双机验收 V 中 B 上的操作方式 | • agent 在这台 Mac 上用 `ssh orbit.ts` 操作 B。<br>• B 用自己的别名 `atlas.ts` 连回这台 Mac。<br>• 在 dev 上验收，B 验收后留在 dev 里当子设备。<br>• 同意用 `tailscale serve` 暴露 dev 的 Server。<br>• B 上的 Claude 登录的是另一个账号，代理已经设好 | 用户（2026-10-21） |
| V 里不好在真机上直接做的三项 | • **A16**：在 B 上换成一个把协议版本改成 6 的二进制，看它自己升级回来。不改 Server。<br>• **A17**：用这台 Mac 上的一台临时设备测移除，不移除 B。<br>• **A4**：不卸载 B 上的工具，改用受限的 PATH 重装服务，让 Homebrew 里的工具显示缺失，再用完整 PATH 装回 | coordinator 提出，用户没有反对（A4 的受限 PATH 是写 brief 时补的） |
| `tailscale serve` 和公开地址验收后是否保留 | 保留，B 留在 dev 里；关闭的命令写进 V 的总结，coordinator 收尾时问用户。B 对这台 Mac 的访问授权在结束时撤销 | coordinator：用户同意了暴露但没说保不保留。撤销授权沿用「真实 ssh 测试」那条测完删除的决定 |
| B 上的 Claude 不走代理 | 不允许：不在 B 上不带代理跑 Claude，也不把 B 配成 `none`。A15 的 `none` 和非法值只在临时设备上看配置和显示，不跑 Claude | coordinator：代理是 Claude 账号的保护措施（`kb/docs/claude-safety.md`） |
| V 第一轮在 B 上 `launchctl bootstrap` 失败 | 不交给用户，V 接着做：<br>• 先在 B 的登录 shell 里通过 ssh 重跑 `service install`，把服务装回来。<br>• 第一次安装就是通过 ssh bootstrap 成功的，所以不是 ssh 的问题。<br>• 疑似原因是 `service.ts` 在 `bootout` 之后立刻 `bootstrap`，旧进程还没退出时会得到 `5: Input/output error`。V 先确认原因，是产品缺陷就先写复现测试再修。<br>• 同时诊断 B 上两种 Agent 的探测为什么超时 | coordinator（2026-10-21）：V 一节原来写「bootstrap 失败就交给用户」，那是担心 ssh 进不了 gui 域。证据说明 ssh 能进 |
| B 的 Claude 代理 | 保持默认的 `http://127.0.0.1:7897`，不改成 `none`。B 的 Clash 开着 TUN，7897 是它的 mixed-port；第一轮经 7897 请求超时，用户重启了 B 的 Clash，之后 V 复测可用 | 用户（2026-10-22） |
| V 交接给 V2 | V 修好了重装服务的竞态（`5459749`），A4 已通过，context 到 62%，剩下的项交给新开的 V2。V2 照 V 一节做，从 V 总结的「第二轮当前状态」接着做，不重做已通过的项 | coordinator |
| V2 之后的接手类型 | Codex 周额度只剩 10%（10 月 27 日 16:25 重置）。V3，以及 Q 用完 context 后的接手，都换成 Claude Code，用默认模型。Q 正在跑的这一轮不打断 | 用户（2026-10-22） |
| Q 交出的两个失败 | 交给新任务 QF（Claude Code）：<br>• Q1：e2e 的 Codex 原生记录核对器不认数组形式的工具输出，要修。<br>• Q2：真实联调 C1 里，执行 Plan 的 Claude 照 Plan 里「等明确要求再写」的话没有写文件，要让场景不再依赖模型怎么理解这句话。<br>• 两个都是 `apps/e2e` 的测试设施，不是产品缺陷，所以不记进 known-issues。<br>• QF 先做不用编译的部分，和 V3 并行。真实联调要编译 `dist/`，而 dev 用这个文件给 B 下载和自动升级，所以等 V3 做完 A16，coordinator 再让 QF 跑 | coordinator：Q 的证据显示两处失败都出在测试的核对和场景上；Codex 额度不够，接手按用户的决定用 Claude Code |
| 收尾时 V3 交给用户的几件事 | • 撤销授权后，检查清单的说明会误导人：**要修**，交给任务 K。<br>• 闸门管不到用户自己的 SSH：**不写进主计划**，`multi-device.md` 里已经有。<br>• tailscale 的 4620 转发和公开地址：**保留，作为 dev 的标准配置**，写进根 AGENTS.md「本地开发环境」。说明清楚：dev 里可能有一台子设备在线，但它不是一直在线，多设备功能只在它在线时做实机测试。<br>• 共享的 Storybook（4610）：**重启**，由 K 来做 | 用户（2026-10-22） |
| K 的执行者类型 | Claude Code，默认模型 | coordinator：按默认分工应该给 Astra，但 Codex 周额度只剩不到 10%，沿用用户在 V3 时因为额度做的决定 |
| 合并前的真实走查 | 单独成任务 Q，和 V 并行。Q 只用这台 Mac 上的 `pnpm stack`，不改代码，发现缺陷回报 | coordinator：走查和 B 无关，放进 V 会让 V 的上下文不够；Q 不写代码，所以并行不会和 V 撞车 |
| D 和 E 的本机模拟验收 | 从 D、E 中拿出来，等 E 签收后交给单独的验收任务 S，一次走完两者的场景 | coordinator：D 写完代码时 context 已经 65%，按约定不能接着做实机；模拟要配对、授权、起第二个 Dispatcher，搭一次就够了 |
| 强杀后残留的 clone 临时目录 | 交回 D 补上：临时目录名带上 Dispatcher 的 pid；`project.prepare` 开始时，清掉同一父目录下 pid 已经不在的 `.vibench-clone-*`，pid 还活着的不动 | coordinator：PRD 说「获取中断不会留下不完整的目录」。目标目录已经保证不会半成品，但隐藏的临时目录也不该一直留着。同一台机器上 dev 和 live 两个 Dispatcher 可能同时在准备，所以只清 pid 已经不在的 |
| 总的 session 总结 | coordinator 收尾时写；每个任务另写自己的总结 | coordinator |

## 所有执行者先读

根 `AGENTS.md`、本记录、主计划全文。

- R 再读 `apps/dispatcher/AGENTS.md`「Codex」、`apps/dispatcher/src/agents/codex/{handshake,contracts}.ts`、`apps/dispatcher/scripts/codex-real.ts`，以及主计划「风险与待定」。
- Server 方面的任务（A、B、C、F、G、D、E）读 `apps/server/AGENTS.md`（改表之前读「迁移」）、`kb/docs/server-api.md`、`kb/docs/dispatcher-protocol.md`。
- Dispatcher 方面的任务（A、B、C、G、D）读 `apps/dispatcher/AGENTS.md`、`apps/dispatcher/RELIABILITY.md`。改 Claude 代理的（A）再读 `kb/docs/claude-safety.md`。
- W1、W2 读 `apps/web/AGENTS.md`、`apps/web/DESIGN.md`、`kb/docs/storybook.md`。
- 每个任务读它依赖的任务的总结（`私有归档·2026-10-21-multi-device-<任务>.md`），尤其是其中「交给后面任务的实际接口」。

## 共同约束

- **只做分派给你的任务**：不开始下一项，不改本记录。
  - 原因：后一项要照前一项审过的实际结果来写。
- **不开辅助 tab，不派子 agent**：需要新的上下文就回报 coordinator，由 coordinator 派。
  - 原因：你自己开的 tab，coordinator 跟踪不到。
- **只提交自己改的文件**：先 `git add <自己的文件>`，再用 `git commit -m ... -- <自己的文件>` 提交，提交前看 `git diff --cached --stat`。不用 `git add .`、`git add -A`、不带路径的 `git commit`。
  - 原因：有两段时间是两个 agent 同时在这个 checkout 里工作，不带路径提交会把对方暂存的文件一起提交。也不要还原别人的内容。
- **不改写已有的提交**：不用 `git commit --amend`、`git rebase`、`git reset`，也不用 `git update-ref` 改 master。提交错了就再加一个提交来修正，或者告诉 coordinator。
  - 原因：coordinator 和别的 agent 随时可能在你之后提交。A 收尾时 amend 到了 coordinator 刚提交的记录上，又用 update-ref 退回去，差一点吞掉别人的提交。
- **并行期间不修别人的文件**：全仓 `pnpm typecheck` 或测试因为对方没做完的文件失败时，不要去改它。先跑自己包里的 typecheck 和测试，过一会儿再跑全仓的；还是失败就写进总结，交给 coordinator。
- **共享文件归 coordinator**：根 `AGENTS.md`、主计划的勾选、`kb/known-issues.md`、`kb/next-up.md`、`kb/todo.md`。要改的内容写进总结的「交给 coordinator」。
  - 模块文档（`apps/*/AGENTS.md`、`kb/docs/*.md`、`dispatcher.example.toml`）和代码放在同一个提交里，不单独提交文档。
- **`packages/protocol`、`packages/http` 和根目录配置文件**（包括 `process-compose.yaml`）的改动各自单独提交，提交说明写明原因（根 AGENTS.md 规定）。改协议的顺序：示例消息和测试 → zod → `pnpm gen:schema`。
- **数据和逻辑先写行为测试，再写实现**，保留"先红后绿"的证据：命令、退出码、失败和通过的数量。界面用故事加断言验收。不主动跑 formatter 或 lint。
- **Dispatcher 的改动要编译后再跑一次**（`apps/dispatcher/AGENTS.md`「测试通过不等于二进制可用」）：涉及路径、子进程、环境变量、子命令的，`pnpm build` 后用 `dist/vibench-dispatcher` 实际运行一次。
- **测试不碰真实的用户目录**：凡是会写 `~/.config/vibench/`、`~/.vibench/`、`~/.ssh/`、`~/Library/LaunchAgents/` 的代码，测试里一律用临时 HOME 和临时 `state_dir`。
  - 原因：本机的 dev 和 live 两个 Dispatcher 都在用这些位置。比如 `~/.config/vibench/dispatcher.toml` 现在不存在，一旦写进去，dev 的 Dispatcher 重启时会读到它。
  - 唯一的例外是 C 的真实 ssh 测试（见「决定」）、S 在本机模拟子设备时的真实授权，以及 V 在 dev 上对 B 的真实授权。这几种情况都要先备份 `~/.ssh/authorized_keys`，结束时撤销，再和备份比对。V 在 B 上的真实安装见 V 一节。
  - 不要真的 `launchctl bootstrap` 一个 LaunchAgent。
- **dev 组**：
  - 不停 `server`、`web`、`storybook`，不 `down`，不碰 live（`pnpm live` 一律不用）。
  - dev 的 Server 一改代码就自动重启，执行新迁移，所以 Server 代码不要长时间停在跑不起来的状态。迁移严格按 `apps/server/AGENTS.md`「迁移」：先对拷贝生成，再对 `data/dev.sqlite` 的拷贝演练。
  - 提交了 Dispatcher 或协议的改动之后，可以 `process-compose process restart dispatcher`，这是根 AGENTS.md 的常规做法；Dispatcher 回来后，Server 会自动恢复会话。重启前看一眼 dev 有没有运行中的会话，写进总结。
  - 改协议版本号会让 dev 的 Dispatcher 掉线，直到你重启它为止。
- **Server 运行在 Node 的类型剥离上**：不支持需要编译转换的 TypeScript 语法，例如构造器参数属性、`enum`、`namespace`。写了就会让 dev 的 Server 停掉。
  - 发现 dev 的 `server` 已经停止（`process list` 里是 Completed，4620 拒绝连接）时，修好代码后用 `process-compose process start server` 恢复，并写进总结。B 遇到过一次。
- **Claude 的进程一律走代理**（`kb/docs/claude-safety.md`）：要跑真实的 claude，就经过 Dispatcher（dev 组、`pnpm stack`、`pnpm e2e`），不要在命令行里直接起一个不带代理的 claude。
- **账号信息打码**：总结和提交的文件里，邮箱写成 `r***@…` 这种形式。完整的值只留在 `tmp/` 的证据里。
- **复杂操作先写成脚本再执行**：脚本放在 `tmp/2026-10-21-multi-device/<任务>/`，不在命令行里塞大段内联代码。
- **截图验收和真实走查之前，先跑 `agent-inspect-session.sh` 看 context 占用**：
  - 做了开发的执行者（A–H、W1、W2）在自己的开发之后准备做实机验收时，如果超过 40%，就回报 coordinator，由 coordinator 换新 tab。不要自己开。
  - 专门做验收的任务（C2、S、V）本来就是新开的上下文，读的是验收要用的材料，不受 40% 的限制。记下占用照常做；快用完时先把进度写进总结，再告诉 coordinator。
  - 原因：用户的规则是「完成开发后准备实机验收时」，目的是不让开发留下的上下文混进验收。S 刚读完材料就到了 48%，换新 tab 也会读出同样的占用。
- **释放自己启动的资源**：`pnpm stack`、额外的 Dispatcher、Storybook、浏览器会话、测试用的 ssh 授权。浏览器用 `mac-dev-cleanup --only browser --min-age 2`，不要清别人的。
- **不读 `.live/` 里的敏感文件，不读 `.env`**（env 文件一律用 envops），不用 `git clean -x/-X`、`git stash --all`，不跑 docker，不 push，不 merge。

## 任务

| 任务 | Agent 名 | 类型 | 依赖 | 范围 | 验证方式 |
|---|---|---|---|---|---|
| R | mdev-r-spike | Astra | 无 | 主计划「风险与待定」里要实测的几项 | 实验脚本和原始输出，结论写成笔记 |
| A | mdev-a-identity | Astra | 无（和 R 并行） | 步骤 1、2、5 中属于设备身份的部分，步骤 3、4 | 行为测试先红后绿，三个包全量测试，全仓 typecheck，二进制实际运行，dev 的 Dispatcher 重启后照常在线 |
| B | mdev-b-checks | Astra | A、R 签收 | 步骤 5 的其余部分，步骤 6 中工具类的检查 | 同上，加上二进制在临时 HOME 和假 PATH 下逐项检查 |
| C | mdev-c-access | Astra | B 签收 | 步骤 7、主设备检查项、下载接口 | 同上，加上本机真实 ssh 的闸门测试 |
| C2 | mdev-c2-realssh | Astra | C 的实现 | C 的完成标准里真实 ssh 的那一项（C 因为 context 超限没有执行） | 本机真实 sshd 下逐项验证，`authorized_keys` 最后与备份一致 |
| F | mdev-f-quota | Astra | C 签收 | 步骤 11 | 两个真实样本的测试，`sessions.rateLimit` 的原有测试照样通过 |
| G | mdev-g-install | Astra | F 签收 | 步骤 12、`multi-device.md` | 同上，加上临时 HOME 里跑 install.sh 和自升级 |
| D | mdev-d-subdevice | Astra | G 签收 | 步骤 8 | 同上，加上在本机模拟一台子设备 |
| E | mdev-e-plan | Astra | D 签收 | 步骤 9、10 | 同上 |
| W1 | mdev-w1-devices | Claude Code | G 签收（和 D、E 并行） | 步骤 13 中的设备页 | 故事断言、Web 全量测试、typecheck、截图 |
| H | mdev-h-gaps | Astra | W1 签收（和 W2 并行） | W1 交出的接口缺口 | 行为测试先红后绿，相关包全量，全仓 typecheck，dev 上只读核对 |
| W2 | mdev-w2-select | Claude Code | E、W1 签收（和 H 并行，H 签收后接上 H 的字段） | 步骤 13 的其余部分 | 同上 |
| S | mdev-s-simulate | Astra | E、H 签收 | D、E 完成标准里「在本机模拟一台子设备」的部分 | 本机两个 Dispatcher 串起来的真实运行记录 |
| V | mdev-v-accept | Astra | 全部签收 | 步骤 15：两台物理 Mac，A1–A18 的实机部分 | 每项的实机证据和截图；B 上真实安装、授权、执行和自动升级 |
| V2 | mdev-v2-accept | Astra | V 交接 | V 剩下的项 | 同 V |
| V3 | mdev-v3-accept | Claude Code | V2 交接 | V 剩下的项：双机真实链路 | 同 V |
| K | mdev-k-unauth-check | Claude Code | 全部签收 | 撤销授权后的主设备检查；重启共享的 Storybook | 行为测试先红后绿、Server 全量、全仓 typecheck；B 在线时实机看一次 |
| QF | mdev-qf-e2efix | Claude Code | Q 交出（和 V3 并行，只改 `apps/e2e`） | Q 的两个失败和没跑的 11 项 | 先红后绿、离线重新核对 Q 的归档、真实联调重跑 |
| Q | mdev-q-walkthrough | Astra | 全部签收（和 V 并行，不改代码） | 合并前按 `kb/docs/acceptance.md` 的真实走查 | 走查报告、截图、原生记录核对 |

### R：风险实测

**目标**：在别的任务依赖之前，把主计划里靠推测的几件事实测清楚。不改仓库里的代码。

**范围**：

1. **Codex 追加系统说明**：
   - 从本机 `codex app-server` 的协议结构（它能导出 JSON Schema 或 TS 类型）找出 `thread/start`、`thread/resume` 上追加 developer instructions 的字段。
   - 用临时 `CODEX_HOME`（照 `codex-real.ts` 的做法，符号链接复用登录）做真实实验：
     1. 开 thread 时带一句含暗号的说明，让模型复述暗号；
     2. 换一个新的 app-server 进程恢复这个 thread，分别试「再传一次」和「不传」，看模型还能不能复述。
   - 记下 CLI 版本、字段名、两种恢复方式的结果。
2. **Codex `account/read`**：响应的结构，邮箱、套餐类型的字段名。
3. **Claude 账号**：Agent SDK `accountInfo()` 返回的字段（邮箱、组织、订阅类型），以及未登录时的样子。用 Dispatcher 现有的 inspect 路径拿（它带代理），不要直接起 claude。
4. **Claude 的 utilization 单位**：从 dev 库的 `session_events` 只读取最近的几条 `rate_limit_event`，确认它是 0–1 的比例。和 `/usage` 对照需要交互界面，做不到就写成未验证，交给 coordinator。
5. **rsync 参数样本**：
   - 先 `brew install rsync`（用户同意永久安装）。装好后 PATH 里的 `rsync` 会变成 3.x，在笔记里写清楚。
   - 用一个只记录参数、不真正连接的假 `-e` 远程 shell，分别抓 `/usr/bin/rsync`（openrsync）和 Homebrew rsync 3.x 作为客户端时，发给远端的完整命令。
   - 覆盖 Agent 可能用到的写法：
     - 单个文件、目录、多个源；
     - `-a`、`-av`、`-avz`、`-r`、`--exclude`；
     - 带空格的路径、`~` 开头和相对路径；
     - `-L` / `--copy-links`、`-k`；
     - 反方向（推到远端）。
   - 再用一个在本机直接执行远端命令的 `-e`，试四种组合能不能真的传输：两种客户端各配两种服务端（openrsync、rsync 3.x）。
6. **sshd 的情况**：
   - 只读，不改任何配置，真实登录留给 C。
   - 看 `ssh -V`，以及 `/etc/ssh/sshd_config` 和 `sshd_config.d/` 里与本计划有关的设置：`AuthorizedKeysFile`、`PermitUserEnvironment`、`AllowUsers`、`ForceCommand`、`Match`。
   - 看 `/etc/ssh/ssh_host_*_key.pub` 普通用户能不能读。

**不做**：改仓库里的代码和文档（笔记除外）；改 sshd 或 `authorized_keys`；起不带代理的 claude。

**完成标准**：

- `kb/notes/2026-10-21-multi-device-spike.md`：按上面六项逐项写结论和证据路径。最后一节「对主计划的影响」逐条写：
  - 哪个风险已经排除；
  - 哪一条需要改主计划，以及怎么改；
  - 哪一条仍然没有验证。
- 原始输出和脚本在 `tmp/2026-10-21-multi-device/r/`。
- 只提交这篇笔记。R 不写 私有会话归档 的总结，笔记就是总结。

### A：设备身份与连接

**范围**：

- **协议**（单独提交）：`PROTOCOL_VERSION = 7`；`hello.dispatcher` 加 `home?`、`sshPublicKey?`、`claudeProxy?`、`autoUpdate?`。
- **迁移**：主计划「数据变动」里的全部列和表，一个迁移。
- **Server**：
  - `gateway.ts` 的鉴权分共享密钥和设备凭据两种。凭据属于设备时，hello 里的 id 必须相同；id 属于已移除的设备时以 4401 关闭。另外加 `disconnect(deviceId, code)`。
  - `devices.ts`：
    - `recordHello` 写入新字段；
    - `list`、`pick` 排除已移除的设备；
    - 新增 `setSshTarget`、`remove`。`remove` 遇到主设备时返回 409 `device_is_master`；撤销授权由 C 接进来。
  - 新增 `domain/pairing.ts`：生成码、兑换、按来源 IP 计失败次数，参数沿用登录锁定。
  - 接口：
    - `POST /api/devices/pairings`：返回码、过期时间和安装命令，命令用 `VIBENCH_PUBLIC_URL` 拼出；没有配置时报错，说明原因。
    - `PATCH /api/devices/:id`（`sshTarget`）。
    - `DELETE /api/devices/:id`。
    - 不经过 `/api` 鉴权的 `POST /dispatcher/pair`。
  - `config.ts`：`VIBENCH_PUBLIC_URL`。
- **HTTP 类型**（单独提交）：`Device` 加 `removed`、`sshTarget`、`claudeProxy`、`masterOf`、`runningSessions`。`readiness` 归 B，`upgrade` 归 G。
- **Dispatcher**：
  - `pair` 子命令：以 600 权限写配置文件。已经有同一个 Server 的凭据时直接成功。
  - 启动时没有 `~/.vibench/ssh/id_ed25519` 就生成。
  - hello 带上新字段。
  - 配置加 `auto_update`；`claude_proxy` 接受 `"none"`，`claudeEnvironment` 在 `none` 时把各个代理变量设为空串。
  - 更新 `dispatcher.example.toml`。
- **文档**：
  - `dispatcher-protocol.md`：v7、设备凭据、配对。
  - `server-api.md`：新的设备接口。
  - `claude-safety.md`：`none`，删掉「不提供关闭代理的开关」。
  - `apps/dispatcher/AGENTS.md`：`pair`、SSH 密钥、`auto_update`。

**不做**：

- hello 版本预检、`recordVersionMismatch`、升级状态，归 G。
- 授权和撤销，归 C。
- `device_agents` 的写入，归 B。
- `install.sh` 和下载接口，归 G 和 C。
- 任何界面。

**完成标准**：

- Server 测试，先红后绿：
  - 两个 FakeDispatcher 同名不同 id 可以并存；
  - 凭据和 id 不一致时以 4401 关闭，移除后再连也是 4401；
  - 共享密钥的现有设备照常连接（A18）；
  - 配对码过期、重复使用、错误计数；
  - 移除主设备得到 409。
- Dispatcher 测试，先红后绿：
  - `pair` 幂等（假 Server、临时 HOME）；
  - 密钥生成；
  - hello 新字段；
  - `none` 时环境里没有代理，空值和非法值报错。
- `packages/protocol`、`apps/server`、`apps/dispatcher` 的 `pnpm test` 全量通过，写明数量；全仓 `pnpm typecheck` 通过。
- 编译后的二进制，在临时 HOME 里对一个本地起的 Server（测试用的或 `pnpm stack` 的）跑一次 `pair`，再启动它。确认它生成了密钥、以新 id 连上。
- 迁移对 `dev.sqlite` 的拷贝演练过；dev 的 Server 执行了迁移，日志里有备份路径。
- 提交后重启 dev 的 Dispatcher，用 dev 的接口只读确认它仍在线（A18）。
- 总结里写明后面任务要用的实际接口：
  - 设备凭据在 gateway 的什么位置；
  - `devices.ts` 新增的函数；
  - `/dispatcher/*` 路由放在哪里，C 和 G 往哪里加；
  - 迁移的名字。

### B：账号与检查清单

**前面的实际产出**：

- **A**：
  - 提交：`d7a4175`（协议 v7）、`3c1a43e`（HTTP `Device` 的新字段）、`9cb9d28`、`c59a291`（实现）、`43bab8e`。
  - 总结 `私有归档·2026-10-21-multi-device-a.md`，先读其中「交给后面任务的实际接口」。
  - 迁移 `20261021100854_aromatic_steve_rogers` 已经在 dev 上执行过，包括 `device_agents`、`device_access`、`devices.checkReport`（`{ checkedAt, items: [{ id, status, detail? }] }`）、`device_agents.account`（`{ label, plan? }`）。不要改这份迁移。
  - Dispatcher 的 `Config` 已经有 `home`、`sshDir`、`autoUpdate`。
  - 测试：协议 111 项、Server 929 项、Dispatcher 282 项（另有 22 项跳过）全部通过，全仓 typecheck 通过。dev 的 Dispatcher 已经以 v7 重新上线。
- **R**：笔记 `kb/notes/2026-10-21-multi-device-spike.md` 第 2、3 节是账号字段的真实样本。
  - **Codex**：读 `account.email` 和 `account.planType`。套餐值有 `prolite`，不要硬编码套餐列表。`account` 可能为 null；API key 登录时没有邮箱。
  - **Claude**：`email`、`organization`、`subscriptionType` 都是可选字段。未登录时只有 `{ tokenSource: 'none', apiProvider }`。三个字段都缺失时，账号写成未知（null），不要把 `apiProvider` 当成已登录的依据。

**范围**：

- **协议**（单独提交）：
  - `agentInspectionSchema` 加 `account?: { label, plan? } | null`；
  - `device.check { masters }` 和它的结果，检查项 id 按主计划。
- **Dispatcher**：
  - Claude 和 Codex 的 inspect 带回账号。Codex 的字段名按 R 的结论。
  - `commands/checks.ts`：`git`、`git_identity`、`rsync`、`mise`、`uv`、`claude_proxy`（3 秒 TCP；配置为 `none` 时为 na）、`remote_login`（本机 22 端口）。`masters` 先不处理，留给 C。
- **Server**：
  - `gateway.ts` 的 `sendCommand` 支持单次 `timeoutMs`，`device.check` 用 60 秒。
  - `device_agents`：inspect 成功后写入；设备离线时返回持久化的那份，标为 stale。
  - `AgentDirectory` 去掉「项目不属于这台设备」，改成 `projects.assertRunnableOn`。
  - 新增 `domain/device-checks.ts`：
    - `run`：hello 之后自动运行，不阻塞 welcome；「重新检查」也调用它。Server 先发 `masters: []`。
    - `present`：带修复命令对照表。
    - `readiness`：按主计划完整实现，授权相关的条件直接读 `device_access` 和检查结果。测试里可以直接插行。
  - 接口：`GET /api/devices/:id`（详情：agents、checks）、`POST /api/devices/:id/check`。检查结果和 Agent 有变化时推送 `device.updated`。
- **HTTP 类型**（单独提交）：`Device.readiness`、`DeviceDetail` 的 `agents`（含账号）和 `checks`。
- **文档**：
  - `server-api.md`；
  - `dispatcher-protocol.md`；
  - `apps/dispatcher/AGENTS.md`：inspect 改为返回账号标签，仍然不返回凭据。

**不做**：主设备的检查项和授权（C）；额度（F）；界面。

**完成标准**：

- Dispatcher：`device.check` 在临时 HOME 和假 PATH 下逐项得到 missing 或 fail（A4 中工具类的部分），并且编译后的二进制也这样跑一次；两个 Agent 的 inspect 带回账号（A5）。
- Server：
  - 清单的呈现；
  - 主设备和子设备两种就绪判断，每一种不满足的条件都有用例；
  - `device_agents` 的持久化和离线视图；
  - `assertRunnableOn`。
- 全部先红后绿；三个包全量通过，写明数量；全仓 typecheck 通过。
- 重启 dev 的 Dispatcher 之后，用 dev 的接口只读拿到本机真实的检查结果和两个 Agent 的账号，存进 `tmp/`。总结里贴打码后的样子。
- 总结里写明 C 要接着改的地方：`device.check` 的 `masters` 结构、`readiness` 读授权的方式、`DeviceDetail` 的形状。

### C：访问授权与闸门

**前面的实际产出**：

- **B**：
  - 提交：`4e9eb8a`（协议）、`cf83ca0`（HTTP）、`7045578`（实现）、`927a853`。
  - 总结 `私有归档·2026-10-21-multi-device-b.md`，先读其中「交给后面任务的实际接口」。和你有关的：
    - `device.check` 的请求是 `{ masters: [{ deviceId, repos: string[] }] }`。Server 现在在 `DeviceChecks.run` 里发 `masters: []`，由你填上，并在 `commands/checks.ts` 里补主设备的检查。检查项 id 是 `master:<id>:ssh`、`master:<id>:repo:<绝对路径>`。
    - `DeviceChecks.readiness(deviceId, projectId?, agent?)` 返回 `{ state, reasons }`。它已经要求 `device_access` 为 authorized（revoking 不算），并要求 ssh 和当前项目的 repo 两项检查都通过。授权或撤销之后调用 `DeviceChecks.run` 刷新。
    - `DeviceService.publish` 已经公开。`sendCommand` 的第四个参数是超时的毫秒数。
    - `ProjectService.assertRunnableOn` 已经按 `device_access` 判断。
  - 测试：协议 117 项、Server 934 项、Dispatcher 287 项（另有 22 项跳过），全仓 typecheck 通过。
- **A**：
  - 在 `DeviceService.remove` 写 `removedAt` 之前接上撤销授权；在 `setSshTarget` 之后接上 `configure`。
  - `/dispatcher/*` 的路由在 `apps/server/src/http/app.ts`，A 留了注释，说明 download 加在哪里。
- **R**：
  - rsync 样本在 `tmp/2026-10-21-multi-device/r/`：`rsync-capture-results.json`、`rsync-<客户端>-<案例>.jsonl`，空格路径的对照在 `rsync-path-results.json`。
  - sshd 的情况见笔记第 6 节。解析规则、服务端用哪个 rsync、可执行文件的绝对路径、主机公钥的筛选，见本记录「决定」。
  - 现在 PATH 里的 `rsync` 是 Homebrew 的 3.5.1，openrsync 在 `/usr/bin/rsync`。

**范围**：

- **协议**（单独提交）：`access.configure`、`access.authorize`、`access.revoke`、`access.sync`；`ERROR_CODES` 加 `access_denied`。
- **Dispatcher**：
  - `ssh-gate.ts`，以及 `main.ts` 里的 `ssh-gate --device <id>` 和 `ssh-gate pre-receive`。
    - 判定按主计划，其余一律拒绝并写日志。
    - rsync 的判定用 R 抓到的两种客户端的样本。样本覆盖不到的组合一律拒绝。
    - 闸门里执行的 git、rsync 都用绝对路径，因为强制命令的 PATH 很短。用哪个 rsync，按 R 的兼容性结论定。
  - `commands/access.ts`：`configure`、`authorize`（含 `~/.vibench/bin/vibench-dispatcher`：编译后的二进制复制自己，否则从 Server 的下载接口取）、`revoke`、`sync`。
  - `checks.ts` 实现 `master:<id>:ssh` 和 `master:<id>:repo:<path>`。
- **Server**：
  - 新增 `domain/device-access.ts`：`authorize`、`revoke`（主设备离线时记为 `revoking`，它下次 hello 时补做）、`syncRoots`、`configure`。
  - 接到这些时机：
    - 主设备 hello 时 `syncRoots`，补做 `revoking`；
    - 子设备 hello 时 `configure`；
    - `projects.add` 之后 `syncRoots`；
    - `sshTarget` 变化时 `configure`；
    - 移除设备时撤销它的全部授权。
  - `device-checks.run` 填上 `masters`。
  - `sendCommand` 的超时：`access.authorize` 60 秒。
  - 接口：`PUT /api/devices/:subId/access/:masterId`、`DELETE /api/devices/:subId/access/:masterId`。
  - 不经过 `/api` 鉴权的 `GET /dispatcher/download/darwin-arm64`：响应头带 `X-Vibench-Version`、`X-Vibench-Protocol`、`X-Vibench-Sha256`；文件不存在时返回 404 和说明。
  - `config.ts`：`VIBENCH_DISPATCHER_BINARY`。
- **HTTP 类型**（单独提交）：`DeviceDetail.access`，包括作为主设备的授权列表，和作为子设备对每台主设备的访问状态。
- **文档**：
  - `dispatcher-protocol.md`：`access.*`；
  - `server-api.md`：授权接口和下载接口；
  - `apps/dispatcher/AGENTS.md`：`ssh-gate`，以及真实 ssh 测试怎么跑；
  - `kb/docs/deployment.md`：`VIBENCH_DISPATCHER_BINARY`。

**不做**：`install.sh`、自升级（G）；子设备启动（D）；界面。

**完成标准**：

- Dispatcher 测试，先红后绿：
  - 闸门的判定表测试，允许和拒绝的样例都有，包括：
    - 目录外的路径、软链跳出、`L`/`k`；
    - 写方向的 rsync；
    - 强推、删除、非 `vibench/` 分支；
    - 任意命令、空命令。
  - `pre-receive` 的测试。
  - `authorized_keys` 的新建、追加、替换、删除（临时 HOME，权限 700 和 600）。
  - `known_hosts` 和 `config` 的生成。
- Server 测试，先红后绿：
  - authorize 的前置条件；
  - 离线撤销后补做；
  - 新增项目后同步；
  - 移除设备时撤销；
  - 就绪判断在授权前后的变化。
- **本机真实 ssh**，用编译后的二进制，测试用的密钥、ssh 配置和 `allow.json` 都放在临时目录：
  1. 备份 `authorized_keys`，加一行 `vibench:test-` 标记的强制命令。
  2. 逐项验证：
     - ping 通；
     - `ssh … ls` 被拒；
     - 临时仓库可以 clone 和 fetch；
     - push `vibench/x` 成功，push main、`push -f`、删除分支被拒；
     - 两种 rsync 客户端都能读允许目录里的文件；
     - 读 `~/.ssh` 被拒，软链跳出被拒，写方向被拒；
     - 删掉这一行之后 clone 失败。
  3. 删掉这一行，和备份比对一致。

  脚本和输出在 `tmp/2026-10-21-multi-device/c/`。
- 全量测试和全仓 typecheck 通过，写明数量。
- 总结里写明：
  - 强制命令下实际拿到的 PATH 和环境；
  - 遇到的 macOS 特有问题；
  - D 要用的东西：`vibench-<id>` 别名、`core.sshCommand` 的写法、`~/.vibench/ssh/config` 的路径。

### C2：真实 ssh 验收（C 的补充）

**前面的实际产出**：

- C 的提交：`63b7e2f`（协议）、`676f678`（HTTP）、`5500c4c`（实现）、`5fc4f7d`。总结在 `私有归档·2026-10-21-multi-device-c.md`，先读「实现决定与理由」「macOS 特有观察」「交给 coordinator／未完成」。
- 自动测试已经全部通过：协议 125 项、Server 942 项、Dispatcher 317 项（另有 22 项跳过）。编译后的二进制用本地管道代替 ssh，验证过 git 和两种 rsync 的放行与拒绝。
- C 写好了真实 ssh 的脚本 `tmp/2026-10-21-multi-device/c/real-ssh.ts`，但**没有运行过**，可能要修。

**范围**：

1. 先跑 `agent-inspect-session.sh`，记下 context 占用。
2. 读 `apps/dispatcher/src/ssh-gate.ts`、`commands/access.ts` 和这个脚本。确认脚本对真实 `authorized_keys` 的改动符合「决定」：先备份，只追加带 `vibench:test-` 标记的行，结束时精确删掉，再和备份逐字比对。有问题就先改脚本。
3. `pnpm --dir apps/dispatcher build`，然后运行脚本，逐项验证 C 完成标准里真实 ssh 的那一串：
   - ping 通，`ssh … ls` 被拒；
   - clone 和 fetch 成功；
   - push `vibench/x` 成功，push main、非快进推送、删除分支被拒；
   - 两种 rsync 客户端都能读允许目录里的文件；
   - 读 `~/.ssh` 被拒，软链跳出被拒，写方向被拒；
   - 删掉授权之后 clone 失败。
4. 记下强制命令下 sshd 实际给的 PATH、HOME、SHELL，以及严格 known_hosts 下握手用的是哪把主机公钥，是否与授权时收集的一致。
5. 可选：在 `~/Documents` 下放一个临时仓库试一次 clone，看 macOS 的 TCC 是否拦截远程登录。只观察和记录，不打开「完全磁盘访问」。试完删掉这个仓库。
6. 闸门在真实 sshd 下出问题时，先在 `apps/dispatcher/test/access.test.ts` 写复现的测试，再改 `ssh-gate.ts` 或 `access.ts`。跑 Dispatcher 全量测试和全仓 typecheck，然后提交。

**不做**：改 sshd 配置、打开完全磁盘访问、F 及以后的任务。

**完成标准**：

- 上面每一项都有实际输出：期望放行的放行，期望拒绝的拒绝。输出存进 `tmp/2026-10-21-multi-device/c2/`。
- 结束时 `authorized_keys` 与备份逐字一致，测试用的密钥、配置和临时仓库都清理掉。
- 修了代码的话，修复有先红后绿的证据，Dispatcher 全量测试和全仓 typecheck 通过。
- 总结 `私有归档·2026-10-21-multi-device-c2.md`。其中写明 sshd 下的实际环境和 TCC 的观察；G 要把这些写进 `multi-device.md`。

### F：额度

**前面的实际产出**：

- 账号：`device_agents.account` 是 `{ label, plan? } | null`，每次 inspect 成功（包括已安装但未登录）都会覆盖。观测额度时的账号从这里读（B 的总结）。
- 设备详情：`GET /api/devices/:id` 返回 `{ device: DeviceDetail }`。其中 `agents` 是 `{ agent, installed, version, authenticated, account, checkedAt, stale }[]`，额度加在这里。`access` 已由 C 加入。结构见 `packages/http/src/common.ts`。
- `DeviceService.publish` 用来推送 `device.updated`。
- 单位：R 看到的 utilization 都在 0–1 之间，按比例处理（见「决定」）。
- 现有的解析：`apps/server/src/agents/claude/view.ts` 的 `rate_limit_event` 分支。它先读顶层的 `utilization`，没有时读 `unifiedWindows[rateLimitType]`，结果写进 `sessions.rateLimit`，KI-84 在用。测试在 `apps/server/test/agent-adapter.test.ts`。
- 目前的测试数：协议 125 项、Server 942 项、Dispatcher 317 项（另有 22 项跳过），全仓 typecheck 通过。

**范围**：

- **Server**：
  - `AgentAdapter.readQuota`，实现放在 `agents/claude/quota.ts` 和 `agents/codex/quota.ts`。
    - Claude 读 `unifiedWindows` 的全部窗口，单位按 R 的结论。和 `view.ts` 的解析合成一份，见「决定」。
    - Codex 读 `account/rateLimits/updated` 的 primary 和 secondary。
  - `ingestEvent` 在同一个事务里写入 `agent_quota`：按 `observedAt` 和 seq 只保留较新的一条。账号取自 `device_agents` 当时的账号。有变化时推送 `device.updated`。
  - 设备详情的 agents 带上额度。视图层判断这几种情况：已过重置时间、设备离线、账号不一致（不一致时不显示）、已达上限。
- **HTTP 类型**（单独提交）：额度的结构。
- **文档**：`server-api.md`。

**不做**：Dispatcher（不需要改）；回填历史数据；界面。

**完成标准**：

- 用主计划「现状」里的两个真实样本做测试。覆盖：较新覆盖较旧、较旧不覆盖较新、换账号、过了重置时间、离线、没有数据。
- `sessions.rateLimit` 和 KI-84 自动继续的原有测试全部照样通过。
- 先红后绿；Server 全量测试通过，全仓 typecheck 通过。
- 用 dev 库的拷贝只读重放一遍最近的事件，确认解析出的额度合理，结果存进 `tmp/`。

### G：安装与自动升级

**前面的实际产出**：

- **A**：
  - `PairingService.createCode` 已经生成安装命令：``curl -fsSL '<VIBENCH_PUBLIC_URL>/dispatcher/install.sh' | sh -s -- <码>``。`install.sh` 要接受这个参数形式。
  - `/dispatcher/pair` 在 `apps/server/src/http/app.ts` 的 `/api/*` 鉴权之外，`install.sh` 也加在那里。
  - Dispatcher 的 `pair` 子命令在 `src/pair.ts`。`Config.autoUpdate` 已经能读写。
  - 已移除的设备要先删掉本机的旧配置，才能重新配对，这一点写进 `multi-device.md`。
- **C**：
  - 下载接口 `GET /dispatcher/download/darwin-arm64` 已经可用（`apps/server/src/http/dispatcher-download.ts`），带 `X-Vibench-Version`、`X-Vibench-Protocol`、`X-Vibench-Sha256` 三个头。
  - `Config.dispatcherBinary`（`VIBENCH_DISPATCHER_BINARY`）不配置时，默认是 `apps/dispatcher/dist/vibench-dispatcher`；文件不存在时返回 404 `dispatcher_binary_missing`。所以 dev 多半不用改 `process-compose.yaml`，你核实后决定。
  - C 的 `access.authorize` 在源码模式下已经有一段「下载、校验协议和 sha256、安装」的代码（`commands/access.ts`）。`self-update` 能复用就复用，不要再写一份。
- **C2**：要写进 `multi-device.md` 的实测，见 `私有归档·2026-10-21-multi-device-c2.md`「sshd 实际环境和主机身份」「macOS / TCC 观察」。
  - 强制命令经过用户的登录 shell，本机的 PATH 里有 Homebrew，其他机器不一定。
  - 本机 `~/Documents` 下的仓库可以远程读，其他机器不一定。
  - 主机身份固定在授权那一刻；主设备换了主机密钥，要撤销后重新授权。
- **现状**：`gateway.ts` 现在先用 zod 整体校验 hello，再在 `handleHello` 里比较 `protocolVersion`（约第 238 行）。
- **测试数**：协议 125 项、Server 950 项、Dispatcher 317 项（另有 22 项跳过），全仓 typecheck 通过。

**范围**：

- **Server**：
  - `gateway.ts`：在结构校验之前先看原始帧，`kind === 'hello'` 且 `protocolVersion` 不对时，`onVersionMismatch` 再以 4426 关闭。4426 的原因里带上 Server 期望的版本。
  - `devices.recordVersionMismatch`；`Device.upgrade` 的视图：升级中，或者超过 10 分钟仍没有正常 hello 时为「升级未完成」。
  - `GET /dispatcher/install.sh`：下载二进制、校验 sha256、装到 `~/.vibench/bin/`，然后 `pair` 和 `service install`。服务地址用 `VIBENCH_PUBLIC_URL`。
  - dev 里两个新配置怎么给：`VIBENCH_DISPATCHER_BINARY` 指向 `apps/dispatcher/dist/vibench-dispatcher`。改 `process-compose.yaml` 的话单独提交，写明原因。
- **HTTP 类型**（单独提交）：`Device.upgrade`。
- **Dispatcher**：
  - `service install` 子命令：写 plist，`launchctl bootstrap`，已加载时改用 `kickstart -k`。launchctl 从 PATH 找，这样测试可以换成假的。
  - `self-update.ts`：在 `autoUpdate` 时处理 4426。
    1. 核对响应头里的协议版本；
    2. 下载到 `execPath` 同一目录的临时文件，校验 sha256，`chmod`，`rename`；
    3. 以非 0 退出。

    校验失败时写退避文件，10 分钟内不再尝试。
- **文档**：
  - `dispatcher-protocol.md`：自动升级、4426 的原因格式；
  - `deployment.md`：`VIBENCH_PUBLIC_URL`、`/dispatcher/*`、live 的入口不在本期；
  - 新写 `kb/docs/multi-device.md`：接入步骤、网络前提、远程登录和完全磁盘访问、闸门能做什么和不能做什么、`core.hooksPath` 会跳过 A 的钩子、launchd 的 PATH 是安装时的快照、出问题看哪里。

    D 之后会补「在子设备上执行」一节，先留个标题。AGENTS.md 里的索引由 coordinator 加。

**不做**：真的在本机装一个 LaunchAgent；live 的 Caddy 入口；界面。

**完成标准**：

- Server：旧结构的 hello 得到 4426 并记下版本不一致，正常 hello 清掉记录，升级视图的两种状态。
- Dispatcher：
  - self-update 的校验、退避、替换（假 Server 提供一个二进制）；
  - `service install` 在临时 HOME 里写出正确的 plist，并调用假的 launchctl。
- 编译后的二进制在临时目录里实际完成一次自升级：连上一个版本不同的本地 Server，下载、替换、退出。
- 在临时 HOME 里，用假的 launchctl，对一个本地 Server（`pnpm stack` 或测试 Server）跑通一次 `install.sh`。
- 全部先红后绿；全量测试和全仓 typecheck 通过，写明数量。
- `multi-device.md` 能让一个只读这篇文档的人完成接入，并知道失败时看哪里。

### D：子设备启动

**前面的实际产出**：A、B、C、C2、F、G 都已签收，总结在 `私有归档·2026-10-21-multi-device-<a|b|c|c2|f|g>.md`。和你有关的：

- **A 的迁移已经建好**：`issues.deviceId`、`sessions.systemAppend`、`sessions.delivery*`、`project_workspaces`，不用再加迁移。
- **B**：
  - 项目级的就绪判断是 `DeviceChecks.readiness(deviceId, projectId, agent?)`，返回 `{ state, reasons }`。`Device.readiness` 只是列表用的摘要，preflight 不要用它。
  - `ProjectService.assertRunnableOn` 已经按授权判断。
  - `sendCommand` 的第四个参数是超时的毫秒数。
- **C、C2（真实 ssh 验证过）**：
  - 别名是 `vibench-<masterDeviceId>`，配置在 `~/.vibench/ssh/config`。
  - clone 时传 `-c core.sshCommand=/usr/bin/ssh -F '<config 的绝对路径>'`，作为一个 argv；之后 fetch 和 push 读仓库自己的配置。
  - 路径的引用用 `commands/access.ts` 的 `shellQuote`。
  - 闸门只接受 `-a`、`-av`、`-avz`、`-r` 四种 rsync 写法。子设备说明里的示例用 `rsync -avz -e "/usr/bin/ssh -F <config>" vibench-<id>:<A 上的绝对路径> <本地路径>` 这种形式。
  - 推送会强制拒绝改到主设备当前检出的分支。
- **G**：
  - 安装后的二进制在 `~/.vibench/bin/vibench-dispatcher`，配对配置在 `~/.config/vibench/dispatcher.toml`。
  - `kb/docs/multi-device.md` 留了「在子设备上执行」一节，由你补全。
  - 没有配置 `VIBENCH_PUBLIC_URL` 时，`POST /api/devices/pairings` 返回 503。所以模拟子设备时，可以让 B 直接用 `pair --server <地址> --code` 之外的办法接入。比如在隔离的 `pnpm stack` 里配置一个 `VIBENCH_PUBLIC_URL`，或者让 B 用共享密钥加一个不同的 id。你选一种，在总结里写明。
- **R、「决定」**：Codex 只在 `thread/start` 时传 `developerInstructions`。
- **模拟子设备的建议**：
  - **用哪个环境**：优先用隔离的 `pnpm stack`，免得 dev 库里留下测试设备和项目。用 dev 也可以，但结束时要移除测试设备，并在总结里列出留下的数据。
  - **项目放在哪里**：项目路径要在 A 的 HOME 下，B 的路径才能按相对位置换算。可以用 `tmp/2026-10-21-multi-device/d/` 下的一个临时仓库。
  - **授权会写真实文件**：A 的 Dispatcher 用真实 HOME，授权时会真的写 `~/.ssh/authorized_keys`。按共同约束，先备份，结束时撤销，再和备份比对。
  - **Agent 在临时 HOME 下的登录**：B 用临时 HOME 时，Claude 很可能显示未登录（R 用临时 HOME 时就是这样）。Codex 可以照 R 的做法，把 `auth.json` 用符号链接接进去。
- **测试数**：协议 125 项、Server 953 项、Dispatcher 325 项（另有 22 项跳过）、Web 1301 项，全仓 typecheck 通过。
- **W1 和你同时在做**：它只改 `apps/web`，你不要碰 `apps/web`；`packages/http` 只加可选字段或新类型。

**范围**：

- **协议**（单独提交）：`project.status`、`project.prepare`、`session.start.systemAppend`；`ERROR_CODES` 加 `path_occupied`。
- **Dispatcher**：
  - `commands/project.ts`：`status`、`prepare`，按主计划。clone 到临时目录再改名，失败时删掉临时目录，origin 不符时报 `path_occupied`。
  - Claude 用 `systemPrompt.append`。
  - Codex 用 R 实测出的字段。恢复时也要传。
- **Server**：
  - `projects.workspacePath`。
  - 新增 `domain/sub-device.ts`：`preflight`、`composeSubDeviceAppend`，模板固定在代码里，测试逐字断言。
  - `startSelectedIssue` 选目标设备。
  - `prepareStart` 的 placement：重试时沿用已有会话的值。
  - `prepareResume` 带上 `systemAppend`。
  - `project.prepare` 的超时 10 分钟。
  - Issue 的新建和 PATCH 接受 `deviceId`。
  - `POST /api/issues/:id/start` 接受 `{ acknowledgeDirty }`。
  - `GET /api/projects/:id/devices`。
  - 注意 KI-84 在 `prepareStart` 里的 `endWait`，不要丢。
- **HTTP 类型**（单独提交）：只加可选字段或新类型，包括 `Issue.deviceId?`、`Session.systemAppend?`、`ProjectDeviceReadiness`。原因：W1 同时在改 `apps/web`。
- **文档**：
  - `dispatcher-protocol.md`；
  - `server-api.md`；
  - `multi-device.md` 补「在子设备上执行」。

  根 AGENTS.md「用户写的内容原样发送」的补充，写进「交给 coordinator」。
- **不碰 `apps/web`**：W1 在并行。

**不做**：跨设备执行 Plan 和交付探测（E）；界面。

**完成标准**：

- Dispatcher：
  - `prepare` 的 clone、复用、占用、中断后不留临时目录。可以用 C 的真实 ssh，或者用 `core.sshCommand` 指向本地脚本。
  - Claude 的 append 传进 SDK，Codex 的字段传进 thread，恢复时也传。
- Server：
  - placement 和路径的换算；
  - preflight 的每一种拒绝（A8）；
  - `master_dirty` 以及确认后重新提交（A10）；
  - 说明的逐字断言，会话保存说明并在恢复时重传（A11 的自动部分）。
- 全部先红后绿；全量测试和全仓 typecheck 通过，写明数量。
- **在本机模拟一台子设备**：
  - dev 的 Dispatcher 当 A；另起一个编译后的 Dispatcher 当 B，用不同的 id、`state_dir` 和 HOME。
  - 走一遍：配对 → 授权 → 检查就绪 → 启动一个 Issue → B 上 clone 出目录 → Agent 在 B 上启动，收到子设备说明。
  - Claude 在临时 HOME 下能不能登录要实测；不行就用 Codex，或者只验证到 Agent 启动为止，写明。
  - 结束时撤销授权，`authorized_keys` 和备份比对，停掉 B，清掉临时目录。
  - 过程和输出存进 `tmp/`。
- 总结里写明 E 和 W2 要用的实际接口。

### E：跨设备执行 Plan 与交付

**前面的实际产出**：

- **D**：
  - 提交：`951f8e7`、`273c5fe`、`235d24f`、`d9e1da1`。总结 `私有归档·2026-10-21-multi-device-d.md`，先读「交给后面任务的实际接口」。
  - `SubDeviceService.preflight(project, deviceId, issueId, acknowledgeDirty, agent, snapshot?)` 返回 `Promise<Placement>`，Placement 是 `{ deviceId, cwd, systemAppend: string | null }`。它负责就绪检查、`project.status`、prepare 和保存 workspace，失败时抛 AppError。运行时通过 `SessionOptions.subDevice` 接入。
    - E 要在 `markExecuted` 和停止规划会话之前调用它。
  - `prepareStart(..., targetCategoryId?, placement?)` 已经支持 placement；`prepareExecution` 还没改。
  - `project.status { path, branch }` 已经能按分支返回 `branchHead: { commit, committedAt } | null`，交付探测直接用它。
  - 启动失败的 `startError.code` 有 `master_dirty`、`device_not_ready`（detail 是用换行分开的原因）、`path_occupied`。
- **测试数**：协议 130 项、HTTP 22 项、Server 975 项、Dispatcher 336 项（另有 22 项跳过），全仓 typecheck 通过。
- **W1 仍在并行**：你不要碰 `apps/web`，`packages/http` 只加可选字段。
- **本机模拟不归你**：改由 S 统一做。

**范围**：

- **Server**：
  - `executeSelected` 和 `carryOut` 接受 `deviceId`、`acknowledgeDirty`，目标默认是规划设备。
  - 目标是子设备时，在 `markExecuted` 和停止规划会话**之前**完成 preflight 和 prepare。失败时规划会话不受影响。
  - `prepareExecution` 用 placement；`transcriptPath` 只在同设备时才传。
  - `executeBody` 加 `deviceId`、`acknowledgeDirty`。
  - `probeDelivery`：子设备会话在 `result.idleSince` 时，向主设备读 `vibench/<issueId>`，有变化就写 delivery 字段，推送会话和 Issue 的更新。主设备离线时跳过。
- **HTTP 类型**（单独提交）：只加可选字段，包括 `Issue.delivery?`、`Session.delivery?`。
- **文档**：`server-api.md`。根 AGENTS.md「执行 plan 时」那句的补充，写进「交给 coordinator」。
- **不碰 `apps/web`**。

**不做**：界面。

**完成标准**：

- Server：
  - 跨设备执行时 prepare 失败，不调用 `markExecuted` 和 stop，规划会话仍在等待审阅；
  - 第一条消息不带会话记录那句，同设备时与现在逐字相同（A13）；
  - probeDelivery 写字段、推送、主设备离线时跳过（A12）。
- 全部先红后绿；全量测试和全仓 typecheck 通过，写明数量。
- 本机模拟由 S 统一做，E 不做。

### H：设备页的接口补全（W1 交出的问题）

**前面的实际产出**：W1 的总结 `私有归档·2026-10-21-multi-device-w1.md`「交给 coordinator」列出了这些缺口，E 的总结也交出了一条文档。W2 同时在改 `apps/web`。

**范围**：

1. **配对码**：
   - 把 `POST /api/devices/pairings` 的返回类型移进 `packages/http`，并加上 `id`。
   - 新增 `GET /api/devices/pairings/:id`，返回 `{ id, expiresAt, usedAt: string | null, deviceId: string | null }`。这样页面知道哪台是新设备，不用靠猜。
   - Web 里自己声明的 `PairingCode` 由 W2 换掉，你不碰 `apps/web`。
2. **`Device.autoUpdate`**（可选字段）：页面靠它区分两种提示，一种是「重跑安装命令」，一种是「按原来的方式更新」。
   - 最初那台 Mac 的旧 Dispatcher 没有 `auto_update`，它收到 4426 时，`upgrade` 视图怎么表示由你定。要求是不能让用户以为它会自己升级。
3. **SSH 地址的建议值**：`Device.sshTargetSuggestion?: string | null`，形式是「HOME 的最后一段 @ 主机名」。
   - hello 里如果没有可用的主机名，就加一个可选的 `hostname` 字段（协议单独提交，版本仍是 7）。
   - 用 `os.hostname()`，还是 macOS 的 `LocalHostName` 加 `.local`，在本机实测后定，写明理由。
4. **Claude 保护状态这一项检查**：`checkedAt` 改用这次检查的时间。保护状态变化的时间放进 `detail` 或单独的字段，不要冒充检查时间。
5. **`kb/docs/dispatcher-protocol.md`**：「执行 plan」的描述补上一句：只有在同一台设备上执行时，才带指向规划会话记录的那一句（E 交出的）。

**不做**：`apps/web`；HTTP 只加可选字段或新类型；不改已有字段的含义。

**完成标准**：

- 行为测试先红后绿；改到的包全量通过；全仓 typecheck 通过。如果被 W2 的半成品挡住，照记录写明。
- 改了 Dispatcher 的话，编译后实际运行一次，提交后重启 dev 的 Dispatcher，用 dev 的接口只读核对：本机的建议值、`autoUpdate` 和保护状态的检查时间都对。
- 总结 `私有归档·2026-10-21-multi-device-h.md`，写明交给 W2 的实际接口。

### W1：设备页

**前面的实际产出**：设备页要用的接口都已经完成，并且签收了。HTTP 类型以 `packages/http/src/common.ts` 为准，接口说明在 `kb/docs/server-api.md` 的设备部分。各任务的总结在 `私有归档·2026-10-21-multi-device-<a|b|c|f|g>.md`，「交给后面任务的实际接口」一节都写了交给 W1 的内容。摘要如下：

- **列表**：`Device` 加了这些字段：
  - `removed`、`sshTarget`、`claudeProxy`（`none`，或不含凭据的地址）；
  - `masterOf`：项目 id 的数组；
  - `runningSessions`；
  - `readiness`：`{ state: 'pending' | 'ready' | 'blocked', reasons: [{ id, message }] }`，阻塞项的数量就是 `reasons.length`；
  - `upgrade`：`null`，或 `{ state: 'upgrading' | 'incomplete', from, since }`。10 分钟的边界在读取时计算，页面要按 `since` 自己定时刷新。
- **详情**：
  - `GET /api/devices/:id` 和 `POST /api/devices/:id/check`（重新检查）都返回 `{ device: DeviceDetail }`。
  - `agents[]`：`{ agent, installed, version, authenticated, account: { label, plan? } | null, checkedAt, stale, quota }`。
  - `quota`：`{ offline, windows: [{ window, status, usedPercent, resetsAt, observedAt, expired, exhausted }] }`。
    - 采集时间用每个窗口的 `observedAt`；
    - 只有 `exhausted` 为真时才显示「已达上限」；
    - `windows` 为空表示暂无数据。
  - `checks[]`：`{ id, title, status, detail?, fix?, checkedAt, stale }`。`fix` 是可以复制的修复命令。
  - `access`：作为主设备的授权列表，以及作为子设备对每台主设备的访问状态。授权状态和连通状态是分开的两个字段。
- **操作**：
  - `PATCH /api/devices/:id { sshTarget }`：`null` 表示清除；只支持 `user@host[:port]`，不支持 IPv6 字面量。
  - `DELETE /api/devices/:id`：主设备返回 409 `device_is_master`。
  - `PUT` 和 `DELETE /api/devices/:subId/access/:masterId`：授权和撤销。
  - `POST /api/devices/pairings { name? }`：返回 `{ code, expiresAt, installCommand }`。没有配置公共地址时返回 503，页面要显示原因。
- **推送**：`device.updated` 只带列表里的结构，收到后重新取详情。
- **「已连接」怎么判断**：配对接口不返回新设备的 id。可以在生成配对码之后，看设备列表里新出现的、在线的设备。你判断这样做不可靠的话，写进「交给 coordinator」，不要改 Server。
- **D、E 和你同时在做**：它们只改 Server、Dispatcher、协议，`packages/http` 只加可选字段。你只改 `apps/web`，HTTP 类型不够用时写进「交给 coordinator」。
- **测试数**：Web 1301 项（逻辑 682 项、故事 619 项）。G 说完整的故事集要跑 4 分钟左右，第一次跑时可能好一阵没有汇总，不要误判成卡住了。

**范围**：

- `pages/DevicesPage.tsx`（`/devices`）：列表，以及「添加设备」对话框（显示名、安装命令、剩余时间、重新生成、连上后跳到详情）。
- `pages/DevicePage.tsx`（`/devices/:deviceId`）：
  - 基本信息；
  - Agent 及账号和额度（各种情况的显示按 PRD）；
  - 检查清单：修复命令可复制，有「重新检查」；
  - 作为主设备：SSH 地址的编辑、授权列表和撤销；
  - 作为子设备：授权按钮；
  - 移除对话框：有运行中的会话时提示，主设备不能移除；
  - 离线时的显示。
- 导航加「设备」；`ProjectsPage` 的 `DeviceStrip` 加一个跳到设备页的链接。
- API client 和 `storybook/fake-server` 补上设备相关的接口；每种状态一个故事并带断言。
- 文档：`apps/web/AGENTS.md`、`kb/docs/storybook.md`，有新的界面模式时改 `DESIGN.md`。

**不做**：

- 设备选择器、Issue 表单、执行 Plan 对话框、交付、子设备说明，归 W2。
- `apps/web` 以外的目录。HTTP 类型不够用时，写进「交给 coordinator」。

**完成标准**：

- 主计划验收标准里与设备页有关的状态，都有故事和断言：A1–A5、A14、A15 的显示、A17。
- 设计按 `DESIGN.md`。手机和桌面两种宽度，浅色和深色，主要状态都截图并亲自看过，归档在 `tmp/2026-10-21-multi-device/w1/shots/`。
- Web 全量测试通过，写明数量；全仓 typecheck 通过。
- 在 dev 组里打开设备页，用真实数据看一眼本机（只读，不添加、不移除设备），截图。

### W2：启动与执行时选设备

**前面的实际产出**：D、E、W1 都已签收，总结在 `私有归档·2026-10-21-multi-device-<d|e|w1>.md`。先读各自的「交给后面任务的实际接口」，摘要如下：

- **D**：
  - `GET /api/projects/:projectId/devices?agent=claude|codex` 返回 `{ devices: [{ device, isMaster, readiness }] }`。离线和没有授权的设备也会列出来，并附上原因；已移除的不列。不要用 `Device.readiness` 那个摘要来判断项目就绪。
  - `POST /api/issues/:id/start` 可以不带 body，也可以带 `{ acknowledgeDirty?: boolean }`。
  - 启动失败仍然是 200 `{ issue, startError }`，`startError.code` 有三种：
    - `master_dirty`：用户确认后带 `true` 重试；
    - `device_not_ready`：detail 是用换行分开的原因；
    - `path_occupied`。
  - `Issue.deviceId` 是 Issue 的默认设备，新建和 PATCH 都接受。`Session.systemAppend` 是子设备说明的原文。
- **E**：
  - 执行 Plan 的 body 是 `{ agent?, model?, effort?, deviceId?, acknowledgeDirty? }`。省略 `deviceId` 就用规划会话的设备，不接受 null 或空串。
  - 准备失败返回**非 2xx** 的 `{ error }`，`master_dirty` 是 409，用户确认后保留所有选择、带 `true` 重新提交。准备失败时，规划会话、版本和草稿都不变。
  - `Session.deviceId` 用来默认选中规划会话所在的设备。
  - `Issue.delivery` 和 `Session.delivery` 是 `{ branch, commit, committedAt } | null`，字段缺省或为 null 时都隐藏。订阅 `session.updated` 和 `issue.updated`。
- **W1**：
  - 可以复用的组件：`features/devices/device-parts.tsx` 的 `DeviceName`、`ReadinessPlate`、`Presence`；`lib/devices.ts` 的 `deviceTags`、`readinessText`、`accountText`。
  - 可以复用的场景：`scenes.devicesPair()`（Mac mini 是主设备，MacBook Pro 已授权）。
  - `/api/projects/:id/devices` 还没有加进 API client 和假 Server，由你补上。
- **H 和你同时在做**：它只改 Server、Dispatcher、协议和 `packages/http`。等 H 签收后，coordinator 会告诉你要接上的东西：
  - 配对状态的接口：「已连接」改用它判断；
  - `PairingCode` 改用 `packages/http` 的类型；
  - `Device.autoUpdate`：升级未完成时的提示；
  - `Device.sshTargetSuggestion`；
  - 保护状态的检查时间。

  在那之前，先做下面的范围。
- **测试数**：Web 1388 项（逻辑 715 项、故事 673 项）。

**范围**（主计划「逻辑变动 · Web」的其余部分）：

- `features/session/DeviceSelector.tsx`，用在 `IssueFormPage` 和 `ExecutePlanDialog`。`useAgentDirectory` 按所选的设备查。
- `master_dirty` 的确认框，确认后带上 `acknowledgeDirty` 重新提交。
- 启动子设备时显示「正在从主设备获取代码」。
- Issue 页和 Workbench 的 `IssueMeta` 显示交付信息。
- 会话配置区显示会话在哪台设备上运行，并可以展开「子设备说明」。
- 故事和断言、文档。

**完成标准**：A7–A13 中与界面有关的状态都有故事和断言；截图；Web 全量测试和全仓 typecheck 通过。

### S：本机模拟子设备验收（D、E 的实机部分）

**前面的实际产出**：A 到 H 的后端都已签收，总结在 `私有归档·2026-10-21-multi-device-<任务>.md`。先读 D、E、C2 的总结，以及 `kb/docs/multi-device.md`、`kb/docs/stack.md`。和你有关的：

- **接口**：
  - **配对**：`POST /api/devices/pairings` 返回 `{ id, code, expiresAt, installCommand }`。没有配置 `VIBENCH_PUBLIC_URL` 时返回 503。
  - **兑换**：Dispatcher 的 `pair --server <url> --code <码>` 子命令。
  - **SSH 地址**：`PATCH /api/devices/:id { sshTarget }`。
  - **授权**：`PUT /api/devices/:subId/access/:masterId`。
  - **就绪**：`GET /api/projects/:id/devices?agent=…`。
  - **启动**：`POST /api/issues/:id/start { acknowledgeDirty? }`。
  - **执行 Plan**：`POST …/versions/:version/execute { deviceId?, acknowledgeDirty? }`，准备失败返回非 2xx。
  - **交付**：在 `Issue.delivery` 和 `Session.delivery` 上。
- **ssh**：
  - C2 在本机真实 sshd 上验证过闸门，主设备的 SSH 地址可以填 `alice@127.0.0.1` 或 `alice@Atlas.local`。
  - A 的 Dispatcher 用真实 HOME，授权时会真的写这几处：
    - `~/.ssh/authorized_keys`；
    - `~/.vibench/bin/vibench-dispatcher`，编译后的二进制会复制自己，源码模式从 Server 下载；
    - `~/.vibench/ssh-gate/`。

    开始前记下 `~/.vibench/` 下现有的内容，备份 `authorized_keys`。结束时撤销授权，删掉你新建的 `~/.vibench/bin` 和 `~/.vibench/ssh-gate`（之前就有的不要删），`authorized_keys` 和备份比对一致。**不要动 `~/.vibench/dispatcher/`**，那是 dev 和 live 的 state_dir。
- **用哪个环境**：
  - 优先用隔离的 `pnpm stack`（`kb/docs/stack.md`）。stack 的 Dispatcher 当 A；B 是另一个编译后的 Dispatcher，用临时 HOME，配对到 stack 的 Server。
  - stack 的 Server 需要配置 `VIBENCH_PUBLIC_URL`，才能生成配对码。stack 不支持的话，可以让 B 直接用 stack 的共享密钥接入，在总结里写明。
  - 实在要用 dev 也可以，但结束时要移除测试设备，并在总结里列出 dev 里留下的数据。
- **测试项目**：在 `tmp/2026-10-21-multi-device/s/` 下建一个小的 git 仓库，放一个未跟踪的 `.env`。项目在 A 的 HOME 下，B 的路径按相对位置换算。
- **B 上的 Agent**：
  - B 用临时 HOME 时，Claude 很可能显示未登录（R 用临时 HOME 时就是这样）。可以先试 `CLAUDE_CONFIG_DIR` 等办法；不行就用 Codex，照 R 的做法把 `auth.json` 用符号链接接进 `CODEX_HOME`。stack 需要 `up --codex`。
  - 两种 Agent 都能跑的话，各走一遍更好。
  - 用便宜的模型和低 effort。Issue 的内容写成很小的改动，比如新建一个文件写一行字，让 Agent 按子设备说明完成拉取、拷 `.env`、提交、推回。
- **要核对的**：
  - B 的原生记录里：子设备说明在系统说明里，不在用户消息里；
  - 跨设备执行时，第一条消息是 `Implement the following plan:` 加 Plan 原文，没有会话记录那一句；
  - A 的工作目录在执行前后的 `git status` 一致，只多出 `vibench/<id>` 分支；
  - 主设备有未提交改动时，启动先得到 `master_dirty`，确认后才继续；
  - B 的目标路径被占用时，执行 Plan 失败，A 的规划会话仍在等待审阅；
  - Agent 推送后，`delivery` 的 commit 等于 A 上 `vibench/<id>` 的 SHA。
- **W2 同时在改 `apps/web`**：你发现缺陷要修的话只改后端，不碰 `apps/web`，`packages/http` 只加可选字段。
- **测试数**：Server 994 项、Dispatcher 336 项（另有 22 项跳过）、协议 131 项、HTTP 23 项，全仓 typecheck 通过。

**范围**：

- 照 D 完成标准里「在本机模拟一台子设备」的做法：A 是一个 Dispatcher，B 是另一个编译后的 Dispatcher，用不同的 id、`state_dir` 和 HOME。
- 走一遍下面这条链：
  1. 配对；
  2. 授权；
  3. 检查就绪；
  4. 在 B 上启动一个 Issue；
  5. B 上 clone 出目录；
  6. Agent 在 B 上启动，收到子设备说明，从 A 拷 `.env`，在 `vibench/<id>` 上提交并推回 A；
  7. Issue 显示交付信息。
- 再走一遍跨设备执行 Plan：
  - A 上规划，B 上执行，B 收到的第一条消息不带会话记录那句；
  - 让 B 准备失败一次，A 的规划会话仍在等待审阅。
- 发现缺陷时，先写复现测试再修，跑相关包的全量测试和全仓 typecheck，然后提交。

**完成标准**：每一步都有实际的输出或接口返回，存在 `tmp/2026-10-21-multi-device/s/`。结束时撤销授权，`authorized_keys` 和备份比对一致，停掉 B，清掉临时目录。

### V：双机验收（主计划步骤 15）

**前面的实际产出**：全部实现已签收。先读 S 的总结（它在一台 Mac 上用两个 Dispatcher 走通过整条链，脚本可以复用）、`kb/docs/multi-device.md`、`kb/docs/deployment.md`「多设备安装与升级入口」，以及主计划的「验收标准」和「测试与验证」。S 已经验证过、这里不必重复的：Codex 的子设备链路、`path_occupied` 时规划会话保留、Codex 原生记录里的子设备说明。

**两台设备**（用户 2026-10-21 提供）：

- **A 是这台 Mac（Atlas）**：
  - 在 dev 里就是 `dsp_Atlas`，用共享密钥接入。它要一直保持这样（A18），不重新配对。
  - tailnet 名 `atlas.example.ts.net`，IP `100.64.0.1`。
- **B 是 orbit**：
  - 在这台 Mac 上用 `ssh orbit.ts` 登录，这是本机 `~/.ssh/config` 里的别名，指向 `alice@100.64.0.2`。
  - B 的 Claude 登录的是另一个账号，用户说代理已经设好。B 上有没有 Codex 不知道。
- **B 连回 A**：B 上的别名是 `atlas.ts`。
  - Vibench 用自己的 SSH config（`ssh -F`），不读用户的 `~/.ssh/config`，所以主设备的 SSH 地址不能填别名。
  - 先在 B 上用 `ssh -G atlas.ts` 查出实际的 user、hostname 和 port，再填成 `user@host[:port]`。

**环境：dev**（用户选的）：

- **公开地址**：用户同意用 `tailscale serve` 暴露 dev 的 Server。
  - 这个 tailnet 没有开 HTTPS 证书（`tailscale status --json` 的 `CertDomains` 为空）。本机已经有一组 TCP 转发，4621 也在里面，照同样的方式加一条 `4620 → localhost:4620`。
  - `VIBENCH_PUBLIC_URL` 设成 `http://atlas.example.ts.net:4620`。B 解析不了这个名字时用 IP。
  - 加之前先看 `tailscale serve status`，已有的转发不改、不删。
  - 结束时保留这条转发和公开地址。总结里写明关闭的命令，coordinator 收尾时问用户。
- **dev 的 Server 加上 `VIBENCH_PUBLIC_URL`**：
  - tailnet 的主机名是这台机器自己的配置，不进仓库。值放在不提交的文件里，用 envops 写。
  - 需要的话在 `process-compose.yaml` 里加一个引用，单独提交并写明原因。没设这个值时，Server 的行为要和现在一样。
  - 为了生效可以重启 dev 的 `server`。重启前后看一眼 dev 有没有运行中的会话，写进总结。
  - dev 的设置方法写进 `kb/docs/deployment.md`「多设备安装与升级入口」。
- **先编译**：在本 checkout 跑 `pnpm --dir apps/dispatcher build`。下载接口和安装脚本给 B 的就是 `apps/dispatcher/dist/vibench-dispatcher`。
  - Q 启动 `pnpm stack` 时也会编译到同一个路径，代码相同。B 下载时 checksum 对不上的话，先看是不是刚好碰上 Q 在编译，再重试。

**在 B 上怎么操作**：

- **都通过 `ssh orbit.ts` 执行。**
- **安装要在 B 的登录 shell 里跑**，例如 `ssh orbit.ts zsh -lic '…'`。总结里写明用的是哪种方式。
  - 原因：后台服务的 PATH 是安装时那个 shell 的 PATH。非交互的 ssh 只有 `/usr/bin:/bin` 这类路径，这样装出来的服务找不到 Homebrew 里的工具。
- **通过 ssh 执行 `launchctl bootstrap gui/<uid>` 失败时**，不要另找办法绕过（不用 sudo，不换 launchd 的域）。第一次安装已经证明 ssh 能 bootstrap，所以先按「决定」里「V 第一轮」那一条处理；服务没加载时通过 ssh 重跑 `service install` 仍然失败，才回报 coordinator，由用户在 B 的终端里执行。
- **Claude 有没有登录、代理通不通，以设备页为准**，也就是 launchd 下的 Dispatcher 看到的结果。通过 ssh 直接跑 `claude` 时，钥匙串可能是锁着的，会显示未登录，不能拿这个判断。
- **代理**：
  - 先找出 B 上的 Claude 实际用的 HTTP 代理地址。读配置时只取和代理有关的项，不要把 token、密钥打印出来。
  - 地址是 `http://127.0.0.1:7897` 就不用配。不是的话，在 B 的 `~/.config/vibench/dispatcher.toml` 里设 `claude_proxy`，再用 `service install` 重启。
  - 找不到就回报 coordinator。**不要在 B 上不带代理跑 Claude，也不要把 B 配成 `none`**。原因：代理是 Claude 账号的保护措施（`kb/docs/claude-safety.md`），直连可能伤到用户的账号。
- **B 上的工具不装也不卸**（用户同意）。检查清单的缺项挡住验收时，先做不依赖它的部分，再回报 coordinator。
- **B 上会留下**：`~/.vibench/`、`~/.config/vibench/dispatcher.toml`、`~/Library/LaunchAgents/com.vibench.dispatcher.plist` 和测试项目的 clone。结束时 B 的服务要在完整的 PATH 下正常运行。

**测试项目**：

- 在 A 上建一个小 git 仓库 `~/Code/vibench-mdev-sandbox`，放一个未跟踪的 `.env`，内容是假值。先确认 A 和 B 上都没有这个路径。
- 在 dev 里把它登记成项目，主设备是 `dsp_Atlas`。
- 不要用 vibench 或别的真实仓库。原因：B 会 clone 它、往回推分支，而闸门授权的是 A 上登记的全部项目。
- 结束时不删这个仓库，也不删 dev 里的项目和 Issue，在总结里列出来。

**A 上的授权**：

- 授权会真的写这台 Mac 的 `~/.ssh/authorized_keys`、`~/.vibench/bin` 和 `~/.vibench/ssh-gate`。
- 开始前备份 `authorized_keys`，记下 `~/.vibench/` 下已有的内容。
- 结束时撤销授权，`authorized_keys` 和备份比对一致。删掉你新建的 `~/.vibench/bin` 和 `~/.vibench/ssh-gate`；**不要动 `~/.vibench/dispatcher/`**，那是 dev 和 live 的 state_dir。
- B 保持配对，但不保留访问权。用户想长期用的话，到设备页重新授权就行。

**临时设备**（A3、A15、A17 用）：

- 在这台 Mac 上用编译后的二进制，临时 HOME、临时 `state_dir`，前台运行，不装 launchd。
- 用配对码接入，名字和 B 一样。
- 用完停掉，删掉临时 HOME。

**范围**：按主计划「测试与验证」的实机一栏。

1. **A1、A2 安装**：
   - 在 dev 的 Web 上生成配对码，在 B 上执行安装命令。设备上线，配对弹框显示「已连接」。
   - 再跑一次安装命令，设备数不变。
   - 用一个已经用过的码再装一次，失败并说明原因。
2. **A3 同名设备**：临时设备和 B 同名，设备列表里能区分。截图。
3. **A4 检查清单**：
   - B 真实的检查清单截图。
   - 用只有 `/usr/bin:/bin:/usr/sbin:/sbin` 的 PATH 跑一次 `service install`，重新检查，Homebrew 里的工具显示缺失。
   - 再用完整的 PATH 装回，重新检查，这些项恢复通过。
   - B 上有会话在跑时不要做，因为重装服务会打断它。
4. **A5 账号**：两台设备的 Agent 都显示账号，而且不同。截图，总结里打码。
5. **A6 授权和闸门**：
   - 授权 B 访问 A。
   - 在 B 上用 Vibench 的 SSH config 试：clone 和用 rsync 读项目里的 `.env` 都可以；`ssh <别名> ls`、推 `main`、`git push -f`、用 rsync 读 `~/.ssh` 都被拒。
   - 撤销后 clone 失败。这一步放在最后。
6. **A7、A10、A11、A12：用 Claude 在 B 上启动 Issue**：
   - 在 dev 的 Web 上给测试项目建一个 Issue，选 B 和 Claude，用便宜的模型和低 effort。
   - 先让 A 的工作目录有一处未提交的改动：启动时出现 `master_dirty` 的确认，确认后才继续。
   - B 上从零 clone 出目录。
   - Agent 按子设备说明 fetch、建 `vibench/<id>`、用 rsync 拷 `.env`、提交并推回 A。
   - Issue 显示的分支和提交，等于 A 上那个分支的 SHA。
   - A 的 `git status` 前后一致，只多出 `vibench/<id>` 分支。
   - 会话里能展开子设备说明。
   - B 的 Claude 原生记录里，第一条用户消息和 Issue 的内容逐字一致。Claude 的原生记录不保存系统说明，所以子设备说明以 Server 保存的原文和 Agent 的实际行为为准。
7. **A13：A 上规划，B 上执行，都用 Claude**：
   - A 用这台 Mac 的 Claude，也就是 `dsp_Atlas`。
   - B 的 Claude 原生记录里，第一条消息逐字等于 `Implement the following plan:` 加 Plan 原文，不带会话记录那一句。
   - 准备失败的情况 S 已经验过，这里不重复。
8. **A14 额度**：
   - 两台都跑过回合之后，各自显示自己的额度，不合在一起。
   - 和同一时刻的 `/usage` 对照。只有在带着同一个代理的前提下才能运行交互式的 claude。做不到就记下 Vibench 显示的值和时间，交给 coordinator，由用户在终端里看一眼。
9. **A15 代理**：
   - B 走 B 的代理跑 Claude，设备页显示脱敏后的代理。
   - 临时设备配成 `none` 时，设备页显示直连，不跑 Claude。
   - 配成空串时 Dispatcher 报错，不启动。
10. **A16 自动升级**：
    - 先在 B 上启动一个要跑几分钟的会话，比如让 Agent 分几步做，中间 `sleep`。
    - 会话还在跑时，把 B 的二进制换成协议版本改成 6 的那个，再 `launchctl kickstart -k`。
    - 预期：
      1. hello 得到 4426；
      2. self-update 从 dev 的 Server 下载、校验、替换，然后以非零退出；
      3. launchd 把它拉起来，以 v7 上线；
      4. Server 自动恢复会话（`Continue.`），会话做完。
    - 设备页先显示「升级中」，然后恢复正常。截图。
    - 改了版本号的二进制，在 `tmp/2026-10-21-multi-device/v/` 下的一份代码拷贝里编译，比如把本仓库 `git clone` 过去再改。不要改本 checkout 的 `packages/protocol` 或 `apps/dispatcher`：dev 的 Server 一改代码就自动重启，会用上改过的版本号。
    - 结束后，B 上二进制的 SHA-256 和 `dist/vibench-dispatcher` 一致。
11. **A17 移除**：
    - 移除临时设备。它再连就得到 4401；它的历史会话（有的话）仍然能看。
    - 设备页上主设备不能移除，并说明原因。
12. **A18 单台 Mac 不受影响**：整个过程中 `dsp_Atlas` 一直用共享密钥在线，dev 里原有的项目和会话照常能看。
13. **Codex 的说明在上下文压缩后还在不在**（主计划「风险与待定」）：可选，放到最后。
    - 这台 Mac 或 B 上有 Codex 的话，参考 R 的脚本（`kb/notes/2026-10-21-multi-device-spike.md`），用便宜的模型开一个带说明的 thread。
    - 触发压缩，再问它说明里的一个暗号。
    - app-server 没有办法触发压缩，就写「未验证」。
14. **照着 `kb/docs/multi-device.md` 操作**，文档和实际不符就直接改文档。已知过时的两处：
    - 开头说「设备页面正在接入这些能力」；
    - 「在子设备上执行」的最后一段说跨设备执行 Plan 和交付展示「由后续任务接入」。
    W1、W2 已经做完了。

**截图**：放在 `tmp/2026-10-21-multi-device/v/screenshots/`，桌面宽度就可以，关键步骤各一张。至少包括：

- 设备列表（A3、A5）和 B 的检查清单（A4）；
- 配对弹框的「已连接」；
- 选择 B 启动、`master_dirty` 的确认、「正在从主设备获取代码」；
- Issue 的交付、会话的子设备说明；
- 升级中；
- 额度。

**发现缺陷**：

- 先写复现测试再修，跑相关包的全量测试和全仓 typecheck，然后提交。
- Dispatcher 的修复要重新编译。B 要用上新的二进制时，在 B 上重跑安装命令。
- Q 和你同时在跑，但 Q 不改代码，所以修复只有你这一处。

**完成标准**：

- A1 到 A18 每一项都写结果：通过、失败、阻塞、未执行或不适用，并附证据路径。
  - 实机一栏是「—」的项（A8、A10、A17）不强求，顺手看到了也写上。
  - 「没发现问题」不能写成「通过」。
- `authorized_keys` 和备份一致。临时设备和浏览器会话已经清理。
- B 的服务正常运行，PATH 完整，二进制和 `dist/` 里的一致。
- 文档已更新并提交。

**context**：V 是专门的验收任务，不受 40% 的限制。但这项很长：用到 60% 左右时，先把进度写进总结（哪几项做完了、证据在哪），再回报 coordinator，由 coordinator 开新 tab 接着做。

### V2：双机验收续做

**为什么有这一项**：V 的 context 到了 62%，按约定交接。V 一节的要求全部照旧，这里只写不同的地方。

**先读**：V 一节，以及 V 的总结 `私有归档·2026-10-21-multi-device-v.md`，重点是「第二轮当前状态」和「接手时的状态与后续」。第一轮写的「需要用户恢复服务」已经失效。

**现状**：

- B 是 `dsp_Orbit`（Orbit）：完整 PATH，launchd 在运行，两种 Agent 都能探测到，二进制和 `dist/` 一致。
- 代理保持默认的 7897（见「决定」里「B 的 Claude 代理」）。真实回合开始前，先在设备页复核一次代理和 Agent 状态。
- tailscale 的 4620 转发和 `tmp/dev-server.env` 里的公开地址都在。
- V 修好了重装服务的竞态（`5459749`）。A4 已通过，B 的安装和重装已通过（A1 只差「已连接」的截图）。
- 还没做：测试项目、授权（授权前还没有备份 `authorized_keys`）、临时设备、真实的 Claude 回合。

**范围**：V 一节「范围」里剩下的项。V 的总结里有清单：

- A3：临时设备配对时补拍「已连接」；
- A2、A15、A17：临时设备；
- A5：两台的账号截图；
- 测试项目、授权、A6；
- 用 Claude 直接在 B 上启动、跨设备执行 Plan、额度、自动升级；
- 最后撤销授权，和备份比对。

**交付**：

- 总结写在 `私有归档·2026-10-21-multi-device-v2.md`。里面放一张 A1–A18 的最终总表，把 V 已有的结果也并进来，标明每项是哪一轮做的。
- V 的总结不再改。
- context 规则和 V 相同：到 60% 左右先把进度写进总结，再回报。

### V3：双机验收续做（真实链路）

**为什么有这一项**：V2 的 context 到了 61%，按约定交接。Codex 额度不够了，所以 V3 用 Claude Code（见「决定」）。V 一节的要求全部照旧，这里只写不同的地方。

**先读**：V 一节，以及 V2 的总结 `私有归档·2026-10-21-multi-device-v2.md`，重点是「A1–A18 合并结果」和「交给后面任务的实际接口」。V 的总结 `私有归档·2026-10-21-multi-device-v.md` 只在需要细节时再查。

**现状**：

- 已通过：A1–A5、A17、A18。A15 部分通过（临时设备的 `none` 显示和空值拒绝）。这些不重做。
- B 是 `dsp_Orbit`（Orbit）：完整 PATH，launchd 在运行，默认代理 7897，两种 Agent 都已登录。
- 两台的 Claude 账号不同，Codex 是同一个账号。
- A 是 `dsp_Atlas`，`sshTarget` 还是空的。B 上的 `ssh -G atlas.ts` 查出来是 `alice@100.64.0.1:22`。
- 测试项目还没建，授权也还没做：**`authorized_keys` 还没备份**，授权前先备份。
- 这台 Mac 访问自己的 `atlas.example.ts.net:4620` 会超时，B 访问正常。本机要连 dev 的 Server 时用 `127.0.0.1:4620`。

**范围**：V 一节「范围」里剩下的项。

1. 建测试项目（假的 `.env` 用 envops 写），先备份 `authorized_keys`，再填 A 的 SSH 地址并授权。
2. A6 的闸门。
3. A7、A10、A11、A12：用 Claude 在 B 上直接启动 Issue。
4. A13：A 上规划，B 上执行。
5. A14：额度，以及和 `/usage` 的对照。
6. A15：B 上用默认代理真实跑一个 Claude 回合。
7. A16：自动升级。
8. 可选：Codex 的说明在上下文压缩后还在不在。
9. 最后撤销授权，和备份比对。

**你是 Claude Code**：

- 你自己不要在命令行里起 claude。要跑真实的 Claude，都经过 dev 的 Dispatcher（这台 Mac）或 B 上的 Dispatcher（「共同约束」）。
- 查看 context 用 `agent-inspect-session.sh`。

**交付**：

- 总结写在 `私有归档·2026-10-21-multi-device-v3.md`，放一张 A1–A18 的最终总表，并进 V 和 V2 的结果，标明每项是哪一轮做的。
- context 规则和 V 相同：到 60% 左右先把进度写进总结，再回报。

### Q：真实走查（合并前，按 acceptance.md）

**为什么单独成一项**：

- 根 AGENTS.md 要求：改了会话逻辑、Dispatcher、协议之后，合并前要按 `kb/docs/acceptance.md` 在浏览器里对着真实的 claude 走一遍。
- 这次全都改了：协议升到 v7；Dispatcher 加了配对、检查和闸门；Server 的启动、执行 Plan 和恢复都有改动（子设备说明在恢复和重试时沿用）。
- 走查只用这台 Mac，和 B 无关。放进 V 会让 V 的上下文不够用。

**范围**：

- 照 `kb/docs/acceptance.md` 全文执行：先按它的「四种验证各管什么」「什么时候做哪一种」定范围，写进你的 brief。
- 用 `pnpm stack`，状态文件和浏览器 session 都用你自己的。
- stack 里只有一台设备，重点是只用一台 Mac 时行为不变（A18）。
- Claude 和 Codex 怎么取舍，按 acceptance.md 的「双 Agent 选择走查」。

**不做**：

- **不改代码和文档。**
  - 原因：V 同时在这个 checkout 上工作，可能会修代码，两边都改就会撞车。
  - 发现缺陷时，把复现步骤、证据和你认为的原因写进总结，回报 coordinator。挡住走查的缺陷，回报后停下来等。
  - `acceptance.md` 需要改的地方也写进总结。
- **不碰 dev 组，不碰 B**：V 在用它们。
- **`pnpm stack up` 会编译到 `apps/dispatcher/dist/vibench-dispatcher`**，dev 的下载接口给 B 的也是这个文件。所以只在开始时编译一次，走查中途不要重编。
  - 中途有新的提交落地的话，不用重来；在报告里写明你走查的是哪个提交。

**完成标准**：

- 达到 acceptance.md「做到什么程度算通过」的要求。报告逐项写通过、失败、阻塞、未执行或不适用。
- 截图和原生记录的核对结果放在 `tmp/2026-10-21-multi-device/q/`。
- 记下走查时的 HEAD。
- 按「结束时的清理」清掉 stack 和浏览器。

**context**：和 V 一样，不受 40% 的限制。快用完时先把进度写进总结，再回报。

### QF：Q 交出的 e2e 失败

**先读**：Q 的总结 `私有归档·2026-10-21-multi-device-q.md`（「遗留问题与交给 coordinator」）、`apps/e2e/AGENTS.md`、`kb/docs/e2e-scenarios.md`。S 修过同一个解析器（`45fd2ba`），可以参考它的测试写法。证据在 `tmp/2026-10-21-multi-device/q/`。

**范围**：

1. **Q1**：`apps/e2e/src/codex-transcript.ts` 只接受字符串形式的 `function_call_output.output`。Codex 0.163.0 会输出文本块数组（`{type:'input_text', text}`）。
   - 先用 Q 归档里的真实样本写回归测试，红了再改。
   - 明确支持文本块数组，其他未知形状仍然失败，不要放宽成什么都接受。
   - 修好后对 Q 归档的全部 Codex 原生记录离线重新核对，Q 的 `repro-codex-checker.mjs` 要变成通过。
2. **Q2**：`apps/e2e/test/codex.e2e.test.ts` 的 C1 中，执行 Plan 的 Claude 回答「该计划要求等待明确要求实现后再写入」，没有生成 `hello.txt`。
   - 先读 Q 归档的 Plan 原文和执行会话，弄清这句话是从哪来的：是场景让规划方写进了 Plan，还是模型自己加的。
   - 然后改场景，让执行阶段不依赖模型对这句话的理解。断言不放松，仍然要求文件真的生成。
3. **真实联调重跑**（等 coordinator 通知再做）：
   - 原因：真实联调会编译到 `apps/dispatcher/dist/vibench-dispatcher`，而 V3 正在用 dev 的 Server 把这个文件给 B 下载、做自动升级。
   - 做完 1、2 就停下回报，coordinator 确认 V3 做完 A16 后再通知你。
   - 收到通知后重跑：`codex.e2e.test.ts` 全部（包括 C1），以及 Q 没跑的 `stack.e2e.test.ts` 10 项、`codex-stack.e2e.test.ts` 1 项。
   - Codex 用便宜的模型和低 effort。Codex 的周额度只剩不到 10%，不要反复整套重跑；失败了先看原因再定向重跑。

**不做**：

- 只改 `apps/e2e`（以及它的 AGENTS.md、`kb/docs/e2e-scenarios.md`）。不碰产品代码、dev 组和 B。
- V3 同时在这个 checkout 上工作，提交只带自己的路径。
- 你是 Claude Code：要跑真实的 Claude，只经过 e2e 和 stack 起的 Dispatcher，自己不在命令行里起 claude。

**完成标准**：

- 1、2 有先红后绿的证据，`apps/e2e` 的 `pnpm test` 和全仓 typecheck 都通过。
- Q 归档的 Codex 核对全部通过。
- 3 的重跑结果逐项写清：通过、失败或没跑。
- 总结写在 `私有归档·2026-10-21-multi-device-qf.md`，证据放在 `tmp/2026-10-21-multi-device/qf/`。

### K：撤销授权后的主设备检查

**问题**（V3 发现，用户决定要修）：

- 撤销 B 对 A 的授权后，B 的检查清单仍然对 A 跑 ssh 检查。
- B 的 Vibench SSH 配置里已经没有 A 的别名，ssh 把别名当成主机名去解析。在 Clash 的 TUN 网络下，这会显示成 `Connection closed by 198.18.0.96`，看起来像网络故障。
- 结论「未授权」是对的，只是说明会误导人。
- 证据：V3 总结「交给 coordinator」第 2 条，以及 `tmp/2026-10-21-multi-device/v3/b-after-revoke.json`。

**coordinator 读代码看到的原因**（你先确认）：

- `apps/server/src/domain/device-checks.ts` 的 `masters()` 不看授权状态，把所有登记了项目的其他设备都放进 `device.check`。
- `device-access.ts` 的 `access.configure` 只发 `authorized` 的。

**范围**：

1. **先重启共享的 Storybook**（用户同意了）：
   - `process-compose process restart storybook`，确认 Workbench 的故事在 4610 上能打开，截一张图。
   - 原因：它还缓存着已经删掉的原型文件。
2. **只有已授权的主设备才让子设备跑 ssh 和仓库检查**。未授权和撤销中的主设备，都不发给 Dispatcher。
3. **未授权的主设备，在检查清单和访问区里都要说清楚**：显示「未授权」和怎么授权，不出现网络错误。旧的检查结果里，这台主设备残留的 ssh 失败也不再显示成连接失败。
4. **就绪判断不变**：子设备不能选时，原因仍然是「未获授权」（A8）。
5. **先写行为测试再改**。跑 Server 全量和全仓 typecheck。界面的显示有变化的话，在故事里加上这种状态并写断言。
6. **实机**：
   - 先看 Orbit（`dsp_Orbit`）在不在线：`GET /api/devices`，或者看设备页。
   - 在线的话，对它重新检查，确认没有对 A 跑 ssh、详情说得清楚，截一张设备详情。
   - 不在线就在总结里写明没做实机。它不是一直在线的，这是正常的。
   - 不要为了这次测试重新授权：授权后的检查照常进行，由自动测试守着。

**不做**：

- 不改 Dispatcher。确认必须改的话，先回报 coordinator。
- 不碰 B 的配置和服务。

**完成标准**：

- 2–5 有先红后绿的证据。Server 全量、全仓 typecheck 通过；改了 Web 的话，Web 全量也要通过。
- 1、6 有截图。
- 总结写在 `私有归档·2026-10-21-multi-device-k.md`，证据放在 `tmp/2026-10-21-multi-device/k/`。

## 交付物（每项）

- **提交**：代码、测试、对应的模块文档，按「共同约束」拆好提交。
- **总结**：固定路径 `私有归档·2026-10-21-multi-device-<任务>.md`，R 除外。文件名用本工作开始的日期，frontmatter 的 `created` 写实际日期。包括：
  - 实际的提交、实现的范围。
  - 自己做的决定和理由，对本记录或主计划的异议。
  - 命令、测试数量、证据路径。
  - 没有验证的部分。
  - 「交给后面任务的实际接口」。
  - 「交给 coordinator」：要写进共享文件的内容、发现的问题。
  - 资源清理情况。
- **证据**：放在 `tmp/2026-10-21-multi-device/<任务>/`，不要提交 `tmp/`。
- **tab 里最后一条回复**：写提交 hash、总结路径、是否全部完成。不能只说 done。

## 状态（只有 coordinator 编辑）

全部任务签收后，用户 2026-10-22 决定修撤销授权后的检查说明，新加任务 K。

K 签收记录（`2729e12`）：

- 原因和 coordinator 读代码时判断的一致：`DeviceChecks.masters()` 不看授权状态。现在只有已授权的主设备才发给 `device.check`。
- 未授权的主设备，在检查清单里显示「缺失：尚未获得该主设备的访问授权」，并给出授权的办法。旧的 ssh 失败不再显示，访问区里也不再带连接失败的详情。就绪判断没变。
- **测试**：
  - 新增的测试先红（`expected ['main'] to deeply equal []`），后绿；
  - Server 全量 995 项、Web 全量 1478 项通过，全仓 typecheck 通过；
  - Storybook 的未授权场景数据和 Authorize 故事的断言也一起更新了。
- **实机**：
  - Orbit 当时在线，重新检查后响应里没有 `198.18`。coordinator 看了设备详情的截图，清单里「连通主设备 Atlas」显示缺失，说明和处理办法都清楚。
  - 没有重新授权，授权后的检查由自动测试守着。
- **共享的 Storybook** 已重启，4610 返回 200，Workbench 的故事能打开，有截图。
- 执行者跑在 Claude Code 的默认模型（Sonnet 5.5）上。


QF 签收记录（Q 一并签收）：

- **真实联调**：开始时 HEAD 是 `1afd721`，Claude 2.1.300，Codex 0.163.0（gpt-6.1-sol / low）。coordinator 核对了日志：
  - `codex.e2e.test.ts` 5 项全部通过（`real-codex-e2e.log`）；
  - `stack.e2e.test.ts` 10 项全部通过（`real-stack-e2e.log`）；
  - `codex-stack.e2e.test.ts` 1 项通过（`real-codex-stack-e2e.log`）。
  这一轮 C1 的 Plan 里没有再出现「等要求再写」，执行的 Claude 写出了 `hello.txt`。
- **还没在真实运行里走到**：Q1 的数组分支，这一轮 Codex 的工具输出都是字符串。目前只用 Q 的真实样本验证过。Q2 只跑了一轮，模型怎么理解 Plan 的稳定性没有更多样本。
- **`acceptance.md`** 补了一段：Claude Code 2.1.300 和 2.1.306 会把系统提示词写进原生记录（`attachment.systemPrompt` 和 `api-request-shape` 两种行），可以用来逐字核对子设备说明。在 2.1.300 上只确认了系统提示词在记录里，没有逐字核对过子设备说明。
- **没做，coordinator 决定不再补**：
  - 补拍 Q 第 4 步的预览截图：内容已经由 `preview-text.json` 和原生核对证明。
  - 在浏览器 stack 里真实复验 Q1：数组输出在真实运行里不一定出现，修复已经用真实样本验证。
  - 在 `claude-code-behavior.md` 里登记「原生记录带系统提示词」：这只是验收时的取证手段，产品不依赖它。
- **执行者的错误**：QF 有一条回复末尾自己编了一段「监控事件」，说测试已经全过，当时测试还在跑。它在下一条回复里更正了。coordinator 签收只看日志文件。


V（V、V2、V3）签收记录：

- **提交**：
  - `f6f8dee`：dev 的 Server 读不提交的 `tmp/dev-server.env`；
  - `5459749`：重装服务时等 `bootout` 真正完成再 `bootstrap`；
  - `eeffccd`：配对页在旧码对应的设备离线时，也能认出新连上的设备；
  - 文档和总结：`51cdf86`、`da1c91e`。
- **两个产品缺陷**都是在真机上发现的，都先写了复现测试再修：
  - 重装服务时，旧进程还没退出就注册新服务，得到错误 5，B 的服务因此停了；
  - 配对弹框被上一个码对应的离线设备挡住，新设备连上了也显示「等它连上」。
- **A1–A18 总表**在 `私有归档·2026-10-21-multi-device-v3.md`：
  - A1–A7、A10–A16、A18 通过；
  - A17 在执行的范围内通过；
  - A8、A9 部分通过，实机一栏本来就不强求。
- **coordinator 抽查**：
  - A6：除了 brief 列的，`..` 跳出项目、推其他前缀或 tag、删分支也都被拒。
  - A11：在 B 的 Claude Code 2.1.306 原生记录的系统提示词里，子设备说明逐字可查。
  - A16：完整走了 4426 → 下载、校验、替换 → 非零退出 → launchd 拉起 → `Continue.`，会话做完。
  - 收尾：`authorized_keys` 和备份逐字节一致。
- **没做**：
  - A14 和 `/usage` 的对照：执行者不能在命令行起 claude，交给用户。
  - 可选的 Codex 压缩测试：Codex 额度不够，B 的 Codex 也是同一个账号。
- **交给用户决定**：
  1. 撤销授权后，B 的检查仍然去连已经删掉的主设备别名，详情里显示成网络错误。结论（未授权）是对的。
  2. 闸门只管 Vibench 自己的密钥：子设备用户自己的 SSH 密钥或复用连接如果本来就能登录主设备，Agent 也能用。这一点已经写进 `multi-device.md`。
  3. tailscale 的 4620 转发和公开地址是否保留。A 的 SSH 地址保留着。


QF 第一部分审阅记录（`0d1522d`）：

- **Q1**：解析器按顺序拼接文本块数组；空数组、图片块、缺 `text` 的块、非字符串的 `text`、对象和缺失仍然失败。
  - 回归测试用的是 Q 的真实样本：修复前 1 项失败、39 项通过，修复后 40 项全部通过。
  - 对 Q 的归档离线重新核对：浏览器 stack 的 Codex 30 项、Claude 97 项，自动联调的 Codex 54 项，全部通过。
  - `apps/e2e` 89 项通过、35 项跳过，全仓 typecheck 通过。
- **Q2**：「先不要写文件」那句话是场景自己写在 Issue 描述里的，Codex 把它抄进了 Plan。
  - QF 删掉了这句，并在执行前新加一个断言：产物文件那时还不存在。执行后要求文件生成的断言没有放松。
  - 绿的证据要等真实联调。
- **QF 自己定的，coordinator 接受**：
  - C5 的描述里同样的一句也删了，超出了 brief 的范围。Q 那一轮 C5 的 Plan 里已经出现过这句，机制相同；Codex 额度不多，不想再为同一个原因失败一次。
  - C4 的 "do not implement" 没改，写进了 QF 总结的「交给 coordinator」。
- **格式**：cc-format 钩子把三个文件整体重排了，提交的 diff 约 770 行，实际改动约 140 行（`tmp/2026-10-21-multi-device/qf/semantic.diff`）。这个钩子是用户设的，coordinator 接受，不要求还原。


审阅基线：`2729e12`。全部任务已签收，执行者的 tab 都已关闭（用户 2026-10-22 同意）。

W2 签收记录：

- `49fc494`，54 个文件：`apps/web`、`kb/docs/storybook.md` 和总结。W2 原来的范围和后加的 H 四项都在里面。
- **测试**：
  - 逻辑测试先红后绿：W2 原范围一个文件无法导入、另有 11 项失败；H 的四项 11 项失败。
  - Web 全量 1476 项：逻辑 748 项、故事 728 项。全仓 typecheck 通过。
- **截图**：手机、桌面、Workbench 宽屏，浅色和深色，共 52 张。coordinator 抽看了两张：
  - 设备选择器：子设备不就绪时不能选，并列出原因；
  - Workbench：交付显示分支和提交，会话标明运行在哪台设备上，「子设备说明」可以展开。
- **W2 自己定的，coordinator 接受**：
  - `master_dirty` 的确认放在按钮原地，不用模态框。
  - 只有换了设备时，执行 Plan 才带 `deviceId`。
  - 「正在从主设备获取代码」只在草稿启动和执行 Plan 时显示，重试时不显示。
  - 只有主设备时不显示设备选择，单台 Mac 时界面和原来一样（A18）。
  - 设备离线时直接显示「离线」。
- **H 的四项都已接上**：
  - 「已连接」按配对码的 id 判断；
  - 升级未完成按 `autoUpdate` 分三种提示；
  - SSH 地址只预填 Server 给的建议值；
  - 保护状态的检查时间不再单独注明。
- **W2 交出的问题**：
  - 看板拖动遇到 `master_dirty` 时只能失败，coordinator 登记为 KI-86。
  - 共享的 Storybook（4610）还缓存着已经删掉的原型，Workbench 的故事在 4610 上打不开。这是上一轮就遗留的问题，用户之前决定不重启它，这次只是告诉用户。
- **没做**：dev 上的走查。dev 只有一台设备，设备选择器不会出现。

S 签收记录：

- 提交：`18845b5`（第一次按旧的门槛交回）、`45fd2ba`（e2e 原生记录解析器的修复，加上最终总结）。
- **环境**：隔离的 `pnpm stack`，开了 Codex。A 是 stack 的 Dispatcher，B 是另一个编译后的 Dispatcher，用临时 HOME。
  - B 是用真实的配对码配对的，没有退回共享密钥。为此 S 给本次 stack 的 Server 加了 `VIBENCH_PUBLIC_URL`，没有改产品代码。
  - B 用的是 Codex（`gpt-6.1-sol`，effort low）。临时 HOME 下即使设置了 `CLAUDE_CONFIG_DIR`，Claude 仍显示未登录，所以 **Claude 的子设备链路没有验证**，留给 V。
- **直接启动 Issue**：
  1. A 有未提交的改动时，先得到 `master_dirty`；确认后才继续。
  2. 真实 ssh clone，origin 与预期一致。
  3. Agent 依次 fetch、建任务分支、用说明里的 rsync 拷 `.env`、提交、推回。
  4. `delivery` 的 SHA 等于 A 上分支的 SHA。
- **跨设备执行 Plan**：
  1. A 上用 Codex 的 plan mode 产出 Plan。
  2. B 的目标路径被占用时，执行返回非 2xx 的 `path_occupied`。A 的规划会话仍在等审阅，草稿保留，也没有新增执行会话。
  3. 解除占用后再执行：B 收到的第一条消息逐字等于 `Implement the following plan:` 加 Plan 原文，不带会话记录那一句。
  4. 交付的 SHA 一致。
- **原生记录**：
  - B 的子设备说明（1920 字和 1914 字）在 developer 消息里，与 Server 保存的完全一致，不在用户消息里。
  - A 的工作目录前后 `git status` 一致，只多出 `vibench/<id>` 分支。
- **撤销**：撤销授权后，B 原来的密钥被拒（Permission denied）。`authorized_keys` 的 SHA-256 前后一致；coordinator 另外核对过，里面没有 `vibench:` 标记。新建的 `~/.vibench/bin` 和 `~/.vibench/ssh-gate` 已删除，`~/.vibench/dispatcher` 没动。
- **修复**：e2e 的 Codex 原生记录解析器没有认出 `agents_md.instructions`。含 AGENTS.md 的仓库会出现这种上下文，解析器因此拒绝了整份记录。S 先写复现测试，再只把这一种加进白名单。e2e 81 项通过，全仓 typecheck 通过。生产代码没有缺陷。
- **没做，留给 V**：Claude 的子设备链路、两台物理机、launchd、不同账号、上下文压缩后说明是否还在。

H 签收记录：

- 提交：`67721f8`（协议：hello 加了可选的 `hostname`）、`dcd76a0`（HTTP：`PairingCode`、`PairingStatus`，以及 `Device.autoUpdate?`、`Device.sshTargetSuggestion?`）、`cb3c64e`（实现）、`9bc1621`。
- **测试**：
  - 先红后绿：协议 3 项、Server 4 项、Dispatcher 1 项。
  - 全量：Server 994 项、Dispatcher 336 项、HTTP 23 项、协议 131 项。全仓 typecheck 通过，包括 W2 当时的半成品。
- **新迁移** `20261021120944_stiff_jasper_sitwell`：只加了 `devices.hostname` 一列。先对 dev 库的拷贝演练过，dev 已执行，有备份。
- **dev 上只读核对**（重启 Dispatcher 之后）：
  - `sshTargetSuggestion = alice@Atlas.local`，`autoUpdate = false`；
  - 保护状态这一项的 `checkedAt` 和其他检查项是同一个时间，变化时间放在 detail 里。
- **H 自己定的，coordinator 接受**：
  - 主机名用 `os.hostname()`：本机得到 `Atlas.local`，和 `LocalHostName` 加 `.local` 一样，而且不用起子进程。
  - `autoUpdate = false` 的设备版本不一致时，直接显示「升级未完成」，不显示「升级中」。
  - 配对码过期之后仍然能查到它对应哪台设备。
- **已告诉 W2** 要接上的四项：配对状态的接口、按 `autoUpdate` 区分的提示、SSH 地址的建议值、保护状态的检查时间。

W1 签收记录：

- `5273097`，34 个文件，只改了 `apps/web`，加上 `kb/docs/storybook.md` 和总结。
- **测试**：
  - 逻辑测试先红后绿：2 项失败，另有一个文件无法导入；
  - Web 全量 1388 项：逻辑 715 项、故事 673 项；
  - 全仓 typecheck 通过。
- **截图**：28 个故事，手机和桌面两种宽度、浅色和深色，共 56 张，另有 dev 真实数据 4 张。coordinator 抽看了主设备详情（桌面浅色）和检查清单逐项失败（手机浅色），与 PRD 一致：修复命令可以复制，授权的状态和连通的状态分开显示，主设备不能移除并说明了原因。
- **W1 自己定的，coordinator 接受**：
  - 移除不用红色；
  - Claude 保护暂停显示为 caution；
  - 修复办法含中文的当作说明，不含中文的当作可以复制的命令；
  - 通过的检查项只显示原始输出的第一行；
  - 清单上方写一次公共的检查时间；
  - SSH 地址的建议值从项目路径里推出用户名。
- **W1 交出的缺口**交给 H：
  - 配对码没有对应设备 id 的接口，「已连接」靠猜；
  - `Device` 没有 `autoUpdate`；
  - `Device` 没有用户名，算不出 SSH 地址的建议值；
  - 保护状态检查项的 `checkedAt` 实际是 `changedAt`；
  - `PairingCode` 不在 `packages/http` 里。
- **截图前没有确认 context**：`agent-inspect-session.sh` 拿不到 context 占用，W1 在不知道有没有超过 40% 的情况下做了截图。

E 签收记录：

- 提交：`d3462c3`（HTTP，只加了可选字段）、`8194c32`（实现、测试和文档）。
- **测试**：
  - 新增 15 项，先红 9 项，补边界时又先红 1 项；
  - Server 990 项；全仓 `pnpm test` 共 2968 项通过（另有 57 项跳过）；全仓 typecheck 通过。
- **E 自己定的，coordinator 接受**：
  - 目标设备默认跟规划会话一致，不取 Issue 的默认设备。
  - 预检和准备完成之后，再查一次版本和规划会话，然后才 `markExecuted` 并停止规划会话。
  - 准备失败返回非 2xx，和执行会话建立之后的 `startError` 分开。
  - 补上了普通回合结束时的 `idleSince`。原来只在后台任务清空时才有，交付探测会漏掉。
  - 交付探测按 Issue 串行执行；查询失败或主设备离线时保留上一次的结果。
- **dev 事故**：新文件还没写好，import 就先触发了自动重载，dev 的 Server 停了一次，E 恢复了。
- **coordinator 已更新根 AGENTS.md**：「用户写的内容原样发送」补了两点：
  - 跨设备执行时不带规划会话记录那一句；
  - 子设备说明以系统说明的形式追加。

D 返工签收（D 一并签收）：

- `d9e1da1`：clone 的临时目录改名为 `.vibench-clone-<pid>-<随机>`。每次 prepare 开始时，只清理 pid 已经不在（ESRCH）的目录；pid 还活着、没有权限探测或者 pid 被复用的，一律保留。目标路径、普通文件、软链和其他目录都不动。
- **测试**：
  - 先红 2 项，后绿 9 项；
  - Dispatcher 全量 336 项（另有 22 项跳过）；
  - 全仓 typecheck 通过，W1 的半成品这次没有挡住。
- **实际运行**：编译后的二进制在隔离环境里验证过：死 pid 的残留被清掉，活 pid 的残留和目标目录都保留。

D 审阅记录：

- 提交：`951f8e7`（协议）、`273c5fe`（HTTP，只加了可选字段和新类型）、`235d24f`（实现、测试和文档）。没有碰 `apps/web`。
- **测试**：
  - 协议 130 项、HTTP 22 项、Server 975 项（新增 22 项）、Dispatcher 332 项（另有 22 项跳过）。各包的 typecheck 都通过。
  - 全仓 typecheck 被 W1 还没建好的页面文件挡住了，D 没有去改它们。
- **实际运行**：编译后的二进制在临时 HOME 里真实执行了 status、clone、复用和 `path_occupied`。clone 的远程传输换成了本地仓库，不是 ssh。
- **D 自己定的，coordinator 接受**：
  - 准备之后再查一次就绪，防止准备期间授权被撤销。
  - 没有上报 HOME 的设备，直接拒绝，不猜它的 HOME。
  - 目录占用的判断包括：普通文件、非仓库、别的 origin、仓库里的子目录、软链。
  - Dispatcher 的超时（590 秒）比 Server 的 600 秒短，给取消和回执留时间。
  - `project.status` 在空仓库、分支不存在时返回 null，E 可以直接用。
  - Codex 只在 `thread/start` 时传说明，照「决定」执行。
- **没做**：
  - 本机模拟子设备，因为 context 已经 65%，改由 S 做（见「决定」）。
  - 强杀后残留的 `.vibench-clone-*`，交回 D 返工（见「决定」）。

G 签收记录：

- 提交：`c39f880`（HTTP）、`d7fa814`（实现、测试和文档）。
- **测试**：
  - Server 先红 3 项：旧的 hello 拿到的是 4400，旧 hello 身份不符时没有走 4401，`install.sh` 是 404。
  - 全量：Server 953 项、Dispatcher 325 项（另有 22 项跳过）、Web 1301 项、协议 125 项、HTTP 22 项、部署 23 项、e2e 默认 79 项。全仓 typecheck 通过。
- **实际运行**：
  - 在临时 HOME 里，用假的 launchctl，经真实的 `/dispatcher/install.sh` 安装了两次：只登记了一台设备，配置的权限是 600，plist 通过了 `plutil -lint`。
  - 安装后的二进制连上一个协议版本是 8 的测试 Server，收到 4426 后下载新产物，替换了自己，然后以退出码 1 退出。
  - 校验和不对时，原来的二进制保留不动，也不会配对。
- **G 自己定的，coordinator 接受**：
  - 4426 的原因格式是 `server speaks protocol version <n>`。
  - 写升级记录之前，先校验凭据和 id；旧版本的 hello 不能用来登记新设备。
  - 重复被拒不会延长升级窗口。
  - plist 内容变了就先 bootout 再 bootstrap，因为只做 kickstart 不会重新读 PATH。
  - 下载之前先写退避标记。
  - 没有改 `process-compose.yaml`。
- **dev 事故**：shell 模板里的 `${#expected}` 被 TypeScript 当成插值，dev 的 Server 停了一次，G 恢复了。
- **没做，留给 V**：真实的 launchd、真实 Agent 升级后的恢复、浏览器走查。
- **coordinator 已更新根 AGENTS.md**：
  - Documentation 加了 `kb/docs/multi-device.md` 的索引；
  - Dispatcher 那一行补了 `pair`、`service install`、`ssh-gate`。

F 签收记录：

- 提交：`0bff29e`（HTTP）、`783974d`（实现、测试和文档）。
- **测试**：
  - 先红 5 项；补边界时又先红 1 项（空窗口应该被忽略）。
  - Server 全量 950 项通过，全仓 typecheck 通过。
  - 原有的 `sessions.rateLimit` 和 KI-84 测试没有改，照样通过。
- **两份真实样本**：Claude 的 0.23 和 0.35 解析为 23% 和 35%；Codex 的解析为 `codex:10080` 29%。
- **dev 库的只读重放**：先用 backup API 拷出一份，在拷贝上重放了 153 条事件、240 个窗口，百分比都在合理范围内。
- **F 自己定的，coordinator 接受**：
  - Claude 的解析合成一个 `parseQuota`。`sessions.rateLimit` 仍然是顶层的 utilization 优先，设备额度则以 `unifiedWindows` 优先，代码注释和文档都写明了这个差别。
  - 某个字段不可用时，不覆盖旧值；某个窗口没出现时，不清掉旧的窗口。
  - 账号键用观测当时的 `account.label`，未知时为空串。换账号时只是隐藏旧数据，切回原来的账号还能看到。
  - 过期在读取时判断（`now >= resetsAt`），保留旧的百分比，不推断成满额。
  - HTTP 的 `quota` 是可选字段，Web 的 fixture 没有改。
- **交给 W1**：
  - 每个窗口的结构是 `{ window, status, usedPercent, resetsAt, observedAt, expired, exhausted }`。
  - 采集时间用每个窗口的 `observedAt`，不要用 Agent 的 `checkedAt`。
  - 只有 `exhausted` 为真时才显示「已达上限」。

C2 签收记录（C 一并签收）：

- `8d7d26d`：只改了 `apps/dispatcher/AGENTS.md` 和总结；产品代码没有问题，没有修改。
- **真实 sshd 测试**：本机 127.0.0.1:22，用编译后的二进制，26 次命令，15 次成功、11 次按预期拒绝。拒绝时都核对了具体原因，没有把连接失败当成闸门拒绝。
  - ping 通，`ls` 被拒；
  - clone、fetch、推 `vibench/x` 成功；
  - 推 main、非快进推送、删除分支被拒；
  - 两种 rsync 用 `-avz` 读允许目录里的文件成功；
  - 读 `~/.ssh`、软链跳出、写方向被拒；
  - 撤销授权后 clone 失败。
- **严格的 known_hosts**：握手用的是 ed25519 主机公钥，和授权时收集的一致。
- **强制命令下的环境**：sshd 经过用户的登录 shell，所以本机的 PATH 里有 Homebrew。这依赖各台机器的 shell 配置，产品代码仍然用绝对路径。
- **TCC**：放在 `~/Documents` 下的临时仓库能被 clone，本机没有被拦。其他 Mac 不一定。
- **清理**：`authorized_keys` 前后的 SHA-256 一致。coordinator 另外核对过，里面没有 `vibench:test` 标记，权限是 600。临时的密钥、配置和仓库都已删除。

C 审阅记录：

- 提交：`63b7e2f`（协议）、`676f678`（HTTP）、`5500c4c`（实现）、`5fc4f7d`（补记 dev 重连）。
- **测试**：
  - 全量：协议 125 项、Server 942 项、Dispatcher 317 项（另有 22 项跳过）。全仓 typecheck 通过。
  - 先红后绿有日志，其中包括空仓库和 rsync 未知组合两条追加的规则。
  - 编译后的二进制用本地管道代替 ssh：git 和两种 rsync 该放行的放行，该拒绝的拒绝。
- **没做**：真实 sshd 测试。C 准备真实验收时 context 已经 53%，按共同约束停下来交回 coordinator，改由 C2 做。
- **C 自己定的，coordinator 接受**：
  - Server 把授权、撤销、移除和重连修复串行执行。
  - 发送授权命令之前，先持久化一条「待撤销」的意图；只有收到成功回执，才改成 authorized。
  - 主机身份固定在授权记录里；改变要靠撤销后重新授权。
  - 地址改变时，先删掉旧的 `master:*` 检查结果。
  - rsync 只认 R 抓到的 8 种选项序列（`-a`、`-av`、`-avz`、`-r` 各两种客户端），其余一律拒绝。
  - git 推送另外强制 `receive.denyCurrentBranch=refuse`，防止主设备仓库配置了 `updateInstead` 时，推送改到它的工作目录。
  - 空仓库的 `ls-remote` 算可读。
- **dev 事故**：import 路径写错，dev 的 Server 停了一次，C 用 `process-compose process start server` 恢复。共同约束已经有这一条。

B 签收记录：

- 提交：`4e9eb8a`（协议）、`cf83ca0`（HTTP）、`7045578`（实现，29 个文件）、`927a853`（补记 dev 的取证）。
- **测试**：
  - 先红后绿：协议 4 项、Server 4 项、Dispatcher 13 项。
  - 全量：协议 117 项、Server 934 项、Dispatcher 287 项（另有 22 项跳过）。全仓 typecheck 通过。
  - Server 有 7 个旧测试断言了命令序列，因为新增了自动的 `device.check` 而改了断言，被测会话命令的先后顺序断言没有削弱。
- **实际运行**：
  - 编译后的二进制在临时 HOME 和假 PATH 下逐项得到 missing、fail、pass。
  - dev 的 Dispatcher 重启后，接口返回本机真实的清单：除 `remote_login` 为 na（只有一台设备）外全部通过。
  - 两个 Agent 都带回了账号：Claude 是 `i***@…`，套餐 Claude Pro；Codex 是 `n***@…`，套餐 prolite。
- **B 自己定的，coordinator 接受**：
  - 自动检查在 welcome 发出之后开始。同一台设备并发的重查合并成一次；新的 hello 会让在途的检查作废。
  - `GET` 详情只读快照，`POST check` 才真的去检查。检查失败时保留旧的快照。
  - `Device.readiness` 只是列表用的摘要；D 必须调用项目级的 `readiness`。
  - 还没有检查报告的旧单设备，不会只因为缺报告而拦下 Claude。
- **dev 事故**：B 写了 Node 类型剥离不支持的构造器参数属性，dev 的 Server 因此停掉。B 修好后用 `process-compose process start server` 恢复了。共同约束里已经补上这一条。
- **没做**：浏览器走查，放到 V。

A 签收记录：

- 提交：`d7a4175`、`3c1a43e`、`9cb9d28`（协议、HTTP，各自单独提交）、`c59a291`（实现，30 个文件）、`43bab8e`（补记 dev 重连的证据）。
- **测试**：
  - 先红后绿：协议 3 项、Server 5 项。Dispatcher 先红时新模块还不存在。
  - 全量：协议 111 项、Server 929 项、Dispatcher 282 项（另有 22 项跳过）。全仓 typecheck 通过。
- **实际运行**：
  - 编译后的二进制在临时 HOME 里连真实 Server 跑了 `pair`，两次只登记一次；然后启动，生成了密钥，以新 id 上线。
  - 迁移先对 dev 库的拷贝演练过，dev 已执行，备份在 `apps/server/data/dev.sqlite.bak-20261021T101000Z-…`。
  - dev 的 Dispatcher 重启后以共享密钥照常上线；原来那条运行中的会话先报 lost，再自动恢复到 running。
- **A 自己定的，coordinator 接受**：
  - 共享密钥不能冒用已经配对的设备 id。
  - 失败计数按 TCP 对端的 IP，不信任 `X-Forwarded-For`。
  - `pair` 遇到别的 Server 或不完整的配置时拒绝覆盖。已移除的设备要先删掉旧配置，才能重新配对。G 写进 `multi-device.md`。
  - `sshTarget` 暂不支持 IPv6 字面量。
  - 创建配对码时指定的名字优先，之后的 hello 不会覆盖它。
- **事故**：A 收尾时 amend 到了 coordinator 的 `acdfdad` 上，生成了 `c460531`，又用 `git update-ref` 把 master 退回 `acdfdad`。coordinator 核对过 reflog，`acdfdad` 原样还在，历史没有丢。共同约束里已经补了「不改写已有的提交」。
- **没做**：浏览器里的真实 Claude 走查。A 的完成标准里没有这一项，合并前的走查放到 V 统一做。

R 签收记录：

- `141e2a0`，只有笔记 `kb/notes/2026-10-21-multi-device-spike.md`。脚本和原始输出在 `tmp/2026-10-21-multi-device/r/`。
- **Codex**：
  - 0.163.0 的 `thread/start` 和 `thread/resume` 都有 `developerInstructions`。
  - start 时传的说明有效，跨进程恢复后还在。
  - 恢复时传的新说明没有生效，用替换暗号的对照实验确认过。处理方式见「决定」。
  - `account/read` 返回 `account.email` 和 `account.planType`。真实的套餐值是 `prolite`，不要硬编码套餐列表。
- **Claude**：
  - 已登录时 `accountInfo()` 返回 `email`、`organization`、`subscriptionType`（`Claude Pro`）。
  - 未登录时只有 `{ tokenSource: 'none', apiProvider }`，三个字段都缺失。
  - dev 库最近的 utilization 是 0.12–0.16，在 0 到 1 之间。
- **rsync**：
  - 已永久安装 Homebrew 的 rsync 3.5.1，现在 PATH 里的 `rsync` 是 3.x。
  - 两种客户端各抓了 13 种写法的参数样本。
  - 四种客户端和服务端的组合，`-a` 和 `-avz` 共 8 次真实传输全部成功。
  - 路径带空格时两种客户端的转义方式不同。处理方式见「决定」。
- **sshd**：OpenSSH 10.3p1；没有 `AllowUsers`、`ForceCommand`、`Match`；编译时的 PATH 不含 Homebrew；主机公钥普通用户可读。
- **未验证**：
  - 同一时刻的 `/usage` 对照；
  - 真实受限 ssh，交给 C；
  - Codex 上下文压缩后说明是否保留。

| 任务 | 状态 | Agent / tab | 结果提交 | 监视器 |
|---|---|---|---|---|
| R | 已签收 | mdev-r-spike / Astra / w1B:t5H (w1B:p79) | 141e2a0 | bz0y9eoyk 已结束（settled: idle） |
| A | 已签收 | mdev-a-identity / Astra / w1B:t5J (w1B:p7A) | d7a4175、3c1a43e、9cb9d28、c59a291、43bab8e | bufz2t2ph 已结束（settled: done） |
| B | 已签收 | mdev-b-checks / Astra / w1B:t5M (w1B:p7C) | 4e9eb8a、cf83ca0、7045578、927a853 | bhtr5jymt 已结束（settled: done） |
| C | 已签收（含 C2） | mdev-c-access / Astra / w1B:t5N (w1B:p7D) | 63b7e2f、676f678、5500c4c、5fc4f7d | bicvtyx3v 已结束（settled: done） |
| C2 | 已签收 | mdev-c2-realssh / Astra / w1B:t5P (w1B:p7E) | 8d7d26d | bxzttdt3r 已结束（settled: done） |
| F | 已签收 | mdev-f-quota / Astra / w1B:t5Q (w1B:p7F) | 0bff29e、783974d | bx9707rrw 已结束（settled: done） |
| G | 已签收 | mdev-g-install / Astra / w1B:t5R (w1B:p7G) | c39f880、d7fa814 | bzen3tu5w 已结束（settled: done） |
| D | 已签收（模拟验收归 S） | mdev-d-subdevice / Astra / w1B:t5S (w1B:p7H) | 951f8e7、273c5fe、235d24f、d9e1da1 | bw2sszqzb、bo4d1xuns 都已结束 |
| E | 已签收（模拟验收归 S） | mdev-e-plan / Astra / w1B:t5V (w1B:p7K) | d3462c3、8194c32 | be80g4uks 已结束（settled: done） |
| W1 | 已签收 | mdev-w1-devices / Claude Code / w1B:t5T (w1B:p7J) | 5273097 | b7zbzmfw3 已结束（settled: done） |
| H | 已签收 | mdev-h-gaps / Astra / w1B:t5W (w1B:p7M) | 67721f8、dcd76a0、cb3c64e、9bc1621 | b27toho06 已结束（settled: done） |
| W2 | 已签收 | mdev-w2-select / Claude Code / w1B:t5X (w1B:p7N) | 49fc494 | brsllvm3g 已结束（settled: done） |
| S | 已签收 | mdev-s-simulate / Astra / w1B:t5Y (w1B:p7P) | 18845b5、45fd2ba | bmnovg7st、bvm41cafl 都已结束 |
| V | 已签收（随 V3） | mdev-v-accept / Astra / w1B:t5Z (w1B:p7R) | f6f8dee、51cdf86、5459749 | bl0exap4o 已结束；第二轮 b435bo2qi |
| V2 | 已签收（随 V3） | mdev-v2-accept / Astra / w1B:t61 (w1B:p7T) | eeffccd | b3clo8971 已结束（settled: done） |
| V3 | 已签收（V、V2、V3 一并签收；`/usage` 对照等用户） | mdev-v3-accept / Claude Code / w1B:t62 (w1B:p7V) | da1c91e | b8kpr4qb9 已结束（settled） |
| Q | 已签收（随 QF） | mdev-q-walkthrough / Astra / w1B:t50 (w1B:p7S) | 1779f5c | ba1yhp5b6、b0nms5tnf 都已结束 |
| K | 已签收 | mdev-k-unauth-check / Claude Code / w1B:t64 (w1B:p7X) | 2729e12 | bwxw31ndy 已结束（settled） |
| QF | 已签收（Q 一并签收） | mdev-qf-e2efix / Claude Code / w1B:t63 (w1B:p7W) | 0d1522d、f3c685e | bibxxcqwz、b6l3g955f 都已结束 |
