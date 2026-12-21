---
created: 2026-12-21
tags:
  - coordinator
  - thread
  - design
  - web
---

# Thread：每条都有时间、跳到我的消息、回到最新

## PRD

[打开原型 A74-2](mockups/thread-time-nav.html) · T147 · 用户在 A74-1 上的回答：Q145–Q149

**问题。** 在 Thread 里回溯「什么时间做了什么」做不到。现在只有 Worker 交回、Worker 回合中发来的消息、创建 Worker 三种行（加上 Issue 操作卡片）在鼠标移上去时显示时间，而且只写「14:32」，看昨天的记录分不出是哪天。用户的话、答题的回答、Router 的回复、发给或归档 Worker、工具调用、系统记录都没有时间。另有两个缺口：要回到自己前面说过的某句话，只能手动往上翻；往上翻了以后没有一键回到最新的按钮。`02-work.md` 写了「有新内容」胶囊（D207、D253），代码里只做了读历史页时 dock 里的那行字。

本稿把三件事放在一起做，原有的「时间平时不常显，鼠标移上去才出」不变。桌面和手机都做，手机只有其中一部分（见各节）。

### 时间

- **每一条都能看到时间**，鼠标移上去才出，位置按种类固定，出现时不挪动别的东西：
  - 行（Worker 交回和知会、创建、发给、归档 Worker、工具调用、Worker 对 Issue 和 Task 的操作、系统记录、换会话、直接谈、已取消的消息）：在行尾最右，和 git 事实、「回合中」排在一组。
  - 用户的气泡和答题的回答：在气泡左边，底边对齐。
  - Router 的回复：在回复下面一行，落在块与块之间的空白里，不占高度。
  - 连着的几次调用合成一行，或折成「进行了 5 次调用」时，写第一次的时间。点开卡片后仍是每次一行（已有）。
  - 块里正在显示的「处理中」和停下提示表示现在的状态，不加时间。组卡已经写了等了多久，不变。
- **写法**：今天「14:32」；昨天「昨天 14:32」；今年更早的「12月19日 14:32」；往年带年份。鼠标移到时间上，提示完整的「2026年12月21日 周一 14:32:05」。Recap 出处现有的写法并进同一套规则。
- **时间分隔**（常显，很淡）：
  - 换天时一条日期线：「昨天 · 12月20日 周日」「今天 · 12月21日 周一」，更早的只写日期和周几。已读到的第一块上面也有。
  - 同一天里，一块开始的时刻比上一块最后一条晚 **1 小时以上**（Q147），块上方居中写这一块开始的时刻。夹在块之间的系统记录也按这个规则算。
  - 只看已经读到的条目，往前读出一页后重新算。
- **总是显示时间**：界面设置的「Thread」组加一项，默认关，说明写「不用把鼠标移上去也能看到每条的时间」。存在浏览器里，所有 Coordinator 共用。打开后上面这些时间都常显。手机上气泡的时间改到气泡下面。
- **复制回复**（Q149）：Router 的回复下面，时间后面跟一个复制图标，不写字。鼠标移到回复上或键盘聚焦到图标时出现，提示「复制」，读屏名「复制这条回复」。复制回复的原文（Markdown），成功后约 1.5 秒换成对勾，提示「已复制」。回复太长、只读了开头时不出现复制图标，点「显示全文」读全以后才出现。手机不放这个图标。

### 跳到我的消息

两处共用一份数据，叫「我的消息」：用户在 Thread 里说的话和答题的回答。还在排着的算在内；已取消的、Recap 和 Overview 命令、在 Worker 会话里直接谈的话不算。只包括已经读到的条目。

