---
created: 2026-12-23
tags:
  - coordinator
  - quota
  - clock
  - preference
---

# 额度提醒：额度降到设定的线以下时告诉 Coordinator 调整 Worker 的模型，可以按 Coordinator 关掉

**状态**：定稿，用户已批准（E:2208，T97，需求原文 E:2183）。批准前按用户的意见改过一次（E:2195「先暂时不管 5 小时的」）：只看 7 天的额度，规则里没有 `window`。「额度恢复后也告诉 Coordinator」和「一个开关管全部、关到再打开」两项用户没有提意见，按方案写的做。后端、界面和上线都做完了（2026-12-23 19:26 起在这台 Mac 的 live 上，`3127f4042`，API 189）。

**上线后改过**（2026-12-23，T116，用户 E:2519）：工作页的开关从额度面板挪到标题菜单。额度面板写的是整台设备的额度，放在那里的开关会被当成全局的，用户收到提醒后也没找到它。下文已照新的写。额度面板里按 provider 的全局开关记在 #190，不在这里做。

文中「Router」指 Coordinator 里做调度的那个会话，界面上一律写 Coordinator。配置文件里用 `agent`（`claude`、`codex`、`agy`）指用户说的「Provider」：术语表里 Provider 已经是 Claude 的计费来源（订阅或 API），不能再用。

## PRD

### 背景

用户同时开着多个 Coordinator，每个下面有十来个 Worker，模型按 `coordinator.yaml` 里各 role 的列表选。现在额度快用完时没有任何东西告诉 Coordinator：它照旧用 Opus、Fable 开 Worker，直到额度用完、会话停下等重置。用户只能自己盯着页面上的额度按钮，再手动告诉每个 Coordinator 换模型。

已有的相关功能：

- 工作页头部的额度按钮和面板（`kb/plans/2026-12-16-topbar-quota/index.md`），只给人看。
- 会话撞到额度后等到重置自动继续，只管已经撞上的那条会话。
- Router 的 `set_preference` 可以只在当前 Coordinator 里改各 role 的模型列表，不写文件。

### 目标

- 额度降到用户设定的线以下时，Coordinator 自己知道，并按用户写的要求调整之后开 Worker 用的模型。
- 用户想把某个额度烧干净时，可以在这个 Coordinator 上关掉提醒。

### 功能与交互

#### 配置

写在 `coordinator.yaml` 里，顶层的 `quota_alerts`，一条规则管一个 Agent 的一条线：

```yaml
quota_alerts:
  - agent: claude          # claude、codex 或 agy
    below: 5               # 剩余不到百分之几时提醒，1 到 99 的整数
    instructions: |        # 原样交给 Coordinator 的要求
      不再用 Opus 和 Fable 开新的 Worker，Sonnet 可以继续用。
      各个 role 的模型列表里去掉 opus 和 fable，develop 把 astra 放在第一位。
```

- 可以写多条，同一个 Agent 也可以写几条不同的线（比如 20% 一条、5% 一条），各自提醒。最多 10 条。
- **只看 7 天的额度**（用户定，E:2195）：全部模型共用的 7 天额度，和某个模型单独的 7 天额度（如「7 天 · Fable」），哪一种先到线就提醒哪一种，提醒里写明是哪一种。5 小时的额度不看，规则里也没有选窗口的项。
- `instructions` 必填，最多 2000 字，原样发给 Coordinator，不改写。
- 不写 `quota_alerts` 就没有提醒，内置配置里没有默认规则。
- 和别的配置一样：项目的 `.agents/coordinator.yaml` 整份取代全局的，所以两份都要写；已经开着的 Coordinator 要重新读取配置才生效。
- Router 不能用 `set_preference` 改它，只有改文件才生效。

#### 提醒

