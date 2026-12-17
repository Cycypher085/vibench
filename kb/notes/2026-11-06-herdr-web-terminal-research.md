---
created: 2026-11-06
tags:
  - herdr
  - research
  - web-terminal
  - xterm
  - dispatcher
  - hosted-web
  - notifications
---

# 手机上接管 herdr 里的 Agent：方案调研与选型

> 后续（2026-11-06）：开发计划见 [手机上跟进 herdr 里的 Agent](../plans/2026-11-06-herdr-remote/index.md)，分两期。文末「写 plan 时要决定的」都已经定下：打开就接管；列出全部 Agent，在等你的排在最前；进入在等你立即推送；以 herdr server 0.9.5 为前提；不做文本视图。

**要解决的问题**：用户在 Mac 的 herdr 里以交互式 TUI 运行 Claude Code、Codex。离开电脑后，想用手机上的 Vibench（包括托管 Web `app.vibench.dev`）做三件事：
1. 收到"有 Agent 需要你"的通知。
2. 看到这个 Agent 的输出。
3. 接着操作它，包括发消息开始新任务，以及回答 Agent 发起的提问、权限请求和 plan 审阅。

**结论**：选**在 Web 里渲染一个可以操作的终端，直接接管 herdr 里那个 pane**。不重新渲染问题卡片，也不重做问题的交互。Vibench 只负责两件事：列出需要关注的 Agent，以及把那个 pane 的终端搬到手机上。具体有三处：
- Dispatcher 开 herdr 的 `terminal session control`，原样转发终端流。
- Server 负责关注判断、推送和终端流的归属。
- Web 用 xterm.js 显示终端，旁边放一个原生输入框和一排按键工具栏。

这条路不需要理解任何对话框，所以 Claude 或 Codex 改版不会让它失效，也不用改用户的 Claude 配置。代价有两处：
- **手机上用终端的体验**：屏幕窄、中文输入法、特殊键。
- **接管期间改了 pane 的尺寸**：桌面上那个 pane 会变窄。

另外三条路的调研都做过，作为备选，见文末「备选方案」：读屏解析加按键、Claude Code hook、官方的 Remote Control 和 Channels。

herdr 接口的基础调研（socket API、状态订阅、读屏、prompt、按键、版本准入）在 [2026-11-04 的调研](2026-11-04-herdr-integration-research.md)，本文不重复。可信度标注：**实测**是在本机跑过；**源码**是读了参考项目的源码；**文档**是只看了官方文档；**推测**是没有验证。

## 已经定下的产品决定（用户，2026-11-06）

- **单独的视图**：导航栏加一个 herdr 入口，点进去是专属页面。布局参照 herdr 本身：左侧列出需要关注的 Agent，点一个就在右侧展开并操作。手机上是"列表 → 全屏终端"两级。
- **只推送需要人操作的**：只推 blocked，done 等其他状态不推。
- **手机上不新建、不关闭 Agent**：只回看、回答和接着交代任务，用于离开电脑时跟进已经在电脑上开始的工作。
- **不算敏感操作**：托管页面上不额外补验通行密钥。
- **回答提问的方式**：不做问题卡片，直接在终端里操作，点击和输入都在终端里完成。

## 主方案：在 Web 里接管 herdr 的 pane

### 整体链路

```
                    ┌ socket API：快照、状态订阅、读屏 ┐
Web ──HTTP/SSE──> Server <──WS── Dispatcher ─┤                                      ├─> herdr server
xterm.js          归属、关注、推送      herdr 桥    └ 子进程：herdr terminal session control ┘
```

| 环节 | 做什么 | 依据 |
|---|---|---|
| Dispatcher ↔ herdr | 两条通道：socket API 拿 Agent 列表和状态（11-04 的方案）；每个打开的终端起一个 `herdr terminal session control <pane>` 子进程，stdin 写命令，stdout 读 NDJSON 帧 | 实测 |
| Dispatcher ↔ Server | 新增命令（打开、输入、点击、resize、释放）和设备级的帧消息，帧原样转发，不进 outbox | 设计 |
| Server ↔ Web | 下行用一条专用 SSE 推帧，上行用 POST 发输入 | 设计，延迟待测 |
| Web | xterm.js 渲染帧；原生 textarea 负责中文输入；按键工具栏；点击换算成 cell 坐标 | 设计，参考 herdweb |

### herdr 的两种终端流

herdr 给第三方桥提供了两种终端流，都**只有 CLI 入口**，socket API 里没有对应的方法（实测：`pane.run` 之类报 unknown variant）。命令格式见 `tmp/2026-11-04-herdr-research/web/cli-reference.mdx` 第 371 行起。

