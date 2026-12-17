---
created: 2026-11-04
tags:
  - docs
  - web
---

# 按审查报告改写 kb/docs/web/（方案 A，十份）

- **执行**：做审查的那个 Claude（herdr 的 `web-docs-review`），接着在当前 checkout（master）上工作，不开 worktree。
- **brief 由派发方 Claude 写**；用户定的和派发方定的在下表里分开标了，你不同意可以在总结里说。
- **开始前读**：你自己的报告 `kb/reviews/2026-11-04-web-docs-review.md`（动作清单是这次的任务清单）、`~/.claude/skills/kb/SKILL.md` 的「Project Documentation (kb/docs/)」一节、`apps/web/AGENTS.md`。

## 目标

`kb/docs/web/` 按报告的方案 A 改成十份按概念分的文档。每份开头一句话说清给谁看、回答什么，正文写行为、业务规则和原因，函数名、文件名只出现在文末的「代码在哪」。报告里列出的不符和重复都处理掉。

## 做完的标准

- 十份文档就位：`data`、`workbench`、`follow-ups`、`agent-config`、`devices-and-worktrees`、`home-and-projects`、`prompts`、`login`、`notifications`、`hosted`。被拆、被改名的旧文件用 `git mv` 或删除，`kb/docs/web/` 下只剩这十份。
- 每份过一遍 kb skill 的「Self-check before saving」：没有大半是标识符的段落，没有「第 N 期」「修复了」这类历史痕迹。安全审阅的编号可以留，作为原因的出处。
- 报告里 13 处和现状不符的都改对了。27 处和 `apps/web/AGENTS.md` 的重复都只留一处：命令式的规则留在 AGENTS.md，文档讲行为和原因、不再复述规则原句。
- **不丢内容**：改写前的每一条规则都有去处。可以是新文档、`apps/web/AGENTS.md`、代码注释，也可以是 `DESIGN.md`、`storybook.md` 里已经写了的；有意删掉的写明理由。去处表写进总结。
- `apps/web/AGENTS.md`「文档」一节是十行，每行写什么时候读；根目录 `AGENTS.md` 里 `kb/docs/web/` 那一行列的主题跟着改。在仓库里 grep `kb/docs/web/`，除了 私有会话归档、`kb/plans/`、`kb/reviews/`，所有指向都是新文件名。
- `uv run --no-project tmp/2026-11-04-web-agentsmd/check_refs.py <文档>` 对每份跑一遍。报出来的名字逐个确认在代码里存在：这个脚本不认只写文件名、不写目录的引用，所以会误报。
- 动了源文件就在 `apps/web` 跑一次 `pnpm typecheck`，要通过。

## 已经定了的

| 问题 | 决定 | 谁定的 |
|---|---|---|
| 分法 | 方案 A，十份；在改写的同一轮里换分法，不要先挪再改 | 用户 |
| 相邻文档（`server-api.md`、`storybook.md`、`DESIGN.md`、`PRODUCT.md`、`agent-messages.md`） | **这次不改**。它们的过时内容（报告「顺带发现」）派发方已记进 `kb/next-up.md`，另开一轮处理 | 用户 |
| 视觉规格（像素、颜色）和故事里用的辅助函数 | `DESIGN.md`、`storybook.md` 里已经有的，从 web 文档删掉；没有的留在 web 文档里，在总结里列出，不去改那两份 | 派发方（因为相邻文档这次不改） |
| 和 AGENTS.md 重复时谁让 | 文档让，按你报告的建议 | 派发方认可你的建议 |
| `apps/web/AGENTS.md` 能改什么 | 只改「文档」一节；规则写错了的可以改那一句，在总结里列出。不重排结构，不加新条目 | 派发方 |
| 报告里没下结论的两件事（已结束的 Issue 能不能改设置；「旧 Server」兜底分支） | 不下结论，文档照现在的行为写，不写「本意是」 | 派发方，已记进 next-up 等用户定 |

## 不做的事

- 不改相邻文档，不改 Server 代码，不改任何代码行为。
- 不删 `handoverNote` 这类疑似死代码，也不改 `WorktreeCard` 的 `bare`：已记进 next-up。

## 怎么做

- 搬进代码注释的内容，先写好注释，再从文档里删。注释用英文，风格照那个文件。**不要用 Edit / Write 改 `.ts`、`.tsx`、`.js`**：编辑后的钩子会用 biome 把整个文件重新格式化。改源文件用 Python 脚本做精确替换，脚本放在 `tmp/2026-11-04-web-docs-rewrite/`，替换前断言锚点只出现一次。Markdown 可以用 Edit。
- 新文档的 frontmatter：`created: 2026-11-04`，tags 照现在的写法。保留下来的文档今天建、今天改，不加 `updated`。
- 不用启动 dev 环境、不用跑测试（除了上面的 typecheck）。
- 上下文快满时先把进度写进总结文件，再继续。

## 约束

- 只改 `kb/docs/web/`、`apps/web/AGENTS.md`「文档」一节（和写错的规则句）、根目录 `AGENTS.md` 里 `kb/docs/web/` 那一行、`apps/web` 下源文件的注释，以及你的总结文件。
- 提交时只 `git add` 你改的文件，同一个 checkout 里别的会话也在提交。提交说明用中文，例如 `docs(web): kb/docs/web 按概念改成十份`。可以分几次提交，但每段内容只动一次。不 push。
- 不改 `kb/next-up.md`、`kb/todo.md`、`kb/known-issues.md`。范围以外的发现写进总结的「顺带发现」，由派发方处理。

## 做完后

- 写会话总结 `私有归档·2026-11-04-web-docs-rewrite.md`，内容包括：
  - 十份各回答什么；
  - 不丢内容的去处表；
  - 改过的 AGENTS.md 规则句；
  - 留在 web 文档里的视觉规格和故事辅助函数；
  - 你自己拿主意的地方；
  - 顺带发现。
- 在终端里回复：提交号、十份的一句话说明、你自己拿主意的地方。
