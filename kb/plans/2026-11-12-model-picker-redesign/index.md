---
created: 2026-11-12
tags:
  - web
  - agents
  - presets
  - agent-picker
---

# 模型选择改成「一行最近用过的卡片 + 全部清单」

## PRD

### 背景

每次新建 Issue，选完初始会话的种类（规划、设计、默认）都要在下面配模型，这是最频繁的操作之一。现在的选择组件是一个下拉框加一个「细选」，下拉框每一项写成「Codex · gpt-6.1-sol · high」，Agent、模型 id、effort 三段挤在一行，不好认；要换一个就得打开下拉框从一长串里找。preset 只能存不能删，存多了越来越难找。

同一个选择组件在 7 个地方共用：新 Issue 初始会话的「模型配置」、Issue 后续会话的执行 / Code Review / 验收 / 合并行、新建会话、执行 plan、合并弹层、提示词页 Reporter 的模型、提示词页执行 / Code Review / 验收 / 合并的默认 Agent。

### 目标

- 最近用过的几个 preset 摆在外面，点一下就选好。
- 其余的 preset 展开一张清单，点一下选中。
- 不用的 preset 能移除，误删能撤销。

### 功能与交互

设计稿：[`mockups/d-cards-and-list.html`](mockups/d-cards-and-list.html)（D 版，可以点着试；里面的模型和 preset 是示例）。

**外层：一行卡片，放最近用过的 preset**

- 选择组件的标题行左边是它的名字（「模型配置」等），右边是「全部 N」（N 是 preset 的个数）和「细选」。
- 下面只有一行卡片，每张是一个 preset：上面大字写模型名（存 preset 时记下的显示名，比如 Opus 5.5、GPT-6.1 Sol），下面一行小字是档位条和 effort。卡片上不写 Agent；完整的「Codex · gpt-6.1-sol · high」放在卡片的悬停提示和读屏标签里。effort 没有指定的写「默认」，没有档位条。
- 选中的卡片是 Vibench 选中卡片的样子：卡面不变，加一圈墨色边。
- 一行放几张看宽度，手机约 3 张，桌面约 4 张。最后一格是窄一点的「更多」，下面写还有几个没露出来（`+8`），全部都露出来了就只写「更多」。
- **排序：外层显示的都是近期用过的 preset，按最近一次被用的先后排，最近用的在最左边。**从来没用过的排在所有用过的后面，其中后存的在前。只有在外层还有空位时，没用过的才会露出来。新建 Issue 的默认值是上次新建 Issue 用的组合，它就是最近用过的，所以打开新建表单时它在第 1 位（之后执行 plan、新建会话又用了别的，那个排在它前面）；这次换了一个再新建，下次它在第 2 位。
- **外层的卡片在选择组件出现时定下来，出现期间不变**：在外层点来点去只是选中，不算用过，外层的卡片和位置都不变；打开、收起清单也不变。别处存了新 preset，它加在已有的后面。下次打开表单时才按新的使用记录重排。
- **选中的总看得见**：选中的不在外层的那几张里时，它占进这一行的最后一格：打开表单时的值、从清单或细选选的、不对应 preset 的「自定义」、组件变窄后被挤出去的，都一样。占进最后一格的卡片之后一直留在那里，在外层点别的卡片（包括「跟随」）不会让它退回去，直到下一次选中了别的不在外层的。前面的卡片都不动。

**什么算「用过」**

沿用现在记住选择的时机，不新增：

- 新建 Issue 保存的时候：存草稿、创建并启动都算；再保存同一份草稿时，只有初始会话和后续会话的配置有变化才算。算用过的是初始会话「模型配置」的那个组合。
- 执行 plan、新建会话时确认的那个组合。

用的组合正好是某个 preset，这个 preset 就记成刚用过。以前整个账号只记最近用的一个，现在每个 preset 都记自己最近一次被用的时间，外层按它排序。合并弹层、已启动 Issue 的设置页、提示词页的设置不算用过，和现在一样。

