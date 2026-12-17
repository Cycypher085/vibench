---
created: 2026-11-19
tags:
  - web
  - prompts
  - worktree
  - new-session
  - editor
---

# 会话提示词编辑器：代入的内容收成变量标签，就地展开改写

Issue #100。设计稿（方案 A「行内展开」，可交互）：[mockups/a-inline-expand.html](mockups/a-inline-expand.html)。另外两个没选的方案（变量面板、段落大纲）在 `tmp/2026-11-19-prompt-editor/`，不进版本库。

## PRD

### 背景

开一条会话之前，有几个弹层会给用户看这条会话的第一条消息：合并、Rebase、新建会话（选「规划」「设计」「返工」「验证」「Code Review」或自己的模板时），以及待你处理里的快速返工。这条消息是 Vibench 拼出来的：提示词页里的模板，加上按这个 Issue 代入的内容（Issue 标题、分支名、目录、记录文件路径、最近一次验证的报告等）。

现在的问题：

- 新建会话弹层把拼好的全文放进一个普通文字框。代入的内容和模板文字混在一起，一份验证报告就能占好几屏；用户真正想动的地方（补一句话、改一个词）淹没在里面，还容易误改了不该改的内容。
- 合并和 Rebase 弹层只读，写着「在提示词页里可以修改」。用户想为这一次合并交代一句（比如「这次只跑单元测试」），只能去改提示词页，影响以后每一次。
- 提示词页编辑的是模板本身，变量写成 `{{target}}` 这样的文字，和普通文字一样能被删掉半截。

用户一般不改代入的内容，关心的是整体结构和自己要补充的话。

### 目标

这些弹层里的提示词显示成「模板 + 变量标签」：一眼看清结构，代入的内容收在标签里，要改时就地展开成文字。合并和 Rebase 也能为这一次改提示词。提示词页的编辑框用同样的标签显示变量。

### 功能与交互

#### 弹层里的提示词编辑器

用在合并弹层、Rebase 弹层和新建会话弹层（所有带内容的模板，含快速返工按「更多设置」展开之后）。新建会话选「空白」、或规划模板开着 plan mode 时草稿是空的，没有变量，就是一个普通编辑框。

**显示**

- 模板文字照常显示、照常能改：光标、选择、中文输入、粘贴都和普通编辑框一样。粘贴只进纯文字。
- 每一处代入的内容显示成一个变量标签，写变量名（如 `target`），灰色细框。值是空的标签是虚线框，写「空」。多行的长值（如验证报告）单独占一行时，显示成一块：变量名、字数和行数、第一行。
- 编辑框上方有两个切换：
  - 「标签：名称 | 值」。切到「值」时，没展开的标签直接写它的值（长路径只留末尾），读起来就是成句的话。默认「名称」，浏览器记住上次的选择。
  - 「编辑 | 全文」。「全文」只读地显示发出去的原文，一字不差。
- 字号和现在的输入框一样，手机上不会因为点进去而放大页面。

**看提示**

- 点标签（键盘聚焦后按回车或空格也行）弹出提示：变量名、它在这条提示词里出现几次、它是什么（变量的说明，和提示词页变量表的说明一致）、代入的值（最多约 6 行，更长的在框内滚动）、字数和行数，以及「展开改写」「复制值」两个按钮。值为空时写「空：发出去时这里什么都没有」，按钮写「展开，在这里写」。
- 宽的时候提示挂在标签下方；弹层宽度不到 480 像素（手机）时贴在弹层底部，不挡住正在读的那一行。按 Esc、点别处或 × 关闭。

**展开与改写**

- 按「展开改写」，标签就地换成它的值，成为可以改的文字，前面带一个小标签写着变量名和「收起」。只展开、不改，不算改动。
- 改过的那段文字铺琥珀色底（Vibench 里「你动过的地方」的颜色），小标签变成「已改 · 还原」：点它恢复成原来的值并收回成标签。没改过的展开可以点「收起」。
- 每一处单独展开、单独改。改了一处而同一个变量在别处还是原值时，编辑框下方提示「`target` 还有 8 处仍是 master」，按「其余 8 处也改成 develop」一起换掉。只对单行的值提供这个按钮。
- 标签是一个整体：光标走到它跟前一步跨过去，退格一次删掉整个标签，撤销能找回来。删掉的标签发出去时那里就没有这个值。

**底部状态与发送**

- 状态行：没改时写原来的那句（合并：「没有改动：按提示词页的合并提示词发送。」）；改了写改了什么（「改了提示词的文字，改了 1 处变量。发出去的是你改过的全文。」）和「全部还原」。
- 改完之后编辑框不能是空的或只有空白，否则开始按钮不能按，状态行写原因。
- 合并、Rebase：没改动时和现在完全一样。改了就发出编辑器里的全文，一字不改地交给 Agent。只影响这一次，提示词页的模板不变。合并选了「排队」时，改过的提示词跟着排队，轮到时照样发出。
- 新建会话：和现在一样，发出去的就是编辑器里的全文。
- 合并和 Rebase 弹层的说明改成：发给新会话的第一条消息，可以只为这一次修改；要改以后每一次的，去「提示词」页。

