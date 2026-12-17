# 第三轮素材共用的文件

- `lp.css`：配色和部件，取自 Deck 信号楼主题的 `kb/docs/coordinator/design/deck-signal/project/signal.css`（它又取自 `apps/web/src/index.css`），另加落地页的外壳（顶栏、色带、标题、产品框、安装三步）和素材页的 `.mat` 顶栏。和第一轮的 `../shared/base.css` 不是同一份。只有浅色。
- `lp.js`：`LP.ic(name)` 图标、`LP.esc`、`LP.$` / `LP.$$`、`LP.reduced`（减少动态效果），以及 `data-ic` 和 `data-copy`（复制按钮）的接线。
- 注释里不要写 `*/` 这样的路径通配，会提前结束注释、让整个样式表失效。
