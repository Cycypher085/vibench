---
created: 2026-11-11
tags:
  - web
  - design
  - design-system
  - color
---

# 选中态、状态牌、主按钮不再共用一种黑

## PRD

### 背景

- Web 上有一种近黑色（黑牌），同时用在五类东西上：
  - 选中的分段、标签、打开的开关、勾上的复选框；
  - 每个地方的主按钮（「执行 plan」「启动」等）；
  - 生效的状态牌（Done、In Progress、就绪、已登录、等你处理、已回答…）；
  - 序号和身份（V2、问题编号、头像、时间线上用户的黑方块、Wordmark）；
  - 额度条的填充。
- 用户在 2026-11-11 提出的问题：
  - **太硬**：整体是低对比的灰绿色调，这种黑和纸面的对比约 16:1（估算），是页面上最重的颜色，看久了负担重。深色模式下它翻成近白色，同样刺眼。
  - **分不清**：选中的分段、主按钮、状态牌长得一样。按钮（让你按）不该和选中（控件的状态）是同一种颜色。
  - **层级倒了**：首页上最黑的是四个 Done、「就绪」和两个选中的分段，都不需要用户处理；真正要处理的「待你处理」反而是柔和的彩色框。
- 这不是遗留，是 `apps/web/DESIGN.md` 原先写明的规则（「刻字黑牌」是界面的母题）。所以这次是修订设计语言，不是修一处样式。
- 用户看过对照稿后定了三项（对照稿：<https://claude.ai/artifact/DgiNwn45vRcZ4KuAjJEFBD>，五张画板，可切换深色）：
  - 选中态用「压下 + 墨边」（稿里的 C1）；
  - 状态牌用「纸面牌」；
  - 主按钮用「深搪瓷」。

### 目标

选中、主按钮、状态牌各有自己的样子，互不借用。平静的页面上最醒目的是等用户处理的东西，不是选中的或已经结束的。

### 功能与交互

三类东西各换一种画法，位置、大小、文字、行为都不变。

**1. 选中态：压下去，不填黑**

- 样子：比面板深一档的搪瓷底，字仍是墨色，内侧一圈 1px 墨边，顶边下一道浅的内阴影，像按下去的键。字重不变，所以选中前后宽度不动。
- 用在所有「在一排里选一个」和「原地开关」的地方：
  - 分段条：项目视图（列表 / 看板）、显示哪些项目、Issue 表单的工作区、Artifact 档位、外观页的明暗；
  - 首页和 Workbench 侧栏里「待你处理」的分类条；
  - 账号菜单里的外观条；
  - Workbench 侧栏的三个标签（宽的一排和窄的一列）；
  - 提示词的「编辑 / 预览」标签、提交记录的版本条、plan 审阅的版本条、提问表单顶上的问题标签；
  - 开关（开 / 关）打开时；
  - 终端按键条上按住的 Ctrl。
- 复选框和提问的多选：勾上后是同一种压下的底，墨边加粗，勾是墨色，不再是黑底白勾。
- 本来就只换边框的不变：提问的单选和选项卡片、外观页的方案卡和色板的「当前」。

**2. 状态牌：纸面牌，不填黑**

- 生效的状态（原来的黑牌）：纸面底、墨字、一圈墨边。例：In Progress、In Review、To Merge、Done、就绪、已登录、运行中、等你处理、已回答、已执行、已修改、当前、已达上限。
- 不生效的状态（原来的白牌）：没有底、淡字、一圈细的灰边，比生效的再退一级。例：Backlog、To Do、Cancelled、离线、未安装、已作废、较早的会话、已搁置、默认、内置。
- 牌里的彩色方块（工作流状态）照旧，区分状态靠它。
- 不变：红牌（出错）、琥珀牌（不就绪、未登录、等你关注）、未知值的虚线牌、「无描述」。

**3. 主按钮：深搪瓷**

