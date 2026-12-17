---
created: 2026-12-04
tags:
  - coordinator
  - model
  - web
---

# 选模型

总 plan 见 [index.md](index.md)（背景、「模型选择」的定义、两期共同不做的事）。

## PRD

### 背景

新建 Coordinator 时没有地方选模型，之后也改不了。真实走查里 Worker 默认用了 Opus xhigh，一次走查花了 11 美元以上，而测试阶段用不着这么贵的模型。D299 已经把 Router 和所有 Worker 的默认改成 Sonnet，也不再取账号里给 Issue 用的默认；但用户在页面上仍然看不到、也改不了用的是什么模型。

### 目标

用户在新建后、说第一句话之前就能看到并改模型；开始之后也能在标题菜单里改。平时只选两个（Router、Worker），需要时展开按 role 分别选。默认每次都是 Sonnet。

### 功能与交互

**新建后的空页面**（D304）

- 新建 Coordinator 照旧：在首页点「新建 Coordinator」，选项目，进到一个空的 Coordinator。新建菜单不变。
- 空页面的输入框正上方多一行「模型」：
  - 「Router：sonnet-5-5 ⌄」「Worker：sonnet-5-5 ⌄」两个选择器，右边一个文字按钮「按 role 分别选」。
  - 点选择器，弹出的选项和 Issue 里选 Agent 的一样：先 Agent，再 Model，再 Effort（Effort 可以不指定，写「默认」）。只列这台设备上能用的。Router 只能选 Claude。
  - 选择器上的字是简短的 Model 名（去掉开头的 `claude-`，如「sonnet-5-5」）；指定了 Effort 的后面跟着写（「opus-5-5 · xhigh」）。
- 点「按 role 分别选」，这一行下面展开一张小表，一个 role 一行：`advisor`、`design`、`plan`、`execute`、`review`、`verify`，每行一句灰字说这个 role 做什么。每行右边是同样的选择器，默认写「跟着 Worker」；改了就是这个 role 单独用的，之后改 Worker 的模型它不跟着变（D306）。选择器里第一项是「跟着 Worker」，选它就改回跟着。`advisor` 只能选 Claude。再点收起；收起时有单独选过的 role，按钮写「按 role 分别选（2 个单独设了）」。
- 默认每次都是 Sonnet：不记住上一次新建时选的，也不读账号设置（D304）。
- 选了就存，不用另外确认。说第一句话之后这一行消失，模型照选的用。

**标题菜单**

- 开始之后，在 `title ⌄` 的菜单里，Router 的灰字那两行下面多一节「模型」，内容和空页面上那一行一样（两个选择器、「按 role 分别选」）。
- 开始之后改的，只对之后生效。下面一行灰字写清楚：「改 Worker 的只影响之后新开的 Worker，正在跑的不变」；改了 Router 的，写「下一条 Router session 起用 sonnet-5-5，这一条还是 opus-5-5」，改回来这行消失。
- 已经 end 的 Coordinator，这一节只能看，不能改。

**别处**

- Workers 栏照旧在每个 Worker 的 role 后面写它实际用的模型（`ui/03-workers.md`）。
- 用户照旧可以直接告诉 Router「这次用 Opus」，Router 开 Worker 时单独指定。

**出错**

- 选的模型在这台设备上已经用不了（例如 Claude Code 升级后去掉了）：选择器上标红，写「这台设备上没有」；Router 开 Worker 时会报给 Router，由它告诉用户。

### 不做的事

- 账号设置里的「Coordinator 默认模型」，记住上一次的选择（D304）。
- 已经在跑的 Worker 中途换模型。
- Router 的模式、实验功能挪到空页面上：它们还在新建菜单的「高级」里。

### 验收标准

1. 新建一个 Coordinator，空页面输入框上方的 Router 和 Worker 两个选择器都写着 sonnet-5-5。
2. 把 Worker 改成 Opus、Effort xhigh，说第一句话后 Router 开的 Worker 都用 Opus xhigh；Workers 栏写着 opus-5-5。
3. 展开「按 role 分别选」，只把 `verify` 设成另一个模型，开出的 verify Worker 用它，其余 role 跟着 Worker。
4. Router 的选择器里没有 Codex；`advisor` 那一行也没有。
5. 开始之后在标题菜单里把 Worker 改成 Sonnet：已经在跑的 Worker 不变，之后新开的用 Sonnet；灰字说明了这一点。
6. 再新建一个 Coordinator，模型又是 Sonnet，没有沿用上一个的选择。
7. 已 end 的 Coordinator，标题菜单里的模型只能看。

