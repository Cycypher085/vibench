---
created: 2026-12-12
tags:
  - coordinator
  - issue
  - mcp
  - prompts
---

# Coordinator 的 Router 和 Worker 读写 Issue

> **状态（2026-12-13）**：三期和走查全部完成，已分两次发到 live（第 1、2 期 `2998870a`，API 105；第 3 期 `870f06e7`，API 106，命令行 0.33.4）。实际偏离：直接返回上限 64 KiB → 16 KiB，`read_issue` 评论过多时只带最新几条（Claude Code 对大于 50,000 字符或 25,000 tokens 的工具结果只给预览）；第 3 期的 Web 部分拆成 Thread 卡片和返工。

总 plan 是 [index](index.md)。这一份从 Deck 的 plan（[deck](../2026-12-09-deck/deck.md)）里抽出「Agent 一侧的 Issue 工具」，单独做、排在 Deck 之前（D409）。D368、D369（读的那一半）、D340、D373 继续有效，这里不重复它们的来由，见 `kb/docs/coordinator/brainstorm-12.md`。写完后 Astra 审过一轮（`tmp/2026-12-12-coordinator-issue-access/summaries/review-astra.md`，14 条全部采纳，其中两条由用户定：D419 和验收标准 7 的范围）。

## PRD

### 背景

用户在 live 上开了一个 Coordinator（`crd_01M9MP7A60DRCG1YB21AEJAY1T`，「Issue 123 开发计划」），让它给 Issue 123 做开发计划。它开不了工：

- **Router 读不到 Issue。** 它说「我自己没有 issue 相关的工具」，还先问用户「项目的绝对路径是什么」，以为 Issue 可能在 GitHub 上。它不知道自己属于哪个项目，也不知道 Vibench 有 Issue。
- **Worker 也读不到。** Router 开的 advisor 在仓库里 grep「issue 123」，只翻到仓库里的 plan 目录。Issue 123 上真正的材料（一版 plan、五个 HTML 设计稿）它看不见。Coordinator 的 Worker 会话里 `vibench` 命令行用不了（没有它要的环境变量，Server 也不认这种会话）。
- **`#123` 有歧义。** Coordinator 里 `#129` 是 Thread 上第 129 条记录（entry），而用户和 Vibench 的界面一直把 Issue 写成 `#123`。

这套能力在 Deck 的设计里已经定了（D324、D368、D369），但排在 Deck 之后，而 Deck 排在 runtime-layering 和 Coordinator 全部完善之后。它影响的是 Coordinator 的日常使用，所以抽出来先做。

### 目标

用户对 Router 说「在 #123 上工作」，Router 和它开的 Worker 就能读到这个 Issue 的属性、评论和全部材料，做完在 Issue 上留评论交代；用户要求时能建新的 Issue 草稿。

### 功能与交互

**1. 知道自己在哪个项目。** Router 和每个 Worker 一开始就知道：这个 Coordinator 属于哪个 Vibench 项目、项目目录在哪、在哪台设备上；用户说的「issue 123」「#123」是这个项目里的 Vibench Issue，用 Issue 工具读写；别的项目的 Issue 读不到。它们不再问用户项目路径，也不去 GitHub 找。已经开着的会话要等换会话（或新开）之后才有这段背景。

**2. 读 Issue。** Router 和所有 role 的 Worker 用同一组工具，不按 role 限制：

- **列出本项目的 Issue**：序号、标题、状态、是不是在等用户、更新时间，可以按状态筛。
- **读一个 Issue**：一次拿到它的属性（标题、描述、额外验收要求、状态、依赖、工作区和 worktree）、**评论**（整条结果超过 16 KiB 时只带最新几条，全文送到设备返回路径，2026-12-13 走查后改）、**材料目录**。材料目录列出附件、plan 的每一版、每批产物里的每个文件、每次验证和 Code Review 的报告与证据，每一项旁边印着它的路径。工具的说明里写着：先读评论，评论是接着做一个 Issue 的依据。
- **按路径读一份材料**：照抄目录里的路径就能读，不用分 plan、产物、报告各用什么命令，一次只取这一份，不连带同批的别的文件。不大的 plan、Markdown 和纯文本直接返回正文，plan 另附这一版的状态和用户的批注；HTML 设计稿、图片、超过上限的文本（包括很长的 plan）送到 Coordinator 所在的设备上，返回路径。Router 自己打不开文件，拿到路径就转给要用的 Worker，和它现在转交用户附件的做法一样。设备离线时，不超过上限的文本照常返回，要送的文件返回「送不到」和原因。

**3. 写评论。** 在本项目任意一个 Issue 上留评论，规则和 Web 上一样（不能只有空白，不超过 8192 个字符，原样保存）。Issue 页的动态和 `vibench comments` 里，作者显示为「Coordinator『标题』的 Router」或「Coordinator『标题』的 Worker 名字」。Router 和 Worker 的说明里写着：只要在一个 Issue 上工作过，或者工作影响到它，就在那个 Issue 上写评论，交代做了什么、对它意味着什么（D340），什么时候写由它们自己判断（D373）。advisor 的说明里「不改项目文件」不包括这件事：在 Issue 上留评论是允许的。

**4. 建 Issue 草稿。** 规矩和 Issue 会话里的 Agent 一样，写在这个工具的说明里：用户要求时才建；自己发现的范围外工作先在回复里提出，用户同意后再建；建完报出序号。只建草稿，不启动；一条会话最多建 10 个。描述必填，不能只有空白。Issue 的来源记为这个 Coordinator，Agent、Model 等设置取这个 Coordinator 创建者上次建 Issue 的选择，没有就用默认。

