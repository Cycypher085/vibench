---
created: 2026-12-22
tags:
  - web
  - deck
  - issue
  - attachments
  - markdown
---

# Issue 的描述里，`![[附件名]]` 直接画成附件：图片显示成图，其他文件显示成能点开的标签

对应 T43（Coordinator「用户反馈和日常新功能开发」）。下文叫「用户的例子」的是用户看到的一个 Issue，它的文件名和小标题在这里是改写的。

## PRD

### 背景

Issue 的附件在描述里用 `![[文件名]]` 标位置：网页表单、Deck 的编辑框和命令行 `vibench issue create --attach` 都这样写，启动时 Server 把它换成文件在设备上的路径交给 Agent。

打开用户的例子的 Issue 弹窗，描述里四处 `![[shot-a.png]]`、`![[shot-b.png]]`、`![[shot-c.png]]`、`![[shot-d.png]]` 显示成原文，四张图只在描述下面列成四个文件名标签，要一个个点开才知道哪张是哪张。描述写的是「现象一：」「现象二：」后面跟一张图，读的人看不到图，这几行就读不懂。

查过的事实：

- **数据是对的**。live 库里这个 Issue 有四个附件，名字和描述里的四个占位符一一对上，都是 800×1520 的 PNG，92–218 KB。
- **原因在网页的画法**。Deck 抽屉和 Issue 弹窗是同一个组件，描述按 Markdown 画（T21，38660b741），这套画法不认识 `![[…]]`，Markdown 也不把它当图片，就成了普通文字。T21 之前这里是纯文本，同样显示原文，所以不是回退，是一直没做。`kb/docs/web/home-and-projects.md` 现在也写着「`![[附件名]]` 原样显示」。
- **旧版页面有一半**。Signal Box 的 Issue 页把占位符画成一个能点开的小标签（`kb/plans/2026-11-04-issue-attachments.md`「Issue 页只读展示」），但描述是纯文本，也不在正文里显示图。

### 目标

在 Deck 抽屉和 Issue 弹窗里读描述，图片附件就在它被写到的位置显示出来，不用点开；其他类型的附件在原位置显示成能点开的标签。

### 功能与交互

1. **图片附件**（PNG、JPEG、GIF、WebP、SVG）：描述里对得上附件名的 `![[名字]]` 画成那张图。
   - 大小：不超过正文宽度，最高 420 px，等比缩小，不放大。小图按原尺寸。
   - 图片没读完时先按它的宽高比留出位置，读完后下面的内容不跳动。
   - 点图片：在文件查看器里放大，和点下面的附件标签打开的是同一个查看器、同一组文件，左右键能切到别的附件。点图片不进入描述的编辑。
2. **其他附件**（文本、PDF、HTML 等）：占位符画成带图标和文件名的小标签，点它和点下面的附件标签效果一样（能看的在查看器里打开，PDF 开新标签页，其余下载）。
3. **对不上附件的 `![[…]]`**：照原文显示，和现在一样。
4. **写在代码里的占位符**（行内代码和代码块）：照原文显示，不画成图。
5. **图片显示不了时**退成第 2 条的小标签，不留破图：文件读取失败；托管页面（手机经 `app.vibench.dev`）上超过预览上限（10 MB 或 2000 万像素）。
6. **描述下面的附件标签一行不变**：全部附件照旧列出，包括已经在正文里显示的。没被描述引用的附件只能靠它找到。
7. **编辑不变**：点描述的文字进入编辑，看到和改的仍是带 `![[名字]]` 的原文；保存后回到画好的结果。
8. **其余 Markdown 不变**：外链图片 `![说明](https://…)` 仍然只显示说明文字，页面不去请求别的网站。

### 不做的事

- 不改旧版 Signal Box 的 Issue 页：那里的描述是纯文本加小标签，保持原样。
- 评论里的 `![[…]]` 不处理：评论不能带附件。
- Coordinator 对话里用户消息的 `![[…]]`、Issue 表单的「首条消息预览」、Thread 上悬停编号看到的描述摘要，都不变。
- 不改 Agent 收到的内容、附件的上传和保存、接口和数据库。
- 不做图片对齐、指定宽度（`![[a.png|300]]`）这类写法。

### 验收标准

