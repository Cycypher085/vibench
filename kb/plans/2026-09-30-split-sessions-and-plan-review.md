---
created: 2026-09-30
tags:
  - refactor
  - server
  - web
  - sessions
  - plan-review
  - plan
---

# 任务说明：拆分 `sessions.ts` 和 `PlanReview.tsx`

> 执行者：在当前 checkout 的 master 上工作，不开 worktree，不开分支。**两部分顺序做，不同时做（用户决定）**：先做第一部分（Server），验证通过并提交后，再做第二部分（Web）。
>
> 写这份说明的是统筹会话（Opus）。方案经过一次独立评审（Fable），评审提出的改动已经并入。标明"用户决定"的是用户 2026-09-30 定的，其余是我定的；你有依据认为我定错了，照你认为对的做，并在会话总结里写明。
>
> 开始前阅读：`AGENTS.md`。做 Server 部分另读 `apps/server/README.md` 的目录说明；做 Web 部分另读 `apps/web/README.md` 和 `kb/docs/storybook.md`（怎么跑故事测试和截图）。
>
> 文中的行号以提交 `8786dd4` 为准。

## 背景

仓库里最长的两个业务源码文件：

- `apps/server/src/domain/sessions.ts`，1100 行。前 607 行是 `SessionService` 类，后面约 490 行是只接收 `tx` 的自由函数，已经用注释分成 launch、reconcile、自动恢复、请求、小工具五段。
- `apps/web/src/features/plan-review/PlanReview.tsx`，655 行。里面有 11 个组件，只有 `PlanReview` 对外导出。

## 目标和约束

这是纯重构：

- **行为不变，对外接口不变。** HTTP 接口、推送的事件、发给 Dispatcher 的命令、渲染出的页面都和现在一样。
- **现有的测试和故事断言不改就能通过。** 唯一新增的断言是第二部分里给 `Executed` 故事补的一条。
- **不借机改别的。** 看到可以改进的地方，记到会话总结里，不要顺手做。下面明确列出的三处去重除外。

## 第一部分：Server，`domain/sessions/`

### 目标布局

用目录，不用 `session-xxx.ts` 前缀（用户决定）。入口叫 `service.ts`，仓库里已有 `auth/service.ts`；不加 `index.ts`。

| 文件 | 内容 | 来自 |
|---|---|---|
| `sessions/service.ts` | `SessionService` 类；对外类型 `StartResult`、`ExecuteResult`、`Page`、`ItemPage`、`EventPage`、`SessionOptions`；`OFFLINE`、`requireCurrent`、`pageCursor` | `sessions.ts` 1–607 行，加 968–974、1096–1100 行 |
| `sessions/launch.ts` | `Launch`、`LaunchOutcome`、`CLEARED_END`、`prepareStart`、`prepareResume`、`prepareExecution`、`finishLaunch` | 609–801 行，去掉下面移到 `writes.ts` 的两个 |
| `sessions/recovery.ts` | `Reconciled`、`reconcileSessions`、`markInterrupted`、`afterCommandFailure`、`claimAutoResume`、`markPendingMessagesUnknown`、`AUTO_RESUME_INTERVAL_MS`、`DELIVERY_UNKNOWN` | 803–938 行 |
| `sessions/requests.ts` | `RequestData`、`requireRequest`、`requirePendingQuestion`、`requirePendingPlan`、`definedReview`、`markExecuted`、`restorePending`、`notPending`、`markAnswered`、`setRequestState` | 940–1040 行，`requireCurrent` 除外 |
| `sessions/writes.ts` | `SessionChanges`、`updateSessionRow`、`updateSession`、`setDelivery`、`messageData`、`markIssueRunning`、`clearIssueError`、`itemCreated`、`itemUpdated`、`sessionUpdated` | 1042–1093 行，加 750–765 行 |
| `sessions/ingest.ts` | 原样移入 | `domain/ingest.ts` |

