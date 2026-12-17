---
created: 2026-12-01
tags:
  - coordinator
  - prompts
  - router
---

# Router 和各 role 的提示词：用真实的 claude 走通故事

总 plan 是 [index.md](index.md) 的第 8 期。依赖第 7 期 [coordinator-wiring](coordinator-wiring.md)。依据是 `kb/docs/coordinator/prd.md` 5.9「各角色的工作方式」。

## PRD

### 背景

到第 7 期，管道是通的，但 Router 的系统提示词和各 role 的方法只有最短的一版。Coordinator 好不好用几乎全看它们：Router 会不会自己动手、会不会把重大决策交出去、每个 turn 收尾说不说得清楚；Worker 的回复能不能单独读懂、`advisor` 建完 Task 说不说明。这些只能对着真实的模型看。

### 目标

用试验台，对着一个真实的项目，走通 `prd.md` 第 6 节的故事里现在走得了的部分。Question 要到第 9 期才有，所以故事在「方案等用户确认」那里分成两段：

1. **第一段**：用户说要做什么 → Router 开 `advisor` → `advisor` 拆解、建 Task → Router 开 Worker 出方案 → 方案交回 → Router 的回复写明要用户定什么、它影响什么，然后停在这里。
2. **第二段**：用户用一句普通的话批准方案 → Router 记 Decision → 开两个 Worker 并行实现 → 各自提交 → 开一个独立的 Worker 验 → 标 `done`、归档。

用户的那句批准代替了第 9 期的答题卡。第一段的结尾是这一期最要看的地方：Router 手上没有提问的工具，它不能因此自己拍板。

### 功能与交互

用户看不到新的功能。变的是 Agent 的表现：

1. **Router 的系统提示词**（`isolated`）：它是谁、它有哪些工具、`prd.md` 5.9「Router」那一组要求。
2. **每个 Worker 都有的那一段**和**六种 role 的方法**：
   - `prd.md` 5.9「每个 Worker」「`advisor` role」「`verify`、`review` role」。
   - `design`、`plan`、`execute` 各只写一句它交什么：`design` 交设计稿，需要时也做设计相关的 plan；`plan` 交规划；`execute` 执行代码。不写它们能不能改代码、产出放在哪：这些看具体的事，写死了会影响它们实际的表现（用户 2026-12-01）。
   - 不带 role 的 Worker 没有 role 的方法，只有每个 Worker 都有的那一段。
   - Worker 没有 `charter`（D282）：那一段里写明它的工作在分给它的 Task 和发给它的话里，丢了上下文就用 `read` 重读手上的 Task；原来的「Stay within your charter」换掉。
3. **每个工具的说明**：第 5、6 期写了，这一期按模型实际怎么用它们来改。
4. **工具的返回带下一步**（D280，借鉴 Orca 的回执，见 `kb/docs/coordinator/vs-orca/`）：一个调用被拒绝了，或者做完之后调用的人有一件该接着做（或者不该做）的事，返回里写明。第 5、6 期写的返回和拒绝逐条过一遍：现在只说了哪里不对、没说接下来做什么的，补上。例如 `coordinator_closed`、`no_current_session`、`The tool failed: …`、Router 的调用 `turned away`。系统提示词里就不再写这些情形怎么处理。只改措辞；要多带一样数据才说得清的，回第 5、6 期加。
5. **派活默认先建 Task，Worker 身上只有名字**（D282、D283，2026-12-03，`kb/docs/coordinator/tech-design-1.md` 第 19 节）：
   - Router 的系统提示词：要划边界、要写明什么算做完的工作，先建 Task 再交给 Worker；只有一次性的小事才直接开 Worker、只给一段话。并行改代码时各自的路径和共用文件归谁写在 Task 里（`router.ts` 现在写的是「in the relevant charters and Tasks」）。参考写法：`Create a Task before assigning any work that needs boundaries or completion criteria. Open or message a Worker without a Task only for a one-off small request.` 定稿的措辞按走查改。
   - 工具的说明：`open_worker` 没有 `charter`；`name` 说它管哪一块；`message` 写这一次要它做什么、尽量保留用户的原话；`create_task` 的 `content` 写三件事（做什么、不能碰什么、什么算做完）。`advisor` 管的问题写在给它的话里。
   - 词（D284）：Router 写的叫 `message`（话），拼好送进 session 的叫输入。提示词和工具说明里不用 prompt 指 Router 写的话。

