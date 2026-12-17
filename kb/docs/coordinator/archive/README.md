---
created: 2026-11-30
updated: 2026-11-30
tags:
  - coordinator
  - archived
---

# 归档：消化过的调研和反思笔记

这里放已经逐条消化完的笔记。它们不再更新，也不是当前的设计：当前的设计以 `../foundation/` 为准。留着是为了查一个想法从哪来、当时怎么定的。

每一条的结果是三种之一：

- **融入**：写进了 `../foundation/`、`../prd.md` 或 `../ui/`。
- **备选**：现在不做，值得留着，记在 `../alternatives.md`。
- **否决**：不做。只留在原文里，原文的那一节下面标着否决和理由。

每份笔记的开头有一张消化结果的表，每一节标题下面的引用行写着这一节怎么定的。笔记里的路径是相对于 `kb/docs/coordinator/` 写的；`leader` 现在叫 `advisor`，Purpose 现在叫 `charter`。

## 归档的笔记

| 笔记 | 是什么 | 在哪次消化的 | 决定 |
|---|---|---|---|
| `2026-11-29-architecture-refinements.md` | 对运行机制和角色分工的反思：两条原则，五项架构改进 | `../brainstorm-9.md`，2026-11-30 | D185 到 D196 |
| `research-antigravity-swarm.md` | 对照 Google Antigravity 的 Swarm 审视 Coordinator：五项架构建议、三项界面建议 | `../brainstorm-9.md`，2026-11-30 | D197 到 D208 |

`../research-automations-and-fleet.md` 还没有消化，不在这里。

## 融入的

| 想法 | 出处 | 决定 | 和原文不一样的地方 |
|---|---|---|---|
| 重大决策交给有界的 Worker session | refinements 1 | D185 | 给了「重大决策」的定义；Router 自己也换 session；有界不是一次性；不列情形 |
| 没有判断成分的事归程序 | refinements 1 | D186 | 标准改成「有没有判断的成分」；变化要留记录，对用户不隐藏 |
| Router 的两种模式 | refinements 2.1 | D187 | 默认 `isolated`；内置工具的调用也记进 Thread |
| `leader` 去特殊化 | refinements 2.2(a) | D188 | 改名 `advisor`，定义成只读的判断者 |
| Tasks 的写入权放开 | refinements 2.2(b) | D190 | 内容建了不改；`dropped` 级联；Task 的内容附在 Router 的话后面 |
| Worker 对 Task 的操作记进 Thread | refinements 2.2(c) | D191 | 只给用户看，不送给 Router；Worker 仍在回复里写纪要 |
| 所有 Worker 只读共享信息板 | refinements 2.3 | D192 | Worker 读到的 Status 不带 entry；读取分两级 |
| `notify_router` | refinements 2.3 | D193 | 只用来知会，不叫醒 Router；带开关 |
| 给正在工作的 Worker 发话，回合中送达 | refinements 2.4 第 1 档 | D195 | 现有的底座已经这样，不用新做 |
| 继续不给 Router 读全文的工具 | refinements 2.5 | D196 | 问不了本人时交给 `advisor` |
| `working` 的停滞看多久没有输出 | swarm 建议 1 | D197 | 另留一道总时长的线 |
| 等回答的时钟 | swarm 建议 1 | D198 | 挂在 Question 上；保留再通知用户；`idle` 只提醒一次、不标 |
| 全局静默的检查 | swarm 建议 1 | D199 | 用「球必须在某处」表述 |
| 负责什么、不能碰什么、什么算做完 | swarm 建议 2 | D200 | 不加字段，写进 `charter`（原 Purpose） |
| 新 Worker 的第一条输入里附别的 Worker 的摘要 | swarm 建议 2 | D200 | 第一条输入整理成一组固定的 key-value |
| `verify`、`review` 的规范，跨模型验证 | swarm 建议 4 | D202 | 跨模型只作引导，不改默认配置 |
| 验证的证据关联到交付的版本 | swarm 建议 4 | D202 | 标 `done` 必须带认可它的那条 entry |
| Worker turn end 时附 git 的事实 | swarm 建议 5.1 | D204 | 从 worktree 的建议里单独拿出来，进了第一版 |
| Thread 的跟随 | swarm 三 | D207 | 是默认行为，不是开关 |
| Workers 列表显示正在做什么、标出非默认的模型 | swarm 三 | D207 | |