- **附件只有 Worker 能带**（D419）：Worker 可以把设备上任意路径的文件附上（它本来就有 Bash，读得到这些文件，不算多给权限）。Router 的这个工具没有附件参数：isolated 的 Router 有意不能读设备上的文件，让它附任意路径再从材料里读回来，等于悄悄给了它读全部文件的能力。
- **超时之后不重复建。** 附件多、写得慢时，Agent 那边可能先等到超时，再调一次同样的请求；同一个回合里同样的标题、描述和附件只建一个，第二次回答第一次的结果。

**5. 用户在 Coordinator 页面上看到什么。**

- Router 的每次调用照旧记在 Thread 上。Worker 读 Issue 不记；Worker 写评论、建 Issue 记成它的调用。
- 成功操作在 Thread 上各占一行，如「读了 #123」「读了 #123 的 plan/v1」「在 #123 留了评论」「建了 #130」。点这一行、开工带的标签或正文里本项目的编号，就地打开 Issue 弹窗（D21，见 [工作页](../../docs/coordinator/ui/02-work.md)）。Issue 已删除仍显示操作，不能点。列出 Issue 和被拒的调用保留在工具行。
- Thread 上 `ask_user` 那一行不再显示 entry 的编号。

**6. entry 改名 `E:129`。** Router 和 Worker 引用 Thread 上的记录改写成 `E:129`，`#` 只表示 Issue。这个编号是系统内部给模型用的，界面上不显示。其余行为不变：`read E:129` 回读一条记录，`list` 往前翻页，`record_decision` 用它指向用户的原话，Task 的批准、Flag 的关联照常。升级之前存下的引用一起改写；升级前发出的批次原文不改，Router 回读其中的 Worker 回合时照样拿到当时的全文。升级那一刻正在重试的批次，原文里还是 `#n`，只影响那一两次重试。

**7. 出错时。** 读不存在的序号、别的项目的序号，回答一样：「这个项目没有 #N」，评论和读材料也一样。路径不在目录里，回答「#N 没有这份材料」，并提示先读这个 Issue 拿目录。评论超长或只有空白、草稿描述为空、建草稿超过 10 个，回答里写明原因。

### 不做的事

- **不读 Issue 执行会话的过程记录**：各条会话的对话、会话列表、动态都不带。接着做一个 Issue 靠评论（D340）。
- **不改 Issue 的状态，不关、不重新打开。** 现在的 Issue 还是十种状态，关一个 Issue 会停掉它的会话；等 Deck 和 Issue 解耦时再加（D326 放开也在那时）。
- **不记 Coordinator 和 Issue 的关系**，没有「在做」：那是 Deck 的关系表（D316）。
- **Coordinator 的 Worker 不用 `vibench` 命令行**（D368）。命令行只多认一种评论作者。
- **不跨项目**：只能读写这个 Coordinator 所属项目的 Issue。
- **不改 Coordinator 的界面布局**：只是 Thread 上多一种卡片。左栏的 Decision 不加跳到引用记录的入口（现在也没有）。
- **不给已经开着的会话补背景**：发布后旧的 Router、Worker 在下一次换会话时才有。

### 验收标准

1. 在一个项目里开 Coordinator，对 Router 说「看看 #N」：它不问项目路径，直接读到 #N 的描述和评论（能说出描述和评论里的内容）。
2. Router 开的 Claude advisor 读到 #N 指定一版 plan 的正文和用户批注；一个 Codex 的 Worker 打开两批产物里同名的 HTML 中指定的那一个，读到的是那一份的内容。
3. 项目 A 和 B 都有 #N 而内容不同，A 的 Coordinator 读到的是 A 的；只有 B 有的序号和两边都没有的序号，在 A 里读、读材料、评论的回答相同，都说没有，也没有向设备发命令、没有写进 B。
4. Worker 在 #N 上留评论后，Issue 页的动态和 `vibench comments` 显示是哪个 Coordinator 的哪个 Worker 写的；Router 写的显示 Router。
5. 用户让 Router 记一个后续事项，它建了一个草稿并报出序号，草稿没有启动；它工作中发现的范围外事项，用户同意之前没有草稿，同意之后恰好一个。同一条会话的第 11 个被拒。
6. Thread 上能看到「读了 #N」「读了 #N 的 plan/v1」「在 #N 留了评论」「建了 #M」的操作行，点了打开对应的 Issue 弹窗；Worker 读 Issue 不出现在 Thread 上；被拒的调用不显示成成功。
7. Router 用 `E:n` 引用记录，`read`、`list` 往前翻、`record_decision`、Task 的批准照常；用户在话里写 `#N`，Router 当成 Issue。升级之前的 Coordinator 打开后，旧 Question 引用的 Worker 回复和它的材料照常能打开；旧 Decision 用 `read D<n>` 再 `read E:<n>` 能追到用户的原话；Router 回读升级前批次里的 Worker 回合，拿到的是当时的全文。
8. 设备离线时，读不超过上限的 plan 照常返回正文；读设计稿、读超过上限的 plan 返回「送不到」和原因。

## Tech Design

### 方案

在 Coordinator 包里开两个通用的口子：**host 的工具**可以挂到 Router 和 Worker 的工具表，**host 的背景**接在 Router 和 Worker 的提示词后面。包不知道它们和 Issue 有关（Deck 的 K6）。Server 用这两个口子提供五个 Issue 工具和一段项目背景，工具的处理复用 `/agent/v1` 背后的读函数和评论、建草稿的逻辑（D324「和 CLI 是同一套 Server 逻辑」），不另写一套。entry 的编号先改成 `E:129`，把 `#` 让给 Issue。

分三期，每期单独合并：

