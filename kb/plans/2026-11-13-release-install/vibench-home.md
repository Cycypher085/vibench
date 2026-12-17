---
created: 2026-11-13
tags:
  - release
  - dev-environment
  - dispatcher
  - claude-proxy
  - spec
---

# P1：可配置的 Vibench 根目录，开发和测试搬出 `~/.vibench`，Claude 代理改为读配置

属于[总 plan](index.md) 的第一期。

## PRD

### 背景

- **开发环境和正式环境在 `~/.vibench` 里混在一起。**
  - Agent 用的命令行 `~/.vibench/bin/vibench` 由两边共用：只升不降，dev 的测试会话会把它升到被测版本（KI-94）。
  - 附件和 SSH 目录两边共用。
  - dev 的 Dispatcher 状态和任务 worktree 默认也放在这里。
- **P2 要把 live 的库和主机身份放进 `~/.vibench`。** 在那之前，开发和测试必须先搬出去。
- **Claude 的代理默认是 `http://127.0.0.1:7897`**，这是作者本机的 Clash。别的用户没有这个代理，Claude 会连不上。开机启动时还会等这个端口最多 120 秒。

### 目标

- 每台 Mac 上 Vibench 的文件都在一个根目录里，根目录可以配置。
- 开发环境、`pnpm stack` 和自动测试都不再写 `~/.vibench`。
- Claude 默认不走代理，需要代理时在配置里写。作者的几台机器在切换前后都一直走代理。

### 功能与交互

- **根目录**
  - 默认是 `~/.vibench`，可以改成别的目录。
  - 这台设备上的命令行、Dispatcher 的配置和状态、附件、SSH 目录、访问闸门、日志、任务 worktree，全都在根目录下。
  - Agent 会话说明里写的命令行路径，以及子设备说明里的 SSH 配置路径，都指向这台设备实际的根目录。
- **开发环境**
  - dev 组用 `~/.vibench.dev`。dev 的会话用 `~/.vibench.dev/bin/vibench`。
  - dev 和 live 不再共用命令行，各自升级。
  - 在开发 checkout 里装命令行，默认装到 `~/.vibench.dev`。
- **`pnpm stack` 和自动测试**
  - 各自用临时目录。
  - 任何开发或测试进程要写 `~/.vibench` 时，明确报错并停下，不会悄悄写进去。
- **搬走旧东西**
  - dev 留在 `~/.vibench` 里的 Dispatcher 状态和任务 worktree，搬到 `~/.vibench.dev`。
  - 附件分不出是 dev 的还是 live 的，两边各留一份。
  - `~/.vibench` 里的 SSH 目录和命令行留给 live。
  - 搬完以后，dev 现有的 Issue、会话和 worktree 照常能用。
- **Dispatcher 的配置文件**
  - 默认位置移到根目录下。
  - 已经配对的设备（Orbit）升级以后照常上线，不用重新配对。
- **Claude 代理**
  - 默认不用代理。需要代理时在 Dispatcher 的配置里写；live 也能通过它的配置设置代理。
  - 设备页照常显示脱敏后的代理方式。
  - 开机启动只在配置了代理时才等代理端口。
  - 切换顺序：先给 Atlas 的 dev、live 和 Orbit 写好显式的代理配置，再上线改了默认值的版本。这样三者在切换前后始终走代理（Orbit 必须走代理，见 `kb/docs/claude-safety.md`）。
  - 分两批上线：第一批让代理改为读配置，默认值不变，不依赖 Orbit；第二批只把默认值改成不用代理，等 Orbit 的显式配置写好之后才上线。Orbit 不是一直在线，这样这一期的其余部分不用等它。

### 不做的事

- live 的数据不动，部署方式也不变（数据搬家是 P2，部署方式是 P3b）。
- 不改 live 正在用的端口和入口。

### 验收标准

- 在 dev 里启动并跑完一个 Issue 之后，`~/.vibench` 里没有任何由 dev 新建或改动的文件。
- dev 的会话说明里，命令行路径是 `~/.vibench.dev/bin/vibench`，Agent 用它能读到 Issue。
- 跑完 `pnpm stack` 和全部自动测试以后，`~/.vibench` 没有变化。
- 让一个测试或开发进程指向 `~/.vibench`，它会报错退出。
- 没配置代理的 Dispatcher 直接连 Claude；配置了代理的走代理。设备页的显示和实际一致。
- Atlas 的 dev、live 和 Orbit 升级以后仍然走代理（Orbit 要在线才能实机确认）。
- Orbit 升级以后自动上线，不用重新配对，子设备会话照常能跑。
- live 的会话照常；live 会话里的命令行仍是 `~/.vibench/bin/vibench`。

## Tech Design

遵守[总 plan](index.md) 的 D1、D2、D4、D5、D6。D3 的布局这一期只落地 dev、测试和子设备用得到的部分（`bin/`、`dispatcher.toml`、`dispatcher/`、`worktrees/`、`attachments/`、`ssh/`、`ssh-gate/`、`logs/`）。

### 现状

- **`~/.vibench` 的拼法分散在三处**：
  - Dispatcher 用 `homedir()` 拼：`config.ts`（`sshDir`、`worktree_root`、`attachment_root`、`defaultStateDir`）、`commands/access.ts`（`ssh`、`ssh-gate`、`bin`）、`commands/checks.ts`（`ssh/config`）、`ssh-gate.ts`（`runGate`）、`service.ts`（`logs`）。
  - Server 用 hello 的 `home` 加 `.vibench/...`：`domain/agent-access.ts` 的 `CLI_IN_HOME`（`AgentAccess.cliPath`，会话说明和 Reporter 的 `cli` 都来自它）、`domain/sub-device.ts`（子设备说明的 `sshConfig`）。
  - 安装脚本 `apps/server/src/http/dispatcher-install.ts`、命令行的 `apps/cli/scripts/install.ts`（`installLocal`，`install-local.ts` 和 `deploy/live.ts` 共用）写死 `$HOME/.vibench/bin`。
