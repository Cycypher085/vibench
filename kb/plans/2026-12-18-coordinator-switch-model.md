---
created: 2026-12-18
tags:
  - coordinator
  - web
  - server
---

# Coordinator 换模型：标题菜单里「换一条会话」旁边加「换个模型」

来源：T137，用户原话「小问题，不挡 1.0.0：让 coordinator 可以换模型，在「换一条会话」旁边增加「换个模型」按钮，点了之后选个新的模型之后换会话启动」。相关的 plan：[标题菜单](2026-12-16-title-menu-config/index.md)、[开工面板](2026-12-16-start-options/index.md)。

> 状态：定稿。用户定了两条：生效时机是下一批话（Q238 选 A），重新读取配置文件时保留用户选的模型（Q239 选 B）。

## PRD

### 背景

Coordinator 开工时选好模型，之后就一直用它。用户中途想换（模型答得不好、额度快用完、想换成更便宜或更强的），现在只能 End 再重新开一个，或者让 Coordinator 自己去改配置再换会话。标题菜单里已经有「换一条会话」，换模型应该就在它旁边，一步做完。

### 目标

在标题菜单里选一个新模型，Coordinator 的下一条会话就用它，进度靠现有的简报接上。

### 功能与交互

**入口**：工作页标题菜单「当前会话」那一行右边，「换一条会话」的左边，多一个「换个模型」。桌面和手机是同一个菜单。

**什么时候有这个按钮**

| Coordinator 的情况 | 「换个模型」 |
|---|---|
| 开着，已经有会话 | 有 |
| 开着，还没有会话（「还没有会话，说第一句话就会开一条」） | 有，选了就是第一条会话用它 |
| 已经要求过换会话（这一行写「当前会话，下一批话会送进新的一条」，「换一条会话」不显示） | 有，改的是那条新会话的模型 |
| Coordinator 停下了，要你处理 | 有，选了当场换一条会话、用新模型重试（和「换一条会话再试」一样） |
| 已经 End | 没有 |

**选模型**：点了弹出和开工面板同一个模型选择面板，只列这台设备上能当 Coordinator 的 Agent 和模型，可以选 effort。面板标出当前设置的那个。第一张是「跟随配置文件」：选它就是不再用自己选的，回到配置文件写的模型（也换一条会话）；只在现在的模型不是配置文件里的时候出现（你换过的、开工时选的、Coordinator 自己中途改的都算）。

**选了以后**（Q238：A）

- 不弹确认，选了就生效：Coordinator 的模型设置改成选的这个，同时要求换一条会话。
- 正在处理的那一批话照旧用原来的模型做完；**下一批话送进一条新会话**，用新模型，带着简报。Coordinator 空闲时，用户发下一句话时开新会话。
- Coordinator 停下了的，当场换。
- 菜单里「当前会话」这一行变成「当前会话，下一批话会送进新的一条」，模型那一格仍是当前会话实际用的；配置那一节的模型写新选的，旁边标「你中途换的」，并提示「现在这条会话还是〈旧模型〉，下一批话送进新会话后按这个来」。
- 没换成（模型在设备上不可用、设备离线、Coordinator 刚 End 了）：「当前会话」下面用红字写原因，按钮留着可以再试，设置不变。
- 选的和当前设置一样：关掉面板，什么都不做。

**Thread 上**：每换一次模型多一行系统记录，例如「你把 Coordinator 的模型换成 Sonnet 5.5 · high · 下一批话生效」；选「跟随配置文件」的写「你把 Coordinator 的模型换回配置文件里的 Opus 5.5 · 下一批话生效」。真的换了以后照旧出现「Coordinator 换了一条会话（第 N 条）· 你要求的」。还没有会话时这一行写「· 第一句话开会话时用它」。

**重新读取配置文件**（Q239：B）：用户用「换个模型」选的模型**保留**，和开工时选的一样，不算「中途改的」。

