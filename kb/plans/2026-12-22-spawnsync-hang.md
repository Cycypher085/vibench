---
created: 2026-12-22
tags:
  - testing
  - bun
  - relay
  - reliability
---

# Server 启动时读硬件标识的那次同步起进程会让整个进程空转：先把它换掉

对应 Issue #157、`kb/known-issues.md` 的 KI-156（2026-12-22 那条「同类」）。排查用的脚本、采样翻译和 Bun 源码片段在 `tmp/2026-12-22-tunnel-artifact-hang/`。

## PRD

### 背景

Server 的单测整包运行时，偶尔有一个 bun worker 占满一个核空转，单条 10 秒的超时不起作用，一直到整组撞 8 分钟时限。已知至少 5 次：`tunnel-artifact.test.ts` 3 次（12-22，本机 2 次、测试机 1 次，当天 4 次整包里的 3 次），`tunnel-ingress.test.ts` 1 次（12-21），`hosted-login.test.ts` 1 次（12-22 11:09 测试机）。这几个文件单独跑都全过。

排查结论，按把握从高到低：

1. **空转的位置在 Bun 的 `Bun.spawnSync` 里，不在隧道代码和测试代码里。**（已证实）两次挂住的采样是同一条栈。用同一个构建的带符号版 Bun 1.4.2（UUID 一致）翻译后：`BunObject_callback_spawnSync → spawn_maybe_sync`，在 `js_bun_spawn_bindings.rs:1885–1968` 的等待循环里打转。`relay/http-tunnel.ts` 不在栈上。
2. **是 Server 启动中转连接时读硬件标识的那一次调用。**（已证实）给 `tunnel-artifact.test.ts` 加调用记录后，整个文件只有 6 次同步起进程，全部是 `/usr/sbin/ioreg`（`timeout: 500`），来自 `relay/machine.ts:8 ← host.ts:83 machine ← host.ts:379 reconnect`，每起一个「已加入中转」的测试 Server 一次。挂住的那次前 5 条用例已通过，停在第 6 条的开头，正是第 6 次调用。三个出过事的文件都用这种 Server。
3. **为什么超时救不了。**（读源码得出，和采样吻合）采样里循环每一轮都在关输出管道，同时还在问测试的超时，说明 `ioreg` 自己的 500 毫秒超时已经触发过。Bun 在这之后不再给等待设期限，测试的 10 秒超时只在「等待到期」这个分支里才处理，所以永远走不到。
4. **为什么是空转而不是干等。**（读源码得出，和采样吻合）主线程没有进过 `kevent64`。`us_loop_run_bun_tick` 开头有一句「没有登记任何监听就直接返回」，而循环的退出条件是「子进程已结束」。两者同时成立：没有任何东西会来通知子进程结束，循环又不肯退出。
5. **是什么让「子进程结束」的通知丢掉。**（没查清）Bun 自己的注释提到 macOS 在高负载下有一个极少见的竞争：系统说进程已结束，但马上去取结束状态取不到。我怀疑是这条路径上的监听计数出了错，没有证实。单进程小实验没有复现：超时触发、超时和退出撞在一起、在 `bun test` 里，各几十到三百次都正常返回。出事时本机负载都在 15 以上。
6. **`tunnel-artifact.test.ts` 为什么占了 5 次里的 3 次。**（没查清）它和别的同类文件走的是同一次调用，没有发现它特殊的地方。

第 5、6 条后来查清了（T25）：一次垃圾回收落在同步调用期间、回收了登记过轮询的对象，监听计数就少一截；Bun 1.4.3 起已修。见 [笔记](../notes/2026-12-22-bun-spawnsync-hang.md)。

对产品的影响：

- 隧道下载本身不受影响，login-page-dev 担心的那条路径不在栈上。
- live 的 Server 每次启动会走同一次调用（读到之后缓存，读不到下次重连再读）。撞上的话 Server 主线程卡死、占满一个核，launchd 不会重启它，要人来处理。每次调用撞上的概率很低，而且要机器很忙，目前没有在 live 见过。
- 同样的写法在长期运行的 Dispatcher 里有 7 处（`orphans.ts`、`permissions/probe.ts`、`service.ts`、`commands/access.ts`、`agents/process-group.ts`），命令行里约 17 处，`packages/home` 里 1 处（Dispatcher 和命令行启动时查账号主目录）。Dispatcher 撞上的后果是这台机器上所有会话停住。命令行撞上是一条命令不返回，用户能自己中断。这些调用会不会同样出事，取决于第 5 条没查清的那个触发条件。

