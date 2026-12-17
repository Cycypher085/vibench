---
created: 2026-11-06
tags:
  - herdr
  - dispatcher
  - web-push
  - specification
---

# herdr 第一期：Agent 列表与提醒

本文是[总 plan](index.md)的第 1 期。共用的概念（herdr Agent、状态、接 herdr 的设备）写在总 plan 里。

## PRD

### 目标

在 Vibench 里能看到每台设备上 herdr 里有哪些 Agent、各自是什么状态。有 Agent 在等你时，手机会收到通知。

### 功能与交互

**1. 设备接上 herdr**

- 在设备的 Dispatcher 配置里打开"接 herdr"之后，Dispatcher 会连接这台机器上的 herdr。
- 设备页按这台设备的 herdr 情况显示：

  | 情况 | 设备页显示 |
  |---|---|
  | 已接上 | herdr server 的版本 |
  | 已接上，但 herdr server 还是旧进程（装了新版本、还没重启） | 版本旁边标"待重启" |
  | 不可用 | 原因，比如没装 herdr、herdr 没在运行、herdr 缺少需要的能力。这台设备的其他功能照常 |
  | 配置里没打开 | 不显示 herdr 这一项 |

- herdr 重启或者暂时断开时，Dispatcher 会自动重连，列表随之恢复，用户不用处理。

**2. 导航入口**

- 只要有一台设备接过 herdr，导航里就出现"herdr"入口。没有就不显示。
- 入口上带一个数字，表示当前在等你的 Agent 有几个。一个都没有时不显示数字。
- 电脑上，入口在页面顶部的导航里，Workbench 里也能进入。手机上，入口在菜单里，菜单按钮上同样显示这个数字。

**3. Agent 列表**

- **布局**：电脑上左边是列表，右边是选中 Agent 的详情。手机上列表占满屏幕，点一行进入详情页，可以返回列表。
- **分组**：
  - 最上面是"在等你"组，列出所有在等你的 Agent，等得最久的排在最前。
  - 下面按 workspace 分组，组的顺序和 herdr 里一致。组内已完成的在前，其余按状态最近变化的时间排。
  - 在等你的 Agent 只出现在最上面那组，不在 workspace 组里重复出现。
  - 有多台设备接 herdr 时，workspace 组的标题带上设备名。
- **每一行**显示：
  - Agent 的种类（Claude、Codex 等）和名字；
  - tab 名；
  - 状态，以及状态是多久之前变的。
- **实时更新**：状态变化几秒内就反映到页面上，不用刷新。
- **增减**：herdr 里新出现的 Agent 会加进列表。Agent 退出或者 pane 关闭后，它从列表里消失。
- **特殊情况**：
  - 设备离线：不再列出这台设备的 Agent，显示一行"<设备名> 离线"。
  - herdr 不可用：显示一行原因。
  - 设备接上了 herdr，但里面一个 Agent 都没有：显示"herdr 里还没有 Agent"。

**4. 详情（本期）**

- 显示 Agent 的种类、名字、设备、workspace、tab、工作目录、状态和状态变化的时间。
- 本期在这里写一句"回到电脑上的 herdr 里处理"。第二期改成显示终端。
- 正看着的 Agent 退出了：详情显示"这个 Agent 已经退出"。

**5. 推送**

- Agent 进入"在等你"时，立刻推送一条通知。
  - 标题是 Agent 名字和"在等你"。
  - 正文是 workspace 和 tab。有多台设备接 herdr 时加上设备名。
- 同一个 Agent 每进入一次"在等你"就推一次，新的通知替换掉它之前的那条，不堆积。不同的 Agent 各占一条。
- 设备重连、herdr 重连之后，Dispatcher 会把 Agent 的状态再报一遍。同一次"在等你"只推一次，不会因为重报而重复推送。
- Agent 不再等你之后，已经发出的通知不撤回。这一点和现有 Issue 的通知一样。
- 沿用现有的通知开关和订阅，不新增设置。
- 点通知会打开 herdr 页，并选中这个 Agent：手机上直接进入它的详情页。如果 Agent 已经退出，就打开列表，并提示它已经退出。
- 第二期加一条规则：你正在 Vibench 里接管某个 Agent 时，它进入"在等你"不推送。

### 不做的事

