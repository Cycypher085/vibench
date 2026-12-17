---
created: 2026-11-15
tags:
  - dispatcher
  - server
  - web
  - protocol
  - device
  - monitoring
---

# 二期：设备页显示进程、资源占用和变化曲线

总 plan 见 [index.md](index.md)。依赖一期 [idle-reclaim.md](idle-reclaim.md)：手动「释放」用的是一期的释放。

## PRD

### 背景

设备页现在只有「N 个会话在运行」，它是数据库里状态为运行中的会话数，不是设备上真实的进程。想知道一台设备上到底有几个 Agent 进程、各占多少内存、跑了多久、有没有漏掉没收的，只能 ssh 上去用 `ps` 查。长时间多任务运行之后有没有进程堆积，页面上回答不了。

漏掉没收的进程确实可能出现：Dispatcher 被强制结束后，Agent 如果先于新的 Dispatcher 退出，它启动的后台命令和 MCP server 就没人收。

### 目标

打开设备详情页，就能看到这台设备上 Dispatcher 管的每个进程和它占的资源、近期的变化趋势，并能处理空闲的和漏掉的进程。

### 功能与交互

**设备详情页的「进程」区块**，放在现有的状态信息下面、Agent 列表上面。

*摘要*，一行：

- Agent 进程：N 个，合计内存；
- Dispatcher 自己：内存、已运行多久；
- 整机：内存已用和总量、内存压力（正常 / 警告 / 严重）、负载（1 分钟平均）和核数、磁盘剩余。macOS 会把空闲内存拿去做缓存和压缩，「已用」常年接近用满，要不要紧看的是内存压力。

*进程清单*，每行一条有进程的会话，按内存从大到小：

| 列 | 内容 |
|---|---|
| 会话 | 项目、Issue 序号和标题、会话序号和角色；点了进这条会话 |
| Agent | claude 或 codex |
| 状态 | 工作中，或者空闲了多久（在等你回答、在等你审阅、等你回复） |
| 已运行 | 这个进程启动了多久 |
| 内存 | 进程和它名下所有子进程的合计 |
| CPU | 同上，最近一次采样的占用 |
| 子进程 | 名下有几个进程（后台命令、MCP server 等） |

- 空闲的行有【释放】：释放进程，会话进入暂停连接，效果和空闲超时释放一样。工作中的行没有这个按钮，要打断它去会话里打断。
- 手机上每行排成两行：第一行会话和状态，第二行其余几项。

*不属于任何会话的进程*，只在有的时候显示，排在清单下面：

- 两类：Agent 进程还在设备上，但 Server 上它的会话已经不是活着的；以及已经退出的 Agent 留下的子进程。
- 每行显示进程号、命令（截断）、已运行多久、内存，有【结束】；多于一条时另有【全部结束】。结束前确认一次。
- 区块标题带数量，用警示色。

**变化曲线**，在进程清单下面，两张图，共用一个时间范围切换（24 小时 / 7 天，默认 24 小时）：

- **会话进程数**：这台设备上 Agent 进程的数量，分成工作中和空闲两层叠在一起。
- **机器负载**：1 分钟平均负载，带一条核数的参考线。

另加一张 **Agent 内存**（Agent 进程合计占用的内存）：进程数相同时内存可以差几倍，光看数量看不出占用。

- 鼠标悬停或手指按住，显示那个时刻的数值。
- 设备离线、Dispatcher 没在运行的时段，曲线断开，不连线、不补零。
- 数据保留 7 天。

**刷新**：页面开着时，摘要和清单约每 30 秒更新一次，显示「更新于 N 秒前」。曲线每分钟多一个点。

**设备列表页**：每台设备原来的「N 个会话在运行」改成「N 个进程 · X GB」；有不属于任何会话的进程时，后面加一个警示的「M 个未归属」。

**空状态和异常**：

- 没有进程：清单的位置写「没有 Agent 进程在运行」，摘要照常显示。
- 设备离线：显示最后一次采样的时间，清单和摘要置灰，【释放】【结束】不可用；曲线照常显示历史。
- 设备刚连上、还没收到第一次采样：清单的位置写「等待第一次采样」。
- 刚接入、还没有历史：曲线的位置写「数据收集中」。

**Dispatcher 被强制结束之后**：重新启动时，除了现在会清掉的还活着的 Agent 进程，也把已经退出的 Agent 留下的子进程收掉。清不掉的会出现在「不属于任何会话的进程」里。

### 不做的事

- 不做告警：内存高、进程多、负载高都只显示，不推送、不进待关注。
- 不显示你在终端和 herdr 里自己开的 claude、codex。
- 不做单独的监控页，不做跨设备的汇总图。
- 不显示每个进程各自的历史曲线，只有设备一级的三张图。
- 不保留 7 天以前的数据。
- 进程清单里不提供停止工作中会话的操作。

### 验收标准

