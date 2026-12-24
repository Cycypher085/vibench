---
created: 2026-12-23
tags:
  - release
  - package-size
  - deploy
---

# 安装包换成 xz 压缩：约 91 MB 降到约 32 MB

T258。状态：用户已批准（Q344），包名不变（Q342）；macOS 15 的 tar 和签名机的 python3 两点已在 GitHub 的机器上验过（Q343，2026-12-23，结果见「风险与待定」）。已实施（T263），预演全过，已合进 master。从 1.3.1 开始用（Q368）。调查在 [笔记](../notes/2026-12-22-package-size-growth.md)。

## PRD

### 背景

- Bun 从 1.4.2 升到 1.4.5 后，下载包从 62 MB 变成约 91 MB：包里两个程序各带一份完整的 Bun，Bun 自己变大了。
- 用户定了不退 Bun 版本，换压缩方式（Q339）。两份 Bun 的内容几乎一样，现在的 gzip 看不到重复；xz 把查找范围开大就能去重，实测同一个包是 31.8 MB。
- 下一个功能版不等这件事，按约 91 MB 发（Q340）。这里的改动在它之后上线。

### 目标

稳定版的下载包约 32 MB。安装、升级、回滚的命令和步骤都不变，已经装好的任何版本都能照常一步升级上来。

### 功能与交互

1. **新安装**：还是那条安装命令。提示里的大小变成约 32 MB。解包比现在多 1 到 2 秒，解的时候临时多用约 140 MB 内存。
2. **升级**：`vibench upgrade` 照常，一步到位。1.2.6 和下一个功能版这些已经发出去的版本不用先升到某个中间版本。
3. **手工下载的包**：`vibench upgrade --from <包>`、`install.sh --package <包>` 照常。自己解包用 `tar -xf`；包名还叫 `.tar.gz`，但别的系统的 `gunzip` 解不开（macOS 自带的能解，实施时发现）。
4. **回滚**：不变。回滚用的是本机留着的上一个版本目录，和下载包的格式无关。
5. **发布的人**：
   - 批准页的摘要多一行：这一版的包多大，比上一版多或少多少。这次变大就是没有人看到才漏掉的。
   - 签名打包那一步多约 3 分半。
6. **本机日常发布（`deploy_all.sh`）**：不变，本地包仍然用 gzip，不变慢。
7. **出错时**：
   - 打包的机器上没有苹果自带的 python3（没装 Xcode 或命令行工具）：打包报错，说明缺什么、怎么装。不悄悄退回 gzip。
   - 包里最大的文件超过了去重能覆盖的上限：打包报错，说明是哪个文件、多大。

### 不做的事

- 不动 Bun 的版本，不把两个程序合成一个。
- 解开后占的磁盘不变（约 203 MB）。
- 不改包的名字、清单的字段、下载地址。
- 设备包（#175）怎么压缩由那边的方案定。这里把压缩写成它能直接调用的函数。
- GitHub 出故障时的应急通道（`pnpm release stable`）发的是 live 正在运行的那份本地包，仍是 gzip 的大包。应急时不为大小重新打包。

### 验收标准

- 用稳定版的方式打出的包不超过 35 MB，解开后和 gzip 打出的逐个文件相同。
- macOS 15 和 macOS 26 上：从官网装 1.2.6，升级到新包，回滚，再升级，卸载，全新安装，全部通过。
- 同样的文件打两次，包一个字节不差。
- 本地包（`deploy_all.sh` 用的）仍是 gzip，耗时和现在一样。
- 批准摘要里有包大小和比上一版的差。

## Tech Design

### 方案

只改「怎么压」，不改「怎么读」。读包的三处（`install.sh`、`vibench upgrade`、`pnpm release verify`）用的都是 `tar -xzf`，macOS 的 tar 读的时候自己认格式，不看 `-z`，所以已经发出去的版本不用改就能解新包。

**D1 格式：xz（LZMA2），预设 6，查找范围按包里最大的文件定。**

- 要去重，查找范围必须大于排在前面的那个程序（`bin/vibench`，现在约 105 MB）。范围取不小于「最大的文件 + 16 MiB」的最小的 2 的幂（按 MiB 算）；现在是 128 MiB。超过 512 MiB 报错。
- 两个程序在包里要挨着。现在按路径排序，`bin/vibench`、`bin/vibench-dispatcher` 正好相邻，加一条测试守住。
- 解包要的内存等于查找范围。128 MiB 时实测 138 MB。
- 否决：xz -9（范围只有 64 MiB，不去重，56.8 MB）；zstd（系统 tar 不认）；预设 1 或 3（同样的查找范围下包是 35 到 36 MB，大 4 MB 左右）。

