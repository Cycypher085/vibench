# 自动排队：Issue 持有主分支、排队与手动释放，worktree 验收后自动合并（#41）

## Context

同一个项目目录里同时有两个 Issue 写代码，会互相踩。#51 做了第一步：执行 plan 时如果目录被别的 Issue 占着，Server 回 409 `main_branch_busy`，Web 让用户选【改成 worktree 执行】或【仍然执行】，【排队】按钮显示了但不能点。#51 的占用是按会话算的：会话停下来等人就放开。直接启动、新建会话、合并都不检查（`apps/server/src/domain/main-branch.ts`，`kb/known-issues.md`「主分支占用的范围」）。

MVP PRD 5.3 设计过工作区写锁和等待队列（M4）：锁到 Issue 验收通过或取消时才放开；P1 有「merge 队列」，worktree Issue 验收通过后自动合并，合并期间也持有主分支的写锁。状态 `waiting`「等待中」一直预留没用。

这次补上排队，并且把占用改成按 Issue 持有。

## 与 v1 的差别

v1 判断「写代码」用的是排除法：Issue 启动过一条不是规划、也不是设计的会话，就一直持有主分支。这样手动开的讨论会话（比如 #41 的 session #2 discuss，`manual`、purpose 为 null、plan mode 关）也会让 Issue 占住 master；直接执行拿来讨论、没人管的 Issue 会一直锁着 master，也没有出口。v2 改成：

- **只有会改代码的会话才占用**（白名单），存成会话快照 `writesCode`。验收会话也算。手动新建的会话由表单里的「改代码」开关决定。
- **会占用的新会话也要排队**：返工、验收、打开了「改代码」的手动会话，被挡住时和执行 plan 一样弹出选择。
- **【释放主分支】**：用户可以手动放开；Agent 在工作时不能点。Agent 验收 pass 也走同一个放开机制。
- **放开之后再占用**：这个 Issue 改代码的会话又开始工作，就重新占用。
- **醒目提示只放在 Issue 头部**：持有时显示「🔒 占用主分支」、持续时间、排队在等它的数量，以及【释放主分支】。

## 2026-11-10 重构之后的核对

这份 plan 写在「文件单独成层」「统一成提交」两期重构（[总 plan](2026-11-10-submission-model/index.md)，API 27 → 28，已上线）之前。重构后对着 `d6336606` 逐项核对过，结论是**设计不用改，只改了下面几处写法**：

- 重构动的是验收、Code Review、产物的存法和叫法（`submissions`、`files`），没有动主分支占用、会话启动、状态和类别。plan 引用的函数和文件都还在原处：`main-branch.ts` 的 `occupants`、`worksHere`，`service.ts` 的 `executeSelected`、`startSelectedIssue`、`createSelected`、`mergeSelected`、`switchSelected`、`startFollowUp`，`launch.ts` 的 `prepareStart`、`prepareExecution`、`prepareAppend`，`lifecycle.ts` 的 `enterToMerge`、`reopenIssue`，`categories.ts` 的 `setIssueStatus`，`ingest.ts` 的 `issueChanges`。
- 放开主分支挂的那一处没变：`reports.ts` 的 `applyReport` 里 `'verdict' in outcome` 那一支。重构只把它前面写提交的代码换成了 `submit`。
- **`API_VERSION` 28 已经被重构用掉，这次是 29**。`api-contract.ts` 里每次改接口各有一个常量（27 是 `API_MAIN_BRANCH`，28 是 `API_SUBMISSIONS`），这次照样加一个。
- 迁移排在 `20261110044802_submissions` 之后。回填的断言按 `apps/server/AGENTS.md`「迁移」写在 `test/migration.test.ts`。
- Web 的路径写全：FakeServer 在 `src/storybook/fake-server/`，`IssueMeta.tsx` 在 `features/workbench/`。
- 「上线影响」重新看过：新出现的 #53 一上线就会持有主分支，见该节。
- 新建会话的「改代码」开关和 #53（新建会话加「设计」）有交集，规则改成按 `purpose` 是否带值来写，谁先做都不冲突。
- `kb/todo.md` 里「同一个项目的合并排队」由这次解决，文档一节加上勾掉它。

plan 里没有用到重构废掉的词（batch、record、round 指次数、upload 指产物提交）。

## 2026-11-12 开工前的核对

11-10 之后又上线了 API 29–35（设计页面、设计模板、外观、上次的选择、去掉 `claudeSessionId`、plan 属于 Issue）。对着 `efa44109` 再核对一遍，**设计不变**，以下几处以这里为准：

- **版本号和迁移**：`API_VERSION` 35 → **36**，常量仍叫 `API_QUEUE`（注释写「API 36」）。迁移排在 `20261111140846_plan_version_ended_as` 之后。下文写 29 的地方都按 36 读。
- **plan 属于 Issue**（[plan](2026-11-11-plan-as-issue-data.md)）：一版 plan 只在发回、执行或有新版时才不再等审阅，停会话、新建会话、结束 Issue 都不影响它。所以排队期间 plan 一直是待审阅，不用另加保护；交这一版的会话被删掉后，执行接在主会话后面（`executeSelected` 的 `planning = source ?? takenOver`），准入照常走这条路。place 的取法改成「同设备用 `planning` 的 `cwd`」，`planning` 就是这个变量。
- **#53 已上线**：新建会话的 `purpose` 已有 `design`，「带了值的 `purpose` 不能和 `writesCode: true` 同时带」直接覆盖它。
- **发消息离开 `waiting`**：现在的代码里，给主会话发消息不会改 `waiting`（`clearIssueError` 不含它），「离开 `waiting` 就丢掉条目」接不上。改为：`clearIssueError` 在**用户的输入已送达**（带 `sent` 的那条路：发消息、回答提问）时也把 `waiting` 改成 `running`，从而丢掉条目；回合开始（`ingest` 里不带 `sent` 的调用）仍不改，自动恢复不会打断排队。只看主会话：给更早的会话发消息不改 Issue 状态，排队留着。
- **上次新建 Issue 的选择**（API 32）不记 `autoMerge`：它是每个 Issue 自己的开关，默认关。
- 「上线影响」里 #53 的情况要在部署前重新看。

## 2026-11-12 实现时的取舍

Server 部分做完时和下文不同的几处，以这里为准（文档已按实现写进 `kb/docs/server-api.md`「主分支持有与排队」）：

- **A 也算正在启动的会话**：`startedAt` 不为 null，**或者**会话是 `starting`。准入建好会话到收到 `session.started` 之间，队首已经离开队列，不算它就会让下一个条目也被准入。启动失败的会话变成 `failed`，照旧不算。
- **暂时的错误**多了 `dispatcher_disconnected`、`main_session_busy`（执行旧会话交的 plan 时主会话在工作）、`issue_lifecycle_busy`、`continue_in_progress`、`answer_submitting`：都是等一会儿就会好的。
- **合并条目的恢复**：Issue 还有 `toMergeAt` 时回 `pending_merge`（取消时再置 `merge_ready`），没有了（例如中途合并排的队）回 `running`。
- **直接启动的排队**按「还没有会话」判断，不看状态：出错但从没建过会话的 Issue 也会排队。
- **发回 plan** 丢掉这个 Issue 的任何待准入条目，不只是这一版的。
- **重新占用**在发消息、回答提问的受理时由 `reclaimFor` 做，对象是收到输入的那条会话，主会话和旧会话都算。
- 新建会话的 `writesCode` 冲突是 400 `invalid_request`（和 `kind` 与 `planMode` 冲突的 422 不同），按 plan 第 4 节。

