---
created: 2026-11-26
updated: 2026-11-26
tags:
  - coordinator
  - brainstorm
---

# brainstorm-3：系统架构、数据模型、数据流

状态：**定稿，brainstorm-3 结束**（2026-11-26）。一次一个小议题：先核对思路，再写一份短文档，放在 `foundation/`。本文只记每个议题讨论了什么、定了什么（D27 到 D91）；结论以 `foundation/` 为准，本文前面的决定有被后面改掉的，都在标题里注明了。只写文档，不画图，可视化由用户之后自己做。

A3 没有产出。用到的现有代码的事实是当场查的，写了位置；要实测的标「未核实」。

## 议题顺序

| # | 议题 | 文档 | 状态 |
|---|---|---|---|
| 1 | 全景 | `foundation/01-overview.md` | 第一版已写 |
| 2 | 模块拆分：包里分几块、依赖方向、宿主接口 | `foundation/02-modules.md` | 第一版已写 |
| 3 | 会话包（议题 2 里长出来的） | `foundation/03-sessions.md` | 第一版已写 |
| 4 | MCP 端口 | `foundation/04-mcp.md` | 第一版已写 |
| 5 | 驱动（后来改叫 Composer，D91） | `foundation/05-composer.md` | 第一版已写 |
| 6 | 工作区（含 D9） | `foundation/06-workspace.md` | 第一版已写 |
| 7 | Coordinator、Worker、会话 | `foundation/07-coordinator-worker.md` | 第一版已写 |
| 8 | Thread 条目 | `foundation/08-thread.md` | 第一版已写 |
| 9 | Task（原来叫「Task 与提议」，Proposal 去掉了） | `foundation/09-task.md` | 第一版已写 |
| 10 | component（原来叫 Panel） | `foundation/10-components.md` | 第一版已写 |
| 11 | 主循环 | `foundation/11-main-loop.md` | 第一版已写 |
| 12 | 直通：`@名字`（提问和回答不再直通，D75） | 并进 `foundation/11-main-loop.md` | 第一版已写 |
| 13 | 换 session 和简报、时钟、故障 | `foundation/12-sessions-clock-faults.md` | 第一版已写 |

1 到 6 是系统架构，7 到 10 是数据模型，11 到 13 是数据流。

## 议题 1：全景

我的第一稿说「三种角色是同一种东西，差别只在配置」，并把新增的代码都放在 Server 里的一个模块。用户改了两处，回答了四个问题。

### D27 Router 和 Worker 是两层

用户的话：Router 是核心的控制层面，是用户的输入源，它的 flow 和 loop 的控制、数据、接口调用的设计都不同，是一个完整的抽象层面。Router 和 Worker 是两组不同的、有层级关系的抽象层面。

**决定：分控制层（Router）和工作层（Worker，含 Leader）。** 「同一种东西」只在执行的底座上成立：现在两层都由一条 harness 会话执行。

### D28 Coordinator 是一个独立的包

用户的话：Coordinator 作为独立的 package 存在，对已有功能的依赖通过 import 其他 package 来用。以后可以单独拆出去，甚至移到别的系统。这也是第一版的实现和接口都不依赖 Issue 的原因：Issue 只是可以接入的一个数据关系。

**决定：**

- `packages/coordinator` 放核心的接口和实现；`apps/server` 里放接到现有 Server 上的 HTTP handler。
- 名字：Coordinator 指整个功能；Coordinator Server 是它被当作服务调用时的称呼。（用户原话两处都写的是「Coordinator」，后一处我读成 Coordinator Server，待确认。）

我补的一条（用户在议题 2 里按它往下定了）：现有的会话域、数据库、Dispatcher 网关都在 `apps/server`（`src/domain/sessions/`、`src/db/`、`src/gateway/`），不在任何包里；现有的包只有 protocol、http、connection、noise、prompts、home。包不能反过来引用 `apps/server`，所以这些能力由包声明成**宿主接口**，Server 来实现；已经是包的（`@vibench/prompts` 等）直接 import。

### D29 MCP 直连 Server

**决定：Agent 进程直接连 Server 的 HTTP，不经 Dispatcher。** 和 `vibench` 命令行调 `/agent/v1` 同一条路，凭据由 Server 在启动会话时给（`kb/docs/dispatcher-protocol.md`「协议 v9：会话的环境变量」）。

### D30 Worker 的会话用现有的表（已被 D36 改掉）

**当时的决定：用现有的 `sessions` 表，把 `issueId` 的约束放开**（现在是 NOT NULL，`apps/server/src/db/schema.ts:460` 起）。

`issueId` 这个词出现的次数（2026-11-26 数的，只说明分布，不等于要改的地方）：`apps/server/src/domain` 988（其中 `sessions/` 453），`apps/server/src/http` 161，`packages/http/src` 24，`apps/web/src` 804。要改哪些留到议题 2 和之后的勘察。

### D31 Router 的 agent loop 可以换

用户的话：不能让 Server 直接调模型，一切 Agent 的使用都经过 provider 的 agent harness。但 Router 的 agent loop 应该可插拔：现在用 harness（比如 Claude Code），未来可以换成自己实现的、程序内的 agent loop（比如用 langchain 之类的库组装），做更极致的优化。把 Thread 抽出来就是为了这个：Router 完整的消息线不被 harness 锁住。

**决定：agent loop 是控制层里的一个接口，第一期只有 harness 这一个实现。** 自己实现的 loop 在哪里运行、怎么调模型，到做的时候再定。

## 议题 2：模块拆分

### D32 Coordinator 包里分三块，依赖只向下（三块的内容后来由 D77 改了）

**决定：控制层（Thread、送达、agent loop、Router 的工具）、工作层（Worker 的登记和生命周期、种类、Task、提议）、面板（现状、决定、Blocker、提问、文件）。** 上层依赖下层，下层向上只发事件：工作层不知道有 Thread。D27 的层级关系落在代码的依赖方向上。

