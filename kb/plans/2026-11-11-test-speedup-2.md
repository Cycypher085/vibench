---
created: 2026-11-11
tags:
  - testing
  - e2e
  - hosted
---

# 测试再提速：托管 e2e 简化并按改动挑文件，Server 测试不再等满命令超时

接着 `kb/plans/2026-11-11-test-followups.md`（经过见 `私有归档·2026-11-11-test-followups.md`）。测试规则以根 `AGENTS.md`「测试」为准，尤其是最后一条：修偶发靠确定性复现，重的命令一次只跑一组。

本 plan 由协调者（Claude）写。「已定的决定」一节注明了哪些是用户定的；协调者自己定的，执行时有更好的做法可以偏离，在报告里写明理由。

## PRD

### 背景

- **托管 e2e 太慢。** 全量 `test:all` 约 15–17 分钟，三分之二花在托管 e2e 上（e2e 约 8 分钟，加上 Web 构建检查和中转慢测试，`test:hosted` 共 9–10 分钟）。每条用例都从零起中转、Server、构建一次托管 Web、两个静态站点和一个 Chromium，单次 4.7–6.4 秒，一轮约 80 次，占了约一半时间，CPU 也主要耗在这里。
- **什么时候跑托管 e2e，现在按目录判断，又宽又漏。**
  - 宽：`packages/connection` 里还放着 `API_VERSION`、推送信封、附件规则、页面片段、通行密钥，改附件命名、加一次 `API_VERSION` 也要跑整套。
  - 漏：Web 的页头、导航、页面，Server 在 `src/relay/` 之外的通行密钥、登录、推送逻辑，都能把托管 e2e 弄坏，却不在清单里。f4916caf 把「提示词」挪进账号菜单，7 条托管用例坏了，到分期验收的 `test:all` 才发现。
  - 发布：`./deploy_all.sh` 发布托管 Web 前只跑构建检查，不跑 e2e。
- **Server 测试等满命令超时。** 测试 harness 的 `commandTimeoutMs` 是 500，有 45 处 `dispatcher.ignore(...)` 让命令不回复，用例就等满这 500 ms。`restart`、`plan-review-requests`、`issue-lifecycle`、`attention`、`usage-limit` 因此在 4.4–6.4 秒。

### 目标

- 托管 e2e 在机器空闲时 6 分钟以内跑完，并且不比现在更容易偶发失败。
- 做事会话和发布脚本按实际改动挑出要跑的托管 e2e 文件，没有相关改动就不跑；挑的规则写在代码里，有测试守着，不靠 agent 读文档判断。
- Server 测试不再为「让命令保持在途」等满超时。

### 两个任务

| 任务 | tab | 内容 |
|---|---|---|
| C：命令在途不等超时 | `ts2-hold` | 给测试的假 Dispatcher 加 `hold()`，改掉等满命令超时的用例 |
| D：托管 e2e 简化与按改动挑文件 | `ts2-hosted` | `kb/todo.md`「简化 `pnpm test:hosted`」的 ①–④；`pnpm test:hosted --changed`；`deploy_all.sh` 发布托管 Web 前按改动跑托管 e2e |

两个任务并行（用户定的），各改各的文件，见「文件归属」。

### 不做的事

- 不改产品行为。产品代码只能加可选的、可注入的参数，默认值不变。
- 每条用例照旧各起一套 Server 和中转，不共用：这是隔离的代价（用户定的）。
- 不靠 skip、retry、加长时限让测试变绿。

### 验收标准

- [x] D：机器空闲时（先看 `uptime`）`pnpm test:hosted` 全部通过；报告里有 e2e 一步改前、改后的用时，改后在 6 分钟以内，或者写明还差在哪里。
  - e2e 10m00s → 6m04s，整条 11m31s → 7m31s。多出的 4 秒和剩下的时间花在产品的真实等待上（沙箱经真实网络加载 CDN、重连、通知），见 d-report「结论」「还能做的」。
