---
created: 2026-11-13
tags:
  - server
  - restart
  - questions
  - preflight
---

# Dispatcher 重启后回答挂起的提问，点一次就送到（KI-14.6、KI-119）

## PRD

### 背景

Dispatcher 重启（升级、崩溃、被强制结束）之后，claude 正在问的问题还留在页面上，用户可以照常回答。答案会带着它把会话恢复起来。这一步现在有两种情况会让第一次提交不生效，用户得再点一次：

- **恢复前对 Agent 的检查没答上来（KI-119）**。带着答案恢复会话之前，Server 先请设备检查一遍 Agent：装没装、登没登录、模型在不在。这个检查要真的启动一次 claude，机器慢的时候会超时。现在超时就当成「Agent 不能用」，答案没发出去。页面上还显示「不确定送到没有，Agent 可能已经收到」，其实什么都没发。2026-11-12 的验收中出现过一次：第一次检查超时，第二次提交才送到，见分析 `tmp/2026-11-13-ki93/work/detached-answer/analysis.md`。
- **会话正在恢复时回答（KI-14.6）**。用户刚点了「恢复会话」，恢复完成之前回答提问或发回 plan 批注，会被拒绝：「会话正在恢复，请稍后再试」。

同一个检查也挡在新建会话、执行 plan、合并、给暂停的会话发消息，以及 Dispatcher 重启后的自动恢复前面。自动恢复只试一次，检查一超时就停下，等用户点「恢复会话」。

### 目标

这两种情况下，用户点一次提交，答案就送到，不用操心为什么要再点一次。界面不变。

### 功能与交互

**一、检查没答上来，不算 Agent 不能用**

- 检查超时，或者检查过程本身出了错，但这台设备以前检查成功过：按上次的结果判断，照常启动或恢复。
- 只有检查明确说不行（没安装、没登录、模型不在了），或者 Claude 处于保护暂停，才拒绝。拒绝和现在一样：手动操作当场给出原因；自动恢复停在「需要恢复」，写明原因。
- 这台设备从来没检查成功过，检查又没答上来：和现在一样拒绝。
- 对所有要做这个检查的地方都生效：回答挂起的提问、发回 plan 批注、给暂停的会话发消息、恢复会话、自动恢复、新建会话、执行 plan、合并。
- 用户看到：提交后「提交中…」持续一阵，大约是检查等待的时间加上一次 claude 启动，机器慢时可能要几十秒，然后送到。不再出现那句误导的「不确定送到没有」。

**二、只检查要用的那个 Agent**

- 启动或恢复一条会话之前，只检查这条会话用的 Agent，不再连带等另一个 Agent 的检查。另一个 Agent 检查慢或出错，不影响这条会话。

**三、会话正在恢复时回答，等它恢复好再送**

- 适用于回答挂起的提问和发回挂起的 plan 批注。
- 会话正在恢复时不拒绝，最多等一分钟。恢复好了就照常送，用户只看到「提交中…」多持续了几秒。
- 等完之后照现在的规则再查一遍。比如这时提问已经不在等了，就返回现在的「已经不在等」，什么都不发，填的内容保留。
- 等满一分钟还没恢复好，才返回现在的「会话正在恢复，请稍后再试」，提问仍在等。

### 不做的事

- 让检查结果在同一次连接里多信一会儿（现在只信 60 秒）。它只省时间，不影响一次送到，用户决定不做。
- 在 Server 后台送答案，让用户提交后马上离开（分析里的做法 C）。
- 界面和文字改动，包括「提交中…」时的进度说明。
- 会话正在恢复时执行 plan、额度继续，仍返回「会话正在恢复」。
- claude 启动本身超过 30 秒的情况。那时页面说「不确定送到没有」，是实话。
- 设备从没检查成功、检查又超时时的提示文字（仍是「不确定送到没有」）。这只在新设备第一次用时可能遇到。

