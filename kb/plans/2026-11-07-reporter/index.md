---
created: 2026-11-07
tags:
  - acceptance
  - reporter
  - side-agent
  - follow-up
  - prompts
---

# 执行会话不带验收说明，由 Reporter 回报、Vibench 决定下一步

## PRD

### 背景

现在 Agent 验收有两条路：

- Issue 勾了「完成后自动验收」（新建时默认勾上）：做事的会话做完后申请接力，Vibench 开一条验收会话来验收。
- 没勾：做事的会话自己验收（自我验收）。

两条路各用一份提示词，范围规则相同，但写在两处、两处都能改。两条路都把 Vibench 的流程写进做事会话的说明里：交验收方案、交结论、申请接力、交产物、什么工作该验收。长会话做到最后，Agent 并不能可靠地守住这些约定；它还会照用户自己的全局规则和项目规则去做验收，两套规则叠在一起。

live 上 vocalflow-mac 的 #1（设置页权限提醒）就是这样（只读导出的提示词、plan、验收方案和报告在 `tmp/2026-11-06-acceptance-unify/live-vocalflow-1/`）：

- 执行会话（Codex）照 plan 的验证一节，自己把 7 个场景走了一遍、截了图、收了尾，交了一批产物（总结和 4 张截图），然后申请接力。
- 验收会话把同一套验证又审了一遍。它的验收方案 A1–A7 与 plan 的验证一节逐条对应，前 6 项都满足。
- 第 7 项来自 plan 收尾那一步「确认实例能正常听写」。这是收尾时的安全检查，要真人对着麦克风说话，Agent 做不到；执行会话自己已经把它登记成待补验。按「确认不了就不通过」的规则，验收会话判了不通过。
- 验收会话交了 22 个文件（验收方案、报告、19 张截图、一份日志），先后因为 zip 格式和超过 20 个文件被拒了两次。其中 4 张截图与执行会话交过的同名。

归结起来有三个问题：

- 执行会话被 Vibench 的流程说明干扰。
- 同一套验证做了两遍。
- 判定规则把操作步骤和要真人做的检查当成判定项，确认不了就判不通过。

### 目标

- 执行会话像用户自己在终端里开的 Claude Code 一样工作，只受用户和项目的规则约束，不知道验收和接力。
- 每个回合结束后，由站在外面的 Reporter 看清这一回合做了什么，回报事实，把总结、关键证据和这一回合的产物交到 Issue 上。下一步怎么走，由 Vibench 按回报和 Issue 的设置决定。
- 同一套验证只做一次。结论分通过、不通过、待你确认三种，要真人做的事交给人，不再判成不通过。
- 用户在 Issue 上看到的是一句结论、一份报告、几张关键截图，以及这一回合产出的设计稿、mockup、调研报告这类产物。

### 各期共用的概念

- **Reporter**：取代现在找总结的 Side Agent。它不参与具体工作：不改文件，不跑测试，不判断证据有没有效、对不对。它只看会话做了什么，找到会话产出的文件，如实回报，并把要你看的文件交到 Issue 上。
- **回报**：Reporter 交给 Vibench 的一份记录：
  - 开发：完成 / 没做完 / 不是开发；
  - 验收：做了 / 没做；做了的话，还有结论和待你确认的项；
  - 总结文件；
  - 证据：验收或 Code Review 的报告和关键截图。它们是证明结果有效的副产品，可以丢弃、可以重来，只跟着验收记录或 Code Review 记录走，不进产物区；
  - 产物：这一回合产出、要你看的东西，比如设计稿、mockup 的 html、调研报告。它们是任务的直接结果，作为一批加到 Issue 的产物区；
  - 一段给人看的结论。
- **验收结论**：通过 / 不通过 / 待你确认。待你确认是指 Agent 能做的检查都满足了，但有几项要人来确认：要真人做的检查，或者没做到的项。
- **验收设置**：Issue 上的「验收」从勾选改成两档：自动（默认）/ 不验收。Code Review 的勾选不变。
- **一轮开发**：从一条做事的会话开始，到它的工作得出结论、或者停下来等人为止。返工（新建会话）开始新的一轮。同一轮里，Vibench 最多自动开一次 Code Review、一次验收会话。

### 分期

| 期 | spec | 内容 |
|---|---|---|
| 一 | [Reporter 与接力](reporter-handoff.md) | Reporter 取代找总结，负责回报；Vibench 按回报和设置决定下一步；结论加「待你确认」；执行会话不再带验收和接力的说明；验收会话和 Code Review 会话不再用命令行交东西；验收改成两档；旧的写命令停用 |
| 二 | [手动入口与 herdr](reporter-manual-herdr.md) | 新建会话的模板里加上「验收」「Code Review」；执行会话里关掉 herdr |

第二期的模板依赖第一期：模板开出的会话按验收会话、Code Review 会话处理。关掉 herdr 不依赖第一期，可以先做。

### 各期都不做的事

