---
created: 2026-11-13
tags:
  - server
  - web
  - claude
  - plan-mode
  - permission
---

# 权限请求全部由 Server 自动允许（KI-101）

## PRD

### 背景

plan mode 的会话要写 plan 文件以外的文件时，claude 会发权限请求，现在每一个都要用户在会话时间线上点「允许」。claude 一次改几处时要连点好几次，下一张卡片不到 0.1 秒就出现在同一位置，看起来像点了没反应（KI-101）。Vibench 启动的会话默认都有全部权限，其他会话从不做读写确认，唯独 plan mode 要确认没有意义；plan mode 的提示词本来就不希望它写文件，以后 Claude Code 也可能直接禁止，所以不值得为它做一套确认功能（用户 2026-11-13）。

### 目标

claude 的权限请求不再打扰用户：一出现就自动允许，claude 照常做下去。

### 功能与交互

- claude 的任何权限请求（不只写文件）一出现就由 Vibench 自动允许，claude 收到的和用户点「允许」完全一样。
- 时间线上照常留着这条请求，牌子是「已自动允许」，看得出不是用户自己点的。用户自己允许、拒绝的仍显示「已允许」「已拒绝」。
- 自动允许没送到（设备离线、超时等）时不另做处理：这条请求留在时间线上，还是现在那张可以「允许」「拒绝…」的卡片，作为退路。
- Dispatcher 重启后留下的权限请求（已作废的那种）、Codex 的审批请求，行为不变。
- 自动允许送到时，会话最多在一次来回（毫秒级）里显示在等你，之后回到工作中，不会停在等你处理上。

### 不做的事

- 不加「等你授权」的关注原因、推送、待你处理，不加「允许一次整条会话有效」之类的授权状态（上午做到一半撤掉了）。
- 自动允许失败不重试、不提醒。
- 不改 claude 的权限模式。

### 验收标准

- plan mode 的会话一次改几个 plan 以外的文件，全程不用点「允许」，文件都写成了，时间线上每条都是「已自动允许」。
- 自动允许没送到时，那条请求仍能手动允许或拒绝。
- 用户手动允许、拒绝过的旧请求仍显示「已允许」「已拒绝」。

## Tech Design

### 现状

- claude 的请求除 `AskUserQuestion`、`ExitPlanMode` 外都读成 `request.kind = 'permission'`（`apps/server/src/agents/claude/requests.ts`）。
- 用户的决定走 `SessionService.decidePermission`（`apps/server/src/domain/sessions/service.ts`）：`withIssueCommand` → `decideSelected`（并发保护、`requirePendingPermission`、`requireNoCompetingInput`）→ 适配器的 `decidePermission`（`composePermission`：允许即 `{ behavior: 'allow', updatedInput: 原输入 }`）→ `executeInteraction` → `deliverAnswer`；送到后 `setRequestState(..., 'answered', { decision })` 存下决定，推送条目和会话。没送到时请求留在 `pending`，权限请求不记 `answerDelivery`（`markAnswerDelivery` 只管提问），所以可以再决定一次。
- `SessionService.handleEvent` 在请求入库后已有一个类似的自动处理：Codex 不支持的请求（`unsupportedReason`）由 Server 自动拒绝，`void ... .catch(log)`。
- 权限请求不置关注、不推送（`activity-events.ts` 只对提问和 plan 置位）；会话的 `waitingForUser` 由 pending 的请求派生（`domain/waiting.ts`），非 detached 的权限请求算 `other`。

### 方案

在 `handleEvent` 里自动拒绝不支持请求的旁边加一个分支：请求是 `permission` 就调用现有的 `decidePermission(sessionId, requestId, { allow: true, auto: true })`，失败只记日志。这样自动允许和用户点允许走的是同一条路（同一个适配器调用、同一套并发保护、同样的送达处理和推送），没有新的状态、新的代码路径，也天然满足「没送到就留在 pending、手动仍可用」。

关键决策：

- **标记放在存下的 `decision` 上**：`PermissionDecision` 的允许分支多一个可选的 `auto: true`。`composePermission` 只看 `allow`，发给 claude 的不变；Web 的请求体校验（`decideBody`，strict）不接受 `auto`，所以只有 Server 自己能写它。否决：条目上另加 `autoAllowed` 字段（多一个概念，要同时改 Server 的 `setRequestState`、`ItemData` 和 http 类型）；不加字段按时间猜（不如实）。
- **`waitingForUser` 不改**：入库那次推送里会话是 `other`，自动允许送到后回到 null，中间只隔一次 Dispatcher 往返。要连这一下也消掉，得让「刚到、自动允许还没结论」和「自动允许失败、等用户」分得开，需要新状态；而失败时会话显示在等你正是退路要的。否决：权限请求一律不算等待（失败时会话看起来一直在工作，退路藏在时间线里）。
- **Storybook 的 FakeServer 不跟着自动允许**：故事里没有走到权限请求的核心页面；它保留手动卡片，正好是退路的样子。

