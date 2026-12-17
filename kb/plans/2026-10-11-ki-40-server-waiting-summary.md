---
created: 2026-10-11
tags: [plan, ki-40, server, web, performance, api]
---

# KI-40：Server 提供等待摘要，列表与看板停止读取每条会话时间线

## 任务与结论

可修，维持「处理 · 常规」。不必等 M2 收件箱或新增卡片，现有请求生命周期足够生成摘要。基线 master `d8032ea67861362d9c8a57a61a29a14fc43ff077`；本轮只有静态分析，未作性能测量。

执行前读根及 Server/Web AGENTS.md、server-api、dispatcher-protocol、storybook、DESIGN、acceptance、stack，使用 kb 和 react-spa skill。当前分支串行，保护 `kb/todo.md`，不派生 agent、不用 worktree、不 push/merge，不操作 live/用户数据。先 Server 契约、后 Web 消费，再协调者派独立验收。

## 当前证据与影响

- `apps/web/src/components/issue-summary.tsx:10` 对 busy session 调 `useTimeline`，项目列表与 `BoardPage` 都用它。`app/queries.ts:85` 会 subscribe、等 ready 或 2500ms 后读第一页。`lib/stream.ts` 为所有订阅共用**一条** EventSource，不是每个 Issue 一条 SSE；订阅集合改变通过 microtask 合并后关闭重建连接。
- `lib/sync.ts:224` 在 ready 后失效读取并补齐已订阅时间线；2026-10-11 的补齐是向前分页追到已加载最早条目，重连成本取决于 loaded range。删除列表订阅还能避免不需要的补齐。此改动不承诺消除 Issue 详情的合法时间线读取。
- `apps/server/src/domain/views.ts:211` 的 `toSessionView` 只有 busy，无等待摘要；`domain/queries.ts:247` 的 `autoResumeMode` 已从 pending 请求判断阻塞，`sessions/continuation.ts` 已处理 detached 有效期。这些是可复用业务证据，不能照搬 Web 的当前回合扫描。
- **额外代码推论**：Codex 的 Plan 在成功 `turn/completed` 时生成 native=false pending 请求（`sessions/agent-plans.ts`、`test/codex-business.test.ts`），此时 busy=false；当前列表不会订阅它，`indicationOf` 的 idle 分支也不检查 awaiting，可能显示“等你回复”而非“等你审阅”。本轮未浏览器复现，此回归必须先写故事验证。
- 多 busy Issue 增加初始时间线请求；开始/结束工作改变订阅，触发重连和刷新。这条因果由调用链证明，具体耗时、内存和规模阈值没有本轮实测。它可能缓解 KI-46，不能证明 KI-46 根因。

## 建议契约与修改范围

在 HTTP/SSE 的 Session 增加 `waitingForUser: 'question' | 'plan' | 'other' | null`，新 Server 全部返回，Web 类型可允许缺省并按未知旧数据回退到既有 activity 文案，**不再为缺字段订阅列表时间线**。这是 Server/Web API，非 `@vibench/protocol`；无需让 Dispatcher解释业务状态或升协议版本。

规则固定为：最新会话仍有效的 pending 阻塞 question→question；pending plan→plan，包含 busy=false 的 Codex Plan；其他仍 pending 的阻塞原生请求→other。questions 全部 isBlocking=false 不构成等待；未知/旧形状采取现有 autoResumeMode 的保守阻塞规则，unsupported 且已取消的不构成等待。多项优先 question、再 plan、再 other，防止枚举结果随查询顺序变化。

detached 有效请求跨 interrupted/starting 保留摘要；启动中/中断/失败的主状态文案仍优先，不误写成原生进程正在等回调。运行态 question 显示“Agent 在等你回答”，plan 显示“Agent 在等你审阅”，other 显示“Agent 在等你处理”；白灯、不呼吸。摘要表示有待用户处理的请求，**不授予提交权限**，unknown answer 仍按卡片/接口的 request_delivery_unresolved 阻止重发。旧会话被新执行会话替代不驱动最新指示，ended/failed 非 detached 遗留请求不显示活动等待。

首选从现有 session_items 派生，不新增持久列/迁移。读摘要只查询 request/pending 及必要有效期证据，不读取/序列化完整时间线；列表批量处理同一批 sessions，避免新增逐条全历史扫描。旧 detached 已被独立继续却未 lazy repair 的数据：复用 `continuation.ts` 的证据判定，在读投影中排除已确定过时项；读取不顺带修改用户数据。需要抽共享判定时由相同行为测试守护，不能另写较宽松的失效规则。证据不足、送达未知保留。

涉及 Server `domain/queries.ts`、`views.ts`、`sessions/{ingest,requests,continuation,recovery,service}.ts`、`issues.ts` 及对应测试；Web `lib/api/types.ts`、`components/{issue-summary,issue-state}.tsx`、`lib/sync.ts` 回归、fixtures/scenes/fake-server 与 Project/Board 故事；e2e `src/types.ts` 独立同步；`kb/docs/server-api.md` 更新字段和语义。预计不改 DB/Dispatcher/根配置。

