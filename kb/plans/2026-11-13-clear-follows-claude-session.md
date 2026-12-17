---
created: 2026-11-13
tags:
  - server
  - dispatcher
  - protocol
  - claude
  - timeline
  - ki-93
---

# 会话里发 `/clear` 之后，Vibench 跟着换到新的 claude 会话（KI-93）

## PRD

### 背景

用户在会话栏里给 claude 发 `/clear`，claude 清空上下文、换成一个新的会话继续工作，后面的对话都记在新会话里。Vibench 没有跟着换：它记着的还是清空前那个会话。2026-11-13 在 `pnpm stack` 里实测（复现报告 `tmp/2026-11-13-ki93/report.md`）：

- Dispatcher 重启后，无论回合中被打断后自动恢复，还是空闲时暂停、之后带消息恢复，接上的都是清空前的对话，清空后说过、做过的全部看不到。回合中被打断的那种更糟：claude 正在做的事在清空后的对话里，恢复后它说「没有新的指令」就结束了，页面上看是正常结束，活悄悄丢了。
- Reporter、执行 plan、合并、验收、Code Review 拿到的会话记录也是清空前的那份。
- 时间线上 `/clear` 只是一条普通消息，看不出 claude 从哪里起不记得前面的内容。

Web 的「清空会话」和「执行 plan：清空上下文」是新开 claude，不受影响。

### 目标

`/clear` 之后，Vibench 记着的就是 claude 清空后的那个会话：之后的恢复、回报和后续会话都接在清空后的对话上；时间线上看得出从哪里起 claude 不记得前面的内容。

### 功能与交互

1. **实时跟着换**：会话里发了 `/clear`、claude 换了会话之后，Vibench 马上换成新的：这条会话记着的 claude 会话和它的会话记录文件都换成新的，运行 claude 的那台设备上也一样。用户不用做任何操作。
2. **只换不删**：
   - 时间线和原始事件保留清空前的全部内容，照常能往前翻。
   - claude 自己的会话记录文件一个都不删，清空前的那份还在原处。
   - context 占用维持现在的行为：清空时变成不知道，下一次调用后显示新的数。
3. **时间线上的「已清空」分隔**：在清空发生的位置加一行说明，写明上下文已清空、Agent 不记得这一行之上的对话。它和「会话已恢复」「会话已中断」一样是一行说明，不是消息，不算回合里的一步；回合卡折起来时也看得到这一行。
4. **修复之前的数据不补救**：修复之前就发过 `/clear` 的会话，记着的仍是清空前的会话，时间线上也不补这行说明。修复之前、在 `/clear` 之后新建的会话，它的「会话说明」里列出前面会话的记录文件时写的是旧文件，不改写。这些只在文档里说明。
5. **效果**：`/clear` 之后，
   - 回合中 Dispatcher 重启、Server 自动恢复，接上的是清空后的对话，正在做的事接着做；
   - 空闲时 Dispatcher 重启、之后带消息恢复，接上的也是清空后的对话；
   - Reporter、执行 plan、合并、验收、Code Review 拿到的会话记录是清空后的那一份。

### 不做的事

- Codex：Vibench 驱动 Codex 的方式里没有「会话中途换 thread」的路径（见 Tech Design「现状」），这次不改。
- 不给修复之前的会话补换 ID、补分隔、改写「会话说明」快照。
- 不删 claude 的记录文件，不改「清空会话」「执行 plan：清空上下文」的行为。
- 不在 Web 上新增 `/clear` 按钮，也不对用户发的 `/` 开头的消息做任何特殊处理：原样发给 claude。

### 验收标准

- 发 `/clear` 之后再问 claude，回合中重启 Dispatcher 自动恢复后，claude 只记得清空后的内容，清空前告诉它的暗号答不出来；正在做的事接着做。
- 发 `/clear` 之后空闲时重启 Dispatcher，带消息恢复，claude 同样只记得清空后的内容。
- `/clear` 之后回合结束，Reporter 收到的会话记录路径是清空后的新文件，文件里有清空后的对话。
- 时间线上 `/clear` 那条消息之后有一行「上下文已清空」的说明，回合卡折起来时也看得到；往前翻，清空前的消息都还在。
- 清空前 claude 的会话记录文件还在原处。
- 清空后的 context 占用先显示不知道，下一次调用后显示新的数。

