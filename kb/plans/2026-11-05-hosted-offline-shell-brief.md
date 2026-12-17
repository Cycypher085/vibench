---
created: 2026-11-05
tags:
  - hosted
  - web
  - brief
---

# 执行 brief：托管 Web 的离线外壳和加载提示

- 执行：Claude，在 `~/Code/vibench` 的 master 上做。
- 要做的事全在 plan 里：`kb/plans/2026-11-05-hosted-offline-shell.md`。PRD 是用户确认过的，不要偏离；做不到的地方停下来，在终端里说明，等用户决定。Tech Design 是协调者（Claude）写的，你有更好的做法可以改，在总结里写明改了什么、为什么。
- 开始前读：plan、`apps/web/AGENTS.md`、`kb/docs/web/hosted.md`、`kb/docs/web/data.md`「接口版本闸门」「刷新前的草稿交接」、`kb/docs/storybook.md`。

## 完成的标准

plan「实施步骤」全部勾上；`apps/web` 的 `pnpm test`、`pnpm typecheck` 通过；plan「测试与验证」里每条验收标准都有对应的自动测试或写明的实机步骤。

## 同时在这个仓库里工作的人

- Astra 在把托管 Web 搬到香港，改 `deploy/hosted/`、`kb/docs/deployment.md`，写 `私有归档·2026-11-05-hosted-web-to-hk.md`。
- Codex 在分析加载路径，只写 `kb/notes/2026-11-05-hosted-critical-path.md`，构建输出在 `tmp/bundle-analysis/`。
- 还有一个不相关的 Claude 会话也在这个仓库里提交。

所以：只 `git add` 你改的文件，提交用 `git commit -- <路径>`，不要直接 `git commit`；不要 push。上面那些文件你不要动。`kb/docs/deployment.md` 要补的回滚说明写进总结，由协调者加。

## 不要做

- 不要发布托管 Web（`pnpm hosted ...`），不要碰 live（`pnpm live ...`）。发布要等 Astra 搬完，由协调者安排。
- 根目录的 `AGENTS.md`、`kb/known-issues.md`、`kb/next-up.md` 由协调者改；要改的地方写进总结。

## 怎么做

- 数据和逻辑先写测试再实现（plan 的步骤已经按这个顺序排）。界面状态按 `kb/docs/storybook.md` 在故事里加断言，截图存到 `tmp/2026-11-05-hosted-offline-shell/`。
- 测试按根目录 `AGENTS.md`「开发」的规则：改的过程中只跑相关文件，收尾时 `apps/web` 跑一次全量。
- 在 `apps/web` 里用 Edit/Write 改 `.ts`、`.tsx` 会触发格式化钩子，把整个文件重排。改已有文件时用替换脚本（放在 `tmp/`），避免无关的格式变动混进提交。

## 完成后

写 session 总结 `私有归档·2026-11-05-hosted-offline-shell.md`：做了什么、测试结果、你偏离 Tech Design 的地方和理由、发布后要在 iPhone 上走的实机步骤（对应 plan「测试与验证」的实机一列）、还没做的事。
