---
created: 2026-11-14
tags:
  - plan-review
  - artifacts
  - web
  - server
---

# 第一期：认出 plan 里的产物链接，点开查看器

总 plan：[plan 里的产物](index.md)，先读它的「背景」「共用概念」。

## PRD

### 背景

见总 plan。这一期解决「点了走进死胡同」：plan 里指向本 Issue 产物的链接和路径能在原地点开，看到 plan 说的那一版；指向别处的相对链接不再跳到不存在的地址。

### 目标

审阅 plan 时，正文里提到的本 Issue 产物一眼能认出来，点一下就在查看器里看到 plan 说的那一版。

### 功能与交互

**哪些地方生效**：认产物只在 plan 的审阅里做，包括手机上的审阅页，和桌面上 Issue 页、Workbench 里打开的审阅。plan 卡片上的摘要、时间线不认产物。「相对链接不再跳转」这一条对所有 Markdown 生效（见下面「审阅以外的相对链接」）。

**认出产物引用**，两种写法都认：

- Markdown 链接，按链接地址认（链接文字随便写）。链接文字本身是行内代码时（#68 的写法）按链接认，只出一个标签。
- 行内代码里写的路径（不在代码块里，也不在链接里），比如 `` `kb/plans/x-mockups/a.html` ``。和待你处理里认路径的规则一致：完整写出产物的路径，或以 `/` 接在产物路径末尾的一段相对路径，并且只对上一个产物才算。

相对路径先按 plan 文件所在的目录解析；对不上时，再看它是不是某个产物路径的末尾一段（行内代码常写从仓库根目录起的路径），只对上一个产物才算。只认这个 Issue 的产物；附件、别的文件、别的 Issue 的产物都不算。

**对上了：产物标签**

- 链接或行内代码显示成产物标签：文件类型图标加原来的文字，带下划线，样式和待你处理里的路径标签一致。文字一字不改。
- 标签上的文字照常能选中、加批注、定位，包括从标签中间起选（手机上长按）。拖选结束时落在标签上不算点击，不打开查看器。
- 点标签打开现有的查看器，定位到 plan 说的那一版（见总 plan「共用概念」）；查看器里能照常在这个产物的版本之间切换。查看器能看的类型（图片、页面、文本等）在查看器里看，PDF 在新标签页打开，其余下载，和产物区一致。
- 批注盖在标签上时，点标签打开查看器，不弹出这条批注；这条批注从批注列表，或从它盖住的其他文字打开。
- 记下的那一版不是产物现在的最新版时（plan 交上来以后产物又出了新版本）：标签末尾有一个小圆点，悬停提示「plan 引用的是第 1 版，已有第 3 版」；打开查看器时顶部写同一句，照常能切到新版。
- 记下的那一版已被删除时，打开最新版，查看器顶部说明「plan 引用的版本已删除，打开的是最新版」。
- 读不到文件（设备离线、文件不在了）时，查看器照现有的方式说明。

**对不上的相对链接**：仍显示链接文字，但不是链接的样子；鼠标悬停或点一下，提示「不是这个 Issue 现有的产物，Vibench 打不开」（产物被整个删掉以后也是这句）。不再跳到 Vibench 里不存在的地址。

**审阅以外的相对链接**：时间线、Agent 的回复、待你处理、会话总结等所有 Markdown 里，相对路径的链接同样显示成不可点的文字，提示「相对路径的链接，Vibench 打不开」。这些地方不认产物（总 plan「不做的事」）。

**不变的**：网址链接（`https://…` 等）照旧在新标签页打开；页内锚点（`#…`）照旧；对不上的行内代码照原样显示。

**版本的记录**：一版 plan 交上来时（Agent 退出 plan mode，或 Reporter 交上 plan），Vibench 记下这一刻每个产物的最新版本，同一次回报一起交的产物也算。这个动作用户看不到，只体现在点开时打开的是哪一版。

### 不做的事

- 总 plan「不做的事」里的各项。
- 不改 plan 的原文，不改发给 Agent 的任何文字。

### 验收标准

