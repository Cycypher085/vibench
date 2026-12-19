---
created: 2026-12-18
tags:
  - projects
  - git
  - coordinator
  - onboarding
---

# 项目可以不是 git 仓库：非 git 项目只经 Coordinator 干活

## PRD

### 背景

现在添加项目必须选一个 git 仓库。用户在一台新 Mac 上装完 Vibench、加第一个项目时撞上了这条限制：不用 git 的人，或者本来就不是仓库的文件夹（尤其是文档类文件夹），根本加不进来。Vibench 已经可以给非开发者用，这条限制挡住的正是他们。

放开之前先查了影响（T106，证据见 `tmp/2026-12-18-non-git-projects/` 的 A73-1、A75-1）：

- 依赖 git 的功能几乎都挂在「Issue 单独开会话」这条路上：worktree、合并、变基、领先落后的观测、Reporter 读这一回合的提交、Code Review 和验证找提交。
- Coordinator 这一侧只有一处硬依赖：从 Deck 开 Coordinator 时会查一次是不是 git 仓库，不是就报错。回合前后的 git 观测、Worker 回报里的 git 一行、工作报告的提交，遇到非 git 目录都已经能自己隐去，不报错也不留空白。

曾考虑由 Vibench 自己给非 git 文件夹拍快照，让用户看见改了什么、能恢复。用户否了（D68）：多一整套机制，不值得。取而代之的做法是：**非 git 项目只经 Coordinator 干活，Issue 不能单独开会话**；看见改了什么，就靠对话里记下的每一步，并且把这个下限如实告诉用户。

### 目标

- 任何文件夹都能添加成项目，在上面开 Coordinator 干活。
- 非 git 项目里，Issue 能建、能交给 Coordinator 做，但不能单独开会话。界面在用户想启动的地方当场说清为什么、怎么办。
- 用户在加项目的那一刻就知道：改了什么在哪看、哪些看不到、改坏了不能恢复。
- 已有项目（全是 git 仓库）的行为不变。

### 功能与交互

**一、添加项目**（新界面的「添加 Project」对话框、旧界面的项目页，共用同一个表单）

- 路径一栏改叫「文件夹的绝对路径」，示例 `/Users/you/Documents/周报`。下面的说明改为：「所选设备上的路径。文件夹在 git 仓库里时，项目建在仓库的根目录。」
- 新界面没有项目时的空状态改为：「Project 是你 Mac 上的一个文件夹，可以是代码仓库，也可以是文档文件夹。添加之后，在这里写一句话就能开一个 Coordinator，也能随手记 Issue。」
- 选的文件夹**是 git 仓库的根目录**：和现在一样，加好就关掉对话框。
- 选的文件夹**在 git 仓库里、但不是根目录**：项目照旧建在仓库根目录。对话框不立即关，显示一行说明加「好的」：
  > 这个文件夹在 git 仓库 `<仓库根目录>` 里，项目建在仓库的根目录。
- 选的文件夹**不是 git 仓库**：项目建在这个文件夹本身。对话框不立即关，显示下面这段加「好的」。**不加确认框**，加完就是加了：
  > 这个文件夹不是 git 仓库。可以开 Coordinator 干活，Issue 要交给 Coordinator 来做，不能单独开会话。
  > Agent 改了什么只能在对话里看：直接编辑的文件能看到改动；用命令改的文件、Agent 派出的子 Agent 改的文件，不会列出来。改坏了 Vibench 没法帮你恢复。重要的文件夹先自己备份，或者在终端运行 `git init` 把它变成 git 仓库。
- **太大的位置直接拒绝**，不让加：
  - 个人文件夹本身（`~`）：「不能把整个个人文件夹作为项目：Agent 会有权限改动里面所有的文件。选里面一个具体的文件夹，例如 `~/Documents/周报`。」
  - 整块磁盘或系统文件夹（`/`、`/Users`、别的用户的个人文件夹、`/Volumes/<盘名>`、`/System`、`/Library`、`/Applications` 等第一层目录）：「不能把整块磁盘或系统文件夹（`<路径>`）作为项目：Agent 会有权限改动里面所有的文件。选一个具体的文件夹，例如 `~/Documents/周报`。」
  - 选的文件夹所在的 git 仓库就是整个个人文件夹（有人用 git 管家目录的配置文件）：「这个文件夹在 git 仓库 `~` 里，项目会建在仓库的根目录，也就是整个个人文件夹，所以不能添加。」
