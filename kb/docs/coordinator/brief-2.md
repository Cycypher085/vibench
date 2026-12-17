@kb/docs/coordinator/AGENTS.md 开始进行 Brainstorm 2 的讨论。我不会完全按照刚才记录的议程进行，而是要提出几个新的问题一并考虑，并以这些新问题为主。

**第一件事是 Multi-Agent。**

我们之前的原始需求参考文件中应该提到过这一点：R-A-F-T 是目前比较流行的 Multi-Agent 架构。它的逻辑是创建多个不同角色的 Agent，在一个 Chat 里面 @ 不同的 Agent 去做不同的工作，让 Agent 之间可以相互通信。

我之前一直在思考这件事情跟我们的差异，现在我想明白了：我们与他们之间并没有本质差异。Raft 这个 Multi-Agent 的理念完全可以借鉴并放到我们的系统中，且天然适配。原因如下：

1. 我们现在会起 Worker Session，而每个 Worker Session 都有自己的 purpose。
2. 我们会给每个 Worker Session 一个名字，这个名字在一次 Coordinator 会话之中必须是唯一的。
3. 这个名字既代表它要做的事情，也代表它的角色。Worker Session 本质上就是一个 Agent。
4. 我们的 Router 做的事情就是协调 Agent 之间的工作和通信。

所以，本质上我们做的就是 Raft 的事情，只不过看待问题的视角不同。我们没有打算让某一个 Agent 的角色始终存在并将其“人物化”，我们是“角色化”的。一个 Agent 就是一个 Worker，它是跟随任务而起的。我们更加看重的是“它是干什么的”，而不刻意为它安排所谓的某个角色（如 Product Manager、Developer）的提示词。因为 Agent 本身具备足够强的通用能力，它只需要知道要做什么，自然就会发挥那部分能力，不需要通过提示词教它某个角色该怎么做。

因此，我们可以把它的核心理念拿过来。这一点需要写在我们的设计理念之中，并思考它对现有讨论和设计的影响。

**第二件事，基于 Multi-Agent 的理念，我们需要定义一些固定角色的 Worker。**

这点与 Raft 相似。我们在做 Vibe Coding 常规功能开发时，已经定义了一些常用的 Worker 类型，这些都是总结出来的实践经验：
1. 专门做 Design 的 Prompt
2. 专门做执行的
3. 专门做规划的
4. 专门做 Review 的

Coordinator 的提示词中会包含这些可启动的 Worker 类型，这包含了一定的方法论，而不是一个纯粹 headless 的协调者。虽然我们希望它尽可能宽泛，但目前的核心目标还是让它胜任软件开发工作，同时也保持足够的通用性。

这次为了开发 Coordinator，我们需要增加一个新的角色叫 **Leader**。

Leader 的存在意义，是将之前由 Herder Coordinator Skill 承担的读取所有相关信息和上下文、做决策判断、甚至做部分设计规划的功能，从 Control Loop（即 Router）中解耦出来，分配给一个专门的 Worker。这就是我们最终与之前使用 Coordinator Skill 的差异：我们把“大脑”从 Router 中拆离了出来，现在叫做 Leader。

在 Brainstorm 1 时我们探讨过这样一个场景：
1. 用户给 Router 一个任务（例如开发某个东西）。
2. Router 因为缺乏 Project 的太多上下文，第一反应是去找 Leader。
3. 如果没有 Leader，就需要创建一个 Leader 的会话，把用户的语言文字作为输入发给 Leader。
4. Leader 负责判断该干什么，如何拆解任务，分几步做，以及需要启动哪些其他 Worker。
5. Leader 可以通过 MCP 提交信息，维护 Task List、Decision Log、Blockers 等组件。
6. Leader 把这些信息返回给 Router，Router 才能去执行并开启新的 Worker 任务。

为什么我们不直接让 Leader 和 Router 在一起？本质还是在于抽象。虽然看起来多了一层（Leader 先向 Router 汇报，Router 再开新会话），增加了一次往返，但至少 Leader 是可以关停和更换的。即使 Leader “死”了也没关系，因为 Leader 持续维护的 Coordinator 会话生命周期中的所有信息（包括 Status、Task List、Decision Log、Blockers 等成果）都记录在各种组件里面。