- **什么时候提醒**：Coordinator 所在设备上，那个 Agent 当前账号的某一种 7 天额度，剩余低于 `below`。剩余和额度面板上的取整方法一样（用完了是 0，否则是 100 减去已用的四舍五入，最少 1），比较和显示都用这个整数，所以提醒里写的「还剩 4%」和面板一致。数字来自这台设备上会话报告的最新值，过了重置时间的不算。
- **提醒一次**：同一条规则对同一种额度，在这一轮重置之前只提醒一次。
- **提醒是什么**：Thread 里多一条系统记录，给 Coordinator 参考（`info`），不单独叫醒它。它下一次被叫醒时（Worker 交回、用户发话等）和别的消息一起读到。记录里写：哪个 Agent、哪一种额度、还剩多少、什么时候重置，后面是用户写的 `instructions`，并要它把改了什么记进 Status，方便之后改回来。
- **Coordinator 怎么做**：照 `instructions` 办，通常是用 `set_preference` 改各 role 的模型列表。这只影响之后新开的 Worker。已经开着的 Worker 继续用原来的模型，要不要换人由 Coordinator 按 `instructions` 决定，系统不强制。
- **用户看到的**：Thread 上一行「额度提醒：Claude 的 7 天额度还剩 4%（低于 5%），12 月 25 日 09:00 重置。已把配置里的要求告诉 Coordinator」，下面原样显示 `instructions`。
- **额度恢复**：提醒过的那种额度重置了（到了重置时间，或者报告的剩余回到线以上），再记一条给 Coordinator 参考的记录：之前那次提醒的限制不再适用，把为它做的改动改回去。界面上一行「Claude 的 7 天额度已重置，已告诉 Coordinator 可以恢复原来的模型」。
- **不提醒的情况**：Coordinator 已结束；这个 Coordinator 的 Claude 走的是 API（按量计费，没有订阅额度）时不看 `claude` 的规则；那种额度还没有任何数字。

#### 关闭

- 每个 Coordinator 一个开关，默认开。关掉以后这个 Coordinator 不再收到任何额度提醒，别的 Coordinator 不受影响。一直关着，直到用户再打开。
- **在哪里关**：两处，是同一个开关，都写「关闭额度提醒」，关着时写「打开额度提醒」。配置里没有 `quota_alerts` 的 Coordinator 两处都不显示。
  - 工作页点标题打开的菜单，在「改名」和「End」之间，桌面和手机都有。点了菜单不关，字当场换成另一个。
  - 首页进行中的 Coordinator 那一行右边的「…」菜单，在「结束」上面。手机上没有「…」。
- **在哪里看规则**：工作页标题菜单的「配置」里「额度提醒」那一行，例如「Claude 的 7 天额度低于 5%」，关着时前面标「已关闭」，展开是要求的原文。额度面板里不写规则，也没有开关。
- **关的时候有提醒还在生效**（已经提醒过、额度还没重置）：记一条给 Coordinator 参考的记录，告诉它用户关掉了额度提醒，之前的限制不再适用，把改动改回去。这样「烧干净」不用再另外跟它说一遍。
- **再打开时**：如果那时额度已经在线以下，会马上提醒一次。
- Thread 上各记一行「你关闭了额度提醒」「你打开了额度提醒」。

### 不做的事

- 系统不自己改模型列表，也不自己给正在工作的 Worker 换模型。改什么全看 `instructions` 和 Coordinator 的判断。
- 不看 5 小时的额度（用户：先暂时不管）。以后要加时，在规则上加一个可选的 `window`，不写仍然只看 7 天，已有的配置不用改。
- 不按 Agent 分别关：一个开关管这个 Coordinator 的全部规则。
- 不做全局开关（一次关掉所有 Coordinator 的提醒）。额度面板里按 provider 开关记在 #190。
- 关闭不会到点自动打开。
- 不发系统通知或手机推送。
- 不主动去查额度：数字只来自这台设备上会话的报告，在别处（如终端）用掉的要等下一次报告才算进来。
- 不在页面上编辑规则，规则只在配置文件里改。

### 验收标准