1. 设备上有 3 条会话的进程在运行：清单显示 3 行，各行的进程数、内存和在设备上用 `ps` 查到的对得上。
2. 一条会话空闲，点【释放】：进程退出，这一行从清单消失，会话显示暂停连接；回复后会话恢复，清单里重新出现。
3. 工作中的行没有【释放】。
4. 强制结束 Dispatcher，让一个 Agent 留下的后台命令成为没人管的进程：Dispatcher 重启后它被收掉。
5. 一个 Agent 进程还在设备上、但 Server 上它的会话已经不是活着的：它出现在「不属于任何会话的进程」里，点【结束】后进程退出、这一行消失。
6. 运行一段时间后，三张图在 24 小时和 7 天两个范围下都有数据；启动、结束几条会话后，会话进程数的曲线跟着变。
7. 停掉 Dispatcher 几分钟再启动：这几分钟曲线是断开的。
8. 设备离线时：清单置灰并写明最后采样时间，操作不可用。
9. 设备列表页显示「N 个进程 · X GB」。
10. 手机宽度下，进程区块和三张图都能完整看到、不横向溢出。

## Tech Design

### 现状

**协议**（`packages/protocol`）

- Dispatcher 能发的消息在 `src/messages.ts` 的 `dispatcherMessageSchema`：hello、命令结果、会话事件、`claude.guard`、`herdr.state`、herdr 终端的两种。没有周期上报，没有 pid、CPU、内存。`PROTOCOL_VERSION` 是 17（`src/common.ts`）。
- `herdr.state`（`src/herdr.ts` 的 `herdrStateMessageSchema`）是一份完整、可替换的快照，不带 seq、不落盘、不需要确认，和监控快照性质相同。
- Server 的网关（`apps/server/src/gateway/gateway.ts` 的 `receive`）对解析不了的非事件帧以 4400 断开，所以加一种消息必须加版本；版本不一致走 4426，Dispatcher 自动升级或退出（`kb/docs/dispatcher-protocol.md`「兼容规则」）。
- 示例消息的文件名第一段决定方向，表在 `test/fixtures.ts` 的 `DIRECTION_BY_KIND`。

**Dispatcher**（`apps/dispatcher`，只支持 macOS arm64）

- Agent 进程都用 `detached: true` 启动，各自一个进程组：Claude 在 `src/agents/claude/process.ts` 的 `spawnClaude`，`ClaudeProcessGroup` 对 `-pid` 发信号；Codex 在 `src/agents/codex/transport.ts`，`signalGroup` 同理。探测进程（`claude --version`、`agent.inspect`、Codex 账号检查）走同样的启动函数，不属于任何会话。
- 会话的 pid：驱动发 `spawned`，`SessionManager.recordDriverEvent` 交给 `EventLog.spawned`，存在内存的 `SessionLog.pid` 和磁盘的 `{t:'pid'}` 行（`src/event-store.ts`）。没有记 pgid 和启动时间，也没有对外读 pid 的方法（只有重启时填的 `EventLog.orphans`）。
- 启动时的清理在 `src/orphans.ts` 的 `reapOrphans`，`Dispatcher.run()` 在连接 Server 之前调用。它有两个洞：
  - 记录的 pid 已经不在时直接跳过，组里剩下的进程没人收；
  - 后代只按 ppid 往下找（`descendants`），中间进程退出、被 1 号进程收养的孙进程找不到。
- `EventLog.restore` 在清理开始之前就把 pid 从磁盘删掉了，清理中途再被结束，下次启动找不到这些进程。
- 认领进程的现成写法是 `recordHerdrControl` / `reapHerdrOrphans`（`src/orphans.ts`）：每个进程在 `<state_dir>/herdr-controls/<pid>.json` 记一份，确认整组都没了才删。
- Claude 没有 Vibench 专有的命令行标记：`--permission-prompt-tool stdio` 是 Agent SDK 在设了 `canUseTool` 时自己加的。Codex 的 `service_name="vibench_dispatcher"` 是专有的，但 dev 和 live 的 Dispatcher 共用。所以「是不是这个 Dispatcher 启动的」不能靠命令行判断。
- 周期任务的写法看 `src/herdr/bridge.ts` 的 `HerdrBridge`：`DEFAULT_TIMING` 可以用 `Partial<Timing>` 覆盖，有 `latest` 和 `onChange`，离线时只更新 `latest`，连上后在 ready 回调里补发（`src/dispatcher.ts`）。测试注入很短的时间，不用假时钟（`test/herdr-bridge.test.ts`）。
- 全仓库只有 `orphans.ts` 的 `processTable` 调 `ps`（`ps -axo pid=,ppid=,command=`）。没有任何地方读负载、内存、磁盘。

**Server**（`apps/server`）