**全部清单**

- 点标题行的「全部 N」或最后一格「更多」，在这一行下面展开清单，再点一次（或清单右上角「收起」，或按 Esc）收起。展开时「更多」那一格是按下去的样子。
- 清单和设计稿 B 版的「常用模型」清单一个样子：标题「全部 preset N」和「收起」；按 Agent 分组（Claude Code、Codex），组里按最近使用排；每行写模型名、模型 id、档位条和 effort，选中的标「当前」，这台设备上没有的标「设备没有」；每行右边一个「移除」；底部是「细选」和一句「从设备的模型目录加一个」。
- 清单不限高度，跟着内容长。
- 点清单里的一行：选中它，清单收起。
- 只列这个地方能用的 Agent 的 preset（Reporter 只能选 Claude，清单里就没有 Codex 那一组），和现在下拉框一样。

**移除与撤销**

- 移除只在清单里，外层卡片上没有移除按钮。「移除」常显，不靠悬停。
- 点了马上生效，那一行从清单里消失，清单不收起，可以接着移除。清单下面一行写「已移除 Opus 5.5 · medium　撤销」，直到下一次操作前都能撤销；撤销后它回到原来的位置，使用记录也还在。
- 移除的正好是当前选中的：这一行的值不变，最后一张变成「自定义」卡片，下面一行「这个组合不在 preset 里。存为 preset」。
- 已经保存了这个组合的 Issue、提示词页设置、正在跑的会话都不受影响：它们存的是 Agent、模型和 effort，不是 preset。
- 移除在别的设备上也生效：别处的选择组件下次出现时就没有它了。

**后续会话行：不变，点「改」才展开**

- Issue 表单和已启动 Issue 设置页里的后续会话（执行、Code Review、验收、合并）四行保持现在的样子：勾选框、名字、一行摘要，右边一个「改」。摘要写这一行跟随谁、现在实际用的是什么，写法也不变，例如「跟随提示词页 · Claude Code · claude-opus-5-5 · max」，自己选过的就写自己的配置。
- 这几行很少改，所以平时不展开选择组件。只有点了「改」，下面才展开新的选择组件，按钮变成「收起」。展开的组件是一行卡片加全部清单，第一张是「跟随 / 提示词页」。一次只展开一行，和现在一样。手机等窄屏上展开的组件不缩进，从勾选框那一列开始占满整行，这样一行能放「跟随」加 2 张；桌面上仍和摘要对齐。
- 在展开的组件里选了什么，上面的摘要马上跟着变。

**几种状态**

- **跟随**：有跟随的地方（后续会话行点「改」展开以后、提示词页的默认 Agent），这一行第一张是「跟随」，下面小字写跟随谁（「提示词页」「与执行相同」「内置默认」）。选它时下面另起一行「当前：Opus 5.5 · xhigh」。
- **自定义**：值不对应任何 preset 时（细选里「只用于这一行」，或 preset 被移除），它顶替这一行最后一张，标「自定义」，下面一行可以「存为 preset」。
- **这台设备上没有**：卡片虚线边、模型名灰字、标「设备没有」，清单里那一行同样标出，仍能选；选了以后下面照常提示为什么不能启动，和现在一样。
- **还没有 preset**：外层只有当前值一张卡片，没有「全部」和「更多」，下面一句「还没有 preset。按「细选」挑一个组合，存为 preset 后就排在这一行。」；当前值本身能存时（比如刚移除了最后一个 preset），改成「还没有 preset。把这个组合存为 preset，以后就排在这一行。」，旁边有「存为 preset」。
- **读取中、读不到**：和现在一样，写「正在读取 presets…」；读不到时显示错误和「再试一次」，仍能细选。
- **移除失败**：清单下面写明没移除成功和原因，那一行还在。

**细选**

细选面板本身不变。入口在标题行和清单底部。存为 preset 后，这个 preset 是选中的值，出现在外层（按「选中的总看得见」）。

**键盘**

