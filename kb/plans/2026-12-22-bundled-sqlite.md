---
created: 2026-12-22
tags:
  - sqlite
  - release
  - install
  - dispatcher
  - macos
---

# 把 SQLite 随包带上，不再用系统自带的（#169，T236）

状态：用户已批准（Q294，2026-12-22），「检查点强制落盘」选开（Q295）。**暂不排期**（D40）：排在急修 1.2.6 和发布流程拆分之后，单独立项，实施的 Task 还没有建。写方案前的验证已经做完（2026-12-22），结果在「方案」的「验证结果」。

## PRD

### 背景

- Vibench 的 Server 和 Dispatcher 跑在 Bun 上。Bun 在 macOS 上不带 SQLite，运行时加载系统自带的那份。
- 系统那份的版本跟着 macOS 走：macOS 15.8.3 是 3.43.2，macOS 26.7.1 是 3.51.0。我们在 3.51.0 上开发和测试，用户可能在 3.43.2 上运行。
- 这个差别已经出过两次问题：
  - #163：四条数据库迁移用了 3.44 才有的写法，1.2.4、1.2.5 在 macOS 15 上装完起不来。
  - #168：3.43.2 读 JSON 字符串遇到 `\u0000` 会截断，macOS 15 上含这种字符的 Agent 文字搜不到后半段。
- 苹果那份是改过的分支，几项默认值和官方不同，改了什么没有文档，用户升级系统时它会悄悄换掉。
- #163 之后加的防护（迁移写法的静态检查、在 macOS 15 上跑安装验收）只拦已知的写法，拦不住运行期的差别，也拦不住明年的 macOS 带来的新版本。

### 目标

所有支持的 macOS 上，Vibench 用同一份 SQLite。它的版本由我们的发布决定，不由用户的系统决定。

### 功能与交互

1. **安装和升级照旧**：还是一条命令，不多一步。安装包压缩后多约 0.9 MB，解开后多约 1.7 MB，各约 1%。
2. **各 macOS 版本行为一致**：macOS 15 上不再有 #168 的截断；以后的数据库迁移不必迁就旧系统。
3. **子设备照旧自动更新**：不需要人动手。子设备第一次升到这个版本时，自己从主机取这份 SQLite。
4. **不变慢**：页面的读取和会话的写入，和现在比不明显变慢。
5. **出错时不悄悄换回系统那份**：
   - 主机上这份库缺失或加载不了：Server 和 Dispatcher 不启动，日志里写明缺的是哪个文件、怎么恢复（重新安装或升级）。升级途中遇到，按现有机制自动退回旧版本。
   - 子设备取不到这份库：和现在「设备库不可用」一样，设备页显示在等设备，取到后自动恢复，不需要人处理。
6. **看得到用的是哪一版**：Server 和 Dispatcher 启动时在日志里各写一行 SQLite 的版本。
7. **开发者**：`pnpm install` 之后这份库自动备好，开发环境、测试和发布包用的是同一份。

### 不做的事

- 不换数据库驱动，不改 Server 和 Dispatcher 读写数据库的代码。
- 不借这次机会用新版 SQLite 的新功能，要用另行立项。
- 不提供「改用系统 SQLite」的开关。
- 不支持 macOS 14。
- 不动中转：它跑在 Linux 的 Node 上，Node 自带一份 SQLite，本来就是固定的。
- 不做「测试机上常态用 3.43.2 跑测试」：自带之后不需要。
- 不做公证（notarize）。

### 验收标准

1. 在全新的 macOS 15 和 macOS 26 上各装一次，`vibench setup` 走完，两台的启动日志里是同一个 SQLite 版本。
2. 从自带之前的版本用 `vibench upgrade` 升上来，成功；`vibench rollback` 能回去，回去后数据还在。
3. 把包里的 SQLite 文件删掉再启动：服务不启动，日志指出缺的文件和恢复办法，没有改用系统那份。
4. 一台已经接入的子设备，在主机升级后不经人手自己更新，新开的会话能正常跑。
5. macOS 15 上，含 `\u0000` 的 Agent 文字能完整搜到（#168 关闭）。
6. Server 的读取基准和现在比，总的 SQL 时间不超过现在的 110%。
7. 开发机上的测试、dev 环境和发布包报告的 SQLite 版本相同。