## Tech Design

### 现状

- **快照按 role 存**：`crd_coordinators.defaults`（`packages/coordinator/src/schema.ts`，JSON，类型 `RoleDefaults`，`types.ts`）有 `router`、`default`（没点名的 role 用它）和可选的 role（`advisor`、`design`、`plan`、`execute`、`review`、`verify`）各一份 `{ agent, model, effort }`；类型本来就允许缺 role（`[role: string]` 加必有的 `router`、`default`）。但 `apps/server/src/domain/coordinator-defaults.ts` 的 `coordinatorDefaults(choices)` 现在给全部八个键都填 Sonnet（D299），`choices` 能替换点名的；`domain/coordinators.ts` 的 `CoordinatorService.create(projectId, createdBy, choices)` 接它，但 HTTP 的 `POST /api/coordinators` 只收 `{ projectId }`（`schemas.ts` 的 `createCoordinatorBody`）。
- **读已经有**：`GET /api/coordinators/:id` 的 `meta.defaults`（`packages/http/src/coordinators.ts` 的 `CoordinatorMeta`）把整份快照给了 Web；Web 页面没有用它。
- **写没有**：快照创建后没有任何命令改它。`packages/coordinator/src/commands.ts` 只有 `create`、`rename`、`end`、`reopen`、`say`、`retryRouter`、`answerQuestion`。
- **快照在哪被读**：Router 每开一条 session 读 `coordinator.defaults.router`（`composer/launch.ts` 的 `routerLaunch`）；`open_worker` 读 `coordinator.defaults[role] || defaults.default`（`workers/registry.ts` 的 `openWorker`），再用设备的模型目录校验（`chooseAgent`：`advisor` 不是 Claude 就拒绝 `advisor_claude_only`，模型不在目录里报 `unknown_model`）；Worker 的 `agent/model/effort` 在 `crd_workers` 里存自己的一份，开了就不随快照变。所以「改了只影响之后新开的 Worker、下一条 Router session」是现有读法自然的结果，不用另外实现。Router 的 Status 里的「Role defaults」一节（`board.ts` 的 `deviceSections`）也读它，改了之后 Router 下次 `read_status` 就看到。
- **Router 只能是 Claude 没有检查**：`create` 没拦，`routerLaunch` 把 `agent` 原样交给会话包。
- **模型校验**：`CoordinatorService.create` 先对设备做一次新的 Claude 检查（`requireInspection`，不通过抛 `agent_not_found`、`agent_not_authenticated`、`503 agent_check_unanswered`、Claude 暂停的 `claude_halted`），再 `assertAvailableDefaults`（`422 coordinator_model_unavailable`，按 role 说哪个 Model 或 Effort 没有）。设备目录的缓存是 `domain/agent-directory.ts` 的 `agentCatalog(deviceId)`（每个 Agent：`false` 表示没装，否则 `模型 → efforts`，没答过的 Agent 缺键）。
- **Web 里选 Agent 的组件**：`features/agents/AgentPicker.tsx`（一行 preset 卡片，会存 preset、记最近使用）和它的「细选」`features/session/AgentSelector.tsx`（三个下拉：Agent、Model、Effort，`agents` 限定能选的 Agent，`effortOptional` 允许不指定，目录由 `useAgentDirectory(projectId, deviceId)` 给）。PRD 要的「先 Agent，再 Model，再 Effort，Effort 可以不指定」就是 `AgentSelector`；`AgentPicker` 的 preset 是账号的 Issue 配置，Coordinator 不读账号设置（D304），不用它。
- **页面**：`pages/CoordinatorPage.tsx` 持有数据，`features/coordinator/CoordinatorWorkPage.tsx` 只显示。空页面是 `ThreadColumn.tsx` 里 `items.length === 0` 的 `th-empty`；`dock` 里在输入框 `Composer` 上方放错误条、`RouterBar`、`AskBar`。`TitleMenu.tsx` 现在有改名、End、Reopen 和两行灰字（项目 · 设备 · 目录；`Router · 第 n 条 session`）。命令走 `lib/coordinator-sync.ts` 的 `partsCommand`（回执里的 `summary`、`meta` 写进缓存）。
- **「Coordinator 已经开始」**：`CoordinatorSummary.started`（出现过 `user.message`），`domain/coordinator-views.ts` 的 `coordinatorSummary` 算；`CoordinatorWork`（`CoordinatorWorkPage.tsx`）没带它。

