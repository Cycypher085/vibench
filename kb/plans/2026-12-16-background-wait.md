---
created: 2026-12-16
tags:
  - coordinator
  - worker
  - background-task
---

# Worker 只剩后台任务时：改显示，并告诉 Router 是哪个任务

**状态**：用户已同意做这两件事（Q128），没有待定项。实施排在发布 T60 之后，Task 是 T61、T62。

## PRD

### 背景

2026-12-16，`router-rotation-plan` 的回合已经结束，界面却标「停滞 · 12 分钟没有输出」。原因是它有一条命令超过 120 秒没跑完，被 Claude 自动转到后台，之后一直卡着。Worker 自己说没有后台任务。Router 只知道「有 1 个后台任务」，当时判断为正常。

到那天为止，「只剩后台任务」的停滞提醒有 13 次，其中 9 次的后台任务是跑测试、等日志或等推理。标成「停滞」容易让人以为出了问题。

### 目标

- 用户一眼看出：回合已经结束，Worker 在等后台任务，等了多久。
- Router 知道是哪个任务、跑了多久、是不是超时才转到后台的，能判断要不要处理。

### 显示（T61）

适用条件：Worker 在工作中，没有进行中的回合，后台任务数大于 0。时间都从回合结束算起。

| 位置 | 现在 | 改成 |
|---|---|---|
| Workers 栏第二行 | 12 分钟内空白，之后写「停滞」 | 回合一结束就写「等后台任务 · 12 分钟」 |
| Worker 会话头部 | 「停滞 · 12 分钟没有输出」 | 「等后台任务 · 12 分钟」 |
| 手机上的 Worker 标签 | 「停滞」 | 「等后台任务」 |
| Thread 里的提醒 | 「X 停滞：12 分钟没有输出」 | 「X 在等后台任务，回合已结束 12 分钟」 |

- 60 分钟以内用普通颜色，超过后时间变琥珀色，仍不写「停滞」。
- 回合进行中的「停滞」和长回合提示不变。

### 告诉 Router（T62）

Router 在三处看到任务详情：Worker 的回合记录、停滞提醒、`list workers` 和 `read <Worker>`。每个任务一行：

```
Background tasks: 1
- Prototype the full text view read-only … · running for 7 minutes (since 2026-12-16T14:09:14Z) · exceeded its foreground time limit and was moved to the background
```

- 任务描述取第一行，最多 200 字符。超过 5 个任务时列前 5 个，再写还有几个。
- 主动放到后台的任务，不写最后一段。
- 接管期间，以及任务描述可能提到私聊附件时，省略描述，只留时间和是否超时转入。判断沿用停滞提醒里「当前步骤」的规则。
- 只剩后台任务时，`list workers` 和 `read` 不再写 `stalled: no output since …`，改写 `waiting for background tasks since …`。
- Thread 里的提醒也带上任务描述，用户和 Router 看到的一致。
- Router 的系统提示词现在说只有归档才能停掉后台任务，改成：任务看起来卡住时，先发消息让 Worker 检查或停掉它，不行再归档。

### 不做

- 不自动停掉 Worker 的后台任务：正常的长任务会被误停。
- 提醒的时间和间隔不变（12 分钟、60 分钟，之后加倍）。
- 不改 Issue 会话。

## Tech Design

### T61：只改 Web

需要的数据接口里都有（`state`、`interruptible`、`backgroundTasks`、`lastTurnEndedAt`、`stalled`），不改 Server、`API_VERSION` 和协议。

- `apps/web/src/lib/coordinator-work.ts`：加一个判断「在等后台任务」的函数，给出起点和是否超过 60 分钟（`stalled.line === 'turn'`）。`workerStalled` 对这种情况返回假，`workerLine` 和 `stallNote` 用新文案。
- `apps/web/src/lib/coordinator-thread.ts`：`worker_stalled` 且 `backgroundOnly` 时的句子。
- `apps/web/src/features/coordinator/WorkersColumn.tsx`、`MobileWork.tsx`：颜色和标签。
- 测试：`coordinator-work.test.ts`、`coordinator-thread.test.ts`，`CoordinatorPages.stories.tsx` 加一个故事。
- 文档：`glossary.md` 的「停滞」，`kb/docs/coordinator/` 里 `prd.md` 5.6、`ui/` 的 Workers 一节、`foundation/00-terms.md`、`07-coordinator-worker.md`、`12-sessions-clock-faults.md`。

