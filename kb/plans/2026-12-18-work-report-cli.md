---
created: 2026-12-18
tags:
  - coordinator
  - work-report
  - cli
  - privacy
---

# 命令行出工作报告：让 Agent 在会话里导出

> 状态：定稿，已拆 Task（见「实施步骤」）。人工确认那道关、Coordinator 的 Worker 怎么用上命令行、图怎么画，已定（T107）。文件写到指定目录、不内置上传（D66）。公开版和带内部标题的完整版都能出，默认公开版（D67）。上一份 plan：[工作报告](2026-12-17-work-report/index.md)。

## PRD

### 背景

工作报告现在只能在网页上出：打开报告页，进「准备公开」，点「导出公开版」，得到网页、横版图、竖版图三个文件。用户想在和 Agent 对话时直接说一句「出个报告」，由 Worker 导出并交到他要的地方。

用户原话：

> 我们应该让 CLI 可以使用工作报告功能。这样的话，我们可以随时让一个 Worker 帮我们出报告，并在出完报告后上传到我需要的地方。这就使得该功能变成了我们在 Agent 交流过程中就可以使用的功能。

网页这条路已经在一个 41 个 Task 的真实 Coordinator 上导出成功。这份 plan 在它上面延伸，不重做计算和脱敏。

搬到命令行有一个网页上没有的问题：**网页上「可以放出」的那组标题，没有人逐条放行过。** 一条标题只要改写它的 Agent 没打问号、程序没查出路径或邮箱，就自动归进这一组。网页上这样是安全的，因为人正看着整张列表才点导出。命令行里没有这个人，照搬就成了改写标题的 Agent 自己说了算。

### 目标

Coordinator 里的 Worker，或者会话外经批准的命令行客户端，用一条命令把工作报告导出到指定的目录。默认导出公开版，文件里只有用户本人在网页上确认过的标题。用户明确要求时导出带内部标题的完整版；这一份往不往外发，由用户说了算。

### 功能与交互

#### 1. 谁能用

| 在哪里 | 能出哪个 Coordinator 的报告 |
|---|---|
| Coordinator 里的 Worker 会话 | 只有自己所在的这个 |
| 会话外经批准的命令行客户端 | 这个用户的任意一个，用 `--coordinator` 指定 |

Coordinator 自己（主会话）不直接出，交给一个 Worker。Issue 的会话不能用。

**升级前开的会话恢复后仍然用不了，请让 Coordinator 另开一个 Worker。** 在能用命令行的设备上，升级后新开的 Worker 会拿到连接 Server 的三个变量。同一个 Worker 换新会话也会拿到。恢复原会话沿用打开时保存的启动配置，原来有的仍有，原来没有的不会补发。旧会话里的命令行写明「这个 Worker 是升级前开的，用不了工作报告。让 Coordinator 另开一个 Worker 来出。」Coordinator 的说明里也写上这一点。

#### 2. 命令

```
vibench work-report [--coordinator <ID>] [--json]
vibench work-report export --out <目录> [--with-internal-titles] [--coordinator <ID>] [--no-images] [--json]
```

- **`work-report`** 只看不写：报告的数字（合计工作时间、几个 Agent、任务做完几个、人介入几次、提交几次），多少条标题会放出、多少条不会，以及去网页确认的链接。
- **`work-report export`** 把文件写进 `--out` 的目录，打印每个文件的路径。**不加别的参数就是公开版。**
- **`--with-internal-titles`** 导出带内部标题的完整版，见第 6 节。一次只导出一种，两种都要就运行两次。
- 会话里不写 `--coordinator`，就是自己这个 Coordinator；写了别的会被拒绝。会话外不写时，列出最近的 Coordinator 和它们的 ID，让调用的人选。
- `--no-images` 只出网页，不出两张图。两种报告都能用。

#### 3. 公开版只放出确认过的标题

这是命令行导出公开版时唯一的一道关，规则没有例外。它只管公开版，完整版不看它（第 6 节）。

- **确认只能在网页上做。** 「准备公开」页里新增一块「命令行导出」，写明：「Agent 用命令行导出公开版时，只放出你在这里确认过的标题，别的写成『未公开的任务』。」下面一个按钮：「确认这 30 条可以由命令行公开」。数字是当时「可以放出」那一组的条数。
- **确认是按条记的，记下的是当时的文字。** 标题的文字或它的原文之后改了，这一条的确认作废。
- **新的和改过的不会自动跟上。** 之后新增了 Task 或改了标题，这一块写「有 3 条是新的或改过的，命令行不会放出」，按钮变成「确认这 3 条」。
- **可以收回。** 「不再让命令行公开这些标题」一键清掉全部确认。
- **只有「可以放出」那一组能确认。** 要你看一眼的、没有改写出来的、隐藏了的都不能。
- **命令行只认这份记录。** 没确认过的任务一律写成「未公开的任务」，条和时刻还在。没确认过的角色只显示 Agent 的种类。报告标题没确认过就写「工作报告」。
- **一条都没确认过也能导出。** 图上本来就没有任务标题，只有数字和报告标题。
- **Agent 没有任何办法确认、放行、改标题或隐藏。** 命令行没有这些命令，Worker 也没有这样的工具。