- 配置那一节的蓝底提示「中途改了 N 项……重新读取会取消」不把它算进去（那里只列 Coordinator 自己中途改的）。
- 重新读取后，这个模型在设备上仍可用就照旧；用不了了（设备上没有这个模型了）就回到配置文件写的，结果那句写「你中途换的 Coordinator 的模型〈X〉现在用不了，改按配置文件」。
- 配置文件的 ⓘ 改成：「……开工时选的和你用「换个模型」选的会保留，中途改的会取消。」
- 想回到配置文件的模型，用「换个模型」里的「跟随配置文件」。
- Coordinator 自己之后又改了它的模型（`set_preference`），以后来的为准，标记变回「中途改的」，重新读取会取消。

**ⓘ 里补一句**（当前会话那一行）：「换个模型：选一个新模型，下一批话送进用它的新会话，同样带着简报。重新读取配置文件也不会把它改回去。」

**用词**：只说 Coordinator，不说 Router。

### 不做的事

- Worker 不加「换个模型」。Worker 的模型由 Coordinator 派活时按配置选；顾问型 Worker 的「换一条会话」不动。
- 不改配置文件，不写回 `coordinator.yaml`。
- 不改 Claude 订阅 / Claude API 的选择（见「风险与待定」第 2 条）。
- 不在开工面板以外的地方另做一个模型选择器。
- 不发布到 live，发布随下一次版本。

### 验收标准

1. 开着的 Coordinator，标题菜单「当前会话」右边有「换个模型」和「换一条会话」；End 之后没有。
2. 选一个不同的模型后：菜单写「当前会话，下一批话会送进新的一条」，配置里的模型是新的、标「你中途换的」；Thread 上多一行写明新模型。
3. 再发一句话：Coordinator 换到一条新会话，新会话的模型（菜单「模型」一格、会话记录里观测到的模型）是选的那个；进度没丢（它知道之前在做什么）。
4. Coordinator 正在处理一批话时换模型，这一批照旧用旧模型做完，不被打断。
5. Coordinator 停下了时换模型，当场用新模型重试。
6. 选了设备上不可用的模型，或设备离线：红字写原因，设置和会话都不变。
7. 已经要求过换会话时再换模型，只改模型，不重复要求，Thread 上多一行新模型的记录。
8. 390 像素的手机，1024、1280 像素的桌面，「当前会话」那一行两个按钮都放得下，不横向溢出。
9. 换过模型以后点「重新读取」：模型仍是换的那个、标记仍是「你中途换的」，蓝底提示里不列它；Coordinator 自己中途改的照旧被取消。
10. 换的模型从设备上消失后再「重新读取」：回到配置文件的模型，结果那句写明原因。
11. 在「换个模型」里选「跟随配置文件」：模型回到配置文件写的，标记消失，下一批话进新会话用它。

## Tech Design

### 方案

「换个模型」= 用户改 Coordinator 的 `router.models`（记成新的一种覆盖 `by: 'user'`），再做一次「换一条会话」，两件在 Server 的同一个事务里。大部分现成：

- Router 开会话时读 `coordinator.defaults.router`（`packages/coordinator/src/composer/launch.ts` 的 `routerLaunch`），新会话自然用新模型；正在跑的会话的模型是开会话时存下的快照（`router.session.choice`），不受影响。这守住 AGENTS.md「Agent 配置按会话快照」：换模型只影响之后的新会话。
- 改设置走 `changePreference`（`preference/runtime.ts`）的 patch 分支，和 Router 的 `set_preference` 同一条路，只是覆盖的来源记成 `user`。菜单现有的「会话和设置不一致」提示直接适用。
- 换会话走 `switchRouterSession` 现有的三种结果（`none` / `next` / `now`），规则不动。

关键决策：

- **一个新接口，不让 Web 连发两个请求**。备选是 Web 先调一个「改设置」接口再调 `switch-session`：中间失败会留下「设置改了、没要求换」的半截状态，而且现在根本没有给用户改设置的接口。
- **生效时机按 `next`（Q238：A）**：选了以后下一批话进新会话，停着时当场换。否决的是选了立刻开新会话：新会话开出来没有可处理的话，还会在 Coordinator 工作时打断这一批。
- **覆盖的来源新增 `user`，重新读取时保留（Q239：B）**。三种来源和重新读取时的去留：

  | `by` | 谁改的 | 菜单的标记 | 重新读取 |
  |---|---|---|---|
  | `start` | 开工面板 | 开工时选的 | 模型仍可用就保留，否则改按文件 |
  | `user` | 「换个模型」 | 你中途换的 | 同 `start` |
  | `session` | Coordinator 自己（`set_preference`） | 中途改的 | 取消 |

  `user` 目前只用于 `router.models`。同一项只有一条覆盖，后来的替换先前的：用户换过后 Coordinator 自己又改，就变成 `session`；反过来也一样。
