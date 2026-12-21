---
created: 2026-11-30
updated: 2026-12-15
tags:
  - coordinator
  - tech-design
---

# tech-design-1：Tech Design 的前期准备

第十次会话的记录（进行中）。用户的要求：开始 Tech Design 相关的工作，界面剩下的事在别的会话并行做。

第一轮做了 Tech Design 之前必须有的三件事：勘察现有代码、把标着「未核实」的几处测掉、列出勘察发现的和 `foundation/` 对不上的地方。用户定了第 4 节的四件事之后，第二轮建了 plan：`kb/plans/coordinator/`。第三轮做了一次两路的独立 review（第 7 节），按结论把 plan 拆成十一期、改了前四期的 spec，又写了第 5、6 期（Coordinator 包、接到 Server 上）的 Tech Design。

实测的脚本和结果在 `kb/plans/coordinator/spikes/`。三份勘察报告在 `tmp/2026-11-30-coordinator-tech-design/`（不进仓库）：`survey-a-server-sessions.md`、`survey-b-protocol-dispatcher.md`、`survey-c-server-host-web.md`，每个结论带文件和行号。

## 1. 实测的结果

环境：Atlas，claude 2.1.332（Agent SDK 0.3.283，Dispatcher 装的那份），codex-cli 0.172.0。做法：手写一个不记连接的 HTTP MCP 服务（不用 MCP SDK，约 100 行：只处理 `POST`，JSON 响应，不发 session id，`GET` 回 405），用 Dispatcher 现有的驱动和选项起真实的 claude 和 codex 去连。

| 要核实的 | 结果 |
|---|---|
| Codex 的 Worker 挂 HTTP MCP | **可以。** 配置里 `[mcp_servers.coordinator] url = "…"` 就够 |
| 两种客户端对不记连接的服务 | **都可以。** claude 会先试一次 `server/discover`、再发一个 `GET` 想开 SSE，都被拒绝后照常工作；codex 不试 |
| 服务重启 | **都能接着用，不用重连。** 服务停着时工具返回一段连接错误，模型看得到；服务回来后下一次调用直接成功 |
| 地址里的 `?role=&name=` | 两边每次请求都原样带着；服务按地址返回不同的工具列表 |
| claude：没有内置工具 | `tools: []`，工具只剩 MCP 的；`settingSources: []` 时读不到项目的 CLAUDE.md |
| claude：只读加 Bash | `tools: ['Read','Grep','Glob','Bash']`，正好这四个加 MCP 的 |
| claude：关掉提问和 plan mode | 不传 `canUseTool`，`disallowedTools` 里列三个工具名。别的工具和用户自己配的 MCP 都在 |
| `isolated` 的 Router 每个 turn 的延迟 | sonnet、context 很小时：调一次工具 3.4 到 3.7 秒，不调工具约 1 秒 |
| MCP 请求带凭据头 | 两边都可以，每个请求都带。claude 用配置里的 `headers`；codex 用 `bearer_token_env_var`，从环境变量里读 |

实测里另外发现两件事：

- **现在的 Claude 代理环境下，claude 连不上本机的 MCP 服务。** Dispatcher 给 claude 的环境是两个代理变量都指向代理、`NO_PROXY` 清空（`apps/dispatcher/src/agents/claude/proxy.ts`）。这样起的 claude，MCP 的状态是 `failed`，服务一个请求都没收到；加上 `NO_PROXY=127.0.0.1` 就正常。codex 不套这层环境，没有这个问题。见 D210。
- **普通 Worker 里 MCP 的工具默认是延后加载的**：藏在 ToolSearch 后面，模型要先搜一次才调得到。MCP 配置里加 `alwaysLoad: true` 就直接在工具列表里。Coordinator 的工具都加上它。

没测的：Codex 上拿掉内置工具、不读 AGENTS.md（第一期 Router 和 `advisor` 只用 Claude，用不到）；`in-project` 的 Router 的延迟和它会不会照着项目说明做事、Worker 密集调用工具时听不听回合中的话、`notify_router` 会不会被拿来报进度（都要有提示词之后才测得了）；子设备上的会话连 Server。

## 2. 现有代码是什么样

只写会改变设计的。

**会话**

- 没有现成的 SessionRunner。六种会话命令都在 3000 多行的 `SessionService` 里直接发，和 Issue 的事务混在一起。网关的 `sendCommand` 本身是干净的，可以做底座。会话包的生命周期要新写，不是抽取。
- 能原样搬进会话包的只有几处纯函数：两种 Agent 的适配层（把原生消息变成 session item）、context 占用的合并、等额度的计算。
- **协议里没有 turn end 这个事件。** Dispatcher 只转发原生消息，回合结束、后台任务还在不在跑，都由 Server 从消息里判断。
- 现有代码里「回合结束」有两层：claude 的 `result` 一到就记一条 turn end；但只有后台任务也清零了，会话才算真的空下来。
- turn end 时没有现成的「最后一条回复」字段，要从 session item 里取。
- 同一条会话的命令之间没有串行化，「打断之后送到」现在靠调用方按顺序等。Dispatcher 的两个驱动自己保证了打断在前的顺序。
- 三条恢复的路径（空闲释放后、Dispatcher 重启后、额度到点后）的判断都挂在 Issue 的状态上。能照搬的是骨架：按设备排队恢复、五分钟内不重复恢复。
- Dispatcher 报来的事件，旧模块遇到不认识的会话 ID 是确认之后丢掉。新旧两套并存时，路由必须排在旧模块前面。

**协议和 Dispatcher**

- `session.start` 加参数要升协议版本（现在 22）：旧的 Dispatcher 会悄悄丢掉不认识的字段。
- 现有的 `role`（`coding`、`side`、`reporter`）把权限和工具捆在一起，对不上「全部、只读加 Bash、没有」三档，新参数要独立于它。
- git 的观测现在都是 Server 发命令去查，Dispatcher 自己不在任何时点观测。`repo.status` 已经返回分支、HEAD、没提交的改动数；Dispatcher 手里没有「上一回合的 HEAD」可以比。
- 没有「建一个空目录」的命令，`session.start` 要求目录已经存在。claude 的会话记录按目录存，恢复必须用同一个目录。
- Server 给会话的地址已有现成的函数：本机用 `127.0.0.1:<端口>`，子设备用配置的公开地址，没配就没有。

**Server 和 Web**

- 现有的路由都要凭据：给界面的要登录，给会话里命令行的要会话凭据。没有不带凭据的先例。
- `/mcp` 要在子设备入口和浏览器入口各登记一次；经中转的隧道只放行 `/api/` 开头的路径，`/mcp` 天然进不去。
- 仓库里没有任何 MCP 的代码和依赖。
- 表名 `sessions`、`session_items`、`session_events` 已经被占。迁移文件只能放在 `apps/server/drizzle/`，安装版只拷这个目录。
- 时间只有「现在几点」可以注入，定时没有抽象。现有做法是定时器加一个可以直接调用的检查函数，测试里手动调。
- Web 的会话面板和输入框绑在 Issue 上。能单独用的是 session item 的渲染和时间线的几个纯函数。
- 发给 Agent 的文字都要是 `packages/prompts` 里的纯函数，不读时钟、不取随机数：batch 上的时间和随机后缀要由 Composer 传进去。

## 3. 我定的技术做法

不影响用户看到的行为。现在在总 plan 的「关键决策」里（K1 到 K16），带理由和否决的备选；那里比这里多几条、也更准，不一致时以它为准。

1. **MCP 服务自己写，不引入 MCP SDK。** 实测证明一个不记连接的服务只要处理四个方法。处理函数放在 Coordinator 包里，不依赖 HTTP 框架；Server 只挂路由。
2. **turn end 由会话包判断。** 适配层搬进包，包从原生消息里认出回合结束，再发自己的 turn end 事件，带上最后一条回复、context 占用、还有几个后台任务在跑。协议不加事件。
3. **git 的事实由会话包在 turn end 时发 `repo.status` 去取**，和上一次记下的 HEAD 比出「这一回合变没变」，附在 turn end 事件上再发出去；取不到就不带。协议不用改，Dispatcher 不用解读输出。`foundation/03-sessions.md` 写的是「由 SessionRunner 观测」，仍然成立，只是形式是一条命令，不是事件上的字段。
4. **`session.start` 加的参数独立于 `role`**：MCP 服务、内置工具的三档、加载不加载项目的说明和设置、关掉提问和 plan mode，另加一个「目录不存在就建」（只允许在 Vibench 根目录下）。升一次协议版本。
5. **会话包自己按会话把命令排成一队**，保证打断之后的话在打断之后送到。
6. **新会话用新的 ID 前缀**，网关按前缀把事件分给新包或旧模块；连接建立时两边各报自己的会话。
7. **表名带前缀**，迁移照旧由 Server 生成。
8. **五种时钟的到点时间都存在数据里**，包提供检查函数，host 定时调它；测试用假时间直接调。和「全部状态都在数据里」是一回事。
9. **会话包的 session item 和现有的同形**，Web 重画样式时可以复用解析和分回合的逻辑。

## 4. 定下的四件事（D209 到 D212）

第一轮末尾提给用户，用户当天都定了。

**D209：Tech Design 放在 `kb/plans/coordinator/`，分八期（第一轮 review 之后拆成了十一期，D213）。** 总 plan 是 `index.md`，PRD 一节只链接到这里的 `prd.md`；每期一份 spec。分期见总 plan 的表。和提的时候有一处不同：第 3、4、5 期各自带上试验台要用的 HTTP 接口，第 6 期只补界面另外要的，这样每期做完都能对着真实的 claude 验。

**D210：Claude 的代理环境为 MCP 开一个口子。** Dispatcher 起带 MCP 的 claude 时，把 MCP 地址的主机放进 `NO_PROXY`，只放这些。现在的规则是 `NO_PROXY` 整个清空（`kb/docs/claude-safety.md`），不改就连不上 Server。主机是 Server 自己给的地址，Anthropic 的流量绕不过去。否决的：让会话里的命令行当 stdio 的转接进程。

**D211：`/mcp` 带凭据，放在请求头里，地址不变。** `foundation/04-mcp.md` 原来定的是不加凭据。勘察发现 `/mcp` 要在子设备入口上开，那个入口在 tailnet 上能访问，而 Router 的工具能开 Worker、给它发话，等于能在这台 Mac 上以全部权限跑任意指令。定下的做法：请求头里带一个由会话 ID 推出的凭据，只用来挡住不是 Vibench 起的调用方；是谁、给哪些工具仍然只看地址，一条会话拿着自己的凭据去调别的地址，程序不拦。用户的话：尽量不动 url 的设计。

**D212：Worker 的回合结束了、后台任务还在跑时，照常叫醒 Router，它的 state 算 `working`。** `worker.turn_end` 上由程序附一句还有几个后台任务在跑。空闲的提醒这期间不计时，停滞的两道线照常算。用户的话：已经遇到过这种情况，claude 有时候会有个不会结束的 background 进程。所以不等后台任务清零再叫醒。

## 5. 对既有文档的改动

- `foundation/04-mcp.md`：「未核实」换成「实测」；地址一节加凭据（D211）；「不做的」改成不防冒用别的地址、凭据挡的是什么。
- `foundation/03-sessions.md`：回合结束时后台任务还在跑（D212）；git 的事实怎么取。
- `foundation/07-coordinator-worker.md`：`working` 的条件和它下面的一段（D212）。
- `foundation/08-thread.md`、`11-main-loop.md`：`worker.turn_end` 多一样事实（D212）。
- `prd.md`：第 3 节第 5 条、5.6 的 state 表、第 12 节。
- `AGENTS.md`：这次会话的记录和「接下来的任务」。
- `kb/docs/claude-safety.md` 没有改：它写的是现在的行为，`NO_PROXY` 的那一句在第 1 期实现时改。

## 6. 工具

第二轮提了一份草案，用户看过：没有问题。第一轮 review 之后又改了几处，现在以各期的 spec 为准，这里不再列全表：

- 第 5 期的工具（开 Worker、发话、归档、写 Status、Decision、Flag、Task、读取）和每个的规则：`kb/plans/coordinator/coordinator-core.md`「这一期的工具」。
- `ask_user`、`cancel_question`、`interrupt_worker`、`set_defaults`、`notify_router`：第 9 期。`remind_me`（D295 改名 `set_reminder`）、列出和取消提醒：第 10 期。（期号是第三轮 review 之后的，见第 9 节。）

定下的几条：读取只有 `list` 和 `read` 两个通用的工具，靠短 ID 的前缀或 Worker 的名字认对象，Router 和 Worker 用同一对，返回多少看是谁调的；Task 的 `status` 和一句话现状合在 `set_task_status`；`links` 由 Router 自己填；不带 role 的 Worker 不传 `role`。

review 之后改的：

- Worker 的名字只用小写字母、数字、连字符，不能长得像短 ID，不能是 `user`、`router`、`system`。
- `record_decision` 去掉 `by`：第一版都是用户定的，Autopilot 在以后。
- `write_status` 第一次必须三段和 `title` 都给，之后不能再改 `title`：用户可能已经改过名。
- `set_task_status` 标 `done` 时带的参数叫 `approval_entry`，必须是一条真实存在的 entry；可以设成 `doing`，`done` 之后可以退回 `submitted`。
- Worker 的 `read` 也接受 Worker 的名字，读到完整的 `charter`：共用目录时「不能碰什么」在那里。
- 开 Worker、发话的返回写「已受理」「已排进它的输入」，不写成已经做完；启动成功不记 entry，失败才记。
- `advisor` 指定 Codex 在工具里就拒绝。
- `set_defaults` 的 `role` 可以不给。提醒能列出、能取消。

## 7. 第一轮 review（2026-12-01）

两路独立的 review：Opus（xhigh）和 Astra。brief 和两份报告在 `tmp/2026-11-30-coordinator-tech-design/`（`review-brief.md`、`review-opus.md`、`review-astra.md`，不进仓库）。两份的结论大半重合，下面是采纳和没采纳的；用户把取舍交给了我（「自己决定采纳哪些」）。

**两路都指出、采纳了的**

