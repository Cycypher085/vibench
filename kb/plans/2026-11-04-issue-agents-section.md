---
created: 2026-11-04
tags:
  - web
  - issue-form
  - follow-ups
  - claude-runtime
  - copy
---

# Issue 表单的「会话与 Agent」改成 Agents：会话接力 / 运行方式，并去掉用户看得到的「环节」

## PRD

### 背景

新建 Issue、草稿和已启动 Issue 的设置页，在设备之后都有一块「会话与 Agent」。它装了两样性质不同的东西，却排成一模一样的四行：

- **后面开哪些会话、各用哪个 Agent**：执行一定会开；做完后可以接一条 Code Review 会话，再接一条验收会话，每一项都是一条新会话，按顺序接力。
- **Claude 怎么运行**：这个 Issue 对 Agents 页「Claude 运行方式」的覆盖，作用于这个 Issue 里所有 Claude 会话，包括合并、新建的会话。

用户因此会迷惑：

- 「Claude 运行方式」和三个环节用同一种行，看起来像第四个环节。
- 整块的说法默认运行方式只属于 Claude。以后 Codex 也有可调的运行方式时，这个结构对不上。
- 「环节」这个词是早期按 phase 设计时留下来的。现在底层每一项都是一条新会话，提示词页把这几份提示词归在「做完之后的接力」，会话列表也写「待接力」，只有这块表单和几处提示还在说「环节」「下一环」。
- 自我验收的说法不完整：说明里写「都不勾时，会话做完后自己验收」，没提只开 Code Review 时由 Code Review 会话自己验收的情况。

设计稿见画布「Issue Agents 区块改版」的 A′（用户在现状、A、B、C 之中选了 A，再调整成 A′）。

### 目标

用户在 Issue 表单上一眼就能分清三件事：这个 Issue 会按顺序开哪几条会话，每条用哪个 Agent，每种 Agent 怎么运行。用户看得到的地方不再出现「环节」和「会话与 Agent」的说法。

### 功能与交互

#### 整块：Agents

- 新建 Issue、草稿、已启动 Issue 的设置页都用同一块，位置不变（设备之后）。
- 标题「Agents」，下面一行说明：这个 Issue 开哪些会话、各用哪个 Agent，以及每种 Agent 怎么运行。
- 分成两块，「会话接力」在前，「运行方式」在后。每块有一个分组标题，标题右边是一个去对应页面的链接。
- 本块所有去别的页面的链接都在新标签页打开，表单里没保存的内容不会丢。

#### 会话接力

- 分组标题「会话接力」，右边是链接「提示词页」。
- 说明：执行做完后，勾上的每一项各开一条新会话，按顺序接力：先 Code Review，再验收；没开验收时，最后一条会话做完后自己验收。另有一句说明「跟随提示词页」的意思：用提示词页上为它选的配置，那里没选就与执行相同。
- 三行，顺序不变：
  - **执行**：勾选列里是一个已勾上、不能操作的框，读屏读作执行始终开启。行名旁边写「始终开启 · 发 Issue 的描述」。Agent 选择器、细选和现在一样，没有跟随项。
  - **Code Review**、**验收**：和现在一样，勾选框加 Agent 选择器（第一项「跟随提示词页」，跟随时下面写「当前：…」）、细选和一句这条会话做什么的说明。行名旁边多一个「提示词」链接，打开这一项的提示词页面。
- 没勾的行变灰、不检查；勾上的行在设备上用不了时照旧标出原因，表单底部照旧写「不能启动：<行>：<原因>」，启动按钮不能按，草稿照常能存。已启动 Issue 的设置页照旧：用不了也能保存，说明开会话时会再检查。
- 读不到提示词页的默认配置时，照旧显示错误和「再试一次」，跟随的行先不检查。

#### 运行方式

- 分组标题「运行方式」，右边是链接「Agents 页」。
- 说明：每种 Agent 分开设置，默认跟随 Agents 页，在这里改只影响这个 Issue。
- 下面按 Agent 分组，现在只有一组，小标题「Claude」：
  - 一个框，写「跟随 Agents 页」或「已改 N 项」，右边「调整」。读 Agents 页设置时写「正在读取…」，读不到时写「读不到 Agents 页的设置」，下面照旧有错误和「再试一次」，「调整」不能按。
  - 框下面照旧写「当前：…」，或者改了哪几项。
  - 一句说明：这个 Issue 里的 Claude 会话都按它运行，合并、新建的会话也是。原来的「只对 Claude 会话生效，Codex 会话不受影响」不再需要，因为小标题已经说明了。
