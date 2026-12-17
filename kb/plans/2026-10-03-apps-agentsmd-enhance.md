---
created: 2026-10-03
tags:
  - docs
  - plan
---

# 任务说明：优化 apps 下 server、web、e2e 的 AGENTS.md

> 执行者：apps-agentsmd tab（fable）。在主仓库的 master 分支上直接工作，不开 worktree。
> 开始前阅读：根目录 `AGENTS.md`、`apps/server/AGENTS.md`、`apps/web/AGENTS.md`、`apps/e2e/AGENTS.md`、`kb/docs/` 下现有的文档（了解已有哪些、风格如何）。
> 这份任务说明由派发任务的会话（另一个 claude）写。标着"用户定的"是用户的要求；标着"派发方定的"是派发方的判断，你有更好的理由可以不照做，在会话总结里写明。

## 背景

上一个提交 `e79a7ca` 把 `apps/server`、`apps/web`、`apps/e2e`、`experiments` 的 `README.md` 改名成了 `AGENTS.md`，内容没动。这些文件原本是写给人看的参考手册（`apps/server/AGENTS.md` 有 683 行，大半是 HTTP 接口和数据结构），现在它们成了 agent 在这个目录里工作时读到的指引。同时，仓库里还有很多地方指向旧的 `README.md`。

## 目标

三个 AGENTS.md 只留下 agent 在该目录工作时最需要知道的东西；大段的参考内容拆到根目录的 `kb/docs/`，从 AGENTS.md 和根目录 `AGENTS.md` 链接过去；仓库里不再有指向旧文件名的引用。

## 完成的标志

1. 三个文件都按 `agentsmd-enhance-cn` skill 处理过。
2. 下面这条命令没有输出（`kb/plans`、私有会话归档、`kb/notes` 是历史记录，不改）：
   ```bash
   grep -rnE "(apps/(server|web|e2e)|experiments)/README\.md" --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=.live --exclude-dir=tmp . | grep -vE "^\./kb/(plans|sessions|notes)/"
   ```
3. 四个 AGENTS.md（根目录和三个 app）以及 `kb/docs/` 里提到的每个路径都存在；用「…」引用的小节，在目标文件里有同名标题。原来指向某一节、而这一节被拆走了的引用，改成指向新位置。
4. 根目录 `AGENTS.md` 的「Documentation」列出了每一份新拆出的文档，写法与现有条目一致（路径 — 什么时候读，讲什么）；「模块」表和「本地开发环境」里的引用也跟着更新。
5. 删掉的每一段内容都有去向：搬到了哪里；或者是重复的（写明在哪里已有）；或者已过时（写明依据哪段代码）。这些写进会话总结。

## 已定的事

| 问题 | 决定 | 谁定的 |
|---|---|---|
| 用什么方法优化 | 每个文件都用 `agentsmd-enhance-cn` skill | 用户 |
| 拆出来的文档放哪里 | 根目录的 `kb/`，具体是 `kb/docs/`（skill 和现有文档索引都用这个目录），不在 app 目录里另建 | 用户；`docs/` 子目录是派发方定的 |
| 根目录 AGENTS.md | 需要时同步更新 | 用户 |
| 几个 agent 做 | 一个 agent 依次做 server → web → e2e，因为三者都要改根目录 AGENTS.md 和 `kb/docs/`，并行会互相覆盖 | 派发方 |
| 过时的内容 | 以代码为准改正，不只是删掉 | 派发方（skill 的要求） |

## 范围

- `apps/server/AGENTS.md`：HTTP 接口、推送、会话视图的数据结构这类参考内容，Web 的开发者也要读，适合拆成 `kb/docs/` 下的文档。拆成一份还是几份、叫什么名字，你决定。留在 AGENTS.md 里的是在 `apps/server` 里写代码时必须知道的：怎么运行、约定、迁移的注意事项、去哪里查接口。
- `apps/web/AGENTS.md`、`apps/e2e/AGENTS.md`：同样处理。它们已经比较短，可能不需要拆，以精简和校正为主。
- 引用的修正：根目录 `AGENTS.md`、`kb/docs/`、`kb/known-issues.md`、`kb/next-up.md`、`kb/todo.md`、各 app 的 AGENTS.md 和 DESIGN.md、代码里的注释和字符串。`experiments/README.md` → `experiments/AGENTS.md` 也一并改。

## 不做的事

- 不改 `apps/dispatcher/AGENTS.md`、`experiments/AGENTS.md` 的内容（只改其中指向旧文件名的引用）。
- 不改 `kb/plans`、私有会话归档、`kb/notes` 里的历史记录。
- 不改代码的行为。代码里只动注释和字符串里的文档路径。
- 不重写 `kb/docs/` 里现有文档的内容，只修它们的引用。

## 怎么做

- 拆分前先对照代码核实，尤其是接口、错误码、状态名：拆出去的文档会被当作依据（Web 的假 Server 就是照着 Server 的文档手写的，见 `kb/known-issues.md`），写错比没写更糟。
- 遵守根目录 AGENTS.md 的写作风格：中文、短句、直接陈述。
- 只改了文档和注释，不需要跑测试；如果改了 `.ts` 文件，跑一次 `pnpm typecheck`。不需要启动 process-compose。

## 约束

- 在 master 上直接提交，可以分几次提交（例如每个 app 一次）。只 `git add` 你改的文件，派发方可能在同一个 checkout 里提交。
- 根目录 `AGENTS.md` 的改动单独提交，提交说明里写明原因（根目录 AGENTS.md 的规则）。
- 不 push，不合并别的分支。

## 完成时

- 用 `/kb` skill 写会话总结 `私有归档·2026-10-03-apps-agentsmd-enhance.md`：每个文件删了什么、搬到哪里、改正了哪些过时内容（依据哪段代码）、新建了哪些文档；你不同意这份说明的地方。
- 发现文档与代码不一致、但不属于这次该改的（例如代码本身像是有问题），记进 `kb/known-issues.md`。
- 最后回复一句：完成了，会话总结在哪里。
