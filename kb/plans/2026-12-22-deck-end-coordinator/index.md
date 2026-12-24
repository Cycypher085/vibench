---
created: 2026-12-22
tags:
  - coordinator
  - deck
  - web
  - ui
---

# 在 Deck 和左栏的列表里结束 Coordinator

> 状态：已实施（2026-12-22，T31），没有发布。[原型](mockups/end-coordinator.html)能点，两处的样子和每种状态都在里面。

## PRD

### 背景

Deck 的「进行中的 Coordinator」里，有些早就做完了，只是忘了关。现在要一个一个点进去，打开标题菜单才能结束。工作页左栏的「所有 Coordinator」列的是同一批，也一样。

用户原话：

> 对于这种情况，我们应该能在外层（即 Deck 这边）快速将其关闭。我觉得可以考虑在鼠标悬停时，在右侧时间显示的下方增加一个菜单入口。点击后弹出菜单，其中包含“End”选项，用于结束该 Coordinator。……左侧栏显示了所有的 Coordinator，这里也需要有对应的相同功能。其交互逻辑应与 Deck 中间栏保持一致。

### 目标

不离开列表就能结束一个 Coordinator，点错了当场能重新打开。

### 功能与交互

两个列表的操作完全一样：Deck 中间栏的「进行中的 Coordinator」（「全部」和单个 Project 都有），工作页左栏「所有 Coordinator」里的同一节。「等你处理」的行不加。

**入口**

- 鼠标移到一行上，或键盘移到这一行时，时间下面出现 ⋯。时间一直看得到，因为要靠它判断这个是不是早就没动了。
- Deck「全部」里，⋯ 盖住那一格的 Project 名。左栏里，⋯ 在第二行末尾，第二行的字让开，放不下时先截 Project 名。
- 点 ⋯ 往下弹出菜单，里面只有「结束」。菜单开着时这一行保持悬停的样子。点别处或按 Esc 收起。
- 点行的其余地方照旧进工作页。
- 不能悬停的设备（iPad 触屏）和手机上没有 ⋯，仍从工作页的标题菜单结束。

**点「结束」之后**

- **没有正在做的事**：直接结束，不确认。
- **会打断事情的先确认**，确认浮在 ⋯ 下面。以下任何一种都算，同时有几种就各写一段：

  | 情况 | 确认里写的 |
  |---|---|
  | 有 Worker 在工作 | 还有 2 个 Worker 在工作，会被停下：search-api、fts5-check。 |
  | Coordinator 正在处理，或有排着的话 | 接在上一句后面：Coordinator 这一轮和排着的话也停在这里。没有 Worker 在工作时单独成句：Coordinator 这一轮和排着的话停在这里。 |
  | 定了还没到点的提醒 | 定在 12月23日 09:30 的提醒不会响：「看 CI 修好没有」。有几个时写最近的一个，后面加「另外还有 2 个」。 |

  标题是「结束「Issue 全文搜索」？」，写明是哪一个。最后一段淡一档：「结束之后只能看，不能说话。重新打开能接着做。」按钮是「取消」和「结束」。提醒的内容只引第一行，太长就截断。
- 有没回答的问题不用确认：问题会留着，重新打开后还在等。
- 正在结束时，⋯ 的位置写「正在结束」，不能再点。

**结束之后**

- 这一行留在原处，图标和标题变灰，第二行写「刚刚结束」，⋯ 的位置换成「重新打开」，不用悬停就看得到。下面的行不跳上来，方便接着点下一个。
- 至少过 3 秒，并且鼠标和键盘都离开了这个列表，才一起收进「最近结束的」。
- 留着的时候，其他行的顺序也不变。
- 点「重新打开」，这一行回到进行中的样子。
- 在左栏结束的正好是打开着的那个：留在这一页，按现有的样子变成只读，不跳回 Deck。

**没结束成**

原因用红字写在这一行下面：「结束没成功：连不上 Server」。行不变，可以再点。结束前要先弄清它此刻在做什么，读不到时也按没结束成处理，不会不问就结束。

**「最近结束的」里的「重新打开」**

Deck 上它挪到时间下面，和 ⋯ 同一个位置，悬停时时间不再被推到左边。左栏里位置不变，因为那里的第二行已经写满了结束时间。两处的失败提示改成「重新打开没成功：…」，不再写 Reopen。

