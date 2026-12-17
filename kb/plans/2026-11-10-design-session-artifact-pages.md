---
created: 2026-11-10
tags:
  - design
  - prompts
  - artifacts
  - file-viewer
  - hosted
  - claude
---

# 设计会话按 Claude Artifact 的页面格式出设计稿，交成产物后在本机和手机上都能打开

## PRD

### 用词

这份 plan 里有两个容易混的「artifact」，全文按下面的叫法分开：

| 叫法 | 指什么 |
|---|---|
| **产物** | Vibench 自己的概念：Reporter 用 `vibench report --artifact` 交到 Issue 上的文件，显示在 Issue 的产物区 |
| **Claude Artifact** | Claude 的能力：用 Artifact 工具把页面发布到 claude.ai 的云端存储，得到一个链接 |
| **设计 skill** | Claude Code 自带的 `artifact-design`、`artifact-diagramming` 两个 skill。前者写的是 Claude Artifact 的页面格式和设计规范 |
| **页面片段** | 设计 skill 规定的文件格式：只写页面内容（开头是 `<title>` 和 `<style>`），不写 `<!doctype>`、`<html>`、`<head>`、`<body>`，外壳由发布方补上 |
| **页面规范** | Vibench 对设计稿的要求，见下面「设计稿的页面规范」。内容取自设计 skill 的页面格式，由 Vibench 的查看器落实 |

设计会话只用设计 skill 的格式和设计规范，不用 Claude Artifact 的发布和存储。

### 背景

2026-11-10 核对了设计会话从提示词到产物显示的整条链路，结论如下。

**带设计 skill 的设计会话（用 Claude 且开着「设计 skill」，新建 Issue 的默认）：**

1. 第一条消息只有 Issue 描述原文。「设计」提示词只在不带 skill 或用 Codex 时才用。所以这条会话没有被告知：这是设计会话、出几版、不改项目代码、文件放在哪、结束时列出文件。
2. 会话带着设计 skill，没有 Artifact 工具，所以不会发布到 Claude 云端，这一点符合预期。但没有任何文字要求 Claude 加载设计 skill。上次走查（2026-11-09）里 Claude 加载了它，是因为那次的 Issue 描述自己写了「使用设计 skill，在 tmp/ska-skill/ 下创建可直接打开的 HTML」。只有一句需求的描述会不会加载，没有验证过。
3. 设计 skill 的正文要求写页面片段，并且通篇以「发布」为终点（写完、检查一次、发布）。会话里没有发布这一步，也没有文字说明文件该留在哪里、由谁展示。
4. Reporter 只接受工作目录里的文件。没有文字要求设计稿写在工作目录里；写到别处（例如系统临时目录）就交不上。
5. 设计稿只能是单个文件：产物按文件一个个读，页面引用的同目录文件（图片、样式、脚本）读不到。现在也没有文字说明这一点。

**产物的上传：** Reporter 的提示词已经把设计稿、mockup HTML 列为产物，会话类型也标为 design session，设计会话不会被判成开发完成。上次走查里两种设计会话的 HTML 都交成了产物。这一段不用改。

**产物的浏览（和印象不同，HTML 已经能打开，但不完整）：**

1. 本机页面：HTML 产物在沙箱框里打开，脚本照跑，外部字体和 CDN 脚本能加载，还能在新标签页打开。但页面片段是原样显示的，没有外壳：浏览器按怪异模式排版，没有设计 skill 约定的基础样式，新标签页里在手机上也没有 viewport。
2. 手机走的托管页面（`app.vibench.dev`）：按安全审阅，HTML 放在不跑脚本、不加载任何外部资源的框里。Google Fonts 回退成系统字体，CDN 脚本（React、Tailwind）和交互全部失效，靠脚本渲染的设计稿是空白。页面片段同样没有外壳。
3. 手机上查看器四周留边，顶部工具栏占两行，留给页面的区域小。
4. 上次走查的查看器截图没有拍到框里的画面，HTML 产物在查看器里的样子至今没有截图证据。

### 目标

- 带设计 skill 的设计会话，只凭一句需求描述，就按设计 skill 的格式写出几版页面片段，放在工作目录里，由 Reporter 交成产物，全程不发布到 Claude 云端。
- 交上来的设计稿在本机页面和手机上打开，都和发布成 Claude Artifact 后看到的一样：有外壳，脚本能跑，设计 skill 允许的字体和 CDN 能加载。

### 设计稿的页面规范

设计稿不管由谁写（带设计 skill 的 Claude、不带 skill 的 Claude、Codex），都按同一套规范。规范只有一份，以查看器实际提供和放行的为准。

1. **一版一个文件**：自带全部内容的 `.html`，放在工作目录里。页面不能引用同目录的其他文件。
2. **页面片段**：只写页面内容，开头是 `<title>` 和 `<style>`，不写 `<!doctype>`、`<html>`、`<head>`、`<body>`。外壳由查看器补。
3. **外部资源白名单**：脚本只能来自 cdnjs、jsDelivr、unpkg、Tailwind CDN、jQuery CDN；样式只能来自 Google Fonts。其余内联，图片用 `data:`。页面不能发网络请求。
4. **手机宽度可用**：约 400px 宽时不横向滚动。
5. **浅色和深色都可读**：跟随系统的 `prefers-color-scheme`。

带设计 skill 时，这五条由 skill 的正文给出（skill 另有更细的设计指导），「设计」提示词只点名用这个 skill，不复述。不带 skill 或用 Codex 时，五条直接写进「设计」提示词。

查看器对不守规范的文件是宽容的：完整的 HTML 文档照原样显示；用了白名单以外资源的页面，在手机上缺这部分内容。

### 功能与交互

**1. 「设计」提示词（所有设计会话的第一条消息）**

