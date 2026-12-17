---
created: 2026-11-05
tags:
  - e2e
  - claude-code
  - acceptance
  - known-issues
---

# check-transcripts 认出 Claude 回合中途收下的消息（KI-82）

## PRD

### 背景

走查或联调时，用户常在 claude 正忙的时候追加一条消息，比如它正在跑命令，或者在等一个提问的回答。这时 Claude Code 不另开一个回合，而是在当前回合里、下一次拿到工具结果的前后，把这条消息当作系统提醒交给模型。在 claude 自己的会话记录里，这条消息存成一条「排队命令」附件，不是普通的用户消息。

核对工具（`check-transcripts`）只认普通的用户消息，于是报「时间线上显示已送达的消息，claude 都原样收到了」不通过，说 claude 没收到这条追加。这已经在真实验收里出过两次：

- 2026-10-13 KI-78 验收：误报追加的 `STEER10` 缺失，登记为 KI-82。
- 2026-11-05 KI-76 验收：第 14 步的变体，提问还在等回答时追加了「回答完提问后，再回复：收到追加」。这是 26 项里唯一不通过的一项。后来另写了一个脚本，才证明 claude 原样收到了这条消息，而且只收到一次（`私有归档·2026-11-05-claude-input-receipt.md`「交给协调者 / 遗留问题」，证据在 `tmp/2026-11-05-claude-input-receipt/`）。

这个问题造成两方面的伤害：

- 走查者要么每次白查一遍，要么习惯了忽略这项 FAIL，等 claude 真的丢了消息时也一起漏掉。
- 反方向的检查「标成未送达的消息，claude 确实没收到」同样看不见回合中途收下的消息。真出现「页面说没送到、claude 其实收到了」的情况，这项检查查不出来。

KI-76 之后，回合中追加的消息会立即显示已送达，走查时会更常走到这种情况。这种记录形状也不是 2.1.311 才有的：归档的原生记录里，从 2.1.283 起就是这样。

### 目标

核对 claude 收到了什么时，回合中途收下的消息和回合开头收到的消息一样对待：逐字比较，按次数比较。误报消失，真正的缺失和多收照样报出来。Claude Code 升级后，如果这种记录形状变了，自动联调能发现。

### 功能与交互

**核对规则**。`pnpm stack check-transcripts --agent claude` 和 `pnpm e2e` 里比对「claude 收到了哪些消息」的断言，共用同一套规则：

- 「收到的用户消息」包括两种：普通的用户消息，和回合中途收下的用户追加。两种按记录里的先后排在一起。
- Claude Code 自己插进对话的通知（例如后台任务完成），在记录里和用户追加是同一种附件，但不是用户写的，不算。
- 子 Agent 里的不算，和现有规则一样。
- 同一条输入在记录里有两种记法时，按输入的 ID 只算一次。用户真的发了两次同样的话，仍然算两次。
- 遇到认不出的排队记录（不认识的种类、内容不是文字、缺输入 ID），这个 Issue 报「无法核对」不通过，并写明认不出的是什么，不悄悄跳过。
- 第一条消息的核对、执行 plan 时权限模式的核对都不变：第一条消息总是在回合开头收到的。

**输出**。「收到的用户消息」那一行照旧按先后列出全部消息，包括中途收下的。如果有中途收下的消息，下一行另外列出「其中回合中途收到的（经 system reminder 交给模型）：[…]」；没有就不出现这一行。走查者由此知道这条消息是怎么交给模型的。

**真实联调场景**（新增「补充 6」）。claude 跑一条约 20 秒的命令时，追加一条带随机暗号的消息。要检查的是：

- 页面显示已送达；
- 整个过程只有一个回合；
- claude 的回复里有暗号；
- 记录里这条消息是「回合中途收下」的形状，而且只出现一次；
- 对这个 Issue 运行核对，全部通过。

整个场景约 40 秒，用一个回合的额度。Claude Code 升级后，如果改了处理追加的方式，这个场景会失败。

**文档**。更新这几处：check-transcripts 核对什么的说明；Claude 行为清单，登记这条行为以及守着它的测试；联调场景表。删除 KI-82。