- 样子：带一点蓝绿的深色，比原来的黑浅，字是浅色，下沿的「键唇」照旧。
- 每个地方仍只有一个主按钮。次要、幽灵、打断（红）按钮都不变。

**4. 保持黑色的**

- 小的刻字标记：序号（V2、问题和批注的编号、侧栏的计数）、头像字母、时间线和动态里用户的黑方块、Wordmark。它们面积小，是界面仅存的黑色。

**5. 深色模式**

- 三类都有对应的深色：压下的底是比面板亮一档的搪瓷，墨边是浅墨色；纸面牌是深色纸面加浅墨边；主按钮是浅的蓝绿搪瓷配深色字。不再出现大块的白。

### 不做的事

- 不引入品牌色或彩色强调色：蓝、绿、琥珀、红都有固定的信号含义，而且用户能给信号换色，任何彩色都可能撞上。
- 不用「手」的琥珀色表示选中：它默认也是「等你处理」的颜色，还和焦点环是同一种。
- 新颜色不进外观设置页：它们不是信号，用户不能改。
- 额度条不改，仍是墨色细条。
- 不改布局、文字、交互和任何接口。

### 验收标准

- [x] 上面列出的每一处选中态都是压下的底加墨边，没有一处是黑底白字；选中前后这一排的宽度不变。
- [x] 勾上的复选框和提问的多选是压下的底、墨边、墨色的勾。
- [x] 所有生效的状态牌是纸面墨边，不生效的是淡字细边；红牌、琥珀牌和以前一样。
- [x] 主按钮是深搪瓷色；同一屏里的主按钮、选中的分段、状态牌三者一眼能分开（对照稿「三者同框」第四列）。
- [x] 序号、头像、用户的黑方块、Wordmark 仍是黑色。
- [x] 深色模式下，以上每一条都成立，页面上没有大块的白色填充。
- [x] 首页（现状截图那一屏）上最重的颜色不再是 Done 和「就绪」。

## Tech Design

### 现状

- 颜色在 `apps/web/src/index.css`：`--plate`（浅色 `oklch(0.22 0.018 220)`，深色 `oklch(0.9 0.01 168)`）和 `--plate-ink`；`--primary` / `--primary-foreground` 是它们的别名。Tailwind v4，token 经 `@theme inline` 变成 `bg-plate`、`text-plate-ink`。
- 用到 `bg-plate` 的地方，按角色分：

  | 角色 | 位置 |
  |---|---|
  | 分段条（Radix Toggle） | `src/components/ui/toggle.tsx` 的 `toggleVariants`：`aria-pressed:` 和 `data-[state=on]:` 两组 `bg-plate text-plate-ink`，各带一条 `hover:` |
  | 分类条 | `src/components/attention-filter.tsx` 的 `Segment`：`data-[state=on]:bg-plate …`，计数用 `group-data-[state=on]/segment:text-plate-ink/70` |
  | 账号菜单外观条 | `src/components/app-header.tsx` 的 `DropdownMenuPrimitive.RadioItem`：`data-[state=checked]:bg-plate …` |
  | 手写的分段和标签（三元表达式） | `src/features/workbench/Sidebar.tsx`（宽的一排是 `Link role="tab"`，窄的一列是 `button aria-pressed`）、`src/features/prompts/prompt-fields.tsx`、`src/features/submissions/SubmissionSection.tsx`、`src/features/plan-review/VersionRail.tsx`、`src/features/timeline/QuestionForm.tsx` |
  | 开关 | `src/components/panel.tsx` 的 `LatchButton` |
  | 复选框 | `src/components/ui/checkbox.tsx`（`data-checked:bg-plate …`，另有 `border-primary`、`dark:data-checked:bg-primary`） |
  | 提问的选择标记 | `src/features/timeline/QuestionParts.tsx` 的 `Mark`：多选选中是黑底白勾，单选选中已经是墨框加里面一个小方块 |
  | 按住的键 | `src/features/herdr/terminal/KeyBar.tsx`：Ctrl 按住时把 `variant` 从 `secondary` 换成 `default` |
  | 只换边框的选中 | `src/features/appearance/PresetCards.tsx`、`SwatchSheet.tsx`：`border-2 border-plate` |
  | 主按钮 | `src/components/ui/button.tsx` 的 `default` |
  | 状态牌 | `src/components/signals.tsx` 的 `PLATE_TONE`：`black` 是 `bg-plate text-plate-ink`，`white` 是纸面加 `foreground/60` 的内圈；`Plate` 的默认 tone 是 `black` |
  | 序号和身份（这次不动） | `panel.tsx` 的 `VersionMark`、`QuestionCard.tsx`、`AnnotationList.tsx`、`Sidebar.tsx` 的计数、`app-header.tsx` 的头像、`timeline/entries.tsx` 的用户方块、`IssueActivity.tsx` 的 `ActorMark`、`wordmark.tsx` |

