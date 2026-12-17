---
created: 2026-12-16
tags:
  - coordinator
  - artifact
  - storage
---

# Artifact 版本、保留期限和存储统计

**状态**：用户已认可（Q125）。2026-12-16 按评审报告（A76）、Q134–Q136 和 Q138 修订，2026-12-17 改定编号规则。V1、V1b、V2、V3 和两份设计稿已完成，S1 在做，都还没有发布。调查的全部数字在 `tmp/2026-12-16-artifact-storage/plan.md`（A64），评审在 `tmp/2026-12-16-artifact-plan-review/review.md`。

## PRD

### 背景

- 一份规划或设计稿常要改几版，每次提交都换一个新编号。截至 2026-12-16 23:45，live 有 200 次提交，其实是 155 个文件，其中 30 个交过多次。Worker 每次要手写「A58 取代 A57」，用户点开旧消息也看不出有没有更新的。
- Artifact 存在 Server 的数据库里，永久保留，没有清理。
- 用户看不到 Vibench 自己占了多少空间。`~/.vibench` 当天从 6.4 GB 涨到 11.5 GB，磁盘剩 42 GB。涨得最快的是设备会话库，5 天从 1.4 MB 涨到近 1 GB；升级和手工备份有 6.5 GB。

### 目标

同一个文件不管改几版，都是同一个 Artifact。过期的 Artifact 自动清理。用户随时能看到空间用在哪里、什么在涨。设备会话库不再快速变大。

### 用户已定

| 问题 | 决定 |
|---|---|
| 编号（Q117，2026-12-17 改定） | 第一版 `A5-1`，之后 `A5-2`、`A5-3`。Agent、工具参数和程序记录一律带版本；不带版本的 `A5` 指最新版，只用在网页左栏和人写的文字里 |
| Q118 怎么算同一个 | 同一个 Coordinator 里路径相同，自动算下一版，换 Worker 也算 |
| Q119 设备会话库 | 瘦身：不存截图原图，原始事件保留期从 30 天改为 7 天 |
| Q138 设备会话库的迁移备份 | 只留最近一份，并进瘦身 |
| Q120、Q135 顺序 | 版本 → 到期清理 → 存储页面 → 瘦身，之后才发布后台任务详情（原 T62，现 T78） |
| Q121 Artifact 保留多久 | 2 个月，可以通过 env 改 |
| Q122–Q124 怎么清 | 从 Coordinator 结束时起算，清全部版本，只清内容、留下编号和记录 |
| Q136 Antigravity（agy） | 它的原始记录同期纳入存储页面 |

### 分期

| 顺序 | 期 | 内容 |
|---|---|---|
| 1 | [Artifact 版本](artifact-versions.md) | 编号、自动算版本、网页上切换版本 |
| 2 | [Artifact 到期清理](artifact-retention.md) | 保留 2 个月，到期清掉内容 |
| 3 | [存储页面](storage-page.md) | 按设备分类显示占用和增长 |
| 4 | [设备会话库瘦身](device-store-slimming.md) | 不存截图原图，缩短保留期，迁移备份只留最近一份，收回空间 |

到期清理紧跟版本，是因为它用到版本那一期改的表和接口。它不拖慢存储页面：最早结束的 Coordinator 是 12-09 结束的，2027-02-07 才会第一次清掉内容。

### 各期都不做

- 不做存储页面上的「自动清理」设置。看过真实增长后再定。
- 不删 Agent 自己的会话记录（`~/.claude`、`~/.codex`、`~/.gemini`），只统计。
- 除了设备会话库的迁移备份（Q138，在瘦身那一期），不清理别的备份。存储页面会把它们列出来。
- 不把左栏的 Artifact 改成按 Worker 分组。那是[单独的待办](../../todo.md)，用户没有同意并进来（决定 D2）。
- 不比较两版的差异。以后要做，可以在查看器的版本切换旁边加。

## Tech Design

### 需要先出设计稿的界面

流程：design 先只做 `mockups/`。这次修订提交之后，再由它们更新规划里界面的部分：V0 改 `artifact-versions.md` 和 `artifact-retention.md`，S0 改 `storage-page.md`。