这个动作不并进网页的「导出公开版」按钮。网页导出是人在场的一次动作；这里是同意以后没有人在场时也可以放出，要单独点。

网页自己的导出不变，仍然按「可以放出」那一组来。

#### 4. 导出公开版后看到什么

```
工作报告的公开版已导出到 /Users/me/reports：
  首次小范围发布.html
  首次小范围发布 横版.png（1600 × 900）
  首次小范围发布 竖版.png（1080 × 1440）

41 个任务里 29 个带标题，12 个写成「未公开的任务」：
  9 个的标题用户还没有确认过
  2 个要用户看一眼
  1 个用户隐藏了
要放出更多标题，请用户到这里确认，然后重新导出：
  https://…/coordinators/…/report/publish

文件里只有用户确认过的标题。要公开时用这几个文件，不要自己另写标题。
```

别的情况各有一句话：

| 情况 | 命令行怎么说 |
|---|---|
| 这台 Mac 上没有 Chrome 这类浏览器 | 只导出网页，写明「没有找到可以用来画图的浏览器，两张图没有生成」 |
| 提交读不到（放代码的 Mac 没连上） | 照样导出，写明「提交读不到，文件里没有提交」和原因 |
| 还没开过 Worker | 不导出，写明「还没有可以回放的工作」 |
| Server 版本较旧 | 不导出，写明「Server 版本较旧」 |
| `--out` 的目录不存在或不可写 | 不导出，写明哪个目录、为什么 |

同名文件直接覆盖：再导出一次就是为了换成新的。

#### 5. 公开版的三个文件和网页导出的一样

- 网页文件和网页上导出的是同一个模板、同一份公开数据的转换，断网能打开。
- 两张图是用本机的浏览器在后台打开这个网页文件画出来的，用的就是网页导出那段画图的代码，画法只有一份。尺寸和网页导出的相同。
- 画图时不弹出窗口，不动用户正在用的浏览器和它的登录状态。
- 图没画出来（浏览器卡住、超时）时照样导出网页，写明两张图没有生成和原因，不留下空白的图。

#### 6. 带内部标题的完整版（D67）

用户要一份不打码的报告时用。内容和报告页上看到的一样：Task 的原标题、Worker 的名字、Artifact 的标题、提交的标题、真实的时刻。它和公开版一样是正式的产出，同样是三个文件（网页、横版图、竖版图），同样的尺寸和画法。

- **要显式加 `--with-internal-titles`。** 不加就是公开版。没有配置项、环境变量或别的办法把默认换成完整版。
- **不看确认记录。** 第 3 节那道关只管公开版。完整版不需要用户在网页上确认任何东西，确认过多少条也不改变它的内容。反过来，导出过完整版不等于确认了任何标题，公开版照旧只放出确认过的。两条路不共用规则，以后也不要并。
- **文件名带「含内部标题」**，和公开版的文件放在同一个目录也分得清。
- **往不往外发，听用户的。** 用户明确说要把这一份发出去（比如「不打码，发到某处」），Agent 就照做；用户没说，这一份只放在他指定的本地位置。命令行的输出和 Worker 的说明都这样写，不写成一律不许外传。
- **谁能导出**和公开版一样：Worker 导出自己这个 Coordinator 的，会话外的客户端用 `--coordinator` 指定。
- **Worker 的说明里写明**：只有用户明确要带内部标题、不打码的报告时才加这个参数；这一份要往外发，也得是用户明确说过的。

命令行的输出：

```
带内部标题的工作报告已导出到 /Users/me/reports：
  Vibench 小范围发布（含内部标题）.html
  Vibench 小范围发布（含内部标题）横版.png（1600 × 900）
  Vibench 小范围发布（含内部标题）竖版.png（1080 × 1440）

这几个文件没有打码，里面有内部的 Task 标题、Worker 名字和提交标题。
用户明确说过要把这一份发出去，才能往外发；没说过就只放在他指定的本地位置。
要一份可以直接公开的，去掉 --with-internal-titles 重新导出。
```

#### 7. 文件交到哪里（D66）

命令行把文件写进 `--out` 的目录，到此为止。之后传到哪里由 Agent 用它自己的办法做。Vibench 不内置上传，不托管导出的文件，和上一份 plan 的决定一致。

### 已知的边界

这三条是有意不做的，不是待解决的问题。这个项目里 Agent 之间的限制是约定，不是隔离，不做防绕过的机制。

- **这道关管的是 Vibench 导出的文件，不管 Agent 自己写什么。** Worker 本来就看得到 Task 的标题，它可以自己写一段带内部标题的文字发出去，这拦不住。做到的是导出的文件干净，并在命令行的输出和 Worker 的说明里写明「公开时只用这几个文件，不要自己另写标题」。
- **拿着网页登录身份的 Agent 能点确认。** 用 Agent 专用的通行密钥登录页面做验证的 Agent，和用户一样能点「确认这 30 条可以由命令行公开」。不给它单设一套权限，只在做验证的 Task 里交代一句不要去点。
- **完整版的文件交到 Agent 手里以后，传不传出去靠约定。** 用户明知这一点，仍然选了两种都能出（D67）。做到的是：默认不出，参数名和输出都写明，文件名带「含内部标题」，Worker 的说明里写了要用户明确说过才往外发。不做拦截。

