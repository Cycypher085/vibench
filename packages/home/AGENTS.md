# Home

`@vibench/home`：Vibench 根目录（`VIBENCH_HOME`，默认 `~/.vibench`）的解析、布局和守卫。Dispatcher、CLI（Bun）和 Server、e2e（Node）都从这里拼根目录下的路径，不各写一份。设计见 `kb/plans/2026-11-13-release-install/index.md` 的 D1、D3、D4 和 `kb/plans/2026-11-13-release-install/vibench-home.md`「方案」。

- **只导出五个函数和一个类型**（`src/index.ts`）：`resolveVibenchHome`、`vibenchPaths`（`VibenchPaths`）、`productionHome`、`assertHomeAllowed`、`realPath`（Dispatcher 判断 `ensureCwd` 的目录在不在根目录下也用它）。只用 `node:` 内置模块，Node 和 Bun 都直接引用源码。
- **布局只加不改**：`vibenchPaths` 的字段名和位置是 Dispatcher 与 Server 之间的约定（会话说明里的命令行路径由 Server 按设备上报的根目录拼）。新增字段可以，改已有字段的位置等于搬家，要按 plan 的 D3 走。
- **`productionHome()` 不看 `HOME`**：用 `src/account.ts` 查用户库，macOS 是 `/usr/bin/id -P`，Linux 是 `/usr/bin/getent passwd <uid>`。不要换成 `os.userInfo()`：Bun 的 `userInfo().homedir` 在两个系统上都返回 `HOME`（启动时缓存，进程内改不回来），测试把 `HOME` 指到临时目录、`VIBENCH_HOME` 指向真实 `~/.vibench` 时守卫就漏了。`test/home.test.ts` 用 Bun 跑 `test/support/bun-probe.ts` 守着这一条。
- **比较用 `realpathSync.native`**：Node 的 `realpathSync`（非 native）不改大小写，大小写不敏感的磁盘上 `~/.VIBENCH` 会绕过守卫。还不存在的尾部原样接上。正式目录本身和它下面的目录都拦；名字只是以它开头的兄弟目录（`~/.vibench.dev`）不拦。
- `pnpm test`（`bun test`，其中一条另起一个 Bun 进程）、`pnpm typecheck`。Server、e2e 在 Node 上用本包，本包自己的测试不再在 Node 上跑。
