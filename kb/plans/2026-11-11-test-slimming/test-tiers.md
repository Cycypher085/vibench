---
created: 2026-11-11
tags:
  - testing
  - tooling
  - agents
---

# 测试分层与护栏：默认只跑单元测试，重的检查按需跑

总 plan：`kb/plans/2026-11-11-test-slimming/index.md`。先读它的「新的测试约束」「方案」和「文件归属」。

## PRD

### 背景

根目录 `pnpm test` 要 11–12 分钟，里面有故事、托管 Web 的浏览器检查、Web 构建、deploy 测试，改什么都要一起跑。一个偶发用例会让整轮测试中途退出，剩下的包只能逐个补跑；卡住的故事不会超时；输出不落盘，看不到失败就只能重跑。

### 目标

- 根目录 `pnpm test` 只跑单元测试，3 分钟以内跑完。
- 其他检查各有自己的命令，只在改到对应部分时跑。
- 测试不会因为一个包失败而中途停下，不会无限卡住，结果不用重跑就能看。

### 功能与交互

- **命令**：根目录的 `pnpm test`、`test:stories`、`test:hosted`、`test:deploy`、`test:all`，各跑什么见总 plan「方案」。原来的 `test:live` 改名为 `test:deploy`。
- **一个包失败，其他照跑**：结束时列出每一项的结果。
- **输出存文件**：每次运行的完整输出存到 `tmp/test-runs/<命令>-<时间>.log`。结束时打印每一项的用时、退出码、失败的文件或用例，以及日志路径。
- **Node 版本不对就立刻停**：版本和 `mise.toml` 不一致时，直接退出并说明怎么用 mise 运行，不会跑到一半才发现。
- **重的命令全机排队**：`test:stories`、`test:hosted`、`test:all` 同一时刻只跑一个，不管它在哪个 checkout 或 worktree。后来的会打印正在跑的是谁（命令、目录、跑了多久），然后排队等。
- **限时**：每个命令有时限，到时结束整组进程，摘要写明超时，并附上最后几行输出（能看出卡在哪个故事或文件）。时限可以用环境变量临时改小，用来验证这个行为。
- **偶发用例修好**：Dispatcher 那几条在负载下失败的用例不再失败。
- **过时的非 UI 测试删掉**。

### 不做的事

- 不处理故事本身（另一期）。
- 不缓存托管 e2e 的构建：它已经移出日常。
- 不改 Server 测试的建库方式。

### 验收标准

见总 plan「验收标准」的第 1、2、4、5、6、8 条；第 8 条只看非 UI 的部分。

## Tech Design

### 现状

- 根 `package.json`：`test` 是 `pnpm test:live && pnpm -r test`，`test:live` 是 `mise exec -- node --test deploy/test/live.test.ts deploy/test/relay.test.ts`。`pnpm -r` 默认遇到第一个失败就退出。
- `apps/web/package.json`：`test` 是 `vitest run`，跑 `vitest.config.ts` 里的三个 project：logic、build、stories。
- `apps/e2e/vitest.config.ts`：没有 `VIBENCH_E2E=1` 时跳过用到真实 Agent 的场景，但托管 Web 和隧道的浏览器检查默认就跑（`test/tunnel.test.ts`、`hosted.test.ts`、`hosted-pairing.test.ts`、`hosted-push.test.ts`、`hosted-sandbox.test.ts`、`hosted-security.test.ts`，合计约 533 秒；`fileParallelism: false`，文件逐个跑）。
- `apps/relay/test/resources.test.ts` 有 100 MiB 流量和 30 秒的慢读端，约 30 秒。
- Dispatcher 的偶发用例：
  - `apps/dispatcher/test/codex-transport.test.ts:58`「invalid RPC envelopes…」：8 次真实起进程，塞在默认 5 秒的时限里，近 10 天在日志里失败约 40 次。
  - `apps/dispatcher/test/session-manager.test.ts` 里几条 shutdown 用例（336、348、386、400、456 行附近）和「打断 > 打断当前回合」，失败 14–24 次。
- Dispatcher 的慢用例：`install.test.ts` 的 `stuck` 状态等满真实的 10 秒；`event-store.test.ts:408` 写 1200 个 8 KiB 事件，约 10 秒。
- `apps/server/test/migration.test.ts` 有 71 个测试，大部分核对已经在 live 执行过的迁移的数据回填。live 最近一次迁移前的备份是 `before-20261110170158_appearance_settings`，说明到这一个为止都已执行。
- `apps/server/test/legacy-formats.test.ts` 有 20 个测试，测 10-09 之前旧格式提问的等待、回答和 detached 流程。