1. 打开一个描述里引用了图片附件的 Issue（Deck 抽屉和工作页的 Issue 弹窗各一次），图片显示在占位符的位置，不再出现 `![[名字]]` 原文。
2. 一张 800×1520 的图显示时高度不超过 420 px、宽高比不变；一张比正文窄、比 420 px 矮的图按原尺寸显示。
3. 点图片打开查看器并停在这张图上，描述没有进入编辑；左右键能切到这个 Issue 的其他附件。
4. 描述里引用的非图片附件显示成小标签，点开的效果和下面的附件标签一样。
5. 名字对不上任何附件的 `![[x.png]]`、写在行内代码和代码块里的占位符，都照原文显示。
6. 附件名里有 Markdown 会当成格式的字符（`__init__.py`、`a*b*.png`、`www.example.com.png`）时，占位符照样画成对应的附件，名字不变样。
7. 点描述的文字进入编辑，编辑框里是原文，占位符一字不差。
8. 没有附件的 Issue，描述画出来和改之前完全一样。
9. 托管页面上图片同样显示在正文里；超过预览上限的显示成小标签。

## Tech Design

### 方案

只改 Web，分两步：先在原文里给占位符做记号，再在 Markdown 生成的树上把记号换成附件。

1. **做记号**：用 `findPlaceholders`（`@vibench/connection/attachments`，Server 启动时换路径用的同一条规则）找出对得上附件名的占位符，把里面的名字换成一段 Markdown 不会解读的记号：`![[` + U+E000 + 附件序号 + U+E001 + `]]`。外面的 `![[`、`]]` 留着，所以占位符前后的加粗、列表等解析结果和原来一样。
2. **换成附件**：一个 rehype 插件走一遍树。不在 `code`、`pre` 里的文字节点，把完整的记号换成 `span[data-attachment=名字]`；其余所有地方剩下的记号（代码里的、被 Markdown 吃进图片说明或链接地址里的）换回名字。`span` 由一个组件画成图片或小标签，附件和打开查看器的回调经 context 给它。

关键决定：

- **为什么要先做记号，不直接在树上找 `![[名字]]`**。实测 react-markdown 会把名字里的字符当格式：`![[__init__.py]]` 变成 `![[<strong>init</strong>.py]]`，`![[a*b*.png]]`、``![[a`b`.png]]``、`![[a~~b~~.png]]` 同理，`![[www.example.com.png]]` 和 `![[a@b.com.png]]` 被 GFM 变成链接，`&amp;` 会被解码。占位符被拆进几个节点后就找不回来了。Server 换路径不看这些，照样会换，页面和 Agent 收到的就对不上。记号里只有私用区字符和数字，不会被解读。
- **否决：按占位符把描述切成几段，各自画 Markdown**（旧版 `descriptionParts` 的做法）。句子中间的占位符（命令行帮助里的例子就是「调整 `![[layout.png]]` 中的间距」）会把一段切成两段，列表和代码块里的会把结构切断。
- **否决：把占位符改写成标准的 Markdown 图片语法**。代码块里的也会被改写，显示成改写后的样子；同样要再走一遍树换回来，不比记号省事。
- **否决：写 micromark 语法扩展**。改动最大，项目里没有先例。
- **描述本来就含 U+E000 或 U+E001 时不做记号**，整段按现在的方式画。这两个字符正常文字里不会有，不为它另做转义。
- **代码里的占位符不画**。Server 启动时连代码里的也会换成路径，页面这里和它不一样；代码是要给人看原文的，按原文显示。
- **图片只认 Issue 自己的附件**。`components/Prose.tsx` 里「写的内容不让页面去请求」这条不变：外链图片仍只显示说明文字。附件是用户自己传到 Server 的文件，和下面的附件标签、查看器读的是同一个地址。

### 数据变动

无。

### 接口变动

HTTP 接口、推送、协议都不变，不加 `API_VERSION`。Web 内部：