## Tech Design

### 方案

用官方源码自己编一份 SQLite 动态库，放进发布包。Server、Dispatcher 和开发时的各个脚本在打开第一个库之前，用 Bun 的 `Database.setCustomSQLite(路径)` 换成这一份。库在发布的签名阶段用和两个二进制相同的 Developer ID 签名。子设备的 Dispatcher 发现身边没有这份库时，从主机下载。

**验证结果**（2026-12-22，本机 macOS 26.7.1、Bun 1.4.5，机器负载 3 到 16，毫秒数只看量级。脚本和原始结果在 `tmp/2026-12-22-bundled-sqlite/`，`tmp/` 不进版本库，所以数字抄在这里）：

| 验证 | 结果 |
|---|---|
| 签名的二进制能不能加载签名的库 | Developer ID 加 Hardened Runtime（只带 `allow-jit`）的二进制，能加载同一个团队签名的库，库改名、换目录、权限 0600 之后也能。临时签名（ad-hoc）或没签名的库被拒绝，报「different Team IDs」或「missing code signature」。 |
| 本地不签名的包 | Bun 自己给的临时签名（不带 Hardened Runtime）的二进制，能加载 clang 链接时自带临时签名的库。**临时签名再加 Hardened Runtime 的二进制什么库都加载不了**，现在的流程不产生这种二进制。 |
| 加载失败时 | `setCustomSQLite` 抛错，之后每次开库也抛同一个错，不会退回系统那份。先开过库再调用，抛「SQLite already loaded」，继续用系统那份。 |
| 签名后被改过的库 | 进程被系统直接结束（退出码 137），没有可以捕获的错误。 |
| `node:sqlite` 跟不跟着换 | 跟。文件开头静态 `import` 了 `node:sqlite` 也不要紧，只要调用在第一次开库之前。 |
| Server 的读取（`perf/speed` 上的 `pnpm perf:bench`，live 库的副本，24 项） | 缓存大小对齐苹果之后，官方 3.55.0 的总 SQL 时间是系统的 92%（60.7 ms 对 65.8 ms），最慢的一项是 118%（0.25 ms 对 0.21 ms）。**不对齐缓存时**总时间是 116%，读 Thread 的两项是 260% 到 300%。 |
| 写入（小负载，三次取最好） | 20 万行一次写入 461 ms 对 411 ms；2000 个小事务 278 ms 对 200 ms；20 万次按主键读 372 ms 对 678 ms；`VACUUM INTO` 142 ms 对 172 ms。小事务慢的原因见 D3 的 `checkpoint_fullfsync`。 |
| 迁移结果 | Server 的 117 条迁移（经 `openDatabase`）和设备库的 4 条，在系统 3.51.0 和官方 3.55.0 上建出的 schema 逐字相同（233 个和 39 个对象）。 |
| 包大小 | 去掉调试符号后 1.71 MB，gzip 后 0.88 MB。现在的包是 61.9 MB / 约 150 MB。 |
| 编译耗时 | 一次约 14 秒。 |

上面读取那一项用的库多开了 `auto_vacuum` 和递归触发器两个默认值（我当时误以为苹果开了），它们不影响读一个已有的库，所以结论不变；写入和迁移两项用的是 D3 最终的选项。

**关键决定**

**D1 自己编一份动态库随包带，用 `setCustomSQLite` 加载。** 这是 Bun 在 macOS 上唯一的官方途径。T229 已经用这条路在四个包上跑过约 6900 条测试。
- 被否决：换成自带 SQLite 的驱动（`better-sqlite3`、libsql）。Server 里直接用 `DatabaseSync` 的有十几个文件，等于重写读写层。
- 被否决：自己编一个把 SQLite 静态链进去的 Bun。要长期维护 Bun 的分支。
- 被否决：把库嵌进二进制、运行时释放。编译阶段没有证书，签名阶段不运行包里的程序（`deploy/release/package.ts` 开头的约定），库没法在嵌入之前签名。
- 被否决：给二进制加 `disable-library-validation` 权限，库就不用签名。这会让进程能加载任何人的库，削弱 Hardened Runtime。

