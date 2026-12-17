---
created: 2026-11-19
tags:
  - web
  - top-bar
  - new-issue
  - quick-issue
  - mobile
  - api
---

# 顶栏常驻 ＋、⌂ 挪到右边，新建 Issue 的表单统一带项目下拉框

Issue #91「首页按钮右置和新的快捷入口」。设计稿（方案二修订版）：[mockups/design-b2-dropdown.html](mockups/design-b2-dropdown.html)。设计阶段的三个方案（菜单里新建、顶栏常驻 ＋、首页新建条）在 `tmp/2026-11-18-home-button-quick-issue/`，不进版本库；用户选了方案二，并提了三点修改，修订版已经按这三点改好。

## PRD

### 背景

- 手机上回首页的 ⌂ 在左上角，单手握持时拇指够不着。
- 给某个项目建 Issue 是最常做的操作，但快捷的 ＋ 只出现在项目相关的页面（项目页、Issue 页等）。在首页要建，得先进项目页、找到项目、再点 ＋。
- 用户从三个方案里选了「顶栏常驻 ＋」，并要求：
  1. 新建 Issue 的表单保持一致：不管在项目里点 ＋ 还是在首页点，都有项目选择；
  2. 项目选择用下拉框，不用左右滑的一排按钮；
  3. 下拉列表按最近新建过 Issue 的顺序排，越近越靠前。

### 目标

手机上 ⌂ 在右数第二，拇指够得着；任何一页点一下 ＋ 就能开始写新 Issue。建在哪个项目，都在同一个表单里用下拉框选，列表按最近新建 Issue 排序。桌面的顶栏跟着重新分工：左边说在哪，右边是新建和去处。

### 功能与交互

#### 1. 手机顶栏（640 像素以下）

- 右边从外往里：菜单、⌂、＋，每一页的位置都一样。⌂ 在首页时是按下去的样子，和现在一样。
- 左边：首页写「首页」，深层页面是「‹ 上一级」，和现在一样。⌂ 前面那条分隔线去掉。
- ＋ 在每一页都有，登录页、Workbench 和新建 Issue 页本身除外。首页、项目列表、设备、提示词、Agents、外观、账号、草稿的修改页都有。
- 页面还在加载时，占位的顶栏也是这样排，加载前后按钮位置不变。

#### 2. 桌面顶栏（640 像素起）

- 左边只有面包屑，从窗口左边开始。项目名后面的小 ＋ 去掉，新建只剩右边这一个入口。
- 右边依次是：「＋ 新建 Issue」按钮、分隔线、「首页」、「Workbench」（1024 像素起，和现在一样）、「项目」、菜单。在首页时「首页」按下去，在项目列表时「项目」按下去。
- 面包屑层级多、去处要收成图标时（现在的规则），「新建 Issue」也只留 ＋，「首页」也只留 ⌂。
- Workbench 侧栏的头部：「Workbench」在左，⌂、菜单、收起按钮在右。收起后的竖条不变。项目组标题上的 ＋ 照旧。

#### 3. 点 ＋ 之后

- 和现在一样：1024 像素以下从底部升起速记面板，键盘弹出，光标在标题里；1024 像素起打开钉住窗口，光标在标题里。
- 面板和窗口的标题那一行是「新建 Issue」，右边是「项目 [shop-api ▾]」：前面一个「项目」二字，后面是下拉框。新建 Issue 页也放在这个位置（见第 6 条），三处的项目选择都在标题那一行的右边，表单的字段都从「标题」开始。
- 默认项目：
  - 面包屑里有项目的页面（项目的列表和看板、Issue、会话、plan 审阅、草稿修改页），默认是那个项目。
  - 其他页面，手机上先看有没有写了没存的速记：有就接着最近改过的那一份，顶上照旧显示「接着上次没存的」和「清空」；没有就选下拉列表的第一个，也就是最近新建过 Issue 的项目。
  - 桌面窗口不去接没存的那份，它们都在右边的窄条上看得见，直接选列表第一个。项目里已有一份什么都没写的新建项时复用它，和现在一样。
  - Workbench 侧栏项目组的 ＋、项目页的「新建 Issue」按钮：默认是那个项目。
- 只有一个项目时，标题那一行照样写着项目名，但不是下拉框，点不开。
- 一个项目都没有时，＋ 去项目列表页，在那里添加项目。
- 项目列表还没读到、页面上也没有项目时，＋ 暂时点不了，读到就能点。

#### 4. 项目下拉框

