---
created: 2026-12-18
tags:
  - web
  - coordinator
  - performance
---

# Coordinator 工作页：打字卡、CPU 高（第一期）

测量和定位过程见[诊断结论](../notes/2026-12-18-coordinator-page-cpu-diagnosis.md)，登记在 `kb/known-issues.md` 的 KI-190。本期之外的更长期事项在 Issue #137，这里不重复。

## PRD

### 背景

用户在 nightly 的 Coordinator 工作页上打字时，中文输入法选完字要等 1 秒多才上屏，英文每个字母约 0.5 秒，同时这个页面长期占掉约 70% 的一个 CPU 核。滚动和悬停没有明显变慢。

测量结果（同一个页面，窗口开了约 6 小时，读进 935 条记录）：

| | 读进 935 条 | 刷新后（49 条） |
|---|---|---|
| 按键到出字，中位数 / 最长 | 472 ms / 992 ms | 96 ms / 104 ms |
| 每个按键的处理时间 | 250 ms | 50–58 ms |
| 不打字时，长帧占掉的时间 | 19%–36% | 8.6% |

原因：页面上任何一点变化都会把整页连同整条 Thread 重画一遍，重画的耗时跟已经读进来的条数成正比。一个按键是一次；每秒一条推送和随后的一次读取各是一次，哪怕内容没变，别的 Coordinator 的推送也算；30 秒一次的时钟、右栏会话的输出也是。Thread 读进来的条目只增不减，所以开得越久越慢，刷新之后恢复。

### 目标

- 打字的快慢不随 Thread 的长度变化：读进约 900 条时，按键到出字和刚刷新时一样。
- 没有新内容时页面不干活：内容没变的推送和读取不引起重画。
- 开一整天不需要靠刷新恢复。

### 功能与交互

页面的样子和用法不变，这一期没有新功能、没有新文字。下面这些现有行为都要原样保留，是这次改动最容易碰坏的：

- **输入**：换一个 Coordinator 再回来草稿还在；刷新后草稿还在；发送失败原话回到输入框；输入法选字时不被打断；`@名字` 和 `/命令` 的候选；附件；对 Worker 说话的输入框和回答提问的面板同样。
- **Thread**：在末尾时跟着新内容走；读旧内容时新内容到来、读进更早的内容，阅读位置都不跳；「更早的」；收起和展开调用细节；长消息的「展开全文」；从提问、Flag、回复跳到 Thread 里对应的位置；读到哪里的标记和上报；浏览器的页内查找能找到屏幕外的内容；选中和复制。
- **新鲜度**：别的窗口、别的设备上的改动照常在 1 秒左右出现；断线重连后补读。

允许有一处看得见的差别：很快地滚过一段还没画过的内容时，滚动条滑块的长短可能有小幅变化；阅读位置不跳。

### 不做的事

- 只画视口附近的条目（完整的虚拟化）、只保留最近约 300 条、三处还没解释的浏览器侧开销：都记在 Issue #137，本期做完后用同一段脚本重新量过再决定。
- Server 不改：推送的频率和内容不变。
- 右栏 Worker 会话时间线自己的重画不在本期优化；本期只保证它不再带着 Thread 一起重画。
- 不为手机单独做优化；手机和桌面用同一套代码，同样受益。

### 验收标准

1. **按次数的自动测试**（不看耗时，结果不取决于机器快慢）：
   - 在三处输入里各按一个键，Thread 的块重画 0 次。
   - 来一条内容没变的推送和随后的读取，整页重画 0 次。
   - 别的 Coordinator 的推送到来，本页重画 0 次。
   - 30 秒的时钟走一次、右栏会话来一条输出，Thread 的块重画 0 次。
   - 来一条新记录，只有内容变了的块重画，之前的块 0 次。
   - 反过来也要守住：来了新记录、Coordinator 的状态变了、新开了一个 Worker、收起或展开调用细节，该变的内容照常更新。
