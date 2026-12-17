---
created: 2026-12-09
tags:
  - deck
  - coordinator
  - issue
---

# Deck：以 Coordinator 为执行体的主界面

**已发布。** 2026-12-14，Issue 解耦和 Deck 随 `367e426c` 上线。每个 Project 的长期 Agent、Inbox、Routines 和输入框的 Bot 模式见[独立的 Bot 计划](../2026-12-14-bot.md)。

## PRD

### 背景

Vibench 原来以 Issue 和项目管理为核心：Issue 是工作的载体，记录、执行、审阅都在它上面，工作台 Workbench 也围着 Issue 转。Coordinator 做出来之后，用户发现它的效率更高：一句话开工，Router 把工作分给多个 Worker，要用户定的事集中成 Question。真正开展工作时，他更愿意开一个 Coordinator，而不是在 Issue 上启动会话。

所以产品的重心要换：以 Project 为核心，执行体是 Coordinator。Issue 变成轻的记录，记下想法和已知的问题。原来以 Issue 为核心的工作台让位给一个新的主界面，它适合 Coordinator 快节奏的工作方式。

讨论的全过程和每个决定的来由在 `kb/docs/coordinator/brainstorm-12.md`（D307 到 D367），用户开始时说的话在 `kb/docs/coordinator/brief-12.md`。

### 目标

用户打开 Vibench 看到的是 Deck，在这一个界面上能做两件事：

1. **执行**：写一句话或挑一个 Issue，一步开出一个 Coordinator；回到近期的 Coordinator 接着做；看到所有在等自己的事。
2. **记录**：看到已有的 Issue 和问题，随手记一个新的。

### 各期共用的概念

定义都在 `kb/docs/coordinator/foundation/`，这里不重复：

- `13-deck.md`：Deck、对象和关系、轻的 Issue、两个旁路的功能、三栏、开工、导航。
- `00-terms.md`「Deck 和 Bot」：术语表。

有一条准则各期都要守（D338）：**Coordinator 和 Issue 之间弱关联、零约束**。两者的关系只用于记录。遇到「要不要让两者互相约束」先对这一条。

### 分期

先解耦 Issue，再实现 Deck。两期分别验收，一起发布。

| 期 | spec | 做什么 | 依赖 |
|---|---|---|---|
| Deck | [deck](deck.md) | 主界面本身，没有 Bot 也完整：Project 的选择、轻的 Issue、一步开工、等你处理、近期的 Coordinator、统计；Coordinator 能建和关 Issue | Coordinator 的界面和机制完善；runtime-layering 做完 |
| 解耦 | [issue-decoupling](issue-decoupling.md) | 把看板和「Issue 执行会话」从 Issue 上解下来，各成一个旁路的功能。没有新功能 | runtime-layering 第 6 期（Issue 的会话改用会话包）之后 |

### 各期都不做的事

- **手机**。这一轮只有桌面。窄屏上打开根地址看到的还是原来的首页。
- **删掉 Issue 执行会话**。它解耦之后长期留着，只是不再往里加东西。
- **Coordinator 的 worktree 和合并**。另外的事，不在这份 plan 里。
- **Project 的健康状态**。不给 Project 一个灯或一句结论。
- **跨 Project 的 Coordinator**。

### 验收标准

1. 打开 Vibench 的根地址，看到的是 Deck；不选 Project 时是所有 Project 的内容，选了一个只看它的。
2. 在 Deck 上写一句话回车，进到一个已经把这句话交给 Router 的 Coordinator 工作页，中间没有别的步骤。
3. 在 Deck 上挑一个 Issue 开工，Coordinator 收到这个 Issue 的内容；之后 Issue 的动态里看得到是哪个 Coordinator 在什么时候开始对它工作。
4. Coordinator 把一个 Issue 关掉、再建两个新的，都不需要用户确认；Deck 上马上看得到。
5. Issue 主表上没有类别和执行的状态；看板和 Issue 执行会话照原样能用。

## Tech Design

### 跨期的关键决策

| | 决策 | 理由，和没选的 |
|---|---|---|
| K1 | Issue 和 Coordinator 是两种单位，关联是一张独立的关系表，只记录、不约束 | 没选「每个 Coordinator 都有 Issue」：那会让 Issue 重新成为每件工作的必经之路。没选「一个 Issue 同时最多在一个 Coordinator 里」：一个 Issue 可能分几个阶段，各由一个 Coordinator 做 |
| K2 | Coordinator end 时程序不动 Issue；Agent 自己建、关、重新打开 Issue，不经用户确认 | 没选「end 的确认里把带着的 Issue 标完成」：保持最大的自由度，它可以关一个再开两个 |
| K3 | 关联只在开工时记，工作中途不加减 | 没选「工作页上能加减、Router 有两个工具」：为漏带一个 Issue 加两个接口和两个工具不值得 |
| K4 | Issue 的状态只有 `open`、`done`、`dropped`，加一个 `planned` 标记；「在做」由关系表推出来 | 原来十种状态里有七种说的是执行走到哪一步，执行体换成 Coordinator 之后这些信息在 Coordinator 上 |
| K5 | 看板和 Issue 执行会话各自是旁路的功能：自己的表、自己的模块、自己的页面，Issue 主表不知道它们 | 功能照样丰富，核心的数据结构和逻辑不被拖累。没选「类别整个去掉」「旧路径最终删掉」 |
| K6 | Coordinator 包仍然不认识 Issue。关系表、Router 和 Worker 用的 Issue 工具都在 Server 这一侧 | `packages/coordinator` 不依赖 Issue、能从 Vibench 拆出去，这一点不变 |
| K7 | Bot 的运行机制见[独立计划](../2026-12-14-bot.md) | 保留原决策编号，便于追溯 |
| K8 | Deck 上能直接点的事不经过 Bot | 界面就是效率。Bot 是入口，指的是自动执行和发现归它管；用户自己精确地开 Coordinator 的路一直留着 |

