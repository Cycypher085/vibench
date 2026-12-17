---
created: 2026-11-10
tags:
  - web
  - design
  - theme
  - attention
---

# 一期：信号色和待你处理的分类筛选

属于 [信号配色总 plan](index.md)。信号色、中性色、可配置项、四个分类和默认归属都在总 plan 的「各期共用的概念」里，这里不再重复。

## PRD

### 背景

见总 plan 的「背景」。这一期不做设置页，先按默认配色把颜色用起来，同时给「待你处理」加上按分类筛选。

### 目标

打开首页、Workbench、看板和 Issue 页时，用户扫一眼颜色就能知道哪些在正常推进、哪些在等自己、哪些已经完成、哪些出了错。在「待你处理」里，用户可以只看某一类。

### 功能与交互

#### Agent 的灯

灯的形状、大小和呼吸都不变，变的只是颜色：

| 灯 | 现在 | 改成 |
|---|---|---|
| Agent 工作中、启动中、整理回报、正在继续（额度），消息发送中，工具调用进行中 | 琥珀，呼吸 | 蓝，呼吸 |
| 时间线上从轨道走向最新一条的电流 | 琥珀 | 蓝 |
| 等你回答：会话行、Issue 的灯、回合卡片、提问卡片、工具调用等你同意 | 白 | 琥珀 |
| 在等你处理的 Issue：Workbench 待关注卡片的灯、「待关注」Tab 上的灯、首页读数「待你处理」、项目列表和首页项目一栏「在等你」的灯、手机 Issue 页底部那一条 | 白 | 琥珀（出错的 Issue 仍是红） |
| herdr 里在等你的 Agent | 白 | 琥珀 |
| 回合完成、验收通过、设备在线、herdr 已完成 | 绿 | 绿（不变） |
| 出错、发送失败、启动失败 | 红 | 红（不变） |
| 你打断的回合：回合卡片和时间线上「已被你打断」那一行 | 红，字是红的 | 熄灭，字是普通颜色。打断不是出错 |
| 空闲（进程还在，没有在问你）、Agent 已就绪、会话已恢复、消息已送达 | 白 | 白（不变） |
| 已停止、草稿、离线、额度用完 | 熄灭 | 熄灭（不变） |

**2026-11-11 用户调整**（看了 live 的 Issue 列表后定的，任务 `ts-lamp`）：上表里 Issue 和会话的灯改成下面这样，其余不变。

| 灯 | 改成 |
|---|---|
| 有关注的 Issue（项目列表、看板、首页「进行中」、侧栏卡片、Issue 栏头部的 Standing）和它的主会话（会话列表那一行、输入框上方的会话状态、手机 Issue 页底部那一条、会话卡片上「等你回答」那一行） | 原因所属分类的颜色，跟用户在外观页改的归属走：默认回合结束、等待额度、打断、重新打开是黄，提问、plan 是琥珀，出错、要恢复是红，可以收尾是绿。Agent 在工作（灯在呼吸）时仍是工作中的蓝。Web 不认识的原因用「等你」的琥珀，不用中性灰。字不变：回合结束仍写「等你回复」，会话那一行仍写「空闲」 |
| 草稿 | 白（`idle`），不再熄灭。白灯表示草稿或空闲 |
| 没有关注时 | 照旧：工作中蓝，空闲白（例如搁置之后），进程已结束、会话中断、已取消熄灭 |
| 数在等你的有几个的灯（「待关注」Tab、首页读数「待你处理」、项目列表和首页项目一栏「在等你」），时间线里提问、plan、权限本身的灯，较早的会话提问 | 仍是「等你」的琥珀（`ask`） |

#### Issue 栏的「待你处理」

- 框不再一律是黄色，而是跟着当前原因的分类上色，比如出了问题是红框、要你决定是琥珀框、停下来了是黄框、可以收尾是绿框。框线、底色和标签里原因文字的颜色都取同一个分类色。
- 标签最前面的灯换成方形色标，颜色和框一致。圆形只留给灯。
- Web 不认识的原因用灰框和灰色标。
- 滚过之后头部收成一行，那里指回待你处理的小块用同样的分类色和方形色标。
- 动态里「等你回答，在上方待你处理里回答」那一行也用同样的分类色。

#### 首页的「待你处理」

仍然是白纸面，这一点上次已经改好了。

- **筛选条**：
  - 「待你处理」这一块自身宽 720 像素起，筛选条放在它的标签右边；更窄时放在纸面的最上面，放不下时横向滚动。手机上是这样，桌面上右侧栏把这一块挤窄时也是这样（1024–1170 像素宽的窗口，这一块只有 608–760 像素）。
  - 内容是「全部 8 · 出了问题 1 · 要你决定 3 · 停下来了 2 · 可以收尾 2」。每个分类前有方形色标，后面是数量。
  - 默认选中「全部」。选中的那一段是黑底，和「外观」「列表 / 看板」的分段控件一样。
  - 点一个分类就只看这一类，再点一次回到全部。点「全部」也回到全部。
  - 数量为 0 的分类变灰，不能点。
- **每一行的原因标签**：
  - 原因文字（比如「plan 等你审阅」）做成一个小标签，前面是方形色标，底色、边框和文字用这个原因所属分类的颜色。
  - 点标签只看这一类，再点一次回到全部。正在筛选的那一类，标签显示成按下的样子。
  - Web 不认识的原因用灰色标签，不能点。
- **筛选时**：
  - 标签上的数量从「8 个 Issue」变成「3 / 8 个 Issue」。
  - 列表最下面加一行：「只看「要你决定」，其余 5 个先收起 · 看全部」。点「看全部」回到全部。
  - 正在看的那一类处理完、变成 0 个时，自动回到全部，不留下一个空列表。
- **顶部读数**：
  - 「待你处理」那一格的数字旁边，按分类显示带方形色标的小计数，数量为 0 的不显示。只在 640 像素起的屏幕上有：手机上这一格只有半宽，放不下，只显示总数，紧跟在下面的筛选条做同样的事。
  - 点了和点筛选条一样，同时把「待你处理」滚进视野。
  - 读数的灯在有 Issue 等你时是琥珀，没有时熄灭。
- **其余**：
  - 筛选只在这次打开首页期间有效，离开首页再回来就是「全部」。
  - 没有在等你的 Issue 时，和现在一样显示虚线空框，不显示筛选条。