### 方案

加一个整份替换快照的接口 `PUT /api/coordinators/:id/models`，Server 把「Router、Worker、各 role 单独选的」展开成完整的 `RoleDefaults` 存回去；Web 在空页面输入框上方和标题菜单里放同一个「模型」控件，选择器是 popover 里的 `AgentSelector`，每次选择就存。

关键决定：

| 决定 | 理由 | 否决的备选 |
|---|---|---|
| **整份替换**：请求体 `{ router, default, roles? }` 和存储一一对应：`roles` 里有的键就是单独设的 role，存进 `defaults`；没有的键**不存**，那个 role 跟着 Worker | 「跟着 Worker」就是「没有这个键」，由用户的操作显式决定，不靠比较值（用户已定）。读的地方本来就是 `defaults[role] \| defaults.default`（`openWorker`）。连着改几次，最后一次就是结果，请求乱序到达也不会留下半个状态 | 只发改了的那一项（PATCH）：要表达「这个 role 改回跟着」得再加一种写法 |
| **`coordinatorDefaults()` 不再给每个 role 填键**：只有 `router`、`default` 两个键，加上 `choices` 点名的 role | 上一行的前提：建出来时所有 role 都在跟着，「单独设的 role」就是现存的键。旧的写法（八个键都填）会让每个 role 一开始就是「单独设了」 | 读的时候把「值等于 default 的键」当成跟着：回到按值判断，用户已否决 |
| **`advisor` 只能 Claude 是暂时的限制，不加任何额外处理**：不钉住、不在 Server 或 Web 另加对 `advisor` 的校验；选择器里 `advisor` 那一行只列 Claude（PRD），仅此而已。Worker 是 Codex 而 `advisor` 在跟着时，开 `advisor` 走现有的 `chooseAgent`（`advisor_claude_only` 拒绝），由 Router 看到拒绝文字、告诉用户 | 用户已定：限制之后会去掉，现在加的处理到时都要拆 | 钉住或 Server 拒绝：用户已否决 |
| **Router 只能 Claude** 的检查放在 `packages/coordinator` 的命令里（`create` 和新命令都过同一个检查），HTTP 层映射成 `400 invalid_request` | 这是业务规则；Router 以前没有检查，Codex 的 Router 会话包不一定认 | 只在 Web 里不列 Codex：接口可以被别的客户端绕过 |
| **只校验改了的 role**，用设备目录的缓存（`agentCatalog`），不起新的设备检查 | 这一步不启动任何东西，不该因为设备暂时没答、Claude 被暂停而改不了；选择器本来只列目录里有的。模型已经用不了的老快照里，改别的 role 不该被它挡住（PRD「出错」：只在选择器上标红，到 `open_worker` 时才报给 Router） | 复用 `create` 的新检查（`requireInspection`）：慢，而且设备离线时连改个设置都不行 |
| 目录里没有答过的 Agent（缓存缺键）不拒绝 | 和 `chooseAgent` 一致（`models &&`）：未知不等于没有 | 缺键就拒绝：刚启动的 Server 谁也选不了 |
| **选一次存一次**，Web 里合并：一个请求在途时，后来的选择只记最新的一份，等它回来再发 | PRD「选了就存，不用另外确认」；整份替换让这个合并是安全的 | 关掉 popover 才存：用户选完直接去说第一句话，可能比存得快；防抖：多一个定时器，测试要假时钟 |
| **选择器是 popover 里的 `AgentSelector`**，`effortOptional`，Router 和 `advisor` 的 `agents={['claude']}` | PRD「弹出的选项和 Issue 里选 Agent 的一样」；组件已有，目录、不可用提示（`selectionIssue`）都带着 | 用 `AgentPicker`（preset 卡片）：会读账号的 preset、记最近使用，违背「不读账号设置」 |
| 标题菜单里的「Router 这一条 session 还是 X」要 Server 给出当前 Router session 实际用的选择：`CoordinatorRouterVNext.session` 加 `choice: { agent, model, effort }`，从 `as_sessions` 那一行读 | 前端只有快照，不知道当前这条 session 开的时候用了什么；`crd_router_sessions` 没存模型 | Web 自己去读会话详情：多一次请求，且 Router 的会话接口有归属校验 |
| 本期不让新建时选模型，`POST /api/coordinators` 不变 | PRD：新建菜单不变，选在空页面上 | 让创建接口收 `choices`：和空页面的「选了就存」是两条路径 |
| 新建出来的快照仍是 Sonnet（`coordinatorDefaults()`：`router`、`default`，没有单独的 role），Web 不记住上次的选择 | PRD D304；Web 这一边只要不往存储里写就行 | — |

