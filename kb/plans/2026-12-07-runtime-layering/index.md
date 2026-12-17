---
created: 2026-12-07
tags:
  - architecture
  - dispatcher
  - sessions
  - bun
  - push
  - coordinator
---

# 会话包搬到设备侧，产品只用 Bun 运行，Coordinator 的开发同时继续

## 接手须知（2026-12-07 写，12-08 rl-p5-talk 更新；协调者开工先读这一节）

**范围**（用户 2026-12-07 定）：由一个协调者把重构线一直做完，即第 5、6 期，加上第 5 期的前置项「Coordinator 的附件与 Artifact」。Coordinator 线其余的工作停着，不在范围内。第 2 期的手机实测由用户自己量。做到哪一步看「实施步骤」的勾选，做完一步就更新这一节。

**现在的状态**（2026-12-09）：第 1、3、4 期做完；第 2 期只差手机实测和精确推送的结论。附件与 Artifact 已发布；第 5 期 spec 签收，2026-12-09 开始实现（步骤 1、2、3）。live 和托管 Web 是 `d511a60c`（0.33.1-local.202612081638，API 92、协议 25、迁移 77）。直接在 master 上做。**用户从 2026-12-07 起停用 live 上的功能，全力推进这条线**。

**要用户定的都已定（rl-p5-talk，2026-12-07 到 12-08，记录在 `私有归档·2026-12-07-rl-p5-talk.md`）**。开工不用再问；各项写在用到的地方：

| 事 | 结论 | 在哪 |
|---|---|---|
| 设备侧的业务名字 | `issueId` 第 5 期改名 `scope`；`project.*` 第 6 期改名 `repo.*`；不留例外 | [第 5 期](sessions-on-device.md)「要用户定的」1 |
| 9b 的范围 | 只做「对 Router 说的话带附件」，直通那一半挪到直通那一批；Coordinator 输入框加上传 | [桌面交互](../coordinator/coordinator-interactions.md)「附件（9b）」开头 |
| Artifact 初稿 | 本稿定的 6 处照做；D300（advisor 的 plan 交成 Artifact）、答题材料并进这一批 | [Artifact](../coordinator/artifacts.md)「风险与待定」 |
| Artifact 的界面 | plan 由 Fable 写好（`artifacts-ui.md`），实现交 Claude（12-08 分工）；按核心需求从简，不停下来等用户看 | [Artifact](../coordinator/artifacts.md) 开头 |
| 附件与 Artifact 发布 | 合入后单独发一次，不用问 | 实施步骤 |
| 设备库持久性 | `synchronous = FULL` | 第 5 期「要用户定的」2 |
| 原生消息 | 只留设备，30 天，不压缩，Server 不存 | 第 5 期问题 4 |
| 上线时已有的 Coordinator | 时间线搬进副本表只读，开着的结束、可重开 | 第 5 期问题 10、验收 8 |
| Server 不在时 Agent | 改前改后各实测一次，不比现在差；不好的记 known issue | 第 5 期问题 11 |
| 第 5 期其余问题 | rl-p5-talk 定方向，Fable 和审阅可改，用户看得到的行为变了才问 | 第 5 期「这一期必须回答的设计问题」开头的表 |
| 第 6 期原则 | 升级前的旧会话只读，不下发、不迁移（2026-12-09 用户定，推翻原来的「历史按需下发恢复」）；`session_events` 备份后删；6B、6C 合成一批，不按 Issue 分流，整期发一次 | [第 6 期](issue-on-sessions.md)「动手前要回答的」末尾 |
| 第 4 期跑够久 | 五项检查，协调者自己核对 | 「各期之间的依赖」 |
| 第 6 期门槛 | 不另设，第 5 期 stack 上验收完、发 live 验过就开 | 「各期之间的依赖」 |
| 总验收第 10 条 | 不适用 | 验收标准 |
| 授权、分工、交接 | 见下面两节 | |

**下一步，按顺序**

1. 两件可以同时做：
   - **附件与 Artifact**，并成一批：先让 Neon 审 Artifact 的 Tech Design 初稿和 9b 收窄后的范围，再实现。动手前照 Artifact「没有实测的」第一条，先测 claude、codex 对等几秒的 MCP 调用会不会超时、重发。后端在前，Web 在最后：输入框上传照 Issue 的样子做，Artifact 的界面按需求写 plan 再由 Claude 做。合入后单独发 live 和托管 Web，并做「各期之间的依赖」里第 4 期检查项的第 4 项冒烟。
   - **第 5 期 spec 补全和独立审阅**（Fable 补，Neon 审；只读代码和 `experiments/`）。从「这一期必须回答的设计问题」开头的方向表出发，写出数据、接口、逻辑变动和实施步骤；问题 11 的「改前先量」放在这里做。协议那部分照附件与 Artifact 实际合入的样子定。
2. 第 5 期实现开工前：附件与 Artifact 已合入并发布，spec 审过，第 4 期的五项检查都成立（「各期之间的依赖」）。对一遍「两条线并行时的规则」。根 `AGENTS.md` 已超过 17 KB，往里加第 5 期的内容之前先精简，协调者自己做。
3. 第 5 期实现、在 `pnpm stack` 上验收、发布到 live 验过，就开第 6 期。
4. 第 6 期：先按 [issue-on-sessions](issue-on-sessions.md) 末尾的原则答完六个问题、补全 spec、审阅，再按 spec 的步骤实现（2026-12-09 砍项后：6A 会话包补能力、6BC 新路加删旧路，约 27 步，整期合入后发布一次，不再分流）。工作量大的话可以把第 6 期独立成一份 plan，协调者自己定。
5. 收尾照 PRD 的验收标准逐条过（第 10 条已认为不适用）。

