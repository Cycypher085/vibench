---
created: 2026-10-27
tags:
  - spec
  - web
  - server
  - home
  - projects
---

# 新首页和项目列表

[总 plan](index.md) 的第二期，依赖[第一期](nav-header.md)的顶栏。设计稿：[`home.html`](mockups/home.html)、[`projects.html`](mockups/projects.html)。

## PRD

### 背景

见总 plan。现在打开首页直接跳到项目列表：看不到哪些 Issue 在等自己、Agent 在做什么、额度还剩多少。项目列表顶部是设备条，项目本身只有路径和分支。

### 目标

- 首页一屏看到：要处理的事、进行中的事、最近动过的 Issue、各项目、各设备和额度；plan 审阅和验收确认可以直接在首页做。
- 项目列表专注项目：每个项目一行，看得出 Issue 分布在哪几类。

### 功能与交互

#### 首页的整体

- 地址是 `/`，面包屑「首页」，回首页按钮显示为按下。
- 1024px 以上分两栏：
  - 左栏宽：待你处理、进行中、最近动过的 Issue。
  - 右栏约 360px：项目在上，设备与额度在下。
  - 两栏上面一排四个读数。
- 1024px 以下一栏，顺序是读数、待你处理、进行中、最近动过的 Issue、项目、设备与额度。手机上读数排成两行两列。
- 数据随推送更新，和 Workbench 一样：有新的等你处理、Agent 开始或停止工作，首页上跟着变，不用刷新。

#### 读数

四格，每格一个小标题和一个数字，不可点：

| 格 | 数字 | 灯 |
|---|---|---|
| 待你处理 | 在等你的 Issue 数 | 大于 0 时白灯亮 |
| Agent 在工作 | 主会话正在工作的 Issue 数 | 大于 0 时琥珀灯呼吸 |
| 今天结束 | 今天结束的 Issue 数，旁边小字「N 取消」（有取消时） | 无 |
| 设备在线 | 在线台数 / 总台数，旁边小字写离线的设备名（一台时）或「N 台离线」 | 有在线的设备时绿灯亮 |

#### 待你处理

- 黄框的区块，标签写「待你处理」和「N 个 Issue」，和 Issue 栏的「待你处理」同一种样子。
- 跨所有项目，等得最久的在最上面；已搁置的不在这里（和 Workbench 的「待关注」一样）。
- 每行左边：
  - Issue 标题，点了进入 Issue 详情。
  - 一行小字：原因（黄框里的深色字，加粗）、等了多久、项目名、主会话名。
- 每行右边，按原因给按钮：
  - **plan 等你审阅**：「审阅 V〈n〉」（次要，进入这一版的审阅页）和「执行 Plan」（主要，打开执行 Plan 的面板，和 Issue 页上的是同一个面板）。执行后留在首页，这一行在推送到达后消失。
  - **验收通过了，等你确认**：「看报告」（次要，进入 Issue 详情）和「验收通过」（主要）。验收通过前需要确认的情况（Agent 还在工作、worktree 有没合并的工作），确认框直接出现在这一行下面，和 Issue 栏头部下面的确认框说法相同。在确认框里选「先合并」时进入 Issue 详情，在那里合并。
  - **其他原因**（提问、出错、回合结束、等待额度、验收没通过、没交结论或报告等）：一个次要按钮「去处理」，进入 Issue 详情。
  - 手机上按钮放在文字下面，左右排开。
- 操作进行中按钮改写成「执行中…」「验收中…」；失败时在这一行下面显示错误框，可以再试。
- 没有在等的：区块不显示黄框，换成一行虚线框「没有在等你的 Issue」。

#### 进行中

- 小标题「进行中」和数量，跨所有项目。范围和 Workbench 的「进行中」一样：已启动、没结束、不在等你，包括已搁置的。
- 每行：
  - 主会话的灯（工作中琥珀色呼吸，其他按会话状态）。
  - Issue 标题和项目名。
  - 一行最近的工具调用（等宽字体）或 Agent 最后的话；已搁置的写「已搁置 · 原因」。
  - 右边是主会话名和已进行多久。
