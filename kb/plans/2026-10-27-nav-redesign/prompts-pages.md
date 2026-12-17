---
created: 2026-10-27
tags:
  - spec
  - web
  - prompts
---

# 提示词列表和详情

[总 plan](index.md) 的第三期，依赖[第一期](nav-header.md)的顶栏和面包屑。设计稿：[`prompts.html`](mockups/prompts.html)、[`prompt-detail.html`](mockups/prompt-detail.html)。

## PRD

### 背景

提示词页把七个提示词、Side Agent 的模型、Code Review 和验收的默认 Agent、会话模板全部排在一页里。要改其中一个得滚很久；每个提示词都摊开着编辑框，页面很长，也看不出哪些改过。

### 目标

先看到一张按用途分组的列表，每个提示词一行，看得出改没改过、用在哪里；点进去只改这一个。

### 功能与交互

#### 列表页（`/prompts`）

- 面包屑「提示词」，顶栏的「提示词」按钮显示为按下。
- 开头一段说明，和现在页面开头的说明相同。
- 分组，组名是小标题，组内一张列表卡片：

| 组 | 提示词，按这个顺序 |
|---|---|
| 做完之后的接力 | Code Review、验收、自我验收、返工 |
| worktree | 合并 |
| 每条会话都带 | 会话说明 |
| Side Agent | 找总结 |
| 会话模板 | 内置的「返工」，然后是用户自己的模板 |

- 以后 Server 多出一个这里没列的提示词，它出现在最后一个提示词组之后的「其他」组里，不会丢。
- 提示词的每一行：
  - 左边一个图标，各提示词不同，见设计稿。
  - 标题和一块牌子：「默认」白牌或「已修改」黑牌。
  - 改过的，右边写「修改于 〈多久前〉」。
  - 下面一行是它的用途（Server 给的说明），一行放不下截断。
  - Code Review、验收多一行「默认 Agent：〈与执行相同，或 Agent · 模型 · effort〉」；找总结多一行「模型：〈模型〉」。
  - 右边一个箭头。点整行进入它的页面。
- 会话模板组：
  - 标题行右边是「新建模板」，进入新建模板的页面；下面一行说明（新建会话时可以选一个起草）。
  - 内置「返工」一行：「内置」白牌，默认会话名（等宽字体），说明「正文就是上面的『返工』提示词，在那里改，不能删除」。点它进入「返工」提示词的页面。
  - 用户模板一行：标题、默认会话名（等宽字体）、修改时间、正文第一行（截断）。点它进入这个模板的页面。
- 加载中是几行灰色占位；读不到时显示错误框和「再试一次」。

#### 一个提示词的页面（`/prompts/〈提示词〉`）

- 面包屑「提示词 / 〈标题〉」，手机上是「‹ 提示词」。
- 开头：用途说明。下面一行是「已修改」牌和「修改于 2 天前（时刻）」，或「默认」牌和「用的是默认内容」。右边「恢复默认」（改过时才有），点了在原地问一句，和现在一样。
- 1024px 以上分两栏，左边宽、右边约 320px：
  - **左栏**：「编辑 / 预览」切换，然后是编辑框（或预览）。编辑框下面一行小字：预览里可以选一个 Issue，看 Server 填好变量后发出的原文。
  - **右栏**：
    - 「变量」列表，点一个插到光标处，光标留在编辑框里，和现在一样。
    - 这个提示词附带的设置：
      - 找总结：Side Agent 的模型。
      - Code Review、验收：这一环的默认 Agent。
      - 内容和现在页面上对应的那一段相同，各自有自己的「撤销修改 / 保存」。
- 1024px 以下一栏：编辑框（或预览）、变量、附带的设置，从上到下。
- 底部常驻的保存栏只管提示词正文：一行状态（没有修改。/ 有没保存的修改… / 不能保存的原因 / 已保存…），「撤销修改」和「保存」，和现在一样。
- **有没保存的修改时离开这一页**（点面包屑、顶栏、菜单、浏览器后退），先在原地问一句「有没保存的修改，离开会丢掉」，「留下」和「放弃修改」。附带设置里没保存的修改也算。
- 地址里的提示词不存在：显示「没有这个提示词」和回到提示词列表的链接。

#### 会话模板的页面

- 已有模板（`/prompts/templates/〈模板〉`）：
  - 面包屑「提示词 / 〈模板名〉」。
  - 内容是现在模板编辑框里的字段：模板名、默认会话名、编辑 / 预览、正文和变量。布局和提示词页相同：变量在右栏，保存栏在底部。
  - 开头右边是「删除」，点了在原地确认，删除后回到提示词列表。