### 数据变动

- 存下的 `decision` 多了 `auto?: true`（JSON 里的可选字段，旧数据不用迁移；旧的已允许没有它，照旧显示「已允许」）。
- HTTP：`RequestItem.decision` 可带 `auto: true`，`API_VERSION` 42 → 43，`api-contract.ts` 加一条清单，追加接口指纹。

### 逻辑变动

- `packages/http/src/requests.ts`：`PermissionDecision = { allow: true; auto?: true } | { allow: false; reason?: string }`，注释写明 `auto` 只由 Server 写。
- `packages/connection/src/version.ts`：`API_VERSION = 43`；`apps/server/src/http/api-contract.ts` 加 `API_PERMISSION_AUTO`；根目录 `pnpm api:contract --record --base HEAD`。
- `apps/server/src/domain/sessions/service.ts` `handleEvent`：`else if (kind === 'permission') void this.decidePermission(..., { allow: true, auto: true }).catch(warn)`。
- `apps/web/src/lib/permission.ts`：`decision.auto` → 牌子「已自动允许」。
- 文档：`kb/docs/server-api.md`「权限请求」与 `request` 条目字段、`kb/docs/web/workbench.md`「权限请求」、`kb/docs/glossary.md` 权限请求一行。

### 实施步骤

- [x] 先写 Server 测试（`apps/server/test/permission-request.test.ts` 改写）：入库即自动允许、条目 `answered` 带 `auto`、不置关注、连续几个各允许一次、没送到留 pending 且手动可用；Web 的 `permission.test.ts` 加「已自动允许」。确认失败。
- [x] http 类型、`API_VERSION`、契约清单与指纹（单独提交）。
- [x] Server `handleEvent` 分支；调整依赖「请求停在 pending」的已有测试（`replies.test.ts` 的拒绝快照）。
- [x] Web 牌子。
- [x] 文档。
- [x] `/simplify`（会话里没有就用 code-simplifier 子 agent）审 diff。
- [x] `pnpm test --changed`、`pnpm typecheck`。
- [x] `pnpm stack` 实机走查、截图。

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 一出现就自动允许、发的和手动一样、标明自动、不置关注 | `permission-request.test.ts`「自动允许」：`session.answer` 的 response 是 `{ behavior: 'allow', updatedInput: 原输入 }`，条目 `decision: { allow: true, auto: true }`，Issue `attention` 为 null，最后 `waitingForUser` 为 null |
| 连续几个各允许一次、不重发 | 同一文件：三个请求（Write、Edit、Bash）各一条 `session.answer` |
| 没送到留 pending，手动仍可用 | 第一条 `session.answer` 回失败：条目仍 `pending`、没有 `decision`，随后手动允许 / 拒绝的原有用例照旧通过 |
| 时间线显示「已自动允许」 | `apps/web/test/permission.test.ts` |
| 实机 | `pnpm stack` 起环境，plan mode 的 Issue 让 claude 在 plan 文件以外写、改几个文件；全程不点「允许」，文件写成，时间线每条都是「已自动允许」；手机 390×844 浅色截图存 `tmp/2026-11-13-ki93/work/perm-auto/`。stack 前后各记一次 `~/.vibench/bin/vibench --version` 和 `sha256sum` |

### 风险与待定

- claude 在 plan mode 下可能拒绝写文件，造不出权限请求：换说法或换模型再试两三次，仍不行就在总结里标「未验证」，不改代码去造。
- 自动允许失败时没有重试：Dispatcher 断线重连而 claude 进程还在时，这条请求要用户手动允许（会话会显示在等你）。

### 实施记录

- 提交：`a0c4dc59`（http、connection，API 43）、`fb7662b0`（Server）、Web 与总结在最后一个提交。总结见 `私有归档·2026-11-13-perm-auto.md`。
- 实机（`pnpm stack`，Opus 5.5，plan mode）：第一次说法下 claude 写完 plan 文件就调 `ExitPlanMode` 等审阅，没有走到权限请求；把这版 plan 发回、意见里让它留在 plan mode 直接写之后，Write、Write、Edit 三个权限请求各在 6–12 毫秒内被自动允许，三个文件都写成，时间线三张卡片都是「已自动允许」。`waitingForUser` 闪成 `other` 的时间就是这 6–12 毫秒。
- `/simplify` 不在执行者的会话里，改用 code-simplifier 子 agent 审 diff：采纳了去掉 `askPermission` 的 `server` 参数、「第一次失败」的回应改成无状态、两处重复注释；没采纳删掉「不推送」和「连续几个请求」两条测试（完成标准要求）。
