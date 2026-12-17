---
created: 2026-11-06
tags:
  - issue
  - issue-number
  - worktree
  - cli
  - web
---

# 给 Issue 加项目内自增序号，并用它命名 worktree

## PRD

### 背景

Issue 现在只有一个 26 位的 ID（`iss_01M6Q782GXM97PN20NB595XFND`）。它适合机器，不适合人：

- 人在界面上、和 Agent 说话时、在描述里提到另一个 Issue 时，没有一个短的、好记的叫法，只能复制标题或长 ID。
- Agent 在会话里也只能读到自己所属的 Issue，描述里提到别的 Issue 时，它没法去看那个 Issue 写了什么、做到了哪一步。
- worktree Issue 的任务分支是 `vibench/<Issue ID>`，目录名由分支名换来，于是工作目录成了 `…/worktrees/vibench/vibench-iss_01M6Q782GXM97PN20NB595XFND`：又长，又在项目名是 vibench 时看起来重复了一次项目名。

这个需求是从「worktree 路径太长」的讨论延伸出来的：真正要解决的是 Issue 没有一个短的编号。

### 目标

每个 Issue 在所属项目里有一个从 1 开始递增的序号，写作 `#12`。人在界面上、Agent 在命令行里都能用它指代一个 Issue；新建的 worktree 也用它命名，工作目录变成 `…/worktrees/vibench/12`。

### 功能与交互

#### 编号规则

- 每个项目单独编号，从 1 开始，每新建一个 Issue 加 1，和 GitHub 的 Issue 编号一样。
- 新建 Issue 时立即分配，草稿也有序号；之后不管状态怎么变、标题怎么改，序号都不变。
- 序号不重复使用：即使某个 Issue 以后不在了，它的序号也不会分给新的 Issue。
- 已有的 Issue 按创建的先后补上序号，每个项目各自从 1 开始。live 上已有的 Issue 在这次更新部署后就有序号。
- 从别的环境导入的 Issue（导出再导入、从 dev 复制到 live）在目标项目里接着往后编号，按它们原来的先后顺序；不保留来源项目里的序号。

#### 界面上的显示

凡是显示 Issue 标题的地方，标题前面都加上序号，写作 `#12`，用比标题弱的颜色，让标题仍然是主要信息：

- Issue 页、Workbench 的 Issue 栏头部
- 看板卡片、项目页的 Issue 列表、Workbench 侧栏、首页「待你处理」和其他列出 Issue 的地方
- 依赖：Issue 上显示的依赖列表，以及编辑 Issue 时选择依赖的地方。选择依赖时可以输入序号找到对应的 Issue（输入 `12` 或 `#12` 都行），和按标题查找并存
- 浏览器标签页的标题（打开某个 Issue 时）
- 通知：推送通知里提到 Issue 的地方带上序号

新建 Issue 保存后，看到的页面上就已经有它的序号。

#### Agent 和命令行

- 会话说明里告诉 Agent 它属于第几号 Issue（连同现有的 ID 和标题），并告诉它可以按序号读同一项目里的其他 Issue。
- `vibench issue` 的输出带上这个 Issue 的序号，依赖也以序号和标题列出。
- Agent 可以按序号读同一项目里任何一个 Issue 的全部信息，不加限制：现在能对自己的 Issue 读的东西（详情、会话列表、单条会话及其消息、plan 的各个版本），对别的 Issue 也都能读。另外新增一条命令，列出项目里全部 Issue 的序号、状态和标题，方便 Agent 找到要看的那个。
- 读别的 Issue 时，输出的开头清楚写明这是第几号 Issue、标题是什么，不会和自己的 Issue 混淆。
- 给出的序号在这个项目里不存在时，报错说明「这个项目没有 #N」，不回退到自己的 Issue。
- 写操作（接力、交 Code Review 报告、交验收结论、上传产物）仍然只能针对自己所属的 Issue。

#### worktree 的命名

- 新建的 worktree：任务分支是 `vibench/<序号>`，例如 `vibench/12`；目录是 `<worktree 根目录>/<仓库目录名>/<序号>`，例如 `~/.vibench/worktrees/vibench/12`。
- 已经建好的 worktree 保留原来的分支名和目录，重建时也回到原来的位置，不改名。
- 同一个仓库里 `vibench/12` 已经被别的占用（例如 dev 和 live 两套环境用着同一个仓库，各自都有一个 #12），就自动换成 `vibench/12-2`，再占用就 `-3`，依次类推，目录名跟着分支名走。Issue 上显示的始终是实际用的分支名和目录。
- 合并会话的第一条消息、Issue 上的 worktree 信息、`vibench issue` 里的任务分支，都照实际的分支名显示，不用另外处理。
- 在子设备上运行的 Issue 推回主设备的任务分支也是 `vibench/<序号>`。部署前已经开始的 Issue 继续用原来的 `vibench/<Issue ID>`，不会中途换分支。

### 不做的事

- 文字里的 `#N` 显示成链接、写描述时输入 `#` 搜索并插入序号：已记在 `kb/todo.md`，以后做。
- 地址（URL）仍然用 Issue ID，不改成序号；也不加按序号跳转的入口。
- 已经建好的 worktree 不改分支名、不挪目录。
- 导入时不改写描述等文字里的 `#N`：导入后序号变了，原文里的引用可能指向别的 Issue。
- 不支持跨项目引用（例如「另一个项目的 #12」）。
- 序号的格式不能自定义，例如加 Jira 那样的项目前缀。
- Agent 不能修改别的 Issue，也不能用命令行新建 Issue。

### 验收标准