外层卡片之间用 ← → 移动，Enter 或空格选中；清单里用 ↑ ↓ 在各行之间移动，Enter 选中，Esc 收起清单、焦点回到「更多」。

### 不做的事

- 不改细选面板本身。
- 不改后续会话行折叠时的样子和摘要的写法：仍然是一行摘要加「改」，不在行里常驻卡片。
- 不做手动排序、置顶：外层顺序只按最近使用。
- 清单不加筛选框（preset 到二三十个时再考虑）。
- preset 仍然是「Agent + 模型 + effort」的组合，不改成按模型存（设计稿 B 版的做法）。
- 不改哪些时候算「用过」：合并弹层、已启动 Issue 的设置页、提示词页的设置仍然不算；自动开始的 Code Review、验收、Reporter 也不算。
- 不改各处的默认值规则（新 Issue 沿用上次的选择、跟随提示词页等）。

### 验收标准

1. 新建 Issue 的「模型配置」是一行卡片，卡片只写模型名和 effort（带档位条），不写 Agent；手机上一行约 3 张，桌面约 4 张，最后一格是「更多」，写着还有几个没露出来。
2. 依次用三个不同的 preset 新建 Issue（或执行 plan、新建会话）之后，再打开新建表单，外层从左到右正好是最近用的到较早用的；从来没用过的排在后面。
3. 在表单里点来点去、打开再收起清单，外层卡片的位置不变。
4. 从清单里选一个不在外层的 preset，清单收起，它出现在外层最后一张，被选中，前面的卡片没动。
5. 「全部 N」和「更多」都能打开清单；清单按 Agent 分组，每行有模型名、模型 id、effort，选中的标「当前」，设备上没有的标「设备没有」，每行有常显的「移除」。
6. 移除一个 preset 后它马上从清单消失，撤销后回到原位；刷新页面、在另一台设备上打开，结果一致；撤销过的 preset 下次打开表单仍按原来的使用时间排。
7. 移除当前选中的 preset，这一行的值不变，变成「自定义」卡片，能再存为 preset；已经存了这个组合的 Issue 打开后配置不变。
8. 后续会话四行折叠时和现在一样，是一行摘要加「改」，没有卡片。点「改」后下面展开新的选择组件：跟随时第一张「跟随」被选中，下面有「当前：…」一行；选了自己的 preset，上面的摘要马上变成它；再点「跟随」能回去；「收起」后摘要是选好的值。
9. 没有任何 preset 时只有当前值一张卡片和一句提示；设备上没有的模型虚线显示并提示原因。
10. 7 个用到选择组件的地方都是新样子（后续会话行是点「改」以后），选了的值和以前一样保存、一样生效。

## Tech Design

### 现状

