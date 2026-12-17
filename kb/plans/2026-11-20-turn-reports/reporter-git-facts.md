---
created: 2026-11-20
tags:
  - reporter
  - prompts
  - git
  - protocol
---

# Reporter 以 git 判断这一回合有没有开发

总 plan：[index.md](index.md)。这一期不依赖界面设计，可以先做。

## PRD

### 背景

Reporter 判断一个回合有没有开发，现在只靠这一回合最后 3 条回复和最后 40 次工具调用。回合很长时，前半段的改动它看不到。agent-session-manager#2 的回合 1 有 96 次工具调用，Reporter 只看到后 40 次（大多是验证），是靠最后一条回复里写着「已提交」才判对的。如果最后几条回复都在讲验证失败、没提提交的事，它就会判成没有开发，Issue 也会停在「回合结束」，而不是「开发完成，等你看」，自动验证也不会开。

Agent 改文件也不一定用编辑工具，很多时候是用命令行脚本改的，只看工具名认不出来。最可靠的依据是 git：这一回合有没有提交，工作目录里有没有改动。

这些事实不该让 Reporter 自己去查：查的结果每次都一样，可以在 Reporter 开始之前查好，直接写进它收到的说明里。它一开始就知道这一回合的时间范围和这期间的提交，不用多跑命令，也不会漏查。

### 目标

Reporter 一开始就拿到这一回合在 git 里留下的改动，判断有没有开发时以此为准。工具调用只看到回合末尾时，先读完这一回合的记录再判「没有开发」。

### 功能与交互

用户看不到新的界面，变化在 Reporter 收到的说明和它的判断上。

**1. Vibench 在 Reporter 开始之前查好这一回合的 git 改动**

- Reporter 开始之前，Vibench 在会话所在的设备上查这一回合的工作目录，结果写进 Reporter 收到的说明：
  - 这一回合从什么时候开始、到什么时候结束；
  - 这段时间里的提交：每个提交的时间、标题、改了哪些文件；
  - 现在工作目录里还没提交的改动（哪些文件）。
- 提交或文件很多时只列前面一部分，写明还有多少没列。
- 查不到时（目录不是 git 仓库、设备没有回应、超时），说明里写「查不到 git 改动」和原因。Reporter 照常回报，按工具调用和回复判断。查不到不会让回报失败，也不会让 Reporter 晚开始太久。
- Reporter 仍然可以自己用只读的 git 命令看细节，比如看某个提交具体改了什么。

**2. Reporter 怎么用这些改动判断开发**

- 这一回合的提交，或这一回合造成的未提交改动，涉及项目的代码或配置：开发不能判为「没有开发」，只能是「完成」或「没做完」。
- 这一回合只提交或改动了文档、调研报告、设计稿这类给人看的文件：仍然是「没有开发」，和现在的口径一样。
- 未提交的改动可能是之前的回合留下的；这段时间里的提交也可能是你自己在终端里提交的。Reporter 要对照这一回合的工具调用和回复，判断是不是这一回合做的，不能单凭 git 里有改动就判开发。
- 这一回合既没有提交也没有改动时，照现在的规则判。

**3. 工具调用被截断时，先读完这一回合**

- 这一回合的工具调用超过显示的条数时，说明里写明一共多少次、只显示了最后多少次，并给出读完这一回合的命令。
- 被截断的回合要判「没有开发」，Reporter 必须先读完这一回合的全部工具调用。只读这一回合，不读之前的回合：之前的回合仍然不算这一回合的工作。
- 没被截断的回合，不需要额外去读。

**4. 不变的部分**

- 判断口径不变：只判刚结束的回合，之前回合的开发不沿用，调研、设计、文档仍算没有开发。
- 验证、结论、证据、产物的规则不变。
- 合并、Code Review、验证会话不判开发，说明里没有 git 改动这一段。
- 用户在提示词页改过 Reporter 提示词的，沿用用户的版本。新加的那一段在用户的版本里也能用；截断说明不用改模板就能拿到。

### 不做的事