- 点开是一份竖着的列表，顶上一行小字「按最近新建 Issue 排序」。
- 排序按每个项目最近一次新建 Issue 的时间，越近越靠前。网页上、命令行里建的都算，Agent 经命令行建的也算。
- 每一行左边是项目名，右边是最近一次新建 Issue 的时间。一小时内写「12 分钟前」，今天写「10:58」，更早写「昨天」「11月12日」，和首页项目栏的写法一样。
- 还没建过 Issue 的项目排在最后，上面一行小字「还没建过 Issue」，新添加的项目在前。
- 选中的那一行是按下去的样子，前面打勾。打开列表时，选中的那一行一定在看得见的地方。
- 在项目里打开时，那个项目带「当前」。它只是被标出来，不挪到第一行，顺序始终只看新建时间。
- 哪个项目里有一份写了没存的新建项（不算正在写的这一份），名字后面写「有没存的」。
- 项目多了，列表只露出五六行，其余在列表里上下滚，底边淡出提示还有。
- 手机上，打开列表和选项目都不会收起键盘，选完光标回到原来的位置。点列表外面或再点一下框，列表就收起。
- 桌面上也能只用键盘：Tab 到框，方向键选，Enter 确认，Esc 收起。
- 列表每次打开都按当时的数据排序。刚建完一个 Issue，再打开时那个项目就在第一行。

#### 5. 换项目

- 写好的标题、描述和附件跟着走。
- 设备和依赖是各个项目自己的，换项目后回到新项目的默认：主设备，不依赖别的 Issue。其余设置不变，包括初始会话、工作区和 Agent。
- 速记面板最下面那行跟着显示新项目的设备名。
- 换到一个有没存新建项的项目时：
  - 面板里还什么都没写，就直接接着那一份，显示「接着上次没存的」；
  - 已经写了，就带着现在写的内容过去，那一份先留着，等这一份存了或清空后，下次点 ＋ 再接着它。
- 桌面窗口里换项目，右边窄条上这一份显示的项目名跟着换。
- 存为草稿之后，「已存为草稿」里写的是换过之后的项目，草稿也建在那个项目里。

#### 6. 新建 Issue 页和草稿的修改页

- 下拉框旁边的文字一律是「项目」。设计稿（mockups/design-b2-dropdown.html）里写的「建在」以这里为准，不再改图。
- 新建 Issue 页的项目和速记面板、钉住窗口放在同一个位置：标题那一行的右边，前面写「项目」，用的是同一个下拉框。
  - 手机上，页面标题是正文第一行「新建 Issue」，项目在这一行的右边。
  - 桌面上，页面标题是顶栏面包屑的最后一段，项目在表单最上面那一行的右边，挨着「钉住」，也就是标题的右下方。
  - 表单的字段从「标题」开始，不再有单独的「项目」一项。
- 默认是进来时的项目，从项目页按钮或速记面板的「完整表单」进来都一样。
- 在新建页换项目：页面地址和面包屑跟着换，写好的内容不丢，设备和依赖按上面的规则回到默认。
- 草稿的修改页在同一个位置显示项目，带锁，点不开。手机上那一行是「修改」「草稿」，右边是项目；桌面上是「草稿」，右边是项目和「钉住」。屏幕阅读器读到的项目名后面跟着「草稿建好后不能换项目」。
- 已启动的 Issue 的设置页不变。

### 不做的事

- 列表不带筛选框或搜索框。现在的项目只有十来个，又按最近新建排序，常用的都在上面。
- 已经建好的草稿不能换项目。
- 项目不做成表单里单独的第一项。先试「放在标题那一行右边」，用着不顺再统一改成第一项（见「风险与待定」）。
- 不做方案一（菜单里新建）和方案三（首页新建条）。
- 速记面板的其他内容不变，仍然只能存为草稿，不能启动。
- 收起的 Workbench 竖条不变。
- 排序不区分 Issue 是谁建的，人建的和命令行、Agent 建的一样算。

### 验收标准

- [x] 手机上除新建 Issue 页外，每一页顶栏右边依次是 ＋、⌂、菜单；左上角不再有 ⌂。
- [x] 手机上在首页点 ＋（没有没存的速记）：面板升起、键盘弹出，建在列表第一个项目。
- [x] 手机上有没存的速记时，在首页点 ＋ 接着那一份，顶上写「接着上次没存的」。
- [x] 在项目页或 Issue 页点 ＋：默认是这个项目，列表里它带「当前」，位置没变。
- [x] 下拉列表按最近新建 Issue 的时间排，右边写着时间；没建过的在最后，上面有「还没建过 Issue」。刚在某个项目建完，下次打开它在第一行。
- [x] iPhone 的 Safari 里，打开下拉框和选项目时键盘都不收起。
- [x] 换项目后，标题、描述、附件还在，设备回到新项目的主设备，依赖清空；存好的草稿在新项目里。
- [x] 新建 Issue 页的项目下拉框在标题那一行右边（桌面在表单第一行右边，挨着「钉住」），表单从「标题」开始；换项目后地址和面包屑变成新项目的，内容不丢。草稿修改页同一位置显示项目，带锁，点不开。
- [x] 桌面顶栏左边只有面包屑，右边是「新建 Issue」「首页」「Workbench」「项目」、菜单；项目名后面的小 ＋ 不见了。
- [x] 桌面钉住窗口的标题栏有同一个下拉框；Workbench 侧栏项目组的 ＋ 打开时选中那个项目。
- [x] 只有一个项目时显示项目名、点不开；一个项目都没有时 ＋ 去项目列表页。