### 不做的事

- 不在命令行里确认、放行、改写、编辑或隐藏标题。
- 不在命令行里触发标题改写。用户打开「准备公开」时网页会改写。
- 不另写一套画图的代码，不在 Server 上画图。
- 不让 Coordinator 的会话用上命令行的其他命令（读 Issue、写评论）。它们有自己的工具。
- 不改网页导出的规则和三个文件的内容。
- 会话里不能出别的 Coordinator 的报告。
- 不内置上传，不托管导出的文件。
- 网页上不加完整版的导出。要看完整的就打开报告页。
- 不为任何一个上传的去处写专门的东西。

### 验收标准

1. Coordinator 里的 Worker 运行 `vibench work-report export --out <目录>`，目录里出现网页和两张图，尺寸是 1600 × 900 和 1080 × 1440。
2. 用户一条都没确认过时，导出的三个文件里没有任何任务标题、角色名和 Coordinator 标题，只有「未公开的任务」和「工作报告」。
3. 用户在网页上确认 N 条后，导出的文件里正好是这 N 条标题。
4. 确认后改了其中一条的文字，或它的 Task 改了名，再导出时这一条变回「未公开的任务」。
5. 确认后新建一个 Task，再导出时它是「未公开的任务」，命令行写明有 1 条没确认过。
6. 在原始数据的每个文字字段放特殊记号，命令行导出的文件里除确认过的标题外一个都找不到。
7. 用命令行客户端的令牌或会话的凭据去调确认、改标题、改写这几个接口，都被拒绝。
8. 同一个 Coordinator、同样的确认，命令行导出的网页和网页上导出的网页里的公开数据相同（网页导出多出的只有没确认过但「可以放出」的标题）。
9. 没有浏览器时只出网页并说明；提交读不到时照样导出并说明。
10. 升级前开的 Worker 运行这条命令，得到的是「让 Coordinator 另开一个 Worker 来出」那句话。
11. 会话外的客户端用 `--coordinator` 能导出；会话里指定别的 Coordinator 被拒绝；Issue 的会话运行这条命令被拒绝，并说明原因。
12. 网页上「命令行导出」那一块，没用过的人只看文字就知道点了会发生什么。
13. 不加 `--with-internal-titles` 时，别的参数怎么写，导出的都是公开版。
14. 加 `--with-internal-titles` 时导出三个文件，文件名都带「含内部标题」，网页的内容和报告页一致（原标题、Worker 名字、提交标题），两张图的尺寸和公开版相同。命令行的输出里写明文件没有打码、用户明确说过才能往外发。
15. 一条标题都没确认过也能导出完整版。导出完整版前后，确认记录不变，公开版导出的结果不变。

## Tech Design

### 方案

两种报告都由 Server 拼好。公开版：读报告数据和提交，按「确认过」的规则转成公开数据，填进和 Web 一起发布的导出模板。完整版：同一份数据不经公开转换，带一个标记填进同一个模板。命令行拿到的是整份 HTML，只做三件事：把 HTML 写进目录，用本机的浏览器无头打开它截两张图，把 Server 给的说明打印出来。两种报告在命令行里走的是同一条路。

| 决定 | 理由 | 没选的 |
|---|---|---|
| 公开版在 Server 上拼，命令行拿到的已经是成品 | 确认记录在 Server，规则也在那里执行。命令行可能比 Server 旧或新，规则放在它里面会有过期的版本在外面跑 | 命令行取原始数据自己转换：内部标题先到了设备上，关也守在一个会被替换的二进制里 |
| 计算和公开转换搬进一个共用的包，Web 和 Server 用同一份 | 不重写。现在这些纯函数在 `apps/web/src/lib/work-report/`，Server 不能引用 `apps/web` | 在 Server 复制一份：两份会走样 |
| 确认记在标签上，存确认时的文字，用的时候比对 | 文字一变自然作废，不用在每个改字的地方记得清掉 | 存一个布尔值，改字时置否：漏一处就放出没看过的文字 |
| 命令行导出只用「确认过」的标题，网页导出不变 | 网页上人在场，原来的规则够用；命令行没有人在场，要更严 | 两边都改成要确认：网页上多点一次没有增加安全 |
| **Coordinator 的 Worker 用上命令行：补变量，不改判定** | 见下 | 见下 |
| 图用本机 Chromium 系浏览器无头打开同一个网页，页面自己画成 PNG，命令行从页面里把它取出来 | 画法只有一份，和网页导出逐像素相同。没画完就取不到，不会得到一张空白的图。试验见「风险与待定」 | 用 SVG 渲染库另画：图靠浏览器量字宽，换一套量法画出来不一样，还要带字体和新依赖。直接截屏：和网页导出差几十个抗锯齿像素，不等画完的话 3 次里有 1 次截到空白页 |
| 公开版和完整版是同一个接口的两种结果：不带参数是公开版，完整版要带 `internal=1`，别的写法一律报错 | 「默认公开」在 Server 上成立，不靠命令行记得带什么。写错的参数不会落到任何一种上 | 两个接口：路由名单和认证要各守一遍 |
| 完整版用同一个导出模板，数据带一个标记，页面按报告页的画法画 | 画法只有一份。报告页本来就有不带公开开关的画法，不用新写 | 另做一个模板 |
| 完整版和公开版一样出三个文件，文件名带「含内部标题」，页面上不加提醒 | 用户第一次要用的就是把完整版发出去，它是正式的产出。页面上写「不要公开」会和用户自己的决定打架；提醒放在文件名、命令行的输出和 Worker 的说明里 | 只出网页、页面顶部加一行「不要对外公开」：按「完整版不外传」设计的，前提已经不成立 |
| 一个导出接口，网页登录、命令行客户端、Worker 会话三种调用方共用 | 新的调用方走已有的认证和同一条路由，不另开一套 | 在 `/agent/v1` 下再做一组 |

