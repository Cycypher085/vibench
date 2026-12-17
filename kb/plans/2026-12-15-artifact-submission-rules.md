---
created: 2026-12-15
tags:
  - coordinator
  - artifact
  - prompts
  - question-card
---

# Worker 只交用户要打开的文件，问题卡不带无关文件

## PRD

### 背景

用户在 Coordinator 里让 Worker 设计几个版本。Worker 交了 1 个可点的原型和 8 张截图，问题卡把 9 个文件全列了出来。用户要看的只有原型。

查实的原因有两处：

1. **提示词在鼓励交截图。** 用户只要求看几个版本，Router 派活时自己加了「交付各版本截图」。提交工具的说明把截图列为该交的例子，验证 Worker 的工作方式里也写着交截图。那 8 张图不是自查剩下的：Worker 的自查图已经删掉，它为交付另拍了一套。
2. **问题卡带的文件太宽。** 除了 Worker 交的文件和题目里写到的文件，回复正文里顺口提到的文件也会带上。写这份 plan 时已有 4 次提问（Q13、Q15、Q30–Q31、Q35）因此带出了文件，多带的全都和问题无关。

当天上线的新问题卡已经把次要文件折成「另有 N 张图」，卡片不再被占满。但截图还堆在左栏和 Thread 里，无关文件也还在。

Router 曾在派活时补过一句「自测截图留在工作目录」。补这句之前提交的 35 个文件里有 31 张截图，补这句期间 5 个里有 3 张，Router 换会话后不再写这句，25 个里又有 17 张。样本小，各时段的任务也不同，但足以说明规则要写进提示词，不能靠 Router 记着。

### 目标

用户在左栏、Thread 和问题卡里看到的文件，都是需要他打开的。

### 功能与交互

用户 2026-12-15 定的规则（Q30、Q31 和整组补充，Q35）：

1. **有原型或文档可以打开，就不另交它的截图。**
2. **界面改动没有别的可看时，交一份前后对照。** 一份就是一个文件，几张图拼在一起。
3. **验证只交能说明问题的图。** 验证通过时不交图。
4. **其余截图留在工作目录**，回复里写路径，用户想看仍然找得到。
5. **提交工具的说明保持中性**，不再举任何例子。用户原话：「那就干脆不给例子，把它的描述说得中性一点。」
6. **Router 派活时不主动要求交截图**，除非用户要。
7. **问题卡不再带出只在回复正文里提到的文件**，不管提问有没有指定 Worker。只显示两种：这次提问依据的回复所交的文件，以及题目、影响、选项里写到的文件。一个都没有时，问题卡不显示文件那一行。

第 7 条的代价（用户已接受）：Worker 上一轮交了原型，这一轮只在回复里提到编号，Router 又没在题目里写，卡片上就没有这个原型。用户要点「查看完整消息」，再点正文里的编号打开。

### 不做的事

- 不限制提交的数量或类型，不拦截截图。规则只写在提示词里。
- 不让 Router 给每道题填文件列表，也不给文件加「主要／次要」标记。
- 不改成「只带题目里写了编号的文件」。分析时 live 有 12 组提问带文件，其中 7 组没写编号，会变成一个文件都没有，包括必须看原型才能答的那组。
- 不改问题卡的折叠、左栏和 Thread 的样子。
- 不清理已经交上来的文件。

### 验收标准

1. 提交工具的说明里没有例子，也没有「截图」一词。
2. 每个 Worker 开工时都会收到第 1、4 条规则，实现 Worker 另外收到第 2 条，验证和审阅 Worker 另外收到第 3 条。
3. Router 的工作说明里有第 6 条。
4. 问题卡里没有只在回复正文提到的文件。拿 live 截至 Q35 的提问重算：Q13、Q15 变成没有文件，Q30–Q31 只剩 A36、A37，Q35 只剩 A69，其余各组和现在一样。
5. 问题卡的「查看完整消息」和消息正文里的编号照常可用。

## Tech Design

### 方案

两处改动，一次发布：

- **提示词**：通用规则放进每个 Worker 的启动说明，角色特有的规则放进角色的工作方式，工具说明只讲工具做什么。
- **问题卡的文件**：`questionReferences` 收集文件时，不再从回复正文里取编号。

关键决策：

| 决策 | 理由 | 没选的做法 |
|---|---|---|
| 规则写进启动说明，不写进工具说明 | 用户要求工具说明中性 | 在工具说明里写「不要交截图」 |
| 「前后对照」只写给 `execute`，「只交说明问题的图」只写给 `verify` 和 `review` | 写成通用规则，验证 Worker 会照着也交一份对照 | 全部写进通用段落 |
| Router 也加一句 | Worker 以 Task 为准，Task 里写了「交付截图」，通用规则就压不住 | 只改 Worker 侧 |
| 指定和没指定 Worker 的提问用同一条规则（Q35） | 正文提到的编号至今没有带出过有用的文件，一条规则也少一个分支 | 只改没指定 Worker 的 |
| 读取时过滤，不改已存的数据 | 参考文件本来就是每次现算的，改完旧提问也跟着变 | 提问时把文件列表存下来 |