## Tech Design

### 现状

- **顶栏**：`apps/web/src/components/panel.tsx` 的 `TopBar` 依次画 `HomeButton`、`HeaderSeam`、`Breadcrumbs`、`PageNav`，再画一个手机才显示的 `NewIssueButton`（只在 `trailProject(crumbs)` 有项目时，`sm:hidden`），最后是 `AccountMenu`。`components/app-header.tsx` 里，`CrumbPlus` 在 640 像素起把 `NewIssueButton` 画在项目那一段面包屑后面（`Breadcrumbs` 里两处调用）；`HomeButton` 只有图标；`PageNav({ compact })` 画 Workbench（`lg` 起）和项目（`sm` 起）。顶栏的框（铺满或跟页面宽、何时 compact）在 `lib/top-bar.ts` 的 `topBarFrame`，两种模式由 `VIBENCH_TOP_BAR` 选。加载占位 `app/PageLoading.tsx` 也用 `TopBar`（`crumbs=[{ label: '' }]`）。
- **Workbench 侧栏**：`features/workbench/Sidebar.tsx` 展开时的头部（约 98 行）是 `HomeButton`、`HeaderSeam`、h1「Workbench」、`AccountMenu`、收起按钮；收起的竖条（约 249 行）另有一个 `HomeButton`。项目组标题上是 `<NewIssueButton projectId={group.project.id} />`（约 168 行）。
- **＋ 按钮**：`features/issue-form/NewIssueButton.tsx` 必须有 `projectId`，它是指向 `paths.newIssue(projectId)` 的链接。普通点击时调 `quickNote(projectId, wide ? 'window' : 'sheet')`：宽屏 `dock.open(id, 'field')`，窄屏渲染 `QuickIssueSheet`。窄屏预先加载面板模块，这样面板能在这次点按里打开，iOS 才会弹出键盘。按钮名「在 X 新建 Issue」，故事按这个名字找它。
- **速记面板**：`features/issue-form/QuickIssueSheet.tsx` 的 `projectId` 固定，标题「新建 Issue {项目名}」，正文是 `<IssueForm place="sheet" key={note.id} focusTitle …>`。「清空」调 `freshNote(projectId)`；「完整表单」带着 `{ quickNote: note.id }` 去 `paths.newIssue(projectId)`。条目的复用和新开在 `quick-note.ts`（`quickNote`、`freshNote`）；规则在 `lib/quick-issue.ts`（`quickEntry`、`quickSummary`、`withFreshChoices`、`quickHint`、`opensInPlace`），测试在 `apps/web/test/quick-issue.test.ts`。
- **钉住条目**：`lib/form-dock.ts` 的 `DockEntry { id, projectId, issueId?, view, form?, updatedAt }`，`DraftData.input` 里的 `deviceId`、`dependsOn` 只对某个项目有意义。`features/form-dock/dock-store.ts` 有 `compose`、`reseed`、`drop`、`pin`、`toDetail` 等，条目存在 localStorage（`vibench.form-dock.v1:<scope>`），测试在 `apps/web/test/dock-store.test.ts`。`features/form-dock/FormDock.tsx` 的 `DockWindow` 标题是 `新建 Issue · ${project}`，它也是对话框的名字。
- **表单**：`features/issue-form/IssueForm.tsx` 的 `IssueFormBody` 处处用 `projectId`：`useIssues`（依赖的候选）、`useProject`（主设备）、`useDeviceChoices`、`useAgentDirectory`、`useClaudeBlocked`、`useIssueSubmission`（`pages/use-issue-submission.ts`，提交时 `api.createIssue(projectId, …)`，另有 `useBack(paths.project(projectId))` 和 `dependencySnapshot` 状态）。新建页的重载保护键是 `issue-form:new:${projectId}`（`useHandedOverDraft`、`useReloadDraft`）。`pages/IssueFormPage.tsx` 的 `NewIssue` 对应路由 `projects/:projectId/issues/new`，从 location state 取速记条目。
- **项目列表**：`GET /api/projects` 返回 `ProjectService.listSummaries()`（`apps/server/src/domain/projects.ts`）。每个项目带 `categoryCounts` 和 `lastActivityAt`，后者来自一条对 issues 左连 sessions、按 `issues.projectId` 分组的聚合查询。类型 `ProjectSummary` 在 `packages/http/src/common.ts`。Web 用 `useProjects()`（`app/queries.ts`，默认 `staleTime` 10 秒）读它。`lib/sync.ts` 的 `storeIssue` 见到新 Issue 后 1 秒让项目列表重读。Storybook 的假数据在 `apps/web/src/storybook/fake-server/projects.ts`，`pages/ProjectsPage.tsx` 添加项目后会手拼一个 `ProjectSummary`。命令行客户端也读这个接口。
- **时间写法**：`lib/home.ts` 的 `activityWhen(iso, now)`。
- **弹出层**：`components/ui/popover.tsx`（Radix Popover）已经有了。`apps/web/AGENTS.md` 记过 iOS 上用代码聚焦的 `<select>` 点不开的问题（`kb/notes/2026-11-07-ios-safari-select-focus.md`）。

