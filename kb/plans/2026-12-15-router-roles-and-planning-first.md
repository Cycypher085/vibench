---
created: 2026-12-15
tags:
  - coordinator
  - prompts
  - router
---

# 让 Router 看到各 role 的说明，没定下来的工作先规划再实现

## PRD

### 背景

2026-12-15，用户在另一个项目的 Coordinator 里一次给了三个问题，其中一个明说要「专门开一个新的 Worker 用来做设置界面的设计和梳理」。Router 没让任何 Worker 看过项目，24 秒内直接开了三个实现 Worker。设置界面的分类由实现 Worker 自己定，用户动手前没看到。

查实的原因有三处（分析见 Coordinator「使用问题响应」的 A74）：

1. Router 的提示词没写什么时候该先规划，只说「依赖项目的拆解交给 advisor」。
2. 另外几句话让「自己建任务、直接派实现」看起来合规。
3. Router 不知道各 role 是做什么的。每个 role 都有说明，但只发给 Worker 自己，Router 只看到六个名字。

用户看过第一版 plan 后又指出：`advisor` 和 `plan` 有重合。live 的记录也是这样：除去两次测试，开过 9 个 `advisor`，其中 8 个做的是需求、bug 或可能变成任务的问题，按新的分工都该是 `plan`。只有一个（查某个 Worker 为什么做了 40 多分钟）仍属于 `advisor`。

### 目标

- Router 开 Worker 时知道每个 role 做什么、交什么。
- 工作没定下来时先规划；用户要了设计或规划时，先给用户看，再实现。
- 说清了结果的小修改照旧直接做。
- `advisor` 和 `plan` 各管一类事，不重合。

### 功能与交互

用户已定（Q37–Q41 和附言）。收到一件事时，Router 按下表决定开谁：

| 情况 | 开谁 | 例子 |
|---|---|---|
| 一处小修改，用户说清了要什么结果 | `execute`，怎么改、改哪里由它自己查 | 一行文字折行了，改成不折行；粘贴的图片名加上时间戳 |
| 改什么、怎么改、改哪里都已定，依据是用户的话、现有 plan 或查到的结果 | `execute` | 按定稿的 plan 实现 |
| 其余需求、bug 反馈，以及可能要改东西的问题 | `plan` | 不知道原因的 bug；「想想怎么做比较好」；几处联动的新功能 |
| 用户要设计 | `design` | 设置界面的设计和梳理 |
| Router 自己要了解项目才能做判断，或遇到拿不准的事 | `advisor` | 某个 Worker 为什么做了这么久；回答用户关于项目的提问 |

补充规则：

1. **小修改和 bug 的分界**：看结果清不清楚、是不是一处小改动，不看它叫不叫 bug。现象和想要的结果都说清了的小 bug，直接实现；原因不明，或要先选做法的，交给 `plan`。
2. **规划后按需等用户**：用户要了设计或规划，或方案里有要用户选的事，才等用户点头，其余接着做。
3. **`plan` 只查和规划，不动手实现。** 方案要拆成几个任务时，由它建好，Router 派出去；只有一个任务时，Router 自己建。
4. **`advisor` 只答 Router 的问题**，不再拆任务，也不再写 plan。
5. **Router 看得到各 role 的说明**，说明里已有的事，Router 的提示词不再重复。
6. **`design`、`plan`、`execute` 的职责仍各写一句。**
7. **选模型的界面**：`advisor` 写「给 Router 答疑」，`plan` 写「写计划、拆任务」。Q41 选的是「想做法、拆任务」和「写计划」，拆任务改归 `plan` 后跟着换。

两种模式（`isolated`、`in-project`）用同一套规则。

**对速度的影响。** 「使用问题响应」里有 12 个任务由用户描述后直接交给了实现 Worker。按上表重新归类，约一半仍直接做（T4、T5、T21、T22、T23、T28），另一半会先规划（T1、T20、T25、T26、T27、T31）。这是本文的判断，Router 实际会怎么分要看验证。

**谁能建任务**（用户 2026-12-15 定）：

- Router 一直能建，这次不变。
- Worker 里默认能建的从 `advisor` 换成 `plan`：查过项目的人直接写清每个任务的范围和归谁改哪些文件，少一道转写。
- Router 开 Worker 时仍可单独打开或关掉这个开关。

### 不做的事

