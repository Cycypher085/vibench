---
created: 2026-11-07
tags:
  - acceptance
  - session-templates
  - herdr
  - skills
---

# 第二期：手动入口与 herdr

总 plan：[执行会话不带验收说明，由 Reporter 回报、Vibench 决定下一步](index.md)。依赖第一期 [Reporter 与接力](reporter-handoff.md)：模板开出来的会话，按第一期里验收会话、Code Review 会话的规则回报和生效。关掉 herdr 那部分不依赖第一期。

## PRD

### 背景

- 第一期之后，执行会话不知道验收，同一轮开发里 Vibench 最多自动开一次验收会话。看完结论想补验（比如待你确认的那几项），或者想再要一次 Code Review 时，只能新建一条普通会话、自己写提示词。开出来的会话也不会被当成验收会话或 Code Review 会话。
- 执行会话照你的全局规则，在 context 用多了时会用 herdr 开新 tab 去验收。那个 tab 里的工作 Vibench 看不到，Reporter 只能读到一句「已交给别的 tab」，结果是没有验收结论，Vibench 还会再开一次验收会话。Codex 会话读的全局说明和 Claude 是同一份，也加载同一个 herdr。

### 目标

- 想补验或者再要一次 Code Review 时，在 Issue 的会话列表里点几下就能开出来，开出来的会话照验收会话、Code Review 会话处理。
- 执行会话看不到 herdr，验收不会跑到 Vibench 之外。

### 功能与交互

#### 1. 新建会话的「验收」「Code Review」模板

- 会话列表「新建会话」的模板里，在「返工」旁边加上「验收」「Code Review」。
- 选了以后，输入框里填好提示词页上「验收」或「Code Review」的内容，已经按这个 Issue 填好变量。可以改，比如加一句「只补验 A7」。会话默认名是 acceptance 或 review，Agent 配置默认用 Issue 上验收或 Code Review 那一行，在新建会话的表单里照常可以改。
- 发出去以后，这条会话就是验收会话或 Code Review 会话：
  - 回合结束后，Reporter 按验收会话或 Code Review 会话回报；
  - 验收会话的结论照第一期生效，之后不再自动开会话；
  - Code Review 会话结束后，按验收档位走：「自动」时，它没做验收就开验收会话。
- 手动开的会话不算进「一轮最多自动开一次」，它本来就不是自动开的。

#### 2. 执行会话里关掉 herdr

- **Claude**：Agents 页「只能手动调用的 skill」的默认清单加上 herdr 和 herdr-coordinator。模型看不到这两个 skill，全局规则里「herdr 存在就开 tab」不会触发；你在会话里手动输入 `/herdr` 仍然可以用。已经改过这份清单的账号不受默认值影响，要自己加；live 的账号在上线时手动加上。
- **Codex**：如果 Codex 能对单个会话关掉某个 skill，就默认关掉这两个，不可配置。做不到的话记成已知问题。这时 Codex 会话可能开 tab 去验收，Reporter 回报「没做验收」，Vibench 照常开验收会话，代价是重复验收一次。
- Reporter 本身在第一期就已经不加载任何 skill。

### 不做的事

- 不做通用的「每个会话加载哪些 skill」设置。Claude 用现有的清单，Codex 只关这两个。
- 不在待你处理的卡片上加「开验收会话」按钮，入口只在新建会话里。

### 验收标准

- [x] 新建会话的模板里有「验收」「Code Review」，填好的草稿可以改。
- [x] 用「验收」模板开的会话结束后，Reporter 按验收会话回报，结论生效，之后不再自动开会话。
- [x] 用「Code Review」模板开的会话结束后，按验收档位走。
- [x] 新开的 Claude 执行会话里，模型看不到 herdr 和 herdr-coordinator；手动输入 `/herdr` 能用。
- [x] 新开的 Codex 执行会话关掉了这两个 skill；或者已知问题里有这一条，写明原因。

## Tech Design

跨期的决定写在[总 plan](index.md)「Tech Design」里。模板这部分建立在第一期的这些东西上：`decide`、`roundOf`、`ReporterService`、只带背景的会话说明，以及不带提交命令的验收、Code Review 提示词（[第一期 spec](reporter-handoff.md)「逻辑变动」）。

### 现状

**会话模板**（`apps/server/src/domain/session-templates.ts`）：

