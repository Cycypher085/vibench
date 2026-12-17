---
created: 2026-11-04
tags:
  - herdr
  - research
  - dispatcher
  - notifications
  - hosted-web
---

# 接入 herdr 调研：手机上看和操作本机 herdr 里的 Agent

> 后续（2026-11-06）：选定的方案是在 Web 里接管 herdr 的 pane 终端；其他几条路线作为备选。见 [手机上接管 herdr 里的 Agent：方案调研与选型](2026-11-06-herdr-web-terminal-research.md)。本文的 herdr 接口调研仍然有效。

问题：在手机上经 app.vibench.dev 配对主机后，能不能收到本机 herdr 里需要关注的 Agent 的通知、看到它的输出、对它进行操作，而且都走 herdr 自己的接口。

**结论：能做，不用改 herdr。** herdr 的 socket API 三件事都覆盖到了：用状态订阅发现「需要关注」，读屏取输出（另有实时帧流），用 prompt 和按键操作。在 Vibench 里需要三处改动：Dispatcher 加一个只转发的 herdr 桥，Server 判断要不要通知、发 Web Push，Web 加一个视图。下面的能力都在本机 herdr（server 0.9.4、client 0.9.5、协议 22）上实测过，证据见文末。

## herdr 提供的接口

- **传输**：Unix socket `~/.config/herdr/herdr.sock`（权限 0600，只有本用户能连），换行分隔的 JSON。**一条连接只回答一个请求**，回完服务端就关闭；订阅例外，订阅的连接会一直开着推送。每次调用固定约 100 ms（ping、`agent.list`、`session.snapshot`、读可见区都是 101–106 ms）。
- **契约**：`herdr api schema --output <file>` 导出完整的 JSON Schema，包括 102 个方法、事件和订阅事件。官方要求客户端忽略不认识的字段，把不支持的方法当作普通错误处理。
- **官方定位**：文档写明 `terminal session observe` 是给「只需要渲染后终端字节的第三方桥」用的，`control` 是给「交互式桥」用的。Vibench 正属于这种用法。

| 需求 | herdr 接口 | 实测 |
|---|---|---|
| 列出所有 Agent | `session.snapshot` / `agent.list` | 一次拿到 40 个 Agent，每个带 pane、workspace、tab、kind、name、cwd、状态、`state_change_seq`、`completion_seq`、终端标题；Claude 的还带 `agent_session`（Claude 会话 ID） |
| 需要关注 | `events.subscribe` 订阅 `pane.agent_status_changed` | 推送 `idle / working / blocked / done`。权限弹窗出现约 2 秒后收到 `blocked` |
| 新出现、消失的 Agent | 订阅 `pane.agent_detected`、`pane.closed`、`pane.exited`、`pane.created` | 可以全局订阅 |
| 看输出（文本） | `agent.read`，`source` 可选 `visible`、`recent`、`recent_unwrapped`、`detection`，格式可选 text 或 ansi | 可见区 44 行约 100 ms，200 行回滚约 105 ms，2000 行约 2 s。Claude pane 能取到 734 行回滚，Codex pane 224 行 |
| 看输出（实时） | `herdr terminal session observe <pane>`（CLI，往 stdout 打 NDJSON） | 首帧是整屏，约 10 KB；之后是增量帧，每帧约 100 字节，转圈时 3 秒 26 帧。帧是 base64 编码的 ANSI，可以直接交给 xterm.js 播放。只读，可以多个观察者，不影响 pane 尺寸 |
| 发消息 | `agent.prompt`（可带 `wait`） | 文本加回车。Agent 处于 `blocked` 时直接返回 `agent_blocked`，不写入任何输入 |
| 回答弹窗 | `agent.send_keys`（`enter`、`esc`、`1`、`up`、`ctrl+c` 等） | 发 `enter` 后批准了 Claude 的 Bash 权限请求，命令执行，文件确实创建了 |
| 开新 Agent | `tab.create` + `agent.start` | 可行，见下面的坑 |

## 实测的一次完整流程

在自己建的 tab 里，用 `--permission-mode default` 启动 Claude，全程走 socket，日志在 `operate.log`：

