---
created: 2026-11-11
tags:
  - testing
  - storybook
  - acceptance
  - agents
  - performance
---

# 测试和验收为什么这么慢：11-11 的会话复盘

10-28 那次（`kb/notes/2026-10-28-test-run-cost.md`）收紧了规则，但两周后做事会话和验收会话仍然把大部分时间花在测试上。这次复盘了 live 上的 #56、#58 两条做事会话和近 10 天经 herdr 启动的 Codex 验收会话，并盘点了全部测试。结论是：时间几乎全花在反复跑和改动无关的大套件上，真正发现问题的是一分钟左右的 Server 测试和用真实 claude 做的走查。改法见 `kb/plans/2026-11-11-test-slimming/index.md`。

## 做事会话：改代码 10 分钟，测试 40 分钟

| 会话 | 总时长 | 改代码 | 测试 | 时间去哪了 |
|---|---|---|---|---|
| #56 会话栏折叠（标题提到 #55；#55 本身是 3 分钟的只读排查，没跑测试） | 73 分钟 | 约 10 分钟 | 48 分钟 | 自己把范围扩到整个 `features/workbench/`（429 个故事）；Web 全量 9 分钟；输出被 `\| tail -25` 截掉，为看失败名单又跑一遍全量；7 个失败都在另一个 agent 正在改的文件里，又去重跑想证明不是自己的问题 |
| #58 新建 Issue 记住选择 | 121 分钟，其中 73 分钟等用户回答 | 9 分钟 | 37 分钟 | 带上另一个 agent 刚写的 `Sidebar` 故事，它在 `waitFor` 里写 DOM，MutationObserver 无限循环，vitest 不会超时，卡了约 22 分钟；最后按旧规则跑了 Server 全量和 Web 全量 |

- 两条会话的首条消息只有 Issue 正文，Vibench 没有要求任何测试。测多少完全由文档和模型自己决定。
- 根 `AGENTS.md` 的测试规则在 03:11Z 改过（9a879207），两条会话都在这之前启动，读到的是旧规则。会话中途改规则，正在运行的会话看不到。
- 子文档没跟着改：`apps/web/AGENTS.md` 写「`pnpm test` … 只在收尾跑一次」，`kb/docs/storybook.md` 写「收尾时 `pnpm test` 全部通过」「改了共用部分就直接跑全部」。#58 改了假 Server，正好用上最后一句。

## Codex 验收：一般 30–60 分钟，测试占 20–47 分钟

| 会话 | 任务 | 时长 | 测试耗时 | 怎么拖长的 |
|---|---|---|---|---|
| 01a1c6d4 | 配色二期（ts-p2-acc + r1） | 56 分钟 | 约 47 分钟 | 根目录全量两次停在 Dispatcher 偶发用例，剩下的包逐个补跑；初验在 Node 26 上跑，复验整轮重跑 |
| 01a1beb0 | To Merge | 64 分钟 | 约 24 分钟 | 根目录全量中途停下，补跑 19 分钟；真实走查 34 分钟，找出了问题，这部分值得 |
| 01a1bfb8 | 会话类型（ska） | 56 分钟 | 约 20 分钟 | Server 测试 1 分钟就找出 13 条旧断言和一处回归；Web、e2e 全量 17 分钟，e2e 没找出任何问题 |
| 01a1c630 | 配色一期（ts-p1-acc + r1） | 34 分钟 | 约 26 分钟 | 返工只改了测试和故事，但按「动到 `src/storybook/` 就重跑全部」又跑了 Web 级全量三次 |
| 01a1c880 | 灯跟分类（ts-lamp-acc），小改动 | 32 分钟 | 约 20 分钟 | 先跑 334 个故事，再跑包含它们的 Web 全量；同一个死循环故事卡了 17 分钟 |
| 01a1c5b6 | dsap-c | 28 分钟 | 约 23 分钟 | 补跑脚本 19 分 45 秒 |
| 01a1c400（对照） | sm-b | 42 分钟 | 约 8 分钟 | brief 写明「复用已有全量结果」，agent 照做 |