## Tech Design

### 现状

- **claude 的行为**（实测，`kb/docs/claude-code-behavior.md` M6；复现报告 §1）：`/clear` 时 claude 发一条 `conversation_reset`（它自己的 `session_id` 还是旧的，`new_conversation_id` 是第三个值，没有对应文件），之后的每条消息（实测第一条是 `hook_started SessionStart:clear`，没有 hook 时是 `system/init`）带新的 `session_id`，新记录文件从 `/clear` 命令开始。SDK 类型（`sdk.d.ts` 的 `SDKConversationResetMessage`）说触发者有 `clear`（含 `/reset`、`/new`）、`plan_mode_exit`、`fresh_session`、`onboarding`，消费方「每收到一条都要清空」。
- **别的情况换不换 ID**：手动和自动 `/compact` 都不换（context 探测的 `out/claude-opus55*`：`compact_boundary` 前后 `session_id` 相同）；恢复沿用原 ID（复现报告 seq 51 起）；Dispatcher 不传 `forkSession`。扫了本机 236 个数据库（dev 的备份和 tmp 下各次 stack、e2e 的归档，1602 条会话、20.7 万条事件，脚本 `tmp/2026-11-13-ki93/work/ki93-fix/scan-session-ids.ts`），`session_id` 在会话中途变化只有复现的两次，都紧跟 `conversation_reset`（`trigger: clear`）；子 agent、后台任务的消息都带主会话的 ID。
- **Dispatcher**：`SdkSession.nativeId`（`apps/dispatcher/src/agents/claude/sdk-driver.ts`）在构造时定下，只在 `onReady → markStarted` 里随 `started` 报一次，同时按规则算 `transcriptPath`（`agents/claude/transcript.ts`）。`onMessage` 看得到所有消息，原样转成 `session.message`。`session-manager.ts` 把驱动事件翻成协议事件；`event-log.ts` 的 `append`、`event-store.ts` 的读回只在 `session.started` 时记 `agentSessionId`（进 `state_dir` 的 checkpoint 和 `hello.sessions[].agentSessionId`，Server 目前只当诊断信息）。
- **协议**：只有 `session.started` 带 ID（`packages/protocol/src/events.ts`），在会话中途复用它会触发 Server 的启动副作用（改 status/startedAt、reclaim、插 `session_started` 条目、当作 detached 提问的继续边界、启动确认）。
- **Server**：`sessions.agentSessionId`、`transcriptPath` 只在 `ingest.ts` 的 `startedChanges` 写。用到它们的地方都是用时读行：恢复（`launch.ts` 的 `resume: { agentSessionId }`）、能否恢复（`views.ts` 的 `canResume`）、Reporter 的 `Transcript:`、执行 plan 的 planTranscript、合并的 previousTranscript、验收和 Code Review 的 requesterTranscript、模板和返工的 mainTranscript（都经 `prompt-inputs.ts`）、新会话的「会话说明」（创建时存快照）、`/agent/v1` 的 `transcriptPath`、`session:inspect`。`agents/claude/view.ts` 读 `conversation_reset` 只用来把 context 占用设成 null。
- **时间线**：条目在入库时生成、存进 `session_items`，读的时候不再从事件推导，所以新的条目类型不会出现在旧会话里。回合的分块和计数规则在三处保持一致：Server `domain/sessions/service.ts` 的 `TURN_ENDING_KINDS`、`NOT_CONTENT_KINDS`，Web `lib/timeline.ts` 的 `ENDS_TURN`、`lib/turns.ts` 的 `NOT_CONTENT`，假 Server `storybook/fake-server/sessions.ts`。
- **Codex**：`agents/codex/driver.ts` 在打开时定下 `threadId`，之后只对这个 thread 发 `turn/start`、`turn/interrupt`，别的 thread 的生命周期通知直接忽略；用户发的 `/clear` 对 app-server 只是一段文字，压缩不换 thread。没有会话中途换 ID 的路径。

### 方案

