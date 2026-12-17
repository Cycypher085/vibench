---
created: 2026-10-20
tags:
  - usage-limit
  - coordination
---

# 额度等待与自动继续：执行协调记录

本文由 Claude coordinator 编写，主计划是[额度等待与自动继续](2026-10-20-usage-limit-auto-continue.md)（下称"主计划"）。coordinator 只协调、审阅、维护共享文档，不实现也不运行应用。所有任务在当前 checkout（`/Users/alice/Code/vibench`，master）上串行执行，不建 worktree、不建分支，不发布 live。

下面"决策者"一栏写着 coordinator 的，都是没经用户确认的安排。执行者如果有异议，写进自己总结的「交给 coordinator」。

## 决定

| 问题 | 决定 | 决策者 |
|---|---|---|
| 执行者 | Astra（codex，`gpt-6-astra`，effort medium） | 用户 |
| 产品范围和行为 | 按主计划的 PRD，不重开讨论 | 用户（PRD 已确认） |
| Tech Design | 按主计划；调研发现做不到或与 PRD 冲突，停下来告诉 coordinator，不悄悄偏离 | coordinator 写，未经用户逐条确认 |
| 拆分 | A Server（含 HTTP 契约），B Web，C 真实回归验收；严格串行，前一项审完才派下一项 | coordinator：B 要按 A 的实际契约写，C 要验 A+B 合起来的结果 |
| B（Web）的执行者 | Claude Code（默认模型），包括 UI、假 Server、故事。用户先选了 Astra，派发前改成 Claude | 用户（2026-10-21） |
| 继续失败的收尾（A 实施前发现的冲突） | 自动和手动相同：认领之前的检查失败不动等待；认领之后的任何失败都转为出错，并清掉等待；手动的再把错误返回给接口调用者。已改主计划"方案"第 10 条、`service.ts` 一节和 A15 的测试 | coordinator，依据 PRD A15；采纳 A 的建议，补上了预检和离线 |
| B 让 mockups 的 switch 不再穷尽 | 授权 B 只补 `deed()` 的两个分支和 `OPERATIONS` 一句；mockups 的其余部分不动。t56 的原型已经做完（16a4ddd），这次报错是 B 改了共用类型引起的 | coordinator |
| 后续任务的执行者 | 从 D 起，所有任务都交给 Claude Code（默认模型） | 用户（2026-10-21） |
| C1（空闲会话的自动恢复被保护状态消息打断） | 这一批一起修，派 D；修完由 E 在真实环境复验 | 用户（2026-10-21） |
| 真实撞额度 | 不能按需触发，不为它造环境。合并后由 coordinator 在 `kb/next-up.md` 记一条"dev 下次自然撞到时核对" | 主计划 |

## 所有执行者先读

根 `AGENTS.md`、本记录、主计划全文、自己模块的 `AGENTS.md`。

- A 再读 `apps/server/AGENTS.md`（尤其「迁移」）、`kb/docs/server-api.md`、`kb/docs/dispatcher-protocol.md`、`kb/docs/claude-code-behavior.md`、`kb/docs/claude-safety.md`，以及调研笔记 `kb/notes/2026-10-20-usage-limit-auto-continue.md`。
- B 再读 `apps/web/AGENTS.md`、`apps/web/DESIGN.md`、`kb/docs/storybook.md`、`kb/docs/server-api.md`，以及 A 的总结。
- C 再读 `kb/docs/acceptance.md`、`kb/docs/stack.md`、`apps/e2e/AGENTS.md`、`kb/docs/e2e-scenarios.md`，以及 A、B 的总结。

## 共同约束

- **只做分派给你的任务**：不开始下一项，不改本记录。
  - 原因：后一项要按前一项审过的实际结果来写。
- **不开 helper tab，不派子 agent**：需要新的上下文就回报 coordinator，由 coordinator 派。
  - 原因：自己开的 tab coordinator 跟踪不到。
- **只 `git add` 自己改的文件**，不用 `git add .`、`git add -A`。
  - 原因：同一个 checkout 里可能有用户或别的会话未提交的改动。不还原别人的内容。