**D2 版本固定在 3.55 这一条线。** 验证用的是 3.55.0（2026-12-07 发布）。实施时取 3.55 线当时最新的补丁版本。不对齐苹果的 3.51.0：它是改过的分支，对齐没有意义。

**D3 编译选项：功能开关沿用 T229 测过的一组，默认值按下表逐项定。** 表里是实测的默认值，不是从 `pragma compile_options` 读的（那里 `DEFAULT_AUTOVACUUM`、`DEFAULT_RECURSIVE_TRIGGERS` 在任何构建里都会列出，不代表开着）。

| 默认值 | 苹果 3.51.0 | 官方不加选项 | 我们定 | 理由 |
|---|---|---|---|---|
| 页缓存 `cache_size` | 2000 页（约 8 MB） | 2 MB | **2000 页** | 实测：不对齐时读 Thread 慢到 3 倍 |
| 绑定参数上限 | 500000 | 32766 | **500000** | 不让现有的大 `IN` 列表突然报错 |
| WAL 大小上限 `journal_size_limit` | 32768 | 不限 | **32768** | 不限时 `-wal` 文件涨上去就不回落 |
| 检查点强制落盘 `checkpoint_fullfsync` | 开 | 关 | **开** | 见下 |
| WAL 下的 `synchronous` | NORMAL | FULL | **FULL（官方）** | 两处开库的代码本来就显式设 FULL，其他工具跟着更稳 |
| `legacy_alter_table` | 开 | 关 | **关（官方）** | 没有编译选项能开；现有迁移在两边结果相同（已验） |
| `secure_delete` | 快速模式 | 关 | **关（官方）** | 只影响删掉的内容是否清零 |
| `auto_vacuum`、递归触发器 | 关 | 关 | 不设 | 两边本来一样 |

`checkpoint_fullfsync`：苹果那份的「完全落盘」实际比官方的轻（`fullfsync = 1` 时每次提交 0.6 到 0.7 ms，官方 4.4 ms）。我们开着它，检查点时是真的完全落盘，断电时库文件更安全，代价是小事务平均每个慢约 0.04 ms。每次提交的落盘和现在一样，不变。
- 用户选了开（Q295）。
- 被否决：关掉它，小事务更快（2000 个 87 到 103 ms），但断电时对库文件的保护比现在弱。

编译命令（`-mmacosx-version-min=15.0` 必须带：验证时没带，编出的库最低系统是 26.0）：

```
clang -O2 -arch arm64 -mmacosx-version-min=15.0 -dynamiclib
  -DSQLITE_THREADSAFE=2 -DSQLITE_ENABLE_COLUMN_METADATA
  -DSQLITE_ENABLE_FTS3 -DSQLITE_ENABLE_FTS3_PARENTHESIS -DSQLITE_ENABLE_FTS4 -DSQLITE_ENABLE_FTS5
  -DSQLITE_ENABLE_RTREE -DSQLITE_ENABLE_MATH_FUNCTIONS -DSQLITE_ENABLE_DBSTAT_VTAB -DSQLITE_ENABLE_BYTECODE_VTAB
  -DSQLITE_ENABLE_SESSION -DSQLITE_ENABLE_PREUPDATE_HOOK -DSQLITE_ENABLE_SNAPSHOT
  -DSQLITE_ENABLE_STMT_SCANSTATUS -DSQLITE_ENABLE_NORMALIZE -DSQLITE_USE_URI
  -DSQLITE_DEFAULT_MEMSTATUS=0 -DSQLITE_DIRECT_OVERFLOW_READ -DSQLITE_DEFAULT_LOOKASIDE=1200,102
  -DSQLITE_DEFAULT_CACHE_SIZE=2000 -DSQLITE_DEFAULT_CKPTFULLFSYNC=1
  -DSQLITE_DEFAULT_JOURNAL_SIZE_LIMIT=32768 -DSQLITE_MAX_VARIABLE_NUMBER=500000
```