**D2 用苹果自带的 `/usr/bin/python3` 压，不装别的工具。**

- 它的 `lzma` 模块链接的是系统的 liblzma，能设查找范围。本机实测，输出和 Homebrew 的 `xz` 命令逐字节相同。
- 签名任务「不装依赖、不运行别人的代码」的规则不破：python3 和 codesign、tar 一样是系统自带的。压缩留在签名任务里，签完名的内容不拿到会运行别人代码的任务里重新打包（release-steps-split 的意见）。
- 写绝对路径 `/usr/bin/python3`，带 `-I`，不走 PATH。
- 否决：Homebrew 的 `xz`（第三方程序进了拿证书的任务）；npm 的 lzma 库（同上，而且打包阶段现在没有任何依赖）；系统 tar 自己写 xz（只能选级别，设不了查找范围，实测不认 `xz:dict`）。

**D3 包名不变，仍是 `vibench-<版本>-darwin-arm64.tar.gz`（用户已定，Q342）。**

- 已发出去的版本只接受这个名字（`apps/cli/src/admin/download.ts`、`parseRelease`），名字不变它们才能直接升级。
- 代价：扩展名和内容不符。文档里写明「用 `tar -xf` 解」。
- 否决：改名 `.tar.xz`。老版本只认旧名字，要先发一个过渡版本，老用户升两次，小包晚一个版本才到。

**D4 按渠道选：`local` 用 gzip，`nightly` 和 `stable` 用 xz；`--compression gzip|xz` 可以指定。**

- 本地包不经下载，每天要打几次，gzip 5 秒，xz 要 1 分钟以上和 1.4 GB 内存。
- 预演（workflow 里不签名的那条路）是 `--channel local`，要显式加 `--compression xz`，不然预演验不到新格式。
- 指定了 xz 而机器上没有 `/usr/bin/python3` 或它没有 `lzma`：报错，不退回 gzip。

**D5 批准摘要加一行包大小。**

- 「安装包 31.8 MB，比 1.3.0 少 59.2 MB」。上一版的大小从它的 `release.json` 取，记进 `candidate.json` 的 `previous`。只显示，不拦发布。

### 数据变动

- 包文件的字节：gzip 流换成 xz 流。里面的 tar 一个字节不变（ustar、固定顺序、时间取提交时间）。
- `release.json`、`build.json` 的字段都不变。`release.json` 的 `sha256`、`size` 是新文件的值。
- `candidate.json` 的 `previous` 多一个 `size`（字节）。旧的候选目录没有这个字段时，摘要那一行不显示差额。

### 接口变动

- `pnpm release build` 和 `node deploy/release/cli.ts package` 加 `--compression gzip|xz`，不给时按渠道（D4）。
- `PackageOptions` 加 `compression?: 'gzip' | 'xz'`，`BuildResult` 加 `compression`。
- 新文件 `deploy/release/xz.py`：`/usr/bin/python3 -I xz.py <tar 文件> <输出文件> <查找范围 MiB>`，只做压缩，出错非零退出。
- 新函数（`deploy/release/package.ts`）：`dictionaryMiB(sizes: number[]): number`，按 D1 的规则算；`compress(tar, archive, compression, sizes)`，设备包的打包可以直接用。
- `.github/workflows/release.yml`：预演的打包命令加 `--compression xz`；`sign` 的 `timeout-minutes` 从 15 改到 20。

### 风险与待定

