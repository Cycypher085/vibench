---
created: 2026-12-16
tags:
  - coordinator
  - debugging
  - cli
---

# 用一条命令把 Coordinator 的 Thread 输出成文字

## PRD

### 背景

分析一个 Coordinator 出了什么问题，要读它的 Thread。现在有命令 `coordinator:inspect`：`flow` 每条只给 160 个字符的摘要，加 `--full` 看全文时是原始 JSON。JSON 占 token，也难读。

换会话简报已经定了一套省 token 的写法（[规划](2026-12-16-brief-rendering.md)）。简报会省略一些内容，分析问题需要完整的。

### 目标

分析 Coordinator、Router 或 Thread 时，都用同一条命令读到完整、好读、省 token 的文字，不再各自写脚本查库。

### 功能与交互

给现有的 `pnpm coordinator:inspect` 加一种视图 `thread`，不另做新工具。

```bash
pnpm coordinator:inspect <ID 或页面地址> thread                  # 完整的 Thread
pnpm coordinator:inspect <ID> thread --seq 1300-1360            # 其中一段
pnpm coordinator:inspect <ID> thread --who <Worker 名字>         # 和一个 Worker 有关的
pnpm coordinator:inspect <ID> thread --short                    # 一条不漏，长的缩短，用来先看全貌
```

**1. 顶部说明**。先写是哪个 Coordinator、输出了第几条到第几条，再写怎么读：

```
The Thread of Coordinator "开工入口界面优化" (crd_…), entries 1 to 96 of 96, oldest first. Nothing is left out or shortened.

How to read it:
- Each entry starts with its number and local time. Indented lines belong to the entry above.
- USER is the user, ROUTER is the Router, @name is a Worker, SYSTEM is Vibench. …
```

**2. 正文**沿用简报的写法，多出分析要用的信息：

```
[2026-12-16]
1 08:59 USER: 开工界面优化
── batch 1: 1
4 08:59 ask_user({"questions":[…]}) → Q1
5 08:59 ROUTER: 我还没开始动手，因为…
12 09:11 @launch-panel-design submit_artifact({…}) → A1. Refer to it by this ID in your reply.
13 09:11 @launch-panel-design:
  T1 的设计和实现方案已写好…
  (completed · session 1, turn 1 · context 84K · git master 31ffffbd · submitted A1)
```

和简报相比：

| | 简报 | `thread` |
|---|---|---|
| 工具调用 | 省略五种，不列 Worker 的 | 全部列出，Worker 的写 `@名字 tool(...)` |
| 调用的结果 | 只有新编号 | 返回的原文，被拒绝的写原因 |
| 长内容 | 折叠或压成一行 | 全文 |
| Worker 回复的附加信息 | 去掉 | 收成末尾括号里的一行 |
| 时间 | 没有 | 每条写时和分，换一天写一次日期，用本机时区 |
| batch | 没有 | 写明哪几条在什么时候送给了 Router，能看出 Router 在回应什么 |
| Router 看不到的 | 没有 | 列出并标明：`[private]` 是接管期间的私聊，其余是没送达、还在等或已取消的 |

**3. `--short`**：每条都在。用户和 Router 的话按简报的阈值折叠，其余压成一行。缩短过的都有标记，用 `--seq` 看全文。

**4. 太长时提示**：完整输出超过约 5 万 token 时，照常输出，另在错误输出里写一句大约多少 token，建议先看 `--short`，或用 `--seq` 分段读。重定向到文件时，这句不会混进文件。

**5. 找不到时**：库里没有这个 ID 时，说明查的是哪个库，并给出查 live 的写法。

**6. 读得了 live**：仓库代码常比 live 新。live 的表缺少新加的列时，三种视图都照常输出，缺的值当作没有。现在概况和 `flow` 遇到这种情况直接报错。

**7. 文档**：写明分析一个 Coordinator 的固定步骤：先看概况，再看 `thread --short`，然后用 `--seq` 读相关的几段，需要时再进某条会话。

### 不做的事

- 不输出 Router 或 Worker 会话内部的步骤，那是 `session:inspect` 的事。
- 不在界面上加入口，不改安装版的 `vibench` 命令。
- 不改 `flow` 和概况的内容。`thread` 不支持 `--json`，需要 JSON 时仍用 `flow --json`。
- `read`、`read_status`、`list` 返回了什么没有存下来，补不出来，顶部说明里写明。

### 验收标准

- 不加参数时，范围内的每条记录都在，用户、Router、Worker 的话都是全文。
- 只读顶部说明，就能看懂正文里的每种写法。
- `--short` 的条数和完整输出相同，缩短过的都有标记。
- live 的库比代码旧时，概况、`flow` 和 `thread` 都能输出。
- 命令只读，Server 运行时也能用。
- 从根目录的 `AGENTS.md` 能找到这条命令。

## Tech Design

### 方案

`thread` 复用简报的渲染函数，多出的信息由参数打开。命令行只负责读库、筛选和打印。

关键决定：

- **加在 `coordinator:inspect` 里**。它已经能认页面地址、按 Worker 和编号筛选、只读开库。另做一个工具会有两套查法。
- **默认完整，缩短要写明**。分析时漏掉内容比多花 token 更糟。
- **每条带时间**。查卡住、排队和先后顺序离不开它。

大小是用试验脚本在 live 上量的（token 为估算，误差约 ±7%）：