- **回合结束的事件只在内存里**：网关在原始事件入库后就向 Dispatcher 确认，之后 Server 一重启，「回合结束了」就丢了。改成先落 outbox，使用者在自己的事务里确认（K20）。
- **命令、查 git、发事件挤在一条队列上**会互相堵，急刹车要等一条输入的回执。拆开：命令按先后发出不互等，查 git 不占这条道（K8、K10）；打断和停的意图落库。
- **第 1 期漏了一处 `NO_PROXY`**（`settings.env` 那一层）。
- **会话包的自动恢复和 Router 的重送会重复动手**；Router 等额度会被当成故障。Router 的会话关掉自动「接着做」，「在等什么」和「失败」分开（K18）。
- **Claude 暂停解除后不能自己恢复**（`claude-safety.md` 现有的规则）。
- **git 的事实**：共用目录时说的是目录不是 Worker；补发的事件不查；Router 不查。
- **凭据会进 claude 的进程参数**。实测 claude 会展开配置里对环境变量的引用，改成写引用（K4）。
- **适配层的边界写错了**：`deriveView` 的依赖里有读请求的函数和几个 Issue 的类型。单独一期搬（`adapter-move.md`）。
- **分期太大**：拆成十一期。
- 工具的几处，见上一节。

**一路指出、采纳了的**

- Opus：`NO_PROXY` 的主机不能由 Server 说了算，Dispatcher 只接受回环和它自己连的 Server 主机（K5）；设备页会把新会话的进程当成没人管的；送达状态 `pending` 和现有契约同名不同义，改叫 `queued`；`settled` 要稳定几秒；host interface 缺的几项；PRD 里的「重新启用」没有对应的工具，改 PRD。
- Astra：Router 重送 batch 会把已经生效的工具再做一遍，重送时附上已经做了的调用（K22）；`ensureCwd` 只解析了根目录，沿途的链接能指到外面；回复全文不能取「最后一条 `assistant_text`」，改成取 harness 自己报的最终回复；MCP 的地址不能存进快照，每次启动现拼（K21）；恢复要写成一张判定表；第 14 条验收标准和 foundation 的总时长那道线矛盾；全局静默里「没送的 entry」要排除只攒着参考用的。

**没采纳的**

| 建议 | 为什么 |
|---|---|
| 用 `repo.changes` 按时间窗取 commit，代替只看 HEAD | 信息更多，但第一版 Router 只要「交了没有」的一个事实；留作以后 |
| 给命令之间加「前置条件」，结果不明时挡住后面的 | 打断和停重复执行没有害处，重启后重发就够；只有输入不能重发，它本来就不重发 |
| 给提醒设时长的上限，免得一个很长的提醒让全局静默失效 | 提醒是 Router 自己留的，留多长是它的决定；能列出、能取消就够 |
| 第 6、7、8 期的接口攒到第 9 期一次加 `API_VERSION` | 那样前面几期没有接口，试验台没法对着真实的 claude 走查 |
| 用 SDK 的 `headersHelper` 传凭据 | 环境变量的引用已经实测可行，更简单 |

**我按用户的授权定、用户没有另外表态的**（D213 到 D216）

- D213：分期从八期拆成十一期（D209 定的是八期）。
- D214：Router 的 batch 重送时附上上一次已经做了的调用，不是原样重送（改了 `foundation/12`）。
- D215：Claude 暂停解除后，Coordinator 要用户点一下继续才接着走（`foundation/12`、`prd.md` 5.8）。这是把现有的安全规则用到 Coordinator 上，用户会多看到一个「继续」。
- D216：归档的 Worker 不能重新启用，要再用就另开一个（改了 `prd.md` 5.6；**这一半被 D244 改掉**：用户可以重新启用）；`record_decision` 第一版不分是谁定的。

## 8. 第二轮 review（2026-12-01）

第 5、6 期（Coordinator 包、接到 Server 上）的 Tech Design 写完后，同样两路：Opus（xhigh）和 Astra。brief 和报告在 `tmp/2026-11-30-coordinator-tech-design/`（`review-brief-2.md`、`review2-opus.md`、`review2-astra.md`）。两份最重的几条是同一件事。

**两路都指出、采纳了的**

- **Router 的回合和 batch 的尝试对不上号。** 原来按「现在正在处理哪个」认一个回合是谁的，又把「不确定送到没有」当成失败。Server 在发送途中重启、用户点重试之后，上一次晚到的回复会被记到这一次上，同一个 batch 被处理两遍。改成：每次尝试记下它送出的那条输入，会话包的回合结束事件带上这个回合收下了哪几条输入，按这个认（K18）；「不确定」单独一种，它的回复晚到了照常记上；重试时没看到上一次的回合结束就换一条会话（K22）。
- **建 batch 和送给 Router 分在两个事务里**，中间重启 Router 会永远停在「在处理」。改成一个事务；两个包统一用「带事务的函数只写数据，再登记一次待会儿看一眼」（K11）。
- **第 5、6 期其实依赖第 4 期**（给结束了的会话送输入、设备离线、Claude 被暂停）。去掉了「可以并行」，第 5 期直接建在第 4 期的事件上；事件表加了默认的一行，处理函数不抛错。
- **进程丢了一律当成坏了**，和 `foundation/12` 相反：dev 每重启一次 Dispatcher 所有 Worker 都显示出错，Router 会另开一批。改成丢了本身不记，记的是恢复了还是恢复不了。
- **调用者的资格查完会过期**：查和执行之间可能已经归档了。在执行工具的事务里再查一次。
- **Worker 的 state 和进入的时间算不准**。会话包记「这一段工作从什么时候开始」「从什么时候安静下来」，state 从这两个时间来。
- **第 6 期太大**：改提示词的轮数没有上限。拆出第 7 期 `coordinator-prompts.md`。
- **host 缺的几项**：Claude 运行方式是按用户存的，Coordinator 记下是谁建的；设备不在线和没有地址是两种拒绝；设备上有哪些 Agent、Model 可选，工具要能校验。

**一路指出、采纳了的**

- Opus：claude 启动时 MCP 没连上，这条会话从头到尾没有工具，重试也救不回来，要按启动失败算；`/mcp` 业务上的拒绝不用 HTTP 403，可能被 harness 当成要重新认证；batch 的格式缺 entry 的 ID 和发给谁；`approval_entry` 只接受用户的话、用户的回答、Worker 的回复；名字、role 的方法和 `charter` 也放进追加的系统提示词，压缩之后还在（改了 `foundation/05`）；第 6 期只做试验台要的六个接口；用户直接说的话不带 `origin`；工具转出的 JSON Schema 要有形状测试；Router 的回合没有任何时钟看着，第 9 期加。
- Astra：Worker 对 Task 的操作要记下是第几个回合，不然回合结束的事件晚到时会算错；工具被拒绝时数据要原样、记录要留下，用 savepoint；Router 的读取不记返回的全文，不然历史会一层套一层；只换 Agent 不给 Model 时不能把另一家的 Model 带过去；`set_task_status` 不让 Router 设 `doing`；Coordinator 包的测试用真的会话包，不另做一个假的；第 6 期每条验收标准靠什么证据看。

**没采纳的**

| 建议 | 为什么 |
|---|---|
| 第 5 期只写结构性的文字，Router 的系统提示词和 role 的方法完全留到第 7 期 | 第 6 期要起真实的会话，得有一版能用的；所以第 5 期留最短的一版 |
| 逐字快照留在 Server 的测试里 | 这些文字是 Coordinator 包拼的，快照放在包里，改文字时不用起 Server 的测试 |
| 试验台加一个「杀掉 Router 进程」的命令 | 要按会话找进程组再发信号，只为一条验收标准。改成重启 stack 的 Dispatcher，再加假 Dispatcher 的测试覆盖 Router 停了的几种 |
| `advisor` 不查 git（我第一版写的，两路都问了依据） | 没有依据，改回查 |

**又定的两条，用户没有另外表态**

- D217：分期从十一期变成十二期（拆出提示词一期）。
- D218：Router 的 batch 重试分两种：看到了上一次的回合结束就在同一条 session 里再送，没看到就换一条 session（改了 `foundation/12`）。

## 9. 第三轮 review（2026-12-01）

用户的要求：还没 review 过的各期，每一期分别让 Neon 和 Astra review，在主会话里汇总，结果和用户确认之后再改。这一轮的对象是第二轮之后大改过的 Coordinator 包、接到 Server 上，和新拆出来的提示词一期，一期一份 brief、两份报告，在 `tmp/2026-11-30-coordinator-tech-design/`（`review3-brief-p{5,6,7}.md`、`review3-p{5,6,7}-{neon,astra}.md`，文件名里的期号是这一轮之前的）。

**这一节之前的各节用的是旧期号。** 这一轮把 Coordinator 包拆成了两期，后面的各加一：

| 这一轮之前 | 现在 |
|---|---|
| 第 5 期 Coordinator 包 | 第 5 期 `coordinator-loop`（主循环和接缝）、第 6 期 `coordinator-core`（其余） |
| 第 6 期 接到 Server 上 | 第 7 期 |
| 第 7 期 提示词 | 第 8 期 |
| 第 8、9、10、11、12 期 | 第 9、10、11、12、13 期 |

**最重的一条：Router 的回合认不回尝试。** 第二轮定的「按这个回合收下了哪几条输入认」，会话包那边只在回执到了时才记得下来。Server 在回执前重启，输入成了结果不明，之后 Router 的回复对不上任何尝试，Router 永远停着。两路都指出，对着代码核实了：`session.send` 只有会话 ID 和文字，Claude 的驱动自己生成 uuid，它出现在 claude 报回的原生消息里，但 Server 不知道它对应哪条输入。改法是 K24。

**两路都指出、采纳了的**

- 输入的归属（K24，改第 1、3 期）：`session.send` 带 `inputId`，会话包从原生消息认；Codex 和没有回显的回合用推断兜底。
- Router 的等待、暂停、失败共用一个重试入口。改成四种状态（`idle`、`processing`、`waiting`、`stopped`），重试按那一刻的事实定，往同一条会话里再送之前要它还能用（K18、K22，`foundation/12`）。
- 会话事件的表不全：`released`、`stopped`、`exited`、`shutdown` 落进兜底行，兜底行会把新的 batch 判死。每种各写一行，兜底只记日志。Worker 撞额度、被暂停不叫醒 Router；「没有自动恢复」分还能恢复和不能恢复。
- 去重靠 entry 上的来源标记不够：处理事件时先认领（K20）；outbox 的唯一键换成按来源编的字符串。
- 调用者的身份三份文档三种说法：按会话 ID 查登记，地址只核对（K25）；入口处的拒绝不记 entry。
- Worker 的 state 从原来的列算不出来：会话包加 `ended_at`、`recovery_failed`、等待的开始时间；「在工作」到 `settled` 才结束。
- Coordinator 包的测试绕过了接缝：两套测试环境，重启、重试那几条必须用真的 Router harness 实现。
- Coordinator 包一期过大：拆成两期。
- 接到 Server 上那一期：默认 Agent 写错了（`deviceDefaultSelection` 不会换 Agent）；`agentCatalog` 要一个同步的读法；提交的顺序；`/mcp` 的 405、请求体、数组和通知；试验台的 `watch` 会把「待送」印成「不送」；验真实工具表的接法；迁移的差异检查怎么做、提前到第 3 期；接口的状态码、错误码、类型的名字。
- 提示词那一期：故事在 `Q1` 处走不下去，分成两段、原则和提问的渠道分开写；结束的条件有回归的漏洞；走查的项目要克隆进 stack；`prd.md` 5.9 不全；验收标准逐条怎么看；文字用英文；Codex 上追加的那一段要实测；能改哪些文件。
- assignment 的主键里有时间；Worker 调工具时是第几个回合；Composer 漏了额度到点的那句话；「看一眼」出错会让进程退出；重试的文字要从原文拼。

**一路指出、采纳了的**

- Neon：启动命令还没发出去就重启，对账会把这条会话判成丢了（记下发没发出）；`uncertain` 的尝试算还开着，它期间的工具调用记到它名下；end 时不给 Router 的会话记结束时间，否则 reopen 接不上；协议的 `exited`、`shutdown` 归到哪；启动失败只报一次；启动时设备还没连上会留下一对假的「在等设备、回来了」（加宽限）；启动命令遇到离线不算启动失败；换 Model 没给 Effort 时清掉 Effort，校验 Effort；`list`、`read` 按调用者给不同的参数说明；Worker 的公开信息带上 Agent 和 Model；第 8、9 期（旧期号）没接提示词那一期推迟过去的；给正在工作的 Worker 发话可以提前到提示词那一期验；几处过期的期号。
- Astra：同一条会话的 git 查询要一个接一个，不然基线会被倒着写；自动送的两句话要带着使用者给的 `origin`；事件的处理函数按 `owner` 注册；新建时几种拒绝按实际看到的事实命名；Claude 运行方式在开会话时取一次、恢复时沿用；batch 的原文单独存，重试从它拼；「Router 停下了」要有一条稳定的记录可以指过去。

**没采纳的**

| 建议 | 为什么 |
|---|---|
| MCP 的写操作做请求级的去重，防 HTTP 响应丢了之后模型重发 | 第一版走本机回环；重发在 Thread 上看得见。spec 里写明保证到哪为止 |
| 程序禁止拿做这个 Task 的 Worker 的回复当认可 | 做 review 的 Worker 也可能被交过同一个 Task，硬禁会误伤。留给提示词，spec 里写明是有意的 |
| 从 user 回显的文字去匹配输入 | 文字匹配脆弱；用 `inputId` |
| 把 Worker 调工具和原生的工具调用 item 关联起来定回合 | 太重；按「不在回合里就算下一个」已经对得上 |
| 普通 Worker 的 Coordinator MCP 也标成必须连上 | 没有它 Worker 照样能干活，只是读不到信息板 |
| 给 `pnpm stack` 加 `clone-repo`、给试验台加 `metrics` | 步骤写进 spec；量延迟用一段只读的查询 |
| 接到 Server 上那一期再拆 | 两路都认为拆出提示词之后大小合适 |

**用户定的**（2026-12-01，D219 到 D225）

- D219：`session.send` 加 `inputId`，改第 1 期的协议（K24）。
- D220：调用者的身份按会话 ID 认，地址只核对。改掉了 D211 里「是谁、给哪些工具仍然只看地址，程序不拦」那一句（K25，`foundation/04`）。
- D221：Coordinator 包拆成两期，先做主循环和接缝。十二期变十三期。
- D222：没有 Claude 的设备拒绝新建 Coordinator。
- D223：`design`、`plan`、`execute` 的方法各只写一句它交什么：`design` 交设计稿，需要时也做设计相关的 plan；`plan` 交规划；`execute` 执行代码。不写它们能不能改代码、产出放在哪，免得影响实际的表现（`prd.md` 5.9）。
- D224：提示词那一期最多三轮。
- D225：第 3、4 期（会话包）按这一轮的结论改完之后，各补一轮 Neon 加 Astra 的 review；第 1、2 期不用。

上面「采纳了的」各条，用户是随汇总一起确认的，没有逐条表态。

## 10. 第四轮 review（2026-12-01）

