---
created: 2026-11-07
tags:
  - acceptance
  - reporter
  - side-agent
  - follow-up
  - prompts
---

# 第一期：Reporter 与接力

总 plan：[执行会话不带验收说明，由 Reporter 回报、Vibench 决定下一步](index.md)。背景和共用的概念（Reporter、回报、验收结论、验收设置、一轮开发）都写在总 plan 里。

## PRD

### 目标

- 执行会话不再带验收和接力的说明。
- 主会话每个回合正常结束后，由 Reporter 回报这一回合做了什么，并交上总结、关键证据和这一回合的产物（设计稿、mockup、调研报告这类）。
- Vibench 按回报和 Issue 的设置，决定开 Code Review、开验收会话、让结论生效，还是停下来等你。
- 结论多一种「待你确认」：要真人做的检查不再判成不通过。

### 功能与交互

#### 1. Reporter 什么时候运行

- 主会话的回合正常结束、会话空闲、没有等你回答的提问或 plan 时，运行一次。适用的会话：启动、执行 plan、新建（含返工）、Code Review、验收会话。
- 以下情况不运行：规划会话（plan mode），合并会话；回合出错、被打断、额度用完、进程退出；不是主会话的旧会话。
- 回合里有工具调用才运行。只有回复、没有任何工具调用的回合（比如你和 Agent 来回聊天），不运行 Reporter，Issue 直接出现「回合结束」。工具调用是「真的做了什么、需要 Reporter 看」的界限（2026-11-10 用户决定）。

#### 2. Reporter 看什么、能做什么

- 它的第一条消息里直接给出：
  - Issue 的标题、描述、额外验收要求；
  - 最新版 plan 的位置；
  - 这条会话的第一条消息，以及这一回合你发的消息；
  - 它最后几段回复和最近的工具调用。
- 它能做的事：读文件、列目录、看截图；用 vibench 命令行查 Issue、plan 和其他会话；跑只读的 git 命令，看有没有提交、改了哪些文件。它不读代码去判断对错。
- 它不能做的事：改文件、跑构建或测试、开别的会话或 Agent。除了 vibench 和只读的 git，其他命令一律被拒，不弹确认。
- 它不加载用户和项目的设置、规则和 skill，行为只由 Vibench 的提示词决定。结论用会话回复所用的语言写。
- 默认用 Claude Sonnet，提示词页可以改成别的 Claude 模型（例如 Opus）和思考强度。只能是 Claude。

#### 3. 回报什么

- **开发**：完成 / 没做完 / 不是开发。「不是开发」包括调研、可行性检查、设计、回答问题、列方案让你选，以及只产出给人看的文件（文档、设计稿、mockup、打包交付）、没改项目代码或配置的回合（2026-11-10 协调者按此口径裁定，见复验 F10）。按这一回合被要求做什么、实际做了什么来判断，不看 Issue 的标题。
- **验收**：做了 / 没做，只看做没做。
  - 会话按 plan 的验证一节、或者自己的方式检查过，并且找得到它的报告或截图，就算做了。只做了一部分也算做了，没做的项写进待你确认。
  - 只说了一句「都测过了」、找不到任何证据文件的，算没做。
- **结论**（做了验收时）：照会话自己写的结果对号入座。
  - 有一项不满足：不通过。
  - 全部满足：通过。
  - 其余情况（有项没确认、没做、要真人做）：待你确认，逐条列出这些项。会话没写结论、但有证据的，也是待你确认。
- **总结**：会话自己写的总结文件，写进这条会话的「总结」，也就是会话栏现在显示的那一份，不作为产物。
- **文件**：只交你要看的东西，分两类：
  - **证据**：验收或 Code Review 的报告，加少量关键截图，一般不超过 6 张。证据是证明结果有效的副产品，不是产物：只出现在验收记录、Code Review 记录和待你处理的卡片里，不进产物区。每一轮的证据各自独立，和以前同名的文件不算一个文件的几个版本。
  - **产物**：这一回合产出、要你看的东西，比如设计稿、mockup 的 html、调研报告、方案对比。不管这一回合是不是开发、有没有做验收，都作为一批产物加到 Issue 的产物区，批次名由 Reporter 起。同名的文件是同一个产物的新版本；内容和上一版相同的不再交。
  - 日志、过程中打的压缩包、重复的截图、过程中的文件、代码文件都不交；任务明确要交付的压缩包是产物，照常交。没做验收、也没有产物的回合，可以不交文件。
- **证据目录**：报告里没写证据目录的，Reporter 在结论里补上目录的完整路径，之后的会话照着它就能找到全部文件。
- **结论**：一两句话，说清这一回合的结果，以及接下来要你做什么。
- **被拒绝时**：Vibench 可能拒绝回报，比如文件不存在、不在工作目录里、名字冲突。Reporter 会看到原因，改了再交。可以交多次，以 Reporter 正常结束时最后一次成功的为准。

#### 4. 运行中、失败和重新回报

- Reporter 运行期间，会话行显示「整理中」。「待你处理」先不出卡片，推送也等回报生效之后再发。
- Reporter 运行期间，你给这条会话发了消息，或者 Issue 结束了：这次回报作废，不交文件，不改状态。
- 失败的情况：超时（5 分钟）、没交回报就结束了、Claude 被暂停、设备离线、设备上没有命令行。Reporter 每个回合都应有回报，所以失败后 Vibench 自动重跑一次（设备离线、Claude 暂停的，等能运行时再跑）；重跑没有意义（比如没有命令行）或重跑仍失败时，关注「回合结束」照常出现，卡片上写明「Reporter 没有回报：<原因>」，并有一个「重新回报」按钮（2026-11-10 用户决定）。主会话因 Dispatcher 重启被暂停时也一样。
- 会话栏原来的「刷新总结」改成「重新回报」，对主会话最近的一个回合重新运行 Reporter。主会话空闲、或因重启被暂停时可以点。重新回报的结果和正常回报一样处理，可能开出 Code Review 或验收会话。

#### 5. Vibench 怎么决定下一步

| 谁的回合 | 回报 | 下一步 |
|---|---|---|
| 做事的会话 | 不是开发 | 关注「回合结束」；Issue 保持进行中 |
| 做事的会话 | 没做完 | 关注「回合结束」 |
| 做事的会话 | 开发完成，没做验收 | 勾了 Code Review、且这一轮还没做过 Code Review：开 Code Review 会话。<br>否则看验收档位：「自动」开验收会话；「不验收」关注「开发完成，等你看」 |
| 做事的会话 | 开发完成，做了验收 | 结论生效（第 6 点） |
| Code Review 会话 | 找到报告 | 报告作为这一轮的 Code Review 记录。之后同做事的会话「开发完成」：它自己做了验收，结论生效；没做验收，「自动」开验收会话，「不验收」等你看 |
| Code Review 会话 | 没找到报告 | 关注「Code Review 没有交报告」 |
| 验收会话 | 做了验收 | 结论生效 |
| 验收会话 | 没做 | 关注「验收会话没有给出结论」 |

- 无论哪一行，回报里的产物都作为一批加到产物区，和下一步怎么走无关。
- 档位只决定开不开验收会话。「不验收」时，会话自己做了验收，它的结论照样生效。
- 一轮开发最多自动开一次 Code Review、一次验收会话。验收会话之后，不再自动开任何会话。
- 自动开的会话和现在一样：接替主会话；用 Issue 上 Code Review 或验收那一行的 Agent 配置；第一条消息是提示词页上对应的提示词；时间线上标为系统生成。

#### 6. 结论与 Issue 状态

| 情况 | Issue | 待你处理 | 推送 |
|---|---|---|---|
| 通过 | In Review（待验收） | 「验收通过了，等你确认」，附 Reporter 的结论 | 和现在一样 |
| 待你确认 | In Review（待验收） | 新的一种：「还有 N 项要你确认」，逐条列出，附结论 | 写明有几项要你确认 |
| 不通过 | 进行中 | 「验收没通过」，附结论 | 和现在一样 |
| 开发完成，没有结论 | 进行中 | 新的一种：「开发完成，等你看」，附结论 | 有 |

- 卡片上都能打开这一批的报告和截图。
- Issue 在 In Review 时你给会话发消息，Issue 回到进行中，和现在一样。
- 验收记录里，结论多一种「待你确认」。一批是谁交的照现在的叫法区分：执行会话自己验收的叫「自我验收 · 第 N 次」，验收会话的叫「验收 · 第 N 次」。
- 产物区只放产物。验收和 Code Review 的批次不再列在产物区，包括以前的，到验收记录、Code Review 记录里看。

#### 7. 执行会话的说明

- 会话说明只保留背景：这是哪个 Issue 的第几条会话，前面的会话和它们的记录文件，以及只读的 vibench 查询命令（查 Issue、plan、附件、其他会话）。规划会话保留「plan 由 Vibench 保存」那一段。
- 去掉的内容：交产物、申请接力、自我验收、什么工作要验收。执行会话不知道验收和接力，做不做验收由用户和项目自己的规则决定。
- worktree 和子设备的说明不变。