- 旧界面的项目列表里，原来显示分支名的位置，非 git 项目显示「不是 git 仓库」。

**二、开 Coordinator**

- 非 git 项目上开 Coordinator，和 git 项目一模一样，不报错。
- Coordinator 和它的 Worker 都被告知「这个项目目录不是 git 仓库，不要创建仓库，也不要用 worktree」。否则 Coordinator 的默认做法里有「建议后来的 Worker 用单独的 worktree」，Worker 可能自作主张在用户的文件夹里 `git init`，等于擅自改了用户的文件夹。
- 工作报告里提交那一行在非 git 项目上不出现（现状如此，不改）。「改动的文件」这一块以后再做。

**三、Issue 在非 git 项目里**

- Issue 照常能建、编辑、评论、改状态，能在 Deck 里选上交给 Coordinator，Coordinator 也能自己建 Issue、读 Issue。
- 新界面（Deck）本来就不能单独启动 Issue，不变。
- 旧界面里，所有单独开会话的入口，**原位换成同一段说明**，不给点「启动」：
  - Issue 页草稿头部的「启动」
  - 看板把 Issue 拖进 In Progress（拖不过去，松手处显示这段说明）
  - Issue 表单的「保存并启动」（「保存」保留）
  - 「新会话」
  - Issue 表单里「工作区：主分支（项目目录）/ worktree」这一组也不显示：非 git 项目没有这个选择。

  说明：
  > 这个项目的文件夹不是 git 仓库，Issue 不能单独开会话。开一个 Coordinator，把这个 Issue 交给它做；想单独开会话，先在「`<设备名>`」的终端运行下面这条命令，再回来启动。
  > `git init '<项目路径>'` 〔复制〕 〔去开 Coordinator〕

  「去开 Coordinator」打开这个项目的 Deck。
- 用户 `git init` 之后回到页面，入口恢复，不用重新添加项目。点启动时总是当场再查一次：页面上的判断过时了（比如刚把 `.git` 删掉），也不会放过去，Server 回同一段说明。

**四、看见 Agent 改了什么：产品的下限**

非 git 项目里，用户打开 Coordinator 页右侧的 Worker，看它的每一步：

| Agent 怎么改的 | 用户看得到 |
|---|---|
| Claude 的编辑、写文件 | 哪个文件；点开看到被替换的原文和替换后的文字（写文件是整个内容）。不是逐行对比 |
| Codex 改文件 | 哪些文件、加减几行；点开是逐行对比 |
| 命令（移动、删除、`sed`、格式转换、脚本写文件……） | 只有命令原文和输出。**改了哪些文件不会列出来**；脚本里写的文件，连命令里都看不出 |
| Claude 派出的子 Agent | 只看到派了一个子任务和它的回复，**里面每一步都不展开** |
| Worker 的回复 | Agent 自己说改了什么，没有核实过 |

改坏了 Vibench 没有办法恢复。上面「添加项目」那段话必须把这两点说出来（命令和子 Agent 改的看不见；不能恢复），**不许写得比实际好听**。

### 不做的事

- Vibench 自己的快照或备份（D68 否了）。
- 帮用户 `git init`，或在界面上提供「变成 git 仓库」的按钮。
- 在非 git 项目里让 Issue 单独开会话的任何变通。
- Coordinator 的默认角色（「实现代码改动」「看 diff、跑测试」）这次不改；只靠那一句事实让 Agent 知道没有 git。
- 工作报告的「改动的文件」块（以后一期）。
- iCloud 里只在云端的文件读不到（#136，KI-189），这次不处理。
- 设置向导里的文案和第一个 Coordinator 的默认请求：本 plan 只写明要改成什么（见 Tech Design「设置向导」），由 onboarding 那条线去做。

### 验收标准

