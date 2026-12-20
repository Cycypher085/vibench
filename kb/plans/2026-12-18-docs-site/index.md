---
created: 2026-12-18
tags:
  - docs-site
  - landing-page
  - release
  - copy
---

# 新用户在 vibench.dev/docs 上读得到：怎么装、怎么用、它怎么运转、出了问题怎么办

> 状态：用户已定 Q200–Q203（2026-12-18），按本 plan 拆成 Task。九篇的内容大纲在 [pages.md](pages.md)。

来源：用户最早的发布需求（E:1，2026-12-17）「文档页开始做，规划好写哪些，先写指导用户使用的，新用户最需要的」；D1（文档与落地页同站、只做中文、所有文案交 neon）；[落地页 plan](../2026-12-17-landing-page.md)「文档站」；[调查页 plan](../2026-12-17-survey-page.md)「整站发布」。

## PRD

### 背景

- **落地页上有三处「文档」，点开全是 404。** 顶栏「文档」、首屏的「看文档」、安装段的「看文档」都指向 `/docs`，站已经公开好几天了。
- **新用户装完以后只能靠向导和猜。** 向导把人带到第一个 Coordinator 回复，之后的事（手机怎么接、升级会不会打断会话、Agent 卡住了怎么办、它到底在我 Mac 上做了什么）没有地方查。README 是给陌生人的介绍，`kb/docs/` 是写给 Agent 和维护者的，都不是给用户的。
- **安装命令要到 1.0.0 发布时才能用**（`/install.sh` 现在也是 404，由 T15 负责）。讲怎么安装、怎么升级的文档，早于 1.0.0 上线就是在教用户跑一条跑不通的命令。

### 目标

1.0.0 发布的同一天，`vibench.dev/docs` 上线九篇中文文档。新用户从装之前到出问题都查得到；想先弄明白它怎么运转的人，读一篇就知道 Coordinator 是用自己的订阅 harness 在跑的。

### 目录：从新用户的路倒推

不按 Server、Dispatcher、Coordinator、Issue 这样的模块来分，按用户在每个时刻心里的问题来分。每篇写什么见 [pages.md](pages.md)。

| 顺序 | 页 | 网址 | 回答的问题 |
|---|---|---|---|
| — | 文档首页 | `/docs/` | 我现在到哪一步了，该读哪篇 |
| 1 | 安装 | `/docs/install` | 我能不能用、要先有什么、怎么装、装了什么、怎么卸 |
| 2 | 第一次设置 | `/docs/setup` | 向导六步各在做什么，授权给了会怎样，跳过了去哪补 |
| 3 | 派第一件活 | `/docs/first-coordinator` | 怎么跟 Coordinator 说，它干活时我看到什么，它问我时怎么答，回来怎么接上 |
| 4 | 它是怎么运转的 | `/docs/how-it-works` | 为什么是这样设计的；Coordinator 用的是我自己的订阅 harness，这意味着什么 |
| 5 | 在手机上用 | `/docs/phone` | 手机怎么接上、要邀请码吗、离开时 Mac 要怎样 |
| 6 | 隐私与数据 | `/docs/privacy` | 什么存在哪、谁看得到、Agent 在我 Mac 上能做什么 |
| 7 | 升级 | `/docs/upgrade` | 怎么知道有新版、升级会不会打断工作、升坏了怎么办 |
| 8 | 出问题怎么办 | `/docs/troubleshooting` | 按看到的症状找原因和办法，最后去哪报 |
| 9 | 术语表 | `/docs/glossary` | 界面上这个词是什么意思 |

- 左侧目录分两组：**上手**（1–5，按用户会走到的先后）和**查阅**（6–9）。「它是怎么运转的」也从首页第一段直接链过去，给装之前就想先弄明白的人。
- 写作的先后（也是骨架和定稿的交付顺序）：安装、第一次设置、出问题怎么办、派第一件活、它是怎么运转的、隐私与数据、在手机上用、升级、术语表，最后写首页。九篇一起上线，不分批。
- 第二批（以后另开 plan）：Deck 和 Issue 的日常用法、配置文件里的角色和模型、多台 Mac、常见问题、更新日志（链到 GitHub Releases）。