全文搜索、R-Tree 这些我们没用到的功能不删：Bun 加载时要找哪些符号没有查过，这一组是测过的，删掉只省几百 KB。

**D4 找不到或加载不了就不启动，不退回系统那份。** 退回等于又有两种行为，而且出问题时看不出来。加载之后核对 `sqlite_source_id()` 和代码里记的一致，不一致同样不启动。

**D5 库的名字带标记，按固定顺序找。** 文件名 `libvibench-sqlite3-<标记>.dylib`，标记是 SQLite 版本加我们的修订号（例如 `3.55.0-1`），编译选项变了就加修订号。二进制只认自己那个标记的文件，所以新旧版本的库可以并存，替换二进制时不用同时替换库。编译出的二进制按这个顺序找：
1. 自己所在的目录。子设备的 `~/.vibench/bin/`、升级预检时解开的新包、开发时的 `dist/` 都是这种。
2. `<根目录>/current/bin/`。主机上服务跑的是拷到 `~/.vibench/bin/` 的那份二进制，而旧版本的 `vibench upgrade` 只拷两个二进制，不会把库拷过去；包本身是整个解开的，库在这里一定有。

没编译的（`bun src/…`、测试）用开发缓存里的那份，见 D8。

**D6 库在签名阶段签名，标识 `dev.vibench.sqlite`。** 编译阶段只编不签，和现在两个阶段的分工一致。安装脚本和 `vibench upgrade` 的验签名单加上它。没有证书的本地包里，它保留 clang 给的临时签名，两个二进制保留 Bun 给的临时签名，能加载（已验）。

**D7 子设备：Dispatcher 启动时自己补齐，自动更新的流程不改。** Dispatcher 打开设备库之前先看库在不在，不在就从主机下载、核对 SHA-256、原子地写到自己所在的目录，然后加载。这样三种情况走同一条路：新装的子设备、从旧版自动更新上来的子设备（旧版只会换二进制）、以后换 SQLite 版本。下载失败时不加载，设备库记为不可用，按现有的方式上报，下次连上主机时再试，每 10 分钟最多一次。主机上的 Dispatcher 在 `current/bin/` 找得到，不下载。
- 协议版本加一。没有消息变化，只为让子设备自动更新（`kb/docs/multi-device.md`「自动升级」：设备侧行为变了一律加协议版本）。
- 被否决：改自动更新，让它一次下载两个文件。旧版 Dispatcher 不会这么做，补齐这条路无论如何都要有，有了它就够了。

**D8 开发和测试用同一份，装依赖时自动编好。** 根目录的 `postinstall` 运行构建脚本：从 sqlite.org 下载固定版本的源码包，核对写在仓库里的 SHA3-256，编译，放进每个用户一份的缓存目录（按标记和编译选项的哈希分目录）。各个 worktree 共用，已经有了就什么都不做。发布的编译阶段装依赖时带 `--ignore-scripts`，所以在那里显式调用同一个脚本。
- 被否决：把源码放进仓库。`sqlite3.c` 有 9 MB，每换一次版本仓库历史多 3 MB，还会淹没搜索结果。
- 被否决：把编好的库放进仓库。别人没法复现，公开仓库里多一个二进制。

**D9 迁移的下限（3.43.2）在第一个自带的版本里保留，再下一个版本取消。** 库文件格式新旧版本互通，所以退回自带之前的版本不会读不了库。保留一版是为了留退路：如果第一个自带的版本出了问题、下一版要先撤掉自带，库里不能已经有旧 SQLite 不认的写法。取消时删掉 `apps/server/test/migration-sql.test.ts` 和 `apps/server/AGENTS.md` 里那句下限。

**D10 文档里「用系统的 SQLite」的决定作废。** `kb/plans/2026-12-07-runtime-layering/server-on-bun.md` 的 B10 和 `kb/plans/2026-12-22-macos15-support.md` 的 D1 是当时的决定，不改它们；现行的说法写进 `kb/docs/deployment.md`。