#### 8. 验收会话与 Code Review 会话

- 两种会话都不再用命令行交东西。它们把报告和截图写进项目 tmp/ 下的一个目录，最后一段写明目录路径和结论，然后结束回合，由 Reporter 来交。
- 验收会话的提示词规则：
  - 依据不变：描述、额外验收要求、plan 的验证一节。只查这次改动；用户明确要求时才完整走查。
  - 只判用户能看到的行为。构建、重启、收尾恢复、归档截图、提交都是操作步骤：没做成就写进报告，不影响结论。
  - 自己做不到的检查（要真人说话、要真机、要登录账号），写成待你确认，不判不通过。
  - 报告开头列出检查项和每项的来源，逐项写满足、不满足还是待你确认，以及看到了什么证据；最后写「其他发现」。
  - 在这条会话里做完，不开新的终端 tab，不起别的 Agent。除了已知问题清单，不改代码，不提交。
- 「先交验收方案」去掉：不再有单独的验收方案文件，验收记录里也不再有进行中的「验收中」。
- Code Review 会话的提示词：去掉交报告的命令，改成写报告文件，最后写明路径。其余不变。

#### 9. Issue 设置

- 「会话接力」里「验收」那一行，从勾选改成两档：自动（默认）/ 不验收。Code Review 的勾选不变。
- 已有的 Issue，包括已经结束的，全部改成「自动」。
- 新建 Issue 和导入 Issue 时，默认是「自动」。

#### 10. 提示词页

- 去掉「自我验收」。
- 「找总结」改成「Reporter」，包括它的提示词和模型设置（默认 Sonnet）。
- 「验收」「Code Review」「会话说明」的默认内容更新。
- 用户改过的提示词：
  - 找总结、自我验收、验收、Code Review 这几条，恢复成新的默认值。旧的写法依赖已经停用的命令和旧的回答格式，留着只会出错。
  - 会话说明保留原文。
  - 上线说明里列出被恢复的是哪几条。

#### 11. 以前的数据

- 旧的验收记录（包括验收方案）照常显示。
- 上线前开的会话，说明里还写着交产物、申请接力、交验收方案和结论的命令。上线后这些命令一律拒绝，并告诉 Agent：「这条命令已停用，直接结束回合，Vibench 会整理这一回合的结果」。这些会话的回合结束后，同样由 Reporter 回报。
- 上线时已经申请接力、正在等回合结束的 Issue：申请作废，回合结束后按 Reporter 的回报走。
- 会话已经找到的总结保留。

### 不做的事

- 新建会话的「验收」「Code Review」模板，以及关掉 herdr：放在第二期。
- Reporter 不判断证据有没有效、对不对，也不补做验收。
- 不自动返工。
- 证据和产物沿用每批最多 20 个文件、单个文件的大小上限，不限制扩展名（2026-11-10 用户决定）；交几张、交什么，在提示词里约束。
- 不给旧的验收记录补新的结论种类。
- 不改合并会话。

### 验收标准

2026-11-08 验收：自动测试（单测、故事、e2e S19–S22）和三轮实机验收覆盖，见 `私有归档·2026-11-07-rpt-accept.md`、`-rpt-accept2.md`、`-rpt-accept3.md`。设备上实收 Web Push、真人听写没有验。

- [x] 执行会话（启动、执行 plan、新建）的系统说明里，没有交产物、申请接力、验收的内容，只有背景和只读的查询命令。
- [x] 调研的回合：Reporter 回报「不是开发」，交上的调研文件作为一批产物出现在产物区，关注「回合结束」，不开会话。
- [x] 做了设计、写了 mockup html 的回合：mockup 作为产物出现在产物区，能打开看；同一个回合做了验收时，它不混进验收记录。下一回合改了 mockup，产物区里是同一个产物的第 2 版；没改就不出新版本。
- [x] Agent 问你问题的回合：回报「没做完」，不交文件，关注「回合结束」。
- [x] 只写了代码的回合、档位「自动」：开出验收会话；验收会话结束后 Reporter 回报，结论生效；不再开第二次。
- [x] 执行会话自己验过且全部满足：回报「做了验收」、结论通过，Issue 进入 In Review，不开验收会话。
- [x] 执行会话自己验过、其中一项要真人做：结论「待你确认」，卡片列出这一项，Issue 进入 In Review，推送写明有几项要你确认。
- [x] 有一项不满足：结论不通过，关注「验收没通过」。
- [x] 档位「不验收」：开发完成、没做验收时，关注「开发完成，等你看」，不开会话；执行会话自己验过时，结论照样生效。
- [x] 勾了 Code Review：开发完成后先开 Code Review；Code Review 结束后按验收档位走；同一轮只开一次。
- [x] 找到的总结显示在会话的「总结」里，不出现在产物区。
- [x] 验收和 Code Review 的报告、截图只出现在验收记录、Code Review 记录和卡片里，不在产物区；以前的验收批次也不在产物区，在验收记录里照常能打开。两次验收各交了一张同名截图时，是两份独立的证据，不是同一个文件的第 2 版。
- [x] 抽查交上来的文件：只有报告和关键截图，没有日志、过程中的压缩包和重复的截图；报告或结论里有证据目录的完整路径。
- [x] Reporter 运行时，会话行显示「整理中」；这期间你发了消息，这次回报作废。
- [x] Reporter 失败时，卡片写明原因，「重新回报」能重跑；会话栏的「刷新总结」已换成「重新回报」。
- [x] Reporter 跑 vibench 和只读 git 以外的命令、或者改文件，都被拒绝；它不加载用户和项目的设置。
- [x] 验收会话不用命令行；报告开头有检查项；操作步骤没做成不影响结论；做不到的检查列为待你确认。
- [x] Issue 表单里「验收」是两档；已有的 Issue 都是「自动」。
- [x] 提示词页没有「自我验收」；「找总结」变成「Reporter」，默认模型是 Sonnet；改过的那几条已恢复默认。
- [x] 旧会话调用已停用的命令，会收到停用的说明；上线时在等接力的 Issue 不出错，回合结束后按回报走。
- [x] 旧的验收记录照常显示。

## Tech Design

跨期的决定、部署顺序和各期都要改的文档写在[总 plan](index.md)「Tech Design」里。这里只写第一期。

### 现状

**回合结束之后**：

- `ingestEvent`（`apps/server/src/domain/sessions/ingest.ts`）在一个事务里存事件，再调 `activityEvents`（`sessions/activity-events.ts`）。正常结束、会话空闲、仍是主会话时，它调 `afterIdleTurn`（`domain/acceptance.ts:57`），由它决定关注：
  - 验收会话 → `settleAfterTurn`，结论生效或 `acceptance_missing`；
  - Code Review 会话没交报告 → `review_missing`；
  - 这条会话登记了接力（`issues.followUpRequest`）→ 什么都不出，等接力开始；
  - 有本回合未作废的自我验收批次 → `applyVerdict`；
  - 其余 → `turn_end`。
- 空闲时 `ingestEvent` 还返回 `idleSince`。`SessionService.handleEvent`（`sessions/service.ts:1707`）在事务之后：
  - 排 10 秒的 `scheduleIdleCheck`：后台任务结束、关注还空着时，再走一次 `afterIdleTurn`；
  - 查 worktree 或投递；
  - 登记了接力就 `startFollowUp`。
- 推送只在关注第一次出现时发（`raiseAttention` 写 `attentionSince` 的那一下，`domain/attention.ts`）。所以先出 `turn_end` 再升级成结论，推送里永远是 `turn_end`。

**接力**：

- `handoff`（`service.ts:1446`）检查 `handoffRefusal`，再 `requestFollowUp`（`domain/follow-ups.ts`）写 `issues.followUpRequest`。
- 回合正常结束后，`startFollowUp` → `followUpSelected`（`service.ts:1579–1695`）：
  - 预检 Agent 配置；
  - `takeFollowUp`；
  - `stopToTakeOver` 停下原会话；
  - `prepareAppend` 建 `source: review | acceptance` 的会话，第一条消息是 `reviewPrompt` / `acceptancePrompt`（`domain/prompts.ts`），带 `origin`；
  - 最后 `launch`。
- 下一环由 `nextFollowUp(issue, source)` 按 `autoReview`、`autoAcceptance` 算。开不起来时 `dropFollowUp` 出 `turn_end`。

**交东西**：`/agent/v1`（`apps/server/src/http/agent.ts`）有这些写接口：

| 接口 | 做什么 |
|---|---|
| `POST /handoff`、`/acceptance/request` | 申请接力 |
| `/acceptance-plans` | 交验收方案 |
| `/submissions`、`/acceptance/submit` | 交验收结论 |
| `/reviews` | 交 Code Review 报告 |
| `/artifacts` | 交一批产物 |