### 各期之间的依赖

- **两期都在 runtime-layering 之后。** 它的第 5、6 期会把会话和 Issue 会话的代码整个改一遍，在那之前对着代码写的实现细节都会过时。
- **解耦紧跟 runtime-layering 第 6 期最合适。** 第 6 期动的是 Issue 会话的底层，解耦动的是 Issue 表这一层，那片代码刚被整个理过一遍。真正被第 6 期挡着的是 Issue 执行会话那一半；看板那一半技术上不依赖它，放在同一期是为了只对 Issue 表做一次不可逆的迁移。
- **Deck 和解耦谁先都行：**
  - Deck 先：先把 Web 和 Server 之间新的 Issue 结构定好（三个状态加 `planned`），Deck 照它做，Server 里先用映射（草稿是 `open`，已启动没结束的也是 `open`，完成是 `done`，取消是 `dropped`）。解耦之后在这个结构底下换存储，Deck 不用跟着改。好处是早点在真实的界面上验证方向。代价除了映射还有一处：现在结束一个 Issue 会停掉它所有的会话，Coordinator 或用户在 Deck 上关一个带着活动会话的 Issue 时怎么办要先定（[deck](deck.md)「风险与待定」）。
  - 解耦先：地基先理干净，Deck 直接建在新的表上，不用映射。代价是 Deck 晚一些。

### 实施步骤

- [x] 先解耦 Issue，再做 Deck。两期的 spec 已补齐。
- [x] 界面设计：照 [deck](deck.md) 的 PRD 画了三版，用户选了 A，改了八轮定稿（2026-12-10，D394 到 D405，`kb/docs/coordinator/brainstorm-14.md`）。画成的样子在 `kb/docs/coordinator/ui/04-deck.md`。同一天另画了一个信号楼主题（Web 的配色，D406 到 D408，`kb/docs/coordinator/brainstorm-15.md`、`ui/04-deck-signal.md`），和 A 并存。
- [x] Deck 使用工作页主题 A，不提供主题切换（D406）。
- [x] [deck](deck.md)（2026-12-14 签收，`b053aad8`，API 110，第 22 条的系统通知投递和点击直达由 11b 交付，`e7eb9cb2`，API 111，已在隔离环境验证，iPhone 真机待发布后验）
- [x] [issue-decoupling](issue-decoupling.md)（2026-12-13 代码完成并验证，真实 e2e 有 7 个原有失败，KI-167）

### 发布记录

2026-12-14，live 升至 `0.33.6-local.202612140156`，托管 Web 与 live 均为 `367e426c`、API 110。中转保持 `5efee69d`。升级前快照为 `20261214T015712.501Z-0.33.4-local.202612121805`，数据库从 87 条迁移升到 92 条，完整性检查通过，外键违规为 0。

托管包首次上传时权限为 `0600`，远端发布进程无法读取。核对 SHA-256 后以 `0644` 补发同一份公开静态包，公网入口及沙箱探活通过。

### 各期都要更新的文档

- `kb/docs/what-is-vibench.md`：产品的定义。两个核心的载体换了，多出第三样「发现」。由用户定稿。
- 根目录 `AGENTS.md`：第一句话对产品的描述；模块表里 Web 的说明；按 Issue 写的几条硬约束（主分支按 Issue 持有和排队、类别与状态分开）在解耦那一期挪到 Issue 执行会话的模块。
- `kb/docs/glossary.md`：Issue 的状态、类别、首页、Workbench 的条目；新词。
- `kb/docs/coordinator/prd.md` 第 7 节「以后」：执行与记录已纳入 Deck，发现归 Bot 计划。
- `kb/docs/coordinator/ui/01-home.md`：Coordinator 首页被 Deck 取代。`ui/02-work.md`：「新建后空的」不再是必经的一步，Home 上多了数字。
- `kb/docs/coordinator/foundation/`：`02-modules.md`（MCP 工具「定义和处理都在包里」，以后 host 也提供工具）、`04-mcp.md`（工具列表里没有 host 的工具）、`05-composer.md`（D304 写的选模型的位置是「新建后的空页面上」，换成输入框的「选项」）。
- `kb/docs/web/home-and-projects.md`、`kb/docs/web/workbench.md`。
- `kb/docs/server-api.md`、`kb/docs/agent-messages.md`（开工时那句固定的话、改状态工具的说明；读、评论、建草稿的工具在 [issue-access](../coordinator/issue-access.md) 先做）。

### 跨期的风险

- **两套执行路径并存的时间会很长。** Issue 执行会话长期留着，用户在 Deck 上同时看到两种来源的「等你处理」。两种分成两组显示（D372），点了各自到该去的地方。
- **Agent 能自己关 Issue**，没有用户确认这道关。关错了靠重新打开。实际用起来 Agent 关得对不对，要在真实项目里看了才知道，不对就在提示词里加「关之前先问」。
- **Deck 的统计。** 三样里只有工作量有现成的数据，第一版只上它（D378）。花费和 git 的事实要先加从设备到 Server 的数据和协议（[deck](deck.md)「风险与待定」），各自是之后的一步。
