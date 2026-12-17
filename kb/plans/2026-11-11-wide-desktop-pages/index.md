---
created: 2026-11-11
tags:
  - web
  - layout
  - issue-list
  - devices
  - top-bar
---

# 桌面宽屏页面：Issue 列表两栏与筛选、四个窄页面改宽、顶栏铺满窗口

设计稿：[`mockups/issue-list.html`](mockups/issue-list.html)（第三版，浏览器直接打开，跟随系统浅色深色）。

## PRD

### 背景

最早的 PoC 把大多数页面做成了 42rem 宽、在桌面上居中的一栏，那时只考虑了手机。后来桌面上的主要界面（首页、Issue 页、Workbench）都改成了适合宽屏的布局，剩下几页还停在 PoC 的样子：

- **Issue 列表**（一个项目的列表视图）：在宽屏上挤在中间，没有搜索，也不能按工作流状态筛选。已经结束的 Issue 和进行中的混在一起，Done 一多，要找的 Issue 就埋在里面。
- **项目列表、提示词、Agents、设备**：同样是窄的一栏。设备页看不到额度，要回首页才能看到。
- **Home 按钮会移动**：顶栏里面那一层跟着页面宽度走，所以 Home 按钮离窗口左边的距离每页都不一样。在 dev 环境里实测（px）：

  | 窗口宽度 | 首页 | 窄页面 | Issue 页 | Workbench |
  |---|---|---|---|---|
  | 1440 | 140 | 396 | 12 | 8 |
  | 1920 | 380 | 636 | 12 | 8 |

  Home 是最常点的按钮，从 Issue 页回首页时，很容易注意到它跳了位置。

### 目标

- 桌面上，Issue 列表、项目列表、提示词、Agents、设备都用和首页一样的宽度。
- Issue 列表能按标题或编号搜索，能按工作流状态筛选，默认看不到已结束的 Issue。
- 默认情况下，Home 按钮在每一页都在窗口左上角同一个位置。另一种效果（顶栏跟着正文宽度走）可以在构建时切换，两种都试过之后再定默认值。

### 功能与交互

#### 1. 顶栏

- **默认铺满窗口**：除 Workbench 外，所有页面的顶栏都铺满整个窗口，Home 按钮在窗口左边 8px 处，和 Workbench 侧栏头部、侧栏收起后的竖条一致。面包屑紧跟在 Home 后面；Workbench、项目和菜单靠窗口右边。正文仍然居中，宽度不变。
- **跟正文**：构建时设了「跟正文」，顶栏里面那一层就和现在一样，跟着页面的宽度走。
- 界面上没有开关。切换方式只对开发者和部署者可见：dev 改了重启 Web，live 下次部署生效。两种都试过、定下默认之后，「跟正文」这条路径删掉。
- 窄于 640 像素的手机不受影响，顶栏本来就铺满。
- 铺满窗口时，顶栏一直够宽，三层以上的面包屑旁边，入口按钮也不再缩成只有图标。

#### 2. Issue 列表：布局

见设计稿第 1 节。

- **宽度**：和首页一样。1024 像素起分两栏：左边是列表，右边是 22.5rem 宽的搜索和筛选栏。窄于 1024 像素是一栏（见第 6 条）。
- **工具行**（在两栏上面，横跨整个宽度）：
  - 左边是「列表 / 看板」切换和 ⓘ，紧挨着的是 Issue 数。
  - Issue 数在有 Issue 被筛掉或被搜索挡住时写「显示 16 个，共 51 个 Issue」，否则写「共 51 个 Issue」。
  - 右边是「新建 Issue」，普通尺寸的主按钮，代替原来占满一行的大按钮。
- **删掉的东西**：
  - 原来页面顶部的项目信息块（路径、当前分支、主设备是否在线），手机上也删。
  - 列表上方原来那一行（「N 个 Issue」「只看 〈类别〉」「清除」）。
- **列表**是一张表：
  - 三列：Issue、工作流状态、动过。表头和首页「最近动过的 Issue」一样。
  - Issue 列：灯、`#N`、标题；第二行是现在的说明文字（「Agent 正在工作」「草稿，还没有启动」等），后面是 worktree 标记，没有描述的 Issue 再跟一块「无描述」。
  - 工作流状态列是现在的只读状态牌。
  - 动过列是最后一次变动的时间。
  - 点整行进入 Issue。

#### 3. 工作流状态筛选

见设计稿第 2 节。右栏的「工作流状态」是一张卡片，从上到下：

```
全部                 51
──────────────────────
常用                 16
   ⌗ Backlog          9
   ☐ To Do            2
   ■ In Progress      3
   ■ In Review        1
   ■ To Merge         1
──────────────────────
已结束               35
   ✓ Done            31
   ✕ Cancelled        4
```

- **三组和七项**：
  - 「全部」「常用」「已结束」是三组；七个工作流状态缩进在组下面，每项带它的方形色标。
  - 「常用」是前五项（Backlog、To Do、In Progress、In Review、To Merge）。「已结束」是 Done 和 Cancelled。「全部」是七项。