- **Dispatcher 配置**：默认 `~/.config/vibench/dispatcher.toml`（`config.ts` 的 `configFilePath`，`pair.ts`、`service.ts` 的 `--config` 各写一份）。`claude_proxy` 默认 `DEFAULT_CLAUDE_PROXY`（`agents/claude/proxy.ts`），`dispatcher.ts`、`identity.ts`、`commands/checks.ts`、`SdkDriver` 构造函数各有一处 `?? DEFAULT_CLAUDE_PROXY` 兜底；`deploy/live.ts` 另有一份同值的 `CLAUDE_PROXY`，靠 `deploy/test/live.test.ts` 的 "boot proxy agrees" 守着一致。
- **hello**：`dispatcher.home` 是 HOME，没有 Vibench 根目录。`protocolVersion` 17。协议文档的兼容规则（`kb/docs/dispatcher-protocol.md`「兼容规则」）：新增可选字段不用升版本，除非旧的一方悄悄丢掉它会让功能失效。
- **dev**（`process-compose.yaml`）：dispatcher 只设 `VIBENCH_SERVER_URL`、`VIBENCH_DISPATCHER_TOKEN`，其余全落在 `~/.vibench`。**live**（`process-compose.live.yaml`）：`live-dispatcher` 启动前 `unset` 全部 `VIBENCH_*`，用 `--config .live/dispatcher.toml`（`deploy/live.ts` 的 `configure()` 每次启动重新生成，只带 `server_url`、`token`、`dispatcher_id`、`state_dir`、`worktree_root`、可选的 `claude_path`、`codex_path`、`herdr`），所以 live 的 ssh、附件、命令行走默认的 `~/.vibench`。`waitForProxy()` 无条件等 `CLAUDE_PROXY` 的端口，默认 120 秒。
- **e2e / stack**：`src/cli.ts` 把命令行编译到 `<run>/agent-home/.vibench/bin/vibench`，`src/dispatcher.ts` 以 `HOME=agent-home` 启动编译出的 Dispatcher，靠“HOME 隔离”让会话说明指向临时目录；claude 的包装器再把 HOME 恢复成真实的（KI-94 剩下的缺口）。
- **2026-11-13 在本机核对的现场**（只读）：
  - `~/.vibench` 有 `attachments/`（13 个 Issue 目录，5.1 MB）、`bin/vibench`、`dispatcher/dsp_Atlas@127.0.0.1_4620/`（dev 的 state_dir，`sessions/` 是空的）、`ssh/`（只有 `id_ed25519` 和 `.pub`）。**没有** `worktrees/`、`ssh-gate/`、`logs/`，`~/.config/vibench/` 和 `~/.vibench.dev` 也不存在。
  - dev 库 `issue_worktrees` 0 行，`files` 里没有 `~/.vibench` 下的路径，`device_access` 0 行，`~/.ssh/authorized_keys` 里没有 `vibench:` 授权行。`git worktree list` 里只有 live 的 `#68`（在 `.live/worktrees`，与这一期无关）。
  - dev 库里 Atlas 和 Orbit（`dsp_Orbit`）上报的 `claudeProxy` 都是 `http://127.0.0.1:7897`；Orbit `autoUpdate=1`，最后在线 2026-10-22。

### 方案

**一个根目录变量，由各进程自己解析，不靠传递。** 新增包 `packages/home`（`@vibench/home`，只有纯函数和 `node:os`/`node:path`，Node 与 Bun 都能用，包间直接引用源码），所有拼路径的地方都经它：

```ts
resolveVibenchHome(env, osHome): string   // env.VIBENCH_HOME（绝对路径，或 ~/ 开头）?? <osHome>/.vibench；相对路径抛错
vibenchPaths(root)                        // { bin, cli, dispatcherBin, dispatcherToml, dispatcher, worktrees, attachments, ssh, sshConfig, sshGate, logs }
productionHome(): string                  // realpath(userInfo().homedir + '/.vibench')，不看 HOME 环境变量
assertHomeAllowed(root, permitted, production = productionHome()): void   // root 解析后等于 production 且 !permitted 就抛错
```

Server 也用 `vibenchPaths(root).cli`、`.sshConfig` 拼会话说明里的路径，保证两边对布局的理解一致。比较用 `userInfo().homedir` 而不是 `HOME`：测试把 `HOME` 指到临时目录时 `<HOME>/.vibench` 不是正式目录，不会误拦。

| 进程 | 怎么得到根目录 | 守卫 |
|---|---|---|
| dev 的 Dispatcher | `process-compose.yaml` 给 `VIBENCH_HOME=${HOME}/.vibench.dev` | 根目录等于 `~/.vibench` 且未获许可就退出 |
| `pnpm stack`、e2e | `src/dispatcher.ts` 给每个 Dispatcher 设 `VIBENCH_HOME=<run>/vibench-home`；命令行也编译进去 | `startDispatcher`、`buildCli` 断言根目录在 `run.root` 下，否则抛错 |
| 单元测试 | 配置对象里注入临时 `vibenchHome` | 主入口的守卫另有测试；库函数不再有 `?? homedir()` 的兜底，不传路径就是类型错误 |
| live 的 Dispatcher | 不设，取默认 `~/.vibench`（hello 报 `~/.vibench`，满足“live 会话里仍是 `~/.vibench/bin/vibench`”） | `process-compose.live.yaml` 在 `unset VIBENCH_*` 之后显式 `export VIBENCH_INSTALLED=1` |
| 已配对的子设备（Orbit） | 不设，取默认 `~/.vibench` | 二进制就在 `<根目录>/bin/vibench-dispatcher` 视为已安装 |
| 开发 checkout 里的 `install-local` | `VIBENCH_HOME ?? ~/.vibench.dev` | 守卫，不许可 |
| `deploy/live.ts` 的 `installLocal` | 显式传 `~/.vibench` | 显式许可（live 是正式环境这一侧） |
| Server | 这一期**不读** `VIBENCH_HOME`（它不写根目录下的任何文件），只用设备上报的根目录拼路径 | 以后也不读：P2 的 live 和 P3a 的安装版都由启动方按根目录显式给出 `VIBENCH_DB_PATH`、`VIBENCH_RELAY_STATE_DIR` 等，所以 Server 不需要守卫 |

**许可（`permitted`）的判定**只在 Dispatcher 里：`VIBENCH_INSTALLED=1`，或 `realpath(process.execPath) === <根目录>/bin/vibench-dispatcher`。第二条让 Orbit 这类老的 launchd 服务（plist 里没有任何标记）在二进制被自动升级后照常启动；任何从 `dist/`、`apps/e2e/tmp/`、`bun run src/main.ts` 启动的开发进程都不满足。这是默认拒绝：忘了设 `VIBENCH_HOME` 的开发和测试进程会立即报错，而不是悄悄写进正式目录。`VIBENCH_INSTALLED` 只给 live 过渡用，P3b 起 live 的二进制装在 `~/.vibench/bin`，这条随之删掉。

**hello 新字段 `dispatcher.vibenchHome`**（绝对路径，可选，`absolutePathSchema`）。

