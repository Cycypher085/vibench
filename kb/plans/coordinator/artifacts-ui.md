---
created: 2026-12-08
tags:
  - coordinator
  - artifact
  - ui
---

# Artifact 的界面：左栏的 Artifacts、查看器、回复和答题面板上的标签

总 plan 是 [index.md](index.md)，机制和接口在 [artifacts.md](artifacts.md)（后端已合入，API 92）。这一份只写 Web：做哪几处、每处什么样、怎么做、怎么验。依据是 `artifacts.md` 开头「界面交给 Fable 定」一段（用户 2026-12-07 的原话和「必须有的」），其次是 D266–D276、`kb/docs/coordinator/foundation/`、`kb/docs/coordinator/ui/` 的现有画法。不画画布，不等用户看；画布事后照实补。

**状态**：第二版（2026-12-08，rl-att-ui）；实现由 rl-att-web 接手做完（2026-12-08），界面上的字照实现改过一遍（「按时间／按类型」「同一文件之前交的 N 个」「显示其余 N 个」「显示的是交的时候存下的内容」「参考文件」），PRD 别的没动。Neon 审过第一版（`kb/reviews/2026-12-08-rl-att-ui-rev.md`，不通过：2 阻断、6 重要、4 实现细节），这一版逐条处理了，见文末「审阅的处理」。照这一版实现，不再送审；代码审阅对着这一版看。

## PRD

### 背景

Worker 交的文件（plan、设计稿、截图、diff）后端已经收下并存了快照，页面上还看不到：左栏没有 Artifacts，Thread 上只有一行「search-web 交了 A3」，点不开。用户要做判断时仍然得去设备上找文件。

用户对界面的要求（2026-12-07）：在 Coordinator 的页面里看到它产生过的全部 Artifact，看得出各来自哪个 Worker，能按时间或类型分组，方便打开看；侧栏的写法要简洁；不要做复杂，它只是在现有框架上加文件查看。

### 目标

用户不离开 Coordinator 的页面，就能找到任何一个 Artifact 并打开看；正要用它做判断的地方（Worker 的回复、答题面板）一步就能打开。

### 功能与交互

做六处：左栏的 Artifacts、查看器、回复下面的标签、答题面板的材料、文字里的 `A3`、用户的话上的附件点开。每处的显示都从「谁在哪一回合交的」推出来，页面不解析回复的文字。

**1. 左栏第五节 Artifacts**（必须有）

在 Decisions 下面，和别的节一样有小标题、能折起：

```
Artifacts · 9                  按时间 · 按类型
今天
▢ A9 首页设计 A                            5m
   search-web
   ▸ 同一文件之前交的 2 个
▢ A6 首页设计 B                            8m
   search-web
昨天
▢ A2 搜索接口的 plan                        1d
   search-split
▸ 显示其余 3 个
```

- 每条两行：类型图标、ID、标题，右边是多久之前（和左栏别的节一样用 `shortSpan`：`5m`、`1h45m`、`1d`）；第二行是交它的 Worker 的名字。点一条，直接在查看器里打开，没有卡片。
- 小标题带总数：交过的每一次都算，也就是有多少个 `A<n>`。小标题一行的右端是分组的切换「按时间」「按类型」，当前的那个是正文色。默认按时间。折起旧的之后不到 2 条时不显示切换（切了也看不出变化）。
  - 按时间：新的在上；显示出来的这些跨了不止一天时按天分段（今天、昨天、12月5日），只有一天就不写段名。
  - 按类型：页面（HTML）、文档（Markdown）、图片、diff、文本、其他，这个顺序，没有的不写；每类里新的在上。**按类型时全部列出，不截断**：只截最新的几条会把更早交的整类藏掉，用户会以为没有那一类。
- 同一个 Worker、同一个原路径交过几次的，只有最新的一次是一条；它下面一行「同一文件之前交的 2 个」，点了展开成缩进的几条，再点收起（D268）。
- 按时间时先显示最新的 6 条，下面一行「显示其余 N 个」，点了全部显示。N 数的是没显示出来的 Artifact（连折在它们下面的旧的）：显示出来的、折着的、其余的加起来等于小标题的总数。
- 还没有 Artifact：一行灰字「Worker 交的文件会出现在这里」。
- 标题太长：只占一行，超出的省略，鼠标移上去看全（标题和原路径）。
- Coordinator end 之后照样能看、能打开。

**2. 查看器**（必须有）

一个浮在页面上的面板，用 Issue 里看文件的那一个。关掉回到原处：Thread 滚到哪、答题面板开着哪一题、Workers 栏在看哪条 session 都不变，焦点回到点开它的地方。

- 头部：标题和 ID；第二行「search-web 交的 · 今天 14:20 · 显示的是交的时候存下的内容」；第三行原路径（等宽，太长就在任意位置折行）、大小、「第 2 个，共 5 个」。Worker 的名字能点：关掉查看器，Workers 栏进到它的 session。
- 右边的按钮：上一个、下一个（一组不止一个时）、新标签页打开、下载、关闭。键盘左右键切换，Esc 关闭。
- **一组里切换**：从哪里点开，一组就是哪里的那几个。
  - 从左栏：全部 Artifact，按时间新的在前，同一个文件之前交的跟在最新的后面。
  - 从 Worker 回复的标签：那一回合交的。
  - 从答题面板：这一题的材料。
  - 从文字里写的 `A3`：全部 Artifact，停在 A3。
