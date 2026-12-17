---
created: 2026-10-26
tags:
  - spec
  - sessions
  - dispatcher
  - protocol
  - web
---

# 会话的 context 占用

[总 plan](index.md) 的第二期。显示的位置是[第一期](issue-column-layout.md)做好的会话列表的 info。

## PRD

### 背景

一条会话做得越久，Agent 的 context 就越满。满了以后，Claude Code 会自动压缩前面的对话，细节随之丢失；Codex 也有自己的上限。用户在决定「接着在这条会话里说，还是开一条新会话」时，想知道每条会话的 context 已经用了多少。现在 Vibench 不记这个数，用户只能去终端里看。

### 目标

会话列表的每一行都能看到这条会话 context 用了多少，用百分比表示。

### 功能与交互

- **显示在哪**：会话列表每行的 info，排在模型和时长之间：「opus-5-5 • ctx 34% • 12 分钟（11:00 起）」。
- **数字的意思**：这条会话此刻 context 里的内容，占它所用模型 context 上限的比例，取整数百分比。
- **什么时候更新**：Agent 每做完一步就可以更新，至少在每个回合结束时更新一次。回合进行中显示最近一次知道的数字。Agent 压缩了 context 之后，数字会降下来，这是正常的。
- **Claude 和 Codex 都要有**。两者各用各自报出的数字，算法在 Tech Design 里定，但同一条会话前后用同一种算法。
- **不知道时不显示这一项**：旧会话、还没跑完第一步的会话、Agent 没给出数字、不知道模型的上限时，info 里没有这一项，不写 0%，也不写「未知」。手动 `/compact` 之后、用户发下一条消息之前也不显示：Claude 这时还没有新的数，压缩前的数已经不对了。
- **会话结束后**：保留最后一次的数字，结束了的会话也能看到它用到了多少。
- **刷新页面、Dispatcher 重启之后**：数字还在，是最后一次记下的。

### 不做的事

- 不做提醒：快满时不变色、不弹提示，也不自动压缩或开新会话。
- 不显示 token 的绝对数，也不显示费用。
- 会话栏的头部、手机 Issue 页、侧栏的卡片都不显示，只在 Issue 栏的会话列表里显示。
- 不为已有的会话补算历史数字。

### 验收标准

1. 用 Claude 启动一个 Issue，第一个回合结束后，会话列表那一行的 info 里出现「ctx N%」，N 和在终端里用 Claude Code 看到的 context 占用大致相同。
2. 同一条会话再做几个回合，数字跟着变大；回合进行中，数字是上一次的，不会消失。
3. 用 Codex 做同样的事，也有数字，并且随回合变大。
4. 让 Claude 压缩 context 之后，数字降下来。
5. 刷新页面、重启 Dispatcher 之后，数字还在。
6. 会话结束后，那一行仍然显示最后的数字。
7. 这次改动之前就有的会话，info 里没有 ctx 这一项，模型和时长照常显示。

## Tech Design

### 现状

- **需要的原始数据已经到了 Server**，Dispatcher 不用改。
  - Claude：`apps/dispatcher` 把 SDK 的每条消息原样发成 `session.message`（`packages/protocol/src/events.ts` 的 `sessionMessagePayload`）。
  - Codex：driver 把 app-server 的原生通知原样转发，`thread/tokenUsage/updated` 没有被退订。
  - Server 收到后先把原始事件写进 `session_events`，再交给各 Agent 的 `deriveView` 算增量（`apps/server/src/domain/sessions/ingest.ts` 的 `ingestEvent`；`DerivedView` 在 `apps/server/src/domain/session-view.ts`），最后一次更新 `sessions` 这一行，像 `observedModel`、`rateLimit`、`turnCount` 那样。