- 「调整」打开的面板不变。
- 以后 Codex 有可调的运行方式，就在 Claude 下面加一组同样的，这次不做。

#### 用户看得到的文案

- **「环节」「下一环」**：
  - 会话申请接力、后面已经没有开着的会话时，会话卡片上「后面的环节都关掉了，回合结束后不会开新的会话」，改成不说「环节」的说法，例如「后面没有要接力的会话了，回合结束后不会开新的会话」。
  - 活动记录里「申请已取消：开始之前后面的环节都关掉了」，同样改掉。
  - 提示词页上自我验收提示词的说明里「没有下一环时」「有下一环时」，改成接力的说法。
- **「会话与 Agent」**：
  - Agents 页「Claude 运行方式」的说明里「Issue 可以在「会话与 Agent」里覆盖其中几项」，改成指向 Issue 表单的「运行方式」。
  - 已结束 Issue 打开修改地址时的提示「重新打开之后可以改它的会话与 Agent 设置和额外验收要求」，改成新名字。
  - 修改已启动的 Issue 被拒时的错误信息「已启动的 Issue 只能改会话与 Agent 设置和额外验收要求」，改成新名字。
- **过时的名字**：提示词页上验收提示词的说明里写着「只在 Issue 打开了「完成后自动验收」时用到」，这个设置早就不叫这个了，改成「只在 Issue 的会话接力开了验收时用到」这类说法。

### 不做的事

- 只给 Agent 看的文字（CLI 返回的「当前没有下一环」「申请下一环」等，以及会话说明）不改。
- 提示词模板变量 `{{phase}}` 不改名，改了会让用户写好的提示词失效。
- 选择器不换成 C 版的按钮加底部面板，仍是原生下拉框加细选。
- 不动数据和接口：保存的内容、默认值、检查规则都不变。
- 不把 Code Review、验收的默认 Agent 挪到 Agents 页。
- 执行 Plan、新建会话、合并这几个弹层里的 Agent 选择不改。
- Workbench 的 Issue 信息里「做完后」那一行保持原样：它只列 Code Review 和验收，叫「做完后」是对的，也不用「环节」。
- Agents 页本身的结构不改，只改上面那一句说明。

### 验收标准

- [x] 新建 Issue、草稿、已启动 Issue 的设置页，这一块的标题都是「Agents」，里面依次是「会话接力」和「运行方式」两个分组标题。
- [x] 「会话接力」右边有「提示词页」链接，「运行方式」右边有「Agents 页」链接，都在新标签页打开。
- [x] 会话接力的说明写明每项各开一条新会话、按顺序接力，以及没开验收时最后一条会话自己验收。
- [x] 执行一行的勾选框是勾上的，点了不会变，读屏读作执行始终开启；行名旁写着「始终开启 · 发 Issue 的描述」。
- [x] Code Review、验收两行的行名旁各有「提示词」链接，打开的是各自的提示词页面。
- [x] 两个勾选框、跟随项、「当前：…」、细选、没勾时变灰、不能启动的提示，和改版前的行为一致；保存和启动发出的内容和改版前一致。
- [x] 运行方式下有小标题「Claude」，框、「调整」、已改项、读取中和读不到时的样子和改版前一致；说明写着合并、新建的会话也按它运行。
- [x] 会话卡片、活动记录、提示词页的说明里不再出现「环节」「下一环」。
- [x] Agents 页的说明、已结束 Issue 的提示、修改被拒的错误信息里不再出现「会话与 Agent」。
- [x] 提示词页上验收提示词的说明不再提「完成后自动验收」。

## Tech Design

### 现状

