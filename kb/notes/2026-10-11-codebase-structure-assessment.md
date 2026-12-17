---
created: 2026-10-11
tags:
  - architecture
  - maintainability
  - code-review
---

# Vibench 代码规模与结构评估

面向决定下一阶段是否需要整理代码的维护者。结论：总体架构仍清晰，没有全库失控或普遍过度抽象的证据；局部状态编排、测试替身和兼容分支正在积累结构债。优先做几次有边界的整理，不建议全面重写。

## 范围与证据限制

- 评估工具：Codex，静态阅读、Git 历史、文件规模统计、导入关系抽查。
- 固定统计基线：`90bbdbb5453456b74cd7b30eb703890b08e530c3`。阅读期间工作区出现 Web sync/timeline 及其测试的其他改动，统计与建议不评价这些进行中的修复。
- 统计 Git 跟踪的 `apps/`、`packages/` 内 TS/TSX 物理行，含注释和空行；不含生成的 JSON Schema、迁移快照、依赖、tmp 和 experiments。CLI 位于 src，计入所属模块运行代码。
- Storybook、stories、story-kit、test 计入测试支撑；e2e/src、脚本及配置另列。不能用整个仓库磁盘体积衡量业务代码膨胀。
- 抽查 Server 会话服务、事件入库、恢复与交互、Agent 接口及 Codex 实现、Dispatcher 持久事件与驱动、Web 同步、提问表单、计划批注与 Storybook。
- 没有运行测试、浏览器或生产环境；本报告不作运行正确性、性能或完整测试覆盖率背书。导入图用正则粗查，列出的 Codex 环经源码人工确认；不声称全库无其他环。未使用圈复杂度分数。

## 规模及增长

| 运行模块 | TS/TSX 文件 | 基线行数 | 9 月 30 日行数 | 增长 |
|---|---:|---:|---:|---:|
| Server | 50 | 6,763 | 5,860 | 15.4% |
| Dispatcher | 22 | 2,607 | 1,859 | 40.2% |
| Web（排除故事支撑） | 84 | 9,321 | 8,494 | 9.7% |
| Protocol | 6 | 540 | 528 | 2.3% |
| 合计 | 162 | 19,231 | 16,741 | 14.9% |

9 月 30 日基线为 `32c9b3f7`。10 月 7 日可用末次提交 `a1fc9560` 的同口径合计为 17,027 行，到评估基线增长约 12.9%。同期引入第二个 Agent、模型选择和持久性修复，增量本身不足以证明浪费。

测试、故事及故事支撑约 30,187 行，另有工具/e2e 驱动及配置约 4,279 行。测试大于生产代码并非异常，特别是这个系统有大量进程、网络、回执和恢复边界；仍需避免用同一份假实现同时生成行为和证明行为。

自 10 月 8 日起，Git 路径触及次数较高的包括 `sessions/service.ts` 和 `sessions/ingest.ts`（各 8 个提交）、`entries.tsx`（7）、Web `api/types.ts`（6）。这是修改热点指标，不代表缺陷数量，也未扣除移动/整理提交。

## 值得保留的结构

1. Web / Server / Dispatcher / Protocol 的部署与职责边界明确，目录基本反映了这些边界。
2. Server 的 `AgentAdapter` 解释原生事件和交互；Dispatcher 的 `AgentDriver` 管进程与原生操作。两者有不同职责且已有 Claude、Codex 两个实现，不是为假想扩展设计的空壳。
3. Driver/Adapter registry 都很小，不需要为了少几个类撤销它们。未发现需要引入 DI 容器、通用工作流引擎、Repository 基类或动态插件框架的依据。
4. `event-log.ts` 管序号、确认、窗口与重发，`event-store.ts` 管磁盘记录和压缩。持久化、送达未知和退出协调是产品保证要求的复杂度，不宜当作冗余删除。
5. Server 的会话模块已经拆成 launch、recovery、requests、writes、ingest、continuation 等。问题是编排职责仍集中，不是完全没有拆分。
6. Web 的提问和批注有纯逻辑模块、草稿层及 Storybook；计划批注也已经拆成多个组件。这里不适合再按固定行数强制碎片化。

## 主要发现与建议

### 1. 高优先级：SessionService 的职责和状态入口过多

位置：`apps/server/src/domain/sessions/service.ts:122`，683 行，约 31.6 KB。