对象是第三轮之后改过的会话包两期：第 3 期 `sessions-package`、第 4 期 `sessions-recovery`（D225）。Neon 和 Astra 各一路，brief 和四份报告在 `tmp/2026-11-30-coordinator-tech-design/`（`review4-brief-p{3,4}.md`、`review4-p{3,4}-{neon,astra}.md`）。两路的结论一样：先改再实施。汇总和用户过了一遍，他回的是「都按建议来」，七条记成 D226 到 D232。两份 spec 都重写了，下游的第 1、5、6、7、9、10 期跟着接口改了。

实现第 1 期的那条会话（`tmp/2026-12-01-coordinator-backend/`）这时已经实测出两件事，这一轮的两条最重的结论靠它们定下来（`kb/docs/claude-code-behavior.md` N4、N8、N9）：

- claude 回合结束的 `result` 上有 `user_message_uuids`，列着这个回合处理的全部输入，回合中途并进来的也在；空闲时连送两条是两个回合，各带各的。
- 不带 `prompt` 启动的 claude，`system/init` 要等第一条输入才出现；SDK 有 `mcpServerStatus()` 可以主动查。

**两路都指出、对着代码核实了、采纳了的**

- **输入归哪个回合定得太早。** 第三轮定的三层里，回执那一层会把输入归给「当时的回合」，而 claude 的驱动在输入进队列（`command_lifecycle` 的 `queued`）时就给回执（`sdk-driver.ts` 的 `acceptedInputUuid`）。排到下一个回合的输入会被归错，Router 会把下一个回合判成 `stray`。改成：送达和归属分开，归属只在回合结束时按 `result.user_message_uuids` 定（K24，D226）。
- **必须连上的 MCP 在第一条输入之前查不到。** 改成 Dispatcher 启动后主动查，结果带在 `session.started` 上（K28，D228）。
- **Router 第一次启动途中丢了进程会永远停在 `processing`。** 第 5 期见输入还排着就不管，第 4 期因为关着自动送话只报告。改成：有排着的输入就带着它们回来，不看自动送话；一条输入都没收下过的会话重新启动，不用 harness 的恢复（那时它还没有存下记录）。
- **事件晚交付时读当前状态会判错**，第 5 期还读不到输入是排着还是已经交出。事件带着发生时的快照；`send` 返回输入的 item ID；`resume` 能进事务；会话包给出「现在什么挡着它发命令」。
- **「在工作」两头都判错。** claude 的 `turnActive` 要到第一条 assistant 消息才是真，之前的几十秒会误报安静下来；反过来只是排着输入、回合刚结束的几秒里也算在工作，丢了会误送「接着做」。改成：收下了还没处理的输入也算在工作；进程没了时把「当时在不在工作」另存一份快照，定义比「在工作」窄。
- **Claude 暂停解除后会自动发命令。** 一个 `wait` 字段放不下同时成立的几种等待，等额度时进了暂停，解除后到点照样自动继续。改成三样分开存，「要人批准」是发启动命令和输入之前都要过的门（K26、K27）。
- **额度的时间算不出来**：最近一次额度观察没地方存，连着撞的次数在清等待时丢了，撞额度之后的空回合没处理。`planWait` 连它要的输入一起搬；任何输入送给在等额度的会话都算一次继续。
- **正常重启 Dispatcher 会把在工作的会话打成失败**：实时到的 `shutdown` 触发立刻恢复，命令发给正在退出的 Dispatcher。和旧模块一样等它的下一次连接。
- **启动命令超时不等于启动失败**；打断的记号一列两用，重启后可能打断下一个回合。启动分「写出去之前被拒」「没有回音」「明确失败」三种；打断记着它针对第几个回合。
- **恢复的途中 Server 重启**，内存里的「接下来要送什么」会丢。认领恢复时把这次启动是什么、要送的话都写进库。
- **恢复的七个条件混着「等一等」和「放弃」**：补发没完、设备离线、等额度、被暂停都不该报「没有恢复」。
- **新旧并存漏了四处**：额度表的外键指向旧会话表，一写就报错；设备页的进程行必填 Issue 的字段；应急停要改的是 `runtime.ts`；设备的运行中会话数只查旧表。
- outbox 的去重键用会话行上的计数编，不用时间；每条会话只交最早的一条，它处理失败也挡住后面的。
- git：5 秒从事件入库算起，不随积压的回合数增长；迟到的结果不写回；是不是补发的事件按 hello 的 `lastSeq` 判断，不比两台机器的时钟。
- `welcome` 之后才能发命令，对账只写数据；旧事件补完之前不发命令。
- 空闲释放：0 是关掉；释放途中来的输入等释放有了结果再送；停的命令超时要撤回。
- Codex 的最终回复 `turn/completed` 里不带，要在回合中记下；`turn_ended` 加错误的文字；自动拒绝请求的意图落库。
- K23 的比较细节（用哪个建表的入口、不比列的位置、比外键的动作和部分索引的条件）；验收标准和测试帮手的缺口。

我自己写第 9、10 期时发现的三处（停会话时排着的输入、恢复失败怎么报、`resume` 一条空闲时被暂停的会话），两路也各自撞到了，一起改了。

**没采纳的**

| 建议 | 为什么 |
|---|---|
| Astra：所有命令共享一个持久的先后表，每个控制意图绑定进程的代次 | 输入本来就有先后；打断记下它针对的回合和排在哪条输入之后就够 |
| Astra：启动尝试分五种持久的状态 | 只加「发出去了没有回音」一种，靠 `session.started`、下一次对账和一个时限收口 |
| Astra：运行中的会话所在的设备断线时也报告（另做连接的观测） | 包不知道进程还在不在；第 10 期标停滞之前自己看设备在不在线 |
| Astra：`currentTurn` 在事件和 MCP 调用乱序时差一个回合 | 只影响 Worker 对 Task 的操作挂在哪一块；写明前提 |
| Neon：把 `declineRequest` 挪进第 2 期搬走的适配层 | 第 2 期已经定了范围 |
| 把第 3 期再拆小 | 两路都说不必；改成实施时先用录下的真实消息把语义钉死，再接网关 |
| 运行中出错退出的会话也自动恢复一次 | 见 D229 |

**用户定的**（2026-12-01，D226 到 D232，他回的是「都按建议来」）

- D226：输入的归属看 `result.user_message_uuids`，回执只表示收下了；Router 不采信推断出来的归属。改写了 K24。
- D227：Codex 的归属不改协议。恰好一条候选时才推断，否则不标是回哪一条。Codex 只当 Worker，说不清只影响 Thread 上的引用。
- D228：必须连上的 MCP：Dispatcher 启动完成后查一次 `mcpServerStatus()`，结果带在 `session.started` 上（v23 加一个字段），没连上按启动失败。第 1 期补一条真实检查，确认第一条输入之前查得到（K28）。
- D229：单个 Agent 进程被杀或出错退出（Dispatcher 报 `failed`）不自动恢复，和旧模块一致。Thread 上记一条，Router 再发话它就回来。第 4、10 期的验收标准改成三种：只杀 Agent 进程、Dispatcher 崩掉、Dispatcher 正常重启。
- D230：设备页：第 3 期不列出新会话的进程，也不算没人管的，只把运行中会话数加上；列出来、改 HTTP 契约挪到第 7 期。
- D231：把附件送到设备（`deliverFiles`）从第 4 期挪到第 9 期，和它唯一的使用者一起设计。
- D232：顺序。改完第 3、4 期后先把下游各期跟着接口改一遍，再派第 9、10 期的 review。第 3、4 期改完不再过第五轮文档 review，由实施的第一步用录下的真实消息时序来验。

上面「采纳了的」各条，用户是随汇总一起确认的，没有逐条表态。

**要转告实现那条会话的**：第 1 期多了一样（`session.started` 的 `mcpServers` 和它的真实检查，验收标准 9）；它问的「Router 的第一条输入走 `session.start` 的 `prompt` 就没有 ID」，答案是 spec 已经定了不带 `prompt` 启动再 `send`，不用改协议；它实测的 `result.user_message_uuids` 已经是第 3 期定归属的依据；N4（MCP 服务晚起）第 3 期不处理，理由写在它的「风险与待定」。第 3、4 期按这一版开工。

## 11. 第五轮 review（2026-12-01）

对象是第 9 期 `coordinator-interactions`、第 10 期 `clocks-and-recovery`，和新写的第 11 期 `http-and-push`。第 9、10 期 Neon 和 Astra 各一路；第 11 期先只有 Astra 一份（Neon 做到一半撞了额度），按它重写之后 Neon 补了一份（`review5b-brief-p11.md`、`review5b-p11-neon.md`）。brief 和五份报告在 `tmp/2026-11-30-coordinator-tech-design/`（`review5-brief-p{9,10,11}.md`、`review5-p{9,10}-{neon,astra}.md`、`review5-p11-astra.md`）。三期每期都查出十来条，大多在跨期的接缝上，有几条要回头改第 3、4、5 期。

我先给用户写了汇总和八条要他定的。他没有逐条回，说的是三件事（2026-12-01），记成 D233 到 D235；其余的由我按 D235 定，记成 D236 到 D241。

**用户定的**

- **D233：Claude 暂停不管这么宽。** 原话的意思：发生暂停时，整个 Router 停止工作、所有 Claude 的 Worker 停止工作就可以了；人做了什么操作不管，只要确保此时临时停下；这个功能以后可能拆掉，不让它对系统有过度的侵入。第四轮定的「要人批准」（每条会话记一个 `hold`，所有出路都过它，用户点「继续」才解开）整套拿掉：会话包的 `hold`、`resume`、`guardChanged`，第 5 期 Router 接口的 `resume`、`blocked`，第 10 期的 `continueAfterHalt` 和它的接口、按钮。两路 reviewer 在第 10 期列为第一条的「三条路绕过批准」因此不用逐条修。
  - 落成的样子：暂停是「设备够不着」的一种，和设备离线走同一条路。暂停期间不向 Claude 的会话发启动命令和输入，要发的留着；被暂停停掉的会话和进程丢了的一样办（`halted` 和 `lost` 同一张表）；解除之后留着的命令由下一次 `tick` 接着发，排着要恢复的接着恢复。包不记谁被挡过。拆这个功能时去掉发命令之前的那一道门就行。
  - **这里有一处是我读他的话定的**：解除之后自己接着走，不要人再点什么。另一种读法是「暂停时停下，之后由人用普通的重试重新开始」（和 Issue 的会话在解除后等人手动恢复一致）。我选前一种，因为它不需要任何暂停专用的规则；要改成后一种，是把 `halted` 从 `lost` 那几行挪到 `failed` 那一行（不自动恢复），再让第 5 期在重试被暂停挡住时停下。
- **D234：这一轮的开发不考虑第二台机器的连接和验证，都在主设备上。** 第 9 期在 node 上的验收标准删掉；第 7 期新建时拒绝不是经回环连上来的设备上的项目（422 `coordinator_device_not_local`），`/mcp` 不登记进子设备入口；第 1 期和总 plan 的风险里改成这一版不支持、没有验证过。
- **D235：review 的做法。** 只要有两个 reviewer 帮着找问题，结果由主会话自己定，不用每一轮和他确认。「每期让 Neon 和 Astra 各 review 一次」不变。

**我按 D235 定的**

- D236：第 9、10 期期号不变，各分两步合入。9a 是 Question、直通、打断、end 和 reopen、Router 的模式、小工具，9b 是附件；10a 是换 session、简报、故障、额度，10b 是五种时钟和提醒。两路都说这两期过大。这两期改完不再过一轮文档 review，和第 3、4 期一样在实施时用接缝的测试验（这是我的判断：两轮下来每期都查出十来条，大多是跨期接缝，继续在文档上磨的收益在降）。
- D237：Router 等额度没到点时，用户可以手动重试；任何输入送给在等额度的会话都算一次「继续」。连着撞到第 4 次起要人来管，和旧模块的 `planWait` 一致（spec 原来写成了第 3 次）。
- D238（2026-12-20 修订）：Router 的实测用量严格超过阈值后，在空闲时收到下一批消息或可复用会话的重试才按用量换会话。主机默认 15 万 token，用户可只改当前会话，按 1K 调节到小于窗口容量的最大整 K。保存本身不触发切换，新会话恢复主机默认。用户在 `advisor` 的会话里直接谈时只提示用量，手动点「换一条会话」。交回总结沿用直聊规则，以免先换会话丢掉要总结的对话。Router 再派活或用户在 Router 栏 `@名字` 时才按派活阈值判断。百万窗口用到 130,257 token 就换会打断讨论，派活阈值因此从 12 万调到 40 万。按用户最终决定，所有窗口统一用固定 40 万，窗口未知也一样。20 万、25.84 万等小窗口达不到这条线，Coordinator 不会仅因用量换会话。缓存过期且用量超过 3 万时，各种输入仍会触发换会话。
- D239：通知的承诺是「一件事落库一次、尽力投递、可能重复，带稳定的 ID 去重」，不说恰好一次；不做「有人开着页面就不发」（后台开着的笔记本会把通知吞掉）。
- D240：第 11 期先按 Astra 一路的意见重写，Neon review 重写后的版本，省一轮。
- D241：第 11 期分两步合入。11a 是读的模型、推送和页面那一半的收敛，11b 是通知；两步之间只共用 `crd_notices`。`API_VERSION` 各加一次：指纹只能追加，记了之后再改形状就得再加，原来写的「第二段末尾加一次、第三段不动接口」守不住。两路都 review 过了，这一期不再过文档 review。

**采纳了的，按期**

回头改源头的（第 3、4、5 期）：

- **打断按「有没有回合可打断」分三种，如实返回。** claude 收下输入到第一条 assistant 消息之间适配层说它不在回合里，那时打断不记针对的回合，回合随后以 `error_during_execution` 结束会被认成出错并叫醒 Router。只剩后台任务时协议的打断什么都停不了，原来却记「已打断」。
- **停记着它停的是哪条输入之前的话**（`stop_after`）。end 之后马上 reopen 再说话，新话原来会被还没落地的旧「停」判成失败。`ended` 的事件上带「是不是使用者要它停的」和跟着这次结束记成失败的输入。
- **item 的 ID 是自增的整数，每条 item 记着自己属于第几个回合**（K13 改写）。带前缀的字符串 ID 让 Web 现有的游标和缓存都用不了；`in-project` 的 Router 同步内置工具调用时拿「读的那一刻是第几个回合」必然差一个。读 item 只经包的 `items`、`item`。
- `last_output_at` 只在产生了 item 的原生消息上更新、每次启动成功时清掉；`context_usage` 的字段写明。
- Dispatcher 的 `stop` 接得住启动途中的会话（现有代码会报 `session_not_found`，而进程随后照样起来）。
- 第 5 期的重试表改成三行，三行都不看设备此刻够不够得着、额度到没到点；对 `crd_` 表的写都经一层 `store.ts`。

