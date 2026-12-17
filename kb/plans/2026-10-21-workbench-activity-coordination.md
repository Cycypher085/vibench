---
created: 2026-10-21
tags:
  - workbench
  - web
  - coordination
---

# 动态卡片流与回合卡：执行协调记录

本文由 Claude coordinator 编写，主计划是[Workbench 的「动态」改成卡片流，Session 栏的回合折成带刻度条的回合卡](2026-10-21-workbench-activity-and-turn-cards.md)（下称"主计划"）。coordinator 只协调、审阅、维护共享文档，不实现也不运行应用。所有任务在当前 checkout（`/Users/alice/Code/vibench`，master）上串行执行，不建 worktree、不建分支，不发布 live。

下表"决策者"一栏写着 coordinator 的，都是没经用户确认的安排。执行者如果不同意，写进自己总结的「交给 coordinator」。

## 决定

| 问题 | 决定 | 决策者 |
|---|---|---|
| 执行者 | 全部用 Claude Code，默认模型 | 用户（2026-10-21） |
| 产品范围和行为 | 按主计划的 PRD，不重开讨论 | 用户（PRD 已确认） |
| Tech Design | 按主计划。调研发现做不到或与 PRD 冲突时，停下来告诉 coordinator，不悄悄偏离 | coordinator 写，用户未逐条确认 |
| 拆分 | A 回合数契约（HTTP + Server + Web 数据层），B 动态，C 回合卡，D 真实走查并删除原型 | coordinator：A 的 `turnsBefore` 一改，三处的类型同时报错，所以放在一起；B、C 各自是一组组件、故事和文档 |
| 顺序 | 严格串行 A → B → C → D，前一项审完才派下一项 | coordinator：B 和 C 都要改 `workbench-context.ts`、`WorkbenchPage.tsx`、`apps/web/AGENTS.md`、`DESIGN.md`、定位故事和原型；同一个 checkout 里并行，会互相覆盖未提交的改动，测试也会跑在对方的半成品上 |
| `WorkbenchLayout.activityDetailsHidden` | 归 B，不归 A（主计划步骤 3 里写在 A 那一步） | coordinator：只有 B 用到它，和 `WorkbenchFrame` 的接线一起改 |
| 原型在实施期间 | 保留到 D，`Workbench/记录展示方案` 里定稿的故事必须一直能跑通。B、C 替换正式组件时，只改原型的 import 路径和 `mockup-swap.ts` 的路径，删掉已经失去意义的「现状」对照故事（B 删 `ActivityShipped`，C 删 `SessionShipped`）；原型的其他代码不改。为了原型而留的 export 暂时保留，D 删原型时一起收掉 | coordinator：用户要求原型留作参考（主计划 PRD 末尾），而原型的故事也在 `pnpm test` 里跑 |
| 原型的 `scene.ts` | B 移到 `src/storybook/scenes/workbench-records.ts`（主计划"假 Server 与故事"），原型改为从新位置引入 | coordinator：B 的"等你那一行"故事最先用到它 |
| 读屏 | 主计划写"用 VoiceOver 试一次"。执行者用 agent-browser 的可访问性快照核对 toolbar 和每格的名字；真的 VoiceOver 由 coordinator 列为未验证项交给用户 | coordinator |
| 真实走查后删原型 | D 走查没有阻塞问题才删；有阻塞问题就只交走查结果，删除等返工之后 | coordinator |
| 总的 session 总结 | coordinator 收尾时写；每个任务另写自己的总结 | coordinator |
| D 的问题 1（没有 `durationMs` 的回合用时算进了干等的时间） | 缺陷，交回 C 修：用时算到结束记录之前的最后一条；不改共用的 `formatDuration` | coordinator |
| D 的问题 2（只有结束记录的块自成一张 0 步的回合卡） | 没有消息也没有步骤的块不算回合：画成不带回合号的一行，不占号；Web 分块和 Server 的 `turnsBefore` 同步改规则。派新任务 E。主计划 PRD 的回合定义和验收标准 11 已由 coordinator 补上 | 用户（2026-10-21 15:45） |
| E 的执行者 | 新开 agent，不交给 C | coordinator：范围跨 HTTP 契约、Server 和 Web，C 的 context 已用一半 |

## 所有执行者先读

根 `AGENTS.md`、本记录、主计划全文、`apps/web/AGENTS.md`。主计划 Tech Design「现状」的表格写了每部分对应哪些原型故事和代码。

