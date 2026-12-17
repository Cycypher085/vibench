---
created: 2026-10-11
tags: [plan, ki-06, claude, server, web, regression]
---

# KI-06：为新生成的 Claude 失败历史保留独立原因

## 任务与结论

当前可修，维持「处理 · 常规」。本计划只补 Claude `session_ended` 的持久化投影，沿用已验证的 Codex 字段和 Web 展示；不追溯补造旧记录，不更改 Dispatcher 行为。分析基线为 master `d8032ea67861362d9c8a57a61a29a14fc43ff077`，本文件是计划，尚未实现或运行测试。

开始前读根 AGENTS.md、`apps/server/AGENTS.md`、`apps/web/AGENTS.md`、`kb/docs/server-api.md`、`kb/docs/dispatcher-protocol.md`、`kb/docs/storybook.md`、`apps/web/DESIGN.md`、`kb/docs/acceptance.md`、`kb/docs/stack.md`。在当前分支串行工作，不创建 worktree、不派生 agent、不 push/merge。保护已有 `kb/todo.md` 修改；不读 `.live/`、不操作 live 或用户会话。协调者另派独立验收者。

## 根因与证据边界

- **代码事实**：`apps/server/src/agents/claude/view.ts:52` 的 `endedItem` 只保存 `errorText = detail ?? message`。`apps/server/src/agents/codex/view.ts:8` 已分别保存 `errorMessage/errorDetail`；`domain/session-view.ts` 的联合类型已允许这些字段，SQLite `session_items.data` 是 JSON，因此不需要迁移或网络协议变更。
- **代码事实**：`apps/server/src/domain/sessions/ingest.ts` 的 `endedChanges` 保存当前会话错误，started 路径会清空这些字段。`apps/web/src/features/timeline/entries.tsx:460` 只在相同 session、failed 状态、lastSeq 与条目 seq 匹配时使用当前会话作为回退；条目自身 message 优先。恢复后旧 Claude 条目因此只剩 detail，误导定位。
- **既有验证**：2026-10-10 总结（私有归档 2026-10-10-non-claude-issues.md） 和本机 `tmp/2026-10-10-non-claude-issues/acceptance/report.md` 证明 Codex 故障→恢复的独立原因留存；不证明 Claude。
- **影响**：Claude 真实失败原因与启动 stderr 不同时，用户恢复之后查看历史只见旁支警告。message 本身可能仍只是进程退出描述，本修复不会生成不存在的诊断。
- **未决证据**：本轮未运行真实 Claude，未重新复现原生产故障；旧原始事件可能留有 message，但本计划不做历史重建。额度不足与字段修复是不同边界。

## 修改范围与先行回归

主要范围：Server `agents/claude/view.ts`，`test/session-view.test.ts`、`test/session-flow.test.ts` 或 `test/agent-business.test.ts`；Web `storybook/scenes.ts`、`features/timeline/Register.stories.tsx`，必要时 `pages/IssuePage.stories.tsx`。更新 `kb/docs/server-api.md` 的 session_ended 行，由“Codex 新条目”改为“两种 Agent 的新条目”；文档可随 Server 契约提交。预计无需 Web 产品逻辑改动。

先写以下用例并保存原实现失败结果，不能先改断言掩盖红测：

| Given / When | Then |
|---|---|
| Claude failed，message=`Transport failed`、detail=`startup warning`、exitCode=0 | 条目同时保存两段原文；errorText 保持 detail；主错误不由 exit 0 代替 |
| 仅 message / 仅无 error 的 ended / message 与 detail 相同 | 不造 detail 或原因；正常结束仍正常；重复诊断不重复展示 |
| 第一次失败→恢复 started→第二次不同失败 | 两个历史条目各自保留原 message/detail，恢复清空的是当前 session 字段 |
| 旧条目只有 errorText，当前另一 seq 有错误 | 保留旧回退，不套用新错误；旧 JSON 不被读取回填 |
| shutdown/lost | 仍为 session_interrupted，不额外造失败条目 |

