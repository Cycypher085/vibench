---
created: 2026-12-01
tags:
  - coordinator
  - sessions
  - refactor
---

# 把适配层搬进会话包

总 plan 是 [index.md](index.md) 的第 2 期。不依赖第 1 期，可以先做。后面的 [sessions-package](sessions-package.md) 依赖它。

## PRD

### 背景

把 claude 和 codex 的原生消息变成 session item、认出回合结束、读出 context 占用和额度的代码（适配层）现在在 Server 里。新的会话包要用同一份；抄一份会让两边慢慢不一样。

### 目标

适配层在 `packages/sessions` 里，Server 的旧会话模块从包里引用它。用户看到的行为、存进库里的数据一个字不变。

### 功能与交互

没有。这一期只移动代码。

### 不做的事

- 不改适配层的任何行为，不顺手重构。
- 不搬回答提问、审 plan、处理权限请求的那一半：它们留在 Server。
- 包里这一期没有表、没有生命周期，只有搬来的代码和它的测试。

### 验收标准

1. Server 现有的测试一条不改，全部通过。
2. `packages/sessions` 不引用 `apps/server` 的任何文件，也不引用 `@vibench/prompts`。
3. 用 `pnpm stack` 走一遍 Issue 的基本流程（启动、提问和回答、plan 的审阅、打断），会话的时间线和搬之前一样。

## Tech Design

### 现状

- 适配层在 `apps/server/src/agents/`：`interface.ts`（`AgentAdapter`）、`registry.ts`、`quota.ts`，`claude/` 下 `adapter.ts`、`view.ts`、`requests.ts`、`questions.ts`、`plans.ts`、`permissions.ts`、`quota.ts`、`background-tasks.ts`，`codex/` 下 `adapter.ts`、`view.ts`、`requests.ts`、`quota.ts`。
- 两个 `view.ts` 自己只引用 `@vibench/protocol` 和同目录的文件，但 `deriveView` 会调 `readRequest`（把一条原生的请求读成 item），所以同目录的 `requests.ts` 以及它用到的 `questions.ts`、`plans.ts`、`permissions.ts` 里「读」的部分都在它的依赖里。
- 这些文件里「读」和「答」混在一起：答的那一半引用 `@vibench/prompts`（拼回答的文字）、`apps/server/src/errors.ts`、Issue 的 `domain/question-answer.ts` 和 `domain/plan-review.ts`。
- item 的类型 `ItemData` 在 `apps/server/src/domain/session-view.ts`，它引用了 `db/schema.ts` 的 `RateLimitObservation`、`plan-review.ts` 的 `Review`、`question-answer.ts` 的 `Submission`、`agents/interface.ts` 的 `RequestBody`，其余来自 `@vibench/http`。
- `claude/background-tasks.ts` 读数据库（`session_events` 表），`interface.ts` 因此引用了 `db/client.ts` 的 `Tx`。

### 方案

搬的范围按一条规则定：**`deriveView`、读额度、合并 context 占用这三样的依赖闭包，去掉引用数据库和 `@vibench/prompts` 的部分**。一个文件里读和答混着的，拆成两个文件，读的搬走，答的留下。

| 去包里 | 留在 Server |
|---|---|
| 两个 `view.ts`；`requests.ts`、`questions.ts`、`plans.ts`、`permissions.ts` 里把原生请求读成数据的函数和类型；三个 `quota.ts`；合并 context 占用的函数 | 回答提问、改 plan、决定权限、拒绝请求的函数；`background-tasks.ts`；`registry.ts` |
| `ItemData` 和它用到的类型：`RequestBody`、`Review`、`Submission`、提问和回答的数据类型、`RateLimitObservation` | Issue 自己的逻辑：`question-answer.ts`、`plan-review.ts` 里除了类型以外的部分 |
| `AgentAdapter` 里产生 item 的那一半，在包里叫 `ViewAdapter`：`deriveView`、`readQuota` | `AgentAdapter` 的其余方法，Server 的接口改成继承包里的那一半 |

- 搬走的文件在 Server 原来的位置留一个只做转出的文件，旧会话模块和测试的 import 一行不用改。
- 类型搬到包里之后，Server 的 `domain/question-answer.ts`、`domain/plan-review.ts`、`db/schema.ts` 从包里引入再转出。
- 包里的错误不用 Server 的 `AppError`：搬来的代码里抛错的地方（如果有）改成包自己的错误类型，Server 留下的那一半照旧。

被否决的：不搬，由 Server 把适配层注入给包。包离了 Server 就不能用，也没法单独测。

### 数据变动

没有。

### 逻辑变动

**新包 `packages/sessions`**（Node；`package.json`、`tsconfig.json`、vitest 的搭法照 `packages/prompts`；带 `AGENTS.md`，写明它不引用 `apps/server` 和 `@vibench/prompts`）

- `src/adapters/`：搬来的文件，目录结构照原样（`claude/`、`codex/`）。
- `src/items.ts`：`ItemData` 和相关类型。
- `src/index.ts`：转出上面这些。
- `test/boundaries.test.ts`：扫 `src/` 下的 import，出现 `apps/`、`@vibench/prompts`、`drizzle-orm` 以外的数据库引用就失败（照 `packages/prompts/test/boundaries.test.ts`）。

**`apps/server`**

- `package.json` 加对 `@vibench/sessions` 的依赖（`pnpm add`，workspace 协议）。
- `src/agents/` 和 `src/domain/session-view.ts`：按上表拆和转出。

**根目录**（单独提交）：根 `AGENTS.md` 的模块表加 `packages/sessions` 一行；`scripts/test-run.ts` 如果列着包名，加上它。

### 实施步骤

- [x] 建包的骨架和边界测试（先让它因为没有内容而通过，再搬）
- [x] 搬类型：`ItemData` 和它用到的，Server 原处转出。`pnpm typecheck`
- [x] 搬两个 `view.ts` 和读请求的函数，混着的文件拆开。Server 的测试全过
- [x] 搬 `quota.ts` 和 context 占用的合并
- [x] 适配层现有的测试里只测搬走部分的，跟着搬进包；测两半拼起来的留在 Server
- [x] `pnpm stack` 走一遍（实现时改成适配层输出的前后对照：316 条真实会话逐字相同，见协调记录 `tmp/2026-12-01-coordinator-backend/` 决定 9）

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 1 | 在 `apps/server` 里 `pnpm test`，和搬之前同一批测试；`git diff` 里 `apps/server/test/` 只有因为文件搬走而改的 import |
| 2 | `packages/sessions/test/boundaries.test.ts` |
| 3 | 按 `kb/docs/verification-steps.md` 里启动、提问、plan、打断的几步，用 `pnpm stack` |

这一期动的是 Issue 正在用的代码，单独一个合并，出了问题整期回退。

### 风险与待定

- **读和答拆不干净的文件**：有的函数既读又拼回答。拆的时候以「包里不出现 `@vibench/prompts`」为准，宁可多留一点在 Server，包里缺的由 `deriveView` 的参数传进来。拆法影响到 `deriveView` 的签名时停下来报告。
- **`@vibench/http` 的类型和包里的类型互相引用**：`ItemData` 用着 `@vibench/http` 的类型，方向是包引用 `@vibench/http`，不能反过来。