### 目标

Server 的整包测试不再因为这次调用空转，live 的 Server 启动时也不再有这个风险。剩下的同类调用先查清再定。

### 功能与交互

没有用户看得到的变化。必须保持不变的行为：

- 主机加入中转、后台连接和重连时仍然带同一个硬件指纹（同机重入靠它，见 `kb/docs/deployment.md`「主机加入中转」）。
- 读不到硬件标识时照旧不带指纹继续，不影响 Server 启动和加入。

### 不做的事

- 不改 `relay/http-tunnel.ts` 和 `tunnel-artifact.test.ts` 的用例：它们没有问题。
- 不给测试加重试、放宽时限或跳过。
- 这一份不动 Dispatcher 和命令行里的同类调用，见「风险与待定」第 1 条。
- 不升级 Bun。

### 验收标准

1. Server 的产品代码（`src/cli/` 之外）里没有同步起进程。
2. 测试里起「已加入中转」的 Server 不再起任何子进程。
3. 主机加入和连接时带的指纹和改之前一样；读不到硬件标识时不带指纹，照常启动和加入。
4. Server 整包连跑 3 次，每次都跑完，没有空转的 worker。
5. #157 关闭，KI-156 里 2026-12-22 那条按结果改写。

## Tech Design

### 方案

把读硬件标识从同步起进程改成异步，只在本来就是异步的入口读一次，结果按 HostRelay 缓存；`reconnect()` 保持同步，只用已经读到的值。测试默认换成固定的假标识，不起进程。

- **为什么改成异步，不是换一种同步读法**：出事的是 Bun 为 `spawnSync` 单独开的那个事件循环，里面只有这个子进程的监听。异步起进程走主事件循环，那里一直有别的监听，不会走到「没有监听就直接返回」这一步；再加一个 JS 侧的定时器兜底，最坏的结果是这次读不到，Server 照常运行。否决的备选：用 FFI 调 `gethostuuid`（编译成单个二进制后的行为没验证过，风险比收益大）；保留同步调用、只在测试里换掉（测试不挂了，live 的风险还在）。
- **为什么测试默认不起进程**：几百个测试 Server 每个起一次 `ioreg`，每次十几毫秒，本来也没有测试需要真的硬件标识。需要真读一次的只有 `machine.ts` 自己的测试。
- **读的时机**：`start()` 里连接之前、处理 `join` 命令时兑换邀请之前，各 `await` 一次；已经读到就不再读，读不到下次异步入口再试。加入时指纹必须已经读过（读到或确认读不到），不能因为还没读完而少带。

### 数据变动

无。

### 接口变动

只在 `apps/server` 内部：

- `relay/machine.ts` 的 `hardware.read` 从 `(): string | undefined` 改成 `(): Promise<string | undefined>`。
- `relay/host.ts` 的 `HostOptions.readUuid` 跟着改成返回 Promise。
- 不涉及 Web 与 Server 的接口，`API_VERSION` 不变；不涉及协议。

### 风险与待定

1. **Dispatcher 和命令行里的同类调用怎么办，要你定。** 触发条件没查清之前有三种做法：
   - A（建议）：这一份只修 Server，另开一个排查任务，限定时间做出最小复现（需要让机器忙起来，会短时间占满几个核，跑之前先告诉你），查清触发条件后再定 Dispatcher 那 7 处改不改、怎么改，同时把复现交给 Bun 上游。
   - B：不等查清，直接把 Dispatcher 里 7 处同步起进程都改成异步。改动面大（进程登记、权限探测、孤儿清理都在里面），而且可能改了本来没事的地方。
   - C：只修 Server，其余登记在 KI-156 里先不管。
