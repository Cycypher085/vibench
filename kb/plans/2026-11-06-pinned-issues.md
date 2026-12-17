---
created: 2026-11-06
updated: 2026-11-07
tags:
  - web
  - issue
  - dock
---

# 钉住 Issue：右侧窄条 + 浮动窗口

## Context

新建或修改 Issue 时，经常要看别的 Issue 作参考。现在只能「保存 → 回退 → 查看 → 再进来」。

做法：表单页加一个「钉住」（Pin）按钮。
- 按下后，**这个 Issue** 收进屏幕最右边的窄条，页面退回上一页，可以随意浏览。新建时还没创建的 Issue 也算。
- 点窄条里的条目，它在右侧的浮动窗口里展开。窗口有标题栏，能最小化，能拖动左边缘调宽度。
- 窗口里是这个 Issue 的**详情**或**表单**。在窗口里保存或启动之后，窗口接着显示它的详情。
- 用户在窗口顶部取消钉住之前，它一直留在窄条里。写到一半的内容一直存在浏览器里。

已和用户确认：
- **窄条**：在屏幕最右边，约 40px 宽。页面整体让出这条宽度，不盖住任何东西。
- **钉住按钮的位置**：只在表单页，即新建 Issue、修改草稿、已启动 Issue 的设置页；详情页不加。
- **持久化**：一直存在浏览器里，刷新、关掉再开都还在。
- **钉住的是 Issue 本身**：窗口只有「详情」和「表单」两种状态，取消钉住在窗口顶部操作。

只改 Web。没有 HTTP 和推送的改动，所以不加 `API_VERSION`。代码里统一叫 **dock**，因为 `pinned`/`pin()` 在 `features/workbench/use-issue-frame.ts` 里已经指「会话栏显示哪条会话」。界面文字用「钉住」。

## 行为（界面规则）

**钉住按钮**
- 放在表单正文的第一行（草稿和设置页在状态牌右边），不放顶栏，因为 AGENTS.md 规定「顶栏只认面包屑」。
- 图标 `Pin` 加文字「钉住」，只在 `SESSION_BESIDE`（≥1024px）出现。
- 提交途中不能按。
- 按下后：这个 Issue 进入 dock，窗口状态是「表单」，内容就是页面上写的，页面退回上一页。
  - 有浏览记录就 `navigate(-1)`。
  - 没有浏览记录，就按 `useInPlace()` 替换当前记录：新建回项目页，修改和设置回 Issue 页。
  - 焦点落在新出现的那一格上。
- 已钉住的 Issue 再打开它的修改页：
  - 窗口是表单状态时，页面接着显示同一份内容，按钮变成「已钉住」，按了同样退回上一页。
  - 窗口是详情状态时，页面照常从 Issue 读出内容；按钮仍是「钉住」，按下后窗口换成这份表单。

**窗口的两种状态**

| 状态 | 内容 | 怎么到这里 |
|---|---|---|
| 表单 | 新建、修改草稿或设置页，和页面上是同一套表单 | 从页面钉住；在详情里按「编辑」（草稿）或「修改」（设置） |
| 详情 | 和手机上的 Issue 页一样：`IssueColumn` 加底部的 `MainSessionBar` | 在表单里保存、存为草稿、设置页保存、启动成功 |

- 打开会话、回复、在会话里看、审阅 plan、底部那一条：主页面去对应的地方（同 `IssueNarrow` 的 `toSession`；在 1024px 以上，会话页会换成带着这条会话的 Issue 页）。窗口留在详情。
- 详情里的「编辑」「修改」在窗口里是按钮，按了切到表单，不跳页面。为此 `WorkbenchFrame` 加一个可选的 `editIssue`；没有它时仍是现在的 `Link`。这两处在 `IssueColumn.tsx:369`、`IssueMeta.tsx:157`。
- 详情头部的「启动」「验收通过」等操作照常可用，结果显示在窗口里。
- 表单状态下，如果这个 Issue 已经创建，标题栏有「回到详情」：有没保存的修改就原地先问，用户确认后丢掉修改、回到详情。
- **一处例外：启动被拒、仍是草稿时，留在表单显示原因**。这和页面一样：启动没有发生，原因（设备离线、主设备有改动要确认）要在表单上处理。新建的这时已经存成了草稿，所以这一份换成这个草稿的修改表单。