### 贯穿几篇的说法

几篇都会说到的事，各篇的说法必须一致，在 [pages.md](pages.md)「贯穿的事实」里统一写一次，各篇引用：

- **Coordinator 用的是你自己的订阅 harness**（用户定的主线）：Vibench 不替你调用模型。Coordinator 和每个 Worker 都是一条 Claude Code、Codex 或 Antigravity 会话，用你登录的订阅额度，跑在你的 Mac 上。「它是怎么运转的」以它为主线，安装、隐私两篇各用一两句带到。
- **Coordinator 最好用 Claude 来运行**（用户定的）：要写出理由和不用 Claude 会怎样，不只丢一句建议。安装（要先有什么）、第一次设置（第 2、3 步）、派第一件活（换模型）、它是怎么运转的、出问题怎么办（额度用完）几篇说法一致。理由见 pages.md。
- **界面和对外文字只说 Coordinator 和 Worker，不出现 Router**。
- 词以 `kb/docs/glossary.md` 和界面上的显示名为准，按钮名照代码逐字写。

### 页面的样子

- 外壳和落地页一样（信号楼配色、同一套字体、同一个顶栏：文档、GitHub、安装），一看就是同一个站。
- 桌面：左边是目录，中间是正文（最宽约 720 px），页尾有上一篇、下一篇。
- 手机：目录收成正文上方的一行「目录」，点开展开。
- 命令放在代码块里，带「复制」按钮，按钮文字和落地页的一样。
- **首批不放截图**（用户定的，Q202）：界面还在快速变化，截图最先过时；按钮名和步骤用文字逐字写。
- 每页开头一句话说这页回答什么，不写「本文将介绍」。

### 不做的事

- 不加临时跳转或「文档在写」的页面挡 404（用户定的，Q200），404 随首批文档一起消失。
- 不做站内搜索、英文版、深色模式、文档版本切换。
- 不放截图和录屏。
- 不在产品界面里加指向文档的链接（向导「以后在哪补」等），以后另做。
- 不改落地页的三个链接，它们已经指向 `/docs`。
- 不把 `kb/docs/`、foundation、plan 里的段落搬上站，只取事实，正文重写。
- 不写 master 上还没发版的功能：文档只讲当前稳定版的行为。

### 验收标准

- [ ] `https://vibench.dev/docs` 打开是文档首页，不再 404；三个入口都能点到。
- [ ] 九篇都能从首页和左侧目录点到，站内链接没有死链。
- [ ] 一个没用过 Vibench 的人，只读「安装」「第一次设置」两篇，能说出要先有什么、装完会发生什么、哪几步能跳过。
- [ ] 「它是怎么运转的」读完能说出：Coordinator 跑在自己的订阅 harness 上、Vibench 不替你调用模型、你和 Coordinator 各管什么。
- [ ] 五篇里说到「优先用 Claude」的地方，理由一致，且写了不用 Claude 会怎样。
- [ ] 文档里出现的每一条 `vibench` 命令都是 1.0.0 里真有的，参数和效果对得上；按钮名和界面一致。
- [ ] 全站没有「Router」。
- [ ] 手机宽度下目录能展开、代码块能横向滚动、复制按钮能用。
- [ ] 落地页和调查页在文档上线那次发布后照常工作，`/install.sh` 的跳转（如果 T15 已经加了）还在。
- [ ] 出问题时能退回上一次发布。

## Tech Design

### 方案

正文是 Markdown，每篇一个文件，放在 `landing-design/docs/pages/`。一个 Python 脚本把它们生成 HTML，外壳复用落地页的 `kit.css` 和字体，生成的文件提交进仓库（和 `site/index.html` 一样）。`publish/assemble.py` 把它们拷进同一个发布目录 `dist/docs/`，由同一个 Worker `vibench-site` 发布，退回点和落地页、调查页共用。