- **Claude 的数字**（`@anthropic-ai/claude-agent-sdk` 0.3.283 的 `sdk.d.ts`）：
  - 主循环 assistant 消息（`parent_tool_use_id` 为 null）的 `message.usage` 里有 `input_tokens`、`cache_creation_input_tokens`、`cache_read_input_tokens`。同一次 API 调用拆成的几条消息，这三个数相同；只有 `output_tokens` 不是最终值。
  - `result` 消息的 `usage` 是本回合各次调用之和，不能拿来算 context。`result` 的 `modelUsage[模型]` 里有 `contextWindow`（实测 claude-opus-5-5 是 1000000，haiku 4.5 是 200000）。同一个 result 里可能有好几个模型（子 Agent、辅助调用）。
  - 压缩：`system` 消息 `subtype: 'compact_boundary'`，带 `compact_metadata.pre_tokens`，实测手动和自动压缩都带 `post_tokens`，但它只算压缩后留下的消息，比下一次调用的实际 context 少 2 万到 4 万 token，不能当作压缩后的数（第 0 步结论，见「风险与待定」）。`/clear` 是 `conversation_reset`。
  - Claude Code 的 statusline 把「context 里的 token」定义为最近一次 API 调用的 input + cache 写 + cache 读，不含 output。实测（CLI 2.1.310）statusline 的 `context_window.current_usage` 就是最近一条主循环 assistant 消息的 usage，`used_percentage` 是它除以 `context_window_size` 再四舍五入。
- **Codex 的数字**（app-server 0.161.0 生成的类型，在 `tmp/2026-10-10-non-claude-reliability/protocol-0.161.0/v2/`；0.164.0 的形状相同，在 `tmp/2026-10-26-session-context-usage/probe/codex-protocol-0.164.0/`）：
  - `thread/tokenUsage/updated` 的 `{ threadId, turnId, tokenUsage: { total, last, modelContextWindow } }`：`last.totalTokens` 是最近一次请求，`total` 跨回合累计，`inputTokens` 已经包含 cached。`modelContextWindow` 已经是打过折的有效窗口（模型窗口的 95%：gpt-6.1-sol 是 475000，其余可选模型是 258400）。
  - 每次模型响应后发一条，恢复 thread 后马上也会补发一条。子线程的通知带它自己的 `threadId`。
  - 压缩（手动和自动）结束时也补发一条：`last.totalTokens` 是压缩后的估计，其余分项都是 0。
  - Codex 终端的「Context N% used」按 `last.totalTokens` 算，分子分母各扣 12000 的基线（第 0 步结论）。
- **Server 的存储和输出**：
  - `sessions` 表在 `apps/server/src/db/schema.ts`，JSON 列的先例是 `rateLimit`。
  - `apps/server/src/domain/views.ts` 的 `toSessionView` 映射成 `packages/http/src/sessions.ts` 的 `Session`。
  - `ingest.ts` 用 `hasVisibleChange` 比较整个视图，视图变了才推 `session.updated`。
- **Claude 的 view**：`apps/server/src/agents/claude/view.ts`，子 Agent 的消息已经跳过。**Codex 的 view**：`apps/server/src/agents/codex/view.ts`，已经按 `threadId` 过滤子线程。

### 方案

在 Server 里算，存原始 token 数，输出时再算百分比；Dispatcher 和协议都不动。

