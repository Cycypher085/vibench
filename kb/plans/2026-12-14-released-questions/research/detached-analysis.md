# 进程释放后的提问：发过普通消息之后，能不能保留或续上？

ki-detached-analysis · 2026-12-14 · 基于 master `6bdf167f` 的代码和三组真实 claude 实测（Sonnet，经代理）

> 存档说明：这是写 plan 之前的分析，原样保留。最后定下的方案与这里的建议不同（见 `../index.md`「方案」）：没有采用 A-Web 或 A-正式，而是让提问不再因后续输入作废，并加上「取消」。文中的 `exp/` 路径指 `tmp/2026-12-14-known-issues/ki-detached-analysis/exp/`。

## 先说结论

1. **规则本身可以改，但只能改一半。**「作废之后仍可以补发回答」做得到，而且不难；「发过消息之后，这个提问仍然算等你回答」不建议做，问题出在 Vibench 怎么记「在等你」，跟消息通道无关。
2. **你的直觉里成立的部分**：释放进程后，回答本来就是作为一条普通消息发给 Agent 的。消息不挑时候，晚一点送到 Agent 照样能用。实测（第 1 组）：先发一条无关的消息，再把回答作为消息补发，claude 照答案做了。所以「让这个提问成为能继续发送的东西」逻辑上站得住。
3. **有隐含前提、不成立的部分**：
   - 「进程恢复后把问题续上」，意思如果是 Agent 自己重新问一次，这一步 Vibench 控制不了，要看 Agent 愿不愿意。实测里，用户的消息接着原来的任务说时，claude 自己又用 `AskUserQuestion` 问了一遍（第 2 组，1/1）；消息讲的是别的事时，即使在前面加一句 Vibench 的提醒，它也没有再问（第 3 组，2/2，消息里有「只回答数字」这个干扰，结论偏弱）。
   - 「即使发过消息也保留为待答」：Agent 已经接着干别的了，提问却还挂着「等你回答」，Issue 的关注、会话状态、通知会和实际情况矛盾。Agent 自己又问了一遍时，界面上还会出现两张一样的卡片。
4. **当初定「一旦继续就作废」的时候，空闲释放还没有。**规则是 2026-10-09 定的，那时 detached 只在 Dispatcher 重启时出现，很少见。2026-11-15 加了空闲释放，之后凡是放了一小时没答的提问都会变成 detached，这条规则就从边角情况变成了日常会碰到的事。空闲释放的计划只验了「释放后回答」，没考虑「释放后先发消息」。KI-175 疼，根子在这里。
5. **建议**：
   - 第一步：KI-175 的提示（`ki-released-hint` 在做）照常上。建议在提示里多说半句：想补充的话，写在卡片的「整体想法」里，跟回答一起发。这条路现在就能用，不会让提问作废。
   - 第二步（你想要「能继续发送」的话）：给已作废（`continued`）的提问卡片加回填写表单，提交后把回答作为一条「迟到的回答」消息补发，「在等你」的规则不动。分两档：**只改 Web**（填完放进输入框，你自己发出，不动接口）或者**正式补发**（走回答接口，卡片变「已回答」，Agent 收到的开头说明会讲清这是会话继续之后才送到的回答）。值得做，但优先级不高于 KI-175。
   - 不建议：让 Agent 自动重新问（方案 B），把回答并进下一条消息（方案 C），把提问保留为待答。

---

## 一、现状怎么回事

### 术语

- **提问**：Agent 调用一次工具来问你。Claude 用的是 `AskUserQuestion`，Codex 用的是 `request_user_input`（app-server 发给 Dispatcher 的一个请求，等它回复）。工具调用要等到结果才算完。
- **原生回答**：进程还在、还在等这次调用时，回答直接成为这次调用的结果（Claude 的 `updatedInput.answers`，Codex 按题目 ID 回复）。
- **detached**：等这次调用的进程已经不在了（被释放、Dispatcher 重启），提问记录还在。这时回答不能再作为调用结果交回，改成发一条普通消息。
- **continued 作废**：detached 的提问还没回答，会话又收到别的输入（你的普通消息、自动的 `Continue.`、额度继续、后台任务超时提醒），并且这条输入已经确认送达，这个提问就变成 `cancelled`，`closedReason: "continued"`，不能再回答。