**只能到时候问用户的**（别的都不用问）：

- **改动会让用户看到的行为变了**：补第 5、6 期 spec 时，Fable 或审阅要改上面已定的方向，并且改动会让用户看到的行为和已定的不同（比如时间线、恢复方式、能不能排查），停下来问。只改内部做法的，不问。
- **第 6 期分类时发现保不住的行为**：「必须保持不变的行为」里某一项在新结构下做不到或代价很大。到时候才知道。
- **第 2 期手机实测、精确推送做不做**：用户自己量，不挡这条线；精确推送要做的话属于 Coordinator 线。

**发布与环境**

- **长期授权（用户 2026-12-07 给，rl-p5-talk，到这条线做完为止）**：下面九类操作都不用再问用户，比根 `AGENTS.md`「会结束会话的操作先问」「改 live 的数据先经同意」「VPS 改动先确认」和 node 的规则优先。用户原话：「每一个全部都授权，包括五六七八也不需要每次问。都给长期授权，因为我们现在已经停了在 live 上的功能使用，全力推进我们这次重构和开发。」
  1. 发布 live 和托管 Web（`deploy_all.sh` 和 `deployment.md` 的托管发布）；
  2. 回滚（`vibench rollback`、托管 Web 回上一版）；
  3. push master；
  4. node 上只读地查（版本、日志、自升级）；
  5. node 上改东西（手动升级、重装、重启服务）；
  6. 发布以外停、重启 live 的 Dispatcher；
  7. 改 live 的数据（直接写库、`stop-session`、导入等）；
  8. VPS 上发布以外的改动（中转、服务器配置、外部 deploy 仓库）；
  9. 花额度对着真实 claude 走查、跑 `sessions-real.ts`。

  授权免的是「先问」，不免做法。照旧要守的：
  - 发布前合入的那一批已经过了独立审阅（没有阻断项）和测试，改了会话的那期在 `pnpm stack` 上走查过；发布前 live 有会话在回合中就等它结束，最多 30 分钟；发完照 `deployment.md` 验，在实施步骤里记版本号；验不过先回滚，再报告。
  - push 不 force，不推别的分支。
  - 直接写 live 的库之前先 `VACUUM INTO` 备份；不删 `~/.vibench` 里的文件，不读密钥和主机身份；live 的 `dispatcher.claude_proxy` 不清、不改成 `none`。
  - node 的 `authorized_keys` 先备份再动；不在 node 上装卸与 Vibench 无关的工具、不改它的代理（`kb/docs/multi-device.md`「现有的机器」）。VPS 的改动在外部 deploy 仓库里做（`deployment.md`）。
  - 真实走查用 Sonnet；同一件事走查失败三轮就停下来报告。
  - 每做了一次 5–8 类的操作，在当期的 session 记录里写清做了什么、为什么。
- 发布会结束 live 上的会话，由设备恢复（第 4 期发布时验过）。live 上的功能用户现在停用了，打断不用顾虑。
- master 就是发布源（`deploy_all.sh` 发 HEAD），每一批合入时要处于可发布的状态。发布前 `umask 022`（KI-135）。`--ref` 的限制见 `kb/docs/deployment.md`「一次发布全部」。
- 第 5 期升协议版本发布时，node（现在 0.32.3）应当会自升级（推测），顺带验第 4 期验收标准 9 的第一项。其余两项见 `kb/next-up.md`。
- 对着真实 claude 做要持续一阵子的任务时，前台 `sleep 30` 及以上会被 Claude Code 拒绝，做法见 `kb/docs/verification-steps.md`。

**共用工作区**

- 几个 agent 共用一个 index：提交一律带路径。`kb/docs/coordinator/ideas.md` 里有用户没提交的想法（Pin worker），不要提交、不要丢。
- `apps/{relay,web,server,e2e,cli}` 的 `.ts`、`.tsx` 和根目录 `scripts/*.ts`，用 Edit、Write 改会被 format 钩子重排整个文件：写脚本做精确替换。
- 根 `AGENTS.md` 已超过它自己的 17 KB 上限，第 5 期往里加内容之前要先精简。
- `scripts/test-run.ts` 的失败摘要不认 Bun 的「Unhandled error between tests」，遇到非零退出但摘要里没有失败时读日志。
- 已知、没记进 `known-issues` 的两处小事：开着推送流时停 Server 会打一段 `stream_closed` 栈；`apps/cli/src/admin/unattended.ts` 直接调 `/bin/launchctl`，不认 `VIBENCH_LAUNCHCTL`。

**协调的约定**（上一轮用户定的或沿用下来的）