讨论里另外定下的两条，不出自这两份笔记：component 和数据结构是工具，不为它们追求强控制（D189）；拿不准的功能带开关（D194）。

## 备选的

都在 `../alternatives.md`，这里只列对应关系。

| 想法 | 出处 | 决定 | `alternatives.md` |
|---|---|---|---|
| `forward_entry` 和配对直通 | swarm 建议 3 | D201 | 第 1 条 |
| 打断并重派 | refinements 2.4 第 3 档 | D195 | 第 2 条 |
| 运行中热切模型 | swarm 建议 4 | D203 | 第 3 条 |
| Sharded Group | swarm 建议 5.2 | D206 | 第 5 条 |
| worktree 的支持和「归档前已合入」的契约 | swarm 建议 5.1 | D204 | 第 6 条 |
| 检测连续失败的循环 | swarm 建议 1 | D197 | 第 7 条 |
| 按 Worker 或 Task 过滤 Thread | swarm 三 | D207 | 第 9 条 |

## 否决的

| 想法 | 出处 | 决定 | 为什么 |
|---|---|---|---|
| 「重要竞争力与护城河」写进设计 | refinements 1 | D186 | 是战略判断，不是设计内容 |
| Worker 的 `capabilities` 数组 | refinements 2.2(b) | D190 | 只有一种能力要开关，用一个布尔值 |
| 允许删除没有引用的新建 Task | refinements 2.2(b) | D190 | 一条规则比两条好：不做删除，只有 `dropped` |
| Worker 能修改 Task 的标题、说明、依赖 | refinements 2.2(b) | D190 | Task 的内容建了不改 |
| Worker 的 Task 操作以 `info` 送给 Router | refinements 2.2(c) | D191 | 不带原因，还会让 Router 看到半个计划 |
| 程序的记录取代 Worker 手写的改动清单 | refinements 2.2(c) | D191 | 纪要带原因，仍由 Worker 写；程序只附一行兜底 |
| `notify_router` 叫醒 Router（`act`） | refinements 2.3 | D193 | 知会不该影响 Router 手里的事 |
| MCP 响应捎带和门控 | refinements 2.4 第 2 档 | D195 | 同一句话有两条路，程序得记住哪条送到了 |
| 延续 D72 的理由 1 | refinements 2.5 | D196 | `notify_router` 已经收窄成知会 |
| 产品坐标：落在 Swarm 和 Teamwork 之间 | swarm 一 | D208 | 产品还会变，没有实际的参考价值 |
| `waiting_user` 完全不提醒 | swarm 建议 1 | D198 | 用户要被再通知；Autopilot 要用这个时钟 |
| `scope`、`do_not_touch` 字段 | swarm 建议 2 | D200 | 是要维护的结构 |
| `verify` 默认用另一种 Agent | swarm 建议 4 | D202 | 不是每台机器上都有两种 harness |
| 第一版就给创建 Worker 加 `workspace` 参数 | swarm 建议 5.1 | D204 | Worker 自己会开 worktree |
| `triggered_by: user_direct` 和临时静音 Router | swarm 建议 5.2 | D205 | Worker 正常结束的回合都叫醒 Router，是根本的规则，不为它做判断 |
| `forkFromSessionId`，含预留字段 | swarm 建议 5.2 | D206 | 让同一个 Worker 接着做更简单；不为没做的功能占位 |
| `Follow` 做成开关 | swarm 三 | D207 | 做成默认行为，没有要学的开关 |
| 快捷键在要处理的事之间跳转 | swarm 三 | D207 | 不需要 |
| 快路径和长路径的提示词惯例 | swarm 四 | D208 | 已经被重大决策的定义盖住；不加会干扰 Router 判断的规定 |
| 只有消息板、没有结构化的状态 | swarm 五 | D208 | 五个 component 是这个产品的立身之本 |
| 额度用完就永久挂起 | swarm 五 | D208 | 有 `waiting_system`，额度恢复了自己接着跑 |
| 用模型当 monitor 盯停滞 | swarm 五 | D208 | 用程序检查（D199） |
| Graph 页 | swarm 五 | D208 | Router 居中的星型，画出来没有信息量 |

讨论里我提过、用户否掉、没有记进备选的：往正在处理的 Router 递话（D195）；由用户直接说话开始的回合不叫醒 Router（D205）；带上 entry 的 ID、由程序把全文附在话后面的可选参数（D201）；在提示词里写「记下已定的事可以，怎么拆要交出去」（D190）。