### 时间线（Claude）

| # | 发生什么 | 在哪 | Agent 看到的 |
|---|---|---|---|
| 1 | claude 调用 `AskUserQuestion`。设备经 SDK 的权限回调拿到请求，时间线上出现一张提问卡片，状态 `pending` | `packages/sessions/src/requests.ts` `requestArrived` | 它在等这次调用的结果 |
| 2 | 空闲 60 分钟（`VIBENCH_IDLE_TIMEOUT_MINUTES`）。等你回答不算在工作，可以释放（`idle.ts` `releaseBlocker`）。设备给会话打上 `release` 标记，正常停掉进程 | `idle.ts` | — |
| 3 | 停进程时 SDK 撤回了这个请求（`request_cancelled{reason:'stopped'}`）。因为是释放，提问不作废，只标 `detached`（`cancelledByAgent` 里 `released` 那一支，requests.ts:392–393）。会话记为 `ended/released`，页面显示「暂停连接」 | `requests.ts` | — |
| 4 | **claude 自己的会话记录里**，这次调用后面写着：一条出错的工具结果 `The user doesn't want to proceed with this tool use. … STOP what you are doing and wait for the user to tell you how to proceed.`，然后是 `[Request interrupted by user for tool use]`，然后是 claude 回的 `No response requested.`。4 次运行都是这样（`exp/out/*.md`、`exp/out/transcripts/`） | Claude Code 写的 | **claude 恢复后看到的是「用户拒绝了这次提问」**，并不知道其实只是进程被收了 |
| 5a | **你在卡片上回答**：`answer()` 发现进程不在，走 `asMessage`：发一条带 `origin: question_answer` 和 `answerRequestId` 的消息，会话带着这条消息恢复。这条输入不会触发作废规则。消息送达后，提问变成 `answered` | `requests.ts:205–266`、`deliveryChanged` | 一条用户消息，全文见快照 `apps/server/test/fixtures/agent-messages/replies/claude-answer-detached.txt`：开头是 Server 的一句 `The AskUserQuestion call you made before this session was interrupted never got its result. Here are my answers to those questions; continue from them and do not ask the same questions again.`，后面是整体想法原文（如果写了）、`Questions asked:`，每题的问题原文和你的回答 |
| 5b | **你直接发普通消息**：`send` 时 `continuationOf` 记下此刻还在等的 detached 提问（`continuation.requestIds`，`resuming: true`）。会话带着消息恢复，消息送达（或者恢复后的进程报告开始工作）后，`expireContinued` 把这些提问改成 `cancelled` + `continued` | `continuation.ts:100–108`、`requests.ts:657–665` | 只有你的消息原文。Server 不另外说明那个提问 |
| 6 | 5b 之后卡片只读，写着「会话已继续，这个旧提问已失效，不能再提交回答」。**之前填过一半的话**，会显示「未发送的草稿」和【复制草稿】（`QuestionCard.tsx:214–226`）；**没填过就什么都没有**，选项也点不了 | Web | — |

5b 之后 claude 会怎么做：第 1 组发的是无关的消息（问 add.js 里导出了几个函数），它答完就结束了，没有再问，也没自己挑一个文件名去建。第 2 组发的是接着任务说的话（「文件内容改成写 hello」），它**自己又调用了一次 `AskUserQuestion`**，问的还是同一个问题。这次是新的原生请求，界面上会出现一张新卡片，可以正常回答；按的话就建了 beta.txt，内容是 hello。

### 时间线（Codex）有什么不同

