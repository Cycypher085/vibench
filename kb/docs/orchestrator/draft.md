我觉得我也可以开发一个类似 Neon Orchestrator 模式的东西给 Claude 用。具体逻辑如下：

1. **角色分工**：由 Opus 作为 Orchestrator，负责整体规划，包括代码结构、模块划分、文件变动及每个文件的具体职责。
2. **任务分配**：Orchestrator 将任务分批分配给 Sonnet。Sonnet 接收的是单个任务及其宏观描述，明确具体要修改的文件、实现的功能，并严格遵循既定的约束和接口定义进行编写。Sonnet 不承担架构设计、模块拆分或接口设计等创造性工作，仅根据给定的逻辑执行编码。
3. **中间件与进度管理**：由于采用类似蜂群的逻辑分批执行，返回的结果不能同时全部发送给 Opus，否则消息量过大。因此，需要引入中间件记录每批次的结果。Opus 定期查看中间件以了解整体进展，并在合适的时候安排新的 Agent 进行验证和验收，最后统一观察完成情况。

这套逻辑与我们之前设计的 Coordinator 有所不同：Coordinator 是更抽象、高层面的协调者，可处理任何任务；而 Orchestrator 是专门针对代码工作的编排和协调，接收的是明确的任务（如 Plan 中的 Tech Design 部分或 Spec），并将其分配给合适的 Sonnet 执行。

不过，进一步思考后发现，Orchestrator 本身并不需要使用特别强的模型。既然我们最依赖的是其编排能力，而 Planning（规划）本身可以与编排分离，那么完全可以独立使用一个简单的 Opus 对话进行代码层面的规划。规划完成后，让 Opus 调用 Orchestrator 工具，将任务分配给蜂群执行。此时，Orchestrator 可以由一个简单的 Sonnet 加上蜂群中具体写代码的 Sonnet 组成，这样在逻辑上就没有问题了。

目前看来这个思路可行，但后续还需要配套一套 Evaluation 测试进行横向对比。我们需要用不同的手段完成同样的任务，例如直接用 Opus 写与使用这种 Orchestrator 模式写，对比两者的 Token 消耗、成本以及完成质量。

最终，Orchestrator 可以和 Coordinator 接入在一起。Orchestrator 可以作为一种 worker，专门用来执行代码工作。不过，这个约束的范围还要再窄、再明确一点：它用于在已经有了清晰的规划、明确的需求、明确的设计以及明确的模块拆分之后，根据计划来派发代码的执行任务。

当然还有另一种做法，即 Orchestrator 不作为某种特定的 worker。我们写代码的 worker 仍然可能是一个简单的、默认的、没有特殊提示词的 worker。但是，worker 在写代码的时候——就像我们在其他会话中写代码一样——可以使用到 Orchestrator 的功能。

Orchestrator 也是我们可以整合到 Vibe Coding 中的一个功能，它是一个灵活独立的功能。它既可以支撑 Vibe Coding 所调用的 Agent 在工作时去写代码，也可以直接作为一个 MCP 工具，在用户日常直接使用 Agent 的时候提供这种蜂群编排，从而使用低成本模型高质量地完成代码工作。

---

无意中发现一个工具，它跟我们的思想还是挺接近的。看来再次印证了我之前的想法：想法大家都有，能做出来才是真的。
https://github.com/JialaoLiu/dsh-baton/blob/main/README.zh-CN.md
