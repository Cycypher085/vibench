---
created: 2026-12-14
tags:
  - coordinator
  - web
  - read-position
---

# 桌面写已读位置

[走查修复总 plan](index.md) 的第 3 期。只改 Web，不改接口。

## PRD

### 背景

手机首页的「等你处理」里有一种待办叫「Router 已回复」：事情停下来了，Router 给了一条回复，你还没读。读没读，看的是这个 Coordinator 的已读位置（读到 Thread 的第几条），一个用户在所有浏览器上共用一份。

2026-12-14 走查发现：在电脑的三栏工作页上读过 Router 的回复，手机首页的「Router 已回复」还在。原因是只有手机布局会记已读位置，桌面完全不记。

最初的设计就是几个浏览器共用（`kb/plans/coordinator/http-and-push.md`「上次看到哪」：「一个 Server 只有一个用户，几个浏览器共用这一行，这正是要的」）。手机版那一期把范围划在手机，桌面这一半没有人接；找不到「有意不让桌面记」的决定。

直接让桌面照手机的条件去记，有一个问题：电脑上的工作页常常开着放在大屏幕上，窗口看得见，人不在。那样人离开时到的回复会被记成读过，手机上的待办就没了，而手机版要解决的正是「离开一会儿，拿起手机就能找到要自己做的决定」。所以桌面要多一个条件：人在。

### 目标

在电脑上真的读过的回复，手机上不再列为待办；人不在电脑前时到的回复，手机上照样列出来。

### 功能与交互

**1. 桌面布局下，人在的时候记已读位置**

- 记的规则和手机一样：只算可见区域里实际画出来的消息；一条候选回复的正文没有出现在可见区域里，就不会被记成读过；被对话框或菜单盖住的不算。
- 「人在」要三条同时成立：
  - 页面在前台（没有被切到别的标签页，窗口没有最小化）；
  - 这个窗口有焦点（你正在用它，不是在用别的应用）；
  - 最近 60 秒里在这个页面上动过：移动或点击鼠标、按键、滚动、触摸，任一种都算。切回这个窗口、切回这个标签页，本身也算动了一次；刚打开页面时也算。
- 人回来时马上补记：窗口重新得到焦点、切回这个标签页，或者隔了 60 秒以上后第一次有操作，页面立刻按当时可见的内容核对一次。
- 关掉盖着 Thread 的对话框或菜单之后，也马上核对一次。
- 断线时不记；请求失败不反复重发，回到前台或重连后再核对（和手机一样）。

**2. 结果**

- 手机首页对应的「Router 已回复」消失，「等你处理」的总数减一。
- 手机那边什么时候看到：已读位置不推送。手机回到前台时马上读一次；首页一直开在前台的话，最多 30 秒后跟上。平时是在电脑上读完再拿起手机，拿起来就已经是新的。
- 手机下次打开这个 Coordinator，「上次看到这里」的分界线落在电脑上读到的位置。
- 已经弹出的通知不会因为读过而收回。
- 电脑这边看不出变化：这一期桌面不画「上次看到这里」的线，打开时仍然停在 Thread 末尾（见「不做的事」）。

**3. 不变的**

- 手机布局的规则不变（页面在前台、在线、没有面板盖着就算），不加「最近动过」的条件：从推送点进来只读不碰屏幕，也该记成读过。
- 把电脑上的窗口缩到手机宽度（小于 768）时用的是手机布局，按手机的规则。
- Deck 上项目的未读是另一套，不受影响。

### 不做的事

- 桌面不画「上次看到这里」的分界线，打开时不停在上次的位置。
- 桌面不认通知地址里的「落到那条回复」（`?reply=`），仍停在末尾。
- 不改已读位置的接口和存法，不改通知。
- 不给已读位置加推送。只有两个窗口同时开在前台时才看得到那最多 30 秒的延迟。
- 不做「读过就收回已经弹出的通知」。

### 验收标准

用两个 Chrome 窗口、同一个账号：一个 1280 宽开工作页，一个 390 宽开首页。下面每次说「手机首页上还在 / 没有了」，都是把 390 宽的首页刷新一次之后看到的（不刷新就等最多 30 秒）。

