---
created: 2026-10-23
tags:
  - sessions
  - workbench
  - agent-cli
  - acceptance
  - coordination
---

# 会话命名与 Agent 验收：执行协调记录

本文由 Claude coordinator 编写。总计划是[给会话命名、开放新建会话、加入 Agent 验收](2026-10-23-session-naming-and-acceptance/index.md)（下称"总 plan"），三期的 spec：

- M1：[会话命名、会话条与新建会话](2026-10-23-session-naming-and-acceptance/session-naming.md)（下称"M1 spec"）
- M2：[Agent 命令行工具与会话总结](2026-10-23-session-naming-and-acceptance/agent-cli-and-summary.md)
- M3：[Agent 验收与验收产物](2026-10-23-session-naming-and-acceptance/agent-acceptance.md)

coordinator 只拆分、派发、审阅、维护共享文件，不写代码，也不运行应用。所有任务都在当前 checkout（`/Users/alice/Code/vibench`，master）上做，不建 worktree，不建分支，不发布 live。

下表"决策者"一栏写 coordinator 的，都没有经过用户确认。执行者不同意的，写进自己总结的「交给 coordinator」。

## 决定

| 问题 | 决定 | 决策者 |
|---|---|---|
| 产品范围和行为 | 按总 plan 和各期 spec 的 PRD，不重开讨论 | 用户（spec 已确认） |
| Tech Design | 按 spec。实现时发现做不到、或者与 PRD 冲突，停下来告诉 coordinator，不悄悄偏离。措辞（会话说明、返工模板的默认英文内容）可以随实现调整 | coordinator |
| 执行者类型 | 实机验收（各期的 V、Q 和最后的整体走查）用 Astra：`--kind codex -- --yolo -m gpt-6-astra -c 'model_reasoning_effort="medium"' --no-daemon`。其余全部（开发、联调场景、返工、接手）用 Claude Code 默认模型和 effort：`--kind claude -- --dangerously-skip-permissions` | 用户（2026-10-23：「验收用 astra，其他用 claude」） |
| 分期顺序 | M1 → M2 → M3。一期的开发和实机验收全部签收后才派下一期。M2、M3 的任务在前一期签收后按实际产出定稿，下面只列草案 | 总 plan |
| 并行 | 按目录并行，同一个 checkout：H 签收后 Server 线（S1 → S2 → S3，不碰 `apps/web`）和 Web 线（W1 → W2 → W3，只改 `apps/web`）同时做；E 在 S2 签收后派，和 S3 并行（只改 `apps/e2e`）。同一条线里一项签收后再派下一项。M2、M3 照此办理 | 用户（2026-10-23） |
| M1 拆分 | H 定契约和数据层；Server 三段：新建会话与会话说明（S1）、放开旧会话（S2）、会话模板（S3）；Web 三段：名字替换、会话条和小卡片（W1），会话栏（W2），新建会话弹层和提示词页（W3）；E 联调场景；V、Q 实机验收 | coordinator：S1、S2 都改 `launch.ts`、`service.ts`，只能先后做；Web 只依赖 H 定好的 `packages/http`，用 FakeServer 开发 |
| 迁移 | H 一次做完 M1 spec「数据变动」里的全部表和列（`sessions` 的五列、去掉 `phase`、`session_templates`），一个迁移。后面的任务发现要改，就加一个新迁移，不改 H 的迁移 | coordinator：迁移一旦在 dev 上执行过，就不能再改 |
| `packages/http` | H 定下 M1 要用的全部类型：M1 spec「HTTP 契约」全部，另加改 title 的请求体类型，照包里现有的写法。后面的任务只加**可选字段或新类型**，单独提交；要改已有的，先告诉 coordinator | coordinator：Web 线照 H 的契约和 Server 线同时做，契约中途变了两边就会对不上 |
| H 对 `apps/web` 的改动 | 只做让全仓 typecheck 通过的最小改动：FakeServer 和 fixtures 补新字段的默认值；`lib/phases.ts` 的 `phaseOf` 改读 `session.name`；`lib/plan-review.ts` 的 `handoverNote` 改读 `next.source === 'merge'`。不做界面，不删文件，正式替换归 W1 | coordinator |
| `apps/e2e` 的 `phase` | `apps/e2e/src/transcript-check.ts` 靠 `session.phase === 'merge'` 认出合并会话，H 去掉 `phase` 后它会认错。E 改成读 `source`，V、Q 用的 `check-transcripts` 要等 E 签收 | coordinator |
| 文档 | 模块文档和代码放在同一个提交里：H、S1–S3 写 `kb/docs/server-api.md` 中各自的部分；W1–W3 写 `kb/docs/storybook.md`；E 写 `kb/docs/e2e-scenarios.md`。根 `AGENTS.md`（「用户写的内容原样发送」加上会话说明、去掉对 `phase: 'merge'` 的引用）、`kb/known-issues.md`、`kb/next-up.md`、`kb/todo.md`、总 plan 和 spec 的勾选归 coordinator | coordinator |
| 真实 claude | 开发任务（H、S1–S3、W1–W3）不跑真实的 claude，不在 dev 组里造会话。E 只通过 `pnpm e2e` 在临时环境里跑真实 claude；V、Q 用 `pnpm stack` | coordinator：dev 组的会话记录留在真实的 `~/.claude/projects`，也耗用户的额度 |
| H 与 spec 不同的地方 | 认可 H 总结「自己的决定」1–8（`私有归档·2026-10-23-session-naming-h.md`）：迁移 SQL 手写重建表；`session_started` 活动的 name 由 `prepareAppend` 从会话上取，调用方只传 `trigger`；原位变成回合结束的打断也计一个回合；`prompts.ts` 用 `ServedKey` 只提供有默认内容的 key，S1、S3 各自扩大，三个都有了改回 `Record<PromptKey, …>`；契约里 spec 没写死的形状（`UpdateSessionInput`、内置模板 id 为 `rework`、`{ template }` 响应等）以 H 为准；合并提示词的 `{{phase}}` 变量保留 | coordinator |
| S1 与 spec 不同的地方 | 认可 S1 总结「自己的决定」1–10 和「和 spec 不一样的地方」1–2（`私有归档·2026-10-23-session-naming-s1.md`）：会话说明的默认英文内容和取值规则（前面的会话在另一台设备上时注明读不到，`composeSessionNote` 多收 `deviceId`）；新建会话的空白 title 当 null；name 有问题整体返回 422 `invalid_session_name`；没启动过的 Issue 返回 409 `issue_not_startable`；主会话在等回答提问或审阅 plan 时也要带 `interrupt`；改 title 不限会话；`userId` 和 `planMode` 的传法。会话说明必然改变 `systemAppend`，整段比较 payload 的旧断言只加上会话说明，可以接受 | coordinator |
| W1 与 spec 不同的地方 | 认可 W1 总结「自己的决定」1–15（`私有归档·2026-10-23-session-naming-w1.md`）：会话条放在头部的确认和提示之下、待你处理区之前；横向滚动只滚会话条自己，不用 `scrollIntoView`；「+」只留 `onNew`，`IssueColumn` 不传，W3 接上；没有会话时不编名字；名字一律等宽；`handoverNote` 只看下一条会话的 `source`；小卡片的结果沿用时间线的说法；FakeServer 已按放开旧会话之后的规则算 `waitingForUser` | coordinator |
| 进出 plan 审阅页丢失选中的会话（W1 交出） | 交给 W2：旧会话的 plan 卡片能打开审阅页，审阅页的链接和返回要带上 `session` 参数 | coordinator |
| S2 与 spec 不同的地方 | 认可 S2 总结「自己的决定」2–8（`私有归档·2026-10-23-session-naming-s2.md`）：结束 Issue 逐条停、主会话在前，先对全部会话做忙和离线检查；旧会话的 `paused` 照常算；恢复旧会话推它自己的 `session.updated`；项目列表和 Workbench 的 `waitingForUser` 也对全部会话算；重建 worktree 的 `worktree_busy` 扩大到所有会话；`session_superseded` 只留在额度继续和取消自动继续。决定 1（执行旧规划会话的 plan 不停主会话）等用户定 | coordinator |
| 执行旧规划会话的 plan 时主会话怎么办（S2 决定 1） | 主会话在工作（和新建会话同一个 busy 口径，等回答提问或审阅 plan 也算）时**拒绝执行**，返回 409，提示「主会话正在进行，想要执行，先停止主会话」，不提供打断选项；主会话不在工作时，照新建会话的做法停掉它的进程再执行。交上 plan 的规划会话本来就是主会话时，行为不变。交回 S2 返工 | 用户（2026-10-24：「拒绝执行，告诉用户主会话正在进行，想要执行先自己停止主会话」） |
| S3 与 spec 不同的地方 | 认可 S3 总结「自己的决定」1–10（`私有归档·2026-10-23-session-naming-s3.md`）：内置模板走模板接口返回 409 `template_builtin`，内容只能经 `/api/prompts/rework` 改；`SessionTemplateService` 在新文件 `domain/session-templates.ts`；模板名和默认 name 的规则；编辑自己的模板用 `POST /api/prompts/rework/preview` 预览；`templateValues` 的取值细节；默认返工内容以 `Problems:` 结尾 | coordinator |
| E 与 spec 不同的地方 | 认可 E 总结「自己的决定」1–6（`私有归档·2026-10-23-session-naming-e.md`）：`check-transcripts` 严格认 `source`，不认识的报不通过，M2、M3 加取值时要补规则；执行会话的规划会话按 `previousSessionId` 找；S18 覆盖 PRD 8、9、13 的实机部分。`kb/docs/stack.md` 里"phase 为 merge"那条交回 E 改 | coordinator |
| `withIssueCommand` 的前提（S2 交出） | M1 spec「风险与待定」说它按 Issue 串行化命令，实际只为结束 Issue 计数；在途保护按会话、plan 版本、Issue 的启动分开，不会误挡旧会话。文档已按实际写 | coordinator（依据 S2 的核对） |
| FakeServer 的旧规则（S2 交出） | `fake-server/sessions.ts` 和 `kb/docs/storybook.md` 仍对旧会话返回 `session_superseded`，归 W2 一并改 | coordinator |
| W2 与 spec 不同的地方 | 认可 W2 总结「自己的决定」1–10（`私有归档·2026-10-23-session-naming-w2.md`）：头部固定、会话配置整块放进头部；改 title 的交互；旧会话的提问和 plan 用时间线卡片；审阅链接全都带上当前显示的会话（比「决定」写的范围大）；`useDeskActions(issue, session)`；FakeServer 里被接替的会话仍能恢复。手机 Issue 页因共用 `SessionConfiguration` 多了「会话说明」可展开：只多一行折起的说明，不影响原有操作，保留 | coordinator |
| W2 跟上 S2 返工 | W2 提交在 S2 返工之前，FakeServer 和故事 `OlderSessionPlanExecute` 仍按"主会话不停"。交回 W2：FakeServer 按新规则演（主会话在工作返回 409 `main_session_busy`，空闲先停主会话），执行入口显示这条提示、不提供「打断并执行」，补故事和断言，改 `storybook.md` 的说法 | coordinator |
| 回合数的口径（H 交出） | 照 spec：`turns` 数 `turn_end` 条目，额度用完后的空回合结束也算，可能比时间线上最大的回合号大。W1 的小卡片直接显示 `session.turns`，不另定规则 | coordinator：差一两个回合不影响判断；改口径要同时改迁移回填和 ingest，不值得 |
| W3 与 spec 不同的地方 | 认可 W3 总结「自己的决定」1–16（`私有归档·2026-10-23-session-naming-w3.md`）：新会话启动失败（2xx 带 `startError`）时弹层关上，失败照常显示在新的主会话上，避免再按一次又建一条；提示词页的 Issue 预览列表放开到任何 Issue，合并仍只列 worktree Issue；提示词页顺序照 Server（合并、会话说明、返工、会话模板）；内置「返工」在模板区不放编辑器；弹层不放 preset 下拉、不记最近使用；worktree 目录丢失时页面先拦；新建会话的故事放在 `Workbench/新建会话` 整页；FakeServer 只有新建会话写会话说明，默认内容由测试从 Server 源码逐字对照 | coordinator |
| 合并弹层启动失败后还能再按（W3 交出，未核实） | `MergeDialog` 遇到 `startError` 时把提示留在弹层里，「开始合并」还能再按，可能以失败的合并会话为主会话再开一条。不在 M1 范围，收尾时记入 `kb/known-issues.md`，标明只读代码推断、未实机核实 | coordinator |
| 单设备时会话头部不显示设备名（V 交出，PRD 6） | 保持现状：沿用多设备项目定下的 `SessionDevice` 规则，只有一台设备、会话也不在子设备上时不写设备名，有第二台设备或会话在子设备上时才写。PRD 6 的「设备」按这条规则理解，不派返工 | coordinator：只有一台设备时设备名是噪音；这条规则早于 M1，M1 没打算改它 |
| e2e S5、S16 的旧断言（Q 交出） | `apps/e2e/test/m1.e2e.test.ts` 的 S5、S16 仍要求被接替的规划会话 `canResume: false`，M1 放开旧会话后应为 `true`，Server 不回改。交回 E：改断言，查其他场景（含默认跳过的 Codex 场景）有没有同样的旧断言；同步 `kb/docs/e2e-scenarios.md` 里「不能恢复」的说法，以及 `kb/docs/acceptance.md` 第 15、16 步「规划阶段」的固定文案（M1 后是会话编号和 name）；定向跑 S5、S16。修完由 Q 定向复验这两个场景 | coordinator |
| plan 审阅页跨断点后批注高亮消失（Q 交出） | 手机宽度切到桌面宽度后正文的批注高亮消失，刷新恢复，批注数据不丢。M1 没有改 `features/plan-review/`（`use-plan-annotator.ts` 最后改于 `9217b55`），判断不是 M1 引入，不阻塞 M1。收尾时记入 `kb/known-issues.md` | coordinator（依据 M1 的 diff） |
| gateway 心跳测试首轮失败（Q 交出） | 「按时发 ping 的连接不会被断开」首轮超时，定向 46/46 和全仓复跑都通过。旧测试的时间预算偏紧，负载下偶发，不登记为产品问题；再出现时再看 | coordinator |
| M2 拆分 | P（协议与 Dispatcher）和 H（契约、迁移、排除 side 会话）并行；Server 线 S1（凭据、`/agent/v1`、下载安装）→ S2（找总结）先后做；C（`apps/cli`）和 W1（总结的显示）在 H 签收后和 S1 并行；W2（提示词页）在 S2、W1 签收后；E 在 S2、C 签收后和 W2 并行；V、Q 用 Astra 最后做 | coordinator：S1、S2 都改 `launch.ts`、`prompts.ts`、`service.ts`，只能先后做；C 和 Web 只依赖 H 的契约 |
| CLI 的版本号 | 来源是 `apps/cli/package.json` 的 `version`，和 Dispatcher 下载用 `apps/dispatcher/package.json` 的做法一致。Server 在运行时读这个文件，不 import（S1 做的时候 `apps/cli` 可能还没建好）；读不到时不带 `X-Vibench-Cli-Version`，下载接口报 CLI 不可用。C 每次改 CLI 都要升版本号；CLI 要防止下发的二进制版本号没变时反复升级 | coordinator |
| 已经配对的子设备怎么拿到 CLI | spec 只写了新配对时随安装脚本装好、主设备用 `install-local`，又否决了随 Dispatcher 升级捎带，所以已经配对的设备（如 Orbit）不会自动有 CLI。S1 在 `kb/docs/multi-device.md` 写一条补装命令（从 `/cli/download/darwin-arm64` 下载到 `~/.vibench/bin/vibench` 并校验）；会话说明照常写路径 | coordinator |
| Orbit 上的实机（M2 PRD 1、4） | 不碰 Orbit：第 1、4 条子设备的部分只看自动测试（安装脚本、子设备拿到的地址），V 在总结里写明没有做实机 | 用户（2026-10-24） |
| P 重启 dev 的 server 和 dispatcher | 允许。协议升到 v9 后，dev 的 Server 和 Dispatcher 版本不同就连不上；重启会结束 dev 里的 claude 进程，根 AGENTS.md 允许。其他任务仍不停 dev 的进程 | coordinator |
| `source: 'summary'` 与 `check-transcripts` | H 在契约里加这个取值；E 按自己在 M1 的决定（不认识的 `source` 不通过）给 side 会话补规则 | coordinator |
| M2 的文档 | 模块文档和代码同一个提交：P 写 `kb/docs/dispatcher-protocol.md`；H、S1、S2 写 `kb/docs/server-api.md` 各自的部分；S1 写 `kb/docs/multi-device.md`；C 写 `apps/cli/AGENTS.md` 和 `kb/docs/deployment.md`；W1、W2 写 `kb/docs/storybook.md`；E 写 `kb/docs/e2e-scenarios.md`、`kb/docs/stack.md`。根 `AGENTS.md`（模块表加 `apps/cli`，开发一节写明它运行在 Bun 上，文档索引）、known-issues、next-up、勾选归 coordinator | coordinator |
| FakeServer 提示词暂时对不上 | S1 改 `SESSION_NOTE_DEFAULT`、S2 加 `summary_locator` 后，`apps/web/test/fake-prompts.test.ts`（逐字对照 Server 源码）会失败，直到 W2 同步。这段时间全仓 test 里只有这个文件失败是预期的，其他任务不去改，在总结里写明 | coordinator |
| M2 P 与 spec 不同的地方 | 认可 P 总结「自己的决定」1–6（`私有归档·2026-10-23-session-naming-m2-p.md`）：Claude 先合并 env 再由 `claudeEnvironment` 设代理；`StdioTransport` 的 env 放第三个参数；Dispatcher 不记 env，Server 每次 `session.start` 都要带；不记 env 的值；名字规则照 spec，不允许数字 | coordinator |
| Agent 继承 Dispatcher 自己的 `VIBENCH_*`（P 交出） | 交回 P：Dispatcher 组装 Agent 的环境时先去掉从自己进程继承来的全部 `VIBENCH_*`，再加 `session.start` 的 env。这样 dev、stack、e2e 里通过环境变量交给 Dispatcher 的 `VIBENCH_DISPATCHER_TOKEN`（等于 Server 的 `dispatcherSecret`，能推出任何会话的 CLI 凭据）不再进 Agent，在 Vibench 会话里启动的另一套 Vibench 也不会继承外层会话的身份 | coordinator |
| M2 H 与 spec 不同的地方 | 认可 H 总结「自己的决定」1–11（`私有归档·2026-10-23-session-naming-m2-h.md`）：side 会话不记活动、不随 Issue 结束而停、Issue 结束后仍更新状态、`session.updated` 一律不推给 Web、Dispatcher 重启后照常核对但不恢复、交上的 plan 不成为版本；`Session.summary` 必填；`agent.ts` 的形状（响应包一层、`AgentSessionDetail` 带 `summary` 和 `cwd`、`AgentPlan` 不带版本号时取最大一版等）；刷新和设置的契约；`devices.ts` 的 `runningSessions` 仍算 side 会话 | coordinator |
| 总结的「第一句」（H 交出） | 已由 H 在 `8053df0`、`1edf3c4` 完成，函数是 `apps/server/src/domain/first-sentence.ts` 的 `firstSentence`；H 另定的细节（保留句末标点、英文句点后面要有空白才算、去掉列表和引用标记、超长加 …）认可。原决定：kb skill 写的总结以 YAML frontmatter 开头，照 spec 的规则第一句会是 `---`。改为：跳过开头的 frontmatter 和空行，取第一行非空文字，去掉标题的 `#` 标记，再截到第一个句号、问号、叹号（中英文）或行尾，最多 120 个字符。只在 Server 算一处：交回 H，在 `packages/http` 的 `SessionSummary` 加 `firstSentence: string \| null`（单独提交），Server 写一个函数，`toSessionView` 用它；S1 的 `/agent/v1` 的 `summaryFirstSentence` 用同一个函数；W1 的小卡片直接显示 `summary.firstSentence`，FakeServer 里写死各状态的值 | coordinator |
| 用户命令接口对 side 会话的 ID 不设防（H 交出） | 交给 S2：发消息、恢复、打断、回答、改 title 等用户命令遇到 `role = 'side'` 的会话一律拒绝，错误码由 S2 定，写进 `server-api.md` | coordinator |
| 升协议版本让 dev 的 Dispatcher 退出（P 交出） | 根 `AGENTS.md` 讲 dispatcher 的那条补上：dev 的 Server 用 `node --watch`，也监视 `packages/protocol`，一改 `PROTOCOL_VERSION` 就以新版本重启，源码运行的 dev Dispatcher 收到 4426 后退出，要 `process-compose process start dispatcher`。收尾时改 | coordinator |
| Orbit 的自动升级（P 交出） | Orbit 离线，没看到它从 v8 升到 v9。收尾时记进 `kb/next-up.md`：它上线时看设备页先显示升级中、再带 v9 连上 | coordinator |
| Dispatcher 自己跑 git 时带着 `VIBENCH_*`（P 返工时交出） | 交回 P 一起改：`src/git.ts` 起 git 时同样用去掉继承 `VIBENCH_*` 的环境，加测试。Agent 能改仓库的 `core.fsmonitor` 和 hook，Dispatcher 下次查 git 时它们就会带着 token 运行 | coordinator |
| M2 C 与 spec 不同的地方 | 认可 C 总结「自己的决定」1–16（`私有归档·2026-10-23-session-naming-m2-c.md`）：Bun 1.4.2 上 `proxy: undefined` 和删掉代理变量都仍走代理，改为运行时设 `NO_PROXY=*`；`process.execve` 重新执行；防反复升级用「先跑新二进制的 `--version`」加「同一 Server 版本 10 分钟内不再下载」；任何带版本头的响应都触发升级；「Server 版本较旧」只认无 JSON 体的 404 或路由 404「接口不存在」；`--json` 只打印内层；输出英文、错误中文；`install-local` 覆盖安装；live 的产物放 `.live/cli/`；live 的 Caddy 不转发 `/agent/`、`/cli/`，live 上只有本机的 Dispatcher 能用 CLI（和 `/dispatcher/*` 的现状一致） | coordinator |
| dev 的 CLI 二进制没人编译（C 交出） | `apps/cli/dist/vibench` 不在 process-compose 里编译。E 在自己的做法里处理 stack 和 e2e；V 验收前编译并 `install-local`；收尾时在根 `AGENTS.md`「本地开发环境」写一句：改了 CLI 要重新 `pnpm --filter @vibench/cli build`，dev 的 `/cli/download` 读它 | coordinator |
| M2 S1 与 spec 不同的地方 | 认可 S1 总结「自己的决定」1–11 和「和 spec 不一样的地方」1–3（`私有归档·2026-10-23-session-naming-m2-s1.md`）：env 在 `SessionService.launch()` 一处加，不存进会话；端口取实际监听的；`CliLocator`；设备没报 HOME 时路径写 `~/.vibench/bin/vibench`；`{{cliUsage}}` 的英文措辞放在模板最后；401 一律 `invalid_agent_credential`；404 写明是哪一个；CLI 版本号每次请求时读；下载接口的 `cli_unavailable`、`cli_binary_missing`；安装脚本里 CLI 失败不挡 Dispatcher；回环判断还看 Host 头和 `X-Forwarded-For`（tailscale 的 TCP 转发来源也是 127.0.0.1）；补装命令是安装脚本的 `--cli-only` 模式 | coordinator |
| e2e 跟上 M2（S1 交出） | `apps/e2e` 的 S18 照旧的会话说明写期望值，`VIBENCH_E2E=1` 时会失败；会话说明里 CLI 的路径固定在设备 HOME 下，而 e2e 的 Dispatcher 用真实 HOME、测试不能往真实的 `~/.vibench/bin` 写。都交给 E | coordinator |
| dev 的 4620 转发不在了（S1 发现） | `tailscale serve status` 只有 4621 和 5180，根 AGENTS.md 说 4620 常驻。属于用户的网络配置，coordinator 不动，告诉用户；M2 不碰 Orbit，不挡本期 | coordinator |
| `apps/server/.env.example` 落后（S1 发现） | 从 9 月 30 日起就缺 `VIBENCH_PUBLIC_URL` 等几项，S1 没有只补 `VIBENCH_CLI_BINARY`。范围外，告诉用户，不派任务 | coordinator |
| M2 W1 与 spec 不同的地方 | 认可 W1 总结的决定（`私有归档·2026-10-23-session-naming-m2-w1.md`）：已知路径时「刷新总结」「重试」都只重读同一个文件，不带 `relocate`；读已知文件失败时另给「重新查找」（带 `relocate`），否则文件删了或改名就没有出路；找到了的状态不放「重新查找」，照 PRD「以后再触发时直接重新读这个文件」；折叠时隐藏 YAML frontmatter，展开后原样显示 | coordinator |
| 重读时页面没有「正在读」（W1 交出） | 交给 S2：已知路径的刷新等读完再回答 `{ session }`，或读的过程中先写 `locating`，二选一写进 `server-api.md`；W2 按实际调整 | coordinator |
| M2 S2 与 spec 不同的地方 | 认可 S2 总结的决定（`私有归档·2026-10-23-session-naming-m2-s2.md`）：worktree Issue 结束后等主会话的总结找完再回收 worktree，最多多等 3 分钟（总结文件在 worktree 里）；执行旧规划会话的 plan 时，规划会话和原来的主会话两条都找；side 会话不带会话说明和 CLI 的 env；用户命令拿到 side 会话返回 409 `side_session`；已知路径的刷新等读完再回答，要 Side Agent 去找时写下 `locating` 就回答 | coordinator |
| Side Agent 的默认模型 id（S2 交出） | 默认 `claude-haiku-5-5` 要和设备的模型目录对得上，否则查找失败。V 实机时核对；对不上就记下实际 id，交回 S2 改默认值 | coordinator |
| M2 E 与 spec 不同的地方 | 认可 E 总结「自己的决定」1–9（`私有归档·2026-10-23-session-naming-m2-e.md`）：CLI 编译到本次运行的临时目录，`VIBENCH_CLI_BINARY` 指向它，不碰 `apps/cli/dist`；场景在消息里告诉 claude 这个路径，会话说明的文字只核对不运行；真实 `~/.vibench/bin/vibench` 存在且较旧时会被升级的残留风险写进 `stack.md`；`check-transcripts` 碰不到 side 会话，出现在列表里就不通过；S19 用原生记录数、权限模式、模型从外面看 Side Agent | coordinator |
| Side Agent 把别的会话的总结认成这条会话的（E 在 S19 实测发现） | 交回 S2：Server 只接受这条会话自己的工具调用（Write、Edit 等的路径，Bash 命令里出现的路径）或最后几段回复里出现过的路径，否则当 `not_found`；提示词也改成只认这条会话写过或提到的文件。确定的检查不依赖 Haiku 的判断。V 实机时专门核对一次「没写总结、仓库里有别的会话的总结」 | coordinator：真实仓库的 私有会话归档 下有几十份总结，并行会话又是 M2 的主要用法，误认会很常见 |
| e2e 现在花 Haiku 的额度（E 交出） | 接受。S5、S16–S19 和 Codex 的 C1、C4、C5 每次各起一到两次 Side Agent，已写进 `e2e-scenarios.md` 和 `apps/e2e/AGENTS.md` | coordinator |
| M2 W2 与 spec 不同的地方 | 认可 W2 总结的决定（`私有归档·2026-10-23-session-naming-m2-w2.md`）：提示词页不属于项目，Side Agent 的模型目录默认取一个在线的项目主设备的，有两台以上设备时可以切换；目录里没有的模型也能保存，页面给出警告，Server 也不校验；effort 可以不选（存 null）；已知路径重读时页面显示「正在重新读取文件…」 | coordinator |
| S2 返工的规则与漏判（S2 交出） | 认可：Side Agent 回答的路径，只有这条会话写过或改过（Write、Edit、MultiEdit、NotebookEdit，Codex 的 fileChange）、运行过的命令里出现过、或最后 3 段回复里提到过才接受；Read、Grep、Glob 不算；不满足记为没有找到，也不采用它给的 title；由 Adapter 的 `fileTraces` 给出写文件的痕迹。会漏判的写法（`cd kb/sessions && cat > x.md`、`$PWD/` 拼接、`~/` 开头、符号链接）收尾时记入 known-issues | coordinator |
| CLI 不在 PATH 上（M2 V 交出） | 安装只放到 `~/.vibench/bin/vibench`，不改 shell 的 PATH；会话说明写的是绝对路径，Agent 照着用。M2 spec「测试与验证」第 1 行的「`which` 能找到」收尾时改成「会话说明里的绝对路径可以执行」 | coordinator |
| M2 Q 的 S16 初轮超时（Q 交出） | 完整 e2e 初轮 134 通过 1 失败：S16 的执行模型验证完代码后多调了一次 AskUserQuestion 问要不要提交，等回合结束超时；同代码同断言定向复跑通过。是真实 claude 的波动，不是 M2 引入的，不派任务；再出现时收紧 S16 的提示词 | coordinator |
| M3 拆分 | H（契约、迁移、item 的名字和文件）先做；Server 线 S1（申请、开始、结论生效）→ S2（提交、产物、下载）先后做；C（CLI 两个命令）和 W1（表单、会话条、小卡片的登记、待处理区）在 H 签收后和 S1 并行；W2（验收记录、产物查看、提示词页）在 S2、W1 签收后；E 在 S2、C 签收后和 W2 并行；V、Q 用 Astra；三期都签收后 F 用 Astra 做总 plan 的整体走查 | coordinator：S1、S2 都改 `acceptance.ts`、`http/agent.ts`、`app.ts`，只能先后做；C 和 Web 只依赖 H 的契约 |
| M3 的子设备（PRD 13） | 沿用 M2 的决定，不碰 Orbit，只看自动测试；dev 的 4620 转发也不在 | coordinator（沿用用户 2026-10-24 对 M2 的决定） |
| M3 的文档 | H、S1、S2 写 `server-api.md` 各自的部分；W1、W2 写 `storybook.md`；E 写 `e2e-scenarios.md`。根 `AGENTS.md`「原样发送」加验收提示词、`kb/todo.md` 的勾选和新条目「自动返工加次数上限」（用户 2026-10-24 同意加）、MVP PRD 5.7 加指向 M3 spec 的一行、known-issues、next-up、勾选归 coordinator | coordinator |
| M3 H 与 spec 不同的地方 | 认可 M3 H 总结的决定（`私有归档·2026-10-23-session-naming-m3-h.md`）：`GET /api/issues/:issueId/acceptances` 返回 `{ acceptances }`，`POST /agent/v1/acceptance/submit` 返回 `{ acceptance }`，申请验收照 spec 不包一层；`MessageOrigin` 加 `acceptance`；三个新关注原因的清除动作加上 `merge`（符合「合并、新建会话启动成功清除任何关注」的现有规则）；plan 的写接口碰到产物的版本返回 409 `version_not_pending` | coordinator |
| dev-to-live 复制 `acceptanceRequest`（M3 H 交出） | 交给 S1：`cli/dev-to-live.ts` 的 `--fresh-data` 一并清掉 Issue 的 `acceptanceRequest`（它指向 dev 的会话）；顺手把 `packages/http` 里 `IssueStatus` 过时的注释（「Only draft, running and error occur so far」）改掉，单独提交 | coordinator |
| M3 C 与 spec 不同的地方 | 认可 M3 C 总结的决定（`私有归档·2026-10-23-session-naming-m3-c.md`）：本地检查一次列出全部问题；同一批里同名产物在本地拒绝；multipart 每个文件的 part 名是绝对路径，`names` 写明每个文件（含报告）对应的产物名；升级时 POST 只换二进制、不重新执行；选项重复给算用法错误；CLI 升到 0.2.0，dev 已重新编译 | coordinator |
| 提交的边界要 S2 定（M3 C 交出） | 交给 S2，定下后写进 `server-api.md`，coordinator 再告诉 C：报告算不算进 20 个文件；10 MB、50 MB 按 1024² 还是 10⁶；同一批里同名产物怎么处理；类型按扩展名判断（Bun 会把 `text/plain` 发成带 `charset=utf-8` 的） | coordinator |
| CLI 不再只读（M3 C 交出） | 根 `AGENTS.md` 模块表 `apps/cli` 一行的「只读」收尾时改为「查 Issue 的只读命令，加上验收会话申请和交结论的两个命令」；`server-api.md` 里同样的说法由 S1、S2 改 | coordinator |
| M3 S1 与 spec 不同的地方 | 认可 M3 S1 总结的决定（`私有归档·2026-10-23-session-naming-m3-s1.md`）：预检没过也建出验收会话，记为启动失败、Issue 出错，用 `POST /start` 重试这条验收会话（否则用户看不到提示，Issue 的重试又会从头重跑申请的会话）；Server 自己开始验收时用最早建的用户的设置渲染提示词、会话说明；Issue 接口对验收 Agent 配置只做形状检查，设备上有没有这个模型到开始验收时才查 | coordinator |
| 会话说明的申请用法按创建时的设置（M3 S1 交出） | 收尾时记入 known-issues：Issue 启动后才打开自动验收，已经在跑的会话的会话说明里没有申请命令，要用户提醒它或新建会话。开始验收前不查 worktree 目录、多用户用最早的用户两条不记（前者启动时照常失败可见，后者单用户产品） | coordinator |
| M3 W1 与 spec 不同的地方 | 认可 M3 W1 总结的决定（`私有归档·2026-10-23-session-naming-m3-w1.md`）：已启动的 Issue 打开编辑地址时变成「验收设置」页，入口在 Workbench「Issue 信息」新加的「Agent 验收」一行；不通过用红色，DESIGN 记为例外；待处理区的报告开头由 W1 先读批次（缺了就重读一次），推送失效仍归 W2。S1 允许已结束的 Issue 改验收设置而页面不给改：保持现状，重新打开的 Issue 仍要用这些设置 | coordinator |
| M3 S2 与 spec 不同的地方 | 认可 M3 S2 总结的决定（`私有归档·2026-10-23-session-naming-m3-s2.md`）：被接替的验收会话交结论返回 409（它的结论不会再生效）；产物名为空、含换行或同一批重复返回 422 `invalid_artifact_name`；C 交出的边界：报告不算进 20 个，MB 按 1024²，同一批同名拒绝，类型按扩展名，报告必须是 `.md`，和 CLI 0.2.0 的本地检查一致，C 不用改 | coordinator |
| S2 全仓复跑里 Web 的三个故事两轮都失败 | `页面/Issue › ReconnectInterruptFailure`、`页面/项目列表 › DeviceOffline`、`页面/提示词 › Customized` 两轮都失败，另有每轮不同的一个。交给 W2 查：提示词那个多半是 FakeServer 提示词没同步；另外两个查是不是 W1 的改动引起的，是就修，是负载下的偶发就写明证据 | coordinator |
| M3 E 与 spec 不同的地方 | 认可 M3 E 总结的决定（`私有归档·2026-10-23-session-naming-m3-e.md`）：S20 走两轮（取消、重复申请、先不交再交、不通过、返工、通过、人工验收），验收会话的第一条消息用场景自己保存的验收提示词（默认提示词会让 Agent 运行真实 HOME 下的 CLI 并触发它自我升级）；`check-transcripts` 按 `origin: acceptance` 照合并会话的规则核对；为了让「不通过」名副其实，场景先把文件改坏 | coordinator |
| 验收会话不肯交和事实相反的结论（M3 E 实测） | 这是好的行为，不改。V、Q、F 要演「不通过」时，让工作真的不满足验收标准 | coordinator |
| Mac 在 1:30–5:30 定时睡眠（M3 E 交出） | 这台 Mac 在这个时段会以过热为由睡下，`caffeinate` 拦不住，跑真实 claude 的任务会卡住。V、Q、F 避开这个时段；不改电源设置 | coordinator |
| 真实 `~/.vibench/bin/vibench` 的版本（M3 E 交出） | 现在是 0.1.0，checkout 是 0.2.0。验收会话照默认提示词会运行它并触发自我升级。V 开始前先运行 `pnpm --filter @vibench/cli install-local`，让它和 checkout 一致 | coordinator |
| Codex 传输测试并行时超时（多个任务交出） | `apps/dispatcher/test/codex-transport.test.ts` 一个用例在全仓并行时 5 秒超时，单独跑都通过，M2 S1、M3 S1、S2、E 都遇到。收尾时记入 known-issues | coordinator |
| Web 故事的偶发失败（M3 W2 查明） | `DeviceOffline`、`Customized`、侧栏 `Active` 的时间以模块加载为准，机器睡眠或跑得慢时会漂移（S2 的两轮机器分别睡了约 15、23 分钟）；`NewTemplateFilled` 是 E 撞上 W2 改到一半的工作区；`ReconnectInterruptFailure` 只在 `pnpm -r test` 里偶发，原因没抓到。都不是 W1 引起的，不阻塞 M3。收尾时把故事的时间基准和 `ReconnectInterruptFailure` 记入 known-issues | coordinator |
| dev 的 server 和 Storybook 在 05:30 唤醒时退出（M3 W2 发现） | exit 0，日志里没有停止命令，W2 在 05:40 用 `process-compose process start` 恢复。原因未查，和定时睡眠唤醒同时发生，收尾时告诉用户 | coordinator |
| 验收 Agent 的证据瑕疵（M3 V 交出） | 第二轮 Claude 验收会话用错了截图命令，桌面截图实际 1280×633，报告里没指出；整体结论仍正确。是 Agent 行为，不改产品；用户看验收报告时不能只信文字，要看产物 | coordinator |
| 本记录与 spec 冲突时 | 以本记录的「决定」为准 | coordinator |
| 总的 session 总结 | coordinator 收尾时写；每个任务另写自己的总结 | coordinator |