1. 在一个不是 git 仓库的文件夹上添加项目成功，对话框显示「不是 git 仓库」那段话，话里明说命令和子 Agent 改的文件看不见、改坏了不能恢复。
2. 选 git 仓库里的子目录，项目建在仓库根目录，对话框说明了这一点；选仓库根目录，和现在一样直接关闭。
3. 选个人文件夹、`/`、`/Users`、`/Volumes/<盘名>`、`/Applications`，都被拒绝，提示说明原因并举出该选的例子。
4. 在非 git 项目上从 Deck 开 Coordinator 成功；Worker 能在文件夹里改文件；时间线和工作报告里没有报错、没有空块。
5. Coordinator 的 Router 和 Worker 都收到「不是 git 仓库，不要创建仓库，不要用 worktree」这句事实；这一轮之后文件夹里没有 `.git`。
6. 旧界面里，非 git 项目的 Issue 在草稿头部、看板、表单、新会话四处都看不到「启动」，原位是同一段说明，命令能复制，「去开 Coordinator」打开这个项目的 Deck。
7. 在那个文件夹里运行 `git init` 后刷新，旧界面的启动入口回来，能启动。
8. 绕过界面直接请求启动非 git 项目的 Issue，Server 拒绝，错误文字就是那段说明。
9. 已有的 git 项目：添加、开 Coordinator、启动 Issue、worktree 与合并照旧。

## Tech Design

### 方案

1. **Dispatcher 只报事实**：`repo.validate` 对任何存在的目录都成功，报告这个目录的真实路径和所在 git 仓库的根目录（不在仓库里就是空）。要 git 的命令（`repo.status`、`repo.changes`、`worktree.*`）对非 git 目录照旧报 `not_a_git_repo`。
2. **Server 判断**：存什么路径、拒不拒绝太大的位置、是不是 git 项目，都在 Server 上按 Dispatcher 报的事实判断。项目「是 git 项目」的定义：**所在 git 仓库的根目录正好是项目目录**。仓库根目录在更上层（用户之后在上层 `git init`），按非 git 对待，项目路径不跟着变。
3. **git 是观测，不是属性**：项目表存「最近一次查到是不是 git」和查的时间，只用来决定界面怎么画、给 Agent 的那句事实怎么写。**Issue 能不能开会话，以开会话那一刻实时查的为准。** 这次查到的结果顺便写回观测值。
4. **只拦两个入口**：Server 上开 Issue 会话只有 `startIssue` 和 `createSession` 两个入口。执行 plan、Code Review 和验证的跟进、合并、变基，都要先有一条 Issue 会话，拦住这两处就全拦住了。
5. **太大的位置在 Server 上拒绝**：按 Dispatcher 报的真实路径和设备的家目录判断，协议不加错误码。

被否决的备选：
- 影子快照（D68）。
- 把「是不是 git」存成项目的固定属性：用户 `git init` 之后还得重新添加项目。
- 在 Dispatcher 里判断太大的位置：Server 已经知道设备的家目录，放在 Dispatcher 要多一个协议错误码。
- 旧界面藏掉启动按钮，或点了再报错：入口分散在五处，用户要撞好几次才明白是同一件事。

### 数据变动

- `projects` 加两列：
  - `git`（integer boolean，not null，default 1）：最近一次查到是不是 git 项目。
  - `gitCheckedAt`（text，可空）：查的时间。

  已有行迁移后 `git = 1`、`gitCheckedAt = null`（已有项目都是 git 仓库）。改表前读 `apps/server/AGENTS.md`「迁移」，用 `pnpm db:generate` 生成，在 live 库的拷贝上 `pnpm migration:drill` 演练。
- `projects.path` 的含义改为「项目登记的文件夹：在 git 仓库里时是仓库根目录」，`schema.ts` 的注释照改。

### 接口变动

**协议（Server ↔ Dispatcher）**，`PROTOCOL_VERSION` 加一（写 plan 时是 43 → 44；T119 排在工作报告和 1.0.0 之后，以动手时的当前值为准，下文的 v44 同理）：