- **共享文件归 coordinator**：根 `AGENTS.md`、主计划的勾选、`kb/known-issues.md`、`kb/next-up.md`、`kb/todo.md`。
  - 要改的内容写进总结的「交给 coordinator」。
  - 模块文档和主计划指定的 `kb/docs/` 随代码一起提交。
- **`packages/http` 的改动单独提交**，提交说明写明原因（根 AGENTS.md 规定）。代码和对应文档放在同一个提交里，不拆成孤立的文档提交。
- **数据和逻辑先写行为测试再实现**，保留"先红后绿"的证据（命令、退出码、失败/通过数）。不主动跑 formatter 或 lint。
- **dev 组环境照常运行，不停止、不重启任何进程**（`process-compose`、`pnpm live` 都不碰）。
  - dev 的 Server 一改代码就自动重启，并执行 `drizzle/` 下的迁移。用户在 dev 里有真实的 claude 会话在跑。
  - 所以迁移必须严格按 `apps/server/AGENTS.md`「迁移」：对拷贝生成，对 `data/dev.sqlite` 的拷贝演练，最后先放迁移目录、再换 `schema.ts`。
  - 尽量不要让 Server 代码长时间处在跑不起来的状态。
- **不操作 live**，不读 `.live/` 里的敏感文件，不用 `git clean -x/-X`、`git stash --all`，不跑 docker。env 文件一律用 envops。
- **复杂操作先写成脚本，再执行**：脚本放 `tmp/2026-10-20-usage-limit/<任务>/`，不在命令行里塞大段内联代码。
- **真实验收之前跑 `agent-inspect-session.sh` 看 context 占用**：超过 40% 就回报 coordinator 换新 tab，不自己开。
- **释放自己启动的资源**（stack、Storybook、浏览器会话）。浏览器用 `mac-dev-cleanup --only browser --min-age 2`，不要清别人的。
- **不 push、不 merge。**

## 任务

| 任务 | Agent 名 | 依赖 | 范围 | 验证方式 |
|---|---|---|---|---|
| A | ulimit-server | 无 | 主计划实施步骤 1–7，以及 `claude-code-behavior.md` | Server 行为测试红→绿、Server 全量回归、HTTP/Server typecheck、迁移演练 |
| B | ulimit-web | A 签收 | 主计划实施步骤 8–9 | 故事断言、Web 全量测试、全仓 typecheck、截图 |
| C | ulimit-acceptance | B 签收 | 主计划实施步骤 11，以及 B 的独立 UI 核对 | 隔离 stack 真实回归、截图核对、清理记录 |
| D | ulimit-recovery | C 审完 | 修 C1：空闲会话的自动恢复被 `claude.guard` 打断 | Server 复现测试红→绿、Server 全量回归、typecheck |
| E | ulimit-recheck | D 签收 | 在真实环境复验空闲恢复和 utilization | 隔离 stack 真实复验、清理记录 |

### A：契约与 Server

**范围**：

- 主计划 Tech Design 的 `packages/http`、Server 全部"逻辑变动"、数据变动和迁移。
- `apps/server/test/fixtures/usage-limit-hit.json` 测试数据。
- `apps/server/test/usage-limit.test.ts` 行为测试，覆盖主计划"测试与验证"表的每一行。
- `kb/docs/server-api.md`。
- `kb/docs/claude-code-behavior.md`：撞额度时的事件形状、SDK 模式不会自动继续，依据是这次的真实记录和新测试。

**真实事件**：用 `node tmp/limit-resume/dump_after_hit.ts ses_01M5C86Z4YXEWBPYVHNR2NQYHN 80 120` 只读查看。完整的原始 JSON 在 `apps/server/data/dev.sqlite` 的 `session_events` 表里，只读打开。fixture 去掉 prompt 原文和用量数字，其余字段照原样。

**不做**：

- Web 的任何代码，包括 `apps/web` 里的类型补齐。
- Dispatcher、协议。
- 根 `AGENTS.md`。

**`packages/http` 的新增值会让 Web 的穷尽检查报错**（例如 `Record<AttentionReason, …>`）：

- 不要去改 Web，在总结里列出 `pnpm typecheck` 报错的准确位置，B 来修。
- 现有字段只增加，不改名，不改含义。
- 原因：B 要在审过的契约上补 Web，Web 归 B。

