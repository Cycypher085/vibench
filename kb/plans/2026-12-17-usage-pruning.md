---
created: 2026-12-17
tags:
  - testing
  - signal-box
  - cleanup
---

# 按真实使用情况删减旧代码和测试

> 状态：用户已全部答复（Q166–Q170，2026-12-17），五个 Task 已建（T98–T102）。把重测试放到测试机上跑是另一份规划（[T90](2026-12-17-remote-test.md)）。

## PRD

### 背景

开发已经转向 Coordinator，测试时间却主要花在旧版 Signal Box 上：

- `pnpm test` 的时间几乎由 Server 的测试决定。**Server 测试时间八成以上用在 Issue 会话上**，也就是从 Signal Box 启动 Agent 做 Issue 的那套流程。
- 这套流程现在很少用。新开的 Issue 会话（含自动写回报的），11 月 16 日那一周有 123 条，上周 21 条，本周到今天 3 条。
- 12 月 13 日以来的 196 次单元测试里，48 次有 Server 失败，其中 11 次的失败只出在本规划建议删的文件里。这里面也有开发途中的正常失败，日志分不开。

### 你说的术语

你想的多半是**生产环境覆盖率**（production coverage，也叫运行时覆盖率）。它和几种相近的手段容易混：

| 手段 | 回答什么 | 局限 |
|---|---|---|
| 测试覆盖率 | 测试跑到了哪些代码 | 和有没有人用无关。没人用的功能，测试覆盖率可以很高 |
| 生产环境覆盖率 | 真实使用时哪些代码执行过 | 最细，但有运行开销，错误处理这类少见的代码也会显示为“没用到” |
| 使用记录（feature usage） | 哪些页面打开过、哪些操作做过 | 只到功能这一级，但足够决定删不删一个功能 |
| 静态死代码分析 | 哪些代码没有任何地方引用 | 只能找出已经断开的代码。页面还在，它的代码就都算“有用” |

**建议用“使用记录 + 静态分析”。** 使用记录决定删哪个功能，删完再用静态分析清掉剩下的代码。生产环境覆盖率先不做：Server 编译成 Bun 的单个程序，据我所知 Bun 只在跑测试时能统计覆盖率（没有实测）。

### 已经查到的使用情况

数据来自 live 的数据库和访问日志（只读），从 11 月 3 日到 12 月 17 日。

| 功能 | 次数 | 最近一次 |
|---|---|---|
| 自定义会话模板、自定义提示词 | 0 | 从未 |
| Side Agent 设置（界面上叫「Reporter 的模型」） | 没有改过，一直用默认值 | – |
| Issue 在子设备上执行 | 0 | 从未 |
| Rebase 会话 | 1 | 11-18 |
| 自动合并 / 自动 Review | 1 / 2 个 Issue | – |
| 给 plan 写批注 | 1 | 11-06 |
| 搁置 | 2 | 12-01 |
| 额度用完后自动继续 | 3 | 11-19 |
| 合并会话 | 9 | 12-02 |
| 在 worktree 里做的 Issue | 13 | 12-02 |
| 排队 | 14 | 12-09 |
| 验证会话 | 15 | 11-30 |
| 执行 plan | 33 | 12-01 |
| 会话回报 | 145 | 12-16 |

现有记录有两个缺口：访问日志不含手机等经托管 Web 的访问，而且只留三个 10 MB 的文件，现在大约一天写满一个。

### 目标

1. Signal Box 的测试只守主流程，`pnpm test` 和 `pnpm test:stories` 明显变快。
2. 以后删功能有使用记录可查。
3. 确定不用的功能连同代码、测试一起删掉。

### 功能与交互

#### 第一步：删测试（已同意）

只删测试，不改任何功能。

| 范围 | 现在 | 删掉 | 留下 |
|---|---|---|---|
| Server 测试 | 1,289 秒，345 个文件 | 766 秒（59%），134 个文件，约 3.5 万行 | 523 秒，211 个文件 |
| Signal Box 的浏览器测试和故事 | 约 122 秒 | 约 108 秒，27 个测试文件和 116 个故事 | 21 个故事和两个启动、结束 Issue 的测试 |