1. **Server 算，不让 Dispatcher 算**：Dispatcher 不含业务逻辑，「哪个数算 context」正是要解释 Agent 输出的判断；原始消息已经原样到了 Server，公式以后要改也不用动 Dispatcher、不丢数据。被否决：Dispatcher 在每个回合后调用 SDK 的 `getContextUsage`（`/context` 用的数据）。这要新的事件或合成消息，Dispatcher 多一套主动请求，而且 Codex 没有对应的接口，两边口径会不一样。只有第 0 步验证出差别很大时才回头考虑它。
2. **存原始数，输出百分比**：`sessions.contextUsage` 存 `{ usedTokens, windowTokens, model, at }`，任一项不知道就是 null。HTTP 只输出整数的 `percent`，算法按会话的 Agent 分开（第 6 条），和各自的终端一致。这样 Claude 每次 API 调用都会更新库，但只有百分比变了视图才变、才推送。
3. **Claude 的分子和分母来自两条消息**：assistant 消息给 `usedTokens` 和 `model`（`message.model`，跳过 `<synthetic>`）；`result` 给各模型的窗口，ingest 取 key 等于已存 `model` 的那一项，没有就按 `canonicalModel` 匹配，再没有就保留原来的窗口。所以第一个回合结束前没有数，正好是 PRD 的「不知道时不显示」。分母是模型窗口（`contextWindow`），与终端 statusline 相同；第 0 步实测，用户配了更小的 `autoCompactWindow` 时它也不变（见「风险与待定」第 1 条）。`claude-opus-5-5[1m]` 这类写法时 `message.model` 不带 `[1m]`、`modelUsage` 的 key 带，要靠 `canonicalModel` 匹配；`/clear` 那个回合的 `modelUsage` 是空对象，窗口照「再没有就保留」处理。
4. **压缩和清空**：`compact_boundary` 和 `conversation_reset` 都把 `usedTokens` 设成 null，窗口保留，下一条主循环 assistant 消息再给出新数。不用 `post_tokens`：第 0 步实测它只算压缩后的消息，不含系统提示词、工具和压缩后重新附上的文件，5 次压缩都比下一次调用的实际值少 2 万到 4 万 token（11009 对 33819 等）；终端 statusline 在压缩后、下一次调用前也是把用量清零显示 0%。手动 `/compact` 是单独一个回合，没有 assistant 消息，所以压缩后到用户下一条消息之前，info 里没有 ctx；自动压缩发生在回合中间，几秒后的下一次调用就补上。
5. **Codex**：只看本 thread 的 `thread/tokenUsage/updated`，`usedTokens = last.totalTokens`，`windowTokens = modelContextWindow`，两个都要是有限的正数。按不可信输入处理：字段缺失或类型不对就忽略这条，不报错。只看这两个字段：压缩后补发的那条其余分项都是 0，照样采用；`turnId` 不用，恢复 thread 时补发的那条带的是上一个回合的 ID。
6. **百分比的算法**（`toSessionView`）：
   - Claude：`percent = round(usedTokens / windowTokens × 100)`，与 statusline 的 `used_percentage` 相同。
   - Codex：照 Codex 终端（codex-rs 0.164.0 `protocol.rs` 的 `percent_of_context_window_remaining`、TUI 的「Context N% used」）扣掉 `B = 12000` 的基线：`remaining = round(clamp((W − B − max(0, U − B)) / (W − B), 0, 1) × 100)`，`percent = 100 − remaining`，其中 `U = usedTokens`、`W = windowTokens`；`W ≤ B` 时为 null。不扣基线时，实测比终端高 2 个点（gpt-6.1-sol）到 4 个点（gpt-6-luna），取整最坏时 5 个点。
   - 常数 12000 是 Codex 自己的内部常数，升级 Codex 时对照源码复查（「风险与待定」）。

### 数据变动

- **表**：`sessions` 加可空 JSON 列 `contextUsage`（`text({ mode: 'json' }).$type<ContextUsageObservation>()`），类型放在 `schema.ts` 里 `RateLimitObservation` 旁边：`{ usedTokens: number | null; windowTokens: number | null; model: string | null; at: string }`。
- **迁移**：只有一句加列，不搬数据，旧会话是 null（PRD：不补算）。按 `apps/server/AGENTS.md`「迁移」的流程生成和演练：先在 tmp 拷贝上生成并试跑，先放 `drizzle/` 再改 `schema.ts`。dev 组的 Server 一改代码就会执行迁移。
- **HTTP**：`packages/http/src/sessions.ts` 的 `Session` 加 `contextUsage?: { percent: number } | null`，旧 Server 不给这个字段。`percent` 按「方案」第 6 条分 Agent 计算（Claude 是 `Math.round(usedTokens / windowTokens * 100)`，Codex 扣基线），任一项为 null、窗口不大于 0（Codex 是不大于基线）时整个是 null。这个改动按根 AGENTS.md 的规则单独提交，提交说明写原因。
- **协议**：不变，`PROTOCOL_VERSION` 不升。