- **最近动过的 Issue**：状态一列从 Issue 状态牌子换成工作流牌子，带方形色标，和项目列表一致。

#### Workbench 的「待关注」

- **Tab**：「待关注」Tab 上的灯从白改成琥珀。
- **筛选条**：
  - 「待关注」Tab 下面加一条紧凑的筛选条：「全部 N」后面跟四个分类，每个分类只显示方形色标和数量，读屏时读「只看出了问题，1 个」。
  - 点击规则和首页一样。
  - 只在「待关注」Tab 下出现。换 Tab 后回到全部。
- **卡片**：
  - 原因从普通文字改成带分类色的小标签，用短的说法，比如「提问」「验收通过」。
  - 点标签只看这一类，再点一次回到全部。点卡片的其他地方仍是打开这个 Issue。
  - 卡片左边的灯：出错是红，其余是琥珀。
- **选中的卡片**：
  - 还在「待关注」里、但不属于正在看的那一类时，和别的卡片一样被收起。
  - 刚处理完、离开了这个 Tab 时，和现在一样暂时留在原位，筛选不会把它藏起来。
- **列表筛空**：筛选后某个项目分组一张卡片都没有了，这个分组就不显示。

#### 工作流状态

- **牌子**：黑白不变，牌子里文字的左边加一个方形色标。
  - Backlog：灰色虚线方框。
  - To Do：灰色空心方框。
  - In Progress：蓝色。
  - In Review：琥珀色。
  - To Merge：绿色。
  - Done：绿色带勾。
  - Cancelled：灰色带叉。
- **出现的位置**：项目列表的牌子、Issue 栏头部可点的状态牌子、状态菜单里的每个选项、首页「最近动过的 Issue」。
- **看板**：每一列的顶部加一条 3 像素的色带，列名前加同样的方形色标。列的颜色按这一列的类型定，和列的显示名无关，用户改了列名颜色也不变。

#### 验收结论

- 标签的边框、底边和文字都用结论的颜色：通过是绿，不通过是红，待你确认是琥珀。
- 「待你确认」从现在的黄改成琥珀。
- 「还没有结论」和不认识的结论保持现在的样子。

#### herdr

- **灯**：工作中是蓝，在等你是琥珀，已完成是绿，空闲和未知是熄灭。
- **在等你的那一组**：框和底现在是黄的，改成「等你」的琥珀。
- **菜单里 herdr 旁边的数量**：同样改成「等你」的琥珀。

#### 不变的部分

- 输入光标、选中文字、焦点框、plan 批注保留现在的琥珀。
- 提醒框是黄底，故障框是红底，打断按钮和「出错」牌子是红底，都不变。
- 设备「未登录」「不就绪」的琥珀牌子、worktree 的提醒和故障标记都不变。
- 看板拖动时可放下的列，边框仍是现在的琥珀。
- 深色模式的配色见设计稿。每种颜色都另配了深色一套，灯在深色下仍会发光。

### 不做的事

- 设置页、换颜色、预设方案（二期）。
- 不给 Issue 的类别、项目上色。
- 筛选不写进地址，也不跨页面保存。
- 筛选条不进 Issue 栏：一个 Issue 只有一个原因，不需要筛选。
- 不改关注原因的显示名，标签上仍是现在的说法。
- 一期按上面的灯表做；2026-11-11 用户调整后，有关注的 Issue 和主会话的灯跟着分类走（见「Agent 的灯」末尾）。

### 验收标准

- [x] 会话列表里，工作中的会话是蓝灯并且会呼吸，等你回答的会话是琥珀灯，空闲的会话是白灯。
- [x] 时间线上，Agent 工作时的电流是蓝色；你打断的回合是熄灭的灯，「已被你打断」的字不是红的。
- [x] Workbench 待关注卡片的灯、「待关注」Tab 的灯和首页读数「待你处理」的灯，有 Issue 在等你时都是琥珀。
- [x] Issue 栏「待你处理」：出错时是红框，提问时是琥珀框，回合结束时是黄框，验收通过时是绿框；标签最前面是同色的方形色标，不是圆灯。
- [x] 首页「待你处理」：点「要你决定」后只剩这一类，标签显示「3 / 8 个 Issue」，底下写「其余 5 个先收起」；再点一次「要你决定」回到全部。
- [x] 首页「待你处理」：点某一行的原因标签，效果和点筛选条上的同一分类一样。
- [x] 首页「待你处理」：数量为 0 的分类在筛选条上是灰的、不能点；正在看的那一类处理完时自动回到全部。
- [x] 首页读数（640 像素起的屏幕；手机上不列小计数）：点「待你处理」里的分类小计数，「待你处理」只剩这一类，并且滚进视野。
- [x] 离开首页再回来，筛选回到「全部」。
- [x] Workbench 待关注：筛选条只在这个 Tab 下出现；换 Tab 再回来是「全部」；点卡片上的原因标签只看这一类，不会打开 Issue。
- [x] 工作流牌子左边有方形色标；看板 In Progress 一列顶部是蓝色带，改了列名颜色也不变。
- [x] 验收结论「通过」的字是绿的，「待你确认」是琥珀。
- [x] herdr 在等你的 Agent 是琥珀灯，在等你的那一组是琥珀框。
- [x] 输入光标、选中文字、焦点框和 plan 批注的颜色和改之前一样。
- [x] 上面每一条在深色模式下也成立，并且看得清。

## Tech Design

### 现状

所有路径都相对于 `apps/web/src/`。

- **CSS token**：在 `index.css` 里，`:root` 是浅色，`:root[data-theme='dark']` 是深色，再由 `@theme inline` 映射成 Tailwind 颜色。
  - 灯色 `--lamp-amber/green/red/white/off`，故障 `--danger-fill/ground/ink`，提醒 `--caution-ground/ink`，待你处理的黄框 `--pending-edge/ground/ink`。
  - 借用灯色的地方：
    - `--lamp-amber`：光标（`body { caret-color }`）、`::selection`、`.track-live` 的电流。
    - `color-mix(… var(--lamp-amber) …)`：CautionBox、`desk-notice.tsx`、`StreamBanner.tsx`、`QuestionForm.tsx:538`、`WorktreeBadge.tsx` 的边框。
    - `color-mix(… var(--lamp-red) …)`：FaultBox、`desk-notice.tsx`、`Composer.tsx:74`、`PendingAction.tsx:430`、`IssueActivity.tsx:202`、`WorktreeBadge.tsx`。
    - plan 批注的填充：`features/plan-review/annotation-library.ts:72,87`。
    - 看板拖放目标：`pages/BoardPage.tsx:126` 的 `ring-lamp-amber`。