- **「跟随配置文件」是撤掉这条覆盖的唯一入口**。保留以后，重新读取不再能回到文件的模型，所以选择面板留着「跟随配置文件」那一张：选它就重新读一遍文件，只把 `router.models` 换回文件写的、去掉这一条覆盖，其他设置和覆盖不动，同时要求换会话。备选是只能手动在列表里选回文件的模型：标记会一直留着，而且文件以后改了也跟不上。
- **Thread 记录沿用 `switch_requested`，加可选的 `model` 和 `followsFile`**。备选是新事件 `model_changed` 再加一条 `switch_requested`：同一个动作画两行。沿用的好处是「· 下一批话生效」的现有规则（`pendingSwitchRequest`，只认最后一条）直接适用：再换一次模型就写新的一条，旧的那一行自然不再接这句。
- **告诉 Coordinator 这是用户选的**：给 Agent 看的配置说明里，`by: 'user'` 的覆盖后面注明 chosen by the user，让它不要随手改回去。只是提示，不加强制（风险 3）。
- **选择面板复用开工面板的 `AgentPicker`**（经 `features/coordinator/Models.tsx`）。

### 数据变动

没有表结构变动，不用迁移。

- `crd_coordinators.preference` 的 `overrides[].by` 多一个取值 `'user'`。旧行只有 `start`、`session`，照旧读。
- 换模型：`overrides` 里 `router.models` 那一条换成 `{ path: 'router.models', by: 'user' }`，`defaults.router` 换成新选的。
- 跟随配置文件：去掉 `router.models` 那一条覆盖，`preference.router.models` 换成文件里的列表，`defaults.router` 按它重新选。
- Thread 记录 `system.event` 的 `switch_requested` 内容多两个可选字段 `model`、`followsFile`；旧记录没有它们，按原来的说法显示。

### 接口变动

- 新接口 `POST /api/coordinators/:id/router/switch-model`
  - 正文二选一：`{ model: { agent: AgentId; model: string; effort: string | null } }`（和开工的 `routerModel` 同一个形状，同样只收 `ROUTER_AGENTS`），或 `{ followFile: true }`。
  - 200：`CoordinatorRouterSwitchResponse`（`rev`、`summary`、`router`、`switched`），和 `switch-session` 一样；设置的变化经现有推送和随后的读取到 Web。
  - 错误：Coordinator 不存在 404；已经 End 409；模型在设备上不可用（`PreferenceError` `unavailable`）、设备不允许 claude、API 未就绪，按开工时的同类错误返回；`followFile` 时文件读不到、写错、设备离线，按「重新读取」的同类错误返回。文字都用「Coordinator」。
- `packages/http`：新增 `CoordinatorRouterModelInput`；`CoordinatorPreference.overrides[].by` 加 `'user'`；`switch_requested` 加 `model?: { agent; model; effort }`、`followsFile?: true`。
- `packages/coordinator`：`Preference.overrides[].by` 加 `'user'`；对外接口加 `switchRouterModel(id, input: { model: { agent; model; effort } } | { followFile: true }, by): Promise<{ switched: RouterSwitched }>`（`followFile` 要先读文件，所以是异步，和 `reloadPreference` 一样）。
- `packages/prompts`：`PreferenceView.overrides` 带上 `by`，`preferenceText` 给 `user` 的覆盖加注。
- `API_VERSION` 加一（实施时取当时的下一个号，今天是 147 → 148），`apps/server/src/http/api-contract.ts` 加这条接口、`by` 的新取值和记录字段，根目录 `pnpm api:contract --record --base HEAD`。
- 协议（`packages/protocol`）不动：Dispatcher 只是照常开一条新会话，读文件用现有的检查命令。
- Web：`CoordinatorActions` 加 `onSwitchRouterModel?: (input: { model: CoordinatorModelChoice } | { followFile: true }) => Promise<RouterSwitchAnswer>`，经 `ThreadColumn` 传到 `TitleMenu`。

### 风险与待定

