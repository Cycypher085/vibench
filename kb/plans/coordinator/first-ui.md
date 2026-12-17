---
created: 2026-12-03
tags:
  - coordinator
  - web
---

# 从桌面浏览器走完 Coordinator 的第一个任务

总计划见 [index.md](index.md)。前置依赖见 [第 8 期](coordinator-prompts.md) 和 [第 7 期](coordinator-wiring.md)。完整生命周期规则见 [交互](coordinator-interactions.md)，读接口的原方案见 [读接口与推送](http-and-push.md)。本 spec 定义第 9 期使用的生命周期、读接口及补读规则。

## PRD

### 背景

在本机用 Agent 推进项目的人，需要从一个地方发起任务、看哪个 Worker 在做什么、回答 Router 的问题，以及在出错或需要离开时控制工作。第一次桌面交付选一件可以用文字说明和验收的小功能，把从发起到交付的过程走通。

### 功能与交互

| 用户做什么 | 页面怎么响应 |
| --- | --- |
| 从桌面导航打开 Coordinator | 首页展示所有 Coordinator、项目、活动时间、在工作的 Worker 数，把已结束的收在一组。还没命名时显示项目，没发过话时标「还没开始」。「等你处理」显示停下的 Router 和挡路的 Flag，点进对应工作页。列表、项目和工作页分别有加载、空、失败和重试状态。 |
| 点新建，选择已登记的项目 | 直接进入空的工作页。设备离线或配置不支持时，在项目选择处说明原因。创建完成但第一条输入启动失败时，保留已经创建的工作页和输入历史，在工作页说清原因。 |
| 说第一句话或继续发话 | Enter 发送，Shift+Enter 换行，选字时的 Enter 继续用于输入法。保留正文的首尾空白，拒绝纯空白，发送失败可继续编辑原稿。Thread 按块展示输入、动作、回复，也显示排着的消息和 Router 正在处理哪一块。Router 在回复里问大小写等决定时，用户在同一输入框用文字回答。 |
| 看进展或打开 Worker | 左栏是 Status、Flags、Tasks 和 Decisions，右栏列 Worker 的状态、持续时间与当前在做的事。点 Worker 后在右栏看只读会话、翻更早的步骤和回复，点「Workers」返回。Router 在 Worker 工作时也能回复进展询问。 |
| Router 停下时点「重试」 | 工作页说明停下的原因，首页相应出现一条。重试按 Router 当前情况处理。等待设备或额度有各自的说明。额度需要人工处理时仍可在工作页重试，等设备的批次在设备回来后继续。 |
| 改名、End、Reopen | 标题菜单可改名，用户指定的名字优先。End 要确认并列出正在工作的 Worker，然后停止该 Coordinator 的进程，工作页变为只读。Reopen 恢复输入，原来没送给 Router 的话继续排着，截断的批次重送一次，已开的 Worker 仍在原登记下。结束并回首页后，再打开同一个 Coordinator 仍可继续编辑未发送的草稿。 |
| 连接中断、回到前台或重新打开页面 | 无需手动刷新即可追回可见数据。已翻到的旧消息和正在编辑的草稿在重连中保留。关闭页面再打开同一地址，可读回历史和各栏状态并续话。 |

第 9 期先验收用文字回答的桌面路径。结构化 Question 和答题、通知、附件、Artifact 与真实文件路径、D294 的 Worker 会话顶条、直通与交回、手动换会话、提醒与时钟、跨次访问的已读位置和手机布局继续按原承诺交付。D267 明确产品第一版包含 Artifact。桌面路径可单独验收，其余功能的交付批次待定。见[产品 PRD](../../docs/coordinator/prd.md)。

### 验收标准

1. 从桌面导航进首页，选项目新建，发第一句，看到 Router 的回复和标题。回首页能找到同一条，改名和再打开后名称一致。
2. Router 开一个带 Task 的 Worker 和一个不带 Task 的 Worker。左栏跟上 Task 变化，Workers 列表能说明各在做什么、状态持续多久。打开正在工作的 Worker，会话继续出现步骤和回复。Router 在 Thread 完整呈现该回合触发的一批、动作与回复。
3. Worker 仍在工作时问进展，由 Router 回答。Router 提出一个需要用户决定的问题，用户用文字回答，Worker 的真实输入收到这个决定，随后完成小功能，由 Router 汇报结果。
4. Router 停下时，工作页和首页给出相符的状态，点重试可继续。End 的确认框列出正在工作的 Worker。另核对实际停止集合包括 Router 和所有 active Worker 的当前会话，有活进程的空闲 Worker 也会停。工作页随后只读。Reopen 后立即说的话能处理，已开的 Worker 不重复开，被 End 截断的批次恰好续一次。若 Router 在 End 前已因别的故障停下，Reopen 后仍显示原故障，等用户重试。
5. 两个标签页断线再恢复时，各自已经加载的段都会纠正原有条目的归属。贴底页补到末尾。只加载历史的页面保留原视口锚点，更新 `lastSeq` 并提示有新内容，用户可从提示读到新增内容。关闭浏览器再打开，旧 Coordinator 可继续工作。