- **分工（用户 2026-12-08 定，取代此前的分工表；不用再确认）**：

  | 任务 | 用谁 |
  |---|---|
  | 前端（含界面的设计与实现） | Claude 默认模型 |
  | 后端，还没有 spec | Fable（`--effort high`）写 spec → Neon 审 → 结果交回同一个 Fable tab 改 → 按下面两行实现 |
  | 后端核心实现（有没有 spec 都一样） | Claude 默认模型 |
  | 相对简单的后端任务 | Sonnet |
  | 验证、对着真实 claude 走查 | Sonnet |
  | 审阅（spec 和代码） | Neon |
  | 非常棘手、多次返工仍不过的问题 | Fable 诊断，改代码的仍是别人 |

  **Fable 只做设计、规划和诊断，永远不写代码。** 不另派 Fable 做独立审阅。第 5 期 spec「实施步骤」里「类型」为核心实现的步骤用 Claude；标「照 spec」的由协调者看难度，简单的用 Sonnet。
- 交接照 `herdr-coordinator` 技能：协调者 context 超过 40% 在签收点交接，接班的用和自己同一个模型（不再用 Sonnet 接班：后面第 5、6 期的判断多）。
- 要用户定的事一次问清，说明前因后果，用中文。执行者停在权限确认框时不替用户点，等它自动拒绝。
- 审阅的阻断标准：代理被绕过或凭据外发、数据丢失或升级与回滚失败、行为和改前不一致（各期的「必须保持不变的行为」）、抛异常、测试被悄悄弱化。其余记为建议或已知问题。
- 监视执行者用 `tmp/2026-12-07-runtime-layering/watch.sh`（用法同 `wait-settled.sh`；herdr 在 API 重试、后台命令没结束时会误报 done），派发可用同目录的 `dispatch.sh`。那个目录里还有上一轮的决定表和状态（`brief.md`、`status.md`，不进 git）。

## PRD

### 背景

2026-12-04 到 12-07 的讨论（[笔记](../../notes/2026-12-04-dispatcher-layering.md)）查出四件事，都和「一条会话的事放在哪」有关：

1. **一条会话被劈成两半。** Agent 进程和驱动它的 driver 在设备上，回合、输入归属、恢复这些规则在 Server 上，中间隔着网络。Server 只能从转发来的原生消息里推断发生了什么。为这条网络而写的代码、因它而生的竞态、每接一种新的 Agent 两边都要改，都来自这里。
2. **产品有两个运行时。** Server 在 Node 上，Dispatcher 和命令行在 Bun 上。发布包里要带一份约 100 MB 的 Node，`vibench` 命令自己不能打开数据库。会话的规则搬到设备上之后，同一份代码要同时在两个运行时上成立，代价会更高。
3. **Coordinator 让页面的刷新变重。** 切换正在看的 Worker 要断开推送连接再连上，页面随之把可见内容全部重读一遍。Coordinator 的工作页在 Worker 工作时大约每 3.7 秒重读一次全貌。
4. **Coordinator 还有一长串功能没做**，重构不能让它停下来。

这四件事互相牵连，所以放在一份 plan 里排先后。

### 目标

- 一条会话的全部事实和规则在它所在的设备上，Server 只管业务。
- 产品运行时只有 Bun，发布包里不再带 Node。
- 切换正在看的会话不再重连、不再整页重读。
- 上面三件做的过程中，Coordinator 的功能照常开发和合并。

### 各期共用的概念

产品的词以 `kb/docs/glossary.md` 为准。这份 plan 另外用到的：

| 词 | 是什么 |
|---|---|
| 会话包 | `packages/sessions`：一条 Agent 会话的规则。开、送输入、打断、停、恢复，认出回合结束，把事件交给使用它的业务 |
| 旧会话模块 | `apps/server/src/domain/sessions/`：Issue 用的那一套，和会话包并存 |
| driver | Dispatcher 里直接驱动 claude、codex 的那一层 |
| 设备侧 | Dispatcher 进程和它启动的 Agent |
| 业务的名字 | Issue、Coordinator、项目、Thread、Task 这类词。判断一段代码能不能放在设备侧，看它里面有没有这些词 |
| 原始事件 | Dispatcher 现在转发给 Server 的原生消息，一条消息一个事件 |
| 会话事件 | 会话包交给使用者的事件：启动、回合结束、安静下来、结束、恢复等 |
| 粗刷新 | Server 只推一条「变了」，页面收到后重读整份数据。Coordinator 的页面现在这样做 |
| 精确推送 | Server 把变了的那一部分直接推给页面，页面不重读 |
| 免重连订阅 | 在已有的推送连接上增减要看的会话，不断开 |
| 冻结窗口 | 一个包或模块正在换运行时或搬家的那一小段时间，别的功能改动不往里合 |

### 分期

每期单独实现、验收和合并。编号是重构这条线的顺序，Coordinator 那条线怎么插进来见下一节。

