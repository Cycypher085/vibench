---
created: 2026-10-21
tags:
  - worktrunk
  - git-worktree
  - agent-integration
---

# Worktrunk 使用指南

写给在终端里用 Worktrunk 接手 Vibench 的 worktree、写合并提示词，或者设计 worktree 初始化阶段的人：Worktrunk 是什么，怎么装、怎么配，基础命令怎么用，怎么和 Claude Code / Codex 配合，以及由程序调用它时要注意什么。依据是 v0.81.0 的官方文档（原文在 `kb/refs/worktrunk/`），标「实测」的行为在本机 `wt v0.80.0` 上验证过（失败输出格式和 `-x` 的输出位置在 0.81.0 上复测未变）。

**Vibench 不依赖 Worktrunk。** 2026-10-22 决定，Dispatcher 只用 git 建、删、查 worktree（协议 v8 的 `worktree.*`，见 [Dispatcher 协议](dispatcher-protocol.md)「协议 v8：worktree」）。Worktrunk 唯一不可替代的是项目 hook，而用户的项目都没有配置；它的命令审批在 Agent 以最大权限运行时没有意义。理由和取舍见 [worktree Issue 的 plan](../plans/2026-10-22-worktree-issues.md)。

Vibench 建的是标准 git worktree：任务分支 `vibench/<序号>`，冲突时带后缀（例如 `vibench/12-2`），目录在 `<worktree_root>/<仓库目录名>/<分支名最后一段>`（默认 `worktree_root` 是 `~/.vibench/worktrees`）。wt 认得任何 git worktree，终端里照样能用 `wt switch vibench/12`、`wt list` 接手；目录不等于 `{{ branch | sanitize }}`。这个位置不符合 wt 默认的路径模板，`wt list` 会把它标为不在预期位置，不影响使用。在终端里用 `wt remove`、`wt merge` 删除或合并也可以，Vibench 下次查看时会如实显示「目录丢失」或「已合并」；只是这样不经过 Vibench 的回收，worktree 里的 `tmp/` 不会被复制回项目目录。

本文留作两种用途的参考：在终端里用 wt 管理 worktree；以后设计 worktree「初始化」阶段（准备/回收命令，对应 wt 的 hook 和 `copy-ignored`）。下文「由程序调用时」一节记录的是调研结论，Vibench 没有采用。

## 它是什么

Worktrunk（命令 `wt`，Rust 编写）是 git worktree 的管理工具，目标场景是同时跑多个 coding agent，每个 agent 在自己的 worktree 里干活，互不干扰。

核心约定是**按分支名寻址**：一个分支对应一个 worktree，路径由模板从仓库路径和分支名算出来，所以调用方只需要记分支名。需要指向分支名表达不了的 worktree（detached HEAD、同一分支的第二份 checkout）时，凡是接受分支名的参数也接受 worktree 路径。

在原生 git worktree 之上，它加了这些东西：创建时顺带建分支、删除时判断分支是否已合并再决定删不删、带状态的列表、本地合并流水线，以及在创建、提交、合并、删除前后运行的 hook。

它不跑常驻进程，不改 `~/.gitconfig`，不装全局 git hook。仓库级的状态都在 `.git/` 里：标记和变量在 `git config worktrunk.*`，缓存、日志、待删目录在 `.git/wt/`。

## 安装与配置

- **安装**：`brew install worktrunk`，需要 git 2.43 及以上。0.x 版本更新很快，0.81.0 一版就有多项 breaking change，用 `wt --version` 确认版本，升级前看 CHANGELOG。
- **Shell 集成**：子进程改不了父 shell 的工作目录，所以 `wt config shell install` 会往 `~/.zshrc` 等文件加一个 shell 函数。`wt` 先把目标目录写进临时文件，函数再负责 `cd` 过去。只有人在终端里用才需要它；程序调用一律加 `--no-cd`。
- **排查**：`wt config show` 列出配置文件位置、shell 集成状态、各 agent 插件是否已装，以及 `wt` 和 git 的版本。

### 两份配置

| | 用户配置 | 项目配置 |
|---|---|---|
| 位置 | `~/.config/worktrunk/config.toml`（`wt config create` 生成） | 仓库里的 `.config/wt.toml`（`wt config create --project` 生成） |
| 是否进仓库 | 否 | 是，团队共享 |
| 放什么 | worktree 路径模板、LLM 提交信息命令、各命令的默认参数、个人 hook 和 alias | 项目 hook、项目 alias、dev server 地址 |
| 执行前是否要审批 | 不需要 | 需要（见下文「审批」） |

用户配置里可以用 `[projects."github.com/owner/repo"]` 按项目覆盖设置，项目标识可以用 `wt config show` 查到。