- 新建（`/prompts/templates/new`）：
  - 面包屑「提示词 / 新建模板」，字段为空。
  - 保存后进入这个新模板的页面。
- 名字重复等 Server 拒绝的情况，错误显示在保存栏上方，和现在一样。离开时的确认同上。

#### 其他入口

- 新建会话面板里「模板在提示词页里管理」的链接，进入提示词列表并滚到会话模板组。
- 选内置「返工」模板时，那句话里的链接进入「返工」提示词的页面。

### 不做的事

- 不改提示词的内容、变量和预览的逻辑。
- 不改 Side Agent 模型和接力默认 Agent 的选择方式，只是挪到对应提示词的页面上。
- 不在列表页直接编辑。
- 不做提示词的版本历史。

### 验收标准

- 列表页按上表分组排列，每行写着默认或已修改，改过的写修改时间。
- Code Review、验收的行写出默认 Agent，找总结的行写出模型。
- 点任一行进入它自己的页面，面包屑是「提示词 / 标题」。
- 提示词页上能编辑、预览、插入变量、保存、撤销、恢复默认，结果与现在一样。
- 找总结的页面上有 Side Agent 的模型设置；Code Review 和验收的页面上有默认 Agent 设置；其他提示词的页面上没有。
- 改了正文没保存就点面包屑离开，会被问一句：选「留下」留在原页、修改还在，选「放弃修改」才离开。
- 地址里写一个不存在的提示词，看到「没有这个提示词」。
- 会话模板：从列表新建一个、保存后进入它的页面；修改后保存；删除后回到列表、列表里没有它。内置「返工」点进去是「返工」提示词的页面。
- 新建会话面板里的提示词页链接进入列表并定位到会话模板组。
- 1024px 以上编辑框和变量左右并排，1024px 以下上下排列。

## Tech Design

### 现状

- **接口**（`packages/http/src/prompts.ts`、`packages/http/src/follow-ups.ts`，路由在 `apps/server/src/http/app.ts`）：
  - 提示词：
    - `GET /api/prompts` 返回 `PromptView[]`（`key、title、purpose、content、defaultContent、customized、updatedAt、variables`），顺序由 Server 的 `DEFAULTS`（`apps/server/src/domain/prompts.ts`）决定：`merge、session_note、self_acceptance、rework、summary_locator、review、acceptance`。
    - `PUT /api/prompts/:key` 保存，`DELETE /api/prompts/:key` 恢复默认。
    - `POST /api/prompts/:key/preview` 预览。
    - 没有单个提示词的 GET。
  - Side Agent 的模型：`GET/PUT /api/side-agent-settings`。
  - 接力环节的默认 Agent：`GET/PUT /api/follow-up-agent-settings`（`review`、`acceptance`，`null` 表示与执行相同）。
  - 会话模板：`GET/POST /api/session-templates`、`PUT/DELETE /api/session-templates/:id`；内置的 `rework` 写入返回 409 `template_builtin`，要经 `/api/prompts/rework` 改。
- **页面**：`apps/web/src/pages/PromptsPage.tsx` 一页渲染全部：
  - 对 `usePrompts()` 的每一项渲染一个 `PromptEditor`（定义在同一个文件）。
  - `summary_locator` 后面渲染 `<SideAgentSettings/>`，`review`、`acceptance` 后面渲染 `FollowUpDefault` → `<FollowUpAgentSettings kind/>`。
  - 最后是 `<SessionTemplates/>`（`features/prompts/SessionTemplates.tsx`）。
- **`PromptEditor`** 自己保存 `draft`、`saved`、`tab`、`confirmReset`：
  - 标题、`Plate`、恢复默认和原地确认。
  - `EditTabs`、`Editor`（编辑框加变量）、`Preview`（按 `previewIssues(useWorkbench())` 选 Issue），都在 `features/prompts/prompt-fields.tsx`。
  - 底部常驻的保存栏。
- `SideAgentSettings`、`FollowUpAgentSettings`、`SessionTemplates` 里的 `TemplateEditor` 各有自己的草稿和保存行（不常驻）。没有离开页面的拦截。
- 写入经 `sync.storePrompt`（`lib/sync.ts`）；保存 `rework` 时它也更新内置模板。
- **指向提示词页的链接**：
  - `features/session/NewSessionDialog.tsx` 里「模板在提示词页里管理」。
  - `features/prompts/SessionTemplates.tsx` 内置行的「去修改」，用 `promptAnchor('rework')`（`prompt-fields.tsx`）滚动到锚点。