## 所有执行者先读

根 `AGENTS.md`、本记录、总 plan 全文、本期 spec 全文（M1 是 M1 spec，M2 是 M2 spec，M3 是 M3 spec）。

- H、S1、S2、S3 再读 `apps/server/AGENTS.md`（改表之前读「迁移」）、`kb/docs/server-api.md`。
- W1、W2、W3 再读 `apps/web/AGENTS.md`、`apps/web/DESIGN.md`、`kb/docs/storybook.md`。
- E 再读 `apps/e2e/AGENTS.md`、`kb/docs/e2e-scenarios.md`、`kb/docs/stack.md`、`kb/docs/claude-safety.md`。
- V、Q 读 `kb/docs/acceptance.md`、`kb/docs/stack.md`、`kb/docs/claude-safety.md`。
- M2：P 读 `apps/dispatcher/AGENTS.md`、`kb/docs/dispatcher-protocol.md`、`kb/docs/claude-safety.md`、`kb/docs/multi-device.md`；H、S1、S2 照上面 Server 的读，S1 再读 `kb/docs/multi-device.md`；C 读 `apps/dispatcher/AGENTS.md`（同样运行在 Bun 上）、`kb/docs/deployment.md`、`kb/docs/multi-device.md`；W1、W2 照上面 Web 的读；E、V、Q 照上面的读。
- M3：H、S1、S2 照上面 Server 的读；C 读 `apps/cli/AGENTS.md` 和 M2 C 的总结；W1、W2 照上面 Web 的读；E、V、Q、F 照上面的读。
- 每个任务读它依赖的任务的总结（M1 是 `私有归档·2026-10-23-session-naming-<任务>.md`，M2、M3 是 `私有归档·2026-10-23-session-naming-m2-<任务>.md`、`-m3-<任务>.md`），尤其是其中「交给后面任务的实际接口」。实际的名字、字段、错误码以总结和代码为准，不以 spec 为准。M2 的 spec 写在 M1 之前，它引用的函数和文件以 M1 之后的代码为准。