### 验收标准

1. Dispatcher 重启后，设备检查 Agent 超时或出错，回答挂起的提问：点一次就送到，Agent 收到答案。
2. 同样的检查故障下，正在工作的会话被自动恢复，不停在「需要恢复」；给暂停的会话发消息也照常恢复。
3. 检查明确说 claude 没登录时，结果和现在一样：手动操作返回原因，自动恢复停在「需要恢复」，写着 `agent_not_authenticated`。Claude 保护暂停时照旧拒绝。
4. 设备从没检查成功、检查又失败时，和现在一样拒绝。
5. 恢复一条 claude 会话之前，设备只收到对 claude 的检查。
6. 用户点了「恢复会话」（不带消息），恢复完成之前回答提问：点一次就送到。发回 plan 批注同样。
7. 恢复超过一分钟还没好：返回「会话正在恢复，请稍后再试」，提问仍在等，什么都没发。
8. 等待期间提问已经不在等：返回「已经不在等」，什么都不发。

## Tech Design

### 现状

- **预检**：所有启动和恢复都先调用 `resolveSelection`（`apps/server/src/domain/agent-selection.ts`），它从 `AgentDirectory.list`（`apps/server/src/domain/agent-directory.ts`）拿设备目录。`list` 对**每个** Agent 各取一份：内存缓存超过 60 秒就发 `agent.inspect`，用 `Promise.all` 等全部回来。探测失败时，那一项是 `stale: true`，带 `error`，`inspection` 退回旧缓存或数据库里存的上次结果（`devices.storedAgent`）。`resolveSelection` 见到 `stale` 就拒绝，返回 `entry.error`，所以一次超时就是一次 `startError`。hello 会清掉内存缓存（`runtime.ts` 的 `onHello`），存下的结果不清。
- **两个超时**：Server 命令默认 30 秒（`VIBENCH_COMMAND_TIMEOUT_MS`，`config.ts`）。Dispatcher 处理 `agent.inspect` 时 25 秒自己掐断（`apps/dispatcher/src/dispatcher.ts` 的 `case 'agent.inspect'`），掐断后报 `internal_error`「Query closed before response received」。claude 的探测会起一次 `claude --version`，再经 SDK 起一个 claude 读账号和模型（`sdk-driver.ts` 的 `inspect`）。
- **回答 detached 提问**：`answerQuestion` → `withIssueCommand` → `answerSelected`。里面依次是在途键检查、`checkQuestionDelivery`、`requirePendingQuestion`，然后在 `inFlight.run` 里调用 `requireReachable`。会话是 `starting` 时，`requireReachable` 抛 409 `session_starting`。之后经 `executeInteraction` → `deliverAsMessage`：进程在就 `send`，不在就 `resume`（`resumeSelected` 里先 `resolveSelection`，再 `prepareResume` 和 `launch`）。预检失败时 `deliverAsMessage` 抛 `commandFailed(startError)`。`command_timeout` 是 504，Web 的 `isDeliveryUnknown`（`apps/web/src/lib/delivery.ts`）把它显示成「不确定送到没有」。
- **发回 plan 批注**：`revisePlan` → `reviseSelected`，同样在 `requireReachable` 处 409。
- `requireReachable` 还有别的调用者：`continueAfterLimit` 在设备恢复队列（`recovery.enqueue`）里调用它，`decideSelected`（权限）和执行 plan（`requireReachable(submitted.sessionId, false)`）也调用。
- **什么时候会是 `starting` 又有挂起的提问**：2026-10-22 起，在等用户的会话断线后只暂停、不自动恢复（`recovery.ts` 只对 `autoResume === 'continue'` 的会话自动恢复）。所以现在基本只剩用户手动「恢复会话」时不带消息这一种。如果那次恢复带着消息，`requireNoCompetingInput` 在等待之前就会返回 `request_delivery_unresolved`，这是现有规则，不改。

