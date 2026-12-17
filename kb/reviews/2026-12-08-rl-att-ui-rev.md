---
created: 2026-12-08
tags:
  - review
  - coordinator
  - artifact
  - ui
  - runtime-layering
---

# Artifact 界面 Plan 审阅（rl-att-ui-rev）

## 协调者摘要（rl-att-ui-rev）

- **结论**：不通过（2 项阻断、6 项重要、4 项实现细节；用户必须项齐备、查看器安全与 Issue 兼容性成立，改完 2 项阻断并对齐 `rl-att-upload` 后可开工）
- **提交**：无（只读审阅，不改 plan 和代码，不提交）
- `B1`（阻断）`artifacts-ui.md` L80,275 / `FileViewer.tsx` L525-546：托管 Web 上 10–16 MiB 图片/HTML（`hostedPlan === 'download'`）在 `FileBody` 漏分支，会掉进 `TextBody` 读出 1 MB 二进制乱码
- `B2`（阻断）`artifacts-ui.md` L99,281,283 / `QuestionCard.tsx` L147,166 / `AnswerPanel.tsx` L289：PRD 要求问题与 options 文字里的 `A3` 可点，但现状不走 `Inline` 且 options 本身是 `<button class="opt">`，无法嵌套 `<button>`
- `I1`（重要）`artifacts-ui.md` L99,283 / `parts.tsx` L81：不存在的 `A<n>`（如「A4 纸」）若落回 `<span className="ref">` 会带下划线，违背「照常是文字」
- `I2`（重要）`artifacts-ui.md` L237,273,287,294：`rl-att-upload`（`58cb6b2c`）已合入——`coordinatorFileUrl`/`PageUrl` 已有；漏列 `project.ts`（写死 `artifacts: []`）和 `home-demo.ts`；未回应 `MessageFiles.tsx` 接查看器与 `.composer` 按钮边框两项交接
- `I3`（重要）`artifacts-ui.md` L287,322：故事 1 数据矛盾——9 个 Artifact 含同文件交 3 次，折叠后主行仅 7 条，不会触发「先显示 8 条 + 其余 1 个」
- `I4`（重要）`artifacts-ui.md` L38,50,54,269：按时间先截断 8 条再按类型分组会藏掉较早出现的整组类型；左栏时间线框图与现有 `shortSpan`（`5m`/`1d`）不一致；切换显示条件宜看主行数
- `I5`（重要）`artifacts-ui.md` L79,275 / `FileViewer.tsx` L527-544：本机页面下图片 `<img>` 无 `onError`、HTML `<iframe>` 无法感知 500，与 PRD 笼统承诺「读不到就写读不到和再试一次」不符
- `I6`（重要）`artifacts-ui.md` L84,93-95,214：范围可精简——建议砍/延后 #5（Worker session 回合下标签）；1024px 窄中间栏（实际内容宽 212px）下 2 个带标题标签单行会挤爆
- **两个待定数**：左栏建议默认 5–6 条且「按类型」不截断；Thread 标签最多 2 个在宽屏合理，但 1024px 窄栏需允许折行或仅保底「图标 + ID」
- **交给协调者**：将本报告交回 `rl-att-ui`（Fable）修订 plan（改 B1、B2 并决定 I2 `MessageFiles.tsx` 与 I6 范围裁剪）；另确认 `12df64c0` 已合入 `version.ts` 对 Coordinator 文件路由 query 版本参数的放行，本机查看器前置已就绪

---

审阅对象：提交 `f6a1c186` 的 `kb/plans/coordinator/artifacts-ui.md`。
对照依据：`kb/plans/coordinator/artifacts.md` 开头「界面交给 Fable 定」与「给 Web 的接口」、`私有归档·2026-12-08-rl-att-back.md`、`私有归档·2026-12-08-rl-att-upload.md`、`kb/docs/coordinator/ui/`、`apps/web/AGENTS.md`，以及 `master` HEAD（`12df64c0`）的实际代码。

## 一、阻断发现（必须修订 plan 后再实现）

### B1. 托管 Web 上 10–16 MiB 的图片或 HTML 会掉进 `TextBody`

- **出处**：
  - `artifacts-ui.md` L80（「图片和 HTML 超过 10 MB 只能下载」）、L275（「`FileBody` 在 `rich` 且不是图片、文本、页面时画『这种类型在页面里显示不了』和下载」）
  - 现状代码：`apps/web/src/features/files/FileViewer.tsx` L512-546、`apps/web/src/lib/tunnel/preview.ts` L44-50