- 点一行进入 Issue 详情。没有时显示一行虚线框「没有进行中的 Issue」。

#### 最近动过的 Issue

- 最多 8 条，不重复上面两块里已有的 Issue，按最近一次动静从新到旧。范围是没结束的和 14 天内结束的（和 Workbench 一样）。
- 桌面上是四列：Issue、项目、状态牌、时间（今天写时刻，昨天写「昨天 时刻」，更早写日期）。手机上是两行：标题和状态牌，下面是项目和时间。
- 右上角「在 Workbench 看全部」（只在 1024px 以上）。没有时整块不显示。

#### 项目（右栏）

- 小标题「项目」、数量和「全部」（进入项目列表）。
- 每行：
  - 项目名，下面一行小字「N 个 Issue · 最近动静的时间」。
  - 右边有等你的 Issue 时一个小白灯加数字，有在工作的时一个小琥珀灯加数字。
  - 点一行进入这个项目。
- 按最近动静从新到旧，最多 8 个。还没有项目时显示虚线框「还没有项目」和「添加项目」按钮，后者进入项目列表。

#### 设备与额度（右栏）

- 小标题「设备与额度」和「管理」（进入设备列表）。
- 每台设备一张卡片，点卡片进入那台设备的页面。
  - 头：灯（在线绿色、离线不亮）、设备名、「主设备」或「子设备」（还没有任何项目、因而没有主设备时都不写），右边一块状态牌：在线时与设备页相同（就绪 / 待初始化 / N 项阻塞），离线时是白色「离线」。
  - 下面每个已登录的 Agent 一组：
    - 一行小字写 Agent 名和套餐（「Claude · Max」）。
    - 每个额度窗口一行：窗口名（5 小时、7 天、7 天 · Opus……）、一根进度条、已用百分比。
- 额度的几种情况，说法和设备页一致：
  - **快到上限**（Server 报告的状态是警告时）：这一行下面一行注意色的小字「快到上限，〈时刻〉重置」。
  - **已达上限**：黑色「已达上限」牌和重置时间。
  - **已过重置时间**：进度条变淡，写「已过重置时间，待下次会话更新」。
  - **离线设备**：显示最近一次已知的额度，进度条变淡，Agent 那一行写「最近一次已知」，卡片底部写什么时候断开的。
  - **没有数据**：写「还没有额度数据（不是 0）」。
- 还没有设备：虚线框「还没有设备」和「添加设备」，后者进入设备列表。

#### 加载和出错

- 首页读三样东西：Issue 概况、项目、设备。各自独立：
  - 读的时候各自的位置画灰色占位。
  - 某一样读不到时，只在它的位置显示错误框和「再试一次」，其余照常显示。
  - 读数里依赖它的格子显示「—」。

#### 项目列表

- 面包屑「项目」。顶部原来的设备条去掉（设备从菜单进入）。
- 标题行：「N 个项目」，两段切换「全部 / 有在跑的」（有在跑的 = 有等你或在工作的 Issue），右边「添加项目」（添加流程不变）。
- 一张表，每个项目一行：
  - 第一列两行。上面是项目名，有等你的 Issue 时后面一个小白灯，有在工作的时一个小琥珀灯。下面一行小字：分支（等宽字体）、主设备名、最近动静的时间。
  - 后面五列依次是 Backlog、To Do、In Progress、In Review、Done 的 Issue 数，表头用类别的名字。0 显示成浅色。
  - 最右一个箭头。点这一行进入这个项目。