- Dispatcher 总是上报。Server 在 `devices` 表存一列 `vibenchHome`，拼路径时优先用它；没有（旧 Dispatcher）就退回 `home + '/.vibench'`，没有 `home` 就是 `~/.vibench`（现有的 `cli-without-home` 快照原样保留）。
- **不加 `PROTOCOL_VERSION`**（仍是 17）。依据协议文档的兼容规则：这是 Dispatcher 发给 Server 的可选字段，旧 Dispatcher 不发，新 Server 用旧办法兜底，什么也不会悄悄失效；反过来新 Dispatcher 对旧 Server，zod 忽略多出的字段，旧 Server 仍用 `home + .vibench`，而它面对的新 Dispatcher 只会是默认根目录，路径依然正确。
- **不加的后果**：Orbit（`autoUpdate=1`）不会因为这一期被 4426 自动升级，要升级就由人在它上面重跑安装命令（见「上线与迁移」）。加了的后果相反：Server 一上线，dev 的 Dispatcher 收到 4426 退出，live 的 Dispatcher 在 live 重新部署前连不上，Orbit 一上线就自动下载并换二进制、重启，会话被打断。所以不加；总 plan「跨期的风险」已按此写，不违反 D2。Orbit 会不会直连不靠这一条保证：别的任务随时可能升协议版本，靠的是下面 D6 的「分两批」。
- 否决的备选：Server 查询命令（旧 Dispatcher 会回 `invalid_command`，还得升版本）；让 Server 从 `home` 猜 `.vibench.dev`（D2 明确否决）。
- 只有 Server 的存储和路径拼接用到它；`DeviceView`（`packages/http`）不暴露，所以不动 `API_VERSION`，`pnpm api:contract` 的指纹不应变化，实现完确认一次。

**Dispatcher 配置位置（D5）**：默认 `<根目录>/dispatcher.toml`。该文件不存在、而且根目录就是默认的 `~/.vibench` 时，读旧位置 `~/.config/vibench/dispatcher.toml` 并打一条警告；dev、测试等非默认根目录不读旧位置，避免开发进程拿到正式设备的凭据。`service install`（用户主动操作）把旧文件原样 `rename` 到新位置，并且 plist 不再写 `--config`（走默认解析）。已经在跑的老 plist（带 `--config <旧路径>`）是显式路径，新二进制照样读，所以自动升级后的 Orbit 也能上线。`pair` 写新位置；旧位置已有完整配置时同样幂等返回（和现在的“同一 Server 已有完整凭据时成功”一致）。

**Claude 代理（D6），分两批**：

- **第一批（和这一期的其余代码一起上线，不依赖 Orbit）**：把默认值收到一处，值不变。`Config.claudeProxy` 变成必填字符串，`loadConfig` 里 `env ?? file ?? DEFAULT_CLAUDE_PROXY`；`dispatcher.ts`、`identity.ts`、`commands/checks.ts` 的三处 `??` 兜底删掉，`SdkDriver` 构造函数的默认值暂时不动。live 的 `VIBENCH_CLAUDE_PROXY` 键、`configure()` 写 `claude_proxy`、`waitForProxy()` 读配置，也在这一批。这一批上线后，没写显式配置的设备行为和现在完全一样。
- **第二批（单独一个提交，标题写明「Claude 代理默认改为不用」）**：删除 `DEFAULT_CLAUDE_PROXY`，`loadConfig` 的兜底改成 `'none'`，`SdkDriver` 构造函数的默认值改成 `'none'`（假 SDK 的测试不用逐个改），`deploy/live.ts` 删掉 `CLAUDE_PROXY`。**合并的前提是 0a、0b、0c 都已完成并核对过**（见「上线与迁移」）。最迟在 P5 公开之前合并；到那时 Orbit 还没上线，就停下问用户。
- 为什么拆：新默认值是随二进制走的。Orbit（`autoUpdate=1`）只要遇到一次协议版本不符就会自动换上当时 master 的二进制，而别的任务随时可能升 `PROTOCOL_VERSION`。默认值没翻之前，它换上哪个二进制都仍然走 7897；翻的时候它已经有显式配置。这样不需要「Orbit 写好之前谁都不许升协议版本」这种只写在文档里的约定。

`checks.ts` 对 `none` 本来就返回 `na`，设备页的 `proxyText('none')` 本来就显示“不走代理”，Server 的 `device-checks.ts` 本来就对 `none` 不要求代理连通，所以 Server 和 Web 不用改，显示与实际一致。

- **dev**：代理写在 `~/.vibench.dev/dispatcher.toml`（`claude_proxy = "http://127.0.0.1:7897"`，0600，不进仓库；D5 的默认位置正好读到它）。不放进 `process-compose.yaml`，避免把作者的 Clash 端口写进仓库。
- **`pnpm stack`、e2e、Dispatcher 的真实 claude 测试和探测脚本**：这台 Mac 上 claude 必须走代理，所以它们显式取代理：外层环境的 `VIBENCH_CLAUDE_PROXY`，没有就读真实 `~/.vibench.dev/dispatcher.toml` 里的 `claude_proxy`（只读），都没有才是 `none`。公共函数放在 `apps/dispatcher/test/support/claude-proxy.ts` 和 `apps/e2e/src/claude-proxy.ts`（两个包互不引用）。
- **live**：`live.env` 增加 `VIBENCH_CLAUDE_PROXY`（`configKeys()` 的白名单正则 `[A-Z_]*PROXY` 已经放行）。`configure()` 有这个键就写 `claude_proxy` 到 `dispatcher.toml`（live 的 Dispatcher 启动时 `unset` 了所有 `VIBENCH_*`，环境变量传不进去，只能走文件）；值只接受 `none` 或 http(s) URL，不合法就失败。`waitForProxy()` 读同一个键：配了就等它的 host:port，值为 `none` 就不等（`proxyWaitSeconds` 记 0，不调用 `nc`）。没配时，第一批仍按 `CLAUDE_PROXY` 等（和 Dispatcher 的默认值一致，“boot proxy agrees with the Dispatcher default” 那条测试保留）；第二批删除 `CLAUDE_PROXY` 常量，没配就不等，那条测试换成“没配不等、配了按配置等”。
- **Orbit**：显式写 `claude_proxy` 到它的 `~/.config/vibench/dispatcher.toml`（老二进制就认这个键），详见「上线与迁移」。

**KI-94**：dev 的会话说明从此指向 `~/.vibench.dev/bin/vibench`，stack 指向临时目录，正式的 `~/.vibench/bin/vibench` 只剩 live 的会话在用，“dev 的测试会话把它升到被测版本”这条路径消失。剩下的缺口是 Agent 不照说明、自己手写 `~/.vibench/bin/vibench`；用 KI-94 自己写的处理方向补：`check-transcripts` 扫 Bash 调用，命令里出现真实 `~/.vibench/bin/vibench`（`productionHome()` 下的路径）就不通过。做了这条，KI-94 关闭；不做就改写成只剩手写路径的缺口。

### 数据变动