1. 桌面工作页开着、窗口有焦点、刚动过鼠标：一条事情停下来的 Router 回复出现在可见区域里。手机首页上对应的「Router 已回复」没有了，总数减一。
2. 同样的页面，60 秒以上没有任何操作后回复才到：手机首页上还在。之后在桌面窗口动一下鼠标：没有了。
3. 窗口没有焦点（在用别的应用）时回复到：还在。点回这个窗口，不做别的：没有了。
4. 页面在后台标签页时回复到：还在。切回这个标签页，不做别的：没有了。
5. Thread 往上翻着、新回复不在可见区域里：还在。滚到看得见回复的正文：没有了。
6. 标题菜单或别的对话框开着、盖住了回复时回复到：还在。关掉它：没有了。
7. 手机布局（390 宽）下，现有的已读行为不变：打开工作屏、回复在可见区域里，不碰屏幕也会记成读过。
8. 桌面记过之后，在手机宽度下打开这个 Coordinator，「上次看到这里」落在桌面读到的位置。

## Tech Design

### 方案

- **把「记已读」从手机的 hook 里分出来，桌面和手机共用**。现在 `use-mobile-reading.ts` 一个 hook 做三件事：画「上次看到这里」的标记、打开时定位、按可见的消息上报。只把第三件（上报）抽成一个共用的 hook，前两件留在手机。两边的差别只有「什么时候允许上报」：手机是在线、没有面板盖着；桌面是在线、人在。
- **桌面上报要的东西从页面传下来**。手机的这些（哪个 Coordinator、连着没有、候选回复和已读位置）是跟着手机那份状态带进 Thread 的，桌面的 Thread 里没有。工作页的组件只管显示，故事里不接数据同步；所以由 `pages/CoordinatorPage.tsx` 在桌面布局下多传一项可选的给 Thread，没传就不上报。故事和别的只显示的地方不受影响。
- **「人在」做成一个小模块，时间和焦点都从外面给**。它记最后一次操作的时刻，回答「现在人在不在」，在「从不在变成在」时通知一次，另外在每次点击和按键时通知一次（可能刚关掉了盖着 Thread 的东西）。鼠标移动不触发核对：核对要量 Thread 里每条消息的位置，鼠标一直动的时候每 250 毫秒量一次太费。人一直在的时候，现有的触发（来了新记录、滚动、尺寸变化）已经够了。
- **按布局分，不按设备分**。桌面布局（三栏）用「人在」的条件，手机布局用原来的条件。这样电脑上用 Chrome 模拟手机宽度测到的，就是手机上的行为。

### 数据变动

无。已读位置仍是 `crd_read_marks` 里每个用户、每个 Coordinator 一行。

### 接口变动

不改 HTTP 接口，仍用 `PUT /api/coordinators/:id/read`（同一用户所有登录取最大值，不增加 rev、不写 Thread、不推送）。`API_VERSION` 不变。

Web 内部的形状，名字可以按代码习惯调整：

- `features/coordinator/` 加一个共用的 hook，做现在 `use-mobile-reading.ts` 最后一个 effect 和它前面那个「变了就再看一次」的 effect 做的事：

  ```ts
  /** What a page gives the Thread so that reading is reported. Absent: nothing is reported (stories, display only). */
  export interface ReadMark {
    id: string;
    /** The push channel is open. */
    connected: boolean;
    /** The settled reply and the mark as last known: a change in either asks for another look. */
    settledSeq: number | null;
    readSeq: number | null;
  }

  /** Reports how far the user has read: the messages actually readable in `scroll`, while `allowed()` holds. */
  export function useThreadRead(
    scroll: RefObject<HTMLElement | null>,
    mark: ReadMark | undefined,
    entries: readonly ThreadEntry[],
    options: { allowed: () => boolean; recheck?: (run: () => void) => () => void },
  ): void;
  ```

  `allowed` 在每次要上报前问一次；`recheck` 让调用方在自己的时机要求再核对一次，返回取消订阅的函数。上报时用的摘要仍然是当场从缓存里读的最新一份，`settledSeq` 和 `readSeq` 只用来触发再看。
- 工作页的数据（`CoordinatorWorkPage.tsx` 的 `CoordinatorWork`）和 `ThreadColumn` 的 Props 各加一项可选的 `readMark?: ReadMark`，由 `pages/CoordinatorPage.tsx` 在桌面布局下给。
- `lib/` 加「人在」的逻辑，时间、焦点和监听的对象都从外面给（照 `lib/catch-up.ts` 的 `startCatchUp` 把 `document` 当参数传的做法）：

  ```ts
  export const PRESENCE_MS = 60_000;
  /** Present: the page is visible, the window has focus, and something was done within PRESENCE_MS. */
  export function present(state: { visible: boolean; focused: boolean; lastActivity: number }, now: number): boolean;

  /** Watches for the user. `back`: they returned after being away. `acted`: a click or a key press. */
  export function watchPresence(
    sources: { now: () => number; focused: () => boolean; page: PageLike; win: WindowLike },
    on: { back: () => void; acted: () => void },
  ): { present: () => boolean; stop: () => void };
  ```