- 用 `black` / `white` 两个 tone 名的地方：`components/issue-state.tsx`、`lib/workflow-state.ts`（`WorkflowState.tone`）、`features/worktree/WorktreeCard.tsx`、`features/workbench/{IssueMeta,RequestMarker,SessionHeader,IssueActivity,IssueCard,IssueColumn}.tsx`、`features/timeline/{RequestEntry,PlanCard,PermissionCard}.tsx`、`features/plan-review/PlanReview.tsx`、`features/devices/{device-parts,AgentList,AccessPanels}.tsx`、`features/session/DeviceSelector.tsx`、`features/agents/ClaudeRuntimeForm.tsx`、`features/prompts/{PromptEditor,PromptRow,SessionTemplates}.tsx`、`features/home/DeviceQuota.tsx`、`features/account/NotificationSection.tsx`、`pages/PromptsPage.tsx`；测试 `test/workflow-state.test.ts`；故事 `components/panel.stories.tsx`。
- 守着黑牌的故事断言：
  - `src/storybook/segments.ts` 的 `expectChosenSegment`：拿 `bg-plate text-plate-ink` 算出的颜色去比选中的分段（`ProjectPage`、`ProjectsPage`、`BoardPage`、`AgentsPage`、`IssueFormPage`、`app-header` 的故事都用它）；
  - `pages/HomePage.stories.tsx`：「已达上限」`toHaveClass('bg-plate')`；选中的分类段背景等于 `--plate`；
  - `features/workbench/Sidebar.stories.tsx`：选中的分类段背景等于 `--plate`；
  - `features/workbench/IssueColumn.stories.tsx`：To Merge 牌 `toHaveClass('bg-plate')`；
  - `components/panel.stories.tsx`：In Progress 牌的颜色等于 `--plate`，Backlog 等于 `--card`；
  - `pages/AppearancePage.stories.tsx`：当前色板的边框色等于 `--plate`。

### 方案

把 `plate` 承担的角色拆成三个：新增 `pressed`（选中的底）和 `action` / `action-ink`（主按钮），状态牌改成用已有的纸面和墨色，`plate` 只留给小的刻字标记。选中态的画法收成一个 Tailwind 工具类，所有分段和标签共用。

新 token（浅色 / 深色），取自对照稿的 `tmp/2026-11-11-chosen-plates-buttons/mockup/vb.css`：

| Token | 浅色 | 深色 |
|---|---|---|
| `--pressed` | `oklch(0.855 0.026 180)` | `oklch(0.345 0.02 215)` |
| `--action` | `oklch(0.38 0.045 195)` | `oklch(0.76 0.045 190)` |
| `--action-ink` | `oklch(0.97 0.004 168)` | `oklch(0.2 0.014 225)` |

主按钮的字和底的对比，浅色约 9:1、深色约 8:1（按 OKLCH 亮度估算，实现时用工具量一次）。

关键决定：

