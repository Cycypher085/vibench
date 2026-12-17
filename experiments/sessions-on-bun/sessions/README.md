# 会话包在 Bun 上直接运行（Q1、Q3、Q4、Q7）

`kb/plans/2026-12-07-runtime-layering/sessions-on-bun-spike.md` 的四个问题。结论见 `私有归档·2026-12-07-rl-p3-sessions.md`，证据在 `tmp/2026-12-07-runtime-layering/rl-p3-sessions/`（不进版本库）。同级的 `../server/` 是 Q2、Q5、Q6、Q8、Q9。

## 准备

不用装依赖：脚本按相对路径引用仓库里的包（E3），drizzle 从 `packages/sessions/node_modules` 引入，和包自己用的是同一份（pnpm 的软链指向同一个真实路径，`packages/coordinator` 也是）。Hono 从 `apps/server/node_modules` 引入。所以仓库根目录先 `pnpm install` 过即可。

在本目录跑 `package.json` 里的脚本时加 `--ignore-workspace`，免得 pnpm 认到仓库根的 workspace：

```bash
cd experiments/sessions-on-bun/sessions
mise exec -- pnpm --ignore-workspace run <脚本>
```

## 脚本

| 脚本 | 问题 | 做什么 | 花额度 |
|---|---|---|---|
| `q1`（`bun q1-sqlite.ts`）、`q1:node` | Q1 | 两种 SQLite 接法（`node:sqlite` + `drizzle-orm/node-sqlite`、`bun:sqlite` + `drizzle-orm/bun-sqlite`）各开内存库、从 schema 建表；查事务（提交、回滚、嵌套 savepoint）；`createSessions` 开会话、送输入、喂一个回合、停。`q1:node` 是 Node 24 下的对照 | 否 |
| `types` | Q1 | 两种 drizzle 库能不能不经转换赋给 `SessionsDb`（`types/q1-types.ts`） | 否 |
| `q3`（`bun q3-parity.ts [录制名…]`） | Q3、Q1 | 11 份录制各跑四遍：经 FakeRunner + FakeDevice（现在的网关替身）和经本地 runner（`lib/local-runner.ts` 调 `SessionManager`），各用两种 SQLite；比较交给使用者的事件、item、输入状态、发出的命令。`Q3_BREAK=n` 在本地那边丢掉第 n 个事件，看对照能不能发现；`LOCAL_DELIVER=macrotask` 换交付方式 | 否 |
| `q3:race` | Q3 | 用 Dispatcher 测试的 `FakeDriver`（和 SDK 一样在 open 里就发 `started`）确定地复现同步交付丢第一条输入的竞态 | 否 |
| `q4` | Q4 | `q4-replay.test.ts`（11 份录制，`Q4_SIDE=gateway` 换成网关那边）加 `q4-scenarios.test.ts`（8 个本地 runner 也会遇到的场景）带覆盖率跑 | 否 |
| `q7:plain` | Q3 | 真实 claude（Sonnet、走代理）开一条普通会话，送一句，等 `turn_ended`，停 | 是 |
| `q7` | Q7 | 一个进程里 `createSessions`（本地 runner、真实 Claude driver）加 `createCoordinators`，Hono 挂 `/mcp/:id/router` 和 `/worker`，开一个 Coordinator、说一句、等 Router 回复。`LOCAL_DELIVER=sync` 复现竞态对 Router 的影响 | 是 |

## 安全

- 真实的 claude 只在 `q7`、`q7:plain`：代理取 `VIBENCH_CLAUDE_PROXY`，否则只读 `~/.vibench.dev/dispatcher.toml` 的 `claude_proxy`（`apps/dispatcher/test/support/claude-proxy.ts`），取到 `none` 就拒绝运行。模型固定 `claude-sonnet-5-5`。
- Vibench 根目录是本次运行在 `tmp/…/q7/<运行>/home` 下的临时目录，不写 `~/.vibench`、`~/.vibench.dev`。
- 进程只由 driver 停自己起的（结束时 `shutdownAll`），不按命令行找进程。

## 文件

| 文件 | 内容 |
|---|---|
| `lib/db.ts` | 两种接法开库建表 |
| `lib/host.ts` | 和包测试的 `rig()` 一样的 host，库和 runner 由外面给 |
| `lib/local-runner.ts` | 本地 runner：`SessionManager` + 不落盘的 `EventLog`，`attach` 做 Server 连上设备时做的事（`reconcile`、welcome、`deviceReady`）；事件交付分 `sync` / `microtask` / `macrotask` |
| `lib/replay-driver.ts` | 回放用的 driver：Dispatcher 测试的 `FakeAgentSession`，不自己发 `started`；录下的协议事件转回 driver 事件 |
| `lib/parity.ts` | Q3 的两边和逐字段比较 |
| `lib/world.ts` | Q4 场景用的本地环境（含整个进程重启） |