## 共同约束

- **只做分派给你的任务**：不开始下一项，不改本记录。
  - 原因：后一项要照前一项审过的实际结果来写。
- **不开 Herdr tab，不把写代码交给子 agent**：Claude Code 内置的只读子 agent（如 Explore）可以用来搜代码。需要新的上下文就回报 coordinator，由 coordinator 派。
  - 原因：你自己开的 tab，coordinator 跟踪不到。
- **只提交自己改的文件**：先 `git add <自己的文件>`，再用 `git commit -m ... -- <自己的文件>` 提交，提交前看 `git diff --cached --stat`。不用 `git add .`、`git add -A`、不带路径的 `git commit`。
  - 原因：两条线同时在这个 checkout 里工作，coordinator 的记录和 `kb/plans/2026-10-23-*.md` 平时就是未提交的。不带路径提交会把别人的文件一起提交。也不要还原、stash、checkout 别人未提交的内容。
- **不改写已有的提交**：不用 `git commit --amend`、`git rebase`、`git reset`，也不用 `git update-ref` 改 master。提交错了就再加一个提交来修正。
  - 原因：别的 agent 随时可能在你之后提交，改写会吞掉别人的提交。
- **并行期间不修别人的文件**：全仓 `pnpm typecheck` 或测试因为对方没做完的文件失败时，不要去改它。先跑自己包里的 typecheck 和测试，过一会儿再跑全仓的；还是失败就写进总结，交给 coordinator。
- **共享文件归 coordinator**：见「决定」里的文档一条。要改的内容写进总结的「交给 coordinator」。范围外发现的问题也写在那里，不要去修别人负责的目录。
- **`packages/protocol`、`packages/http` 和根目录配置文件**的改动各自单独提交，提交说明写明原因（根 AGENTS.md 规定）。
- **数据和逻辑先写行为测试，再写实现**，保留"先红后绿"的证据：命令、退出码、失败和通过的数量。界面用故事加断言验收。不主动跑 formatter 或 lint。
- **cc-format 钩子会重排整个文件**：Edit/Write 之后 cc-format 会格式化整个文件。改 `schema.ts`、`views.ts`、`migration.test.ts` 这类紧凑写法的已有文件时，用 Edit 改一行会带出上百行的格式改动。改完先看 `git diff --stat`；格式改动明显多于实际改动时，改用脚本修改这个文件（做法见 `tmp/2026-10-22-worktree-issues/h/edit-*.py`），让提交里只有实际改动。新文件照常用 Write。
- **删自己的临时文件不要用带通配符的 `rm`**：Claude Code 判断不了 `cd … && rm -f dir/*` 的目标，会弹确认框，没人回答就自动拒绝，任务卡几分钟。删证据目录里的文件用 Python 脚本或明确的文件名。
  - 原因：M2 W1 截图时卡在这样一个确认框上。
