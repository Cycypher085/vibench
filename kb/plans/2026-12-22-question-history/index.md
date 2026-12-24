---
created: 2026-12-22
updated: 2026-12-23
tags:
  - coordinator
  - questions
  - design
  - web
---

# 回看每一个问题

> 用户已批准（2026-12-23，原型 A31-2、方案 A32-2），已实施（T77），API 183。做成的样子见 `kb/docs/coordinator/ui/02-work.md`「回看问过的问题」。先看[可以操作的原型](mockups/question-history.html)：在左侧栏展开「已结束」，点开一组；在中间停在 Q 编号上、点开。
>
> 第二版按用户的意见改成按组归拢：左侧栏一个条目是一组问题，写明是哪个 Worker 的、属于哪一项工作。

## PRD

### 背景

问题答完就很难再找回来：

- 左侧栏的 Questions 只列等你回答的和还没发给你的，答完就消失。
- 文字里的 `Q10` 停上去没有提示。`T3`、`F2`、`D2` 都有。
- 点 `Q10` 只是滚到提问的那张卡片，上面只有选中的那一项。当时还有哪些选项、各自的说明、影响，都看不到。
- 一个 Coordinator 会在不同的工作上运行很久，问题最多的一个有 338 个，约 200 组。只按时间一题一题列出来，分不清是哪一项工作、哪个 Worker 的。

### 目标

- 任何时候都能查到问过的每一个问题：当时怎么问的、有哪些选项、你怎么答的、什么时候。
- 在左侧栏一眼看出每组问题是哪个 Worker 的、属于哪一项工作。

回答问题的主要入口不变，仍然在中间的 Thread。

### 功能与交互

**一组是一次问你的那几个问题。** 和现在 Thread 里的一张问题卡片是同一个范围，一组最多 6 题，只来自一个 Worker。还没发给你的，一次提出的算一组。

**左侧栏的 Questions，一个条目是一组。**

- 位置不变，在 Flags 后面、Tasks 前面。
- 每个条目三行：
  1. 编号和 Worker，如 `Q9–Q11 search-web`，右边是多久以前。
  2. 这个 Worker 提问时手上的 Task，如 `T6 搜索结果列表和跳转`。
  3. 第一个问题的题目。不是已答的，前面写「等你回答」「还没发给你」「没回答」「已取消」。2026-12-23 改（#177，用户在 Q133 同意）：有题在等你的组写第一道还在等的，编号仍写整组。
- Coordinator 自己问的，第一行写 `Coordinator`。如果是看了某个 Worker 的回复后问的，第二行写那个 Worker 和它的 Task，如 `search-backend · T7 旧消息在后台补建索引`。
- 先列等你回答的组，再列还没发给你的组。
- 下面一行「已结束 11 组」，默认收起。展开后最近结束的在上面，按天分段，先列 10 组，再点「显示其余 N 组」。
- 小标题写全部组数，如「Questions · 13 组」。现在写的是还没结束的问题数。
- 桌面上停在条目上，列出这一组的每个问题和结果。
- 从来没有过问题时，这一节不出现，和现在一样。

**点开左侧栏的一组。** 还有题等你回答的，打开答题卡片，和在 Thread 里点一样。其余的打开整组详情，一次看完，从上到下：

1. 来自哪个 Worker，哪个 Task。Task 能点开。
2. 每个问题依次列出：题目、影响、全部选项和说明，标出「建议」和「你选的」，还有你另外写的话。取消的写明原因，没回答的写明没回答。
3. 你给整组写的补充。
4. 当时附的参考文件，点了打开那一版。
5. 过程：谁提出、什么时候发给你、什么时候回答或取消、你等了多久才答。「发给你」和「你回答了」能点，回到 Thread 里的那个位置。

**在 Thread 里点某一个问题，只看那一个。**

- 能点的地方：文字里的 Q 编号、你的回答气泡里的编号、已经答完的问题卡片里的一行。Worker 会话里的问题卡片也一样。
- 详情的内容和上面相同，只列这一个问题。底部有「查看整组 3 个问题（Q9–Q11）」，点了切换到整组。
- 这个问题还在等你回答时，打开答题卡片，和现在一样。
- 桌面上停在 Q 编号上出一个小框：题目、结果、谁问的和时间。手机没有悬停，直接点。

详情和 Task、Flag、Decision 的详情是同一种弹窗，手机上从底部出来。

**和现在不一样的地方。**

- 点已经答完的 Q 编号，以前滚到卡片，以后打开详情。要回到卡片，点详情里的「发给你」。
- 左侧栏里等你回答的问题，以前一题一行，以后一组一行。
- 左侧栏里还没发给你的问题，以前在原地展开，以后也打开详情。
- 从通知和首页点进来的不变，已经答完的仍然滚到那张卡片。