- A 再读 `apps/server/AGENTS.md`、`kb/docs/server-api.md`「会话视图」，以及 `apps/web/src/lib/timeline.ts`、`lib/sync.ts`、`src/storybook/fake-server/sessions.ts`。
- B 再读 `apps/web/DESIGN.md`、`kb/docs/storybook.md`、A 的总结，以及原型 `mockups/ActivityStream.tsx`、`activity-parts.tsx`、`RecordMockups.stories.tsx` 里「动态 · 卡片流」的三个故事。
- C 再读 `apps/web/DESIGN.md`、`kb/docs/storybook.md`、A 和 B 的总结，以及原型 `mockups/turn-views.tsx`、`turns.ts`、`MockSessionPane.tsx`、`RecordMockups.stories.tsx` 里「Session · 回合卡 + 刻度条」的七个故事。
- D 再读 `kb/docs/acceptance.md`、A、B、C 的总结。

## 共同约束

- **只做分派给你的任务**：不开始下一项，不改本记录。
  - 原因：后一项要按前一项审过的实际结果来写。
- **不开 helper tab，不派子 agent**：需要新的上下文就回报 coordinator，由 coordinator 派。
  - 原因：自己开的 tab，coordinator 跟踪不到。
- **只 `git add` 自己改的文件**，不用 `git add .`、`git add -A`。提交前用 `git diff --cached --stat` 核对。
  - 原因：同一个 checkout 里可能有用户或别的会话未提交的改动。不要还原别人的内容。
- **共享文件归 coordinator**：根 `AGENTS.md`、主计划的勾选、`kb/known-issues.md`、`kb/next-up.md`、`kb/todo.md`。
  - 要改的内容写进总结的「交给 coordinator」。
  - 主计划指定的模块文档（`apps/web/AGENTS.md`、`DESIGN.md`、`kb/docs/storybook.md`、`kb/docs/server-api.md`）和代码放在同一个提交里，不拆成单独的文档提交。
- **`packages/http` 的改动单独提交**，提交说明写明原因（根 AGENTS.md 规定）。
- **数据和逻辑先写行为测试再实现**，保留"先红后绿"的证据：命令、退出码、失败和通过的数量。界面部分用故事加断言验收（根 AGENTS.md）。不主动跑 formatter 或 lint。
  - 编辑后有格式化钩子自动运行，可能重排整个文件。这可以接受，提交前看一下 diff，确认没有混进别的东西。
- **原有故事的断言不删减**：结构变了就改写断言，让它检查同一件事。确实失去意义的（例如原型的「现状」对照故事），在总结里逐条列出删了什么、为什么。
- **dev 组照常运行，不停止、不重启任何进程**（`process-compose`、`pnpm live` 都不碰）。
  - dev 的 Server 一改代码就自动重启，Web 由 Vite 热更新，用户在 dev 里可能有真实的 claude 会话在跑。
  - 所以 Server 代码不要长时间停在跑不起来的半成品状态。
- **Storybook**：storybook 组（`https://storybook.vibench.localhost:1355`，内部 `http://127.0.0.1:4610`）正在运行，可以直接用来看故事和截图，不要停止或重启它。它坏了就用 `pnpm storybook -p <空闲端口>` 起自己的，用完关掉。
  - 截图可以参考原型阶段的脚本 `tmp/2026-10-20-workbench-record-mockups-v3/shoot.sh` 和 `live.sh`。
- **不操作 live**，不读 `.live/` 里的敏感文件，不用 `git clean -x/-X`、`git stash --all`，不跑 docker。env 文件一律用 envops。
- **复杂操作先写成脚本再执行**：脚本放在 `tmp/2026-10-21-workbench-activity-turn-cards/<任务>/`，不在命令行里塞大段内联代码。
- **截图验收和真实走查之前，先跑 `agent-inspect-session.sh` 看 context 占用**：超过 40% 就回报 coordinator 换新 tab，不自己开。
- **释放自己启动的资源**（Storybook、浏览器会话）。浏览器用 `mac-dev-cleanup --only browser --min-age 2`，不要清别人的。
- **不 push、不 merge。**

## 任务

| 任务 | Agent 名 | 依赖 | 范围 | 验证方式 |
|---|---|---|---|---|
| A | wbact-a-data | 无 | 主计划实施步骤 1–3（`activityDetailsHidden` 除外） | Server 和 Web 行为测试先红后绿、两边全量测试、全仓 typecheck |
| B | wbact-b-activity | A 签收 | 实施步骤 4、6，加上 `activityDetailsHidden`，以及步骤 8 里属于动态的文档 | 单元测试先红后绿、故事断言覆盖验收标准 1–9、Web 全量测试、typecheck、截图 |
| C | wbact-c-turns | B 签收 | 实施步骤 5、7，以及步骤 8 里属于回合卡的文档 | 单元测试先红后绿、故事断言覆盖验收标准 10–19、Web 全量测试、typecheck、截图和实时连拍 |
| D | wbact-d-accept | C 签收 | 实施步骤 10、11 | dev 组真实走查的结果矩阵；删除原型后全量测试和 typecheck |
| E | wbact-e-noturn | D 签收、C 的用时返工签收 | 没有消息也没有步骤的块不算回合（D 的问题 2） | 两边行为测试先红后绿、故事断言、全量测试、typecheck、dev 组只读核对、截图 |

