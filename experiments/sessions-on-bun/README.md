# 实验：会话包在 Bun 上直接运行，Server 迁到 Bun

`kb/plans/2026-12-07-runtime-layering/` 第 3 期（`sessions-on-bun-spike.md`）的九个问题。结论和决定设计的数字在 `kb/notes/2026-12-07-runtime-layering-spike-results.md`。

不是产品代码：两个子目录都只按相对路径引用仓库里的 `apps/`、`packages/`，不改它们。

| 子目录 | 问题 | 怎么准备、怎么重跑 |
|---|---|---|
| `sessions/` | Q1 两种 SQLite 接法，Q3 直接调 driver 的对照，Q4 走不到的代码，Q7 一个进程里的 Coordinator | `sessions/README.md`：不装依赖，用仓库根目录装好的；跑脚本加 `pnpm --ignore-workspace`。`q7`、`q7:plain` 会运行真实的 claude（Sonnet、带上配置的代理） |
| `server/` | Q2 测试搬到 `bun test`，Q5 系统 SQLite，Q6 落盘耗时，Q8 Server 绑 Node 的几处，Q9 打包大小 | `server/README.md`：在子目录里 `pnpm install --ignore-workspace`；Q5 要 live 库的只读副本，做完删掉 |

两个子目录各自的过程记录在 `私有归档·2026-12-07-rl-p3-sessions.md`、`私有归档·2026-12-07-rl-p3-server.md`。证据当时放在 `tmp/2026-12-07-runtime-layering/rl-p3-{sessions,server}/`，`tmp/` 不进版本库，没了就照子目录的说明重跑。