它同时承担列表读取、启动/恢复/发消息/打断、提问回答、计划审阅和执行、Dispatcher hello/event、自动恢复队列和并发排他。类中既有 `answering`、`resending`、`resumeQueues`，又有数据库事务与网关调用。`get`、`getRequest`、`listItems`、`getItem` 还调用 `repairQuestions`，读取可以触发修复写入和推送。

维护成本来自执行时序：改一条问题回答路径，要同时理解命令回执、原生事件、恢复、旧请求失效和并发保护。仅把方法搬到更多文件、传入一个巨大的 context，并不能解决这个问题。

建议：

- 保留一个薄的 SessionService 入口，优先按读取/历史修复、请求交互、恢复编排三个职责整理。
- 先写清每个状态转换由谁负责，以及事务、发命令、收回执的顺序；`pending / failed / unknown` 必须继续区分。
- 把读取时的历史修复命名和边界显式化；是否能取消，取决于是否能完成有验证的旧数据迁移。
- 并发锁与队列保留单一所有者；不要为了拆类复制锁或改变事务边界。
- 不建议直接套通用状态机库；先用状态转换表和现有行为测试定义边界，再抽取重复的具体操作。

### 2. 高优先级：Codex 代码的主要问题是密度与局部耦合

位置：`apps/dispatcher/src/agents/codex/driver.ts:87`；`apps/server/src/agents/codex/adapter.ts:1`、`view.ts:1`。

Dispatcher Codex driver 仅 237 行却约 16.4 KB，接近 Claude SDK driver 的 408 行 / 17.8 KB。很多语句把条件、赋值、回调、通知和错误分支压到同一行。CodexSession 同时管理 open、active/completed turn、pending request、send 队列、interrupt barrier、退出和回执判断。短文件不等于简单。

Server 的 Codex adapter 为 50 行 / 4.65 KB；view 为 59 行 / 3.99 KB。adapter 导入 view 的 deriveView，view 又导入 adapter 的 readRequest，形成真实运行时环。当前代码不据此认定有启动错误，但依赖方向不清楚，后续加入顶层初始化容易踩坑。

建议：

- 先人工展开关键分支、标出状态不变量，保留 send/interrupt/stop 的时序语义。
- 从 driver 分出模型目录与初始化/打开协商等清晰职责；active/completed/barrier 等相关可变状态继续由同一个 session 对象持有。
- 把 Codex `readRequest` 放到独立 `requests.ts`，adapter 和 view 单向依赖它。这是成本很小的明确收益。
- 收窄 `any`：对实际消费的原生消息建立局部判别类型/解析函数，保留未知原文。不要为此镜像 Codex 全部协议或再维护一个完整 SDK。

### 3. 中高优先级：Storybook 假 Server 已经成为第二份业务实现

位置：`apps/web/src/storybook/fake-server.ts:1`，1,075 行；`scenes.ts:1`，941 行。

FakeServer 不只返回 fixtures，还实现启动、恢复、发消息、提问过期、计划版本、审阅/执行、提示词拼装、延迟推送和状态更新。它已经拥有与真实 Server 重叠的业务规则。例如 detached 问题失效及执行计划的 prompt 都有自己的实现。

有状态假 Server 对交互故事确实有价值；风险在于真实规则改变后，故事继续测试旧规则且照样通过。拆文件能改善导航，但不会自动消除两份规则的维护成本。

建议：

- 拆为会话交互、计划/版本、项目/Issue 和推送调度等明确模块；scenes 按功能分类，保留薄入口。
- 将假 Server 的职责限制为演出 UI 需要的可观察交互；故障、回复和状态变化优先由故事显式指定，避免持续扩建完整业务模拟器。
- 选择少量关键 HTTP 行为做真实 Server / fake 的契约检查；业务正确性仍由 Server 测试与真实验收负责。
- 不让浏览器直接依赖 Server 的数据库/业务实现，也不把所有业务规则塞进共享包只为去重。

### 4. 中优先级：HTTP 契约、历史兼容和通用类型边界需要收敛

位置：`apps/web/src/lib/api/types.ts:1`、`apps/server/src/domain/views.ts:1`、`apps/server/src/agents/interface.ts:1`、`apps/server/src/domain/session-view.ts:1`、`apps/server/src/domain/sessions/continuation.ts:25`。

Web 手写 HTTP 类型，Server 另有输出视图类型，FakeServer 再实现行为。协议包共享的是 Dispatcher 通道，并没有消除 HTTP 契约的手工同步。