1. **macOS 15 自带的 tar 能解：已证实。** GitHub 的 macos-15-intel（macOS 15.8.3，bsdtar 3.5.3、liblzma 5.4.3，和 macOS 26 的是同一版）用 `/usr/bin/tar -xzf` 解了查找范围 64、128、256 MiB 的三个样本，323 个文件和原包逐个相同。128 MiB 的用 3.1 秒、137 MB 内存。样本是公开的 1.2.6 包重新压的（61.7 MB → 22.6 MB）。Apple Silicon 的 macOS 15 没有单独验，系统是同一版，实施后预演的 `accept` 会走到。
2. **签名用的 macos-26-intel 能压：已证实。** 那台机器（macOS 26.7.3，4 核，14 GB）的 `/usr/bin/python3` 是 3.9.6，有 `lzma`，链接系统的 `/usr/lib/liblzma.5.dylib`。把 1.2.6 的包（tar 156 MB）按 128 MiB 压一遍用 129 秒、1.38 GB 内存。现在的包大三分之一，估计约 3 分钟。
3. **「同样的文件同样的字节」只在同一版 liblzma 内成立。** 系统升级换了 liblzma，同一棵文件树可能压出不同的字节。现在的 gzip 对 Node 的 zlib 也是这样。这次验证里，GitHub 的 Intel 机器（macOS 26.7.3）和开发主机（Apple Silicon，macOS 26.7.1）压同一个 tar，三种查找范围的结果都逐字节相同。提升和续做用的都是已经打好的那个文件，不重新压，所以不受影响。
4. **以后 Bun 再变大**（1.5.0 的程序会超过 128 MiB）：查找范围自动升到 256 MiB，解包内存约 260 MB。摘要里的包大小那一行会显示出来。
5. **和别的工作的先后**：
   - 不能在下一个功能版的标签推出去之前合进 master，否则它会带着新格式发出去（Q340）。
   - T248 已合入，`candidate.ts` 的 `previousFacts()` 已经在 master，上一版的大小接在它旁边。
   - `release.yml` 和 `deploy/release/ci/` 现在 T189 也在改，动之前和它对一下。
   - 设备包（`kb/plans/2026-12-22-device-pack.md`）也会改 `package.ts`。谁后做谁合并；Linux 的设备包两个程序同样各带一份 Bun，用同一个函数预计也能减半，由那边定。
   - 打包 SQLite（#169）让 `bin/vibench` 多约 1.7 MB，在 128 MiB 的余量之内。
6. **有人双击 Finder 解这个包**：没验证「归档实用工具」认不认。这不是支持的安装方式，文档只写 `tar -xf`。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- **打包**：`deploy/release/package.ts` 的 `pack()` 用 `/usr/bin/tar` 写出 ustar，再用 Node 的 `createGzip()` 压成包；`packageRelease()` 之后算 `sha256`、`size` 写进 `release.json`。文件顺序是 `['build.json', ...Object.keys(files)]`，`files` 来自 `hashFiles()`，按路径字节序。
- **入口**：`deploy/release/cli.ts` 的 `build`、`package` 两个命令；`build.ts` 把编译、打包、验包串起来。
- **读包**：`deploy/release/install.sh`（`tar -xzf`）、`apps/cli/src/admin/package.ts` 的 `openPackage()`（`/usr/bin/tar -xzf`）、`deploy/release/verify.ts` 的 `unpackRelease()`（`tar -xzf`）。三处都先核对 `sha256` 和 `size`，再解包，再按 `build.json` 逐个文件核对。
- **包名**：`deploy/release/manifest.ts` 的 `archiveName()`、`releaseFileFor()`；`apps/cli/src/admin/download.ts` 和 `parseRelease()` 的检查；`install.sh`；`deploy/release/ci/accept.sh`；`release.yml`。按 D3 都不动。
- **workflow**：`compile`（macos-26）预演时用 `--channel local` 打不签名的包；`sign`（macos-26-intel，15 分钟）运行 `node deploy/release/cli.ts package … --channel stable`；`accept`（macos-15、macos-26）用 `accept.sh` 走「官网装上一版 → 升级 → 回滚 → 再升级 → 卸载 → 全新安装」。
- **摘要**：`deploy/release/ci/report.ts` 的 `facts()`、`digests()` 读候选目录；上一版的事实在 `candidate.json` 的 `previous`（`deploy/release/candidate.ts`）。
- **应急通道**：`deploy/release/stable.ts` 把 live 正在运行的本地包原样提升，按 `sha256` 核对，不重新打包。
- **读上一版的包**：`deploy/release/published.ts` 的 `priorBuild()` 把上一个稳定版的包下载到内存，用 `tar -xzOf - build.json` 从标准输入读。换格式后的下一次发布，它读到的就是 xz 的包；本机试过系统 tar 从标准输入也能认。

### 逻辑变动