- **点一行就是只看它**：点一个状态，列表只显示这个状态。点一组，列表显示这一组的全部状态。
- **复选框用来多选**：
  - 复选框在每个状态缩进的空位里，平时看不见，只看到缩进。鼠标停在那一行上，或者用键盘把焦点移到那一行，复选框才出现。
  - 点复选框是把这一项加进来或去掉，其他已选的不变。
  - 组那一行没有复选框。
- **哪一行亮**：
  - 选择正好等于某一组时，那一组亮；正好只有一项时，那一项亮。亮的样子和分段切换里选中的一样，是按下去的样子。
  - 同一时刻最多亮一行：前五项再加上 Done 时，「常用」不亮，因为它的意思是「只看常用」。
  - 没有行亮时（选的是组合），已勾上的复选框一直显示，不用悬停也看得出选了哪些。
- **文字深浅**：没选上的状态文字变淡；组里有一项没选上，组名也变淡。
- **数量**：
  - 每一项右边是这个项目里处在这个状态的 Issue 数，组是它那几项相加。
  - 有搜索词时，所有数量都只算匹配的 Issue。这样隐藏的状态里有没有匹配，看数字就知道。
- **默认**：打开页面时是「常用」，即不显示 Done 和 Cancelled。
- **去掉最后一项**：用复选框去掉剩下的最后一项时，回到「常用」，不会出现一项都没选的情况。
- **生效**：桌面上点了马上生效。
- **从项目列表进来**：
  - 点项目列表里某个类别的数字，进来就是只看那个状态。
  - 点 Done 的数字，进来是「已结束」。已取消的 Issue 也归在 Done 类别里，这样显示的总数和点的数字一样。
- **键盘**：每一行和每个复选框都能用 Tab 走到。行上按回车等于点这一行，复选框上按空格是勾选或去掉。

#### 4. 搜索与排序

- **搜索框**在右栏最上面，提示文字「搜索标题，或 #编号」。
  - 输入标题片段，不分大小写，按标题匹配。
  - 只输入数字或 `#` 加数字时，按编号精确匹配。规则和选依赖时的搜索一样。
- **快捷键**：
  - 在页面上任何地方按 `/`（焦点不在输入框里时），焦点跳到搜索框。
  - 在搜索框里按 Esc，清空搜索词。
  - 有内容时框右边有一个清除按钮。
- **排序**在筛选卡片下面，是两段切换：
  - 「编号」：新的在前，和现在的顺序一样，是默认。
  - 「最近动过」：最后一次变动越晚越靠前。
- **地址**：搜索词、筛选、排序都写在页面地址里，默认值不写。后退、刷新、复制出去的链接打开的都是同一个结果。改这些不会让页面滚回顶部，也不会在浏览历史里多出一条记录。

#### 5. 空状态、加载和出错

- 项目还没有 Issue：仍是现在那句「还没有 Issue。新建一个，把要 Agent 做的事写进描述，可以先存为草稿，也可以直接启动。」
- 筛选后没有 Issue，列表处写清楚是什么挡住的，并给出解除的办法：
  - 被筛选挡住、隐藏的状态里有：「常用里没有 Issue，已结束的里有 35 个。」加上「看全部」。
  - 有搜索词、隐藏的状态里有匹配：「常用里没有匹配「herdr 终端」的 Issue，已结束的里有 2 个。」加上「看全部」「清空搜索」。
  - 有搜索词、哪里都没有匹配：「没有匹配「herdr 终端」的 Issue。」加上「清空搜索」。
  - 「常用」以外的选择，按亮着的那一行或「选中的状态」来称呼。
- 读取中：列表处是灰色的占位行，筛选卡片的数量先显示「…」。
- 读不到 Issue 或类别：和现在一样显示故障框。

#### 6. 手机（窄于 1024 像素）

见设计稿第 4 节。

- 一栏，从上到下：
  - 工具行：「列表 / 看板」、ⓘ、短一点的 Issue 数「显示 16，共 51」或「共 51」。
  - 占满一行的「新建 Issue」，和现在一样。
  - 搜索框和「筛选」按钮在同一行。
  - 列表。
- 列表的行和现在一样：两行，状态牌在右边，不用表格。
- **「筛选」按钮**写着亮着的那一行（常用、全部、已结束，或某个状态名）；是组合时写「N 种状态」。
- **底部弹层**：
  - 点「筛选」打开底部弹层，里面是同样的三组七项，复选框一直显示在缩进的位置。点名字是只看它，点复选框是多选。
  - 弹层下面是排序，最底下是「取消」和「看 N 个」。N 是按弹层里的选择会显示多少个。
  - 弹层里改了先不生效，点「看 N 个」才生效；点「取消」或关掉弹层就丢掉这次的改动。

#### 7. 看板页上面那一行

- 看板页的工具行（「列表 / 看板」、ⓘ、Issue 数、「新建 Issue」）也用和首页一样的宽度，在列表和看板之间切换时，这一行的东西不移动。
- 看板页的 Issue 数写「共 51 个 Issue」。
- 看板本身和那句拖动提示不变。

