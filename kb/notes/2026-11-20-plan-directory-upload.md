---
created: 2026-11-20
tags:
  - plan-review
  - reporter
  - cli
  - prd-draft
---

# plan 上传优化：一版 plan 可以是整个 plan 目录（PRD 草稿）

> 2026-11-20 分析 live 桌面 App 项目 #4 时用户提出。这是 PRD 的大致描述，还没走 plan 的确认流程；真要做时按 kb 的写 plan 流程，先确认 PRD 的概要和大纲。

## 现状：只交得上一个文件

- **上报**：Reporter 的 `report --plan <路径>` 只收一个文件（`apps/cli/src/args.ts` 取 `--plan` 的第一个）。一版 plan 就是这个 Markdown 文件的正文，外加它的来源路径。
- **别的文件只能当产物交**：`--artifact` 逐个交，按文件名（或 `--name`）一个产物一个 item，平铺在 Issue 上，不知道自己属于哪份 plan、在 plan 目录里的哪个位置。Web 靠「plan 来源路径 + 产物路径」把 plan 里的链接认成产物（`kb/plans/2026-11-14-plan-artifact-links/`），只有 Web 有这层对应。
- **Agent 读不到结构**：`plan show` 只给主文件正文；`artifacts` 列出 Issue 的全部产物，和 plan 没有关系。11-17 起不再给 plan 的来源路径（`kb/plans/2026-11-17-plan-download.md`，2026-11-20 再次确认不加回来），Agent 没法把正文里的相对链接对上任何文件。
- **修订只有主文件**：`plan download` 只写出 `~/.vibench/issues/<Issue ID>/plan.md` 一个文件。改过交上的那一版来源变成下载位置，Web 按来源目录认相对链接就对不上了，只能靠「路径末尾一段」的后备规则（推测，没在页面上核对）。
- **执行只有主文件**：执行会话的第一条消息是「Implement the following plan:」加主文件全文。

桌面 App 项目 #4 的例子：设计会话写了 `kb/plans/2026-11-19-notch-controls/`，含 `index.md`、两期的 spec（`controls-layout.md`、`notch-shape-options.md`）和 `mockups/` 里的两个设计稿。Vibench 里的 plan V1 只有 `index.md`；两个设计稿另交成了产物，还改了名（「刘海屏设计稿」「外接屏设计稿」）；两份 spec 根本没进 Vibench。它们当时还没提交，审阅时只能在仓库里看，执行时 Agent 也要自己去仓库里找。

## 目标

- 一版 plan 可以是一个目录：一个主文件（总 plan），加上各期 spec、设计稿、调研等文件。单文件的 plan 照旧。
- 审阅的人在 Web 上看得到这版 plan 有哪些文件，能打开每一个。
- Agent 用命令行先看到主文件正文和文件清单，需要哪个文件再取那个文件。
- 修订、执行都以整个目录为单位。

## 功能要点（草稿）

1. **上报**：`--plan` 可以给一个目录。目录里的 `index.md` 是主文件；只给文件时和现在一样。一版 = 交上那一刻整个目录的快照（相对路径 + 内容），没变的文件不重复存。
2. **Web 审阅**：主文件照旧渲染、批注、发回、执行。旁边列出文件清单（按目录结构），点开 Markdown 渲染，图片、HTML 用产物查看器那套预览。plan 里的相对链接在这版的目录里解析，对上就在原地打开，不再依赖来源路径。
3. **命令行**：`plan show` 输出主文件正文，末尾附文件清单（相对路径、大小）；另有读其中一个文件的用法（比如 `plan show <相对路径>`）。`plan download` 把整个目录下载到 Issue 的下载位置，改其中任意文件后交成下一版。仍然不给原来的来源路径。
4. **执行**：执行会话的第一条消息是主文件全文加文件清单和读取方式，Agent 照总 plan 去读这一期的 spec。
5. **和产物的关系**：plan 目录里的文件属于 plan，不用再另交产物。产物留给不属于 plan 的东西（比如设计会话里比较方案的稿子）。

## 不做（草稿）

- 不在 Web 上编辑 plan 的文件。
- plan mode 交的 plan 仍然是单个文件（Claude 的 ExitPlanMode 只有一段正文）。

## 待定

- 目录里哪些文件算进来：隐藏文件、很大的二进制文件，以及大小和数量的上限。
- 批注只在主文件上，还是每个 Markdown 文件都能批注。
- 版本之间能不能看出改了哪些文件（至少列出改动的文件）。
- 已有的「plan 里的产物链接」（API 48）怎么过渡：目录里的文件不再需要靠路径去对产物。
- Reporter 怎么判断交目录还是交单个文件；设计会话、规划会话的提示词要不要提醒交整个目录。
- 子设备上的下载位置和交的路径规则。
