# Deck 画布

https://claude.ai/artifact/HJNSKBmby4aRzcRc8xZ4Dk （Design 类型，2026-12-10）

- **画成了什么样**：`../../ui/04-deck.md`，画框的表也在那里。
- **为什么这样画**：`../../brainstorm-14.md`（D394 到 D405）。先画了三版（A 工作页的同胞、B Project 一条窄条、C 输入框在中间），用户选了 A，在 A 上改了八轮定稿。

风格和 Coordinator 的工作页一致：`project/coord.css` 是从 `../canvas/project/coord.css` 原样复制的，Deck 自己的样式在 `project/deck.css`（类名带 `dk-`）。A 的规则挂在根上的 `.dk` 下面，按轮次追加在文件末尾，后面的盖前面的。

## 文件

- `src/common.js`：三版共用的假数据（时刻是今天 15:40，Coordinator 和 Q2、F2 沿用工作页画布的故事）和逻辑。开头的 `VARIANT` 由 `build.py` 写进去。
- `src/A.html`：A 的版式。`src/parts/a-*.html` 是 A 自己的几块（Issue 列表和一行、等你处理、Coordinator、总菜单）；`src/parts/` 里别的是三版共用的（输入框、统计、打开的 Issue）和只给 B、C 用的。
- `src/B.html`、`src/C.html`：冻结（`build.py` 的 `FROZEN`），不再生成，画布上留着第一稿。共用的 `deck.css` 改了，它们也会跟着变一点。
- `build.py`：拼成 `project/DeckA.dc.html`（能点），再写 A 的几个起始状态（`A_STATES`，import 它，只换属性）。画布每排左边便签的文字在 `NOTES`。
- `project/canvas.json`：画框的位置。`python3 build.py --index` 会重写它，盖掉在画布上挪过的位置，只在加减画框时用；用之前先读一遍线上的，确认没人挪过。

## 改了怎么发布

1. `python3 build.py`（加减画框时加 `--index`）。
2. 把改动的文件发布到同一个 url，`root` 是这个目录（`project/...`）。发布前看一眼线上的版本，被改过就先读线上的 `canvas.json` 对一下。
3. 同一个提交里改 `../../ui/04-deck.md`。

## 本地看

画布要登录，Design 类型也不让在里面截图检查。`preview.html` 是一个只认 `sc-if`、`sc-for`、`{{路径}}`、`onXxx` 的小渲染页，用同一份 CSS 和数据画出画框（不发布到画布上）：

```
cd kb/docs/coordinator/design/deck
python3 -m http.server 47613 --bind 127.0.0.1
# 打开 http://127.0.0.1:47613/preview.html?file=DeckA&project=vibench&issue=236
```

查询参数就是画框的属性（`project`、`issue`、`tags`、`opts`、`avaOpen`、`inum`、`dark` 等）。看对齐用浏览器量元素的位置，不靠眼睛。浅色界面交给用户之前先截图看一遍层级和对比度。

## 能点的

切 Project、展开「另外 N 个」、折叠分组、打开和关掉 Issue、标「准备做」、关掉和重新打开 Issue、写评论、开工（只出提示，不跳转）、记成 Issue（左栏多出一条）、「选项」、总菜单（外观能换深色）、最近关掉的、最近结束的。开工时选 tinyhost 会演示「开不了」（它在离线的 node 上）。