- 设计初始会话的第一条消息一律由「设计」提示词渲染，带不带设计 skill、用哪个 Agent 都一样。时间线上标成 Vibench 代发，和现在不带 skill 时相同。
- 提示词只做一层确保，不教怎么设计。默认内容只有四件事，后面接描述原文和额外验收要求：
  - 这是设计会话，出 2–3 版可比较的设计稿，不改项目代码和配置；
  - 页面怎么写（一个变量，见下一条）；
  - 文件放在工作目录的 `tmp/` 下；
  - 写完结束回合，在回复里列出文件。
- 「页面怎么写」是变量 `{{pageFormat}}`，由 Vibench 按这条会话代入：
  - 带设计 skill：一句话，用 `artifact-design` skill 写页面，不发布，保存的文件由 Vibench 像发布后的页面那样展示；
  - 不带 skill 或用 Codex：页面规范五条的正文。
- 变量的内容不在提示词页修改；提示词页的变量说明写明两种取值。不想要它可以把变量删掉，自己写。
- Issue 表单的首条消息预览、提示词页的预览，都按这条会话带不带 skill 渲染。Issue 表单里「设计」的说明改成：按「设计」提示词生成，描述原样代入。
- 两处随之变化：
  - 带 skill 的设计会话以前不带额外验收要求，现在和不带 skill 时一样，经提示词带上；
  - 已经保存过自己的「设计」提示词的账号，带 skill 的设计会话也开始用它。它没有这个变量，要点名 skill 就恢复默认或自己加上变量。

**2. Reporter 认得设计会话交的页面片段**

- Reporter 的主提示词不改：它已经把设计稿、mockup HTML 列为产物，设计不算开发。
- 回报命令的用法说明对设计会话多一句：这是设计会话，本回合写出或改过的设计稿按回复里的顺序交成产物，没有 `<html>`、`<head>` 的页面也是成品，开发为无。规划会话已有同样位置的一句。
- 用户自己改过的 Reporter 提示词，只要还引用用法说明的变量，也拿得到这一句。

**3. 页面片段补外壳**

- 查看器打开一个 HTML 产物时，如果它是页面片段，Vibench 给它补上外壳再显示：字符集、viewport、设计 skill 约定的基础样式（浅色 `color-scheme`、`:root` 上下的安全区留白、body 零边距和 14px 系统字体、图片不超宽、`[hidden]` 隐藏）。
- 完整的 HTML 文档（自己带 `<!doctype>` 或 `<html>`）照原样显示，和现在一样。
- 本机页面的查看器、本机页面的「新标签页打开」、手机上的查看器都补外壳。
- 「下载」得到的是交上来的原文件，不补外壳。页面片段下载后直接用浏览器打开，样式会和查看器里不同，这是已知的取舍。
- 设计稿跟随系统的浅色 / 深色，不跟随 Vibench 里手动选的主题。

**4. 手机上的设计稿能跑脚本**

- 托管页面打开 HTML 产物时，页面内容经隧道读进来，交给一个独立的沙箱域名下的框去运行。这个域名只放一个静态的壳，不存任何产物。
- 框里的页面能做的事和 Claude Artifact 的约定一致：内联脚本和样式能用；外部脚本只能来自 cdnjs、jsDelivr、unpkg、Tailwind CDN、jQuery CDN；外部样式只能来自 Google Fonts；图片只能内嵌；不能发网络请求，不能打开新窗口，不能让 Vibench 的页面跳走。
- 框里的页面读不到 Vibench 的登录、配对和数据，也调不了主机的接口。
- 文件超过 10 MB 仍然只能下载，和现在一样。
- 沙箱的壳加载不出来时（断网、被拦截），查看器写明「页面沙箱打不开」，给「再试一次」和「下载」。
- SVG、图片、文本、PDF 的处理不变。

**5. 手机上全屏看**

- 手机宽度下，文件查看器铺满屏幕，没有四周的留边和圆角。
- 顶部工具栏收成一行：文件名，上一个 / 下一个，下载，关闭，都是图标按钮。文件大小和「第 N 个，共 N 个」不再单独占一行。
- 桌面宽度下查看器不变。

### 不做的事

- 不把设计稿发布成 Claude Artifact，也不提供「发布到 claude.ai」的入口。
- 查看器不加浅色 / 深色切换、不加手机宽 / 桌面宽切换，产物格子不显示 HTML 的缩略图。
- 不支持多文件的设计稿（页面加同目录的图片、样式、脚本）。
- 下载时不补外壳。
- 不收紧本机页面对 HTML 产物的限制：本机页面仍然允许任何外部资源。
- 初始会话之后的会话不带设计 skill，除非用新建会话的「设计」模板（见 [新建会话的「设计」模板](2026-11-10-new-session-design-template.md)，只有那条会话带）。
- 不在提示词里教怎么做设计：带 skill 时页面规范和设计指导都来自 skill 正文。
- 不改 Reporter 的主提示词和交产物的命令。

### 验收标准