第 9 期（整份重写）：

- 带附件的直通不被后面的纯文字直通插队；附件传完的回调先看 Coordinator 还是不是 `open`，不会把 end 了的 Worker 拉活。
- `pendingForRouter` 给出「可投递的前缀」：留着的 entry 挡住后面的，作废的跳过。`pump`、`tick` 和第 10 期的全局静默都用它。原来留着或作废的 entry 会让主循环建空 batch，一条作废的附件消息让全局静默永久失效。
- end 按 Router 当时的状态分四种；reopen 不走会被拒绝的路；end 时排着的直通标成作废。
- `in-project` 的内置工具调用用 item 自己的回合号；Router 自己开的回合进行时不送新 batch，它里面的 MCP 调用不记到别的 batch 名下。
- Question 的校验、HTTP 的状态码和返回形状、`features` 的默认、提示词的几处缺口、`deliverFiles` 的错误码和边界。
- 通知从 9a 起先落库（`crd_notices` 和 `notices.record`），投递在第 11 期。

第 10 期（整份重写）：

- 换会话只看会话是不是死的（`dead`），不看 Worker 的 `error`：只是被杀或出错退出的会话再有输入会回来（D229）。换新会话时认下旧会话没送出的话、从简报里排除它们，不会送两遍；事件和新发的话谁先到都不丢。
- `switchRouterSession` 在 Router 停着时当场生效。Router 的回合超时从输入送达算，离线、补发、刚重启时不算。
- 三种时钟的记账重写：停滞的总时长线只叫醒一次、按回合所处的阶段取起点；全局静默的「有起色」看 Thread 上有没有新的要处理的 entry，加倍不再被自己的提醒清零；停了很久之后每种时钟最多响一次，下次时间从现在算。
- 同一刻到点的提醒合成一条 entry；提醒的工具标成有副作用。
- 阈值是包的选项，不做成 11 个环境变量。

第 11 期（按 Astra 一路重写）：

- 读的结果和推送都带一个只增的读序号 `rev`，页面只留大的；Thread 按连续的段存，接不上就补读。原来重连后拿到一条新 entry 会跳过断线期间的整段，读接口和推送乱序时已回答的答题卡会变回可答。
- entry 分成不变的一半和 `placement`（归属、留着没有），页上带涉及的块的摘要，一页自己画得成块。
- Worker 的 item 走现有的两条会话读路由（按 `owns` 分流），Web 的补读、往上翻、详情都不用改。
- 通知：业务事实在 `crd_notices`，Server 另按订阅记投递；发之前核对这件事还成立；四种的触发条件收紧。
- 给了一张「界面上哪一样从哪来」的表；整份推送有大小的上界。

第 11 期，Neon review 重写后的版本（`review5b-p11-neon.md`，20 条，其中 9 条它判为会做不成或做错；对着上游各期和代码核过，属实的都改了）：

- **`stableSeq` 会被一个 `stray` 的回合永远卡住。** 水位的第三样原来是「归属还是空的内置工具调用」，而 Router 自己开的回合里的调用归属永远是空。改成「Router 现在这条会话的、回合号大于 `last_turn` 的」。
- **水位以下的 entry 有两处会被事后改。** end 时没送到 Worker 的直通会被标成没有送出，哪怕 Router 早就在一个处理完的 batch 里看过它：第 9 期改成只标还没进 batch 的，进了的另记一条给用户看的系统记录。第 10 期换会话时会改 entry 上的会话 ID：第 5 期把「产生它的会话」（`session_id`、`turn`，不改）和「它作为输入进了哪条会话」（`input_session`、`input_item`，可以改指；运行时分层第 5 期起 `input_item` 换成输入 ID `input_id`）拆成两组列，对外只给前一组。
- **读的代次写进这一期的两个纯函数模块。** Web 现有的「跨了重连的读丢掉」只管时间线，别的查询在途的那一次照样会写进缓存；Server 重启后 `rev` 从头数，一个重启前发出的读带着大数回来会盖掉新值并挡住之后所有的推送。
- **Thread 的事件太大时带 `stale`，页面照重连之后的办法重读。** 原来只发两个水位：一下送出去两百条排着的话时没有新的 `seq`，页面永远不会去读，那批话一直显示成排着。空的 Thread 算一段接着末尾的空段，否则第一条 entry 接不上。
- **`changes.ts` 的声明补了三处**：写 entry 也标 `router`（排着几条、留着的是从 entry 现算的）和 Worker 的状态（最近的 git 事实晚几秒才落库）；`crd_read_marks` 声明成什么都不标；一条语句改几条 entry 时每条的 `seq` 都要拿到。
- **Worker 拆成两部分**：`workers`（登记的那一半，带 `charter` 和会话清单）和 `workerStates`（现在怎样）。合在一起时任何一个 Worker 换一步，所有人的 `charter` 都要重发，二十个 Worker 一份有几十上百 KiB。
- **通知**：`check` 先看 Coordinator 还 `open`（end 不动 Router 停着的状态和挡路的 Flag，原来只有 Question 查了）；Flag 的「还是这一次挡路」改成查有没有更新的一行；记账只记自己认领的那一次；`sendCoordinator` 返回四种结果；清理经包的 `purge`。验收标准 4 里「等额度要人来管的不发通知」和正文矛盾，改成发。
- **service worker 对每条推送都显示**，不比 `occurrence`。原来写的「迟到的旧的不替换新的」要跳过显示，Safari 攒够几次不显示的推送会吊销订阅。
- **界面要而上游没有的五样补上**：Flag 的 `state` 和时间；`crd_coordinators.ended_at`（9a）；Router 会话的 `last_turn` 对外给；会话行的 `activity_since`（第 3 期）；Worker 会话为什么被换掉（10a 的 `ended_reason`）。
- 第 3 期的 `item` 加一个不带 `detail` 的选项（推送用，否则每次工具调用把最大 64 KiB 的全文推上连接）；`onChange` 把新建的和改了的 item 分开报。
- 验收标准 9 挪到 `apps/e2e/test/tunnel.test.ts`：这一期 Web 的 `PushStream` 还不会订阅 Coordinator，托管的浏览器检查里没有入口。
- 测试的搭法三处：500 毫秒的合并用注入的定时（harness 的 `Clock` 管不到 `setTimeout`）；崩溃用 harness 新加的 `crash()`；FakeServer 发 `ready` 的那一处是类型断言，要手动补。
- 接口的边界、`rev` 带在哪些返回上、`api-contract.ts` 漏登记的几条、`attention` 截断时的次序，照它列的补了。

**没采纳的**

| 建议 | 为什么 |
|---|---|
| 两路：把「设备此刻暂停」和「这条会话要人批准」拆成两个独立的事实，自动的路绝不批准 | D233：后一个事实整个不要了 |
| Astra：给推送存历史，按序号补发 | 带读序号、接不上就重读已经够 |
| Neon：第 10 期的阈值做成环境变量并补齐名字和校验 | 做成包的选项，第 13 期看实际再决定暴露哪些 |
| Neon：Router 自动重试之间加退避；合并连着三条「停下了」的记录 | 记进第 10 期的风险 |
| 两路：加一条取消「留着的附件消息」的命令 | 记进第 9 期的风险 |
| Astra：第 9 期分三步、第 10 期分三步 | 各分两步 |
| Astra：等额度没到点时拒绝手动重试 | D237 |
| Astra：换会话时把连着撞额度的次数带到新会话 | 记进第 10 期的风险 |
| Astra：给客户端的消息加幂等的 ID | 记进第 9 期的「不做的事」 |
| Astra：不重连就能换推送的订阅 | 限住重连后重读的量，换订阅还是重连 |
| Neon：node 的实机验证挪到发布之后单独做 | D234：这一轮不验 |
| Neon（第 11 期）：service worker 用 `getNotifications` 找到已显示的那条，迟到的旧的来了就把新的原样再显示一遍 | 不比先后了：每条都显示、后到的替换先到的，差别只是 Question 那句「等了多久」旧一点 |
| Neon（第 11 期）：加一条读附件字节的路由 | 画稿上附件只有图标和文件名；写进「不做的事」 |
| Neon（第 11 期）：`workers` 太大时放宽 500 毫秒的合并 | 拆成两部分，变得勤的那一半本来就小 |
| Neon（第 11 期）：会话包的 `items` 加按单个回合过滤 | 取到的那条不是这个回合的就给空，够用 |
| Neon（第 11 期）：全貌里给「是不是 worktree」 | 第 12 期先按「和 Coordinator 的目录不同」标，不够再加 |

**要转告实现那条会话的**：第 3、4 期在它开工之前又改了一次，以 spec 现在的版本为准。和第四轮那一版不同的：没有 `hold`、`resume`、`guardChanged`，暂停并进「设备够不着」；`interrupt` 有返回值；停多了 `stop_after`，`ended` 多了 `stopRequested`、`failed`；item 的 ID 是整数、带 `turn`，读 item 是 `items`、`item`；第 3 期多了一处 Dispatcher 的改动（`stop` 接住启动途中的会话）。Neon review 第 11 期之后第 3 期又加了三样小的：会话行的 `activity_since`；`item` 可以不带 `detail`；`onChange` 把新建的和改了的 item 分开报。第 5 期 entry 上多一列 `input_session`（和 `session_id` 分开）。实现那条会话做完第 2 期时报了一处缺口，也补了：第 3 期起入库由包自己过 `deriveView`，包要自己建 Codex 的适配器，而拒绝请求的文字只能由 host 给（K15），host interface 里原来没有这一项，加了 `codexDeclined`（它提的 A；B 是 host 直接给两个适配器，没采纳：哪个 Agent 配哪个适配器留在包里定）。

## 12. 第六轮 review（2026-12-01）

用户要的：第 5 到 8 期简单再 review 一遍，只用 Claude，着重看别的期的改动落到这四期上造成的影响。派了两个 Claude（herdr 里各一个 tab），一个看第 5、6 期，一个看第 7、8 期，brief 是 `tmp/2026-11-30-coordinator-tech-design/review6-brief.md`，报告是同目录的 `review6-p5-p6-claude.md`、`review6-p7-p8-claude.md`。对着 spec 和代码核过，按 D235 自己定。

两份报告都说 D233 拿掉的东西、输入和 item 的 ID、`stop_after`、打断的返回、重试表、`store.ts`、entry 上两组列这些已经跟干净了。没跟上的集中在三类：后几期引用了第 5、6 期没有定义的东西；第 7 期的验收标准还是第四轮之前的行为；同一样东西几期说法不同。

我定的两件：

- D242：Claude 被暂停时新建 Coordinator 被拒（现有的 409 `claude_halted`）。第 7 期原来写「暂停不挡新建」，但新建要先问设备的 Claude 有哪些 Model，而 `AgentDirectory.list` 暂停时不去问、直接给这个错误。reviewer 建议用上一次的答复绕过去；我按 D233 选了不绕：和暂停时启动 Issue 一样被拒，不为暂停另写一条路。新建之后才暂停的照第 5 期，输入留着、解除之后自己发。
- D243：Worker 的 `error` 是两种。第 6 期把「进程运行中出错退出、还没人再发话」也算 `error`（D229 之后它再发话会回来），`foundation/07` 和 `prd.md` 5.6 写的还是「恢复不了」。保留第 6 期的做法，改了 foundation 和 PRD 的说明：进程出过错是用户想在列表上看到的，标成 `idle` 就看不出来了；界面按原因分开写。

采纳的：

- **控制层绕过了 K18**（第 9 期）。`say` 返回里的 `blocked` 和 `pump` 的「正在回合里」原来直接读会话包，第 5 期的边界测试会挂。Router 的接口第 9 期加 `blocked(tx)`、`describe()` 多一样；Worker 那边由 `src/workers/` 给 `blocked(tx, name)`。第 9 期标 `dropped` 的那段从 `src/control/events.ts` 挪进 `src/workers/sessions.ts`。
- **给 Worker 送输入的那一个入口第 6 期没有定义**，第 9、10 期都当它已经在了。第 6 期定 `sendToWorker`：查归档和会话死没死、调 `send`、返回会话 ID 和 item ID；`open_worker`、`message_worker` 都经它。
- **`ended` 上的 `handed` 第 6 期没有用**：Router 给正在工作的 Worker 发的话交出去了、还没被回合处理时进程丢了，第 4 期不会再送，`recovered` 也不带它，这句指令可能悄悄没了。第 6 期对这种情况记一条要 Router 处理的系统记录。claude 恢复之后还处理不处理这样的话没有实测过，第 3、4 期收样本时顺手确认。
- **`router.call` 的回合号取不到**：K18 加 `currentTurn(tx)`，放进工具的上下文。
- **Coordinator 包的 `close()` 提前到第 5 期**（原来第 9 期才加，第 5 期的重启测试却要用）。
- `router_reason` 加 `rearms` 和 `error`；`failed(...)` 回报带原始的错误；Worker 的 `error` 第二个条件加「不是使用者要它停的」；`routerDir` 给不出时这次尝试直接 `failed`；`owner` 固定是 `coordinator`；读取加「最近 n 个 batch」和 `ownerOfSession`；`onChange` 的三处说法对齐。
- **`agentCatalog` 两期两种形状**：统一成按 Agent 给三种结果（知道有、知道没有、不知道）。原来第 6 期读成「整台设备知道或不知道」的话，新建时只问过 Claude，Router 开 Codex 的 Worker 会被当成「设备上没有」拒掉。新建时顺带问一次 Codex，不等结果。
- **第 7 期验收标准 5 的重启一条**照第 5 期验收标准 6 的三支重写：重启之后不会立刻「不确定送到没有」，要等设备连上、旧事件补完。验收标准 2 改成看 `session.started` 的 MCP 状态和第一个回合的 `system/init`（K28：启动时不报工具），并加一个普通的 Claude Worker（K16 说的是它）。
- **设备页不加新的错误码**：释放对 `as_` 的会话是现有的 404，结束是现有的 409 `process_not_unattributed`，不动 `/api/sessions/` 下的路由。原来写的 409 `coordinator_process` 删了。
- 假 Dispatcher 扮 Router 时要带 `mcpServers` 和输入的 ID，写进实施步骤；entry 对外只给 `session_id`、`turn`；截断上限和 batch 条数不做成环境变量，用包的默认值；`dump-tools.ts` 按调用者各出一组；`host_tag` 存项目的 ID。
- 第 8 期：验收标准 14 用 Claude 的 Worker 验；量延迟从 item 的回合号取，不扫原生事件；试验台加 `export`。
- 第 4 期：恢复的那次启动 MCP 没连上，算 `recovery_failed`、`retryable` 是真。K13、K18 的措辞对齐。

