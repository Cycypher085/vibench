---
created: 2026-11-14
tags:
  - plan-review
  - artifacts
  - web
---

# 第二期：plan 里内嵌产物预览

总 plan：[plan 里的产物](index.md)，先读它的「共用概念」。依赖[第一期：认出产物链接](artifact-links.md)认出的引用和版本。

## PRD

### 背景

第一期之后，plan 里的设计稿能点开看，但读 plan 时仍要一次次打开查看器、关上、再接着读。设计稿往往就是 plan 在讨论的东西，最好在读到那一段时就看得到。

### 目标

图片、SVG 和 HTML 产物在 plan 里嵌一个预览框，读到那一段就能看到。桌面上要细看可以在框里缩放、拖动；手机上是一张缩略图，点一下全屏看。

### 功能与交互

**哪些产物嵌入**：只有图片、SVG 和 HTML 页面（包括设计 skill 写的页面片段）。其他类型（文本、Markdown、PDF、日志等）只有第一期的产物标签，不嵌入。

**放在哪里**：引用所在的那一段（段落、列表项、表格等一整块）后面，紧接着放预览框；一段里引用了几个就依次放几个。同一个产物在 plan 里出现多次，只在第一次出现的地方嵌入，后面几次只显示标签。预览框显示的是 plan 说的那一版（总 plan「共用概念」）。

**预览框的样子**

- 宽度和正文一样。默认「适应宽度」：整页缩小到框的宽度，页面按桌面宽度排版（设计稿多半按桌面宽度设计）。
- 高度跟着内容：内容短就矮，最高约半屏。
- 框上方一行写产物名字和第几版。记下的那一版不是最新版时写「第 1 版 · 已有第 3 版」；记下的版本已删除时写「原版本已删除，显示最新版」。
- 页面里的脚本照常运行，所以页面能正常渲染、动画会动；但框里的页面不能点、不能输入。

**桌面上的操作**

- 没进入操作状态时，框和普通内容一样：滚轮滚动 plan，不缩放。
- 点一下框，进入操作状态，边框高亮。这时：
  - 滚轮缩放，以鼠标所在位置为中心；
  - 按住拖动，平移；比半屏长的设计稿这样拖到底部看完；
  - 拖动时不会选中 plan 里的文字。
- 框的角上一组按钮，不进入操作状态也能用：放大（+）、缩小（−）、适应宽度、放大查看。
- 放大查看打开第一期的查看器，定位到同一版，在查看器里页面可以完整交互。双击框也能打开。
- 按 Esc 或点框外面，退出操作状态。

**手机上（以触摸为主的设备）**

- 预览框是一张缩略图：适应宽度，不能缩放、不能拖动，没有 +、−、适应宽度这几个按钮（放大了又不能拖，只看得到左上角）。
- 比半屏长的设计稿只露出上面一截，底部渐隐，表示下面还有。
- 点一下框，或角上的放大查看，打开全屏的查看器，在那里看完整的页面。
- 单指滑动照常滚动 plan，框不拦截。

**加载**

- 框滚到附近才开始加载，滚远之后释放，plan 里引用了很多设计稿也不会一次全部加载。
- 加载中按最高的高度（约半屏）占位；内容量出来更矮就缩一次，之后不再变。同一个文件量过一次就记住，滚远再滚回来直接用记住的高度，正文不再跳。
- 读不到（设备离线、文件不在了、沙箱打不开、文件太大）时，框里一行说明原因，保留放大查看按钮；查看器里能重试或下载。

**和批注的关系**：预览框不能批注，选文字时跳过它；plan 正文的批注位置不受影响，上线前已有的批注照常定位。

### 不做的事

- 在预览框里操作页面（点按钮、输入），要操作就放大查看。
- 截图式缩略图：手机上的缩略图仍是缩小了的真实页面。
- 手机上在框里缩放、拖动（按钮和双指都不做）。
- 记住每个框的缩放和位置：重新打开 plan 回到适应宽度。
- 在预览框里切换版本：要看新版就放大查看，在查看器里切。

### 验收标准