- **右侧刻度条（只在桌面）**（Q145、Q146）
  - 位置：中栏 Thread 区域的右边缘，在滚动条左边；上到栏头和提醒条的下沿，下到「回到最新」按钮上方。
  - 每句话一条短横线，从上到下按先后，整组在竖直方向居中，平时淡淡显示。正在看的几句颜色深一些，答题的回答带一点琥珀色。
  - 格高 11px，句子多了压到最小 5px，再放不下就只留最近的几句。上面还有没画成刻度的（还没读到，或放不下）时，鼠标移上去后顶上显示「更早」，点了打开「我的消息」列表。
  - 鼠标移上去像 macOS Dock 一样放大：离鼠标最近的那条最长，约 30px，前后渐短。旁边出预览：「你」或「你的回答」、时间、开头三行，有附件写「2 个附件」，@ 直接发出的写「直接发给了 某某」。
  - 点一条，Thread 跳到那句话，停在可见区域顶部往下 24px（和 Recap 出处的跳转一样），描一圈，不再跟随最新。键盘可以 Tab 进来，用上下键选、Enter 跳。
- **「我的消息」列表**
  - 桌面入口：输入框下一行「添加附件」的左边，文字按钮「我的消息」。那一行放不下时（窄到 Recap、Overview 收进「命令」菜单的宽度）只留图标，鼠标移上去提示「我的消息」，不放进「命令」菜单。
  - 桌面打开后从按钮往上弹，宽不超过 460px，焦点在搜索框。手机从标题菜单进入，从底部升起，焦点不进搜索框，不弹出键盘。
  - 内容：按天分段，最新的在最下面，打开时滚到底，选中最近一句。每句写时间、开头两行、附件数和「直接发给了 某某」。顶上的搜索框按原文过滤并标出命中的字，「3 / 11 条」。上面还有没读到的条目时，顶上写「更早的还没读到 · 往前读一页」。
  - 操作：点一句跳过去（同刻度条）并关上列表。桌面用上下键选、Enter 跳、Esc 关。鼠标在列表上移动时，刻度条上对应的那一条同时标出。
  - 没有「放回输入框」（Q149）。

### 回到最新（Q148）

- 离底部超过半屏时，Thread 区域**右下角**出现一个圆形 ↓ 按钮：在刻度条下端，离右边 10px（手机 12px，按钮大一号），在「等你回答」条或输入框上方 16px。回到离底部 24px 以内时消失。
- 离开底部期间来了新内容（不算你自己发的），按钮变成蓝色「↓ 有新内容」。点了直接到底，恢复跟随。
- 读历史页（后面还有没读到的）时，它一直是「有新内容」，点了读到最新。dock 里现在那行「有新内容，读到最新」改用这个按钮。
- 从刻度条或列表跳走以后按钮就会出现，看完一点击它就回来。

### 不做

- 滚动时顶部浮出当时的日期；刻度条上标出提问、停下和出错；在整个 Thread 里搜索（要让 Server 另给一份「我的消息」索引，这次不做）；列表里的「放回输入框」（Q149）。
- Worker 会话栏的时间和回到最新不在这次范围内。

### 验收

1. 在一个跨两天的 Coordinator 里，每一种条目都能在鼠标移上去时看到时间。昨天的写「昨天 14:32」，鼠标移到时间上看到年月日、周几和秒。出现和消失时不挪动别的内容。打开「总是显示时间」后不用悬停就能看到，关掉后恢复。
2. 跨天处有日期线；同一天里隔了 1 小时以上的块上方有时刻，隔得短的没有。往前读一页后，新读到的部分也有分隔，原来的位置不变。
3. 复制图标只在鼠标移到回复上或键盘聚焦时出现，复制得到的是回复原文。只读了开头的回复没有这个图标。
4. 桌面刻度条：句数和已读到的「我的消息」一致，正在看的几句较深。鼠标移上去会放大并预览，点了跳到那句并描圈，按钮随即出现，再点回到底部。句子很多时格子变密，放不下时顶上有「更早」。302px 宽的中栏里，刻度条不挡行尾时间以外的内容，滚动条拖得动。
5. 列表：搜索能过滤并标出命中，键盘能选、能跳。跳到还没读到的那一段时先读出来再跳。窄宽度只剩图标。手机从标题菜单打开，点一句后面板收起并跳过去。
6. 回到最新：往上翻超过半屏出现在右下角；往上读时来了 Worker 交回，按钮变成「有新内容」；自己发了一句不变成「有新内容」。点了到底，之后新来的内容接着跟随。读历史页时按钮读到最新，原来 dock 里那行字没有了。