- [x] plan 里相对 plan 文件目录写的链接，指向本 Issue 的 HTML 产物：显示成产物标签，点开查看器，看到这个页面。
- [x] 链接文字是行内代码的写法（#68）：只有一个标签，点一下只打开一次。
- [x] plan 里行内代码写的、从仓库根目录起的产物路径：同样显示成产物标签，点开查看器。
- [x] 同一次回报交了设计稿 V2 和 plan V1，之后设计稿出了 V3：审阅 plan V1 点开看到的是 V2，标签带小圆点，查看器顶部写明已有第 3 版；查看器里能切到 V3。
- [x] 这个功能上线前交的 plan 版本，点开看到产物的最新版，没有新版提示。（单元测试守着，验收没有实机造数据）
- [x] 交 V2 的会话被删除后，审阅 plan V1 点开看到最新版，查看器顶部写明 plan 引用的版本已删除。（单元测试守着，验收没有实机造数据）
- [x] 指向本 Issue 产物以外文件的相对链接：悬停或点一下有提示，不会跳转。
- [x] 时间线里 Agent 回复中的相对链接：不可点，有提示，不会跳到「地址不对」。
- [x] 网址链接仍在新标签页打开；页内锚点照旧。
- [x] 产物标签上的文字能照常加批注；上线前已有的批注位置不变。
- [ ] 在 iPhone 上长按标签中间的文字能起选、加批注；轻点标签打开查看器。
- [x] 批注盖住标签时，点标签打开查看器，关掉以后没有批注弹层。
- [x] 审阅页开着时这个 Issue 又交上一个产物，plan 里对应的行内代码变成标签，页面上已有的批注仍在原处。
- [x] Agent 退出 plan mode 交的 plan，里面写了产物的绝对路径：同样能认出、点开。

## Tech Design

### 现状

- **plan 正文的渲染**：`features/plan-review/PlanDocument.tsx` → `PlanMarkdown.tsx` → `components/Markdown.tsx`。链接一律是 `features/timeline/parts.tsx` 的 `ExternalLink`（`<a target="_blank">`，href 原样），所以相对链接被浏览器按审阅页的地址解析，落到 `app/routes.tsx` 的 `*`。`ExternalLink` 只有 `Markdown` 在用。`Markdown` 已经有 `renderInlineCode`（待你处理用它把路径画成 `PathChip`）：它对所有不在代码块里的行内代码都调，链接里的也调。
- **批注**：偏移按容器里的文本节点数（`lib/annotation-text.ts`，跳过 `not-annotatable` 里的）。把链接或行内代码换成标签时，只要文本节点不变，偏移就不变。批注库的实例只在 plan 的文字变了时重建（`features/plan-review/use-plan-annotator.ts` 的 effect 依赖 `[text]`）：现在渲染出的 DOM 只由文字决定，所以够用。
- **认路径的规则**：`lib/attention-report.ts` 的 `pathTarget`：路径完全相等，或以 `/` 接在末尾；只对上一个文件才算。它按文件计数，同一个产物几版路径相同会被当成「对上多个」，这里不能直接用。
- **标签与查看器**：`features/files/FileChip.tsx` 的 `FileChip` / `PathChip`（查看器能看的是 `<button>`，PDF 新标签页，其余下载，托管 Web 走 `DownloadTile`；图标是 svg，没有额外的文本节点）；`features/files/FileViewer.tsx` 的 `FileDialog({ issueId, files, index, onIndex, onClose })`，左右箭头在 `files` 之间切换。
- **审阅页的数据**：`features/workbench/WorkbenchPlanReview.tsx` 和 `pages/PlanReviewPage.tsx` 用 `useIssueItems(issueId)` 取这个 Issue 的全部 item（plan、产物、附件，每个带全部版本，版本的 `file.path` 是设备上的绝对路径），把 plan 的 `item`、`version` 和 `planOf(...)` 拼出的 `Plan` 交给 `PlanReview`。产物版本的 `file` 是 `IssueItemFile`，没有名字；名字在 item 上。
- **plan 版本的创建**：`apps/server/src/domain/issue-items.ts` 的 `addPlanVersion` 是唯一入口（由 `domain/sessions/plan-requests.ts` 调），Agent 退出 plan mode、Codex 的 plan、Reporter 交的 plan 都经过它。Reporter 的一次回报里，产物先建（`domain/reports.ts` 的 `submit`，第 157 行），plan 后建（`applyPlan`，第 165 行），在同一个事务里；没变的产物（sha256 相同）不出新版本。Agent 退出 plan mode 的 plan 在回合中途建版本，那时只有之前回合交的产物；plan mode 下本来写不了设计稿，不影响。
- **版本的删除**：删会话会删掉它交的产物版本，item 空了也删（`domain/sessions/removal.ts`）；plan 版本保留。产物的版本号会复用，版本的 `iiv_…` id 不会。