配置值的优先级从高到低：命令行 `--config-set '<toml>'`，`WORKTRUNK_` 前缀的环境变量（如 `WORKTRUNK_WORKTREE_PATH`，嵌套键用双下划线），配置文件里的 `[projects]` 条目，配置文件的全局键。hook、alias 不按优先级互相覆盖，而是累加，所以用户 hook 和项目 hook 都会运行。

### worktree 放在哪

由 `worktree-path` 模板决定，默认是仓库旁边的兄弟目录：`~/code/app` 的 `feature/auth` 分支放在 `~/code/app.feature-auth`。模板可用 `{{ repo_path }}`、`{{ repo }}`、`{{ owner }}`、`{{ branch | sanitize }}`（`/` 换成 `-`）等变量，也能改成集中目录，例如 `~/worktrees/{{ repo }}/{{ branch | sanitize }}`。

不在模板位置的 worktree 也能用：`wt switch --create <branch> --path <dir>`（实验性）单独指定位置，`wt list` 会标记它不在预期位置。

## 基础命令

| 命令 | 作用 |
|---|---|
| `wt switch <branch>` | 进入分支的 worktree，没有就创建。`-c/--create` 同时新建分支，`--base` 指定起点（默认是默认分支） |
| `wt list` | 列出所有 worktree 及其状态：未提交改动、相对默认分支和远端的领先落后、是否已合并。`--full` 加上 CI 和 PR 状态 |
| `wt remove [branch…]` | 删除 worktree（默认当前这个），分支已合并时一并删除分支 |
| `wt merge [target]` | 把当前分支合进目标分支（默认是默认分支），然后清理 worktree |
| `wt step <op>` | merge 的单步命令和其他工具，见下文 |
| `wt hook <type>` | 手动运行某类 hook |
| `wt config …` | 配置、shell 集成、审批、插件、仓库状态 |

全局参数：`-C <path>` 指定从哪个目录找仓库（只决定仓库，不决定 worktree，worktree 由分支名参数决定）；`-y/--yes` 跳过审批提示；`-v`/`-vv` 输出详细日志，后者会写诊断文件到 `.git/wt/logs/`。

### switch

创建新 worktree 的顺序是：在原 worktree 里跑 `pre-switch` hook，建 worktree，跑 `pre-start` hook（阻塞，失败就中止），最后在后台启动 `post-start` 和 `post-switch` hook。

- **快捷写法**：`^` 是默认分支，`@` 是当前分支，`-` 是上一个 worktree，`pr:123` / `mr:101` 指向 GitHub PR / GitLab MR 的分支。这些写法也能用在 `--base`。
- **`-x <program>`**：切换完成后在该 worktree 里运行一个程序，`--` 之后的参数原样传给它。`wt switch -c feat -x claude -- '任务描述'` 一条命令完成建分支、建 worktree、启动 Claude。

### remove

- **未提交的改动**：worktree 里有改动（包括未跟踪文件）时拒绝删除，`-f/--force` 才删。
- **分支**：只有分支内容已经进了默认分支才会删除分支。判断兼容 squash 和 rebase 合并，比对的是改动内容而不是 commit 历史；`-D` 强删未合并分支，`--no-delete-branch` 保留分支。
- **后台删除**：默认在后台进行，命令立即返回；`--foreground` 等它删完。
- **锁定**：用 `git worktree lock` 锁住的 worktree，任何删除路径都不会删，`--force` 也不行。
- **`--reap`**（实验性，仅 Unix）：先结束在这个 worktree 目录下运行的后台进程，但不碰占着终端的交互进程。

### merge

`wt merge` 相当于在本地点 GitHub 的「Merge pull request」，按顺序执行：

1. 提交未提交的改动
2. squash 成一个 commit
3. rebase 到目标分支
4. 运行 `pre-merge` hook，失败就中止
5. 快进目标分支
6. 运行 `pre-remove` hook
7. 删除 worktree 和分支
8. 在后台运行 `post-remove` 和 `post-merge` hook

需要注意：

- 只合并到**本地**目标分支，从不 fetch。
- rebase 冲突会停下，冲突留在源 worktree 里等人处理。
- 每一步都能关掉：`--no-squash`、`--no-rebase`、`--no-remove`、`--no-ff`、`--no-commit`；也能在用户配置的 `[merge]` 里改默认值。
- 自动提交和 squash 需要提交信息，由用户配置 `[commit.generation]` 里的 LLM 命令生成（例如 `claude -p …` 加 haiku 模型）；没配时按改动的文件名生成固定格式的信息（如 `Changes to auth.rs & config.rs`）。

### step 里常用的工具

