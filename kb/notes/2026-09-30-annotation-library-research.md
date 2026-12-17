---
created: 2026-09-30
tags:
  - m2
  - plan-review
  - research
---

# 参考项目的批注实现

为 Vibench 的 Plan 审阅页面（Markdown 渲染 plan → 选中一段文字 → 写批注 → 批注列在侧边栏）调研 `/Users/alice/Code/reference-app` 里"输出卡片划词高亮与评论"的实现。调研的是 commit `5aacebe`。那边的实现在 Chrome 扩展 `chrome/` 包里（WXT + React 19 + Tailwind 4），sidepanel 和 History 详情页共用同一套代码；它同时做"高亮"（无评论）和"批注"（有评论），Vibench 只要后者。

那边自己有一份很好的设计文档 `/Users/alice/Code/reference-app/kb/docs/annotations.md`（12 节，含不变量清单），本笔记很多结论来自它加源码核对。另外 `/Users/alice/Code/reference-app/kb/notes/2026-06-25-text-annotator-js-evaluation.md` 是他们早先对同一个库的评估——当时为"程序化模糊高亮引用"评估后**没采用**，两个月后为"用户交互式批注"采用了。Vibench 的需求是后者，和库的定位一致。

## 1. 用了哪些库

`/Users/alice/Code/reference-app/chrome/package.json` 里与批注直接相关的：

| 依赖 | 版本（声明 / 锁定） | 负责什么 |
|---|---|---|
| `@recogito/text-annotator` | `^4.2.5` / 4.2.5 | **核心，第三方**。捕获选区（pointer / selectionchange / contextmenu / 键盘）、把 DOM Range 转成 `{quote, start, end}` 字符偏移并反向"复活"成 Range、内存 store + rbush 空间索引做命中测试、SPANS 渲染器画高亮覆盖层、`scrollIntoView`、`getAnnotationBounds/Rects`、事件 `selectionChanged`。BSD-3，ESM 约 35KB，运行时依赖 `@annotorious/core` 3.8.9、`rbush`、`hotkeys-js`、`nanoevents`、`uuid`、`colord`、`debounce`、`dequal`、`poll`。不依赖 React（官方的 React 弹层包 `text-annotator-react` 他们没用） |
| `streamdown` | `^2.1.0` / 2.1.0 | Markdown 渲染（内部是 react-markdown + marked 按顶层 token 切 block）。选它是为了流式输出，Vibench 不需要 |
| `react-markdown` / `remark-gfm` | `^10.1.0` / `^4.0.1` | streamdown 的底层；Vibench 已有同版本 |
| `marked` | `^17.0.1` | 他们自写的列表切 block 用它 lex，Vibench 不需要 |
| `idb` | `^8.0.3` | IndexedDB 持久化 |
| `lucide-react` | `^0.562.0` | 弹层和列表里的图标 |

**没有**用 floating-ui / Radix Popover：弹层是自写的 `position: absolute` div，坐标自己算。

自己写的部分（都在 `chrome/src/`）：

- `lib/annotations.ts`（366 行）：数据模型 `CardAnnotation`、与库格式互转、按 quote 重新锚定、高亮样式、弹层宽度、评论图标位置、`OutputCardAnnotationLayer` 契约。纯函数，无 DOM。
- `lib/annotation-text.ts`（52 行）：`annotatableText(container)`——用与库同规则的 TreeWalker 取渲染文本。
- `lib/use-text-annotator.ts`（413 行）：单个容器上的 React hook，包住 `createTextAnnotator`，管 draft / view 弹层状态、提交、删除、跳转。
- `lib/use-annotations-controller.ts`（170 行）：页面级状态 + IndexedDB 写队列 + 跨卡片跳转注册表。
- `components/annotations/AnnotationPopup.tsx`（147 行）、`AnnotationsCard.tsx`（83 行）。
- `components/sidepanel/OutputContent.tsx`（152 行）：把 Markdown、覆盖层、评论图标、弹层组装到一个容器里。
- 与流式、性能有关的：`lib/streaming-tail.ts`、`lib/list-blocks.ts`、`lib/rehype-content-position.ts`、`lib/scroll-perf.ts`——Vibench 用不上。
- `lib/keyboard.ts`：IME 安全的 Enter / Escape 判断，弹层的输入框用。
- `lib/share-html-marks.ts`：导出静态 HTML 时把批注烤成 `<mark>`，说明"同一套偏移也能用 mark 包裹法渲染"。

