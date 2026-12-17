---
created: 2026-11-30
tags:
  - coordinator
  - multi-agent
  - sessions
  - mcp
---

# 把 Coordinator 做出来

## PRD

### 背景

Coordinator 是 Vibench 里一个新的功能：用户只面对 Router 这一个入口，由它把一件长线工作分给多个 Worker 并行去做，进展是有结构的数据，过程记在 Thread 上。它的产品需求和机制已经定稿，不在这里重写：

- **需求**：`kb/docs/coordinator/prd.md`。用户看到什么、能做什么，第 10 节是验收标准。
- **机制**：`kb/docs/coordinator/foundation/`，十三份。和别的文档不一致时以它为准。
- **界面**：`kb/docs/coordinator/ui/` 和两张画布。
- **这份 plan 之前的准备**：`kb/docs/coordinator/tech-design-1.md`。实测的结果、现有代码里会改变设计的事实、D209 到 D245、每一轮 review 采纳了什么。

这份 plan 只管一件事：怎么把它实现出来，分几期，每期交什么。

### 目标

做完以后，`prd.md` 第 4 节的五条目标成立，第 10 节的验收标准逐条通过。

### 各期共用的概念

产品的词以 `kb/docs/coordinator/foundation/00-terms.md` 为准，一律用英文原文。这份 plan 另外用到的：

| 词 | 是什么 |
|---|---|
| 会话包 | `packages/sessions`：开和管理 Agent 会话的新入口，不依赖 Issue |
| 旧会话模块 | `apps/server/src/domain/sessions/`：Issue 用的那一套，这份 plan 不改它的行为 |
| SessionRunner | 会话包要 host 实现的接口：真正把 session 跑起来的一方。Vibench 里是 Server 的网关加 Dispatcher |
| host | 运行两个包的系统，这里是 `apps/server` |
| outbox | 会话包里一张表：要交给使用者的事件先落成一行，使用者在自己的事务里确认。Server 重启后没确认的重新交付 |
| 试验台 | 一个命令行脚本：对着一套真实的 Server、Dispatcher 和 claude 开一个 Coordinator、对 Router 说话、把 Thread 和 component 打印出来。没有界面时靠它走查 |
| 按脚本回答的 Router | 测试里代替 harness 的一个假 Router：收到 batch 之后按写好的脚本调工具、给回复。验控制层自己的规则用它 |
| 接缝 | 控制层和会话包之间。验它的测试用真的 Router harness 实现和真的会话包，只把最底下的 SessionRunner 换成假的，从原生消息驱动 |

### 分期

每个批次单独实现、验收和合并。编号给出桌面主线的交付顺序，第 11 期托管连接可独立推进。待定功能按建议顺序排列。

| 期 | spec | 做什么 |
|---|---|---|
| 1 | [session-start-options](session-start-options.md) | 协议和 Dispatcher：启动会话时能带 MCP 服务、限制内置工具、不加载项目的说明、关掉提问和 plan mode；输入带上自己的 ID；启动成功时报出 MCP 服务连上没有 |
| 2 | [adapter-move](adapter-move.md) | 把「原生消息变成 session item」的适配层从 Server 搬进会话包，行为不变 |
| 3 | [sessions-package](sessions-package.md) | 会话包的主体：开、送输入、打断、停，认出回合结束和它处理了哪几条输入，把事件连同发生时的事实可靠地交给使用者 |
| 4 | [sessions-recovery](sessions-recovery.md) | 会话包的恢复：让一条结束了的会话回来、空闲释放、进程丢了、额度、设备够不着（离线、Claude 被暂停） |
| 5 | [coordinator-loop](coordinator-loop.md) | Coordinator 包的主循环：Thread、batch、Router 的运行、它和会话包的接缝、重试。工具只有写 Status、记 Decision 几个。不起 claude |
| 6 | [coordinator-core](coordinator-core.md) | Coordinator 包的其余部分：Worker、Task、Flag、全部工具、Composer、MCP 的转接。不起 claude |
| 7 | [coordinator-wiring](coordinator-wiring.md) | 接到 Server 上：MCP 的路由、几个接口、真实的 Router 和 Worker 会话、试验台；设备页列出这些会话的进程。只管管道是通的 |
| 8 | [coordinator-prompts](coordinator-prompts.md) | Router 和各 role 的提示词，用试验台对着真实的 claude 走通故事里现在走得了的两段。常规最多三轮，D288 特批一次第 4 轮 |
| 9 | [first-ui](first-ui.md) | **桌面共用路径**。在浏览器新建、发话和用文字续话，看三栏和只读 Worker 会话，重试、改名、结束与重开。提供读接口、粗刷新和断线补读。 |
| 桌面补充 | [coordinator-interactions](coordinator-interactions.md) 的 Question | Router 提问和取消，从首页定位到答题卡，在 Thread 或 Worker 会话答题，再由 Router 把答案转给 Worker。API 83。 |
| 10.1 | [Coordinator 页面加载](../2026-12-04-hosted-direct-connect/coordinator-page-loading.md) | **桌面试用改进**。新建或首次打开 Coordinator 时显示自己的加载界面，消除主产品顶栏闪屏。可独立交付。 |
| 10.2 | [选模型](../2026-12-04-coordinator-questions-and-models/model-picker.md) | 空页面和标题菜单共用选择器，选 Router 和 Worker 的模型，支持按 role 覆盖；改动只影响之后新开的会话。默认 Sonnet 已实现（D299）。 |
| 10.3 | [成组提问与答题面板](../2026-12-04-coordinator-questions-and-models/grouped-questions.md) | Router 一次问一组，用户在保留 Thread 视野的面板里逐题答或跳过，集中交回，只叫醒 Router 一次。 |
| 11.1 | [托管 Web 连接提示](../2026-12-04-hosted-direct-connect/connection-notices.md) | **托管连接**。连接和推送共用状态提示，短暂恢复不打扰，页面不跳动；交付菜单连接区和连接页。 |
| 11.2 | [Tailscale 直连实验](../2026-12-04-hosted-direct-connect/direct-spike.md) | 实测 Mac Chrome、Safari 和 iPhone 主屏幕 App。记录权限、连通性和转发路径边界；可与 11.1 并行。 |
| 11.3 | [托管 Web 直连](../2026-12-04-hosted-direct-connect/direct-connection.md) | 按实验结论交付 Tailscale 直连，包括主机开启、首次探测、手动切换和连接失败提示。依赖 11.1、11.2。 |
| 已做（2026-12-11 发到 live），Task notes 的后续界面未做 | [coordinator-interactions](coordinator-interactions.md)、D294 | `@名字` 直通、打断，以及 Task notes 的后续界面。D292–D293 基础工具和提示词已实测。含 9b 挪过来的直通那一半（`flushDirect` 等附件、给 Worker 的带附件的话，见「附件（9b）」开头，2026-12-07）。 |
| 已做（2026-12-11 发到 live） | [clocks-and-recovery](clocks-and-recovery.md) 的原 10a、[coordinator-interactions](coordinator-interactions.md) 的设置 | 换 session、简报、自动故障处理、额度、Router 模式和新建的高级选项。 |
| 部分做：时钟已发到 live，已读和手机布局已做（2026-12-12，未发 live），通知投递、设备页进程未做 | [clocks-and-recovery](clocks-and-recovery.md) 的原 10b、[http-and-push](http-and-push.md) 的通知与已读、[web](web.md) | 五种时钟、提醒信息条、四种通知与落点、已读、手机布局和设备页 Coordinator 进程。 |
| 已做（2026-12-11 发到 live） | [coordinator-interactions](coordinator-interactions.md) 的直接谈与交回、K29、D294 | 在 Worker 会话里谈、交回、重新启用归档 Worker，会话顶部手上 Task 的小条。 |
| 已做（2026-12-09 发到 live），回复里提到的文件的界面和 Task 的证据这一轮没做 | [coordinator-interactions](coordinator-interactions.md) 的原 9b、[Artifact](artifacts.md)、[Artifact 的界面](artifacts-ui.md) | 附件、Artifact 与快照、答题材料、真实路径与查看器。Advisor 写 plan 已实现，作为 Artifact 交回在这批完成（D300）。 |
| 待定 | [产品 PRD](../../docs/coordinator/prd.md) 的故事与验收 | 在真实项目走完整的产品故事，按证据调提示词、截断上限和时钟阈值。 |
| 待定，按需 | [http-and-push](http-and-push.md) 的精确推送 | 局部和 Thread 增量、按 Coordinator 订阅、事件合并与大小上界。按第 9 期的实际负载和收敛数据决定。 |

