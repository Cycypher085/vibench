---
created: 2026-11-30
updated: 2026-12-15
tags:
  - coordinator
  - brainstorm
---

# brainstorm-9：消化两份反思笔记

状态：**已结束（2026-11-30）。** 两份笔记的 25 个条目都过完了，决定是 D185 到 D208。结论在末尾「这一轮的结论」；已写回 `foundation/`、`prd.md`、`ui/`；备选的想法在 `alternatives.md`；两份笔记移进了 `archive/`，各自标了消化结果。画布没有动，要补画的在 `ui/README.md`「还没画的」。

## 用户提的

两份笔记是近期结合别的资料和个人想法整理出的反思：`2026-11-29-architecture-refinements.md`、`research-antigravity-swarm.md`。这次要把它们彻底消化完，再归档。

每一条的处理结果是三种之一：

1. **融入**：采纳，写进现有的设计文档。
2. **备选**：现在不采纳，但值得留着的 alternative。另有一份专门的文档记录，供以后对比或改主意时参考。
3. **否定**：留在原文档里，标成已否决。

最终的产出是三部分：改过的既有文档；一份记录备选想法的新文档；一个 archive 目录，放消化过的调研文档，里面写清哪些采纳了、哪些否定了。

做法：一条一条讨论。先讲清这个想法和改动是什么、背后的逻辑，再判断它对不对，逐条确认。

## 议程

`architecture-refinements` 是 `antigravity` 那份的基线，先消化它。它第 3 节的三组反对意见和 4.2 的两项实测并到对应的条目里。

| # | 条目 | 出处 | 结果 |
|---|---|---|---|
| 1 | Offload 原则 | refinements 1 | 融入（D185） |
| 2 | 概念层统一，程序层做透明优化 | refinements 1 | 融入（D186） |
| 3 | Router 双模式 `isolated` / `in-project` | 2.1 | 融入（D187） |
| 4 | `leader` role 去特殊化 | 2.2a | 融入（D188），role 改名 `advisor` |
| 5 | Tasks 写入权：Router 可写，Worker 按能力开关 | 2.2b | 融入（D189、D190） |
| 6 | Worker 改 Task 自动记进 Thread（`info`） | 2.2c | 部分融入（D191）：记进 Thread 给界面看；不送给 Router，原文的「取代手写清单」否定 |
| 7 | 普通 Worker 只读共享信息板 | 2.3 | 融入（D192） |
| 8 | `notify_router` 回合中早报 | 2.3、3.2 | 融入（D193），用途收窄成知会，`info`；带开关（D194） |
| 9 | 回合中三档下行控制 | 2.4、3.2 | 部分融入（D195）：第 1 档采纳，第 2 档（MCP 捎带）否定，第 3 档（打断并发送）备选 |
| 10 | 延续 D72：不给 Router 读全文的工具 | 2.5 | 融入（D196），原文的理由 1 不采纳 |
| 11 | `stalled`：`working` 改看静默时长 | antigravity 建议 1 | 融入（D197），「检测失败循环」备选（二期） |
| 12 | `stalled`：`waiting_user` 解耦 | 建议 1 | 融入（D198），改成 Question 上的时钟；用户要的再通知保留 |
| 13 | Coordinator 级全局静默看门狗 | 建议 1 | 融入（D199） |
| 14 | Public Brief：`scope` / `do_not_touch` | 建议 2 | 部分融入（D200）：字段否定，三件事写进 `charter`（原 Purpose）；团队摘要采纳 |
| 15 | `forward_entry` 零拷贝转发 | 建议 3 | 备选，和 16 合成一件事（D201） |
| 16 | `verify ↔ execute` 受控配对直通 | 建议 3 | 备选，和 15 合成一件事（D201） |
| 17 | 跨模型 verifier 规范，验证的证据关联交付版本 | 建议 4 | 融入（D202） |
| 18 | 运行中热切 Model / Agent | 建议 4 | 备选（D203） |
| 19 | worktree：「归档前已 land」硬契约和接入节奏 | 建议 5.1 | 备选（D204）；其中「turn end 附 git 事实」融入第一版 |
| 20 | 直聊 `@name` 防 Router 抢话 | 建议 5.2 | 基本否定（D205）：Worker 的回复照常叫醒 Router；只定了被打断的回合不叫醒 |
| 21 | Sharded Group、`forkFromSessionId` | 建议 5.2 | Worker group 备选；分叉否定；用户另提「接续一个已有的 Worker」备选（D206） |
| 22 | UI 三项 | 三 | 跟随、列表显示正在做什么、模型标记融入（D207）；过滤 Thread 备选；快捷键否定 |
| 23 | 快路径 / 长路径的提示词惯例 | 四 | 否定（D208） |
| 24 | 产品坐标 | 一 | 否定，不记录（D208） |
| 25 | 刻意不采纳的四项 | 五 | 四项都确认不采纳（D208） |

## 条目 1：Offload 原则

### D185 重大决策交给有界的 Worker session，Router 自己靠简报换 session

来由：`architecture-refinements` 第 1 节的原则 1。它回应 `research-automations-and-fleet.md` 第 2 节的批评（懂代码的强模型没有手，有手的轻模型看不见代码）：那份笔记的方向是让 Router 更强、看得更多，这条原则的立场相反，分工是有意的。

**决定：采纳，作为第三条设计纲领，和 D42、D53 并列。**

- Router 的职责是汇聚消息、把握全局、执行调度。重大决策交给上下文干净的 Worker session，或者问用户。
- 依据不是 Router 能力弱，而是任何超长生命周期的 session 到对话后期都不能保证还做得对重大决策。
- 分工的依据因此从「看不看得见项目」变成「session 活多久」。常驻的 Leader 自己也成了长 session（条目 4 的来由）；Router 看得见项目不再违反分工（条目 3 的前提）。
- 它部分回到 brainstorm-1 的 Subagent（为一个决定开的一次性会话），但不建新概念，用普通的 Worker 实现（D53）。

我提的补充，用户同意的：

1. **原则对 Router 自己也成立。** 路由和调度也是决策，长对话后期同样退化。要成对写：重决策交出去，Router 自己定期靠简报换 session。
2. **「短生命周期」读成「有界」，不是「一次性」。** 生命周期跟着一个问题或一个阶段走，不跟着整个 Coordinator 走。几轮紧密耦合的权衡交给同一个 Worker，阶段完了再归档。
3. **只靠提示词，不做机制。** 一件事算不算重大决策只能由 Router 自己判断，程序分不出它哪次是自己拍了板。不加检查，不加限制（D42）。
4. **推论：交出去的结论回来之后，Router 照着执行或转给用户定，不自己重新评判内容。** 觉得结论有问题就追问那个 Worker 或问用户，不自己改。这是 `foundation/09-task.md`「Router 只记下结论，不自己评判内容」的推广。

用户另定的：**提示词里不列情形、不举例。** 我原先草拟了四种情形（选技术方案、改 Task 的结构或范围、对算不算做完有争议、不可逆的动作），用户认为会限制模型发挥，大模型理解得了这件事，只要用简短的话把「重大决策」定义清楚。

「重大决策」的定义（用户定）：

> **重大决策**：后面的工作要以它为前提、定错了就得返工或收不回来的判断。
>
> 这样的判断 Router 不自己做：交给为它开的 Worker，或者问用户。交给谁做、先做哪个、记下什么，是 Router 自己定的。

按后果定义，不按主题：按主题分就又变成列情形。第一句两个条件，一个管影响范围，一个管代价。第二句划出 Router 自己的地盘，免得它把调度也当成重大决策、事事去问。

落在哪：`foundation/01-overview.md`「两层」写分工的依据；`prd.md` 5.9 Router 一段，把「手上的信息不够定下一步时找 Leader，不猜」换成这条原则和定义。

没有被这条解决的：fleet 笔记里「Router 是否坚持用 Sonnet」还开着，原则不回答 Router 用什么 Model。

## 条目 2：概念层统一，程序层做透明优化

### D186 没有判断成分的事归程序；Router 不用懂它，但变化要留记录

来由：`architecture-refinements` 第 1 节的原则 2。它是把 D133 的结论提成原则：D133 选「程序来做」最本质的理由是那件事没有判断的成分。

**决定：采纳，作为第四条设计纲领。** 原文改三处，用户都同意。

一、标准写成「有没有判断的成分」，不写成「针对特定 role 的优化」（后者是描述，遇到新情况没法用）。它和 D185 拼成一张分工：

| 这件事 | 归谁 |
|---|---|
| 重大决策 | 有界的 Worker，或者用户（D185） |
| 流转上的判断：交给谁、先后、记什么 | Router |
| 没有判断的成分：按观测到的数据就能定 | 程序 |

