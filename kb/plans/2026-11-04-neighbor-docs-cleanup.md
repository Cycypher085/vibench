---
created: 2026-11-04
tags:
  - docs
  - web
---

# 清理相邻文档里讲 Web 的过时段落

- **执行**：herdr 里的 Claude `neighbor-docs`，在当前 checkout（master）上工作，不开 worktree。
- **brief 由派发方 Claude 写**。用户只说了「这些过时的段落开新 tab 处理」，下面的做法是派发方定的；你不同意可以在总结里说。
- **开始前读**：
  - 根目录 `AGENTS.md`、`apps/web/AGENTS.md`；
  - `~/.claude/skills/kb/SKILL.md` 的「Project Documentation (kb/docs/)」一节；
  - 审查报告 `kb/reviews/2026-11-04-web-docs-review.md`「顺带发现」，其中第 1–5 条是这次的任务；
  - 改写总结 `私有归档·2026-11-04-web-docs-rewrite.md`，其中「顺带发现」第 2、3 条列出了已经复制进 web 文档的段落；
  - `kb/docs/web/` 下的十份文档，Web 的行为以它们为准。

## 背景

`kb/docs/web/` 刚按概念改写成十份。相邻的几份文档里还有不少讲 Web 行为的段落：
- 有的过时了：停在 Code Review 加进来之前，或停在手机 Issue 页重做之前；
- 有的和 web 文档重复：改写时复制过去了，原文还在。

## 目标

`kb/docs/server-api.md`、`kb/docs/storybook.md`、`apps/web/DESIGN.md`、`apps/web/PRODUCT.md` 和代码现状一致，而且各管各的：
- `server-api.md` 讲接口和 Server 的规则；
- `storybook.md` 讲故事怎么写、怎么测、怎么验收；
- `DESIGN.md` 讲样子；
- `PRODUCT.md` 讲产品是什么、给谁用。

讲 Web 行为的段落以 `kb/docs/web/` 为准，相邻文档里留一句指针。另外核对 `kb/docs/agent-messages.md` 是否写全了哪些提示词带额外验收要求。

## 分两段做

另一个 agent `web-decisions` 正在实现两个决定：已结束的 Issue 不能改设置；去掉为旧 Server 留的兜底分支（`packages/http` 的可选字段改必填）。它会改代码、`server-api.md` 的少数几句和 `kb/docs/web/` 里讲这两件事的句子。为了不同时改同一个文件：

1. **第一段，现在就做**：`kb/docs/storybook.md`、`apps/web/DESIGN.md`、`apps/web/PRODUCT.md`、`kb/docs/agent-messages.md`。这一段不改 `server-api.md` 和 `kb/docs/web/`。做完先提交。
2. **第二段，等派发方通知**：派发方在 `web-decisions` 提交之后会告诉你，同时转来它要你改的句子。之后再做 `kb/docs/server-api.md`，以及要从 server-api 搬进 `kb/docs/web/` 的段落。第一段做完还没收到通知，就在终端里说一声「第一段已提交，等通知」然后停下。

写这两件事时按新的行为写：已结束的 Issue 不能改设置；不再有「旧 Server 没有这个字段」的说法。

## 做完的标准

- 报告「顺带发现」第 1–5 条里点名的每一处都处理了：改对，或者删成指向 web 文档的指针。改写总结「顺带发现」第 2 条列的副本都删成了指针。
- **每处都按代码核对**。故事名用 `rg` 在 `apps/web/src` 里找到再写；类型和字段以 `packages/http` 为准；数值以代码为准，比如 DESIGN.md 的「two fifths」实际是 45%。
- `storybook.md` 里点名的故事都存在。
- `DESIGN.md` 描述的是现在页面上真实画出来的样子。`WorktreeCard` 不传 `bare` 的样子没有页面在用，不再描述它；要不要删这段代码由用户定，你不要删。
- `PRODUCT.md` 按现在的产品改：托管 Web 经中转访问、首页、提问可以回答、worktree Issue 等。只改事实，不改它的写法和篇幅。
- `server-api.md` 讲 Web 行为的段落：
  - 是 Server 规则的一部分（例如推送什么、什么时候算），留着；
  - 只讲 Web 怎么显示的，搬到对应的 web 文档或删成指针。
  - 搬进 web 文档时写成那份文档的写法（行为和原因，不写标识符密集的段落），不复述已经写了的。
- `agent-messages.md` 核对过哪些提示词通过变量带进额外验收要求，缺的补上。
- 修改过的文档在 frontmatter 加或更新 `updated: 2026-11-04`，Markdown 文件没有 frontmatter 的不加。

## 不做的事

- 不改代码，也不改代码注释。发现代码和文档对不上、但文档写的才像是本意时，写进总结的「顺带发现」，不去改代码。
- 不改两份 AGENTS.md 的结构。指向的文档名变了才改那一行。
- 不改 `kb/next-up.md`、`kb/todo.md`、`kb/known-issues.md`。范围以外的发现写进总结。

## 约束

- 不用启动 dev 环境，不跑测试，查名字用 `rg`。
- 提交时只 `git add` 你改的文件，同一个 checkout 里别的 agent 也在提交。说明用中文。可以分几次提交，不 push。

## 做完后

- 写会话总结 `私有归档·2026-11-04-neighbor-docs-cleanup.md`，内容包括：
  - 每份文档改了什么；
  - 删成指针的段落各指向哪里；
  - 留在 server-api.md 的 Web 段落和理由；
  - 自己拿主意的地方；
  - 顺带发现。
- 在终端里回复：提交号、每份一句话、你自己拿主意的地方。