- 在一个项目里先后新建两个 Issue，它们的序号相邻，第一个 Issue 所在项目的序号从 1 开始；另一个项目新建的 Issue 也从自己的 1 开始。
- 部署后，live 上已有的 Issue 都有序号，同一项目里按创建先后从 1 连续排列；之后新建的 Issue 接着最大的序号往后编。
- 改标题、启动、结束、重新打开一个 Issue，它的序号都不变。
- 导入一批 Issue 到已有 Issue 的项目，导入的 Issue 接着往后编号，顺序和来源一致。
- 上面「界面上的显示」列出的每个位置都显示 `#序号 标题`；选择依赖时输入 `12` 或 `#12` 能找到 #12。
- 推送通知里能看到 Issue 的序号。
- 在一条会话里，Agent 运行命令行读自己的 Issue，看到自己的序号；按序号读同项目另一个 Issue 的详情、会话、单条会话、plan 都能读到；读一个不存在的序号得到明确的错误；列出项目的 Issue 能看到全部序号、状态和标题。
- 写操作仍然只作用于自己的 Issue。
- 启动一个新的 worktree Issue（#N），任务分支是 `vibench/N`，工作目录是 `<worktree 根目录>/<仓库目录名>/N`。
- 在已有 `vibench/N` 分支的仓库里启动 #N 的 worktree Issue，它用 `vibench/N-2`，界面上显示的是 `vibench/N-2`。
- 部署前已经建好的 worktree Issue 继续在原来的目录、原来的分支上工作，重建后也回到原处。
- 新建的 Issue 在子设备上运行，系统说明里让 Agent 推的分支是 `vibench/<序号>`；部署前已经开始的子设备 Issue 仍是 `vibench/<Issue ID>`。

## Tech Design

### 现状

- **Issue 只有 ID**：`issues.id` 是 `newId('iss')`（`iss_` + ULID，`apps/server/src/ids.ts`）。写入 `issues` 的地方有三处：`apps/server/src/domain/issues.ts` 的 `createDraft`，`apps/server/src/cli/dev-to-live.ts` 的 `addDraft`（`project:import`）和 `syncIssues`（`live import-dev`、`sync-dev`，把 dev 的行原样搬进 live，id 不变）。没有删除 Issue 的接口，但导出文档提到过库里手工删掉的 Issue。
- **任务分支按 Issue ID 现拼**，有四处：
  - `worktrees.ts` 的 `taskBranch(issueId)` 返回 `vibench/${issueId}`，供 `placementForStart` 建 worktree 时使用，也是 `sessions/service.ts` 里合并会话的标题 `合并 ${taskBranch(issueId)} 到 ${target}`。注意这个标题不读 worktree 记录里的实际分支。
  - `sub-device.ts` 的 `composeSubDeviceAppend` 写死 `vibench/${c.issueId}`。
  - `sessions/delivery.ts` 的 `probeDelivery` 写死 `vibench/${session.issueId}`。
  - Web 里也有：`features/worktree/WorktreeCard.tsx` 的草稿说明、`features/session/DeviceSelector.tsx`、`features/prompts/prompt-fields.tsx` 的预览样例。
- **worktree 的目录名由 Dispatcher 决定**：`apps/dispatcher/src/commands/worktree.ts` 的 `worktreeCreate` 在没给 `path` 时用 `join(worktreeRoot, basename(repo.path), branch.replaceAll('/', '-'))`。Server 照原样存下返回的 `path`（`issue_worktrees.path`），之后重建（`restore`）时把这个 `path` 传回去，所以改默认规则不影响已有的 worktree。分支已存在时 Dispatcher 返回 `worktree_branch_exists`，目录被占用时返回 `worktree_path_exists`；Server 的 `createFailed` 把这两种失败原样报给用户。
- **子设备推分支经 ssh-gate**：`apps/dispatcher/src/ssh-gate.ts` 的 `checkRefs` 允许任何 `refs/heads/vibench/*`，并且拒绝非快进推送和删除分支。改成序号不用动它。
- **Agent 命令行只读自己的 Issue**：
  - Server 端：`apps/server/src/http/agent.ts` 挂 `/agent/v1`，每个读接口（`/issue`、`/sessions`、`/sessions/:index`、`/sessions/:index/messages`、`/plan`）都用凭据所属会话的 `session.issueId`，再调 `domain/agent-api.ts` 的 `agentIssue`、`agentSessions`、`agentSession`、`agentMessages`、`agentPlan`。返回类型在 `packages/http/src/agent.ts`。
  - CLI 端：`apps/cli/src/args.ts` 解析命令，`main.ts` 的 `route()` 把命令映射到地址，`render.ts` 输出文字，`renderIssue` 的首行是 `Issue ${issue.id}: ${issue.title}`。会话一律写作 `#n`。
  - 测试 `apps/server/test/agent-api.test.ts` 里的 `describe('只能读自己的 Issue')`，以及 `kb/docs/server-api.md`「/agent/v1」里「只有这条会话所属的 Issue」那一条，都在守着这个范围。凭据不过期、不撤销，理由也是「只能读这条会话所属的 Issue」。
- **会话说明**：`domain/session-note.ts` 的 `sessionNoteValues` 提供 `issueId`、`issueTitle`、`sessionIndex` 等变量。默认文本在 `domain/prompts.ts` 的 `SESSION_NOTE_DEFAULT`，第一行是 `You are session #{{sessionIndex}} of Vibench issue {{issueId}}: {{issueTitle}}`。命令表是 `domain/agent-access.ts` 的 `cliUsage`，开头一句是 "It reads this issue only and changes nothing."
- **Web**：
  - 显示 Issue 标题的地方：
    - `features/workbench/IssueColumn.tsx` 的 `IssueHeader`（Issue 页和 Workbench 共用）
    - `components/app-header.tsx` 的 `useIssueCrumbs`（面包屑，以及手机上的 `UpLink`）
    - `features/workbench/IssueCard.tsx`（侧栏卡片；未开始的卡片还用 `IssueGlance.dependencies` 列出依赖）
    - `components/issue-summary.tsx` 的 `IssueSummary`（看板卡片、拖动时的浮层、项目页列表），以及 `pages/BoardPage.tsx` 拖动手柄的 `aria-label`
    - `features/home/WaitingBlock.tsx`、`features/home/IssueLists.tsx`（首页「待你处理」「进行中」「最近动过」）
    - `features/workbench/IssueMeta.tsx` 的 `Dependencies`
    - `pages/IssueFormPage.tsx` 的依赖选择：一列勾选框，没有搜索，选项类型是 `pages/use-issue-submission.ts` 的 `DependencyOption`
    - `features/workbench/use-attention-alerts.ts` 的 `alertTitle`（页内通知）
    - `lib/push-notice.ts` 的 `attentionDisplay`（推送通知）
    - `features/prompts/prompt-fields.tsx` 的预览 Issue 下拉框（`lib/prompts.ts` 的 `PreviewIssue`）
    - 活动里依赖变动的快照（`packages/http/src/activities.ts` 的 `dependsOn: { id, title }[]`，由 `issues.ts` 的 `dependencySnapshots` 写入）
  - 标签页标题：只有 `use-attention-alerts.ts` 在 Workbench 打开时设成 `(3) Vibench` 或 `Vibench`，没有页面按 Issue 设置标题。