## 2026-11-12 验收

Codex 按 [验收 brief](2026-11-12-auto-queue-acceptance-brief.md) 对着真实 claude 走了两轮（`pnpm stack`）：

- 第一轮不通过（`tmp/2026-11-09-auto-queue-acceptance/report.md`）：不带消息恢复排队中 Issue 的规划会话会丢掉排队（P2）；自动合并的排队说明写成「自动自动合并」（P3）；手机上新建会话排队后跳到旧会话页。修在 `2d7c46d5`、`d3a657f4`。之前收尾时还修了列表逐个查队列的 N+1（`8e46b9c0`）。
- 第二轮通过（`report-round2.md`）：P2 重走第 4 步通过；排队后留在 Issue 页；补齐第 7–8 步的时序（A 持有时 B 重新占用，A 验收 pass 后 C 仍等 B，B done 后 C 才开始）。P3 由单元测试守着，没重开合并页面。
- 没有走到的：带消息恢复离开队列只有单元测试；排队的新建会话没能开始的分支没在真实环境触发。上线前的核对记在 `kb/next-up.md`。

## 用户已定

- **排队的是 Issue，不是会话。** 一个 Issue 在主分支上开始改代码，就**持有**这个目录，直到 Issue 进入最终状态（done / cancelled）或被放开。会话停下来等人（包括等你验收）**不放开**。这样可以避免：A 做完、在等人验收时，B 开始在 master 上提交；A 再验收或返工时排到了 B 后面，验收的内容也混进了 B 的改动。
  - **Agent 验收的结论是「通过」时放开**，队列可以往前走。我们信任 Agent 的判断。`needs_user`、`fail` 都不放开。
  - 这条规则**取代了 Issue 描述里的第 2 条**（等人时就放开），也取代了 #51 的放开规则。#51 的提示弹层改用新的判断。
- **「改代码」按白名单判断**：执行 plan、直接执行的初始会话、验收会话、打开了「改代码」开关的手动会话。规划、设计、Code Review、普通的手动会话（讨论等）不占用，所以两个 Issue 都在规划、设计或讨论时可以并行。
- **新建会话表单加「改代码（占用主分支）」开关**：主分支 Issue 才显示。默认开：默认会话（空白）更可能改代码，所以开关一开始就是勾上的，用户明确取消才不占用；返工模板、自定义模板同样默认开。验收固定开，规划、Code Review 不显示。不另加「按设计实现」之类的模板（2026-11-11 用户定）。
- **会占用的新会话被挡住也排队**：和执行 plan 同一个提示，【排队】是主按钮，另有【仍然开始】【先不】。
- **【释放主分支】**：持有中的 Issue 可以手动放开，队首随后自动开始。Agent 在工作或 Reporter 在整理时不能点，要先打断或等它停下。
- **持有的醒目提示只放在 Issue 头部**：不加卡片标记、项目级横条和占用过久的提醒。
- 执行 plan 遇到占用：保留 #51 的弹层，【排队】可以点，并且是主按钮；【改成 worktree 执行】【仍然执行】排在它后面。
- 主分支 Issue 的「直接执行」（初始会话不是规划也不是设计）在启动时也查占用，被占用就**自动排队**，不弹选择。
- worktree Issue 加一个「验收通过后自动合并」开关（`autoMerge`），每个 Issue 一个，默认关，已启动的也能改。打开后，点验收通过进入 To Merge 时自动排进合并队列。
- 同一个目录的队列**严格先来先到**，执行、启动、新建会话、合并按入队时间排。

## 概念

### 目录（place）

沿用 #51 的 `Place { deviceId, cwd }`：同一项目、同一设备、同一目录才算同一个。
- 执行 plan：与 #51 的 `checkBusy` 相同（同设备用规划会话的 `cwd`，主设备用 `project.path`，子设备用 `SubDeviceService.checkoutPath`，算不出时不检查）。
- 直接启动：`issue.deviceId ?? project.deviceId`，目录取法同上。
- 新建会话：`placeAfter` 给出的 `deviceId`、`cwd`，就是新会话要运行的地方。
- 合并：`(project.deviceId, project.path)`。合并会话自己的 `cwd` 是 worktree，但它最后在项目目录里执行 `git merge`，并且要求目标分支在 rebase 之后没有移动（`MERGE_PROMPT_DEFAULT` 第 5 步），所以它占的是项目目录。

### 改代码的会话（`writesCode`）

会话创建时定下，存成快照（`sessions.writesCode`），重试、恢复沿用，之后不改。规则只看这一列，不看 name，也不再用「不是规划、不是设计」去排除。

| 会话 | `writesCode` |
|---|---|
| 执行 plan（`source: execute`） | true |
| 直接执行的初始会话（`source: start`，`purpose: default`） | true |
| 验收（`source: acceptance`，自动接力或手动新建） | true |
| 合并（`source: merge`） | true（只在下面的 B1、B2 里用到） |
| 手动新建（`source: manual`） | 请求里的 `writesCode`，接口不带就是 false（Web 表单默认勾上，所以总会带） |
| 规划、设计、Code Review、Reporter，以及任何 plan mode 的会话 | false |

- 手动新建时，`writesCode: true` 和 `planMode: true`、带了值的 `purpose`、`kind: review` 不能同时带：400 `invalid_request`。`kind: acceptance` 总是 true，不看请求。`CreateSessionInput.purpose` 现在只有 `planning`；#53 如果给新建会话加上 `design`，同样算不改代码，这条规则不用再改。
- worktree Issue 的手动会话照样存这个值，但不影响任何规则：A 只看没有 worktree 记录的 Issue。

### 持有（holder）

Issue I 持有 place P，要同时满足：I 不是草稿、不是 `waiting`、没有结束，**没有被放开**（`mainReleasedAt` 为 null），并且下面任意一条成立：

- **A. 在主分支上改代码**：I 没有 worktree 记录（`issue_worktrees`），并且 I 有一条会话：
  - 在 P 上（`deviceId` 和 `cwd` 都相同）；
  - `writesCode` 为 true；
  - 真的启动过（`startedAt` 不为 null）。启动失败、没跑起来的会话不算，所以准入后启动失败不会卡住队列。
- **B1. To Merge 中的合并**：I 有 worktree 记录，P 是项目目录，`toMergeAt` 不为 null，并且 I 有一条在 `toMergeAt` 之后建立、启动过的合并会话（`source === 'merge'`）。合并之后要人处理（`merge_incomplete`、`merge_needs_user`、`merge_verification_failed`），I 仍然持有；I 自动完成或被取消时放开。用户在 To Merge 里另开返工会话会清掉 `toMergeAt`（`markIssueRunning`），I 回到 worktree 里干活，这时也放开。
- **B2. 中途合并正在进行**：I 有 worktree 记录，P 是项目目录，主会话是合并会话，I 是 `running`、没有关注、没有搁置，主会话还活着，或者中断后会自动恢复（即 #51 规则 2 的形式）。中途合并之后 I 继续在 worktree 里工作，所以只在合并进行期间持有。