建议的英文文字（实现时可以微调措辞，意思不变）：

- **`submit_artifact` 的说明**：
  `Submit one file for the user to open as an Artifact. Changed source code is not an Artifact. The file is copied as it is now; to share a later version, submit it again. Refer to it by the returned ID in your reply.`
- **每个 Worker 的启动说明，加一段**：
  `Submit a file only when the user needs to open it. If a page or document already shows the result, do not also submit screenshots of it. Leave other screenshots in the working directory and give their paths in your reply.`
- **`execute` 的工作方式，加一句**：
  `When a visible change has no page or document to open, submit one file comparing before and after.`
- **`verify`、`review` 的工作方式**，把 `Submit evidence the user should open, such as screenshots or reports, with submit_artifact.` 换成：
  `Submit a screenshot only when it shows a problem you found.`
- **Router，接在创建 Task 那一段后面**：
  `Ask for screenshots in a Task only when the user wants them.`

### 数据变动

无。不改表，不迁移。

### 接口变动

- `CoordinatorQuestion.materials` 的形状不变，**含义变窄**：只包含来源回复交的，以及题目、影响、选项里写到的 Artifact，不再包含只在来源回复正文里提到的。`sources` 不变。
- 按 `AGENTS.md` 的规定，含义变了要加 `API_VERSION`：**115 → 116**。两种提问一起改，只升这一次。
- **Dispatcher 协议不变**，仍是 v32。改动不碰设备侧。

和当前发布的关系：

| | 提交 | API | 协议 |
|---|---|---|---|
| live 现在 | `fbe246e6` | 115 | v31 |
| 即将发布 | `f0fdfb39`（已合入 `old-issue-flicker`） | 115 | v32 |
| 这份 plan | 在那次发布的 master 之上 | **116** | v32 |

- **不等、也不挤进这次发布**。从最新的 master 开 worktree，随下一次发布上线。
- **发布时 Server、托管 Web 和 CLI 一起更新。** API 版本不一致时 Web 会停用。只连 Dispatcher 的子设备不用因为这份 plan 升级。
- **116 目前没有别的分支在用。** 合并前被先用了，就顺延到下一个号，重新录指纹，不改写已提交的版本。

### 风险与待定

没有待用户定的问题。

1. **提示词的效果没有在真实模型上验过。** 依据是 live 上 Router 手写类似的话时，之后交付的设计和实现 Worker 没有再交截图，样本只有几个。发布后要看实际情况，见「测试与验证」。
2. **只对新会话完整生效。** Router 和 Worker 的系统说明在会话创建时存成快照，正在跑的会话仍用旧文字，Router 要到下一次换会话才有新的一句。
3. **已完成 Task 上的「证据」会变少。** 那里列的是认可它的那条回复交的文件，验证通过时不再交图，这一栏多半是空的。结论仍在回复里。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- **提交**：只有 Worker 有 `submit_artifact`（`packages/coordinator/src/tools/artifact-tool.ts`），说明是 `packages/prompts/src/coordinator/artifacts.ts` 的 `submitArtifactText`。
- **角色的工作方式**：`packages/prompts/src/coordinator/worker.ts` 的 `methods` 和 `independentCheck`。`identity()` 把它拼进启动说明 `workerAppend` 和第一条输入 `workerIntro`，所以改一处会同时改两处快照。
- **问题卡的文件**：`packages/coordinator/src/reads.ts` 的 `questionReferences` 每次现算，来源有三种：来源回复交的、来源回复（含 Router 同一批的回复）正文里写到的、题目与影响与选项里写到的。正文那一种是 `39e999e5`（T15）加的，原设计 D270 没有。
- **同一规则的另一份**：`apps/web/src/storybook/coordinator/project.ts` 的 `questionViews`，由 `apps/web/test/coordinator-fake-contract.test.ts` 的对照测试守着。
- **显示**：`apps/web/src/lib/coordinator-artifacts.ts` 的 `questionFiles` 分主次，`QuestionSources.tsx` 画。没有文件时整行不画，不用改。
- **文档已经落后**：`kb/docs/coordinator/foundation/08-thread.md`「材料是推出来的」还是 T15 之前的规则，写着没指定 Worker 的提问「只有文字里写到的那些」，实际还会带这一批回复交的文件。

### 逻辑变动

**`packages/prompts`**

- `artifacts.ts`：换 `submitArtifactText`。
- `worker.ts`：`workerAppend` 加通用的一段，`methods.execute` 加一句，`independentCheck` 换最后一句。
- `router.ts`：`routerSystemPrompt` 创建 Task 那一段末尾加一句，两种模式都有。

**`packages/coordinator`**

- `src/reads.ts` 的 `questionReferences`：去掉从来源回复正文取编号的那一行，指定和没指定 Worker 的都一样。`sources`、回复交的文件、题目里的编号都不变。

**`apps/web`**

