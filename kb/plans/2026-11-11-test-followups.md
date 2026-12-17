---
created: 2026-11-11
tags:
  - testing
  - cleanup
---

# 测试精简的后续：修偶发用例、删死代码、优化慢测试

接着 `kb/plans/2026-11-11-test-slimming/index.md`（遗留问题见 `私有归档·2026-11-11-test-slimming.md`「遗留问题」）。测试规则以根 `AGENTS.md`「测试」为准。

## PRD

### 背景

测试精简之后还剩三类尾巴：

- KI-92 的几条偶发用例，让 `test:hosted` 一直是 68 通过、1 失败。红灯常亮，就没人再看它。
- 故事和旧格式测试删掉之后，留下了没人用的代码。
- 还有几个测试文件超过 5 秒，不合新规则「慢就优化」。

### 目标

`pnpm test` 和 `pnpm test:hosted` 在负载下也稳定通过；没人用的代码删掉；单个测试文件都在 5 秒以内，做不到的写明原因。

### 两个任务

| 任务 | 内容 |
|---|---|
| A：偶发与死代码 | 修 KI-92 剩下的 4 条；删托管页面的故事替身；删产品里旧格式请求的兼容代码 |
| B：慢测试 | 量出各包超过 5 秒的测试文件，逐个精简或提效 |

两个任务并行，各改各的文件，见下面的「文件归属」。

### 不做的事

- 不改产品行为。B 只能给产品代码加可注入的参数，默认值不变；A 只删旧格式的兼容代码。
- 不把偶发用例标成 skip 或 retry 了事：要找出对负载敏感的那一步。

### 验收标准

- [x] A：KI-92 列的 4 条，每条在负载下连续跑 20 次通过，或者写明为什么做不到。`pnpm test:hosted` 全部通过。修好的从 KI-92 删掉，全部修好就删掉整条 KI-92。
  - 结果：3 条修好，各有确定性复现（修前稳定失败、修后通过）；hosted-push 没复现，加了诊断，KI-92 只留它。
  - 执行中改了验证方式：连跑 20 次把负载推到 55，根 `AGENTS.md`「测试」改成靠确定性复现、连跑不超过 5 次（`30904085`）。`test:hosted` 经用户同意只跑受影响的 3 个文件，通过。
- [x] A：托管页面的故事替身和旧格式兼容代码已删除；`pnpm test`、`pnpm test:stories`、`pnpm typecheck` 通过。
  - `claudeSessionId` 别名一并删除，`API_VERSION` 33。用数字序号作答的解析没删：它不是 Codex 专用的，删它要改回答接口（见 a-report「偏离 plan 的地方」）。
- [x] B：报告里有各包超过 5 秒的测试文件清单，以及每个文件改前改后的用时；改后在 5 秒以内，或者写明原因。
  - 22 个文件里 18 个降到 5 秒以内；仍超过的 4 个（cli `binary`、Server `restart`、`plan-review-requests`、`issue-lifecycle`）写了原因和可选的下一步。

报告：`tmp/2026-11-11-test-followups/{a,b}-report.md`；经过见 `私有归档·2026-11-11-test-followups.md`。

## Tech Design

### 任务 A

**偶发用例**（KI-92 现在的 4 条，细节见 `kb/known-issues.md`）：

| 文件 | 现象 |
|---|---|
| `apps/server/test/tunnel-data.test.ts`「answers pings, closes on an unknown pong and on a control-frame flood」 | `flood.ws.closed` 为 false |
| `apps/server/test/waiting-performance.test.ts`「50 个会话 × 10000 条历史」 | 负载高时 `fetch failed / ECONNRESET` |
| `apps/e2e/test/hosted-push.test.ts` | 等浏览器通知超过 10 秒 |
| `apps/e2e/test/hosted-pairing.test.ts` pairing spec 2「the Server restarted between the options and the registration…」 | 整个文件一起跑才失败，单独跑通过；最可能的方向是前面的用例留下了状态 |

做法：

1. 先复现：在负载下重复跑，或者整个文件一起跑。
2. 找出对负载或顺序敏感的那一步，改成等事件、等可观察的状态，或者使用可注入的时限。
3. 产品代码真有竞态的，先写复现再修。

**死代码**：