没采纳的：

| 意见 | 原因 |
|---|---|
| 暂停时用 `lastAnswer` 比 Model、没有就不比，照建 | D242：为暂停多写一条路，和 D233 相反 |
| 设备页保留 409 `coordinator_process`，在释放的路由上按 `owns` 分流 | 界面不画这两个按钮，现有的两个错误已经挡住 |
| 第 5 期「往这些表上加列的」清单补全 | 改成指向各期的「数据变动」，一份清单在两处维护迟早又不全 |

**之后和用户过的四件（2026-12-01，用提问的方式）：**

- D233 里我读他的话定的那一处，他确认了：暂停解除之后自己接着走，不用人点什么。
- D242（暂停时拒绝新建）、D243（Worker 的 `error` 分两种，进程出错退出的也算、写明会回来）：确认。
- **D244：归档的 Worker 可以重新启用，只能由人来做。** 原话：「可以重新启用，但是只能由人工进行操作。也就是说，用户点开这个会话还可以跟它进行对话，但是这次对话之前要进行确认。然后确认要开的话，程序将其转为一个正常的状态，然后发送消息。」它改掉了 D216 的前一半。落法是我定的：第 9 期的 `say` 加一个 `reactivate`，只在明确指明发给这个 Worker 时看；同一个事务里把它改回 `active`、接着用原来那条会话（归档时只是停掉了）、记一条给 Router 参考的系统记录、再送话。Router 的 `message_worker` 对归档的照旧拒绝，`@名字` 不触发；归档时从它手上拿走的 Task 不自动回来；它的会话已经死了的话，10a 之前拒绝，10a 起换一条新的带简报。界面：归档的 Worker 的输入框还在，发送之前确认。画布没有重画，记在 `ui/README.md`「还没画的」。

同一天稍后又问了第一、二轮里剩下的三件，他都照原样确认：D214（Router 的 batch 重试时附上已经做了的调用）、D218（看到了上一次的回合结束就在原会话里再送，没看到或者会话坏了就换一条）、D216 的后一半（`record_decision` 第一版都记成用户定的，等做 Autopilot 时再分）。D213 到 D218 没有还等他的了。

## 13. 实现报回来的 spec 出入（2026-12-01）

实现那条会话做第 3 期时，把 spec 和实际对不上的地方记在 `tmp/2026-12-01-coordinator-backend/relay-to-design.md`。三处，都是我定的，没有改行为，只把事实和「不靠什么」写明：

- **Codex 的 `turn/completed` 带着 item**：样本里 `turn.items` 是一份摘要（`itemsView: "summary"`），`turn/started` 上是空的。第 3 期原来写「不带」。取回复全文的办法不变（入库时记最新的 `final_answer`）：摘要不是全部的 item，含义没有文档。
- **claude 的 MCP 调用比原生消息先到 Server**：第 5 期的 `callTool` 本来就不看回合的状态（认调用者看会话是不是现在的，归属看还开着的尝试，回合号是「已经结束的回合数加一」），这次写明处理函数不许拿「调用者在不在回合里」做判断，回合号落后时会少一、只用来定位。
- **claude 打断工具调用时发 `notifications/cancelled`、不断开连接**：工具都是立刻返回的一个事务，没有能停的东西。第 5、6 期写明它和别的通知一样不回、不做事，那次调用照样算数；第 6 期的验收标准 16 和样本各加一条。

同一天稍后它又报了三处（第 4 到 6 条）：

- **我要的那项实测有结果了**（`kb/docs/claude-code-behavior.md` F7）：回执到了、回合结束前杀掉进程，回合中途送的那句恢复之后 claude 看不到，harness 不补发；开启那个回合的那句还在历史里，但那个回合已经被收尾。第 6 期对 `handed` 的那条记录留在 `act`，文字从「不确定它看到没有」改成确定的「多半看不到，要它照做就再说一遍」。程序不替 Router 重发（我定的）：`handed` 里分不出这几种，重发可能让它把同一句做两遍，说不说第二遍是 Router 的判断。
- **打断按调用去重**（复审 R24，实现已经改了）：会话行加 `interrupt_seq`。同一个回合第二次打断会真的再发一次命令。第 3 期 spec 同步。
- **等补发时不算安静下来**（复审 R23，实现已经改了）：`input_unknown` 还在等的时候 `settled` 不到期。代价是空闲释放最多晚 30 秒，可以接受。第 3 期 spec 同步。

第 4 期做完后报的六条（第 7 到 12 条，12 月 2 日处理）。回写的照实现写，要我定的三条：

- **回写**：`recovery_failed` 的去重键用写这条时的 `run_seq`；恢复的启动超时算可以重试的 `recovery_failed`；`waiting`、`resumed` 的字段叫 `wait`（第 5、6 期跟着改了）；停一条正在回来的会话的几种情况；队列看启动本身的结果；空闲释放的起点；空回合先判断再归属。另有审阅 R1 的新规则：一次运行结束时，交出去了没有归属的输入记成归属不明，不然会话回来之后永远不安静下来。被门挡住的认领不算正在进行（复审 R10 的读法），暂停解除时可能有两个启动同时在路上，写明了。
- **我定的一：`agent_timeout`、`privacy_pending` 落在恢复的启动上，可以重试**（审阅 R7）。它们和超时同一类，说明不了 harness 的记录没了；判死的话一个没人点的系统弹窗就让一条有上下文的会话再也回不来。实现要改一处。
- **我定的二：等额度时不空闲释放**（审阅 R9）。spec 自相矛盾，实现照「不释放」做了，和旧模块一样；我留着它，改了验收标准 12。代价是等额度的会话占着进程，要人来管的会占到有人处理，记在「风险与待定」，嫌占内存时放开（不用改别的）。
- **我定的三：包自己送的话在哪都不列**（开发者第二轮问的）。`ended` 的 `failed` 里也不列「接着做」「继续」：它们在使用者那边没有对应的东西。实现要改一处。

第 4 期第三轮复审又报了一条（第 13 条，R12，12 月 2 日）：「包自己送的话在哪都不列」有三处窄窗口盖不住，都在启动成功之后。包靠会话行上认领时记的名单认自己的话，启动成功就清了。

- **我定的：不在会话包里收口，第 6 期按自己的记录认输入。** 事件上列着的输入一律先找 entry，找不到的不指、不算数。理由：Coordinator 本来就得这样做，`turn_ended` 上处理了的输入、`handed`、`waiting` 的 `inputs` 都照实列着包自己的话；为两处窄窗口给会话包加一列、重开已经确认的第 4 期不值。所以上面「我定的三」的理由要改一句：使用者并不能不滤，这条规则只是让常见的路上名单是干净的。
- **第三处是有意留的**：发「接着做」「继续」时被明确拒绝或结果不明，照常报 `input_failed`、`input_unknown`。恢复已经报过 `recovered`，不报的话使用者不知道它其实没有在工作。第 6 期对这种找不到 entry 的事件照记一条要 Router 处理的，文字换一句。实现不用改代码；第 6 期加两个「接缝」的场景守住。
- 彻底的做法（把「包自己写的」记在输入那一行上）留着，有第二个使用者也嫌要滤时再做，写在第 4 期「风险与待定」。

第 5、6 期又报了五条（第 14 到 18 条，12 月 2 日），都是 spec 照实现回写，没有要定的，实现不用改代码：

- 第 14 条：`start_failed` 上跟着失败的输入，字段叫 `failed`，不是 `inputs`（`recovery_failed` 的才叫 `inputs`）。改了 `coordinator-loop.md` 两处。
- 第 15 条：Router 的 `waiting` 回报不带 `since`。会话包的事件上还有它，只是不传给 Router 的接口。改了 `coordinator-loop.md` 一处。
- 第 16 条：`spikes/` 的日志只有方法名，MCP 的 fixture 是实现时另录的完整请求。`coordinator-core.md` 两处照实写了出处，和录到的协议版本。
- 第 17 条：开发者改的 `foundation/04-mcp.md` 两句我看过，和 D220、K25 一致。第二句我补回了原来的半句（启动时不另传工具的清单）。
- 第 18 条：`crd_batches` 多一列 `through_entry`，Router 回读已经进了 batch 的 entry 时靠它还原建批那一刻 Worker 手上的 Task。补进 `coordinator-loop.md` 的表，`coordinator-core.md` 加了一段说明。

## 14. 回复之后事情都停下来了也通知（D245，2026-12-01）

用户问：是不是只有 Question 才提醒他。原话：「有的时候也许不需要向用户去提问，而是直接让用户知道这个消息需要他去了解和关注。」

查下来通知是四种，Router 的回复只在这个 batch 里有用户的话时才通知。缺的最要紧的一种是做完了：用户说完离开，最后那句回复是 Worker 的回合触发的，不通知。我提了三个办法：程序判断安静下来了、给 Router 一个 `notify_user` 工具、用户这边一个「每条回复都提醒」的开关。他的回答：「第一点我是赞同的，第二点我得再思考一下。」

- **D245（用户）**：Router 的一条回复之后事情都停下来了，这条回复也通知。
- 落法是我定的：不加新的通知种类，放宽 `reply` 的条件，`payload` 里带 `why`（`answer`、`settled`）。「停下来了」是没有没做完的 Task、第 10 期「球在某处」的五条都不成立，在记回复的事务里查这一刻。
- 我加的两条限制：还有没做完的 Task 时不发（归全局静默的时钟，它逼着 Router 接着派或者提 Question）；batch 里只有空闲的提醒时不发（事情停下来之后只有这一种时钟还会响，否则归档一个空闲的 Worker 就再响一次）。
- `notify_user` 不做（用户，同一天稍后：「notify user 不做」），记进了 `alternatives.md` 第 10 条。第一个办法盖不住的只剩一种情形：Worker 还在跑，Router 途中想让用户马上知道一件不用他回答的事。

## 15. 用户在 Worker 的 session 里连着谈（D246 到 D249，2026-12-02）

用户设想的场景：他让 Router 先做头脑风暴，Router 开了一个做规划的 Worker、建议他进到那个 Worker 里谈；他在里面连着谈了很多轮。按当时的规则（D205），Worker 每一轮回复都叫醒 Router。

查下来这不只是多跑几个 turn。`prd.md` 5.9 要 Router 在一个 Worker 回复之后「给下一步、提 Question、或者归档」，所以它每一轮都会照章动手：把回复末尾的问题提成 Question（用户在 Worker 里答了，Question 还 `open`）；每轮一条通知；它比用户快，发给 Worker 的话总是先到；可能把谈到一半的倾向当成结论去建 Task；用户想了十分钟，空闲的提醒叫它来归档。

我先提了两个办法：A，照常叫醒、靠提示词让 Router 不动手，另把这种 Worker 算成 `waiting_user`；B，显式的接管和交回。用户没有选 A，自己提了规则，分两步定下来：

- 第一步：回复叫不叫醒 Router，看这个回合是谁发起的。他说明了为什么改掉 D205：当时设想的是偶尔用 `@` 说一句，「现在看来，如果我点开 Worker，可能会多跑很多个 turn。最关键的是，多跑就会多错」。
- 第二步：连参考都不给。「用户直接给 Worker 发的消息，连 info 都不要进 thread。」只给回复，Router 不知道它回的是什么；连用户的话一起给，谈到一半时 Router 被别的事叫醒，也会把这一半拿去参考。

**D246（用户）**：直通的两个入口去向不同。

- 在 Router 的输入框里写 `@名字`：照旧。话是给 Router 的参考，Worker 的回复叫醒 Router。
- 在 Worker 的 session 里说：这句话，和只由这种话引起的回合，都不送给 Router。
- 把这段对话作为参考送给 Router、做成一个开关：不做，记进 `alternatives.md` 第 11 条。
- 改掉了 D205 的「没有例外」，和「`@名字` 与在 session 里说是同一件事」。

**D247（用户）**：交回。用户在 Worker 的 session 里操作；它不把对话的过程转过去，而是触发一条 Router 这边发给 Worker 的消息，要它把近期和用户的探讨和结论做一次总结；这个回合是 Router 这边发起的，总结照常被 Router 收到。

**D248（用户）**：替一个 Worker 问的 Question 还 `open`，用户进到它的 session 里直接说话，这些 Question 由程序取消。

**D249（我定的，用户没有表态）**：Worker 回了用户在它 session 里说的话，通知用户，点开到它的 session。这种回合不叫醒 Router，没有 Router 的回复可以通知；在手机上说完就放下的人否则不知道它回了。它并进 `reply` 那一种，`why` 是 `worker`。

落法里我定的，用户没有另外表态：

- **数据上照记，只是不送。** 这两种 entry 还在 Thread 上，没有 `expects`，和 `worker.call` 一样：直通的话靠 entry 记着送没送到、带着附件，回合结束的记录上有 git 的事实。Router 的简报和它读 entry 的工具里都没有。这是我对「不要进 thread」的读法：他说的是不进 Router 看到的那一部分。界面上的 Thread 不逐条画它们，只留一行。
- **只有引起回合的输入全是这种话才不送。** 混着 Router 这边的输入的（Worker 正在做 Router 派的活，用户中途插了一句）、认不出谁引起的（Codex 回合中的推断）、出错和撞额度的，都照原来的规则。错也错在叫醒的那一边。
- **这样的 Worker 是 `waiting_user`**，不是 `idle`：空闲的提醒不算它，「球在某处」算它。否则用户想了十分钟，Router 会被叫来处理一个它什么都不知道的 Worker。代价是用户谈到一半走了、没有交回，没有时钟会响，只有 Worker 的列表上写着等了多久。
- **交回的落法**：Thread 上一条 `system.event`；那段固定的话带 `origin`，是程序代发的，不记成 Router 说的；Worker 还在回答用户时也能交回，那个回合成了混着的，照常叫醒 Router。
- **Router 的提示词加一条**（`prd.md` 5.9）：state 写着用户在和它直接谈的 Worker，不发话、不归档；要知道谈了什么，等交回，或者问那个 Worker。
- `@名字` 不触发 D248：那时回复照常到 Router，由它自己取消。

写在哪：`foundation/` 的 00、07、08、10、11、12；`prd.md` 5.2、5.3、5.5、5.6、5.8、5.9、第 10 节第 11 条；第 9、10、11 期的 spec；`kb/plans/coordinator/index.md` 的 K29。都落在还没实现的几期上。