上面是各条测试用时的累加，不是等待时间。**推算的等待时间**：`pnpm test` 从约 4 分钟降到约 2 分钟，`pnpm test:stories` 缩短约三分之一。按 12 月 16 日跑了 73 次单元测试算，那一天最多能省约 3 小时。

Server 删掉的部分：

| 内容 | 省下 | 为什么可以删 |
|---|---|---|
| `invariants-*` 62 个文件 | 367 秒 | 12 月 10 日底层重构时写的行为对照，重构已经完成 |
| 会话流程的细分支（33 个文件） | 179 秒 | 重启、打断、权限、旧会话等的少见组合，主流程另有测试 |
| 主分支占用、排队、合并的细分支（10 个） | 78 秒 | 同上 |
| 发给 Agent 的文字逐字快照（11 个） | 69 秒 | 改为在 `packages/prompts` 里直接核对文字，不用每次启动 Server |
| plan 审阅的细分支（2 个） | 37 秒 | 批注只用过 1 次，提交、发回、执行 plan 仍有测试 |
| 模板、自动接力、Reporter 和验证的细分支（13 个） | 35 秒 | 多数功能几乎没用过 |
| 新旧会话引擎对照（3 个） | 2 秒 | 旧引擎已经删掉 |

留下的测试守这些：

- **Signal Box 主流程**：新建并启动、发消息、回答提问、交 plan 和执行、结束、重启后恢复、排队、额度用完、worktree 的建立、合并和回收。
- **会丢数据的操作**：删除会话、删除验证、结束时提醒没合并的改动。
- **和 Coordinator 共用的部分**：Issue 本体、附件、评论、文件、推送、Agent 配置、设备、登录、隧道，一个都不删。

Signal Box 页面留下的故事：

| 页面 | 现在 | 留下 |
|---|---|---|
| Issue 页 | 64 | 6：工作中、等回答、等审阅 plan、草稿、已完成、回报 |
| 新建和修改 Issue | 15 | 4 |
| Workbench | 18 | 3 |
| 项目页 | 14 | 3 |
| Plan 审阅 | 18 | 3 |
| 首页 | 8 | 2 |

**代价**：Signal Box 的少见情况以后坏了，测试不会提醒，要等用到时才发现。

#### 第二步：记录使用情况（已同意）

- **记什么**：每天每个页面打开几次、每种操作做了几次，并区分本机网页、托管网页（手机）、命令行、Agent 的页面检查。
- **不记什么**：标题、内容、项目名、编号、地址参数和具体时刻。
- **存哪里**：只存在 live 自己的数据库里，不上传。
- **成本**：每次打开页面或操作多写一行计数，一年约几万行。
- **看结果**：运行一条命令，列出每个页面和操作的次数、最近一天，以及从没用过的。
- **观察多久**：发布后两周。添加设备、登录这类本来就少用的，不按次数判断。

#### 第三步：删功能

| 功能 | 决定 |
|---|---|
| Issue 在子设备上执行 | **删**。Issue 只在主设备上执行，Coordinator 不受影响 |
| 自定义会话模板 | 保留 |
| Rebase 会话 | 保留 |
| 自动合并、自动 Review | 保留 |
| Side Agent 设置（「Reporter 的模型」） | 保留，见下 |

**Side Agent 设置是什么**

- **在哪**：Signal Box 右上角菜单 →「提示词」→「Reporter」→「Reporter 的模型」（`/v1/prompts/reporter`）。界面上没有“Side Agent”这个名字。
- **做什么**：Issue 会话每做完一轮，Vibench 会另开一个只读的 Claude 会话（Reporter），整理总结、证据和产物。这里选它用哪个模型，默认是 Claude Sonnet 5.5。Coordinator 不用它。
- **用过几次**：Reporter 写过 145 份回报，都用默认模型。这个设置从没保存过。
- **删掉的影响**：回报照常，但模型固定为 Sonnet 5.5，想换只能改代码发新版本。能省的代码只有两百行左右。
- **决定保留**（Q170）：回报本身一直在用，哪天 Sonnet 5.5 下线或想省额度，就需要它。以后若整体删掉 Issue 执行会话，它会一起删掉。