- 路由器是 react-router 的数据路由（`createBrowserRouter`），`useBlocker` 可用。

### 方案

不改接口。`/prompts` 改成列表页，新增提示词详情、模板详情、新建模板三个路由。`PromptEditor`、`SideAgentSettings`、`FollowUpAgentSettings`、`TemplateEditor` 原样挪到详情页，草稿本来就是每个编辑器自己的，挪过去不用改状态。分组写成 `lib/prompts.ts` 里的一张表，先写测试。离开时的确认用 `useBlocker`，各编辑器把「有没有没保存的修改」报给页面。

关键决策：

- **详情页从列表的查询里取这一项**（`usePrompts().data.find`），不加单个提示词的 GET。列表只有七项，缓存里已经有。
- **附带的设置各自保存，不并进底部保存栏。** 它们是不同的接口、不同的出错方式，合在一个按钮里要处理一半成功一半失败。被否决：一个保存按钮管全部。
- **离开确认只做应用内导航**（`useBlocker`），关标签页和刷新加 `beforeunload`。浏览器对 `beforeunload` 只给通用提示，可以接受。

### 数据变动

无。

### 逻辑变动

- `app/paths.ts`：
  - `prompt(key)` → `/prompts/${key}`。
  - `sessionTemplate(id)` → `/prompts/templates/${id}`。
  - `newSessionTemplate()` → `/prompts/templates/new`。
  - `prompts()` 保留；加 `promptsTemplates()` → `/prompts#templates`，或在 `prompts()` 上加 hash 参数。
- `app/routes.tsx`：
  - `prompts/templates/new` → `SessionTemplatePage`。
  - `prompts/templates/:templateId` → `SessionTemplatePage`。
  - `prompts/:promptKey` → `PromptPage`。
  - 前两条写在 `:promptKey` 之前。
- `lib/prompts.ts`：
  - 新增 `PROMPT_GROUPS`（组名和 key 的顺序，见 PRD 的表）。
  - 新增 `groupPrompts(prompts: PromptView[])` → 组的数组：按表排，不认识的 key 进最后的「其他」组（保持 Server 的顺序），空组不出现。
  - 新增 `PROMPT_ICONS`，key 到 lucide 图标名，不认识的用通用图标。
- `pages/PromptsPage.tsx` 改成列表：
  - 读 `usePrompts()`、`useSideAgentSettings()`、`useFollowUpAgentSettings()`、`useSessionTemplates()`（名字以 `app/queries.ts` 里实际的为准）。
  - 渲染分组和 `PromptRow`；最后是 `TemplateList`，`id="templates"`。
  - 默认 Agent 那一行的文字复用 `FollowUpAgentSettings` 里显示当前选择的函数；没有现成的就从里面抽一个到 `lib/follow-ups.ts`。
- 新增 `pages/PromptPage.tsx`：
  - 按 `promptKey` 取 `PromptView`，找不到就显示没有这个提示词。
  - 渲染挪过来的 `PromptEditor`（从 `PromptsPage.tsx` 移到 `features/prompts/PromptEditor.tsx`），右栏插槽里按 key 放 `SideAgentSettings` 或 `FollowUpAgentSettings`。
- 编辑框和变量拆开：`prompt-fields.tsx` 的 `Editor` 拆成 `PromptTextarea` 和 `VariableList`，两者共用一个插入函数（拿着编辑框的 ref，插入后把光标放回去）。`PromptEditor` 在 1024px 以上把 `VariableList` 放右栏，以下放在编辑框下面。
- 新增 `pages/SessionTemplatePage.tsx`：
  - 把 `SessionTemplates.tsx` 里的 `TemplateEditor` 挪成独立组件 `features/prompts/TemplateEditor.tsx`，去掉「在列表里原地展开」的部分，布局同 `PromptEditor`。
  - 删除按钮和原地确认挪到页面开头。
  - 新建保存后 `navigate(paths.sessionTemplate(id), { replace: true })`。
  - 内置模板的 id 进这个页面时，重定向到 `paths.prompt('rework')`。
- 新增 `features/prompts/use-leave-guard.ts`：
  - `useLeaveGuard(dirty: boolean)` 用 `useBlocker(dirty)` 拦应用内导航，并在 `dirty` 时挂 `beforeunload`。
  - 返回 blocker 给页面渲染原地确认（`CautionBox`，「留下」和「放弃修改」）。
  - `PromptEditor`、`SideAgentSettings`、`FollowUpAgentSettings`、`TemplateEditor` 各加一个 `onDirtyChange` 回调，页面汇总。
