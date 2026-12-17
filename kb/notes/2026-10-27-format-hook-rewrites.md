---
created: 2026-10-27
tags:
  - tooling
  - formatter
  - cc-format
  - biome
  - claude-code-hooks
  - codex
---

# 格式化 hook 为什么把两行改动扩散成整个文件的重排

## 协调者摘要（fmt-hook）

- **根因**：`cc-format --hook` 只从 stdin 取 `tool_input.file_path`，对整个文件跑 `biome format --write`。仓库里没有任何格式化配置，所以用的是 cc-format 内置的 biome 默认值。`launch.ts` 在 T5 改之前就有 299 行不符合这套风格，不管改哪两行，这 299 行都会一起被重排。
  - 为什么本来就不合规：10-04 时 `apps/server/src` 只差 50 行；10-09～10-16 Codex 在没有 hook 时写了大量代码，到 10-16 差 2705 行；之后各期规则让 Claude 用脚本绕开 hook，密集写法就保留下来，HEAD 上差 4369 行。
- **复现**（`tmp/fmt-hook/repro.sh`）：
  - `launch.ts@a6467ff` 不做修改直接跑 hook：+247 −52，379 行变成 574 行；
  - 加上 T5 的两行再跑：+249 −52，比不改多出的正好是那两行（+2 −0）；
  - 本会话用 Edit 改了一份拷贝，hook 的结果和脚本复现逐字节相同；
  - `session-view.ts@a6467ff` 不改直接跑：+16 −3，正是 T5 说的两处类型。
- **为什么 Web 大多没受影响**：工具和配置完全一样，Web 也一样不合规（47% 的文件合规，最差的差 1065 行）。区别在两点：
  - T1/T2/T3/T6 碰到的 80 个已有文件里，36 个本来就合规，差 50 行以上的只有 3 个；c840a82 改的 9 个 Server 文件里则有 7 个不合规，合计差 1739 行。
  - 执行者自己收拾过：T1 回退了无关的重排，它在 `src/` 下建的 `*.__fmtbase.*` 临时文件弄坏了 Storybook 索引；T6 从 HEAD 恢复了文件，之后改用脚本；T3 照新规则检查了 diff。
- **推荐**：
  - 在 cc-format 里加一道门：已跟踪的文件，如果 HEAD 版本本来就不符合格式化工具的风格，hook 就跳过它；新文件和本来就合规的文件照常格式化（下文「改法 2b」）。改动约 10 行，不会改坏代码，这个仓库和其他没有配置的仓库都不会再有首次整体重排。
  - 要不要一次性把全仓统一成 biome 风格（358 个文件、约 2.8 万行），另由你决定，两者可以叠加。

## hook 是什么

| 项 | 内容 |
|---|---|
| 配置位置 | `~/.claude/settings.json`（软链到 iCloud 里的文件）的 `hooks.PostToolUse`。仓库下没有 `.claude/` 目录，也没有项目级 settings。 |
| 匹配的工具 | `"matcher": "Edit\|MultiEdit\|Write"` |
| 命令 | `cc-format --hook`。`~/.local/bin/cc-format` → `~/Code/scripts/cc-format`（bash；`--hook` 是 10-20 的 `c60a8df` 加的） |
| 读的 stdin 字段 | `.tool_name`：等于 `apply_patch` 时走 Codex 分支。Claude 分支只读 `.tool_input.file_path`（第 68 行），不读 `old_string`、`new_string`，也不读 `tool_response`。Codex 分支读 `.cwd` 和 `.tool_input.command`，从补丁里解析文件路径。 |
| 处理哪些文件 | `\.(py\|ts\|tsx\|js)$`。`.py` 交给 ruff（行宽 120、单引号），`.ts/.tsx/.js` 走下面的选择逻辑。 |
| Codex | `~/.codex/hooks.json`（10-20 16:30 建）里配了同样的 matcher 和命令，`config.toml` 的 `[hooks.state]` 已信任它。10-20 起 vibench 的 Codex 会话里能看到 `cc-format reformatted these files after your patch` 的回报（10-21：14 个会话里 9 个有）。 |
| 开关 | 只有全局开关 `CONTROL_MODE=1 cc-format toggle`（写 `~/.config/cc-format/is_off`）。这个目录不存在，说明从没关过。没有按仓库的开关。 |