### 不做的事

- 不改 Server、Dispatcher、协议和 Web；不动送达确认（KI-76 已完成）。
- 不核对系统提醒外面那层英文措辞：那是 Claude Code 的文案，会随版本变。
- 不核对中途收下的时机（在哪次工具结果之后）。
- 回合中途发斜杠命令不在本次范围：没有观察过它的记录形状。
- Codex 一侧不动。
- 不在 `kb/docs/acceptance.md` 里加常规走查步骤，改由真实联调场景来守。

### 验收标准

1. 用按 11-05 实测形状造的记录：提问等待回答时中途追加一条，时间线显示已送达。核对通过，输出里这条列在「回合中途收到的」。
2. 同一句话中途追加两次、都已送达，核对通过；记录里只收下一次，核对不通过。
3. 记录里只有一条后台任务完成通知，而它的文字恰好等于一条已送达的消息：核对不通过，因为通知不算用户消息。有通知时，「收到的用户消息」里不出现通知原文。
4. 标成未送达、却在回合中途收下的消息，报「未送达的消息，claude 确实没有收到」不通过。
5. 同一条输入的两种记法都在记录里时，只算一次。
6. 认不出的排队记录（不认识的种类、内容不是文字、缺输入 ID）让这个 Issue 报「无法核对」不通过。
7. 原有核对的测试（第一条消息、斜杠命令、提问、plan、附件、合并、验收等）照旧全部通过。
8. 真实场景「补充 6」通过；`pnpm e2e` 全量通过一次。
9. KI-82 已从已知问题删除；check-transcripts 的说明、Claude 行为清单、联调场景表和 `apps/e2e/AGENTS.md` 都已更新。

## Tech Design

### 现状

**读取**：`apps/e2e/src/transcript.ts`

- `TranscriptEntry`（:9）没有 `uuid` 和 `attachment` 字段。
- `userMessages()`（:68）只取 `type === 'user'`、不是 `isMeta`、不是 `isSidechain`、内容全是文字（`textOf`）的条目。`userTexts()`（:75）把它们映射成文字。

**核对**：`apps/e2e/src/transcript-check.ts`

- `checkSession` 第 253 行 `const native = codex?.texts ?? userTexts(entries)`。经 `commandOf` 还原 slash command 之后放进 `received`，`received` 用在四个地方：
  - 首条消息 `texts[0]`；
  - 已送达却缺失（:277 起，用 `count` 按次数）；
  - 未送达却多收（:282 起）；
  - detached 提问和 plan（:405、:452，`received.includes`）。
- 第 269 行用 `userMessages(entries)[0]?.permissionMode` 取执行会话的权限模式。
- 第 257 行打印「`<id>` 收到的用户消息：[…]」。
- `checkTranscripts` 第 64–71 行：`checkIssue` 抛错时，整个 Issue 记一条 `FAIL 无法核对 <标题>：<原因>`。Codex 一侧的 `src/codex-transcript.ts` 遇到认不出的输入就 `throw new Error(...)`，靠的就是这个机制（`apps/e2e/AGENTS.md`「双 Agent 选择与 Codex 联调」：未知格式明确失败）。

**其他调用方**：`apps/e2e/test/m1.e2e.test.ts` 里有两种用法：

- `userTexts` 用在补充 1（`toEqual([first, second])`）、S13、S17、S18 等场景；
- `userMessages(...)[0]` 加 `textOf`、`imagesOf` 用来核对首条消息和图片。

`test/codex.e2e.test.ts:199` 用 `userTexts(...)[0]`。

**记录形状**（扫描归档的原生记录得到，2.1.283–2.1.311；11-05 的证据是 `tmp/2026-11-05-claude-input-receipt/queued-command-evidence.json`，原始记录在同一目录的 `logs/2026-11-05T14-50-05-954Z/transcripts/`）：