- [x] D：`pnpm test:hosted --changed [<基准提交>]` 按改动挑文件，挑的规则有单元测试；没有相关改动时什么都不跑，并打印原因。下面几种改动都能挑出正确的文件：只改附件规则、只加 `API_VERSION`、改 Web 的页头或导航、改 Server 的通行密钥或登录、改推送、改隧道帧、改中转。
  - 偏离：Web 不按目录写 glob，改成「托管用例打开的入口 → 检查」加静态遍历 import（`apps/e2e/src/hosted-changes.ts`）。
- [x] D：根 `AGENTS.md` 命令表里 `test:hosted` 那一行改成跑 `--changed`；`deploy_all.sh` 发布托管 Web 前跑 `pnpm test:hosted --changed <线上托管 Web 的提交>`。
  - 协调者审阅后补改（`1f9d36ac`）：中转或托管 Web 只要有一个要发布就跑，基准取两者里较旧的线上提交。
- [x] C：`hold()` 已加，为了「在途」而等满超时的用例都改用它；报告里有这几个文件改前改后的用时（成对测量），改后在 5 秒以内，或者写明原因。Server 全部测试通过。
  - 偏离：要的就是超时的用例改用 `timeOut()`，直接回复和真超时相同的结果，没有改短 `commandTimeoutMs`；`restart.test.ts` 拆成两个文件。

报告：`tmp/2026-11-11-test-speedup-2/{c,d}-report.md`；经过见 `私有归档·2026-11-11-test-speedup-2.md`。

## Tech Design

### 任务 C：命令在途不等超时

现状：`apps/server/test/support/fake-dispatcher.ts` 的 `ignore(name)` 让这类命令永远不回复。`test/support/harness.ts` 给测试 Server 配了 `commandTimeoutMs: 500`，所以用了 `ignore` 的用例最后要等满 500 ms，命令才以超时结束。45 处 `.ignore(` 分两类（来自 `tmp/2026-11-11-test-followups/b-report.md`「仍超过 5 秒的文件」）：

1. **只要命令「还在途」**，好检查同时来的请求被拒绝或排队；最后的 `await` 只是把它等完。
   - 给 FakeDispatcher 加 `hold(name)`：收下这类命令先不回复，返回 `release(result?)`，调用时按原来的回复规则（或给定的结果）回复。
   - 这类用例改成检查完就 `release()`，不再等超时。
   - 注意：用例原来断言的是超时之后的状态（例如 504、会话状态），换成 release 之后断言要跟着改成正常回复后的状态。断言的意思变了的，不要硬换，留在第 2 类。
2. **要的就是超时**（期望 504 或命令被拒）。
   - 这类用例的测试 Server 可以单独设更短的 `commandTimeoutMs`（例如 100–150 ms）。前提是同一条用例里没有别的、需要正常回复的命令；有的话，在高负载下可能被误判为超时，就保持 500。
   - 拿不准就不改，写进报告。

做法：

- 先读 `fake-dispatcher.ts`、`harness.ts`，再逐处看 45 处 `.ignore(` 属于哪一类，列进报告。
- 先给 `hold()` 写测试（`test/support/` 现有测试的写法），再改用例。
- 用时用成对测量：B 的脚本 `tmp/2026-11-11-test-followups/b/pair.ts`、`pair-final.sh`，在 HEAD 的临时 worktree 里与当前代码交替单独跑同一个文件，各 2 轮取最小值。用完删掉临时 worktree：`git worktree remove`，不要用 `git clean`。
- 改后还超过 5 秒的，可以按 `describe` 拆文件（总量不变，但各文件能并行），写明。

### 任务 D：托管 e2e 简化与按改动挑文件