- **按类型显示**：
  - HTML：渲染成页面，放在沙箱里（脚本能跑，碰不到 Vibench 的页面和登录）。
  - Markdown：排好版。里面的图片不加载，只显示它的说明文字；链接在新标签页打开。Artifact 带了文件以后（[artifact-bundles.md](../2026-12-21-worker-questions-and-artifact-loop/artifact-bundles.md)），同组的图片显示、链到同组文件的在查看器里打开，见 `kb/docs/coordinator/ui/02-work.md`「看文件：查看器」。
  - 图片：按窗口大小显示。
  - diff（`.diff`、`.patch`）：等宽，加的行、删的行、区块头各一种颜色。
  - 其余文本（日志、JSON、代码）：等宽原样。
  - 文本类只读开头 1 MB，超过时写明，给「下载完整的文件」。
  - 显示不了的（zip 等二进制、PDF）：写「这种类型的文件在页面里显示不了，可以下载后查看」，给下载。PDF 在本机页面另有头部的「新标签页打开」。
- **快照**：打开的是交的时候存下的那一份。原文件之后改了、删了，Worker 归档了，设备离线，都照常打开，查看器不去问设备，所以没有「已不在原处」「设备离线」这两种样子。
- **读不到**（网络断了、Server 报错）：文本类和托管页面上的全部类型写「读不到这个文件」和「再试一次」；本机页面的图片加载失败同样。本机页面的 HTML 在 `<iframe>` 里，页面分不出它读到没有，读不到时框里是浏览器或 Server 给的错误，和 Issue 的文件现在一样。
- **托管 Web**（`app.vibench.dev`）上同一个查看器，照 Issue 文件现有的规则：内容经隧道读进来；HTML 在沙箱站点上跑，沙箱站点没回应写「页面沙箱打不开」，给再试一次和下载；图片和 HTML 超过 10 MB 写「文件超过 10 MB，只能下载」并给下载（Artifact 最大 16 MB，所以会遇到）；PDF 和别的二进制写「这种类型的文件在页面里显示不了，可以下载后查看」并给下载；没有「新标签页打开」；下载经 service worker，带进度和取消；隧道断了是「读不到这个文件」和再试一次。

**3. Thread：Worker 回复那一行下面的标签**

- 这一回合交了 Artifact 的回复，那一行下面多一行标签：每个是类型图标、ID、标题（太长省略）。最多两个，更多的写「还有 N 个」。点任何一个都打开查看器，一组是这一回合交的；「还有 N 个」打开第三个。
- 交了多少个，Thread 都只多这一组标签。中间栏够宽时是一行；窗口 1024 像素宽时中间栏里只剩约 210 像素，两个带标题的标签放不下，这时折成两三行，每个标签最宽占满一行，标题照样看得到。没交的回复不多行。排着的 Worker 回复同样。
- **交的那次调用不再单独成行**：现在的「search-web 交了 A3」「没交成 Artifact」两种行拿掉（D271：Thread 上没有自己的一行；D276：Thread 上等回合结束）。交的那一刻在左栏和那个 Worker 的 session 里看得到；没交成的在 Worker 的 session 里是一次出错的工具调用。
- 读到了回复、还没读到 Artifact 的清单时（两次读取之间的一瞬）：标签只有 ID 和标题，不能点，清单到了就变成能点的。

**4. 答题面板：「参考文件」一行**

展开的那一题，「影响」下面一行「参考文件」，后面是这一题的 Artifact 标签（接口里叫 `materials`，下文说的「材料」都是它）（全部列出，放不下就折行）。点了打开查看器，一组是这一题的材料，两版设计稿可以左右键来回看；关掉回到面板，选了的、写了的都还在。没有材料就没有这一行。有哪些由 Server 给，页面不自己找。

**5. 文字里写的 `A3` 能点**

Router 的回复、Worker 的回复（展开看全文的地方）、Status、用户的话、Question 的「影响」里写到的 `A3`，是一个链接，点了在查看器里打开，一组是全部 Artifact。没有这个编号的 Artifact（比如文字里的「A4 纸」）照常是文字，没有下划线。

Question 的题目和 options 的文字里写到的不变成链接：option 本身是一个按钮，里面不能再放按钮；它们写到的 Artifact 已经在「参考文件」一行里（Server 找材料时连题目和 options 一起扫）。

**6. 用户的话上的附件点开**

气泡下面的附件方块（rl-att-upload 做的），点了在同一个查看器里打开，一组是这句话的附件；头部是文件名、大小、类型，没有「谁交的」。本机页面原来是新标签页打开，托管页面原来点不开。附件的缩略图、「附件还在送」这些不动。

### 不做的事

这一轮判断之后不做的，和理由：

- **回复里提到的文件（D272 的底线）的界面**：后端照常在查、在记，页面这一轮不显示、不能点。理由：
  - 它不是「必须有的」；Worker 的提示词和 D300 都要求把要看的文件交成 Artifact。
  - 按 D272 的口径，回复里写到的源码路径也都算。要显示就得在每条回复下面再列一串文件，和「Thread 不因文件变长」「侧栏简洁」相反。
  - 读模型只给了路径和文件名，没有类型：查看器要按扩展名再认一遍类型，和 Server 的那一份成了两份规则。
  - 什么时候再拿出来：真实走查（`artifacts.md` 验收标准第 6 条）看到 Worker 经常漏交。到时先给 `CoordinatorReplyFile` 加 `mime`，界面只是在回复那一行多一个「提到 N 个文件」。