- **灯和牌子**：都在 `components/signals.tsx`，由 `panel.tsx` 转出。
  - `LampTone = 'amber'|'green'|'red'|'white'|'off'`，`LAMP_TONE` 把每种 tone 映射成背景、边框和夜间的光晕。
  - `PlateTone` 里的 `amber` 是 `bg-lamp-amber`。
- **灯的映射**：散在各处。
  - 会话行：`lib/session-card.ts` 的 `sessionLamp`。
  - 手机 Issue 页底部：`mainSessionStanding`。
  - `SessionLampView.tone` 写死成 `'amber'|'white'|'red'|'off'`。
  - Issue 的灯：`components/issue-state.tsx` 的 `indicationOf`。
  - 回合结束：`lib/turns.ts` 的 `OUTCOMES` 和 `turnEndState`，`EndTone = 'green'|'red'|'off'`，其中 interrupted 是 red。
  - 回合卡片：`features/workbench/TurnCard.tsx:67-71`，里面的工具标记在 `:293-306`（`TICK`、`LAMP`）。
  - 时间线：`features/timeline/entries.tsx` 的 `TOOL_LAMP`（`:363`）、发送中（`:170`、`:285`）、`TurnEndEntry`（`:474-516`，interrupted 是 `Signal tone="red"` 加 `text-danger-ink`）、`SessionStartedEntry`。
  - 提问卡片：`features/timeline/QuestionForm.tsx:170`。
  - 会话卡片：`features/workbench/SessionCard.tsx:98,111`。
  - Issue 栏的工作中：`features/workbench/IssueColumn.tsx:289`。
  - 动态：`features/workbench/IssueActivity.tsx:192,280,549`。
  - 侧栏：Tab 的灯在 `features/workbench/Sidebar.tsx:113`，卡片的灯在 `features/workbench/IssueCard.tsx` 的 `CardLamp`。
  - 首页：读数在 `features/home/Readouts.tsx`，项目一栏在 `features/home/ProjectGlance.tsx:69,78`，待你处理的标签在 `features/home/WaitingBlock.tsx:49`。
  - 项目列表：`pages/ProjectsPage.tsx:209-210`。
  - herdr：`features/herdr/AgentRow.tsx` 的 `TONES`。
- **待你处理**：
  - `features/workbench/IssueSection.tsx` 的 `look="pending"` 用 `--pending-*` 画框，`note` 用 `text-pending-ink`。
  - `features/workbench/PendingAction.tsx:82-88` 用它，`mark` 是 `Lamp tone={fault ? 'red' : 'white'}`。
  - 头部收起时的小块：`IssueColumn.tsx` 的 `BackToPending`（`:333`）。
  - 动态里的那一行：`IssueActivity.tsx` 的 `WaitingLine`（`:268`）。
  - 首页：`features/home/WaitingBlock.tsx` 已经是 paper 外观，原因文字用 `text-pending-ink`。
  - 首页的数据：`lib/home.ts` 的 `waitingCards`。
  - 侧栏：`Sidebar.tsx`，分组用 `lib/workbench.ts` 的 `groupCards`，数量用 `tabCounts`，暂留用 `lib/workbench-view.ts` 的 `withLingering`。
- **关注原因**：
  - 类型 `AttentionReason` 在 `packages/http/src/issues.ts:21`，共 18 个；`issue.attention.reason` 的类型是 `Open<AttentionReason>`，可能出现 Web 不认识的值。
  - 说法在 `lib/attention.ts`：短的 `attentionTasks[r].label` 和 `attentionLabel`，长的 `attentionHeading`。
- **工作流**：
  - `lib/workflow-state.ts` 的 `WorkflowType`（7 种）和 `workflowStateOf`、`workflowOptions`，`WorkflowState.tone` 只有 `'black'|'white'`。
  - 牌子和菜单在 `components/workflow-state.tsx`。
  - 看板的列在 `pages/BoardPage.tsx` 的 `Column`；列对应的类型是 `category.type`，类型是 `CategoryType`，定义在 `packages/http/src/common.ts:147`，没有 cancelled。
  - 首页「最近动过」：`features/home/IssueLists.tsx:155` 用的是 `IssueStatusPlate`。
- **验收结论**：`features/submissions/verdict.tsx` 的 `VERDICT`。说法来自 `lib/labels.ts` 的 `VERDICT_NAMES`，`rim`、`band` 两个字段是 class，字的颜色没有设。
- **herdr 的黄**：`features/herdr/AgentList.tsx:14` 在等你那一组的框，`features/herdr/HerdrEntry.tsx:14` 的数量。
- **断言这些颜色的故事**：
  - `features/workbench/IssueSection.stories.tsx:86-89,133`
  - `features/workbench/IssueColumn.stories.tsx:773,857-858`
  - `storybook/waiting-stories.ts:37`（`.bg-lamp-white`）
  - 取 token 颜色用 `tokenColor`。

### 方案

总体做法：在 `index.css` 里建两层变量，即色板层和分配层，再加一组「项」类：每个类把这一项的四种用法转给 `--s-lamp/edge/ground/ink`，Tailwind 只登记这四个颜色。组件按含义选「项」，不碰具体颜色。灯的 tone 改用含义命名，各处映射逐个改成新的含义。分类逻辑写进 `lib/attention.ts` 的纯函数，筛选条和分类标签做成共用组件，首页和 Workbench 侧栏各自持有筛选的状态。

关键决策：

1. **「项」类 + 四个 Tailwind 颜色**：
   - 例子：`.sig-work { --s-lamp: var(--sig-work-lamp); --s-edge: …; --s-ground: …; --s-ink: … }`，`@theme inline` 只登记 `--color-s-lamp/edge/ground/ink`。组件写 `sig-cat-fault border-s-edge bg-s-ground text-s-ink`。
   - 理由：只多 4 个 utility；换项只换一个类名，可以用 `Record<项, string>` 查表。
   - 否决的做法：每项四个用法都登记成 Tailwind 颜色（72 个 utility）。类名太长，查表也难写。