## Tech Design

### 数据与接口

只改 Web。没有 HTTP、推送、协议或表结构的变化，不加 `API_VERSION`。所有时间来自已读条目的 `entry.at`，「我的消息」从已读条目里筛，跳到没读到的那一段走现有的 `onAt` 补读。

### 范围

改 Thread 中栏（桌面和手机）、界面设置的一项、手机的标题菜单和一个新的手机层。Worker 会话栏、左栏的时间写法不变。Recap 和 Overview 卡片里的时间改用同一套写法（昨天带「昨天」），范围文字和发给 Coordinator 的 /recap 命令不变。

> 以上为本次送审的决定。批准后如需偏离，先请用户确认。以下为实施细节，可按代码实际调整并记录原因。

### 现状与改法

路径相对 `apps/web/src/`。

1. **时间的写法放进 lib（R7）。** 现在 Thread 用 `lib/format.ts` 的 `formatClock`（只有时:分），Recap 出处用 `lib/coordinator-recap.ts` 的 `clockOn`（不是今天才带日期，日期文字由同一文件里的 `day` 拼），`lib/format.ts` 另有 `dayLabel`。在 `lib/format.ts` 里收成三项：`clockOn(at, today)`（今天写时:分，别的天带「昨天」「12月19日」或年份）、`fullTime(at)`（「2026年12月21日 周一 14:32:05」）、`dayLine(at, today)`（「今天 · 12月21日 周一」）。`coordinator-recap.ts` 改为引用，昨天的写法随之变为「昨天 HH:MM」，send 和 range 不变。Thread 里所有 `formatClock(entry.at)` 都换成 `clockOn`，包括 `ThreadColumn.tsx` 的三处和 `IssueCard.tsx`。
2. **「今天」不能让块跟着重画。** 块包了 `memo`，`now` 每秒在变，不能放进每块都读的 context（`test/coordinator-redraw.test.tsx` 守着）。`ThreadColumn` 用 `now` 算出当天的日期串，经一个新的 context（如 `ThreadToday`）传下去，只在过零点时变。
3. **给缺时间的地方补时间。** 写一个 `<When at>` 部件，渲染 `<time dateTime>` 和 `.tm`。需要补的有：`Action` 的发给、归档、`tools`（取 `entries[0]`）；`AskedAt` 的退回行；`Input` 的系统行；`RestartRow`（取第一条）；`BetweenRow` 的 `th-sys` 和 `CallRow`（和「回合中」排在 `.end` 里）；`talk` 行；`CancelledLine`；`FoldedCalls`。最后一项要在 `lib/coordinator-fold.ts` 的 `CallFold` 上加第一条的 `at`，由 `fold` 按行的种类取。气泡的时间放在 `Said` 和回答气泡的包裹里，用绝对定位放到气泡（`.ub`）左下，不要放进 `SentMessage` 的附件那一块。回复改成 `.reply-wrap`，下面的 `.rfoot` 绝对定位在块间空白里。CSS 沿用 `.th-row .tm` 的透明度做法，`.ub-wrap:hover`、`.reply-wrap:hover` 各补一条；手机上 `.tm` 默认隐藏。
4. **完整时间的提示。** 规则是悬停的东西只用 `HoverTip.tsx`。一页 Thread 可能有上千个时间，每个包一个 Radix Tooltip 太重。在 `HoverTip.tsx` 加一个委托式的部件：挂在 Thread 根上，监听 `time[data-full]` 的悬停和聚焦，只渲染一个提示，外观和位置照 `UNDER`。复制图标的「复制」「已复制」也用它。
5. **时间分隔。** 新建 `lib/coordinator-time-marks.ts`，`timeMarks(pieces, today)` 返回 `Map<itemKey, { kind: 'day' | 'gap'; at }>`。每一片的起止时间：块取输入里最早的 `at`（没有输入时取块的 `createdAt`）到回复、动作、输入里最晚的；`between`、`talk`、`cancelled`、`queued` 按各自的条目；`gap` 片跳过，跨过它和前一片比。规则：第一片总有 `day`；和前一片最后时刻不在同一天是 `day`；同一天且相差 ≥ 60 分钟是 `gap`；两样都不满足就没有。`ThreadColumn` 渲染列表时把分隔插在对应片的前面，折叠时取一个折叠组里第一片的分隔。分隔没有 `data-anchor`，不影响 `useScrollAnchor` 记位置。间距照 `.th > .th-sys + .th-sys` 的负外边距做法，块间距离约 62px。
6. **总是显示时间。** 在 `ViewSettings.tsx` 的 `defaults` 和 `GROUPS` 里加 `times: false`，放进「Thread」组，`useViewSettings` 的读取补这个键。页面根元素加 `data-times="always"`，CSS 只改 `.tm` 的透明度，不重画块。手机的气泡时间改成静态排版，放在气泡下面。
7. **「我的消息」的数据。** 新建 `lib/coordinator-my-messages.ts`：
   - `myMessages(entries)`：取 `user.message`、`user.answer`。去掉 `isCancelled`、`content.recap`、`content.overview` 和直接谈的条目（判断沿用 `talkedInSession`）。第一条带 Issue 的话取 `firstMessage(entry).text`。每项含 seq、at、正文（回答按题拼成「Q1 …」）、回答的题号范围、附件数、`sentDirectTo`。
   - `findMine(list, query)`：按原文和说明子串过滤，不区分大小写，返回命中位置供标出。
   - `railSlots(count, room)`：返回格高（5–11px）、显示最近几句、上面是否还有。
   - `newBelow(entries, mark)`：mark 之后是否有不是用户自己说的条目。