- **为什么阻断**：
  - 后端 `artifactMaxBytes` 上限是 **16 MiB**，而托管 Web 的 `PREVIEW_LIMIT` 是 **10 MiB**。
  - 在 Issue 里，`FileGrid` 在打开 `FileDialog` 前会先用 `opensInViewer(file)`（即 `hostedPlan(file) !== 'download'`）过滤，所以 `FileBody` 从未收到过 `plan === 'download'` 的文件。
  - Coordinator 把**所有** Artifact 都送进 `SourceDialog`（不过滤）。对于一个 12 MB 的 PNG 或 HTML，`fileKind(mime)` 是 `'image'` 或 `'page'`，而托管 Web 上 `hostedPlan(file)` 返回 `'download'`。
  - 按 L275 的条件分支写：
    1. `plan && plan !== 'text' && plan !== 'download'` → `false`（因为 `plan === 'download'`）；
    2. `kind === 'image' && !plan` / `kind === 'page' && !plan` → `false`（因为 `plan` 为 truthy）；
    3. `rich && !['image', 'text', 'page'].includes(kind)` → `false`（因为 `kind` 是 `'image'` 或 `'page'`）；
    4. **最终掉进末尾的 `<TextBody>`**，向隧道发 `Range: bytes=0-1048576` 读取 1 MB 原始字节，把 PNG 二进制乱码或 HTML 源码印进 `<pre>`，直接违背 PRD L80 与托管预览上限规则。
- **建议怎么改**：
  - 在 `FileBody` 进入 `<TextBody>` 之前显式接管 `plan === 'download'`（在 `rich` 或全部托管模式下均可）：
    - 若 `kind === 'image' || kind === 'page'`（即因为 `size > PREVIEW_LIMIT` 落到 `download`），显示 `ONLY_DOWNLOAD.too_large`（「文件超过 10 MB，只能下载」）和 `DownloadButton`；
    - 若 `kind === 'pdf' || kind === 'other'`，显示「这种类型在页面里显示不了」和 `DownloadButton`。
  - 在「测试与验证」里补一条针对托管模式 `rich: true` 下 >10 MB 图片/HTML 和 zip/PDF 的测试，守住不会掉进 `TextBody`。

### B2. PRD 第 6 项承诺「问题和 options 的文字里的 `A3` 可点」，与现状代码冲突且会导致 `<button>` 嵌套 `<button>`

- **出处**：
  - `artifacts-ui.md` L99（「Router 的回复、Worker 的回复、Status、问题和 options 的文字里写到的 `A3`，是一个链接，点了在查看器里打开」）、L281、L283
  - 现状代码：`apps/web/src/features/coordinator/QuestionCard.tsx` L108, L147-152, L166-177；`apps/web/src/features/coordinator/AnswerPanel.tsx` L288-300
- **为什么阻断**：
  1. **Tech Design 漏改**：L267-288 逻辑变动表只改了 `parts.tsx` 的 `ShortRef`，完全没有提到改 `QuestionCard.tsx`。而现状中 `QuestionCard.tsx` 只有 `question.impact`（L149）用了 `<Inline>`；`q-title`（L147）、`q-sugg`（L152）、`OptionWords` 的 `option.name` / `option.description`（L172, L174）、`GroupCard` 的 `g-q`（L108）全都是纯文本，改了 `ShortRef` 也不会让它们变成链接。
  2. **照 PRD 改会破 HTML 与交互**：`AnswerPanel.tsx` L289 把每个 option 渲染成 `<button type="button" className="opt" onClick={() => onPick(option.name)}>`，里面放 `<OptionWords>`。若在 `OptionWords` 里调用 `<Inline>`（把 `A3` 渲染成 `<button className="ref">`），会产生**非法的 `<button>` 嵌套 `<button>`**，React 报错，且点击 `A3` 事件会冒泡触发 `onPick` 直接选中选项并折叠当前题目。