- 按最近动静从新到旧。表的最后一行是合计：「合计 N 个 Issue」和每列的和。
- **点某个数字**进入这个项目的列表视图，只列这一类的 Issue；列表上方一行「只看 In Review」和「清除」，点清除回到全部。数字为 0 时不可点。看板不受影响。
- 手机上表照样排，项目名一列变窄、截断，表头的两词名称折成两行。
- 还没有项目、加载中、出错：和现在一样。

### 不做的事

- 首页不做自定义（隐藏区块、调整顺序）、不做快速跳转。
- 首页的「最近动过的 Issue」不包括 14 天前结束的。
- 不改设备页、设备详情、看板。
- 项目列表不做排序切换和搜索。

### 验收标准

- 打开 `/` 看到新首页，不再跳到项目列表；1024px 以上两栏，右栏项目在上、设备与额度在下；手机上一栏，顺序同上。
- 四个读数的数字与 Workbench 的待关注、进行中里主会话在工作的数量，以及今天结束的 Issue、在线设备数一致。
- plan 等你审阅的一行有「审阅 V〈n〉」和「执行 Plan」：前者进入那一版的审阅页，后者打开执行面板，执行后这一行消失。
- 验收通过了等你确认的一行有「看报告」和「验收通过」；有没合并的 worktree 时，确认框出现在这一行下面。
- 其他原因的一行只有「去处理」，进入 Issue 详情。
- 在别处（Workbench、另一台设备）回答了一个提问，首页的待你处理少一行，不用刷新。
- 最近动过的 Issue 不重复上面两块，最多 8 条，按时间排。
- 设备卡片：在线设备显示各窗口的已用百分比；Atlas 这类快到上限的显示注意色的「快到上限」；离线设备的进度条变淡并写「最近一次已知」；没有数据的写「还没有额度数据（不是 0）」。
- 三样数据中任一样读不到，只有它的位置显示错误和「再试一次」。
- 项目列表没有设备条；每个项目一行五个数字，与这个项目看板和列表里的数量一致；最后一行合计正确。
- 新建一个 Issue 或把 Issue 挪到另一类后，回到项目列表，数字已更新。
- 点项目列表里 In Review 的数字，进入这个项目只列 In Review 的列表，点「清除」回到全部。
- 「有在跑的」只列有等你或在工作的 Issue 的项目。

## Tech Design

### 现状

- **首页路由**：`apps/web/src/app/routes.tsx` 的 index 路由是 `<Navigate to={paths.projects()} replace />`；`paths.home()` 已经是 `/`，`apps/web/AGENTS.md` 规定到项目列表的链接都用 `paths.projects()`，所以换首页只改 `routes.tsx`。
- **Workbench 概况**：`GET /api/workbench`（`apps/server/src/http/app.ts`，`listWorkbench` 在 `apps/server/src/domain/workbench.ts`）返回 `WorkbenchList`（`packages/http/src/workbench.ts`）。
  - 内容是 `projects: Project[]` 和 `cards: { issue, glance }[]`，包括所有没结束的和 14 天内结束的 Issue。
  - `issue.attention { reason, since, note }`、`issue.shelf`、`issue.status`、`issue.endedAt`、`issue.updatedAt`、`issue.session`（主会话）。
  - `glance` 有 `category { name, type }`、`question`、`plan { itemId, version, title }`、`lastText`、`activity { kind, text, at }`。
  - Web 用 `useWorkbench()`（`app/queries.ts`，键 `queryKeys.workbench`）读它，经 `sync.freshWorkbench`。
  - 每 15 秒轮询（后台标签页不轮询）；`issue.updated`、`session.updated` 推送就地改卡片；状态、类别、等待、搁置、结束时间变化或来了新 Issue 时，1 秒后整表重读（`lib/sync.ts` 的 `workbenchChanged`）。
  - `glance.activity` 和 `lastText` 不随 `session.item.*` 推送更新，最多晚 15 秒。