## 测试先行与关键实现次序

1. 写 Server 行为回归：首次 question 到达时 turnActive 原来已为 true；回答后 turnActive/busy 仍 true；取消、未保存答案的 tool result、计划 execute 失败回到 pending、Codex Plan busy=false；每种 GET 列表/详情/session 与未订阅时间线的 SSE 摘要一致。
2. 写 detached 回归：shutdown/lost→恢复仍待处理；只 started 不清除；已受理独立继续清除；未知受理不猜；nonblocking 不等待；多请求取消一项仍等待；superseded 不污染新会话；旧 JSON 缺 request 结构仍可读。复用 `test/{stale-question,restart,answer-request,plan-review-requests,codex-business}.test.ts`。
3. 实现摘要查询与投影，覆盖 `sessionView` **和** `toIssueView` 的各读取路径。`ingest.ts` 的 `hasVisibleChange(tx,before,after)` 当前在 applyView **之后**计算，两次投影会读取同一份新请求状态：应在修改前拍等待摘要、修改后比较。命令回答/取消/restorePending 等非 ingest 写入也要推进 session.updatedAt、发 session.updated；不能只改 hasVisibleChange。
4. 写 Web 红测：列表/看板等待无需 items；50 个 busy 会话无 listItems 调用、busy 切换不改 SSE 订阅集合；Codex idle Plan 是待审阅；收到更新再到旧 GET 不回退，旧规划 session.updated 不替换最新会话。用真实 QueryClient 与 FakeServer，不 mock useTimeline。
5. 删除 IssueSummary 的 timeline hook；详情 Register/ControlDesk 仍按时间线做卡片、工具和定位，避免扩大 UI 改造。统一列表/看板文案优先级。假 Server 同步摘要 lifecycle，故事直接演 API 摘要而非以全部 timeline 隐性推断。
6. 定向、包内完整 test/typecheck 通过，再根目录检查；分别提交 Server、Web、e2e；契约文档随 Server 提交。若必须新索引，应先提供合成数据查询证据，再按迁移规范另列范围，不能直接在主 checkout db:generate。

## 独立验收 brief

归档 `tmp/2026-10-11-ki-40-acceptance/`，记录提交、红绿测试、运行时；唯一 browser `ki40-acceptance`，独立 stack state；实机前 context 检查及 Herdr 规则。验收者不修代码、不关闭 KI。

- 在 Server/Web 执行 `mise exec -- pnpm test`、`mise exec -- pnpm typecheck`，确认新增表格用例运行；审核所有请求 state 写入入口有摘要推送，并核对 session.updatedAt 单调增长。仅检查 busy 变更测试不足。
- Storybook 新列表/看板故事：50 条 busy、question、idle Codex Plan、nonblocking、detached、中断、读失败、旧字段缺省；手机390×844/桌面1280×960浅深色。保存截图、snapshot、FakeServer 的 listItems 计数和 SSE URL 历史；**项目列表与看板的时间线读取为 0**，离开详情后的列表不残留 sessionId；订阅稳定时 busy/request 更新不会导致换 URL。进入详情仍可读时间线和回答。
- 在临时 SQLite/FakeDispatcher 合成 1/10/50 个活跃会话，每条 50/10000 条历史，记录列表请求 SQL 次数、选出行数、耗时/响应大小、EXPLAIN。不预设绝对毫秒 SLA；判定摘要不能传完整历史、不能逐条反序列化全部 items，列表摘要查询不能随历史页数发 HTTP；若耗时明显线性受完整历史扫描支配，反馈实现优化，不能仅用前端请求减少宣称整体性能提升。
- 本项改变会话投影与请求状态推送，按 acceptance 的 Server 会话逻辑范围跑真实 e2e 与全部走查（1–18），额外核对双 Agent 阻塞提问、Codex idle Plan、浏览器返回列表、回答后恢复工作、detached 生命周期及重连补齐。同一提交有效结果可复用，旧版本报告不可替代。原生与 API/页面分别取证；Claude 额度不足时标 blocked，不以 Codex 或假 Server 代替。第一轮最小回合后不循环烧额度。
- 归档后 down 本轮 stack，关本轮 browser/Storybook，按归属 mac-dev-cleanup，保留用户 dev/live。

**停止条件**：如果当前分支已有摘要且无列表订阅，先验证再停止重复修复。若 pending 判定无法保证与继续输入/unknown 语义一致，停在失败测试和具体入口证据，不加计时猜测、不改 Dispatcher。Server/Web 阶段通过但真实必做范围未齐，则总体 partial/blocked；只有独立完整验证后协调者可安排关闭。

相关：[协调任务](2026-10-11-ui-performance-coordination.md)、[综合结论](../notes/2026-10-11-ui-performance-analysis.md)。