| # | 决定 | 理由 / 否决的备选 |
|---|---|---|
| S1 | 源文件放 `landing-design/docs/`，和调查页 `landing-design/survey/` 并列 | 用户定的（Q203）。整个 vibench.dev 的源都在 `landing-design/`，拼站的 `assemble.py` 也在那里。否决仓库根的 `docs/`：容易和内部的 `kb/docs/` 混 |
| S2 | 不沿用 `copy.toml` + `build.py`，另起一个 Markdown → HTML 的脚本 | `copy.toml` 是一句一条、给交互页面用的，长段落、列表、代码块写进 TOML 很难写也很难改。否决文档框架（VitePress、Starlight）：多一整套 Node 工具链，样式要重做才像同一个站，CSP 要放宽；十个页面用不上它的搜索和版本切换 |
| S3 | Markdown 用 python-markdown（BSD-3），以脚本内联依赖（PEP 723）固定版本，用 `uv run` 跑 | 落地页的脚本只用标准库，自己写 Markdown 解析器是负担；内联依赖不用改仓库的依赖配置。只在作者机器上生成，不进任何分发的程序 |
| S4 | 生成的 HTML 提交进仓库，`assemble.py` 只拷贝并核对没过期 | 和 `site/index.html` 一样：发布时不需要 Markdown 库，`assemble.py` 照旧只用标准库；改动在 diff 里看得见。核对办法：生成时写下源文件的哈希，拼站时重算，对不上就拒绝 |
| S5 | 版本号、安装命令、升级命令、仓库地址从落地页 `copy.toml` 的 `[facts]` 读，正文里写 `{install}` 这类占位 | 发版时只改一处，落地页和文档不会说两个版本 |
| S6 | 样式和脚本是单独的 `docs.css`、`docs.js`，CSP 用 `'self'`，不用内联 | 十个页面共用一份，浏览器缓存一次；CSP 可以照调查页那样收紧 |
| S7 | 生成脚本做四项检查，不过就失败：还有占位没写完、出现「Router」、站内链接打不开、文中的 `vibench <命令>` 不在 CLI 的命令表里 | 前两项是硬规矩；后两项防以后改了命令名或页面名，文档还是旧的。草稿模式（`--draft`）只把占位标红、不失败，给写作中的预览用；草稿生成的文件 `assemble.py` 拒绝发布 |
| S8 | 首批和 1.0.0 同一天上线；文档先于 1.0.0 准备好，等 T15 发出 1.0.0 后单独发布一次整站 | 用户定的（Q200）。分两次发布，两边互不卡；同一天之内先后发 |
| S9 | 文档只写当前稳定版的行为 | master 比稳定版走得快，写进还没发版的功能，用户照着找不到 |

### 文案怎么产

| 环节 | 谁 | 产出 | 交给谁 |
|---|---|---|---|
| 骨架和事实 | 规划角色（不是 neon），Task T102 | 每篇的 Markdown 骨架：标题、每段一句「想传达什么」（HTML 注释）、必须出现的事实（命令、按钮名、行为，逐条对代码核过，注明出处）、留给正文的占位 | neon |
| 正文定稿 | neon（D1：所有文案交 neon），Task T103 | 九篇正文写到定稿，守住每段的意图和事实，说法随便改 | 核对的人 |
| 事实核对 | 另一个 Agent（不是写骨架的、也不是 neon），在 T103 里 | 对着代码和 `pnpm stack` 逐条核：命令、参数、按钮名、行为；不改说法，只报错误，由 neon 改 | 用户 |
| 读一遍 | 用户 | 在本地预览里读，说「可以」才算定稿 | 发布 |

- 骨架的写法照落地页 `copy.toml` 的「text / intent / keep」：意图写在 `<!-- 意图：… -->`，不能改的事实写在 `<!-- 事实：…（出处）-->`，正文占位写 `【待写：…】`。注释在生成时去掉。
- 「它是怎么运转的」要讲设计逻辑，neon 没读过 foundation。骨架里要把逻辑链写全（每段一句意图加要点），neon 只负责写成用户读得懂的话。

### 和已有材料的关系

