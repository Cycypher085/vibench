---
created: 2026-09-30
tags:
  - plan-review
  - data-model
  - issue
  - attachments
  - requirements
---

# Plan 作为 Issue 上的数据：现状、用户的想法、要讨论和决定的事

整理给负责讨论和决策的会话（herdr tab `plan-data-model`，Fable）。整理的是统筹会话 `plan-review-plan`，它带完了 Plan 审阅（`kb/plans/2026-09-30-plan-review.md`）。"用户"开头的是用户 2026-09-30 的原意，"统筹会话"开头的是我的补充和推测。你有依据认为我说得不对，照你的判断来，并告诉用户。

> **2026-09-30 已讨论并定下**：两张表 `issue_items`、`issue_item_versions`，时间线那一行用一列指向版本。决定和开发计划在 `kb/plans/2026-09-30-plan-as-issue-item.md`，下面是讨论之前的状态。

这件事**还没有定**：用户说这"只是一个想法，还要再做一下讨论"。你的任务是和用户讨论、把设计定下来、写出开发计划，不是实现。

## 起因

Plan 审阅今天做完并在 dev 组里用真实数据走通了一轮：用户对自己的看板 plan 写了两条批注、发送，claude 改出第二版，时间线最下方出现一张新的 plan 卡片。用户分别打开两张卡片，看到的是各自那一版的内容和批注，符合预期。

用户由此问了两件事：

1. 两张卡片指向同一个文件，为什么打开是两个版本？是不是 Server 存了 plan 的全文、直接从数据库给前端，而不是读文件系统？
2. 希望页面上展示 plan 的版本：每张 plan 卡片有版本号，第一次是 V1，刚才新增的是 V2。

讨论版本号存在哪里时，用户看清了现状，提出了下面的重构想法。

## 现状（已对着代码和 dev 组的数据库核实）

### plan 从哪里来

- claude 在 plan mode 里请求退出时调用 `ExitPlanMode`，它的输入里有 `plan`（全文）和 `planFilePath`（文件的绝对路径，在 `~/.claude/plans/` 下）。实测 `input.plan` 与 plan 文件逐字相同，驳回后的第二次请求也一样（`kb/docs/claude-code-behavior.md` E6、E7）。
- **Server 用的是请求里的 `input.plan`，没有读文件系统。** 协议里有 `fs.read`，Plan 审阅没有用它。路径只用来显示。这是写 Plan 审阅计划时统筹会话定的，理由：不依赖 Dispatcher 在线；旧版本不会被覆盖。
- claude 每次都改写同一个文件。现在文件里只有第二版；第一版的全文只在 Vibench 的数据库里（claude 自己的会话记录里也有一份）。
- PRD 5.6 原来写"plan 内容一律以文件为准"，今天改写后是"内容取自请求本身"。用户在终端里直接改 plan 文件的情况、用户指定文件的 plan（PRD 5.6 的第二种来源，M3，要 Side Agent 判断）都还没有做。

### 存在哪里

表 `session_items`（`apps/server/src/db/schema.ts`）：会话的时间线，一行一条。列：`id`、`sessionId`、`seq`、`kind`、`toolUseId`、`requestId`、`data`（JSON）、`detail`（JSON）、`createdAt`、`updatedAt`。`kind` 有 `user_message`、`assistant_text`、`tool_call`、`request`、`turn_end`、`session_started`、`session_ended`、`interrupt`、`session_interrupted`。

一张 plan 卡片是 `kind` 为 `request` 的一行（提问卡片也是 `request`，靠 `data.toolName` 区分）。plan 那一行的 `data`：

| 字段 | 内容 |
|---|---|
| `toolName` | `ExitPlanMode` |
| `requestId` | 这次请求的 id；审阅页的地址、接口的路径都用它 |
| `state` | `pending` / `answered` / `cancelled` |
| `input` | claude 的原始输入：`plan`（全文）、`planFilePath` |
| `review` | 还没发出的批注草稿和整体意见：`{ annotations, comment? }`，等待中时可改 |
| `answer` | `{ kind: 'revise', annotations, comment? }`（批注发给了 claude）或 `{ kind: 'execute', sessionId }`（执行了，新会话的 id） |
| `detached` | 经历过 Dispatcher 重启：claude 那边的回调没了，批注改为作为消息发出（`kb/plans/2026-09-30-restart-resilience.md`） |

