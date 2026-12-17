---
created: 2026-12-16
tags:
  - coordinator
  - router
  - prompts
---

# 换会话简报和 read_status 改用精简写法

## PRD

### 背景

Router 换会话时，新会话靠一份简报接上之前的工作。现在的简报有三个问题：

- 配置以原始 JSON 出现，Guidelines 埋在里面，还重复了几遍。
- 已完成的 Task 全部列出，占掉很多篇幅。
- Thread 的每条记录都带编号前缀、类型、来源和标签，工具调用很多，真正有用的话被挤掉。

`read_status`、`open_worker` 的说明和另外几处工具输出用的是同样的 JSON 或同样的记录写法，一起改。

### 目标

装同样一段 Thread 少用约四分之一的 token，省下的位置留给用户和 Worker 的原话。Router 一眼能看到 Guidelines、可用的 role 和当前状态。

### 功能与交互

**1. 简报的结构**，从上到下：

1. 第一段说明，不变。
2. `Guidelines`：单独一节，只出现这一次。没有就不写这节。
3. `Preference`：用的是哪个配置文件，以及 Worker role 的名字和说明。有只对这个 Coordinator 生效的改动时，加一行列出改了哪些。
4. `Status of this Coordinator`：`Title`、`Goal`、`Summary`、`Next` 各一行。
5. 最近的 Decision、Task、Worker、Flag、Question、Artifact、提醒。
6. Thread。

简报不再列设备上的 Agent 和模型。

```
## Guidelines
only create verify worker when no evidence is provided by the develop worker…

## Preference
Config file: /Users/alice/.agents/coordinator.yaml (global)
Worker roles:
- plan: discuss and write tech plan.
- develop: general code writing worker.

## Status of this Coordinator
Title: Coordinator 机制优化
Goal: …
```

**2. Task**：未完成的全部列出，已完成和已放弃的合计只列最近 20 个，末尾写明 `The latest 20 of 48 finished Tasks. list tasks shows all.`。不到 20 个时不写这句。

**3. Thread 的写法**：

```
1155 @artifact-wording-exec: T37 已合入本地 master，提交 `8b19f078`。
1158 archive_worker({"name":"artifact-wording-exec"})
1171 USER: 要怎样尽快解决当前一些worker卡住的问题？
1305 SYSTEM: The user reactivated Worker router-rotation-plan.
1359 ROUTER: Q104 收到，按建议改。
1438 USER to @router-rotation-plan:
  多行的话从下一行开始，
  每行缩进两格。
1440 USER:
  开头第一行
  开头第二行
  [… 705 chars omitted …]
  结尾的一段。
```

- 去掉 `E:` 前缀和 `from`。Worker 写 `@名字`，用户写 `USER`，系统写 `SYSTEM`，Router 的回复写 `ROUTER`。只有 Router 的工具调用不写名字。
- 工具调用写成 `tool(参数)`。返回了参数里没有的编号时接 `→ T12`，被拒绝的接 `rejected`。
- 不列这几种调用：`set_task_status`（Task 的现状在上面已经有了）、`read`、`read_status`、`list`、`initial_instructions`（只是查看）。`write_status` 照列。
- Worker 的回复只留正文，不带末尾的附加信息（Session、Turn、Assigned Tasks、Context usage、Directory、Git 等）。只有这几种情况在正文后各留一行：没有正常结束、有错误、碰到额度限制、有文档没提交成 Artifact。
- 多行的内容缩进两格，代替原来的随机标签。这样正文里写什么都不会被当成另一条记录。
- 用户的话和 Router 的回复太长时折叠：留开头两行和结尾一段，结尾留得多些，中间写省略了多少字。规则和界面上的长消息相同，阈值单独设，比界面小：

  | | 界面 | 简报 |
  |---|---|---|
  | 超过多少才折叠 | 2048 字节或 40 行 | 1000 字节（约 330 个汉字）或 20 行 |
  | 开头 | 两行，最多 240 字节 | 两行，最多 200 字节 |
  | 结尾 | 最多 900 字节、15 行 | 最多 600 字节、10 行 |

- 用户回答 Question 时，只折叠用户自己打的字，题目和选中的选项都留着。
- 简报太长、要再压成一行时，这一行以 ` …` 结尾。压成一行和折叠过的记录，Router 都可以用 `read` 看全文。
- 连续的内置工具调用合成一行：`3–9 Read ×4, Bash ×3`。

