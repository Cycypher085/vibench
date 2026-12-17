---
created: 2026-11-17
tags:
  - web
  - server
  - workflow
  - acceptance
---

# 区分「验收通过」和「完成」：只有 In Review 才有验收

## PRD

### 背景

live vibench #80 只跑了一条 design 会话，设计产物出来了，用户读完准备再开新会话去执行。这时 Issue 头部一直露着「验收通过」，待你处理卡片上也有一个。可这个 Issue 根本没做完，不存在「验收通过」这回事。

原因是：会话停下来但没交验收结论时（回合结束），界面也把「验收通过」当成下一步给出来。design 会话、没开 plan mode 的规划会话、报「没做完」的做事会话、后台任务超时被停止的会话，停下来都是这样。开 plan mode 的规划会话停在「plan 审阅」，「验收通过」收在「⋯」里，所以没这个问题。

另外，「结束 Issue，记为已完成」这件事不管 Issue 有没有被验收过，都叫「验收通过」，动态里也记成「验收通过」。人想强行结束一个不需要验收的 Issue（只要设计稿、只做调研），只能点一个语义不对的按钮。

### 目标

- 「验收通过」只在 Issue 处于 In Review（Agent 给出了验收结论，等你确认）时出现，意思固定为「我确认这份验收结论」。
- 其他时候把 Issue 结束为完成，叫「完成」。只有开发声称做完了（开发完成，等你看）才把它露在头部；Agent 只是停下来时，它收在「⋯」里。
- 动态记录也分开：确认验收结论的记「验收通过」，直接结束的记「完成」。

### 进入 In Review 的条件（不变，写在这里便于理解）

只有一次回报带了验收结论、结论是「通过」或「待你确认」时，Issue 才进入 In Review。结论有两个来源：做事会话自我验收（这一回合对照目标检查过并留了证据），或者开发做完后自动开的独立验收会话。「开发完成，等你看」不进 In Review：开发说做完了，但没人验收过，也不会再自动验收（关了验收，或这一轮已经验收过）。

### 功能与交互

**Issue 头部（Workbench 的 Issue 栏）**

| Issue 在等什么 | 露出来的 | 「⋯」里 |
|---|---|---|
| In Review：验收通过了等你确认、待你确认 | 验收通过 | 取消 Issue、搁置 |
| 开发完成，等你看 | 完成 | 取消 Issue、搁置 |
| To Merge 里已合并、还有项目要你确认 | 完成（不变） | 取消 Issue、搁置 |
| 回合结束、后台任务超时被停止，以及其他进行中的情况 | — | 完成、取消 Issue；有等你的事时还有搁置 |
| 草稿 | 编辑、启动（不变） | 标记为完成（不变）等 |
| worktree 目录不见了 | —（不变） | 不给完成（不变） |

- 进行中的「完成」，在「⋯」里的说明写「不经验收，直接结束 Issue」；worktree Issue 还有待合并的工作时写「不经验收，进入 To Merge 等待合并」。In Review 的「验收通过」说明不变（「验收通过，结束 Issue」/「验收通过，进入 To Merge 等待合并」）。To Merge 里的「完成」仍是「不经合并，直接结束 Issue」。
- 点「完成」后、请求还在路上时，旁边写「完成中…」；「验收通过」仍写「验收中…」。
- 确认弹层（Agent 正在工作要先打断时，或 worktree 还有没合并的工作时）的标题和按钮跟着叫法走：In Review 是「这个 Issue 验收通过了？」/「验收通过」，进行中是「完成这个 Issue？」/「完成」，打断时按钮是「打断并完成」。

**待你处理卡片**

- 回合结束、后台任务超时被停止：只有「回复」，不再有「验收通过」。
- 开发完成，等你看：按钮是「完成」（原来是「验收通过」）。
- 验收通过了等你确认、待你确认：仍是「验收通过」。
- 首页待你处理那一行不变：本来就只有「验收通过了，等你确认」才给「验收通过」。

**已结束的 Issue**

- 头部那一行写「今天 10:20 完成」（原来写「验收通过」），取消的不变。
- 状态说明里 done 写「已完成」，不再写「你验收通过」。
- 已结束列表的提示写「完成和取消的 Issue 在这里留 14 天」。