**新建会话的草稿（现有行为保持）**

- 刷新页面后草稿还在，连同标签、展开和改动。升级前存下的草稿照纯文字载入，没有标签。
- 换模板、拨设计 skill 开关、拨规划的 plan mode 开关时：草稿没改过（只展开不算改过）就整份换掉；改过就先问，和现在一样。
- 快速返工照旧：折起时只有「这次要改什么」那个框，不显示草稿；按「更多设置」展开后，草稿（写了问题的话已接在 `Problems:` 下面）出现在这个编辑器里。

#### 时间线上标出「你改过」

改过的合并、Rebase 第一条消息，时间线那一行（Server 代发的一行）后面加一个「你改过」的小标签，展开「原文」时看到的是改过的全文。没改的照旧。重试这条会话时标签还在。

#### 提示词页的编辑框

- 编辑的是模板本身，没有代入的值。模板里的 `{{name}}` 显示成同样的变量标签（写名称），也是一个整体：光标跨过、退格整删、撤销找回。没有「展开改写」，也没有「名称 | 值」切换。
- 点标签弹出提示：变量名、说明、在这份模板里出现几次。
- 变量列表点一下照旧插到光标处，插进来就是标签。手打出完整的 `{{target}}` 时它自己变成标签。
- 不认识的变量名（比如打错的 `{{targte}}`）不变成标签，画红色波浪线；保存照旧被拦，说法不变。
- 保存的内容仍是 `{{name}}` 文字，校验规则、预览、离开确认都不变。

### 不做的事

- 弹层里的改动不回写提示词页，也不提供「存为默认」。
- 不做「改一个变量的值，所有出现处自动跟着变」作为默认行为（只有那个一键「其余也改」）。
- 不做段落折叠，不加单独的「补充」框（快速返工已有的问题框保留）。
- 不给不经弹层的代发消息加编辑：自动开的 Code Review 和验证、执行 plan、Reporter、初始会话。
- 执行 plan 弹层、Issue 表单、回复框等其他输入框不换编辑器。
- 不支持粗体、链接等格式；提示词始终是纯文字。

### 验收标准

1. 合并弹层打开后，提示词显示为模板文字加变量标签；`target` 等分支、路径显示为标签，空值是虚线框。
2. 点一个标签出现提示，有说明、值、出现次数、「展开改写」「复制值」；手机宽度下提示贴在弹层底部。
3. 「展开改写」后标签变成可以改的文字；只展开不改时状态行仍是「没有改动」，「收起」能收回。
4. 改了展开的值后那段变琥珀色，小标签变成「已改 · 还原」，「还原」恢复原值并收回。
5. 同一变量改了一处时出现「其余 N 处也改」，按下后全文里这些地方都是新值。
6. 标签可以整个删掉、撤销找回；光标不会停在标签中间。
7. 「标签：值」时没展开的标签写值；刷新后再打开弹层仍是上次的选择。
8. 「全文」显示的就是发出去的原文：不改时和现在的预览一字不差；改了之后与 Agent 收到的第一条消息一字不差。
9. 合并、Rebase 不改时，Agent 收到的第一条消息和现在一样，时间线没有「你改过」。
10. 合并、Rebase 改过时，Agent 收到改过的全文，时间线那一行有「你改过」，重试后仍有；提示词页的模板没变。
11. 合并选「排队」时改过的提示词被保留，轮到时发出的是改过的全文。
12. 把提示词删成空白时开始按钮不能按，并说明原因。
13. 新建会话选「返工」：验证报告显示成一块，`extraRequirements` 为空时是虚线标签；刷新后草稿（含展开和改动）还在。
14. 新建会话在草稿没改过（只展开过）时换模板直接换掉，改过时先问。
15. 快速返工折起时和现在一样；写了问题再按「更多设置」，编辑器里的草稿末尾是 `Problems:` 加写的问题，标签都在。
16. 提示词页的编辑框里 `{{name}}` 显示成标签，点击看说明；从变量列表插入的是标签；打错的变量名有红色波浪线、保存被拦；保存后的内容仍是 `{{name}}` 文字。
17. 手机（iPhone）上：在标签前后打字、中文输入、选择跨过标签、展开后改写都正常。

## Tech Design

### 现状

**提示词怎么拼。** `packages/prompts/src/render.ts` 的 `renderPrompt(content, values)` 一次扫描，用 `VARIABLE` 正则把 `{{name}}` 换成值，值里的花括号不再代入。合并（`sessions/merge.ts` 的 `composeMerge`）、Rebase（`sessions/rebase.ts`）、Code Review（`sessions/review.ts`）、验证（`sessions/verification.ts`），以及新建会话的草稿（`sessions/drafts.ts` 的 `composeDraft`：规划、设计、返工、自己的模板）都只调用一次 `renderPrompt`，没有前后拼接。`Message`（`sessions/message.ts`）是 `{ text, images, origin }`；`composeLaunch`（`index.ts`）把它和会话说明合在一起。

