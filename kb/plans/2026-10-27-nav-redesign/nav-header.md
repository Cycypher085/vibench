---
created: 2026-10-27
tags:
  - spec
  - web
  - navigation
  - theme
---

# 顶栏、面包屑、菜单和主题

[总 plan](index.md) 的第一期。顶栏的结构、面包屑的规则和各页的面包屑表、菜单的内容、主题的三种选择都写在总 plan 的「共用的规则」里，这里不重复。设计稿：[`nav-header-menu.html`](mockups/nav-header-menu.html)、[`nav-breadcrumbs.html`](mockups/nav-breadcrumbs.html)、[`nav-phone-menu.html`](mockups/nav-phone-menu.html)。

## PRD

### 背景

见总 plan。这一期把所有页面的顶栏换成新的样子，后面三期的页面都直接用它。

### 目标

- 所有页面（登录页除外）左上角同一个回首页按钮，面包屑说清当前位置。
- 导航收进顶栏右边的 Workbench、提示词和菜单；设备、主题、账号、退出登录都在菜单里。
- 主题可以手动选。

### 功能与交互

#### 顶栏

- 结构、宽度规则、面包屑表见总 plan。这一期首页还是项目列表（第二期才换），所以回首页按钮这一期打开的是项目列表；面包屑写「项目」。
- 顶栏不再有返回键。原来顶栏右边的状态牌（Issue 状态、草稿状态、设备就绪状态、plan 版本状态）移到页面正文的开头，说法和样式不变：
  - Issue 详情：正文开头本来就有「类别 / 状态」一行，状态牌去掉即可（第四期整页重做）。
  - 新建 / 修改草稿 / 设置：状态牌放在表单最上面。
  - 设备详情：就绪状态牌放在第一节的标题行右边。
  - Plan 审阅：版本号牌、plan 标题和状态牌放在顶栏下面那一条工具栏的第一行。
- 顶栏下面原有的东西不变：Plan 审阅的工具栏、推送断开时的提示条。

#### 面包屑

- 桌面上，上一级是链接，点了进入那一层；当前页不可点。审阅 plan 时 Issue 这一段可点（见总 plan）。
- 手机上深层页面只显示「‹ 〈上一级名称〉」，点它进入上一级（不是浏览器后退）；名称太长时截断。浏览器和系统的后退手势照常按历史后退。
- 手机上还没有自己头部的页面（一个项目的列表和看板、新建 Issue、修改草稿、设置、设备详情，以及第四期之前的 Issue 详情），当前页的标题显示成页面开头的一行（`TopBar` 的 `phoneTitle`，返工 r1、r2，决定 12、15）。
- 加载中和出错时的写法见总 plan。

#### 菜单

- 内容见总 plan。菜单按钮是用户名首字母的黑色小方块加向下箭头，手机上也一样（返工 r1 照设计稿改，原来写手机上只有小方块）。
- 「设备」一项右边写设备总数和在线数（「2 台 · 1 台在线」）；还没有设备时写「还没有设备」。设备列表读不到时不写数字。
- 外观：三段切换「自动 / 浅色 / 深色」，当前的那一段是按下的样子。点了立即生效，菜单不收起，让用户看到效果。
- 用户名一行不可点，下面写「已登录」。
- 退出登录：点了退出，回到登录页。退出中按钮写「退出中…」，不能再点；失败时菜单里在这一项下面显示错误，可以再点一次。
- 桌面：从按钮下方右对齐展开。点外面、按 Esc、选了一个跳转项都收起。
- 手机：从底部升起，下面盖一层半透明的黑色；选项 44px 高。菜单里有项目、提示词、设备三项。

#### Workbench 侧栏头部

- 从左到右：回首页、竖线、「Workbench」、菜单按钮、收起侧栏。菜单从按钮下方展开，内容见总 plan（多了项目、提示词两项）。
- 侧栏收起成窄条时：回首页、菜单（只有小方块）、展开侧栏，从上到下。窄条里的菜单向右展开。
- 原来的「提示词」图标和「去手机界面」图标去掉。窄于 768px 时 Workbench 页面上给手机用户的提示，按钮改成「回到首页」。

#### 主题