- **这一块**是 `apps/web/src/features/issue/SessionAgents.tsx` 的 `SessionAgents`，新建 Issue、草稿（`IssueForm`）和已启动的设置页（`StartedSettings`，都在 `apps/web/src/pages/IssueFormPage.tsx`）共用。现在是一个 `<section>`：h2「会话与 Agent」加一段说明，然后一个两列 grid（`grid-cols-[1.25rem_minmax(0,1fr)]`）：
  - 执行：勾选列空着，`AgentPicker label="执行"`；
  - `FollowUpRow` × 2（`FOLLOW_UPS`）：勾选列是 `Checkbox`（`做完后开启 Code Review` / `做完后开启验收`），右边是带 `follow` 的 `AgentPicker`，下面一行 `ROW_NOTE`；
  - `ClaudeRuntimeRow`：勾选列空着，`<p>`「Claude 运行方式」、状态框加「调整」、已改项或「当前：…」、读不到时的 `ApiFault`，最后一句「只对 Claude 会话生效，Codex 会话不受影响。」。
  - grid 之后是读不到提示词页默认配置时的 `ApiFault`。
- **`AgentPicker`**（`apps/web/src/features/agents/AgentPicker.tsx`）自己渲染 `<label htmlFor>{label}</label>`，`label` 同时是「细选：<label>」对话框的标题，故事用 `findPicker(canvas, label)`（`agent-picker-story-kit.ts`，按 label 找 select）。标签旁边放不了别的东西。
- **`Checkbox`**（`components/ui/checkbox.tsx`，Radix）：`disabled` 时 `opacity-50`、`cursor-not-allowed`，勾上时是黑牌。
- **新标签页链接**的现成写法在 `ClaudeRuntimeOverrideDialog.tsx`：`<Link to={paths.agents()} target="_blank" rel="noopener noreferrer" className="font-semibold text-foreground underline underline-offset-2">`，后面跟 12px 的 `ExternalLink` 图标和 `sr-only` 的「（在新标签页打开）」。
- **地址**：`paths.prompts()`、`paths.prompt(key)`、`paths.agents()`（`app/paths.ts`）。提示词的 key 和接力的种类同名，`FollowUpKind` 的 `review`、`acceptance` 就是 Code Review、验收提示词的 key。
- **要改的用户可见文案**：
  - `apps/web/src/lib/follow-ups.ts` 的 `followUpWait(null)`：「后面的环节都关掉了，回合结束后不会开新的会话」（会话卡片）；
  - `apps/web/src/lib/activities.ts` 的 `fateOf` 的 `settings_changed`：「…申请已取消：开始之前后面的环节都关掉了」；
  - `apps/server/src/domain/prompts.ts` 的 `self_acceptance.purpose`（「没有下一环时…有下一环时…」）和 `acceptance.purpose`（「申请下一环」「完成后自动验收」），Storybook 假 Server 的 `apps/web/src/storybook/fake-server/prompts.ts` 有一模一样的两份；
  - `apps/web/src/features/agents/ClaudeRuntimeForm.tsx` 的说明「Issue 可以在「会话与 Agent」里覆盖其中几项」；
  - `IssueFormPage.tsx` 已结束 Issue 的 `CautionBox`「…可以改它的会话与 Agent 设置和额外验收要求」；
  - `apps/server/src/domain/issues.ts` 的 409 `issue_not_editable`「已启动的 Issue 只能改会话与 Agent 设置和额外验收要求」，假 Server 的 `apps/web/src/storybook/fake-server/projects.ts` 有同一句。
- **断言这些文案的测试**：
  - Web 逻辑：`test/follow-ups.test.ts`（`followUpWait(null)`）、`test/activities.test.ts`（`settings_changed`）；
  - 故事：`SessionCard.stories.tsx`（卡片那句）、`PromptPage.stories.tsx`（两段说明）、`IssueFormPage.stories.tsx`（heading「会话与 Agent」、说明的正则、`runtimeRow` 按「Claude 运行方式」找、`RuntimeFollow` 断言「只对 Claude 会话生效…」）。
  - Server 的测试只断言 `issue_not_editable` 的 code，不断言文字，也没有测试断言提示词说明。

### 方案

只改 Web 的结构和几处文字，数据、请求体、检查规则都不动。`SessionAgents` 拆成两个分组：「会话接力」沿用现在的 grid 和行组件，执行的勾选列换成勾上、禁用的 `Checkbox`；「运行方式」把 `ClaudeRuntimeRow` 移出 grid，改成按 Agent 分组的第一组「Claude」。行名旁边要放说明和链接，所以 `AgentPicker` 加一个可选的 `labelAside`。

关键决策：