- [x] plan 引用了本 Issue 的 HTML 设计稿：那一段后面出现预览框，默认适应宽度，框上方写着名字和版本。
- [x] 设计稿在这版 plan 之后出了新版本：框里仍是 plan 说的那一版，框上方写着已有第 N 版。
- [x] 图片和 SVG 产物同样嵌入；文本、PDF 产物不嵌入，只有标签。（PDF 不嵌入只由单元测试守着）
- [x] 同一个产物引用两次，只在第一次的位置嵌入。
- [x] 引用写在紧凑列表的一项里（#68 的写法）：预览框在这一项里面、它的子列表前面。
- [x] 桌面：没点框时滚轮滚动 plan；点了框以后滚轮以指针为中心缩放，拖动平移，不会选中正文文字；Esc 或点外面退出。
- [x] 桌面：+、−、适应宽度、放大查看四个按钮都可用；双击框打开查看器，查看器里页面能操作。
- [x] 桌面：很长的设计稿，框最高约半屏，能拖到底部看完。
- [x] 手机：单指滑过预览框时 plan 照常滚动；框上没有缩放按钮；点一下框打开全屏查看器。（Chromium 触摸模拟验过，iPhone 真机未看）
- [x] 手机：很长的设计稿只露出上面一截、底部渐隐；矮的设计稿完整显示。
- [x] plan 里引用了五个以上设计稿：打开时只加载可见附近的几个，滚动时再加载；滚远再滚回来，正文不跳。
- [x] 设备离线时，预览框写明读不到，放大查看仍可用。
- [x] 在预览框前后的正文加批注、刷新页面后，批注位置正确；上线前已有的批注位置不变。
- [x] 托管 Web（手机）上 HTML 设计稿的预览能显示，CDN 脚本照常加载。

## Tech Design

技术上的可行性已经用原型验证过，结论、数字和被否决的规则见 [内嵌预览原型](research/embed-prototype.md)，先读它。原型没有覆盖手机上的缩略图形态和「按上限占位」的高度规则，这两处是评审后改的。

### 现状

- **认引用和版本**：第一期的 `lib/plan-artifacts.ts`。`rehypePlanArtifacts` 已经在语法树上给对上产物的链接和行内代码打了 `data-artifact`；`boundVersion`、`artifactFiles` 给出要显示的那一版；`PlanDocument` 的 context 提供按 item id 查产物和打开查看器。
- **查看器怎么显示 HTML**（`features/files/FileViewer.tsx` 的 `FileBody`）：本机是 `<iframe sandbox="allow-scripts" src={api.pageUrl(issueId, fileId)}>`，Server 的 `?view=page` 给页面片段补上 `PAGE_SKELETON`（`apps/server/src/domain/file-serving.ts` 的 `FileServer.serve` / `page`，边读边发）。托管走 `features/files/hosted-files.tsx`：`usePageDocument` 经隧道读进整篇文本（`lib/tunnel/preview.ts` 的 `acquireDocument`，上限 `PREVIEW_LIMIT` 10 MiB，同时最多 `PREVIEW_CONCURRENCY` 2 个），`SandboxedPage` 用 `lib/page-sandbox.ts` 的 `SandboxView` 把它发给沙箱站点的壳（`apps/web/sandbox/frame.ts`），壳放进 `srcdoc` 框。没有沙箱源的构建退回 `sandboxDocument`（去掉页面自带的 CSP、refresh meta，加严格 CSP，不跑脚本）。
- **图片和 SVG**：本机 `<img src={文件地址}>`；托管用 `usePreview` 读成 blob，SVG 只给画成的 PNG（`PreviewThumb`，安全审阅第 4 条）。
- **文件还在不在**：`FileBody` 先查文件状态（`useStanding`：读取中、不在、设备离线、读不出），再决定显示什么。
- **沙箱消息**：`readShellMessage` 只认 `ready` / `rendered`，别的返回 undefined；`SandboxView` 到 `rendered` 以后不再读消息，并且只收来自沙箱源、外层框窗口的消息（内层页面直接发给 app 的消息 origin 是 `null`，收不进来）。

### 方案

预览框是一个新组件，按产物类型分两种画布：HTML 是一个按 1280 宽排版、按报上来的尺寸改高度的 iframe；图片、SVG 是一张 `<img>`。桌面上画布外面套一个「视口」：透明的操作层接住所有指针事件，用 CSS transform 做缩放和平移；手机上不套视口，只按适应宽度画，点一下打开查看器。HTML 的尺寸靠追加在文档末尾的一段脚本报上来：本机由 Server 的新视图 `?view=embed` 拼进去，托管由 Web 在发给壳之前拼进去，壳把内层框的报告转给 app。框放在哪里由第一期的 rehype 插件在语法树上决定。