- **Worker 的 session 里回合下面的标签**（第一版有，审阅 I6 之后拿掉）：不在必须有的里面。session 里本来就看得到 `submit_artifact` 那次调用，左栏随时能打开。它是全部几处里唯一要把 session、回合号和 Artifact 对起来的地方，换来的只是少点一下。
- **`done` 的 Task 上的证据**：左栏的 Task 现在没有卡片，证据没有地方放；塞进 Task 的行里会让左栏变复杂。证据本身在 Artifacts 里找得到（Worker 的名字写着是哪个 `verify` 交的），在那条回复的标签上也有。等 Task 卡片做的时候一起做。
- **查看器头部的「在 Thread 里看」**：左栏各节现在都还没有这个跳转，跟着那一批一起做。
- **组卡上的材料**：组卡只是提问的记录，答题在面板里。
- **记住分组的选择**：刷新后回到按时间。
- **左栏窄条上的 Artifacts 图标**：窄条还没做。
- **手机**：Coordinator 的页面在窄屏整页拦着；托管 Web 用桌面宽度看。
- **只有占位符的话收成一处**（rl-att-upload 交过来的问题：气泡里是文件名、下面又是方块）：不动。两处说的是同一个文件，但一处是话里的位置、一处是能点开的东西，拿掉哪个都要另想画法。
- 版本、删除、改标题、在查看器里直接回答（D268、D275），照 `artifacts.md`「不做的事」。

### 验收标准

1. 一个 Worker 交了两个 HTML：左栏 Artifacts 多两条，各写着这个 Worker 的名字；Thread 上它那条回复下面有两个标签。Thread 上没有「交了 A1」这样的行。
2. 点左栏的一条：查看器里渲染成页面，头部写着标题、ID、谁交的、什么时候、原路径、「显示的是交的时候存下的内容」。关掉，Thread 的位置没变。
3. 改掉原文件、删掉原文件、把这个 Worker 归档，再打开：还是交的时候的样子。同一个文件再交一次：左栏里新的是一条，旧的折在「同一文件之前交的 1 个」里。
4. 左栏切到「按类型」：按页面、文档、图片等分段，全部列出；切回「按时间」：新的在上，超过 6 条时有「显示其余 N 个」，点了全部显示。
5. Router 替这个 Worker 提 Question：答题面板里那一题有「参考文件」一行，两个标签；点开后左右键在两个之间切换；关掉后面板上选了的还在。
6. Router 的回复里写了 `A1`：能点，打开的是 A1。写了不存在的编号：是普通文字。
7. 交一个 Markdown、一张图片、一个 `.diff`、一个 zip：Markdown 排了版，图片直接显示，diff 着了色，zip 写着显示不了、能下载。
8. 托管 Web 上用桌面宽度打开同一个 Coordinator：HTML 的 Artifact 在沙箱站点上渲染出来，图片和 Markdown 看得到，下载走得通；zip 写着显示不了，不是一屏乱码。
9. 用户的话上的附件点开是查看器，本机页面和托管页面都是。
10. Issue 里看文件的地方（证据、产物、附件、plan 里的引用）和改之前一样，除了本机页面上读不到的图片从破图变成「读不到这个文件」。

## Tech Design

### 方案

读模型已经有全部数据（`CoordinatorDetailVNext.artifacts`、`questions[].materials`、`worker.turn_end` 的 `content.artifacts`、`user.message` 的 `attachments`），接口不改，`API_VERSION` 不加。Web 做三件事：把 `FileViewer` 的弹层从「`issueId` 加 `FileRef`」改成接收文件来源，Coordinator 的文件用它；加一个纯函数模块算左栏的行、分组和各处的标签；几处显示接到 `CoordinatorWorkPage` 上。

关键决定：

1. **查看器就是 Issue 的弹层，不另做一个**。`FileDialog` 的壳、`FileBody`、托管那一支（`hosted-files.tsx`）都复用，只换地址的来源和头部的文字。弹层挂在 `body` 上，用的是应用的样式，不是 Coordinator 页面那套灰度（`.crd`）：照 2026-12-07 的决定「优先复用」，样子等画布。被否决的：在 `.crd` 里另画一个占中间栏的查看器，要重写一遍沙箱、托管、下载。
2. **Markdown 排版和 diff 着色只对 Coordinator 的来源开**（来源上的 `rich`）。Issue 的文件照旧原样显示。
3. **查看器的正文画什么，由一个纯函数定**（`lib/file-view.ts` 的 `bodyOf`）：托管页面上超过 10 MB 的图片和 HTML 是「只能下载」，PDF 和别的二进制是「显示不了」，都不会落到按文本读的那一支（审阅 B1）。对全部来源生效：Issue 的调用方打开查看器之前都先用 `opensInViewer` 过滤，到不了这两支。
4. **标签在回复那一行的下面，不在行尾**。PRD 5.5 和 D271 写的是行尾；中间栏最窄时只有约 210 像素可用，行尾已经有 git 的事实和时间。标签那一组允许折行（`flex-wrap`），每个最宽占满一行。
5. **`submit_artifact` 的 `worker.call` 不画进 Thread**，在 `threadView` 里跳过（成功的、被拒的都跳）。这是撤回后端为了能合入做的最小改动（`BetweenRow` 的「交了 A3」），回到 D271、D276。
6. **查看器开着哪一组，状态放在 `CoordinatorWorkPage`**。Artifact 的清单和打开它的函数经一个 context（`Artifacts`）给到深处的标签和文字里的 `A3`，做法和现有的 `GoQuestion` 一样，三栏和面板不用层层传。附件方块经另一个 context（`OpenFiles`）打开同一个查看器。查看器本身由渲染页面的一方给（一个 `viewer` 属性），因为它要用 runtime 的 `api`。没给 `viewer` 时标签照样画、只是点不开，附件方块照现在的样子。
7. **左栏的行、分组、一组的顺序都在 `lib/` 的纯函数里**，组件只画。
8. **`fileKind` 把 `text/x-diff` 归进文本**。这个类型只有 Coordinator 的文件会有（`apps/server/src/domain/coordinator-files.ts` 的 `coordinatorMime`；Issue 的 `FILE_TYPES` 没扩），所以 Issue 的行为不变；托管的 `hostedPlan` 跟着把它当文本读。

