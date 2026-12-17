---
created: 2026-11-18
tags:
  - web
  - server
  - main-branch-queue
---

# 第二期：列表、Issue 页和项目页显示主分支排队

总 plan：[index.md](index.md)。依赖第一期 [worktree 标签](worktree-badge.md)：列表行和看板卡片已经改成覆盖式链接，`useHoverOpen` 已经有了，这一期直接用。

## PRD

### 背景

主分支 Issue 从第一条改代码的会话起占着项目目录；别的主分支 Issue 要改代码就排队，轮到了自动开始。

现在看排队情况的地方只有 Issue 本身：

- 打开一个 Issue，头部写「排队中 · 第 2 位」，或者是锁标「占用主分支 · 3 小时 · 2 个 Issue 在等它」；
- Issue 栏的「排队」块里，能看到挡着它的 Issue。

项目的 Issue 列表上看不出谁在排队、排第几、谁占着目录，也没有地方能一次看到整个项目的排队情况。用户想知道「我的 Issue 为什么还没开始、前面是谁」，只能一个个点开。

### 目标

- 在项目的 Issue 列表和 Issue 页上，一眼看出每个 Issue 是在排队（排第几），还是占着主分支。
- 在项目页上，不用点就能看到整条队；点开能看到整个项目的排队情况，并跳到其中任何一个 Issue。

设计稿：[mockups/queue-and-worktree-badges.html](mockups/queue-and-worktree-badges.html) 的排队标签、头部、排队条和卡片各节。

### 功能与交互

下文的例子：项目 vibench，主设备 Atlas 的项目目录被 #84 占着，#86、#87、#90 依次排队。

#### 1. 排队标签（项目的 Issue 列表）

列表每一行标题下面的小字里，排队中和占用主分支的 Issue 各有一个标签，图标都是沙漏：

| Issue | 标签 | 样子 |
|---|---|---|
| 排队中 | `⧗ 排队 [2]` | 细边框、淡色字；顺位写在一个黑色小方块里，和 plan 版本号 V2 是同一种序号块 |
| 占着主分支 | `⧗ 占用` | 墨色边框、字加粗，是这一行里最重的标签 |

- **顺位只数排队的 Issue**，从 1 数起，和现在 Issue 页头部、「排队」块、plan 审阅条里的「第 N 位」是同一个数。占用者没有号。
- **标签只说它所在的这个 Issue**：占用标签不写有几个 Issue 在等它。在等谁、后面还有谁，看排队条和卡片。
- **排队时，小字里不再写状态文字**，由标签代替。原来这里可能写「等你回复」（规划会话还开着），可这时给它发消息会取消排队，容易误导。占用者的小字照常写状态，标签跟在后面。
- **小字里的顺序**：状态文字（排队时没有）、worktree 标签、排队标签、「无描述」。
- **点击**：点标签打开排队卡片（见第 4 节），不进 Issue；点这一行的其他地方照常进 Issue。
- **范围**：桌面表格和手机列表都有。既没排队、也没占用的 Issue 什么都不加。

#### 2. Issue 页头部

Issue 栏头部第三行（工作流状态、状态、创建时间那一行）放同一种标签，说法长一点。Workbench 和 Issue 页共用这个头部，两处一样。

- **排队中**：`⧗ 排队中 · 第 2 位 ⌄`，取代原来的文字「排队中 · 第 2 位」。
- **占着主分支**：`⧗ 占用主分支 · 3 小时 ⌄`，取代原来的锁标。不再写「N 个 Issue 在等它」，标签上也不再写「释放」。
- **点击**：点标签打开排队卡片。原来点锁标会直接弹出「释放主分支」的底部弹层，现在释放挪进卡片底部（见第 4 节）。
- Issue 栏里的「排队」块不变：要做的事、挡着它的 Issue、「立即开始」「取消排队」都还在。

#### 3. 排队条（项目页）

项目页「列表 / 看板」切换和数量后面放一条排队条，列表和看板都有：

`⧗ [#84][#86][#87][#90]`

**方块：**