- **托管页面的故事替身**：已经没有故事用它们。
  - 要删的：`apps/web/.storybook/page-sandbox.ts`；`src/storybook/runtime.ts` 里的 `storyConnection`、`storyShellWorker`、`storyDownloads`；`src/storybook/fake-server/connection.ts`、`shell.ts`。
  - 一并改掉：`apps/web/vitest.config.ts` 和 `.storybook/main.ts` 里注册的 `storySandbox` 插件、`preview.tsx` 里的 `openConnection`。
  - 先 grep 确认真的没人用；删完 `pnpm test:stories` 和 Storybook 组都要正常。
- **旧格式请求的兼容代码**：对应的测试已在 `5d8315f2` 删掉，`tmp/2026-11-11-test-slimming/tiers-report.md`「删掉的测试和理由」第 2 条写了「旧格式」指哪三样。
  - 先只读查 live 库，确认仍然没有旧格式的行：`sqlite3 -readonly "file:/Users/alice/Code/vibench-live/.live/data/vibench.sqlite?mode=ro"`，只用 SELECT，不读 `.live/` 的其他文件。
  - 然后删掉 `apps/server/src/domain/stored-items.ts` 的 `currentItem` 等只为旧格式存在的分支，以及用数字序号回答 Codex 提问的解析。
  - HTTP 的 `claudeSessionId` 别名属于 Web 与 Server 之间的接口：删它要按根 `AGENTS.md` 加 `API_VERSION`、更新 `api-contract.ts`、追加指纹。确认 Web 不再发送这个字段后再删；拿不准就留着，写进报告。

### 任务 B

1. **先量**：每个包跑一次带耗时的报告。
   - vitest 包：`pnpm exec vitest run --reporter=verbose` 或 `--reporter=json --outputFile=…`。
   - bun 包：`mise exec -- bun test`，它本身就输出每个文件的用时。
   - 列出超过 5 秒的文件。已知的：Dispatcher `worktree.test.ts` 约 17 秒、`dispatcher.test.ts` 约 8.4 秒；relay `network.test.ts` 约 6.9 秒；e2e `api-version.test.ts` 约 8.2 秒（负载下）；cli `binary.test.ts` 约 14.6 秒（真实编译）。
2. **逐个优化**：
   - 删重复的用例，减少数据量。
   - 用假时钟或可注入的时限代替真实等待。
   - 共用准备好的东西：git 仓库、编译好的二进制、启动好的 Server，例如在一个文件内共用，或者在 `beforeAll` 里准备一次。
   - 给产品代码加的参数只能是可选的，默认值不变。
   - 做不到 5 秒以内的（例如必须真实编译二进制），写明原因。

### 文件归属

| 任务 | 只改这些 |
|---|---|
| A | `apps/server/test/{tunnel-data,waiting-performance}.test.ts`；`apps/server/src/` 里旧格式兼容和偶发相关的代码，以及它们的测试；`apps/e2e/test/{hosted-push,hosted-pairing}.test.ts` 和 `apps/e2e/src/hosted/`；`apps/web/.storybook/`、`apps/web/src/storybook/`、`apps/web/vitest.config.ts`；`kb/known-issues.md` 的 KI-92 |
| B | `apps/dispatcher/`、`apps/relay/`、`apps/cli/`、`apps/e2e/test/api-version.test.ts`；`apps/server/test/` 里 A 那两个文件以外、超过 5 秒的文件 |

- 要改名下以外的文件时，先 `git status` 看它有没有别人未提交的改动：没有就改；有就写进报告。
- 改 `apps/relay`、`apps/web`、`apps/server` 里的 `.ts` 时，编辑后的格式化 hook 会重排整个文件。这几处用脚本做精确替换，不用编辑工具。
- 提交一律用 `git commit -- <路径>`。

### 测试与验证

- 改的过程中只跑相关的文件。
- 收尾时在根目录跑一次 `pnpm test` 和 `pnpm typecheck`。A 另外跑 `pnpm test:hosted` 和 `pnpm test:stories`。
- 失败出在不归自己的文件里：报告，不追。
- 报告分别写到 `tmp/2026-11-11-test-followups/a-report.md`、`b-report.md`，写清：
  - 改了什么，每条偶发的根因或每个文件改前改后的用时。
  - 删了哪些代码。
  - 测试日志路径。
  - 偏离 plan 的地方。