三块之外有两个入口：MCP 工具（给 Agent 调）、命令和读取（给 Server 的 HTTP handler 调）。

### D33 存储：包自带表

| 选项 | 后果 |
|---|---|
| a. 包自带表的定义（Drizzle + SQLite），宿主只给数据库连接 | 查询只写一遍，跨表事务好做。移到别的系统时对方也得用 SQLite；这是第一个带表的包 |
| b. 包只声明存储接口，Server 实现 | 不绑数据库。每个查询写两遍，跨表事务难做 |

**决定：a。** 迁移文件由 Server 生成。

### D34 MCP 工具的定义和处理放包里（「验凭据」被 D45 去掉）

**决定：Server 只把它挂到 HTTP 上、验凭据。** 换宿主时工具不用重写。

### D35 新做一个会话包，分两步替掉旧的

来由：我提的顾虑是，会话和 Issue 耦合得紧，让会话可以不属于 Issue，要在 Server 里很多地方分流。查到的规模：`apps/server/src/domain/sessions/` 约 6,500 行（`service.ts` 3,083 行），和 Issue 紧耦合；Agent 适配层 `apps/server/src/agents/` 约 1,100 行、条目的结构 `domain/session-view.ts` 169 行，都不涉及 Issue。

用户的做法（初期接受冗余）：

1. 单独做一个包，作为新版会话操作的入口和内部 API，设计上从一开始就不依赖 Issue，先满足 Coordinator。
2. Server 经这个包调用会话。
3. 可以参考、复制现有 Issue 会话的逻辑，但只实现现在要用的，保持纯粹。
4. 稳定后补全，支持 Issue 这一侧，最后用它替掉旧的、散乱又和 Issue 强耦合的模块。

**决定：照此做，包叫 `packages/sessions`（`@vibench/sessions`）。**

### D36 会话包用自己的表（改掉 D30）

**决定：不用现有的 `sessions` 表，`issueId` 的约束不动。** 两个理由：旧模块的定时检查（空闲、额度、恢复）扫整张 `sessions` 表并假设每一行都有 Issue；放开约束在 SQLite 里要重建表，是 live 上风险最高的一类迁移。

议题 2 里先定的「Server 在 `sessions` 上加一列记它属于哪个 Coordinator」随之作废：Coordinator 在自己的表里存会话包给的会话 ID。

### D37 只重写生命周期，适配层和条目结构共用

**决定：Agent 适配层和条目的结构搬进会话包，旧模块改成从包里引用**（只改 import 路径，不改逻辑）。复制一份的话，Claude Code 每次升级要改两处。条目结构共用，Web 现有的会话栏可以直接画 Worker 的会话（PRD「功能与交互」第 7 条）。

### D38 Coordinator 直接 import 会话包

**决定：`packages/coordinator` import `packages/sessions`。** 会话包向宿主只要一个驱动接口（发命令、收事件），Server 用 Dispatcher 网关实现。Coordinator 的宿主接口是三个：数据库连接、通知、时钟。

### D39 三处全机共用的留在 Server

**决定：网关的事件分流（收到事件和 Dispatcher 重连核对时，按会话 ID 判断归新包还是旧模块）、Claude 保护状态、额度，在 Server 里接，不进包。** 旧代码为此开一个小口子。

### D40 会话包第一版的范围

**决定：按 `foundation/03-sessions.md` 的表。** Coordinator 的会话比 Issue 的简单，因为交互都走 MCP：不做 plan mode、harness 自带的提问、权限请求、Reporter、关注、活动、主分支排队、合并、worktree、手动压缩、会话模板、附件。harness 自己触发的压缩不提供操作，但事件要能正常入库。

### D41 业务只通过订阅事件接入会话包

来由：第二步工作量大，可能长期做不了，两套会话模块会一直并存。

**决定：会话包里不出现任何业务的名字。** Coordinator 现在订阅它的事件，Issue 的关注、Reporter 以后也这样接。

## 设计纲领

### D42 Agent 之间的约束是轻量的

来由：议题 4 里我提出每个 Agent 一份凭据，防止 Worker 用 Bash 直接调 Router 的工具。

用户的话：这是过度防御。Agent 有 Bash，理论上可以做任何事，可以绕过 MCP 直接调命令、改数据库。我们对各个 Agent 之间的约束是轻量级的约束，不是绝对严格的限定：绝对隔离很难做到，做到了系统的复杂度也会大幅增加、执行效率大幅降低，这在原型阶段不可容忍。不能过度考虑安全层面的问题，否则只会停滞不前。

**决定：作为设计的纲领。** 靠给 Agent 什么（工具、地址、提示词）来引导它，到此为止；只为「Agent 可能绕过去」而加的机制都不要。

## 议题 4：MCP 端口

我的第一稿：三个 MCP 服务器名和路径；身份只来自每条会话一份的凭据，地址里不带 Coordinator ID，由凭据查到会话、再查登记得到 Coordinator 和角色；角色和地址对不上就拒绝；换掉的会话不能再调；宿主接口加第四个「端口」签发凭据。

用户的话：比设想的复杂得多。MCP 在连接时就对应上这次的 Coordinator：启动 Agent 时给它的地址里就带着 Coordinator 的 ID，所有调用就一定属于这个 Coordinator。不同的 Agent 看到不同的工具，在地址里带上 role 就够了。凭据是过度防御（D42）。

### D43 地址只有两种

```
<Server>/mcp/<Coordinator ID>/router
<Server>/mcp/<Coordinator ID>/worker?role=<role>&name=<name>
```

我建议过 `router`、`leader`、`worker/<名字>` 三种。用户的话：Leader 只是一种特殊的 Worker，这层逻辑下放到内部：通过 name 弄清是哪个 Worker，再按它是 Leader 去派发不同的工具。以后给别的种类（比如 design）分配自己的工具，不用把这层逻辑暴露到 URL 上。

