---
created: 2026-12-07
tags:
  - review
  - bun
  - cli
  - release
  - runtime-layering
---

# rl-p4-release-rev：审阅发布包与命令行去掉 Node（第 4 期步骤 8）

## 协调者摘要（rl-p4-release-rev）

- **结论**：通过（签收），0 个阻断（B），4 条建议（S）。可以进入步骤 9 演练。
- **审阅范围**：`2ac2cb04`、`1e6f253f`、`5f1ff640`（`9c4ab1c5..5f1ff640`），对照 `server-on-bun.md`（B6 C、M12/M13、升级过渡、数据/接口变动、验收标准 1/2/5/7）、`2026-12-07-rl-p4-bridge.md` 与 `2026-12-07-rl-p4-release.md`。
- **实测证据**：CLI 定向测试 59/59、`deploy/test/{release,install}.test.ts` 23/23 全过；解包实测 `rl-p4-release/releases/` 的正式包与坏包（会话守卫 40 组、`.env` 不自动读、Node 关好无 `-wal` 的 WAL 库 `__db-tools` 全部 5 命令、`__server-cli` 全部 6 脚本、`install.sh` 全新/已有库/过旧包、`service-run server` 完整起停与 `vibench status --json`）。
- **S1**（S，`apps/cli/src/admin/launcher.ts:319`）：`childCommand` 上方残留一行旧 JSDoc 注释未删。
- **S2**（S，`apps/cli/test/entries.test.ts`、`apps/cli/test/binary.test.ts:64`）：`entries.test.ts` 未覆盖 `clear-device-token` 且 `__server-cli` 仅测参数错误路径；`binary.test.ts` 的自编译命令未带 `--no-compile-autoload-*` 与 `--define`（本次审阅已在编译产物上实测补齐验证）。
- **S3**（S，`apps/cli/test/admin/support/fake-package.ts:113`、`apps/cli/test/admin/support/context.ts:30-33`）：`node: false` 假包仍留 `server/main.mjs` 且 `processServices` 覆写了 `command`，升级/回滚单测未经过 `childCommand` 的 `__server` 分支（交由第 9 步演练覆盖）。
- **S4**（S，`deploy/test/release.test.ts:3`）：文件头注释仍提 `esbuild, Node download`。

## 逐项核对结果

### 1. 会话守卫（无阻断）

- **分派顺序**：`apps/cli/src/main.ts:299` 最先执行 `if (isHiddenEntry(argv[0])) return entry(argv);`，早于 `isAdminCommand`、`skill`、`readArguments`（自动升级）和客户端解析。`entry()`（`main.ts:257-261`）在动态 `import('./entries.ts')` 之前直接检查 `if (inSession(process.env)) throw new CliError(SESSION_REFUSAL);`，不放行 `--help` / `-h`，也不加载任何 Server 模块。
- **绕过路径排查**：
  - **参数顺序**：`--json __server`、`-- __server`、`--help __server` 时 `isHiddenEntry(argv[0])` 为 false，会话内进入 `parseArgs`，`parseArgs` 不认识任何 `__*` 命令，分别报用法错误（退出码 2）或输出会话 `--help`（不含隐藏入口），不会触发 `entries.ts`。
  - **环境变量**：`SESSION_MARKERS` 覆盖全部 4 个变量（`VIBENCH_URL`、`VIBENCH_SESSION`、`VIBENCH_SESSION_AUTH`、`VIBENCH_DEVICE_HOME`），空串亦拒绝。
  - **`.env` 自动加载**：`package.json` 编译带 `--no-compile-autoload-dotenv --no-compile-autoload-bunfig`。对编译出的正式 `bin/vibench` 实测：在工作目录放置含 `VIBENCH_URL` / `VIBENCH_SESSION` 的 `.env` 与 `bunfig.toml`，执行 `__db-tools` 不会被 `.env` 污染环境变量。
  - **别名与引用**：`entries.ts` 仅在 `main.ts` 的 `entry()` 动态引入，无其他调用点；`help --all` 不列出隐藏入口。
- **编译产物探针**：对 `normal/bin/vibench` 跑 4 个 marker × 10 种参数组合（共 40 组），全部符合预期（0 失败）。

### 2. 升级和回滚（无阻断）