- Codex 的提问是 app-server 发给 Dispatcher 的一个 RPC 请求（`item/tool/requestUserInput`）。目前只在 plan mode 里实测到过结构化提问（`kb/docs/dispatcher-internals.md`「Codex」）。
- 释放时 app-server 进程被停掉，请求跟着消失。设备同样把它标成 detached（走的是同一段 `cancelledByAgent`）。
- 回答 detached 提问时，发的是 Codex 自己的说明 `CODEX_DETACHED_ANSWER_INTRO`（`The request_user_input request from before this session was interrupted is no longer active. Here are my answers; …`）加各题回答（快照 `codex-answer.txt` 的 detached 段）。
- 作废规则和 Claude 完全一样，同一段代码。
- **没验证**：用 `thread/resume` 恢复后，模型在历史里看到的那次提问是什么样子。这次没跑 Codex 实测。推测：没有结果的那次调用会被 Codex 补上一个「已中止」之类的结果，但没有证据。
- Codex 还有两种 Claude 没有的情况：
  - `isBlocking: false` 的题目：Agent 问完不等回答，自己接着干。当初定这条规则，起因就是这种情况。
  - 写了整体想法的回答：要先打断回合再发消息，打断后发送失败时，进程还在，但提问已经是 detached（server-api.md 第 2963 行）。

## 二、为什么当初定成「一旦继续就作废」

### 出处

- 设计依据：`kb/plans/2026-10-09-stale-question-after-resume.md`，实现总结 `私有归档·2026-10-09-stale-question-after-resume.md`。运行时分层第 6 期的 I29（`kb/plans/2026-12-07-runtime-layering/issue-on-sessions.md:192`、`:305`）只是把这条规则原样搬进了会话包，从 Server 读的时候修正，改成在设备上事件到达时做，**没有重新讨论规则本身**。
- 起因（plan 第 15–17 行）：一条 Codex 执行会话提了一个 `isBlocking:false` 的问题，回答因为 Dispatcher 离线没发出去。重启后会话自动收到 `Continue.` 接着干，**旧提问还显示「等你回答」，表单还能提交**。原话：「提交可能向正在进行的新工作发送过时回答」，「用户希望旧问题采用类似已回答卡片的只读展示，不再允许提交。」
- 也就是说，「作废、只读」是你自己 2026-10 定的，前提是那个场景：自动继续，Agent 自己往前走了。

### 它防的是什么，对提问和权限请求分别成不成立

| 防什么 | 对提问 | 对权限请求 |
|---|---|---|
| 「等你回答」和实际情况矛盾：Agent 在干别的，提问还挂着等待，关注和通知都在催你 | **成立**。这是保留规则主体的主要理由 | 成立（不过 detached 的权限请求本来就不算在等你） |
| 过时的回答送进正在做的新工作，把 Agent 带偏 | **部分成立**。当初的场景是自动继续，你没有表过态。如果是你自己看完明确点了「补发」，这就是你的决定，和你手打一条消息没有区别 | 成立 |
| 没有原生调用接收回答，放行了也没东西可执行 | **不成立**。提问的回答本来就改成消息发了（detached 路径），而且带着问题原文 | **成立**。放行一次已经不存在的工具调用没有意义（server-api.md:2074 已经因此直接 409） |
| Server 分不清回答属于哪一轮 | 不成立。消息里带着问题原文和选项 | — |
| 并发：回答和继续的输入同时在路上，送达状态不确定 | 这件事由另一套机制管（`answer_submitting`、`request_delivery_unresolved`、`requireNoCompetingInput`），和作废与否无关，改规则时要保留 | 同左 |

### 提问和权限请求能不能分开

能，而且很容易：`isClosableQuestion`（`continuation.ts:22–25`）把 permission 也算进去，只是为了把记录收尾。不过分开的意义很小。权限请求现在由设备自动允许（server-api.md:2055），detached 的权限请求不管有没有作废都不能决定（409），作废只是把显示从「已作废（detached）」换成「已作废（continued）」。**任何改动都应该只动提问，权限请求保持现状。**

### 时间上的错位（这是本题的关键背景）

