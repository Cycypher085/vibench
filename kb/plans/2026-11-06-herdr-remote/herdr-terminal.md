---
created: 2026-11-06
tags:
  - herdr
  - web-terminal
  - xterm
  - hosted-web
  - specification
---

# herdr 第二期：接管终端

本文是[总 plan](index.md)的第 2 期，依赖[第一期](herdr-agent-list.md)。共用的概念（herdr Agent、状态、接管）写在总 plan 里。

## PRD

### 目标

在手机或电脑上的 Vibench 里打开一个 herdr Agent，就能直接看到并操作它的终端，回答它的问题，或者交代新任务。离开页面后，桌面上那个 pane 恢复原样。

### 前提

- herdr server 要 0.9.5 以上，释放之后由它把 pane 恢复成原来的尺寸。
- 本机的 herdr server 已经在 2026-11-06 重启到 0.9.5。
- 以后 herdr 升级了二进制、server 还是旧进程时，终端照样能用，但终端页顶部会提示："herdr server 需要重启，否则离开后桌面上这个 pane 不会恢复原来的尺寸"。

### 功能与交互

**1. 打开就接管**

- 在列表里点一个 Agent，或者点通知进来，详情区显示的就是这个 Agent 的终端，打开的同时就接管了。
- 拿到画面之前显示"正在连接"，拿到之后显示终端。
- **尺寸**：
  - 终端的列数和行数，分别取"页面放得下的"和"pane 原来的"两者中较小的那个。列数最少 62。
  - 电脑上的浏览器放得下原尺寸时，就按原尺寸接管，herdr 里的 pane 看不出变化。
  - 手机竖屏放不下 62 列时，就把字缩小，保证至少有 62 列。这样定有两个原因：62 列是 herdr 认出"在等你"所需的最小宽度；另外，Claude 的界面在更窄的宽度下几乎每一行都要折行。
  - pane 在桌面上本来就不到 62 列时，按原尺寸接管，不把它加宽。
  - 旋转屏幕、调整窗口大小时，尺寸按新的空间调整。
  - 软键盘弹出时，终端最下面几行（对话框通常在那里）和输入框都保持可见。
- **多个页面同时打开同一个 Agent**（比如手机和电脑都开着）：
  - 它们共用同一次接管，画面相同，每个页面都能输入。
  - 尺寸按最窄的那个页面来，宽一些的页面右边留白。

**2. 看输出**

- 画面是实时的：Agent 的输出、转圈、对话框都和电脑上同步显示，只是按接管时的宽度排版。
- 在终端上滑动，可以看之前的输出。有新输出或者发送输入时，回到最新的位置。
- 双指放大可以看清细节。放大只改变显示，不改变终端的尺寸，放大后可以拖动。缩回原大小就恢复。

**3. 输入框**

- 页面底部是输入框和发送按钮。输入框是系统原生的，支持中文输入法、粘贴和语音输入。
- **发送**：
  - 输入框里的文字原样送进终端，然后再按一次 Enter。
  - 多行文字整段送进去，不会在第一个换行处就被提交。
  - 输入框是空的时候，发送按钮不可用。
- **发送之后**：成功就清空输入框。失败时保留文字，并显示原因，比如断线了、Agent 已经退出、接管已经结束。
- **手机上**：点终端不会弹出软键盘，只有点输入框才会。
- **电脑上**：也可以直接点进终端，用键盘逐键输入。

**4. 按键工具栏**

- 输入框上方有一排按键：
  - Esc、Tab、Shift+Tab；
  - ↑ ↓ ← →；
  - Enter、Backspace；
  - Ctrl+C、Ctrl+U；
  - 数字 1–9；
  - Ctrl：会保持按下的状态。点一下 Ctrl，再按下一个键或者输入一个字母，送出的就是组合键。
- 每点一下就立刻送出一个键，不经过输入框。
- 这排按键的用处（不写在界面上）：Codex 的提问和审批要靠方向键、数字和 Enter 来操作；要打断跑偏的 Agent，就按 Esc 或 Ctrl+C。

**5. 点击终端**

- 点终端里的内容，等于在电脑上用鼠标点同一个位置。比如 Claude 的提问可以直接点选项。
- 应用不接受鼠标时（比如 Codex），点击没有效果，用工具栏的按键操作。

**6. 接管被打断**

| 情况 | 页面怎么显示 | 之后 |
|---|---|---|
| 断线（手机切换网络，锁屏后回来） | 画面上盖一层"画面已过期，正在重连"，这期间不能输入 | 重连后自动显示最新画面 |
| 设备短暂断开又连上 | 同上 | 还开着的页面自动重新接管 |
| 别的程序抢走了这个 pane 的操作权 | 终端停在最后的画面，显示"已被别处接管" | 点"重新接管"恢复 |
| Agent 退出或 pane 关闭 | 显示"这个 Agent 已经退出" | 不能再输入。即使 pane 里剩下一个 shell，也不能操作 |
| 设备离线 | 显示"设备离线" | — |