- **全量被写成验收的第一步。** 协调者的 brief 不管改动大小都写「Web 全量」或「根目录全量」，同时规定全量只由验收跑（来源之一是协调者自己的 memory）。`acceptance.md` 里「已有同一版本的有效结果不重复跑」因此用不上。唯一快的一条，恰好是 brief 明确写了复用。
- **根目录 `pnpm -r test` 一个包失败就整体退出。** Dispatcher `codex-transport` 的「invalid RPC envelopes」（8 次真实起进程塞在默认 5 秒的时限里）在负载下经常失败。近 10 天有 27 条 Codex 会话碰到中途退出，17 条提到这条用例。每次约 3.5 分钟停下，逐个包补跑又要约 19 分钟。协调者把「逐个补跑」写进了复验规则，用例一直没修。
- **Codex 的 shell 不经过 mise**，默认用 Node 26，`acceptance.md` 只有一句「确认运行时」。
- **`kb/docs/acceptance.md` 有 114KB、744 行**，Codex 要分 6–8 次读完。开头就要求 brief 写出截图矩阵、独立核对方式，并区分 Claude/Codex、空闲/工作中重启；截图要手机加桌面、浅色加深色都拍。这是大型分期验收的做法，现在小验收也照做。
- Vibench 产品内置的验收提示词（`apps/server/src/domain/prompts.ts` 的 `ACCEPTANCE_PROMPT_DEFAULT`）已经写了复用结果、只在被要求时完整走查，问题不在产品提示词。

## 测试的构成（11-11，取自已有日志）

| 部分 | 测试数 | 墙钟 | 说明 |
|---|---|---|---|
| Web | 4360，其中故事 1775 个（75 个文件） | 约 9 分钟 | 故事占 480–530 秒；1677 个故事有自己的 play，94 个是换主题或尺寸重跑别人的 play，只有 4 个没断言 |
| e2e（默认，不带真实 Agent） | 247 | 约 9 分钟 | 6 个托管和隧道的浏览器文件占 533 秒，一轮构建托管 Web 51 次 |
| deploy/test | 49 | 127 秒 | 在其他包之前串行跑 |
| Dispatcher | 531 | 70–87 秒 | 有偶发失败的用例；`install` 等满真实的 10 秒，`event-store` 写 1200 个 8 KiB 事件 |
| Server | 2494 | 67 秒 | |
| relay | 51 | 32 秒 | `resources.test.ts` 一个就占约 30 秒 |
| cli、packages | 913 | 约 23 秒 | |

- 根目录 `pnpm test` 理论上要 11–12 分钟，加上中途退出后的补跑，实际常常 20 分钟以上；Web 全量 9 分钟已经接近 Bash 工具 10 分钟的上限。
- 故事 3.8 万行、假 Server 1.5 万行，10-28 以来故事加了 2.1 万行。另有 20 多个 `fake-*.test.ts` 在测假 Server 本身。
- Server 的 `migration.test.ts`（71 个测试）大部分在核对早已在 live 执行过的迁移的回填。

## 根因

1. **展示型的东西在日常测试里。** 每个界面状态都要写故事和断言（根 `AGENTS.md`「Web 的状态用 Storybook 验收」），故事数量随功能线性增长，而代码改得比故事快，很多故事是设计过程留下的。
2. **全量没有分层。** 默认的 `pnpm test` 包括故事、托管浏览器检查、构建、deploy，无论改了什么都一起跑。
3. **全量很脆。** 一个偶发用例让整轮退出，卡住的故事没有超时，输出不落盘，看不到失败就只能重跑。
4. **规则散在多处、彼此矛盾**，最具体的那份赢：根 `AGENTS.md`、`apps/web/AGENTS.md`、`storybook.md`、`acceptance.md`、协调者的 memory 和 brief 各说各的。
5. **共用工作区。** 几个 agent 同时改同一个 checkout，范围越大的测试越容易被别人改了一半的代码拖住。

## 复查

脚本和每条会话的时间线在 `tmp/2026-11-11-test-slimming/`（不进仓库）：

```bash
cd tmp/2026-11-11-test-slimming
mise exec -- node session-timeline.ts <claude transcript.jsonl> summary   # 一条 Claude 会话的阶段用时和测试命令
mise exec -- node codex-sessions.ts acc                                    # 近期 Codex 验收会话汇总
mise exec -- node codex-narrative.ts <rollout 文件>                         # 一条 Codex 会话按时间还原
mise exec -- node story-census.ts                                          # 每个故事文件的故事数、play 数、expect 数
```

10-28 的扫描脚本（`tmp/2026-10-28-test-run-cost/scan-test-runs.ts`、`scan-codex-test-runs.ts`）可以统计每条会话跑了几次测试，用来对比改动前后。
