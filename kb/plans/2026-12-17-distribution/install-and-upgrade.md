---
created: 2026-12-17
tags:
  - install
  - upgrade
  - cli
  - signing
---

# 一期：安装脚本和 `vibench upgrade` 不用再指定包

> 属于[分发总 plan](index.md)。现有的安装、升级、回滚见 `kb/docs/deployment.md`「安装版」，本期只接上「从哪下载」，事务本身不改。排在 [onboarding 一期](../2026-12-17-onboarding/app-identity.md)的打包部分之后，见总 plan「和 `Vibench.app` 的先后」。

## PRD

### 背景

安装脚本和升级命令都已经做好并天天在用，只缺默认的下载地址：不给 `--package` 就报「还没有默认的下载地址」，`vibench upgrade` 不给 `--from` 就不能用。

### 目标

`curl -fsSL https://vibench.dev/install.sh | sh` 装上最新稳定版并进入设置；`vibench upgrade` 升到最新稳定版。

### 功能与交互

**安装**

1. 先检查这台 Mac 能不能装（Apple Silicon、系统版本），不能就说明，什么都不下载。
2. 说「正在下载 Vibench 1.0.0（61 MB）」，显示进度。
3. 校验完整性和签名者，装到 `~/.vibench`，把命令加进 PATH。
4. **直接进入 `vibench setup`**，不用另开终端。没有终端可交互时（例如脚本里运行），改成打印下一步的命令。

| 情况 | 怎么办 |
|---|---|
| 下载失败 | 说明是哪个地址，提示可以设 `HTTPS_PROXY`，或手工下载后用 `--package` 指定 |
| 校验不过 | 说明哪一项不符，删掉下载的文件。已装的东西不动 |
| 装到一半中断 | 重新运行同一条命令即可，不留半成品 |
| 已经装了同一个版本 | 再装一次，不碰数据 |
| 已经装了别的版本、有数据 | 不替用户升级，告诉他运行 `vibench upgrade` |

**升级**

- `vibench upgrade`：查最新稳定版。已经是最新就说「已经是最新的 1.0.0」，正常退出。
- 有新版：列出版本和变更说明，下载、校验、预演，然后确认。确认时写明现在有几条会话在工作、几条在等你。
- `vibench upgrade --check` 只查，不下载。
- 现有的 `--from <包>` 照旧，作者的日常发布用它。
- 失败自动退回、`--recover`、`rollback` 都和现在一样。回滚后接口版本变了时，多说一句「手机要等 Mac 再升级后才能用，Mac 上的浏览器不受影响」。

### 不做的事

- 不做断点续传、镜像、增量包。
- 不做 `Vibench.app` 本身，也不决定服务用哪个身份启动，那是 onboarding 一期的。
- 不做安装某个旧版本的开关。要装旧版，从 GitHub 下载后用 `--package`。

### 验收标准

- [ ] 一行命令从零装到 `vibench setup` 的第一个问题。
- [ ] 包被改过一个字节、或换成别的团队签名的包，安装和升级都拒绝，已装的版本照常运行。
- [ ] 有数据的主机重跑安装命令，不会换版本。
- [ ] `vibench upgrade` 不带参数能升级；已是最新时不停服务。
- [ ] 升级确认里的会话数和页面上一致。
- [ ] 新装完成后，后台服务由 `~/.vibench/Vibench.app` 启动；升级后它仍然有原来的授权。
- [ ] 装好的目录里有 Vibench 的许可证、全部第三方声明和对应源码的链接。

## Tech Design

### 方案

| # | 决定 | 理由 / 否决的备选 |
|---|---|---|
| I1 | 指针是 `https://app.vibench.dev/release.json`，下载地址由仓库名、版本和 `archive` 拼出：`https://github.com/reorx/vibench/releases/download/v<version>/<archive>` | 指针里不写任意网址，站点被改也不能把人引到别处下载 |
| I2 | 先取指针，再按版本号取包，SHA-256 以指针为准 | 用 `latest` 取两个文件，中间正好发布时会对不上 |
| I3 | 安装脚本在运行包里的任何程序之前，用 `codesign --verify --strict -R=…` 核对两个程序和 `app/Vibench.app` 的团队和标识 | 2026-12-17 在开发主机上试过：团队对时通过，写错团队时以 3 退出 |
| I4 | `--package` 指定本地包时也核对团队；`VIBENCH_ALLOW_SIGNER_CHANGE=1` 放行并警告 | 和 `upgrade` 现有的放行变量同名同义；开发者装未签名的本地包要用 |
| I5 | CLI 下载用系统的 `/usr/bin/curl` | 和安装脚本同一套代理行为，自带进度条 |
| I6 | 升级不看 semver 大小，指针的版本和现在装的不同就算有新版；但库比包新时照旧拒绝 | 作者撤回一个坏版本时，指针会变小 |
| I7 | 安装脚本只把包解到位，`Vibench.app` 由紧接着的 `vibench setup` 装到 `~/.vibench/` | 沿用 onboarding 一期的设计：装 App 的代码只有一份，在 CLI 里 |
| I8 | 网络地址只收 HTTPS，本机回环除外 | 审计的「下载」项。回环给测试用 |
| I9 | 包里带 `LICENSE`、`THIRD_PARTY_NOTICES.md` 和指向构建提交的源码链接，两个二进制各有 `licenses` 命令 | 审计的「下载」项。子设备只下载单个二进制，看不到包里的文件 |

### 数据变动

