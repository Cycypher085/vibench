---
created: 2026-12-23
tags:
  - issue
  - models
  - agents
---

# Issue 的默认模型跟随最新版本

**状态**：已实施，合入本地 master，还没发布（#155，方案 T115，实施 T120）。和方案不同的地方写在「实施步骤」下面。用户在 Q6 定了这件事和 Coordinator 的别名跟随分开做，前一份方案是 `kb/plans/2026-12-22-model-refresh/index.md`（已上线）。

## PRD

### 背景

Coordinator 的配置里写 `opus`，Vibench 一知道 Opus 5.6 就用 5.6。Issue 这一侧不是：默认值写死成带版本号的名字，要等 Vibench 发新版本才换。

| 默认值 | 现在 | 写在哪 |
|---|---|---|
| 执行 plan，以及跟它相同的 Code Review、验证、合并、rebase | `claude-opus-5-5` · xhigh | Server `issue-sessions/follow-ups.ts` 的 `BUILT_IN_EXECUTION`；Web `lib/follow-ups.ts` 同名常量；提示词页 `FollowUpAgentSettings.tsx` 的说明文字 |
| Reporter（整理回报、改写工作报告的公开标题） | `claude-sonnet-5-5` | Server `domain/prompts.ts` 的 `REPORTER_DEFAULT` |
| 新建 Issue 的初始会话 | `claude-opus-5-5` · xhigh | Web `lib/agent-picker.ts` 的 `NEW_ISSUE_MODEL`；Server `http/schemas.ts` 的 `createIssueBody`（接口没带 model 时）、`issue-sessions/runs.ts` 的 `defaultRun`（没有执行配置的 Issue）、`cli/dev-to-live.ts` |

只换掉这几个常量还不够。新建 Issue 时先用「上次新建 Issue 的选择」，再用最近用过的 preset，最后才是默认值；而上次的选择存的是带版本号的名字。所以只要建过一次 Issue，默认值怎么变都轮不到。2026-12-23 只读查了 live，账号记着带版本号的上次选择；执行和 Reporter 没有自己设过，用的正是写死的 5.5。

### 目标

没有自己选过模型的地方，总用 Vibench 知道的最新 Opus（Reporter 是最新 Sonnet），不用等发版；用户也能在新建 Issue 时明确选「跟随最新的 Opus」，并被记住。

### 功能与交互

1. **内置默认不带版本号**。执行、Reporter、新建 Issue 的默认值改成 `opus`、`sonnet`，每次开会话时按那台设备的模型目录换成版本最高的那个。规则和 Coordinator 的别名相同：Vibench 知道了新目录就用新的，不另外检查。
2. **新建 Issue 的「模型配置」多一张卡片**，排在第一：「跟随 / 最新的 Opus」，选中时下面一行写「当前：Claude 订阅 · Opus 5.6 · xhigh」。用的是选择组件现有的「跟随」卡片，样式不变，见 `after.png`（现在的样子见 `before.png`）。
   - 选了它，草稿和「上次的选择」存的都是 `opus`，不是当时的版本。草稿放几周再启动，用启动时最新的；下次新建 Issue 仍然选中它。
   - 打开表单时选中哪一张，顺序不变：上次的选择 → 最近用过的 preset → 默认值。没有上次选择也没有 preset 的新账号，选中的就是「跟随」。
   - 设备没登录或没装 Claude 时照旧用提示词页执行的默认。
3. **提示词页**：
   - 执行的默认 Agent：第一张卡片「跟随 / 内置默认」改写成「跟随 / 最新的 Opus」。说明里的「内置默认：Claude Code · claude-opus-5-5 · xhigh」改成「没有另选时跟随最新的 Opus，effort 用 xhigh」。
   - Reporter 的模型：加同样的第一张卡片「跟随 / 最新的 Sonnet」。现在存过一次就再也回不到默认。
   - 列表页上，「内置默认」写成「最新的 Opus」，Reporter 写成「模型：最新的 Sonnet」。