- 小于 1 MiB 的文件随请求上传、存快照，大文件只存路径，读的时候经 Dispatcher 的 `fs.stat` / `fs.readBytes` 取。
- 批次在 `acceptance_submissions`（`kind`、`verdict`、`reportVersionId NOT NULL`、`turnKey`、`settledAt`、`invalidatedAt`）、`acceptance_files`、`artifact_uploads`、`artifact_upload_files` 里。
- 文件不分证据还是产物，都是 `type: 'artifact'` 的 item（`issue-items.ts` 的 `addArtifactVersion`），同一个 Issue 里按名字共用版本，唯一索引是 `issue_items_name (issueId, type, name)`。
  - `artifact` 这个类型 10-25 加进来时指的就是验收交的文件；11-05 的单独交产物复用了它（[产物区 plan](../2026-11-05-artifact-batches.md)）。
  - 保留名（`acceptance-list.md`、`acceptance-report.md`、`review-report.md`）就是为了不和证据撞名。
- 产物区（`apps/web/src/lib/artifact-batches.ts` 的 `artifactBatches`）把单独交的产物、验收批次、Code Review 批次三种来源合在一起列出。
- 回合身份用 `acceptanceTurnKey`（`domain/acceptance-turn.ts`）；用户发消息时 `invalidateAcceptance`（`queries.ts` 的 `insertItem`）作废还没生效的批次。

**会话说明**：

- `session-note.ts` 的 `followUpUsage` 按会话种类挑 `cliUsage`（`domain/agent-access.ts:100`）的段落：`artifact`、`handoff`、`review`、`self`、`submit`、`plan`。
- `self` 段是提示词「自我验收」渲染出来的。

**找总结**（`domain/summary.ts` 的 `SummaryService`）：

- 什么时候找：会话被接替、Issue 结束（`find`，worktree 回收前要等它）、用户点「刷新总结」。
- 怎么找：起一条 `role: side`、`source: summary` 的会话，Claude Haiku（`SIDE_AGENT_DEFAULT`，`prompts.ts:786`），提示词是「找总结」（`SUMMARY_LOCATOR_DEFAULT`）。它只有 Read/Grep/Glob，回一段 JSON。
- 收尾：Server 停掉它，用 `fs.read` 读文件，写进 `sessions.summary*`。
- 进度存在 `summaryStatus`（`locating` / `found` / `not_found` / `failed`）和 `summarySideSessionId` 上；Server 重启接着计时（`recoverAfterRestart`），Dispatcher 重连后补看（`afterHello`）。
- side 会话的 `session.start` 不带 `env`，用不了命令行。

**Dispatcher**：

- `apps/dispatcher/src/agents/claude/sdk-driver.ts:253`：所有会话 `settingSources: ['user','project','local']`。
- `role: 'side'` 另加 `permissionMode: 'dontAsk'`、`tools` / `allowedTools` 只有 `Read/Grep/Glob`、`strictMcpConfig: true`。
- Codex 拒绝 side 会话（`agents/codex/driver.ts:63`）。

**命令行**（`apps/cli`，0.8.0）：

- 写命令有 `handoff`、`artifact upload`、`acceptance plan|submit`、`review submit`。
- `handoff`、`acceptance submit` 遇到 404 `not_found` 会改用旧接口重试（`client.ts` 的 `missingRoute`）。
- 每个回答带 `X-Vibench-Cli-Version`。GET 收到新版本就升级并重跑这条命令；POST 只升级、不重跑。
- 不认识的命令在本地就报错，不会联系 Server，所以也不会升级。

### 方案

整体做法：主会话回合正常结束、空闲时，`afterIdleTurn` 不再直接出关注，而是把会话标成「整理中」，事务之后由新的 `ReporterService`（从 `SummaryService` 改出来）起一条 Reporter 会话。Reporter 用命令行 `vibench report` 交回报，Server 先暂存；Reporter 的回合正常结束时，Server 取最后一次暂存的回报，在一个事务里建记录、决定下一步、出唯一的一次关注，需要时在事务之后开 Code Review 或验收会话。旧的写接口全部停用。

1. **Reporter 从 `SummaryService` 改出来，取代它，不并存**。
   - 新文件 `domain/reporter.ts`，`summary.ts` 删掉。沿用下面这些：
     - 起停 side 会话、预检；
     - `arm` / `disarm` / `stop`；
     - 按 compare-and-set 收尾（只认当前那条 Reporter）；
     - `afterHello`、`recoverAfterRestart`；
     - `fs.read` 读总结。
   - 被否决：保留找总结、另加 Reporter。每个回合会起两条 side 会话，Reporter 本来就要找总结。
2. **关注在 Reporter 收尾时出一次**。
   - Reporter 运行期间关注保持为空。收尾时直接出最终的关注：结论、`development_done`、`turn_end`，或者开会话。推送因此带的是最终原因。
   - 被否决：先出 `turn_end` 再升级。推送只在第一次出现关注时发，结论永远推不出去；卡片也会闪一下。
3. **回报经命令行交，暂存到表里，Reporter 正常结束时生效**。
   - `POST /agent/v1/reports` 校验后写进 `session_reports` / `session_report_files`（小文件的字节也在里面），同一个 Reporter 之前暂存的标成 `superseded`。
   - 生效时才建产物版本和批次。
   - 被否决：
     - 让 Reporter 回 JSON：用户定了用命令行，它能当场知道被拒和原因。
     - 每次交都直接建版本，再标作废：被替换的回报会在产物区留下版本。
     - 暂存在内存里：Server 重启（dev 改代码、live 部署）就丢。
4. **下一步由 Server 的纯函数决定**。
   - `domain/report-decision.ts` 的 `decide(report, context)` 对应 PRD 第 5 点的表，单测逐行覆盖。
   - 开会话复用现在的 `followUpSelected`（预检、停原会话、`prepareAppend`、`launch`），触发和持久化改用回报行上的 `followUp` / `followUpAt`，`issues.followUpRequest` 去掉。
   - 被否决：保留 `followUpRequest`。它的含义是「Agent 申请了」，带着取消按钮和活动；现在没有申请这回事。
5. **「一轮开发」从会话序列推出来，不存计数**。
   - 一轮从这条会话往前数，到最近的一条 `start` / `execute` / `manual` 会话为止。
   - 这一轮「自动开过」Code Review 或验收：区间里有 `source` 为 `review` / `acceptance`、第一条消息 `origin` 为 `review` / `acceptance` 的会话。第二期手动开的会话没有 `origin`，不算。
   - 被否决：在 Issue 上存计数。要定义什么时候清零，还要迁移；会话序列本来就有这些信息。
6. **Reporter 的运行方式由协议的新角色 `reporter` 表达，`PROTOCOL_VERSION` 升到 15**。
   - Server 发 `role: 'reporter'`、`reporterCli`（命令行的绝对路径）、`env`（这条 Reporter 自己的凭据）和一份固定的 `claudeRuntime`：
     - `claudeAiSkills` / `claudeAiPlugins` 关；
     - `gitInstructions` 关；
     - `artifact: 'off'`；
     - `manualOnlySkills: []`。
   - Dispatcher 对这个角色：
     - `settingSources: []`；
     - `permissionMode: 'dontAsk'`；
     - `tools: [Read, Grep, Glob, Bash]`；
     - `allowedTools`：`Read/Grep/Glob`、`Bash(<cli>)`、`Bash(<cli> *)` 和只读 git 的规则（`git status`、`log`、`diff`、`show`、`rev-parse`、`ls-files` 各带或不带参数；`branch` 只放行几种查询形式；`--output`、`--ext-diff`、`--textconv` 由 `disallowedTools` 拦，见 d9b31c66 和「风险与待定」）；
     - `strictMcpConfig: true`。
   - 被否决：沿用 `side` 角色、另加可选字段。旧 Dispatcher 会悄悄丢掉，Reporter 没有 Bash，交不了回报，原因又难查，和 v9、v11 升版本的理由相同（`kb/docs/dispatcher-protocol.md`）。
   - 命令行路径由 Server 给，不让 Dispatcher 自己拼：Server 的 `AgentAccess.cliPath` 已经是唯一来源，会话说明也用它。
7. **Reporter 会话的凭据就是它自己的会话凭据**。
   - `authenticate` 照旧认会话行。读接口按 Reporter 行的 `issueId` 读，和被回报的会话相同。
   - 写接口只有 `/reports`，只认 `source: 'report'`、而且是被回报会话当前那条的 Reporter。
8. **停用的写接口返回 410 `command_retired`，不是 404**。旧命令行遇到 404 `not_found` 会改用旧接口重试，410 不会。
9. **证据是新的 item 类型 `evidence`，产物仍是 `artifact`**。
   - `--report`、`--review-report`、`--evidence` 每个文件建一个 `evidence` item，只有第 1 版，挂在它那一条验收记录或 Code Review 记录上。不按名字跨轮次累加版本。
   - `--artifact` 无论回报怎么走，都建一批 `artifact_uploads`，文件照旧是按名字累加版本的 `artifact`。生效时，和同名产物最新一版 `sha256` 相同的文件跳过；全部跳过就不建这一批。
   - 产物区只列产物批次；证据只在验收记录、Code Review 记录和卡片里。
   - 旧数据不迁移：旧证据仍是 `artifact` 类型，旧记录照常显示。
   - 被否决：
     - 类型不变、只在界面上分开：证据和产物仍然按名字串版本。
     - 类型名用 `acceptance`：Code Review 报告也是证据；而且 `acceptance` 已经用在批次的 `kind`、会话来源和结论上，再用一次容易混。