**动态**

| 什么时候 | 动态写 |
|---|---|
| In Review 时点「验收通过」，直接结束 | 验收通过 |
| In Review 时点「验收通过」，进 To Merge | 验收通过，进入 To Merge 等待合并 |
| 其他时候点「完成」或「标记为完成」，直接结束 | 完成 |
| 其他时候点「完成」，进 To Merge | 完成，进入 To Merge 等待合并 |
| 合并成功，系统自动结束 | 合并成功（不变） |

以前的动态照原样显示「验收通过」，不补造。

**其他文字**

- worktree 合并那一行的「验收通过后自动合并」改成「进 To Merge 后自动合并」，因为「完成」也会进 To Merge。
- 说明里指「用户结束 Issue」的「验收通过」跟着改，比如「验收通过后要合并」改成「结束前要合并」。指 Agent 验收结论的不改：结论标签「验收通过」，以及「前面的 Issue 结束、验收通过或释放后」这类排队说明（那里是 Agent 验收通过放开主分支）。

### 不做的事

- 不改 Issue 的状态和类别：「开发完成，等你看」不进 In Review。
- 不改 Reporter 的提示词和回报字段，不改 Server 判定等待原因的规则。
- 不做 design 会话后的「按设计执行」入口，也不给 design 单独设等待原因。
- 不迁移旧动态。

### 验收标准

1. 一个 design 会话停下来（回合结束）的 Issue：头部和待你处理都没有「验收通过」，「⋯」里有「完成」，说明写「不经验收，直接结束 Issue」。
2. 后台任务超时被停止的 Issue：待你处理只有「回复」，头部不露结束按钮。
3. 开发完成、等你看的 Issue：头部露出「完成」，待你处理的按钮也是「完成」。
4. In Review 的 Issue：头部和待你处理都是「验收通过」，点了动态记「验收通过」。
5. 回合结束时从「⋯」点「完成」：Issue 结束，动态记「完成」，头部写「… 完成」。
6. worktree Issue 有待合并的工作时点「完成」：进 To Merge，动态写「完成，进入 To Merge 等待合并」。
7. 草稿「标记为完成」：动态记「完成」。
8. 以前的「验收通过」动态显示不变。

## Tech Design

### 现状

**等待原因 → 操作**：`apps/web/src/lib/attention.ts` 的 `attentionTasks` 给每个原因列出操作。带 `accept` 的有 `development_done`、`acceptance_needs_user`、`acceptance_passed`、`merge_needs_user`、`turn_end`、`background_stopped`。

**头部**：`apps/web/src/lib/issue-header.ts` 的 `headerActions`。`accept` 在 `workflowOptions` 里可用，并且当前原因的操作里有 `accept`，就把它露出来，否则放进「⋯」。

**叫法**：
- `apps/web/src/lib/workflow-state.ts` 的 `acceptLabel`：草稿「标记为完成」，To Merge「完成」，其余「验收通过」。
- 同一文件的 `doneDescription`（「⋯」和状态菜单 Done 的说明）和 `confirmWords`（确认弹层）。
- `apps/web/src/features/workbench/IssueColumn.tsx` 的 `acceptPending`（「完成中…」/「验收中…」）、`MENU.accept`，以及已结束那一行（`case 'ended'` 写死「验收通过」）。

**待你处理卡片**：`apps/web/src/features/workbench/PendingAction.tsx` 里，`turn_end`、`development_done` 和 `background_stopped` 都用 `TurnEndTask`，固定带一个「验收通过」。`acceptance_*` 用 `VerdictTask`，带「验收通过」。`merge_needs_user` 带「完成」。

**结束 Issue（Server）**：`apps/server/src/domain/sessions/service.ts` 的 `endIssue` 分三种情况：
- 草稿：直接 `finishIssueEnd`。
- worktree 有待合并的工作：`enterToMerge`，记 `accepted { stage: 'to_merge' }`。
- 其余：`finishIssueEnd`，记 `accepted {}`；`via: 'merge'` 时记 `{ stage: 'merged' }`。

