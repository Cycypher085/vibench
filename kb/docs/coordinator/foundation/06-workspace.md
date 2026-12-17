---
created: 2026-11-26
updated: 2026-12-16
tags:
  - coordinator
  - foundation
---

# 06 工作区

## 不做假设

Coordinator 不规定 Worker 在哪个目录里工作。主目录、某个已有的 worktree、它自己新开的 worktree，都允许，由 Router 在编排时按情况定。

## 第一版

- Coordinator 有一个**默认目录**：一台设备上的一个目录，创建时由 host 给。包只认设备和目录，不知道「项目」；Server 把项目对应到目录。
- 创建 Worker 时指定目录，不指定就用默认目录。
- Router 在哪里运行看它的模式：`isolated` 在项目之外的空目录，由 Dispatcher 在 Vibench 根目录下准备；`in-project` 在默认目录。
- **不做 worktree 的专门支持**：没有工具，没有数据。Worker 有 Bash，自己就能开 worktree 进去工作。Router 知道可能冲突时，在给它的话里建议它这样做。
- 几个 Worker 改同一个目录靠分工：各自动哪里写在 Task 的内容里（不做成字段，D283），Worker 提交时限定路径。新 Worker 的第一条输入里列着别的 Worker 各自手上的 Task 的短 ID，要看边界就读那几个 Task，见 `05-composer.md`。
- Worker 每次 turn end 带一小段 git 的事实（分支、HEAD、有没有没提交的改动），见 `03-sessions.md`。Router 判断「交了没有」时有事实可依，不只听 Worker 怎么说。

## 和 Issue 的关系

工作区上互不相干。开工时可以带上 Issue，但那只是记录（`13-deck.md`「准则」），Coordinator 不持有目录、不排队、不挡 Issue。同一个目录里 Issue 和 Coordinator 同时改代码，系统不拦，由用户错开。这是有意的简化。

## 以后

给 Router 一组管理 worktree 的工具：创建、列出、派 Worker 进去。做它的理由是把这个过程变成有结构的数据，让用户在界面上看得见；Agent 自己本来就会用 worktree，不需要我们教。

做的时候必须带上一条契约：**系统托管的 worktree，归档或清理它的 Worker 之前，程序先确认里面的改动已经提交并且合入或推送了；没有的话明确警告 Router，不悄悄丢代码，也不留下没人管的 worktree。** 第一版里 worktree 是 Worker 自己建的，归档只是停掉 session、不删目录，没有这个问题。