1. **重新读取的规则变了一处**：以前重新读取后，Coordinator 的模型只会是文件的或开工时选的；现在多了用户中途换的。重新读取的 Agent 工具（`set_preference reload:true`）走同一个函数，也保留它。
2. **⚠️ 用 Claude API 的 Coordinator 换到 Codex 或 Antigravity 再换回 Claude，会变成用订阅**：Provider 只记在 `defaults.router.provider` 上，`changePreference` 拿当时的值，换到别的 Agent 时就丢了。Router 自己用 `set_preference` 时今天就有这个问题。这次不修，菜单的「用 Claude API」照实显示；实施时写一条测试固定这个现状，并记进 `kb/known-issues.md`。用 API 的 Coordinator 很少，修法（在 Coordinator 上单独记 Provider）另开 Issue。
3. **Coordinator 之后自己 `set_preference` 改 `router.models` 会盖掉用户选的**：后来的赢，标记变成「中途改的」，下一次重新读取就取消。配置说明里注明了是用户选的，Coordinator 很少改自己的模型，不另加保护（用户的偏好：Agent 之间的约束是引导，不做强制）。
4. **路径和 T134 / T135 / T136 重叠**：`CoordinatorWorkPage.tsx`、`ThreadColumn.tsx`、`pages/CoordinatorPage.tsx` 归 T134、T136，`lib/coordinator-sync.ts`、`lib/coordinator-thread.ts` 归 T135。实施排在 T136 提交之后，见「实施步骤」。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- **换会话**：`packages/coordinator/src/commands.ts` 的 `switchRouterSession`：停着且有没处理完的一批 → `now`（`personRetries(..., 'replace')`）；没开过会话 → `none`；否则 `setRouterSwitch` 并写 `switch_requested` 记录 → `next`，`delivery.ts` 的 `plannedSwitch` 在下一批时换。Server 的 `apps/server/src/domain/coordinators.ts` `switchRouterSession` 包一层，`apps/server/src/http/app.ts` 的 `POST …/router/switch-session`。
- **改设置**：`preference/runtime.ts` 的 `changePreference(ctx, tx, id, undefined, patch)` → `patch` → `effective.ts` 的 `patchPreference` → `overlay(..., 'session')` → `applyPreference`（没有可用的 Router 模型时抛 `PreferenceError('unavailable')`）→ `updateCoordinator` 写 `preference`、`defaults`、`routerMode`。Router 的 `set_preference`（`tools/preference-tools.ts`）就是这样调的。`by` 的类型在 `preference/schema.ts:76` 和 `effective.ts` 的 `overlay` 签名。
- **重新读取**：`runtime.ts` 的 `reload(current, inspection)`：`session` 的覆盖全部进 `dropped`；`start` 的 `router.readProject`、`router.notify` 原样带过去，`router.models` 在模型仍能解析时带过去、否则进 `dropped`；然后 `effectivePreference(files, inspection, start)` 把带过去的统一记成 `start`。之后写一条 `preference_changed` 记录（`dropped` 给 Web 和 Agent 看）。Web 的 `reloadPreference` 入口在 `apps/server/src/domain/coordinators.ts:312`，Coordinator 包里是 `index.ts` 的 `reloadPreference`（先 `inspectPreference` 再进事务）。
- **菜单里覆盖的说法**：`apps/web/src/lib/running-preference.ts` 的 `overrideMark`（`start` → 开工时选的，其余 → 中途改的）、`midwayChanges`（只数 `session`）、`reloadedWords`（`start` 被丢掉时说「现在用不了，改按配置文件」）；配置文件的 ⓘ 在 `features/coordinator/PreferenceSection.tsx:68`。
- **给 Agent 看的配置**：`packages/prompts/src/coordinator/preference.ts` 的 `preferenceText` 只列覆盖的 `path`（`PreferenceView.overrides: { path }[]`）。
- **开工时选模型**：`apps/server/src/domain/coordinators.ts` 的 `prepare` 校验 `ROUTER_AGENTS`、`assertClaudeAllowed`，把 `routerModel` 拼成 `agent/model/effort` 文本放进 `models`；`checkPrepared` 查 API 就绪。
- **Web 菜单**：`apps/web/src/features/coordinator/TitleMenu.tsx` 的 `Session` 画「当前会话」一行和「换一条会话」，结果文字用 `lib/coordinator-lifecycle.ts` 的 `switchedWords`、`heldSwitch`、`heldSwitchWords`。配置节的「换一条会话后才按这个来」在 `lib/running-preference.ts` 的 `coordinatorModel`（`lag`）。模型选择在 `features/coordinator/Models.tsx` 的 `CoordinatorModelPicker`（开工面板用），内部是 `features/agents/AgentPicker.tsx`，按 `canRunCoordinator` 和非 API 过滤。
- **接线**：`pages/CoordinatorPage.tsx:239` 的 `switchRouter` mutation（`routerKey`）→ `CoordinatorWorkPage.tsx` 的 `CoordinatorActions.onSwitchRouter` → `ThreadColumn.tsx` → `TitleMenu`。`lib/coordinator-sync.ts:565` 的 `switchRouter`，`lib/api/client.ts` 的 `switchCoordinatorRouter`。
- **Thread 的说法**：`lib/coordinator-thread.ts:926` 写「你要求给 Coordinator 换一条会话 · 下一批话生效」，`pendingSwitchRequest`（:880 起）决定接不接后半句。Router 那边 `composer/batch.ts:106` 用 `@vibench/prompts` 的 `switchRequestedText()`。
- **假 Server**：`apps/web/src/storybook/fake-server/coordinators.ts`，对照样例 `test/coordinator-fake-contract.test.ts`。

