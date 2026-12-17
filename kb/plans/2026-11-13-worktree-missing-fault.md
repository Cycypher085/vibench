---
created: 2026-11-13
tags:
  - worktree
  - attention
  - server
  - web
---

# worktree 目录丢了时，告知用户并挡住会话，等用户手动恢复（KI-118）

## PRD

### 背景

worktree Issue 的会话都在它自己的 worktree 目录里运行。这个目录可能被 Vibench 以外的东西删掉：用户在终端里清理、别的工具归档、换机器迁移等。删掉之后现在有三个问题：

- **Vibench 发现了，但给的操作走不通**。Dispatcher 重启后自动恢复被拒绝，Issue 进待你处理，那里只有「恢复会话」，点了还是被拒绝，也没说该去哪里、怎么处理（KI-118）。
- **Vibench 没发现，就一直出错**。Vibench 只有查过 git 才知道目录没了。还没查到的时候，恢复和重试都会出错，错误文本是英文的「目录不存在」，而且出错之后也不去查，用户怎么点都是同一个错。
- **给的办法本身走不通**。worktree 卡片上有「重建」。可是目录被直接删掉时，git 还登记着这个 worktree，重建多半会失败。

用户定的方向是：worktree 真丢了，由用户自己手动处理，Vibench 不提供重建。Vibench 要做的是：把情况告诉用户，在用户恢复之前不让这条会话继续，用户恢复之后能接着用。

### 目标

worktree 目录丢了之后，用户打开 Issue 就能看到：目录不见了、原来在哪、自己该怎么处理。这期间这个 Issue 的会话不会继续往下做。用户把目录恢复后点一下「重新检查」，就能接着原来的工作。

### 功能与交互

**什么时候算「目录丢了」**

- Vibench 查 git 时发现 Issue 的 worktree 目录不在了，Issue 就进入故障状态。查 git 的时机：每个回合结束后、用户点「重新检查」（或者卡片上的「刷新」）时，以及新增的一处——会话启动或恢复失败之后。
- 故障状态不另外保存，跟着 git 走：下一次查到目录回来了，故障就自己消失，不需要用户或 Vibench 去把它改回来。
- 已经结束的 Issue 不算故障：它的目录本来就会被回收。

**待你处理里的故障块**

- Issue 没结束、worktree 目录丢失时，待你处理不再显示原来在等的内容（提问、回合结束、出错、需要恢复……），换成一块「worktree 目录不见了」。原来没有待你处理的 Issue，也在同一个位置显示这一块。
- 用红色，标题是「待你处理」，旁边的说明写「worktree 目录不见了」。
- 这一块写：
  - 工作目录（可以复制）、任务分支、目标分支。
  - 「Vibench 不会自己重建这个目录。能找回来就放回原来的路径；找不回来，可以在终端里用 git 重新建出来，没有提交的改动找不回来。处理好后点「重新检查」。这个 Issue 不要了，可以直接取消。」
  - 任务分支还在时，多给一条可以复制的命令，在项目目录里重新登记并建出这个 worktree：`git -C <项目目录> worktree prune && git -C <项目目录> worktree add <工作目录> <任务分支>`。任务分支也不在了，就写「任务分支也不在了」，不给命令。
  - 只有一个按钮「重新检查」。
- 点「重新检查」：
  - 目录回来了：这一块消失，原来在等的内容和按钮回来，例如「恢复会话」「重试」，这时点它们都能成功。
  - 目录还是不在：这一块留着，写一句「还是没有找到目录」。
  - 主设备离线：按钮不能按，并说明原因。
- 手机首页、看板、侧栏上，这个 Issue 原来的待处理标签不变；worktree 的小标记「目录丢失」从琥珀色改为红色。

**worktree 卡片**

