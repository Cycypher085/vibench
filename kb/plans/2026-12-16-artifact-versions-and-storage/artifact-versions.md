---
created: 2026-12-16
tags:
  - coordinator
  - artifact
  - web
---

# 第 1 期：Artifact 版本

总规划见 [index.md](index.md)。界面照[原型](mockups/artifact-versions.html)做，桌面和手机、浅色和深色都能点。

## PRD

### 背景

同一份规划的编号一直变：简报规划先后是 A55、A57、A58、A60。Router 的状态只列最近 5 个 Artifact，有一次这 5 个其实是两个文件的几版。3 个文件由不同 Worker 接着改，左栏把它们拆成了几条。

### 目标

一个文件一个编号，随时看得出最新是哪一版。Agent 说的是哪一版，一看就知道。

### 功能与交互

**编号**（用户 2026-12-17 改定，取代 Q117 里「第一版写 `A5`」）

- 每一版都有自己的编号：第一版 `A5-1`，同一个 Coordinator 里再交同一路径的文件，依次是 `A5-2`、`A5-3`，换 Worker 提交也一样。`A5-2` 永远指第 2 版，内容不变。
- 不带版本的 `A5` 永远指最新版，写在旧消息里也一样。
- 同一回合里把文件改了又改回去，各交一次，也各算一版。只有和最新一版完全相同的重复提交才返回原来的编号。

| 地方 | 写法 |
|---|---|
| Agent 的回复，以及给 Agent 看的提交结果、回合记录、状态和列表 | 一律带版本，只有一版也写 `A5-1` |
| 工具参数（记决定、开 Flag、写 Recap、读记录） | 只收带版本的。不带的会被拒绝，并写明现有哪几版、最新是哪个 |
| 程序存的编号 | 一律带版本 |
| 网页左栏 | `A5`，它代表这个文件 |
| 网页的查看器、文件标签、记录里的链接 | 带版本，它们对应具体的一版 |

不带版本的 `A5` 还会出现在文字里：用户照着左栏说「看下 A5」，以前的消息，或者 Agent 漏写。文字原样显示，点开是最新版。Router 收到用户说的 `A5`，按当时的最新版理解，再用带版本的编号调用工具。

**左栏**

- 一个文件一条，写不带版本的编号和最新版的标题、Worker、时间，例如 `A5`。最近交过的在前。
- 不折叠，也不列出旧版（用户 2026-12-17 定，Q139）。有多版时在 Worker 后面写「共 3 版」。点开是最新版，旧版在查看器的编号按钮里换。
- 以前分开编号的同一文件（A55、A57、A58、A60）也只有一条，写最新的那个编号和「共 4 版」。各自保留原来的编号，都算一版，也在查看器里换。
- 小标题的数字和「显示其余 N 个」数的是文件，不是版。

**查看器**

- 有多版时，标题旁边的编号是一个按钮，写着 `A5-2`，后面写「旧版，共 3 版」或「最新，共 3 版」。只有一版时只写编号 `A5-1`，没有按钮。
- 点编号，列出这个文件的每一版：编号、标题、Worker、时间，最新的标「最新」，正在看的打勾。
- 看旧版时，头部下面一行提示：「这是旧版，最新的是 A5-3，search-api 今天 14:32 交的」，后面是「看最新版」。
- 左右箭头和左右键只换文件，名字改成「上一个文件」「下一个文件」，计数写「第 1 个文件，共 6 个」。从左栏或文字里的编号打开时，每个文件只占一个位置。
- 换版本只换正在看的这一个，前后的文件不变。翻到别的文件再翻回来，还是刚才看的那一版。
- 手机：头部放不下，有多版时，编号按钮和「旧版，共 3 版」单独占头部下面一行，箭头留在头部。看旧版时这一行换成提示的底色，右端是「看最新版」，不再另加一行。
- 手机：头部没有「新标签页打开」（Q139），只有箭头、下载和关闭。桌面不变。PDF 在页面里显示不了，手机上只能下载后看。

**消息里的编号**

- `A5-2` 打开第 2 版，`A5` 打开最新版。文字里的编号不加标记，打开旧版后由查看器提示。
- 文件标签（回复下面的、问题卡上的）：那个文件后来又交过新版时，标签末尾写「有新版」。点开的仍是标签上的那一版。

**问题卡**：同一文件只带提问时的最新版。问题文字里明确写了两个版本时，两个都带。样子沿用现有的文件标签。

**Router 和 Worker 看到的**

