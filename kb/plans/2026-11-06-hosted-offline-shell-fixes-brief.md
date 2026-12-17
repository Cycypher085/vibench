---
created: 2026-11-06
tags:
  - hosted
  - web
  - service-worker
  - brief
---

# 执行 brief：修复离线外壳 review 的两条 P2

- 执行：Claude，在 `~/Code/vibench` 的 master 上做。
- brief 由协调者（Claude）写。用户要求发布前先 review，review 结论是修完这两条再发布。
- 开始前读：review 报告 `kb/reviews/2026-11-06-hosted-offline-shell-review.md`（两条发现的触发条件、复现和证据都在里面）、plan `kb/plans/2026-11-05-hosted-offline-shell.md`、开发总结 `私有归档·2026-11-05-hosted-offline-shell.md`、`apps/web/AGENTS.md`。

## 要修的两条

1. **样式表在入口运行前就失败了，页面永远停在加载提示**（`apps/web/src/hosted/stylesheet.ts`，`src/hosted/main.tsx` 等它）。一次短暂的网络失败就会触发，网络恢复后也不会自己好，只能手动刷新。要求：入口运行时样式表已经失败，也能结束等待；网络恢复后能自己加载成功，或者给出一个能结束的出错状态和重试办法。不能永远等。
2. **安装到一半被结束、留下的半套缓存，会挤掉真正上一代的缓存**（`apps/web/sw/shell.ts` 的 `install`、`prune`）。A 正在用，B 装到一半被结束，C 装好并接管后，清理保留了 B、删掉了 A，A 的页面再懒加载自己的代码块就失败。要求：清理和读取时，没装完的缓存不能算作一代；正在用的完整缓存不能被重装同名缓存的清理破坏。

具体怎么改由你决定，review 的「建议」可以参考，不必照做。

## 完成的标准

- 两条各有一个先失败、修好后通过的回归测试：第 1 条在真实构建的浏览器检查里覆盖「样式表先失败、入口后运行、网络恢复」，Chromium 和 WebKit 都要；第 2 条覆盖「A 正在用、B 中断、C 接管」后 A 的代码块仍能取到。review 的复现脚本 `tmp/2026-11-06-hosted-offline-shell-review/reproduce-orphan-cache.ts` 可以参考。
- 原有的离线外壳测试仍然通过；`apps/web` 收尾跑一次 `pnpm test` 和 `pnpm typecheck`。
- 改动影响到 plan 或 `kb/docs/web/hosted.md` 里写的行为时，同步改它们。

## 怎么做

- 先写能复现问题的测试，确认它失败，再改实现（根目录 `AGENTS.md` 的 bug 修复规则）。
- 测试按根目录 `AGENTS.md`「开发」的规则：改的过程中只跑相关文件，收尾时 `apps/web` 跑一次全量。
- 在 `apps/web` 里用 Edit/Write 改 `.ts`、`.tsx` 会触发格式化钩子，把整个文件重排。改已有文件时用替换脚本（放在 `tmp/`），避免无关的格式变动混进提交。

## 约束

- 同一个仓库里还有别的会话在提交：只 `git add` 你改的文件，提交用 `git commit -- <路径>`，不要直接 `git commit`；不要 push。
- 不要发布托管 Web，不要碰 live。
- 根目录的 `AGENTS.md`、`kb/known-issues.md`、`kb/next-up.md` 由协调者改；要改的地方写进总结。

## 完成后

在开发总结 `私有归档·2026-11-05-hosted-offline-shell.md` 末尾加一节「review 后的修复」：每条怎么修的、对应的测试、全量测试结果。「遗留问题」里关于样式表失败的那条随之更新。然后提交。