### 放开与重新占用

`issues` 加两列：`mainReleasedAt`（被放开的时间，null 表示没放开）、`mainReclaimedAt`（最近一次重新占用的时间）。

- **放开**：写 `mainReleasedAt = now`。
  - Agent 验收 pass：`reports.ts` 应用验收结论时，结论是 `pass` 并且 I 正持有，就放开，记活动 `main_released { by: 'acceptance' }`。不再像 v1 那样按「`pending_acceptance` 加最近一次结论」去推算。
  - 用户点【释放主分支】：见 Server 第 6 节，记 `main_released { by: 'user' }`。
  - 重新打开已结束的 Issue（`lifecycle.ts` 的 `reopenIssue`）：直接写 `mainReleasedAt`，不另记活动。重新打开不算改代码，之后有改代码的动作才占用。
- **重新占用**：I 的一条 `writesCode` 会话又开始工作。具体是两种情况：
  - 收到它的 `session.started`（新建、准入、恢复、重试都会有）；
  - 用户给它发消息、回答它的提问，Server 受理的时候。

  这时 `mainReleasedAt` 置 null，`mainReclaimedAt = now`，记 `main_reclaimed { sessionId }`。发消息、回答、恢复、重试都不查占用、不排队（见「不做」）。新建的会话会先走排队，所以它启动时已经被准入了。
- **持有开始的时间**（Issue 头部显示用）：有 `mainReclaimedAt` 就用它，没有就取 A 里最早启动的那条会话的 `startedAt`。B1、B2 取合并会话的 `startedAt`。
- 删光会话、退回草稿时，两列都清空。Issue 结束后本来就不持有，两列不动。

由此得出：
- 改成 worktree（#51 的切换）之后，A 不再成立：已有的会话留在项目目录，之后的工作都进 worktree。
- 只做过规划、设计、Code Review 或讨论的 Issue 不持有。
- 「仍然执行」「仍然开始」「立即开始」进来的 Issue 也成为持有者，所以可以有多个持有者。只有持有者全部放开，队首才准入。
- Issue 自己已经是持有者时，它的执行、启动、新建会话、合并都不查占用：它本来就持有这个目录。

### 排队与准入

- 每个 Issue 最多有一个**排队条目**，记着 place、要做什么（执行哪一版 plan / 启动 / 新建哪条会话 / 合并）、发起者、入队时间。
- 条目在等的时候，Issue 的状态是 `waiting`。**Issue 是 `waiting` 等价于它有一个待准入的条目**，见 Server 第 7 节。
- **挡住一个新请求的**：P 现在的持有者（不含自己），加上 P 上所有待准入的条目（不含自己）。所以 P 空着但队里还有条目时（例如设备离线），新来的请求也排在后面，不插队。
- **准入**：队首条目的 P 没有其他持有者，并且设备在线，就自动开始它要做的事。开始之后它成为持有者，后面的继续等。

## Server

### 1. 持有的判断：重写 `apps/server/src/domain/main-branch.ts`

```ts
export interface Place { deviceId: string; cwd: string }
export interface BranchHolder { id: string; number: number; title: string; status: IssueStatus; queued: boolean }
export function holders(tx, project, place, exceptIssueId?): BranchHolder[]     // 按 number 排，queued=false
export function holdOf(tx, issue): { place: Place; since: string } | null       // I 持有的 place 和开始时间；不持有为 null
export function blockers(tx, project, place, issueId): BranchHolder[]           // 持有者，再接 P 上待准入的条目（按入队顺序，queued=true）；issueId 自己持有时返回 []
export function mainBranchBusy(blockers: BranchHolder[]): AppError              // 409 main_branch_busy，fields { issues }
```

- 规则就是上面「持有」一节。`occupants` 和 `worksHere` 删掉，`executeSelected` 的 `checkBusy` 改用 `blockers`。
- 查询方式不变：读项目里没结束、`mainReleasedAt` 为 null 的 Issue，逐个用 `sessionsOfIssue` 读会话。项目里有 worktree 记录的 Issue 用 `worktreesOf` 一次读出。
- `main_branch_busy` 的 message 改成「主分支被其他 Issue 占用」。

### 2. `writesCode` 与放开的两列

- `launch.ts` 建会话的两处（`prepareStart` 一带的初始会话、`prepareAppend`）按上面的表写 `writesCode`。`prepareAppend` 的调用方（执行 plan、新建会话、接力、合并）各自传入，只有手动新建取请求里的值。
- 放开、重新占用的读写放在 `main-branch.ts`：`release(tx, issueId, by, timestamp)`、`reclaim(tx, session, timestamp)`。`reclaim` 在 `ingest.ts` 处理 `session.started` 时调用，也在发消息、回答提问的受理事务里调用。只有 `writesCode` 为 true、`mainReleasedAt` 不为 null 时才写，其他情况什么都不做，也不推送。
- `reports.ts` 应用验收结论（`'verdict' in outcome` 那一支）：结论是 pass 并且 `holdOf` 不为 null 时，调用 `release(…, 'acceptance')`。
- `lifecycle.ts` 的 `reopenIssue`：设置 `mainReleasedAt`。删光会话、退回草稿的那条路：两列清空。

### 3. 队列表和 `apps/server/src/domain/queue.ts`

新表 `issue_queue`，每个 Issue 最多一行：

| 列 | 说明 |
|---|---|
| `issueId` | 主键，外键到 issues，级联删除 |
| `projectId`、`deviceId`、`cwd` | 项目和 place。索引 `(deviceId, cwd, createdAt)` |
| `kind` | `execute` / `start` / `session` / `merge` |
| `payload` | JSON，按 kind 不同：<br>• execute：`{ itemId, version, input }`，`input` 是执行请求去掉 `queue` 之后的部分（Agent 配置、`deviceId`、`acknowledgeDirty`）<br>• start：`{ restoreCategoryId }`，取消时回到原来的类别<br>• session：`{ input, restore }`，`input` 是新建会话的请求去掉 `queue`、`acknowledgeMainBusy` 之后的部分，`restore` 是入队前的 `{ status, attention: { reason, activityId } \| null }`<br>• merge：`{ selection: AgentSelection \| null, auto: boolean }`，null 表示准入时再按合并那一行取 |
| `userId` | 发起者。自动合并取点验收通过的人 |
| `createdAt` | 入队时间，先来先到按它 |
| `failedAt`、`failure` | 准入失败时写，`failure` 是 `{ code, message, detail? }`。失败的条目不再参与准入，只用来显示原因 |

`queue.ts` 里只放读写这张表的函数：`enqueue`（按 `issueId` upsert，覆盖旧的失败条目）、`pendingAt(place)`、`entryOf(issueId)`、`position`、`dropPending(issueId)`、`markFailed`，以及 Issue 视图要用的 `queueView`（见第 8 节）。

迁移（排在 `20261110044802_submissions` 之后，一个迁移目录）：
- 建表 `issue_queue`；
- `issues` 加 `autoMerge integer boolean not null default false`，以及可以为空的 `mainReleasedAt`、`mainReclaimedAt`；
- `sessions` 加 `writesCode integer boolean not null default false`，然后按表回填：`source` 是 `execute`、`acceptance`、`merge`，或者 `source = 'start' and purpose = 'default'`，并且 `planMode = 0` 时为 true。历史上的手动会话不知道当时有没有改代码，一律是 false（不补造）；
- `ATTENTION_REASONS` 加 `queue_failed`，`ACTIVITY_KINDS` 加 `queued`、`dequeued`、`main_released`、`main_reclaimed`。这两个都是 text enum，不需要改 SQL。

