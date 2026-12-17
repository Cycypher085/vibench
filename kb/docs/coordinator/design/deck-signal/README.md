# Deck 画布 · 信号楼主题

https://claude.ai/artifact/LwRwBJXPVogpVA2Gp8uxxs （Design 类型，2026-12-10）

- **画成了什么样**：内容、写法、交互以 `../../ui/04-deck.md` 为准，这个主题样子上的不同和画框的表在 `../../ui/04-deck-signal.md`。
- **为什么有它**：`../../brainstorm-15.md`（D406 起）。

和 `../deck/`（工作页主题）是两张画布，互不引用：样式、数据、画框都各管各的。改了那边的内容或交互（`04-deck.md` 变了），这边照着改一遍，两个主题才对得上。

## 文件

- `project/Main.dc.html`：能点的整页，版式、假数据和逻辑都在这一个文件里。属性 `project`、`issue`、`tags`、`opts`、`menuOpen`、`noProjects`、`botSlot` 换起始状态，点过之后以页面里的 state 为准；`shape` 是 `round`（默认，圆角）或 `square`（直角，Web 主界面的形状）。
- `project/{Project,Issue,Menu,Empty,None}.dc.html`：第一排的几种起始状态，import `Main`，只换属性。
- `project/Square*.dc.html`：第二排，和第一排一一对应（`Square` 对 `Main`），多传一个 `shape="square"`。
- `project/signal.css`：样式。开头的 `.vb` 是信号楼方案的颜色（照 `apps/web/src/index.css`），后面是这个主题自己的部件（行、格子、灯、方块、输入框、菜单、抽屉），按轮次追加在末尾，后面的盖前面的。最后一节是直角：根元素带 `sq-edge` 时换掉圆角的变量和各部件的圆角、投影。`Main` 里写在行内的圆角都用这些变量（`--r-row` 等），新加的行内圆角也照这样写，两排才都跟得上。
- `project/canvas.json`：画框的位置和标题。
- `preview.html`：本地看画框用的小渲染页，不发布。

## 改了怎么发布

1. 改 `project/` 里的文件。
2. 发布前先看线上的版本号（`get_artifact`）。如果有人在画布上动过，先读线上的 `canvas.json` 对一下，再用 `publish_files` 发布改动的文件：`as` 是 `project/<文件名>`，`mode` 用 `patch`。
3. 在同一个提交里改 `../../ui/04-deck-signal.md`。如果改的是内容或交互，不只是样子，先改 `04-deck.md`，再把两个主题都照它改。

## 本地看

画布要登录，也不能在里面截图检查。`preview.html` 只认 `sc-if`、`sc-for`、`{{路径}}` 和 `onXxx`，不认 `dc-import`，所以几种起始状态都用 `Main` 加查询参数来看：

```
cd kb/docs/coordinator/design/deck-signal
python3 -m http.server 4688 --bind 127.0.0.1
# 打开 http://127.0.0.1:4688/preview.html?file=Main&project=shop-api&issue=41
```

查询参数就是 `Main` 的属性，看第二排就加 `&shape=square`。`st={...}`（JSON）直接给 state，用来看点开之后的样子，比如 `st={"pickOpen":true}` 是「选 Project」的菜单。浅色界面交给用户之前，先截图看一遍层级和对比度。

## 能点的

切 Project、展开「另外 4 个」（选中的 Project 在里面时自动展开）、折叠分组、打开和关掉 Issue（点蒙着的地方也能关）、标上和去掉「准备做」、「关掉 ⌄」的两项、开工（把 Issue 加成输入框的标签）、选 Project、「选项」、记成 Issue（左栏「其余」最上面多一条）、发出（只出提示；选 tinyhost 出「开不了」的红字）、总菜单、最近关掉的、最近结束的、右栏的表（点一行选中那个 Project）。
