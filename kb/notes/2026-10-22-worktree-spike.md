---
created: 2026-10-22
tags:
  - worktree
  - risk-spike
  - claude
  - codex
  - git
---

# worktree Issue 任务 R：实测

写给 coordinator 及 P、S1–S3、W2、V：主计划步骤 0 的两件事实测下来怎么样，哪些地方要改主计划。

**结论：恢复没有失败。Claude 和 Codex 在 worktree 删除、原路径重建后都能恢复会话，并且记得删除之前的上下文。默认合并提示词里的 git 命令得到了 PRD 要的历史。另外有 6 处需要改主计划或交给后面的任务，见最后一节，其中最要紧的两处：`merge-tree` 遇到不存在的引用时同样退出 1，会被误判成"会冲突"；项目目录里已暂存的改动即使和任务分支不重叠，也会挡住合并。**

依据：[协调记录](../plans/2026-10-22-worktree-issues-coordination.md)「R」一节、[主计划](../plans/2026-10-22-worktree-issues.md)步骤 0 和「风险与待定」。本次只新增这篇笔记，不改代码和其他文档。脚本和原始输出都在 `tmp/2026-10-22-worktree-issues/r/`，下文的证据路径都相对于这个目录。

## 环境与做法

| 项 | 值 |
|---|---|
| git | 2.54.0 (Apple Git-157) |
| Claude Code / Agent SDK | 2.1.300 / `@anthropic-ai/claude-agent-sdk` 0.3.283，模型 `claude-sonnet-5` |
| Codex | codex-cli 0.163.0，模型 `gpt-6.1-sol`、effort `low`（inspect 返回的默认模型） |

- 临时仓库都建在 `$TMPDIR/vibench-wt-spike-*/` 下（取 realpath，即 `/private/var/folders/...`），不在 vibench checkout 里，也不碰 `~/.vibench/worktrees`。worktree 路径模仿 Dispatcher 的规则：`<根>/worktrees/repo/<分支名里的 / 换成 ->`。
- 每次启动 claude 之前都检查 `~/.halt.claude`，只有 ENOENT 才继续。代理变量取 `apps/dispatcher/src/agents/claude/proxy.ts` 的 `claudeEnvironment('http://127.0.0.1:7897')`：HTTP(S)_PROXY 及小写设为代理，NO_PROXY、ALL_PROXY 及小写清空；CLI 另外用 `--settings` 固定同一组变量，和 Dispatcher 一样。启动前去掉了 `CLAUDE*`、`HERDR*` 环境变量（和 `sdk-driver.real.test.ts` 的做法相同，并且不让 herdr 的 hook 报到本终端）。
- 用暗号判断上下文还在不在：第一回合告诉 Agent 一个随机暗号，要求它不写进任何文件、提交或命令，再让它建 `notes.txt` 并提交。恢复后问"不看文件、不跑命令，暗号是什么，提交说明是什么"。脚本先断言暗号不在任何文件和提交里，所以答对只能来自会话记录。

## 1. Claude 的恢复

脚本 `claude-resume.ts`，原始输出在 `claude-2026-10-22T10-03-13-544Z/`（`log.txt`、每次 CLI 调用的 `*.stdout.json`/`*.stderr.txt`、SDK 事件 `c-sdk-events.jsonl`、`result.json`），控制台输出 `claude-resume.console.txt`。会话 `dcc1b439-f786-419b-9cf3-ecaf8c9cc37e`。

| 步骤 | 删除方式 | 重建方式 | 恢复方式 | 结果 | 记录行数 |
|---|---|---|---|---|---|
| 第 1 回合 | — | `worktree add -b vibench/spike-claude <path> main` | CLI `-p --session-id <id>` | 回答 `DONE`，提交了 `add notes` | 49 |
| A | `git worktree remove --force` | 分支还在：`git worktree add <path> <branch>` | CLI `--resume <id>` | `COBALT-MARLIN-7322 \| add notes`，session_id 不变 | 49 → 59 |
| B | 先 `merge --no-ff` 进 main，再直接 `rm -rf` 目录，`worktree prune`，`branch -D` | 分支已删：`git worktree add -b <branch> <path> main` | CLI `--resume <id>` | 同上 | 59 → 67 |
| C | （沿用 B 重建的目录） | — | **Dispatcher 的 `SdkDriver.resume`** | 同上 | 67 → 76 |
| D（对照） | — | — | 在另一个目录用 CLI `--resume <id>` | 同上 | 原记录 79 → 90 |

