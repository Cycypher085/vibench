---
created: 2026-12-14
tags:
  - questions
  - idle-release
  - sessions
  - web
---

# 释放后的提问：不再因为后续输入作废，加上「取消」

## PRD

### 背景

Agent 提问后，你一小时没答，空闲释放就把进程停了，提问变成 detached。这时在卡片上回答没有问题：回答会作为一条消息发出去，会话随之恢复。但如果你**先发了别的消息**，会话恢复后这个提问就被标成「已作废（continued）」，卡片只读，问题再也补不回来，只能自己手打问题和答案。

「发了别的消息就作废」是 2026-10-09 定的（`kb/plans/2026-10-09-stale-question-after-resume.md`）。当时针对的是 Dispatcher 重启后系统自动发 `Continue.`、Agent 自己往下走的情况，那时 detached 很少见。2026-11-15 加了空闲释放之后，凡是放了一小时的提问都会变成 detached，这条规则就从很少见的边角情况变成了经常会碰到的事。2026-12-14 已经先做了 KI-175 的提示（`1017b25a`、`cc239606`），提醒发消息会让提问作废。这只能避免误操作，作废以后仍然回不去。

实测（真实 claude、Sonnet，`research/detached-analysis.md`）说明，作废规则在最常见的情况下是错的：

- 你发的是别的事（g1）：claude 处理完就结束回合，没有接着做原来的任务。任务仍然卡在这个问题上，从任务的角度看它还在等你回答。之后把回答作为消息补发过去，claude 照着做了。
- 你发的话接着任务说（g2）：claude 自己又问了一遍，出现一张新卡片。
- 只有你的消息把问题绕过去（比如「名字你随便起」）时，这个提问才真的不用答了。这一点没有实测。

另外，进程被停掉的那一刻，claude 自己的记录里把那次提问记成了「用户拒绝了」，所以补答发过去时，它不会以为自己还卡在那次调用上。

live 的数据（2026-11-04 到 12-07，只读查询）：46 个提问，9 个变成过 detached，其中 8 个在卡片上答了，1 个被作废。频率不高，但用户的要求是：回答本来就是从卡片发出的，Vibench 能追溯是哪张卡片，就应该能直接当回答发出。

### 目标

- 提问只在你表态（回答或取消）、Agent 重新问、会话被停或 Issue 结束时结束。发消息、自动继续都不会让它作废。
- 你可以对任何一个提问点「取消」，表示这个问题不答了。

### 共用概念

- **提问的结束方式**，只有这几种：
  - 你回答；
  - 你取消；
  - Agent 在同一条会话里重新提问，旧的 detached 提问被取代；
  - 会话被停、回合被打断、Issue 结束，Agent 撤回请求。这一种和现在一样。
- **补答**：给 detached 的提问回答，回答作为一条消息送给 Agent。发过别的消息之后补答，用的也是同一条路。
- **取消**：你对一个提问说「不答了」。进程还在、Agent 卡在这次调用上时，Agent 收到一句中性的说明：你取消了哪个问题、没有回答。进程已经不在（detached）时只记账，不告诉 Agent。
- **权限请求不在本次范围内**：detached 的权限请求照旧在会话继续后作废（它没法再批准）。

### 分期

| 期 | 内容 | 执行 · 审阅 | 文件 |
|---|---|---|---|
| P0 | 开发前补测：Claude 的取消和补答，Codex 的恢复、补答与拒绝方式 | Sonnet · 不审 | 本文「P0 补测」 |
| P1 | 规则与取消：会话包、协议、Server、prompts、HTTP 契约、文档 | Astra · Claude 审 | [rules-and-cancel.md](rules-and-cancel.md) |
| P2 | Web：取消按钮、取消和取代后的卡片、输入框上方的提示 | Astra · Claude 审 | [web.md](web.md) |
| P3 | 对着真实 claude 走查 | Sonnet | 本文「P3 走查」 |