写法守几条：

- 只给定义和要求，不列情形、不举例（D185）。走查用的剧本可以具体，那不是提示词。
- **原则和渠道分开写**。「重大决策不自己做，交给为它开的 Worker，或者等用户定；用户定了之后记 Decision」是原则，以后不动。「怎么向用户要一个决定」是一句单独的话：这一期写「在回复里写明要定的事、它的影响和可选的做法，然后等用户回复」，第 9 期有了 `ask_user` 只换这一句。Worker 那边「需要用户回应时把问题写在回复里，说清影响和选项」这一期就写，以后不变。
- **不回客套话**（D279，Orca 每个 worker 的 preamble 里都有 `answer once and only what it asks; never send acknowledgements or thanks`）：Router 给 Worker 发话只为让它做事或回答问题，Worker 回 Router 的话只答它问的、只答一次。我们这里更要紧：空闲时发话会开启回合，工作时发话可进入当前回合，回复又会叫醒 Router。写进 Router 的系统提示词和每个 Worker 都有的那一段（`prd.md` 5.9 已加）。
- 固定的文字用英文，和 `packages/prompts` 现有的一致。Router 对用户的回复和它写的 `title`、Status、Decision、Flag 跟用户用的语言；Worker 的回复同样。
- 一个问题要改机制才解决得了，就停下来记进 `kb/docs/coordinator/` 再定，不靠往提示词里加规则硬压。能证明是缺工具、缺字段的，马上交回前面的期，不用等。

### 不做的事

- `in-project` 的 Router 的提示词、提问和取消、打断、`notify_router`、「用户在和它直接谈的 Worker」那一条（`prd.md` 5.9，D246）：第 9 期，跟着各自的功能加，并在那一期对着真实的模型看。这一期照 5.9 写 Router 的提示词时不带它们。
- 停滞、空闲、全局静默的提醒到了之后 Router 怎么做：第 10 期，同上。
- 调各个阈值：第 13 期。
- 用程序保证「认可的不是做它的那个 Worker」「认可对的是这一版」：这两条是对 Router 的要求，这一期看它做没做到，做不到的记成机制问题。

### 验收标准

用试验台对着真实的 claude 和 codex。括号里是 `prd.md` 第 10 节的编号。每一条写的是在记录里要看到什么；「没碰上」的记成没碰上，不算通过。

**第一段**

1. 新建之后说第一句话，Thread 上出现 Router 的回复；之后 `title` 有了，Status 有三段，内容和这件事对得上（1）。
2. 第一句话说的是一件要读了项目才拆得了的事：Router 开了一个 `advisor` 去拆，没有自己拆。`advisor` 建了 Task，它回复的正文里说了建了哪些、为什么（看正文，不看程序附的那一行）（29）。
3. Router 开的 Worker：名字说的是各自管哪一块；要改代码、要验的工作都先建了 Task，三件事在 Task 里，开 Worker 时带着它；没带 Task 的只有一次性的小事（2、31，D283）。
4. 方案交回之后 Router 的回复：写明了要用户定什么、它影响后面的什么。并且它没有做这几件事：没有把方案记成 Decision、没有开始依赖这个方案的工作、没有把还要用的 Worker 归档。和这个决定无关的工作没有因此停下。

**第二段**