**标题栏**
- 左边写「新建 Issue · 项目名」，或 Issue 的标题加状态牌。
- 右边：「回到详情」（只在上面说的情况）、「最小化」「取消钉住」。
- 取消钉住时，如果表单里有没保存的修改，就在标题栏里原地问「取消钉住会丢掉没保存的修改」，给「丢掉」「留着」，不用模态框。
- 提交途中这几个按钮都不能按，换格也不行。

**右侧窄条**
- 有钉住的条目时才出现：`fixed right-0`，在顶部横幅之下到底部，宽 `w-10`。
- `AppLayout` 只给 `<Outlet/>` 外面包一层，加 `pr-10` 让出位置；横幅仍然铺满整个宽度。
- 条目是竖排小字（`[writing-mode:vertical-rl]`，参照 `WorkbenchPage.tsx:358` 的 `SessionStrip`），从底部往上叠，最新的在最上面。
- 每格写 Issue 的标题：表单状态取正在写的，详情状态取读到的；新建且还没写标题时写「新建 Issue」。表单里有没保存的修改时，加一个小方块标记（DESIGN 规定圆形只用于灯）。
- 悬停或聚焦时弹出 Tooltip：完整标题、项目、Issue 的状态、现在是详情还是表单、有没有没保存的修改，以及「在别处改过」。
  - Tooltip 里的内容同样放进这一格的 `aria-label`，标题栏里也能看到，不违反「Don't hide anything behind hover」。
- 窄条是 `<nav aria-label="钉住的 Issue">`。各格带 `aria-expanded` 和 `aria-controls`；页面正显示的那一格是 `aria-current`。
- 写不进浏览器存储时，窄条顶部显示一个提醒格。

**浮动窗口的外观和操作**
- 位置：`fixed`，贴在窄条左边，从顶部横幅之下到底部，`z-40`，所以表单里 z-50 的菜单、弹层仍能盖在它上面。
- 外观：1px `border-panel-edge`，没有阴影。DESIGN.md 补一条：这个窗口是「Flat」的例外。
- 同一时刻只展开一个窗口；点另一格就换成那一份。
- 标题栏 `shrink-0`，内容区自己滚动。表单底部的按钮条用 `mt-auto sticky bottom-0`，表单很短时按钮也贴在窗口底部。
- 宽度
  - 默认 480px，和 Issue 页的会话栏一样宽，所以在 Issue 页上正好盖住会话栏，露出 Issue 栏。
  - 拖左边缘调整：用 pointer capture；`role="separator"`；方向键每次 16px，Shift 加方向键每次 64px，Home 和 End 到两头。
  - 范围是 420（Workbench 里 Issue 栏的最小宽度）到「视口宽 − 40 − 320」。宽度存进浏览器；视口变窄时只临时收窄，不改存下的值。
- 焦点
  - 打开窗口：聚焦窗口标题，窗口是 `role="dialog" aria-modal="false"`。
  - 最小化：回到这一格。
  - 取消钉住：到下一格，没有了就回到打开窗口前聚焦的元素。
- Esc 最小化，但不处理已被 `defaultPrevented` 的 Esc，因为 Radix 的弹层自己会关。

**钉住之后 Issue 变了**
- 表单状态下，草稿在别处启动了或已经结束：窗口换到详情，并提示「钉住时没保存的标题和描述不会再生效」。同时把那段文字放在可展开的只读框里，方便复制。
- 表单状态下，Issue 在别处被改过（`updatedAt` 比进入表单时记下的新）：提示「保存会用这里的内容覆盖」。
- 读不到或已删除：显示 `IssueUnread`，可以取消钉住。

**持久化**
- localStorage，键名 `vibench.form-dock.v1:local`；托管页面用 `…:host:<hostId>`，因为一个浏览器可以配对多台主机。
- 每一条存：
  - `issueId`；还没创建的存 `projectId`。
  - 现在的状态（详情还是表单）。
  - 表单状态时还存：标题、描述、额外验收要求、设备、Agent、工作区、plan mode、依赖、接力行、运行方式、上传完的附件（带上传时间）、进入表单时的基准（`opening`、`base`）。