写 plan 前的分析在 [research/detached-analysis.md](research/detached-analysis.md)。plan 写好后由 Neon 审过一轮，报告在 [research/plan-review.md](research/plan-review.md)（末尾是复核，结论是可以开工）。阻断项和复核提出的 N1–N3 都已经改进各期的 spec。文中写的「审阅 B1」等编号，指的就是这份报告。

P1 和 P2 一起发布：`API_VERSION` 对不上时 Web 会停用。

### 不做的事

- 不让 Agent 在恢复时自动重新提问（分析里的方案 B）。重新问不问由 Agent 自己判断。
- 不把回答附在下一条普通消息上（方案 C）；不往输入框里预填回答（A-Web）。
- 不新增「已回答（补发）」之类的状态，也不新写补答的说明。补答沿用现在 detached 回答那句话，那句话在发过别的消息之后仍然准确。
- detached 的提问被取消时不通知 Agent。
- 不改权限请求和 plan 请求的规则。
- 不改 Coordinator：它的会话不把提问交给用户（`launch.requests` 不是 `ask`），不受这次改动影响。
- 已经被作废（`continued`）的旧提问保持作废，不迁移，不恢复成可以回答。
- 不调整空闲释放的时长。
- 取消不弹确认框，取消后不能撤回。

### 验收标准

- [x] 进程释放后先发一条别的消息，提问卡片仍然可以回答，Issue 仍显示等你回答；补答后卡片变成「已回答」，Agent 照着回答做。
- [x] Dispatcher 重启后自动发的 `Continue.`、额度重置后的继续，不会让提问作废。（单测覆盖，实机没走）
- [x] Agent 在同一条会话里重新提问时，旧的 detached 提问显示「已作废」，写明 Agent 重新问了；只有新卡片在等你。
- [x] 进程还在时点「取消」：Agent 收到「你取消了哪个问题、没有回答」，没有让它停下的指令；排在后面的消息随后送到 Agent。
- [x] 进程已释放时点「取消」：不恢复会话，不给 Agent 发东西；卡片显示「已取消」，Issue 的关注变成回合结束，不推送通知。发过别的消息、Agent 已经答完停下的会话（进程还在但空闲）也一样。
- [x] 回答已提交、还没确认送到时，不能取消。
- [x] 刚给已释放的会话发了消息、会话还在恢复时，去卡片上补答不会被拒绝。
- [x] 权限请求的行为和现在一样。（单测覆盖，P3 里 plan mode 不产生权限请求，实机没走）
- [x] 输入框上方的提示不再说「会作废」。

## Tech Design

### 方案

两处改动：

1. 设备上会话包里的作废规则（「continued」）不再适用于提问，只留给权限请求。
2. 新增「取消提问」这个动作，在 Web、Server、协议、设备上各加一层。

补答完全沿用现有的 detached 回答路径（回答作为消息发出，`answerRequestId` 指向卡片，送到后标记为已回答），不新增状态和说明。

关键决定：