- **Web 里会话也叫 `#n`**：首页同一行里同时有 Issue 标题和 `#2 planning`（`IssueLists.tsx`、`WaitingBlock.tsx`），会话列表、会话头部也都写作 `#n name`。
- **推送**：`domain/push.ts` 的 `noticeFor` 生成 attention notice，类型是 `packages/http/src/push.ts` 的 `PushNotice`（`issue: Pick<Issue, 'id' | 'title' | 'errorText'> & …`）。共用示例在 `packages/connection/fixtures/push.ts`，Server 的 `test/push-hosted.test.ts` 核对实际发出的形状和它一致。
- **API 版本**：`packages/connection/src/version.ts` 的 `API_VERSION`，现在是 12。
- **数据库**：`node:sqlite`（`DatabaseSync`），支持窗口函数。迁移规则见 `apps/server/AGENTS.md`「迁移」。

### 方案

整体做法：
- 在 `issues` 上加两列：`number`（项目内序号）和 `taskBranch`（这个 Issue 的任务分支名），在 `projects` 上加一个计数器 `lastIssueNumber`。
- 新建 Issue 的同一个事务里，把计数器加 1，作为序号，任务分支写成 `vibench/<序号>`。
- 迁移按创建先后补上序号；已经开始过的 Issue 把任务分支补成原来的 `vibench/<id>`。
- 所有用到任务分支的地方，一律读 `issues.taskBranch`（worktree 读 `issue_worktrees.branch`），不再现拼。
- Dispatcher 的默认目录名改成分支名的最后一段。
- 建 worktree 时分支或目录已被占用，Server 依次换成 `-2`、`-3` 再试，成功后把实际用的分支写回 `taskBranch`。
- `/agent/v1` 新增一组按序号访问的只读接口 `/agent/v1/issues…`，范围是凭据所属会话的项目；CLI 加 `vibench issues`、`vibench issue <N>` 和 `--issue <N>`。
- Web 在所有显示 Issue 标题的地方加上 `#序号`，依赖选择加一个按序号或标题筛选的输入框，打开 Issue 时设置标签页标题。

关键决策：

1. **序号用项目上的计数器分配，不用 `max(number) + 1`。** 现在没有删除 Issue 的接口，但库里出现过手工删掉的 Issue，以后也可能加删除。计数器能保证 PRD 说的「序号不重复使用」。分配和插入在同一个 SQLite 事务里，Server 是单进程写库，不会并发出同一个号。`(projectId, number)` 加唯一索引兜底。
   - 被否决：用 `max+1`。删掉最大的那个之后会重复使用它的序号。
2. **每个 Issue 存下自己的任务分支（`issues.taskBranch`），不按序号现拼。** 原因有两个：
   - 部署时正在进行的子设备 Issue 每开一条会话都会重新拼分支名，如果改成现拼 `vibench/<序号>`，下一条会话就换到新分支上，前面推上去的工作留在 `vibench/<id>` 上。
   - 分支名冲突后用的 `vibench/12-2` 要记下来，子设备、交付探测、合并标题、Web 才能都用同一个名字。

   worktree 的 `issue_worktrees.branch` 仍然是这个 worktree 实际所在的分支。两者在建 worktree 时一起写入，所以始终一致。
   - 被否决：用一个可空的列，空值表示按序号现拼。读的人每次都要记得这条隐含规则。
3. **冲突时加后缀，由 Server 重试，不让 Dispatcher 自己找名字。**
   - 冲突的来源是同一个仓库被两套 Vibench 共用（dev 和 live 都可以指向 `/Users/alice/Code/vibench`），或者重建过数据库后序号又从 1 开始，而仓库里还留着旧的 `vibench/N`。同一个 Server 里，同一台设备上的同一个仓库只能有一个项目（`projects_device_path`），序号又不重复使用，所以自己不会和自己冲突。
   - Dispatcher 不含业务逻辑，「冲突了换哪个名字」是 Server 的决定；Dispatcher 只照给的分支名建，并报告失败。
   - 最多试 20 次，`vibench/N`、`vibench/N-2` …… `vibench/N-20`，都不行就按最后一次的失败报错。
   - 被否决：让 Server 先查一次分支在不在。会多一次往返，而且查和建之间仍然可能冲突，最后还是得处理 `worktree_branch_exists`。
4. **目录名取分支名的最后一段。** `vibench/12` 对应 `12`，`vibench/12-2` 对应 `12-2`，旧的 `vibench/iss_X` 对应 `iss_X`（只会在没给 `path` 的新建时用到）。这条规则是通用的，不认识 `vibench/` 前缀，所以不算业务逻辑。
   - 被否决：Server 在 `worktree.create` 里给目录名。Server 不知道 Dispatcher 的 `worktree_root`，要么加协议字段，要么让 Server 知道 Dispatcher 的配置，代价都更大。