### 数据变动

- **没有表结构变动，没有数据迁移。** 库文件格式不变，3.43.2、3.51.0、3.55.0 写的库互相能读。
- 新建的库和新开的连接的默认值按 D3。现有的库里记在文件头的设置（页大小、`auto_vacuum`、WAL 模式）不变。
- 发布包 `bin/` 下多一个文件 `libvibench-sqlite3-<标记>.dylib`，`build.json` 的 `files` 里多一项。
- 子设备的 `~/.vibench/bin/` 下多同名的一个文件。
- 开发机多一个缓存目录 `~/Library/Caches/dev.vibench.sqlite/`。
- 没有新的配置项和环境变量。

### 接口变动

- **新包 `packages/sqlite`**（`@vibench/sqlite`），Node 和 Bun 都引用源码：
  - `SQLITE`：`{ version, tag, sourceId, sourceUrl, sourceSha3, flags }`，全仓库只有这一处写版本。
  - `libraryName(): string`，返回带标记的文件名。
  - `findLibrary({ compiled, execPath, home }): string | undefined`，按 D5 的顺序找，找不到返回 `undefined`。
  - `loadBundledSqlite(path?: string): void`（只在 Bun 下，子路径 `@vibench/sqlite/load`）：调用 `setCustomSQLite`，核对 `sqlite_source_id()`；已经加载过同一份就直接返回；找不到、加载失败、来源不符都抛错，错误里带路径和恢复办法。
  - `@vibench/sqlite/register`：只有副作用的模块，import 它就等于调用一次 `loadBundledSqlite()`。
- **Server 新路由** `GET /dispatcher/download/darwin-arm64/sqlite/:tag`：公开，和现有的二进制下载同一个边界。返回主机上那份库，带 `X-Vibench-Sha256`。标记和主机的不同就回 404。它不是 Web 和 Server 之间的接口，`API_VERSION` 不变。
- **协议版本** `PROTOCOL_VERSION` 加一，消息不变。
- **发布**：`deploy/release/sign.ts` 的 `SIGNED_BINARIES` 多一项；`build.json` 不加字段。
- **根目录** `package.json` 加 `sqlite:build` 脚本和 `postinstall`。

### 风险与待定

- **`setCustomSQLite` 是 Bun 里少有人走的路**（只在 macOS 上有，文档里主要为加载扩展而设）。每次升级 Bun 都要重验，靠「加载后核对来源」和各包的测试拦。
- **第一次从旧版升级的那条路只读过代码，没实测**：旧版的 `vibench upgrade` 不拷库，靠 D5 的第二个位置。预检的迁移演练用的是新包里的二进制（`apps/cli/src/admin/upgrade.ts` 的 `dbTools(ctx, incoming)`），它在自己所在的目录找得到库。实施时要用真实的旧包升一次。
- **真实的 macOS 15 只能在 GitHub 的 macos-15 机器上验**，没有图形界面的部分验不了；`-mmacosx-version-min=15.0` 编出的库能不能在那里加载，也在那里验。
- **子设备的验收要操作真实的子设备**，先问用户用哪一台。
- **写入的数字是在忙的机器上量的**，实施时在空闲的机器上重量一次，小事务慢得超出预期，要关掉 `checkpoint_fullfsync` 就先问用户（它是用户定的，Q295）。
- **被改过的库让进程直接被结束，日志里没有原因**，launchd 会按退避反复重启。排查办法写进 `kb/docs/deployment.md`。
- **取消迁移下限之后，系统的 `sqlite3` 命令可能打不开我们的库**（macOS 15 上是 3.43.2），e2e 在 Node 上用 Node 自带的那份读库也有同样的限制。取消时把排查文档里的 `sqlite3 -readonly` 换成用包里的工具，并在 `apps/server/AGENTS.md` 写明迁移不能用 Node 那份不认的写法。
- **`openDatabaseReadOnly` 的绕路**（`apps/server/src/db/client.ts`）是为苹果那份「WAL 库没有 `-wal` 就不能只读打开」写的，官方的没有这个问题（验证时碰到过）。先留着不动，它在官方的库上只是多开一次连接。
- **3.55.0 很新。** 实施时如果 3.55 线有已知的严重问题，退到 3.54 线的最后一个补丁，重跑「验证结果」里的迁移和读取两项。
- **读取基准工具**（`apps/server` 的 `pnpm perf:bench`）2026-12-22 已进 master。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- **谁在开库**
  - Server 用 `node:sqlite` 的 `DatabaseSync`：`apps/server/src/db/client.ts`（`openDatabase`、`openDatabaseReadOnly`）、`src/db/tools.ts`、`src/relay/state.ts`，以及 `src/cli/` 下直接构造连接的几个脚本（`verification-remove.ts`、`dev-to-live.ts`、`issue-move.ts`）。
  - Dispatcher 用 `bun:sqlite` 的 `Database`：`apps/dispatcher/src/session-store.ts`，开库时显式设 WAL、`synchronous = FULL`、`busy_timeout`。
  - 安装版里 Server 编在 `bin/vibench` 里，从 `apps/cli/src/main.ts` 的隐藏入口（`__server`、`__db-tools`、`__server-cli`）进，`entry()` 里才动态加载。
  - 开发时 Server 的各个脚本是 `bun src/cli/<名字>.ts`，在 `apps/server/package.json` 里。
  - `apps/e2e` 和 `apps/relay` 跑在 Node 上，用 Node 自带的 SQLite，不受影响。