第 9 期的文字续话与桌面 Question 已分别验收。第 10 期收桌面试用发现的问题。10.1 来自[托管直连 plan](../2026-12-04-hosted-direct-connect/index.md)原第 1 期；10.2、10.3 对应[成组提问和模型选择 plan](../2026-12-04-coordinator-questions-and-models/index.md)，互不依赖，按子 plan 的建议先交模型选择。第 11 期承接托管直连 plan 原第 2 至 4 期，其进度独立于第 10 期及后续桌面交互。

待定功能的同批范围按上表继续确认。D267 要求产品第一版包含 Artifact，产品验收以 PRD 为准。

**和重构怎么并行**（2026-12-07）。待定的各批和「会话包搬到设备侧、Server 上 Bun、推送改进」同时进行，先后和互相的约束写在[那份 plan](../2026-12-07-runtime-layering/index.md)的「和 Coordinator 各期怎么并行」「两条线并行时的规则」。建议的顺序：先收尾第 8 期和 11.2、11.3，再做换 session、简报、自动故障处理、额度；然后附件与 Artifact、时钟与通知与手机布局；然后 `@名字` 直通、打断、直接谈与交回，并在真实项目上走完整的故事。其中两条不能动：附件与 Artifact 要在会话包搬家开工之前合入（它要给设备加能力，搬家期间那里不接受别的改动）；通知和手机布局排在「精确推送做不做」有结论之后。开每一批之前先看那份 plan 里「共用的地方」那张表。

**重新开工之前先读**（2026-12-07 记，这条线当时整体停着，重构线在做第 4 期「Server 上 Bun」）：
- `coordinator-rethink` 已在 2026-12-07 用 `--no-ff` 合进 master（`1a28e77c`）并发到 live；第 4 期的三个冻结窗口都已结束。
- 重构线接着做第 5、6 期（见[那份 plan](../2026-12-07-runtime-layering/index.md)「接手须知」）。「附件与 Artifact」用户 2026-12-07 定由重构线的协调者在第 5 期实现前做掉。第 5 期期间会话包、协议、Dispatcher 不加功能，第 6 期期间 Issue 的会话功能冻结。
- 测试的写法已经变了：各包测试从 `@vibench/test-kit` 引入 `vi`、`expect` 等（不再直接从 `vitest`）；`packages/{protocol,home,sessions,coordinator}` 只跑 `bun test`，`apps/server` 也是。新写的测试照 `packages/test-kit/AGENTS.md`，要在 Bun 下能过。
- 精确推送的阈值口径已定：每分钟下行按正文字节算，不另估开销（[stream-subscriptions](../2026-12-07-runtime-layering/stream-subscriptions.md)「精确推送做不做」）；手机实测现在可以做了（`kb/next-up.md` 顶部），结论出来才排通知和手机布局。