- 2026-10-09：定作废规则。detached 只在 Dispatcher 重启时出现。
- 2026-11-15：空闲释放（`kb/plans/2026-11-15-idle-reclaim-and-process-monitor/idle-reclaim.md`）。它的明确目标之一就是「提问放着没答」的会话（第 18 行），验收只写了「等提问被释放：回答后带着回答恢复」（第 234 行），没有讨论「释放后先发普通消息」。
- 结果：放了一小时没答的提问都会变 detached，作废规则从很少碰到变成经常碰到，而用户看不出进程已经释放了（KI-175）。

## 三、方案逐个评估

各方案共同的约束：根 `AGENTS.md` 的「设备侧不出现业务的名字」「用户写的内容原样发送」「Agent 配置按会话快照」「等人的会话空闲够久就释放」，`apps/web/AGENTS.md` 的「发给 Agent 的文字由 Server 拼，Web 只交选了什么、写了什么」，`packages/sessions` 的「包里不拼文字」「设备侧行为对 Server 可见就加协议版本（D26）」。

### A 保留可答（作废后仍可补发）

分三种做法：

**A-全：继续之后提问仍然是待答**，不作废。
- 用户看到的：卡片一直可以填，Issue 一直显示「等你回答」，Agent 那边却在干活。
- Agent 自己重新问一遍时（第 2 组就是这样），会有两张一样的卡片。新卡片是原生的，Agent 卡在它上面；你去答旧卡片，答案作为消息排队，要等新卡片答完 claude 才读得到（`workbench.md` 的「回答提问之后，Agent 才会读到这里发的消息」）。这是个死胡同。
- 要补的规则：新提问出现时关掉旧的；「在等你」不算已继续的提问。补完其实就等于下面的 A-正式。
- **不建议。**

**A-正式：作废规则不动，只是 `continued` 的提问还能补发一次回答。**
- 用户看到的：卡片写「会话已继续，这个提问已失效；仍可以补发回答，Agent 会作为一条新消息收到」，下面是折叠的表单和【补发回答】。发出后卡片变「已回答（会话继续后补发）」。Issue 的关注和「在等你」不受影响，因为它已经不算在等了。
- Agent 看到的：一条用户消息。开头是新的一句固定说明（Claude、Codex 各一句，写在 `@vibench/prompts`），大意是：「你在会话中断前用 AskUserQuestion 问过下面的问题，会话之后已经继续了；这是我现在补的回答，结合目前的进展考虑，不要再问同样的问题。」后面是整体想法原文和 `Questions asked:` 各题，和现在 detached 的格式一样。问题和选项的原文来自请求记录里 Agent 自己的输入，由 Server 经 `composeReply` 拼。你写的部分原样发送，不违反「用户写的内容原样发送」，和现在 detached 的回答同一种做法。但这是 Server 拼文字的**新增一处**，要按 `agent-messages.md` 的要求加快照、写进那张表。
- 要改的层：
  - `packages/sessions`：`answerable()` 接受 `cancelled + continued` 的提问（只限提问，不含权限请求）；`deliveryChanged` 现在只在 `state === 'pending'` 时记已回答（requests.ts:359），要允许 continued → answered；`requireNoCompetingInput` 照旧。设备行为对 Server 可见，所以 `PROTOCOL_VERSION` 要加 1。
  - Server：回答接口「检查的顺序」（server-api.md:2049）现在对已作废的一律 409，要放行这一种；选新说明的地方。
  - `packages/prompts`：两句说明和快照。
  - `packages/http`：卡片要知道能不能补发（可以由 `closedReason === 'continued'` 加 `state === 'cancelled'` 推出来，不一定要新字段），以及「补发后已回答」的标记（比如 `lateAnswer: true`）。改了含义就要加 `API_VERSION`。
  - Web：卡片、`lib/question.ts`、故事。
  - 文档：`server-api.md`（有效期、回答提问）、`workbench.md`、`agent-messages.md`、`glossary.md`。