```ts
// repo.validate 的结果
{
  dir: string;              // 所给目录的真实路径（realpath）
  gitRoot: string | null;   // 所在 git 仓库的根目录（realpath），不在仓库里为 null
  currentBranch: string | null; // gitRoot 不为 null 时的当前分支；detached 或不在仓库里为 null
}
```

- 去掉原来的 `path`。目录不存在仍报 `path_not_found`。
- `repo.validate` 不再报 `not_a_git_repo`；`not_a_git_repo` 保留给 `repo.status`、`repo.changes`、`worktree.create` 等。
- 旧版 Dispatcher 握手时就因协议版本不一致被拒绝（4426），走现有升级流程，不另写提示。
- 顺序照根 `AGENTS.md`：先改 `fixtures/` 和测试，再改 zod 定义，再 `pnpm gen:schema`；`packages/protocol` 的改动单独提交。

**HTTP（Web ↔ Server）**，`API_VERSION` 加一（写 plan 时是 143 → 144；以动手时的当前值为准，下文的 144 同理）：

- `Project`（`packages/http/src/common.ts`）加 `git: boolean`，注释写明「最近一次查到的，只用来决定界面怎么画」。`path` 的注释改成和库一致。
- `POST /api/projects` 的成功结果不变（`Project`）。新加两个错误：
  - `400 path_too_broad`：太大的位置。中文 message 就是 PRD 里的提示，按三种情况给不同的话。
  - 原来的 `400 not_a_git_repo` 不再出现在这个接口上。
- 开 Issue 会话的两个接口（启动 Issue、新会话）新加 `409 project_not_git`。message 是 PRD 里那段说明，带设备名和 `git init '<路径>'`。
- 同时改 `apps/server/src/http/api-contract.ts`，在根目录运行 `pnpm api:contract --record --base HEAD`。

**提示词**：

- `deckCoordinatorBackground(project, cwd, device)`（`packages/prompts/src/coordinator/issues.ts`）加第四个参数 `git: boolean`。为 false 时在 `Vibench project: … on <device>.` 之后加一句：`The project directory is not a git repository. Do not create a repository or use worktrees in it.`
- 改前读 `kb/docs/agent-messages.md`，并在其中登记这句。

### 风险与待定

- **Coordinator 背景什么时候算**：`background` 回调在 `coordinators.ts:135`，从库里读项目名；每条 Router 会话启动（`packages/coordinator/src/control/router-harness.ts:107`）和每个 Worker 的第一条输入（`composer/first-input.ts:52`）各算一次。改成同时读 `projects.git`，用的是最近一次观测。开 Coordinator（`startDeck`）会先刷新观测，所以第一轮总是准的。之后用户 `git init` 了，下一次刷新观测前新开的 Worker 还会收到那句话。这可以接受：那句话只是叫 Agent 别做 git 的事。
- **提示词快照文件**：`packages/coordinator/test/messages/` 下的 Router 提示词快照，正被空闲提醒那条线（T98 / T109）改着，还没提交。背景这句如果进了这些快照，Server Task 要等那条线提交后再动这些文件。只改 `issues.ts` 和它自己的测试，就不碰。
- **启动时多一次往返**：`startIssue`、`createSession` 多一次 `repo.validate`。设备离线时照现有的离线错误处理（启动本来就要设备在线）。排队准入（`admitQueued`）不再查：能排队的一定是通过了启动的。
- **大小写不敏感的文件系统**：用户输入的路径和真实路径大小写不同，靠 Dispatcher 返回的 realpath 统一。比较家目录时也用 realpath。
- **已有会话**：一个 git 项目后来删了 `.git`，已经有的 Issue 会话照旧能发消息、恢复。这次只拦新开的。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `apps/dispatcher/src/commands/repo.ts:6` `repoValidate`：先确认是目录，再 `git rev-parse --show-toplevel`。失败抛 `not_a_git_repo`，成功返回仓库根目录和当前分支。`repoStatus`（`:24`）和 `repoChanges`（`:120`）都先调它拿根目录。`repoCommits`（`:83`）自己探测，非 git 返回空。
- `apps/server/src/domain/projects.ts:103` `Projects.add`：发 `repo.validate`，失败原样报错，存仓库根目录，同设备同路径已存在报 `project_exists`。
- `apps/server/src/domain/coordinators.ts`：
  - `startDeck`（`:222`）调 `prepare(…, validateRepo=true)`，在 `:267` 发 `repo.validate`，`payload.path !== project.path` 报 `project_changed`。
  - `create`（`:205`）不查。
  - `background`（`:135`）给 `deckCoordinatorBackground` 传项目名、`cwd`、设备名。