5. **读别的 Issue 用新的路径段，不在旧路径上加查询参数。** 旧 Server 会忽略不认识的查询参数（例如 `/agent/v1/issue?number=12`），悄悄返回调用者自己的 Issue。新的路径段打到旧 Server 上是它自己的 404 `not_found`，CLI 能如实报「Server 版本较旧」。读自己的 Issue 仍走旧路径，新 CLI 连旧 Server 时原有命令照常可用。
6. **给 Agent 看的文字里，Issue 和会话都带上名词：「issue #12」「session #2」。** 会话已经在 CLI 输出和会话说明里写作 `#n`，单写 `#12` 会和会话号混在一起。Web 里会话仍然显示 `#n name`（见「风险与待定」）。
7. **CLI 里的序号写 `12`，也接受 `#12`。** 在 shell 里，没有引号的 `#12` 会被当成注释删掉：`vibench issue #12` 实际执行的是 `vibench issue`，读到的是自己的 Issue。CLI 察觉不到这一点，所以：
   - 帮助和会话说明的命令表都写明「不要带 #」；
   - 每个读命令输出的第一行都是 `Issue #N (iss_…): 标题`，读错了能一眼看出来。
8. **读的范围扩大到整个项目，用户已经确认。** 凭据不过期、不撤销，原来的理由是「只能读这条会话所属的 Issue」。现在改为：凭据只出现在 Vibench 为这条会话启动的 Agent 进程的环境变量里，这个 Agent 本来就能读写整个项目的仓库，读同一项目的 Issue 并没有越出它的工作范围。写操作仍然只认凭据所属的会话。`server-api.md` 里的这段理由同步改写。

### 数据变动

**表结构**（`apps/server/src/db/schema.ts`）：

- `projects.lastIssueNumber`：`integer().notNull().default(0)`，这个项目分配过的最大序号。新建项目不用改代码。
- `issues.number`：`integer().notNull()`，不设默认值。这样所有写入 `issues` 的地方不填就过不了类型检查。
- `issues.taskBranch`：`text().notNull()`，不设默认值。
- 新的唯一索引 `uniqueIndex('issues_project_number').on(table.projectId, table.number)`。原来的 `issues_project` 索引保留。

**迁移**：按 `apps/server/AGENTS.md`「迁移」来做：在 `tmp/` 的拷贝上生成，读一遍生成的 SQL，在 `data/dev.sqlite` 的拷贝上演练，然后先放迁移目录、再换 `schema.ts`。

- 给已有数据的表加 NOT NULL、没有默认值的列，SQLite 不能直接 `ALTER TABLE ADD`。drizzle-kit 生成的应当是重建表（`__new_issues`），如果生成的是 `ADD COLUMN`，就手工改成重建表。
- `INSERT INTO __new_issues (…) SELECT …` 要列全旧表的每一列，再算出两个新列：

```sql
number = ROW_NUMBER() OVER (PARTITION BY projectId ORDER BY createdAt, id)
taskBranch = COALESCE(
  (SELECT branch FROM issue_worktrees w WHERE w.issueId = issues.id),
  CASE WHEN EXISTS (SELECT 1 FROM sessions s WHERE s.issueId = issues.id)
       THEN 'vibench/' || issues.id
       ELSE 'vibench/' || <同一行的 number>
  END)
```

  `ROW_NUMBER()` 不能在同一个 SELECT 的另一列里直接引用，用子查询或 CTE 先算出 number。
- `projects` 加列以后补上计数器：`UPDATE projects SET lastIssueNumber = COALESCE((SELECT MAX(number) FROM issues WHERE projectId = projects.id), 0)`。
- 迁移在外键关闭、行数核对的保护下执行，重建表不会少行，不用写 `vibench:removes-rows`。
- 在 `test/migration.test.ts` 里断言回填的每种情况：
  - 两个项目各自从 1 开始；
  - 同一时间创建的按 id 排；
  - 草稿是 `vibench/<number>`；
  - 有会话的是 `vibench/<id>`；
  - 有 worktree 的等于 `issue_worktrees.branch`；
  - 计数器等于最大序号，没有 Issue 的项目是 0。

**HTTP 类型**（`packages/http`，单独提交，提交说明写明原因）：

- `Issue` 加 `number: number`（项目内序号，从 1 开始，不会变）和 `taskBranch: string`（这个 Issue 的任务分支）。
- `IssueGlance.dependencies` 的每一项加 `number`。
- `PushNotice` 的 attention 里 `issue` 改成 `Pick<Issue, 'id' | 'number' | 'title' | 'errorText'>`。
- 活动的 `IssueEditValues.dependsOn` 每一项加 `number?: number`。旧快照里没有这个字段，活动不回填。
- `agent.ts`：
  - `AgentIssue` 加 `number`，以及 `dependsOn: { number: number; title: string; status: … }[]`；
  - 新增 `AgentIssueListItem { number; title; status; current: boolean }`，`current` 表示是不是凭据所属会话的 Issue。

**API 版本**：

- `API_VERSION` 在提交时的当前值上加 1（现在是 12 → 13；同期如果别的工作已经加过，就在那个值上再加 1）。
- 更新 `apps/server/src/http/api-contract.ts`，在根目录运行 `pnpm api:contract --record --base HEAD`。
- `packages/connection/fixtures/push.ts` 的 attention 示例加上 `number`。

**CLI 版本**：`apps/cli/package.json` 的 `version` 从 0.7.0 升到 0.8.0，`pnpm --filter @vibench/cli build`。

### 逻辑变动

#### Server：序号与任务分支

- `domain/issues.ts`：
  - 新增 `nextIssueNumber(tx, projectId): number`：`UPDATE projects SET lastIssueNumber = lastIssueNumber + 1 WHERE id = ? RETURNING lastIssueNumber`，用 drizzle 的 `sql` 写。放在 `domain/queries.ts` 或 `issues.ts` 里导出，`dev-to-live.ts` 也要用。
  - `createDraft` 在插入前调用它，写入 `number` 和 `taskBranch: \`vibench/${number}\``。
  - `dependencySnapshots` 多选一列 `number`。
  - 新增 `issueByNumber(tx, projectId, number)`，找不到时返回 undefined，给 agent API 用。