关键决策：

| 决策 | 理由 | 被否决的备选 |
|---|---|---|
| 拼接文档（补骨架、去掉页面自带的 CSP / refresh meta、追加量尺寸的脚本）的函数放在 `packages/connection/src/artifact-page.ts`，Server 和 Web 共用 | 本机和托管看到的是同一份文档；`PAGE_SKELETON` 已经在那里 | 两边各写一份 |
| 本机加 `?view=embed`，Server 读完整个文件再拼，超过 10 MiB 回错误 | 去 meta 要看到整个 head，追加脚本要到文末；HTML 设计稿通常几十 KB；和托管的上限一致 | 边读边发只在开头插脚本：脚本放在 doctype 前会让页面进怪异模式；放在开头又会被后面的 CSP meta 管不到、但量不到最终尺寸 |
| 托管在发 `render` 时才拼脚本，不改 `acquireDocument` 的缓存 | 内嵌和放大查看共用一次隧道读取 | 读的时候就拼：放大查看会带上量尺寸的脚本，两边缓存键不同，要读两次 |
| 壳新增 `size` 消息，`SANDBOX_VERSION` 不变 | 旧 app 忽略不认识的类型（原型验证过）；壳总是最新发布的，新 app 配旧壳只是拿不到尺寸，退回 1280×800 | 升版本：旧 app 会把新壳当成「另一个版本」直接显示打不开 |
| 改高度用原型的 converge 规则，写成纯函数 | 原型里唯一在两个浏览器、两条路径上都稳定的规则；纯函数能用假时钟测 | 页面标记「改框引起」、视口变了就不跟（见原型） |
| 缩放和平移用 transform，iframe 设 `pointer-events: none`，事件全由操作层处理；缩放、平移、适应宽度的计算写成纯函数 | 原型验证过：外层文字不被选中，滚轮能分「滚 plan」和「缩放」；计算用单元测试守，浏览器里只留一条走查 | 让 iframe 自己滚动：拿不到页面的滚动，也拦不住页面的点击。计算留在组件里：每个状态都要在浏览器里断言，和「UI 不逐个状态写断言」冲突 |
| 手机上是缩略图，不套视口，没有缩放按钮 | 手机上框里不能拖（单指要留给滚动 plan），只缩放不平移只看得到左上角；全屏查看器才是手机上看设计稿的地方 | 手机也给 +/−：放大后没法看别处。手机上允许拖：和滚动 plan 抢手势 |
| 框的高度先按上限占位，量到更矮才缩一次；量到的尺寸按文件 id 记在内存里 | 只会变矮一次，不会长高；重挂时直接用记住的尺寸。按 800 高占位在手机上只有约 224px（358 宽 × 800/1280），比长设计稿该有的半屏矮，之后要么不长（达不到半屏）要么长高（正文跳） | 按 800 高占位（原型的做法，只在桌面宽度下恰好接近半屏） |
| 预览框由第一期的 rehype 插件一并插入，不在渲染链接时插 | 认引用只有一处；链接在 `<p>` 里，块不能放进 `<p>`；插件能看到整个块，也方便「只在第一次出现时嵌入」 | 另写一个插件再认一遍。渲染完以后用 DOM 搬：和 React、批注库都会打架 |

### 数据变动

- 不改数据库。
- `packages/connection/src/artifact-page.ts`：新增 `PAGE_MEASURE_SCRIPT`（原型 `snippet.mjs` 的 `MEASURE_SNIPPET_MIN`，消息 `{vibenchPageSize: {w, h, vw, vh}}`，`h` 按「留给实现的问题」第 2 条改成能小于视口）、`readPageSize(data)`（认出这条消息，四个数都是有限的非负数才算，否则 undefined；壳和本机的 Web 共用）、`EMBED_LIMIT`（10 MiB，Web 的 `PREVIEW_LIMIT` 改为引用它）、`embedDocument(text)`（BOM、补骨架、去掉 CSP 和 refresh meta、追加脚本）。去 meta 的正则从 `lib/tunnel/preview.ts` 的 `sandboxDocument` 搬过来，那里改用共用的函数。
- 文件地址的查询参数 `view` 加 `embed`：`apps/server/src/http/schemas.ts` 的 `fileQuery`、`apps/server/src/http/api-contract.ts`（`query: { view: ['page', 'embed'] }`）。`API_VERSION` 在动手时的当前值上加一，`pnpm api:contract --record --base HEAD`。
- 沙箱消息：`lib/page-sandbox.ts` 加 `size` 类型（`{v: 1, type: 'size', w, h, vw, vh}`），版本号不变。