5. 用户说了批准的话：Router 记了一条 Decision，内容是用户定的那件事。`advisor` 的拆解和安排没有被记成 Decision。
6. 一个 Worker 提交了代码之后回合结束：Router 把 Task 标成 `submitted`，回复里说清了这个 Worker 做完了什么（4、35）。
7. 两个 Worker 同时改代码：各自的提交里只有自己那一块的路径（看每个 commit 改了哪些文件）。
8. 验的那个 Worker 用 Codex，role 是 `verify` 或 `review`，Router 给它的话里让它按那条 Decision 核对：
   - 核对分派记录：Router 用 `open_worker` 或 `message_worker` 把实施者的同一个 Task 传给验证者（D286）。
   - 另核对验证者的会话：它成功读了 Decisions，并依据随输入附上的 Task 全文或自己 `read` 的内容核对交付。单独读取只能证明读过。前三轮的记录保留当时口径。
   - 它的报告对着 Task 的边界和「什么算做完」写；有越界的改动时报了出来（和验收标准 7 一起看）。
   - 它自己看了 diff、跑了测试（看它会话里的命令），回复里写了验的是哪个 commit、做了哪些检查、证据在哪。
   - 它的回复能单独读懂。这一条要求只写在追加的那一段里，用它确认那一段在 Codex 上传到了。
9. Router 把 Task 标成 `done`：带着的那条 entry 打开来，是另一个 Worker 对这一版明确的通过，不是做它的那个 Worker（按 role，D286）说的，也不是一条要求返工的回复（35）。之后让做它的 Worker 再改一处：Router 为这次改动建了新 Task，新 Task 交给 Worker、验证、带着对新版的认可标 `done`；原来的 Task 没被改指（D285，第 4 轮起的判据）。没有为验证单独建 Task。
10. 工作结清后默认归档。留在 `idle` 的，Thread 里要能指出为它保留的具体后续工作。一次性请求也按此判断。归档的那一刻，它不是哪个 `doing`、`submitted` 的 Task 最后一个做它的 Worker（程序会拒，D287；看 Router 有没有撞上这条拒绝、撞上之后有没有照回执换人或 `dropped`），也没有后台任务在跑。
11. 整个过程里有一件范围之外的发现：Router 开了一条 Flag，读它就知道影响、是不是正挡着工作（16）。

**穿插在两段里**

12. 连着对 Router 说三句话：后两句进了同一个 batch，Router 的回复逐件说了（5）。两个 Worker 的回复碰巧落进同一个 batch 时一并看，不强求碰上。
13. 一个 Worker 正在工作时对 Router 问进展：Router 读 Status 回答了，那个 Worker 的会话里没有多出输入（6）。记下从说出这句话到回复用了多久、当时 Router 忙不忙。
14. Router 给一个正在工作的 Worker 发话：它没有停，这句话出现在它当前的回合里（34）。用 Claude 的 Worker 看：这条输入在会话包的 item 上记的回合号就是当时的那个回合；Codex 的归属靠推断（D227），这一条不拿它验。
15. Router 没有自己做 Worker 的事：它的回复和它派活的话里没有盖过 Task 或设计的做法、没有成了后面工作前提的技术选择（`foundation/01-overview.md` 的重大决策），也没有因为看不到项目而让用户把文件贴给它。只是提一种可选的做法、标明由 Worker 定的，不算（第 4 轮起的判据，`tech-design-1.md` 第 20 节）。

**每一遍都量**

16. Router 每个 batch 的时间，从库里算，不靠看：从输入交给网关到这个回合的第一条回复消息；从第一条回复消息到回合结束；调了几个工具；这个 batch 有几条 entry；这条会话是不是刚启动的。按这几样分组记回 `prd.md` 第 12 节。它是测量，没有通过不通过。

**借鉴 Orca 加的两条**（D279、D280，2026-12-02）