**合并与 Rebase（Server）。**
- 预览：`GET /api/issues/:issueId/merge/preview` → `PromptService.merge`（`apps/server/src/domain/prompts.ts:133`），用 `mergeInput`（`domain/prompt-inputs.ts:135`）和 `launchText` 渲染，返回 `MergePreview { selection, text, target }`。Rebase 对应 `PromptService.rebase`（:145）、`rebaseInput`。
- 开始：`POST /api/issues/:issueId/merge`，body 由 `mergeBody`（`http/schemas.ts:49`，`.strict()`，没有正文字段）校验，进 `SessionService.mergeSelected`（`domain/sessions/service.ts:1893`）。它在开始时重新 `mergeInput` 渲染一次，交给 `prepareAppend`（`domain/sessions/launch.ts:337`）：`sessions.prompt` 存全文，时间线插一条 `messageData(prompt, origin)`（`domain/sessions/writes.ts:40`）的 `user_message`，再发给 Dispatcher。Rebase 是 `rebaseBody`（schemas.ts:52）和 `rebaseSelected`（service.ts:1969），没有排队。
- 排队：主分支被占时合并排队，`QueuePayload` 的 merge 项（`db/schema.ts:969`）只存 `{ selection, auto }`；轮到时 `admitQueued`（service.ts:1584）再调 `mergeSelected`。确认通过时的自动合并也走这里，`selection: null`。
- 重试：`prepareStart`（launch.ts:101）用 `sessions.prompt`，origin 由 `firstMessageOrigin`（launch.ts:414）从第一条 `user_message` 读回，再 `messageData` 插入（launch.ts:146）。
- `origin` 只是 `session_items.data` 这个 JSON 列里的字段（`ItemData`，`domain/session-view.ts:28`），由 `toItemView` 原样带给 Web（`UserMessageItem.origin`，`packages/http/src/sessions.ts:313`）。

**新建会话（Server）。** `POST /api/issues/:issueId/session-templates/:id/render` → `SessionTemplateService.render`（`domain/session-templates.ts:95`），返回 `RenderedTemplate`（`packages/http/src/prompts.ts:129`，设计模板另带 `designTexts: { skills, plain }`）。建会话的 `POST /api/issues/:issueId/sessions` 收 `prompt` 原文（`createSessionBody`，用 `filled('第一条消息')` 只拦空白），`composeManual` 不带 origin。

**Web。**
- `MergeDialog.tsx`、`RebaseDialog.tsx`（`features/worktree/`）每次打开读一次预览（`gcTime: 0`），用只读 `<pre aria-label="合并提示词">` 显示，开始时只发 Agent 配置和 `interrupt`/`queue`/`acknowledgeMainBusy`。
- `NewSessionDialog.tsx`：表单 `NewSessionForm`（`lib/new-session.ts:22`）的 `prompt` 是一个字符串，放在 `Textarea id=${id}-prompt`（「第一条消息」，`autoFocus`）。`templateDraft`、`draftEdited`、`switchedPlanningDraft`、`switchedDesignDraft` 都靠字符串相等判断「用户改没改过」。快速返工折起时只有问题框，`reworkForm` 把问题接到草稿末尾，`unfold()` 把它并进 `form.prompt`。
- 刷新前交接草稿：`useReloadDraft` / `useHandedOverDraft`（`app/use-reload-draft.ts`），存在 `sessionStorage` 的 `vibench:reload-drafts`，新建会话的键是 `new-session:<issueId>`，由 `keptNewSession`（new-session.ts:239）认，认不出的形状直接丢掉。交接发生在版本更替时，所以旧代码写、新代码读。
- 提示词页：`PromptTextarea`、`useVariableInsert`（绑在 `HTMLTextAreaElement` 上，调用 `lib/prompts.ts` 的 `insertVariable`）、`VariableList`、`Preview`，都在 `features/prompts/prompt-fields.tsx`；`PromptEditor.tsx`、`TemplateEditor.tsx` 用它们，内容模型是一个字符串，校验是 `checkPrompt` / `checkTemplate`。
- 时间线：`features/timeline/entries.tsx` 的 `ServerMessageEntry`（:219）画带 origin 的消息，一行说明（`lib/labels.ts` 的 `serverMessageLine`）加「原文」展开。
- 没有任何编辑器库；路由、Markdown、表单坞都用 `React.lazy` 分包。托管 Web 是同一份源码另行构建，CSP `script-src 'self'`、不允许 eval，`style-src` 允许 `'unsafe-inline'`（`apps/web/build/web-build.ts`）。

### 方案

Server 渲染提示词时，除了全文再给出「分段」：哪些是模板文字、哪些是哪个变量代入的值，拼起来与全文一字不差。Web 用 CodeMirror 6 做编辑器，文档内容始终就是要发出去的全文，变量代入的那几段用不可进入的标签盖住；展开就是把盖子拿掉，值的文字本来就在文档里。合并、Rebase 改过之后把全文作为 `prompt` 发给 Server，Server 原样发出、origin 照旧，在时间线条目上加 `edited`。提示词页用同一个编辑器的模板模式，`{{name}}` 文字盖成标签，内容模型不变。

关键决策：