| | `terminal session observe <target>` | `terminal session control <target> [--takeover] [--cols N] [--rows N]` |
|---|---|---|
| 权限 | 只读，可以有多个观察者 | 可写，同一 pane 同时只能有一个 controller |
| 尺寸 | `--cols` 只裁掉右边，不重排（11-04 实测） | **真的改 pane 的 PTY 尺寸**，TUI 会按新宽度重排（实测） |
| 输出 | `terminal.frame` 和 `terminal.closed` 的 NDJSON | 同左 |
| 输入 | 无 | stdin 写 NDJSON：`terminal.input`、`terminal.resize`、`terminal.scroll`、`terminal.mouse`、`terminal.release` |
| 卡住时 | socket 写 30 秒没有进展就断开，可能没有 `terminal.closed`（文档） | — |

**帧格式**（实测，`tmp/2026-11-06-herdweb/evidence/claude-45/control.ndjson`）：

```json
{"type":"terminal.frame","seq":1,"full":true,"width":45,"height":30,"encoding":"ansi","bytes":"<base64 的 ANSI 字节>"}
{"type":"terminal.closed","reason":"detached"}
```

- 第一帧是整屏（`full: true`），之后是增量帧。浏览器拿到首帧就能画出整屏，**不需要 herdweb 那样的 headless xterm 镜像**。
- 实测见到的 `reason` 有三种：`detached`（release 之后）、`terminal attach taken over`（被别人 `--takeover`）、`terminal attach failed: … already has an attached client; retry with --takeover`（已有 controller，又不带 takeover）。

**control 的命令**（实测的字段）：

```json
{"type":"terminal.input","text":"请用中文回答…"}
{"type":"terminal.input","text":"\r"}
{"type":"terminal.resize","cols":45,"rows":30}
{"type":"terminal.mouse","action":"down","button":"left","column":6,"row":20}
{"type":"terminal.mouse","action":"up","button":"left","column":6,"row":20}
{"type":"terminal.release"}
```

- `terminal.input` 只认 `text` 字段（`data` 不被接受），可以带控制字符：`\r`、`\x1b`、`\x15`（Ctrl+U）、`\x03`（Ctrl+C）。中文可以输入，在 Claude 里显示、折行、回答都正常。
- `terminal.mouse` 的坐标从 0 开始，以 controller 的视口为准；`action` 可以是 `down`、`up`、`drag`、`move`，`modifiers` 是位组合，Shift=1、Ctrl=2、Alt=4（文档）。应用没开鼠标上报时，herdr 直接丢掉事件，不会把乱码送进 shell。
- `terminal.scroll` 的字段还没试过。
- 释放：发 `terminal.release`、关闭 stdin，或者杀掉进程，都会释放。

**性能**（实测，45×30 的 Claude 会话）：
- 本机从发输入到收到下一帧 5–26 ms，中位约 8 ms。
- 24 秒里共 54 帧：首帧 3.3 KB；增量帧中位 119 字节、p90 971 字节、最大 4.2 KB。
- 包成 JSON（base64）后约 1.5 KB/s。
- Codex 首帧 8.3 KB（有开屏动画），一次 `/model` 弹窗约 7.3 KB。

### 尺寸：接管的核心问题

手机竖屏宽约 390pt，放不下 130 列的终端。实测的事实：

1. **control 改的是真实的 PTY 尺寸**。shell 里 `stty size` 从 65×130 变成 20×45，再 `terminal.resize` 到 15×30 也生效。`session.snapshot` 里的 layout rect 不跟着变，它不反映 PTY 尺寸。
2. **Claude 的 TUI 会按新宽度重排**，提问对话框也按 45 列折行。
3. **桌面上的样子**：control 期间，桌面客户端里这个 pane 区域大小不变，内容按手机的宽度折行，右边留白（`tmp/2026-11-06-herdweb/evidence/dual/6-control-active.desktop.txt`）。
4. **释放后能不能恢复取决于 herdr server 的版本**：
   - 0.9.5 的 server 在 release 后自动恢复成桌面的尺寸，隐藏 tab 里的 pane 也一样（实测，在临时的命名 session 里）。
   - 本机 default session 的 server 是过期的 0.9.4（`herdr status` 显示 `server_binary_stale: yes`），release 后、甚至杀掉 CLI 进程后都**保持窄尺寸**（实测）。
   - 由控制端在 release 之前发 `terminal.resize` 设回原来的尺寸，在 0.9.4 上有效（实测）。