### 不做的事

- 菜单里不放别的操作。改名、在新窗口打开、工作报告仍在工作页的标题菜单里。
- 不做批量结束，不自动结束，不把很久没动的单独归一组：没动静的可能在等提醒。
- 不改工作页标题菜单里的「End」和它的确认。
- 手机的 Coordinator 列表不加。

### 验收标准

- 两个列表里，悬停一行出现 ⋯，时间不动；点 ⋯、点「结束」，没在做事的直接结束。
- 有 Worker 在工作、Coordinator 正在处理或有排着的话、定了提醒，这三种都先确认，写明名字和会停下什么。取消后什么都没变。
- 结束的那一行留在原处，下面的行不动；马上能点「重新打开」恢复。
- 3 秒后移开鼠标，它才进「最近结束的」；鼠标一直在列表上就一直留着。
- 在左栏结束正打开着的 Coordinator，页面不跳走，变成只读。
- 断网时点「结束」，红字写原因，行还在。
- 只用键盘能做完：移到 ⋯、打开菜单、结束、重新打开，焦点不丢。

## Tech Design

### 方案

只改 `apps/web`，用现有的结束、重开和读详情的接口。两个列表本来就共用 `CoordinatorRows`，改这一个组件，两处同时有。

| 决定 | 理由 | 没选的 |
|---|---|---|
| 点「结束」时先读一次这个 Coordinator 的详情，再决定要不要确认 | 列表的行里只有在工作的 Worker 数，没有名字、排着的话和提醒。live 上就有两天没动、但定了提醒的。读到的是此刻的，列表停更时也不会错判 | 给列表的行加字段：要改 HTTP 类型和 `API_VERSION`，还得跟着提醒的变化推送 |
| 确认的文字和标题菜单共用 `endConfirm` | 同一件事只在一处判断（可靠性清单 R7） | 列表另写一份 |
| 「留在原处」是列表组件自己的状态：记下当时的顺序和改过的行，盖在读到的数据上 | 推送一到，读到的数据里它就已经结束、排到别处了 | 推迟刷新：别的行也会跟着变旧 |
| 菜单和确认用 Radix 的 `DropdownMenu`、`Popover` | Deck 已经在用，键盘、Esc、避开窗口边缘都是现成的 | 照标题菜单手写 `.menu` |

### 数据变动

没有。

### 接口变动

HTTP、协议、`API_VERSION` 都不动。Web 内部：

| 位置 | 变化 |
|---|---|
| `lib/coordinator-lifecycle.ts` 的 `endConfirm` | 加第三个可选参数 `{ reminders, now, words }`。`words` 选 `'end'`（默认，标题菜单现在的说法）或 `'结束'`。返回值加 `interrupts: boolean`，表示要不要确认。不传时文字和现在一样 |
| `lib/coordinator-sync.ts` | 加 `endFacts(id)`：读一次详情，返回在工作的 Worker、Coordinator 忙不忙、提醒。不写缓存 |
| `lib/deck-sync.ts` | 加 `end(id, projectId)`，和旁边的 `reopen` 同一个写法 |
| `lib/coordinator-error.ts` 的 `commandFailure` | 加可选的第三个参数，换掉「End 」「Reopen 」这个叫法。不传时不变 |
| `lib/deck-work.ts` | 加 `coordinatorLists(rows, kept)` 和 `mayRelease(…)`，见「逻辑变动」 |

### 风险与待定