- 硬约束：设备侧只是「请求、输入」层面的事，不涉及业务的名字，满足；快照规则不涉及；空闲释放反而更站得住：释放之后提问不再一碰就碎。
- 已有数据：已经是 `continued` 的提问按新规则也能补发，因为条件就是它现有的状态，不用迁移。升级前的旧会话本来就只读，不受影响。`continuation` 字段不变。
- 测试影响：`requests-continued.test.ts` 和对照测试 `requests-continued-parity.test.ts` 不变，因为规则没变。要加的是「continued 之后补发」的几条：只补一次、在途时拒绝、权限请求不行、Codex 的说明。
- 风险：Agent 已经往前走了，补发的回答可能和你之后说的话冲突。但这是你看过之后自己点的，和你手打一条消息一样。Codex 的 `isBlocking:false` 题目正是当初出问题的场景，可以只对阻塞题开放补发（推测这样更稳，具体由你定）。

**A-Web：只改 Web，最小版本。**
- `continued` 的卡片上照样显示表单（或者打开「未发送的草稿」那一段），把【复制草稿】换成或加上【放进输入框】：用现成的 `draftText`（问题原文 + 选项 + 自填 + 整体想法）填进输入框，你可以改，再作为**你自己的普通消息**发出去。
- Agent 看到的：你的消息原文，没有 Server 的说明。因为问题原文在消息里，claude 应该认得出是在回答它之前的提问（推测，没实测这个格式）。
- 要改的层：只有 Web（`QuestionCard.tsx`、`lib/question.ts`、输入框的填入、故事、`workbench.md`）。不动接口、协议、`API_VERSION`。
- 规则边界：`apps/web/AGENTS.md` 写的是「发给 Agent 的文字由 Server 拼」。这里的文字是你看过、能改、以自己名义发的草稿，现在的【复制草稿】就是这样，所以算延续已有做法。但这条线由你来定：如果你认为输入框里的预填也必须由 Server 拼，就退回 A-正式。
- 缺点：卡片仍显示「已作废」，和后来那条消息没有关联；消息里没有说明「这是迟到的回答」。

### B 恢复时让 Agent 重新问

- 想法：恢复时告诉 Agent「你之前的提问没有得到回答，需要的话用 `AskUserQuestion` 重新问」。这样回答又走原生路径，问题算是「续上」了。
- 证据：
  - 第 3 组：Vibench 的说明加上你的消息（发在同一条里），2 次都**没有**重新问，claude 只答了你的消息。有一个干扰：消息里有「只回答数字」。
  - 第 2 组：不加任何说明，消息接着任务说，claude 自己就重新问了（1/1）。
  - 也就是说，Agent 自己需要这个答案时会问，不需要时说明也推不动它。重新问不问由 Agent 判断，Vibench 控制不了，行为还会随 Claude Code 和模型版本变。
- 说明放在哪，每种都有问题：
  - 拼进你的消息前面：消息就不再只是你写的了，需要另外的标记，和「用户写的内容原样发送」的精神冲突。
  - 单独发一条带 `origin` 的 Server 消息：同一次恢复要发两条输入，有顺序和部分失败的问题。会话包不拼文字（K15），说明得由 host 给。设备要知道「这次输入在作废一个提问」，这件事设备现在就知道（`continuationOf`），所以做得到，但链条长。
  - 放进系统说明（`systemAppend`）：违反「Agent 配置和说明按会话快照」，而且 Codex 恢复时不接受新的系统说明。
- Codex：普通模式下没有提问工具（已确认的提问能力只在 plan mode），想重新问也问不了。
- 另一个副作用：Agent 可能把已经过时的问题再问一遍，打扰你。
- **不建议作为机制。**它能做的，Agent 在需要时已经自己做了（第 2 组）。

### C 回答变成下一条消息的附件

- 想法：提问卡片保留，你下一次发普通消息时，把卡片上的回答一起带上发出去。
- 等价于「先补发回答（A），再发你的消息」，只是把两步合成一步。代价：要么是两条输入的顺序和原子性问题（回答送到了、消息失败了怎么办），要么是 Server 把你的消息和它拼的回答合成一条，标记和「原样发送」都要重新定义。界面上「这次发送会带上哪张卡片的回答」也不直观。
- 现在就有一个近似的做法：在卡片上回答，并把想说的话写进「整体想法」。detached 的回答消息会把整体想法原文带上，而且不会让提问作废。
- **不建议。**能做到的，A 加上一句提示都能做到。