Dispatcher 在 claude 的消息里看到一个和自己记着的不同的 `session_id` 时，先上报一条新的协议事件 `session.agent_session_changed { agentSessionId, transcriptPath? }`，再转发这条消息；`state_dir` 和 `hello` 里的 ID 随这条事件更新。Server 收到后把会话的 `agentSessionId`、`transcriptPath` 换成新的，其他什么都不动；之后所有按行读 ID 和路径的地方自然用新的。时间线上的「已清空」分隔由 Server 的 Claude 视图从 `conversation_reset` 生成一种新条目 `context_cleared`。

关键决策：

1. **加协议事件，升 `PROTOCOL_VERSION` 到 17**。理由：`transcriptPath` 依赖 claude 运行时的 `CLAUDE_CONFIG_DIR`，只有 Dispatcher 算得出；需求 1 要求 Dispatcher 本地记的 ID 也换，只能由 Dispatcher 观测。按「兼容规则」新增事件要升版本；旧 Dispatcher 连新 Server 得到 4426（编译产物开了 `auto_update` 的自动升级），不存在新旧混用时悄悄失效的中间状态。
   - 否决：复用 `session.started`（启动副作用，见现状）；Server 从已入库的 `session.message` 自己推导（拿不到可靠的 `transcriptPath`，`state_dir` 也换不了）；给 `session.message` 加可选字段（同样要升版本，而且把「换了」藏在消息里，Server 每条都要看）。
2. **Dispatcher 只认「`session_id` 和记着的不一样」，不看 `conversation_reset`**。这是观测到的事实，不是解释：`conversation_reset` 里没有新 ID，新 ID 在紧接着的消息里；不绑定 `conversation_reset` 也就同样覆盖了以后别的会换 ID 的情况。实测这条规则没有误报（见现状的扫描）。只看字符串类型的 `session_id`，没有的跳过。
   - 上报的 `started` 仍用打开时的 ID（新建是自己生成的 UUID，恢复是 `resume.agentSessionId`）；`started` 之前就看到不同 ID 的极端情况，换 ID 的事件和其他早到的事件一起暂存，排在 `started` 之后发出。
   - 换 ID 的事件排在带新 ID 的那条消息之前：Server 入库那条消息时，会话上已经是新 ID。
3. **事件丢失和崩溃**：换 ID 的事件和别的事件一样先落盘再发，Server 确认前留在 `state_dir`，重连、重启后按 `ackedSeq` 重发；Server 按 seq 顺序入库，自动恢复在重发来的 `session.ended` 入库之后才触发，那时 ID 已经换好。唯一的窗口是 claude 已经换了 ID、Dispatcher 还没收到第一条带新 ID 的消息就被杀（实测 `conversation_reset` 到下一条消息之间是毫秒级），这时恢复仍回到旧对话；接受，写在风险里。
4. **「已清空」分隔是新条目 `context_cleared`（无字段），由 Server 的 Claude 视图从 `conversation_reset` 生成**，不从换 ID 的事件生成：它说的是「claude 从这里起不记得上面的内容」，这正是 `conversation_reset` 的含义（SDK 也建议按它显示「已清空」一行），换 ID 是 Vibench 怎么跟上的问题。旧会话不显示：条目入库时生成、不回填；而且修复前的会话恢复时确实回到了清空前的对话，补一行反而说错。
   - 它不算回合的内容（加进三处的 `NOT_CONTENT`），不算一步（Web 的 `KNOWN_KINDS`）；回合卡折起来也显示这一行（`Turn.cleared`）。
   - Web 的文字：「上下文已清空：Agent 从这里重新开始，不记得上面的对话。」，用 `SystemLine`（和「会话已恢复」同一种行）。
   - HTTP 契约加一种条目，`API_VERSION` 41 → 42。
5. **Codex 不改**：Driver 接口加的事件类型 Codex 不发。

### 数据变动

