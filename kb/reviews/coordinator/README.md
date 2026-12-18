---
created: 2026-12-04
updated: 2026-12-18
tags:
  - coordinator
  - review
  - observability
---

# Coordinator 回顾

用户把真实的项目交给 dev（或 live）上的 Coordinator 跑，之后回头看它做得怎么样。这里放做法、每次回顾的记录，以及回顾时发现的可观测性缺口。回顾会经常做，所以做法要能照着走、记录要能对比。

## 做法

1. **拿到 ID**：用户给的页面地址直接能用（`/coordinators/crd_…`）。不知道是哪一个就在 `apps/server` 里跑 `pnpm coordinator:inspect` 列最近的。live 加 `--db ~/.vibench/data/vibench.sqlite`（只读，不用先问）。
2. **看概况**：`pnpm coordinator:inspect <地址>`。先看「各 role 的默认」和「会话和花费」（用了什么模型、花了多少、谁被中途停下），再看 Question、Task、Decision，最后是「值得看的」——工具自动算出的信号。
3. **读 Thread**。先用 `pnpm coordinator:inspect <地址> thread --short` 看全貌，再用 `thread --seq a-b` 读相关原文。按 batch 核对 Router 收到了什么、做了什么。加 `--who <名字>` 聚焦一个 Worker。
4. **深入一条会话**：概况末尾列着每条会话的 `pnpm session:inspect <as_…> items`，看 Worker 或 Router 在一个回合里具体做了什么、读了什么（`kb/docs/server-cli.md`「检查一条会话」）。
5. **对着用户的反馈逐条找证据**：每个问题写清现象（带 entry 的 `#seq`、batch、会话 ID）、根因（提示词、工具、界面、设计决定 D 编号）、代价（多跑的回合、花费），再给选项，等用户定。
6. **记录**：一次回顾一个文件 `YYYY-MM-DD-<项目>-<主题>.md`，加进下面的索引。复现不了、或缺数据才说得清的，写进下面「可观测性缺口」。用户定了要做的，转成 plan 或 `kb/todo.md`；已经修了的在记录里注明提交。
7. **新出现的规律做成信号**：同一种问题第二次靠手工发现时，把它加进 `coordinator-inspect.ts` 的 `signalsOf`（带测试），以后自动报出来。

## 历次回顾

| 日期 | Coordinator | 项目 | 记录 |
|---|---|---|---|
| 2026-12-04 | `crd_01M901CRDHQKJ92B3GMZKYH6AW` | tinyhost：下载 App 某个版本的代码和数据 | [2026-12-04-tinyhost-version-download.md](2026-12-04-tinyhost-version-download.md) |
| 2026-12-18 | `crd_01MA0TJ0E1YMM5MBBEHRJMCRBT`（live） | vibench：小范围发布。只看空闲提醒：条数、叫醒 Router 的回合和花费、进没进简报 | 测量写在 [空闲提醒的 plan](../../plans/2026-12-18-idle-reminder.md)「背景」，没有另写记录 |
| 2026-12-18 | `crd_01MA0TJ0E1YMM5MBBEHRJMCRBT`（live） | vibench：小范围发布。只看 Router 把没分析过的问题交给 Worker 时写了什么：16 次开 `plan` Worker 的 Task 逐句对出处 | [2026-12-18-vibench-router-briefs.md](2026-12-18-vibench-router-briefs.md) |

## 可观测性缺口

还没补上的。补上了就删掉这一行，在对应的回顾记录里注明。

| 缺口 | 影响 | 发现于 |
|---|---|---|
| 被停在回合中间的会话没有花费：claude 只在回合结束时报告 `total_cost_usd`，归档或停止时正在跑的回合整段丢失 | 2026-12-04 七条会话里三条完全没有花费数据，总花费只能报下限。可以按每条 assistant 消息的 `usage` 和模型价格估算 | 2026-12-04 |
| 产品里看不到花费：花费只在 `as_events` 的 `result` 事件里，界面和 Coordinator 的读取都不汇总 | 用户发现用了 Opus 时已经花掉了；没有「这个 Coordinator 花了多少」的地方 | 2026-12-04 |
| Worker 回合的开始不在 Thread 上：Thread 只有 `worker.turn_end`，Worker 什么时候真正开工要去会话里查 | 回顾时算不出 Worker 排队、等待各占多久 | 2026-12-04 |
| Router 每个回合的花费和 token 不跟着 batch 列出：`coordinator:inspect` 只给每条会话的合计，要自己导出每条 Router 会话的 `result` 事件、按结束时间对到 batch | 算「某一类 entry 叫醒 Router 花了多少」要手写脚本（2026-12-18 的在 `tmp/2026-12-18-idle-reminder/`，不进仓库）。「只收到系统记录、没有工具调用的 Router 回合数」也适合做成 `signalsOf` 的一条 | 2026-12-18 |