| 决策 | 理由 | 否决的备选 |
|---|---|---|
| `AgentPicker` 加 `labelAside?: ReactNode`，有它时 label 和它排在同一行（`flex items-baseline gap-2`） | `label` 还要当 select 的名字和对话框标题，不能塞别的节点进去；别的调用方不传，样子不变 | 在 `SessionAgents` 里自己画标签、给 `AgentPicker` 加 `hideLabel`：要另接 `htmlFor`，故事的 `findPicker` 也要改 |
| 执行用 `<Checkbox checked disabled aria-label="执行（始终开启）" />` | 原生禁用语义：读屏读作已勾选、不可用，点了不变；样子就是 DESIGN.md 里禁用的 50% | 画一个假勾（`span`）：读屏读不出状态；用 `aria-disabled` 不加 `disabled`：还要自己拦点击 |
| 「运行方式」不在 grid 里，内容从左边顶格 | 它没有勾选列，和画布 A′ 一致；以后加 Codex 一组也照这样往下排 | 留在 grid 里空着勾选列：会和三行看起来同级，正是这次要去掉的 |
| 分组标题用 14px 700 Faded Ink（`text-sm font-bold text-muted-foreground`），上面一条 Panel Seam（`border-t border-panel-edge pt-4`） | DESIGN.md 里提示词列表、首页、设备页的分组标题都是这个样子，和行名（14px 600 Ink）分得开 | 用 h2 一样的 14px semibold Ink：和行名分不出层级 |
| h2 仍是 14px semibold，只改字 | 和表单里其他 section 的标题一致 | 画布上的 15px 700：只是示意 |
| 链接抽成本文件里的一个小组件 `NewTabLink`（`to`、`children`），沿用调整面板那种写法 | 这一块有四个同样的链接 | 抽到 `components/`：现在只有这里和调整面板两处，调整面板这次不动 |
| 改掉「环节」的说法不点名 Code Review / 验收：卡片写「后面没有要接力的会话了，回合结束后不会开新的会话」，活动写「…申请已取消：开始之前，后面要接力的会话都关掉了」 | 提出申请的可能是 Code Review 会话本身，写「后面的 Code Review 和验收都关掉了」不对 | 点名两个环节 |
| `issue_not_editable` 的文字改了但不加 `API_VERSION` | 错误码和结构不变，只是给人看的文字，提示词说明也是数据里的文字；根目录 AGENTS.md 的规则针对字段和含义 | 加版本：没有必要让已打开的 Web 停用 |

### 数据变动

无。请求体、`FollowUpForm`、`claudeRuntimeOverride`、HTTP 类型都不变。

### 逻辑变动

**`apps/web/src/features/agents/AgentPicker.tsx`**
- `AgentPickerProps` 加 `labelAside?: ReactNode`（注释：标签旁边的说明或链接，和标签排在一行）。
- 有 `labelAside` 时：`<div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5"><label …>{label}</label>{labelAside}</div>`；没有时保持现在的 `<label className="block …">`。

**`apps/web/src/features/issue/SessionAgents.tsx`**
- 外层 `<section aria-labelledby>`：h2「Agents」，说明「这个 Issue 开哪些会话、各用哪个 Agent，以及每种 Agent 怎么运行。」。
- 新的本地组件 `NewTabLink`（`to`, `children`）：`Link` + `target="_blank"` + `rel="noopener noreferrer"` + 13px 600 下划线 + `ExternalLink` 图标 + `sr-only`「（在新标签页打开）」。
- 本地组件 `GroupHeading`（`id`, `title`, `link`）：`<div className="flex items-baseline justify-between gap-3 border-t border-panel-edge pt-4">`，h3（14px 700 Faded Ink）和右边的链接。
- 分组一「会话接力」：`<section aria-labelledby>`，`GroupHeading` 链接「提示词页」→ `paths.prompts()`；说明两句：
  - 「执行做完后，勾上的每一项各开一条新会话，按顺序接力：先 Code Review，再验收；没开验收时，最后一条会话做完后自己验收。」
  - 「跟随提示词页：用提示词页上为它选的配置，那里没选就与执行相同。」（原说明的后半句，照留）
  - grid 照旧。执行的勾选列：`<div className="pt-0.5"><Checkbox checked disabled aria-label="执行（始终开启）" /></div>`；`AgentPicker` 传 `labelAside={<span className="text-[0.8125rem] text-muted-foreground">始终开启 · 发 Issue 的描述</span>}`。
  - `FollowUpRow` 的 `AgentPicker` 传 `labelAside={<NewTabLink to={paths.prompt(kind)}>提示词</NewTabLink>}`。勾选框、`ROW_NOTE`、`follow` 都不变。
  - 读不到提示词页默认配置的 `ApiFault` 留在这一组的末尾。