1. `coordinator.yaml` 里写了 `quota_alerts`，新开的 Coordinator 的配置面板和 Router 的 `read_status` 里都能看到这些规则；写错（缺 `instructions`、`below` 是 0、`agent` 不认识）时和别的配置错误一样报出行号。
2. Claude 的 7 天额度从 6% 降到 4%，规则是 `claude` 低于 5%：Thread 上出现一条额度提醒，不叫醒 Router；之后 Worker 交回时，Router 收到的那一批里有这条提醒和 `instructions` 原文。
3. 提醒之后额度继续降到 2%：不再提醒。
4. 那种额度到了重置时间：出现一条恢复的记录。之后再降到线以下，重新提醒。
5. 同一个 Agent 写了 20% 和 5% 两条：降到 18% 提醒一次，降到 4% 再提醒一次，各带各的 `instructions`。
6. 5 小时的额度降到 1%、7 天的还在线以上：不提醒。「7 天 · Fable」降到线以下：提醒，写明是 Fable 的 7 天额度。
7. 在首页那一行的菜单里关掉：之后额度降到线以下不提醒；别的 Coordinator 照常提醒。关的时候有提醒在生效，Router 下一批里读到「用户关掉了额度提醒」。
8. 再打开：额度已在线以下时马上提醒一次。
9. 工作页的标题菜单里有同一个开关，桌面和手机都能用；在一处关掉，另一处跟着变。额度面板里没有规则和开关。
10. 配置里没有 `quota_alerts`：没有任何提醒，两处菜单里都没有这一项。
11. Router 用 `set_preference` 传 `quota_alerts` 被拒绝。
12. 这台 Mac 的 live 升级到带这个功能的版本，全局和 vibench 项目的 `coordinator.yaml` 里都有 Claude 低于 5% 的那条规则。

## Tech Design

### 方案

在 Coordinator 包里加一个时钟（和 Task 的检查、Flag 的检查并列）。每个开着、有规则、开关开着的 Coordinator，每分钟看一次它所在设备的额度；额度的数字由 host（Server）从已有的 `agent_quota` 表读给它。看出该提醒的，往 Thread 记一条 `system.event`，`expects: 'info'`，文字在 `@vibench/prompts`。提醒过什么记在 `crd_coordinators` 的一个新列上，据此去重和判断恢复。

用户选的是「提示词驱动」：系统只负责在对的时候把话带到，改什么由 Router 照用户写的要求做。考虑过另一种做法：配置里直接写「低于 5% 时排除 opus、fable」，由系统自己过滤各 role 的列表、重置后自动恢复。它更确定、不花 Router 的回合，但只能表达「排除模型」这一种调整，而且要在快照上再叠一层会自己变的规则。按用户的要求和「先用起来」的原则不做；以后觉得 Router 改得不稳，再在这条规则上加一个可选的 `exclude`。

用 `info` 不用 `act`：改模型列表只影响之后新开的 Worker，而开 Worker 只发生在 Router 醒着的时候，那时它一定已经读到这条记录。单独叫醒它一次只会在额度最紧的时候多花一个回合。

### 数据变动

- `crd_coordinators` 加一列 `quota_alerted`（JSON，可空）：现在生效的提醒，键是 `<agent>/<below>/<window>`，值是 `{ at, seq, resetsAt }`。旧行是 NULL，等于没有提醒过。迁移只加列，不动行。
- `crd_coordinators.features`（已有的 JSON）多一个键 `quota_alerts`，缺键按开着算，不迁移。
- `crd_coordinators.preference`（已有的 JSON 快照）多一个可选键 `quotaAlerts: { agent, below, instructions }[]`，缺键按空算。
- `agent_quota` 不变，只读。

### 接口变动

API 版本 188 → 189。Server 和设备之间的协议不变。

- `PATCH /api/coordinators/:id`：正文除了 `{ title }`，也收 `{ quotaAlerts: boolean }`，两个至少给一个。
- `CoordinatorMeta.features` 多 `quota_alerts: boolean`；`CoordinatorPreference` 多 `quotaAlerts`（同上面的结构）。
- `DeckCoordinatorRow` 多 `quotaAlerts: 'on' | 'off' | null`，`null` 是没有规则。
- Thread 的 `system.event` 多三种内容：
  - `quota_alert { agent, window, left, below, resetsAt, instructions }`，`expects: 'info'`，给 Router。
  - `quota_recovered { agent, window, below, alertSeq }`，`expects: 'info'`，给 Router。
  - `quota_alerts_switched { on, by, inForce }`：`inForce` 是关的时候还在生效的提醒（`{ agent, window, below, alertSeq }[]`）；关且 `inForce` 不空时 `expects: 'info'`，给 Router，别的情况 `expects: null`，只在 Thread 上显示。
- Coordinator 包的 host 多一个可选的读取 `agentQuota(deviceId)`：返回这台设备上每个 Agent 当前账号的额度窗口（`window`、`usedPercent`、`resetsAt`、`exhausted`）。不给就没有提醒。
- Coordinator 包多一个命令 `setQuotaAlerts(id, on, by)`。
- `coordinator.yaml` 多顶层的 `quota_alerts`；`set_preference` 的参数不收它。