**7. 释放**

- 打开这个 Agent 的页面都关掉之后，就释放。返回列表、切到别的 Agent、关闭页面都算离开。
- 断线或者页面切到后台（比如锁屏）超过约 1 分钟，就释放。
- 接管后约 10 分钟没有任何输入，也释放。这时页面显示"已释放"，点"重新接管"可以继续。
- 释放之后，herdr 里的 pane 恢复原来的尺寸。

**8. 和推送的配合**

你正在接管某个 Agent 时，它进入"在等你"不推送，因为你已经在看着了。释放之后，再进入"在等你"照常推送。

**9. 安全**

- 只能打开当前确实有 Agent 的 pane。Agent 退出后，不再接受这个 pane 的输入。
- 不补验通行密钥。
- 每次接管和释放都留一条记录，事后可以核对什么时候操作过哪个 pane。

### 不做的事

- 逐键实时打字的手感。手机上用整句发送；电脑上可以逐键输入，但不针对延迟做优化。
- 文本视图，也就是把历史输出取成纯文本、在手机上重新折行显示。如果实现时发现在终端里滑动看不了历史，再单独提出来。
- 输入锁。电脑和手机可以同时输入，Vibench 不拦。
- 自定义工具栏的按键。
- 横屏的专门布局。
- 先只看、不接管。

### 验收标准

1. 在手机上打开一个 Claude Agent：pane 变成不少于 62 列的手机尺寸，画面完整可读。在电脑浏览器里打开同一个 Agent：pane 尺寸不变。
2. 点 AskUserQuestion 的选项，能提交答案。Codex 的审批用工具栏的按键回答成功。
3. 用中文输入法输入的内容，发送后原样出现在 Agent 的输入框里并被提交。多行文字整段送进去之后才提交。
4. 工具栏的每个键都送出了正确的键：Esc 关掉对话框，Ctrl+C 打断（Claude 直接打断；Codex 先打开任务菜单，再按 Enter 选 Cancel task），Shift+Tab 切换模式，方向键移动选项，粘住的 Ctrl 加字母送出组合键。
5. 滑动能看到之前的输出。双指能放大，放大后能拖动。
6. 手机和电脑同时打开同一个 Agent：两边画面一致，两边都能输入，尺寸按手机的来。
7. 离开终端页后，herdr 里的 pane 恢复原来的尺寸。锁屏超过约 1 分钟后，同样恢复。10 分钟没有输入后释放，点一下就能重新接管。
8. 断线时显示"画面已过期"；重连后画面恢复，可以继续输入。设备重启后，还开着的页面自动重新接管。
9. Agent 退出后，页面显示已经退出，再输入会被拒绝。
10. 被别处接管时，页面显示出来，并且能重新接管。
11. herdr server 是旧进程时，终端页显示需要重启的提示。
12. 接管期间，这个 Agent 进入在等你不推送；释放后再进入在等你，照常推送。
13. 在 iPhone 上经托管 Web 完成以上主要操作。记下按键从按下到画面上出现的延迟，确认可以接受。

## Tech Design

跨期的决定写在总 plan 里，第一期的桥、目录和页面框架写在[第一期 spec](herdr-agent-list.md) 里。control 的实测事实见 [11-06 调研](../../notes/2026-11-06-herdr-web-terminal-research.md)「herdr 的两种终端流」「尺寸」「多端与归属」。

### 现状

**herdr 的 control**（证据在 `tmp/2026-11-06-herdweb/`，不进 git）：

- **命令**：`herdr [--session NAME] terminal session control <pane> [--takeover] [--cols N] [--rows N]`。
- **stdin**：每行一个 JSON。
  - `terminal.input` 只认 `text`。
  - `terminal.resize {cols, rows}` 之后，会来一个新的 `full:true` 帧。
  - `terminal.mouse {action, button, column, row, modifiers?}`，坐标从 0 开始。
  - `terminal.release`。
  - `terminal.scroll` 的字段没有文档，也没试过。
- **stdout**：
  - 帧：`{"type":"terminal.frame","seq","full","width","height","encoding":"ansi","bytes":<base64>}`。
  - 关闭：`{"type":"terminal.closed","reason"}`。reason 实测见过三种：`detached`、`terminal attach taken over`、`terminal attach failed: … already has an attached client; retry with --takeover`。
  - **连接失败时进程的退出码也是 0**，只能看 `terminal.closed` 的 reason 判断。
- **流量**：首帧是整屏，3–8 KB；增量帧的中位数约 120 字节；包成 JSON 后大约 1.5 KB/s。
- **帧流里没有任何模式开关序列**，所以 xterm 不知道应用有没有开鼠标上报、bracketed paste，也不知道方向键用哪种模式。
- **尺寸**：
  - layout rect 和 PTY 的尺寸，在可见的 tab 上是"宽减 1、高相等"。但一个隐藏 tab 量出来对不上，所以 rect 不能直接当原尺寸。
  - observe 不带 `--cols` 时，首帧是 120×40，不是 pane 的真实尺寸。
  - control 不带尺寸参数时会怎样，还没测过。

