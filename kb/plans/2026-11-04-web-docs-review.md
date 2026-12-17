---
created: 2026-11-04
tags:
  - docs
  - web
  - review
---

# 审查 kb/docs/web/ 的七份文档（/kb dr）

- **执行**：herdr tab 里的 Claude，在当前 checkout（master）上工作，不开 worktree。
- **brief 由派发方 Claude 写**，下面「已经定了的」里标明了哪些是用户定的、哪些是派发方定的；你不同意可以在报告里说。
- **开始前读**：根目录 `AGENTS.md`、`apps/web/AGENTS.md`、`~/.claude/skills/kb/SKILL.md` 的「Project Documentation (kb/docs/)」一节、`~/.claude/skills/kb/references/review-docs.md`（审查的检查项和汇报格式以它为准）。

## 背景

提交 `39f3490` 把 `apps/web/AGENTS.md` 从 6.6 万字精简到 6 千字，原来的规则几乎原样搬进了 `kb/docs/web/` 的七份文档（`data`、`workbench`、`acceptance`、`pages`、`prompts`、`login-and-push`、`hosted`）。搬的时候没改写，所以它们满篇是函数名、文件名和只对改某一处代码的人有用的坑，不符合 kb/docs「写给人看、讲概念和规则」的写法。

## 目标

对这七份文档做一次 `/kb dr`，交出一份报告，让用户据此决定每份怎么改：哪些段落改写成概念和业务规则、哪些该合并或换分法、哪些和别的文档重复或矛盾、哪些该删。

## 做完的标准

- `kb/reviews/2026-11-04-web-docs-review.md` 存在，按 `review-docs.md` 的格式：总览表（每份一行：给谁看、回答什么、结论）、逐篇说明（每个问题有小节名或行号和依据）、按文档列的动作清单。
- 每条重复或矛盾都引出两边的原句和所在文件。
- 每份文档至少抽查 5 个引用的名字（函数、文件、字段）在代码里还在不在，结果写在报告里。
- 每份都给出「改写成概念层面后大概是什么样」的提纲（几个小节、各讲什么），不用写正文。

## 已经定了的

| 问题 | 决定 | 谁定的 |
|---|---|---|
| 只涉及一个文件的实现细节去哪 | 搬进那个文件的代码注释，再从文档里删 | 用户确认 |
| 谁来搬这些单文件的细节 | 派发方在主会话里同时做，会陆续提交 | 用户确认 |
| 文档按改代码的区域拆成七份 | 先这样；你可以在报告里提出合并或改分法，写明理由和代价 | 派发方定，用户没反对 |
| `apps/web/AGENTS.md` 的范围 | 只留启动、命令、目录和跨模块的易错规则 | 用户认可 |

## 范围

- 审查对象：`kb/docs/web/` 下的七份。
- 对比的邻居：`kb/docs/server-api.md`、`kb/docs/storybook.md`、`kb/docs/agent-messages.md`、`apps/web/AGENTS.md`、`apps/web/DESIGN.md`、`apps/web/PRODUCT.md`，以及文档引用的源文件。重复和渗透只在对比中看得出来。

## 不做的事

- **不改任何文档、代码和 AGENTS.md**：审查只汇报（`review-docs.md`「只汇报，不修改」），由用户看完再决定。
- 单文件的坑不逐条列出：派发方正在搬，你只在每份的说明里按小节汇总一句「这几节主要是单文件细节」，把篇幅留给概念层面的改写、重复和分法。
- 不审查 `kb/docs/` 下 `web/` 以外的文档本身，它们只作为邻居对比。
- 不启动 dev 环境、不跑测试：这是文档审查，查名字用 `rg`。

## 怎么做

- 派发方会同时改 `kb/docs/web/` 并提交。**报告定稿前**运行 `git log --oneline 39f3490..HEAD -- kb/docs/web`，有新提交就按最新的版本核对报告里引用的原文和行号，已经删掉的内容不再报。
- 范围以外发现的问题（例如代码和文档对不上、某个规则看起来是错的）写在报告末尾「顺带发现」，不去修。

## 约束

- 只写 `kb/reviews/2026-11-04-web-docs-review.md` 这一个文件。
- 提交时只 `git add` 这个文件（派发方在同一个 checkout 里提交），提交说明用中文，例如 `docs(reviews): kb/docs/web 七份文档的审查报告`。不 push。

## 做完后

在终端里回复：报告的路径、总览表、你认为最重要的三条建议，以及你自己拿主意的地方（brief 没覆盖、你做了判断的）。