- 不在每个回合开始时记录 git 的位置。这次按时间范围查，不够准再考虑。
- 不把整份会话记录塞进说明里，被截断时仍由 Reporter 用命令读这一回合。
- 不改 Reporter 的权限。
- 不改回报的取值和界面。

### 验收标准

- [x] Reporter 收到的说明里列着这一回合的时间范围、这期间的提交（时间、标题、改动的文件）和未提交的改动。
- [x] 一个前半段改代码并提交、后半段 40 次以上验证调用、最后回复都在讲验证失败的回合：Reporter 回报「开发完成」或「没做完」，不是「没有开发」。
- [x] 一个只提交了文档的回合（如 agent-session-manager#2 的回合 2）：仍然是「没有开发」。
- [x] 一个只读文件、回答问题的回合：仍然是「没有开发」。
- [x] 工作目录不是 git 仓库时，说明里写着查不到 git 改动，Reporter 照常回报。
- [x] 工具调用超过显示条数的回合，说明里写着一共多少次、显示了多少次，以及读完这一回合的命令。
- [x] 默认提示词和提示词页的预览里都有新加的内容；改过 Reporter 提示词的用户，旧版本照常能用。

## Tech Design

### 现状

**Reporter 怎么启动、输入从哪来**

- `ReporterService.begin`（`apps/server/src/domain/reporter.ts:134`）先做几件异步的检查（设备在线、选模型、`fs.stat` 命令行文件），然后在事务里调 `reporterInput`（`apps/server/src/domain/prompt-inputs.ts:227`）拼说明，再发 `session.start`。事务开头会重新确认 `reportTurn` 没变、没有新输入。
- 回合的范围：`completedTurn`（`prompt-inputs.ts:247`）用 `turnBounds`（`apps/server/src/domain/queries.ts:217`）。
  - `end` 是最近一条 `turn_end`。
  - `after` 是它之前最近一条不带 `backgroundPending` 的 `turn_end`，没有时为 0。
  - 所以一次回报可能跨过几个后台任务还没结算的回合（`apps/server/test/background-wait.test.ts:190` 起）。
- 截断：回复取最后 `LOCATOR_REPLIES`（3）条，工具调用取最后 `LOCATOR_TOOLS`（40）次，SQL 里直接 `.limit()`，不知道总数。包里的 `reporterTools`（`packages/prompts/src/blocks/reporter.ts:25`）再切一次。说明里只写「(at most the last forty)」（`packages/prompts/src/defaults/reporter.ts:21`）。
- 时间：`session_items.createdAt` 是 Server 收到事件时的时钟（`apps/server/src/domain/sessions/service.ts:2466`），带毫秒。
  - 用户消息在 Server 发送时写入，会话的第一条消息在创建会话时写入（排队的会话会早于真正开始）。
  - `settled()` 会改 `turn_end` 的 `updatedAt`，所以回合结束时间要用 `createdAt`。

**Server 能怎么碰 git**

- Server 不碰用户的机器（根目录 AGENTS.md），git 只能经协议让 Dispatcher 查。
- 现有的命令：
  - `project.status`（`packages/protocol/src/commands.ts:72`）只给当前分支、HEAD、未提交文件数和某个分支的头，没有提交列表和文件。
  - `worktree.status` 只看 worktree 和目标分支的关系。
- Dispatcher 的实现在 `apps/dispatcher/src/commands/project.ts`（`projectStatus` 用 `gitQuery`、`statusEntries`）。
- `PROTOCOL_VERSION` 现在是 20（`packages/protocol/src/common.ts:24`）。版本不一致的 Dispatcher 会退出，dev 要手动 `process-compose process start dispatcher`。

**Reporter 的权限和读会话记录的命令**