### 逻辑变动

- **`apps/server/src/domain/session-view.ts`**：`DerivedView` 加 `contextUsage?: ContextUsagePatch`，`ContextUsagePatch = { usedTokens?: number | null; model?: string; windowTokens?: number; windows?: Record<string, { contextWindow: number; canonicalModel?: string }> }`。
- **新函数 `mergeContextUsage(previous, patch, at)`**（放在 `apps/server/src/domain/sessions/` 下，纯函数）：按「方案」第 3、4 条合并，返回新的观测；patch 没有带来任何变化时原样返回，避免无意义的写。
- **`apps/server/src/agents/claude/view.ts`**：
  - 主循环的 assistant 消息给出 `usedTokens` 和 `model`；
  - `result` 给出 `windows`；
  - `compact_boundary` 给出 `usedTokens: null`（带不带 `post_tokens` 都一样，理由见「方案」第 4 条）；
  - `conversation_reset` 给出 `usedTokens: null`。
  - 子 Agent 的消息照旧跳过。
- **`apps/server/src/agents/codex/view.ts`**：本 thread 的 `thread/tokenUsage/updated` 给出 `usedTokens`、`windowTokens`。不改 `turnActive`、`completedTurn`，不看 `turnId`：恢复时补发的那条不能被当成新回合。
- **`apps/server/src/domain/sessions/ingest.ts`**：更新 `sessions` 那一处加上 `contextUsage: mergeContextUsage(...)`，`at` 用事件的时间。side 会话（`role: 'side'`）不算。
- **`apps/server/src/domain/views.ts`** 的 `toSessionView`：按会话的 Agent 算 `percent`（「方案」第 6 条），输出 `contextUsage`。Codex 的基线写成一个带出处注释的常数。
- **Web**：
  - `apps/web/src/lib/session-card.ts` 的 `sessionInfo`（第一期加的）多返回 `contextPercent`；
  - 第一期的会话行把它插在模型和时长之间：「• ctx N% •」，null 时这一项连同它的分隔点都不出现；
  - Storybook 的假 Server 给会话加 `contextUsage`（`apps/web/src/storybook/fixtures.ts` 造会话的地方，默认 null），几个场景给上数字。
- **文档**：
  - `kb/docs/server-api.md` 的会话字段加 `contextUsage`，写明怎么算、什么时候是 null；
  - `kb/docs/claude-code-behavior.md` 加一条「我们依赖 assistant 消息的 usage 和 result 的 `modelUsage.contextWindow`」，写明由哪个测试守着、升级 Claude Code 后怎么复查。

### 实施步骤

- [x] 0. **先用真实的 claude 和 codex 确认口径**（动手前做；先读 `kb/docs/claude-safety.md`，Claude 必须走代理）。在 `tmp/` 写探测脚本，或在 `pnpm stack` 里跑几个回合，取 `session_events` 里的原始消息对照：
  - claude-opus-5-5 这类 1M 窗口的模型：本方案算出的百分比、终端 statusline 的 `used_percentage`、`getContextUsage` 的 `percentage` 和 `rawMaxTokens` 分别是多少。SDK 注释说 1M 模型可能按 200K 边界自动压缩：如果终端的百分比按 200K 算，而本方案按 1M 算，数字会差 5 倍，这时停下来告诉用户，按用户的决定改分母。
  - 选了带 `[1m]` 的模型或 `opus` 这类别名时，`message.model` 和 `modelUsage` 的 key 是否一致。
  - 手动 `/compact` 和自动压缩时 `compact_boundary` 是否带 `post_tokens`，压缩后的下一条 assistant 消息 usage 是否降了下来。
  - Codex：终端显示的 context 百分比怎么算（是否从分子分母里各扣掉一个基线），压缩后是否马上补发 `thread/tokenUsage/updated`，恢复 thread 时补发的那一条不会被算成新回合。
  - 结论写进这份 spec 的「风险与待定」，改掉对应的假设；Claude 的部分同时写进 `kb/docs/claude-code-behavior.md`。