10. **验收记录可以没有报告**。PRD 说「找得到报告或截图就算做了」，所以 `acceptance_submissions.reportVersionId` 改成可空（表要重建）；Web 在没有报告时显示 Reporter 的结论。被否决：要求必须有报告。只有截图的会话会被判成「没做」。
11. **总结只由 Reporter 找**。
    - 会话被接替时不再起查找：它最后一个正常结束的回合已经回报过。
    - Issue 结束时只把已知的总结文件再读一遍（worktree 回收前仍然等它），不起 Reporter：Issue 结束本来就会作废正在进行的回报。
    - 代价：被打断后马上被接替的会话找不到总结。
12. **单元测试默认用「立即回报」**。
    - `createRuntime`（`src/runtime.ts`）加一个只给测试用的选项：`test/support` 默认注入一个 Reporter，它在事务之后立即应用 `{ development: 'unfinished', acceptance: 'none' }`，结果是 `turn_end`。约 21 个断言 `turn_end` 的测试文件因此不用改。
    - 真正的 `ReporterService` 和决定表有自己的测试。
    - 被否决：每个测试都模拟 Reporter 会话。改动面太大，而且测的不是这些文件要测的东西。

### 数据变动

**迁移**：一份，在 worktree 里 `pnpm db:generate`，读一遍生成的 SQL，按 `apps/server/AGENTS.md`「迁移」对 `dev.sqlite` 的拷贝演练。

| 表 | 变动 | 旧数据 |
|---|---|---|
| `issues` | 加 `acceptanceMode text NOT NULL DEFAULT 'auto'`（`'auto' \| 'off'`）；删 `autoAcceptance`、`followUpRequest` | 默认值让所有 Issue 变成「自动」，包括已结束的；登记中的接力随列一起删掉 |
| `sessions` | 加 `reportStatus`（`'reporting' \| 'reported' \| 'failed'`，可空）、`reportError`、`reportTurn integer`（Reporter 开始时的 `turnCount`）、`subjectSessionId`（Reporter 行指向被回报的会话，外键到 `sessions.id`）。`summarySideSessionId` 列保留，TS 里改名 `reporterSessionId`（`text('summarySideSessionId')`），表示当前那条 Reporter。`acceptancePlanVersionId` 列保留、不再写，注释标停用 | `UPDATE sessions SET summaryStatus='failed', summaryError='Vibench 升级，查找中断了' WHERE summaryStatus='locating'`；`summarySideSessionId`、`acceptancePlanVersionId` 置空。删这两列要重建 `sessions`，它是最大、被引用最多的表，不值得 |
| `acceptance_submissions` | 加 `conclusion text`、`confirmItems text`（JSON 字符串数组）；`reportVersionId` 改可空（重建，`INSERT … SELECT` 列全旧列） | 旧行这两列为空；`settledAt` 和 `invalidatedAt` 都为空的旧行（上线时还没生效的）写 `invalidatedAt` |
| `prompts` | `-- vibench:removes-rows prompts` 删 `key IN ('summary_locator','self_acceptance','acceptance','review')` | 会话说明（`session_note`）不动 |
| `side_agent_settings` | `-- vibench:removes-rows side_agent_settings` 删全部行 | 给「找文件」选的模型（多半是 Haiku）不适合做判断，回到默认 Sonnet；上线说明里写明 |
| 新表 `session_reports` | `id`（`rpt_…`）、`issueId`、`sessionId`（被回报的会话）、`reporterSessionId`、`turn`、`development`（`done \| unfinished \| none`，可空）、`acceptance`（`done \| none`）、`verdict`（可空）、`confirmItems`、`conclusion`、`title`（产物批次名）、`sessionTitle`、`summaryPath`、`status`（`staged \| applied \| superseded \| void`）、`outcome`（JSON：出了哪种关注，或者开了哪种会话）、`followUp`（`review \| acceptance`，可空）、`followUpAt`、`submissionId`、`reviewSubmissionId`、`uploadId`、`createdAt`、`appliedAt` | — |
| 新表 `session_report_files` | `reportId`、`position`、`role`（`report \| review_report \| evidence \| artifact`）、`path`（绝对路径）、`name`、`size`、`sha256`、`modifiedAt`、`bytes blob`（≤1 MiB 时有；生效后置空，字节已经在 `issue_item_files` 里） | — |

**枚举**（只是 TS 集合，不用 SQL）：

- `SESSION_SOURCES` 加 `report`。旧的 `summary` 行保留，只用来显示。
- `ISSUE_ITEM_TYPES` 加 `evidence`。

**索引**：`issue_items_name` 改成部分唯一索引，`WHERE type <> 'evidence'`（drizzle 的 `uniqueIndex(...).on(...).where(sql\`…\`)`）。证据同名不冲突；产物、附件照旧按名字唯一。迁移里先删旧索引再建新的，不动数据。
- `ACCEPTANCE_VERDICTS` 加 `needs_user`。
- `ATTENTION_REASONS` 加 `acceptance_needs_user`、`development_done`。

**删除策略**：

- `domain/removal-references.ts` 加上新外键：
  - `sessions.subjectSessionId`；
  - `session_reports` 的 `sessionId`、`reporterSessionId`、`submissionId`、`reviewSubmissionId`、`uploadId`；
  - `session_report_files.reportId`。
- 删会话时连带删它的 Reporter 行（按 `subjectSessionId`）和回报。
- `cli/acceptance-remove.ts` 改成按 `subjectSessionId` 找 Reporter，不再看 `source: 'summary'` 和标题。

**协议**（`packages/protocol`，先改 `fixtures/` 和测试，再改 zod，再 `pnpm gen:schema`）：

- `sessionRoleSchema` 加 `reporter`。
- `sessionStartPayload` 加 `reporterCli: absolutePathSchema.optional()`，`role: 'reporter'` 时必填（refine）。
- `PROTOCOL_VERSION = 15`。

**HTTP 契约**（`packages/http`，`API_VERSION` 18，更新 `api-contract.ts`，根目录 `pnpm api:contract --record --base HEAD`）：

- `Issue`：`autoAcceptance` → `acceptanceMode: 'auto' | 'off'`；去掉 `followUpRequest`。新建、编辑、导入 Issue 的输入同样改。
- `Session`：加 `report: { status: 'reporting' | 'reported' | 'failed'; error: string | null; conclusion: string | null; at: string } | null`。
- `AcceptanceBatch`：`verdict` 多 `needs_user`；加 `conclusion`、`confirmItems: string[]`；`report` 可为 null。`ReviewBatch` 加 `conclusion`。
- `AcceptanceList` 去掉 `pending`（验收方案的「验收中」）。
- `IssueItemType`（`items.ts`）加 `evidence`。`ArtifactRef` 不变，证据的文件照样经产物文件的接口下载。
- 关注原因加 `acceptance_needs_user`、`development_done`。
- `PushNoticeContent` 的 `attention.issue.session.acceptance` 加 `confirmCount`。
- 接口：
  - `POST /api/sessions/:id/summary/refresh` → `POST /api/sessions/:id/report`（重新回报，回 `{ session }`）；
  - 删 `DELETE /api/issues/:id/follow-up-request`、`/acceptance-request`；
  - `FollowUpRequest` 类型删掉。
- `/agent/v1`（命令行的契约，不算 `API_VERSION`，由命令行版本号管）：
  - 加 `POST /reports`；
  - `AgentSessionDetail` 加 `report: { conclusion: string; at: string } | null`（最近一次生效的回报），`vibench session <n>` 显示它，之后的会话靠它找到证据目录。

### 逻辑变动

**Server：回合结束**

- `acceptance.ts` 的 `afterIdleTurn` 改成返回 `{ webEvents, reportDue }`：
  - 有等你回答的提问或 plan：照旧 `turn_end`。
  - `reportable(session)`：主会话、`role: 'coding'`、不是 plan mode、`source` 是 `start | execute | manual | review | acceptance`。
    - `reportTurn === turnCount` 且 `reportStatus` 不为空：这个回合已经交给 Reporter，什么都不做。挡住 10 秒后的 `scheduleIdleCheck` 再起一次。
    - 否则写 `reportStatus: 'reporting'`、`reportTurn: turnCount`、`reportError: null`，推 `session.updated`，返回 `reportDue: true`。
  - 其他会话（合并会话等）照旧 `turn_end`。
  - `settleAfterTurn`、`review_missing` 分支和自我验收批次那段删掉。