- 目录被外部删掉时，卡片上的提示改成和故障块一样的说法，不再有「重建」按钮，「刷新」按钮改叫「重新检查」。
- 重新打开一个已经结束的 Issue 时，Vibench 会把自己回收掉的目录建回来，这一点不变。重建失败（比如当时主设备离线）后，卡片上仍有「重建」可以再试一次。这种情况下待你处理也显示故障块，但写的是「重新打开后 worktree 还没建回来」，按钮是「重建」，不给手动处理的说明和命令。

**挡住哪些操作**

- 这几样以前就挡，继续挡：恢复会话（包括带消息恢复、回答已断开的提问、额度用完后的继续）、重试、执行 plan、合并、新建会话。
- 新增挡住：会话进程还在时的发消息、回答提问、发回 plan 批注。只挡运行在这个 worktree 目录里的会话；Issue 改成 worktree 之前、还在项目目录里的旧会话不受影响。
- 被挡住时，操作的地方写原因：「worktree 的目录不在了。手动恢复之后点「重新检查」」。重新打开后还没建回来时写「重新打开后 worktree 还没建回来，等它建好，或者在 worktree 卡片上重建」。
- 不挡：打断、停止会话、取消 Issue、结束 Issue、搁置。取消时如果还有没合并的提交，照常先提醒。

**Issue 头部**（补充，用户 2026-11-13 定）

- 故障期间头部显示故障：状态那一句是红色的「worktree 目录不见了」，不再写「回合结束，等了 2 分钟」这类原来在等的事。
- 收起把 Issue 往前推的操作：验收通过（To Merge 里叫完成）不露出、不进「⋯」，状态菜单里 Done 不能选，并写出被挡的原因。取消 Issue、搁置、清空会话照常。
- 两种故障（外部删掉、重开后还没建回来）都一样。目录恢复后头部回到原样。

**用户手动恢复之后**

- 点「重新检查」，或者等下一次查 git，查到目录在了，所有被挡的操作马上恢复可用。
- 自动恢复失败时那条「需要恢复」的提醒还在，点「恢复会话」就能接着原来的上下文。

### 不做的事

- 不提供「重建」来处理被外部删掉的目录：待你处理里不加，卡片上也去掉。重新打开时自动重建、以及它失败后的「重建」保留，那是 Vibench 自己回收的目录。
- 不新加推送。发现目录丢失的几种情况（回合结束、启动失败、自动恢复被拒）本来就会提醒并推送。
- 不新加 Issue 状态或待处理原因。
- 不在点「恢复」「重试」时自动先查一次 git，用户点「重新检查」就行。
- 不定时检查目录。
- 不改时间线上「会话中断」那条固定说明（KI-85 留下的另一个问题，另外处理）。

### 验收标准

1. 目录被删、Vibench 已经知道时：待你处理显示「worktree 目录不见了」，有路径、分支、手动恢复的说明和「重新检查」；没有「恢复会话」「重试」等按钮。
2. 任务分支还在时，故障块里有可以复制的 git 命令；分支也不在时没有命令，写明分支也不在了。
3. 目录被删、Vibench 还不知道时：恢复或重试失败后几秒内，Issue 进入故障状态，显示同一块；再点恢复或重试，被挡住、不再出错。
4. 会话进程还在时，发消息、回答提问、发回 plan 批注都被挡住，并说明原因；打断照常可以做。
5. 项目目录里的旧会话（Issue 改成 worktree 之前的）照常可以发消息和恢复。
6. 把目录放回去后点「重新检查」，故障块消失；「恢复会话」「重试」等能成功。
7. 目录还是不在时点「重新检查」，故障块留着，说明还是没有找到。
8. worktree 卡片：目录被外部删掉时没有「重建」，说法和故障块一致；重新打开后重建失败时仍有「重建」。
9. 合并、新建会话、执行 plan 被挡住时，说法里没有「先重建」。
10. 故障期间 Issue 头部写「worktree 目录不见了」，没有验收通过、完成（露出的、「⋯」里的、状态菜单的 Done 都没有）；目录恢复后回到原样。

## Tech Design

### 现状