**Vibench**：

- **隧道**：
  - `apps/server/src/relay/http-tunnel.ts` 和 `apps/web/src/lib/tunnel/http.ts` 只把路径 `/api/stream` 当 SSE 计数，最多 2 条。别的路径上的长响应是普通的流，算进 16 条的总数，但不占 SSE 名额。
  - 一条流 30 秒没有动静就会被切断。
  - `createEventStream`（`apps/server/src/relay/streams.ts`）从这条设备通道 4 MiB 的总预算里预留 1 MiB。
  - Web 端的 `createTunnelEventSource`（`lib/tunnel/sse.ts`）对任何路径都能用：只收不带名字的事件，单个事件上限 1 MiB，不会自己重连。
  - `runtime.ts` 里的 `transport` 是模块私有的，`PushStream` 经它创建 EventSource，并加上 `withVersionQuery`。
- **网关**：`gateway.sendCommand` 每条命令有超时，不排队、不重发。
- **Web**：
  - 软键盘的高度用 `components/use-keyboard-inset.ts`。
  - 草稿要登记到 `app/use-reload-draft.ts`。
  - 托管 Web 的 CSP 是 `script-src 'self'`，xterm 符合要求。

### 方案

1. **每个 `(设备, pane)` 最多一条 control，由 Server 持有，所有页面共用**。
   - Server 的 `TerminalHub` 为每个打开的 pane 记录：一条 control 流（`streamId`）、在看的页面（viewer，每个页面一条 SSE）、帧缓存、状态和计时器。
   - 打开、调整尺寸、释放、重新接管，都由 Server 发命令；Dispatcher 只管子进程。
   - 被否决的做法：每个页面各开一条 control。herdr 同时只允许一个 controller，各开一条就会互相顶掉。
2. **尺寸由 Server 算，页面只报自己的需要**。
   - 页面上报自己想要的 `{cols, rows}`：列数取 `max(62, 默认字号下放得下的列数)`，字号相应缩小；行数取这个字号下放得下的行数。
   - Server 取所有在看的页面中的最小值，再分别不超过 pane 的原尺寸：`cols = min(原列数, 各页面列数的最小值)`，行数同理。所以 pane 本来就不到 62 列时，保持原样。
   - 页面以帧里的 `width × height` 为准来画终端。宽一些的页面右边留白。
   - **原尺寸**（探针 P1 定）：不带尺寸参数打开 control 会把 PTY 改成 120×40，所以不能用首帧。由 Dispatcher 用第一期快照里的 layout rect 推算（宽减 1、高不变），放在 `herdrAgentSchema.size` 里；Server 打开 control 时总带尺寸参数。快照里没有 `size` 时，终端显示失败、不打开 control。
3. **帧原样透传，页面加入时回放缓存**。
   - Dispatcher 把 stdout 的每一行帧原样上报，不解码 base64。
   - Server 为每条流保存"最近一个整屏帧，加上之后的增量帧"，上限 512 KiB。这个上限要小于一条 SSE 1 MiB 的预算，保证单是回放不会把流撑爆。
   - 新页面加入、或者重连时，先收到这段回放。超过上限就丢掉缓存，发一次当前尺寸的 resize 要一个新的整屏帧（探针 P3 证实同尺寸 resize 会来整屏帧）。
4. **终端流用一条单独的 SSE，不复用 `/api/stream`**。
   - 路径是 `GET /api/herdr/terminal/stream`。在隧道里它是普通的长流，不升 `TUNNEL_VERSION`。
   - 理由：
     - `/api/stream` 改订阅就要重连，会打断全局推送。
     - 终端的回放和帧会挤占全局推送的 1 MiB 预算，一旦超限，两条一起断。
     - 每 15 秒一次 ping，在隧道 30 秒的空闲切断之内。
   - 代价：每打开一个终端，就从这条设备通道 4 MiB 的预算里再占 1 MiB。一个页面同一时间只开一个终端，所以够用。
5. **输入一律走 POST，按键在 Web 端换成字节**。
   - 工具栏的键、粘住的 Ctrl、电脑上的逐键输入，都在 Web 端换成 `terminal.input` 的 `text`。Server 和 Dispatcher 只透传，不认识"键"。
   - 发送一段文字，是一个请求 `{ text, submit: true }`。Dispatcher 依次写两行 stdin：先写文字，再写 `\r`。
   - Composer 发送的文字一律由 Web 包成 bracketed paste（探针 P5：Codex 上不包的单行和斜杠命令，第一次回车不提交），`\r` 单独一行写，不等待。工具栏的键和电脑上的逐键输入照原字节发送。