2. **同一段脚本，约 900 条的页面，修前修后对比**（开发环境，固定数据）：读进约 900 条时，按键到出字的中位数不超过同一构建下约 50 条时的 1.5 倍，并且不超过 100 ms；没有新内容时长帧占比不超过 5%。争取每个按键都没有长帧（单帧低于 50 ms）。
   - 量到的（T136，2026-12-18，Storybook 开发模式、无头 Chromium、每秒一条内容没变的推送，`tmp/2026-12-18-web-cpu-profiling/after/`）：约 900 条按键中位 88、56 ms，不推送时 104 ms（修前 480 ms，甲之后 184 ms）；约 50 条 48、40 ms（修前 80 ms）。不超过 100 ms 基本达到，1.5 倍没有稳定达到。不打字 20 秒脚本 3.6–3.7 秒（修前 19.2 秒），约 50 条约 1 秒，差距来自每次读取后页面最上层重画（T141）。长帧占比在无头浏览器里是转圈动画的软件绘制，约 50 条也有 31–35%，这一项等真实页面复测（第 3 条）。
3. **发布到 nightly 之后用户在真实页面上复测一次**：打开这个 Coordinator，点「更早的」读到约 900 条，跑同一段脚本，对照上表。步骤见 `tmp/2026-12-18-web-cpu-profiling/profiling-steps.md`。

第 2 条达到「不超过 100 ms」而没达到「低于 50 ms」时照常交付，把量到的数字写进 Issue #137。

## Tech Design

### 方案

六件事，前五件是诊断里列的五项，第六件是用户选的「先用 CSS 跳过屏幕外的块」。

1. **输入框只订阅自己的草稿**。现在页面最上层订阅了全部草稿，一个按键让整页重画。改成 Coordinator 的输入框、Worker 的输入框各自订阅自己那一份，页面上层不再订阅。
2. **Thread 的块和 Markdown 回复，内容没变就跳过重画**。块按传进来的内容判断要不要重画，所以传给块的数据、回调和上下文在内容没变时要保持是同一个对象；来一条新记录时，没变的块沿用上一次的对象。页面外层因为列表变了而重画时，三栏同样跳过。
3. **行内标记的切分改成线性**。现在每个字符都复制一次余下的整段文字再匹配，耗时是长度的平方，占重画时间的 28%。新写法的输出必须和旧写法逐项相同，用对照测试守住。
4. **内容没变的推送和读取不通知页面**。按内容判断变没变，不按版本号：Server 的版本号每次推送、每次读取都加一。判断先后次序用的记账照常前进，只是不再因为它前进而通知页面。
5. **量位置只量视口附近**。现在每次滚动、每次内容变化都把 Thread 里所有带位置标记的元素量一遍。改成只碰视口附近的。
6. **屏幕外的块交给浏览器跳过**：`content-visibility: auto`，加上记住上次高度的占位尺寸。它依赖第 5 件事：量屏幕外的元素会强迫浏览器把跳过的块重新排一遍，比现在还慢。

没选的做法：

- **完整的虚拟化**：条目高度不定，跟随、位置保持、跳转、页内查找都要重做，放到 Issue #137。
- **React Compiler 自动加记忆**：要改构建配置，影响全站和托管构建，不适合放在等着发 1.0.0 的修复里。
- **把输入的更新放进低优先级（transition、deferred value）**：活没有少，只是推后；用在输入框上还会打断输入法。

### 数据变动

无。不改库。总览缓存里的记账字段可能换个地方放，是 Web 内部的事，页面读到的业务数据含义不变。

### 接口变动

无。Server、协议、`packages/http` 都不动，不加 `API_VERSION`。

Web 内部有一处：`CoordinatorWorkPage` 收草稿的 props 会变（不再把草稿内容从上往下传）。它的调用方是页面、两个故事文件、三个浏览器测试和两份演示数据，要一起改，见「逻辑变动」。

### 风险与待定