- 在列表里静音某个 workspace 或某个 Agent。
- 记录"已处理"。herdr 的"已完成"只有在 herdr 里看过才会清除，Vibench 原样显示。
- 显示 Agent 的输出，这是第二期的事。
- 在设备页里开关接 herdr。开关只在 Dispatcher 的配置里。

### 验收标准

1. 设备打开接 herdr 后，设备页显示 herdr server 的版本；herdr server 是旧进程时标出"待重启"。没装 herdr 或 herdr 没运行时，设备页显示原因，这台设备的其他功能照常。
2. 没有设备接过 herdr 时，导航里没有 herdr 入口；接过之后入口出现，数字等于在等你的 Agent 个数，手机的菜单按钮上也有这个数字。
3. 列表的分组和排序符合上面的规则。Agent 的状态变化几秒内出现在页面上。
4. 在 herdr 里新开、关闭 Agent，列表随之增减。设备离线时，列表显示这台设备离线。
5. Agent 进入在等你后，手机收到通知，文字符合规则。同一个 Agent 再次进入在等你时，新通知替换旧的。重启 Dispatcher 或 herdr 之后，没有重复推送。
6. 点通知打开 herdr 页并选中这个 Agent，手机上直接是它的详情页。Agent 已经退出时，打开列表并提示。
7. 经托管 Web 使用时，以上行为都一样。

## Tech Design

跨期的决定（Dispatcher 只转发、设备级消息、`(deviceId, paneId)` 标识、默认关闭、版本号）写在总 plan 的 Tech Design 里，这里不重复。herdr 接口的实测事实见 [11-04 调研](../../notes/2026-11-04-herdr-integration-research.md)。

### 现状

**herdr 那边**（证据在 `tmp/2026-11-04-herdr-research/`，不进 git）：

- **socket**：`~/.config/herdr/herdr.sock`，换行分隔的 JSON。
  - 请求 `{"id","method","params"}`，没有参数也要传 `{}`。
  - 成功 `{"id","result":{"type":…}}`，失败 `{"id","error":{"code","message"}}`。
  - 一条连接只回答一个请求。订阅的连接例外，会一直开着推送。
  - 客户端的写法见 `herdr-client.mjs`。
- **socket 路径的优先级**：先看 CLI 的 `--session <name>`，再看 `HERDR_SOCKET_PATH`、`HERDR_SESSION`，最后是默认路径。herdr 会给每个 pane 里的进程设上 `HERDR_*`，所以从 pane 里启动的 Dispatcher 会继承这些变量。
- **`ping`** 返回 `{type:"pong", version, protocol, capabilities}`。
  - `capabilities` 是一组布尔开关，不是方法列表，判断不了某个方法支不支持。
  - socket 上没有"server 是旧进程"的信号。它只出现在 `herdr status` 的输出里，表现为磁盘上的二进制版本比正在运行的 server 新。
- **`session.snapshot`** 返回 `{snapshot:{version, protocol, workspaces[], tabs[], panes[], layouts[], agents[]}}`：
  - workspace：`{workspace_id, number, label}`。`number` 就是它在 herdr 里的位置。
  - tab：`{tab_id, workspace_id, number, label}`。`number` 是全局计数，不是位置。
  - agent：一定有 `pane_id, workspace_id, tab_id, agent_status`。实测还有 `agent`（种类，字符串，没有枚举）、`state_change_seq`、`completion_seq`（工作中时没有）、`name`（只有用 `agent.start` 启动的才有，40 个里有 22 个）、`cwd`、`terminal_title_stripped`。
  - `agent_status` 的取值是 `idle | working | blocked | done | unknown`。
- **`events.subscribe`**：
  - `pane.agent_status_changed` 必须按 pane 订阅。请求里有一个 pane 不存在，整个请求就被拒绝，连接也被关掉。
  - 生命周期事件可以全局订阅，不带 pane：`pane.created/closed/exited/agent_detected/updated`、`workspace.renamed/moved/reordered/closed/created`、`tab.created/closed/renamed/moved`。
  - 两种可以放在同一个请求里。
  - 状态事件的 `data` 里没有 `state_change_seq`。
  - 断档时返回一个 `code:"events_lost"` 的错误，然后关闭连接。
  - 实测关掉一个 tab 后，1 秒内没有收到 `pane_closed`。
- **耗时**：每次调用固定约 100 ms。