### 逻辑变动

- **`packages/coordinator`**
  - `preference/schema.ts`、`effective.ts`：`by` 加 `'user'`。`patchPreference` 加一个参数 `by: 'session' | 'user' = 'session'` 传给 `overlay`（`set_preference` 不变）。
  - `preference/runtime.ts`：
    - `changePreference` 的 patch 分支能带 `by`（只有换模型用 `user`）。
    - `reload`：`user` 的 `router.models` 和 `start` 的一样判断能不能用，能用就带过去，但不并进 `start`：先 `effectivePreference(files, inspection, start)`，再用 `overlay(..., { router: { models } }, catalog, 'user')` 盖上，保住 `user` 的标记；用不了进 `dropped`。
    - 新增 `followFile(current, inspection)`：读不到、写错的文件按 `reload` 同样的 `PreferenceError` 报；用 `effectivePreference(files, inspection)` 取文件的 `router.models`，换进 `current`，去掉 `router.models` 的覆盖，其他不动。这一步不写 `preference_changed` 记录（换模型的记录由下面的 `switch_requested` 承担）。
  - `commands.ts` 新增 `switchRouterModel(ctx, id, input, by, inspection?)`：一个事务里 `requireState(open)` → 按 `input` 改设置（`model`：`changePreference` 的 patch 分支、`by: 'user'`；`followFile`：`followFile`）→ `applyPreference` 不过就原样抛 `PreferenceError` → 和 `switchRouterSession` 同一套判断。把 `switchRouterSession` 事务内的部分抽成 `requestRouterSwitch(ctx, tx, coordinator, record)` 两边共用。`model` 和当前 `defaults.router` 的 agent、model、effort 都相同时直接返回现状，不改设置、不写记录（和 PRD「选的和当前设置一样」一致；Web 那边已用 `lib/start-preference.ts` 的 `sameModel` 先挡掉，这里是兜底）。
  - `index.ts`：`switchRouterModel` 是异步的，`followFile` 时先 `inspectPreference`（照 `reloadPreference`）再进事务。
  - 记录：换模型时**每次**写一条 `switch_requested { who: 'router', model, followsFile? }`（`next` 已经要求过也写；`now`、`none` 也写，让 Thread 留下换了什么）。只换会话时规则不变。`types.ts` 的 `SwitchRequestedContent` 加这两个可选字段。
- **`packages/prompts`**（改之前读 `kb/docs/agent-messages.md`）：
  - `switchRequestedText(model?)`，有模型时说明换成了什么。
  - `preference.ts`：`PreferenceView.overrides` 加 `by`，`preferenceText` 给 `by: 'user'` 的路径加 `(chosen by the user)`。
