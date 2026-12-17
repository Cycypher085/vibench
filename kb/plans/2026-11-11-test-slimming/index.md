---
created: 2026-11-11
tags:
  - testing
  - storybook
  - acceptance
  - agents
---

# 测试精简：日常只跑单元测试，UI 测试只留核心页面，验收文档重写

## PRD

### 背景

开发和验收的大部分时间花在测试上：做事会话改代码约 10 分钟，测试要 37–48 分钟；Codex 验收会话 30–60 分钟，其中测试命令占 20–47 分钟。真正发现问题的是一分钟左右的 Server 测试和用真实 claude 做的走查。复盘见 `kb/notes/2026-11-11-test-time-analysis.md`，主要原因有四条：

- 1775 个故事在日常测试里，Web 全量要 9 分钟；托管 Web 的浏览器检查和 deploy 测试也在默认的 `pnpm test` 里。
- 一个偶发用例会让整轮测试中途退出，卡住的故事没有超时，输出不落盘，agent 只能一遍遍重跑。
- 测试规则散在根 `AGENTS.md`、`apps/web/AGENTS.md`、`storybook.md`、`acceptance.md` 等多处，彼此矛盾。
- `acceptance.md` 有 114KB，把大型分期验收的做法（截图矩阵、独立核对、全量先行）变成了每次验收的默认动作。

Vibench 是绿地项目，代码迭代得比故事快，大量故事是设计过程留下的产物，已经过时。

### 目标

- 做事会话收尾的测试控制在几分钟内。
- 验收的时间花在真实走查上，不花在重跑全量上。
- 规则少而清楚：多写单元测试，UI 只测核心页面，在 Chromium 里过一遍就够。

### 要做的事

| 期 | spec | 内容 | 谁做 |
|---|---|---|---|
| 测试分层与护栏 | `test-tiers.md` | 默认 `pnpm test` 只跑单元测试；重的检查拆成按需的命令；一个包失败不打断其他包；输出自动存文件；重的命令全机排队、限时；修偶发用例；删除过时的非 UI 测试；改写根 `AGENTS.md` 和各包 `AGENTS.md` 的测试规则 | 一个 tab |
| 故事精简 | `story-pruning.md` | 只留 6 个核心页面的少量故事，其余故事、为它们准备的假数据和假 Server 的测试全部删除；重写 `storybook.md` | 单独一个 tab |
| 验收文档重写 | `acceptance-docs.md` | `acceptance.md` 重写成短的核心规则加 brief 模板，走查步骤拆到单独的文件；精简 `stack.md`、`e2e-scenarios.md` | 单独一个会话 |
| 总验收 | 本 plan「测试与验证」 | 计时跑新命令，查文档里还有没有旧说法 | Codex |

### 新的测试约束

三期都以这几条为准；它们写进根 `AGENTS.md`，是唯一的一处：

1. **多写单元测试**：逻辑、数据和接口的行为都由单元测试守着。新功能先写测试再实现，修 bug 先写复现。
2. **UI 测试只测核心页面**：首页、项目页、Issue 页、新建 Issue、Workbench、Plan 审阅。每页几个故事，确认在 Chromium 里能打开、关键内容在就够了。不给组件写故事，不逐个状态写断言；界面改动在 dev 组或核心页面的故事里截图看一眼。
3. **默认只跑单元测试**：改的过程中只跑相关文件，收尾跑一次根目录 `pnpm test` 和 `pnpm typecheck`。其他检查只在改到对应部分时跑，全部检查只在分期工作的最终验收跑。
4. **写完的测试必须运行，慢就优化**：后端测试和 UI 测试都一样。一个测试文件跑了 5 秒以上，或者占满 CPU，就精简（删掉重复的用例、减少数据量）或者提高效率（用假时钟和可注入的时限代替真实等待、共用准备好的数据），然后再提交。
5. **不重跑、不追别人的失败**：看失败就读日志，只重跑失败的文件；失败出在这次没改的文件里，报告出来，不去追。验收复用做事会话在同一份代码上跑出的结果。