- 内置模板只有一个，id `rework`，内容就是提示词「返工」（`promptView(tx, userId, 'rework')`），不能删，改要去提示词页。用户自己的模板存在 `session_templates` 表里。
- `render(userId, id, issueId)` 用 `templateValues` 填好变量，回 `{ name, text }`（`RenderedTemplate`，`packages/http/src/prompts.ts:118`）。
- 新建会话 `POST /api/issues/:id/sessions`（`createSessionBody`，`http/schemas.ts:54`）建出来的是 `source: 'manual'`，第一条消息不带 `origin`。
- Web 的入口在 `apps/web/src/features/session/NewSessionDialog.tsx`。

**验收、Code Review 的第一条消息**：

- `acceptancePrompt` / `acceptanceValues`、`reviewPrompt` / `reviewValues`（`domain/prompts.ts:625–697`）按「发起的那条会话」（requester）填变量：它的名字、标题、记录、总结、工作目录、第几次。
- Agent 配置按 `followUpSelection(tx, userId, issue, kind)`（`domain/follow-ups.ts`）取：Issue 上那一行，否则账号的默认，否则执行的配置。

**Claude 的 skill**：

- `BUILT_IN_CLAUDE_RUNTIME.manualOnlySkills`（`domain/claude-runtime.ts:22`）是内置的「只能手动调用」清单。
- Dispatcher 把它译成 `skillOverrides: { <name>: 'user-invocable-only' }`（`apps/dispatcher/src/agents/claude/runtime.ts`）。
- 行为 A16（`kb/docs/claude-code-behavior.md`）：模型的 skill 列表里看不到，用户输入 `/<name>` 仍可用。
- 账号存过设置的，用存的清单，不跟内置默认（`ClaudeRuntimeSettingsService`）。

**Codex**：

- `openThread`（`apps/dispatcher/src/agents/codex/handshake.ts:102`）开 thread 时传 `config: { model_reasoning_effort }`。新开和恢复都走这里：恢复是 `thread/resume`，`developerInstructions` 只在新开时传。
- 调研时用 codex-cli 0.166.0 的 app-server 验证过：新开 thread 时传 `config['skills.config'] = [{ name, enabled: false }]`，能让这条 thread 看不到那个 skill。恢复的情况没测，证据也没有留存。

**已知问题 KI-97**：Claude 的验收会话仍会读到全局 CLAUDE.md 里「开新 tab 去验收」的规则。这一期解决它。

### 方案

1. **「验收」「Code Review」是另外两个内置模板，内容就是对应的提示词**。
   - id 为 `acceptance`、`review`，和 `rework` 一样不能删，改要去提示词页。
   - 渲染时用 Issue 的主会话（`findSessionOfIssue`）当 requester，填 `acceptanceValues` / `reviewValues`。Issue 还没有会话时回 409 `nothing_to_check`：「Issue 还没有会话，没有可以验收的工作」。
   - 被否决：让用户自己存成模板。那样变量只有返工那一套，填不出 requester 的记录和总结，开出来的会话也不会被当成验收会话。
2. **新建会话带 `kind`，Server 据此定 `source`**。
   - `CreateSessionInput` 加 `kind?: 'acceptance' | 'review'`，只能和 `planMode: false` 一起用。
   - Server 建出来的会话 `source` 等于 `kind`，第一条消息不带 `origin`：文字是用户留下的，照「用户新建的会话」的规则原样发送。
   - 被否决：按模板 id 或会话名推断。名字用户能改，规则只看 `source`（AGENTS.md「类别与状态分开」的同一思路）。
3. **手动开的不算进「一轮最多自动开一次」**：第一期的 `roundOf` 只数第一条消息 `origin` 为 `review` / `acceptance` 的会话，这里不用改，只补测试。
   - 手动的验收会话、Code Review 会话不是 `start` / `execute` / `manual`，所以也不开始新的一轮。
   - 手动 Code Review 回报之后，这一轮还没自动开过验收、档位「自动」→ 开验收会话；已经开过 → 「开发完成，等你看」。
4. **渲染结果带上默认的 Agent 配置和标题**。`RenderedTemplate` 加 `kind`、`title`、`selection`（`followUpSelection` 的结果）。表单据此预填，用户照常可以改。
5. **Claude：两个名字加进内置清单**。`BUILT_IN_CLAUDE_RUNTIME.manualOnlySkills` 加 `herdr`、`herdr-coordinator`。
   - 不改协议，不改 Dispatcher。
   - 已经存过清单的账号要在 Agents 页手动加上，部署步骤里写明。live 没有存过（2026-11-08 用户核对 Agents 页标「内置默认」），部署后直接生效。