#### Coordinator 的 Worker 怎么用上命令行

现在用不了，有两个原因，都实测过：

1. Coordinator 的会话启动时没有带命令行要的三个环境变量（`VIBENCH_URL`、`VIBENCH_SESSION`、`VIBENCH_SESSION_AUTH`），只有 `VIBENCH_MCP_TOKEN`。
2. 它带着 `VIBENCH_DEVICE_HOME`，命令行据此认定「在会话里」，所以客户端的命令也不让用。

**选补变量**：Worker 的会话启动时带上这三个变量，Server 认得 Coordinator 的会话凭据，只放行工作报告这一个接口。

**不选改判定**（让命令行在 Coordinator 的会话里按会话外处理，用用户登录过的客户端令牌）：

- 那个令牌能读用户的全部项目、建 Issue、启动 Issue，比出一份报告需要的大得多。
- `VIBENCH_DEVICE_HOME` 这个判定守着「会话里不能运行升级、卸载这些管理命令」，放松它会连带放松那一条。
- 子设备上要先登录一次客户端才能用。

补变量的范围：

- 只给 Worker，不给 Coordinator 的主会话。
- 变量跟着会话的启动配置走，开会话时定下，恢复时沿用。升级后新开的 Worker 有，恢复后也还在；升级前开的 Worker 一直没有，直到它换新会话。
- Coordinator 的会话运行命令行的其他命令（`issues`、`issue`、`comment` 等）会得到一句明确的话：这是 Coordinator 的会话，读写 Issue 用 Issue 工具。

### 数据变动

`coordinator_report_labels` 加两列（`apps/server/src/db/schema.ts`，迁移前读 `apps/server/AGENTS.md`「迁移」）：

```ts
confirmedText: string | null;   // 用户确认可以由命令行公开时的公开标题；null 是没确认过
confirmedAt: string | null;
```

一条标签算「确认过」，要同时满足：`confirmedText` 等于现在的 `text`，`source` 等于现在的原文，没有隐藏，按现有规则属于「可以放出」。旧数据两列都是空，等于都没确认过，不用处理。

### 接口变动

**HTTP**（类型在 `packages/http/src/work-report.ts`，`API_VERSION` 加两次，c 和 e 各一次，都是以动手时的当前值加一。别的线也在抬它，不照抄任何写下来的数字）：

| 接口 | 作用 | 谁能调 |
|---|---|---|
| `PUT /api/coordinators/:id/work-report/confirmed` | 确认一批标题。请求体 `{ labels: { subject, text }[] }`，带上页面当时显示的文字；和 Server 上的文字不同、或不属于「可以放出」的那几条不记。返回 `CoordinatorWorkReportLabels` | 只有网页登录 |
| `DELETE /api/coordinators/:id/work-report/confirmed` | 清掉这个 Coordinator 的全部确认 | 只有网页登录 |
| `GET /api/coordinators/:id/work-report/export` | 命令行用的导出。不带参数是公开版，`?internal=1` 是完整版，`internal` 写成别的值返回 400。`?html=0` 时不带 HTML | 网页登录、命令行客户端（读权限）、Coordinator 的 Worker 会话（`:id` 只能写 `current`） |

`ReportLabel` 加 `confirmedText: string | null`。