- **选择组件**：`apps/web/src/features/agents/AgentPicker.tsx` 的 `AgentPicker`，一个原生 `<select>` 列出 preset（`presetText` 写成 `Agent 名 · 模型 id · effort`），值不对应 preset 时多一项「自定义：…」，有 `follow` 时第一项是跟随、下面一行「当前：…」（`currentText`）。右边「细选」打开 `AgentPickerDialog.tsx`（底部 Sheet，内嵌 `features/session/AgentSelector.tsx` 的设备目录选择，「存为 preset」后 `sync.refreshAgentPresets()`）。下面依次是读不到 preset / 目录的 `ApiFault`、读取中、`selectionProblem` 的 `CautionBox`。props（`directory`、`value`、`onChange`、`follow`、`agents`、`planMode`、`effortOptional`、`disabled`、`label`、`labelHidden`、`labelAside`）被 7 处调用：`features/issue/InitialSession.tsx`、`features/issue/FollowUpList.tsx`、`features/session/NewSessionDialog.tsx`、`features/session/ExecutePlanDialog.tsx`、`features/worktree/MergeDialog.tsx`、`features/prompts/SideAgentSettings.tsx`、`features/prompts/FollowUpAgentSettings.tsx`。
- **后续会话行**：`features/issue/FollowUpList.tsx` 的每一行是勾选框、名字、一行摘要（`lib/follow-ups.ts` 的 `rowSummary`，跟随时是「跟随提示词页 · Agent 名 · 模型 id · effort」）和「改」按钮；点「改」才在下面渲染 `AgentPicker`（`labelHidden`，带 `follow`），一次只开一行（`open` 状态），按钮变「收起」。
- **写法和判断**：`apps/web/src/lib/agent-picker.ts`：`presetOf`（按 effort 解析后的组合找 preset）、`presetText`、`selectionText`、`currentText`、`defaultExecution`（上次新建 Issue 的选择 → `lastUsedId` 的 preset → Opus xhigh）。测试在 `apps/web/test/agent-picker.test.ts`。
- **preset 的读写**：Web 的 `useAgentPresets()`（`app/queries.ts`，`staleTime: 0`，组件出现就重读）；`api.listAgentPresets / saveAgentPreset / useAgentPreset`（`lib/api/client.ts`）。类型 `AgentPreset`、`AgentPresetState` 现在声明在 Web 的 `lib/api/agent-presets.ts`，不在 `packages/http`。
- **Server**：`apps/server/src/domain/agent-presets.ts` 的 `AgentPresets`（`list`、`save` 按 agent/model/effort 去重、`use` 写 `lastUsedId`），路由在 `apps/server/src/http/app.ts`（`GET/POST /api/agent-presets`、`POST /api/agent-presets/:id/use`），`api-contract.ts` 的 `API_ROUTES` 有这三条。存储是 `agent_presets` 表（`apps/server/src/db/schema.ts`）：每个用户一行，`presets` 是 JSON 数组 `{ id, agent, model, modelName, effort }[]`（按存的先后），`lastUsedId` 一列。测试在 `apps/server/test/agent-presets.test.ts`。
- **现在什么时候记「用过」**：只有 `NewSessionDialog`、`ExecutePlanDialog` 确认时由 Web 调 `/use`。新建 Issue 保存时 Server 在同一事务里调 `rememberChoices`（`domain/issues.ts` 的创建和草稿 PATCH，草稿只在 `choicesChanged` 时），记的是「上次新建 Issue 的选择」，不碰 preset。
- **Storybook**：`apps/web/src/storybook/fake-server/projects.ts` 抄了一份 preset 的读写，`world.ts` 有 `agentPresets`；核心页面故事 `pages/IssueFormPage.stories.tsx` 里有这个组件。

### 方案

选择组件的外观和交互整体重写，props 不变，7 个调用处不用改。排序由 Server 算：每个 preset 记自己的最近使用时间，`GET` 按它排好返回；Web 在组件出现时冻结一次顺序。新建 Issue 保存时由 Server 在记「上次的选择」的同一个事务里把初始会话用的 preset 记成用过。移除是打墓碑，撤销是去掉墓碑，所以撤销能把 id、使用时间、位置原样带回来。

关键决策：