26 项检查全部通过。

**Dispatcher 用的 SDK `resume` 读的是同一份记录。** 依据：

1. SDK 启动的就是同一个 claude CLI（`pathToClaudeCodeExecutable`）。脚本通过 `SdkDriver` 构造器的 `queryFactory` 包住真实的 `query`，截到 SDK 实际的启动参数：`--resume=dcc1b439-…`，cwd 是重建后的 worktree（`log.txt` 的 `spawn args`）。
2. `started` 事件的 `transcriptPath`（`transcript.ts` 按 cwd 算出）就是 CLI 写的那个文件：`~/.claude/projects/<worktree 路径编码>/dcc1b439-….jsonl`，文件存在。
3. SDK 这一回合的内容追加在同一个文件里（67 → 76 行），结果消息的 `session_id` 不变。

对照 D 的结果超出预期：**Claude Code 2.1.300 按 id 找会话，换一个 cwd 也能恢复，并且接着写原来那个记录文件**（原文件 79 → 90 行，新 cwd 对应的目录下没有记录文件）。所以 Claude 并不严格依赖原路径。但原路径重建仍然是对的：`transcript.ts` 按 cwd 算记录路径，换目录后上报的 `transcriptPath` 会指向一个不存在的文件；项目级的设置和 `CLAUDE.md` 也随 cwd 走。

顺带观察（含推测）：worktree 里的会话在 `~/.claude/projects/<项目目录编码>/memory/` 建了一个空目录，项目目录本身从未运行过 claude。推测 Claude Code 的自动记忆按 git 主仓库定位，worktree 会话和项目目录共用一份记忆。没有读 Claude Code 的源码确认。

第一次运行（`run1/`）的 C 有一项 FAIL：检查只认 `--resume <id>`，而 SDK 传的是 `--resume=<id>`。行为本身是对的，启动参数写在 `run1/claude-2026-10-22T10-01-47-241Z/log.txt` 里。改了检查之后完整重跑一遍，就是上表那次，全部通过。两次运行的恢复结果一致。

## 2. Codex 的恢复

脚本 `codex-resume.ts`，照 `apps/dispatcher/scripts/codex-real.ts` 的做法：临时 `CODEX_HOME`，只用符号链接复用 `~/.codex/auth.json`，通过 Dispatcher 的 `CodexDriver` 和 `StdioTransport` 驱动，每个会话一个 app-server 进程。原始输出在 `codex-2026-10-22T10-03-16-624Z/`（`events.jsonl`、`rpc.jsonl` 里 `account/read` 只保留"是否已登录"，`result.json`）。thread `01a16310-c86e-7371-bad7-71e7829f729f`。一共用了 2 个模型回合。

| 步骤 | 做法 | 结果 |
|---|---|---|
| 第 1 回合 | `thread/start`，cwd 为 worktree | 回答 `DONE`，提交了 `add notes` |
| 目录缺失时恢复 | 直接 `rm -rf` worktree 后，新进程 `thread/resume`，只握手、不发消息 | **照样打开**，返回同一 thread 和原 cwd，不报错，也没有建回目录 |
| 重建 | `merge --no-ff` 进 main，`worktree prune`，`branch -D`，`worktree add -b <branch> <path> main` | 成功 |
| 第 2 回合 | 再换一个新的 app-server 进程 `thread/resume`，问暗号 | `SAFFRON-FALCON-7678 \| add notes`，同一个 thread |

10 项检查全部通过，三个 app-server 进程结束后都不在了。Codex 的记录是 `CODEX_HOME/sessions/<年>/<月>/<日>/rollout-…-<threadId>.jsonl`，与 cwd 无关，恢复后接着写同一个 rollout。

## 3. 合并的 git 流程

脚本 `git-merge-flow.sh`，输出 `git-merge-flow.log`，27 项检查全部通过。使用用户的全局 git 配置（Agent 实际会用到的配置，包括 `core.editor=vim`、`merge.log=true`、`rebase.autostash=true`、`rebase.updaterefs=true`、`rerere.enabled=true`），作者身份固定，`GIT_EDITOR` 换成只记录"被调用过"的脚本。所有命令的 stdin 是 `/dev/null`，stdout 是管道，模拟 Agent 在非终端环境里执行命令（Claude Code 的 Bash 工具是这样；Codex 见第 4 节第 3 条）。