二、「对 Router 透明」拆成两层：

- Router 不用为它做决定，也不用懂这个机制才能工作。
- 它造成的变化作为事实记进 Thread（`info`）。
- 对 Router 透明不等于对用户隐藏：用户该看见的在界面上写明（比如 `prd.md` 5.6 Leader 头部的「缓存已过期」）。

三、程序层的优化守三条，防特例越堆越多：

- 机制不分 role，只按 role 开关（D133 第 4 条的做法）。
- 按观测到的数据触发。
- 留一条记录。

两处小的：

- 「概念层统一」有边界：Router 调度时必须知道的 role 差别（比如 leader role 只读）留在概念里，下沉的只是运行时怎么对待它。
- 原文的「重要竞争力与护城河」是战略判断，不写进 foundation，留在归档的原文里。

采纳这条不等于同意条目 4（leader 去特殊化），那一条单独讨论。

落在哪：`foundation/01-overview.md` 加一节写分工（上面那张表），和 D185 放在一起。`prd.md` 不用改。

## 条目 3：Router 双模式

### D187 Router 有 `isolated` 和 `in-project` 两种模式，默认 `isolated`

来由：`architecture-refinements` 2.1。`isolated` 的代价是传话：Router 想知道一个文件里写了什么都要开 Worker 去读。D185 之后分工的依据是 session 活多久，Router 看得见项目不再违反分工。

**决定：采纳。**

| | `isolated` | `in-project` |
|---|---|---|
| 目录 | 项目之外的空目录 | Coordinator 的默认目录 |
| 内置工具 | 没有，也没有 Bash | `Read`、`Grep`、`Glob`、Bash；没有 `Edit`、`Write` |
| 项目说明和设置 | 不加载 | 加载 |
| MCP | Router 的全部工具 | Router 的全部工具 |

- `in-project` 的启动参数和 leader role 的 Worker 一样，只在 Composer 里加一行，会话包和协议不改。
- `in-project` 的 Bash 只靠提示词约束（D42）：不改代码，不跑耗时的测试和构建。
- **默认 `isolated`（用户定）。** 我倾向过 `in-project`（第一版实测的任务多半是小时级的），用户选了保守的。

定下的四处：

1. **Router 的 turn 会变长，接受。** `in-project` 的 Router 读十几个文件，一个 turn 就是几分钟，这期间用户的话和 Worker 的回复都在排队。提示词把 `in-project` 的用途限定成几眼就能看完的核查，要读一片代码就交出去。`foundation/07` 里「Router 处理一条回复只要几秒」那句改写；界面上 Router 在忙时要看得出来。
2. **内置工具的调用也进 Thread，和 MCP 调用一样处理（用户定，改掉我的建议）。** 我原先建议不记、只留在 session 记录里。用户的话：Thread 就是界面显示的那套逻辑，显示和存储要一致；在 Thread 上想看到 Router 的工作过程，turn 中间的内置工具调用应该和 MCP 工具一样插进 Thread。唯一的区别是压缩：只记调了什么，不记工具的结果。Thread 的定义因此不用改，还是「全部的输入、动作和返回」。
3. **模式的存法。** Coordinator 上存当前的设置，每条 Router session 存自己的快照。只有用户能改，下一条 Router session 生效；程序自动换 session 时沿用原模式；Router 自己不能换。
4. 要留意的风险，实测时看：加载的项目说明是写给写代码的 Agent 的（做完要 commit、用 `/kb` 写 plan），有 Bash 的 Router 可能照着做。靠提示词说明这些是项目知识，不是给它的指令。

我按第 2 点补的细节，用户没有另外表态：

- 还是 `router.call` 这个 `kind`，不加新的。内置工具的那些只存工具名和关键参数（路径、命令），不存返回。
- 来源是 Router 的 session 报回的事件，不是 MCP 的入口。两条路的先后可能差一点，按发生的时间排，留给 Tech Design。
- 界面上连着的合成一行，沿用 D170 到 D173 的规则。
- 拼简报时，连着的内置工具调用合成一行，不占「最近若干条」的名额。

连带的结果：`in-project` 的 Router 和 leader role 的 Worker 能力重合，是条目 4 的现实基础。条目 9 的回合中注入也能用在 Router 身上（用户的话不必等它 turn 结束），到那一条谈。

落在哪：`05-composer.md`（参数表）、`06-workspace.md`（Router 的目录）、`07`（模式的存法、「只要几秒」）、`08`（`router.call` 包含内置工具）、`11`（turn 变长）；`prd.md` 和 `ui/`（创建时选模式、换模式的入口、Router 在忙的显示）。

## 条目 4：`leader` role 去特殊化

### D188 `leader` 改名 `advisor`，是只读的判断者，不再是单例

> [2026-12-15 的调整](../../plans/2026-12-15-router-roles-and-planning-first.md)保留 `advisor` 的只读答疑职责。调查需求、规划和拆 Task 改由 `plan` 负责。

来由：`architecture-refinements` 2.2a。三条理由都来自前面：长 session 不可信，常驻的 Leader 自己就是长 session（D185）；「最多一个」「idle 豁免」是 Router 要记住的两条特例（D186）；`in-project` 的 Router 能自己做轻量的核查（D187）。

**决定：采纳。role 改名 `advisor`（用户定）。** `leader` 暗示「唯一的头」，去掉单例之后名不副实。

Leader 原来的七处特殊待遇，各自怎么处理：

| # | 特殊待遇 | 出处 | 处理 |
|---|---|---|---|
| 1 | 同时最多一个 `active` | `07` | 去掉 |
| 2 | `idle` 不算停滞 | `07` | 去掉 |
| 3 | 只有它能写 Task 的内容 | `09` | 条目 5 |
| 4 | 回复全文送给 Router，不截断 | `08` | 保留，程序层按 role 开关 |
| 5 | Router 看不懂截断的回复时转给它读全文 | `08` | 条目 10 |
| 6 | 换 session 的条件和简报不同 | `12` | 保留，程序层按 role 开关 |
| 7 | 缓存过期自动换 session（D133） | `12` | 保留，程序层按 role 开关 |

定下的：

1. **`advisor` role 的定义是只读的判断者。** 在项目里只读加 Bash；方法是读项目、做判断、拆解；默认带 Task 的工具（条目 5）。不再有「全局唯一的大脑」这层意思。
2. **咨询 Worker 不建新 role，就用 `advisor`。** 要只读地判断一件事，开一个 `advisor` role 的 Worker，Purpose 写明它管哪个问题或哪个阶段：管一个问题的问完归档，管一个阶段的阶段完了归档（D185 的「有界」）。
3. **第 4、6、7 三处保留**，按 D186 归为按 role 开关的程序层行为：机制不分 role，对 `advisor` 打开，Router 不为它们做决定。
4. **不按 role 豁免停滞。** 但有理由地空着的 Worker（管一个阶段的 `advisor`、交了活等 review 的 `execute`）会被反复提醒，缺的是「Router 看过了，决定留着它」这个表达。这个问题不只 advisor 有，放到条目 11 到 13 重做 `stalled` 时一起解决。
5. 同时开几个不设上限。两个 `advisor` 拆出互相打架的 Task 树，靠 Router 的分工避免，不加机制（D42）。

改名的范围：`foundation/`、`prd.md`、`ui/`、画布的假数据。以前各次 brainstorm 的记录不改，在 `AGENTS.md` 里写明 Leader 就是现在的 `advisor`。本文从这里起写 `advisor`。

落在哪：`00-terms.md`、`05-composer.md`、`07`（去掉单例和豁免）、`12`（写明哪些是按 role 开关的）；`prd.md` 5.2、5.3、5.6、5.8、5.9、第 6 节的故事和验收标准第 14 条。

## 条目 5：Tasks 的写入权

### D189 component 和数据结构是工具，不为它们追求强控制

来由：讨论条目 5 时，我提了「改一个已经交出去的 Task，工具的返回里说明它在谁手上、改动不会自动送达」。用户否掉了这个方向，并要求把下面这段话作为理念记住、写进文档。

用户的话：我们绝对不可能、也不应该在这种问题上过度追求强控制。要永远记住，components、各种组件以及数据结构都是为了让我们工作更顺畅、协作更顺畅而服务的工具。我们不能被它们所限制，如果维护成为了一种负担，那是绝对不可以的。

**决定：作为第五条设计纲领。** 和 D42（Agent 之间的约束是轻量的）、D53（要让用户看得见时才做成功能）是一路的。用法：遇到「怎么让某个结构和实际的工作保持一致」，先找不需要保持一致的做法（定成不可改、定成粗略的描述、让 Agent 直接说话），再考虑同步的规则。

