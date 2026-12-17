---
created: 2026-11-04
tags:
  - server
  - web
  - http
  - api-version
---

# 已结束的 Issue 不能改设置；去掉为旧 Server 留的兜底分支

- **执行**：herdr 里的 Claude `web-decisions`，在当前 checkout（master）上工作，不开 worktree。
- **brief 由派发方 Claude 写**。两个决定是用户定的，下表标明了哪些细节是派发方定的；你不同意可以在总结里说。
- **开始前读**：
  - 根目录 `AGENTS.md`，尤其「改了 Web 与 Server 之间的接口就加 `API_VERSION`」「HTTP 结构只在 `packages/http` 声明」「测试按改动跑」
  - `apps/server/AGENTS.md`、`apps/web/AGENTS.md`、`packages/connection/AGENTS.md`
  - `kb/docs/server-api.md` 的 Issue 一节（`PATCH /api/issues/:id` 那一行）
  - 审查报告 `kb/reviews/2026-11-04-web-docs-review.md`「顺带发现」第 6、8 条

## 背景

- **已结束的 Issue**：`server-api.md` 写着「已启动的 Issue（包括已结束的）可以改额外验收要求、执行 Agent 配置……」，`issues.ts` 的 `update` 也不查是否已结束。Web 不给入口（`IssueMeta.tsx`），但直接打开修改地址仍是能保存的设置页（`IssueFormPage.tsx` 的 `StartedSettings`）。
- **兜底分支**：根目录 AGENTS.md 规定版本不一致时 Web 停用、不做向后兼容。可 `packages/http` 里还有一批注释写着 "Older servers omit this / do not send it" 的可选字段，Web 也照着写了兜底分支和「旧 Server 没有时……」的说法。版本闸门之下，这些分支走不到。

## 目标

1. 已结束（done、cancelled）的 Issue 不能改设置：`PATCH /api/issues/:id` 回 409，什么都不改，也不推送。Web 打开已结束 Issue 的修改地址，不再给能保存的表单。重新打开之后又能改。
2. 删掉为旧 Server 留的兜底：这些字段在 `packages/http` 里改成必填，Web 删掉对应的分支和说法。

## 做完的标准

- **Server**：
  - 行为测试覆盖三种情况：已结束的 Issue PATCH 回 409 `issue_ended`，数据和推送都不变；重新打开后能改；草稿和进行中照旧。先写测试、看它失败，再实现。
- **Web**：
  - 已结束的 Issue 打开修改地址时，有一个状态写明不能修改、重新打开后可以改，在故事里加断言。
  - 页面打开时 Issue 还没结束、保存时已经结束（Server 回 409 `issue_ended`），有一个故事演这种情况。
  - Storybook 的假 Server 跟 Server 一样拒绝。
- **兜底**：
  - `packages/http` 里所有「旧 Server 不发」的可选字段都核对过 Server 是否每次都发：每次都发的改成必填，并删掉注释里 older servers 的说法；不是每次都发的，在总结里说明为什么留着。
  - Web 里依赖这些字段可缺的 `?? []`、`=== undefined` 分支和「旧 Server」的注释都删掉，假 Server 的数据补齐这些字段。
- **版本和指纹**：`API_VERSION` 加一（两件事合用这一次），按 `packages/connection/AGENTS.md` 更新 `apps/server/src/http/api-contract.ts`，在根目录运行 `pnpm api:contract --record --base HEAD` 追加指纹，只追加，不改写已提交的。
- **测试**：改动过程中只跑相关文件；收尾时 `apps/server`、`apps/web` 各跑一次 `pnpm test`，加上 `pnpm typecheck`，都通过。改到别的包（`packages/http`、`packages/connection`）就跑它们自己的测试。不在根目录跑全量。
- **文档跟着改**：
  - `kb/docs/server-api.md` 里 PATCH 那一行和错误码说明；
  - 被删掉的字段在 server-api.md 里「旧 Server 没有」之类的句子；
  - `kb/docs/web/` 里讲这两件事的句子（`workbench.md` 的设置页、各份里「Server 没给时按没有数据显示」这类为旧 Server 写的话）。

## 已经定了的

| 问题 | 决定 | 谁定的 |
|---|---|---|
| 已结束的 Issue 能不能改设置 | 不能 | 用户 |
| 为旧 Server 留的兜底分支 | 不需要，删掉 | 用户 |
| 拒绝时的错误 | 复用 409 `issue_ended`（接力、worktree、交报告已经在用），说法类似「Issue 已结束，重新打开后才能修改」 | 派发方 |
| 兜底的范围 | 只删「旧 Server 不发这个字段」的分支。历史数据里本来就是 null 的值不是兜底，照留，不补造（根目录 AGENTS.md「历史未知值不补造」），例如功能上线之前的会话没有 context 占用或 `claudeRuntime`。不认识的枚举值原样显示的规则不在这次范围 | 派发方 |
| Web 上已结束 Issue 的修改地址显示什么 | 一段说明加回到 Issue 的链接，不显示表单；具体样子照 `DESIGN.md` 你定 | 派发方 |

## 不做的事

- 不删别的疑似死代码（`handoverNote`、`WorktreeCard` 不传 `bare` 的样子），它们还在 `kb/next-up.md` 里等用户定。
- **不改 `kb/docs/storybook.md`、`apps/web/DESIGN.md`、`apps/web/PRODUCT.md`、`kb/docs/agent-messages.md`**：另一个 agent（`neighbor-docs`）正在改它们。需要改的写进你的总结，派发方转给它。
- `kb/docs/server-api.md` 也归 `neighbor-docs`，但它等你提交之后才动这份。你只改你的改动让它变错的句子，不顺手整理别的段落。
- 不部署 live，不碰 `.live/`。

## 怎么做

- **格式化钩子**：用 Edit / Write 改 `.ts`、`.tsx` 之后，有钩子会用 biome 重新格式化整个文件。实测 `apps/server` 的文件会被改写近两百行，`apps/web` 的没变。
  - `apps/server`、`packages/` 下的源文件用 Python 脚本做精确替换（断言锚点只出现一次），脚本放在 `tmp/2026-11-04-web-decisions/`。
  - `apps/web` 下用 Edit 之后看一眼 `git diff --stat`，一个文件出现几十上百行无关改动就撤回，改用脚本。
- 用到 dev 环境就用已经在运行的（`process-compose process list -o wide`，控制端口 4629 在 `.pc_env`），不要停别人起的进程。这次不改会话逻辑和 Dispatcher，不需要真实 claude 的验收走查。
- 同一时刻只跑一个全量测试，不要放到后台跑着同时改代码。

## 约束

- **提交**：
  - `packages/http` 的改动单独提交，说明里写明原因（根目录 AGENTS.md）；
  - 其余按模块分提交，说明用中文；
  - 只 `git add` 你改的文件，同一个 checkout 里别的 agent 也在提交；
  - 不 push。
- 不改 `kb/next-up.md`、`kb/todo.md`、`kb/known-issues.md` 和两份 AGENTS.md 的结构。范围以外的发现写进总结的「顺带发现」。

## 做完后

- 写会话总结 `私有归档·2026-11-04-web-decisions.md`，内容包括：
  - 两件事各改了什么；
  - 新的 API_VERSION；
  - 每个原来可选的字段改成必填还是留着、理由；
  - 测试结果（各包 `pnpm test` 的通过数）；
  - 要 `neighbor-docs` 改的相邻文档句子；
  - 你自己拿主意的地方。
- 在终端里回复：提交号、新的 API_VERSION、测试结果、你自己拿主意的地方。