Web 的 agent、sessions 等字段仍为兼容旧 Server 而可选；Server 保留 claudeSessionId HTTP alias、readLegacyRequest 和旧数据推断。旧数据库可读与新 Web 连接旧 Server 是两种不同要求，不应默认永远一起保留。

另外，通用 RequestBody 定义在 Agent 接口里，domain/session-view 引用它，而 Agent 接口又引用 domain 的 ItemData、ViewContext 等；这是类型层相互依赖，不是运行时 bug，但共同领域类型的归属不够清楚。

建议：

- 明确支持的 Web/Server 版本组合，给旧接口兼容写退出条件；先集中转换到当前内部模型，再让普通业务少处理可选字段。
- 历史数据的兼容只能在迁移、备份及历史样本测试证明安全后移除。
- HTTP DTO 先选一个权威来源，加契约检查；跨模块频繁变更时再考虑独立的轻量 HTTP contract 包或生成客户端类型。不要让 Web 直接 import Drizzle 类型。
- 把通用 RequestBody、Question、ItemData 等归到明确的领域类型位置，让 Agent 接口消费它们，不为此创建全项目万能 types 文件。

### 5. 中优先级：几个 Web 文件可拆，但不是同等紧急

| 文件 | 行数 | 判断与建议 |
|---|---:|---|
| `features/timeline/entries.tsx` | 525 | 集中分发、消息、工具详情和生命周期渲染；按消息/工具/系统事件分组，Entry 保留简单 switch。 |
| `features/timeline/QuestionForm.tsx` | 509 | 同时有草稿、提交、移动端 tab、桌面布局；抽出回答控制 hook，再按布局分开。共享 Filling 概念合理，不必每个小组件一个文件。 |
| `lib/plan-review.ts` | 503 | 计划摘要、批注定位、审阅校验、版本导航和文案混在一起；优先把 reanchor 算法与版本选择分离。多数是纯函数，风险低于会话服务。 |
| `features/plan-review/use-plan-annotator.ts` | 420 | 第三方批注库桥接、DOM 几何、选区、节流和 React 状态混合；先隔离库桥接。 |
| `server/src/cli/session-inspect.ts` | 533 | 读取、解析、筛选与渲染职责可分；属于诊断工具，优先级低于核心链路。 |

批注 hook 中 `captureDocumentScrollListeners`（约 401 行）临时替换 document.addEventListener，以接管库注册的 scroll listener。它有性能原因并会恢复原函数；仍是依赖第三方实现细节的维护点，应集中到适配模块并保留升级回归检查。不能仅为删代码去掉节流。

Web 同步的额外复杂度部分来自 Server 推送不保留更新历史（已有 KI-18）。如果未来继续在客户端增加补读和合并特例，应评估服务端更新游标/版本序列是否能降低总复杂度；这属于协议和数据设计改动，不适合作为这轮小重构顺手做。具体收益需先测量，不承诺一定减行数。

### 6. 较低优先级：大测试文件应按行为组织，不应为了减行数削弱覆盖

`server/test/restart.test.ts` 1,233 行、`migration.test.ts` 1,194 行、`plan-review-requests.test.ts` 1,187 行；`dispatcher/test/sdk-driver.real.test.ts` 1,079 行；`web/.../QuestionCard.stories.tsx` 962 行。

这些多数承载大量独立场景，长文件并不等于长函数。建议按 Server 重启、Dispatcher 重启、请求恢复；或按数据迁移阶段拆分，沿用现有 support/harness。保持测试步骤可读，不用复杂通用场景 DSL 换取表面去重。真实 Agent 测试尤其要防止拆文件改变并行度与资源清理。

## 建议的实施顺序

1. **先做低风险、可局部验证的整理**：Codex 分支展开、requests 环解除；必要时隔离批注库桥接。目标是更容易理解，不是行数更少。
2. **集中整理修改热点**：SessionService 的交互与恢复编排、FakeServer 的职责。拆分前先确认行为测试覆盖关键时序；事务、锁与事件顺序不变。若涉及实际行为修正，先写失败测试再修复。
3. **做需要产品/兼容决策的收敛**：支持版本范围、旧数据迁移、HTTP 契约；只有客户端补偿成本持续增加时才设计更新游标。
4. UI 纯渲染文件和大测试文件可以在相关功能开发时顺手拆，避免集中制造大面积 diff。

验收重构不以文件数量或总行数减少为标准：看修改一个行为是否只需理解更少的职责、是否减少重复规则、状态是否有单一所有者。核心会话/Dispatcher 的实际重构仍需按项目要求做真实 Agent 验收；当前 next-up 中暂停或额度受限的补验不能因为本报告而标为完成。