### 方案

三处局部改动，都在 Server，不加状态、不改接口、不改 Web 和 Dispatcher：

1. **启动前的检查没答上来不算否定**：探测失败（`error.code` 为 `command_timeout`、`agent_timeout` 或 `internal_error`），并且 Server 这次运行以来这个 Agent 有过一次完整的回答，就用那次回答继续往下判断。上次的回答存在 `AgentDirectory` 的内存里（`lastAnswer`），hello 不清；数据库里存的那份（`devices.storedAgent`）不能用，它没有模型列表。其余照旧拒绝：离线（没有 `error`）、`claude_halted`、`agent_directory_changed`（保护状态变了或重连，探测作废），以及 Server 启动以来从没答上来过。上次的回答自身带 `error`，例如上次就是没登录，由下面现有的 `inspection.error` 分支拒绝。
2. **只检查要启动的那个 Agent**：`AgentDirectory.list` 加可选参数 `agent`，只处理这一个 adapter。第 1、2 条合在 `agent-selection.ts` 的一个小函数 `entryOf` 里，`resolveSelection` 和 `deviceDefaultSelection` 都经它取目录项。Web 的目录接口和设备检查不传 `agent`，行为不变。
3. **回答提问和发回批注先等会话起来**：新的私有方法 `settleStart(sessionId)`：会话不是 `starting` 就立刻返回；是就每 100 毫秒查一次数据库里的会话行，直到不是 `starting`，最多等 `startingWaitMs`（默认 60 秒）。它放在 `answerSelected` 和 `reviseSelected` 的 `inFlight.run` 里、请求检查之后：请求不在等、在途、Issue 状态不对这些错误照旧当场返回；等的时候占着在途键，同一提问再提交一次当场 409 `request_not_pending`。等完再查一次请求还在不在等（提问用 `checkQuestionDelivery`，批注用 `requirePendingVersion`），之后原流程一行不改。等满还是 `starting`，`requireReachable` 照旧给出 409 `session_starting`。

**为什么这是最小的改法**

- KI-119 的根因是把「检查没答上来」当成「不能用」。所有启动和恢复都经过 `resolveSelection`，在这里改一个判断条件，回答、发消息、自动恢复、新建、执行、合并就都修好了。不用在每个调用点各写一遍，也不碰 Dispatcher。
- 第 2 条只是给 `list` 加一个过滤参数。它去掉的是「另一个 Agent 检查慢，拖住这一个」：Codex 启动偶发超时（KI-05）就是这种情况。
- 第 1 条要一份「上次的回答」。数据库里存的那份去掉了模型列表，用它会把所选模型判成不存在；所以在 `AgentDirectory` 里多记一个 Map，每次答上来就覆盖，一行写入、一个读取方法。代价是 Server 重启后、第一次答上来之前没有可依靠的结果，那时照旧拒绝。
- 第 3 条放在 `inFlight.run` 里、请求检查之后，而不是入口：等之前就能当场拒绝的照旧当场拒绝，等的时候在途键挡住重复提交，所以等完只需再查一次「请求还在等」，其余现有规则原样兜住。**不放进 `requireReachable`**：`continueAfterLimit` 在设备恢复队列里调用它，在那里等会占住正在执行那次恢复的同一个队列。`withIssueCommand` 只是 Issue 的在途计数（删会话、排队准入会看它），不是队列，等待期间它挡住的正是不该和这次送达同时发生的事。
- 不需要「检查结果多信一会儿」：一次送到靠的是第 1 条。多信一会儿只省掉一次检查的时间，用户已决定不做。

**否决的备选**