按 `apps/server/AGENTS.md`「迁移」在拷贝上生成并演练，核对回填的结果。`writesCode` 的回填是手工加的 SQL，每一种情况在 `test/migration.test.ts` 里有断言。`issue_queue` 只有指向 `issues` 的外键，不在会话删除的引用盘点（`removal-references.ts` 的 `removalTables`）范围里，不用加删除策略。

### 4. 入队

| 入口 | 什么时候入队 | 入队时做的事 |
|---|---|---|
| 执行 plan，带 `queue: true` | #51 的两次 `checkBusy`（预检前和预检后的复查）任意一次被挡住时。没被挡住就照常执行，`queue` 不起作用 | 状态 `running → waiting`，清掉 `plan` 关注（动作 `execute`）。版本仍是 `pending`，规划会话不停，什么命令都不发 |
| 执行 plan，不带 `queue`、不带 `acknowledgeMainBusy` | 不入队 | 照旧 409 `main_branch_busy`，`issues` 是 `blockers` |
| 直接启动（`startSelectedIssue`，从草稿启动，`workspace === 'main'`，`initialKind === 'default'`） | 在线检查之后、子设备 preflight 之前查 `blockers`，被挡住就自动入队。创建时带 `start`、`POST /start`、拖进 In Progress 三个入口都走这里 | `draft → waiting`，类别移到 In Progress（拖动时用目标类别），返回 `{ issue, startError: null }` |
| 新建会话（`createSelected`），主分支 Issue，新会话的 `writesCode` 为 true，带 `queue: true` | 在线检查、`requireIdle` 之后，preflight 之前查 `blockers`，被挡住时入队。**主会话在工作时不能排队**：409 `issue_busy`「Agent 正在工作，等它停下或打断后再排队」，`interrupt` 也不行 | 状态改成 `waiting`，清掉关注。入队前的状态和关注记进 `restore`。不停主会话，什么命令都不发。返回 `{ issue, startError: null }` |
| 新建会话，同上，不带 `queue`、不带 `acknowledgeMainBusy` | 被挡住时 | 409 `main_branch_busy` |
| 合并，带 `queue: true` | 预检之前查 `blockers`，被挡住时入队 | `pending_merge → waiting`（`toMergeAt` 保留，仍在 To Merge），清掉 `merge_ready` |
| 合并，不带 `queue`、不带 `acknowledgeMainBusy` | 被挡住时 | 409 `main_branch_busy` |
| 自动合并：`enterToMerge` 时 `issue.autoMerge` 为 true | 总是入队，空着就由准入马上开始 | 同上，不再置 `merge_ready`。`selection: null, auto: true` |

- 从出错、等待额度重试（`startSelectedIssue` 的另外两种状态）不查占用：它们已经开始过了。
- **自动接力的验收**（`startFollowUp`）不查占用：它接在这个 Issue 自己的会话后面，而 Reporter 正在整理或接力还没开始时不能释放（第 6 节），所以这时 Issue 一般本来就持有这个目录。例外的情况写进「不做」。
- `writesCode` 为 false 的新会话（讨论、规划、Code Review）不查占用。
- `queue` 和 `acknowledgeMainBusy` 同时带：400 `invalid_request`。`switchToWorktree` 和 `queue` 同时带：按切换处理，worktree 不需要排队。
- 入队记活动 `queued { kind, version?, auto? }`，推送 `issue.updated`。被它挡住的持有者也要推送（见第 8 节）。
- Issue 已经有待准入的条目时，执行 plan、新建会话（不管改不改代码）、合并、改成 worktree 都返回 409 `issue_queued`（「已在排队，先取消排队或立即开始」）。

### 5. 准入：`apps/server/src/domain/sessions/queue-pump.ts`

`QueuePump` 在 `runtime.ts` 里接线，和 Reporter 的回调接法相同。它只决定什么时候、准入哪一个；真正的执行、启动、新建、合并由 `SessionService.admitQueued(issueId, { bypass })` 去做。

- **什么时候查**：订阅 bus，遇到 `issue.updated`、`session.updated`、`session.deleted`、`device.updated` 时安排一次（合并到同一轮）。释放主分支会推送 `issue.updated`，所以也会触发。Server 启动做完恢复之后也查一次。有待准入条目时，另外每 60 秒兜底查一次。查的时候没有变化就什么都不推送，不会自己触发自己。
- **每个 place 一次只准入一个**：在 `admitQueued` 返回之前，这个 place 不再准入别的条目。
- **一轮怎么查**：对每个有待准入条目的 place，取最早的条目。设备不在线就跳过；`holders(P, except 队首)` 不为空就跳过；否则调用 `admitQueued`。返回之后再查一轮。
- **`admitQueued`**：外面套 `withIssueCommand` 和对应的 `inFlight` 键，进去后重新读条目，确认它还在等。然后按 kind 分：
  - execute：调用 `executeSelected`，传入存着的 `input`，内部带一个准入标记。这个标记让 `checkBusy` 只看持有者、不看条目（它自己就是队首）；`bypass` 时等同于 `acknowledgeMainBusy`。
  - start：调用 `startSelectedIssue`。准入时接受 `waiting` 状态，不再查占用（`bypass` 时也不查）。
  - session：调用 `createSelected`，传入存着的 `input` 和准入标记，规则同 execute。主会话在排队期间被用户发了消息，会离开 `waiting` 丢掉条目（第 7 节），所以准入时主会话应当停着；万一在工作，按暂时的结果处理。
  - merge：调用 `mergeSelected`，`selection` 为 null 时用 `PromptService.merge(userId, issueId).selection`（与合并预览同一个函数）。
  - **认领**：在建新会话的那个事务里（`prepareExecution`、`prepareStart`、`prepareAppend`）删掉条目，把状态从 `waiting` 改成 `running`，记 `dequeued { kind, outcome: 'started', bypass }`。这样 Server 中途重启也不会留下「`waiting` 但没有条目」或者「条目还在但会话已经建了」。会话建好之后启动失败，按原来的规则处理（会话 `failed`、Issue `error`）。这条会话没有 `startedAt`，也就没有 `session.started` 去重新占用，所以队列继续往前走。
- **结果的处理**（不是 `bypass` 时）：
  - **暂时的**：`dispatcher_offline`、`command_timeout`、Claude 保护暂停（`assertClaudeAllowed` 的错误）、`main_branch_busy`（被人抢先）、`issue_busy`、Issue 有命令正在提交。条目留着，下次再查。
  - **失败**：其他 `AppError`，以及 start 以 `startError` 返回的预检失败。`markFailed` 写下 `failure`，然后恢复状态：execute 回 `running`，merge 回 `pending_merge`，start 回 `error`（`errorText` 是 failure 的 message），session 回 `restore.status`。接着置关注 `queue_failed`（`activityId` 指向这条活动），记 `dequeued { kind, outcome: 'failed', code, message }`，发 Web Push。这些在一个事务里完成，队列继续往前走。
  - 自动准入成功不发通知（PRD 5.4）。
