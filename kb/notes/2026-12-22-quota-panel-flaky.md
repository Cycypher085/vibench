---
created: 2026-12-22
tags:
  - testing
  - flaky-tests
  - storybook
  - web
status: used
used_in:
  - apps/web/vitest.config.ts
  - kb/docs/storybook.md
---

# 额度面板的故事偶发关不上：别的测试文件把真鼠标留在了面板的位置

给接手修这条偶发失败的人：`CoordinatorQuota.stories.tsx` 的 `Panel` 故事为什么在整组里偶尔失败、单独跑总是通过，怎么确定地复现，该改哪里。这是 T57 的限时排查（只查不改），按[方案](../plans/2026-12-22-parked-failures.md)做。

## 结论

- **查到了，有确定的复现。原因在测试的跑法，不在产品，也不在这条故事本身。**
- 整组故事（`pnpm test:stories` 不带 `STORIES`）除了 `test/stories.test.tsx`，还跑 `test/` 下所有 `.test.tsx`，其中 37 个文件用真鼠标（`vitest/browser` 的 `userEvent`）。这些文件排着队共用浏览器页面，上一个文件把真鼠标留在哪里，下一个文件开始时它还在那里。
- 故事用的是模拟事件（`storybook/test` 的 `userEvent`），不会移动真鼠标。真鼠标要是正好留在额度面板出现的范围里，面板一出现，Chromium 就给面板发一次真的「鼠标进来了」。产品在这时取消「准备关上」的计时，这是对的：鼠标在面板里就该留着。故事随后等面板关上，等不到。
- 单独跑（`STORIES=CoordinatorQuota`）只有 `stories.test.tsx` 一个文件，真鼠标从没动过，所以总是通过。
- 12 月 17 日那两次失败是不是这个原因，是推断，证明不了：日志里没有鼠标位置。对得上的有四样：报错一样，面板的状态一样（`data-state="open"`，完全开着，不是正在关），耗时对得上（见下），单独跑通过。

## 已修（T67，2026-12-22）

- 故事和别的浏览器测试分到了两个浏览器实例，各用各的页面。没有另立 project：同一个 project 里的两个实例共用一个 Vite 服务，`--project stories` 也照样两边都选上，命令和跑整组的脚本不用改。
- 两边确实不共用页面。下面的 A、B 先后跑，改前 B 失败、收到 8 个真鼠标事件，改后 B 通过、收到 0 个。真正的 `stories.test.tsx` 接在 A 后面跑，`Panel` 也是改前失败、改后通过。
- 正式的回归测试有两处：`test/stories-page.test.ts` 问 Vitest 哪些文件共用页面，故事那一边只能有 `stories.test.tsx`，而且每个测试文件都正好跑一次，随 `pnpm test` 跑，0.6 秒，不开浏览器；`stories.test.tsx` 的第一条在故事的页面里查有没有真鼠标，有就直接报出来。
- 更正：下面说的 37 个文件是引用了 `vitest/browser` 的，多数只用它改窗口大小。真的动鼠标的（用它的 `userEvent`）是 14 个。结论不变。
- 代价是多开一个 Chromium 和一页。测试机整组：改前 3 分 11 秒、3 分 19 秒，改后 3 分 13 秒；原来的 729 条一条不少，多了上面那 1 条。CPU 改前 226、256 秒，改后 316 秒，各只有一两次，改后那次机器也更忙（负载峰值 42.6）；本机小范围对照两轮（56、65 秒对 60、61 秒）看不出差别。
- 要重跑 A、B 的顺序，用 `VITEST_MAX_WORKERS=1`，B 要放在 `stories.test.tsx` 里或者临时加进故事那个实例的 `include`。

## 失败的是哪一步

故事里有两次「等面板关上」：第一次在鼠标移开之后，第二次在按 Esc 之后。报错的堆栈只指到共用的那一行，分不出是哪次。耗时能分出来：

| 那次运行 | 前一条故事（只渲染） | `Panel` 失败时 | 第一次关不上该是 | 第二次关不上至少 |
|---|---|---|---|---|
| 12-17 11:53 | 220 ms | 1494 ms | 约 220 + 150 + 1000 = 1370 ms 起 | 约 1800 ms |
| 12-17 09:28 | 388 ms | 1581 ms | 约 388 + 150 + 1000 = 1540 ms 起 | 约 1900 ms |