| 期 | spec | 做什么 | 用户看得到的变化 |
|---|---|---|---|
| 1 | [groundwork](groundwork.md) | 改掉「Dispatcher 不解释 Agent 的输出」这条约束的措辞；旧会话模块从此不加新的会话规则，只修 bug | 无 |
| 2 | [stream-subscriptions](stream-subscriptions.md) | 免重连订阅；在手机上量 Coordinator 页面的刷新代价，按量出来的数定精确推送做不做 | 切换 Worker、切换 Issue 的会话时页面不闪、不整页重读 |
| 3 | [sessions-on-bun-spike](sessions-on-bun-spike.md) | 实验：在 Bun 里直接运行会话包，回放录下的真实会话；顺带试 Server 迁到 Bun 风险最高的几处和安装包的打法。只在 `experiments/` 里做，不改产品代码。结论在[笔记](../../notes/2026-12-07-runtime-layering-spike-results.md) | 无 |
| 4 | [server-on-bun](server-on-bun.md) | Server 和各个包迁到 Bun 上运行和测试，发布包去掉 Node | 安装包里不再有 Node。现在解压 272 MB、下载 95 MB；Server 和命令行合一、Dispatcher 单独约 144 MB、55 MB（推荐），三个全部合一约 79 MB、28 MB。打包方式用户 2026-12-07 定为前者；别的不变 |
| 5 | [sessions-on-device](sessions-on-device.md) | 会话包和 driver 在设备侧一起运行，网络上改传会话事件。先只管 Coordinator 的会话 | Server 重启不再影响正在跑的 Coordinator 会话；Dispatcher 重启后会话由设备恢复，离不开 Server 的会话等 Server 在线再恢复 |
| 6 | [issue-on-sessions](issue-on-sessions.md) | Issue 的会话改用会话包，删掉旧会话模块和原始事件那条路 | 结果不明的输入自动变成已送达；Server 和 Dispatcher 同时停着时能恢复；Server 重启不影响 Issue 会话在旧路上已成立。**升级前建的 Issue 会话只能看，不能再发消息、恢复、回答提问、发回 plan 批注**（接着做就在同一个 Issue 里开新会话）；设备库丢了之后那台设备上的 Issue 会话不能恢复；手动压缩的那一分钟左右不能发消息，草稿留在输入框里 |

第 1、2、3 期互不依赖，可以同时做。第 4 期等第 3 期的结果。第 5 期在第 4 期之后，第 6 期在第 5 期之后。

讨论时第 1 期还有一件「同一条输入超时后重发，Agent 只收到一遍」。调研代码后发现它在现在的结构里起不了作用，改成由第 5 期（Coordinator 的会话）和第 6 期（Issue 的会话）解决，原因见 [groundwork](groundwork.md)「调研后挪走的一件」。

### 和 Coordinator 各期怎么并行

Coordinator 的分期在[它自己的总 plan](../coordinator/index.md)里。那份 plan 里还没做完的，这里按两条线排在一起：

| 阶段 | 重构线 | Coordinator 线 | 互相的约束 |
|---|---|---|---|
| 一 | 第 1、2、3 期 | 收尾第 8 期（提示词）和 11.2、11.3（托管直连）；换 session、简报、自动故障处理、额度 | 改 Web 与 Server 之间接口的批次，同一时间只有一批 |
| 二 | 第 4 期 | 附件与 Artifact；五种时钟、通知、已读、手机布局 | 正在冻结窗口里的包，当天不合功能 |
| 三 | 第 5 期 | `@名字` 直通、打断、直接谈与交回；在真实项目上走完整的产品故事 | 这期间会话包、协议、Dispatcher 不加功能 |
| 四 | 第 6 期 | 按真实项目的观察调提示词和阈值 | Issue 的会话功能冻结 |

Coordinator 那条线的顺序里有两条不能动，其余可以按需要调换：

- **附件与 Artifact 要在第 5 期开工之前合入。** 它要给设备加能力（把文件放到设备上、读设备上的文件），第 5 期期间这些地方不接受别的改动。赶不上就排到第 5 期之后。
- **通知和手机布局排在第 2 期出结论之后。** 精确推送做不做会改变页面取数据的方式，先定下来，这两块才不用做两遍。

阶段不是日历：一条线提前做完，就进它自己的下一步，只要不碰另一条线正在冻结的地方。

**2026-12-07 的实际进度**：重构线做完了阶段一、二（第 2 期差手机实测）。Coordinator 线阶段一的各项基本没动，用户让它停着，只把「附件与 Artifact」交给重构线的协调者在第 5 期实现前做掉。

### 必须保持不变的行为

除了分期表里写明的变化，重构的各期不改变用户看到的任何行为。特别要守住的：

- 时间线上每一条的内容、顺序和编号，包括历史会话。
- 会话在各种情况下怎么恢复：Dispatcher 重启、空闲释放之后用户回复、额度到点、设备离线又上线、Claude 被暂停又解除。
- 等用户回答的提问和待审阅的 plan，在进程中断之后仍然可以回答和处理。
- 主分支的持有与排队，worktree 的状态以 git 为准。
- 已有账号的登录：密码、通行密钥、已批准的命令行客户端和设备都不用重新来过。
- 子设备照常工作；版本不一致时照常停用并提示升级。

### 不做的事

- **不做逐字输出。** 消息仍然生成完才整条显示（用户 2026-12-07 定）。所以协议不加「不落盘、断线就丢」的通道。
- **不把 Server 和 Dispatcher 合成一个进程。** 主设备上仍是两个进程。
- **不做独立的 Coordinator 应用。** 第 3 期的实验会产出它的骨架，后面各期的设计不堵死它，但它不是这份 plan 的交付。
- **不让别的程序直接调设备。** 设备侧的接口只给 Vibench 的 Server 用。
- **中转不换运行时。** 它跑在 Linux 的服务器上，独立发布，这次不动。
- **Web 的开发工具不换。** Vite、Storybook 和 Web 的测试仍然用 Node；这里说的「只用 Bun」指产品运行时。
- **不换语言。**

### 验收标准