- 提交后返回 `A5-1`，再交时返回 `A5-2`，并说明它更新了哪一版。
- 回合结束的记录写明这一回合交的是哪一版。一回合里同一文件交了几次，只列最后一版。
- 状态和列表里一个 Artifact 一行，写最新版的编号和版数。读 `A5-2` 时给那一版，并写明一共几版、最新是哪个。

**以前的 Artifact**：A1–A60 这类编号不改，每个都是只有一版的 Artifact，所以旧消息里的 `A58` 打开的仍是 A58 当时的内容。升级后再交同一路径，接在那个路径编号最大的后面，例如 A60 的下一版是 `A60-2`，之后旧消息里的 `A60` 就打开 `A60-2`。

**要知道的代价**：文字里漏写版本的「A5 已认可」，以后点开可能是没认可过的新版。认可的是哪一版，以程序记下的为准：问题材料、Task 的 `evidence`、决定的链接都固定在当时那一版。

### 不做的事

- 文件换了路径，算新的 Artifact。现有数据里没有遇到过。
- 不比较两版的差异。
- 不让 Agent 读旧版的内容，它仍然按路径读原文件。

### 验收标准

1. 同一 Coordinator 里同一路径交三次，编号是 `A5-1`、`A5-2`、`A5-3`；第三次由另一个 Worker 交，结果一样。
2. 两个 Coordinator 交同一路径，互不影响。
3. 交了 `A5-2` 之后，文字里的 `A5` 打开第 2 版；`A5-1` 打开第一版，并提示有新版。
4. 左栏同一文件只有一条，没有折叠行，打开后能换到每一版。查看器里左右箭头只换文件，编号按钮只换版本。
5. 状态、列表里同一文件只占一行。
6. 问题卡不同时出现同一文件的新旧两版，除非问题里两版都写了。
7. 升级后，每个以前的编号打开的内容和升级前相同。
8. 手机上能切换版本，返回时先关查看器。
9. 工具参数（记决定、开 Flag、写 Recap、读记录）收 `A5-2`，不收 `A5` 和不存在的版本；拒绝时写明现有哪几版、最新是哪个。
10. 一个 Worker 交了 `A5-1`，它的回合结束前另一个 Worker 交了 `A5-2`：第一个回合下面的标签打开第一版，写 `A5-1` 和「有新版」。
11. Coordinator 到期清理后重新打开，再交同一路径：旧版显示已清理，新版正常打开，左栏仍是一条。

## Tech Design

### 方案

`crd_artifacts` 的一行仍是一次提交、一份不变的内容，编号加一列版本。版本由程序在写入的事务里按路径算，提交工具的参数不变。

**程序存的编号一律写全**：回合记录的 `artifacts[].id`、问题的 `materials`、Task 的 `evidence`、各条记录的 `links` 都存 `A5-1`、`A5-2`。升级前存下的裸编号不迁移，读的时候当作第 1 版：那时每个编号都只有一版。

所以读裸编号有两种情况，各有一个函数，不混用：

| 来源 | 裸 `A5` 的意思 |
|---|---|
| 程序字段 | 只会是升级前的数据，固定是第 1 版 |
| 文字 | 最新版 |

唯一的例外是问题材料：问题文字里出现裸 `A5` 时，按提问时的最新版选文件，选好后固定下来。

| 决定 | 理由 | 没选的做法 |
|---|---|---|
| 每一版仍有固定编号 | 保住 D268 的顾虑：记录里的编号不能指向会变的内容 | 只有一个会变的 `A5` |
| Agent 和程序一律写全，裸 `A5` 指最新版 | 每种写法只有一个意思。Agent 按路径读文件，读到的本来就是最新的 | 第一版写 `A5`，文字里的 `A5` 按写下的时间推（T66 的做法） |
| 工具不收裸编号 | 记录里不会出现说不清版本的链接 | 收下后换成当时的最新版（T66 的做法） |
| 版本是标题旁边的列表，不是箭头 | 和换文件的箭头位置、样子都不同，还能写出每一版是谁什么时候交的 | 再加一对箭头；旧版排进左右切换（现在的做法） |
| 左栏不列旧版 | 折叠是给各自独立编号的多个 Artifact 用的。现在同一文件是一个 Artifact，换版本只留查看器一处（Q139） | 在左栏折叠，点开列出各版 |
| 「有新版」只写在文件标签上 | 标签代表一个文件，值得写它的状态；文字是原话，加了会打断阅读 | 都写；都不写 |