**决定：按用户的两种。** 只有 role 分不出是哪个 Worker（`report`、`ask`、`task_get` 要知道谁在调），所以带 `name`。

我的读法，没有另外确认：`role` 就是 Worker 的种类；`name` 查到的登记和地址里的 `role` 不一致时以登记为准。

### D44 工具列表由服务按地址返回

**决定：Router 一组，Worker 按种类各一组；启动会话时不另传 MCP 工具的清单。** 启动时传的限制只管 harness 的内置工具（议题 5）。

### D45 不加凭据

**决定：不加，也不防 Agent 冒用别的地址。** 「凭据和地址对不上就拒绝」「换掉的会话不能调」「宿主接口的第四个」一并去掉。D34 里「Server 验凭据」那半句作废：Server 只挂路由，另外告诉包自己的地址。宿主接口还是三个。

### D46 调用的规则

**决定：不记连接；所有工具立刻返回（brainstorm-1 的 D11）；Router 的调用在入口处记进 Thread。** 两种 harness 的 MCP 客户端对这种服务、以及服务重启的表现，未核实（A3 第 3 问）。

## 议题 5：驱动

现状：`session.start` 带一个 `role`（`coding`、`side`、`reporter`），每种 role 的工具限制和加载哪些设置写死在 Dispatcher 里（`apps/dispatcher/src/agents/claude/sdk-driver.ts:313` 起）。

### D47 启动参数是通用的，不加新的 role

**决定：`session.start` 加四个可选字段（MCP 服务、内置工具、加不加载项目的说明和设置、关掉 harness 自带的提问和 plan mode），升一次协议版本。** 三套配置由 Coordinator 包给出，会话包原样传，Dispatcher 只翻译。加 `router`、`leader` 这样的 role 等于把 Coordinator 的概念写进 Dispatcher 和会话包，和 D41 相反。

Router 连用户级的设置（`~/.claude/CLAUDE.md`）也不加载：我按默认写的，用户没有另外表态。

### D48 Agent 和 Model

用户的话：创建一个新的 Worker 会话时就可以指定 provider，这样和 Router 对话时可以直接告诉它哪一类工作用什么 provider 和 model。默认值：Router 的 Model 是 Sonnet，Worker（包括 Leader）的是 Opus。

**决定：照此。第一期 Router 和 leader role 的 Worker 只用 Claude，其余 Worker 两种 Agent 都可以。** Codex 上拿掉内置工具、不读 AGENTS.md 的做法未核实（A3 第 5 问）。

带到后面：用户对 Router 说的「哪类工作用哪个」记在哪、怎么传到创建 Worker 的那一步，在议题 7 和议题 9 定。

### D49 leader role 的 Bash 不加命令白名单

**决定：不加（D42）。** Reporter 那套 git 命令的白名单不搬过来。

### D50 写法：Leader 是 Worker 下的一个 role

用户的话：描述 Leader 和 Worker 时，要把 Leader 当成 Worker 下的一个 role，不要写成平级的概念，否则不符合一直强调的「Leader 是一种 Worker」。表格里写成「Worker（leader role）」和「Worker」两行。

**决定：以后的文档都这样写。** 用户现在用 role 称呼 brainstorm-2 里的「种类」（地址里也是 `role=`）；两个词统一成哪个，在议题 7 定。

## 议题 6：工作区

我的第一稿：一个 Coordinator 一个工作区，Worker 都在这个目录里运行，不开 worktree。

### D51 不接 Issue 的主分支排队（定了 brainstorm-1 的 D9）

**决定：第一期不接。** Coordinator 不持有目录、不排队、不挡 Issue。同一个目录里 Issue 和 Coordinator 可以同时改代码，系统不拦，由用户错开，记成有意的简化。D9 原来建议的「Coordinator 整体算一个持有者」不做：要改旧模块的持有和排队逻辑，也和 PRD「第一期和 Issue 互不相干」相反。

### D52 不对 Worker 的目录做假设

用户的话：必须不做任何假设。每个 Worker 可能都在不同的目录：主目录、某个 worktree、它自己开的 worktree、被指定去的 worktree。这些都是编排一个大任务时会发生的事，理应允许 Router 自由地编排、组合。所以创建 Worker 的会话要指定目录。Router 以后要有管理 worktree 的工具（创建、列出、知道可以去哪个里面做事），放在整体支持 worktree 的时候做。

第一版不单独抽象 worktree，但也不是「专门让它们共用一个目录」：Worker 在哪个目录工作是工作中决定的，它有 Bash，可以自己开 worktree。Router 想让某个 Worker 做一件可能和别的 Worker 冲突的事，就告诉它「另一个 Worker 在主目录工作，建议你开一个 worktree」，它自己能完成。

**决定：Coordinator 只有一个默认目录；创建 Worker 时指定目录，不指定用默认的；worktree 第一版没有工具、没有数据。**

我按默认写的，用户没有另外表态：一个 Coordinator 的会话都在同一台设备上。

### D53 什么时候才把一件事做成功能

用户的话：什么时候需要考虑 worktree？本质上是希望把这个过程结构化，让用户能感知到、在界面上看得清，这才是把它抽象出来、提供工具的意义。不管一开始做得多简单，Agent 自身都具备完整的能力：它有命令行，能理解意图，能自主判断。

**决定：作为设计的纲领，和 D42 并列。** Agent 自己会做的事不为它建抽象；要让用户看得见、要有结构的数据时，才做成工具和功能。

### D54 「各自动哪些地方」只写在 Task 的说明里

**决定：不做成字段。** Worker 提交时限定路径，写进 Worker 的提示词。

## 议题 7：Coordinator、Worker 和会话

### D55 三样东西，三处存放

**决定：按 `foundation/07-coordinator-worker.md` 的表。** Coordinator 上有一个「宿主的标记」，是包不解读的字符串，Vibench 放项目 ID；以后接 Issue 也放这一类地方。

### D56 用词统一成 role