**完成标准**：

- 行为测试表每一行都有对应用例，先红后绿的证据齐全。
- `apps/server` 的 `pnpm test` 全量通过，写明数量。
- `packages/http`、`apps/server` 的 typecheck 通过；全仓 typecheck 只允许出现上面那类 Web 报错，并且已经逐条列出。
- 迁移按规定流程对 dev 库的拷贝演练过：新列为 null，各表行数不变，外键检查干净。
- `server-api.md` 和实现一致。
- 总结里写出 B 要用的实际接口：
  - 类型名、字段。
  - 接口路径、请求和响应。
  - 错误码。
  - `availableActions` 需要的判断依据。

### B：Web

**A 的实际产出**：A 已在 `217df0e`（HTTP 契约）和 `7c967af`（Server）完成。先读 `私有归档·2026-10-20-usage-limit-a.md`「交付 B 的实际接口」，再读 `kb/docs/server-api.md`「额度用完之后」。以这两处为准，不按主计划里的设想猜字段。

- 全仓 typecheck 现在只在 `apps/web` 报 4 处错，位置见 A 总结的末尾，B 负责修好。
- `Session.usageLimit` 现在的 Server 总会发送；假 Server 也要照样发。

**提交时只提交自己的文件**：同一个 checkout 里另有一个会话正在改 `apps/web/src/features/workbench/mockups/` 和 `apps/web/AGENTS.md`，其中一些删除已经被它暂存（`git status` 第一列是 `D`）。

- 不能直接 `git commit`，否则会把别人暂存的改动一起提交。
- 用 `git commit -m … -- <自己的路径…>`，提交前用 `git diff --cached --stat` 核对。
- `apps/web/AGENTS.md` 也被它改过，未提交。你如果也要改这个文件，只加自己的段落，并用 `git add -p` 只暂存自己的块。
- 跑 Web 测试和 typecheck 时，如果失败出在 `mockups/` 里，记下来交给 coordinator，不要去改。

**范围**：

- 主计划"逻辑变动"的 Web 部分。
- `storybook/fake-server/` 与故事、断言。
- `apps/web/AGENTS.md`、`DESIGN.md`（如有新规则）、`kb/docs/storybook.md`。
- 截图归档到 `tmp/2026-10-20-usage-limit/b/`。

**注意**：Storybook 现在有 `.storybook/mockup-swap.ts`（`6105033`），在 `Workbench/记录展示方案` 里替换 IssueTimeline 和 SessionPane。见 `apps/web/AGENTS.md`「记录展示原型」，不要破坏它。

**不做**：

- Server、`packages/http`、Dispatcher。契约缺什么或不对，写进「交给 coordinator」，不要自己改。
- 根 `AGENTS.md`。
- 真实环境验收，留给 C。

**完成标准**：

- A 列出的 4 处 Web 类型错误已修好，全仓 `pnpm typecheck` 通过。
- 主计划"Storybook"一段列出的每种状态，都各有故事和断言。覆盖 PRD 验收标准 A3、A4、A9、A10、A12、A14 在界面上的部分：
  - 自动等待。
  - 四种手动原因：`beyond_horizon`、`reset_unknown`、`rearm_cap`、`cancelled`/`halted`。
  - 正在继续。
  - 过了继续时间但还没发出。
  - 手机 Issue 页。
  - 关注卡片。
  - 时间线上的额度回合，以及两种代发说明。
  - 【继续】和【取消自动继续】调用了正确的接口。
- `apps/web` 的 `pnpm test` 全量通过，写明数量；原有故事的断言没有删减。
- 截图都实际看过，浅色和深色、桌面和手机宽度各有。截图归档在 `tmp/2026-10-20-usage-limit/b/`。
- 假 Server 的行为与 A 的 Server 一致：
  - 状态、关注、`usageLimit` 字段。
  - 两个接口的成功和错误码。
- `apps/web/AGENTS.md`、`kb/docs/storybook.md` 已更新。只有出现新的设计规则时才改 `DESIGN.md`。

### C：真实回归验收

**前面的实际产出**：