150 ms 是停上去到打开的延时，1000 ms 是等待的时限。同一组里 `Panel` 通过时用 820 到 1160 ms，走到第二次等待要 600 ms 以上，再加 1000 ms 远超记录到的耗时。所以两次都是**第一次**：鼠标移开后面板没关。

## 确定的复现

两个临时测试文件，在 `tmp/2026-12-22-quota-panel/`，没有提交：

- `tmp-quota-a-parker.test.tsx`：只把真鼠标移到 x=988、y=182（面板出现的范围是 x 807–1168、y 40–324），别的不做。
- `tmp-quota-b-story.test.tsx`：像 `stories.test.tsx` 那样跑 `Panel` 故事，自己不碰真鼠标，另外记下跑的过程中收到的真鼠标事件。

在 `apps/web` 里先后跑这两个文件（`pnpm test:stories <两个文件> --no-file-parallelism`，约 4 秒）：

```
A 里看到的鼠标移动：真 988,182
 ✓ tmp-quota-a-parker.test.tsx > A 别的文件把真鼠标留在 x=987 y=180 173ms
B 结果：失败 expected <div data-side="bottom" …(9)>…(1)</div> to be null
B 里看到的真鼠标事件 8 个：pointerover 988,182 在 body. | pointerout 988,182 在 body. | pointerover 988,182 在 div.min-h-0 flex-1 overf | …
```

报错和 12 月 17 日的一字不差。顺序反过来（先跑 B）时 B 通过，收到的真鼠标事件是 0 个。

同一个文件里也验过（`tmp-quota-park.test.tsx`，约 10 秒）：真鼠标没动过，故事通过；真鼠标停在面板中间，故事失败，面板 `data-state=open`；真鼠标移到空白处，故事又通过。

Vitest 有缓存时按上次的耗时排文件，B 会排到前面。要让 A 先跑，先删掉 `apps/web/node_modules/.vite/vitest/*/results.json`（没有缓存时按文件大小排，A 更大）。

## 为什么是偶发

哪个文件排在 `stories.test.tsx` 前面、它最后把鼠标留在哪里，每次运行不一样：文件并行跑，谁先空出页面谁接下一个。只有鼠标正好留在右上角那一块才失败。**是哪一个文件留的，没有查出来**，日志里不记哪个页面跑了哪个文件。

## 没做的和建议

- 没改任何产品代码，也没改故事文件。故事里没留记录点：已经有确定的复现，不需要。
- 建议另开一个修复 Task。问题不只在这一条故事：任何用模拟鼠标检查「移开就关」「停上去才开」的故事，都会被留下的真鼠标干扰，只是别的故事还没撞上。所以改跑法，不改这一条故事。两个做法：
  - **让故事和用真鼠标的测试分开两个浏览器页面**（推荐）：`apps/web/vitest.config.ts` 里 `stories` 这个 project 只收 `test/stories.test.tsx`，其余 `.test.tsx` 另立一个 project。故事所在的页面真鼠标从不移动。要一起改根目录跑整组的脚本，确认两个 project 都还在 `pnpm test:remote stories` 里。两个 project 是不是真的各用各的页面，我没有验过，修的人先用上面两个临时文件确认。
  - **每条故事开跑前把真鼠标移到固定位置**：改动只在 `test/stories.test.tsx`。但页面上任何位置都可能有东西，左上角就有带提示的按钮，移过去可能让每条故事都多开一个提示，不彻底。
- 修完的验证：上面 A、B 两个文件先后跑，B 通过。这两个文件可以改成正式的回归测试。
- 我做的这几次运行一共占 CPU 26 秒（10.0、7.8、3.9、4.4 秒），都在开发机上，一次一组。

## 相关

- 表：[偶发的测试失败](../flaky-tests.md)里这条故事的那一行
- 故事：`apps/web/src/pages/CoordinatorQuota.stories.tsx`
- 取消关闭计时的地方：`apps/web/src/components/use-hover-open.ts`（`content.onPointerEnter`）
- 整组收哪些文件：`apps/web/vitest.config.ts` 的 `stories` project
- 失败日志：`tmp/test-runs/stories-20261217-115329.log`、`tmp/test-runs/stories-20261217-092849.log`；当时在别的 worktree 里的现场拷到了 `tmp/test-runs/2026-12-17-remote-test-t95/`
- 这次的运行输出：`tmp/2026-12-22-quota-panel/run1-parked.log`、`run4-two-files.log`