- **第 6 件事的效果是预计的，没有验证过**。读进 935 条时每个按键在浏览器侧还有约 110 ms（整个文档的样式重算约 45 ms，提交绘制约 67 ms），原因没查清。跳过屏幕外的块按道理会把两项都降下来，但要量过才知道。没降下来时，前五件事做完预计也能回到刚刷新时的手感（约 0.1 秒），剩下的归 Issue #137。
- **第 6 件事的副作用**：滚动条长度靠估计的高度；块自带的绘制范围限制可能裁掉伸到块外面的阴影和焦点框；位置保持和跟随要重新验证。出现修不好的位置跳动或内容被裁时，去掉这一条（CSS 一处），其余保留，交付时第一条汇报。iOS Safari 上的表现在 Chromium 里验不了。
- **跳过重画漏掉了该更新的内容**，页面显示旧的。靠验收标准里「反过来也要守住」的几条和现有的故事、浏览器测试拦。
- **没变就不通知，把真的变化也当成没变**，页面显示旧数据。判断只用「内容相等」，不用「我觉得不重要」；先后次序的记账一步不少；「打开之后读过一次」这个信号要保留（见「现状」）。
- **同一批文件刚有别人改过**：T126（长消息折叠）和 T133（接管那一行的配色）都已提交，T126 的实施者还在待命。路径归属见「分工与路径归属」。

没有需要用户再定的事。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

路径都在 `apps/web/src/` 下，行号是 2026-12-18 `e4602f2f2` 的。

**谁让整页重画**

- `pages/CoordinatorPage.tsx` 的 `Opened`（`:200` 起）是工作页的最上层，下面没有任何一处 `memo`。它在 `:308` 用 `useDraftStore(coordinatorDrafts)` 订阅全部草稿（`features/coordinator/use-draft-store.ts`），`:220` 用 `useNow()`（30 秒），`:306` 用 `useWorkerSession` 订阅右栏的会话，`:309` 订阅回答草稿。每次重画都重新算 `threadBlocks(cache)`（`:228`）、`threadEntries(cache)`（`:341`），重新拼 `work`、`reading`、`talk` 和一串回调，传给 `CoordinatorWorkPage`。
- 外层的 `CoordinatorPage`（`:62` 起）订阅 `useCoordinator(id)` 和 `useCoordinatorList`（`:66`）。每条 `coordinator.updated` 推送都换一个新的列表对象，包括别的 Coordinator 的推送，外层重画，`Work`、`Opened` 跟着重画。
- 草稿存储 `lib/coordinator-draft.ts` 的 `get(id)` 在那一份草稿没变时返回同一个对象，可以直接当单份订阅的快照。

**Thread 怎么画**

- `features/coordinator/ThreadColumn.tsx`：`:241-254` 每次重画都算 `threadView`、`retriedStops`、`pendingSwitchRequest`、`withGaps`，每个块对象都是新的。`:445-465` 的 `recaps`、`overviews` 和 `:313` 的 `folds` 每次都是新对象，作为 `CallFolds`、`Recaps`、`Overviews` 三个 context 的值，读它们的组件全部跟着重画：`ThreadPiece`（`:929`）、`Entry`（`:1147`）、`LongWords`（`:1303`，T126 加的，读 `CallFolds` 的 `settle`）。`Recaps` 的值里有 `now`。
- `:467` 的 `piece` 给每个 `ThreadPiece` 传 `item, life, router, retried, switchPending, workers, onWorker, onGap, onFull, asked`，其中 `retried` 是每次新建的 Set，`router` 在 Coordinator 状态变化时变。
- `features/coordinator/parts.tsx` 的 `Rich`（`:343`）画 Markdown：`plugins` 已经按 Worker 名单记住，`Referred.Provider` 的值每次是新对象。`Inline`（`:290`）、`NamedWords`（`:180`）每次重画都调 `inlineTokens`。`components/Markdown.tsx` 没有 `memo`，`react-markdown` 自己不缓存，每次重画都重新解析。
- `features/coordinator/CoordinatorWorkPage.tsx` 把 `draft, onDraft, onCompose, onSend, attachments` 原样传给 `ThreadColumn` 的 `Composer`（`ThreadColumn.tsx:1638`）；`:512` 在 Issue 弹窗里用 `draft.text` 拼一个 `#编号`。`Artifacts` 等几个 context 的值也是每次新建。
- `features/coordinator/WorkersColumn.tsx`：`:758-761` 把 `talk.draft(worker.name)` 传给 `WorkerComposer`，`:825` 交回那一行用 `talk.draft(name).sending` 判断忙不忙。