| 决定 | 理由 | 否决的备选 |
|---|---|---|
| 提问不因任何后续输入作废，用户发的消息和自动输入（`Continue.`、额度继续、后台任务超时提醒）都一样 | 只剩一套规则，由用户表态决定。Claude 的阻塞提问实际上和自动输入撞不上；真正撞上的是 Codex 的非阻塞提问，它本来就不算「在等你」，留着可答，答不答由用户点 | 只让用户的消息不作废、自动输入照旧作废（两套规则）；只让非阻塞提问照旧作废 |
| Agent 在同一条会话里又提问时，同一会话里 **detached** 的旧提问被取代（`superseded`） | 避免两张卡片同时在等你（g2）。只看这一条会话自己的记录就能判断，可以放在设备侧。只限 detached，因为 Codex 的非阻塞提问可能同时挂着好几个，彼此无关 | 新提问取代所有旧提问 |
| 取消的范围：进程在不在都能取消 | 进程在时取消，顺带解开 KI-170（Agent 卡在提问上，发的消息要等回答后才读到） | 只允许取消 detached 的提问 |
| 进程在时，取消给那次调用一个结果：中性陈述「用户取消了这个问题、没有回答」，列出问题原文。不写 stop、不写等用户，也不写「请自行判断」 | 也许已经推进很久了，取消本身是正常的事，接下来怎么做交给 Agent 判断 | 复用终端拒绝的原句（里面有「STOP … wait for the user」） |
| detached 的提问被取消时只记账 | 那次调用已经不在了；要告诉 Agent 就得发一条新消息，进程不在时还会把会话拉起来、打断 Agent 手上的事 | 发一条带 `origin` 的说明消息 |
| 记账取消（detached）之后，如果会话没在工作、没在恢复、没有排着的输入，关注改成 `turn_end`，不推送 | 任务确实停着，在等你的下一句话。除了进程不在，也包括进程在但已经空闲（g1：发了别的消息、回合已结束，之后不会再有 `turn_end` 事件，不补就会丢掉关注）。你刚刚自己点的取消，所以不推送 | 清掉关注；显示暂停连接 |
| 对提问去掉两道围绕作废设计的并发保护（发消息时补答被拒；补答提交时发消息被拒，返回 `answer_submitting`） | 提问不再作废，这两道保护没有作用了，还会挡住主路径：先发消息唤醒会话，紧接着补答 | 保留 |
| 新增协议命令 `sessions.cancel_request`，不复用 `sessions.answer` | `answer` 的结果必然是「已回答」，取消的结果是「已取消」 | 给 `sessions.answer` 加标记 |
| Codex 进程还在时，取消方式等 P0 的 E3 定。如果拒绝不干净，Codex 进程还在时不给「取消」，detached 的照样可以取消 | 不打断 Agent 正在做的事 | 先打断回合再取消 |

### 数据变动

- 提问条目的 `closedReason` 新增两个取值：`user`（你取消的）、`superseded`（被新提问取代）。`continued` 保留：历史数据不动，权限请求以后照旧用它。会话包 `items.ts` 和 `packages/http/src/sessions.ts` 两处的类型同步改。
- 设备通知 Server 的 `request_closed` 事件，`reason` 新增 `user`、`superseded`（`packages/sessions/src/types.ts` 的 `RequestClosedEvent`）。
- 不加表，不迁移。升级时还挂着的 detached 提问，按新规则自然不再会被作废。

### 接口变动

- HTTP：
  - 新接口 `POST /api/sessions/:sessionId/requests/:requestId/cancel`，没有请求体，返回 `{ item }`（和 `answer` 的返回形状一致）。错误码见 P1：不是提问 400，已结束、送达未知、只读、Codex 不支持取消为 409。
  - `RequestItem` 正式声明 `answerDelivery`，Web 用它判断能不能取消。
  - `Session` 加 `waitingRequestId`，提问滚出时间线最后一页时，Web 靠它单独取。
  - 补答 detached 提问时，会话正在恢复（`starting`）不再返回 409。
  - 回答或取消在途时，普通消息不再返回 `answer_submitting`。

  `API_VERSION` 从 111 加到 112，更新 `api-contract.ts`，运行 `pnpm api:contract --record --base HEAD`。
- 协议：`sessions.cancel_request { sessionId, requestId, inputId, native: json | null }`，`native` 是 Server 拼好的原生拒绝结果，detached 时为 null。`PROTOCOL_VERSION` 从 29 加到 30。先改 `fixtures/` 和测试，再改 zod，再 `pnpm gen:schema`。
- prompts：`composeReply` 新增 `{ kind: 'question_cancelled'; agent; questions }`，加快照 `replies/claude-question-cancelled.txt`（Codex 依 E3 的结果再加）。
- 详细见 [rules-and-cancel.md](rules-and-cancel.md)，Web 的部分见 [web.md](web.md)。