- **菜单和确认会不会被左栏裁掉**：左栏的滚动区是 `overflow: hidden auto`，确认框宽 340，比左栏宽。先在真实页面上试：挂到最近的 `.crd` 里（`WorkerCard.tsx` 就这样做），Radix 用 `position: fixed`，祖先没有 `transform` 或 `container-type` 就不会裁。左栏这两层的 `container-type` 已经是 `normal`。
- **从菜单接着打开确认时的焦点**：菜单关上会把焦点还给 ⋯，可能把刚打开的确认关掉。要确认时在菜单的 `onCloseAutoFocus` 里拦掉。
- **和 T9 的重叠**：见「和别的 Task 的重叠」。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `features/deck/CoordinatorRows.tsx`：`CoordinatorRows` 画两组，`CoordinatorLink` 是一行（`Link`），`EndedRow` 在外面包一层 `.dk-ended-row`，放「重新打开」和错误。`narrow` 有值就是左栏的窄排法。`DeckPage.tsx` 和 `features/coordinator/CoordinatorListPanel.tsx` 用它。`StartOptions.tsx` 里另有一个同名的内部组件，不要改错。
- 样式：`features/deck/lists.css`（行和 `.dk-reopen`），窄排法在 `features/coordinator/coordinator-list.css`。
- `lib/deck-sync.ts` 的 `reopen(id, projectId)` 走 `once`（防重复提交、离线直接失败），成功后 `refresh(projectId)`。`lib/coordinator-sync.ts` 的 `end(id)` 会把答复写进工作页的缓存，所以打开着的那个会自己变成只读。跳回 Deck 只发生在 `CoordinatorPage.tsx` 自己的 `end` 里，列表不经过它。
- `coordinator-sync.ts` 的 `overview(id)`（私有）读详情并补齐省略的部分。提醒在 `detail.reminders`（没到点的，最近的在前），排着的话是 `detail.router.pending.count`，正在处理是 `detail.router.state === 'processing'`，Worker 用 `lib/coordinator-view.ts` 的 `workerViews` 合出来。
- `ThreadColumn.tsx` 和 `TitleMenu.tsx` 用 `endConfirm(workers, routerBusy)`。
- 时间的写法用 `lib/coordinator-reminders.ts` 的 `dueClock`（现在没有导出）：今天只写钟点，别的日子带日期。

### 逻辑变动

**`coordinatorLists(rows, kept)`**：返回 `{ open, ended }`。`kept` 是 `{ order: string[], state: Record<id, 'open' | 'ended'> } | null`。

- `kept` 为空时，就是现在按 `state` 分成两组、保持原来的顺序。
- 有值时，`state` 里的行一律留在 `open`，样子按记下的状态画，不管读到的是什么。其他进行中的行按 `order` 排，`order` 里没有的（刚新建的）放最前。
- `kept` 只在这个列表里第一次结束时建，`order` 记当时的顺序。重新打开成功时把那一行改成 `'open'`，不删掉，否则在重读完成前它会闪进「最近结束的」。

**`mayRelease(…)`**：能不能收走。四个条件都满足才行：离最后一次结束或重开满 3 秒；鼠标和键盘焦点都不在列表里；没有打开的菜单、确认和在途的请求；读到的状态和记下的一致。时间由参数传入。

**`CoordinatorRows.tsx`**

- 进行中的行和 `EndedRow` 合成一种外层 `.dk-act-row`：链接、一个按钮、一行错误。按钮按状态是 ⋯、「正在结束」「正在打开」或「重新打开」。左栏「最近结束的」仍用原来的 `.dk-ended-row`。
- 点「结束」：`endFacts` → `endConfirm`。`interrupts` 为假就直接 `sync.deck.end`，为真就打开确认。读的过程中 ⋯ 禁用。读失败按结束失败显示。
- 有 `kept` 时每秒查一次 `mayRelease`，不要只靠 `pointerleave`：菜单从鼠标下面消失时浏览器可能不发这个事件。鼠标用 `section.matches(':hover')`，键盘用 `:focus-visible`，因为用鼠标点过的按钮也留着焦点。
- 换了 `scope` 或离开页面，`kept` 直接丢掉。
- ⋯ 换成「重新打开」、再换回来时，焦点原来在按钮上的要跟过去。
- ⋯ 的 `aria-label` 写「「Issue 全文搜索」的操作」。

**样式**：照原型 HTML 里「这次新加的样式」一段。Deck 的放进 `lists.css`，`.clist-body` 开头的放进 `coordinator-list.css`，`.at-row` 和按钮放在一起。`lists.css` 里旧的 `.dk-ended-row` 只剩左栏在用，规则挪到 `coordinator-list.css`。不动 `coordinator.css`。

**文档**（同一个提交）

- `kb/docs/web/home-and-projects.md`「中栏的等待和工作页」：怎么结束，留在原处的规则。
- `kb/docs/coordinator/ui/02-work.md`「所有 Coordinator」：左栏也能结束，打开着的那个留在原页。「End 和 end 之后」加一句列表里也有入口。
- `kb/docs/coordinator/ui/04-deck.md`「进行中的 Coordinator」：⋯，以及「重新打开」的新位置。
- `kb/docs/storybook.md`：新故事。