1. **排序在 Server 算，`lastUsedId` 由使用时间推出**。每个 preset 加 `usedAt`，`list` 按它从新到旧排、没用过的按存的先后倒序排在后面，`lastUsedId` 是排在第一个且用过的那个。这样各设备看到的顺序一致，Web 不另算，`defaultExecution` 不用改。否决：Web 用 localStorage 自己记顺序（换设备不一致）；保留 `lastUsedId` 列和 `usedAt` 并存（两份会对不上）。
2. **新建 Issue 的「用过」由 Server 记**，在 `rememberChoices` 的两处调用旁边各加一行，用同一个时间戳。否决：Web 保存 Issue 后再调 `/use`。那样要多一次请求，不在一个事务里；草稿「有变化才记」还得在 Web 再算一遍。执行 plan、新建会话仍由 Web 调 `/use`，不动。
3. **移除打墓碑**（`deletedAt`），撤销调 `restore`，原 id 和 `usedAt` 都在，下次打开表单仍在原来的位置。墓碑不清理：同一账号的组合数量有限（Agent × 模型 × effort），JSON 很小。再存同一个组合时复活这条（清掉 `deletedAt` 和 `usedAt`，当成新存的）。否决：撤销时重新 POST，那样 id 会变、使用记录会丢，下次打开表单它掉到最后。
4. **顺序冻结在 Web 组件里**：组件第一次拿到 preset 列表时记下 id 的顺序，之后重读只做三件事：新出现的 id 加在末尾，移除的去掉，撤销回来的放回原位。用一个纯函数实现，方便单测。
5. **一行几张由组件宽度算**：`ResizeObserver` 量组件宽度，`cols = floor((宽度 − 「更多」宽度) / (卡片最小宽度 + 间距))`，至少 1；卡片最小宽度窄屏 80px、宽屏 104px，「更多」窄屏 56px、宽屏 72px，以 480px 为界（和设计稿一致）。否决：CSS 自动换行再藏溢出。那样要先渲染再量，选中的卡片顶替最后一张的规则也不好做。
6. **HTTP 类型搬进 `packages/http`**：这次本来就要改这些类型，顺手照根目录 `AGENTS.md`「HTTP 结构只在 `packages/http` 声明」搬过去。

### 数据变动

- **`agent_presets.presets` 的每一项**变成 `{ id, agent, model, modelName, effort, usedAt: string | null, deletedAt: string | null }`，时间都是 ISO 字符串。`schema.ts` 里 `$type` 跟着改。
- **`lastUsedId` 列删掉**，返回里的 `lastUsedId` 改成从 `usedAt` 推出。
- **迁移**（按 `apps/server/AGENTS.md`「迁移」：先对 `tmp/` 下的拷贝生成，对 `data/dev.sqlite` 的拷贝演练过再放进 `drizzle/`）：
  1. 手写一条回填 SQL：用 `json_each` / `json_set` / `json_group_array` 把每一项补上 `usedAt` 和 `deletedAt`，`id` 等于这一行 `lastUsedId` 的那一项的 `usedAt` 填迁移时间，其余填 null。数组要保持原来的先后（`json_group_array` 依赖 `json_each` 的顺序，SQLite 3.44 起可以在聚合里写 `ORDER BY key`；先确认 Node 内置 SQLite 的版本）。
  2. drizzle-kit 生成的删列语句（预计是 `ALTER TABLE agent_presets DROP COLUMN ...`；如果生成的是重建表，就检查 `INSERT INTO __new_… SELECT` 列全了）。
  3. 回填写进 `test/migration.test.ts`：有 `lastUsedId` 的行、`lastUsedId` 为空的行、`lastUsedId` 指向已经不在数组里的 id。在 live 执行过之后删掉这些回填测试。
  - 代码读取时仍把缺字段的项当成 `usedAt: null, deletedAt: null`，作为兜底。
- **HTTP**（`packages/http` 新文件 `agent-presets.ts`，从 `index.ts` 导出）：
  - `AgentPreset = { id, agent, model, modelName, effort, usedAt: string | null }`（墓碑不出现在返回里，所以没有 `deletedAt`）；`AgentPresetState = { presets, lastUsedId }`；`SaveAgentPresetInput = { agent, model, modelName, effort }`。
  - `GET /api/agent-presets`：`presets` 按最近使用排好，不含已移除的。
  - `POST /api/agent-presets`：不变；同一组合是墓碑时复活。
  - `POST /api/agent-presets/:id/use`：写 `usedAt = 现在`；已移除的也是 404。
  - 新增 `DELETE /api/agent-presets/:id` → `AgentPresetState`；不存在、不属于自己、已经移除的都是 404 `not_found`。
  - 新增 `POST /api/agent-presets/:id/restore` → `AgentPresetState`；不是自己的墓碑就 404。
  - `API_VERSION` 52 → 53（`packages/connection/src/version.ts`；写 plan 时是 37，实施时已到 52），`api-contract.ts` 的 `API_ROUTES` 加两条，根目录运行 `pnpm api:contract --record --base HEAD` 追加指纹。