- 一个方块是一个 Issue，里面写它的编号，方块紧挨着连成一条。
- 第一块是占着主分支的 Issue，黑底白字。深色主题下和其他黑色序号块一样，反过来是浅底深字。
- 后面是排队的 Issue，空心，按顺位排。

**几种特殊情况：**

| 情况 | 排队条 |
|---|---|
| 两个 Issue 同时占用（有人按了「仍然执行」或「立即开始」） | 前面是两块实心的 |
| 没有 Issue 占用，队首却还没开始（比如设备离线） | 第一块画成虚线空块 |
| 排队的超过 5 个 | 只画 5 块，再多的写 `+N` |
| 项目有两处目录在排（主设备的项目目录、子设备的仓库目录） | 分成两段，每段前面写设备名 |
| 只有占用者，没人排队 | 只显示一块实心的，告诉你这时新开改代码的会话要排队 |
| 既没有 Issue 占用，也没有 Issue 排队 | 不显示排队条 |

**交互：**

- 整条是一个按钮，点开排队卡片（见第 4 节）。
- 它不受列表的搜索和筛选影响，看的总是整个项目。
- 手机上工具条放得下就在同一行，放不下换到下一行。

#### 4. 排队卡片

点排队标签、头部标签或排队条，都在原地弹出同一张卡片，内容是整个项目的主分支排队。

- **标题**：「主分支排队」，右边是设备名和目录。
  - 项目有两处目录时，标题右边写「2 个目录」，下面按目录分组，每组一个小标题（设备名和目录）。
  - 打开卡片的那个 Issue 所在的组排在前面。
- **占用**：每个占用者一行：沙漏、编号和标题、它现在的灯和状态（例如「回合结束，等你回复」「Agent 正在工作」）、占用了多久。
  - 用户最想知道它为什么还不放开，多数时候答案是在等你，这一行直接说出来。
  - 没有占用者时写「没有 Issue 占用」；设备离线时写「Atlas 离线，上线后 #86 开始」。
- **排队**：每个排队的 Issue 一行：顺位号、编号和标题、轮到后要做的事（执行 plan V2、启动、新建会话 rework、合并、自动合并）、等了多久。没有时写「没有 Issue 在排队」。
- **这个 Issue**：从某个 Issue 的标签打开时，那一行加墨色边框，写「这个 Issue」；从排队条打开时没有这一行。
- **每一行都能点**，进那个 Issue：在 Workbench 里留在 Workbench，别处去 Issue 页。卡片随之关闭。
- **底部**：一句规则「前面的 Issue 结束、验收通过或释放后，按顺序自动开始」。
- **释放**：从占用者自己的标签打开时，底部换成「释放主分支」按钮，旁边写「释放后 #86 马上开始」，没人等时写「没有 Issue 在等它」。
  - 按下后在卡片里原地确认。说明和现在的底部弹层一样：
    - 排在最前面的 Issue 会马上开始；
    - 之后这个 Issue 新建改代码的会话要排队；
    - 给它改代码的旧会话发消息，会直接重新占用；
    - Issue 的状态不变。
  - 确认后释放；失败时原因写在卡片里。
  - Agent 在工作或 Reporter 在整理时按钮不能按，旁边写「Agent 正在工作或 Reporter 正在整理，请等它停下来」。
- **实时更新**：卡片开着时，有 Issue 放开、开始、加入或离开队列，行会跟着变。打开卡片的 Issue 轮到了，它从「排队」挪到「占用」。
- **关闭**：点卡片外面、按 Esc 关闭，焦点回到打开它的标签。手机上同样从标签下方弹出，宽度占满页面。

#### 5. 边界情况

- **排队失败**：排队的任务轮到了却没能开始，它就不在队里了：没有排队标签，不进排队条和卡片。这个 Issue 回到排队之前的状态，原因照旧在「待你处理」里说。
- **数据还没读到**：
  - 排队条在项目的 Issue 还没读到时不显示，不画空的占位。
  - 在 Issue 页上，标签一出现就开始读项目的 Issue。读到之前打开卡片，只显示标题和一行占位，读到后补上。
  - 读不到时，卡片里写「读不到这个项目的排队情况」。

### 不做的事