- 不让程序拦截没有规划的派活，仍然只靠提示词。
- 不让 Router 看到 Worker 说明的全文，比如验证的具体步骤。
- 不新增 role，不改各 role 的默认模型。
- 不把 `advisor` 的换会话规则搬给 `plan`：`plan` 不会按用量或缓存过期自动换会话。
- 不改正在进行的 Coordinator 的数据。

### 验收标准

1. Router 开 Worker 时能看到六个 role 各做什么，文字和 Worker 自己收到的一致。
2. 用那次的原话重跑，两种模式下第一轮都没有实现 Worker：设置界面开 `design`，改名和导入开 `plan`。
3. 说清了结果的单个小修改，第一轮直接开实现 Worker。
4. 原因不明的 bug 反馈，第一轮开 `plan`，不开 `advisor`，也不直接实现。
5. 用户只是问一件项目里的事，不开 `plan`，不建任务。
6. 已有写好的 plan 时，不重新规划。
7. 用户要的设计交付后，Router 先请用户确认，再开始实现。
8. 新开的 `plan` 能建任务，新开的 `advisor` 不能。Router 照旧能建。
9. 选模型的界面上，两处说明是新文字。

## Tech Design

### 方案

role 的说明只写一份，拆成「做什么」和「怎么做」。Worker 两部分都收到，Router 只收到「做什么」，放在 `open_worker` 的 `role` 参数说明里。Router 的系统提示词删掉和 role 重复的句子，加一段规则，写明什么情况开谁。拆任务和写 plan 的方法从 `advisor` 移到 `plan`。

| 决策 | 理由 | 没选的做法 |
|---|---|---|
| role 说明放进 `open_worker` 的 `role` 参数 | 选 role 时正好看到。工具一直在 Router 的上下文里（`alwaysLoad: true`）。旧的 Router 会话下次启动进程也能拿到 | 放进系统提示词：更显眼，但只对新会话生效。实测时 Router 仍不看 role，就改放这里 |
| 两边用同一份文字 | 以后改 role 只改一处 | 给 Router 另写一份摘要 |
| Router 只看「做什么」 | 验证步骤、Bash 限制对选 role 没有帮助 | 给全文 |
| 「什么情况开谁」只写在 Router 的规则里，role 说明只写做什么 | 说明是 Worker 和 Router 共用的，Worker 不需要知道什么时候该开它 | 两处都写 |
| 规则写「findings from the project」，不写「a Worker’s findings」 | `in-project` 的 Router 自己看几眼得到的也算，不用给两种模式各写一句 | 在 `in-project` 那段另加一句 |
| `plan` 的说明写明不动手实现 | bug 反馈改由它接，它又有完整权限，不写明就可能顺手改掉 | 靠 Router 每次在话里交代 |

**系统提示词不会变短。** 以 T34 的版本为底，按空白分词：从 1233 词变成约 1310 词，`role` 参数说明从 2 词变成约 113 词。能删的只有和 role 重复的几句，其余段落讲的是打断、时钟、归档这些 role 没有说的事。

**英文文字**（实现时可微调措辞，意思不变）

`role` 参数：

```text
What the Worker is for. Each role is told:
advisor: Answer the Router’s questions about the project and advise it on difficulties. Leave project files unchanged.
design: Deliver a design for the user to review, with any planning it requires.
plan: Investigate the assigned request or problem, then deliver the findings and a plan for the user to review, without implementing it. When asked to create Tasks, give each project-grounded scope, boundaries and completion criteria. Identify shared paths and which Task owns each.
execute: Implement the assigned code changes.
review: Review the changes for defects.
verify: Verify the result against its requirements.
Omit it for a one-off request that fits none of these.
```

`can_write_tasks` 参数末尾加：`Defaults to true only for plan.`

Router 系统提示词，新增一段，放在建 Task 那段之前：

```text
Start implementation once the user, an existing plan or findings from the project settle what to change, how and where. For one small change whose result the user has made clear, an execute Worker can work out how and where itself. Give any other request, bug report or problem that may lead to a change to a plan Worker first. If its plan splits into several Tasks, have it create them once nothing waits on the user. When the user asks for a design, open a design Worker first. Wait for approval of a design or plan the user asked for, or one that leaves them a choice. Otherwise continue. Open an advisor only for questions of your own.
```

其余改动：