- `src/storybook/coordinator/project.ts` 的 `questionViews` 同样改。
- 演示数据里的 A1 只在 Router 的回复里提到，改后不再出现在问题卡上。两处期望跟着从 `A7、A8、A9、A1` 改成 `A7、A8、A9`：`test/coordinator-fake-contract.test.ts` 里的 `refs`，`src/pages/CoordinatorArtifacts.stories.tsx` 里答题面板的那个故事。

**接口契约**

- `packages/http/src/coordinators.ts`：改 `materials` 的注释。按规定单独提交，写明原因。
- `packages/connection/src/version.ts`：`API_VERSION = 116`。
- `apps/server/src/http/api-contract.ts`：改 `API_COORDINATOR_FILES.detail.questionMaterials` 的文字，再在根目录运行 `pnpm api:contract --record --base HEAD`。

**文档**（和代码同一个提交）

- `kb/docs/server-api.md`：`questions[].materials` 的说明。
- `kb/docs/agent-messages.md`：Worker 每次启动那一行，以及 `submit_artifact` 和 `verify` 方法那一段。
- `kb/docs/coordinator/foundation/08-thread.md`：「材料是推出来的」改成现在的规则，写明 2026-12-15 调整了 D270。
- `kb/docs/coordinator/prd.md`：5.5 答题面板里「材料」那一条，5.9 里 Router 和每个 Worker 的要求。
- `kb/known-issues.md`：删掉 KI-179，经过写进 session 总结。

### 实施步骤

- [x] 从最新 master（`f0fdfb39` 或之后）开 worktree，确认 `API_VERSION` 仍是 115、协议是 v32
- [x] 提示词：先改 `packages/prompts/test/` 里的结构断言并看到它失败，再改文字，重录 Coordinator 包的快照，逐个看 diff
- [x] 问题卡的文件：先写失败的用例，再改 `questionReferences` 和 `questionViews`
- [x] API 116：版本号、契约清单、指纹、`materials` 注释
- [x] 更新上面列的文档，删掉 KI-179
- [x] 收尾检查，按 `Verified:` 尾注提交到分支（指定故事通过，附带的滚动测试失败见会话记录（私有归档 2026-12-15-artifact-submission-rules.md））
- [ ] 独立验证
- [ ] 随下一次发布上线后，在 `kb/next-up.md` 加一条「看提示词的实际效果」，内容见下

### 测试与验证

**单元测试**

| 验收标准 | 测试 |
|---|---|
| 1 | `packages/prompts/test/artifacts.test.ts`：说明不含 `such as` 和 `screenshot`，保留「改过的源码不算」 |
| 2、3 | `packages/prompts/test/coordinator.test.ts` 只断言结构：通用段每种角色都有，「前后对照」只在 `execute`，「说明问题的图」只在 `verify`、`review`。原文由 Coordinator 包的快照守着：`worker-words.txt`、`worker-*.txt`、`worker-tools-*.json`、`router-system-prompt*.txt`、`brief-*.txt` |
| 4 | `packages/coordinator/test/artifacts.test.ts` 加用例：Worker 的回复和 Router 的回复都在正文里提到别的 Artifact，指定和没指定 Worker 的提问都不带；题目里写到的、回复交的照旧 |
| 4 | `apps/web/test/coordinator-fake-contract.test.ts` 现有的对照测试：两题的 `materials` 分别变成 `A1` 和 `A3`（只剩题目里写到的），真实实现和假 Server 一致 |
| 5 | 同一个对照测试里 `sources` 的断言不变 |

快照在 `packages/coordinator` 里用 `VIBENCH_UPDATE_SNAPSHOTS=1 pnpm test test/<文件>` 重录，`-u` 对它们无效。

**收尾**：根目录 `pnpm test --changed` 和 `pnpm typecheck`，再跑和答题面板、Artifact 有关的故事。核对清单会命中 R1（假 Server 跟上 Server）。

**独立验证加两项**

- 用 live 库只读重算全部提问，比较改动前后每组的 `materials`。写 plan 时用真实代码去掉那一行模拟过：live 的 58 道题里只有 Q13、Q15、Q30、Q31、Q35 变化，和验收标准 4 一致，`sources` 全部不变。之后新增的提问，去掉的也只能是仅在正文提到的。做法是用 `readonly` 打开库，分别以改动前后的 `questionReferences(db, coordinatorId)` 逐题比较，可参考 `tmp/2026-12-15-artifact-plan-redo/after.ts`。
- 逐条对照 PRD 的七条规则看最终提示词，确认没有两处互相矛盾。

**发布后的观察**（写进 `kb/next-up.md`）

- 等 Router 换过会话，看最先交付界面工作的 10 个 Worker。
- 预期：有原型或文档的没有另交截图，实现最多交一份对照，验证交的每张图都对应回复里的一个问题。
- 对照的基线：规则生效前这个 Coordinator 的 A1–A65 里有 51 张截图。
- 有 2 个以上不符就改措辞，结果记回这份 plan。