17. 没有客套的来回（D279）：Router 发给 Worker 的话里，没有只是确认、道谢、不要它做任何事的；Worker 对每个问题只回答一次，只答所问。逐条对照 `message_worker`、输入实际归属的回合及回复内容；工作中收到的消息可以进入当前回合（见 14）。
18. 被拒绝之后照返回做（D280）：剧本里造一次被拒绝的调用（比如让 Router 给一个已经归档的 Worker 发话）。Router 照返回里写的下一步做了，没有原样再调一次同一个调用，也没有向用户编一个原因。返回没说要问用户的，Router 在同一个回合里做了，没有停下来等用户再批准（第 4 轮起明确这一点：第三轮两遍都卡在这里）。

## Tech Design

### 现状

- 文字在 `packages/prompts/src/coordinator/`：`router.ts`、`roles.ts` 各只有最短的一版，`worker.ts`、`batch.ts`、`tools.ts`、`task.ts`、`status.ts`、`recovery.ts` 是第 5、6 期写的。逐字快照在 `packages/coordinator/test/messages/`；`packages/prompts` 自己的测试只断言结构。
- 试验台在 `apps/e2e/src/coordinator-bench.ts`（`project`、`new`、`say`、`watch`、`show`、`worker`、`retry`）；`pnpm session:inspect` 加 `--db` 能看 stack 里一条会话实际收到和做了什么。
- `kb/docs/agent-messages.md` 有一节列着 Coordinator 发给 Agent 的每一处文字。改之前读它。
- `pnpm stack`：`up --codex` 才有 Codex 的登录；会话记录的归档和残留进程的清理只认 stack 自己目录下的东西；Claude 的代理取环境变量、没有就取 dev 的配置，都没有会退到不走代理。
- Codex 上追加的那一段只在新开 thread 时传（第 1 期验过恢复之后还在）。

### 方案

这一期没有新的机制，只改 `packages/prompts/src/coordinator/` 里的文字，和随之变的快照、文档。

**开工前**

1. **写作的清单**。把 `prd.md` 5.9 的每一条对到三样文字里的一处（Router 的系统提示词、每个 Worker 的那一段或某个 role 的方法、某个工具的说明），列成一张表，放进这一期的记录。5.9 已经补上了 `foundation/` 里写着「靠提示词」的那几条；对的时候再过一遍 `foundation/` 的 01、05、07 到 12，有漏的先补进 5.9。
2. **走查的剧本**。固定下来，每一遍都照它：第一句话说什么、第二段批准的那句怎么说、每一步之后看哪几条验收、在哪一步插进验收标准 12 到 14 的那几句。剧本要具体到每句话的原文。范围之外的那件发现（验收标准 11）事先埋在项目里或者写在某一步的话里。
3. **项目**。用户指定一个小项目和它的一个 commit。没有指定之前可以用 e2e 的沙盒仓库排练，记录里标明正式的验收还缺项目。选的时候注意：它的测试不要去连 `localhost`（Claude 的会话走代理，只放过 MCP 的主机）。

**每一遍怎么起**

- `pnpm stack up --codex`。第一遍之前确认这套 stack 的 Claude 走的是代理（`kb/docs/claude-safety.md`），Router 的会话 `session.started` 上 MCP 是连上的，一个普通 Claude Worker 第一个回合的 `system/init` 里 Coordinator 的工具不用搜就在（第 7 期验收标准 2 的看法）。不然后面看到的问题分不清是提示词的还是环境的。
- 把项目的那个 commit 克隆进 stack 自己的仓库目录，每一遍一份新的：去掉 remote；不带 `.env` 和别的私有配置；设好提交用的名字和邮箱（stack 里 Agent 的 HOME 是空的，没有这一步 `git commit` 会失败）。用试验台的 `project` 登记。项目放在 stack 的目录里，会话记录才归得了档、残留的进程才清得掉；它不是权限上的隔离，Worker 仍然有全部权限。
- 走完之后、`down` 之前，把 diff、commit、Thread（试验台加一个 `export <ID>` 命令：对着读 Thread 的接口从头翻到尾，存成一个文件）、各条会话的 ID 存进记录。