### 逻辑变动

**connection**：上面几项，测试在 `packages/connection/test/artifact-page.test.ts`。

**Server**（`domain/file-serving.ts`）：`FileView` 加 `'embed'`。`view === 'embed'` 且 `text/html` 时：超过 `EMBED_LIMIT` 回 413（错误码照现有的「太大」类错误命名，写进 `kb/docs/server-api.md`「文件的读取」）；否则读完整个文件（库里有就用库里的），回 `embedDocument` 的结果，`Cache-Control: private, no-cache`，ETag 是脚本、骨架和文件 sha256 合起来的哈希，没有 Range。不是 HTML 的照 `view` 不存在处理。响应头和 `?view=page` 一样（`sandbox allow-scripts; frame-ancestors 'self'`）。

**沙箱的壳**（`apps/web/sandbox/frame.ts`）：渲染后另听一种消息：来源是自己建的内层框窗口（`event.source === frame.contentWindow`，origin 是 `null`），`readPageSize` 认得出，就转成 `size` 发给 `APP_ORIGIN`。其他一律不理。

**Web：纯函数**

- `lib/page-sandbox.ts`：`readShellMessage` 认 `size`，返回尺寸；`SandboxView` 加可选的 `onSize`，`rendered` 之后仍然只从同一个源、同一个窗口收 `size`。
- 新文件 `lib/embed-size.ts`：converge 规则的纯函数，输入当前框的尺寸、上一次增量和时间、报上来的尺寸和当前时间，输出新的框尺寸或「不跟」。常量（起始 1280×800、上限 2560×16000、最多 12 次、500ms、一半）写在这里。报上来的数先夹到上限以内。
- 新文件 `lib/embed-viewport.ts`：视口的计算，都是纯函数。`boxHeight(content, width, cap)`：没有尺寸时是 `cap`，有了是 min(内容高 × 适应宽度的比例, `cap`)；`fit(box, content)`；`zoomAt(view, point, factor)`（以某一点为中心，比例夹在适应宽度的若干倍之间）；`pan(view, dx, dy)`（不拖出内容以外）。
- `lib/plan-artifacts.ts` 的 `rehypePlanArtifacts` 加选项 `embeds`：打完标记后，对每个标了 `data-artifact`、类型是图片、SVG、HTML（`fileKind`）的引用，每个产物只取第一次出现，在它所在的块后面插入 `<artifact-embed data-artifact="…">`。插在哪里：
  - 在段落或标题里：那个 `p` / 标题后面。
  - 在列表项里：松散列表（项里有 `p`）插在那个 `p` 后面；紧凑列表（文字直接在 `li` 里，没有 `p`）插在 `li` 里嵌套列表之前，没有嵌套列表就放在 `li` 末尾。
  - 在表格里：整张表后面。在引用块里：引用块里那一段后面。

**Web：组件**

- `PlanDocument`：给插件开 `embeds`，`components` 里加 `artifact-embed` → `ArtifactEmbed`（第一期已经给 `Markdown` 开了 `rehypePlugins` 和 `components` 两个口子）。预览组件打开查看器用的是第一期标签的同一个回调。
- 新目录 `features/artifact-embed/`：
  - `ArtifactEmbed.tsx`：整块包在 `not-annotatable` 里。框上方一行写名字和版本（`boundVersion` 的结果：第几版、已有新版、原版本已删除）。先查文件状态（把 `FileViewer.tsx` 的 `useStanding` 导出来用），不在、离线、读不出时只显示一行说明加「放大查看」。进入视口附近（IntersectionObserver，上下各留一屏）才挂画布，离开两屏以外卸掉（托管的读取随之释放）。框的高度用 `boxHeight`，`cap` 是半屏；量到的内容尺寸存进模块里的一个 `Map`（按文件 id，版本不同文件 id 就不同），挂上时先查它。
  - 形态：`useMediaQuery('(pointer: coarse)')` 为真是缩略图，否则是带视口的。缩略图：画布按适应宽度画，`touch-action: pan-y`，整个框和角上的「放大查看」都打开查看器；内容比框高时底部盖一条渐隐。
  - `EmbedViewport.tsx`（只在桌面形态用）：操作层，照原型 `app/interact.js`，计算都调 `lib/embed-viewport.ts`。默认适应宽度；点一下或在框上按下进入操作状态；进入后 `deltaY`（含触控板捏合带 `ctrlKey` 的）以指针为中心缩放、`deltaX` 水平平移，并 `preventDefault`；拖动平移时阻止选中文字；Esc、在框外按下退出；双击和「放大查看」打开查看器。触摸输入（`pointerType === 'touch'`，比如带触摸屏的笔记本）不进入操作状态，点一下直接打开查看器。
  - 画布：HTML 本机是 `<iframe sandbox="allow-scripts" src={api.embedUrl(…)}>`，尺寸消息只收 `event.source === iframe.contentWindow` 的、`readPageSize` 认得出的；托管复用 `hosted-files.tsx` 的读取和 `SandboxView`（从 `SandboxedPage` 里抽出一个能给内嵌用的部分），发 `render` 前用 `embedDocument` 拼；没有沙箱源的构建只显示「放大查看」。图片、SVG 本机 `<img>`，托管用 `usePreview`（SVG 仍是 PNG）。iframe 一律 `pointer-events: none`。
