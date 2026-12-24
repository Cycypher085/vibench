---
created: 2026-12-22
tags:
  - codex
  - sessions
  - web
  - ui
---

# Codex 连不上网络时，会话里显示「正在重连」

属于「让 Agent 调用更快」这条线（`kb/plans/2026-12-22-agent-speed.md`），接在 T22 后面。设计稿 [mockups/reconnecting.html](mockups/reconnecting.html)，可以切换四种情形。

## PRD

### 背景

Codex 会话现在不等联网就能打开，联网由第一个回合来等。网络不通时，Codex 自己反复重试，页面却一直只写「工作中」，看起来像在正常干活。取不到路由时约 3.5 分钟后才报错；路由正常、只是连不上模型时，Codex 会一直等网络，根本不会报错。

用户已经选了：显示「正在重连」。

### 目标

Codex 在重试时，用户在原来看「工作中」的地方就能知道它卡在哪、卡了多久。网络恢复后它自己接着做，提示自己消失。

### 功能与交互

**换字，不加东西。** 会话仍然算在工作，打断、排队发消息、分组、图标都不变。只有下面这几处的字换掉：

| 位置 | 平时 | 重试时 |
|---|---|---|
| Thread 里正在处理的那一块末尾（Coordinator 自己用 Codex） | 处理中 | 连不上 ChatGPT，正在重连 · 3 分钟 |
| Worker 会话末尾 | 工作中 | 同上 |
| Worker 列表的第二行 | 正在做的那一步 | 同上 |
| 手机的 Worker 标签 | 工作中 | 正在重连 |
| Issue 的会话列表和手机底部的主会话栏（旧版） | 工作中 | 正在重连 |

原因用琥珀色，和「停滞」一样；时间用普通灰色，从 Codex 第一次报告重试算起，写法和别处的时长一样（不到 1 分钟、3 分钟、1 小时 12 分）。旧版的会话列表照它自己的灯和字，不加颜色。

**按原因写三种话。** Codex 用同一种通知报告几种不同的情况，实际记录里就有一次是模型满载，不是断网。都写成「连不上」会让用户去查没有问题的网络。

| Codex 报的原因 | 长的 | 短的 |
|---|---|---|
| 没连上：断网、代理不通、取不到路由 | 连不上 ChatGPT，正在重连 | 正在重连 |
| 模型满载 | 模型满载，正在重试 | 正在重试 |
| 其他：ChatGPT 返回了错误 | ChatGPT 出错，正在重试 | 正在重试 |

**恢复**：模型一有回应就变回原样，不留记录。

**失败、打断、进程没了**：提示消失，照现在的样子显示。取不到路由而失败的那句话（「Codex 连不上 ChatGPT，这一轮没有完成。网络恢复后再发一条消息，它会接着处理。」）T22 已经做好。

**和别的提示同时出现时**：替它问的问题、接管、等额度、出错都比它优先；它比「停滞」优先，同一行不再写「停滞」，右边的时间仍按停滞变色。

**看旧会话**：Worker 换过会话时，只有当前会话显示。

**已知的空当**：请求发出去一直没有回音时，Codex 要到约 45 秒才第一次报告重试，这之前仍显示「工作中」。连接被直接拒绝时几秒内就会报告。这 45 秒里分不出它是在等网络还是在想，不去猜。

### 不做的事

- 不加横幅、通知、待处理事项，也不加「立即重试」按钮。
- 不显示「第几次重试」。Codex 的次数会从头再数，等网络时又没有次数，写出来只会让人困惑。
- 不显示 Codex 的英文原文；最终失败时原文已经附在错误后面。
- 不改 Codex 自己的重试次数和时长，不加我们自己的超时。
- 不改给 Router 的「停滞」提醒：等网络超过 12 分钟，它照旧收到提醒。
- Claude 自己也会重试并发通知，这次不接。字段不带 Codex 的名字，以后要接只改 Claude 的适配。

### 验收标准