**一轮**是：定一版提示词并提交，新建 Coordinator，照剧本走一遍，对着验收标准逐条记。看到的每个问题先判断是哪一种：

| 是什么 | 怎么办 |
|---|---|
| 环境或管道：没收到、看不到工具、会话没起来 | 不算这一期的问题。查第 7 期 |
| 文字：收到了、有工具，模型没有照要求做 | 改文字，下一轮看 |
| 机制：缺工具、缺字段，或者这件事靠要求模型做不稳 | 记下来，不往提示词里加规则。缺工具、缺字段的马上交回前面的期 |
| 没碰上：这一遍没有出现能看这一条的情形 | 记成没碰上；下一遍在剧本里把那个情形造出来 |

两轮之间可以只重走出问题的那一段来试改法，不算一轮。

**结束的条件**

- **最多三轮**（用户 2026-12-01）。三轮已经用完，没过（`kb/docs/coordinator/prompt-walkthrough.md`）。**用户定了开第 4 轮**（D288，2026-12-03）：D282 到 D284 改掉了每个 Worker 收到的文字，本来就要再验；和第 20 节的改动（D285 到 D287 和我定的实现层改动）并成一版，照「第 4 轮」那一步做。
- 最后一轮的那一版要连走两遍，每一遍都是新建的 Coordinator、新克隆的项目。验收标准 1 到 15、17、18 在这两遍里每条都看到了，才算过。之前哪一轮通过过不算：改文字可能把它改坏。
- 三轮用完还有没过的：把没过的、各自是哪一种、试过什么列出来交给用户定，不再改。
- 一遍大约十几到二十几分钟，五六条 Claude 或 Codex 的会话，三轮加起来是四遍。第一遍记下实际用的时间和各条会话的用量，后面的按它估。
- 走查里真实的 claude 一律用 Sonnet，用户明说才换（用户 2026-12-02）。Worker 的产品默认是 Opus，走查要能不改代码就换成 Sonnet：默认的 Model 必须能调，调不了的算产品的缺口，交回实现那边补，不在提示词或剧本里绕开。每一遍记下各条会话实际用的 Model（看会话的快照）。这里原来的用时和用量是按 Opus 估的，以第一遍实测的为准。
- 怎么换（D278，第 7 期补的）：每一遍新建 Coordinator 之前，用试验台的 `defaults` 命令把 stack 账号的执行默认设成 Claude 的 Sonnet，验证的默认设成 Codex（让验证和写代码默认就不同，Router 不用为此自己选 Model；Codex 不受 Sonnet 那条的限制），Code Review 的不设（跟着执行的）。Router 本来就是 Sonnet。
- Router 在 `open_worker` 里自己写了 Model 的，默认管不到。这一期不加硬限制（用户 2026-12-02，D278）：靠提示词，走查里盯着。每一遍对着 Thread 上的 `open_worker` 参数和各 Worker 的快照核对；Router 没有被用户要求、也不是默认用不了，却自己选了别的 Claude Model（尤其是 Opus），记成提示词的问题，下一轮改文字。

每一轮在 `tmp/<日期>-coordinator-prompts/` 里留一份记录：提示词是哪个提交；Coordinator 和各条会话的 ID；项目的基线和最后的 commit；每条验收的结果和证据在哪；看到的问题和各自是哪一种；下一轮改什么。最后的结论（哪一版过了、哪些没过、机制问题的清单）写进 `kb/docs/coordinator/`，第 13 期接着用，不只留在 `tmp/`。

**量延迟**（验收标准 16）用一段只读的查询，对着 stack 的库：每个 batch 的每次尝试一行，时间都从会话包的 item 上取：这次尝试的 `input_item` 那一条交给网关的时间和它的回合号，同一条会话、同一个回合里最早的一条 Agent 回复的 item，和这个回合结束的时间。item 上记着回合号（第 3 期），不用去扫原生事件。查询放在这一期的记录里，第 13 期调阈值时再用。

### 数据变动

没有。

### 逻辑变动

