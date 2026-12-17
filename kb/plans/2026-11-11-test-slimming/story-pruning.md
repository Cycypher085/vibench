---
created: 2026-11-11
tags:
  - testing
  - storybook
  - web
---

# 故事精简：只留 6 个核心页面，其余全部删除

总 plan：`kb/plans/2026-11-11-test-slimming/index.md`。先读它的「新的测试约束」和「文件归属」。

## PRD

### 背景

Web 有 75 个故事文件、1775 个故事、约 7650 条断言，故事代码 3.8 万行，假 Server 1.5 万行，另有 20 多个测试专门测假 Server 本身。规则要求每种界面状态都写故事和断言，所以故事随功能一起膨胀。可是代码改得比故事快，很多故事是设计过程留下的、早已过时。跑一遍全部故事要 8–9 分钟，故事断言一坏，开发和验收就会被拖住几十分钟。

### 目标

UI 测试只剩核心页面的少量故事，在 Chromium 里过一遍，2 分钟内跑完。其余故事和为它们准备的代码全部删除。

### 功能与交互

- **保留 6 个页面**，每页 3–5 个故事，合计不超过 30 个：

  | 页面 | 故事文件 | 保留什么状态（举例，按页面实际挑最常见的） |
  |---|---|---|
  | 首页 | `src/pages/HomePage.stories.tsx` | 有待处理的事项；什么都没有 |
  | 项目页 | `src/pages/ProjectPage.stories.tsx` | 有 Issue 的项目；空项目 |
  | Issue 页 | `src/pages/IssuePage.stories.tsx` | 会话在工作；等你回答或审阅；已结束 |
  | 新建 Issue | `src/pages/IssueFormPage.stories.tsx` | 空表单；填好待启动 |
  | Workbench | `src/pages/WorkbenchPage.stories.tsx` | 桌面视口，打开一个 Issue |
  | Plan 审阅 | `src/pages/PlanReviewPage.stories.tsx` | 一版有批注的 plan |

- 每个故事的 play 只确认页面打开了、关键内容在（等到主要内容出现，1–3 条断言）。不点按钮走流程，不断言发了什么请求，不测时间和动画。
- 其他故事文件全部删除，包括组件、部件、托管页面、设置页这些。
- Storybook 本身照常可用：`storybook` 组里能打开这 6 个页面的故事、截图。
- 只有被删掉的故事守着的交互行为：
  - 背后的逻辑在一个函数或 hook 里：给它补一个单元测试。
  - 纯视觉的：不再守。
  - 两种情况都列进报告。

### 不做的事

- 不改页面本身的代码和样式。
- 不重写假 Server，只删掉不再被用到的部分。
- 不改根 `AGENTS.md`：测试规则由「测试分层」那一期统一改。

### 验收标准

- [ ] 只剩上表 6 个故事文件，故事合计不超过 30 个，`pnpm --dir apps/web test:stories` 在 2 分钟内通过。
- [ ] 测假 Server 本身的测试已删除；Web 剩下的单元测试（`pnpm --dir apps/web test`）通过。
- [ ] 不再被引用的场景、假数据和辅助代码已删除，Web 的类型检查通过。
- [ ] `kb/docs/storybook.md` 不超过 80 行；`apps/web/AGENTS.md`、`apps/web/DESIGN.md`、`kb/docs/web/*.md` 里不再提到已删除的故事。

## Tech Design

### 现状

- 故事文件在 `apps/web/src/**/*.stories.tsx`。`test/stories.test.tsx` 用 `import.meta.glob` 把每个故事变成一个测试，`STORIES=` 过滤由 `test/story-filter.ts` 实现。
- 假 Server 和故事数据在 `src/storybook/`：`fake-server/`、`fake-server.ts`、`scenes/`、`scenes.ts`、`fixtures.ts`、`agent-fixtures.ts`、`data/`、`segments.ts`、`waiting-stories.ts`、`clock.ts`、`route.ts`、`runtime.ts`、`viewport.ts`。`.storybook/` 里有 `fake-runtime.ts`、`page-sandbox.ts`、`vitest.setup.ts` 等。
- `apps/web/test/` 里有 20 多个 `fake-*.test.ts` 在测假 Server 本身。另有一些真正的逻辑测试（如 `board.test.ts`、`home.test.ts`、`workbench.test.ts`）从 `src/storybook/` 借场景当测试数据。
- 每个故事文件的故事数、play 数、断言数可以用 `mise exec -- node tmp/2026-11-11-test-slimming/story-census.ts` 查看。

### 方案

先删，再让剩下的能编译、能跑：

1. 删除 69 个故事文件；6 个保留的文件重写成 3–5 个故事。
2. 用类型检查和 grep 找出不再被引用的场景、数据、辅助代码，删除。
3. 删掉测假 Server 的测试。
4. 处理借场景当数据的逻辑测试。
5. 改文档。

关键决策：

- **保留的故事文件是重写，不是在原文件里挑**。原文件里的 play 大多是长的交互流程，挑出来还是要改。
- **假 Server 只删死代码，不重构**。页面加载时会调用很多接口，删接口处理容易让留下的页面打不开，不值得。

### 逻辑变动