另外，`errorText`（1079–1081 行）放到 `src/errors.ts`，和 `commandFailed` 在一起。

几点说明：

- **`clearIssueError` 不放 `launch.ts`**：它唯一的调用方是 `SessionService.send`（278 行），不是启动。它和 `markIssueRunning` 一起放 `writes.ts`。
- **`afterCommandFailure` 放 `recovery.ts`**：四个调用方都在类里，但它就是 `markInterrupted` 的一个入口。
- **`ingest.ts` 移进来**：它只被 `sessions.ts` 引用，去重之后还要引用 `writes.ts`。
- **三个 web event 构造函数留在 `writes.ts`，不进 `src/bus.ts`**：只有 `sessions/` 用它们；`devices.ts`、`issues.ts` 是内联写事件的，不要去改。

拆完之后 `sessions/` 里的引用方向是单向的：`service.ts` 引用另外五个，`launch.ts`、`recovery.ts`、`requests.ts`、`ingest.ts` 引用 `writes.ts`，`writes.ts` 只引用目录外面的文件。做完后确认没有反过来的引用。

### 不要碰

`domain/` 下的 `session-view.ts`、`question-answer.ts`、`plan-review.ts`、`prompt.ts`、`queries.ts`、`views.ts`、`text.ts`、`issues.ts`、`devices.ts`、`projects.ts`，以及 `src/bus.ts`。它们被测试、`db/schema.ts`、`cli/` 和 AGENTS.md 引用。

`SessionService` 这一轮不拆成多个类（评审过，见文末「评审过、这次不做的」）。

### 三处去重

**1. `answering` 的防重入。** `answerQuestion`、`revisePlan`、`executePlan` 里"检查、`add`、`finally` 里 `delete`"写了五次（332–335、340–342、371–374、379–380、398–399 行）。收成类里一个私有方法：

```ts
private async answerOnce<T>(sessionId: string, requestId: string, work: () => Promise<T>): Promise<T> {
  const key = `${sessionId} ${requestId}`;
  if (this.answering.has(key)) throw notPending();
  this.answering.add(key);
  try {
    return await work();
  } finally {
    this.answering.delete(key);
  }
}
```

- 调用它的位置在 `requirePendingQuestion` / `requirePendingPlan` **之后**，把后面的校验和投递整段包进去。这样错误的先后顺序不变：对一个 plan 调 `answerQuestion` 仍然先得到 400，而不是 409。
- 用 `try` / `finally` 加 `await`，不用 `.finally()`：`work` 里同步抛错时 key 也要释放，否则这个请求以后一直 409。
- **`reviewPlan` 不用它**。`reviewPlan` 是同步的，只检查、不占用（348 行），保留原来那一行。

**2. `ingest.ts` 里的重复定义。** 它自己的 `itemUpdated`（216 行）和 `SessionChanges`（38 行）改成从 `writes.ts` 引用。175、185、192 行三处内联的 `session.item.created` / `session.item.updated` 可以一并换成构造函数。`ingest.ts` 里的其他逻辑不动。

**3. `markIssueRunning` 和 `clearIssueError`。** 两条 update 语句相同（752–755 和 760–763 行），共用一条。`clearIssueError` 的 `status !== 'error'` 判断保留，`markIssueRunning` 保持无条件。

### 提交顺序

1. **移动文件。** `git mv` 把 `sessions.ts` 移成 `sessions/service.ts`、`ingest.ts` 移成 `sessions/ingest.ts`，同一个提交里改好相对路径（两个文件自己的 import，加 `src/runtime.ts:12` 和 `src/http/app.ts:13`）。内容不改，让 git 认得出是改名。
2. **拆出自由函数**：`launch.ts`、`recovery.ts`、`requests.ts`、`writes.ts`，`errorText` 进 `errors.ts`。只搬不改。
3. **三处去重。**
4. **文档**：`apps/server/README.md:513` 那一行改成按 `sessions/` 下的文件讲（`service.ts` 是命令和读，`launch.ts` 是启动，`recovery.ts` 是 Dispatcher 重启后的核对和自动恢复，`requests.ts` 是提问和 plan 的请求状态，`writes.ts` 写会话和条目并生成推送事件，`ingest.ts` 是一个事件到达后发生的事）。`kb/known-issues.md` 里引用 `apps/server/src/domain/ingest.ts` 的那一处改路径，单独一个 `docs(kb)` 提交。私有会话归档、`kb/notes/`、`kb/plans/` 是历史记录，不改。