| 备选 | 为什么不用 |
|---|---|
| Web 遇到错误自己重试 | 层次不对：Web 分不清预检超时（没发出去）和送达超时（可能已送到），后者不能重试。关了页面就停了。KI-14.6 现在又已经很少见 |
| 加长两个超时 | 只是等得更久，比这更慢的时候照样失败 |
| 探测失败就再探一次 | 最坏要等两次（60 秒），还是可能失败 |
| 恢复时跳过预检 | 没登录就不能在启动前干净地拒绝（KI-85 做的「需要恢复」会退回成「启动出错」） |
| 预检设一个更短的等待上限，到点用上次结果、探测在后台继续 | 只省时间，要多一个计时竞争。一次送到不需要它，以后嫌慢再做 |
| Server 收下答案后台送（分析里的 C） | 要新状态、后台执行、重启续做，还要改接口和 Web，量是现在的几倍 |

### 数据变动

无。没有新字段、新表，不迁移。`@vibench/http` 不变，不加 `API_VERSION`：响应和错误的形状、含义都不变，只是 `startError` 和 `session_starting` 出现得更少。

`SessionOptions` 加 `startingWaitMs?: number`（默认 60 000），`RuntimeOptions` 加同名字段透传，只给测试注入，参照 `idleCheckMs` 的做法。不加环境变量。

### 逻辑变动

- `apps/server/src/domain/agent-selection.ts`
  - 常量 `UNANSWERED = {'command_timeout', 'agent_timeout', 'internal_error'}`，注释指向 KI-119。
  - 新的内部函数 `entryOf(directory, deviceId, projectId, agent)`：`directory.list(deviceId, false, projectId, agent)` 取这一个 Agent 的目录项；`error.code` 在 `UNANSWERED` 里并且 `directory.lastAnswer` 有值，就返回 `{ ...entry, inspection: last, stale: false }`，否则原样返回。
  - `resolveSelection`、`deviceDefaultSelection` 都改用 `entryOf`，其后的判断一行不改。
- `apps/server/src/domain/agent-directory.ts`
  - 私有 `answers: Map<deviceId:agent, AgentInspection>`：探测答上来时和缓存一起写入，`invalidate`（hello、保护状态变化）不清。公开 `lastAnswer(deviceId, agent)` 读它。
  - `list(deviceId, refresh = false, projectId?, agent?: AgentId)`：`this.registry.list()` 先按 `agent` 过滤。缓存、去重和 `stale` 的计算都不变，HTTP 目录接口的输出不变。
- `apps/server/src/domain/sessions/service.ts`
  - 新增 `private async settleStart(sessionId)`，规则见「方案」第 3 条。轮询间隔是常量 `STARTING_POLL_MS = 100`，上限取 `this.options.startingWaitMs ?? STARTING_WAIT_MS`（60 秒）。
  - `answerSelected`：`inFlight.run(answer, …)` 里第一件事是 `await this.settleStart(sessionId)`，再 `this.checkQuestionDelivery(sessionId, requestId)`，之后原样。
  - `reviseSelected`：`inFlight.run({kind:'version'}, …)` 里 `checkReview(review, 'send')` 之后 `await this.settleStart(request.sessionId)`，再 `requirePendingVersion(this.db, address)`，之后原样。
  - `answerQuestion`、`revisePlan`、`requireReachable`、`deliverAsMessage`、`resumeSelected` 都不改。
  - `SessionOptions` 加 `startingWaitMs`。
- `apps/server/src/runtime.ts`：`RuntimeOptions` 加 `startingWaitMs`，传给 `SessionService`。
- 文档（同一个提交）：
  - `kb/docs/server-api.md`：
    - 第 120 行附近错误码表里 `session_starting` 一行：回答和发回批注会先等最多一分钟，执行和额度继续照旧。
    - 「Agent、Model 与 Effort」里「目录过期或刷新失败时不启动」：改成刷新没答上来时按上次结果，并写明哪些仍然拒绝。
    - 「Dispatcher 重启之后」中 `starting` 的那句话。
    - 「回答提问」结果表里「会话正在恢复」一行。
    - 「审阅 plan」里「会话正在恢复（starting）时发送和执行返回 409」：发送改为先等，执行照旧。
    - 「Agent 目录」一节：上次的回答留在内存里，HTTP 输出不变。
  - `kb/known-issues.md`：删掉 KI-14.6 和 KI-119（归协调者，写进会话总结的「交给协调者」）。
  - 会话总结写进 私有会话归档。