2. **`LampTone` 改成按含义命名**：`work | ask | done | fault | idle | off`。
   - `amber` → `work`，`green` → `done`，`red` → `fault`，`off` 不变。
   - `white` 按含义拆开：等你回答、等你处理 → `ask`；空闲、已就绪、已恢复、已送达 → `idle`。
   - 牌子的 `PlateTone` 不改名。`amber` 牌子（设备未登录、不就绪，worktree missing，`needs_attention`）改用固定的 `--plate-amber`，值就是旧的 `--lamp-amber`，不进分配层。理由：牌子的底色上要压深色字，换成蓝之类的颜色后对比度不够，而且它说的是设备，不是 Agent。
3. **`--hand` 和 `--danger` 独立出来**：
   - `--hand` 用旧的 `--lamp-amber` 值，给光标、选区、批注、拖放目标和提醒框的边框用。
   - `--danger` 用旧的 `--lamp-red` 值，给故障框、发送失败、Composer 故障的边框混色用。
   - 删掉 `--lamp-amber/green/red` 和 `--pending-*`，这样漏改的地方会在构建或故事断言里暴露出来。
   - 理由：这些颜色不该跟着「工作中」或「出错」的设置变。
4. **中性项 `sig-neutral`**：固定引用灰色，只给 Web 不认识的原因用，二期也不能配。Backlog、To Do、Cancelled 是可配置项，只是默认为灰，所以它们用各自的 `sig-wf-*`。
5. **分类只在 Web**：
   - `lib/attention.ts` 加 `AttentionCategory` 和默认归属。函数都多收一个可选的覆盖表 `overrides`，二期传入用户的归属。
   - 组件不直接调用 `attentionCategory`，统一经 `app/signal-scheme.ts` 的 `useCategoryOf()` 拿函数。一期它返回只按默认归属判断的函数，二期改成读设置，组件不用改。
6. **筛选状态放组件，不放地址和存储**：
   - 首页把状态放在 `HomePage`，读数和待你处理都要用。侧栏把状态放在 `Sidebar`。
   - 正在看的那一类数量变成 0 时，在渲染中把它设回 `null`，写法照 `Sidebar` 里 `setHeld` 的「渲染中派生状态」。
   - 理由：PRD 要求离开就回到全部。用渲染中派生，而不是用 effect，是为了不多渲染一帧空列表。
7. **侧栏卡片上能点的标签**：
   - 现在整张卡片是一个 `<Link>`，在里面放 `<button>` 是不合法的嵌套。
   - 做法：`<li>` 改成 `relative`；`<Link>` 只包标题，并用 `after:absolute after:inset-0` 覆盖整张卡片；标签按钮用 `relative z-[1]`，盖在覆盖层上面。
   - `aria-current`、`data-lingering` 和选中样式仍然挂在 `<Link>` 上，选中的底色和双线改到 `<li>` 上。
   - 否决的做法：侧栏标签不能点。设计稿里它是能点的，用户也要求每一行的标识都能点。
8. **首页的原因标签用长说法（`attentionHeading`），侧栏用短说法（`attentionLabel`）**：和现在两处的文字保持一致。

### 数据变动

不碰 Server，不改接口，不升 `API_VERSION`。

只改 CSS token，都写在 `index.css` 里。

**色板层**（这一期只建默认配色用到的 6 种颜色，二期再补齐 12 种）。数值取自设计稿的配色总览：

| 色 | 浅色 lamp / edge / ground / ink | 深色 lamp / edge / ground / ink |
|---|---|---|
| `blue` | `oklch(0.62 0.15 250)` / `oklch(0.78 0.09 250)` / `oklch(0.965 0.02 250)` / `oklch(0.45 0.14 255)` | `oklch(0.7 0.14 250)` / `oklch(0.55 0.1 250)` / `oklch(0.27 0.04 250)` / `oklch(0.84 0.08 250)` |
| `amber` | `oklch(0.78 0.16 65)` / `oklch(0.8 0.13 65)` / `oklch(0.965 0.04 70)` / `oklch(0.48 0.13 55)` | `oklch(0.8 0.15 65)` / `oklch(0.66 0.13 65)` / `oklch(0.28 0.05 65)` / `oklch(0.86 0.1 70)` |
| `yellow` | `oklch(0.88 0.16 98)` / `oklch(0.84 0.15 95)` / `oklch(0.975 0.045 98)` / `oklch(0.45 0.08 85)` | `oklch(0.88 0.15 98)` / `oklch(0.72 0.13 95)` / `oklch(0.27 0.045 95)` / `oklch(0.86 0.1 95)` |
| `green` | `oklch(0.63 0.16 150)` / `oklch(0.78 0.1 150)` / `oklch(0.965 0.03 150)` / `oklch(0.44 0.11 150)` | `oklch(0.7 0.17 150)` / `oklch(0.55 0.1 150)` / `oklch(0.27 0.04 150)` / `oklch(0.84 0.1 150)` |
| `red` | `oklch(0.58 0.21 27)` / `oklch(0.75 0.12 25)` / `oklch(0.955 0.03 25)` / `oklch(0.42 0.16 27)` | `oklch(0.66 0.2 27)` / `oklch(0.55 0.13 27)` / `oklch(0.27 0.05 27)` / `oklch(0.86 0.08 27)` |
| `grey` | `oklch(0.62 0.015 200)` / `var(--input)` / `var(--secondary)` / `var(--muted-foreground)` | `oklch(0.55 0.015 210)` / 同左 / 同左 / 同左 |

黄的 edge、ground、ink 就是现在 `--pending-*` 的值，所以「停下来了」的框和现在的黄框一样。

写法：每个值先在 `:root` 定义成两个原始值，`--hue-<色>-<用法>-light` 和 `--hue-<色>-<用法>-dark`；再由 `:root` 把 `--hue-<色>-<用法>` 指向 `-light`，由 `:root[data-theme='dark']` 指向 `-dark`。这样做是因为二期的选色弹层要在同一个页面里同时画出浅色和深色两种样子，需要能直接取到另一种明暗下的原始值。grey 的 edge、ground、ink 引用的是面板 token，没有原始值，所以弹层里灰色那一格的另一半用 `--input`、`--secondary`、`--muted-foreground` 在另一种明暗下的字面值，这几个值也在 `:root` 补成 `-light`、`-dark` 两个原始值。

