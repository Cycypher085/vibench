---
created: 2026-11-06
tags:
  - herdr
  - web-terminal
  - web-push
  - hosted-web
  - dispatcher
---

# 手机上跟进 herdr 里的 Agent：收到提醒、接管终端

## PRD

### 背景

用户日常在 Mac 的 herdr（终端复用器）里以交互式 TUI 运行 Claude Code 和 Codex，同时开着几十个 Agent。这些 Agent 不是 Vibench 启动的，Vibench 看不到它们。用户离开电脑后会遇到三个问题：

- 不知道哪个 Agent 停下来在等自己，比如在提问、请求权限或者等 plan 审阅。
- 看不到它的输出。
- 没法回答它，也没法接着交代下一件事，只能回到电脑前。

Vibench 已经能在手机上（托管 Web `app.vibench.dev`，经端到端加密的中转）跟进它自己启动的会话，推送也已经通了。把 herdr 里的 Agent 也纳入这条通道，离开电脑后就能继续跟进。

[11-04](../../notes/2026-11-04-herdr-integration-research.md) 和 [11-06](../../notes/2026-11-06-herdr-web-terminal-research.md) 两次调研比较了四条路：读屏解析成问题卡片、Claude Code hook、官方的 Remote Control、在网页里接管终端。最后选定**接管终端**，原因有三：

- 不需要理解任何对话框。
- Claude 或 Codex 改版不会让它失效。
- 不用改用户的 Claude 配置。

代价有两个：一是手机上用终端的体验（屏幕窄、输入法、特殊键），二是接管期间桌面上那个 pane 会变窄。本 plan 的大部分交互设计都在处理这两点。

### 目标

- 有 Agent 在等你时，手机会收到通知。
- 点开通知，就能看到那个 Agent 的终端，像在电脑上一样点选项、输入文字、按键：回答它，或者接着交代任务。
- 回到电脑前，herdr 里一切照旧：pane 恢复原来的尺寸，不用在 Vibench 里做任何收尾。

### 共用的概念

- **herdr Agent**：herdr 在某个 pane 里识别出的 Claude Code、Codex 等 Agent。
  - 它和 Vibench 的会话无关：没有 Issue，没有时间线，也没有配置快照。
  - Vibench 能看到的只有两样：herdr 报告的信息（种类、名字、workspace、tab、工作目录、状态），以及它的终端画面。
- **状态**：由 herdr 判断，Vibench 原样采用。
  - **在等你**（blocked）：Agent 停在提问、权限请求或 plan 审阅上，要人操作。
  - **已完成**（done）：做完了一件事，你还没在 herdr 里看过。
  - **工作中**（working）。
  - **空闲**（idle）。

  herdr 靠识别屏幕判断状态，个别新出现的对话框可能被认成空闲。Vibench 不做二次判断。
- **接管**：在 Vibench 里打开一个 herdr Agent 的终端，Vibench 就成为这个 pane 的操作方。
  - 页面上看到的是实时画面，输入的文字和按键直接进入这个 pane。
  - 接管期间，pane 的尺寸跟随 Vibench 的页面。在手机上接管时 pane 会变窄，桌面上 herdr 里这个 pane 的内容也按新宽度显示。
  - 电脑上仍然可以直接操作这个 pane，两边的输入会交错。
  - 释放后，pane 恢复原来的尺寸。
- **接 herdr 的设备**：每台设备的 Dispatcher 只接自己机器上的 herdr。默认不接，要在这台设备的 Dispatcher 配置里打开。只接 herdr 的默认 session。

### 分期

| 期 | spec | 内容 |
|---|---|---|
| 1 | [Agent 列表与提醒](herdr-agent-list.md) | 设备接上 herdr；导航栏出现 herdr 入口，显示在等你的数量；Agent 列表；Agent 进入在等你就推送；点通知选中这个 Agent |
| 2 | [接管终端](herdr-terminal.md) | 打开 Agent 就接管它的终端，包括实时画面、输入框、按键工具栏、点击、滚动和放大、自动释放、多页面共享 |

第一期单独上线就有用：在手机上知道谁在等你、在哪个 workspace，再决定要不要回电脑。第二期补上在手机上操作。

### 不做的事（各期都不做）