### 默认提示词的流程

任务分支 3 个提交（其中第 3 个是第 1 步"提交剩下的改动"），目标分支另有 2 个不重叠的新提交。项目目录有不重叠的未提交改动：一个已跟踪文件被修改（未暂存），加一个未跟踪文件。

- worktree 里 `git rebase main`：成功。
- `git -C <project> merge --no-ff vibench/merge-1`（不带 `-m`）：成功，**没有打开编辑器**，提交说明是 git 默认的 `Merge branch 'vibench/merge-1'`，因为 `merge.log` 后面附了任务提交的列表。
- 结果：main 的 HEAD 是合并提交，第一个父提交是原来的 main，第二个父提交是任务分支的 head；`main^1..main^2` 正好是任务分支的 3 个提交，哈希相同（没有 squash），提交说明和 rebase 前一致。项目目录的 `status --porcelain` 和 `diff` 与合并前逐字相同，合并进来的文件也到了项目目录。
- PRD 12：合并后在任务分支上再提交一次，重新显示领先；再 rebase、再 `merge --no-ff`，得到第二个合并提交，项目目录的改动仍然原样保留。
- 第 4 步"目标分支没动"的检查：rebase 之后目标分支再前进，`git merge-base --is-ancestor main <branch>` 退出 1；重新 rebase 之后合并成功。

### 项目目录的改动挡住合并的几种情况

| 项目目录的情况 | `git merge --no-ff` |
|---|---|
| 已跟踪文件有未暂存的改动，任务分支没改这个文件 | 成功，改动保留 |
| 未跟踪文件，任务分支没有同名文件 | 成功，文件保留 |
| 未暂存的改动，任务分支也改了这个文件 | 退出 2：`Your local changes to the following files would be overwritten by merge` |
| 未跟踪文件，任务分支新增了同名文件 | 退出 2：`The following untracked working tree files would be overwritten by merge` |
| **已暂存的改动，任务分支没碰这个文件** | **退出 2**：同样报 `Your local changes … would be overwritten by merge: staged.txt` |

被拒绝的几种情况，main 都没有移动，改动原样保留，没有留下进行中的合并（无 `MERGE_HEAD`）。最后一行和 PRD 的设想不同：`--no-ff` 一定会产生合并提交，git 要求暂存区和 HEAD 一致，暂存区里的东西不管重不重叠都会挡住合并。

worktree 里有未提交的改动时，`rebase.autostash=false` 下 `git rebase` 直接拒绝；用户的全局配置是 `autostash=true`，会自动暂存。默认提示词先提交再 rebase，所以两种配置都不影响。

### `worktree.status` 要用的命令

`target...branch` 的 `rev-list --left-right --count` 输出是"落后\t领先"（左边是只在目标分支上的提交）。

| 时刻 | rev-list（落后 领先） | merge-tree 退出码 | is-ancestor(branch, target) | dirty |
|---|---|---|---|---|
| 刚建好的 worktree | 0 0 | 0 | 0（已并入，但 head = baseCommit） | 0 |
| 2 个提交 + 2 处改动，目标分支前进 2 | 2 2 | 0 | 1 | 2 |
| 提交剩下的改动后 | 2 3 | 0 | 1 | 0 |
| rebase 后 | 0 3 | 0 | 1 | 0 |
| `merge --no-ff` 后 | **1 0** | 0 | 0 | 0 |
| 合并后再提交一次 | 1 1 | 0 | 1 | 0 |
| 再 rebase | 0 1 | 0 | 1 | 0 |
| 第二次合并后 | 1 0 | 0 | 0 | 0 |
| 有真实冲突的分支 | 1 1 | **1** | 1 | 0 |

- `dirty`：只有被忽略的文件（`tmp/`、`node_modules/`）时 `status --porcelain` 为空；一处修改加一个未跟踪文件是 2 行。
- 合并之后"落后"至少是 1，就是合并提交本身。
- 退出码和出错时的输出：