### A：回合数契约

**范围**：

- `packages/http/src/sessions.ts`：`ItemPage.turnsBefore`，单独提交（主计划"数据变动"）。
- Server `listItems` 的计数和测试（主计划"逻辑变动 · Server"、实施步骤 2），以及 `kb/docs/server-api.md`。
- Web 的 `lib/timeline.ts`（`Timeline.turnsBefore`、`timelineFromPage`、`prependOlder`、`upsertItems`）、`lib/sync.ts`，假 Server 的 `listItems` 按同样的规则返回 `turnsBefore`。把所有手写的 `ItemPage`、`Timeline`（测试、故事、假 Server）补齐。
- 两边的回合结束集合：Server 的常量和 Web 的 `endsBlock`（`features/timeline/entries.tsx`）注释互相指向。在 `apps/web/AGENTS.md`「容易弄错的规则」里写一句：给 `endsBlock` 加新的结束 kind 时，Server 的计数也要同步，否则回合号会偏（主计划"风险与待定"）。

**不做**：

- 任何界面：回合卡、回合号的显示都归 C。
- `lib/turns.ts`、`toBlocks` 的搬家，归 C。
- `workbench-layout.ts`，归 B。

**完成标准**：

- Server：在 `apps/server/test/session-flow.test.ts` 的分页用例旁先写测试，覆盖 `before`、`after`、无参数三种分页的 `turnsBefore`，空页为 0，`session_ended` 和 `session_interrupted` 也计数，不结束回合的条目不计数。先红后绿有证据。
- Web：`test/timeline.test.ts` 覆盖 `turnsBefore` 的读入、`upsertItems` 后保留、`prependOlder` 后改用较早那一页的值；假 Server 的 `listItems` 有测试（`test/fake-sessions.test.ts` 或合适的文件），与 Server 的规则一致。先红后绿有证据。
- `apps/server` 和 `apps/web` 的 `pnpm test` 全量通过，写明数量；全仓 `pnpm typecheck` 通过。
- `server-api.md` 和实现一致。
- 总结里写出 C 要用的实际接口：字段名和含义、Web 侧在哪里读到它（`Timeline` 的哪个字段、读更早的页之后怎么变）。

### B：动态

**前面的实际产出**：A 已完成，`1c053ab`（HTTP 契约）、`aa860d2`（Server）、`0c44231`（Web 数据层）。总结在 `私有归档·2026-10-21-workbench-activity-a.md`。Server 917 项、Web 1195 项测试通过，全仓 typecheck 通过。B 不用到 `turnsBefore`，读 A 的总结主要是为了知道它踩到的坑：

- 格式化钩子会把用 Edit 改过的测试文件整个重排。A 的做法是从 HEAD 重建，只放回自己的改动（`tmp/2026-10-21-workbench-activity-turn-cards/a/rebuild-on-head.py`）。你不必照做，但提交里不要混进大段无关的换行。

**范围**：

- `lib/activities.ts`：`actorOf`、`deedOf`、`gistOf`、`shapeOf`、行为者名字和"句子里已经说了会话"的判断、`historyNotice` → `earlierNotice`（主计划"逻辑变动 · Web：数据与逻辑"）。先在 `test/activities.test.ts` 按 kind 写全用例。
- `lib/workbench-layout.ts` 的 `activityDetailsHidden`，先在 `test/workbench-view.test.ts` 写默认值和回退的测试。
- 动态组件（主计划"逻辑变动 · Web：动态"）：删 `IssueTimeline.tsx`，建 `IssueActivity.tsx`，接入 `IssueColumn`；`WorkbenchFrame` 加 `activityDetailsHidden` / `setActivityDetailsHidden`，`IssueDetail` 从 layout 接上。
- 故事：`IssueTimeline.stories.tsx` 改写为 `IssueActivity.stories.tsx`，每种 kind 一个故事都保留，断言改成新结构；新增隐藏细节、等你的那一行、Markdown 预览、出错和读取中的故事。`PendingAction.stories.tsx` 的 region 名改成「动态」。`TimelineLocate.stories.tsx` 改名为 `ActivityLocate.stories.tsx`，region 名改成「动态」，原有定位故事全部保留。
- 把原型的 `scene.ts` 移到 `src/storybook/scenes/workbench-records.ts`，原型改为从新位置引入。
- 原型：按"决定"表一行，保持定稿故事跑通，删 `ActivityShipped`。
- 文档：`DESIGN.md` 的「History (Timeline)」改写为「Activity（动态）」，Shapes 里注明身份标记是 2px 圆角的方块；`apps/web/AGENTS.md` 里「从 Timeline 定位到会话」改名为「从动态定位到会话」（`reveal` 那句留给 C），「详情区的状态」补上隐藏细节；`kb/docs/storybook.md` 里动态相关的故事文件名。