### 方案

Server 在 plan 版本创建时记一份快照：这一刻这个 Issue 每个产物的最新版本 id。Web 负责认引用：一个 rehype 插件在 Markdown 的语法树上，用 plan 文件的路径和产物文件的路径把链接和行内代码对上产物，给节点打上标记；渲染链接和行内代码的组件只读标记，再用快照决定打开哪一版。

关键决策：

| 决策 | 理由 | 被否决的备选 |
|---|---|---|
| 快照记全部产物，不只记 plan 里引用到的 | Server 不用解析 Markdown、不用复制一份认路径的规则；产物一个 Issue 只有几个到几十个，快照很小 | Server 解析 plan 找引用、只记引用到的：两边各有一份认路径的规则，会不一致 |
| 快照存成 plan 版本上的一个 JSON 列（产物 item id → 版本 id） | 只追加不修改；删掉的版本留下悬空的 id，正好用来认出「原版本已删除」；没有外键，删会话不用改它 | 单独一张关联表：要处理外键和删会话时的清理，拿到的信息并不更多。快照里再存一份路径（好认出「整个产物已删除」）：只为一句更准的提示，改用中性的说法就够了 |
| 老的 plan 版本不回填，列为空表示「没有记录」，Web 退回最新版 | PRD 定的规则；按时间回填会把推测当成记录 | 迁移里按创建时间回填 |
| 认路径在 Web 做，后备规则是「以 `/` 接在产物路径末尾、只对上一个产物」 | 和待你处理的规则一致；不需要会话的工作目录，会话被删也照样认得出 | 按会话工作目录解析：要多传一个 cwd，会话删了就没有 |
| 认引用放在 rehype 插件里，在语法树上给节点打标记，组件只读标记 | 链接里套行内代码在树上一次处理（标了链接就不看它里面的行内代码）；第二期插预览框用同一个插件、同一次判断 | 渲染时认（给 `Markdown` 加 `renderLink`，配现有的 `renderInlineCode`）：链接里的行内代码会被两边各认一次，画出按钮套按钮；第二期还得在树上再认一遍 |
| 链接换成标签时保留原来的子节点（文字、行内代码），只加图标 | 批注偏移按文本节点算，文本不变旧批注就不动 | 按产物名字重画文字：批注全部错位 |
| 查看器能看的产物，标签是 `<span role="button">`，不用 `FileChip` 的 `<button>` | 行内代码原本是能自由选中的文字；按钮里的文字在 iOS Safari 上很可能不能作为选区的起点（推测，没有实测），换成按钮就不能从中间起选加批注 | 直接用 `FileChip`：桌面 Chromium 的故事测试看不出这个问题 |
| 产物集合变了就重建批注库的实例（和 plan 文字变了一样） | 第一期之后 DOM 还取决于产物：推送让某段行内代码变成标签（或反过来）时 React 会换掉文本节点，批注库按旧节点画的标记就悬空了；重建时按引文重新定位，文字没变，位置不动 | 对上与否都渲染成同一种元素：PDF、下载类的标签是 `<a>` 和 `DownloadTile`，统一不了 |
| 相对链接的拦截放在 `ExternalLink`，对所有 Markdown 生效 | 时间线、回复里的相对链接同样是死胡同；一处改动全部消掉，和「认产物」无关 | 只在审阅页拦：别处的死胡同留着 |

### 数据变动

- `issue_item_versions` 加一列 `artifactVersions`（text，JSON，`Record<string, string>`，可空）。只有 plan 的版本有值：创建时这个 Issue 没有产物就是 `{}`；空值（null）表示「没有记录」，即这个功能上线前的版本和产物、附件的版本。
- 迁移只加列，不回填。照 `apps/server/AGENTS.md`「迁移」先对拷贝生成、读一遍 SQL、对 `data/dev.sqlite` 的拷贝演练，再放进 `drizzle/`。
- HTTP（`packages/http/src/items.ts`）：`IssueItemVersion` 加 `artifactVersions?: Record<string, string>`，注释写明 key 是产物的 item id、value 是版本 id，只在有记录的 plan 版本上出现，版本可能已被删除。`API_VERSION` 在动手时的当前值上加一（2026-11-15 是 45，写这份 plan 时还是 44），`apps/server/src/http/api-contract.ts` 同步，根目录 `pnpm api:contract --record --base HEAD`。