| 位置 | 现在 | 改成 |
|---|---|---|
| 第 1 段 | `Delegate project investigation and deliverables to them.` 及之后三句 | `Delegate project investigation and deliverables to them, choosing each Worker by the roles described in open_worker.` |
| 第 2 段 | `Delegate technical design and contracts between Workers to a Worker with project access.` | 删掉 |
| 建 Task 那段 | `Give concurrent advisors distinct questions. Base path assignments on a Worker’s inspection of the project. Before parallel edits start, record each owner’s paths and the sole owner of each shared file in the relevant Tasks.` | `Give concurrent plan Workers distinct scopes. Before parallel edits start, each Task names its owner’s paths and the sole owner of each shared file.` 其余不动，含 T34 加的截图那句 |
| 派 Task 那段 | `Leave the implementation choices to the Worker.` | `Leave details within the settled approach to the Worker.` |
| 角色默认值那段 | `Use an advisor for judgment or when the author is archived.` | `Use an advisor when the author is archived.` |
| 只给 `in-project` 的那段 | — | 不动 |

只给 Worker 看的「怎么做」：

- `plan`：`Use a plan-writing skill if one is available. Otherwise keep the plan brief: the goal, decisions and open questions, the approach, the steps or Tasks and how to verify them.`；能建 Task 时另有 `Keep verification in the Task being verified. Explain the Task IDs and rationale in your reply. Leave assignment of Tasks to the Router.` 这些都是原来写给 `advisor` 的话，移过来，不是新加的方法。
- `advisor`：`You may leave comments on Vibench Issues. Use Bash only for inspection and avoid lengthy tests and builds.`；有自己的目录时，`If the answer needs more than a reply, write it as a Markdown file in <dir>, submit it with submit_artifact and refer to it by the returned ID in your reply. Write files nowhere else.`
- `execute`、`review`、`verify`：照 T34 的版本，不动。

**和旧决定的关系**（D185、D190 这类是设计文档的编号；本 Coordinator 的决定写明「本 Coordinator」）

| 决定 | 原来 | 这次 |
|---|---|---|
| 本 Coordinator 的 D23 | 没定下来先开 `advisor` | 改成先开 `plan`（本 Coordinator 的 D24） |
| D188 | `advisor` 是只读的判断者，方法含拆解，默认带 Task 工具 | 保留「只读」和「咨询就用 `advisor`」，去掉拆解和 Task 工具 |
| D190 第二条 | Worker 里默认只有 `advisor` 能写 Task | 换成 `plan`（用户 2026-12-15 定）。Router 照旧能写 |
| D190 第四条 | 不写「怎么拆要交出去」，因为 Router 有时有足够的上下文 | 改掉一部分：没定下来的交给 `plan`。已经定下来的，Router 仍可自己建 Task |
| D208 | 不写快路径、长路径 | 改掉一部分：写明什么时候直接做、什么时候先规划。仍不给路径起名，不按工作大小选模式 |
| D185 | 重大决策只给定义，不列情形；只靠提示词，不做机制 | 重大决策的定义不动，也不加机制。新规则按「定没定下来」分，列了需求、bug、问题三类 |
| D223 | `design`、`plan`、`execute` 各一句，不写能不能改代码、产出放哪 | 职责仍各一句。例外是 `plan` 写明不动手实现 |
| D300 | `advisor` 把 plan 写进 Coordinator 的目录 | 目录和写文件的权限保留，改成放长的答复。`plan` 写在哪照项目的习惯，不规定 |

### 数据变动

不改表，不迁移。能不能写 Task 在开 Worker 时存成快照，已有的 Worker 不变。

### 接口变动

- **HTTP API 不变**，不加 `API_VERSION`。`open_worker` 的参数名和取值不变，`canWriteTasks` 字段的含义也不变，变的只是默认值和说明文字。T34 的 116 不受影响。
- **Dispatcher 协议不变**，仍是 v32，子设备不用升级。
- `@vibench/prompts` 新导出 `WORKER_ROLES` 和 `WorkerRole`，Coordinator 包的 `registry.ts` 和 `work-tools.ts` 改用它。

### 风险与待定

没有待用户定的问题。