- `devices` 表（`src/db/schema.ts`）存 hello 的字段、`claudeGuard`、`herdr` 等；`runningSessions`（`src/domain/devices.ts`）是数据库里 `starting` / `running` 的会话数。
- herdr 的 Agent 列表只放内存：`src/domain/herdr.ts` 的 `HerdrDirectory`，接线在 `src/runtime.ts`（`onHerdrState`、`onDisconnect`）。
- 没有定期清理旧数据的任务。定时器的写法看 `SessionService.startBackgroundTicks`（`src/domain/sessions/service.ts`）：`setInterval` 加 `.unref()`，在 `runtime.ts` 启动。
- `device.updated` 推送没有节流，Web 每收到一次就让设备详情和所有 `project-devices` 查询失效（`apps/web/src/lib/sync.ts` 的 `storeDevice`）。
- Web 能调的只有打断（`POST /api/sessions/:sessionId/interrupt`），没有停止进程的接口；`SessionService.stopSession` 只给 owner socket 和 CLI 用。

**Web**（`apps/web`）

- 设备详情在 `src/pages/DevicePage.tsx` 的 `DeviceBody`：基本信息、`AgentList`、`CheckList`、访问授权、`RemoveDevice`。列表在 `src/pages/DevicesPage.tsx`。组件在 `src/features/devices/`。
- 没有图表库，也没有图表组件。`DESIGN.md` 没有图表一节，相关的规则是：含义不只靠色相表达、红色只表示危险、数字用等宽的表格数字、信息不能只放在 tooltip 里、不用渐变。
- 轮询的先例是 `src/app/queries.ts` 的 `useWorkbench`：`refetchInterval: 15000`、`refetchIntervalInBackground: false`。
- 设备页不是核心页面，没有故事（`kb/docs/storybook.md`）。假 Server 的设备接口在 `src/storybook/fake-server/devices.ts`。

### 方案

Dispatcher 每 30 秒采一次样，发一条新消息 `monitor.state`：它在本机 `state_dir` 里登记过、现在还有成员活着的每个进程组，加上自己和整机的几个数。Server 把最新一份放内存，每分钟往新表 `device_samples` 写一行，保留 7 天；进程清单、摘要、曲线各用一个 HTTP 接口给 Web，Web 在设备页轮询。哪个进程算「不属于任何会话」由 Server 判断。Dispatcher 启动时的清理改成按进程组收。

关键决策：

- **进程归属靠 `state_dir` 里的登记，不靠命令行标记**。Dispatcher 每启动一个 Agent 进程就在 `<state_dir>/agent-processes/<pid>.json` 记一份，整组都没了才删。这样 dev 和 live 互不相干，别的用 Agent SDK 的程序不会被当成自己的，探测进程也有记录。被否决：全机扫描带标记的进程——Claude 的标记不专有，会把别的程序的 claude 列出来甚至结束掉。
- **pid 复用靠启动时间防**。登记时记下进程的启动时间（`ps` 的 `lstart`），之后每次对账：这个 pid 还在但启动时间不同，就是被别的程序占用了，删记录、不碰进程。组长不在但还有 pgid 等于它的进程时，这些一定是原来那组的成员：进程组只要还有成员，它的编号就不会被分配给新进程。
- **加版本到 18，不做能力协商**。协议没有能力协商的机制（welcome 里没有能力字段），加消息只能加版本；版本不一致由现成的 4426 和自动升级处理。所以 Server 不会遇到「在线但不上报」的旧 Dispatcher，只会遇到「刚连上还没收到第一份」。
- **「不属于任何会话」由 Server 判断**（Dispatcher 不含业务逻辑）。Dispatcher 只报观测：每个进程组的会话 id（探测进程没有）和 `held`（这个 Dispatcher 现在是否还握着它）。Server 把会话 id 对到数据库：会话是 `starting` / `running` 的是清单里的一行，其余都算未归属。
- **结束未归属的进程分两条路**。Dispatcher 还握着的（会话在 Dispatcher 里活着，Server 那边已经不是）发现成的 `session.stop`；没人握着的发新命令 `process.end`。由 Server 按 `held` 选。
- **采样每 30 秒都发，不去重**。Server 靠它画曲线，去重会让稳定的时段看起来像断线。
- **历史存 SQLite，每设备每分钟一行**。7 天约 1 万行一台设备。被否决：只放内存——live 每次部署 Server 都重启，曲线就没了。
- **不走 `device.updated` 推送，Web 轮询**。这条推送会让所有 `project-devices` 查询失效，30 秒一次太吵。
- **图表手写 SVG，不加图表库**。三张图都是简单的折线和堆叠面积，手写能直接用 `DESIGN.md` 的颜色和字体；加依赖会让包变大，还要多跑托管检查。
- **CPU 用两次采样的累计 CPU 时间做差**。`ps` 的 `%cpu` 是进程一生的衰减平均，不是最近的占用。

### 数据变动

**协议**（`packages/protocol`，单独提交）：`PROTOCOL_VERSION` 17 → 18。