- `domain/worktrees.ts`：
  - 删掉 `taskBranch(issueId)`。
  - `placementForStart` 依次用 `issue.taskBranch`、`${issue.taskBranch}-2` …… `-20` 发 `worktree.create { mode: 'new' }`。遇到 `worktree_branch_exists` 或 `worktree_path_exists` 换下一个名字，其他失败立即按 `createFailed` 报错。
  - 成功后在插入 `issue_worktrees` 的同一个事务里，如果实际分支不等于 `issue.taskBranch`，就更新 `issues.taskBranch`，并推送 `issue.updated`（沿用这里已有的推送方式）。
  - `createFailed` 里 `worktree_branch_exists` 的文案改成「`vibench/N` 到 `vibench/N-20` 都已被占用」，提示到终端里清理。
- `domain/sessions/service.ts`：合并会话的标题改用 worktree 记录里的 `branch`。`prompts.merge` 已经在 `mergeValues` 里读了 `worktree.branch`；会话标题直接从同一事务的 worktree 视图取实际分支，避免为了内部标题扩充预览响应。
- `domain/sub-device.ts`：`SubDeviceContext` 的 `issueId` 换成 `branch`，`composeSubDeviceAppend` 直接用它。组装 context 的地方传 `issue.taskBranch`。
- `domain/sessions/delivery.ts`：`probeDelivery` 用 `requireIssue(...).taskBranch`。
- `domain/views.ts`：`toIssueView` 输出 `number`、`taskBranch`。
- `domain/workbench.ts`：依赖那次查询多选 `number`。
- `domain/push.ts`：`noticeFor` 带上 `issue.number`。序号只占几个字节，不参与缩短。
- `cli/dev-to-live.ts`：
  - `addDraft`（`project:import`）：用 `nextIssueNumber`，任务分支是 `vibench/<number>`。`importIssues` 已经按导出的顺序逐个加，序号也就按这个顺序。
  - `syncIssues`：已经在 live 里的行（同一个 id）保留 live 的 `number` 和 `taskBranch`，不拿 dev 的值去比较或覆盖。新加的行用 live 项目的 `nextIssueNumber`，任务分支是 `vibench/<新序号>`。dev 的 Issue 由 `issuesOf` 按 `createdAt, id` 排好，序号顺序和来源一致。
  - `createProject`：复制 dev 的项目行时把 `lastIssueNumber` 设成 0，由随后加入的 Issue 重新编号。

#### Server：Agent 读同项目的 Issue

- `domain/agent-api.ts`：
  - 现有的五个读函数改成接受 `(tx, asking: SessionRow, issueId: string, …)`，按传入的 `issueId` 读。旧路由传 `asking.issueId`，行为不变。
  - `agentSessions` 里的 `current` 仍是 `row.id === asking.id`，读别的 Issue 时自然全是 false。
  - `agentPlan` 里各版的 `sessionIndex` 用被读的那个 Issue 的会话来算。
  - 错误文案带上序号：「#12 没有第 3 条会话」「#12 还没有 plan」；读自己的 Issue 时也带上它自己的序号。
  - `agentIssue` 加 `number` 和 `dependsOn`。
  - 新增 `agentIssueList(tx, asking)`：凭据所属会话的项目里全部 Issue，按 `number` 从小到大。
  - 新增 `resolveIssue(tx, asking, number)`：在 `asking` 所属 Issue 的项目里找这个序号，找不到抛 404 `issue_not_found`，消息是「这个项目没有 #N」。用新的错误码，CLI 才能把它和旧 Server 的 `not_found` 分开。
- `http/agent.ts`，在现有路由旁边新增：

  | 新路由 | 对应的旧路由 |
  |---|---|
  | `GET /issues` | 无（列出项目里的 Issue） |
  | `GET /issues/:number` | `/issue` |
  | `GET /issues/:number/sessions` | `/sessions` |
  | `GET /issues/:number/sessions/:index` | `/sessions/:index` |
  | `GET /issues/:number/sessions/:index/messages?last=N` | `/sessions/:index/messages` |
  | `GET /issues/:number/plan?version=N` | `/plan` |

  - `:number` 要求是正整数，否则 400 `invalid_request`，解析方式照 `sessionIndex`。
  - 附件：`GET /issues/:number` 也像读自己的 Issue 一样，调 `SessionService.issueAttachments` 把被读 Issue 的附件投递到调用者会话所在的设备，给出本机路径。`issueAttachments` 现在接收会话，改成接收「投递到哪台设备」和「哪个 Issue」两个参数。
  - 写路由不动。
- `domain/session-note.ts`：`sessionNoteValues` 加 `issueNumber`。`domain/prompts.ts`：
  - `SESSION_NOTE_DEFAULT` 第一行改成 `You are session #{{sessionIndex}} of Vibench issue #{{issueNumber}} ({{issueId}}): {{issueTitle}}`。
  - `SESSION_NOTE_VARIABLES`、`SESSION_NOTE_SAMPLE` 加上 `issueNumber`。
  - 合并、Code Review、验收和会话模板的变量（`mergeValues`、`reviewIssueValues`、`acceptanceIssueValues`、`templateValues` 及各自的变量表）也加上 `issueNumber`。这些默认文本不改。
  - 用户自己改过的提示词保持原样。
- `domain/agent-access.ts` 的 `cliUsage`：
  - 开头那句改成：读这个 Issue，也能按序号读这个项目里的其他 Issue；只有下面列出的写命令会改动东西，而且都只作用于这个 Issue。
  - 命令表加 `vibench issues`、`vibench issue <N>`，以及 `sessions`、`session`、`plan` 的 `--issue <N>`。
  - 写明序号写成 `12`，不带 `#`（shell 会把 `#12` 当注释）。
  - 内容和 CLI 的 `USAGE` 保持一致。

#### Dispatcher

- `apps/dispatcher/src/commands/worktree.ts`：默认路径改成 `join(worktreeRoot, basename(repo.path), branch.slice(branch.lastIndexOf('/') + 1))`，同步改函数注释。
- `packages/protocol/src/commands.ts` 里 `path` 字段注释改成同样的规则。只改注释，不改 schema，不加 `PROTOCOL_VERSION`。和 `packages/http` 一样单独提交。
- 改完要重启 dev 的 dispatcher（`process-compose process restart dispatcher`）才生效。live 要等用户决定部署以后才生效，在那之前 live 新建的 worktree 目录名还是 `vibench-12`，分支已经是 `vibench/12`。