- 在手机上新建或关闭 herdr 的 Agent、tab、workspace。
- 把问题、权限请求、plan 渲染成卡片。回答都在终端里完成。
- 推送"已完成"等其他状态，只推"在等你"。
- 把 herdr Agent 混进 Issue、看板，或者首页的"待你处理"。
- 接 herdr 的命名 session。
- 打开终端前补验通行密钥：用户认定这不算敏感操作。
- 兼容旧版 herdr server：释放后要靠 herdr server 自己恢复尺寸，要求 0.9.5 以上，见第二期。

### 整体验收标准

用 live，在 iPhone 主屏幕上的托管 Web 里依次完成：

1. 在电脑的 herdr 里让 Claude 提一个问题（AskUserQuestion），手机收到"在等你"的通知。
2. 点通知，进入这个 Agent 的终端，看到问题和选项。
3. 点一个选项回答（或者用数字键加 Enter），Agent 继续工作，列表里它变回工作中。
4. 选一个空闲的 Agent，在输入框里写一段中文发送，Agent 开始做这件事。
5. 对 Codex 的审批，用工具栏的按键回答成功。
6. 离开终端页，回到电脑，herdr 里那个 pane 恢复原来的尺寸，内容按原来的宽度显示。
7. 在电脑的浏览器里打开同一个 Agent，herdr 里这个 pane 的尺寸不变。

## Tech Design

每一期的细节在它的 spec 里，本节只写跨期的决定、顺序和共同要改的地方。herdr 接口的实测事实见两份调研笔记，不在这里重复。

### 方案

```
Web ──HTTP / SSE──> Server ──WS──> Dispatcher ─┬─ socket API（~/.config/herdr/herdr.sock）：快照、状态订阅  ← 第一期
（列表、xterm）     内存目录、推送、终端归属    herdr 桥    └─ 子进程 herdr terminal session control <pane>       ← 第二期
```

关键决定：

1. **Dispatcher 只转发，判断全在 Server**。
   - Dispatcher 的 herdr 桥只做三件事：连 herdr、维护订阅、把 herdr 报的东西原样上报；再把 Server 的命令一对一写给 herdr。
   - 什么时候推送、谁在接管、何时释放、什么尺寸，都由 Server 决定。这是根目录 `AGENTS.md`「Dispatcher 不含业务逻辑」的要求。
   - 被否决的做法：在 Dispatcher 里判断 blocked 是否持续、自动释放。这样会把规则散到两处，也无法跨设备统一。
2. **herdr 的数据是设备级消息，不进会话事件的 outbox**。
   - 照 `claude.guard` 的做法（`packages/protocol/src/messages.ts`）：可以重复发送，断线后用快照恢复，丢一条也没关系。
   - herdr Agent 不是 Vibench 会话，不进 `sessions` 表和 `state_dir` 的事件日志。
3. **Agent 列表只放在 Server 内存里，库里只存设备"接过 herdr"这一件事**。
   - herdr 的状态以 Dispatcher 最近一次上报为准，Server 重启后由 Dispatcher 重连时重新上报。
   - `devices` 表新增一列，记录 herdr 最近一次的连接情况（第一期 spec 的「数据变动」）。这一列供两处使用：设备离线时，导航入口和"<设备> 离线"仍然能显示；设备页能显示 herdr 的版本。
4. **一个 herdr Agent 的标识是 `(deviceId, paneId)`**。
   - pane id 是 herdr 自己给的。herdr 重启后 pane id 可能变，旧的标识随之失效，这符合"Agent 退出就消失"的产品行为。
   - Web 的地址是 `/herdr/:deviceId/:paneId`。
5. **默认关闭，按设备在 Dispatcher 配置里打开**。
   - 新配置项是 `herdr`（布尔），对应环境变量 `VIBENCH_HERDR`。另有测试用的 `herdr_path`、`herdr_session`。
   - 原因：这台 Mac 上 dev、live、`pnpm stack`、e2e 的 Dispatcher 会同时运行，它们会连同一个 herdr，第二期还会抢同一个 pane 的 control。所以只有 live 打开。
   - 测试用假的 herdr（假 socket 加假 CLI 脚本）。实机验收用一个临时的命名 herdr session（`herdr_session`），绝不碰用户正在用的 pane。
6. **版本**：两期最后一起合并、一起部署（2026-11-06）。

   | | `PROTOCOL_VERSION` | `API_VERSION` | `TUNNEL_VERSION` |
   |---|---|---|---|
   | 两期合起来 | 12 → 13（第一期）→ 14（第二期） | 16 → 17 | 不变 |

   - 协议按期各升一次。API 16 在实施期间已被权限请求占用并发布，两期合并时共用一个 17。
   - 终端流不升 `TUNNEL_VERSION`：它走一个新路径上的普通长响应流，不算进隧道的 SSE 名额（第二期 spec「隧道」）。