2. **向 Bun 上游报告**是对外发布，需要你同意。报告内容只有 Bun 自己的栈和源码行号，不含项目信息。可以等有了最小复现再报。
3. **验证要连跑 Server 整包 3 次**（每次约 2.5 分钟，一次一组，不并行）。按 `kb/docs/testing.md`「修偶发失败」，这属于「按机制修了却复现不出来」，可以连跑，不超过 5 次。改之前当天 4 次整包里挂 3 次，改之后 3 次都过，说明没修好却碰巧全过的可能约 1.6%。
4. **异步起进程在这版 Bun 上会不会也丢结束通知**：没有证据说会，但没查清触发条件就不能排除。所以必须有 JS 侧的定时器兜底，到时就按读不到处理，不能只靠子进程的结束事件。
5. **`apps/server/src/relay/host.ts` 现在有别的 Worker 没提交的改动**（工作区里同时改着登录相关的几个文件）。实现的人动它之前先和那位 Worker 对一下，提交时只带自己的行。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `apps/server/src/relay/machine.ts`：`hardware.read()` 用 `spawnSync('/usr/sbin/ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], { encoding: 'utf8', timeout: 500 })` 读 `IOPlatformUUID`；`fingerprint(url, uuid)` 按中转主机名算指纹；`machineHeaders(machine)` 生成请求头。
- `apps/server/src/relay/host.ts`：`machine(url)`（约 81 行）同步调用 `(this.options.readUuid ?? hardware.read)()`，按 url 缓存指纹，读不到不缓存。两个调用处：处理 `join` 命令时的 `redeemInvite(..., this.machine(command.url))`（约 313 行），`reconnect()` 里给 `Connector` 的 `machine`（约 379 行）。`reconnect()` 是同步的，被多处调用。
- `apps/server/src/runtime.ts:190`：`createRuntime` 建 `HostRelay` 时不传 `readUuid`，所以测试里每个 `hostedServer()`（`test/support/passkeys.ts`）都真的起一次 `ioreg`。
- 测试里换掉它的只有两处：`test/relay-host.test.ts`（`vi.spyOn(hardware, 'read').mockReturnValue(uuid)`，另有一条返回 `undefined` 的用例）和 `test/relay-web-join.test.ts`。
- 文档：`kb/docs/server-internals.md` 代码地图里 `machine.ts` 一行写着「从 `ioreg` 读取」。

### 逻辑变动

- `relay/machine.ts`：
  - 把解析 `ioreg` 输出的正则抽成一个纯函数（输入输出文字，输出 UUID 或 `undefined`）。
  - `hardware.read` 改成异步：非 darwin 直接返回 `undefined`；用 `node:child_process` 的异步 `execFile` 起 `ioreg`，500 毫秒到了就结束子进程并返回 `undefined`；退出码非 0 返回 `undefined`。超时用 JS 侧的定时器和结果竞争，不能只等子进程的回调。
  - 文件里不再引用 `spawnSync`。
- `relay/host.ts`：
  - 新增一个按 HostRelay 缓存的硬件标识（读到的值；没读过和读不到要分得开，读不到下次还能再试）和一个异步的读取方法。
  - `start()` 在第一次 `reconnect()` 之前 `await` 它；`join` 分支在 `redeemInvite` 之前 `await` 它。
  - `machine(url)` 保持同步，只用缓存里的标识算指纹；标识还没读到就返回 `undefined`。
  - `readUuid` 选项的类型跟着改。
- 测试支持：在 `test/support/` 里给所有测试一个默认的假 `hardware.read`（返回固定 UUID 的 Promise）。放在哪个文件由实现的人定，要求是：任何测试文件不用自己写就生效，`relay-host.test.ts` 和 `relay-web-join.test.ts` 自己的 `spyOn` 仍然盖得过它。两处 `mockReturnValue` 改成 `mockResolvedValue`。
- `kb/docs/server-internals.md`：`machine.ts` 一行补上「异步读取，不用同步起进程」和原因（一句）。
- `apps/server/AGENTS.md`「代码与测试」加一条：产品代码不用 `spawnSync`、`execSync`、`execFileSync`，原因指向这份 plan。
- `kb/known-issues.md` KI-156：2026-12-22 那条改写成现状。Server 这一处修掉之后，留下的是「Dispatcher 和命令行里还有同类调用，触发条件没查清」，按「风险与待定」第 1 条你选的做法写。这个文件现在有别的 Worker 的未提交改动，提交时只带这一条。