### 不做的事

- 不改 Vibench 产品发给 Agent 的提示词。验收提示词已经写了复用结果、只在被要求时完整走查。
- 不把故事迁到 happy-dom，也不给 Server 测试换模板库。单元测试已经够快，瓶颈不在这里。
- 不精简根 `AGENTS.md` 里与测试无关的部分。
- 不删除 Storybook 本身：核心页面的故事仍然可以在 `storybook` 组里打开、截图。

### 验收标准

- [x] 本机空闲时，根目录 `pnpm test` 在 3 分钟内跑完，不含故事、托管 Web 的浏览器检查、构建检查和 deploy 测试；一个包失败，其他包照样跑完。
- [x] 每次测试的完整输出都存成文件，结束时打印用时、失败的文件和日志路径。
- [x] `pnpm test:stories` 只有 6 个核心页面、不超过 30 个故事，2 分钟内跑完。
- [x] 重的命令（故事、托管、全部）同一时刻只跑一个，后来的会排队；超过时限会自动结束，并指出卡在哪里。
- [x] Dispatcher 的偶发用例在负载下连续通过。
- [x] 测试规则只在根 `AGENTS.md` 写一处，不超过 20 行；其他文档只链接过去，不再各写一份规则和耗时。
- [x] `acceptance.md` 不超过 120 行，含 brief 模板；走查步骤在单独的文件里。
- [x] 过时的测试已删除：故事、假 Server 的测试、早已上线的迁移的回填测试、旧格式的测试。

## Tech Design

### 方案

三期大体互不重叠，可以并行，每期只改自己名下的文件（见下面的文件归属）。命令名和新文档的文件名在这里定死，各期按这里引用，不用等别期做完：

| 命令（根目录） | 内容 | 什么时候跑 |
|---|---|---|
| `pnpm test` | 各包的单元测试：Server、Web 逻辑、Dispatcher、cli、relay（不含慢测试）、packages、e2e 里不起浏览器、不用真实 Agent 的部分 | 每个开发任务收尾一次 |
| `pnpm typecheck` | 不变 | 收尾 |
| `pnpm test:stories` | 核心页面的故事（Chromium） | 改了这些页面时 |
| `pnpm test:hosted` | e2e 的托管 Web 和隧道浏览器检查、Web 的构建检查（`test:build`）、relay 的慢测试 | 改了 relay、隧道、`src/hosted/`、`sw/`、`sandbox/` 或构建配置时 |
| `pnpm test:deploy` | `deploy/test/live.test.ts`、`relay.test.ts`（即原来的 `test:live`） | 改了 `deploy/` 时 |
| `pnpm test:all` | 依次跑上面全部，一项失败不影响后面几项 | 只在分期工作的最终验收 |

- 新文档：走查步骤拆到 `kb/docs/acceptance-steps.md`，`kb/docs/acceptance.md` 只留核心规则和 brief 模板。
- 根 `AGENTS.md` 的测试规则、各命令和 Documentation 索引的写法，都由「测试分层与护栏」那一期统一改，另外两期不碰根 `AGENTS.md`。
- 关键决策：故事不是靠打标签移出日常，而是整体移出默认命令并大量删除。打标签之后，故事照样每天要维护，过时的问题解决不了。

### 文件归属

| 期 | 只改这些 |
|---|---|
| 测试分层 | 根 `package.json`、`scripts/`、各包 `package.json` 的 test 脚本和 vitest 配置、`apps/e2e/src/hosted/`、`apps/{server,dispatcher,cli,relay,e2e}/test/`、`packages/*/test/`、根 `AGENTS.md`、`apps/{server,dispatcher,cli,relay,e2e}/AGENTS.md`、`packages/*/AGENTS.md`、`kb/docs/deployment.md`、`kb/docs/claude-code-behavior.md` 里提到测试命令的句子 |
| 故事精简 | `apps/web/src/**/*.stories.tsx`、`apps/web/src/storybook/`、`apps/web/.storybook/`、`apps/web/test/`（不含 `test/build/`）、`apps/web/AGENTS.md`、`apps/web/DESIGN.md`、`kb/docs/storybook.md`、`kb/docs/web/*.md` |
| 验收文档 | `kb/docs/acceptance.md`、`kb/docs/acceptance-steps.md`（新建）、`kb/docs/stack.md`、`kb/docs/e2e-scenarios.md` |