- **选中态收成一个工具类 `pressed-in`**，不把手写的分段都并进 `ToggleGroup`。
  - 理由：手写的那几处语义不同（`Link role="tab"`、菜单里的 `RadioItem`、带 `aria-controls` 的 tab），并进 Radix 的 ToggleGroup 要改角色和键盘行为，超出这次的范围。共用一个类已经能保证画法一致。
  - 否决的做法：每处各写一串 class（现状，已经有 6 份拷贝）。
- **字重不随选中改变**。分段条的宽度由内容决定，字重变了整排会动。
- **状态牌的 tone 改名**：`black` → `ink`，`white` → `faint`。
  - 理由：名字描述的是样子（和 `red`、`amber` 一样），`black` 画成纸面会误导后来的人。改名是机械替换，TypeScript 会查出漏掉的。
  - 否决的做法：保留名字只换样式。
- **`--primary` 改指 `--action`**。shadcn 的 `primary` 的本意是主按钮；`src` 里除 `checkbox.tsx` 外没有别处用 `primary`，而复选框这次改掉。
- **只换边框的选中改用 `foreground`**（`border-plate` → `border-foreground`）。两者几乎同色，但 `plate` 以后只表示小标记的填充。
- **`Plate` 加 `data-plate={tone}`**，故事按它断言，不再按 class 名。先例是 `Lamp` 的 `data-lamp`、`SignalMark` 的 `data-signal-mark`。
- 被否决的颜色方向（已和用户讨论）：彩色强调色、`hand` 琥珀、只把 `--plate` 调浅、抬起的纸面加底线（C2）、仅墨框（C3）、柔和深牌。

### 数据变动

无。不改 HTTP 接口、推送和存储，`API_VERSION` 不动。新颜色不进 `lib/signal-scheme.ts` 的配色，也不进账号的外观设置。

### 逻辑变动

**`src/index.css`**

- `:root` 和 `:root[data-theme='dark']` 各加 `--pressed`、`--action`、`--action-ink`；`--primary: var(--action)`、`--primary-foreground: var(--action-ink)`。
- `@theme inline` 加 `--color-pressed`、`--color-action`、`--color-action-ink`。
- 加工具类：

  ```css
  @utility pressed-in {
    background-color: var(--pressed);
    color: var(--foreground);
    box-shadow: inset 0 0 0 1px var(--foreground), inset 0 3px 0 oklch(0 0 0 / 0.1);
  }
  ```

- `--plate` 上面的注释改成「小的刻字标记」。

**选中态**

- `ui/toggle.tsx`：`aria-pressed:` 和 `data-[state=on]:` 的 `bg-plate text-plate-ink` 换成 `pressed-in`；对应的 `hover:` 保持选中的样子（`aria-pressed:hover:bg-pressed aria-pressed:hover:text-foreground`，`data-[state=on]:` 同理）。
- `attention-filter.tsx` 的 `Segment`：`data-[state=on]:pressed-in data-[state=on]:hover:bg-pressed`；计数在选中时用 `text-foreground`。
- `app-header.tsx` 的外观条：`data-[state=checked]:pressed-in`。
- `Sidebar.tsx`（两处）、`prompt-fields.tsx`、`SubmissionSection.tsx`、`VersionRail.tsx`、`QuestionForm.tsx`：三元里的 `'bg-plate text-plate-ink'` 换成 `'pressed-in'`。`Sidebar.tsx` 窄列里没选中时的计数小黑牌不动。
- `panel.tsx` 的 `LatchButton`：打开时 `border-foreground bg-pressed text-foreground shadow-[inset_0_3px_0_oklch(0_0_0/0.14)]`（它自己有边框，不叠 `pressed-in` 的内圈）。
- `ui/checkbox.tsx`：`data-checked:border-foreground data-checked:bg-pressed data-checked:text-foreground data-checked:inset-ring data-checked:inset-ring-foreground`；去掉 `border-primary`、`dark:data-checked:bg-primary` 这几条。用 `inset-ring` 加粗，不改 `border` 宽度，免得勾的位置动。
- `QuestionParts.tsx` 的 `Mark`：多选选中 `border-foreground bg-pressed text-foreground inset-ring inset-ring-foreground`；单选选中的 `border-plate`、`inset-ring-plate`、里面的 `bg-plate` 换成 `foreground`。上面的注释一起改。
- `KeyBar.tsx`：Ctrl 一直是 `variant="secondary"`，按住时加 `aria-pressed:border-foreground aria-pressed:bg-pressed aria-pressed:shadow-[inset_0_3px_0_oklch(0_0_0/0.14)]`。
- `PresetCards.tsx`、`SwatchSheet.tsx`：`border-plate` → `border-foreground`。