原方案的拆分记录。D209 定的是八期。三轮 review 之后拆开了四处：原来的会话包一期太大，而且搬适配层会动到 Issue 在用的代码，要能单独合并、单独回退，拆成第 2、3、4 期；原来 Coordinator 的主干一期拆成「包本身」「接到 Server 上」（第 7 期）和「提示词」（第 8 期：不能挡着接线合进去）；包本身又拆成两期（D221），先做主循环和接缝（第 5 期），再做其余的（第 6 期）：三轮 review 最重的问题都在接缝上，先把它单独用测试钉住。原定第 7、9、10 期各带试验台接口，第 11 期统一界面读接口。第四轮 review 之后又挪了两处（D230、D231）：设备页列出新会话的进程从第 3 期挪到第 7 期，把附件送到设备从第 4 期挪到第 9 期。第五轮 review 后，原定第 9、10 期各分成两步合入（D236）：两路都说这两期过大，而各自的前一半（交互和生命周期；换 session 和故障）不依赖后一半（附件；时钟）。

### 不做的事

`prd.md` 第 7 节（以后）和第 8 节（不做的事）里的都不做。实现上另外不做的：

- 不改旧会话模块的行为，Issue 不接会话包。两套并存。
- 不给 Codex 做「没有内置工具」「不读 AGENTS.md」：第一期 Router 和 `advisor` role 的 Worker 只用 Claude。
- 不引入 MCP 的 SDK。
- Router 和各 role 的提示词第一版不让用户在提示词页里改。

### 验收标准

- `prd.md` 第 10 节的条目由各个功能的 spec 说明怎么验。第 9 期按桌面旅程验，第 10 期按桌面试用改进的子 spec 验，第 11 期按托管直连 plan 验。第 36 到 39 条在 Artifact 落地时验。
- 最终在用户给的真实项目里，从界面走完 `prd.md` 第 6 节的故事（D134），把真实项目的观察写回产品 PRD 第 12 节。

## Tech Design

### 现状

三份勘察报告的要点在 `kb/docs/coordinator/tech-design-1.md` 第 2 节，各期的 spec 在自己的「现状」里写它要动的代码。贯穿各期的几条：

- 会话命令都在 `apps/server/src/domain/sessions/service.ts` 的 `SessionService` 里直接经 `DispatcherGateway.sendCommand`（`apps/server/src/gateway/gateway.ts`）发出，和 Issue 的事务混在一起。没有可以抽出来的会话层。
- 协议只有原始事件（`packages/protocol/src/events.ts`）：Dispatcher 转发原生消息，不报「回合结束」。网关把事件交给钩子，钩子一返回就向 Dispatcher 确认序号，确认过的事件 Dispatcher 不再重发。
- Server 给界面和给会话里命令行的路由都在 `apps/server/src/http/app.ts`，都要凭据；`/api/` 之外的路径要在子设备入口（`device-entry.ts`，登记了才放行）和浏览器入口（`web-entry.ts`，登记了才拒绝）各登记一次；经中转的隧道只放行 `/api/`。
- 表都在 `apps/server/src/db/schema.ts`，迁移在 `apps/server/drizzle/`。数据库是 `node:sqlite`，事务是同步的。
- 时间只能注入「现在几点」，定时靠 `setInterval` 加可以直接调用的检查函数。

### 方案

新建两个包。`packages/sessions` 管「一条 Agent 会话」：开、送输入、打断、停、恢复，从原生消息里认出回合结束，把事件交给使用它的业务。`packages/coordinator` 管其余的全部：数据、Thread、主循环、Composer、工具、时钟。`apps/server` 只做三件事：实现两个包的 host interface，挂 HTTP 和 MCP 的路由，生成迁移。Agent 找 Coordinator 走 Server 上一个自己写的、不记连接的 MCP 端口；Coordinator 找 Agent 经会话包。Dispatcher 只多认几个启动参数，不知道有 Coordinator。

**关键决策**