1. **分段由 Server 给，Web 只拼接。** 在 `render.ts` 加 `renderSegments`，与 `renderPrompt` 同一个正则、同一次扫描，`renderPrompt` 改成拼接它的结果，两者不可能不一致。否决：Web 拿全文自己找变量（值和模板文字分不开）；Web 自己代入变量（违反「预览由 Server 渲染，Web 不自己代入」，Web 也没有这些值）。
2. **编辑器的文档就是全文，标签是盖在值上的区间。** 标签存在 CodeMirror 的 `StateField` 里，随每次修改映射位置；没展开的区间用 `Decoration.replace` 的 widget 显示，并登记进 `EditorView.atomicRanges`，所以光标跨过、删除整删、撤销找回都是 CodeMirror 自带的行为。展开只改区间的 `expanded` 标记，不动文字；「改过」就是区间里的文字不等于原值。好处：要发出去的永远是 `state.doc.toString()`，「全文」和「改没改」都不用再算；只展开不改时全文不变，现有按字符串比较的逻辑（`draftEdited` 等）继续成立。否决：文档里放占位符、发送时再代入（两套表示，「全文」要另算，展开时要换文字）。
3. **CodeMirror 6**（`@codemirror/state`、`@codemirror/view`、`@codemirror/commands`，MIT，与 AGPL 兼容），弹层和提示词页用 `React.lazy` 加载。否决：手写 contenteditable（原子块、撤销、输入法、粘贴的边角太多）；ProseMirror / Tiptap、Lexical（富文本模型更重，而结果只是纯文字）；textarea 加底层高亮（值的文字藏不起来，即设计稿的方案 B）。
4. **改过的合并、Rebase：`prompt` 字段 + 条目上的 `edited`。** body 加可选的 `prompt`；`MergeInput` / `RebaseInput` 加 `edit`，`composeMerge` / `composeRebase` 有 `edit` 时返回 `{ text: edit, origin: 'merge', edited: edit !== 渲染结果 }`，所以「origin 和文字一起由 `composeLaunch` 给出」的规矩不变。`edited` 存在 `user_message` 的 JSON 里，不用迁移；重试从第一条条目读回；排队时 `prompt` 跟着 `QueuePayload` 走。否决：新的 origin 值 `merge_edited`（打破「origin 表示是谁、用的哪个提示词」，`report-decision.ts:65` 等处按 origin 判断来源，标签映射也要加两份）；在 `sessions` 表加列（要迁移，换来的只是一个标记）。
5. **Web 只在全文与预览不同时才带 `prompt`。** 没改就和现在走同一条路，开始时 Server 重新渲染（值可能在打开弹层后变了，例如换了会话）。
6. **新建会话的表单保留 `prompt: string`，另加 `tags`。** 发送、校验、`reworkForm`、`draftEdited` 都继续用字符串；`tags` 只给编辑器显示用。
7. **提示词页用模板模式。** 标签由正则从 `{{name}}` 文字算出（CodeMirror 的 `MatchDecorator`），认识的变量盖成标签，不认识的画波浪线；没有展开。保存、离开确认、校验仍是对字符串。

### 数据变动

无数据库迁移：两处新字段都在已有的 JSON 列里。

- **`packages/http`**
  - 新类型 `PromptSegment = { text: string } | { variable: string; value: string }`（`prompts.ts`）。
  - `MergePreview`、`RebasePreview`（`worktrees.ts`）加 `segments: PromptSegment[]`、`variables: PromptVariable[]`。
  - `RenderedTemplate` 加 `segments: PromptSegment[]`、`variables: PromptVariable[]`，设计模板另加 `designSegments?: { skills: PromptSegment[]; plain: PromptSegment[] }`。
  - `MergeIssueInput`、`RebaseIssueInput` 加 `prompt?: string`：这一次要发的全文，原样发出。
  - `UserMessageItem` 加 `edited?: boolean`：用户在弹层里改过 Server 拼的这条消息。
- **`packages/prompts`**：`Message` 加 `segments?: PromptSegment[]`、`edited?: boolean`；`MergeInput`、`RebaseInput` 加 `edit?: string`；`Draft`（drafts.ts）加 `segments`、`designSegments`。
- **Server**：`ItemData` 的 `user_message` 加 `edited?: true`；`QueuePayload` 的 merge 项加 `prompt?: string`（旧的排队项没有它，照旧渲染）。
- **Web**：
  - 新建会话交接草稿的形状从 `{ name, title, prompt, …, planMode? }` 扩成再带 `tags?: PromptTag[]`。`keptNewSession` 两种都认；`tags` 不合法（越界、重叠、不是对象）就丢掉 `tags`、保留文字。回滚到旧版本时多出的 `tags` 被旧代码忽略，草稿仍按文字载入。
  - 「标签：名称 | 值」的选择存在 localStorage（经 `app/runtime.ts` 的 `localStorageOf()`），键 `vibench:prompt-tag-labels`，读写失败当作「名称」。
- **`API_VERSION` 加一**，`apps/server/src/http/api-contract.ts` 末尾加这一版的条目（预览的新字段、两个 body 的 `prompt`、`UserMessageItem.edited`），在根目录运行 `pnpm api:contract --record --base HEAD`。

### 逻辑变动