两个分支最后都调用 `"$self" "$file_path"`，也就是 `cc-format <文件>`，格式化的单位是整个文件。

## 用的是什么格式化工具和配置

cc-format 的 `detect_repo_formatter` 从文件所在目录往上找到 git 根目录：先找 `biome.json(c)`，再找 prettier 配置文件或 `package.json` 里的 `"prettier"`；都没有，就在整个仓库里找最浅的 prettier 配置。全部落空时用内置命令：

```bash
biome format --write --indent-style=space --line-width=120 --javascript-formatter-quote-style=single "$FILE"
```

这个仓库的情况：

- `git ls-files --cached --others --exclude-standard` 里没有 `.prettierrc*`、`prettier.config.*`、`biome.json(c)`、`dprint.json`、`.editorconfig`、`eslint.config.*`、`deno.json`；所有 `package.json` 都不提 prettier 或 biome。
- 往上的 `/Users/alice/Code`、`/Users/alice`、`/` 都没有 `biome.json` 或 `.editorconfig`，也没有 `~/.config/biome`。仓库没有 `node_modules/.bin/biome`。
- 所以用的是 `/opt/homebrew/bin/biome` 2.2.2，加上上面的命令行参数，其余全是 biome 的默认值：分号 always、尾逗号 all、超出行宽的参数列表或对象一项一行、三元表达式里的 `??` 加括号，等等。
- hook 的工作目录不影响结果：把 cwd 换成 `/` 重跑，输出完全相同（`repro.sh` 的 D）。

## 复现

`tmp/fmt-hook/repro.sh`：在仓库根目录，把模拟的 PostToolUse 事件 JSON 喂给 `cc-format --hook`。事件字段按 Claude Code 的 hook 输入格式，`tool_name: "Edit"`，`file_path` 换成 `tmp/fmt-hook/out/` 下的拷贝。仓库里的源文件没有被格式化过。

| 情况 | 结果（`git diff --no-index --numstat`） |
|---|---|
| A：`launch.ts@a6467ff`，不改，跑 hook | **+247 −52**（379 → 574 行） |
| B：加上 T5 的两行（`contextUsage: null` 和一行注释），只看改动本身 | +2 −0 |
| B：加上两行，再跑 hook | **+249 −52**（576 行） |
| B 和 A 对比 | +2 −0：扩散的部分与这次改了什么无关 |
| 实测：本会话用 Edit 改 `tmp/fmt-hook/live/launch.ts`，触发真实的 hook | 576 行，和 B **逐字节相同**；Claude Code 回报 `PostToolUse hook modified … after your edit (likely a formatter)` |
| C：`session-view.ts@a6467ff`，不改，跑 hook | **+16 −3** |
| D：同 A，hook 的 cwd 换成 `/` | 与 A 相同 |

`launch.ts` 被删掉的 52 行里，25 行长度超过 120，另外 27 行是手工折行的密集写法。重要的片段（完整 diff 见 `tmp/fmt-hook/out/B-launch.diff`）：

```diff
-export function prepareStart(tx: Tx, issueId: string, userId: string, cli: CliLocator, timestamp: string, registry: AdapterRegistry = agents, selection?: AgentSelection, targetCategoryId?: string, placement?: Placement): Launch {
+export function prepareStart(
+  tx: Tx,
+  issueId: string,
   ...（一行一个参数）
+): Launch {
-    systemAppend: existing ? existing.systemAppend : placement?.systemAppend ?? null,
+    systemAppend: existing ? existing.systemAppend : (placement?.systemAppend ?? null),
-        .values({ id: newId('ses'), issueId, agent: selection?.agent ?? issue.agent, model: selection?.model ?? issue.model, effort: selection?.effort ?? null, role: 'coding',
-          ...named, source: 'start', sessionNote: composeSessionNote(tx, userId, issueId, { ...named, prompt, deviceId: fields.deviceId, cli: cli(tx, fields.deviceId), source: 'start' }),
-          createdAt: timestamp, updatedAt: timestamp, ...fields })
+        .values({
+          id: newId('ses'),
+          issueId,
   ...（三行变成 21 行）
-    webEvents: [...(item ? [itemCreated(item)] : []), ...(item && answerRequestId ? answerMessageCreated(…) : []), ...（一行约 600 字符）
+    webEvents: [
+      ...(item ? [itemCreated(item)] : []),
   ...（6 行变成约 40 行）
```