- 新消息 `monitor.state`（Dispatcher → Server），新文件 `src/monitor.ts`，并入 `dispatcherMessageSchema`：

  ```ts
  {
    kind: 'monitor.state',
    at: string,                 // 采样时间
    dispatcher: { pid, startedAt, rssBytes, pendingEventBytes },
    machine: { cpuCount, load1, load5, load15, memTotalBytes, memUsedBytes, memPressure: 'normal' | 'warn' | 'critical', diskTotalBytes, diskFreeBytes },
    processes: Array<{
      pid: number,              // 进程组的编号，也是当初组长的 pid
      startedAt: string,        // 组长的启动时间，和 pid 一起认一个进程组
      agent: 'claude' | 'codex',
      sessionId?: string,       // 探测进程没有
      held: boolean,            // 这个 Dispatcher 现在是否握着它
      leaderAlive: boolean,
      members: number,          // 组里活着的进程数
      rssBytes: number,         // 组内合计
      cpuPercent: number | null,// 组内合计，100 是一个核；第一次采样是 null
      command: string,          // 组长的命令行，组长不在时取最老的成员，截到 200 字
    }>,
  }
  ```

- 新命令 `process.end`（Server → Dispatcher）：`{ pid, startedAt }`，并入 `commandSchema` 和 `COMMAND_NAMES`。结果没有数据。新错误码 `process_not_found`（没有这份登记，或进程已经没了）、`process_held`（Dispatcher 还握着它，应该用 `session.stop`）。
- 示例消息：`fixtures/valid/monitor.state.json`、`monitor.state.empty.json`、`command.process.end.json`，`fixtures/invalid/` 各一个缺字段的；`DIRECTION_BY_KIND` 加 `monitor: 'dispatcher'`。先写示例和测试，再写 zod，再 `pnpm gen:schema`。

**Dispatcher 的 `state_dir`**：新目录 `agent-processes/`，每个进程组一个 `<pid>.json`：`{ pid, startedAt, agent, sessionId? }`，权限同 `herdr-controls/`。旧的 `{t:'pid'}` 行照旧读写，升级后第一次启动仍按它清一遍（见逻辑变动）。

**Server 数据库**：新表 `device_samples`，迁移照 `apps/server/AGENTS.md`「迁移」做（在主 checkout 里不能直接 `pnpm db:generate`）。

| 列 | 说明 |
|---|---|
| `deviceId` | 设备，删设备时一起删 |
| `at` | 取整到分钟的时间，和 `deviceId` 一起是主键 |
| `working`、`idle`、`unattributed` | 这一刻三类进程组的数量 |
| `agentRssBytes` | 清单里的进程组合计内存 |
| `load1`、`cpuCount` | 负载和核数 |
| `memUsedBytes`、`memTotalBytes` | 整机内存 |

同一分钟收到两份采样，后一份覆盖前一份。删超过 7 天的行是运行时的删除，不受迁移的行数检查约束。

**HTTP**（`packages/http`，单独提交；`API_VERSION` 46 → 47，更新 `api-contract.ts` 并 `pnpm api:contract --record --base HEAD`）：

- `Device` 加 `processes: { count: number; rssBytes: number; unattributed: number } | null`，没有采样时是 null。`runningSessions` 保留。
- `GET /api/devices/:id/monitor` → `{ monitor: DeviceMonitor | null }`：

  ```ts
  type DeviceMonitor = {
    at: string;
    stale: boolean;                       // 设备离线，这是最后一份
    dispatcher: { rssBytes: number; startedAt: string };
    machine: { cpuCount; load1; memTotalBytes; memUsedBytes; memPressure; diskTotalBytes; diskFreeBytes };
    processes: DeviceProcess[];           // 有活着的会话的
    unattributed: UnattributedProcess[];
  };
  type DeviceProcess = {
    pid; startedAt; agent; members; rssBytes; cpuPercent;
    session: { id; number; role; issueId; issueNumber; issueTitle; projectId; projectName };
    state: 'working' | 'idle';
    idleSince: string | null;
    waitingFor: 'question' | 'plan' | 'reply' | null;
  };
  type UnattributedProcess = { pid; startedAt; agent; members; rssBytes; command; reason: 'session_not_alive' | 'leftover' };
  ```

- `GET /api/devices/:id/monitor/history?range=24h|7d` → `{ bucketMs: number; points: MonitorPoint[] }`，`MonitorPoint = { at; working; idle; unattributed; agentRssBytes; load1; cpuCount }`。24 小时按 5 分钟一桶（288 点），7 天按 30 分钟一桶（336 点）；数量取桶内最大，负载和内存取平均；没有数据的桶不出现。
- `POST /api/sessions/:sessionId/release`：手动释放，调一期的 `SessionService.release(sessionId, 'manual')`，它在会话不能释放时已经抛 409 `session_not_idle`。
- `POST /api/devices/:id/processes/:pid/end`，body `{ startedAt }`：结束一个未归属的进程组。它已经不在未归属里返回 409 `process_not_unattributed`，设备离线返回现有的 `dispatcher_offline`。