- **测试**：各包的 `bunfig.toml` 用 `[test] preload` 预加载（`apps/server` 是 `test-guard.ts`、`@vibench/test-kit/preload`、`fake-hardware.ts`，`apps/dispatcher` 只有 `test-guard.ts`）。
- **发布包**：`deploy/release/compile.ts` 的 `compileIn` 把 `apps/cli/dist/vibench`、`apps/dispatcher/dist/vibench-dispatcher` 拷进 `bin/`；`sign.ts` 的 `signBinaries` 按 `SIGNED_BINARIES` 签名，没有证书时两个二进制保留 Bun 的临时签名；`verify.ts` 的 `smokePackage` 用包里的 `bin/vibench __server-cli smoke` 冒烟；`unsigned.ts` 把带执行位的文件记为 `executables`。
- **安装和升级**：`deploy/release/install.sh` 的 `verify_programs` 和 `apps/cli/src/admin/signature.ts` 按名单验签；`install.sh` 和 `apps/cli/src/admin/package.ts`（`BINARIES`）只把两个二进制拷到 `<根目录>/bin/`。
- **子设备**：`apps/server/src/http/dispatcher-download.ts` 经 `binaryResponse` 发 `config.dispatcherBinary`（安装版是包里的 `bin/vibench-dispatcher`）；`apps/dispatcher/src/download.ts` 下载并核对协议头和 SHA-256，`self-update.ts` 原子替换并带 10 分钟退避；`apps/server/src/http/dispatcher-install.ts` 是子设备的安装脚本。
- **设备库不可用**：开库失败时 Dispatcher 继续运行，hello 里报 `sessionsStore.state = 'unavailable'`（`kb/docs/deployment.md`「设备库不可用时」）。

### 逻辑变动