来由：用户用 role 称呼 brainstorm-2 的「种类」，而协议里 `session.start` 已有 `role`（`coding`、`side`、`reporter`）。用户要求想清两者本源上的差异再起名。

| | `session.start` 的 role | Worker 的 role |
|---|---|---|
| 回答的问题 | 这个进程被允许做什么 | 这个 Worker 在分工里干哪类活 |
| 具体决定 | 权限：全部、只读、只读加命令行 | 方法、要交什么、有哪组工具 |
| 本质 | 一档权限预设 | 一个职能 |

名不副实的是协议那边。D47 之后会话包里没有 `role` 字段，两者只在旧协议里并存。比过的别的名字：kind（到处都是，没有辨识度）、position（英文容易读成位置）、specialty（leader 不是专长）。

**决定：用 role，「种类」不再用。** 取值 `leader`、`design`、`plan`、`execute`、`review`、`verify`，普通的 Worker 不带。三条约定：代码里写 `WorkerRole`，不单写 `Role`；文档里直接写 role，不译；旧协议的 `role` 在文档里称作「权限预设」，随旧模块一起退役。

### D57 各 role 的默认 Agent/Model/Effort 记在 Coordinator 上

**决定：用户告诉 Router 哪类工作用哪个，Router 调一个工具改这份默认。** 创建 Worker 时不指定就用它，指定了就覆盖，结果存成 Worker 的快照。没人改过时用 D48 的默认。

### D58 Worker 只存活跃或归档（现算的 state 见 D87）

**决定：别的状态显示时现算**，从会话的状态、没回答的提问、最近一次回合结束 Router 处理了没有。

### D59 先后用过的会话不另起名字

**决定：「代」「执行体」都不用**，直接说「Worker 的第几条会话」「Router 的第几条会话」。

### D60 结束和重新打开（定了 PRD 第 16 条的第 9 项）

我的第一稿：只由用户结束；停掉所有会话，Worker 全部归档；第一版不做重新打开。

用户的话：第一版要做重新打开。这是检查这套数据和实际执行逻辑、验证它合理和可复现，包括做测试和 mockup 的最好方式。能重新打开，才意味着可以基于一份数据还原到某个状态，从而设计一些运行中的场景来测试。一句话：重新打开意味着可以幂等复现，可以通过 dump 再 load 来实现 durability。

**决定：**

- 结束：停掉所有会话的进程，不再接收输入，别的数据不改。不归档 Worker，否则还原不回「结束时谁在活跃」。
- 重新打开：只把状态改回进行中。会话按需回来：能恢复的恢复（和空闲释放后的恢复同一个机制）；恢复不了的换一条新会话，从 Thread 和面板拼简报（换会话时本来就要有）。
- 不另外通知 Router。我建议过重新打开时送一条条目，写明结束时哪些 Worker 正在工作。用户的理由：Thread 保留了完整的过程；Router 恢复后照常收到 Worker 的返回；Leader 维护的状态都在面板的数据里，一起恢复。回合被停掉这件事本来也会按平常的规则记在 Thread 上。
- **硬要求：Coordinator 的全部状态都在数据里。** 检验：dump，load，重新打开，能接着走。建议放进第一期的验收标准。

## 议题 8：Thread 条目

骨架来自 brainstorm-2 第 3.3 节（D21）。这里只定存下来的数据，送给 Router 时的信封格式放在议题 11。

### D61 Thread 只追加

**决定：条目写入后内容不改，只有送达情况在写入后补上。** 它是重新打开和 dump、load 的依据。

### D62 和 brainstorm-2 第 3.3 节不同的四处

**决定：**

- `worker.turn_end` 存最后一条回复的全文，不只存开头和 ID。Thread 自己就是完整的，界面上「看全文」和重新打开不用再到会话包里查；这段文字存两份。
- `marker` 并进 `system.event`。要不要送给 Router 由 `expects` 定，界面上画成什么样由事件的类型定。
- 来源写 `system`，不写 `server`：包不该知道自己跑在 Server 里。
- `@名字` 的消息用同一种 `user.message`，加 `to` 字段。对 Router 是参考档。

### D63 每个对象一个短 ID

来由：用户让我看 DeepSeek 文章的 3.3 节（上下文组织：Inline、Spill、链式召回），看有什么可以参考。文章里的 Thread 指外部的群聊或持续产生消息的来源，和我们的不同；它的 Trigger 对应我们的条目，Worker Session 对应 Worker。链式召回的前提是「为各类对象赋予唯一 ID，注入时内联紧密关联对象的 ID，使这些对象在底层构成一张引用图」。

**决定：条目 `#129`、Task `T3`、提议 `P7`、提问 `Q4`、决定 `D12`、Blocker `B2`、文件 `F5`，Worker 用名字。** 每种在一个 Coordinator 里各自从 1 数。ID 是给模型读写的，所以要短；看前缀就知道是什么。

### D64 条目带 `links`，不只引用一条

**决定：我上一稿的 `ref`（只能指向另一条条目）改成 `links`，放这条条目关联的所有对象的 ID。** `worker.turn_end` 带上引起这个回合的那条条目（文章里的「所回复的消息」），Thread 上的因果因此是连着的：用户的话引出 Router 的调用，调用引出 Worker 的回合结束，再引出 Router 的处理。它支撑 PRD 验收标准第 4 条「看得出 Router 把它给了谁」。别的对象照同一条规则，在议题 9、10 各自写。

### D65 存全文，送开头和 ID（「只送开头」被 D72 改掉）

**决定：送给 Router 的只有开头和 `links` 里的 ID，全文用工具另取；用户的话例外，原样送。任何一次读取的返回也照此**，所以 Router 可以顺着 ID 一跳一跳找回上下文。

文章里没用的：外部信道的过滤和路由；把前后相邻的消息一起内联（Router 是 Thread 唯一的读者，相邻的条目它本来就按顺序收到）。

留到排工具时：ID 带前缀之后，读取可以收成一个工具 `read(ID)`，传 `T3` 读任务、传 `#129` 读条目、传名字读 Worker。