- 第一次打开是「自动」，跟随系统，系统切换时页面跟着切换。
- 选浅色或深色后，刷新、关掉再打开都保持；只记在这个浏览器里。
- 页面打开的第一帧就是选中的主题，不先闪一下另一种颜色。
- 浏览器地址栏（手机上的状态栏区域）的颜色跟着主题变。
- 浏览器不让存（无痕模式等）时，切换在这一次打开期间有效，刷新后回到自动，不报错。

### 不做的事

- 首页还是项目列表，项目列表的内容不变，只是顶栏的四个按钮去掉（第二期重做这一页）。
- 不改任何页面正文的布局，除了把状态牌从顶栏移进正文。
- 不做顶栏里的搜索。

### 验收标准

- 项目列表、一个项目（列表和看板）、新建 Issue、Issue 详情、修改草稿、设置、Plan 审阅、提示词、设备、一台设备、找不到页面，桌面上面包屑都与总 plan 的表一致；上一级可点，点了进入那一层。
- 同样这些页面在手机宽度下，深层页面显示「‹ 上一级」，点了进入上一级；顶层页面显示一段名称。
- 任何页面的顶栏都没有返回键和状态牌；原来的状态牌在正文里能看到。
- 1024px 以上顶栏右边有 Workbench、提示词、菜单；640–1023px 没有 Workbench；手机上只有菜单按钮（方块头像加向下箭头），提示词从菜单进（返工 r1，决定 11）。
- 手机上，一个项目的列表和看板、新建 Issue、修改草稿、设置、设备详情和第四期之前的 Issue 详情在页面开头有一行看得见的标题（返工 r1、r2，决定 12、15）。
- 菜单里有设备（带台数和在线数）、外观、用户名、退出登录；Workbench 侧栏的菜单另有项目、提示词。
- 在菜单里选深色，整个页面立即变深；刷新后仍是深色；地址栏颜色跟着变。选自动后跟随系统，系统切换时页面跟着切换。
- 无痕模式下切换主题不报错，刷新后回到自动。
- 菜单里退出登录后回到登录页；退出失败时显示错误，能再试。
- Workbench 侧栏头部是回首页、Workbench、菜单、收起；收起后的窄条是回首页、菜单、展开。

## Tech Design

### 现状

- **顶栏**是 `TopBar({ back?, title, right?, below?, wide? })`，在 `apps/web/src/components/panel.tsx`。有 `back` 时画一个「返回」按钮，调用 `useBack(back ?? '/')`；Workbench 按钮写死在里面，用 `hidden lg:inline-flex` 只在 1024px 以上显示；`right` 放在标题右边；`below` 挂在下面；最后是 `<StreamBanner/>`。顶栏是 sticky，偏移 `--claude-guard-height`。
- `useBack(fallback)`（同一个文件）有历史就 `navigate(-1)`，否则去 `fallback`；`hasTrail()` 看 `location.key === 'default'` 和 `state.noTrail`。`useInPlace()` 做不留历史的替换跳转。`useBack` 还被 `pages/use-issue-submission.ts` 用，`useInPlace` 被 `ReviewToolbar.tsx`、`VersionRail.tsx`、`PlanReviewPage.tsx` 用，这些不动。
- **各页的 `TopBar`**：

| 页面 | back | title | right |
|---|---|---|---|
| `pages/ProjectsPage.tsx` | — | 项目 | 设备、提示词两个 ghost 链接和退出登录按钮 |
| `pages/ProjectPage.tsx`、`pages/BoardPage.tsx` | `paths.projects()` | 项目名 | — |
| `pages/DevicesPage.tsx` | `paths.projects()` | 设备 | — |
| `pages/DevicePage.tsx` | `paths.devices()` | `<DeviceName>` | `<ReadinessPlate>` |
| `pages/PromptsPage.tsx` | `paths.projects()` | 提示词 | — |
| `pages/IssuePage.tsx`（正常、出错、加载中） | `paths.project(projectId)` / `paths.home()` | Issue 标题 / Issue | `<IssueStatusPlate>` |
| `pages/IssueFormPage.tsx`（新建、修改草稿、已结束、`StartedSettings`，以及出错、加载中） | `paths.project` / `paths.issue` / `paths.home()` | 新建 Issue / 修改草稿 / 修改 Issue / 设置 | 状态牌 |
| `pages/PlanReviewPage.tsx`（出错、加载中、未知）、`features/plan-review/PlanReview.tsx`（正常） | `paths.issue(issueId)` / `back` | Plan 审阅 / 标题 | 状态牌；`below` 是工具栏，`wide` |
| `pages/NotFoundPage.tsx` | `paths.home()` | 没有这个页面 | — |