6. **释放规则在 Server 里**。
   - 最后一个页面明确离开（`DELETE`），立刻释放。
   - 页面的 SSE 断开，60 秒后它还没回来，就把它算作离开。
   - 页面切到后台超过 60 秒，由 Web 自己关掉 SSE，归入上一种情况。
   - 最近一次输入（或打开）之后满 10 分钟，释放，并告诉所有在看的页面"已释放"。
   - 释放的做法：写一行 `terminal.release`，关闭 stdin，2 秒后还没退出就结束进程组。恢复尺寸交给 herdr 0.9.5，Server 不手动 resize 回去。例外：herdr 0.9.5 在跑着 Agent 的 pane 上释放后列数多 1，Dispatcher 正常释放后用 `stty` 改回（KI-103）。
7. **安全边界在 Server**。
   - 打开、输入之前，都查 `HerdrDirectory.agent(deviceId, paneId)` 是否存在。
   - 目录里这个 Agent 一消失（退出、pane 关闭），就立刻关掉它的终端流，状态改为 `exited`，之后的输入返回 410。
   - 接管、释放、被抢走都记一行 info 日志：设备、pane、来源（本机入口还是设备通道）、原因。

### 探针（实施的第一步，结果写回本节）

运行 `mise exec -- bun apps/dispatcher/scripts/herdr-probe.ts`。脚本只用 Bun / Node 内置 API，在自己的 `vb-hd2-probe` 命名 session 里启动桌面客户端和真实 Claude、Codex，保存 control 原始帧、每步读屏和原生会话记录中的用户文字核对结果。结束时停止 server，核对所观测的后代 PID 已退出，删除命名 session 的目录。默认每次写入新的时间戳目录；可用 `--out <尚不存在的目录>` 指定证据位置，用 `--through P3` 只检查尺寸与帧。herdr 升级后重跑。

2026-11-06 实测：herdr CLI / server **0.9.5**、protocol **22**，Claude Code **2.1.311**、Codex **0.166.0**。本次证据根目录 `tmp/herdr/work/hd2-probe/final-bidirectional/`（下表路径相对此目录；临时证据不进 git）。

| # | 结论 | 决定的分支与证据 |
|---|---|---|
| P1 | **无尺寸 control 会改 PTY，不能用首帧取原尺寸**。可见、隐藏 tab 原来都是 123×44，首帧及接管后的 `stty` 都变为默认 120×40；release 后恢复 123×44。两个 tab 的 layout rect 都是 124×44。 | 方案第 2 条选 **layout 宽减 1、高不变**，结果放在一期快照的 `size`。这次两种 tab 都精确吻合，没有触发“两种办法都不可靠”的停下条件。`result.json` 的 P1、`P1-{visible,hidden}-{before,during,after}.size`、`P1-{visible,hidden}.ndjson`。 |
| P2 | **直接 SIGKILL control，不发 release，0.9.5 仍自动恢复尺寸**：123×44 → 62×20 → 123×44。 | 进程已经退出后，无须额外 resize 补救；Dispatcher 崩溃留下的、仍在运行的孤儿 control 仍须结束，不能把“kill 后恢复”当作“孤儿会自行退出”。`P2-{before,during,after}.size`、`P2-kill.ndjson`。 |
| P3 | **同尺寸 `terminal.resize` 会产生一个新的 `full:true` 帧**。 | 缓存超限时发当前尺寸的 resize，不必 takeover 重开流。`result.json` 的 P3、`P3-same-size.ndjson`。 |
| P4 | `terminal.scroll` 接受 **`{direction:'up'|'down', lines:u16}`**；无 direction 被拒，负 lines 被拒。Claude 上能滚动，但本次 lines=1、5、20 的调用各只推进约一行；Codex 上无可见效果。通过 `terminal.input.text` 发 **SGR wheel** `\x1b[<64;2;2M`，两种 Agent 都能看更早的编号输出；改发 65 后都能回到含 100 的较新内容。 | **滑动共同路径用 SGR wheel**：向历史滚动发 64，回到较新内容发 65；坐标是终端内从 1 开始的 cell（本次为 2,2），大写 M。按拖动距离累计行数，分次发滚轮事件，不依赖 `lines` 精确对应应用移动的行数。保留两路的测量结果，不需要文本视图，也未触发 P4 停下条件。`P4-*-scroll-attempts.json`、`P4-*-bottom.txt`、`P4-*-wheel.txt`、`P4-*-wheel-down.txt`、`P4-*-wheel-full.frame.txt`；错误字段的证据在相邻的 `../scroll2/P4-claude-control.stderr`。 |
| P5 | **Composer 的所有文字（含单行和斜杠命令）都包 bracketed paste，再独立 CR，零等待可提交**。返工扩展矩阵（两轮一致）：Claude、Codex 各测单行 plain/paste × 0/150 ms、中文多行 paste × 0/150 ms、`/permissions` plain/paste × 0/150 ms。Codex 的单行 plain/0 和斜杠 plain/0 首次未提交，补 Enter 才生效；其余通过。两种 Agent 的 paste/0 单行、多行在原生用户记录中逐字相等。 | Web 不再只为多行加 `\x1b[200~…\x1b[201~`：Composer 的单行和斜杠命令也加；Server 仍在下一行 NDJSON 单独发 `\r`，Dispatcher 不加等待。`/permissions` 是本地菜单，两边都未生成正文等于该命令的普通用户消息，只按实际权限菜单单独核对，不冒充消息记录通过。返工证据 `tmp/herdr/work/hd2-fix-submit/probe-final/`（首轮 `probe-02/`）：`P5-{claude,codex}-trials.json`、`P5-*-native.jsonl`、每项 `*-after.txt`；首次失败与补 Enter 恢复分开记录。 |
| P6 | 两种 TUI 都接受 **CSI 方向键**（↑ `\x1b[A`、↓ B、→ C、← D）；左右键用插入/删除后的文字证明光标移动，数字 1–9 原样输入，Backspace `\x7f` 删除前一个字符，Enter `\r` 打开 `/model`，Esc `\x1b` 取消菜单，Ctrl+U `\x15` 清掉光标前的输入。Shift+Tab `\x1b[Z`：Claude 切换权限模式，Codex 切换 Default / Plan。Ctrl+A / E 的字节 `\x01` / `\x05` 能移动到行首/尾。**Claude Ctrl+C 直接中断；Codex Ctrl+C 先打开任务菜单，Enter 选择 Cancel task。** | 工具栏按这些字节发送；粘住的 Ctrl 继续按 a–z 映射 `\x01`–`\x1a`。Tab `\t` 在 `/model` 菜单无可见变化，另测 `/mod` 补全；具体效果以应用当前上下文为准。Codex 的 Ctrl+C 菜单差异须同步到验收说明，不能宣称它必然直接中断。`P6-{claude,codex}-keys.json`、`result.json` 的 P6 checks、`P6-*-interrupted.txt`。 |