不建议立即引入微服务、工作流引擎、DI 框架、万能 BaseService/Repository，或为两个 Agent 制作完整插件平台。也不建议设所有文件必须小于 200/300 行的硬门槛；500 行可作为人工复查提醒，同时检查高密度短文件和近期修改热点。

## 本轮产物

仅新增评估笔记。统计脚本在 `tmp/2026-10-11-structure-review/`，不属于产品代码；没有新增待办或 known issue（以上是结构建议，不是本轮证实的用户故障）。

## 对照 10 月 10 日结构扫描的补充

本节读取 `tmp/2026-10-10-structure-review/` 的 inventory.py/json 与 ast-review.mjs/json，并对照相关源码。目录没有文字结论；以下是对统计的解释。inventory 基线为 `5b21e5a`，与本报告原基线之间 apps/packages 无代码差异；但 AST 脚本读取当时工作区，未独立记录内容哈希，因此不能保证两个 JSON 是同一份快照。

### 应补进整理清单的热点

- **ControlDesk**：整个文件只有 185 行，但组件函数占 163 行，统计到 30 个分支节点。它同时定义发送、打断、恢复、启动四个 mutation，并处理提示、草稿和不同控制区布局。已有 `availableActions` 承担可用性判断，建议在此基础上抽出具体的操作 hook，再分消息/恢复输入区域，不要重新做一套状态机。其整理优先级高于只按行数排出来的 CLI 工具。
- **IssueForm**：组件函数 194 行、23 个分支节点，混合新建/编辑、保存/启动、Agent 预检、错误展示与导航。适合分离提交编排与字段布局；无需为了字段数量引入通用表单框架。
- **ingestEvent**：75 行、24 个分支节点，并非巨型函数，但串联事件持久化、原生请求取消调整、计划提取、工具收尾、detached 请求、旧问题失效、Session 和 Issue 更新。应与 SessionService 一起检查状态更新顺序。优先明确阶段和不变量，再抽取具体步骤；仍保持同一事务，不做异步事件处理插件链。
- **usePlanAnnotator**：237 行的 hook 加上内部 114 行的 effect 回调，进一步支持优先隔离第三方库桥接的建议。外层分支计数为 0 不意味着简单。

### 对原结论的加强与修正

- Service 导入 25 个本地/协议目标，launch 导入 17 个，结合近期频繁修改，支持优先处理会话编排。计数含 type import；runtime 装配入口导入 15 个属于职责所需，不能只凭高依赖数判为坏结构。
- AST 扫描的 15 处显式 any 全在 Codex 的五个文件中。类型改进可以集中在这个边界，而非发起全库类型清理。该指标不包含所有不安全断言、隐式 any 或依赖类型里的 any。
- 扫描区分出 Codex adapter/view 的运行时环与 Agent interface/session-view 的类型环。两者修复理由和风险不同，不应统称为循环依赖故障。
- 历史 diff 还显示近期有主动收敛：ControlDesk 在统计窗口增加 5 行、删除 68 行，配套提取 desk-notice；session-view 和 question-answer 的部分减少对应 Claude 逻辑搬入 agents/claude。快速开发并非单向堆代码，重构建议应沿现有边界继续，不推翻已有整理。

### 不宜直接采用的数字解释

1. AST 的 branchesExcludingNestedFunctions 统计 if、循环、switch case、catch、三元和所有逻辑表达式；不是标准圈复杂度，也不统计嵌套函数内部的分支。因此 26 个节点的 parseRecord（记录种类校验和旧格式转换）不必比 24 个节点的 ingestEvent 更值得重构。
2. inventory 的 Web 生产代码 9,720 行包括 399 行 index.css；原报告 9,321 行只计 TS/TSX。差额不代表代码继续增长。测试支撑口径也包含更多配置，比较前需统一。
3. AST 脚本值得复用：Babel 解析能区分类型导入，定位函数长度与显式 any，比纯文件行数更有用。复用时应从固定 Git ref 读取源码、记录扫描范围和版本，并分别呈现 JSX 条件、校验分支与状态副作用。不要直接把这些数设为 CI 硬门槛。

## 逐项讨论后的范围决定

已确认的工作项、暂缓项与验收要求统一维护在[代码结构重构计划](../plans/2026-10-11-structure-refactoring.md)。本笔记保留评估证据和取舍分析；执行范围以计划为准，前文其他建议不自动纳入。