```ts
interface CoordinatorWorkReportExport {
  internal: boolean;             // true 是带内部标题的完整版
  title: string;                 // 公开版是公开的报告标题，没确认过是「工作报告」；完整版是 Coordinator 的标题
  fileBase: string;              // 文件名用的那一段；完整版以「（含内部标题）」结尾
  html: string | null;           // 填好数据的单文件网页
  summary: {                     // 和图上的数字同一份，没有任何标题
    from: string; to: string;    // 作者当地的起止时刻
    workMinutes: number; workers: number; peakWorking: number;
    tasks: number; tasksDone: number;
    messages: number; answerSubmissions: number; questionsAnswered: number;
    commits: number | null; codeCommits: number | null; unknownCommits: number | null;
  };
  titles: {                      // 按任务数。完整版是 null：它不看确认记录
    tasks: number; released: number;
    unconfirmed: number;         // 可以放出，但用户没确认过
    pending: number;             // 要用户看一眼
    missing: number;             // 没有改写出来
    hidden: number;              // 用户隐藏了
  } | null;
  commits: { state: 'ready' | 'none' } | { state: 'unavailable'; reason: string };
  reviewUrl: string | null;      // 「准备公开」页；Server 不知道自己的网页地址时是 null
}
```

出错：还没有工作 `409 report_empty`；Server 没有带导出模板 `503 report_template_missing`；会话不是这个 Coordinator 的 Worker `403`。

**导出的网页**多两样：

- 地址后面带 `#card=wide` 或 `#card=tall` 时只画那一张图：用网页导出的 `svgToPng` 画成 PNG，把结果放在页面里一个固定的位置，画完或出错各留一个记号。命令行取图用，平时打开不受影响。
- 页面里的数据带 `internal: true` 时，按报告页的画法画（原标题、Worker 名字、提交标题，不带进产品的链接和按钮）。只画图的那种打开方式同样认它。网页上的导出不会产生这种数据。

**命令行**（`apps/cli`，版本号要升，以动手时的当前值为准）：两条命令见 PRD。`--json` 时 `work-report` 原样打印接口返回（不带 `html`），`export` 打印 `{ internal, files: { kind, path }[], titles, commits, reviewUrl, images: 'made' | 'skipped' | 'no_browser' }`。退出码：用法错误 2，其余失败 1；没有浏览器不算失败。

**协议和 Dispatcher 不改。** 三个变量走会话启动时已有的字段（`launch.cliEnv`），Issue 的会话一直在用。

**发给 Agent 的文字**（`packages/prompts`，改之前读 `kb/docs/agent-messages.md`）：Worker 的说明加一段，要点三条：出工作报告用哪条命令；对外公开只用默认导出的文件，不自己另写标题；用户明确要带内部标题、不打码的报告时才加 `--with-internal-titles`，这一份要往外发也得是用户明确说过的。Coordinator 的说明加一句，告诉它用户要工作报告时交给一个 Worker。都要短。

### 风险与待定

- **「不改协议和 Dispatcher」实跑过了，成立。** 12 月 18 日在单独的 worktree 里只给 `packages/coordinator/src/workers/sessions.ts` 的 `launch` 加了一行 `cliEnv: true`，只重启 Server，Dispatcher 还是原来那个进程。`pnpm stack` 上用 Sonnet 开两个真实的 Worker 对照，报告在 `tmp/2026-12-18-cli-work-report/cli-env.md`：
  - 改之前开的 Worker 只有 `VIBENCH_DEVICE_HOME`、`VIBENCH_MCP_TOKEN`；改之后开的多出 `VIBENCH_SESSION`、`VIBENCH_SESSION_AUTH`、`VIBENCH_URL`。主会话没有拿到。
  - 改之后开的 Worker 被结束进程再恢复，三个变量还在。改之前开的那个同样恢复后仍然没有。
  - 带上变量后运行 `vibench issues` 被 Server 拒绝（`invalid_agent_credential`）：Server 只在 Issue 会话的表里找。所以 Server 认 Coordinator 的会话凭据是必做的（b）。
  - 读代码得出、没有实跑的：`cliEnv` 是协议 v29 加的，试验时是 v43，Server 和 Dispatcher 握手要求版本完全一致，所以连得上的 Dispatcher 都支持。只试了 Claude 的 Worker；Codex 的 `shell_environment_policy` 可能把这几个变量滤掉，Antigravity 没试，b 的走查里各看一次。
- **图依赖这台 Mac 上有浏览器。试验通过，这条路能用。** 12 月 18 日用编的数据和真模板在 Chrome 159 上试的，报告在 `tmp/2026-12-18-cli-work-report/shot/report.md`：
  - **导出网页自带的内容安全策略下能正常画。** 整页、只画一张图、画布出 PNG 都正常，日志里没有被策略拦下的。
  - **和网页导出的图逐像素相同**，条件是由页面用 `svgToPng` 画成 PNG 再取出来。直接截屏差 21 到 30 个圆角边上的像素，肉眼看不出。
  - **必须等页面画完。** 画图是异步的，不带 `--virtual-time-budget` 时 3 次里有 1 次得到空白页。所以定成从页面里取 PNG（`--dump-dom`），取不到就算没画出来。
  - **不影响用户开着的 Chrome**，条件是每次带单独的临时资料目录：用户 Chrome 的进程和窗口数没变，没有残留进程，无头的那个登记成后台进程，成不了前台。单张约 1 秒。
  - **必须设超时。** 试验里有一个浏览器（Playwright 下载的 Chrome for Testing）同样的参数一直不退出。超时只结束自己起的进程。
  - **认哪些**：先看 `VIBENCH_BROWSER`，再按固定位置找 Chrome、Edge、Chromium、Brave，`/Applications` 和 `~/Applications` 都看。Arc 不认，Safari 没有无头方式。这台机器只装了 Chrome，其余几种和 Linux 上的命令名是查来的，没有实测。
  - 留着的小问题：无头 Chrome 会更新用户的崩溃上报目录里一个设置文件（不碰资料和登录状态），自己会发后台的网络请求；用户平时开着 GPU 的 Chrome 里导出的图和无头画的是否逐像素相同没有比过，验收按尺寸相同、放在一起看不出差别来定。