- 卡片里不放「立即开始」「取消排队」，它们留在 Issue 栏的「排队」块。
- 不改排队规则：占用、准入、顺位的算法都不动。
- Workbench 侧栏卡片和看板卡片上不加排队标签；首页不加排队条。
- 不加占用过久的提醒，不加项目级的排队页面。

### 验收标准

1. 列表上排队中的 Issue，小字里有 `⧗ 排队 [N]`，N 和它 Issue 页头部的「第 N 位」一致；小字里不再写状态文字。
2. 列表上占着主分支的 Issue，小字里有加粗的 `⧗ 占用`，不写人数；其他 Issue 没有排队标签。
3. 点列表上的排队标签，弹出排队卡片，不跳页；点行的其他地方进 Issue。
4. Issue 页头部，排队中的写 `⧗ 排队中 · 第 N 位`，占用的写 `⧗ 占用主分支 · <时长>`，点开都是排队卡片；原来的锁标和文字「排队中 · 第 N 位」都不在了。
5. 排队卡片列出整个项目的占用者和排队的 Issue：
   - 占用者有灯、状态和占用时长；
   - 排队的有顺位、要做的事和等了多久；
   - 打开卡片的 Issue 那一行标着「这个 Issue」；
   - 点任何一行都进那个 Issue。
6. 占用者从自己的标签打开卡片，底部能释放：先在卡片里确认，确认后排在最前面的 Issue 开始；Agent 在工作时按钮不能按，并写出原因。
7. 项目页的列表和看板，工具条里都有排队条：
   - 占用者实心在前，排队的空心按顺位排；
   - 排队的超过 5 个时写 `+N`；
   - 两处目录分成两段；
   - 没有占用也没有排队时不显示；
   - 点开是排队卡片。
8. 卡片开着时，有 Issue 释放或开始，卡片内容不用刷新页面就跟着变。

## Tech Design

### 现状

**排队和占用的数据。**

- Issue 视图里有两样，都由 `apps/server/src/domain/queries.ts` 的 `mainViewOf` 算出：
  - `queue`（`IssueQueue`），来自 `domain/queue.ts` 的 `queueView`；
  - `mainHold`（`MainHold`），来自 `domain/main-branch.ts` 的 `mainHoldOf`。
- 项目的 Issue 列表接口 `GET /api/projects/:id/issues` 只读一次队列表，列表里的 Issue 共用这一份。
- 一处目录是「设备 + cwd」。`IssueQueue` 有 `deviceId`，没有 `cwd`；`MainHold` 只有 `since`、`queuedBehind`，不知道是哪处目录。所以 Web 现在没法把占用者和排队的 Issue 按目录对上。
- 顺位 `IssueQueue.position` 从 1 数，只数同一处目录里没失败的条目；失败后是 null。
- 挡着它的 Issue 变了时，排队的 Issue 自己没有事件。QueuePump（`domain/sessions/queue-pump.ts` 的 `refreshViews`）每一轮重算排队者和占用者的 `queue`、`mainHold`，和上次不同才推 `issue.updated`。

**Web 的缓存。** 推来的 `issue.updated` 经 `lib/sync.ts` 的 `storeIssue` 写进三处缓存：Issue 详情、项目的 Issue 列表（`queryKeys.issues(projectId)`）、Workbench 列表。`newerIssue` 只在缓存里的 `updatedAt` 严格更新时才保留旧的，所以 QueuePump 推来的同一 `updatedAt` 的视图会覆盖进去。项目的 Issue 列表缓存本身就是实时的排队数据。

**Web 现在的样子。**

- **头部**：
  - `lib/issue-header.ts` 的 `headerState` 在 `status === 'waiting' && queue` 时给 `{ kind: 'queued', line: queuePlace(queue) }`，`features/workbench/IssueColumn.tsx` 的 `Standing` 画成灯加文字。
  - 同一行的 `HoldBadge`（`features/queue/QueueControls.tsx`）是锁标，文字来自 `lib/main-branch.ts` 的 `holdLine`，点开 `ReleaseConfirm` 底部弹层。