**不做**：回合卡、`SessionPane`、`use-locate.ts`、展开状态，都归 C。

**完成标准**：

- 主计划"测试与验证"表的 1–9 行都有对应的测试或故事断言。
- 单元测试先红后绿有证据。
- `apps/web` 的 `pnpm test` 全量通过，写明数量；全仓 `pnpm typecheck` 通过。
- 截图：动态的主要状态（卡片流、隐藏细节、等你的那一行、出错、读取中、上线前的 Issue），浅色和深色，桌面宽度。都亲自看过，归档在 `tmp/2026-10-21-workbench-activity-turn-cards/b/shots/`。
- 总结里写明 C 要接着改的地方：`WorkbenchFrame` 现在的形状、`ActivityLocate.stories.tsx` 的结构。

### C：回合卡

**前面的实际产出**：A 已完成，`1c053ab`、`aa860d2`、`0c44231`，总结在 `私有归档·2026-10-21-workbench-activity-a.md`。回合号 = `timeline.turnsBefore + 块序号 + 1`；`prependOlder` 只在那一页带来了新的第一条时才换 `turnsBefore`。B 已完成，`962045d`、`92e66b3`，总结在 `私有归档·2026-10-21-workbench-activity-b.md`，先读其中「交给 C 的实际接口」：`WorkbenchFrame` 现在的字段、`ActivityLocate.stories.tsx` 的结构。Web 全量 1236 项通过，全仓 typecheck 通过。

- 原型的 `scene.ts` 已在 `src/storybook/scenes/workbench-records.ts`；`ActivityShipped` 已删，`SessionShipped` 归你删。
- `IssueActivity.tsx` 为原型留了 8 个导出，由 D 收掉，你不用管。

- A 提醒：Web 里同一个回合结束集合现在有三份：`endsBlock`（`features/timeline/entries.tsx`）、`lib/timeline.ts` 的 `ENDS_TURN`、假 Server 的一份。搬 `toBlocks` 时可以把前两份合成一份；假 Server 那份照 A 的理由保留（它照 Server 演出，不引入 React 组件）。是否合并由你定，在总结里写理由。

**范围**：

- `lib/turns.ts`（主计划"逻辑变动 · Web：数据与逻辑"），先写 `test/turns.test.ts`；`SessionPane` 改为从这里引入 `toBlocks`。
- `TurnCard.tsx`、`SessionPane.tsx` 的 `Entries` 和 `SessionLog`、`use-locate.ts` 的 `reveal`、`WorkbenchFrame` 的 `openedTurns` / `toggleTurn` / `openTurns`、`WorkbenchPage.tsx` 的 `Workbench` 持有展开状态（主计划"逻辑变动 · Web：Session 回合卡"）。
- 故事：新增 `TurnCard.stories.tsx`（标题 `Workbench/回合卡`）；改 `SessionPane.stories.tsx` 里依赖逐条显示的故事；`ActivityLocate.stories.tsx` 加一个定位到折起回合的故事；加一个长会话场景（超过 50 条、跨多个回合）验证回合号。
- 原型：按"决定"表一行，保持定稿故事跑通，删 `SessionShipped`。
- 文档：`DESIGN.md` 的「Session pane」补上回合卡；`apps/web/AGENTS.md` 定位一节补 `reveal`，「详情区的状态」补展开的回合；`kb/docs/storybook.md` 加回合卡故事。

**不做**：动态的组件和文案（B 已完成，发现问题写进「交给 coordinator」）；手机页面和 `Register.tsx`。

**完成标准**：

- 主计划"测试与验证"表的 10–19 行都有对应的测试或故事断言，20 行（手机不变）的相关故事全部通过。
- 单元测试先红后绿有证据。
- `SessionPane.stories.tsx` 里跟随到底的故事仍然通过（主计划"风险与待定 · 跟随末尾"）。
- `apps/web` 的 `pnpm test` 全量通过，写明数量；全仓 `pnpm typecheck` 通过。
- 截图：回合卡的主要状态（进行中、指着一格、按一格、展开、回合结束等你、折叠时仍显示的各种结束、长会话的回合号），浅色和深色；实时演示的连拍。都亲自看过，归档在 `tmp/2026-10-21-workbench-activity-turn-cards/c/shots/`。
- 用 agent-browser 的可访问性快照核对刻度条：`toolbar` 的名字，每格读作「第 N 步：…」，只有一格可以 Tab 到。

### D：真实走查与删除原型

**前面的实际产出**：A `1c053ab`、`aa860d2`、`0c44231`；B `962045d`、`92e66b3`；C `1f737a0`。总结分别在 `私有归档·2026-10-21-workbench-activity-{a,b,c}.md`。Web 全量 1293 项通过，全仓 typecheck 通过，不需要在走查前重跑。

