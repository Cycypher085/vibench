---
created: 2026-11-06
tags:
  - brief
  - issue-number
---

# Brief：实施 Issue 项目内序号

- **执行者**：codex，在主 checkout `/Users/alice/Code/vibench` 的当前分支（master）上做，不建 worktree，不建分支。
- **brief 和 plan 的作者**：协调这次工作的 Claude 会话。下面「已定的决定」里标了哪些是用户定的，哪些是作者定的。
- **开始前读**：
  - 根目录 `AGENTS.md`
  - plan `kb/plans/2026-11-06-issue-numbers.md`：PRD 是要做成什么样，Tech Design 是怎么做、改哪里、实施步骤和测试
  - 动到的每个目录的 `AGENTS.md`：`apps/server`、`apps/dispatcher`、`apps/cli`、`apps/web`、`packages/connection`
  - plan「文档」一节列出的 `kb/docs/` 文件，在改到对应部分之前读

## 目标

每个 Issue 有一个项目内的序号 `#N`：Web 上显示它；Agent 的命令行能按序号读同一项目里的任何 Issue；新建的 worktree 用 `vibench/N` 分支和 `<worktree 根>/<仓库目录名>/N` 目录。plan 的 PRD 和 Tech Design 全部做完。

## 完成的标准

- plan「实施步骤」的 11 步都勾上。哪一步没照 plan 做，在 plan 里对应的段落写一句原因（plan 写的是要做成什么样，不记经过）。
- 改到的每个包各跑一次 `pnpm test` 全部通过，根目录 `pnpm typecheck` 通过。
- plan「测试与验证」的真实走查做完，截图和命令输出在 `tmp/2026-11-06-issue-numbers/`。PRD 的每条验收标准都能在自动测试或走查记录里找到对应的证据。
- 写好会话总结 `私有归档·2026-11-06-issue-numbers.md`，内容见文末「做完以后」。

## 已定的决定（不要重新讨论）

| 问题 | 决定 | 谁定的 |
|---|---|---|
| 编号方式 | 每个项目从 1 开始自增，新建时分配，不变、不重复使用 | 用户 |
| CLI 能读什么 | 同一项目里任何 Issue 的全部信息（详情、会话、单条会话及消息、plan），不加限制；写操作仍只作用于自己的 Issue | 用户 |
| worktree 命名 | 分支 `vibench/12`，目录 `…/<仓库目录名>/12` | 用户 |
| `#N` 显示成链接、输入 `#` 搜索插入 | 这次不做，已记在 `kb/todo.md` | 用户 |
| 序号怎么分配 | `projects.last_issue_number` 计数器，不用 `max+1` | 作者 |
| 任务分支存哪里 | `issues.task_branch`，建 Issue 时写入，迁移时把已开始的补成 `vibench/<id>` | 作者 |
| 分支冲突 | Server 依次试 `-2` … `-20`，Dispatcher 不自己找名字 | 作者 |
| 目录名规则 | 分支名的最后一段 | 作者 |
| 读别的 Issue 的接口 | 新路径 `/agent/v1/issues/:number…`，不在旧路径上加查询参数 | 作者 |
| 给 Agent 的文字 | 写作「issue #12」「session #2」，不单写 `#12` | 作者 |
| 子设备分支 | 也改成 `vibench/<序号>`，已开始的保持原样 | 作者（已补进 PRD） |
| 依赖选择 | 加一个按序号或标题筛选的输入框 | 作者 |

作者定的那些，如果实施中发现有更好的做法或者行不通，先照 plan 做；要偏离时，在会话总结里写明理由和你的做法。会改变用户看到的行为的，停下来在总结里提出，不要自己改 PRD。

## 范围外

- plan PRD「不做的事」里的全部内容。
- Web 上会话的 `#n` 写法不改。
- 不部署、不操作 live：不运行 `pnpm live …`，不读、不动 `vibench-live/` 和它的 `.live/`。迁移只在 dev 库的拷贝和 `pnpm stack` 上演练。
- 不 push，不改托管 Web 和中转。
- 不修和这件事无关的问题。发现的问题写进会话总结的「遗留问题」；影响使用或稳定的，在总结里注明「建议登记 known issue」，由协调者登记。

