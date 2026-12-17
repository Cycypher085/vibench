---
created: 2026-11-14
updated: 2026-11-17
tags:
  - server
  - web
  - dispatcher
  - protocol
  - worktree
---

# worktree 的 Rebase、快进与「落后 master」提示（Issue #77）

> 实施时 master 已经到了协议 v18、API 53，所以本 plan 里的「协议 v18 / API 45」实际落成**协议 v19、API 54**。`worktree.fast_forward` 的结果多了 `commits`（前进了几个提交），活动和 Web 的提示要用。

## Context

worktree Issue 的任务分支建得早，master 之后又进了很多提交。到合并时冲突多、合并会话的工作量大。用户要两件事：

1. worktree 卡片上「合并」旁边加一个 Rebase 按钮，开一条 rebase 会话，让 worktree 基于 master rebase 之后再继续开发。
2. 打开这类 Issue 时查一次 git。落后 master 较多时，在顶部醒目地写出落后几个提交，建议在执行 plan 或写代码之前先 rebase。

现状：

- Dispatcher 每次查 git（`worktree.status`）都已经算出 `behind`，对比的是本地 master，不 fetch。Web 只在「领先 N · 落后 M」里顺带显示，分支没有自己的提交时不显示。
- 打开页面不会查 git。
- 合并会话由通用的「追加会话」流程（`prepareAppend`）搭成，rebase 会话可以照搬。rebase 只动 worktree、不碰项目目录，所以**不占主分支、不排队**。

**已和用户定下的决定：**

- 顶部提示的阈值：落后 ≥ 10 个提交，写成常量。卡片上只要落后就显示「落后 N」。
- rebase 会话的默认 Agent、Model、Effort 沿用合并的取值顺序：`followUpSelection(..., 'merge')`，即 Issue 的合并配置 → 账号的合并默认 → 执行配置。不加新的设置项和表字段。
- 无 Agent 快进一起做。任务分支没有自己的提交、也没有未提交改动时（典型的是规划完、执行 plan 之前），由 Dispatcher 直接把分支快进到 master。不开会话，也不打断正在等 plan 审阅的规划会话。代价是升协议版本。

**顺带要修的坑：`baseCommit` 会失真。**

- Web 靠它区分「已合并」和「还没有提交」（`apps/web/src/lib/worktree.ts` 的 `merged`、`untouched`）。
- Code Review 提示词用它作改动范围。
- 快进或 rebase 之后，没提交的分支会被显示成「已合并」。有提交的分支，Review 的范围会把 master 的新提交也算进来。

## 设计总览

| 情况 | 按钮 | 做什么 |
|---|---|---|
| `ahead === 0 && dirty === 0 && behind > 0` | 「快进到 <target>」 | `POST /api/issues/:id/worktree/fast-forward`，经 Dispatcher 的新命令 `worktree.fast_forward` 做 `merge --ff-only`；`baseCommit` 换成新的 head |
| 其余 `behind > 0` | 「Rebase」 | 打开 RebaseDialog（预览提示词，选 Agent），`POST /api/issues/:id/rebase` 追加一条 rebase 会话（name、source 都是 `rebase`，origin 是 `rebase`） |
| 快进被拒（`worktree_not_fast_forward`、`worktree_dirty`：观测过旧） | — | Web 改为打开 RebaseDialog |

- **维护 `baseCommit`**：观测结果新增 `mergeBase`，Server 查看后按两条规则维护：
  - **规则 G**：`ahead > 0 && behind === 0 && mergeBase && mergeBase !== baseCommit` → `baseCommit = mergeBase`（被 rebase 过）。
  - **规则 R**：`ahead === 0 && behind === 0`，上一次观测 `head === baseCommit`，这次 head 变了 → `baseCommit = head`（没提交的分支被别处快进）。
  - 已知的简化：两次查看之间在终端里提交、又快进合并进 master 这种窗口不处理。
- **打开时查看**：Issue 栏挂载时，worktree 是 `active`、主设备在线、上次查看超过 60 秒，就静默调一次现有的 refresh。Server 的查看在只有 `checkedAt` 变了时不推进 Issue 的 `updatedAt`，避免按更新时间排序的列表因为打开 Issue 而跳动。
- **To Merge**：Web 在 To Merge 里不给 Rebase 和快进，因为合并会先 rebase。Server 不额外拦：开 rebase 会话会照现有规则清掉 `toMergeAt`，和返工一样，写进文档。

## 实施步骤（先写测试，再实现）

A. 协议（v19，单独提交）：`worktree.fast_forward { repoPath, path, branch, target }` → `{ before, head, commits }`；观测加 `mergeBase`；错误码 `not_fast_forward`。

B. Dispatcher：`worktreeStatus` 算 `mergeBase`；`worktreeFastForward` 依次检查目录（`path_not_found`）、是不是这个分支的 worktree（`path_occupied`）、改动（`worktree_dirty`）、祖先关系（`not_fast_forward`），再 `git merge --ff-only`。真实 git 的临时仓库测试。

C. HTTP 类型（单独提交）与提示词：`SessionSource`、`MessageOrigin`、`PromptKey` 加 `rebase`；`RebasePreview`、`RebaseIssueInput`；活动 `worktree_fast_forwarded { target, from, to, commits }`。`@vibench/prompts` 新增 `defaults/rebase.ts`、`sessions/rebase.ts`、`CATALOG.rebase`。

D. Server：`rebaseInput`、`PromptService.rebase`、`SessionService.rebaseIssue`（照 `mergeSelected`，去掉占用检查和排队，`actions: ['append']`）、`fastForwardWorktree`（`unsettled` 判断忙碌）、`WorktreeService.fastForward`、`followedBase`、只写 worktree 行的 `writeWorktree`。路由 `GET /rebase/preview`、`POST /rebase`、`POST /worktree/fast-forward`。

E. Web：`worktreeActions` 加 `rebase`，`canFastForward`、`rebaseLabel`、`rebaseBlock`、`behindNotice`（阈值 10）；`RebaseDialog`、`RebaseButton`；Issue 栏顶部提示、打开时查看；执行 plan 弹层的提示；文字、提示词页、API client、Storybook 故事。

F. 文档随代码提交。

## 验证

- 开发中只跑相关测试；收尾在根目录 `pnpm test --changed`、`pnpm typecheck`；`pnpm test:stories`（`STORIES=IssuePage`）并截图。
- 真实 claude 的走查写进 `kb/docs/acceptance-steps.md`「worktree rebase 与快进」，用 `pnpm stack`。

## 风险

- 规划会话被打断后 plan 能不能执行：Server 测试确认能（执行会话接在规划会话之后，先停掉 rebase 会话）。
- `actions: ['append']`：`domain/attention.ts` 里每个带 `merge` 的行都带 `append`，效果相同。
- 不推进 `updatedAt`：没有别处依赖查看推进它；启动预检里核对 `updatedAt` 的地方因此更少被查看打断。
- 升协议：发布到 live 时 Dispatcher 要一起升级（Orbit 也是），按部署文档处理。