- 不自动返工：不通过之后，等人决定。
- Reporter 不核对证据，也不补做验证。
- Vibench 不额外限制证据：沿用每批最多 20 个文件和大小上限，不限制扩展名（2026-11-10 用户决定），交几张、交什么只在提示词里约束。
- 不改写旧的验收记录和旧会话的说明。
- 同一轮开发里，不自动开第二次验收会话。

### 整体验收标准

- [x] 回放 vocalflow-mac #1 这类情况：执行会话照 plan 自己验过，其中一项要真人做。Reporter 回报「做了验收」，结论是「待你确认」，列出这一项；Issue 进入 In Review，不开验收会话；交上来的是报告和几张关键截图。
- [x] 调研的回合只交产物，不验收，不开会话。
- [x] 做了设计、写了 mockup html 的回合，mockup 作为产物出现在 Issue 上，不管这一回合有没有验收。
- [x] 只写了代码的回合，自动开出验收会话。验收会话结束后 Reporter 再回报一次，结论生效，之后不再开会话。
- [x] 执行会话的说明里，没有任何验收、接力、交产物的内容。
- [x] 新的执行会话看不到 herdr，不会自己开 tab 去验收（第二期）。

## Tech Design

每期的现状、数据和代码改动写在各自的 spec 里，这里只写跨期的部分。

### 跨期的关键决定

1. **Reporter 只回报事实，下一步全由 Server 决定**。
   - Reporter 的输出是一份结构化的回报（开发、验收、结论、文件），不含「接下来做什么」。
   - 开不开会话、出什么关注，由 Server 的纯函数 `decide` 按回报、Issue 设置和这一轮的会话序列算出来。
   - 这样 Reporter 换模型、改提示词都不会改变规则；规则可以单测。
   - 也守住了 AGENTS.md 的分工：Dispatcher 只执行，Agent 只回报，判断在 Server。
2. **Reporter 是 Server 的工具，不是 Issue 的会话**。
   - 它沿用 side 会话那套：不在会话列表里，不接受用户命令，只能是 Claude，有固定的权限配置。
   - 它的凭据只能读和交回报。
   - Code Review 和验收会话照旧是 Issue 的会话，由 Server 开，用 Issue 上的 Agent 配置，Claude 和 Codex 都可以。
3. **Agent 的写入口只剩 `vibench report`**。
   - 做事、Code Review、验收会话都不再调用写命令。旧命令统一停用，返回同一句话。
   - 以后要让 Vibench 收什么东西，先考虑由 Reporter 收，不给工作会话加命令。
4. **关注只在一个回合有了结果时出一次**。
   - Reporter 运行期间不出关注；收尾时出最终的关注，或者开会话。
   - 推送因此只发一次，带的是最终原因。
5. **契约版本**：

   | 期 | 协议 | API | 命令行 |
   |---|---|---|---|
   | 一 | `PROTOCOL_VERSION` 15（Reporter 角色） | `API_VERSION` 18 | 0.9.0 |
   | 二 | 不变 | 再加 1（模板的 `kind`） | 不变 |

   - 第二期关 herdr 不经协议：Claude 用现有的 `claudeRuntime`，Codex 在 Dispatcher 里写死。协议不用升级，但 Codex 那部分要换成新的 Dispatcher 才生效（c636275f）；随第一期一起部署的话，第二期的模板部署就不用再重启 Dispatcher。

### 依赖与顺序

- 第二期里关 herdr 的那部分（Claude 内置清单、Codex `skills.config`）不依赖第一期，可以先做先上。它也能顺带减少第一期上线前验收跑出 Vibench 之外的情况（KI-97）。
- 第二期的模板依赖第一期：要有 `decide`、`roundOf`，模板开出来的会话要由 Reporter 回报。
- 第一期内部，协议、数据和契约各自单独提交（AGENTS.md「各模块只改自己的目录」）。

### 实施步骤

- [x] （可选，先做）第二期里关 herdr 的部分：[第二期 spec](reporter-manual-herdr.md)「实施步骤」里 Codex 探针、Dispatcher、Claude 内置清单那几步。c636275f；实机走查并进第一期的验收。
- [x] 第一期：[第一期 spec](reporter-handoff.md)「实施步骤」。2026-11-08 完成并验收通过；验收后按用户决定加了：没有工具调用的回合跳过 Reporter、Reporter 失败自动重跑一次、证据和产物不限扩展名。
- [x] 部署第一期（见下面「部署」），先问用户时间。2026-11-10 live 和托管 Web 发布到 f3d96d12（部署总结（私有归档 2026-11-07-rpt-deploy.md））；Agents 页的 herdr 两项、默认值和会话恢复要登录核对，交给用户。
- [x] 第二期剩下的部分：模板。2026-11-08 完成并验收通过：6e65e477、c3cdbc25、7f7c7ca8，验收后修复 7faafcf7、4bd1b55a。
- [x] 部署第二期：live 部署和托管 Web 发布；live 的 Agents 页加上 herdr 两项。2026-11-08 live 和托管 Web 发布到 f0bd9231（API 19，部署总结（私有归档 2026-11-07-rpt-deploy2.md））；Agents 页不用加：live 没存过清单，内置默认已带这两项（用户 2026-11-08 核对），KI-97 已删。
- [x] 第一期上线一周后，在 `kb/next-up.md` 记一条（已记，2026-11-17）：抽查 live 上 Reporter 的回报（开发、验收两项有没有判错，交的文件多不多），结果写回这份 plan。