#### CLI（`apps/cli`）

- `args.ts`：
  - `Command` 加 `{ kind: 'issues'; json }`。`issue` 加 `number: number | null`；`sessions`、`session`、`plan` 都加 `issue: number | null`。
  - `vibench issue [<N>]` 接受一个位置参数；`--issue <N>` 加进 `VALUE_FLAGS`，只允许用在 `sessions`、`session`、`plan` 上。
  - `<N>` 接受 `12` 或 `#12`（去掉开头的 `#`），必须是正整数，否则以 2 退出。
  - 写命令带 `--issue` 是用法错误。
  - `USAGE` 开头一句和命令表同步改，并写明不要带 `#`。
- `main.ts` 的 `route()`：
  - 没给序号的命令走旧路径；给了序号的走 `/agent/v1/issues/<N>…`。
  - `issues` 走 `/agent/v1/issues`。
  - 新路由都是 GET，升级后照常重新执行。
- `client.ts`：`issue_not_found` 按 Server 的消息原样报错，退出 1。旧 Server 的 `not_found` 仍报「Server 版本较旧」。
- `render.ts`：
  - `renderIssue` 首行改成 `Issue #${number} (${id}): ${title}`。旧 Server 没有 `number` 时退回原来的 `Issue ${id}: ${title}`。
  - 有依赖时在状态后面列 `Depends on: #3 标题 (status), …`。
  - `renderSessions`、`renderSession`、`renderMessages`、`renderPlan` 的标题行写明是哪个 Issue（例如 `Sessions of issue #12`），会话号仍是 `#n`。读自己的 Issue 时也这样写，没有 `number` 时省略。
  - 新增 `renderIssueList`：每行 `#N  status  title`，自己的那行标 `[this issue]`。
  - `--json` 原样打印，`issues` 去掉 `{ issues }` 外层。
- `apps/cli/AGENTS.md`：
  - 「写命令」一条里的「其余五个只读」改成实际的数目。
  - 补一条：读别的 Issue 走新路径，以免旧 Server 静默返回自己的 Issue。
  - 补一条 `#` 被 shell 当注释的坑。

#### Web（`apps/web`）

- 新增一个小组件 `IssueNumber`（放在 `components/`），渲染 `#12`，颜色比标题弱、`tabular`，按 `apps/web/DESIGN.md` 选字号。凡是显示标题的地方，都在标题前面放它：
  - `IssueHeader`（展开和收起两种状态）
  - `useIssueCrumbs`：面包屑和 `UpLink` 写成 `#12 标题`
  - `IssueCard`、`IssueSummary`（看板卡片、拖动浮层、项目页列表）；拖动手柄的 `aria-label` 改成 `拖动 #12 标题`
  - `WaitingBlock`、`IssueLists` 的三个列表
  - `IssueMeta` 的 `Dependencies`，以及 `IssueCard` 里未开始卡片的依赖
  - 依赖选择的每一行
  - `prompt-fields.tsx` 预览下拉框的选项：`项目 · #12 标题`。`PreviewIssue` 加 `number`
  - 活动里依赖的变动：快照里有 `number` 时显示 `#N 标题`
- **依赖选择**（`pages/IssueFormPage.tsx`）：
  - 在勾选列表上面加一个筛选输入框。输入纯数字或 `#` 加数字时按序号精确匹配，其他内容按标题包含（不分大小写）筛选，清空后显示全部。
  - 已勾选的项即使被筛掉，也仍然算已选。
  - `DependencyOption` 加 `number`；`use-issue-submission.ts` 提交时拍的选项快照也带上 `number`。
- **通知**：
  - `lib/push-notice.ts` 的 `attentionDisplay` 标题改成 `#12 标题`，`isAttention` 检查 `number` 是数字。
  - `use-attention-alerts.ts` 的 `alertTitle` 改成 `项目 / #12 标题`。
- **标签页标题**：
  - 新增一个 hook，Issue 页和 Workbench 选中某个 Issue 时，把标题设成 `#12 标题 · Vibench`。
  - Workbench 原来的待关注数前缀 `(3) ` 保留在最前面：`(3) #12 标题 · Vibench`。两处要并成一个来源，以免互相覆盖。
  - 离开页面时恢复。
- **任务分支显示**：`WorktreeCard.tsx` 的草稿说明、`DeviceSelector.tsx`、`prompt-fields.tsx` 改用 `issue.taskBranch`。`DeviceSelector` 现在只拿到 `issueId`，需要多传任务分支。
- **Storybook**：
  - `src/storybook/fixtures.ts` 的 `issue()` 加 `number`、`taskBranch` 的默认值，按调用次数递增，以免所有 Issue 都是 #1。
  - FakeServer 的 `fake-server/projects.ts` 的 `createIssue` 按项目递增分配；`fake-server/workbench.ts` 的 `glanceOf` 给依赖带上 `number`。
  - `fake-server/prompts.ts` 里手抄的 `cliUsage`、`SESSION_NOTE_DEFAULT`、`SESSION_NOTE_VARIABLES` 跟着 Server 改。
  - `test/support/items.ts` 的 `issue()` 也加上这两个字段。
  - 用完整标题按无障碍名称查找的断言（例如 `WorktreeColumn.stories.tsx` 里 `findByRole('heading', { name: '登录接口' })`）要跟着改。

#### 文档

在同一个提交里更新：
- `kb/docs/glossary.md`：新增「序号」词条；「任务分支」改成 `issues.taskBranch`、新的是 `vibench/<序号>`。
- `kb/docs/server-api.md`：
  - Issue 的字段、worktree 一节（分支、目录、冲突后缀、`worktree_branch_exists` 的含义和处理）、合并标题的例子
  - 子设备交付的分支
  - `/agent/v1`：范围、新路由、`issue_not_found`、凭据理由的改写
  - 会话说明和提示词的变量
  - 推送 notice