## 议题 9：Task

### D66 术语用英文

用户的话：讨论术语时尽可能用英文，Task 的状态、「提议」都该用英文原文，后面可以补中文，但优先用原文，否则很难把系统的概念讨论清楚。

**决定：写进了 `AGENTS.md`；定下来的术语在 `foundation/00-terms.md`，前八份文档已照着改。** 从这里往下本文也用英文术语。

### D67 Task 的 `status`（谁来改被 D82 改掉）

**决定：`todo`、`doing`、`submitted`、`done`、`dropped`。** 系统按事实改两处：Router 把 Task 交给了一个 Worker 改成 `doing`；它的 Worker 调 `report` 说做完改成 `submitted`。`done`、`dropped` 只由 Leader 改，Leader 也可以把 `submitted` 退回 `doing`。没有 `blocked`，卡住用 Blocker 关联到 Task。`submitted` 和 Issue 那边的 submission 撞名，不在同一层，接受。

### D68 去掉 Proposal（改掉 brainstorm-2 的 D16 第 2、4 点）

我的稿子：Proposal 有若干 item，每个 item 是一个 action（`spawn`、`send`、`archive`），带条件 `after` 和五个 `status`（`pending`、`executed`、`held`、`rejected`、`withdrawn`）。

用户的话：Proposal 既然是建议，最多就是文本上的描述和说明，怎么还有 status，那它就成了和 Task 类似的东西。多一个抽象层级，就多一个可能出问题的点。必须用奥卡姆剃刀和第一性原理想清设计它的目的。

它的三个目的，逐条看都不需要它：

| 目的 | 不要 Proposal 怎么做 |
|---|---|
| Router 不转述任务内容 | Task 已经解决：说明写在 Task 上，Router 按 ID 交给 Worker |
| Router 不回头问 Leader 就能往下走 | Task 本来有依赖。`after` 是把同一件事在第二个对象上又记一遍 |
| 用户看得见安排执行到哪了 | Tasks Panel 的 `status` 已经显示 |

**决定：没有 Proposal 这个对象。** Leader 交给 Router 的只有两样：用工具写进 Task 的数据，和它 turn end 时的回复。Leader 的回复和任何 Worker 的一样，作为一条 `worker.turn_end` entry 到 Router；没有 `propose` 工具，没有 `P7` 这种 ID。

### D69 `depends_on` 和 ready（怎么告诉 Router 被 D82 改掉）

**决定：依赖字段叫 `depends_on`。`todo` 的 Task 的依赖全部 `submitted` 或 `done` 时是 ready，由系统现算，随那条 `worker.turn_end` entry 告诉 Router；开不开由 Router 定。**

### D70 Leader 的 turn end 回复

用户的话：为了不让 Router 再去查 Task list，Leader 交给 Router 的话要尽可能完整：先逐条总结这一回合对 Task 的改动（新增了哪些、改了哪些的什么），再写希望下一步做什么。

**决定：Leader 的回复全文送给 Router，固定写这两段。**

带到议题 13：Router 换 session 后，Leader 的安排里不属于依赖关系的部分（「先别开 T5，等用户确认」）只在它那段话里。用户的话：这看做简报的能力，简报要保留 Leader 发给 Router 的这些重要信息。

### D71 Leader 不指定 Worker

我建议过 Leader 可以在 Task 上预先指定一个已有的 Worker（比如把 review 的问题交回原来的 Worker）。

用户的话：这样 Leader 就承担了一部分 Router 的职责。Leader 可以知道有哪些 Worker、谁在做哪个 Task，但它只关注整体的工作进程，不关注具体让谁做，那是 Router 的事。Router 这边的噪音已经尽量减少，它比 Leader 更能准确判断哪个 Task 该交给哪个 Worker，或者新开一个。

**决定：不做。** Task 的 `worker` 只由系统在 Router 交出去时填。

### D72 别的 Worker 的回复送多少（改掉 D65 的「只送开头」）

来由：用户要单独讨论只送开头的利弊：Router 大概率要再调工具读全文。

| | 只送开头 |
|---|---|
| 好处 | Router 的 context 涨得慢；细节本来不是给它看的，转给用户或 Leader 时按 ID 转 |
| 坏处 | 开头往往是最没信息的一句，要确认的事多在结尾；看不出是不是在问什么，就得再调一次工具，这一步多半比省下的字贵；最坏是没读就按不全的信息定了去向 |

粗算（推测）：一次回复 800 token，10 个 Worker 各 5 个回合是 4 万 token，Router 装得下。

**决定：**

- 默认全文送，超过上限才截断。上限定得宽（比如 2,000 字），按实测调。
- 截断的方式（用户定的）：优先保留末尾，开头少留一点，中间省略并告知省略了多少字。
- Worker 用 `report` 交的汇报始终全文送。
- **Router 端不存在获取完整回复的工具**（用户定的），从根源上保证它不读超长消息的全文。内容确实很长、已给的信息不足以判断下一步时，Router 咨询 Leader，由 Leader 读全文并做决议。

D65 里「全文用工具另取」因此只对 Leader 成立；Router 的读取返回的也是截断过的内容。

## 议题 10：component

我的第一稿：六块 Panel（Status、Tasks、Decisions、Blockers、Questions、Files），Decisions 和 Blockers 由 Leader 写，Question 有自己的 ID 和 `status`，File 存内容的快照。

### D73 叫 component，不叫 Panel

用户的话：最开始用的术语是组件，希望叫 component。它是更底层的抽象，强调的是 Coordinator 运作过程中数据层面的组件；panel 是偏 UI 的术语，留到设计 UI 时用：每个 component 怎样有它自己的 panel 去展示。

**决定：数据层面叫 component。** brainstorm-1 的 D10 里我建议过代码里不叫 component（和 React 的组件撞名），作废。

### D74 Decisions 和 Blockers 由 Router 写

