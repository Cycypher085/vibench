---
created: 2026-11-10
tags:
  - refactor
  - naming
  - submissions
  - files
  - reporter
  - schema
---

# 把 Agent 交上来的东西统一成「提交」，文件单独成一层

## PRD

### 背景

维护 Vibench 的人和 Agent 读这部分代码时，要在好几套名字之间来回换算。起因的整理见 [`kb/notes/naming-problem-snippet.md`](../../notes/naming-problem-snippet.md)，归结为三件事：

- **表是按已经停用的命令起名的。** 验收、Code Review、产物原来各有一条写命令，各建了一套表。Reporter 上线后写入只剩「回报」一个入口，三条旧命令已停用，三套形状却原样留着：回报生效时要拆成最多三份，写进两套几乎一样的表。
- **证据借住在「Issue 的 item」里。** item 是为 plan 设计的「有名字、有版本的文档」，产物也合适。证据每个文件永远只有第 1 版，名字还能重复，放进去只是为了复用文件的存储和下载地址。它实际属于某一次验收，却和产物平级挂在 Issue 下。
- **同一个东西每层一个名字。** 表里叫 submission，接口和页面代码里叫 batch，页面文字写「记录」和「版本 N」，命令行叫 record，术语表叫批次，列名叫 round。「版本」同时指 plan 的版本和验收的次数，「round」同时指验收的次数和一轮开发。

现在其他功能已经开发完，这次不受外部约束，按「怎样最清楚」重做这一块。

### 目标

一个概念从数据库到页面只有一个名字；Agent 交上来的东西只有一种存法；文件是什么，由谁指向它决定。之后再多一种要交的东西，加一个种类就行，不用再抄一套表。

### 各期共用的概念

改完之后只用下面这些词，文档、代码、提示词、页面一致。

| 词 | 代码里 | 指什么 |
|---|---|---|
| 提交 | submission | 一条会话在一个回合里、为一种目的交上来的东西。种类三种：验收（结论、报告、证据）、Code Review（结论、报告、证据）、产物（标题和一组产物文件）。一份回报生效时最多产生三条提交，每种一条。 |
| 序号 | number | 提交在同一个 Issue、同一种类里是第几条，从 1 起。页面上验收和 Code Review 写「第 N 次」。取代原来的 round 和页面上的「版本 N」。 |
| 文件 | file | 存下来的一个文件：不超过 1 MiB 存字节，更大的只记所在设备和路径。它本身没有类型。 |
| 角色 | role | 文件在一条提交里是什么：报告、证据、产物。「证据」「报告」不再是 Issue 的一种 item。 |
| 产物 | artifact | 要给用户看的工作产出，按名字区分、有版本，仍是 Issue 的 item。它的某一版和某条产物提交指向同一个文件。 |
| 回报 | session report | Reporter 交的那一份，先暂存、生效时产生提交。它是过程，提交是结果，两者不合并。 |
| 验收记录、Code Review 记录 | — | 只是页面上两个区块的标题，指该种类的提交列表。代码里不再有 record 这个词。 |
| 版本 | version | 只指 item 的版本：plan 的 V2、产物的第 3 版。不再指验收的次数。 |
| 一轮开发 | — | 沿用术语表的含义。代码里的 round 只指它。 |

### 分期

| 期 | spec | 内容 |
|---|---|---|
| A | [文件单独成层](file-layer.md) | 文件从「item 版本的附属」改成独立的一层，产物、证据、附件的字节都在这里。只动 Server 内部和数据库，接口、页面、命令行都不变。 |
| B | [统一成提交](unified-submissions.md) | 验收、Code Review、产物三种合成一种「提交」；证据从 item 里拿出来，变成提交里文件的角色；接口、命令行、页面代码和术语表统一用词；页面上「版本 N」改成「第 N 次」。 |

A 先做、先上线。B 建在 A 的文件层上，这样文件和提交的关联只迁移一次。

### 各期都不做的事

- 不改 Reporter 的流程，不改 `vibench report` 的参数：Agent 交回报的方式和现在一样。
- 不把回报和提交合成一个东西。
- 不改 plan 的版本、批注和审阅。
- 附件仍是 Issue 的 item，只是字节搬到文件层。
- 不改页面的布局和交互，只改 PRD 里写明的文字。
- 不删历史数据：升级前能看到的验收、Code Review、产物和每个文件，升级后都还在。

### 整体验收标准

- [x] 升级前后，同一个 Issue 的验收记录、Code Review 记录、产物区内容一致：条数、顺序、序号、结论、未生效标记、每个文件都能打开。
- [x] 升级后走一遍真实的开发、Code Review、验收：回报生效后三种提交都出现在页面上，文件能看。
- [x] 超过 1 MiB 的文件仍从它所在的设备读，设备离线、文件被改、文件不在时的提示和现在一样。
- [x] 删除会话、重跑独立验收（`acceptance:remove`）之后，这条会话的提交和文件一起消失，别的会话的不受影响。
- [x] 术语表、接口文档、Agent 的命令行帮助里，上面「各期共用的概念」之外的旧词（batch、record、round 指次数、upload 指产物提交）不再出现。