## 2. 选中文字怎么定位

**方式：容器内纯文本的字符偏移 + 原文引用**，不是 DOM Range 序列化，也不是 W3C 的 prefix/suffix 锚点（库里有算 10 个字素 prefix/suffix 的函数 `$e`，只在 W3C 适配器里用，本项目没启用）。

库把选区转成 selector 的核心（`node_modules/@recogito/text-annotator/dist/text-annotator.es.js` 第 74 行附近，变量名是压缩后的）：

```js
// Ye = rangeToSelector：从容器开头到选区起点建一个 Range，
// cloneContents 后删掉 .not-annotatable 子树，剩余 textContent 的长度就是 start
Ye = (e, t, o) => {
  const i = document.createRange(), s = t;
  i.setStart(s, 0), i.setEnd(e.startContainer, e.startOffset);
  const n = se(i).textContent, r = e.toString(), c = n.length || 0, l = c + r.length;
  return { quote: r, start: c, end: l, range: e };
}
```

反向复活（`Xe`）是一个 `SHOW_TEXT` 的 TreeWalker，跳过 `.not-annotatable` 里的文本节点，累加 `textContent.length` 直到落到 `start` / `end`。**复活只看 `start`/`end`，`quote` 完全不参与**——这是他们踩过的最大的坑，所以自己写了 `annotatableText()` 复刻同一条 TreeWalker（`chrome/src/lib/annotation-text.ts`）：

```ts
export function annotatableTextNodes(container: Element): Text[] {
  const walker = container.ownerDocument.createTreeWalker(container, NodeFilter.SHOW_TEXT, (node) =>
    node.parentElement?.closest(`.${NOT_ANNOTATABLE_CLASS}`) ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_ACCEPT,
  );
  ...
}
```

存下来的数据结构（`chrome/src/lib/annotations.ts`）：

```ts
export interface CardAnnotation {
  id: string;
  mode: GenerationMode;       // 属于哪张卡片（Vibench 不需要）
  quote: string;              // 渲染后文本的原样切片
  start: number;              // 容器可标注文本里的字符偏移
  end: number;
  comment: string | null;     // null = 纯高亮
  createdAt: number;
  updatedAt: number;
}
```

**内容变了之后**：两条策略并存。

1. 正文被整个替换（卡片重跑）→ 该卡片的批注**整批作废**（`begin()` 滤掉本卡的），不做迁移。
2. 正文被小改（History 页的原文编辑器改了 markdown、或者渲染方式升级导致文本节点变化）→ 批注保留，**挂载时按 quote 惰性自愈** `reanchorCardAnnotations(annotations, text)`：

```ts
// 逐条：text.slice(start, end) === quote → 原样；
// 否则找 quote 离旧 start 最近的出现位置；
// 再不行把两边空白全折叠后匹配（跨 <li> 的旧 quote 里夹着已不存在的 \n），命中后刷新 quote；
// 仍找不到 → 原样保留 + logger.warn（库会把它画在旧偏移上，可能是错句）
```

只在 annotator 挂载时跑一次（`useTextAnnotator` 的 effect 里，`anno.setAnnotations()` 之前），有变动经 `onReanchor` 合并回列表并重新排序、落库。他们明确"不写批处理迁移"，因为偏移必须对着渲染后的 DOM 算，惰性方案在用户打开时 DOM 天然在场。

对 Vibench 的含义：plan 被 claude 改过之后，只要保留 `quote`，多数批注能靠第 2/3 步找回来；找不到的那条应当显示为"原文已变、无法定位"而不是像他们那样静默留在旧偏移（他们那个选择是因为内容几乎不会变）。

## 3. 选中后怎么弹出

**两段式**：选区释放 → 一个 220px 宽的小条，两个按钮 Highlight / Annotate → 点 Annotate 原地变宽成评论编辑器（textarea + 取消 / 保存）。点已有高亮 → 直接进编辑器（预填评论，多一个删除按钮）。

时序（库 + hook）：

- 库在 `document` 上监听 `pointerdown` / `pointerup` / `contextmenu` / `selectionchange`（10ms 防抖）/ `keyup`，在容器上监听 `selectstart`。`selectionchange` 期间把当前 Range 转成 selector 暂存；`pointerup`（或长按的 `contextmenu`、Shift 键抬起）时若选区非空，就把它**作为一条 annotation 加进自己的 store**（此时已经画出来了）并同步 emit `selectionChanged([annotation])`。
- hook 收到 `selectionChanged`：id 不在已保存列表里 → 弹 `draft`；在 → 弹 `view`（`chrome/src/lib/use-text-annotator.ts`）：