### 方案

Server 在项目列表里多给一个「最近一次新建 Issue 的时间」。Web 加一个项目下拉框 `ProjectPicker`，三处都放在标题那一行的右边：速记面板的标题行、钉住窗口的标题栏、新建页最上面那一行（手机上这一行带着页面标题）。草稿修改页的同一位置只读。换项目的意思是把同一份钉住条目挪到另一个项目（`dock.retarget`），新建页则是同一个表单换路由参数，写好的内容都不经复制。＋ 不再由面包屑画，`TopBar` 每一页都在右边画它，默认项目由一个纯函数决定。顶栏和 Workbench 侧栏头部按 PRD 重排。

关键决策：

1. **排序用的时间由 Server 给（`lastIssueCreatedAt`），不在网页里推。** 这个值加进 `listSummaries` 已有的那条聚合查询，不多一次查询，`issues_project(projectId, createdAt)` 索引现成。否决的做法：
   - 从 Workbench 卡片里推（第一版设计稿的想法）。Workbench 不含早已结束的 Issue，算出来不全。
   - 在浏览器里记「上次用的项目」。换一台设备就对不上，也数不到命令行建的 Issue。
2. **下拉框自己画（Radix Popover 加 listbox），不用原生 `<select>`，也不用 Radix 的 Select 或 DropdownMenu。**
   - 原生选择器在 iOS 上会顶掉键盘，行里也放不下时间和标记。Radix 的 Select 和 DropdownMenu 打开时会把焦点挪进菜单，键盘就收起了。
   - 用手指或鼠标打开时，框和每一行在 `onPointerDown` 里 `preventDefault`，焦点留在输入框里。Popover 的 `onOpenAutoFocus`、`onCloseAutoFocus` 在这种打开方式下也 `preventDefault`。
   - 用键盘打开时照常把焦点给列表，可访问性要用到。
3. **换项目＝挪条目，不新开一份再复制。** 附件的上传状态、opening 签名、`updatedAt` 都留在同一个条目上，窄条、刷新、「完整表单」都不用另外处理。新建页同理：`IssueForm` 不按 `projectId` 加 key，同一个实例换参数。
4. **项目里特有的两项由一个纯函数清掉**：`forProject(draft)` 把 `input.deviceId` 设为 `undefined`、`input.dependsOn` 设为 `[]`，其余不动。条目由 `dock.retarget` 调它，新建页的本地 handle 由表单自己调。
5. **默认项目、排序和「有没存的」都写成 `lib/quick-issue.ts` 里的纯函数，带单元测试。** `NewIssueButton` 的 `projectId` 改成可选，只表示「这一页的项目」。
6. **＋ 由 `TopBar` 固定画在右边。** 是否在新建 Issue 页由 `pathname` 匹配 `/projects/:projectId/issues/new` 判断，所以加载占位里也对。面包屑上的 `project` 标记保留，`trailProject` 继续用它。

### 数据变动

- `packages/http/src/common.ts` 的 `ProjectSummary` 加 `lastIssueCreatedAt: string | null`，注释写清：项目里 Issue 的 `createdAt` 最大值，没有 Issue 时为 null。`ProjectSummaryView = Required<ProjectSummary>` 自动跟上。
- `listSummaries` 的 `activity` 查询加 `created: max(issues.createdAt)`，映射到新字段。左连 sessions 不影响这个最大值。不改表，不迁移。
- 接口版本：`packages/connection/src/version.ts` 的 `API_VERSION` 从 65 改成 66。在 `apps/server/src/http/api-contract.ts` 按现有写法加一条：路由 `GET /api/projects`，新增字段 `ProjectSummary.lastIssueCreatedAt`，写上含义。然后在根目录运行 `pnpm api:contract --record --base HEAD`，规则见 `packages/connection/AGENTS.md`。
- 钉住条目的存储格式不变，只是 `projectId` 可以被 `retarget` 改掉。旧数据照常读。