两个函数都在 `apps/server/src/domain/sessions/lifecycle.ts`。In Review 就是 `status === 'pending_acceptance'`（`reports.ts` 在应用 pass / needs_user 结论时写入）。

**动态的类型和显示**：类型在 `packages/http/src/activities.ts`（`accepted: { stage?: 'to_merge' | 'merged' }`）。Web 的标题在 `apps/web/src/lib/activities.ts`，`accepted` 写「验收通过」，`stage === 'merged'` 写「合并成功」。`stage` 的显示在 `knownContent` 和动态组件里，executor 用 grep `stage` 找到实际渲染「进入 To Merge 等待合并」的地方。

**接口契约**：`apps/server/src/http/api-contract.ts` 的 `API_TO_MERGE.acceptedStage`。`packages/connection/src/version.ts` 里 `API_VERSION = 55`。

### 方案

用 Issue 结束那一刻的状态区分两种叫法：`pending_acceptance` 是「验收通过」，其余是「完成」。Web 按这条规则显示按钮，Server 按同一条规则写动态。等待原因的操作表里，`turn_end` 和 `background_stopped` 去掉 `accept`，于是它们只能从「⋯」里结束。

关键决策：

- **动态用 `accepted` 加字段，不新增动态类型**。`accepted` 的 data 加 `direct?: true`，表示结束时没有验收结论。新增一种 `completed` 类型的话，要改活动类型的枚举、Web 标题表、筛选和各处 `kind === 'accepted'` 的判断，改动面大，对旧数据也没有好处。没有 `direct` 的照旧显示「验收通过」，旧数据不补造。
- **由 Server 判断，不由 Web 传参**。`endIssue` 在开头读到的 `issue.status` 就是判断依据，Web 的请求体不变。这样手机、桌面和 CLI 的结束路径得到同一个结果。
- **`acceptLabel` 按状态判断，不按等待原因**。`pending_acceptance` 叫「验收通过」，草稿叫「标记为完成」，其余叫「完成」。To Merge 本来就叫「完成」，自然包含在「其余」里。被否决的做法是按等待原因判断：原因被清掉以后（比如用户刚发了消息）叫法会跟着跳。
- **露不露出来仍由等待原因决定**，`headerActions` 的逻辑不动，只改 `attentionTasks` 的数据。

### 数据变动

- 不改数据库，不迁移。
- `packages/http/src/activities.ts`：`accepted: { stage?: 'to_merge' | 'merged'; direct?: true }`。改动单独提交，提交说明写原因（AGENTS.md「各模块只改自己的目录」）。
- `API_VERSION` 55 → 56。`api-contract.ts` 记下 `accepted.direct`，比如在 To Merge 契约旁加一个 `API_ACCEPT_DIRECT`，或扩到合适的已有常量里，按文件里现有的写法来。之后在根目录运行 `pnpm api:contract --record --base HEAD`。

### 逻辑变动

**Server**
- `lifecycle.ts`：`finishIssueEnd` 和 `enterToMerge` 各加一个参数（`direct: boolean`），写进 `accepted` 的 data。`via === 'merge'`（stage merged）时不带 `direct`。取消不受影响。
- `service.ts` 的 `endIssue`：`outcome === 'done'` 时用开头读到的 `issue.status !== 'pending_acceptance'` 算出 `direct`，传给两条路径。草稿也是 `direct`。
- 合并结算（`service.ts` 第 2168 行附近，`endIssue(..., { via: 'merge' })`）结束时 Issue 在 `pending_merge`，按状态会被算成 `direct`；`via === 'merge'` 时一律不带 `direct`，记 `{ stage: 'merged' }`。

**Web**
- `lib/attention.ts`：`turn_end` 的操作改成 `['reply']`，`background_stopped` 改成 `['reply']`（`attention.test.ts` 若有对应断言就同步改）。`merge_needs_user` 的注释照旧。
- `lib/workflow-state.ts`：
  - `acceptLabel` 按上面的规则改，签名加 `status` 的判断。
  - `doneDescription` 按 PRD 分四种：草稿、To Merge、`pending_acceptance`（worktree / 主工作区）、其余（worktree / 主工作区）。
  - `confirmWords` 的 accept 标题：`pending_acceptance` 用「这个 Issue 验收通过了？」，其余进行中用「完成这个 Issue？」，草稿和 To Merge 不变；`toMerge` 描述里的「会先打断再验收通过」改用 `acceptLabel`。
  - `TO_MERGE_NOTE` 的开头改成中性的「进入 To Merge」。