4. **自己选过的具体版本不变**：preset、提示词页存的选择、Issue 上单独选的、上次新建 Issue 选的、已经存下的草稿。和 Coordinator 配置里写了完整名字的一样，写了版本就是要这个版本。
5. **已经开出的会话不变**：重试和恢复沿用会话自己的快照。
6. **新的 Opus 没有 xhigh 时取它最高的一档**，和现在内置默认的规则一样。用户自己选的 effort 仍然严格检查，不替用户改。
7. **读到设备的模型目录之前**，写「最新的 Opus」，不写版本号。

### 不做的事

- 不给 Codex、Antigravity 做「跟随最新」的卡片，也不能在细选里选任意不带版本号的名字。默认值只用到 Opus 和 Sonnet。
- 不改已有的草稿、preset、上次的选择和提示词页设置，没有数据迁移。live 上现存一批写着 Opus 5.5 的草稿，分不出是用户选的还是默认带上的，启动时仍用 5.5，除非在草稿里改选。用户想一起换的话，另写一次性的改写，改之前备份并列给用户看。
- 默认模型换了版本不另外提示。会话头部本来就写着用的是哪个模型。
- 不改验证 API Key 用的 `claude-haiku-5-5`（`domain/anthropic-http.ts`）：它只用来试一次 Key，不是谁的默认模型。

### 验收标准

- 设备目录里有 Opus 5.5 和 5.6 时，没有另选过模型的 Issue 执行 plan，会话的模型是 5.6 · xhigh；Reporter 用 Sonnet 5.6。
- 同一个 Server 不重启，目录里多出 Opus 5.7 之后，再执行一次就是 5.7。
- 新建 Issue 选「跟随」存成草稿，目录更新后再启动，用新的版本；下次打开新建表单，选中的仍是「跟随」。
- 选了 Opus 5.5 的 Issue、preset、提示词页设置，目录更新前后都是 5.5。
- 重试、恢复一条 5.5 的会话，仍是 5.5。
- Reporter 选过别的模型以后，能选回「跟随 / 最新的 Sonnet」。

## Tech Design

### 方案

**默认值和「跟随」这个选择都存成不带版本号的名字，只在开会话时换成具体模型。** 模型字段本来就是文本，不用改表。Issue 开的所有会话都先经过 Server 的 `resolveSelection`，换名字只加在这一处，会话里存的仍是具体模型。

| 决定 | 理由 | 否决的备选 |
|---|---|---|
| 存 `opus`，开会话时换 | 草稿、上次的选择、执行配置用同一个办法跟随，不用给每处各加「是不是默认」的标记 | 保存时就换成当时的版本（草稿和上次的选择又会停在旧版本）；加一列标记（要迁移，每个读的地方都要多看一列） |
| 复用 Coordinator 的 `resolveModel` | 「哪个版本最新」只有一处规则；Server 已经依赖 `@vibench/coordinator` | 在 Server 或 Web 另写一份比较 |
| 只有不带版本号的名字才换 | `claude-opus-5` 这类写了版本的，设备上没有时要照旧报「模型不可用」，不能悄悄换成别的版本 | 任何对不上的名字都按别名找 |
| Server 在目录里告诉 Web 现在指向谁 | Web 不能引用 `@vibench/coordinator`（Bun 包），也不该有第二份规则 | 把 `resolveModel` 搬进共用包，两边各算一遍 |

### 接口变动

`packages/http/src/agent-directory.ts` 的 `AgentEntry` 加一项（单独提交）：

```ts
/** What a name without a version names here now: { opus: 'claude-opus-5-6', sonnet: 'claude-sonnet-5-6' }. Claude only. */
latest?: Record<string, string>;
```

含义变化，都要写进 `kb/docs/server-api.md`：Issue 的 `run.model`、`GET /api/issue-choices` 的 `choices.model`、`GET /api/side-agent-settings` 的 `model` 可能是 `opus`、`sonnet`；`createIssueBody.model` 的缺省值从 `claude-opus-5-5` 变成 `opus`。加 `API_VERSION`，追加指纹（取合并时的下一个号，同时在做的别的改动也可能加）。