用户的话：Decisions 主要记用户做出的决议，以及 Agent 在 Autopilot 下自主做出的决议。它应该由 Router 写，不能让 Leader 写：Leader 会把自己做的各种设计、工作安排都当成 Decision。用户回答时，Router 判断这是不是做出了一个决议，是就记下；Autopilot 下 Router 需要决议时，问了某一个 session 得到结果后自己写入。这个控制一定要在 Router 这边。Blocker 同理：Router 是所有信息交换的地方，它知道什么被挡住了。

**决定：照此。** 这改掉了 brainstorm-2 的两处：「记录」一类的工具全部移给 Leader（第 2.3 节），现在 Leader 只写 Tasks（和待定的 Status）；D19 的「Leader 代答并记一条决定」，现在 Decision 由 Router 记。

字段：Decision 是选了什么、为什么、谁定的、`links`；Blocker 是标题、影响、现在怎样、`status`（`open`、`resolved`）、`links`。「试过什么」去掉：Router 没有项目上下文，写不出来。我建议过的「回答过的 Question 自动算一条 Decision」作废：是不是决议由 Router 判断。

### D75 Question 不是 component，Worker 没有 `ask`（改掉 brainstorm-1 的 D5）

用户的话：不需要 Question 这个组件。唯一有 Question 的地方是 Router 向用户提问：它收到某个 Worker 的消息，这条消息需要用户回应，Router 就把它组织成一个可以点击操作的 Question，带选项。它包含在 Thread 里，是其中的一个条目。

**决定：**

- Worker 需要用户回应时把问题写在回复里，turn end；Router 调 `ask_user`；用户的回答作为 `user.answer` 先到 Router；Router 判断要不要记 Decision，再把回答发给那个 Worker。
- 回答不再绕过 Router 直接回到提问者。每个问题多两个 Router 回合，换来 Router 始终是唯一的序点。
- Question 就是那条 `router.call` entry，没有自己的 ID、`kind` 和 `status`。回答没回答现算：有没有 `user.answer` 的 `links` 指向它。
- **Question 记它是从哪个 Worker 来的**（用户补的）：界面上点进那个 Worker 的 session，能渲染和 Router 界面里相同的答题卡。

### D76 Files 改叫 Artifacts，第一版不做

用户的话：叫 artifacts（产物），放 Worker 工作中产生的、需要用户浏览和查询的东西：调研报告、计划、设计的 HTML 图。后期再考虑，第一版不做，会有点复杂。

**决定：照此。** `share_file` 工具、`F5` 这种 ID、host 的「读文件」接口都不需要，host interface 还是三个。

### D77 component 都在同一块里

**决定：包里的三块改成控制层（Thread、送达、agent loop）、工作层（Worker 的登记和生命周期、role）、Components（Status、Tasks、Decisions、Blockers 的数据）。** Task 从工作层挪进 Components。控制层和工作层都依赖它。

### D78 第一版 component 对用户只读（定了 PRD 第 16 条的第 7 项）

**决定：只读。** 要改就告诉 Router。

### D79 Status：写的三个字段加现算的全貌，由 Router 写

用户的话：以前 coordinator skill 工作时会写一个 `status.md`，让我看几份再想怎么设计。对它的定义：无论对 Router 还是 Leader，它都是第一个去查看的内容；要恢复工作或重新搞清现状，它是参考的第一份数据；通过它就能知道整体的全貌。

我看了 `tmp/` 下全部 status.md 的章节标题，细读了 6 份（`2026-11-20-turn-reports`、`2026-11-24-issue-header-nav`、`public-access`、`2026-11-13-release-install` 的交接、`2026-11-16-ki-batch`、`2026-11-13-ki93`）。里面的内容和现在的去处：

| status.md 里的 | 现在在哪 |
|---|---|
| 任务表（每一份都有，在最上面） | Tasks，加 Worker 的登记 |
| 日志（每一份都有） | Thread |
| 用户的决定，含「验证用 sonnet」这类约定 | Decisions |
| 归协调者的待办 | Tasks：Router 没有执行工具，收尾的事也交给 Worker |
| 要问用户的 | Question，Router 当时就问 |
| 交接里的「在等谁」 | `doing` 的 Task 和没回答的 Question，现算 |
| 交接里的「做到哪个阶段、它回来后做什么、之后的阶段」 | 没有地方放，这就是 Status 要写的部分 |

**决定：**

- Status 是一次读取，两部分：写的 `goal`、`summary`、`next`；现算的 Tasks、`active` 的 Worker、没回答的 Question、`open` 的 Flag、最近几条 Decision、最近若干条 entry。
- 同一份东西用在三处：Router 和 Leader 用工具读（brainstorm-1 的 `overview`）；新 session 的第一条输入以它开头（简报的第一段）；界面上是它的 Panel。
- **由 Router 写，Leader 不写**（我建议过 Leader 写）。用户的理由：Leader 很可能只在一开始被 Router 咨询安排和拆分，之后 Worker 不断给 Router 返回结果、Router 和用户对话，很长时间不会再找 Leader，只让 Leader 写就会落后。常规的启动里，Leader 交回 Task 和建议之后，Router 就该写一次 Status。对 Status 的读写也因此留在 Thread 里。
- 不存「现在在等谁」；「审阅基线」这类项目里的指针不做成字段。

### D80 Blocker 换成 Flag

来由：我建议「要告诉用户的」不单独攒一个列表，由界面解决。

用户的话：「要告诉用户的」大部分属于自主做的 Decision 或者 Blocker。可以把 Blocker 放开一点：不仅记当前的瓶颈，还记运行过程中产生的注意事项。「要告诉用户的事」本质上包含了 Blocker 的定义，是一个更大的概念。想一想是否把 Blocker 换成能兼容这两件事的组件，重新设计命名和结构。

把自主做的决定划给 Decisions 之后，status.md 里剩下的几种：瓶颈、没验的和延后的、范围外的发现、风险和限制、环境里的异常。共同点：Router 认为用户迟早要知道，又不该埋在 Thread 里。