### D 保持现状，加提示（KI-175）

- 用户看到的：释放状态下、提问还有效时，输入框上方写「直接发消息会恢复会话，这个提问随之作废；要回答请用上面的提问卡片。」（`ki-released-hint` 在改 `apps/web/src/lib/question-wait.ts`，工作区里已经有未提交的改动）。
- 建议多加半句：「想补充的话写在卡片的『整体想法』里一起发」。这样「回答 + 说话」一次发出，提问也不会作废。
- 代价最小，只改 Web。但它只是避免误操作，作废之后照样回不去。没填过卡片的人发了消息，那个问题就补不回来了，只能自己手打。

### 对比表

| | 用户看到 | Agent 看到 | 要改的层 | `API_VERSION` / 协议 | 依赖 Agent 配合 | 风险 | 建议 |
|---|---|---|---|---|---|---|---|
| A-全 待答保留 | 卡片一直可答，「等你回答」一直挂着 | 迟到的回答消息 | sessions、Server、http、Web、prompts | 都要加 | 否 | 状态矛盾，和 Agent 重新问的卡片冲突 | 不做 |
| A-正式 作废后可补发 | 「已失效，仍可补发」+ 表单，发后「已回答（补发）」 | 新的固定说明 + 问题原文 + 你的回答原文 | sessions（answerable、deliveryChanged）、Server、prompts、http、Web、文档 | 都要加 | 否 | 补发的内容和之后说的话冲突（是你自己决定的） | 想要「已回答」状态时做 |
| A-Web 放进输入框 | 作废卡片上能填，【放进输入框】，以你的名义发 | 你的消息原文（含问题原文） | 只有 Web | 都不用 | 否（认得出是回答属于推测） | 没有说明，卡片仍显示作废；规则边界由你定 | **最小版本，推荐先做这个** |
| B 让 Agent 重新问 | 也许出现一张新卡片 | 一句 Vibench 说明 | prompts、Server 或设备、可能要协议 | 协议可能要加 | **是**（实测 2/2 没有重新问） | 不可控，随版本变；可能重复提问 | 不做 |
| C 附在下一条消息上 | 发消息时带上卡片的回答 | 回答 + 你的消息 | Web、Server、prompts、http | 要加 | 否 | 两条输入的原子性，「原样发送」的边界 | 不做 |
| D 提示 | 一句提醒 | 不变 | Web | 不用 | 否 | 作废后仍回不去 | **做（已在做）**，加「整体想法」那半句 |

## 四、建议

1. **D 照常上**（KI-175，`ki-released-hint`）。建议的措辞：「直接发消息会恢复会话，这个提问随之作废；要回答请用上面的提问卡片，想补充的话写在卡片的『整体想法』里。」这句话是否采用交给协调者转给你定，我没改代码。
2. **想要「能继续发送」的话，先做 A-Web**：`continued` 的卡片能填，【放进输入框】。只改 Web，一个前端任务加一次审阅就够。它直接实现了你说的「至少让这个问题成为一个能够继续发送的东西」。
3. **用了觉得不够再升级到 A-正式**：你想要卡片变「已回答」、Agent 收到「这是会话继续后补的回答」的说明时再做。它动会话包、协议、接口和 prompts，算一个中等的开发任务（spec、开发、审阅），要按 `kb/docs/verification-steps.md` 对着真实 claude 走一遍。
4. **不做 B、C、A-全。**
5. 一个可以另外考虑的反向思路（推测，没评估代价）：等提问的会话**释放得晚一点**，比如等提问超过 24 小时才释放，等 plan 和回合结束仍按 60 分钟。提问作废的机会会少很多，代价是这些进程多占内存（每个 150–350 MB，idle-reclaim.md 第 18 行）。空闲释放的计划把「提问放着没答」明确列为要释放的对象，改它等于改那次的决定，所以只是记下来，不推荐。

### 「逻辑上应该能做到」逐句对照