| 材料 | 是写给谁的 | 怎么用 |
|---|---|---|
| onboarding、distribution 各 plan 里「用户走的路」「用户看到的更新过程」和向导的文案表 | 实现者，但文案表本身就是写给用户的 | **最主要的素材**：每段想说什么基本照用；事实以代码为准 |
| 产品界面（向导、首页卡片、设备页）的文字，CLI 的 `--help` 和输出 | 用户 | 按钮名、命令、参数照抄，不另起说法 |
| `kb/docs/coordinator/foundation/`（用户点名的「Foundation」） | 设计者 | 「它是怎么运转的」的逻辑来源：`01-overview.md` 的两层、谁做什么、设计的纲领，`07` 的角色，`12` 的换会话和简报。只取逻辑，全部重写，Router 一律改成 Coordinator |
| `kb/docs/glossary.md`、`foundation/00-terms.md` | Agent 和维护者 | 术语表的词以它们和界面的显示名为准，解释重写成用户的话；内部的字段名、状态取值不上站 |
| `kb/docs/landing-copy.md`、`copy.toml` | 写对外文案的人 | 对外口径（一句话介绍、「各家 agents」之类的说法）照用，首页第一段不和落地页打架 |
| `kb/docs/server-api.md`、`deployment.md`、`multi-device.md` 等 | Agent 和维护者 | 只从里面取事实（空闲释放、升级时会话怎样、目录在哪），一句都不搬 |
| README | 陌生人 | 正文不改。文档上线后，「安装与试用」一节改成指向文档，随下次公开快照公开 |
| `kb/docs/what-is-vibench.md` | 作者自己 | 不用 |

### 数据变动

无。

### 接口变动

- 站点新增网址：`/docs/`（`/docs` 自动 307 到 `/docs/`），以及 `/docs/<页名>`，页名见 PRD 的目录表。网址一经上线就不改名；要改就在 `_redirects` 加跳转。
- `_headers` 加 `/docs/` 和 `/docs/*` 的 CSP：`default-src 'none'; style-src 'self'; script-src 'self'; font-src data:; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`。
- `assemble.py` 多拷一个目录，发布目录里的文件从 7 个变成 7 + 文档的个数；`publish/README.md` 里「确认只有约定的七个文件」跟着改。

### 风险与待定

- **「优先用 Claude」的理由是从实现材料里整理的**（见 pages.md），不是用户的原话。用户读稿时如有自己的理由要补，以用户的为准。
- **1.0.0 和文档谁先好**：文档先好就等 1.0.0；1.0.0 先好，不让 1.0.0 等文档，问用户（发布当天的判断，不在这里替用户定）。
- **整站一起发、一起退**：文档上线那次发布也会发出当时 `site/` 的样子，所以要从一个 `site/` 已经可以上线的提交构建（看 `landing-design/AGENTS.md` 发布记录，`site/` 在上次发布后有没有没发过的改动，有就先问 Router）。退回文档也会把落地页、调查页退回到上一版。
- **`/install.sh` 的跳转**：T15 会在 `publish/_redirects` 加一行。文档的几个 Task 不改 `_redirects`。T15 发布之后，文档的发布必须从包含那一行的提交构建，否则会把安装命令的跳转删掉；退回到 T15 之前的版本同理，会让安装命令重新 404。
- **事实会过期**：文档讲的是 1.0.0。以后每发一个常规版，发版的 Task 要过一遍文档（写进 `landing-design/docs/README.md` 的发版清单）。
- **T71 的实录**（2026-12-19，T1 / T7）：已按首次安装记录和 1.1.0 升级、回滚、再升级记录复核「安装」「第一次设置」。补了卸载残留、邀请码来源、重新检查授权的入口和 macOS 27 旧版误报，改正普通文件夹的添加和首次任务说明。手机配对、推送和注销再登录自启未在这次全新安装里验证。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `landing-design/site/build.py`：读 `copy.toml` 和 `src/`，写出 `index.html`、`review.html`、`copy.md`。`fonts_css()`、`strip_css()` 被调查页复用。
- `landing-design/site/copy.toml` 的 `[facts]`：`version`、`install`、`upgrade`、`url`、`docs = "/docs"`、`repo`、`contact`。落地页三处 `[[docs]]` 链到 `/docs`（`src/index.html` 第 22、46、209、223 行）。
- `landing-design/publish/assemble.py`：清空并重建 `dist/`，拷首页，用 `fonts_css()` + `kit.css` + 调查页样式拼出 `survey.*`，写一个最简的 `404.html`，拷 `_headers`、`_redirects`。
- `landing-design/publish/wrangler.jsonc`：`assets.directory = ./dist`，`not_found_handling = 404-page`，没有写 `html_handling`，默认 `auto-trailing-slash`（`/docs/index.html` 由 `/docs/` 提供，`/docs` 307 过去；`/docs/install.html` 由 `/docs/install` 提供）。
- `landing-design/publish/_redirects`：只有一行注释，`/install.sh` 等 T15。`_redirects` 的规则优先于文件。
- `apps/cli/src/admin/commands.ts`：`ADMIN_COMMANDS` 是用户可用的管理命令表（setup、status、upgrade、rollback、pair-link、user、relay、direct、logs、service、config、uninstall、dir）。
- `scripts/residual.ts`：术语检查扫整个仓库（`git grep --untracked`），文档的 Markdown 和生成的 HTML 都会被扫到。