### 逻辑变动

**Server**

- `apps/server/src/domain/projects.ts` 的 `listSummaries`：同上，注释里补一句新字段。

**Web：规则（`apps/web/src/lib/quick-issue.ts`）**

- `projectOrder(projects)`：先排有 `lastIssueCreatedAt` 的，按它倒序；时间相同按名字。再排没有的，按项目 `createdAt` 倒序。返回新数组。
- `unsavedProjects(entries, exceptId?)`：找出有「写过的新建项」的项目，返回它们的 id 集合，不算 `exceptId` 那一份。写过的新建项是指 `issueId` 为空、`view` 为 `form`、`isRewritten(form)` 为真的条目。
- `quickProject({ trail, projects, entries, place })`：
  - `trail` 有值就返回它。
  - `place === 'sheet'` 时，取最近改过的那份写过的新建项，它的项目还在 `projects` 里就返回那个项目。
  - 否则返回 `projectOrder(projects)[0]?.id`；一个项目都没有时返回 `undefined`。
- `forProject(draft)`：见方案第 4 条。放在 `lib/form-dock.ts` 也可以，和 `seedDraft` 挨着；放哪里实现时定，测试跟着走。

**Web：钉住条目（`features/form-dock/dock-store.ts`）**

- 新增 `retarget(id, projectId)`：改条目的 `projectId`，form 换成 `forProject(form)`（同时 `handle.set`），盖新的 `updatedAt`，持久化。提交中（`busy`）不动。

**Web：下拉框（新文件 `features/issue-form/ProjectPicker.tsx`）**

- props：`value`、`onChange(id)`、`current?`（页面上的项目，标「当前」）、`entryId?`（「有没存的」不算它）、`size?: 'sm' | 'default'`（钉住窗口的标题栏用 `sm`）、`disabled?`。三处是同一个样子，没有「表单字段」的变体。
- 另有只读的 `ProjectLabel`（或 `locked` 参数）：锁形图标加项目名，不是按钮，无障碍名「项目：docs-site，草稿建好后不能换项目」。草稿修改页用。
- 数据：`useProjects()` 加 `projectOrder`；「有没存的」用 `useSyncExternalStore(dock.watch, dock.get)` 加 `unsavedProjects`；时间用 `activityWhen`。
- 只有一个项目时只写名字，不是按钮。项目列表还没读到时，显示 `value` 那个项目的名字（`useProject(value)`），框不能点。
- 列表：
  - 顶上一行「按最近新建 Issue 排序」；没建过 Issue 的前面一行「还没建过 Issue」；
  - 每行有勾、名字、标签（「当前」用 faint plate，「有没存的」照现在的手形小方块加字）、时间；
  - 选中的行用按下去的样子；
  - 打开时把选中的行 `scrollIntoView({ block: 'nearest' })`；
  - 最高约五行半，其余在列表里滚。
- 无障碍：框有 `aria-haspopup="listbox"` 和 `aria-expanded`，名字是「项目：shop-api」；列表 `role="listbox"`，行 `role="option"` 和 `aria-selected`；用键盘打开时支持方向键、Enter、Esc。
- 弹出层挂在哪里：先试 Radix Popover 默认挂到 body，在 iOS 模拟器里看 Sheet 的焦点陷阱和「点外面关闭」会不会误伤。不行就把 Portal 的 `container` 设成面板或窗口自己的元素，再不行就在面板里直接用绝对定位画列表。见「风险与待定」。
- 样子照设计稿：2–4px 圆角，1px 边，没有阴影。

**Web：速记面板（`QuickIssueSheet.tsx`）**

- props 变成 `{ entryId, projectId, current? }`，`projectId` 只是初始值，组件里用 state 记着当前项目。
- `SheetHeader` 里放「新建 Issue」，右边放「项目」二字加 `<ProjectPicker value={projectId} current={current} entryId={note.id} onChange={switchProject} />`。
- `switchProject(next)`：
  - 这一份还没写过（`!isRewritten`）：先 `dock.drop(note.id)`，再 `quickNote(next, 'sheet')`，`resumed` 用 `writtenBefore` 重算；
  - 写过了：`dock.retarget(note.id, next)`。
  - 两种情况都不主动 `focus()`，焦点本来就留在输入框里。
- 「清空」「完整表单」用当前项目。已存的结果 `SavedNote` 写当前项目名。

**Web：钉住窗口（`FormDock.tsx`）**