- C 的截图在 `tmp/2026-10-21-workbench-activity-turn-cards/c/shots/`，B 的在 `…/b/shots/`，走查时可以对照。
- C 交出一件小事，归你在删除原型时顺手做：Web 的回合结束集合已合成一份，放在 `apps/web/src/lib/timeline.ts` 的 `endsBlock`（`entries.tsx` 转出它），Server 的 `TURN_ENDING_KINDS`（`apps/server/src/domain/sessions/service.ts`）注释仍指向 `entries.tsx`，改成指向 `lib/timeline.ts`。只改注释，跑一次 Server typecheck。
- C 没有截 900 和 1100 像素宽度。走查时在 dev 组顺便各看一眼 Session 栏是抽屉和窄栏时回合卡的样子。
- C 推断：最后一段话到达后、回合结束之前约 0.9 秒里步数会多算 1（13 → 14 → 13）。走查时如果正好看到，记一笔即可，不用专门去抓。

**范围**：

1. **dev 组真实走查**（主计划实施步骤 10）：在 `https://vibench.localhost:1355`（`dev` / `vibench-dev`）上用真实的 claude 操作。
   - 一个长会话（超过 50 条、多个回合）：回合号从会话开头数起；「读取更早的记录」后号码不变；最早那张卡的「至少 N 步」。号码要和数据库或 API 里数出来的一致（只读核对）。dev 库里如果已有够长的会话可以直接用。
   - 进行中的回合：保持折叠，刻度实时增加，下面那行跟着最新一步，用时在走；结束后灯、状态、回答预览更新。
   - 一次打断、一个等你回答的提问：回合卡上的显示，动态里等你的那一行和点击后滚到「待你处理」。
   - 从动态「在会话里看」定位到折起的回合；按一格定位；展开的回合在换 Issue、换会话后仍展开，刷新后全部折叠。
   - 隐藏细节在刷新、换 Issue 后保持。
   - 浅色和深色各截一组。
2. **删除原型**（主计划实施步骤 11）：走查没有阻塞问题时才做。删 `apps/web/src/features/workbench/mockups/`、`.storybook/mockup-swap.ts` 及其在 `.storybook/main.ts`、`vitest.config.ts` 里的注册，收掉只为原型留的 export，删 `apps/web/AGENTS.md` 里「记录展示原型」一条，检查 `kb/docs/storybook.md` 等处还有没有提到原型。

**不做**：

- 不改产品代码（删除原型除外）。走查发现的问题写清复现步骤和截图，交给 coordinator。
- 不停止、不重启 dev 组的任何进程，不碰 live。
- 不删 dev 库里的数据。为走查创建的 Issue 和会话在总结里列出来；结束时不要留下还在运行的回合。

**完成标准**：

- 总结里有上面每一项的结果矩阵，标明通过、失败、阻塞或未执行，每项附证据（截图、API 或数据库读数）。
- 删除原型后，`apps/web` 的 `pnpm test` 全量通过并写明数量，全仓 `pnpm typecheck` 通过，`rg -n "mockup" apps/web` 没有残留（文档里的历史记录除外）。
- 资源全部释放（浏览器会话），有清理记录。

### E：不算回合的块

**背景**：D 在 dev 组真实走查时发现，只有一条结束记录的块会自成一张「回合 N · 0 步」的卡。

- 取消 Issue 后多出「回合 5 · 0 步 · 进程已停止」（D 截图 `28`）。
- 额度用完后有三条连着的空 `turn_end`（`numTurns 0`，几毫秒），显示成回合 2、3、4（D 截图 `02`）。
- 号码和 Server 一致，PRD 原来的定义也这样分，但用户会看到自己没发起的「回合」。
- 用户决定：这种块不算回合，画成一行，不写回合号，也不占号。主计划 PRD 的回合定义和验收标准 11 已改。

**先读**：A、C、D 的总结（`私有归档·2026-10-21-workbench-activity-{a,c,d}.md`），尤其 D 的「交给 coordinator」问题 2 和截图 `tmp/2026-10-21-workbench-activity-turn-cards/d/`。代码：`packages/http/src/sessions.ts` 的 `ItemPage.turnsBefore`、`apps/server/src/domain/sessions/service.ts` 的 `TURN_ENDING_KINDS` 和 `turnsBefore`、`apps/web/src/lib/timeline.ts` 的 `endsBlock`、`lib/turns.ts`、`features/workbench/TurnCard.tsx`、`SessionPane.tsx` 的 `Entries`、假 Server 的 `listItems`。

**规则**（coordinator 定的方向，细节由你调研后定，写进总结）：