- **`bypass`**（「立即开始」）：错误原样抛给调用者，条目保持待准入，不标失败。

### 6. 释放主分支

`POST /api/issues/:issueId/main-branch/release`，套 `withIssueCommand`：

- `holdOf` 为 null（不持有任何目录）：409 `not_holding`「这个 Issue 没有占用主分支」。
- Agent 在工作或 Reporter 正在整理：409 `main_release_busy`「Agent 正在工作或 Reporter 正在整理，请等它停下来」。判断和 `switchSelected` 里的相同：有 Reporter 在整理、有还没开始的接力，或者有活着的会话在回合中（在等提问或 plan 的不算）、有后台任务。把这段抽成 `service.ts` 里的 `settledBlock(issueId)`，切换 worktree 仍然报 `worktree_busy`。
- 成功：`release(…, 'user')`，推送 `issue.updated`。被它挡住的条目随后由 QueuePump 准入。返回 `{ issue }`。
- 释放后这个 Issue 还是原来的状态（比如待验收），只是不再持有。之后：
  - 新建改代码的会话，要走排队；
  - 给它改代码的旧会话发消息，会马上重新占用（第 2 节）。

### 7. 取消与立即开始

| 接口 | 结果 |
|---|---|
| `DELETE /api/issues/:issueId/queue` | 删掉待准入的条目，恢复入队前的样子：<br>• execute 回 `running`，版本仍待审阅时重新置 `plan` 关注<br>• start 回 `draft`，回到 `restoreCategoryId`（类别已不在就用第一个 Backlog）<br>• session 回 `restore` 里的状态和关注<br>• merge 回 `pending_merge` 并置 `merge_ready`<br>记 `dequeued { outcome: 'cancelled', by: 'user' }`，返回 `{ issue }`。没有待准入的条目时返回 409 `not_queued` |
| `POST /api/issues/:issueId/queue/now` | `admitQueued(issueId, { bypass: true })`，返回 `StartResult`。Issue 会和其他持有者一起写这个目录，这是用户自己选的 |

两个都套 `withIssueCommand`，和准入串行：准入先拿到时，取消得到 `not_queued`。

### 8. `waiting` 状态的规则

- **离开 `waiting` 就丢掉条目**：`setIssueStatus`（`domain/categories.ts`）把状态从 `waiting` 改成别的时，删掉待准入的条目，记 `dequeued { outcome: 'dropped' }`。准入、取消、失败都先删条目、记自己的活动，不会记两次。删条目和记活动的代码放在 `queue.ts`，`categories.ts` 只调用它，不自己引入活动模块。这条覆盖了用户改主意的各种情况：
  - 结束或取消 Issue；
  - 给规划会话或主会话发消息；
  - 删掉会话退回草稿；
  - 规划会话出错或额度用完；
  - 在 To Merge 里开返工会话。
- **发回 plan**（`reviseSelected`）：先显式取消这一版的排队（同上，记 `dropped`）。发回不一定经过 `setIssueStatus`。
- **规划会话恢复不打断排队**：Dispatcher 重启后，Server 自动恢复在等 plan 审阅的规划会话，会收到 `session.started`，而 `issueChanges` 会把它当成 `running`。`ingest.ts` 里：Issue 是 `waiting` 并且有待准入条目时，`session.started` 不改状态。出错（`failed`、回合以错误结束、额度用完）仍然改，照上一条丢掉条目。
- `clearIssueError` 不包括 `waiting`，不用改。
- 状态和类别：`waiting` 照 `typesAllowedFor` 进 In Progress；带 `toMergeAt` 的 merge 条目仍在 To Merge。

### 9. Issue 和会话的视图

```ts
interface IssueQueue {
  kind: 'execute' | 'start' | 'session' | 'merge';
  since: string;
  auto: boolean;                 // 自动合并排进来的
  version: number | null;        // execute：plan 的版本号
  sessionName: string | null;    // session：要新建的会话的 name
  position: number | null;       // 待准入时在这个 place 里排第几，从 1 开始；失败的为 null
  blockers: BranchHolder[];      // 现在挡着它的：持有者，然后是排在它前面的条目
  failure: { code: string; message: string; detail?: string; at: string } | null;
}
interface MainHold {
  since: string;                 // 这次持有从什么时候开始（见「放开与重新占用」）
  queuedBehind: number;          // 有多少待准入的条目在等它持有的目录（PRD 5.4「有 2 个 Issue 在排队等它」）
}
Issue.queue: IssueQueue | null;  // 待准入的条目；或者关注是 queue_failed 时那个失败的条目。其他情况为 null
Issue.mainHold: MainHold | null; // 持有主分支时
Issue.mainReleasedAt: string | null;
Issue.autoMerge: boolean;
Session.writesCode: boolean;
```

- 项目里没有条目时，`queue` 不做任何查询，直接是 null，`queuedBehind` 是 0。
- 挡住它的 Issue 状态变了（例如持有者被放开）时，排队的 Issue 自己并没有事件。所以 `QueuePump` 每一轮都给排队的 Issue 和被等的持有者算一次 `queue`、`mainHold`，和上次推送的不同才推送 `issue.updated`。上次推送的值只存在内存里，Server 重启后第一轮全部推一次。

### 10. `autoMerge` 字段

- 创建和 PATCH 都可以带，默认 false，已启动、没结束的 Issue 也能改，和 `autoReview` 一样：推送 `issue.updated`，不记 `edited` 活动。主分支 Issue 也存着，但用不到。
- 只在进入 To Merge 的那一刻起作用。已经在 To Merge 里再打开它不会入队，用户点 Merge，被挡住时选【排队】。
- Agent CLI 的 Issue 视图不加这个字段。

## HTTP 契约与版本（单独提交，说明原因）

- `packages/http/src/issues.ts`：
  - `Issue` 加 `queue`、`mainHold`、`mainReleasedAt`、`autoMerge`；新增 `IssueQueue`、`MainHold`、`BranchHolder`；
  - `CreateIssue` 和 PATCH 输入加 `autoMerge?`；
  - `ExecutePlanInput` 加 `queue?`；
  - `MainBranchBusyError.issues` 改成 `BranchHolder[]`；
  - `IssueStatus` 里 `waiting` 的注释改成「排队中」。
- `packages/http/src/sessions.ts`：`CreateSessionInput` 加 `writesCode?`、`queue?`、`acknowledgeMainBusy?`；会话视图加 `writesCode`。
- `packages/http/src/worktrees.ts`：`MergeIssueInput` 加 `queue?`、`acknowledgeMainBusy?`。
- `packages/http/src/activities.ts`：加 `queued`、`dequeued`、`main_released`、`main_reclaimed` 的数据类型。`issues.ts` 的 `AttentionReason` 加 `queue_failed`。Web Push 的内容（`push.ts` 的 `PushNoticeContent`）带的是 `Issue`，通知文字由 Web 按关注原因取，所以这里不用另加类型。
- `packages/connection/src/version.ts`：`API_VERSION` 改成 29（28 是统一提交）。
- `apps/server/src/http/api-contract.ts`：新增常量 `API_QUEUE`（注释写「API 29」，写法照 `API_MAIN_BRANCH`、`API_SUBMISSIONS`），里面是：
  - 三个新路由（取消排队、立即开始、释放主分支）；
  - 执行的 `queue`，合并和新建会话的新字段；
  - 错误码 `issue_queued`、`not_queued`、`not_holding`、`main_release_busy`，以及 `main_branch_busy` 的新形状。

  `API_MAIN_BRANCH` 是 API 27 的说明，不改。

  然后在根目录运行 `pnpm api:contract --record --base HEAD`。