### 数据变动

**没有 SQL 迁移。** `crd_coordinators.defaults` 是 JSON 列，值的形状不变（仍是 `router`、`default` 加各 role 的 `{ agent, model, effort }`），只是现在会被命令改写。

`packages/http/src/coordinators.ts`：

- 新类型 `CoordinatorModelChoice`（`{ agent: AgentId; model: string; effort: string | null }`）、`CoordinatorModelsInput`（`{ router: Choice; default: Choice; roles?: Partial<Record<'advisor' | 'design' | 'plan' | 'execute' | 'review' | 'verify', Choice>> }`；`roles` 里的键就是单独设的 role，其余跟着 Worker）、`CoordinatorModelsResponse`（`{ rev, summary, meta }`，同 `CoordinatorRenameResponse`）。
- `CoordinatorRouterVNext.session` 从 `{ n, id } | null` 变成 `{ n, id, choice: { agent; model: string | null; effort: string | null } } | null`。
- `API_VERSION` 加一，`apps/server/src/http/api-contract.ts` 加路由和错误码，`pnpm api:contract --record --base HEAD`。

### 逻辑变动

**`packages/coordinator`**

- `src/commands.ts`：新命令 `setDefaults(ctx, id, defaults)`：`requireState(open)`（已 end 抛 `not_allowed` / `coordinator_ended`，同 `rename`），检查（`router` 必须是 Claude；`router`、`default` 必须有；每个值带 `agent`）后经 `store.ts` 的 `updateCoordinator` 写 `defaults`（整份替换，所以没写的 role 的键被删掉），`ctx.changed(id)`。检查失败抛 `CoordinatorsError('invalid_defaults', 原因)`。`create` 也过同一个检查。不对 `advisor` 另加检查。
- `src/index.ts`：`Coordinators.setDefaults(id, defaults)`。`AGENTS.md` 的入口表加一行。

**`apps/server`**

- `src/domain/coordinator-defaults.ts`：`coordinatorDefaults(choices)` 改成只写 `router`、`default` 和 `choices` 点名的 role（不再给每个 role 填键）；`COORDINATOR_ROLES` 里的六个 role 名留给界面和校验用。请求体和存储同形，Server 只做 `{ router, default, ...roles }` 的拼装和 `roles` 键名的校验（只能是那六个）。
- `src/domain/coordinators.ts`：
  - `setModels(id, input)`：`require(id)`，已 end 先返回 `409 coordinator_ended`；展开；找出和现存快照不同的项；对这些项用 `agentCatalog(deviceId)` 校验（Agent 没装：`coordinator_model_unavailable`；模型或 Effort 不在目录里：同一个错误码，文字指出 role 和 Model 或 Effort）；调 `coordinators.setDefaults`；返回 `{ rev, summary, meta }`。没有变化时也返回 200，不写。
  - `assertAvailableDefaults`（现在对着 `AgentInspection.models`）和这里的目录校验共用一个函数（按 `{ id, efforts }[]` 判断），错误文字只在一处。
  - `coordinatorCommand` 的映射加 `invalid_defaults` → `invalidRequest`。
- `src/domain/coordinator-views.ts`：`coordinatorRouter` 读 `as_sessions`（`@vibench/sessions` 的 `asSessions`，`coordinator-inspect.ts` 已这样用）给 `session.choice`。
- `src/http/schemas.ts`、`app.ts`、`api-contract.ts`：`coordinatorModelsBody`（`strict`；`agent` 只能 `claude` 或 `codex`；`model` 非空字符串；`effort` 字符串或 `null`）；路由 `PUT /api/coordinators/:id/models`，状态 `200`；错误 `400 invalid_request`、`404 not_found`、`409 coordinator_ended`、`422 coordinator_model_unavailable`。
- `src/cli/coordinator-inspect.ts`：「各 role 的默认」一节已经读 `c.defaults`，不用改。

**`packages/http`**：上面的类型，单独提交，说明原因（根目录 `AGENTS.md`）。

**`apps/web`**