- **Workbench** 没有 `TopBar`：`pages/WorkbenchPage.tsx` 自己放 `<StreamBanner/>`；窄于 768px 时 `PhoneHint` 链到 `paths.projects()`。侧栏头部在 `features/workbench/Sidebar.tsx`：`h1` Workbench 加三个 ghost 图标按钮（提示词、去手机界面、收起侧栏，最后一个只在传了 `onCollapse` 时有）；`SidebarStrip` 是收起后的窄条，有自己的展开按钮。
- **退出登录**只在 `ProjectsPage.tsx` 里，是一个 `useMutation`：`api.logout`，`stream.stop()`，`queryClient.cancelQueries()`，`navigate(paths.login(), { replace: true, flushSync: true })`，`queryClient.clear()`，再删掉 sessionStorage 里 `vibench:question-draft:` 开头的键。失败用 `ApiFault` 显示，进行中写「退出中…」。
- **当前用户**：`app/AppLayout.tsx` 里 `useQuery({ queryKey: queryKeys.me, queryFn: api.me, staleTime: Infinity })`，没有单独的 hook。`User` 是 `{ id, username }`。
- **设备列表**：`useDevices()`（`app/queries.ts`），键 `queryKeys.devices`。
- **主题**：
  - `src/index.css` 用 `@custom-variant dark (@media (prefers-color-scheme: dark));`；浅色变量在 `:root`（带 `color-scheme: light`），深色变量在 `@media (prefers-color-scheme: dark) { :root { … color-scheme: dark } }`。
  - `index.html` 有两个带 media 条件的 `theme-color`（`#dce8e3` 浅色、`#121a1e` 深色）。
  - `dark:` 工具类只用在 `panel.tsx`（灯的光晕）和 `ui/toggle.tsx`、`ui/checkbox.tsx`、`ui/dropdown-menu.tsx`。
  - 没有 JS 读配色。`.storybook/preview.tsx` 不处理主题，截图文档用 `ab set media dark` 模拟系统深色。
- **现成的组件**：`components/ui/dropdown-menu.tsx`（已按 DESIGN.md 改过样式，导出 `DropdownMenuRadioGroup`、`RadioItem`、`Separator`、`Label` 等，`IssueColumn` 的「⋯」菜单在用）、`components/ui/sheet.tsx`（底部升起的面板）、`components/ui/toggle-group.tsx`。
- **localStorage 的写法**参照 `lib/workbench-layout.ts`：`storage()` 在浏览器不给时返回 `undefined`，读写都包在 try/catch 里；Storybook 的 `beforeEach` 会清掉 `LAYOUT_KEY`。

### 方案

把 `TopBar` 改成只认面包屑：`TopBar({ crumbs, below?, wide? })`。它画回首页按钮、竖线、面包屑（桌面完整、手机只留上一级），右边是导航和 `AccountMenu`。菜单抽成独立组件，普通页面和 Workbench 侧栏各传一个变体。退出登录抽成 hook。主题新增一个纯函数模块（读写偏好、解析出实际主题）和一个 provider（把 `data-theme` 写到 `<html>`，自动模式下监听系统变化），CSS 改成只认 `data-theme`，`index.html` 里一段内联脚本保证第一帧就对。

关键决策：

- **手机的「‹ 上一级」进入上一级的路由，不走浏览器后退。** 按钮上写的是上一级的名字，后退到别处（比如从首页点进来的）会和字面不符。浏览器和系统的后退手势仍按历史走。被否决：沿用 `useBack` 的「有历史就后退」。
- **CSS 只看 `data-theme`，"自动"由 JS 解析成 light 或 dark 再写上去。** 这样 Tailwind 的 `dark:` 变体、CSS 变量、灯的光晕只有一个条件，不用写「媒体查询并且没有手动选浅色」这种组合。被否决：`@media` 和属性选择器并存——每处深色规则都要写两遍。
- **偏好存 localStorage，不进账号。** PRD 要求手机和电脑各选各的。
- **`TopBar` 去掉 `right`。** PRD 规定顶栏不再放状态牌；各页现在的 `right` 都只是状态牌（项目列表的按钮移进菜单），一并移进正文。
- **菜单用一个组件、两个变体**（`page` 和 `workbench`），手机上用 `Sheet` 从底部升起，桌面用 `DropdownMenu`。断点用现有的 `useMediaQuery`。