**`packages/prompts`**
- `render.ts`：加 `renderSegments(content, values): PromptSegment[]`，逻辑同 `renderPrompt`：有值的名字出一个变量段（null 记成 `''`），没有值的名字原样留作文字；相邻的文字段合并。`renderPrompt` 改成把它的结果拼起来。
- `sessions/merge.ts`、`rebase.ts`：用 `renderSegments` 得到段和全文；有 `edit` 时文字是 `edit`、`segments` 不给、`edited` 为 `edit !== 全文`。
- `sessions/review.ts`、`verification.ts`：返回值带 `segments`。
- `sessions/drafts.ts`：`composeDraft` 的各分支带 `segments`；设计的两份各带一份（`designSegments`）。
- `index.ts`：导出 `renderSegments`。

**`packages/http`**：上面「数据变动」列的类型。按根目录规矩，这个包的改动单独提交，提交说明写原因。

**`apps/server`**
- `http/schemas.ts`：`mergeBody`、`rebaseBody` 加 `prompt: filled('提示词').optional()`，只拦空白，不裁剪。
- `domain/prompts.ts`：`launchText` 旁边加一个返回整个 `Message` 的版本；`merge()` / `rebase()` 返回 `segments` 和 `variables`（`CATALOG.merge.variables` / `CATALOG.rebase.variables`）。
- `domain/session-templates.ts`：`render` 带上 `segments`、`variables`（规划、返工、自己的模板用 `TEMPLATE_VARIABLES`，设计用 `CATALOG.design.variables`，验证和 Code Review 用各自 `CATALOG` 的），设计另带 `designSegments`。
- `domain/sessions/service.ts`：
  - `mergeSelected`：`message = { ...mergeInput(...), edit: input.prompt }`；`queueMerge` 把 `input.prompt` 存进 payload；`admitQueued` 的 merge 分支把 `payload.prompt` 交回去。
  - `rebaseSelected`：同样把 `input.prompt` 交给 `rebaseInput` 的结果。
  - 改掉 service.ts:1920 和 prompts.ts:130 附近「预览与发出的一字不差」的注释：没改时仍成立，改过时发的是用户的版本。
- `domain/sessions/writes.ts`：`messageData(text, origin, edited?)`，`edited` 为真时写 `edited: true`。
- `domain/sessions/launch.ts`：`prepareAppend` 把 `first.edited` 传给 `messageData`；`firstMessageOrigin` 改成同时读回 `edited`（例如改名 `firstMessageMark`），重试（:102、:146）带上它。
- `domain/session-view.ts`：`ItemData` 加 `edited`。`toItemView` 原样展开 `data`，不用改。
- `http/api-contract.ts`、`packages/connection/src/version.ts`：见上。

**`apps/web`**
- **依赖**：在 `apps/web` 里 `pnpm add @codemirror/state @codemirror/view @codemirror/commands`。确认构建收集的第三方许可（`vite.config.ts` 的 licences 设置）里有它们。
- **`lib/prompt-draft.ts`（新，纯函数）**
  - 类型 `PromptTag { from; to; name; value; expanded }`、`PromptDraft { text; tags }`。
  - `draftFromSegments(segments)`：拼出全文和每段变量的区间。
  - `tagEdited(draft, tag)`、`draftSummary(draft, original)` → `{ changed, textChanged, editedTags }`，供状态行用：`textChanged` 比较的是把各标签区间换成占位符之后的骨架。
  - `othersStillDefault(draft, tag)`、`applyValueToOthers(draft, name, value)`：「其余 N 处也改」。只对不含换行的值。
  - `tagLabel(tag, mode)`：「值」模式下的截断规则，长路径留末尾。
  - `keptPromptTags(unknown)`：交接时认 `tags`。
- **`features/prompt-text/`（新目录，避开 `features/prompts/PromptEditor.tsx` 重名）**
  - `codemirror/tags.ts`：`StateField<PromptTag[]>`，位置用 `ChangeDesc.mapPos` 映射，区间两端对插入的归属（例如展开后在值的末尾打字算进区间）要定下并测；被整个删掉的区间移除。用 `StateEffect` 实现展开、收起、还原（还原是把区间文字换回原值再收起）。由它提供 `Decoration.replace` widget 和 `EditorView.atomicRanges`；展开的区间用 `Decoration.mark`（改过的另一个 class）。
  - `codemirror/template-tags.ts`：模板模式，`MatchDecorator` 按 `VARIABLE` 正则把认识的 `{{name}}` 盖成 widget 并登记为原子区间，不认识的加波浪线 mark。
  - `codemirror/theme.ts`：`EditorView.theme`，颜色只用 `index.css` 的 CSS 变量（标签用 `input` 细框和 `secondary` 底，空值虚线，展开后的值用 `accent` 底，改过用 `hand`），字号 16px，与 `Textarea` 一致。
  - `TagWidget`（`WidgetType`）：渲染 `<span role="button" tabindex="0" aria-label="变量 target，点开看提示">`，mono，2px 圆角；段落型值（区间正好是整行、值有换行或超过 120 字）画成一块：名字、字数行数、首行。
  - `SessionPromptEditor.tsx`：弹层用，参数 `{ segments, variables, value: PromptDraft, onChange, label, autoFocus }`。内部是 CodeMirror（history、粘贴只取纯文字），上方工具条「标签：名称 | 值」「编辑 | 全文」，下方「其余也改」的提示。`value` 只在挂载时读入，之后由编辑器回报，父组件持有最新值，所以 Suspense 重新挂载不丢（核对清单 R9）。
  - `TemplateTextEditor.tsx`：提示词页用，参数 `{ content, variables, onChange, invalid, readOnly, label }`，向外暴露 `insert(name)`。
  - `TagHint.tsx`：点标签时的提示。宽时用 `components/ui/popover.tsx` 的 `Popover` + `PopoverAnchor`（anchor 指向 widget 的 DOM）；容器宽度小于 480px 时在弹层底部画一块贴底面板。参照 `components/DeadLink.tsx` 的焦点处理（`onOpenAutoFocus` 里 `preventDefault`）。
  - `index.ts`：用 `React.lazy` 导出两个编辑器。Suspense 的占位是同样外框里的只读全文（弹层）或只读模板文字（提示词页），加载前后不跳。