- `features/workbench/IssueColumn.tsx`：
  - `acceptPending`：`pending_acceptance` 写「验收中…」，其余写「完成中…」，可以挪进 `workflow-state.ts` 和 `acceptLabel` 放在一起。
  - `MENU.accept` 的 title 和 gist 实际上都被 `acceptLabel` 和 `option.description` 盖掉了，改成中性的或删掉没用的字段。
  - 已结束那一行 done 写「完成」。
- `features/workbench/PendingAction.tsx`：`TurnEndTask` 只在 `attention.reason === 'development_done'` 时带结束按钮，叫法用 `acceptLabel` 和 `acceptPending`。`background_stopped` 那段说明里没有提按钮，不用改。
- `lib/activities.ts`：`accepted` 带 `direct` 时，标题（`titles`）写「完成」，句子（`operations`，原来是「验收通过了 Issue」）写「完成了 Issue」，`to_merge` 的内容（`acceptedStages`）写「完成，进入 To Merge 等待合并」。`ActivityContent` 的 operation 分支要带上 `direct`（`knownContent` 第 281 行附近）。
- `lib/labels.ts`：done 的状态说明改成「已完成。会话进程已结束，会话记录照常可以读；可以重新打开。」。
- `features/workbench/workbench-context.ts`：已结束标签的提示改成「完成和取消的 Issue 在这里留 14 天。」。
- 文字：`FollowUpList.tsx` 的「验收通过后自动合并」改成「进 To Merge 后自动合并」，同一处的说明一起改。`SwitchToWorktreeDialog.tsx`、`lib/main-branch.ts` 的 `SWITCH_EXECUTION_NOTE` 里的「验收通过后要合并」改成「结束前要合并」。指 Agent 验收结论的保留（见 PRD「其他文字」）。改之前 `grep -rn 验收通过 apps/web/src` 逐条判断。
- Storybook 的 FakeServer（`apps/web/src/storybook/fake-server/stage.ts` 等）里结束 Issue 记动态的地方，照 Server 的规则带上 `direct`。

**文档**（同一个提交）
- `kb/docs/glossary.md`：「验收」那一行加「完成」的定义；动态 `accepted` 那一行写 `direct`；「自动合并」那一行的名字；需要的话加一行「完成」。
- `kb/docs/web/workbench.md`：头部表格、`TurnEndTask` 的按钮描述（第 73 行附近「按钮和回合结束一样是回复、验收通过」）、结束 Issue 叫法那一条。
- `kb/docs/server-api.md`：第 1091、1095、1141 行附近的 accepted 说明加 `direct`。
- `kb/docs/acceptance-steps.md`：写着回合结束、后台任务超时卡片按钮是「回复」「验收通过」的步骤（第 552 行附近等），grep 一遍。

### 实施步骤

- [x] Server 先写测试：在 `apps/server/test/issue-lifecycle.test.ts` 里覆盖四种结束（In Review 直接结束、In Review 进 To Merge、running 直接结束、running 进 To Merge），外加草稿和合并成功，断言 `accepted` 的 data。再改 `lifecycle.ts` 和 `service.ts`，让测试通过。
- [x] `packages/http` 加 `direct`，单独提交。
- [x] `API_VERSION` 加一，更新 `api-contract.ts`，运行 `pnpm api:contract --record --base HEAD`。
- [x] Web 先写测试：`apps/web/test/issue-header.test.ts`（turn_end、background_stopped 不露出，development_done 露出、叫法「完成」，pending_acceptance 叫「验收通过」）、`workflow-state.test.ts`（`acceptLabel`、`doneDescription`、`confirmWords`）、`activities.test.ts`（`direct` 的标题和 to_merge 文字，旧数据仍是「验收通过」）。再改实现。
- [x] 改 `PendingAction.tsx`、`IssueColumn.tsx` 和各处文字，以及 FakeServer。
- [x] 核心页面的故事：`IssuePage.stories.tsx` 里回合结束 / design 停下的故事断言没有「验收通过」，「⋯」里有「完成」；开发完成的故事断言按钮叫「完成」。已有的「没有验收通过」断言（第 377–384 行附近、HomePage 第 57–63 行附近）检查语义是否仍成立。
- [x] 改文档。
- [x] 收尾：在根目录跑 `pnpm test --changed` 和 `pnpm typecheck`；改了故事，再跑 `pnpm test:stories`。
- [x] 在故事里截图看一眼：回合结束、开发完成、In Review 三种头部和待你处理卡片，以及「⋯」菜单展开的样子。截图放 `tmp/2026-11-17-accept-vs-complete/screenshots/`。