#### 8. 项目列表、提示词、Agents、设备

- 四页都只换成和首页一样的宽度，顶栏也一样。不增加任何元素，不改布局：
  - 项目列表还是那张表。
  - 提示词还是分组的列表加会话模板。
  - Agents 还是那张表单和保存栏。
  - 设备还是一台一行的列表。
- **设备页另外加额度**（这次需求本来就要的）：
  - 每台设备那一行，在现有的几行信息下面，加上和首页「设备与额度」卡片一样的额度：每个已登录的 Agent 一行名字（Claude · Max），每个时间窗口一根条加用量百分比。快到上限、已达上限、已过重置时间、离线时「最近一次已知」、没有数据，写法都和首页一样。
  - 额度块限制在大约 28rem 宽，免得条拉满整行。
  - 离线设备的「几点断开」已经写在这一行里，额度块里不再重复。

### 不做的事

- 账号页、设备详情、新建和修改 Issue 表单、通知落地页、404 页仍然是窄的一栏。顶栏铺满之后，它们窄着也不会让 Home 移动。
- 看板的列和卡片不改。
- 不加按 Agent、worktree、待你处理之类的其他筛选，不加按项目跨项目搜索。
- 筛选和搜索不跨页面记住，离开再进来回到默认（通过地址和后退回来的除外）。
- 界面上不放顶栏宽度的开关。
- 首页、Issue 页、Workbench 的布局不改。

### 验收标准

2026-11-11 验收通过，见 验收报告（私有归档 2026-11-11-wdp-accept.md）。dev 里造不出 In Progress、In Review 的 Issue（进 In Progress 会启动真实的 claude），这两项在 dev 里是在空状态下验的，有数据的情况由项目页故事和 `test/issue-list.test.ts` 守着。

和设计稿第 1 节的两处差别保留（用户 2026-11-11 定）：搜索框下面没有「按 / 聚焦；Esc 清空」那行提示，框里的 `/` 键帽代替；桌面列表行尾没有 `›`。

顶栏：

- [x] 不设构建变量时，在 1440 和 1920 宽的窗口里，首页、Issue 列表、设备页、Issue 页的 Home 按钮离窗口左边都是 8px，和 Workbench 一样。
- [x] 构建时设为「跟正文」，顶栏回到现在的行为：首页、Issue 列表、设备这些宽页面的 Home 对齐在一起，Issue 页是 12px。
- [x] 写了不认识的值，构建失败并说明能写哪几个值。

Issue 列表：

- [x] 桌面上 Issue 列表和首页一样宽，左边是表，右边是搜索、工作流状态、排序。页面上没有项目信息块，也没有列表上方那一行。
- [x] 打开时「常用」亮着，列表里没有 Done 和 Cancelled，工具行写「显示 X 个，共 Y 个 Issue」。
- [x] 点 In Progress：只剩 In Progress 的 Issue，它那一行亮，其余变淡。再点「常用」，回到前五项。
- [x] 鼠标停在 In Review 上，它的缩进里出现复选框。勾上之后列表是 In Progress 加 In Review，没有行亮，这两个复选框不悬停也显示。
- [x] 去掉剩下的最后一项，回到「常用」。
- [x] 点「全部」，七种状态都显示，「全部」亮，工具行写「共 Y 个 Issue」。
- [x] 在项目列表点某个项目 Done 列的数字，进来是「已结束」亮着，显示的个数等于那个数字。
- [x] 搜索标题片段或 `#12`，列表和每一行的数量都只算匹配的。按 `/` 能聚焦搜索框，Esc 清空。
- [x] 排序切到「最近动过」，最近变动的在最前面。
- [x] 改了筛选、搜索或排序后刷新页面，结果不变；再按后退，回到进这一页之前的页面。
- [x] 筛选后没有 Issue 时，列表处的说明和按钮符合第 5 条。
- [x] 手机上：搜索框和「筛选」按钮在列表上面，按钮写着当前的选择。弹层里改了不生效，点「看 N 个」才生效，N 和生效后的个数一样。
- [x] 看板页的工具行和列表页一样宽、位置一样，写着「共 Y 个 Issue」。

其他四页：

- [x] 项目列表、提示词、Agents、设备在桌面上和首页一样宽，内容和布局与改之前一样。
- [x] 设备页每台设备那一行都有额度，写法和首页的卡片一致；离线设备标着「最近一次已知」。

## Tech Design

### 现状

- **顶栏**：`apps/web/src/components/panel.tsx` 的 `TopBar({ crumbs, below, wide, full, phoneTitle })`。
  - 内层 `div` 的宽度按 `full ? 不限 : wide ? WIDE_PAGE : 'max-w-2xl'` 取，内边距 `px-2 sm:px-3`。
  - `PageNav compact={!full && !wide && crumbs.length >= 3}`。
  - `full` 只给 `IssuePage`、`IssueSessionPage`，同时决定吸顶时的 `top`。
  - `WIDE_PAGE = 'max-w-[74rem]'`，`Page` 是 `max-w-2xl px-4 pt-4 pb-16` 的 `<main>`。
  - Workbench 不用 `TopBar`，侧栏头部（`features/workbench/Sidebar.tsx`，`px-2`）和收起后的竖条（`w-14`，按钮居中）里的 Home 都在 x=8。
