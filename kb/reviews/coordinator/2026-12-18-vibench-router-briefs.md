---
created: 2026-12-18
tags:
  - coordinator
  - review
  - router
  - prompts
---

# 回顾：vibench「小范围发布」里，Router 把没分析过的问题交给 Worker 时写了什么

- Coordinator：`Coordinator-01`（live），Router 模式 `in-project`，模型 Opus 5 medium
- 范围：只看 Router 开 `plan` Worker 的 16 次（2026-12-17 09:46 至 12-18 19:37），以及它当时给用户的回复
- 工具：`pnpm coordinator:inspect <ID> --json --db ~/.vibench/data/vibench.sqlite`，导出和脚本在 `tmp/2026-12-18-router-scoping-prompt/`，不进仓库
- 状态：用户已定（D72），改法写成 [plan](../../plans/2026-12-18-router-briefs-by-source.md)，提示词还没有改

## 用户提的问题

用户说 CPU 占用高，要开一个 Fable 带他定位（E:3141）。Router 建 T127 时替 Worker 写了三步，并在回复里说「我给它定的路子是三步」（E:3146）。用户不满意（E:3166），要点是：

- 问题还没分析、没有结论时，Router 把用户的话整理清楚发过去就够了，怎么查交给 Worker。
- 对方是更强的模型时尤其如此。
- 已经有 Worker 给出结果或拆好任务时，Router 照常规划和分配。
- 这个结论不一定对，欢迎更好的方案。

## 这一次：T127 里每句话的出处

| T127 里写的 | 出处 |
|---|---|
| 用户原话全文 | 用户 |
| 截图里 `App: Vibench` 内存 771 MB、CPU 93.0，其余标签页接近 0 | 附件里看得到的事实 |
| 第 1 步「先列可疑面」，并列出实时推送、时间线虚拟化、额度轮询、动画、Markdown 高亮、Artifact 查看器 | Router 自己写的，没有查过代码 |
| 第 2 步「给用户一份手把手的 profiling 步骤」，录多久、看哪几个指标 | 用户问的是「是不是应该用 Chrome DevTools 来跑一个 profiling 之类的东西？」，Router 把一个疑问写成了必须交的东西 |
| 第 3 步「定位到具体原因，写成 plan」 | Router 自己写的，`plan` 这个 role 本来就交这个 |
| 不阻塞 1.0.0，内容冻在 `c422fd59d` | 记录里的事实（D70） |
| 「如果判断这是发布前必须修的，明说理由」 | Router 排发布需要知道的事 |
| 完成标准：步骤、用户回传数据、结论与 plan | Router 自己写的 |
| 开 Worker 的消息里「这一点很可能就是线索」「先读代码排出可疑面，再把第一步的操作步骤发出来」 | Router 的猜测和它定的顺序 |

之后 Worker 还没有回报，Router 已经两次对用户说了原因：「瓶颈大概率在主线程的同步重渲染」（E:3152）、「更像是每敲一个键就把整个 Thread 重新算了一遍」（E:3162），并把「指向主线程同步重渲染」写进了 Status（E:3161）。Status 是别的 Worker 和换会话后的 Router 都会读的。

## 不是只有这一次

16 次里有 13 次，Router 在 Task 里写了自己拟的步骤或「必须回答的几条」。没有这样写的 3 次是：用户自己给了明确指示的（memory-plan-2）、内容全部出自已有记录的（T65）、用户指出问题之后的（T128）。

