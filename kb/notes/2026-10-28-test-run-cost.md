---
created: 2026-10-28
tags:
  - testing
  - vitest
  - storybook
  - playwright
  - performance
  - agents
---

# 测试跑得太频繁，机器过热：原因、测量和改法

10-28 下午机器温度飙高，查下来是测试跑得太频繁。这里记录查到的事实、每套测试的成本、为什么没有把故事迁到 happy-dom，以及改了什么。规则本身在根 `AGENTS.md`「开发」的「测试按改动跑」。

## 发生了什么

- **那一次**：会话 `604eca87`（17:09–18:41）自己跑了 34 次测试，它派出的 3 个子 agent 又跑了 24 次，两小时共 58 次，几乎全在无头 Chromium 里跑故事，主会话和子 agent 同时跑。其中 7 次是 Web 全量（每次约 5.5 分钟，几次首尾相接），其余是「改一点 → `vitest --project stories -t …` → 再改」，间隔 20–60 秒。
- **不是孤例**：扫了 10-21 到 10-28 全部 Claude 和 Codex 会话，最忙的 2 小时窗口：

  | 开始（本地时间） | 测试次数 | 同时在跑的会话 | 主要是什么 |
  |---|---|---|---|
  | 10-21 18:38 | 129 | 9 | Codex 反复跑各包全量（Server、协议、Dispatcher） |
  | 10-27 15:27 | 110 | 10 | 一条 Codex 会话 34 分钟跑了 24 次 Server 全量 |
  | 10-27 11:33 | 107 | 8 | 自我验收的 1 条 Claude 和 3 条 Codex 同时跑 |
  | 10-28 16:43 | 70 | 8 | 上面那一次 |

- **根因有三层**：
  1. 迭代时跑全量，或者全量通过后又跑一遍。
  2. 多个 agent 并行做一件事，各自都跑全量，几套叠在一起。
  3. 文档在往全量上引：根 `AGENTS.md` 写「测试：`pnpm test`（全部）」，`kb/docs/acceptance.md` 说根目录 `pnpm test`「约 1 分钟」（实际 6 分钟以上）。Vibench 自己的 Code Review、验收提示词只写「Run tests」，一个 Issue 的执行、Code Review、验收三条会话可能各跑一次全量。

## 每套测试跑一次的成本

10-28 在这台 10 核（4P+6E）的 Mac 上测，`/usr/bin/time -p`，当时负载约 4–5。CPU 秒是 user+sys。

| 测试 | 墙钟 | CPU 秒 | 平均占用 |
|---|---|---|---|
| Server 全量（1630 个，默认 worker 数） | 31.6 s | 181 | 约 5.7 核 |
| Server 全量（`maxWorkers: '50%'`） | 36.8 s | 157 | 约 4.3 核 |
| Web 故事全量（约 1000 个，Chromium） | 5.5–6 min | 约 116 | 约 0.3 核，大部分时间在等 |
| Web `pnpm test`（逻辑和全部故事，2567 个） | 358 s | 147 | 约 0.4 核 |
| Web 故事，旧写法 `-t '页面/Issue '`（38 个） | 13.6 s | 14.1 | 准备阶段占 40% |
| Web 故事，新写法 `STORIES=IssuePage`（同样 38 个） | 11.4 s | 7.4 | 准备阶段占 4% |
| Web 逻辑测试 | 2.4 s | 10 | |
| Dispatcher（bun） | 72 s | 18 | 基本在等计时器 |
| CLI（bun） | 25 s | 5 | |

- 故事全量那一行来自 10-27 自我验收时的一次 `time` 记录（`tmp/self-acceptance/sa-web/stories-run1.time`）。Chromium 的子进程可能没算全，这个数偏保守。
- 根目录 `pnpm test` 是先跑 `deploy/test`，再 `pnpm -r test`，后者最多 4 个包同时跑，Server、Chromium 和 bun 叠在一起。
- 旧写法的问题：`test/stories.test.tsx` 用 eager 的 `import.meta.glob` 一次加载全部 53 个故事文件，`-t` 只跳过执行，每次照样让 Vite 编译整个应用。

