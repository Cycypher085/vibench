---
created: 2026-10-12
tags: [refactoring, coordination, herdr]
---

# 代码结构重构：分阶段执行调度

## 执行者与必读

协调者编写此 brief。用户要求：开始执行 [代码结构重构计划](2026-10-11-structure-refactoring.md)，协调者居中协调、不做具体执行，工作拆成多个阶段，每个阶段在 Herdr 新 tab 里由 claude 执行。阶段划分、顺序和下表中标为「协调者」的决定都是协调者做的，用户没有逐项确认；执行者有不同意见时照做或停下，并在总结里写明理由。

执行目录 `/Users/alice/Code/vibench`，当前 master；不建分支或 worktree。协调者按 P1 → P7 逐个启动独立 tab，上一阶段提交并清理后才启动下一阶段，所以同一时间只有一个 agent 写这个 checkout。

每个执行者先读：

- 根 `AGENTS.md`、本阶段涉及模块的 `AGENTS.md`；
- [重构计划](2026-10-11-structure-refactoring.md)（本轮范围的唯一依据）和[结构评估](../notes/2026-10-11-codebase-structure-assessment.md)（证据与取舍，其中计划外的建议不做）；
- 本文的「共同约束」和自己阶段的小节；
- 前面各阶段的总结 `私有归档·2026-10-12-structure-refactoring-p*.md`（已存在的都读，里面写了已经改过的结构和遗留）；
- 按 AGENTS.md 文档路由补读：Dispatcher/协议看 `kb/docs/dispatcher-protocol.md`，Server 接口和会话行为看 `kb/docs/server-api.md`，Web 看 `apps/web/AGENTS.md`、`kb/docs/storybook.md`，真实验收看 `kb/docs/acceptance.md`、`kb/docs/stack.md`、`apps/e2e/AGENTS.md`。

## 阶段一览

| 阶段 | Herdr agent | 计划工作项 | 主要目录 | 本阶段验证 |
|---|---|---|---|---|
| P1 | `refactor-p1-codex` | 1. Codex | `apps/server/src/agents/codex`、`apps/dispatcher` | 单测、类型检查、Bun 编译、真实 Codex 联调 |
| P2 | `refactor-p2-session` | 2. SessionService | `apps/server` | Server 测试与类型检查（真实 Claude 走查留到 P7） |
| P3 | `refactor-p3-http` | 3. HTTP 契约 | 新共享包、`apps/server`、`apps/web` | 包与两端类型检查、API/推送测试、Web 故事断言 |
| P4 | `refactor-p4-compat` | 4. 历史兼容 | `apps/server`（必要时 `apps/web`） | 历史样本、迁移、恢复/回答测试 |
| P5 | `refactor-p5-fake` | 5. FakeServer | `apps/web/src/storybook` | Web 故事断言、reset/定时器检查、截图 |
| P6 | `refactor-p6-web` | 6. Web 拆分 | `apps/web` | Web 逻辑测试、故事断言、手机/桌面截图 |
| P7 | `refactor-p7-accept` | 最终集成 | 只读产品代码 | 全量测试、真实 Claude 与 Codex 走查 |

顺序按计划「HTTP 共享类型先于 FakeServer 和 Web 拆分」，P4 放在 P3 之后，好让兼容转换直接落到共享类型的输出边界上。P1 和 P2 涉及的目录不重叠，理论上可以并行，但两者都会跑 Server 测试，在同一个 checkout 里会碰到对方改到一半的代码，所以排队做（协调者决定）。

## 已经做出的决定

| 问题 | 决定 | 谁定的 |
|---|---|---|
| 范围 | 只做计划里勾选框列出的工作项；「明确暂缓」一节和评估笔记里的其他建议都不做 | 用户（计划已逐项确认） |
| 分支 | master，当前 checkout，不建 worktree | 用户默认要求 |
| 真实 Agent 走查 | 集中在 P7 一次完成，覆盖 P1–P6 的全部改动；P1 自己再跑一次真实 Codex 联调，因为 Dispatcher 的 Codex 驱动只有 P1 改 | 协调者 |
| 真实走查授权 | 用户要求执行本计划，计划要求真实走查，所以 P1 的 Codex 联调和 P7 的走查属于本轮授权。next-up 里与本计划无关的暂停项不顺带恢复 | 协调者按计划推定 |
| HTTP 契约包 | 放在 `packages/http`，包名 `@vibench/http`；只放类型和必要的常量，不放 zod schema、不依赖 Server 或 React | 协调者（P3 可以提出更好的名字，在总结里说明） |
| 计划里的勾选框 | 执行者不改；P7 验收通过后由协调者勾选 | 协调者 |