| # | 决定 | 理由 | 否决的备选 |
|---|---|---|---|
| K1 | 会话包的生命周期新写；适配层从 Server 搬进包，旧模块改成从包里引用 | 旧的生命周期和 Issue 的状态缠在一起，没有能切的缝 | 从 `SessionService` 抽取：要先重构 3000 行还在用的代码 |
| K2 | 协议升到 23。`session.start` 加的参数独立于 `role`，各管一件事 | 现有三种 `role` 把权限和工具捆在一起，对不上要的三档 | 加第四种 `role`：协议里会出现业务的名字 |
| K3 | MCP 是自己写的一层转接（见 K17），只认 `initialize`、`ping`、`tools/list`、`tools/call` 和通知 | 实测两种 harness 只需要这四个方法；不记连接本来就不用 SDK 的会话管理 | 引入 `@modelcontextprotocol/sdk` |
| K4 | MCP 的凭据是 `<session ID>.<HMAC(密钥, "vibench-mcp:" + session ID)>`，放在请求头 `Authorization: Bearer` 里。它的值只在 `session.start` 的 `env` 里；交给 harness 的配置里写的是对环境变量的引用，由 harness 自己展开（D211） | 地址不用变；Server 不存东西。实测 claude 会展开配置里的 `${变量}`，Codex 有 `bearer_token_env_var`，所以明文不进进程的参数，`ps` 和设备页都看不到 | 把值直接写进配置：会出现在 claude 的 `--mcp-config` 参数里。放在地址的 query 里：会进日志和会话记录 |
| K5 | Dispatcher 只接受两类主机的 MCP 地址：回环，和它自己连 Server 用的那个主机；别的拒绝启动。起 claude 时把这些主机放进 `NO_PROXY`（D210） | 「Server 改不了代理」是协议里现有的约定（`sessionStartPayload` 的 `env` 只许 `VIBENCH_` 开头）。不限制主机，Server 给一个指向模型服务的地址就能让 Claude 的流量绕过代理 | 不限制：见上。让会话里的命令行当 stdio 转接：每条会话多一个进程 |
| K6 | `isolated` 的 Router 的目录是 `<那台设备的 Vibench 根目录>/coordinators/<Coordinator ID>/router`。`session.start` 加一个「目录不存在就建」，Dispatcher 只对解析之后仍在自己根目录下的路径照办 | claude 的会话记录按目录存，恢复要同一个目录 | 新加一条建目录的命令：多一次往返 |
| K7 | 回合结束由会话包判断，交出两种事件：`turn_ended`（带回复、是不是被打断的、context 占用、还在跑的后台任务数、git 的事实）和 `settled`（不在回合里、后台任务也清零，并且稳定了几秒）。协议不加事件 | 判断的代码已经在适配层里；Dispatcher 不解释输出。稳定几秒：后台任务结束后 claude 会自己再开一个回合 | 让 Dispatcher 报回合结束 |
| K8 | git 的事实由会话包在回合结束后发 `project.status` 去取：分支、HEAD、没提交的改动数、「自这条会话上一次观测以来 HEAD 变没变」。查询不占发命令的那条道，限时 5 秒；上一次观测不连续（失败过、事件是重发的）时「变没变」记成不知道。每条会话可以关掉，Router 的关掉。第一次观测在第一条输入送出之前 | 命令是现成的；上一次的 HEAD 存在 Server 这边才不怕 Dispatcher 重启。几个 Worker 共用目录时它说的是这个目录，不是这个 Worker，措辞和提示词都按这个写 | Dispatcher 在驱动里观测；用 `project.changes` 按时间窗取 commit：信息更多，第一版先不要 |
| K9 | 会话包的会话 ID 用新前缀 `as`，网关按前缀把事件和连接建立时的会话清单分给会话包或旧模块。设备页同样按前缀去问会话包：第 3 期起这些会话活着的进程不进「没人管的」、不能从设备页结束，运行中会话数算上它们；把它们列出来要改 HTTP 契约，在第 7 期（D230） | 旧模块遇到不认识的 ID 是确认后丢掉；设备页会把不认识的进程列成没人管的，用户点「结束」就停掉了 Router | 第 3 期就改契约和界面：那时还没有任何入口会开这种会话 |
| K10 | 会话包按会话把命令按先后发出，不等上一条的结果；只有启动和恢复要等成功了才发后面的。停的意图落库，Server 重启后重发。打断只打断回合，记着它针对第几个回合、排在哪条输入之后：那个回合结束了就不再发，重启后的先后也靠它；收下了输入、还没出第一条消息的那一段也算有回合，只剩后台任务时不发命令、如实告诉调用者。停记着它停的是哪条输入之前的话，之后才来的输入不受它影响。输入的送达状态落库，结果不明的不重发。启动命令发出去没有回音不算失败，等进程自己报上来或者下一次对账，到时限才收掉 | Dispatcher 的两个驱动已经保证打断之后到的输入排在打断之后；Server 这边只要不乱序。急刹车不能排在一条还没回执的输入后面 | 一条命令等上一条的结果：打断最长要等 25 秒 |
| K11 | 两个包的写入都在一个事务里做完。包的命令（开、送输入、打断、停）可以在调用方的事务里调用，这样「Router 调了工具」的记录和「给 Worker 的输入排上了」一起提交。带事务的函数只写数据，并用 `queueMicrotask` 登记一次「待会儿按库里的状态看一眼」；事务回滚了，它看不到被回滚的写入，也就不会为它们发任何东西。事务的回调里不能 `await`。「看一眼」出错只记日志，由 `tick` 补 | `node:sqlite` 的事务是同步的，嵌套是 savepoint，没有提交之后的钩子 | 提交后由调用方逐个通知：一层一层都要记得，漏一处就少发一条命令 |
| K12 | 时钟的到点时间都是数据里的一列。包给出一个 `tick(now)`，host 每隔几秒调一次；测试直接带着假时间调 | 「全部状态都在数据里」；Server 现有的定时也是这个做法 | 包自己装定时器 |
| K13 | 会话包的 session item 和现有的同形（`@vibench/http` 的 `Item`、`ItemWithDetail`），ID 是自增的整数，分页的游标也是它；对外引用一条 item 总是连着会话 ID。包里多出来的送达状态「还没发出」对外映射成现有的 `pending`。每条 item 记着自己属于第几个回合。读 item 只经包的 `items`、`item` 两个函数，Server 运行时的代码不直接查包的表（开发用的 `session:inspect` 和第 8 期量延迟的只读查询不在内） | Web 解析、分回合的逻辑和 `Entry` 组件可以直接用。第五轮 review：ID 写成带前缀的字符串时，Web 现有的游标和缓存都用不了；使用者拿「读的那一刻是第几个回合」给 item 归回合必然差一个 | 新定一种；带前缀的字符串 ID |
| K14 | 给界面的接口都字面写在 `app.ts` 的 `/api/coordinators/...` 下，类型在 `packages/http`，每期动了就加 `API_VERSION` | 接口的指纹只认这种写法 | 用子应用挂载：不进指纹 |
| K15 | 提示词和 batch、简报的文字都是 `packages/prompts/src/coordinator/` 里的纯函数，时间和随机后缀由 Composer 传进去。第一版不进 `CATALOG`。会话包不引用 `@vibench/prompts`：恢复时要送的话由使用者在开会话时给 | 那个包的规则；包的依赖只向下 | |
| K16 | Coordinator 的工具在 Claude 上都配成一直加载 | 实测默认藏在工具搜索后面 | |
| K17 | 工具是一张表：名字、参数的 schema、说明、处理函数（收「谁调的」和参数，回结果）。`router.call`、`worker.call` 在这一层、和工具的写入同一个事务里记进 Thread。MCP 只是它上面的一层转接 | 换成自己写的 agent loop 时，工具的定义直接交给模型的接口、处理函数在进程里直接调，Thread 上的记录不变 | 在 MCP 的处理函数里记 Thread |
| K18 | 控制层不直接碰会话包，只经一个窄接口用 Router：把一次尝试送给现在的会话，或者换一条新的会话再送；问它现在的会话还能不能用、某条会话是不是现在的那一条。它报回这次尝试回复了、没做完（带原因、看没看到回合结束）、不确定送到没有、卡在设备够不着上和等到了（撞额度是「没做完」的一种原因，带着计划），或者一个不属于任何尝试的回合。一个回合属于哪次尝试，按「它收下了哪条输入」认，不按「现在正在处理哪个」猜。调用和回报都带着事务。现在唯一的实现是「一条 harness 会话」，它关掉会话包的自动送话 | Router 的 agent loop 可以换。测试用的按脚本回答的 Router 就是这个接口的第二个实现。上一次尝试晚到的回复不能记到这一次上。在等和坏了要分开：等设备时原来的输入还排着，再送一次就是两遍 | 控制层直接订阅会话包的事件 |
| K19 | 两个包的表没有指向包外的外键。设备、用户、项目在包里都是 host 给的字符串 | 包不引用 `apps/server` 的 schema | |
| K20 | 会话包要交给使用者的事件先落进 outbox，和认出它的那个原始事件同一个事务。使用者处理一条，在自己的事务里先认领它、再写入；认领不到说明已经处理过。Server 重启后没认领的重新交付；每条会话只交它最早的一条没了结的事件，前一条没处理完后一条不交。去重的键用会话行上只增不减的计数编，不用时间。事件上带着发生时的事实（受影响的输入和它们当时的状态），使用者按事件判断，不读交付时的状态 | 网关在原始事件入库后就向 Dispatcher 确认，之后 Server 一重启，还在内存里的「回合结束了」就永远丢了：Worker 做完了，Router 不被叫醒。dev 的 Server 一改代码就重启 | 只在内存里通知；让使用者自己从会话的数据里重建 |
| K21 | 会话包存的启动选项里，MCP 服务写的是 Server 上的路径，不是完整的地址。每次启动（含恢复）由 host 按设备给出 Server 的地址，再拼起来；凭据也是每次现算 | Server 的地址按设备不同，换了端口或 host 之后恢复的会话还连得上 | 把完整的地址存进快照 |
| K22 | Router 的一个 batch 重试时，程序在后面附上之前各次尝试里已经做了的调用。看到了上一次的回合结束、而且那条会话现在还能用，在同一条会话里再送；否则（会话没了、坏了、不确定送到没有），换一条新的会话，前面再放一份 Status。怎么重试按重试那一刻的事实定。换掉的会话再来的事件和工具调用都不算数，也不记 | 上一次可能已经开了 Worker、建了 Task 才失败，原样重送会再做一遍。上一次如果其实还在跑，在同一条会话里重送，两次会交错 | 原样重送；一律在同一条会话里重送 |
| K23 | 两个包的测试都自己从 schema 生成建表语句；Server 有一条测试比两个库：跑完整条迁移链的，和直接从包的 schema 建的，逐表比列、索引、外键 | 包的测试先于迁移存在，两处建表不能各写一份；手改过的迁移只比名字发现不了 | |
| K24 | Server 送进会话的每条输入有自己的 ID（uuid），随 `session.send` 发下去。Claude 的驱动拿它当消息的 uuid，它因此出现在 claude 报回的原生消息里。一条输入有两件分开的事：送达（harness 收下了，回执或任何提到它的原生消息都算）和归属（哪个回合处理了它）。归属只在回合结束时定：claude 的 `result` 上有 `user_message_uuids`，列着这个回合处理的全部输入。没有这张清单时（Codex；claude 的两种异常 `result`）靠推断：恰好一条候选才归，否则不标。Router 不采信推断的归属（D219、D226、D227）。另有一样只在进程没了时用：交出去了、没有归属的输入进没进对话历史（`ended` 的 `inHistory`，D277）。它由各 harness 的适配层按正面证据报（claude 看 user 回显，codex 不报），使用者只读这个事实，不按 Agent 分支 | 回执在 Server 重启时会丢；而且 claude 的回执在输入进队列时就给了，那时不知道哪个回合会处理它，凭它归会把排到下一个回合的输入归错。原生事件会补发，回合结束的那一条自己说了算 | 凭回执归给「当时的回合」；按文字去匹配回显；让 Dispatcher 另报一种「收下了」的事件；给 Codex 的回执加回合的 ID（要改协议，Codex 只当 Worker，不值） |
| K25 | 调 Coordinator 工具的是谁，按凭据里的会话 ID 查登记得出。MCP 的地址只用来找到是哪个 Coordinator、说的是 Router 还是哪个 Worker，和查到的对不上就拒绝。入口处的拒绝不记进 Thread（D220，改了 D211 里「是谁只看地址」那一句） | 换掉的旧会话的调用不能算数，本来就要按会话 ID 查；身份既然从这里知道了，地址再当身份就可能和它矛盾 | 只看地址；地址和登记不一致时不拦 |
| K26 | 会话包里让一条结束了的会话回来只有一条路：记上「要它回来」，由那台设备的队列一条一条认领；输入触发的、自动恢复的、额度到点的都走它。认领时把这次启动是什么、要送的那句话都写进库，之后就是普通的启动。发启动命令和输入之前过同一组门：设备够得着（在线，是 claude 的会话时没有被暂停）、旧事件补完了、没有正在进行的释放 | 第四轮 review：两处各自发启动命令会撞；恢复的途中 Server 重启，内存里的「接下来要送什么」就丢了 | 输入触发的恢复直接发启动命令；恢复的意图只放在内存的队列里 |
| K27 | 会话包把两种等待分开存：额度的计划、设备够不着。读一条会话时按这个先后给最要紧的一个。Claude 被暂停是「设备够不着」的一种，和离线走同一条路：命令留着，解除之后自己接着发；被它停掉的会话和进程丢了的一样办。包不记谁被挡过，没有「要人批准」（D233）。进程丢了之后怎么办，按结束那一刻存下的事实定（在不在工作、哪些输入还排着），不按之后读到的状态。运行中出错退出或者被杀的不自动恢复，再有输入时才回来（D229） | 等待会同时成立，一个字段存不下：后来的盖掉先来的，额度的计划会丢。事件可能晚交付，那时状态已经变了。暂停只做一道门：用户要它不伸进别的规则，以后可能拆掉 | 一个 `wait` 字段；用「这一段工作开始的时间」有没有值判断丢的时候在不在工作；暂停解除后每条会话要人批准才继续（第四轮定过，第五轮查出它要让每一条自动的路都认得这个记号，太宽） |
| K28 | 必须连上的 MCP 服务在第一条输入之前查：Dispatcher 在 claude 初始化完成后调一次 `mcpServerStatus()`，结果带在 `session.started` 上，会话包看到没连上就按启动失败（D228） | 这些会话不带 `prompt` 启动，claude 要到第一条输入才说 MCP 连上没有；没有工具时模型会把调用编成文字 | 等第一个回合的 `system/init`：那时输入已经在跑了，「启动失败」就不干净 |
| K29 | 直通的两个入口去向不同（D246 到 D249）。`@名字` 照旧：话是参考，回复叫醒 Router。在 Worker 的会话里说的话，和只由这种话引起的回合，记在 Thread 上但不送给 Router；那个 Worker 算 `waiting_user`，空闲的提醒不算它，「球在某处」算它；替它问的 `open` 的 Question 由程序取消；它回了通知用户。交回是程序代发的一段话，让 Worker 给 Router 写总结，这个回合照常叫醒 Router。落在第 9、10、11 期 | 用户连着和一个 Worker 谈很多轮时，每轮都叫醒 Router 会让它多跑很多个 turn，照着提示词去提 Question、发话、归档，多跑就多错；谈到一半的内容不是结论，Router 被别的事叫醒时拿去参考也会出错 | 照常叫醒、靠提示词让 Router 不动手；把对话记成参考攒着送（`alternatives.md` 第 11 条）；用户停了几分钟才叫醒 Router |