- **空闲时收到**：依次是 `queue-operation`（`enqueue`）、`queue-operation`（`dequeue`）、`type: "user"`。这条 user 的 `uuid` 等于 Dispatcher 发出的输入 UUID，Driver 确认回显靠的就是它（`apps/dispatcher/src/agents/claude/sdk-driver.ts:462`）。
- **回合中途收到**：
  1. `queue-operation`（`enqueue`，`content` 是原文）；
  2. 中间可能有工具结果（`type: "user"`、`tool_result`）；
  3. `type: "attachment"`，`attachment` 为 `{ type: "queued_command", commandMode: "prompt", prompt: <原文>, source_uuid: <输入 UUID>, delivery_id, timestamp }`，同一条记录带 `rendered[0].content`（system-reminder 包装）和 `renderedRole: "system"`；
  4. `queue-operation`（`remove`，`reason: "absorbed_mid_turn"`，`commandUuid` 等于 `source_uuid`）。
- **Claude Code 自己的通知**：同一种附件也用来装这些通知，`commandMode: "task-notification"`，`prompt` 是 `<task-notification>…` XML（例如 `apps/dispatcher/tmp/real/2026-09-30T06-02-02-829Z/transcripts/` 下的后台任务测试）。归档里约 250 条，用户追加只有约 50 条；子 Agent（`isSidechain: true`）里也有这种通知。
- **终端会话**（`entrypoint: "cli"`）里的用户追加还多带 `origin: { kind: "human" }` 和 `humanTurn: true`。SDK 会话里没有这两个字段，这次不依赖它们。
- 所有附件的 `prompt` 都是字符串；没有见过同一个 `source_uuid` 既有附件、又有 user 条目。

### 方案

在 `transcript.ts` 里新增 `userInputs()`，按记录顺序返回 claude 收到的用户输入 `{ text, midTurn }`。它包含两部分：普通用户消息（规则和 `userMessages` 相同），以及 `commandMode: "prompt"` 的 `queued_command` 附件。`userTexts` 改成基于它。遇到认不出的 `queued_command` 就抛错，和 Codex 一侧的做法一致：check-transcripts 里报「无法核对」，`pnpm e2e` 里断言直接失败。transcript-check 的输出多一行中途收到的消息。

关键决策：

1. **改共用的 `userTexts`，不只改 transcript-check。** m1 的断言和 check-transcripts 问的是同一个问题：claude 收到了哪些用户消息。规则只该写在一处，补充 6 也要用它。
   - 否决的做法：在 transcript-check 里单独拼附件。这样会有两套规则，迟早分叉。
2. **`userMessages` 仍然只返回 `type: "user"` 条目。** 它的调用方要的是条目本身（`permissionMode`、image 块、`textOf`），而且都只取第一条，第一条总是在回合开头收到的。附件上没有这些字段。注释里写明：回合中途收下的不在这里，去看 `userInputs`。
   - 否决的做法：把附件也放进 `userMessages`。调用方对它取 `textOf` 或 `permissionMode` 只会拿到 undefined。
3. **只认 `commandMode === "prompt"`，明确跳过 `"task-notification"`，其他值都抛错。**
   - 通知是 Claude Code 自己插进来的输入，算进去会让补充 1 这类 `toEqual` 断言和「未送达却收到」的检查误判。
   - 出现未知值，说明 Claude Code 改了格式，需要有人去看。
   - 否决的做法：把所有 `queued_command` 都算进去，通知会混进来；悄悄忽略未知值，格式变了也没人发现，这正是 KI-82 的病根。
4. **按输入 UUID 去重。** 附件的 `source_uuid` 等于某条 `type: "user"` 的 `uuid` 时，只算 user 那一次。缺 `source_uuid` 的当作认不出，抛错。理由：Dispatcher 对同一条输入只发一次，Claude Code 记了两遍不等于 claude 收到了两遍。
   - 否决的做法：按文字去重，会把用户真发两次的同一句话吞掉一次。
5. **不要求记录里有 `queue-operation remove absorbed_mid_turn`。** 附件本身就是交给模型的那一份（`rendered`），remove 只是队列的簿记，依赖它就多了一处会随版本变的地方。11-05 的补充脚本查过它；它只作为观察写进行为文档，不进核对。
6. **不比较 `rendered` 里的包装文字**，PRD 已经写明不做。
7. **认不出时让整个 Issue「无法核对」，不逐条报 FAIL 再接着核对。** 粒度粗一些，但格式变了本来就要先修读取；逐条报会让实现绕很多。