- **Server**：`devices` 加一列 `vibenchHome`（`text()`，可空，不回填；老设备下次连接时由 hello 写入，旧 Dispatcher 永远是 null）。drizzle 迁移，按 `apps/server/AGENTS.md`「迁移」：先在拷贝里生成（或在 worktree 里直接 `pnpm db:generate`），读一遍生成的 SQL，对 `data/dev.sqlite` 的拷贝演练，再放进 `drizzle/`。`DeviceRow` 随 schema 变，`DeviceView` 不变。
- **协议**：`hello.dispatcher.vibenchHome`（可选）。`packages/protocol/fixtures/valid/hello.vibench-home.json` 新增，`hello.json` 保持不变（证明老 hello 仍合法），`pnpm gen:schema` 重新生成 `schema/protocol.schema.json`。`kb/docs/dispatcher-protocol.md` 第 251 行那段（v7 起 hello 的可选字段）补一句。按根 `AGENTS.md`，协议包的改动单独提交，说明写“新增可选 hello 字段，不升版本，原因见本 spec”。
- **Dispatcher 配置**：新增位置 `<根目录>/dispatcher.toml`；`Config` 增加必填的 `vibenchHome`，`sshDir`、`worktreeRoot`、`attachmentRoot`、`stateDir` 的默认值都由它推出（绝对路径，不再带 `~`；配置文件里用户自己写的 `~/…` 仍按 HOME 展开）。新环境变量 `VIBENCH_HOME`（不在 `KEYS` 里，不是配置文件的键，由 `main.ts` 在读配置之前解析）和 `VIBENCH_INSTALLED`，都以 `VIBENCH_` 开头，会被 `agentEnvironment` 去掉，不会漏给 Agent。
- **授权行**：`access.authorize` 写进 `~/.ssh/authorized_keys` 的强制命令多一个 `--vibench-home '<根目录>'`；`ssh-gate` 没有这个参数（老的授权行）就读 `~/.vibench/ssh-gate`。
- **目录搬迁**：见「上线与迁移」，没有其他数据格式变化。`live.env` 新增可选键 `VIBENCH_CLAUDE_PROXY`。

### 逻辑变动

**`packages/home`（新）**：上面的四个函数，加 `package.json`（`exports` 指 `./src/index.ts`，同 `@vibench/noise`）和单元测试。判断：新增一个包要动 `pnpm-lock.yaml`，按根 `AGENTS.md` 属于根目录配置，单独提交。否决的备选是每个模块各写一份解析：Dispatcher、CLI、Server、e2e、`deploy/live.ts` 五处，守卫的比较方式一旦不一致就失效。

**`packages/protocol`**：`messages.ts` 的 `helloSchema.dispatcher` 加 `vibenchHome: absolutePathSchema.optional()`，注释写明缺省时 Server 退回 `home + .vibench`。顺序：fixture 和 `test/protocol.test.ts` → zod → `gen:schema`。

**`apps/dispatcher`**
- `src/home.ts`（新）：`runtimeHome(env, osHome, execPath)`：`resolveVibenchHome` → `assertHomeAllowed(root, permitted)`，permitted 为上面的两条。`main.ts` 在处理 `--help`、`--version`、`ssh-gate` 之后、`service`/`pair`/运行之前调一次，失败走现有的顶层错误出口（`ERROR …` 加退出码 1）；之后的分支都用这个根目录。
- `config.ts`：`ConfigSources` 增加 `vibenchHome`；`configFilePath` 按 D5；默认值都改成 `vibenchPaths(root)`。`Config` 增加 `vibenchHome`、`claudeProxy` 变必填，`configPath`（用于打旧位置警告）。`dispatcher.example.toml` 的路径跟着改，代理说明在第二批改。
- 代理，第一批：`dispatcher.ts`、`identity.ts`、`commands/checks.ts` 去掉 `??` 兜底，`DEFAULT_CLAUDE_PROXY` 只剩 `loadConfig` 和 `sdk-driver.ts` 两处引用。第二批：`agents/claude/proxy.ts` 删 `DEFAULT_CLAUDE_PROXY`，`loadConfig` 兜底 `'none'`，`sdk-driver.ts` 默认 `'none'`。
- `identity.ts` 的 `dispatcherIdentity` 加 `vibenchHome: config.vibenchHome`。
- `commands/access.ts`：`AccessEnvironment` 加 `vibenchHome`（必填，去掉所有 `env.home ?? homedir()` 兜底）；`ssh`、`ssh-gate`、`bin` 都走 `vibenchPaths`；`updateAuthorizedKeys` 的强制命令带 `--vibench-home`（用 `shellQuote`）。`updateAuthorizedKeys(home, …)` 的 `home` 仍是 HOME（`~/.ssh` 在那里）。
- `ssh-gate.ts`：`runGate` 认 `--vibench-home`；缺省 `~/.vibench`（老授权行）。不加守卫：它是 sshd 拉起的、只读，且已授权的行本来指向已安装的二进制。
- `commands/checks.ts`：`sshConfig` 取 `vibenchPaths(config.vibenchHome).sshConfig`；`env.HOME` 仍给工具探测用。
- `service.ts`：`ServiceInput` 加 `vibenchHome`；日志目录 `<根目录>/logs`；`ProgramArguments` 去掉 `--config`；根目录非默认时 plist 的环境变量加 `VIBENCH_HOME`；旧位置有配置、新位置没有时 `rename`。plist 内容变了走已有的 bootout/bootstrap 重载。
- `pair.ts`：配置位置按 D5；旧位置已有完整配置时幂等返回。
- `scripts/reporter-probe.ts`（现在直接用 `~/.vibench/bin/vibench`）、`e2e-real.ts`、`long-hold.ts`、`claude-runtime-probe.ts`、`herdr-probe.ts` 和 `*.real.test.ts`：设 `VIBENCH_HOME` 到临时目录，代理走 `test/support/claude-proxy.ts`。

**`apps/server`**
- `db/schema.ts`、`domain/devices.ts`：`devices.vibenchHome`；`recordHello` 写 `hello.dispatcher.vibenchHome ?? null`。新增 `vibenchHomeOf(row)`：`row.vibenchHome ?? (row.home ? join(row.home, '.vibench') : null)`。
- `domain/agent-access.ts`：`CLI_IN_HOME` 删掉；`cliPath` 选出 `vibenchHome` 和 `home`，返回 `vibenchPaths(vibenchHomeOf(row) ?? '~/.vibench').cli`。
- `domain/sub-device.ts`：`sshConfig` 取子设备的 `vibenchPaths(vibenchHomeOf(sub)!).sshConfig`；`home` 的前置检查保留（`workspacePath` 还用它）。
- `http/dispatcher-install.ts`：脚本里 `vh="${VIBENCH_HOME:-$HOME/.vibench}"` 代替所有 `$HOME/.vibench`，调 `pair`、`service install` 时带 `VIBENCH_HOME="$vh"`，结尾提示里的日志路径用 `$vh`。脚本在用户的终端里跑，Server 不知道它的根目录，所以用环境变量，不由 Server 填。

**`packages/prompts`、Storybook**：不改。prompts 只接收调用方拼好的 `cli`、`sshConfig` 字符串；`/Users/me/.vibench/...` 是示例值（正式默认位置的样子），预览时设备用不了命令行的兜底 `USUAL_CLI = '~/.vibench/bin/vibench'` 也仍然是“通常的位置”。Storybook 的假 Server（`fake-server/prompts.ts`、`sessions.ts`、`worktrees.ts`、`fixtures.ts`、`scenes/home.ts`）同理，只把 `fake-server/prompts.ts` 里 “HOME/.vibench/bin/vibench” 的注释改成“设备的 Vibench 根目录”。这样不触发 Server 的逐字快照变化。