7. **只接默认 session，不碰用户的配置**。
   - 不安装 herdr 集成，不改 Claude 的设置。
   - 用户的 Claude 集成过期、Codex 集成没装，只影响 `agent_session`，不影响 blocked 的判断。这件事在 `kb/docs/multi-device.md` 里写成建议，不由 Vibench 去做。

### 依赖与顺序

- **第一期**：建好 herdr 桥的 socket 部分（准入、快照、订阅、重连）、Server 的内存目录与推送、Web 的 herdr 页框架（路由、导航入口、列表、详情、点通知的落点）。
- **第二期**：在第一期的基础上，给桥加上 control 子进程，给 Server 加上终端归属，把 Web 的详情区换成终端。第二期开始时，先跑 spec「风险与待定」里的探针，探针的结果决定几处做法。
- 第二期要用到第一期上报的两样东西：herdr server 是否待重启（`serverStale`），以及 pane 原来的尺寸（如果探针证实可以从快照里得到）。第一期的协议里先把这两个字段留成可选，第二期就不用为此再改第一期的消息。

### 实施步骤

- [x] 第一期：[Agent 列表与提醒](herdr-agent-list.md)，合并后部署到 live，在 live 的配置里打开 `herdr`。（2026-11-06 和第二期一起部署，用户手机验收见 `kb/next-up.md`）
- [x] 第二期开始前：用户找时间重启 herdr server，确认 `herdr status` 里 `server_binary_stale: no`。（2026-11-06 已重启，server 0.9.5）
- [x] 第二期：[接管终端](herdr-terminal.md)，合并后部署到 live。（2026-11-06 部署，`db5ad2ab`）

### 各期都要更新的文档

每一期在合并它的提交里更新：

| 文档 | 第一期 | 第二期 |
|---|---|---|
| `kb/docs/glossary.md` | 加 herdr Agent、四种状态的显示名、"接 herdr 的设备"，以及"在等你"和 Issue 关注的"待你处理"有什么区别 | 加"接管""释放" |
| `kb/docs/dispatcher-protocol.md` | 加「协议 v13：herdr 状态」 | 加「协议 v14：herdr 终端」 |
| `kb/docs/server-api.md` | herdr 接口、推送事件、Web Push 的新种类 | 终端的接口、终端流的事件、归属规则 |
| `kb/docs/web/herdr.md`（新） | 页面结构、列表规则、通知落点 | 终端、输入、工具栏、手势 |
| `apps/web/AGENTS.md`「文档」 | 加上 `kb/docs/web/herdr.md` 的入口 | — |
| `apps/dispatcher/AGENTS.md`、`dispatcher.example.toml` | herdr 桥在哪、配置项、假 herdr 怎么用 | control 子进程 |
| `kb/docs/deployment.md` | live 怎样打开 herdr（`live.env` 的 `VIBENCH_HERDR`） | — |
| `kb/docs/acceptance.md` | herdr 的走查步骤：命名 session 的准备、清理 | 接管终端的走查步骤 |
| 根目录 `AGENTS.md` | Dispatcher 那一行加一句 herdr 桥（默认关闭，只在 live 打开） | — |

### 风险

- **herdr 更新快，接口靠准入兜底**。
  - socket API 有 JSON Schema。control 只有 CLI，它的字段靠文档和试探得来。
  - 准入照 Codex 的做法：只看协议号和 capabilities，不维护版本白名单。
  - herdr 升级后，重跑 `apps/dispatcher/scripts/herdr-probe.ts`（第二期 spec 里把调研时的探针整理成这个脚本）。
- **这条通道等于一个远程 shell**。
  - Claude 的输入框里以 `!` 开头的内容会直接执行；Codex 退出后，pane 里剩下的就是 shell。
  - 用户决定不补验，所以由 Server 守住两条：只能操作当前确实有 Agent 的 pane；Agent 一退出，就关掉终端流并拒绝输入。
- **dev、live、stack 共用一个 herdr**。靠"默认关闭、只有 live 打开"来避免冲突。如果用户在 dev 的配置里也打开，两个 Dispatcher 会抢同一个 pane 的 control，后打开的一方会拿不到操作权。这是配置错误，Vibench 不做额外防护，只在文档里写明。