### 数据变动

没有数据变动，只改测试工具读记录的方式。`TranscriptEntry` 加两个可选字段：`uuid?: string`，以及 `attachment?: { type: string; commandMode?: string; prompt?: unknown; source_uuid?: string }`。

### 逻辑变动

**`apps/e2e/src/transcript.ts`**

- `TranscriptEntry` 加上面两个字段。
- 新增 `export interface UserInput { text: string; midTurn: boolean }` 和 `export function userInputs(entries: TranscriptEntry[]): UserInput[]`：
  - 先收集符合 `userMessages` 规则的主会话用户条目的 `uuid`，用来去重。执行时收紧：子 Agent、meta、工具结果不属于被计入的输入，不能让它们的 UUID 吞掉主会话追加。
  - 按顺序遍历，跳过 `isSidechain`。
  - 符合 `userMessages` 规则的条目，产出 `{ text: textOf(entry)!, midTurn: false }`。判断逻辑抽成一个小函数，和 `userMessages` 共用，不复制。
  - `type === 'attachment'` 且 `attachment.type === 'queued_command'`：
    - `commandMode === 'task-notification'`：跳过。
    - `commandMode === 'prompt'`，`prompt` 是字符串，`source_uuid` 也是字符串：`source_uuid` 在 user 的 uuid 集合里就跳过，否则记录该 UUID 并产出 `{ text: prompt, midTurn: true }`；重复附件也按输入 UUID 只算一次。执行时补充空字符串 UUID 也明确失败，因为它不能标识输入。
    - 其他情况：`throw new Error(\`认不出的 queued_command 记录：commandMode=${JSON.stringify(mode)}，prompt 是 ${typeof prompt}，${source_uuid ? '有' : '缺'} source_uuid\`)`。
  - 函数注释写清形状、实测版本（2.1.283–2.1.311）和来源（11-05 证据、行为清单 H3）。
- `userTexts()` 改成 `userInputs(entries).map((input) => input.text)`。
- `userMessages()` 的注释补一句：回合中途收下的追加不在这里，见 `userInputs`。

**`apps/e2e/src/transcript-check.ts`**

- import 里加 `userInputs`，`userTexts` 不再需要就去掉。
- 第 253 行附近：Claude 一侧先算 `const inputs = codex ? [] : userInputs(entries)`，`native = codex?.texts ?? inputs.map((input) => input.text)`。
- 第 257 行之后：`inputs` 里有 `midTurn` 的消息时，加一行 `say(\`   ${claudeSessionId} 里回合中途收到的（queued_command，经 system reminder 交给模型）：${JSON.stringify(...)}\`)`。
- 其余不改。`received` 换了来源以后，缺失、多收、detached 和首条消息这几项检查自动生效。`commandOf` 对中途收到的文字照常执行：它只认完整的三段标签，原文 `/x` 不会被误改。

**`apps/e2e/test/transcript-check-queued.test.ts`（新增）**

- 照 `test/transcript-check-commands.test.ts` 的结构写：用一个假的 Api，只有一个 Issue、一条会话，记录由测试自己写进临时的 `claudeDir`。
- 记录按 11-05 实测的顺序写：首条 user、AskUserQuestion 的 tool_use、`queue-operation` enqueue、tool_result、`queued_command` 附件（带 `rendered`、`renderedRole`、`version: "2.1.311"`、`entrypoint: "sdk-ts"`）、`queue-operation` remove。通知照归档记录的 `<task-notification>` 形状写。
- 用例：
  - PRD 验收 1–6，各一个用例；
  - `userInputs` 和 `userTexts` 的顺序：首条、中途追加、之后空闲时再发的一条，结果是这三条依次排列，只有第二条 `midTurn: true`；
  - 子 Agent 里的 `prompt` 附件不算。

**`apps/e2e/test/m1.e2e.test.ts`：补充 6，放在补充 3 之后**