| 你的说法 | 成立吗 | 依据 |
|---|---|---|
| 进程结束后，回答是作为普通消息发送的 | 成立 | `requests.ts` `asMessage`；快照 `claude-answer-detached.txt` |
| 既然如此，晚一点发也应该行 | 成立 | 第 1 组：先发了无关消息，再补发回答，claude 照答案建了 beta.txt（1/1） |
| 进程恢复后把之前的问题续上 | 有前提：要 Agent 自己愿意重新问 | 第 2 组自己问了（1/1），第 3 组有说明也没问（2/2） |
| 即使发过消息也保留这个问题（仍然算待答） | 不建议 | 「在等你」会和 Agent 的实际状态矛盾，还会和 Agent 重新问的卡片撞上 |
| 至少让它成为能继续发送的东西 | 成立，成本可以很低 | A-Web 只改 Web；A-正式要动接口和协议 |

## 五、证据，以及没验证的

### 实测（隔离环境）

- 脚本：`tmp/2026-12-14-known-issues/ki-detached-analysis/exp/exp.ts`。直接用 Dispatcher 的 `SdkDriver`，在系统临时目录里建一次性 git 仓库。模型 `claude-sonnet-5`。代理来自 `test/support/claude-proxy.ts`（只读 `~/.vibench.dev/dispatcher.toml` 的 `claude_proxy`）。没碰 dev、live、`~/.vibench`，也没改 `dispatcher.claude_proxy`。
- 「释放」用 `session.stop()` 模拟，和设备释放时停进程走的是同一个驱动方法。
- 三组共 4 次运行：
  - g1：无关消息，再补发回答。
  - g2：接着任务说、但不回答的消息。
  - g3 ×2：Vibench 说明加无关消息。
- 每次运行都把 claude 的会话记录移进 `exp/out/transcripts/`，删掉沙盒，停掉进程。结果在 `exp/out/g1-run1.md`、`g2-run1.md`、`g3-run1.md`、`g3-run2.md`。
- 4 次运行里，停掉进程后 claude 的记录都一样：`AskUserQuestion` → 出错的工具结果「The user doesn't want to proceed with this tool use … STOP what you are doing and wait for the user …」→ `[Request interrupted by user for tool use]` → `No response requested.`

### 读过的代码和文档

- `packages/sessions/src/continuation.ts`、`requests.ts`（`answer`、`asMessage`、`requireNoCompetingInput`、`deliveryChanged`、`cancelledByAgent`、`expireContinued`）、`test/requests-continued.test.ts`。
- `kb/docs/server-api.md`：空闲释放、回答提问、权限请求、detached 提问的有效期、Codex 提问。
- `kb/docs/agent-messages.md`、`packages/prompts/src/blocks/claude-replies.ts`、`codex-replies.ts`，快照 `replies/*.txt`。
- `kb/docs/claude-code-behavior.md`：E13–E15、F5。
- `kb/docs/dispatcher-internals.md`「Codex」。
- `kb/docs/web/workbench.md`「提问」、`QuestionCard.tsx`、`lib/question.ts`。
- `kb/plans/2026-10-09-stale-question-after-resume.md` 及其总结、`issue-on-sessions.md` I29、`idle-reclaim.md`。

### 没验证的

- **Codex**：恢复后模型怎么看待那次没有结果的 `request_user_input`；补发的回答它是否照做。这次没跑 Codex 实测，相关说法都是推测。
- **B 的结论样本小，而且有干扰**（2 次，消息里有「只回答数字」）。换成开放的消息，claude 可能会重新问。即使会，也改变不了「要靠 Agent 配合」这个结论。
- **g1、g2 各只跑了 1 次**。补发的回答照做、自己重新问，都是单次观察。
- **A-Web 的消息格式**（`draftText`：问题原文、选项、整体想法，没有 Server 说明）claude 能不能认出是在回答之前的提问，没测。
- **强制结束（kill）的情况没测**。F5 记过，那种情况下记录里的结果是另一句（`[Tool call interrupted …]`），有时连这次调用都没写进记录。释放走的是正常停止，不受影响；Dispatcher 被杀后留下的 detached 提问可能会不一样。