- 新文件 `src/lib/coordinator-models.ts`（纯函数，文字和判断都在这里，R7）：
  - `ROLES`：六个 role 的名字和一句灰字（`advisor`：想做法、写 plan；`design`：出设计；`plan`：拆工作；`execute`：做；`review`：看代码；`verify`：验证。文字照 `packages/prompts/src/coordinator/worker.ts` 里每个 role 的说明概括，不写进发给 Agent 的东西）。
  - `modelWords(choice)`：去掉开头的 `claude-`，有 Effort 的后面加 ` · xhigh`。
  - `view(defaults)`：`{ router, worker: defaults.default, roles: [{ role, choice, follows }], individual: 单独设了几个 }`，`follows` 是这个 role 在 `defaults` 里**没有键**；跟着的 role 显示 `defaults.default` 的值。
  - `toInput(state)`：`{ router, default, roles }`，`roles` 只含单独设的键；某个 role 设成了值（哪怕和 Worker 相同）就是单独设的，要回到跟着得在表里点它的「跟着 Worker」。不对 `advisor` 另做处理。
  - `routerNote(defaults.router, session?.choice)`：两者相同或还没有 session 时没有，否则「下一条 Router session 起用 sonnet-5-5，这一条还是 opus-5-5」；`workerNote`：「改 Worker 的只影响之后新开的 Worker，正在跑的不变」。
  - `missing(choice, directory)`：这个选择在目录里有没有（供选择器标红「这台设备上没有」）；目录还没读到时返回 `false`，不标。
- 新文件 `src/features/coordinator/Models.tsx`：一个组件，两种摆法：`row`（空页面，输入框上方一行：两个选择器和「按 role 分别选」文字按钮，展开后下面一张六行的表，按钮上写「按 role 分别选（N 个单独设了）」）和 `menu`（标题菜单里一节「模型」，同样的内容加上面的两行说明）。选择器是 shadcn 的 `Popover`（`components/ui/popover.tsx`）里放 `AgentSelector`。表里每个 role 的 popover 顶上有一项「跟着 Worker」（删掉这个 role 的键，PRD 没写这个入口，但「存键、删键」要有办法删，见风险）；`readOnly` 时选择器不能点，只显示。
- 新文件 `src/features/coordinator/use-models-saver.ts`：一个请求在途时只记最新的一份，回来再发；在途和等着发的期间，控件显示本地选的值，回来后以全貌里的 `meta.defaults` 为准；失败时恢复显示并把原因交给页面的 `commandError`（`lib/coordinator-error.ts` 的 `CoordinatorCommand` 加 `'models'`，名字「改模型」）。
- `ThreadColumn.tsx`：`dock` 里 `Composer` 上方、`!started && open` 时放 `Models` 的 `row`；`TitleMenu.tsx` 在两行灰字下面放 `menu`。`CoordinatorWorkPage.tsx`：`CoordinatorWork` 加 `started: boolean`，新 prop `models?: ModelControls`（`{ directory, defaults, routerChoice, readOnly, onChange }`，没给就不画，所以故事和只显示的页面不受影响）。
- `pages/CoordinatorPage.tsx`：`useAgentDirectory(meta.projectId, meta.deviceId)` 取目录，接 `use-models-saver`；`readOnly` 是已 end。
- `lib/coordinator-sync.ts`：`setModels(id, input)` 走 `partsCommand`；`lib/api/client.ts`：`setCoordinatorModels`；`CoordinatorApi` 的方法名清单加一项。
- 假 Server：`storybook/fake-server/coordinators.ts` 加 `setCoordinatorModels`，规则和 Server 一样（Router 必须 Claude、目录里没有的模型 422、已 end 409、没变化不写）；`storybook/coordinator/build.ts` 和 `project.ts` 里假的 `meta.defaults` 现在只有 `router` 和 `default` 两项，正好和新的存储形状一致（可以再给一个有单独 role 的场景）。
- 样式：`coordinator.css` 加一行和一张表的样式；popover 在标题菜单（`menu-back` 全屏遮罩）里出现时要盖在它上面，层级在故事里验。

**`apps/e2e`**：`src/coordinator-bench.ts` 加 `models <ID> [--router <Agent>/<Model>[/<Effort>]] [--worker …] [--role <role>=<Agent>/<Model>[/<Effort>]]`（先读全貌里现有的，只改点名的，再 `PUT`），打印更新后的 `meta.defaults`；`kb/docs/stack.md`「Coordinator 试验台」的表加这一行，并删掉「需要让新建 Coordinator 的普通 Worker 用 Sonnet……先运行 `defaults`」那一段（D299 之后 Coordinator 不读账号的默认；`defaults` 命令本身仍是给 Issue 用的，不动）。