### 逻辑变动

**Dispatcher**

- `src/orphans.ts`：
  - `processTable` 的 `ps` 加上 `pgid`、`lstart`、累计 CPU 时间（`time`）、`rss`，`ProcessInfo` 跟着加字段。`lstart` 里有空格，解析时按固定的五段取。
  - 新增 `recordAgentProcess(stateDir, { pid, agent, sessionId? })`：查出这个 pid 的启动时间，写 `agent-processes/<pid>.json`。
  - 新增 `readAgentProcesses(stateDir, table)`：读全部登记并和进程表对账，给出每份登记现在的成员。pid 还在但启动时间不同的，删记录、不碰进程；整组都没了的，删记录。
  - `reapOrphans` 改成按登记收：对每份登记，握着它的 Dispatcher 已经不在了（组长在时 `ppid === 1`；组长不在时所有成员都算），对整组 SIGTERM，等 `graceMs`，再对剩下的 SIGKILL，确认整组没了才删记录。收的范围是「pgid 等于登记的 pid 的进程」加上它们按 ppid 找到的后代。
  - 升级后第一次启动 `agent-processes/` 还是空的：`EventLog.orphans` 里的 pid 照旧的规则（`isOrphanedAgent`）收一次。这段兼容留到下一个版本再删，在代码里写明。
- `src/agents/claude/process.ts`、`src/agents/codex/transport.ts`：进程启动后登记。两处都拿不到 `state_dir`，由调用方注入一个登记函数（和 `recordHerdrControl` 在 herdr 终端里的用法一致）；探测进程走同样的启动函数，一并登记，不带 `sessionId`。
- 新增 `src/monitor.ts` 的 `ProcessMonitor`，形状照 `HerdrBridge`（`Partial<Timing>`、`latest`、`onChange`）：
  - 每 `sampleMs`（默认 30000）读一次进程表，用 `readAgentProcesses` 得到各组的成员，算合计内存；CPU 用这次和上次的累计 CPU 时间做差，除以间隔。
  - `held`：会话还在 `SessionManager` 的运行表里，或者是正在跑的探测进程。给 `SessionManager` 加一个只读的方法，列出正在运行的会话 id 和 pid。
  - 探测进程在 `held` 时不放进 `processes`（它们活不过几十秒）；没人握着了才放进去。
  - 整机：负载和核数用 `os.loadavg()`、`os.cpus().length`；内存总量 `os.totalmem()`；已用 =（`sysctl vm.page_pageable_internal_count` − `vm.page_purgeable_count` + `vm_stat` 的 wired + 压缩器占用的页）× 页大小，也就是活动监视器的「App 内存 + 联动内存 + 已压缩」，不用 `os.freemem()`；内存压力读 `sysctl kern.memorystatus_vm_pressure_level`（1 正常、2 警告、4 严重）；磁盘用 `fs.statfsSync` 看 Vibench 根目录所在的卷。
  - Dispatcher 自己：`process.memoryUsage().rss`、启动时间、`state_dir/sessions` 下文件的总大小。
- `src/dispatcher.ts`：`run()` 里启动 `ProcessMonitor`，`onChange` 接 `connection.send`；ready 回调里补发 `latest`；`finally` 里停掉。`execute` 的 switch 加 `process.end`。
- `process.end` 的处理（放在 `src/commands/` 下）：找这份登记（pid 和 `startedAt` 都要对上），没有或整组已经没了回 `process_not_found`；`held` 回 `process_held`；否则按 `reapOrphans` 同样的方式结束整组并删记录。

**Server**

- `src/gateway/gateway.ts`：`GatewayHooks` 加 `onMonitorState`，`handle` 分发。
- 新增 `src/domain/monitor.ts` 的 `MonitorDirectory`，照 `HerdrDirectory`：
  - `recordState(deviceId, message)`：存最新一份；算三类数量，写 `device_samples`（同一分钟覆盖）。
  - `disconnect(deviceId)`：不清，标成 `stale`（页面要显示最后一次采样）。Server 重启后内存里没有，接口给 null。
  - `view(deviceId)`：把 `processes` 按 `sessionId` 联到 `sessions` → `issues` → `projects`。会话是 `starting` / `running` 的进清单；其余进未归属，`reason` 是 `session_not_alive`（有会话 id）或 `leftover`（没有会话 id，或者 `leaderAlive` 为假且没人握着）。
  - `state` / `idleSince` / `waitingFor`：一期已经有了——`agentAtWork`（`domain/queries.ts`）为真是工作中，否则是空闲；空闲了多久读 `sessions.idleSince`；在等什么读 `waitingForUser`（`waiting.ts`），没有等待中的请求就是 `reply`。不另写一份。
  - `history(deviceId, range)`：按桶聚合。
  - `summary(deviceId)`：给 `Device.processes`。
  - 每小时删一次超过 7 天的行，定时器照 `startBackgroundTicks` 的写法，在 `runtime.ts` 启动。