**实施记录（2026-11-17）**：与上面的做法不同的几处——
- In Review 定义为 `pending_acceptance` 且不在 To Merge（Server 的 `direct` 和 Web 的 `acceptLabel` 同一条）：合并会话交结论时 Issue 会短暂处于 `pending_acceptance` 并带着 `toMergeAt`，那时界面按 To Merge 叫「完成」，Server 也记 `direct`。
- worktree 的四种结束和合并成功的断言写在 `apps/server/test/to-merge.test.ts`（worktree 的准备在那里），主工作区和草稿在 `issue-lifecycle.test.ts`。
- `enterToMerge` 的 `ready` 不再有默认值，和 `direct` 一样必传；`finishIssueEnd` 的 `via` 和 `direct` 合成一个选项对象。
- 「等你合并」卡片原来写「你在 … 验收通过了」，改成「你在 … 让 Issue 进入了 To Merge」；`labels.ts` 的 pending_merge 说明同理。
- 文档另改了 `kb/docs/web/devices-and-worktrees.md`、`kb/docs/web/notifications.md` 里描述这些界面文字的句子。
- `packages/http/test/to-merge.test.ts` 钉着 `accepted` 的类型，另一个提交跟上。

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 1 回合结束不露出，「⋯」里有完成 | `issue-header.test.ts`，IssuePage 故事，截图 |
| 2 后台超时只有回复 | `issue-header.test.ts`，看 `PendingAction` 的分支 |
| 3 开发完成露出「完成」 | `issue-header.test.ts` + `workflow-state.test.ts`，故事 |
| 4 In Review 叫验收通过、动态记验收通过 | `workflow-state.test.ts`，Server 测试 |
| 5 回合结束点完成：结束、动态「完成」、头部「完成」 | Server 测试 + `activities.test.ts` |
| 6 worktree 完成进 To Merge 的动态文字 | Server 测试 + `activities.test.ts` |
| 7 草稿标记为完成记「完成」 | Server 测试 |
| 8 旧动态不变 | `activities.test.ts`：没有 `direct` 的 `accepted` |

这次没改会话逻辑、Dispatcher 和协议，所以不按 `acceptance-steps.md` 对着真实的 claude 走查。界面改动只在故事里截图看。上线后，用户打开 live 的 vibench #80（design 停下，回合结束）确认头部不再有「验收通过」、「⋯」里有「完成」。

2026-11-19 用户在 live 上核对通过。#80 在上线前已经合并结束，改看 桌面 App 项目 #4（进行中，design 会话回合结束）：头部和待你处理都没有「确认通过」，「⋯」里第一项是「完成」；In Review 的 vibench #88 头部仍是「确认通过」。

### 风险与待定

- `endIssue` 开头读 `issue.status` 之后，在停会话之前还要等一段（查 git、停进程）。这期间用户可能发了消息，状态从 `pending_acceptance` 变回 `running`。用开头读到的值，按用户点按钮时看到的叫法记动态，和他看到的一致。
- Storybook 的 FakeServer 如果没有复刻动态的 data，就不用改，但要确认故事里的动态列表不会因为缺字段报错。
- 「⋯」的 `MENU.accept` 字段如果在别处（比如测试）被引用，删字段前先 grep。