- [x] 新建一个只有一句需求的设计 Issue（Claude，设计 skill 开着）并启动：第一条消息是「设计」提示词渲染的结果，标成 Vibench 代发，里面有点名 `artifact-design` 的一句。Claude 加载了这个 skill，在工作目录的 `tmp/` 下写出 2–3 个 `.html` 页面片段，没有改项目代码，没有发布，回复里列出了文件。
- [x] 描述读起来像开发任务（例如「给设置页加深色模式开关」）的设计 Issue：出的是设计稿，没有改项目代码。
- [x] 这一回合结束后，Reporter 把这几个文件交成一批产物，开发一项回报为没有开发，Issue 的产物区出现这一批。
- [x] 「设计」提示词改了之后，带 skill 和不带 skill 的新设计会话都用改过的内容，已开的会话不变。
- [x] 关掉设计 skill 或换成 Codex：第一条消息里是页面规范的正文，没有点名 skill 的那一句。
- [x] 关掉设计 skill 启动一个只有一句需求的设计 Issue：写出的也是页面片段，只用白名单里的外部资源，在查看器里和带 skill 写的一样正常显示。
- [x] 本机页面打开一个页面片段：有外壳（标准模式、中文正常、基础样式生效），脚本运行，Google Fonts 和 cdnjs 的脚本加载成功；「新标签页打开」同样。 （Chrome 验过；Safari 没验，用户 2026-11-10 定先不做）
- [x] 本机页面打开一个完整的 HTML 文档：和改动前一样。
- [x] 手机（托管页面）打开同一个页面片段：有外壳，内联脚本运行，cdnjs 的脚本和 Google Fonts 加载成功。 （stack 里 Chromium、WebKit 验过；真 iPhone 待 C 期上线后）
- [x] 手机上打开一个带恶意脚本的 HTML 产物：读不到登录和配对，调不了接口，发不出 HTTP、WebSocket 等网络请求（WebRTC 的 STUN 包除外，见风险第 11 条），不能让页面跳到别的地址或打开新窗口（WebKit 里能让 app 沿历史后退，见风险第 12 条）。
- [x] 手机上断网后打开 HTML 产物：显示「页面沙箱打不开」，有「再试一次」和「下载」。 （stack 里拦截沙箱源验过；真机飞行模式待上线后）
- [x] 手机宽度下查看器铺满屏幕，工具栏只有一行；桌面宽度下不变。

## Tech Design

### 现状

**设计会话的启动**（`apps/server/src/domain/sessions/launch.ts` 的 `prepareStart`）：

- `designed = initialKind === 'design' && (agent !== 'claude' || !issue.designSkills)`。`designed` 为真时第一条消息用 `designPrompt` 渲染（`origin: 'design'`），否则是描述原文。
- `initialKind === 'design' && issue.designSkills` 时会话的运行方式快照经 `withDesignSkills`（`domain/claude-runtime.ts`）把 `artifact` 从 `off` 提到 `design_skills`，`on` 不变。
- 系统说明是 `joinAppend(systemAppend, sessionNote)`（`domain/session-note.ts`）：设备或 worktree 说明在前，会话说明在后。会话说明由 `session_note` 提示词渲染，存在会话的 `sessionNote` 上，重试和恢复沿用。
- 预览接口（`domain/issues.ts` 的 `preview`）按同样的条件决定用不用设计提示词。

**运行方式的翻译**（`apps/dispatcher/src/agents/claude/runtime.ts`）：`design_skills` 设 `CLAUDE_CODE_ARTIFACT=1`，把四个 Artifact 工具放进 `disallowedTools`，把 `artifact-capabilities` 设为只能手动调用。实测（`kb/docs/claude-code-behavior.md` A14）：工具不在请求里，`artifact-design`、`artifact-diagramming` 在 skill 列表里。`artifact-design` 只能由模型加载，不能用斜杠命令加载。

**设计 skill 的正文**（2026-11-10 在 Claude Code 里用 Skill 工具读的）：

- 页面格式：不写 `<!doctype>`、`<html>`、`<head>`、`<body>`；发布时套的外壳只有 charset、viewport（`viewport-fit=cover`）和一小段基础样式；`<title>` 和 `<style>` 放在文件开头。
- 外部资源白名单：脚本只能来自 cdnjs、jsDelivr（`/npm/`）、unpkg、`cdn.tailwindcss.com`、`code.jquery.com`；样式只能来自 `fonts.googleapis.com`，字体文件来自 `fonts.gstatic.com`；其余内联或用 `data:`。
- 主题：颜色写成 `:root` 上的 token，深色在 `prefers-color-scheme` 和 `data-theme` 下重定义。
- 流程一节以「发布」结束，没有工具时模型只能自己判断怎么收尾。

**提示词**（`apps/server/src/domain/prompts.ts`）：`DESIGN_PROMPT_DEFAULT` 四行；`PromptKey` 在 `packages/http/src/prompts.ts`；`REQUIRED_VARIABLES` 要求 `design` 含 `{{issueDescription}}`。Reporter 的默认提示词已把 designs、mockup HTML 列为产物，同时写着不交源码和中间文件；`sessionKind` 对 `purpose === 'design'` 给 `design session`。回报用法（`domain/agent-access.ts` 的 `reportUsage`）对关了 plan mode 的规划会话多一段说明，设计会话没有。Reporter 只看这一回合最后三条回复和最后四十次工具调用。

**交产物**（`apps/server/src/domain/reports.ts`）：`checkedPath` 只接受会话工作目录里的路径。`domain/files.ts` 的 `FILE_TYPES` 按扩展名定类型，`.html` 是 `text/html`，其他扩展名的 HTML 是 `application/octet-stream`。1 MiB 以内存字节，更大的从设备按块读。

**文件的读取**（`apps/server/src/domain/file-serving.ts`、`http/file-headers.ts`）：`GET /api/issues/:issueId/files/:fileId`，支持 Range。HTML 和 SVG 的响应头是 `Content-Security-Policy: sandbox allow-scripts; frame-ancestors 'self'`，不限制外部资源。

**本机页面的查看器**（`apps/web/src/features/files/FileViewer.tsx`）：`fileKind` 为 `page` 时是 `<iframe sandbox="allow-scripts" src={文件地址}>`；「新标签页打开」和「下载」都指向同一个地址。弹层是 `fixed inset-4 … md:inset-8`，头部在 640px 以下分两行。