```ts
const positionForSelection = (): AnnotationPopupPosition => {
  const containerRect = el.getBoundingClientRect();
  const selection = document.getSelection();
  if (selection && !selection.isCollapsed && selection.rangeCount > 0) {
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    return { top: rect.bottom - containerRect.top, left: clampLeft(rect.left - containerRect.left, containerRect) };
  }
  return { top: 0, left: 0 };
};
// view 态：点击高亮会让 selection 塌缩，改用库的空间索引
const positionForAnnotation = (id: string) => {
  const bounds = anno.state.store.getAnnotationBounds(id);   // 容器相对坐标
  return { top: bounds.bottom, left: clampLeft(bounds.left, el.getBoundingClientRect()) };
};
```

- 弹层是 `AnnotationPopup`，`position: absolute` 挂在 `relative` 容器里，`top: position.top + 6`，宽度 draft 态 220、编辑态 `annotationEditorWidth(window.innerWidth)` = 60% 视口、夹在 220–500。`clampLeft` 两种状态都按编辑器宽度夹，否则 draft 贴右边时一变宽就顶出容器。
- 弹层根元素带 `not-annotatable` class：库把这类元素里的点击视为"不改变选区"。
- 关闭：`document` 捕获阶段的 `pointerdown` 落在容器外 → 删掉未提交的 draft（`anno.removeAnnotation(draftId)`）、`cancelSelected()`。库自身的 `dismissOnNotAnnotatable` 默认 `NEVER`，所以容器外点击必须自己处理。
- draft 和已保存的视觉区分靠 `style` 回调读 `popupRef`（不读库的 `state.selected`）：draft 灰色虚线下划线无底色，已保存淡黄底 + 黄实线。

**触摸设备**：他们没有任何针对触摸的代码（源码 grep `touch|mobile|coarse` 只有一条注释）。产品是 Chrome 扩展 sidepanel 和扩展页，没在手机上跑过。但库本身有几处对触摸有意义的行为，写在这里供参考（**未经他们验证**）：

- 长按选词触发 `contextmenu` → 库的 `L` 处理器把当前选区提交为 draft 并 `userSelect`，所以 iOS/Android 上长按选完就会 `selectionChanged`。
- 拖手柄调整选区 → `selectionchange` → 库对**已在 store 里**的 draft 调 `updateTarget` 更新偏移。hook 的 `commitDraft` 因此在提交时**重新从库里读 draft**（注释写着 "the user may have adjusted the selection (mobile handlebars) after the popup opened"），而不是用弹出时的快照。
- `pointerup` 距 `pointerdown` < 300ms 时，库用 `poll` 等最多 50ms 看选区是否塌缩来区分"点击"和"选择"。
- 系统的选区菜单（复制 / 查询）会和自绘弹层重叠，这个他们没处理。

## 4. 批注怎么存

- **存在 IndexedDB**（`idb`），不是独立表，而是嵌在 `HistoryRecord.annotations?: CardAnnotation[]`（record 按 URL 做主键，`chrome/src/lib/history.ts`）。字段可选，加字段不升 DB 版本。
- 写入：`patchHistoryRecordAnnotations(url, annotations, runStartedAt)`（`chrome/src/lib/history-db.ts`）单事务读改写，带 `runStartedAt` 做 run 身份守卫——批注锚在某一次生成的文本上，不能落到后来一次生成的 record 里。
- controller（`chrome/src/lib/use-annotations-controller.ts`）：每次变更 = 更新 React state + 入一条 FIFO promise 队列写库，防止乱序完成覆盖。`onChange` 在持久化守卫**之前**触发，因为流式期间还没有 record。
- 一条批注和原文的对应关系就是 §2 的 `{quote, start, end}`，没有别的关联字段；批注和正文放在同一个 record 里，"正文换了批注就作废"由 record 写入时的按卡合并保证。
- 与库格式的转换（`chrome/src/lib/annotations.ts`）：