## Tech Design

### 现状与落点

- `packages/http/src/coordinators.ts` 的 API 80 已有新建、全貌、说话、Thread、专用 Worker item 和重试。全貌带最近十个 batch，Thread 的归属平铺且只有 `hasMore`。`apps/server/src/http/{app,schemas,api-contract}.ts` 是入口，`domain/{coordinators,coordinator-views}.ts` 做 host 校验与投影。包内已有列表、entry、batch、会话归属和两路变更回调可复用。
- `449b335f` 交了 `apps/web/src/features/coordinator/CoordinatorWorkPage.tsx`、三栏及 `.crd` 样式，Storybook `coordinator-work--continue` 和 `--walk`。`d0ce0de9` 补齐首页、项目选择、重试、结束与重开的 Storybook 旅程，复用这些展示组件和配色。`lib/coordinator-thread.ts`、`lib/coordinator-work.ts` 接新读适配。右栏用现有只读渲染与 `lib/timeline.ts` 的数据规则，保留 D148 的视觉。`sessionTurns` 原型以每条用户输入切回合，接线时改用持久化 `item.turn`、`turnsBefore` 和已有时间线分块逻辑，覆盖跨页、同回合多条输入、后台输出与中断。
- `apps/web/src/lib/coordinator-thread-cache.ts` 已有已加载页合并与水位验证。它区分首次请求尚未返回和读到空的末尾，保留一轮开始时的补读范围，按各自的版本合并归属和全文。接线时从实际请求游标与回包得出覆盖范围，验证所引用的块摘要，再送入缓存。请求调度、视口优先与锚点恢复随正式接线验收。
- 在 `app/{paths.ts,routes.tsx}` 的认证布局下加 `/coordinators`、`/coordinators/:coordinatorId`。桌面入口建议放 `components/app-header.tsx` 的 `PageNav`，沿用 Workbench 的桌面断点。用户可从工作页的 Home 图标返回。直接进入工作页及刷新沿用认证与版本闸门。首页 Flag 链到左栏的 `Fn`，Router 链到同一工作页的错误条和当前块，旧块可以按块号补读。工作页保留三栏和只读回退。拖宽、窄条、放大、复杂卡片、Worker 回合与 Thread 双向跳转随对应交互补。
- 草稿按 Coordinator ID 保存。页面刷新沿用 Workbench 的输入草稿机制。发送成功只清掉本次发出的草稿，发送失败保留原稿，等待回执时新写的内容继续保留。

### HTTP 与数据

首版采用以下读写契约。三方从 `@vibench/http` 引用同一声明。每次同步投影读取时从 Server 进程共用的计数取一个递增 `rev`，同一快照的各部分用同一个数。HTTP、命令响应与推送按同一个计数发号，低频补读即使漏了变更回调也能取到更新的 `rev`。Web 只在当前连接代次内比较。未知的登记引用、时间和观测给 `null`。Coordinator 的 HTTP 入口沿用 Web 的 Cookie 鉴权和版本闸门。表中以 `/:id` 开头的路径省略共同前缀 `/api/coordinators`。

