---
created: 2026-12-04
tags:
  - coordinator
  - question
  - model
  - web
---

# Coordinator：成组的 Question 与答题面板，选模型

## PRD

### 背景

2026-12-04 用户把一个真实项目（tinyhost 的版本下载）交给 dev 上的 Coordinator 跑，回顾见 `kb/reviews/coordinator/2026-12-04-tinyhost-version-download.md`。和这份 plan 有关的问题有两个：

- **答题太碎**：Router 在一个回合里连着提了三个问题，界面上是三张独立的卡。点一个选项就立刻发出并叫醒 Router，三题答了三次，Router 跑了四个回合（一起交只要一个），advisor 也多跑了一个回合，只为说一句「收到，等另外两题」。卡片又放在 Thread 里提问的位置，用户要靠 Thread 上 Router 的总结来答题，只能来回滚动。
- **模型选不了**：新建时没有地方选模型，之后也改不了，Worker 默认用了 Opus xhigh，一次走查花了 11 美元以上。默认已经改成 Sonnet（D299），但用户还是没有地方看到和改模型。

### 目标

- Router 一次提出的几个问题，用户一起看、逐题答、一次交。答题时 Router 的总结仍然看得见。
- 新建 Coordinator 时，以及之后任何时候，用户都能看到并改 Router 和 Worker 用的模型；默认是 Sonnet。

### 分期

两期互不依赖，各自实现、各自验收。建议先做第二期：它更小，而且直接省钱。

| 期 | spec | 内容 |
|---|---|---|
| 成组提问与答题面板 | [grouped-questions.md](grouped-questions.md) | Router 一次提一组问题；浮在 Thread 上的答题面板，逐题作答、可以跳过、一次提交；Thread 里那一组收成一张小卡 |
| 选模型 | [model-picker.md](model-picker.md) | 新建后的空页面和标题菜单里选 Router、Worker 的模型，展开后按 role 选；默认每次都是 Sonnet |

### 共同的概念

- **一组 Question**：Router 一次提问提出的 1 到 4 个问题。每题仍是一个 Question，有自己的短 ID（Q1、Q2…）和状态；一组只是说明它们是一起问的，要一起看、一起交（D301）。
- **模型选择**：Agent、Model、Effort 三样，和 Issue 里选 Agent 的方式一样。选的结果按 Coordinator 存成快照：之后改了，只影响之后新开的 Worker 和下一条 Router session（根目录 `AGENTS.md`「Agent 配置按会话快照」）。

### 不做的事

- 一题里的多选（Claude Code 的 `AskUserQuestion` 有，这次不加）。
- 手机上的布局。Coordinator 页面现在只做了桌面。
- 已经在跑的 Worker 中途换模型。
- 在 Artifact 查看器里直接答题（`kb/docs/coordinator/alternatives.md` 第 12 条）。
- 账号设置里的「Coordinator 默认模型」：默认每次都是 Sonnet（D304）。

### 验收标准

各期的验收标准在各自的 spec 里。跨期的只有一条：

- 在 `pnpm stack` 的隔离环境里新建 Coordinator，选好 Worker 的模型，交给它一个会让 Router 一次提几个问题的需求。在面板里答一组并跳过一题，提交之后 Router 只为这组回答跑一个回合。`pnpm coordinator:inspect` 显示 Worker 用的是选的模型，「值得看的」里没有「回答分 N 次送达」。

## Tech Design

各期的现状、方案、改哪里、测试都在各自的 spec 里，这里只写跨期的：关键决定、两期之间的依赖和顺序、共用的文件、都要更新的文档、跨期的验收和风险。

### 跨期的关键决定