### D190 Task 的内容 Router 和开了开关的 Worker 都能写，写了不改；带了 ID，内容附在 Router 的话后面

> [2026-12-15 的调整](../../plans/2026-12-15-router-roles-and-planning-first.md)改了第二、四条。Worker 中默认只有 `plan` 能写 Task。未定的工作先交它调查，方案拆成多个 Task 时由它建。只有一个 Task 时由 Router 建，Router 仍可覆写开关。

来由：`architecture-refinements` 2.2b。原来「只有 Leader 能写内容」的理由是 Router 看不见项目、写不出像样的说明。现在 Router 不一定看不见项目（D187）；有些 Task 不看项目就能写（用户说「给这三个接口各加一个校验」，已经是三个 Task）。

**决定：采纳放开写入权，用户另外改了几处根本的。**

采纳的：

1. Router 能写 Task 的内容，两种模式下都可以。
2. Worker 按开关挂 Task 的工具。Worker 的登记上存一个布尔值，不做 `capabilities` 数组。**默认只有 `advisor` 开**（用户定；我建议过加上 `plan`）。Router 创建 Worker 时可以覆写。
3. 开关在 session 开始后改不了：工具列表是启动时取的，服务不往下推。要改只能换一条 session 或另开一个 Worker。
4. 不做删除，只有 `dropped`。原文留的口子（删没有引用的新建 `todo`）不要。
5. **不管谁改了 Task，都反映在 Thread 上，Worker 的操作也是实时记**（用户定）。Router 的本来就是 `router.call`；Worker 的记了给界面看，不送给 Router，见 D191。

用户改的和定的四处：

**一、Task 建了之后内容不改，只能 `dropped`。**

- 「不可改」指内容：标题、说明、`parent`、`depends_on`。进展（`status`、给用户看的一句话现状）照旧由 Router 和程序更新。`dropped` 是 `status` 的取值，落在进展这一侧。
- 内容要大改：`dropped` 这个 Task，停掉对应的 Worker，重新建一个 Task、重新开始。
- 只是微调：直接给那个 Worker 发消息。
- Task 代表一开始定的方向。中间有变动、执行的结果和预期略有出入，都不用反映回 Task 创建时的描述。
- **提示词里不说「Task 只是大致的描述」**（用户定）。信息足够详细时才建 Task，内容要写得清晰、详尽，标题可以简略。不可改不妨碍它写得详尽。
- 「改已经交出去的 Task」的问题因此不存在，我提的那条工具返回作废。Worker 的 Task 工具只有两个：建、标 `dropped`。

**二、`dropped` 是级联的（用户定，改掉我的建议）。**

我建议过「`dropped` 的依赖不再算」，或加一个 `replaces` 字段。用户都不要：`T3` 依赖 `T2`，`T2` 被 `dropped` 时 `T3` 一起被 `dropped`，工具的返回里写明两个都清掉了。Router 重新分配工作、重新建 Task。理由：需求很可能已经变了，`T3` 多半也要重写。

我补的细节，用户确认了：

- 下级（`parent` 指向它的）同样级联。
- 已经 `done` 的不动。
- 工具的返回里列出被清掉的 Task 现在各在哪个 Worker 手上。程序不自动停 Worker：停还是改派是 Router 的判断（D186）。

**三、带了 Task 的 ID，Task 的内容由程序附在 Router 的话后面。**

用户先定的是「Task 不是 Worker 的输入，提示词全由 Router 拟」，理由是 Worker 的记录里看得更清楚。我提醒了代价（`advisor` 读了项目写的说明，由 Router 重写一遍可能丢细节），用户重新想过之后定成：

- Router 创建 Worker 或给它发话时，既可以带 Task 的 ID，也要给一段话。话可以很短（「开始做这个 Task」），也可以补充要注意的事。
- 带了 ID，Composer 把这个 Task 的完整内容附在 Router 的话后面，一起成为输入。程序记一笔 assignment，`todo` 变成 `doing`。
- **每个 Worker 都有读 Task 的工具**：想重看自己的，想看别的 Task 来思考，都可以。这等于已经改掉 D83（普通的 Worker 不连 MCP），别的 component 给不给读在条目 7 定。
- 改掉 `foundation/11-main-loop.md`「二选一：一个 Task 的 ID，或一段话」：输入永远有 Router 的一段话，Task 的 ID 是旁边的可选参数。

**四、不在提示词里写「记下已定的事可以，怎么拆要交出去」**（用户定）。我想加这一句，防止「Router 能建 Task」被读成「Router 负责拆」。用户的话：它太容易影响 Router 的判断逻辑了，Router 有的时候也有足够的上下文去定怎么拆。靠 D185 的定义自己盖住。

落在哪：`00-terms.md`（Task 的定义去掉「Leader 写的」）、`04-mcp.md`、`05-composer.md`、`07`（Worker 多一个字段）、`09-task.md`、`10-components.md`、`11-main-loop.md`；`prd.md` 5.2、5.3、5.9。D189 写进 `foundation/01-overview.md`。

## 条目 6：Worker 对 Task 的操作记进 Thread

### D191 Worker 对 Task 的写操作记进 Thread 给用户看，不送给 Router；Router 从它的回复里知道

来由：`architecture-refinements` 2.2c。原文：程序在 MCP 入口处写一条 entry，`expects` 是 `info`，随这个 Worker 的 turn end 一起送给 Router；由此取代 Leader 回复里手写的「对 Task 的改动」清单。

我的看法是采纳，并指出原文的「完整送达」保证不了：别的 Worker 的 turn end 叫醒 Router 时，batch 里会带着建到一半的那几条。我建议接受这一点。

**决定（用户定，改掉原文和我的建议）：记，但不送。**

- Worker 建或 `dropped` 一个 Task 时，程序实时往 Thread 写一条 entry。界面上看得到。
- **这种 entry 不送给 Router。** 用户的话：从用户 UI 的角度，我需要看到实时、所有最重要的信息动态；但对于 turn 来说，有些内容就不发了。
- **Router 从这个 Worker 的回复里知道。** 提示词要求：这一回合动过 Task（建、`dropped`），最后的回复里必须说明，把这一回合所有的 Task 操作汇成一份纪要。Router 读到之后再去读 Task，了解发生了什么。

用户给的理由：

1. 一条条同步过来的状态不带原因：Router 只知道某个 Task 被 `dropped` 了，不知道为什么。回复里的纪要带原因。
2. Router 看到半个计划的风险也没有了。
3. Router 一定能感知到：不管是经这个 Worker turn end 的回复，还是它直接发来的别的消息。

这带来一个概念上的变化：**Thread 上有了不送给 Router 的 entry。** Thread 是 Coordinator 给用户看的那条时间线，送给 Router 的是它的一个子集。和 D187 里用户的话一致（Thread 就是界面显示的那套逻辑）。

我补的细节，用户同意的：

- `kind` 用 `worker.call`，和 `router.call` 对称：工具、参数、返回，`from` 是 Worker 的名字，`links` 指向动到的 Task。只记写的操作，读不记。
- 去掉 `advisor` 回复的固定两段格式。要求的是内容（动过 Task 就说明动了哪些、为什么），不是格式。

我补的细节，用户同意的：

- 「不送」按 `kind` 定：`worker.call` 不送，不为此加字段。拼 Router 的简报时也不带它。
- 那句要求写在 Task 工具的说明里，不写在 `advisor` 的提示词里：开关被 Router 覆写打开的别的 Worker 也用得上。
- **程序兜底**：这个 Worker 的 `worker.turn_end` 上附一行它这一回合动过的 Task（ID 和动作），不带原因。Worker 漏写纪要时 Router 也不会漏掉；原因还是看它的回复。

界面：这些操作画在它发生的位置，连着的合成一行。`ui/02-work.md` 要补这一种，画布之后改。

落在哪：`00-terms.md`（`kind` 多一个）、`04-mcp.md`、`08-thread.md`（`worker.call`；哪些 entry 不送）、`09-task.md`（去掉「Leader 的 turn end」一节）、`11-main-loop.md`、`12`（简报不带）；`prd.md` 5.9；`ui/02-work.md`。

## 条目 7：所有 Worker 只读共享信息板

### D192 所有 Worker 都连 Coordinator 的 MCP，能读 Status、Tasks、Decisions、Flags

来由：`architecture-refinements` 2.3 的第一部分。五个 component 加「Worker 之间不直接发消息」，结构上就是一块公共的信息板；原设计的缺口是 Worker 看不见它，要知道什么都得 Router 在话里转述。读 Task 已经在 D190 定了。

