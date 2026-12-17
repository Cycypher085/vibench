# server-away：Coordinator 会话干到一半时 Server 不在，claude 怎么表现

第 5 期（`kb/plans/2026-12-07-runtime-layering/sessions-on-device.md` 问题 11）前后各量一次：Worker 或 Router 正在调 Server 上的 MCP 工具时，把 Server 停 N 秒再起来，看 claude（Sonnet）怎么反应。脚本只用 `pnpm stack` 的正式命令和 Server 的 HTTP 接口，不改产品代码，不碰 dev 和 live。

## 文件

| 文件 | 做什么 |
|---|---|
| `drive.ts` | `run`：建仓库、项目、Coordinator，发话，等到时机，`server kill`，等 N 秒，`server start`，等到都闲下来，收证据。`collect`：只收证据。 |
| `analyze.ts` | 读 claude 的原生会话记录（jsonl），列出每次工具调用的 `tool_use` 和 `tool_result`（错误原话原样保留），按停机前 / 中 / 后分阶段，附 claude 的文字回复。`collect` 会调它，也可单独跑。 |

两个都是 Node 24 直接跑的 `.ts`（`mise exec -- node`），不需要装依赖；`drive.ts` 引用 `apps/e2e/src/api.ts` 做登录和请求。

## 怎么跑

```bash
OUT=<输出目录，例如 tmp/<日期>-<任务>/q11>
export VIBENCH_STACK_STATE="$OUT/stack.json"      # 不要用默认的 apps/e2e/tmp/stack.json
stack() { mise exec -- pnpm --dir <仓库>/apps/e2e stack "$@"; }
stack up --logs "$OUT/logs" > "$OUT/stack-up.log" 2>&1 &      # 后台；stack status 看就绪
caffeinate -is -t 9000 &                                         # 这台 Mac 每天 1:30 定时睡眠

cd experiments/server-away
mise exec -- node drive.ts run W --out "$OUT/W-1" --away 30      # Worker 场景
mise exec -- node drive.ts run R --out "$OUT/R-1" --away 30      # Router 场景
```

事后再对 Router 说一句（例如确认 Server 回来后 claude 的 MCP 调用是否恢复），等到闲下来，把证据收到另一个目录：

```bash
mise exec -- node drive.ts say <Coordinator ID> --text '<话>' --out "$OUT/R-1/followup" [--settle 20]
```

只重新收证据：`node drive.ts collect <Coordinator ID> --out <目录> [--kill ISO] [--start ISO]`。

**注意**：`server start` 会从工作区重新加载 Server 的代码。一次测量从头到尾工作区的代码不能变（报告里写明是哪个提交）；别人在改 `apps/server`、`packages` 时不要在工作区跑，改用那个提交的干净副本。改前的基线是提交 `d0275e39`，结果在 `tmp/2026-12-07-runtime-layering/rl-p5-spec/q11/report.md`，摘要在 spec 的问题 11。

收尾：`stack down`（`$OUT/logs/<时间>/cleanup.json` 看没有残留进程），结束自己起的 `caffeinate`。

## 参数

| 参数 | 默认 | 说明 |
|---|---|---|
| `run <W\|R>` | | 场景，见下。 |
| `--out` | 必填 | 输出目录，每次运行一个（`W-1`、`R-2`…）。 |
| `--away` | 30 | Server 停多少秒：从 `server kill` 返回起，到发出 `server start`。 |
| `--timeout` | 600 | Server 回来后最多等多少秒。到时也照样收证据，`result.json` 的 `finish` 是 `timeout`。 |
| `--settle` | 60 | Router 和 Worker 都不在工作、没有排着的输入、且状态摘要连续这么多秒没变，才算做完。 |

## 场景

场景用的原话在 `drive.ts` 顶部的 `SAY` 和 `WORKER_TEXT`，也会存进输出目录的 `say.txt`。

- **W**：对 Router 说一句话，让它建 Task「六步记录」，开 execute 的 Worker `stepper`（`can_write_tasks` 开着，不然 Worker 标不了 submitted），Worker 依次做 6 步，每步 `sleep 15; echo step-N` 后 `add_task_note`，最后标 submitted、只回复「全部完成」。**时机**：Task 上已有第 1 步的 note，且 Worker 的活动是 `Bash sleep 15; echo step-2`（每 0.5 秒读一次）时 kill。第 2 步的 sleep 在停机期间结束，所以 `add_task_note` 必然撞上 Server 不在。
- **R**：对 Router 说「一个一个来，不要并行调用工具：依次创建 8 个 Task，标题 t1 到 t8……每创建一个之后调用一次 read_status。全部做完只回复：完成」。**时机**：第一个 Task 出现就 kill。

用的是新建 Coordinator 的默认：Router 和 Worker 都是 Sonnet（`claude-sonnet-5-5`）。

## 输出目录里有什么

| 文件 | 内容 |
|---|---|
| `run.log`（自己重定向）、`timeline.jsonl` | 时间线：发话、触发、kill、start、状态摘要的每次变化、API 读不到和恢复的时刻。 |
| `result.json` | kill、start 的时刻，结束方式，Task 的状态和全部 note，Router 和 Worker 的最终状态。 |
| `kill.txt`、`start.txt` | `stack server kill` / `start` 的原始输出（用时、Dispatcher 重连）。 |
| `<as_会话>.claude.jsonl` | claude 自己的原生记录的拷贝。 |
| `<as_会话>.calls.md` / `.calls.json` | 工具调用表：每次 `tool_use` 和 `tool_result`（出错的原文）、阶段（before / during / after）、claude 的文字回复。 |
| `<as_会话>.overview.txt`、`.items.txt`、`.inspect-transcript.txt` | `session:inspect` 的概况（Server 眼里的状态）、item、记录。 |
| `detail.json`、`thread.json`、`show.json`、`worker-<名字>.txt` | `coordinator-bench` 的全貌、Thread 全文、最近的 batch 和尝试、Worker 的 item。 |
| `logs/` | `stack.log` 整份；Server 和 Dispatcher 日志从 kill 前 10 秒起的切片。 |
| `versions.json` | claude、Agent SDK、Bun 的版本。 |

## 注意

- `server kill` 之后 Dispatcher 的重连退避最长约 30 秒，所以 Dispatcher 回来的时刻可能晚于 `start` 一阵（看 `start.txt`）。
- 停机期间脚本读不到 Coordinator，时间线里只有 `poll-unreachable`；这段时间 claude 在做什么，看 `calls.md` 里 `during` 阶段的行。
- 每次运行都新建一个仓库、项目和 Coordinator，同一个 stack 可以连着跑多次；跑之间不用重启 stack。别人也在用真实 claude 时，不要连跑。
- 第 5 期做完后用同一个脚本再跑一轮，对比两边 `result.json` 和 `calls.md`。