- `deploy/release/xz.py`（新）：按 1 MiB 一块读 tar，`lzma.LZMACompressor(format=FORMAT_XZ, check=CHECK_CRC64, filters=[{id: FILTER_LZMA2, preset: 6, dict_size: …}])`，写出文件。参照 `tmp/2026-12-22-bundle-size-check/xz-pack.py`（实测用的那份）。
- `deploy/release/package.ts`：
  - `dictionaryMiB(sizes)`：纯函数，D1 的规则。
  - `compress(tar, archive, compression, sizes)`：gzip 走原来的 `createGzip()`；xz 先查 `/usr/bin/python3 -I -c 'import lzma'`，不行就抛出带原因的错误，再调 `xz.py`。
  - `pack()` 最后一行改成调 `compress()`；`packageRelease()` 按 `options.compression ?? (channel === 'local' ? 'gzip' : 'xz')` 传入，结果里带上。
  - 文件开头的注释：从「Node's built-ins, codesign and tar」改成加上 `/usr/bin/python3`。
- `deploy/release/cli.ts`：`parse` 加 `compression`，`build`、`package` 的 `usage` 和传参；值不是 `gzip`、`xz` 时拒绝。
- `deploy/release/build.ts`：把 `compression` 传给 `packageRelease()`。
- `deploy/release/candidate.ts`、`deploy/release/ci/report.ts`：`previous` 记 `size`，取自上一版的 `release.json`（`published.ts` 的 `priorRelease()`，`priorBuild()` 里已经读过一次，不要为它多联一次网）；`stable-steps.ts` 的 `verifyTagged()` 和 `stable.ts` 两个调用处都带上。`facts()` 加一行，没有上一版或没有 `size` 时只写这一版的大小。
- `.github/workflows/release.yml`：`compile` 预演的打包加 `--compression xz`；`sign` 的注释加 python3，`timeout-minutes: 20`。单独一个提交，说明里写原因。
- `kb/docs/deployment.md`：「构建发布包」的大小（现在写的是 Bun 1.4.2 时的 61 MB / 151 MB）、可复现那一句（gzip 头 → xz，liblzma 的说明）、`--compression`、手工解包用 `tar -xf`；「自动发布」表格 `sign` 一行；「在本机整条发布」加一句应急通道的包是 gzip。
- 不改：`apps/cli/src`、`install.sh`、`verify.ts`、`manifest.ts`、`accept.sh`。

### 实施步骤

- [x] 1. 在试跑仓库的独立分支上用一次性 workflow 验风险 1、2（2026-12-23，三个任务全过，分支已删）。日志在 `tmp/2026-12-22-bundle-size-check/probe-run.log`。
- [x] 2. `dictionaryMiB()` 和它的测试（先红后绿）。
- [x] 3. `xz.py`、`compress()`、`pack()` 接上，`--compression` 和按渠道的默认值，测试。
- [x] 4. 读包那三处的测试：xz 内容、`.tar.gz` 名字的包能被 `install.sh`、`openPackage()`、`verifyRelease()` 接受。
- [x] 5. `release.yml` 的两处和 `release-workflow.test.ts`。
- [x] 6. 本机实打一个包（见「测试与验证」），更新 `kb/docs/deployment.md`。结果见「实施结果」。
- [x] 7. `previous.size` 和摘要那一行（T264，已在 master）。
- [x] 8. 预演：在实施分支上做，经用户同意（Q359）推试跑仓库，macos-15、macos-26 的 `accept` 全过（2026-12-23，分支已删）。日志在 `tmp/2026-12-23-xz-package/logs/`。
- [x] 9. 合进 master（2026-12-23）。用户定了 1.3.1 直接用 xz（Q368）。

### 测试与验证

按代码的形状选：

| 测什么 | 怎么测 | 放哪里 |
|---|---|---|
| 查找范围的规则对任何文件大小都成立：结果是 2 的幂、不小于最大文件加 16 MiB、再小一档就不满足，超过 512 抛错 | property test，固定种子，加 3 个例子（最大文件 100 MiB → 128，120 MiB → 256，500 MiB → 抛错） | `deploy/test/release.test.ts` |
| gzip 和 xz 两种打法打同一棵文件树，解开后逐个文件相同、`contentId` 相同 | 对照测试 | 同上 |
| xz 包同样的输入打两次字节相同；开头 6 个字节是 xz 的标记 | 例子 | 同上 |
| 去重真的发生：两个内容相同、各 2 MiB 的随机文件，包不超过单个文件的 1.2 倍 | 例子。这条要见过它失败：直接调 `xz.py` 把查找范围给成 1 MiB 时包是两倍大 | 同上 |
| `bin/vibench` 和 `bin/vibench-dispatcher` 在包里相邻 | 例子，读 tar 的文件顺序 | 同上 |
| 渠道默认值和 `--compression`；没有 python3 时报错不退回（给 `compress()` 传一个不存在的解释器路径） | 例子 | 同上，`release-stages.test.ts` |
| 已发出去的命令行能装 xz 内容、`.tar.gz` 名字的包 | `fake-package.ts` 加一个用 `/usr/bin/tar -cJf` 打包的选项，`openPackage()` 照常通过 | `apps/cli/test/admin/package.test.ts` |
| `install.sh` 同上 | 同样的假包 | `deploy/test/install.test.ts` |
| 读上一版的包：xz 内容的包从标准输入读得出 `build.json` | 例子，照 `priorBuild()` 的读法 | `deploy/test/release.test.ts` |
| workflow：预演带 `--compression xz`，`sign` 仍然不装依赖 | 例子 | `deploy/test/release-workflow.test.ts` |
| 摘要的一行：有上一版、没有上一版、旧候选目录没有 `size` | 例子 | `deploy/test/release-ci.test.ts` |