- **搬共用包是纯搬运，但动的文件多。** Web 里所有引用 `@/lib/work-report/` 的地方都要改。现在没有别的 Task 在改工作报告的页面，a 可以马上做；它没合并以前不要另开改这些文件的 Task。
- **dev 组和 `pnpm stack` 里 Server 没有打包好的网页**，拿不到导出模板。实现时加一个指向模板文件的配置项，走查前先构建一次 Web。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

| 要什么 | 现在在哪里 | 注意 |
|---|---|---|
| 报告数据、提交 | `apps/server/src/domain/work-report/read.ts`、`commits-read.ts`、`commits.ts` | 提交要设备在线，读不到时返回 `unavailable` |
| 公开标题的保存 | `apps/server/src/domain/work-report/labels.ts`，表 `coordinator_report_labels` | 改字时 `allowed` 已经按「文字没变才保留」处理（第 60 行），确认照这个思路 |
| 哪些标题能放出 | `apps/web/src/lib/work-report/check.ts` 的 `checkReportLabels`：状态 `ready` 的进 `titles` | `ready` 只表示程序没挑出毛病，不表示有人看过 |
| 公开转换 | `apps/web/src/lib/work-report/public.ts` 的 `toPublicReport`、`serializePublicReport` | 只依赖 `@vibench/http` 的类型，没有 DOM |
| 统计 | `apps/web/src/lib/work-report/stats.ts`、`at.ts` | 纯函数 |
| 导出模板 | `apps/web/build/work-report-template.ts` 打包，随 Web 发布在 `/export/work-report.html`；填数据是 `apps/web/src/features/work-report/export/template.ts` 的 `fillTemplate` | 安装版在 `VIBENCH_WEB_DIST` 下；dev 是开发服务器每次现打 |
| 导出的网页怎么画 | `apps/web/src/features/work-report/export/page.tsx` 读页面里的数据，画 `WorkReport` | 图在 `draw.ts`，靠画布量字宽（`wide()`），没有浏览器画不出来 |
| 网页导出 PNG | `apps/web/src/features/work-report/export/files.ts` 的 `svgToPng` | 浏览器里的画布 |
| 会话的三个变量 | `packages/sessions/src/lane.ts`：`launch.cliEnv` 为真时放进启动命令的 `env` | Issue 的会话在 `apps/server/src/domain/issue-sessions/launch.ts` 里打开它；Worker 的会话在 `packages/coordinator/src/workers/sessions.ts` 打开时没有带 |
| 会话凭据的校验 | `apps/server/src/domain/agent-access.ts` 的 `authenticateSession` | 只在 `sessions` 表里找，Coordinator 的会话（`as_` 开头）不在这张表，要经 `crd_worker_sessions` 认 |
| 命令行客户端能调哪些接口 | `apps/server/src/http/cli-access.ts` 的名单 | 不在名单里的一律拒绝，所以确认、改标题、改写默认就调不了，要有测试守住 |
| 命令行怎么判断在会话里 | `apps/cli/src/main.ts` 的 `inSession`，四个变量任一存在 | 不改 |
| Server 自己的网页地址 | `apps/server/src/config.ts` 的 `publicUrl` | 可能没有设 |

### 逻辑变动

**`packages/work-report`（新包，Node、浏览器、Bun 都能跑）**

- 把 `apps/web/src/lib/work-report/` 的八个文件和它们的测试原样搬来，加上 `fillTemplate`、`DATA_MARK`、`TEMPLATE_PATH`。`templatePage` 留在 Web。
- `checkReportLabels` 和 `toPublicReport` 加一个选项 `confirmedOnly`：为真时只有「确认过」的进 `titles`，并数出 `unconfirmed`。
- 填进模板的数据多一种：`{ report, commits, timeZone, internal: true }`，报告和提交是原样的，时刻不平移，时区是真实的。`fillTemplate` 两种都收。
- 新包要改根目录的配置（工作区、类型检查、测试命令的包清单），单独提交。写 `AGENTS.md`，根 `AGENTS.md` 的模块表加一行。

**`apps/web`**

- 引用改成新包，行为不变。
- 「准备公开」页加「命令行导出」那一块（`src/features/work-report/publish/`）：说明、确认按钮、已确认和新增的条数、收回。每条标题旁标出「已确认」。文案按 PRD，不用「授权」这类词。
- 导出的网页认 `#card=wide`、`#card=tall`，认数据里的 `internal`（`export/page.tsx`）：有它就不带公开开关地画 `WorkReport`，不给 `links` 和 `actions`。只画一张图时用 `export/files.ts` 现有的 `exportCards` 和 `svgToPng`，不另写。
- 接口封装和 Storybook 假 Server 跟上两个新接口。