### 风险与待定

- **Router 改不改得对、恢复时改不改得回来，靠它自己**。提醒的文字要它把改动记进 Status；换过会话以后它靠 Status 和简报知道改过什么。恢复时如果它用 `reload: true` 整份重读，会连用户让它在这个 Coordinator 里临时设的别的偏好一起丢掉，所以恢复的文字要写明「只改回为这次提醒改的」。真实 Sonnet 上走一遍（见「测试与验证」），不稳就调文字。
- **提醒看的数字和额度按钮上的可能不一样**：按钮写的是 5 小时和 7 天里剩得少的那个，提醒只看 7 天的。5 小时的额度用完时不会提醒，那时会话照现在的做法等到重置自动继续。
- **数字可能是旧的**：只有会话在跑时才有新的报告。旧数字只会比实际多，所以旧数字到线照样提醒；实际已经到线而没有新报告时，提醒会晚到下一次报告。
- **模型单独的额度到线也会提醒**（如「7 天 · Sonnet」），而 `instructions` 可能是按总额度写的。提醒里写明是哪一种，由 Router 判断；用户也可以在 `instructions` 里分情况写。
- **已经开着的 Coordinator 要重新读取配置才有规则**，而重新读取会丢掉 Router 在这个 Coordinator 里临时设的偏好（现有行为）。有临时设置的 Coordinator，重读后要再设一次。
- **待定**：无。

### 现状

- 配置：`packages/coordinator/src/preference/schema.ts`（zod、`Preference` 快照）、`parse.ts`、`effective.ts`（合成和 `overlay`）、`runtime.ts`（`applyPreference`、`changePreference`、`reload`）。`patchSchema` 是 `set_preference` 能改的子集，`checks`、`work_hours`、`context_limit` 已经被它排除。页面的「重新读取」和 Router 的 `reload: true` 走同一个 `reload`，会丢掉 `by: 'session'` 的覆盖。
- 开关：`packages/coordinator/src/features.ts` 的 `featureOn`，`crd_coordinators.features`。`changePreference` 写回时保留已有的键（`{ ...row.features, ...next.features }`）。
- 时钟：`packages/coordinator/src/clocks/index.ts` 的 `CLOCKS`，每 `clockEveryMs`（5 秒）一轮，每个开着的 Coordinator、每种时钟各一个事务。写法最接近的是 `flag-check.ts`：纯函数判断该不该记，`appendEntry` 记 `system.event`。给 Router 看的文字在 `composer/clocks.ts` 取值、`packages/prompts/src/coordinator/clocks.ts` 拼。
- 额度：设备上的会话包从原生消息读出额度（`packages/sessions/src/adapters/*/quota.ts`），Server 在 `apps/server/src/domain/agent-quota.ts` 的 `recordQuota` 存进 `agent_quota`（按设备、Agent、账号、窗口各一行，`usedPercent` 是已用的百分点），`presentQuota` 读出来并算 `expired`、`exhausted`。窗口的名字：Claude `five_hour`、`seven_day`、`seven_day_opus`、`seven_day_sonnet`、`seven_day_overage_included`（Fable），Codex `<limitId>:<分钟>`（`codex:300`、`codex:10080`），Antigravity `gemini-5h`、`gemini-weekly`。Web 的显示规则在 `apps/web/src/lib/devices.ts` 的 `quotaView`、`windowName`。
- host：`apps/server/src/domain/coordinators.ts` 造包时给的那一组函数（`deviceBoot`、`deviceHome`、`agentCatalog` 等），都是同步读库。
- 设置接口：`PATCH /api/coordinators/:id` 现在只收 `title`（`coordinatorSettingsBody`），`CoordinatorService.update` 调包的 `rename`。
- 界面：首页那一行的菜单在 `apps/web/src/features/deck/CoordinatorRows.tsx`（现在只有「结束」），额度面板在 `features/coordinator/QuotaButton.tsx`，判断在 `lib/coordinator-quota.ts`。Thread 上系统记录的说法在 `lib/coordinator-thread.ts`（`flag_check` 那一组）。

### 逻辑变动

**`packages/coordinator`**