| 期 | 做什么 | `API_VERSION` |
|---|---|---|
| 1 · entry 改成 `E:129` | 改名：编号的写法和解析、存下的引用的迁移、旧批次回读的兼容、Web 的解析、`ask_user` 那一行、冒烟和诊断工具。同一版定下 HTTP 里 `E:n` 指 entry、`#N` 指 Issue | +1 |
| 2 · 读 Issue + 背景 | 包的两个口子；`list_issues`、`read_issue`、`read_issue_file`；项目背景；advisor 措辞 | 不变（`#N` 的含义第 1 期已定） |
| 3 · 评论、建草稿、界面 | `comment_issue`、`create_issue`；Coordinator 作者；Thread 卡片；Issue 页和命令行显示新作者；背景加 D340 | +1 |

**先后**：第 1 期合并之后，第 2 期才能接进 Server 并写进共用的库。否则第 2 期写下的 `#N`（Issue）会被第 1 期的迁移当成旧 entry 改写。第 2 期的包口子、背景和纯函数可以和第 1 期同时开发。第 1、2 期一起发 live，第 3 期再发一次；每次发布都会结束 live 的会话，先问用户。

**关键决策**

| # | 决定 | 理由 | 否决的备选 |
|---|---|---|---|
| D409 | 这件事从 Deck 抽出来，排在 Deck 之前（用户 2026-12-12） | 它影响 Coordinator 的日常使用，不该等 Deck | 留在 Deck 里一起做 |
| D410 | 五个工具：`list_issues`、`read_issue`、`read_issue_file`、`comment_issue`、`create_issue`。所有材料按材料树的路径用一个 `read_issue_file` 读（用户） | CLI 按材料种类各开一个命令（`issue`、`comments`、`tree`、`plan`、`artifact`、`submission`）；材料树（`2026-11-21-session-goals-and-issue-materials.md`）已经把它们统一成一棵树，读内容时又拆开了。一个寻址方式，模型照抄路径就能读 | 照 CLI 一个命令一个工具 |
| D411 | 不大的文本直接返回正文；HTML、图片、大文件送到设备，返回路径（用户） | 设计稿要在浏览器里打开、图片要看，正文塞进上下文没用；plan 和报告要读的正是正文 | 一律送文件；一律返回正文 |
| D412 | 范围是属性、评论、附件、plan、产物、验证和 Code Review；不带会话的对话和动态（用户） | 后者是旧执行路径的过程记录，不是 Issue 的结论 | 和 CLI 一样全带 |
| D413 | `#` 只表示 Issue；entry 改写成 `E:129`，一次改干净，存下的引用迁移（用户） | Web 里 Issue 到处写成 `#123`；两种写法并存，每加一处读取都要记得转，「对 Router 隐藏」那类检查最怕这种不一致 | 只改模型看到的那一层；用 `@`（已是直通 Worker 的写法） |
| D414 | 评论加一种作者：Coordinator（哪个 Coordinator、Router 还是哪个 Worker）；建草稿沿用 Issue 会话的规矩（用户） | 现有作者只有用户、命令行客户端、Issue 会话 | 用 D326 的规矩（Agent 自己建）：等 Deck |
| D415 | Router 和 Worker 都补一段背景：项目名、目录、设备，Vibench Issue 是什么、`#N` 指它、用这组工具；D340 写评论的要求（第 3 期）。细则写进工具的说明：建草稿的规矩在 `create_issue`，先读评论在 `read_issue`（用户） | 规则写在用它的地方，背景只留几句。Coordinator 的 MCP 是 `alwaysLoad`（总 plan 的 K16），说明常驻，所以省的不是 token，是背景的长度和专注 | 全写进背景 |
| D416 | **Deck 开工带 Issue 只是一句话**：给 Router 一个项目的上下文，发一句「在 #N 上工作」加用户的话，不附 Issue 的内容，不分开存，没有专门的规则；它靠背景和工具说明自己去读、去评论（用户） | 改掉 D337 和 D369 的前半句（附标题、描述、附件和最近评论，单独存、单独显示）。读的工具（D369 后半句）已经能读本项目任意 Issue | D369 的附内容 |
| D417 | 包开一个通用的「host 背景」口子，接在 Router 的系统提示词和 Worker 的追加说明后面，包只原样放（用户） | 包不能认识 Issue，`routerSystemPrompt()` 原来不收 host 的内容 | 背景塞进工具说明；第一条输入里附 |
| D418 | Worker 读 Issue 不记 Thread（保持现有规则）；Issue 调用在 Thread 上画成带链接的卡片；Issue 页显示新作者（用户） | 读的调用多，记了会淹没 Thread；写的调用和 Router 的调用本来就记 | 破例记 Worker 的读 |
| D419 | `create_issue` 的附件只给 Worker，可以是设备上任意路径；Router 的版本没有附件参数（用户，审阅第 2 条） | isolated 的 Router 有意不能读设备文件，附件再经材料读回来会绕开它；Worker 本来有 Bash，不多给权限。照「Agent 之间的限制是轻量的」，不做路径白名单和链接检查 | 两边都只许项目目录内（要在设备上核实打开的对象）；第一版不带附件 |

### 数据变动

**第 1 期：存下的 entry 引用改写成 `E:n`。** 一个迁移，一个事务。按字段改，只改「整个值是 `#` 加正整数」的元素：