**`apps/cli`**：`scripts/install.ts` 的 `installLocal(source, { home, permitProduction, onlyUpgrade })`：`home` 必填，目标是 `vibenchPaths(home).cli`，不许可时 `assertHomeAllowed`；`scripts/install-local.ts` 取 `VIBENCH_HOME ?? ~/.vibench.dev`（用 `resolveVibenchHome` 再套默认值），不许可；`deploy/live.ts` 传 `home: ~/.vibench` 加 `permitProduction: true`，仍是 `onlyUpgrade`（P3b 再改）。`src/update.ts` 本来只替换自己所在的路径，不改，注释里的 “dev and live share” 删掉。CLI 版本号加一（改了 CLI 要升，见 `apps/cli/AGENTS.md`）。

**`apps/e2e`**：`src/cli.ts` 编译到 `<run>/vibench-home/bin/vibench`；`src/dispatcher.ts` 设 `VIBENCH_HOME=<run>/vibench-home`，`hasCli` 改查这个路径，保留 `HOME=agent-home` 隔离（git 配置、ssh 等其他东西仍不碰真实家目录），并断言 `VIBENCH_HOME` 在 `run.root` 下；加代理取值（`claude-proxy.ts`）；`stack up` 前断言同样的事，并在 `status --json` 里加 `vibenchHome`。`check-transcripts` 加 KI-94 那条检查。

**`process-compose.yaml`**：dev 的 `dispatcher.environment` 加 `VIBENCH_HOME=${HOME}/.vibench.dev`。**`process-compose.live.yaml`**：`live-dispatcher` 的 `unset` 之后一行 `export VIBENCH_INSTALLED=1`（注释写明 P3b 起不需要）。**`deploy/live.ts`**：如上，另外 `validatePaths` 里 “和 `~/.vibench/dispatcher`、`~/.vibench/worktrees` 重叠” 的检查保留（P2 之前仍有意义）。

**文档**（同一个提交）：根 `AGENTS.md`（本地开发环境：dev 用 `~/.vibench.dev`；`install-local` 默认装到那里；live 的 `live.env` 可设 `VIBENCH_CLAUDE_PROXY`；`validatePaths`）、`apps/dispatcher/AGENTS.md`（“测试和脚本要自己指定 `state_dir`”那条改成指定 `VIBENCH_HOME`；配置位置；代理默认）、`apps/cli/AGENTS.md`、`apps/e2e/AGENTS.md`、`kb/docs/claude-safety.md`、`multi-device.md`（第 47 行代理、安装位置、配置位置、升级命令）、`stack.md`、`deployment.md`（Agent 命令行、`live.env` 的键、开机等代理）、`dispatcher-protocol.md`、`server-api.md`（命令行路径来自设备上报的根目录）、`acceptance-steps.md` 里 stack 的路径描述；`kb/known-issues.md`：KI-94 关闭或改写，KI-25 的目录路径改成“`<根目录>/dispatcher/…`”。

### 上线与迁移

动 live、Orbit、VPS 之前先问用户；dev 的搬家会重启 dev 的 Dispatcher、结束进行中的 claude，要在 Vibench 会话之外（用户的终端）做。**本机改完代码并通过测试之前，不做任何搬家。**

**D6 的顺序：先写显式代理，后换默认值。** 0a–0c 都能在代码上线之前做（老二进制认 `claude_proxy`，值与现在的默认相同，行为不变）。0b、0c 不依赖 Orbit，和第一批代码一起做；0a 等 Orbit 在线。三项都完成并核对之后，才合并第二批（步骤 5）。

- [x] **0a. Orbit**（要在线，用户同意后 `ssh orbit.ts`）：先确认它的 `~/.config/vibench/dispatcher.toml` 里没有 `claude_proxy`，再追加 `claude_proxy = "http://127.0.0.1:7897"`（与 dev 库里它上报的值一致）。不重启它：文件在下次启动时才读，现在的行为不变。Orbit 不在线就等：第一批代码照常上线，步骤 1–3 照常做，**只有第二批（步骤 5）等它**。在那之前它因为任何原因自动升级，换上的二进制默认值仍是 7897。 **不再适用（2026-11-14）**：Orbit 改为跑安装版的第二台主机，`setup` 在 `~/.vibench/dispatcher.toml` 显式写了 `claude_proxy = "http://127.0.0.1:7897"`，ri-p1-proxy2 核对过。
- [x] **0b. Atlas 的 dev**：`mkdir -m 700 ~/.vibench.dev`，写 `~/.vibench.dev/dispatcher.toml`（0600）`claude_proxy = "http://127.0.0.1:7897"`。
- [x] **0c. Atlas 的 live**：用 envops 往 `.live/live.env` 加 `VIBENCH_CLAUDE_PROXY=http://127.0.0.1:7897`（不读文件内容）。老的 `live.ts` 放行这个键、但忽略它，没有影响。

**1. 代码上线（master）**：dev 的 Server 自动重启并执行迁移（备份在 `apps/server/data/dev.sqlite.bak-…`）；dev 的 Dispatcher 不会自动重启，仍是老代码，行为不变。

**2. dev 的切换**（用户终端；`process-compose down` 后 `up -D`，因为 yaml 改了，单独 `process restart` 不会重读）：

- [x] 停 dev 的 dispatcher（`process-compose process stop dispatcher`）。
- [x] 搬 state_dir：`mv ~/.vibench/dispatcher/dsp_Atlas@127.0.0.1_4620 ~/.vibench.dev/dispatcher/`（目录名不变，里面的 `sessions/` 现在是空的；若有未确认的事件，搬过去后新 Dispatcher 会读回并补报）。`~/.vibench/dispatcher/` 空了就留着，由用户决定是否删。
- [x] 附件复制，不搬（分不出是 dev 还是 live 的，各留一份）：`cp -cR ~/.vibench/attachments ~/.vibench.dev/attachments`。
- [x] **worktree：目前没有要搬的**（上面的现场核对：目录不存在、库里 0 行）。实施时再核对一次，`select count(*) from issue_worktrees`；如果那时有，**不搬**：worktree 的路径写在 git 的 worktree 记录、`issue_worktrees.path` 和 claude 的会话记录目录名里（该目录名由 cwd 推出，搬了就恢复不了会话），先让这些 Issue 合并或回收，再切换。万一必须保留，只能把 dev 的 `worktree_root` 显式配回旧位置，这违反“dev 不写 `~/.vibench`”，需用户决定。
- [x] `~/.vibench/bin/vibench`、`~/.vibench/ssh/` 留给 live，不动；dev 在 `~/.vibench.dev/ssh` 里重新生成自己的密钥（dev 只做主设备，没有授权关系依赖旧公钥：`device_access` 0 行）。
- [x] `down` 再 `up -D`（用户确认；会重启 Server 和 Web），确认 dev 设备页的 Dispatcher 在线、代理仍显示 `http://127.0.0.1:7897`。
- [x] `pnpm --filter @vibench/cli install-local`：命令行装到 `~/.vibench.dev/bin/vibench`。
- [x] 切换前已经开始的 dev 会话，快照里的说明仍写 `~/.vibench/bin/vibench`（重试和恢复沿用快照）。它们继续能用，但可能触发那份命令行升级；用户尽量结束它们，不要依赖。这是一次性的残留。