**Vibench 这边**：

- **协议**：设备级消息的先例是 `claude.guard`。
  - schema 在 `packages/protocol/src/messages.ts` 的 `claudeGuardMessageSchema`，`dispatcherMessageSchema` 是 `z.union`。
  - hello 里可选的能力信息有先例：`claude:{path,version}`。
  - `PROTOCOL_VERSION` 在 `packages/protocol/src/common.ts`，现在是 12。
  - 示例消息在 `packages/protocol/fixtures/valid/`，`test/fixtures.ts` 会逐个加载。
- **Dispatcher**：
  - `src/dispatcher.ts` 的构造函数里，`ready` 回调会重发 guard，`hello()` 组 hello。
  - `run()` 里挂了 `guard.onChange`，`shutdown()` 负责收尾。
  - `Connection.send` 在没连上时直接返回 false，不排队（`src/connection.ts`）。
  - 配置在 `src/config.ts` 的 `KEYS` 和 `loadConfig`，环境变量优先于 TOML；布尔值的写法参照 `parseAutoUpdate`。
- **Server**：
  - 网关在 `src/gateway/gateway.ts`。`GatewayHooks` 里有 `onClaudeGuard`，`handle()` 按 `kind` 分发消息。
  - 接线在 `src/runtime.ts` 的 `hooks`。
  - 设备在 `src/domain/devices.ts`：`recordHello`、`recordGuard`、`recordDisconnect`，以及 `publish` 推出的 `device.updated`。设备视图在 `src/domain/views.ts` 的 `toDeviceView`。
  - 推送在 `src/domain/push.ts`：`attach(bus)` 只看 `issue.updated`；`consider` 用库里的 `attentionPushedSince` 去重；`deliver` 负责发送；`pushTopic` 按 Issue 生成 topic。
  - 推送的内容类型是 `packages/http/src/push.ts` 的 `PushNoticeContent`，信封和 3000 字节的上限在 `packages/connection/src/push.ts`，示例在 `packages/connection/fixtures/push.ts`。
  - 推送事件的类型是 `packages/http/src/stream.ts` 的 `PushEvent`，`/api/stream` 在 `src/http/app.ts`。
- **Web**：
  - 页面的两级结构可以照 `IssuePage`（`useMediaQuery(SESSION_BESIDE)`，宽屏两栏）加 `IssueSessionPage`（手机的第二级，≥1024px 时 `Navigate` 回第一级）的写法。
  - 导航：`components/app-header.tsx` 的 `PageNav`、`AccountMenu`（手机是 `PhoneMenu` 的 Sheet，Workbench 是 `DropMenu` 变体）。数字徽标的样式参照 `features/workbench/Sidebar.tsx` 里的计数。
  - 数据：推送事件进缓存只经 `lib/sync.ts` 的 `applyPush`；重连之后 `afterReady` 会让所有不是推送维护的查询失效。
  - 点通知：`lib/push-notice.ts` 的 `contentDisplay` 决定标题、正文、`tag` 和路径；`lib/notice-intent.ts` 的 `targetOf`、`noticeEntryUrl`、`readNoticeEntry`、`noticeRoute` 只放行白名单里的目标，现在只有 account 和 `/issues/:id`。
  - Storybook 的假 Server 是 `src/storybook/fake-server.ts`，按领域拆在 `fake-server/*.ts`。

### 方案

1. **Dispatcher：事件只是触发，以快照为准**。
   - 桥开两条订阅连接：一条全局，订阅生命周期事件；一条按 pane，订阅当前每个 Agent pane 的状态。
   - 收到任何事件后，等 250 ms 合并，然后取一次 `session.snapshot`，整理成协议的形状。和上一次发出的不同，才发一条 `herdr.state`。另外每 30 秒无条件取一次快照，用来补上漏掉的关闭事件。
   - 理由有三：状态事件不带 `state_change_seq`；两种事件的信封格式不一样；关闭事件实测可能不来。以快照为准，就不用解析事件的内容，也不怕漏事件。代价是每次变化多一次约 100 ms 的调用，可以接受。
   - 被否决的做法：解析事件、在本地合并出状态。要处理的格式和漏事件的情况太多。