### 实施步骤

- [x] 先写复现测试（见下），确认在现在的代码上失败
- [x] `agent-directory.ts` 加 `agent` 参数和 `lastAnswer`；`agent-selection.ts` 加 `entryOf`
- [x] `service.ts` 加 `settleStart` 和 `startingWaitMs`，接到 `answerSelected`、`reviseSelected`；`runtime.ts` 透传
- [x] 改写现有的 `session_starting` 测试，补齐新测试，跑相关文件
- [x] 更新文档，写会话总结（删除两条 known issue 交给协调者）
- [x] 根目录 `pnpm test --changed`、`pnpm typecheck`
- [x] 按「测试与验证」用 `pnpm stack` 走实机，等协调者安排验收

### 测试与验证

单元测试都在 `apps/server/test/`，用 `FakeDispatcher.on('agent.inspect', …)` 造探测结果。测试 harness 的命令超时是 500 毫秒，`startingWaitMs` 注入为几百毫秒，不真等 30 秒或 60 秒。

| 验收标准 | 测试 |
|---|---|
| 1 | `restart.test.ts`：会话启动时的探测已存下结果；提问挂起后重启 Dispatcher，新连接上的 claude 探测答 `ok: false`，一条用例用 `internal_error`「Query closed before response received」，一条用 `command_timeout`（Server 自己超时时给的也是这个 code，走同一条路）。提交回答 → 200 `answered`，`session.start` 带着答案发出。复现：现在是 4xx/5xx，请求仍 `pending`。 |
| 2 | `restart-resume-refused.test.ts`（KI-85 那组）加一条：工作中重启，预检探测 `internal_error` → 照常 `session.start`，带 `Continue.`，Issue 没有 `resume_needed`。暂停的会话发消息恢复，同样照常进行。 |
| 3 | 现有的 KI-85 用例（`claudeLoggedIn(false)`）、`restart-auto-resume.test.ts` 的「保护状态在预检途中变成 halted」不改，必须仍然通过。 |
| 4 | `agent-selection.test.ts`：Server 启动以来这个 Agent 没答上来过，探测失败 → 仍返回 `startError`。 |
| 5 | 恢复 claude 会话的用例里，断言 `commandsNamed('agent.inspect')` 只有 `{agent: 'claude'}` 一条。依赖「两个都探」的现有断言随之更新，只改条数，不改含义。 |
| 6 | 改写 `restart.test.ts`「会话正在恢复（starting）：409 session_starting…」：`resumeByHand` 之后发出回答（先不 await），再 `reportStarted`，回答 200 `answered`，答案经 `session.send` 发出。加一条发回批注的同类用例（`planWaiting`）。 |
| 7 | `startingWaitMs` 设 100：`resumeByHand` 之后不报 started，回答 409 `session_starting`，请求 `pending`，没有 `session.send`。 |
| 8 | `resumeByHand` 之后，同一提问并发提交两次回答（都先不 await），再 `reportStarted`：一个 200，另一个 409 `request_not_pending`，`session.send` 只有一条。 |

**实机走查**（`pnpm stack`，按 `kb/docs/acceptance-steps.md`；Server 的会话逻辑改了，必须走真实的 claude）：

1. **第 17 步照做**：回答一次就送到（回归）。
2. **第 17 步变体，检查很慢**：
   - `dispatcher kill` 再 `dispatcher start` 之后，等 70 秒以上，让连接时那次检查的结果过 60 秒。
   - 在 stack 运行目录（`stack.json` 里的 root）下 `agent-home/claude` 包装器的第二行插入 `[ "$1" = --version ] && sleep 40`：只有检查会这样调用 claude。
   - 提交一次。看到：「提交中…」约 30 秒加一次 claude 启动后送到，没有「不确定送到没有」。`dsp_stack` 日志里有这次 `agent.inspect` 的失败。
   - 走完把包装器恢复原样。