### T62：要改设备同步的数据，协议升到 v37

Server 上的会话副本和设备库的列必须一致，现在只有任务数。做法照 `observed_effort`（`0923a8b6`）。

1. **会话包**（`packages/sessions`）：`as_sessions` 加一列 JSON，每项是任务 ID、描述、开始时间、是否超时转入。收到 `background_tasks_changed` 时和任务数一起更新，进程结束时清空。描述的截取复用 `tasks.ts` 的 `taskLabel`。`turn_ended` 事件和 `SessionState` 都带上它。
2. **怎么认出超时转入**：任务在后台列表里，而它的 `task_started` 写着 `is_backgrounded: false`。找不到 `task_started` 时当作不知道，不写那一段。
3. **迁移**：设备库和 Server 各一条，只加列，默认空列表。
4. **协议**：`PROTOCOL_VERSION` 加一，先改 `packages/protocol` 的 fixtures，再写 `dispatcher-protocol.md`。
5. **Coordinator 包**：`workers/events.ts`、`workers/stall.ts`、`clocks/stall.ts`、`types.ts`、`board.ts`、`reads.ts` 传递任务列表。没有这个字段的旧记录照原样显示。
6. **文字**（`packages/prompts`）：`worker.ts`、`clocks.ts`、`board.ts`、`router.ts`。同步改 `agent-messages.md`。
7. **接口**：`packages/http` 的 `worker_stalled` 和 `worker.turn_end` 加可选字段，`API_VERSION` 加一，按根目录 `AGENTS.md` 记录指纹。Web 只改 `coordinator-thread.ts` 的那一句。

版本号以实施时 master 上的为准，各加一。

### Task 和共用文件

| Task | 内容 | 依赖 |
|---|---|---|
| T61 | 显示 | T60 |
| T62 | 任务详情 | T61 |

- T61 先定 `coordinator-thread.ts` 里那句话，T62 在后面加任务描述，所以两个依次做。
- T62 和 Artifact 规划共用几处：接口版本（T54、T57）、协议版本和 Server 迁移（T57）、设备库迁移（T59）。不要同时做，后做的接着加版本号。
- T62 发布时，node 和 Orbit 要一起升级。

## 验收标准

**T61**

1. 回合结束、后台任务还在跑：Workers 栏、会话头部、手机标签都写「等后台任务」，不出现「停滞」；12 分钟前后的文案一致。
2. 超过 60 分钟，时间变琥珀色。
3. 后台任务结束后，这些文字消失。
4. 回合进行中 12 分钟没有动静，仍标「停滞」；长回合提示不变。
5. 上面各条有单元测试，故事覆盖桌面和手机宽度。

**T62**

1. 用 2026-12-16 的真实事件顺序做测试素材（`task_started` 为前台，120 秒后出现在后台列表）：回合记录和停滞提醒都写出描述、已运行时间和超时转入。
2. 主动放后台的任务不写超时转入；多个任务、缺 `task_started`、描述是很长的 heredoc，都有测试。
3. 任务结束或进程退出后，列表清空。任意事件顺序下，列表长度都等于任务数（property test，固定种子）。
4. 接管期间和提到私聊附件的情况，不泄露描述。
5. 旧记录的显示不变。两条迁移在 live 库的拷贝上演练通过。
6. 用 `pnpm stack` 和真实的 Sonnet 走一遍：让 Worker 前台运行一条超过 120 秒的命令，然后结束回合；核对 Router 收到的文字和页面显示。

两个 Task 都以 `pnpm test --changed` 和 `pnpm typecheck` 收尾。