### 逻辑变动

**新目录 `landing-design/docs/`**

```
landing-design/docs/
├── README.md        怎么写、怎么生成、怎么预览、发版时要过一遍文档
├── build.py         Markdown → HTML（PEP 723 内联依赖 markdown）
├── pages/           正文，每篇一个 .md，frontmatter：title、summary、order、group
├── src/
│   ├── page.html    外壳模板：顶栏、目录、正文、上一篇下一篇、页脚
│   ├── docs.css     文档自己的样式（外壳样式由 build.py 从 kit.css 拼进来）
│   └── docs.js      复制按钮、手机上的目录展开
└── html/            生成的文件，提交进仓库：index.html、<页名>.html、docs.css、docs.js、.source-hash
```

- `build.py`：
  - 读 `pages/*.md` 的 frontmatter 定目录顺序和分组；正文先填 `{version}`、`{install}`、`{upgrade}`、`{repo}`（读 `../site/copy.toml` 的 `[facts]`），再转 HTML。扩展：tables、fenced_code、toc（标题锚点）。
  - 站内链接写成 `install.md`（GitHub 上读源文件时也能点），生成时改成 `/docs/install`；`index.md` → `/docs/`。
  - 去掉 `<!-- … -->` 注释。
  - 四项检查（S7）。`vibench <命令>` 用正则从 `apps/cli/src/admin/commands.ts` 的 `ADMIN_COMMANDS` 取命令表。
  - `--draft`：占位标红显示，不失败，并在 `html/.source-hash` 里记 `draft`。
  - `--serve [端口]`：生成后起一个本地服务，按 Cloudflare 的规则把 `/docs/install` 映射到 `html/install.html`，给写作和读稿时预览。
  - CSS：`fonts_css()` + `strip_css(kit.css)` + `docs.css` 拼成 `html/docs.css`（从 `../site/build.py` import，和 `assemble.py` 一样）。
- `src/page.html`：顶栏链接和落地页一致（文档 → `/docs/`、GitHub → `{repo}`、安装 → `/#install`），左上 logo 回 `/`。

**`landing-design/publish/`**

- `assemble.py`：核对 `docs/html/.source-hash`（重算 `pages/`、`src/`、`build.py`、`copy.toml` 的哈希，对不上或标着 `draft` 就退出，提示先运行 `build.py`），把 `docs/html/` 拷到 `dist/docs/`（不拷 `.source-hash`）。404 页不动。
- `_headers`：加两段 CSP（见「接口变动」）。
- `README.md`：发布前的文件数核对改成「7 个加 `dist/docs/` 下的文件」，并写明文档也在这次发布里。

**`landing-design/AGENTS.md`**：加一小节「文档站」：源在 `docs/`，怎么生成，文案交 neon，只写稳定版的行为，详见 `docs/README.md`。