1. 连接被拒绝时，几秒内上面五处都换成「正在重连」的写法，时间会往前走。
2. 模型满载时写「模型满载，正在重试」，不说连不上。
3. 恢复后，第一条新的动静一到，提示就消失。
4. 失败、打断、会话停止之后，都不再留着提示。
5. 刷新页面、换一台设备打开、重启 Server 之后，看到的仍然一致。
6. Claude 和 Antigravity 的会话没有变化。

## Tech Design

### 方案

Codex 的重试通知（`error`，`willRetry: true`）现在就原样到达设备上的会话包，存进 `as_events`，只是没人读。会话包读它，在会话行上记一个可空的 `retrying`，随副本同步到 Server，再经现有的读取和推送到页面。

关键决定：

- **存在会话行上，不做成时间线条目。** Router 的会话不按条目显示，Worker 列表和手机标签也只读会话行；条目还会留下历史，而这里不要历史。
- **不借用 `activity`。** 它是「工具名 + 摘要」的文字，页面和给 Router 的停滞提醒都按这个格式拆，塞进别的话会被当成工具。
- **存原因的种类，不存文字。** 文字在 Web。
- **恢复靠模型的动静判断。** Codex 没有「已恢复」的通知。实机记录（codex 0.179.0，模型满载那次）里，重试之后先来的是 `item/commandExecution/terminalInteraction`，11 秒后；下一条 `item/started` 要等 5 分 46 秒。只认 `item/started` 会让提示多挂几分钟。
- **不读 `message` 的文字。** 它有 `Reconnecting... 2/5` 和 `Reconnecting... waiting for network` 两种写法，以后还会变。只看 `willRetry` 和 `codexErrorInfo`。

### 数据变动

- `sessionColumns()` 末尾加一列 `retrying`（JSON，可空）：`{ cause: 'unreachable' | 'overloaded' | 'error'; since: string }`。旧行读作 `null`，不用回填。
- 两条迁移，都是 `ALTER TABLE ADD COLUMN`：设备库 `packages/sessions/drizzle/`（再 `pnpm gen:migrations`），Server 的副本表 `apps/server/drizzle/`。

### 接口变动

- `packages/http`：新类型 `SessionRetry { cause: Open<'unreachable' | 'overloaded' | 'error'>; since: string }`。`CoordinatorWorkerObservation`、`CoordinatorRouterVNext`、`Session` 各加 `retrying: SessionRetry | null`。
- **`API_VERSION` 加 1**：在 `perf/speed` 上做的时候是 172。合入 master 之后是 176，见「风险与待定」。
- **`PROTOCOL_VERSION` 47 → 48**：`sessions.replica` 的会话行多一列，和当年加 `observedEffort`（v33）同样处理。没有新消息。
- 会话包：`DerivedView.retry?: { cause } | null`（有值是在重试，`null` 是有了动静，不给是与此无关）；`SessionState.retrying`。

### 风险与待定

- **`API_VERSION` 撞号**：`master` 的 171 是 cb01049f6（T39），`perf/speed` 的 171 是 08c682e47（T15）。合入 `master`（2026-12-22，T34）时 `master` 已到 175，`perf/speed` 的两次改动（T15 的 `GET …/issues/refs`、本次的 `retrying`）没有发布过，合成一版，都是 176。
- **流已经在输出时中途断开**，没有录到过通知。按类型定义它走同一个 `error`，规则不用变；实机走查时能顺手看到就记下来。
- 重试期间本机的命令可能刚好跑完，会来 `item/completed`。它不是模型的回应，不能当成恢复。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `apps/dispatcher/src/agents/codex/driver.ts` 的 `receive` 把所有通知原样转给会话包，`error` 不在 `readLifecycle` 检查的名单里。**这次不改 Dispatcher 的 `agents/`。**
- `packages/sessions/src/adapters/codex/view.ts` 的 `messageView` 按 `method` 分派，没有 `error`；已经先挡掉了子 thread 的消息。
- `packages/sessions/src/ingest.ts` 的 `ingestEvent` 把 `DerivedView` 合进会话行；`busy.ts` 的 `ENDED_WORK` 是进程没了之后要清掉的列。
- `packages/sessions/src/reads.ts` 的 `toState` 从会话行读出 `SessionState`，设备和 Server 的代理共用。
- Server：`apps/server/src/domain/coordinator-views.ts` 的 `workerObservation`、`coordinatorRouter`；Issue 会话在 `issue-sessions/facts.ts` 的 `replicaFacts` 和 `domain/views.ts`。`issue-sessions/push.ts` 的 `toldOf` 比较整份视图，新字段一变就会推送。
- Web：Thread 的「处理中」在 `ThreadColumn.tsx` 的 `th-live`；Worker 会话的「工作中」在 `WorkersColumn.tsx` 的 `Turn`；列表第二行和手机标签在 `lib/coordinator-work.ts` 的 `workerLine`、`chipWords`；Issue 会话在 `lib/session-card.ts` 的 `sessionLamp`，`mainSessionStanding` 会直接沿用它的字。