6. **Codex：在 Dispatcher 里写死，每条 thread 都关掉这两个 skill**。
   - `handshake.ts` 加常量 `CODEX_DISABLED_SKILLS = ['herdr', 'herdr-coordinator']`。`openThread` 的 `config` 新开时带 `'skills.config'`；恢复时带不带，看探针的结果。
   - 理由：PRD 定了不可配置；`openThread` 里本来就写死了 `approvalPolicy: 'never'`、`sandbox: 'danger-full-access'` 这类固定策略，同属一类。
   - 被否决：经协议从 Server 下发。一个不可配置的清单，却要升协议版本，还要重启 live 的 Dispatcher、升级 Orbit。
   - Codex 读的全局说明里写的是「herdr skill 存在就开 tab」，skill 关掉以后条件不成立，所以不另加 `developerInstructions`。

### 数据变动

- 数据库不变。
- **HTTP 契约**（`API_VERSION` 加 1，更新 `api-contract.ts`、记指纹）：
  - `RenderedTemplate` 加 `kind?: 'acceptance' | 'review'`、`title?: string`、`selection?: AgentSelection`；
  - `CreateSessionInput` 加 `kind?`；
  - `SessionTemplate.builtin` 为 true 的有三个。
- 协议不变。

### 逻辑变动

**Server**：

- `session-templates.ts`：
  - `BUILTIN_IDS = ['rework', 'acceptance', 'review']`。`list` 顺序为返工、验收、Code Review，然后是用户自己的模板。
  - `builtinTemplate(tx, userId, id)` 取对应提示词的 `promptView`，`sessionName` 分别为 `rework`、`acceptance`（`ACCEPTANCE_SESSION_NAME`）、`review`；`variables` 用提示词自己的变量。
  - `update` / `delete` 对三个 id 都拒绝，文字指向提示词页对应的那一条。
  - `checkTemplate` 的重名检查覆盖三个内置标题。
  - `render`：`acceptance` / `review` 找主会话（没有就 409 `nothing_to_check`），用 `acceptanceValues(tx, main, cli)` / `reviewValues(...)` 渲染，回 `kind`、`title`（`ACCEPTANCE_SESSION_TITLE` / `'Code Review'`）、`selection`。`render` 要拿到 `AgentAccess.cliPath`，由 `runtime.ts` 传进来。
- `http/schemas.ts` 的 `createSessionBody` 加 `kind`；`kind` 和 `planMode: true` 同时出现时 422。
- `SessionService.createSession`：`prepareAppend` 的 `source` 用 `input.kind ?? 'manual'`，其余照旧（接替、停原会话、会话说明）。会话说明按第一期规则，只有背景。
- `report-decision.test.ts`、`reports.test.ts` 补上手动开的会话的几种情况（方案第 3 条）。

**Dispatcher**：

- `handshake.ts` 按方案第 6 条改。
- `apps/dispatcher/scripts/codex-real.ts` 加探针，结果写进 Dispatcher 的 `AGENTS.md` 和 `kb/docs/dispatcher-protocol.md` 的 Codex 部分：
  1. 新开 thread 带 `skills.config` 后，`skills/list`（或问模型列出 skill）里没有这两个；
  2. 恢复同一条 thread 时，不带 `skills.config`，原来的设置还在不在；带了，接不接受；
  3. 设备上没有这个 skill 时，带着它的名字开 thread 不报错。用一个不存在的名字测。
- 探针 3 失败的话（不存在的名字会报错），改成开 thread 之前先 `skills/list`，只关设备上有的。

**Web**：

- `features/session/NewSessionDialog.tsx`：
  - 模板列表显示三个内置模板；
  - 选「验收」或「Code Review」后，用渲染结果填好名字、标题、第一条消息和 Agent 配置（`SessionConfiguration`），发送时带 `kind`；
  - 渲染返回 409 时，在模板旁显示原因。
- Storybook：`fake-server/session-templates.ts`、`new-session.ts` 跟着契约改；`NewSessionDialog.stories.tsx` 加两个故事（选验收模板、选 Code Review 模板），断言预填的四项和请求里的 `kind`，再加一个 Issue 没有会话时的故事。

**文档**：

- `kb/docs/server-api.md`「会话模板」：三个内置模板，`kind`。
- `kb/docs/agent-messages.md`「用户新建的会话」：模板开出的验收、Code Review 会话，第一条消息仍是用户留下的文字，不带 `origin`。
- `kb/docs/web/` 里新建会话那份。
- `kb/docs/claude-code-behavior.md` 的 A16 加一行：内置清单含 herdr。
- `kb/known-issues.md` 删 KI-97；探针 2 不行的话，新登记一条：「恢复的 Codex 会话可能重新看到 herdr」。