**分配层**：`--sig-<项>-<lamp|edge|ground|ink>`，只写在 `:root`（亮暗共用），值是 `var(--hue-<默认色>-<同一用法>)`。共 18 项：

| 项 | 默认色 |
|---|---|
| `work`、`ask`、`done`、`fault` | blue、amber、green、red |
| `cat-fault`、`cat-decide`、`cat-stopped`、`cat-wrapup` | red、amber、yellow、green |
| `wf-backlog`、`wf-todo`、`wf-in-progress`、`wf-in-review`、`wf-to-merge`、`wf-done`、`wf-cancelled` | grey、grey、blue、amber、green、green、grey |
| `verdict-pass`、`verdict-fail`、`verdict-needs-user` | green、red、amber |

另外加一项 `sig-neutral`，固定引用 grey，不在分配层。

**项类**：每项一个 `.sig-<项>`，再加 `.sig-neutral`。都放在 `@layer components`，内容是把 `--s-lamp/edge/ground/ink` 指向这一项的变量。

**其他 token**：

| token | 变化 |
|---|---|
| 新增 `--hand` | 浅色 `oklch(0.8 0.16 75)`，深色 `oklch(0.82 0.16 75)` |
| 新增 `--danger` | 浅色 `oklch(0.58 0.21 27)`，深色 `oklch(0.66 0.2 27)` |
| 新增 `--plate-amber` | 同 `--hand` |
| 删除 | `--lamp-amber`、`--lamp-green`、`--lamp-red`、`--pending-edge`、`--pending-ground`、`--pending-ink`，以及它们在 `@theme inline` 里的映射 |
| 保留 | `--lamp-white`、`--lamp-off`、`--danger-fill/ground/ink`、`--caution-ground/ink`、`--ring` |
| `@theme inline` 新增 | `--color-s-lamp/edge/ground/ink`（指向 `var(--s-*)`）、`--color-hand`、`--color-danger`、`--color-plate-amber` |

**用到这些 token 的 CSS**：

- `body { caret-color }` 和 `::selection` 改用 `--hand`。
- `.track-live` 改用 `--sig-work-lamp`，减少动效时的纯色也一样。

### 逻辑变动

**`lib/signal-scheme.ts`（新）**：纯数据，不碰 DOM。

- `type Hue = 'red'|'amber'|'yellow'|'green'|'blue'|'grey'`（二期补齐）。
- `type SignalSlot`：上表 18 项的联合类型。
- `DEFAULT_SCHEME: Record<SignalSlot, Hue>`：和 CSS 的分配层一致，由测试保证。
- `slotClass(slot): string`，返回 `sig-${slot}`。
- `WORKFLOW_SLOT: Record<WorkflowType, SignalSlot>`。
- `VERDICT_SLOT`：pass、fail、needs_user 三项。

**`lib/attention.ts`**：

- 加 `type AttentionCategory = 'fault'|'decide'|'stopped'|'wrapup'`。
- 加 `ATTENTION_CATEGORIES`：按出了问题、要你决定、停下来了、可以收尾的顺序排，每项有 `id` 和 `label`。
- 加 `DEFAULT_REASON_CATEGORY: Record<AttentionReason, AttentionCategory>`，值见总 plan。
- 加 `attentionCategory(reason: string, overrides?: Partial<Record<string, AttentionCategory>>): AttentionCategory | undefined`：不认识的原因返回 `undefined`。
- 加 `categoryCounts(cards, categoryOf)`：返回四个分类各自的数量和总数。总数包括不认识的原因。
- 加 `cardsInCategory(cards, category | null, categoryOf)`：`null` 时返回全部，原样保持顺序。
- 加 `categorySlot(category)`，返回 `cat-${category}`。

**`app/signal-scheme.ts`（新）**：`useCategoryOf()` 返回 `(reason) => attentionCategory(reason)`。只有这一处，二期在这里接上设置。

**`components/signals.tsx`**：

- `LampTone` 和 `LAMP_TONE` 按决策 2 改名。work、ask、done、fault 四种用 `sig-<项> bg-s-lamp border-[color-mix(in_oklch,var(--s-lamp),black_25%)] dark:shadow-[…var(--s-lamp)…]`，其中 work 的混色是 28%，和现在的 amber 一样。idle 和 off 照旧。
- `PLATE_TONE.amber` 改用 `bg-plate-amber`。
- FaultBox 的边框改用 `--danger`，灯用 `fault`。CautionBox 的边框改用 `--hand`。
- 新增 `SignalMark({ slot, shape = 'fill', label?, className })`：
  - 10×10 像素的方块，2 像素圆角，`bg-s-lamp`，边框是 `s-lamp` 混黑。
  - `shape` 有 `fill`、`dashed`（透明底、1.5px 虚线边）、`ring`（透明底、1.5px 实线边）、`check`（填色加勾）、`cross`（填色加叉），勾和叉按设计稿用 `--card` 描边，不用白色，深色填充上不会过亮。勾和叉用内联 SVG 的 path，不用 lucide，这样 hosted 也能用。
  - 有 `label` 时是 `role="img"`，没有时 `aria-hidden`。
  - 这个文件不能引入 runtime，`slot` 参数只用 `lib/signal-scheme.ts` 的类型。

**灯的映射逐处改**：

- `lib/session-card.ts`：
  - `SessionLampView.tone` 改成 `LampTone`。
  - `sessionLamp` 的映射：整理中、工作中、启动中 → work；等你回答 → ask；出错 → fault；空闲 → idle；其余 → off。
  - `mainSessionStanding`：有非出错的关注 → `ask '等你回复'`；Agent 在工作 → work。
  - **2026-11-11 用户调整**：`mainSessionStanding(issue, categoryOf)` 有关注时灯是 `attentionLamp(原因, categoryOf)`（出错仍写「出错」）；会话列表那一行改用 `sessionRowLamp(issue, session, categoryOf)`：主会话在 Issue 有关注、灯不在呼吸时换成 `attentionLamp`，其余是 `sessionLamp`。