| 命令 | 情况 | 退出码 |
|---|---|---|
| `merge-tree --write-tree` | 无冲突 / 有冲突 | 0 / 1。有冲突时 stdout 第一行仍是 tree oid，后面是冲突文件和 `CONFLICT (content)` |
| `merge-tree --write-tree main <不存在的分支>` | 引用不存在 | **1**（`not something we can merge`），和冲突相同 |
| `merge-base --is-ancestor` | 是 / 否 / 引用不存在 | 0 / 1 / 128 |
| `rev-list --left-right --count` | 引用不存在 | 128 |
| `show-ref --verify --quiet` | 分支不存在 | 1 |
| `symbolic-ref --short HEAD` | detached HEAD | 128，`fatal: ref HEAD is not a symbolic ref` |

### 删除与重建（结果在 Claude 脚本的 B 步骤里）

- `git worktree remove`（不带 `--force`）照样删掉被忽略的 `tmp/` 和 `node_modules/`，再次确认了主计划「现状」里的那条。
- 直接 `rm -rf` 目录、还没有 `prune` 时：`git branch -D <branch>` 被拒绝（`cannot delete branch … used by worktree at …`，退出 1）；`git worktree add <path> <branch>` 被拒绝（`is a missing but already registered worktree; use 'add -f' to override, or 'prune' or 'remove' to clear`，退出 128）。`git worktree prune` 之后两条都成功。主计划"建之前先 prune"和"目录不在时改为 prune，再删分支"的顺序是必要的。

## 4. 对主计划的影响

### 已经排除的风险

1. **「恢复依赖原路径」**（「风险与待定」第一条）：Claude 和 Codex 在两种删除方式（`remove --force`、手动删目录再 `prune`）、两种重建方式（分支还在、分支删了从目标分支新建）之后都能恢复，并且记得之前的上下文。Dispatcher 走的 SDK 路径也验证过了。**S3 可以按主计划做，这一条不需要问用户。**
2. **默认合并提示词得到 PRD 要的历史**：每个提交都保留，加一个合并提交；不重叠的未暂存改动和未跟踪文件原样保留。合并后再提交、再合并也成立。
3. Dispatcher 用到的 git 命令在本机 git 2.54.0 上都能用（`merge-tree --write-tree` 需要 git 2.38 以上）。

### 需要改主计划或交给后面的任务

1. **`wouldConflict` 的判定（P，主计划「Dispatcher」的 status）**：`merge-tree --write-tree` 遇到不存在的引用也退出 1，按主计划"退出码为 1 就是会冲突"会把"分支或目标分支不存在"误报成「会冲突」。建议改成：先用 `show-ref --verify` 确认任务分支和目标分支都存在，只要有一个不存在，`wouldConflict`、`ahead`、`behind`、`integrated`、`head` 都为 null；两个都存在时才看 merge-tree 的退出码。0 是不冲突，1 是冲突，其他退出码按 `git_failed` 处理。也可以再加一层保险：退出 1 并且 stdout 第一行是 40 位 tree oid，才算冲突。目标分支被用户删掉或改名的情况，也走同一条规则。
2. **暂存区挡住合并（主计划 PRD 与「风险与待定」、S2 的默认提示词、V）**：项目目录里已暂存的改动，即使和任务分支不重叠，也会让 `git merge --no-ff` 退出 2。主计划里"项目目录有不重叠的未提交改动时，它们原样保留"（步骤 0、「风险与待定」"合并时项目目录有改动"）只对未暂存的改动和未跟踪文件成立，建议补上暂存区这种情况。默认提示词"git refuses the merge because of uncommitted changes there"已经覆盖了这种行为，Agent 会停下来问，不需要改流程，只是用户会比预期更常被问到。V 验收第 10 项造"不重叠的改动"时，要用未暂存的改动。
3. **默认提示词的两处措辞（S2）**：
   - 合并命令建议写成 `git -C {{projectPath}} merge --no-ff --no-edit {{branch}}`。本次在非终端环境下不带 `--no-edit` 也没有打开编辑器（用户配置的是 `core.editor=vim`），但如果 Agent 的命令工具在伪终端里执行（推测 Codex 的命令工具有这种模式，未验证），git 会打开 vim，然后卡住。加上 `--no-edit` 两种情况都安全，提交说明就是 git 的默认值。
   - 第 4 步"目标分支在第 2 步之后没有动"可以给出具体命令：`git merge-base --is-ancestor {{target}} HEAD`，退出 0 表示没动，1 表示动了，回到第 2 步。