- **建议怎么改**：
  - **砍掉「options 文字里的 `A3` 可点」**：后端 `questionMaterials`（`packages/coordinator/src/reads.ts` L343）已经扫描 `question`、`impact`、`options[].name` 和 `options[].description` 里的全部 `A<n>`，放进答题面板「材料」一行。用户点「材料」标签即可看，不需要在选项按钮里嵌按钮。
  - 若希望 `q-title`（题目本身）里的 `A3` 可点，可把 `QuestionCard.tsx` L147 的 `{question.question}` 换成 `<Inline>`（它不在按钮内），并明确写进逻辑变动表；或者直接将 PRD 第 6 项范围收窄为「已用 `Rich` / `Inline` 的正文（Router 回复、Worker 回复、Status、Question 的影响）」。

---

## 二、重要建议

### I1. `ShortRef` 对不存在的 `A<n>` 会保留 `.ref` 下划线，违背「照常是文字」

- **出处**：`artifacts-ui.md` L99、L283；现状 `apps/web/src/features/coordinator/parts.tsx` L73-82、`coordinator.css` L270
- **问题**：`inlineTokens` 和 `rehypeRefs` 用正则 `/^[TFDQA][1-9]\d*/` 匹配短 ID，因此文本里的「A4 纸」会被包进 `<ShortRef id="A4" />`。现状 `ShortRef` 的兜底是 `return <span className="ref">{id}</span>`，而 `.crd .ref` 有 `text-decoration: underline`。若只在「清单里有该编号」时渲染按钮、没有时落回 `<span className="ref">`，则「A4 纸」仍会带着下划线像个引用。
- **建议**：在 `ShortRef` 里对 `id.startsWith('A')` 单独处理：清单里没有该编号（或未提供 context）时直接 `return <>{id}</>`（不加 `.ref` 类），使其真正「照常是文字」。

### I2. 和已合入的 `rl-att-upload`（`58cb6b2c`）对齐，并补齐漏列文件与交接表态

- **出处**：`artifacts-ui.md` L237、L273、L287、L294；`私有归档·2026-12-08-rl-att-upload.md` L39-44
- **问题**：plan 写于 `58cb6b2c` 之前，目前 `rl-att-upload` 已合入 `master`，有三处需要对齐：
  1. **`lib/api/client.ts` 与假 Server**：`api.coordinatorFileUrl`、`api.coordinatorPageUrl` 已存在，只需新增 `readCoordinatorFileText`。注意 `storybook/fake-server/coordinators.ts` L419-420 现在的实现只查 `stage.world.fileUrls?.[fileId]`，没有像 `fake-server/files.ts` 那样为文本/HTML/图片生成 `data:`/`blob:`/`SAMPLE_IMAGE`，Artifact 故事要补 `readCoordinatorFileText` 及对应假文件字节存储。
  2. **漏列文件**：给 `CoordinatorWork` 加必填字段 `artifacts: readonly CoordinatorArtifact[]` 会影响到两个未列入逻辑变动表的文件：
     - `apps/web/src/storybook/coordinator/project.ts` L182：`detailView` 当前写死 `artifacts: []`，必须改为 `artifacts: work.artifacts`（否则假 Server 返回的永远是空数组，故事跑不通）；
     - `apps/web/src/storybook/coordinator/home-demo.ts` L229（`freshStart`）及 `work-demo.ts` 中构造 `CoordinatorWork` 的位置，需补 `artifacts: []`。
  3. **`rl-att-upload` 留给 `rl-att-ui` 的两项交接未表态**：
     - `MessageFiles.tsx`（用户消息气泡下的附件）：目前本机是新标签页、**托管 Web 上点击完全打不开**。既然 `SourceDialog` + `coordinatorSource` 已经抽好，顺手把 `MessageFiles.tsx` 接上只需很小改动；若本轮不做，应在「不做的事」里写明（特别是托管 Web 附件暂不可点开）。
     - `coordinator.css` L74 `.crd button { background: none; border: 0 }` 覆盖了 `.composer` 里附件缩略图图片按钮的边框（`rl-att-upload.md` L42），建议顺手在 `coordinator.css` 补一条例外规则。

### I3. 故事 1 的数据构造算术矛盾，无法测出「其余 1 个」