先读：`apps/e2e/AGENTS.md`、`kb/docs/e2e-scenarios.md`「设备隧道与托管 Web」及之后几节、`apps/e2e/src/hosted/harness.ts`、`apps/e2e/src/tunnel/harness.ts`、`apps/e2e/vitest.config.ts`、`scripts/test-run.ts`、`deploy_all.sh`。

**1. 先量（一次）**：机器空闲时跑一次完整的 `pnpm test:hosted` 作为基线，记 e2e 一步的总用时和各文件用时（vitest 的 junit 或 json reporter）。再选两三个典型用例，量出准备环境、开页面、关闭各花多久，A 的脚本 `tmp/2026-11-11-test-followups/a/harness-cost.ts` 可以复用。之后改的过程中只跑相关的文件。

**2. 简化**，按 `kb/todo.md` 那一项的顺序，按性价比做：

- ① **Chromium 每个文件只启动一次**，每条用例开新的 browser context。context 之间不共享 cookie、service worker、存储。推送用例用的 CDP 会话按 context 开，确认 `hosted-push` 的诊断（`push-browser.ts`）照常工作。
- ② **托管 Web 每个文件只构建一次。** 端口写进了产物，所以给每个文件固定一组端口。
  - 端口段避开 4610–4639（dev、live、Storybook）和常用端口，写在一处。
  - 同一个文件的用例复用端口，要保证上一条用例的连接、service worker、隧道不会串进下一条。例如每条用例结束时等中转和 Server 的子进程完全退出、端口释放后再开始下一条。
  - 测版本的用例照旧单独构建。
- ③ **真实等待改成可注入的短时限。** 已有 `login-ttl-hook`、`verify-window-hook` 这类注入点。要处理的有：security 13 的 15 秒复查、登录过期用例 15 秒的有效期、B-O1 的验证窗口、写死的 sleep。pairing spec 4 有几条 15–24 秒，先查清在等什么。产品代码只加可选参数或测试钩子，默认值不变。
- ④ **对照重复覆盖**：`hosted.test.ts`、`tunnel.test.ts` 与 Server 的隧道单元测试、中转慢测试有没有重复。e2e 里确实重复的可以删，删之前确认对面那条测的是同一件事；Server、relay 那边的测试不归 D，有重复的写进报告。

**3. 按改动挑文件（`--changed`）**：

- 在 e2e 里写一份触发规则：改了哪些路径（glob）→ 要跑哪些托管 e2e 文件。规则以各文件实际测什么为准，读用例和 `kb/docs/e2e-scenarios.md` 来定，不照抄现在 `AGENTS.md` 的目录清单。必须覆盖：
  - 隧道帧、Noise、中转 → `tunnel.test.ts` 和全部托管文件。
  - Web 的页头、导航、托管壳、`sw/`、`sandbox/`，以及托管用例会点到的页面 → `hosted.test.ts` 等。
  - Server 的通行密钥、登录、推送 → `hosted-security`、`hosted-pairing`、`hosted-push`。
  - `packages/connection` 按子模块分：附件规则、页面片段只影响用到它们的文件，`API_VERSION` 只影响测版本的用例。
  - 托管 e2e 的 harness 和钩子改了 → 全部。
  - 安全起见，拿不准的路径归到「全部」。
- `pnpm test:hosted --changed [<基准>]`：基准默认是 `HEAD`，改动 = 基准到工作区（含未提交、未跟踪的文件）。
  - 打印挑中了哪些文件、各因为哪条规则。
  - 一条都没挑中时不跑 e2e，打印「没有相关改动」，退出码 0。
  - Web 的 `test:build`、中转的 `test:slow` 也按同样的规则决定跑不跑。
  - 不带 `--changed` 时行为不变，仍跑全部。