## 怎么做

- **先写行为测试，再写实现**（数据和逻辑部分）。Web 的状态用 Storybook 故事加断言来验收，见 `kb/docs/storybook.md`。
- **迁移照 `apps/server/AGENTS.md`「迁移」的顺序来**：在 `tmp/` 的拷贝上生成，读生成的 SQL，在 `apps/server/data/dev.sqlite` 的拷贝上演练，然后先放迁移目录、再换 `schema.ts`。原因：主 checkout 的 dev Server 一改代码就重启并执行迁移，顺序错了 dev 库会被半成品迁移改掉。
- **测试按改动跑**：
  - 过程中只跑相关的文件：Server `pnpm exec vitest run test/<文件>.test.ts`；Web 逻辑 `pnpm test:logic test/<文件>.test.ts`，故事 `STORIES=<路径片段> pnpm test:stories`；Dispatcher、CLI `mise exec -- bun test test/<文件>.test.ts`。
  - 全量只在收尾时每个包跑一次。不要把全量放到后台、同时接着改代码，机器会过热（`kb/notes/2026-10-28-test-run-cost.md`）。
- **格式化钩子**：在 `apps/server`、`apps/web`、`apps/relay` 的 `.ts` 文件上直接编辑，可能触发自动格式化，把整个文件改一遍。如果某次编辑后 diff 里出现大量和你的改动无关的格式变化，就改用替换脚本（`tmp/` 下的小脚本做字符串替换）来改，让 diff 只包含真正的改动。
- **dev 进程**：
  - 改了 Dispatcher 后可以 `process-compose process restart dispatcher`（dev 组，控制端口在 `.pc_env`）。
  - 其他已经在运行的进程不要停。
  - 自己用 `pnpm stack` 起的环境，用完清理干净。
  - 结束前运行 `mac-dev-cleanup --only browser --min-age 2` 释放浏览器会话。
- **走查**：按 plan「测试与验证 / 真实走查」，用 `pnpm stack`，不用 dev 组。CLI 用这次编译的二进制，不要动 `~/.vibench/bin/vibench`，也不要运行 `install-local`。
- **多设备**：先用 `GET /api/devices` 看 Orbit 在不在线。不在线就不做子设备实机测试，在总结里写明。在线也不要在 Orbit 上装卸任何东西。

## 约束

- **提交**：
  - 这个 checkout 可能有别的 agent 同时在用，git 的暂存区是共用的。只 `git add` 你改的文件，提交一律用 `git commit -- <路径>…`，不要直接 `git commit`，也不要 `git add -A`。
  - `packages/http` 和 `packages/connection` 的改动单独提交（plan 第 1 步），`packages/protocol` 的注释改动单独提交（第 7 步），提交说明写明原因。其余按步骤或模块分几个提交都行，最后保证全部提交。
- **共享文件留给协调者**：`kb/todo.md`、`kb/next-up.md`、`kb/known-issues.md` 不要改。plan「文档」一节里的其他文档（包括根目录 `AGENTS.md` 和各 `apps/*/AGENTS.md`）照 plan 改。
- **不要用** `git clean -x`、`git clean -X`、`git stash --all`。
- **`API_VERSION`**：提交前确认当前值，只追加指纹，不改写已提交的版本。

## 做完以后

留下这些：

1. 全部改动已提交，`git status` 里没有你留下的未提交文件（`tmp/` 除外）。
2. `私有归档·2026-11-06-issue-numbers.md`：
   - 做了什么；
   - 偏离 plan 的地方和理由；
   - 各包测试命令和结果；
   - 走查做了哪些步骤、证据在哪；
   - 没做的（例如子设备实机）；
   - 遗留问题（注明哪些建议登记 known issue）；
   - 部署 live 时要注意的事（迁移、Dispatcher 二进制、CLI 版本）。
3. 走查的截图和命令输出在 `tmp/2026-11-06-issue-numbers/`。
4. 最后的回复里只写一段简短的结果和会话总结的路径。