**行内标记**

- `lib/coordinator-thread.ts:1083` 的 `inlineTokens(line, workerNames)`：每次调用把名单排一次序；每个字符 `line.slice(at)` 一次，再跑三个以 `^` 开头的正则和一次 `names.find`；普通字符用 `plain += line[at]` 一个个接。调用方：`parts.tsx:181`、`parts.tsx:293`、`lib/coordinator-mobile.ts:167`、`lib/coordinator-markdown.ts:47`（`rehypeRefs` 对 Markdown 里每个文字节点调一次）。现有测试在 `test/coordinator-thread.test.ts:160-240`，含一条固定种子的 property test。

**缓存怎么写**

- Server 的 `rev` 是进程里一个只增的计数，每条推送、每次读取都加一（`apps/server/src/domain/coordinators.ts:635`）。所以「`rev` 新」不等于「内容变了」。
- `lib/coordinator-sync.ts`：`updated()`（`:302`）收到推送先 `storeRow` 写列表，再 `storeParts`（`:844`）写总览，后者不管有没有变都返回新对象。`readCoordinator`（`:668`）读回总览后 `storeDetail`（`:763`）总是 `reads + 1` 并返回新对象，接着 `changeThread(startRound(...))`（`:690`、`:733`）再写一次 Thread 缓存；`lib/coordinator-thread-cache.ts:139` 的 `startRound` 在没有欠读时也返回新对象。`assembleOverview`（`:876`）每次拼一个新的 `detail`，没返回的部分沿用手上的引用。
- 总览缓存对象（`CoordinatorOverview`，`:92-103`）把页面要显示的 `detail` 和记账的 `stamps`、`digests`、`answered`、`reads` 放在一起。`stamps`、`digests`、`answered` 只有 `coordinator-sync.ts` 自己读。`reads` 有一个页面上的读者：`pages/CoordinatorPage.tsx:158-165` 记下打开时的 `reads`，之后不相等就是「打开后读过一次」（`refreshed`），`:354` 用它判断地址里指的提问或 Flag 是不是已经没有了。
- 列表缓存的 `stamps` 页面在读：`features/coordinator/MobileInbox.tsx:20-22` 用 `list.stamps[id].rev === 展开读回来的 detail.rev` 判断一次展开还算不算数，`features/coordinator/use-mobile-work.ts:61` 也读。所以列表缓存的写法这一期不动。
- `threadEntries(cache)`、`threadBlocks(cache)`（`lib/coordinator-thread-cache.ts`）每次调用都新建并排序一个数组。

**量位置**

- `features/coordinator/use-scroll-anchor.ts:41-65` 的 `capture`：`querySelectorAll('[data-anchor]')` 之后从头 `findIndex(getBoundingClientRect().bottom > top)`，读者在末尾时要量完全部。每次滚动、容器尺寸变化、内容变化（`useLayoutEffect`）都跑。
- `features/coordinator/use-thread-read.ts:46-63` 的 `readable`：对每个 `[data-anchor]` 量一次再 `elementFromPoint` 一次，有没读的新内容时每 250 ms 最多一次。
- `ThreadColumn.tsx:128` 的 `entryPlace` 在跳转找不到目标时把所有 `[data-anchor]` 过一遍，只读属性不量尺寸，可以不动。
- CSS：`coordinator.css:71` 给 `.th-scroll` 关了浏览器自带的滚动锚定；`.th-turn`（`:301`）是一个回合的块，别的顶层块没有统一的外框（`Entry` 返回的是两个并排的元素）。`recap.css:98` 已经给带 Recap 的 `.th-turn` 设了容器。