**决定：采纳。改掉 D83（普通的 Worker 不连 Coordinator 的 MCP）。**

- 所有 Worker 都能读 Status、Tasks、Decisions、Flags。只读。
- 不开放的照原文：Worker 不能写 Status、Decisions、Flags、Questions；不恢复 `report` 工具，Worker 不能自己把 Task 标成 `submitted`。
- **Worker 读到的 Status 不带最近的 Thread entry**：`goal`、`summary`、`next`，加 Task 每条一行、`active` 的 Worker、`open` 的 Question 和 Flag、最近几条 Decision。entry 是给 Router 恢复工作用的，对 Worker 又长又无关。
- **读取分两级**：列表每条一行，按短 ID 读全文。原文第 3 节风险 3 留作待定的，这里定了。
- 提示词里只说有这些工具、需要时查，不要求一上来全读。
- Worker 看到别处的 Flag 可能顺手去修：只靠提示词，不加机制（D42）。

因此变成必须的实测：Codex 的 Worker 挂 HTTP MCP（原文 4.2 第 1 项）。以前普通的 Worker 不连 MCP 可以绕开，现在挂不上 Codex 的 Worker 就用不了。Tech Design 之前测掉，记进 `prd.md` 第 12 节。

落在哪：`00-terms.md`（「不用的词」删掉「普通的 Worker 没有 Coordinator 的工具」）、`04-mcp.md`、`05-composer.md`（Worker 的 MCP 一列）、`10-components.md`（谁能读）、`11-main-loop.md`；`prd.md` 5.2、5.3、第 12 节。

## 条目 8：`notify_router`

### D193 `notify_router` 只用来知会：不放下手里的活，说一声

来由：`architecture-refinements` 2.3 的第二部分和 3.2 的竞态。原文：Worker 在长 turn 中途遇到困难、发现前提失效或有跨边界的发现时，用它给 Router 发消息，记成 `worker.signal`（`act`），立刻叫醒 Router。

brainstorm-3 的 D83 砍掉过同类的 `note` 工具，理由是和 turn end 的回复重复、靠 Worker 记得调、Codex 的 MCP 没核实。最后一条在 D192 之后不存在了。

**决定：采纳，用途收窄。**

用户提的疑问：`advisor` 建完 Task，调一次 `notify_router` 汇报，紧接着结束 turn，回复里又说一遍。消息先叫醒 Router，回复到了再叫醒一次。这是不是说明两个出口冲突、不能共存？

我的分析：不冲突，区别在球在谁手里。`notify_router` 时 Worker 还在 `working`，球还在它手里；turn end 时球交回来了，Router 要定这个 Worker 的下一步。那个场景是工具被用错了地方：调完紧接着就结束，说明它没有「还要接着做的事」。后果是多跑一个 Router turn，以及 Router 可能按不完整的信息先动了。

用户定的方向：最重要的是把用途收窄。Worker 觉得这件事只需要知会一声、不是要停下来重新决断时，才发这个消息。像两个人协作：我正专注在一条重要的工作线上，对旁边的同事说一句「我这儿初步看到一点结果了，还没有最终结论」，然后回到自己的工作。对同事来说只是知会，不影响他手里的事，作用在思考层面：让他更细、更全地掌握彼此的信息。

据此定下的（用户让我看着办的部分）：

1. **判据只有一个：你是不是还要接着做下去。** 工具的说明写：只在你还要接着做下去、而这件事值得让 Router 知道时用；别的情况都写在这一回合最后的回复里。要等答复才能继续，或者做完了要汇报，都不用它，结束 turn。
2. **`expects` 是 `info`，不叫醒 Router（改掉原文的 `act`，也改掉用户先前同意的 `act`）。** 按用户的比方，知会不该影响 Router 手里的事。它随下一个 batch 送到；界面上实时看得到。用户担心的场景因此从结构上没有了：调完紧接着结束 turn，消息和回复在同一个 batch 里。要 Router 马上处理的事不走它，结束 turn。
3. `kind` 叫 `worker.message`，和 `user.message` 对称，不用原文的 `worker.signal`。
4. D191 那句要求的措辞：写「在这一回合最后的回复里说明」，不出现「汇报给 Router」「通知 Router」，免得 Worker 去调这个工具。
5. 不加限流。实测时看两件事：会不会被拿来报进度；`advisor` 建完 Task 之后会不会多调一次。记进 `prd.md` 第 12 节。

界面：出现在 Thread 上它发生的位置，标明是回合中发的、那个 Worker 还在工作。`ui/02-work.md` 要补。

落在哪：`00-terms.md`（`kind` 多一个；「不用的词」里的 `worker.note` 注明现在是 `worker.message`）、`04-mcp.md`、`08-thread.md`、`11-main-loop.md`；`prd.md` 5.3、5.9、第 12 节；`ui/02-work.md`。

### D194 拿不准的功能带开关，一个 Coordinator 一组，创建时在「高级」里选

来由：`notify_router` 定了采纳，但用户对它有犹豫。

用户的话：对于我们这种有点犹豫不决的功能，如果现在决定先采纳，我希望在备注里说明要为它开发 feature flag，即这个功能是可开可关的。这样我们就可以很方便地测试开关之后的实测情况。不过这个 feature flag 要灵活一点，不能只是全局控制。可以在创建 Coordinator 时的参数里，通过「高级」展开选项，对这些由 flag 控制的功能进行开关。

**决定：照此。**

- 开关存在 Coordinator 上，一个 Coordinator 一组，不是全局的。
- 创建 Coordinator 时，在「高级」展开项里选。
- 现在带开关的功能（往后定下新的，加在这里）：

| 功能 | 出处 | 关掉时 |
|---|---|---|
| `notify_router` | D193 | Worker 没有这个工具 |

「打断并发送」原来也在这张表里，后来挪进了备选，见 D195。

我补的细节，用户没有另外表态：

- 字段叫 `features`，不叫 flags：Flag 已经是一个 component 的名字。界面上写「实验功能」。
- 默认都开：定的是采纳，开关是为了关掉来对比。
- 创建时定，之后不改。工具列表是 session 启动时取的，中途改了各条 session 看到的不一样。

落在哪：`07`（Coordinator 多一个字段）、`04-mcp.md`（工具列表按开关给）；`prd.md` 和 `ui/`（创建时的「高级」）。

## 条目 9：回合中 Router 怎么对 Worker 说话

### D195 给正在工作的 Worker 发话，回合中送达；打断和发话是两个工具

来由：`architecture-refinements` 2.4 和 3.2。原文先纠正一个观念：turn 不是没法介入的黑盒。然后把 Router 对正在工作的 Worker 的手段分成三档。

| 档 | 做法 | 结果 |
|---|---|---|
| 1 软转向 | Router 给正在工作的 Worker 发话，话在回合中送达，Worker 不停 | 采纳 |
| 2 MCP 捎带 | Worker 调 Coordinator 的工具时，把待送的话附在工具返回里 | 否定 |
| 3 打断并重派 | 打断当前的 turn，马上递进一条新的话，一个工具 | 备选 |

- **第 1 档不用新做什么。** 往正在工作的 session 里送输入，现有的底座就是回合中送达的：Claude Code 在两次工具调用之间收下（`claude-code-behavior.md` H3），Codex 的驱动用 `turn/steer`。我核对过原文引的两处。文档里写明这一点。限制：送达的时机不保证，Worker 卡在一条很长的命令里时，话要等命令跑完才进得去。
- **第 2 档否定。** 第 1 档已经把话送进去了；再从工具的返回里送一遍，同一句话有两条路，程序得记住哪条送到了（D189）。写代码的 Worker 也很少调 Coordinator 的工具。
- **第 3 档挪进备选（用户定）。** 用户先定的是采纳、带开关、写明只在特别紧急时用；重新想过之后：这个功能的意义只是少一次工具调用，按 Unix 的哲学，打断和发话分成两件事更好。**Router 有「打断」和「发话」两个工具就够了**，要打断之后改派，就调两次。打断这个工具一直都有，不带开关。
- **被 Router 自己打断的那个 turn，它的 turn end 不叫醒 Router**（`info`）：Router 知道这件事。
- Router 在同一个 turn 里先打断再发话时，程序保证话在打断之后送到。留给 Tech Design。
- 实测（原文 4.2 第 2 项）：密集调用工具时，Worker 对回合中递进去的话听不听。记进 `prd.md` 第 12 节。

我提的延伸，用户定了不记录：这套机制也能用在 Router 身上（Router 在忙时，用户的话递进它正在进行的 turn）。它会让一个 Router turn 里出现两批输入。不做，也不进备选文档。