- `activityEvents`、`ingestEvent` 的结果带上 `reportDue`。
- `SessionService.handleEvent` 和 `scheduleIdleCheck` 见到 `reportDue` 就 `reporter.begin(sessionId)`。
- `followUpRequestAfterEvent` 和 `handleEvent` 里 `startFollowUp` 那段删掉。

**Server：`domain/reporter.ts`（`ReporterService`）**

- `begin(sessionId)`，幂等：只在 `reportStatus = 'reporting'`、`reporterSessionId` 为空、内存里没有正在启动时继续。依次预检：
  - Claude 被暂停（`claudeIsBlocked`）；
  - 设备离线；
  - `resolveSelection`（只能是 Claude，模型取 `SideAgentSettingsService`）；
  - `cliPath` 为空，或者不是绝对路径（设备没报 HOME）；
  - `fs.stat(cliPath)` 不存在或不是文件 →「设备上没有 vibench 命令行：<路径>」。
- 任何一步不过就 `fail(原因)`。都过了，在事务里：
  - 再确认被回报的会话仍是 `reporting`；
  - 插入 Reporter 行：`role: 'side'`、`source: 'report'`、`name: 'reporter'`、`subjectSessionId`、`cwd` 同被回报的会话、`prompt` 由 `reporterPrompt` 渲染；
  - 写被回报会话的 `reporterSessionId`。
- 事务之后 `session.start`：`role: 'reporter'`、`reporterCli`、`env: agentAccess.agentEnv(deviceId, reporter.id)`、`claudeRuntime: REPORTER_RUNTIME`；`arm` 5 分钟。
- `sideChanged(reporterId)`，由 `handleEvent` 对 side 行调用：
  - 等待中：不动。
  - 失败（回合出错、进程结束、Claude 暂停）：`fail(原因)`。
  - 回合正常结束：
    - 没有暂存的回报 → `fail('Reporter 没有交回报就结束了')`。
    - 有，在一个事务里先查有效：被回报的会话仍是主会话、空闲、`turnCount === reportTurn`、`id` 大于开始时最新条目的 `user_message` 没有出现、Issue 没结束。
      - 无效就 `void`：回报标 `void`，`reportStatus` 清空，不出关注。新的回合会再起 Reporter。
      - 有效就 `applyReport`（下面），再停掉 Reporter。
- `fail(原因)`：只在仍是这条 Reporter 时写入（compare-and-set）。
  - 写 `reportStatus: 'failed'`、`reportError`；
  - 会话仍是主会话、空闲、Issue 没结束时，出 `turn_end`，锚在最近的 `agent_reply`；
  - 停掉 Reporter。
  - 原因的文字：超时「Reporter 在 300 秒内没有回报」，离线复用 `OFFLINE`。
- `cancel(sessionId)`：作废正在进行的回报，停掉 Reporter。在这些地方调用：
  - 用户发消息（`sendMessage` 和回答、批注之类会开始新回合的入口）；
  - 新建会话、执行 plan、合并、接力接替主会话（`stopToTakeOver`）；
  - 结束 Issue；
  - 删除会话（替代现在的 `summaries.forget`）。
- `rerun(sessionId)`，即「重新回报」：
  - 要求：主会话、`reportable`、空闲、没在 `reporting`、Issue 没结束。不满足回 409 `report_unavailable`，并写明原因。
  - 清掉当前的关注（`clearAttention`，`by: 'agent'`），写 `reporting`，`begin`。再出关注时是新的一次，会推送。
- `reread(sessionId)`：Issue 结束时读一遍已知的总结文件。`SessionService.endIssue` 里原来的 `summaries.find` 换成它，worktree 回收仍然等它完成。
- `recoverAfterRestart()`：
  - `reporting` 而 `reporterSessionId` 为空的 → 重新 `begin`；
  - Reporter 还活着的 → 按剩余时间 `arm`；
  - `status = 'applied'`、`followUp` 不为空、`followUpAt` 为空的回报 → 交给 `SessionService` 重新开会话。
- `afterHello(deviceId)`：同现在的逻辑，Reporter 被 Dispatcher 重启带走的，算失败。

**Server：`domain/reports.ts`**

- `reportRefusal(tx, reporter)`：在读请求体之前、写入时各查一次。
  - 不是 `source: 'report'` → 403 `not_reporter`「只有 Reporter 能交回报」。
  - 不是被回报会话当前那条，或者回报已经结束 → 409 `report_closed`「这次回报已经结束或作废，直接结束回合」。
- `stageReport(tx, reporter, input, timestamp)`：校验通过后，把这个 Reporter 之前的 `staged` 标成 `superseded`，再插入新的一份。校验规则按被回报会话的 `source`：
  - `--development`：做事的会话必填，Code Review 和验收会话不接受。
  - `--acceptance` 必填。
    - `done` 时 `--verdict` 必填，并且至少有 `--report` 或一个 `--evidence`。
    - `needs_user` 时至少一条 `--confirm`；其他结论不接受 `--confirm`。
  - `--review-report` 只用于 Code Review 会话。
  - `--evidence`：只能跟着验收记录（`--acceptance done`）或 Code Review 记录（有 `--review-report`）。否则拒绝：「证据只跟着验收或 Code Review 记录交；要给你看的其他文件用 --artifact」。
  - `--artifact` 必须带 `--title`（`checkUpload` 的规则）。
  - 每个路径都要在被回报会话的 `cwd` 里：沿用 `withinCwd`，从 `summary.ts` 搬过来。不在就「只能交工作目录 <cwd> 里的文件：<路径>」。
  - 数量、大小、类型、名字：
    - 验收记录、Code Review 记录各自走 `checkEvidence`；报告的显示名照旧是 `acceptance-report.md` / `review-report.md`；同一条记录里证据不能同名。
    - 产物批次走 `checkUpload`；产物仍不能用三个保留名，因为旧证据里有这些名字的 `artifact` item，同名的产物会接在它们后面。
    - 证据和产物之间可以同名，它们是不同的类型。
  - `--summary` 只存路径，生效时用 `fs.read` 读。
  - `--session-title`：沿用找总结给没标题的会话起标题，只在会话没有标题时生效，规则同 `titleOf`。
- `applyReport(tx, subject, report, timestamp)` 返回 `{ webEvents, followUp?: 'review' | 'acceptance', summaryPath?: string }`。顺序：
  1. 产物：`--artifact` 中 `sha256` 与同名产物最新一版不同的文件，建一批 `artifact_uploads`（`turnKey` 取 `acceptanceTurnKey`），活动 `artifacts_uploaded`。
  2. Code Review 记录：Code Review 会话交了 `--review-report` 时，插入 `kind: review`，带 `conclusion`；没做验收时 `--evidence` 也挂在这里。活动 `review_submitted`。
  3. 验收记录：`--acceptance done` 时，插入 `kind: acceptance`，带 `verdict`、`confirmItems`、`conclusion`、`settledAt = timestamp`、`planVersionId: null`；证据挂在这里。活动 `acceptance_submitted`。
  - 第 2、3 步的报告和证据都用新的 `addEvidenceVersion`（`issue-items.ts`）：每个文件新建一个 `type: 'evidence'` 的 item，写第 1 版和它的文件，存法同 `artifactFile`（≤1 MiB 存快照，大文件只存路径）。版本 id 照旧写进 `acceptance_files` 和 `reportVersionId`。
  - 第 1 步照旧用 `addArtifactVersion`，比较 `sha256` 时只看 `type: 'artifact'` 的同名 item。
- 读文件的路径要接受 `evidence`：`artifact-files.ts` 经 `getVersionFile` 读版本的文件，Storybook FakeServer `acceptance.ts:124` 的类型判断也要加上它。按 item 类型分支的其他地方（`grep "'artifact'"`）逐个看一遍。
  4. `decide(...)` → 结论生效（`applyVerdict`）、出关注，或者返回 `followUp`。
  5. 写回报的 `status: 'applied'`、`outcome`、各记录的 id；写会话的 `reportStatus: 'reported'`；没有标题时写 `title`。
- 建记录的代码从 `acceptance.ts` 的 `submit` 和 `artifact-uploads.ts` 的 `upload` 里抽出来，去掉其中的会话种类检查（那些检查属于停用的命令）。轮次（`round`）照旧按 Issue 和 `kind` 计数。
- `acceptance.ts` 删掉：`uploadPlan`、`pendingPlans`、`planRefusal`、`submissionRefusal`、`reviewRefusal`、`settleAfterTurn`、`ACCEPTANCE_PLAN_NAME`（保留名集合仍含它，旧数据的名字不能被新文件占用）。
- `applyVerdict`：`needs_user` 与 `pass` 一样进 `pending_acceptance`，关注 `acceptance_needs_user`。
- `attention.ts`：
  - `PRIORITY`：`acceptance_needs_user`、`development_done` 都是 1。
  - `ACTIONS`：两者都是 `['message','merge','append']`。
  - `reasonStillApplies`：`acceptance_needs_user` 要求 `pending_acceptance`。

**Server：`domain/report-decision.ts`**

