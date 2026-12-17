# 实验：Server 上 Bun 与打包（Q2、Q5、Q6、Q8、Q9）

[第 3 期实验](../../../kb/plans/2026-12-07-runtime-layering/sessions-on-bun-spike.md)里归 rl-p3-server 的五个问题。结论和数字在 `私有归档·2026-12-07-rl-p3-server.md`，证据在 `tmp/2026-12-07-runtime-layering/rl-p3-server/`（不进版本库）。同级的 `../sessions/` 是 rl-p3-sessions 的 Q1、Q3、Q4、Q7。

不是产品代码：只按相对路径引用仓库里的源码（`apps/`、`packages/`），不改它们。

## 准备

```bash
cd experiments/sessions-on-bun/server
mise trust && mise install           # bun 1.4、node 24（mise.toml）
pnpm install --ignore-workspace      # hono、@hono/node-server、ws、sirv、web-push，版本和 apps/server 一样；不碰根目录的 lockfile
                                     # ws-real（npm:ws）是第 4 期 Q10 加的，见 q10/README.md
```

下面的命令都在本目录运行，`bun`、`node` 指 `mise exec --` 下的那个（或 `$(mise which bun)`）。`<tmp>` 是证据目录。

## Q5：系统的 SQLite 和 Node 自带的那份

先用只读连接把 live 的库备份到 `<tmp>/q5/db/live-copy.sqlite`（`sqlite3 -readonly 'file:<库>?mode=ro' ".backup <副本>"`），只在副本上做，做完删掉。

| 脚本 | 做什么 |
|---|---|
| `node q5/versions.ts`、`bun q5/versions.ts` | 两边的 `sqlite_version()` 和编译选项 |
| `node\|bun q5/pragmas.ts <dir>` | Server 的两句 PRAGMA 之后实际生效的 `synchronous`、`fullfsync` 等 |
| `node\|bun q5/migrate.ts <库> [--backup]` | 调 `openDatabase` 跑完整迁移链，输出迁移数、完整性、外键、每表行数。空库各跑一次比 `.schema`；live 副本各拷一份跑一次比 `.schema` 和逐表内容 |
| `node q5/concurrent.ts <库> 1000 <开始时刻> & bun q5/concurrent.ts …` | 一个 Node 进程和一个 Bun 进程同时读写同一个副本（WAL、`busy_timeout = 5000`） |
| `node\|bun q5/vacuum.ts <库> <输出>` | `VACUUM INTO` 的耗时，再按 `client.ts` 的办法核对拷贝 |
| `~/.vibench/current/node/bin/node q5/rollback.ts <Bun 写过的库>` | 回滚那条路：安装版的 Node 经 `openDatabase` 打开 Bun 迁移和写过的库，读、写一条 |

## Q6：每条事件一个事务和 Dispatcher 的强制落盘

```bash
bun q6/bench.ts <dispatcher|normal|full|full-fullfsync|off> <work dir> [200] [8192]
q6/run-all.sh <out dir>          # 四种各三轮，每轮等 1 分钟负载低于 LOAD_MAX（默认 4）再跑，最后跑 kill.ts
bun q6/kill.ts <dir> [30]        # WAL + NORMAL，写到一半 SIGKILL，重开核对已提交的事件
```

`bench.ts` 用 `openDatabase` 建 Server 的全部表，`createSessions` 接 `FakeRunner`，量 `handleEvent`（同步的那一个事务）和加上交付、认领之后的耗时；`dispatcher` 模式量 `DiskEventStore.append`（fsync + F_FULLFSYNC）。`node q6/bench.ts` 也能跑（除 `dispatcher` 模式），用来对照 Node 自带的 SQLite。

## Q2、Q8：测试搬到 `bun test`

```bash
bun lib/mirror.ts <repo> <dest> <包路径> [--shim $PWD/lib/vitest-shim.ts]
cd <dest>/<包路径> && bun test [--timeout 10000] ./test[/<文件>]
bun q2/usage.ts <repo>           # 各后端包的测试里每种 Vitest 专有写法的处数
bun test ./q2/to-match-object.test.ts   # Bun 的 toMatchObject 改写被检查对象的复现
```

`mirror.ts` 造一个仓库的镜像：沿包的路径建真目录，其余全是指回仓库的符号链接，只有包的 `test/` 是拷贝。不带 `--shim` 就是原样跑；带上则把拷贝里的 `from 'vitest'` 换成 `lib/vitest-shim.ts`（补上 Bun 1.4.2 缺的 `vi.advanceTimersByTimeAsync`、`vi.waitFor`、`vi.stubEnv`、`vi.hoisted`、`vi.mocked`、`expect.poll`、`expect.soft`、`toMatchFileSnapshot`，并给 `toMatchObject` 先复制被检查的值）。Server 用 `--timeout 10000`（它的 vitest 配置是 10 秒，Bun 默认 5 秒）。

Q8 的其余脚本，都是 `node` 和 `bun` 各跑一次对照：

| 脚本 | 做什么 |
|---|---|
| `q8/entry.ts` | `createAdaptorServer`、`getRequestListener` + `sirv`、SSE、按块读正文、`getConnInfo`、`ws` 的 `handleUpgrade` 和 4401，`ws` 客户端遇到被拒的升级 |
| `q8/ws-options.ts` | Server 用到的 `ws` 选项：`maxPayload`（两端）、`handshakeTimeout`、ping/pong、`bufferedAmount`、`terminate`、子协议 |
| `q8/tls-upgrade.ts` | HTTPS 入口上的升级请求，`request.socket instanceof TLSSocket` |
| `q8/push.ts <dir>` | `web-push` 发给本机的假推送服务（HTTPS），核对头、长度、VAPID 签名并解密；运行时改 `HTTPS_PROXY` 是否生效 |
| `q8/proxy-env.ts` | 启动时带 `HTTPS_PROXY`：`node:https` 和 `fetch` 是否经代理（代理是自己起的假代理） |
| `q8/undici-proxy.ts` | `undici` 的 `fetch` + `ProxyAgent`（`domain/anthropic-http.ts` 的写法）在 Bun 下是否走代理；目标只用本机 |
| `q8/password.ts hash\|verify` | `auth/password.ts` 的 argon2id：一边算、另一边验 |
| `q8/close-copy.ts <dir>` | 关掉 WAL 库后只拷主文件：数据还在不在 |

跑 `push.ts`、`proxy-env.ts`、`undici-proxy.ts`、`tls-upgrade.ts` 时去掉 shell 里的代理变量（`env -u HTTPS_PROXY …`），保证请求只到本机的假接收端。

## Q9：打包

```bash
q9/build.sh <out dir> <Web 产物目录>      # 例如 ~/.vibench/versions/<版本>/web 的一份拷贝
bun q9/smoke.ts <out dir> <Web 产物目录>  # 编出的二进制真的起 Server：迁移、/api/version、网页、WebSocket、SIGTERM
q9/sizes.sh <out dir> <安装版的版本目录>  # 各种布局解压后和 tar.gz 的大小
```

`build.sh` 编出：Server、Dispatcher、命令行各一个；三合一（`q9/multi.ts`，`__server`、`__dispatcher` 分派）；Server 和命令行合一（`q9/server-cli.ts`），各另有一份用 `--asset` 把迁移和 Web 产物放进二进制的。`q9/probe-assets.ts` 看 `--asset` 放进去的文件在哪、`node:fs` 能怎么读。

## Q10（第 4 期步骤 1）：Server 全部测试在 `bun test` 下

见 [`q10/README.md`](q10/README.md)。