- **故障状态已经有了，但只用在了 worktree 卡片上**。`worktreeState`（`apps/server/src/domain/views.ts`）在读取时现算 `missing`，条件是 Issue 没结束，并且 `recycledAt !== null`（重开后还没建回来）或者 `observation.exists === false`（查 git 看到目录不在）。这个值随 `issue.worktree.state` 送到 Web。观测只在这几个时候做：建、回收、重建之后，每个回合结束（`service.ts` 里 `result.idleSince` 分支的 `queueObserve`），以及 `POST /api/issues/:id/worktree/refresh`。
- **挡住靠 `requireUsable`**（`apps/server/src/domain/worktrees.ts`），它抛出 `worktreeMissing()`，即 409 `worktree_missing`「worktree 的目录不在了，请先在 worktree 卡片上重建」。带 `cwd` 调用时，只挡在 worktree 路径里运行的会话。调用它的地方都在 `sessions/service.ts`：`continueAfterLimit`、`startSelectedIssue`（重试）、`resumeSelected`、`executePlan` 里的 worktree 分支、`mergeSelected`、`createSelected`。`create()` 里还另有一处同样的判断（`placementForStart`，已有 worktree、还没有会话时再启动）。
- **没挡的**：`sendMessage`（`requireAlive` 之后直接 `send`）、`answerSelected`、`reviseSelected`（都是 `requireReachable` 之后进 `executeInteraction`）。进程不在时，这几样经恢复送达，已经被 `resumeSelected` 挡住；进程还在时直接送给进程。
- **启动失败后不查 git**。`launch()`（`service.ts`）在 `session.start` 回来后只调用 `finishLaunch`。Server 还不知道目录没了时，Dispatcher 的 `session-manager.ts:45` 回 `path_not_found`，Issue 变成「出错」，之后不查 git，重试和恢复一直撞同一个错。自动恢复走的是同一个 `resume` → `launch`。
- **重建**：`POST /api/issues/:id/worktree/rebuild` → `WorktreeService.rebuild` → `worktree.create { mode: 'restore', path }`；重开时由 `queueReopened` 自动做。Dispatcher 的 restore 在路径不存在时执行 `git worktree add <path> <branch>`。实测 git 2.54：目录被 `rm -rf` 后 worktree 仍登记着，这条命令报 `'<path>' is a missing but already registered worktree`，所以被外部删掉的目录多半重建不了。`git worktree prune` 之后再 `add` 可以成功；`git worktree remove <丢失的路径>` 也能清掉登记，但登记已经不在时它会报错，所以给用户的命令用 `prune`。
- **Web**：
  - `lib/worktree.ts`：`worktreeActions` 在 `missing` 时给 `{ refresh, rebuild }`；`mergeBlock` 写「先在 worktree 卡片上重建」；`STATE_TONE.missing = 'caution'`。
  - `features/worktree/WorktreeCard.tsx`：`StateNote` 的黄框写「恢复会话之前先重建…」，`STATE_TONE.missing = 'amber'`，有重建按钮和「Agent 正在工作，等它停下来再重建」。
  - `lib/labels.ts`：`START_ERROR_REASON.worktree_missing` 写「…先在 worktree 卡片上重建」。
  - 待你处理：`features/workbench/PendingAction.tsx` 的 `Pending` 按 `attention.reason` 分支；`resume_needed` 遇到自动恢复失败（KI-85）时用 `resumeRefusal`，只给「恢复」。`IssueColumn.tsx` 只在 `issue.attention` 存在时渲染 `PendingAction`。
  - 项目目录可以用 `useProject(issue.projectId).data?.path` 拿到。
  - Storybook 的假 Server：`storybook/fake-server/worktrees.ts`（`checkPresent`、`placeWorktree`），里面有同样的 message。

### 方案

故障状态就是现有的 `issue.worktree.state === 'missing'`，Issue 没结束时才算。Server 补三处：