1. 根目录的约束是「设备侧不出现业务的名字」；新写的解释原生消息的代码只出现在会话包里。
2. 在 Coordinator 工作页来回切换 Worker、在 Issue 页切换会话：推送连接不断开，已显示的内容不消失、不重读。
3. 第 3 期的实验给出了它要回答的每个问题的结论，后三期的技术设计据此写完。
4. 用安装包装出来的系统里没有 Node；登录、通行密钥、推送通知、经托管 Web 从手机访问、升级和回滚都和之前一样。
5. 一个 Coordinator 的 Router 和几个 Worker 正在工作时重启 Server：这些会话不中断，Server 回来后页面显示的内容完整。
6. 同样的情形下重启 Dispatcher：这些会话的进程结束，Dispatcher 回来后它们各自接着做，不需要用户操作。Server 当时不在线的话，它们等 Server 回来后自动恢复，不记成失败。
7. 送输入的同时让网络中断再恢复：Agent 的对话里这条输入只出现一次。
8. Issue 的会话在第 6 期之后同样通过第 5、6、7 条；「必须保持不变的行为」逐条成立。
9. 仓库里没有旧会话模块，Server 里没有解释原生消息的代码。
10. 重构的每一期合并时，Coordinator 那条线没有因为它停过一整个阶段。**不适用**（用户 2026-12-07 认，rl-p5-talk）：Coordinator 线是用户主动停的，全力推进重构，不是被重构挡住。收尾时不用再问。

## Tech Design

### 现状

一条会话现在经过三层（细节在各期 spec 的「现状」里）：

```
packages/coordinator
      │ 开、送输入、打断、停 + outbox 的 11 种事件
packages/sessions（在 Server 进程里，Node）
      │ SessionRunner：7 个方法，参数就是协议的 payload
══════╪══ WS：命令 + 原始事件，逐条 seq / ack ══════
Dispatcher（Bun）：driver、进程登记、事件日志
```

贯穿各期的几条事实：

- **`SessionRunner` 只是一个 41 行的接口**（`packages/sessions/src/runner.ts`），等于从 Server 这边看到的 Dispatcher 命令表。和 Dispatcher 重叠的是会话包：两边各有一份落盘的会话日志、各做一遍连上时的对账、各管一遍命令的先后、各认一遍「进程没了」。
- **Server 里有两个解释器**：会话包（Coordinator 用）和旧会话模块 `apps/server/src/domain/sessions/`（Issue 用，6659 行）。把原生消息读成 item 的适配层已经共用，回合的规则还是两套。
- **会话包里只为跨网络存在的代码约 100–120 行，占 `src/` 约 5,750 行的 2%**（第 3 期 Q4 用覆盖率逐段标注）。原来按文件估的「`lane`、`reconcile` 等七个文件共 1010 行、上限两成」高估了：这些文件里绝大部分本地照样会走到。为网络写的大头在包外：Server 的网关命令层和 `runnerOf`，Dispatcher 的事件日志、补发和确认。搬家之后 Server 和设备之间还会新增命令的待送、outbox 的跨网络交付和确认、可覆盖写的状态和 item 副本，所以第 5 期本身代码是净增的，包外那些要到第 6 期删掉原始事件那条路才删。搬家的收益不是代码变少，而是去掉靠推断产生的竞态、Server 重启不打扰会话、接新的 Agent 只改设备侧。
- **「Dispatcher 不解析」已经不成立**：输入的受理判定、MCP 服务的状态、Claude 的暂停检查、消息脱敏都在 Dispatcher 里。
- **Dispatcher 到 Server 这一段有余量**。live 2026-11-07 至 12-02 的数据（262 条 Issue 会话，10.4 万条事件）：设备发出到 Server 存下的延迟中位 6 ms、P99 207 ms；单条会话每个活跃分钟的事件数中位 35、P99 144；全机最忙的一秒 44 条。上限来自每条事件的强制落盘（追加和确认各约 4 ms，同步，卡住事件循环），整台设备约每秒 120 条。10 个 Worker 都按 P99 的速率跑约占两成。这个余量的前提是不转发逐字的流式输出。搬到设备侧的会话改由会话包每条事件一个事务（第 3 期 Q6：0.6–0.9 ms 一条），这一段上限约高 4–6 倍。
- **原生消息在 Server 里又存了一份**：live 这一个月的 `session.message` 平均 4.6 KB，共约 476 MB。
- **体验的瓶颈在 Server 到 Web**：换订阅要重连、Coordinator 页面靠粗刷新，见[第 2 期](stream-subscriptions.md)。
- **近 30 天的改动频率**（2026-11-07 起）：旧会话模块有 17 天有提交，Dispatcher 有 13 天。解释的逻辑搬到设备侧之后，Dispatcher 的发布会更勤。

### 方案

不往协议里加新的语义事件，而是把网络那一刀从会话包下面挪到会话包上面：会话包连同 driver 在设备侧运行，Server 经网络使用会话包向上的接口。为了不让同一份代码长期活在两个运行时上，先把 Server 迁到 Bun。和这两件无关、但 Coordinator 下每天感觉得到的推送问题，单独排在最前。后三期的细节建在几个没验证过的假设上，先用一个实验把它们试出来。

```
调整之后：

packages/coordinator、Issue（在 Server 进程里，Bun）
      │ 开、送输入、打断、停 + 会话事件 + item
══════╪══ 网络 ══════
Dispatcher（Bun）：packages/sessions + driver + 自己的库
```

**关键决策**