P5 返工运行 `mise exec -- bun apps/dispatcher/scripts/herdr-probe.ts --submit-only --out <新证据目录>`，只跑完整提交矩阵，使用独立的 `vb-fix-submit` 命名 session。判断普通文字是否提交，以原生用户记录为准；本地斜杠命令另外保留菜单读屏和原生记录未出现的事实。补按 Enter 仅用于隔离下一项，不改变首次失败结果。

P4 的 SGR 路径与下文 `scroll` 契约占位、Web 单指拖动的描述需要由协调者同步；本任务只更新本节，没有改动「方案」「数据变动」或后续实施步骤。

### 数据变动

**协议（v14，加在 `packages/protocol/src/herdr.ts`）**：

```ts
// Server → Dispatcher
command('herdr.terminal.open',  { streamId, paneId, cols?: int, rows?: int, takeover: boolean })
  // 等到第一行 stdout：帧 → 成功；closed → 失败，
  //   错误码 herdr_terminal_busy（reason 里有 already has an attached client）或 herdr_terminal_failed（带上原文）
command('herdr.terminal.write', { streamId, inputs: HerdrTerminalInput[] })   // 每项写一行 stdin，按顺序
  HerdrTerminalInput =
    | { type: 'input', text }
    | { type: 'resize', cols, rows }
    | { type: 'mouse', action: 'down'|'up'|'drag'|'move', button: 'left'|'right'|'middle', column, row, modifiers?: int }
command('herdr.terminal.close', { streamId })
// Dispatcher → Server（设备级，不进 outbox）
{ kind: 'herdr.terminal.frame', streamId, seq, full, width, height, encoding, bytes }
{ kind: 'herdr.terminal.closed', streamId, reason }   // reason 原样
```

- 原尺寸来自一期快照 Agent 的可选 `size`：Dispatcher 取 layout rect 宽减 1、高不变填入。Server 打开 control 时总带 `cols` 和 `rows`，不能用无尺寸 control 的首帧取原尺寸。
- 滑动没有独立输入类型或 HTTP 路由：Web 将拖动换成 SGR wheel 文本（上 `\x1b[<64;列;行M`，下 65；行列从 1 开始），走 `/input` 和 `HerdrTerminalInput` 的 `input`。mouse 的坐标仍从 0 开始。
- 多行文字由 Web 包 `\x1b[200~…\x1b[201~`；`submit: true` 时 Server 将文字和单独的 `\r` 组成两个 input，Dispatcher 按两行 NDJSON 顺序写入，不等待。
- 缓存超限发当前尺寸的 resize 取得 full 帧。control 已退出无需补 resize，启动时仍须清理父进程已不在的孤儿 control。
- 三条命令都只在 `herdr` 打开时可用。没打开时返回 `herdr_disabled`。
- 三条命令成功都返回 `{}`。open 等第一行 stdout 判断成功或失败；write 成功只代表写入，不代表 Agent 已处理；close 成功代表 control 已结束。
- frame 的 `encoding` 固定为 `ansi`、`bytes` 为 base64；`seq` 是 control 流内非负整数，不是 outbox 事件序号。closed 的 `reason` 容忍未知字符串，意外进程退出补 `exited`。
- `PROTOCOL_VERSION` 改成 14。
- 示例消息：每条命令一份，`frame` 用实测帧里的一份整屏帧和一份增量帧，`closed` 三种 reason 各一份。