- **两期都不加表、不加列，没有 SQL 迁移。** 成组靠 Question 已有的 `askedEntry`（一次 `ask_user` 调用对应的那条 entry 的 `seq`）；选模型改的是 `crd_coordinators.defaults` 这个 JSON 列的值。所以 `apps/server/AGENTS.md`「迁移」的备份和演练都用不上，两期可以任意顺序合并，不会互相卡在数据库上。
- **两期各自改 HTTP 接口，各加一次 `API_VERSION`、各记一次指纹。** 成组提问：回答接口换成按组、`CoordinatorQuestion.status` 加 `skipped`、摘要的 `attention` 按组、`user.answer` 内容多一种形状。选模型：新增 `PUT /api/coordinators/:id/models`、`router.session` 多 `choice`。按根目录 `AGENTS.md`，每期都要：先改 `packages/http`（**单独提交**，写明原因），再改 `apps/server/src/http/api-contract.ts`，在根目录运行 `pnpm api:contract --record --base HEAD`。版本不一致时 Web 停用，不做向后兼容，所以每期的 Server 和 Web 要同一个提交序列里一起上 dev（`process-compose process restart server`、`web`，见根目录 `AGENTS.md`「DEV 更新」）。
- **发给 Agent 的文字只有成组提问这一期动**（`ask_user` 的说明和参数、系统提示词里半句、`user.answer` 的文字、拒绝文字），全部在 `packages/prompts`，改之前读 `kb/docs/agent-messages.md`，逐字快照在 `packages/coordinator/test/messages/`。选模型这一期不碰 Agent 看到的任何文字：Router 的 Status 里「Role defaults」一节只是值变了。
- **「跟着 Worker」就是 `defaults` 里没有这个 role 的键**（用户已定，选模型期）：`coordinatorDefaults()` 只写 `router`、`default` 和点名的 role；**Router 只能是 Claude** 的规则放进 `packages/coordinator`，不只放在界面里。`advisor` 只能 Claude 是临时限制，不加额外处理（选择器只列 Claude，开 Codex 的 advisor 仍走现有的 `advisor_claude_only` 拒绝）。

### 依赖和顺序

两期互不依赖，数据、接口、文字都没有交叉，各自能单独实现、单独验收、单独合并。建议先做选模型（PRD 也这么建议）：它更小，而且默认之外的选择能在做成组提问的实机走查时派上用场（让 Worker 用更便宜的模型）。

不能并行做的原因是**共用的文件**：两期都要改

| 文件 | 成组提问 | 选模型 |
|---|---|---|
| `packages/http/src/coordinators.ts` | `Question`、`attention`、`user.answer`、回答的类型 | `session.choice`、`ModelsInput` |
| `apps/server/src/http/app.ts`、`schemas.ts`、`api-contract.ts`、`domain/coordinators.ts`、`domain/coordinator-views.ts` | 换回答路由、摘要按组 | 加 PUT、`router.session.choice` |
| `apps/web/src/features/coordinator/CoordinatorWorkPage.tsx`、`ThreadColumn.tsx`（`dock`） | 面板、组卡、`AskBar` | 空页面的「模型」一行、`Models` 控件的 prop |
| `apps/web/src/lib/coordinator-sync.ts`、`lib/api/client.ts`、`lib/api/types.ts`、`lib/coordinator-error.ts` | 回答按组 | `setModels`、`'models'` 命令名 |
| `apps/web/src/storybook/fake-server/coordinators.ts`、`storybook/coordinator/build.ts` | 组回答、`question()` | `setCoordinatorModels`、`meta.defaults` 补全 |
| `apps/e2e/src/coordinator-bench.ts`、`kb/docs/stack.md` | `answer` 按组 | `models` 命令、删过时的一段 |
| `kb/docs/server-api.md`、`kb/docs/web/data.md`、`kb/docs/storybook.md`、`packages/coordinator/AGENTS.md` | 都要改 | 都要改 |

所以一期合并之后再开始另一期，`API_VERSION` 在前一期合并后的基础上再加一，两次的指纹按顺序追加（`--base HEAD` 只追加，见 `packages/connection/AGENTS.md`）。两期同时在不同的 worktree 里做会在 `api-contract.ts`、`version.ts` 和指纹文件上冲突，不建议。

### 都要更新的文档

各期的文档清单在各自 spec 的「实施步骤」里。两期都碰、要小心一起改对的：

- `kb/docs/server-api.md`：Coordinator 的 HTTP 接口表（回答路由换了、新增 PUT）、「Agent、Model 与 Effort」里 Coordinator 的那一段（现在写着「HTTP 还不接受」）、摘要的 `attention`、版本号。
- `kb/docs/web/data.md`「Coordinator 页面」：回答的回执和草稿（现在写着键是 `<Coordinator>#Q<n>`、和给 Router 的草稿同在 `coordinatorDrafts`，成组提问之后不再成立）、模型的保存。
- `kb/docs/glossary.md`：Question 的 `status` 加 `skipped`、Question group、答题面板和组卡。
- `kb/docs/storybook.md`：`CoordinatorQuestions.stories.tsx` 和 `CoordinatorPages.stories.tsx` 的描述。
- `kb/docs/stack.md`「Coordinator 试验台」：`answer` 和新的 `models`。
- `kb/docs/agent-messages.md`：成组提问一期。
- `kb/docs/server-cli.md`「回顾一个 Coordinator」：成组之后「回答分 N 次送达」的算法不变，但 Question 一节会出现 `skipped`。
- `packages/coordinator/AGENTS.md`：入口表（`answerGroup`、`setDefaults`）。
- **不在这个 plan 里**：`kb/docs/coordinator/` 下 D301 到 D304 的文字（`foundation/`、`ui/`、`prd.md`）由另一个任务在写；实现完成之后只需核对一次：`00-terms.md` 里「`skipped` 的值的名字 Tech Design 定」已经定为 `skipped`，`12-sessions-clock-faults.md` 里「一组的时钟」写成按组（用户已定：Question 的时钟按组算；代码里还没有时钟，不在这两期里）。