- A：`217df0e`、`7c967af`。总结在 `私有归档·2026-10-20-usage-limit-a.md`。
- B：`d904925`、`bf494bf`。总结在 `私有归档·2026-10-20-usage-limit-b.md`，截图在 `tmp/2026-10-20-usage-limit/b/shots/`。
- 两边的测试都已通过：Server 899 项，Web 1192 项，全仓 typecheck 通过。不需要重跑这些全量测试，只跑你的验收需要的。

**为什么要做**：

- A 改了 Server 的会话主路径：ingest、发消息、恢复、重试、Dispatcher 重启后的核对和自动恢复、保护暂停的处理。
- 改这些之后，合并前要按 `kb/docs/acceptance.md` 对真实 claude 走一遍。

**范围**：

1. **真实回归**：用自己的隔离 `pnpm stack`，用 Claude，并在 Web 页面上操作。确认以下几项与改动前一致，并且都没有出现"等待额度"：
   - 普通回合结束，产生"回合结束"关注。
   - 回合出错：用 `acceptance.md` 里不花额度的未登录 claude 办法。Issue 是"出错"，不是"等待额度"。
   - 打断。
   - 发消息续上。
   - Dispatcher 重启后：正在工作的会话自动恢复并发 `Continue.`；空闲的会话不发消息。
   - 从头重试。
   - 验收通过。
   具体步骤按 `acceptance.md` 的受影响范围自己选，并在总结里写明选择的理由。
2. **真实额度观察**：真实 claude 每次请求都会带 `rate_limit_event`。只读核对 stack 数据库里会话的 `rateLimit` 列：状态、重置时间、窗口、utilization 是否解析对了。
   - 这是新的适配层在真实数据上唯一能验证的部分。
3. **独立核对界面**：启动自己的 Storybook（`pnpm storybook -p <空闲端口>`，不要用 storybook 组），亲自看下面这些状态并截图：
   - 自动等待、手动原因、正在继续、过了继续时间还没发出。
   - 手机 Issue 页、关注卡片、时间线的额度回合和代发说明。
   - 浅色和深色、手机和桌面。
   - 实际点一下【继续】【取消自动继续】，看页面反应。
   B 的截图不能代替你自己看。

**不做**：

- 不让 claude 真的撞额度，不伪造 429，不直接写 API 或 SQLite 去造"等待额度"的状态。
  - 原因：做不到真实，造出来的状态也证明不了什么。这一项留给 next-up："dev 下次自然撞到额度时核对"。
- 不碰 dev 组和 live。
- 不改产品代码。验收发现的问题：
  - 界面问题：写清复现故事或步骤和截图，交给 coordinator。
  - Server 问题：先写复现测试。是否修，由 coordinator 决定后再派。

**完成标准**：

- 总结里有上面每一项的结果矩阵，每项标明是通过、失败、阻塞还是未执行。每项附证据：截图、API 或数据库读数、claude 原生会话记录的核对。
- 资源全部释放，有清理记录：stack、Storybook、浏览器、claude 原生会话记录。
- 额度不够就保留原文，继续做不依赖额度的项，不要循环重跑。

### D：修空闲会话自动恢复被 `claude.guard` 打断（C1）

**问题**：

- Dispatcher 重启并重新连上之后，`DispatcherRecovery` 会自动恢复空闲会话。恢复要先走执行配置预检（`resolveSelection`，查 `agent-directory.ts` 的能力目录）。
- Dispatcher 连上后还会发一条 `claude.guard`（`state: clear`）。`apps/server/src/runtime.ts` 的 `onClaudeGuard` 每收到一条，都调用 `agentDirectory.invalidate(deviceId, 'claude')`，不管状态有没有变。
- 正在进行的预检因此得到 `agent_directory_changed`（`agent-directory.ts` 第 48 行附近）。
- 自动恢复每次中断只试一次，失败后会话一直停在"已中断"，要用户自己点恢复。
- 这段代码 `ae6db04`（2026-10-16 保护暂停）就有，不是本次引入的。

**证据**：