| 接口 | 首版契约 |
| --- | --- |
| `GET /api/coordinators` | `{ rev, coordinators: CoordinatorSummary[] }`。按 `open`、`ended` 分组，组内按 `lastActivityAt ?? createdAt` 倒排，最后按 ID 固定顺序。汇总带项目/设备、标题、生命周期时间、`started`、Router 状态与原因、active/working Worker 数及 `attention` 与 `attentionCount`。`lastActivityAt` 取最后一条 Thread entry 的时间。`attention` 最多 20 条，Router 优先，其余按阻塞开始时间。首版首页按 `stopped` 和 `open && blocking` 投影，`ended` 为零。额度与设备等待从 `router.reason` 显示。 |
| `GET /:id`、`POST /api/coordinators` | 200 / 201 `{ rev, summary, meta, status, tasks, decisions, flags, workers, workerStates, router, questions, reminders, lastSeq, stableSeq, readSeq }`。创建请求仍为 `{ projectId }`，项目菜单复用 `GET /api/projects`。`questions`、`reminders` 初值 `[]`，`readSeq` 为 `null`。batch 摘要由分页响应提供。`meta` 包含设置和账号默认快照，当前 Router 会话仍按 `router.session` 展示。 |
| `GET /:id/thread` | `{ rev, entries, blocks, hasBefore, hasAfter, lastSeq, stableSeq }`。保持排他的 `after`、`before`，两者互斥。`after=0` 合法，`limit` 默认 50、范围 1–200。默认最新一页，页内升序。空 Thread 的两个水位为 `null`，两个分页标志为假。非空 Thread 越界可给空页，按查询方向和边界保留仍可翻的一侧。 |
| `GET /:id/thread/:seq`、`GET /:id/blocks/:n` | 单条响应给全文 entry 和关联块摘要，用于超过 64 KiB 标 `truncated` 的预览，缺条返回 `404 entry_not_found`。单块响应带 `rev`、块摘要和全部尝试，供试验台、错误条定位及当前块不在已读页时补读。`around`、`parts/:part`、已读、Worker 回合及深定位接口随需求接入。 |
| `POST /:id/messages`、`POST /:id/router/retry` | 201 `{ rev, entry }` 及 200 `{ rev, summary, router }`。发送仍为 `{ text }`，重试拒绝沿用 `409 coordinator_retry_refused`。以返回的 `seq` 合并输入，继续按新读确认归属。 |
| `PATCH /:id`、`POST /:id/end`、`POST /:id/reopen` | `PATCH` 只接 `{ title }`，裁去标题首尾空白后要求非空、一行、最多 80 个码点，返回 `{ rev, summary, meta }`。End、Reopen 请求体空，返回 `{ rev, summary, meta, router }`。重开 open 为 `409 coordinator_not_ended`。已结束时发送、重试、改名、重复结束为 `409 coordinator_ended`。已结束的读照常。 |
| `GET /api/sessions/:sessionId/items` 与 `…/items/:itemId` | 按 `as_` 会话 ID 分流，校验会话包登记、Coordinator owner 和 `ownerOfSession`，复用 `ItemPage`（含 `turnsBefore`）与单条详情。未知、归属不符、item 不属于该会话返回 `404 not_found`。会话凭据和 CLI 凭据不能读，通用会话写入口仍由 Issue 服务处理。专用 Worker item 入口保留，会话号参数照旧，回包带实际 `sessionId` 供试验台对账。 |

- Entry 保留内容联合与 `seq`、`turn`，用 `session: { who, n, id } | null` 指向**产生**它的登记。`placement` 持有 `inBatch`、`byBatch`、`byAttempt`、`held`、`heldDetail`。未上线附件时后两项为空。用同一 `pendingForRouter` 判定未归块且 `expects` 有值、未丢弃的候选。`info` 随下一批送，`reply` 和 `act` 才唤醒。排队和归块靠持久化字段，`to` 只说明收件人。`pending.count` 计全部候选，正文走分页。
- 页内带每个被引用块的摘要，含 `n`、状态、输入/输出的总数和头尾、`replySeq`、最近十次尝试和总次数。页从块的动作开始也能显示块头。用 `seq` 合并单条，用 `n` 合并块，`byAttempt` 区分尝试。已结束、暂停和等重试的未完成块仍是 `processing`，界面再结合 `meta.state` 与 `router` 渲染。
- `stableSeq` 取仍排着或留着、未完成块、仍会补归属的内置 Router 工具 entry 中最小 `seq` 减一，没有则等于 `lastSeq`。首版 `isolated` 下第三项应为空。启用 `in-project` 时一并接回合高水位，避免已完成的 `stray` 让水位永远停止。End 期间，未归块的待处理消息和未完成块继续约束水位。
- `workers` 是登记，含 `currentSession: { n, id } | null` 及历史登记。`workerStates` 按名字提供状态、当前会话的 `activity: { text, since }`、Router 最近一次成功记录的交代 `lastMessage: { text, at, seq }` 和观测。列表只用全貌。打开右栏会话时才订阅和读 item。Worker 的 Router 输入用现有 `origin` 与送达状态标记。旧回合的 git 事实读取对应 Thread entry，回合详情接口上线后再加入右栏定位。
- D292/D293 后端已迁移旧备注，现行 API 80 继续投影 Router 的最新 `note`。桌面新版的类型与 fixture 使用全作者的 `notes: { by, at, text }[]`，按写入先后排列，Router 的 `by` 为 `null`。左栏按 D293 显示最后一条及其作者。Worker 列表无独立的 notes 行，右栏的 Task 顶条随 D294 接入。Worker 写入进度只刷新 Task，Thread 不新增条目，Router 不开回合。
- 新增 `crd_coordinators.ended_at` 可空，End 与状态同事务写，Reopen 同事务清。旧行没有可证实的结束时间时保留空值。`rev`、水位和 UI 查询状态由投影与缓存管理，复用现有库表和迁移流程。