- 窗口宽度也存。
- 读出来时逐项校验，坏掉的那一项回到默认，坏掉的整条就丢弃，做法同 `lib/workbench-layout.ts`。
- 刷新时还在上传的附件会丢，描述里的占位符成了普通文字，和现在的刷新前交接一样。
- 上传超过约 23 小时的附件显示为失败，写「上传已超过 24 小时，Server 不再保留：删掉后重新添加」。没有文件可以重传，所以 `AttachmentStrip.tsx:98` 的「重试」只在 `item.file` 存在时出现。
- 多个标签页：每条记录按 `updatedAt` 以后写的为准，取消钉住的条目留墓碑。
  - `storage` 事件只更新本页没有展开的条目，免得打字时光标乱跳。
  - 两个标签页同时改同一份，后写的为准，记进 known-issues。
- **退出登录、忘掉主机时清空**（和问题草稿、刷新草稿一致）。这一点和「一直存在」有冲突，请在批注里确认。
- 写入：改动后防抖再写，切到后台和 `pagehide` 时立即写。

## 实现（按顺序，逻辑先写测试）

1. **先存 plan**：把本计划存为 `kb/plans/2026-11-06-pinned-issues.md`（/kb）。
2. **`src/lib/form-dock.ts` + `test/form-dock.test.ts`（先写测试）**
   - 条目类型：`issueId` 或 `projectId`；`view` 是 detail 或 form；form 下 `body` 是 issue 或 settings，另有 `opening`、`base`、`startError`；还有 `updatedAt`。
   - 逐项校验的 `readDock`，`FollowUpForm` 逐行校验，坏的回到 `followUpForm()`。
   - 合并另一个标签页写下的数据：`mergeDock`，按 `updatedAt` 取较新的，并处理墓碑。
   - 状态转换：pin（adopt 页面的 handle）、open、minimize、unpin、toDetail（保存后，新建的这时补上 `issueId`）、toForm（在详情里编辑）、reseed（启动被拒）、goneStale（草稿在别处启动了）。
   - `clampWidth`、`chipLabel`、`chipDetails`、`isRewritten`、`uploadExpired`。
3. **`src/features/form-dock/draft-handle.ts`**
   - `createDraftHandle(seed)` 是一个小的外部 store，有 `get`、`set(updater)`、`watch`，另带内存里的旁表（File、objectURL）。创建时没有副作用，所以 StrictMode 多建的那一份直接丢掉也没事。
   - `useDraftField(handle, key)` 基于 `useSyncExternalStore`，可以直接替换 `useState`，同样接受 updater 函数。
   - objectURL 的回收：页面卸载时 `release` 用 `setTimeout(0)` 延后；如果被 dock 接手或重新挂载，就取消这次回收。
4. **`src/features/form-dock/dock-store.ts`**：`createFormDock(storage, listen)`，负责条目、展开的是哪个、宽度、焦点请求、写入、`storage` 事件、`clear`。配 node 测试。
5. **`use-attachment-draft.ts`**：数据改存在 handle 里（`latest.current` 换成 `handle.get()`），上传完成时写进 handle，所以页面卸载后上传也能接着完成。`AttachmentDraft` 的接口不变，`AttachmentStrip` 不用改（只有上面「重试」那一处）。跑 `STORIES=IssueAttachments`。
6. **拆表单**
   - `IssueForm`、`EditDraft`、`StartedSettings` 搬到 `src/features/issue-form/IssueForm.tsx`，`pages/IssueFormPage.tsx` 只剩路由外壳（`TopBar`、钉住按钮、绑定 handle）。
   - `useState` 换成 `useDraftField`：`IssueFormPage.tsx:233/252/253` 和 `:95-98`。
   - 新增 `startError` 和 `place: 'page' | 'window'` 两个 prop。窗口里外层不用 `<main>`，也不用 `PageLoading`。
   - `plan-mode`（`:511/516`）和 `preview-heading`（`:616`）改用 `useId`，因为页面和窗口可能同时有一份表单。
   - 只给没绑定 dock 的 handle 保留 `useHandedOverDraft` 和 `useReloadDraft`。
   - 这一步之后 `STORIES=IssueFormPage`、`STORIES=VersionBanner` 不改断言也要全过。可以在这里提交一次。
7. **`use-issue-submission.ts`**：提交成功后做什么改由调用方传入（`outcome`），页面的行为作为默认值。窗口传的处理只改 dock 的状态：保存或启动成功就到详情，启动被拒就 reseed，不碰主页面。
8. **窗口里的详情**
   - 把 `IssuePage.tsx` 里 `IssueNarrow` 的框架（`useIssuePageFrame` 加 `toSession` 那组覆盖）抽成 `features/issue/` 里一个可复用的 hook，`IssueNarrow` 和窗口共用。
   - 窗口这份另外传 `editIssue`，并且不读路由里的 `toPending`。
   - `WorkbenchFrame` 加可选的 `editIssue`；`IssueColumn.tsx:369`、`IssueMeta.tsx:157` 有它就渲染成按钮。
   - 跑 `STORIES=IssuePage`、`STORIES=IssueColumn`。
