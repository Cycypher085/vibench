---
created: 2026-12-02
tags:
  - coordinator
  - research
  - orca
---

# 02 消息怎么送到协调者

问题：worker 和别处来的东西，怎么进到协调者的会话里，协调者忙的时候、换了会话、重启了怎么办。

一句话的区别：**Orca 是邮箱：信先存着，唤醒只是一句「你有 N 封信，去取」，协调者自己 `check` 取走一批；我们是推送：Composer 把没送的 entry 拼成一个 batch，直接作为一条输入送进 Router 的会话。**

## Orca 怎么做

### 信、批次、取信

- **一封信是 `messages` 表的一行**：发件人、收件人（终端、`run:<id>`、`dispatch:<id>`、`bot:<name>`）、`type`（9 种）、`priority`、`subject`、`body`、`payload`，`read`，全局递增的 `sequence`。先后都按 `sequence` 定，不看时间。
- **写进去不等于送到。** 送到由唤醒完成，两条通道（`ORCH/mailbox/notifications/mailbox-notification-coordinator.ts`）：
  - **终端型**（Agent 跑在 PTY 里）：往它的输入框里打一行指针再回车，信本身不进终端：
    ```
    You have <N> orchestration messages (<id1>, <id2>, …). Run `orca orchestration check --run <runId>`.
    ```
  - **Chat 型**（Orca 自己的聊天界面驱动的会话）：把信的**全文**作为一条用户消息送进去。格式是一个横幅：
    ```
    ──── From: <名字> (<handle>) [HIGH] (<type>) ────
    Subject: <subject>
    <body>
    Payload: <JSON>
    Reply: orca orchestration reply --id <msg> --body "..."
    ────────────────────────────────────────────────────────────
    ```
    放不下时退回到指针。空闲的会话可以把几封信折进同一张卡，一阵突发只占一个回合；忙着的会话一封一张卡。
- **`check` 是取。** 默认取这个邮箱最早的一批未读（最多 50 封，按 `sequence`），在一个事务里建一行 `deliveries`、标已读、标已确认，返回给 Agent。还有更多时回执写 `next: 'More mail is waiting: run check again.'`。`--peek` 只看不取；`--wait` 阻塞到有信（默认最多 2 分钟，每 15 秒往 stderr 打一行保活）。
- 指南不许协调者轮询：「Never: Poll or run watch scripts: a script's plain `check` takes your mail, so it is hidden from you and Orca has nothing to wake you with. Orca wakes you.」脚本要看只能 `--peek`。

### 协调者忙的时候

- **终端型不打断。** 只在 Agent 静下来之后才打指针；它在工作时信先停着，等它回合结束的那一刻再投。
- **Chat 型排队。** 邮件走 `queue`（忙的时候留到这个回合结束），不走 `now`（打断正在进行的回合）。
- 要打断只能显式 `send --interrupt`，而且只支持 Claude、Codex 的 Chat 型 worker：信照常入库，打断当前回合，下一个回合收到。对协调者本身没找到打断的入口。
- `priority` 不改变取信的顺序，只在横幅上标 `[URGENT]`、`[HIGH]`，并让非 `normal` 的信不等 2 秒的合并窗口。

### 换会话、重启、丢了上下文

- **fence**：Run 和 Dispatch 上各有一个 `consumer_generation`。协调者绑定或换绑 Run、换了会话（`/clear` 之后）、worker 被重新指向新的进程，这个数加一。旧的消费者再来取、确认、等待都被拒绝（「This mailbox consumer has been replaced.」）；它没确认的批次作废，里面的信重新变成未读。
- **信不跟着会话走，跟着邮箱走。** 换了会话，新的消费者下一次 `check` 就取到。
- **没确认的批次（held delivery）**：同一个邮箱同一时刻最多一个。再 `check` 回放同一批。新的指针会提醒：
  ```
  You have <N> new orchestration messages after delivery <id>, which you have not acknowledged. If you no longer have it, run `<check>` to see it again; once it is handled, run `<check> --ack <id>`, then `<check>` for the new mail.
  ```
- **丢了上下文**：`check` 的说明教它找回：「To find mail after losing context, run orca orchestration inbox --terminal <mailbox> --limit <n> --full」。
- **重启**：打了一半的指针按「回车可能已经落地」处理，不重打；Chat 型的恢复每 500 毫秒处理 8 个邮箱，逐步补投（`restored-mail-redrive.ts`）。
- **幂等**：改东西的命令都带一个请求 ID，记在 `mutation_receipts`。超时后用 `--retry-request <同一个 ID>` 重放，拿回同一份回执，不会做两遍。指南：「If send, reply or worker-start fails, do only what the CLI prints and keep that file unchanged. Never retry on your own or with a new ID.」

### worker 那一侧

worker 也有邮箱（`dispatch:<id>`）。协调者 `send --to dispatch:<id>` 给它；它在工作时，信在它下一步收到（Chat 型）或回合结束后的指针（终端型）。worker 结算时还有协调者给它的没读的信，Orca 自动开一个 follow-up 任务，正文固定：`You have new orchestration messages. They arrive next, one at a time; act on each.`