### 粗刷新、分页和连接代次

1. Server 从 `Coordinators.onChange(id)` 和所属 `Sessions.onChange` 合并提示。对同一 ID 用可注入的短窗口合并并尾发，每次取最新完整汇总，向全部通过认证的流发 `coordinator.updated { rev, summary }`。同汇总下 Worker 步骤、entry 正文或归属变化仍触发。会话 item 用现有 `session.item.created/updated`，只发给订阅该 `sessionId` 的连接，读无 `detail` 的 item。监听与定时器随 runtime 注销。这一批沿用现有 SSE `ready` 和隧道帧。
2. 首次 `ready` 后读可见首页。进工作页并行读全貌与最新页。每次 `ready`（包括切换 Worker 订阅）增加代次、清当前代的 `rev` 比较值，丢弃旧请求与旧验证进度。保留已展示的段、草稿、视口和上次已补齐水位。列表按 Coordinator ID 和 `rev` 合并，旧列表不能抹掉新行。详情各部分、entry `seq` 和块 `n` 分别比较，较早页中此前未加载的条目仍可合入。每个打开的 ID 同时至多一轮重读，期间的新目标尾随一轮。迟到的命令响应随发出时的代次处理，通过重读确认其结果，命令不自动补发。Coordinator 查询登记到 `isPushMaintained`。
3. Thread 手上保留独立连续段，至多一个接着末尾。空 Thread 先记一个末尾在 0 的空段。以客户端已共同验证的 `S` 为起点，每轮用**同一次全貌**固定 `R=rev`、`T=stableSeq`、`L=lastSeq`，空值当 0。即使 `T=S` 也补读。对每段 `[a,b]` 从 `after=max(S,a−1)` 验证到 `b`，末尾段向后接到 `L`。用于验证的页必须同代、`rev≥R`、`stableSeq≥T`，且带回所引块摘要。按 `seq` 和块号合并缓存，另记实证覆盖范围。历史段之间保留空隙。只有历史段时更新 `lastSeq` 并提示有新内容，用户点提示才读取最新页并接上末尾段，保留历史段和未加载的间隔。并发翻到、在 `L` 以内的新范围也计入验证。`L` 之后的条目可以接到连续尾段，下一轮验证。旧水位页新带入 `seq≤S` 时先重读。全文缓存按 Coordinator ID 和 `seq` 寻址，接到新页仍按当前 entry 更新归属，保留先前已经读到的完整正文。
4. **整轮相关范围都读齐才把 `S` 推到 `T`**。页失败、缺页或换代时保留已验证水位。任一页看到高于 `T` 的服务端水位，记为下一轮目标，即使此后无推送也重读。每次调度约 1000 条的预算，达到后记录同代覆盖及剩余游标，下一次可见页补读继续。优先当前视口，按 entry `seq` 与相对偏移恢复锚点，气泡移入块也能找回。只有原来贴底才继续跟随。
5. Worker 会话先加 `sessionId` 订阅，等新 `ready` 后首读，离开右栏或换会话时退订。`sync.ts` 的在途 item 缓冲、合并、游标和详情缓存均以会话 ID 隔开，Issue 与 `as_` 的整数 item ID 可相同。按会话合并 item ID 和 `updatedAt`，显式补读用 `loadOlder` 和 `catchUp`，后者从最新页用 `before` 倒读到已加载最早的 item，保留历史、滚动及展开状态。切换时迟到页只能写原会话缓存，并校验代次。
6. 在现有版本检查后，回前台立即补读可见首页或工作页。页面一直可见时也用可配置低频调度。工作页同时给展开且已有缓存的 Worker 调同一个 `catchUp`。短暂切走并无新 `ready` 时也补，等待新 `ready` 时归并触发。隐藏、关闭、版本闸门暂停时停计时。同会话正在补读就合并，晚到触发可留一轮尾随。这样可发现漏掉的新建与旧 item 的最后一次更新。上线前记录间隔、每可见标签页请求量、长历史收敛耗时和视口效果，供以后判断是否实施精确推送，阈值与期号另定。