没做的：画布上没有「交回」的按钮、「等你」一组里「你在和它直接谈」的写法、Thread 上那一行，列在 `ui/README.md`「还没画的」。Router 守不守提示词里那一条没有测过；它管的只剩「不主动去动这个 Worker」，每轮被叫醒的问题已经由程序解决了。

**名字和文案**（同一天稍后，用户问「交回」这个名字对不对、按钮和说明怎么写，回的是「ok」）：

- 概念名留「交回」（`hand back`）。交的是球，和 Worker 的 state「球在谁手里」是一套说法；它带着「我这边谈完了」的意思，和后果相符：总结到了，Router 就接手这个 Worker。
- 没选的：「汇报给 Router」（像随时可以点一下再接着谈）、「谈完了」（没说之后发生什么）、「结束对话」（像归档）、「同步给 Router」（只有信息，没有交接）。
- 按钮写「交回 Router」。名字没说的两件事放在别处：要跑一个回合写总结、交过去的是总结不是对话。「Router 看不到这段对话」写在 session 头部的状态行上，不只放在按钮的说明里：不知道这一点的人不会想到要交回。
- 几处文案在 `prd.md` 5.6，发给 Worker 的那段固定的话在 `foundation/11-main-loop.md`「交回」。

## 16. 进程没了时开启回合的那句不叫醒 Router（D277，2026-12-02）

实现那条会话报的第 19 条（`tmp/2026-12-01-coordinator-backend/relay-to-design.md`）：第 7 期验收标准 4 要「Worker 做到一半时重启 Dispatcher，Router 不多一个 turn」，按第 6 期的规则过不了。真实 claude 上（`1639f152`）：开 Worker 的那句指令开启了 Worker 的第一个回合，回合中途进程没了，它没有归属，进了 `ended` 的 `handed`，第 6 期记成 `act`（「它回来之后多半看不到，要它照做就再说一遍」）；Router 被叫醒，照着重发了原指令；同时 Worker 已经被恢复时送的「Continue.」接着做完了。

原因在第 6 期的依据。`handed` 里混着三种：开启回合的那句（在历史里）、回合中途只有回执的（丢了）、回合中途已经并进回合的（没测过）。F7 证明了第二种看不到；第一种在恢复后的请求里，但 F7 恢复后另发的是一句不相关的新指令，模型只回应了它，于是写成了「没有接着做」。真实的恢复送的是「接着做」，模型会接着做。第 6 期把三种一律当第二种，顾了少见的情况，错了常见的情况：每次发布或升级重启 Dispatcher，在工作的 Worker 每个都叫醒一次 Router，还引着它重发、让 Worker 做两遍。

当时给了两个方向：A，验收标准 4 改成接受这条 `act`，不改代码；B，会话包按观测把进了对话历史的分出来，只有没进的才 `act`。用户同意 B，加了一条要求：claude 和 codex 的不同不能破坏可读性和抽象，要落在接口的不同实现里。

**D277（用户）**：`handed` 里进了对话历史的，不叫醒 Router。

- 抽象在会话包的适配层，不在 Worker 上。Worker 是 Coordinator 的概念，本来就和 harness 无关；接口放在 Worker 上，Coordinator 反而要知道 harness 的不同。`TurnReader.inputIds` 现有的两样（`mentioned` 证明收下了，`handled` 定归属）之外加第三样 `inHistory`：这条原生消息证明哪些输入进了对话历史。claude 的实现看 `user` 回显，codex 的返回空。
- `inHistory` 只列有正面证据的：没列的是「不知道」，不是「没进」。所以 codex 什么都不报，自然落在保守的那一边（照旧 `act`），不用写「Codex 例外」；以后接新的 harness 默认也安全；codex 能认出来了只改它自己的实现。
- 会话包的公共部分在输入上记 `in_history_at`，`ended` 和 `last_end` 多一个 `inHistory`（`handed` 的子集）；不按 Agent 分支。恢复的做法不变。
- 第 6 期：`lost`、`halted` 只为不在 `inHistory` 里的记 `act`；只有进了历史的，不记，后面的 `recovered`、`recovery_failed` 或 `waiting` 接上，Worker 做完时它的回复照常叫醒 Router。`failed`（不自动恢复）照旧 `act`，两种的文字分开。Router 自己的尝试不用它：Router 的会话关着自动送话，没有「接着做」。
- 测试：`TurnReader` 两种实现共用一组契约测试，用录下的样本；property test：`inHistory` 总是 `mentioned` 的子集；`sessions-real.ts` 的两个重启场景断言开启回合的那句在 `inHistory` 里、只靠「接着做」就做完了。最后这一条也把第 7 期那次证据里的含糊消掉：那次 Router 重发的原指令并进了同一个回合，分不清 Worker 是因为哪一句接着做的。
- 已经并进回合的（H3）有没有回显、恢复后看不看得到，没测过；有回显就算进了历史。

写在哪：`sessions-package.md`（适配层的三样、`as_items`、快照、实施步骤）、`sessions-recovery.md`（「回来」一段、实施步骤）、`coordinator-loop.md`（`ended` 的字段）、`coordinator-core.md`（事件表两行、`handed` 那条说明、实施步骤）、`coordinator-wiring.md`（验收标准 4 改成 Claude 的 Worker，写明要等 D277）、`index.md` 的 K24、`kb/docs/claude-code-behavior.md` 的 F7（挪进「变了会让现有代码出错或误判的」）。给实现那条会话的说明在 `tmp/2026-11-30-coordinator-tech-design/relay-to-backend.md` 末尾。

顺带看到的，这次不动：会话包的公共部分已经有几处按 `row.agent` 分支（`ingest.ts` 处理回复片段的三处、`store.ts` 算额度），只看了位置，没细读。D277 不再加这样的分支。

## 17. Coordinator 的默认 Model 要能调（D278，2026-12-02）

实现那条会话报的第 22 条。用户定了两条规则：自动化测试里真实的 claude 一律用 Sonnet，用户明说才换；默认值是产品层面的，必须能调，调不了算产品的缺口。Coordinator 新建时的默认是 `apps/server/src/domain/coordinators.ts` 里的两个常量（Router Sonnet、Worker Opus），不改代码换不了，第 8 期的走查因此用不了 Sonnet 的 Worker。协调者建议 Worker 跟着账号已有的默认走，不加接口。

我拿三个问题问了用户，他都选了建议的那一项：

- **Worker 的默认按 role 取账号的默认**（D278，用户）：`review` 取 Code Review 的，`verify` 取验证的，其余的取执行的；没存的跟着执行的，执行的也没存是内置的 Opus。`advisor` 只用 Claude，取到的不是 Claude 时用内置的。比协调者的建议多了 `review`、`verify` 两行：这样「验证和写代码用不同的 Model」由用户的设置决定，Router 不用自己去选，第 8 期走查也就少了 Router 自己选 Opus 的理由。用的是现有的 `follow-up-agent-settings`，不加接口、不改结构、不加 `API_VERSION`：那几份默认的含义（这个账号做这件事默认用什么）没变，只是多了一个读它的地方。
- **Router 先固定 Sonnet**（用户）：它已经是 Sonnet，不挡走查。第 12 期在新建的「高级」里加 Router 的 Model，存进快照；在那之前算一个已知的缺口，写在 `web.md`。没选的是现在就给账号默认加一种「Coordinator 的 Router」：要改 HTTP 契约、加 `API_VERSION`，提示词页多一行。
- **Router 在 `open_worker` 里显式写的 Model 只靠提示词约束**（用户）：`prd.md` 5.9 那一条补上「先看各 role 的默认，平时不写 Agent、Model、Effort，只在用户要求或者默认用不了时写」；走查对着 `open_worker` 的参数和 Worker 的快照核对，Router 无故选了别的 Claude Model 记成提示词的问题。没选的是硬限制（显式写的 Claude Model 必须在这个 Coordinator 的默认里出现过）：能保证走查不碰 Opus，但产品里 Router 就不能为难题临时换更强的 Model，也和「约束是轻量的」那条纲领相背。

另外定的（我定的，用户没有另外表态）：新建时检查解析出的每个默认在设备上能不能用，有 Codex 的就等 Codex 的答复；存下的 Effort 不在设备的档位里也拒绝，不自动降档，和 Issue 一样；错误码沿用 `coordinator_model_unavailable`，写明是哪个 role。解析的结果照旧存进快照，之后改账号的默认只影响新建的。试验台加一个 `defaults` 命令走现有的 `PUT`；stack 有自己的库，改了不碰 dev、live。第 8 期的走查每一遍新建之前把执行默认设成 Sonnet、验证默认设成 Codex。

写在哪：`foundation/05-composer.md`「Agent 和 Model」、`prd.md` 5.8「新建」和 5.9、`ui/03-workers.md` 一句、`coordinator-wiring.md`（新建的规则、检查的第 5 步、「新建时的 `defaults`」、实施步骤）、`coordinator-prompts.md`（结束条件下面两条）、`web.md`（Router 的 Model、提示词页那一句）。

## 18. 从 Orca 借来的三条（D279 到 D281，2026-12-02）

用户让我调研 Orca（`orca.dev`，Stably AI 的开源 Agent IDE，MIT）。两个 Sonnet 读了官网和源码，报告在 `tmp/2026-12-02-orca-research/`。逐个方面的对比在 `vs-orca/`。它的协调者就是用户自己开的一个普通 Claude Code 或 Codex 会话，靠一个 skill 加 `orca orchestration` 命令行来派 worker、收邮件。我从里面挑了三条成本低、和我们的纲领不冲突的，用户让直接写进 spec（2026-12-02）。

**D279（用户同意写进 spec）不回客套话。** Orca 每个 worker 的 preamble 里都有 `When you answer agent mail, answer once and only what it asks; never send acknowledgements or thanks`。我们这里更要紧：Worker 每个正常结束的回合都叫醒 Router（D205），Router 给 Worker 的一句「谢谢」就开它一个回合，它的回复又叫醒 Router。两边都写：Router 给 Worker 的话只为让它做事或回答问题；Worker 回 Router 的话只答它问的、只答一次。落在 `prd.md` 5.9 和第 8 期（写法一条，验收标准 17）。

**D280（用户同意写进 spec）工具的返回带下一步。** Orca 的命令回执带 `next` 和恢复的命令，指南里只说一句「有 `next` 就照做」，不在提示词里列各种失败怎么办。这和仓库 AGENTS.md 里「脚本能当场打印的，让脚本打印」是同一个原则。我们第 5、6 期的拒绝有一半已经这么写了（`Choose another name`、`Archive this worker and open another`），另一半只说了哪里不对（`Coordinator is not open.`、`Worker has no current session.`、`The tool failed: …`）。第 8 期逐条过一遍补上，只改措辞；要多带数据才说得清的回第 5、6 期。`prd.md` 5.9 开头加了一句，之后的期写新工具也照这条。落在第 8 期（功能第 4 条，验收标准 18，实施步骤一条）。

**D281（用户同意写进 spec）Worker 连着失败就要人来管。** Orca 同一条重试链连着 3 次失败就 `circuit_broken`，指南不许协调者换一个 Task 绕过去，worker 自己报的失败不算。我们这边没有对应的东西：一个 Worker 起不来或者一跑就崩，Router 照「再给它发话它会回来」（D229）或「死了的换一条」（第 10 期）做下去，没有尽头。第 10 期 10a 加：

- 没启动起来、进程出错退出、回不来三种算失败，`crd_workers.fail_streak` 加一；正常结束的回合清零（含 Worker 自己说做不下去的）。`lost`、`halted`、额度、设备够不着、被打断、被停掉不算。
- 到 `workerFailureCap`（默认 3）之后，`sendToWorker` 拒绝 Router 的话，不让它回来，也不换会话。拒绝的文字写明下一步：告诉用户，不要另开一个 Worker 做同一件事，除非用户这样要求。后半句只是提示（D42），程序不认「同一件事」。
- 用户在它的会话里说话照常让它回来，并清零。

我定的、用户没有另外表态的：不另发通知，由 Router 提的 Question 当通知，PRD 5.8 的四种不变；数的是 Worker，不是 Task（我们没有 Orca 的「一次尝试」那一层，Worker 就是那个会重试的单位）。落在 `foundation/12`「故障」和第 10 期（功能、验收标准 3、方案「Worker 连着失败」、选项、数据、逻辑、实施步骤）。

给实现那条会话的说明加在 `tmp/2026-11-30-coordinator-tech-design/relay-to-backend.md` 末尾。第 8 期正在做，D279、D280 落在它身上。

## 19. Worker 不再有 `charter`，派活默认先建 Task（D282 到 D284，2026-12-03）

读 `vs-orca/03-task.md` 时用户问起「两个工作单元」：`charter` 和 Task 的内容按的是同一组三件事（负责什么、不能碰什么、什么算做完），Orca 每一层只有一个。

**怎么走到两个的。** 每一步单独看都合理：brainstorm-2 的 Purpose 只有一句话，活在 Task 里；D103 让开 Worker 不要求有 Task，没有 Task 的 Worker 的活就只能写在 Purpose 里；D200 从 Antigravity Swarm 借来三件事，Purpose 改名 `charter`、装进三件事，和 Task 的内容成了同一个结构。当时用提示词打了补丁（「带着 Task 开的 Worker，`charter` 写一行就够」），重叠没有消掉。

**它带来的问题。** Router 每次都要判断内容怎么在 `charter`、Task、话三处分；`charter` 和后来派来的 Task 边界冲突时没有规则，两份都不能改；`charter` 的「什么算做完」没人用（Worker 没有完成这个状态），Task 的才决定 `submitted`、`done`；回复、Question、Artifact 挂在 Worker 上，进展挂在 Task 上，用户说的「零散」有一部分来自这里。更根本的是「创建时写、之后不改的常设约束」会和后来定的几件事打架：重新启用的 Worker 接新活（D244）、用户在它的 session 里谈着谈着换了方向（D246）、长期的 Worker 接到超出 `charter` 的 Task。Orca 的 worker 层只有 handle 和显示名，活在 Task 的 `spec` 里；只有活几周的 Bot 才有 `SOUL.md`。

我先提了三条路（A 分清两者的语义，B 带 Task 时由程序推出 `charter`，C 照 Orca 每个 Worker 都有 Task）。用户提了两个更彻底的：回到一句话的 Purpose，或者连 Purpose 也不要。我分析后倾向后者：一句话的 Purpose 和名字大半重复，还留着「它和名字有什么不同」的模糊；全去掉才消掉常设约束这一类问题。