- **分组与计数**：`apps/web/src/lib/workbench.ts` 的 `tabOf`、`tabCounts`、`groupCards`、`sessionNameOf`；原因的文字在 `lib/attention.ts` 的 `attentionTasks`。主会话是否在工作：`features/workbench/use-lifecycle.ts` 的 `agentWorking(issue)`。
- **首页可复用的操作**：
  - 执行 Plan 的面板是 `features/session/ExecutePlanDialog.tsx`，要一个完整的 `IssueItemVersion`。`features/workbench/PendingAction.tsx` 里 `PlanTask` 用 `useIssueItems(issue.id)` 和私有的 `waitingVersion(items, sessionId)` 找到它。
  - 验收通过用 `useLifecycle(issue)`（不依赖 Workbench 上下文），它的 `confirming` 和 `unmerged` 由 `features/workbench/IssueColumn.tsx` 里私有的 `EndConfirm`（内含 `UnmergedConfirm`）画出来。
  - `PendingAction` 的各个任务都依赖 `useWorkbenchFrame()`，不能直接搬到首页。
- **设备**：
  - `GET /api/devices` 返回 `Device[]`（`packages/http/src/common.ts`），没有 Agent 和额度。
  - `GET /api/devices/:id` 返回 `DeviceDetail`，多了 `agents`、`checks`、`access`。`agents` 来自 `DeviceService.agents(deviceId)`（`apps/server/src/domain/devices.ts`），每个 Agent 的 `quota` 由 `presentQuota` 算出，只是读库，不跑检查。
  - 额度变化时 `devices.publish` 推送 `device.updated`；Web 的 `sync.storeDevice` 用推送更新设备列表缓存，并让那台设备的详情重读。
  - 额度的显示逻辑是 `apps/web/src/lib/devices.ts` 的 `quotaView`（窗口名、已用、已达上限和过期的说明、离线），组件是 `features/devices/AgentList.tsx` 的 `Quota`、`QuotaRow`。
- **项目**：
  - `GET /api/projects` 返回 `Project[]`（`ProjectService.list`，`apps/server/src/domain/projects.ts`），只有 `id、deviceId、name、path、currentBranch、createdAt`。
  - `queryKeys.projects` 不会因为 Issue 的推送失效。
  - `pages/ProjectsPage.tsx` 有 `DeviceStrip` 和 `ProjectRow`。
  - 类别每个项目固定五个，`type` 是 `backlog、todo、in_progress、in_review、done`（`apps/server/src/domain/categories.ts` 的 `seedCategories`），只能读不能改。
  - `pages/ProjectPage.tsx` 的列表视图和 `pages/BoardPage.tsx` 都不读 URL 里的筛选；`lib/board.ts` 的 `boardColumns` 隐藏 done 类型的列。
- **Issue 的最近动静**：`issue.updatedAt` 只在 Issue 本身变化时更新，会话的动静更新的是 `sessions.updatedAt`（`apps/server/src/domain/ingest.ts`）。

### 方案

首页的 Issue 部分全部从 Workbench 概况算出来，不加接口。设备列表和项目列表各补一个字段：`Device` 带上 `agents`（额度随之而来），项目列表带上各类别的数量和最近动静时间。首页的计算放进纯函数模块 `lib/home.ts`，先写行为测试。首页的两个内联操作复用现成的执行面板和 `useLifecycle`，把 `EndConfirm` 和 `waitingVersion` 导出。项目列表点数字进入带 `?category=` 的列表视图。

关键决策：

- **`agents` 加在 `Device` 上，而不是给列表另做一个类型。** 设备的推送 `device.updated` 用的是同一个形状；只加在列表上，推送一来就会把列表里的额度冲掉。`DeviceDetail` 本来就有同名同类型的 `agents`，挪到 `Device` 上之后它自然继承。代价是每次列设备多读几行额度，可以忽略。
- **项目的统计只放在 `GET /api/projects` 的返回里**（`ProjectSummary`），不改 `Project`。`Project` 还用在 Workbench 概况和单个项目的接口里，那里不需要统计，也不该每次都算。
- **等你、在工作的数量在 Web 上从 Workbench 概况算**，不放进项目统计。这两类 Issue 一定没结束，概况里一定有。Workbench 用的也是同一个判断，两处不会对不上。
- **点数字进列表视图，不进看板**：看板隐藏 Done 列，列表能列任何一类。
- **最近动过的 Issue 只取概况里有的**，不加跨项目的 Issue 查询；PRD 已经写明不含 14 天前结束的。