- `decide(report, context)`，其中 `context = { source, acceptanceMode, autoReview, round: { review: boolean; acceptance: boolean } }`：
  - **验收会话**：做了 → 结论；没做 → `acceptance_missing`。
  - **Code Review 会话**：
    - 没有报告 → `review_missing`。
    - 有报告：
      - 做了验收 → 结论；
      - 否则 `acceptanceMode === 'auto'` 且这一轮没自动开过验收 → `followUp: acceptance`；
      - 否则 `development_done`。
  - **做事的会话**：
    - 做了验收 → 结论；
    - `none` 或 `unfinished` → `turn_end`；
    - `done`：
      - `autoReview` 且这一轮没自动开过 Code Review → `followUp: review`；
      - 否则 `auto` 且没自动开过验收 → `followUp: acceptance`；
      - 否则 `development_done`。
- `roundOf(tx, session)` 按方案第 5 条算。验收会话之后不会再开会话：它自己只会得出结论或 `acceptance_missing`；之后的 Code Review 会话（第二期手动开的）又因为这一轮已经开过验收，只会走到 `development_done`。

**Server：开会话**（`sessions/service.ts`）

- `startFollowUp(sessionId, kind, reportId)` 替代按 `followUpRequest` 的版本，`followUpSelected` 里的 `asked()` 改成：
  - 回报仍是 `applied`、`followUp === kind`、`followUpAt` 为空；
  - 会话仍是主会话、空闲（`idleForFollowUp`）。
- 设置在预检期间变了（`autoReview`、`acceptanceMode`、Agent 配置），按当前设置重新 `decide`。不再开就写 `followUpAt`，出 `development_done`。
- 开起来或者放弃，都写 `followUpAt`。放弃（Issue 结束、在合并、停不下来）时出 `turn_end`，由 `dropFollowUp` 改出来，不再碰接力登记。
- 开起来后不再 `summaries.queue`。
- 删掉：`handoff`、`checkPlan`、`uploadAcceptancePlan`、`checkUpload`、`uploadArtifacts`、`checkSubmission`、`submitReview`、`submitAcceptance`、`cancelFollowUpRequest`。
- `AgentCommands`（`http/agent.ts`）改成 `issueAttachments`、`checkReport(reporterId)`、`report(reporterId, input)`。
- `follow-ups.ts` 只留下：
  - `FOLLOW_UP_ORDER`；
  - `followUpSelection`；
  - `nextFollowUp` 的替代：设置读 `acceptanceMode`，供 Web 的 Agent 配置用。
- `requestFollowUp`、`takeFollowUp`、`cancelFollowUp`、`markCancelled`、`followUpRequestAfterEvent`、`handoffRefusal`、`noFollowUpMessage` 删掉，`sessions/lifecycle.ts` 里的调用一起删。
- `views.ts:291` 不再输出 `followUpRequest`。
- `dev-to-live.ts`、`acceptance-remove.ts` 里的 `followUpRequest` 一并去掉。

**Server：`/agent/v1`**（`http/agent.ts`）

- `POST /reports`：
  - 先 `checkReport`；
  - `bodyLimit` 为 `(2 × MAX_SUBMITTED_FILES + 2) × STORED_FILE_BYTES + FRAMING_BYTES`；
  - 读 multipart：`manifest` 是 JSON（各字段，加上 `report`、`reviewReport`、`evidence[]`、`artifacts[]` 的文件条目，`summary` 只是路径），`content` 是小文件。复用 `entrySchema` 和 `readParts`。
  - 回 `{ report: { id, staged: true }, message: '已收下。Reporter 正常结束回合后生效；要改就再交一次，以最后一次为准。' }`。
- `POST /handoff`、`/acceptance/request`、`/acceptance/submit`、`/acceptance-plans`、`/submissions`、`/reviews`、`/artifacts` 一律 410 `command_retired`：「这条命令已停用，直接结束回合，Vibench 会整理这一回合的结果」。在读请求体之前返回。
- 读接口不变。`agentSession` 加 `report`。

**Server：提示词**（`domain/prompts.ts`，默认文字要逐字抄进 Storybook 的 `fake-server/prompts.ts`，由 `test/fake-prompts.test.ts` 核对）

- 删 `self_acceptance`、`summary_locator` 两个键，以及 `SELF_ACCEPTANCE_*`、`SUMMARY_LOCATOR_*`、`selfAcceptanceValues`、`locatorPrompt`、`summaryLocatorValues`。
- 新键 `reporter`（标题「Reporter」）。
  - 变量：
    - Issue：`issueId`、`issueNumber`、`issueTitle`、`issueDescription`、`extraRequirements`、`planPath`；
    - 被回报的会话：`sessionKind`（`working session` / `Code Review session` / `acceptance session`）、`sessionName`、`sessionTitle`、`cwd`、`transcriptPath`；
    - 会话内容：`firstMessage`、`turnMessages`（上一个 `turn_end` 之后用户发的消息）、`lastReplies`、`recentTools`（沿用找总结的取法和上限）；
    - 命令：`cli`、`reportUsage`（由 `agent-access.ts` 的 `reportUsage(cli, kind)` 按会话种类给出完整命令格式）。
  - 默认内容的要点（英文，和其他提示词一样不折行）：
    - 你是 Reporter，只回报事实，不做工作：不改文件、不跑构建和测试、不判断证据对不对。
    - 先运行 `{{cli}} issue`（命令行会借这一下升级）；需要时用 `plan`、`session <n>`；可以读文件、看截图；只读的 git 命令可以看提交和改动；其他命令都会被拒。
    - 开发、验收、结论按 PRD 第 3 点的规则判断，写进提示词。
    - 总结只认这条会话写过、改过或提到的文件，不认别的会话的。
    - 文件只交要给人看的：报告加约 6 张关键截图作为证据；这一回合产出的设计稿、mockup html、调研报告、方案对比作为产物，只交这一回合新建或改过的；不交日志、过程中打的压缩包、重复截图、过程文件和代码（任务明确要交付的压缩包是产物）。
    - 结论一两句，用会话回复的语言写；报告里没写证据目录时，补上目录的完整路径。
    - 被拒绝就照原因改了再交，以最后一次为准；交完用一行话结束回合。
- `acceptance` 默认值重写：
  - 范围规则 `ACCEPTANCE_RULE_1..4` 不变。
  - 去掉验收方案那一步和提交命令。
  - 加入：只判用户看得到的行为；构建、重启、收尾恢复、归档、提交是操作步骤，没做成写进报告、不影响结论；自己做不到的检查（真人说话、真机、登录账号）列为「待你确认」，不判不通过。
  - 报告开头是检查项清单（每项的来源、满足 / 不满足 / 待你确认、证据和看到了什么），最后是「其他发现」。
  - 报告和关键截图放在项目 `tmp/` 下一个不会被提交或清掉的目录。
  - 在这条会话里做完、不开新 tab、不起别的 Agent；除了已知问题清单不改代码、不提交。
  - 最后一段写明目录的完整路径和结论（通过 / 不通过 / 待你确认），不要自己上传，Vibench 会收。
  - 新变量 `requesterReport`：发起验收的那条会话最近一次回报的结论，没有时为 `None.`。
- `review` 默认值：第 4 步改成把报告写进 `tmp/` 下的文件，第 5 步改成「最后写明报告的完整路径，然后结束回合，Vibench 会收」。去掉 `review submit` 和「Follow the session instructions…」。同样加 `requesterReport`。
- `SIDE_AGENT_DEFAULT` → `{ agent: 'claude', model: 'claude-sonnet-5-5', effort: null }`，名字改成 `REPORTER_DEFAULT`；`SideAgentSettingsService` 改名 `ReporterSettingsService`，接口路径不变。
- `templateValues` 的「最近一次验收报告」沿用，报告为空时取结论。

**Server：会话说明**

- `session-note.ts`：`followUpUsage` 只剩一种区别，plan mode 是 `['plan']`，其余是 `[]`。不再读 `self_acceptance`。
- `agent-access.ts`：`cliUsage(cli, usage)` 只留只读命令表和 `plan` 段，删掉 `artifact`、`handoff`、`review`、`self`、`submit` 几段，以及「Write commands always act on this issue only.」这一句。`FollowUpUsage` 收窄成 `readonly 'plan'[]`。
- 新增 `reportUsage(cli, kind)`。

**Dispatcher**

- `sdk-driver.ts` 的 `sdkOptions` 加 `role === 'reporter'` 分支（见方案第 6 条）；只读 git 规则写成常量 `REPORTER_GIT_RULES`，旁边注释写明 `git diff --output` 能写文件，是接受的风险。
- `agents/codex/driver.ts` 对 `reporter` 同样拒绝。
- 协议 v15。

**命令行**（`apps/cli`，0.9.0）

- 新命令 `report`，参数见 `reportUsage`：
  - `--development`、`--acceptance`、`--verdict`、`--confirm`…、`--report`、`--review-report`、`--evidence`…、`--artifact`…、`--title`、`--summary`、`--session-title`、`--name <file>=<name>`…、`--conclusion`；
  - 路径可以是相对路径（按当前目录解析）；
  - 本地先查数量和大小（报告只认 Markdown，证据和产物不限扩展名，见决定 2026-11-10），复用 `submission.ts` 的分块上传。