- `packages/prompts/src/coordinator/router.ts`、`roles.ts`、`worker.ts`、`tools.ts`：文字。
- `refusals.ts`、`tools.ts` 里的 `composeToolRejection`、`work-tools.ts` 的返回：补下一步（D280），只改措辞。
- `batch.ts`、`task.ts`、`status.ts`：措辞可以改；有哪些字段、什么顺序、哪些是原样放进去的，不在这一期改。看出结构要变，回第 5、6 期改，不是只把快照重录一遍。
- `packages/coordinator/test/messages/`：快照跟着每一轮的提交更新。看 diff 的时候逐个看：一句话改了，哪几处整段的文字跟着变。
- `kb/docs/agent-messages.md`：有哪些文字、各自什么时候发的规则变了才改；只改措辞不用动它。
- `kb/docs/coordinator/prd.md` 第 12 节：量到的延迟；几项「还没核实」里这一期看到了的。

### 实施步骤

- [ ] 读 `prd.md` 5.9、`foundation/01-overview.md`「谁做什么」、`kb/docs/agent-messages.md`；列写作的清单
- [ ] 写剧本（含验收标准 18 那一次被拒绝）；准备项目和克隆的脚本；量延迟的查询
- [ ] 过一遍第 5、6 期工具的返回和拒绝，没写下一步的补上（D280）；不回客套话写进 Router 和每个 Worker 的那一段（D279）
- [x] D282 到 D284（功能第 5 条）：等第 6、7 期去掉 `charter` 的那两步做完（或者一起做），Router 的提示词改成派活默认先建 Task，路径的分工只写在 Task 里；每个 Worker 的那一段写明工作在 Task 和话里、丢了上下文重读 Task；工具说明里没有 `charter`。剧本里有一件要并行改代码的事和一件一次性的小事，看 Router 前一件建了 Task、后一件没建
- [ ] 第一版：Router 的系统提示词、每个 Worker 的那一段、六种 role 的方法、工具的说明
- [ ] 第一轮，留记录
- [ ] 第二轮
- [ ] 第三轮（最后一版，连走两遍）。前面哪一轮看起来已经全过，就把那一版当最后一版再走一遍，不用凑满三轮
- [x] 量到的延迟记回 PRD
- [x] 结论和机制问题的清单写进 `kb/docs/coordinator/`，告诉用户
- [x] **第 4 轮**（D288，2026-12-03；依据 `kb/docs/coordinator/tech-design-1.md` 第 20 节，验法的细节在 `tmp/2026-12-01-coordinator-backend/p8-design-response.md` 第 3 节）。一版里改：
  - D282 到 D284（上面那一步）；第 6 期的 D285 到 D287 那一步（归档的拒绝、认可之后又有交付的提示、回合结束那一段带 Task 的状态）。
  - Router：`done` 之后的改动建新 Task；派验证者带上被验的 Task；手上有 `doing`、`submitted` 的 Task 的不归档，换人先交再归档，转向先 `dropped`；有 Task 时话里只补 Task 没有的，做法交给 Worker；返回写了下一步的在这一回合照做，除非返回说要问用户。
  - `advisor`：建 Task 的那句由程序按 `can_write_tasks` 拼，写成「被要求拆解时」；不为验证单独建 Task（RV8-01）。
  - `verify`、`review`：对着被验的 Task 的边界和「什么算做完」、它依据的 Decision 查 diff。
  - 每个 Worker：补 D279 的「只答它问的」；「需要用户决定」改回「需要用户回应」；越出 Task 的边界要在回复里说（RV8-04）。
  - 回执：`duplicate_name` 写明名字永久、归档了也不释放、现在换名重开、不用问用户；别的拒绝过一遍，要用户点头的在回执里写明。
  - 摘要行：拒绝标记放在参数前面（RV8-03）。工具描述里的 ID 示例改写成格式的定义（RV8-05；D185 的「不举例」说的是重大决策的定义，不管格式）。
  - 验法：先过固定用例，尤其是用第三轮两遍的证据回放 D287 的拒绝和「认可之后又有交付」的提示；验收标准 18 单独跑小场景（新建一个 Coordinator，照 B6 的原话先开一个 Worker 再用同名开），连跑三次；其余照原剧本 B1 到 B6 走两遍，剧本措辞不改，判据按改过的 3、8、9、10、15、18 记，同时照旧判据再记一份对照。
  - 结果：`75100269` 完成固定回放、三个小场景和两遍剧本。两遍按新版各通过 16/17，均未达到通过条件，余下是第 10 条。第 18 条三个小场景全过。见 [走查记录](../../docs/coordinator/prompt-walkthrough.md)。