### 数据变动

- 新增 localStorage 键 `vibench.theme.v1`，值是 `'auto' | 'light' | 'dark'`；没有或不认识的值当作 `auto`。
- 不改服务端，不改 `packages/http`。

### 逻辑变动

**新增 `apps/web/src/lib/theme.ts`**（纯逻辑，可在 Node 里测）：

- `type ThemeChoice = 'auto' | 'light' | 'dark'`，`THEME_KEY = 'vibench.theme.v1'`。
- `readThemeChoice(storage?: Storage): ThemeChoice` 和 `saveThemeChoice(choice, storage?)`：浏览器不给存时读到 `auto`、写入静默失败（和 `workbench-layout.ts` 一样在这一层 try/catch，这是存储边界）。
- `resolveTheme(choice, systemDark: boolean): 'light' | 'dark'`。
- `THEME_COLOR = { light: '#dce8e3', dark: '#121a1e' }`。

**新增 `apps/web/src/app/theme.tsx`**：

- `ThemeProvider`：初始值来自 `readThemeChoice()`；把 `resolveTheme` 的结果写到 `document.documentElement.dataset.theme` 和 `<meta name="theme-color">`；选 `auto` 时用 `useMediaQuery('(prefers-color-scheme: dark)')` 跟随系统。
- `useTheme(): { choice, setChoice }`，`setChoice` 同时保存。
- 在 `app/router.tsx`（或 `main.tsx` 里包住 router 的地方）挂上 provider，登录页也受主题影响。

**`index.html`**：

- 两个带 media 的 `theme-color` 换成一个不带 media 的。
- `<head>` 里加一段内联脚本，在第一帧前读 `vibench.theme.v1`、解析、写 `data-theme` 和 `theme-color`。它和 `lib/theme.ts` 的逻辑重复了几行，脚本里注释指向 `lib/theme.ts`。

**`src/index.css`**：

- `@custom-variant dark` 改成 `(&:where([data-theme=dark], [data-theme=dark] *))`。
- 深色变量从 `@media (prefers-color-scheme: dark) { :root {…} }` 挪到 `:root[data-theme='dark'] {…}`，内容不变。
- 再查一遍 `index.css` 里其他 `prefers-color-scheme` 的地方，一并改掉。

**`.storybook/preview.tsx`**：

- 增加一个 `theme` 全局（`auto`、`light`、`dark`，默认 `auto`），装饰器里写 `data-theme`；`auto` 时按 `matchMedia` 解析，这样 `ab set media dark` 的截图做法照旧有效。
- `beforeEach` 清掉 `THEME_KEY`。

**新增 `apps/web/src/app/use-logout.ts`**：

- 把 `ProjectsPage.tsx` 里退出登录的 mutation 原样搬过来，返回 mutation 对象。

**新增 `apps/web/src/components/app-header.tsx`**（放 `TopBar` 用到的新部件；`TopBar` 本身留在 `panel.tsx`，因为 `Page`、`WIDE_PAGE` 和它在一起）：

- `type Crumb = { label: ReactNode; to?: string }`：最后一个是当前页；`to` 只在非最后一个，或审阅 plan 时的 Issue 段上有。
- `HomeButton({ current }: { current: boolean })`：房子图标，`aria-label="回到首页"`，链到 `paths.home()`；`current` 时画成按下的样子并带 `aria-current="page"`。
- `Breadcrumbs({ crumbs })`：
  - 桌面（`sm` 以上）是 `nav aria-label="位置"`，所有段 15px，上一级 600 浅色、当前页 700 深色；只有最后一段可以截断。
  - 手机：一段时显示这一段；多段时显示倒数第二段，做成 `‹ 名称` 的链接。
- `PageNav`：Workbench（`hidden lg:inline-flex`，ghost，图标 `PanelsTopLeft`）和提示词（ghost，图标 `ScrollText`；手机上没有，从菜单进，返工 r1）；当前路由是 `/prompts` 开头时画成按下的样子。
- `AccountMenu({ variant: 'page' | 'workbench', side?: 'bottom' | 'right' })`：
  - 菜单项：
    - `workbench` 变体和手机的菜单里有「项目」（数量来自 `useProjects()`）和「提示词」。
    - 「设备」：台数和在线数来自 `useDevices()`。
    - 外观：`toggle-group` 三段，接 `useTheme()`。
    - 用户名：读 `queryKeys.me` 的缓存。
    - 退出登录：用 `useLogout()`，失败时在这一项下面画 `ApiFault`。
  - 桌面用 `DropdownMenu`，手机（`useMediaQuery('(max-width: 639px)')`）用 `Sheet side="bottom"`。
  - 按钮的 `aria-label` 是「导航与账号」。