### 方案

1. **新增 `scripts/test-run.ts`**，根目录的五个命令都经它运行：`mise exec -- node scripts/test-run.ts <unit|stories|hosted|deploy|all>`。
   - 用一个脚本统一做「落盘、摘要、排队、限时、版本检查」，比在各包的脚本里分别处理简单，Claude 和 Codex 也都会经过它。
   - 被否决的备选：只靠规则让 agent 自己 `tee`。#56 就是规则写了也没照做。
2. **各包的 `test` 脚本只保留单元测试**。根目录 `unit` 就是 `pnpm -r --no-bail test`，再加上 `scripts/` 自己的测试。
3. **偶发用例先找出原因再修**：修测试的写法；确属产品代码的 bug 就先写复现再修。

### 逻辑变动

**`scripts/test-run.ts`**（先在 `scripts/test/test-run.test.ts` 写行为测试，用 `node --test` 跑）：

- **各命令的步骤**：

  | 命令 | 步骤（按顺序） |
  |---|---|
  | `unit` | `pnpm -r --no-bail test`；`node --test scripts/test/*.test.ts` |
  | `stories` | `pnpm --dir apps/web test:stories` |
  | `hosted` | `pnpm --dir apps/e2e test:hosted`；`pnpm --dir apps/web test:build`；`pnpm --dir apps/relay test:slow` |
  | `deploy` | `node --test deploy/test/live.test.ts deploy/test/relay.test.ts` |
  | `all` | 依次跑 `unit`、`stories`、`hosted`、`deploy` |

  每一步都会跑，前面失败不影响后面；有任何一步失败，整体退出码就不为 0。
- **Node 版本**：从根 `mise.toml` 读 node 的主版本号，和 `process.versions.node` 比较，不一致就退出（码 2），提示「用 `mise exec -- pnpm …` 运行」。根 `package.json` 的脚本本身以 `mise exec --` 开头，正常调用不会碰到。
- **落盘**：日志写在当前 checkout 的 `tmp/test-runs/<命令>-<YYYYMMDD-HHMMSS>.log`。子进程的 stdout 和 stderr 同时写屏幕和文件。
- **摘要**：
  - 每一步的命令、退出码、用时。
  - 从输出里挑出失败的行：vitest 的 `FAIL `、`×`；bun 的 `(fail)`；`node --test` 的 `not ok`。去重，最多 40 行。
  - 日志路径。
- **排队**（`stories`、`hosted`、`all`）：
  - 锁是全机共享的目录 `/tmp/vibench-test-heavy.lock/`，用 `mkdir` 原子创建，里面的 `owner.json` 记 pid、命令、cwd、开始时间。
  - 锁已存在且 pid 还活着：打印「等待 <命令>（<cwd>，pid <pid>，已跑 N 分钟）结束」，每 5 秒检查一次。
  - pid 已经不在：接管这把锁。
  - 正常退出、出错、收到 SIGINT 或 SIGTERM 时都要释放锁。
- **限时**：
  - 时限：`unit` 8 分钟、`stories` 6 分钟、`hosted` 25 分钟、`deploy` 5 分钟；`all` 里每一步沿用各自的时限。
  - `VIBENCH_TEST_LIMIT_SECONDS` 覆盖每一步的时限，用来验证这个行为。
  - 子进程用 `detached: true` 启动，超时时 `process.kill(-pid, 'SIGTERM')`，5 秒后改用 SIGKILL。
  - 摘要写「超时」和最后 15 行输出。

**各包脚本和配置**

- `apps/web/package.json`：`test` 改为 `vitest run --project logic`，删掉 `test:logic`。`test:stories` 加 `--reporter=verbose`，每个故事跑完就打一行，卡住时最后一行就是位置。`test:build` 不变。
- `apps/e2e`：
  - `vitest.config.ts` 定义托管和隧道浏览器文件的清单（上面那 6 个，以 grep `HostedHarness`、tunnel harness 的结果为准）。没有 `VIBENCH_E2E_HOSTED=1` 时排除它们，有时只跑它们。
  - `package.json` 加 `test:hosted`：`VIBENCH_E2E_HOSTED=1 vitest run`。
  - `VIBENCH_E2E=1` 的 `e2e` 脚本保持原样。它是用真实 Agent 的联调，要不要带托管文件，按 `apps/e2e/AGENTS.md` 现在的说法决定，不扩大。
