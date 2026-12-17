---
created: 2026-11-06
tags:
  - hosted
  - web
  - performance
  - brief
---

# 执行 brief：首页不再静态带上结束确认和未合并确认的整块代码

- 执行：Codex，在 `~/Code/vibench` 的 master 上做。
- brief 由协调者（Claude）写。做这一项是用户 2026-11-06 的决定。
- 开始前读：`kb/notes/2026-11-05-hosted-critical-path.md`（尤其第 3、4 节的 `home-extract` 变体）、`apps/web/AGENTS.md`、`kb/docs/storybook.md`、`apps/web/DESIGN.md`。分析用的脚本和变体在 `tmp/bundle-analysis/`。

## 背景

托管 Web 已配对冷启动时，首页（HomePage、IssueColumn）静态引用了 `EndConfirm`、`UnmergedConfirm` 和几处常量，把它们背后的大量代码一起带进了第三轮下载。分析里的 `home-extract` 变体把这些拆成小模块后，首屏 JS 压缩后少 49.4 KiB、少 8 个请求，第三轮从 76,039 B、22 块降到 25,349 B、14 块。

## 目标

按 `home-extract` 的思路改正式代码：首页和 IssueColumn 只引用轻量的模块，结束确认、未合并确认在需要时才带上重的部分。用户看到的行为完全不变。

## 完成的标准

- 用分析里的同一套口径重新量一次，写出改前、改后的首屏 JS 字节数（压缩后）、模块数、轮次。和 49.4 KiB 差得多的，说明原因。
- 行为不变：结束确认、未合并确认、合并按钮、键盘和读屏的行为都和以前一样。相关故事都通过；缺少断言的地方补上（按 `kb/docs/storybook.md`）。弱网下弹层第一次打开要等代码加载的话，要有加载中和失败可重试的状态，不能空白或没反应。
- 没配对的托管页面仍不引入应用运行时的模块（`apps/web/AGENTS.md`，构建测试里有检查）。
- `apps/web` 收尾跑一次 `pnpm test` 和 `pnpm typecheck`，都通过。

## 不在范围内

- **不改字体**：用户明确不做。
- 分析里的其他办法（路由懒加载、配对后预加载首页、`manualChunks`、zod 替换等）这次都不做。
- 不发布托管 Web，不碰 live。

## 怎么做

- 测试按根目录 `AGENTS.md`「开发」的规则：改的过程中只跑相关文件，收尾时 `apps/web` 跑一次全量。
- 在 `apps/web` 里用编辑工具改 `.ts`、`.tsx` 时，格式化钩子可能把整个文件重排。改已有文件时用替换脚本（放在 `tmp/`），避免无关的格式变动混进提交。
- 测量用的构建输出放 `tmp/`，不要写 `apps/web/dist-hosted/`。

## 约束

- 同一个仓库里还有别的会话在提交：只 `git add` 你改的文件，提交用 `git commit -- <路径>`。不要 push。
- 根目录的 `AGENTS.md`、`kb/known-issues.md`、`kb/next-up.md` 由协调者改；要改的地方写进总结。

## 完成后

写 session 总结 `私有归档·2026-11-06-home-confirm-extract.md`：改了什么、改前改后的测量数字和复现脚本、测试结果、故事截图位置（`tmp/2026-11-06-home-confirm-extract/`）、还没做的事。提交。