- `components/issue-state.tsx` 的 `indicationOf`：
  - 等你回答、审阅、处理，以及暂停中在等你回答 → ask。
  - 空闲「等你回复」和「等待额度重置」(只等你按继续) → idle。
  - 启动中、在工作、正在继续 → work；红 → fault。
  - `PLATE_OF_STATUS` 不变。
  - **2026-11-11 用户调整**：草稿 → idle（原来是 off）。`indicationOf` 仍只说 Issue 怎样（字和不看关注时的灯），画灯的地方再经 `issueLamp(issue, indication, categoryOf, session?)`：主会话、Issue 有关注、不在工作时换成 `attentionLamp`。输入框变红仍看 `indication.tone === 'fault'`，不看灯。
- **2026-11-11 用户调整**：`lib/attention.ts` 加 `attentionLamp(reason, categoryOf): LampTone`，返回 `cat-<分类>`，不认识的原因返回 `ask`。`LampTone` 加 `cat-fault | cat-decide | cat-stopped | cat-wrapup`，`signals.tsx` 的 `LAMP_TONE` 用对应的 `sig-cat-*` 画，和其他灯同样的边和夜间光晕。侧栏卡片（待关注）、Issue 栏头部 Standing（waiting）、会话卡片「等你回答」那一行（主会话时）都用它；侧栏「未开始」的草稿 → idle。
- `lib/turns.ts`：
  - `EndTone` 改成 `'done'|'fault'|'off'`。
  - `OUTCOMES.interrupted` 改成 `{ tone: 'off', label: '已被你打断' }`，不认识的结局仍是 fault。
- `features/workbench/TurnCard.tsx`：
  - 等你回答 → ask，进行中 → work。
  - `TICK`：running 用 `sig-work bg-s-lamp lamp-breathe`，waiting 用 `sig-ask bg-s-lamp`（去掉 track 边），error 用 `sig-fault bg-s-lamp`。
  - `LAMP`：running → work，waiting → ask，error → fault。
  - `const fault = state.tone === 'red'` 改成判断 `'fault'`。
- `features/timeline/entries.tsx`：
  - `TOOL_LAMP`：running → work，waiting → ask，error → fault。
  - 发送中 → work；`:285` 的已送达 → idle，失败 → fault。
  - `TurnEndEntry`：interrupted 改成 `Signal tone="off"`，「已被你打断」去掉 `text-danger-ink`；completed → done；其余红 → fault。
  - `RestartFold`、`SessionStartedEntry` → idle；`:458`、`:464` 的打断没成功 → fault。
- `features/timeline/QuestionForm.tsx:170` → ask；`:538` 的边框改用 `--hand`。
- `features/workbench/SessionCard.tsx`：`:98` → work，`:111` → ask。
- `features/workbench/IssueColumn.tsx:289` → work。
- `features/workbench/IssueActivity.tsx`：`:192` → ask，`:549` 的发送中 → work、失败 → fault，`:202` 的边框改用 `--danger`。
- `features/workbench/Composer.tsx:74`、`features/workbench/PendingAction.tsx:430`、`components/desk-notice.tsx`、`components/StreamBanner.tsx`、`features/worktree/WorktreeBadge.tsx`：混色改用 `--danger` 或 `--hand`。
- `features/workbench/Sidebar.tsx:113` → ask，并删掉「Waiting for you is always the white lamp」这条注释。
- `features/workbench/IssueCard.tsx` 的 `CardLamp`：待关注时出错 → fault，其余 → ask；进行中 → `indicationOf` 的 tone。（2026-11-11 用户调整：待关注时 → `attentionLamp`，进行中 → `issueLamp`，未开始 → idle。）
- `features/home/Readouts.tsx`：待你处理 → ask/off，Agent 在工作 → work/off，设备在线 → done/off。
- `features/home/ProjectGlance.tsx:69,78` 和 `pages/ProjectsPage.tsx:209-210`：在等你 → ask，在工作 → work。
- `features/herdr/AgentRow.tsx` 的 `TONES`：blocked → ask，done → done，working → work。
- 其余 `tone="red"` 改成 fault，`tone="green"` 改成 done，`tone="white"` 改成 idle。涉及 `VersionBanner.tsx`、`LoginPage.tsx`、`NotificationSection.tsx`、`AddDeviceSheet.tsx`、`AccessPanels.tsx`、`CheckList.tsx`、`DevicesPage.tsx`、`QuestionCard.tsx`。这些是纯改名，含义不变。
- `features/plan-review/annotation-library.ts:72,87`：改成 `var(--hand)`。
- `pages/BoardPage.tsx:126`：`ring-lamp-amber` 改成 `ring-hand`。

**待你处理的框**：

- `features/workbench/IssueSection.tsx`：
  - 加 prop `signal?: string`，传项类，只在 `look="pending"` 时用；缺省时用 `sig-neutral`。
  - `pending` 的 LABEL 和 BODY 改成 `border-s-edge bg-s-ground`，`note` 改成 `text-s-ink`。
  - 项类挂在 `<section>` 上。
  - 注释里的「the yellow of 待你处理」改成「the colour of its reason's category」。
- `features/workbench/PendingAction.tsx`：
  - 用 `useCategoryOf()` 求出分类。
  - `signal` 传 `slotClass(categorySlot(c))`，没有分类时传 `sig-neutral`。
  - `mark` 改成 `<SignalMark slot=…/>`，不认识的原因用 neutral。
- `IssueColumn.tsx` 的 `BackToPending`：
  - 底色改成 `bg-s-ground`，边线改成 `shadow-[inset_0_0_0_1px_var(--s-edge)]`，外面挂项类。
  - 灯换成 `SignalMark`。
- `IssueActivity.tsx` 的 `WaitingLine`：
  - 颜色改用 `border-s-edge bg-s-ground`，hover 改用 `color-mix(var(--s-edge) 22%, var(--s-ground))`，灯换成 `SignalMark`。
  - 这一行只在 Issue 有关注时画，所以由调用方把 `issue.attention.reason` 求出的项类传进来。

**分类筛选组件 `components/attention-filter.tsx`（新）**：