**4. `read_status`**：第 1 点的 Guidelines、Preference、Title 和第 2 点的 Task 同样改。可用模型保留，改成紧凑的列表：

```
## Available models
- claude: claude-opus-5-5 (low, medium, high, xhigh, max), claude-haiku-5-5
- codex: unknown
```

**5. `open_worker` 的 role 说明**：JSON 改成同一种列表，多带模型和行为限制：

```
- review: review code if a worker's result is not very convincing.
  Models: neon/high (unknown_model), astra/high, opus/high. Independent check.
```

**6. 其他同类输出**一起改，同样的内容只有一种写法：

- `set_preference` 的结果、配置重新加载的通知：整段 JSON 改成配置文件、Guidelines 和带模型的 role 列表。
- `initial_instructions`、“没有可用模型”的拒绝提示：模型改成第 4 点的列表。
- `list entries`、`read_status` 的最近记录：改成第 3 点的单行写法，开头写一句怎么读（`ROUTER` 和没有名字的调用都是它自己的，工具里写 `E:12`）。这两处列出所有调用，不省略。

### 不做的事

- 不改压缩的先后顺序，也不改换会话的阈值（T47、T49 已定）。简报上限仍是 4 万字符。
- 不改 Worker 回复的长度上限（仍是 6000 字符，`advisor` 的不限）。
- 不改界面上长消息的样子和阈值。
- 用户的新消息仍然全文发给 Router，只有换会话简报里的旧消息才折叠。
- 不改普通 batch 的格式，`read` 读单条记录的格式也不变，两处的 Worker 回复仍带附加信息。例外有两处：配置重新加载的通知按第 6 点改；截断说明里的 `characters` 也写成 `chars`。
- 不改其他 Worker 的简报。`advisor` 的简报和 `read_status` 里，只有 Title 和 Task 两处跟着变。
- 不做左侧栏的“开发调试”页面。
- 不改界面，也不改 Thread 里存的数据。

### 验收标准

- 简报里 Guidelines 只出现一次，Preference 一节没有 JSON，也没有可用模型。
- 有 48 个已完成 Task 时只列最近 20 个并写明总数，未完成的一个不少。
- Thread 里每条记录符合第 3 点的写法，没有 `E:` 行首、`from`、标签，也没有上面说的五种调用；`write_status` 还在。
- 正常结束的 Worker 回复只有正文，没正常结束的能看出原因。
- Router 的回复以 `ROUTER:` 开头。
- 用户的话和 Router 的回复没超过阈值时，去掉缩进后和原文一字不差；超过时有开头、省略字数和结尾，留下的部分都是原文。无论写了什么，都不会看起来像另一条记录。
- 界面上长消息的折叠结果和改之前完全相同。
- `read_status`、`open_worker`、`set_preference` 和重新加载通知的 role 列表与简报写法一致，只多出模型和限制；这些地方和 `initial_instructions`、拒绝提示里都没有 role 或模型的 JSON。
- `list entries` 能看到 `set_task_status` 等全部调用。
- 用 A52 的四个 Coordinator 重新生成一次，给出新旧 token 对比。

## Tech Design

### 方案

文字都由 `packages/prompts` 的纯函数拼出，`packages/coordinator` 只取值。同一种内容只有一个函数：

| 内容 | 函数 | 使用处 |
|---|---|---|
| role 列表 | `roleList` | 简报、`read_status`、`open_worker` 的 role 说明、`set_preference` 的结果、`preference_changed` 通知 |
| 可用模型列表 | `modelList` | `read_status`、`initial_instructions`、`role_models_unavailable` 拒绝 |
| 一条 Thread 记录 | `threadEntry` | 简报、`list entries`、`read_status` 的最近记录 |
| 长消息折叠 | `foldText` | 简报、界面上的长消息，各传自己的阈值 |

关键决定：