- Reporter 的权限（`apps/dispatcher/src/agents/claude/sdk-driver.ts:41-46`、`:313-325`）：只读工具、只读的 git 命令（`status`、`log`、`diff`、`show` 等），以及用绝对路径调用的 vibench 命令行。不用改。
- 读一个回合的完整记录：`vibench session <n> --transcript --turns N- --tools`。
  - 服务端的 `turnsOf`（`apps/server/src/domain/agent-api.ts:146`）**按用户消息分回合**：每条发给 Agent 的消息开始一个回合，和 `session_reports.turn`（数 `turn_end`）、Web 回合卡的号都不同。
  - `--tools` 列出每一次调用，没有上限。
  - Reporter 现在不知道自己整理的是第几条会话：`vibench issue` 不列会话，`vibench sessions` 只标 `[main session]`。被整理的一定是这个 Issue 最新的做事会话，序号的算法同 `requesterOf`（`prompt-inputs.ts:202`）。

**用户保存的提示词**

- 原样保存，不会被默认值覆盖，也没有用迁移追加文字的先例（`kb/docs/agent-messages.md:113`）。
- 模板里没有的变量不输出。值由代码生成的变量（`{{reportUsage}}`、`{{recentTools}}`、`{{lastReplies}}`）在用户的模板里也会跟着更新。
- 2026-11-20 查过，live 和 dev 的库里都没有保存过的 `reporter` 提示词。

Reporter 的时限是 300 秒（`reporter.ts:33`）。

### 方案

`begin` 在 `fs.stat` 之后、事务之前，经新的协议命令 `project.changes` 让 Dispatcher 查这一回合时间范围里的提交和工作目录里未提交的改动，把结果传进 `reporterInput`。包把它渲染成新变量 `{{turnChanges}}`：时间范围、提交列表、未提交改动和判断规则。截断说明放进 `{{recentTools}}` 的开头。查失败不影响启动，说明里写查不到及原因。

关键决策：

- **由 Server 经 Dispatcher 查好，不让 Reporter 自己跑命令**（用户 2026-11-20 定）：结果是确定的事实，Reporter 一开始就看到，不会漏查，也省它的时间。
  - 否决「在提示词里写好命令让 Reporter 跑」：模型可能跳过命令；每次回报多两轮工具调用。
  - 代价是加一个协议命令、升 `PROTOCOL_VERSION`，所有设备的 Dispatcher 都要一起升级。
- **新命令只做观测**：Dispatcher 按给定的时间范围跑 `git log` 和 `git status`，原样回报，截到给定的条数。什么算开发、哪些提交属于这一回合，都由 Reporter 按说明判断，Dispatcher 不做判断（根目录 AGENTS.md「Dispatcher 不含业务逻辑」）。
- **按时间范围查，不按回合开始时的 HEAD 查**：
  - 否决「每个回合开始时记下 HEAD」：要在每次发消息的路径上多一次往返，或者另记状态，失败点更多。
  - 按时间查只在回报时多一次查询。不够准再改。
- **时间范围**：
  - 开始取范围内第一条记录的 `createdAt`，通常是用户消息，向下取整到秒。
  - 结束取 `end` 那条 `turn_end` 的 `createdAt`，向上取整到秒。
  - 否决「从上一条 `turn_end` 开始」：上一回合结束到你发下一条消息之间，你自己在终端里的提交会被算进来。
  - 两头都不放宽：放宽开头，会把上一回合末尾的提交算进来（你回得快时）。
- **只查当前分支（HEAD 的历史）**：Agent 在工作目录里提交到的就是它。
- **查询有自己的时限（10 秒）**：超时、设备不在线、不是 git 仓库都只写进说明，Reporter 照常启动。
- **规则写在 `{{turnChanges}}` 的值里**（由代码生成），不改 Development 那一段的措辞。这样以后改规则，用户保存的模板只要还有这个变量就会跟着变。
- **截断说明放进 `{{recentTools}}`**，不另开变量，用户保存过的模板也能拿到。命令写成字面值：会话序号和按用户消息数的回合号由 Server 代入，因为 Reporter 只能运行单条、不带变量和管道的命令。
- **只对做事会话**（`start`、`execute`、`manual`）查 git 和输出 `{{turnChanges}}`。Code Review、验证、合并会话不判开发，不查，变量值为空字符串。截断说明对所有会话都有。

### 数据变动