- **列表行**：第一期之后已经是覆盖式链接，标签按钮浮在上面。
  - 桌面是 `features/issue-list/IssueTable.tsx` 的 `IssueTableRow`；
  - 手机是 `pages/ProjectPage.tsx` 的 `IssueRow`，里面用 `components/issue-summary.tsx` 的 `IssueSummary`（带 `href`）。
- **工具条**：`components/project-view-switch.tsx` 的 `ProjectViewSwitch`，里面是列表/看板切换、`EnumInfo` 和数量。列表页的桌面、手机和看板页三处都用它。

**能直接用的现成部件。**

- 第一期的 `useHoverOpen`（这一期只用点击打开，不用悬停）和覆盖式链接。
- `components/panel.tsx` 的 `VersionMark`：黑色序号块。
- `features/timeline/PlanCard.tsx` 的 `PathTail`：从左边截断长路径。
- `features/workbench/workbench-context.ts` 的 `useIssueHref`：在 Workbench 里给 Workbench 的链接，别处给 Issue 页。
- `lib/main-branch.ts` 的 `queuePlace`、`queueWhat`、`releaseBlock`、`releaseConfirm`。

### 方案

**Server 只补目录，整个项目的排队由 Web 从项目的 Issue 列表推出。**

- `MainHold` 加 `deviceId`、`cwd`（它占着的目录），`IssueQueue` 加 `cwd`。
- 有了它们，Web 用 `useIssues(projectId)` 的缓存就能按目录分组：
  - 占用者是 `mainHold` 不为 null 的 Issue；
  - 排队的是 `queue.position` 不为 null 的 Issue，按 `position` 排。
- 这个缓存已经被 `issue.updated`（包括 QueuePump 推的）实时更新，卡片和排队条不需要新接口，也不需要新推送。
- 排队条用整个项目的列表，不经过列表页的搜索和筛选。
- **不新加 `GET /api/projects/:id/main-queue` 接口**：它要另配推送或轮询才能实时，列表缓存已经做到了；列表接口本来就返回每个 Issue 的 `queue`、`mainHold`。代价是在 Issue 页打开卡片要读一次项目的 Issue 列表，见「风险与待定」。
- **说法和推导都写成 `lib/main-branch.ts` 里的纯函数**，配单元测试；组件只负责画。

**组件：**

| 文件 | 内容 |
|---|---|
| `features/queue/QueueBadge.tsx` | `QueueBadge`（排队）和 `HoldBadge`（占用，取代旧锁标）。都有 `sm`（列表）和 `lg`（头部）两种大小，点开都是 `QueuePopover` |
| `features/queue/QueueCard.tsx` | `QueuePopover`（弹出的外壳），`QueueCard`（内容，包括原地确认的释放） |
| `features/queue/QueueStrip.tsx` | 工具条上的排队条，整条是 `QueuePopover` 的触发按钮 |

### 数据变动

没有表结构变动。HTTP 视图加三个字段：

```ts
// packages/http/src/issues.ts
export interface IssueQueue {
  // …原有字段
  /** The directory of the place it waits for, on `deviceId`. */
  cwd: string;
}

export interface MainHold {
  since: string;
  queuedBehind: number;
  /** The place it holds: the device and the directory. */
  deviceId: string;
  cwd: string;
}
```

- **`mainHoldOf`**（`apps/server/src/domain/main-branch.ts`）：返回值加 `deviceId: hold.place.deviceId, cwd: hold.place.cwd`。一个 Issue 同时占着两处时，`holdOf` 只给最后一处，沿用。
- **`queueView`**（`apps/server/src/domain/queue.ts`）：加 `cwd: entry.cwd`。
- **`queuedBehind`** 保留：QueuePump 清理 `pushed` 时还用它。Web 不再显示。
- **`API_QUEUE`**（`apps/server/src/http/api-contract.ts`）：`queue` 加 `'cwd'`，新加 `mainHold: ['since', 'queuedBehind', 'deviceId', 'cwd']`。
- **`API_VERSION`**（`packages/connection/src/version.ts`）：把当时的值加 1（写 plan 时是 56）。然后在根目录运行 `pnpm api:contract --record --base HEAD`。