### 风险与待定

- **Codex 全是推测**：恢复后怎么看待悬空的 `request_user_input`、补答照不照做、能不能拒绝，等 E3 实测。
- **claude 收到中性的取消说明后怎么做**，没测过（E1）。工具结果是一个错误，它可能停下，也可能接着做。两种都可以接受，但要写进 `claude-code-behavior.md`。
- **去掉并发保护**之后，会不会出现「补答和普通消息都送到了，但顺序和用户想的相反」：两条都是用户自己发的，顺序由送达先后决定，可以接受；实现时确认没有别的地方依赖这两道保护。
- **测试**：`requests-continued.test.ts` 里只有提问和 plan 的用例，权限请求被作废的规则现在没有单测守着。P1 先给它补上用例，再改规则。Server 有六七个测试断言了旧的 `continued` 和 `answer_submitting` 行为，清单在 P1。
- **提问挂着期间，普通回合不触发 Reporter**：关注一直是 `question`，回合结束后不整理回报，要等提问结束后的下一个完成回合。这是「提问一直算在等你」带来的结果，这次接受，P3 记录实际表现。
- **Web 找提问的方式要改**：现在 `awaitingAnswer` 一旦提问后面有别的条目就认为没在等了。这次让提问跨过后续消息继续等，所以「待你处理」和输入框上方的提示都要换成新的找法，见 P2。
- 根 `AGENTS.md`「用户写的内容原样发送」：补答沿用现有的拼法；取消是 Server 拼文字的新增一处，按 `kb/docs/agent-messages.md` 登记，不冲突。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- 作废规则：`packages/sessions/src/continuation.ts`（`isClosableQuestion`、`continuedBy`、`continuationOf`、`continuedQuestions`）、`packages/sessions/src/requests.ts` 的 `expireContinued`、`continuedAfterRestart`。调用方是 `input.ts:85`（发输入时记下 `continuation`）、`ingest.ts:124`（回合开始时）、`context.ts:294`（送达时）、`reconcile.ts:148`（重启后）。
- 回答：`requests.ts` 的 `answerable`、`answer`、`asMessage`、`requireNoCompetingInput`、`deliveryChanged`；Server 的路由在 `apps/server/src/http/app.ts:1058`，拼回答在 `apps/server/src/domain/question-answer.ts` 和 `apps/server/src/agents/{claude,codex}/`，`answer_submitting` 在 `apps/server/src/domain/issue-sessions/in-flight.ts`。
- 关注：`apps/server/src/domain/issue-sessions/reactions/request-closed.ts` 收到 `request_closed` 后清掉 `question` 关注。
- 文档：`kb/docs/server-api.md`「回答提问」「权限请求」「detached 提问的有效期」，`kb/docs/agent-messages.md`「拼进用户消息的」，`kb/docs/web/workbench.md`「提问」那段与「提问还开着时发的消息」。

### 实施步骤

- [x] P0 补测（下面「P0 补测」），结论写进 `kb/docs/claude-code-behavior.md`，定下 Codex 的取消方式
- [x] P1：[rules-and-cancel.md](rules-and-cancel.md)
- [x] P1 审阅（Claude）
- [x] P2：[web.md](web.md)
- [x] P2 审阅（Claude）
- [x] P3 走查（下面「P3 走查」）
- [x] 协调者：从 `kb/known-issues.md` 里移除相关条目（如有），session 记录写下空闲释放和作废规则冲突的来龙去脉

### P0 补测

用真实的 Agent，模型 Sonnet，经 dev 配置里的代理（只读 `~/.vibench.dev/dispatcher.toml` 的 `claude_proxy`）。在系统临时目录里建一次性仓库，不碰 dev、live、`~/.vibench`。从 `tmp/2026-12-14-known-issues/ki-detached-analysis/exp/exp.ts` 复制一份改，它直接用 Dispatcher 的 `SdkDriver`。每项至少跑 2 次，保留原始会话记录。