- `src/runtime.ts`：接 `onMonitorState`、`onDisconnect`。
- `src/domain/devices.ts`：设备视图带上 `processes`。
- `src/http/app.ts`、`src/http/api-contract.ts`：上面四个接口。
  - 释放：调一期的释放。
  - 结束未归属的：重新取一次视图确认它还在未归属里；`held` 为真发 `session.stop`，否则发 `process.end`。

**Web**

- `src/app/queries.ts`：`useDeviceMonitor(deviceId)`（`refetchInterval: 30000`，后台不刷新）、`useDeviceMonitorHistory(deviceId, range)`（`refetchInterval: 60000`）；`useDevices` 在设备列表页同样 30 秒刷新。API client 和类型都引用 `@vibench/http`。
- `src/features/devices/` 新增：
  - `ProcessPanel.tsx`：摘要、清单、未归属、三张图，放进 `DevicePage.tsx` 的 `DeviceBody`，在基本信息下面、`AgentList` 上面。
  - `MonitorChart.tsx`：手写 SVG 的折线和堆叠面积，横轴时间、纵轴数值；点之间的间隔超过两个桶就断开；指针悬停或按住时显示那一刻的数值；图的标题行直接写当前值和这段时间的最大值（信息不只在 tooltip 里）；一条可选的参考线（核数）。
  - 时长、字节数的格式化放 `src/lib/`，先看有没有现成的。
- 【释放】调 `POST /api/sessions/:id/release`，成功后让 monitor 查询失效；【结束】【全部结束】先确认，再逐个调接口。
- `src/pages/DevicesPage.tsx`：「N 个会话在运行」改成「N 个进程 · X GB」，`processes` 为 null 时沿用原来的文字；有未归属时加警示的「M 个未归属」。
- 样式照 `DESIGN.md`：工作中和空闲两层用现有的状态色槽位，未归属用警示色，不用红色（红色只表示危险的操作）；数字用等宽的表格数字。
- `src/storybook/fake-server/devices.ts`：补四个接口和假数据。设备页不是核心页面，不写故事断言，界面在 dev 组里截图看。

**文档**

- `kb/docs/dispatcher-protocol.md`：消息总览加 `monitor.state`、命令加 `process.end`、v18 一节、「Dispatcher 重启」里孤儿清理的说法。
- `kb/docs/server-api.md`：设备一节加四个接口和 `Device.processes`，写明它们不走推送。
- `kb/docs/web/devices-and-worktrees.md`：设备页的进程区块。
- `kb/docs/multi-device.md`：排查设备时看进程区块。
- `kb/docs/claude-code-behavior.md` F6：强制结束 Dispatcher 后的清理。
- `kb/docs/glossary.md`：「进程」「未归属的进程」。
- `apps/dispatcher/AGENTS.md`：`orphans.ts` 一行、`state_dir` 的新目录、`ProcessMonitor`。
- `kb/known-issues.md` KI-33：「claude 与 Dispatcher 同组」已经不成立（现在是独立进程组），按现状改写这一句。

### 实施步骤

- [x] `packages/protocol`：示例和测试 → zod → `pnpm gen:schema`，版本 18，单独提交。
- [x] Dispatcher：进程登记和按组清理，先写 `test/orphans.test.ts` 的用例（组长已退出、孙进程被收养、pid 被占用、握着它的 Dispatcher 还在）。
- [x] Dispatcher：`ProcessMonitor` 和 `process.end`，先写测试。
- [x] Server：迁移、`MonitorDirectory`、网关和接线，先写测试。
- [x] `packages/http`：类型，单独提交；Server 的四个接口、`API_VERSION`、接口指纹。
- [x] Web：查询、`ProcessPanel`、`MonitorChart`、设备列表、假 Server。
- [x] 文档。
- [x] 根目录 `pnpm test --changed`、`pnpm typecheck`。
- [x] 按「测试与验证」在 `pnpm stack` 里走查（验收 4 不成立，见下面「验收结果」）。

落地时和上面不同的地方（2026-11-15，提交 `e7230ece`…，总结 `tmp/2026-11-15-dispatcher-process-audit/process-monitor-summary.md`）：