```ts
// apps/web/src/lib/attachment-embeds.ts（新）
/** 对得上附件名的占位符换成记号；没有附件、或原文含记号字符时原样返回。 */
export function markEmbeds(text: string, names: readonly string[]): string;
/** 不在代码里的记号变成 span[data-attachment]，其余的记号换回名字。 */
export function rehypeEmbeds(names: readonly string[]): (tree: Root) => void;

// apps/web/src/components/Prose.tsx：加两个可选参数，现有调用不用改
export function Prose(props: { text: string; rehypePlugins?: Options['rehypePlugins']; components?: Components }): JSX.Element;

// apps/web/src/features/attachments/IssueAttachments.tsx（加）
/** 按 Markdown 画的描述，附件的占位符画成图片或小标签。 */
export function DescriptionProse(props: {
  issueId: string;
  text: string;
  attachments: IssueAttachment[];
  onOpen: (file: FileRef) => void;
}): JSX.Element;
```

### 风险与待定

1. **最高 420 px 是我定的**，没有设计稿。用户的例子里四张图是 800×1520 的长截图，按这个上限每张显示成约 221×420，四张一共多出约 1700 px 高。嫌大嫌小改一个 CSS 数字。
2. **图片晚到会不会把「定位到某条评论」顶偏**：靠宽高留位置解决。附件的宽高是上传时量的（网页和命令行都量），量不出来的是 null，这时不留位置、读完才撑开；这种情况少，不另做处理。
3. **托管页面的隧道读取**：用现成的 `usePreview`，只在故事里用假的隧道验证，真实的 `app.vibench.dev` 要发布 nightly 后在手机上看一眼。
4. **`Markdown` 包了 `memo`，插件列表和组件表要稳定**（`apps/web/AGENTS.md`「传给 Thread 块的 props 和 context 要保持稳定」）：插件列表按附件名 `useMemo`，组件表放模块顶层，数据走 context，和 `features/coordinator/parts.tsx` 的 `Rich` 一样。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `apps/web/src/features/deck/IssueDrawer.tsx`：`IssueContent` 画标题、描述和附件，Deck 抽屉（`IssueDrawer`）和工作页弹窗（`features/coordinator/IssueDialog.tsx`，带 `dialog` 参数）共用。`Description` 用 `<Prose text>` 画描述，它的 `click` 只放过 `a` 和死链，其余点击都进入编辑；`.dk-issue-rewrite` 是垫在文字下面的编辑按钮。`IssueFiles` 画下面的附件标签：弹窗里调 `dialog.view(issueId, files, index)` 用工作页的查看器，抽屉里自己开一个 `FileDialog`，打开的状态在 `IssueFiles` 里面。
- `apps/web/src/components/Prose.tsx`：`Markdown` 加详情用的样式，组件表只有 `img: Image`（只显示 alt）。调用方：`RecordDetail.tsx` 七处、`deck/IssueHistory.tsx`（评论）、`deck/IssueDrawer.tsx`（描述）。
- `apps/web/src/components/Markdown.tsx`：已有 `rehypePlugins` 和 `components` 两个参数。`lib/coordinator-markdown.ts` 的 `rehypeRefs` 是现成的写法：手写遍历，只依赖 `@types/hast`，把文字换成 `span[data-…]`，跳过 `a`、`button`、`code`、`pre`。
- `apps/web/src/features/attachments/IssueAttachments.tsx`：旧版 Issue 页用的 `DescriptionText`（纯文本加 `Chip`）和 `AttachmentTiles`。`Chip` 是带图标和名字的小标签，内部用 `FileChip`，已经处理了查看器、PDF、下载和托管页面的下载。
- 读图：本机页面直接 `<img src={api.fileUrl(issueId, fileId)}>`；托管页面（`artifacts.access.kind === 'tunnel'`）用 `features/files/hosted-files.tsx` 的 `usePreview(url, 'image', mime)` 读成 blob 地址，SVG 会画成 PNG。能不能读由 `hostedPlan(file) !== 'download'` 判断（`lib/tunnel/preview.ts`）。`FileViewer.tsx` 的 `Tile` 是同一套判断的参考：`kind === 'image' && (!hosted || plan !== 'download')`。
- `lib/attachments.ts` 的 `attachmentRef` 把 `IssueAttachment` 变成查看器要的 `FileRef`；`IssueAttachment` 带 `width`、`height`（可能是 null）。
- 故事：`pages/CoordinatorIssueDialog.stories.tsx` 和 `features/deck/DeckPage.stories.tsx` 的 Issue 都带一个图片附件（前者 `搜索结果.png`，720×480），共用 `storybook/issue-markdown.ts` 的 `readsAndEditsMarkdown`。假 Server 里没给地址的图片是一张样例截图。假的隧道读取见 `pages/CoordinatorArtifacts.stories.tsx`。
- 测试：`apps/web/test/markdown.test.ts` 用 `renderToStaticMarkup` 画各个 Markdown 入口，property 用 `packages/connection/test/support/property.ts` 的固定种子 `fc`。