- **构建参数**：
  - `vite.config.ts` 用 `define` 注入 `__VIBENCH_WEB__`，内容来自 `build/web-build.ts` 的 `webBuildFrom(process.env, mode)`，只读进程环境。
  - 同一个文件里，本机构建另外用 `loadEnv` 读 `apps/web/.env`（进程环境优先），托管构建只读进程环境。
  - 页面经 `src/lib/web-build.ts` 的 `WEB_BUILD` 读，`__VIBENCH_WEB__` 没定义时（Storybook、vitest）取默认值。
  - live 在 live 工作区里跑 `pnpm --filter @vibench/web build`（`deploy/live.ts` 的 `build()`），本机构建，会读那个工作区的 `apps/web/.env`。
- **Issue 列表**：`src/pages/ProjectPage.tsx`。
  - 读 `useProject`、`useIssues`、`useCategories`、`useDevices`。
  - 页面顶部是项目信息块，下面是占满一行的「新建 Issue」。
  - `?category=<type>` 经 `lib/board.ts` 的 `categoryFilter` 只列那一类，上方是 `OnlyCategory`（「只看 …」「清除」）。
  - 行是 `IssueRow` → `components/issue-summary.tsx` 的 `IssueSummary(workflow)`：灯、`#N` 标题、说明·时间，右边是「无描述」和 `WorkflowStatePlate`。
  - 顺序是 Server 给的（`apps/server/src/domain/issues.ts`，`createdAt` 倒序，等于编号倒序）。
- **看板页**：`src/pages/BoardPage.tsx`，工具行在 `Page`（窄）里：`ProjectViewSwitch` 和「新建 Issue」，下面一句拖动提示；看板本身在 `Page` 外面，`lg` 起各列伸展。
- **视图切换**：`components/project-view-switch.tsx` 的 `ProjectViewSwitch({ projectId, view, categories })`，是 `ToggleGroup` 加 `EnumInfo`。
- **工作流状态**：`lib/workflow-state.ts` 的 `WorkflowType`（七种）、`workflowStateOf(issue, categories)`、`workflowStateByType`。色标是 `components/workflow-state.tsx` 的 `WorkflowMark({ type })`。
- **搜索规则**：`lib/issue-numbers.ts` 的 `matchesIssue(issue, query)`：纯数字或 `#数字` 按编号精确匹配，否则标题包含，不分大小写；空串匹配所有。
- **项目列表的数字链接**：`pages/ProjectsPage.tsx` 用 `paths.project(id, { category: type })`，六个类别类型。服务端把 cancelled 归到 done 类别（`apps/server/src/domain/categories.ts`）。
- **首页额度**：`features/home/DeviceQuota.tsx`。
  - `DevicesBlock` → `DeviceQuotaCard`，里面一个 grid 放各 Agent 的 `AgentQuota` 和 `WindowRow`；离线时 grid 末尾是「已过重置时间 · 几点断开」。
  - 判断都在 `lib/devices.ts` 的 `quotaView` 和 `lib/home.ts` 的 `agentLine`、`resetWhen`。
- **设备页**：`pages/DevicesPage.tsx` 的 `DeviceRow`，`Page` 里一张列表卡片。
- **其余三页**：`ProjectsPage`、`PromptsPage`、`AgentsPage` 都是 `TopBar`（不带 `wide`）加 `Page`。Agents 页的保存栏 `SaveBar` 在 `features/prompts/PromptEditor.tsx`。
- **故事**：`pages/ProjectPage.stories.tsx` 有三个故事（列表、看板、空项目），由 `test/stories.test.tsx` 跑。设备页、项目列表、提示词、Agents 不是核心页面，没有故事。

### 方案

1. **顶栏宽度用构建时的变量**。
   - `VIBENCH_TOP_BAR` 取 `full`（默认）或 `column`，由 `build/web-build.ts` 解析校验，`vite.config.ts` 以 `__VIBENCH_TOP_BAR__` 注入，页面经 `src/lib/feature-flags.ts` 读。
   - `TopBar` 在 `full` 下不限宽、`px-2`；在 `column` 下保持现在的逻辑。
   - 理由：用户要的是构建期的 flag，不是界面开关。读 `env`（本机含 `.env`）而不是只读进程环境，是为了 dev 和 live 都能写在 `.env` 里。
   - 否决：
     - 放进 `WebBuild`：那是构建身份，托管的 `build.json` 和测试都按它的形状核对，混进 UI 开关会牵动发布校验。
     - 用 `localStorage` 和菜单开关：用户明确不要。