- **整机内存可以是 null**：`memUsedBytes`、`memPressure` 读不出（`sysctl`、`vm_stat` 失败或格式不对）时是 null，不拿 `os.freemem()` 顶；页面写「未知」。`device_samples.memUsedBytes` 也可空。
- **`DeviceProcess.session` 带 `name`，不带会话序号和角色**：会话没有序号，清单里只有活着的会话，`name`（和 `SessionView.name` 同一个）就认得出是哪条。
- **`waitingFor` 多一个 `other`**：和 `waitingForUser` 的取值一致（权限请求这类别的请求），页面写「在等你处理」。
- **`MonitorHistory` 多了 `range` 和 `gaps`**：断不断开不看「间隔超过两个桶」，看 Server 给的 `gaps`（相邻两份采样之间两分钟以上的空档）；Web 在相隔超过一桶、或者中间有空档的两点之间断开（`lib/monitor.ts` 的 `chartRuns`）。每个桶画成平的一段。
- **清单的条件加了 `held`**：会话活着、Dispatcher 握着才是清单的一行，组长不在也算（补充一：Agent 刚退出、Dispatcher 还在收组里剩下的进程的几秒里，原来归 `leftover`、给【结束】，点了会经 `session.stop` 把会话的结束原因 `exited` / `failed` 变成 `stopped`）。`session_not_alive` 要求组还被握着或组长还在，其余没有会话 id 或没人管的都是 `leftover`。
- **组长不在的组要证明是原来那一组**（补充一）：登记里加 `seenAt`（最后一次看到这组活着、取进程表之前的时刻，每次对账往后挪，不进协议）；没有组长的组要有成员的启动整一秒早于它才算，证明不了的删登记、不碰进程。原来「组长不在时 pgid 相同的都算」会把号被别的程序拿去重建的组认成自己的。`ps` 的启动时间改按 UTC 取（`bun test` 下 JavaScript 是 UTC、`ps` 是系统时区，原来差 8 小时）。
- **先列登记、后取进程表**（`readAgentProcesses`、`ProcessMonitor.sample`、`process.end`）：反过来，取表之后写下的登记会被当成整组没了而删掉。
- **`held` 还包括「组长的父进程是 Dispatcher 自己」**：探测进程不在会话运行表里。`process.end` 对组长的父进程不是 1 号进程的（别的 Dispatcher 还握着）也回 `process_held`。
- **结束的错误映射**：Dispatcher 回 `process_held` 时 HTTP 是 409 `process_not_unattributed`（不另开错误码）；回 `process_not_found`、`session_not_found` 算结束成功（进程已经没了）。结束和手动释放之后，对应的行立即从内存的最新一份里拿掉。
- **清单在所有宽度都是两三行的布局**，不排表格：设备页那一栏只有约 640px，表格把 Issue 标题挤没了。
- **负载图的刻度给参考线留 20% 余量**，免得核数那条虚线贴着顶、和刻度的字重叠。
- 设备页没有提交故事（不是核心页面）；截图用的故事在 `tmp/2026-11-15-dispatcher-process-audit/pm-DevicePage.stories.tsx`，需要时复制到 `apps/web/src/pages/` 临时用。

验收结果（2026-11-15，`pnpm stack` 加真实的 claude，Claude Code 2.1.321，代码 `e7230ece`…`45dcbb71`；报告 `tmp/2026-11-15-dispatcher-process-audit/process-monitor-acceptance.md`）：

- **验收 1–3、5–10 通过**。验收 9 只看到「N 个进程 · X GB」，当时没有未归属，「M 个未归属」那一半没验到。stack 之外没有进程被结束：前后都是 169 个 claude、codex 进程，live 的 Dispatcher pid 没变。
- **验收 4 按原文不成立**。成立的是「组长还活着的孤儿整组被收」：Dispatcher 被强制结束时 claude 正在跑一条前台命令、没有自己退出，重启后日志 `ending an agent process group the previous dispatcher left running … leaderAlive:true, members:8`，claude、MCP 服务和命令树一起收掉，登记删掉。不成立的是原文要的「Agent 留下的后台命令被收掉」：claude 的 Bash 工具给每条命令单开进程组，`&`、`nohup … &` 起的命令在 shell 退出后被 1 号进程收养，不在登记的组里，也不是成员的后代，清单里不算、重启后不收、日志里没有一行，两个 `sleep 600` 一直活到自己过期（`kb/docs/claude-code-behavior.md` G7、`kb/known-issues.md` KI-129）。组长不在、靠 `seenAt` 证明的那一支在真实 claude 下造不出来（没有在组里又比 claude 活得长的成员），只有单元测试守着。这一轮不改清理的机制，要不要按 KI-129 的处理方向做由用户定。
- **整机已用内存比 `top` 少约 3 GB**（页面 27.80 GiB，同一时刻 `top -l 1` 是 `31G used`），差的是文件缓存：`top` 的 used 是总量减 free，含 `vm_stat` 的 File-backed pages 和 purgeable；我们的是活动监视器的 App + 联动 + 已压缩。06:56Z 复核一次，我们 27.84 GiB 加 File-backed 3.43、purgeable 0.10 是 31.37，`top` 31.38。算法不改，文档写明口径，设备页的说明加了「已用不含文件缓存」。
- **24 小时图的横轴**左端是昨天的时刻却只写「14:47」，看着像倒着走。补充二改成不在今天的刻度带「昨天」（`lib/monitor.ts` 的 `chartClock`），指针下的时刻也一样。
- 「不属于任何会话的进程」下面的说明加了一句：Agent 放到后台运行的命令会离开进程组，这里看不到，也结束不了。