- `kb/docs/dispatcher-protocol.md`：默认路径的规则。
- `kb/docs/worktrunk.md`：分支和目录的写法。现在的目录不再等于 `{{ branch | sanitize }}`，删掉「可以配置成一致」的暗示。
- `kb/docs/multi-device.md`：「在子设备上执行」里的分支名。
- `kb/docs/agent-messages.md`：会话说明一条。
- `kb/docs/web/` 里讲 Issue 头部、卡片、依赖选择和通知的文档。用 `grep -rn "依赖\|通知标题\|Issue 标题" kb/docs/web` 找到对应段落。
- `kb/docs/storybook.md`：如果写了 fixtures 的约定，跟着改。
- 根目录 `AGENTS.md` 的 CLI 一行「只看得到当前会话所属的 Issue」改成「能按序号读同一项目的 Issue」。
- `apps/server/AGENTS.md` 里 `agent-api.ts` 的描述同样改。

改完用 `grep -rn "vibench/<Issue\|vibench/<issueId>\|vibench-iss\|vibench/iss_\|只看得到当前会话\|reads this issue only" kb/docs AGENTS.md apps/*/AGENTS.md apps/*/src packages` 检查有没有漏掉的地方。

### 实施步骤

全程在主 checkout 里做。dev 组的 Server 一改代码就重启并执行迁移，所以第 2 步一定要按「迁移」一节的顺序来。每一步先写行为测试，再实现。

- [x] 1. **HTTP 与连接契约**：按「数据变动」改 `packages/http`（`Issue`、`IssueGlance`、`PushNotice`、活动快照、`agent.ts`）和 `packages/connection/fixtures/push.ts`，`API_VERSION` 加 1。单独提交，说明原因。这一步之后整个仓库的类型检查会报错，在下面几步里修完。
- [x] 2. **表结构与迁移**：列名沿用现有数据库的 camelCase（`taskBranch`、`lastIssueNumber`），不另引入 snake_case。
  - 在 `test/migration.test.ts` 写回填断言；
  - 在 `tmp/` 的拷贝上生成迁移、手工补上回填，在 `data/dev.sqlite` 的拷贝上演练；
  - 先放迁移目录，再换 `schema.ts`；
  - `createDraft`、`nextIssueNumber`、`dependencySnapshots` 同时改好，测试：两个项目各自编号、改标题不变号、计数器不重复使用（手工删一行后再建）。
- [x] 3. **导入**：`dev-to-live.ts` 的三处，测试写在 `test/dev-to-live.test.ts`：`project:import` 接着编号且保持顺序；`sync-dev` 不覆盖已有行的序号、新行接着编号；`--fresh-data` 从 1 开始。
- [x] 4. **任务分支**：
  - worktree 冲突重试并回写 `taskBranch`；
  - 合并标题读记录里的分支；
  - 子设备说明和交付探测读 `taskBranch`。

  测试：新 Issue 是 `vibench/N`；假 Dispatcher 对 `vibench/N` 返回 `worktree_branch_exists` 时用 `vibench/N-2`，Issue 的 `taskBranch` 和推送都跟着变；20 个都被占用时报错；有 worktree 的旧 Issue 重建时仍传原 `path`；旧的子设备 Issue 仍是 `vibench/<id>`。
- [x] 5. **视图与推送**：`toIssueView`、workbench 的依赖、`noticeFor`；`test/push-hosted.test.ts` 和共用示例一致。更新 `api-contract.ts`，运行 `pnpm api:contract --record --base HEAD`。
- [x] 6. **Agent API**：新路由和 `agent-api.ts` 的改造；`test/agent-api.test.ts` 里「只能读自己的 Issue」改成：
  - 能读同项目别的 Issue；
  - 读不到别的项目的序号（404 `issue_not_found`）；
  - 列表按序号排、`current` 只标自己；
  - 别的 Issue 的 plan 版本的 `sessionIndex` 按它自己的会话算；
  - 写路由仍只作用于自己的 Issue。

  会话说明和 `cliUsage` 的默认文本改动，连同 `session-note.test.ts`、`session-naming.test.ts`、`side-sessions.test.ts` 里手抄的文本一起改。
- [x] 7. **Dispatcher**：`worktree.ts` 的默认目录名；`test/worktree.test.ts`、`test/dispatcher.test.ts` 里的期望路径改成 `…/iss_…` 或新的序号写法，并加一条带后缀分支的用例。改 `packages/protocol` 的注释并单独提交。重启 dev 的 dispatcher。
- [x] 8. **CLI**：`args.ts`、`main.ts`、`client.ts`、`render.ts` 和 `test/support/fake-server.ts`（加上新路由，`issue_not_found` 用 Server 的真实错误码）。`test/commands.test.ts` 覆盖：
  - 新命令和 `--issue`、`#12` 和 `12` 等价；
  - 非法序号、写命令带 `--issue` 时以 2 退出；
  - 旧 Server 返回 404 `not_found` 时报「Server 版本较旧」；
  - 旧 Server 不带 `number` 时首行退回旧格式；
  - 新的首行。

  现有 `client.ts` 的错误处理已满足 `issue_not_found` 原样报错和旧 Server 兼容，无须修改；会话与 plan 的文本输出额外读取 Issue 来打印所属序号，JSON 响应结构不变。升版本号，`pnpm --filter @vibench/cli build`。
- [x] 9. **Web**：`IssueNumber` 组件和各处显示、依赖筛选、通知、标签页标题、任务分支显示；Storybook 的 fixtures 和 FakeServer。按「测试与验证」在对应的故事里加断言。
- [x] 10. **文档**：按「文档」一节改，跑一遍 grep 检查。
- [x] 11. **收尾**：
  - 改到的包各跑一次 `pnpm test`，加上根目录的 `pnpm typecheck`；
  - 按「测试与验证」用 `pnpm stack` 走查；
  - 提交（`packages/*` 的改动在第 1、7 步已经单独提交）。

  不要部署 live；部署、重启 live 的 dispatcher 都由用户决定。

### 测试与验证

**自动测试**（对应 PRD 验收标准）：