- 旧的写命令（`handoff`、`acceptance request|plan|submit`、`review submit`、`artifact upload`）仍能解析，但不发请求，直接以停用的那句话退出（退出码 1）。
- 删掉 `missingRoute` 和两处旧接口重试；`USAGE` 去掉这些命令，加 `report`。
- `session <n>` 的渲染加「Reporter 的结论」。
- 改完 `pnpm --filter @vibench/cli build`；dev 主设备 `install-local`。

**Web**（`apps/web`，状态都在故事里加断言）

- **关注卡片**（`lib/attention.ts`、`features/workbench/PendingAction.tsx`）：
  - `acceptance_needs_user`：「还有 N 项要你确认」，逐条列出 `confirmItems`，附结论和这一批的报告、截图。
  - `development_done`：「开发完成，等你看」，附结论。
  - `turn_end`：会话的 `report.status === 'failed'` 时写「Reporter 没有回报：<原因>」，`SessionTask` 的 `extra` 槽放「重新回报」；有结论时附上结论。
- **结论与批次**（`lib/acceptance.ts`、`features/acceptance/verdict.tsx`、`SubmissionRecord.tsx`、`SessionAcceptance.tsx`）：
  - 「待你确认」的标记和条目；
  - 没有报告时显示结论；
  - 去掉「验收中」和验收方案的入口，旧批次的方案照常能打开。
- **产物区**（`lib/artifact-batches.ts`、`features/artifacts/BatchGroup.tsx`）：`artifactBatches` 只取单独交的产物批次（`uploads`），去掉验收和 Code Review 两种来源，以及只为它们服务的状态（`BatchState`、`round`）。
- **推送同步**（`lib/sync.ts:527`）：`item.type === 'evidence'` 时刷新验收和 Code Review 记录，不刷新产物批次；`artifact` 只刷新产物批次和旧记录。
- **整理中**（`lib/session-card.ts`、`features/workbench/SessionList.tsx`、`components/issue-state.tsx`、`lib/issue-header.ts`）：`report.status === 'reporting'` 时会话行和 Issue 状态显示「整理中」。
- **总结**（`features/workbench/SessionSummary.tsx`）：「刷新总结」→「重新回报」，调 `POST /api/sessions/:id/report`，只在主会话空闲、没在整理时可点。
- **设置**（`pages/IssueFormPage.tsx`、`features/workbench/IssueMeta.tsx`、`features/issue/SessionAgents.tsx`、`lib/follow-ups.ts`）：「验收」改成「自动 / 不验收」两档；去掉接力登记的标记和取消。
- **提示词页**（`lib/prompts.ts` 的 `PROMPT_GROUPS`、`features/prompts/SideAgentSettings.tsx`）：去掉「自我验收」；「找总结」→「Reporter」，默认 Sonnet。
- **推送**（`lib/push-notice.ts`，含 service worker 用的文字）：`acceptance_needs_user` 写「还有 N 项要你确认」，`development_done` 写「开发完成，等你看」。
- **Storybook FakeServer**：
  - `acceptance.ts`、`summaries.ts`（改成回报）、`prompts.ts`、`side-agent.ts`、`activities.ts`、`projects.ts`、`world.ts`、`stage.ts` 跟着契约改；
  - 新故事：关注卡片三种（待你确认、开发完成、Reporter 失败带重新回报）、会话行「整理中」、批次「待你确认」和无报告、Issue 表单两档、提示词页。

### 实施步骤

- [x] **探针**（先做，结果写回「风险与待定」）：扩展 `apps/dispatcher/scripts/claude-runtime-probe.ts`（或新建 `reporter-probe.ts`），用真实 claude、按方案第 6 条的配置起一条会话，核对下面几点，记进 `kb/docs/claude-code-behavior.md`「J. 只读会话」的新条目：
  - 本机登录方式下 `settingSources: []` 仍能认证；
  - `system/init` 里没有用户的 skill、插件和 MCP，CLAUDE.md 没加载；
  - `vibench issue` 和只读 git 能运行；
  - `touch`、`rm`、`echo > f`、`git commit`、`node -e`、`cd x && rm y` 都被拒、不弹请求；
  - Write / Edit 不存在。
- [x] **协议 v15**：示例消息和测试 → zod → `pnpm gen:schema`；单独提交，写明原因。
- [x] **Dispatcher**：`reporter` 分支和 Codex 拒绝，Bun 测试。
- [x] **数据**：`schema.ts`、迁移，迁移测试覆盖旧数据的每种情况：`locating`、接力登记、未生效批次、四条提示词、模型设置、`acceptanceMode` 默认值；`issue_items_name` 换成部分索引后，旧的产物、附件仍然按名字唯一，两个同名的 `evidence` 能并存。
- [x] **契约**：`packages/http` 的类型、`API_VERSION` 18、`api-contract.ts`、指纹；单独提交。
- [x] **决定表**：先写 `report-decision.test.ts`，覆盖 PRD 第 5 点每一行、档位、`autoReview`、一轮的计数；再写 `decide`、`roundOf`。
- [x] **回报的暂存与生效**：先写行为测试（校验规则、只认当前 Reporter、最后一次为准、作废的几种情况、产物去重、证据和产物分开、证据是 `evidence` 类型且每个文件一项、`needs_user`），再写 `reports.ts`。
- [x] **`ReporterService`**：替换 `SummaryService`，接上 `handleEvent`、`scheduleIdleCheck`、`cancel` 的各个入口、`rerun`、`reread`、两种恢复；测试用假 Dispatcher 走完起停、超时、离线、没有命令行、Server 重启、Dispatcher 重启。
- [x] **开会话**：`startFollowUp` 改造，删掉接力登记的全部代码，旧接口返回 410；补「立即回报」的测试注入，跑一遍原有测试，确认 `turn_end` 相关的不用改。
- [x] **旧测试**：
  - 重写成新行为：`summary.test.ts`、`side-sessions.test.ts`（→ Reporter）、`follow-ups.test.ts`、`follow-up-settings.test.ts`、`acceptance.test.ts`、`acceptance-data.test.ts`、`acceptance-remove.test.ts`、`artifact-uploads.test.ts`（→ 回报生效）。
  - 删掉：`acceptance-plan.test.ts`、`self-acceptance.test.ts`、`follow-up-note.test.ts`，它们测的行为已经不存在。删之前把其中仍然成立的断言（批次的读出、大文件的状态）挪到重写的文件里。
- [x] **提示词和会话说明**：默认值、变量、`reportUsage`、`cliUsage` 收窄；`session-note`、`prompts` 的测试。
- [x] **命令行 0.9.0**：`report`、停用命令、渲染；Bun 测试；build。
- [x] **Web**：契约改动 → FakeServer → 组件 → 故事和断言。
- [x] **e2e**：重写 S19–S22，`Api.createIssue` 改用 `acceptanceMode`，见「测试与验证」。
- [x] **文档**：总 plan「各期都要更新的文档」里第一期那几份。
- [x] **收尾**：改到的包各跑一次 `pnpm test`，跨包在根目录跑一次全量；`pnpm typecheck`；按 `kb/docs/acceptance.md` 用 `pnpm stack` 走查。

### 测试与验证

按 PRD 验收标准逐条：