### 数据变动

无。

### 接口变动

HTTP 接口不变。Web 内部新增或改变的形状：

```ts
// features/files/source.ts（新）
export interface ViewedFile {
  name: string;
  mime: string;
  size: number;
  /** 字节在 Server 上；false 时要先问设备（只有 Issue 的大文件）。 */
  stored: boolean;
  path: string | null;
  /** Issue 的产物是第几版；别的没有。 */
  version?: number;
}
export interface FileSource {
  /** React 的 key。 */
  key: string;
  file: ViewedFile;
  /** 原文件：<img>、下载、托管的读取。 */
  url: string;
  /** HTML 当页面看（?view=page）。 */
  pageUrl: string;
  textKey: QueryKey;
  readText: (limit: number) => Promise<{ text: string; cut: boolean }>;
  /** 不给：不问设备，一直是「照交的时候显示」。 */
  state?: { key: QueryKey; read: () => Promise<FileState> };
  /** Markdown 排版、diff 着色。Issue 的来源不开。 */
  rich?: boolean;
}
export function issueSource(issueId: string, file: FileRef): FileSource;
export function coordinatorSource(coordinatorId: string, file: { fileId: string; name: string; mime: string; size: number; path?: string }): FileSource;

// features/files/FileViewer.tsx
export function SourceDialog(props: {
  sources: FileSource[];
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
  notice?: string;
  /** 头部左边写什么；不给就是现在的文件名、大小、类型。 */
  describe?: (index: number) => { title: ReactNode; detail: ReactNode };
}): ReactNode;
// FileDialog、FileGrid、useStanding、opensInViewer 的签名不变，FileDialog 里面改成调 SourceDialog。

// lib/file-view.ts（新，纯函数）
/** 查看器的正文画什么。hosted：托管页面（经隧道读）。 */
export type ViewBody = 'image' | 'page' | 'text' | 'hosted' | 'too_large' | 'unshown';
export function bodyOf(file: { mime: string; size: number }, hosted: boolean): ViewBody;

// lib/api/client.ts（coordinatorFileUrl、coordinatorPageUrl 已经有了，rl-att-upload 加的）
readCoordinatorFileText(id: string, fileId: string, limit: number): Promise<{ text: string; cut: boolean }>;

// lib/coordinator-artifacts.ts（新，纯函数）
export type ArtifactKind = 'page' | 'doc' | 'image' | 'diff' | 'text' | 'other';
export function artifactKind(mime: string): ArtifactKind;
export interface ArtifactRow { artifact: CoordinatorArtifact; older: CoordinatorArtifact[] }
/** 同一个 Worker、同一个路径的归成一条，最新的在外面；各条按最新一次新的在前。 */
export function artifactRows(artifacts: readonly CoordinatorArtifact[]): ArtifactRow[];
/**
 * 左栏画的。by 'time'：只留前 limit 条（null 是全部），跨天时分段；by 'type'：全部，按类型分段。
 * rest：没显示出来的 Artifact 的个数，连折在它们下面的。
 */
export function artifactGroups(
  rows: readonly ArtifactRow[],
  options: { by: 'time' | 'type'; now: Date; limit: number | null },
): { groups: { label: string | null; rows: ArtifactRow[] }[]; rest: number };
/** 查看器从左栏打开时的顺序：各条依次是最新的和它之前交的。 */
export function viewOrder(artifacts: readonly CoordinatorArtifact[]): CoordinatorArtifact[];
/** 'A3' 这样的 ID 对上清单里的；清单里没有的丢掉，顺序照给的。 */
export function artifactsOf(ids: readonly string[], artifacts: readonly CoordinatorArtifact[]): CoordinatorArtifact[];

// lib/diff-lines.ts（新，纯函数）
export function diffLines(text: string): { kind: 'add' | 'del' | 'hunk' | 'meta' | 'plain'; text: string }[];

// features/coordinator/CoordinatorWorkPage.tsx
interface CoordinatorWork { /* 现有的 */ artifacts: readonly CoordinatorArtifact[] }
/** 查看器里的一组：全是 Artifact，或全是一句话的附件。 */
export interface FileView {
  files: readonly (CoordinatorArtifact | CoordinatorAttachment)[];
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
  onWorker: (name: string) => void;
}
interface CoordinatorWorkPageProps { /* 现有的 */ viewer?: (view: FileView) => ReactNode }

// features/coordinator/parts.tsx
export interface ArtifactAccess {
  list: readonly CoordinatorArtifact[];
  /** 打开 Artifact n；among 是它所在的一组（编号），不给就是全部。没有查看器时没有。 */
  open?: (n: number, among?: readonly number[]) => void;
}
export const Artifacts: Context<ArtifactAccess>;

// features/coordinator/MessageFiles.tsx
export const OpenFiles: Context<((files: readonly CoordinatorAttachment[], index: number) => void) | null>;
```

### 风险与待定