### 逻辑变动

**Server**

- `domain/issue-items.ts` 的 `addPlanVersion`：插入前查这个 Issue 所有 `type = 'artifact'` 的 item 和各自最大版本号的那一行，组成 `{ [itemId]: versionId }` 写进新列。在 Reporter 的事务里，这一刻同一次回报的产物已经建好，所以自然包含在内。
- `domain/views.ts` 的 `toIssueItemVersionView`：列不为空时输出 `artifactVersions`，为空时不带这个字段。
- 不改发给 Agent 的任何东西（`/agent/v1/plan`、CLI 不带这个字段）。

**Web：纯函数**

- 新文件 `lib/links.ts`：`isLocalHref(href)`，不带协议、不以 `//` 或 `#` 开头的算（空串也算：react-markdown 会把 `file:` 这类它不放行的协议清成空）。`ExternalLink` 和下面的 `artifactTarget` 共用。
- 新文件 `lib/plan-artifacts.ts`（测试在 `test/plan-artifacts.test.ts`）：
  - `artifactTarget(text, kind, { planFilePath, artifacts })`：`kind` 为 `link` 或 `code`。链接不是 `isLocalHref` 的返回不处理；链接去掉 `?…`、`#…`、按 URI 解码（行内代码是字面路径，不解码、不去 `#`），`./`、`../` 规范化。绝对路径直接比；相对路径先拼到 plan 文件所在目录再比，再试末尾一段的规则（规范化后还以 `../` 开头的不试）。一个产物任何一版的 `file.path` 对上就算对上这个产物；按产物计数，只对上一个才算。结果是对上的产物；没对上时，`link` 返回「别处」，`code` 返回不处理。
  - `boundVersion(item, artifactVersions)`：返回要打开的那一版、`deleted` 和产物的最新版本号。快照里有这个产物、版本还在 → 那一版；有但版本不在 → 最新版并标 `deleted`；快照没有这个产物或整个快照没有 → 最新版。打开的不是最新版就是「已有新版」。
  - `artifactFiles(item)`：把产物的各版转成 `FileRef[]`（`name` 取 item 的名字，`artifact: { itemId, version }`），从旧到新，给查看器用。
  - `artifactsKey(artifacts)`：产物集合的签名。每个产物的 id、各版不重复的路径、最新一版的类型，排序后拼成字符串。同一路径出新版本不改变它。
  - `rehypePlanArtifacts({ planFilePath, artifacts })`：rehype 插件。遍历语法树，`a` 用 `href` 认，对上就加 `data-artifact="<item id>"`；不在 `pre` 里、也不在任何 `a` 里的 `code` 用它的文字认，对上同样加标记。遍历自己写递归（要带着祖先），不为此加依赖；hast 的类型用 `pnpm add -D @types/hast`。
  - 末尾一段的判断从 `lib/attention-report.ts` 抽出一个共用的谓词（`pathTarget` 改用它，行为不变），两边规则只有一份。

**Web：组件**