2. **`herdr.state` 每次都是整份**。
   - 一条消息带上 herdr 的连接情况，以及全部 workspace、tab 和 Agent。40 个 Agent 大约 10 KB，走的是本机的 WS。
   - Server 拿它和内存里的上一份比较，算出变化。Dispatcher 不比较，只是不重发完全相同的一份。
   - 状态、种类这些字段在协议里都是任意字符串，由 Server 归一化。这样 herdr 新加一种状态时，不会因为 zod 校验失败而断开 Dispatcher 的连接。
3. **准入**：
   - 二进制：`herdr_path` 配置项，默认 `~/.local/bin/herdr`，没有就从 PATH 找。运行 `herdr --version`，拿到二进制的版本。
   - socket：`ping` 拿到协议号和 server 的版本。再调一次 `session.snapshot` 并订阅成功，才算接上。
   - 任何一步失败都上报 `unavailable` 加原因码，不维护版本白名单。
   - "server 是旧进程"由 Server 判断：二进制的版本比 server 的新。Dispatcher 只上报两个原始的版本号。
4. **Server：内存目录，库里只存 herdr 的连接情况**。
   - 新增 `HerdrDirectory`，按设备存最近一份快照，以及每个 Agent 的 `statusSince`、`blockedSince`。
   - `devices` 表加一列 `herdr`，存最近一次的连接情况，也就是"接过 herdr"。
   - 设备断线时保留内存里的 Agent，只在视图里隐藏。这样重连后的快照能和断线前的比较，不会把同一次在等你再推一遍。
5. **推送规则**：
   - Agent 的状态从别的变成 `blocked`，或者仍是 `blocked` 但 `state_change_seq` 变了，就推送。
   - Server 进程启动后，每台设备的第一份快照只作为基线，不推送。这样部署或重启 Server 时，正在等的 Agent 不会再响一遍；代价是 Server 停机那几秒里新进入在等你的，会漏推。
   - 通知按 pane 生成 topic 和 `tag`，新的替换旧的。
   - 第二期加上"正在接管就不推"的判断：`HerdrPush` 留一个 `suppress(deviceId, paneId)` 的口子，本期它总是返回 false。
6. **Web 的数据**：
   - `GET /api/herdr` 返回每台接 herdr 的设备的视图。之后靠推送事件 `herdr.updated`（一台设备的整份视图）更新。
   - 视图带 `revision`：每台设备一个递增的数，用 Server 启动时的毫秒时间作为起点，所以 Server 重启后仍然递增。缓存按"`revision` 大的胜出"合并，符合 `kb/docs/web/data.md` 里"新的覆盖旧的"规则。
   - 是否显示 herdr 入口，看设备列表里有没有设备的 `herdr` 不为 null。设备列表本来就常驻缓存。

### 数据变动

**协议（v13，`packages/protocol/src/herdr.ts`，新文件）**：

```ts
herdrStatusSchema = z.object({
  state: z.enum(['connected', 'unavailable']),
  /** unavailable 时：not_installed | not_running | unsupported | error，以及原文 */
  reason: z.string().optional(), detail: z.string().optional(),
  serverVersion: z.string().optional(),   // ping.version
  binaryVersion: z.string().optional(),   // herdr --version
  protocol: z.number().int().optional(),  // ping.protocol
});
herdrAgentSchema = z.object({
  paneId, workspaceId, tabId: z.string().min(1),
  agent: z.string(),            // 种类，原样
  status: z.string(),           // 原样，Server 归一化
  name, title, cwd: z.string().optional(),
  stateChangeSeq, completionSeq: z.number().int().optional(),
  size: z.object({ cols, rows }).optional(),   // 第二期用，本期不填
});
herdrStateMessageSchema = z.object({
  kind: z.literal('herdr.state'),
  status: herdrStatusSchema,
  workspaces: z.array({ id, number, label }),
  tabs: z.array({ id, workspaceId, label }),
  agents: z.array(herdrAgentSchema),   // unavailable 时为空
});
```

- hello 加可选的 `herdr: herdrStatusSchema`：配置里打开了才有，没打开就没有这个字段。
- `herdr.state` 加进 `dispatcherMessageSchema`。
- `PROTOCOL_VERSION` 改成 13，注释写"herdr status in hello and herdr.state"。
- 示例消息：`valid/hello.herdr.json`、`valid/herdr.state.json`（两个 workspace、一个 blocked 的 Claude、一个 working 的 Codex、一个状态是 `future_status` 的 Agent）、`valid/herdr.state.unavailable.json`；`invalid/` 下加缺 `paneId` 的一份。
- 改完运行 `pnpm gen:schema`。