Server 纯 adapter 测试验证字段；真实 Server + FakeDispatcher 的行为测试验证读 API、恢复和第二次失败，不能只测试对象构造。Web 新增明确 Claude 场景，覆盖恢复后当前错误为空、两个不同历史失败、诊断展开及长原文换行，保持 Codex 和无原因故事回归。即使新 Web 故事在原实现已通过，也要说明它测试消费者，真正红测在 Server。

## 实施顺序

1. 写 adapter 与入库恢复回归，记录红测。
2. Claude `endedItem` 写入可选 message/detail，保持兼容 errorText 与中断分支，不改业务错误状态或用户文本。
3. 同步 API 文档与 Claude 故事，运行定向测试，再在 Server/Web 各自运行 `mise exec -- pnpm test` 和 `mise exec -- pnpm typecheck`；按验收规范补根目录检查。不要运行 formatter/style linter。
4. Server 与 Web 分别提交；不提交 tmp 或 todo。交给独立验收者，不自行关闭 KI。

## 独立验收 brief

验收者先记录提交和 `git status`，检查 diff 范围、红绿日志和新条目是否真的持久化；不改产品代码。证据目录 `tmp/2026-10-11-ki-06-acceptance/`，唯一浏览器 session `ki06-acceptance`，独立 `VIBENCH_STACK_STATE` 指向此目录 `stack.json`。实机前运行 `agent-inspect-session.sh`，遵守 context 超 30% 的 Herdr 交接要求。浏览器前读 agent-browser skill，真实流程前读 `apps/e2e/AGENTS.md`。

1. Server 定向运行 `mise exec -- pnpm exec vitest run test/session-view.test.ts test/session-flow.test.ts test/agent-business.test.ts`（在 apps/server；执行者若另建专用测试文件，加入它）。Web 定向使用 `mise exec -- pnpm exec vitest run --project stories -t 'Failure|Historical'`（在 apps/web），确认包含本轮 Claude 导出名，不以筛选 0 项算通过。
2. 从 Storybook index 取得新故事 URL，手机 390×844、桌面 1280×960、浅/深色；截图恢复后失败历史与展开诊断，保存同名 snapshot 并实际查看图片。确认 error.message 原样可见、detail 次级折叠、无横向溢出，旧无原因仍兼容。
3. 真实 Claude 按 acceptance 的会话逻辑变更规则跑真实 e2e 与全部走查（1–18），双Agent额外规则仅选本项相关范围；按本轮同一提交已有有效结果去重，不能拿旧版本报告替代。首先一个最小真实回合检查额度。错误分支在本轮隔离 stack 内注入：只定位本轮 Claude 子进程；若自然退出只能产生一段消息，不把它算成 message/detail 不同的覆盖。可使用本轮独立包装脚本追加已标识的诊断 stderr 并终止本轮子进程；明确记为人工注入，不证明原故障原因。核对原协议 error、终止条目、页面；通过页面恢复，核对原 agentSessionId 与原生记录，历史原因仍在。
4. 额度报错后停止依赖真实 Claude 的步骤，不循环重跑；已完成的离线测试继续有效，真实范围记 `blocked`。更完整的 message/detail 分离证据可以由 FakeDispatcher 证明，但不冒充真实 Claude。
5. 先归档原生证据再用同一路径 `stack down`，关自己的 browser/Storybook，按归属运行 mac-dev-cleanup 并确认无残留。

**判定**：离线字段与 UI 全过是阶段 pass；必做真实范围缺失则总体 partial/blocked，不能关闭整项。历史不回填不属于失败。若当前代码复核发现 Claude 已保存两字段，停止重复修改，独立验证后向协调者报告已有修复；若纯函数用例不能复现丢失，先查 adapter 路由，不扩大到 Dispatcher 或迁移。

相关：[协调任务](2026-10-11-ui-performance-coordination.md)、[综合结论](../notes/2026-10-11-ui-performance-analysis.md)。