### 风险与待定

- ❓ **「人在」的判定**：页面在前台、窗口有焦点、最近 60 秒有过鼠标、键盘、滚动或触摸；切回这个窗口或标签页、刚打开页面，本身算一次操作。60 秒是讨论里说的例子。要改的话：调长（例如 2 分钟），读长回复时不容易漏记，但人刚走开时到的回复更容易被误记；调短反过来。我倾向 60 秒：漏记的代价小（回来动一下就补上），误记的代价是手机上少一条该看的待办。
- ❓ **这一期的范围：只让桌面记已读，不画线、不定位、不认 `?reply=`**。讨论时留了一句「方案里说明桌面要不要同时补上『上次看到这里』的线和通知的落点」。我倾向这一期不做，理由：
  - 走查发现的问题（电脑读过、手机还列着）只要桌面记已读就解决了。
  - 分界线和「打开时停在上次的位置」会改变桌面打开工作页的样子（现在停在末尾并跟随新内容），最初的画稿说明里写了要有（`kb/docs/coordinator/ui/02-work.md`：「打开时 Thread 停在『上次看到这里』」），但桌面从来没做过，值得单独看一次效果再定。
  - 通知点开落到那条回复，是通知这条线上的缺口（`kb/docs/web/notifications.md`：「桌面还不认这个参数，停在末尾」），和已读没有先后关系。
  - 备选：三样一起做。手机的定位和标记逻辑可以复用，改动大约多一倍，桌面打开工作页的行为会变。要做的话建议另开一期。
- **已读位置不推送，别的窗口不是马上跟上**：`PUT …/read` 之后只有发请求的这个标签页改自己的缓存；别的窗口靠定时重读（`lib/catch-up.ts`：回到前台马上读一次，可见时每 30 秒一次）。这一期不加推送：加推送是改 Server 和接口版本，换来的只是两个窗口同时在前台时少等几十秒。验收标准按这个现实写。
- **桌面和手机用同一套「可读」的判断**：`use-mobile-reading.ts` 的 `readable` 靠 Thread 里的 `data-anchor` 和 `document.elementFromPoint` 判断一条消息是不是真的看得见。桌面的 Thread 是同一个组件，标记都在；桌面上盖住 Thread 的是对话框和弹出菜单，`elementFromPoint` 会挡掉。关掉它们不引起滚动和尺寸变化，所以要靠点击和按键触发的那一次核对。
- **几个标签页同时开着**：各自上报，Server 取最大值，不冲突。没有焦点的那个不满足「人在」，不会上报。
- **窄一点的桌面窗口**：768 以上都是桌面布局，都按「人在」的条件；小于 768 是手机布局。跨断点拉动窗口时两套条件切换，hook 要跟着换，不能两套同时上报。
- **焦点在 DevTools 里时 `document.hasFocus()` 是假**：手动验证时桌面那个窗口不要开着 DevTools 操作，否则一直算人不在。自动测试里被测页面可能在 iframe 里，焦点也不一定在它身上，所以焦点和时间一样从外面给，不读真实的。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- **唯一的上报处**：`apps/web/src/features/coordinator/use-mobile-reading.ts` 末尾的 effect，调 `sync.coordinators.markRead(id, through)`。它在 `ThreadColumn.tsx` 213 行被调用（`useMobileReading(scroll, mobile, entries, follow.hold)`），`mobile` 只有手机布局才有；桌面上 `id` 是空的，effect 直接返回。
- **上报的做法**：`readable(root, candidate)` 量出可见区域里实际看得见的记录的 `seq`；`lib/coordinator-mobile.ts` 的 `readThrough(summary, visible, foreground, covered)` 算出可以推进到哪（候选回复的正文没看见时最多推进到它前一条）；每 250 毫秒至多合并上报一次，同一时刻最多一个请求在途。上报时的摘要是当场读的（`sync.coordinators.detail(id)`）。
- **再核对的触发有三处**：effect 里的滚动、尺寸变化、`visibilitychange`；effect 的依赖（`covered`、`connected` 变了会重新订阅并马上核对一次，手机上面板关掉就是靠这个）；effect 外面 100–102 行，`entries`、`settledReply?.seq`、`readSeq` 变了时调一次。抽出来时三处都要带走。
- **手机要的东西都在 `mobile` 上**：`mobile.summary`（`id`、`settledReply`、`readSeq`）、`mobile.connected`（`use-mobile-work.ts` 54 行，`useStreamState() === 'open'`）、`mobile.layer`、`mobile.unavailable`。`mobile` 是 `pages/CoordinatorPage.tsx` 115–121 行建的。桌面的 `ThreadColumn`（Props 在 120–148 行）和 `CoordinatorWork`（`CoordinatorWorkPage.tsx` 41 行起）里没有 `id`、摘要和连接状态；`CoordinatorWorkPage` 只管显示，注释写明数据由渲染它的一方拿着。
- **同一个 hook 里的另外两件事**（这一期不动）：给已读位置那条记录打 `data-last-read` 标记（「上次看到这里」的线）；打开时把 Thread 定位到 `?reply=` 或打开时的已读位置。上报前有一个只属于手机的条件：定位还没完成时不报。
- **谁用已读位置**：手机首页的待办（`lib/coordinator-mobile.ts` 的 `mobileInbox`：`settledReply.seq > (readSeq ?? 0)` 的才列）。Server 只在读摘要和全貌时带出 `readSeq`，发通知不看它。
- **别的窗口什么时候跟上**：`lib/coordinator-sync.ts` 的 `markRead` 只改这个标签页的缓存；`lib/catch-up.ts` 的 `CATCH_UP_MS` 是 30 秒。
- **文档**：`kb/docs/web/data.md`「Coordinator 页面」的「手机阅读位置」「已读同步」两条；`kb/docs/server-api.md` 里 `PUT /api/coordinators/:id/read` 的一行；`kb/plans/coordinator/index.md`「剩余工作」第 1 条写「已读和手机布局已由 D Alt 1 的 plan 交付」，实际只交付了手机这一半。
- 审阅时提到 100–102 行那个 effect 的依赖里没有 `mobile?.unavailable`。这一期只搬不改行为；搬的时候确认有问题就单独报告。