## 共同约束

- **行为不变是第一要求。** 用户文本、事务边界、事件顺序、推送内容、错误码、兼容能力都不能变。搬迁中发现缺陷：先写一个失败的测试，单独提交修复，并在总结里标出来；不要混进结构提交。原因：结构提交要能单独回退和审阅，混进行为修改就分不清哪个提交改变了什么。
- **先确认测试守着要搬的行为。** 动手前找到守着关键时序和分支的现有测试；没有的先补上，确认在改动前就通过，再搬。现有测试保留具体断言，只随搬迁调整 import 和必要的入口。
- **不引入框架。** 不加通用工作流、锁、Action、Repository、插件、状态机库、DI 容器，也不新增依赖，除非本阶段小节明确允许。拆分后可变状态仍由一个模块持有，不要用传入大 context 或双向调用的方式把拆开的东西重新绑在一起。
- **不以行数为目标。** 判断标准是：改一个行为要理解的职责是否更少、重复是否减少、状态是否只有一个所有者。不要为了让文件变短把几个小函数机械地拆到不同文件。
- **目录与提交。** 各模块分别提交；新共享包、根配置、`packages/protocol` 的改动单独提交，提交说明写明原因。`git add` 只加自己改的文件，不用 `git add -A`。不 push，不 merge，不改写历史，不重置别人的改动。开始前 `git status` 确认工作区干净，有不认识的改动就停下来报告。
- **运行环境。** 用 `mise exec --` 跑 Node 24 / Bun；Dispatcher 的命令按 `apps/dispatcher/AGENTS.md`。复杂的临时操作写成 `tmp/` 下的脚本再运行。env 文件只用 envops。
- **dev 组是用户的。** 它正在运行（`server` 会随代码自动重启，属正常）；不要重启或停止 dev 的 dispatcher、server、web，不要用 dev 的数据造故障。需要 Storybook 时，先看 `process-compose process list` 里 storybook 组的状态，没有在运行就在 `apps/web` 里用 `pnpm storybook -p <空闲端口>` 自己起一个，用完关掉。需要整套环境用 `pnpm stack`，带本阶段独立的 `VIBENCH_STACK_STATE`。
- **不碰 live。** 不读 `.live/` 和 live worktree 里的敏感文件，不运行 `pnpm live` 的任何写操作，不用 `git clean -x/-X`、`git stash --all`。
- **共享文件归协调者。** 不改 `kb/known-issues.md`、`kb/next-up.md`、`kb/todo.md`、根 `AGENTS.md`、重构计划和本文。范围外发现的问题、文档需要更新的地方，写到本阶段总结的「交给协调者」一节。模块自己的 `AGENTS.md` 和 `kb/docs/` 下描述被改动结构的文档（比如文件位置变了），本阶段可以同步更新，在总结里列出。
- **context 与交接。** 进入浏览器或真实走查前运行 `agent-inspect-session.sh`；超过 40% 时按用户全局要求用 herdr 技能在当前 workspace 开一个新的 claude tab（`--dangerously-skip-permissions`，不加 model/effort）交接验收部分，交接内容写成文件，本阶段的收尾仍由你负责。
- **格式化钩子会重排整个文件。** cc-format 在每次 Edit/Write 之后对整个文件重新排版（P1 发现）。只改稠密旧文件或大测试文件的少数几处时，用脚本做局部替换，避免 diff 混进整文件的格式变化；新建或整体重写的文件按钩子的格式即可。
- **提交测试前跑 `pnpm typecheck`。** vitest 和 Storybook 经 esbuild 去掉类型，不报类型错误；P6 两次因此提交了有类型错误的测试。
- **删改检查不要用 `git checkout` / `git restore` 还原。** 临时改坏代码来确认测试守得住时，从脚本内存里保存的原文还原文件。P4 用 `git checkout` 还原，连同还没提交的其他改动一起丢了，靠重放编辑脚本才恢复。
- **清理。** 结束前关闭自己启动的 Storybook、stack、浏览器会话，用 `mac-dev-cleanup`（别的会话可能在用浏览器时加 `--min-age 2`）释放资源，核对没有残留。不要清理别人的资源。