- 数据库不变（不加列、不迁移）。`sessions.agentSessionId`、`transcriptPath` 多一个写入点。`transcriptPath` 在事件里缺省（配置目录不是绝对路径）时写 null，和 `session.started` 相同。
- `session_items.kind` 多一个取值 `context_cleared`，`data` 是 `{ kind: 'context_cleared' }`。
- Dispatcher 的 `state_dir` 格式不变：换 ID 的事件就是一条普通的 `event` 记录，读回时 `agentSessionId` 取最后一条 `session.started` 或 `session.agent_session_changed`；压缩的 checkpoint 带的就是换后的 ID。旧 Dispatcher 读不到新事件的含义，但 v17 的 Dispatcher 不会和 v16 共用 `state_dir`（升级是同一个二进制替换）。

### 逻辑变动

**协议（`packages/protocol`，单独提交）**

- `fixtures/valid/event.session.agent_session_changed.json`；`fixtures/invalid/event.session.agent_session_changed.relative-transcript-path.json`、`…missing-agent-session-id.json`。
- `test/protocol.test.ts`：新事件可以解析、`transcriptPath` 可省略、必须是绝对路径、ID 不能为空；版本 17。
- `src/events.ts`：`sessionAgentSessionChangedPayload = { agentSessionId: z.string().min(1), transcriptPath: absolutePathSchema.optional() }`，加进 `eventSchema`。`src/common.ts`：`PROTOCOL_VERSION = 17`；`hello.json`、`welcome.json` 等带版本的示例跟着改。`pnpm gen:schema`。

**Dispatcher**

- `src/agents/interface.ts`：`DriverEvent` 加 `{ type: 'agent_session_changed'; agentSessionId: string; transcriptPath?: string }`，注释写明含义（claude 自己的会话换了，之后的消息带这个 ID）。
- `src/agents/claude/sdk-driver.ts`：`SdkSession` 加 `currentId`（初值 `nativeId`）；`onMessage` 在 `emit(message)` 之前调用 `followSessionId(message)`：消息的 `session_id` 是非空字符串且不等于 `currentId` 时，更新 `currentId`，按 `transcriptPath(cwd, id, env)` 算路径，`emit` 换 ID 的事件。注释指向 claude-code-behavior.md M6。
- `src/session-manager.ts`：`recordDriverEvent` 把 `agent_session_changed` 写成 `session.agent_session_changed`。
- `src/event-log.ts` 的 `append`、`src/event-store.ts` 读回事件处：`session.agent_session_changed` 也更新 `agentSessionId`。
- 测试：`test/sdk-driver.test.ts`（FakeSdk 发 `conversation_reset` 和带新 ID 的消息 → 事件顺序与内容、只报一次、路径按 `CLAUDE_CONFIG_DIR`）、`test/session-manager.test.ts`（协议事件）、`test/event-store.test.ts` 或 `event-log` 的测试（`state_dir` 读回和 `hello` 里的 ID 换成新的，压缩之后也是）。

**HTTP 契约（`packages/http` + `packages/connection`，单独提交）**

- `src/sessions.ts`：`ContextClearedItem = ItemBase & { kind: 'context_cleared' }`，加进 `KnownItem`。
- `packages/connection/src/version.ts`：`API_VERSION = 42`；根目录 `pnpm api:contract --record --base HEAD`。

**Server**

- `src/domain/session-view.ts`：`ItemData` 加 `{ kind: 'context_cleared' }`。
- `src/agents/claude/view.ts`：`addMessage` 对 `type === 'conversation_reset'` 推一条 `context_cleared`；`deriveView` 的 switch 不需要处理新事件（没有条目）。Codex 视图不变。
- `src/domain/sessions/ingest.ts`：`sessionChanges` 加 `session.agent_session_changed` → `{ agentSessionId, transcriptPath: payload.transcriptPath ?? null }`。
- `src/domain/sessions/service.ts`：`NOT_CONTENT_KINDS` 加 `context_cleared`。
- `src/http/api-contract.ts`：`API_CONTEXT_CLEARED`（API 42）。
- 测试：新文件 `test/clear-follows-claude-session.test.ts`：换 ID 之后会话的 `agentSessionId`、`transcriptPath` 换成新的，原始事件和清空前的条目都在，有 `context_cleared`；回合中被杀后自动恢复按新 ID；空闲时被杀、带消息恢复按新 ID；Reporter 的 `Transcript:` 是新路径；context 占用照旧清空。`turnsBefore` 计数跳过 `context_cleared`（放进已有的计数测试所在文件，看那里怎么写）。