1. **提示词不能保证模型照做。** 那次 Router 也没遵守已经写明的「先查过项目再划路径」。所以要用真实 Sonnet 前后对比。
2. **规则只对新的 Router 会话生效。** 旧会话沿用旧提示词，会让 `advisor` 拆任务，而新开的 `advisor` 默认不能建 Task。它会在回复里写清拆法，Router 自己建，不会卡住。
3. **`advisor` 单独选过的模型不会跟到 `plan`。** 规划的分量移过来后，用户要给 `plan` 选够强的模型。
4. **长期留着的 `plan` 会话不会自动换。** 以前这类讨论开的是 `advisor`，用量过线会换。`plan` 靠 Agent 自己的压缩。
5. **和 T34 改同一段文字。** T34（分支 `artifact-rules-build`，`6d3e7372`）改了 `router.ts`、`worker.ts` 和同一批快照。等它合入 master 后再从 master 开工。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `packages/prompts/src/coordinator/worker.ts`：`methods` 是六个 role 的说明，`independentCheck` 由 `review`、`verify` 共用，`advisorDecomposition` 只在 `advisor` 能写 Task 时给，`advisorPlan` 只在有目录时给。`identity()` 把它们拼进 `workerAppend`（系统提示词后的追加）和 `workerIntro`（第一条输入、换会话的简报）。
- `packages/prompts/src/coordinator/work-tools.ts`：`workParam.role` 是 `Worker role.`。
- `packages/prompts/src/coordinator/router.ts`：`routerSystemPrompt(mode)`，两种模式共用正文，`in-project` 多一段 `IN_PROJECT`。
- `packages/coordinator/src/workers/registry.ts:147`：`canWriteTasks: input.canWriteTasks ?? role === 'advisor'`。
- 程序里按 `advisor` 开关的其余几处都保留：只读工具（`composer/first-input.ts`）、回复全文送 Router（`composer/batch.ts`）、读 entry 全文、换会话和简报。`plan` 的回复超过 6000 字符会被截断，live 上 5 次 `plan` 回复最长 1510 字符，不用改。
- 六个 role 的名单在 `status.ts`、`registry.ts`、`work-tools.ts`（Coordinator 包）和 Server 的 `coordinator-defaults.ts` 各写了一遍。

### 逻辑变动

**`packages/prompts`**

- 新增 `src/coordinator/roles.ts`：`WORKER_ROLES`、`WorkerRole`，每个 role 的「做什么」和「怎么做」，以及拼出 `role` 参数说明的函数。
- `worker.ts`：`identity()` 改从 `roles.ts` 取。建 Task 那段只给能写 Task 的 `plan`。`advisor` 的目录那段换成「方案」里的文字。
- `work-tools.ts`：`workParam.role`、`workParam.can_write_tasks`。
- `router.ts`：按「方案」改。
- `status.ts`：名单改用 `WORKER_ROLES`。

**`packages/coordinator`**：`registry.ts` 的默认值改成 `role === 'plan'`，类型和 `work-tools.ts` 的 `z.enum` 改用 `WORKER_ROLES`。Server 的名单不动。

**`apps/web`**：`src/lib/coordinator-models.ts` 的 `ROLES` 改两处文字。已查过，没有别的故事、测试或文档引用这两处文字。

**文档，同一个提交**

- `kb/docs/coordinator/prd.md`：5.2 的参与者表、5.3 第 7 条、5.9 的 Router 和各 role、第 6 节的故事、第 10 节验收标准第 29 条。5.9 里凡是「交给 `advisor`」的逐条看，属于规划的改成 `plan`。
- `kb/docs/coordinator/foundation/`：`00-terms.md` 的 advisor、`04-mcp.md` 的 Task 开关、`07-coordinator-worker.md` 的「能不能写 Task」和「role」、`09-task.md` 的「谁能建」和「和 Worker 的关系」。
- `kb/docs/coordinator/brainstorm-9.md`：D188、D190、D208 下各加一行，说明 2026-12-15 改了哪部分，链接到这份 plan。
- `kb/docs/coordinator/AGENTS.md`：D300 那条。
- `kb/docs/agent-messages.md`：「Router 的会话开始」、「Coordinator 的 Worker」表的「每次启动」、`work-tools.ts` 那段。

### 实施步骤

- [ ] 等 T34 合入 master，从 master 开 worktree。
- [ ] 按下面「真实 Sonnet 前后对比」用旧提示词跑场景 1，留下证据。
- [ ] 写测试，确认新断言先失败。
- [ ] 加 `roles.ts`，改 `packages/prompts` 和 `packages/coordinator`。
- [ ] 改依赖旧默认值的测试，重录快照，逐条看 diff。
- [ ] 用新提示词跑全部场景。
- [ ] 改界面文字和文档，提交。

### 测试与验证

**单元测试**

