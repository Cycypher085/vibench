---
created: 2026-11-05
tags:
  - hosted
  - web
  - performance
  - brief
---

# 托管 Web：已配对冷启动的加载路径分析

- 执行：Codex，在 `~/Code/vibench` 的 master 上做。**只分析，不改产品代码**。
- brief 由协调者（Claude）写。
- 开始前读：`apps/web/AGENTS.md`、`kb/docs/web/hosted.md`、`kb/known-issues.md` 的 KI-101、`apps/web/vite.config.ts`、`apps/web/src/hosted/main.tsx`、`apps/web/src/app/hosted-app.tsx`。

## 背景

托管 Web（`app.vibench.dev`）有新版本发布后，iPhone 主屏幕 App 第一次打开要重新下载代码。线路差的时候会一直白屏（KI-101）。下面是 iPhone 上 Safari 远程检查器在一次已配对的冷启动中看到的情况（构建 `5ccb3769`）：

- `index.html` 引用了入口 `index-*.js`（压缩后 89 KB，未压缩 268 KB），并预加载 `dist-*`、`connection-notice-*`、`preload-helper-*` 三个文件。
- 入口运行、读完配对后，动态加载 `hosted-app-*`（14 KB），同时预加载它的依赖 `pairing-browser-*`（58 KB）和 `DisconnectSheet-*`（110 KB）。线路差的时候，这两块卡了 3 分钟。
- 之后才连中转，再加载首页的路由代码块（HomePage、IssueColumn、use-session-title、file-search 等十几个）和两个字体。
- 一共约 36 个请求、400 KB（压缩后），分三四轮先后发出。

Rollup 给共享代码块起的名字取自其中一个模块，所以 `pairing-browser`、`DisconnectSheet` 里实际装的是什么，现在不知道。

## 要回答的问题

1. 从打开页面到首页可以交互，已配对的冷启动按顺序要下载哪些文件？每一轮是什么触发的（静态 import、modulepreload、动态 import 及其预加载的依赖、路由的 lazy、字体），各多大（压缩前后）？
2. `pairing-browser`、`DisconnectSheet`，以及其他压缩后超过 20 KB 的代码块，各装了哪些模块，大头来自哪些依赖？哪些是已配对、已连上时首屏用不到的？
3. 能怎么缩短这条路径，每个办法省多少字节、省掉几轮：拆分或延迟加载、调整 `manualChunks`、把后面几轮要用的文件提前预加载、字体、去掉重复的依赖等。代价和风险分别写清楚，比如没配对的页面不能引入应用运行时的模块（`apps/web/AGENTS.md`），CSP 不允许内联脚本。
4. 按收益排个序，给出建议先做的两三项。

## 怎么做

- 构建输出到你自己的目录，例如 `tmp/bundle-analysis/`，**不要写 `apps/web/dist-hosted/`**：另一个 agent 正在用它发布托管 Web。可以临时打开 sourcemap，或者加分析插件（只在命令行或临时配置里加，不提交），用来把代码块对应到源模块。
- 想对照线上的产物，可以直接下载 `https://app.vibench.dev/` 上的文件；文件清单在 `https://app.vibench.dev/build.json`。
- 用来分析的脚本放在 `tmp/bundle-analysis/`，不要用命令行直接传长段代码。

## 约束

- 不改 `apps/`、`packages/` 下的任何文件，不提交依赖的变化。
- 同一个仓库里还有别的 agent 在提交：只 `git add` 你的笔记，提交用 `git commit -- <路径>`。不要 push。
- 不要改 `AGENTS.md`、`kb/known-issues.md`、`kb/next-up.md`。

## 完成后

- 写笔记 `kb/notes/2026-11-05-hosted-critical-path.md`：回答上面四个问题，数字要能用你的脚本复现，脚本路径写在笔记里。然后提交。