- `h.project('mid-turn')`；建 Issue 时标题用「回合中追加」，description 用「用 Bash 工具运行命令 \`sleep 20; echo done\`，命令结束后只回复：完成。我在你工作时追加的消息也要照做。」。和补充 2 一样用 `sleep 20`，注释沿用补充 2 的说明。
- 和补充 2 一样，`waitForItem` 等到 Bash 的 sleep 开始，`sleep(2000)` 后确认它是 `running`。
- 生成随机暗号，`appended = \`另外，回复里带上暗号 ${token}\``；`sendMessage` 的结果要是 `delivery: 'delivered'`（KI-76 之后排进队列就算受理）。
- `waitForTurnEnd(sessionId, tool.id)` 的结果是 `completed`。`itemsAfter(sessionId, tool.id - 1)` 里只有一条 `turn_end`。assistant 的文字里有暗号。
- 读 claude 的记录：`userInputs` 里 `appended` 恰好一条，并且 `midTurn: true`；`userTexts` 依次是 `[description, appended]`。
- `checkTranscripts(h.api, { agent: 'claude', claudeDirs: [DEFAULT_CLAUDE_DIR], title: '回合中追加' })` 的 `failures` 为 0，报告里有「回合中途收到的」。
- `note('补充 6', …)` 记下送达用时、回合内的条目和核对报告。

**文档与已知问题**（和代码同一个提交）

- `kb/docs/stack.md`「check-transcripts」的「消息与恢复」：
  - 加一句：Claude 回合中途收下的追加（记录里是 `queued_command` 附件，`commandMode: prompt`）也算收到的消息，同样逐字、按次数核对；Claude Code 自己的通知（`task-notification`）不算；同一条输入有两种记法只算一次；认不出的排队记录不通过。
  - 输出另列中途收到的消息。
- `kb/docs/claude-code-behavior.md`：
  - H2 末尾补一句「回合中途收下的追加不是 user 条目，见 H3」。
  - 新增 H3，写现象：附件的字段，`source_uuid` 等于输入 UUID，随后的 `remove absorbed_mid_turn`，同一种附件装 `task-notification`。依赖它做什么：e2e 从这里取中途收到的原文。依据：补充 6、`test/transcript-check-queued.test.ts`。版本：2.1.311。
  - 第 2 节表格第 3 行（`pnpm e2e`）的覆盖条目里加 H3；改 `updated`。
- `kb/docs/e2e-scenarios.md`：补充 3 之后加补充 6 一行；改 `updated`。
- `apps/e2e/AGENTS.md`：
  - 「运行」里默认运行的测试列表加 `test/transcript-check-queued.test.ts`；
  - 「代码」表中 `test/transcript-check*.test.ts` 那一行加上它，括号里说明「`-queued` 是 Claude 回合中途收下的追加」；
  - `src/transcript.ts` 一行补「回合中途收下的追加（`queued_command` 附件，`userInputs`）」。
- `kb/known-issues.md`：删掉 KI-82；「验收与技术验证」的计数从「处理 4 项」改成「处理 3 项」。
- 执行者写会话总结，在「已解决的已知问题」里记 KI-82。

### 实施步骤

- [x] 1. 写 `apps/e2e/test/transcript-check-queued.test.ts` 的全部用例，在包目录运行 `pnpm exec vitest run test/transcript-check-queued.test.ts`，确认针对新规则的用例是红的。
- [x] 2. 改 `apps/e2e/src/transcript.ts`：`userInputs`、`userTexts`、类型、注释。
- [x] 3. 改 `apps/e2e/src/transcript-check.ts`：`received` 的来源、中途收到的那一行。新测试转绿后，再跑 `test/transcript-check*.test.ts`，以及 `pnpm typecheck`。
- [x] 4. 加补充 6，运行 `pnpm e2e -t "补充 6"` 通过。
- [x] 5. 收尾：`apps/e2e` 的 `pnpm test` 跑一次（默认测试，含 tunnel、hosted，约 8 分钟）；`pnpm e2e` 全量跑一次（约 5 分钟，约 30 个 claude 回合）。读记录的函数是所有场景共用的，所以全量要跑。
- [x] 6. 改文档、删 KI-82、写会话总结，一次提交（`apps/e2e` 加 `kb/`，用 `git commit -- <paths>`）。

