# Tasks 和 Workers

来自第三轮 A 的第 2 段「谁在做什么，不用点开会话看」（2026-12-10），按现有设计改过。

左边是工作页左栏的 Tasks 一节，右边是 Workers 栏。Task 一行：方块、编号、标题、右边多久；第二行是认可的人（`done`）、最新一条 note、交给了谁（蓝色的名字）。Worker 一行：灯、名字、role 和 Agent、右边多久；第二行是此刻的情况；手上的 Task 用 └ 挂在下面。

能点的：Worker 的一行或 Task 里的名字，右栏进到它的 session（顶部是手上 Task 的小条，然后是 Router 给它的话、折起的过程、最后的回复，回复下面一行 git 的事实）；`Workers` 面包屑回到列表；└ 下面的 Task 或 session 顶部的小条，左边那一条闪一下。

## 和设计的对应

都在 `kb/docs/coordinator/ui/02-work.md`（Tasks 一节、Task 卡片）和 `03-workers.md`（列表、进到一个 Worker）里：Task 第二行写交给了谁、Worker 下面挂手上的 Task、点编号回左栏闪一下、点名字进 session、回复下面的 git 事实只在有变化时出现（HEAD 变了写「分支 · commit」，有改动写「有未提交的改动」，advisor 只读没有这一行）。

粗稿里有三处是自己加的，这里去掉了：点一个 Task 左右两边同时高亮；底下一块汇总最近的回复和 git；「领先 1」「worktree vibench/T3」这样的标签（领先几个是 Issue worktree 的观测，Coordinator 的 git 事实没有它）。

## 简化

- 没有 Thread 那一栏；没有点一条浮出的卡片；已归档一组没有折起。