| Task · Worker（模型） | Router 自己拟的 | Router 自己的判断 | 后来 |
|---|---|---|---|
| T1 onboarding-plan（Fable） | 范围三块，含授权闭环怎么做 | 无 | 没核对 |
| T4 release-issue-scan（Sonnet） | 做法四条，A 到 E 五类分法 | 无 | 没核对 |
| T5 distribution-plan（Fable） | 「要给出结论的」四项 | 无。另带了 T3 报告里的前提 F1，属于记录里的事实 | 没核对 |
| T9 multi-agent-router（Fable） | 「先查清再写 plan」三条 | 无 | 没核对 |
| T22 survey-page（Fable） | 「plan 要回答的问题」六条 | 「别让产品的 Server 承担这件事」 | 没核对 |
| T33 work-report（Fable） | 「要讨论清楚的」六点 | 两种读者的取舍是关键 | 没核对 |
| T34 overview-command（Opus） | 六点 | 「第 4 点是整件事的关键」。另带了那棵 ASCII 树长什么样，只有 Router 知道 | 没核对 |
| T50 memory-plan（Opus） | 「先核实再设计」「必须覆盖的点」五条 | 无。另带了 `roles[].instructions` 已经存在，并写明「没验证到代码层」 | 没核对 |
| T50 memory-plan-2（Fable） | 无，只把用户的话拆成三件 | 一问：存库和存文件的差别怎么处理 | — |
| T60 snapshot-sync（Opus） | 「要解决的核心问题」四条 | 「把关比自动化重要」「绝不默认自动推送」 | 没核对 |
| T65 onboarding-phase2-plan（Opus） | 五条，都出自已有的 Artifact、Decision 和实测结论 | 无 | 属于有了结果之后的规划 |
| T92 idle-reminder-plan（Fable） | 五步，「先量，再想」 | 机制是「每 N 分钟再提醒」；离开那段「提醒 100% 无效」；按「等的是什么」过滤 | 三条都被测量推翻或否掉，见下 |
| T95 docs-site-plan（Opus） | 「至少覆盖」六条 | 「目录别照我们的模块分」。另带了三处 `/docs` 链接实测 404 | 没核对 |
| T106 non-git-projects（Opus） | 「要查清楚的」五条 | 「看得见改动才是这份 plan 的核心」「可以自己做一层轻量快照」 | Worker 照做，用户否掉，见下 |
| T127 web-cpu-profiling（Fable） | 三步 | 可疑点清单，「很可能就是线索」 | 猜对一半，见下 |
| T128 router-scoping-prompt（Fable） | 无 | 无 | 本文 |

核对过后续的三次：

- **T92，猜错了，被测量纠正。** Router 在 Task 里把机制写成「空闲满 N 分钟就提醒一次，之后每 N 分钟再提醒」，在 Task 和消息里把离开那段写成五个 Worker 全部在等用户、「提醒 100% 无效」，并在回复里对用户说按「等的是什么」过滤「能把无效提醒直接降到零」，指数退避和 AFK「都是在治标」（E:2526）。Worker 量出来的是（E:2601）：每段空闲只提醒一次，97 条里没有重复；那一段只有 4 条提醒、涉及 3 个 Worker，其中有一条补开了 Flag；按「等的是谁」过滤只挡得住 24 条，还会挡掉有用的一条，没有采纳。用户在 Worker 回报之前听到的那几句是错的。
- **T106，猜的被照做，又被用户否掉。** 用户要的是「放开限制，但得确认放开会有什么影响」。Router 让 Worker 把「非 git 项目里靠什么让用户看见改动」当成 plan 的核心，并举了「轻量快照」（E:2783）。Worker 的结论是「没有这层兜底就不该放开」，推荐影子快照，8 个待定问题里 4 个是关于快照的（E:2806）。Router 提问时把这一项标成「规划者和我都倾向」（Q212）。用户选了「不做，只靠对话里的工具调用」，Q213 跳过。这里的「两个都倾向」其实是一个来源：Worker 的结论是顺着 Router 的话得出的。

- **T127，猜对了一半。** Worker 量出来的是：整页重画的耗时随已读条数增长，按键触发一次，后台每秒两次写缓存也各触发一次。Router 对用户说的「每敲一个键就把整个 Thread 重新算了一遍」对上了按键那一半；闲着也占 CPU 的那一半（后台写缓存）它没有猜到，而用户最初问的正是 CPU 占用。

反过来，Router 带过去的事实是有用的：T34 的那棵树、T50 的字段已存在、T95 的 404、T5 的前提 F1，都是 Worker 自己不容易知道的。

另外，这 16 次的 Task 或消息里基本都引了用户原话。`open_worker` 的 `message` 参数说明只有一句 `Preserve the user's own words where possible.`，Router 照做了。

## 根因