**托管页面的查看器**（`apps/web/src/lib/tunnel/preview.ts`、`features/files/hosted-files.tsx`）：HTML 经隧道读进内存（上限 10 MiB），`sandboxDocument` 去掉文件自带的 CSP 和 refresh meta，在最前面加 `default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'`，做成 `text/html` 的 blob，放进 `sandbox=""` 的框。托管页面自己的 CSP 是 `frame-src blob:`（`apps/web/build/web-build.ts` 的 `hostedCsp`）。这样做的原因见 [安全审阅](../reviews/2026-11-02-hosted-relay-security-review.md) 第 4 条：blob 地址属于 app 的源，被单独打开时 Chromium 不继承页面的 CSP，所以 blob 里不能有会运行的内容。

**托管 Web 的发布**（`kb/docs/deployment.md`「托管 Web 与中转的发布」）：`pnpm hosted build/deploy`，发布事务逐文件核对 `build.json`，探活核对每个响应的 CSP。Caddy 站点和 role 变量 `vibench_web_csp` 在外部 deploy 仓库，`deploy/hosted/proposal/` 是它的补丁副本。

### 方案

分三期，各自上线。A 先做：B 的提示词让 Agent 写页面片段，片段要有外壳才能正常显示；C 用 A 的外壳定义。B 和 C 互不依赖。

**A 期：页面片段补外壳。** 外壳不在交产物时补，文件照交上来的原样保存；在每次显示时补。本机页面由 Server 在读取时补（查看器的框和新标签页都走这个地址），托管页面由 Web 把文件读进来之后补。两边用同一份外壳定义。

**B 期：提示词。** 所有设计初始会话的第一条消息都由「设计」提示词渲染。提示词多一个变量 `{{pageFormat}}`：带设计 skill 时代入点名 skill 的一句，不带时代入页面规范的正文。回报用法对设计会话加一句。

**C 期：手机上的查看器。** 托管页面把 HTML 交给独立沙箱域名下的框运行；手机宽度下查看器全屏。

关键决定：

| 决定 | 理由 | 否决的做法 |
|---|---|---|
| 所有设计会话的第一条消息都由「设计」提示词渲染，不放系统说明 | 用户 2026-11-10 重新决定。这段话说的是「要你做什么」，项目里这类文字都在第一条消息（规划、执行、Code Review、验收），系统说明只放环境信息；时间线上看得到；和不带 skill 的做法一致。原来「带 skill 就发描述原文」是照 plan mode 类比的，但 plan mode 由 Claude Code 强制执行，skill 只是列表里的一行，不会自己生效 | 追加到系统说明：多轮不丢，但设计会话短，这个好处不大 |
| 两种情况合用一段提示词，差别只在变量 `{{pageFormat}}` | 出几版、放哪、怎么收尾是共同的，改一处两边都生效 | 带 skill 的单独一段提示词：共同部分要手动保持一致 |
| 带 skill 时只点名 skill，不复述它的内容 | 用户的要求：提示词只做一层确保，不教怎么设计。五条规范和设计指导都在 skill 正文里 | 把页面规范也写进带 skill 的取值 |
| `{{pageFormat}}` 的内容写在代码里，提示词页不能改 | 不带 skill 的取值要和查看器放行的白名单一致，由测试守着；用户不想要可以删掉变量自己写。这是 Server 拼的文字新增的一处，写进 `kb/docs/agent-messages.md` | 两种取值各做成可改的提示词 |
| Reporter 的主提示词不改，只在回报用法里对设计会话加一句 | 主提示词已把设计稿、mockup HTML 列为产物，上次走查两种设计会话都交上了。新增的不确定只有一处：页面片段没有 `<html>`，可能被当成不该交的源码。规划会话已有同样位置的一段，引用了用法变量的自定义 Reporter 提示词也能拿到 | 改主提示词：保存过自定义内容的账号拿不到 |
| 设计稿用页面片段，不要求写完整文档 | 用户的决定。设计 skill 不用被提示词否定，模型按它训练时的格式写 | 提示词要求写完整文档 |
| 是不是片段只看内容：开头（去掉 BOM、空白和注释后）不是 `<!doctype` 也不是 `<html`，就是片段 | 不依赖文件是谁交的、哪条会话写的；完整文档的行为不变 | 按会话用途或产物标记判断 |
| 两种情况用同一套页面规范，不带 skill 时也要求写页面片段 | 用户 2026-11-10 的要求。手机上的沙箱按白名单放行，不守白名单的设计稿会缺内容，所以不带 skill 时白名单必须写进提示词；格式也统一，查看器里的基础样式才一致 | 不带 skill 时写完整文档：能显示，但同一个功能有两种格式 |
| 白名单的域名只在 `packages/connection` 定义一次，沙箱站点的 CSP 由它生成，「设计」提示词的默认内容由测试核对包含每一个域名 | 提示词说的和查看器放行的不能各改各的 | 三处各写一份 |
| 外壳在显示时补，不在交产物时补 | 文件层按交上来的字节和 SHA-256 保存；超过 1 MiB 的文件不存字节，每次从设备上的原路径读，交的时候改不了它 | Reporter 或命令行在上传前改写文件 |
| 外壳只是加在文件前面的一段前缀，不加结尾 | 浏览器会自己补结尾标签；大文件从设备按块读时不用缓存整个文件 | 解析后重组文档 |
| 外壳定义放 `packages/connection`，Server 和 Web 共用 | 两边补出来的必须逐字相同；这个包已有同类的共用规则（附件名和占位符） | 两边各写一份 |
| 本机由 Server 补外壳（`?view=page`），不改成 Web 读进内存再显示 | 「新标签页打开」也要补；框和新标签页继续用现有的响应头隔离，大文件继续流式读取 | Web 读成文本放进 `srcdoc`：新标签页补不了 |
| 托管用独立沙箱域名，框里再套一层 `sandbox="allow-scripts"` 的 `srcdoc` 框 | 用户的决定。会运行的内容不在 app 的源里，也没有可以单独打开的 blob 地址；不依赖 service worker | service worker 在 app 源下用 sandbox 响应头提供；保持不跑脚本 |
| 沙箱的壳随托管 Web 的发布包一起发，Caddy 用另一个站点指到包里的 `sandbox/` | 壳和 app 之间的消息格式始终同版本发布，回滚也一起回 | 单独的发布命令 |
| 没有配置沙箱域名的构建（dev、没带参数的 stack）退回现在不跑脚本的框 | 不让开发环境依赖外部域名 | 构建时强制要求 |