5. **原来的尺寸不好拿**：
   - 不带 `--cols` 的 observe 首帧是 120×40，并不是 pane 的真实尺寸 130×65。
   - 真实尺寸可能要从 `pane.get` 的 `scroll.viewport_rows` 和 layout rect（宽 131，对应 PTY 130 列，差的这一列是推测）推出来，**还没验证**。
6. **窄宽度会让 herdr 认不出 blocked**（实测，`herdr agent explain --file`）：
   - herdr 判断 Claude 的提问表单靠 `live_blocked_form` 规则，它在屏幕底部找 `esc to cancel`。
   - 126 列时，同一个 AskUserQuestion 判为 `blocked`。
   - 45 列时，底栏折成 `… · Esc to` 和 `cancel` 两行，规则匹配不上，结果是 `idle`。herdweb 调研时看到的 `done` 也是这个原因，**和 Claude 的 herdr 集成过期无关**：在 126 列、同样的集成下是 `blocked`。
   - Claude 最长的底栏 `Enter to select · Tab/Arrow keys to navigate · Esc to cancel` 有 60 个字符，所以**至少要 62 列左右**，herdr 的关注判断才不受接管影响（推测，要逐个对话框确认）。

建议的尺寸策略（实现时验证）：

- **只在接管时 resize**。打开详情页时开 control 就是接管，接管就改尺寸。要不要先用 observe 只看、点"接管"才改尺寸，见文末「要决定的」。
- **列数下限约 62**：手机竖屏放不下就缩小字号（xterm 每格约 0.6em，390pt / 62 列 ≈ 6.3 pt 一格，字号约 10.5px），再支持双指缩放。行数按可见高度算。这样做同时有两个好处：herdr 的 blocked 判断还能用；Claude 的界面在 45 列时几乎每行都折行，62 列更好读。
- **一定要恢复尺寸**：
  - 最省事的是把 herdr server 升到 0.9.5 以上（要重启 server 或用 handoff，影响所有 pane，由用户决定何时做）。
  - 同时 Dispatcher 也要自己恢复：接管前记下原来的尺寸，释放前先 resize 回去；把"待恢复"写进 `state_dir`，Dispatcher 崩溃重启后补做；Dispatcher 退出时杀掉所有 control 子进程（进程组），以免 pane 一直是窄的。
- **自动释放**：Web 的 SSE 断开后宽限约 30–60 秒，或者接管后约 10 分钟没有输入，Server 就让 Dispatcher 释放（数值是建议值）。
- **还没验证**：
  - resize 对 scrollback 的影响：已经折过行的历史能不能还原，Claude 重绘时会不会在滚动区留下重复内容。
  - 0.9.4 上，桌面客户端切到这个 tab 时会不会自己纠正尺寸（没测，因为会切走用户的视图）。

### 多端与归属

- **herdr 的规则**（实测）：
  - 同一个 pane 同时只能有一个 controller。第二个不带 `--takeover` 的被拒绝；带 `--takeover` 的会把前一个踢掉，前一个收到 `terminal attach taken over`。
  - controller 在线时，**桌面客户端仍然能输入**，没有输入锁，两边的输入会交错。实测用往文件追加的方式验证；`pane.read` 的 recent 窗口会漏行，用它判断得出过相反的结论。
- **Server 的做法**（设计）：
  - 每个 `(设备, pane)` 最多一条 control 流，由 Server 持有；手机和电脑上的多个 Web 页面共享这条流，帧推给所有在看的页面，谁都能输入。
  - **后加入的页面怎么拿到整屏**：Server 在内存里保留"最近一个整屏帧加之后的增量帧"，有上限，比如 1 MiB；新页面先回放这一段。超过上限就让 Dispatcher 用 `--takeover` 重开自己的 control，拿一个新的整屏帧。也可以先试试发一次同尺寸的 `terminal.resize` 能不能触发整屏帧，还没验证。
  - 页面上提示"桌面那边也可能在操作"。判断依据可以是 herdr 的 `pane.focused` 事件，或者终端里出现了不是 Vibench 发出的输入（推测）。
- **dev、live 和 e2e 的冲突**：这台 Mac 上 dev 和 live 的 Dispatcher 都在跑，e2e 和 `pnpm stack` 也会启动 Dispatcher，它们会连同一个 herdr，也会抢同一个 pane 的 control。所以 **herdr 桥默认关闭，只在 live 的配置里打开**。测试用假的 herdr（假的 socket 和假的 CLI 脚本），绝不碰用户真实的 herdr。

### 传输：Dispatcher ↔ Server ↔ Web