上 live（2026-11-15 20:00，构建 6a5dbed2，`私有归档·2026-11-15-ri-release2.md`「4. 发布后核对」）：设备页的进程块和三张图正常；已用内存按 `vm_stat` 套活动监视器的公式是 27.3 GB，页面显示 27 GB；发布前 live 的 Dispatcher 下没有 Agent 进程，所以没有可收的旧进程，日志里没有 `ending an agent process`、`left alone`，`reapLegacy` 在真实环境里还没执行过。

### 测试与验证

**单元测试**（先写）

| 验收标准 | 测试 |
|---|---|
| 1 | `apps/dispatcher/test/monitor.test.ts`：起几个带子进程的替身进程组，快照里的成员数、合计内存对得上；CPU 第一次是 null、第二次有值。`apps/server/test/monitor.test.ts`：快照联到会话，清单的行和字段正确 |
| 2、3 | Server：空闲的会话释放成功；工作中的返回 `session_not_idle` |
| 4 | `apps/dispatcher/test/orphans.test.ts`：组长已退出、留下组员，启动清理后组员没了、登记删了；孙进程被 1 号进程收养也被收掉；pid 被别的进程占用时不碰它；握着它的 Dispatcher 还在时不碰 |
| 5 | Server：会话不是活着的进程进未归属；结束时按 `held` 选 `session.stop` 或 `process.end`。Dispatcher：`process.end` 的三种结果 |
| 6、7 | Server：同一分钟覆盖；两种范围的分桶和聚合；没有数据的桶不出现；7 天前的行被删。Web：`MonitorChart` 在间隔过大处断开 |
| 8、9 | Server：断线后 `stale`；`Device.processes`。Web：`apps/web/test/devices.test.ts` 的文字 |
| 协议 | `packages/protocol/test/protocol.test.ts`：版本 18、示例往返、JSON Schema 是最新的 |

替身进程组用 `detached` 启动一个会自己退出的组长，不要用 `sh -c '… &'`（那样替身不是组长）。测试里的时间都用注入的短间隔。

**真实走查**（`pnpm stack`，步骤见 `kb/docs/acceptance-steps.md`）

- 先走第 4、5、6 步起三条会话：对照设备页的清单和 `ps -o pid,pgid,rss` 的结果（验收 1）。
- 一条会话空闲时点【释放】，再回复它（验收 2）；工作中的行没有按钮（验收 3）。
- 第 17 步的做法强制结束 Dispatcher，事先让一条会话跑一个长时间的后台命令，等 claude 自己退出后再启动 Dispatcher：后台命令被收掉（验收 4）。
- 在 stack 的数据库里把一条活着的会话的状态改成 `ended`：它出现在未归属里，点【结束】（验收 5）。
- 停 Dispatcher 几分钟再启动，看曲线的断口（验收 7）和置灰（验收 8）。
- 手机宽度截图（验收 10）。

7 天的曲线在 stack 里等不出来：往 `device_samples` 插几天的假数据看图。

### 风险与待定

- **`detached` 就是独立进程组**（2026-11-15 在 Bun 1.4.2 下实测）：`spawn(..., { detached: true })` 的子进程 pgid 等于自己的 pid，它起的子进程都在这个组里。不再是风险。
- **已用内存的口径**：2026-11-15 在 Atlas（32 GB）上按上面的算法是 30.6 GB，同一时刻 `top` 报 31G used，内存压力是正常。「已用」在这台机器上常年在九成以上，所以摘要同时显示内存压力，曲线不画整机内存。算法没有和活动监视器的界面逐项对过，走查时对一眼，差超过 1 GB 写进总结。验收时差约 3 GB，是 `top` 把文件缓存算进去了，见「验收结果」。
- **自己另起会话的进程**（`setsid`、自己守护化的 dev server）不在进程组里，登记和清理都看不到它。这是这个方案的盲区，写进 `kb/known-issues.md`。验收查明它比这里想的宽：claude 用 `&` 放到后台的普通命令也一样（KI-129、「验收结果」）。
- **`ps` 的开销**：2026-11-15 在 Atlas 上（约 1100 个进程）带这些列跑一次约 110 毫秒，30 秒一次可以接受。
- **一期已经在 master**（`26bcd908`…`fea30119`）：`agentAtWork`、`sessions.idleSince`、`SessionService.release` 都可以直接用。Issue 出错、排队时留着的进程一期不释放，它们在清单里照常显示（会话是 `running`），【释放】点了会得到 `session_not_idle`，把原因显示出来。