**协议**（`packages/protocol`，单独提交，说明原因）：新命令 `project.changes`，`PROTOCOL_VERSION` 升到 21。

```ts
export const projectChangesPayload = z.object({
  path: absolutePathSchema,
  since: timestampSchema,
  until: timestampSchema,
  /** 最多回多少个提交、每个提交和未提交改动各最多多少个文件 */
  maxCommits: z.number().int().positive(),
  maxFiles: z.number().int().positive(),
});
const changedFile = z.object({ status: z.string(), path: z.string() });
export const projectChangesResult = z.object({
  /** 新的在前 */
  commits: z.array(z.object({
    commit: z.string(),
    committedAt: timestampSchema,
    subject: z.string(),
    files: z.array(changedFile),
    moreFiles: z.number().int().nonnegative(),
  })),
  moreCommits: z.number().int().nonnegative(),
  uncommitted: z.array(changedFile),
  moreUncommitted: z.number().int().nonnegative(),
});
```

- 不是 git 仓库、路径不存在时，用现有的错误码（实现时对照 `project.validate` 的错误）。
- 按根目录 AGENTS.md「改协议先改示例消息」：先加 `fixtures/` 的示例消息和测试，再加 zod 定义，然后 `pnpm gen:schema`。

没有表结构变动，不改 HTTP，所以不加 `API_VERSION`。Reporter 的变量列表经提示词页的接口下发，多一个变量只是内容变化，实现时对照 `apps/server/src/http/api-contract.ts` 确认不触发指纹变化。

### 逻辑变动

**`apps/dispatcher`**

- `src/commands/project.ts` 加 `projectChanges`：
  1. 先 `projectValidate`。
  2. `git log --since=<since> --until=<until> --format=<提交、时间、标题> --name-status -n <maxCommits+1>`，多拿一个用来算 `moreCommits`。
  3. `git status --porcelain`（含未跟踪文件），截到 `maxFiles`。
  4. 用现有的 `gitQuery`、`statusEntries`。
- `src/dispatcher.ts`：登记命令。
- 测试：`apps/dispatcher/test/` 里用临时仓库造窗口内外的提交和未提交文件，核对筛选和截断。

**`apps/server`**

- `domain/reporter.ts` 的 `begin`：在 `fs.stat` 之后、事务之前：
  - 做事会话：用 `turnBounds` 和条目的 `createdAt` 算出时间范围，发 `project.changes`（`maxCommits` 30、`maxFiles` 40，写成常量），等最多 10 秒。之后照现有写法用 `current()` 判断要不要继续。
  - 结果或失败原因作为参数传给 `reporterInput`。失败的原因用 `errorText`，超时写「设备 10 秒内没有回应」。
- `domain/prompt-inputs.ts`：
  - `reporterInput` 多一个可选参数 `changes`（查到的结果、失败原因，或没查）。提示词页的预览不查设备，传「没查」。
  - `completedTurn` 在同一个范围里多算：
    - 工具调用的 `count()`。
    - 时间范围：可以和 `begin` 共用一个小函数。
    - 用户消息的序号，供 `--turns` 用：范围内有用户消息时，是第一条用户消息的序号（会话里 id 不大于它的用户消息条数）；没有时（后台任务结束后 Agent 自己接着做），取 `end` 之前最后一条用户消息的序号，和 `turnsOf` 的并入规则一致。
  - 会话序号：`sessionsOfIssue(...).findIndex(...) + 1`，同 `requesterOf`。
- `turnBounds` 不改。
- 测试里的假 Dispatcher：在 `apps/server/test/support/`（以及 `agent-messages/support.ts` 等自己回 `project.status` 的地方）给 `project.changes` 一个默认回答（空列表），个别测试再给具体数据。

**`packages/prompts`**

- `sessions/reporter.ts`：
  - `ReportedSession.turn` 加 `toolCount`、`window: { from, to }`、`transcript: { session, turn }`。
  - `ReporterInput` 加 `changes`。
  - `reporterValues` 加 `turnChanges`；`recentTools` 改为传总数和命令。