## Web

- **`lib/api/client.ts`**：加 `cancelQueue(issueId)`、`runQueuedNow(issueId)`、`releaseMainBranch(issueId)`；执行、合并、新建会话的请求带新字段；`readError` 读 `main_branch_busy` 的新 `issues`。
- **`lib/main-branch.ts`（纯函数，配同名测试）**：
  - `holderText(holder)`：「#12 标题 · 运行中」「#12 标题 · 待验收」「#15 标题 · 排队中」，状态的显示名用 `labels.ts`；
  - `queueLine(issue)`：「排队中 · 第 2 位 · 等 #12、#15」，失败时是「排队的任务没能开始：…」；
  - `holdLine(issue, now)`：「占用主分支 · 3 小时」，有人在等时接上「· 2 个 Issue 在等它」；
  - `releaseBlock(issue)`：不能释放的原因，判断和 `switchBlock` 里「Agent 正在工作或 Reporter 正在整理」那一条相同，抽成共用的函数；
  - `writesCodeDefault(template)`：返工、空白、自定义模板都是 true（用户可取消），验收固定 true，规划、Code Review 不适用；
  - #51 的 `busyText` 改用 `holderText`。
- **`labels.ts`**：`waiting` 的显示名改成「排队中」，说明改成「在等主分支：前面的 Issue 结束、验收通过或释放后自动开始」。Workbench「进行中」Tab 的说明里本来就写了「在排队」。
- **被占用时的提示**：抽出共用的 `features/queue/MainBusyNotice.tsx`，标题「主分支被占用」，逐项列出挡住它的 Issue，动作由调用方给。
  - `features/session/ExecutePlanDialog.tsx`：
    - 【排队】：主按钮，带 `queue: true` 重发，说明写「前面的 Issue 结束、验收通过或释放后自动执行，plan 和你选的配置都保留」；
    - 【改成 worktree 执行】；
    - 【仍然执行】：次要按钮；
    - 【先不】。

    排队成功后关闭弹层，回到 Issue。
  - `features/worktree/MergeDialog.tsx`：【排队】（主按钮）、【仍然合并】（次要按钮）、【先不】。
  - `features/session/NewSessionDialog.tsx`：【排队】（主按钮）、【仍然开始】（次要按钮）、【先不】。主会话在工作时【排队】禁用，说明写「Agent 正在工作，等它停下或打断后再排队」。
- **新建会话的「改代码」开关**（`NewSessionDialog.tsx`、`lib/new-session.ts`）：
  - 主分支 Issue 显示勾选「改代码（占用主分支）」，说明写「会改代码的会话要占用主分支，被别的 Issue 占着时要排队」；
  - 选模板时按 `writesCodeDefault` 重设；
  - 验收显示为已勾选、不能改；带 `purpose` 的模板（现在是规划，#53 之后可能还有设计）、Code Review、plan mode 打开时不显示；
  - worktree Issue 不显示，请求不带这个字段。
- **Issue 头部**（`features/workbench/IssueColumn.tsx`，`lib/issue-header.ts`）：
  - `mainHold` 不为 null 时，显示「🔒 占用主分支 · 3 小时 · 2 个 Issue 在等它」（`holdLine`）。**这个标志本身可以点击**，点击就是【释放主分支】（旁边保留文字「释放」，让人看得出能点）。这是持有的唯一醒目提示，卡片和项目页都不加。
  - 这是给用户的逃生口：默认会改代码的会话容易占住目录，用户看出某个 Issue 已到末期（进入验收、发布）时，可以提前放开，让队列往前走。放开不改变 Issue 状态。
  - 有 `releaseBlock` 时，标志禁用，并显示原因。
  - 点按钮先确认：有人在等时写「释放后，排在最前面的 #15 会马上开始。之后这个 Issue 新建改代码的会话要排队；给它改代码的旧会话发消息会直接重新占用」，没人等时省掉第一句。
  - `headerState` 加一种 `queued`：Issue 是 `waiting` 时显示「排队中 · 第 N 位」，排在 `working` 之前判断。
- **输入框的提示**（`features/workbench/Composer.tsx`）：给 `writesCode` 的会话写消息，并且 Issue 没结束、`mainReleasedAt` 不为 null 时，输入框上方显示一行「这个 Issue 已释放主分支，发出后会重新占用，可能和别的 Issue 同时写」。只是提示，不拦着。
- **排队的显示**：
  - Issue 栏里原来 PendingAction 的位置，新增 `features/queue/QueueNotice.tsx`：写明在等谁，按钮是【立即开始】（先确认「会和 #12 同时在这个目录里工作」）和【取消排队】；
  - 关注 `queue_failed` 在 `lib/attention.ts` 加显示名「排队的任务没能开始」。PendingAction 显示 `issue.queue.failure`，按钮按 kind 分：execute 打开执行弹层，merge 打开合并弹层，start 重新启动，session 打开新建会话弹层（模板为空，name 用 `sessionName`）。
- **审阅 plan 的页面**：这一版正在排队时，【执行】换成「已排队 · 第 N 位」，旁边是【取消排队】【立即执行】。发回批注仍然可以，确认文字里写明「会取消排队」。
- **自动合并的开关**：
  - `features/issue/FollowUpList.tsx` 的合并一行，worktree 时加一个勾选「验收通过后自动合并」，表单带 `autoMerge`；
  - `features/workbench/IssueMeta.tsx` 显示成「合并：自动」；
  - 合并一行底下的说明改成「验收通过后进 To Merge；勾上自动合并就排队自动开始，否则点 Merge 才开始」。
- **活动**：`lib/activities.ts` 加 `queued`、`dequeued`、`main_released`（「释放了主分支」「Agent 验收通过，放开主分支」）、`main_reclaimed`（「重新占用主分支」）的文字。
- **FakeServer**（`src/storybook/fake-server/`）：
  - `plans.ts`：执行时按简化后的持有规则判断，支持 `queue`；
  - `worktrees.ts`：合并时同样判断；
  - `new-session.ts`：新建会话时按 `writesCode` 判断，支持 `queue`；
  - 新增 `queue.ts`：取消、立即开始、释放主分支，以及准入（由故事手动触发）；
  - 直接启动时自动排队。
- **故事和断言**：
  - `ExecutePlanDialog`：【排队】是主按钮，点了之后请求体带 `queue: true`、弹层关闭；三个按钮的顺序；
  - `MergeDialog`：被占用时的提示和【排队】；
  - `NewSessionDialog`：
    - 开关的显示：主分支和 worktree，返工、空白、验收、规划、Code Review 几种模板；
    - 请求体里的 `writesCode`；
    - 被占用时的【排队】【仍然开始】，主会话在工作时【排队】禁用；
  - `IssueColumn`：
    - 排队中：第几位、在等谁；
    - 立即开始的确认、取消排队；
    - 四种 kind 的 `queue_failed`；
    - 持有者的头部：时长、有人等、没人等；
    - 【释放主分支】：可点、Agent 工作时禁用并显示原因、两种确认文字；
  - `Composer`：已释放的 Issue 给改代码的会话写消息时的提示；
  - 审阅 plan：排队中的这一版；
  - `FollowUpList` 和 Issue 表单：自动合并的勾选。