- [x] 1. **Server**：先写测试（下面），再改 `DerivedView`、两个 view、`mergeContextUsage`、ingest、表和迁移、`toSessionView`；`packages/http` 单独提交。
- [x] 2. **Web**：在第一期合并之后做。`sessionInfo`、会话行、假 Server、故事。
- [x] 3. **走查**：按 `kb/docs/acceptance.md` 用 `pnpm stack` 和真实的 claude、codex 把 PRD 的 7 条验收标准走一遍，截图存到 `tmp/<日期>-session-context-usage/`。
- [x] 4. **文档**：`kb/docs/server-api.md`、`kb/docs/claude-code-behavior.md`。

由谁做：第 0、1、3、4 步是 Server 和验证，第 2 步是 Web。

### 测试与验证

Server（`apps/server`，先写测试）：

- Claude view：主循环 assistant 消息给出 used 和 model；`parent_tool_use_id` 不为 null 的不给；`<synthetic>` 不给；`result` 给出各模型窗口，`modelUsage` 为空对象（`/clear` 的回合）时不给；`compact_boundary` 有和没有 `post_tokens` 都给出 null；`conversation_reset`。示例消息照第 0 步实测的原始消息写（`tmp/2026-10-26-session-context-usage/probe/evidence/` 和 `out/claude-*/events.jsonl`，CLI 2.1.310），现有 fixture 不带 usage。
- Codex view：本 thread 的通知给出数字；子线程的不给；字段缺失、不是数字时忽略；压缩后那条（分项全是 0、`totalTokens` 是估计）照样给出；恢复时补发的那条不改回合状态。示例消息照 `tmp/2026-10-26-session-context-usage/probe/out/codex-*/events.jsonl`（0.164.0）。
- `mergeContextUsage`：窗口按 model 精确匹配、按 `canonicalModel` 匹配（`claude-opus-5-5` 对 key `claude-opus-5-5[1m]`）、匹配不到保留原值；压缩和清空后 used 变成 null、窗口不变；没有变化时原样返回（Codex 恢复时补发的数和库里相同，不写库）。
- `toSessionView`：Claude 的取整（实测 33819 / 1000000 → 3，98402 / 1000000 → 10）；Codex 扣基线（20773 / 475000 → 2，18302 / 258400 → 3，35598 / 258400 → 10，与终端一致）；任一项 null、窗口为 0、Codex 窗口不大于 12000 时输出 null。
- ingest：同一回合几次 API 调用百分比不变时不推 `session.updated`，变了才推；Dispatcher 重启后（重放已确认的事件之外不再有新事件）字段还在。

| PRD 验收标准 | 怎么验 |
|---|---|
| 1、3 | 第 3 步走查：Claude 和 Codex 各做一个回合，对照终端（Claude 对 statusline 的 `used_percentage`；Codex 对状态栏的「Context N% used」，`codex resume <thread>` 打开同一条 thread 就能看到，状态栏要配 `context-used`） |
| 2 | 走查加 ingest 测试：回合进行中字段不变成 null |
| 4 | 走查（手动 `/compact`，之后 ctx 先消失，再发一条消息后出现比压缩前低的数）加 Claude view 的 `compact_boundary` 测试 |
| 5 | 走查：刷新页面，`pnpm stack` 重启 Dispatcher |
| 6 | 走查加 `toSessionView` 测试：`endedAt` 不为 null 的会话照常输出 |
| 7 | 迁移后旧会话是 null，Web 故事断言 info 里没有 ctx |