- 启动失败后查一次 git，补上「还不知道」的那条路；
- 进程还在时的发消息、回答、发回批注也调用 `requireUsable`；
- 被挡时的说法按来源分两种，不再提「重建」。

Web 在 Issue 栏里，只要是故障状态就用故障块代替 `PendingAction`。卡片上的「重建」只在 `recycledAt` 有值时出现。重建接口和重开时的自动重建不动。

关键决策：

- **不新增状态、关注原因或字段**。`missing` 由观测现算，再观测到目录在了就自己消失，符合「worktree 以 git 为准」。被否决的做法：
  - 用 Issue 的 `error`：它要靠重试或恢复成功才清掉，目录恢复后还得有人把它改回来，等于一个状态机；
  - 新增 `worktree_missing` 关注原因：要改接口、推送、术语，而发现目录丢失的几条路本来已经各自置位关注了。
- **故障块代替 `PendingAction`，有没有关注都显示**。挡住发生在 Server，按钮再多也是 409；只显示「重新检查」最直接，KI-118 那个会 409 的「恢复会话」自然就没了。被否决的做法：在原来的块上逐个禁用按钮，每种原因都要处理，改动面大。
- **「重新检查」用现有的刷新接口**，不在恢复、重试时自动先查。被否决的做法：把 `requireUsable` 改成先观测的异步检查，要改 7 处调用、排进 worktree 的队列，还会拖慢每次启动。
- **启动失败后不管错误码都查一次**（不只认 `path_not_found`）：失败本来就少，查一次很便宜，也不用在 Server 里认 Dispatcher 的错误码。
- **挡住进程还在时的发消息、回答、发回批注**（用户 2026-11-13 定）。打断、停止、结束、搁置照常可以做。权限请求的决定（`decidePermission`）不挡：权限现在由 Server 自动允许（API 43），而且另一个任务正在改那一块。
- **重建只留给 Vibench 自己回收的目录**（用户选乙）。Web 只在 `recycledAt !== null` 时给「重建」，Server 的重建接口不动：它仍是重开后重建失败的重试入口，接口不加限制也就不用多一个错误码。
- **给用户的 git 命令用 `prune` + `add`**（用户 2026-11-13 定，只在 `observation.branchExists` 为 true 时给）。`prune` 是幂等的，不管 worktree 还登记没登记都能用；`add --force` 会绕过「分支已经在别的 worktree 检出」的保护，不用它。

### 数据变动

- 没有 schema 变动，没有迁移。`packages/http` 的类型不变。
- **接口变动**：`POST /api/sessions/:sessionId/messages`、`POST /api/sessions/:sessionId/requests/:requestId/answer`、`POST /api/issues/:issueId/items/:itemId/versions/:version/revise` 新增 409 `worktree_missing`。要加 `API_VERSION`，取实现时的下一个号（写这份 plan 时是 43，另一个任务也在加，以实现时 `packages/connection/src/version.ts` 的值为准）。
  - `apps/server/src/http/api-contract.ts` 末尾加一项 `API_WORKTREE_FAULT`，注释写明哪几个接口多了 `worktree_missing`。
  - 在根目录运行 `pnpm api:contract --record --base HEAD` 追加指纹，规则见 `packages/connection/AGENTS.md`。
- `worktree_missing` 的 message 改了文字，含义没变，这一项不单独算接口变动。

### 逻辑变动

**Server**

- `domain/worktrees.ts`
  - `worktreeMissing(row)` 按 `row.recycledAt` 给两种 message：
    - `null`（查 git 看到目录不在）：「worktree 的目录不在了。手动恢复之后点「重新检查」」；
    - 有值：「重新打开后 worktree 还没建回来，等它建好，或者在 worktree 卡片上重建」。
  - `requireUsable` 和 `create()` 里的那处判断都把 row 传进去。注释改掉「先重建」的说法。