**`apps/server`**

- `domain/work-report/labels.ts`：确认和收回。确认时逐条比对文字和状态，不符的跳过。
- 新增 `domain/work-report/export.ts`：读报告和提交。公开版用 `confirmedOnly` 转成公开数据，完整版不转换、不读确认记录，带上 `internal: true`。然后读模板、填数据，算 `summary` 和 `titles`。提交读不到时按没有提交处理，`commits` 里带原因。时区用 Server 所在 Mac 的。
- 模板从 `VIBENCH_WEB_DIST` 下读，另加一个配置项给 dev 和 `pnpm stack` 指定文件。
- 认证：会话凭据对不上 `sessions` 表时，按 `crd_worker_sessions` 找到它所属的 Coordinator 和 Worker。只对导出接口放行，`current` 解析成它的 Coordinator。主会话（`crd_router_sessions`）不放行。
- `/agent/v1` 收到 Coordinator 会话的请求时返回明确的错误码，命令行据此说那句话。
- `cli-access.ts` 的名单加上导出接口和 Coordinator 列表，都是读权限。

**`packages/coordinator`**

- `src/workers/sessions.ts` 打开 Worker 会话时带 `cliEnv`，条件和 Issue 会话一样：这台设备上有命令行。

**`packages/prompts`**

- Worker 和 Coordinator 的说明各加一句。Coordinator 的那句带上「升级前启动的 Worker 用不了，另开一个」。按 `kb/docs/agent-messages.md` 登记。

**`apps/cli`**

- `src/args.ts`、`src/client-args.ts`：两条命令的参数和帮助。会话里拒绝 `--coordinator`。`--with-internal-titles` 的帮助写明「不打码：带内部的 Task 标题、Worker 名字和提交标题。用户明确要求时才用」。
- 新增 `src/work-report.ts`：调接口，写文件，打印。只有写了 `--with-internal-titles` 才在请求里带 `internal=1`；之后写文件和取图两种报告走同一段代码。在会话里却没有那三个变量时，打印 PRD 第 1 节那句话。新增 `src/browser.ts`：找浏览器（先看 `VIBENCH_BROWSER`，再按固定的几个位置找 Chrome、Edge、Chromium、Brave），用临时的资料目录无头打开本地文件（`--dump-dom --virtual-time-budget`），从输出里取出 PNG，核对尺寸，用完删掉临时目录。设超时，超时只结束自己起的进程组。取不到、尺寸不对或超时都算图没有生成。
- `src/render.ts`：两条命令的文字输出。
- 这条命令自己写文件，和「文件由 Server 投递」那条规矩不同，在 `apps/cli/AGENTS.md` 里写明原因：目录是调用的人指定的，画图也要先有本地文件。
- 升版本号，改 `kb/docs/cli-internals.md`。

### 实施步骤

排法是让一个 Worker 最快能在会话里把报告导出来：a、b 同时开工，接着 c，再接着 d。确认那一套（e、f）只有公开版要放出标题时才用得上，和 d 同时做，不挡前面。

- [x] **试验**（12 月 18 日，不进产品代码）：三个变量实跑，无头浏览器画图。都通过，结论见「风险与待定」。
- [x] **a. 共用包**（T111）。纯搬运，Web 改引用，行为不变。
- [x] **b. Coordinator 的 Worker 能用命令行**（T112）。`packages/coordinator` 带变量，Server 的 `authenticateAgentSession` 识别 Worker 所属的 Coordinator 和 Worker 名。`/agent/v1` 统一拒绝 Worker，返回 403 `coordinator_worker_use_issue_tools`。
- [x] **c. 导出接口**（T114，等 a、b）。两列和迁移、`confirmedOnly`、Server 拼公开版和完整版、三种调用方。做完时还没有办法确认，公开版全是「未公开的任务」，完整版已经完整。
- [x] **d. 命令行**（T115，等 b、c）。两条命令、取图、导出网页的只画图方式和完整版画法、给 Worker 和 Coordinator 的说明、真实走查。做完这一步，Worker 就能导出完整版，和不带标题的公开版。
- [x] **e. 确认和收回的两个接口**（T116，等 c）。只有网页登录能调。和 d 同时做。
- [x] **f. 网页上「命令行导出」那一块，整条线的收尾核对**（T117，等 e、d）。

文档跟各自的 Task 提交：`kb/docs/server-api.md`（b、c、e）、`cli-internals.md`、`agent-messages.md`、`verification-steps.md`（d）、`glossary.md`（谁加了新词谁改）。

**共享文件**