### 数据变动

`packages/http`（单独提交，提交说明写原因）：

- `common.ts`：
  - `Device` 加 `agents: DeviceAgent[]`。
  - `DeviceDetail` 去掉自己的 `agents`，改为继承。
  - 新增：

```ts
export interface ProjectCategoryCount {
  categoryId: string;
  type: string; // backlog | todo | in_progress | in_review | done
  name: string;
  position: number;
  count: number;
}
export interface ProjectSummary extends Project {
  categoryCounts: ProjectCategoryCount[]; // 按 position 排，包括数量为 0 的类别
  /** 这个项目的 Issue 和它们的会话里最晚的 updatedAt；还没有 Issue 时为 null。 */
  lastActivityAt: string | null;
}
```

- `GET /api/projects` 改为 `{ projects: ProjectSummary[] }`。

不改表结构，不需要迁移。

### 逻辑变动

**Server**

- `apps/server/src/domain/devices.ts`：组装 `DeviceView` 的地方加 `agents: this.agents(id)`，`list()`、`get()` 和推送都带上。
- `apps/server/src/domain/device-checks.ts` 的 `detail()` 去掉单独拼的 `agents`，以免重复算。
- `apps/server/src/domain/projects.ts`：新增 `listSummaries(): ProjectSummary[]`。
  - 按项目、类别对 `issues` 做一次 `GROUP BY` 计数，左连 `categories`，没有 Issue 的类别补 0。
  - 再算每个项目 `max(issues.updatedAt)` 和 `max(sessions.updatedAt)`（经 `sessions.issueId` 连到 `issues`），取较晚的一个。
  - 两条查询，不按项目循环。
- `apps/server/src/http/app.ts`：`GET /api/projects` 改用 `listSummaries()`。
- `kb/docs/server-api.md`：更新 `GET /api/projects` 和 `GET /api/devices` 的返回说明。

**Web**

- `app/routes.tsx`：index 路由改成 `HomePage`（懒加载，和其他页面一样）。
- 新增 `lib/home.ts`（纯函数）：
  - `homeReadouts(cards, devices, now)` → `{ waiting, working, endedToday, cancelledToday, online, total }`。
    - `waiting`：`tabOf === 'attention'`。
    - `working`：`tabOf === 'active'` 且 `agentWorking(issue)`。若 `agentWorking` 不便在纯函数里引用，就把它挪到 `lib/session-state.ts`。
    - `endedToday`：`endedAt` 在 `now` 的本地日期内，按 `status` 分出取消。
  - `waitingCards(cards)`：按 `attention.since` 从早到晚。
  - `activeCards(cards)`：顺序同 Workbench 的进行中。
  - `recentCards(cards, excludeIds, limit = 8)`：最近动静取 `max(issue.updatedAt, glance.activity?.at, issue.endedAt)`。
  - `projectGlances(summaries, cards)` → 每个项目的 Issue 总数、`lastActivityAt`、等你和在工作的数量，按 `lastActivityAt` 从新到旧，没有的排最后。
  - `homeAction(card)` → `'plan' | 'acceptance' | 'other'`：由 `attention.reason` 是 `plan` 还是 `acceptance_passed` 决定。