- `domain/sessions/service.ts`
  - `sendMessage`：`requireAlive` 之后、`reclaimFor` 之前，调用 `this.options.worktrees.requireUsable(session.issueId, session.cwd)`。
  - `answerSelected`：在 `inFlight.run` 之前对 `requireSession(this.db, sessionId)` 调用 `requireUsable(issueId, cwd)`，被挡时请求仍是 `pending`，什么都不写。
  - `reviseSelected`：同样，在 `inFlight.run` 之前对 `request.sessionId` 调用。被挡时版本仍在等，Issue 状态不改。也就是要放在把 `waiting` 改回 `running` 的那段事务之前。
  - `launch()`：`finishLaunch` 之后，`!outcome.ok && this.options.worktrees.has(issueId)` 时 `void this.options.worktrees.queueObserve(issueId)`。注释写明理由：Server 还不知道目录没了时，Dispatcher 会以 `path_not_found` 拒绝。
  - `interrupt`、`stopSession`、`endIssue`、`decidePermission` 不动。
- `apps/server/src/http/api-contract.ts`：见「数据变动」。

**Web**

- `lib/worktree.ts`
  - 新增 `worktreeFault(issue)`：Issue 没结束（不是 `done` / `cancelled`）并且 `worktree?.state === 'missing'` 时返回 `'rebuilding'`（`recycledAt` 有值）或 `'gone'`，否则返回 `undefined`。两种说法放在导出的 `FAULT_TEXT`，`mergeBlock`、新建会话、假 Server 共用。
  - `worktreeActions`：`missing` 时 `rebuild: worktreeFault(issue) === 'rebuilding'`。
  - `mergeBlock`：`missing` 时按 `kind` 用和 Server 一样的两种说法。
  - 新增 `restoreCommand(projectPath, worktree)`：`branchExists !== true` 时返回 `undefined`；否则拼 `git -C <项目> worktree prune && git -C <项目> worktree add <路径> <分支>`，路径和分支按 `terminalCommand` 的方式加单引号。
  - `STATE_TONE.missing` 改为 `'fault'`。
- `lib/labels.ts`：`START_ERROR_REASON.worktree_missing` 改为「worktree 的目录不在了」，具体怎么办看随附的 message。
- `features/worktree/WorktreeCard.tsx`：故障块就是 worktree 卡片本身，不另写组件（实现时改：卡片已经有路径和分支的复制、`ProblemBox`、刷新和重建的 mutation、离线时禁用按钮，另写一个组件只是把这些再导出拼一遍）。
    - `StateNote` 的 `missing` 按 `worktreeFault` 分两种说法：`gone` 写 PRD 里那段说明，`restoreCommand` 有值就给可复制的命令（项目还没读到时不显示），分支不在就说分支也不在了；`rebuilding` 写「重新打开后 worktree 还没建回来」和重建会做什么；
    - 故障时刷新按钮的文字改为「重新检查」，成功后仍是 `gone` 时提示「还是没有找到目录」；`rebuilding` 时「重建」「重新检查」都在；
    - `STATE_TONE.missing` 改为 `'red'`；
    - 「Agent 正在工作，等它停下来再重建」只在有重建按钮时出现（现在的条件 `actions.rebuild && working` 已经满足）。
- `features/workbench/IssueColumn.tsx`：`worktreeFault(issue)` 有值时，在 `PendingAction` 的位置渲染一个 `IssueSection`：
  - 标题「待你处理」，`note`「worktree 目录不见了」，`look="pending"`，红色用「出了问题」那一类的颜色（`fault`）；
  - 内容是 worktree 卡片；
  - 这时不渲染 `PendingAction`，下面原来的 worktree 一节也不渲染，卡片只出现一次。
  - 没有 `issue.attention` 时也渲染。手机的 Issue 页和 Workbench 用的是同一个 `IssueColumn`，实现时确认一下。
- `storybook/fake-server/worktrees.ts`：`checkPresent`、`placeWorktree` 的 message 按两种说法改；进程还在时的发消息、回答、发回批注也调用 `checkPresent`（假 Server 在 `fake-server/sessions.ts` 里，照它现有的结构加）。