- `DockWindow` 遇到 `!entry.issueId` 的条目，标题写「新建 Issue」，后面放 `<ProjectPicker size="sm">`，`onChange` 调 `dock.retarget(entry.id, next)`。对话框的名字改成「新建 Issue」。草稿和已启动的条目不变。`chipDetails` 照旧读条目的项目，换项目后自然跟着换。

**Web：表单和新建页**

- `IssueForm.tsx`：
  - 新 prop `onProjectChange?: (id: string) => void`。
  - `surface === 'page'` 时，现有的第一行（`flex items-center justify-between`，放草稿状态牌和 `PinIssueButton`）改成标题行，从左到右依次是：
    1. 手机才显示的页面标题（`sm:hidden`，「新建 Issue」或「修改」，`aria-hidden`）；
    2. 草稿的状态牌；
    3. 空白；
    4. 「项目」二字加 `ProjectPicker`，草稿时换成只读的项目；
    5. `PinIssueButton`（本来就只在宽屏出现）。
  - 换项目时，handle 不归 dock 管的，先 `handle.set(forProject(handle.get()))`，再调 `onProjectChange`。
  - 面板和窗口的表单不画这一行，项目在它们自己的标题行里。
  - 新建页和草稿修改页给 `TopBar` 的 `phoneTitle` 改成 `false`，手机上不再由 `PhoneTitle` 另画一行标题。面包屑里的 h1 这时在手机上是 `max-sm:sr-only`（`Breadcrumbs` 现有的规则），屏幕阅读器照样读得到标题；上面第 1 项只是看的，所以 `aria-hidden`。
  - 否决的做法：给 `PhoneTitle` 加一个右侧插槽放下拉框。那样手机和桌面各要一个下拉框实例，按断点藏一个，状态和焦点都要两份。
- `pages/IssueFormPage.tsx` 的 `NewIssue` 传 `onProjectChange={(next) => { if (noteId) dock.retarget(noteId, next); navigate(paths.newIssue(next), { replace: true, state: location.state }) }}`。路由组件和 `IssueForm` 都不按 `projectId` 重挂。
- `use-issue-submission.ts`：确认 `projectId` 变了以后，提交、`useBack` 和 `dependencySnapshot` 都用新项目。`dependencySnapshot` 在项目变了以后要清空。

**Web：＋ 按钮（`NewIssueButton.tsx`）**

- `projectId?` 是这一页的项目。新加 `variant: 'icon' | 'bar'`：`bar` 是桌面顶栏那个带字的「＋ 新建 Issue」，compact 时只留图标。
- 点击时用 `quickProject({ trail: projectId, projects, entries: dock.get().entries, place })` 定目标项目，再走现在的 `quickNote` 和 `dock.open`，或面板那一套。面板拿到 `{ id, projectId: 目标, current: projectId }`。
- 链接地址：有目标项目就是 `paths.newIssue(目标)`；一个项目都没有就是 `paths.projects()`，这时不拦截点击。没有页面项目、项目列表又还没读到时 `aria-disabled`，不响应点击。
- 名字：顶栏的叫「新建 Issue」；Workbench 侧栏的照旧「在 X 新建 Issue」。
- 预加载面板模块的做法不变。

**Web：顶栏**

- `panel.tsx` 的 `TopBar` 改成：
  1. `Breadcrumbs`（`flex-1`）；
  2. `NewIssueButton`（`projectId={trailProject(crumbs)}`，手机是 `icon`，`sm` 起是 `bar`，在新建 Issue 页不画）；
  3. `HeaderSeam`（只在 `sm` 起显示）；
  4. `HomeButton`；
  5. `PageNav`；
  6. `AccountMenu`。

  原来 `HomeButton` 后面那条 `HeaderSeam` 去掉。
- `app-header.tsx`：
  - 删掉 `CrumbPlus` 和 `Breadcrumbs` 里的两处调用；
  - `HomeButton` 加 `compact` 参数：手机和 compact 时只有图标，`sm` 起显示「首页」两个字；`current` 时按下去，样子和 `PageNav` 的「项目」一样；
  - 顶部注释和 `trailProject` 的注释改成新的分工。
- `lib/top-bar.ts`：compact 的规则先不改。在 640、800、1024 像素宽、面包屑两层和三层时看顶栏，会挤就把阈值提前，同时改 `apps/web/test/top-bar.test.ts`。
- `Sidebar.tsx` 展开时的头部改成：h1「Workbench」、`HomeButton`、`AccountMenu`、收起按钮，去掉 `HeaderSeam`。收起的竖条不动。

**Storybook 假数据**

- `fake-server/projects.ts` 按假 Issue 的 `createdAt` 算出 `lastIssueCreatedAt`。
- `ProjectsPage.tsx` 手拼的 summary 补 `lastIssueCreatedAt: null`。