### 风险与待定

第 0 步已在 2026-10-26 做完（`ctx-probe`）：真实的 Claude Code 2.1.310（Agent SDK 0.3.283，Claude Max 账号，强制走代理）和 codex-cli 0.164.0，参数照 Dispatcher。原始消息和数字在 `tmp/2026-10-26-session-context-usage/probe/`，按问题摘在 `evidence/q1`–`q5`；过程见 `私有归档·2026-10-26-ctx-probe.md`。

- **分母（已测；默认配置下三个来源一致，分母维持模型窗口）**：
  - 默认设置（用户没配 `autoCompactWindow`，本机就是这样）下，claude-opus-5-5 的三个来源都按 1M 算，数字相同。第一回合：本方案 31912 / 1000000 = 3%；`getContextUsage` 的 `percentage` 3、`rawMaxTokens` 1000000（`autoCompactThreshold` 967000）；终端 statusline 的 `used_percentage` 3、`context_window_size` 1000000；终端 `/context` 显示 `33.8k/1m tokens (3%)`、`Auto-compact window: 1m tokens`。读一个 2 万 token 的文件之后，本方案和 `getContextUsage` 都是 7%，后面几个回合也没有差别。`getContextUsage({ detail: 'full' })` 的 `totalTokens` 每次都与本方案的分子相差不超过 1。
  - 可选模型里 opus-5-5、sonnet-5-5、sonnet-5、haiku-5-5 的窗口都是 1M，haiku 4.5 是 200K（`getContextUsage` 也按 200K）。没有见到 SDK 注释里说的「1M 模型按 200K 边界」。
  - 口径分开的情形：用户配了 `autoCompactWindow`，Vibench 的会话也加载用户设置，所以同样生效。配置途径有两个：设置项，或者在终端里运行 `/autocompact 200k`，它会写进用户设置。设成 100000 后，`result.modelUsage.contextWindow` 和终端 statusline 仍按 1M 算（3%）；`getContextUsage` 和终端 `/context` 改按 100K 算（32%，`34.1k/100k`），自动压缩在 67000 时发生。本方案和 statusline 一致，和 `/context`、和「离自动压缩还有多远」差好几倍。
  - 默认配置下没有触发「停下来交给用户定」，所以分母没有改，仍是模型窗口。上面这种分开的情形要不要处理、怎么处理，已写进总结的「交给协调者」，等协调者确认。
  - 没测到的：Claude Code 说压缩窗口还可能来自 `CLAUDE_CODE_AUTO_COMPACT_WINDOW` 环境变量和服务端实验，这两种没有试。
- **Codex 的基线（已测，决定扣，交协调者确认）**：
  - codex-rs 0.164.0 的源码里，`protocol.rs` 定义 `BASELINE_TOKENS = 12000`（注释说包括提示词、工具和压缩要用的空间），`percent_of_context_window_remaining` 从分子分母里各减去它。TUI 的 `context_remaining_percent` 用 `last_token_usage` 算这个数，状态栏「Context N% used」显示的是 100 减去它。用户自己的 `~/.codex/config.toml` 状态栏就配了 `context-used`。
  - 实测 gpt-6.1-sol（窗口 475000）：`codex resume` 打开同一条 thread，终端显示 `Context 2% used · Context 98% left · 475K window`，当时 `last.totalTokens` 是 20773，不扣基线算是 4%，扣了是 2%。gpt-6-luna（窗口 258400）三次的读数，不扣对扣分别是 7/3、9/5、14/10。
  - 差值的上界约为 12000 ÷ 窗口：475K 窗口是 2.5 个点，258.4K 窗口是 4.6 个点，再加上取整，最坏 5 个点。
  - 决定扣，写进「方案」第 6 条，显示的数和 Codex 终端相同。代价是依赖 Codex 的内部常数。不扣会和终端差 4–5 个点，按任务要求也写进了「交给协调者」。