dev 组在运行时，Server 每改一次文件就自动重启；搬文件的中途它会起不来，文件对齐后自己恢复，不用管。

### 验证

- 每个提交之后：在 `apps/server` 里 `pnpm test` 和 `pnpm typecheck`。并发拒绝已经有测试守着：`answer-request.test.ts` 的"同一个请求同时提交两次"，`plan-review-requests.test.ts` 的"同时发两次""执行和发送批注同时""同时执行两次""批注正在发给 claude 时：409"。
- 四个提交都做完之后：根目录 `pnpm test`、`pnpm typecheck`；在 `apps/e2e` 里跑一次 `pnpm e2e`（约 3 分钟，用真实的 claude，前提见 `apps/e2e/README.md`）。
- **不做浏览器验收走查（用户决定）。** `kb/docs/acceptance.md` 的表没有"纯重构"这一行，这次以测试和联调检查为准。

## 第二部分：Web，`features/plan-review/`

### 约束

渲染出的 DOM 结构、className、aria 属性、组件在树里的位置都不变。故事和 `use-plan-annotator.ts` 依赖下面这些，搬的时候一字不改：

- `.plan-doc` 容器（批注库往它上面加 class，它自己的 `className` 永远不变，见 354 行的注释）；弹层留在这个容器里面、`PlanMarkdown` 之后。
- `data-annotation-ui`（391、573 行）和 `NOT_ANNOTATABLE_CLASS`：点在弹层或底部弹窗里不算"点到外面"，靠的是它们。
- `role="dialog"` 加 `aria-label="批注"`（470 行）；`SheetTitle` 的三种文字（583、603、633 行）；`aside` 的 `aria-label="批注和整体意见"`（185 行）；`section` 的 `aria-label="批注列表"`（528 行）；`role="status"`（274 行）。
- `PhoneSheet` 里 `useRef(sheet)` 保留上次内容的写法（564–566 行），和 `!wide &&` 的条件挂载（204 行）。

不加 `useMemo`、`useCallback`：现在 `actions` 每次渲染都是新对象，加了就不算行为不变。

### 第一层：已有的组件搬成文件

| 文件 | 内容 |
|---|---|
| `PhoneSheet.tsx` | `PhoneSheet`、`SheetState` |
| `AnnotationPopup.tsx` | `PopupAt`、`PopupContent`、`PopupCard`、`EDITOR_WIDTH`、`COMPOSE_BUTTON_WIDTH`；对外导出一个 `AnnotationPopup`，即 `PopupAt` 包着 `PopupContent` |
| `OpenedAnnotation.tsx` | `OpenedAnnotation`，弹层和 `PhoneSheet` 共用 |
| `PlanDocument.tsx` | `PlanDocument` |
| `review-actions.ts` | `ReviewActions` 类型 |
| `AnnotationList.tsx`（已有） | 加入 `AnnotationPanel` |

`ShownView` 类型放到 `lib/plan-review.ts`，和 `PlanView` 在一起。新文件里用 `use-plan-annotator.ts` 已经导出的 `PlanAnnotator` 类型，不用 `ReturnType<typeof usePlanAnnotator>`。

### 第二层：从主组件里拆出新组件