2. **Issue 列表的规则全放在一个纯函数模块**（`src/lib/issue-list.ts`），组件只显示。
   - 按 `apps/web/AGENTS.md`「判断和说法放在 `src/lib/` 的纯函数里」。
   - 选择用「七种类型的集合」表示，亮哪一行、地址怎么写、按钮写什么都从集合算，不另存「当前是哪个预设」，免得两份状态不一致。
3. **筛选状态只放在地址里**（`useSearchParams`），每次改都 `replace` 加 `preventScrollReset`。
   - 刷新、复制链接都能还原。
   - 后退直接回上一页，不会一格一格倒退筛选。
   - 不回到页面顶部。
4. **隐藏的复选框用透明度，不用 `visibility`**。`visibility: hidden` 的元素拿不到焦点，键盘用户就用不了多选。透明度为 0 时仍能聚焦、能点；`group-hover`、`group-focus-within` 和 `@media (hover: none)` 时不透明。
5. **设备页的额度复用首页的组件**。把 `AgentQuota`、`WindowRow` 和它们共用的 grid 从 `features/home/DeviceQuota.tsx` 移到 `features/devices/QuotaBars.tsx`，首页的卡片和设备页的行都用它，写法自然一致。
6. **其余三页只换容器**。给 `Page` 加 `wide` 参数，`TopBar` 传 `wide`，内容组件不动。

### 数据变动

- 无服务端、接口、数据库改动，不加 `API_VERSION`，不改 `packages/http`。
- 新的构建变量 `VIBENCH_TOP_BAR`：本机构建读进程环境和 `apps/web/.env`，托管构建只读进程环境；不设等于 `full`。写进 `apps/web/.env.example` 的说明。
- 页面地址的查询参数，在 `/projects/:projectId` 上：
  - `state`：不写时是「常用」。
    - `all` 是全部。
    - `ended` 是 Done 加 Cancelled。
    - 单个类型（`in_progress`）是只看它。
    - 组合是用逗号连起来的类型，按固定顺序写（`in_progress,in_review`）。
    - 正好等于常用时不写。
    - 不认识的类型丢掉；丢完为空时当作常用。
  - `q`：搜索词，原样保存，空时不写。
  - `sort`：`updated` 是最近动过；编号是默认，不写。
  - 兼容旧链接 `category=<type>`：`done` 当作 `ended`，其余五个类型当作只看它；同时有 `state` 时以 `state` 为准。
- `paths.project(projectId, filter?)` 的 `filter` 从 `{ category }` 改成 `{ state }`，`ProjectsPage` 的数字链接改为 `state`：类别类型是 `done` 时传 `ended`，其余传类型本身。

### 逻辑变动

**构建与 flag**

- `apps/web/build/web-build.ts`：新增 `topBarFrom(env: Env): TopBarMode`（`'full' | 'column'`）。值缺省返回 `full`，不认识的值抛错，错误里写明可选值。
- `apps/web/vite.config.ts`：`define` 加 `__VIBENCH_TOP_BAR__: JSON.stringify(topBarFrom(env))`，`env` 是同一函数里已有的那个（本机含 `.env`）。
- `apps/web/src/lib/feature-flags.ts`（新）：
  - `declare const __VIBENCH_TOP_BAR__`。
  - `export const TOP_BAR: TopBarMode`：未定义时为 `full`，Storybook 和 vitest 就是默认值。
  - 文件头注释写明：这是试用期的 flag，定下默认后删掉。
- `apps/web/.env.example`：加 `VIBENCH_TOP_BAR=` 和一行说明。

**顶栏与页面容器**（`src/components/panel.tsx`）

- `TopBar`：内层 `div` 的类按下面的纯函数取。
  - `TOP_BAR === 'full'` 时，内层不限宽、`px-2`，`PageNav` 的 `compact` 恒为 `false`。
  - `column` 时保持现在的三种宽度、`px-2 sm:px-3` 和 `compact` 规则。
  - `full` 参数仍决定吸顶的 `top`，不变。
  - 把宽度和内边距的选择写成纯函数 `topBarFrame({ mode, full, wide })`，放在 `src/lib/top-bar.ts`，返回类名片段和 `compact`，便于测试。
- `Page`：加 `wide?: boolean`，为真时用 `WIDE_PAGE` 代替 `max-w-2xl`，其余类名不变。

**Issue 列表的规则**：`src/lib/issue-list.ts`（新，配 `test/issue-list.test.ts`）

- 常量：
  - `COMMON`：前五种类型。
  - `ENDED`：done、cancelled。
  - `ALL`：七种，顺序同 `workflowOptions` 的默认顺序加 cancelled。
  - `GROUPS`：全部、常用、已结束三组，各带名字和成员。
- 类型：`Selection = ReadonlySet<WorkflowType>`；`Lit = 'all' | 'common' | 'ended' | WorkflowType | null`；`Sort = 'number' | 'updated'`。
- 地址：
  - `readListParams(search: URLSearchParams): { selection, query, sort }`，含 `category` 兼容和不认识的值的处理。
  - `writeListParams(current: URLSearchParams, next): URLSearchParams`：默认值删掉对应的键，同时删掉旧的 `category`。