- **缩进代替标签**。标签要先扫描正文再选一个不冲突的名字，每条还要写一遍头尾。缩进更短，也挡得住冒充。
- **工具仍然只认 `E:12`**。简报的 Thread 标题里写明 `In tools write entry 12 as E:12.`。备选是让工具也认裸数字，但 `12` 和 Issue、Task 的编号容易混，写进 Decision 的引用也要多一道转换。
- **预算仍是 4 万字符**。省出的位置会装进更多原文，所以长 Thread 的简报总量会略增：“Coordinator 机制优化”从本地 master 的 25.0K 变成 27.8K token，换来完整保留的用户消息从 25 条到 90 条，另有 5 条折叠。用户知道这一点，决定不调。
- **附加信息只在简报里去掉**。简报里的回复都是上一个会话处理过的，batch 和 `read` 里的还要用。
- **`write_status` 照列**（用户定）。
- **折叠沿用界面的规则**（用户定）。规则现在在 Web 里，搬到 `packages/prompts`：Web 和 Coordinator 包本来就都引用它，不用改包之间的引用限制。阈值按字节算，和界面一致。简报的数值由试验选出：在线上现有的消息里，折叠一条至少省 93 个字，用户的话约一成、Router 的回复约两成会折叠。
- 按以上写法，装同样的内容少用 24%–36% token。

### 数据变动

无。不改表，不迁移。

### 接口变动

`@vibench/prompts`：

```ts
roleList(roles: RoleLine[], options?: { models?: boolean }): string   // models: 带模型和行为限制
modelList(catalog: Record<string, false | Record<string, readonly string[]> | undefined>): string
threadEntry(entry: ThreadEntry): string        // 一条记录，多行的正文缩进
preferenceText(preference: PreferenceView, options?: { models?: boolean }): string   // 配置文件、改动项、roleList
finishedTasksNote(shown: number, total: number): string

interface FoldLimits { maxBytes; maxLines; headBytes; tailBytes; tailLines }   // 都是 number，开头固定两行
foldText(text: string, limits: FoldLimits, keepWhole?: (text: string) => { start: number; end: number }[]):
  { head: string; tail: string; midLine: boolean; omitted: number } | null     // null：不用折叠
foldHead(text: string, headBytes: number, keepWhole?): string                  // 界面只读到开头时也用
```

- `RouterStatusInput` 的 `title` 改为一行字段。新增 `guidelines` 和 `preference`（配置文件、改动项、role），放在 Status 前面。
- `openRoleHelp`、`initialInstructions`、`preferenceResult` 的签名不变，内部改用上面的函数。
- `routerEntryLine`、`routerCallText` 由 `threadEntry` 取代。`routerEntryLine` 在 Worker 简报里没有使用，`briefLine` 只留 Worker 用的那种。
- 删除 `briefBlock`、`briefTag` 在 Router 简报里的使用，Worker 简报照旧。
- Web 的 `foldMessage`、`messageHead` 签名和结果不变，内部改用 `foldText`、`foldHead`。附件怎么找、哪些文件要列出仍由 Web 处理，经 `keepWhole` 告诉折叠函数哪些范围不能切开。
- HTTP 接口和协议不变，不用加 `API_VERSION`。

### 风险与待定

没有待定项。风险：

- `open_worker` 的说明在会话开始时定下，之后改了配置，说明可能是旧的，所以它现在写着“以 `read_status` 为准”。`read_status`、`set_preference` 的结果和重新加载通知的 role 列表因此也带模型和限制，只有简报不带。
- Router 可能把简报里的 `12` 直接填进工具。参数会被拒绝，代价是多一次调用。实机验证时留意。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 实现细节调整

- `threadEntry` 和读法放在 `thread.ts`，供 `tools.ts`、`brief.ts`、`status.ts` 共用，避免循环引用。`RouterStatusInput.preference` 自带 Guidelines，免传两份。
- `context.ts` 里的 `BRIEF_FOLD` 独立于主机可调的 `limits`，避免给主机新增配置项。`foldText` 同时返回开头是否截短，供 Web 加省略号。Web 的阈值判断仍用原消息，另传去掉末尾附件清单的文字计算切口，保留原来的附件显示。简报的省略字数只计原文。
- T63 起每节以 `## 名称` 开头，不再用 `名称:`，分界更清楚（用户定）。`read_status`、`set_preference` 的结果和重新加载通知共用这些节，一起改。Worker 简报里也有 Status，所以它的各节同样改。
- A52 四个样本的对比见 A72。相同历史下估算少用 24.4%–35.8% 的 token。

### 现状