### 测试与验证

| PRD 验收 | 怎么验 |
|---|---|
| 1 中途追加、已送达，通过并另列 | `transcript-check-queued.test.ts`：报告里没有 FAIL，并且有「回合中途收到的」那一行 |
| 2 两次追加按次数 | 同上：两条附件对两条已送达，通过；一条附件对两条已送达，FAIL 并列出缺的原文 |
| 3 通知不算 | 同上：只有 `task-notification` 的记录，FAIL 缺失；「收到的用户消息」里没有通知原文 |
| 4 未送达却中途收下 | 同上：`delivery: 'failed'`，FAIL「未送达的消息，claude 确实没有收到」 |
| 5 两种记法只算一次 | 同上：user 条目和附件共用一个 UUID，对一条已送达，通过；`userInputs` 里只有一条 |
| 6 认不出的排队记录 | 同上：未知 `commandMode`、`prompt` 是数组、缺 `source_uuid` 各一个用例，都是「FAIL 无法核对」 |
| 7 原有核对不变 | `test/transcript-check*.test.ts` 全部通过 |
| 8 真实场景与全量 | `pnpm e2e -t "补充 6"`，然后 `pnpm e2e` 全量 |
| 9 文档与 KI | 提交里包含上面列出的文档改动和 KI-82 的删除 |

这次只改 e2e 的读取，不改 Server 的会话逻辑、Dispatcher 和协议，所以不需要按 `kb/docs/acceptance.md` 用 `pnpm stack` 走查。下一次有走查在回合中追加消息时，直接看 check-transcripts 的输出，作为顺带的确认。

### 执行中补齐的验证前提（2026-11-06）

收尾全量发现三个旧测试前提已失效；只在 `apps/e2e` 修正，不改产品行为或本任务 PRD：

- `test/hosted.test.ts` 的 W1 原先要求主机升级就刷新；离线外壳上线后的 `kb/docs/web/hosted.md` 明确要求静态站有新构建才刷新。用例改为检查「网页还没有新版本」、没有刷新且本机入口正常。旧断言连续三次失败，失败截图符合新规则。
- S2 原先读到初始 `session_started` 就断言权限模式；按 HTTP 文档该字段由后来的 system/init 补上。全量和单跑均复现 undefined，改为等待字段出现，再照旧断言 `plan` 和原生首条输入。
- `src/session-note.ts` 的独立预期落后于产物上传及新的验收规则，S18–S22 共五项逐字比较失败。按现行契约补齐产物上传、仅开发任务接力/自我验收、无 plan 时关联功能回归检查的原文，仍独立拼写，不导入 Server 实现。

默认全量和真实全量各运行一次；遵照测试成本规则，失败后只复跑相应部分，原始失败日志与复跑结果一起保留，不将原始全量称为零失败。W1 修正后 1 项通过；S2、S18–S22 修正后 6 项全部通过；全仓类型检查通过。实施步骤 5 按「全量一次 + 所有失败部分修复后复跑」完成。

### 风险与待定

- 补充 6 依赖两件事：模型照做（回复里带暗号），以及 Claude Code 在工具结果之后吸收追加。模型偶尔没照做时，先单独重跑这个用例（`kb/docs/claude-code-behavior.md` 第 2 节）。如果 Claude Code 改成另开一个回合处理追加，`midTurn` 的断言会失败，而这正是这个场景要发现的。那时按行为文档第 4 节处理，同时更新 H3。
- 回合中途发斜杠命令的记录形状没有实测过：附件的 `prompt` 是 `/compact` 原文时，按文字比较能通过；Claude Code 改用命令标签时，`commandOf` 也能还原。这次不验证。
- 回合中途带图片的追加：目前 Vibench 只在第一条消息带附件图片，不会出现这种情况。将来出现、`prompt` 不是字符串时，按规则报认不出，到时再补。
- 用户在终端里给同一个会话追加消息（带 `origin.kind: "human"`）也会被算作收到的用户消息。stack 和 e2e 里的会话只由 Vibench 驱动，没有这种情况。