- **查看器的样子和 Coordinator 页面不是一套**（应用的样式对 `.crd` 的灰度）。按「优先复用」接受，画布补的时候再定要不要改。
- **被拒的 `submit_artifact` 在 Thread 上看不到了**。Worker 自己看得到拒绝并会在回复里说明（提示词要求的）；用户在它的 session 里看得到那次调用。打断之后迟到的提交只出现在左栏和 session 里，那个回合的回复下面没有它（`artifacts.md`「MCP 实测之后定的」已接受）。
- **Markdown 是 Agent 写的内容**：不渲染原始 HTML（`react-markdown` 默认不渲染，不加 `rehype-raw`），图片不加载，链接用现有的 `ExternalLink`。例外只有 Artifact 带的同组文件：图片按它的 `fileId` 读，链接在查看器里打开（`lib/artifact-bundle.ts`），网上的图片仍不加载。托管页面上不能因此出现指向主机的 `<img>`、`<a>`。
- **「新标签页打开」HTML**（只在本机页面）：新标签页里是同源的地址，靠 Server 的响应头挡着脚本（`apps/server/src/http/file-headers.ts` 的 `Content-Security-Policy: sandbox …`）。两条路由都走 `FileServer.serveFile`，实现时用 curl 对一遍 Coordinator 的路由确实带着这个头（带登录 cookie 和 query 里的版本），记进总结。
- **托管**：Coordinator 的文件经隧道读没有实测过（隧道放行全部 `/api/*`，代码路径和 Issue 的一样，只是地址不同）。实现后用 `pnpm stack up --hosted` 真实看一遍；不为它加新的托管 e2e（那要往主机的库里造 Coordinator 和 Artifact 的行），上线后的冒烟由 rl-att-ship 做。
- **本机页面图片读不到的提示对 Issue 的文件也生效**（`FileBody` 是共用的）：破图变成「读不到这个文件」和再试一次。这是这一轮对 Issue 查看器唯一看得见的变化。
- **两个数**（审阅给了意见后定的）：左栏按时间先显示 6 条；Thread 的标签最多 2 个。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

（这份 plan 的决定是 Fable 按用户 2026-12-07 的授权定的，经 Neon 审阅；上面那一行的「用户」在这里指协调者。）

### 现状

- **左栏** `features/coordinator/LeftColumn.tsx`：四节（Status、Flags、Tasks、Decisions），共用 `Section`（小标题是一个折起的按钮）；行是 `.row`（图标、两行字、右边时间，时间用 `shortSpan`），「已完成 N」是 `.foldrow`，Task 的子行是 `.row.child`。没有卡片，没有窄条。
- **Thread** `features/coordinator/ThreadColumn.tsx`：`Input` 把 `worker.turn_end` 画成一个 `<button class="th-row">`，点了进 Worker 的 session，行尾 `.end` 是 git 和时间。`BetweenRow` 把 `submit_artifact` 的 `worker.call` 画成「交了 A3」或「没交成 Artifact」。用户的话由 `Said` 画，附件是 `MessageFiles`（rl-att-upload，`58cb6b2c`）。摆放在 `lib/coordinator-thread.ts` 的 `threadView`：不在 batch 里、`expects` 为空的 entry 成为块之间的一行。
- **短 ID**：`lib/coordinator-thread.ts` 的 `SHORT_ID` 已经认 `A<n>`，`inlineTokens` 和 `lib/coordinator-markdown.ts` 的 `rehypeRefs` 把它标成引用；`parts.tsx` 的 `ShortRef` 只让 `Q` 能点（经 `GoQuestion`），别的是 `<span class="ref">`（有下划线）。
- **答题面板** `AnswerPanel.tsx` 的 `Unfolded` 用 `QuestionCard.tsx` 的 `QuestionMaterial` 画一题：题目（纯文字）、影响（`Inline`）、options（`children`，每个是 `<button class="opt">`，里面的 `OptionWords` 是纯文字）、建议、「看 … 的回复」。`question.materials` 还没人用。
- **附件方块** `features/coordinator/MessageFiles.tsx`：本机页面是新标签页的链接（HTML 用 `view=page`），托管页面只有缩略图、点不开；地址经 `FileLinks` context 来。
- **页面** `pages/CoordinatorPage.tsx` 从 `overview.detail` 拼 `CoordinatorWork` 交给 `CoordinatorWorkPage`；`detail.artifacts` 还没传。会话里工具调用的展开由它给（`renderCall` → `CallDetail`），查看器照这个做法给。
- **查看器** `features/files/FileViewer.tsx`：`FileGrid`、`Tile`、`FileDialog`、`FileBody`、`TextBody` 都拿 `issueId` 和 `FileRef`，地址来自 `api.fileUrl`、`api.pageUrl`，文字来自 `useFileText`，不在 Server 上的大文件先问 `useFileState`。本机页面：图片是 `<img>`（没有 `onError`），HTML 是 `sandbox="allow-scripts"` 的 `<iframe>`，其余都落到 `TextBody` 的 `<pre>`。托管页面（`artifacts.access.kind === 'tunnel'`）走 `hosted-files.tsx`：`HostedView`、`SandboxedPage`、`PreviewView`、`DownloadButton`，它们只用到 `file` 的 `name`、`mime`、`size`、`stored` 和一个 `url`。`FileBody` 对 `hostedPlan === 'download'` 没有分支（Issue 的调用方事先滤掉了）。`FileDialog` 的调用者：`FileGrid`、`features/plan-review/PlanDocument.tsx`、`features/workbench/PendingAction.tsx`、`features/attachments/IssueAttachments.tsx`、`AttachmentStrip.tsx`。
- **类型**：`lib/files.ts` 的 `fileKind` 把 `text/plain`、`text/markdown`、`application/json`、`text/csv` 算文本，`text/x-diff` 现在落在「其他」。Server 给 Coordinator 的文件把 `.diff`、`.patch` 定成 `text/x-diff`，代码后缀定成 `text/plain`；Artifact 最大 16 MiB，托管的预览上限是 10 MiB。
- **`api`**：`coordinatorFileUrl`、`coordinatorPageUrl` 已有（`58cb6b2c`），Server 的版本闸门对这两条路由收 query 里的版本（`12df64c0`）。读文字的方法只有 Issue 的 `readFileText`。
- **Markdown**：`components/Markdown.tsx`（`react-markdown` 加 `remark-gfm`，链接是 `ExternalLink`）；样式类 `.md` 在 `src/index.css`。
- **故事和假 Server**：`storybook/coordinator/build.ts` 的 `detailOf`、`project.ts` 的 `detailView` 里 `artifacts` 写死是空的；`storybook/fake-server/coordinators.ts` 的两个地址方法只查 `world.fileUrls`，没有读文字的方法；`home-demo.ts`、`work-demo.ts` 里构造 `CoordinatorWork` 的地方没有 `artifacts`。对照测试在 `test/coordinator-fake-contract.test.ts`。
- **托管检查的范围** `apps/e2e/src/hosted-changes.ts`：改 `hosted-files.tsx` 会选中 `hosted-sandbox`；`FileViewer.tsx` 和 `features/coordinator/` 不选。