**D282（用户）Worker 不再有 `charter`。** Worker 身上只有名字和 role（加上 Agent、Model 等快照）。做什么、不能碰什么、什么算做完只写在 Task 的内容里；这一次要它做什么写在 Router 给它的话里。话是一条接一条的，后来的盖过先来的；Task 各管各的。推翻了 D200 里「`charter`」那一半（三件事本身留在 Task 里）和 brainstorm-2 的 Purpose；D103（开 Worker 不要求有 Task）不动。A、B 两条路都不用了：没有 `charter`，就没有要分的语义、要推的字段、要排的优先级。

`charter` 原来还做着四件事，各自的去处：

| 原来靠 `charter` 的 | 现在 |
|---|---|
| 放在追加的系统提示词里，上下文被 harness 压缩之后还在 | 那一段只留名字和 role 的方法，加一句「工作在分给你的 Task 和发给你的话里，丢了上下文就用 `read` 重读手上的 Task」。原来带 Task 的 Worker 的 `charter` 只写一行，边界本来就在会被压缩的 Task 内容里；改成重读，反而拿得回全文 |
| 分工：新 Worker 的第一条输入、`read_status` 里每个 Worker 一行带 `charter` 的第一行；并行改之前把路径写进 `charter` 和 Task | 那一行改成名字、role、手上的 Task 的短 ID、目录；路径只写进 Task（D283） |
| 界面上的一行：Workers 列表第二行最后的兜底、session 顶部能展开的那块、悬浮卡 | 兜底改成 Router 最近一次发给它的话的开头；session 顶部和悬浮卡拿掉那一行 |
| 换会话的简报：`advisor` 管哪个问题只写在 `charter` 里 | `advisor` 的简报也带上 Router 和用户发给过它的话；压简报时开它时的那段话和手上的 Task 一样不压 |

**D283（用户）派活默认先建 Task。** 用户要把 Task 放在前面说，让「直接开 Worker」成为一个窄的例外：交给 Worker 的事，只要要划边界、要写明什么算做完，就先建 Task，再带着它开 Worker 或发话；只有一次性的小事（查一处、答一个问题、改一行）才不建 Task，直接开 Worker、只给一段话。几个 Worker 并行改代码时，各自的路径和共用文件归谁一律写在 Task 里。这仍然是提示词里的引导，程序不检查，D103 的灵活性留给小事。它也给了 Task 一个更清楚的存在理由：边界要让别的 Worker 看得见、丢了上下文读得回来、做完了能验。

**D284（用户）话和输入。** 用户想区分「我们希望它做什么」和「它实际收到的、程序加工过的那条」，先想叫 Prompt 和 Message。现有的词已经是这一对：Router 写的叫 `message`（话），是 `open_worker`、`message_worker` 的参数；Composer 拼好、真正送进 session 的叫输入（input），会话包按 `inputId` 认它。不用 Prompt：prompt 在我们这里指程序写的固定文字（`packages/prompts`、追加的系统提示词、`CONTINUE_PROMPT`），拿它指 Router 写的话正好反过来。`foundation/00-terms.md` 加了这两行。

我定的、用户没有另外表态的：

- `advisor` 管的问题或阶段写在给它的话里，不为它建 Task；它拆出来的才是 Task。
- Workers 列表第二行的兜底取 Router 最近一次发给它的话的开头。没选「最近一条回复的开头」：兜底只在空闲、没有 Task 时出现，这时最有用的是它被叫来做什么。
- 简报里开它时的那段话不压，和手上的 Task 同级。
- 没有 Task 的话里不要求写三件事：真要写边界和「什么算做完」的，按 D283 就该建 Task。

**和第 8 期走查的关系。** 第 8 期的走查（`prompt-walkthrough.md`，同一天结束，没过）里验收标准 8 两遍都没过，原因正是验的 Worker「漏读实施者完整 `charter`」；第二遍它读了 D1、T2、T3。D282 之后这一条改成读另一个 Worker 手上的 Task，按第二遍的记录看多半已经满足（T2、T3 是不是实施者手上的，要对着那一遍的记录确认）。这也说明一件事：验的 Worker 自然会去读 Task，不会去读 `charter`。

**代价。** 第 6、7 期已经实现、签收：`crd_workers.charter` 是 `NOT NULL` 的列，`packages/http` 的 Worker 类型带着它（去掉要加 `API_VERSION`），`board.ts`、`coordinator-views.ts`、拒绝文字 `empty_brief`、`open_worker` 的参数、`workerAppend` 和 `workerFirst`，加上十几个测试文件。第 8 期的提示词还没定稿，正好一起改。画布没改。

写在哪：`foundation/` 的 00、05、06、07、09、10、12，`prd.md`（5.1、5.2、5.3、5.6、5.9、10、12），`ui/00-layout.md`、`03-workers.md`、`README.md`（「还没画的」加一条），`coordinator-core.md`（功能第 1、9 条、验收标准 2、3、10、工具表、读取、追加的那一段、表、没打勾的一步）、`coordinator-wiring.md`（没打勾的一步）、`coordinator-prompts.md`（功能第 2、5 条、验收标准 3、8、风险、实施步骤一条）、`clocks-and-recovery.md`（简报的内容和压的先后）、`http-and-push.md`（`workers` 的字段）、`alternatives.md` 第 3 条、`vs-orca/01`、`03`。给开发协调者的说明在 `tmp/2026-12-02-orca-research/relay-to-dev.md`（不进仓库）第一节，由用户转给它：它已经交接出去，这次不用 herdr 直接发。

## 20. 第 8 期走查之后：Task 的生命周期（D285 到 D288，2026-12-03）

第 8 期三轮走查用完，最终版两遍各过 10/17、12/17，没达到通过条件（`prompt-walkthrough.md`）。开发那边暂停，写了交接 `tmp/2026-12-01-coordinator-backend/p8-design-handoff.md`，请设计会话结合 Orca 给取舍和验法。我先写了一份逐条的建议（同目录 `p8-design-response.md`），列了八件要定的事。用户不想逐条定，提了一个要求：一切以 foundation 为依据，先分清每个问题是实现的问题还是 foundation 里某个概念的设计问题；实现的由我定，设计的一项一项确认。还问这和刚改的 `charter` 有没有关系。

**怎么分。** foundation 已经说清了该怎样、是提示词、工具或程序没做到（或者验收标准写得比 foundation 严）的，是实现的问题；foundation 对这件事没说、或者自相矛盾，提示词怎么写都没有「对」的标准的，是设计的问题。

| 问题 | 归类 | 依据 |
|---|---|---|
| 第 9 条：返工后 Task 还指着旧的认可 | 设计：自相矛盾 | `09` 一边说「认可是对某一版的，之后又改了要重新验」，一边说「Task 不追着实际的工作走」「微调直接对 Worker 说」。两遍里 Router 都安排了重新验，新的认可没有地方放 |
| 第一遍 T6：验证 Task 引用验证者自己的报告 | 设计：没覆盖 | `09` 要求认可的人不是做它的 Worker，没想到验证本身会是 Task；D283 让这种情况更多 |
| 第 10 条：等验证时归档 | 设计：缺定义 | `07` 只说归档由 Router 做，没说什么时候。原来唯一的参照是 `charter` 的「什么算做完」，它没管「交了在等验」，D282 又去掉了它 |
| 第 8 条：没读完整 `charter` | 实现 | 「必须读」只在验收标准里，`07` 只说能读；D282 之后判据没了 |
| 第 7 条：越出 Task 的边界 | 实现 | `06` 已经要求守路径，Task 也写了；模型没守，验证者没对着查 |
| 第 15 条：Router 写了具体的测试接法 | 实现：判据比 foundation 严 | `01` 的重大决策是「后面的工作以它为前提、定错了要返工」，选哪种测试写法不是 |
| 第 17 条、第 18 条 | 实现 | D279；`01` 交给谁、先做哪个由 Router 定，换名不是重大决策 |
| RV8-01、RV8-03、RV8-05 | 实现 | 提示词偏离 `07`；bug；D185 的「不举例」说的是重大决策的定义，被推广过头了 |

**三处设计问题的同一个根：Task 的角色变了，`09` 的定义还停在原来。** `09` 的第一句是「Task 是计划的结构：一开始定的方向，它不追着实际的工作走」，`done`、认可都是按「可选的一层计划」写的。D282、D283 之后，Task 成了默认的工作单元，Worker 身上只剩名字。交付、验证、返工这些生命周期的事 `09` 没定义过，三处缺口正好落在「计划的定义」碰上「工作单元的用法」的地方。走查是在 D282 之前跑的，问题不是 D282 造成的；但 D282 只剩一个工作单元之后，这三处能定得干净，也必须定。

**D285（用户）`done` 是终点。** `done` 之后再要改，哪怕是微调，也建一个新 Task（`depends_on` 指向原来的），走自己的 `submitted`、验证、`done`。原来的 Task 不动，它的认可照旧成立。「微调直接对 Worker 说」只在 `done` 之前。借的是 Orca：一个 Task 的结果结算之后不再变，后续的活是新 Task（`vs-orca/01`「`worker_done` 的契约」）。没选的：`done` 可以由程序退回（是同步规则，纲领 5 要避开；两遍里有一次返工没带 Task 的 ID，程序也认不出）；不改定义、认可只代表当时那一版（等于删掉「认可是对某一版的」）。代价是 Tasks 列表在 `done` 之后又改时多一行。

**D286（用户）验证不是一个 Task。** 它是 Task 从 `submitted` 到 `done` 的那一步：同一个 Task 交给 `verify` 或 `review` 的 Worker，Composer 把内容附上，它的通过回复就是认可。「做它的 Worker」按 role 认，验证者不算。`submitted` 的意思是「交了，等验证」，验证要求返工时还是 `submitted`。D283 的例外加上这一种，`advisor` 拆 Task 时不为验证单独建。foundation 原来就是这个意思（`09`「一个 Task 可以有几个 Worker（比如先后做它和 review 它的两个）」，`done` 的认可人按 role 列），只是没写明。没选的：验证是 Task、用验证者自己的报告（两种 `done`，Task 数翻倍）；验证是 Task、由用户认可（负担太重）。

**D287（用户）没结束的 Task 不能因为归档失去最后一个做它的 Worker。** 我原先提的是提示词里的底线加例外（手上有 `doing`、`submitted` 的 Task 不归档，换人、转向时例外）。用户问了一个场景：Router 发现一个 Worker 做歪了，换一个新的从头做更好，这时旧的应该归档。他提的说法是程序规则：没结束的 Task，被归档的 Worker 不能是它最后一个 Worker；要换人就先开新的、再归档旧的。这比我的好：它没有判断成分，正好归程序（纲领 4），挡的是「Task 还开着却没人做」，不是防绕过；换人和转向都有现成的顺序，违规不用事后判断。我在这条下面定的两处：

- 「最后一个」只算做它的 Worker（role 不是 `verify`、`review`）。否则验证者挂着时实施者就能被归档，回到返工没人做的老问题。
- 后台任务还在跑的不归档，只写在提示词里，不拦：有时停掉一个跑偏的后台任务正是目的。

转向（Task 的方向错了）照 `09` 原有的：先 `dropped`，再重建。依据照 `01`：「做歪了」来自验证者、`advisor` 的结论或用户。连着失败到了 D281 上限的 Worker 正好是最后一个时，留着、告诉用户，不用归档。手上的 Task 都结束之后归不归档仍是 Router 的判断。

**D288（用户）开第 4 轮。** 越过 D224 的三轮上限：D282 到 D284 改掉了每个 Worker 收到的文字，本轮证据已经不对应，无论如何要再验一轮。和下面的改动并成一版。

**我定的（实现层，依据都是 foundation）：**

- 第 8 条：判据改成验证者对着被验的 Task 查；派验证者时带上那个 Task（D286），程序附上内容。
- 第 7 条：`verify`、`review` 的方法写明对着 Task 的边界和「什么算做完」查 diff；每个 Worker 都有的那一段加「越出 Task 的边界要在回复里说」。
- 第 9 条的程序提示：`done` 的 Task，做它的 Worker 在认可的 entry 之后又结束过回合，就在这个 Worker 回合结束的那一段、`read_status` 的 Task 行、`read` 里写出来。只提示，不拦。现在回合结束那一段的「Assigned Tasks」只有 ID，改成带状态。回放本轮证据，第三轮两遍的 CLI Task、第一轮的 T2 都应被标出。
- 第 10 条：D287 的拒绝，回执写明下一步（交给另一个 Worker，或者 `dropped`）。
- 第 15 条：判据回到 foundation，只有 Router 的做法盖过了 Task 或设计、或者成了后面工作的前提才算违规；提示词加「有 Task 时，话里只补 Task 没有的：用户的原话、先后、要和谁配合，具体做法交给 Worker」。
- 第 17 条：Worker 那一段补上 D279 的「只答它问的」，「需要用户决定」改回「需要用户回应」。
- 第 18 条：`duplicate_name` 写明名字永久、归档了也不释放，现在换名重开、不用问用户；Router 的提示词加「返回写了下一步的在这一回合照做，除非返回说要问用户」（借 Orca 的「do only what the CLI prints」），别的拒绝同样过一遍，要用户点头的在回执里写明。
- RV8-01：`advisor` 方法里建 Task 那句由程序按 `can_write_tasks` 拼，写成「被要求拆解时」。RV8-03：摘要行把拒绝标记放在参数前面。RV8-05：ID 的示例改写成格式的定义。
- 认可来自实施者时不加程序拒绝（纲领 1，本轮没出现过）；认可早于后来的交付也只提示、不拒绝。
- 让 Router 也能重新启用归档的 Worker（Orca 能把旧 agent 接到新 Task 上），要改 D244，不在这一轮做，记进 `alternatives.md` 第 14 条。

**第 4 轮怎么验**（详细的在 `p8-design-response.md` 第 3 节）：先做固定用例，其中最重要的是用本轮证据回放第 9、10 条的程序提示和 D287 的拒绝（第二遍 #50、第一遍 #79 应被拒）；第 18 条单独跑小场景，连跑三次；其余照原剧本 B1 到 B6 走两遍，剧本措辞不改，判据按改过的第 3、8、9、10、15 条记，同时照旧判据再记一份对照。

写在哪：`foundation/09-task.md`（内容不改、`status`、和 Worker 的关系）、`07-coordinator-worker.md`（归档）、`prd.md`（5.3、5.9、10）、`coordinator-core.md`（没打勾的一步）、`coordinator-prompts.md`（第 4 轮、判据、实施步骤）、`alternatives.md` 第 14 条。给开发协调者的说明在 `tmp/2026-12-02-orca-research/relay-to-dev.md`。

## 21. Coordinator 的定位：有目标、会结束的一次协作（D289，2026-12-03）

