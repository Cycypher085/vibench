## 重构「阶段」，进一步解耦 session 侧栏

之前我们引入了一个概念，即 Issue 下面可以执行多个 Agent 会话，且每个会话可能归属于不同的阶段（如目前的 Planning 和 Execution）。但这带来了一个问题：这种设计将阶段限定死了，不具备可扩展性。

当我们想要增加新的阶段（如 Acceptance 或 Merge）时，必须修改代码和逻辑。更关键的是，根据任务类型不同（例如是否为 Worktrade），可能决定是否需要 Merge 阶段。甚至存在更严重的情况：当某个阶段（如 Executing）结束后发现问题需要返工，我们需要再增加一次 Executing 并配合一个 Testing，而现有机制完全无法支持这种情况。

因此，我越发觉得需要设计一个足够灵活的机制，将目前写死的 Planning 和 Execution 迁移过去。具体方案如下：

1. **接口定义**：Issue 本身开放一个用于创建阶段并执行会话的接口，暂定名为 `Create Phase`。
2. **参数传递**：
   - 第一个参数是 Phase 的名字，可以随意指定，而非写死的枚举值。
   - 第二个参数是该 Phase 的 Agent 运行所需的各种参数整合。
3. **线性结构**：Phase 具有线性性质，新的 Phase 始终排在旧的后面，类似于时间线或 Log。当遇到问题解决不了时，就增加新的 Phase 开启新会话来解决，而不会去修改旧的 Phase。

接下来设想一下 UI 的重构，以 Workbench 为例：

1. **右侧 Session 栏解耦**：最右侧的 Session 栏变成一个随时可开可关的独立组件，与 Issue 相关逻辑解耦。点击 Session 即打开，不再与其他东西关联。原先显示 Planning 和 Execution 的 Tab 将被移除。
2. **中间栏 Phase 展示**：原先的 Planning 和 Execution 变为 Phases 信息，放置在 Issue 详情的中间栏。顶部可以看到 Issue 已执行了几个 Phase，当前处于第几个 Phase。
3. **Phase 视觉风格**：采用类似 Vim 状态条的风格，各个 Phase 并排在一行里，小块之间用大于号（>）分隔，营造递进感。
4. **Phase 交互详情**：
   - 点击某个 Phase，下方显示一个小型 Session 卡片，包含 Session 的初始消息（占一行，超出省略）、总 Turn 数以及最终结果。
   - 若 Session 正在进行，通过接口获取实时信息，在卡片最下方滚动更新最新一条消息或状态（如正在调工具或更新消息）。
   - 再次点击 Session 卡片，则在右侧打开该 Session 的完整详情。

关于 Phase 的启动逻辑，我们将旧的 Phase 创建逻辑搬迁到新接口上：

1. **初始创建**：如果 Issue 一开始选择做 Plan，则创建 Planning Phase；否则直接创建 Execution Phase。
2. **顺序衔接**：如果先做了 Plan，随后在执行时，会在 Plan 后面接续一个 Execution Phase。
3. **自动验收**：适配此前想做的验收功能。如果 Issue 制定了验收标准，Execution 结束后会自动启动一个验收 Phase，使用验收标准进行复核。

这样既保证了业务逻辑一定程度的标准化，又使 Phase 本身成为一个开放的接口。

最后考虑异常处理：如果验收失败或 Execution 失败，需要人工干预。我们在 Issue 详情卡片的 Phases 显示区域最右侧提供一个“加号”或“创建”按钮。点击后可向后创建一个新的 Phase，在弹窗中选择 Phase 名称及想要达成的目的等信息。

关于 Agent 的工作机制：不同 Phase 之间的 Agent 工作需要 Issue 侧的信息支持。因为 Issue 作为 single source of truth，包含了附件、原始目标需求、提示词、制定好的 Plan 以及验收条件等。当进行到后续的某个 Phase 时，Agent 不能孤立工作，而是应该具备获取 Issue 其他所有相关信息的能力。因此，我们需要增加一项工作：为 VI Bench 专门开发一个供 Agent 使用的 CLI。通过这个 CLI，Agent 可以获取 Issue 的详情、Issue 下的 Phase 数量及各 Phase 的情况、Issue 的 Plan 以及 Attachment 等信息。

此外，在每一个 Agent 启动之前，我们注入的提示词中还应包含当前的 Issue ID 和 Phase 信息。这样，Issue 就可以利用这些信息在需要时厘清自身状况，查询更多信息，以便做出更好的决策并更高效地工作。
