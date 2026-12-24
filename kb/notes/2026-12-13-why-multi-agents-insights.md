---
created: 2026-12-13
status: unused
used_in:
  - kb/plans/2026-12-19-worker-messages.md
tags:
  - multi-agent
  - coordinator
  - bot
  - sessions
  - research
---

# 《Why We Need Multi-Agents?》读后启发

来源：Patrick，[Why We Need Multi-Agents?](https://youngy620.github.io/blog/why-multi-agents)（2026-04-01）。本文结合 Vibench 当前的 Coordinator 实现与规划中的 Bot / Deck（[01-overview.md](../docs/coordinator/foundation/01-overview.md)、[14-bot.md](../docs/coordinator/foundation/14-bot.md)、[13-deck.md](../docs/coordinator/foundation/13-deck.md)、[prd.md](../docs/coordinator/prd.md)），梳理文章对我们的印证、可落地的启发，以及不该照搬的盲区。标「推测」的为尚未调研实现细节或未经实测的判断。

## 文章核心论点

- **多智能体 ≠ 一次性 sub-agent**：Sub-agent 本质是带推理的工具调用，用完即毁；真正的多智能体是拥有**持久上下文**和**领域专长**的独立智能体之间的协作。
- **分工的本质是上下文分治（Context Sharding）**，而非并行加速或角色扮演：
  - **信息论（注意力稀释）**：softmax 输出是加权求和而非 argmax，大量弱相关 token 累加的噪声会淹没少量信号；同时无关上下文会引入虚假相关，增大条件熵 $H(Y \mid X_R, X_N) > H(Y \mid X_R)$。
  - **函数逼近论（上下文 = 离散参数）**：单个全局上下文面对“局部简单、全局复杂”的问题容易同时遇到高偏差与高方差；分片上下文对应 MoE 的多个局部专家，而**共享摘要层**对应 MoE 的**软分区**。
- **更强模型不会消灭分工，只会拉粗分工粒度**：单 agent 端到端边界扩大后，需求也随之上升，信息密度墙会在更高层次重现。
- **分布式系统视角（CAP）**：上下文分片已经锁定 P（分区），只能在 C（串行强一致，如瀑布流编排）和 A（异步高可用，最终汇总）间取舍。作者倾向 AP。
- **批判“AI 社交平台”**：人类需要聊天、拉群是因为大脑不透明、无法直接读对方记忆；Agent 的上下文是序列化的，直接读取对方上下文与发消息询问在信息量上等价，且不污染对方上下文、不浪费 $O(n^2)$ 通信 token。
- **方案方向**：**黑板模型（Blackboard） + 渐进式披露（Progressive Disclosure） + LLM 逐层语义路由**（在 `resume` / `fork` / `new` 三者间做决策，不依赖脆弱的向量相似度）。

---

## 一、对 Vibench 现有设计的印证

1. **禁止 Worker 间直聊 + 共享 Component 黑板**：Worker 之间不互发消息，通过 Status / Tasks / Decisions / Flags / Artifacts 共享高层状态，并用 `list` / `read` 按需拉取细节——这正好是黑板模型 + 渐进式披露 + 软分区摘要层。
2. **Router 默认 `isolated`、定期换 session、重大决策交给有界 Worker（D185）**：我们从实操总结出超长 session 后期判断力下降；文章从注意力稀释和条件熵给出了理论解释。`isolated` 模式本质上是在保护 Router 的信噪比，避免代码库噪声淹没调度信号。
3. **产品重心上移到 Coordinator → Bot → Deck**：对应“模型越强，分工粒度越粗”。与其在单个任务里硬拆细碎流水线，不如把精力放在跨天协作（Coordinator）和跨周项目级运维（Bot）上。

---

## 二、对 Vibench 的 4 个具体启发

### 1. 给 `packages/sessions` 和编排层补上 `fork` 原语

文章把路由动作归结为 **`resume` / `fork` / `new`** 三选一。Vibench 目前只有“继续给现有 Worker 发话（`resume`）”和“新开 Worker + 简报冷启动（`new`）”，缺了 `fork`。

典型高收益场景：
- **探索完成后并行分化**：`advisor` 或探索 Worker 花了大量 token 读透复杂模块后，需要同时推进两条改动或对比两套方案。`new` 要重读代码（慢且贵），全塞给原 Worker 又会污染上下文且无法并行。基于已有 session 分叉（如 Claude Code 原生 `--fork-session`，还能复用前缀 KV cache）可以低成本复制已预热的领域上下文。
- **Bot 的“提前行动”试错**（[14-bot.md](../docs/coordinator/foundation/14-bot.md#驱动trigger)）：从已有上下文分叉出去做一次实验性修复，有价值则交付，无价值直接丢弃，不污染主线。

> 推测：可先调研 Claude Code 与 Codex 对 session fork 的实际支持与限制；如果 `packages/sessions` 把 `fork` 做成可选原语（不支持的 harness 退化为 brief + 新开），在节省重复探索开销和提升初始信息密度上收益较大。

### 2. 跨 Worker 的渐进式只读上下文检查，减少“传话”和打断追问

文章指出，直接读取序列化上下文可以替代打断式的来回提问。

目前 Vibench 里（[prd.md](../docs/coordinator/prd.md#52-参与者)）：
- Router 看不到超长回复全文时，靠“追问原 Worker 或交给 `advisor`”；
- `review` / `verify` 或接棒的 `execute` Worker 想了解前任为什么排除某个方案、踩过什么坑，只能靠 Router 转述、Task notes 或读最终代码，看不到推理过程。

可演进方向：给 `advisor` / `review` / `verify`（以及按需给 Router）提供**三层渐进式只读工具**去查另一条 Worker session 的轨迹，而不是唤醒原 Worker：
1. 回合清单（输入、改动文件、结论摘要）
2. 指定回合的回复全文与工具调用摘要
3. 指定某次 tool call / 片段原文

这样既避免唤醒/恢复已归档或忙碌的 Worker，又不污染对方上下文，同时避免 Router 充当“有损传话筒”。（落地时需守住现有“用户在 Worker 会话内私聊对 Router 隐藏”的边界。）

### 3. 破局 Bot 的长期记忆：从“单条越压越薄的全局 Thread”转向“持久领域专家分片”

[14-bot.md](../docs/coordinator/foundation/14-bot.md#没定的留给-bot-那一轮) 的头号未决问题：

> “简报从 Thread 拼出来、从最早的压起，运行几个月之后早先定下的规则和偏好会被压掉；Status 只有一个 `goal`，Task 是为一次协作设计的。”

Coordinator 有终点，Worker 全部有界任务化是对的；但 Bot 长期运行，如果仍靠一条全局 Thread + 单份简报压缩，必然撞上单窗口信息密度墙。

候选方向（推测）：
- Bot 内部按关注面/Routine 维护若干**持久领域分片**（例如 `ci-release`、`user-feedback`、`architecture-conventions`），每个分片保持小而精、高信噪比的知识与历史上下文，避免几个月前的规则被流水账挤出窗口。
- 新 Trigger 进来时走**渐进式语义路由**：先看高层目录（领域分片、活跃 Coordinator、近期 Topic），由 LLM 逐层决定路由到现有 Topic / Coordinator、`resume` 某个领域专家、`fork` 出一份上下文试探，还是 `new` 一个短期 Worker / Coordinator。

### 4. 用 CAP 视角解开 Router 串行循环的瓶颈

[14-bot.md](../docs/coordinator/foundation/14-bot.md#没定的留给-bot-那一轮) 已点出隐忧：Router 是逐个 batch 串行处理的，如果语义层过滤和重任务都跑在主 Router 上，用户随口问一句也要排队。

按 CAP 视角，**强一致（C）只应留给改变全局状态的极小核心，其余全部剥离保持高可用（A）**：
- **留在串行 Router**：写 Status / Decision、分派 Task、启停 Worker、汇总对外回复。
- **剥离到并发 AP 通道**：
  - Bot 的语义层过滤、事件归类、Topic 匹配，用独立、便宜、无状态的并发调用完成，不占主 Router 队列；
  - 用户的纯只读进展询问，可探索走只读快通道（基于当前黑板快照直接作答），不阻塞在重决策 batch 后面。

---

## 三、文章的 2 个盲区（不要被带偏）

1. **“直接读对方上下文”与前文信息论存在内在张力**
   Coding Agent 跑几十轮 tool call 的原始 session 里，绝大部分是试错日志、报错栈和冗长文件内容；裸读原始 transcript 恰恰是在向读取者注入噪声。因此 Vibench 的 `Artifact`、`Task notes`、`Decision` 和 `handBack` 总结不是多余抽象，而是**熵减压缩层**。跨 session 读取必须坚持分层摘要与按需下钻，不能裸倒原文。
2. **低估了真实工程里的人机控制面成本**
   文章推崇让协作机制完全在 AP 黑板上涌现、反对结构化约束。但在真实开发里，Agent 会改代码、花真钱、卡死或跑偏，用户需要随时在桌面或手机上快速拍板。Vibench 的**程序层兜底（五种时钟、git 观测、成组 Question 面板、Artifact 快照）**是在“Agent 间轻量 AP 协作”之上补齐了“人类可观测的控制面”，这是理论文章没有面对的工程现实。

---

## 后续可展开的议题

- **Bot 设计轮**：把“持久领域分片 + 渐进式语义路由 + 过滤/只读通道与串行 Router 解耦”作为候选输入带入 `14-bot.md` 未定项的讨论。
- **`fork` 能力调研**：实测 Claude Code / Codex 的 session fork 行为（含恢复、MCP 配置、KV cache 命中），评估是否加入 `packages/sessions`。
- **跨 Worker 只读轨迹工具**：在真实项目走查中观察 Router 追问 Worker 或交接失真的频率，决定是否补这一组 MCP 工具。