**边界情况。**

- **查不出是哪项工作时不写，不猜。** 在问题最多的 7 个 Coordinator 的 625 组里，约九成能写出 Worker，约八成能写出 Task。其余多半是 Coordinator 自己问的，或者当时同时看了几个 Worker 的回复。
- **Task 按提问那时算。** Worker 后来换了工作，旧的问题不跟着变。手上同时有几个 Task 时，写最后交给它的那个。
- **一组里结果不同时按最要紧的归。** 有一题等你就算等你回答。答了一部分的写「已答，其中 1 题没回答」。
- **Coordinator 已经结束时**，没答的组也归到「已结束」，写「end 时还没回答」。Reopen 后回到「等你回答」。
- **发出的时间和整组补充要另外读取。** 读不到时，详情的其余内容照常显示，在过程里写明没读到，可以重试。

### 不做的事

- 在左侧栏或详情里直接回答。
- 改已经提交的回答。
- 切换成按 Worker 或按 Task 归类。每组已经写明这两样，只看一个 Worker 的可以去它的会话，那里有「已处理 N 个问题」。
- 筛选和搜索问题。找具体的话用现有的消息搜索。
- 把被取消的问题和后来重新问的那一题连起来。现在没有记录它们的关系。

### 验收标准

1. 左侧栏里一次问的几个问题只占一个条目，写着编号范围、Worker 和 Task。
2. 点左侧栏里一组已结束的问题，一次看到组里每一题当时的全部选项、说明、建议，以及你选的和写的。
3. 给整组写过补充的，详情里看得到。
4. 在 Thread 里点一个已答的 Q 编号，只看到那一题，并能切换到整组。
5. 停在 Q 编号上，看得到题目、结果和时间。
6. 提交回答后，这一组马上移到左侧栏的「已结束」里。
7. 已取消和没回答的问题都查得到，取消的写明原因。
8. 在左侧栏点等你回答的一组，打开答题卡片，和在 Thread 里点一样。
9. 从详情能回到 Thread 里提问和回答的位置。
10. 手机上除了悬停，以上都成立。返回时先关详情，再回到「全局」。

## Tech Design

### 方案

页面已经有每个问题的题目、影响、选项、回答和取消原因，也有分组用的 `askedEntry`，只是没有画出来。主要改 Web：左侧栏按组列，再把 Question 接进 Task、Flag、Decision 共用的详情和悬停。Server 补上页面没有的三样：属于哪项工作、发给用户的时间、整组补充。

关键取舍：

- **属于哪项工作放进全貌。** 左侧栏每个条目都要直接显示它，打开时再读就来不及。每题只多一个 Worker 名和一个 Task 编号，Task 的标题页面自己有。
- **发出的时间和整组补充，打开详情时才读。** 只有详情用得到，放进全貌会让每次读取都变大。Task 的正文也是打开时才读。2026-12-22 查 live，599 次回答里有 100 次写了整组补充，有时真正的答案就写在那里，缺了就不算完整回顾。
- **Task 用 Artifact 现有的规则推算，不加列。** 「这个 Artifact 是为哪个 Task 交的」已经有一套算法，问题用同一套。旧的问题不用迁移就能显示。
- **位置固定，不学 Flags 沉下去。** Flags 没有内容时移到倒数第二，是用户定的。Questions 收起后只占两行，留在原位更好找，提交回答时也不会跳走。

### 数据变动

没有。不加表、不加列，没有迁移。

### 接口变动

- 全貌里的 `CoordinatorQuestion` 加一个字段：

  ```ts
  /** 问的是哪项工作，按提问那时算。 */
  about: {
    /** forWorker；Coordinator 自己问的，取提问那一批里唯一一个有回复的 Worker。没有或不止一个是 null。 */
    worker: string | null;
    /** 那个 Worker 当时手上的 Task，如 "T6"；没有是 null。 */
    task: string | null;
  };
  ```

- 新增 `GET /api/coordinators/:id/question-groups/:group`，`:group` 是 `askedEntry`，和现有的提交接口同一个编号。没有这一组时回 404：

  ```ts
  interface CoordinatorQuestionGroupDetail {
    /** 发给用户的时间；从没发出是 null。 */
    askedAt: string | null;
    /** 提交回答的那条 Thread 记录；没答过、全被取消是 null。 */
    answer: { seq: number; note: string | null } | null;
  }
  ```

- `API_VERSION` 加一，取号以合入时 master 上的为准。升级后页面要刷新一次，和平时一样。