**Dispatcher 配置**：

| TOML | 环境变量 | 默认 | 说明 |
|---|---|---|---|
| `herdr` | `VIBENCH_HERDR` | `false` | 接不接 herdr |
| `herdr_path` | `VIBENCH_HERDR_PATH` | `~/.local/bin/herdr`，没有就从 PATH 找 | 二进制 |
| `herdr_session` | `VIBENCH_HERDR_SESSION` | 不设，即默认 session | 只给验收用。设了就连 `~/.config/herdr/sessions/<name>/herdr.sock`，CLI 加 `--session <name>` |

- socket 路径一律由配置算出，不读继承来的 `HERDR_*`。将来启动 herdr 子进程时，也会把 `HERDR_*` 去掉，再显式传入。
- `dispatcher.example.toml` 里加上这三项。
- live：`deploy/live.ts` 的 `configKeys` 白名单加 `VIBENCH_HERDR`，`configure()` 在 `live.env` 里有它时写 `herdr = true`。

**Server 的库**：

- `devices` 表加 `herdr` 列，text JSON，可以为 null。存 `{ state, reason, detail, serverVersion, binaryVersion, reportedAt }`。
  - hello 里带了 `herdr`，或者收到 `herdr.state` 时，如果连接情况变了，就写入。
  - hello 里没带 `herdr`，就写 null。
- 迁移只有一句 `ALTER TABLE devices ADD COLUMN herdr text`。按 `apps/server/AGENTS.md`「迁移」，先对拷贝生成和演练，再放进 `drizzle/`。

**HTTP（`packages/http`，两期合并发布使用 `API_VERSION` 17；16 已由权限请求功能发布）**：

```ts
Device.herdr: { state: 'connected' | 'unavailable'; reason: string | null; serverVersion: string | null; serverStale: boolean } | null
HerdrStatusValue = 'blocked' | 'done' | 'working' | 'idle' | 'unknown'
HerdrAgentView = { paneId; workspaceId; tabId; kind: string; name: string | null; title: string | null;
  cwd: string | null; status: HerdrStatusValue; statusSince: string; blockedSince: string | null }
HerdrDeviceView = { deviceId; deviceName; online: boolean; status: Device['herdr'];
  revision: number; workspaces: { id; number; label }[]; tabs: { id; workspaceId; label }[];
  agents: HerdrAgentView[] }   // 离线时 agents 为 []
GET /api/herdr → { devices: HerdrDeviceView[] }   // 只含 herdr 不为 null 的设备
PushEvent += { type: 'herdr.updated'; device: HerdrDeviceView }
PushNoticeContent += { kind: 'herdr'; device: { id; name }; showDevice: boolean;
  agent: { paneId; kind; name: string | null; workspace: string; tab: string } }
```

- `apps/server/src/http/api-contract.ts` 的 `API_ROUTES` 加 `/api/herdr`，然后运行 `pnpm api:contract --record --base HEAD`。
- `packages/connection/fixtures/push.ts` 加一份 herdr 信封。
- 设备被移除时，不另发 herdr 事件：Web 收到移除设备的 `device.updated` 后，自己把这台设备的 herdr 视图清掉。

### 逻辑变动

**packages/protocol**：按上面的数据变动，先改 fixtures 和测试（`test/herdr.test.ts`：未知的状态能通过、缺字段被拒绝），再写 zod。这部分单独提交，提交说明写明是为了 herdr 第一期。

**apps/dispatcher**：

- `src/herdr/socket.ts`：
  - `request(socketPath, method, params, timeoutMs = 5000)`：一个请求开一条连接，读到一行就关闭；返回 `result`，`error` 时抛出带 `code` 的错误。
  - `subscribe(socketPath, subscriptions, onEvent, onEnd)`：开一条长连接，确认收到 `subscription_started` 之后，把每一行交给 `onEvent`；`onEnd` 带上结束的原因（`events_lost`、拒绝、断开）。
  - 用 Bun 的 `Bun.connect({ unix })`。