### 逻辑变动

**`packages/http`**

- 新增 `src/agent-presets.ts`（上面的三个类型），`index.ts` 导出。这个包的改动单独提交，在提交说明里写明原因。

**Server**

- `src/domain/agent-presets.ts`：
  - 内部读出整份数组时补齐缺的字段。
  - `list(userId)`：滤掉墓碑，按 `usedAt` 从新到旧排序，没用过的按数组里的先后倒序排在后面；`lastUsedId` 取排在第一个且 `usedAt` 不为空的。
  - `save`：同一组合已存在时更新 `modelName`；如果它是墓碑，就清掉 `deletedAt` 和 `usedAt`。
  - `use`：写 `usedAt`。
  - 新增 `remove(userId, id)` 写 `deletedAt`，`restore(userId, id)` 清 `deletedAt`。
  - 新增导出函数 `markPresetUsed(tx, userId, selection, at)`：按 agent/model/effort 全等找没移除的那一项，找到就写 `usedAt`，找不到什么都不做。写法照 `issue-choices.ts` 的 `rememberChoices`，接收事务 `Tx`。
  - 读写要能接收事务：把读写行的部分抽成接收 `Db | Tx` 的函数，类和 `markPresetUsed` 共用。
- `src/domain/issues.ts`：在 `rememberChoices(tx, userId, created, timestamp)` 后面调 `markPresetUsed(tx, userId, { agent: created.agent, model: created.model, effort: created.effort }, timestamp)`；草稿 PATCH 里 `choicesChanged` 为真的分支同样调。`agent` 或 `model` 为空就跳过。
- `src/http/app.ts`：加 `app.delete('/api/agent-presets/:id', …)` 和 `app.post('/api/agent-presets/:id/restore', …)`。
- `src/http/api-contract.ts`：`API_ROUTES` 加这两条。
- `src/db/schema.ts`：`presets` 的 `$type` 加两个字段，删掉 `lastUsedId` 列。

**Web**

- `lib/api/agent-presets.ts`：删掉，`AgentPreset`、`AgentPresetState` 改从 `lib/api/types.ts` 转出（它转出 `@vibench/http`），引用它的文件跟着改 import。
- `lib/api/client.ts`：加 `deleteAgentPreset(id)`（DELETE）、`restoreAgentPreset(id)`（POST）。
- `lib/agent-picker.ts`，新增纯函数，都在 `test/agent-picker.test.ts` 里测：
  - `effortLevel(effort)`：low…max 对应 1–5，其他值和 null 是 0，0 时不画档位条。
  - `stableOrder(previous, ids)`：决策 4 的冻结顺序。
  - `rowCards({ order, value, follow, cols })`：返回外层要画的卡片（跟随、preset、自定义）和还有几个没露出来，「选中的总看得见」在这里实现。
  - `modelLabel(selection, entries)`：卡片和「当前：」用的模型名，preset 用 `modelName`，自定义和跟随用目录里的 `displayName`，都没有就用模型 id。
  - `currentText` 改成「当前：模型名 · effort」，它的测试同步改；`presetText`、`selectionText` 仍用于悬停提示和读屏标签。
- `features/agents/AgentPicker.tsx` 重写，props 不变：
  - 标题行：名字、`labelAside`、「全部 N」、「细选」。
  - 外层一行，用 `role="radiogroup"`，卡片是 `role="radio"` 的按钮，最后是「更多」，带 `aria-expanded` 和 `aria-controls`。
  - 展开的清单。
  - 清单下面依次是：移除的结果行（带「撤销」）、「这个组合不在 preset 里。存为 preset」、「当前：…」、`ApiFault` / 读取中 / `CautionBox`（保持现在的顺序和文案）。
  - 「存为 preset」直接调 `saveAgentPreset`，带上目录里的 `displayName`。
  - 移除、撤销用 `useMutation`，成功后 `sync.refreshAgentPresets()`，同一页的其他选择组件也跟着更新。
  - `disabled` 时外层卡片、「更多」、清单都不可操作。