**表名和 ID 前缀**

| 包 | 表的前缀 | ID |
|---|---|---|
| 会话包 | `as_`（`as_sessions`、`as_events`、`as_items`、`as_outbox`） | `as_…` |
| Coordinator 包 | `crd_`（`crd_coordinators`、`crd_workers`、`crd_entries`、`crd_tasks` 等） | Coordinator 是 `crd_…`；包里别的对象对外用短 ID（`T3`、`#129`），行的主键是 Coordinator ID 加序号 |

前缀加进 `apps/server/src/ids.ts` 的 `IdPrefix`。包自己不生成 ID，由 host interface 给。

**包和 host 之间**

```
packages/coordinator ──import──> packages/sessions
        │                               │
        └────── host interface ─────────┤
                                        ▼
apps/server：数据库连接、现在几点、随机数、生成 ID、密钥、SessionRunner、
            按设备给的 Server 地址和 Vibench 根目录、发给界面的事件、Claude 的保护和额度
```

两个包都不引用 `apps/server`。会话包可以引用 `@vibench/protocol`、`@vibench/http`（item 的类型）、`drizzle-orm`；Coordinator 包另外引用 `@vibench/prompts` 和会话包。

**两处要守住的通用性**（`foundation/01-overview.md`：Router 的 agent loop 可以换；Coordinator 可以从 Vibench 拆出去）