`session-view.ts` 的两处（`tmp/fmt-hook/out/C-session-view.diff`）：一处是手工折成三行的 `user_message` 对象类型，被展开成一项一行；另一处是 149 个字符的 `session_ended` 一行，被拆开。T5 说「两处无关的类型」指的就是这两处。

## 根因

三件事凑在一起：

1. **格式化的是整个文件，不是改到的那几行。** hook 的 Claude 分支不看 `old_string`、`new_string`；biome CLI 也没有按范围格式化的选项（`--changed`、`--staged`、`--since` 是按文件筛选，选中的文件仍然整个格式化）。Edit 改一个字符，整个文件都会被重排。

2. **仓库现有代码本来就不符合这套风格，而且不合规的部分越来越多。** 用和 hook 相同的参数，通过 `--stdin-file-path` 只读地测了几个时间点（`tmp/fmt-hook/history.sh`）：

   | 提交 | `apps/server/src` 合规文件 | 差多少行 | `apps/web/src` 合规文件 | 差多少行 |
   |---|---|---|---|---|
   | `ba6d47c` 10-04 | 28/35 | 50 | 73/89 | 266 |
   | `30a1554` 10-16 | 19/61 | 2705 | 82/173 | 4727 |
   | `e0f09f0` 10-20 | 18/62 | 3038 | 93/185 | 4737 |
   | `5d98ce5` 10-27（HEAD） | 28/86 | 4369 | 124/253 | 6290 |

   - 10-04 以前只有 Claude 在写代码（Codex 的会话记录从 10-02 开始，10-08 之前没有 vibench 的会话），hook 一直在起作用（项目会话记录里，9-28 起就有 hook 改动文件的回报），代码基本合规。
   - 10-08～10-16 vibench 里有 113 个 Codex 会话（10-09 一天 36 个），那时 Codex 还没有 hook。这段时间 Server 的提交大多不带 Claude 的 `Co-Authored-By`，`launch.ts` 上能查到 Codex 在 10-09、10-13、10-16 用 `apply_patch` 改过它。密集写法主要是这时候进来的。
   - 10-12 起，各期协调规则都写着「只改稠密旧文件的少数几处时用脚本做局部替换」（`kb/plans/2026-10-12-structure-refactoring-coordination.md:59`，之后 10-22、10-23 的协调计划照抄）。比如 10-22 的 S2 用 `tmp/2026-10-22-worktree-issues/s2/replace.py` 改 `launch.ts`。Claude 写的新代码也就照密集风格写，不再经过 hook。
   - 用 `git blame` 查 `launch.ts@a6467ff` 里被重排的 52 行：20 行来自不带 Claude 署名的提交（10-09～10-21），32 行来自 Claude 的提交（10-22～10-25）。本项目的会话记录里，用 Edit 改过 `launch.ts` 的只有 T5 和本次调查。

3. **换行宽也对不上。** 仓库的密集写法是手工折行：一行放好几个属性，接着折到下一行继续。biome 的规则只有「放得下就排成一行，放不下就一项一行」，换什么行宽都排不出这种写法。对 `apps/server/src`、`apps/web/src` 的 339 个文件试了几种参数（`tmp/fmt-hook/widths.sh`），120 已经是最接近的：

   | 参数 | 合规文件 | 共差多少行 | `launch.ts` 差多少行 |
   |---|---|---|---|
   | 行宽 120（现在） | **152** | **10659** | 299 |
   | 行宽 140 | 75 | 11458 | 251 |
   | 行宽 160 | 65 | 12502 | 228 |
   | 行宽 200 | 56 | 13345 | 204 |
   | 行宽 120，`--expand=never` | 134 | 10981 | 307 |
   | 行宽 200，`--expand=never` | 44 | 17652 | 210 |

   放宽行宽后，原本合规的文件反而要被合并成长行，所以加一份配置也对不上现有的风格。

## 为什么 apps/web 的提交大多没有出现这个问题