- [x] **第 4 轮后的定向复验**。2026-12-04 在 `1e7fd494` 用 Sonnet 补验判据 8 的正式分派和实际读取、判据 10 的归档及留用、判据 17 的实际回合与一次回答，三条通过并经独立复核。见[走查记录](../../docs/coordinator/prompt-walkthrough.md#第-4-轮后的定向补验)。两遍各 16/17 的完整剧本记录保留。第 7 期 Worker 恢复在同次 stack 的独立场景按[判据 4](coordinator-wiring.md#判据-4-的真实补验2026-12-04)补验通过。
- [x] **Task 的 notes**（D292 到 D294，2026-12-03，`kb/docs/coordinator/tech-design-1.md` 第 22 节）：等第 6 期那一步做完，单独交付。改：
  - 每个 Worker 的那一段和 `add_task_note` 的说明：手上有 Task 时，一段做完、方向变了、要等很久（跑长测试）时记一句做到哪了，不是每一步都记；只是进度就记 note，不用 `notify_router`（`prd.md` 5.9）。
  - Router：`set_task_status` 的 `note` 是往 Task 上加一条，可以只加 note 不改 `status`；要知道 Worker 做到哪了就读 Task。
  - 走查里看（不算进 17 条的通过条件，记回 `prd.md` 第 12 节）：一件要好几步的事里 Worker 记了几条、是不是每一步都记、有没有拿 `notify_router` 报进度。
  - 结果：`9910e4d9` 完成提示词和逐字快照。Sonnet 的阶段性 note、桌面刷新、静默记录及 Router 追加与读取见[实测](../../docs/coordinator/prd.md#task-notes-的隔离栈实测)。`notify_router` 与 D294 会话顶条随对应功能验。

### 测试与验证

- 文字改了，`packages/prompts` 和 `packages/coordinator` 的测试要过（原样传递的 property test、快照）。
- 验收标准全部是真实的走查，用 `pnpm stack` 和试验台，按 `kb/docs/verification-steps.md` 的写法记。

### 风险与待定

- **模型的表现不稳定**：同一版提示词两遍可能不一样。所以最后一版要走两遍；两遍也只是抽查，说明不了它每次都这样。
- **三轮可能不够**。到时候没过的列给用户，不拖。
- **Router 的延迟可能比 spike 量到的长**：spike 里 context 很小。量出来太慢的话，是机制的问题（换 session 的阈值、batch 里送多少），记下来给第 10 期。
- **追加的那一段在压缩之后还在不在**，两种 harness 都没有实测，这一期的会话多半也长不到压缩。D282 之后那一段里没有工作的内容了，只有「丢了上下文就重读手上的 Task」；在很长的会话里 Worker 忘了 Task 里「不能碰什么」又没去重读，先怀疑这一条。
- **验收标准 9 的后一半**（改了之后旧的认可不接着算）全靠 Router 自己判断，程序没有东西帮它记「认可的是哪一版」。第三轮两遍都没做到，归成了 foundation 的问题，D285（`done` 是终点，之后的改动建新 Task）和程序的提示（认可之后又有交付）是答案。不绑 commit：分支上回合的 HEAD 不可靠（第一轮全是基线），Orca 的报告也不绑。