1. **提示词里讲 Task 内容的话，都是为已经定下来的工作写的。** `create_task` 的 `content` 参数说明是 `Detailed scope, boundaries and completion criteria. Fixed after creation.`（`packages/prompts/src/coordinator/work-tools.ts`）。问题还没分析时，范围、边界、完成标准都还不存在；说明又要「详细」、建后不能改，Router 只能自己编：步骤当范围，自拟的提纲当完成标准。
2. **唯一一句「留给 Worker」的话，预设了做法已经定了。** `Leave details within the settled approach to the Worker.`（`router.ts`）。它是 12-15 从 `Leave the implementation choices to the Worker.` 改来的（`kb/plans/2026-12-15-router-roles-and-planning-first.md`），当时要治的是相反的毛病：Router 不让人看项目就直接派实现。那次补上了「没定下来的先交给 `plan`」，只说了交给谁，没说交什么。
3. **没有要求 Router 分清「知道的」和「猜的」。** `in-project` 模式下项目说明在它的上下文里，它写得出像样的可疑点清单，但并没有查。写进 Task 之后，Worker 看到的是 `Task T127: …`，加上 `Work within your assigned Tasks`，分不出哪句是用户的、哪句是 Router 猜的。
4. **回复那句话让 Router 把自己加的东西当成绩报。** `End each turn with a reply covering what you learned and did for each matter in the batch.` 派活的回合里，它能说的「做了什么」就是自己加的那些。643 段回复里有 30 段出现「我给它定了」「我替你钉了」「我特别交代」「我最在意」这类话。这句话也有好处：用户正是从回复里看见那三步的。
5. **`plan` 的说明没提调查。** 用户配置里是 `discuss and write tech plan.`，Router 觉得「先查什么」要由自己补上。这一条是次要的。

## 对用户想法的看法

方向同意，有三处建议调整，一处要保住。

1. **按「这句话的出处」分，不按「问题明不明确」分。** 明不明确要 Router 自己判断，它会倾向于认为够明确了；而且同样的事也发生在功能需求上（T106）。出处可以逐句对：用户说的、记录里有的、已经定的，可以写；Router 自己对原因、做法、重点的猜测，不写。这一条规则同时管住了用户说的两头：没分析过的问题，有出处的只有原话和事实，自然就只剩整理；已经有 Worker 的结果时，结果就是记录，在它上面规划和分配不受影响。
2. **不按对方模型强弱分。** Router 的猜测没有依据，这一点和谁接手无关。弱一些的 Worker 更会照着猜测做，受的影响更大。没定下来的事按现有规则本来就交给 `plan`，配置里它用的是最强的那一档模型，不需要 Router 再判断一次。
3. **「整理」也要有界：原话照抄，事实加在旁边，不改写。** T127 的标题把用户的一个疑问写成了要交的东西。用户没拿定的，Task 里也保持没拿定。
4. **要保住的：Router 有三样东西 Worker 拿不到。** Thread 里的事实（带出处），已定的 Decision 和别的 Worker 占着的路径，以及它排别的工作需要 Worker 回答的事（例如挡不挡发布）。规则要用「该写什么」来表述，不能只写「不许加」，否则这三样会一起丢。

Router 的猜测里有价值的部分，通常是它知道的一个事实。T127 那句「很可能就是线索」背后的事实是「用户开着的是本 Coordinator 的页面，Thread 三千多条、Worker 十个」。写事实，不写推断，价值留下了，也不会带偏。

## 建议

**一句话的规则：交给 Worker 的每句话都要有出处。**

### 第一步：先在用户自己的配置里试

改 `~/.agents/coordinator.yaml` 的 `guidelines`，重新读配置后立刻生效，不动代码。示意的写法：

```text
Handing over something not yet analysed (a problem, a bug of unknown cause, an idea to discuss): the Task holds the user's words verbatim, facts from records with their source (entry, Decision, Artifact, what an attachment shows), limits already set, and what you need answered to schedule other work. Leave out steps, suspects, lists of points to cover and your own view of the cause or the solution; the approach is the Worker's. Keep what the user left open as open. Until a Worker reports, give no cause or conclusion of your own in replies or Status.
```

之后看接下来几次开 `plan` Worker 时 Task 里写了什么，再决定第二步。

T127 按这条规则会是这样（原文在用户原话之外有约 650 字，这里约 120 字）：

```text
用户原话（E:3141）：「……」（全文照抄）
附件：Chrome 任务管理器截图。图里 App: Vibench 内存 771 MB、CPU 93.0，其余标签页接近 0。
已定的：1.0.0 按 D70 暂停，内容冻在 c422fd59d。
需要你回答的：这件事要不要在 1.0.0 之前修。
```

### 第二步：试下来有效，再改产品的提示词

三处，都是示意，定了再按 `packages/prompts` 的规矩细改：