- **`copy-ignored`**：把主 worktree 里被 gitignore 的文件（`node_modules/`、`.env`、`target/` 等）复制到新 worktree。在 APFS 上是写时复制，几乎不占空间，通常放在 `post-start` hook 里，免去新 worktree 重装依赖。可以用 `.worktreeinclude` 限定只复制哪些。
- **`prune`**：批量删除已合并的 worktree 和分支。默认跳过创建不满 1 天的（`--min-age`），以免把刚从默认分支拉出、还没有提交的新 worktree 误认为「已合并」。
- **`tether`**（实验性）：运行一个长驻进程，worktree 被删掉时结束它的整个进程组。适合每个 worktree 一个 dev server。
- **`for-each`**：在每个 worktree 里各运行一次同一条命令。
- **`eval`**：对模板表达式求值，例如求某分支预期的 worktree 路径。

## Hook

5 个事件，每个事件各有 `pre-` 和 `post-` 两种 hook：

| 事件 | `pre-`：阻塞，失败则中止操作 | `post-`：后台运行，输出写日志 |
|---|---|---|
| switch | `pre-switch` | `post-switch` |
| 创建 worktree | `pre-start`：装依赖、生成 env 文件 | `post-start`：dev server、长时间构建、复制缓存 |
| commit | `pre-commit`：格式化、lint、类型检查 | `post-commit` |
| merge | `pre-merge`：测试、构建验证 | `post-merge`：部署、通知 |
| remove | `pre-remove`：在被删的 worktree 里保存产物 | `post-remove`：停服务、清容器 |

写法有三种：一个字符串是一条命令；一张表里的多条命令并发执行；`[[hook]]` 数组是按顺序执行的流水线，某一步失败后面就不跑。命令是模板，可以用分支、路径、仓库等变量，还有几个过滤器：`hash_port`（每个分支算出一个固定的 10000–19999 端口）、`sanitize_db`（生成可作数据库名的标识）。`wt config state vars` 存的分支级变量可以用 `{{ vars.<key> }}` 读取。后台 hook 的输出写在 `.git/wt/logs/<branch>/…`，所有 hook 和 LLM 调用的审计记录在 `.git/wt/logs/commands.jsonl`。

### 审批

项目 hook 和项目 alias 是仓库里带来的任意 shell 命令，所以第一次运行前必须经人批准。批准记录在 `~/.config/worktrunk/approvals.toml`，按项目保存，命令模板一改就要重新批准。

- **非交互环境**：遇到未批准的命令，整个操作失败退出。实测 `wt switch --create` 在建 worktree 之前就中止，什么也没留下。
- **`--yes`**：只对这一次运行放行，不留记录，下次仍要批准。
- **`wt config approvals add`**：交互式逐条确认后写入记录。加 `--yes` 是不看就全部记录，上游只建议在 CI 或容器里这样用。
- **提前检查**：`wt config approvals list --format=json` 只读不写，`state` 为 `no_commands`、`approval_required` 或 `approved`。调度方可以先查，再决定能不能无人值守地执行。
- **上游给 agent 的规则**：遇到审批就停下来交给用户，不要替用户加 `--yes`。是否信任一个仓库里的命令，是用户的安全决定。

用户配置里的 hook 不需要审批。`--no-hooks` 可以跳过 hook；但 `pre-start` 负责装依赖时跳过它，得到的 worktree 可能构建不起来。

## 与 Agent 集成

Worktrunk 给各家 agent CLI 提供插件，能力取决于这个 CLI 开放了哪些 hook：

| 能力 | Claude Code | Codex | OpenCode / Pi / oh-my-pi / Gemini |
|---|:-:|:-:|---|
| 配置 skill（帮用户配置 LLM 提交、hook、路径） | ✓ | ✓ | 仅 Gemini |
| 活动标记（`wt list` 里的 🤖 / 💬） | ✓ | ✓ | ✓ |
| worktree 隔离（接管 agent 自己创建 worktree 的流程） | ✓ |  | 仅 OpenCode |
| `/wt-switch-create` skill | ✓ |  |  |

安装：`wt config plugins claude install`、`wt config plugins codex install`。实际是调用 `claude` / `codex` 自己的插件命令，记录写在各 CLI 的配置里。

### 活动标记

标记是 git config 里的一个值（`worktrunk.state.<branch>.marker`），`wt list` 和它的 JSON 输出都会显示。插件在会话事件上调用 `wt`：

| 事件 | 动作 |
|---|---|
| 用户提交 prompt | 设为 🤖（工作中） |
| 停止，或等待输入、权限、回答提问 | 设为 💬 |
| 会话结束 | 清除标记 |

用户中断没有对应 hook，所以 🤖 可能残留；进程被杀时也可能残留。标记机制不绑定插件，任何能在会话事件上执行命令的宿主都可以自己调用 `wt config state marker set "🤖"` / `clear`。

### worktree 隔离（Claude Code）