### 风险与待定

- **和别的改动同时改 `API_VERSION`。** 写这一版时 master 是 181，发送消息后立即显示（T66）从 182 取号，`worker-questions-loop` 分支也有接口改动。后合入的那个重新取号、重新记指纹。
- **和 T66 都改 `ThreadColumn.tsx`。** 那边改消息的发送和气泡，不改答题。这里只改回答气泡里的编号和问题卡片，行为没有重叠。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

Web 的都在 `apps/web/src/` 下：

- `lib/coordinator-question.ts`：`questionGroups` 按 `askedEntry` 分组，但跳过没发出的（`proposedEntry === askedEntry`）。`waitingRows` 给左侧栏逐题的行。
- `features/coordinator/ProposedQuestions.tsx` 的 `QuestionSection` 是左侧栏那一节。`ProposalTag` 也用 `GoQuestion`。
- `features/coordinator/parts.tsx`：`ShortRef` 里 Q 编号单独一支，只有 `goQuestion`，没有悬停。T、F、D 走 `RecordLinks` 和 `PreviewRef`。`Section` 的 `count` 是数字。
- `features/coordinator/CoordinatorWorkPage.tsx` 的 `goQuestion`：这一组还有题等着就打开答题面板，否则 `goCard` 滚到组卡。没发出的题不在任何一组里，点了没有反应。
- `features/coordinator/RecordDetail.tsx`：`recordIndex` 收 Task、Flag、Decision，`useRecordDetails` 管选中的编号、手机的 `record` 层和关闭后跳到 Thread。
- `features/coordinator/QuestionCard.tsx` 的 `GroupCard`：Thread 和 `WorkersColumn.tsx` 的 `WorkerQuestions` 共用。
- `features/coordinator/ThreadColumn.tsx` 的 `Input`：`user.answer` 气泡，编号是普通文字，「回答 Q1–Q3」走 `asked.onCard`。
- `app/coordinator-queries.ts` 的 `useCoordinatorTask` 是「打开时才读」的样板。

Server 和 Coordinator 包：

- `packages/coordinator/src/components/artifact-about.ts` 的 `artifactAbout`：按 `crd_assignments` 找一个 Worker 在某条记录时手上的 Task。五处在用：`reads.ts`、`board.ts`、`clocks/quiet.ts`、`components/reviews.ts`、`components/overview-card.ts`。
- `packages/coordinator/src/reads.ts` 的 `questionReferences`：已经按提问的那一批读出 Worker 的回复，给每题出 `sources` 和 `materials`。`apps/server/src/domain/coordinator-views.ts` 把它并进全貌。
- `components/questions.ts`：发出 Worker 提的题时，几个 Worker 的混在一起会被拒绝（`mixed_workers`），所以一组只有一个 `forWorker`。

### 逻辑变动

**Server 和 Coordinator 包**

- 从 `artifactAbout` 里取出「Worker 在某条记录、某个时间手上的 Task」，成为单独的函数，Artifact 和问题都用它。`artifactAbout` 的结果不变。
- `questionReferences` 每题多给 `about`：
  - Worker 有 `forWorker` 就用它，否则看提问那一批里有回复的 Worker，正好一个才用。
  - Task 按提出时算：Worker 提的用 `proposedEntry`，其余用 `askedEntry`，时间用 `createdAt`。
- 加按组的读取：`askedAt` 取 `askedEntry` 那条记录的 `at`，`askedEntry` 等于 `proposedEntry` 时是 null。`answer` 取 `kind = 'user.answer'` 且 `links` 里有组内题号的那条。跳过的题也在 `links` 里。
- `apps/server/src/domain/coordinators.ts` 和 `http/app.ts` 照 `tasks/:n` 加路由，`packages/http` 加类型，更新 `api-contract.ts` 和指纹。
- 假 Server 跟着加：`storybook/fake-server/coordinators.ts` 和 `storybook/coordinator/project.ts`。

**Web**

- `lib/coordinator-question.ts`：
  - `questionBoard(questions, { now, limit, ended })`：全部问题按 `askedEntry` 分组，包括没发出的，分成等你的、没发的、已结束的三段。已结束的按组里最晚的 `statusSince` 从新到旧，同一时刻按 `askedEntry` 从大到小，再按天分段，给出其余的组数。替换 `waitingRows`。`questionGroups` 不动，Thread 还在用。
  - `groupState(group, ended)`：一组的状态和「其中 1 题没回答」这类说法。
  - `questionPreview`、`groupPreview`：悬停的内容。结果沿用 `closedWords`、`cancelWords`，编号范围沿用 `answerRange`，不连续的编号照它的写法。
  - `questionSteps(questions, detail)`：过程的各步、说法和跳到哪里，整组和单题共用。