工具和配置没有区别：Web 和 Server 走同一条路径，用同一条 biome 命令。Web 的代码也谈不上本来就合规：HEAD 上 `apps/web` 只有 150/316 个文件合规，差得最多的有 `test/activities.test.ts` 1065 行、`lib/activities.ts` 503 行、`ExecutePlanDialog.stories.tsx` 341 行。原因有两条：

1. **这几次碰到的文件恰好大多合规，或者只差几行**（`tmp/fmt-hook/commits.sh` → `out/commits.txt`）：

   | | 修改的已有文件 | 修改前就合规 | 不合规，共差多少行 | 差 50 行以上 |
   |---|---|---|---|---|
   | T1/T2/T3/T6 的 Web 提交（4 个） | 80 | 36 | 44 个，共 893 行 | 3 个（`AgentSelector.tsx` 223、`SessionPane.stories.tsx` 65、`fake-server/sessions.ts` 50） |
   | T5 的 `c840a82` | 9 | 2 | 7 个，共 1739 行 | 4 个（`migration.test.ts` 929、`launch.ts` 299、`schema.ts` 209、`ingest.ts` 205） |

   - 全仓 HEAD 上，Web 不合规的文件中位数差 21 行，Server 是 42 行。
   - JSX 组件和故事文件多是短行，新写的组件又是 hook 格式化过的。

2. **执行者自己收拾过，或者没用 Edit 去改不合规的文件。** 44 个不合规文件里有 29 个，提交后差的行数和提交前一样，说明 hook 的重排没进提交。会话记录里：
   - **T1 icr-frame**：大部分改动用 python 脚本写入。之后它手动对改过的文件跑了一遍 `cc-format`，想「和用 Edit 改的效果一致」，发现 `preview.tsx` 只改了 1 项却变了 29 行，又写了个 unchurn 脚本把无关的重排撤回。这个脚本把 `HEAD` 版本写成源文件旁边的 `*.__fmtbase.tsx` 再格式化，它说的「在 `src/` 里临时建、删格式化用的文件」就是这些，Storybook 索引也是被它们弄坏的。
   - **T2 icr-sessions**：用 Edit 改的已有文件只有 `IssueColumn.tsx`（合规）和 `workbench-story-kit.ts`（差 4 行，这 4 行随提交进去了），其余是新文件。
   - **T3 icr-header**：开工时 brief 还没有这条规则。08:17（本地时间）它读到新加的规则，提交前查了 diff，「none of the existing files were reformatted」。
   - **T6 ctx-web**：第一次 Edit 后，hook 把 `session-card.test.ts` 里几行无关的长行折开了。它从 HEAD 恢复文件，之后改已有文件都用 `tmp/ctx-web/edit.py`。

所以 Web 提交的行数正常，一半是碰巧，一半靠执行者手动绕开或撤回。并不是 Web 不受这个问题影响。

## 这件事以前就踩过

- 10-12 structure-refactoring P1 首次记下（`私有归档·2026-10-12-structure-refactoring-p1-codex.md:112`），当天写进协调计划。
- 10-21 multi-device QF：三个文件被整体重排，提交的 diff 约 770 行，实际改动约 140 行，协调者接受了（`kb/plans/2026-10-21-multi-device-coordination.md:1199`）。
- 10-22、10-23 的协调计划都有「cc-format 钩子会重排整个文件」这一条，做法是用脚本修改文件。
- 这次 issue-column-redesign 的 brief 一开始没带上这条，T5 踩到之后才补上（`tmp/issue-column-redesign/brief.md:74`）。这条规则只存在于各期的协调计划里，不在 `AGENTS.md`，所以每开一期新的协调都可能漏掉。
- 绕开 hook 本身也有代价：每个执行者都要另写替换脚本；脚本改文件绕过了 Claude Code 对文件状态的跟踪；T1 那样的临时文件还弄坏过 Storybook。

另外：Vibench 自己启动的 claude 会话也加载用户设置（`apps/dispatcher/src/agents/claude/sdk-driver.ts:248`，`settingSources: ['user', 'project', 'local']`），所以通过 dev 或 live 在这个仓库里跑的会话同样会触发 cc-format。

## 改法

下表的「首次碰到会不会整体重排」是指：改法生效后，第一次去改一个现在还不合规的已有文件时，会不会又带出整个文件的 diff。