### 逻辑变动

**甲 · 界面层（T134）**

- `use-draft-store.ts` 加一个只订阅一份草稿的 hook：`useSyncExternalStore(store.subscribe, () => store.get(id))`。`Opened` 不再调 `useDraftStore` 订阅，只拿存储本身做发送、编辑这些动作。
- `Composer`、`WorkerComposer` 和交回那一行各自用这个 hook 读草稿；附件的 `attachmentDraft(...)` 跟着挪到读草稿的地方。`CoordinatorWorkPage.tsx:512` 改成点的时候从存储读当前文字。`onDraft` 里的 `setSentTo(null)` 留在页面上：值已经是 `null` 时 React 不会重画。
- 输入框的值仍然同步更新，不加 transition 或 deferred value。`test/coordinator-send-keys.test.tsx` 守着输入法和回车的行为，必须原样通过。
- `CoordinatorWorkPage` 的 props 变了之后，调用方一起改：`pages/CoordinatorPage.tsx`、`features/coordinator/CoordinatorWorkPage.stories.tsx`、`CoordinatorHomePage.stories.tsx`、`storybook/coordinator/work-demo.ts`、`home-demo.ts`、`test/coordinator-send-keys.test.tsx`、`coordinator-thread-follow.test.tsx`、`coordinator-desktop-read.test.tsx`。
- `ThreadPiece`、`Rich`、`Markdown` 包上 `memo`。要让它生效：
  - `Opened` 里 `threadEntries(cache)`、`threadBlocks(cache)` 按 `cache` 记住；`ThreadColumn` 里 `threadView` 等几项按输入记住。
  - 来一条新记录时 `threadView` 的结果整个是新的。把新结果和上一次的逐块比较，内容相同的块沿用上一次的对象（条目对象本身身份稳定，比较在条目这一层就能短路）。这个辅助函数写在新文件里，不改 `lib/coordinator-thread.ts`（那个文件归乙）。
  - `CallFolds`、`Recaps`、`Overviews` 三个 context 的值记住；`now` 只给要显示时间的卡片，不放进每个块都读的值里。`CoordinatorWorkPage` 里 `Artifacts` 等几个 context 的值同样记住。
  - 回调保持身份稳定；`retried` 内容没变就沿用；`life`、`router` 只传给用得到它们的块（最后一个回合），或拆成块真正用到的几个值。
- 外层 `CoordinatorPage` 因为列表变了而重画时，`Work`、`Opened` 在自己的输入没变时跳过：传给它们的 `list` 按 `open`、`waiting` 记住，`read` 不整个往下传（`useQuery` 的结果对象每次重画都是新的），改成传数据或让 `Work` 自己订阅。
- 数重画次数要一个计数点：React 的 `Profiler` 数不出单个组件画了几次。在 `lib/` 下放一个很小的计数模块，`Opened`、`ThreadPiece`、`Rich` 的函数体里各记一次，测试读它。

**乙 · 数据与逻辑层（T135）**

- 总览缓存：推送（`storeParts`）、读取（`storeDetail`）、已读标记带来的内容和手上的逐项相同时，页面订阅到的对象保持同一个，查询缓存不通知。`stamps`、`digests`、`answered` 照常前进：把它们从被订阅的对象里挪到同步层自己手里，或者别的等价做法。读取回来、某一份的摘要值和手上的相同时，Server 没有返回那一份，它就是没变；推送带的 `summary` 和手上的按内容比。
- `reads`：页面靠它知道「打开之后读过一次」。保留这个信号，做法限制在 `lib/` 里，不改 `pages/CoordinatorPage.tsx`（归甲）：例如只有 `watch` 之后的第一次读取计数，之后内容没变的读取不再动它。
- Thread 缓存：`startRound` 之后没有欠读、各字段都和原来相同时返回原来的缓存对象；`changeThread` 在结果和手上的是同一个对象时不写。读回来的条目和手上的内容相同时沿用手上的对象，这样甲的跳过对重读的那一页也有效。
- 列表缓存不动，原因见「现状」。它引起的重画由甲在页面外层拦住。
- `inlineTokens`：三个正则改成带 `y` 标志、从 `lastIndex` 起匹配，`rest.startsWith(name)` 改成 `line.startsWith(name, at)`，普通文字记起点、最后切一次。排好序的名单按传进来的数组记住。签名和输出不变，四个调用方不用改。