- 新增 `features/agents/PresetList.tsx`（清单）、`features/agents/EffortGauge.tsx`（5 格档位条，矩形，不用圆）。样式照设计稿 B 版清单的那一段 CSS 和 `apps/web/DESIGN.md`：卡片 4px 圆角、1px `input` 边；选中是 1px 墨色内圈，不变卡面；「更多」展开时是 `pressed-in`；清单 `card` 底、分组之间 `rule` 线；按钮用 `Button` 的 `secondary`，大小 `xs` / `sm`；移除不用红色。改 `apps/web` 的 `.ts` / `.tsx` 先读 `apps/web/AGENTS.md`。
- `features/agents/AgentPickerDialog.tsx`：不改。
- `features/issue/FollowUpList.tsx`、`lib/follow-ups.ts` 的 `rowSummary`：不改。折叠的样子、摘要的写法、「改 / 收起」都和现在一样，只是「改」展开的 `AgentPicker` 换了样子。`AgentPicker` 在 `labelHidden` 时标题行只剩右边的「全部 N」和「细选」，要靠右放。
- `storybook/fake-server/projects.ts`：`listAgentPresets` 按 `usedAt` 排序、滤掉墓碑；加 `deleteAgentPreset`、`restoreAgentPreset`；`useAgentPreset` 写 `usedAt`。`world.ts` 的类型跟着改。`IssueFormPage.stories.tsx` 的 world 给 6–12 个带 `usedAt` 的 preset，让「更多 +N」露出来。

**文档**

- `kb/docs/web/agent-config.md`：「一份配置从哪来」（一行卡片、全部清单、移除）、「怎么写」（卡片和「当前：」的新写法）、「代码在哪」（`PresetList`、`EffortGauge`）。
- `kb/docs/server-api.md`「账号的 Agent presets」：排序、`usedAt`、移除和撤销、新建 Issue 保存时记用过。
- `apps/web/DESIGN.md` 的 Domain parts 表里 `AgentPicker` 一行补一句外观。
- `kb/docs/glossary.md` 的 Agent presets 一行不用改。

### 实施步骤

