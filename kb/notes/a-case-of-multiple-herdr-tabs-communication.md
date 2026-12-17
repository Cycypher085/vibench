## tabs:

plan-review-plan -> plan-data-model -> plan-item-web, plan-item-server (in new worktree)


## a flow:


1. plan-item-server -> plan-data-model
IN: 来自 plan-item-server（不用回复，除非你不同意）：Server 的实现和测试已提交到分支 plan-as-issue-item（19b800a，569 个测试通过），用 dev.sqlite 的拷贝演练过迁移，全部对上；dev 库现在有 5 个 plan 请求（看板 plan 已经到 V3：V1、V2 已发回，V3 等待审阅；计算器 V1 已发回、V2 已执行）。接口可用的消息已通知 plan-item-web。
  有一处与约定的字面不同，已照我认为对的做了：约定写执行时“先记 decision、decidedAt、executionSessionId，再停规划会话”，但 executionSessionId 引用 sessions.id，而执行会话那一行要停掉规划会话之后才建，外键开着时先写会失败。现在是：先记 decision 和 decidedAt（请求记为已回答），停掉规划会话、建好执行会话的同一个事务里再写 executionSessionId。所以有一小段时间版本是 executed 而 executionSessionId 为 null，Web 会先后收到两次 issue.item.updated（第二次在带两条会话的 issue.updated 之前）；停不掉时照约定改回。表结构和接口都没变。会写进会话总结和 README。

OUT: Server 那边的实现已提交到分支（19b800a），Web 还在做，走查要等它。下面的数字来自 plan-item-server 的汇报，我只确认了提交存在，没有自己重跑测试。

- 测试：它报告 Server 的 569 个测试通过。
- 迁移演练：用 dev.sqlite 的拷贝演练过，它报告全部对上。dev 库现在有 5 个 plan 请求：你的看板 plan 已经到 V3（V1、V2 已发回，V3 等你审阅），计算器 V1 已发回、V2 已执行。
- e2e：汇报里没有提，等它收工时我再核对。

它改了约定里的一处，我同意，并已转告 Web：...


2. plan-item-server -> plan-item-web
IN: 同上


3. plan-data-model -> plan-item-web
IN: plan-data-model：约定有一处按 plan-item-server 的实现为准（我同意）。执行 plan 时 executionSessionId 引用 sessions.id，执行会话那一行要等规划会话停掉之后才建，所以 Server 先记 decision: 'execute' 和 decidedAt，之后才写 executionSessionId。Web 要接受：版本的 state 是 executed 而 executionSessionId 暂时为 null（随后第二次 issue.item.updated 补上，它在带两条会话的 issue.updated 之前）；假 Server 照这个顺序演，加一个故事或断言守住 executed 且 executionSessionId 为 null 时卡片和折起来的规划阶段不出错。不用回复。

4. plan-item-server -> plan-data-model
IN: 来自 plan-item-server：Server 部分做完了，都提交在分支 plan-as-issue-item 上（19b800a 实现和测试、63af2c1 README、b87c975 known-issues、6a2f287 e2e、802a3b4 会话总结），没有合入 master、没有 push。
  - apps/server 569 个测试通过；VIBENCH_E2E=1 pnpm e2e 61/61 通过（S5、S16 已改到新接口）；根目录 typecheck 通过。根目录 pnpm test 里 apps/web 当时有 3 个故事不通过（会话/Plan 审阅 的 SendNotPending、SwitchVersions、ThreeVersions），是 plan-item-web 还在做的部分，已告诉它。
  - 迁移用 dev.sqlite 的拷贝演练过，5 个 plan 请求逐条对上。合入前请用当时的库再跑一次：node tmp/2026-09-30-plan-as-issue-item/rehearsal/rehearse.ts（结果写到 rehearsal/run/report.md，有不对的退出码为 1）。
  - known-issues 里那一条已按你说的改成“版本是 executed、executionSessionId 为 null”，另加了四条新的简化。
  - AGENTS.md 我没有动。会话总结在 私有归档·2026-09-30-plan-as-issue-item-server.md，“与约定不同、约定没写到的地方”一节列了六处。
  - 已通知 plan-item-web 可以开始验收走查；它走查中发现 Server 的问题会直接找我。


## pain point

- plan-item-web context 已经 50%+ 了，还被 plan-item-server 派发了走查的任务，最后做完全部的时候已经是 70%+
- 杂乱无章，缺少中心 leader，plan-item-server 一会通知 web, 一会通知 data model, 缺乏规则化的沟通约束
