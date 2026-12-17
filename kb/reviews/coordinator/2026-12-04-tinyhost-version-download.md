---
created: 2026-12-04
tags:
  - coordinator
  - review
---

# 回顾：tinyhost「下载 App 某个版本的代码和数据」

- Coordinator：`crd_01M901CRDHQKJ92B3GMZKYH6AW`（dev，`https://vibench-dev.localhost/coordinators/crd_01M901CRDHQKJ92B3GMZKYH6AW`）
- 项目：`/Users/alice/Code/tinyhost`，Router 模式 `isolated`
- 时间：2026-12-04 16:17 – 16:50（本地时间），用户在 16:49 说「关闭所有 worker，中止所有工作」
- 工具：`pnpm coordinator:inspect crd_01M901CRDHQKJ92B3GMZKYH6AW`（本次回顾时写的）

## 经过

| 时间 | 发生了什么 | 证据 |
|---|---|---|
| 16:17 | 用户一句话需求。Router（Sonnet）写 Status，开 `app-download-advisor`（role `advisor`，Opus xhigh）去调查 | #1–#5，B1 |
| 16:21 | advisor 交调查结论和三个待定问题。Router 在同一个回合里连调三次 `ask_user`（Q1–Q3） | #6–#11，B2 |
| 16:24–16:25 | 用户逐题回答，每答一题 Router 就醒一次（B3、B5、B6）。答完 Q1 后 Router 把部分答案转给 advisor，advisor 多跑一个回合只为说「收到，等另外两题」（#17，B4） | #12–#27 |
| 16:28–16:29 | advisor 建 T1–T4（plan、包格式与 Agent 接口 / CLI pull / 后台下载 / 收尾），Router 归档 advisor，开 `export-core` 做 T1 | #28–#36 |
| 16:44 | T1 提交 `18ad123`。Router 同时开 T1 的验证和 T2、T3 的实现，三个 Worker 在同一个目录、`master` 上 | #37–#43 |
| 16:49 | T3 提交 `2d59718`，开 T3 的验证 | #44–#48 |
| 16:49:58 | 用户要求全部中止。Router 15 秒内丢弃 T1–T4、归档 5 个 Worker，在回复里写明仓库留下了什么 | #49–#60 |

花费（claude 报告的，下限）：Router $0.32，advisor $2.48，export-core $5.75，admin-download $3.13，合计 $11.68。`export-core-verify`、`cli-pull`、`admin-download-verify` 被停在第一个回合中间，没有花费数据。所有 Worker 都是 Opus xhigh。

## 用户提的问题

### 1. advisor 的名字只说了 role，没说在做什么

- **现象**：Router 起名 `app-download-advisor`。
- **根因**：`open_worker` 的 `name` 参数说明是「Permanent name identifying the area of responsibility, distinct from the role.」（`packages/prompts/src/coordinator/work-tools.ts`）。只说了「和 role 分开」，没说别把 role 写进名字，也没说名字要体现在做的事。Router 的系统提示里把它称作「a Task-writing advisor」，名字就顺着带上了 advisor。
- **选项**：把说明改成「名字说它在做什么（如 `download-planning`），不要包含 role 的词」。改提示词要走 `kb/docs/agent-messages.md` 和 `test/messages/` 的快照。
- **用户的决定**：照建议改（D298）。

### 2. 一次提出的几个问题，要一起看、一起交

- **现象**：Q1–Q3 在同一个回合（B2）里提出，界面上是三张独立的卡；点一个选项就立刻发出并叫醒 Router。三题分三次送达（B3、B5、B6），加上 advisor 对部分答案的回复（#17，B4），Router 跑了 4 个回合，一起交只要 1 个；advisor 多跑一个回合。
- **根因**：设计如此。`ask_user` 一次一题；`answerQuestion` 在同一个事务里改状态、记 `user.answer`、叫醒 Router（`packages/coordinator/AGENTS.md`「Question」）；Web 的 `QuestionCard` 点选项即 `send`（`apps/web/src/features/coordinator/QuestionCard.tsx`）。界面文档写的就是「回答叫醒的是 Router」（`kb/docs/coordinator/ui/02-work.md`「答题卡」）。
- **代价**：这次多跑的回合都很便宜（Sonnet 的 Router 每回合几美分，advisor 那一回合约 $0.10），主要是噪音：Thread 上多了三段「已记下 QN，还差……」，用户要等 Router 回完才知道下一题。
- **选项**：见「待讨论」第 2、3 条。
- **用户的决定**：讨论中。用户在考虑要不要把 `ask_user` 改成一次问几个，先对照 Claude Code 的 `AskUserQuestion`。

