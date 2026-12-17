---
created: 2026-12-04
tags:
  - web
  - coordinator
  - loading
---

# Coordinator 页面加载时不闪出主产品的顶栏

总 plan：[index.md](index.md)。这一期不依赖其他期。

## PRD

### 背景

在 Coordinator 首页点「新建 Coordinator」选好项目后，页面会先闪一下主产品的样子：普通页面的顶栏（面包屑、＋、回首页、菜单）加「正在加载页面…」和几行灰条，然后才变成 Coordinator 的工作页。刷新页面后第一次从列表打开某个 Coordinator，也会这样。从首页或菜单第一次进 Coordinator 首页，同样会先闪一下。

原因：Coordinator 的页面是用到时才下载的。代码到达之前，显示的是所有页面共用的占位，而这个占位是照普通页面的样子画的。Coordinator 页面没有那条顶栏，样式也是另一套，所以看起来像跳到了别的页面又跳回来。这和中转无关，本机入口也一样。

### 目标

进入 Coordinator 首页和工作页的过程中，只看到 Coordinator 自己的样子，不出现主产品的顶栏。

### 功能与交互

- **从 Coordinator 首页新建或打开一个 Coordinator**：首页的代码已经到了，工作页的代码也一起到了，直接显示工作页。工作页的数据还没读到时，照现在的样子在中间显示「正在读 Coordinator」。
- **刷新后直接打开某个 Coordinator 的地址，或者从首页、菜单第一次进 Coordinator**：代码到达之前是一块和 Coordinator 页面同样大小的空白底色；超过约 0.3 秒还没到，中间才淡入一行「正在加载…」。不出现主产品的顶栏、面包屑和灰条。
- **底色**：桌面上，等代码和等数据时的底色都和 Coordinator 页面一样（浅色白，深色 `#1b1b1b`），不先露出主产品的底色。
- **窗口窄于 768 像素**：照旧显示「Coordinator 是桌面界面」，样子不变。
- **其他页面不变**：其他页面加载时的占位照旧带着顶栏。

### 不做的事

- 把所有页面改成「代码到达之前停留在上一页」的加载方式。这样能一起去掉所有页面的闪烁，但要动全部路由和占位的现有规则（菜单开合由布局记着，KI-108），留待以后。
- 预先加载 Coordinator 以外的页面。

### 验收标准

- 刷新页面后，在 Coordinator 首页新建一个 Coordinator，整个过程（录屏逐帧看）不出现主产品的顶栏和「正在加载页面…」。
- 刷新页面后，第一次从 Coordinator 首页的列表点开一个已有的 Coordinator，同样不出现。
- 直接在地址栏打开一个 Coordinator 的地址，加载过程中看到的是空白底色，或者稍后淡入的「正在加载…」，没有主产品的顶栏。
- 其他页面（例如项目列表）加载时的占位和以前一样。

## Tech Design

### 现状

- **路由**：`apps/web/src/app/routes.tsx:29-30` 用 `lazyPage` 分别懒加载 `@/pages/CoordinatorsPage.tsx` 和 `@/pages/CoordinatorPage.tsx`，宽度都是 `'full'`。构建产物里是两个代码块（`CoordinatorsPage-*.js`、`CoordinatorPage-*.js`），另有共用的 `coordinator-view-*.js/css`。
- **占位**：`lazyPage`（`routes.tsx:84-88`）给每个页面包一个 `Suspense`，后备是 `PageLoading`（`apps/web/src/app/PageLoading.tsx`）。`PageLoading` 画的是普通页面的 `TopBar` 加「正在加载页面…」和 `RowsSkeleton`。占位的规则见 `kb/docs/web/home-and-projects.md`（页面的代码还在加载时那一条）。
- **新建后的跳转**：`apps/web/src/pages/CoordinatorsPage.tsx:31-35`，`sync.coordinators.create(projectId)` 成功后 `navigate(paths.coordinator(id))`。这时工作页的代码块还没下载，`Suspense` 显示后备，代码到了再换成工作页。
- **工作页的外框**：两个 Coordinator 页面都包在 `apps/web/src/features/coordinator/DesktopOnly.tsx` 里，桌面上是高 `calc(100dvh - var(--top-banners-height))` 的一列，没有 `TopBar`。工作页数据没到时，`CoordinatorPage.tsx` 的 `Work` 自己显示「正在读 Coordinator」，这个不是问题。

### 方案

三处改动一起做：

1. **两个 Coordinator 页面打进同一个代码块，并共用一个 `lazy`**：`apps/web/src/pages/coordinator-routes.ts` 只转出 `CoordinatorsPage` 和 `CoordinatorPage`；`routes.tsx` 的 `lazyPages` 用一个 `React.lazy` 载入这个模块，两个路由按名字各取各的页面。一个页面画出来以后，另一个直接画，不经过后备。
2. **Coordinator 自己的后备** `CoordinatorLoading`（`features/coordinator/`），由 `lazyPages` 的参数传入。
   - 直接套 `DesktopOnly`：同样高、同样底色、同样的推送通道提示和窄窗口提示，没有 `TopBar`。
   - 约 0.3 秒后淡入居中的「正在加载…」；`role="status"` 的元素一直在，到时才填字。
   - 它在主代码块里，不引 Coordinator 代码块里的东西（含 `coordinator.css`）。