### 部署

第一期一次改了协议、API 和命令行，按 `kb/docs/deployment.md` 走，另外注意：

1. **挑空闲时间**：确认没有 Issue 正在验收、没有在等接力的（`pnpm live status` 不列 Issue，问用户或登录 Web 看）。上线时还没生效的批次会在迁移里作废，在等的接力随列删除。
2. **先编译 Dispatcher**：协议升级前 `pnpm --dir apps/dispatcher build`（`deployment.md`「下载产物」），设备才能自动升级到 v15。
3. **`pnpm live deploy --yes`** 会重启 live 的 Dispatcher，结束正在进行的会话，必须先问用户（AGENTS.md「正式环境」）。Orbit 这类子设备收到 4426 后，开了 `auto_update` 的会自动升级。
4. **托管 Web**：`API_VERSION` 变了，`app.vibench.dev` 上的旧版本会停用。要 `pnpm hosted build` 再 `pnpm hosted deploy --host vibench-hosted --yes`，这是 VPS 上的改动，先经用户确认。
5. **命令行**：Server 发出 0.9.0，各设备的命令行在下一次读命令时自动升级。旧会话调用停用的写命令会收到停用说明。
6. **上线说明**（写进这次部署的 session 总结，并告诉用户）：
   - 恢复成默认值的提示词：找总结、自我验收、验收、Code Review；
   - Reporter 的模型设置也恢复成默认（Sonnet）；
   - 所有 Issue 的验收档位都是「自动」。

### 各期都要更新的文档

| 文档 | 第一期 | 第二期 |
|---|---|---|
| 根 `AGENTS.md` | CLI 一行：写操作只剩 Reporter 的 `report`；`summary.ts` 相关描述 | — |
| `apps/server/AGENTS.md` | `summary.ts` → `reporter.ts`、`reports.ts`、`report-decision.ts`，`acceptance.ts` 的描述 | — |
| `apps/cli/AGENTS.md`、`apps/dispatcher/AGENTS.md` | `report` 命令、停用命令；`reporter` 角色 | Codex 的 `skills.config` |
| `kb/docs/glossary.md` | Reporter、回报、待你确认、验收档位、一轮开发；去掉自我验收、申请接力 | — |
| `kb/docs/server-api.md` | Agent 验收、会话的总结、Agent 命令行、关注、推送、提示词 | 会话模板 |
| `kb/docs/agent-messages.md` | 找总结 → Reporter；验收、Code Review 的第一条消息；会话说明；「命令拒绝时的说明」改成停用说明 | 用户新建的会话 |
| `kb/docs/dispatcher-protocol.md` | 协议 v15 | Codex 部分 |
| `kb/docs/claude-code-behavior.md` | J 节加 Reporter 的探针结论 | A16 加 herdr |
| `kb/docs/acceptance.md`、`kb/docs/e2e-scenarios.md`、`kb/docs/stack.md` | 走查步骤、S19–S22、Side Agent 那段 | 模板走查 |
| `kb/docs/web/`（接力、Workbench、提示词、Agent 配置、通知） | 跟着改 | 新建会话 |
| `kb/docs/server-cli.md` | 「重跑独立验收」的第 5 步改成对恢复的做事会话「重新回报」；`acceptance:remove` 按 `subjectSessionId` 找 Reporter | — |
| `kb/known-issues.md` | 删 KI-91（不再需要会话自己申请接力） | 删 KI-97，或按探针结果改写 |

### 跨期的风险

- **回报判错**：Reporter 把「开发完成」判成「没做完」，就不会开验收；把没验判成验了，就会让一个空结论生效。缓解：
  - 结论写在卡片上；
  - 「重新回报」；
  - 第二期的手动模板；
  - 上线一周后抽查。
  - 需要的话再收紧提示词，或者换 Opus。
- **成本**（推测）：每个主会话的每个正常回合都跑一次 Sonnet。一次大约读一两万 token 的上下文加几个文件，比现在的 Haiku 找总结贵一个量级。用户来回聊天的回合也要跑。成本明显时有两个办法：
  - 回合只有回复、没有工具调用时，跳过 Reporter，直接出 `turn_end`。2026-11-10 用户已同意，第一期就这样做（一期 spec PRD 第 1 点已改）。
  - 把模型改回更便宜的。
- **一次部署要碰三处**：协议升级要重启 live 的 Dispatcher，`API_VERSION` 变了要发布托管 Web。漏了托管 Web，手机端会停用；漏了编译 Dispatcher，子设备升不了级。按上面「部署」的顺序做。