4. **目录缺失时拒绝恢复（S3 的 `requireUsable`）**：Codex 的 `thread/resume` 在 cwd 不存在时照样打开，不报错；Claude 会在启动进程时因为 cwd 不存在而失败，报的是普通的启动错误。PRD 要求"目录不存在时，恢复会话会被拒绝，并提示先重建"，而主计划的 `requireUsable` 只看 `recycledAt`，用户在终端里删了目录（观测到 `exists === false`，`state = missing`）的情况挡不住。建议 `requireUsable` 改为在 `state === 'missing'` 时拒绝（包括 `recycledAt` 有值、Issue 未结束，以及最近一次观测 `exists === false` 这两种情况），错误码同样是 `worktree_missing`。
5. **合并后"落后"恒为 1（W2 的 `WorktreeCard`）**：`--no-ff` 合并之后，目标分支多出来的合并提交会让卡片显示"落后 1"。建议 `integrated` 时不显示落后数，或者注明含合并提交，免得用户以为还要再处理。`WorktreeBadge` 的取值顺序不受影响（`ahead = 0`、`integrated`、`head ≠ baseCommit` → 已合并），`checkUnmerged` 的条件也不受影响。
6. **会话记录的保留期（交给 coordinator，决定是否写进「风险与待定」或 `kb/known-issues.md`）**：Claude Code 按 `cleanupPeriodDays` 删除旧的会话记录（本机设置为 60 天）。超过这个期限再重新打开的 Issue，不管 worktree 有没有重建，都恢复不了会话，只能重试。这不是 worktree 带来的新问题，但 PRD「重新打开」里"之前的会话能接着恢复"有这个前提。Codex rollout 的保留规则没有查。

### 可以知道、不用改的

- Claude 换目录也能按 id 恢复（对照 D），但上报的 `transcriptPath` 会错。所以仍然要在原路径重建，重建失败时不要靠换目录恢复。
- Codex 恢复时忽略新的 `developerInstructions`（`apps/dispatcher/AGENTS.md`「子设备目录与系统说明」引用的上一次 R 实测）。worktree Issue 的路径和系统说明写入后不再变，所以没有影响；只是以后改了 `composeWorktreeAppend` 的措辞，已有的 Codex thread 仍然用旧的说明。
- worktree 会话似乎和项目目录共用 Claude 的自动记忆（见第 1 节，推测）。
- 用户的全局 git 配置里 `rebase.updaterefs=true`：rebase 会顺带移动指向被 rebase 的提交的其他分支。Vibench 的任务分支各自独立，这次没有影响。

### 仍然没有验证的

- 由真实 Agent 执行整条默认合并提示词，包括 rebase 时遇到冲突提问（PRD 10、11、12），留给 V。
- Codex 在 cwd 不存在时真的跑一个回合会怎样：为省额度没有测，按上面第 4 条在 Server 端拦住即可。
- 其他版本：只验证了 Claude Code 2.1.300、Agent SDK 0.3.283、codex-cli 0.163.0、git 2.54.0。
- 临时目录取的是 realpath。如果 `worktree_root` 路径里有符号链接，Claude 记录目录按哪种路径编码、和 `transcript.ts` 算出的是否一致，没有验证（这不是 worktree 特有的问题）。

## 清理

- 两次 Claude 运行和一次 Codex、一次 git 运行的临时仓库都已删除（`$TMPDIR` 下没有 `vibench-wt-spike-*`）。
- 删除了这次在 `~/.claude` 下新产生的记录（运行一，会话 `7a781026-6b4c-42f2-8b1a-f5f39e293959`；运行二，会话 `dcc1b439-f786-419b-9cf3-ecaf8c9cc37e`）。每次运行各删 4 处：
  - `~/.claude/projects/-private-var-folders-3n-07t8hb1950j76ryj2whfkc2m0000gn-T-vibench-wt-spike-claude-<EU3We6|5nRnRZ>-worktrees-repo-vibench-spike-claude`（会话记录）
  - 同一前缀的 `…-repo` 和 `…-elsewhere`（只有空的 `memory/`）
  - `~/.claude/session-env/<会话 id>`
- 删除后确认 `~/.claude/projects` 下没有 `vibench-wt-spike` 开头的目录，`~/.claude` 两层以内也没有以这两个会话 id 命名的文件。`~/.codex` 没有动过，Codex 的 rollout 随临时 `CODEX_HOME` 一起删除了。
- 没有动 dev 组，没有启动浏览器、辅助 tab 或子 agent。