| 改法 | 首次碰到会不会整体重排 | 代价 |
|---|---|---|
| 1. 给仓库加一份和现有风格一致的配置 | **会**。没有哪种配置能和现有风格一致（见上面的行宽表）；加上 `biome.json` 后，cc-format 会改用仓库配置（`format_with_repo_biome`），但仍然格式化整个文件 | 不解决问题，只是把默认值写进仓库 |
| 1b. 加 `biome.json`，并一次性格式化全仓 | 只在这次提交里重排一次：358 个文件、约 2.8 万行（加减合计）。之后每次改动的 diff 基本只有自己写的行 | 一个巨大的提交，要配 `.git-blame-ignore-revs`；文件变长（`launch.ts` 从 379 行变成 574 行）；从此用一项一行的风格；没合并的分支会冲突（现在只有 master 和 live 指针）。要防止风格再漂移，可以在 `pnpm test` 里加一步 `biome format` 检查 |
| 2. hook 在项目没有格式化配置时跳过 | 不会 | cc-format 里加一行。所有没有配置的仓库都不再格式化，新文件也不格式化，等于放弃 cc-format 内置默认值的用意 |
| **2b. 只格式化本来就合规的文件**（推荐） | 不会 | 改 cc-format 约 10 行，只在 `--hook` 路径生效。见下文 |
| 3. 只格式化改动的范围 | 不会整体重排，但改到的语句会整条被格式化 | 实现最复杂。biome 没有按范围格式化的功能，要自己做：先格式化整个文件，再只保留和改动重叠的 hunk。见下文 |
| 4. 在这个仓库里关掉 hook | 不会 | cc-format 只有全局开关，关掉后所有仓库、Codex 都不再格式化。在项目 settings 里设 `disableAllHooks` 会把 `sunbrowser.py --hook` 和 herdr 的状态 hook 一起关掉（据我所知是这样，没验证），不可取。要按仓库关，得给 cc-format 加开关，比如 `git config --local cc-format.skip true`（写在 `.git/config`，不进仓库）。这个仓库的新文件也不再格式化 |

### 2b：只格式化本来就合规的文件（推荐）

只在 hook 模式下判断：

- 文件不在 git 里（新文件），或者 `HEAD` 里没有它：照常格式化；
- `HEAD` 版本经格式化工具处理后原样不变（本来就合规）：照常格式化整个文件。这时 diff 只会落在这次写的行上；
- `HEAD` 版本本来就不合规：跳过，不改文件。

```bash
# 示意：hook 路径里，在调用格式化之前
head_blob="$(git -C "$FILE_DIR" show "HEAD:./$(basename "$FILE")" 2> /dev/null)" || head_blob=""
if [ -n "$head_blob" ] && [ "$(printf '%s\n' "$head_blob" | biome format <同样的参数> --stdin-file-path="$FILE")" != "$head_blob" ]; then
    exit 0   # this file was not formatted before the edit; leave the rest of it alone
fi
```

- **效果**：
  - T5 那次会直接是 +2 −0（`launch.ts` 在 HEAD 上差 299 行，跳过）；
  - `session-view.ts`、`schema.ts`、`ingest.ts`、`migration.test.ts` 也都会跳过，提交里只有自己的行；
  - 新文件和合规的文件（这次 Web 提交里的 36 个）照旧被格式化。
- **代价**：
  - 每次 hook 多跑一次 biome，处理 HEAD 版本，几到二十毫秒；
  - 不合规的文件永远不会被格式化，改动部分保持执行者写的样子，和现在用脚本绕开的结果一样，但不再需要脚本；
  - 不会逐步收敛到统一风格。
- 对 prettier 或仓库自带 biome 配置的仓库，同样的判断也成立，可以三个分支一起加。
- 它和 1b 不冲突：如果以后做了全仓格式化，所有文件都合规，2b 就等于总是格式化。

### 3：只格式化改动的范围（原型已验证可行）

原型在 `tmp/fmt-hook/hunk_format.py`：

1. 先格式化整个文件；
2. 算出格式化前后的 hunk，只保留和这次改动的行重叠的那些，其余的行保持原样；
3. 再检查一遍：结果整体格式化后必须和「编辑后的文件整体格式化」逐字节相同，也就是 token 不变，否则放弃格式化，保留编辑原样。