### 逻辑变动

`apps/web` 的 `.ts`、`.tsx` 用 Edit、Write 改会被 format 钩子重排整个文件：改已有文件一律写脚本做精确替换，新文件可以直接写。

| 位置 | 改什么 |
|---|---|
| `lib/coordinator-artifacts.ts`（新） | 上面「接口变动」的几个纯函数。时间用 `dayLabel` 分段，全部同一天时 `label` 是 `null`。类型用 `artifactKind` 的固定顺序 |
| `lib/diff-lines.ts`（新） | 按行分：`+++`、`---`、`diff `、`index ` 开头的是 `meta`，`@@` 开头是 `hunk`，`+` 是 `add`，`-` 是 `del`，其余 `plain`。各行的 `text` 用 `\n` 接回去等于原文 |
| `lib/files.ts` | `fileKind` 的文本类型加 `text/x-diff` |
| `lib/file-view.ts`（新） | `bodyOf`：托管时 `hostedPlan` 是 `download` 的，图片和页面是 `too_large`，其余 `unshown`；是 `text` 的是 `text`；别的是 `hosted`。本机时按 `fileKind`：图片、页面、文本各是自己，PDF 和其他是 `unshown` |
| `lib/coordinator-thread.ts` | `threadView` 跳过 `kind === 'worker.call' && content.tool === 'submit_artifact'` 的 entry |
| `lib/api/client.ts`、`lib/query-keys.ts` | `readCoordinatorFileText` 和它的 key。和 `readFileText` 共用读取的那一段，不复制 |
| `features/files/source.ts`（新） | `FileSource`、`issueSource`（地址、key 和现在的 `useFileText`、`useFileState` 用的完全一样，缓存不变）、`coordinatorSource`（`stored: true`、不给 `state`、`rich: true`） |
| `features/files/FileViewer.tsx` | `FileDialog` 的内容搬进 `SourceDialog`，`FileDialog` 只把 `files` 变成来源再调它；`FileBody`、`TextBody` 改成拿来源。头部的说明用 `<Dialog.Description asChild><div>`（`describe` 给的内容里有按钮和几行）。`FileBody` 照 `bodyOf` 分支：`too_large` 用 `ONLY_DOWNLOAD.too_large`，`unshown` 写「这种类型的文件在页面里显示不了，可以下载后查看」，两者都给下载（本机是下载的链接，托管是 `DownloadButton`）。本机的 `<img>` 加 `onError`：「读不到这个文件」和「再试一次」（换个计数重挂）。`TextBody` 在 `rich` 时：`text/markdown` 用 `Markdown` 排版（外面 `.md`，图片换成说明文字；传给它的 `components` 是模块顶层的常量），`text/x-diff` 用 `diffLines` 着色，其余照旧 `<pre>`。`Tile`、`FileGrid` 不动 |
| `features/files/hosted-files.tsx` | 各组件的 `file: FileRef` 放宽成 `ViewedFile`，别的不动 |
| `features/coordinator/CoordinatorFileViewer.tsx`（新） | 拿 `coordinatorId` 和 `FileView`，用 `coordinatorSource` 和 `SourceDialog`。Artifact 的 `describe` 给出头部的三行（标题和 ID；谁交的、什么时候、快照；原路径用 `break-all`、大小、第几个）；附件不给 `describe`。引用 runtime，所以只由 `pages/CoordinatorPage.tsx` 引入 |
| `features/coordinator/Artifacts.tsx`（新） | `ArtifactSection`（左栏那一节：小标题、切换、分段、行、「同一文件之前交的 N 个」「显示其余 N 个」）和 `ArtifactChips`（一组标签：给的是 ID 和标题，从 `Artifacts` context 对上清单；`max` 之后写「还有 N 个」；没有 `open` 或清单里没有的画成不能点的） |
| `features/coordinator/LeftColumn.tsx` | 加 `artifacts`、`onArtifact`，在 Decisions 后面放 `ArtifactSection`。`Section` 的小标题右端要能放切换：小标题按钮和切换并排，切换不在按钮里面 |
| `features/coordinator/ThreadColumn.tsx` | `Input` 的 `worker.turn_end`：`content.artifacts` 不为空时，在那个按钮后面加一组 `ArtifactChips`（`max` 2），缩进到和文字对齐。`BetweenRow` 里 `submit_artifact` 的分支删掉 |
| `features/coordinator/QuestionCard.tsx` | `QuestionMaterial` 在「影响」后面画「参考文件」一行（`question.materials` 对得上清单时）。题目、options 不动 |
| `features/coordinator/parts.tsx` | `Artifacts` context；`ShortRef` 对 `A<n>`：清单里有、`open` 也有时是按钮；清单里没有时只是文字，不带 `.ref` |
| `features/coordinator/MessageFiles.tsx` | `OpenFiles` context 有时，方块是按钮，点了打开查看器（一组是这句话的附件）；没有时照现在 |
| `features/coordinator/CoordinatorWorkPage.tsx` | `work.artifacts`；状态 `viewing`（Artifact 记编号不记对象，清单更新了不乱；附件记那一组）；两个 context 的 Provider；`LeftColumn` 的两个属性；`viewing` 不为空且有 `viewer` 时渲染它 |
| `pages/CoordinatorPage.tsx` | `work.artifacts = detail.artifacts`；`viewer={(view) => <CoordinatorFileViewer coordinatorId={id} {...view} />}` |
| `features/coordinator/coordinator.css` | 标签（`.achip`）、那一组（`.th-files`，`flex-wrap`）、段名、切换、类型图标，都在 `.crd` 下面，只用灰度；diff 的颜色在查看器里（应用的样式），用现有的语义色。另给输入框里附件条的按钮方块一条例外：`.crd button { background: none; border: 0 }` 把它的边框和底色盖掉了（rl-att-upload 交过来的） |
| `storybook/coordinator/build.ts`、`project.ts`、`home-demo.ts`、`work-demo.ts` | 造 Artifact 的函数；`detailView` 的 `artifacts` 改成 `work.artifacts`；各处构造 `CoordinatorWork` 的地方补 `artifacts` |
| `storybook/fake-server/coordinators.ts` | `readCoordinatorFileText`；Artifact 的字节照 `fake-server/files.ts` 的做法给（文字、HTML、图片） |
| `storybook/scenes/coordinator-artifacts.ts`（新） | 一个场景：两个 Worker、九个 Artifact（两版 HTML 设计稿、一个 Markdown 的 plan、一张截图、一个 diff、一个 zip、同一个文件交了三次；折起后是 7 条，按时间先显示 6 条和「显示其余 1 个」），一条回复交了三个，一组替 Worker 问的 Question 带两个材料，Router 的回复里写着 `A1` 和一个不存在的编号 |
| `pages/CoordinatorArtifacts.stories.tsx`（新） | 见「测试与验证」 |

