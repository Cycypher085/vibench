# 做上几天的大活，context 也不会撑爆

来自第三轮 A 的第 4 段「哪条会话断了，工作都接得上」（2026-12-10），文案改了。

粗稿只讲 Router 的会话断了能接上。现在讲长线大任务的上下文管理：过程留在 Worker 各自的会话里，回到 Router 的只有交回来的结果；进展记在 Status、Tasks、Decisions 里；context 快满了就换一条 session，从简报接上。断了、隔天再来也一样接上，作为第三条要点留着。

右边是一段 Thread，头部写第几条 session 和 context 用了多少。按钮三步：第一天（31%）→「过了一天」，又做了一天的事（78%，变琥珀色）→「接着做」，出现「Router 的 context 用到 78%，换了一条 session（第 2 条），从简报接上」、一块能展开的「简报」和接着说的一句回复，前面的行变淡，context 回到 9%。

## 简化

- 换 session 那一行的写法照 `kb/docs/coordinator/ui/02-work.md`「不属于哪个 turn 的系统记录」。简报里列的六项（目标、现状、在做、定过的、在等你、最近的 Thread）是为了演示写的，设计里没有画简报长什么样，要对照 `kb/docs/coordinator/foundation/` 再定。
- context 的百分比条是为了演示加的，工作页头部没有它（context 占用在 `title ⌄` 的菜单里）。