### 逻辑变动

**会话包**

- `adapters/codex/view.ts`：
  - `error` 且 `willRetry === true` → `view.retry = { cause }`。`codexErrorInfo` 是带 `httpStatusCode` 的对象且值为 `null` → `unreachable`；是 `serverOverloaded` → `overloaded`；其余 → `error`。
  - 模型的动静 → `view.retry = null`：`turn/started`、`turn/completed`、`item/started`（`userMessage` 除外，那是用户自己的话）、`item/commandExecution/terminalInteraction`、`thread/tokenUsage/updated`。
  - Codex 的请求（`session.request`）也算动静。
  - `item/completed`、`warning`、`account/*`、`thread/status/changed` 等都不动它。
- `ingest.ts`：`view.retry` 有值时写 `{ cause, since: row.retrying?.since ?? now }`，原因变了只换原因、不重新计时；`null` 时清掉；没给时不碰。只在回合进行中写，回合外的 `error` 不留提示。实现时 `since` 用设备收到通知的时间，不用 `event.ts`：会话行上别的时间（`activitySince` 等）都这样记。
- `busy.ts` 的 `ENDED_WORK` 加 `retrying: null`；回合结束也在 `ingest.ts` 的同一处清掉（回合不在进行就写 `null`），`turnEnded` 不用另改。
- `schema.ts`、`reads.ts`、`types.ts`、`items.ts` 各加一项。

**协议**（单独提交）：示例消息里的会话行加 `retrying` → `common.ts` 加版本和一行说明 → `pnpm gen:schema`。

**HTTP 契约和 Server**：类型 → `coordinator-views.ts` 两处、`facts.ts`、`views.ts`（`readOnly` 的会话给 `null`）→ `api-contract.ts` → `pnpm api:contract --record --base HEAD`。

**Web**

- 新文件 `lib/retrying.ts`：由 `SessionRetry` 得到长短两句话，不认识的原因按 `error` 说。
- 新组件 `features/coordinator/RetryLine.tsx`：琥珀色的原因加时间，自己用 `useNow()` 走时。`now` 不经过 Thread 块的 props，否则每 30 秒重画所有块。
- `ThreadColumn.tsx`：正在处理的那一块从已有的 `router` 读 `retrying`，不加新的 props：`router` 本来就只给这一块和排着的话，内容没变时是同一个对象。`test/coordinator-redraw.test.tsx` 加一条守着。
- `WorkersColumn.tsx`：`Turn` 收 `retrying`，只在 `live` 且看的是当前会话时给；列表那一行有 `retrying` 就不写「停滞」。
- `coordinator-work.ts`：`workerLine` 在 `backgroundWait` 之后、当前步骤之前加一档；`chipWords` 在「停滞」之前加一档。`MobileWork.tsx` 的标签用琥珀色，并沿用「等后台任务」放宽的宽度，否则名字被截得太短。
- `session-card.ts`：`sessionLamp` 的「工作中」一档，有 `retrying` 时换成短的那句，灯不变。
- 假 Server：`storybook/coordinator/{build,project}.ts` 和 `storybook/fake-server/` 里造会话的几处补字段；`coordinator-view.ts` 的缺省值补 `null`。