- **`features/worktree/MergeDialog.tsx`、`RebaseDialog.tsx`**
  - `<pre>` 换成 `SessionPromptEditor`，初值 `draftFromSegments(preview.segments)`，`label` 仍是「合并提示词」「rebase 提示词」（故事和测试按它找）。
  - 开始时 `draft.text !== preview.text` 才带 `prompt: draft.text`；`isBlank(draft.text)` 时开始按钮不能按，状态行写「提示词不能为空或只有空白」。
  - 说明文字改成可以只为这一次修改，要改以后的去提示词页。
- **`features/session/NewSessionDialog.tsx`、`lib/new-session.ts`**
  - `NewSessionForm` 加 `tags: PromptTag[]`。`templateDraft` 由 `rendered.segments` 填 `prompt` 和 `tags`；规划开着 plan mode 时两者都空。
  - `switchedPlanningDraft`、`switchedDesignDraft` 换文字时一并换 `tags`（设计用 `designSegments` 里对应的一份）。
  - `reworkForm`、`unfold()` 只在文字末尾追加，`tags` 原样保留。
  - `keptNewSession` 认 `tags`（`keptPromptTags`）。
  - 第一条消息的 `Textarea` 换成 `SessionPromptEditor`，`aria-label="第一条消息"` 和 `autoFocus` 落在 CodeMirror 的 contentDOM 上（`EditorView.contentAttributes`），`session-landing.test.tsx` 按标签找它、断言焦点。「空白」模板和没有段的草稿 `segments` 为空，编辑器就是普通编辑框。
- **`features/prompts/`**：`prompt-fields.tsx` 的 `PromptTextarea` 换成 `TemplateTextEditor`；`useVariableInsert` 改成拿编辑器暴露的 `insert(name)`（没聚焦过就插到末尾，规则同 `insertVariable`）。`VariableList` 的 `onMouseDown` 阻止失焦照旧有效。`PromptEditor.tsx`、`TemplateEditor.tsx` 把 `variables` 传给编辑器，供提示用。
- **`features/timeline/entries.tsx`**：`ServerMessageEntry` 在 `item.edited` 时，说明行后加一个「你改过」小标签（DESIGN.md 的 tag，照 `WorktreeBadge` 的样子：说的是这条消息的一个事实，不是状态，所以不用 plate，也不是灯），「原文」标题从「发给 Agent 的原文（Server 拼的）」换成「发给 Agent 的原文（你改过）」。
- **Storybook 假 Server**（核对清单 R1）：
  - `fake-server/worktrees.ts` 的两个预览带上 `segments`、`variables`；`mergeIssue`、`rebaseIssue` 记下 `prompt`。
  - `fake-server/session-templates.ts` 的渲染带上 `segments`、`variables`、`designSegments`。
  - 找一个有合并会话的场景，给合并的第一条消息加 `edited: true`，让「你改过」在故事里看得到。

**文档**（同一个提交里改）
- `kb/docs/agent-messages.md`：合并、Rebase 两行写明可以在弹层里只为这一次改，改过的原样发出，origin 不变，条目带 `edited`。
- `kb/docs/server-api.md`：合并、Rebase 的预览与 body、模板渲染的新字段、`UserMessageItem.edited`、排队的合并带着改过的提示词。
- `kb/docs/web/devices-and-worktrees.md`（合并、Rebase 弹层两段）、`kb/docs/web/workbench.md`（新建会话；代发消息的「你改过」）、`kb/docs/web/prompts.md`（编辑框的标签）、`kb/docs/web/data.md`（交接草稿的新形状）。
- `kb/docs/glossary.md`：变量标签、展开改写、你改过。
- `apps/web/DESIGN.md`「Components」：变量标签的样子和用法（标签不是牌子，不用黑色；改过用 `hand`）。

### 实施步骤