- `src/herdr/normalize.ts`：一个纯函数，把 snapshot 整理成 `herdr.state` 的 `workspaces`、`tabs`、`agents`。workspace 按 `number` 排序。只搬字段，不判断。
- `src/herdr/bridge.ts`，`HerdrBridge`：
  - 对外接口：`start()`、`stop()`、`status`、`latest`（最近一份 `herdr.state`）、`onChange`。
  - 生命周期：先准入，再取快照，然后开两条订阅。连接断开，或者收到 `events_lost`，状态就改为 `unavailable`（`not_running`），按 1、2、4…30 秒退避重连。
  - pane 集合变了（快照里 Agent 的 pane 增减），就重开按 pane 的那条订阅。订阅被拒绝（pane 已经不存在）时，重取快照再试。
  - 快照合并：250 ms 的去抖，30 秒一次兜底。
  - 跟 Server 的连接断着时，`onChange` 照常调用：`Connection.send` 返回 false 就算丢了，连上之后 `ready` 会补发 `latest`。
- `src/dispatcher.ts`：
  - `config.herdr` 为真时，创建 bridge。
  - `hello()` 带上 `herdr: bridge.status`；`ready` 里在 `claude.guard` 之后发一次 `bridge.latest`。
  - `run()` 里 `bridge.start()`，并把 `onChange` 接到 `connection.send`；`shutdown()` 里 `bridge.stop()`。
- `src/config.ts`：新增三项配置，写法照 `auto_update`。

**apps/server**：

- `src/gateway/gateway.ts`：`GatewayHooks` 加 `onHerdrState?(deviceId, message)`，`handle()` 里把 `herdr.state` 交给它。hello 里的 `herdr` 照原样经 `onHello` 传过去。
- `src/domain/herdr.ts`，新文件，`HerdrDirectory`：
  - `recordHello(deviceId, status | undefined)`：没有 status，就清掉这台设备，写库为 null。
  - `recordState(deviceId, message)`：
    - 归一化：不认识的状态记为 `unknown`。
    - 比较前后两份：新出现的、消失的、状态变了的 Agent，各自更新 `statusSince`；进入 `blocked` 时记下 `blockedSince`，离开时清掉。
    - 发出"进入在等你"的通知（基线规则见「方案」第 5 条）。
    - `revision` 加一，发布 `herdr.updated`。
    - 连接情况变了，就经 `DeviceService.recordHerdr` 写库，并发出 `device.updated`。
  - `disconnect(deviceId)`：保留内存，视图里 `online` 为 false，`revision` 加一并发布。
  - `remove(deviceId)`：设备被移除时调用。
  - `list()`、`view(deviceId)`，以及第二期用的 `agent(deviceId, paneId)`。
  - 归一化后的状态显示什么，由 Web 决定；Server 只给 `HerdrStatusValue`。
- `src/domain/devices.ts`：
  - `recordHerdr(deviceId, status | null)`，从状态里算出 `serverStale`。
  - `serverStale` 的算法：两个版本都能按 semver 解析，并且 `binaryVersion > serverVersion`。只用于提示。
  - `toDeviceView` 带上 `herdr`。
- `src/domain/push.ts`：
  - 新方法 `notifyHerdr(notice)`，复用 `deliver` 给所有当前有效的订阅发送。
  - `pushTopic` 的第三个参数改名为 `key`。Issue 继续传 `issueId`；herdr 传 `herdr:<deviceId>:<paneId>`，把它哈希成 topic。
  - 名字、workspace、tab 都用 `short()` 截断，保证不超出 3000 字节。
- `src/runtime.ts`：
  - `onHello` 里调 `herdr.recordHello`；`onHerdrState` 接到 `herdr.recordState`。
  - `onDisconnect` 里加上 `herdr.disconnect`；移除设备的地方加上 `herdr.remove`。
  - `HerdrDirectory` 的"进入在等你"接到 `push.notifyHerdr`。
- `src/http/app.ts`：`GET /api/herdr`，要登录，返回 `{ devices: directory.list() }`。

**apps/web**：

- `src/app/paths.ts`：`herdr(selection?)` 生成 `/herdr` 或 `/herdr?device=&pane=`；`herdrAgent(deviceId, paneId)` 生成 `/herdr/:deviceId/:paneId`，pane id 里有 `:`，要 `encodeURIComponent`。
- `src/app/routes.tsx`：
  - `HerdrPage`：≥1024px 两栏，左边列表，右边详情，选中的 Agent 放在 query 里；更窄时只有列表。
  - `HerdrAgentPage`：手机的第二级；≥1024px 时 `Navigate` 到 `paths.herdr({device, pane})`。
  - 通知统一指向 `herdrAgent`。