- **`release.json` 加可选字段**，`schema` 仍是 1（现有的 `parseRelease` 不拒绝多出来的键）：

  | 字段 | 含义 |
  |---|---|
  | `apiVersion`、`tunnelVersion` | 从包的 `build.json` 抄来，不解包就能说会不会影响手机 |
  | `notes` | 变更说明，中文纯文本，几行 |
  | `minUpgradeFrom` | 能直接升上来的最低版本。没写就都可以。0.32.3 那种过渡版以后用它表达，旧版能自己说清楚要先升到哪个版本 |
  | `promotedFrom` | 来源包的版本号 |

- **`config.toml`** 的 `update.manifest_url`（键由三期加，本期只读取），默认 I1 的地址。给测试和以后的自建用，不写进普通帮助。

### 接口变动

- `install.sh [--package …] [--release …] [--no-setup]`。`--package` 变成可选。
- `vibench upgrade [--from <包>] [--check] [--yes] [--force]`。`--check --json` 输出 `{current, latest, available, affectsPhone}`。
- 会话里的显式升级（`--yes --allow-stopping-all-sessions`）允许不带 `--from`，其余限制不变。
- owner socket 的 `server_status` 加 `sessions: {working, waiting}`，给确认文字用。旧 Server 没有这个字段时，沿用现在不带数字的说法。

### 风险与待定

- **能装的最低 macOS 版本没有验证过**。实施时按 Bun 1.4 的要求写进安装脚本，并和 onboarding 对 26.1、26.2 的结论对一遍。
- `curl | sh` 时脚本的标准输入是脚本自己，进入 `setup` 要改接 `/dev/tty`。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `deploy/release/install.sh`：已有取 `release.json`、SHA-256、`contentId` 核对、原子换 `current`、写 PATH。没给 `--package` 时以 2 退出；不核对签名；结尾打印「新开一个终端，运行 `vibench setup`」。
- `apps/cli/src/admin/upgrade.ts`：`upgrade` → `preflight`（签名、版本、迁移预演）→ 确认 → 停、快照、切换、启动。`locatePackage` 只认本地路径。
- `apps/cli/src/admin/signature.ts`：升级时比的是「和现在装的同一个团队」。
- `apps/cli/src/admin/commands.ts` 的 `sessionUpgradeSource` 要求参数恰好 5 个。

### 逻辑变动

- **`install.sh`**：
  - `main` 函数包住全部内容，最后一行才调用：管道下载到一半断了不会执行半个脚本。
  - 没给 `--package` 时取指针，下载到 `$work`，文件名用指针的 `archive`。
  - 下载包时去掉 `-s`，显示进度。
  - 解包后、复制之前核对签名团队和三个标识（`dev.vibench.cli`、`dev.vibench.dispatcher`、`dev.vibench.host`）。
  - 有数据而版本不同时，提示改成 `vibench upgrade`。
  - 结尾：`/dev/tty` 打得开且没给 `--no-setup`，就 `exec "$root/bin/vibench" setup </dev/tty`。`exec` 之前先清掉临时目录，退出的 trap 不会再跑。
- **新文件 `apps/cli/src/admin/download.ts`**：取指针（大小上限 64 KB、15 秒超时）、算下载地址、下到 `run/download-<pid>/`，返回 `PackageSource`。成功或失败都删。开头先清掉上次残留的。
- **`upgrade.ts`**：没给 `from` 时先查指针，同版本直接返回；检查 `minUpgradeFrom`；其余走原来的路。磁盘空间检查算上包本身。确认文字加会话数。
- **`release.json` 里的 `notes` 打印前去掉控制字符**，它来自网络。

### 实施步骤

- [ ] 1. `manifest.ts`、`package.ts` 的可选字段，两边一致的现有对照测试一起扩
- [ ] 2. `install.sh`（测试先行）
- [ ] 3. `download.ts` 和 `upgrade` 的默认来源、`--check`
- [ ] 4. `server_status` 的会话数和确认文字
- [ ] 5. 第三方声明：托管网页已有的清单生成扩到安装包，按两个二进制和本机网页实际打进去的依赖生成
- [ ] 6. 文档

开工前先核对总 plan 的交接清单。

### 测试与验证

- **`deploy/test/install.test.ts`**：本机 HTTP 服务器充当 app 站和 GitHub，走默认地址；包被截断、SHA-256 不符、团队不符（假 `codesign`）、指针不是 JSON、包下载 404，每种都断言根目录没变；脚本被截断在任意一行时什么都不做（逐行截断，规则类的 property test）；没有 tty 时打印下一步。
- **`apps/cli/test/admin/`**：默认来源、已是最新时不碰服务、`minUpgradeFrom`、下载中断后没有残留、会话里不带 `--from` 的显式升级、旧 Server 没有 `sessions` 字段。
- **第三方声明**：解开包，和构建的依赖图、字体逐项对照，少一个就失败。
- **App**：包里少了 App、App 的团队或标识不对，安装和升级都拒绝；从带 App 的版本升级后，`~/.vibench/Vibench.app` 是新包里的那份。
- **核对清单**：R2、R3、R8、R11、R12。
- **真机**：在 node 的长期验收账号里做（[四期](publish.md)「验收机」，账号在本期建）。用 `update.manifest_url` 指向那台机器上的临时服务器，装一个带 App 的包，升到下一个包，再用 `--test-break` 的坏包验证自动退回。不动 node 原来账号里的子设备。
- 收尾：`pnpm test:deploy`、`pnpm test --changed`、`pnpm typecheck`。