- `SessionTemplates.tsx`：只留列表部分（`TemplateList`），内置行和用户模板行都是到详情页的链接，删掉原地编辑和「去修改」的滚动。
- `prompt-fields.tsx` 的 `promptAnchor` 不再被用就删掉。
- `NewSessionDialog.tsx`：模板说明的链接改到 `paths.promptsTemplates()`；选中内置返工时链到 `paths.prompt('rework')`。
- 列表页落到 `#templates` 时滚到会话模板组：在列表数据读到之后滚一次。

**文档**

- `apps/web/DESIGN.md` 的 Prompts 一节：改成列表页和详情页两部分，写入分组、行的样子、两栏布局、离开确认；删掉「在列表里原地编辑模板」的描述。
- `apps/web/AGENTS.md` 里提到提示词页结构的地方（如有）同步。

### 实施步骤

- [x] 先写 `test/prompts.test.ts` 里分组的用例，再写 `PROMPT_GROUPS`、`groupPrompts`。
- [x] 加 paths 和路由；`PromptEditor` 挪到 `features/prompts/PromptEditor.tsx`，拆出 `PromptTextarea`、`VariableList`；新建 `PromptPage`，附带设置放右栏。
- [x] `PromptsPage` 改成分组列表和模板列表。
- [x] `TemplateEditor` 独立，新建 `SessionTemplatePage`（新建、修改、删除、内置重定向）；`SessionTemplates` 只留列表。
- [x] `useLeaveGuard` 和各编辑器的 `onDirtyChange`。
- [x] 改 `NewSessionDialog` 的链接；删掉不再用的 `promptAnchor`。
- [x] 故事和断言：`PromptsPage.stories.tsx` 拆成列表和详情的故事，新增 `SessionTemplatePage.stories.tsx`。
- [x] 更新 `DESIGN.md`；`dev` 组实机走查，截图归档。（`DESIGN.md` 由 nav-p3-prompts 更新；实机走查见 `私有归档·2026-10-28-nav-p3-accept.md`，截图在 `tmp/2026-10-28-prompts-pages/`，10 条中 9 条通过；新建会话面板的链接在 dev 里打不开面板，并进第四期的验收）

### 测试与验证

逻辑测试（先写，`apps/web/test/prompts.test.ts`）：

- 七个已知的 key 按 PRD 的表分进四组，组内顺序正确。
- 多一个不认识的 key 时它进「其他」组；少一个 key 时那一组只少这一行；一组为空时整组不出现。

Storybook：

| 验收标准 | 故事与断言 |
|---|---|
| 分组和行 | 列表页：组名顺序；改过的一行有「已修改」和修改时间；Code Review 一行写默认 Agent，找总结一行写模型 |
| 进入详情 | 点「验收」一行后路由是 `/prompts/acceptance`，面包屑「提示词 / 验收」 |
| 编辑、预览、变量、保存、恢复默认 | 现有 `PromptsPage.stories.tsx` 里对 `PromptEditor` 的断言搬到详情页的故事里，行为不变 |
| 附带设置 | `summary_locator` 的详情有「Side Agent 的模型」；`review` 和 `acceptance` 有默认 Agent；`merge` 都没有 |
| 离开确认 | 改了正文后点面包屑「提示词」：出现确认，点「留下」仍在原页且内容还在；再点、选「放弃修改」进入列表 |
| 不存在的提示词 | `/prompts/nope` 显示「没有这个提示词」 |
| 会话模板 | 新建、保存后路由是新模板的地址；修改保存；删除后回到列表且没有这一行；内置返工的 id 重定向到 `/prompts/rework`；Server 拒绝重名时错误显示在保存栏上方 |
| 新建会话面板的链接 | `NewSessionDialog` 的故事里链接目标是 `/prompts#templates`；选内置返工时是 `/prompts/rework` |
| 两栏与一栏 | 桌面视口：变量列表在编辑框右边；手机视口：在编辑框下面 |

实机验收：在 `dev` 组改一个提示词并保存，在一条 Issue 的新建会话面板里确认模板链接；新建、修改、删除一个会话模板；截图归档到 `tmp/<日期>-prompts-pages/`。

### 风险与待定

- **`useBlocker` 在 Storybook 的内存路由里是否可用。** 故事用的是 `createMemoryRouter` 时可以；如果是普通的 `MemoryRouter`，要先改成数据路由，或者离开确认的故事只测 `beforeunload` 以外的部分。实现前先确认。
- **`FollowUpAgentSettings` 里显示当前选择的文字有没有可复用的函数**，没有要抽出来，注意别让列表页和详情页的说法不一致。