| 验收标准 | 自动测试 | 实机（`pnpm stack`，真实 claude） |
|---|---|---|
| 执行会话说明只有背景和只读命令 | `session-note.test.ts`：启动、执行 plan、新建、Code Review、验收会话的说明逐字等于模板，不含 `report`、`handoff`、`artifact`、`acceptance` | e2e S19 核对会话说明 |
| 调研回合 → 产物 + `turn_end` | `reports.test.ts`：`none` + `--artifact` → 一批产物、`turn_end`、不开会话 | 走查：让会话写一份调研 md |
| mockup 作为产物；验收同回合不混；改了出第 2 版，没改不出 | `reports.test.ts`：同一份回报里 `--evidence` 和 `--artifact` 分别进验收记录和产物批次；同 `sha256` 跳过，全跳过不建批次 | e2e S21：会话写 `mockup.html`，下一回合改一处 |
| 证据不进产物区；以前的验收批次也不在；两次同名截图各自独立 | `reports.test.ts`：报告和证据是 `evidence` 类型、各一项、只有第 1 版；两轮各交一张 `home.png` 是两个 item；产物和证据同名互不影响。Web：`artifact-batches` 的逻辑测试只剩产物批次；故事断言产物区没有验收批次、验收记录里能打开旧证据 | e2e S20、S21 核对 item 类型 |
| 提问的回合 → 没做完、无文件、`turn_end` | `report-decision.test.ts` | — |
| 只写代码、「自动」→ 验收会话 → 结论 → 不再开 | `report-decision.test.ts` 和 `follow-up-start.test.ts`（假 Dispatcher）：验收会话的 `origin`、Agent 配置，第二次不开 | e2e S20 |
| 自验全部满足 → 通过、In Review、不开会话 | `reports.test.ts` | e2e S21 |
| 一项要真人 → 待你确认、卡片列出、推送写项数 | `reports.test.ts`、`push.test.ts`（`confirmCount`）；Web 故事断言卡片 | 走查：重放 vocalflow #1 的情形，见下 |
| 一项不满足 → 不通过 | `report-decision.test.ts` | — |
| 「不验收」：没验 → 开发完成等你看；自验 → 结论生效 | `report-decision.test.ts` | — |
| Code Review → 按档位；一轮一次 | `report-decision.test.ts`（一轮的计数）、`follow-up-start.test.ts` | e2e S22 |
| 总结进会话「总结」、不进产物区 | `reporter.test.ts`：`--summary` 写进 `sessions.summary*`，不建版本 | e2e S19 |
| 只有报告和关键截图；有证据目录的路径 | 提示词测试只核对规则写进了默认值；数量不在代码里限制 | 走查时抽查交上来的文件 |
| 整理中；期间发消息作废 | `reporter.test.ts`：`reporting` 推送；发消息后回报 `void`、Reporter 被停、不出关注；Web 故事 | 走查 |
| 失败带原因、重新回报能重跑；按钮改名 | `reporter.test.ts`：超时、没交就结束、Claude 暂停、离线、没有命令行，各自的 `reportError` 和 `turn_end`；`rerun` 的 409 条件；Web 故事 | 走查：先删掉 stack 的命令行再触发 |
| 非 vibench / 只读 git 的命令被拒，不加载用户设置 | 探针（真实 claude）；`sdk-driver` 的 Bun 测试核对传给 SDK 的选项 | 探针结果 |
| 验收会话不用命令行；报告开头有检查项；操作步骤不影响结论；做不到的列待你确认 | `prompts.test.ts`（新）：默认值里有这些规则，没有 `vibench acceptance` | e2e S20 + 走查 |
| 表单两档；已有 Issue 是「自动」 | `migration.test.ts`；Web 故事 | — |
| 提示词页 | `prompts.test.ts`、`fake-prompts.test.ts`、迁移测试（四条被删、`session_note` 保留） | — |
| 旧会话调停用命令收到说明；上线时在等接力的不出错 | `agent-api.test.ts`：七个旧接口都是 410 和那句话，不是 404；命令行的停用命令不发请求；迁移测试：`followUpRequest` 随列删掉，之后回合结束照常回报 | — |
| 旧验收记录照常显示 | 迁移测试：旧批次、方案的读出不变；Web 故事保留旧批次 | — |

**e2e**（`apps/e2e/test/m1.e2e.test.ts`，`VIBENCH_E2E=1`）：

- 共用：harness 在开始时把 Reporter 的模型设成 Haiku，并保存一份很短的 Reporter 提示词：立即运行 `report --development unfinished --acceptance none --conclusion …`。这样不涉及 Reporter 的场景仍然得到 `turn_end`，每个回合多大约 10 秒。
- S19–S22 各自换成按场景写明命令的 Reporter 提示词，按 `{{sessionName}}` 分支，用本次编译的命令行：
  - **S19**：命令行读接口不变。Reporter 用默认提示词和默认模型（Sonnet）找总结，并给没有标题的会话起标题。会话说明里没有写命令。Reporter 会话的 `system/init` 里只有 `Read/Grep/Glob/Bash`。
  - **S20**：只打开「自动」。执行会话写代码并提交，Reporter 回报 `done / none` → 验收会话（`origin: acceptance`，第一条消息逐字等于渲染）→ 它的 Reporter 回报 `needs_user`，带两条 `--confirm` → `pending_acceptance`、`acceptance_needs_user`、推送内容的 `confirmCount: 2`；不再开会话。
  - **S21**：「不验收」。执行会话自验（报告和截图），回报 `pass` → 结论生效、不开会话；下一回合写 `mockup.html` → 产物批次；再下一回合改 mockup → 第 2 版；只回答一句话的回合 → 没有新版本。
  - **S22**：Code Review 加「自动」。执行 → Code Review（回报带 `--review-report`）→ 验收 → 结论；同一轮第二次回报「开发完成」不再开 Code Review。
  - 另外断言七个停用接口是 410，作废的情形（Reporter 运行时发消息）不出关注。
- `check-transcripts --agent claude` 不核对 Reporter 会话。

**实机走查**（`kb/docs/acceptance.md`，写 brief 时挑这几步）：

- 第 4–7 步（创建、回合进行中、回合结束、追加消息）：看「整理中」出现再消失，关注和推送只来一次。
- 第 9 步（回合进行中重启 Dispatcher）：Reporter 运行中重启 → 「Reporter 没有回报：…」→ 重新回报。
- 新增一步「重放 vocalflow #1」：在 stack 的一个演示项目里，执行会话照 plan 自己验收，其中一项写成要真人对麦克风说话。期望：「待你确认」列出这一项，Issue 进 In Review，不开验收会话；验收记录里只有报告和几张截图，产物区没有它们。
- 截图归档到 `tmp/<日期>-reporter-handoff/`。

### 风险与待定

- **`settingSources: []` 的认证**（2026-11-08 探针通过）：本机登录态下真实 Claude 2.1.311 / SDK 0.3.283 可认证，无需退回 `user`；用 `apiKeyHelper` 或 settings 里的 `env.ANTHROPIC_*` 认证的机器会认证失败。本机和 Orbit 用的是登录态，预计没事。真不行时，改成只加载 `user` 设置，再用 `disallowedTools` 去掉写工具，并把用户 allow 规则叠加的风险写进 `claude-safety.md`。
- **Bash 规则的边界**（2026-11-08 返工 2）：branch 保留精确查询白名单（无参数、--show-current、--list、-a、-r、-v、-vv、-avv），创建、删除、重命名、改上游和追加修改参数被拒。status/log/diff/show/rev-parse/ls-files 恢复方案第 6 条的带或不带任意参数形式，SHA、提交范围和路径查询可运行。增加三条 deny：`Bash(git *--output*)`、`Bash(git *--ext-diff*)`、`Bash(git *--textconv*)`；真实 Claude 验证等号、空格、中间位置和引号写法均拒绝且不弹请求，因此保留 deny。最终探针 73 条：23 成功、50 拒绝，refs/config 不变，证据见总结 `probe-fix2/run-final/`。文本匹配可能误拒包含这些字样的路径；仓库 Git 配置、diff/textconv 驱动、fsmonitor 和可选 index 刷新的副作用仍不隔离，详见 Claude 行为 J 节；没有 OS 只读沙箱。v15 尚未部署，本次不升版。此决定仅对 branch 收窄，并以实测 deny 取代原 --output 接受风险；上一轮六类也收窄的策略撤回。本任务按决定 8 只更新本节，其余原计划段落由协调者同步。
- **设置隔离探针**：用户/项目 skill、插件、MCP 均未加载，项目 CLAUDE.md 标记不在模型请求中，Write/Edit 不存在。init 仍列出 19 个 Claude 内置 skill、3 个 builtin 插件；「不加载用户设置」不等于「内置清单为空」。探针和逐项证据见 rpt-dispatch 总结（私有归档 2026-11-07-rpt-dispatch.md），保留方案第 6 条配置。
- **只读 git 规则写在 Dispatcher**：这是一条安全配置，不是调度决定，和 `READ_ONLY_TOOLS` 同类。以后要改就升协议版本。
- **回报的质量看 Sonnet**：开发和验收两项判断错了，下一步就走错（比如该开验收的没开）。缓解：结论写在卡片上；用户可以重新回报，或手动开会话（第二期）。上线后看一周 live 的回报，在 `kb/next-up.md` 记一条。
- **e2e 变慢**：每个回合多一次 Haiku 运行。实测超过 5 分钟的话，退一步加只给测试用的「Reporter 关闭」开关，只在不涉及 Reporter 的场景里用。
- **上线时正在进行的会话**：旧会话按说明调用写命令，会收到 410；它们正常结束的回合照常回报。未生效的批次在迁移里作废。部署前先用 `pnpm live status` 看有没有 Issue 正在验收或在等接力，挑空闲时部署。部署要重启 live 的 Dispatcher（协议 v15），按 AGENTS.md 先问用户。
- **被打断后马上被接替的会话找不到总结**（方案第 11 条）：实际影响小，不登记为已知问题；有用户反馈再补「接替时只找总结」的轻量 Reporter 模式。
- **旧证据不迁移**：以前的证据仍是 `artifact` 类型。新产物和某个旧证据同名（比如都叫 `home.png`）时，会接在那个旧 item 后面成为第 2 版，产物区里显示「第 2 版」，第 1 版却不在产物区。只影响上线前已有验收证据的 Issue。要消除的话，迁移时把只被验收记录引用、不在任何产物批次里的 `artifact` item 改成 `evidence`，只改类型，不删数据。