### 实施步骤

- [x] 1. `packages/http`：类型和 `session.choice`，单独提交，说明原因
- [x] 2. `packages/coordinator`：先写 `test/defaults.test.ts`（见下），再加 `setDefaults` 和检查，`create` 套同一个检查
- [x] 3. `apps/server`：先改测试，再实现。`coordinator-defaults.test.ts`（`coordinatorDefaults()` 只有 `router`、`default`；`choices` 点名的 role 才有键，那条 property 要改）、`coordinator-host.test.ts`（约 155 行和 189 行两处断言八个键，改成两个键）、`coordinator-api.test.ts`（PUT 的各种情况、`router.session.choice`）；`coordinator-inspect.ts` 的「各 role 的默认」改成列出每个 role 的有效值、跟着的写「跟着 Worker」；`API_VERSION` 加一并记指纹
- [x] 4. `apps/e2e`：试验台 `models`、`stack.md`
- [x] 5. `apps/web`：`coordinator-models.ts` 和测试
- [x] 6. `apps/web` 数据层和假 Server：`client.ts`、`coordinator-sync.ts`、`fake-server/coordinators.ts`，对照测试
- [x] 7. `apps/web` 界面：`Models.tsx`、`ThreadColumn.tsx`、`TitleMenu.tsx`、`CoordinatorWorkPage.tsx`、`CoordinatorPage.tsx`。保存队列由 `coordinator-models-queue.ts` 和 `CoordinatorSync` 持有。`CoordinatorModels.stories.tsx` 覆盖空页面、标题菜单和已结束状态。
- [x] 8. 文档：`kb/docs/server-api.md`、`kb/docs/web/agent-config.md`、`kb/docs/web/data.md`、`kb/docs/storybook.md`、`kb/docs/stack.md`、`packages/coordinator/AGENTS.md`。D304 的基础设计已在 `kb/docs/coordinator/` 记录。
- [x] 9. 收尾：运行根目录检查并完成实机走查，结果见下

### 测试与验证

**按验收标准**：

| # | 测试 |
|---|---|
| 1 | 故事：新建出来的 Coordinator 空页面输入框上方有「Router」「Worker」两个选择器，字是 `sonnet-5-5`（见风险：PRD 里这条写的是「Sonnet」）。`coordinator-models.test.ts`：`view` 对只有 `router`、`default` 的快照没有单独设的 role |
| 2 | 包：`defaults.test.ts`（新）`setDefaults` 之后 `open_worker` 不带 role 开出的 `crd_workers` 行是新的值；Server：PUT 之后 `GET` 的 `meta.defaults.default` 变了。实机：见下 |
| 3 | 包：只把 `verify` 设成另一个值，`open_worker({role:'verify'})` 用它、`role:'execute'` 用 `default`；`coordinator-models.test.ts`：`toInput` 只带 `roles.verify` |
| 4 | Server：Router 为 Codex → `400 invalid_request`（`create` 同）；故事：Router 和 `advisor` 的 `AgentSelector` 里没有 Codex 选项。`advisor` 不另验：Worker 是 Codex 而 `advisor` 在跟着时，包的 `chooseAgent` 照现有行为拒绝并报给 Router（现有测试已覆盖，不新增） |
| 5 | 包：改 `default` 后已存在的 `crd_workers` 行不变，之后新开的变；`router` 改了之后，换 session（`retryRouter` 走 `replace` 的那条）开出的新 session 用新值，当前 session 的行不变。`coordinator-models.test.ts`：`routerNote`、`workerNote` 的文字，改回来 `routerNote` 为空。故事：标题菜单里的灰字 |
| 6 | Server：`create` 总是 Sonnet、没有单独 role（`coordinator-defaults.test.ts`）；Web：选择保存在 `CoordinatorSync` 和 Server，另开 Coordinator 从 Sonnet 开始 |
| 7 | Server：已 end 时 PUT 409 `coordinator_ended`；故事：已 end 的 Coordinator 标题菜单里选择器不可点 |

**按代码的形状选的测试**（`kb/docs/testing.md`）：