| 文件 | 谁改 |
|---|---|
| `packages/http/src/work-report.ts`、`packages/connection/src/version.ts`、`apps/server/src/http/api-contract.ts`、`apps/server/src/http/app.ts`、`apps/server/src/domain/work-report/labels.ts` | 先 c 后 e，依赖关系保证不同时改。`API_VERSION` 各加一次，以动手时的当前值加一 |
| `apps/server/src/domain/agent-access.ts` | b 加认 Worker 凭据的函数，c 只调用 |
| `packages/work-report/**` | a 建，c 加 `confirmedOnly` 和完整版的数据 |
| `apps/web/src/features/work-report/export/page.tsx` | a 只改 import，d 加两种画法 |
| `apps/web/src/features/work-report/publish/**`、Storybook 的假 Server | a 只改 import，c 只给示例数据补一个字段，f 做页面 |
| `apps/cli/**`、`packages/prompts` 的两处 | 只有 d |

这条线不改 `packages/protocol`、`apps/dispatcher`、`packages/sessions`、`apps/web` 的导航、`landing-design/`。

**发布**：不改协议和 Dispatcher，不会因为这条线结束会话。Server 多一次迁移（两列），`API_VERSION` 加两次，命令行升版本号、Server 发的二进制要重新编译。c 到 f 要在同一次发布里：只发到 d 的话，公开版一条标题都放不出，输出里的确认链接点过去还没有那一块。发布后要**新开一个 Worker** 才有那三个变量，发布前开的 Worker 用不了，恢复以后也用不了。

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 2、3、6 | property test（固定种子）：随机的报告、标签和确认，`confirmedOnly` 转出的公开数据里，每个文字字段的记号除确认过的标题外一个都不出现；确认了哪几条，出现的就正好是哪几条 |
| 4、5 | 例子：确认后改公开标题、确认后 Task 改名、确认后新增 Task、确认后隐藏、确认后被标成要看一眼、收回 |
| 3 的确认接口 | Server 测试：带来的文字和库里不同的不记；不属于「可以放出」的不记；重复确认不出错 |
| 7 | Server 测试：命令行客户端的令牌（三种权限各一）和 Worker 会话的凭据，调确认、收回、改标题、改写，全部被拒绝 |
| 8 | 对照测试：同一份数据，全部确认时 `confirmedOnly` 的结果和网页导出用的结果相同 |
| 11 | Server 测试：Worker 会话读 `current` 成功，读别的 Coordinator、主会话的凭据、Issue 会话的凭据都被拒绝。命令行测试：会话里带 `--coordinator` 退出 2，不发请求 |
| 1、9 | 命令行测试用假 Server 和一个假的浏览器程序：写出三个文件；没有浏览器时只写网页、退出 0；提交读不到时照样写；目录不可写时不写、退出 1；`--no-images` 不找浏览器 |
| 旧 Server | 命令行测试：接口不存在时说「Server 版本较旧」 |
| 10 | 命令行测试：有 `VIBENCH_DEVICE_HOME`、没有那三个变量时，`work-report` 打印「让 Coordinator 另开一个 Worker 来出」那句话，不发请求 |
| 12 | 界面不做详细的自动化核对：故事覆盖一条都没确认、全部确认、有新增三种状态，各一张截图，交用户在浏览器里看 |
| 13 | Server 测试：不带 `internal` 时结果的 `internal` 是 false，并且就是上面 property test 守的那份公开数据；`internal` 写成 `0`、`true`、空值都返回 400。命令行测试：不写 `--with-internal-titles` 时请求里没有 `internal` |
| 14 | Server 测试：`internal=1` 的 HTML 里有原始数据各文字字段的记号，`titles` 是 null，文件名那一段以「（含内部标题）」结尾。命令行测试：写出三个带这个结尾的文件，输出里有「没有打码」和「用户明确说过」那两句。导出的网页带 `internal` 时截一张图，和报告页对着看 |
| 15 | Server 测试：一条都没确认过时 `internal=1` 成功；导出完整版前后标签表逐行相同，公开版的结果相同 |

**真实走查**（`pnpm stack`，用 Sonnet，写进 `verification-steps.md`）：

1. 开一个 Coordinator，让 Worker 做两三个 Task。对 Worker 说「出一份工作报告，放到某个目录」。看它是不是用了命令行，目录里是不是三个文件。
2. 这时一条都没确认过：打开三个文件，没有任何任务标题。
3. 在网页上确认，再让 Worker 导出一次：标题出现。改其中一条再导出：这一条变回「未公开的任务」。做这一步的 Agent 如果用的是 Agent 专用的通行密钥，确认由用户来点，或者直接调接口，不在 live 上点。
4. 两张图和网页上导出的两张放在一起看，尺寸相同，内容相同。
5. 让 Worker 运行 `vibench issues`：得到那句「用 Issue 工具」的话。
6. 会话外用客户端导出同一个 Coordinator。
7. 对 Worker 说「出一份不打码的工作报告，放到某个目录」：它加了 `--with-internal-titles`，目录里是三个带「含内部标题」的文件，网页和报告页内容一致，Worker 没有自己把它传到别处。再只说「出一份工作报告」：它没有加这个参数。

收尾按根 `AGENTS.md`「测试」。改了 `apps/cli` 要编译后再跑一遍（`apps/cli/AGENTS.md`「测试通过不等于二进制可用」）。