| # | 做法 | 记录什么 |
|---|---|---|
| E1 | Claude 提问后，用中性的取消说明（P1 拟定的英文原文）作为拒绝结果回给那次调用，同时有一条消息排在后面 | claude 接着做、停下还是重新问；排着的消息是否随后被处理 |
| E2 | Claude：释放（`session.stop()`）→ 发一条无关的消息 → 用现在的 detached 回答格式补答 | 是否照回答去做（g1 只跑过 1 次） |
| E3 | Codex 在 plan mode 下提问：① 释放后 `thread/resume`，看它怎么看那次没有结果的 `request_user_input`；② 发别的消息后补答；③ 进程还在时试几种拒绝：报错回复、空回答，必要时试先打断 | 每种方式 app-server 收不收、模型怎么继续；推荐 Codex 的取消方式 |

结论写进 `kb/docs/claude-code-behavior.md`（按它现有的编号），把 Codex 取消方式的结论交给 P1。

### P3 走查

按 `kb/docs/verification-steps.md`，用 `apps/e2e` 的 `pnpm stack`（见 `kb/docs/stack.md`），真实 claude，Sonnet，不碰 dev 和 live。为了不等一个小时，把空闲时限设小（`VIBENCH_IDLE_TIMEOUT_MINUTES=1`），或者用设备页的【释放】。

1. 提问 → 释放 → 发一条别的消息 → 卡片仍可答，Issue 仍等你回答 → 补答 → 卡片「已回答」，Agent 照做。
2. 提问 → 释放 → 发一条接着任务说的消息 → 如果 Agent 重新问，旧卡片显示「已作废」，只有新卡片在等你。
3. 提问 → 释放 → 取消 → 不恢复会话，卡片「已取消」，关注是回合结束。
4. 提问（进程还在）→ 发一条消息（提示写着要回答或取消之后才读到）→ 取消 → Agent 收到中性说明，随后读到那条消息。
5. Codex：如果 E3 定为可以取消，走一遍第 4 条；否则确认进程还在时没有「取消」按钮、detached 的可以取消。

复杂的流程用桌面 Chrome 的窄屏宽度走；手机只看卡片上的「取消」和提示能不能正常用。证据放进 `tmp/<日期>-<任务名>/`。

### 测试与验证

| 验收标准 | 在哪一期覆盖 |
|---|---|
| 发了别的消息、自动继续都不作废；只有这几种结束方式 | P1：property test（固定 seed）＋改写后的 `requests-continued.test.ts` |
| Agent 重新提问时取代旧的 | P1 单测，P3 第 2 条 |
| 进程在时取消，Agent 收到中性说明 | P1 单测＋快照，P0 E1，P3 第 4 条 |
| 进程不在或空闲时取消只记账，关注变回合结束 | P1 单测（会话包＋Server 的反应），P3 第 3 条 |
| 回答在路上时不能取消；补答不被刚发的消息挡住 | P1 单测 |
| 权限请求不变 | P1：`requests-continued.test.ts` 新增 detached 权限请求被作废的用例（现在没有），先在旧代码上通过 |
| 提示不再说「会作废」 | P2 决策表测试、故事 |

### 要更新的文档

`kb/docs/server-api.md`（回答提问、取消提问、detached 提问的有效期、权限请求里引用的那句、空闲释放里「下次回答改为随消息恢复」）、`kb/docs/agent-messages.md`（新增一行）、`kb/docs/glossary.md`（`closedReason` 的取值、「已取消」「已作废」在请求上的意思）、`kb/docs/dispatcher-protocol.md`（新命令和协议版本）、`kb/docs/web/workbench.md`（P2）、`kb/docs/claude-code-behavior.md`（P0）。