这一期取代 D268「每次交都是一条新的 Artifact，不做版本」，在 `kb/docs/coordinator/` 里写明。

### 数据变动

- `crd_artifacts` 加 `version`（整数），主键改为 `(coordinator_id, n, version)`。现有各行都是 1。
- `crd_artifacts` 加 `cleared_at`（可空）。这一期只加字段，一直为空，由[到期清理](artifact-retention.md)写入。放在一起是为了只迁移一次、接口只升一次。
- `crd_reply_files` 加 `artifact_version`（可空），现有有值的行填 1。
- 内容仍在 `coordinator_files`，不动。

### 接口变动

- `CoordinatorArtifact` 加 `version` 和 `clearedAt`。列表里每一版一条，由网页归组。
- `CoordinatorReplyFile` 加 `artifactVersion`（可空），和 `artifact` 一起指明是哪一版。
- 回合记录的 `artifacts[].id`、问题的 `materials`、Task 的 `evidence`、工具返回的 `links` 一律带版本，第一版写 `A5-1`。以前的记录里可能有裸编号，指第 1 版。
- 打开内容已清理的文件，返回 410，错误码 `artifact_cleared`。从来没有过的文件仍是 404。
- `API_VERSION` 加一：T66 加到 129，V1b 改了编号字段的含义，再加一。
- 工具里收 Artifact 编号的地方只收 `A5-1`、`A5-2` 这种。`submit_artifact` 的参数不变，说明改成「再交同一路径是下一版」。

### 风险与待定

- 编号的识别散在几处正则里。漏改一处，`A5-2` 会显示成 `A5` 加「-2」。
- 回退到旧版要连数据库一起还原，和 F4 相同。
- 正在运行的旧 Router 会话保留旧的工具说明，和 F3 相同。它写裸编号时会被拒绝，照拒绝里的提示改就能继续。
- Agent 的文字里写不写版本只能靠提示词，漏写时点开的是最新版。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

下面是 V1 开工前的情况，对照 `4ccae92d`（含 T50）核对过。V1 已合入（T66，`71c07569`），还没有发布：表、迁移和版本计算都做好了；编号按旧规则写，第一版是裸的 `A5`，工具也收裸编号，由 V1b 改。

- 提交：`packages/coordinator/src/tools/artifact-tool.ts`，编号由 `store.ts` 的 `nextArtifact` 取最大值加一。`sameArtifact` 比对同一会话、同一回合、同一路径里的任何一次提交，有相同内容和标题就返回原来的编号。
- 编号的识别散在这些地方，漏一处就会拒绝 `A5-2`，或显示成普通文字：
  - 后端：`tools/router-tools.ts` 的 `ANY_ID`；`tools/recap-tools.ts` 的 `refs` 校验；`components/recap.ts` 的 `touched` 和 `recapObjects`；`components/decisions.ts` 的 `missingIds`（`A5-2` 会算成 `NaN`，报不存在）；`components/flags.ts`（`A5-2` 会跳过存在性检查）；`board.ts` 读记录的分支；`reads.ts` 的 `ARTIFACT_REF`。
  - 网页：`coordinator-thread.ts` 的 `SHORT_ID` 和 `inlineTokens`（`-` 算单词的一部分，`A5-2` 现在整个是普通文字）；`coordinator-artifacts.ts` 的 `artifactNumber`、`questionFiles`。
- 回合记录：`workers/events.ts` 按编号 `n` 排序。有了版本之后，先交新文件 `A8` 再交 `A5-2`，顺序就会错。
- 漏交提示：`files/reply-files.ts` 记 `crd_reply_files.artifact`，经 `composer/batch.ts` 和提示词的 `worker.ts` 写成「A5 is an earlier version」，经 `coordinator-views.ts` 给网页。
- 取文件：`apps/server/src/domain/coordinators.ts` 的 `file` 只查 `coordinator_files`，没有就是 404。
- 网页按「Worker 加路径」归组（`artifactRows`）。查看器、标签、文字里的编号都只用数字 `n` 指明文件：`CoordinatorWorkPage.tsx` 的 `Viewing` 和 `openArtifact`、`parts.tsx` 的 `Artifacts` context 和 `ShortRef`、`Artifacts.tsx` 的 `ArtifactChips`、`QuestionSources.tsx`。`ShortRef` 不知道那句话是什么时候写的。
- 查看器的外壳 `features/files/FileViewer.tsx` 的 `SourceDialog` 和 Issue 的文件共用，总是显示下载按钮。