**Web**

- `src/lib/api/types.ts`（若有导出列表）、`src/features/timeline/entries.tsx`：`KNOWN_KINDS` 加 `context_cleared`，`Entry` 渲染 `SystemLine tone="idle"` 加上面的文字（文字直接写在 `entries.tsx`，和相邻的「会话已中断」等系统行一样）。
- `src/lib/turns.ts`：`KNOWN_KINDS`、`NOT_CONTENT` 加 `context_cleared`；`Turn` 加 `cleared`；`TurnCard.tsx` 折起时在 `stops` 之后画 `turn.cleared`。
- `src/storybook/fake-server/sessions.ts`：`NOT_CONTENT_KINDS` 加 `context_cleared`；`storybook/fixtures.ts` 加 `contextCleared()`；「已结束」的场景（`scenes/process.ts` 的 `ended()` 可传入结束前的回合，默认不变）在结束前加一个 `/clear` 回合；手机的 Issue 页不显示时间线，所以 Issue 页的故事里加一个打开会话页的「手机：已结束的会话页，中间清空过上下文」。
- 测试：`test/turns.test.ts`（不算回合内容、不算一步、折起来时在 `cleared` 里）。Server 的计数测试 `session-flow.test.ts` 和它对应。

**e2e**

- `src/transcript-check.ts`：`startsOf` 记下换 ID 的事件，「恢复沿用同一原生会话 ID」比的是恢复前最后记着的 ID；换出来的 ID 也去找记录文件、列出收到的消息，但不拿它的第一条和预期的首条消息比；`planningRecord` 取最后一条 `session.started` 或 `session.agent_session_changed` 的路径。

**文档**

- `kb/docs/dispatcher-protocol.md`：总览不变（还是 event）；会话事件表加一行；新节「协议 v17：claude 换了会话」；`Dispatcher 重启` 里读回的 ID。
- `kb/docs/server-api.md`：会话的 `agentSessionId` 注释、「Dispatcher 重启之后」恢复用的 ID、条目表加 `context_cleared`、回合计数的 NOT_CONTENT 列表、「会话说明」里修复前快照的说明。
- `kb/docs/claude-code-behavior.md`：M6 改成「依赖它做什么」+「由哪个测试守着」，版本 2.1.321。
- `kb/docs/glossary.md`：「容易混的词」加「清空会话 / 上下文已清空（`/clear`）」；时间线条目列表加 `context_cleared`。
- `kb/docs/web/workbench.md`「会话栏」：回合卡折起来也看得到的几条里加「上下文已清空」；`kb/docs/web/data.md`「回合号」不算内容的列表。
- `kb/docs/server-cli.md`：`session:inspect transcript` 读的是清空后的那份；`kb/docs/stack.md`：check-transcripts 也读换出来的会话。
- `apps/dispatcher/AGENTS.md`：「代码在哪里」里 `transcript.ts` 那行改成也随换 ID 上报；`apps/server/AGENTS.md` 不变。

### 实施步骤

- [x] 读复现报告、协议文档、相关代码；扫描本机数据库确认换 ID 只发生在 `conversation_reset` 之后
- [x] 协议：示例消息和测试（先失败）→ zod、版本 17 → `pnpm gen:schema` → 单独提交；`process-compose process start dispatcher` 起回 dev 的 Dispatcher
- [x] Dispatcher：复现测试（先失败）→ 驱动、SessionManager、事件日志 → 测试通过
- [x] HTTP 契约：`ContextClearedItem`、API 42、指纹 → 单独提交
- [x] Server：复现测试（先失败）→ ingest、Claude 视图、计数 → 测试通过
- [x] Web：turns 测试（先失败）→ 条目、回合卡、假 Server、故事 → 截图（390×844，浅色）
- [x] e2e：transcript-check
- [x] 文档
- [x] `pnpm test --changed`、`pnpm typecheck`、`pnpm test:stories`
- [x] `pnpm stack` 实机：两种恢复、Reporter 的 `Transcript:`；前后记真实 CLI 的版本和 sha256
- [x] 总结、提交