回顾之前用 Herder Coordinator 做大型任务规划协调时，我们会在 temp 目录下专门建一个目录，放各种 Markdown 文件来集中保存会话相关信息。而在我们的 Coordinator 系统中，这些信息将变成由数据库存储的一系列数据对象组件，并通过 MCP 方式让 Leader 和 Router 进行读写操作。

同时，因为这些组件做好了抽象，在做界面展示时会更加清晰，而不是局限在文件系统中无法对外展示。结构化的数据天然具备渲染成优秀 UI 组件的能力。我们说过，AGENT 系统的最大瓶颈不在智能，而在于怎样提供一个 UI，能够让人更好地进行工作。


**第三件事情是关于 Thread 的定义，包括一个澄清以及对 Thread 协议的思考**

在 Brainstorm 1 的结果中，我们提到 Thread 是 Worker 或 Router 会话背后的抽象。但我重新思考后认为，Thread 应该仅作为 Router 的抽象。Worker 其实不需要这个概念，因为我们可以直接通过其对应的 agent harness 获取信息：了解它的 harness 是什么，然后取出它的 transcript。具体来说，就是把原始的 Session 拿出来，去掉工具调用或 sync 信息并进行压缩，变成纯文本的 transcript，以便进行回溯。我们可以将此作为一个内置能力提供，方便基于此做总结，并将数据附加在记录每个 Worker 的数据库表格条目中。

那么，Thread 应该是什么呢？

我们希望 Router 的执行体是可以更换的，它最核心的属性是一个抽象的生命周期。因此，从一开始我就不希望把它绑死在某一个 agent harness 上。也就是说，它可以被任何 agent harness 执行，但这还不够。注意，如果只是让 agent harness 可以执行，只需要在启动时做到兼容即可（即之前提到的用 prompt 加上 MCP tools 以及各种参数控制，使得一个 agent harness 在运行时成为 Coordinator）。但这不够，设想一下，如果我们以后要用自己开发的 agent 库，或者用手搓的 agent harness 来运行呢？

当然，这些都不是最终目的。真正重要的是我们要让这个抽象的数据掌握在我们自己手里。因此，我觉得 Thread 代表的就是 Router 在整个时间线中的所有消息。它是独立于运行 Router 的 agent harness 自身的 Session log 的，是我们自身记录的一个完整的运行记录。这包括：
1. 初始的用户消息
2. 每一个 Worker 发给它的消息
3. 它所调用的 MCP 等信息

这样做可能会丢失运行 Router 的那个 harness 自身的思维链（thinking chain）以及它可能调用的其他工具等。但是：
*   首先，思维链我们其实不太需要，我们只需要看过程。
*   其次，因为我们只给它提供了 MCP 工具，所以我们非常清楚它哪一刻调用了哪个 MCP。

对于我们的 server 来说，我们有完整的途径知道所有数据的来路：用户的发送、Workers 向它传递的消息，以及它自身对 MCP 的调用和 MCP 的返回。因此，我们这边就有它完整的会话记录。我之前多次提到“Coordinator 的会话”或“Router 的会话”，其实指的都是这个东西。现在，我们正式把这个东西叫做 **Thread**，指的就是我们自身对于 Router 执行过程的抽象和记录。

好，那我们就需要对 Thread 进行专门的设计，也就是我提到的 Thread 协议。

所谓的协议，是指进入 Thread 的数据——包括用户输入、Worker 输出以及 MCP 数据——都必须具备特定的格式。其目的是让底层运行它的 agent harness 能够清楚地感知发生了什么。

具体而言：
1. **Worker 消息**：不能仅包含纯粹的消息内容，必须带上 Worker 的名称或其 identifier，以便明确信息来源。
2. **MCP 调用**：必须使用明确的特定格式来渲染数据，确保无论是 MCP 还是人在进行回溯时，都能清晰地识别消息来源。

只有这样，系统才能清楚地区分哪些消息需要明确响应（如用户消息），哪些仅作为下一步推理和思考的参考（如其他辅助信息），从而决定是进行回复还是继续执行后续逻辑。