- 新增 `pages/HomePage.tsx` 和 `features/home/`：
  - `Readouts`。
  - `WaitingBlock`：用 `IssueSection` 的待你处理样式（`features/workbench/IssueSection.tsx`），每行是 `WaitingRow`。
  - `ActiveList`、`RecentIssues`、`ProjectGlance`。
  - `DeviceQuotaCard`：用 `quotaView`，紧凑版的进度条行，不复用设备页的 `QuotaRow`，因为两处布局不同。
  - 「快到上限」由 `QuotaWindow.status` 是否为 `allowed_warning` 判断，判断写进 `lib/devices.ts`，作为 `quotaView` 的一个字段，设备页也可以用。
- `WaitingRow` 的操作：
  - **plan**：「审阅」链到 `paths.planReview(issue.id, glance.plan.itemId, glance.plan.version)`。「执行 Plan」打开 `ExecutePlanDialog`，版本由 `useIssueItems(issue.id)` 加 `waitingVersion` 得到；`waitingVersion` 从 `PendingAction.tsx` 挪到 `lib/plan-versions.ts` 导出。只在这一行可见、需要时才读 items。
  - **acceptance**：「看报告」链到 `paths.issue(issue.id)`。「验收通过」调 `useLifecycle(issue).accept`，行下面渲染 `EndConfirm`（从 `IssueColumn.tsx` 导出），`onMerge` 跳到 `paths.issue(issue.id)`。
  - **other**：「去处理」链到 `paths.issue(issue.id)`。
- `lib/sync.ts`：`workbenchChanged` 触发 Workbench 重读的同一处，也让 `queryKeys.projects` 失效（项目统计要跟着变）。
- `pages/ProjectsPage.tsx`：
  - 删掉 `DeviceStrip` 和对 `useDevices` 的依赖。
  - 表格化重写：每行用 `ProjectSummary.categoryCounts`，按 `type` 固定成五列，表头取第一个项目的类别名。
  - 「有在跑的」筛选和行上的灯用 `projectGlances`。
  - 合计行。
  - 数字链到 `paths.project(projectId, { category: type })`。
- `app/paths.ts`：`project(projectId, filter?: { category?: string })` 带上 `?category=`。
- `pages/ProjectPage.tsx`：列表视图读 `category` 查询参数，只列这一类型的 Issue（按 `glance` 或 Issue 的 `categoryId` 对应类别的 `type`）；上方一行「只看 〈类别名〉」加「清除」。看板忽略这个参数。
- Storybook 的假 Server（`apps/web/src/storybook/fake-server*`）：
  - 设备带 `agents`。
  - `GET /api/projects` 返回 `categoryCounts`、`lastActivityAt`，按假数据算，保证与看板一致。
  - `scenes` 里加一个首页用的场景：两台设备（一台在线快到上限，一台离线已过期）、两条在等、一条在工作、几条已结束。

**文档**

- `apps/web/AGENTS.md`：首页的说明改成新首页。
- `apps/web/DESIGN.md`：加 Home 一节（读数、待你处理块、额度卡片），Projects 部分改成计数表；Devices 一节里「the device strip on the projects page」的说法删掉。
- `kb/docs/server-api.md`：见上。

### 实施步骤

- [x] `packages/http` 加 `ProjectSummary`、`ProjectCategoryCount`，`Device.agents`；单独提交。（`6912848`。新字段按包的规则是可选的，旧 Server 没有它们；`DeviceDetail.agents` 仍是必有的。见 `私有归档·2026-10-28-nav-p2-server.md`）
- [x] Server：设备视图带 `agents`，`listSummaries()` 和路由；写 Server 测试；更新 `server-api.md`。
- [x] 假 Server 跟上新字段，原有故事全部通过。
- [x] 先写 `test/home.test.ts`，再写 `lib/home.ts`；`quotaView` 加「快到上限」，补 `test/devices.test.ts`。
- [x] 首页的各块和 `HomePage`，index 路由切过去；导出 `EndConfirm` 和 `waitingVersion`；首页的故事和断言。
- [x] 项目列表改成计数表，`paths.project` 加筛选，`ProjectPage` 列表视图读筛选；`sync` 让项目列表失效；故事和断言。
- [x] 更新 `DESIGN.md`、`apps/web/AGENTS.md`。
- [x] `dev` 组实机走查首页和项目列表，截图归档。（nav-p2-accept：`私有归档·2026-10-28-nav-p2-accept.md`，截图在 `tmp/2026-10-28-home-and-projects/`）