### 逻辑变动

- **`apps/web/src/lib/attachment-embeds.ts`（新）**：`markEmbeds` 和 `rehypeEmbeds`，见「方案」。`rehypeEmbeds` 仿 `rehypeRefs` 手写遍历：文字节点先按 `/!\[\[\uE000(\d+)\uE001\]\]/` 切出 `span`（`properties: { dataAttachment: 名字 }`，子节点是文字 `![[名字]]`，没有组件接手时也读得通），`code`、`pre` 不进去切；最后把所有文字节点和元素的字符串属性（`alt`、`href`、`src`、`title`）里剩下的 `/\uE000(\d+)\uE001/` 换回名字。序号越界的记号不可能出现（原文含记号字符时不做记号），不用处理。
- **`components/Prose.tsx`**：加可选的 `rehypePlugins`、`components`，`components` 盖在 `{ img: Image }` 上面，合并结果要稳定（模块顶层或 `useMemo`）。
- **`features/attachments/IssueAttachments.tsx`**：加 `DescriptionProse`。`names` 取附件名；`text` 先过 `markEmbeds`；插件列表按 `JSON.stringify(names)` 做 `useMemo`；组件表 `{ span: Embed }` 放模块顶层；context 给 `issueId`、按名字查 `FileRef` 和宽高、`onOpen`。`Embed` 没有 `data-attachment` 时原样画 `span`；有的话：图片且读得了（见「现状」的判断）画成 `<button aria-label="放大查看 名字">` 包一张图，否则画现有的 `Chip`。图片在本机页面是 `<img src alt={名字} loading="lazy" width height>`，`onError` 后退成 `Chip`；托管页面用 `usePreview`，读取中是按宽高比留位置的占位块，失败退成 `Chip`。
- **`features/deck/IssueDrawer.tsx`**：把「打开哪个附件」从 `IssueFiles` 提到 `IssueContent`（一个小 hook，返回 `open(file)` 和抽屉用的 `FileDialog`），`Description` 和 `IssueFiles` 共用；`Description` 多收 `issue`，改用 `DescriptionProse`；`click` 里放过嵌入的图片按钮和小标签（不能把 `.dk-issue-rewrite` 也放过）。
- **`features/deck/issue-drawer.css`**：描述里嵌入图片的样式：`max-width: 100%; max-height: 420px; width: auto; height: auto`，细边框和圆角沿用附件标签的变量；按钮去掉默认样式、`cursor: zoom-in`。注意 `.dk-issue-description` 有 `white-space: pre-wrap` 和 `cursor: pointer`。
- **故事和文档**：见下面两节。

不动的入口，逐个确认过还照旧：`Prose` 的其余调用（记录详情七处、评论）不传新参数，画法不变；`DescriptionText`、`AttachmentTiles`（旧版 Issue 页）不改；`IssueEditor` 不改。

### 实施步骤

- [x] 写 `apps/web/test/attachment-embeds.test.ts`，看它失败。
- [x] 写 `lib/attachment-embeds.ts`，测试通过；故意改坏一次（比如不跳过 `code`），确认 property 会失败。
- [x] `Prose` 加可选参数；`DescriptionProse` 和 `Embed`。
- [x] `IssueDrawer.tsx` 接上，查看器状态上提，改 `click`；加 CSS。
- [x] 故事：`storybook/issue-markdown.ts` 加一个共用的检查，两个故事文件各加一条。
- [x] 文档：`kb/docs/web/home-and-projects.md` 第 60 行那段（去掉「`![[附件名]]` 原样显示」，写新的画法）、`kb/docs/storybook.md` 两行故事说明。
- [x] 收尾检查，在 dev 上截图，提交（代码、文档、这份 plan 的勾选一个提交）。

实施时和上文细节不同的几处：