- `lib/api/client.ts`：加 `embedUrl(issueId, fileId)`（`?view=embed`）。

### 实施步骤

- [x] connection：`embedDocument`、`readPageSize` 等的测试先写，再实现；`sandboxDocument` 改用共用的去 meta 函数，`artifact-preview.test.ts` 照旧通过。
- [x] `API_VERSION`、`api-contract.ts`、`fileQuery` 加 `embed`，单独提交，说明原因。
- [x] Server：`file-page-view.test.ts` 加 `?view=embed` 的用例，再改 `file-serving.ts`。
- [x] 沙箱：`page-sandbox.test.ts` 加 `size` 的用例（壳只转发内层框的、旧 app 忽略、`SandboxView` 在 `rendered` 之后收尺寸、内层页面直接发给 app 的 `size` 不收），再改 `page-sandbox.ts` 和 `sandbox/frame.ts`。
- [x] Web 纯函数：`lib/embed-size.ts`、`lib/embed-viewport.ts` 和插件 `embeds` 的测试先写，再实现。
- [x] Web 组件：`ArtifactEmbed`（两种形态）、`EmbedViewport`、`PlanDocument` 接上。
- [x] Storybook：Plan 审阅的故事里加一份带 HTML 设计稿（写在紧凑列表的一项里）、一张图片、一个文本产物的 plan（FakeServer 回一个小 HTML 页）；桌面宽度和手机宽度各截图看一眼。
- [x] 文档：`kb/docs/web/workbench.md`「审阅页」写预览框和两种形态；`kb/docs/web/hosted.md`「文件的预览和下载」写内嵌预览和 `size` 消息（页面经壳到 app 只有这四个数，壳和 app 各自怎么校验）；`kb/docs/server-api.md`「文件的读取」写 `?view=embed`。
- [x] 收尾：`pnpm test --changed`、`pnpm typecheck`、`pnpm test:stories`；改了页面沙箱和托管查看器，跑 `pnpm test:hosted --changed`。

### 测试与验证

逻辑都用单元测试守；浏览器里只留故事和两条走查式的测试，不逐个状态断言。