**HTTP（`API_VERSION` 改成 17）**：

```ts
GET    /api/herdr/terminal/stream?device=&pane=&cols=&rows=   // SSE，带版本 query
  事件（都是不带名字的 data，用 type 区分）：
  { type: 'ready', versions, viewerId, terminal: HerdrTerminalView, replay: HerdrFrame[] }
  { type: 'frame', frame: HerdrFrame }          // HerdrFrame = { seq, full, width, height, bytes }
  { type: 'terminal', terminal: HerdrTerminalView }
  { type: 'ping' }
  HerdrTerminalView = { state: 'opening' | 'live' | 'busy' | 'taken_over' | 'released' | 'exited' | 'offline' | 'failed',
    detail: string | null, viewers: number, size: { cols, rows } | null, serverStale: boolean }
POST   /api/herdr/terminal/:viewerId/input    { text: string, submit?: boolean }
POST   /api/herdr/terminal/:viewerId/mouse    { action, button, column, row, modifiers? }
POST   /api/herdr/terminal/:viewerId/size     { cols, rows }   // 这个页面想要的尺寸变了
POST   /api/herdr/terminal/:viewerId/takeover {}               // busy、taken_over、released 时重新接管
DELETE /api/herdr/terminal/:viewerId                           // 明确离开
错误：404 herdr_viewer_not_found；409 herdr_terminal_not_live（state 不是 live）；
      410 herdr_agent_gone；503 dispatcher_offline
```

- 在 `api-contract.ts` 里登记这些路由，运行 `pnpm api:contract --record --base HEAD`。
- 终端相关的数据不进库。

### 逻辑变动

**apps/dispatcher**：

- `src/herdr/terminal.ts`，`HerdrTerminal`：
  - 用 `spawn(..., { detached: true })` 启动 control。环境变量照 `agentEnvironment()` 的做法，去掉 `HERDR_*`；有 `herdr_session` 时加 `--session`。
  - 逐行读 stdout：帧原样交给 `onFrame`，`closed` 交给 `onClosed`。
  - `write(inputs)` 把每项写成一行 `{"type":"terminal.<type>", …}`。
  - `close()`：写 release，关闭 stdin，等 2 秒，然后对进程组依次发 TERM、KILL。照 `agents/codex/transport.ts` 的做法。
  - 进程意外退出、又没有 `closed` 时，补报 `closed`，reason 为 `exited`。
- `src/herdr/bridge.ts`：加一个 `terminals: Map<streamId, HerdrTerminal>`，提供 `open`、`write`、`close`。
- `src/dispatcher.ts`：
  - `execute` 里加上三条命令。
  - 帧和 closed 经 `connection.send` 发出，发不出去就丢掉。
  - 连接断开（`lost`）和 `shutdown()` 时关掉所有终端：Server 那边已经不知道这些流了，恢复尺寸交给 herdr。

**apps/server**：

- `src/domain/herdr-terminals.ts`，新文件，`TerminalHub`：
  - `join(identity, deviceId, paneId, size, send)`：
    - 先查目录，Agent 不在就报 `exited`。
    - 没有流，就发 `open`：带 P1 定下的尺寸参数，`takeover` 为 false。
    - 已经有流，就回放缓存，再按新的最小值 resize。
    - 返回 `viewerId`。
  - `leave(viewerId, { immediate })`：SSE 关闭时用 `immediate: false`，开始 60 秒的宽限；`DELETE` 时用 `immediate: true`。没有页面在看时，就 `close`。
  - `input`、`mouse`：先查目录和状态，记下 `lastInputAt`，再 `write`。
  - `size(viewerId, size)`：重新算最小值，变了就 resize。
  - `takeover(viewerId)`：用 `takeover: true` 重新 `open`，换一个新的 `streamId`。
  - 收到 Dispatcher 的帧：维护缓存（整屏帧来了就重置；超过 512 KiB 就要整屏帧，见方案第 3 条），再广播给每个页面。
  - 收到 Dispatcher 的 `closed`：只处理当前的 `streamId`。`detached` 是我们自己释放的，状态改为 `released`；`taken over` 改为 `taken_over`；其余的，如果目录里 Agent 还在，就改为 `failed`，否则改为 `exited`。
  - 目录里 Agent 消失 → `exited`。设备断线 → `offline`。设备重新 ready 时，如果还有页面在看，就自动重新 `open`。
  - 10 分钟空闲的计时器。
  - `watched(deviceId, paneId)`：状态是 `live` 并且有页面在看。第一期的 `suppress` 就接到这里。
  - 日志见方案第 7 条。