- **一次改动涉及 Server 的几个文件时，用一个脚本一起改**：dev 的 Server 在两次改动之间会自动重启，只改了一半时启动失败就退出。
  - 原因：M2 S2 分两条命令改 `service.ts` 和 `runtime.ts`，dev 的 Server 停了约 4 分钟。
- **测试不碰真实的仓库和用户目录**：git 的测试在临时目录里建仓库；`state_dir`、HOME 一律用临时目录。不往真实的 `~/.vibench/bin` 写，只有 M2 的 V 按自己一节运行 `install-local`。
  - 原因：dev 的 Dispatcher 正在用 `~/.vibench/`，用户的项目仓库是真实的。
- **dev 组**（正在运行，4629 控制端口）：
  - 不停 `server`、`web`、`dispatcher`，不 `down`，不碰 live（`pnpm live` 一律不用）。M2 的 P 例外，见 P 一节。
  - dev 的 Server 一改代码就自动重启，执行新迁移，所以 Server 代码不要长时间停在跑不起来的状态。迁移严格按 `apps/server/AGENTS.md`「迁移」：先对拷贝生成，再对 `data/dev.sqlite` 的拷贝演练，最后才放进 `drizzle/`。
  - Server 运行在 Node 的类型剥离上，不能用构造器参数属性、`enum`、`namespace`，写了就会让 dev 的 Server 停掉。发现 dev 的 `server` 已经停止（`process list` 里是 Completed），修好后用 `process-compose process start server` 恢复，写进总结。
  - Storybook 是 process-compose 的 storybook 组，现在在运行，共享实例 `http://127.0.0.1:4610`。Web 线直接用，交付时不要停它；没有运行时 `process-compose process start storybook`，卡住时 `process-compose process restart storybook`。
- **Claude 的进程一律走代理**（`kb/docs/claude-safety.md`）：只有 E、V、Q 跑真实的 claude，都经过 `pnpm e2e` 或 `pnpm stack` 的 Dispatcher。
- **复杂操作先写成脚本再执行**：脚本和证据放在 `tmp/2026-10-23-session-naming/<任务>/`，不在命令行里塞大段内联代码。
- **截图验收和真实走查之前，先跑 `agent-inspect-session.sh` 看 context 占用**：做了开发的执行者准备做实机验收时，如果超过 40%，回报 coordinator，由 coordinator 换新 tab，不要自己开。Storybook 的故事截图不算实机验收，照常做。V、Q 本来就是新的上下文，快用完时先把进度写进总结再告诉 coordinator。
- **释放自己启动的资源**：`pnpm stack`、额外的 Storybook、浏览器会话、临时仓库。浏览器用 `mac-dev-cleanup --only browser --min-age 2`，不要清别人的。
- **不读 `.live/` 里的敏感文件，不读 `.env`**（env 文件一律用 envops），不用 `git clean -x/-X`、`git stash --all`，不跑 docker，不 push，不 merge。

## 交付物

- **提交**：代码、测试和对应的模块文档在同一个提交里；`packages/protocol`、`packages/http` 单独提交。不为进度或总结单独提交。
- **总结**：`私有归档·2026-10-23-session-naming-<任务>.md`（任务名小写，如 `h`、`s1`；M2、M3 加前缀，如 `m2-h`、`m3-h`；整体走查是 `final`），和代码一起提交。V、Q 没有代码改动，总结留在工作区不提交，由 coordinator 收尾时提交。总结包括：
  - 做了什么、提交列表。
  - 先红后绿的证据和测试数量（命令、退出码、通过/失败数）。
  - 自己做的决定，以及和 spec 不一样的地方。
  - 没有验证的项。
  - 交给后面任务的实际接口（函数名、字段、错误码、FakeServer 的能力）。
  - 交给 coordinator：要写进共享文件的内容、对本记录决定的异议、范围外发现的问题。
- **证据**：脚本、日志、截图放在 `tmp/2026-10-23-session-naming/<任务>/`（M2、M3 是 `m2-<任务>`、`m3-<任务>`，整体走查是 `final`）。
- **tab 里的最后回复**：提交 hash（有的话）和总结路径。

## 任务

### M1

| 任务 | Agent 名 | 类型 | 依赖 | 范围 | 验证方式 |
|---|---|---|---|---|---|
| H | sn-m1-h-data | Claude Code | 无 | M1 spec 步骤 1、3，步骤 4 中给已有流程写 name/title/source 和 turnCount 的部分 | 行为测试先红后绿；迁移测试和 dev 库拷贝演练；Server 全量；全仓 typecheck；dev 的 Server 执行迁移后正常 |
| S1 | sn-m1-s1-create | Claude Code | H 签收 | 步骤 2、4：新建会话、改 title、会话说明 | 行为测试先红后绿；Server 全量；全仓 typecheck |
| S2 | sn-m1-s2-old | Claude Code | S1 签收 | 步骤 2、4：放开旧会话 | 同上 |
| S3 | sn-m1-s3-templates | Claude Code | S2 签收 | 步骤 2、4：返工模板和会话模板 | 同上 |
| E | sn-m1-e-e2e | Claude Code | S2 签收（和 S3 并行） | 「测试与验证」里的 `apps/e2e` 场景；`transcript-check` 改读 `source` | 新场景对真实 claude 跑通；`check-transcripts` 离线核对 |
| W1 | sn-m1-w1-bar | Claude Code | H 签收 | 步骤 5，步骤 6 中的会话条、小卡片和选中状态 | 故事断言；Web 全量测试；全仓 typecheck；故事截图 |
| W2 | sn-m1-w2-pane | Claude Code | W1 签收 | 步骤 6 中的会话栏和输入框 | 同上 |
| W3 | sn-m1-w3-dialog | Claude Code | W2 签收；接口以 S1、S3 的总结为准 | 步骤 7 | 同上 |
| V | sn-m1-v-accept | Astra | 以上全部签收 | 步骤 9：M1 PRD 验收标准的实机部分 | 每项的实机证据和已查看的截图；`check-transcripts` |
| Q | sn-m1-q-walk | Astra | 以上全部签收（和 V 并行） | 根 AGENTS.md 要求的合并前真实走查：`kb/docs/acceptance.md` 全部步骤和 `pnpm e2e` | 走查结论表、截图、`check-transcripts`、e2e 输出 |

#### H：HTTP 契约与 Server 数据层

**范围**：

- **`packages/http`**（单独提交）：M1 spec「HTTP 契约」全部。`Session` 去掉 `phase`，加 `name`、`title`、`source`、`sessionNote`、`turns`；`SessionSource`（M1 的四个取值，用 `Open<>` 留出 M2、M3 的取值）；删除 `SessionPhase`；`canResume` 和 `Issue.session` 的注释；`session_started` 活动的 `name?`、`phase?`；`PromptKey` 加 `session_note`、`rework`；`SessionTemplate`、`SessionTemplateList`、`SaveSessionTemplateInput`、`RenderedTemplate`；`CreateSessionInput`；改 title 的请求体类型。
- **迁移**：一个迁移做完「决定」里迁移那一条。严格按 `apps/server/AGENTS.md`「迁移」：先对拷贝生成，`INSERT INTO __new_… SELECT` 列全旧表的每一列；`test/migration.test.ts` 给 spec 列出的每一种回填写断言（`name`、`source` 的三种来源、`turnCount` 的计数、`title` 和 `sessionNote` 为 null）；对 `data/dev.sqlite` 的拷贝演练；最后放进 `drizzle/`，再换上新的 `schema.ts`。
- **写入**：`launch.ts` 的 `Append` 把 `phase` 换成 `name`、`title`、`source`；`prepareStart`（重试沿用会话上的值）、`prepareExecution`、`mergeSelected` 按 spec 写入；删除 `phaseOf`，`session_started` 活动写 `name`。`sessionNote` 先留 null，由 S1 写。
- **回合数**：`ingest.ts` 在 `applyView` 新插入 `turn_end` 条目时给 `turnCount` 加一，事件重发时不重复加。
- **视图**：`views.ts` 输出新字段、去掉 `phase`。旧会话的 `waitingForUser`、`canResume` 等语义不在这里改（S2）。
- **测试辅助**：`test/support` 里直接插入会话的地方补上必填列。
- **Web 和 e2e 的最小改动**：见「决定」。
- **文档**：`kb/docs/server-api.md` 写 Session 的新字段、name/title/source 的规则、`session_started` 活动的 `name`。

**不做**：新建会话、会话说明、放开旧会话、模板服务和任何新接口（S1–S3）；界面。

**完成标准**：
- `packages/http` 单独提交，说明里写明原因。
- 启动（有无 plan mode）、执行 plan、合并、重试后会话的 name/title/source，回合数（含事件重发不重复计数）各有行为测试，先红后绿。迁移测试通过，演练记录在证据目录。
- Server 全量测试通过，Web 的 `pnpm test` 通过（跑不了就写明原因，交给 W1），全仓 `pnpm typecheck` 通过。dev 的 Server 执行迁移后正常运行（看 `process-compose process logs server` 里的备份和迁移日志）。
- 总结里列出 `packages/http` 新增和改动的每个类型的实际名字和路径，交给 S1–S3 和 W1–W3。

#### S1：新建会话与会话说明

**范围**：