Claude Code 在 subagent `isolation: "worktree"` 或 `EnterWorktree` 时，会触发 `WorktreeCreate` / `WorktreeRemove` hook。插件在这两个 hook 里改为调用 `wt switch [--create] <name> --no-cd --format=json`（从输出取 `path`）和 `wt remove --foreground <path>`，这样 agent 建的 worktree 也遵循 Worktrunk 的路径规则和项目 hook。

另外，插件的 `PermissionRequest` hook 会自动同意进入「本仓库、且位于模板路径」的 worktree，后台会话就不会卡在确认框上。

上游特别提醒：并行 subagent 不要用 `isolation: "worktree"`。那条路径会把 Claude Code 内部的 agent ID 当成分支名，造出 `repo.agent-<id>` 这样的一次性分支。正确做法是由父会话先运行 `wt switch --create <branch> --no-cd`，再把 worktree 的绝对路径写进 subagent 的 prompt。

### 启动 agent 的几种方式

- **一条命令**：`wt switch -c <branch> -x claude -- '<任务>'`，Codex 同理（`-x codex`）。
- **交给后台**：放进 tmux 新会话或 Zellij 新 pane 里运行上面那条命令，hook 也在那里面跑。
- **Claude Code 会话内**：`/wt-switch-create <branch> -- <任务>` 建 worktree，并把当前会话切过去。
- **statusline**：`wt list statusline --format=claude-code` 输出一行状态，可以配成 Claude Code 的 statusline。

## 由程序调用时

Dispatcher 这类程序调用 `wt` 时，以下几点实测或文档有明确说法：

- **创建**：`wt -C <repo> switch --create <branch> --no-cd --format=json`。stdout 只有一行 JSON：`{"action":"created","branch":…,"path":…,"created_branch":true,"base_branch":"main"}`；进入已有分支时是 `{"action":"existing","branch":…,"path":…}`。人看的进度信息都在 stderr。
- **失败**：退出码非 0。0.80 和 0.81 下 stdout 为空，原因只在 stderr 里，例如 `Branch <x> already exists`、`Cannot prompt for approval in non-interactive environment`。分支已存在时去掉 `--create` 重跑，会进入该分支的 worktree，没有就创建。上游 main 分支（未发布）已改为失败时也往 stdout 输出带 error 字段的 JSON，升级后要重新确认。
- **`-x` 和 `--format=json` 别一起用**：0.80 下 `-x` 程序的输出跟在 JSON 后面，同样写到 stdout（实测）。上游 main 已改成写 stderr。
- **自定义位置**：调用方想自己决定 worktree 根目录时，每次调用带上 `--config-set 'worktree-path = "<root>/{{ repo }}/{{ branch | sanitize }}"'`（或设置 `WORKTRUNK_WORKTREE_PATH`），不必改用户配置（实测）。
- **删除**：`wt -C <repo> remove <branch|path> --foreground --format=json`。0.80 输出一个 JSON 数组，每项是 `{kind, branch, path, branch_outcome, branch_checked_out_at}`。`branch_outcome` 说明分支的去向：`deleted`，或 `retained_unmerged` / `retained_checked_out` 等保留原因。不加 `--foreground` 时可能只拿到 `deferred`。
- **hook 产生的文件也算改动**：`pre-start` 写出的未跟踪文件会让 worktree 变「脏」，之后不加 `--force` 就删不掉（实测）。hook 写出的文件应该进 `.gitignore`。
- **合并**：`wt merge --format=json` 输出 `{branch, committed, squashed, rebased, removed, target}`（实测）。只有一个 commit 时不需要 squash，`committed` 和 `squashed` 都是 false。
- **状态**：`wt list --format=json` 是 schema 2 的信封格式，每项包含分支、worktree 路径、改动标志、相对默认分支的领先落后和是否已合并、标记、分支变量。字段缺失表示「不适用或没有」，`null` 表示「请求了但没取到」。完整定义在 `kb/refs/worktrunk/schema/list-v2.json`。
- **隔离测试**：用 `WORKTRUNK_CONFIG_PATH` 指向临时配置文件，用 `WORKTRUNK_COMMIT__GENERATION__COMMAND="echo 'feat: …'"` 代替 LLM 生成提交信息。

## 参考

- `kb/refs/worktrunk/README.md`：原始文档目录、版本和更新方法
- `kb/refs/worktrunk/docs/switch.md`、`remove.md`、`merge.md`、`list.md`：上面提到的 JSON 输出与参数的完整说明
- `kb/refs/worktrunk/docs/hook.md`、`config.md`：hook、模板变量、审批、环境变量的完整说明
- `kb/refs/worktrunk/docs/claude-code.md` 与 `kb/refs/worktrunk/agent/`：插件能力、hook 定义、skill 原文
- `apps/dispatcher/src/commands/worktree.ts`：Dispatcher 现有的 `worktree.create` / `worktree.remove`，直接调用 `git worktree`