- 选择：
  - `litOf(selection): Lit`：正好等于一组时是那一组，只有一项时是那一项，否则 `null`。
  - `only(type)`、`group(name)`。
  - `toggle(selection, type)`：去掉最后一项时返回 `COMMON`。
- 统计：
  - `stateOf(issue, categories)`：直接用 `workflowStateOf(...).type`。
  - `countStates(issues, categories, query): Record<WorkflowType, number>`：只算 `matchesIssue` 通过的。
  - `groupCount(counts, group)`。
- 结果：`listIssues(issues, categories, { selection, query, sort })` 先按搜索、再按选择过滤，再排序：`number` 按 `number` 倒序；`updated` 按 `updatedAt` 倒序，相同时按编号倒序。
- 说法：
  - `countLine(shown, total, { short })`：「显示 16 个，共 51 个 Issue」或「共 51 个 Issue」；手机「显示 16，共 51」或「共 51」。
  - `filterLabel(selection)`：常用、全部、已结束、状态名，或「N 种状态」。状态名用 `workflowStateByType(type).name`；类别改了名的不在这里体现，和看板列名的规则不同，在测试里写明。
  - `emptyLine({ query, selection, hiddenMatches })`：返回说明文字和要给的动作（看全部、清空搜索），对应 PRD 第 5 条的三种情况。

**Issue 列表的组件**：`src/features/issue-list/`（新目录）

- `IssueTable.tsx`：桌面的表。
  - 表头：Issue、工作流状态、动过。列宽参照首页 `RecentIssues` 的 grid，去掉项目列。
  - 每行是整行 `Link` 到 `paths.issue(issue.id)`。
  - 行内用现有的部件拼：`Lamp`（`issueLamp(issue, indicationOf(issue), useCategoryOf())`）、`IssueNumber`、标题、`indicationOf(issue).text`、`WorktreeBadge`、`NoDescriptionPlate`、`WorkflowStatePlate`、`formatWhen(issue.updatedAt)`。
  - 不改 `IssueSummary`，看板和手机的行还用它。
- `StateFilter.tsx`：右栏的卡片，同一个组件也给手机弹层用（`variant: 'side' | 'sheet'`）。
  - 每一行：
    - 组那一行是 `button`（`aria-pressed` 跟着 `litOf`），点了 `group(name)`。
    - 状态那一行是一个 `button`（点了 `only(type)`），缩进位置是 `Checkbox`（`components/ui/checkbox.tsx`，`aria-label` 为「多选 〈状态名〉」），`onCheckedChange` 调 `toggle`。
    - 复选框的显隐：`side` 时 `opacity-0`，`group-hover`、`group-focus-within`、`[@media(hover:none)]` 时 `opacity-100`；`litOf` 为 `null` 且已勾上时常显。`sheet` 时一直显示。
  - 亮的那一行用 `pressed-in`，不另写颜色。
  - 没选上的文字用 `text-muted-foreground`。
  - 色标用 `WorkflowMark`。
- `IssueSearch.tsx`：搜索框（`components/ui/input.tsx`）。
  - 左边放大镜，右边在有内容时显示清除按钮，没内容时显示 `/` 键帽。
  - 在 `document` 上监听 `/`：焦点在 `input`、`textarea`、`select`、`[contenteditable]` 里，或按着修饰键时不处理。
  - Esc 清空。
  - 输入时调 `onChange`，由页面写进地址。
- `FilterSheet.tsx`：手机的「筛选」按钮和底部弹层（`components/ui/sheet.tsx`）。
  - 打开时把当前选择和排序复制成草稿，`StateFilter variant="sheet"` 改草稿。
  - 底部「取消」和「看 N 个」，N 由 `listIssues` 按草稿算。
  - 弹层焦点规则照 `apps/web/AGENTS.md`「弹层打开时焦点在弹层本身」。

**页面**

- `src/pages/ProjectPage.tsx`：
  - 删掉项目信息块、`useDevices`、大按钮所在的那一段、`OnlyCategory`、`ofType`。
  - 读 `readListParams`，算 `counts`、`shown`。
  - 1024 起（`useMediaQuery(SESSION_BESIDE)`）：`main` 用 `WIDE_PAGE`；工具行 `ProjectViewSwitch` 带上 `summary`，右边放普通尺寸的「新建 Issue」；下面两栏 `lg:grid-cols-[minmax(0,1fr)_22.5rem]`，左边是 `IssueTable`，右边依次是 `IssueSearch`、`StateFilter`、排序 `ToggleGroup`。
  - 窄于 1024：工具行（短的数量）、占满一行的「新建 Issue」、搜索加 `FilterSheet` 一行、`IssueSummary` 的行列表。
  - 写地址统一用 `setSearch(next, { replace: true, preventScrollReset: true })`。
- `src/components/project-view-switch.tsx`：加可选的 `summary?: ReactNode`，放在 `EnumInfo` 后面。
- `src/pages/BoardPage.tsx`：
  - 工具行所在的 `Page` 改为 `Page wide`，`TopBar` 传 `wide`。
  - `ProjectViewSwitch` 带上 `countLine(total, total)`（「共 51 个 Issue」），窄屏用短的。
  - 放不下时允许换行（`flex-wrap`）。
  - 看板本体不动。