- **会话说明**：新文件 `domain/session-note.ts` 的 `composeSessionNote`；`PromptService` 的 `DEFAULTS` 加 `session_note`（英文，变量和示例值按 M1 spec）；`previousSessions` 的拼法按 spec。`prepareStart`、`prepareAppend` 写 `sessionNote`；`prepareStart`、`prepareResume`、`prepareAppend` 发给 Dispatcher 的 `systemAppend` 用 `joinAppend` 把两段接起来。
- **userId**：启动、执行 plan、合并、新建会话的接口把 userId 传到需要渲染提示词的地方。
- **新建会话**：`SessionService.createSession` 按 spec 的 8 步；`prepareAppend` 的 `planMode` 改为参数。`attention.ts`：`ATTENTION_ACTIONS` 加 `'append'`，`ACTIONS` 里每个原因都加上。
- **接口**：`POST /api/issues/:issueId/sessions`（请求体校验按 spec，`invalid_session_name` 422）、`PATCH /api/sessions/:sessionId`（空白当 null，推 `session.updated`）。
- **测试**：spec 步骤 2 的 `session-create.test.ts`、`session-note.test.ts`（含与 worktree 说明、子设备说明拼在一起，恢复和重试沿用原文），改 title 的测试。
- **文档**：`server-api.md` 的新建会话、改 title、会话说明、新错误码。

**不做**：旧会话的放开（S2）。新建会话只停主会话的进程这一点在 S1 实现，但"旧会话照常运行"的测试归 S2。模板（S3）。

**完成标准**：上面的测试先红后绿；执行 plan、合并的原有测试不改断言；Server 全量和全仓 typecheck 通过；总结写明接口的实际请求和响应、错误码，交给 W2、W3。

#### S2：放开旧会话

**范围**：M1 spec「逻辑变动」中旧会话的全部：

- `requireCurrent` 拆成 `requireOpen` 和 `requireCurrent`，按 spec 分配到各调用点。
- `prepareResume` 恢复旧会话时不调用 `markIssueRunning`，不结束主会话的等待。
- `toSessionView(row, ended, waitingForUser)` 的语义；`toIssueView` 传 `ended`；`issueView`、`sessionView` 对全部会话算 `waitingForSessions`。
- `endIssue` / `stoppable` 停掉 Issue 下所有活着的 coding 会话。
- `ingest.ts`：worktree Issue 的任意会话回合结束都返回 `idleSince`，交付探测仍然只看主会话。
- `recovery.ts`、`usage-limit.ts` 不变，加测试确认旧会话不自动恢复、不排定自动继续。
- 按 spec「风险与待定」检查 `inFlight` 的键都是按会话分的。
- 逐个过一遍 `isSuperseded` 和 `findSessionOfIssue` 的每个调用点，在总结里列出每处的判断（只有主会话才行，还是已经结束的 Issue 不行）。
- **测试**：spec 步骤 2 的 `old-sessions.test.ts`。
- **文档**：`server-api.md` 的主会话与旧会话规则、旧会话碰到额度上限的有意简化、「Dispatcher 重启之后」里旧会话的行为。

**完成标准**：同 S1。

#### S3：返工模板与会话模板

**范围**：`PromptService` 的 `DEFAULTS` 加 `rework`（默认 name `rework`，变量按 spec）；`templateValues(tx, issueId)`；`SessionTemplateService` 的 `list`、`create`、`update`、`delete`、`render`；接口 `GET`/`POST /api/session-templates`、`PUT`/`DELETE /api/session-templates/:id`、`POST /api/issues/:issueId/session-templates/:id/render`；`template_title_taken` 409。测试覆盖：内置模板能改不能删、用户模板增删改、重名、空白和未知变量、render 的变量取值（没有 plan、没有主会话时）。文档：`server-api.md` 的模板接口。

**完成标准**：同 S1。

#### E：联调场景

**范围**：

- `apps/e2e` 加 M1 spec「测试与验证」最后一段的场景：新建会话、在旧会话里发消息。核对真实 claude 收到的第一条消息与请求里的文字逐字相同，系统说明里有会话说明；旧会话进程不在时先恢复再收到消息，主会话不受影响。
- `apps/e2e/src/transcript-check.ts` 和 `types.ts` 改为按 `source` 认出合并会话；`manual` 会话的第一条消息按用户原文核对。用 `tmp/2026-10-22-worktree-issues/v/` 归档的日志离线重新核对，结果应全部通过。
- `kb/docs/e2e-scenarios.md` 登记。

**怎么跑**：只跑新场景（`VIBENCH_E2E=1`，按 `apps/e2e/AGENTS.md`），完整的 `pnpm e2e` 留给 Q。跑之前确认 `~/.halt.claude` 不存在。

**完成标准**：新场景对真实 claude 跑通，输出存证据目录；离线核对通过；`apps/e2e` 的 typecheck 和单元测试通过。

#### W1：名字替换、会话条与小卡片

**范围**：

- **名字替换**（spec 步骤 5）：删除 `lib/phases.ts`；`IssueActivity.tsx`、`IssueCard.tsx`、`PendingAction.tsx`、`EarlierSession.tsx`、`lib/activities.ts`（`data.name ?? data.phase`）、`lib/workbench.ts`（`sessionNameOf`）、手机 `IssuePage.tsx` 改为显示 name；`handoverNote` 按 `source` 写三种文案。
- **会话条和小卡片**：`SessionBar.tsx`、`SessionCard.tsx`，放进 `IssueColumn.tsx`。状态灯、等你回答的点（旧会话也亮）、「当前」标记、选中滚动、「+」按钮（W1 只放按钮和回调，弹层由 W3 接上）。小卡片的 title（无 title 时第一条消息的第一行）、回合数、时间、结果、实时尾行、等你回答。
- **选中状态**：`WorkbenchPage.tsx` 改用网址参数 `session` 代替 `pinned`；切换 Issue 清掉参数；`frame.locate`、`frame.reply` 改写参数；点小卡片设置参数并打开会话栏。会话栏顶部的 Tab 暂时保留，读同一个选中状态，由 W2 去掉。
- **FakeServer**：会话带 name、title、source、turns、sessionNote，能演出多条会话、旧会话有提问。
- **故事和断言**：M1 spec「测试与验证」3–5 行中会话条和小卡片的每种状态；名字替换涉及的已有故事改断言。
- **文档**：`kb/docs/storybook.md`。

**完成标准**：新故事都有断言；`apps/web` 的 `pnpm test` 全量通过；全仓 typecheck 通过；故事截图在证据目录，并且自己看过。

#### W2：会话栏

**范围**：`SessionPane.tsx` 去掉 `SessionTabs` 和旧会话的禁用输入框、「只能查看」横幅；`SessionHeader`（`#n name`、「当前 / 较早的会话」和「回到主会话」、可编辑的 title、时间、Agent 配置、设备、`SessionConfiguration` 里的会话说明）；`Composer` 和 `use-desk-actions.ts` 改为接收明确的 `session`，旧会话上方的提示，重试和额度继续只对主会话出现；旧会话的提问和 plan 用 `QuestionCard`、`PlanCard`，主会话仍用 `RequestMarker`。API client 的改 title；FakeServer 支持改 title，旧会话发消息、回答、打断、恢复。故事和断言覆盖 spec「会话栏」的每种状态。文档 `storybook.md`。

**完成标准**：同 W1。

#### W3：新建会话弹层与提示词页

**范围**：`NewSessionDialog.tsx`（spec「新建会话」全部，包括换模板前确认覆盖、409 `issue_busy` 时变成「打断并新建」、不能新建时的提示照执行 plan），接到 W1 的「+」；`PromptsPage.tsx` 列出内置的会话说明和返工，新增「会话模板」区；API client 的新建会话和模板接口、`useSessionTemplates`；FakeServer 支持新建会话和模板。接口以 S1、S3 的总结为准；S3 还没签收时先照 H 的契约做 FakeServer，S3 签收后 coordinator 会告诉你实际差异。故事和断言覆盖 spec「测试与验证」7、8、12 行中 Storybook 的部分。文档 `storybook.md`。

**完成标准**：同 W1。

#### V：M1 实机验收

**目标**：在真实的 Server、编译出的 Dispatcher 二进制、真实的 claude 和浏览器里，逐项确认 M1 PRD「验收标准」1–15 中需要实机的部分（spec 步骤 9 列的 7–11、13、15 必做；其余能在实机看到的也看，看不到的引用自动测试和故事）。只验收，不改产品代码。

**环境**：只用 `pnpm stack`，状态文件和日志放在 `tmp/2026-10-23-session-naming/v/`，浏览器 session 名 `sn-m1-v`。Q 同时在用另一个 state，不要动它的。第 2 项（已有会话补上 name）在 stack 的空库里看不到，用 H 的迁移测试和 dev 库演练记录核对，写明来源。

**发现缺陷**：不修产品代码。写清复现步骤、页面与核对结果、日志位置，在总结的「交给 coordinator」里列出，并在 tab 里的最后回复中说明。coordinator 派原任务的 agent 修，修完你再复验对应项。

**完成标准**：每项写结论（通过、失败、阻塞、未执行、不适用），有已查看的截图或核对输出；`check-transcripts --agent claude` 的结果；按 `acceptance.md`「结束时的清理」清理并核对；总结 `私有归档·2026-10-23-session-naming-v.md`。

#### Q：M1 合并前真实走查

**目标**：M1 改了 Server 的会话逻辑，按根 AGENTS.md，要按 `kb/docs/acceptance.md` 对着真实的 claude 走查一次，确认原有行为没有退化。只走查，不改产品代码。

**范围**：先在最终版本上跑全仓 `mise exec -- pnpm test` 和 `mise exec -- pnpm typecheck`，记下数量；`acceptance.md`「什么时候做哪一种」要求的全部内容，包括 Claude 的 `pnpm e2e`（含 E 新加的场景）和「走查步骤」1–18；`stack check-transcripts --agent claude`。状态文件、日志在 `tmp/2026-10-23-session-naming/q/`，浏览器 session 名 `sn-m1-q`。

**发现缺陷**：同 V。另外区分是不是这次改动引入的。

**完成标准**：按 `acceptance.md`「做到什么程度算通过」写结论表；清理并核对；总结 `私有归档·2026-10-23-session-naming-q.md`。

### M2

M1 于 2026-10-24 签收后按实际代码定稿。本期的总结写在 `私有归档·2026-10-23-session-naming-m2-<任务>.md`（如 `m2-p`、`m2-s1`），证据放在 `tmp/2026-10-23-session-naming/m2-<任务>/`。M2 spec 下称"M2 spec"。

| 任务 | Agent 名 | 类型 | 依赖 | 范围 | 验证方式 |
|---|---|---|---|---|---|
| P | sn-m2-p-env | Claude Code | 无 | M2 spec 步骤 1、2：协议 v9 的 `env`，Dispatcher 把它传进 Claude 和 Codex | 行为测试先红后绿；protocol、Dispatcher 全量；全仓 typecheck；dev 的 server 和 dispatcher 在 v9 上连通 |
| H | sn-m2-h-data | Claude Code | 无（和 P 并行） | 步骤 3、5，步骤 4、6 中排除 side 会话的部分 | 行为测试先红后绿；迁移测试和 dev 库拷贝演练；Server 全量；全仓 typecheck；dev 的 Server 执行迁移后正常 |
| S1 | sn-m2-s1-agent | Claude Code | P、H 返工签收 | 步骤 4、6：凭据、env 注入、网关记录回环、`{{cliUsage}}`、`/agent/v1`、CLI 下载、安装脚本 | 行为测试先红后绿；Server 全量；全仓 typecheck |
| C | sn-m2-c-cli | Claude Code | H 签收（和 S1 并行） | 步骤 7：`apps/cli`；live 编译 CLI | 对假 Server 的命令测试先红后绿；CLI 全量；全仓 typecheck；编译产物能运行 |
| W1 | sn-m2-w1-summary | Claude Code | H 返工签收（和 S1、C 并行） | 步骤 8 中会话栏的总结一块和小卡片 | 故事断言；Web 全量；全仓 typecheck；故事截图 |
| S2 | sn-m2-s2-summary | Claude Code | S1 签收 | 步骤 4、6：`SummaryService`、找总结提示词、Side Agent 设置、刷新接口 | 行为测试先红后绿；Server 全量；全仓 typecheck |
| W2 | sn-m2-w2-prompts | Claude Code | S2、W1 签收 | 步骤 8 中提示词页的找总结和 Side Agent 设置；FakeServer 的提示词跟上 S1、S2 | 同 W1 |
| E | sn-m2-e-e2e | Claude Code | S2、C 签收（和 W2 并行） | `check-transcripts` 认识 side 会话；联调场景：真实 claude 会话里运行 CLI、找总结 | 新场景对真实 claude 跑通；`check-transcripts` 离线核对 |
| V | sn-m2-v-accept | Astra | 以上全部签收 | 步骤 10：M2 PRD 验收标准的实机部分 | 每项的实机证据和已查看的截图；`check-transcripts` |
| Q | sn-m2-q-walk | Astra | 以上全部签收（和 V 并行） | 合并前真实走查：`kb/docs/acceptance.md` 全部步骤和 `pnpm e2e` | 走查结论表、截图、`check-transcripts`、e2e 输出 |

#### P：协议 v9 与 Dispatcher 的 env

**范围**：