- 一个块"算回合"，当且仅当它含有至少一条"内容"：你的消息（含 Server 代发的）或一步（工具调用、过程文字、不认识的记录等，与 `turnOf` 的步骤一致）。
- 只有结束记录，或者只有结束记录加上会话就绪这类生命周期记录的块，不算回合。具体哪些 kind 不算内容，查清 `session_items` 现有的 kind 和 dev 库里的真实样子（只读）后定。宁可把拿不准的 kind 算作内容：那样最多多出一张卡，不会把真回合吞掉。
- 规则在 Server 和 Web 各写一份常量，注释互相指向，各自用同一段历史测试。
- 读到的最早一块在 `hasOlder` 时仍按回合处理（它前面可能有没读到的内容），照旧写「至少 N 步」。
- 正在进行、还没有内容的块，保持现在的做法（不画卡片，只留进行中的轨道）。

**范围**：

- `packages/http`：`ItemPage.turnsBefore` 的注释改为"这一页第一条之前，算回合的块有几个"。字段名和类型不变。单独提交，写明原因。
- Server：`turnsBefore` 按新规则计数（同会话、结束于第一条之前的块里，含内容的块有几个）。先在 `session-flow.test.ts` 补用例：连着的空结束、取消后的进程停止、会话开头就结束、页的边界落在空块前后。SQLite 支持窗口函数，可以一条查询完成；在总结里写查询的思路和对长会话的开销估计。更新 `kb/docs/server-api.md`。
- Web：
  - `lib/turns.ts` 或 `lib/timeline.ts` 加判断（例如 `isTurn(block)`），先写测试。
  - `Entries` 的编号只数算回合的块。
  - 不算回合的块照原来 Session 栏逐条的样子画成一行（`Placed` + `Entry`，保留 `data-item-id`），不加回合卡的标题和刻度。
  - 假 Server 的 `listItems` 用同样的规则。
- 故事：`TurnCard.stories.tsx` 加取消后进程停止、额度用完后连着的空结束这两种，断言那一行没有回合号、后面的回合号连续；长会话故事里如果有空块，号码仍然连续。
- 文档：`apps/web/DESIGN.md` 回合卡一节、`apps/web/AGENTS.md`「容易弄错的规则」里那句两边同步的说明。

**不做**：动态、用时、`formatDuration`；手机页面（`Register.tsx`）。

**完成标准**：

- Server 和 Web 的行为测试先红后绿，有证据；两边对同一段历史给出同样的回合数。
- `apps/server`、`apps/web` 的 `pnpm test` 全量通过，写明数量；全仓 `pnpm typecheck` 通过。
- 对运行中的 dev Server 只读核对：D 用过的会话（kanban Issue 的会话 2、额度用完的那条规划会话、走查 Issue `iss_01M5EN2ZAHMHJYJ8S0NEPDN7XG`）里，API 的 `turnsBefore` 与按新规则从数据库数出来的一致。
- 截图：这两种情况在 Storybook 里的样子，浅色和深色，都看过，归档在 `tmp/2026-10-21-workbench-activity-turn-cards/e/shots/`。在 dev 组的真实页面上看一眼取消后的那条会话，截一张。
- 总结：`私有归档·2026-10-21-workbench-activity-e.md`。

## 交付物（每项）

- **提交**：代码、测试、对应文档。
- **总结**：固定路径 `私有归档·2026-10-21-workbench-activity-<a|b|c|d>.md`，包括：
  - 实际提交、实现范围。
  - 自己做的决定和理由，以及对本记录的异议。
  - 命令、测试数量、证据路径。
  - 没有验证的部分。
  - 「交给 coordinator」。
  - 资源清理情况。
- **证据**：放在 `tmp/2026-10-21-workbench-activity-turn-cards/<a|b|c|d>/`，不要提交 `tmp/`。
- **tab 里最后一条回复**：写提交 hash、总结路径、是否全部完成。不能只说 done。

## 状态（只有 coordinator 编辑）

审阅基线：`d86c11e`。**全部任务已签收，工作结束**，见总的 session 总结（私有归档 2026-10-21-workbench-activity.md）。五个任务的 tab 已按用户要求关闭（2026-10-21）。storybook 组按用户决定不重启。

E 签收记录：

- `b075bda`（HTTP 注释，单独提交）、`f19b935`（Server）、`d86c11e`（Web）。不算内容的条目：三种结束条目加 `session_started`、`interrupt`（会话空闲时 Server 也会写打断）；请求和不认识的 kind 算内容。
- Server 922 项、Web 1301 项全量通过，全仓 typecheck 通过，两边行为测试先红后绿，故事做了变异检查。dev 只读核对：D 用过的三条会话 309 页、dev 库全部 7 条会话 403 页，API 和按新规则从库里数出的都一致。截图 Storybook 24 张、dev 5 张。coordinator 抽看了 dev 的额度规划会话第一页：空结束画成一行，后面回合 2、3、4 连续。
- E 偏离 brief，coordinator 接受：brief 写"最早一块在 `hasOlder` 时仍按回合处理"，dev 里额度规划会话的最新一页正好从第三条空结束开始，照做会显示「回合 2 · 至少 0 步」，读更早的记录后号码又变，违反验收标准 11。改为 Server 从页里第一条内容往前数回合，Web 每一块都只按读到的条目判断。代价是页从回合尾巴开始时尾巴逐条画。主计划"数据变动"已由 coordinator 补一条说明。
- E 交出：storybook 组（4610）还挂着删掉的 `mockup-swap`，需要重启。