- `preference/schema.ts`：`quotaAlert = { agent: 'claude' | 'codex' | 'agy', below: 1–99 的整数, instructions: 1–2000 字、不能只有空白 }`，对象是 strict 的，写了 `window` 等不认识的键照配置错误报出来；`preferenceSchema` 加 `quota_alerts`（最多 10 条）；`patchSchema` 去掉它；`fields.root` 带上，`initial_instructions` 的说明里就有。`Preference` 加可选的 `quotaAlerts`。
- `preference/effective.ts`：`effectivePreference` 从选中的文件取 `quota_alerts`（没有就是空），`overlay` 原样带着。`runtime.ts` 的 `reload` 取文件的新值，`legacy` 给空。
- `features.ts`：`featureOn` 认 `quota_alerts`，缺键为真；`effectiveFeatures` 带上。`applyPreference` 不产生这个键（它不来自文件）。
- `clocks/quota-alert.ts`（新）：
  - `sevenDay(agent, window)`：这个窗口是不是 7 天的额度。Claude 是 `seven_day` 和以 `seven_day_` 开头的，Codex 是分钟数为 10080 的，Antigravity 是 `gemini-weekly`；别的（5 小时的、不认识的）都不是，时钟不看。
  - `quotaAlertOf(rules, quota, alerted, now)`（纯函数）：返回 `{ raise, recover, forget }`。一个窗口算数：`resetsAt` 为空或晚于 `now`，并且 `exhausted` 或 `usedPercent` 不为空；剩余是 `exhausted ? 0 : max(1, 100 - round(usedPercent))`，和 Web 的 `quotaView` 同一个算法，测试里用同一组例子对照。这个 Agent 的 7 天窗口里剩余低于 `below`、`alerted` 里没有这个键的进 `raise`。`alerted` 里的键：规则已经不在了进 `forget`；`now` 不早于记下的 `resetsAt`，或者那个窗口现在算数而剩余不低于 `below`，进 `recover`。
  - `quotaAlertClock`：开关关着、没有规则、`host.agentQuota` 没给，直接返回。上次看这个 Coordinator 不到 `quotaAlertEveryMs`（默认 60 秒，记在 `ctx` 的内存里，丢了只是早看一次）也返回。Router 走 Claude API（`defaults.router.provider === 'api'`）时去掉 `claude` 的规则。然后读额度、调 `quotaAlertOf`，每个 `raise` 记一条 `quota_alert`，每个 `recover` 记一条 `quota_recovered`，更新 `quota_alerted`。
  - 加进 `CLOCKS`，排在 `flagCheck` 后面。它记的都是 `info`，全局静默只把 `act`、`reply` 的记录当动静（`quiet.ts`），所以不用改它。
- `commands.ts`、`index.ts`：`setQuotaAlerts(id, on, by)`。已结束的拒绝（`coordinator_ended`）；和现在一样的什么都不做。一个事务里改 `features`、记 `quota_alerts_switched`；关的时候把 `quota_alerted` 清空，清之前的内容放进 `inForce`。
- `store.ts`、`schema.ts`、`types.ts`：新列和它的写函数，三种内容的类型进 `ClockRecordContent`。
- `composer/clocks.ts`、`composer/batch.ts`：三种记录给 Router 的文字从 prompts 取。`read_status` 的 Preference 一节带上规则（`@vibench/prompts` 的 `preference.ts`）。
- `host.ts`：`agentQuota?` 的类型和说明；`DEFAULTS.quotaAlertEveryMs`，照别的阈值校验。
- `AGENTS.md`：「结构」表的时钟一行、入口表加命令。

**`packages/prompts`**（改之前读 `kb/docs/agent-messages.md`，同一个提交里改它）

- `coordinator/clocks.ts`：`quotaAlertText`、`quotaRecoveredText`、`quotaAlertsOffText`。`instructions` 原样放在最后，前面一行英文说明这是用户在配置里写的要求。提醒的文字包含：Agent、窗口的英文叫法（`7-day`、`7-day (Opus)`，Codex 别的 limitId 带上原名）、剩余、线、重置时间；要它现在照办、之后开 Worker 前生效，并把改了什么写进 Status。恢复和关闭的文字要它只改回为那次提醒做的改动，不用 `reload`。
- `coordinator/preference.ts`：`preferenceFields`、`initialInstructions` 里 `quota_alerts` 的说明，`set_preference` 的说明里写明它只能在文件里改。

**`packages/http`**（单独提交）

- `coordinators.ts`：上面「接口变动」里的类型。`deck.ts`：`DeckCoordinatorRow.quotaAlerts`。

