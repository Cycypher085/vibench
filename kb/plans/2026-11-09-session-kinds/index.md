---
created: 2026-11-09
tags:
  - sessions
  - agents
  - planning
  - design
  - follow-ups
  - prompts
---

# Issue 先选初始会话（规划 / 设计 / 默认），做完之后的会话各自开关、各自选 Agent

## PRD

### 背景

- Issue 现在只有两种开法：把描述直接交给 Agent 做，或者以 plan mode 先规划。
- Agents 区块里的「执行」一行同时决定规划会话、执行 plan 的会话和之后新建的会话用哪个模型。想用一个模型想清楚、换一个模型去做，只能每次在执行 plan 的弹层里改。
- 想先出几版设计稿、挑定了再动手，没有对应的开法。要带上 Artifact 的设计 skill，得改整个 Issue 的 Claude 运行方式，之后做事的会话也跟着带上。
- 不用 plan mode 规划时（想让 Agent 按项目约定把 plan 写成文件），写出来的 plan 进不了审阅页，没法批注、发回、执行。
- 执行 plan 时发给 Agent 的那段话写死在代码里，改不了。
- 先讨论、再规划时，新建会话没有现成的「规划」起点。

### 目标

新建 Issue 时先选初始会话做什么（规划、设计、默认），单独给它配模型和开法；做完之后的会话（执行、Code Review、验收、合并）各自开关、各自选 Agent。规划、设计、执行三段提示词都能在提示词页改。

### 各期共用的概念

- **初始会话**：Issue 启动时开的第一条会话。类型三选一：
  - **规划**：先出 plan、不改代码，你审阅后再执行。开 plan mode 时发描述原文；不开时用「规划」提示词。
  - **设计**：出几版设计稿交成产物给你挑，不改项目代码。用 Claude 时可以开「设计 skill」，开了发描述原文；不开（或用 Codex）时用「设计」提示词。
  - **默认**：不加任何提示词和配置，描述原样交给 Agent，由它自己决定怎么做（直接开发、先和你讨论都行）。

  初始会话有自己的模型配置，启动后不能再改。
- **后续会话**：执行、Code Review、验收、合并。执行在你审阅 plan 后点「执行」时开；Code Review、验收在 Reporter 回报开发完成后开（都开时先 Code Review）；合并在你点 Merge 时开。它们没有必然的先后，界面上不编号。
- **执行的配置**：执行 plan 的会话用哪个 Agent，和初始会话的模型无关。它也是新建会话（空白、返工、自建模板）的默认。
- **规划会话**：初始会话选了规划，或者新建会话用了「规划」模板开出来的会话。它交出的 plan 进审阅页：开 plan mode 时由 Agent 自己交，不开时由 Reporter 交。

设计稿在 [`mockups/`](mockups/)，见 spec A「功能与交互」的说明。

### 分期

| 期 | spec | 内容 |
|---|---|---|
| A | [初始会话与后续会话](initial-and-follow-up-sessions.md) | Agents 区块改版；三种初始会话；执行有自己的配置；「规划」「设计」「执行」三个提示词；新建会话的「规划」模板；设计 skill；已有 Issue 升级 |
| B | [不用 plan mode 的规划进审阅](prompt-planning-review.md) | 规划会话可以关 plan mode：用「规划」提示词，写好的 plan 由 Reporter 交成 plan 的一版，审阅、批注、发回、执行都和 plan mode 一样 |

A 先做、先上线。B 上线之前，规划会话的 plan mode 一直开着，不能关。

### 各期都不做的事

- 不做「讨论」这一类型：默认会话就能先讨论。
- 讨论或设计之后，不加「开始规划」「开始执行」按钮，你自己新建会话来做。
- 新建会话的「设计」模板，见 [新建会话的「设计」模板](../2026-11-10-new-session-design-template.md)（该计划补上，当时没有单独决定不加）。
- 初始会话的类型和模型，在提示词页没有默认值。
- 默认会话、设计会话写出的 plan 文件，不当成 plan 进审阅。

### 整体验收标准

- [x] 新建 Issue 默认选的是「规划」、plan mode 开着；跑完规划、审阅、执行，执行会话用的是执行那一行的模型，不是初始会话的。
- [x] 选「设计」并开设计 skill：设计会话带上设计 skill；之后新建的会话不带。
- [x] 选「默认」：第一条消息就是描述原文，没有任何提示词。
- [x] 规划、设计、执行三段提示词在提示词页改了之后，之后开的会话用改过的内容。
- [x] 讨论或设计之后，用新建会话的「规划」模板开一条规划会话，它交出的 plan 能审阅、执行。
- [x] 规划会话关掉 plan mode（B 之后）：Reporter 交上的 plan 能批注、发回、执行。
- [x] 已有的 Issue 升级后，开法和各会话用的模型都和升级前一样。

## Tech Design

各期的现状、改动和测试写在各自的 spec 里。这里只写跨期的决定、先后和要更新的文档。

### 跨期的决定