D 签收记录：

- `4f860b6`：删掉 `mockups/`、`mockup-swap.ts` 及其在 Storybook 和 vitest 里的注册，收掉 13 个只为原型留的导出，删了 `apps/web/AGENTS.md`、`kb/docs/storybook.md` 里的原型说明，Server `TURN_ENDING_KINDS` 的注释改指 `lib/timeline.ts`。Web 全量 1283 项通过（比 C 少的 10 项是删掉的原型故事，各有对应的正式故事），全仓 typecheck 通过，`rg mockup apps/web` 无残留。
- 真实走查（dev 组，走查 Issue 用 Sonnet 5.5 / low）结果矩阵全部通过：长会话回合号（65 条和 200 条两条会话，API 和数据库核对 12 次一致，读更早的记录后号码不变，「至少 N 步」逐页增长）、进行中的回合实时刻度、打断、等你回答和等你的那一行、从动态定位到折起的回合（含 900 抽屉）、按一格和键盘、展开状态的保持、隐藏细节的保持、浅色深色、1100 和 900 宽度。截图 37 张。
- 走查 Issue `iss_01M5EN2ZAHMHJYJ8S0NEPDN7XG` 已取消，没有运行中的回合；数据留在 dev 库。
- D 交出两个不阻塞的问题：
  - **问题 1，用时错**：没有 `durationMs` 的结束（会话中断、进程停止），用时算到结束记录到达，把干等的时间算进去，真实数据显示「12808 分 47 秒」。coordinator 判定为缺陷，交回 C 返工：用时算到结束记录之前的最后一条，块里只有结束记录时不写；不改共用的 `formatDuration`（手机页面也用）。
  - **问题 2，0 步的回合卡**：只有一条结束记录的块自成一张「回合 N · 0 步」的卡（取消 Issue 后的「进程已停止」、额度用完后连着的空 `turn_end`）。号码与 Server 一致，PRD 对回合的定义也是这样，但用户会看到一个自己没发起的回合。是否合并要改 Web 和 Server 两边的规则，交给用户决定。
- C 推断的步数短暂多 1 这次没看到。真的 VoiceOver 仍未试。
- 主计划步骤 10、11 已勾选。

C 用时返工签收：`a53cb12`。没有 `durationMs` 的结束，用时算到结束之前的最后一步或最后一条消息；块里只有结束记录或结束前只有开头一条时不写用时（后一条是 C 顺手加的，避免「0 毫秒」，coordinator 接受）。先红 2 项，改完 34 项通过；新故事 `InterruptedAfterWaiting` 显示「3 步 · 16 秒」，换回旧算法时显示「12960 分 24 秒」并失败。Web 全量 1286 项通过。

C 签收记录：

- `1f737a0`，23 个文件，代码、测试、故事、文档和总结在同一个提交里，`kb/todo.md` 上别人的改动没碰。
- `test/turns.test.ts` 先红 26 项，实现后 30 项通过；补两条规则各先红 1 项，最终 32 项。新增 `Workbench/回合卡` 25 个故事，`ActivityLocate` 加了 `LocateFolded`。16 个原有故事因条目折起而失败，断言改成检查同一件事，一条没删；跟随到底的 `FollowEnd`、`SendMessage` 仍通过。Web 全量 1293 项通过，全仓 typecheck 通过。
- 变异检查：让定位不展开、回合号不加 `turnsBefore`，7 个故事全部失败；去掉"标题留在原处"，对应故事失败。
- 截图 38 张加实时连拍。coordinator 抽看了进行中（浅色）和长会话（深色，「回合 39 · 至少 9 步」到回合 42），与原型和 PRD 一致。
- 读屏：可访问性快照里 toolbar 名「回合 N 的 M 步」，每格「第 8 步：Bash pnpm test test/orders，出错」，只有一格可 Tab。真的 VoiceOver 没试，作为未验证项交给用户。
- C 自己定的，coordinator 接受并报给用户：
  - 只有正常结束的回合才有"最终回答"；被打断、出错、额度用完的回合，最后那段话算一步。
  - 开头消息取第一步之前的那条；只读到最近一段时，最早那块的第一条可能是中途追加的，不当成发起人。
  - 不认识的回合结果写成红灯「回合结束（结果）」，和原来逐条显示一致。
  - 开头的消息没送到时，折叠的卡片也显示它（未送达和原始错误）。
  - 等你回答时，刻度下面那行也写最新一步。
  - 标题按钮名字不变，用 `aria-describedby` 读出步数、状态和开头那一行。
  - 新行为：点标题展开或收起时，标题留在原处并放开跟随末尾，否则在末尾附近展开中间的回合，标题会被拉走 399px。
  - Web 的回合结束集合合成一份，在 `lib/timeline.ts`；Server 注释的指向交给 D 改。