1. 启动后约 4.6 s 进入 `idle`。
2. 让它跑 `touch /tmp/vb-herdr-probe.txt`，2 秒后推送 `blocked`。用 `agent.read visible` 读到的是完整的权限对话框：命令、四个选项、「Esc to cancel」。
3. 这时调 `agent.prompt` 返回 `agent_blocked`，没有误输入。
4. `agent.send_keys ["enter"]` 选中 Yes，状态依次变为 `working`、`done`，文件已创建。
5. 再发一条 prompt，回复正常；读屏能看到回复全文。最后关掉 tab。

## 限制和要注意的地方

1. **状态只能按 pane 订阅。** 订阅 `pane.agent_status_changed` 必须带 `pane_id`，没有全局订阅。一次请求可以列多个 pane（实测 40 个），但只要其中一个 pane 已经不存在，整个请求就被拒绝、连接被关掉。所以桥要自己维护订阅：拿快照，按 pane 订阅，收到 `agent_detected` 或 `closed` 后重建订阅；遇到 `events_lost` 或连接断开，重新取快照对账。
2. **没有「输出变了」的推送。** `events.wait` 的 schema 里有 `pane_output_changed`，实际调用返回 `unsupported_event_wait_match`（目前只支持状态匹配）。所以文本视图只能在手机正看着某个 Agent 时轮询读屏，或者改用 observe 帧流。
3. **状态会抖。** 实测一个 Claude 在 `done` 之后 3 秒又回到 `working`，这是长任务步骤之间的短暂空闲。`done` 的通知要防抖，并按 `completion_seq` 去重（每完成一次就是一个新值）。`blocked` 可以立即通知。
4. **「已看」只认 herdr 自己的界面。** `done` 的意思是空闲且还没在 herdr 里看过。读屏不会把它标成已看，要标已看只能调 `agent.focus`，而它会把桌面上 herdr 的焦点切过去。所以手机上处理过的 Agent，桌面上仍然显示 done。Vibench 要自己记一份「已处理」，键是 `completion_seq`；不能为了清掉标记去调 focus。
5. **手机宽度。** observe 的 `--cols 50` 只是从 126 列的画面里裁出左边一块，不会重排；pane 也只有一个尺寸。要在手机上按宽度重排，只能用 control 模式抢 resize，那会改变桌面上的布局，不能用。所以在手机上读内容，用 `recent_unwrapped` 文本、由手机自己折行更合适；帧流适合「盯着看它在干什么」，要横向滚动或缩小显示。
6. **启动有两处竞态。** 新 tab 的 shell 刚建好时 `agent.start` 返回 `agent_pane_busy`，要重试；`agent.start` 成功时可能带 `launch_pending: true`，要 `agent.wait` 到 `idle` 之后才能 prompt，否则返回 `agent_not_ready`。
7. **blocked 的识别靠 herdr。** herdr 通过各 Agent 的 hook 集成或屏幕规则判断状态，认不出的新弹窗会先显示成 `idle`。本机 Claude 的集成已过期（`herdr integration status`：v8 < v11），Codex 的集成没装，所以 Codex 的 Agent 没有 `agent_session`。用户的 Claude 和 Codex 多数跑在 bypass / `--yolo` 模式，`blocked` 主要会来自提问和 plan 审阅，不是权限请求。
8. **权限范围。** 这个 socket 能控制整台机器上所有 herdr 终端：`pane.send_input` 和 `pane.run` 等于远程 shell。桥只应该放开 Agent 层面的方法（list、read、prompt、send_keys，可选 start 和 focus），pane 必须是当前确实有 Agent 的那个，不提供任意 pane 输入和执行命令。
9. **按键和画面可能对不上。** 用户看着某一版画面按「1」，按键到达时画面可能已经变了。herdr 没有「条件满足才发送」。Server 可以把用户看到的那次 `state_change_seq` 带下去，Dispatcher 发送前查一次，不一致就拒绝。这一步是机械比较，不算业务判断，但仍有很小的竞态窗口。
10. **版本漂移。** herdr 更新很频繁，本机 server 和 client 都不是同一个版本。可以照 Codex 的做法按契约准入：先 `ping` 看协议号和 capabilities，缺必要方法就明确报不可用，不维护版本白名单。observe 依赖 `herdr` 二进制的路径，Dispatcher 在 launchd 下 PATH 很短，要自己找 `~/.local/bin/herdr`。命名 session 有各自的 socket（`~/.config/herdr/sessions/<name>/herdr.sock`），第一期只接默认 session。

## 放进 Vibench 的方式（建议）

```
手机 ── 隧道 ──> Server ──WS──> Dispatcher ──socket──> herdr
                 判断关注、Web Push   herdr 桥：只转发
```