数据：不改表结构。`issue_runs.model` 的列缺省值仍是 `claude-opus-5-5`，每处写入都给了 model，用不到它；改它要重建整张表，不值得，在 `schema.ts` 加一句注释说明。

### 风险与待定

- **换名字以 Server 已知的目录为准**，和 Coordinator 一样。终端里刚更新完 Claude Code、Vibench 还没重新检查时，那一次仍是上一个版本；`entryWith` 的规则不变，不为此多等一次检查。
- **回退到旧版本**：升级后新存的 `opus` 在旧 Server 上会报「模型不可用：opus」，要在草稿里重选一次模型。已经开出的会话不受影响。
- **Code Review、验证开工前的检查没得到答复时，现在会拿没检查过的选择直接开会话**（`service.ts` 的 `a follow-up opened with its preflight refused`）。这时先用 `agentDirectory.agentCatalog()` 里最后一次的目录换名字；连这个也没有才原样交给 claude，它自己认得 `opus`（2026-12-23 在 Claude Code 2.1.354 上确认：`opus` 是 `claude-opus-5-6`，`sonnet` 是 `claude-sonnet-5-6`，见 `kb/docs/claude-code-behavior.md` M4）。
- 真的出下一个版本之前，只能用假的目录验证「跟着换」。用真实的 claude 能验证的是：现在的默认值落在 5.6。

> 以上是需要用户确认的决定，实现时要偏离先问用户。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `resolveSelection`（`apps/server/src/domain/agent-selection.ts`）→ `resolveOn` 按 id 精确找模型。调用的地方：启动、新会话、执行、合并、rebase、后续会话（`issue-sessions/service.ts`）、恢复前检查（`commands.ts`）、Reporter（`reporter.ts`）、工作报告改写（`work-report/rewrite.ts`）。
- `deviceDefaultSelection` 用**对象是不是同一个**（`selection !== BUILT_IN_EXECUTION`）判断内置默认，只有它会把 xhigh 顺延到最高档。
- `followUpSelection` 是同步的，除了开会话，还给合并、rebase 弹层和会话模板的预览用（`prompts.ts`、`session-templates.ts`），这几处把 model 交给 Web，Web 原样发回来。
- Web 找模型的入口是 `lib/agent-picker.ts` 的 `modelOf`；另有一处自己找：`lib/selection-problem.ts`（`info.models.find`）。`lib/coordinator-models.ts` 那处是 Coordinator 用的，不动。
- `AgentPicker` 已有 `follow={{ label, current }}`：第一张卡片，值是 null，选中时下面写「当前：…」。

### 逻辑变动

**Server**

- `packages/coordinator/src/index.ts`：导出 `resolveModel`。
- `agent-selection.ts`：
  - 新函数 `latestModel(agent, name, models)`：`name` 里没有数字段时用 `resolveModel(agent + '/' + name, …)` 找，找不到返回 undefined。
  - `resolveOn` 先按 id 精确找，找不到再用它；返回的 `selection.model` 是具体 id。
  - 内置默认按值判断（agent、`opus`、xhigh 都相同），xhigh 不支持时取最高档；这条规则移进 `resolveOn`，草稿里存的「跟随」也适用。`deviceDefaultSelection` 随之删掉，两个调用处直接用 `followUpSelection` 的结果。现有测试里「值相同但不是同一个对象就严格检查」的断言要改。
- `BUILT_IN_EXECUTION`、`REPORTER_DEFAULT`、`createIssueBody`、`defaultRun`、`dev-to-live.ts` 改成 `opus` / `sonnet`。
- `agent-directory.ts` 的 `entry()` 带上 `latest`，用同一个 `latestModel`；没有目录就不带。订阅和 API Key 各按自己的目录算。

**Web**