## 文档（和代码一起提交）

- `AGENTS.md`「必须遵守」：「执行 plan 的目录占用与工作区切换」一条改成按 Issue 持有：会改代码的会话（`writesCode`）才占用，从开始改代码到结束、Agent 验收通过或用户释放；被挡住的执行、直接启动、新建改代码的会话、合并都排队。指向的章节名一起改。
- `kb/docs/server-api.md`：
  - 「执行 plan 的主分支占用检查」改写成独立的一节「主分支持有与排队」，包括：`writesCode`、持有规则、place、放开与重新占用、释放接口、挡住新请求的规则、入队、准入、取消、立即开始、失败、`waiting` 的规则；
  - Issue 状态表：`waiting` 正式使用；Issue 结构：`queue`、`mainHold`、`mainReleasedAt`、`autoMerge`；会话结构：`writesCode`；
  - 「启动的结果」：直接启动自动排队；
  - 「新建会话」：`writesCode`、`queue`、`acknowledgeMainBusy`；
  - 「合并」：`queue`、`acknowledgeMainBusy`、自动合并；
  - 「需要关注」：`queue_failed`；「会话活动」：`queued`、`dequeued`、`main_released`、`main_reclaimed`；
  - 错误码表：`issue_queued`、`not_queued`、`not_holding`、`main_release_busy`，以及 `main_branch_busy` 的新形状。
- `kb/docs/glossary.md`：
  - 「主分支占用」改成「主分支持有与排队」，新增「改代码（`writesCode`）」「释放主分支」「重新占用」；
  - `waiting` 的显示名和说明，两处：「容易混的词」里的「waiting、等待」一行和 Issue 状态表（现在都写着预留、还没启用）；
  - 关注 `queue_failed`；
  - 活动 `queued`、`dequeued`、`main_released`、`main_reclaimed`；
  - 后续会话里的自动合并。
- `kb/docs/web/devices-and-worktrees.md`：被占用时的提示（排队是主按钮），合并的排队，自动合并。
- `kb/docs/web/workbench.md`：
  - 排队中的显示、立即开始、取消排队，审阅页上的排队状态；
  - Issue 头部的持有提示和【释放主分支】，输入框的提示；
  - 新建会话的「改代码」开关和排队。
- `kb/docs/acceptance.md`：改写「主分支占用与改成 worktree」的第 2、4 步（排队可用；B 停下来等人时 D 仍然被挡住），新增一节「排队与自动合并」，内容是下面的走查。
- `kb/known-issues.md`：删掉「主分支占用的范围」里已经解决的两条，写入下面「不做」里的有意简化。
- `kb/todo.md`：勾掉「同一个项目的合并排队，一次只跑一条合并会话」。

## 不做（写进 known-issues）

- **发消息、回答提问、恢复、重试、重新打开都不查占用，也不排队。** 给已放开的 Issue 里改代码的会话发消息，会马上重新占用，可能和期间准入的 Issue 同时写这个目录。输入框上方有提示，但不拦着。
- 「改代码」开关默认勾上，靠用户自己取消：取消了却让 Agent 改了代码，这条会话不会占用；勾着却只是讨论，会占用到释放为止（Issue 头部的标志可以点击放开）。历史上的手动会话一律按不改代码算。
- 自定义模板不能设「改代码」的默认值，一律默认开。
- 自动接力的验收不查占用：Issue 不持有时（比如接在一条讨论会话后面），它也会马上开始，并因此持有这个目录。
- 主会话还在工作时不能排队新会话，要先等它停下或打断它。
- 已经在 To Merge 里再打开自动合并，不会入队。
- 持有的提示只放在 Issue 头部：没有项目级的队列页面或横条，卡片上没有锁的标记，占用太久也不提醒。排队的 Issue 上显示位置和在等谁。
- PRD 规则二（Issue 依赖）不做。

## 上线影响（推测，部署前核对）

新规则下，live 上**跑过改代码的会话、还没结束**的主分支 Issue，一上线就是持有者。2026-11-10 重构后重新看过（`vibench issues` 和各自的 `sessions`）：

- #33、#42、#44、#47 是主分支、`running`，都只有一条规划会话，不会持有。
- #41 有规划会话和两条手动会话（讨论、重看 plan，回填为 false），不会持有；它自己执行 plan 之后才持有。
- **#53 会持有**：主分支、`running`，唯一的一条会话是直接执行的初始会话（`source: start`、`purpose: default`，2026-11-10 启动过），回填为 true。它是拿直接执行来问问题的那种 Issue。上线时它如果还没结束，要先结束它或点【释放主分支】，否则后面执行 plan 的 Issue 都会排在它后面。

部署前再过一遍；被意外占住的，用【释放主分支】放开。

### 2026-11-12 上线后核对（live `1dfb7e2f`）

部署前没来得及过，改在上线后看（pp-p1-live 总结（私有归档 2026-11-12-pp-p1-live.md））。live 13:37 已执行迁移 `20261111192804_auto_queue`；用 live 代码自己的 `holdsOf`、`queueView` 只读算出（脚本和输出在 `tmp/2026-11-12-prompts-pkg/pp-p1-live/main-branch-holders.*`）：

- 上面推测的几个都不持有：#53 已完成（11-11），#41、#44 已取消；#33、#42、#47、#64 还在 `running`，只有 plan mode 的初始会话，`writesCode` 为 false。
- **vibench 主分支（`dsp_Atlas` 的 `/Users/alice/Code/vibench`）有三个持有者**，都是推测之后才出现的：
  - **#55**「#41 的讨论会话没有对已有plan进行改动反而创建了新plan」：`error`（额度用完后「等待答复期间与 Dispatcher 的连接断开了」），持有来自直接执行的初始会话（`start`/`default`，11-10 15:33 启动），后面的手动会话 `run` 是 false。
  - **#59**「更便捷的 issue 创建入口」：`pending_acceptance`，搁置为 `acceptance_needs_user`（等你在 iPhone 上确认），持有来自验收会话（11-11 14:49 启动）。
  - **#60**「点击展开然后去别的页面再后退，应还是展开且在相同的位置」：`pending_acceptance`，关注 `acceptance_needs_user`，持有来自执行 plan 的会话（11-12 01:14 启动）。
- 队列是空的（`issue_queue` 0 行），还没有 `main_released`、`main_reclaimed`、`queued`、`dequeued` 动态。其他项目没有持有者。
- 影响：vibench 里之后在主分支上执行 plan、直接执行、新建改代码的会话或合并（例如 #68 交上的 plan），都会先碰到这三个持有者（弹层里【排队】是主按钮，或改成 worktree / 仍然执行），排队要等三个都结束或放开。#59、#60 是按规则「等你验收时不放开」；#55 是出错停下的。要不要结束它们或点【释放主分支】由你定，这次没有释放。

## 验证

