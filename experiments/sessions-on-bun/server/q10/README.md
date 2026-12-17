# Q10：Server 的全部测试在 `bun test` 下跑一遍（第 4 期步骤 1）

结论、分类和对 Server 窗口的估计在 `私有归档·2026-12-07-rl-p4-bunrun.md`。原始输出（每个文件的控制台输出、jsonl、junit）在 `tmp/2026-12-07-runtime-layering/rl-p4-bunrun/`，不进版本库：里面带迁移名等旧词，会挡住术语检查。

不改仓库：测试跑在仓库的镜像里（`../lib/mirror.ts`，或 `fixes.ts` 从 git 解出的一份）。

## 跑法

```bash
cd experiments/sessions-on-bun/server
pnpm install --ignore-workspace          # 比第 3 期多一个 ws-real（npm:ws，见下）
R=<证据目录>
bun q10/run.ts <repo> $R/work $R/results asis                    # 原样
bun q10/run.ts <repo> $R/work $R/results shim                    # 第 3 期的兼容层 lib/vitest-shim.ts
bun q10/run.ts <repo> $R/work $R/results fixes --tag all --commit <提交> \
  --fixes ws,tls --preload $PWD/q10/preload-checkpoint.ts         # q10/shim.ts 加实验性的修补
bun q10/summarize.ts $R/results asis shim fixes-all
bun q10/ws-alias.ts builtin|alias ; node q10/ws-alias.ts alias   # Bun 内置的 ws 与 npm 的 ws 对照
```

`run.ts` 一个文件一个 `bun test --timeout 10000` 进程，默认 2 个并发，每个文件限 240 s（超时杀整个进程组），junit 取每个用例的结果，一个文件一行写进 `<tag>.jsonl`；中断后重跑会跳过已有的文件。

`fixes` 模式（`fixes.ts`）：`apps/server` 除 `node_modules` 外全部从 `--commit` 解出真文件（不用工作区：别的 agent 正在改；也不留指回仓库的软链：db-tools 的测试会顺着 `MIGRATIONS_DIR` 往旁边写迁移），测试改从 `q10/shim.ts` 引入，再按 `--fixes` 改：

| 修补 | 代替的是 | 做法 |
|---|---|---|
| `ws` | M5、M6、M9，以及测试里本机 Dispatcher 的 owner socket | `src/`、`test/` 里所有 `from 'ws'` 改成 npm 的 ws（`ws-real`，即 Dispatcher 的 `ws-unix` 那种别名） |
| `tls` | M7 | `runtime.ts` 改看 `encrypted` |
| `--preload q10/preload-checkpoint.ts` | M4 | 每个 `DatabaseSync.close()` 之前先 `journal_mode = DELETE`（失败退回 `wal_checkpoint(TRUNCATE)`）；`Q10_CLOSE=checkpoint` 只做 checkpoint |

## 文件

| 文件 | 做什么 |
|---|---|
| `run.ts`、`summarize.ts` | 跑和汇总 |
| `shim.ts` | `lib/vitest-shim.ts` 之外还缺的：惰性的 `rejects`/`resolves`（M10 不用改测试）、`afterAll` 的第二个参数 suite、超过 2³²−1 ms 的 `advanceTimersByTime` 分步 |
| `fixes.ts`、`preload-checkpoint.ts` | 第三遍的修补，见上 |
| `ws-alias.ts` | Bun 内置 ws 和 npm ws（经别名）各项选项的对照：`maxPayload` 两端、`handshakeTimeout`、握手中 `terminate()`、被拒的升级、`followRedirects: false`、`createConnection`、失败连接的 error 次数 |