| 验收标准 | 测试 |
|---|---|
| 新建 Issue 序号相邻、各项目从 1 开始 | Server：issues 的行为测试（经 `test/support/harness.ts` 的 `createIssue`） |
| live 已有 Issue 部署后有序号、按创建先后连续；之后接着编 | `test/migration.test.ts` 的回填断言；迁移后新建一个，序号等于最大值加 1 |
| 改标题、启动、结束、重新打开不变号 | Server：对同一个 Issue 做这几件事后读 `number` |
| 导入接着编号、顺序一致 | `test/dev-to-live.test.ts` |
| 各位置显示 `#序号 标题`；依赖可按 `12`、`#12` 找到 | Storybook：Issue 页头部、Workbench 头部和侧栏卡片、看板卡片、项目页列表、首页三个列表、依赖列表、依赖选择（输入 `12`、`#12`、标题片段、清空，各断言一次）、面包屑。每个故事至少断言一处 `#N` |
| 推送通知能看到序号 | `apps/web/test/push-notice.test.ts`、`sw-handlers.test.ts`；Server 的 `test/push-hosted.test.ts` |
| Agent 读自己的、读别的、列表、不存在的序号 | Server 的 `test/agent-api.test.ts`；CLI 的 `test/commands.test.ts` |
| 写操作仍只作用于自己的 Issue | Server：用 A 会话的凭据交接力、交结论，只改 A 的 Issue；CLI：写命令带 `--issue` 被拒 |
| 新 worktree 是 `vibench/N` 和 `…/<仓库目录名>/N` | Server 的 `test/worktree-start.test.ts`（分支）；Dispatcher 的 `test/worktree.test.ts`（目录） |
| 分支被占用时用 `vibench/N-2` 并显示出来 | Server 的 `test/worktree-start.test.ts`（`taskBranch` 回写和推送）；Storybook 的 worktree 卡片显示 `issue.taskBranch` |
| 已有 worktree 的 Issue 仍在原处 | Server：迁移后的 worktree Issue 重建时传原 `path` |
| 子设备分支 | Server：新 Issue 的子设备说明里是 `vibench/N`，迁移进来的已开始 Issue 是 `vibench/<id>` |

**真实走查**：改了 Server 的会话逻辑和 Dispatcher，所以按 `kb/docs/acceptance.md` 用 `pnpm stack`（不用 dev 组）走：

- 步骤 1（登录）、3（添加 git 仓库）、4（创建 Issue）：新建两个 Issue，Web 上显示 `#1`、`#2`，依赖选择里输入 `1` 能找到 #1。
- 步骤 6（回合结束）：首条消息和预览仍然逐字一致。会话说明的第一行是 `You are session #1 of Vibench issue #2 (iss_…): …`。
- 加做 worktree Issue：
  1. 把 #2 设成 worktree 启动，用 `git -C <仓库> branch --list 'vibench/*'` 确认有 `vibench/2`，`git worktree list` 里目录是 `<stack 的 worktree 根>/<仓库目录名>/2`。
  2. 在仓库里手工建一个 `vibench/3` 分支，再新建并以 worktree 启动 #3：实际分支是 `vibench/3-2`，目录是 `…/3-2`，Issue 页显示 `vibench/3-2`。
- 加做 CLI：在 #2 的会话里，让 claude 用这次编译的 CLI（照 `kb/docs/e2e-scenarios.md` S20 的做法，用本次编译的二进制，不用 HOME 下的那份）依次运行：
  - `vibench issues`
  - `vibench issue 1`
  - `vibench sessions --issue 1`
  - `vibench issue 99`

  核对输出：列表有 #1 #2 #3、自己标 `[this issue]`；读 #1 的首行是 `Issue #1 (iss_…)`；99 报「这个项目没有 #99」。
- 截图和命令输出存到 `tmp/2026-11-06-issue-numbers/`。

**多设备**：子设备的分支改动只在 Orbit 在线时做实机测试（先用 `GET /api/devices` 确认）；不在线就只跑自动测试，并在总结里写明没做实机。

**不碰 live**：迁移只在 dev 库的拷贝和 stack 上演练。live 部署时 Server 会先自动备份再迁移，由用户决定什么时候部署。

### 风险与待定

- **会话也叫 `#n`**：首页同一行里会同时出现 Issue 的 `#12 标题` 和会话的 `#2 planning`。这次不改会话的写法；用户觉得容易混，再改成「会话 2」之类，单独做。
- **子设备分支没有冲突检查**：两套 Vibench 共用同一个主设备仓库，或者重建过数据库后，子设备 Issue 的 `vibench/N` 可能和别的 Issue 留下的同名分支撞上。子设备说明让 Agent「分支已存在就接着用」，于是它会在别人的分支上继续工作。ssh-gate 拒绝非快进推送，不会覆盖别人的提交。worktree 那样的后缀重试要在第一次开始时查主设备上的分支，这次不做；真遇到了再记到 `kb/known-issues.md`。
- **启动中断留下的孤儿 worktree**：`worktree.create` 的回执丢了（Server 重启、超时）时，原来是报 `worktree_branch_exists` 让用户清理；现在会直接用 `vibench/N-2`，留下一个没人管的 `vibench/N` worktree。很少见，`server-api.md` 里写明这种情况和清理办法。
- **`#12` 被 shell 当注释**：输出首行写明 Issue 序号，帮助里写明不要带 `#`，但 Agent 仍可能读错一次。
- **凭据可读的范围扩大**：见「方案」第 8 条，用户已确认。
- **live 的 Dispatcher 要更新**：目录名的新规则要等 live 部署、Dispatcher 换上新二进制以后才生效。在那之前 live 新建的 worktree 目录是 `vibench-12`，分支已经是 `vibench/12`。
- **从 dev 导入 live**：`import-dev`、`sync-dev` 只读 dev 库、不迁移它。dev 库要先被新版 Server 迁移过（dev 组运行一次即可），否则读 `number` 列会失败。
- **API_VERSION 并发**：同期别的工作也可能加 `API_VERSION`，提交前看一下当前值和 `contracts/api-history.json`，只追加。