### 生命周期

- End 的确认框按 `workers` 和 `workerStates` 列 active 且 `working` 的 Worker。命令在同一事务写状态、时间和一条用户可见的 `system.event`，并调用会话包停止 Router 与所有 active Worker 的当前会话，包含有活进程的空闲 Worker。清掉会话层计划与等待输入，保留登记。停止回执可稍后到达，结束期间历史仍可读。按 End 前的 Router 状态结算尝试。

  | End 前的状态 | End 时 | Reopen 时 |
  | --- | --- | --- |
  | `idle` | 保持原状态 | 登记「看一眼」，按原规则送待处理输入 |
  | 处理中或等设备，且尝试仍开放 | 将尝试结为未完成，原因 `end`，`sawTurnEnd: false`，Router 置 `stopped`、原因 `end` | 同一个块自动新建一次 `replace`，随输入附 Status 和已做的调用 |
  | 原本已 `stopped`，包括投递结果不确定且仍有开放尝试 | 同事务结掉仍开放的尝试，保留 Router 原状态与故障原因 | 保留原故障，等人工重试 |
  | `waiting` 等额度，尝试已结算 | 保留状态、原因与 Coordinator 层已有的等待期限 | 继续按额度等待路径，或由用户发起重试 |

- Reopen 同事务恢复 `open`、清结束时间、记用户可见的系统 entry，再按上表处理。设备不可用仍可重开。Worker 等 Router 再派活时按需恢复。重开后立即发话的输入排在 `stop_after` 之后，旧回执只处理自己的 `failed` 项。结束期间到达的 Worker 事件只认领，重开后才到的按既有生命周期规则处理。附件传输、直通丢弃及 Question/时钟与 End 的附加规则随对应交付接入。
- `PATCH` 把 `titleSetBy` 记为 `user`。无论首次 Router 命名与改名哪个先到，用户标题都优先。

### 实施与合入顺序

| 步骤 | 主责与依赖 | 验收 |
| --- | --- | --- |
| 1. HTTP 类型 | Codex sol 准备 `packages/http/src/{coordinators,stream}.ts` 的共用类型补丁。API 指纹覆盖全部 HTTP 类型源码，新增声明也会改变指纹。先在临时目录编译并验证补丁可应用，正式接线时按路径单独提交，和生产路由、迁移、升版与指纹一起合入。 | 准备阶段核对新旧类型都可编译、当前分支 API 80 指纹可验证。正式切换后由 Server、Web 和 FakeServer 使用共用类型，旧页面由版本闸门提示。 |
| 2. 桌面准备 | Claude。已有工作页 story 可立刻复用，共用类型可读后接 FakeServer。可以在第 8 期收尾或后端审阅期间做纯缓存合并、fixture、首页、空态、选项目、三栏、只读会话、重试、确认及重开状态。 | 两个 story 保留可独立走查的入口，页面级故事走同一路由与适配，不重复造一套 HTTP 类型。完成下文第一步验证。 |
| 3. 核心与 host | Astra 负责包内生命周期和水位。Codex sol 负责 Server、SSE 和试验台。后端开工按第 8 期收尾、D277 ③及第 7 期 Claude Worker 恢复补验的顺序。先完成内部读投影、迁移和测试，再切线上路由。 | 替身 Dispatcher 测创建到续话、跨页、同 ID 归属、生命周期与鉴权。假时钟测合并尾发和 stop 的竞态。`coordinator-bench` 的 `new/show/watch/export/worker/retry` 同步，保留 `export` 为有序全文 entry 数组，`show` 保留最近批次和完整尝试，`watch` 能看到同一块新增尝试，`worker` 固定实际会话 ID。旧块通过单块接口读取，历史页按 `hasBefore/hasAfter` 翻。块摘要给完整范围，列表输出精确输入序号时按 `placement.inBatch` 筛选，范围中可能有其他 entry。 |
| 4. 正式接线 | Claude 接 `api/client`、Query、`sync.ts` 和视图，FakeServer 与 Server 对齐。协调者把实际 HTTP、Web、试验台和版本切换作为同一可发布批次收齐。独立审阅由 Neon 和 Astra 按总计划完成。 | 更新 `apps/server/src/http/api-contract.ts`，登记新增路由、schema、响应错误、推送受众、`as_` 分流及分页语义。首版从 80 升到 81，审阅发现 Worker item 已返回的 `turn` 缺少共用类型声明，随后追加 82。`pnpm api:contract --record --base HEAD` 保留既有指纹。`TUNNEL_VERSION` 和 Dispatcher 协议沿用。包含正式返回、路由或语义变化的中间提交随升版一起合入可发布分支。 |
| 5. 真实栈签收 | Claude Sonnet 执行下文第二步验证，协调者按独立审阅和原始证据核对。 | 用真实 Server、Dispatcher 和 Claude 在浏览器完成 PRD 旅程，并复核断线补读。证据与最终提交绑定。 |