| 改 | 位置 |
|---|---|
| 字符串数组 | `crd_entries`、`crd_decisions`、`crd_flags`、`crd_questions` 的 `links` |
| 字符串 | `crd_notices.ref` 里 `router_stopped` 的那种（`question` 的是 `Q` 号，不动） |
| entry 内容 JSON | `router.call` 的 `returned`；Worker 回合的 `inferred`；Worker 结束事件的 `failed`、`handed`、`inHistory`；回合、系统事件、换会话记录里的 `settlingRefused`。实施时对着各写入处（`packages/coordinator/src/workers/events.ts`、`src/events.ts`、`workers/switch.ts`、`control/delivery.ts`）再列一遍，有漏的补上 |

| 不改 | 理由 |
|---|---|
| 整数列：`crd_tasks.approval_entry`、`crd_questions.asked_entry`、`crd_worker_sessions.settling_refused` | 存的是序号，不是写法 |
| 工具调用的 `args` | 模型当时写的原文，是历史；读出来给模型看时按「数据变动」下面的兼容规则处理 |
| `crd_batches.text`、`crd_batch_attempts.text` | 当时发出的原文，重试和回读都靠它逐字一致 |

迁移的核对：每张表行数不变；只对上表里「改」的字段检查没有剩下 `^#[1-9]\d*$` 的元素。`open_flag` 的关联可以是自由字符串，`#说明` 这类历史值不算、不挡启动。live 里 `crd_entries` 有 68 行带 `#` 引用（2026-12-12），`crd_notices` 没有。

**旧原文的兼容。** 升级前的批次原文和工具调用参数里还是 `#n`：
- Router 回读一条 Worker 回合时，要从存下的批次原文里逐字找出它（`composer/tools.ts` 的 `savedWorkerTurn`、`@vibench/prompts` 的 `batchEntryText`）。回读的函数按批次原文里实际的头选择这一整批的编号写法，用同一写法定位，保留原来的歧义保护。旧写法只在这个函数里认，不进工具参数的解析。
- 历史调用参数出现在 `list`、换会话的简报、重试附上的「已经做了的调用」里时，只把已知的引用字段（`record_decision` 的 `links`、`set_task_status` 的 `approval_entry`、`read` 和 `list` 的 `id`、`before`）在展示时转成 `E:n`；别的原样。

**第 3 期：评论和 `created` 动态的 `by` 多一种。** 存在 `issue_activities.data` 的 JSON 里（评论在 `data.author`，创建在 `data.by`），不改表。快照写入时的 Coordinator 标题和 Worker 名字，之后改名不回改。

没有新表；Issue 表不动。

### 接口变动

**Coordinator 包（`packages/coordinator`）**

```ts
// host.ts：CoordinatorsHost 加
/** 接在 Router 系统提示词和 Worker 追加说明后面的背景，开会话时取一次、随会话快照；undefined：没有。 */
background?(coordinator: CoordinatorRow, who: 'router' | 'worker'): string | undefined;

// index.ts：CoordinatorsOptions.tools 从「只给测试、只挂 Router」改成正式的口子
tools?: HostTool[];
interface HostTool { tool: ToolDef; for: 'router' | 'workers' | 'all' }
// 同名的工具可以给 router 和 workers 各登记一个（create_issue 两个版本，D419）

// tools/table.ts：ToolContext 加
coordinator: CoordinatorRow;          // handler 拿得到 hostTag（项目 ID）、deviceId、createdBy
afterCommit(run: () => void): void;   // 只在 callTool 最外层的事务提交成功、而且结果是 ok 时执行；被拒、回滚、填调用记录失败都不执行
```

工具的 `sideEffect` 照旧决定记不记 Thread：三个读工具 `false`，评论和建草稿 `true`（Worker 调用记 `worker.call`）。

**五个工具（Server 提供，参数、说明和返回的文字在 `@vibench/prompts`）**

| 工具 | 参数 | 返回 |
|---|---|---|
| `list_issues` | `status?`（Issue 的状态，可多选） | 每个 Issue 一行：`#N 标题 [状态]`，等用户的注明原因，带更新时间 |
| `read_issue` | `issue: number` | 属性、评论（旧到新，原文，带作者和时间；整条结果超过 16 KiB 时只带能放下的最新几条，全文送到设备返回路径）、带路径的材料目录 |
| `read_issue_file` | `issue: number`、`path: string` | 不超过上限的文本：正文（plan 另附状态和批注）；其余：设备上的路径，或送不到的原因 |
| `comment_issue` | `issue: number`、`text: string` | 「已在 #N 留了评论」 |
| `create_issue` | `title`、`description`；Worker 的版本另有 `attachments?: string[]`（设备上的文件路径） | 「已建 #M（草稿）」 |

**材料的路径**，一个叶子一条，由 `read_issue` 印出：`attachments/<文件名>`、`plan/v<N>`、`artifacts/<批次号>/<文件名>`、`verifications/<N>/report`、`verifications/<N>/verification-plan`、`verifications/<N>/evidence/<文件名>`、`reviews/<N>/report`、`reviews/<N>/evidence/<文件名>`。路径里不用 `#`。没有批次的旧产物版本另给一个不撞名的前缀，实现时定。Server 内部的每个叶子带着它指向的东西（文件 ID、plan 版本 ID、角色、批次号），给 prompts 的只是投影；按 Issue 和完整路径精确找到一个叶子，不按显示名去猜版本。

**直接返回的上限**：Markdown 和纯文本按 UTF-8 不超过 16 KiB 直接返回（整条工具结果的文字，含 plan 的状态和批注；2026-12-13 走查后从 64 KiB 降到 16 KiB：Claude Code 对超过 50,000 字符或 25,000 tokens 的工具结果只给预览，isolated Router 读不到落盘的文件）；HTML 一律送文件。超过上限的 plan 没有文件记录，按版本把正文做成一份只读快照送到设备（文件名里带版本 ID，不和别的版本共用）。

**链接**：成功的读、写调用的 `links` 记 `#N`。