**先观察两周**：plan 批注、搁置、Workbench、herdr、颜色和分类、`vibench import-issues`。

**先迁到新版再删旧页面**（你 12 月 16 日定过要迁）：设备、Agents、Issue 搜索、提示词、herdr。herdr 若两周内没人用，可以不迁直接删。

**Signal Box 整体**：只有它用的 Web 代码至少 2.8 万行，Server 的 Issue 会话约 1.1 万行，这才是大头。但 Deck 规划的决定 K5 写明 Issue 执行会话长期保留，要删得先改这个决定。

### 不做的事

- 不删 Coordinator、Deck 和两边共用的代码与测试。
- 不删 live 的历史数据，旧 Issue 和会话记录仍能查看。
- 不清理数据库迁移的测试，`kb/next-up.md` 已另有安排。
- 不动托管检查（`test:hosted`），它守的是中转、配对和安全。

### 验收标准

1. 删测试前后各跑一次 Server 覆盖率，和 Coordinator 共用的文件没有因此失去覆盖；有的话留下对应测试。
2. Server 测试累计用时降到约 520 秒，`pnpm test` 和 `pnpm test:stories` 有前后对比的实测时间。
3. 打开一个页面、做一次操作，各自的次数加一；经托管 Web 访问也计入；Agent 的页面检查单独计。
4. 使用记录里查不到任何标题、内容和编号。
5. 删掉的功能在界面、接口、命令行和文档里都没有残留入口，旧 Issue 仍能打开。

### 你的决定

| 问题 | 答复 |
|---|---|
| 测试删减清单（Q166） | 同意，含前后各跑一次全量单元测试、故事测试和 Server 覆盖率对比 |
| 使用记录，观察两周（Q167） | 加 |
| 五个功能删不删（Q168） | 只删「Issue 在子设备上执行」，其余保留 |
| Side Agent 设置（Q170） | 保留 |
| 整体删掉 Issue 执行会话（Q169） | 两周后再定 |

## Tech Design

### 方案

- **按文件删，不逐条改**。只有 Signal Box 的故事文件要在文件内删减。这样改动容易审，也容易恢复。
- **覆盖率只当护栏**：删之前和之后各跑一次 `bun test --coverage`，只比对 Coordinator 也会用到的文件。不设覆盖率指标，也不加进日常测试。
- **计数只看页面和写操作，不数 GET**。推送会让页面反复重读，Workbench 的 7,845 次读取说明不了有人在看。
- **不延长访问日志来代替计数**。日志含具体地址，又缺托管访问。
- **功能一个一个删，每个一次提交**，出问题可以单独撤回。

### 数据变动

新表 `usage_daily`：

| 列 | 内容 |
|---|---|
| `day` | 本机日期 |
| `entry` | 页面或路由的模板，例如 `page /v1/workbench`、`POST /api/issues/:id/start` |
| `source` | `local`、`hosted`、`client`、`session`、`agent_check` |
| `count` | 次数 |

主键是前三列。另在 `logins` 加一列，标记这次登录属于 Agent 的页面检查。删功能时先不删旧表和旧列，避免影响回滚和历史查看。

### 接口变动

- 新增 `POST /api/usage/pages`，请求体 `{ page, agentCheck?: true }`，只接受已知的页面模板，其他值拒绝。带 `agentCheck` 时，Server 给当前登录打上标记。
- 新增命令 `pnpm usage:report [--days 14]`（在 `apps/server`），只读数据库。
- 删功能时移除对应接口。这两类改动都要加 `API_VERSION`。

### 风险与待定