- `components/Markdown.tsx`：加两个可选的口子，`rehypePlugins` 和 `components`（盖在默认的 `a`、`pre`、`code` 上）。`renderInlineCode` 留着给待你处理。传进来的组件函数要定义在模块顶层、数据经 context 走，插件数组用 `useMemo`：渲染时新建组件函数会让整棵树重挂。
- 新文件 `components/DeadLink.tsx`：`<span>` 保留子节点，`title` 写提示，点一下用现有的 Popover 显示同一句。`features/timeline/parts.tsx` 的 `ExternalLink`：`isLocalHref` 的地址改画 `DeadLink`，提示「相对路径的链接，Vibench 打不开」；其余照旧。
- `features/plan-review/PlanReview.tsx`：它已经有 `issueId` 和 plan 的 `version`，所以 `Plan`、`planOf` 和两个页面都不用改。用 `useIssueItems(issueId)` 取产物（缓存里已有，不多发请求），算出 `artifactsKey`，连同产物和 `version.artifactVersions` 交给 `PlanDocument`；`artifactsKey` 另外交给 `usePlanAnnotator`。
- `features/plan-review/use-plan-annotator.ts`：选项加 `refsKey`，建实例的 effect 依赖改成 `[text, refsKey]`。重建时照现有的做法按引文重新定位。
- `features/plan-review/PlanDocument.tsx` / `PlanMarkdown.tsx`：`PlanDocument` 持有查看器的状态（哪个产物、第几个），用 context 给下面的组件提供「按 item id 查产物和它的 `boundVersion`」和「打开」；给 `Markdown` 传插件（`useMemo`，依赖 plan 文件路径和 `artifactsKey`）和 `{ a: PlanLink, code: PlanCode }`。`FileDialog` 渲染在批注容器（`.plan-doc`）外面，`files = artifactFiles(item)`，`index` 是要打开的那一版；`notice` 只在停在打开时那一版时给（已删除，或已有新版）。
- 新文件 `features/plan-review/PlanArtifactRefs.tsx`：
  - `PlanLink`：有 `data-artifact` 且 context 里查得到 → `ArtifactChip`；否则 `isLocalHref` → `DeadLink`，提示「不是这个 Issue 现有的产物，Vibench 打不开」；其余 → `ExternalLink`。
  - `PlanCode`：有标记 → `ArtifactChip` 包着原来的 `<code>`；没有 → 原样。
  - `ArtifactChip`：样式用 `FileChip.tsx` 的 `PATH`（导出）。子节点前面是类型图标，后面在「已有新版」时加一个没有文字的小圆点，`title` 写提示。查看器能看的类型画成 `<span role="button" tabIndex={0}>`，Enter 和空格等同点击；点击时选区不为空就什么都不做（那是拖选），否则打开。PDF 和其余类型交给 `FileChip`（它在这两种情况下是 `<a>` 或 `DownloadTile`）。
  - 打开查看器时让批注库取消这次点击带出的选中（`AnnotationLibrary.cancelSelected`），不弹批注。库的选中事件和 click 谁先到没有查过：若晚于 click，就在查看器开着时不理 `onSelect`，实现时在故事的浏览器测试里定。
- `features/files/FileViewer.tsx` 的 `FileDialog`：加可选的 `notice`，显示在头部下面一行（样式照「这个文件在交上之后被改过」那条）。头部要能看出第几版：`file.artifact` 不为空时在名字那一行带上「第 N 版」（`Caption` 已有 `version`，先看能否直接用）。
- Storybook：FakeServer 的 plan 版本带上 `artifactVersions`（类型来自 `@vibench/http`，typecheck 会逼着补）；`PlanReviewPage.stories.tsx` 加一个故事，plan 里有指向产物的相对链接（文字是行内代码）、行内代码路径、一条对不上的链接，其中一个产物已有新版，一条批注盖在标签上。

### 实施步骤

- [x] `packages/http`：`IssueItemVersion.artifactVersions`；`API_VERSION` 加一、`api-contract.ts`、`pnpm api:contract --record --base HEAD`。单独提交，说明原因。
- [x] Server 测试先写（下面「测试与验证」的 Server 部分），再加列、迁移、`addPlanVersion`、`toIssueItemVersionView`。
- [x] Web：`test/links.test.ts`、`test/plan-artifacts.test.ts` 先写，再写 `lib/links.ts`、`lib/plan-artifacts.ts`（含插件），抽出共用的末尾一段谓词，`pathTarget` 的测试照旧通过。
- [x] Web：`Markdown` 的两个口子，`DeadLink` 和 `ExternalLink`。
- [x] Web：`plan-annotator.test.tsx` 先加「产物集合变了」的用例，再改 `usePlanAnnotator`；然后 `PlanReview`、`PlanDocument`、`PlanArtifactRefs`，`FileDialog` 的 `notice` 和版本号。
- [x] Storybook 故事，截图看一眼标签的样子（`kb/docs/storybook.md`）。
- [x] 文档：`kb/docs/server-api.md`「审阅 plan」和 item 版本的结构加 `artifactVersions`；`kb/docs/web/workbench.md`「审阅页」写产物标签、对不上的链接、打开哪一版、已有新版的提示，时间线一节写相对链接不可点；`kb/docs/glossary.md` 加「产物引用」。
- [x] 收尾：根目录 `pnpm test --changed`、`pnpm typecheck`，改了审阅页跑 `pnpm test:stories`；按下面走一遍真实环境。合并后删掉 `kb/known-issues.md` 的 KI-126。