| 位置 | 现在 | 建议 |
|---|---|---|
| `router.ts` 派 Task 那段 | `Leave details within the settled approach to the Worker.` | 后面加一句：`When nothing is settled yet, hand over the user's words, the facts on record with their sources and the limits already set, and leave the approach to the Worker.` |
| `work-tools.ts` 的 `content` 参数 | `Detailed scope, boundaries and completion criteria. Fixed after creation.` | `Scope, boundaries and completion criteria that are already settled. For a question not yet analysed, the user's words and the known facts with their sources. Fixed after creation.` |
| `router.ts` 第二段（可选） | `Take doubts back to the Worker or the user.` | 后面加一句：`Report a cause or conclusion only after a Worker found it.` |

要付的代价：同一个提交里更新 Coordinator 包的逐字快照（`packages/coordinator/test/messages/` 的两份系统提示词和 `router-tools.json`）和 `kb/docs/agent-messages.md`；行为要对着真实的 Router 重放几条历史输入来看（E:3141、E:2522、E:2776 这三条现成），比较改前改后 Task 里 Router 自拟的内容。

### 不建议的

- **给 Task 加分栏的字段**（原话、事实、Router 备注各一栏）：一句提示词能做到的事，不值得加结构。提示词不管用时再考虑。
- **完全不许 Router 补充**：会把 T34、T50、T95 那类有用的事实一起挡掉。
- **在 Worker 那头加一句「Task 里的做法可以不照做」**：会削弱已定 plan 的约束。Router 那头改了仍不够时再考虑。

## 用户的决定

Sonnet 基线也复现了自拟步骤。复核发现已定任务的基线要求「相关测试通过」，与样例 plan 明写的「不跑测试」冲突。按出处重判后，基线与首轮各有一句自拟完成标准，第二轮、第三轮和定稿确认均为零。定稿的七次重放中，Router 都没有补写无出处的要求。

实现提交为 `fix(prompts): Router 按出处交代未定工作，保留用户原话`，与本条记录同一提交。可用 `git log -1 --fixed-strings --grep='fix(prompts): Router 按出处交代未定工作，保留用户原话'` 查提交号。

四件事都定了（D72，Q223 至 Q226）：按「出处」写；功能讨论一起管；直接改产品提示词，不先试 `guidelines`；回复和 Status 里不抢先说没有依据的原因。逐字措辞、要改的文档和对着真实 Router 的重放写在 [plan](../../plans/2026-12-18-router-briefs-by-source.md)。下面是当时提给用户的四个问题。

## 当时要用户定的

1. **规则按「出处」写，还是按「问题还没明确时」写。** 建议按出处。
2. **管不管功能讨论**（T33、T34 那种 Router 自拟的「六点」）。用户这次只说了排查类。建议一起管：T106 就是功能需求里出的事，而且一条规则比两套好记。代价是 Router 在功能讨论里也不再预先列提纲。
3. **先只改 `guidelines` 试，还是直接改产品提示词。** 建议先试。
4. **回复和 Status 里不抢先说原因，要不要一起加。** 建议加，E:3152、E:3161、E:3162 和 E:2526 是同一个毛病。

## 没查的

- 13 次里只核对了 T92、T106、T127 的后续。其余几次 Router 自拟的提纲是帮了忙还是带偏了，没有逐个看。
- T127 的三步有没有带偏 Worker 没有查，只对了结论。
- 只看了这一个 Coordinator，Router 是 Opus 5 medium。内置默认的 Sonnet 当 Router 时是不是同样的习惯，没有证据。
- 建议的措辞没有对着真实的 Router 跑过。

## 相关文档

- [Router 交给 Worker 的内容按出处写，自己的猜测不写](../../plans/2026-12-18-router-briefs-by-source.md)：这次回顾转成的 plan
- [让 Router 看到各 role 的说明，没定下来的工作先规划再实现](../../plans/2026-12-15-router-roles-and-planning-first.md)：上一次改这几句提示词的 plan，治的是相反的毛病

## live 复查（2026-12-19，T9）