- **压缩后的数（已测，改为 null，原方案的 `post_tokens` 被推翻）**：
  - Claude 的 `compact_boundary` 手动和自动都带 `post_tokens`，但都比下一次调用的实际值少很多：

    | 压缩 | pre_tokens | post_tokens | 下一次调用 |
    |---|---|---|---|
    | 手动（SDK） | 75279 | 11009 | 33819 |
    | 手动（终端，同一会话） | 98406 | 11808 | 56304（压缩后重新附上了读过的文件） |
    | 自动（`autoCompactWindow` 100000） | 66630 | 21358 | 52301 |
    | 自动 | 78011 | 34813 | 75628 |
    | 自动 | 75999 | 11221 | 34089 |

  - 终端 statusline 在压缩后、下一次调用前，把 `current_usage` 全部清零，显示 0%。
  - 手动 `/compact` 是单独一个回合：没有 assistant 消息，`result` 的 `usage` 全是 0、`num_turns` 是 0，`modelUsage` 照常带窗口。`/clear` 的回合发 `conversation_reset`，`result.modelUsage` 是 `{}`，下一次调用是 32549。
  - 结论：压缩和清空都把 `usedTokens` 设成 null（「方案」第 4 条）。代价是手动 `/compact` 后、用户发下一条消息之前，info 里没有 ctx，PRD 验收标准 4 要再发一条消息才看得到降下来的数。
  - Codex 不需要特殊处理：手动 `thread/compact/start` 是单独一个回合，压缩结束时（`item/completed` 的 `contextCompaction` 之前）补发一条 `last.totalTokens` 24008、其余分项是 0 的通知，下一回合是 20757。自动压缩（`model_auto_compact_token_limit` 40000）发生在回合中间，补发 23144，下一次调用是 19907。
- **模型名（已测，原方案的 `canonicalModel` 回退是必要的）**：
  - `opus` 别名：`system/init`、`message.model` 和 `modelUsage` 的 key 都是解析后的 `claude-opus-5-5`。
  - `claude-opus-5-5[1m]`：init 的 model 是 `claude-opus-5-5[1m]`，`message.model` 是 `claude-opus-5-5`，`modelUsage` 的 key 是 `claude-opus-5-5[1m]`（`canonicalModel` 是 `claude-opus-5-5`），精确匹配不到，要按 `canonicalModel` 才能对上。
  - Vibench 的模型列表来自 `supportedModels()`，13 个都不带 `[1m]`，这种写法只会来自旧快照或 `ANTHROPIC_MODEL` 回退。
- **Codex 恢复时补发的那条（已测）**：新的 app-server 进程 `thread/resume` 响应之后马上收到一条 `thread/tokenUsage/updated`，数字和恢复前最后一条相同（20757 / 475000），`turnId` 是上一个已完成回合的 ID，前后没有 `turn/started`。Server 的 Codex view 只按 `turn/started`、`turn/completed` 数回合，只要新代码不看 `turnId`、不改回合状态（「逻辑变动」），这条就不会变成新回合。
- **Codex 的常数会随版本变**：基线 12000 和「按 `last` 算」都是从 0.164.0 的源码里读到的。升级 Codex 时复查 `codex-rs/protocol/src/protocol.rs` 的 `BASELINE_TOKENS` 和 `codex-rs/tui/src/chatwidget.rs` 的 `context_remaining_percent`，读法见总结。
- **写库的频率**：Claude 每次 API 调用都会写一次 `sessions`。现在 ingest 本来就对每个事件更新这一行（`lastSeq`），不算新增负担；推送只在百分比变化时发生。
- **Claude 恢复会话时不会重发 usage**：恢复后、下一次 API 调用之前显示的是库里存的数，这是预期的。实测终端恢复会话后，statusline 直接用会话记录里最后一条 assistant 消息的 usage，和库里存的数相同。