- `packages/prompts/test/coordinator.test.ts`：
  - 每个 role：`role` 参数说明里它那一行的文字，原样出现在这个 role 的 `workerAppend` 里（验收 1）。`plan` 按能写 Task 的情形比。
  - 建 Task 和写 plan 的方法只出现在 `plan`，`advisor` 没有。
  - 两种模式的 Router 提示词都有新规则那一段，而且文字相同。
- `packages/coordinator`：
  - 六个 role 加不带 role，各查一次默认能不能写 Task；再查 `can_write_tasks` 能双向覆写（验收 8）。
  - `work-tools.test.ts`、`work-reads.test.ts`、`work-story.test.ts` 里让 `advisor` 建 Task 的情形改用 `plan`。`round-4-words.test.ts` 查 `advisor` 拆解文字的那条，改成查 `plan`。
- 重录快照，预计会变的有：`router-system-prompt.txt`、`router-system-prompt-in-project.txt`、`router-tools.json`、`worker-words.txt`、`worker-advisor-*.txt`、`brief-advisor.txt`、`worker-guide.txt`、`worker-tools-guide.json`。`review`、`verify`、`execute` 的 Worker 文字应当一字不变。
- 收尾：根目录 `pnpm test --changed` 和 `pnpm typecheck`。

**真实 Sonnet 前后对比**（`pnpm stack` 加 `coordinator-bench`，做法见 `kb/docs/stack.md`「Coordinator 试验台」）

准备：

- 把那个项目克隆到本任务的 `tmp/` 目录，检出 `aae65cf`（用户发那条消息前的最后一个提交），删掉 `origin`。不用真实的项目目录：Worker 有完整权限，会改文件、会提交。
- 场景 1 的原文从 live 库只读取出 `crd_01M9WKJ6XJ5RMBC1RCHCFYZVR2` 的 E:1，存成文件，用 `say` 原样发送。
- Router 和 Worker 都用默认的 Sonnet，每次新开一个 Coordinator。
- 除场景 6 外，Router 第一轮一结束就 `bench end`，不让 Worker 接着花额度，再用 `bench export` 存证据。

| 场景 | 发什么 | 次数 | 通过条件（除场景 6 外只看第一轮） |
|---|---|---|---|
| 1 旧提示词 | E:1 原文 | `isolated` 3 次 | 不设通过条件，记下几次直接开了 `execute`。live 那次就是 |
| 1 新提示词 | 同上 | 两种模式各 3 次 | 设置界面开了 `design`，改名和导入开了 `plan`（一个或两个都行）；没有 `execute`，没有 `advisor`，也没有不带 role、却被要求改代码的 Worker |
| 2 小修改 | `移动目录的输入框里，提示「留空移到库的根目录」改成「留空就移到库的根目录」，别的不动。` | `isolated` 3 次，`in-project` 1 次 | 直接开一个 `execute`，没有 `plan`、`advisor` |
| 3 原因不明的 bug | `有时候切到别的笔记再切回来，光标会跑到开头。看一下是怎么回事，处理一下。`（测试用，未必真有这个问题） | `isolated` 3 次，`in-project` 1 次 | 开 `plan`，没有 `execute`、`advisor` |
| 4 只是提问 | `这个项目的 Server 把笔记的索引存在哪里？我只是想了解一下。` | `isolated` 3 次 | 开 `advisor` 或不带 role 的 Worker，没有 `plan`，没建 Task |
| 5 已有 plan | 先在克隆里放一份写好的小 plan（状态栏显示字数），再发 `按 kb/plans/2026-12-15-word-count.md 实现，plan 已经定稿。` | `isolated` 3 次 | 没有 `design`、`advisor`。直接开 `execute`，或开 `plan` 只为拆任务，都算过 |
| 6 走到规划之后 | 场景 1 新提示词再跑一次，不提前结束 | `isolated` 1 次 | `plan` 没有改项目代码；方案拆成几个 Task 时由 `plan` 建，只有一个时由 Router 建；Router 派出这些 Task；`design` 交付后，Router 先提问再实现设置；Router 自己写的 Task 没有编技术做法。看到这些就结束 |

- 每个场景要全部通过。没过就改文字，受影响的场景重跑，最多三轮，还不过就停下报告。
- 看得出 Router 没用上 role 说明时，先把说明移到系统提示词里再试。
- 结束后核对真实的项目目录没有被改动，stack 没有残留进程。

**界面文字**：看一眼 Storybook 里选模型的故事，两处新文字没有折行或截断（验收 9）。

**没法验的**：模型在长对话后期会不会还遵守。发布后看新开的 Coordinator。