### 测试与验证

逻辑测试（先写）：

- `test/home.test.ts`：
  - 读数：在等、在工作（主会话忙与不忙）、今天结束（今天与昨天的边界、取消单独计）、设备在线数。
  - `waitingCards` 按等待开始时间排，已搁置的不在内。
  - `recentCards` 去重、按最近动静排（Issue 本身的更新、会话的动静、结束时间三者取最晚）、最多 8 条。
  - `projectGlances` 的数量和排序，没有 Issue 的项目排最后。
  - `homeAction` 的三种。
- `test/devices.test.ts`：`allowed_warning` 时有快到上限，过期或离线时没有。

Server 测试（`apps/server` 里对应的测试文件，按现有写法）：

- `GET /api/projects` 每个项目都有五个类别的计数（含 0），数字与按类别查到的 Issue 数一致。
- `lastActivityAt` 取会话的更新时间（当它比 Issue 晚时）；没有 Issue 时为 `null`。
- `GET /api/devices` 和 `device.updated` 推送都带 `agents`，额度与 `GET /api/devices/:id` 相同。

Storybook（`pages/HomePage.stories.tsx`、`pages/ProjectsPage.stories.tsx`）：

| 验收标准 | 故事与断言 |
|---|---|
| 两栏和一栏的顺序 | 桌面视口：右栏里「项目」在「设备与额度」之前；手机视口：各块的上下顺序 |
| 读数 | 首页场景下四个数字与场景数据一致；设备读不到时设备格是「—」 |
| plan 一行的按钮 | 「审阅 V2」的链接目标是审阅页；点「执行 Plan」出现执行面板 |
| 验收一行的按钮 | 点「验收通过」，worktree 有没合并工作时（`answers` 让接受返回 409 `worktree_unmerged`）行下出现确认框 |
| 其他原因 | 提问的一行只有「去处理」，链到 Issue 详情 |
| 推送更新 | 假 Server 推送这条 Issue 的等待被处理后，待你处理少一行 |
| 最近的去重与上限 | 场景里放 10 条已结束的，只出现 8 条，且不含待你处理里的 |
| 额度的几种情况 | 快到上限的注意色文字、离线变淡和「最近一次已知」、没有数据的说法 |
| 局部出错 | 三样数据分别失败的三个故事：只有对应位置出现错误框和「再试一次」 |
| 项目列表 | 没有设备条；五列数字与合计；0 为浅色且不可点；「有在跑的」筛选；点 In Review 的数字进入 `?category=in_review` 的列表，出现「只看 In Review」，点清除回到全部 |

实机验收：在 `dev` 组的首页和项目列表上，对照 Workbench 和设备页核对数字；在 Workbench 里处理一条在等的 Issue，看首页不刷新就少一行；桌面和手机宽度各截图，归档到 `tmp/<日期>-home-and-projects/`。

### 风险与待定

- **`allowed_warning` 是从 dev 数据里看到的 Claude 状态值。** 实现前在 `presentQuota` 和 Dispatcher 上报的代码里确认它的来源和 Codex 是否有对应值；没有就只对 Claude 显示。
- **项目列表的计数靠 `workbenchChanged` 触发失效。** 若有 Issue 改类别却不经过它的路径（例如在看板上拖动），要确认拖动后推送的 `issue.updated` 带了新类别、能触发 `workbenchChanged`。
- **首页读 `useIssueItems` 的次数**：只给 plan 在等的行读，平常是个位数。