落在哪：`04-mcp.md`、`11-main-loop.md`（「到 Worker，再回来」）、`08-thread.md`（被 Router 打断的 turn end 是 `info`）；`prd.md` 5.2、5.9、第 12 节。

## 条目 10：继续不给 Router 读全文的工具

### D196 延续 D72；看不懂时先追问本人，问不了交给 `advisor`

来由：`architecture-refinements` 2.5。

**决定：采纳。** 两种模式下 Router 都没有读 entry 全文的工具。

- 原文的理由 1（有了 `notify_router`，Worker 能主动把重要的事说给 Router）不采纳：D193 把它收窄成了知会。站得住的是理由 2：追问持有完整 context 的那个 Worker，比把几千字倒进 Router 的 context 好。这是 D185 的用法。
- **看不懂时找谁**：先追问写这段回复的那个 Worker。它已经归档、问不了，或者需要的是判断而不是复述，就交给一个 `advisor`；`advisor` 保留读 entry 全文的工具。改掉 `08-thread.md` 的「转给 Leader，由 Leader 读全文并判断」。
- `in-project` 模式下 Router 有 `Read` 和 Bash，Worker 把长报告写成文件时它自己读得到。不堵：这条的意思是不提供这个工具，不是防止它读到（D42）。

落在哪：`08-thread.md`「存和送」；`prd.md` 5.2。

## 条目 11：`working` 的停滞

### D197 `working` 的停滞看多久没有输出，另留一道很长的总时长线

来由：`research-antigravity-swarm` 建议 1。按「停在 `working` 的总时长超过 30 分钟」算，两头都错：一直有工具调用的 35 分钟被误标；卡死在挂住的命令上、12 分钟没有输出的要等满 30 分钟。

**决定：采纳。**

- `working` 的停滞看**距上一次有输出过了多久**。阈值要比最长的单条命令长，写成「10 到 15 分钟，按实测调」（原文是 8 到 10 分钟）。
- **总时长那道线保留**，定得很长（比如 60 分钟）：抓一直有动静但在原地打转的那种。
- **「检测连续失败的循环」放进备选，二期做（用户定，改掉我的「不做」）。** 我的理由是要读懂输出才判断得了，不归程序。用户的话：几种 harness 的失败信息都是有迹可循的。一个 harness 因为连不上大模型而反复 reconnect 重试，这种情况必须让 Router 知道。要专门调研和判断，很值得做，但可以先不做。也就是说要检测的是 harness 自己报出来的失败（重连、接口报错），不是读模型的输出，这是程序做得了的。第一版 Router 被总时长那道线提醒之后自己看。
- 误报的代价不大：提醒只是让 Router 看一眼，它可以决定接着等，之后的间隔加倍。

落在哪：`07`（阈值那张表）、`12`「时钟」；`prd.md` 5.6、验收标准第 14 条。

## 条目 12：等用户回答的时钟，和空着的 Worker

### D198 `stalled` 只用于 `working`；等回答的时钟挂在 Question 上；`idle` 只提醒一次

来由：`research-antigravity-swarm` 建议 1。原文：`waiting_user` 超过 10 分钟标 `stalled` 并反复叫醒 Router，是通知轰炸；等人回答是常态，不该和 Worker 异常混在一起。提议不标、不叫醒，界面只显示等了多久。

这改的是用户自己在 D124 定的（「`waiting_user` 短得多，5 到 10 分钟就可以变成 `stalled`」）。当时的作用见 `prd.md` 故事的时刻三：`Q2` 等了十分钟，Router 被提醒，开了 `blocking` 的 `F1`，手机再收到一条通知，是一次升级。

我的看法是采纳原文：`F1` 说的事 Question 的「影响」已经说了；之后 20、40、80 分钟那几次 Router 被叫醒也无事可做。并建议第一版不做「过一阵再提醒用户」。

用户不同意全砍，提了两个要求：

- Autopilot 开着时，理想的方式是提出的问题允许用户在一定时间内作答；没答，Router 要知道，并由它自己做出决策。Autopilot 可开可关，而且能在运行中途开关。
- 再提醒用户还是要的：这能保证我尽快去处理问题。

**决定：**

一、**时钟挂在 Question 上，不挂在 Worker 上。** 在等的是 Question；有的 Question 不是替哪个 Worker 问的，按 Worker 算会漏。一个 Question `open` 超过时限，程序做什么看 Autopilot：

| | 到时限时程序做什么 | 叫醒 Router 吗 |
|---|---|---|
| Autopilot 关 | 再给用户发一次通知；还没答，间隔加倍再发 | 不叫 |
| Autopilot 开 | 写一条 `system.event`（`act`）：这个 Question 没等到回答 | 叫，由它自己定 |

- 再通知用的还是「新的 Question」那一种通知，内容写明等了多久，不加第五种。程序直接发，不经过 Router。
- **运行中途开关 Autopilot 不需要额外的状态**：到点时程序看这个 Question 什么时候提的、Autopilot 现在开没开。
- **时限从「提问」和「打开 Autopilot」里较晚的那个算起**：打开之后用户总有一段完整的时间自己答，不会一打开就被代答。
- **第一版做 Autopilot 关的那一支。** 开的那一支只记下规则，Router 代答之后怎么记（谁答的、Decision 怎么写）留到做 Autopilot 时定。现在定规则，以后加 Autopilot 不用动数据结构。

二、**Worker 的 `waiting_user` 不标 `stalled`，不提醒。** 界面显示等了多久。

三、**`idle` 的提醒每段空闲只发一次，不标 `stalled`。** 解决 D188 第 4 点留下的问题（有理由地空着的 Worker 被反复提醒）。`idle` 提醒的用途是兜底 Router 忘了关（D124）；提醒过一次、它没有归档，就算它决定留着。不为「留着」加工具。空着的 Worker 留在那里没有代价，进程空闲够久会自己释放。

合起来：

| state | 程序做什么 |
|---|---|
| `working` | 没动静超过阈值，或总时长过线：标 `stalled`，提醒 Router，间隔加倍（D197） |
| `waiting_user` | 不标，不提醒。界面显示等了多久。时钟在 Question 上 |
| `idle` | 超过阈值提醒 Router 一次。不标 |
| `waiting_system`、`error` | 不算，照旧 |

`stalled` 因此只剩一个意思：一个正在工作的 Worker 可能卡住了。

落在哪：`00-terms.md`、`07`、`10-components.md`（Question 的时钟）、`12`「时钟」；`prd.md` 5.6、5.8（通知）、5.9、验收标准第 14 条。故事的时刻三要改写：`F1` 不再由等待触发。

## 条目 13：全局静默的检查

### D199 还有没做完的 Task 时，球必须在某处；都不在就叫醒 Router

来由：`research-antigravity-swarm` 建议 1 的第二层。程序现在只盯单个 Worker。Router 归档了交活的 Worker、却忘了开下一个 ready 的 Task 时，没有 Worker 可以触发提醒，Router 自己空着也没有 entry 叫醒它，整个 Coordinator 悄悄停了。D198 把 `idle` 的提醒改成只发一次之后，它也兜住「留着的 Worker 后来真被忘了」。

**决定：采纳。** 程序只发现和报信，怎么办由 Router 定：看出漏派了什么就直接推进，看不出就开一个 Worker 去查，或者提 Question。不引入用模型轮询的 monitor。

触发条件不照原文列五条，用「球在谁手里」表述：**还有没做完的 Task 时，球必须在某处。** 下面任意一条成立，球就在某处：

- 有 Worker 在 `working`
- 有 Worker 在 `waiting_system`
- 有 `open` 的 Question（球在用户手里）
- Router 给自己留了还没到点的提醒（原文漏了这一条）
- Router 正在处理，或者有还没送给它的 entry

一条都不成立，持续超过阈值（比如 5 到 10 分钟，按实测调），程序写一条 `system.event`（`act`），带上没做完的 Task 和各个 `active` 的 Worker 的 state。

- 这条规则逼着「等用户」必须是一个 Question：几个 Task `submitted` 了在等用户认可、Router 却没提问，它会被叫醒，该做的就是提成 Question。
- **没有 Task 的 Coordinator 不检查。** 程序没法知道事情做完没有；安静下来意味着 Router 已经回复了用户。
- **叫醒之后还是安静，再叫，间隔加倍。**

落在哪：`12`「时钟」加第三种；`08`（`system.event` 多一种内容）；`prd.md` 5.9、第 10 节验收标准加一条。

## 条目 14：Worker 的边界公开出来