- `src/app/paths.ts`：`project(projectId, filter?: { state?: string })`，注释跟着改。
- `src/pages/ProjectsPage.tsx`：数字链接改用 `state`（`done` → `ended`）。其余照第 8 条只加宽：`TopBar` 传 `wide`，`Page wide`。
- `src/pages/PromptsPage.tsx`、`src/pages/AgentsPage.tsx`：`TopBar` 传 `wide`，`Page wide`。看一眼 `SaveBar` 在宽容器里是否仍和容器同宽、贴底；不同宽就让它跟随容器，不改它的内容。
- `src/pages/DevicesPage.tsx`：`TopBar` 传 `wide`，`Page wide`。`DeviceRow` 在 Dispatcher 那一行之后放 `<QuotaBars device={device} now={now} />`，外面包一层 `max-w-[28rem]`；页面里调 `useNow()`。
- `src/features/devices/QuotaBars.tsx`（新）：
  - 从 `features/home/DeviceQuota.tsx` 移来 `AgentQuota`、`WindowRow` 和 grid（`grid-cols-[max-content_minmax(0,1fr)_2.5rem]`）。
  - 导出 `QuotaBars({ device, now, children? })`：`children` 接在 grid 末尾，首页的离线那一行由它放进去。
  - 没有已登录的 Agent 时返回 `null`。
- `src/features/home/DeviceQuota.tsx`：`DeviceQuotaCard` 改用 `QuotaBars`，外观不变（首页故事守着）。
- `src/lib/board.ts`：`categoryFilter` 只给 `ProjectPage` 用，改完若没有别的引用就删掉，连同 `test/board.test.ts` 里对应的用例。

**文档**（和代码同一个提交）

- `kb/docs/web/home-and-projects.md`：
  - 「页面之间怎么走」的顶栏一条，写默认铺满窗口、`VIBENCH_TOP_BAR=column` 跟正文。
  - 新增「项目内的 Issue 列表」一节：布局、三组七项的规则、数量、搜索、排序、地址、空状态、手机弹层。
  - 「项目列表」里「每个数字链到……上方写只看〈类别名〉和清除」改为新的进入方式。
- `kb/docs/web/devices-and-worktrees.md`「设备页」：每台设备显示额度，写法同首页。
- `apps/web/DESIGN.md`：
  - Layout 一段里，用 `WIDE_PAGE` 的页面列表更新。
  - 写明顶栏默认铺满窗口。
  - Components 表加 `StateFilter`（一句：三组七项，点行只看、缩进里的复选框多选）。
- `apps/web/AGENTS.md`：第一行的「桌面居中」补一句宽页面；「启动」一节提 `VIBENCH_TOP_BAR`。
- `kb/docs/glossary.md`：在工作流状态那里加一句，「常用」「已结束」是 Issue 列表筛选的两组，分别对应哪些类型。
- `kb/docs/storybook.md`：项目页的故事列表跟着第 7 步改。

### 实施步骤

- [x] 1. **顶栏 flag**：先写测试，`test/web-build.test.ts` 加 `topBarFrom` 的用例，新建 `test/top-bar.test.ts` 测 `topBarFrame`。再实现 `topBarFrom`、`vite.config.ts` 的 `define`、`lib/feature-flags.ts`、`lib/top-bar.ts`、`TopBar` 和 `.env.example`。
- [x] 2. **页面容器**：`Page` 加 `wide`；`ProjectsPage`、`PromptsPage`、`AgentsPage`、`DevicesPage` 改宽，`TopBar` 传 `wide`；核对 `SaveBar`。
- [x] 3. **设备额度**：抽出 `QuotaBars`，首页改用它（首页故事截图不变），设备页加上。
- [x] 4. **Issue 列表的规则**：先写 `test/issue-list.test.ts`（见测试一节），再实现 `src/lib/issue-list.ts`。
- [x] 5. **桌面的 Issue 列表**：`IssueTable`、`StateFilter`、`IssueSearch`、`ProjectViewSwitch` 的 `summary`、`ProjectPage` 两栏、`paths.project` 和 `ProjectsPage` 的链接、`BoardPage` 的工具行。删掉 `OnlyCategory`、`ofType`、`categoryFilter`。
- [x] 6. **手机**：`FilterSheet` 和 `ProjectPage` 的一栏布局。
- [x] 7. **故事**：`ProjectPage.stories.tsx` 在现有三个之外加三个：
  - 「列表：只看 In Progress」：`?state=in_progress`，查那一行 `aria-pressed`，列表只剩它。
  - 「列表：搜索没有匹配」：`?q=…`，查空状态那句话。
  - 「列表：从 Done 的数字进来」：`?category=done`，查「已结束」亮。
  - 现有「列表」故事加查：默认「常用」亮、没有 Done 的行、工具行的数量。
  - 跑 `STORIES=ProjectPage pnpm test:stories`。