### 实施步骤

- [x] Codex 探针 1–3，结果写回本节「风险与待定」。
- [x] Dispatcher：`CODEX_DISABLED_SKILLS` 和 `openThread`，Bun 测试断言新开和恢复时发出的参数。
- [x] Claude 内置清单加两项，`claude-runtime` 测试。
- [x] 契约：`RenderedTemplate`、`CreateSessionInput`、`API_VERSION`；单独提交。6e65e477（API 19）。
- [x] Server：先写 `session-templates`、`session-create` 的行为测试，再改实现；补决定表的测试。
- [x] Web：FakeServer → 对话框 → 故事。7f7c7ca8。
- [x] 文档和已知问题。KI-97 已删（2026-11-08）。
- [x] 收尾：改到的包各跑一次 `pnpm test`，`pnpm typecheck`；实机走查（下面）。2026-11-08 通过：三个包 238 文件 / 6239 项，修复 F1、F2（7faafcf7、4bd1b55a）后根 typecheck 通过（验收报告（私有归档 2026-11-07-rpt-tmpl-accept.md））。
- [x] 部署后在 live 的 Agents 页把两个名字加进清单（先问用户，或交给用户自己加）。不用加：live 没存过清单，内置默认已带这两项（用户 2026-11-08 核对）。

### 测试与验证

| 验收标准 | 自动测试 | 实机 |
|---|---|---|
| 模板里有「验收」「Code Review」，草稿可改 | `session-templates.test.ts`：列表顺序、渲染用主会话的变量、不能删改、没有会话时 409；故事断言预填和可改 | `pnpm stack` 里打开新建会话 |
| 验收模板开的会话 → 按验收会话回报，结论生效，不再开 | `session-create.test.ts`：`kind: acceptance` → `source: acceptance`、没有 `origin`；`report-decision.test.ts` | stack 走查：手动开验收会话，它的 Reporter 回报「做了验收」 |
| Code Review 模板开的会话 → 按档位 | `report-decision.test.ts`：手动 Code Review + 「自动」 + 这一轮没开过验收 → 开验收；开过 → `development_done` | stack 走查 |
| Claude 执行会话看不到 herdr，手动 `/herdr` 能用 | `claude-runtime.test.ts`：内置清单含两项；新会话的 `claudeRuntime` 快照含两项 | stack：新开 Claude 会话，看原生记录里 `attachment.type=skill_listing` 的清单没有 herdr（`system/init.skills` 仍会列出只能手动调用的 skill，不能用它判断）；在会话里输入 `/herdr` 能触发 |
| Codex 执行会话关掉了两个 skill，或者已知问题里有 | Dispatcher 测试：`thread/start` 带 `skills.config` | 探针 1–3；stack 里新开 Codex 会话问它有哪些 skill |

### 风险与待定

- **恢复的 Codex thread**（探针 1、2，2026-11-07 已实测 codex-cli 0.166.0）：新建带两个名字的 `skills.config` 被接受，模型只看到对照 skill；更换 app-server 后恢复同一 thread，不带配置会重新看到 herdr 两项，带配置则接受并隐藏，无 RPC 报错。实现必须在新建、恢复时都传。`skills/list` 带 `threadId` 仍返回启用项，不能当作 thread 可见性的证据，结论来自模型读取当前清单。原始输出 `tmp/2026-11-07-reporter/rpt-herdr/probe-2/rpc.jsonl`、`result.json`；总结（私有归档 2026-11-07-rpt-herdr.md）。
- **不存在的 skill 名**（探针 3，2026-11-07 已实测 codex-cli 0.166.0）：`rpt-nonexistent-skill-59dcd06f` 被接受，无 RPC 报错，原来的 skill 清单仍可见。无需先 `skills/list` 过滤。证据同上；首次运行仅因模型重复列出同名 herdr 而触发探针断言，保留在 `probe-1/`，按名字集合比较后重跑通过。
- **live 账号的清单**：原以为存过、部署后要手动加。2026-11-08 用户核对 live 的 Agents 页标「内置默认」，即没有设置行，一期部署（f3d96d12）起内置默认的两项就已生效；一期迁移没有重置 Claude 运行方式（只删了四种提示词和 `side_agent_settings`）。
- **主会话就是正在跑的验收会话时又开一条手动验收**：会照常接替它，旧的那条被停下，它的 Reporter 被作废。这是现有的接替行为，不另外处理。