- 数据：
  - `lib/api/client.ts` 加 `herdr()`；`lib/query-keys.ts` 加 `herdr`。
  - `app/queries.ts` 加 `useHerdr()`，只在有设备的 `herdr` 不为 null 时启用。
  - `lib/sync.ts`：`applyPush` 加 `herdr.updated`，调 `storeHerdr`（按 `revision` 合并，替换这台设备的视图）。移除设备的 `device.updated` 到来时，删掉这台设备的 herdr 视图。
- `src/features/herdr/`：
  - `group.ts`：纯函数。按 PRD 的规则把 `HerdrDeviceView[]` 分组排序（在等你一组，其余按 workspace），算出在等你的个数。显示名的回退顺序是 `name`、`title`、tab 名。
  - `labels.ts`：状态的显示名（在等你、已完成、工作中、空闲、未知）和种类的显示名（`claude` 显示 Claude、`codex` 显示 Codex，其余原样）。
  - `AgentList.tsx`、`AgentRow.tsx`、`AgentDetail.tsx`（本期显示基本信息和"回到电脑上的 herdr 里处理"）、`HerdrEntry.tsx`（导航按钮加徽标）。
- 导航：
  - `PageNav` 加 herdr 按钮，只在有 herdr 设备时出现，带在等你的数字。
  - `AccountMenu` 的手机菜单和 Workbench 的下拉菜单各加一行。
  - 手机上菜单按钮右上角显示同一个数字，徽标的样式参照 `Sidebar.tsx` 的计数。
- 设备页 `pages/DevicePage.tsx`：加一行 herdr，显示版本、"待重启"或不可用的原因。
- 通知：
  - `lib/push-notice.ts` 的 `contentDisplay` 加 `herdr`：标题是`<名字> 在等你`，正文是`[设备 · ]workspace · tab`，`tag` 是 `vibench:<scope>:herdr:<deviceId>:<paneId>`，`renotify: true`，路径是 `paths.herdrAgent`。
  - 加上 id 校验，`[A-Za-z0-9:_-]{1,64}`。
  - `lib/notice-intent.ts` 的 `NoticeTarget`、`noticeEntryUrl`、`readNoticeEntry`、`targetOf`、`noticeRoute` 都加上 herdr 目标。
  - `NoticePage` 里写着"Issue"的那段文字，改成不指明种类。
- Storybook：`src/storybook/fake-server/herdr.ts`（`herdrCalls`），场景数据放在 `src/storybook/data/herdr-*.json`。

### 实施步骤

- [x] 协议：先写 fixtures 和测试，再写 `herdr.ts` 的 zod，升 `PROTOCOL_VERSION` 到 13，运行 `pnpm gen:schema`。单独提交。
- [x] Dispatcher：`test/support/fake-herdr.ts`（临时目录里的 Unix socket，按脚本回答 `ping`、`session.snapshot`、`events.subscribe`，可以推事件、拒绝订阅、断开），然后先写 `test/herdr-bridge.test.ts`，再实现 socket、normalize、bridge 和配置，接进 `dispatcher.ts`。
- [x] `packages/http` 的类型、`packages/connection` 的推送示例。单独提交；两期合并发布时统一为 `API_VERSION` 17，保留 master 已发布的 16 历史。
- [x] Server：
  - 加列和迁移（先在拷贝上演练）；
  - 假 Dispatcher（`test/support/fake-dispatcher.ts`）能发 `herdr.state`；
  - 先写 `test/herdr.test.ts`（目录、推送规则、接口），再实现目录、设备、推送、网关和接口；
  - 运行 `pnpm api:contract --record --base HEAD`。
- [x] Web：
  - 先写 `group.ts`、`sync.ts`、`push-notice.ts`、`notice-intent.ts` 的逻辑测试，再实现；
  - 写页面、导航和设备页；
  - 补故事和断言。