- `apps/server/src/domain/issue-sessions/service.ts`：`startIssue`（`:399`）、`createSession`（`:538`）是开 Issue 会话的两个入口；`switchToWorktree`（`:1072`）用 `repo.status` 查未提交改动。
- `apps/server/src/domain/views.ts` 的 `toProjectView` 把行映射成 `Project`，Deck 的 `scope.ts` 和旧界面的 `issue-views/workbench.ts` 都用它。
- 会话包 `packages/sessions/src/turn.ts:46` 每回合查 `gitStatus`。非 git 时立即记成 `git: null` 放行，不用改。
- Web：
  - 添加表单 `AddProjectForm` 在 `apps/web/src/pages/ProjectsPage.tsx:264`，新界面的 `features/deck/AddProject.tsx` 复用它，成功即 `onDone` 关闭。
  - 项目列表分支在 `ProjectsPage.tsx:220`。
  - 空状态文案在 `features/deck/DeckPage.tsx:150`。
  - 旧界面启动入口：`features/workbench/use-lifecycle.ts`（草稿「启动」）、`pages/BoardPage.tsx`（拖进 In Progress）、`lib/issue-edit.ts` 和 `features/issue-form/IssueForm.tsx`（「保存并启动」、工作区一组在 `:680` 附近）、`features/session/NewSessionDialog.tsx`（新会话）。
  - 错误显示走 `components/panel.tsx` 的 `ApiFault`，以及 `components/desk-notice.tsx` 和看板的 `startNotice`。
- 设置向导：
  - `apps/web/src/lib/setup-guide.ts:172` 对 `not_a_git_repo` 给 `git init` 提示，`FIRST_ASK` 在同一文件。
  - `features/setup-guide/ProjectStep.tsx:47` 的引言说「Project 就是这台 Mac 上的一个 git 仓库」。
  - 故事 `SetupGuidePage.stories.tsx` 有 `ProjectNotGit`。
- 测试：
  - `apps/dispatcher/test/commands.test.ts:76`（非 git 报 `not_a_git_repo`）。
  - `apps/server/test/projects.test.ts:59`（非 git 不保存）。
  - `apps/e2e` 的 `pnpm stack new-dir` 能建非 git 目录。
  - `kb/docs/verification-steps.md` 第 2 步按「报错」写的。

### 逻辑变动

**Dispatcher**（`apps/dispatcher/src/commands/repo.ts`）

- `repoValidate` 返回 `{ dir: realpath(path), gitRoot, currentBranch }`。`rev-parse` 失败且 stderr 是「not a git repository」时 `gitRoot = null`；其他失败报 `git_failed`。
- 新增内部函数 `gitRootOf(path)`：要 git 的地方用它，不是 git 就抛 `not_a_git_repo`。`repoStatus`、`repoChanges` 改用它，行为不变。
- `apps/dispatcher/scripts/e2e-real.ts:216` 按新结果改。

**Server**

- `domain/projects.ts`：
  - `add` 存 `gitRoot ?? dir`。
  - 在插入前调新的 `broadPath(saved, home)` 判断太大的位置，抛 `path_too_broad`，三种文字见 PRD。判断：组成部分 ≤ 1 层；`/Users` 和 `/Users/<任何人>`；`/Volumes/<盘名>`；等于设备家目录（realpath）。
  - 写入 `git = (gitRoot === saved)`、`gitCheckedAt = now`。
  - 返回的 `Project` 带 `git`。Web 靠「`path` 与输入不同」和「`git`」决定说哪段话：Server 不另加字段，Web 自己比较输入路径（展开 `~` 后）和返回的 `path`。