## 各阶段

### P1 · Codex：依赖、可读性与消息类型

计划工作项 1 的三条全部做。

- Server：把 Codex 请求解析（`readRequest` 等）提取到 `apps/server/src/agents/codex/requests.ts` 一类的独立模块，adapter 和 view 都单向依赖它，运行时依赖环消失。用一条检查（比如对这三个文件的 import 关系做断言，或在总结里写出 import 图）证明环已经没有。
- Dispatcher：展开 `agents/codex/driver.ts` 里挤在一行的条件、赋值、回调和错误分支；把模型目录、初始化与打开协商分出去。发送队列、打断屏障、活动/完成回合、待答请求、退出状态仍由同一个会话对象协调。在关键时序处写注释说明原因（为什么先等屏障、为什么这时不能重发等），不写复述代码的注释。
- 类型：只对实际消费的原生消息字段建立局部判别类型和解析函数，让校验结果被后面的代码直接使用，减少 `any`。继续允许附加字段，未知消息保留原文；不镜像 Codex 全部协议，不增加版本白名单，不借此收紧运行时准入（规则见 `apps/dispatcher/AGENTS.md` 的 Codex 契约一节）。

验证：Server 和 Dispatcher 的 Codex 相关测试、契约测试、会话管理测试，两边类型检查；`pnpm build` 编译二进制并跑一次编译产物；真实 Codex 联调 `VIBENCH_CODEX_E2E=1 mise exec -- pnpm --dir apps/e2e exec vitest run test/codex.e2e.test.ts test/codex-stack.e2e.test.ts`。要专门确认：发送与打断的竞态、送达未知不重发、失败清理、停止语义。如果联调额度不足或失败与改动无关，保留原始输出，在改动前的提交上复现一次以区分，不循环重跑。

### P2 · SessionService：有限调整职责

计划工作项 2 的三条全部做。

- 把 Dispatcher 重连、补发和自动恢复的协调职责独立成一个模块，由它集中持有 `resending`、`resumeQueues`，通过窄接口调用现有的恢复操作。一起核对 `reconcile → handleEvent → scheduleAutoResume` 的触发关系，以及 `ingestEvent` 里的状态更新顺序；不能只搬队列而漏掉触发关系。
- 写清启动、提问回答、计划操作各自的并发保护：key 是什么、保护的范围从哪里到哪里。改善 `answering` / `answerOnce` 的命名和使用边界。保护仍然只有一个所有者，不复制锁。
- 读取路径触发的历史修复（`get`、`getRequest`、`listItems`、`getItem` 里的 `repairQuestions` 等）在名字和位置上标明它是修复，保留现在的修复与推送行为，不取消。
- 核心命令仍由 SessionService 编排，不拆成提问/计划/生命周期几个 Service；不建事件处理插件链。

开始前在总结里写一张状态转换与时序表：每种操作的事务、发命令、收回执的顺序，以及 `pending / failed / unknown` 各在哪里产生。改完对照这张表核对。

验证：Server 全部测试与类型检查，特别是补发完成后的恢复、每台 Dispatcher 的恢复串行化、重复操作保护、原生与 detached 请求的回答、计划执行、命令回执与事件交错、`pending/failed/unknown` 的区分。缺少断言的交错先补测试。真实 Claude 走查不在本阶段做，把需要 P7 重点走的路径写进总结。

### P3 · HTTP 契约：轻量共享类型

计划工作项 3 的两条全部做。

- 建 `packages/http`（`@vibench/http`），先放 Session、Issue、提问、Plan 版本以及相关推送这些关键的跨边界类型。包不依赖数据库、Server 业务实现或 React，与 `@vibench/protocol` 职责分开，不通过 Server 内部类型间接共享。建包和加依赖用 `pnpm add`（workspace 依赖），不手改 `package.json`；建包这一步单独提交并写明原因。
- Server 的输出映射（`domain/views.ts` 等）、Web 的 `lib/api/types.ts`、FakeServer 改用共同定义，删除同一 HTTP 结构的重复声明。数据库行类型留在 Server，展示和草稿状态留在 Web。保留未知值兜底和现在的可选字段语义（Web 为兼容旧 Server 而可选的字段继续可选）。
- 不做代码生成、OpenAPI、运行时 schema 校验。