**丙 · 量位置、跳过屏幕外的块、整体验收（T136）**

- 给 Thread 的每个顶层块一个统一的外框（已有 `.th-turn` 的沿用），不改变已有元素的类型和层次，避免整块重新挂载丢状态（核对清单 R9）。
- 用 `IntersectionObserver` 维护「视口附近的块」这个集合；`capture` 和 `readable` 只在这个集合里的块中找和量。在末尾时不需要找「第一个在视口里的」可以直接短路。
- `content-visibility: auto` 和 `contain-intrinsic-size: auto <估计高度>` 加在外框上。写在 `coordinator.css`，手机有差别再动 `mobile.css`。
- 逐项验证「功能与交互」里 Thread 那一组行为，重点是位置保持、跟随、跳转、`LongWords` 的量高、读到哪里的上报。

### 分工与路径归属

甲和乙的文件不重叠，可以同时做。丙等甲、乙都提交之后再开始。三个 Task 都在当前分支上做，提交只带自己的路径（`git commit -- <路径>`）。

| Task | 归它改的路径（`apps/web/` 下） | 不碰 |
|---|---|---|
| T134 甲 · 界面层 | `src/pages/CoordinatorPage.tsx`、`src/features/coordinator/` 里的 `CoordinatorWorkPage.tsx`、`ThreadColumn.tsx`、`parts.tsx`、`use-draft-store.ts`、`WorkersColumn.tsx`（只动读草稿的几行）、`WorkerComposer` 所在文件、`src/components/Markdown.tsx`、上面列的调用方（故事、演示数据、三个浏览器测试）、新文件：计数模块、沿用旧对象的辅助函数、长 Thread 的固定数据和手动入口故事、`test/coordinator-redraw.test.tsx` | `src/lib/coordinator-sync.ts`、`coordinator-thread-cache.ts`、`coordinator-thread.ts`、`coordinator-markdown.ts`、`use-scroll-anchor.ts`、`use-thread-read.ts`、全部 CSS |
| T135 乙 · 数据与逻辑层 | `src/lib/coordinator-sync.ts`、`coordinator-thread-cache.ts`、`coordinator-thread.ts`（只动 `inlineTokens` 一段）、`coordinator-markdown.ts`（需要时）、`src/app/coordinator-queries.ts`（需要时）、`test/coordinator-sync.test.ts`、`coordinator-thread-cache.test.ts`、`coordinator-thread.test.ts`、`kb/docs/web/data.md` | `src/pages/`、`src/features/`、`src/components/` |
| T136 丙 · 量位置与整体验收 | `src/features/coordinator/use-scroll-anchor.ts`、`use-thread-read.ts`、`ThreadColumn.tsx`（只加外框和类名）、`coordinator.css`、`mobile.css`（需要时）、`test/coordinator-redraw.test.tsx`（追加）、量位置的新测试、`kb/known-issues.md` 的 KI-190 | 甲、乙已经定下的逻辑 |

和别的 Task 的交界：

