---
created: 2026-10-22
tags:
  - plan
  - worktree
  - git
  - merge
  - prompts
---

# worktree Issue：隔离执行、合并与回收

## PRD

### 背景

新建 Issue 时可以把工作区选成「worktree」，但这个选项现在不生效：任务仍在项目目录里运行，界面上写着"还不会创建"。用户以为隔离开的任务实际上在改项目目录，多个 Issue 也没法真正并行。

用户希望同时让多个 Agent 干活，每个 Issue 在自己的 worktree 里改代码，做完再合回项目的分支。合并要 rebase、解冲突、跑检查，是个复杂操作，要交给专门的合并 Agent 来做，它的提示词可以配置。

为此调研过 [Worktrunk](https://worktrunk.dev)（`wt`，见 `kb/docs/worktrunk.md`），结论是这一版只用 git，不依赖它：

- 它唯一不可替代的是项目级的准备/回收命令（hook），而用户的项目都没有配置。
- 它的命令审批，在 Agent 本来就以最大权限运行的情况下没有意义。
- 多一个依赖还要承担它频繁的版本变动。

Vibench 建的是标准的 git worktree，用户在终端里照样能用 `wt` 或别的工具接手。worktree 的环境准备（复制 `.env`、装依赖）这一版由 Agent 自己完成，以后做成「初始化」阶段（见 `kb/todo.md`）。

下一阶段准备把 Issue 下的多条会话重构成通用的「阶段」（[阶段草案](../notes/phases-draft.md)），合并就是其中一种阶段。这次只用最小的改动把合并做成"给 Issue 追加一条会话"，为阶段留好口子，不把一个 Issue 多条会话的逻辑做得更复杂。

本期只在主设备上做。

### 目标

- 选了 worktree 的 Issue 真正在独立的 worktree 里工作，项目目录不受影响，多个 worktree Issue 互不干扰。
- 用户在 Issue 上能清楚看到 worktree 的情况：分支、相对目标分支的提交、未提交的改动、会不会冲突、是否已经合并。在手机上就能发起合并，由合并 Agent 完成；遇到要拿主意的冲突，回答它的提问即可。
- Issue 结束后 worktree 自动回收，`tmp/` 里的产物保留下来；重新打开时自动重建，之前的会话能接着恢复。
- 合并提示词在独立的提示词页面里查看和修改。

### 功能与交互

#### 概念

- **项目目录**：项目登记的目录，是项目代码唯一的真实来源。worktree Issue 的改动最终通过合并落到这里。除了下面两件事，Vibench 不在项目目录里替 worktree Issue 做任何操作：
  - 合并时目标分支前进，项目目录里的文件随之更新。
  - 回收时把 worktree 的 `tmp/` 复制到项目目录的 `tmp/` 下。
- **Issue 的工作目录**：Issue 的会话都在这里运行。
  - 主分支 Issue 的工作目录就是项目目录。在子设备上运行时，是子设备上的项目目录；执行 plan 时换了设备，工作目录随设备变化。这些都和现在一样。
  - worktree Issue 第一次启动时创建 worktree，工作目录定为这个 worktree 的路径，此后不再改变。规划、执行、重试、恢复、合并都在这里进行。
- **任务分支**：worktree Issue 的分支，名字由 Issue 决定，与子设备上任务分支的命名规则相同。
- **目标分支**：创建 worktree 时项目目录所在的分支。它记在 Issue 上，合并时并入这个分支。
- **worktree 的位置**：统一放在 Vibench 的 worktree 目录下，按项目和分支分子目录。
- **worktree 里的环境**：worktree 里只有 git 跟踪的文件，`.env`、依赖、构建产物都不在里面。worktree Issue 的每条会话都会告诉 Agent 这一点：需要时从项目目录复制，或按仓库说明自行安装；不要修改项目目录；不要切换分支。
- **合并会话**：在 Issue 的工作目录里新开的一条会话，第一条消息是合并提示词。和执行 plan 时新开的会话一样，它会成为 Issue 的当前会话。

#### 创建 Issue

- 工作区默认仍是「主分支」。
- 选 worktree 时，去掉现在"还不会创建"的提示，改为说明：启动时会创建独立的 worktree，任务在其中运行，完成后需要合并回目标分支。
- worktree Issue 只能在主设备上运行。设备选择里子设备不可选，并写明原因。执行 plan 时的设备选择也一样。

#### 启动时创建 worktree

- 第一次启动时（包括以 plan mode 开始规划），系统先在主设备上创建 worktree 和任务分支，再在里面启动会话。这一步很快，界面和现在启动时一样显示"正在启动"。
- 以下失败都作为启动错误显示，Issue 状态不变，处理之后可以再次启动：

| 情况 | 用户看到的 |
|---|---|
| 项目目录不在任何分支上（detached HEAD） | 原因说明：目标分支无法确定 |
| 任务分支或目录已被占用（例如在终端里建过同名分支） | 原因说明 |
| 其他 git 错误 | 原始错误文本 |

- 创建成功后，Issue 的工作目录固定下来。之后的重试、恢复、执行 plan 都不再创建 worktree。

#### worktree 的显示

**卡片上的标记**：看板卡片和 Workbench 侧栏卡片上，worktree Issue 显示一个分支标记和一个简短状态，例如「领先 3」「有改动」「会冲突」「已合并」「已回收」。主分支 Issue 不显示。

**worktree 卡片**：手机的 Issue 页和 Workbench 中栏，在「Issue 信息」上方显示。主分支 Issue 没有这张卡片，「Issue 信息」里的工作区一行写「主分支」。卡片内容：

- 任务分支（可复制）、目标分支、工作目录路径（可复制）。
- 相对目标分支领先、落后几个提交；有几处未提交的改动；最后一次提交的标题和时间。
- 合并会不会冲突；是否已经并入目标分支。
- 这些数据是什么时候查看的，例如「5 分钟前」。设备离线时显示上一次的结果，并标明设备离线。
- 状态，取下列之一：
  - **未创建**：还没启动。
  - **使用中**。
  - **已回收**：写明分支是已删除还是保留了下来，以及 `tmp/` 复制到了哪里。
  - **目录丢失**：worktree 被删掉了，但 Issue 还没结束。
  - **回收失败**：写明原因。

卡片上的操作：

| 操作 | 什么时候有 | 做什么 |
|---|---|---|
| 刷新 | 设备在线时 | 立即重新查看 |
| 合并 | Issue 未结束、worktree 存在时 | 见「合并」 |
| 复制终端命令 | worktree 存在时 | 复制进入这个 worktree 目录的命令，方便在终端里接手 |
| 重建 | 目录丢失，或重新打开后没能重建时 | 在原路径重建 worktree |
| 回收 / 强制回收 | 回收失败时 | 重试回收。有未提交的改动时是「强制回收」，确认后丢弃这些改动 |

**何时更新**：每个回合结束、后台任务也清空之后自动查看一次；用户点刷新时；创建、合并会话的回合结束、回收、重建之后。打开页面不会触发查看。

#### 合并

入口是 worktree 卡片上的「合并」。点击后弹出确认层：

- 目标分支，只显示，不能改。
- 合并会话用的 Agent、Model、Effort。默认沿用当前会话，可以改，和执行 plan 的弹层一样。
- 合并提示词渲染后的预览。实际发送的内容与预览一字不差。
- 当前会话正在工作时，提示会先打断它，和验收时的确认一样。

确认后：

- 当前会话停止，Issue 下新开一条合并会话，第一条消息是合并提示词。
- 合并会话成为当前会话。提问、出错、打断、额度用完、恢复、需要关注、通知都和平时一样，之后用户发的消息也发给它。
- 会话列表里它标为「合并」。时间线上的第一条消息标明是按合并提示词生成的，不显示成用户说的话。

默认的合并提示词让 Agent 做这些：

- 自己写提交信息，提交剩下的改动。
- 把任务分支 rebase 到目标分支上。有冲突时按两边的意图解决，拿不准就提问。
- 按仓库自己的说明跑检查。
- 用一个合并提交（no-ff）把任务分支并入目标分支。不 squash，任务分支上的每个提交都保留。
- 项目目录不在目标分支上，或者里面未提交的改动挡住了合并时，停下来问用户；不替用户暂存或提交这些改动。
- 除了合并这一步，不修改项目目录。不强推，不删分支，不碰其他 worktree，也不删除自己所在的这个 worktree。
- 最后汇报结果。

合并的结果：

- 是否合并成功，由系统查看 git 来判断，不看 Agent 怎么说。合并会话的回合结束后自动查看，卡片随之显示「已合并」，或者仍然领先。
- 合并成功不会自动完成 Issue。用户可以接着发消息让 Agent 做别的事：任务分支上的新提交会让卡片重新显示领先，之后可以再合并一次。
- 几个 Issue 同时合并时不排队。后完成的那个如果发现目标分支已经变了，由它的 Agent 重新 rebase。
- 合并会话出错或被打断时，和其他会话一样处理。重试会重新发送同一份合并提示词。

#### 结束、回收与重新打开

- **结束前提醒**：验收或取消 worktree Issue 时，如果任务分支上还有没并入目标分支的提交，或者 worktree 里有未提交的改动，确认弹层写明有几个提交未合并、几处改动未提交，并提供「先合并」和「继续」。
- **结束后立即回收**：Issue 进入已完成或已取消后，系统立即回收 worktree。
  - 回收前，先把 worktree 里的 `tmp/`（截图、日志等被忽略的产物）复制到项目目录的 `tmp/<日期>-<任务分支>/`，没有 `tmp/` 就跳过。其他被忽略的文件（依赖、`.env`、构建产物）随目录一起删除。

| 情况 | 结果 |
|---|---|
| 任务分支已并入目标分支 | 删除 worktree 目录和任务分支 |
| 任务分支没有并入 | 只删除目录，任务分支保留。卡片写明保留的分支名，可以在终端里找回 |
| worktree 里有未提交的改动（不含被忽略的文件） | 不删除，`tmp/` 也不复制。卡片显示「回收失败：有未提交的改动」，提供「强制回收」 |
| 设备离线或其他失败 | 卡片显示回收失败和原因，可以在卡片上重试 |

- **重新打开**：重新打开一个已完成或已取消的 worktree Issue 时，系统在原路径重建 worktree。任务分支还在就接着用它；已经因为合并被删了，就从目标分支当前的位置重新建一个同名分支。重建失败时 Issue 照样重新打开，卡片显示「目录丢失」和原因，可以点重建。目录不存在时，恢复会话会被拒绝，并提示先重建。
- **终端里的操作**：用户在终端里自己合并或删除了 worktree，下次查看时卡片会如实显示「已合并」或「目录丢失」。

#### 提示词页

- 导航里新增「提示词」页，桌面和手机都能用。
- 页面列出所有可配置的提示词。本期只有「合并」一项；以后 Side Agent、其他阶段的提示词也放在这里。
- 每一项显示：
  - 用途：什么时候使用。
  - 当前内容。
  - 是否改过默认值，以及修改时间。
- **编辑**：大文本框，下方列出可用的变量及其含义，点击即可插入。可用变量有：
  - Issue 的 ID、标题、描述、验收标准
  - 阶段名
  - 任务分支、目标分支
  - 工作目录、项目目录
  - 上一条会话的记录路径

  内容不能为空。写了不存在的变量时保存会被拒绝，并指出是哪一个。
- **预览**：选一个 worktree Issue，显示渲染后的全文，和实际发送的完全一致。没有 worktree Issue 时用示例值。
- **保存**；**恢复默认**：确认后丢弃自己的修改。
- **范围**：账号内全局一份，所有项目共用。项目自己的做法（检查命令、提交规范）写在仓库的说明里，提示词让 Agent 按仓库说明去做。
- **生效时机**：修改只影响之后新开的合并会话。已经开过的会话保留当时发出的原文。

### 不做的事

- 依赖 Worktrunk，以及项目级的准备/回收命令和命令审批。
- worktree 初始化阶段：由 Agent 分析项目、生成初始化配置，推后到阶段重构（`kb/todo.md`）。这一版只回收时保留 `tmp/`，不能配置。
- 子设备上的 worktree。子设备推回主设备的任务分支，仍由用户在主设备上合并。
- 合并锁、合并排队，以及 MVP PRD 5.3 里主分支的写锁和等待队列。
- 合并成功后自动验收；合并以外的自动阶段，例如自动验收阶段。
- 通用的「创建阶段」功能、会话栏与 Issue 解耦、阶段条（见[阶段草案](../notes/phases-draft.md)）。会话列表仍按现在的方式切换，合并会话是新增的一项。
- 给 Agent 用的 Vibench 命令行工具。
- PR 流程，即推到 GitHub 开 PR。
- 查看 diff。
- 按项目覆盖提示词；提示词的历史版本。
- 修改 worktree Issue 的目标分支；已启动的 Issue 在主分支和 worktree 之间切换。
- 新建 Issue 时默认选 worktree。
- 主分支 Issue 与合并之间的协调。合并会让目标分支前进，项目目录里正在运行的主分支 Issue 会看到文件变化，本期接受这一点。

### 验收标准

1. 新建并启动一个 worktree Issue：worktree 和任务分支建在 Vibench 的 worktree 目录下，Agent 在其中修改文件，项目目录没有任何改动。
2. 两个 worktree Issue 同时运行、各自修改文件，互不影响。
3. 以 plan mode 开始的 worktree Issue，规划和执行在同一个 worktree 里。
4. 任务需要 `.env` 或依赖时，Agent 知道 worktree 里没有这些，会从项目目录复制或自行安装，然后继续。
5. 项目目录处于 detached HEAD，或任务分支已存在时，启动失败并说明原因，Issue 状态不变。
6. worktree 卡片显示分支、目标分支、工作目录、领先/落后、未提交改动、最后一次提交、会不会冲突和查看时间；回合结束后自动更新，点刷新立即更新。
7. 看板和 Workbench 侧栏上能看出哪些是 worktree Issue，以及它们的简短状态。
8. worktree Issue 的设备选择里，子设备不可选，启动和执行 plan 时都是如此。
9. 点「合并」：弹层显示目标分支、Agent 选择和提示词预览。确认后出现「合并」会话，第一条消息与预览一字不差，并标明由系统生成。
10. 合并完成后，目标分支上有一个合并提交，任务分支上的各个提交都保留；卡片显示已合并；Issue 没有自动完成。
11. 合并遇到需要用户判断的冲突时，Agent 的提问出现在手机上，回答后它接着合并。
12. 合并之后发的消息由合并会话接收；产生新提交后卡片重新显示领先，可以再次合并。
13. 验收一个有未合并提交的 worktree Issue：弹层提醒并提供「先合并」；选择继续后目录被删除、分支保留，卡片显示保留的分支名。
14. 已合并的 worktree Issue 验收后，目录和任务分支都被删除。
15. worktree 里有未提交改动时验收：目录不删除，卡片显示回收失败，提供强制回收。
16. 回收时，worktree 的 `tmp/` 出现在项目目录的 `tmp/<日期>-<任务分支>/` 下，卡片显示这个位置；项目目录里的其他文件不变。
17. 重新打开已回收的 Issue：worktree 在原路径重建，恢复会话后 Agent 带着之前的上下文继续工作。
18. 在终端里手动删掉 worktree 后刷新：卡片显示目录丢失，可以重建。
19. 提示词页能查看、编辑、预览、恢复默认的合并提示词；修改后新开的合并会话用新内容，已经开过的会话的第一条消息不变。
20. 主分支 Issue 的行为与现在一致。

## Tech Design

### 现状

- **Issue 的工作区**：`issues.workspace` 是 `main | worktree`（`apps/server/src/db/schema.ts`），只保存不生效。Web 在三处提示"还不会创建"：`IssueFormPage.tsx` 的 `CautionBox`、`IssueMeta.tsx` 的「工作区」一行、`IssuePage.tsx` 的 `IssueBrief`。`kb/known-issues.md` KI-16.1 记着这个问题。
- **会话的目录和系统说明**：
  - `sessions.cwd` 和 `sessions.systemAppend` 由启动时的 placement 决定（`domain/sessions/launch.ts` 的 `prepareStart`）：主设备是 `project.path`、无系统说明；子设备由 `SubDeviceService.preflight`（`domain/sub-device.ts`）准备目录，并用 `composeSubDeviceAppend` 生成系统说明。
  - 重试和恢复沿用会话上的 `cwd` 和 `systemAppend`。执行 plan 的 `executeSelected` 在主设备上给的 placement 是 `{ cwd: planning.cwd, systemAppend: null }`。
- **Issue 下的多条会话**：最新一条是当前会话，更早的视为 superseded（`views.ts` 的 `toIssueView`、`queries.ts` 的 `isSuperseded`）。只有执行 plan 会追加会话（`SessionService.carryOut` → `prepareExecution`）：新会话的 `previousSessionId` 指向规划会话，先停掉旧进程，再启动新会话。
- **阶段没有存下来**：阶段由 `planMode` 推出。具体位置：
  - `launch.ts` 记 `session_started` 活动时写 `phase: planMode ? 'planning' : 'execution'`。
  - `packages/http/src/activities.ts` 和 `apps/web/src/lib/workbench.ts` 的 `IssuePhase` 都写死成这两个值。
  - Web 有六处按 `planMode` 显示「规划/执行」：`SessionPane.tsx` 的 `SessionTabs`、`IssueActivity.tsx` 的 `sessionName`、`EarlierSession.tsx`、`PendingAction.tsx`、`IssueCard.tsx`，以及 `lib/activities.ts` 里的 `phaseLabel`。
- **回合结束后的探测**：`SessionService.handleEvent` 在 `idleSince` 时调用 `queueDeliveryProbe`，按 Issue 串行执行 `probeDelivery`（`domain/sessions/delivery.ts`），只查子设备推回主设备的分支。
- **结束与重新打开**：`SessionService.endIssue` 停掉进程后，在事务里调用 `finishIssueEnd`（`domain/sessions/lifecycle.ts`）。`reopenIssue` 只改业务状态。`issue_busy` 先 409，确认后带 `interrupt: true` 再来一次（Web 在 `features/workbench/use-lifecycle.ts`）。
- **关注**：清除规则是 `domain/attention.ts` 的 `ACTIONS`，由启动时 `Launch.actions` 决定清掉哪些原因。`ATTENTION_ACTIONS` 只是 TypeScript 常量，不入库。
- **Dispatcher 的 worktree 命令**：
  - `worktree.create` 和 `worktree.remove`（`apps/dispatcher/src/commands/worktree.ts`）已经用 `git worktree add -b` 和 `git worktree remove` 实现，只是 Server 从未使用。
  - worktree 根目录来自配置 `worktree_root`，默认 `~/.vibench/worktrees`，live 用 `.live/worktrees/`。
  - 协议当前是 v7（`packages/protocol/src/common.ts` 的 `PROTOCOL_VERSION`）。
- **调研与实测**：Worktrunk 的调研见 `kb/docs/worktrunk.md`，这一版不用它，理由见「方案」。和设计有关的 git 实测有两条：
  - 主设备上某分支被 worktree checkout 着时，往这个分支 push 会被拒绝（`branch is currently checked out`）。这是本期不做子设备 worktree 的原因之一。
  - `git worktree remove` 不把被忽略的文件算作改动，不加 `--force` 也会把 `tmp/`、`node_modules/` 一起删掉。vibench 以前就这样丢过 worktree 里的实测日志。

### 方案

worktree Issue 第一次启动时，Server 让主设备的 Dispatcher 用 `git worktree add` 建 worktree，并把路径、任务分支、目标分支记在一张 `issue_worktrees` 表上。这个路径就是 Issue 的工作目录，之后这个 Issue 的所有会话都以它为 `cwd`，并带一段说明 worktree 环境的系统说明。

每个回合结束后，Server 让 Dispatcher 用 git 查一次 worktree 的状态，把结果连同查看时间存成观测缓存，Web 的 worktree 卡片读它。

合并是给 Issue 追加一条 `phase = 'merge'` 的会话，第一条消息由可配置的提示词渲染。这次从 `prepareExecution` 抽出通用的「追加会话」，执行 plan 和合并共用它。

Issue 结束后由 Server 异步回收 worktree：先复制 `tmp/`，再删目录，已并入目标的分支一起删。重新打开时在原路径重建。提示词存在 `prompts` 表里，只保存用户改过的，默认值写在代码里。

关键决策：

1. **worktree 状态以 git 为准，Server 只存意图和观测缓存。**
   - 表里存的是 Vibench 做过的决定：建在哪、目标分支是哪个、回收过没有、分支删了没有、`tmp/` 复制到了哪里。
   - 领先、落后、改动、冲突、是否已并入，都是每次查看的结果，带查看时间。卡片上的状态由 Server 从这两部分推出来，不存状态机。
   - 好处是用户在终端里自己合并或删除 worktree 也不会让数据出错。
   - 否决的做法：维护一个 `creating → active → merging → merged → recycled` 的状态字段并和 git 同步。它会和用户在终端里的操作打架。
2. **Dispatcher 只用 git，不依赖 Worktrunk。** 我们用到的建、删、查状态、合并，git 都能直接做到。
   - wt 唯一不可替代的是项目 hook（准备/回收命令、`copy-ignored`），而用户的项目都没有配置。
   - wt 的命令审批在 Agent 以最大权限运行时没有安全价值，却要一整套审批流程。
   - wt 还要多一个设备依赖（安装、launchd 的 PATH、和 wiredtiger 同名），版本变动也快。
   - `wt list` 只拿默认分支做比较，本来也不合用。
   - 用户在终端里用 `wt` 接手 Vibench 建的 worktree 不受影响，因为 wt 认得任何 git worktree。
   - 否决的做法有两个：照原计划用 wt（hook 加审批），或者用 wt 但总带 `--yes`。
3. **环境准备交给 Agent。** worktree Issue 的每条会话都带一段 Server 生成的系统说明，做法和子设备的 `composeSubDeviceAppend` 一样：
   - 告诉 Agent 这是新建的 worktree，未跟踪的文件不在这里，需要时从项目目录复制或按仓库说明安装。
   - 告诉它不要修改项目目录，不要切换分支。
   - 说明不提合并，所以合并会话也能用同一段。
   - 以后由「初始化」阶段生成的配置取代这一做法（`kb/todo.md`）。
4. **回收前固定复制 `tmp/`**，因为 git 会静默删掉被忽略的文件。
   - 复制到项目目录的 `tmp/<日期>-<分支名里的 / 换成 ->/`，和用户手工清理 worktree 时的习惯一致。
   - 只复制 `tmp/` 这一项，不做配置。以后由初始化阶段的配置决定保留哪些。
   - 目标路径由 Server 算出来，传给 Dispatcher。
5. **工作目录只给 worktree Issue 固定，存在 `issue_worktrees.path` 里，不给 `issues` 加通用的 `workdir` 列。**
   - 主分支 Issue 的目录会随跨设备执行 plan 变化（PRD 已定），给它们也存一个固定目录，就得改主分支 Issue 的启动路径，风险大，眼下也没有用处。
   - 以后做阶段重构需要通用工作目录时，从这张表和会话的 `cwd` 推出来即可。
6. **合并会话只多一个自由文本的 `sessions.phase`，规则仍是"最新的会话就是当前会话"。**
   - `phase` 只用来显示，没有任何逻辑看它：合并成功没有，靠回合结束后的观测判断。
   - 旧会话的 `phase` 为空，仍按 `planMode` 推出规划或执行，不回填。以后阶段重构时，回填旧数据、去掉推导即可。
   - 不加新的会话 role（权限仍是 `coding`），不加新的 Issue 状态，不加合并记录表，也不加新的活动种类（沿用 `session_started`，`phase: 'merge'`）。
   - 否决的做法：做通用的 Create Phase 接口。这次只开放 `POST /api/issues/:id/merge`，内部函数先写成通用的。
7. **合并会话第一条消息的 `origin` 为 `merge`**，时间线上标为由系统生成。重试时 `prepareStart` 复制原第一条消息的 `origin`，这条规则对所有会话通用，不针对合并特判。执行 plan 的第一条消息仍然没有 origin，保持现状。
8. **回收和重建都异步执行，按 Issue 串行**，和交付探测用同一种队列。
   - 验收和取消的响应不等回收。结果写进表里并推送 `issue.updated`。
   - 未合并的提醒仍按现有的 `issue_busy` 模式做：先返回 409 `worktree_unmerged`，用户确认后带 `acknowledgeUnmerged: true` 重发。
9. **新代码放进新的 `WorktreeService`**（`domain/worktrees.ts`），像 `SubDeviceService` 一样作为 `SessionOptions.worktrees` 注入 `SessionService`。
   - `service.ts` 已经将近 900 行，只在启动、执行 plan、合并、结束、重新打开、回合结束这几个点调用它。
   - 提示词是独立的 `PromptService`（`domain/prompts.ts`）。
10. **合并不排队、不加锁**（PRD）。
    - rebase 之后任务分支相对目标分支可以快进，在项目目录里 `git merge --no-ff` 不会有冲突。
    - 目标分支在这期间又变了，合并提交照样能做，只是任务分支没有基于最新的目标分支。所以提示词要求合并前确认目标分支没变，变了就重新 rebase。

### 数据变动

一份迁移（按 `apps/server/AGENTS.md`「迁移」的做法，先对拷贝生成），只新增，不改旧数据：

```ts
// 每个 worktree Issue 一行，第一次成功创建时写入。
export const issueWorktrees = sqliteTable('issue_worktrees', {
  issueId: text().primaryKey().references(() => issues.id),
  deviceId: text().notNull().references(() => devices.id),   // 主设备
  path: text().notNull(),         // Issue 的工作目录，写入后不变
  branch: text().notNull(),       // vibench/<issueId>
  target: text().notNull(),       // 创建时项目目录所在的分支
  baseCommit: text().notNull(),   // 创建或重建时的起点；用来区分"还没有提交"和"已合并"
  createdAt: text().notNull(),
  updatedAt: text().notNull(),
  recycledAt: text(),             // Vibench 删除目录的时间；重建后清空
  branchDeleted: integer({ mode: 'boolean' }),   // 回收时是否连分支一起删了
  preservedPath: text(),          // 回收时 tmp/ 复制到了哪里；没有 tmp/ 时为 null
  observation: text({ mode: 'json' }).$type<WorktreeObservation>(),
  problem: text({ mode: 'json' }).$type<WorktreeProblem>(),       // 最近一次观测、回收或重建的失败；成功后清空
});

// 用户改过的提示词。没有行就用代码里的默认值；恢复默认就是删掉这一行。
export const prompts = sqliteTable('prompts', {
  userId: text().notNull().references(() => users.id, { onDelete: 'cascade' }),
  key: text().notNull(),          // 'merge'
  content: text().notNull(),
  updatedAt: text().notNull(),
}, t => [primaryKey({ columns: [t.userId, t.key] })]);

// sessions 加一列：阶段名，自由文本。null 表示按 planMode 推出（旧会话、规划、执行）。
phase: text(),
```

`WorktreeObservation = { checkedAt, exists, branchExists, head: { commit, subject, committedAt } | null, ahead, behind, dirty, wouldConflict, integrated }`。除了 `checkedAt` 和 `exists`，其余在目录不存在时为 null。

`WorktreeProblem = { action: 'observe' | 'recycle' | 'rebuild', code, message, detail?, at }`。

`packages/http` 的变化（先改它，Server 的映射、Web 的 client 和 FakeServer 都引用它）：

- `Issue.worktree?: IssueWorktree | null`。主分支 Issue 和还没建 worktree 的 Issue 为 null。
- `IssueWorktree = { path, branch, target, createdAt, recycledAt, branchDeleted, preservedPath, observation, problem, state }`。`state` 由 Server 计算，类型是 `Open<…>`，取值如下：

| state | 条件 |
|---|---|
| `recycled` | `recycledAt` 有值，Issue 已结束 |
| `missing` | `recycledAt` 有值但 Issue 没结束（重新打开后没能重建）；或者观测到 `exists === false` |
| `recycling` | Issue 已结束，`recycledAt` 为空，没有 `problem` |
| `recycle_failed` | Issue 已结束，`recycledAt` 为空，`problem.action === 'recycle'` |
| `active` | 其他情况 |

- `Session.phase?: string | null`。
- `ActivityDataByKind['session_started'].phase` 放宽为 `Open<'planning' | 'execution' | 'merge'>`。
- `MessageOrigin` 加 `merge`。
- 新类型：`PromptView { key, title, purpose, content, defaultContent, customized, updatedAt, variables: { name, description }[] }`、`MergePreview { text, target }`。

### 逻辑变动

#### 协议（`packages/protocol`，v7 → v8）

顺序是 `fixtures/` 和测试 → zod 定义 → `pnpm gen:schema`。`PROTOCOL_VERSION` 改为 8，因为改了已有命令的含义并新增了命令。原来的 `worktree.create` 和 `worktree.remove` 没有被用过，直接重写。

| 命令 | payload | result |
|---|---|---|
| `worktree.create` | `{ repoPath, branch, mode: 'new' \| 'restore', base?, path? }` | `{ path, branch, target, baseCommit, createdBranch }` |
| `worktree.status` | `{ repoPath, path, branch, target }` | `WorktreeObservation` 去掉 `checkedAt` |
| `worktree.remove` | `{ repoPath, path, branch, target, force?, deleteMergedBranch, preserveTmpTo? }` | `{ branchDeleted, preserved: string \| null }` |

- **`worktree.create`**：
  - `base` 省略时取 `repoPath` 当前所在的分支；HEAD 是 detached 时报 `worktree_no_target`。
  - `path` 省略时由 Dispatcher 定为 `<worktree_root>/<仓库目录名>/<分支名里的 / 换成 ->`。
  - `mode: 'new'` 时分支已存在就报 `worktree_branch_exists`。`mode: 'restore'` 时分支在就用它，不在就从 `base` 新建（重建用）。
- **`worktree.remove`**：`preserveTmpTo` 是项目目录下的绝对路径，由 Server 给出。
- **新错误码**，加进 `ERROR_CODES`，不需要升版本：
  - `worktree_no_target`、`worktree_branch_exists`。
  - `worktree_path_exists`：目标路径已被占用。
  - `worktree_dirty`：删除时有未提交的改动。
  - git 的其他失败沿用已有的 `git_failed`，`detail` 是 stderr 原文。
- 每个命令加 `fixtures/valid` 示例，非法形状加 `fixtures/invalid` 示例。`kb/docs/dispatcher-protocol.md` 加「协议 v8：worktree」一节，重写「读文件与 worktree」。

#### Dispatcher（`apps/dispatcher`）

`src/commands/worktree.ts` 在现有的 git 实现上改，全部用 `src/git.ts` 的 `git()`：

- **create**：
  1. 解析 base：`git -C repo symbolic-ref --short HEAD`，失败就报 `worktree_no_target`。
  2. 检查分支在不在：`git show-ref --verify --quiet refs/heads/<branch>`。
  3. 检查目标路径不存在，否则报 `worktree_path_exists`。
  4. 建 worktree：
     - `new`：分支已存在就报错；否则 `git worktree add -b <branch> <path> <base>`。
     - `restore`：分支在就 `git worktree add <path> <branch>`，不在就 `git worktree add -b <branch> <path> <base>`。
  5. 在新目录里 `git rev-parse HEAD` 得到 `baseCommit`。
  - 建之前先 `git worktree prune`，清掉被手动删除的目录留下的记录，否则在原路径重建会失败。
- **status**：
  - `exists`：目录存在，且 `git -C path rev-parse --show-toplevel` 等于 path。
  - `branchExists`：`git -C repo show-ref --verify refs/heads/<branch>`。
  - `head`：`git log -1 --format=%H%x00%s%x00%cI <branch>`。
  - `ahead`、`behind`：`git rev-list --left-right --count <target>...<branch>`。
  - `dirty`：`git -C path status --porcelain` 的行数。被忽略的文件不在其中。
  - `wouldConflict`：`git merge-tree --write-tree <target> <branch>` 的退出码为 1。
  - `integrated`：`git merge-base --is-ancestor <branch> <target>`。
- **remove**：
  1. 目录存在、又不是 `force` 时，`status --porcelain` 不为空就报 `worktree_dirty`，`detail` 是前 20 行。
  2. 有 `preserveTmpTo` 并且 `<path>/tmp` 存在时，递归复制过去（`fs.cpSync`，`recursive: true`，目标已存在的文件不覆盖）。
  3. `git worktree remove [--force] <path>`。目录已经不存在时改为 `git worktree prune`。
  4. `deleteMergedBranch` 为真，并且 `merge-base --is-ancestor` 成立时，再 `git branch -D <branch>`。
- **`src/dispatcher.ts`**：`case` 改成三个命令。

#### Server（`apps/server`）

- **`src/db/schema.ts`**：
  - 加 `issueWorktrees`、`prompts` 两张表和 `sessions.phase` 列。
  - `ATTENTION_ACTIONS` 加 `merge`。
  - `domain/attention.ts` 的 `ACTIONS` 给每个原因都加上 `merge`：合并会话取代当前会话，旧会话在等的东西都随之结束。
- **新增 `src/domain/worktrees.ts`**（`WorktreeService`），用 `gateway.sendCommand`，按 Issue 串行（`Map<issueId, Promise>`），对外提供：

| 方法 | 做什么 |
|---|---|
| `composeWorktreeAppend({ path, branch, target, projectPath })` | 生成系统说明（英文），内容见下 |
| `placementForStart(issue, project)` | 没有行时：`worktree.create { mode: 'new', branch: 'vibench/<issueId>' }`，写入行，排一次观测。有行且未回收时：直接返回。有行但已回收时：抛 409 `worktree_missing`。返回 `{ deviceId, cwd: path, systemAppend }` |
| `placement(issueId)` | 已有 worktree 的 placement，执行 plan 和合并用 |
| `requireUsable(tx, issueId)` | 有行且 `recycledAt` 不为空时抛 409 `worktree_missing`（"工作目录已回收，请先在 worktree 卡片上重建"）。`resume` 和 `startSelectedIssue` 的重试分支调用它 |
| `observe(issueId)` / `queueObserve(issueId)` | `worktree.status`，写 `observation`，清掉 `action === 'observe'` 的 problem，推送 `issue.updated`。设备离线时不写、不报错；命令失败写 `problem` |
| `checkUnmerged(issueId)` | 设备在线就先观测一次。`(ahead > 0 && !integrated) \|\| dirty > 0` 时抛 409 `worktree_unmerged`，message 写明几个提交未合并、几处改动未提交。离线时按最近一次观测判断，没有观测就放行 |
| `queueRecycle(issueId, { force })` | 调 `worktree.remove`（`deleteMergedBranch: true`，`preserveTmpTo` 为 `<project.path>/tmp/<YYYY-MM-DD>-<分支名里的 / 换成 ->`，日期取 Server 时钟）。成功写 `recycledAt`、`branchDeleted`、`preservedPath`，清 `problem`；失败写 `problem.action = 'recycle'` |
| `queueRebuild(issueId)` | 调 `worktree.create { mode: 'restore', path, base: target }`。成功清 `recycledAt`、`branchDeleted`、`preservedPath`，更新 `baseCommit`，然后观测；失败写 `problem.action = 'rebuild'` |

- **worktree 会话的系统说明**（`composeWorktreeAppend`）。英文，和 `composeSubDeviceAppend` 同一类；措辞实现时再定，要点如下：

  ```
  You are working in a git worktree created for this issue: {path}, on branch {branch}, started from {target}.
  The project directory is {projectPath}. Do not modify it, and do not switch branches here.
  Only files tracked by git are in this worktree: untracked files such as .env, installed dependencies
  and build output are not. When the work needs them, copy what you need from the project directory,
  or install dependencies as the repository's instructions say.
  Commit your work on {branch}.
  ```

- **`src/domain/sessions/service.ts`**：
  - **`startSelectedIssue`**：
    - `issue.workspace === 'worktree'` 时，设备必须是项目主设备；`issue.deviceId` 指向子设备的旧草稿返回 `startError: worktree_device_locked`。
    - 第一次启动调 `placementForStart` 得到 placement，错误转成 `startError`，和子设备 preflight 一样。
    - 重试前调 `requireUsable`。
  - **`executeSelected`**：
    - worktree Issue 的 `override.deviceId` 不是主设备时，抛 409 `worktree_device_locked`。
    - placement 改用 `worktrees.placement(issueId)`，执行会话因此也带系统说明。
  - **新增 `mergeIssue(issueId, { agent, model, effort, interrupt })`**，包在 `withIssueCommand` 里：
    1. 检查：Issue 没结束；是 worktree Issue；worktree 未回收；主设备在线。
    2. 当前会话正在工作且没有 `interrupt` 时，返回 409 `issue_busy`。
    3. `resolveSelection`。
    4. 用 `PromptService.render('merge', …)` 渲染第一条消息。`previousTranscript` 取当前会话的 `transcriptPath`。
    5. 当前会话还活着就 `stopProcess`。
    6. 用 `worktrees.placement` 调 `prepareAppend` 得到 Launch，再 `launch`。
  - **`endIssue`**：
    - body 加 `acknowledgeUnmerged?: boolean`。worktree Issue 没有确认时，在 `issue_busy` 检查之后、停进程之前调 `checkUnmerged`。
    - `finishIssueEnd` 提交后调 `queueRecycle(issueId)`。
  - **`reopenIssue`**：事务之后，worktree 已回收的调 `queueRebuild`。
  - **`handleEvent`**：`idleSince` 时，worktree Issue 调 `queueObserve`，否则仍走 `queueDeliveryProbe`。
  - **`requireCurrent`**：被取代时的提示改成通用的"已有更新的会话接着做，这条只能查看"，不再提 plan。
- **`src/domain/sessions/launch.ts`**：
  - 从 `prepareExecution` 抽出 `prepareAppend(tx, previous, { phase, prompt, origin, selection, placement, actions, activity })`：插入新会话（`previousSessionId`、`phase`、placement 的 `cwd` 和 `systemAppend`），插入第一条消息（带 `origin`），`markIssueRunning`，记活动。
  - `prepareExecution` 改为调它：phase 为 null，不带 origin，活动 `plan_executed`，actions `['execute']`，行为不变。
  - 合并调它：phase `'merge'`，origin `'merge'`，活动 `session_started { phase: 'merge', trigger: 'start' }`，actions `['merge']`。
  - 新增 `phaseOf(session) = session.phase ?? (session.planMode ? 'planning' : 'execution')`，`prepareStart` 和 `prepareResume` 写活动时用它。
  - `prepareStart` 重试时，第一条消息复制原会话第一条 `user_message` 的 `origin`。
- **新增 `src/domain/prompts.ts`**（`PromptService`）：
  - `DEFAULTS` 表：`merge` 一项，含标题、用途、默认内容、变量列表。
  - 方法：`list(userId)`、`save(userId, key, content)`（内容不能为空，有未知的 `{{name}}` 返回 400 `invalid_request` 并点名）、`reset(userId, key)`、`render(content, vars)`（纯字符串替换，null 渲染成空串）、`preview(userId, key, content, issueId?)`（没有 issueId 时用示例值）。
  - 变量：`issueId`、`phase`、`issueTitle`、`issueDescription`、`acceptanceCriteria`、`branch`、`target`、`workdir`、`projectPath`、`previousTranscript`。
- **默认合并提示词**（`prompts.ts`）。英文，和其他 Server 拼的提示词一致；随实现调整措辞，结构如下：

  ```
  You are in the {{phase}} phase of Vibench issue {{issueId}}: {{issueTitle}}
  The work is in the git worktree {{workdir}}, on branch {{branch}}. Merge it into {{target}},
  the branch checked out in the project directory {{projectPath}}.
  Transcript of the session before this one: {{previousTranscript}}

  1. Commit any uncommitted changes in this worktree, with messages you write yourself, following
     the repository's commit conventions.
  2. Rebase onto {{target}}: `git rebase {{target}}`. Resolve conflicts by keeping the intent of both
     sides; if you cannot tell what the right result is, ask the user.
  3. Run the checks the repository's instructions require, and fix failures in this worktree.
  4. Check that {{projectPath}} is on {{target}} and that {{target}} has not moved since step 2;
     if it moved, go back to step 2. Then merge: `git -C {{projectPath}} merge --no-ff {{branch}}`.
     This keeps every commit and adds a merge commit.

  If {{projectPath}} is on another branch, or git refuses the merge because of uncommitted changes
  there, stop and ask the user; do not stash, commit or discard those changes. Apart from the merge
  itself, never modify the project directory. Never force-push, never delete branches, never touch
  other worktrees, and do not remove this worktree.
  Finish with a report: merged or not, the merge commit, and the checks you ran.
  ```

- **`src/domain/views.ts`、`queries.ts`、`issues.ts`、`workbench.ts`**：
  - `toIssueView` 多一个参数 `worktree`，在这里计算 `state`。三个调用点批量读取 `issue_worktrees`。
  - `toSessionView` 输出 `phase`。
  - `issues.ts` 创建和修改草稿时，`workspace === 'worktree'` 且 `deviceId` 指向子设备的，返回 400 `invalid_request`。
- **`src/http/app.ts` 和 `schemas.ts`**：

| 接口 | 说明 |
|---|---|
| `POST /api/issues/:id/accept`、`/cancel` | body 加 `acknowledgeUnmerged?: boolean` |
| `GET /api/issues/:id/merge/preview` | `MergePreview` |
| `POST /api/issues/:id/merge` | `{ agent, model, effort?, interrupt? }` → `{ issue, startError }` |
| `POST /api/issues/:id/worktree/refresh` | → `{ issue }` |
| `POST /api/issues/:id/worktree/rebuild` | 只用于未结束且未在运行的 Issue |
| `POST /api/issues/:id/worktree/recycle` | `{ force? }`，只用于已结束的 Issue |
| `GET /api/prompts` | 列出提示词 |
| `PUT /api/prompts/:key` | `{ content }` |
| `DELETE /api/prompts/:key` | 恢复默认 |
| `POST /api/prompts/:key/preview` | `{ content, issueId? }` → `{ text }` |

  rebuild 和 recycle 在后台队列里跑，接口在入队后返回当前的 Issue，结果通过推送送达。
- **`src/runtime.ts`**：构造 `WorktreeService` 和 `PromptService`，注入 `SessionService`，并传给 HTTP 的依赖。

#### Web（`apps/web`）

- **API client 与类型**：`lib/api/client.ts` 加上面这些接口，类型都从 `@vibench/http` 来。
- **新增 `lib/phases.ts`**：`phaseOf(session)`，以及 `phaseLabel`（`planning` 规划、`execution` 执行、`merge` 合并，查不到就显示原名）。下面这些地方都改用它：
  - `SessionPane.tsx` 的 `SessionTabs`
  - `IssueActivity.tsx` 的 `sessionName`
  - `EarlierSession.tsx` 的阶段名
  - `PendingAction.tsx`
  - `IssueCard.tsx` 的 `PHASE`
  - `lib/activities.ts` 的 `phaseLabel`
  - `lib/workbench.ts` 的 `IssuePhase` 放宽为字符串，`phaseOf` 和 `phasesOf` 改读 `session.phase`。
- **`origin: merge` 的显示**：和现有的 origin 一样，标成"按合并提示词生成"。
- **新增 `features/worktree/`**：
  - **`WorktreeCard.tsx`**：
    - 内容见 PRD；路径和分支可复制，终端命令为 `cd '<path>'`。
    - 回收后显示 `preservedPath`，以及分支是删除了还是保留了。
    - 按 `state` 给出操作：刷新、合并、重建、回收/强制回收。
    - 设备离线时标出来，用 `useDevices` 读在线状态。
  - **`WorktreeBadge.tsx`**：卡片上的标记，按以下顺序取第一个符合的：

| 条件 | 显示 |
|---|---|
| `state` 是 recycled、missing、recycle_failed | 对应的状态 |
| `dirty > 0` | 有改动 |
| `wouldConflict` | 会冲突 |
| `ahead > 0` | 领先 N |
| `integrated` 且 head ≠ baseCommit | 已合并 |
| 其他 | 无新提交 |

  - **`MergeDialog.tsx`**：照 `ExecutePlanDialog` 做。用 `AgentSelector`，默认值取法相同（最近用过的 preset，没有就用当前会话的配置）。显示目标分支和 `GET merge/preview` 的全文。当前会话忙时，确认按钮写「打断并合并」并带 `interrupt: true`；`issue_busy` 时同样处理。
- **放置**：
  - **Workbench 中栏**：`IssueColumn.tsx` 在 `IssueMeta` 之前放 `WorktreeCard`。
  - **手机 Issue 页**：`IssuePage.tsx` 在 `IssueBrief` 之后放，与 `DeliveryCard` 并列。
  - **卡片标记**：`IssueCard.tsx`（Workbench 侧栏）和 `BoardPage.tsx` 的 `BoardCard` 加 `WorktreeBadge`。
  - **去掉三处"还不会创建"**：`IssueFormPage.tsx` 改为 PRD 的说明，`IssueMeta.tsx` 和 `IssuePage.tsx` 直接删掉。
- **设备选择**：
  - `IssueFormPage.tsx` 选 worktree 时，`DeviceSelector` 只能选主设备，子设备置灰并写原因。
  - `ExecutePlanDialog.tsx` 对 worktree Issue 同样处理。
- **结束时的提醒**：`use-lifecycle.ts` 遇到 409 `worktree_unmerged` 时，进入确认状态，显示 message，提供两个选项：「先合并」（打开 `MergeDialog`）和「继续验收/取消」（带 `acknowledgeUnmerged: true`，有 `interrupt` 时一并带上）。`IssueColumn.tsx` 的 `EndConfirm` 和手机上的入口共用这套逻辑。
- **启动错误**：新错误码走现有的 `FaultBox`，`startFaultTitle` 加上中文标题。
- **提示词页**：
  - 新增 `pages/PromptsPage.tsx`，路由 `/prompts`，`paths.prompts()`。
  - 入口：`ProjectsPage.tsx` 顶栏「设备」旁边，Workbench `Sidebar.tsx` 现有项目链接旁边。
  - 页面内容：列表；编辑框；变量清单，点击插入；预览（选 worktree Issue，或用示例值）；保存；带确认的恢复默认。
- **Storybook**：`storybook/fake-server/` 加 worktree、合并、提示词的调用和数据。下面每种状态在对应故事里各有一个 story 和断言：

| 组件 | 要覆盖的状态 |
|---|---|
| `WorktreeCard` | active（领先/有改动/会冲突/已合并）、missing、recycling、recycled（分支删了/保留，有/没有 `preservedPath`）、recycle_failed（dirty/离线）、设备离线 |
| `WorktreeBadge` | 各种标记 |
| `MergeDialog` | 正常、会话忙、`issue_busy` |
| `PromptsPage` | 默认、已修改、未知变量、预览 |
| 会话 Tab | 出现「合并」 |
| 结束确认 | `worktree_unmerged` |

#### 文档

- `kb/docs/server-api.md`：Issue 的 `worktree` 字段、Session 的 `phase` 字段、合并、worktree 的几个接口、提示词接口、新错误码，以及结束请求里新增的字段。
- `kb/docs/dispatcher-protocol.md`：v8。
- `kb/docs/worktrunk.md`：开头写明 Vibench 不依赖 wt，它建的是标准 git worktree，终端里可以用 wt 接手；文档留作终端使用和以后初始化阶段的参考。同步改 AGENTS.md 里它那条索引的说明。
- `AGENTS.md`：「用户写的内容原样发送」那条加上两项：合并提示词（用户配置的模板加 Server 填的变量，`origin: merge`）；worktree 会话的系统说明（和子设备说明一样，不作为用户消息发送）。
- `kb/known-issues.md`：删掉 KI-16.1。
- 如果加了联调场景，同步 `kb/docs/e2e-scenarios.md`。

### 实施步骤

- [x] 0. **先实测两件事。**（`kb/notes/2026-10-22-worktree-spike.md`：都能恢复；对计划的修正记在协调记录的「决定」里）
  - 在临时仓库里建 worktree，让 claude 在里面跑一个回合；删掉目录，在原路径重建；用 `--resume` 恢复，确认上下文还在。Codex 用 `thread/resume` 做同样的事。不行就停下来找用户，因为 PRD 的「重新打开」依赖它。
  - 用默认合并提示词里的 git 命令手动走一遍，确认得到 PRD 要的历史：每个提交都保留，再加一个合并提交；项目目录有不重叠的未提交改动时，它们原样保留。
- [x] 1. **协议 v8。**（P，`3d8e3bc`） 按「协议」一节写 fixtures、测试、zod 定义，然后 `pnpm gen:schema`。`packages/protocol` 单独提交，说明里写明原因。
- [x] 2. **Dispatcher。**（P，`2b648a2`；与本节不同处见协调记录「决定」） 改写 `worktree.*`，在临时仓库里用真实的 git 测试。
- [x] 3. **HTTP 契约。**（H，`3e87a5d`） `packages/http` 加类型并单独提交。
- [x] 4. **Server 数据层。**（H，`20c88c4`；与本节不同处见协调记录「决定」） 迁移（先对拷贝生成，对 `dev.sqlite` 的拷贝演练），schema、views、queries 输出 `worktree` 和 `phase`。
- [x] 5. **启动链路。**（S1，`f0ad8fd`、`8da515d`） `WorktreeService` 的创建、系统说明和观测，`startSelectedIssue`、`executeSelected` 和创建草稿时的校验，回合结束时的观测。先写行为测试。
- [x] 6. **合并。**（S2，`dcddadb`） `PromptService`，`prepareAppend` 抽取（执行 plan 的测试照旧通过），`mergeIssue`，`phase`、`origin`、`ACTIONS` 的改动。
- [x] 7. **结束与重建。**（S3，`544d95f`） `checkUnmerged`、`queueRecycle`（含 `tmp/` 复制）、`queueRebuild`、`requireUsable`，以及对应的接口。
- [x] 8. **Web 基础改动。**（W1，`2ea558f`） 阶段名的通用化、去掉"还不会创建"、设备选择的限制。
- [x] 9. **Web 的 worktree 部分。**（W2，`002215b`） `WorktreeCard`、`WorktreeBadge`、`MergeDialog`、结束时的提醒，以及 FakeServer 和故事。
- [x] 10. **提示词页**（W3，`a6792fe`），以及它的故事。
- [x] 11. **文档**，见上一节。（各任务随代码提交；根 `AGENTS.md`、`kb/known-issues.md` 由 coordinator 更新）
- [x] 12. **实机验收。**（V `dc04a68`、复验 `8d97f78`；合并前走查 Q `9e1258d`。结果见 `私有归档·2026-10-23-worktree-issues.md`） 按 `kb/docs/acceptance.md` 用 `pnpm stack` 走一遍下面的人工项，截图归档到 `tmp/<date>-worktree-issues/`。

### 测试与验证

| PRD 验收 | 测试 |
|---|---|
| 1 | Server 行为测试（fake dispatcher）：worktree Issue 启动时先发 `worktree.create { mode: 'new', branch: 'vibench/<id>' }`，`session.start` 的 `cwd` 是返回的 path，表里记下 target。Dispatcher 测试：在 `worktree_root` 下建目录，项目目录 `git status` 干净。实机：claude 改文件后项目目录无变化 |
| 2 | Server：两个 Issue 各自的 `cwd` 不同。实机同时跑两个 |
| 3 | Server：plan mode 的 worktree Issue 执行 plan 后，执行会话的 `cwd` 等于规划会话的 `cwd`、`systemAppend` 是 worktree 说明，并且没有第二次 `worktree.create` |
| 4 | Server：worktree Issue 的 `session.start` 带 `composeWorktreeAppend` 的说明，主分支 Issue 不带。实机：一个需要 `.env` 才能跑的任务，Agent 会从项目目录复制 |
| 5 | Dispatcher：detached HEAD 报 `worktree_no_target`，分支已存在报 `worktree_branch_exists`，路径占用报 `worktree_path_exists`。Server：这些错误作为 `startError` 返回，Issue 状态不变，没有建会话 |
| 6 | Dispatcher：`worktree.status` 的 ahead、behind、dirty、wouldConflict、integrated 各造一种仓库状态来测。Server：回合结束后发 `worktree.status` 并推送 `issue.updated`；refresh 接口。Story：`WorktreeCard` 各种状态 |
| 7 | Story：`IssueCard` 和 `BoardCard` 的 `WorktreeBadge` |
| 8 | Server：子设备 + worktree 的草稿创建返回 400；执行 plan 指定子设备返回 409。Story：`DeviceSelector` 置灰 |
| 9 | Server：合并时停掉旧进程，新会话 `phase = 'merge'`，第一条消息等于 preview 的文本且 `origin = 'merge'`，`session_started` 活动的 phase 为 merge。Story：`MergeDialog`、会话 Tab |
| 10 | 实机（步骤 0 的命令加真实 claude）：目标分支上有合并提交，任务分支的提交都还在；卡片显示已合并；Issue 状态仍是 running |
| 11 | 实机：在目标分支上造一个冲突，合并时 Agent 提问，在手机上回答 |
| 12 | Server：合并会话成为当前会话，消息发给它；旧会话 superseded。实机：再提交一次后卡片显示领先 |
| 13 | Server：有领先提交时 accept 返回 409 `worktree_unmerged`；带确认后 done，并发 `worktree.remove { deleteMergedBranch: true }`，Dispatcher 没删分支，表里 `branchDeleted = false`。Story：结束确认 |
| 14 | Dispatcher：已并入的分支在 remove 后被删除 |
| 15 | Dispatcher：有改动时 remove 报 `worktree_dirty`，`tmp/` 没有被复制，`force` 能删。Server：失败写 `problem.action = 'recycle'`，`state = recycle_failed`，强制回收接口可用 |
| 16 | Dispatcher：worktree 里有 `tmp/a.png` 和 `node_modules/` 时，remove 后 `preserveTmpTo` 下有 `a.png`，没有 `node_modules`；项目目录其余文件不变；返回的 `preserved` 等于目标路径；没有 `tmp/` 时为 null。Server：`preservedPath` 写入并出现在 Issue 视图里 |
| 17 | Server：reopen 后发 `worktree.create { mode: 'restore', path }`，`recycledAt` 清空；回收后、重建前 resume 返回 409 `worktree_missing`。Dispatcher：目录被手动删除后 restore 能在原路径重建（先 prune）。实机：步骤 0 那条恢复链路 |
| 18 | Server：观测到 `exists: false` 时 `state = missing`，rebuild 接口可用。实机：在终端里删目录后刷新 |
| 19 | Server：prompts 的保存、未知变量的拒绝、恢复默认、合并时用新内容、旧会话的 prompt 不变。Story：`PromptsPage` |
| 20 | 现有测试全部通过（`pnpm test`、`pnpm typecheck`）；执行 plan、子设备交付的测试不改断言 |

### 风险与待定

- **恢复依赖原路径**：PRD 的「重新打开」依赖 claude 和 codex 在删除、重建同一路径后还能恢复会话，没有实测过，所以放在步骤 0。若 Codex 不行，Codex 的 worktree Issue 重新打开后只能重试。这是改变用户可见行为的情况，要先问用户。
- **环境准备靠 Agent**：每个 worktree Issue 都要 Agent 自己复制 `.env`、安装依赖。这比 hook 慢、更费 token，也可能这次做了、下次漏了；大仓库没有 reflink 复制，冷启动会慢。这是有意的取舍，由以后的初始化阶段解决（`kb/todo.md`）。
- **回收只保留 `tmp/`**：Agent 在 worktree 里改过的被忽略文件，比如本地数据库、调过的 `.env`，回收时会丢失。只有 `tmp/` 是固定保留的，以后由初始化阶段的配置扩展。
- **合并依赖项目目录在目标分支上**：用户在项目目录里切到了别的分支时，合并 Agent 会停下来问人。系统本身不检查，也不切换分支。
- **合并时项目目录有改动**：项目目录里有未提交的改动、并且和要合并的文件重叠时，`git merge` 会拒绝。这时靠提示词让 Agent 停下来问人，系统本身不拦。项目目录里**已暂存**的改动即使不重叠也会让合并失败（实测见 `kb/notes/2026-10-22-worktree-spike.md`），处理方式相同。
- **Agent 跑到 worktree 外面**：系统说明要求不要修改项目目录，但仓库说明里写的绝对路径仍可能把 Agent 引过去。实机验收时要留意。
- **`integrated` 只认祖先关系**：只有任务分支的 head 是目标分支的祖先才算已并入。用户在终端里 squash 合并的情况认不出来，卡片仍显示领先，回收时也不会删分支。这偏向保守，可以接受。
- **会话记录的保留期**：Claude Code 按 `cleanupPeriodDays` 删除旧的会话记录（本机 60 天）。超过期限再重新打开的 Issue，即使 worktree 重建成功也恢复不了会话，只能重试。这不是 worktree 带来的新问题，本期不处理。