| # | 决定 | 理由 | 否决的备选 |
|---|---|---|---|
| L1 | 网络那一刀挪到会话包上面，跨网络的是包向上的接口 | 这套接口已经存在、与 Agent 的种类无关、按至少一次交付设计；包不引用 `apps/` | 在现有协议上新增语义事件，和原始事件并行（讨论笔记里最初的方向）：多一套词汇和一层翻译 |
| L2 | 约束改成「设备侧不出现业务的名字」，判断的依据是会话包的 import 边界 | 「事实和决定」的分法不好判断（恢复不恢复是决定，但只看一条会话自己）；import 边界已经有测试守着 | 「Dispatcher 说清事实，Server 做决定」 |
| L3 | 发布可以打断会话，由设备恢复。离不开 Server 的会话（带必须连上的、指向 Server 的 MCP 服务，或用 Server 上的 Claude API 凭证）在 Server 不在线时不启动，留在恢复队列里等 | 用户 2026-12-07 定：能恢复就行，靠系统送一句「继续」也可以。Coordinator 的会话启动时 MCP 必须连得上（Coordinator 总 plan 的 K28），Server 不在时硬启动只会记成失败 | 留一个极小的进程专门握着 Agent 的输入输出，解释逻辑重启时不杀 Agent：没有验证过，现在不做。发布前先等回合结束再停：以后觉得打断太疼再做 |
| L4 | Server 先上 Bun，再搬会话包 | 反过来的话，会话包在过渡期要同时在两个运行时上成立，违反「开发、测试、运行在同一个运行时」 | 两条线并行 |
| L5 | 统一到 Bun，不统一到 Node | 见[第 4 期](server-on-bun.md)的 B1 | |
| L6 | 不做逐字输出，协议不加不落盘的通道 | 用户 2026-12-07 定。逐字的增量每条会话每秒几十条，现在每条事件强制落盘的做法带不动 | |
| L7 | 搬家先只搬 Coordinator 的会话，Issue 的会话随后一次迁到位 | 用户每天用的是 Issue 的会话；按会话 ID 前缀分流是现成的 | 一起搬；或先在 Server 里把 Issue 接到会话包 |
| L8 | 推送的两件事独立排在最前，不等别的期 | 它们小、不依赖别的期，而 Server 上 Bun 是一条长线 | 等 Server 迁完再做 |
| L9 | 后三期的技术设计等实验结果再写 | 它们取决于 Bun 下的 SQLite、测试迁移量、直接调 driver 是否等价，这些都没验证过 | 现在按推测写完 |
| L10 | 「送输入只收到一遍」不单独做，由搬家带来 | 现在没有调用方会拿同一个 ID 发第二次；设备上的会话包里输入的 ID 本来就唯一 | 让 Dispatcher 记住受理过的 ID |

### 各期之间的依赖

```
1 groundwork ────────────────────────────────┐
2 stream-subscriptions ──（独立）             │
3 spike ──> 4 server-on-bun ──> 5 sessions-on-device ──> 6 issue-on-sessions
```

- 第 1 期只改说明，随时可以合。第 5 期开工前它必须已经合入。
- 第 3 期只动 `experiments/`，和谁都不冲突。
- 第 4 期按包分批合，每个包一个冻结窗口。
- 第 5 期开工前：第 4 期全部合入并在 live 上运行过一段时间；Coordinator 的附件与 Artifact 已经合入或明确推后；发布时会话恢复的那条路在 live 上验过一次。其中附件与 Artifact 用户 2026-12-07 定为先做掉，不推后。
  - **「第 4 期在 live 上跑得够久」按检查项判断，不按天数**（用户 2026-12-07 定，rl-p5-talk）。live 停用之后空跑的天数说明不了什么；附件与 Artifact 和第 5 期 spec 本来就要一两周，时间自然攒够。第 5 期实现开工前，协调者自己核对下面五项都成立（不用问用户），结果记在实施步骤里：
    1. 附件与 Artifact 那次发布在 live 上验过；
    2. live 的 Server 和 Dispatcher 从最近一次发布起没有意外重启或崩溃（`~/.vibench/logs/`、launchd）；
    3. Server 的内存没有持续上涨：发布后和开工前各记一次 RSS；
    4. 发布后在 live 上做过一次冒烟：一条 Issue 会话（Sonnet）走完一个回合、重启 Dispatcher 后自己恢复；一个 Coordinator 带附件说一句话、Worker 交一个 Artifact、经托管 Web 在手机布局下打开看到；
    5. 没有新增和第 4 期有关、还开着的 known issue。
- 第 6 期开工前：~~第 5 期在 live 上用 Coordinator 的会话跑稳~~。**用户 2026-12-07 定（rl-p5-talk）：不另设门槛**，第 5 期的验收标准在 `pnpm stack` 上对着真实 claude 走完、发布到 live 验过，就可以开第 6 期。原因：live 停用、Coordinator 线停着，「在 live 上用」攒不出依据。被否决的：等用户恢复使用（时间不定）；协调者在 live 上烧机 48 小时（代价是两天和额度）。代价是长时间才冒出来的问题（副本漏补、outbox 卡住）可能到第 6 期期间才看到，所以第 6 期动手前的分类和拆步里，碰到第 5 期结构的问题先当第 5 期的 bug 修，不往第 6 期里绕。

### 两条线并行时的规则