### 逻辑变动

**V1 · 后端、提示词、接口**（已完成，表里与编号规则不同的地方以 V1b 为准）

| 文件 | 改动 |
|---|---|
| `packages/coordinator/src/schema.ts`、`apps/server` 的迁移 | 见「数据变动」。迁移前读 `apps/server/AGENTS.md`「迁移」，用 `pnpm migration:drill` 在 live 库的拷贝上演练 |
| `components/artifacts.ts` | 统一的编号格式化和解析，「现状」列的后端各处都改用它；按 Artifact 取最新版；取某一时间的最新版；把传入的编号换成确定的版本 |
| `store.ts`、`tools/artifact-tool.ts` | 同一事务里按路径找编号最大的 Artifact，有就加一版，没有就取新编号。`sameArtifact` 只和那个 Artifact 的最新一版比 |
| `workers/events.ts` | 按 `entry` 排序，同一路径只留最后一版 |
| `tools/router-tools.ts`、`tools/recap-tools.ts`、`components/decisions.ts`、`components/flags.ts`、`components/recap.ts` | 接受带版本的编号，检查那一版存在，`links` 按上表写入。Recap 的材料里一个 Artifact 一行，`refs` 里它的每一版都算有效 |
| `board.ts`、`reads.ts` | 状态和列表归成一行；`read A5` 列出各版，`read A5-2` 给一版；问题材料同一路径只留提问时的最新版，问题里写明的另外保留 |
| `files/reply-files.ts`、`composer/batch.ts` | 找同一路径的最新一版，记下版本，交给提示词 |
| `index.ts`、`apps/server/src/domain/coordinators.ts` | 包里加一个按文件 ID 查 Artifact 的只读函数。`file` 找不到内容时用它区分 410 和 404 |
| `packages/prompts/src/coordinator` 的 `artifacts.ts`、`board.ts`、`worker.ts`、`tools.ts`、`work-tools.ts`、`recap.ts` | 工具说明和各处写法。改前读 `kb/docs/agent-messages.md` |
| `packages/http`、`packages/connection`、`apps/server/src/domain/coordinator-views.ts`、`api-contract.ts` | 见「接口变动」，含 410 的登记。`packages/http` 单独提交 |
| `apps/web` 的 `storybook/coordinator/build.ts`、`test/coordinator-fake-contract.test.ts` 等构造数据的地方 | 只补 `version: 1`、`clearedAt: null` 这类默认值，让类型检查和测试通过。界面不动 |
| `kb/docs` | `glossary.md`、`server-api.md`、`agent-messages.md`，以及 D268 的说明 |

**V1b · 编号一律带版本**（修改 V1，和网页一起发布）

| 文件 | 改动 |
|---|---|
| `packages/coordinator/src/components/artifacts.ts` | 写出的编号一律带版本；读程序字段和读文字分成两个函数；`questionMaterials` 的规则不变，结果写全 |
| `tools/artifact-tool.ts`、`workers/events.ts`、`composer/batch.ts`、`board.ts`、`reads.ts`、`components/recap.ts` | 记录和给 Agent 的文字都写全。读旧记录里的裸编号时补上 `-1`。`read A5-2` 写明一共几版、最新是哪个，去掉 `read A5` 列各版 |
| `components/decisions.ts`、`components/flags.ts`、`tools/recap-tools.ts`、`tools/router-tools.ts` | 裸编号和不存在的版本都拒绝。格式检查仍放行裸编号，由处理函数拒绝，否则 Agent 只看到格式错误，不知道该写什么 |
| `packages/prompts/src/coordinator` 的 `router.ts`、`tools.ts`、`work-tools.ts`、`artifacts.ts`、`recap.ts`、`refusals.ts` | 一律写带版本的编号；用户说的 `A5` 指当时的最新版；拒绝时列出现有版本 |
| `packages/connection`、`api-contract.ts`、`packages/http` 的注释 | `API_VERSION` 和指纹 |
| `kb/docs` | `glossary.md`、`server-api.md`、`agent-messages.md`、`coordinator/` 里写了编号规则的地方 |

**V2 · 网页**