- **双分支分流**：`apps/cli/src/admin/node-admin.ts`（`runDbTools`、`runServerScript`）和 `apps/cli/src/admin/launcher.ts`（`childCommand`）均以 `existsSync(join(versionDir, 'node'))` 分流：带 `node/` 的旧版本目录继续走它的 Node + `server/cli/*.mjs` / `server/main.mjs`；不带 `node/` 的版本目录走它的 `bin/vibench __db-tools` / `__server-cli` / `__server`。
- **包布局与大小**：实测 `rl-p4-release/releases/` 的两个已构建包：
  - 压缩包 55,824,917 字节（55.8 MB ≤ 58 MB）；解压 138,848 KiB（约 142.2 MB ≤ 150 MB），满足验收标准 1。
  - `tar -tzf` 与 `build.json` 确认无任何 `node` / `node/` 条目和 `.mjs` 文件；仅含 `bin/vibench`、`bin/vibench-dispatcher`、`server/drizzle/**`、`web/**` 和 `build.json`。
  - `build.json` 已去掉 `node` 字段；`deploy/release/manifest.ts` 保持 `node?` 可选、`parseBuild` 忽略旧包的 `node` 字段，`apps/cli/src/admin/package.ts` 与 `manifest.ts` 本来就不检查该字段，兼容旧版本回滚。
- **`__db-tools` 与 `rl-p4-bridge` 约定核对**：
  - 入口不解析 Vibench 根目录、不读 `config.toml`、不套生产根目录守卫，可从 `versions/.incoming-<pid>/bin/vibench` 直接运行。
  - 实测编译出的 `bin/vibench __db-tools` 对 **Node 干净关闭且无 `-wal` 的 WAL 库（M15）**：`migrations` 返回 `{"migrations":76}`、`integrity` 返回 `{"ok":true,"result":["ok"]}`、`snapshot` 成功写出 0600 副本并核对完整性、`migrate-check` 带 `--migrations` 成功且不留 `-wal`、不带 `--migrations` 时按 bridge 建议返回 `{"error":"usage","message":"no migrations in /drizzle: give the package's folder with --migrations <dir>"}`、`clear-device-token` 实测 `no_owner_lock` / `{"deviceId":"dev_1","changed":1}` / `no_token` 均与约定一致。
- **`install.sh`**：`deploy/release/install.sh:143` 改为 `"$incoming/bin/vibench" __db-tools migrations "$database"`。拿真实 `0.33.0` tar 包在临时 `HOME` 实测三种场景：
  1. 全新安装（无库）：退出 0，两二进制 `--version` 均报 `0.33.0-local.202612071213`。
  2. 已有 76 条迁移的 Node 关好 WAL 库（无 `-wal`、无 `current/build.json`）：经 `__db-tools` 读出 76 ≤ 76，安装成功（退出 0）。
  3. 已有 77 条迁移的库（高于包的 76 条）：拒绝安装（退出 1，「这个包比库旧」）。

### 3. 坏包与编译期裁剪（无阻断）

- `apps/cli/package.json` 的 `build` 带 `--define VIBENCH_TEST_BREAK=null`，`build:test-break` 带 `--define 'VIBENCH_TEST_BREAK="server-start"'`；`test/build.test.ts` 守着两脚本除该 define 外完全一致。
- `deploy/release/build.ts` 与 `steps.ts` 将 `testBreak` 传给 `binaries(source, testBreak)`，不再覆写 `server/main.mjs`。
- 对编译出的两个 `bin/vibench` 做二进制字节检索：
  - **正式包**：不含 `test-break server-start` 字符串（已由打包器死代码裁剪；二进制中仅在 `version.ts` 内嵌的 `package.json` 的 `scripts` 文本里出现 `VIBENCH_TEST_BREAK` 字样，无分支代码）。
  - **坏包**：含 `test-break server-start`；`build.json` 含 `"testOnly": true`；`broken/bin/vibench __server` 立即退出 1 并输出 `vibench test-break server-start: this package was built not to start (build.json testOnly)`；`broken/bin/vibench __server-cli smoke` 退出 0（8 项全过，确保 `pnpm release verify` 仅验证包完整，只有启动 Server 失败）。

### 4. 入口、运行环境与执行者决定（无阻断）