- **出处**：`artifacts-ui.md` L287（「九个 Artifact：两版 HTML 设计稿、一个 Markdown 的 plan、一张截图、一个 diff、一个 zip、同一个文件交了三次」）、L322（「九个 Artifact 先显示 8 条和『其余 1 个』……展开『之前交的 2 个』」）
- **问题**：9 个 Artifact 里如果包含「同一个文件交了三次」，其中 2 个会折进「之前交的 2 个」，合并后左栏主行只有 `9 - 2 = 7` 条。在 `limit = 8` 下，`7 <= 8`，`rest = 0`，「其余 1 个」根本不会出现。
- **建议**：把场景里的独立路径主行数量造到至少 `limit + 1` 条（若 `limit = 8` 且含 2 条折起的旧版，总数至少 11 个；若 `limit` 改为 5 或 6，则 9 个总提交 = 7 条主行就刚好能同时测出「其余 N 个」和「之前交的 2 个」）。

### I4. 左栏分组、截断与格式的三处细节

- **出处**：`artifacts-ui.md` L38-46、L50-54、L269
- **问题**：
  1. **先按时间截断再按类型分组会藏掉整个类型**：L54 写「最多先显示最新的 8 条……分组只是把显示出来的这些排一排」。如果最近 8 条全是 HTML 和 Markdown，第 9 条是截图或 diff，切到「类型」时界面上根本没有「图片」或「diff」分段，用户会误以为没有该类文件。
  2. **时间写法与左栏其他节不一致**：L38、L44 线框图写 `5 分钟`、`1 天`，而现有 `LeftColumn.tsx`（Flags、Tasks）和 `WorkersColumn.tsx` 全部用 `shortSpan`（`5m`、`1h45m`、`1d`）。280px 左栏里建议统一复用 `shortSpan`，并明写进 Tech Design。
  3. **隐藏切换的条件与总数口径**：L50 写「少于 2 个 Artifact 时不显示切换」，但如果同一文件交了 2 次（共 2 个 Artifact、折叠后只有 1 条主行），切换「时间 · 类型」没有任何视觉变化；宜改为「折叠后主行数 < 2 时不显示切换」。另外 `Artifacts · 15`（总提交数）配底部「其余 2 个」（剩余主行数）在有折叠旧版时两数加起来不等于标题数，建议在 `artifactGroups` 注释和 UI 文案里写清口径（例如按主行截断、标题计总提交数）。

### I5. 本机页面下图片与 HTML 的「读不到」与 PRD 表述不符

- **出处**：`artifacts-ui.md` L79（「读不到（网络断了、Server 报错）：写『读不到这个文件』和『再试一次』」）；现状 `apps/web/src/features/files/FileViewer.tsx` L527-544
- **问题**：
  - 文本类（`TextBody` 走 `useQuery`）和托管 Web（`HostedView` 走 `PreviewLoader`）都能展示「读不到这个文件」+「再试一次」。
  - 但本机页面上，`FileViewer.tsx` L529 的 `<img src={url}>` **没有 `onError` 处理**，断网或 Server 500 只显示破图；L538 的 `<iframe src={pageUrl}>` 因浏览器安全限制无法区分 HTTP 500 与 200，Server 报错会在框内显示错误 JSON 或浏览器错误页。
- **建议**：本机 `<img>` 容易补 `onError` 状态和「再试一次」（换重试计数器重挂 `<img>`）；本机 HTML `<iframe>` 照 Issue 现状即可，PRD L79 写明「文本类和托管页面读不到时显示『读不到这个文件』与『再试一次』；本机图片加载失败同样提示重试」，避免验收时和预期打架。

### I6. 范围精简建议（有没有做多）与窄中间栏挤压问题

- **出处**：`artifacts-ui.md` L82-96、L214；`artifacts.md` L19-25（用户原话：「不要把这件事情考虑得太复杂……只是在于我们现有的、已经足够成熟的框架上，增加文件查看的功能而已」）
- **可以砍/延后的部分**：
  1. **#5 Worker session 回合下面的标签（建议砍或延后）**：
     - 不在用户必须项里；Worker session 里本来就能看到 `submit_artifact` 工具调用，左栏 Artifacts 随时可见一键打开。
     - 它是全 plan 唯一需要做「`session.sessionId` 反查 `worker.sessions[].n` + `SessionTurn.turn` 匹配 + 回合未结束更新」的地方，性价比最低。
  2. **#6 里「问题和 options 的文字里的 `A3`」**（见 B2，应砍掉 options 里的，只保留已走 `Rich` / `Inline` 的地方）。
  3. **`lib/diff-lines.ts` 着色（可选砍）**：本身约 40 行代码、改动小，若要更严格贴近「不复杂」可先按普通等宽 `<pre>` 显示，留着也无大碍。相比之下 Markdown 排版直接复用现成 `Markdown.tsx` + `.md`，对读 advisor plan 收益极大且成本极低，**建议保留**。