### 和别的 Task 的重叠

2026-12-22 核对。都在同一个主工作区，提交时只带自己的路径（`git commit -- <路径>`）。

| Task | 状态 | 会碰到的文件 |
|---|---|---|
| T21 Issue 弹窗和 Deck 的 Markdown | 已提交（38660b741） | `DeckPage.stories.tsx`、`home-and-projects.md`、`02-work.md`、`storybook.md`。在它的版本上改就行 |
| T9 模型页面 | 还没提交，**等它提交后开工** | 没有必须一起改的文件。它在改 `coordinator.css`、`ThreadColumn.tsx`、`DeckHeader.tsx`、`storybook/fake-server/coordinators.ts`、`test/deck-fake-contract.test.ts`、`lib/sync.ts`，本任务都不用改。它还会给 `kb/docs/storybook.md` 加自己的故事，两边都要加一行 |

假 Server 已经有结束、重开和详情里的提醒，应该不用动。要动 `fake-server/coordinators.ts` 时，先确认 T9 已提交。

### 实施步骤

- [x] T9 没提交就开工：重叠只剩 `kb/docs/storybook.md`，两边各改自己的行
- [x] `endConfirm`、`commandFailure`、`coordinatorLists`、`mayRelease`：先写测试，看到失败，再实现
- [x] `endFacts`、`sync.deck.end`：同上
- [x] 在左栏里先接上菜单和确认，确认没被裁、焦点没丢（「风险与待定」前两条）
- [x] `CoordinatorRows.tsx` 和样式，两处一起
- [x] 两个故事，文档
- [x] 截图：Deck 和左栏各一张，放 `tmp/2026-12-22-deck-end-coordinator/screenshots/`
- [x] 收尾的测试、类型检查，提交

实施时和上面写的不同的几处：

- **记下的状态只用到读到的跟上为止**（`caughtUp`），之后按读到的画。原来写的「不管读到的是什么」会让在工作页上重新打开的那个一直显示已结束，点「重新打开」还会报错。
- **`kept` 在发出「结束」时就建**，不等成功。推送可能比答复先到，那时行已经要跳走了。
- **`commandFailure` 的第三个参数是 `{ name, unsent }`**。`unsent` 用在读不到详情时：命令还没发，一定没结束，不能说「不确定」。
- **菜单和确认写在行里，不另外挂到 `.crd`**。Radix 用 `position: fixed`，在真实布局里没有被左栏裁掉。
- **只有键盘操作才把焦点还给 ⋯**。鼠标用完再由脚本还回去，浏览器算成 `:focus-visible`，会留一圈焦点框，结束的行也一直收不走。

### 测试与验证

| 测什么 | 放在哪 |
|---|---|
| `endConfirm`：三种情况各自和同时出现；几个提醒；都没有时 `interrupts` 为假；不传第三个参数时和现在的文字一样 | `test/coordinator-lifecycle.test.ts` |
| `coordinatorLists`：几个例子，加一个固定种子的 property test。任意的行和 `kept`：每一行恰好出现一次，记下的都在 `open`，`order` 里的相对顺序不变，`kept` 为空时等于现在的分法 | `test/deck-work.test.ts` |
| `mayRelease`：四个条件各缺一个都不收，时间用参数给 | `test/deck-work.test.ts` |
| `endFacts` 不写缓存；`end` 重复提交、离线、答复丢了，和 `reopen` 一致 | `test/coordinator-sync.test.ts`、`test/deck-sync.test.ts` |
| Deck：没在做事的直接结束，留在原处，重新打开；有 Worker 在工作的先确认，取消后还在 | `features/deck/DeckPage.stories.tsx` 加一个故事 |
| 左栏：结束正打开着的那个，地址不变，Thread 变成只读 | `pages/CoordinatorList.stories.tsx` 加一个故事 |

- 故事里不等那 3 秒，收走的规则只在 `mayRelease` 里测。
- 收尾：`pnpm test:remote unit --changed`、`pnpm test:remote stories`、根目录 `pnpm typecheck`。没改会话、Dispatcher 和协议，不用真实的 claude 走查。
- 可靠性清单对 R1（假 Server）和 R7（同一状态的文字）。
- 细看交给用户在浏览器里做：iPad 触屏上没有 ⋯，深色。