### 逻辑变动

#### Server

只有上面两处视图字段。QueuePump 比较的是 `JSON.stringify({ queue, mainHold })`，目录是条目和占用固定不变的属性，加了字段也不会多推。

#### `lib/main-branch.ts`

```ts
export interface QueuePlace {
  deviceId: string;
  cwd: string;
  /** mainHold 在这处目录的 Issue，按 mainHold.since 从早到晚。 */
  holders: Issue[];
  /** queue 在这处目录、position 不为 null 的 Issue，按 position。 */
  queued: Issue[];
}

/** The project's main-branch queue by place, from its issue list; places with neither are left out. */
export function projectQueue(
  issues: Issue[],
  project: Pick<Project, 'deviceId' | 'path'>,
  first?: { deviceId: string; cwd: string },
): QueuePlace[];
```

- 按 `deviceId` 加 `cwd` 分组。
- 排序：
  - `first`（打开卡片的 Issue 所在的目录）最先；
  - 然后是主设备上的项目目录（`Project.deviceId`、`Project.path`）；
  - 其余按设备 ID。
- 排队失败的（`position === null`）不算，见 PRD「排队失败」。

```ts
export type StripBlock =
  | { kind: 'hold'; issue: Issue }
  | { kind: 'none' } // 没有占用者、却有 Issue 在排：虚线空块
  | { kind: 'queued'; issue: Issue }
  | { kind: 'more'; count: number }; // +N

export const STRIP_CAP = 5;
export function stripBlocks(place: QueuePlace): StripBlock[];
```

**说法：**

- **排队标签**：`sm` 是「排队」，后面的序号块由组件画；`lg` 是「排队中 · 第 2 位」，沿用 `queuePlace`。
- **占用标签**：`holdLine` 去掉「· N 个 Issue 在等它」，只剩「占用主分支 · 3 小时」；`sm` 只写「占用」。
- **`releaseNext(place)`**：「释放后 #86 马上开始」，没人等时写「没有 Issue 在等它」。
- **`aria-label`** 写全意思：
  - 「排队中 · 第 2 位，打开主分支排队」
  - 「占用主分支 · 3 小时，打开主分支排队」
- **`releaseConfirm`、`releaseBlock`** 不变，挪到卡片里用。
- **`QUEUE_RULE`** = 「前面的 Issue 结束、验收通过或释放后，按顺序自动开始」。

#### `QueuePopover({ projectId, from?, children })`

- 用 `ui/popover.tsx` 的 `Popover`，点击打开。
- `PopoverContent` 宽 23rem，窄屏是 `calc(100vw - 2rem)`；`collisionPadding={16}`；没有阴影（组件本来就没有）。
- 关闭后焦点回到触发按钮，是 Radix 的默认行为。

#### `QueueCard({ projectId, from?, onLeave })`

- **数据**：读 `useIssues(projectId)`、`useProject(projectId)`、`useDevices()`，用 `useMemo` 算 `projectQueue`。
- **读到之前**：标题加一行 `RowsSkeleton rows={1}`。
- **读不到**：写「读不到这个项目的排队情况」。
- **标题右边**：一处目录时是「设备名 · `PathTail`」；多处时写「N 个目录」，下面按目录分组。
- **占用行**：
  - `Lamp`（用 `issueLamp`、`indicationOf`）、编号和标题、`indicationOf(issue).text`、`formatSpan(now - since)`。
  - 没有占用者时写「没有 Issue 占用」。设备离线（`Device.online === false`）时接着写「Atlas 离线，上线后 #86 开始」。
- **排队行**：`VersionMark` 写顺位，然后是编号和标题、`queueWhat(queue)`、等了多久。
- **这个 Issue**：`from` 那一行加墨色边框，写「这个 Issue」。
- **每一行**是 `<Link to={issueHref(issue.id)} onClick={onLeave}>`，`issueHref` 来自 `useIssueHref()`。
- **底部**：`from` 是占用者时是释放区，否则写 `QUEUE_RULE`。
- **释放区**：
  - 「释放主分支」按钮，旁边是 `releaseNext`。`releaseBlock(from)` 有值时按钮禁用，旁边写原因。
  - 按下后原地换成确认：`releaseConfirm(from)` 加「这个 Issue 的状态不变。」，按钮「释放」「先不」。
  - 用 `useMutation(api.releaseMainBranch)`：成功后 `sync.storeIssue`；失败用 `NoticeLine` 和 `noticeOf('没有释放', error)` 写在卡片里。