- [x] 1. `packages/http` 加 preset 的类型，Web 改从 `@vibench/http` 引用，删掉 `lib/api/agent-presets.ts`；typecheck 通过。单独提交。
- [x] 2. Server：先在 `test/agent-presets.test.ts` 写排序、移除、撤销、复活、404 的测试，再改 `domain/agent-presets.ts` 和路由，通过。
- [x] 3. Server：先在 `test/issue-choices.test.ts`（或新文件）写「新建 Issue 保存时记用过」的测试，再改 `domain/issues.ts`，通过。
- [x] 4. 迁移：对拷贝生成和演练，补 `test/migration.test.ts` 的回填用例，放进 `drizzle/`，再换上新的 `schema.ts`。
- [x] 5. `API_VERSION` 加一、`api-contract.ts` 加路由、`pnpm api:contract --record --base HEAD`。
- [x] 6. Web：先给 `lib/agent-picker.ts` 的新函数写测试，再实现。
- [x] 7. Web：重写 `AgentPicker.tsx`，新增 `PresetList.tsx`、`EffortGauge.tsx`，`client.ts` 加两个方法。
- [x] 8. Storybook 的假 Server 和 `IssueFormPage` 故事的数据；在故事里截图，看桌面和手机宽度、清单展开、移除和撤销。
- [x] 9. dev 组里走一遍 7 个调用处（见「测试与验证」），截图归档到 `tmp/2026-11-12-model-picker/screenshots/`。执行 plan、合并两个弹层因 dev 库里没有能打开它们的 Issue 没有实测，同一个组件、props 不变。
- [x] 10. 更新文档；根目录 `pnpm test --changed`、`pnpm typecheck`、`pnpm test:stories`（按根 `AGENTS.md`「测试」，全量 `pnpm test` 和 `test:hosted` 不在日常开发里跑）。

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 1 卡片写法、一行几张、「更多 +N」 | `agent-picker.test.ts` 测 `rowCards` 的张数和 `+N`；`IssueFormPage` 故事截图，桌面和 390 宽各一张 |
| 2 按最近使用排序 | Server：先 `use` 三个、再新建 Issue 用第四个，`GET` 的顺序是第四、第三、第二、第一，没用过的在后、后存的在前；`lastUsedId` 是第一个。dev 组实际新建三个 Issue 后看外层顺序 |
| 3 表单打开期间不动 | `stableOrder` 的单测：重读时顺序不变、新增的放末尾、移除的去掉、撤销的放回原位 |
| 4 从清单选靠后的顶替最后一张 | `rowCards` 单测；故事里点清单最后一行，看它出现在外层最后一张 |
| 5 清单内容 | 故事截图（展开态）：分组、模型 id、「当前」、「设备没有」、常显的「移除」 |
| 6 移除、撤销、跨设备 | Server：DELETE 后 `GET` 不含它，再 `use`、DELETE 是 404；restore 后 id 和 `usedAt` 不变、位置回来；另一个客户端读到的一样；同组合 POST 能复活。Web：dev 组里移除后撤销，刷新页面再看 |
| 7 移除选中的变自定义 | `rowCards` 单测（值不对应 preset 时出自定义卡）；dev 组里移除选中的那个，看卡片和「存为 preset」；打开一个已存这个组合的 Issue，配置不变 |
| 8 后续会话行 | `rowCards` 单测（有 follow 时第一张是跟随）；`IssueFormPage` 故事截图两张：后续会话折叠时（和改之前一致），点开一行「改」后；dev 组里在展开的组件里换一个 preset，看摘要跟着变 |
| 9 空、设备没有 | 故事里给空的 presets、一个设备目录里没有的模型，各截一张 |
| 10 7 处都能用 | dev 组逐个打开：新建 Issue、Issue 设置的后续会话行、新建会话、执行 plan、合并弹层、提示词页 Reporter、提示词页执行默认；选一个保存或启动，看保存的值和会话配置 |
| 新建 Issue 记用过 | Server 测试：创建 Issue 记初始会话的 preset；存草稿也记；草稿再存且选择没变不记；组合不是 preset 不记；在一个事务里（创建失败不留使用记录） |
| 迁移 | `test/migration.test.ts` 的回填用例；对 `data/dev.sqlite` 的拷贝演练 |

这次不改会话逻辑、Dispatcher 和协议，不需要对着真实的 claude 走查。

### 风险与待定

- **SQLite 的 JSON 聚合顺序**：回填要保持数组的先后。`ORDER BY` 写在聚合里需要 SQLite 3.44 以上，先确认 Node 内置 SQLite 的版本；不行就靠 `json_each` 的自然顺序，并在迁移测试里断言顺序。
- **删列迁移**：确认 drizzle-kit 生成的是 `DROP COLUMN` 而不是重建表；是重建表就按 `apps/server/AGENTS.md` 检查列。
- **effort 为空的组合**：Server 记新建 Issue 的用过时按全等匹配。Issue 存的是 effort 为空、preset 存的是模型默认档时匹配不上，这次就不记。实际很少出现：新建 Issue 的默认值都写了具体档位，从 preset 选的也带档位。
- **宽度很窄的地方**（提示词页、窄 Sheet）：`cols` 可能只有 1。至少要保证选中的那张和「更多」都在，实现时在 320px 宽下看一眼。
- **`lastUsedId` 语义变了**：以前只有执行 plan、新建会话写它，现在新建 Issue 也会写。`defaultExecution` 排在「上次新建 Issue 的选择」之后才用到它，新 Issue 的默认值不会因此变化，但要在 `agent-picker.test.ts` 的 `defaultExecution` 用例里确认。