- **开始前确认没人在改 `apps/web`**：`git status --short apps/web` 为空才开始。不为空说明别的 agent 还在改，等它提交，或者问协调者。
- **故事文件**：
  - `git rm` 掉 6 个以外的 `*.stories.tsx`。
  - 6 个保留的文件按 PRD 重写：数据用现有的场景（world），play 只用 `findBy…` 等主要内容出现，再加 1–3 条 `expect`。
  - 视口沿用页面原来的设定：Workbench 用桌面，其余用手机。
  - 读「今天」或日期的故事，用 `src/storybook/clock.ts` 的 `atNoon` 和 `noonClock` 固定时间，避免过了午夜就失败。
  - 不在 `waitFor` 里改 DOM：曾经造成 MutationObserver 死循环，vitest 也不会超时。
- **`src/storybook/`**：
  - 删掉之后没人 import 的文件和导出，用 `pnpm --dir apps/web typecheck` 加 grep 确认。
  - `waiting-stories.ts`、`segments.ts` 这类只给故事用的，没人用了就整个删掉。
  - `fake-server/` 只删确实没人调用的函数。
- **`.storybook/`**：只给被删故事用的装饰器和设置删掉，其余不动。
- **`apps/web/test/`**：
  - 删掉所有 `fake-*.test.ts`。
  - 删掉 `story-clock.test.ts`、`fake-server-reset.test.ts` 这类测故事基础设施的测试；被测的代码还在用、而且出过真问题的，可以留。
  - 保留 `story-filter.test.ts`：`STORIES=` 还在用。
  - 真正的逻辑测试从 `src/storybook/` 借场景当数据时：场景还在就不动；场景要删，就把它用到的那一小块数据挪进测试文件；没把握就留着那个场景。真正的逻辑测试一条也不删。
- **只被删掉的故事守着的行为**：用 `git grep` 看对应的逻辑有没有单元测试。
  - 有单元测试：直接删故事。
  - 没有，且逻辑在函数或 hook 里：补一个单元测试。
  - 纯视觉的：不补。
  - 都列进报告。
- **文档**：
  - `kb/docs/storybook.md` 重写，不超过 80 行，只写这些：
    - 读者和要回答的问题。
    - 6 个页面的故事各演什么。
    - 怎么打开：`storybook` 组，或者 `pnpm storybook -p <端口>`，用 `localhost`。
    - 怎么跑：`pnpm test:stories`，`STORIES=` 只跑一个文件。
    - 怎么截图：从 `/index.json` 取 id，打开 `/iframe.html?id=<id>&viewMode=story`。
    - 写故事的几条规矩：只给核心页面写；play 只确认打开了、关键内容在；不在 `waitFor` 里改 DOM；读日期的故事固定在中午。
    - 假 Server 和 world 在哪里，一两句话。
    - 原来逐个故事的目录全部删掉。
  - `apps/web/AGENTS.md`：
    - 测试命令改成：`pnpm test` 是逻辑测试；`pnpm test:stories` 是核心页面的故事；`pnpm test:build` 不变。
    - 删掉耗时，删掉「新加一种状态就加故事」这类规则，例如第 55 行「刷新前交接草稿」里加故事的那半句。
    - 「目录」表里 `src/storybook/`、`test/` 的说明跟着改。
  - `apps/web/DESIGN.md`、`kb/docs/web/*.md`：
    - 提到具体故事的句子：故事被删了就删掉那半句。
    - 用故事当规则来源的（「见 `xxx` 故事」）：改为指向代码或直接删。
- **编辑方式**：编辑后的格式化 hook 会重排 `apps/web` 里整个 `.ts`/`.tsx` 文件。改代码用脚本做精确替换；重写整个文件时用 shell 写入，让格式和周围的文件一致。`.md` 用编辑工具没问题。
- **提交**：
  - 按「删故事」「删假 Server 测试和死代码」「补的单元测试」「文档」分几次提交。
  - 一律用 `git commit -- <路径>`；删除用 `git rm` 之后再按路径提交。

### 实施步骤

- [ ] 确认 `apps/web` 没有别人未提交的改动。
- [ ] 跑一次 story-census，记下删除前的故事数，写进报告。
- [ ] 删除 69 个故事文件，重写 6 个保留的文件；`STORIES=<文件> pnpm test:stories` 逐个跑通。
- [ ] 删除不再被引用的场景、数据和辅助代码，类型检查通过。
- [ ] 删除测假 Server 的测试；处理借场景当数据的逻辑测试；`pnpm --dir apps/web test` 通过。
- [ ] 对只被删故事守着的行为，补必要的单元测试。
- [ ] 改文档。
- [ ] 收尾：`pnpm --dir apps/web test:stories` 跑一次全部故事（记下用时，应在 2 分钟内），`pnpm --dir apps/web typecheck`，`pnpm --dir apps/web test`。根目录的 `pnpm test` 由总验收跑。

### 测试与验证

- 6 个故事文件全部通过，合计不超过 30 个故事，用时在 2 分钟内。
- Web 的逻辑测试和类型检查通过。
- `git grep -n` 已删除故事文件的名字（不含 私有会话归档、`kb/plans`、`kb/notes`），只剩历史记录里的。
- 报告写清楚：删除前后的故事数和代码行数；删掉了哪些测试；补了哪些单元测试；哪些行为不再有测试守着。

### 风险与待定

- 「测试分层」那一期会同时改 `apps/web/package.json` 和 `vitest.config.ts`。这两个文件归它，这里不改。如果这一期需要改它们，写进报告。
- 删得多，类型检查可能连锁报错。按报错逐个删，不要为了编译通过去改页面代码；页面代码本身有问题就停下来报告。
- Web 的逻辑测试里如果出现不是本任务引起的失败（别的 agent 正在改的文件），记进报告，不去追。