- **`packages/sqlite`（新）**：上面「接口变动」的内容，加 `AGENTS.md`。`findLibrary` 是纯函数，输入是否编译、可执行文件路径、根目录。根目录 `AGENTS.md` 的模块表加一行。
- **`scripts/sqlite-build.ts`（新，Node 运行）**：下载、核对 SHA3-256、编译、去符号、放进缓存。用文件锁防止并行的 `pnpm install` 同时编。带 `--out <目录>` 时再拷一份过去，给下面两个 `build` 用。打印它做了什么，以及缓存命中时的一行。
- **`apps/cli`、`apps/dispatcher` 的 `build` 脚本**：编完二进制后把库拷到 `dist/`。`pnpm stack` 和 e2e 用的是 `dist/` 里的二进制，Server 也从 `config.dispatcherBinary` 的同一个目录发库给子设备。
- **加载**
  - `apps/server/src` 里每个构造 `DatabaseSync` 的文件，第一行 import `@vibench/sqlite/register`。模块求值的顺序保证它在本文件任何开库之前运行，从哪个目录运行脚本都一样。
  - `apps/dispatcher/src/session-store.ts` 不用 `register`（子设备上库可能还没到），在开库的函数里调用 `loadBundledSqlite()`。
  - 测试：`@vibench/test-kit/preload` 里 import `@vibench/sqlite/register`；没用它的包（`apps/dispatcher`）在自己的 `bunfig.toml` 里加。
  - 一条静态测试守着：`apps/*/src`、`packages/*/src` 里凡是值引用 `node:sqlite` 或 `bun:sqlite` 的文件，都引用了 `@vibench/sqlite`。`apps/e2e`、`apps/relay` 除外。
- **Dispatcher 补齐**（`apps/dispatcher/src/`）：新文件 `sqlite-library.ts`，`ensureSqliteLibrary({ serverUrl, executable, home, now })`：找得到就返回路径；找不到就下载到临时名、核对 SHA-256、改名到位（权限 0600）。失败时写退避标记并抛错，调用处把设备库记为不可用。启动流程里在开设备库之前调用；连上主机后如果设备库因为它不可用，再试一次。下载复用 `download.ts` 的写法，不执行下载来的内容。
- **Server**：`apps/server/src/http/` 加 `sqlite-download.ts`，路由登记在 `app.ts` 的 `/dispatcher/download/darwin-arm64` 旁边，用 `binaryResponse`。启动日志加一行 SQLite 版本。`smoke.ts` 的报告里加 `sqlite`（版本和来源），发布的冒烟核对它等于 `SQLITE.sourceId`。
- **`packages/protocol`**：`PROTOCOL_VERSION` 加一，重新生成 schema。单独提交。
- **`deploy/release`**：`compile.ts` 调构建脚本并把库拷进 `bin/`；`sign.ts` 的名单加库（不带 entitlements）；`verify.ts`、`install.sh` 的 `verify_programs`、`apps/cli/src/admin/signature.ts` 的名单加它；`notices.ts` 的第三方声明加 SQLite（公有领域）。
- **文档**：`kb/docs/deployment.md`（包的内容、系统要求的理由、换 SQLite 版本的步骤、库加载不了怎么排查）、`kb/docs/dev-env.md`（缓存目录、`pnpm sqlite:build`）、`kb/docs/multi-device.md`（子设备补齐）、`kb/docs/testing.md`、`apps/server/AGENTS.md`、`apps/dispatcher/AGENTS.md`。「升级 Bun 后重跑本包测试」写在 `packages/sqlite/AGENTS.md`。
- **Issue**：#168 随这次关闭。`kb/next-up.md` 加一条「第一个自带的版本用过一个发布周期之后，取消迁移下限」（D9）。

### 实施步骤

- [ ] 1. `packages/sqlite` 和 `scripts/sqlite-build.ts`：常量、找库、加载、构建脚本、`postinstall`。本机 `pnpm install` 后缓存里有库。
- [ ] 2. 测试和开发用上它：`test-kit` 预加载、各包 `bunfig.toml`、Server 各开库文件的 `register`、Dispatcher 的 `session-store.ts`、静态测试。碰数据库的四个包（`apps/server`、`apps/dispatcher`、`packages/sessions`、`packages/coordinator`）的测试一次一组跑一遍，记下失败项。T229 在官方构建上见过一条 Dispatcher 测试因 `-wal` 的删除时机不同而失败，在这一步处理。
- [ ] 3. 两个 `build` 脚本拷库到 `dist/`；编译出的二进制按 D5 找库；`pnpm stack` 起得来。
- [ ] 4. 发布包：`compile.ts`、`sign.ts`、`verify.ts`、`install.sh`、`signature.ts`、`notices.ts`、冒烟核对来源。`pnpm release build` 出一个本地包，`verify` 通过。
- [ ] 5. 子设备：Server 的下载路由、Dispatcher 的 `ensureSqliteLibrary`、协议版本加一（单独提交）。
- [ ] 6. 在空闲的机器上重量读取和写入，对照验收标准 6 和 D3 的数字。
- [ ] 7. 实机验证（见下）。
- [ ] 8. 文档、`kb/next-up.md` 的那一条，关闭 #168。