#### `QueueBadge({ issue, size })` 和 `HoldBadge({ issue, size })`

- 没有 `queue.position` 或没有 `mainHold` 时返回 null。
- 一渲染就调 `useIssues(issue.projectId)`：列表页本来就有这个缓存，Issue 页借此提前读。
- 样式照设计稿：
  - 沙漏图标（lucide 的 `Hourglass`），细边框；
  - 占用是墨色边框、字加粗；
  - `sm` 的序号用 `VersionMark`。
- 按钮带 `relative z-10`，浮在覆盖链接上面。

#### `QueueStrip({ projectId })`

- `useIssues` 还没读到，或 `projectQueue` 为空时，返回 null。
- 每处目录一段，有多处时每段前面写设备名。
- 方块按 `stripBlocks` 画：

  | 方块 | 样子 |
  |---|---|
  | `hold` | 实心 `bg-plate text-plate-ink` |
  | `queued` | 空心 |
  | `none` | 虚线 |
  | `more` | 写 `+N` |

- 整条是一个按钮，`aria-label` 写全：「主分支排队：#84 占用，#86、#87、#90 在排队，打开排队卡片」。

#### 放进页面

- **`ProjectViewSwitch`**：在数量后面画 `<QueueStrip projectId={projectId} />`；根元素改成 `flex flex-wrap`，手机上放不下就换行。三处共用它，各处不用改。
- **`IssueTableRow`**：
  - 排队时不画 `indication.text`。
  - 小字的顺序：状态文字、`WorktreeBadge`、`QueueBadge`、`HoldBadge`、`NoDescriptionPlate`。
- **`IssueSummary`** 加 `queue?: boolean`：给了就在 `mark` 后面画 `QueueBadge`、`HoldBadge`；排队时不画状态文字和它后面的「·」。
  - 手机 `IssueRow` 传 `queue`。
  - 看板不传，`DragOverlay` 也不传。
- **Issue 头部**（`IssueColumn.tsx`）：
  - `Standing` 的 `'queued'` 分支改画 `<QueueBadge issue={issue} size="lg" />`。
  - 原来的 `<HoldBadge issue={issue} />` 换成新的 `<HoldBadge issue={issue} size="lg" />`。
  - `headerState` 不变。
- **删掉的旧代码**：`QueueControls.tsx` 里旧的 `HoldBadge` 和 `ReleaseConfirm` 底部弹层。`QueueNotice`、`QueuedExecution`、`useQueueActions` 不动。

### 实施步骤

- [x] **1. Server 与 HTTP**（先写测试）
  - `apps/server/test/main-branch-hold.test.ts`：断言 `mainHold` 带 `deviceId`、`cwd`。
  - `apps/server/test/issue-queue.test.ts`：断言 `queue.cwd`，再加一条两处目录的列表视图。
  - 改 `packages/http/src/issues.ts`、`mainHoldOf`、`queueView`、`api-contract.ts`、`API_VERSION`，运行 `pnpm api:contract --record --base HEAD`。
  - `packages/http`、`packages/connection` 和 `contracts/` 的改动单独提交，说明里写原因：排队卡片要按目录分组。
- [x] **2. 纯函数**（先写测试）
  - `apps/web/test/main-branch.test.ts`：
    - `projectQueue`：分组、排序、失败的不算、两个占用者、只有排队没有占用；
    - `stripBlocks`：上限 5 和 `+N`、虚线块；
    - `holdLine` 不写人数；
    - `releaseNext`。
  - 实现。
  - 补字段：`apps/web/test/session-landing.test.tsx` 等用到 `mainHold` 的测试数据补上 `deviceId`、`cwd`。