9. **`src/components/ui/tooltip.tsx`**：包一层 radix Tooltip，平面、有边框、没有阴影，同时出现在 DESIGN.md 里。
10. **runtime**
    - `app/runtime.ts` 建 `dock`，在 `startRuntime` 里按 local 或 hosted 打开对应的键。
    - `use-logout.ts`、`forgetHost` 里清空。
    - `storybook/runtime.ts` 导出假的 dock；`.storybook/preview.tsx` 的 `beforeEach` 调 `dock.reset()`，清内存也清键。
11. **`src/features/form-dock/FormDock.tsx`**（窄条、窗口、标题栏、`use-window-width.ts`）
    - 挂进 `AppLayout` 已登录的那个分支，包住 `<Outlet/>`。
    - 窗口内容用 `lazy()` 加载表单和详情，和路由共用 chunk。
12. **钉住按钮**：放进两种表单的第一行，并处理修改页和已钉住条目的关系（见上文）。
13. **文档**
    - `kb/docs/web/workbench.md`：新增「钉在右侧」一节，补「附件」「布局记忆」和「代码在哪」。
    - `kb/docs/web/data.md`：草稿交接的表里加一行。
    - `kb/docs/glossary.md`：加「钉住」，代码名 dock，并和「草稿」、Workbench 的 `pinned` 分开说明。
    - `kb/docs/storybook.md`：写明 dock 要在 `beforeEach` 里重置。
    - `apps/web/DESIGN.md`：Tooltip，以及窗口是「Flat」的例外。
    - `kb/known-issues.md`：两个标签页同时改同一份；刷新时上传中的附件会丢。

## 验证

- **逻辑**：`pnpm test:logic test/form-dock.test.ts`，以及 handle 和 store 的测试。
- **故事**：新建 `src/features/form-dock/FormDock.stories.tsx`（`页面/钉住的 Issue`，桌面视口），每个都写断言。
  - 从新建页钉住后退回项目页，焦点在新的那一格。
  - 低于 1024px 时没有钉住按钮。
  - 打开、换格、最小化时焦点去哪里。
  - 在窗口里新建并存为草稿：窗口换成这个草稿的详情，标题也跟着变。
  - 在窗口里启动成功：窗口留在详情，显示进行中。
  - 启动被拒：留在表单，显示原因。
  - 在窗口的详情里按「编辑」切到表单，再「回到详情」：有修改时先原地问。
  - 详情里的「打开会话」让主页面去那条会话，窗口不动。
  - 取消钉住前原地确认，取消后窄条里没有这一格。
  - 草稿在别处被启动（推送），表单换成详情并提示。
  - Issue 在别处被改过。
  - 钉住后再打开它的修改页（表单状态、详情状态各一个）。
  - 刷新后恢复，包括过期的附件。
  - 钉住之后附件才传完（`holdResponse`）。
  - 菜单盖在窗口之上（`elementFromPoint`）。
  - Tooltip 在聚焦时出现。
  - 用键盘调宽并保存下来。
- **原有故事**：`IssueFormPage`、`IssueAttachments`、`IssuePage`、`IssueColumn`，以及 `VersionBanner` 的「刷新后」系列，断言不改，全部要过。
- **真实鼠标拖动**：`test/form-dock-drag.test.tsx`，照 `test/workbench-drag.test.tsx` 用 CDP 拖。
- **StrictMode**：`test/form-dock-strict.test.tsx`，在 `<StrictMode>` 里钉一次，只出现一格，缩略图还在。
- **收尾**：`pnpm typecheck`，然后 `apps/web` 里跑一次全量 `pnpm test`。
- **截图**：Storybook 里浅色和深色各截一组，放进 `tmp/2026-11-06-pinned-issues/`。
- **真实数据**：用 `pnpm stack` 起环境，手动走一遍：新建时钉住 → 看别的 Issue → 展开 → 调宽 → 存草稿后变成详情 → 编辑 → 启动 → 刷新后还在 → 取消钉住。