- **换成自己写的 agent loop 来跑 Router**：靠 K17、K18。只属于 harness 的东西都在这两条缝的外侧：MCP 的地址和凭据、`NO_PROXY`、Router 的空目录、启动参数、Router 那条会话的恢复。Router 的全部输入、动作和返回本来就在 Thread 上。换的时候真正的工作量不在 Coordinator 里：Server 要自己调模型，就要自己守 Claude 的代理和暂停（现在由 Dispatcher 守），还要有调模型用的凭据；`in-project` 的 Router 用的读文件和 Bash 是 harness 的内置工具，不在工具表里，那种模式要么继续用 harness，要么自己实现这两个工具。
- **换一个 server 来承载**：两个包不引用 `apps/server`，外部能力都经 host interface；HTTP 和 MCP 的路由在 host 里只是薄薄一层。新的 host 要接受三样现成的约定：同步事务的 SQLite 加 Drizzle（K11 靠它，换成异步的库要改包）；会话事件的格式是 `@vibench/protocol` 的那一种，不经 Dispatcher 跑会话的 SessionRunner 也要报成这个格式；Dispatcher 的网关现在在 `apps/server/src/gateway/`，不是包，要用 Dispatcher 就把它带过去。
- 每期的 spec 写完时对这两条各查一遍：包里有没有出现 `apps/server` 的东西、控制层有没有绕过 K18 直接用会话。第 5 期的边界测试守着它们，并且真的用一个手上没有会话包的 Router 实现跑一遍。

### 各期之间的依赖