验证：新包、Server、Web 的类型检查；受影响的 API 和推送测试；Web 的 `pnpm test`（含故事断言）。确认实际 HTTP 和推送的 JSON 结构及错误行为不变（可以对比改动前后几个关键接口的测试快照或断言），确认 Web 没有依赖到 Server 的内部模块。在总结里列出搬进共享包的类型清单，以及哪些类型有意留在各自一边、为什么。

### P4 · 历史兼容：集中转换，暂不删除

计划工作项 4 的两条全部做。

- 先盘点：列出 Server（以及 Web，如果有）里所有旧格式兜底，比如 `claudeSessionId` HTTP 别名、`readLegacyRequest`、旧数据推断、可选字段的补默认值。每一项写明它兼容的是哪种情况（旧数据库数据、旧 Server、旧客户端），放进总结。
- 纯格式转换集中到明确的读入边界（数据库行 → 内部结构）和输出边界（内部结构 → HTTP），内部代码优先使用当前结构，不再到处判断旧字段。
- 不删除任何别名或旧字段支持，不做数据迁移清理。旧会话未知的模型和 effort 仍然是未知，不补造。涉及证据判断的旧问题状态修复（比如 detached 或失效提问的判定）属于会话逻辑，留在原处，不当作格式转换移走。

验证：用仓库里已有的历史样本和迁移测试检查读取、恢复、回答与输出兼容；Server 全部测试与类型检查；如果改了 Web，跑 Web 测试。

### P5 · Storybook FakeServer：按领域拆分并限制模拟深度

计划工作项 5 的三条全部做。

- 把 `apps/web/src/storybook/fake-server.ts` 按交互领域拆分：项目/Issue、会话操作、提问回答、计划审阅与执行；`scenes.ts` 按功能场景拆分。保留一个薄入口。
- 共享内存状态、推送连接、定时器和 reset 仍由一处统一管理生命周期。
- 复杂的故障和事件顺序改由故事显式安排，优先用已有的 `world.answers`、`quietly` 和推送接口，不再在 FakeServer 里复制 Agent 或后端内部的恢复流程。简化一条模拟路径之前，先查哪些故事依赖它、依赖的是哪种外部可观察行为；故事依赖的提交、后续查询和推送更新必须保留。已有的消息拼装占位边界保留。
- 不做真实 Server 与 fake 的契约检查，不做场景 DSL。
- P4 发现（P4 总结「交给协调者」第 3 条）：FakeServer 的 `launch` 启动草稿时只设 `session`、不设 `sessions`，表现得像旧 Server。按 `kb/docs/server-api.md` 让它和当前 Server 一致（总是带 `sessions`），并确认依赖它的故事仍然通过。这样 P6 才能合并 Web 里的两处内联兜底。

验证：Web `pnpm test` 全部故事断言通过；增加或确认一个检查，证明 reset 后没有上一个故事留下的状态、推送连接或定时器；对原始输入记录、成功/失败/等待、计划版本与会话切换这几类故事截图验收，实际看图。截图放 `tmp/2026-10-12-structure-refactoring/p5/`。

### P6 · Web：选择性拆分状态、算法与展示

计划工作项 6 的四条全部做。

- **先修两个依赖运行顺序的故事**（P5 总结「交给协调者」第 1 条，协调者决定放在 P6 开头）：`IssuePage.stories.tsx` 的 `PlanExecutedHere`、`PlanExecuted` 查 `role="status"` 不限范围，会撞上页面和 Markdown 懒加载的占位，单独运行或冷启动 Storybook 时失败。先用 `pnpm exec vitest run --project stories -t PlanExecuted` 复现失败，再把查询限定到正确的区域（或先等占位消失），单独提交为测试修复，不改产品代码。后面的截图和断言依赖它们稳定。