### D200 Purpose 改名 `charter`，按三件事写；Worker 的第一条输入是一组固定的 key-value

来由：`research-antigravity-swarm` 建议 2。Swarm 给每个 Worker 的说明是公开的，含三样：负责什么、不能碰什么、什么算做完。原文提议登记上加 `scope`、`do_not_touch` 两个字段，并在新 Worker 的第一条输入里附一段团队边界的摘要。

**决定：**

一、**不加 `scope`、`do_not_touch` 字段。** 那是要维护的结构：每开一个 Worker 都要填，范围中途变了还要跟着改（D189）。

二、**但三件事本身要体现在提示词里（用户定）。** 用户的话：它把内容分成了三个部分，负责什么、不能碰什么、什么算做完，这是非常精妙且重要的三件事情。我们应该在提示词中体现这一点，让 Router 还有 Advisor 都能够基于这三点的结构来写。

三、**Purpose 改名 `charter`。** Purpose 的意思是「为什么有它」，一句话；装进后两件事之后它是一份职责说明。`charter` 的本义就是写明使命、范围和界限的文件。不用 `brief`：换 session 时的第一条输入已经叫简报，会混。

- 还是一个字段，一段文字，**创建时写，之后不改**（和 Task 的内容一样）。
- **第一行是一句话，写它负责什么**；后面写不能碰什么、什么算做完。界面上原来显示 Purpose 的几处（列表第二行、session 顶部、窄条的浮窗）取第一行，完整的在 session 顶部展开看。
- 这三件事和 `09-task.md` 对 Task 说明的要求（做什么、边界、交什么）是同一组。提示词里统一成一个说法：Router 写 `charter`，Router 和 `advisor` 写 Task，都按这三点。带着 Task 开的 Worker，`charter` 写一行就够。

四、**不加 `title`，名字说它管哪一块。** Worker 的 `name` 就是界面上那个简短的称呼。故事里的 `exec-a` 只重复了 role，role 本来就在旁边用灰字显示。改成 `relay-auth`（`execute`）、`relay-auth-review` 这样。

五、**新 Worker 的第一条输入里附别的 Worker 的摘要。** 采纳，不带开关。程序在开 Worker 的那一刻取别的 `active` 的 Worker，每个一行。没有判断成分（D186），不依赖 Router 记得交代或 Worker 想起来去查。局限：是开工那一刻的快照，之后不更新，要最新的自己读 Status；只有后来的知道先来的。只有它一个 Worker 时这一段不出现。

六、**Worker 的第一条输入是一组固定的 key-value，由 Composer 拼，文档里专门写一节（用户定）。** 用户的话：目前讲到的内容已经不少了，需要在文档中专门整理这部分；用简单的 key-value 结构就行。按到现在为止的决定，它有：

| key | 内容 | 出处 |
|---|---|---|
| name | 它的名字 | |
| role | 它的 role，和这个 role 的方法 | `05-composer.md` |
| charter | 完整的 `charter` | 本条 |
| 现状 | 别的 `active` 的 Worker，每个一行：名字、role、`charter` 的第一行、目录 | 本条 |
| Task | 带了 ID 时：这个 Task 的完整内容 | D190 |
| Router 的话 | 原样 | D190 |

另加一句：有哪些 Coordinator 的工具，需要时查（D192）。Router 因此不用把差不多的内容写两遍：`charter` 写稳定的职责，话里写这一次要它做什么。

`prd.md` 5.9 里对 Leader 说的「各个 Task 各自动哪些地方，写在 Task 的说明里」改成对 Router 说的，同时管 `charter` 和 Task。

落在哪：`00-terms.md`（Purpose 改名）、`05-composer.md`（新的一节「Worker 的第一条输入」）、`06-workspace.md`、`07`、`09-task.md`、`12`（简报里的 Purpose）；`prd.md` 5.1、5.2、5.3、5.6、5.9、验收标准第 2 条；`ui/00-layout.md`、`ui/03-workers.md`。`prd.md` 故事里 Worker 的名字（`lead`、`exec-a`）这次没改：它们和画布的假数据是一套，随画布一起换。

## 条目 15、16：全文转发和配对直通

### D201 转发全文和配对直通是一件事，一起放进备选

来由：`research-antigravity-swarm` 建议 3。Swarm 里所有成员在一块公开的消息板上互相 `@`，`@verifier` 可以直接把详细的报错和行号发给 `@exec-a`，修完再 `@verifier` 复验，这个闭环里 Coordinator 不用醒。笔记据此提了两件事：第一版给 Router 一个 `forward_entry`（把一条 `worker.turn_end` 的全文直接送给另一个 Worker，不经过 Router 的 context）；二期做受控的配对直通（Router 授权一对 Worker 直接往返，消息记成 `info`，验证通过、阻塞或超过三轮才叫醒 Router）。

这两件事 Swarm 自己都没有（按笔记的摘要，我没有另读 Swarm 的原文）：Swarm 有的是「谁都能在公开的板上 `@` 谁」。`forward_entry` 是笔记为我们的 D72（Router 只看到截断的回复）设计的，Swarm 没有截断这回事；配对直通是把 Swarm 的自由互 `@` 收紧之后的版本，笔记里写明了第一版不该照搬自由互 `@`。

我的建议：转发采纳，但不做成单独的工具，做成发话和创建 Worker 时的可选参数（带上 entry 的 ID，程序把全文附在话后面，和 D190 附 Task 是同一个做法；用户的话也能附）。配对直通放进备选。

**决定（用户定）：两件事是一体的，要做就一起做，统一放进备选，作为一件事说明。**

- 理念值得认可。
- 不同意给创建 Worker 加可选参数：会让创建 Worker 的逻辑变复杂。
- 以后做的时候带开关（D194）。形态是 Worker 可以成对地创建，它们之间可以相互通信。

第一版的现状因此不变：`verify` 的长报告到 Router 是截断的，Router 转给 `execute` 时可能丢细节。

## 条目 17：验证的规范，验证的证据关联到交付的版本

### D202 标 `done` 必须带认可它的那条 entry；`verify`、`review` 有自己的规范

来由：`research-antigravity-swarm` 建议 4 的第一部分。同一个模型写的代码由同一个模型验，容易有同样的盲区，也容易为了让测试通过而改测试。`verify` 在 commit A 上验过、`execute` 随后又交了 commit B、Task 被记成 `done`，回头看分不清通过检查的是哪一版。`what-is-vibench.md` 里用户要看的三样东西，其中一样就是验证的证据。

**决定：四件事都采纳。**

1. **`verify` 和 `review` 的规范写进 `prd.md` 5.9**（现在没有这两个 role 的条目）：独立看 diff；确认已有的测试没有被削弱或删掉断言；跑真实的测试；回复里写明验的是哪个 commit 或哪一版产物、做了哪些检查、证据在哪。不举例。
2. **跨模型验证只作引导，不改默认配置。** Router 的工作方式里写一句：验证的和写代码的尽量用不同的 Agent 或 Model。各 role 的默认 Agent 不改：不是每台机器上都有两种 harness。
3. **`done` 不加新规则**，定义还是「有人认可了」，只补半句：认可的人不是做它的那个 Worker。程序没法知道一个 Task 有没有改代码，这只是提示词里的意思。
4. **Router 把 Task 标成 `done` 时，必须带上认可它的那条 entry 的 ID。** 可以是 `verify` 的回复，也可以是用户说「可以」的那句话。程序不解读内容，只记这个指向。界面上 `done` 的 Task 显示谁认可的，点了跳到那条 entry。验的是哪个 commit 由 `verify` 写在回复里，程序不解析。
5. 5.9 里加一句：认可是对某一版的；之后又改了，要重新验或由用户确认。

用户另外要记的，留给以后：标 `done` 时还可以带别的 evidence。entry 的 ID 只是初步的一种，以后可以把文件路径作为 evidence 交上去，打开 Task 时能看到相关的证据、在界面上浏览。规划 Artifact 时重新想这件事：Artifact 里有的本来就是证据类的文件，证据可能是 Artifact 的一类。

落在哪：`09-task.md`（`done` 的定义和那个参数）；`prd.md` 5.7（Tasks 的显示）、5.9、第 7 节「以后」、验收标准；`ui/` 里 Task 的画法。

## 条目 18：运行中给 Worker 换 Model 或 Agent

### D203 放进备选

来由：`research-antigravity-swarm` 建议 4 的第二部分，原文标的是二期。Worker 撞额度或某个模型解不动时，不销毁重开，直接换 Model：同一种 harness 里直接切；跨 harness 就改快照、开一条新 session、用简报接上。