- 第 1–8 期按原顺序，第 2 期可先于第 1 期。第 5 期依赖第 4 期的恢复、等设备和事件次序。第 1 期协议提交保持独立，`PROTOCOL_VERSION` 切换后按原流程升级 Dispatcher。
- 第 9 期正式接线依赖的 D277 ③ 已审阅。[第 8 期定向复验](../../docs/coordinator/prompt-walkthrough.md#第-4-轮后的定向补验)和[第 7 期判据 4](coordinator-wiring.md#判据-4-的真实补验2026-12-04)已在 `1e7fd494` 分别取证并复核。第 9 期使用 API 82，桌面文字续话路径已完成独立的[隔离栈浏览器走查](first-ui.md#2026-12-04-桌面验证记录)。
- 后续功能分期和同批范围待定。通知投递依赖业务记账和通知条件，答题材料依赖 Question 的回合关联，直接谈的完整验收还依赖 Question 取消、通知落点和相应画框。实测精确推送是否必要前可继续使用第 9 期的粗刷新。
- `packages/http/src` 的新增类型也会改变 API 指纹。先编译验证类型补丁，正式接线时再按路径单独提交。类型、生产路由、需用的迁移、`API_VERSION` 和追加指纹与消费者的切换归同一正式批次。

### 每期怎么做

- 先写测试再实现（BDD）。包的测试不起 Server：会话包用一个假的 SessionRunner；Coordinator 包用真的会话包（同一个假的 SessionRunner），不另做一个假的会话包。它有两套测试环境：控制层自己的规则用按脚本回答的 Router；重启、重复交付、重试这些接缝上的规则用真的 Router harness 实现，从原生消息驱动（第 5 期）。和时间有关的用假时间直接调 `tick`。
- 两个包的测试都要能「重启」：丢掉内存里的状态，从同一个库重新造出来。重启、重复交付、事务回滚是这套设计里最容易错的地方。
- Server 的接线用现有的 `apps/server/test/support/` 里的 harness 和假 Dispatcher 测。
- 每期的 spec 在「测试与验证」里写明按 `kb/docs/verification-steps.md` 对着真实的 claude 走哪几步，用 `pnpm stack`。
- 改了发给 Agent 的文字，同一个提交里更新对应的逐字快照（Coordinator 的在 `packages/coordinator/test/messages/`）；有哪些文字、各自什么时候发的规则变了，同时改 `kb/docs/agent-messages.md`。
- 每期的 Tech Design 写完后做一轮独立的 review 再开工（用户 2026-12-01）：Neon 和 Astra 各一路，结果和用户确认之后再改。各轮的结论在 `kb/docs/coordinator/tech-design-1.md` 第 7 节起。

### 实施步骤

- [x] 1 [session-start-options](session-start-options.md)
- [x] 2 [adapter-move](adapter-move.md)
- [x] 3 [sessions-package](sessions-package.md)
- [x] 4 [sessions-recovery](sessions-recovery.md)
- [x] 5 [coordinator-loop](coordinator-loop.md)
- [x] 6 [coordinator-core](coordinator-core.md)
- [x] 7 [coordinator-wiring](coordinator-wiring.md)
- [x] 8 [coordinator-prompts](coordinator-prompts.md)。第 4 轮两遍各 16/17，保留完整剧本原判。定向补验与 Task notes 样本均已通过，见该期实施记录。2026-12-12 对齐：提示词的最终调整并入「真实项目走查」，不再单独挡着这一期。该期实施步骤里第一版、第一轮到第三轮仍是未勾，实际按 D288 做了第 4 轮，未勾是当时没回头补。
- [x] 9 [first-ui](first-ui.md)。API 82、桌面接线和修复通过独立审阅及[隔离栈浏览器验证](first-ui.md#2026-12-04-桌面验证记录)。
- [x] 桌面补充 [Question](coordinator-interactions.md#桌面-question-验收记录)。API 83，隔离栈实测从提问到 Worker 续做，生产构建通过定位复验。
- [x] 10.1 [Coordinator 页面加载](../2026-12-04-hosted-direct-connect/coordinator-page-loading.md)。`f321195a`，生产构建复用一个 Coordinator 路由块，隔离 Server 上慢网新建、打开已有记录和冷进均通过。
- [x] 10.2 [选模型](../2026-12-04-coordinator-questions-and-models/model-picker.md#2026-12-04-走查记录)。API 84，隔离栈预设与新开的 Router、Worker 会话快照一致。
- [x] 10.3 [成组提问与答题面板](../2026-12-04-coordinator-questions-and-models/grouped-questions.md#2026-12-04-走查记录)。API 85。隔离栈联合走查已确认新 Worker 用所选模型，每组只提交一次，Router 每组只收到一轮回答。
- [x] 11.1 [托管 Web 连接提示](../2026-12-04-hosted-direct-connect/connection-notices.md#2026-12-04-走查记录)。短暂重连、断网、推送恢复、布局和连接页已通过托管端到端测试及隔离栈走查。
- [x] 11.2 [Tailscale 直连实验](../2026-12-04-hosted-direct-connect/direct-spike.md)。经用户同意临时转发和测试页发布后，收真机实验结果，确认对直连 spec 的影响。
- [x] 11.3 [托管 Web 直连](../2026-12-04-hosted-direct-connect/direct-connection.md)。2026-12-12 发到 live 并在 Atlas 开启，手机直连验收通过；浏览器权限框、Safari、手机关 Tailscale 首次打开未逐项验。
- [x] 换 session、简报、自动故障处理、额度，Router 模式和新建的高级选项（[clocks-and-recovery](clocks-and-recovery.md) 的 10a）。2026-12-11 隔离栈真实 Sonnet 走查 W1–W8 通过。API 96、协议仍 29。随直通那一批 2026-12-11 发到 live（`5db25637`，API 99；发布时只探活，没做写入场景）。
- [x] 五种时钟：提醒、停滞、空闲提醒、Question 再通知（只记通知意图）、全局静默，加最小界面（[clocks-and-recovery](clocks-and-recovery.md) 的 10b 时钟部分）。2026-12-11 隔离栈真实 Sonnet 走查 X1–X5 通过。API 97。随直通那一批发到 live（同上）。通知投递、已读和手机布局没做。

- [x] 直通和打断：`@名字`、在 Worker 会话里直接谈和交回、打断、重新启用、连着失败到线后用户的话清零（[coordinator-interactions](coordinator-interactions.md) 的 G1a–G9，界面在 [web](web.md)）。2026-12-11 隔离栈真实 Sonnet 走查 Y1–Y5 通过，两组代码审阅通过。API 99。之后补了直接谈空闲 30 分钟叫醒 Router、给 Worker 的话带附件（API 102），冒烟脚本见 [smoke-script](smoke-script.md)。

**接手须知（2026-12-11，直通和打断做完时）**

- 通知只写进 `crd_notices`，没有投递；投递和手机布局等用户的手机实测结论。
- 用户 2026-12-11 定：`@名字` 和交回也清零连着失败（保持）；谈完没交回由 Router 在空闲 30 分钟后处理。
- 相关的已知问题：KI-158（死会话副本之后丢库，Router 和用户的话都一直被拒）、KI-159（标题菜单的旧失败提示）、KI-161（回合结束后 Thread 里的记录挪位）、KI-162（附件的发送入口和显示）。
- 「对 Router 隐藏」由 `packages/coordinator/test/direct-leak.test.ts` 守着；新增给 Router 或 `advisor` 看的读取、记录、引用 entry 编号的工具时，往里加场景（审阅时仍漏出两处）。

**剩余工作（2026-12-12 核对）**

1. **通知投递、设备页的 Coordinator 进程**：卡在用户的手机实测与精确推送的结论（`kb/next-up.md`）。手机布局和手机这一半的已读已由 [D Alt 1 的 plan](../2026-12-12-coordinator-mobile/index.md) 交付（2026-12-12，API 104，还没发 live）；桌面记已读由[走查修复第 3 期](../2026-12-14-coordinator-walkthrough-fixes/desktop-read-position.md)交付（2026-12-15，只记已读，不画「上次看到这里」、不认 `?reply=`）；通知部分的 spec 仍是 [http-and-push](http-and-push.md)，实施步骤全未勾。
2. **精确推送**：按需，由结论决定。
3. **Task notes 的后续**：`notify_router`、重新启用时旧分派的写权限、Router 只写 note 的审计。
4. **Question 的后续界面**：答题卡的回复定位、Worker 会话内的落点、左栏 `Q<n>` 链接。
5. **Artifact 没做的两样**：回复里提到的文件在界面上可点、Task 上的证据。
6. **整个故事的真实项目走查**：`prd.md` 第 6 节，按证据调提示词、截断上限和时钟阈值，观察写回 PRD 第 12 节。
7. **实机还没逐项验的**：11.3 的浏览器权限框、Safari、手机关 Tailscale 首次打开；10a、10b、直通在 live 上的写入场景（换一次 Router 会话、`set_reminder` 到点、进 Worker 会话直接谈再交回，步骤在 `kb/next-up.md`）。
8. **已知问题**：KI-158、KI-159、KI-161、KI-162（KI-158 已有修复提交 `6ce57f71`，以 `kb/known-issues.md` 为准）。

后续实施步骤随「分期」的待定功能确认后补齐。真实项目走查继续记录到产品 PRD 第 12 节。

### 各期都要更新的文档

- 根 `AGENTS.md` 的模块表：第 2、5 期各加一个包，各带自己的 `AGENTS.md`。
- `kb/docs/glossary.md`：新的词和取值。
- `kb/docs/dispatcher-protocol.md`（第 1 期）、`kb/docs/server-api.md`（第 7 期起）、`kb/docs/agent-messages.md`（第 5 期起）。
- `kb/docs/coordinator/AGENTS.md`「现在的状态」：每期合并后一句。
- 做的时候发现机制要改：先改 `kb/docs/coordinator/foundation/`，再改 spec。

### 风险与待定

- **Router 的质量靠提示词**，要到第 7 期有了试验台才看得到。提示词在第 8 期写，常规最多三轮，D288 特批的第 4 轮已走查两遍。最终项目走查时调。
- **只在主设备上做和验**（D234）。开发和验证都在主设备（Atlas）上，不接第二台机器，不在 node、Orbit 上验。子设备上的会话连 MCP 没有实测过：K5 要求 MCP 的主机就是 Dispatcher 连 Server 用的那个主机，子设备上 Server 给的地址（`VIBENCH_PUBLIC_URL`）和 Dispatcher 配的地址不是同一个主机时，会话会被拒绝启动。项目在别的设备上时能不能开 Coordinator，按第 7 期写的办；要支持子设备是以后单独的一件事。
- **Codex 恢复会话时 MCP 的配置和追加的那一段还在不在**没有实测，第 1 期的真实检查里测。
- **出错很快的回合 claude 发不发带输入 ID 的回显**没有实测，第 1 期看；不发的由第 3 期的推断兜住。
- **两套会话并存**：额度、Claude 保护、空闲释放、设备页的进程列表、应急的停会话命令都是全机一份的，两边都要认。第 3、4 期的 spec 逐项写。
- **改变 Web 与 Server 契约的批次升 `API_VERSION`**。实际发布配套更新主机与托管 Web。
- **界面画框**。桌面已有首页和工作页画框，后续功能补相应的界面和交互。
- 实测的脚本和结果在 [spikes/](spikes/README.md)，harness 升级后可以重跑。