- **`apps/server`**：`schemas.ts` 加 `coordinatorRouterModelBody`（`model` 和 `followFile` 二选一，strict）；`app.ts` 加路由；`domain/coordinators.ts` 加 `switchRouterModel`，开头做和 `prepare` / `checkPrepared` 一样的检查（`ROUTER_AGENTS`、`assertClaudeAllowed`；当前 Provider 是 `api` 且选的是 claude 时查 `apiReadiness`），`PreferenceError` 走 `preferenceFailure`；`api-contract.ts`。
- **`packages/http`**：`coordinators.ts` 的类型；**单独提交**，说明写原因。
- **`packages/connection`**：`API_VERSION` 加一。
- **`apps/web`**
  - `lib/api/client.ts` 加 `switchCoordinatorRouterModel`；`lib/coordinator-sync.ts` 加 `switchRouterModel`（照 `switchRouter`）。
  - `pages/CoordinatorPage.tsx` 加 mutation，用同一个 `routerKey`（两个按钮互相禁用）；`CoordinatorWorkPage.tsx`、`ThreadColumn.tsx` 传 `onSwitchRouterModel`（只加 prop，不动 T134 定下的 `memo` 和稳定性：回调要稳定，和 `onSwitchRouter` 同样处理）。
  - `TitleMenu.tsx` 的 `Session`：「换个模型」按钮 + 选择面板（从 `Models.tsx` 抽出不带触发按钮外观的面板，或给 `CoordinatorModelPicker` 一个按钮样式的变体）。`follow` 只在 `router.models` 有覆盖时传，`current` 是文件里的模型；选它发 `{ followFile: true }`。Web 手里没有覆盖之前文件的模型时，那一张写「跟随配置文件」不带模型名。结果文字共用「换一条会话」那套状态和 `switchedWords`，`switched` 为 `none` 时说「第一句话开会话时用它」。按钮在 `asked` 时也显示。当前会话 ⓘ 加 PRD 里那一句。
  - `lib/coordinator-thread.ts`：`switch_requested` 带 `model` / `followsFile` 时的说法；`pendingSwitchRequest` 不改。
  - `lib/running-preference.ts`：
    - `overrideMark`：`user` → 「你中途换的」。
    - `midwayChanges` 照旧只数 `session`。
    - `reloadedWords`：`dropped` 里来源是 `user` 的写「你中途换的 Coordinator 的模型〈X〉现在用不了，改按配置文件」，和 `start` 的分开说。
    - `lag` 在已经要求换会话时改说「下一批话送进新会话后按这个来」（需要把 `switchRequested` 传进 `coordinatorModel`）。
  - `PreferenceSection.tsx` 配置文件的 ⓘ：「开工时选的和你用「换个模型」选的会保留，中途改的会取消。」
  - `title-menu.css`：两个按钮并排，窄菜单（≤290 像素）时可以换行。
  - 假 Server 加这条接口；故事加「换个模型」的几种情况。
- **文档**：`kb/docs/server-api.md`（接口表；「Agent、Model 与 Effort」写清覆盖的三种来源和重新读取时的去留）、`kb/docs/coordinator/ui/02-work.md`（标题菜单那节）、`kb/docs/glossary.md`（只在新增术语时）。

### 实施步骤

开工条件：T136 已提交（它依赖 T134、T135），`git status` 上 `apps/web/src/features/coordinator/`、`apps/web/src/lib/coordinator-*.ts`、`pages/CoordinatorPage.tsx` 没有别人未提交的改动。

- [x] `packages/coordinator`：先写测试（见下），再加 `by: 'user'`、`reload` 的保留规则、`followFile`、`switchRouterModel` 和共用的 `requestRouterSwitch`
- [x] `packages/prompts`：`switchRequestedText(model?)`、`preferenceText` 给用户选的加注
- [x] `packages/http` 类型（单独提交）
- [x] Server：body、路由、检查、`api-contract.ts`、`API_VERSION`、`pnpm api:contract --record --base HEAD`
- [x] Web：client、sync、mutation 和传参、`TitleMenu`、Thread 和配置节的说法、CSS、假 Server、故事
- [x] 文档；`kb/known-issues.md` 记风险第 2 条
- [x] 收尾检查和 `pnpm stack` 实机走查。实机用 Codex 验证跨会话衔接，另在菜单确认 Sonnet 5.5 high 可选且重新读取保留。远程 unit 修复后通过。远程 stories 的换模型用例通过，整组仍有一项输入时页面重画的检查失败（`coordinator-redraw.test.tsx`，本地单文件补跑通过）。