**决定：备选。** 第一版没有缺口，只是不够顺：撞额度有 `waiting_system` 自己等到恢复；要换模型，Router 归档它、另开一个 Worker、给同样的 `charter`，代价是名字换了、对话记录断成两个 Worker。以后做起来便宜：Worker 的身份和 session 本来就分开，跨 harness 换就是「换一条 session，同时换快照」。

## 条目 19：worktree

### D204 worktree 的支持放进备选；Worker turn end 时附 git 的事实，进第一版

来由：`research-antigravity-swarm` 建议 5.1。两件事：一条硬契约（系统托管的 worktree，归档或清理前程序必须确认改动已提交并合入或推送，否则警告 Router）；什么时候做 worktree 的支持（第一版就给创建 Worker 加 `workspace` 参数，或者照 `06-workspace.md` 以后再接）。

**决定：**

- **worktree 的支持放进备选**，照 `06-workspace.md` 现在的不做。Worker 有 Bash，自己会开 worktree（D53、D189）。
- **硬契约记在 `06-workspace.md`「以后」**：将来做托管 worktree 时必须带上。第一版里 worktree 是 Worker 自己建的，归档只是停掉 session、不删目录，不存在程序丢代码的问题。
- **Worker 每次 turn end 时，程序附上一小段 git 的事实。进第一版（用户定；我建议的是备选并标成优先）。** 它不依赖 worktree。价值：Router 判断「交了没有」时有事实可依（成败看 git，不看 Agent 怎么说，这条规矩 Coordinator 的设计里原来没有）；D202 的「验的是哪一版」每条回复自带 commit，是程序给的事实。代价：会话包和 Dispatcher 之间多一个观测，是要写代码的底座改动。

我补的细节，用户没有另外表态，留给 Tech Design 定准：

- 内容：分支、HEAD 的 commit、有没有没提交的改动、这一回合里 HEAD 变没变。
- 记在 `worker.turn_end` 的内容里，随 batch 送给 Router，界面上那条回复带着 commit。
- 由 Dispatcher 观测（Server 不碰用户的机器），随 turn end 的事件报上来。
- 看的是这个 Worker 登记的目录。它自己用 Bash 开了 worktree 进去工作时看不到那边，这是已知的局限。不是 git 仓库就不附。

落在哪：`03-sessions.md`（第一版的范围多一项）、`06-workspace.md`、`08-thread.md`（`worker.turn_end` 的内容）、`11-main-loop.md`；`prd.md` 5.5、5.6、第 7 节、第 12 节。

## 条目 20：用户直接和 Worker 说话时 Router 别抢话

### D205 Worker 正常结束的回合都叫醒 Router，没有例外；被打断的回合不叫醒

来由：`research-antigravity-swarm` 建议 5.2 第 1 项。用户进到一个 Worker 连着和它说几轮，每轮结束 Router 都被叫醒：轻的是多写一段说明，重的是它给这个 Worker 下新指令或把它归档，和用户抢方向盘。原文的方案：给这种 turn end 打标记 `triggered_by: user_direct`，提示词里约定 Router 只观察、不插手；可选地让用户临时静音 Router。

我的建议：问题成立，换一个解法，由用户直接说话开始的回合，turn end 记成 `info`、不叫醒 Router；球靠用户回到 Router 那里说话、或 `idle` 的提醒回到 Router 手里。

**决定（用户定，否掉我的解法）：Worker 的回复照常叫醒 Router。**

用户的话：我直接和 Worker 说话时，这句话不叫醒 Router 是对的；但是 Worker 回复之后，还是要照常叫醒。除了用 `@`，我还可能直接在 Worker 里面发消息，本质上都是一件事，都是我跳过 Router 去和它发消息。这种情况总会发生，甚至以后如果采取了某个 feature 让某些 Worker 之间可以互通，它仍然会返回消息。这些东西都得告诉 Router，没有必要做复杂的判断，否则这块的逻辑维护会越来越复杂。「返回的消息叫醒 Router」本质上就是一个根本规则，它需要处理所有 Worker 的最新动态。由此带来的代价没什么大问题，最多就是它多跑了一个 turn。

- 不加 `triggered_by` 字段，不做静音。这个回合是谁的话引起的，`worker.turn_end` 的 `links` 本来就指着（`08-thread.md`）。
- **被打断的回合不叫醒 Router，记成 `info`，不管是谁打断的。** 用户在 Worker 的 session 里点了打断：不叫醒，给 Router 一条 `info`（用户定）。Router 自己打断的在 D195 已经定了。改掉 `11-main-loop.md`「被打断的那个 turn 照常作为 `worker.turn_end` 到 Router」。

规则因此是一句话：**正常结束的回合都叫醒 Router；被打断的不叫醒。**

落在哪：`08-thread.md`、`11-main-loop.md`「直通」。

## 条目 21：成组的 Worker，和从已有的 session 分叉

### D206 Worker group 放进备选；分叉不要；另记一个「接续已有的 Worker」

来由：`research-antigravity-swarm` 建议 5.2 的第 2、3 项，原文标的都是二期。

**成组的 Worker：备选。** 用户的话：本质上是 worker group 的概念。Router 调几次创建就能开出一组，这个功能多出来的只有界面上的折叠；等真发现十几个 Worker 平铺看不过来再做（D53）。到时未必要数据上的「组」，名字有共同的前缀，界面按前缀折起来就行。

**从已有的 session 分叉（`forkFromSessionId`）：否定，不进备选，字段也不预留（用户定）。** 我的理由：预留字段是为没做的功能占位；分叉出来的 session 沿用谁的工具限制没想清，跨 harness 没法分叉；这个痛点有更简单的办法，让同一个 Worker 接着做（`plan` 的 Worker 有全部的工具，方案定了 Router 直接对它说「开始实现」）。

**用户由此想到的另一个功能，放进备选：创建 Worker 时指定一个已有的 Worker，让新的接续它的工作。** 用那个已有的 Worker 的简报来创建新的。用处：Coordinator 发现某个 Worker 的工作上下文值得作为下一个的参考；以后要做「Worker 的 context 到了上限、需要重新来」时，也用得上这条线。

（现在的底座里已经有它的一半：换 session 时给同一个 Worker 拼的简报，见 `12-sessions-clock-faults.md`。这个想法是把同一份简报用来开另一个 Worker。D203 的换 Model 也在这条线上。）

## 条目 22：界面上的三项

### D207 Thread 跟随是默认行为；Workers 列表显示正在做什么

来由：`research-antigravity-swarm` 第三节。都是界面层面的，不动 foundation。

| # | 提议 | 结果 |
|---|---|---|
| a | 按某个 Worker 或 Task 过滤 Thread | 备选 |
| b | Thread 的「跟随」开关 | 融入，做成默认行为，不加开关 |
| c | 过滤视角下的「New」未读分界 | 备选，随 a（已有「上次看到这里」） |
| d | Workers 列表里 `working` 的那一行显示它正在做什么；非默认的模型标出来 | 融入 |
| e | 快捷键在要用户处理的事之间循环跳转 | 否定，不进备选（用户定） |

- **b**：停在底部时新内容自动跟着滚；往上翻了就不拽，底部出一个「有新内容」的提示，点了回到底。几个 Worker 并行时 Thread 涨得快，这个行为必须有。
- **d**：`working` 的 Worker 第二行优先显示它正在做的那一步和这一步持续了多久。是 `what-is-vibench.md` 说的不点开就看到最要紧的信息；和 D197 配套（停滞看多久没动静，用户自己也看得出是在忙还是卡了）；数据现成，session 底部已经显示着。用了和默认不同的 Agent 或 Model 时在这一行标出来（D202 鼓励跨模型验证），相同时不显示。
- **a**：想看一个 Worker 的来龙去脉，点进它的 session 就能看，每条回复有「在 Thread 里看」。过滤多出来的是只看 Router 怎么处理它的那几块，不急。留在 `prd.md` 第 11 节。

落在哪：`prd.md` 5.5、5.6、第 11 节；`ui/02-work.md`、`ui/03-workers.md`。画布之后迭代时画。

## 条目 23、24、25

### D208 快路径和长路径不写；产品坐标不记；四项不采纳照旧

> [2026-12-15 的调整](../../plans/2026-12-15-router-roles-and-planning-first.md)补了直接实现与先规划的分界。两种 Router 模式都看做法是否已定，结果明确的单处小改可直接做。模式仍由用户选。