**Dispatcher**：
- 用 `Bun.spawn` 起子进程，不需要 node-pty。
- herdr 的路径要写绝对路径（`~/.local/bin/herdr`，launchd 下 PATH 很短）。
- 子进程逐行输出的 NDJSON 原样上报，帧里的 base64 不解码。
- 不解释内容，不做判断，符合"Dispatcher 不含业务逻辑"。

**协议**（命名是建议，写 plan 时定）：

| 方向 | 消息 | 说明 |
|---|---|---|
| Server → Dispatcher | `command` `herdr.terminal.open { streamId, pane, cols, rows, takeover }` | 起 control 子进程；result 返回是否成功（被别的 controller 占着时失败） |
| | `herdr.terminal.input { streamId, text }`、`.mouse`、`.resize`、`.scroll` | 一对一写进 stdin |
| | `herdr.terminal.close { streamId, restore: { cols, rows } }` | 先 resize 回去，再 release |
| Dispatcher → Server | 设备级消息 `herdr.terminal.frame { streamId, frame }`、`herdr.terminal.closed { streamId, reason }` | 和 `claude.guard` 一样独立于会话事件，不进 outbox；丢了也没关系，靠重新拿整屏帧恢复 |
| Dispatcher → Server | 设备级消息 `herdr.state`（11-04 的方案） | Agent 列表和状态变化 |

Dispatcher 的 WS 一帧上限是 16 MiB，一个终端帧在 KB 量级，不会碰到上限。

**Server ↔ Web**：
- **下行**：用一条专用 SSE，比如 `GET /api/herdr/terminals/:id/stream`。第一条事件是"最近整屏帧加增量帧"的回放，之后是新的帧、`closed`、接管状态。
  - 隧道的限制：每条设备通道最多 2 条 SSE，主推送 `/api/stream` 已经占了 1 条，终端用第 2 条，所以手机上同一时间只能开一个终端。
  - 每条 SSE 待发最多 1 MiB，并且从隧道 4 MiB 的总预算里占 1 MiB。读得慢的连接超出上限会被关闭，客户端重连后靠回放拿回整屏。
  - 本机入口（电脑上的浏览器）没有这些限制。
  - 不复用 `/api/stream`：它要换订阅就得重连，会打断全局推送。
- **上行**：用 POST，比如 `/api/herdr/terminals/:id/input`、`/mouse`、`/resize`；释放用 DELETE。
  - 隧道里一个带正文的 POST 是这样走的：request → 等主机授信 → body → end → response。按 `packages/connection/AGENTS.md`，主机在 handler 读上传时才一次授信 32 KiB，所以字符大约 1.5 个往返才到主机，拿到响应约 2 个往返（推测）。
  - 中转在香港（vibench-hosted）。手机到主机的往返如果是 100–300 ms，按键回显约等于这个时间加 10 ms（推测，**要真机实测**）。
  - 一期用"输入框整句发送 + 按键工具栏"，对延迟不敏感。
  - 有一个省一次往返的办法：把输入放在 query 里、不带正文，就不用等授信（推测，语义上不太干净）。
  - 将来要逐键打字的手感，就给隧道加双向流，`TUNNEL_VERSION`、`PROTOCOL_VERSION`、`API_VERSION` 都要升。
- **版本号**：一期升 `PROTOCOL_VERSION`（新命令和新消息）和 `API_VERSION`（新接口、新推送事件、新的 Web Push 类型），`TUNNEL_VERSION` 不变。

### Web 端

**页面结构**：
- 导航栏加 herdr 入口，带等你处理的数量（blocked 的个数）。没有任何设备接上 herdr 时不显示这个入口。
- 桌面：左侧列表，右侧终端。手机：列表页 → 全屏终端页。点通知直接打开对应 Agent 的终端页。
- 列表的每一行：设备（多设备时）、workspace 和 tab、Agent 种类和名字、状态、多久之前变的。按状态排序，blocked 在最前。

**终端组件**：
- 用 `@xterm/xterm`，配 `addon-fit` 和 `addon-unicode11`（emoji、符号和中文的宽度要和 herdr 一致，herdweb 也用这两个）。
- 把收到的 base64 解成 `Uint8Array` 后 `term.write`。断线重连期间盖一层"画面已过期"，输入先停用，等回放的整屏帧画完再开放。这是借鉴 herdweb 的过期画面保护和 attach-committed 流程。
- **不要靠 xterm 自己的鼠标处理**：control 的帧流里没有任何模式开关序列（`?1000`、`?1006`、`?2004`、`?1049` 都没有，实测），xterm 不知道应用有没有开鼠标上报。点击时用 xterm 的单元格尺寸自己把触点换算成列和行，发 `terminal.mouse` 的 down 和 up。
  - Claude 的 AskUserQuestion 可以直接点选项：点"2. Green"就提交了 Green（实测）。
  - Codex（v0.166.0）没开鼠标上报，点了没反应（实测），只能用方向键、数字和 Enter。