- `apps/relay`：`vitest.config.ts` 默认排除 `test/resources.test.ts`；`package.json` 加 `test:slow`，只跑这个文件。
- 根 `package.json`：
  - `test`、`test:stories`、`test:hosted`、`test:deploy`、`test:all` 都是 `mise exec -- node scripts/test-run.ts <命令>`。
  - 删掉 `test:live`；`test:publish` 不变。

**偶发与慢的用例**（`apps/dispatcher/test/`）

- `codex-transport.test.ts:58`：每种坏信封拆成一个 `test.each` 用例，各自起进程，并给出明确的时限。
- `session-manager.test.ts`：
  - 先在 `tmp/` 的旧日志里找这几条的失败信息（`grep -rn "session-manager" tmp/ --include=*.log`），判断是测试对时序的假设不对，还是产品代码有竞态。
  - 测试的问题就改测试；产品代码的问题就先写复现再修。
  - 在负载下验证：另一个终端跑 Server 全量的同时，`mise exec -- bun test test/session-manager.test.ts` 和 `test/codex-transport.test.ts` 各连续跑 20 次，全部通过。
- `install.test.ts`：`stuck` 状态的时限改成可以从参数注入，测试里用 100 毫秒左右。
- `event-store.test.ts:408`：先看这条用例在测什么。如果在测超过某个大小阈值后的压缩，就把阈值做成可注入的，再减少事件数量；不要为了快而让它测不到原来的行为。

**过时的非 UI 测试**

- `apps/server/test/migration.test.ts`：
  - 删掉核对已执行迁移的数据回填的测试，也就是 `20261110170158_appearance_settings` 及之前的那些迁移。
  - 留下迁移机制本身的测试：迁移前备份、没有待执行的迁移时不备份、内存库不备份、迁移出错时整库撤销（少行、删表、外键）、Server 使用完整迁移链。
  - 测试里用到的 helper 没人用了就一起删掉。
- `apps/server/test/legacy-formats.test.ts`：
  - 先读测试，弄清「旧格式」指什么。再用只读方式查 live 库（`sqlite3 -readonly "file:/Users/alice/Code/vibench-live/.live/data/vibench.sqlite?mode=ro"`，只用 SELECT），看有没有还在等待中的旧格式请求。
  - 没有：删掉等待、回答、detached 的流程测试；如果历史里还有旧格式的行，只留读取兼容的测试。
  - 有：保留，写进报告。
  - 不能读 live 的其他文件。
- **再扫一遍** Server、Dispatcher、cli、relay、packages、e2e 的测试，按这几条删除：
  1. 测的是已删除或停用的功能。cli 停用的写命令只剩下报错的测试，保留。
  2. 测的是已执行迁移的回填。
  3. 同一行为在几层重复覆盖：留最底层的那个。
  4. 只断言文案措辞或固定格式、不代表行为的。

  每删一组都在报告里写清楚理由。用真实 Agent 的 e2e 场景（`*.e2e.test.ts`）本来就不在日常里，不删。

**文档**（规则只写一处，其他地方删掉耗时和规则，只链接）