- **`packages/protocol`**（单独提交）：按 M2 spec「数据变动 · 协议」。顺序是 `fixtures/` 和测试 → zod 定义 → `pnpm gen:schema`。`session.start` 的 `env` 只接受 `VIBENCH_` 开头的名字，其他名字（`PATH`、`HTTP_PROXY` 等）校验失败；`PROTOCOL_VERSION` 改为 9，`hello`、`welcome` 等带版本号的示例跟着改。
- **Dispatcher**：`session-manager.ts` 把 `payload.env` 放进打开会话的选项；Claude 的 `sdk-driver.ts` 合并进 SDK 的 `env`，代理变量仍由 `claudeEnvironment` 决定；Codex 的 `transport.ts` 在 `spawn` 时合并进进程环境，`TransportFactory` 多接 env。测试：payload 的 env 出现在 Claude 和 Codex 的子进程环境里；恢复时同样带上。
- **文档**：`kb/docs/dispatcher-protocol.md` 写明 env 的用途、`VIBENCH_` 前缀的限制和 v9。
- **dev 切到 v9**：提交后 dev 的 Server 和 Dispatcher 版本不同就连不上。查 `process-compose.yaml` 里两者怎么运行：Server 没有自动重启就 `process-compose process restart server`，然后 `process-compose process restart dispatcher`（这会结束 dev 里的 claude 进程，本任务允许），确认设备在 `GET /api/devices` 里在线。再运行 `pnpm --dir apps/dispatcher build`，让 dev Server 的 `/dispatcher/download` 下发 v9 的二进制，供子设备自动升级。Orbit 在线时确认它升级后重新连上；不在线就写明。

**不做**：Server 发 env（S1）。

**完成标准**：行为测试先红后绿；`packages/protocol` 和 `apps/dispatcher` 全量通过；全仓 typecheck 通过；dev 在 v9 上连通的证据。

#### H：HTTP 契约、迁移与排除 side 会话

**范围**：

- **`packages/http`**（单独提交）：M2 spec「数据变动 · HTTP 契约」全部：`Session.summary` 和 `SessionSummary`；`SideAgentSettings` 和保存它的请求体；新文件 `agent.ts`（`AgentIssue`、`AgentSessionSummary`、`AgentSessionDetail`、`AgentMessage`、`AgentPlan`，字段照 PRD 命令表的输出写全，C 照它渲染）；`PromptKey` 加 `summary_locator`；`SessionSource` 加 `summary`；刷新总结的请求体 `{ relocate?: boolean }`。
- **迁移**：一个迁移做完 M2 spec「数据变动」里 `sessions` 的七列和 `side_agent_settings` 表。严格按 `apps/server/AGENTS.md`「迁移」，对 `data/dev.sqlite` 的拷贝演练；`test/migration.test.ts` 加断言（旧会话的 summary 各列为 null、`summaryTruncated` 为 0）。
- **视图**：`toSessionView` 输出 `summary`，`summaryStatus` 为 null 时是 null。
- **排除 side 会话**：`queries.ts` 的 `findSessionOfIssue`、`sessionsOfIssue` 加 `role = 'coding'`；逐个检查直接按 `issueId` 查 `sessions` 的地方（`workbench.ts`、`waiting.ts`、`usage-limit.ts` 等，`grep "from(sessions)"`），该排除的排除，在总结里列出每一处的判断；`ingest.ts`、`activity-events.ts` 对 side 会话照常存事件，但不记 Issue 活动、不改 Issue 状态、不触发关注、不做探测。`side-sessions.test.ts`：直接插入一条 side 会话，验证它不成为主会话、不在 `issue.sessions` 和会话序号里、事件不产生关注和活动。
- **`prompts.ts`**：只让类型接受 `summary_locator`，默认内容和服务由 S2 加（照 M1 H 的 `ServedKey` 做法）。
- **`apps/web`** 只做让全仓 typecheck 通过的最小改动（FakeServer 和 fixtures 补 `summary: null`），不做界面。
- **文档**：`kb/docs/server-api.md` 的 Session 字段、side 会话不出现在会话列表里。

**不做**：凭据和 `/agent/v1`（S1），找总结（S2）。

**完成标准**：同 M1 的 H：行为测试先红后绿；迁移测试和演练记录；Server 全量；全仓 typecheck；dev 的 Server 执行迁移后正常。

#### S1：凭据、`/agent/v1`、CLI 下载与安装

**范围**：M2 spec「逻辑变动 · Server」中的：

- `gateway.ts` 在升级连接时记下是否回环，提供 `isLoopback(deviceId)`。
- 新文件 `domain/agent-access.ts`：`cliCredential`、`verifyCredential`（`timingSafeEqual`）、`agentEnv(deviceId, sessionId)`。
- `launch.ts` 所有发 `session.start` 的路径（启动、恢复、重试、新建会话、执行 plan、合并）都带 `env`；恢复和重试注入同一个凭据。
- `session-note.ts` 新变量 `{{cliUsage}}`：可用时是 CLI 的绝对路径（设备上报的 `home` 加 `/.vibench/bin/vibench`）和命令表，不可用时是一句「本会话不能使用 vibench 命令」；`SESSION_NOTE_DEFAULT` 加上它。
- 新文件 `http/agent.ts`，挂在 `/agent/v1`，五个路由、中间件、401 `invalid_agent_credential`、别的 Issue 的数据一律拿不到、每个响应带 `X-Vibench-Cli-Version`。
- 新文件 `http/cli-download.ts` 和 `config.cliBinary`（`VIBENCH_CLI_BINARY`，默认 `apps/cli/dist/vibench`）。CLI 的版本号见「决定」。
- `http/dispatcher-install.ts`：安装脚本下载 Dispatcher 之后再下载 CLI，校验 sha256，放到 `$HOME/.vibench/bin/vibench`。
- `agent-api.test.ts` 按 M2 spec 步骤 4。
- `AgentSessionSummary.summaryFirstSentence` 用 H 返工写的那个取第一句的函数（见「决定」），不要另写一份。
- **文档**：`kb/docs/server-api.md` 的 `/agent/v1`、env 注入和 CLI 下载；`kb/docs/multi-device.md` 的 CLI 安装和升级，包括已经配对的设备怎么补装 CLI（见「决定」）。

**会弄红别人的测试**：改了 `SESSION_NOTE_DEFAULT` 之后，`apps/web/test/fake-prompts.test.ts`（逐字对照 Server 的默认内容）会失败，由 W2 同步，不要去改 `apps/web`，在总结里写明。

**不做**：找总结（S2），`apps/cli`（C）。

**完成标准**：同 M1 的 S1。

#### C：命令行工具 `apps/cli`

**范围**：M2 spec「逻辑变动 · CLI」全部：

- 新包 `apps/cli`，运行在 Bun 上，依赖用 `pnpm add`，`package.json` 的 `version` 从 `0.1.0` 开始，脚本 `build`、`test`、`typecheck`、`install-local`。根目录配置要改时单独提交。新增 `apps/cli/AGENTS.md`：怎么运行、测试、编译，改了 CLI 要升 `version`。
- `src/main.ts`（五个命令、`--json`、PRD 的几种错误和非零退出，读不到环境变量时提到 Codex 的 `shell_environment_policy`）、`src/client.ts`（直连不走代理，先实测 Bun 的 `fetch` 怎么才不读 `HTTP(S)_PROXY`，超时 15 秒；新 CLI 碰到旧 Server 没有的接口时提示「Server 版本较旧」）、`src/update.ts`（只升不降、校验、原子替换、重新执行；源码模式不升级；防止下发的二进制版本号没变时反复升级）。
- 渲染照 `@vibench/http` 的 `agent.ts`；接口照 M2 spec，S1 还没签收时以 spec 为准，S1 签收后 coordinator 告诉你实际差异。
- `apps/cli/test`：对一个假 Server 测每个命令的输出和退出码、缺环境变量、凭据错误、升级。
- **live 编译 CLI**：`pnpm live build` 同时编译 CLI，`process-compose.live.yaml` 把 `VIBENCH_CLI_BINARY` 指向编译产物。改之前读 `kb/docs/deployment.md`，用 `deploy/test` 的测试验证，**不运行任何 `pnpm live` 命令**。文档 `kb/docs/deployment.md`。

**不做**：Server 的接口（S1）。不往真实的 `~/.vibench/bin` 安装，`install-local` 用临时 HOME 测；真实安装由 V 做。

**完成标准**：命令测试先红后绿；`apps/cli` 全量通过；全仓 typecheck；`pnpm --filter @vibench/cli build` 编译出的二进制在临时 HOME 下能运行并给出「只能在 Vibench 启动的会话里使用」；deploy 测试通过。

#### W1：会话栏的总结与小卡片

**范围**：M2 spec「逻辑变动 · Web」中的：`SessionHeader` 按 `session.summary` 的五种状态显示总结一块（从没找过时只有「查找总结」按钮；markdown 用现有的渲染，默认折叠），「刷新总结」「重试」「查找总结」调用 `POST /api/sessions/:id/summary/refresh`（找不到或出错后再找时带 `relocate`，规则照 spec 写清楚）；`SessionCard` 有 summary 时结果一栏显示 `summary.firstSentence`（由 Server 算好，见「决定」，Web 不自己截）；API client 的刷新；FakeServer 能演出总结的五种状态和刷新的过程。手机页面不显示总结（PRD「不做的事」），共用组件时注意。故事和断言，文档 `kb/docs/storybook.md`。接口以 H 的契约为准，S2 签收后 coordinator 告诉你实际差异。

**不做**：提示词页（W2）。

**完成标准**：同 M1 的 W1。

#### S2：找总结

**范围**：M2 spec「逻辑变动 · Server」中的 `domain/summary.ts`（`SummaryService` 全部：串行、已知路径直接重读、起 side 会话、解析、路径必须在 `cwd` 里、补 title、`failed` 的几种原因含 Claude 保护暂停、3 分钟超时、三个触发点、每次变化推 `session.updated`）；`prompts.ts` 的 `summary_locator` 默认内容和变量、`SideAgentSettingsService`；路由 `POST /api/sessions/:id/summary/refresh`、`GET/PUT /api/side-agent-settings`。`summary.test.ts` 按 M2 spec 步骤 4。side 会话要不要带会话说明和 CLI 的 env，由你定，写进总结。用户命令接口拒绝 side 会话（见「决定」）。起停 side 会话不要直接复用 `prepareStart`、`prepareAppend`、`applyStartOutcome`，原因见 M2 H 总结「交给后面任务的实际接口」。文档 `kb/docs/server-api.md` 的总结规则。

**会弄红别人的测试**：`summary_locator` 的默认内容同样由 W2 同步到 FakeServer。

**完成标准**：同 M1 的 S1。

#### W2：提示词页的找总结与 Side Agent 设置

**范围**：`PromptsPage` 列出「找总结」提示词，下面放 Side Agent 的模型设置（复用 `AgentSelector`，只能选 Claude）；API client 和缓存；FakeServer 的提示词跟上 S1 的 `SESSION_NOTE_DEFAULT` 和 S2 的 `summary_locator`（`fake-prompts.test.ts` 恢复通过），以及 Side Agent 设置；W1 按 H 契约做的刷新接口如与 S2 的实际不同，一并改。故事和断言，文档 `kb/docs/storybook.md`。

**完成标准**：同 M1 的 W1。

#### E：联调场景与 `check-transcripts`

**范围**：

- `transcript-check.ts` 认识 side 会话（`role: 'side'`、`source: 'summary'`）：照实际情况定怎么核对或跳过，仍然严格，不认识的不放过。
- 新联调场景：真实 claude 会话里 Agent 运行 `vibench issue`、`sessions`、`plan`，输出与 Issue 一致；会话写一份总结文件后新建会话，被接替的会话找到总结、显示路径；side 会话不在会话列表里；在会话之外运行 CLI 失败。CLI 二进制怎么放到 Agent 能用的位置、`pnpm e2e` 和 `pnpm stack` 要不要编译 CLI 并设置 `VIBENCH_CLI_BINARY`，由你按 `apps/e2e/AGENTS.md` 定，不往真实的 `~/.vibench/bin` 写；做法写进 `kb/docs/stack.md`，V、Q 要照着用。
- 文档 `kb/docs/e2e-scenarios.md`、`kb/docs/stack.md`。

**完成标准**：新场景对真实 claude 跑通；`apps/e2e` 默认测试通过；全仓 typecheck；`check-transcripts` 对新场景的归档离线核对通过。

#### V：M2 实机验收

**目标**：在真实的 Server、编译出的 Dispatcher 和 CLI、真实的 claude 和 Codex、浏览器里，逐项确认 M2 PRD「验收标准」1–12 的实机部分（M2 spec 步骤 10）：claude 和 Codex 的会话里各运行一次全部 CLI 命令；写一份总结后新建会话，核对总结的显示、刷新、没找到、补 title；side 会话不出现在会话条上。只验收，不改产品代码。

**环境**：只用 `pnpm stack`（CLI 的做法照 E 写进 `kb/docs/stack.md` 的），状态文件和日志放在 `tmp/2026-10-23-session-naming/m2-v/`，浏览器 session 名 `sn-m2-v`，不动 Q 的。第 1 条主设备的部分：在主设备上运行 `pnpm --filter @vibench/cli install-local`，确认 `~/.vibench/bin/vibench` 可用。子设备（第 1、4 条）不碰 Orbit，只看自动测试，见「决定」。