- **`ReviewToolbar.tsx`**：`TopBar` 的 `below` 那一块（147–176 行），把 `ActionStrip`、`SaveStatus`、`Afterwards` 收进去。
  - 两个"批注 N"按钮**不是同一个**：等待中那个数的是 `draft.review.annotations.length`，窄屏上无条件显示（151–155 行）；不在等待的那个数的是 `review.annotations.length`，有批注或整体意见时才显示（167–171 行）。只抽出按钮本身（数字和点击），数哪一份、显不显示仍然由两个分支各自决定。
- **`ReviewNotices.tsx`**：`notices` 那一块（119–138 行），连同 `Hint`。
- **`review-actions.ts`** 加一个普通函数 `reviewActions(draft, annotator)`，内容是 95–104 行。它不是 hook，文件名和函数名都不带 `use`。
- **补一条断言**：`apps/web/src/pages/PlanReviewPage.stories.tsx` 的 `Executed` 故事（411 行）加上 `expect(page.queryByRole('button', { name: /^批注 \d+$/ })).toBeNull()`。现在没有断言守着"已执行时窄屏上没有批注数按钮"，按钮的条件写错不会被发现。

### 第三层：`PlanDocument` 不再透传

`PlanDocument` 改成只收 `plan`、`containerRef`、`children`。弹层由 `PlanReview` 作为 children 传进去：`{annotator.popup && <AnnotationPopup … />}`。它不再收 `annotator`、`review`、`wide`、`editable`、`actions`、`onCompose`。

做完后 `PlanReview.tsx` 剩下状态接线和宽、窄两种布局骨架，连同 `REVIEW_WIDE`、`PLATE_TONE`、`shownReview`，约 130 行。

### 提交和验证

- 每层一个提交。每个提交之后在 `apps/web` 里 `pnpm test`（包含故事的断言，要先装过 Chromium，见 `kb/docs/storybook.md`）和 `pnpm typecheck`。
- 故事的断言查不出丢掉的 className。开始第一层之前和第三层做完之后，各截一组图对比：窄屏的 `WithDraft` 故事、窄屏打开批注列表、宽屏的 `WithDraft` 故事。前后应当看不出差别。截图归档到 `tmp/<日期>-split-plan-review/`，路径写进会话总结；截完释放浏览器（`mac-dev-cleanup --only browser --min-age 2`）。
- 不需要联调检查，不需要走查。

## 收尾

- 写会话总结（`/kb ss`）：两部分各做了什么、每次验证的结果、截图目录、过程中看到但没有做的改进。
- `AGENTS.md` 不需要改：它提到的 `prompt.ts`、`question-answer.ts`、`plan-review.ts` 都没有移动。
- 发现新的问题记到 `kb/known-issues.md`。

## 评审过、这次不做的

- **把 `SessionService` 拆成多个类。** 把提问和 plan 那一块拆成 `RequestService`，要把 `send`、`requireAlive`、`requireReachable`、`stopProcess`、`launch` 这些私有方法公开，不值。以后要拆，代价最小的是另一边：`reconcile`、`handleEvent`、`handleInvalidEvent`、`recoverAfterRestart`、`scheduleAutoResume`、`autoResume` 加 `resending`、`resumeQueues` 两个字段，它们只需要已经公开的 `resume()`。
- **宽屏侧栏和手机列表共用一个"整体意见加批注列表"组件。** 两边的差别是宽屏在列表外多包一层带标题的 `section`，共用就要带一个改包裹层的布尔开关，而省下的只有每边十行左右。
- **web event 的构造函数放进 `src/bus.ts`。** 那要连 `devices.ts`、`issues.ts` 的内联写法一起改，才算一个约定，是另一件事。
- **`LaunchOutcome` 换成 gateway 的 `CommandOutcome<'session.start'>`。** 形状相近，可以换，也可以不换。

## 相关

- `kb/known-issues.md`「Web：Plan 审阅的几处简化和没有验证的地方」里有一条评审时读代码发现的缺陷（审阅页在 plan 不在等待时打开、之后又回到等待中，写批注会覆盖 Server 上的草稿）。它和这次重构无关，不要在这里修。