### 测试与验证

**第一步，替身与 Storybook。** 逻辑先写失败用例。时间相关用注入调度，分页拼接用固定种子 property test 再加边界例。核心故事覆盖首页、创建及错误、处理中和排队、打开 Worker、重试、End 和 Reopen，补一次窗口放大和缩小后的滚动跟随。对 FakeServer 与实际 Server 用相同契约样例对账，涵盖页首只有动作、空页/越界、同一 `seq` 从队列进块、工具详情和 Worker 会话 ID 冲突。覆盖 End 时闲置、处理中、等设备、等额度、原本停下和刚重开立即发话。抽取晚到 stop 回执，核对旧进程正常退出与接续的界线。只读页面、中途等待和拒绝文案在相应位置一致。

| 容易漏的情况 | 必须观察到 |
| --- | --- |
| 已 `stopped` 但仍有开放尝试 | 用假时钟构造投递结果未知、`router.reason.code=uncertain`、处理块上仍有开放 attempt。End 后检查原 attempt 已有结束时间、块仍待处理、Router 原状态与原因未被覆盖。推进假时钟并 Reopen，仍显示原故障，尝试数不增加，也无自动重送。随后手动重试按其原规则另起尝试。 |
| Thread 多页间水位推进且 SSE 漏报 | 已加载 `#1–#99`，首轮全貌 `T=0,L=99`。第一页 `#1–#50` 看到 `#1` 排队，第二页前 `#1` 进块、`#100` 收尾且该页报 `stableSeq=100`。首轮 `S` 仍为 0。仅凭第二页的新水位触发下一轮。重读第一页并补齐整轮时，`#1` 只出现在归属块且摘要为 `done`，`S` 才到 100。另验页失败、旧代晚到、超预算期间历史和视口保留。 |
| Worker 最后一次同 ID 更新漏报 | 已加载且翻向早期的 `as_search` item `7` 在最新 200 条之外，由 `running` 变 `done`、`updatedAt` 更新，无后续 item，SSE 持续连接。分别触发短暂离开后回前台、可见页定时补读，倒读到 `7` 后原位更新且只出现一次，无新 `ready`。另交错两个会话的同数字 ID 及切换前的在途响应。 |
| 首页漏掉新建 | SSE 保持连接，另一标签页新建并丢掉该事件。分别触发前台和可见页定时补读，新 ID 出现。期间同一现有 ID 更高 `rev` 的推送保持最新。 |
| 两个标签页的加载范围不同 | 用 Storybook/FakeServer 或缓存测试分别预置接着末尾的连续段，以及只有历史的段。让两页各自已加载的 entry 在断线期间改变归属，并写入新 entry。`ready` 后两页各自纠正旧归属。贴底页追加新内容，纯历史页保留旧 `seq` 的锚点，更新 `lastSeq`，用户点新内容提示后能读到新增条目。 |

收尾按仓库规则串行跑 `pnpm test --changed` 与 `pnpm typecheck`，并跑命中的 `pnpm test:stories`。托管检查按变更检测器执行。重点核对 R1（FakeServer 与试验台）、R3（受控时钟）、R7（状态与错误文案）、R9/R10（换代和改窗口尺寸时的视口与草稿）、R12（停止和晚到回执）。