- C 的总结「C1」：`私有归档·2026-10-20-usage-limit-c.md`。
- C 的复现测试：`tmp/2026-10-20-usage-limit/c/recovery-race.test.ts`，只作参考。改成正式测试后放在 `apps/server/test/` 下的合适文件里，不要提交 `tmp/`。
- 真实现场的日志：`tmp/2026-10-20-usage-limit/c/logs/`。

**先读**：

- `kb/docs/server-api.md`「Dispatcher 重启之后」「Claude 保护暂停」。
- `kb/docs/claude-safety.md`。
- `apps/server/src/domain/sessions/recovery.ts`、`agent-directory.ts`、`runtime.ts`。
- 先用 git log 看 `ae6db04` 和 `785eee8` 为什么要让目录失效，弄清原意再改。

**范围**：

- 先写失败测试，再修。
- 修法由你调研后决定，并在总结里写理由和被否决的做法。可以考虑的方向：
  - 保护状态真的变了才让目录失效。
  - 自动恢复遇到 `agent_directory_changed` 时重新预检一次。
  - 两者都做。
- 修完后这几项必须仍然成立：
  - 保护状态变成 stopping 或 halted 时，预检和启动照样被拦，解除后不自动恢复（`claude-halt.test.ts`）。
  - 重连时旧的探测照样作废（`785eee8` 的原意）。
  - Codex 不受影响。
  - 额度等待的自动继续：认领之前的预检失败不动等待，下一轮再试。
- 改了行为描述的，同步 `kb/docs/server-api.md` 和 `kb/docs/claude-safety.md`。

**不做**：Web、`packages/http`、Dispatcher、协议；真实环境验收（留给 E）。

**完成标准**：

- 复现测试先红后绿，有日志。要覆盖：
  - 空闲会话在预检途中收到状态为 clear 的 guard，仍会恢复，并且不代发消息。
  - 正在工作的会话，同样情况下恢复后发 `Continue.`。
  - 预检途中保护状态变成 halted，不恢复。
- `apps/server` 全量 `pnpm test` 通过，写明数量；Server typecheck 通过。
- 总结：`私有归档·2026-10-20-usage-limit-d.md`。证据放在 `tmp/2026-10-20-usage-limit/d/`。

### E：真实复验

**前面的实际产出**：

- A：`46dfeb7` 修了 utilization 的解析。
- D：`62e1a39` 修了空闲会话的自动恢复。
- 先读 C、D 的总结（`私有归档·2026-10-20-usage-limit-c.md`、`-d.md`）。C 的走查脚本和 stack 用法在 `tmp/2026-10-20-usage-limit/c/`，可以复用。

**范围**：用自己的隔离 `pnpm stack` 和真实 Claude，从 Web 页面操作。

1. **Dispatcher 重启后的自动恢复**：先准备两条会话，一条空闲（回合已结束），一条正在工作（例如在跑一条要持续一会儿的 Bash）。然后用 stack 的命令重启 Dispatcher。核对：
   - 空闲会话：自动恢复，回到运行中，没有代发任何消息，原生会话 ID 不变。
   - 工作中的会话：自动恢复，只多一条 `Continue.`，原生会话 ID 不变。
   - 页面都不停留在"已中断"。Server 日志里没有 `agent_directory_changed`。
2. **真实额度观察**：只读核对 stack 数据库里会话的 `rateLimit`。状态、窗口、重置时间、utilization 都要和原始 `rate_limit_event` 对得上，utilization 不再是 null。
3. 如果真实会话途中自然撞到额度，保留原文，并核对"等待额度"的表现（主计划 A1、A3、A5）。不要主动去撞，也不要伪造。

**不做**：

- 不改产品代码，发现问题交给 coordinator。
- 不碰 dev 和 live。
- 不重复 C 已经通过的项。

**完成标准**：

- 上面每一项的结果矩阵，标明通过、失败、阻塞或未执行，附证据：截图、数据库读数、原生记录核对、Server 日志。
- 资源全部释放：stack、浏览器、原生会话记录归档。
- 总结：`私有归档·2026-10-20-usage-limit-e.md`。证据放在 `tmp/2026-10-20-usage-limit/e/`，不要提交 `tmp/`。

## 交付物（每项）