- `lib/agent-picker.ts`：`modelOf` 先按 id 找，再按 `entry.latest` 找；`modelLabel` 在读不到目录时把 `opus`、`sonnet` 写成「最新的 Opus」「最新的 Sonnet」。`selection-problem.ts` 改用 `modelOf`。`agentLine` 的调用处（`IssueMeta.tsx`、`initial-session.ts`、提示词页列表）跟上。
- `features/issue/InitialSession.tsx`：传 `follow`；值是默认的那一份时给组件 null，选回 null 时写入默认的那一份。
- 执行、合并、rebase、新会话这些一次性的弹层：打开时把 `opus` 换成现在的具体模型再显示和提交，这样能认出对应的 preset。
- `features/prompts/`：两处「跟随」卡片和说明文字；Reporter 选「跟随」时保存 `{ model: 'sonnet', effort: null }`，不用新接口。
- Storybook 假 Server：`latest`、默认值（`fake-server/projects.ts`、`side-agent.ts`、`submissions.ts`）。

**文档**（同一个提交）：`kb/docs/server-api.md`「Agent、Model 与 Effort」「新建 Issue 的上次选择」和 Reporter 一段、`kb/docs/glossary.md`（执行的配置、Reporter 配置）、`kb/docs/web/agent-config.md`、`kb/docs/web/follow-ups.md`。

### 实施步骤

一个 Task 做完，不分期：

- [x] `packages/http` 的类型（单独提交）。
- [x] Server：先写失败的测试，再改 `resolveOn` 和默认值，然后是 `latest`、契约和版本。
- [x] Web：查找和显示 → 新建 Issue 的卡片 → 提示词页 → 弹层 → 假 Server。
- [x] 文档。

实施时和上面写的不同（都是实现细节，用户看到的不变）：

- `latestModel` 单独放在 `domain/latest-model.ts`：`agent-directory.ts` 和 `agent-selection.ts` 都要用它，放在后者会循环引用。
- Web 的 `BUILT_IN_EXECUTION` 移到 `lib/agent-picker.ts`，新建 Issue 的默认、执行的默认和「跟随」卡共用这一份。
- 一次性的弹层没有各自改：`currentSelection` 一处把名字认成现在的具体模型，显示、对 preset、存 preset 都用它；值还是名字时原样提交，由 Server 换。

### 测试与验证

| 对象 | 测试 |
|---|---|
| `latestModel`（任意目录都成立的规则） | property test，固定种子：结果和 `resolveModel` 一致；带版本号的名字从不被换；结果总在目录里 |
| 开会话（`agent-selection.test.ts` 加执行、启动的行为测试） | 目录有 5.5、5.6 → 5.6；中途换目录 → 新版本；草稿存 `opus`、换目录后启动 → 新版本；写明 5.5 → 不变；`claude-opus-5` 不在目录里 → 仍报模型不可用；没有 xhigh → 最高档，用户自己选的 effort 不支持 → 仍报错；API Key 用自己的目录；恢复旧会话模型不变 |
| Reporter、工作报告改写 | 没设过 → 最新 Sonnet；设过 → 不变；存回 `sonnet` → 又跟随 |
| 上次的选择（`issue-choices.test.ts`） | 选「跟随」建的 Issue，读回来仍是 `opus` · xhigh |
| Web（`agent-picker.test.ts`、`follow-ups.test.ts`、`side-agent.test.ts`） | `modelOf` 经 `latest` 找到；没有目录时的文字；`defaultExecution` 的顺序不变 |
| 核心页面 | `IssueFormPage.stories.tsx` 现有的 Presets 故事加一步：第一张是「跟随」，选中后写「当前：…」 |

收尾：`pnpm test:remote unit --changed`、`pnpm typecheck`、`pnpm test:remote stories`。

对着真实的 claude（`pnpm stack`，按 `kb/docs/verification-steps.md` 的创建 Issue、回合进行中、回合结束三步）：Reporter 不另设，核对它观测到的模型是 Sonnet 5.6；初始会话选「跟随」开一次，核对是 Opus 5.6，首条消息用一句话就能答完的，少用额度。

按 `kb/docs/reliability-checklist.md` 要对的项：R1（假 Server 跟上）、R7（「最新的 Opus」和当前版本只在一处推导）。