和 Coordinator 那条线同时开发，冲突都出在少数几个共用的地方。这些地方同一时间只让一批改动占着：

| 共用的地方 | 谁会改 | 规则 |
|---|---|---|
| `API_VERSION`、`apps/server/src/http/api-contract.ts`、接口指纹 | 第 2 期；Coordinator 几乎每一批 | 同一时间只有一批在改。后合的那一批合之前先 rebase，重新取号、重新追加指纹 |
| `PROTOCOL_VERSION`、`packages/protocol` | 第 5、6 期；Coordinator 的附件与 Artifact | 附件与 Artifact 先合；之后到第 6 期结束只有重构线改 |
| Server 的迁移（`apps/server/drizzle`） | 第 5、6 期；Coordinator 加表的批次 | 迁移按合入的先后生成，不预先生成；撞了就后合的重新生成 |
| 正在冻结窗口里的包 | 第 4 期一次一个包 | 窗口开始前在这份 plan 的实施步骤里写明是哪个包、哪天；窗口里这个包只合迁移的改动 |
| `packages/sessions`、`apps/dispatcher` | 第 5 期 | 第 5 期期间不合别的功能改动，bug 修复照常 |
| `apps/server/src/domain/sessions/` | 第 6 期 | 第 1 期起不加新的会话规则；第 6 期期间 Issue 的会话功能冻结 |

别的规则：

- 几个 agent 共用一个工作区时，提交带路径（`git commit -- <路径>`），不用不带路径的提交。
- 两条线各自的验证照各自 spec 写的做；全量的测试一次只跑一组。
- 每个阶段开始前对一遍 PRD 里的并行表，看 Coordinator 那边当时在做什么、会不会碰上表里的某一行。

### 实施步骤

- [x] 1 [groundwork](groundwork.md)
- [ ] 2 [stream-subscriptions](stream-subscriptions.md)，含手机实测和精确推送做不做的结论
- [x] 3 [sessions-on-bun-spike](sessions-on-bun-spike.md)，结论写成笔记
- [x] 按第 3 期的结论补全第 4、5、6 期 spec 的技术设计，各做一轮独立审阅
- [x] 4 [server-on-bun](server-on-bun.md)，2026-12-07 发到 live（验收标准 9 的三项用户定以后再验，见 `kb/next-up.md`）
  - 冻结窗口 1：2026-12-07 起，`packages/protocol`、`home`、`sessions`、`coordinator`（测试换成 `bun test`，rl-p4-pkgs）。2026-12-07 结束（3f6f15e3 等）。窗口里这四个包只合迁移的改动；同一任务给 `http`、`connection`、`noise`、`prompts` 加 `bun test`，不冻结
  - 冻结窗口 2：2026-12-07 起，`apps/server`（换到 Bun 上运行和测试，rl-p4-server）。窗口里 Server 只合迁移的改动和 bug 修复；Coordinator 线要改 Server 的功能等窗口结束。2026-12-07 结束（1a134419、073c2e86 等）
  - 冻结窗口 3：2026-12-07 起，`apps/cli`、`deploy/release/`（发布包和命令行去掉 Node，rl-p4-release）。窗口里只合迁移的改动和 bug 修复。2026-12-07 结束（1e6f253f、5f1ff640、fa52a909、b05ba4a9 等）
- [x] 第 5 期开工前：在 live 上验一次「发布时正在工作的真实 Claude 会话自己恢复」。2026-12-07 发布第 4 期时验过：中断后 8 秒自动续上，做完的步骤没重做（`私有归档·2026-12-07-rl-p4-ship.md`）
- [x] 第 5 期实现前：附件与 Artifact 审阅、实现、合入（[Artifact](../coordinator/artifacts.md)、[桌面交互](../coordinator/coordinator-interactions.md) 9b），合入后**单独发一次 live 和托管 Web，不用先问用户**（用户 2026-12-07 定：「a，发布不用问」）。理由：这一批改了 Issue 的文件读取和查看器，先在 live 上单独跑，第 5 期发布时只带第 5 期自己的改动，出问题分得清；发上去之后用户在 live 上用 Coordinator，第 5 期前就有真实用量。发布照 `kb/docs/deployment.md`，发完在本节记版本号
  - 2026-12-09 发布：0.33.1-local.202612081638（`d511a60c`），API 92、协议 25、迁移 77；同批带上 Router 会话丢失自动重试一次。
  - 第 4 期五项检查（00:45）：②③ 成立（③ 开工前再记一次 RSS）；⑤ 成立（协调者判：KI-146 在第 4 期发布前登记，不是新增；KI-147、148 和第 4 期的关系未知，不挡）；①④ 还差 Coordinator 冒烟。
  - 2026-12-09 09:26：用户在 live 上做完 Coordinator 冒烟（库里 1 个 Coordinator、1 个 Artifact），发布后 8 小时多两个服务没有意外重启，RSS 没有上涨。**五项成立，第 5 期实现开工。** 用户同时定：以后 live 页面的验证给 agent 一个可撤销的登录方式。
- [x] 第 5 期实现前：补全 [sessions-on-device](sessions-on-device.md) 的设计并独立审阅。2026-12-09 签收（2ed83f6b、0ed359f1、8d71b142、42ca344a，两路审阅加两次复核）。实施步骤 0–13 在那份 spec 里。
  - 用户 2026-12-08 定：设备离线时会话时间线上的话和 `ended` 晚出现，接受；Router 处理中会话丢了时系统自动重试一次（9e2fcb4c，随附件那批发布），验收标准第 6 条照原文。
  - 发布次数：spec 推荐步骤 7 合入后发布一次（设备库在 live 和 node 上建成），步骤 3 不单独发。