- **1024px 窄中间栏的真实宽度测算**：
  - `coordinator.css` L34, L41, L207：1024px 最小宽下中间栏宽 `302px`，减去 `.th` 左右 padding `64px` 剩 `238px`，再减去 `.th-files` 对齐文字的缩进 `26px`，**实际可用宽度仅 `212px`**。
  - 在 `212px` 内单行塞「2 个标签 + 还有 1 个（约 58px）」：每个标签只剩 `~77px`，减去内边距、图标、`A10` 编号（约 58px），**标题只剩 `~19px`（1 个汉字 + 省略号）**，几乎不可读。见下方「两个待定数字」的建议。

---

## 三、对作者请挑的两个数字的意见

1. **左栏先显示 8 条 → 建议改为 5–6 条，且「按类型」分组时不截断**
   - 左栏宽 280px，Artifacts 排在 Status、Flags、Tasks、Decisions 之后（第五节）。每条两行约 50px，8 条占 ~400px，对「侧栏简洁」略偏长；5–6 条（~250–300px）刚好能快速扫完最近产物且不挤占太多滚动空间。
   - 更关键的是和「按类型」的配合：按时间默认显示 5–6 条 + 「其余 N 个」；切到「类型」时直接对全部主行分组显示（不按时间先截断），避免较早提交的图片/diff 整个类目被藏没。
   - （若仍想保持简单、两种视图共用一个截断，6 条比 8 条更利落；同时把故事 1 场景数调到主行 > limit。）

2. **Thread 标签最多 2 个 → 宽屏（≥1280px）合理，但 1024px 窄栏必须定好退化规则**
   - 宽屏下 `.th` 宽 696px，放 2 个标签 + 「还有 N 个」非常舒展，也不抢回复主行的注意力；3 个则偏杂，**2 个这个上限是对的**。
   - 针对 1024px 窄中间栏（可用 212px），二选一写进 plan：
     - **方案 A（推荐）**：保留最多 2 个 + 「还有 N 个」，`.th-files` 允许 `flex-wrap: wrap`（窄栏下最多折成两行，每个标签给 `max-width: 100%` 保留可读标题；宽屏照常是一行）。
     - **方案 B（严格单行）**：坚持 `flex-wrap: nowrap`，每个标签 `min-width` 保证图标 + `A3` 完整露出，标题 `min-width: 0; overflow: hidden; text-overflow: ellipsis`——极窄时退化成紧凑的 `[图标 A3]`，hover 看全标题，避免显示「1 个字 + 省略号」的怪样子。

---

## 四、按审阅重点的逐项核对