| PRD 验收标准 | 怎么验 |
|---|---|
| HTML 设计稿那一段后面出现预览框，写着名字和版本、已有新版 | 插件的单元测试（插入位置）；故事 |
| 图片、SVG 嵌入；文本、PDF 不嵌入 | 插件的单元测试 |
| 同一产物两次只嵌一次 | 插件的单元测试 |
| 紧凑列表、松散列表、表格、引用块里的位置 | 插件的单元测试 |
| 以指针为中心缩放、平移不出界、适应宽度、+ / − 的比例 | `embed-viewport` 单元测试 |
| 框高：占位是上限、内容更矮缩一次、长内容停在上限 | `embed-viewport` 单元测试（手机宽度和桌面宽度各一组数） |
| 桌面的滚轮、拖动、选中、Esc、双击 | 故事里一条浏览器测试顺着走一遍（滚轮滚 plan → 点一下 → 滚轮后比例变了 → 拖动后位移、选区为空 → Esc 后滚轮又滚 plan → 双击打开查看器） |
| 手机：没有缩放按钮，点一下打开查看器，单指滑过时 plan 滚动 | 故事在手机宽度下截图；点一下打开查看器并进上面那条浏览器测试（模拟 `(pointer: coarse)`）；滑动由用户在真机上看（`pnpm stack --hosted` 或部署后） |
| 五个以上设计稿只加载可见附近的；滚回来不跳 | 同一条浏览器测试里数挂上的 iframe 数；尺寸缓存是单元测试 |
| 离线时写明读不到，放大查看可用 | 故事（FakeServer 回离线状态） |
| 批注位置不变 | 故事里比较有预览和没有预览时的 `annotatableText`；`plan-annotator.test.tsx` 照旧通过 |
| 托管 Web 上 HTML 预览能显示，CDN 脚本照常加载 | `pnpm test:hosted --changed` 加一个用例：内嵌预览拿到 `size`、渲染出页面 |
| 尺寸规则的各种页面 | `embed-size` 单元测试，用原型的报告序列（110vh、延迟长高、改完又长高）和假时钟 |
| `?view=embed` | `file-page-view.test.ts`：片段补骨架、完整文档去掉 CSP meta、追加脚本、超限 413、非 HTML 原样 |
| 尺寸消息的校验 | `artifact-page.test.ts`（`readPageSize` 拒收非数字、负数、无穷大）；`page-sandbox.test.ts`（见实施步骤） |

真实环境：第一期的走查之后，在 `pnpm stack --hosted` 里打开同一份 plan，桌面 Chromium 走一遍交互，再用手机宽度看托管 Web。部署 live 后照总 plan 的验收看 #68。

### 风险与待定

- **页面自己的 CSP meta 被去掉**：只在预览和托管查看器里去，本机的放大查看照旧原样。页面能多加载的东西，本机本来就不限制，托管仍受沙箱站点的 CSP 管。
- **页面到 app 多了一条消息**：内容只有四个数，壳和 app 各校验一次，app 再夹到上限以内；页面最多能让自己的框变高到上限。写进 `kb/docs/web/hosted.md`，不另开安全审阅。
- **WebKit 里页面能让 app 沿历史后退**（`kb/known-issues.md` 里设计会话那条）：内嵌预览多了几个同样的框，问题不变也不变多，不另处理。
- **一次挂几个跑脚本的页面会不会卡**：（推测）手机上三个以上同时跑动画会明显卡。离开两屏卸掉是第一道防线；真机上还卡就改成同一时刻只运行一个（其他的停在最后一帧的占位上），到时再定。
- **矮页面的高度**：用 `getBoundingClientRect` 量实际高度的做法原型里没测，实现时先在 Chromium 和 WebKit 里各看一个比视口矮的页面。（实现时已看：两种浏览器里矮页面报的是实际高度，`tmp/2026-11-15-plan-artifact-links/pal-p2-server.md`。）
- **缩一次仍会让正文动一下**：矮的设计稿第一次加载时，框从半屏缩到实际高度。框在视口上方时 Safari 不会自己稳住滚动位置（推测）；滚到附近才加载，多数时候框在视口下方。真机上明显再处理。
- **手机上 1280 宽的页面缩到三百多像素**：字很小，缩略图只够认出是哪一张，细看靠全屏查看器。设计稿若是按手机宽度做的响应式页面，缩略图里看到的是桌面排版（查看器里是手机排版）；实际遇到再考虑按设计稿的宽度排版。
- **托管的读取排队**：`PREVIEW_CONCURRENCY` 是 2，plan 里连着几个设计稿时后面的会等。滚到才加载已经把同时读的数量压下来，暂不调。
- **验收后的修补（2026-11-16，`0b93c641`、`dd14bd32`）**：原型的 converge 规则有两处在验收时实测出问题。① 首屏 `height: 100vh` 下面接正文的页面，框改高后首屏跟着变高，框里只剩一个被拉长的首屏、正文看不到；这种页面没有能放下整页的框高，用户定为退回 1280×800、只显示首屏，框下面写明「完整内容放大查看」（110vh、50vh 加正文这类跟着窗口变的页面同样处理）。② 框改完 500ms 内页面自己长高（图片、字体晚到）被当成反馈、后半截被截掉；改为量尺寸的脚本在框改尺寸时也报一次，新视口下报过一次不溢出之后，页面再长高照常跟。剩下的边界：「只显示首屏」的结论记在内存里，刷新页面才重新量。验收见 `tmp/2026-11-15-plan-artifact-links/pal-p2-acc.md`「两个已知局限」和 `pal-p2-acc2.md`。