3. **`DesktopOnly` 的桌面外框用 Coordinator 页面的底色**（`bg-white dark:bg-[#1b1b1b]`，和 `coordinator.css` 的 `--bg` 是两份写法，由测试对照）。后备和「正在读 Coordinator」都在这个外框里。窄窗口的提示不变。

`lazyPage` 和其他页面的占位不变。

被否决的做法：

- **两个路由各一个 `lazyPage`，import 同一个模块**（最初的写法）：代码已经到了也会露出后备。每个 `React.lazy` 第一次渲染都会挂起，跳转时新挂载的 Suspense 边界画出后备，React 再按 300 毫秒节流推迟揭开。实测第二页的后备停留约 315 毫秒，共用一个 `lazy` 时不出现。
- **只合并代码块**：直接打开工作页地址、第一次进首页时，仍会闪出主产品的顶栏。
- **只换后备**：新建时仍要等一次下载，虽然不再闪出别的样子，但会多出一段空白。
- **改用 React Router 的 `route.lazy`，让导航停在上一页直到代码到达**：影响所有页面和 `AccountMenuScope` 的现有规则，不在这一期。

### 逻辑变动

| 文件 | 改动 |
|---|---|
| `apps/web/src/pages/coordinator-routes.ts` | 新增，只转出两个页面 |
| `apps/web/src/app/routes.tsx` | 新增 `lazyPages`；两个 Coordinator 路由经它从上面的模块懒加载，传 `CoordinatorLoading` |
| `apps/web/src/features/coordinator/CoordinatorLoading.tsx` | 新增，Coordinator 的后备 |
| `apps/web/src/features/coordinator/DesktopOnly.tsx` | 桌面外框加 Coordinator 的底色 |
| `kb/docs/web/home-and-projects.md` | 页面加载时的占位：Coordinator 的两个页面例外 |

### 实施步骤

- [x] 先写测试（真实路由），在改动前的代码上看它失败
- [x] 新建 `coordinator-routes.ts`，改 `routes.tsx` 的两个路由
- [x] 写 `CoordinatorLoading`，接到两个路由上；`DesktopOnly` 对齐底色
- [x] 构建产物里只剩一个 Coordinator 页面的代码块（`coordinator-routes-*.js/css`）
- [x] 更新 `home-and-projects.md`
- [x] 隔离环境里实测验收标准的三条（Slow 4G）

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 新建、打开时不闪 | 浏览器测试 `apps/web/test/coordinator-loading.test.tsx`（Chromium），用应用的路由和真实的动态 import：首页画出后打开、新建，全程两种占位都没出现过 |
| 直接打开地址时的占位 | 同一个文件：可控的 Promise 代替代码下载，代码没到时没有顶栏、整屏高；假时钟，299 毫秒时没有字，300 毫秒时有；代码到了是页面。窄窗口是桌面界面的提示 |
| 底色 | 同一个文件：外框和 `.crd` 的底色在浅色、深色下相同 |
| 其他页面不变 | 同一个文件：第一次进 `/projects/:projectId` 照旧出现带顶栏的占位；`page-loading-menu.test.tsx` |
| 实机 | 隔离环境（临时库的真实 Server，加这份代码的生产构建经 `vite preview`），网络限速到 Slow 4G：刷新后新建一个、打开一个已有的、直接打开一个地址，逐帧看。不用 dev：新建会往它的库里写数据，Web 也要重启 |

收尾：`pnpm test --changed`、`pnpm typecheck`，按 `kb/docs/reliability-checklist.md` 对一遍。这一期不改托管专属的代码，不跑 `test:hosted`。

### 实测结果（2026-12-04，隔离栈，不是 dev）

协调者用临时库的真实 Server 加本期代码的生产构建，限速到 Slow 4G：新建、打开、直接打开地址三条逐帧都没有主产品的顶栏。新建和打开没有再请求 Coordinator 的代码块，也没渲染代码占位（打开时有一小段「正在读 Coordinator」）；直接打开地址先是空白占位，再出现「正在加载…」，然后读数据、出页面。记录在 `tmp/2026-12-04-hosted-direct-connect/delivery-10.1-frames.json`，截图在同目录 `screenshots/10-01-cold-loading.png`、`10-02-work-view.png`。深色和窄窗口只由浏览器测试验过。

### 构建结果

改动前两页各一个代码块加共用块，合计 69.3 kB（`CoordinatorsPage` 8.96、`CoordinatorPage` 39.66、`coordinator-view` 20.69）；改动后一个 `coordinator-routes` 67.05 kB（gzip 20.33），样式 36.21 kB 不变。主代码块 354.57 → 356.11 kB。

### 风险与待定

- `coordinator-routes.ts` 同时引入两个页面，首页也要下载工作页的代码。
- 如果 `CoordinatorLoading` 不小心 import 了 Coordinator 代码块里的模块，它会被打进主代码块，或者把主代码块拖大。
- 底色有两份写法（`DesktopOnly` 和 `coordinator.css`），改 `--bg` 时测试会提醒。
- 改 `CoordinatorLoading` 之后看一次构建产物。