- **一句话结论**：两处改动在运行侧都已按预期生效——按出处派活在 5 个规划类样本（含长对话后段）里不再自拟步骤或猜测原因；`message_worker` 在 13/13 带 `task` 的接受调用里只附短提示、Worker 对新 Task 均按需 `read`。**暂不建议大改提示词**；可选小修是把 `open_worker.message` 的说明对齐到逐字保留；新会话下 Router 是否少带重复 `task` 仍需更多样本。
- **范围与方法**：只读查询 live 库 `~/.vibench/data/vibench.sqlite`、设备库 `sessions.sqlite`（仅查会话元数据）和 Router transcript（仅核对提示词快照是否含新版说明）。`bee161485` 于 `2026-12-18T14:44:55Z` 随 `0f3ee0bbd` 上 live（`Coordinator-02` 的 `og-plan` E:4 在 `14:20:40Z`，早于上线，不计入）。`69bca9dc0` **实际于 `2026-12-19T10:31:15Z` 随 `t145-release` 发布的 `c26133115` 上 live**（早于 T9 原以为的 T8 `f778721b8` / `11:20:56Z`）。

### 一、按出处派活（`bee161485`）

5 个 `plan` / `design` / `advisor` 样本，另附 1 个未分析的查因样本（`chore`）。前 5 个中，E:3586/3587 取自长对话后段（`Coordinator-01` 第 26 个 Router 会话）。

| Coordinator | 记录编号 | Worker · 角色 · Task | 结论 |
|---|---|---|---|
| `Coordinator-01` | E:3586 / E:3587 | `task-resend-investigation` · `plan` · T144 | **通过**（长对话后段，Router 会话已载入新版规则）。用户原话（E:3585）在 Task 与消息里均逐字原样；事实全带出处（E:3585、E:3576、D74）且写明未查内容；无自拟步骤、猜测或额外要求；回复 E:3588 未预设原因。 |
| `Coordinator-03` | E:6 | `release-remaining-review` · `plan` · 无 | **基本通过，小偏差**。事实带来源（#140 与附件），写明未核对真实状态，无自拟步骤或猜测；仅用户原话（E:1）里的 `.` 改成 `。`、`\n\n` 被压平。 |
| `Coordinator-03` | E:74 / E:75 | `worker-pin-color-design` · `design` · T10 | **基本通过，小偏差**。Task 逐字保留原话（E:73），标明 `kb/todo` 未读、D1 限制，无自拟实现步骤或猜测；`open_worker` 消息压平换行并加句号；Task 内一句「按本 Coordinator 流程先由 design 做原型并写 plan」未标来源。 |
| `Coordinator-03` | E:153 | `router-miss-investigation` · `advisor` · 无 | **通过**。原话（E:148）逐字原样；事实带来源（E:130、E:131、E:145、`read_status`），写明未核对部分；无猜测；回复 E:154 同样克制。 |
| `Coordinator-03` | E:287 / E:288 | `stable-1-0-1-plan` · `plan` · T14 | **基本通过，轻微偏差**（Router 新会话 s2）。Q23 选项原文引用准确；事实全带出处（`0f3ee0bbd`、E:278、E:206、D5–D7、D1）；无猜测原因。Task 末尾带了文档名示例 `kb/docs/deployment.md`，略越过「不加示例」，但未预设结论。 |
| `Coordinator-03` | E:244（补充） | `router-effort-investigation` · `chore` · 无 | **通过**。两段原话（E:239、E:243）均逐字原样；事实带来源（`initial_instructions`、`read_status`、E:178），写明未读内容；回复 E:242 主动标注「这是猜测，没验证」。 |

规律：`create_task.content` 全部逐字保留了原话，而 `open_worker.message` 在 E:6、E:75 出现换行压平或标点微改，与 `packages/prompts/src/coordinator/work-tools.ts:73` 的 `open_worker.message` 仍写着 `"Preserve the user's own words where possible."` 吻合。

### 二、`message_worker` 不再附 Task 全文（`69bca9dc0`）

自 `2026-12-19T10:31:15Z`（`c26133115` 升级）起 live 共 **18 次** `message_worker`（17 次接受、1 次因用户接管拒收 E:268），全部在 `Coordinator-03`。其中 T8（`11:20:56Z`）之后有 **3 次**（E:274、E:276、E:298）。这期间没有 Worker 发生换会话（`crd_worker_sessions` 无多会话记录）；标记「升级后」的是 Dispatcher 重启恢复同一会话。