- `packages/coordinator/src/composer/brief.ts` 的 `routerBrief` 取数据、分组、定压缩步骤，`fit` 按步骤缩到预算内。`workerBrief` 共用 `fit`、`briefBlock`、`briefLine`。
- `packages/coordinator/src/board.ts` 的 `boardStatus` 生成 Status，`read_status`、Router 简报和 `advisor` 简报都用它。`listBoard` 的 `forStatus` 已经区分了 Status 和 `list`（Artifact 5 个和 20 个）。
- `packages/prompts/src/coordinator/status.ts` 的 `deviceSections` 把 preference、defaults 和模型目录写成 JSON，后面又接一遍 Guidelines。没有 preference 的旧 Coordinator 走 `Role defaults`。
- `packages/prompts/src/coordinator/preference.ts` 的 `openRoleHelp` 把 role 写成 JSON。系统提示词里的 Guidelines 由同文件的 `preferenceGuidance` 写，不动。
- 记录的正文来自 `composer/batch.ts` 的 `entryBody`，单行来自 `entryLine`。Worker 回复末尾的附加信息由 `packages/prompts/src/coordinator/worker.ts` 的 `workerTurnText` 拼上，batch、`read` 和简报共用。
- 界面的折叠在 `apps/web/src/lib/coordinator-message.ts`，`SentMessage.tsx` 使用。阈值是文件里的常量，`foldMessage` 同时处理附件。它会避开半个字符、附件引用和残缺的代码块。
- `preference_changed` 在 `entryText` 里没有单独处理，直接输出整段 JSON。

### 逻辑变动

`packages/prompts/src/coordinator/`

- `preference.ts`：加 `roleList`、`modelList`、`preferenceText`，`openRoleHelp`、`preferenceResult`、`initialInstructions` 改用它们。`preferenceResult` 保留改了哪些、丢弃了哪些和怎么用的说明。role 的 `instructions` 是发给 Worker 的，Router 的列表里不写。没有 effort 的模型不写括号，目录里是 `false` 的写 `unavailable`，缺的写 `unknown`。
- `refusals.ts`：`role_models_unavailable` 的模型目录改用 `modelList`。
- `tools.ts`：`composeRouterList` 的 entries 用 `threadEntry`，开头加一句读法。`More before these` 一行里的编号仍写 `E:12`。
- `worker.ts`：`workerTurnText` 加一个只留例外的写法，供简报用：`Outcome`（不是 `completed` 时）、`Error`、额度限制几行、`Documents without an Artifact`。
- `status.ts`：`composeRouterStatus` 按新顺序输出，Title 成为字段。`deviceSections` 只剩模型列表和旧 Coordinator 的 `Role defaults`。
- `board.ts`：Task 列表接受已完成总数，超出时加说明。
- `brief.ts`：加 `threadEntry`，改 `routerBriefHistoryTitle`（去掉标签参数，写明 `ROUTER` 是谁、缩进、折叠、` …`、`E:12` 和不列哪些调用）和 `briefBuiltinLine`。

- 新文件 `src/fold.ts`：从 Web 搬来 `foldText`、`foldHead`，阈值改成参数，多算一个省略字数。从 `src/index.ts` 导出。中间那句用现有的 `omittedNote`，它的 `characters` 改成 `chars`（用户定）。batch 和 `read` 里截断长内容也用这个函数，跟着一起变。库里已有的 batch 是存好的原文，不改；代码里没有按这句话查找的地方。

`apps/web/src/lib/coordinator-message.ts`：只留界面的阈值和附件处理，调用 `foldText`。

`packages/coordinator/src/`

- `board.ts`：`forStatus` 时未完成的 Task 全留，已完成的按 `statusSince` 从新到旧取 20 个，同时间按编号。`list tasks` 不变。`boardStatus` 加一个选项，简报用它去掉模型，role 列表不带模型。
- `composer/batch.ts`：`entryLine` 给出 `threadEntry` 要的字段。`entryText` 给 `preference_changed` 写出重新加载后的配置和丢弃了哪些，旧记录的内容是同样的结构，照样能读。
- `composer/brief.ts`：`routerBrief` 过滤那五种调用，内置工具不受影响。Worker 回复用只留例外的写法。用户的话和 Router 的回复先经 `foldText`，Router 的回复不再走 6000 字符的截断；回答按每段用户打的字分别折叠。阈值放在 `context.ts` 的 `limits` 里，附件路径作为不能切开的范围传入。每条用 `threadEntry` 生成全文和缩短两种形式，两者相同时只留一种。压缩步骤不变。`preference_changed` 在简报里只写一句，当前配置已在上面。`suffix` 不再需要，从 `routerBrief` 的参数里去掉并改调用方。