### 数据变动

- **提示词**：不加新的 key。`design` 的变量多一个 `pageFormat`，默认内容更换。账号保存过的内容不迁移。
- **会话**：没有新列。带 skill 的设计会话的第一条消息从描述原文变成提示词渲染的结果，`origin` 是 `design`；已有会话不改。
- **接口**：`GET /api/issues/:issueId/files/:fileId` 加可选的查询参数 `view=page`。预览接口对带 skill 的设计返回渲染后的文字和 `origin: 'design'`。
- **版本**：A 期（`view=page`）和 B 期（预览接口的行为）各加一次 `API_VERSION`（现在是 28，以代码为准），各自更新 `apps/server/src/http/api-contract.ts` 并追加指纹。C 期不改接口。`PROTOCOL_VERSION`、`TUNNEL_VERSION` 不变：Dispatcher、协议和隧道帧都不动。
- **托管构建**：新增构建参数 `VIBENCH_SANDBOX_ORIGIN`；`build.json` 加沙箱站点的 CSP（`sandboxCsp`），`csp` 的 `frame-src` 多一个源。
- **服务器**：vibench-hosted 加一个 Caddy 站点和一条 DNS 记录，role 变量 `vibench_web_csp` 跟着变。都要先经用户确认。

### 逻辑变动

**A 期：外壳**

- `packages/connection/src/artifact-page.ts`（新入口 `@vibench/connection/artifact-page`，没有依赖，单独提交）：
  - `PAGE_SKELETON`：外壳前缀，`<!doctype html><html><head>`、charset、viewport（`width=device-width, initial-scale=1, viewport-fit=cover`）、基础样式、`</head><body>`。基础样式照设计 skill 的描述写。
  - `isPageFragment(head)`：传入文件开头的原始字节（`PAGE_SNIFF_BYTES`，1024 字节；片段开头的 BOM 在补外壳时去掉），按「方案」里的规则判断。
  - `PAGE_SCRIPT_SOURCES`、`PAGE_STYLE_SOURCES`、`PAGE_FONT_SOURCES`：页面规范第 3 条的白名单。A 期只有 B 期的测试用它，C 期用它生成沙箱站点的 CSP。
- `apps/server`：
  - `domain/file-serving.ts` 的 `serve` 接受 `view: 'page'`。文件是 `text/html` 且是片段时，正文是外壳前缀加原文件，不支持 Range（忽略请求头，回 200 和全文），`Content-Length` 和 `ETag` 按补过的内容算。存了字节的文件直接判断；从设备读的文件先读第一块再定响应头。其他类型带这个参数时照常返回。
  - `http/app.ts` 读查询参数，`http/schemas.ts` 校验，`api-contract.ts` 登记。
- `apps/web`（本机）：`lib/api/client.ts` 加 `pageUrl(issueId, fileId)`；`FileViewer.tsx` 里 `page` 的框和「新标签页打开」用它，「下载」仍用 `fileUrl`。
- `apps/web`（托管）：`lib/tunnel/preview.ts` 的 `sandboxDocument` 对片段先补外壳，再加现有的 CSP meta。这一期手机上仍然不跑脚本，只是片段有了外壳。
- 文档：`kb/docs/web/follow-ups.md`「产物」、`kb/docs/web/hosted.md`「文件的预览和下载」、`kb/docs/server-api.md`「文件」、`packages/connection/AGENTS.md`、`kb/docs/glossary.md`（产物与 Claude Artifact 的区别、页面片段、页面规范）。

**B 期：提示词**

- `apps/server/src/domain/prompts.ts`：
  - `DESIGN_PROMPT_DEFAULT` 改成下面的草稿，措辞在走查里调，只加必要的话：

    ```
    This is a design session. Produce 2–3 comparable design alternatives for this issue. Do not change project code or configuration.
    {{pageFormat}}
    Save the files under tmp/ in the working directory. When the designs are ready, end your turn and list the files in your reply.

    {{issueDescription}}

    {{extraRequirements}}
    ```

  - `{{pageFormat}}` 的两种取值是代码里的常量，`designPrompt` 多一个参数 `skills: boolean` 决定用哪个。带设计 skill（Agent 是 Claude 且 `issue.designSkills`）：

    ```
    Write each alternative as a page with the artifact-design skill. Do not publish the pages: Vibench shows the saved files to the user the way a published page is shown.
    ```

    不带 skill 或用 Codex：

    ```
    Write each alternative as one self-contained .html file; an image is also fine. Vibench shows each page in a sandboxed viewer, so:
    - Write the page content only, starting with <title> and <style>. No <!doctype>, <html>, <head> or <body>: the viewer adds them, with a charset, a viewport and a small reset.
    - External scripts load only from cdnjs.cloudflare.com, cdn.jsdelivr.net/npm, unpkg.com, cdn.tailwindcss.com and code.jquery.com; external stylesheets only from fonts.googleapis.com. Inline everything else, images as data: URIs. The page cannot make network requests or load files next to it.
    - The page works at phone width (about 400px) and reads well in both light and dark (prefers-color-scheme).
    ```

  - `design` 的变量表加 `pageFormat`，说明写两种取值各是什么；必填变量仍只有 `issueDescription`。示例值用带 skill 的那一句。`DEFAULTS.design` 的 `purpose` 改成「设计会话的第一条消息」。
  - 测试核对不带 skill 的取值包含 `PAGE_SCRIPT_SOURCES`、`PAGE_STYLE_SOURCES` 的每一个域名。