### 3. 答题界面浮在 Thread 上，逐题展开

- **现象**：答题卡在 Thread 里提问的位置；用户要一边读 Router 的总结一边答，只能来回滚。
- **用户的设想**：点输入框上方的「等你回答」条，在 Thread 上方展开约三分之一屏高的面板，背后的 Thread 仍可读；一次只展开一题，答完展开下一题，全部答完点提交。
- **根因**：设计如此（`ui/02-work.md`：「答题卡在 Router 提问的位置」，「等你回答」条点了是滚到卡片）。
- **用户的决定**：讨论中（和第 2 条一起）。

### 4. 模型选不了，默认用了 Opus

- **现象**：新建时没有地方选模型，创建后也改不了。Worker 全是 Opus xhigh。
- **根因**：设计决定，不是漏做。D278（`foundation/05-composer.md`「Agent 和 Model」，`prd.md` 第 431–432 行）：Worker 按 role 取账号里的默认（执行 / Code Review / 验证），没设就是内置的 Opus xhigh；「新建这一处不另外让用户选」；Router 固定 Sonnet，「Router 的 Model 第 12 期加」。`prd.md` 第 111 行：第一版不能直接换 Worker 的 Model，要改就告诉 Router。实现在 `apps/server/src/domain/coordinator-defaults.ts`。
- **用户的决定**：推翻 D278（D299）。默认已全部改成 Sonnet；选模型的界面待做。用户要的是：新建和点标题时都能选 Router 和 Worker 的模型，默认只选两个，展开后按 role 分别选。

### 5. advisor 应该把 plan 写出来，交成 Artifact

- **现象**：advisor 只调查、建 Task，plan 文件（`kb/plans/2026-12-04-version-download.md`）被它写进了 T1，由执行者 export-core 写。
- **根因**：advisor 的提示词是「Leave project files unchanged. Use Bash only for inspection」（`packages/prompts/src/coordinator/worker.ts` 的 `methods.advisor`），它不能写文件。`submit_artifact` 还没有实现（D266–D276 定了第一版要有，在 `kb/plans/coordinator/index.md` 的「待定」里）。advisor 在这次用 MCP 很克制：`read_status` 1 次、`create_task` 4 次。
- **用户的设想**：advisor 规划时写一份 plan；有写 plan 的 skill 就用，没有就按一段很简短的提示写；提示里规定只在它认为必要时才经 MCP 取信息；产出是一份 plan 文件的 Artifact。
- **用户的决定**：给 advisor `Write`，只写 Coordinator 自己的目录；等做 Artifact 时把这里的 plan 交成 Artifact（D300）。已做：协议 v24 `read_bash_write`，目录 `<VIBENCH_HOME>/coordinators/<ID>/plans/`，路径靠提示词约定。

## 回顾中另外看到的

- **执行者以为自己该标 submitted**：export-core（#37）和 admin-download（#44）都在回复里说「没有工具把 Task 标成 submitted，请 Router 来标」。按设计 `submitted` 本来就由 Router 标（`foundation/09-task.md`），Worker 的提示词没说这一点，于是每个执行者都要解释一遍。
- **T1 没验完就并行开了 T2、T3，三个 Worker 在同一个目录、`master` 上**：Router 在 #43 自己承认这和先前说的「验证通过后再并行」不一致。Task 里写了路径归属，但没用 worktree；中止时 `cli-pull` 的未提交改动留在工作区。
- **中止做得干净**：一个回合内丢弃全部 Task、归档全部 Worker，并在回复里列出仓库留下的两个提交和可能未提交的改动。

## 可观测性

这次写了 `pnpm coordinator:inspect`。发现的缺口记在 `README.md`「可观测性缺口」：被停在回合中间的花费丢失、产品里看不到花费、Worker 回合的开始不在 Thread 上。