**3. live**（先问用户，`pnpm live deploy --yes` 会结束 live 的会话）：

- [ ] 部署后 `pnpm live status` 看 `boot.json` 的 `proxyWaitSeconds`、`live-dispatcher` 日志；设备页 live 设备的代理仍是 `http://127.0.0.1:7897`；开一条 live 会话，说明里仍是 `~/.vibench/bin/vibench`。 2026-11-14：除「开一条 live 会话看说明里的路径」外都已核对，剩这一项等用户下一条 live 会话。
- [x] 若 live 上线后代理显示成“不走代理”：说明 `live.env` 的键没写成功，立即补写并 `pnpm live` 重启 Dispatcher（先问用户），不要继续。 2026-11-14：没有发生，live 设备页 Atlas 仍是 7897。

**4. Orbit 升级**（不再适用：2026-11-13 起 Orbit 跑安装版，见 P3a）（在线、用户同意；没有协议升级，不会自动发生）：

- [ ] 在 dev 的页面生成配对码，在 Orbit 上重跑安装命令（`curl -fsSL '<公开地址>/dispatcher/install.sh' | sh -s -- <新配对码>`）：脚本下载新二进制到 `~/.vibench/bin/`，`pair` 看到旧位置已有完整配置就幂等返回（码不被兑换），`service install` 把配置挪到 `~/.vibench/dispatcher.toml` 并重载服务。配置里的显式 `claude_proxy` 不变。
- [ ] 设备页看 Orbit 在线、代理仍是 `http://127.0.0.1:7897`、`vibenchHome` 是 `~/.vibench`（经会话说明验证，页面不显示它）；不需要重新配对。
- [ ] 老授权行和 `~/.vibench/ssh-gate` 的处理：目前 `device_access` 是空的，没有要迁移的授权；以后新授权的强制命令自带 `--vibench-home`。如果实施时已经有了老授权，让 dev 重新授权一次（撤销再授权），或保留读 `~/.vibench` 的老行（`ssh-gate` 兼容）。

**5. 第二批：翻默认值**（0a、0b、0c 都完成之后；不必等步骤 4，Orbit 的显式配置在老二进制和新二进制上都生效）：

- [x] 核对三处显式配置都在：dev 设备页 Atlas 和 Orbit 上报的代理、`pnpm live status` 的 `proxyWaitSeconds` 和 live 设备页的代理，都是 `http://127.0.0.1:7897`，且来自配置而不是默认值（Orbit 用 `ssh orbit.ts` 看一眼文件里有这个键，不打印别的内容）。 2026-11-14 核对（ri-p1-proxy2）：dev 配置和设备接口都是 7897；live 的 `live.env` 有 `VIBENCH_CLAUDE_PROXY`（自启关着，`proxyWaitSeconds` 没有值，改看部署的提交含第一批）；Orbit 安装版配置文件第 6 行。
- [x] 合并第二批的提交。dev 的 Dispatcher 手动 restart；live 随下一次部署带上（先问用户）。之后各自的设备页仍显示 `http://127.0.0.1:7897`。 dev 部分 2026-11-14 完成（ac9a80a3，restart 后 Atlas 仍是 7897）；**live 等下一次部署**（先问用户），部署前先看 live 设备页有没有靠旧默认值走代理的子设备。 live 2026-11-14 随 P2 窗口后的部署（acf24aa4）带上，部署前无子设备，部署后 Atlas 仍是 7897。
- [x] 到 P5 公开之前 Orbit 一直没上线：停下问用户（例如先把它从 dev 的设备里移除，等 P3b 重新配对时再写显式配置）。 不再适用：Orbit 不再是 dev 的子设备。

### 实施步骤

先写测试再实现（BDD，数据与逻辑相关）。每一步都能单独运行验证；收尾按根 `AGENTS.md`：根目录 `pnpm test --changed` 和 `pnpm typecheck`。根目录配置（新增包）、`packages/protocol` 单独提交。