| 文件 | 改动 |
|---|---|
| `apps/web/src/lib/coordinator-artifacts.ts`、`coordinator-thread.ts` | 解析编号，裸编号分文字（最新版）和程序字段（第 1 版）两种读法；左栏写 `A5`，其余写全；按路径归组（换 Worker、以前分开编号的都归在一起），组内和各组之间按 `entry` 排，不按 `n`；`rest` 数文件，不再加上折着的 |
| `parts.tsx`、`CoordinatorWorkPage.tsx`、`Artifacts.tsx`、`QuestionSources.tsx` | 打开文件改用完整编号，不再只用 `n`。程序存的编号（标签、材料）直接按编号打开。`Viewing` 存一组版本和当前位置：从左栏和文字打开时，`viewOrder` 每个文件只给一个，默认最新版，被点的那个换成点的版本；换版本只替换当前位置 |
| `parts.tsx` 的 `ShortRef` | `A5-2` 打开那一版，裸 `A5` 打开最新版。不用知道那段文字是什么时候写的 |
| `Artifacts.tsx`、`RecordDetail.tsx`、`coordinator.css`、`mobile.css` | 左栏的一条和「共 N 版」；删掉「同一文件之前交的 N 个」那一行、缩进的旧版和 `.foldrow.under`（`.row.child` 还有 Tasks 在用，留着）；标签末尾的「有新版」；记录里的链接写全，旧记录的裸编号显示成 `A58-1`。`CoordinatorArtifacts.stories.tsx` 里点折叠行的故事一起改 |
| `CoordinatorFileViewer.tsx` | 编号按钮和版本列表，用现有的 `components/ui/dropdown-menu.tsx`。列表开着时，Esc 先关列表，上下键选版本，左右键不换文件 |
| `features/files/FileViewer.tsx`、`kb/docs/web/follow-ups.md` | 640 像素以下可以不放「新标签页打开」，由调用方决定：Coordinator 的查看器不放，Issue 的照旧。文档里「查看器在手机上铺满屏幕」一条一起改 |
| `features/files/FileViewer.tsx` | `SourceDialog` 加两个位置：标题旁边（桌面）和头部下面一行（桌面的旧版提示、手机的版本行）。标题单独截断，编号始终看得见：现在标题一长，手机上就看不到编号。箭头的名字改成「上一个文件」「下一个文件」，Issue 的查看器共用，`PlanReviewPage.stories.tsx` 按名字找按钮的地方一起改 |
| `features/files/FileViewer.tsx`、`source.ts` | `SourceDialog` 支持「已清理」，样子见 [artifact-retention](artifact-retention.md)：直接显示说明，不去读文件，隐藏下载和新标签页按钮，托管 Web 上也一样。410 只用来兜底（页面开着时刚好被清理）。Issue 的文件不会有这个状态 |
| `apps/web/src/storybook` | 假 Server 的数据和故事 |

### 实施步骤

- [x] V1：编号、迁移、提交工具、记录、提示词和接口（T66）
- [x] V1b：编号一律带版本，工具只收带版本的。V1、V1b 和 V2 一起发布，不单独发布
- [x] V2：按设计稿改网页和故事（T77）

### 测试与验证

- **V1**：编号的格式化和解析互逆，写 property test（固定种子）。按任意顺序提交若干路径，版本号从 1 连续、编号不重复，也写 property test。验收 1–3、5、6、9、10 各有用例，另加同一回合改完又改回去。
- **V1b**：写进程序字段的编号都带版本；升级前的记录读出来是第 1 版，问题材料和 `evidence` 对得上原来的文件；四个工具各测带版本、裸编号、不存在的版本。实机用 `pnpm stack` 加 Sonnet，看 Agent 的回复写不写版本，再对 Router 说「看下 A5」，看它用哪个编号调用工具。
- **V1 的迁移**：演练后 `crd_artifacts` 行数不变，每行 `version` 为 1，每个编号对应的文件和迁移前相同。
- **V1 实机**：`pnpm stack` 加 Sonnet，让 Worker 把一份文档交两次，再让另一个 Worker 交第三次，看返回的编号和 Router 的转述。
- **V2**：归组和裸编号两种读法的单元测试；Artifact 故事覆盖只有一版、多版、换 Worker、以前分开编号、已清理、旧版已清理而新版还在；桌面 1440 和手机 390 走一遍验收 3、4、8、10、11。确认 Issue 的文件查看器除了箭头的名字，别的照旧。查看器托管 Web 也用，按 `kb/docs/testing.md`「托管检查什么时候跑」判断要不要跑托管检查，并确认已清理的文件不发读取请求。
- **核对项**：V1、V1b 和 V2 各自按 `reliability-checklist.md` 的 R1 更新假 Server 和 e2e 的辅助代码，不留给对方。
- 各自收尾跑 `pnpm test --changed` 和 `pnpm typecheck`。