1. **先写行为测试**（Server，vitest）：
   - 重写 `test/main-branch-busy.test.ts`，改名为 `test/main-branch-hold.test.ts`：
     - `writesCode`：每种来源和 purpose 的取值；手动新建取请求值；和 `planMode`、`purpose: planning`、`kind: review` 冲突时 400；验收固定为 true；重试、恢复沿用。
     - 迁移回填写在 `test/migration.test.ts`：各种来源的历史会话，plan mode 的为 false，手动会话为 false。
     - A：Agent 停下来等人（`turn_end`、`acceptance_needs_user`、`acceptance_failed`、`development_done`）、出错、额度用完、被搁置，都**仍然持有**。
     - 不持有的情况：结束或取消、只有规划、设计、Code Review 或 `writesCode` 为 false 的手动会话、会话没启动过、改成 worktree 之后、退回草稿、`waiting`。
     - 放开：Agent 验收 pass 放开并记活动，`needs_user`、`fail` 不放开；用户释放；重新打开的 Issue 不持有。
     - 重新占用：放开之后，改代码的会话 `session.started`、收到消息、回答提问时重新持有并记活动，讨论会话不会；`since` 的取值。
     - 子设备是另一个 place；自己持有时不查。
     - B1、B2：To Merge 合并之后要人处理时仍然持有，自动完成后放开，开返工会话离开 To Merge 后放开；中途合并只在进行期间持有；B1 也能释放，再开合并会话时重新占用。
     - `blockers` 里包含排在前面的条目。
     - #51 原来的切换、确认字段、检查顺序的断言照旧通过。
   - 新增 `test/issue-queue.test.ts`：
     - 入队：
       - 执行 plan 带和不带 `queue`，两次 `checkBusy` 的位置；
       - 直接启动的三个入口；
       - 新建会话：带和不带 `queue`，`writesCode` 为 false 时不查，主会话在工作时 `issue_busy`，入队时记下 `restore`；
       - 合并带和不带 `queue`，自动合并；
       - 自动接力的验收不查；
       - P 空着但有条目时，新请求也排队；
       - `issue_queued` 的五个入口；`queue` 和 `acknowledgeMainBusy` 冲突。
     - 准入：
       - 持有者完成、Agent 验收 pass、用户释放时，队首自动开始；cwd、Agent 配置、第一条消息都和直接执行或直接新建一样；
       - 先来先到，跨 kind；
       - 设备离线时等着；一个 place 一次准入一个；
       - 启动失败后队列继续往前走；
       - 准入时的 `main_branch_busy` 和暂时性错误不标失败。
     - 失败：四种 kind 各自恢复的状态、`queue_failed`、`failure` 的内容、Web Push。
     - 取消和立即开始：四种 kind 的恢复、`not_queued`、和准入并发时串行。
     - 释放：`not_holding`；`main_release_busy` 的几种情况（回合中、后台任务、Reporter 在整理、接力还没开始），在等提问时可以释放；释放后推送并准入。
     - `waiting` 的规则：结束 Issue、发回 plan、给规划会话或主会话发消息、规划会话出错、删光会话、开返工会话，这些都会丢掉条目；Dispatcher 重启、规划会话恢复后仍在排队，之后能准入。
     - Server 重启：恢复之后准入；认领的事务里不留下半截状态。
     - 视图：`position`、`blockers`、`mainHold`（`since`、`queuedBehind`），挡住它的 Issue 变化时会推送，没变化时不推送；活动。
   - 改的过程中只跑相关文件：上面两个，加上 `worktree-merge`、`worktree-switch`、`worktree-start`、`plan-review-requests`、`cross-device-plan`、`reporter-follow-up`、`migration`、`issues`（`autoMerge`），以及新建会话、重新打开、回报应用的测试。
2. **Web**：`pnpm test:logic test/main-branch.test.ts`、`test/issue-header.test.ts`、`test/new-session.test.ts`、`test/api-client.test.ts`；故事用 `STORIES=ExecutePlanDialog`、`MergeDialog`、`NewSessionDialog`、`IssueColumn`、`Composer`、`FollowUpList`、`IssueForm`。截图存到 `tmp/2026-11-09-auto-queue/`，每张都实际看过。
3. **收尾**：`pnpm typecheck`；运行 `pnpm api:contract` 检查。跨了几个包，所以在根目录 `pnpm test` 全量跑一次，不要放到后台；有失败只重跑失败的文件。
4. **对着真实 claude 走查**（改了 Server 的会话逻辑）：用 `pnpm stack`（只测 Claude）和 `stack new-repo` 建的一次性仓库，按 `kb/docs/acceptance.md`「执行顺序与环境归属」准备。先回归第 15 步「审阅与执行 plan」和「主分支占用与改成 worktree」，再走新的一节：
   1. B（主分支，直接执行，开自动验收）：写一个文件并提交，先 `sleep 60`。
   2. B 在工作时，A（主分支，plan mode）交出 plan、点执行：提示列出 B，【排队】是主按钮。点【排队】：A 是「排队中 · 第 1 位」，plan 仍待审阅，规划会话还活着。
   3. C（主分支，直接执行）启动：自动排队，第 2 位，在等 B 和 A。
   4. E（主分支，规划）交出 plan 后，新建一条取消勾选「改代码」的讨论会话（开关默认是勾上的）：马上开始，E 不持有，A、C 的位置不变。
   5. `stack` 重启 Dispatcher：A 仍在排队，规划会话恢复之后不变成运行中。
   6. B 做完后，Agent 验收给出 needs_user（在 B 的额外验收要求里写一条必须人工确认的项）：A **不**开始。B 的头部显示「占用主分支 · … · 2 个 Issue 在等它」。
   7. B 的 Agent 正在工作时，【释放主分支】禁用；B 停下来以后点释放、确认：A 自动开始执行，cwd 是项目目录，C 仍在等 A。B 仍是待验收，头部不再有持有提示。
   8. 在 B 上用返工模板新建会话（「改代码」默认勾上）：提示列出 A 和 C，选【排队】，B 排在 C 后面。取消这次排队，再给 B 原来的执行会话发一条消息：输入框有已释放的提示，发出后 B 重新持有（活动里有「重新占用主分支」），这时和 A 同时持有。
   9. A 的 Agent 验收 pass，进入 `pending_acceptance`：A 放开（活动里有记录），但 B 仍持有，C 不开始。点 B 验收通过（done）之后 C 自动开始，A 没有结束。
   10. 对 C 点【取消排队】、【立即开始】各验一次（可以另开一个 Issue D 来验）。
   11. W1、W2（worktree，打开自动合并）各自做完、点验收通过：两个都进 To Merge 并排队，W1 合并、自动 Done 之后 W2 才开始合并；核对 master 的提交顺序、两个 worktree 都被回收。主分支 Issue 还持有时，W1 的合并要等它。
   - 用 Issue 的 JSON（`queue`、`status`、`mainHold`、`mainReleasedAt`）、会话的 `writesCode`、`pnpm session:inspect` 和 `git log` 核对每一步。
   - 证据放到主仓库的 `tmp/2026-11-09-auto-queue-acceptance/`。按文档清理环境，用 `mac-dev-cleanup --only browser --min-age 2` 释放浏览器。

## 提交

- `packages/http` 和 `packages/connection`（契约类型，`API_VERSION` 29）单独提交，在提交说明里写明原因。
- Server（含迁移）、Web 各自提交，文档跟着各自的代码提交。
- Issue 是主分支 Issue，全部提交在 master 上。