## 我们怎么做

（`foundation/11`「送达」「batch 的格式」，`foundation/08`，`packages/prompts/src/coordinator/batch.ts`）

- **一条 entry 是 Thread 上的一行**，带 `expects`：`reply`（要回应）、`act`（要处理）、`info`（参考）。Thread 是全局唯一的先后。
- **Router 空闲、有 `reply` 或 `act` 没送：立刻送一个 batch**，里面是所有没送的 entry，含攒着的 `info`。`info` 自己不触发。
- **Router 在忙：只写进 Thread，不打断**，用户的话也一样。等它这个回合结束，再合成一个 batch。同一时刻只处理一个 batch。
- **batch 的格式**：一段头，加每条 entry 一个标签。标签带这个 batch 独有的随机后缀，免得 Worker 回复里长得像标签的文字被当成边界：
  ```
  Batch sent at <time>. 3 entries of the Thread, each between <entry-x7k2> tags.

  <entry-x7k2 id="#129" kind="worker.turn_end" from="search-index" at="…" expects="act">
  <内容>
  </entry-x7k2>
  ```
- **内容直接送，不用去取。** Router 手上有 `list`、`read`、`read_status` 可以回头翻 Thread，但新来的东西不用它取。
- **送到和归属**：每条输入有自己的 ID（K24），会话包认出它被哪个回合收下。Router 的回复靠它认回是哪个 batch 的，经得起 Server 重启。batch 和送出在一个事务里建。
- **重试**：一个 batch 没处理完，重送时附上已经做了的调用（D214，`composeDoneCalls`）：`This batch was sent before and not finished. These calls were already made for it and took effect; do not make them again:` 加每个调用一行。
- **换会话**：Router 的 context 过了阈值，下一个 batch 进一条新会话，第一条输入是简报加这个 batch（第 10 期）。entry 都在 Thread 上，不跟着会话走。

## 对照

| | Orca | 我们 |
|---|---|---|
| 单位 | 一封信 | 一条 entry |
| 送法 | 唤醒只是指针（终端型），或者全文（Chat 型）；Agent 用 `check` 取 | Composer 拼好 batch，全文直接送 |
| 一次几条 | 终端型：一个指针对应一批，最多 50 封；Chat 型：空闲时折叠，忙时一封一张卡 | 所有没送的 entry 合成一个 batch，上限定得大，只作防御 |
| 忙的时候 | 不打断，等回合结束；Chat 型排队 | 不打断，等回合结束 |
| 分级 | 按 `type` 决定唤醒不唤醒；`priority` 只是标记 | 按 `expects`：`reply`、`act` 叫醒，`info` 攒着 |
| 确认 | `check` 取了就确认；没确认的批次回放 | 会话包认出输入被哪个回合收下（K24） |
| 换会话 | `consumer_generation` 作废旧的消费者，信回到未读 | 下一个 batch 进新会话，带简报；Thread 不变 |
| 重复执行 | 请求 ID 和 `mutation_receipts`，重放拿同一份回执 | 重送时附上已经做了的调用；工具这边没有请求 ID |
| 丢了上下文 | 用 `inbox` 自己翻 | 简报；`list`、`read` 翻 Thread |

## 要讨论的

1. **拉还是推，我们没必要换。** Orca 用指针加 `check`，是因为终端型的 Agent 只能被打字唤醒，长文本打进输入框不可靠；Chat 型能直接送的时候，它也送全文。我们一律经 SDK 或 app-server 送结构化的输入，推全文更简单，Router 还少一次工具调用。
（2026-12-03 第二轮：第 2、3 条不做，第 1、4 条原来就是不改。）

2. **请求 ID 值得看一眼。** 我们 Router 的写工具（`open_worker`、`create_task`、`record_decision`）在「调用了、结果没回来」时，靠重送时附的「已经做了的调用」防重复。它管的是整个 batch 重送；单个 MCP 调用超时、harness 自己重试的情况，我们没有 Orca 那种按请求 ID 去重。要不要加，取决于 claude、codex 会不会自己重发 MCP 调用（第 3 期实测过 `notifications/cancelled`，没测过重发）。
3. **「丢了上下文怎么找回」写进返回里。** Orca 在指针和 `check` 的说明里直接教 Agent 怎么找回漏掉的信。我们的 Router 换了会话靠简报，压缩之后靠什么，提示词里还没写。可以照 D280 的思路，在 `read_status` 或 `list` 的返回里写一句。
   **2026-12-03 核过，已经覆盖**：第 10 期 Router 的简报去掉早的 entry 时写明去掉了多少条、用 `list` 往前读（`clocks-and-recovery.md`「简报」）；Router 到 12 万 token、空着时就换会话，模型窗口 100 万，轮不到 harness 压缩；普通 Worker 被压缩后用 `read` 重读手上的 Task（D282 那一步）。不加东西。
4. **Chat 型「空闲时折叠、忙时一封一张卡」**，和我们「忙时攒着、空了合成一个 batch」是同一个方向，不用改。