3. **KI-85 不回退**：用第 9 步的做法，但回合进行中执行 `dispatcher restart --logged-out`。看到：会话「需要恢复」，原因 `agent_not_authenticated`（和 2026-11-12 kifix2 验收 C1 相同）。再走第 11 步：未登录时启动仍被拒绝，草稿保留。
4. 第 3 条（正在恢复时回答）不走实机：恢复中那几秒很难稳定碰上，由单元测试守着。

### 风险与待定

- **用了旧的检查结果**：恰好在检查没答上来时，用户刚退出了 claude 登录，claude 会启动后失败，走「启动出错」，而不是干净的「需要恢复」。要两件事同时发生才会这样，可以接受。
- **`internal_error` 范围较宽**：Dispatcher 那边检查时的其他异常也会走回退。回退后真起不来，`session.start` 会报出真实原因，不会悄悄成功。
- **等待中的请求**：回答和发回批注最多挂一分钟。Server 停机时这个请求断开，和现在任何在途请求一样，提问仍 `pending`。
- **改了 `list` 的参数**：除 `resolveSelection`、`deviceDefaultSelection` 外，其他调用者不传 `agent`，实现时 grep 确认一遍。
- **慢的原因还是不知道**：这次只让慢不再导致失败。再出现时，Dispatcher 日志（`agent.inspect` 的收到时间和 `command failed`）加上 Server 日志（`result without a pending command`），已经足够还原时间线。

## 实施记录

2026-11-13 做完，Tech Design 已按实际改过。和最初写的不同的地方：

- **回退用内存里的上次回答，不用 `entry.inspection`**：探测失败时目录项的 `inspection` 退回的是数据库存的那份，`models` 是空的，用它会把所选模型判成不存在。改为 `AgentDirectory` 自己记每个 Agent 最后一次完整的回答（`lastAnswer`），hello 不清。代价：Server 重启后、第一次答上来之前照旧拒绝。
- **`UNANSWERED` 多了 `agent_timeout`**：Codex 的检查超时用这个 code，原有测试里就有。
- **等待放在 `inFlight.run` 里、请求检查之后，不在入口**：等之前能当场拒绝的照旧当场拒绝；等的时候在途键挡住同一提问的第二次提交（当场 409 `request_not_pending`）。等完再查一次请求。轮询 100 毫秒，不是 200。
- **`deviceDefaultSelection` 也走回退**：两处合到 `entryOf`，否则内置执行的 effort 会在检查没答上来时算错。
- **测试**：原来的「stale directory inspection failure cannot silently launch」改写成回退和「从没答上来过照旧拒绝」两组；`session-flow.test.ts`、`restart.test.ts` 执行那条里 `agent.inspect` 少一条（只检查 claude）。复现时 9 条失败（`tmp/2026-11-13-ki93/work/detached-answer/tests/01-repro-before.log`），实现后全过。
- **实机走查**（`tmp/2026-11-13-ki93/work/detached-answer/walk/walkthrough.md`）：第 17 步 751 ms 送到；检查睡 40 秒的变体 25.9 s 送到，Dispatcher 只收到一条 `agent.inspect` 并以 `internal_error` 结束；回合结束后 Reporter 的启动也撞上了慢检查，同样照常启动。KI-85：回合中 `--logged-out` 重启仍是 `resume_needed` / `agent_not_authenticated`，第 11、12 步照旧。`check-transcripts --agent claude` 全部通过（24 项）。走查经 HTTP 接口，没开浏览器，所以「提交中…」和「不确定送到没有」没在页面上看。