- 图片的位置和大小由外面的按钮占住（宽高写成 CSS 变量，配 `aspect-ratio`），图片铺满它。按原写法给 `<img>` 设 `width: auto; height: auto`，图片没读到时宽度算不出来，留不住位置。
- 链接地址里的记号会被 Markdown 编成 `%EE%80%80…`，也要换回；描述里原来就有这种写法时同样不做记号。
- 原样显示的 HTML（如 `<details>`）里的占位符也画，它在页面上就是普通文字。
- 紧跟在网址后面、中间没有空格的占位符，会被 GFM 连同后面的字一起当成网址，照原文显示。
- 工作页的按钮重置样式会去掉小标签的内边距，所以在 `issue-drawer.css` 里给它配了和下面附件标签一样的底色。

### 测试与验证

**逻辑测试**（`apps/web/test/attachment-embeds.test.ts`，Node，用 `renderToStaticMarkup` 画 `Prose` 加插件，`span` 用一个只输出 `[[附件:名字]]` 的测试组件）：

- 例子：和用户的例子一样的描述（标题、列表、四个各占一段的占位符）画出四个附件，顺序对（验收 1）；句子中间的占位符不把段落切开；列表项里的；对不上名字的原样（验收 5）；行内代码和代码块里的原样（验收 5）；`__init__.py`、`a*b*.png`、`www.example.com.png`、``a`b`.png``、`a&amp;b.png`（验收 6）；`![[a.png]](https://x.y)` 这种被 Markdown 当成外链图片的，说明文字里是名字、没有记号；描述含 U+E000 时一个都不画、文字不变。
- property（固定种子）：用生成的片段拼描述，每个片段要么是普通写法里的占位符（段落、列表项、引用、加粗里），要么是代码里的占位符（行内代码、围栏代码块），附件名用 `attachmentName` 过一遍任意字符串。断言：画出的附件依次等于前一类的名字；后一类的原文 `![[名字]]` 都在输出的文字里；输出里没有 U+E000、U+E001。
- 对照（验收 8）：同一批生成的描述，附件为空时 `DescriptionProse` 的输出和 `Prose` 的输出逐字相同。

**故事**（Chromium）：`storybook/issue-markdown.ts` 加 `showsEmbeddedAttachments`，`CoordinatorIssueDialog.stories.tsx` 和 `DeckPage.stories.tsx` 各一条，描述改成带 `![[搜索结果.png]]`、一个对不上的 `![[没有.png]]`。断言：有 `放大查看 搜索结果.png` 的按钮，里面的图 `naturalWidth > 0`、显示高度不超过 420（验收 1、2）；`![[没有.png]]` 以文字出现；点图片后查看器打开、「描述」输入框没出现（验收 3）；关掉查看器，点文字进入编辑，输入框的值含 `![[搜索结果.png]]`（验收 7）。弹窗的故事再加一个文本附件，断言小标签和点开（验收 4）。托管（验收 9）：照 `CoordinatorArtifacts.stories.tsx` 的假隧道写一条，图片读出来；把附件大小设成超过 10 MB，显示成小标签。

**收尾命令**：`apps/web` 里 `pnpm test test/attachment-embeds.test.ts test/markdown.test.ts`、`STORIES=CoordinatorIssueDialog,DeckPage pnpm test:stories`；根目录 `pnpm typecheck`、`pnpm test:remote unit --changed`、`pnpm test:remote stories`。`pnpm test:remote hosted --changed` 按 `apps/e2e/src/hosted-changes.ts` 的判断，它说不跑就不跑。不动 Server、Dispatcher 和协议，不用对着真实的 claude 走查。

**实机**：dev（`https://vibench-dev.localhost`）里记一个 Issue，描述带一张长图、一张小图和一个文本附件，Deck 抽屉和工作页弹窗各截一张图，放进任务的 `tmp/` 目录并在汇报里给路径。live 上用户的例子要等发布后由用户看；托管页面等 nightly 发布后在手机上看。这两项汇报里写「没验证」。

**可靠性清单**：按 `kb/docs/reliability-checklist.md` 对一遍。R6（手机页、手机 Issue 页、桌面 Workbench 三处不一致）要写明：旧版 Issue 页和 Workbench 有意不改（见「不做的事」）。弹窗在 900 px 以上、768–899 px 和手机三种宽度下图片都不能撑破正文，在故事或截图里各看一次。