- [x] 5 [sessions-on-device](sessions-on-device.md)，2026-12-09 做完并发到 live
  - 步骤 0–13 全部签收：每步代码都过了独立审阅（步骤 7、8 各不通过一轮、返工后通过），C1–C6 真实走查、`sessions-real` 四个场景、升级和回滚演练、`pnpm test:all` 全过，问题 11 改后不比改前差（`私有归档·2026-12-09-rl-p5-s13a.md`）。C7（凭证不进日志，stack 没配 Key）只靠自动测试。
  - **发布两批**：步骤 0–10 在 `d5770ca4`（包 `0.33.1-local.202612090521`，API 93，协议 27，78 条迁移，`rl-p5-ship.md`）；切换在 `90dfadcb`（`0.33.1-local.202612090923`，79 条迁移，`rl-p5-s13b.md`）；下载入口 HEAD 崩溃的修复在 `5f9480b5`（`0.33.1-local.202612090956`，`rl-p5-s13c.md`）。三批都在发布前对 live 库的拷贝演练过迁移，发布后冒烟和 15–20 分钟观察通过，没有回滚。
  - 顺带修的两个旁支问题：Server 在 Bun 上慢速下载大文件被截断、整块读进内存（`7228f2c5`）；它引入的 HEAD 请求崩溃（`76209e3a`）。
  - 留下的：KI-147、KI-148（Server 单独重启超过约半分钟的行为，问题 11 实测对得上）、KI-150、KI-151；C7 未验证；node 的自升级只验了下载本身（协议没变，没触发自升级）。
- [x] 6 [issue-on-sessions](issue-on-sessions.md)，2026-12-11 做完并发到 live
  - 发布 `219ec913`（API 94、协议 29、Server 迁移 82，托管 Web 同批）。前两次发布整批回滚：一次是协调者给的验收条件比 spec 严（node 的 Claude 本来就没登录），一次是 node 夜里自己睡眠被当成失败（`私有归档·2026-12-11-rl-p6-b13.md`）。
  - 各审阅组（`kb/reviews/2026-12-10-rl-p6-rev1…10.md`）、真实走查（`…-b12b.md`）、带子设备的升级回滚演练（`私有归档·2026-12-11-rl-p6-b12c.md`）通过。新旧两路的差别按决定和 spec 登记过，旧路已删。
  - 剩下要用户做的：第 2 期的手机实测和精确推送结论（`kb/next-up.md`），上面第 2 项因此没勾。

### 各期都要更新的文档

- 根目录 `AGENTS.md`：约束（第 1 期）、模块表里各目录的运行时（第 4 期）、模块之间的那张图和 Dispatcher 的说明（第 5、6 期）、本地开发环境一节（第 4 期）。
- `kb/docs/dispatcher-protocol.md` 和 `kb/docs/dispatcher-internals.md`：第 5、6 期。「为什么原样转发」一节在第 6 期删掉原始事件那条路时改写。
- `kb/docs/server-api.md`：第 2 期的推送；第 5、6 期的「Dispatcher 重启之后」「空闲释放」。
- `kb/docs/web/data.md`：第 2 期。
- `kb/docs/deployment.md` 和安装包的说明：第 4 期。
- `kb/docs/coordinator/foundation/02-modules.md`、`03-sessions.md`：第 5、6 期（包之间的那张图、「分两步」）。
- 各模块的 `AGENTS.md`：哪一期动了哪个模块的运行方式或测试命令，哪一期改。
- `kb/docs/glossary.md`：新的词（会话事件、设备侧）在第一次进入界面或文档时加。
- `kb/docs/testing.md`：第 4 期换了测试框架之后。

### 风险与待定

- **后三期的工作量**（第 3 期之后的重估，依据见[结论笔记](../../notes/2026-12-07-runtime-layering-spike-results.md)「第 4、5 期工作量的重估」，天数是推测）：第 4 期 9 步（不算发布）、3 个冻结窗口，约 1.5–3 周，比原来担心的小，测试迁移只要一个约 150 行的兼容层，入口层不重写。第 5 期量级是第 4 期的 2–3 倍，它的十一个设计问题第 3 期只答了两条、给了四条方向，精确的数要等第 1、2、3、10 条审完。第 6 期仍估不出，第 5 期之后再估，可能独立成一份 plan。
- **握着进程的那一方变得更常发布。** 这是 L1 的直接代价，靠 L3 接受。Coordinator 下一次发布会同时打断 Router 和所有 Worker，恢复带不回正在跑的那次工具调用和 Agent 起的后台任务。
- **两条线并行靠人对表。** 上面那张「共用的地方」的表如果没人在每个阶段开始前看，冲突会在合并时才暴露。
- **独立的 Coordinator 不在交付里**，但第 5 期的设计要对照第 3 期 Q7 的清单看一眼，不要新增只有 Vibench 的 Server 才给得了的依赖。
- **讨论里提过、没有定的**：主设备上 Server 和 Dispatcher 合成一个进程；多个程序直接调设备时的归属和目录冲突。都不在这份 plan 里。