**`apps/server`**

- `domain/coordinators.ts`：host 的 `agentQuota`，对设备上三个 Agent 各读当前账号（`device_agents.account`）的 `agent_quota` 行，复用 `presentQuota`。`update` 按正文调 `rename` 或 `setQuotaAlerts`，两个都给就都调。`coordinatorMeta`、Deck 的行映射带上新字段。
- `http/schemas.ts` 的 `coordinatorSettingsBody`、`http/api-contract.ts`，`API_VERSION` 加一，`pnpm api:contract --record --base HEAD`。
- 迁移：在 worktree 里 `pnpm db:generate`，读一遍生成的 SQL，只应该有一条 `ALTER TABLE crd_coordinators ADD quota_alerted`。
- `kb/docs/server-api.md`：配置一节、PATCH、三种记录。

**`apps/web`**

- `lib/coordinator-thread.ts`：三种记录的中文说法；`quota_alert` 进 `wrapping`，下面原样显示 `instructions`。窗口的叫法用 `lib/devices.ts` 的 `windowName`（要导出）。
- `features/deck/CoordinatorRows.tsx`：菜单里「结束」上面加一项，`row.quotaAlerts` 为 `null` 时不画。经 `sync.deck` 发 PATCH，失败照「结束」那样在行上说明。
- `lib/coordinator-quota.ts`、`features/coordinator/TitleMenu.tsx`：标题菜单里的开关。有没有开关、现在开着还是关着（`quotaAlertsState`，和首页那一行的 `quotaAlerts` 同一种取值），以及规则的说法（「Claude 的 7 天额度低于 5%」，多条用顿号隔开）都是纯函数，进 `test/coordinator-quota.test.ts`。
- `features/coordinator/preference.tsx`：配置面板列出规则。
- 假 Server（`storybook/fake-server/coordinators.ts`、`storybook/coordinator/project.ts`）和 `CoordinatorRecords.stories.tsx`、`DeckPage.stories.tsx` 各补一个场景。
- `kb/docs/coordinator/ui/02-work.md`「额度」、`kb/docs/coordinator/ui/04-deck.md` 里进行中的 Coordinator 那一行的菜单。

**文档**：`kb/docs/glossary.md`（额度提醒、三种记录、`quota_alerts`）、`kb/docs/coordinator/foundation/12-sessions-clock-faults.md`「时钟」。

### 实施步骤

分四个 Task。`packages/http` 的类型一合进 master，Server 的映射和 Web 的假 Server 就过不了类型检查，所以类型先单独放在共用分支 `quota-alert` 上，后端和界面都从它开工、做完都合回它，两边都在了再把 `quota-alert` 合入 master。master 上不会有只做了一半的状态。

**第一步：接口类型（分支 `quota-alert`）**

- [x] 从 master 建分支 `quota-alert`，一个提交只改 `packages/http`：「接口变动」里的类型。不合入 master。
- 负责的路径：`packages/http`。

**第二部分：后端（Coordinator 包、prompts、Server）**

- [x] 配置的解析、快照和重读，`set_preference` 拒绝；测试先行
- [x] `quotaAlertOf` 和它的 property test
- [x] 时钟、新列、迁移、host 的 `agentQuota`
- [x] `setQuotaAlerts` 和 PATCH
- [x] 三种记录给 Router 的文字，逐字快照
- [x] API 版本、契约、文档
- [x] 对着真实的 Sonnet 走一遍（见「测试与验证」）
- 从 `quota-alert` 开工，做完合回 `quota-alert`。负责的路径：`packages/coordinator`、`packages/prompts`、`packages/connection`（只有 `API_VERSION`）、`apps/server`、`kb/docs/` 里上面列的几份（`coordinator/ui/` 下的除外）。实施中发现类型要改，由它在 `quota-alert` 上改 `packages/http` 并告诉界面那边。

**第三部分：界面（Web）**

- [x] Thread 上三种记录的说法
- [x] 首页那一行菜单里的开关
- [x] 额度面板最下面一行（T116 改到标题菜单）、配置面板列出规则
- [x] 假 Server 和故事
- 从 `quota-alert` 开工，第一步做完就能开始，不用等后端。负责的路径：`apps/web`、`kb/docs/coordinator/ui/02-work.md`、`kb/docs/coordinator/ui/04-deck.md`。做完合回 `quota-alert`。