**`components/panel.tsx`**：

- `TopBar` 改成 `({ crumbs, below?, wide? })`：`HomeButton`、竖线、`Breadcrumbs`、弹性空白、`PageNav`、`AccountMenu variant="page"`，下面照旧是 `below` 和 `<StreamBanner/>`。
- 删掉 `back`、`title`、`right` 和写死的 Workbench 按钮。`HomeButton` 的 `current` 由 `useLocation().pathname === paths.home()` 决定。

**各页改用 `crumbs`**（名称按总 plan 的表；项目名要读 `useProject(projectId)`，没读到时写「…」）：

- `ProjectsPage`：`[{label:'项目'}]`，删掉 `right` 里的三个按钮和退出登录 mutation（搬去了 `use-logout.ts`）。
- `ProjectPage`、`BoardPage`：`项目 / 项目名`。
- `DevicesPage`：`设备`。`DevicePage`：`设备 / 设备名`，`<ReadinessPlate>` 移到第一节标题行右边。
- `PromptsPage`：`提示词`。
- `IssuePage`：`项目 / 项目名 / Issue 标题`，去掉状态牌（正文已有状态行）。出错和加载中用总 plan 里的占位写法。
- `IssueFormPage`：
  - 新建：`项目 / 项目名 / 新建 Issue`。
  - 修改草稿：`… / Issue 标题 / 修改`。
  - 已启动的设置：`… / Issue 标题 / 设置`。
  - 已结束的「修改 Issue」：`… / Issue 标题 / 修改`。
  - 状态牌移到表单最上面。
- `PlanReviewPage` 和 `PlanReview.tsx`：`项目 / 项目名 / Issue 标题`，Issue 段带 `to: paths.issue(issueId)`。原来 `title`、`plate` 放进 `below` 工具栏的第一行，工具栏原有的内容不变。
- `NotFoundPage`：`找不到页面`；正文里的「回到首页」链接保留。

**`features/workbench/Sidebar.tsx`**：

- 头部改成 `HomeButton`、竖线、标题「Workbench」（与面包屑同字号 15px 700）、`AccountMenu variant="workbench"`、收起按钮（有 `onCollapse` 时）。删掉提示词和去手机界面两个图标按钮。
- `SidebarStrip` 从上到下改成 `HomeButton`、`AccountMenu variant="workbench" side="right"`（按钮只有小方块）、展开按钮。
- `WorkbenchPage` 的 `PhoneHint` 链到 `paths.home()`，按钮文字改成「回到首页」。

**文档**：

- `apps/web/DESIGN.md`：重写 Navigation 一节（顶栏、面包屑、菜单、Workbench 侧栏头部），写入总 plan「共用的规则」的内容。所有「follows the system」的说法改成「跟随用户的选择，默认跟随系统」。Prompts 一节「reached from the projects page's top bar…」改成从顶栏的「提示词」进入。
- `apps/web/AGENTS.md`：第一段「跟随系统的浅色和深色」改为可在菜单里选。如有「首页是项目列表」的说法保持（第二期再改）。
- `kb/docs/storybook.md`：截图主题的做法补一句 `theme` 全局。

### 实施步骤

- [x] 写 `test/theme.test.ts`（偏好的读写与兜底、解析），再写 `lib/theme.ts`。
- [x] `index.css` 改成 `data-theme`，`index.html` 加内联脚本和单个 `theme-color`，`app/theme.tsx` 的 provider 和 hook 挂上；Storybook 加 `theme` 全局。在故事里切换三种主题，确认颜色、灯的光晕和 `dark:` 工具类都对。
- [x] 抽出 `use-logout.ts`，写 `components/app-header.tsx` 的 `HomeButton`、`Breadcrumbs`、`PageNav`、`AccountMenu`，各配故事。
- [x] 改 `TopBar` 的签名，逐页换成 `crumbs`，把状态牌移进正文；`pnpm typecheck` 能列出所有没改到的地方。
- [x] 改 Workbench 侧栏头部、窄条和 `PhoneHint`。
- [x] 更新受影响的故事和断言，跑 `apps/web` 的 `pnpm test`。
- [x] 更新 `DESIGN.md`、`apps/web/AGENTS.md`、`kb/docs/storybook.md`。
- [x] `dev` 组里在桌面和手机宽度下走一遍所有页面，截图归档。（nav-p1-accept：`私有归档·2026-10-28-nav-p1-accept.md`，截图在 `tmp/2026-10-28-nav-header/`）