- 未验证：900、1100 宽度没截图；最后一段话到回合结束之间约 0.9 秒步数多算 1（推断，原型同样，不进 known-issues，写进总的 session 总结）；`agent-inspect-session.sh` 报告未知。
- 主计划步骤 5、7 已勾选；步骤 8 文档部分已由 B、C 完成，一并勾选；步骤 9 的截图由 B、C 各自完成，全量测试由 C 最后跑过，一并勾选。
- 派 D 之前：账号 5 小时额度只剩约 2%（C 的状态栏，13:06），约 15:07 重置。D 要在 dev 组跑真实 claude，coordinator 等重置后再派。

B 签收记录：

- `962045d`，24 个文件，只含 B 自己的（`kb/todo.md` 上有别人未提交的改动，没碰）。单元测试先红后绿 31 失败 → 102 通过；Web 全量 1235 项通过，全仓 typecheck 通过；变异检查：让组件忽略隐藏细节和等你的形状，5 个相关故事全部失败。截图 14 张，coordinator 抽看了卡片流（浅色）和等你的那一行（深色），与原型一致。
- B 偏离主计划、coordinator 接受并报给用户的：
  - 你的消息在动态里原样显示，不去 Markdown（DESIGN.md 要求用户的文字原样，原有故事断言首尾空格保留）；只有 Agent 回复去 Markdown。
  - 「隐藏细节」按钮不带 `aria-pressed`：按钮文字会变，再标「已按下」读屏会读反。
  - 隐藏细节时仍显示「更早的动态没有记录」。
- 返工：额度用完那条的说明行只剩窗口和重置时间，当时定下的下一步看不到了。coordinator 让 B 把 `next` 拼进说明行（在 PRD「额度的窗口和重置时间等」范围内）。B 在 `92e66b3` 完成：先红 2 项，改完 85 项通过；Web 全量 1236 项通过。已签收。
- 主计划步骤 3、4、6 已勾选；步骤 8 里动态的部分已完成。
- B 交出：`IssueActivity.tsx` 有 8 个为原型保留的导出、`RecordMockups.stories.tsx` 头部注释一句过时，D 删原型时处理。

A 签收记录：

- 三个提交只包含 A 自己的文件，`packages/http` 单独提交并写明原因。
- 先红后绿：Server 3 失败 → 9 通过，Web 8 失败 → 107 通过。全量 Server 917 项、Web 1195 项通过，全仓 typecheck 通过。另对运行中的 dev Server 只读核对了 3 条会话，API 和数据库计数 6 次一致。
- A 自己定的：`prependOlder` 只在那一页带来新的第一条时才换 `turnsBefore`，防止并发翻页时晚到的页把回合号改大；假 Server 自己存一份集合；Server 测试直接往 `session_items` 写指定 kind；分成三个提交。coordinator 都接受。
- A 交出的：
  - 同样的并发翻页下 `hasOlder` 也可能被晚到的页改错。原有行为，下次翻页自己纠正。coordinator 决定不改。
  - 打断标记原位变成 `turn_end`，且恰好在已持有的第一条之前时，回合号少 1，直到读更早的页或刷新。条件很少见，刷新即恢复，不进 known-issues，写进总的 session 总结。
  - Web 里回合结束集合有三份，已转给 C。
- 主计划步骤 1、2 已勾选；步骤 3 等 B 做完 `activityDetailsHidden` 再勾。

| 任务 | 状态 | Agent / tab | 结果提交 | 监视器 |
|---|---|---|---|---|
| A | 已签收 | wbact-a-data / claude / w1B:t5C (w1B:p71) | 1c053ab、aa860d2、0c44231 | bv1e61jkh 已结束（settled: done） |
| B | 已签收 | wbact-b-activity / claude / w1B:t5D (w1B:p72) | 962045d、92e66b3 | bnp5flzqe、b7s0l785w 都已结束（settled: done） |
| C | 已签收（含用时返工） | wbact-c-turns / claude / w1B:t5E (w1B:p74) | 1f737a0、a53cb12 | 全部结束（settled: done） |
| E | 已签收 | wbact-e-noturn / claude / w1B:t5G (w1B:p76) | b075bda、f19b935、d86c11e | b82npo4pk 已结束（settled: done） |
| D | 已签收 | wbact-d-accept / claude / w1B:t5F (w1B:p75) | 4f860b6 | bs0sg0b36 已结束（settled: done） |