- [x] 8. **文档**：按「逻辑变动」的文档一节改。
- [x] 9. **收尾**：根目录 `pnpm test`、`pnpm typecheck`、`pnpm test:stories`；按「测试与验证」截图；提交。

### 测试与验证

单元测试（先写）：

| 验收标准 | 测试 |
|---|---|
| 构建变量三种情况 | `test/web-build.test.ts`：`topBarFrom({})` 是 `full`；`{ VIBENCH_TOP_BAR: 'column' }` 是 `column`；`'wide'` 抛错，错误里有 `full` 和 `column` |
| 铺满时 Home 在 8px、三层面包屑不缩 | `test/top-bar.test.ts`：`full` 下不论 `wide`、`full` 参数都不带 `max-w`，内边距是 `px-2`，`compact` 为假；`column` 下和现在三种宽度、`compact` 规则一致 |
| 默认常用、不含已结束 | `readListParams(new URLSearchParams())` 的选择等于 `COMMON`；`listIssues` 不含 done、cancelled |
| 点一项只看它，再点常用回来 | `only('in_progress')` → `litOf` 为 `in_progress`；`group('common')` → `litOf` 为 `common` |
| 组合时没有亮的行；最后一项去掉回到常用 | `toggle(only(a), b)` → `litOf` 为 `null`；`toggle(only(a), a)` → `COMMON` |
| 常用加一项不亮 | `COMMON` 加 `done` → `litOf` 为 `null` |
| 从 Done 的数字进来 | `?category=done` → `ended`；`?category=in_review` → 只看它；`?state=all&category=done` 以 `state` 为准；`?state=bogus` → 常用 |
| 地址往返 | `writeListParams` 对常用、空搜索、编号排序删掉键，并删掉 `category`；组合按固定顺序写；对每种选择读回来相等 |
| 搜索和数量 | `countStates` 有搜索词时只算匹配的，`#12` 精确匹配，标题不分大小写 |
| 排序 | `updated` 按 `updatedAt` 倒序，相同按编号倒序；默认按编号倒序 |
| 工具行的数量 | `countLine` 四种写法 |
| 筛选按钮的字 | `filterLabel` 对三组、单项、组合 |
| 空状态的说法 | `emptyLine` 的三种情况，含给出的动作 |

故事（Chromium）：第 7 步的六个故事。复选框悬停出现、手机弹层「看 N 个」不单独写浏览器测试，靠下面的截图看。

截图验收，在 dev 组里做，截图存到 `tmp/2026-11-11-wide-desktop-pages/`：

- **顶栏**：
  - 1440 和 1920 宽的窗口里，首页、Issue 列表、设备、Issue 页、Workbench 各一张，量 Home 按钮的 x，应该都是 8。
  - 在 `apps/web/.env` 写 `VIBENCH_TOP_BAR=column`，重启 `web`（`process-compose process restart web`），再截首页和 Issue 页，确认回到旧行为。测完删掉这一行，再重启一次。
- **Issue 列表**：
  - 1440 宽：默认、悬停一行时出现复选框、只看 In Progress、组合、全部、搜索、空状态，浅色和深色各看一遍。
  - 390 宽：列表和弹层。
  - 对照设计稿第 1–4 节。
- **其他页面**：
  - 看板页切换前后，工具行不移动。
  - 项目列表、提示词、Agents、设备在 1440 宽下各一张，确认只变了宽度；设备页的额度和首页卡片写法一致。

不涉及会话逻辑、Dispatcher 或协议，不需要按 `kb/docs/acceptance-steps.md` 对着真实的 claude 走查。

### 风险与待定

- **别人没提交的改动**：写这份 plan 时，工作区里有别的任务没提交的改动，碰到 `apps/web/src/lib/workflow-state.ts`、`apps/web/DESIGN.md`、`kb/docs/web/home-and-projects.md`、`kb/docs/web/devices-and-worktrees.md`。开工前先 `git status` 看这几处是否已经提交，没提交就等，或者和用户确认顺序。提交时只带自己的路径（`git commit -- <paths>`）。
- **`.env` 能不能改 define**：`vite.config.ts` 的 `env` 在 dev 下由 `loadEnv` 读，改了 `.env` 要重启 Vite 才生效。这是预期的，写进 `.env.example` 的说明。
- **托管 Web 不跟本机的 `.env`**：托管构建只读进程环境，发布时不传就是 `full`。要在托管页面上试 `column`，发布时显式传变量。这次不改发布脚本。
- **组改了名**：类别可以改名，筛选里的状态名用的是默认名（`workflowStateByType`），和列表里状态牌上的项目类别名可能不同。要不要改用项目的类别名，实现时看一眼；用类别名的话，`StateFilter` 要拿 `categories`，测试跟着改。
- **复选框的触屏**：1024 宽以上的触屏设备（横放的 iPad）没有悬停，所以 `@media (hover: none)` 时复选框常显。实现后在 Safari 的响应式模式里看一眼。
- **`categoryFilter` 的其他引用**：删之前 `grep` 一遍，看板若用到就保留。