- 同理，`?2004`（bracketed paste）和方向键的模式（DECCKM）也不知道。工具栏的方向键先发 CSI 形式（`\x1b[A` 等），要确认 Claude 和 Codex 都认。

**输入**：
- **原生 textarea 负责文字**：
  - 终端本身只显示，不接软键盘。移动端设 `inputmode=none`，或者直接停用 xterm 的输入；桌面上可以让 xterm 直接收键盘输入（`onData` 攒一小段再 POST）。
  - 中文输入法在 textarea 里组字，整句写好后用 `terminal.input` 的 `text` 发送，再单独发一个 `\r`。
  - 多行文本要包成 bracketed paste（`\x1b[200~…\x1b[201~`），否则换行会被当成提交。要实测 Claude 和 Codex 的行为。
  - 理由：herdweb 自己也默认压下软键盘，把"输入法组字中的行为"列为待探测项；xterm.js 在移动端的组字历来问题多（推测，没有真机）。
- **按键工具栏**：Esc、Tab、Shift+Tab（`\x1b[Z`）、↑↓←→、Enter（`\r`）、Backspace（`\x7f`）、Ctrl+C、Ctrl+U、数字 1–9，加一个粘住的 Ctrl。参考 herdweb 的 `controls/dpad.ts` 和组合键选择器。
  - Codex 的提问和审批全靠这些键。
  - 不在电脑前时，"打断跑偏的 Agent"就是 Esc 或 Ctrl+C。
- **手势**：双指缩放改字号；滚动改发 `terminal.scroll`，或者像 herdweb 那样转成 SGR 滚轮序列（`gestures/scroll.ts`），两种都还没验证；还要按 `visualViewport` 处理软键盘遮挡（herdweb 的 `viewport/height.ts`）。
- **看长输出**：终端只有一屏。往回看可以靠 scroll，也可以另做一个"文本"视图，读 `agent.read` 的 `recent_unwrapped`，由手机自己折行（11-04 实测：2000 行约 2 秒，200 行约 105 ms）。

**Storybook**：
- 列表的几种状态：没有 herdr、空列表、有 blocked、多设备。
- 终端的几种状态：连接中、正常、被桌面或别的页面抢走、已释放、画面已过期、没有权限的 pane。
- 工具栏。
- 终端的故事可以用 FakeServer 回放实测录下的帧（`tmp/2026-11-06-herdweb/evidence/claude-45/control.ndjson`），不用连真实的 herdr。

### Server 端

- **Agent 列表**：每台设备在内存里存一份 herdr 的 Agent 列表，以 Dispatcher 最近一次上报为准，不存库（11-04 的方案）。
- **关注与推送**：
  - blocked 就发 Web Push，新增一种通知类型，内容是设备、workspace、Agent 名字和"在等你"；点开直接进终端页。要不要等它持续 blocked 一段时间再推，见「要决定的」。
  - 可选（推测）：blocked 时读一次屏，取对话框底部几行的原文放进通知正文。只截取文字，不解析。
- **终端流的归属**：
  - 谁在接管哪个 pane、给后来的页面回放、自动释放、恢复尺寸，都由 Server 发命令编排，Dispatcher 只执行。
  - 接管期间，herdr 对这个 pane 的状态可能不准（宽度够大时影响小，见「尺寸」第 6 条）。释放后要重新拿一次这个 pane 的状态。
- **权限**：
  - 这条通道等于一个远程 shell：Claude 输入框里以 `!` 开头会直接执行命令，Codex 退出后 pane 里就是 shell。
  - 用户已决定不加补验，但 Server 仍要限制两点：只能打开**当前确实有 Agent 的 pane**；Agent 退出后，再有输入就拒绝。
  - 接管和释放记一行日志，便于事后核对。

### Dispatcher 端

- herdr 桥用配置开关，默认关闭，只在 live 打开（见「多端与归属」）。
- **准入**：
  - 先 `ping`，看协议号和 capabilities；再确认 herdr 二进制存在、支持 `terminal session control`。缺了就明确上报"不可用"，不维护版本白名单，和 Codex 的准入做法一样。
  - herdr server 的版本也要上报，Server 据此判断 release 后会不会自动恢复尺寸。