- 根 `AGENTS.md`：
  - 删掉「必须遵守」里的「**Web 的状态用 Storybook 验收**」那一条。
  - 「开发」里的「数据和逻辑相关的新功能先写行为测试」和「**测试按改动跑**」整段，换成新的「## 测试」一节，下面是草稿，可以改措辞，但内容不加、篇幅不超过 20 行。
  - 模块表里 `apps/e2e` 一行的「托管 Web 的浏览器检查默认就跑」改成「托管 Web 和隧道的浏览器检查在 `pnpm test:hosted`」。
  - 「改了 Server 的会话逻辑…」那一条里的 `kb/docs/acceptance.md` 改为 `kb/docs/acceptance-steps.md`。
  - Documentation 索引：
    - `storybook.md`：「核心页面的故事：有哪些、怎么跑、怎么截图。改这几个页面之前读」。
    - `acceptance.md`：「验收的规则和 brief 模板。派验收任务、写验收 brief 或做验收之前读」。
    - 新增 `acceptance-steps.md`：「真实走查的各步操作。plan 的验证一节要走查时，挑步骤和照着操作时读」。
    - `stack.md`、`e2e-scenarios.md` 两行保留，句子缩短。

  ```markdown
  ## 测试

  - 多写单元测试：逻辑、数据、接口的行为都靠它守。新功能先写测试再实现，修 bug 先写复现。
  - 写完的测试必须运行（后端和 UI 都一样）。一个测试文件超过 5 秒或占满 CPU，就精简（删重复、减数据量）或提效（假时钟、可注入的时限代替真实等待），再提交。
  - UI 只测核心页面（首页、项目页、Issue 页、新建 Issue、Workbench、Plan 审阅）：每页几个故事，在 Chromium 里能打开、关键内容在就够了。不给组件写故事，不逐个状态写断言；界面改动在 dev 组或核心页面的故事里截图看一眼（`kb/docs/storybook.md`）。
  - 改的过程中只跑相关文件：包目录里 `pnpm exec vitest run test/<文件>`，Bun 的包 `mise exec -- bun test test/<文件>`。收尾在根目录跑一次 `pnpm test` 和 `pnpm typecheck`。

  | 根目录命令 | 跑什么 | 什么时候跑 |
  |---|---|---|
  | `pnpm test` | 各包的单元测试 | 每个开发任务收尾 |
  | `pnpm test:stories` | 核心页面的故事 | 改了这几个页面 |
  | `pnpm test:hosted` | 托管 Web 和隧道的浏览器检查、Web 构建、中转的慢测试 | 改了 `apps/relay`、隧道、`apps/web` 的 `src/hosted/`、`sw/`、`sandbox/` 或构建配置 |
  | `pnpm test:deploy` | `deploy/` 的测试 | 改了 `deploy/` |
  | `pnpm test:all` | 以上全部 | 只在分期工作的最终验收 |

  - 输出存在 `tmp/test-runs/`，结束时打印失败的文件和日志路径。看失败就读日志，只重跑失败的文件。
  - 失败出在这次没改的文件里（几个 agent 共用工作区），报告出来，不去追。验收复用做事会话在同一份代码上跑出的结果，不重跑。
  ```

- `apps/{server,dispatcher,cli,relay,e2e}/AGENTS.md`、`packages/{connection,noise}/AGENTS.md`：
  - 测试相关的句子只留「这个包的 `pnpm test` 包括什么、怎么只跑一个文件」，以及只对这个包成立的坑。
  - 删掉耗时和「收尾时跑一次」之类重复根目录的规则。
  - `apps/e2e/AGENTS.md` 里托管文件的几条，改成「在 `pnpm test:hosted` 里跑」；各条的长说明有对应的源码或文档时就删短。
- `kb/docs/deployment.md`：`pnpm test:live` 改为 `pnpm test:deploy`。
- `kb/docs/deployment.md`、`kb/docs/claude-code-behavior.md` 里其他提到测试命令的句子，按新命令改。

### 实施步骤

- [ ] 写 `scripts/test/test-run.test.ts`：摘要挑失败行、版本检查、锁（等待、接管）、超时结束进程组。
- [ ] 实现 `scripts/test-run.ts`，`node --test scripts/test/test-run.test.ts` 通过。
- [ ] 改各包的脚本和配置（web、e2e、relay），改根 `package.json`。提交说明里写明原因：根目录配置单独提交。
- [ ] 修 Dispatcher 的偶发用例和慢用例，在负载下各连续跑 20 次通过。
- [ ] 删除过时的非 UI 测试（迁移回填、旧格式、再扫一遍），每组单独提交，提交说明写理由。
- [ ] 改文档：根 `AGENTS.md` 和各包 `AGENTS.md`、`deployment.md`、`claude-code-behavior.md`。
- [ ] 收尾：机器空闲时跑一次根目录 `pnpm test`，记下用时和日志路径；跑 `pnpm typecheck`。不跑 `test:all`，它留给总验收。

### 测试与验证

- `scripts/test/test-run.test.ts` 覆盖排队、超时、摘要和版本检查。
- 改过的包各自跑一次 `pnpm test`，最后在根目录跑一次 `pnpm test`，摘要里没有失败，用时在 3 分钟内。
- 失败出在别的 agent 正在改的文件里（看 `git status` 和失败文件是不是本任务改的），记进报告，不去追。

### 风险与待定

- 托管浏览器文件的清单以 grep 结果为准，可能比上面列的 6 个多一两个。
- `pnpm -r --no-bail` 在每个包都通过时退出码为 0、有包失败时不为 0，这一点要在实现时确认。
- 改 `apps/relay`、`apps/web`、`apps/server` 里的 `.ts` 时，编辑后的格式化 hook 会重排整个文件。这几处用脚本做精确替换，不用编辑工具，保证 diff 里只有本次的改动。`.md` 不受影响。
- 和其他 agent 共用工作区和 git index：提交一律用 `git commit -- <路径>`；不改名下以外的文件（见总 plan「文件归属」）。