- **提交**：代码、测试、对应文档。
- **总结**：固定路径 `私有归档·2026-10-20-usage-limit-<a|b|c>.md`，包括：
  - 实际提交、实现范围。
  - 自己做的决定和理由。
  - 命令、测试数量、证据路径。
  - 没有验证的部分。
  - 「交给 coordinator」。
  - 资源清理情况。
- **证据**：放在 `tmp/2026-10-20-usage-limit/<a|b|c>/`。
- **tab 里最后一条回复**：写提交 hash、总结路径、是否全部完成。不能只说 done。

## 状态（只有 coordinator 编辑）

审阅基线：`b3b3050`（A–E 全部审完）。**全部任务已签收，工作结束**，见总的 session 总结（私有归档 2026-10-20-usage-limit.md）。

E 签收记录：

- 用隔离 stack 和真实 Claude 按 C 失败时的顺序复验：Dispatcher 重启后，空闲会话恢复且不代发消息，工作中的会话恢复且只多一条 `Continue.`，两条的原生会话 ID 都没变。Server 日志里两条恢复都是 `startError: null`，没有 `agent_directory_changed`。`check-transcripts` 11 项全部通过。
- 真实的 `rateLimit` 与原始事件一致，utilization 是 0.21。
- 途中没有自然撞到额度，这一项未执行，已记进 next-up。
- `agent-inspect-session.sh` 返回 unknown。E 按 1M 的窗口继续做了；它的状态栏显示是 20%，没有问题。

收尾（coordinator）：

- known-issues：删掉 KI-84，新增 KI-85（自动恢复预检失败没有提示）。
- next-up：加一条"dev 下次自然撞到 Claude 额度时"。
- 主计划步骤 10、11 已勾选。
- 写了总的 session 总结。

D 签收记录：

- 修复在 `62e1a39`。根因：Dispatcher 每次连上后，都会用 `claude.guard` 把 hello 里同一份保护快照再发一遍，Server 收到就作废目录，hello 时已经开始的恢复预检因此失败。
- 修法：只有快照真的变了（state、reason、changedAt 任一不同），才作废 Claude 目录。假 Dispatcher 也改成和真的一样，在 welcome 之后重发快照。
- 被否决的做法："失败后重新预检一次"。理由是这样会绕开 5 分钟规则和"解除后不自动恢复"。
- 测试：先红 3 项，修复后 5 项全部通过。用新的假 Dispatcher 跑未修复的代码有 14 项失败，说明原来的测试一直没覆盖这个时序。Server 全量 914 项通过，typecheck 通过。文档已同步：`server-api.md`、`claude-safety.md`、`dispatcher-protocol.md`。
- coordinator 采纳 D 的理解：快照里的 changedAt 是新的，说明期间确实发生过一次变化，所以仍然让正在进行的预检失败。C 原来的复现测试用的就是新的 changedAt，所以它仍然是红的，这是预期结果。
- D 交出两件事：
  - 自动恢复在预检阶段失败时，界面上没有任何提示，会话就停在"已中断"。由 coordinator 收尾时记进 known-issues。
  - hello 到 welcome 之间漏掉一次暂停，只会挡住当时那一次恢复。这是推测，没有复现过，只写进总的 session 总结，不进 known-issues。
- 用户在 E 之前说明：Claude 额度已经增加，可以继续跑真实验收。

C2 返工签收：`46dfeb7`。顶层 utilization 是数字就用它，否则读 `unifiedWindows[rateLimitType].utilization`。先红 3 项；修复后定向 19 项、Server 全量 909 项通过，typecheck 通过。diff 里其余改动是格式化钩子重排的，语义不变。

C 审阅记录（2026-10-21）：

- 真实回归：通过的项有普通回合、打断、发消息续上、工作中的 Dispatcher 重启（发 `Continue.`）、空闲的不发消息、进程异常退出转为出错、从头重试、验收通过。两条会话从头到尾 `usageLimit` 都是 null。
- 界面独立核对：19 张故事截图加 13 张真实页面截图，亲手点了【继续】和【取消自动继续】，没有发现问题。
- 发现的问题：
  - **C1**：Dispatcher 重启后，空闲会话的自动恢复失败（`agent_directory_changed`），会话一直停在"已中断"。原因是 `runtime.ts` 每收到一次 `claude.guard` 就让 Claude 的能力目录失效，这段代码 `ae6db04`（2026-10-16）就有，不是本次引入的。修不修由用户定。
  - **C2**：真实事件在 `allowed` 状态下，utilization 只出现在 `unifiedWindows` 里，A 只读了顶层。这属于本次范围，交回 A 修。