## 为什么不把故事迁到 happy-dom

- **收益有限**：一次全量里 CPU 的大头是 Server 的 Node 测试，故事主要是墙钟长。改在 Node 里跑，故事会按文件分到多个 worker 并行，墙钟变短，CPU 峰值反而可能更高（推测，没有实测）。
- **代价大**：53 个故事文件里 38 个用了 `toBeVisible`/`toHaveStyle`（691 行），27 个用了布局尺寸（152 行）。happy-dom 不算布局，Tailwind v4 的响应式 CSS 在它里面也不可靠，这些断言会变成恒真或者要重写。Radix、dnd-kit、react-resizable-panels、text-annotator 还要补兼容代码。
- 能直接搬过去的只有 `answer-busy.test.tsx` 和 `timeline-consumers.test.tsx`（纯 hook 测试），都很小，没搬。
- 每个故事文件一个测试文件（Storybook 官方 `@storybook/addon-vitest` 的做法）能用上 `vitest related`，但每个文件单独起页面会让全量的总开销更大，而且单独跑时更容易碰到懒加载的占位（`kb/docs/storybook.md`「不要写依赖运行顺序的查询」），这次没做。

## 改了什么

- **规则**：根 `AGENTS.md`「开发」：迭代时只跑相关的测试文件，收尾时改到的包各跑一次全量，失败只重跑失败的文件，同一时刻只有一个全量，并行的 agent 只由收尾的那一个跑全量，Code Review 和验收不重跑做事的会话已经跑过的全量。`kb/docs/storybook.md`、`kb/docs/acceptance.md`、`apps/web/AGENTS.md`、`apps/server/AGENTS.md` 的命令和耗时同步改了。
- **按需加载故事**：`STORIES=<路径的一部分>[,…] pnpm test:stories` 只加载选中的故事文件（`apps/web/test/story-filter.ts`，规则由 `test/story-filter.test.ts` 守着）。对不上任何文件的一项直接报错，不会悄悄少跑。Web 另加了 `pnpm test:logic`。
- **Server 只用一半的核**：`apps/server/vitest.config.ts` 的 `maxWorkers: '50%'`，单次慢约 5 秒，几套叠在一起时不会把核全部占满。
- **没做**：给重的测试命令（根目录 `pnpm test`、全部故事、Server 全量）加一把全机共享的锁，让几个 agent 的全量排队而不是叠在一起。锁写在包脚本里，对 Claude 和 Codex 都有效；先看规则本身的效果，不够再做。

## 怎么复查

扫描脚本和这次的测量日志在 `tmp/2026-10-28-test-run-cost/`（不进仓库）：

```bash
cd tmp/2026-10-28-test-run-cost
mise exec -- node scan-test-runs.ts 7                  # Claude 会话：每条会话跑了哪几类测试、多少次
mise exec -- node scan-codex-test-runs.ts 7            # Codex 会话
{ EVENTS=1 mise exec -- node scan-test-runs.ts 7 2>&1 >/dev/null; EVENTS=1 mise exec -- node scan-codex-test-runs.ts 7 2>&1 >/dev/null; } | mise exec -- node peak-window.ts   # 最忙的 2 小时窗口
mise exec -- node scan-test-runs.ts 7 <会话 id 前缀>     # 一条会话的每次运行
```

脚本按命令文本归类，Codex 的归类比较粗（各包全量和 bun 测试算成一类），只适合看趋势。

## 11-11 复查

规则没有被遵守：做事会话收尾仍要 37–48 分钟测试，验收会话 20–47 分钟。原因和改法见 [测试耗时分析](2026-11-11-test-time-analysis.md)，之后按 `kb/plans/2026-11-11-test-slimming/index.md` 把测试分层，也加上了这里没做的那把全机锁（`scripts/test-run.ts`）。
