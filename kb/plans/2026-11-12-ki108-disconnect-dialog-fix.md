# KI-108 修复：「确认断开」弹层在点击前被卸载，修好后重新发布

- 执行：herdr 里派出的 Claude agent，在主 checkout `/Users/alice/Code/vibench` 的 master 上直接做，不开 worktree、不开分支。
- brief 作者：协调的 Claude（用户 2026-11-12 要求「修复并重新发布，确保最后测试和发布成功」）。下面标「协调者定」的决定用户没有逐条确认，你有更好的理由可以不同意，在总结里写明。
- 开始前读：根目录 `AGENTS.md`（「测试」一节）、`apps/e2e/AGENTS.md`、`apps/web/AGENTS.md`、`kb/docs/web/hosted.md`（托管 Web）、`kb/docs/deployment.md`（发布托管 Web、中转、live 那几节），`kb/known-issues.md` 的 KI-108 和 KI-92。

## 背景

用户运行 `./deploy_all.sh`，发布前的 `pnpm test:hosted` 失败，所以什么都没发布。失败的用例：

```
test/hosted-push.test.ts > push spec 3 · where a click goes > two tabs: an entry read before the pairing changed goes home; …
TimeoutError: locator.click: Timeout 30000ms exceeded.
  - waiting for getByRole('button', { name: '确认断开' })
  - element is not stable … element was detached from the DOM, retrying
 ❯ disconnect test/hosted-push.test.ts:129   ← 测试第 432 行调用
```

完整日志：`tmp/test-runs/hosted-20261112-130308.log`。

这不是偶发：`tmp/test-runs/` 里这条用例在 11-11 18:32、18:51、20:20 都通过，从 11-11 22:34 起连续 6 次全部失败（22:34、23:22，11-12 07:49、09:33、12:12、13:03）。Issue #59 的验收会话已经登记了 KI-108（还没提交），说单文件跑也失败，去掉 #59 的顶栏 ＋ 也失败。

这段时间改了 Web 的提交里最可疑的两个（协调者推测，未验证）：

- `f5fe1688` 22:21 fix(web): 页面加载的占位带上顶栏（回家、菜单），与目标页面同宽（`apps/web/src/app/PageLoading.tsx`）
- `bd9d98b3` 22:08 fix(web): 页面加载的 skeleton 跟随目标页面的宽度（`PageLoading.tsx`、`routes.tsx`）

一种可能的机制：加载占位里也有一个顶栏和账号菜单；打开断开对话框时，某个懒加载或 Suspense 让占位替换掉真正的页面，顶栏重新挂载，对话框的状态就丢了。也可能是测试的 `getByRole('button', { name: /导航与账号|e2e/i }).first()` 点到了占位里的那个按钮。这只是线索，要你查证。

## 目标

找到根因并修掉，让这条用例稳定通过；如果真实的托管页面里用户点「断开这台主机」也会这样，要在 Web 的代码里修，不能只改测试。然后重新运行 `./deploy_all.sh --yes`，让 hosted 检查和三项发布（中转、live、托管 Web）都成功。

## 完成的标准

1. 有一个确定性的复现：修之前稳定失败，修之后通过。可以是原来那条 e2e 用例（它现在每次都失败，本身就算确定性复现），也可以在 Web 的单元测试或故事里补一个更小的复现。
2. `apps/e2e` 里单独跑 `hosted-push.test.ts` 全部通过；收尾在根目录跑 `pnpm test --changed` 和 `pnpm typecheck`，都通过。
3. `./deploy_all.sh --yes` 跑完退出码 0：`pnpm test:hosted` 全部通过，中转、live、托管 Web 都发布到包含修复的 master 提交；然后 `./deploy_all.sh --dry-run` 显示三项都已经是当前 master。
4. 修复和总结已经提交到 master。

## 已经定下的决定

| 问题 | 决定 | 谁定的 |
|---|---|---|
| 要不要重新发布 | 要。用户明确要求修好后重新发布，所以授权你运行 `./deploy_all.sh --yes`。部署 live 会结束 live 上正在进行的会话，用户已经知道 | 用户 |
| 修 Web 还是修测试 | 真实用户会遇到的就修 Web。只有确认是测试自己的问题（例如点错了按钮、页面并没有替换顶栏）才改测试，并在总结里写明依据 | 协调者定 |
| 能不能用重试或加等待让它变绿 | 不能用 `force: true`、加 sleep、加大超时、重试来盖住问题；那样真实用户点断开时对话框仍会消失 | 协调者定 |
| 发布前要不要单独跑一次完整的 `pnpm test:hosted` | 不要。`deploy_all.sh` 自己会跑一遍完整的托管检查（约 8 分钟）。你只跑相关文件 | 协调者定 |