- [x] 1. `packages/home`：先写测试（默认值、`VIBENCH_HOME` 绝对路径与 `~/`、相对路径报错、`vibenchPaths` 的布局与 D3 一致、`assertHomeAllowed` 在注入的 `production` 上拦住/放行、符号链接指向正式目录也拦住），再实现。`cd packages/home && pnpm test`。
- [x] 2. 协议：fixture `hello.vibench-home.json`、`test/protocol.test.ts`（带字段合法、不带字段仍合法、相对路径非法）→ zod → `pnpm gen:schema`。`cd packages/protocol && pnpm test`。确认 `PROTOCOL_VERSION` 没变。
- [x] 3. Dispatcher 配置与代理（第一批）：改 `config.test.ts`（默认路径都在根目录下；`claudeProxy` 是必填字符串，没配时仍是 `DEFAULT_CLAUDE_PROXY`；文件和环境变量显式值照旧；D5：新位置优先、旧位置只在默认根目录下作为兜底并带警告、非默认根目录不读旧位置、显式 `--config` 缺文件仍报错）、`device-identity.test.ts`（hello 带 `vibenchHome`）、`session-env.test.ts` 和 `claude-runtime.test.ts`（不再引用 `DEFAULT_CLAUDE_PROXY`，用显式代理，这样第二批不用再动它们），再实现。`cd apps/dispatcher && pnpm test test/config.test.ts test/device-identity.test.ts test/session-env.test.ts`。
- [x] 4. Dispatcher 入口守卫：`test/home.test.ts`（`runtimeHome`：真实正式目录且未许可抛错、`VIBENCH_INSTALLED=1` 或二进制在 `<根>/bin` 下放行、临时目录放行）和一条进程级测试（`bun run src/main.ts` 带 `VIBENCH_HOME=<真实 ~/.vibench>`，在写任何东西之前退出码为 1、标准错误有说明）。实现 `src/home.ts` 并接进 `main.ts`。
- [x] 5. 访问闸门与检查：改 `access.test.ts`（路径在根目录下、授权行带 `--vibench-home`、`runGate` 认 `--vibench-home` 且无参数时读 `~/.vibench`）、`device-checks.test.ts`（`ssh/config` 位置），再实现。
- [x] 6. `service`、`pair`：改 `install.test.ts`（假 launchctl，临时 HOME）：plist 无 `--config`、日志在根目录下、非默认根目录写 `VIBENCH_HOME`、旧配置被 `rename`、老 plist 重载；`pair` 的位置与幂等。再实现。
- [x] 7. Server：fake-dispatcher 的 hello 加 `vibenchHome`，写测试：上报 `/Users/me/.vibench.dev` 时会话说明和 Reporter 的 `cli` 是 `/Users/me/.vibench.dev/bin/vibench`、子设备说明的 SSH 配置在子设备的根目录下；不上报时退回 `home + .vibench`；`cli-without-home` 快照原样。迁移（`test/migration.test.ts` 的机制测试）。再实现 schema、迁移、`devices.ts`、`agent-access.ts`、`sub-device.ts`。`cd apps/server && pnpm test test/sub-device.test.ts test/session-note.test.ts test/reporter.test.ts test/migration.test.ts`；逐字快照 `test/agent-messages` 不加 `-u`，有 diff 就是改错了。
- [x] 8. 安装脚本：`cli-install.test.ts` 加用例：设了 `VIBENCH_HOME` 时二进制和命令行装在那里、`pair` 与 `service install` 带着环境变量；没设仍在 `$HOME/.vibench`。再改 `dispatcher-install.ts`。
- [x] 9. CLI：`binary.test.ts` 和 `update.test.ts` 里 `install-local` 的用例：默认装到 `$HOME/.vibench.dev/bin/vibench`、`VIBENCH_HOME` 可改、指向正式目录时报错且文件不变、`permitProduction` 放行。再改 `install.ts`、`install-local.ts`，升版本号。`cd apps/cli && pnpm test`；涉及路径和环境变量，编译后再跑一遍（`pnpm build`）。
- [x] 10. e2e 与 stack：`dispatcher-selection.test.ts` 加用例（环境里的 `VIBENCH_HOME` 在 `run.root` 下；外层 `VIBENCH_CLAUDE_PROXY` 透传、没有则读 dev 的配置、都没有则 `none`；根目录不在 `run.root` 下时抛错），再改 `cli.ts`、`dispatcher.ts`、`stack.ts`、`claude-proxy.ts`。`cd apps/e2e && pnpm test test/dispatcher-selection.test.ts`。
- [x] 11. Dispatcher 的脚本和真实 claude 测试：改成设 `VIBENCH_HOME`、用 `claude-proxy.ts`（不运行，真实检查留到验收）。
- [x] 12. `deploy/live.ts`（第一批）：先改 `deploy/test/live.test.ts`（`configure` 写 `claude_proxy`、无键不写、非法值失败；开机在配了 `none` 时不调用 `nc`、配了地址按 host:port 等、没配仍按默认地址等；“boot proxy agrees” 保留；live 部署仍把命令行装到 `<HOME>/.vibench/bin/vibench`；yaml 里有 `VIBENCH_INSTALLED`），再实现；`process-compose.yaml`、`process-compose.live.yaml`。`pnpm test:deploy`。
- [x] 13. KI-94：`check-transcripts` 的检查及它的测试（`apps/e2e/test/transcript-check-*.test.ts` 的风格）。
- [x] 14. 文档与已知问题（见上）。`pnpm api:contract` 确认接口指纹没有变化。
- [x] 15. 收尾：根目录 `pnpm test --changed`、`pnpm typecheck`。
- [x] 16. 上线与迁移的 0b、0c（可以最先做，不依赖代码），1–3 按「上线与迁移」，每步先问用户。0a 和 4 等 Orbit 在线。 0b、0c、1–3 完成；0a、4 不再适用（Orbit 改装安装版，P3a）。
- [x] 17. 实机验收（下面）里不依赖 Orbit 和默认值的各条。
- [x] 18. 第二批（0a 完成之后，单独一个提交）：先改测试（`config.test.ts`：没配时 `claudeProxy` 是 `none`；`deploy/test/live.test.ts`：没配不调用 `nc`，“boot proxy agrees” 换成“没配不等、配了按配置等”），再删 `DEFAULT_CLAUDE_PROXY` 和 `CLAUDE_PROXY`、改 `dispatcher.example.toml` 和文档里的代理默认值。`pnpm test --changed`、`pnpm typecheck`、`pnpm test:deploy`，然后按「上线与迁移」步骤 5 上线。 完成：ac9a80a3。
- [x] 19. 补做依赖 Orbit 和默认值的验收（代理直连、Orbit 升级后的子设备会话），勾选总 plan 的 P1。P2、P3a 不用等这两步。 2026-11-14：「不配代理就直连」只用单元测试证明（`claude-safety.md` 不许在 Atlas 上让真实 claude 直连）；子设备会话移到 P3b。剩 live 部署带上第二批，之后勾总 plan 的 P1。

### 测试与验证

| PRD 验收标准 | 怎么验 |
|---|---|
| dev 跑完一个 Issue 后 `~/.vibench` 没有 dev 新建或改动的文件 | 切换后（步骤 16-2）：先在 live 空闲时记一份清单 `find ~/.vibench -print0 \| xargs -0 stat -f '%N %m %z' \| sort > before.txt`，在 dev 里建一个带附件的 Issue 并启动、跑完整个回合（含 Reporter），再记 `after.txt`，`diff` 必须为空；清单里 `~/.vibench.dev` 下应有 `dispatcher/`、`attachments/`、`ssh/`、`bin/vibench`、dev 的 `worktrees/`（用一个 worktree Issue）。过程中不启动 live 的会话（live 自己会写 `attachments/`）。 |
| dev 的会话说明里命令行是 `~/.vibench.dev/bin/vibench`，Agent 用它能读到 Issue | 同一个 Issue 的首条消息里看会话说明（`GET` 会话时间线或 `pnpm session:inspect`）；让 Agent 运行说明里的 `issue` 命令，输出是该 Issue；Agent 的 Bash 调用路径用 `check-transcripts` 的新检查核对。单元：步骤 7 的 Server 用例。 |
| 跑完 `pnpm stack` 和全部自动测试后 `~/.vibench` 没有变化 | 清单前后对比（同上），中间跑 `pnpm stack up` 走下面的几步、`pnpm test`（`--changed` 之外这一次在根目录按 `AGENTS.md` 的“只有改了根目录配置才跑全量”执行，这期新增了包，所以属于）、`pnpm test:deploy`；用到真实 claude 的 e2e 场景由下面的 stack 走查覆盖，不另跑。 |
| 让一个测试或开发进程指向 `~/.vibench` 会报错退出 | 步骤 1、4、9、10 的单元与进程级测试；再手动一次：`VIBENCH_HOME=$HOME/.vibench bun run src/main.ts`（在 `apps/dispatcher`）立即以 1 退出，`~/.vibench` 不变；不设 `VIBENCH_HOME` 直接跑同样退出。 |
| 没配代理的 Dispatcher 直连；配了的走代理；设备页显示与实际一致（第二批上线后才成立） | 步骤 3、18 的 `config.test.ts` 和 `session-env.test.ts`（启动的 claude 进程环境里 `HTTPS_PROXY` 为空 / 为配置值）；`device-checks.test.ts`（`none` 是 `na`）。实机：stack 里不配代理的 Dispatcher 设备页显示“不走代理”，且 claude 的会话确实没走代理；配了的显示配置值。 |
| Atlas 的 dev、live 和 Orbit 升级后仍走代理 | 上线与迁移的 0a–0c、2、3、4 之后，各自设备页的代理都是 `http://127.0.0.1:7897`，并且各开一个真实回合（dev 一个、live 一个、Orbit 一个）成功；Orbit 要在线，不在线就在总结里写明“Orbit 未做实机”。live：`boot.json` 的 `proxyWaitSeconds` 与配置一致，`live-dispatcher` 日志的 `starting` 行里没有警告。 |
| Orbit 升级后自动上线、不用重新配对，子设备会话照常能跑 | 步骤 4 的重跑安装命令后，设备页在线、设备 id 不变；在 dev 里给它授权一个项目（`device_access` 现在是空的，所以要走一遍授权，这也验证新授权行带 `--vibench-home`），用它跑一个会话，会话说明里的命令行是 `~/.vibench/bin/vibench`、SSH 配置在 `~/.vibench/ssh/config`。Orbit 不在线则只有自动测试，并写明。 |
| live 的会话照常；live 会话里的命令行仍是 `~/.vibench/bin/vibench` | 步骤 3：一条 live 会话的说明里的路径；`pnpm live status` 正常；`deploy/test/live.test.ts`。 |