### 测试与验证

**Server**（`apps/server/test/`，放进 `plan-as-issue-data.test.ts` 或新开 `plan-artifact-versions.test.ts`）：

- 同一次回报交了新的产物和 plan：plan 版本的 `artifactVersions` 指向这次的产物版本。
- 回报里的产物和上一版 sha256 相同（不出新版本）：指向原来的最新版。
- 之后同名产物出了新版本：已有 plan 版本的快照不变。
- Agent 退出 plan mode 交的 plan 也有快照；没有产物时是 `{}`。
- 列为空的老版本，接口里没有 `artifactVersions`；有的版本原样输出。
- 删掉交产物的会话后，plan 版本的快照不变（悬空的 id 留着）。

**Web 逻辑**（`apps/web/test/plan-artifacts.test.ts`、`links.test.ts`）：

- #68 的写法：plan 在 `<repo>/kb/plans/a.md`，链接 `a-mockups/d.html`，产物路径 `<repo>/kb/plans/a-mockups/d.html` → 对上。
- `./`、`../`、`%20`、中文文件名、带 `?` 和 `#` 的链接；绝对路径；行内代码里的 `%` 和 `#` 按字面比。
- 行内代码 `kb/plans/a-mockups/d.html`（从仓库根目录起）→ 用末尾一段的规则对上；两个产物都以它结尾 → 不处理。
- 同一个产物三版路径相同 → 仍算对上一个。
- `https:`、`mailto:`、`#锚点` → 不处理；指向别的文件的相对链接 → 「别处」；附件不参与。
- `boundVersion`：版本在且是最新、版本在但已有新版、版本已删、快照里没有、整个快照没有。
- `artifactsKey`：同一路径出新版本不变；新产物、新路径、产物被删会变。
- 插件（把 Markdown 渲染成静态 HTML 看标记）：链接里套行内代码只标链接；代码块里的路径不标；网址链接里的行内代码不标；对不上的不标。
- `isLocalHref`：相对路径、`/` 开头的路径、空串算；带协议、`//`、`#` 不算。`Markdown` 渲染出的相对链接没有 `href`。

**批注库**（`apps/web/test/plan-annotator.test.tsx`，Chromium）：一条批注盖着一段行内代码路径，产物集合变了、这段代码变成标签：实例重建，批注仍画在原处，没有落空的。

**浏览器**（`pnpm test:stories`，Plan 审阅的那个故事，一条测试走完）：标签出现、点开查看器显示对应版本和「已有新版」那一行；对不上的链接没有 href；点盖着批注的标签，查看器打开、关掉后没有批注弹层；渲染出的 `annotatableText` 和把标签换回普通链接时相同。

**真实环境**：按 `kb/docs/acceptance-steps.md`「设计模板：开工后再出设计稿」在 `pnpm stack` 里起一条设计会话，让它在同一回合写一个 HTML 设计稿和一份链到它的 plan，Reporter 交上后打开审阅页：点链接和行内代码标签都打开设计稿；再让它改设计稿交出 V2，回到 plan V1 点开仍是 V1、写着已有第 2 版，查看器里能切到 V2。部署 live 后照总 plan 的验收看 #68，并在 iPhone 上长按标签中间的文字起选一次（自动测试只跑 Chromium，这一条只能真机看）。

### 风险与待定

- **Agent 写的路径各式各样**：比如带行号（`a.html:12`）、带 `file://`。这一期只认上面写的几种，认不出的照原样显示，不会比现在更差；实际遇到再补规则。
- **同名产物换了路径**：产物按名字归为一个 item，几版的路径可能不同。认的时候看任何一版的路径，打开的仍是记下的那一版。
- **标签里套 `<code>`**：链接文字本身是行内代码时，标签里的样式要和普通链接里的行内代码协调，实现时看截图调整。
- **iOS 上从标签里起选**：`<span role="button">` 是按推测选的，真机验收不通过时再看（比如长按被系统菜单拦住）。
- **重建批注库时正在写的批注**：产物集合在审阅中途变化很少见，弹层收起可以接受；实现时确认草稿（`useReviewDraft` 里已保存的）不丢。