- [x] **3. 排队组件**：`QueueCard`、`QueuePopover`、`QueueBadge`、`HoldBadge`、`QueueStrip`；删掉旧的 `HoldBadge` 和 `ReleaseConfirm`。
- [x] **4. 放进页面**：`ProjectViewSwitch`、`IssueTableRow`、`IssueSummary` 和手机 `IssueRow`、`IssueColumn` 头部。
- [x] **5. Storybook**
  - `storybook/fake-server/queue.ts`、`storybook/scenes/queue.ts`、`storybook/fixtures.ts`：补上 `mainHold.deviceId/cwd` 和 `queue.cwd`。
  - 假的 `releaseMainBranch` 释放后，把同一目录排在最前面的 Issue 改成占用（`status: 'running'`、`queue: null`、`mainHold`），这样卡片里能看到实时变化。
  - 要写的故事见「测试与验证」。
- [x] **6. 文档**
  - `kb/docs/server-api.md`：约 706 行和「主分支持有与排队」，加 `IssueQueue.cwd`、`MainHold.deviceId/cwd`。
  - `kb/docs/web/workbench.md`「主分支」（约 270、274 行）：锁标改成占用标签和卡片。
  - `kb/docs/web/home-and-projects.md`：项目页的排队条、列表的排队标签。
  - `kb/docs/glossary.md`：「持有、占用主分支」一行改成占用标签；新加「排队标签」「排队条」「排队卡片」。
  - `apps/web/DESIGN.md` 的 Components 表：`QueueBadge`、`HoldBadge`、`QueueStrip`；黑色只用在占用块和序号块。
  - `kb/docs/acceptance-steps.md` 约 481、482 行：锁标、「2 个 Issue 在等它」换成新说法。
  - `kb/known-issues.md` 「自动排队」那一条：删掉「没有项目级的队列页面、卡片上的锁标记」里已经做了的部分，留下「没有项目级的排队页面，看板和侧栏卡片上没有排队标记，没有占用过久的提醒」。
- [x] **7. 收尾**
  - 在根目录运行 `pnpm test --changed`、`pnpm typecheck`、`pnpm test:stories`。
  - 截图放在 `tmp/<日期>-queue-display/screenshots/`。
  - 提交，用 `git commit -- <路径>`。

### 测试与验证

**单元测试。**

- Server：`main-branch-hold.test.ts`、`issue-queue.test.ts`。
- Web：`main-branch.test.ts`；`issue-header.test.ts` 的 queued 状态没变，跑一遍。
- 改的过程中在包目录运行 `pnpm test test/<文件>`。

**故事**（核心页面，几个就够）：

- **`ProjectPage.stories.tsx`** 新加「列表：主分支排队」，世界用 `mainBranchQueue()`，需要的话再加一个排队的 Issue。断言：
  - 占用者的小字有「占用」，排队的有「排队」和序号，排队的那行没有状态文字（验收第 1、2 条）；
  - 工具条上有排队条（验收第 7 条）；
  - 点排队标签打开卡片，地址不变；点卡片里的一行跳到那个 Issue（验收第 3、5 条）。
- **手机宽度**：再加一个同样的故事，看标签和排队条换行。
- **`WorkbenchPage.stories.tsx`**：
  - 约 102 行的锁标断言，改成按钮「占用主分支 · 3 小时」；
  - 加一步：打开卡片，在卡片里释放并确认，下一个 Issue 挪到「占用」（验收第 6、8 条）；
  - 排队的 Issue 头部是按钮「排队中 · 第 1 位」（验收第 4 条）。

**截图看一眼。**

- 桌面列表、看板、手机列表、Issue 页头部各一张，卡片打开时再各一张；深浅两种主题各看一次。
- 和设计稿对照。

**不需要真实走查。**

- 不用对着真实的 claude 走 `acceptance-steps.md`：这一期没改会话逻辑、Dispatcher 和协议，只在 Issue 视图上加了字段。
- dev 组里正好有排队数据时，看一眼列表、排队条、卡片和 Issue 页是否一致；没有就不专门造（造排队要开真实会话），故事已经覆盖。
- 不跑 `test:hosted`：`API_VERSION` 的变化由发布前的检查拦。