**状态牌**

- `signals.tsx`：
  - `PlateTone` 改成 `'ink' | 'red' | 'amber' | 'faint' | 'empty' | 'unknown'`；
  - `ink: 'bg-card text-foreground ring-1 ring-inset ring-foreground/60'`；
  - `faint: 'bg-transparent font-semibold text-muted-foreground ring-1 ring-inset ring-input'`；
  - `Plate` 的默认 tone 改成 `ink`，根元素加 `data-plate={tone}`。
- `lib/workflow-state.ts`：`WorkflowState.tone` 的类型和取值改名。
- 「现状」里列出的所有 `black` / `white` 映射改名。`features/prompts/PromptRow.tsx` 的 `RowPlate` 的 `tone` 类型一起改。
- `DeviceQuota.tsx` 里「at the limit, the black plate」的注释改掉。

**主按钮**

- `ui/button.tsx` 的 `default`：`border-action bg-action text-action-ink`，hover 的 `color-mix` 里的 `--plate`、`--plate-ink` 换成 `--action`、`--action-ink`；两条内阴影不变。

**不动的**

- 所有序号和身份（见「现状」表最后一行）、额度条（`DeviceQuota.tsx`、`AgentList.tsx` 的 `bg-foreground`）。

**故事和测试**

- `src/storybook/segments.ts`：探针的 class 换成 `pressed-in`，注释里的「black plate」改掉；比较的仍是背景色和字色。
- `HomePage.stories.tsx`、`Sidebar.stories.tsx`：选中的分类段比 `--pressed`；「已达上限」断言 `data-plate="ink"`。
- `IssueColumn.stories.tsx`：To Merge 牌断言 `data-plate="ink"`。
- `panel.stories.tsx`：tone 名改掉；In Progress 的牌面等于 `--card`，Backlog 的牌面是透明。
- `AppearancePage.stories.tsx`：当前色板的边框色等于 `--foreground`。
- `test/workflow-state.test.ts`：`tone` 的期望值改名。
- 新增断言（放进已有的故事）：
  - `components/panel.stories.tsx`：`LatchButton` 打开时背景等于 `--pressed`；`Button` 的 `default` 背景等于 `--action`；六种牌各自的 `data-plate`；
  - 一个有勾选框的故事（`IssueFormPage`）：勾上后背景等于 `--pressed`；
  - 终端的故事（`features/herdr/terminal/herdr-terminal.stories.tsx`）：Ctrl 按住时背景等于 `--pressed`，不等于 `--action`。

**文档**

- `apps/web/DESIGN.md` 已在 2026-11-11 先改好（新 token、The Chosen Is Pressed Rule、The Black Is Rationed Rule、组件表）。「Colors」开头有一段说明文档先于代码，实现完成后删掉它。
- `kb/docs/web/devices-and-worktrees.md`「验收通过进 To Merge」里的「（黑牌）」删掉。
- `kb/docs/acceptance.md` 里的「小黑牌」指版本序号，仍然是黑的，不改。

### 实施步骤