### 测试与验证

- **Coordinator 包**（`bun test`，接在现有 `switchRouterSession` 的测试旁边）：
  - 有会话、空闲：设置变、覆盖是 `router.models` / `user`、`switched: next`、写一条带 `model` 的记录；下一批开的会话的 `OpenOptions` 用新模型（验收 2、3）。
  - 正在处理一批：这一批的会话不被停，下一批换（验收 4）。
  - 停着：`now`，重试的新会话用新模型（验收 5）。
  - 没开过会话：`none`，第一条会话用新模型。
  - 已经要求过：只改模型、再写一条记录，`routerSwitch` 仍是真（验收 7）。
  - 模型不可用：抛 `unavailable`，设置、`routerSwitch`、Thread 都不变（验收 6，事务回滚）。
  - 和当前设置相同：什么都不写。
  - 重新读取：`user` 的覆盖保留、来源仍是 `user`、`defaults.router` 不变；同时存在的 `session` 覆盖被取消、`start` 的照旧保留（验收 9）。这一条按「三种来源 × 模型能用 / 用不了」写成表驱动的用例，覆盖方案里那张表的每一格（验收 10：用不了时进 `dropped`、回到文件的）。
  - `set_preference reload:true` 走同一个 `reload`，同样保留 `user`。
  - 用户换过后 Coordinator 自己 `set_preference` 改 `router.models`：来源变成 `session`；反过来用户再换，变回 `user`。
  - `followFile`：`router.models` 回到文件的、覆盖去掉、其他覆盖（如 `start` 的读项目、`session` 的 guidelines）不动、写一条 `followsFile` 的记录、要求换会话（验收 11）；文件读不到时整笔不变。
  - 给 Agent 看的配置说明里，`user` 的覆盖带 `(chosen by the user)`。
  - API Coordinator 换到 Codex 再换回 Claude：Provider 变成订阅（固定现状，风险 2）。
- **Server**：接口的 200、404、409、不可用模型和不在 `ROUTER_AGENTS` 的 400；api-contract 检查通过。
- **Web 逻辑**（`pnpm test`）：Thread 带 `model`、`followsFile` 的说法和 `pendingSwitchRequest` 只接最后一条；`overrideMark` 三种来源；`midwayChanges` 不数 `user`；`reloadedWords` 分开说 `start` 和 `user` 被丢掉；`lag` 两种说法；`coordinator-fake-contract.test.ts` 加这条接口（两种正文）的样例。
- **故事**（Chromium）：菜单里两个按钮（开着、还没会话、已要求、End 没有）；选了以后的状态行和红字失败；配置节的「你中途换的」和蓝底提示不列它；选择面板在有覆盖时有「跟随配置文件」、没有时没有；390 宽和 1024 宽不溢出（验收 1、8、9、11）。改了标题菜单，跑 `pnpm test:remote stories`。
- **实机走查**（改了 Server 的会话逻辑，按 AGENTS.md 用 `pnpm stack`，不用 dev 组，模型用 Sonnet）：开一个 Coordinator（Sonnet），说一句话；菜单里换成 Haiku，看菜单和 Thread；再说一句，`pnpm session:inspect` 或菜单「模型」一格确认新会话是 Haiku，且它记得前面的事（验收 2、3）；它工作时换一次（验收 4）；点「重新读取」，模型仍是 Haiku、标「你中途换的」（验收 9）；在「换个模型」里选「跟随配置文件」，再说一句，新会话回到文件的模型（验收 11）；有 Codex 时换到 Codex 一次。390 和 1280 宽各截一张图。截图放 `tmp/2026-12-18-coordinator-switch-model/screenshots/`。
- **收尾**：根目录 `pnpm typecheck`、`pnpm test:remote unit --changed`、`pnpm test:remote stories`；不涉及托管专属代码，不跑 hosted。核对 `kb/docs/reliability-checklist.md` 的 R1（假 Server）、R2（新文件进提交）、R5（请求失败时 Web 不当成已换）、R7（「换个模型」和「换一条会话」的结果文字共用一处）。