### 实施步骤

每步先写测试，见过它失败再实现。

- [x] 纯函数：`coordinator-artifacts.ts`、`diff-lines.ts`、`file-view.ts`、`fileKind` 的 `text/x-diff`、`threadView` 跳过 `submit_artifact`
- [x] 文件来源：`source.ts`，`FileViewer.tsx` 改成 `SourceDialog`，`hosted-files.tsx` 放宽类型。这一步做完 Issue 的故事和 `test/plan-artifact-*.test.tsx` 不改就过
- [x] 正文的分支（`bodyOf`）、图片的 `onError`、`rich` 的两样（Markdown、diff）
- [x] `readCoordinatorFileText`、假 Server 的对应实现、`project.ts` 的 `artifacts`、`coordinator-fake-contract.test.ts` 补 Artifact 的样例
- [x] `CoordinatorFileViewer`，`CoordinatorWorkPage` 的状态、context 和 `viewer`，`CoordinatorPage` 接上
- [x] 左栏的 `ArtifactSection`
- [x] 标签：Thread 的回复行、答题面板的材料；`ShortRef` 的 `A<n>`；删 `BetweenRow` 的分支
- [x] `MessageFiles` 接查看器；`coordinator.css` 的附件条例外
- [x] 场景和故事
- [x] 文档：`kb/docs/coordinator/ui/02-work.md`（左栏第五节、Thread 的表、答题面板）、`ui/README.md`「还没画的」那一条改成做了哪些、没画；`kb/docs/storybook.md` 加故事那一行；`kb/docs/web/follow-ups.md` 里文件查看的那一段提一句来源；`artifacts.md` 开头加指向这一份的链接、勾掉 Web 那一步，验收标准照这份 plan 改写（行尾改成行下面，回复里提到的文件和 Task 的证据标「这一轮不做」）；`index.md` 加链接
- [x] 收尾：根目录 `pnpm test --changed`、`pnpm typecheck`，`apps/web` 里 `pnpm test:stories`，根目录 `pnpm test:hosted --changed`；按 `kb/docs/reliability-checklist.md` 核对
- [x] 真实走查（2026-12-08 rl-att-verify 通过，见 `私有归档·2026-12-08-rl-att-verify.md`；下面的清单），截图放 `tmp/2026-12-07-runtime-layering/rl-att-ui/screenshots/`。rl-att-ui 做了第 1 步的前半，rl-att-web 自查了查看器的 Markdown 和 HTML；其余各步交给验证任务（清单在 `私有归档·2026-12-08-rl-att-ui.md` 的协调者摘要）

### 测试与验证