- 新增 `domain/project-git.ts`，放一个 `observeProjectGit(db, gateway, project, now)`：发 `repo.validate`，`dir !== project.path` 抛 `project_changed`，否则更新 `git`、`gitCheckedAt`，返回 `git`。`coordinators.ts` 的 `prepare` 和 issue-sessions 的两个入口都用它。
- `domain/coordinators.ts`：
  - `prepare` 的 `validateRepo` 分支改调 `observeProjectGit`，不再要求是 git。
  - `background` 读 `projects.git`，传给 `deckCoordinatorBackground`。
- `domain/issue-sessions/service.ts`：`startIssue`、`createSession` 在现有检查之后、开会话之前调 `observeProjectGit`。为 false 时抛 `409 project_not_git`，message 按 PRD，带设备名和 `git init '<路径>'`（路径照 Web 的 `quotePath` 规则加引号；这份规则在 Server 也写一份，或挪进 `packages/http` 之外的共享位置，由实现决定）。
- `domain/views.ts` 的 `toProjectView` 输出 `git`。
- `errors.ts` 不用改：两个新错误都是 Server 自己抛的 `AppError`。
- 迁移见「数据变动」。

**提示词**（`packages/prompts/src/coordinator/issues.ts`）：见「接口变动」。只改 `issues.ts` 和它的测试。

**Web**

- `pages/ProjectsPage.tsx` `AddProjectForm`：
  - 改标签、示例、说明。
  - 成功后，不是 git 或路径和输入不同时，切换成结果视图（那段话加「好的」，点了才 `onDone`）；否则照旧立即 `onDone`。
  - 列表里非 git 项目显示「不是 git 仓库」。
- `features/deck/DeckPage.tsx`：只改 `:150` 那一段空状态文案。
- 新组件 `features/issue/NotGitNotice.tsx`：PRD 的说明、可复制的命令、「去开 Coordinator」（`paths.deck(projectId)`）。
- 四个入口：取到项目的 `git` 为 false 时，不渲染启动按钮，原位渲染 `NotGitNotice`。
  - 看板：拖到 In Progress 时不发请求，在卡片处显示说明。
  - `IssueForm`：非 git 项目不显示工作区一组，提交时不带 `workspace: 'worktree'`。
- 收到 `project_not_git` 时（页面观测过时），`ApiFault` 和 `startNotice` 显示 Server 给的 message，并把这个项目的查询标为过时，让入口立即换成说明。
- Storybook 的 FakeServer：项目数据加 `git`；`startIssue` 和 `createSession` 对 `git: false` 的项目回 409。加两个故事：添加非 git 项目的结果视图；非 git 项目的 Issue 草稿页。

**设置向导**（交给 onboarding 那条线做，这里只写要改成什么）

- `features/setup-guide/ProjectStep.tsx` 引言：「Project 就是这台 Mac 上的一个文件夹，代码仓库或文档文件夹都行。下一步 Coordinator 会去读它，选一个你熟悉的，它说得对不对你一眼就能看出来。」路径一栏「仓库所在的文件夹」改为「文件夹」。
- 加好后的结果（`ProjectStep.tsx:65`）在非 git、或路径和输入不同时，显示和添加对话框同样的那段话。
- `lib/setup-guide.ts` 的 `projectFault`：去掉 `not_a_git_repo` 分支（不会再出现），加 `path_too_broad`，直接用 Server 的 message。
- `FIRST_ASK` 按 `guideProject` 的 `git` 选：
  - git 项目照旧。
  - 非 git 项目改为：「派一个 Worker 看一遍这个文件夹，告诉我里面有些什么、是怎么组织的。不要改任何文件。\n做完以后，告诉我 Coordinator 的配置文件在哪、现在每个角色用什么模型，再问我要不要改。」
- 故事：`ProjectNotGit` 改成「添加成功并显示那段话」，加一个 `path_too_broad` 的故事。

**文档**

- `kb/docs/glossary.md`：
  - 「项目」改为「登记在某台设备上的一个文件夹；在 git 仓库里时是仓库根目录。是不是 git 仓库是观测（`projects.git`），只有 git 项目里的 Issue 能单独开会话」。
  - 「项目目录」同步改。
  - 新加「非 git 项目」一行。