- **子进程管理**：
  - 每条终端流一个子进程。
  - Dispatcher 退出时整组结束这些子进程。
  - "待恢复的尺寸"写进 `state_dir`，重启后补做。
- **只接默认 session**：命名 session 有各自的 socket，第一期不接。

### 可以从 herdweb 吸收什么

herdweb（[zlxlabs/herdweb](https://github.com/zlxlabs/herdweb)，v1.20.0，HEAD `1e66198`）是 MIT 许可（版权人 Connor，从 connorads/remobi 分叉而来），吸收时要保留版权声明。它用原生 DOM 写，Vibench 用 React，所以**只借算法和交互，组件要重写**。

| 吸收 | 位置 |
|---|---|
| 断线重连、心跳（10 s，15 s 超时，退避 1–15 s）、过期画面保护 | `reconnect.ts`、`client-entry.ts` |
| 有确认的输入（带 id，返回接受或拒绝）。Vibench 的 POST 本来就有响应，可以简化 | `session.ts:316-348` |
| 触点换算成 cell 坐标（`touchToCell`）、双指滚动转 SGR 滚轮、捏合缩放 | `gestures/` |
| 浮动方向键、组合键选择器、粘住的 Ctrl | `controls/dpad.ts` 等 |
| 软键盘遮挡、`visualViewport`、"键盘主权"（默认不弹软键盘） | `viewport/height.ts`、`docs/designs/keyboard-sovereignty.md` |

不吸收的：
- node-pty、服务端会话、headless 镜像：control 有整屏首帧，用不上。
- 通知：herdweb 按输出静默 3–5 分钟来判断，Vibench 用 herdr 的状态，更准。
- PWA、语音输入（豆包 ASR）、插件配置。
- 认证：它没有，Vibench 已有登录和隧道。

**herdweb 的链路和我们不同**（源码加实测）：
- 它不用 socket API，也不用 control 或 observe，而是在 node-pty 里运行一个完整的 `herdr --session default` TUI 客户端，手机上看到的是整个 herdr 界面（侧栏、tab、pane）。
- herdr 对多个客户端的尺寸取最小值（像 tmux 的 `window-size smallest`）：手机连着的时候，桌面上整个 herdr 都被压窄；手机断开后自动恢复。
- 传输是一条 JSON 的 WebSocket（`serve.ts:685-910`）。服务端用 headless xterm 加 SerializeAddon 保存整屏，供新连接使用。
- 它不读 herdr 的 Agent 状态，没有按 Agent 的列表。
- 传输核心约 1.2k 行（`session.ts`、`session-protocol.ts`、`ws-attachment-binding.ts`、`target-registry.ts`），`src/` 共约 1.7 万行。

我们选 pane 级的 control 而不是整个客户端，原因有三：
- 手机上只看一个 Agent，不需要整个 herdr 界面。
- 只压窄一个 pane，不是整个桌面。
- 可以和 herdr 的 Agent 状态对应起来。

### 风险与待验证（写 plan 前后要逐条落实）

| # | 事项 | 现状 | 怎么处理 |
|---|---|---|---|
| 1 | 0.9.4 的 server 在 release 后不恢复尺寸 | 实测 | 请用户把 herdr server 升到 0.9.5 以上；同时由 Dispatcher 自己恢复 |
| 2 | 原来的尺寸怎么拿 | 未验证 | 实测 `pane.get` 推出的尺寸和 `stty size` 是否一致 |
| 3 | 窄宽度让 herdr 认不出 blocked | 实测 | 列数下限约 62；释放后重新拿状态 |
| 4 | resize 对 scrollback 和 Claude 重绘的影响 | 未验证 | 真实会话里来回接管几次，看历史 |
| 5 | 手机上的中文输入法和粘贴 | 未验证 | iPhone Safari（主屏幕 PWA）真机测试 textarea 方案 |
| 6 | 方向键的编码、多行的 bracketed paste | 未验证 | 对 Claude 和 Codex 各测一次 |
| 7 | `terminal.scroll` 的字段、能不能在 control 里看 scrollback | 未验证 | 写探针 |
| 8 | 后加入的页面拿整屏：`--takeover` 重开，还是同尺寸 resize | 未验证 | 写探针 |
| 9 | 经中转的输入延迟 | 推测 100–300 ms | 真机经 `app.vibench.dev` 实测 |
| 10 | 桌面和手机的输入交错 | 实测会交错 | 页面提示；接管是明确的动作 |
| 11 | control 只有 CLI、字段靠文档和试探，herdr 更新快 | 已知 | 按契约准入；herdr 升级后重跑 `tmp/2026-11-06-herdweb/probe/` 的探针 |
| 12 | Claude 的 herdr 集成过期（v8 < v11），Codex 的没装 | 实测 | 影响会话 ID（`agent_session`）和会话恢复，不影响 blocked 判断。建议用户运行 `herdr integration install claude` 和 `herdr integration install codex` |

## 备选方案

这些路线都调研过，现在不选，但将来可能单独或组合使用。

### A. 读屏解析加按键（参考 collie）

- **参考项目**：[AltanS/collie](https://github.com/AltanS/collie)，MIT。它是一个自托管的手机 PWA，Bun 写的 bridge 连 herdr 的 socket，手机经 `tailscale serve` 访问。支持 Claude、Codex 等十几种 Agent。
- **做法**（源码）：
  - 读屏 `pane.read`（带 ANSI），在浏览器端用纯函数的文法解析 Claude 的对话框，包括单选、多选、多步表单、权限、plan、自由输入框（`web/src/lib/harness/claude/`），渲染成卡片。
  - 回答时转成按键。写入前做"重读、重新解析、比较"：请求里带上 `expected_prompt`，对不上就返回 409。
  - Enter 只在确认光标落在目标行之后才发。自由输入框里已经有字时不按数字（按数字会直接提交）。
  - 认不出的对话框退回原始画面加取消键。
- **实测**（Claude v2.1.311）：
  - 单选按一下数字就选中并提交。
  - 多选时数字和 Enter 都只是勾选；按 Down 走到 `Next` 行再按 Enter 才进下一题，最后一页按 `1` 提交（`tmp/2026-11-06-herdr-ask/`、`tmp/2026-11-06-collie/runs/multi.log`）。
  - `state_change_seq` 在勾选过程中不变，不能用来判断画面变没变。
- **评价**：
  - 能把问题渲染成卡片，通知里也能写出问题内容，不用改配置。
  - 维护成本很高：collie 的 CHANGELOG 几乎每个 Claude Code 小版本都有修复（2.1.307、2.1.312、2.1.314、2.1.316、2.1.317）；Claude 文法目录连测试约 1.67 万行。
  - 连"发消息"都会受影响，比如评分调查出现时，数字开头的文字可能被当成打分。
  - 如果将来要做卡片，不要自己写文法，把 collie 的文法当成独立的包同步过来。

### B. Claude Code 的 PermissionRequest hook（参考 cmux）

- **参考项目**：[manaflow-ai/cmux](https://github.com/manaflow-ai/cmux)，一个 macOS 终端。它的 `cmux-claude-wrapper` 在 claude 启动时加上 `--settings`。阻塞的 `PermissionRequest` hook 经本机 Unix socket 把请求交给 cmux，cmux 在侧栏或系统通知里渲染卡片，用户点了之后答案原路回到 hook（源码）。
- **实测**（v2.1.311，`tmp/2026-11-06-claude-hook-answer/`）：
  - **拿问题**：对话框出现时 `PermissionRequest` 触发，`tool_input` 里是结构化的 `questions`、命令，或者 plan 的 markdown 全文。hook 进程的环境里有 `HERDR_PANE_ID`、`CLAUDE_CODE_SESSION_ID`、`CLAUDE_PID`；`session_id` 和 herdr 的 `agent_session` 相同。
  - **回答提问**：返回 `{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow","updatedInput":{"questions":<原样>,"answers":{"<问题全文>":"<label>"}}}}}`。单选、多选（`"Apple, Cherry"`）、多道题、自由输入都有效。缺了 `questions` 会报 schema 错误。
  - **回答权限请求**：可以 allow，可以 deny 并附 message（Claude 看得到），也可以 deny 加 `interrupt: true`。
  - **plan 审阅**：
    - 驳回并附意见有效。
    - **用 hook 批准不行**：`PermissionRequest` 返回 allow 后对话框原样留着，和文档说的不一致。
    - `PreToolUse` 能批准，但阻塞期间电脑上没有对话框。
    - 折中：hook 阻塞期间按数字键批准。1 是清上下文加 auto 模式（会话 ID 会变）；2 是 auto 模式；3 是手动批准编辑。
  - **电脑和手机谁先答**：`PermissionRequest` 阻塞期间电脑上的对话框照常显示，哪边先答哪边生效。在电脑上先答之后，hook 进程不会被取消，要靠同一会话之后的 `PostToolUse`、`Stop` 等事件作废手机上的请求。
  - **超时**：timeout 设成 86400 秒时，700 秒后再回答仍然有效。
  - **bypass 模式**（包括 `--dangerously-skip-permissions`）：AskUserQuestion 照样触发 `PermissionRequest`，可以回答。
  - **装 hook**：项目级 `.claude/settings.local.json` 对已在运行的会话热加载有效；全局 `~/.claude/settings.json` 没验证（没动用户的配置）；`--settings` 只对新会话有效。
- **评价**：
  - 结构化程度最高，不依赖画面，电脑和手机可以同时回答。
  - 要往用户的 Claude 配置里装 hook，用户不愿意。只覆盖 Claude；Codex 的 `request_user_input` 不经过 hook（文档）。
  - 将来可以作为增强：装了 hook，通知里就能写出结构化的问题，在手机上直接回答；没装就回到终端。

### C. 官方的 Remote Control 和 Channels（只看了文档）

- **Remote Control**：
  - 用 claude.ai 账号登录后，本机会话可以从官方 App 接续，权限请求和 AskUserQuestion 都会转发过去。
  - 没有公开的协议，第三方用不了。
- **Channels**：
  - research preview，有 permission relay：对话框和远端并行，先答的生效。
  - 自建的 channel server 要带 `--dangerously-load-development-channels` 启动，每次还要交互确认，所以**接不到已经在运行的会话**。
  - 文档只写了工具的批准，没写 AskUserQuestion 和 plan。
- **评价**：现在用不了。如果 Channels 正式发布并开放给第三方，值得再看。

### D. 读 transcript

- 实测：交互式 claude 正在等的问题**不会写进 transcript**，回答之后才和结果一起写入（`tmp/2026-11-06-herdr-ask/dump-tools.py`）。所以 transcript 拿不到正在等的问题。
- 可以用来看历史：herdr 给了 Claude 的会话 ID，能推出 transcript 的路径，Server 已经有解析 Claude 消息的代码，可以把输出渲染成结构化的时间线，比终端文本适合手机阅读（推测，transcript 的格式和 SDK 消息是否一致还没验证）。

### E. 直接用 collie 或 herdweb，不做集成

- 零开发，Claude 改版的修复由上游跟进。
- 代价：多一个 App；要经 tailscale 访问；通知分成两套。
- 可以先用它们试一段时间，看读屏或终端的体验到底够不够用。

## 写 plan 时要决定的

1. **打开即接管，还是先只看**：
   - 打开就接管：只有一种流，实现简单；但只是看一眼也会把桌面上的 pane 压窄。
   - 先用 observe 只看、点"接管"才改尺寸：不影响桌面，但 observe 是原来的宽度（约 130 列），手机上只能缩小或横向滚动。
   - 可以按入口区分：从通知点进来直接接管，从列表点进来先只看。
2. **列表显示哪些 Agent**：只显示需要处理的（blocked，可能再加上 done），还是全部显示、blocked 排在最前？发消息开始新任务的对象通常是 done 或 idle 的 Agent。
3. **推送时机**：blocked 立即推，还是持续一段时间（比如 30 秒）才推，避免人在电脑前时也被打扰？
4. **herdr server 升级**：要不要把升到 0.9.5 以上作为前提（release 后自动恢复尺寸），由用户找时间重启 herdr server。
5. **要不要做"文本"视图**（`recent_unwrapped`），方便看长输出。

## 证据

都在 `tmp/`（不进 git）：

| 目录 | 内容 |
|---|---|
| `tmp/2026-11-04-herdr-research/` | herdr 的 API Schema、官方文档（`web/*.mdx`）、socket 客户端、读屏和 observe 的样本 |
| `tmp/2026-11-06-herdweb/` | herdweb 分析笔记 `notes.md`；`probe/` 下是 control 和 observe 的探针（尺寸、恢复、中文、点击、双客户端、并发）；`evidence/` 下是日志、各步的读屏、`control.ndjson` 帧录像、帧统计。herdweb 源码在 `repo/`（只读，没有运行） |
| `tmp/2026-11-06-herdweb-verify/explain-compare.py` | 126 列和 45 列下 herdr 判断 blocked 的结果对比 |
| `tmp/2026-11-06-herdr-ask/` | AskUserQuestion 的画面、数字键实测、transcript 不含正在等的问题 |
| `tmp/2026-11-06-collie/` | collie 分析笔记 `notes.md`、多选按键实测 `probe-multi.mjs` 和 `runs/` |
| `tmp/2026-11-06-claude-hook-answer/` | hook 方案的场景脚本 `s1`–`s13`、`runs/` 下的 hook 日志和画面、`research-official.md`、`research-apps.md` |