### 实施步骤

- [x] 第二期 选模型：实现与[隔离栈走查](model-picker.md#2026-12-04-走查记录)完成
- [x] 第一期 成组提问与答题面板：实现与[隔离栈走查](grouped-questions.md#2026-12-04-走查记录)完成
- [x] 跨期验收：真实 Claude 联合走查通过，文档与 Foundation 已核对。根目录 `pnpm test:all` 已执行，测试结果和现有失败见[走查记录](grouped-questions.md#2026-12-04-走查记录)。

提交的 `Verified:` 尾注、总结里固定三行（验证、核对、没验证）按 `kb/docs/testing.md`。每期收尾对一遍 `kb/docs/reliability-checklist.md`，两期合起来预计命中 R1、R5、R7、R9、R10，各期 spec 里写了具体的核对。

### 测试与验证

两期各自的验收测试在各自的 spec 里。跨期的验收（上面「验收标准」那一条）只能对着真实的 claude 验，用 `pnpm stack`（不用 `dev` 组），在 `apps/e2e` 里：

1. `pnpm stack up`、`pnpm stack new-repo`；`pnpm coordinator-bench project <目录>`、`new <项目 ID>`。
2. 在 stack 的 Web 上（`agent-browser`）打开空页面，把 Worker 设成目录里另一个便宜的模型（真跑的都用 Sonnet 或同价位的，不用 Opus 真跑；`pnpm coordinator-bench models <ID> --worker …` 可以代替点界面）。
3. 让 Router 开一个 Worker，再让它一次问三个问题（`say` 里写明）。在面板里答两题、跳过一题，提交。
4. `cd apps/server && pnpm coordinator:inspect <ID>`（做法见 `kb/docs/server-cli.md`「回顾一个 Coordinator」）：
   - 「各 role 的默认」和「会话和花费」里 Worker 用的是选的模型；
   - Question 一节三题是 `answered`、`answered`、`skipped`；
   - 「值得看的」里**没有**「回答分 N 次送达」；
   - `flow` 里提问之后只有一条 `user.answer`，Router 为它只多了一个回合，没有「收到，等另外两题」的那种回合。
5. `pnpm stack down`，`mac-dev-cleanup --only browser`。

2026-12-04 用真实 Claude Code 走完以上步骤。Web 选择的 Haiku 用于新 Worker，Router 实际使用 Sonnet。一次提交留下两题 `answered`、一题 `skipped`，产生一条 `user.answer` 和一次 Router 送达。替 Worker 问的下一组从 Workers 栏提交后，该 Worker 回到空闲。详见[联合走查记录](grouped-questions.md#2026-12-04-走查记录)。

### 跨期的风险

- **Coordinator 的通知还没有投递**：`crd_notices` 现在只被写、没有人读（`packages/http/src/push.ts` 没有 Coordinator 的内容类型），投递是 `kb/plans/coordinator/http-and-push.md` 的 11b。用户已定：11b **不并进**成组提问期。PRD 成组提问的验收 1「系统通知只来一次」只验「一组只写一行通知」；`kb/known-issues.md` 的记录由用户另行添加，不在这个 plan 的步骤里。
- **草稿与模型的显示**。成组提问的草稿需在普通刷新后保留，由本期加入存储。模型选择器显示简称 `sonnet-5-5`，单设过的角色可以用「跟着 Worker」恢复跟随（D306）。
- **两期共用 `ThreadColumn.tsx` 的 `dock`**：成组提问的面板锚在 `dock` 里「等你回答」条的上沿，选模型的一行在输入框上方、也在 `dock` 里。后做的那期要对着已有的 `dock` 结构再看一遍位置。没说过话的 Coordinator 没有「等你回答」条，所以两样不会同屏，但窄窗口和矮窗口的浏览器测试要覆盖有「模型」一行时的 `dock` 高度。
- **提示词快照只由成组提问期改**：`router-tools.json`、`router-system-prompt.txt` 和新增的 `group-answer.txt` 的 diff 都来自那一期；选模型期不应该让任何快照变，变了说明动到了不该动的文字。