**文档**：`kb/docs/glossary.md` 加「正在重连」一行；`kb/docs/coordinator/ui/03-workers.md`、`02-work.md` 各一句；`kb/docs/server-api.md` 的字段说明；`kb/docs/dispatcher-protocol.md` 的版本说明；`kb/docs/dispatcher-internals.md` 里「其间只有 `willRetry` 的 `error` 通知，页面不显示」那句改掉。

### 实施步骤

从最新的 `perf/speed` 起（要含 T6，2026-12-22 已合并）：它重写了 `packages/sessions/src/reads.ts` 和 `coordinator-views.ts` 的读法，这里要在它的基础上加字段。T7、T19、T23 不用等。T23 也改 `kb/docs/dispatcher-internals.md` 的 Codex 一节，后合并的一方变基时留意那一段。

- [x] 会话包：先写测试（见下），再加列、读通知、清除，生成设备库的迁移
- [x] 协议：示例消息、v48、`gen:schema`，单独提交
- [x] HTTP 契约和 Server：类型、两处视图、Issue 会话、副本表迁移、`API_VERSION`
- [x] Web：说法、组件、五处显示、假 Server、一条故事
- [x] 文档，合并到 `perf/speed`
- [x] 实机走查（真实 Codex，2026-12-22 18:42，机器负载 15–40，T35）：全部符合预期
  - 连接被拒后 10 秒，会话报告「正在重连」；Thread 写「连不上 ChatGPT，正在重连 · 不到 1 分钟」，过一分钟变成「1 分钟」。
  - 放开代理后 42 秒，这一轮正常做完，提示消失。42 秒里等 Codex 下一次重试占多少没有记录。
  - Issue 会话再断一次，会话页写着正在重连；打断后 5 毫秒提示消失，页面上也没有了。
  - 「流已经在输出时中途断开」这次没有遇到，仍没有录到过。模型满载没有实机条件，由测试覆盖。

### 测试与验证

新写的测试都要先见过它失败。

| 验收标准 | 测试 |
|---|---|
| 1、2、3、4 | `packages/sessions/test/codex-retrying.test.ts`：用录下的通知顺序回放。连接被拒、路由一直不回、等网络后恢复取自 `tmp/2026-12-22-codex-routing/` 的 `fail-recover.txt` 和 `routefail-new-hang-long.txt`；模型满载后先来 `terminalInteraction` 的顺序照「方案」里写的造。只抄 `method` 和要读的字段，不带本机信息 |
| 3、4 | 同一文件的 property test（固定 seed）：任意顺序的通知里，`retrying` 有值，当且仅当回合还开着、且重试通知和动静当中最后来的是重试通知；`since` 等于这一段第一条重试通知的时间 |
| 5 | 现有的 `device-store`、`replica-triggers`、`proxy-parity`，和 `apps/server` 的 `sessions-schema` |
| 1、2、6 | `apps/web/test/` 的 `retrying`、`coordinator-work`、`session-card`、`coordinator-fake-contract`、`coordinator-redraw` |

- 检查用 `pnpm test:remote unit --changed`、`pnpm test:remote stories`，类型检查 `pnpm typecheck`。用户 2026-12-22 要求本机测试不能占满机器：故事、e2e 和全量测试不在本机跑，本机命令前加 `nice -n 19 taskpolicy -b`。
- 对一遍 `kb/docs/reliability-checklist.md`。
- 实机走查一次（真实 Codex，隔离环境，最短的回合；等 Router 说机器可以用了再做）：让模型的连接走一个会拒绝的代理，看到「正在重连」和时间；放开代理，看到提示消失、这一轮做完；再断一次，打断它，提示消失。现成的脚本是 `tmp/2026-12-22-codex-routing/fail.py` 和 `routefail.ts`。