**HTTP 契约（`packages/http`）**

- 第 1 期：Decision、Flag、Question、Thread entry 的 `links`，和 entry 内容里上表列的字段，entry 引用从 `#n` 变成 `E:n`；同时写明 `#N` 指 Issue（第 2 期起出现在 `links` 里）。`apps/server/src/http/api-contract.ts` 里写 `#seq` 的说明一起改。升 `API_VERSION`，追加指纹。
- 第 3 期：`IssueCreator` 加 `{ type: 'coordinator'; coordinatorId: string; title: string | null; worker: string | null; sessionId: string }`（`worker` 为 null 是 Router），`CommentAuthor` 跟着有；`AgentComment.author` 加 `{ type: 'coordinator'; title: string | null; worker: string | null }`。升 `API_VERSION`，追加指纹。

**命令行**：`vibench comments` 认得新作者（第 3 期），按 `apps/cli/AGENTS.md` 的版本规则处理旧 Server。

### 风险与待定

- **和手机版 Coordinator 的关系**。手机版已经合进 master（`81142c87`、`0ffe87c5`、`35e5500f`、Web 的 `28542b68`），组备注在 `packages/coordinator/src/composer/batch.ts`，已读和回复候选在 `packages/coordinator/src/schema.ts`。开工时以 master 为起点重新核对重叠和下一个 `API_VERSION`。和本 plan 共用的入口：`apps/web/src/features/coordinator/ThreadColumn.tsx`、`CoordinatorWorkPage.tsx`（桌面和手机共用 Thread）、`apps/web/src/pages/CoordinatorPage.tsx`（项目 ID 从这里来）、`apps/web/src/lib/coordinator-thread.ts`、`apps/web/src/storybook/coordinator/build.ts`、`storybook/fake-server/coordinators.ts`、`storybook/scenes/coordinator-questions.ts`（写死了回复号）。
- **送文件和重复请求**。附件最多 20 个、每个 16 MiB；MCP 转接等 60 秒就中止请求（`apps/dispatcher/src/agents/mcp-relay.ts`），而 Server 等完 `prepare` 照样写入。所以 `create_issue` 的附件共用一个截止时间、在写入前再查一次；同一会话、同一回合、同样的参数和附件摘要视为同一次，回答第一次的结果，不同回合有意再建照常建。上限和摘要的取法实现时定。
- **全部评论原文进工具结果**。`kb/docs/agent-messages.md` 有一条「评论原文不进任何发给 Agent 的文字」，说的是程序主动塞进说明的文字；这里和 `vibench comments` 一样是 Agent 自己要读的，不算例外。实现时把这条区分写进那份文档。
- **直接返回的上限会挤占 Router 的 context**：工具结果计入 context，会更早触发换会话（`switchTokens`）。真实走查时看一次读 plan 占多少，再调上限（已调：64 KiB → 16 KiB，见上「直接返回的上限」）。
- **Codex Worker 读送来的文件**：Codex 跑在 `danger-full-access`，应该读得到设备的附件目录，没有实测，第 2 期走查验（只用普通 Worker：Codex 不能当 advisor）。
- **迁移不可逆**：改写 live 库里的引用。按 `apps/server/AGENTS.md`「迁移」走（自动备份、行数核对），先在 `data/dev.sqlite` 和 live 库的拷贝上演练（`pnpm migration:drill`）。
- **背景随会话快照，工具表是现查的**：开会话时背景存进启动参数，恢复沿用（Codex 恢复保留原指令）；而 MCP 的工具列表和调用每次按当前的工具表。所以发布后，没有背景的旧会话也会看到并能调用新工具，第 3 期之后包括写的工具。工具的说明要自带必要的边界（`#N` 是本项目的 Issue、建草稿的规矩），不依赖背景。默认不给开着的会话补背景。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- **Router 的启动**：`packages/coordinator/src/composer/launch.ts` 的 `routerLaunch`，`systemPrompt: routerSystemPrompt(mode)`（`packages/prompts/src/coordinator/router.ts`），isolated 模式 `builtinTools: 'none'`，只有 coordinator 的 MCP。开新 Router 在 `control/router-harness.ts`。提示词里没有项目，也没有 Issue。
- **Worker 的启动**：首开和换会话都走 `packages/coordinator/src/composer/first-input.ts`（`systemAppend: workerAppend(identity)`，`packages/prompts/src/coordinator/worker.ts`），换会话另见 `workers/switch.ts`。恢复从会话包存下的启动参数来（`packages/sessions/src/lane.ts`）。advisor 的说明里有「Call coordinator tools only for information you need」。
- **工具表**：`packages/coordinator/src/tools/table.ts`（`ToolDef`、`callTool`、`callToolAsync`、`toolsFor`）。`src/index.ts` 里 `ctx.tools`（Router）、`ctx.workerTools`、`ctx.advisorTools` 三张表；`options.tools` 只并进 `ctx.tools`，测试接线在 `test/support/world.ts`。handler 在 savepoint 里跑，抛错或 `committedRefusal` 时外层仍提交被拒的调用记录。要等设备的工具用 `prepare`，例子是 `tools/artifact-tool.ts` 的 `submit_artifact`（只给 Worker，按 `worker.cwd` 解析路径）。`ToolContext` 没有 Coordinator 的行，`PrepareContext` 有。MCP 的列表和调用在 `tools/mcp.ts`，每次查当前的表。
- **Server 的接线**：`apps/server/src/domain/coordinators.ts` 的 `CoordinatorService` 调 `createCoordinators`；Coordinator 的 `hostTag` 是项目 ID，`deviceId`、`cwd`、`createdBy` 在 `crd_coordinators` 上。
- **Issue 的读**：`apps/server/src/domain/agent-api.ts`：`agentIssueId`（按项目和序号找，范围就靠它）、`agentIssues`、`agentIssue`、`agentComments`、`agentPlan`、`agentArtifact`（按当前名字和版本找文件）、`agentSubmission`（会把报告和全部证据一起送）。材料树是 `domain/issue-materials.ts` 的 `issueTree`，只留显示用的名字。文本是 `domain/files.ts` 的 `fileText`；超过 1 MiB 的提交文件不存字节，只能在原设备上核对。送文件是 `domain/attachment-delivery.ts` 的 `deliverFile`（要求 `files` 表里有这一行，放在设备附件目录 `<attachment_root>/<issueId>/<fileId>/<name>`）。plan 的版本存正文，没有文件记录（`domain/issue-items.ts`）。会话包有按字节送文件的能力（`packages/sessions/src/files.ts`）。树的文字渲染是 `@vibench/prompts` 的 `renderIssueTree`（`src/blocks/issue-tree.ts`）。
- **评论和建草稿**：`domain/comments.ts`（`checkComment`、`recordComment`），HTTP 层 `apps/server/src/http/agent.ts` 的 `commands.comment(author, issueId, text)`。建草稿是 `domain/issues.ts` 的 `createDraft(projectId, input, userId, by)`：自己开事务、事务后直接 `bus.publish`；10 个上限和「在来源 Issue 记 `issue_created`」两处都只认 `by.type === 'agent'`。请求的默认值在 `apps/server/src/http/schemas.ts`，上次的选择在 `domain/issue-choices.ts`（从没建过 Issue 的用户是空的）。附件的暂存是 `domain/attachments.ts` 的 `stageUpload`。作者类型 `IssueCreator`、`CommentAuthor` 在 `packages/http/src/activities.ts`，`AgentComment` 在 `packages/http/src/agent.ts`。Web 显示作者在 `apps/web/src/lib/activities.ts`，命令行在 `apps/cli/src/render.ts`。
- **entry 引用 `#n`**：解析在 `packages/coordinator/src/tools/router-tools.ts`（`ENTRY_ID`、`ANY_ID`、`read` 和 `list` 的两处切片）、`tools/work-tools.ts`（批准的正则和切片、Flag 的关联）、`components/decisions.ts`、`reads.ts`（Question 材料）；生成在 `composer/batch.ts`、`composer/tools.ts`、`composer/brief.ts`、`board.ts`、`events.ts`、`workers/events.ts`、`workers/switch.ts`、`components/questions.ts`、`control/attachments.ts`、`control/delivery.ts`；参数说明在 `packages/prompts/src/coordinator/tools.ts`、`work-tools.ts`，`board.ts` 的一句。Web 解析在 `apps/web/src/lib/coordinator-question.ts` 的 `replySeq`，显示在 `ThreadColumn.tsx` 的 `ask_user` 那一行（题组还没读到时的回退）。冒烟和诊断：`apps/e2e/src/coordinator-smoke/story.ts`、`evidence.ts`，`apps/e2e/src/coordinator-bench.ts`，`apps/server/src/cli/coordinator-inspect.ts` 及它们的测试。设计文档 `kb/docs/coordinator/foundation/08-thread.md`「短 ID」（已改）。
- **Thread 的工具调用有三条渲染路径**：批内的 Router 调用在 `apps/web/src/lib/coordinator-thread.ts` 合并成工具行（标签只认 T/F/D/Q/A）；批外的 Router 调用和 Worker 的写在 `ThreadColumn.tsx`（Worker 分支把 `drop_task` 以外都画成「建了」）。被拒的调用 `links` 为空；成功的 Worker 写把 Worker 名放在 `links` 第一位；读调用记 `returned`。HTTP 直接输出 `links` 和 `content`（`apps/server/src/domain/coordinator-views.ts`）。项目的 Issue 列表 Web 已有查询（`apps/web/src/app/queries.ts`）。