```ts
export function toRecogitoAnnotation(annotation: CardAnnotation): TextAnnotation {
  return {
    id: annotation.id,
    bodies: annotation.comment === null ? []
      : [{ id: `${annotation.id}#comment`, annotation: annotation.id, purpose: 'commenting', value: annotation.comment }],
    target: { annotation: annotation.id,
              selector: [{ quote: annotation.quote, start: annotation.start, end: annotation.end }] },
  };
}
```

库的模型就是 W3C Web Annotation 的骨架（`bodies` + `target.selector`），但存的是自己的扁平结构，只在进出库时转换。

## 5. 批注在正文里怎么显示、和侧边栏怎么对应

**正文里**：库的 SPANS 渲染器在容器末尾 `appendChild` 一个 `div.r6o-span-highlight-layer`（`position: absolute; inset 0; pointer-events: none; z-index: 1`），每次重绘按每条批注的 `range.getClientRects()` 画若干 `span.r6o-annotation`，内联 `left/top/width/height/background-color/border-bottom`。跨行、跨段的选区就是多个 span。没有序号。有评论的批注末尾额外画一个评论图标——hook 里 `computeCommentMarkers` 取 `store.getAnnotationRects(id)` 的最后一个 rect，`OutputContent` 把它渲染成 absolute 的 `<button>`，点击 `anno.setSelected(id)` 走和点高亮同一条路径弹 view 弹层。`store.onRecalculatePositions` 回调跟随布局变化刷新图标位置。

高亮命中测试不靠 DOM 元素（覆盖层 `pointer-events: none`），库在 `pointerup` 时用 rbush 按容器相对坐标查 `store.getAt(x, y)`——所以高亮下面的链接仍可点。

**"侧边栏"**：不是侧边栏。sidepanel 本来就是一列卡片，`AnnotationsCard` 是其中一张可折叠卡，排在 Context 卡之后、输出卡之前（`chrome/src/components/sidepanel/SidepanelView.tsx` 第 314 行；History 页 `RecordDetail.tsx` 第 140 行同样）。仅有批注时才渲染。列表按 `(卡片顺序, start)` 排序（`sortCardAnnotations`），每条显示斜体的 `“quote”`（2 行截断）+ 评论（3 行截断）。

对应关系是单向的：点列表项 → `jumpTo(annotation)` → 先展开折叠的卡 → 经注册表找到该卡的 scroller → `anno.scrollIntoView(id)`（库自己找最近的可滚动祖先并居中，smooth）。没有"点正文高亮 → 列表项高亮"的反向联动，列表位置也不与原文对齐。

## 6. 手机 / 窄屏

没有专门处理。sidepanel 最窄约 350px，天然是单列，批注列表是流内的一张卡，不存在"右侧栏怎么收"的问题。唯一考虑了窄屏的是弹层宽度公式（60% 视口，下限 220）。`textarea` 用了 `field-sizing: content`（Chrome-only，注释里明说）。所以 Vibench 的手机布局要自己设计，他们那边没有可搬的。

## 7. 高亮与批注的耦合；只要批注要改哪里

耦合点很少，是有意设计的："highlight 就是 `comment: null` 的 annotation，仅 UI 区分"。

- 数据：`CardAnnotation.comment: string | null`。只要批注 → 改成 `comment: string`，去掉 `setCardAnnotationComment(..., null)` 的"清空评论退回纯高亮"语义。
- `AnnotationPopup.tsx`：draft 态的两个按钮 → 去掉 Highlight，`editing` 初值改 true（或干脆没有 draft 小条，选完直接弹编辑器）；`submit()` 里 view 态"清空 = 退回高亮"改成"清空 = 不允许保存 / 等同删除"。
- `OutputContent.tsx`：`onHighlight={() => annotator.commitDraft(null)}` 删掉。
- `use-text-annotator.ts`：`commitDraft(comment: string | null)` 收窄为 `string`；`saveComment` 同理。`annotationHighlightStyle(isDraft)` 保留——它就是批注的视觉。评论图标 `commentMarkers` 可保留（所有批注都有评论，它就是每条批注的点击入口），也可以去掉靠点击高亮本身。
- `AnnotationsCard.tsx`：去掉 `annotation.comment &&` 的条件渲染和 `HighlightsOnly` 故事。
- 库本身没有"高亮 vs 批注"的概念，不用改。

可以直接搬的：`annotation-text.ts`（去掉 `hasPendingLazyBlocks`）、`annotations.ts` 里的类型 / 转换 / `reanchorCardAnnotations` / `annotationHighlightStyle` / `annotationEditorWidth` / `computeCommentMarkers`（去掉 `mode`、`GenerationMode`、`OutputCardAnnotationLayer` 里的流式相关字段）、`use-text-annotator.ts` 的主干（draft/view 状态机、定位、容器外关闭、提交 / 删除 / 跳转）、`AnnotationPopup.tsx`、`keyboard.ts` 的 `isSubmitEnter` / `isCancelEscape`、`tailwind.css` 里对库 CSS 的覆盖。`AnnotationsCard` 可以作为侧边栏列表的起点。

## 8. 渲染层

- 原文是 **Markdown 字符串**，用 streamdown 渲染（`chrome/src/components/markdown/MarkdownStream.tsx`），streamdown 内部是 react-markdown + remark-gfm，外加他们自写的"顶层列表按条目切成扁平 `div.vr-li`"和一个 rehype 插件，都是为流式服务的。
- 批注标记**不注入 React DOM**：库的覆盖层是容器的最后一个子元素，与 Markdown 根元素并列（`chrome/src/components/sidepanel/OutputContent.tsx`）：

```tsx
<div ref={annotator.containerRef} className="relative" onPointerEnter={...}>
  <MarkdownStream className={cn('prose prose-sm max-w-none dark:prose-invert', ...)}>{content}</MarkdownStream>
  {annotator.commentMarkers.map((marker) => <button className={cn(NOT_ANNOTATABLE_CLASS, 'absolute ...')} style={{ top: marker.top, left: marker.left }} />)}
  {popup && <AnnotationPopup key={...} popup={popup} ... />}
  {/* 库在这之后 appendChild 了 div.r6o-span-highlight-layer */}