| 规则 | 测试 |
|---|---|
| `artifactRows`：同一个 Worker 同一个路径的归成一条、最新的在外面；不同 Worker 交同一个路径不归。`artifactGroups`：按时间只有一天时没有段名、跨天时分段、`limit` 和 `rest`；按类型的顺序、不截断 | `test/coordinator-artifacts.test.ts`，例子 |
| 对任何一组 Artifact：每个恰好出现在一条里（`artifact` 或 `older`）；`older` 里的都和它那条同 Worker、同路径、更早；`viewOrder` 是全部的一个排列；按时间时显示出来的各条连它们的 `older`，加上 `rest`，等于总数；按类型时 `rest` 是 0、每条恰好在一段里 | 同一个文件，property test，固定种子 |
| `artifactsOf` 丢掉清单里没有的、保持给的顺序 | 同一个文件，例子 |
| `diffLines`：各种行的归类；对任何文字，各行接回去等于原文 | `test/diff-lines.test.ts`，例子加 property test |
| `fileKind('text/x-diff')` 是文本；别的类型的结果不变 | `test/files.test.ts` |
| `bodyOf`：托管页面上 12 MB 的 PNG 和 HTML 是 `too_large`，zip 和 PDF 是 `unshown`，本机页面的 zip 和 PDF 是 `unshown`；对任何类型和大小，只有 `fileKind` 是文本的才是 `text` | `test/file-view.test.ts`，例子加 property test |
| `threadView`：`submit_artifact` 的 `worker.call`（成功的、被拒的）不产生任何一行；`create_task` 的照旧 | `test/coordinator-thread.test.ts` |
| 假 Server 给的 Artifact、`materials` 和 Server 的形状一致 | `test/coordinator-fake-contract.test.ts` |
| Issue 的查看器行为不变 | 现有的 `IssuePage`、`PlanReviewPage` 故事和 `test/plan-artifact-refs.test.tsx`、`test/plan-artifact-embed.test.tsx` 不改就过 |

故事（`pages/CoordinatorArtifacts.stories.tsx`，走应用的路由和假 Server）：

1. 左栏：九个 Artifact 先显示 6 条和「显示其余 1 个」；切到类型是全部、再切回；展开「同一文件之前交的 2 个」；长标题只占一行。
2. 打开和关掉：从左栏点一条，头部的三行对得上；左右键走过 HTML、Markdown（排了版）、图片、diff（着了色）、zip（写着显示不了）；Esc 关掉后焦点回到那一条。
3. Thread：回复下面两个标签加「还有 1 个」，点「还有 1 个」打开的是第三个、一组是三个；Thread 上没有「交了」的行；Router 回复里的 `A1` 能点，不存在的编号不是按钮。
4. 答题面板：选了一项，点材料的标签，切到另一个，关掉，选的那一项还在。

真实走查（`pnpm stack`，Sonnet，项目克隆进 stack 的目录，照 `kb/docs/verification-steps.md` 记）：

1. 对 Router 说：开一个 `design` 的 Worker，写两版 HTML 的设计稿和一份 Markdown 说明，都交上来，然后问我选哪版。对应验收标准 1、2、5、6。
2. 让那个 Worker 改一版再交、删掉另一版的原文件，归档它；停掉 Dispatcher 再打开：验收标准 3，和「设备离线照常打开」。
3. 让一个 Worker 交一张截图、一个 `git diff` 出来的 `.diff`、一个 zip：验收标准 7。
4. 带着登录 cookie 和 query 里的版本 `curl -I` Coordinator 的文件地址（`?view=page`），对一遍 `Content-Security-Policy`。
5. 发一句带图片附件的话，点开附件：验收标准 9。
6. `pnpm stack up --hosted`，Chrome 桌面宽度配对后打开同一个 Coordinator：验收标准 8、9；另外断一次隧道，点一个还没打开过的 Artifact（文本类读过一次就不再读），看「读不到这个文件」。
7. Issue 页随手点开一个证据和一个 plan 里的产物引用：验收标准 10。
8. `artifacts.md` 的验收标准里界面上看得到的各条，逐条记结果。

这一期没有改 Server、协议和 Dispatcher；`hosted-files.tsx` 只放宽了类型，仍然照规则跑 `pnpm test:hosted --changed`。

### 审阅的处理

`kb/reviews/2026-12-08-rl-att-ui-rev.md` 的每一条：

| 条 | 处理 |
|---|---|
| B1 托管页面上 10–16 MiB 的图片、HTML 落进按文本读的一支 | 改。正文画什么由 `bodyOf` 定，`too_large` 和 `unshown` 各有一支，有测试 |
| B2 options 里的 `A3` 可点会让按钮套按钮 | 改。题目和 options 里的不变成链接，「参考文件」一行已经列出它们；第 5 处只管已经用 `Rich`、`Inline` 画的文字 |
| I1 不存在的 `A<n>` 还带下划线 | 改。清单里没有的是纯文字 |
| I2 和已合入的 rl-att-upload 对齐 | 改。地址方法用已有的，只加读文字的；补上 `project.ts`、`home-demo.ts`、`work-demo.ts`；附件方块接查看器、附件条的边框例外都做（协调者把这两项交给了这个任务） |
| I3 故事 1 的数对不上 | 改。先显示的条数改成 6，九个 Artifact 折起后 7 条，正好有「显示其余 1 个」 |
| I4 截断藏掉整类、时间写法、切换的条件和数的口径 | 改。按类型不截断；时间用 `shortSpan`；不到 2 条不显示切换；「显示其余 N 个」数的是 Artifact |
| I5 本机页面的图片、HTML 读不到 | 图片改（`onError` 加再试一次）；HTML 照 Issue 的现状不改，PRD 里写明了 |
| I6 范围和窄栏 | Worker 的 session 里回合下面的标签拿掉。diff 着色留着：四十行，diff 没有颜色很难读。窄栏用折行（审阅的方案 A） |
| 两个数 | 6 条；2 个标签 |
| 实现细节 1–4 | 都照做：`Dialog.Description asChild`；路径 `break-all`、`components` 用顶层常量；`turnArtifacts` 随 Worker 的 session 那一处一起没有了，`FileDialog` 的调用者列表改对了；走查第 4、6 步写明了 cookie、版本和「还没打开过的」 |