**`pnpm stack` 实机走查**（按 `kb/docs/acceptance-steps.md`，`up` 之前先记 `~/.vibench` 的清单；用新起的环境）：

1. **步骤 1 登录**：设备在线；`status --json` 的 `cli` 和 `vibenchHome` 都在临时目录下；设备页的代理显示和 stack 里配置的一致。
2. **步骤 4 创建 Issue**（带一个附件）、**步骤 5/6 回合进行中与结束**：首条消息里的命令行路径是 `<run>/vibench-home/bin/vibench`；Agent 用它读到 Issue；附件落在 `<run>/vibench-home/attachments`；Reporter 照常回报。`check-transcripts --agent claude` 各项 OK（含 KI-94 的新检查）。
3. **步骤 9 工作中重启 Dispatcher**：`state_dir` 在临时目录下，自动恢复，重启前后 `~/.vibench` 不变。
4. **worktree 合并（To Merge）第 1 节**：worktree 建在 `<run>/vibench-home/worktrees` 下。
5. **`down`**：归档、清理；再对比清单，必须没有变化；Orbit 子设备相关的在线时才做。

### 风险与待定

- **需用户决定：不升 `PROTOCOL_VERSION`**（上面「方案」有理由）。代价是 Orbit 不会自动升级，要人在上面重跑安装命令；如果你更想让它自动升级，就要接受“Server 一上线，dev 的 Dispatcher 掉线、live 的 Dispatcher 在 live 重新部署前掉线、Orbit 立即换二进制并中断会话”，并且 0a 必须先做完。总 plan「跨期的风险」已按「不升」写。
- **Orbit 上次在线是 2026-10-22，这一期有三处要它在线**：0a 写显式代理、步骤 4 升级、子设备的实机验收。代理拆成两批以后，它不在线只挡住第二批和这几条验收，P2、P3a 照常开始。第二批最迟在 P5 公开之前合并，否则公开的版本默认还指向作者的 Clash。
- **需用户决定：新增 `packages/home`**（根目录配置，要动 `pnpm-lock.yaml`，单独提交）。替代是 Dispatcher、CLI、Server、e2e、`deploy/live.ts` 各写一份，守卫容易不一致，不建议。
- **需用户决定：动 live 和 Orbit 的每一步**（0a 要 `ssh orbit.ts`，0c 改 `live.env`，3 是 `pnpm live deploy --yes` 会结束 live 会话，4 在 Orbit 上重跑安装命令）。我这一期只写文档和代码，不执行这些。
- **dev 的切换会重启 dev 的 Dispatcher**，进行中的 claude 被结束，之后由 Server 自动恢复（`kb/docs/server-api.md`「Dispatcher 重启之后」）；要在 Vibench 会话之外做，否则会结束执行它的会话。
- **残留的老快照**：切换前开始的 dev 会话还写着 `~/.vibench/bin/vibench`，继续用它仍可能把 live 的命令行升到 dev 版本（KI-94 的老路径）。只影响这批会话，用完即消失。
- **KI-94 只修一半**：新检查能发现 stack 里的会话手写正式路径，不能阻止 dev 会话手写。要彻底挡住得让命令行自己拒绝跨环境升级，留给 P3a 的统一 `vibench` 命令。
- **`VIBENCH_INSTALLED` 是过渡**：只给 live 的 Dispatcher 用，P3b 切换之后不再需要，P3b 的清理阶段删掉（已写进 P3b）。默认拒绝也意味着：以后任何新的开发脚本直接运行二进制而不设 `VIBENCH_HOME` 都会被拦，这是想要的行为，要在 `apps/dispatcher/AGENTS.md` 里写明。
- **Orbit 上报的代理值只含 origin**（hello 会去掉凭据和路径）。0a 之前要确认它的配置里原来就没有 `claude_proxy`（即用的是默认值，没有凭据），再写同一个值；如果它其实写过带凭据的值，就不要覆盖。
- **旧 Dispatcher 与新 Server 的混用**：靠 `home + .vibench` 兜底，Orbit 在升级前后都正确。一个自己设了 `VIBENCH_HOME` 的新 Dispatcher 连旧 Server 时路径会错，但 P1 里不存在这个组合（Server 和 dev/live 的 Dispatcher 同一个提交）。
- **没验证的假设，实现时先确认**：(1) `process-compose.yaml` 的 `environment` 里 `${HOME}` 会被展开（live 的 yaml 用 `${VIBENCH_LIVE_HOME}` 说明变量替换可用，仍要在 dev 里看一次 `hello` 的 `vibenchHome`）；(2) Bun 编译后的 `process.execPath` 是二进制本身，`realpath` 后与 `<根>/bin/vibench-dispatcher` 比较在符号链接下也成立；(3) `launchd` 不带 `--config` 启动时 `HOME` 环境变量已由 plist 提供（`service.ts` 已经写了 `HOME`），不依赖当前目录。
- **KI-25** 不因这期解决：`state_dir` 仍按 id 和 Server 地址分目录，只是路径从 `~/.vibench/dispatcher/` 变成 `<根目录>/dispatcher/`；dev 和 live 现在根目录不同，但 live 的 `state_dir` 本来就是显式配置，所以仍保留按地址分目录的规则。