名字比过三个：Flag（含义就是提请注意）、Concern（带担忧的意思，中性的告知可能不记）、Notice（和推送的 `PushNotice` 撞名）。

**决定：**

- 叫 Flag，component 叫 Flags，ID `F3`。Flagged 留给界面上 Panel 的标题。
- 字段：标题、影响、`blocking`（是不是正挡着工作）、现在怎样、`status`（`open`、`closed`）、`links`。只用 `blocking` 一个开关区分瓶颈和注意事项，不分更多的种类。
- Router 写，Router 关。
- 要用户做决定的事不进 Flag，走 Question。

数据模型到此结束。写的人：Leader 只写 Tasks；Router 写 Status、Decisions、Flags。（Task 的 `status` 后来也归 Router，见 D82。）

## 议题 11：主循环

### D81 送达的规则

**决定：**

- Router 空闲且有 `reply` 或 `act` 的 entry 没送，就立刻送一个 batch，带上所有没送的（含 `info`）。
- 不加人为的等待（brainstorm-1 第 6.5 节写过等 5 到 10 秒）：Router 在忙时 entry 本来就在攒，合批是自然发生的。
- 不打断 Router 正在进行的 turn，用户的话也一样。
- batch 带送出的时间，每条 entry 带发生的时间（用户补的：Router 有一轮工作时间较长时，下一个 batch 到来，它能知道每条消息大致什么时候到的）。
- batch 的标签带随机后缀。brainstorm-2 第 3.5 节的理由是防 Worker 冒充用户，按 D42 不成立；保留它是为了不让 Worker 回复里长得像标签的文字被读成 entry 的边界。
- batch 加条数上限，定得大，只是防御性编程。

DeepSeek 文章 2.1、4.1 节对照过：批处理和「所有工具立刻返回」与我们一致。文章里新输入在「当前推理步结束后」处理，我们用 harness 只能等整个 turn 结束；换成自己写的 agent loop 之后可以做到。

### D82 Task 的 `status` 由 Router 改，Worker 没有 `report`（改掉 D67 的一部分）

来由：我写「Worker turn end 时工作层改 Task 的 status」，用户问工作层是不是指 Router 自己：Router 知道 Worker 这个 turn 结束，判断 Task 是不是做完了，再去改 Task。

我原来的意思：工作层是包里的程序；Worker 调 `report` 说做完，程序直接改成 `submitted`。`report` 是从 brainstorm-1 带下来的，这一轮没重新审过。它和 turn end 的回复重复，又靠 Worker 记得调。

| | A. Worker 调 `report`，程序改 | B. Router 读回复，自己改 |
|---|---|---|
| 谁判断「交了」 | Worker 自己 | Router |
| 出错的方式 | 忘了调，或和回复不一致 | Router 读错回复 |

**决定：B。**

- Leader 写 Task 的内容（标题、说明、role、`depends_on`、新增、`dropped`）；Router 写进展（`submitted`、`done`、给用户看的一句现状）；`doing` 仍由程序在 Router 交出 Task 时改。
- `done` 的意思是有人认可了：review 通过、Leader 说算做完、用户说可以。Router 只记下结论。
- ready 在 Router 改 `status` 的那次工具返回里告诉它（改掉 D69 里「随 `worker.turn_end` entry 告诉」）。

### D83 普通的 Worker 第一版不连 Coordinator 的 MCP

**决定：它的输入是 Task，输出是 turn end 的回复，没有任何 Coordinator 的工具；`worker.note` 这种 entry 去掉。** 只有 Router 和 leader role 的 Worker 连 MCP。Codex 上 MCP 配置没核实的问题，对普通 Worker 不存在了。brainstorm-1 第 6.3 节 Worker 的五个工具（`task_get`、`report`、`ask`、`share_file`、`note`）第一版都没有。

## 议题 12：直通（`@名字`）

提问和回答不再直通（D75），只剩用户直接对 Worker 说话这一件事，不单独成文，并进 `foundation/11-main-loop.md`。

### D84 `@名字` 的走法

**决定：**

- 在 Router 的输入框里写 `@名字`，和打开那个 Worker 的 session 直接说，是同一件事。程序把话原样送进那个 Worker 的 session。
- Thread 上记一条 `user.message`，`to` 是那个 Worker，`expects` 是 `info`。
- Worker 的回复照常作为 `worker.turn_end`（`act`）叫醒 Router，不做例外。另一种做法是标成 `info` 不叫醒：用户和 Worker 来回讨论时 Router 不用每轮白跑一个 turn，但讨论完用户走了、此后没有别的事发生的话，没有东西叫醒 Router，Task 停在 `doing`。选 `act` 也因为它就是 brainstorm-2 的 D17。连续的处理说明在界面上怎么折起来，留给界面设计。

## 议题 13：换 session 和简报、时钟、故障

### D85 简报

**决定：简报是一条新 session 的第一条输入，由程序从数据拼。**

- 给 Router：Status，加 Thread 最近若干条 entry 的原样内容，更早的每条一行。**用户的话和 Leader 的回复不管多早都留全文**，超出预算时才从最早的压起。这对应用户在 D70 说的：简报要保留 Leader 发给 Router 的重要信息。
- 给 leader role 的 Worker：Status、全部 Task（含说明）、Decisions、`open` 的 Flag、它前任的回复。
- 给普通的 Worker：它的 Task，加它上一条回复。

### D86 什么时候换，谁来换

**决定：**

- Router 和 leader role 的 Worker：context 占用过阈值且正空闲、出错恢复不了、用户手动。程序自动换，不问 Agent。
- 普通的 Worker 不主动换，context 满了由 harness 自己压缩：它的成果在代码仓库里。只在 session 坏了、恢复不了时换。
- **Leader 换 session 不做交接**（改掉 brainstorm-2 第 2.3 节的四步交接）。那时 Leader 要维护四个 component；现在它只写 Task 的内容，说过的话又都全文存在 Thread 上。损失的是旧 Leader 读项目得到的理解。正好用它检验 brainstorm-2 的那条检查：任意时刻换掉 Leader，新的从简报接得上；接不上再加交接。