- `CategoryFilter({ counts, value, onChange, compact?, className? })`：
  - 基于 `ui/toggle-group.tsx` 的 `type="single"`。
  - Radix 再点一次选中项时会回调空字符串，这里把空字符串当成 `null`，也就是全部。
  - 「全部」项的值是 `'all'`，选中时传 `null`。
  - 分类项是 `<SignalMark>`、文字和数量；`compact` 时不显示文字，读屏读 `aria-label="只看<分类>，<n> 个"`。
  - 段高：手机 40px（DESIGN.md 的触控规则），侧栏的 `compact` 版 32px。
  - 数量为 0 时 `disabled`。
  - 外层就是 ToggleGroup 的根，读屏是一组单选：`role="radiogroup"`、`aria-label="按分类筛选"`，每段是 `radio` 带 `aria-checked`。互斥的筛选按单选读，不另包一层 `role="group"`。
  - 手机上外层 `overflow-x-auto`，不换行。
- `CategoryTag({ reason, category, text, pressed?, onPress? })`：
  - 有 `onPress` 时是 `<button aria-pressed>`，`aria-label` 是「<原因>，只看<分类>」，按下时是「<原因>，看全部」：先听到这一行在等什么，再听到按了会怎样。
  - 没有 `category` 时用 `sig-neutral`，并且不能点。
  - 样式：`h-[22px] rounded-sm border border-s-edge bg-s-ground px-1.5 text-s-ink font-bold`。按下时边框不变，在外面隔 1px 加一圈 2px 的 `s-ink` 描边（`outline-2 outline-offset-1`）。

**首页**：

- `pages/HomePage.tsx`：
  - 持有 `category` 状态；用 `waitingCards` 算出 cards，再用 `categoryCounts` 算出 counts。
  - 正在看的那一类变成 0 时，在渲染中设回 `null`。
  - 把 `category`、`counts`、`onCategory` 传给 `Readouts` 和 `WaitingBlock`。
- `features/home/Readouts.tsx`：
  - 「待你处理」一格加 `categories` 和 `onCategory` 两个 prop。
  - 在数值后面给每个非零分类画一个小按钮：`SignalMark` 加数量，`aria-label="只看<分类>，<n> 个"`。手机上（不到 640 像素）不画，见 PRD「顶部读数」。
  - 按下时调用 `onCategory`，再执行 `document.getElementById('waiting')?.scrollIntoView({ block: 'start', behavior })`；用户要求减少动效时 behavior 用 `auto`，和 `scrollToPending` 一样。
  - 文件头注释「not to be pressed」改掉。
- `features/home/WaitingBlock.tsx`：
  - 加 `category`、`counts`、`onCategory` 三个 prop。
  - `IssueSection` 加 `id="waiting"`，`mark` 改成 `<Lamp tone="ask" />`。
  - `note` 在筛选时是 `${shown} / ${total} 个 Issue`。
  - 这一块自身宽 720 起，`CategoryFilter` 放在 `aside`；更窄时放在纸面最上面一行，下面加一条 `border-rule` 分隔。
  - 块宽用 ResizeObserver 跟着量，首帧前先量一次，还没量到时按 `useMediaQuery(WIDE_SCREEN)`，免得筛选条先出现在一处再跳到另一处。
  - 按块宽、不按屏幕宽：桌面右侧栏在旁边时，这一块比屏幕窄得多，放在标签右边会截断标签、把选中的一段挤出视野。720 是标签带最长的说明（约 200px）加上筛选条（约 470px，数量两位数时更宽）。
  - `WaitingText` 里的原因换成 `CategoryTag`，文字用 `attentionHeading`。
  - 筛选时在列表后面加「只看「X」，其余 n 个先收起 · 看全部」这一行，「看全部」是按钮。
- `features/home/IssueLists.tsx:155`：换成 `WorkflowPlate`，类别取概况里的 `cardWorkflowState`（首页拿不到项目的类别列表）。

**Workbench 侧栏**：

- `features/workbench/Sidebar.tsx`：
  - 持有 `{ tab, category }`。`tab` 和当前 Tab 不一样时，按 `null` 处理。
  - 在 `tab === 'attention'` 并且有卡片时，在 Tab 条下面加 `<CategoryFilter compact>`。
  - 计数只算待关注的卡片（`tabCards(cards, 'attention', now)`）。
  - 先把 `cardsInCategory` 作用在 cards 上再交给 `groupCards`；`withLingering` 仍然拿全部 cards，这样暂留的卡片不会被筛掉。
  - 选中的卡片只要还在待关注里，就和别的卡片一样按分类筛，不属于在看的那一类就收起；暂留只管已经离开这个 Tab 的那张。
  - Tab 上的数量不受筛选影响。
- `features/workbench/IssueCard.tsx`：
  - 按决策 7 调整结构。
  - `Waiting` 里的原因换成 `CategoryTag`，文字用 `attentionLabel`。
  - 卡片多收 `category` 和 `onCategory` 两个 prop，由 `Sidebar` 往下传。

**工作流**：

- `components/workflow-state.tsx`：
  - 新增 `WorkflowMark({ type })`：Backlog → `wf-backlog dashed`，To Do → `wf-todo ring`，Done → `check`，Cancelled → `cross`，其余 → `fill`。
  - `WorkflowStatePlate`、`WorkflowStatePicker` 的牌子在名字前加上它，牌子用 `gap-1.5`。
  - 菜单选项名字前也加。
- `pages/BoardPage.tsx` 的 `Column`：
  - `<section>` 挂 `slotClass(WORKFLOW_SLOT[category.type])`。
  - 顶部加 `<div aria-hidden className="-mx-3 -mt-3 mb-3 h-[3px] rounded-t-lg bg-s-lamp" />`。
  - 列名前加 `WorkflowMark`。

**验收结论**：`features/submissions/verdict.tsx` 的 `VERDICT`：

- pass、fail、needs_user 各加 `slot`。
- `rim` 改成 `border-s-edge`，`band` 改成 `bg-s-lamp`，再加 `ink: 'text-s-ink'`。
- `VerdictTag` 外层挂项类和 `ink`。none 和 unknown 不变。

**herdr**：`AgentList.tsx:14` 和 `HerdrEntry.tsx:14` 的 `pending-*` 改成 `sig-ask border-s-edge bg-s-ground text-s-ink`。

### 实施步骤