- 要改名下以外的文件时，先 `git status` 看它有没有别人未提交的改动：没有就改，用 `git commit -- <路径>` 提交；有就不改，把要改的地方写进报告。
- 多个 agent 共用一个工作区和 git index，提交一律用 `git commit -- <路径>`，不能只写 `git commit`。

### 实施步骤

- [x] 测试分层与护栏（`test-tiers.md`），与验收文档重写并行
- [x] 验收文档重写（`acceptance-docs.md`），只动文档
- [x] 故事精简（`story-pruning.md`）：等别的 agent 在 `apps/web` 里的改动提交后再开始（`git status --short apps/web` 为空）
- [x] 总验收（Codex）：三期都提交后进行，按下面「测试与验证」
- [x] 协调者收尾：
  - 改写 memory 里 `feedback_tests_go_to_acceptance_agent`：验收默认不跑全量。
  - `feedback_test_scope_small_changes` 并入根 `AGENTS.md` 后删除。
  - 在 `kb/next-up.md` 记一条：11-14 用扫描脚本对比改动前后每条会话的测试用时。

### 测试与验证

总验收在根目录按顺序做。每一步记下墙钟时间，输出用新的落盘机制保存：

1. **单元测试**：机器空闲时（先看 `uptime`）跑 `pnpm test`，记用时，应在 3 分钟内。再跑一次，查看日志文件和结束时打印的摘要。
2. **一个包失败不影响其他包**：临时在某个包里放一个必定失败的测试，跑 `pnpm test`，确认其他包都跑完了、摘要里列出了这个失败。验完删掉，不要提交。
3. **类型检查**：`pnpm typecheck` 通过。
4. **故事**：`pnpm test:stories` 在 2 分钟内跑完，故事数不超过 30。
5. **排队**：另开一个终端，在故事还在跑时再跑一次 `pnpm test:stories`，确认后一个在等前一个。
6. **限时**：用 spec 里留的测试方法（例如把时限调到很短）确认超时会结束进程，并打印卡在哪里。只做一次，不要提交。
7. **全部检查**：`pnpm test:all` 跑一次，记各项用时。
8. **文档核对**：
   - 在仓库里（不含 私有会话归档、`kb/plans`、`kb/notes`、`kb/reviews`、`tmp`）搜 `test:logic`、`test:live`、`5–6 分钟`、`6 分钟以上`、`全部故事`、`Web 的状态用 Storybook 验收`，以及已删除的故事文件名，应当搜不到。
   - 测试规则只在根 `AGENTS.md` 写一处。
   - `acceptance.md` 不超过 120 行，`storybook.md` 不超过 80 行。
9. **报告**：逐条写 PRD 验收标准的结果和证据（日志路径、用时），存到 `tmp/2026-11-11-test-slimming/acc/`。

### 风险与待定

- **删掉的故事里有一部分在守真实的交互行为**（例如键盘拖拽、提问卡片的草稿）。处理办法：这类行为有对应的逻辑测试就删故事；没有的，在故事精简那一期写成逻辑测试，或者记进报告，不保留故事。
- **默认不跑托管 Web 的浏览器检查**，改到托管路径时如果忘了跑 `test:hosted`，问题要到分期验收才会发现。缓解办法：根 `AGENTS.md` 的命令表写明哪些目录改了要跑它。
- **新的 `pnpm test` 能否在 3 分钟内跑完**，是根据现有日志估算的（Dispatcher 70–87 秒是瓶颈），没有实测。