- [x] 部署：`deploy/live.ts` 和 `kb/docs/deployment.md`。e2e 的 `stack.ts` 加 `--herdr-session <name>`，转成 Dispatcher 的 `VIBENCH_HERDR=true` 和 `VIBENCH_HERDR_SESSION`（Dispatcher 只认 `true`/`false`）。
- [x] 文档：总 plan「各期都要更新的文档」表里第一期那一列。
- [x] 在 stack 里用命名 session 走查（见下文），合并，部署到 live，打开 `VIBENCH_HERDR`。（2026-11-06 stack 走查通过，1416ac80；两期合并提交 db5ad2ab 已发布到 live 和托管 Web，API 17、协议 14，开关为 true；发布记录（私有归档 2026-11-06-herdr-live-hosted-release.md））
- [ ] 用户用手机确认列表、通知和通知落点；见 `kb/next-up.md`「herdr 两期部署到 live 之后」。

### 测试与验证

| 验收标准 | 自动测试 | 实机 |
|---|---|---|
| 1 设备页的 herdr 情况 | Dispatcher：准入的各种失败（没有二进制、socket 不存在、snapshot 报错）上报对应原因码；Server：`recordHerdr` 和 `serverStale` 的判断；故事：`DevicePage` 的已接上、待重启、不可用 | stack：先不启动命名 session，再启动 |
| 2 入口和数字 | 故事：`PageNav` 和手机菜单在有、无 herdr 设备时的样子，数字和在等你的个数一致 | — |
| 3 分组、排序、实时 | `group.ts` 的单元测试，覆盖每一条规则；Dispatcher：状态事件经过去抖后发出新的 `herdr.state`，完全相同的快照不重发；Server：`herdr.updated` 带递增的 `revision`；Web：`sync` 按 `revision` 合并 | stack：在命名 session 里启动 Claude，状态变化几秒内出现在页面上 |
| 4 增减与离线 | Dispatcher：pane 集合变化时重开订阅，订阅被拒绝时重取快照，herdr 断开后再回来；Server：断线时视图是离线、不带 Agent；故事：离线、herdr 不可用、空列表 | stack：关掉 tab，`stop` 掉 Dispatcher |
| 5 推送与去重 | Server：进入在等你推一次；仍在等、seq 不变时，重连后不推；seq 变了再推；基线快照不推；topic 和 `tag` 按 pane 区分；内容不超过预算 | live：用户在手机上确认 |
| 6 点通知 | `push-notice`、`notice-intent`、`sw-handlers` 的测试覆盖 herdr 目标；故事：`HerdrAgentPage` 的选中和"已经退出" | live |
| 7 托管 Web | 接口和事件都走现有的隧道，没有新的传输路径 | live：用户用 iPhone 主屏幕 App 走一遍 |

**stack 里的实机走查**（写进 `kb/docs/acceptance.md`）：

1. 在本轮的 tmp 目录里，用脚本在一个 PTY 里启动 `herdr --session vb-accept-<日期>` 作为 TUI 客户端，去掉环境里的 `HERDR_*`。照 `tmp/2026-11-06-herdweb/probe/dual-client.py` 的做法，它会自动拉起一个独立的 0.9.5 server。
2. `pnpm stack --herdr-session vb-accept-<日期>` 启动。
3. 用 `herdr --session … agent start claude` 开一个 Claude，让它用 AskUserQuestion 提问。
4. 在 agent-browser 里看列表、数字和详情。
5. 推送用 Server 日志核对，确认发出了一次。
6. 结束时经 socket 的 `server.stop` 停掉这个命名 session，再删掉它的目录。

用户正在用的默认 session 全程不碰。

### 风险与待定

- **全局生命周期订阅是否真的不需要 pane**：schema 和一次实测都支持这一点，但没有长时间跑过。实现时，假 herdr 的行为要以真实 herdr 为准：第一步先用命名 session 实测一次订阅和快照，存下样本作为 normalize 测试的输入（去掉路径里的用户名）。
- **`herdr --version` 的输出格式**：实测是 `herdr 0.9.5`。解析不了时 `binaryVersion` 不填，`serverStale` 为 false，不报错。
- **Server 重启时漏推**：基线规则会让 Server 停机期间新进入在等你的 Agent 不推送。部署只停几秒，可以接受。如果用户在意，再改成把"已推送的 seq"存进库。
- **Agent 的名字**：一半的 Agent 没有 `name`，按 `title`、tab 名回退。实际显示效果要在 live 的真实数据里看一眼。