- `blocks/reporter.ts`：
  - `reporterTools(calls, more?: { total; command })`：`total > calls.length` 时，第一行写截断说明和命令；没截断时输出和现在一字不差。
  - 新函数 `turnChanges(window, changes)`，渲染这几块：
    - 时间范围；
    - 提交列表：每行提交短号、时间、标题，下面缩进列文件，多的写「and N more files」；
    - 未提交改动；
    - 查不到时的原因；
    - 判断规则（见 PRD 第 2 点）。
  - 英文写法和默认提示词一致，措辞按 `packages/prompts/AGENTS.md` 的流程定稿。
- `defaults/reporter.ts`：
  - Development 那一段后面加 `'{{turnChanges}}'`。
  - `REPORTER_VARIABLES` 加 `turnChanges`（说明：这一回合的时间范围和 git 改动，非做事会话为空）。
  - `REPORTER_SAMPLE` 给一个示例值：一个改代码的提交、一个改文档的提交、一个未提交文件。`catalog.test.ts` 要求每个变量都有示例。

**`apps/web`**

- `src/storybook/fake-server/prompts.ts:298-338`：假 Server 自己拼 Reporter 的输入，补上同样的字段（`changes` 用示例数据）。

**文档**

- `kb/docs/dispatcher-protocol.md`：新命令。
- `kb/docs/agent-messages.md`：
  - `:80` Reporter 说明包含什么。
  - `:84` 回合范围：顺手对齐 `server-api.md` 的跨回合说法。
  - 加上 git 改动和截断说明。
- `kb/docs/server-api.md`：
  - Reporter 启动的步骤（查 git、失败不影响）。
  - `:2327` 截断上限那一句。
  - `:2387-2397` 变量表：加 `turnChanges`，改 `recentTools` 的说明。
- `kb/docs/web/prompts.md:42`：Reporter 预览的内容。
- `packages/prompts/AGENTS.md:24`：提到 `LOCATOR_TOOLS` 的地方。
- `kb/docs/deployment.md` 或 `kb/docs/multi-device.md`：如果它们写着各设备 Dispatcher 要同版本才能连，这一版升级时要连带子设备一起升。

### 实施步骤

- [x] **协议**：先加示例消息和测试，再加 zod 定义，`pnpm gen:schema`，升 `PROTOCOL_VERSION`。单独提交。
- [x] **Dispatcher**：写测试（临时仓库），实现 `projectChanges`，登记命令。
- [x] **prompts 包**：写测试（`packages/prompts/test/reporter-prompt.test.ts`）：
  - 截断说明只在 `toolCount > 40` 时出现，带字面的命令。
  - `{{turnChanges}}` 只在做事会话里出现，时间不带毫秒。
  - 提交、文件、未提交改动和「还有 N 个」照规则渲染；查不到时写原因。
  - 没截断时 `recentTools` 与现在一致。

  然后实现，跑 `packages/prompts` 的测试和 `catalog.test.ts`。
- [x] **Server**：写测试（先失败）：
  - 一个回合 96 次工具调用：`toolCount` 为 96，`tools` 仍是最后 40 次。
  - 跨过 `backgroundPending` 的回合，时间范围从范围内第一条记录开始。
  - 没有新用户消息的回合，`transcript.turn` 和 `agentTranscript` 的分法一致。
  - 第二条会话的 `transcript.session` 为 2。
  - 假 Dispatcher 回了提交时，Reporter 的第一条消息里有它们；`project.changes` 报错或超时，Reporter 照常启动，说明里写原因。
  - 验证会话的 Reporter 不发 `project.changes`。

  然后实现 `begin`、`completedTurn`、`reporterInput`。更新 `toEqual` 了整个 `turn` 的测试：`apps/server/test/reporter-summary.test.ts:70`、`background-wait.test.ts:200`，以及构造 `turn` 的 `reporter-plan-flow.test.ts:41` 等。