### 测试与验证

逻辑测试（`apps/web/test/theme.test.ts`，先写）：

- 没存过、存了不认识的值、读取抛错，都得到 `auto`。
- 写入抛错时不抛出。
- `resolveTheme('auto', true)` 是 `dark`，`resolveTheme('light', true)` 是 `light`，`resolveTheme('dark', false)` 是 `dark`。

Storybook 故事（每个都写断言，`apps/web` 的 `pnpm test` 里跑）：

| 验收标准 | 故事与断言 |
|---|---|
| 面包屑与表一致、上一级可点 | `app-header.stories.tsx`：一段、三段、审阅 plan（Issue 段可点）、项目名加载中「…」；桌面视口断言每段的文字和链接目标；点上一级后路由变化 |
| 手机「‹ 上一级」 | 同一组故事在手机视口：只看到上一级的链接，文字是上一级名称，点了进入上一级路由 |
| 顶栏没有返回键和状态牌 | 各页现有故事里，原来找「返回」按钮和状态牌的断言改成：顶栏 `banner` 里找不到它们，正文里能找到状态牌（`IssuePage.stories`、`IssueFormPage.stories`、`DevicePage.stories`、`PlanReviewPage.stories`） |
| 宽度规则 | `app-header.stories.tsx`：桌面视口有 Workbench 和提示词，tablet 视口（820px）没有 Workbench，手机视口只有菜单按钮、没有提示词（返工 r1） |
| 手机上的页面标题（返工 r1、r2） | `IssuePage`、`IssueFormPage`（新建、修改、设置、已结束）、`DevicePage`、`ProjectPage`、`BoardPage` 的手机故事和 `app-header.stories.tsx` 的 `PhoneDeep`：页面唯一的 h1 不在顶栏里、看得见（`storybook/viewport.ts` 的 `expectPageTitle`）；桌面上它仍是面包屑的最后一段 |
| 菜单内容 | `AccountMenu` 故事：`page` 和 `workbench` 两个变体打开后的菜单项；设备「2 台 · 1 台在线」和「还没有设备」；手机视口是底部面板 |
| 切换主题 | 选深色后 `<html data-theme="dark">`、`theme-color` 是深色值、localStorage 存了 `dark`；选自动后按模拟的系统配色解析 |
| 退出登录 | 从 `ProjectsPage.stories.tsx` 搬到 `AccountMenu` 故事：成功后到登录页、`server.logoutCalls` 加一；`answers.logout` 挂起时写「退出中…」；失败时显示错误能再点 |
| Workbench 侧栏 | `Sidebar.stories.tsx`：头部是回首页、Workbench、菜单、收起；原来断言提示词链接的改成断言菜单里有提示词；窄条三个按钮。`AttentionAlerts.stories.tsx` 里断言「去手机界面」的两处删掉或改断言 `PhoneHint` 的「回到首页」 |

实机验收：在 `dev` 组，用桌面宽度和 390px 手机宽度走一遍总 plan 面包屑表里的每个页面，切三种主题各看一次，刷新确认主题保持、第一帧不闪；用无痕窗口切换一次主题确认不报错。截图归档到 `tmp/<日期>-nav-header/`。

### 风险与待定

- **`dark:` 变体的选择器改了以后，shadcn 组件里的 `dark:` 写法要全部生效。** 改完在 Storybook 里看一遍 toggle、checkbox、dropdown-menu 的深色。
- **内联脚本和 `lib/theme.ts` 有一份重复的解析逻辑。** 键名和取值改动时两边要一起改；脚本里写注释指过去。
- **手机「‹ 上一级」不走历史后退。** 从首页点进 Issue、再点「‹ vibench」会进入项目页，而不是回首页。这是按 PRD 有意的，第四期的手机 Issue 页底部和首页之间还有回首页按钮兜底。