**条目 23，快路径和长路径的提示词惯例：否定。** 原文要在 Router 的提示词里把两条路做成明确的惯例（指令明确的直接并行开 Worker；模糊的、跨天的交给 `advisor` 建 Task 树、用 `isolated`），防止模型把简单的并行任务跑重。担心是对的，但已经被盖住：什么该交出去由 D185 的定义管；用户在 D190 明确不要「怎么拆要交出去」这类会干扰 Router 判断的话，分成两条有名字的路径是同一类规定，而且更重；Task、`advisor`、验证本来都是需要时才用（`09-task.md`「什么时候建 Task 是引导，不是限制」保留）；「长路径用 `isolated`」不成立，模式是用户选的（D187）。

**条目 24，产品坐标（落在 Swarm 和 Teamwork 之间）：不记录（用户定）。** 我建议在 `prd.md` 第 9 节的对比表里加一行。用户的话：这产品以后还会变的，而且没啥实际参考价值。

**条目 25，原文自己列的四项不采纳：都确认。**

| # | Swarm 的做法 | 为什么不要 |
|---|---|---|
| 1 | 只有消息板，没有结构化的状态 | 五个 component 是这个产品的立身之本 |
| 2 | 额度用完就永久挂起 | 有 `waiting_system`，额度恢复了自己接着跑 |
| 3 | 用一个模型当 monitor 盯停滞 | 用程序检查（D199），不花 token，也不多一个越过 Router 喊话的角色 |
| 4 | Graph 页：成员互相提及的关系图和回放 | Router 居中的星型，画出来没有信息量 |

## 这一轮的结论

### 25 个条目的结果

见开头「议程」那张表的最后一列。融入、备选、否决各有哪些，按想法列在 `archive/README.md`。

### 设计的纲领从两条变成五条

D42、D53 之外加了三条，都写在 `foundation/01-overview.md`：

- **D185** 重大决策交给有界的 Worker session。分工的依据是一条 session 活多久，不是它看不看得见项目。
- **D186** 没有判断成分的事归程序。
- **D189** component 和数据结构是工具，不为它们追求强控制。

用户在这一轮反复用到的两个判断，往后做设计时照着用：

- **少往提示词里加会影响 Router 判断的话。** 给定义，不列情形、不举例（D185）；不写「怎么拆要交出去」（D190）；不写快路径和长路径（D208）。
- **不需要 Router 处理的事不叫醒它，但用户要实时看得到。** Thread 是给用户看的时间线，送给 Router 的是它的子集（D191、D193）。反过来，Worker 正常结束的回合一律叫醒 Router，不为「是谁引起的」做判断（D205）。

### 改了名的

| 原来 | 现在 | 决定 |
|---|---|---|
| `leader` role、Leader | `advisor` | D188 |
| Purpose | `charter` | D200 |
| `worker.signal`（笔记里的） | `worker.message` | D193 |

以前各次 brainstorm 的记录不改，读的时候对应过来。

### 对既有文档的改动

| 文档 | 改了什么 |
|---|---|
| `foundation/00-terms.md` | `advisor`、`charter`、name、`features`、Router 的模式；`stalled` 只用于 `working`；`kind` 多了 `worker.message`、`worker.call`；Thread 和 Task 的定义 |
| `foundation/01-overview.md` | 新的两节：「谁做什么」（D185、D186 的分工表和重大决策的定义）、「设计的纲领」（五条） |
| `foundation/02-modules.md` | 没有改 |
| `foundation/03-sessions.md` | 第一版的范围加了回合中送达、turn end 时的 git 观测 |
| `foundation/04-mcp.md` | 每个 Worker 都连；工具按登记的 role 和开关派发；Worker 的写操作和 `notify_router` 在入口处记；Codex 挂 HTTP MCP 未核实 |
| `foundation/05-composer.md` | 启动参数表里 Router 分成两行；新的一节「Worker 的第一条输入」；之后的输入带 Task 的 ID 时附上 Task 的内容 |
| `foundation/06-workspace.md` | Router 的目录看模式；分工写在 `charter` 和 Task 里；「以后」加了托管 worktree 的契约 |
| `foundation/07-coordinator-worker.md` | Coordinator 多了模式和 `features`，Worker 多了 Task 开关；新的几节：名字和 `charter`、Router 的模式、`features`；`advisor` 不再是单例；停滞的表重写 |
| `foundation/08-thread.md` | Thread 是给用户看的时间线，有不送给 Router 的 entry；`kind` 的表加了两种和「叫醒 Router 吗」一列；看不懂截断的回复时先追问本人 |
| `foundation/09-task.md` | 重写：谁能建、内容不改只能 `dropped`、级联、`done` 必须带 entry、交给 Worker 的做法、Worker 动了 Task 之后 Router 怎么知道 |
| `foundation/10-components.md` | 谁能读；Worker 读到的 Status 不带 entry；Question 的时钟；Artifact 和证据 |
| `foundation/11-main-loop.md` | 「到 Worker，再回来」重写；新的一节「Worker 在回合中」；正常结束的回合都叫醒 Router、被打断的不叫醒 |
| `foundation/12-sessions-clock-faults.md` | 时钟从两种变成五种：提醒、停滞、空闲的提醒、Question 的时钟、全局静默 |
| `prd.md` | 3、5.1 到 5.9、6、7、8、9、10、11、12。5.2、5.3、5.9 重写；验收标准第 14 条重写，加了第 28 到 35 条 |
| `ui/00-layout.md`、`02-work.md`、`03-workers.md` | 改了词；新定的、画布上还没有的标了「没画」 |
| `ui/README.md` | 「还没画的」加了 brainstorm-9 之后要补画、要改的清单 |
| `alternatives.md` | 新建。九条备选的想法 |
| `archive/` | 新建。两份笔记移进来并标了消化结果，`README.md` 按融入、备选、否决列了每个想法 |

### 按建议写、用户没有另外表态的

- D187：内置工具的调用还用 `router.call` 这个 `kind`、只存工具名和关键参数；简报里连着的合成一行。
- D194：字段叫 `features`、界面上写「实验功能」；默认都开；创建后不改。
- D204：git 的事实包含哪几样、看的是 Worker 登记的目录。
- D205：原文里「提示词约定 Router 默认只观察、不插手」那半句没有写进 `prd.md` 5.9。

### 没有消化的

`research-automations-and-fleet.md` 不在这次的两份之内，没有动。它第 2 节的批评在 D185 里回应了；别的三节（Router 重试的副作用账本、确定性事实核验、Memory 分层和硬护栏）还没有讨论，其中「turn end 附 git 的事实」已经因为 D204 进了第一版。它还留着一个问题：Router 是否坚持用 Sonnet。

## 备选清单

讨论过程中记的。已经整理成 `alternatives.md`，以它为准。

| 想法 | 出处 | 为什么现在不做 |
|---|---|---|
| 打断并发送：一个工具里打断当前的 turn 并递进新的话 | `architecture-refinements` 2.4 第 3 档，D195 | 只是少一次工具调用；打断和发话分成两件事更好 |
| Worker 配对：成对创建、互相通信，含把一条回复的全文直接转给另一个 Worker | `research-antigravity-swarm` 建议 3，D201 | 两件事一体，要做一起做；做时带开关。会打破「每个 Worker 的 turn end 都先到 Router」，要维护配对和轮次 |
| 标 `done` 时带更多种 evidence（文件路径等），在 Task 上浏览证据；证据可能是 Artifact 的一类 | 用户，D202 | 规划 Artifact 时一起想 |
| 运行中给 Worker 换 Model 或 Agent，名字和记录不断 | `research-antigravity-swarm` 建议 4，D203 | 第一版归档重开就能做成；以后做很便宜（换 session 时同时换快照） |
| worktree 的支持：创建 Worker 时选共用目录或托管的 worktree；归档前程序确认改动已合入，否则警告 | `research-antigravity-swarm` 建议 5.1，D204 | Worker 自己会开 worktree；做托管时必须带上「归档前已合入」这条契约 |
| Worker group：一次开一组同类的 Worker，界面上按组折叠 | `research-antigravity-swarm` 建议 5.2，D206 | 调几次创建就能做成；多出来的只有界面的折叠，可以先按名字的前缀折 |
| 接续一个已有的 Worker：创建 Worker 时指定一个已有的，用它的简报来开新的 | 用户，D206 | 现有的换 session 简报是它的一半；和 D203、「Worker 的 context 到上限后重新来」是一条线 |
| 按某个 Worker 或 Task 过滤 Thread | `research-antigravity-swarm` 第三节，D207 | 点进 Worker 的 session 已经能看它的来龙去脉；画布上迭代时再定 |
| 检测 harness 层面的连续失败（反复重连大模型、接口报错），让 Router 知道 | `research-antigravity-swarm` 建议 1，D197 | 二期。要先调研各个 harness 报失败的方式 |