- **M12**：`import 'reflect-metadata';` 位于 `apps/cli/src/main.ts:8`（全文件第一条语句）。`pnpm-lock.yaml`（`2ac2cb04`）新增的 `reflect-metadata@0.2.2` 为 Apache-2.0 协议，与 AGPL-3.0-only 兼容。
- **`service-run server` 端到端探针**：用 `install.sh` 装出的真实 `0.33.0` 目录写入 `config.toml`，启动 `bin/vibench service-run server`：
  - 日志记录 `启动：…/.vibench/current/bin/vibench __server`，工作目录与 `childEnv` 白名单 + `serverEnv` 不变。
  - `/healthz` 返回 200、浏览器入口 `/api/auth/me` 返回 401、首页 `/` 返回 200。
  - 安装版 `bin/vibench relay status`（走 `__server-cli relay status`）和 `bin/vibench status --json` 均成功通过 owner socket 读到运行中 Server（`stale: false`、`migrations: 76`）。
  - 发送 `SIGTERM` 后正常退出 0。
- **`ops.ts` 五个脚本 + `smoke`**：对编译出的 `normal/bin/vibench __server-cli <script>` 逐个真跑：`set-user` 建库跑完 76 条迁移并写入用户、重复建第二用户报 `user_exists`；`relay status` 离线返回状态 JSON；`dev-to-live import-json`、`verification-remove`、`session-stop` 均进入各自模块并按预期处理参数/数据库/退出码；`smoke` 通过 8 项检查（含新增的 `web_asset`，验证 M13 磁盘静态文件流式读取）。
- **验收标准 7**：检查全部 `apps/{cli,dispatcher,server}` 与 `packages/*` 的 `package.json`，除 B4 要求双跑的 4 个包和 `test-kit` 带 `vitest` 外，脚本中均无 `node` 或 `tsx`。
- **执行者自行决定的 5 项**：新增 `__server-cli`、`childCommand` 起 `current/bin/vibench`（与旧版 `current/node` 一致，LaunchAgent 入口仍是 `<home>/bin/vibench service-run server`）、关掉编译产物自动读 `.env`/`bunfig.toml`、`import('<字面量>' as string)` 隔开 CLI/Server 的 tsconfig、冒烟加 `web_asset`，均合理且无副作用。

### 5. 测试核查（无弱化）

- `deploy/test/release.test.ts` 未弱化，反而收紧了多处断言：非 `web/` 文件清单改为精确 `assert.deepEqual`，显式禁止任何 `node` / `node/` 路径，`report.files` 从 `> 8` 收紧为精确 `=== 6`，新增 `cliBuildScript` 与 `apps/cli/package.json` 同步测试、旧 `build.json` 带 `node` 兼容测试、非法 `--test-break` 拒绝测试。删掉的唯一用例是校验已删除的 `node.ts` 版本号。
- `apps/cli/test/admin/support/package/db-tools.mjs` 修正了 `integrity` 返回 `["ok"]`（原为 `"ok"`），并由 `entries.test.ts` 的形状差分测试守住。

## 建议（非阻断）

- **S1（`apps/cli/src/admin/launcher.ts:319`）**：第 319 行残留旧注释 `/** The Server from the package's Node; ... */`，紧接第 320–324 行的新 JSDoc，后续顺手删掉。
- **S2（`apps/cli/test/entries.test.ts`、`apps/cli/test/binary.test.ts:64`）**：`entries.test.ts` 的 `__db-tools` 对照测试可补一条 `clear-device-token`，`__server-cli` 可补至少一条走通业务逻辑的用例（例如 `relay status`）；`binary.test.ts` 自编译命令可同步加上 `--no-compile-autoload-dotenv --no-compile-autoload-bunfig --define VIBENCH_TEST_BREAK=null`。
- **S3（`apps/cli/test/admin/support/fake-package.ts:113`、`apps/cli/test/admin/support/context.ts:30-33`）**：`node: false` 假包仍写入 `server/main.mjs` 且测试服务覆写 `command` 为 `[NODE, current/server/main.mjs]`，因此升级/回滚单测未经过 `childCommand` 的 `__server` 路径。这是沿用既有测试替身设计（避免 XProtect 开销），第 9 步 `rl-p4-drill` 用真实包演练升级/回滚会覆盖这条路径，不阻断签收。
- **S4（`deploy/test/release.test.ts:3`）**：文件头注释里 `esbuild, Node download` 已过时，顺手清理即可。