- `kb/docs/server-api.md`：「项目」一节写新的添加规则、`path_too_broad`；Issue 启动一节写 `project_not_git`。
- `kb/docs/dispatcher-protocol.md`：`repo.validate` 的新结果、v44。
- `kb/docs/agent-messages.md`：登记背景里的这句。
- `kb/docs/verification-steps.md`：第 2 步改写成「添加成功、显示那段话」，新加一步「非 git 项目开 Coordinator、Issue 启动入口换成说明」。

### 实施步骤

- [x] 1. 协议 v44 与 Dispatcher、Server、HTTP 契约与提示词：`repo.validate` 新结果、迁移、添加规则、观测、两个入口的拦截、`API_VERSION` 149、背景那句、对应文档（T119）。协议和 Server 放在一个 Task 里：分开的话两次提交之间 Server 是坏的
- [x] 2. Web：添加表单与结果视图、空状态、列表标记、四个入口的说明、错误显示、FakeServer 与故事、走查文档、对着真实 claude 的整条走查（T120，依赖 T119）。导出「非 git 项目加好后那段话」给设置向导复用
- [x] 3. 设置向导的文案和默认请求（T122，依赖 T119、T120，交给 onboarding 那条线）

### 测试与验证

每条验收标准对应的测试（新写的测试先见它失败一次）：

| 验收 | 测试 |
|---|---|
| 1、2、3 | Dispatcher `commands.test.ts`：非 git 目录返回 `gitRoot: null`；仓库子目录返回 `dir` 和 `gitRoot` 各自的真实路径；不存在报 `path_not_found`；`repoStatus`、`repoChanges` 对非 git 仍报 `not_a_git_repo`。Server `projects.test.ts`：非 git 存目录本身且 `git: false`；子目录存仓库根目录；家目录、`/`、`/Users`、`/Users/other`、`/Volumes/X`、`/Applications`、仓库根目录是家目录，都报 `path_too_broad` 且不入库。`broadPath` 加一组带固定种子的性质测试：随机生成路径，判断结果和「层数 ≤ 1、`/Users/*`、`/Volumes/*`、等于家目录」一致 |
| 4 | Server：非 git 项目 `startDeck` 成功并把 `git` 写成 false；`dir` 和项目路径不同时报 `project_changed` |
| 5 | prompts：`deckCoordinatorBackground` 在 `git` 为 false 时有那句、为 true 时没有 |
| 6 | Storybook 故事（`pnpm test:remote stories`）：非 git 项目的草稿页没有「启动」，有说明、有复制按钮 |
| 7、8 | Server：`startIssue`、`createSession` 对非 git 项目回 409 `project_not_git` 且没有建会话；对后来 `git init` 了的同一项目成功并把 `git` 写回 true |
| 9 | 现有的 Server、Dispatcher 测试不改断言照常通过；迁移演练确认已有行 `git = 1` |

**对着真实的 claude 走查**（改了协议和 Server 的会话入口，按根 `AGENTS.md` 写明）：在 `apps/e2e` 用 `pnpm stack`，不用 `dev` 组，Agent 用 Sonnet。按 `kb/docs/verification-steps.md` 走：

1. 第 1 步（登录）。
2. 改写后的第 2 步：`pnpm stack new-dir plain` 添加成功，显示那段话。
3. 第 3 步（git 仓库照旧）。
4. 新加的那一步：
   - 在 `plain` 上从 Deck 开 Coordinator，请它让 Worker 在文件夹里新建并修改一个文本文件。确认时间线、Worker 的每一步、工作报告没有报错和空块。
   - 结束后 `ls -a` 确认文件夹里没有 `.git`。
   - 去旧界面的 Issue 页、看板、表单、新会话，确认说明出现。
   - 在终端 `git init` 后刷新，确认入口回来。
5. 第 4 步起任挑一条 Issue 的完整流程，确认 git 项目不受影响。

截图和记录放 `tmp/<日期>-non-git-projects-verify/`。

收尾按根 `AGENTS.md` 的表：每个 Task `pnpm test:remote unit --changed`；Web Task 再跑 `pnpm test:remote stories`；类型检查在本机根目录 `pnpm typecheck`。