</div>
```

- 库另有 `CSS_HIGHLIGHTS` 渲染器（CSS Custom Highlight API），他们**明确不用**：源码标注 experimental，每次重绘 `CSS.highlights.clear()` 清全局（多实例互清、也清掉 ⌘F 的查找高亮），且 `::highlight()` 不能 hit-test。
- 库源码里还有第三个 `renderer-inline-markup` 目录（真正包 `<mark>`），本项目没用；他们只在导出静态 HTML 时自己把偏移烤成 `<mark>`（`share-html-marks.ts`），因为导出文件里没有库。
- 库还会给容器加 `r6o-annotatable` class（整份库 CSS 以它为作用域）、`tabindex=-1`；在 `document.body` 上挂 `attributes + childList + subtree` 的 MutationObserver（150ms 防抖，容器外的变动触发全量重绘）、`ResizeObserver`、`window resize`、`document` 捕获阶段 `scroll`（每帧重绘，他们截走换成 150ms 节流，见 `scroll-perf.ts`）。

## 9. 在 Vibench 里复用要注意的坑

按他们踩过的 + 我看源码判断的（后者标了"推测"）：

1. **annotator 容器的 `className` 必须是常量**。库命令式加 `r6o-annotatable`，React 整体重写 `className`，容器上任何会切换的类一翻转就把它抹掉——高亮全部消失但 store 完好。按状态变化的类放到 Markdown 根元素上。他们有测试锁住（`OutputCard.test.tsx`）。
2. **复活只看偏移不看 quote**。任何影响渲染文本的改动（换 Markdown 组件、`<li>` 之间多一个 `\n` 文本节点、Tailwind Typography 加了伪元素以外的内容）都会让存量批注静默错句。必须存 `quote` 并在挂载时 `reanchorCardAnnotations`，Vibench 里 plan 会被 claude 改，这一步是必需的而不是保险。
3. **Markdown 重新渲染时要重建 annotator**。react-markdown 内容变了会替换文本节点，库里复活过的 Range 指向已移除的节点。他们的 hook 只在 `enabled` / `seedVersion` 变化时重建实例，正文变化靠流式尾巴区绕开。Vibench 应把 plan 内容（或它的 hash）放进 effect 依赖 / `seedVersion`，内容变了就 destroy + 重建 + 按 quote 重锚。
4. **React StrictMode**：hook 在 effect 里 create、cleanup 里 `destroy()`，双调用本身没问题；但库 4.2.5 的 `destroy()` 移除 document scroll 监听时**不带 capture 标志**，泄漏一个每帧重绘的监听器。他们用 `captureDocumentScrollListeners`（`scroll-perf.ts`）在创建期间截走注册顺带修掉。Vibench 至少要把这个截流搬过去，否则 StrictMode 下每次挂载多漏一个。
5. **不要注册 `clickAnnotation` handler**：类型声明有第二个 `PointerEvent` 参数，4.2.5 实际不传，handler 一读就抛，同步 emitter 里的异常会中断库自己的 `userSelect`，view 弹层永远打不开。点已有批注一律走 `selectionChanged`。
6. **库 CSS 有全局副作用**（`text-annotator.css`）：`::selection { background: #0080ff2e }` 覆盖全站选区色；`html, body { overscroll-behavior-y: none }`；`.hovered * { cursor: pointer }`；覆盖层 `mix-blend-mode: multiply`。最后一条他们为滚动性能覆盖成 `normal`；对 Vibench 更重要的是**深色模式**下 multiply 叠在深底上会看不见（推测），同样要覆盖。覆盖时用双写类名压过库规则：`.r6o-annotatable .r6o-span-highlight-layer.r6o-span-highlight-layer { mix-blend-mode: normal }`。
7. **`underlineOffset` 别设**：它映射成覆盖 span 的 `padding-bottom`，会把底色块一起撑高；"无底色"只能表达成 `fillOpacity: 0`。
8. **弹层和评论图标必须带 `not-annotatable`**，且 z-index 高于覆盖层（z-index 1）。否则点弹层会被库当作选区变化，draft 被清掉。
9. **容器外点击要自己关弹层**（库默认 `dismissOnNotAnnotatable: 'NEVER'`），他们在 document 捕获阶段监听 `pointerdown`。注意"容器外"要包含侧边栏——点侧边栏跳转时 draft 会被丢掉，这是预期行为。
10. **跨块选区**：偏移是容器全文连续的，跨段落 / 跨列表项的选区没问题，覆盖层按每个 client rect 画 span。但 quote 里会带上块之间的文本节点（比如 react-markdown 输出的 `\n`），空白折叠匹配就是为这个写的。
11. **`selectionChanged` 是同步 emit，重绘是 rAF**：`style` 回调里读 ref 判断 draft 是安全的；提交时要先清 ref 再 `cancelSelected()`，否则重绘看到的还是 draft 样式。
12. **jsdom 没有布局**：他们的组件测试 stub 了 `ResizeObserver` 和 `Range.prototype.getClientRects`，只断言"annotator 指向哪个 DOM"，不断言高亮位置。Vibench 的 Web 用 vitest browser mode（Playwright）跑故事，有真实布局，可以断言弹层出现、覆盖层 span 数量。在故事里模拟选区：`pointerdown` → 设 `document.getSelection()` 的 Range → 等 >10ms（库的 selectionchange 防抖）→ `pointerup`（距 pointerdown 要 ≥300ms，否则库按"点击"处理）。
13. **触摸**（推测，他们没验证）：长按走 `contextmenu`，能出 draft；但系统选区菜单会压住自绘弹层，手机上可能要改成固定在底部的输入条而不是跟随选区的浮层；`onPointerEnter` 按需挂载 annotator 的优化在触摸屏上不成立（没有 hover），Vibench 直接常驻挂载即可。
14. **Tailwind `prose`**：覆盖层按 Range 的 client rect 量，与 `prose` 的 margin / 行高无冲突。但 `prose` 给 `code`、`a` 加的伪元素内容（如反引号）不是文本节点，不计入偏移，也不会被选中——正常。
15. **库大小与依赖树**：`@annotorious/core` + 8 个小依赖，`hotkeys-js` 会在 document 上绑 ⌘A / Shift+方向键；如果 Vibench 页面别处也用快捷键库，注意冲突（推测）。

## 建议在 Vibench 里怎么用

**直接采用的库**

- `@recogito/text-annotator@^4.2.5`（会带上 `@annotorious/core@3.8.9`），用 `renderer: 'SPANS'`。它把最容易写错的部分——选区捕获的各种入口、Range ↔ 偏移、多行 rect 绘制、命中测试、scrollIntoView——都做了，且不碰 React DOM。
- Markdown 继续用 Vibench 已有的 `react-markdown@^10.1.0` + `remark-gfm@^4.0.1`，不引 streamdown。
- 不需要 floating-ui / Popover。

**建议照搬的文件（`/Users/alice/Code/reference-app/chrome/src/` 下）与要改的点**

| 文件 | 搬什么 | 改什么 |
|---|---|---|
| `lib/annotation-text.ts` | `annotatableText` / `annotatableTextNodes` 原样 | 删 `hasPendingLazyBlocks` |
| `lib/annotations.ts` | 类型、`to/fromRecogitoAnnotation`、`reanchorCardAnnotations` 及其 helper、`annotationHighlightStyle`、`annotationEditorWidth`、`computeCommentMarkers`、`sort/upsert/remove` | `comment` 改为必填 `string`；去掉 `mode` / `GenerationMode` / `MODE_ORDER`，排序只按 `start`；`OutputCardAnnotationLayer` 去掉 `enabled`、`registerScroller` 之类的多卡片字段；加上 plan 身份（文件路径 + 内容 hash 或 Server 给的版本号）；`reanchor` 第 4 步"找不到"改成返回 `unresolved` 标记而不是原样保留 |
| `lib/use-text-annotator.ts` | 整个状态机：创建 / 销毁、`style` 回调、`positionForSelection` / `positionForAnnotation` / `clampLeft`、`onSelectionChanged`、`onDocumentPointerDown`、`commitDraft` / `dismissPopup` / `deleteAnnotation` / `saveComment` / `openAnnotation`、`captureDocumentScrollListeners` 的节流 | 删 lazy-block 等待、`mode`、`registerScroller`（单容器不需要注册表，直接暴露 `scrollTo(id)`）；effect 依赖加上 plan 内容的版本，内容变了就重建并重锚；`commitDraft(comment: string)` |
| `lib/scroll-perf.ts` | `captureDocumentScrollListeners`、`createTrailingThrottle` | 其余（`useScrollPointerGuard`、`vr-scrolling`）可不搬 |
| `lib/keyboard.ts` | `isSubmitEnter`、`isCancelEscape`、`isImeComposing` | 无 |
| `components/annotations/AnnotationPopup.tsx` | 结构、定位、`not-annotatable`、textarea 的 `field-sizing` 与高度公式、IME 处理 | 去掉 Highlight 按钮，选完直接进编辑器；改用 Vibench 的 shadcn 组件和色板；`field-sizing: content` 在 Safari 上没有，手机端需要退路 |
| `components/annotations/AnnotationsCard.tsx` | 列表项结构（quote + comment）、`onJump` | 改成右侧栏 / 抽屉；去掉 `mode` 分组；加上"未定位"状态 |
| `components/sidepanel/OutputContent.tsx` | 容器组装方式（`relative` 常量 className、Markdown 根、评论图标、弹层） | 删流式尾巴 effect 和 `engaged` 按需挂载；`MarkdownStream` 换成 react-markdown |
| `assets/tailwind.css` 第 391–399 行 | `mix-blend-mode: normal` 覆盖 | 顺带覆盖库的全局 `::selection`（如果和 Vibench 的选区色冲突） |
| `kb/docs/annotations.md` §1–4、§10 | 设计约束和不变量 | 作为 Vibench 那份文档的底稿 |

**存储与页面结构（Vibench 自己的部分）**

- 批注存 Server（Vibench 的原则是数据全在 Server），数据结构沿用 `{id, quote, start, end, comment, createdAt, updatedAt}` 加 plan 身份；Server 端不需要理解偏移，原样存取即可。
- 桌面：正文 + 右侧栏两列，侧边栏按 `start` 排序，点击 `scrollIntoView`；手机：单列，批注列表放底部抽屉（shadcn Drawer / Sheet），批注输入框考虑固定在视口底部而不是跟随选区（推测，需要真机验证）。
- Storybook 故事至少覆盖：无批注、有批注（含跨段）、draft 弹层、view 弹层、plan 内容变化后一条能重锚一条不能。

**建议放弃的部分**

- `streamdown`、`marked`、`lib/list-blocks.ts`、`components/markdown/ListItemBlock.tsx`、`lib/rehype-content-position.ts`：全是为流式输出服务的。
- `lib/streaming-tail.ts`、`vr-tail` / `vr-streaming` 样式：流式尾巴区。
- `lib/use-annotations-controller.ts` 的 IndexedDB 写队列、run 身份守卫、跨卡跳转注册表：Vibench 单个 plan、走 Server API。
- `lib/share-html-marks.ts`、`lib/card-download.ts`：导出用。
- `OutputContent` 的 `engaged` 按需挂载优化：那是为多卡片 sidepanel 的滚动性能做的，单页面单容器不需要。
- 高亮（无评论）这一整层 UI。