- [x] **快照**：`apps/server/test/agent-messages/`。`normalize`（`support.ts:24`）现在不遮时间，测试时钟是真实时间，所以先让时间可以固定（遮掉时间范围和提交时间，或用固定时钟），再 `pnpm test test/agent-messages -u`，逐个看 diff。
- [x] **假 Server**：补字段，看一眼提示词页的 Reporter 预览。
- [x] **文档**（见上）。
- [x] **收尾**：已执行根目录 `pnpm test --changed`、`pnpm typecheck`。dev 当时没有运行，协议握手在隔离 stack 验证。

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 说明里列着时间范围、提交、未提交改动 | Server 测试（假 Dispatcher）和快照；实机看 Reporter 会话的第一条消息 |
| 长回合前半段提交了代码，Reporter 不报 `none` | 实机：`pnpm stack`（`kb/docs/stack.md`）里建一个 git 仓库的 Issue，让 Agent 先改一个代码文件并提交，再逐个读 45 个以上的文件做「检查」，最后只汇报检查失败。看 Reporter 的第一条消息里有那次提交，回报 `development=done`。按 `subjectSessionId` 找 source=report 的会话 |
| 只提交文档的回合仍是 `none` | 同一个 Issue 再发一条「把检查结果写进 docs/check.md 并提交」，回报 `none` |
| 只读文件、回答问题的回合仍是 `none` | 再发一个问题，让 Agent 读一个文件后回答，回报 `none`（不调用工具的回合不跑 Reporter） |
| 不是 git 仓库时照常回报 | Server 测试；实机在 stack 里用不是 git 仓库的目录（`kb/docs/verification-steps.md` 第 2 步的那种）走一回合 |
| 截断说明写着总数和命令 | prompts 包的测试和快照；上面那个长回合的 Reporter 第一条消息 |
| 预览和自定义模板 | 提示词页预览里有 `{{turnChanges}}` 的示例值；`apps/server/test/agent-messages/custom.test.ts` 的自定义模板（用了 `{{recentTools}}`）在截断时带说明 |

按根目录 AGENTS.md，改了 Server 发给 Agent 的文字、Dispatcher 和协议，都要对着真实的 claude 走查：上面的 `pnpm stack` 场景，加上 `kb/docs/verification-steps.md` 第 6 步「回合结束」（Reporter 正常回报）。提交带 `Verified: unit, walkthrough`。

2026-11-20 验收 `3f69fc3c`（协议 v21）。隔离 stack 的真实 Claude 走查通过，长回合共有 50 次工具调用，Reporter 用收到的命令读完全部调用后回报 `development=done`。同一会话的文档和只读回合均为 `none`，非 git 目录能正常回报。dev 未启动，协议握手及提示词页预览在隔离 stack 检查。证据在 `tmp/2026-11-20-turn-reports/summaries/turnreports-git-check.md`。

一期根检查记录了范围外的 Herdr bridge 测试失败和 FakeServer 使用旧 `HeldVersion.state` 的类型错误。受本期影响的 Reporter、Dispatcher 和 prompts 用例有对应通过证据。

### 风险与待定

- **所有设备一起升级**：协议版本变了，live 的 Dispatcher 和子设备（node）都要随发布升级，版本不一致的连不上。发布时按 `kb/docs/deployment.md`、`kb/docs/multi-device.md` 处理，发布本身先问用户。
- **时钟偏差**：时间范围用的是 Server 的时钟，提交时间是设备的时钟。子设备时钟偏差大时，窗口边上的提交可能被漏掉或多算。所以规则里写明 git 是证据，要对照工具调用。
- **你自己在回合进行中的提交**：主分支 Issue 上，你在 Agent 工作时在终端里提交，也会出现在列表里。规则要求对照这一回合的工具调用。
- **改写历史**：Agent 在这一回合 amend 或 rebase 了之前回合的提交，提交时间会落进窗口，看起来像新提交。Reporter 要对照工具调用判断。
- **查询拖慢 Reporter**：最多多等 10 秒。大仓库的 `git status` 慢时会撞到时限，说明里写超时，照常回报。
- **截断时 Reporter 不照做**：模型可能不读完记录就报 `none`。实机走查时看它的会话记录；不照做的话，把要求挪到说明更靠前的位置。