**`README.md`**（上线后）：「安装与试用」一节指向 `https://vibench.dev/docs/install`，「当前状态」那段按 1.0.0 已发布改（如果 T15 已经改过就只加链接）。

### 路径归属

| 路径 | 归 | 说明 |
|---|---|---|
| `landing-design/docs/{build.py,src/,README.md}`、`landing-design/docs/html/` 的生成 | T101 | 之后谁改了 `pages/` 就重新生成 `html/` 并一起提交 |
| `landing-design/docs/pages/` | T102 建骨架 → T103 写正文 | 先后改，不并行 |
| `landing-design/publish/{assemble.py,_headers,README.md}` | T101 | T15 改 `_redirects` 和发布清单，T101 不碰 `_redirects` |
| `landing-design/publish/_redirects` | T15 | 文档的 Task 都不改 |
| `landing-design/AGENTS.md` | T101 加「文档站」一节；T104 加发布记录一行 | 只加自己的段落，不动落地页的部分 |
| `landing-design/site/` | 落地页 | 文档只读 `copy.toml` 的 `[facts]`、`kit.css`、`build.py` 的两个函数，不改 |
| `README.md` | T104 | T15 也可能改「当前状态」，后改的那个在现有内容上改，不覆盖 |

### 实施步骤

- [x] 用户定 Q200–Q203（2026-12-18）
- [x] T101：生成脚本、外壳、拼站和 CSP，用十个带占位的空页面跑通本地预览和 `wrangler dev`。实测 `/docs/*` 同时匹配 `/docs/` 和子页，单写这一条以免首页收到两份 CSP。
- [ ] T102：九篇加首页的骨架和事实（可以和 T101 并行，格式按本 plan）
- [ ] T103：neon 写定稿 → 另一个 Agent 核对事实 → 用户读完
- [ ] T15 发出 1.0.0
- [x] T104：发布整站（含文档），记发布记录，README 加链接。README 已随 1.1.0 公开。
- [x] T7（2026-12-19）：首次安装实录复核、neon 定稿和独立审校完成。经用户确认，从 `79b5a9ea3` 独立拼站，沿用提交内的首页。`vibench-site` 版本 `站点版本-01` 已接收全部流量，退回点为 `f225873f-4042-4145-a233-330596fc5d09`。线上「安装」「第一次设置」「升级」和首页均与生成物逐字节一致，`/install.sh` 仍以 302 跳转至 `https://app.vibench.dev/install.sh`。

### 测试与验证

| 验收标准 | 怎么验 | 在哪个 Task |
|---|---|---|
| `/docs` 不再 404，三个入口能点到 | 本地 `wrangler dev`：`/docs` 307 到 `/docs/`、200；线上发布后同样核一遍，三个入口逐个点 | T101（本地）、T104（线上） |
| 九篇都能点到、没有死链 | `build.py` 的链接检查；生成的每个页面 200 | T101 写检查，T103 过检查 |
| 只读两篇能说出要什么、会发生什么 | 用户读稿时判断 | T103 |
| 「它是怎么运转的」讲清主线 | 用户读稿时判断 | T103 |
| 「优先用 Claude」五处一致 | 核对的人对照 pages.md「贯穿的事实」逐处看 | T103 |
| 命令和按钮名都对 | 命令表检查（自动）；核对的人在 `pnpm stack` 里逐条跑 `--help` 和命令本身，开向导逐个核按钮名 | T103 |
| 没有「Router」 | `build.py` 检查加 `pnpm test:remote unit --changed` 的术语检查 | T101、T103 |
| 手机宽度可用 | 390 px 下截一张目录展开、一张代码块，确认能用即可（D32），细节交用户 | T101 |
| 落地页、调查页照常，`/install.sh` 还在 | 发布后：首页与提交里的 `site/index.html` 逐字节相同，`/survey` 200，`/install.sh` 跳转（T15 之后）；dry-run 文件清单核对 | T104 |
| 能退回 | 发布记录里写上一版的 Worker 版本号作为退回点 | T104 |