- 网关：`GatewayHooks` 加 `onHerdrTerminalFrame` 和 `onHerdrTerminalClosed`。
- `src/runtime.ts`：
  - 接上 hub。`HerdrDirectory` 的 Agent 被移除、设备断线、设备 ready，都通知 hub。
  - `push` 的 `suppress` 接到 `hub.watched`。
- `src/http/app.ts`：
  - 上面列出的路由。SSE 用 `createEventStream`，传入 `registry`、`budget`、`identity`，版本检查照 `/api/stream`。`signal` 中断时调用 `leave(immediate: false)`。
  - 输入命令的超时设为 5 秒。

**apps/web**（终端那部分代码按需加载，不进首屏的包）：

- 依赖：在 `apps/web` 里 `pnpm add @xterm/xterm @xterm/addon-unicode11 @xterm/addon-fit`。
- `src/app/runtime.ts`：导出 `createEventSource(url)`，本机入口用原生的，托管 Web 走隧道。`src/storybook/runtime.ts` 加同名的导出。
- `src/features/herdr/terminal/`：
  - `stream.ts`，`TerminalStream`：
    - 按 `withVersionQuery` 连接，等 `ready`。
    - 断线时状态改为 `stale`，按 1–15 秒退避重连；45 秒收不到 ping 也算断线。
    - 重连收到回放之后，才去掉 `stale`。
    - `visibilitychange` 切到隐藏满 60 秒，就主动关闭；回到前台时重新连接。
    - 离开时发 `DELETE`。
  - 纯函数，各配一个测试文件：
    - `size.ts`：根据容器的像素、单元格的宽高比和默认字号，算出字号和想要的 `{cols, rows}`，规则见方案第 2 条。
    - `keys.ts`：工具栏的键对应哪些字节，粘住的 Ctrl 加字母（`a`–`z` → `\x01`–`\x1a`），bracketed paste 怎么包。
    - `pointer.ts`：触点、xterm 的屏幕元素位置、单元格尺寸和放大倍数，换算成从 0 开始的列和行。
  - `TerminalView.tsx`：
    - xterm 用 `allowProposedApi`，加载 unicode11 插件，`cols/rows` 跟着帧走。
    - 收到 base64 解成 `Uint8Array`，再 `write`。
    - 触屏设备上 `disableStdin`，也不弹软键盘；电脑上用 `onData`，攒 30 ms 发一次 `input`。
    - 点一下（移动不超过 8px）发 `mouse` 的 down 和 up。
    - 单指拖动按距离换算成 SGR 滚轮字节（上 `\x1b[<64;列;行M`，下 65，坐标从 1 开始），经 `input` 发送（探针 P4：原生 `terminal.scroll` 在 Claude 上每次只动约一行，在 Codex 上无效）。
    - 双指捏合用 CSS `transform` 放大，并可以平移，不改终端尺寸。
  - `Composer.tsx`：
    - 一个 `textarea`。输入法组字期间（`isComposing`）不响应 Enter。
    - 发送 `{ text, submit: true }`，多行时由 `keys.ts` 包成 bracketed paste。成功就清空；失败时保留文字，并显示错误。
    - 草稿按 Agent 登记到 `useReloadDraft`。
    - 底边距跟着 `useKeyboardInset`。
  - `KeyBar.tsx`：PRD 列出的那一排键，可以横向滚动；Ctrl 按下时高亮。
  - `TerminalPanel.tsx`：把上面几个组合起来。各种状态盖一层提示，配上"重新接管"按钮。`serverStale` 时在顶部显示需要重启的提示。
- `features/herdr/AgentDetail.tsx`：在 Agent 存在、设备在线时，显示 `TerminalPanel`；否则沿用第一期的提示。
- Storybook：
  - 新的 `src/storybook/fake-server/herdr-terminal.ts`，按 URL 返回一个假的终端 source，可以按录下的时间回放帧。
  - 帧的样本取自 `tmp/2026-11-06-herdweb/evidence/claude-45/control.ndjson`，放进 `src/storybook/data/herdr-claude-frames.json`。提交前检查样本里没有路径、用户名之类的信息。

### 实施步骤