一条批注：`{ id, quote, start, end, comment, createdAt, updatedAt }`，`start`/`end` 是渲染后文本里的字符偏移（`kb/notes/2026-09-30-annotation-library-research.md`）。

所以现在"一版 plan"就是"一次 `ExitPlanMode` 请求"，plan 的全文、批注、发出的结果都挂在时间线的这一行上，没有独立的 plan 概念，也没有版本号。

### 接口和页面

- `GET /api/sessions/:sessionId/requests/:requestId`、`PUT …/review`、`POST …/revise`、`POST …/execute`（`apps/server/README.md`「审阅 plan」）。
- 审阅页 `/sessions/:sessionId/plans/:requestId`。小卡片在时间线上，标题只分"claude 给出了 plan"和"claude 改好了 plan"，由 Web 根据**已加载**的时间线条目判断（`apps/web/src/lib/plan-review.ts` 的 `planCard`）；时间线是分页的，这个办法不能用来算"第几版"。
- 一个 Issue 现在可以有多条会话（规划会话、执行会话），`IssueView.sessions`。

### dev 组里的真实数据

会话 `ses_01M3P6E5SEQZJKDBKCP12Q2EXH`（claude 会话 `14a1fb06-…`，看板 plan）：

| 条目 id | 状态 | plan 字数 | 路径 |
|---|---|---|---|
| 26 | 已回答，带两条批注（`answer.kind: 'revise'`），`detached` | 8650 | `~/.claude/plans/issues-issue-eventual-lemon.md` |
| 72 | 等待审阅 | 10796 | 同上 |

这条会话是用户正在用的：第二版在等用户审阅，**不要替用户回答、发送或执行它**。对照用的快照在 `tmp/2026-09-30-plan-review/user-revise/`。

## 统筹会话先前的提议（已被用户的想法取代，作为一个备选留着）

不改表结构，在 plan 请求那一行的 `data` 里加 `planVersion`（整数，从 1 开始）：Server 写入这一行时数一下这个 Issue 已有几个 plan 请求，加 1；旧数据用一条只更新 `data` 的迁移补上；Web 直接读它显示 V1、V2，审阅页可以切上一版、下一版。编号规则我建议"每次请求都算一版，包括已作废的，编了号不再变"，用户还没确认。

## 用户的想法（2026-09-30，原意）

- `session_items` 的目的很清楚：存会话过程中产生的各种类型的数据。
- **从产品角度看，plan 应该是一种专门附加在 Issue 上的数据类型**，所以数据层面值得重构。
- `session_items` 里的那一行**仍然保留，可以冗余**，因为它决定时间线怎么展示。但 **plan 走单独的逻辑**。
- 要有一张**专门记录 Issue 相关数据的表**，条目有类型，plan 是其中一种类型。plan 被更新时记录在这里：**版本和数据都存在这里，批注（标注信息）也放在这里**。批注不需要放在 `session_items` 里。
- 这只是一个想法，还要讨论。

## 用户之后想做的功能：附件区域（用户贴的原文）

> **附件区域新增**：如果 issue 已有 plan 文件，它会醒目地显示在详情上方，用户可随时点击查看。我们将新增一个附件区域，包含不同类型的附件：
> *   Plan 类型文件。
> *   验收资料类型文件。
> *   Issue 初始附加的截图或文本等。

用户说，上面设想的重构做完后，会对这个功能有帮助。所以新表不只是为 plan 设计的：它要能装下"附加在 Issue 上的、有类型的东西"，plan 是第一种。

## 统筹会话的理解和推测（请核对，不对就改）

- **意图**：把 plan 从"会话里的一次请求"提升为"Issue 的一份资料"。时间线回答"发生了什么"，Issue 的资料回答"这个 Issue 现在有什么"。版本号、在 Issue 页上方醒目地展示当前 plan、以后的验收资料和初始附件，都建在后者上。
- **推测**：用户说的"冗余"指时间线那一行继续存在并能独立渲染卡片，不要求它不再带 plan 全文；是存一份引用还是存两份全文，是要定的事。
- **推测**：请求的生命周期（等待、已回答、已作废、`detached`）属于会话，仍在时间线那一行上；plan 的内容、版本、批注属于 Issue 的资料。两边怎么对应（一版 plan 对应哪次请求）要定。