### 风险与待定

- **在 Issue 页打开卡片要多读一次项目的 Issue 列表。**
  - Workbench 和 Issue 页本来不读这个列表。标签一出现就开始读（只有排队或占用的 Issue 才有标签），一般点开时已经读到。
  - 项目的 Issue 很多时这是一次较大的请求。如果之后嫌重，可以加一个按项目读排队的小接口，卡片和排队条换个数据来源即可，界面不用动。
- **释放后的短暂空档。** 释放之后、QueuePump 下一轮让下一个 Issue 开始之前，排队条的第一块会短暂变成虚线空块，卡片写「没有 Issue 占用」。这是如实反映，不特别处理。
- **一个 Issue 同时占两处目录。** `holdOf` 只给最后一处，卡片和排队条只把它画在那一处。现在这种情形很少，沿用。
- **一个 Issue 同时占用和排队**（比如占着子设备的目录、又在主设备上排队）：两个标签都画。
- **目录的写法。** Web 不知道设备的家目录，所以路径写全、从左边截断（`PathTail`），不是设计稿里的 `~/Code/vibench`。

## 执行记录（2026-11-18）

按上面的步骤做完，和 Tech Design 不同或多出来的地方：

- **`API_VERSION` 是 63 → 64**（写 plan 时是 56；第二期做时是 57 → 58，2026-11-19 rebase 时 master 已用到 63，改记成 64 并重录指纹）。`api-contract.ts` 另记 `API_QUEUE_PLACE`。`packages/http/test/queue.test.ts` 的类型断言一起改了。
- **标签在卡片开着时一直在**：标签所在的 Issue 释放了、或者轮到它开始了，原来的标签会消失，卡片跟着卸掉。现在 `QueueBadge`、`HoldBadge` 在自己的卡片开着时保留打开时的样子（`useKept`），关上后才消失，这样「打开卡片的 Issue 轮到了，它从排队挪到占用」「释放后下一个 Issue 接着占用」都能在卡片里看到。
- **头部的排队标签不在 `Standing` 里**，和占用标签一样画在 `Standing` 后面：Issue 轮到后 `headerState` 变成工作中，`Standing` 的 queued 分支没了，标签不能跟着卸掉。`Standing` 的 queued 分支只剩排队失败、没有顺位时的「排队中」文字。
- **多了几个纯函数**：`isQueued`（有顺位才算排队，标签和小字共用）、`issuePlace`（Issue 占着或排着的那处目录，卡片据此把它那组排在前面）、`opensQueue`（标签的读屏说法）、`stripLabel`（排队条的读屏说法）、`noHolderLine`（没人占用、设备离线时的那句）。
- **释放的原地确认用 `NoticeLine`**（琥珀色的提示框，按钮「释放」「先不」），和「立即开始」的原地确认一样；确认时焦点移到提示框，「先不」后回到「释放主分支」。
- **手机列表的小字**按 Tech Design：排队时不写状态文字和它后面的「·」，排队标签和占用标签都在 worktree 标签后面。设计稿里手机的排队标签在最前面，没照它。
- **故事**：项目页加了宽屏列表、手机列表、看板三个；Workbench 改了排队和持有两个（持有那个在卡片里释放，下一个 Issue 挪到占用）；Issue 页加了一个手机上占用标签打开卡片的（R6：手机 Issue 页、Workbench、手机列表三处都有标签）。场景 `projectMainQueue` 在 `mainBranchQueue` 上多一个排第 2 位的 Issue。假 Server 释放后让同一目录排在最前面的 Issue 占用，其余前移。
- 截图在 `tmp/2026-11-18-queue-display/screenshots/`：桌面列表（标签、排队卡片、排队条卡片）、手机列表、看板、Workbench 头部（排队、占用、原地确认、释放后）、手机 Issue 页，深浅两种主题。
- 全量故事第一次跑时 `IssuePage` 的 `DesignStopped`、`DesktopReports` 偶发失败，是 KI-133（淡入的第一帧上断言可见），master 的 `46b6673b` 已经修了，这个分支的基点在它之前；第二次全量通过。