- **删错守共用代码的测试**。`deck/issue-reads.ts`、`waiting.ts`、`push.ts` 等都引用 Issue 会话的模块，所以用覆盖率核对。
- **等待时间是推算**，按累计用时的比例算出。之后 `apps/cli`（单独约 80 秒）会成为下一个瓶颈。
- **KI-174 会改变这些数字**。它让 Server 每条测试慢了约 5 倍，原因没查。两件事互不依赖，都做收益更大。
- **还在跑的执行**：live 里有 6 个 Issue 的执行仍标为进行中、1 个等验收，全部在主设备上。live 里也从没有会话跑在项目主设备以外，所以删子设备执行不影响它们，不用先处理。
- **区分 Agent 的页面检查**：由 Agent 的浏览器自己声明，不看通行密钥的名字，也不绑定密钥 ID（密钥重建后 ID 会变，还要用户维护配置）。`live-browser open` 在打开页面前往浏览器资料里写一个标记，Web 上报页面时带上，Server 标记这次登录，之后这次登录的页面和操作都算 `agent_check`。它只影响统计，不影响权限。没用 `live-browser` 打开 live 的 Agent 分不出来。
- **使用记录会漏掉离线时的操作**，不补报。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- 时间数据来自 12 月 17 日在测试机上全部通过的一次单元测试，和同一天的一次故事测试。
- Issue 会话在 `apps/server/src/domain/issue-sessions/`（11,195 行），外面约 38 个文件引用它。
- Web 共 129,343 行，其中只有 Signal Box 用到的至少 27,771 行（182 个文件），两边共用 37,617 行。
- 访问日志只由 `createWebEntry` 写（`apps/server/src/runtime.ts`），隧道请求直接进 `app.fetch`，所以没有记录。
- `kb/docs/storybook.md` 早就写着核心页面每页 3–4 个故事，Issue 页后来涨到 64 个。
- 分析脚本和完整清单在 `tmp/2026-12-17-usage-pruning/`，不提交。

### 逻辑变动

**Server 删除的测试文件**（`apps/server/test/`，省略 `.test.ts`）：

- `invariants-*`（62 个）、`agent-messages/*`（11 个，连同 `fixtures/agent-messages/`）。
- 会话流程：`old-sessions`、`session-kinds`、`session-note`、`session-naming`、`session-compact`、`session-goals`、`session-title`、`session-summary-view`、`side-sessions`、`restart`、`restart-resume-refused`、`answer-request`、`permission-request`、`request-tool-call`、`decline-response`、`interrupt`、`interrupt-order`、`stale-question`、`check-unanswered`、`tool-calls`、`launch-failure-race`、`background-watch`、`background-wait`、`codex-business`、`agent-business`、`clear-follows-claude-session`、`issue-session-rev5`、`issue-session-batch1-fixes`、`issue-session-start-defects`、`issue-tree`、`preview-start`、`attention-report`、`waiting-performance`。
- 主分支和合并：`main-branch-hold`、`to-merge`、`worktree-fast-forward`、`worktree-rebase`、`worktree-switch`、`worktree-missing`、`cross-device-plan`、`issue-admission`、`issue-admission-committed`、`issue-admission-preflight`。
- plan 审阅：`plan-review-requests`、`plan-as-issue-data`。
- 模板和接力：`session-templates`、`design-prompt`、`follow-up-note`、`follow-up-settings`、`reporter-follow-up`、`reporter-follow-up-config`、`reporter-design-template`。
- Reporter 和验证：`reporter-summary`、`reporter-runtime`、`reporter-plan-flow`、`verification`、`verification-data`、`verification-plan`。
- 引擎对照：`sessions-items-parity`、`sessions-launch-parity`、`sessions-recovery-parity`。

主流程由这些文件守：`session-flow`、`session-create`、`issue-session-*`（launch、commands、events、plans、reporter、surfaces）、`restart-auto-resume`、`issue-queue`、`usage-limit`、`attention`、`idle-watch`、`worktree-start`、`worktree-merge`、`worktree-end`、`issue-lifecycle`、`session-removal`、`verification-remove`、`reports`。`agent-api`（40.9 秒）是留下的最慢文件，命令行还在用它，先留着。

**`packages/prompts`**：为初始会话、回答提问、发回 plan、执行 plan、系统说明各加纯函数快照，替代 Server 的快照。同步改 `packages/prompts/AGENTS.md`、`test/catalog.test.ts` 的注释、`apps/server/AGENTS.md`、`kb/docs/agent-messages.md`、`kb/docs/server-api.md` 和 `scripts/residual-exemptions.ts` 里的引用。