**文档**（和代码同一个提交）

- `kb/docs/server-api.md`：
  - 「结束、回收与重建」的「目录不在的时候」：加上进程还在时的发消息、回答、发回批注也被拒；启动失败后查一次；两种说法；重建接口只在重开后用。
  - 「启动时建 worktree」错误表里 `worktree_missing` 那一行的 message。
  - 「发消息、打断、恢复」里恢复那条的「先重建」；发消息加上 409 `worktree_missing`。
  - 「回答提问」和「审阅 plan」各加一句 409 `worktree_missing`。
- `kb/docs/web/devices-and-worktrees.md`「worktree Issue 的 worktree」：故障块、「重新检查」、重建只在重开后出现。
- `kb/docs/web/workbench.md`「Issue 栏」：故障时用故障块代替待你处理。
- `kb/docs/glossary.md`：worktree 状态那一行的 `missing`，写明 Issue 没结束时它就是「故障」：会话被挡住，用户手动恢复后重新检查。
- `kb/known-issues.md`：删掉 KI-118，更新那一节开头的计数。

### 实施步骤

先写测试，看它在旧代码上失败，再实现。

- [x] Server 测试（新文件 `apps/server/test/worktree-missing.test.ts`，`worktree-end.test.ts` 已经 754 行）：写下面「测试与验证」里 Server 的几条，确认在旧代码上失败。
- [x] Server 实现：`worktreeMissing` 的两种说法、`sendMessage` / `answerSelected` / `reviseSelected` 加检查、`launch()` 失败后查看。更新已有测试里旧的 message（`worktree-end.test.ts`、`worktree-start.test.ts`、`worktree-merge.test.ts`、`session-create.test.ts`、`restart-resume-refused.test.ts` 里断言了原文的地方）。`worktree-end.test.ts`「在终端里删掉目录后刷新」那条保留，它测的是重建接口，接口没变。
- [x] 接口：`packages/connection` 加 `API_VERSION`，`api-contract.ts` 加 `API_WORKTREE_FAULT`，`pnpm api:contract --record --base HEAD`。`packages/connection` 和契约单独提交，提交说明写原因。
- [x] Web 测试：`apps/web/test/worktree.test.ts` 加 `worktreeFault`、`restoreCommand`、`worktreeActions`（missing 分两种情况）、`mergeBlock` 两种说法；`labels.test.ts` 改原文。
- [x] Web 实现：`lib/worktree.ts`、`labels.ts`、故障块组件、`WorktreeCard.tsx`、`IssueColumn.tsx`、假 Server。
- [x] 故事：在 `IssuePage.stories.tsx` 或 `WorkbenchPage.stories.tsx` 加一个「worktree 目录丢失」：关注是 `resume_needed`、note 是 `worktree_missing`，worktree 是 missing，任务分支还在。检查故障块和命令在、没有「恢复会话」；点「重新检查」后（`world.worktreeLooks` 给 `exists: true`）「恢复会话」回来。截图看一眼（`kb/docs/storybook.md`），存到 `tmp/<date>-worktree-missing/`。
- [x] 文档和代码同一个提交。`kb/known-issues.md`（删掉 KI-118）归协调者，交给它改。
- [x] 收尾：在根目录跑 `pnpm test --changed`、`pnpm typecheck`、`pnpm test:stories`。不需要 `test:hosted`：没改推送和托管专属的代码，以 `apps/e2e/src/hosted-changes.ts` 的判断为准。

### 测试与验证

Server（`worktree-missing.test.ts`，借用 `worktree-end.test.ts` 的 `stopped()` 等工具和 fake dispatcher 的 `replyWith`）：

