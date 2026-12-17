# 依赖补丁

这里的补丁由 pnpm 在安装时打上（`pnpm-workspace.yaml` 的 `patchedDependencies`）。补丁只对写明的那个精确版本生效，所以打了补丁的依赖在用它的包里钉死版本，升级时照下面各节的步骤判断补丁还要不要。

## `@codemirror/commands@6.11.1`

- **改了哪里**：撤销记录的 `mapEvent`，一处（上游 `src/history.ts`；发布包里是 `dist/index.js` 和 `dist/index.cjs` 各一行）。一个撤销步骤里存着的 effect，位置按「撤销这一步之后的文档」写。不进撤销记录的改动（`addToHistory: false`）到来时，上游拿这次改动本身去换算这些位置，等于把它们当成撤销之前的文档里的位置。补丁改用 `before`：同一个函数里已经算好、起始选区也在用的那份换算。
- **为什么**：新建会话弹层的第一条消息里，Goal 标签的文字由上方的 Goal 输入框写入，这种写入不进撤销记录（`apps/web/src/features/prompt-text/codemirror/tags.ts` 的 `boundSpec`、`boundFollowUp`）。撤销时标签放回哪里，是存在撤销步骤里的 effect（`restoreTag`、`placeTag`）。按上游的换算，输入框写过之后撤销，标签会落到别处，甚至落到文档之外、抛 RangeError。行为说明在 `kb/docs/web/workbench.md`「会话提示词编辑器」的「编辑器的撤销」。
- **影响范围**：依赖图里只有 `apps/web` 用这个包。不带 effect 的撤销记录不受影响：提示词页的模板编辑器由 `apps/web/test/template-editor-undo.test.tsx` 守着。
- **上游**：6.11.1 对应的源码是 <https://github.com/codemirror/commands/blob/5d2ddbbf485a7e8b17c69cf58ebaebf8e375036c/src/history.ts>。没有向上游报告（用户 2026-11-23 的决定）。
- **升级时**：
  1. 去掉 `pnpm-workspace.yaml` 里这一条，把 `apps/web` 的 `@codemirror/commands` 装到新版本（仍然钉死，不带 `^`）。
  2. 在 `apps/web` 里跑 `pnpm test test/prompt-tags.test.ts test/prompt-undo.test.ts test/prompt-undo-model.test.ts`。
  3. 全部通过，说明上游已经修了：删掉补丁文件和这一节。有失败（6.11.1 不打补丁时，「全选连正文一起删掉、表单改了 Goal」「删掉前面的空格，上面填 g，撤销」等用例会失败，随机序列那个文件也失败），就对着新版本的 `mapEvent` 重做：`pnpm patch @codemirror/commands@<新版本>`，改同一处，`pnpm patch-commit <目录>`。
  4. `pnpm patch-commit` 会顺手重排 `pnpm-workspace.yaml` 的引号、重新解析 lockfile 里无关的 peer 依赖。提交前看一眼这两个文件的 diff，只留补丁相关的行，再用 `pnpm install --frozen-lockfile` 确认装得上。