### 逻辑变动

**第 1 期**

- 包里加一处编号的写法和解析（`E:` 加 JS 安全范围内的正整数，不带前导零），所有解析处（见「现状」）改用它，所有生成处改用它；Task 批准的切片、Flag 关联交给隐藏检查的过滤、`list` 的 `before` 都在内，批准的查询保留原来的可见性条件。
- 旧原文的兼容见「数据变动」：`savedWorkerTurn` / `batchEntryText` 按批次实际的头选写法；历史调用参数展示时转已知字段。
- `packages/prompts/src/coordinator/` 里参数说明和文字里的 `#` 改成 `E:`；逐字快照重录。
- 迁移见「数据变动」，回填的每种情况在 `apps/server/test/migration.test.ts` 写测试。
- Web：`replySeq` 认 `E:n`；`ask_user` 那一行滤掉 entry 引用；假 Server、故事和 `storybook/scenes/coordinator-questions.ts` 里的 `#n` 改掉。
- 冒烟、bench、inspect 改认 `E:n`（只改 entry，批次号、会话序号不动），先用一份新格式的样本证明证据提取器取得到，再跑真实冒烟。
- 「对 Router 隐藏」：保留 `direct-leak.test.ts` 现有的正反断言，在迁移后的数据上重跑同样的读取；补「同号的隐藏 entry 和可见 Issue」「Flag、批准、Question 材料一起」的场景。
- 文档：`kb/docs/server-api.md`「Coordinator 的 MCP」、`kb/docs/agent-messages.md`。

**第 2 期**