- [x] 1. `packages/prompts`：先写测试（`renderSegments` 拼回去等于 `renderPrompt`，放进 `verbatim.property.test.ts` 的随机输入里；值里的 `{{x}}` 是值段的一部分；没有值的名字留作文字；合并、Rebase 带 `edit` 时文字原样、`edited` 正确；草稿带段），再实现。`pnpm test test/<文件>`。
- [x] 2. `packages/http` 的类型，单独提交。
- [x] 3. Server：预览和模板渲染带段与变量；`prompt` 字段、`edited` 条目、重试读回、排队带上；`API_VERSION` 和合约。先在 `worktree-merge.test.ts`、`worktree-rebase.test.ts`、`session-templates.test.ts` 写用例再改。`agent-messages/` 的快照应当不变（文字没变），变了就是错。
- [x] 4. Web 纯逻辑：`lib/prompt-draft.ts` 和 `lib/new-session.ts` 的改动，先写 `test/prompt-draft.test.ts` 和 `new-session.test.ts`、`version-reload.test.ts` 的新用例。
- [x] 5. 编辑器：先在 iPhone 17 模拟器的 Safari 里试一个最小的 CodeMirror 页面（原子 widget 前后打中文、选择跨过、退格整删），过了再做完整组件；`codemirror/tags.ts` 的映射用 `EditorState` 在 Node 里测（`test/prompt-tags.test.ts`），不需要 DOM。
- [x] 6. 接进合并、Rebase、新建会话三个弹层和假 Server；跑 `merge-start.test.tsx`、`session-landing.test.tsx` 和核心页面故事（`pnpm test:stories`）。
- [x] 7. 提示词页换成模板模式。
- [x] 8. 时间线「你改过」。
- [x] 9. 文档、术语表、DESIGN.md。
- [x] 10. 收尾：`pnpm test --changed`、`pnpm typecheck`；新增了 Web 依赖，按规矩跑 `pnpm test:hosted --changed`；按下节走查。

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 1、13 标签、空值、段落块 | `prompt-draft.test.ts`：合并、返工的段变成标签区间，空值、段落型判断正确；故事里截图看一眼 |
| 2 提示 | dev 组或故事里手动看宽窄两种；手机宽度贴底 |
| 3、4、6 展开、改过、整删、撤销 | `prompt-tags.test.ts`：用 `EditorState` 做展开、在区间里输入、删除整个区间、撤销，断言区间和 `edited` |
| 5 其余也改 | `prompt-draft.test.ts` 的 `applyValueToOthers` |
| 7 名称 / 值 | `prompt-draft.test.ts` 的 `tagLabel`；刷新后保留在 dev 组手动看 |
| 8 全文一字不差 | Server：预览的段拼起来等于预览的 `text`，等于没改时 Agent 收到的第一条消息；Web：`draftFromSegments` 的文字等于 `preview.text` |
| 9、10、11 合并、Rebase 发送与「你改过」 | `worktree-merge.test.ts`、`worktree-rebase.test.ts`：不带 `prompt` 时和现在一样、没有 `edited`；带了就原样发出、条目 `edited: true`、重试仍有、提示词页不变；排队的合并轮到时发改过的全文；空白的 `prompt` 400 |
| 12 空白拦截 | `merge-start.test.tsx` 里清空后按钮不可按 |
| 14 换模板 | `new-session.test.ts`：只展开不改时 `draftEdited` 为假；换设计开关时 `tags` 跟着换 |
| 15 快速返工 | `IssuePage.stories.tsx` 的 `ReworkFromVerdict` 照旧通过；`new-session.test.ts` 里 `reworkForm` 保留 `tags` |
| 16 提示词页 | 模板模式的标签计算在 `prompt-tags.test.ts` 里测；`prompts.test.ts` 的校验不变；页面在 dev 组手动看 |
| 17 手机输入 | 第 5 步的模拟器试验，加上完成后在手机上经托管 Web 试一次；Chromium 验不了 iOS 的输入法（核对清单 R10），报告里写明 |

**对着真实 claude 的走查**（改了 Server 的会话逻辑，用 `pnpm stack`，不用 dev 组，见 `kb/docs/verification-steps.md`）：
- 「worktree 合并（To Merge）」第 1 步（没有冲突），在合并弹层里展开 `target` 不改、再在末尾补一句「这次只跑单元测试」；看 claude 收到的第一条消息与弹层「全文」一字不差，时间线有「你改过」，然后对这条会话重试一次。
- 同一节第 1 步再走一次不做修改，确认和现在一样、没有「你改过」。
- 「worktree rebase 与快进」第 2 步（有自己的提交时 rebase），改一处后开始。
- 「手动验证与 Code Review 模板走查」的「验证和 Code Review 模板的预填」：新建会话选验证模板，展开一个变量改掉，看发出的正文。
- 「排队与自动合并」：主分支被占时合并选「排队」并改过提示词，轮到时发出的是改过的全文。

改动核对清单（`kb/docs/reliability-checklist.md`）要逐项看的：R1（假 Server）、R2（新文件进提交）、R3（测试里的懒加载部件先 import）、R4（合并、新建会话启动失败的路径不变）、R6（手机 Issue 页、Issue 页、Workbench 打开的是同一个弹层）、R7（「你改过」的说法同步进术语表）、R9（编辑器的状态放在 Suspense 之上）、R10（iOS 输入法）。

### 风险与待定