8. **刻度条 `MessageRail.tsx`（桌面）。**
   - 结构：`ThreadColumn` 给 `.scroll.th-scroll` 包一层定位用的 `.th-view`，`flex:1; min-height:0`，原来量 `scroll` 的代码不受影响。刻度条和回到最新按钮放在这层里。
   - 位置：右边让出滚动条的宽度。经典滚动条按量到的 `offsetWidth - clientWidth`，覆盖式按 12px 算。可以点的宽度约 14px，放大时横线向左伸到内容上方。
   - 正在看的几句：用 `IntersectionObserver` 看 `.th-entry[data-anchor=seq]`，root 是 scroll 容器。格子高度用 `ResizeObserver` 量刻度条的高度（R10）。
   - 交互：放大和预览只在指针移动时算，不进 React 的每帧状态。点了调 `onEntry(seq)`：`CoordinatorWorkPage` 已经把它接到 `setJump({ entry })`，这条路会补读、滚到位、描圈并 `arrived()` 放开跟随。
9. **列表 `MyMessages.tsx`。**
   - 桌面用 `components/ui/popover.tsx`，锚在按钮上，`side="top" align="end"`。按钮放在 `Composer` 的 `.under` 里 `files.picker` 前面，`ml-auto` 挪给它。沿用 Recap、Overview 收起的那条容器宽度规则，窄时隐藏文字。
   - 手机在 `use-mobile-work.ts` 的 `Surface` 加 `'mine'`。`TitleMenu` 在手机上加一项「我的消息」，打开这一层，用 `components/ui/sheet.tsx`，按弹层焦点规则不自动聚焦搜索框。选中一句后先关层，再 `onEntry(seq)`：层开着时 Thread 是 `inert`。
   - 顶上的「往前读一页」调 `reading.onOlder`。
