---
created: 2026-11-06
tags:
  - hosted
  - web
  - review
  - brief
---

# 执行 brief：离线外壳发布前的独立 review 和验收标准 5 走查

- 执行：Codex，在 `~/Code/vibench` 的 master 上做。**只审查和走查，不改产品代码**，发现的问题写进报告，由协调者安排修复。
- brief 由协调者（Claude）写。用户要求发布前先做一次独立 review。
- 被审的提交：`a94415a7`（托管 Web 的离线外壳和加载提示）。
- 开始前读：plan `kb/plans/2026-11-05-hosted-offline-shell.md`、开发总结 `私有归档·2026-11-05-hosted-offline-shell.md`、`apps/web/AGENTS.md`、`kb/docs/web/hosted.md`、`kb/docs/stack.md`、`kb/docs/acceptance.md` 里和托管页面有关的部分。

## 背景

托管 Web（`app.vibench.dev`，现在在 vibench-hosted）的 service worker 变成了离线外壳：已装的主屏幕 App 打开时用本机存的页面，不再等网络。这个改动影响所有已装的 App。出错的后果可能是 App 打不开，直到发布 `rollback` 后再打开一次才恢复，所以发布前要有一次不依赖开发者视角的审查。

## 第一部分：代码审查

看 `git show a94415a7`，重点是会让 App 打不开、卡住或拿到错误页面的问题：

- **service worker**（`apps/web/sw/shell.ts`、`apps/web/sw/sw.ts`）：预缓存是不是真的要么全有、要么全无（中途失败、iOS 中途结束 worker、同名缓存残留）；哈希核对；导航、`/probe`、深链接、`/__download/`、非 GET、跨源、不在清单里的路径各自怎么回答；fetch 处理里有没有会抛错或永远不 resolve 的路径；只留两代缓存时被接管的旧页面会不会坏。
- **更新和版本闸门**（`src/lib/shell-update.ts`、`src/lib/shell-protocol.ts`、`src/lib/connection/version-control.ts`、`reload.ts`、`version-notice.ts`、`src/hosted/main.tsx`）：会不会来回刷新、卡在「正在下载新版本」、错过 `shell-ready` 消息、首次安装时误报「新版本已就绪」；刷新前草稿交接是否照旧。
- **加载提示和文档顺序**（`build/web-build.ts`、`src/hosted/stylesheet.ts`、`vite.config.ts`）：样式表改成不挡渲染、主题脚本改 `async` 之后，正常网络下会不会出现没样式的一帧或主题闪动；CSP 是否仍然只允许同源脚本。
- **本机构建**：本机页面和 live 的行为是否真的没变（worker 不缓存、没有加载提示）。
- **信任模型**：`kb/docs/web/hosted.md`「信任模型」的四条规则是否仍然成立，例如缓存里会不会混进主机的内容。

每条发现写清：严重程度、`文件:行`、具体的输入或状态会导致什么错误结果。不确定的标为「疑似」，并写出怎么验证。测试已经全量跑过（总结「测试结果」），不要再跑全量，只跑你核对某个问题时需要的单个文件。

## 第二部分：验收标准 5 走查

plan 的验收标准 5：主机先升级到新的接口版本、App 里的页面是旧的时，顶部显示「正在下载新版本」，下载好后自动刷新一次进入新版本；静态站上没有新版本时只提示、不刷新。开发时只有逻辑测试和故事，没有实际走过。

- 用 `pnpm stack --hosted`（`apps/e2e`，端口由系统分配，见 `kb/docs/stack.md`）在真实浏览器里走一遍这两种情况。不要用 `dev` 组，也不要碰 live。
- 需要一个接口版本更高的 Server 或托管构建做对照时，在仓库外建一个临时副本（例如 `git worktree add --detach /tmp/vibench-review-<随机>`），只在副本里改版本号、构建，用完 `git worktree remove` 删掉。不要在 master 上改版本号。
- 走不通的话，写明卡在哪一步、为什么，以及最接近的替代检查做了什么。
- 截图和日志放 `tmp/2026-11-06-hosted-offline-shell-review/`。走查结束确认 stack 的进程都已退出；用了 `agent-browser` 的话运行 `mac-dev-cleanup --only browser --min-age 2`。

## 约束

- 不改 `apps/`、`packages/` 下的任何文件，不提交依赖变化。
- 同一个仓库里还有别的会话在提交：只 `git add` 你的报告，提交用 `git commit -- <路径>`。不要 push，不要发布托管 Web。
- 不要改 `AGENTS.md`、`kb/known-issues.md`、`kb/next-up.md`。

## 完成后

写报告 `kb/reviews/2026-11-06-hosted-offline-shell-review.md`：先给结论（可以发布 / 修完某几条再发布），然后是按严重程度排序的发现、走查结果和证据路径，最后链接 plan 和开发总结。提交它。