- "未登录造成出错回合"一项被阻塞：这个办法会在预检时就被拦下，根本产生不了出错的回合，是 coordinator 写 brief 时弄错了。出错回合仍算"出错"这一点，由 A 的测试和 C 的进程异常退出验收覆盖，不再补验。
- C 的提交带进了 `tmp/` 下的 3 个文件，而 `tmp/` 是被忽略的目录。coordinator 已在 `f070650` 把它们移出版本控制，文件仍留在磁盘上作证据。

B 签收记录：

- `d904925` 是主要实现，45 个文件。`bf494bf` 只给 mockups 的 `deed()` 补了分支，并更新了总结。
- 测试：Web 全量 32 个文件、1192 项通过（之前是 1114 项），原有断言没有删减。全仓 typecheck 通过。
- 先红后绿：38 项。新增 32 个额度故事。
- 截图：30 张，浅色和深色、手机 390 和桌面 1440 都有。coordinator 抽看了手机 Issue 页和 Workbench 待处理两张，与 PRD 一致。
- B 自己定的，要报给用户：
  - "等待额度重置"的灯：自动继续开着时不亮，只能手动时是白色，正在继续时是琥珀色。
  - `DESIGN.md` 新增 3 条规则。
  - 假 Server 不模拟到点继续、再等、保护暂停，故事直接从 Server 处理之后的状态开始。
- B 发现 dev 的 server 从 23:24 起就停了：A 改到一半时，`lifecycle.ts` 已经 import 了还没创建的 `usage-limit.ts`，导致 `ERR_MODULE_NOT_FOUND`。用户同意后，coordinator 于 2026-10-21 01:55 重启了它：
  - 迁移 `20261020152230_even_ricochet` 已执行，执行前自动备份。
  - Dispatcher 01:55:46 重新连上。

A 签收记录：

- 两个提交只包含 A 自己的文件，没有带入别的会话暂存的 mockups 改动。
- 测试：Server 41 个文件、899 项通过；额度行为测试 42 项，覆盖测试表全部行，另加并发、重发、回执顺序。HTTP 和 Server 的 typecheck 通过；全仓 typecheck 只剩 Web 的 4 处错误。
- 迁移：只加了两个可为空的列。对 dev 库的拷贝演练过，14 张表行数不变，外键和完整性检查干净。
- `planWait` 的下限和判断顺序与主计划一致。
- coordinator 已更新根 `AGENTS.md`「用户写的内容原样发送」，并勾选主计划步骤 1–7。
- 小问题：总结里写的"用户确认后恢复实施"不准确，`d371bf0` 是 coordinator 定的，已请 A 改正。
- 测试名用的是英文，别的测试文件多用中文。这只是风格不一致，不返工。

| 任务 | 状态 | Agent / tab | 结果提交 | 监视器 |
|---|---|---|---|---|
| A | 已签收（含 C2 返工） | ulimit-server / codex Astra / w1B:t57 (w1B:p6V) | 217df0e、7c967af、46dfeb7 | 全部结束（settled: done） |
| B | 已签收 | ulimit-web / claude / w1B:t58 (w1B:p6X) | d904925、bf494bf | br8zxdmfq、bcqmc03uz 都已结束（settled: done） |
| C | 已签收（部分通过，C1、C2 已转给 D 和 A） | ulimit-acceptance / codex Astra / w1B:t59 (w1B:p6Y) | 8b2b595 | bfgdpbulo 已结束 |
| D | 已签收 | ulimit-recovery / claude / w1B:t5A (w1B:p6Z) | 62e1a39 | blxtc31o7 已结束（settled: done） |
| E | 已签收 | ulimit-recheck / claude / w1B:t5B (w1B:p60) | b3b3050 | btfez1agr 已结束（settled: done） |