- [x] 探针 P1–P6，结果写回本节「探针」。如果 P1 或 P4 都不通，停下来问用户。
- [x] 协议：先写 fixtures 和测试，再写 zod，升到 v14，运行 `pnpm gen:schema`。单独提交。
- [x] Dispatcher：`test/support/fake-herdr-cli.ts`，一个 Bun 脚本，模拟 control：读 stdin，输出帧；按一个共享的状态文件模拟 busy 和 takeover。先写 `test/herdr-terminal.test.ts`，再实现 `terminal.ts` 和三条命令。
- [x] `packages/http` 的类型，`API_VERSION` 17。单独提交。
- [x] Server：先写 `test/herdr-terminal.test.ts`，覆盖方案里的每条规则（用假的计时器），再实现 hub、网关和路由；然后运行 `pnpm api:contract --record --base HEAD`。
- [x] Web：先写 `size`、`keys`、`pointer`、`stream` 的逻辑测试，再实现组件，补故事和断言。
- [x] 文档：总 plan「各期都要更新的文档」表里第二期那一列。
- [x] 在 stack 里用命名 session 走查（见下文），合并，部署到 live。（2026-11-06 stack 走查和三项返工复验通过，b15ad07d；两期合并提交 db5ad2ab 已发布到 live 和托管 Web，API 17、隧道 1、协议 14；发布记录（私有归档 2026-11-06-herdr-live-hosted-release.md））
- [ ] 用户用 iPhone 验收终端、中文输入、通知落点和释放尺寸；见 `kb/next-up.md`「herdr 两期部署到 live 之后」。

### 测试与验证

| 验收标准 | 自动测试 | 实机 |
|---|---|---|
| 1 尺寸 | `size.ts`：手机 390pt 缩字号到 62 列；电脑放得下时取原尺寸；原尺寸不到 62 列时保持原样。Server：取所有页面的最小值、不超过原尺寸 | stack：在电脑浏览器和手机尺寸的浏览器里分别打开，对照 pane 里的 `stty size` |
| 2 点选项和 Codex 的按键 | `pointer.ts` 的换算；Server 和 Dispatcher 把 mouse 原样写进 stdin | stack：Claude 的 AskUserQuestion 点一个选项；Codex 的审批用方向键加 Enter |
| 3 中文和多行 | `keys.ts` 的 bracketed paste；`Composer` 的故事：组字时按 Enter 不发送；失败时保留文字 | iPhone：用户用输入法输入中文和多行 |
| 4 工具栏的键 | `keys.ts` 每个键的字节、粘住的 Ctrl；`KeyBar` 的故事 | stack：逐个按一遍，核对效果 |
| 5 滑动和放大 | `keys.ts` 的 SGR 滚轮字节；放大和平移的故事 | iPhone |
| 6 两个页面共用 | Server：第二个页面加入时收到回放；尺寸取最小值；两个页面的输入都能写进去 | stack：开两个浏览器 |
| 7 释放 | Server：最后一个页面 `DELETE` 立刻释放；SSE 断开 60 秒后释放；10 分钟空闲；重新接管。Dispatcher：close 依次发 release、关 stdin、杀进程组 | stack：离开页面后，pane 里的 `stty size` 恢复原值 |
| 8 断线和设备重启 | `stream.ts`：重连之前是 `stale`，收到回放后恢复；Server：设备断线时是 `offline`，ready 后自动重开 | stack：暂停中转、重启 Dispatcher |
| 9 Agent 退出 | Server：Agent 从目录里消失 → `exited`，之后输入返回 410 | stack：在 pane 里退出 claude |
| 10 被别处接管 | Dispatcher：busy 和 taken over 的 reason 对应到错误码；Server：`taken_over`，然后重新接管 | stack：在终端里用 `herdr --session … terminal session control --takeover` 抢走 |
| 11 待重启的提示 | `TerminalPanel` 的故事 | — |
| 12 接管时不推 | Server：`watched` 时进入在等你不推；释放后推 | stack：看 Server 日志 |
| 13 托管 Web 和延迟 | 终端流不占隧道的 SSE 名额，也不超出预算（Server 的隧道测试） | iPhone 经 `app.vibench.dev`：用户操作一遍，记下按键到回显的时间 |

stack 走查的环境准备和清理，和第一期相同（命名 session 加 `pnpm stack --herdr-session`），写进 `kb/docs/acceptance.md`。iPhone 上的输入法、手势和延迟没法自动化，由用户在 live 上验收。

### 风险与待定

- **iPhone 上的 xterm**：没有在真机上验证过。如果 `disableStdin` 加 `inputmode` 仍然弹出软键盘，或者 Safari 的缩放手势和自定义的捏合冲突，要在 Storybook 的手机视口和真机上逐个排查。
- **经中转的延迟**：推测在 100–300 ms。一期按整句发送设计，对延迟不敏感；电脑上逐键输入走本机入口，没有中转。
- **两边同时输入**：电脑上直接打字和手机上的输入会交错，这是 herdr 的行为，Vibench 不加锁。
- **Dispatcher 被 kill -9**：control 子进程可能变成孤儿，继续占着这个 pane。P2 会验证孤儿退出后尺寸能不能恢复；另外 Dispatcher 启动时，结束上一个进程留下的 `herdr terminal session control` 子进程，照 `src/orphans.ts` 的做法，只认父进程已经不在的。