- **T133（接管那一行和「交回」的配色）**：已提交（`e4602f2f2`，只有 `WorkersColumn.tsx` 和 `coordinator.css`）。甲在 `WorkersColumn.tsx` 里只动读草稿的两处（`:758-761`、`:825`），`:825` 就在交回那一行里，保留它的配色类名。
- **T126（长消息折叠）**：已提交（`295ccae34`），`LongWords` 读 `CallFolds` 的 `settle`、按 seq 记展开状态，甲整理 context 时保持它能用。用户要在 1.0.0 之后看效果，T126 如果还要改 `ThreadColumn.tsx`，排在甲提交之后。
- Thread 消息体的画法文件（`ThreadColumn.tsx`、`CallFold.tsx`）之前说好归 T126；这一期起 `ThreadColumn.tsx` 先归甲、再归丙，`CallFold.tsx` 不动。
- `git commit -- <路径>` 提交的是整个文件。动一个文件之前看 `git status`，上面有别人没提交的改动就先找 Router，不带着别人的改动提交。

### 实施步骤

**T134 甲**

- [x] 加长 Thread 的固定数据（约 900 条，固定种子，按 live 上的比例混入 Markdown 回复、调用行、系统消息）和一个手动入口的故事，带一个「每秒一条内容没变的推送」的开关。故事数量有上限（`kb/docs/storybook.md`），它是手动入口，不进故事测试。
- [x] 改产品代码之前，用 `tmp/2026-12-18-web-cpu-profiling/probe.js` 在这个故事上量一遍（约 50 条和约 900 条各一次），结果存到 `tmp/2026-12-18-web-cpu-profiling/baseline/`。
- [x] 写 `test/coordinator-redraw.test.tsx` 和计数模块，先看它失败：按键、时钟、右栏会话输出、别的 Coordinator 的推送、来一条新记录。
- [x] 草稿订阅下沉，改调用方。
- [x] Thread 的块、`Rich`、`Markdown` 跳过重画；context 和回调稳定；没变的块沿用旧对象。
- [x] 外层重画时 `Work`、`Opened` 跳过。
- [x] 补「该变的照常更新」的几条测试。
- 做法和上面的出入：没变的块沿用旧对象用 `features/coordinator/stable.ts` 的 `useKept`（TanStack 的 `replaceEqualDeep`），没有另写逐块比较；块不再读 `CallFolds`、`Recaps`、`Overviews`，收起状态和卡片状态按块作为 props 传；Worker 名单按名字记住，状态从新的 `LiveWorkers` context 读。别的 Coordinator 的推送让 `Opened` 重画，来自 `use-mobile-work.ts` 里桌面上不读的列表查询仍在订阅，给 `useCoordinatorList` 加了 `subscribed` 参数（`src/app/coordinator-queries.ts`，乙的文件，乙已提交）。手动入口的故事带 `!test`，`test/stories.test.tsx` 改成先过滤再建组。手机和桌面布局互换时（767 ↔ 768）读到的位置原本是靠每次重画都换新的 `entries` 顺带恢复的，条目记住之后不再触发，`ThreadColumn` 把布局放进交给 `useScrollAnchor` 的 `drawn`。修后的读数在 `tmp/2026-12-18-web-cpu-profiling/after-t134/`（900 条：按键 480→184 ms，不打字时脚本 19.2→3.8 s）。

**T135 乙**

- [x] `inlineTokens`：把现在的实现原样抄进测试文件当对照，写固定种子的对照测试（生成的输入要有互为前缀的名字、中文、表情符号、连着的 `**` 和反引号、换行、几千字符的长行），把新实现故意改坏一处看它变红，再写新实现。
- [x] 总览缓存：先写测试并看它失败。内容没变的推送、读取、已读标记之后，对象是同一个、查询缓存没有通知；`rev` 更新的推送之后再来一个更旧的读取，仍然不会盖掉新的；打开之后第一次读取即使内容没变，「读过一次」的信号也变一次。
- [x] Thread 缓存：没有欠读的一轮之后对象是同一个；重读回来内容相同的条目是同一个对象。
- [x] 更新 `kb/docs/web/data.md`「Coordinator 页面」。

**T136 丙**