### D87 提醒做，停滞信号不做，但停滞要标在 Worker 上

用户的话：可以接受第一版不做停滞提醒的信号，但停滞的状态要反映在这个 Worker 的数据上，这样 UI 上能清楚地展示：用户看到面板上正在进行的 Worker，就知道哪一个是停滞、在等回复的。

**决定：**

- 提醒：Router 用工具写明多久之后叫它，到点程序写一条 `system.event`（`act`）。存在数据里。
- Worker 的 state 现算：`working`、`waiting_user`、`waiting_router`、`idle`、`error`，各带进入的时间。在 `working` 或两种 waiting 里超过阈值就标 `stalled`。
- 第一版 `stalled` 只用来显示，Router 读 Status 时也看得到，但不为它单独叫醒 Router。只做提醒的后果：一个 Worker 卡死在一个 turn 里时，没有东西叫醒 Router，除非它事先留过提醒，或者用户看到了。

### D88 故障

- Worker：会话包自己恢复，恢复了记 `info`，恢复不了记 `act`。
- Router：batch 送进去没得到 `router.turn_end` 就算没送达。重送一次，再换一条新 session 带简报重来，还不行就停下告诉用户。**这三步我按建议写了，用户没有另外表态。**
- 进程空闲够久会被释放，下一条输入到时恢复，是会话包已有的行为。

## 收尾

### D89 删掉旧的 PRD，下一次从头写

来由：我一路记着「对 PRD 的改动」，打算 brainstorm-3 结束时照着改 `plan.md`；改动涉及 Proposal、role、component、Question、reopen，大半个 PRD 都要动。

用户的决定：把现有的 `plan.md` 删了，下一个 brainstorm 基于 `foundation/` 从头写。

**决定：`plan.md` 已删**，旧稿在 git 历史里（`7ec1ecfc` 的 `kb/docs/coordinator/plan.md`）。下一次是 brainstorm-4。

另外，文档的字数用户改了要求：不用刻意保证 300 字，review 一下哪里过于复杂，稍微精简就可以。各份正文现在在 290 到 600 字之间。

### D90 Flag 的 `blocking` 是单独的布尔字段（用户 review 时提的）

用户的话：Flag 的 status 应该只有 `open`、`closed`；它是不是阻塞了当前工作的 blocker，应该用一个专门的字段标注，`type` 或者 is blocking。

设计本来就是两个字段，是术语表把它们写在了同一行，已拆开。

**决定：用布尔值 `blocking`，不用 `type`。** 一条 Flag 会变（注意事项后来挡住了工作，或者瓶颈不挡了但还没关），开关可以来回切；`type` 会引着 Router 分更多的类。名字不带 `is_`，和现有的表一致（`turnActive`、`writesCode`）。

### D91 driver 拆成 Composer 和 SessionRunner（用户 review 时提的）

用户的话：`05-driver` 里的 Driver 换成 Composer 这个名词会不会更好。

查到的：「driver」在文档里指着两个不同的东西，而 Dispatcher 里已经有 Driver（`apps/dispatcher/src/agents/claude/sdk-driver.ts`、`agents/codex/driver.ts`），指驱动一个 harness 的那一层；`packages/prompts` 里已经有 `composeLaunch`、`composePrompt` 这一类函数。

| | 是什么 | 改叫 |
|---|---|---|
| A | 把启动一条 session 要带的东西拼出来（原 `05-driver.md` 的全部内容） | Composer |
| B | 会话包向 host 要的接口：发命令、收事件 | SessionRunner |

**决定：**

- Composer 是 Coordinator 包里的一块，管所有由程序送进 session 的东西：启动参数、第一条输入（Task 的说明加 role 的方法，或简报）、每个 batch。它取数据，调 `@vibench/prompts` 的函数；文字的规则仍在那个包里。包里因此是四块：控制层、工作层、Composer、Components。
- B 叫 SessionRunner。我先建议的是 transport，用户认为它像网络传输层面的概念。比过的名字：SessionRunner（真正把 session 跑起来的那一方，和 CI 的 runner 同义，正是 Dispatcher 的位置）、SessionBackend（太泛）、SessionTransport（仍是传输层的说法）、SessionExecutor（和 brainstorm-2 的「执行体」容易串）。选 SessionRunner：名字描述角色，不描述实现，移到别的系统、在本进程里直接起 Agent 时也说得通。什么时候启动、恢复、重试由会话包决定，它只执行。
- `05-driver.md` 改名 `05-composer.md`。

## 给新 PRD 的输入

旧 PRD 和 foundation 不一致的地方。新 PRD 从头写，这份清单用来核对有没有漏：

- 概念表里的「提议」、Thread 上的「Leader 的提议」卡片、验收标准里的提议：没有 Proposal（D68）。
- 「种类」叫 role（D56）。
- 面板分成 component 和 Panel 两层说法。component 是四个：Status、Tasks、Decisions、Flags；Blocker 并进了 Flag；除 Task 的内容外都由 Router 写（D73、D74、D79、D80、D82）。
- 没有提问面板和文件面板：Question 是 Thread 上的 entry，只由 Router 提，回答先到 Router；Artifacts 第一版不做（D75、D76）。
- 普通的 Worker 没有 Coordinator 的工具（D83）。
- Worker 的 state 和 `stalled`（D87）；停滞信号和复盘仍是第二步。
- 旧 PRD「功能与交互」第 16 条里已定的：第 7 项 component 对用户只读（D78）；第 8 项目录和 Issue 排队（D51、D52）；第 9 项 end 和 reopen（D60）。
- 验收标准加一条：dump、load、reopen 能接着走（D60）。
- 换 Leader 不做交接；简报的组成（D85、D86）。