- **iOS Safari 的输入法和选区碰到原子 widget**：这是整个方案最没把握的一点，所以排在第 5 步先试。不行的话，退路是把 widget 改成只读的 `Decoration.mark`（文字可见、不可进入靠 `changeFilter` 挡），代价是标签不再「收起」；到那一步要先问用户。
- **空值的标签是零长度区间**：展开后在里面打字要算进区间，映射的归属要专门测。
- **体积**：三个包合计约 60–80 KB gzip（推测，未测）。懒加载，首页和 Issue 页首屏不变；托管 Web 的离线壳会预缓存这个分包。实现后在构建产物里量一次，写进提交说明。
- **托管 Web 的 CSP**：CodeMirror 运行时插入样式（`style-mod`），要求 `style-src` 允许内联，目前允许；不用 eval。由 `pnpm test:hosted` 验证。
- **Sheet 里的 Popover**：Radix 的 Sheet 有焦点范围，提示框挂在 widget 上、焦点留在编辑器，要试过 `DeadLink` 那种做法在弹层里也行；不行就不用 Portal，直接画在弹层里。
- **排队的改过的合并**：改过的全文是排队那一刻的快照，轮到时里面的值（例如上一条会话的记录文件）可能已经过时。这是用户自己写下的内容，照发不改。
- **`edited` 的判断**：Server 用 `edit !== 当时渲染的全文`。Web 只在与预览不同时才发 `prompt`，所以只有用户真改过才会带上；预览之后值变了、用户又恰好改回原样的情况可以忽略。

### 执行记录（2026-11-19，会话 #2）

- 提交：`cf5fde19`（http、API 65）、`d9286a1a`（prompts、Server、Server 文档）、`cbe2703f`（http 的类型断言补上）、Web 与文档一个提交。
- 体积（`pnpm build` 的产物）：CodeMirror 和两个编辑器共用的分包 281 KB（gzip 92 KB），两个编辑器各自 5.3 KB / 3.7 KB；首页的入口 `index-*.js` 里没有 CodeMirror。比上面「60–80 KB」的推测大。
- 第 10 步：`pnpm test --changed` 除 `apps/server/test/revocation.test.ts`「Server 运行时经 owner socket 改：密码…」在全量并发时超时（10 秒），单独跑通过，这次没改它；`pnpm typecheck`、`pnpm test:stories`、`pnpm test:hosted --changed` 通过。
- 实现中改了的地方：
  - 「其余也改」那一行贴在弹层滚动区的底部（sticky，`-mx-4 -bottom-4` 抵掉 p-4），并给 CodeMirror 加同高的 `scrollMargins`。手机上编辑框比看得到的部分高，提示在框下面会看不到；贴底后又会盖住正在打字的那一行，所以要让光标留在它上面。
  - 编辑器是懒加载的，挂载时的 autoFocus 会抢走用户已经在打字的 name（全量故事里 name 只剩「f」）。改成只在焦点不在任何输入框时才拿（`test/prompt-editor-focus.test.tsx`）。打开弹层的按钮那时还拿着焦点（Radix 的自动聚焦在子组件的 effect 之后），这种情况照拿。
  - 时间线上合并会话的第一条消息通常收在回合卡标题里（`TurnCard`），「你改过」两处都标（`timeline/parts.tsx` 的 `EditedTag`）。
  - 空白和返工没有标签时不显示工具条，就是一个普通的编辑框。
- 第 5 步 iOS 试验（iPhone 17 模拟器的 Safari，XCUITest，`tmp/2026-11-19-prompt-template-editor/ios-uitest/`）：
  - 光标在收起的标签后面打英文，字落在标签外面，标签不变。
  - 标签后面退格，整个标签删掉。
  - 末尾打字正常。
  - **拼音输入法的组字没有验到**：XCUITest 的 `typeText` 绕过输入法直接插入文字；无头模拟器当作接了硬件键盘，软键盘在屏幕外，点不到。留给真机经托管 Web 试一次（验收标准 17）。
- 对着真实 claude 的走查（`pnpm stack`，Claude Sonnet，`tmp/2026-11-19-prompt-template-editor/walkthrough/`：截图 00–22、`check-transcripts.out`、`logs/`）。走查的 agent 走完了五项、没来得及写报告就被停了，结果按 Server 存下的条目和 `check-transcripts` 核对：
  1. Rebase 改过（末尾加「这次 rebase 完只跑单元测试。」）：第一条消息 `origin: rebase`、`edited: true`、已送达，末尾就是那句。
  2. 新建会话选验证模板、改了 `issueTitle`：第一条消息是用户消息（没有 origin），改过的标题原样在里面。
  3. 合并不改：`origin: merge`，没有 `edited`。
  4. 合并改过、claude 没登录导致启动失败、恢复后从头重试：两次的第一条消息都是 `edited: true`、同一段改过的全文，第一次 `failed`、重试 `delivered`。
  5. 主分支被占时排队的合并改过（「排队版：这次只跑单元测试。」）：轮到时发出的是改过的全文，`edited: true`。
  - `check-transcripts --agent claude` 全部通过（53 项），claude 收到的第一条消息与存下的逐字一致。走查 agent 记下的界面问题没有留下报告，截图在归档目录里，没逐张看。