**第二步，真实栈浏览器走查。** 参照 [验证规则](../../docs/verification.md)及[验证步骤](../../docs/verification-steps.md)的准备、登录、登记 git 项目、第 5–7 步回合进行/结束/续话、第 13 步推送中断及第 18 步 Server 重启。只用隔离的 `pnpm stack` 和主设备，克隆获准的真实项目，登录、从导航创建、文字完成小功能、看三栏和打开 Worker 都从浏览器操作。确认 Router 和 Claude Worker 的快照是 Sonnet，使用试验台设置账号 role 默认并用 `session:inspect` 核对，模型无法调整时记录产品缺口并暂停真实栈验收。

1. 按 PRD 1–3 走到 Worker 真正收下文字决定并交付。让一个 Worker 保持工作时问进展，核对它的同一会话和回合未被打断。记录浏览器、工作目录中的 git 提交、Thread 和真实 Worker 输入。
2. 在测试栈确认本轮 Router 会话及输入已送达，再仅对该登记进程注入退出故障，核对首页、状态条和重试后恢复。另安排 Router 有处理中的块、一名活跃工作的 Worker 和一名空闲但进程尚在的 active Worker。从页面 End 时核对确认框只列工作的 Worker。提交后按会话登记逐个核对 Router 与两位 Worker 的进程退出、工作页只读和首页分组。Reopen 立即发一句，用登记和尝试数确认未重复开 Worker、同块只续一次。
3. 两个标签页分别停在历史和末尾。处理中用同一 stack 的 `server kill` / `server start`，保留 Dispatcher。对照 `coordinator-bench export/show/worker` 与 `session:inspect`，核对两页各自已加载的 entry 归属、块和展开的 Worker item。贴底页补到末尾，历史视口保留锚点并能用新内容提示查看新增。仅加载历史段的情形用上表的受控用例显式验证，真实浏览器往上翻可能仍缓存末尾段。保留重连期间的草稿，关闭浏览器后从同一地址续话。
4. 保留最终提交号、逐项结果、stack 日志与受控会话证据，关键截图放该任务目录的 `screenshots/`，最后关闭自己创建的浏览器和 stack。以浏览器实走加独立数据对账为签收条件。

### 2026-12-04 桌面验证记录

- 主旅程以 `85a57e8b` 在隔离栈走查。十条真实 Router 与 Worker 会话均为 Sonnet。用户在浏览器新建、改名、问仍在工作的 Worker 的进度、回答决定并收到交付。原生会话确认决定已进入 Worker 输入，隔离项目的提交 `9dd2030` 通过 `go test ./...`。
- 人工停止已登记的 Router 后，真实重试在原块完成下一次尝试。End 的确认框只列工作中的 Worker，实际停止 Router、工作中的 Worker 与仍有进程的空闲 Worker。Reopen 保留登记，原块仅续一次。晚到的 stop 回执、结束前已停下的故障在受控用例通过。
- 两标签页分别查看旧位置和末尾，真实 Server 重启及浏览器链路中断后恢复。保留草稿与旧位置，排队输入没有重复展示，Worker 条目按原 ID 更新。约 155 条的历史上，两轮旧视口的相对位置差均为 0px。Worker 工作期间单页约 107 秒观察到 29 次全貌、8 次 Thread、3 次 Worker items 请求。空闲时每 30 秒读一次全貌，展开 Worker 时另读一次 items。长历史的约 1000 条预算待实测。
- 上一版在 1024 与 1280 宽的「重试」受遮挡。`5279a74b` 修布局、复用断线提示，并按实端范围排序 Thread 的块。`545e9b90` 修缺口、跨页工具行锚点和部分加载的输入计数。最终代码用新隔离栈补验，1024、1280、1440 三档按钮均可命中，1280 档一次点击只发一笔请求并完成一次尝试。工作页和首页断线时显示同一提示，恢复后消失。以首轮原始回包复放，块 6 保持在块 7 前，块 7 的 120 条输入依次显示已读到 37、87、120 条。
- 三栏画布最小宽度为 1024。在 768 与 1023 宽仍可使用中栏操作、从页头横向滚动画布。各栏正文内的横向滚轮传递和标题菜单的长路径排版留待窄窗口适配。

逐项证据、核对范围及清理记录放在 `tmp/2026-12-01-coordinator-backend/` 的 `summaries/cb-first-ui-desktop-verify.md` 和 `summaries/cb-first-ui-dock-verify.md`。托管、Safari、手机界面与输入法实体按键未在这轮走查。