### 逻辑变动

- `lib/`（新文件）：`present`、`PRESENCE_MS`、`watchPresence`。
  - 最后一次操作的时刻的初值：开始监听时页面可见而且有焦点，取当时的时间；否则取负无穷。
  - 算一次操作的：文档上的 `pointermove`、`pointerdown`、`keydown`、`wheel`、`touchstart` 和捕获阶段的 `scroll`；窗口的 `focus`；`visibilitychange` 变成可见。后两种要先把时刻更新成现在再判断，否则离开超过 60 秒后切回来仍然算不在。
  - `back`：一次操作到来时，之前是「不在」（超过 60 秒、没有焦点或不可见），更新之后是「在」，调一次。
  - `acted`：每次 `pointerdown` 和 `keydown` 调一次。`pointermove`、`wheel`、`scroll` 不调。
  - 监听都用 `passive`，事件里只更新时刻和调这两个回调。
- `features/coordinator/`：
  - 新的共用 hook（上面的 `useThreadRead`）：把 `use-mobile-reading.ts` 里的 `readable`、最后那个 effect 和 100–102 行的触发搬过来，允许条件换成传进来的 `allowed`。
  - `use-mobile-reading.ts`：保留标记和定位；上报改成调共用 hook，`mark` 从 `mobile` 拼，`allowed` 是原来的条件（没有面板层、已经定位完）。面板层变了要再核对一次，接到 `recheck` 上。行为不变。
  - `ThreadColumn.tsx`：有 `mobile` 用手机那一套；没有 `mobile` 而有 `readMark` 时调共用 hook，`allowed` 是「人在」，`recheck` 接 `watchPresence` 的 `back` 和 `acted`。两套不同时生效。
  - `CoordinatorWorkPage.tsx`：把 `readMark` 原样传给 `ThreadColumn`。
- `pages/CoordinatorPage.tsx`：桌面布局下拼 `readMark`（`id`、`useStreamState() === 'open'`、摘要里的候选回复和已读位置）传下去；手机布局不传。
- 不改 `readThrough`，不改 `sync.coordinators.markRead`。

**实现时的调整**（2026-12-15，wf-p3-ui）：