### 测试与验证

| 验收标准 | 自动测试 | 实机 |
|---|---|---|
| 回合中重启自动恢复只记得清空后 | Server：被杀后 `session.start` 的 `resume.agentSessionId` 是新 ID；Dispatcher：换 ID 事件、`state_dir` 读回 | stack：Issue B 发暗号 1 → `/clear` → 暗号 2 → `sleep` 回合中 `stack dispatcher restart` → 等自动恢复 → 问暗号，只答暗号 2 |
| 空闲时重启带消息恢复只记得清空后 | Server：暂停连接后带消息恢复按新 ID | stack：Issue A 发暗号 1 → `/clear` → 暗号 2 → 空闲时重启 → 带消息问暗号，只答暗号 2 |
| Reporter 收到新文件 | Server：Reporter 的 prompt 里 `Transcript:` 是新路径 | stack：Reporter 会话的第一条消息里的路径 = 清空后的文件，文件里有暗号 2 |
| 时间线有「上下文已清空」，折起也看得到 | Web：turns 测试；Server：`context_cleared` 条目在 `/clear` 消息之后 | Storybook 截图；stack 的时间线接口 |
| 清空前记录文件还在 | — | stack：旧 ID 的文件仍在 |
| context 占用先 null 后新数 | 已有 `context-usage.test.ts` 不变 | stack：`/clear` 后 `contextUsage` 为 null |

stack 用 `apps/e2e` 的 `pnpm stack`（`kb/docs/stack.md`），驱动脚本改自复现的 `tmp/2026-11-13-ki93/work/ki93.ts`，证据放 `tmp/2026-11-13-ki93/work/ki93-fix/`。stack 前后各记一次真实 `~/.vibench/bin/vibench --version` 和 `sha256sum`。

### 实施记录

- 2026-11-13，提交：`4a4bf995` 协议 v17、`a8fa1ce0` Dispatcher、`b674da17` HTTP 契约 API 42、`1833bb3f` / `f29f9096` 补上前两个提交漏掉的新文件（`git commit -- <路径>` 不带未跟踪的文件，要先 `git add`）、`fb81a8d2` / `3d0150a9` 按审查精简测试、`62f471ec` Server、`7dbaa430` Web，e2e、文档、本 plan 和总结在最后一个提交。
- dev 的 Dispatcher 在 Server 升到 v17 后收到 4426 退出（10:31:43），10:32:05 `process-compose process start dispatcher` 起回；它跑的是驱动改动之前的代码，没有再重启（规矩只许在改 `PROTOCOL_VERSION` 后起回），所以 dev 里发 `/clear` 仍不会换 ID，直到下次重启。
- `/simplify` 在执行者的会话里没有；改用 code-simplifier 的定义起子 agent 审了三次 diff（协议 + Dispatcher + HTTP + Server、Web、e2e），采纳的见总结。
- 与设计不同的：Web 的文字没放 `labels.ts`；e2e 的「恢复沿用同一 ID」改成按顺序和前一项比，没有另存「恢复前的 ID」。
- 实机：`pnpm stack` 两种恢复、Reporter 的 `Transcript:`、check-transcripts 全部通过，证据和步骤见 `私有归档·2026-11-13-ki93-fix.md`。

### 风险与待定

- **毫秒级的窗口**：claude 换了 ID、Dispatcher 还没收到第一条带新 ID 的消息时被强制结束，恢复仍回到旧对话。时间线上有「已清空」（来自已落盘的 `conversation_reset`），和 claude 实际记得的不一致。实测间隔极短，不处理。
- **以后的 Claude Code 可能在别的情况下换 ID**（`plan_mode_exit` 的清空、`fresh_session`）：Dispatcher 的规则同样会跟上；只是分隔条目只看 `conversation_reset`，如果将来有不带 `conversation_reset` 的换 ID，不会有分隔。依赖写进 claude-code-behavior.md，升级后复查。
- **`session:inspect transcript`** 读的是会话现在的记录文件，`/clear` 之后就是新文件；清空前的那份在原始事件 `session.started` 的 `transcriptPath` 里。不改，写进 server-cli.md。