| 重点 | 结论 | 说明 |
|---|---|---|
| 1. 用户必须项 | **齐备** | 全部 Artifact、看得出哪个 Worker、按时间/类型分组、方便打开看、侧栏简洁（无卡片、两行、同路径折叠旧版）均有覆盖；见 I4 优化分组与截断交互。 |
| 2. 现有接口与代码对齐 | **两处断层** | 后端 API 92 数据足够（`detail.artifacts`、`questions[].materials`、`worker.turn_end.content.artifacts`、文件路由），无需改接口、不加 `API_VERSION`。但 `QuestionCard`/`AnswerPanel` 不支持 options 内 `A3`（B2），`project.ts`/`home-demo.ts` 漏列且 `rl-att-upload` 已先合入（I2）。`CoordinatorSync.storeDetail` 通过 `...rest` 已正确更新 `detail.artifacts`；`turn` 编号在 `packages/sessions`（`turnCount + 1`）与 `SessionTurn.turn` 两边均为 1-based，一致。 |
| 3. 查看器安全 | **通过** | **本机 HTML**：viewer 用 `<iframe sandbox="allow-scripts">`（无 `allow-same-origin`），新标签页由 `FileServer.serveFile` → `file-headers.ts` 发 `Content-Security-Policy: sandbox allow-scripts; frame-ancestors 'self'` 与 `X-Content-Type-Options: nosniff`，脚本拿不到 Cookie/同源 API。**托管 HTML**：经隧道读，走独立沙箱站点（`SandboxedPage`）或 `sandbox=""` + 严格 CSP，无新标签页。**Markdown**：`react-markdown` 默认不渲染原始 HTML（不加 `rehype-raw`），`img` 替换为纯 `alt` 不发请求，`ExternalLink` 经 `isLocalHref` 拦截相对路径与 `react-markdown` 清空的 `javascript:`/`data:`，不会产生指向主机的 `<img>`/`<a>`。 |
| 4. Issue 查看器与托管行为不变 | **成立** | `FileDialog`、`FileGrid`、`useStanding`、`opensInViewer` 签名不变；`issueSource` 沿用原有 `queryKeys.fileText`/`fileState` 且 `rich` 关闭，Issue 的 Markdown 仍按 `<pre>` 原样显示；`text/x-diff` 仅出现在 `coordinator-files.ts`，Issue 不会命中；`hosted-files.tsx` 仅放宽参数类型至 `ViewedFile`（`FileRef` 是其子类型），零运行时改动，且触发 `pnpm test:hosted --changed` 跑 `hosted-sandbox`。 |
| 5. 各种状态 | **三处缺口** | 设备离线（快照在库，不问设备）✅；长标题/长文件名/长路径（建议路径用 `break-all`）基本 OK；托管 >10 MB 图片/HTML 掉进 `TextBody`（B1）；本机图片/HTML 断网无重试（I5）；长列表「按类型」被前 8 条截断（I4）；1024px 窄栏标签挤爆（I6）。 |
| 6. 有没有做多 | **可略减** | 建议砍掉 options 里的 `A3`（B2）和 #5 Worker session 回合下标签（I6）；`diffLines` 可选；左栏 + 查看器 + 答题面板材料 + Thread 标签 + 回复/Status 里 `A3` 是高价值核心。 |
| 7. 实施步骤、验证与并行文件 | **需补齐** | 须对齐已合入的 `rl-att-upload`（I2）、修故事 1 数据数学（I3）、补托管 >10 MB 测试（B1）；后端 `version.ts` 修复已随 `12df64c0` 合入。 |

---

## 五、实现细节提醒（非阻断）

1. **`SourceDialog` 头部 DOM 合法性**：现有 `FileDialog` 使用 `<Dialog.Description>`（默认渲染 `<p>`）。`ArtifactViewer` 的 `describe().detail` 若包含两行 `<div>` 或点击跳 Worker 的 `<button>`，应改成 `<Dialog.Description asChild><div>…</div></Dialog.Description>`，避免 `<div>` 嵌在 `<p>` 里触发 DOM 警告。
2. **原路径折行与 Markdown 常量组件**：查看器第三行原路径用 `break-all`（参照 `FileViewer.tsx` L490，长无空格路径 `break-words` 不会断）；`TextBody` 传给 `<Markdown components={...}>` 的对象必须定义为模块顶层常量（见 `components/Markdown.tsx` L36-38 注释），避免每次渲染重挂整篇文档。
3. **小标题与 `turnArtifacts` 签名**：若保留 #5，`turnArtifacts` 的 `sessionNumber` 参数应放宽为 `number | null`（`WorkersColumn` 里 `session.sessionId` 可选，且静态故事可能不带 `sessionId`）。另外 L257「现状」里写的 `FileDialog` 调用者列表有一处小误：`PlanArtifactRefs.tsx` 和 `ArtifactEmbed.tsx` 不直接调 `FileDialog`，实际调用者是 `FileGrid`、`PlanDocument.tsx`、`PendingAction.tsx`、`IssueAttachments.tsx`、`AttachmentStrip.tsx`。
4. **走查步骤小提示**：走查第 4 步 `curl -I` Coordinator 文件地址需要带登录 Cookie 和版本参数（`12df64c0` 已放行 query 里的版本）；第 5 步「断一次隧道看『读不到这个文件』」需点开一个**尚未打开过**的 Artifact（文本类 `staleTime: Infinity`，已缓存的不会重发请求）。

## 六、交给协调者

1. **将本报告交回 `rl-att-ui`（Fable）修订 plan**：按 B1、B2 修订后，并明确 I2（`MessageFiles.tsx` 是否顺手接查看器）与 I6（是否砍 #5、以及两个数字的取值），即可照 plan 实现。
2. **后端前提已就绪**：`rl-att-upload` 报告的 `apps/server/src/http/version.ts` 428 缺口已于 `12df64c0` 合入 `master`，`rl-att-ui` 验收本机页面查看器无阻断。