- `features/session/ControlDesk.tsx`：把发送、打断、恢复、启动这些具体操作的逻辑和展示分开，复用已有的 `availableActions` 和校验函数，不另做一套状态机。
- `pages/IssueFormPage.tsx` 里的 IssueForm：提取新建/编辑、保存/启动及结果导航的提交编排，页面保留字段布局。不引入表单框架。
- `features/plan-review/use-plan-annotator.ts`：把批注库的创建、scroll 监听接管（`captureDocumentScrollListeners`）、节流、数据转换和销毁隔离到一个适配模块；hook 只负责连接 React 状态。保留现在的库和交互方案，不去掉节流。
- `lib/plan-review.ts`：分离批注定位（reanchor）算法和版本选择；不要把每个小函数拆成一个文件。
- P4 留下的两处（P4 总结「交给协调者」第 3、4 条）：P5 让 FakeServer 总是带 `sessions` 之后，把 `features/timeline/entries.tsx` 和 `features/session/ExecutePlanDialog.tsx` 里内联的 `issue.sessions ?? (issue.session ? [issue.session] : [])` 换成 `lib/session-state.ts` 的 `issueSessions`；动手前确认 P5 确实已经改了 FakeServer。拆 `IssueFormPage.tsx` 的 Agent 默认值和 `lib/plan-review.ts` 的 `issueItemVersionId == null`、`previousSessionId?` 时，保持给旧 Server 的兜底语义。

验证：Web 逻辑测试和全部故事断言；提交、错误展示、缓存更新、导航保持；批注的创建、更新、切换、销毁，草稿、选区和滚动行为保持。缺少生命周期检查的地方补针对性测试。受影响故事在手机和桌面两种视口截图，实际看图，放 `tmp/2026-10-12-structure-refactoring/p6/`。设计规则见 `apps/web/DESIGN.md`；这是纯结构调整，界面外观应当没有变化。

### P7 · 最终集成与真实走查

独立验收者。不修产品代码：发现失败就记录复现步骤、证据和怀疑的提交，交给协调者安排修复。只有验收脚本、证据和总结由你写。

1. 读 P1–P6 的总结和提交（`git log 804023b..HEAD`），按 `kb/docs/acceptance.md` 在 `tmp/2026-10-12-structure-refactoring/p7/` 写验收 brief：受影响的行为、步骤、每步预期、独立核对方式、截图矩阵、资源归属。
2. `mise exec -- pnpm test`、`mise exec -- pnpm typecheck`。
3. 真实联调：Claude `mise exec -- pnpm --dir apps/e2e e2e`；Codex 联调同 P1 的命令（P1 之后 Dispatcher 若又有改动则必跑，否则可以引用 P1 的结果，但要核对 SHA）。
4. 用自己的 `pnpm stack`（独立 state、唯一浏览器 session）对真实 Claude 做浏览器走查，覆盖 P2 总结列出的重点路径，至少包括：启动、发消息、打断、恢复、提问回答、Plan 审阅与执行、Dispatcher 重启后的自动恢复和 detached 请求回答；Codex 至少走启动、发消息、打断。逐字核对 claude 收到的内容（`stack check-transcripts`）。
5. 已知的 KI-76（输入接收确认超时、送达未知）可能出现。遇到时保留原始证据，判断它是否在重构前就会出现（必要时在 `804023b` 上对照），不要把它当作重构回归，也不要当作通过；额度错误同样保留原文，不循环重跑。

总结 `私有归档·2026-10-12-structure-refactoring.md`：整轮的汇总页，回链计划、本文和 P1–P6 的总结；逐个工作项写通过、失败、阻塞、未执行，每项给证据路径和代码 SHA；列出建议勾选的工作项和仍未验证的部分。

## 每个阶段交付什么

- 提交：按模块分开，提交说明写清这是结构调整还是行为修复。
- 总结：`私有归档·2026-10-12-structure-refactoring-p<N>-<slug>.md`（P7 除外，见上），用 `/kb` 技能的格式。写明：代码 SHA 范围；实际做了什么、和计划描述有出入的地方及原因；自己做的设计决定；验证命令与结果（通过/失败/跳过各多少）；截图目录；需要 P7 重点走的路径；「交给协调者」：范围外的问题、需要更新的共享文档、对本文决定的不同意见; 和代码一起提交
- 截图和证据：`tmp/2026-10-12-structure-refactoring/p<N>/`。
- 完成后在终端最后回复：提交 hash 列表、总结路径、清理结果。

## 协调者收尾

每个阶段结束后，协调者读提交和总结，有问题就让同一个 agent 继续处理，再启动下一阶段。P7 通过后勾选计划工作项，更新 known-issues 和 next-up，未验证的缺口保持开放。