10. **回到最新。**
    - 显示：`ThreadColumn` 用 scroll 位置算「离底超过半屏」。离开末尾时记下当时最后一条的 seq，之后 `newBelow` 为真就切成「有新内容」。`historyOnly` 时固定是「有新内容」。
    - 点击：平时调 `follow.end()`；`historyOnly` 时调 `reading.onNewer`。删掉 dock 里的 `.newer` 按钮。
    - 读屏名：「有新内容」时是「有新内容，读到最新」（和现有故事的定位一致），平时是「回到最新」。
11. **复制。** 回复的 `.rfoot` 里放图标按钮，`navigator.clipboard.writeText(entry.content.reply)`。`entry.truncated` 时不渲染。对勾状态在组件里保留 1.5 秒，计时用可注入的时钟，测试里不用真实的 sleep（R3）。
12. **文档。** `kb/docs/coordinator/ui/02-work.md`：「一块是 Router 的一个 turn」里时间默认不显示的那一句、表格里你的话和 Router 的回复两行、「跟随」一节（把 D253 的居中改成右下角，写上读历史页的合并），并新增「时间分隔」和「跳到我的消息」两小节。`03-workers.md` 里界面设置的列表加「总是显示时间」。新出现的界面用词按 `kb/docs/glossary.md` 的规则核对。

### 实施与验证

- [ ] 先写 lib 的测试，看到失败，再实现。固定 `TZ=Asia/Shanghai`，日期用本地构造。
  - `test/format.test.ts`：`clockOn`、`fullTime`、`dayLine` 的例子（今天、昨天、今年、往年、跨零点、周几），再加一个固定种子的属性测试：同一天的结果只有时:分，别的天都以日期开头、以时:分结尾。`test/coordinator-recap.test.ts` 更新昨天的期望。
  - `test/coordinator-time-marks.test.ts`：几个例子加固定种子的属性测试：第一片有 `day`；`day` 恰好出现在换天处；`gap` 恰好出现在同一天、差 ≥ 60 分钟处；两者互斥；跨 `gap` 片和前一片比。
  - `test/coordinator-my-messages.test.ts`：例子覆盖取消、命令、直接谈、排着、回答范围、只有附件、带 Issue 的第一条，加属性测试（按 seq 递增、不重复、只出现这两种条目）。`findMine`、`railSlots`、`newBelow` 各写例子，`railSlots` 加属性测试：格高在 5–11 之间、显示的句数乘格高不超过可用高度、放得下时全显示。
- [ ] 补时间、分隔、总是显示时间、复制，按上面 1–6、11 做。跑 `test/coordinator-redraw.test.tsx`，确认 `now` 每秒变化、开关「总是显示时间」都不重画块。
- [ ] 刻度条、列表、手机层、回到最新，按 7–10 做。`test/coordinator-thread-follow.test.tsx` 加用例，先见到失败：往上读时来了 Worker 交回，按钮变成「有新内容，读到最新」，点了到底、之后跟随；自己发的不变成「有新内容」；从列表跳到一句以后放开跟随、按钮出现。
- [ ] 故事：`CoordinatorPages.stories.tsx` 里点「有新内容，读到最新」的那个（读历史页）改成点右下角的按钮，读屏名不变。在 `CoordinatorLongThread.stories.tsx` 加一个：打开「我的消息」，搜索，点一句，落到那一句并描圈。手机流程按需要更新 `CoordinatorMobileFlow`。
- [ ] 改 12 里的文档。
- [ ] 收尾：在 `apps/web` 跑相关文件，在根目录跑 `pnpm typecheck`、`pnpm test:remote unit --changed`、`pnpm test:remote stories`（核心页面改了）。按 `kb/docs/reliability-checklist.md` 对一遍：R2（新文件进提交）、R3（复制的计时、跟随测试不用真实等待）、R6（手机和桌面各自的入口和时间显示）、R7（时间写法只在 `lib/format.ts`）、R9（刻度条和列表在换 Coordinator、手机层开关后状态正确）、R10（刻度格子按量到的高度）。桌面宽、窄两个宽度和 390px 手机各截一张图，细节交用户在浏览器里看。