第 1 到 4 步要一起进同一个发布：只做到第 2 步时，编译出的二进制找不到库，包起不来。

### 测试与验证

**自动测试**（先看它失败一次）

- `packages/sqlite`：
  - `findLibrary` 是对任何输入都要成立的规则，写几个例子加一条固定种子的 property test：返回的路径一定以 `libraryName()` 结尾，并且只会落在 D5 的两个目录或开发缓存里。
  - `loadBundledSqlite`：文件不存在时抛错且错误里有路径；已经开过库时抛错；加载后 `sqlite_source_id()` 等于 `SQLITE.sourceId`；重复调用不抛。后两条要另起一个 Bun 进程（一个进程只能加载一次）。
  - 默认值：对着加载的库断言 D3 表里每一项（`cache_size`、`journal_size_limit`、`checkpoint_fullfsync`、WAL 下的 `synchronous`、绑定 500000 个参数成功而 500001 个失败），以后换版本或改选项时它会失败。
- 静态测试：开库的文件都引用了 `@vibench/sqlite`。
- Server：`sqlite-download` 路由（标记对得上返回文件和 SHA-256，对不上 404）；#168 的回归（含 `\u0000` 的 JSON 字符串经 `json_extract` 读出来不截断）。
- Dispatcher：`ensureSqliteLibrary` 对着假的主机，测已有、下载成功、SHA-256 不符（保留现状、不写文件）、主机不通；退避用假时钟，不真的等。
- 发布：`deploy/test/release.test.ts`、`release-stages.test.ts` 加「包里有库、签名名单里有它、冒烟报告的来源相符」；`install.test.ts` 加验签名单。按 `kb/docs/reliability-checklist.md` 的 R11，在真实的 `codesign` 上跑一次，`pnpm test:deploy`。
- 收尾：`pnpm test:remote unit --changed`、`pnpm typecheck`、`pnpm test:deploy`。

**对照（一次性，结果写进提交说明）**

- 迁移：Server 和设备库的全部迁移在系统 SQLite 和新库上建出的 schema 相同（脚本的写法见 `tmp/2026-12-22-bundled-sqlite/scripts/schema-dump.ts`；它没了就重写，几十行）。
- 读取：`pnpm perf:bench`，同一份 live 副本上系统和新库交替各两次。用预加载换库时，写成 `bun --preload <绝对路径> src/cli/perf-bench.ts …`，**不要用 `BUN_OPTIONS=--preload` 配 `pnpm`**（会无限自我调用）。

**实机验证**

- 验收标准 1、5：发布 workflow 在 macos-15 和 macos-26 上各装一次，核对日志里的 SQLite 版本；macos-15 上跑 #168 的那条测试。
- 验收标准 2：用真实的上一个稳定版包，在临时根目录里（不碰 `~/.vibench`）装好、`setup`，再 `vibench upgrade --from <新包>`，然后 `rollback`。签名的旧包升签名的新包只能在发布时验。
- 验收标准 3：在临时根目录的安装上删掉 `current/bin/` 里的库，启动，看日志和 `vibench status`。
- 验收标准 4：子设备。先问用户用哪一台，核对当前配对（`kb/docs/multi-device.md`「现有的机器」）。主机升级后看子设备的日志里有下载和加载的两行，在它上面新开一条会话。
- Dispatcher 和协议版本有改动，按 `kb/docs/verification-steps.md` 用 `pnpm stack` 对着真实的 claude 走第 4 到 7 步（建 Issue、回合进行、回合结束、追加消息）和第 9 步（工作中重启 Dispatcher 自动恢复）。自动化的真实运行用 Sonnet。
- 验不了的：macOS 15 上要图形界面的部分；签名包之间的升级（发布时验）。