| Coordinator | 记录编号 | Worker · Task | 投递与 `read` | 结论 |
|---|---|---|---|---|
| `Coordinator-03` | E:116 | `nongit-phase3-api` · T3（重复，升级后） | 短格式 | 格式通过；R1 重复带 `task`；Worker 未做偏 |
| `Coordinator-03` | E:118 | `worker-pin-color-design` · T10（重复，升级后） | 短格式 | 格式通过；R1 重复带 `task`；Worker 未做偏 |
| `Coordinator-03` | E:123 | `nongit-phase3-api` · 无 | 无 `task` | 符合新说明；Worker 另自行 `read T3` |
| `Coordinator-03` | E:136 | `t145-release` · 无 | 无 `task` | 符合新说明 |
| `Coordinator-03` | E:157 | `worker-pin-color-design` · T10（重复） | 短格式 | 格式通过；R1 重复带 `task`；完成定稿 |
| `Coordinator-03` | E:175 | `nongit-phase3-api` · T4（新派） | 短格式，紧接着 `read T4` | **(a)(b)(c) 全通过** |
| `Coordinator-03` | E:199 | `fda-probe-fix` · T12（重复） | 短格式，紧接着 `read Q18`、`T12` | 格式通过；R1 重复带 `task`；复验通过 |
| `Coordinator-03` | E:208 | `fda-probe-fix` · 无 | 无 `task` | 符合新说明；Worker 自行 `read T12` |
| `Coordinator-03` | E:212 | `multi-window` · T11（重复） | 短格式 | 格式通过；R1 重复带 `task`；未做偏 |
| `Coordinator-03` | E:213 | `worker-pin-color-impl` · T13（重复） | 短格式 | 格式通过；R1 重复带 `task`；未做偏 |
| `Coordinator-03` | E:222 | `multi-window` · T11（重复，升级后） | 短格式 | 格式通过；R1 重复带 `task`；合并完成 |
| `Coordinator-03` | E:228 | `worker-pin-color-impl` · T13（重复） | 短格式 | 格式通过；R1 重复带 `task`；合并完成 |
| `Coordinator-03` | E:251 | `router-effort-investigation` · 无 | 无 `task` | 符合新说明 |
| `Coordinator-03` | E:254 | `deploy-live-1-1` · T8（重复） | 短格式 | 格式通过；R1 重复带 `task`；未做偏 |
| `Coordinator-03` | E:268 | `install-acceptance` · T1（重复） | 拒收（用户接管） | 不计入投递 |
| `Coordinator-03` | E:274（T8 后） | `install-acceptance` · T1（重复） | 短格式 | 格式通过；R1 重复带 `task`；报告完成 |
| `Coordinator-03` | E:276（T8 后） | `deploy-live-1-1` · T8（重复，升级后） | 短格式 | 格式通过；R1 重复带 `task`；核对完成 |
| `Coordinator-03` | E:298（T8 后，R2） | `stable-1-0-1-plan` · T15（新派） | 短格式，紧接着 `read T15` | **(a)(b)(c) 全通过** |

- **(a) 格式**：13/13 带 `task` 的接受调用均只附 `Task Tn: <标题>. Use read to get the Task content if you don't know it.`，按长度粗估合计省去约 1.26 万字重复正文。
- **(b) 少带 `task`**：17 次接受调用里 4 次不带、2 次新派、11 次重复带了已有 Task。但这 11 次全出自 `R1`（`会话-01`，`09:53:26Z` 早于 `c26133115` 启动，transcript 的 `prompt_snapshot` 仍只有旧说明 `"optionally assigning a Task"`；恢复后未写入新的 `prompt_snapshot`，因此无法单凭 transcript 判断恢复时 live MCP `tools/list` 是否给了新说明，且上下文已有旧用法惯性）。已确认加载新说明的新会话 `R2`（`会话-02`，`11:23:55Z` 起）目前只有 E:298 一次调用（新派 T15），尚不足以对新会话的 (b) 下定论。
- **(c) 按需 `read`**：2 次新派（E:175 T4、E:298 T15）的 Worker 都立刻调用了 `read`；17 个回合全部 `completed`，未见因缺 Task 正文而做偏的例子。

### 建议（交 Router 与用户定，本次不改提示词）

1. **按出处派活**：效果稳定，暂不必大改。可选小修：把 `packages/prompts/src/coordinator/work-tools.ts:73` 的 `open_worker.message` 说明从 `"Preserve the user's own words where possible."` 对齐到 `content` 的逐字保留要求（含标点和换行）。
2. **`message_worker`**：运行侧已生效且无副作用，暂不改提示词。等 `R2` 或其他新开的 Router 会话再积累至少 5 次非新派跟进调用后，再判断是否需要收紧说明。