- `CoordinatorWorkPage.tsx`：
  - 点一题：这一题在等且能答，打开面板，否则打开这一题的详情。
  - 点一组：组里有题在等且能答，打开面板，否则打开整组详情。
  - 地址里的 `?question=`（`fromUrl`）和 `ProposalTag` 仍按现在的规则去面板或组卡，所以和上面分成不同的函数。
- `RecordDetail.tsx`：选中的可以是一题，也可以是一组，两种用同一个 `QuestionBody`，传入要列的题。选项用 `OptionWords`，参考文件用 `ArtifactChips`，Task 用现有的编号链接。跳到 Thread 沿用 `RecordDialog` 的 `jump`。「你回答了」跳到回答气泡，不是问题卡片。Decision、Flag 详情里的「关联问题」变成能点的，点了看那一题。
- `parts.tsx`：`ShortRef` 的 Q 也走 `PreviewRef`，预览加一行时间。`Section` 的个数能带「组」字。
- `QuestionSection` 改成一组一个条目，加「已结束」，去掉原地展开。`ProposalTag` 在回复下面的展开不动。
- `GroupCard`：整组都不等了，每一行是按钮，打开那一题的详情。
- `ThreadColumn.tsx` 的回答气泡：编号换成 `ShortRef`。「回答 Q1–Q3」不变。
- 传给 Thread 块的 `previews` 只在问题的内容变了才换，用 `useKept`，`test/coordinator-redraw.test.tsx` 守着。
- 样式从原型的「新加的样式」一段搬进 `coordinator.css`。

### 实施步骤

- [x] 1. 接口：先写测试，再加 `about`、按组的读取、路由、类型和版本号，假 Server 同步。
- [x] 2. `lib/coordinator-question.ts` 的函数和测试。
- [x] 3. 左侧栏按组列，加「已结束」。
- [x] 4. 详情（整组和单题）、悬停和点击规则，包括问题卡片和回答气泡。
- [x] 5. 文档：`kb/docs/coordinator/prd.md` 5.5 和 5.7（去掉「Question 不进左栏」）、`ui/02-work.md`「左栏」「Worker 提的题」、`03-workers.md`、`kb/docs/server-api.md`。

### 实施时补的几处

原文没写到，按最接近的规则定的：

- Coordinator end 时还没发给你的组也归到「已结束」，写「end 时还没发给你」，不写「end 时还没回答」：你没见过这几题。
- 整组提交时一题都没答的，写「你提交时都没回答」。
- 只取消了组里几题时，过程里写明是哪几题。
- 悬停上的时间，已经结束的写结束的时间，还没发给你的写提出的时间。发出的时间要打开详情才读，悬停上不写。
- 在 live 数据的副本上，`about` 让最大的那个 Coordinator（352 题、208 组）的全貌多 16 KB，共 964 KB。展开「已结束」0.1 到 0.4 秒，208 条全部画出 0.1 到 0.8 秒，慢的那次本机同时在跑别的任务。

### 测试与验证

| 验收 | 怎么验 |
|---|---|
| 1、5、6、7 | `test/coordinator-question.test.ts`：各种状态和混合状态的组、简要、过程和排序。分组另写固定种子的 property test：每一题正好出现在一组里，三段加起来是全部组，没有重复 |
| 1 | Server 测试 `about`：Worker 提的、Coordinator 自己问的（那一批有零个、一个、几个 Worker 回复）、Worker 后来换了 Task、手上有几个 Task、从没分配过。`artifactAbout` 现有的测试不改，照样通过 |
| 2、3 | Server 测试按组的读取：直接问的、Worker 提出后发出的、没发出的、跳过的、取消的、带整组补充的、成组之前的旧回答。两样都用 `test/coordinator-fake-contract.test.ts` 对照假 Server 和真实 Server |
| 2、4、8、9 | `CoordinatorQuestions.stories.tsx` 加一条：答完一组，在左侧栏点开整组，跳回 Thread，再点其中一题只看到那一题。`History` 和 `test/coordinator-question-return.test.tsx` 守着从通知进来仍到卡片 |
| 10 | 手机故事一条：从「全局」点进详情，返回先回到「全局」 |
| 样子 | 截一两张图确认能用，细看由用户在浏览器里做 |

收尾跑 `pnpm typecheck`、`pnpm test:remote unit --changed`、`pnpm test:remote stories`。不涉及会话逻辑、Dispatcher 和协议，不用对着真实的 claude 走查。