## 范围

- 查清 `disconnect()` 这一步时页面上发生了什么：是谁让对话框从 DOM 里消失的（Playwright trace、截图、在页面里记 MutationObserver，都可以）。
- 在 Web 里修掉根因（多半在 `apps/web/src/app/PageLoading.tsx`、`routes.tsx` 或顶栏与账号菜单的组件里，以你查到的为准）。
- 确认修复没有破坏 `f5fe1688`、`bd9d98b3` 想要的效果：页面加载时的占位仍然带顶栏，宽度和目标页面一致。
- 重新发布，见下面「发布」。

## 不在范围

- 不改 #59 的顶栏 ＋ 和新建入口（KI-108 记录里已经排除了它）。
- KI-92（hosted-push 偶发等不到通知）不在这次修。
- 别的失败测试如果出在这次没改的文件里，报告出来，不去追（AGENTS.md「测试」）。

## 怎么做

- 修 bug 先复现（TDD）：先让它在你手上失败一次，看清是什么，再改代码。
- 改的过程中只跑相关文件：`apps/e2e` 里单独跑 `hosted-push.test.ts`（托管检查要的环境变量见 `apps/e2e/AGENTS.md` 和 `package.json` 的 `test:hosted`），可以用 vitest 的 `-t` 只跑这一条。不要连跑几十次、不要并行开几组、不要叠在别的测试上：用户在用这台机器，CPU 被占满他会注意到（AGENTS.md「修偶发失败靠确定性复现，不靠连跑」）。
- `apps/web`、`apps/server`、`apps/relay` 的 `.ts`/`.tsx` 用 Edit/Write 改会触发格式化 hook，把整个文件重新格式化。改这些文件时用一个替换脚本（放在 `tmp/`）写入，让 diff 只含你的改动。
- 不要动 live：不在 `vibench-live/` 里改代码或提交，不读 `.live/` 里的文件，除了 `deploy_all.sh` 不要运行别的 `pnpm live deploy/down`。

## 发布

0. **发布前的关卡（用户要求）**：运行 `deploy_all.sh` 之前，先单独跑失败的那条用例（`hosted-push.test.ts` 的 `two tabs: an entry read before the pairing changed…`），在修好的代码上通过之后，再跑整个 `hosted-push.test.ts`，也通过。这两步没通过，就不运行 `deploy_all.sh`。
1. 修复提交后，在主 checkout 根目录运行 `./deploy_all.sh --yes`（要在 master 上）。它会先跑完整的 `pnpm test:hosted`，然后构建、发布中转、live、托管 Web，总共十几分钟，可能超过一次前台命令的时限，用后台运行并等它结束。
2. 如果 hosted 检查又失败：
   - 还是这条用例：说明没修好，回去继续查，不要直接再发。
   - 是 KI-92 那种「timed out … waiting for 1 notifications」：这是已知的偶发问题，可以再运行一次 `./deploy_all.sh --yes`，最多再一次。
   - 是别的失败：读日志判断。是你的改动弄坏的就修；和你的改动无关的，停下来，在总结里报告，不要硬发。
3. 发布阶段（构建或上传）失败：读输出，按 `kb/docs/deployment.md` 排查；需要改 VPS 或 deploy 仓库的，停下来报告，不要自己改。
4. 全部 `./deploy_all.sh` 尝试加起来不超过 3 次，到了还没成功就停下报告。
5. 成功后跑 `./deploy_all.sh --dry-run`，确认三项都已经是当前 master。

## 约束

- 只改修复需要的文件（`apps/web`、必要时 `apps/e2e/test/hosted-push.test.ts`）。
- 提交只带自己的文件：`git commit -- <路径>`，不要裸 `git commit`，因为工作区是共用的。别的 agent 留下的未提交改动（例如 `kb/known-issues.md`、`kb/notes/deepseek-harness-notes.md`）不要提交，也不要改、不要还原。
- `kb/known-issues.md` 的 KI-108 由协调者在你完成后更新，你不要改。
- 不要 push 到 GitHub，不要合并、变基别的分支。

## 完成时

- 写总结到 `私有归档·2026-11-12-ki108-disconnect-dialog.md`，和修复一起提交（或单独一个 docs 提交）。写清：根因（附证据）、改了什么、为什么是改 Web（或为什么只改测试）、复现怎么做、单文件和 `--changed` 的结果、每次 `./deploy_all.sh` 的结果和日志路径（`tmp/test-runs/hosted-*.log`）、最终发布到的提交、你自己做的、brief 里没写的决定。
- 截图或 trace 放在 `tmp/2026-11-12-ki108-disconnect-dialog/`，总结里写路径。
- 测试和发布用的进程、浏览器都要清理掉，不要留下来。