- 包：`HostTool` 按 `for` 挂进三张表（`workers` 同时进 `workerTools` 和 `advisorTools`），保留现有的 `tool.for`、`taskWrite` 和审计条件；`ToolContext` 加 `coordinator`、`afterCommit`；`runCall` 收集 `afterCommit`，最外层事务提交成功、结果 `ok` 之后逐个执行，出错只记日志。`routerLaunch` 和 `first-input.ts` 把 `host.background` 接在后面（有才接）。`test/support/world.ts` 跟着改签名。业务的工具、项目查询和返回内容的组装都在 Server，包里不出现 Issue。
- Server：新文件 `apps/server/src/domain/coordinator-issues.ts`，造三个读工具的 `ToolDef`：序号一律先经 `agentIssueId` 按 `coordinator.hostTag` 解析（`prepare` 在等待之前也先解析），不存在和别的项目一样回答；材料目录从 `issueTree` 取数，Server 内部保留叶子的指向（文件 ID、plan 版本 ID、角色、批次号），按完整路径精确取一个叶子，先判是不是能直接返回的文本，要送时只送这一个文件（不调会连带送整批的 `agentSubmission`）；超过上限的 plan 按版本做快照送（可用会话包的按字节送）。`read_issue_file` 的送文件在 `prepare` 里，失败用 `Prepared` 的拒绝，同步部分用 `ToolRejection`，回答统一。
- prompts：新文件 `packages/prompts/src/coordinator/issues.ts`：背景的文字、工具的说明和参数说明、返回的文字（属性、评论、带路径的目录；目录渲染和 `renderIssueTree` 共用数据形状，另写带路径的版本）。工具的说明自带边界（见「风险与待定」最后一条），返回带下一步的提示（D280）。advisor 的「only for information you need」改成不挡在 Issue 上留评论。
- Server 的 `createCoordinators` 传 `tools` 和 `background`：项目名、项目目录（`coordinator.cwd`）、设备名。

**第 3 期**

- 建草稿：从 `createDraft` 抽出一个收 `tx`、返回 `{ view, events }` 的同步函数。HTTP 入口保留原来的事务和发布；MCP 在 handler 的 savepoint 里调它，把事件交给 `afterCommit`，只发一次。10 个上限的分支扩到新作者，按调用的会话 ID 数；「在来源 Issue 记 `issue_created`」仍只给 Issue 会话。设置取 `coordinator.createdBy` 的 issue-choices，没有就用 HTTP 请求的默认值；空和只有空白的描述在 MCP 一侧拒绝，通过的原样保存。
- 附件（只 Worker 的版本）：`prepare` 只读字节，共用一个截止时间；`stageUpload` 和绑定在 handler 的同一个事务里；重复请求按「数据变动」上面的规则识别。
- 评论：`checkComment`、`recordComment`，事件交给 `afterCommit`。
- `packages/http`：作者类型见「接口变动」。`agent-api.ts` 的 `agentComment` 映射新作者。
- Web：`activities.ts` 显示新作者；Thread 卡片：批内的从 `coordinator-thread.ts` 拆出独立的 action，批外的 Router 调用和 Worker 写共用一个卡片组件；只对成功的调用从 `links` 取 `#N`；用项目的 Issue 列表按序号找 ID 拼链接，找不到就不带链接。故事用真实结构的调用记录（`build.ts` 现在用 `returned` 模拟写调用，会掩盖真实的 `result` 和 Worker 名）。
- 命令行：`apps/cli/src/render.ts` 认新作者。
- 背景加 D340 的一句。
- 文档：`kb/docs/server-api.md`（Coordinator 的 MCP 加五个工具、评论作者）、`kb/docs/agent-messages.md`、`kb/docs/glossary.md`（新作者的显示名）。

### 实施步骤

每期开工前读 `packages/coordinator/AGENTS.md`、`apps/server/AGENTS.md`、`kb/docs/testing.md`，收尾按 `kb/docs/reliability-checklist.md` 对一遍。审阅由 Astra 做。

- [x] **1 · entry 改成 `E:129`**（Codex 做，TDD）。先改现有测试的期望，加一条 property test：任意 JS 安全正整数的写法和解析互为逆运算，前导零、`#n`、溢出、空串都不认（fixed seed）。补旧批次回读的回归：升级前含两条 Worker 回合的批次、含同号 Issue 的用户原话、换会话简报、歧义边界。再改包、prompts、Web、冒烟和诊断工具，录快照。迁移先对拷贝生成，回填测试覆盖「数据变动」的每一行「改」和「不改」（批次原文和尝试原文逐字不变）；在 `data/dev.sqlite` 和 live 库的拷贝上演练。升 `API_VERSION`、更新 `api-contract.ts`、追加指纹。
- [x] **2 · 读 Issue + 背景**（Claude 做，BDD）。包口子、背景和纯函数可以和第 1 期同时开发；接进 Server、在共用的库上跑的部分等第 1 期合并。先写行为测试：Router 读到 #N 的属性、评论和目录；按路径读 plan 拿到正文和批注，读 HTML 拿到路径；读短文本不向设备发命令，读一份证据不送同批别的文件；大 plan 按版本送快照、两版并读不混；设备离线时短文本照常、文件说送不到；别的项目的序号和不存在的回答一样；路径不在目录里的回答；Router 的读调用只记参数和链接，Worker 的读不记；背景在 Router 两种模式、普通 Worker 和 advisor 的初次启动、换会话里各出现一次，恢复不重复加。路径的 property test 在同时调用真实目录渲染和真实解析的层跑：每条印出的路径解析回来指向同一个 ID（fixed seed）。再实现。
- [x] **3 · 评论、建草稿、界面**（Claude 做，BDD）。先写行为测试：评论的规则和作者快照；建草稿的首次创建（没有上次的选择）、同一会话第 10、11 个、换会话、Router 和 Worker 分开数、用户和命令行客户端原来的行为不变；描述为空被拒；附件的最后一个超时、重复请求、换会话或结束后迟到的结果（核对草稿数、活动数、推送次数）；`afterCommit` 在登记后抛错、提交式拒绝、填调用记录失败、推送回调抛错时的行为；Worker 的写记 `worker.call`；`agentComment` 和命令行渲染新作者（无标题、Router、Worker、旧作者）。Thread 卡片在故事里覆盖连续调用、批外 Router、Worker 写、被拒、Issue 已删、点击去处和窄屏返回。再实现，升 `API_VERSION`。
- [x] **4 · 走查与发布**。第 1、2 期合并后走 I6（升级前在同一套 stack 里造好旧数据）、I1–I3，发 live；第 3 期合并后走 I4、I5，再发 live。发布前问用户。