- **数据：初始会话与执行分开**：
  - Issue 现有的 `agent/model/effort` 改作初始会话的配置，Issue 启动后只读。
  - 执行另加可空的 `executeAgent/executeModel/executeEffort`，空表示跟随提示词页，再空落到内置默认 Claude Code · `claude-opus-5-5` · xhigh。
  - Code Review、验收、合并跟随时落到执行的结果，不再落到初始会话。
  - 已有 Issue 迁移时，把原来的三列抄进 `execute*`，行为不变。
- **会话的用途**：
  - 会话行加 `purpose`（`planning | design | default`，历史为 null），开会话时快照。
  - `source` 不变：初始会话仍是 `start`，新建会话的「规划」模板仍是 `manual`。
  - 规则看 `purpose` + `planMode`：B 期 Reporter 交 plan、Reporter 的 `sessionKind`、显示名都看它，不看会话名。
- **提示词**：新增三个 key。
  - `planning`、`design` 必须含 `{{issueDescription}}`。
  - `execute` 必须含 `{{plan}}`，默认内容 `Implement the following plan:\n\n{{plan}}{{planTranscriptNote}}`，渲染结果与现在的 `composeExecutionPrompt` 逐字相同。
  - 首条消息的 `origin`：`design`、`execute` 在 A 期用上；`planning` 在 A 期声明，B 期用上。
- **设计 skill 只改设计会话的快照**：把 Claude 运行方式的 `artifact` 从 `off` 提到 `design_skills`，`on` 不降，Issue 的覆盖不动。
- **非原生 plan 是 B 期的唯一新入口**：Reporter 交的 plan 造成 `native: false`、`via: 'reporter'` 的 plan 请求，审阅、发回、执行、作废都复用 Codex 的 plan 已有的路径。
- **版本号**：
  - A 期 `API_VERSION` 24（先录了 23，Server 的请求校验和 `edited` 活动又改了契约，再录 24；已上线）；
  - B 期 `API_VERSION` 25、CLI 0.11.0；
  - 两期都不改 `PROTOCOL_VERSION`：Dispatcher 和协议都不动。

### 先后

```
A：http 类型 → Server 迁移 → Server 提示词 / 取值 / 开会话 → Web → e2e → 文档 → 走查 → 上线
B：（A 上线后）http 类型 → CLI → Server 回报 / Claude 发回 / 开会话 → Web → 文档 → 走查 → 上线
```

B 依赖 A 的 `purpose`、规划提示词、执行配置和执行提示词。A 上线时规划会话的 plan mode 固定开，没有半成品暴露给用户。

### 实施步骤

- [x] A 期：按 [spec A「实施步骤」](initial-and-follow-up-sessions.md#实施步骤)，验收后部署 live。
- [x] B 期：按 [spec B「实施步骤」](prompt-planning-review.md#实施步骤)，验收后部署 live。

### 各期要更新的文档

| 文档 | A 期 | B 期 |
|---|---|---|
| `kb/docs/glossary.md` | 初始会话、后续会话、规划 / 设计 / 默认、执行的配置、设计 skill；「会话接力」改名；`purpose` 与 `source` 的区别 | 「规划会话交 plan」的两种来源 |
| `kb/docs/agent-messages.md` | 设计、执行的首条消息改由提示词渲染，新 origin；执行提示词的变量 | 规划提示词的首条消息、`planning` origin、Reporter 的 `--plan` 说明 |
| `kb/docs/server-api.md` | Issue 的新字段、已启动可改字段、预览接口、「Agent、Model 与 Effort」的取值顺序、新建会话的 `purpose` | 回报的 `--plan`、plan 版本的来源 |
| `kb/docs/web/follow-ups.md` | 改名为初始会话与后续会话，四行无编号、验收改勾选 | — |
| `kb/docs/web/agent-config.md` | 初始会话的配置、执行的配置与内置默认 | plan mode 能力不足时自动关 |
| `kb/docs/web/prompts.md` | 五个分组、三个新提示词、执行的默认 Agent | 规划提示词的说明 |
| `kb/docs/web/workbench.md` | Issue 信息里的初始会话、执行 plan 弹层的默认 | plan 卡片的来源一行、新建会话规划模板的草稿切换 |
| `kb/docs/acceptance.md` | 第 4、15 步和模板走查补上三种初始会话、执行配置、规划模板 | 新增「不用 plan mode 的规划」一步 |
| `apps/cli/AGENTS.md` | — | `--plan` |

`kb/next-up.md` 里「Code Review 会话的第一条消息显示成 Server 代发了一条消息（review）」一条，在 A 期补上 `SERVER_MESSAGE` 时删掉。

### 风险

- **改名牵连面大**：「执行」一行的含义变了，Server 的 `executionSelection`、Web 的 `defaultSessionSelection` 和提示词页的「与执行相同」都要跟着改。漏一处，就会有一种会话悄悄用初始会话的模型。spec A 的测试表对每种会话的默认 Agent 各写了一条。
- **默认提示词的措辞**：规划、设计提示词能不能让 Agent 不改代码、把文件放进工作目录，只能在走查里看。先调措辞，不加机制。
- **Reporter 交 plan 靠判断**（B）：交多了只是多一版待审阅，交少了是「回合结束」，都不会丢数据，见 spec B「风险与待定」。