| Coordinator | 条数 | 表里的原始 JSON | 同样内容的缩进 JSON | `thread` | `thread --short` |
|---|---|---|---|---|---|
| Coordinator 机制优化 | 1511 | 878K | 592K | 454K | 171K |
| 日志方案调研 | 355 | 202K | 136K | 111K | 44K |
| 开工入口界面优化 | 96 | 51K | 34K | 26K | 11K |

完整输出比原始 JSON 少 45%–49%，比缩进 JSON 少 18%–23%。长 Thread 的全文仍然很大，所以要有 `--short` 和分段。读 60 条的一段约 16K。

### 数据变动

无，只读。

### 接口变动

- 命令：`coordinator:inspect <ID> thread [--seq a-b] [--who 名字] [--short] [--db 路径]`。
- `@vibench/prompts`：`threadEntry` 增加可选的时间、标记和“这是 Worker 的调用”。新增 `threadGuide({ short })` 写顶部说明，`workerTurnFacts` 写括号里的一行。不传新参数时，简报和 `list entries` 的输出不变。
- `@vibench/coordinator`：导出 `threadLines(tx, coordinatorId, { short, seq?, who? })`，返回按时间排好的行。
- HTTP 接口、协议和表结构不变。

### 风险与待定

没有待定项。

- 要等简报那个 Task（T50）合入再开工，`threadEntry` 和 `foldText` 由它引入，现在还在改。
- 输出包含接管期间的私聊。`flow` 现在就会显示，这里没有放宽，只是标得更清楚。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `apps/server/src/cli/coordinator-inspect.ts`：`readInspection` 一次读完所有 `crd_` 表，`flowEvents` 排成时间线，`main` 解析参数。默认读 `apps/server/data/dev.sqlite`。
- 表用 `db.select().from(...)` 读，会点名代码里的全部列。2026-12-16 live 的 `crd_workers` 没有 `long_turn_*` 三列，给定 ID 后概况和 `flow` 都报 `Failed query`。
- 记录的正文在 `packages/coordinator/src/composer/batch.ts`，Worker 回复的附加信息在 `packages/prompts/src/coordinator/worker.ts` 的 `workerTurnText`。哪些记录对 Router 隐藏，由 `packages/coordinator/src/entries.ts` 判断。
- 调用的结果存在 `content.result`，拒绝的原因在 `content.rejection`。

### 逻辑变动

- `packages/prompts/src/coordinator/`：按上面扩展 `threadEntry`，加 `threadGuide` 和 `workerTurnFacts`。说明里和简报标题重复的句子用同一个常量。
- `packages/coordinator/src/composer/thread.ts`（新）：取记录和 batch 的尝试，排序、筛选、拼成行。正文不走 6000 字符的截断。用户消息里的附件写成设备上的路径，分析时能直接打开。私聊和取消用 `entries.ts` 的 `privateSpeech`、`cancelled` 判断，不另写规则。`--short` 用简报的折叠阈值和单行规则。`--who` 的范围和 `flow` 一致。带 `--seq` 时，batch 行只留和这段有关的。
- `apps/server/src/cli/coordinator-inspect.ts`：加视图和 `--short`，改用法说明、找不到 ID 时的提示和过长时的提示。估算 token 用字节数除以一个常数，常数用上表的样本定，写明是估计。概况末尾“接着看的命令”加上 `thread --short`。
- 同一文件里读表的地方改成只选库里有的列，缺的列填 `null`。先用 `pragma_table_info` 查。`thread` 需要的几张表也这样读。

试验脚本在 `tmp/2026-12-16-thread-inspect/proto.py`，格式以它的输出为准，代码不要照搬。

### 实施步骤

由一个 Task 完成，排在 T50 之后。

- [ ] 先写测试，包括一份缺列的库。
- [ ] 改读表的方式，让概况和 `flow` 先能读 live。单独一个提交。
- [ ] 扩展渲染函数，简报的快照不变。
- [ ] 加 `thread` 视图、`--short` 和提示。
- [ ] 更新文档：
  - `kb/docs/server-cli.md`「回顾一个 Coordinator」：用法、写法和固定步骤。开头“写给谁”加上分析 Coordinator 的人。
  - 根目录 `AGENTS.md`：`server-cli.md` 那一行写上分析 Coordinator、Router 或 Thread 用 `pnpm coordinator:inspect`；「live 的库可以直接读」一条里也提到它。
  - `kb/reviews/coordinator/README.md` 的做法：第 3 步改用 `thread`。
  - `packages/coordinator/AGENTS.md` 里提到 `coordinator:inspect` 的一段。

### 测试与验证

- **不漏**：property test，随机生成各种记录，完整输出和 `--short` 里的编号都与库里一致，顺序相同；完整输出去掉缩进后含有每条话的原文。
- **例子**：五种来源、调用被拒绝、Worker 的调用、私聊、取消的话、重试过的 batch、跨天、带附件的消息、出错的 Worker 回合。
- **旧库**：删掉 `crd_workers` 的几列后，三种视图都能输出。这条测试先在现在的代码上失败一次。
- **简报不变**：`packages/coordinator/test/messages/` 的快照不改。
- **收尾**：根目录跑 `pnpm test --changed` 和 `pnpm typecheck`。
- **实际用一次**：对 live 上的“Coordinator 机制优化”跑概况、`thread --short` 和一段 `--seq`，确认条数对得上，并报告三种输出各多少 token。只读，不用先问。