| 界面 | 要不要设计 | 要定什么 |
|---|---|---|
| 左栏的 Artifact 一条 | 要 | 版数怎么写，以前分开编号的同一文件怎么收在一起。已定：不折叠，也不列旧版，旧版在查看器里换（Q139） |
| 查看器 | 要 | 版本切换放哪里，怎么和现有的「上一个 / 下一个」区分，「有更新的版本」怎么提示，手机上怎么放 |
| 文字和回复下面的编号 | 要，随上面一起 | 指向旧版的编号要不要有标记 |
| 内容已清理的 Artifact | 要，随上面一起 | 左栏和查看器里的样子和文案，含「旧版已清理、新版还在」。文案不写天数，见 [artifact-retention](artifact-retention.md) |
| 问题卡 | 不要 | 沿用现在的文件标签，只是不再同时出现新旧两版 |
| 存储页面 | 要，整页 | 桌面和手机的布局、分类和增长怎么画、计算中、离线、算不出来、缺一天的样子，菜单入口 |
| 设备会话库瘦身 | 不要 | 没有界面变化 |

### Task

每个 Task 自己负责验证。范围和验收的细节在各期规划里。

| 代号 | Task | 依赖 | 范围和验收 |
|---|---|---|---|
| V0（T52） | 设计：版本切换和已清理的样子 | 规划认可 | `mockups/`，以及两份规划的界面部分 |
| S0（T53） | 设计：存储页面 | 规划认可 | `mockups/`，以及 `storage-page.md` 的界面部分 |
| V1（T66） | 版本：后端、提示词、接口 | 无，T50 已合入 | [artifact-versions](artifact-versions.md) 的 V1 |
| V1b（T76） | 编号一律带版本，修改 V1 | V1、S1 | [artifact-versions](artifact-versions.md) 的 V1b |
| V2（T77） | 版本：网页 | V1b、V0、T61 | [artifact-versions](artifact-versions.md) 的 V2，含「已清理」的显示 |
| V3（T68） | Artifact 到期清理 | V1 | [artifact-retention](artifact-retention.md) 全部 |
| S1（T69） | 存储统计：协议、设备、Server | V1 | [storage-page](storage-page.md) 的 S1 |
| S2（T70） | 存储页面：网页 | S1、S0 | [storage-page](storage-page.md) 的 S2 |
| L1（T73） | 设备会话库瘦身 | S1、S2 | [device-store-slimming](device-store-slimming.md) 全部 |
| T78 | 后台任务详情（[另一份规划](../2026-12-16-background-wait.md)的 T62，内容不变） | T61、V2、L1 | 见那份规划 |

编号在修订时重建过：原来的 T54–T59 和 T62 已作废，依次换成上表的编号。T71、T72 因 Q138 又重建成 T73、T74；T67、T74 因编号规则改定又重建成 T77、T78。

发布按用户定的顺序：V1、V1b、V2、V3 一次，S1、S2 一次，L1 一次，后台任务详情最后。S1 排在 V1b 前面合入，会跟着第一次发布上线，这没有影响，存储页面上线时就已经有几天的数据。

### 能不能同时做

| | 能不能同时做 | 原因 |
|---|---|---|
| V1、V1b 和 S1 | 不能 | `packages/http`、`API_VERSION`、Server 迁移。依次是 V1、S1、V1b |
| V1、V1b 和后台任务详情 | 不能 | `workers/events.ts`、`board.ts`、`reads.ts`、提示词的 `worker.ts` 和 `board.ts`、`packages/http`、`API_VERSION`、Server 迁移 |
| S1 和后台任务详情 | 不能 | 协议、`PROTOCOL_VERSION`、`API_VERSION`、Server 迁移 |
| L1 和后台任务详情 | 不能 | `packages/sessions/src/ingest.ts`。L1 不加设备库迁移，协议也不变 |
| V2 和 T61、后台任务详情 | 不能 | `apps/web/src/lib/coordinator-thread.ts`。依次是 T61、V2、后台任务详情 |
| V1 和 T61、T64 | 能 | V1 在 `apps/web` 只补测试数据 |
| V2、V3、S1 之间 | 能 | V3 和 S1 都在 `apps/server/src/runtime.ts` 加一个定时，后合入的一方对上 |
| V1b 和 T51 | 能，要对上 | 见下 |