- [x] 量位置只碰视口附近：先写按次数的测试（约 50 条和约 900 条时，一次滚动、一次上报读取尺寸的次数相同或都不超过一个固定的数），看它失败再改。
- [x] 外框和 `content-visibility`。
- [x] 在 `test/coordinator-redraw.test.tsx` 里补「内容没变的推送和随后的读取，整页重画 0 次」（要甲、乙都在）。
- [x] 用同一段脚本在长 Thread 的故事上量修后的数字，和甲存的基线对比，对照「验收标准」第 2 条。
- [x] 逐项走一遍「功能与交互」里 Thread 那一组，桌面一遍，390×844 一遍。
- [x] 达标后删掉 KI-190；没完全达标就把它改成剩下的问题，并把数字写到 Issue #137。
- 做法和上面的出入：视口附近的块由 `features/coordinator/near-blocks.ts` 维护（IntersectionObserver，块是 `.th` 的直接子元素），测试在 `test/coordinator-measure-near.test.tsx`：滚动和读到哪里的检查读尺寸 8、18 次，两种条数相同（旧代码 900 条时 617、627 次）；内容变化受帧数影响，只定上限。没有另加外框：顶层元素已经一块一个（`Entry` 是并排两个，各自跳过也没问题），`coordinator.css` 里 `.th > .th-write + .th-write` 这类相邻规则靠现在的层次，加外框要全部改写。`content-visibility` 只加在浏览器画过一次的块上（`data-drawn`）：新插入的块在提交时的强制排版里按估计高度算，视口里的内容高度要等渲染才定，位置测试有 9 条因此失败；画过一次之后 `contain-intrinsic-size: auto` 记住了真实高度，跳过时不再变。绘制裁剪用 `overflow-clip-margin: 16px` 放宽，行的悬停底色、点亮的焦点框不被裁。保持位置多了一种情况：没有内容变化时（被跳过的块重新画出来、窗口变宽变窄）看着的那一条也留在原处；原来窗口变化时位置重新取，900 条时变窄会跳几万像素。「内容没变的推送」那条测试只断言块和 Markdown 为 0：页面最上层仍重画两次，原因见 KI-190，T141 处理。
- T141：页面经 `useQuery` 的 `select` 只取看得见的部分（`threadShown`），结构共享后内容没变就不通知页面；那条测试改成整页、块、Markdown 都是 0（旧代码上见过失败）。不改接口。约 900 条不打字 20 秒脚本 0.32、0.50 秒（`tmp/2026-12-18-web-cpu-profiling/after-t141/`）。同时修了一处偶发重画：`coordinator-queries.ts` 的 `useStreamWaited` 在挂载 2.5 秒后无论推送通道开没开都 setState，页面多画一次；现在通道已开就不设，之后断开再补上。

### 测试与验证

- 测试的选法照 `kb/docs/testing.md`：`inlineTokens` 是「优化过的和朴素的写法」，写对照测试；缓存的规则写例子式测试，断言对象身份和通知次数；重画和量位置按次数断言，不量耗时；时钟用假时钟。新测试都要见过它失败。单个测试文件 5 秒以内，长 Thread 的数据在测试里用小的（几十条）就够，900 条只用于手动量。
- 每个 Task 收尾：在 `apps/web` 里跑改到的测试文件，根目录 `pnpm typecheck`、`pnpm test:remote unit --changed`；甲和丙改了核心页面的交互，另跑 `pnpm test:remote stories`。不涉及托管专属代码，不跑 hosted。总结写固定三行，提交带 `Verified:`。
- 核对清单命中：R2（新文件进提交）、R3（测试不取决于机器快慢、模块级的计数每条测试开始时清零）、R9（加外框和 `memo` 不让块重新挂载，Suspense 边界上下的状态不丢）、R10（丙：量尺寸的代码在第一次量完之后把窗口变大变小各试一次；iOS Safari 和托管页面里验不了的写进「没验证」）。
- 不改 Server 的会话逻辑、Dispatcher 和协议，不需要对着真实的 claude 走查。
- 用脚本量的时候一次只开一个页面，量完关掉 agent-browser 的会话。
- 最终在真实页面上的复测由用户在发布到 nightly 之后做（「验收标准」第 3 条）。