- property（固定种子）：包里，任意合法的 `defaults`（`router`、`default` 加任意子集的 role）经 `setDefaults` 读回来逐字段相同，没写的 role 的键不存在；`open_worker` 对没键的 role 用 `default`，对有键的用它自己的。
- property（Web，`coordinator-models.test.ts`）：对任意快照，`view` 再 `toInput` 得回同一份 `{ router, default, roles }`；Worker 改了之后，没键的 role 的显示值跟着变，有键的不变。
- 对照（假 Server 对 Server）：`coordinator-fake-contract.test.ts` 和 `coordinator-api.test.ts` 用同一批输入（含 `roles` 缺键、有键、Router 为 Codex、目录里没有的模型、已 end）对假的和真的 PUT，期望表写成同一份数据（拷在两个测试里，注释写明要同步）。
- `modelWords`：几个例子加 property（任意 `claude-` 开头的 id 结果不再以 `claude-` 开头；没有 effort 时不含 `·`）。
- 新测试要见过失败：把 `setDefaults` 里 Router 的 Claude 检查去掉、把 `coordinatorDefaults()` 改回填满八个键，看对应的测试变红。

**必查的核对项**：R1（假 Server、试验台跟上）、R7（`modelWords`、两条说明文字只在 `coordinator-models.ts` 一处，空页面和标题菜单共用）、R9（`Models` 在空页面和标题菜单之间是两个挂载点，选到一半、请求在途时说了第一句话——行消失、菜单里还在存——结果仍然到达，显示不丢）、R10（popover 和 `menu-back` 的层级）。

**实机走查**（动了 Server 的 Coordinator 逻辑，对着真实的 claude；用 `pnpm stack`，不用 `dev` 组；真实运行都用 Sonnet 或目录里的别的便宜模型，不用 Opus 真跑一个回合）：

1. `apps/e2e` 里 `pnpm stack up`，`pnpm stack new-repo`，`pnpm coordinator-bench project <目录>`、`new <项目 ID>`。
2. stack 的 Web 上（`agent-browser`）打开空页面：看到「Router」「Worker」两个选择器；把 Worker 改成目录里的另一个模型（Effort 选一档），展开「按 role 分别选」把 `verify` 设成第三个；`pnpm coordinator-bench show <ID>` 的 `meta.defaults` 里是这些值。
3. 说第一句话让 Router 开一个 `execute` 的 Worker 和一个 `verify` 的 Worker（`say` 里写明名字和 role）；`cd apps/server && pnpm coordinator:inspect <ID>`：「各 role 的默认」是选的值；「会话和花费」里 Worker 的模型：`execute` 用 Worker 选的、`verify` 用单独设的、Router 还是 Sonnet。Opus xhigh 那条验收用快照核对：`pnpm coordinator-bench models <ID> --worker claude/claude-opus-5-5/xhigh`，再开一个 Worker，`coordinator:inspect` 看到会话快照是 `claude-opus-5-5`、`xhigh` 后立刻归档，不让它跑回合。
4. 说了话之后在标题菜单里把 Worker 改回 Sonnet：已经开出的 Worker 的会话不变（`coordinator:inspect`）；把 Router 改成别的模型：菜单里写「下一条 Router session 起用 …」；用「换 Router 的 session」（或 `retry`）让它换一条后，`coordinator:inspect` 里新 session 的模型是新的。
5. 新建第二个 Coordinator：空页面又是 `sonnet-5-5`。
6. End 第一个，标题菜单里的选择器不能点。
7. 收尾 `pnpm stack down`，`mac-dev-cleanup --only browser`。

### 2026-12-04 走查记录

- 接口进入 API 84，指纹追加一次。`packages/http` 的契约由 `f74ee00d` 提交。
- 隔离栈使用真实 Claude Code 2.1.333。空页默认 Sonnet，改 Worker 为 Haiku，`verify` 单设 Sonnet medium。Router 开出的两个 Worker 分别采用了保存的选择。标题菜单把 Worker 改成 Sonnet low，后开的 Worker 采用新值，原来的会话快照保留。Opus xhigh 由包内启动参数测试覆盖。
- Router 的当前 session 沿用原 Effort。隔离栈里保留一个待处理 batch，换第 2 条 session 后采用新存的 Sonnet low，并完成真实回合。
- Router 和 `advisor` 的选择器只列 Claude。在菜单里连续按两次 Esc，先关选择器再关菜单。820×620 窗口内可打开 role 选择器。「跟着 Worker」移除覆盖，新建的两项仍为 Sonnet，结束后选择器只读。
- 证据在 `tmp/2026-12-04-coordinator-questions-and-models/`，含 `models-worker-snapshots.json`、`models-probe-inspect.json` 和三张走查截图。已关闭隔离栈和测试浏览器。
- 根目录类型检查、Storybook 和 API 指纹校验通过。变更测试被基线已有的七条术语记录拦住。按同一包范围补跑后，有两项失败来自未改动的测试：CLI 的 `plan show` 钩子超时，Server 进程监控用例的内存读数与期望相差 100 MB。详情见 `models-test-changed.log` 和 `models-test-packages.log`。