- 分组二「运行方式」：`<section aria-labelledby>`，`GroupHeading` 链接「Agents 页」→ `paths.agents()`；说明「每种 Agent 分开设置，默认跟随 Agents 页，在这里改只影响这个 Issue。」；然后 `ClaudeRuntimeRow`。
- `ClaudeRuntimeRow` 改名 `ClaudeRuntimeGroup`（它不再是一行），`data-claude-runtime` 留着：
  - `<p>`「Claude 运行方式」换成 h4「Claude」（`text-sm font-semibold`），`id` 照旧给「调整」的 `aria-describedby` 用；
  - 最后一句换成「这个 Issue 里的 Claude 会话都按它运行，合并、新建的会话也是。」；
  - 状态框、「调整」、已改项或「当前：…」、`ApiFault`、`ClaudeRuntimeOverrideDialog` 都不变。
- 组件的文档注释改成新的结构；引用旧 PRD 小节名的地方（follow-up PRD「Issue 表单的「会话与 Agent」」）是出处，照留。

**文案**
- `apps/web/src/lib/follow-ups.ts`：`followUpWait(null)` →「后面没有要接力的会话了，回合结束后不会开新的会话」。
- `apps/web/src/lib/activities.ts`：`settings_changed` →「${what}${pad}申请已取消：开始之前，后面要接力的会话都关掉了」。
- `apps/server/src/domain/prompts.ts` 和 `apps/web/src/storybook/fake-server/prompts.ts`，两处同样改：
  - `self_acceptance.purpose`：「后面没有会话接力时的自我验收说明：做完后自己验收并提交报告和证据。规划、合并、验收和 Side Agent 不带；后面还有会话接力时改为 handoff，Code Review 则交报告。改动只影响之后新开的会话。」
  - `acceptance.purpose`：「会话用 vibench handoff 申请接力、这个回合正常结束之后，Vibench 新开一条验收会话接替它，这是验收会话的第一条消息，时间线上标为系统生成。只在 Issue 的会话接力开了验收时用到。改动只影响之后开始的验收。」
- `apps/web/src/features/agents/ClaudeRuntimeForm.tsx`：「…Issue 可以在表单「Agents」一节的「运行方式」里覆盖其中几项。…」
- `apps/web/src/pages/IssueFormPage.tsx`：「…重新打开之后可以改它的 Agents 设置和额外验收要求。」
- `apps/server/src/domain/issues.ts` 和 `apps/web/src/storybook/fake-server/projects.ts`：「只有草稿可以修改；已启动的 Issue 只能改 Agents 设置和额外验收要求」。

**不改**：CLI 和会话说明里给 Agent 的「下一环」；`{{phase}}`；`ClaudeRuntimeOverrideDialog`；Workbench Issue 信息的「做完后」；测试名和注释里的「环节」。

**文档**
- `apps/web/DESIGN.md`：「Sessions and Agents (会话与 Agent)」一节改写成 Agents 的两组（标题、说明、执行的禁用勾选框、行名旁的说明和链接、运行方式的 Claude 组）；Session card 那句「后面的环节都关掉了…」换成新文字；Agent Picker 那段里「the issue form's 会话与 Agent」改名，并写一句标签旁可以有说明或链接。
- `kb/docs/web/follow-ups.md`「在哪开」改成「Agents」的「会话接力」，执行一行写「勾上、不能改」，加上每行的「提示词」链接；「接力进行中」里卡片的那句换成新文字，「后面的环节都关掉了就写「待接力」」改成不用「环节」。
- `kb/docs/web/agent-config.md`「Claude 运行方式」：「在「会话与 Agent」的最后一行」改成「在「Agents」的「运行方式」下的 Claude 一组」。
- `kb/docs/web/workbench.md` 第 173、175 行：「会话与 Agent」改成「Agents」。
- `kb/docs/storybook.md` 第 197、201 行：组件说明和故事名跟着改。

### 实施步骤