## 要讨论和决定的问题

下面是我能想到的，不全。关键的请用提问工具问用户，不要自己定。

1. **表和命名**。用户很在意命名（他专门确认了表名和字段名）。新表叫什么（例如 `issue_artifacts`、`issue_attachments`、`issue_documents`），类型字段叫什么、有哪些取值，界面上叫"附件"还是别的。
2. **一版一行，还是 plan 一行加版本子表**。版本号的规则：按 Issue 编号还是按 plan 文件编号；已作废的请求算不算一版；claude 原样重新提交同一份 plan 算不算新的一版；一个 Issue 里出现第二个 plan 文件怎么办。
3. **内容存哪里**。plan 全文存在新表，时间线那一行是保留全文（冗余）还是只存引用。以后的截图等二进制附件存数据库还是文件系统（Server 不碰用户的机器，但 Server 自己的数据目录可以）。
4. **批注放哪里**。新表的 JSON 字段，还是单独的批注表。草稿（`review`）和发出去的（`answer.kind: 'revise'`）怎么表示；"已执行"（`answer.kind: 'execute'`、新会话的 id）记在哪一边。
5. **以什么为准**。继续用请求里的 `input.plan`，还是读文件（`fs.read`），还是两者都记。用户在终端里直接改了 plan 文件时怎么办。用户的第 1 个问题问的就是这一点，他是否认为应该读文件，要问清楚。
6. **接口和地址**。现在的接口和审阅页地址都挂在 `sessions/:sessionId/requests/:requestId` 下。改成挂在 Issue 和 plan 版本下，还是两套并存。发送批注、执行仍然要落到具体的请求和会话上。
7. **迁移**。已有的 plan 请求（dev 组里至少上表两条和试用 Issue 的几条）要回填进新表。迁移必须照 `apps/server/README.md`「迁移」的三层保护做；dev 组的 Server 一改代码就执行迁移。
8. **和别的工作的先后**。
   - 用户那份看板 plan（等待审阅的第二版）执行时会重建 `issues` 表、加 `workflow_states`，也是一次迁移。两边的迁移谁先谁后要排。
   - "重启不丢会话"刚合入，`detached` 的 plan 请求走发消息的路径（`私有归档·2026-09-30-restart-resilience.md`）。
   - 工作区里有别的 agent 在做 `session-inspect`（`apps/server/src/cli/`），动手时注意不要带上别人的改动。
9. **范围怎么切**。这次只做数据重构加版本号，附件区域留到下一步；还是一起做。用户指定文件的 plan、验收资料、初始附件这次只要保证新表装得下，还是要做出来。
10. **PRD**。5.6（Plan 审阅）、5.9（决策记录）、5.12（页面）要跟着改；附件区域是新需求，PRD 里还没有。

## 你（讨论和决策的会话）要做的

1. 读：`AGENTS.md`；本文件；`kb/plans/2026-09-30-plan-review.md`；`私有归档·2026-09-30-plan-review-server.md`、`-web.md`；`私有归档·2026-09-30-restart-resilience.md`；`apps/server/README.md`「会话」「审阅 plan」「迁移」；PRD 5.6、5.9、5.12；`apps/server/src/db/schema.ts`、`src/domain/plan-review.ts`；`apps/web/src/lib/plan-review.ts`。
2. 和用户讨论。用户的习惯：要你把问题的前因后果讲清楚，再由他判断；欢迎你提出他没想到的方案和不同意见，推测要标明。关键的设计问题用提问工具问。
3. 定下来之后写开发计划到 `kb/plans/`，写法照 `kb/plans/2026-09-30-plan-review.md`（执行者、已经定下的事、两边共同遵守的约定、各自的步骤、完成的标志、不做的事）。需要改 PRD 的一并改。
4. 提交后告诉用户，**不要开始实现，也不要派 agent**，等用户决定。

约束：在当前 checkout 的 master 上，只写 `kb/` 下的文件，`git add` 写具体路径，不 push。只读地查 `apps/server/data/dev.sqlite` 可以（`sqlite3 -readonly`）。不读 `.live/`。live 暂时不考虑，开发和试用都在 dev 组。`AGENTS.md`、`kb/next-up.md` 需要改的写在计划里，由统筹会话改。