| 用例 | 对应验收 |
|---|---|
| 进程不在、上次观测目录还在：`session.start` 回错（`result.session.start.error`），Issue 出错；之后 `worktree.status` 回 `missing` 时，Issue 的 worktree 变成 missing（等推送或轮询）；再恢复返回 409 `worktree_missing`，不再发 `session.start` | 3 |
| 进程还在、回合结束后观测到目录不在：发消息 409 `worktree_missing`，时间线没有新消息，不发 `session.send`；回答提问 409，请求仍 `pending`；发回 plan 批注 409，版本仍在等；打断成功 | 4 |
| 切换到 worktree 之前、在项目目录里的旧会话：worktree missing 时照常发消息、恢复 | 5 |
| 目录回来后刷新（`worktree.status` 回 ok）：state 回到 active，恢复和发消息成功 | 6 |
| 两种说法：查 git 看到不在时 message 是「…手动恢复之后点「重新检查」」；重开后还没建回来时是「…等它建好，或者在 worktree 卡片上重建」 | 9 |

Web（单元测试）：`worktreeFault` 的几种情况（未结束+gone、未结束+rebuilding、已结束、active、没有 worktree）；`restoreCommand`（分支在、不在、路径带单引号）；`worktreeActions` 在 missing 时按 `recycledAt` 给不给 rebuild；`mergeBlock` 两种说法。对应验收 2、8、9。

故事（`pnpm test:stories`）：故障块在、命令在、没有「恢复会话」；重新检查之后「恢复会话」回来。对应验收 1、6、7。

实机走查（交给验收）：用 `pnpm stack` 在 worktree Issue 上走两遍，按 `kb/docs/acceptance-steps.md` 挑和恢复、Dispatcher 重启有关的步骤。

1. 会话空闲时在终端里 `rm -rf` 掉 worktree 目录，在会话栏发消息。先是出错，几秒后变成故障块。
2. 按故障块里的命令把目录建回来，点「重新检查」，再点「恢复会话」，Agent 接着原来的上下文工作。

### 风险与待定

- **观测会不会误报**：外接盘没挂上、权限问题都可能让 `exists` 一时为 false，用户点「重新检查」就能清掉。这和现在的行为一样，不另外处理。
- **自动开的验收和 Code Review**（`startFollowUp`）不调用 `requireUsable`。目录丢了时它们会发出 `session.start` 然后失败，失败后由新加的查看接上，Issue 进入故障状态。这次不在那里加预检。
- **并行的任务**：`perm-auto` 在改 Server 和 Web 的权限请求部分，可能动到 `service.ts` 和 `PendingAction.tsx` 附近。实现时先看工作区，只提交自己的路径（`git commit -- <paths>`）。`API_VERSION` 以实现时的值为准往上加。
- **手机首页**：「待你处理」那一行只显示原来的原因标签，不写「目录丢失」。点进 Issue 才看到故障块，这次接受。

### 实施记录

- **Issue 头部（wt-header，2026-11-13 补充，验收标准 10）**：KI-118 做完后头部仍写「回合结束」并露出「验收通过」。只改 Web，复用 `worktreeFault`、`FAULT_TITLE`、`FAULT_TEXT`，不加状态、不动 Server 和接口：
  - `lib/workflow-state.ts` 的 `workflowOptions`：故障时 Done 那一项没有 action，说明写 `FAULT_TEXT`。头部露出的键、「⋯」和状态菜单都从它推出，所以一处管三处；
  - `lib/issue-header.ts`：`headerState` 第一条判断故障，返回 `{ kind: 'condition', fault: true, reason: FAULT_TITLE }`（复用现有的红灯红字）；`headerActions` 只在 `accept` 可选时露出验收通过；
  - `IssueColumn.tsx` 的 `BackToPending`（收起的头部回到待你处理的键）故障时写同一句、用红色。
  - 手机 Issue 页和 Workbench 都用这个 `IssueColumn`，一起生效。
  - 首页「待你处理」那一行（协调者审阅后补）：`lib/home.ts` 的 `homeAction` 只在 `workflowOptions` 里 Done 有 action 时给验收那一行，否则是「去处理」，原因标签照旧。