试验实现可以参考：`tmp/2026-12-16-router-rotation/` 里的 `brief-structure.ts`、`brief-thread.ts`、`brief-new-structure.ts`、`fold.ts`。`fold-check.ts` 用界面的阈值核对过：4,334 条文字（1,334 条真实消息，3,000 条随机）的结果和 `foldMessage` 全部相同。它们按文字重排现有 Status，正式实现直接从数据生成，不要照搬这一点。

### 实施步骤

整件事由一个 Task 完成，各步改的是同一批文件，不适合并行。

- [x] 先写测试：`roleList`、`modelList`、`threadEntry`，以及 Task 的 20 个上限。
- [x] 把折叠搬进 `packages/prompts`，Web 改用它，现有测试不改就通过。单独一个提交。
- [x] 实现 role 和模型列表，接入 `open_worker`、`read_status`、`set_preference`、重新加载通知、`initial_instructions` 和拒绝提示。
- [x] 改 Status 的结构和 Task 列表。
- [x] 改 Router 简报的 Thread，`list entries` 和 `read_status` 的最近记录用同一个函数。
- [x] 重录快照并逐份读一遍差异。
- [x] 用正式代码重跑 A52 的四个 Coordinator，提交对比报告。
- [x] 更新 `kb/docs/agent-messages.md` 的简报、`read_status`、`list`、重新加载通知、工具说明和工具返回几行，`kb/docs/glossary.md` 的 entry ID 一行，`kb/docs/agent-messages.md`「用户的话原样」加上简报折叠旧消息这个例外，`packages/coordinator/AGENTS.md`、`packages/prompts/AGENTS.md` 里提到简报写法的地方。

### 测试与验证

- **property test**（固定种子，`packages/prompts/test/`）：任意正文经 `threadEntry` 后，除第一行外都有缩进，去掉缩进等于原文，包括空行、`1171 USER:` 这样的行和各种换行符。注意原文首尾的空白也要保住，试验实现裁掉了末尾空白。
- **折叠**：`apps/web/test/coordinator-message.test.ts` 原样通过，这是界面没变的依据。`packages/prompts` 加 property test：两种阈值下，开头和结尾都是原文里的片段，不重叠，不超过上限，省略字数等于少掉的字数。简报另测刚好到阈值和超出一字节、附件路径跨在切口上、一组回答里有一条很长。
- **例子**：Worker、用户、用户对 Worker、系统、Router 五种来源；调用有返回编号、编号已在参数里、被拒绝；内置工具合并；没有 preference 的旧 Coordinator；五种调用在简报里不列、在 `list entries` 里照列，`write_status` 两处都在；Worker 回复正常结束、被打断、出错、碰到额度、有没提交的文档。
- **预算**：`brief-fit.property.test.ts` 和 `brief.test.ts` 继续通过，计数和实际长度一致。
- **快照**：`brief-router`、`brief-advisor`、`retry-new-session`、`tool-replies`、`reminder-tools`、`worker-board`、`router-tools`、`rejections`，以及覆盖 `set_preference` 的测试。`batch` 和 `retry-same-session` 只有 `characters` 变成 `chars` 这一处，`work-projections.test.ts`、`work-reads.test.ts` 里写死的这个词一起改。`unsubmitted` 应当没有变化。`brief-worker` 应当没有变化。
- **收尾**：根目录跑 `pnpm test --changed` 和 `pnpm typecheck`。
- **实机**：按 `kb/docs/verification-steps.md` 里 Router 换会话那一步，用 `pnpm stack` 和 Sonnet 走一次。看新会话能接上工作，并能用 `read` 的 `E:` 编号读到简报里缩短的一条。
- **对比报告**：用 `tmp/2026-12-16-router-rotation/` 的 `compare.ts` 和 `compare.py`，把其中的试验实现换成正式代码，和试验结果（同样内容少 24%–36%）对照。