- **Dispatcher**：新增一个 herdr 桥。本机有 socket 就连上，取快照、维护订阅，把 Agent 的原始状态作为设备级消息上报。这类状态不进会话事件的 outbox：它可以重复发送，断线后用快照恢复。可以参照 `claude.guard`，比如叫 `herdr.state`。Server 下发的命令一对一映射到 herdr 方法：`herdr.read`、`herdr.prompt`、`herdr.keys`，第二期再加 `herdr.observe`。桥不判断也不过滤状态，符合「Dispatcher 不含业务逻辑」。
- **Server**：在内存里按设备保存 herdr Agent 列表，herdr 状态以 Dispatcher 最近一次上报为准，不存库。关注规则在 Server 里：`blocked` 立即通知，`done` 在 10 秒后仍是 done 才通知（和现在后台任务补 turn_end 的做法一样），同一个 `completion_seq` 只通知一次。通知走现有的 Web Push 和 SSE，比如推送 `herdr.updated`。手机经 Server 发命令，Server 只经协议让 Dispatcher 去做，符合「Server 不碰用户的机器」。
- **Web**：做一个独立的「终端里的 Agent」视图，按设备和 workspace 分组，显示状态。详情页是文本输出，打开时每 1–2 秒刷新一次，下方是原样发送的输入框，blocked 时显示快捷键（数字、Enter、Esc、方向键、Tab、Ctrl+C）。不把这些 Agent 混进 Issue：它们不是 Vibench 启动的，没有时间线，也没有会话快照。
- **要升的版本**：协议新增命令和消息，`PROTOCOL_VERSION` 加 1；新增 HTTP 接口和推送，`API_VERSION` 加 1。
- **多设备**：每台设备的 Dispatcher 各自接自己的 herdr，Orbit 上有 herdr 就自然带进来。

### 分期

1. **第一期**：Agent 列表、blocked 和 done 的推送、文本读屏、prompt 和按键。这一期就满足了这个 Issue 要的三件事。
2. **第二期**：实时帧流（observe 转成 SSE，手机用 xterm.js 播放）。隧道每条通道最多 2 条 SSE，每条待发上限 1 MiB；增量帧很小，带宽够用，难点在手机宽度（见上面第 5 条）。
3. **推测，待验证**：herdr 给出了 Claude 的会话 ID，按 `kb/docs/claude-code-behavior.md` H1 的规则就能推出 transcript 路径。Server 已经有解释 Claude 原生消息的 Adapter，所以 herdr 里的 Claude Agent 也许能显示成结构化的时间线，比终端文本适合手机。更进一步，还可以「接管」：在 herdr 里退出这个 claude，用同一个会话 ID 在 Vibench 里恢复成一个 Issue 会话。这超出了「都走 herdr 接口」的范围，也没有验证 transcript 的格式和 SDK 的消息是否一致。

## 需要用户决定的

- herdr Agent 在 Vibench 里放在哪：独立视图，还是按 cwd 挂到对应的项目下（cwd 落在项目路径里就归那个项目）。
- 推送哪些：`blocked` 肯定要推；`done` 也推的话，本机同时有约 40 个 Agent，数量会很大，可能需要按 workspace 或按 Agent 名静音。
- 手机端要不要能开新 Agent、关掉 Agent，还是只允许看和回答。
- prompt 和按键算不算敏感操作，托管页面上要不要先补验。

## 证据

都在 `tmp/2026-11-04-herdr-research/`：

- `herdr-api-schema.json`：本机导出的 API Schema。`web/`：从 herdr v0.9.5 下载的文档（`socket-api.mdx`、`cli-reference.mdx`、`persistence-remote.mdx` 等）。
- `probe-subscribe.mjs` / `.log`：全局订阅状态被拒，按 pane 订阅能收到状态推送。
- `probe-read.mjs`、`reads/`：各种 source 读出来的内容、行数和耗时。
- `probe-operate.mjs`、`operate.log`、`operate/`：启动、blocked、批准、prompt、关 tab 的完整流程和三次读屏。
- `probe-latency.mjs`、`latency.log`：调用耗时，以及 `events.wait` 不支持输出变化。
- `probe-conn.mjs`：一条连接只回答一个请求。
- `observe.out`、`observe-50.out`、`inspect-observe.py`、`render-frame.py`：observe 帧的结构，以及 50 列时是裁剪不是重排。