## Tech Design

各期的现状、改动和测试写在各自的 spec 里。这里只写跨期的决定、先后和各期都要注意的事。

### 目标模型

```
issues
 ├─ issue_items              有名字、有版本的文档：plan | artifact | attachment
 │    └─ issue_item_versions ─ fileId ─┐
 ├─ submissions              一次提交：kind = acceptance | review | artifacts
 │    │  number、sessionId、reportId、conclusion、verdict、confirmItems、title
 │    └─ submission_files ─── fileId ──┤  role = report | evidence | artifact | acceptance_plan
 ├─ files  ◄───────────────────────────┘  文件本身：字节，或设备上的路径
 ├─ session_reports          回报：暂存到生效的过程
 │    └─ session_report_files  暂存的文件，生效后清掉字节
 └─ issue_activities         动态
```

### 跨期的决定

- **先做文件层，再合表。** 文件的关联从「版本」换到「文件」只迁移一次。A 期不改接口，是一次只动 Server 的重构，可以单独上线、单独回滚；B 期一次改完接口、命令行和 Web，`API_VERSION` 只加一次（27 到 28）。
- **回报和提交分开。** 回报带着暂存、作废、被替换这些过程状态；Reporter 之前的旧数据没有回报；一份回报可以同时产生验收和 Code Review 两条提交，各自编号。所以提交用 `reportId` 指回报，不并进去。
- **按东西起名，不按动作。** submission 和 upload 原是两条已停用命令的动词。合并后只留 submission，它在英文里同时指「交上来的东西」，表名、活动名、`submittedAt` 都已在用。被否决的名字：batch（说不通「一批」带结论）、record（页面上指整张列表，命令行里指其中一条，代码里又早被 `recordActivity`、会话的 record file 占用）。
- **文件没有类型，角色在关联上。** 「证据」「报告」是文件在某条提交里的角色；「产物的一版」是 item 版本指向文件。同一个文件可以两种身份都有（一批产物里的文件就是）。
- **`round` 只留给「一轮开发」**（`domain/report-decision.ts` 的 `roundOf`）。提交的次序叫 `number`，和 Issue 的 `number` 同一个词。
- **历史数据只换形状，不改内容。** id 保留，序号保留，文件字节保留。迁移里用 CHECK 表核对行数，不相等就整个撤销。

### 各期的先后

- [x] A 期：[文件单独成层](file-layer.md)。上线后观察一段真实使用（至少跑过一次带证据和产物的回报），再开始 B 期。2026-11-10 和 #51 一起部署 `dd1c2bd1`；用户在 live 页面上检查了旧的产物、证据、报告、附件都能打开，当天决定开始 B 期（没等新的真实回报）。
- [x] B 期：[统一成提交](unified-submissions.md)。依赖 A 期的 `files` 表、`issue_item_versions.fileId` 和 `deleteUnreferencedFiles`。2026-11-10 部署 `6d008cd0`（托管 Web 同步，API 28，CLI 0.12.0）。

### 各期都要注意的事

- **迁移前先盘点 live。** dev 库里没有这部分数据。`tmp/submission-survey.sh` 是只读的计数脚本（`tmp/` 不进仓库，丢了按 A 期 spec 里列的项目重写）。读 live 的数据库或它的备份，每次都要先征得用户同意，并且只读拷贝，不直接碰 `.live/` 里的文件。
- **迁移按 `apps/server/AGENTS.md`「迁移」来**：对拷贝生成，`DROP TABLE` 和删行的语句写 `-- vibench:removes-rows`，搬数据的 SQL 每一种情况在 `test/migration.test.ts` 里有断言，上线前对数据库的拷贝演练。
- **两期都建议在 worktree 里做。** dev 的 Server 一改代码就重启并执行迁移，B 期中途根目录的类型检查也不会通过。是否开 worktree 由用户决定。
- **`packages/http`、`packages/connection`、`deploy/` 的改动单独提交**，提交说明里写原因。
- **上线都要先问用户**：`pnpm live deploy`，以及 B 期的托管 Web 发布。两期都改表结构，回滚要用部署前的备份替换数据库。
- **测试按改动跑**，全量只在每期收尾各跑一次。
- **文档**：A 期只改 `apps/server/AGENTS.md`。术语表和其余文档都在 B 期改，清单见 B 期 spec。做完后勾掉 `kb/todo.md` 里「理顺 Issue 条目和批次的命名」。

### 跨期的风险

- **live 是唯一的一份数据。** 两次迁移都会重写文件和关联。兜底有三层：迁移里的行数核对、启动时的自动备份、`pnpm live deploy` 的部署备份。
- **A 期上线后才发现文件层设计要改**，B 期的关联表就要跟着变。所以 A 期上线后先观察，再写 B 期的迁移。
- **这次不动的地方**：plan 专用的列（批注、决定、执行会话）仍在 `issue_item_versions` 上，产物和附件的版本用不到它们；回报（回报这件事）和报告（一个 Markdown 文件）在英文里都是 report，`session_report_files.role = 'report'` 这种写法还在。两处都没有造成这次要解决的问题，留着。