后端和界面里后合回 `quota-alert` 的那一个，负责在两边都在的 `quota-alert` 上跑收尾检查（全部包的类型检查；假 Server 的投影要和 Server 的一致，`test/coordinator-fake-contract.test.ts`、`test/deck-fake-contract.test.ts`），通过后把 `quota-alert` 合入 master。

**第四部分：上线到这台 Mac 的 live**

- [x] 照上一次升级（T96）的核对做：候选提交写死、全量检查、发布包和冒烟、迁移在 live 库的副本上演练
- [x] 照 `kb/docs/deployment.md`「一次发布全部」升级 live 和同版本的 nightly 站。用户在 E:2183 已要求做完就上线，核对都过就升，启动前通知 Router 和在跑的 Worker
- [x] 升级后核对版本、服务、会话恢复、迁移日志和 `crd_coordinators` 的新列（`vibench upgrade` 关掉 Server 的迁移前备份，日志是 `migrating without a backup of its own`，回退靠升级快照）
- [x] 先各备份一份，再把额度规则加进要启用它的配置文件，用候选版本的解析器核对没有问题；别的项目有自己配置文件的列给用户，不改
- 旧版本把 `quota_alerts` 当成不认识的字段，只给警告、照常读取，所以回退不用还原配置。已经开着的 Coordinator 要重新读取配置才有规则，在哪个上面读由 Router 和用户定。

### 测试与验证

- **配置**（`packages/coordinator/test/preference/`）：能读、各种写错的报错、项目文件取代全局、重读取新值、旧快照缺键按空、`set_preference` 带它被拒绝。
- **`quotaAlertOf`**：几条例子（验收标准 2 到 6）加一条 property test，固定种子：任意的规则、任意一串「额度报告和时间前进」，同一个键在两次恢复之间最多提醒一次；每次恢复前面一定有它的提醒；过了重置时间的窗口和不是 7 天的窗口不触发提醒。
- **时钟**（`test/quota-alert.test.ts`，两套环境各跑主流程）：记录是 `info`、不建 batch；下一批里带着它；开关关着不记；Router 走 API 时不看 `claude`；`host.agentQuota` 没给不出错。假时钟，不用真的等待。
- **开关**：关的时候有提醒在生效和没有的两种记录；再打开马上提醒；已结束的拒绝。
- **文字**：`test/messages/clock-records.txt` 的逐字快照，`VIBENCH_UPDATE_SNAPSHOTS=1` 录，看过 diff 再提交。
- **对 Router 隐藏**：三种记录不涉及接管期间的话，`test/direct-leak.test.ts` 不用加；`quota_alerts_switched` 的 `expects: null` 那种确认 Router 的工具读不到。
- **Server**：`agentQuota` 读的是当前账号的行；PATCH 的两种正文；`test/coordinator-queries.test.ts` 的查询数（没有规则的 Coordinator 不多一次查询）；迁移对 `data/dev.sqlite` 的拷贝演练（`pnpm migration:drill`）。
- **Web**：`test/coordinator-thread.test.ts`、`test/coordinator-quota.test.ts` 的说法；`STORIES=DeckPage,CoordinatorRecords pnpm test:stories`；菜单和面板各截一张图。
- **对着真实的 claude**（`pnpm stack`，Sonnet）：stack 的 `coordinator.yaml` 加一条 `claude` 低于 99% 的规则（真实的 7 天额度用过 2% 就在线以下，开始前在额度面板上核对），`instructions` 写「develop 的模型列表改成只有 sonnet/low」。开一个 Coordinator，让它开一个 Worker 做一件小事：核对 Thread 上有额度提醒，Router 在下一批里调了 `set_preference`、把改动写进了 Status，之后再开的 develop Worker 用的是 sonnet/low。再在菜单里关掉，核对 Router 读到关闭的记录并把列表改了回去。走 `kb/docs/verification-steps.md`「Coordinator 的真实 Sonnet 冒烟检查」的环境。
- **收尾**：`pnpm test:remote unit --changed`、`pnpm typecheck`，第二部分另跑 `pnpm test:remote stories`。按 `kb/docs/reliability-checklist.md` 对一遍（新的定时检查要在 `runtime.ts` 的 `stalls.run` 里有名字：它在已有的时钟那一轮里，不用另加）。