### 风险与待定

- **验收 1 的字面不一致**：PRD 的验收 1 写「Router：Sonnet」「Worker：Sonnet」，交互里写选择器上是简短的 Model 名「sonnet-5-5」。这里按交互的写，验收 1 当作泛指。
- **已有的 Coordinator 里八个键都在**：D299 之后建的 Coordinator（dev 上）存的是全部八个键，按新规则每个 role 都算「单独设了」，改 Worker 不会带动它们。没有写迁移（这一期不加 SQL 迁移）；影响只在 dev 上当天建的几个，用户在表里点「跟着 Worker」就能把键去掉。想一次清掉，要加一个把「值等于 `default` 的 role 键」删掉的迁移，是单独的一项。
- **恢复跟随**。role 的弹出选项有「跟着 Worker」，选中后移除该 role 的键（D306）。
- **读「每个 role 都有键」的地方**（改成两键存储后逐个核对过）：
  - `prompts` 的 `deviceSections`（Router 的 Status「Role defaults」）已经把缺的 role 补成 `defaults.default`，不用改；
  - `workers/registry.ts` 的 `openWorker` 已是 `defaults[role] || defaults.default`，不用改；
  - `coordinator-inspect.ts` 的「各 role 的默认」只列存了的键，要改成列有效值并标「跟着 Worker」；
  - Web 的 `CoordinatorMeta.defaults` 类型只要求 `router` 和 `default`，不用改；
  - 断言八个键的测试：`coordinator-defaults.test.ts` 的前两条和那条 property、`coordinator-host.test.ts` 约 155 行和 189 行；
  - `create` 里的 `codexRoles`（`Object.entries(defaults)`）现在只会列点名的 role，默认含 Codex 的错误提示里不再带跟着 Worker 的 role，可以接受。

  与「跟着 = 没有键」矛盾的代码没有找到。
- **`advisor` 只能 Claude 是临时限制**：这里没有为它加任何东西（不钉住、不另校验）。Worker 是 Codex 而 `advisor` 在跟着时，界面上 `advisor` 行显示「跟着 Worker」，Router 开 `advisor` 时被现有的 `advisor_claude_only` 拒绝并报给用户。限制取消时去掉选择器里 `advisor` 的 `agents={['claude']}` 和 `chooseAgent` 里那一行即可。
- **Effort 的默认写法**：`AgentSelector` 换模型时会把 Effort 填成该模型的默认档（显式值），不是 `null`；用户要「默认」得在 Effort 里选「默认（…）」。选择器上的字因此常常带着 Effort（「opus-5-5 · xhigh」）。如果希望换模型后 Effort 保持「默认」，要给 `AgentSelector` 加一个选项。
- **popover 在标题菜单里**：菜单有全屏遮罩 `menu-back`，Esc 也被菜单接着。popover 的层级和 Esc 的先后（先关 popover，再关菜单）要在故事里验；验不过就改成在菜单里就地展开，不用 popover。
- **设备目录读不到的时候**：选择器里没有可选的模型，只显示当前值；目录在读取中不标红。这一状态的文字沿用 `AgentSelector`。
- **目录校验用的是缓存**：缓存是上一次问设备的结果，设备刚升级过时可能和实际不一致；这一步只拦明显错的，真正能不能启动在 `open_worker` 时由 `chooseAgent` 再查一次，报给 Router。
- **长期开着的 Router 会话看不到新的「Role defaults」**，要它自己 `read_status`；改了 Worker 的模型之后 Router 下一次读 Status 才知道。不额外通知 Router（改 Worker 的选择不是它的事件），提示词不变。
- **试验台 `defaults` 命令**：保留，只删 `stack.md` 里把它和 Coordinator 联系起来的那一段；如果用户希望一并删除命令本身，是单独的一项。