**另外专门核对**（来自开发中的决定）：

- 提示词页的 Side Agent 设置：默认的 `claude-haiku-5-5` 在真实的模型目录里有没有（没有时页面会警告），找总结的 side 会话实际用的模型。对不上就记下实际 id。
- 误认：一条会话没写总结，而仓库里有别的会话刚写的总结时，它的结果是「没有找到总结」（S2 返工的规则）。
- 第 7 条（升级）：能在不改仓库文件的前提下实测就实测（比如在临时目录编一个版本号更低的 CLI），否则引用 C 的二进制升级测试，写明来源。
- 重读：改了总结文件后「刷新总结」显示新内容，页面在读的时候有提示，不再起 side 会话。

**发现缺陷**、**完成标准**：同 M1 的 V，总结 `私有归档·2026-10-23-session-naming-m2-v.md`。

#### Q：M2 合并前真实走查

同 M1 的 Q：全仓 test 和 typecheck；`acceptance.md` 要求的全部内容，包括 Claude 的 `pnpm e2e`（含 E 新加的场景）和走查步骤 1–18；`check-transcripts --agent claude`。另外区分问题是不是这次改动引入的。状态文件、日志在 `tmp/2026-10-23-session-naming/m2-q/`，浏览器 session 名 `sn-m2-q`，总结 `私有归档·2026-10-23-session-naming-m2-q.md`。

### M3

M2 于 2026-10-24 签收后按实际代码定稿。本期的总结写在 `私有归档·2026-10-23-session-naming-m3-<任务>.md`，证据放在 `tmp/2026-10-23-session-naming/m3-<任务>/`。M3 spec 下称"M3 spec"。

| 任务 | Agent 名 | 类型 | 依赖 | 范围 | 验证方式 |
|---|---|---|---|---|---|
| H | sn-m3-h-data | Claude Code | 无 | M3 spec 步骤 1、3；`issue-items.ts` 带上 `name` 和 `file`；Issue、Session 视图的新字段 | 行为测试先红后绿；迁移测试和 dev 库拷贝演练；Server 全量；全仓 typecheck；dev 的 Server 执行迁移后正常 |
| S1 | sn-m3-s1-flow | Claude Code | H 签收 | 步骤 2、4 中的申请、登记、开始、取消、结论生效：`acceptance.ts` 的申请和结论部分、`service.ts` 的触发、`activity-events.ts`、`attention.ts`、`categories.ts`、提示词、会话说明、Issue 的验收字段、取消接口、`/agent/v1/acceptance/request` | 行为测试先红后绿；Server 全量；全仓 typecheck |
| C | sn-m3-c-cli | Claude Code | H 签收（和 S1 并行） | 步骤 5：两个 CLI 命令 | 对假 Server 的测试先红后绿；CLI 全量；全仓 typecheck |
| W1 | sn-m3-w1-flow | Claude Code | H 签收（和 S1、C 并行） | 步骤 6 中的 Issue 表单、会话条的着色和「待验收」、小卡片的登记和取消、待处理区的三种卡片 | 故事断言；Web 全量；全仓 typecheck；故事截图 |
| S2 | sn-m3-s2-submit | Claude Code | S1 签收 | 步骤 2、4 中的提交：`/agent/v1/acceptance/submit`、产物和文件的存储、批次接口、文件下载 | 行为测试先红后绿；Server 全量；全仓 typecheck |
| W2 | sn-m3-w2-record | Claude Code | S2、W1 签收 | 步骤 6 中的验收记录、产物查看、会话栏的报告和产物、小卡片的结论和缩略图；提示词页的「验收」提示词；FakeServer 的提示词跟上 S1 | 同 W1 |
| E | sn-m3-e-e2e | Claude Code | S2、C 签收（和 W2 并行） | M3 spec「测试与验证」末尾的联调场景；`check-transcripts` 认识 `source: 'acceptance'` | 新场景对真实 claude 跑通；`check-transcripts` 离线核对 |
| V | sn-m3-v-accept | Astra | 以上全部签收 | 步骤 8：M3 PRD 验收标准的实机部分 | 每项的实机证据和已查看的截图；`check-transcripts` |
| Q | sn-m3-q-walk | Astra | 以上全部签收（和 V 并行） | 合并前真实走查：`kb/docs/acceptance.md` 全部步骤和 `pnpm e2e` | 走查结论表、截图、`check-transcripts`、e2e 输出 |
| F | sn-final-walk | Astra | M3 签收 | 总 plan 步骤 4：整体走查总 plan 的 PRD 验收标准 1 | 走查记录、截图、`check-transcripts` |

#### H：HTTP 契约、迁移与 item 的名字和文件

**范围**：

- **`packages/http`**（单独提交）：M3 spec「数据变动 · HTTP 契约」全部：`Issue` 的五个验收字段；`Session.acceptance`；`plans.ts` 改名 `items.ts`、旧文件一行重新导出，`IssueItemType` 加 `artifact`、`IssueItem.name`、版本的 `file`；`AcceptanceBatch`、`ArtifactRef`；三个关注原因；两个活动类型；`PromptKey` 加 `acceptance`；`SessionSource` 加 `acceptance`；Issue 创建和修改的请求体加验收字段；`agent.ts` 加两个验收命令的响应类型（`{ registered, requestedAt }`、提交成功的回答，形状由你定，写进总结）。
- **迁移**：一个迁移做完 M3 spec「数据变动」：`issues` 五列、`acceptance_submissions`、`issue_items.name` 和唯一索引、`issue_item_files`。严格按 `apps/server/AGENTS.md`「迁移」，对 `data/dev.sqlite` 的拷贝演练；`test/migration.test.ts` 断言已有 Issue 的 `autoAcceptance` 是 0、plan item 的 `name` 是 null。常量：`ISSUE_ITEM_TYPES`、`ATTENTION_REASONS`、`ACTIVITY_KINDS`、`SESSION_SOURCES`。
- **读取**：`issue-items.ts` 的 `listIssueItems`、`versionViews` 带上 `name` 和 `file`；逐个确认 plan 相关的函数只找 `type = 'plan'`，在总结里列出每一处；Issue 视图输出验收字段（创建和修改的写入归 S1），Session 视图输出 `acceptance`（没交过时 null）。
- **`prompts.ts`**：只让类型接受 `acceptance`，默认内容由 S1 加（照 M1、M2 H 的 `ServedKey` 做法）。
- **`apps/web`** 只做让全仓 typecheck 通过的最小改动。
- **文档**：`kb/docs/server-api.md` 的新字段。

**完成标准**：同 M1 的 H。

#### S1：申请、开始与结论生效

**范围**：M3 spec「逻辑变动 · Server」中除提交以外的部分：

- `domain/acceptance.ts` 的 `requestAcceptance`、`cancelRequest`、`settleAfterTurn`（测试里直接插入 `acceptance_submissions` 行来演三种结论）。能不能申请的判断写成一个函数，会话说明也用它。
- `service.ts`：申请会话回合正常结束且空闲时开始验收（走 M1 新建会话的内部函数，`source: 'acceptance'`，Agent 配置取 Issue 的验收设置，第一条消息用「验收」提示词渲染，时间线 `origin: 'acceptance'`）；回合出错、被打断、撞额度、会话结束或失败时取消登记；还有待回答的请求时等下一次。开始验收会接替申请的会话，M2 的找总结会照常去找它的总结。
- `activity-events.ts`、`attention.ts`（三个原因，`PRIORITY` 1，`reasonStillApplies`）、`categories.ts`（进 `pending_acceptance` 时类别到 `in_review`，之后发消息回到 running）。
- `prompts.ts`：`acceptance` 的默认内容（英文，PRD 的五步）和变量；返工的 `lastAcceptanceReport`。**申请会话的总结路径**在开始验收时多半还没找到（M2 的找总结是异步的），这个变量没有值时怎么写由你定，比如提示 Agent 用 `vibench session <n>` 再看。
- `session-note.ts` 的 `{{cliUsage}}`：能申请的会话多出 `vibench acceptance request` 和什么时候申请；验收会话多出 `vibench acceptance submit`。
- Issue 的创建和修改接口：验收字段、Agent 配置预检、`autoAcceptance` 为 true 而验收标准为空时 422。
- `DELETE /api/issues/:issueId/acceptance-request`；`POST /agent/v1/acceptance/request`。
- `cli/dev-to-live.ts` 的 `--fresh-data` 清掉 `acceptanceRequest`；`packages/http` 的 `IssueStatus` 注释（见「决定」）。
- `acceptance.test.ts` 中除提交、批次、下载以外的部分。文档 `server-api.md`。

**会弄红别人的测试**：改了 `SESSION_NOTE_DEFAULT`、`REWORK_PROMPT_DEFAULT` 或加了 `acceptance` 默认内容后，`apps/web/test/fake-prompts.test.ts` 会失败，由 W2 同步。

**不做**：提交、产物、批次、下载（S2）。

**完成标准**：同 M1 的 S1。

#### C：CLI 的验收命令

**范围**：M3 spec「逻辑变动 · CLI」：`vibench acceptance request`、`vibench acceptance submit`（本地检查文件存在、数量、大小、扩展名，multipart 上传，`--name`），加进帮助；对假 Server 的测试，包括 multipart 的内容。改了 CLI 要升 `version`（`apps/cli/AGENTS.md`）。接口照 M3 spec 和 H 的 `agent.ts`，S1、S2 签收后 coordinator 告诉你实际差异。

**完成标准**：同 M2 的 C（不涉及 live 的部分）。

#### W1：表单、会话条、小卡片的登记与待处理区

**范围**：M3 spec「逻辑变动 · Web」中的：`IssueFormPage` 的「完成后自动验收」开关和验收 Agent 选择器；会话条按 `session.acceptance?.verdict` 着色、有登记的会话显示「待验收」；小卡片的「回合结束后开始验收」和「取消」；`PendingAction` 的三种卡片（「验收通过」复用结束 Issue 的流程，「开返工会话」打开 `NewSessionDialog` 并选好返工模板）；`lib/attention.ts`、`lib/activities.ts` 的文案；API client 的取消；FakeServer 能演出登记、取消、开始、三种结论。故事和断言，文档 `storybook.md`。接口以 H 的契约为准，S1 签收后 coordinator 告诉你实际差异。

**不做**：验收记录、产物查看、会话栏的报告、小卡片的结论和缩略图、提示词页（W2）。

**完成标准**：同 M1 的 W1。

#### S2：提交、产物与下载

**范围**：`acceptance.ts` 的 `submit` 和 `batches`；`POST /agent/v1/acceptance/submit`（multipart，先查 `Content-Length`，各种限制和错误码照 spec）；`GET /api/issues/:issueId/acceptances`；文件下载接口和它的响应头；C 交出的边界（报告算不算进 20 个、MB 的算法、同一批同名、按扩展名判断类型）由你定，见「决定」；推 `issue.item.updated` 和 `session.updated`。`acceptance.test.ts` 中提交、批次、下载的部分。文档 `server-api.md`。

**完成标准**：同 M1 的 S1。

#### W2：验收记录、产物查看与提示词页

**范围**：`features/acceptance/AcceptanceRecord.tsx`（版本切换条、报告、产物网格、会话链接）放在 `IssueMeta` 前面；`ArtifactViewer.tsx`（图片灯箱、文本和日志等宽显示、超过 1 MB 只显示开头、PDF 新标签页）；会话栏顶部验收会话的完整报告和产物；小卡片的结论、第几次、报告第一段、缩略图；`useAcceptances` 和失效规则；提示词页列出「验收」提示词；FakeServer 的批次和产物（`storybook/data/` 下的小图片）、提示词跟上 S1（`fake-prompts.test.ts` 恢复通过）。另外查 S2 全仓复跑里两轮都失败的三个故事（见「决定」）。故事和断言，文档 `storybook.md`。

**完成标准**：同 M1 的 W1。

#### E：验收的联调场景

**范围**：M3 spec「测试与验证」末尾的场景：申请验收 → 验收会话 → 提交，只断言 Server 一侧的状态变化，CLI 的调用由消息明确指示；`check-transcripts` 认识 `source: 'acceptance'`（第一条消息是 Server 渲染的验收提示词，`origin: 'acceptance'`，照合并会话的规则核对）。文档 `e2e-scenarios.md`，必要时 `stack.md`。

**完成标准**：同 M2 的 E。

#### V：M3 实机验收

**目标**：M3 spec 步骤 8：对着真实的 claude 走 PRD 验收标准 2、6、7、9、10；验收 Agent 再用 Codex 跑一次（标准 12）；其余能在实机看到的也看，看不到的引用自动测试和故事。观察 Claude 和 Codex 会不会主动执行申请和提交（spec「风险与待定」第一条），写进总结。只验收，不改产品代码。

**环境**：同 M2 的 V，目录 `tmp/2026-10-23-session-naming/m3-v/`，浏览器 `sn-m3-v`。开始前运行 `pnpm --filter @vibench/cli install-local`；演「不通过」时让工作真的不满足验收标准（验收会话不肯交和事实相反的结论）；避开 1:30–5:30（见「决定」）。标准 13（子设备）照 M2 的决定不碰 Orbit，只看自动测试。