用真实提交模拟：把父提交当作改之前，把提交本身当作一次编辑。

| 提交 | 提交本身的改动行数 | 整个文件格式化后（现在 hook 的效果） | 只格式化改到的 hunk |
|---|---|---|---|
| T5 的两行（单次 Edit） | 2 | 301 | **2**（22 个 hunk 一个都没保留） |
| `c840a82` | 213 | 2002 | 325 |
| `78ba688` | 327 | 534 | 336 |
| `38e3e05` | 844 | 1314 | 880 |
| `b66d5fc` | 972 | 1055 | 980 |
| `40b6544` | 634 | 722 | 650 |

- 5 个提交里的 87 个文件都通过了 token 不变的检查，没有一个退回原样。
- 多出来的行，来自改动正好落在 biome 要整体展开的结构里：比如 `preview.tsx` 改 1 项，排序数组整个展开，+1 −1 变成 +17 −1；`migration.test.ts` 的 74 行变成 181 行。这里按整个提交模拟，范围比单次 Edit 粗；真实的单次 Edit 只会更少。
- **代价**：
  - 要在 cc-format 里实现 diff、挑 hunk、等价检查，bash 写不了，得调 python 或 node；
  - Claude 的改动范围可以从 hook 输入的 `tool_response` 取：会话记录里 Edit 的结果带 `structuredPatch` 和 `originalFile`。我推测 hook 收到的 `tool_response` 和记录里的这份相同，没有截获真实的 stdin 确认；
  - Codex 要从补丁里解析范围；
  - Write 覆盖已有文件时，范围就是整个文件。
- **好处**：不合规的文件会随着改动一点点变规整。

### 推荐

**先做 2b。** 它改动最小，不可能改坏代码，正好解决「两行改动带出整个文件」的问题，又保留了用户希望的自动格式化：新文件和本来就合规的文件照常格式化。它在 cc-format 里实现，对其他没有格式化配置的仓库同样有效。做完之后，可以把各期 brief 里「用脚本改稠密文件」那条规则删掉。

要不要做 1b 由你决定。仓库在 10-04 时基本就是 biome 风格，现在的密集写法主要是 Codex 在没有 hook 时写进来的，再加上绕开 hook 的做法一直保留着它，不是谁定下的风格。所以全仓统一成 biome 风格并不是改掉一个既定风格，代价是一次约 2.8 万行的提交。如果想让风格自然收敛、不要大提交，可以以后把 2b 换成 3。

## 不确定或没做的

- hook 收到的 stdin 没有截获（那要改 hook）。复现用的事件是按 Claude Code 的 hook 输入格式拼的，cc-format 只读其中的 `tool_name` 和 `tool_input.file_path`，而真实 hook 的结果和脚本复现逐字节相同，所以对结论没有影响。
- 「Codex 写的」这一判断依据三点：提交不带 Claude 署名、Codex 会话记录里对 `launch.ts` 的 `apply_patch`、10-09～10-16 的 Codex 会话数。没有逐个提交核对。
- `disableAllHooks` 在项目级是否也会关掉用户级 hook，没有验证。
- 没有改 hook、全局设置、仓库配置或源文件，没有提交。

## 文件

都在 `tmp/fmt-hook/`：

- `repro.sh`：A～D 复现，输出在 `out/`（`B-launch.diff`、`C-session-view.diff`、`*.event.json`）；`live/launch.ts` 是真实 Edit 触发 hook 后的结果，`out/live-edit.diff` 是它的 diff；
- `conformance.sh`：HEAD 上每个文件差多少行，输出 `out/conformance.tsv`；
- `history.sh`：几个时间点的合规程度，输出 `out/history.txt`；
- `widths.sh`：换行宽和 `--expand`，输出 `out/widths.txt`；
- `commits.sh`：各提交改的文件在修改前后各差多少行，输出 `out/commits.txt`；
- `hunk_format.py`：改法 3 的原型，输出 `out/hunk-commits.txt`；
- `transcripts.py`、`who_edited.py`：从会话记录里查谁用什么工具改过哪个文件、hook 有没有改动它，输出 `out/transcripts-*.txt`、`out/who-edited-launch.txt`、`out/t-sessions.txt`。