### 实施步骤

- [x] 写测试并看它们失败：边界检查（`apps/server/src` 里 `src/cli/` 之外没有 `spawnSync`、`execSync`、`execFileSync`，照 `test/issue-boundaries.test.ts` 的写法）；起一个 `hostedServer()` 期间 `Bun.spawnSync` 和 `node:child_process` 的起进程函数都没被调用。
- [x] 写 `machine.ts` 的测试：解析函数（几个例子加一条 property test，固定种子：任意合法 UUID 嵌进任意前后文字都能取出，不合法的取不出）；真读一次，在 darwin 上得到 UUID 形状的字符串；子进程不结束时到时返回 `undefined`（注入一个不返回的执行函数和假时钟，不用真的 sleep）。
- [x] 改 `machine.ts` 和 `host.ts`，加测试支持里的默认假读取，改两处 `spyOn`。
  - 默认假读取放在 `test/support/fake-hardware.ts`，由 `apps/server/bunfig.toml` 的 `preload` 加载：只有这样，不引用 `harness.ts` 的测试文件也生效。它直接赋值，不用 `spyOn`，否则 `vi.restoreAllMocks()` 会退回真的读取。
  - `start()` 里在 owner socket 打开之前读：放在后面，等待期间到的命令可能先连上，再被 `start()` 重连一次。
  - `on` 命令重连之前也等一次：改之前它会重试读取，少了这次，启动时没读到的主机重新打开中转就一直不带指纹。
- [x] 跑 `pnpm test test/relay-host.test.ts test/relay-web-join.test.ts test/tunnel-artifact.test.ts` 和新测试文件。
- [x] 改 `kb/docs/server-internals.md`、`apps/server/AGENTS.md`、`kb/known-issues.md`。
- [x] 按「测试与验证」验证，提交（代码和文档一个提交，带 `Verified:` 尾注），在 #157 留言并关闭。

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 1 | 边界检查测试。改之前失败（`machine.ts`），改之后通过。 |
| 2 | 「起 `hostedServer()` 不起进程」的测试。另外用 `tmp/2026-12-22-tunnel-artifact-hang/run-traced.sh single 60 test/tunnel-artifact.test.ts` 再记一次：改之前 6 次 `ioreg`，改之后应为 0 次。**不要把预加载放进 `BUN_OPTIONS`**，原因写在脚本开头。 |
| 3 | `relay-host.test.ts`、`relay-web-join.test.ts` 原有的断言（指纹值、读不到时照常加入和连接）不改含义，全部通过。 |
| 4 | 在 `apps/server` 里 `pnpm test` 连跑 3 次，一次一组，前一次结束再起下一次，别的测试不叠在上面。每次都要跑完并打印总数。任何一次有 worker 空转就停，先 `sample <pid> 1` 取样再中断，按 `tmp/2026-12-22-tunnel-artifact-hang/` 里的办法翻译栈，报告，不再连跑。 |
| 5 | #157 的留言写明：根因、改了什么、3 次整包的结果、没查清的两点。 |

收尾另跑 `pnpm test:remote unit --changed` 和根目录 `pnpm typecheck`。这次改的是中转连接的启动，按 `kb/docs/testing.md`「托管检查什么时候跑」属于托管专属代码，再跑 `pnpm test:remote hosted --changed`。不涉及会话逻辑、Dispatcher 和协议，不需要对着真实的 claude 走查。

翻译采样的办法（以后再遇到 Bun 里的空转可以照做）：下载同一版本的 `bun-darwin-aarch64-profile.zip`，用 `dwarfdump --uuid` 确认和本机的 `bun` 是同一个构建，把里面的 `bun-profile.dSYM` 放成 `x.dSYM/Contents/Resources/DWARF/bun-profile` 的目录结构，再 `atos -i -o <那个文件> -arch arm64 -l 0x100000000 <0x100000000 + 采样里的偏移>`，能得到函数名和源码行号。