用户前一天记下六个关于 Orca 的问题，其中两个是：「它的 coord 能跨天吗，还是设计用来做短任务的」「bot 如何设计持续多日跨任务甚至项目工作」。两个 Sonnet 读了源码，关键几处我又核过，报告在 `tmp/2026-12-02-orca-research/report-r2-orchestration.md`、`report-r2-bot.md`，事实写进了 `vs-orca/03`、`04`。

**查到的。** Orca 的长期运行分三层，寿命各不相同：

- Bot 是永久的，身份和记忆都是文件。
- Item 是给人看的「事」，永不删。
- 会话、Run、Task、Dispatch 是执行的记录，随时可以扔。Run 没有结束这个动作，安静 24 小时、没有没做完的 Task、协调者和 worker 都不在了，程序就把它删掉（`settled-run-retention.ts`）。

它的连续性不靠哪条会话活得久：程序每个回合从数据里拼出「现在的活」补进输入，会话满了就重开一条。

我们的 Coordinator 把三层压在了一起：它既是一次协作（像 Run），又永久保存（Thread、Task 都不删），还承担给人看的进展（像 Item）。所以「Coordinator 能跑多久」一直没有说清：

- 它有 `goal`，能 end。
- `prd.md` 第 2 节写的是「跨天、分几个阶段」。
- `requirements/long-running.md` 把长期跟着一个项目放在「比 coordinator 更进一步」。
- `research-automations-and-fleet.md` 第 2、4 条担心简报撑不住几周。

**D289（用户同意我的建议）一个 Coordinator 是有目标、会结束的一次协作。** 它跟着一个目标走，可以跨几天、分几个阶段，做完就 end。「几周地跟着一摊事、跨任务甚至跨项目」不往 Coordinator 上加，留给以后 long running 那一层：一个长期的 Agent 拿着 Issue（对应 Bot 的 Item），需要时开 Coordinator（对应 Run，但厚得多）。

这样定的理由：

- Bot 的那些做法（记忆分层、程序写的 journal、每回合补「现在的活」、夜里整理）都是为「会话随时扔、事情跟几周」准备的。放进 Coordinator，等于在它下面再长出一层 Issue，和 Vibench 已有的 Issue 重叠。
- 第一版的 Thread、component、简报按「几天、几十个 Task」设计就够了。

没选的：让 Coordinator 本身成为长期的，把 Bot 的那几样搬进来。记在 `alternatives.md` 第 15 条。

**它影响了什么。**

- 跨天之后 Task 变多的几处压力只按「几天、几十个 Task」来看。D285 之后 `done` 后的改动也建新 Task，Task 会比原来多，但仍不是一次派活一个（返工、验证都不建，D286）。
  - 第 10 期的简报已经有预算和压的先后：`advisor` 的简报超出预算时，先把做完和放弃了的 Task 压成一行。
  - 剩下的只有 `read_status` 里「Tasks 每条一行」没有上限，要不要改还没定。
- `vs-orca/04` 末尾第 1 条（long running 的起点在哪）由这一条回答。第 2、3 条（记忆在文件里、程序写的 journal）改成 long running 那一层的材料，不在 Coordinator 上做。
- 不改代码，不改 spec。

写在哪：`foundation/01-overview.md`「定位」、`prd.md`（第 2 节、第 7 节）、`alternatives.md` 第 15 条、`vs-orca/README.md`、`03`、`04`。

**D290（用户）`read_status` 里的 Tasks 暂时不压。** 现在 Router 读 Status 时，做完的 Task 也每条一行，没有上限，每份简报也带着。按 D289 的量（几十个 Task）大约一两千 token。Router 要靠做完的 Task 认 `depends_on`、回答「做到哪了」，压掉省得不多。所以不改。以后要改时用户定的做法：

- 做完的 Task 设一个上限，比如最多列 10 条；
- `read_status` 加一个参数取完整的列表。

什么时候拿出来写在 `alternatives.md` 第 16 条。

**D291（用户）Coordinator 不做 journal。** Orca 的 journal 由程序每关一个 Item 记一行，是因为它的 `MEMORY.md` 不记进度、会话随时扔、Run 安静一天就被删，不记下来做完的事就找不到了。我们一个 Coordinator 里已经有这份记录：Thread 永不删，`done` 的 Task 带着认可它的 entry，D290 之后 Status 里做完的 Task 一条不少。再做一份 journal 就是记两遍。它留给 long running 那一层：要跨几个 Coordinator 记「这个项目这几周做完了什么」时，Orca 的做法（程序写、一件一行）可以直接用。

## 22. Task 的 notes：Worker 在做的时候往 Task 上记进度（D292 到 D294，2026-12-03）

用户读到 Orca 的 `task-update --note` 时觉得可以借：做一个 Task 的 Worker 在工作中给它记进度，只有和这个 Task 有关的 Worker 能写，只能写自己的 Task。`vs-orca/03` 原来列着三个问题（和 `notify_router` 什么关系、在 Workers 列表第二行排哪、要不要清空），这一节把它们都定了。

**它补的空档。** Router 只在回合结束时被叫醒，一个回合可能三五十分钟。这期间 Task 上那句现状是 Router 上次写的，多半只是「交给了谁」，说不出做到哪。Workers 列表上「正在做的那一步」是从工具调用取的事实，太细，看不出整体。最清楚进度的是 Worker 自己。

**Orca 是覆盖写的**（2026-12-03 对着源码核过）：

- 每次尝试（Dispatch）只有一个 `progress_note` 字段，写的时候 `UPDATE ... SET progress_note = ?`（`db/dispatch-context/dispatch-progress.ts:10-17`）。
- 结算时清空：「A settled worker's last note is no longer progress」（`db/lifecycle-transition.ts:181-183`）。
- 没有历史。

用户要的是另一种：只往后加的记录，看得出哪个 Worker 在什么时候加了一条。这和纲领 5「定成不可改，不靠同步规则」一致。

**D292（用户）Task 的 notes 是只往后加的记录。**

- 每条是：谁写的（一个 Worker 或 Router）、什么时候、一句话。建了不改、不删，写错了就再加一条。
- Router 原来用 `set_task_status` 写的那句现状也并进来，成为作者是 Router 的一条。一个 Task 只有一份 notes，「现状」就是最新的那一条，读下来是这个 Task 的经过。原来第 2 问「Router 的现状和 Worker 的 note 怎么共处」因此不用规则。
- 这是 `foundation/10`「面向用户的面板由 Router 把关」的一个例外：Worker 能往自己的 Task 上加一句进度；`status` 仍然只由 Router 改。理由是 note 只陈述、不判断，而 Router 在回合中途看不到进度。

**D293（用户同意我的建议）谁能写、谁能读、在哪看得到。**

- **写**：每个 Worker 都有 `add_task_note` 这个工具，因为工具列表在 session 启动时就定了（`foundation/04`），一个 Worker 可以先开、后交 Task。调用时程序检查：这个 Task 交给过它（有 assignment），它没被归档，Task 是 `doing` 或 `submitted`。不符合就拒绝，回执写明下一步（D280）。`done`、`dropped` 的不能写（D285）。效果就是只能写自己的 Task；这条检查没有判断成分，归程序（纲领 4）。验证者手上也有这个 Task 的 assignment，也能写。一条不超过 200 字符。
- **什么时候写**：只靠提示词。一段做完、方向变了、要等很久（跑长测试）时写一句，不是每一步都写。
- **读**：谁能读这个 Task，谁就能读它的 notes。每个 Worker 本来就能读所有的 Task（公共的信息板），不另加限制。
  - Task 的 `read` 带最近 10 条（谁、什么时候、原文），超出的写条数，加一个参数读全部（和 D290 一样）。
  - `read_status` 里每个 Task 那一行只带最新一条，就是现状。
- **不进 Thread**（用户）：不记 entry，不送给 Router，不叫醒，也不附在回合结束的那一行里。note 是状态，一个回合里可能写好几次，进 Thread 只会加噪音。这是 `09`「Worker 对 Task 的操作记成 `worker.call`」之外的例外。Worker 的 session 里有这次工具调用，要看过程去那里看。
- **和 `notify_router` 并存**：note 写「我做到哪了」，只给人看、谁读 Task 谁看得到；`notify_router` 写「这件事 Router 该知道」，随下一个 batch 送到。`notify_router` 的说明里加一句「只是进度就写 note」。Orca 把 `status` 信改成 note，就是因为它被拿来报进度。走查看两者会不会混用。
- **Workers 列表第二行不改**（用户）：不显示 note。原来的「它的 Task 的现状」那一项现在取最新一条 note，作者可能是 Router，也可能是 Worker。

**D294（用户）Worker 的 session 顶部有它手上 Task 的小条。** 原来那里只有一行「手上的 Task」，改成手上每个没结束的 Task（`doing`、`submitted`）各一条小条，最近交给它的排在最前；`done`、`dropped` 的不显示。小条上有：状态图标、ID、标题、状态和持续多久、最新一条 note（谁写的、多久之前，作者不限，所以在做的 Worker 的 session 里也看得到验证者刚写的那句）。点了到左栏的那个 Task。

**我定的（实现层）：**

- Router 不另加写 note 的工具：`set_task_status` 的 `status` 本来就可选，只带 `note` 就是只加一条。
- 存成一张新表，每条一行；`crd_tasks.note` 去掉，迁移时把已有的值转成作者是 Router 的一条，时间取 `updated_at`。
- 简报里的 Task 用 `read` 的样子（带最近 10 条 note）：换了会话的 Worker 拿得回自己记过的进度。
- HTTP 的 `tasks` 里 `note` 换成 `notes`（全部，作者、时间、原文）。按 D289 是几天的量，不另开读一个 Task 的接口。要加 `API_VERSION`。

**代价。** 第 6 期已经实现、签收：要加一张表、一个工具，改 `set_task_status`、`read`、`read_status`，去掉 `crd_tasks.note`。第 8 期改提示词（Worker 的那一段、工具说明），第 9 期改 `notify_router` 的说明，第 10 期改简报，第 11 期改 HTTP 类型，第 12 期画界面。画布没改。

写在哪：`foundation/` 的 00、04、08、09、10、11，`prd.md`（5.2、5.6、5.7、5.9，第 10 节第 40 条），`ui/02-work.md`、`03-workers.md`、`README.md`，`coordinator-core.md`、`coordinator-prompts.md`、`coordinator-interactions.md`、`clocks-and-recovery.md`、`http-and-push.md`、`web.md`、`index.md`（验收标准的条数），`vs-orca/03`。给开发协调者的说明在 `tmp/2026-12-02-orca-research/relay-to-dev.md`。

## 23. 提醒和 Question 的写法：从 Orca 的 Bot 拿的两条（D295 到 D297，2026-12-03）

`vs-orca/04-bot-vs-long-running.md`「要讨论的」第 4、5 条。和用户过的时候先核了现有的设计。

**等的时候谁叫醒 Router。** Orca 的 Bot 说自己在等（Item 标 Waiting）时，必须先确保有东西会叫醒它、并写出来。用户先提的做法是「Router 留了提醒，就不触发全局静默」，这条当初已经写进了 `foundation/12`：全局静默的「球在某处」里有一条「Router 给自己留了还没到点的提醒」；有没到点的提醒也不算「事情都停下来了」（D245）。缺的不是机制，是 Router 想不想得到去用：它只在回复里说「等 CI 跑完」而不留提醒，几分钟后全局静默照样叫醒它，用户也看不出它在等什么。

**D295（用户）提醒的工具改名 `set_reminder`，第 10 期的 Router 提示词加一句怎么用。**

- 原名 `remind_me` 里的「me」是 Router 自己，人读文档时分不清。`remind_router` 从调用者（只有 Router）读像在提醒别人；`set_reminder` 两边读都不错，和 `cancel_reminder`、`list` 的 `reminders` 成对。说明里写「到点叫醒你」。
- 提示词：要等外面的事（CI、部署、某个时间点）就用 `set_reminder` 留一个，写明等什么；要等用户就提 Question，不只写在回复里。只是引导，程序不检查（纲领 1）。
- 还没实现（第 10 期 10b），改名没有代码要动。

**D296（用户）没到点的提醒在中间栏显示。** 原来只有 Router 读得到（`read_status`、简报的 Status），界面上没有，用户看不出「Router 在等 CI，15:30 再看」。

- 中间栏头部下面一条细的信息条，有没到点的提醒才出现，没有就整条消失（和「等你回答」条一个做法，一上一下）。
- 一个时一行：时钟图标、到点的时间、那句话（「15:30　看 CI 跑完没有」）。几个时只写最近到点的一个，后面「还有 2 个」，点开列出全部。
- 只能看，不能取消：第一版用户不直接改 component（`prd.md` 5.2），要取消对 Router 说。
- 到点或被取消就从条上消失；到点那一刻 Thread 上照旧多一行系统记录。
- 数据：第 11 期本来就有 `reminders` 这一部分（还没到点的提醒，`crd_reminders` 一动就推），只补写每条的字段，不加 `API_VERSION`。界面在第 12 期，画布没画。

**D297（用户）Question 的问题写成一行。** `question` 单独出现在三处只有一行的地方：「等你回答」条（「search-api 问：问题 · 等了多久」）、推送通知、等久了再发的通知。Router 把背景和问题写成一段时，这三处只看得到开头的背景，看不到要定什么。Orca 的 Bot 限问题一行、少于 140 字符、以问号结尾，背景另放。

- 第 9 期 `ask_user` 的说明加一句：`question` 写成一行、以问号结尾；不答会怎样写进 `impact`；各选项的取舍写在各自的说明里；细节不用重写，答题卡会带出那个 Worker 的回复（D270）。
- `recommend` 指向一个 option 已经有了（`prd.md` 5.5），不改。
- 先不让程序拒绝太长的问题。走查里还常出现一整段，再加字数上限，拒绝时写明下一步（D280）。

**这一轮没拿的**：`03` 的「以什么为中心」用户定了暂缓：不把 Question 挂到 Task 上，Task 在界面上怎么呈现以后再整理。`01` 的两种模式用户暂时不参考 Orca。`02` 的请求 ID、「丢了上下文怎么找回」不做：后者第 10 期的简报已经写明去掉了多少条、用 `list` 往前读，Router 到 12 万 token 就换会话，轮不到 harness 压缩。

写在哪：`foundation/04`、`12`，`prd.md`（5.4、5.5、5.9，第 10 节第 41 条），`ui/02-work.md`、`README.md`，`coordinator-interactions.md`、`clocks-and-recovery.md`、`http-and-push.md`、`web.md`、`index.md`，`vs-orca/` 的 README、01 到 04。给开发协调者的说明在 `tmp/2026-12-02-orca-research/relay-to-dev.md`。