- 算一次操作的事件去掉了 `scroll`：Thread 来了新内容会自己滚到末尾（跟随），捕获阶段的 `scroll` 会把它当成人在，验收 2 就不成立。人滚动是从滚轮、按键、触摸或点滚动条开始的，这几种都在。`pointermove` 只算真的移动了的（`movementX`、`movementY` 不全为 0），页面在静止的指针下移动不算。
- 「之前是不在」按最近一次看到的页面和焦点判断，另外监听窗口的 `blur`：`focus` 到来时窗口已经有焦点了，只看当时的状态会以为一直都在，离开不到 60 秒切回来就不会马上补记（验收 3）。
- `readMark` 只加在 `CoordinatorWork` 上，`ThreadColumn` 从 `work.readMark` 取：它本来就拿着整份 `work`，不另加一项 Props。
- 时钟和焦点由 runtime 给（`app/runtime.ts` 的 `userClock`：`Date.now()`、`document.hasFocus()`）；故事和浏览器测试的 runtime 换成可控的（`ahead` 把时钟往后拨，`focus` 拿走焦点），每个故事开始前复位。
- 共用 hook 叫 `useThreadRead`（`use-thread-read.ts`），桌面那一层是 `use-desktop-reading.ts`；`recheck` 由 `useRechecks()` 给。手机的「面板层变了」和「定位目标变了」都接到 `recheck` 上。
- 每次重渲染 `entries` 都是新数组，「变了就再看一次」那个 effect 实际上每次重渲染都会触发（原来手机就是这样，搬过来没改）；量位置之前先看 Thread 最后一条是否比已读位置新，挡掉大多数。
- `acted` 引起的核对在打字时最多每 250 毫秒一次。量位置之前先看有没有可推进的（Thread 最后一条不比已读位置新就不量），省掉大多数。
- 审阅返工（2026-12-15，wf-p3-fix，P3-01）：原先上报失败只清掉「在途」，推送还在线时每次按键都会再交同一个位置。现在桌面记下失败的位置，同一个位置不再发，等位置前进、人回来（`back`）或重连（effect 重建）才再发；不做退避。手机的失败重试是原有行为，没给 `retry`，不变。

### 实施步骤

- [x] `present`：先写单元测试（三条各缺一条都不算在；正好 60 秒算在，多 1 毫秒不算），时间用参数给。
- [x] `watchPresence`：单元测试，时间、焦点、页面和窗口都用假的。初值的两种情形；离开超过 60 秒后 `focus` 回来算在，并调 `back`；`visibilitychange` 变成可见同样；人在的时候连着操作不反复调 `back`；`pointerdown`、`keydown` 调 `acted`，`pointermove` 不调。
- [x] 抽出共用的上报 hook，手机改成调它。跑现有的手机测试和故事（`coordinator-mobile.test.ts`、`STORIES=CoordinatorMobile pnpm test:stories`），行为不变；其中「关掉面板后记成读过」那一类断言要还在过。
- [x] 桌面接入：`CoordinatorPage.tsx` 传 `readMark`，`ThreadColumn.tsx` 接「人在」。浏览器测试（`apps/web/test/*.test.tsx`，用假 Server 记下收到的 `PUT …/read`）：桌面宽度下有焦点、刚有操作、回复可见时上报；把时间往后拨过 60 秒后来了新回复不上报，随后一次操作后上报；没有焦点时不上报，焦点回来后上报；盖着 Thread 的菜单开着时不上报，关掉后上报；没传 `readMark` 时不上报。时间和焦点都注入，不用全局的假时钟，不等真实的时间。
- [ ] （由 wf-p3-verify 做）手动看一次（Chrome 两个窗口，一个 1280 宽，一个 390 宽，同一个账号）：按验收标准 1–6、8 各走一次，截图或记下结果。桌面那个窗口不开 DevTools。
- [x] 文档：`kb/docs/web/data.md` 把「手机阅读位置」里上报的部分改成两种布局各自的条件，「已读同步」补一句桌面也写、别的窗口最多 30 秒后跟上；`kb/plans/coordinator/index.md`「剩余工作」第 1 条改成和实际一致（已读的桌面这一半由这一期交付）。
- [x] 收尾：根目录 `pnpm test --changed`、`pnpm typecheck`、`STORIES=CoordinatorMobile pnpm test:stories`，按打印的核对项逐项核对；提交带 `Verified:` 尾注。

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 1、2、3、6 | 浏览器测试（注入时间和焦点、假 Server）；手动两个窗口各看一次 |
| 4、5 | 手动；4 的「切回来算一次操作」有 `watchPresence` 的单元测试，5 的「没看见正文不推进」已有 `readThrough` 的单元测试 |
| 7 | 现有的手机测试和故事不变 |
| 8 | 手动：桌面读过后在 390 宽下打开 |

可靠性清单按 diff 对：R3（和时间有关的测试用假时钟，不 sleep）、R9（跨断点时 hook 的切换）、R10（靠量出来的可见区域，测试里先量完再改尺寸）会命中。

真机不用测这一期：没有手机特有的东西。