**Web 删除的浏览器测试**（`apps/web/test/`，省略 `.test.tsx`）：`workbench-drag`、`scroll-follow`、`plan-artifact-embed`、`plan-annotator`、`plan-artifact-refs`、`issue-header-sweep`、`issue-header-busy`、`issue-header-busy-end`、`issue-back-restore`、`issue-block-nav`、`issue-info-breakpoint`、`new-session-goal`、`new-session-template-switch`、`new-session-handover`、`session-landing`、`session-title-line`、`session-prompt-layout`、`session-prompt-bound`、`form-dock-strict`、`form-dock-drag`、`board-card-link`、`board-dirty`、`plan-review-breakpoint`、`merge-start`、`old-home-resize`、`answer-busy`、`template-editor-undo`。留下 `issue-form-start`、`lifecycle`，以及两边共用的 `preset-picker`、`follow-end` 等。

**使用记录**：Web 在路由变化时上报页面模板。Server 在 `/api/*` 和 `/agent/v1` 的写请求成功后按路由模板计数，来源取自已有的登录信息。

### 实施步骤

A、B、C 可以同时做，D 在三者之后，E 最后。

- [ ] **Task A · 删减 Server 测试**（T98）。范围：上面的 Server 清单、`packages/prompts` 的快照和相关文档。独占 `apps/server/test/`、`packages/prompts/`、`kb/docs/agent-messages.md`。在 `apps/server/AGENTS.md` 写明 Signal Box 以后只给主流程加测试。保留的三个功能（自定义会话模板、Rebase、自动合并和自动 Review）各留至少一条主路径测试。完成标准：验收标准 1，以及标准 2 的 Server 部分。
- [ ] **Task B · 删减 Signal Box 的故事和浏览器测试**（T99）。范围：六个页面的故事文件、上面的 Web 清单、不再用到的演示数据、`kb/docs/storybook.md`。独占 `apps/web/test/` 和 `apps/web/src/storybook/`。完成标准：验收标准 2 的故事部分；留下的故事都能打开，Coordinator 的故事数量不变。
- [ ] **Task C · 使用记录**（T100）。范围：新表、页面上报、写操作计数、查看命令、`API_VERSION`，并在 `kb/next-up.md` 记一条发布两周后的复查。独占 `packages/http`、`packages/connection`、`apps/server/src/http/` 和 `apps/e2e/src/live-browser*.ts`。它的新测试写在新文件里，不碰 A、B 的文件。完成标准：验收标准 3、4。
- [ ] **Task D · 删除用户选定的功能**（T101，依赖 A、B、C）。范围：只有 Issue 在子设备上执行。一次提交，界面、接口、命令行、测试、文档一起删。只删 Issue 选择和使用子设备的部分，设备接入、授权和 Coordinator 用到的保留。协议里的 `repo.prepare` 留给 Task E 判断。别的独立主机没有查过旧数据，旧的子设备 Issue 要仍能打开，继续执行时明确提示不再支持。开始前再查一次有没有会话跑在子设备上。完成标准：验收标准 5。
- [ ] **Task E · 清理没有引用的代码**（T102，依赖 D）。范围：用静态分析工具（候选 knip）跑一次，人工核对后删除。已有两个待核对的文件：`components/ui/collapsible.tsx`、`features/workbench/issue-jump.ts`。完成标准：每项删除都写明为什么没有引用；工具不留在日常检查里。

两周后的复查交出一张使用表，再由用户定“先观察”的功能和 K5。

和 T90 的关系：它的 Task B 独占根 `AGENTS.md` 的「测试」一节和 `kb/docs/testing.md`，这里都不改。它的 Task C（T96，KI-174）现在只查原因。先做这里的 T98，合入后 T96 再改代码，并重测基线。

### 测试与验证

- Task A、B：前后各跑一次完整的 `pnpm test` 和 `pnpm test:stories` 来对比时间，用户已同意（Q166）。
- Task C：先写失败的测试，覆盖本机、托管、命令行和 Agent 检查四种来源、未知页面被拒、并发计数不丢。发布后在 live 上打开一个页面核对一次。
- Task D：每个功能删除后跑相关测试和类型检查，用含旧数据的库打开旧 Issue；改到会话逻辑的，按 `kb/docs/verification-steps.md` 走对应步骤。