**发现缺陷**、**完成标准**：同 M1 的 V，总结 `私有归档·2026-10-23-session-naming-m3-v.md`。

#### Q：M3 合并前真实走查

同 M1 的 Q。目录 `tmp/2026-10-23-session-naming/m3-q/`，浏览器 `sn-m3-q`，总结 `私有归档·2026-10-23-session-naming-m3-q.md`。

#### F：整体走查

**目标**：总 plan 步骤 4。用 `pnpm stack` 对着真实的 claude，走一遍总 plan「验收标准」第 1 条：有验收标准、用 plan mode 启动的 Issue，会话条上依次出现 `planning > execution > acceptance > rework > acceptance`，第二次验收通过后用户点「验收通过」。每一步截图，核对会话条、小卡片、会话栏、验收记录的两个版本、待处理区和 Issue 状态。总 plan 验收标准第 2 条（原有行为不变）引用 M1–M3 的 Q。只走查，不改产品代码。

**环境**：目录 `tmp/2026-10-23-session-naming/final/`，浏览器 `sn-final`，总结 `私有归档·2026-10-23-session-naming-final.md`。

**发现缺陷**、**完成标准**：同 M1 的 V。

## 状态

只有 coordinator 改这一节。

M1 于 2026-10-24 全部签收：spec 步骤 1–9 和总 plan 步骤 1 已勾选；根 `AGENTS.md` 已改；known-issues 新增 KI-88、KI-89。

M2 于 2026-10-24 全部签收：M2 spec 步骤 1–10 和总 plan 步骤 2 已勾选，spec 的验证表和风险项已按实际修正；根 `AGENTS.md` 加了 `apps/cli`、协议升版本时 dev 的 Dispatcher 会退出、CLI 要自己编译、找总结的提示词；known-issues 新增 KI-90，KI-89 记上仍复现；next-up 加了 4620 转发和 Orbit 两项。

M3 于 2026-10-25 全部签收：M3 spec 步骤 1–8 和总 plan 步骤 3 已勾选；根 `AGENTS.md` 的 CLI 说明和「原样发送」加上验收；known-issues 新增 KI-91、KI-92，KI-89 记上 M3 仍复现；`kb/todo.md` 勾掉验收材料一条、加上自动返工的新条目；MVP PRD 5.7 加了指向 M3 spec 的一行。

整体走查 F 于 2026-10-25 签收，总 plan 步骤 4 已勾选。全部完成，总结 `私有归档·2026-10-25-session-naming-and-acceptance.md`。

审阅基线：`72e9cdb`（M3 签收提交）。

| 任务 | 状态 | Agent / tab | 结果提交 | 备注 |
|---|---|---|---|---|
| M1 H | 已签收 | sn-m1-h-data / `w1B:t6R` | `6523704`、`ff4cbda` | 总结 `私有归档·2026-10-23-session-naming-h.md`；dev 的 Server 已执行迁移 |
| M1 S1 | 已签收 | sn-m1-s1-create / `w1B:t6S` | `cef9637` | 总结 `私有归档·2026-10-23-session-naming-s1.md`；全仓 test 待 W1 提交后再跑 |
| M1 S2 | 已签收 | sn-m1-s2-old / `w1B:t6W` | `72b97cd`、`a2d8f79` | 总结 `私有归档·2026-10-23-session-naming-s2.md`；返工后新错误码 409 `main_session_busy`，Web 不提供「打断并执行」 |
| M1 S3 | 已签收 | sn-m1-s3-templates / `w1B:t6Y` | `434f0df` | 总结 `私有归档·2026-10-23-session-naming-s3.md` |
| M1 E | 已签收 | sn-m1-e-e2e / `w1B:t6Z` | `b86759a`、`63f652f`、`367c150` | 总结 `私有归档·2026-10-23-session-naming-e.md`；S18 对真实 claude 跑通；`63f652f` 改 stack.md；返工 `367c150`：S5、S16 和 Codex 的 `executeSelected` 改为 `canResume: true`，S5、S16 定向跑通，同步 e2e-scenarios.md 和 acceptance.md 第 15、16 步 |
| M1 W1 | 已签收 | sn-m1-w1-bar / `w1B:t6T` | `2d0dde1` | 总结 `私有归档·2026-10-23-session-naming-w1.md`；截图 `tmp/2026-10-23-session-naming/w1/shots/` |
| M1 W2 | 已签收 | sn-m1-w2-pane / `w1B:t6X` | `c31b198`、`b15a934`、`5477638` | 总结 `私有归档·2026-10-23-session-naming-w2.md`；截图 `tmp/2026-10-23-session-naming/w2/shots/`；返工 `5477638` 跟上 S2 的 `main_session_busy` |
| M1 W3 | 已签收 | sn-m1-w3-dialog / `w1B:t60` | `1611dd3`、`b8a2d69` | 总结 `私有归档·2026-10-23-session-naming-w3.md`；截图 `tmp/2026-10-23-session-naming/w3/shots/`；提交后全仓 test/typecheck exit 0 |
| M1 V | 已签收 | sn-m1-v-accept / `w1B:t71` | 无（验收不提交） | 总结 `私有归档·2026-10-23-session-naming-v.md`；PRD 1–15 中 14 项通过，6 的设备名子项按决定保持现状；`check-transcripts` 51 项通过；已清理 |
| M1 Q | 已签收 | sn-m1-q-walk / `w1B:t72` | 无（走查不提交） | 总结 `私有归档·2026-10-23-session-naming-q.md`；页面 1–18 通过，原文核对 75/75，全仓复跑 0 失败；e2e 初轮 129 通过 2 失败（S5、S16 旧断言），E 返工 `367c150` 后 Q 定向复验 3/3 通过 |
| M2 P | 已签收 | sn-m2-p-env / `w1B:t73` | `2bfb8a9`、`11efa2e`、`cd703be`、`b62e880` | 总结 `私有归档·2026-10-23-session-naming-m2-p.md`；dev 已在 v9 上连通，Orbit 离线；返工去掉 Agent、探测和 git 进程继承的 `VIBENCH_*`；Dispatcher 全量 379 通过 |
| M2 H | 已签收 | sn-m2-h-data / `w1B:t74` | `94bbfd9`、`add4586`、`8053df0`、`1edf3c4` | 总结 `私有归档·2026-10-23-session-naming-m2-h.md`；迁移已在 dev 执行；全仓 test、typecheck 通过；返工：`domain/first-sentence.ts` 的 `firstSentence`，`summary.firstSentence` |
| M2 S1 | 已签收 | sn-m2-s1-agent / `w1B:t76` | `ce29b4c` | 总结 `私有归档·2026-10-23-session-naming-m2-s1.md`；Server 全量 1279 通过；用 C 的二进制对 dev 只读跑通五个命令和两种错误；全仓 test 只有预期的 `fake-prompts.test.ts` 和一个并行超时的 Codex 传输用例（单独 12/12） |
| M2 C | 已签收 | sn-m2-c-cli / `w1B:t75` | `358b4f4`、`014ec12`、`98c1e13` | 总结 `私有归档·2026-10-23-session-naming-m2-c.md`；CLI 71 个测试、deploy 25 个通过；只对假 Server 测过，S1 签收后核对实际接口 |
| M2 W1 | 已签收 | sn-m2-w1-summary / `w1B:t77` | `522e6cb` | 总结 `私有归档·2026-10-23-session-naming-m2-w1.md`；截图 `tmp/2026-10-23-session-naming/m2-w1/shots/`；18 个故事；Web 1971 通过，只有预期的 `fake-prompts.test.ts` 失败 |
| M2 S2 | 已签收 | sn-m2-s2-summary / `w1B:t78` | `8f039c4`、`e42fe14` | 总结 `私有归档·2026-10-23-session-naming-m2-s2.md`；返工后 `summary.test.ts` 59 个，Server 全量 1338 通过；只认这条会话自己写过或提到的路径 |
| M2 W2 | 已签收 | sn-m2-w2-prompts / `w1B:t79` | `db3c9fc`、`8f18482` | 总结 `私有归档·2026-10-23-session-naming-m2-w2.md`；截图 `tmp/2026-10-23-session-naming/m2-w2/shots/`；Web 2010 通过，`fake-prompts.test.ts` 恢复 |
| M2 E | 已签收 | sn-m2-e-e2e / `w1B:t7A` | `81ed8a0` | 总结 `私有归档·2026-10-23-session-naming-m2-e.md`；S19 对真实 claude 跑通（72 秒），S18 跟上，stack.e2e 11 项，4 份归档离线核对通过，全仓 test 0 |
| M2 V | 已签收 | sn-m2-v-accept / `w1B:t7B` | 无（验收不提交） | 总结 `私有归档·2026-10-23-session-naming-m2-v.md`；PRD 1–12 主设备部分通过，Claude 和 Codex 各跑全部命令，自升级实测通过，误认专项为 not_found，默认 Haiku 在目录里；子设备只看自动测试；已清理；真实 `~/.vibench/bin/vibench` 装了 0.1.0 |
| M2 Q | 已签收 | sn-m2-q-walk / `w1B:t7C` | 无（走查不提交） | 总结 `私有归档·2026-10-23-session-naming-m2-q.md`；页面 1–18 通过，原文核对 74/74；全仓 test 4157 通过 0 失败，typecheck 通过；e2e 初轮 134 通过 1 失败（S16 模型多问一次），定向复跑通过；S19 通过；KI-89 仍复现 |
| M3 H | 已签收 | sn-m3-h-data / `w1B:t7D` | `66f29a4`、`ee332be` | 总结 `私有归档·2026-10-23-session-naming-m3-h.md`；迁移已在 dev 执行；全仓 test（Server 1354、Web 2012）、typecheck 通过 |
| M3 S1 | 已签收 | sn-m3-s1-flow / `w1B:t7E` | `37d4aea`、`0ba701a` | 总结 `私有归档·2026-10-23-session-naming-m3-s1.md`；46 个新测试先红后绿，Server 全量 1400 通过；全仓只有预期的 `fake-prompts.test.ts` 和并行超时的 Codex 传输用例 |
| M3 C | 已签收 | sn-m3-c-cli / `w1B:t7F` | `55644e7` | 总结 `私有归档·2026-10-23-session-naming-m3-c.md`；CLI 124 个测试通过；CLI 0.2.0，dev 已重新编译；S1、S2 签收后核对实际接口 |
| M3 W1 | 已签收 | sn-m3-w1-flow / `w1B:t7G` | `12bedb8` | 总结 `私有归档·2026-10-23-session-naming-m3-w1.md`；截图 `tmp/2026-10-23-session-naming/m3-w1/shots/`；29 个故事、33 个逻辑测试；Web 2053 通过（`fake-prompts.test.ts` 预期失败） |
| M3 S2 | 已签收 | sn-m3-s2-submit / `w1B:t7H` | `4d4873d` | 总结 `私有归档·2026-10-23-session-naming-m3-s2.md`；21 个新测试先红后绿，Server 全量 1421 通过；用 CLI 0.2.0 端到端两轮 24 项通过 |
| M3 W2 | 已签收 | sn-m3-w2-record / `w1B:t7J` | `b44ec15` | 总结 `私有归档·2026-10-23-session-naming-m3-w2.md`；截图 `tmp/2026-10-23-session-naming/m3-w2/shots/`；Web 全量 2128 通过，`fake-prompts.test.ts` 恢复，全仓 typecheck 通过 |
| M3 E | 已签收 | sn-m3-e-e2e / `w1B:t7K` | `6e3cffe` | 总结 `私有归档·2026-10-23-session-naming-m3-e.md`；S20 对真实 claude 跑通（92 秒，和 S18、S19 一起），离线核对 48 项通过；全仓只有 Web 两个故事（W2 在改）和 Codex 传输用例失败 |
| M3 V | 已签收 | sn-m3-v-accept / `w1B:t7M` | 无（验收不提交） | 总结 `私有归档·2026-10-23-session-naming-m3-v.md`；PRD 1–12 主设备实机通过（含 Codex 验收、补交、版本隔离、查看器）；13 子设备未实机；Claude、Codex 都主动申请和提交；第二轮 Claude 的截图尺寸和报告不符（Agent 证据瑕疵） |
| M3 Q | 已签收 | sn-m3-q-walk / `w1B:t7N` | 无（走查不提交） | 总结 `私有归档·2026-10-23-session-naming-m3-q.md`；页面 1–18 通过，原文核对 74/74；e2e 初轮 139 通过 1 失败（守护进程清理检查），定向复跑通过；S19、S20 通过；全仓 typecheck 通过，test 首轮因 Codex 传输用例退出 1，分包复跑通过；KI-89 仍复现 |
| M3 F | 已签收 | sn-final-walk / `w1B:t7P` | 无（走查不提交） | 总结 `私有归档·2026-10-23-session-naming-final.md`；总 plan 验收标准 1 在真实 claude 上走通（fail → 返工 → pass → 人工验收），原文核对 26/26、证据审计 26/26；标准 2 引用三期 Q；已清理 |