- `apps/server/src/domain/sessions/launch.ts`：`designed` 改成 `issue.initialKind === 'design'`，三种情况都用 `designPrompt` 渲染，`origin` 都是 `design`。运行方式快照的 `withDesignSkills` 不变。重试走 `existing` 分支，沿用已存的第一条消息。
- `apps/server/src/domain/issues.ts` 的 `preview`：设计一律渲染提示词，`pageFormat` 按预览的 Agent 和 `designSkills` 取值。
- `apps/server/src/domain/agent-access.ts` 的 `reportUsage`：现在第三个参数只表示规划会话。改成能表示设计会话（`session.purpose === 'design'`），这时在命令后面加一段，位置和规划会话的那段相同：

    ```
    This is a design session. Submit the design files this turn wrote or updated with --artifact, in the order the reply lists them. They are the deliverable, including HTML pages that have no <html> or <head>. Development is none.
    ```

  `prompts.ts` 里渲染 Reporter 变量的地方把会话的用途传进去。Reporter 的默认提示词不改。
- `apps/server/src/http/api-contract.ts`：预览接口对带 skill 的设计返回的 `origin` 和文字变了，按规则加 `API_VERSION`。
- `apps/web`：Issue 表单「设计」一行的说明改成「按「设计」提示词生成，描述原样代入」，不再区分带不带 skill；预览在带 skill 时也显示渲染后的文字。提示词页「设计」的说明和变量表跟着 Server 的数据变，页面上原来「只在不带设计 skill 时用」的文字删掉。假 Server（`src/storybook/fake-server/prompts.ts`、预览）和相关故事一起改。
- 文档：`kb/docs/agent-messages.md`（「Server 代发的整条消息」里设计一行改成所有设计初始会话，「初始会话与执行提示词」「额外验收要求」两节同步，Reporter 一节加设计会话的那一句）、`kb/docs/server-api.md`「提示词」和预览接口、`kb/docs/web/prompts.md`、`kb/docs/web/follow-ups.md` 的初始会话表、`kb/docs/acceptance.md` 的设计会话走查。

**C 期：手机上的查看器**

- `apps/web`（沙箱的壳，新目录 `apps/web/sandbox/`）：
  - `frame.html` 加一个脚本文件。脚本向父页面发 `ready`（目标源是构建时写入的 app 源）；收到来自 app 源、且来源是父窗口的 `render` 消息后，建一个铺满的 `<iframe sandbox="allow-scripts" srcdoc>`，回一条 `rendered`。消息带 `v: 1`。
  - 站点的 CSP 响应头（`srcdoc` 框会继承它），外部来源取自 `@vibench/connection/artifact-page` 的三个常量：`default-src 'none'`；`script-src 'self' 'unsafe-inline' 'unsafe-eval'` 加五个 CDN（`unsafe-eval` 见风险第 3 条）；`style-src 'unsafe-inline' https://fonts.googleapis.com`；`font-src https://fonts.gstatic.com data:`；`img-src data: blob:`；`media-src data: blob:`；`connect-src 'none'`；`object-src 'none'`；`base-uri 'none'`；`form-action 'none'`；`frame-ancestors` 只写 app 的源。 不写 `frame-src`：`default-src 'none'` 不挡 `srcdoc`，还挡住页面把自己的框导航出去；`frame-ancestors` 继承下来也不挡 `srcdoc`（C 期试验，`私有归档·2026-11-10-dsap-c0.md`）。
  - `build/web-build.ts`：托管构建带 `VIBENCH_SANDBOX_ORIGIN` 时把壳输出到 `dist-hosted/sandbox/`，`hostedCsp` 的 `frame-src` 加上这个源，`build.json` 记 `sandboxCsp`；离线外壳的文件清单不含 `sandbox/`。
- `apps/web`（托管查看器）：
  - `lib/tunnel/preview.ts`：`PreviewLoader` 加一个按同样上限和并发读成文本的方法，不产生 blob。
  - `features/files/hosted-files.tsx`：`HostedView` 的 `page` 在配置了沙箱源时用新组件：外层 `<iframe src="<沙箱源>/frame.html" sandbox="allow-scripts allow-same-origin">`，核对 `ready` 的来源和 `event.source`，读文本，片段补外壳，发 `render`。8 秒内没有 `ready` 显示「页面沙箱打不开」，带「再试一次」和下载。没有配置沙箱源时走 A 期的 `sandboxDocument`（有外壳，不跑脚本）。
- `apps/web`（全屏）：`FileDialog` 在 640px 以下改成 `inset-0`、无圆角无边框，头部一行图标按钮，上下加安全区留白。本机和托管共用。
- `deploy/hosted/`：`cli.ts` 的构建传 `VIBENCH_SANDBOX_ORIGIN`；`remote.py` 的探活加沙箱站点（`frame.html` 的状态码、字节、CSP 等于 `sandboxCsp`），app 站点的 `/sandbox`、`/sandbox/frame.html` 必须 404；`proposal/` 加一个补丁：新站点的 Caddy 规则（根目录指到 `current/sandbox`，每个响应带 `sandboxCsp` 和 `nosniff`）、app 站点对 `/sandbox` 回 404、`/etc/hosts` 里探活用的域名。外部 deploy 仓库的 role 同步改。
- `apps/e2e`：`pnpm stack --hosted` 多起一个只读的静态服务当沙箱源（另一个回环端口），托管构建带上它。
- 文档：`kb/docs/web/follow-ups.md`「产物」、`kb/docs/web/hosted.md`「文件的预览和下载」和开头的信任原则、`kb/docs/deployment.md`「托管 Web 与中转的发布」、`kb/docs/stack.md`。

`kb/next-up.md` 里「在 Safari 里补验 HTML 产物的脚本」一条并进 A 期的走查，做完删掉。

### 实施步骤