- [x] `AgentPicker` 加 `labelAside`；`AgentPicker.stories.tsx` 加一个带 `labelAside` 的故事，断言 select 仍然按 label 找得到、旁边的内容可见。
- [x] 改 `SessionAgents.tsx`：两个分组、执行的禁用勾选框、行名旁的说明和链接、`ClaudeRuntimeGroup`。
- [x] 改 `IssueFormPage.stories.tsx`：heading 名、说明的正则、`runtimeRow` 改按 `[data-claude-runtime]` 等「调整」可用、`RuntimeFollow` 的说明；`SessionAgentsDefault` 加断言（两个分组标题、三个链接的 href 和 `target="_blank"`、执行的勾选框勾上且禁用、「始终开启 · 发 Issue 的描述」），已启动的设置页（`EditStarted`）同样有两个分组和禁用的执行勾选框；故事名里的「会话与 Agent：」改成「Agents：」。跑 `STORIES=IssueFormPage pnpm test:stories`。
- [x] 改用户可见文案（follow-ups、activities、提示词说明、ClaudeRuntimeForm、已结束提示、409 文字，含假 Server 的两份），同步改 `test/follow-ups.test.ts`、`test/activities.test.ts`、`SessionCard.stories.tsx`、`PromptPage.stories.tsx` 的断言。跑这几个逻辑测试和 `STORIES=SessionCard`、`STORIES=PromptPage`、`STORIES=AgentPicker` 的故事。
- [x] 截图看故事：新建 Issue（浅色、深色、390 宽）、已启动的设置页、执行选 Codex 时的运行方式，存到 `tmp/2026-11-04-issue-agents-section/`。
- [x] 改文档（DESIGN.md、follow-ups.md、agent-config.md、workbench.md、storybook.md）。
- [x] 收尾：`apps/web` 的 `pnpm test`、`apps/server` 里 `pnpm exec vitest run test/prompt.test.ts test/issues.test.ts`（Server 只改了文字），根目录 `pnpm typecheck`，然后提交。

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 三种表单的标题和两个分组 | `SessionAgentsDefault`（新建）、`EditStarted`（已启动）断言 heading「Agents」「会话接力」「运行方式」；草稿用的是同一个组件，`SessionAgentsDraftSaved` 照旧能找到各行 |
| 两个分组的链接 | `SessionAgentsDefault` 断言「提示词页」「Agents 页」的 `href`、`target`、`rel` |
| 会话接力的说明 | `SessionAgentsDefault` 断言新说明 |
| 执行的勾选框 | `getByRole('checkbox', { name: '执行（始终开启）' })` 勾上、禁用；「始终开启 · 发 Issue 的描述」可见 |
| 两行的「提示词」链接 | 断言 `href` 分别是 `paths.prompt('review')`、`paths.prompt('acceptance')`，在新标签页打开 |
| 行为不变 | 现有的 `SessionAgents*`、`Runtime*` 故事全部照旧通过（发出的请求体断言不改） |
| 运行方式的 Claude 组 | `RuntimeFollow` 断言 h4「Claude」和新说明；`RuntimeUnread` 等照旧 |
| 不再有「环节」「下一环」 | `test/follow-ups.test.ts`、`test/activities.test.ts`、`SessionCard`、`PromptPage` 的故事断言新文字；`grep -rn "环节\|下一环" apps/web/src --include='*.tsx' --include='*.ts'` 只剩测试名、注释、给 Agent 看的假 Server 错误信息和样例数据 |
| 不再有「会话与 Agent」 | 同样 grep，只剩注释里旧 PRD 的出处 |
| 验收提示词说明 | `PromptPage` 的故事断言新说明，不含「完成后自动验收」 |

人工看：Storybook 的 `页面/新建和修改 Issue` 在 390 宽下截图，浅色和深色各一张，看分组层级、执行的勾选框是否一眼看得出「开着、不能改」。

### 风险与待定

- 执行的勾选框是 50% 的黑牌，在浅色下可能偏灰、像「关着」。截图时确认；不够清楚就只把它的不透明度调高（例如 70%），不改别的勾选框的禁用样式。
- 表单整体 `disabled`（发送中）时，Code Review、验收的勾选框也是同样的灰，和执行的看起来一样。发送中本来就都不能动，可以接受。
- 行名旁的「提示词」链接在窄屏上和行名排一行，`flex-wrap` 兜底；「Code Review」最长，390 宽下应放得下，截图确认。