收尾：改了 `deploy/`，在本机单独跑 `pnpm test:deploy`；`apps/cli` 跑改到的测试文件；`pnpm test:remote unit --changed`；`pnpm typecheck`。

实机验证：

1. 本机 `pnpm release build --ref HEAD --compression xz`（不签名的本地包）：包不超过 35 MB，`pnpm release verify` 通过，记下压缩用时和内存。
2. 用这个包在 `pnpm stack` 之外的临时 `VIBENCH_HOME` 里跑 `install.sh --package … --no-setup`，核对 `contentId`。不碰 `~/.vibench`。
3. 预演（步骤 8）：`accept` 在 macos-15 和 macos-26 上全过。试跑仓库里留着 1.2.6 的 Release，所以升级那一段用的就是 1.2.6 的旧命令行解新包。做法见 `tmp/2026-12-22-release-workflow/` 的 `trial-tree.ts`、`push-trial.sh`（里面的 base 和允许改动的路径要按这次改）。推送前先经用户同意。
4. 这次不涉及 Server 的会话逻辑、Dispatcher 和协议，不用按 `kb/docs/verification-steps.md` 对真实的 claude 走查。
5. 第一次用它发真实版本时，批准前看摘要里的包大小那一行，和 `sign` 的用时。

### 实施结果（2026-12-23，T263）

开发主机上实打的包（提交 `c90a98e0b`，1.2.10，不签名）：

| 验收 | 结果 |
|---|---|
| 不超过 35 MB | 32,446,800 字节。同样的文件用 gzip 是 92,913,158 字节 |
| 解开后和 gzip 的相同 | 350 个文件逐个相同，`contentId` 相同。`build.json` 只差构建时间 |
| 同样的文件打两次字节相同 | 把包解成 tar 再压一次，SHA-256 相同 |
| 本地包仍是 gzip，不变慢 | 打包 4.5 秒，master 的代码 4.6 秒 |
| 能装 | `pnpm release verify` 通过。`install.sh --package … --no-setup` 装进临时目录，`contentId` 一致 |
| 压缩的代价 | 机器较闲时 76 秒，负载 14 时连打 tar 共 142 秒，内存 1.42 GB |

预演（步骤 8，试跑仓库，`1.2.999`，不签名）：

| 检查 | 结果 |
|---|---|
| 编译并打包（macos-26） | 32,275,488 字节 |
| `pnpm release verify`（macos-26） | 通过 |
| `accept`（macOS 15.8.3、macOS 26） | 都全过：官网装 1.2.6 → 升级 → 回滚 → 再升级 → 卸载 → 全新安装，分别用 39 秒、51 秒 |
| 在签名用的 macos-26-intel 上压同一份 tar | 213 秒，内存 1.43 GB，和编译机器上打的逐字节相同 |
| `pnpm test:deploy`（macos-26） | 通过 |

`sign` 任务本身没有跑：预演不签名。它的真实用时要到第一次发布才看得到。

实现细节和上文不同的地方：

- `dictionaryMiB()` 多一个可选参数 `paths`，超过上限时错误里才写得出是哪个文件。`compress()` 多一个可选参数 `python`，只给测试用。
- 读上一版的包，测试没有另抄一份读法，而是用两个 xz 包真实跑一遍 `pnpm release step verify`，放在 `stable-steps.test.ts`。
- `install.sh` 的测试用真实打包代码打出的 xz 包，不用假包。