A 期（外壳）：

- [x] `packages/connection` 加 `artifact-page`，带测试（单独提交）。
- [x] Server：`view=page` 的行为测试和实现；加 `API_VERSION`，追加指纹。
- [x] Web 本机：`pageUrl`，故事和断言。
- [x] Web 托管：`sandboxDocument` 对片段补外壳，测试和故事。
- [x] 文档；走查；部署 live 和托管 Web（先问用户）。（文档、Chrome 和托管 Chromium 的走查已完成，见 `私有归档·2026-11-10-dsap-a-acc.md`；Safari 待用户；2026-11-10 与 B 期一起部署到 live 和托管 Web，提交 `c61205a0`，见 `私有归档·2026-11-10-dsap-deploy-ab.md`）

B 期（提示词，A 上线之后）：

- [x] Server：先写行为测试（三种设计会话的第一条消息和 `origin`、`{{pageFormat}}` 的两种取值、重试沿用已存的第一条消息、预览与启动逐字相同、不带 skill 的取值包含白名单的每个域名、设计会话的回报用法），再实现；加 `API_VERSION`，追加指纹。
- [x] Web：Issue 表单的说明和预览、提示词页的变量说明、假 Server、故事和断言。
- [x] 文档。
- [x] 按「测试与验证」对着真实的 claude 走查，带 skill 和不带各一次，另加一条像开发任务的描述，按结果调措辞。（2026-11-10 三条都通过，措辞不用调，见 `私有归档·2026-11-10-dsap-b-acc.md`；Codex 只由自动测试覆盖）
- [x] 部署 live（先问用户）。（2026-11-10 与 A 期一起部署，live 和托管 Web 都在 `c61205a0`）

C 期（手机上的查看器，A 上线之后）：

- [x] 试验（不进主干）：用两个回环端口模拟 app 源和沙箱源，在 Chromium 和 iPhone 的 Safari（含主屏幕 App）里确认：`srcdoc` 框继承沙箱站点的 CSP、内联脚本和 CDN 脚本能跑、`frame-src` 不挡 `srcdoc`、消息的源核对成立。不成立就改用备选（见「风险与待定」第 2 条）并更新这份 plan。（2026-11-10：主方案在 Chromium、WebKit、iOS 模拟器的 Safari 里成立，备选更差，见 `私有归档·2026-11-10-dsap-c0.md`；真机和主屏幕 App 待用户，步骤在 `tmp/2026-11-10-design-session-artifact-pages/dsap-c0/README.md`）
- [x] Web：沙箱的壳、构建、托管查看器的新组件、故事（加载、就绪、打不开、超限）。
- [x] Web：手机全屏，390 宽的故事和断言。
- [x] `apps/e2e`：stack 的沙箱源，托管的浏览器检查。
- [x] `deploy/hosted`：构建、探活、补丁，`pnpm test:publish`。（2026-11-10 之后用户改了做法：deploy 仓库的改动由那边的会话直接做，`deploy/hosted/proposal/` 已在 `28e3be61` 删掉，`pnpm test:publish` 改读 deploy 仓库的真实 role；本文其余提到补丁和审批说明的地方是历史）
- [x] 安全核对，写进 `kb/reviews/`。（`kb/reviews/2026-11-10-artifact-sandbox-security-review.md`：无高中风险；SEC-C01 用户接受，SEC-C02、C03 已在 `9f3abd43` 补上）
- [x] 文档。
- [x] 走查；用户确认域名、DNS 和 VPS 改动后，先改 role（新站点和 `vibench_web_csp`），再 `pnpm hosted deploy`；live 另行部署（先问用户）。（2026-11-10：stack 走查见 `私有归档·2026-11-10-dsap-c-acc.md`；deploy 仓库 `3dac19a`，托管 Web 和 live 都在 `b5584896`，见 `私有归档·2026-11-10-dsap-deploy-c.md`；真 iPhone 待用户）

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 一句需求的设计 Issue 写出页面片段（带 skill、不带 skill 各一条） | `pnpm stack`，真实 claude。Issue 描述只写一句需求。带 skill 的一次：`pnpm session:inspect <会话> events --tool Skill` 看到 `artifact-design`；枚举工作目录 `tmp/` 下的文件，开头不是 `<!doctype`；演示仓库 `git diff HEAD` 为空；原生请求里没有 Artifact 工具调用。不带 skill 的一次：文件同样是片段，外部地址（`src`、`href`、`url()`）都在白名单里，本机和手机的查看器里各打开一次 |
| Reporter 交成产物 | 同一次走查：产物区出现一批，文件是页面片段，回报的 development 是 `none`、acceptance 是 `none`。再发一条消息只改其中一版：第二批只有改过的那个文件。Server `reporter.test.ts`：设计会话的回报用法带那一句，其他会话没有 |
| 「设计」提示词可改，两种会话都用它 | Server `prompts.test.ts`、`session-kinds.test.ts`：带 skill、不带 skill、Codex 三种的第一条消息和 `origin`，`{{pageFormat}}` 的两种取值，删掉变量后不代入，改过的提示词只影响新会话；提示词页和 Issue 表单预览的故事 |
| 像开发任务的描述 | 走查：描述写「给设置页加深色模式开关」，带 skill 启动，出的是设计稿，`git diff HEAD` 为空 |
| 本机打开片段、新标签页 | Server `artifact-uploads.test.ts` 或新文件：`view=page` 对片段、完整文档、非 HTML、大文件、Range 的响应。走查里在 Chrome 和 Safari 各打开一次，截图要拍到框里的画面（上次没拍到），用带 Google Fonts 和 cdnjs 脚本的片段 |
| 完整文档不变 | 同上的 Server 测试；`FileViewer` 现有故事不改断言 |
| 手机打开片段 | `pnpm stack --hosted`，Playwright 进入两层框断言脚本改过的 DOM、字体和脚本的请求成功；iPhone 实机再看一次 |
| 恶意脚本 | e2e 的托管浏览器检查：产物脚本尝试读 `parent`、IndexedDB、`fetch` 主机和外部地址、`top.location`、`window.open`、表单提交，全部失败，app 页面的地址和登录不变；另加页面自己导航、`<meta refresh>`、`history.back()`（Chromium 里不动 app）。WebRTC 不作为失败条件 |
| 断网 | 托管查看器的故事（壳不回 `ready`）；实机飞行模式看一次 |
| 手机全屏 | `FileViewer`、`HostedFiles` 的故事在 390 宽断言弹层等于视口、头部一行；1280 宽的断言不变 |