三步各自能单独提交和截图。动手前看一眼 `git status`：要改的文件上如果有别的任务没提交的改动，等它提交后再动。`apps/web` 的 `.ts` / `.tsx` 用替换脚本改，不用 Edit（格式化钩子会重排整个文件）。

- [x] **主按钮**：`index.css` 加 `action` 两个 token 和 `primary` 别名，改 `button.tsx`，加 `panel.stories.tsx` 的断言。
- [x] **选中态**：`index.css` 加 `pressed` 和 `pressed-in`；改「逻辑变动 · 选中态」列出的文件；改 `segments.ts` 和四处故事断言；加开关、复选框、Ctrl 的断言。
- [x] **状态牌**：改 `signals.tsx`，tone 改名（`pnpm typecheck` 查漏），改故事和 `test/workflow-state.test.ts`。
- [x] **收尾**：在 `src` 里搜 `bg-plate`、`border-plate`、`inset-ring-plate`、`text-plate-ink`，剩下的应当只有「不动的」那几处；搜 `black plate`、`黑牌`、`白牌` 改掉过时的注释和文档；删掉 `DESIGN.md`「Colors」开头的那段说明。
- [x] **验证**：按下一节截图，`apps/web` 里跑一次 `pnpm test` 和 `pnpm typecheck`。（2026-11-11 按用户要求不跑全量 `pnpm test`，只跑了相关的故事、`workflow-state` 逻辑测试和 typecheck；提交 `baf697f2`、`457f221f`、`6cfca507`）

### 测试与验证

- 改的过程中只跑相关故事：`STORIES=panel pnpm test:stories`、`STORIES=HomePage pnpm test:stories` 等；逻辑测试 `pnpm test:logic test/workflow-state.test.ts`。
- 截图在 Storybook 里看（`https://storybook.vibench.localhost`），每个都看浅色和深色，存到 `tmp/2026-11-11-chosen-plates-buttons/`：
  - `页面/首页`：分类条、状态牌、「就绪」、账号菜单的外观条；
  - 项目页和看板：视图切换条、工作流牌；
  - Issue 表单：工作区条、Artifact 档位、复选框；
  - plan 审阅：版本条、状态牌、「执行 plan」同屏（对照稿「三者同框」）；
  - 提问卡：单选、多选、问题标签；
  - Agents 页和提示词页：开关、「编辑 / 预览」、已修改 / 默认；
  - 设备页：就绪、已登录、未登录、离线；
  - 外观页：明暗条、方案卡、色板、右侧样张；
  - Workbench：侧栏标签（宽和窄）、会话头的「当前」；
  - herdr 终端：Ctrl 按住。
- 和对照稿逐张比：<https://claude.ai/artifact/DgiNwn45vRcZ4KuAjJEFBD>（源文件在 `tmp/2026-11-11-chosen-plates-buttons/mockup/`）。
- 不需要对着真实的 claude 走查：没有改 Server 的会话逻辑、Dispatcher 和协议。

### 风险与待定

- **选中和「不生效」的牌靠得近时是否还分得清**：两者都是浅底加边。它们的大小、字距和所在位置不同（牌是 24px 高、字距 0.08em、不在条里），对照稿里没有混淆，实现后在首页和 plan 审阅上再看一次。
- **`pressed` 在搪瓷面上偏淡**：分类条直接放在面板上，底色只深了一档，区分主要靠墨边。实机上如果不够，先加深 `--pressed`（到 0.83 左右），不要去掉墨边。
- **纸面牌放在搪瓷面或桌面上**：牌是白的，会比在纸面上更跳。涉及会话头、侧栏卡片，截图时留意。
- **外观页的样张**（`features/appearance/Sample.tsx`）画的是真实部件，会跟着变，但它的故事有没有按颜色断言要在实现时查。
- **深色模式的主按钮**是浅色块，面积比序号大。对照稿里看过，实现后在 plan 审阅和 Issue 表单上确认不刺眼。