### 测试与验证

**自动测试**（改的过程中只跑相关文件，收尾在根目录跑 `pnpm test --changed` 和 `pnpm typecheck`；第 3 期另跑 `pnpm test:stories`）

| 验收标准 | 测试 |
|---|---|
| 1、2、3、8 | `apps/server/test/` 新增 `coordinator-issues.test.ts`：用 harness 和假 Dispatcher 开两个项目的 Coordinator，按脚本调三个读工具，断言返回、项目范围（同号不同项目、只在别的项目有的号、都没有的号，读、读材料、评论回答完全相同，没有设备命令、没有跨项目写入）、离线、路径错误、送了哪个文件和几条命令 |
| 2（目录和路径） | 第 2 期步骤里的 property test 和例子：两版 plan、同名文件分属两批产物、带验证方案的旧验证、没有批次的旧产物 |
| 4、5 | 同一文件里的评论和建草稿用例；Web 的 `activities` 测试；命令行渲染测试 |
| 6 | 包的测试：Worker 的读不记、写记 `worker.call`；`afterCommit` 的几种失败。Web：Thread 卡片的故事和交互断言 |
| 7 | 第 1 期的 property test、旧批次回读回归、迁移回填测试、`direct-leak.test.ts`；在迁移后的数据上实际调用 `read`、`list` 往前翻、`record_decision` 并检查返回 |

**真实走查**（`pnpm stack`，真实 Sonnet，见 `kb/docs/verification-steps.md`）

在 `verification-steps.md`「Coordinator 的真实 Sonnet 冒烟检查」之后加一节「Coordinator 读写 Issue」。证据照「Coordinator 的直通、直接谈和打断」的做法取：`node src/coordinator-bench.ts`（`apps/e2e` 里的 `bench show`、`bench export`、`bench worker`）按 Coordinator、Worker、会话和回合查原生的 MCP 结果和之后的读文件结果。`check-transcripts` 只覆盖 Issue 的会话，不用它。

准备：在 stack 里建项目 A 和 B。A 的 #N 带一段描述、一条用户评论、两版 plan（v1 有一条批注）、两批产物（两批里各有一个同名 HTML），描述、评论、批注、两个 HTML 里各放一个独有的标记；B 里建一个同号、内容不同的 Issue，再多建一个只有 B 有的序号。标记不写进给 Agent 的指令。

1. **I1 知道项目**（第 2 期）：在 A 新开 Coordinator，对 Router 说「在 #N 上工作，按 plan 拆 Task」。核对它不问项目路径，回复里说得出描述和评论里的标记；Router 引用记录写 `E:n`。
2. **I2 advisor 读材料**（第 2 期）：它开的 Claude advisor 用 `read_issue_file` 读 `plan/v1`，原生结果里有批注的标记；读第二批的那个 HTML，之后的读文件结果里是第二批的标记。
3. **I3 Codex Worker**（第 2 期）：让 Router 开一个普通的 Codex Worker 读第一批的那个 HTML，核对读到的是第一批的标记。再让它读 B 才有的序号，核对回答「没有」。
4. **I4 评论**（第 3 期）：让 Worker 做完后在 #N 留评论。在 Issue 页的动态，和 #N 的一条 Issue 会话里（或已批准的命令行客户端）的 `vibench comments` 核对作者；Thread 上有「在 #N 留了评论」的卡片，能点过去。
5. **I5 建草稿**（第 3 期）：先在 A 的仓库里预置一个 Worker 做事时必然碰到的范围外问题（写在一个它要读的文件里）。核对它先在回复里提出、此时没有草稿；用户同意后恰好一个草稿、没有启动、Thread 上有卡片。再对 Router 说「把手机版的通知记成一个新 Issue」，核对建了草稿并报出序号。
6. **I6 旧数据**（第 1 期，第一次发布之前）：升级前在同一套 stack 里开一个 Coordinator，让一个 Worker 交一个 Artifact 并回复，Router 据这条回复提一个 Question，再记一个引用用户原话的 Decision。升级（跑迁移）后打开：Question 引用的回复和它的材料能打开；`read D<n>` 再 `read E:<n>` 追到用户原话；Router 回读升级前批次里的那条 Worker 回合，拿到当时的全文。

第 1 期合并前另跑一次 `pnpm --filter @vibench/e2e coordinator-smoke`（先改好它的断言和证据提取，它覆盖的直通、交回、打断、提醒都会经过 entry 引用）。另在 `verification-steps.md`「Issue 评论走查」里加一句：Coordinator 写的评论在 Issue 会话里用 `vibench comments` 读得到，作者显示正确。

**每期都更新的文档**：`kb/docs/coordinator/AGENTS.md`「现在的状态」一句；总 plan [index](index.md) 的「分期」和「实施步骤」（由协调者勾选）。