- [x] 1. `lib/signal-scheme.ts` 和 `lib/attention.ts` 的分类函数，连同它们的逻辑测试（BDD，先写测试）。
- [x] 2. `index.css` 的两层变量、项类、`--hand`、`--danger`、`--plate-amber`，同时删掉旧 token。加上 CSS 和 `DEFAULT_SCHEME` 是否一致的测试。
- [x] 3. `signals.tsx` 改名，加 `SignalMark`。全仓按「逻辑变动」改灯的映射，直到 `pnpm typecheck` 通过。
- [x] 4. Issue 栏待你处理的分类框、`BackToPending`、`WaitingLine`，改掉对应故事里的断言。
- [x] 5. `CategoryFilter`、`CategoryTag`，首页的筛选、读数和最近动过。
- [x] 6. 侧栏的筛选和卡片结构。
- [x] 7. 工作流色标和看板列头，验收结论，herdr。
- [x] 8. 文档：`DESIGN.md`、`glossary.md`、`web/home-and-projects.md`、`web/workbench.md`。截图存档。

### 测试与验证

**逻辑测试**（`pnpm test:logic`）：

- `test/attention.test.ts`：
  - 18 个原因都有默认分类，四个分类各自的成员和总 plan 一致。
  - 不认识的原因返回 `undefined`。
  - `overrides` 能把一个原因改到别的分类。
  - `categoryCounts` 的总数包括不认识的原因。
  - `cardsInCategory(null)` 原样返回。
- `test/signal-scheme.test.ts`（新）：
  - 读 `src/index.css` 的文本，对 `DEFAULT_SCHEME` 的每一项，断言 4 个 `--sig-<项>-<用法>: var(--hue-<色>-<用法>)` 都在。
  - 每种 hue 的 4 个用法都有 `-light`、`-dark` 两个原始值，`:root` 指向 `-light`，dark 那一段指向 `-dark`。
  - 每个 `.sig-<项>` 类都存在。
- `test/session-card.test.ts`：工作中 → work，等你回答 → ask，空闲 → idle，出错 → fault；`mainSessionStanding` 有关注时是 ask。
- `test/turns.test.ts`：interrupted 是 off，completed 是 done。

**故事**（`STORIES=… pnpm test:stories`）。颜色用 `tokenColor('--hue-…')` 比较计算后的颜色：

| PRD 验收 | 故事和断言 |
|---|---|
| 会话列表的灯 | `features/workbench/SessionList.stories.tsx`：工作中那一行的灯的背景是 `--hue-blue-lamp` 并且有 `lamp-breathe`，等你回答是 `--hue-amber-lamp` |
| 电流、打断 | `TurnCard.stories.tsx` 或时间线故事：`.track-live` 的颜色；打断的回合那一行的灯是 `--lamp-off`，字不是 `--danger-ink` |
| 待关注的灯 | `Sidebar.stories.tsx`：Tab 和卡片的灯是 amber；`HomePage.stories.tsx`：读数的灯 |
| Issue 栏分类框 | `IssueSection.stories.tsx`、`PendingAction.stories.tsx`：出错、提问、回合结束、验收通过四种原因，框的 `borderTopColor` 分别是 red、amber、yellow、green 的 edge，标签里有 `SignalMark`，没有圆灯；不认识的原因是灰。替换掉 `:86-89,133` 原来对 `--pending-*` 的断言 |
| 收起的小块 | `IssueColumn.stories.tsx:857-858` 改成按分类色断言 |
| 首页筛选 | `pages/HomePage.stories.tsx` 新增「待你处理 / 按分类筛选」：点「要你决定」后只剩 3 行，`note` 是「3 / 8 个 Issue」，有「其余 5 个先收起」；再点回到 8 行；点一行的标签效果相同；0 个的分类 `disabled`；处理掉最后一个后回到全部（假 Server 推一次清除关注）；手机宽度下筛选条在纸面里 |
| 读数计数 | 同一个故事：点读数里的分类计数，列表被筛选，`#waiting` 的 `scrollIntoView` 被调用（替身） |
| 侧栏筛选 | `Sidebar.stories.tsx` 新增：筛选条只在待关注下出现；点卡片标签只筛选、不跳转（地址里的 issue 没变）；换 Tab 再回来是全部；暂留的卡片不被筛掉 |
| 工作流 | `components/panel.stories.tsx` 加 `WorkflowMark` 的七种样子；`BoardPage.stories.tsx`：In Progress 列色带是 blue lamp，改了列名还是 blue |
| 验收结论 | 加 `VerdictTag` 的三种文字颜色断言（放在验收记录或会话列表的故事里） |
| herdr | herdr 列表故事：blocked 的灯是 amber，在等你那一组的框是 amber edge |
| 不变的颜色 | 新的「全局 / 信号色」故事断言：`body` 的 `caret-color` 等于 `--hand`；plan 审阅故事里批注的填充含 `--hand` |
| 深色 | 上面每个新故事都加一个 `globals: { theme: 'dark' }` 的变体，至少断言一处颜色等于深色的 hue 值 |

**截图**：首页桌面和手机（浅、深）、Workbench 三栏（浅、深）、看板、Issue 栏四种分类框，存到 `tmp/<日期>-signal-colors/`。截图要和设计稿对照着看。

**旧断言**：`storybook/waiting-stories.ts:37` 的 `.bg-lamp-white` 改成查 ask 的灯。

收尾时跑一次 Web 的 `pnpm test` 和 `pnpm typecheck`。

### 风险与待定

- **旧 token 漏改**：删掉 `--lamp-amber` 之后，写成 `var(--lamp-amber)` 的任意值类不会让构建报错，只会让颜色失效。收尾时要 grep 一遍 `lamp-amber|lamp-green|lamp-red|pending-`，确认 `src/` 里一处都不剩，故事断言也不再提到它们。
- **侧栏卡片改成覆盖链接**：可能影响 `workbench-story-kit.ts` 里按链接找卡片的写法，以及键盘焦点的位置。先跑 `Sidebar`、`WorkbenchPage` 的故事。如果改动面太大，就退一步，侧栏标签只显示不能点，先问用户。
- **琥珀和黄**：两种颜色的区分要在截图里看，尤其是深色模式和手机上。分不开的话，先调黄的明度，再考虑合并成三类，见总 plan 的「风险」。
- **ToggleGroup 的取消选择**：「再点回到全部」靠的是 Radix single 模式再点一次时回调 `''`。`ui/toggle-group.tsx` 没有拦截这个值，`project-view-switch.tsx` 也是自己忽略 `''` 的，所以可行。