- 规则的单元测试：上面「验收标准」列的七种改动，各挑出正确的文件。每个托管 e2e 文件至少能被一条规则挑中。
- 根 `AGENTS.md` 命令表 `test:hosted` 那一行改成：「改了托管、隧道、Web 页面、登录或推送相关的代码：`pnpm test:hosted --changed`（挑文件的规则在 `<路径>`）」。根 `AGENTS.md`「测试」整节保持 20 行以内。
- `apps/e2e/AGENTS.md`、`kb/docs/e2e-scenarios.md` 跟着改。
- `deploy_all.sh`：要发布托管 Web 时，构建之前跑 `pnpm test:hosted --changed <线上托管 Web 的提交>`，替换现在单独跑的 `pnpm --dir apps/web test:build`（`--changed` 会按规则决定跑不跑它）。改完用 `--dry-run` 看一遍，不要真的发布。`kb/docs/deployment.md`「一次发布全部」跟着改一句。

**4. 收尾**：机器空闲时跑一次完整的 `pnpm test:hosted`（不带 `--changed`），记 e2e 用时，和基线比。

### 文件归属

| 任务 | 只改这些 |
|---|---|
| C | `apps/server/test/`（`support/fake-dispatcher.ts`、`support/harness.ts` 和用了 `.ignore(` 的测试文件） |
| D | `apps/e2e/`；`apps/web/` 的托管构建配置和 `src/hosted/`、`sw/`、`sandbox/` 里为测试加的可选注入点；`apps/server/src/`、`apps/relay/src/` 里为测试加的可选注入点；`scripts/test-run.ts` 和它的测试；根 `package.json` 的 `test:hosted` 脚本；根 `AGENTS.md` 命令表 `test:hosted` 那一行；`deploy_all.sh`；`kb/docs/e2e-scenarios.md`、`kb/docs/deployment.md`「一次发布全部」；`kb/known-issues.md` 的 KI-92（只在 hosted-push 的情况有变化时） |

- D 不改 `apps/server/test/`。为注入点补的 Server 单元测试放进新文件，不改已有的测试文件，避免和 C 冲突。
- 要改名下以外的文件，先 `git status` 看有没有别人未提交的改动：没有就改，写进报告；有就不改，写进报告。
- 改 `apps/relay`、`apps/web`、`apps/server` 里的 `.ts` 时，编辑后的格式化 hook 会重排整个文件。这几处用脚本做精确替换，不用编辑工具。
- 根目录文件（`package.json`、`scripts/`、`deploy_all.sh`）单独提交，提交说明写明原因。
- 提交一律用 `git commit -- <路径>`：两个 agent 和协调者共用一个 git index。
- `kb/todo.md`、`kb/next-up.md`、session 总结由协调者在收尾时改，你们不要动。

### 测试与验证

- 修偶发、证明没有引入偶发，都靠确定性复现，不靠连跑。连跑最多 5 次，只用于按机制修、复现不出来的情况（根 `AGENTS.md`「测试」）。
- 重的命令一次只跑一组：`test:hosted` 经 `scripts/test-run.ts` 全机排队。C 收尾跑根目录 `pnpm test` 前，先看 `/tmp/vibench-test-heavy.lock/` 在不在：在就说明有重的命令在跑，等它结束，不要叠着跑。
- 不留进程：中转、Server、Chromium 的子进程测完要退出。清理只按自己记下的 PID，不用 `pkill -f`。
- 失败出在不归自己的文件里：写进报告，不追。
- 收尾：
  - 两边各在根目录跑一次 `pnpm test` 和 `pnpm typecheck`。
  - D 另外跑完整的 `pnpm test:hosted`，以及 `pnpm test:deploy`（因为改了 `deploy_all.sh` 附近的东西；如果 `deploy/test/` 不涉及 `deploy_all.sh` 就不跑，写明）。
- 报告写到 `tmp/2026-11-11-test-speedup-2/c-report.md`、`d-report.md`，写清：
  - 改了什么。
  - 改前改后的用时，日志路径。
  - 删了哪些用例、为什么。
  - 触发规则表（D）。
  - 偏离 plan 的地方。
  - 发现但不归自己的问题。