标「不能」的几行都已由 Task 的依赖保证。

**V1b 和 T51（[Thread 文字导出](../2026-12-16-thread-inspect.md)）会撞文件**：两者都改 `packages/prompts/src/coordinator/worker.ts`，以及 `packages/prompts` 的导出和 `packages/coordinator/AGENTS.md`。两者互不依赖，后合入的一方同步 master 并负责对上：

- T51 写「submitted A1」时，直接用记录里存的编号，不自己拼。旧记录里的裸编号写成 `A1-1`，和给 Agent 的其他文字一致。
- T51 读旧库时，缺的列填 `null`。V1 加的 `version` 为 `null` 时当作 1，读 live 的旧库才不会出错。

### 共用文件归谁改

| 路径 | 归属 |
|---|---|
| `packages/coordinator`（Artifact 相关）、`packages/prompts/src/coordinator` | V1 → V3（只加一个标记清理的函数）→ V1b |
| `packages/http`、`packages/connection`、`API_VERSION`、`apps/server/src/http/api-contract.ts` | V1 → S1 → V1b，依次改 |
| `apps/server/src/db/schema.ts` 和迁移 | V1 → S1，依次改。V3 和 L1 不加 Server 迁移 |
| `apps/server/src/domain/coordinators.ts`、`coordinator-views.ts` | V1 |
| `apps/server/src/domain/coordinator-files.ts`、`apps/server/src/config.ts`、`apps/cli/src/admin/config.ts` | V3 |
| `apps/web` 的 `Artifacts.tsx`、`CoordinatorFileViewer.tsx`、`CoordinatorWorkPage.tsx`、`parts.tsx`、`RecordDetail.tsx`、`RecapCard.tsx`、`QuestionSources.tsx`、`features/files/`、`coordinator-artifacts.ts`、`coordinator-thread.ts` | V2 |
| `apps/web` 的 `routes.tsx`、`DeckHeader.tsx` 和新的存储页面 | S2 |
| `apps/web` 的 Storybook 构造函数和测试数据 | V1 只补新字段的默认值，让类型检查通过；故事归 V2 |
| `packages/protocol`、`apps/dispatcher` 的新命令 | S1 |
| `packages/sessions` 的设备部分、`apps/dispatcher/src/session-store.ts` | S1 先加读取占用的函数，L1 再改存储和清理 |

### 风险

- **瘦身放在最后，期间设备会话库继续涨。** 如果每天都像 12-15、12-16 那么重，约每天 330 MB，一个月约 10 GB，磁盘现在剩 42 GB。存储页面发布前没有界面能看到，所以每次发布前用 `du -sh` 看一眼设备库。超过 5 GB，或磁盘剩余不到 20 GB 时，请用户决定要不要提前瘦身。
- **设备会话库每次迁移都留一份完整备份。** 瘦身那一期改成只留最近一份（Q138）。12-16 留下的 982 MB 就是最近一份，所以要等后台任务详情的迁移成功之后才会删掉。本规划里没有别的 Task 加设备库迁移。
- **到期清理会真的删内容。** 删之前升级备份里还有，备份轮换后就没有了。规则已由用户定下，V3 要在库的拷贝上验证过再合入。
- **发布会结束正在运行的会话。** 每次发布前照常先问用户。S1 升级协议，node 会自己升级；L1 不升级协议，node 要手动升或等下一次协议升级。Orbit 是独立主机，每次都要单独升级。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 实施步骤

- [x] 用户定下清理的 3 个细节，认可规划
- [x] 按评审报告修订
- [x] V0、S0 出稿，用户认可
- [ ] V1、V1b、V2、V3 合入并发布（都已合入，还没发布）
- [ ] S1、S2 合入并发布
- [ ] L1 合入并发布。旧数据改写完、Dispatcher 再重启一次之后，用存储页面核对瘦身前后的占用
- [ ] 后台任务详情合入并发布。这次重启正好能触发 L1 的文件整理，迁移成功后删掉 982 MB 的旧备份