**文档**（和代码同一个提交）

- `apps/web/AGENTS.md`「顶栏只认面包屑」：例外改成「每一页右边固定的 ＋（新建 Issue 页除外），由 `TopBar` 画，默认是面包屑里的项目」。
- `apps/web/DESIGN.md` 的 The Thumb Reach Rule：⌂ 和 ＋ 的位置、＋ 不再是面包屑后面那个小的。
- `kb/docs/web/home-and-projects.md` 18–22 行，顶栏的说明。
- `kb/docs/web/workbench.md`「从顶栏新建」：项目下拉框、默认项目、排序、换项目的规则，新建页和草稿修改页里项目的位置。
- `kb/docs/server-api.md`：项目列表的新字段。
- `kb/docs/glossary.md`「速记面板」：入口改成「顶栏的 ＋」。

### 实施步骤

- [x] 1. **Server 和接口**：
  - 先写 `apps/server/test/projects.test.ts` 的新用例；
  - 再改 `ProjectSummary`、`listSummaries`、`packages/http/test/projects.test.ts`；
  - 改 `API_VERSION`、`api-contract.ts`，跑 `pnpm api:contract --record --base HEAD`；
  - 补 Storybook 假数据和 `ProjectsPage` 手拼的 summary。

  `packages/http` 和版本号的改动单独提交，说明里写原因。
- [x] 2. **纯函数和钉住条目**：先写 `test/quick-issue.test.ts`、`test/dock-store.test.ts` 的用例，再写 `projectOrder`、`unsavedProjects`、`quickProject`、`forProject`、`dock.retarget`。
- [x] 3. **`ProjectPicker` 打底**：先在 iOS 模拟器里看点开、选项目时键盘收不收（见「风险与待定」第一条），定下弹出层挂在哪里。
- [x] 4. **接进三处**：速记面板标题行、钉住窗口标题栏、新建页的标题行（和草稿修改页的只读项目），以及新建页换项目时换路由。
- [x] 5. **按钮和顶栏**：`NewIssueButton` 的 `projectId` 改成可选，加 `bar` 样式；改 `TopBar`、`app-header.tsx`、`Sidebar.tsx` 的头部。
- [x] 6. **故事**：改 `IssuePage.stories.tsx` 的 QuickIssue、DesktopQuickIssue，给首页和新建页各加或改一个故事，跑 `pnpm test:stories`。
- [x] 7. **文档**：见上一节。
- [x] 8. **收尾**：iOS 模拟器实机看一遍，桌面按几个宽度截图；根目录 `pnpm test --changed`、`pnpm typecheck`；提交带 `Verified: unit, stories, manual`。

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 手机顶栏右边是 ＋、⌂、菜单 | 首页故事（手机）断言顶栏里的顺序；新建页故事断言没有 ＋；截图看一眼 |
| 首页 ＋ 默认是列表第一个 | `quick-issue.test.ts`：`quickProject` 没有页面项目、没有没存的时返回 `projectOrder` 的第一个；首页故事点 ＋，面板的项目框写着假数据里最近新建的项目 |
| 有没存的就接着它 | `quickProject` 的 sheet 分支用例，含「那一份的项目不在项目列表里」时退回第一个 |
| 项目里默认是当前项目，标「当前」，位置不变 | `quickProject` 页面项目优先的用例；QuickIssue 故事打开下拉框，断言当前项目带「当前」、不在第一行（假数据要安排好） |
| 排序、时间、「还没建过 Issue」 | `projectOrder` 的用例：倒序、同时间按名字、没建过的放后面且新加的在前；Server 用例：取 `createdAt` 最大值，Issue 被修改、会话有动静都不影响，没有 Issue 是 null |
| 刚建完的项目下次在第一行 | 已有的 `storeIssue` 让项目列表重读加上 `projectOrder` 保证；故事里不另测 |
| iPhone Safari 不收键盘 | 实机：dev 组，iOS 模拟器 iPhone 17（最新运行时），Safari 打开 dev 网页。依次看首页 ＋ 弹键盘；打开下拉框、在列表里滚、选项目，键盘都在，光标回到标题；Issue 页 ＋ 同样。截图存到 `tmp/<date>-<task>/screenshots/`，用完 `mac-dev-cleanup --only sim` |
| 换项目后内容在、设备和依赖回默认 | `dock-store.test.ts`：`retarget` 改了项目，标题、描述、附件不变，`deviceId`、`dependsOn` 清掉，存储里也是新的；`forProject` 单测；QuickIssue 故事：写标题、换项目、存为草稿，「已存为草稿」写的是新项目 |
| 新建页的项目在标题那一行右边，换项目换地址；修改页只读 | 新建页故事（手机和桌面各一）：项目下拉框和页面标题在同一行（手机）或在表单第一行（桌面），表单第一个字段是「标题」；换一个项目，断言地址变成新项目的、标题还在。草稿修改页故事断言项目只读、无障碍名里有「草稿建好后不能换项目」 |
| 桌面顶栏、钉住窗口、侧栏 ＋ | DesktopQuickIssue 故事：点「新建 Issue」，窗口名「新建 Issue」，下拉框是页面上的项目；桌面首页截图核对右边的顺序、项目名后没有小 ＋；在 1280、800、640 像素宽各看一次顶栏，看会不会挤 |
| 只有一个项目、没有项目 | `quickProject` 返回 `undefined` 的用例；`ProjectPicker` 只有一个项目时是纯文字，在故事里或手动看一眼即可，不另写故事 |