B 期改了 Server 的会话启动，走查按 `kb/docs/acceptance.md` 的初始会话一步（设计），带设计 skill 和不带各一次。A、C 两期不改会话逻辑，走查只看产物的打开。

### 风险与待定

1. **只凭「设计」提示词里的一句话，模型会不会加载 skill、照页面片段写、把文件放进工作目录**：没有实测。已知的是描述里写明时会照做；用户在终端里的观察是提到设计就会用这个 skill，但终端里有 Artifact 工具，它的说明本身要求先加载 skill，设计会话里没有这个工具。不带 skill 的模型照不照页面规范写，同样没有实测。B 期的走查验证这两条，不成立先调措辞，仍然只加必要的话。
2. **沙箱的两层框能不能按设想工作**：已试验（2026-11-10，`私有归档·2026-11-10-dsap-c0.md`）。主方案在 Chromium、WebKit、iOS 模拟器的 Safari 里成立：`srcdoc` 继承沙箱站点的 CSP，`frame-src` 不挡 `srcdoc`，消息的源核对成立。备选（壳用 `document.write` 换掉自己）更差：页面能伪造 `ready` / `rendered`，iOS Safari 还要把沙箱源明写进 `script-src` 才执行壳脚本。剩下真机和主屏幕 App 由用户补看。
3. **CSP 白名单是照设计 skill 的文字写的**，Claude 实际的策略看不到。（推测）个别库需要 `unsafe-eval`，先不放开，走查里遇到再决定。 试验测得 Alpine.js 和带运行时模板编译的 Vue 需要 `unsafe-eval`；React + Babel、Chart.js、Mermaid、D3、Three、Lucide、Tailwind CDN 不需要（`私有归档·2026-11-10-dsap-c0.md`）。 用户 2026-11-10 定：放开，沙箱站点的 `script-src` 加 `'unsafe-eval'`。
4. **沙箱域名用子域名还是另一个注册域名**：`sandbox.vibench.dev` 和 app 同站点，浏览器不保证分进程；会运行的内容在不透明源的内层框里，app 也不用 cookie，所以先用子域名。要更强的隔离就换独立域名，只是构建参数和 Caddy 站点名不同。域名由用户定。 用户 2026-11-10 定为 `artifact.vibench.dev`。
5. **旧版本的 app 遇到新的壳**：离线外壳会让手机继续用上一个构建的页面，而壳总是最新的。消息带版本号，壳对不认识的版本不渲染，app 显示「页面沙箱打不开」。改消息格式时要兼容上一版。
6. **本机和手机的限制不同**：本机页面不限制外部资源，手机按白名单。不按设计 skill 写的 HTML（例如引用外部图片的验收报告）在手机上会缺内容，和现在一样，没有变差。
7. **Claude Code 升级后 skill 正文可能变**：外壳的基础样式和白名单是照 2026-11-10 的正文写的。升级后重读一次 `artifact-design`，有变化就改 `PAGE_SKELETON` 和沙箱站点的 CSP；在 `kb/docs/claude-code-behavior.md` 加一条，写明这个依赖。
8. **这是对安全审阅结论的一次放宽**：托管页面从「不跑脚本、不加载外部资源」变成「在另一个源的沙箱里跑脚本、按白名单加载」。上线前建议再做一次独立的安全审阅，范围只限沙箱的壳、消息核对和两处 CSP。
9. **已经保存过自己的「设计」提示词的账号**：改动后带 skill 的设计会话也用它。它没有 `{{pageFormat}}`，所以不会点名 skill，也没有页面规范。B 期上线前看一下 live 的账号有没有保存过；有的话告诉用户，由用户恢复默认或自己加变量。 2026-11-10 用户确认 live 账号没有保存过。
10. **Reporter 会不会把检查设计稿时截的图当成验收证据**：设计 skill 允许写完后看一次渲染结果。Reporter 的规则是有截图证据才算做了验收，这种截图可能被误判。先不加规则，B 期走查里看；出现了再在设计会话的那一句里补「看渲染结果不算验收」。
11. **WebRTC 不受 `connect-src` 管**（试验发现，三个浏览器都有）：页面能向任意主机发 STUN 包，加 `webrtc 'block'` 两个引擎都不认。能带出去的只有页面自己的内容和观看者的 IP，拿不到登录和配对。 用户 2026-11-10 接受。
12. **WebKit 里沙箱框的 `history.back()` 能让 app 后退**（试验发现，Chromium 挡住了）：能一直退到进 app 之前的页面，去不了指定地址。本机查看器的框也是 `sandbox="allow-scripts"`，推测同样受影响，C 期验收核对一次。 用户 2026-11-10 接受。
13. **WebKit 里外站的 preconnect 能建立连接**（C 期安全核对 SEC-C01，`kb/reviews/2026-11-10-artifact-sandbox-security-review.md`）：页面里的预连接提示能和任意外站建立 TCP/TLS，没有 HTTP 请求。和第 11 条同类，碰不到登录和配对，能带出去的是观看者的 IP 和编进域名的少量页面内容。所以沙箱不能说成「对外站零连接」。用户 2026-11-10 接受。