不跑 `test:hosted`：没有改托管专属的代码。接口版本的变化由发布前的检查拦。

### 风险与待定

- **iOS 上弹出层和键盘**：Radix Popover 默认挂到 body，在 Radix Dialog（Sheet）外面。Dialog 的焦点陷阱可能把焦点拉回去，「点外面关闭」也可能把点列表当成点外面，从而关掉面板或收起键盘。第 3 步先在模拟器里验证，不行就按「逻辑变动」里的顺序换做法。Chromium 复现不了 iOS 的焦点问题，必须在模拟器里点。
- **小屏手机上键盘弹着时**，面板留给列表的高度可能不到五行。列表最高按可见区域算（`visualViewport`），或者固定约四行半，其余靠滚。
- **`IssueFormBody` 换 `projectId` 不重挂**：要逐个确认挂载时按旧项目存下的状态。已知的有：
  - `useIssueSubmission` 的 `dependencySnapshot`；
  - 重载保护的键含 `projectId`，旧键留下的内容要清掉，或者新建页改用不含项目的键。

  漏掉一个，就会出现「换了项目却用旧项目的设备或依赖提交」。提交前 Server 会校验依赖属于同一个项目，所以最坏的情况是报错，不会建错。
- **桌面顶栏变宽**：右边多了「新建 Issue」「首页」两个带字的按钮，640–1023 像素的列模式下可能和面包屑抢地方。需要时把 compact 提前。
- **排序算上命令行和 Agent 建的 Issue**：如果某个项目里 Agent 经命令行连着建了几个 Issue，它会一直排在前面。PRD 里写明了不区分；真用起来觉得不对，再加「只算网页上建的」，那时要给 Issue 记来源。这一条是推测，等实际用了再看。
- **新建页的项目放在标题行右边，用着可能不顺**：桌面上页面标题在顶栏左边，项目在表单右上方，两者隔着一段距离。用户说先试这一版。不合适就三处统一改成表单里的第一项「项目」：`ProjectPicker` 加一个满宽的字段样式；面板和窗口的标题行去掉下拉框，表单最前面加一项；手机新建页的 `phoneTitle` 改回 `true`。列表、排序、默认值和换项目的规则都不用动。
- **接口版本加一**：网页和主机要一起升级，托管网页在主机升级前会停用，这是现有的发布规则，不是这次新加的代价。

### 实施记录（2026-11-20）

和上面写的不一样、或者多做了的地方：

- **弹出层没有挂到 body**：列表直接画在下拉框下面（绝对定位，不用 Portal），触发器和每一行在 `pointerdown`、`mousedown` 上 `preventDefault`，焦点一直留在正在写的字段里；Esc 在 window 的捕获阶段处理并拦下，面板和窗口不会跟着关。这样避开了 Dialog 的焦点陷阱和 RemoveScroll。
- **iOS 实机**：用 XCUITest 驱动 iPhone 17（iOS 26.5）里的 Safari，打开的是手机首页的故事（多个项目的假数据），没有用 dev 组：写标题、打开下拉框、选项目、接着打字、再打开后点描述，每一步键盘都在，字打进标题；没写过就换项目，新的那份标题也接得住键盘。脚本和截图在 `tmp/2026-11-20-quick-issue-picker/`。
- **列表高度**：打开时按 `visualViewport` 量，打开期间视口变了（键盘升降、转屏）再量一次。
- **640–768 像素之间顶栏的字藏起来**：「新建 Issue」「首页」「项目」只留图标（`NARROW_NAME`），不然面包屑只剩 280 像素左右。`lib/top-bar.ts` 的 compact 规则没动。
- **钉住窗口的下拉框不标「当前」**：窗口不知道底下是哪个页面。
- **页面代码还在加载时**，占位顶栏的 ＋ 还不知道面包屑里的项目，按「从顶栏新建」的规则先选列表第一个；页面到了就是页面的项目。

