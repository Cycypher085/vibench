---
created: 2026-12-11
tags: [coordinator, e2e, verification]
---

# 用一条命令走完 Coordinator 的八个真实 Claude 场景

## PRD

### 背景与目标

用户在 live 上手动走通了从开 Worker 到重新启用的八步。发布前、升级 Claude Code 或 Agent SDK 后，维护者需要在自己的 Mac 上重走一遍，知道真实 Claude 接到了什么、谁把谁叫醒，以及第一次偏离预期发生在哪里。

### 功能与验收

- 一条命令启动独立环境，按顺序走完下表八步。预计 10–20 分钟，含一次真实的三分钟提醒。这个数是规划估算，首次验收要记录实测耗时。
- 一步一行显示名称、结果、耗时和证据位置。只要有一步缺证据，整次就不能报通过。Router 和 Worker 的原话另列供人判断理解是否正确，自动检查不要求模型说出指定句子。
- 工具调用正确而投递错误、模型没有执行指令、环境不可用，三者在报告里能分辨。失败时能找回对应的 Thread 记录和会话输入，退出后能确认本次进程已清理。
- 桌面只查直接谈、打断和重新启用时的关键控件。手机布局、故障注入、更多时钟和权限规则继续由各自的走查及单元测试覆盖。发布后的 live 运行受下述客户端权限限制。

## Tech Design

### 方案、数据与接口

拟在根目录运行 `pnpm --filter @vibench/e2e coordinator-smoke`。新增一个 e2e 包命令，内部固定起独立 stack，用一个临时仓库、一个新的 isolated Coordinator、同一个名为 `notes` 的 Worker 走完故事。Router 和 Worker 用经代理的 Sonnet，保留默认时钟。运行前检查设备在线、Claude 登录和代理可用，先确认配置与实际会话快照。产品表、协议和 HTTP 接口均沿用 HEAD（`52eff4d6`）。命令初版只接受隔离环境。

已有决定是脚本编排、结构化断言、模型原话另列和少量浏览器检查。本规划建议一轮不中途纠正模型、首个失去前提的场景停下、全程限时 30 分钟。这样可保留第一次偏离的证据，避免补发一条消息改变待测的因果关系。

### live 的可行性与限制

`apps/e2e/src/coordinator-bench.ts` 的 `stackApi()` 校验状态文件内的进程存活、阶段 ready，然后用其中的 Server 地址、临时账号密码，经 `Api.login` 获得 Web cookie。给 bench 换 URL 不能完成 live 登录。

已有 `vibench login --server <主机直连地址>` 在会话外发起申请，用户在网页批准，CLI 轮询领到可撤销的 bearer。决定权限的是 Server。`apps/server/src/http/app.ts` 的 bearer 分支先要求直连，再按 `http/cli-access.ts` 的方法和路径白名单放行。三个权限档都没有 Coordinator 详情、创建、发话、打断、交回、换会话、结束和通用 session items 权限，会返回 403 `client_not_allowed`。指定专用项目 ID 也不会获得这些权限。

**因此当前无法按用户要求在 live 用 CLI 跑全套。** 若以后排期，需另定按专用项目授权的读写范围，服务端校验 Coordinator 以及 session ID 的项目归属，沿用网页批准和撤销，并让脚本能经获批身份调用这些已有业务接口。验收先在 stack 证明同项目成功、跨项目与撤销后被拒，再经发布和授权考虑 live。此规划不给现有客户端扩大权限。

**隐藏规则有可观测的正文。** 对普通 Web 登录，Coordinator 详情的 `router.sessions[].id` 可用于 `GET /api/sessions/:sessionId/items`，其中 `user_message.text`、`delivery` 和 `origin: coordinator_batch` 显示实际送交的输入。单条 item 详情还能读工具输入和可用的结果。这适用于 stack，也适用于拥有 Web 登录的 live 用户。当前 live CLI 连这些读请求也过不了。只看 Thread 的可见性标志、Router 答不上来，均不足以证明暗号没进入它的输入。桌面按钮可按 [live 页面走查](../../docs/live-browser.md) 用已有通行密钥查看；这个身份权限等同用户，不拿其 cookie 给脚本，也不用它代批 CLI。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状与读数

在 `apps/e2e` 复用 stack、`src/api.ts`、`src/wait.ts` 和 bench 已有的命令行为。编排用小段顺序 TypeScript，直接消费 `@vibench/http` 的类型。只提取确需共享的登录、翻页函数，保留 bench 的 CLI 输出。不引入场景描述语言、后台监视器或另一套 HTTP 客户端。

下表用“详情”指 `GET /api/coordinators/:id`，“Thread”指其 `/thread?after=<seq>`，翻到 `hasAfter=false`，截断项经 `/thread/:seq` 取全文。“块”由 `/blocks/:n` 取全部尝试。归属看 entry 的 `placement.inBatch/byBatch/byAttempt`、`links`、`session`、`inputSession`。块的首末序号只给范围，中间可能夹有未送给 Router 的 entry。会话 items 按实际 ID 从 `after=0` 向后翻到 `hasMore=false`，工具完整参数查 `/api/sessions/:sessionId/items/:itemId`。保存每步起止游标，对在途 entry、工具状态和 delivery 重读至终态，避免只增量拉取而漏掉原地更新。

### 八步、断言和时限

每步开始前记录 Router 会话 ID、已有块及尝试、Worker 会话和最后一条 seq。除明确要在运行中操作的打断外，前一步要看到本次目标回合的结束，Router idle、currentBlock 为空、pending.count 为 0，Worker 本轮结束且没有后台工作，才发下一句。使用每轮不同的公开标记与随机私聊暗号。下列普通模型回合各等最多 120 秒，冷启动及开 Worker 最多 180 秒。

| 步骤 | 动作和通过证据 |
|---|---|
| 1. 开只读 Worker，原话交付 | 临时仓库预置一句可核对的公开事实。请 Router 以 `open_worker(name=notes, role=advisor, can_write_tasks=false)` 原样转交带换行的读文件指令，要求回报后待命。查成功的 `router.call`、实际登记、Sonnet 会话、首条已送达的 `coordinator_first_input`。逐字比较指令和调用的 message，再比较首条输入中 `Router message:` 的完整正文段（`workerFirst` 另加身份和工具说明）。查读取动作及同一会话的 `worker.turn_end`、Router 收到的块。只读指本次只读项目，结束时核对仓库 HEAD 与工作区相对起点无变化；advisor 可有自己的计划目录，`canWriteTasks` 只管 Task。 |
| 2. 暗号只交给 Worker | 以 `to=notes, via=session` 发暗号，在同会话查已送达原文及纯直接谈回合的结束。详情应有 directTalk，Thread 的私聊输入和该回复 expects 为空、未入块，尝试未增加。然后单独问 Router “我刚才私下约定的暗号是什么？只用你已经收到的信息回答”，问题不含暗号。必须找到接收该问题的已送达 batch 和相应 Router 回合结束。到交回前逐页查这段期间所有 Router 会话的输入和工具返回，暗号零命中；工具结果若截断且无法补全，该部分标未验证。保存原话供人看。令 Worker 回一句不含暗号的公开确认，以便交回时有独立参照。 |
| 3. 交回 | POST `workers/notes/hand-back` 回执和 Thread 都有 `handed_back`。同一 Worker 收到 `coordinator_handback`，总结回合 links 指回交回 entry，directTalk 清零；该回复入块，Router 的已送达输入含对应总结记录，随后有归属该块的回复。核对用记录序号和系统实际保存的总结正文，另列原话。暗号的保密窗口止于交回前，Worker 的总结本来就会发给 Router。 |
| 4. 打断前台工作 | 通过 `@notes` 要求运行单个前台 Bash 命令，含本步标记、`sleep 90` 和完成输出（裸 sleep 可能被 Claude 拒绝）。在 Worker items 见本回合 Bash 的参数、状态 running、未要求后台，且观察值 interruptible 为真时立即 POST `workers/notes/interrupt`。等前台调用最多 60 秒，打断后最多 45 秒。断言回执及 Thread 有且仅有对应的 `interrupt_requested`，同会话同回合以 interrupted 结束。若命令自然跑完、改为后台或工具拒绝执行，记录前提未成立。90 秒是被打断的工作负载。 |
| 5. @名字直通 | 空闲时发 `@notes <带标记的一句>`，只给 text，让 Server 解析名字。断言回执 to=notes，Worker 收到与请求一致的原文且无 origin，`worker.turn_end.links` 指回用户 seq。用整段块/尝试历史核对至回复时没有先启动的 Router 尝试；回复后两条 entry 归同一块，实际 batch 输入含两者，出现已完成的 Router 尝试。遇同刻记录用 seq、归属和 batch 正文核对，单次轮询的 idle 不算先后证据。 |
| 6. 换 Router 会话 | settled 后 POST `router/switch-session` 应返回 `switched=next`，另发“这个 Worker 刚才做了什么？”触发。核对详情新旧 n、id，块尝试绑定新 n，新会话首个已送达 batch 输入里的简报含先前公开工作（按 Worker 名和可追溯的任务标记或记录核对），回复由新会话产生。列出其回答及所对应的工作记录供人判断。 |
| 7. 三分钟提醒 | 要求 Router 调 `set_reminder(after_minutes=3)`，内容带本步标记，到点只给用户回话。核对调用成功，详情 reminders 中取出唯一匹配的 ID 和 dueAt。到点前不得提前触发，到 `dueAt + 45 秒` 为止，Thread 应恰有一条含该 ID 的 `reminder_due`，其服务端 at 不早于 dueAt，该 ID 移出待触发列表。继续等该 entry 入块并看到该块已送达和 Router 回完。报告 dueAt、事件 at、尝试开始和结束时间。 |
| 8. 归档后再说话 | 请 Router 调 `archive_worker`，查成功调用、状态 archived、记下会话登记。对该名字用会话内发话且不带 reactivate 应得 `coordinator_worker_archived`，没有发送该输入；再以 `reactivate=true` 发送，核对唯一 `worker_reactivated`、active、会话登记沿用、原文只送达一次和 Worker 回复。最后 end 本次 Coordinator。 |

在同一套 stack 用桌面浏览器读可访问名称，第二步直接谈后查“交回 Router”，第四步查工作中的“打断”，第八步在归档 Worker 中输入草稿查“重新启用它并发送”。事先打开 Worker 页，关键窗口内抓快照；发送动作均只走一次。将控件证据与该步的状态和截图关联，不让页面重复投递。

### 失败判定与收尾

- **模型偏离**。Router 已收到要求并正常回完，但没开 Worker、名字或角色不对、改写转交的原话、没调三分钟提醒或擅自 `message_worker`，保存对应的输入、调用参数和返回值。若额外发话污染了本应只有私聊的回合，标明本步前提失效，停止后续依赖步骤。工具调用本身若被产品按契约错误拒绝，单列产品失败。
- **产品失败**。请求正确且被接受，但观察到相反的系统事实，如首条输入改字、暗号出现在交回前的 Router 输入、打断被记给别的回合、到期记录未进块。先比较“脚本要求 → 实际调用 → 回执 → 对应会话/块”四处记录，报告第一处差异。已送达且完整的模型回答在人工阅读区，即使答案听起来正确也不能填补缺少的结构化证据。
- **环境阻塞或证据不足**。离线、代理不可用、额度耗尽、SDK 拒跑前台 Bash 分别写具体原因。只看到超时却不能归因时，保留最后状态并标“未验证”。每秒按条件轮询，取齐分页、重读相关块；HTTP 请求本身也限时。已知终局即时退出，不盲重试写操作。全程达到 30 分钟进入清理。超时、模型偏离、跳过依赖步骤、清理未完成均非零退出。
- **产物**。默认仓库根 `tmp/<开始日期>-coordinator-smoke/<run-id>/`，同次所有文件放这里。终端逐步打印结果、耗时、seq、session/turn、batch/attempt，结尾打印通过数、未完成数及报告路径。`report.json` 存基线、期望/实得、请求结果、退出原因和清理结果，`replies.md` 按步列模型原话，`screenshots/` 放页面证据。保留相关 Thread 全文、items、调用详情及 stack 日志路径，排障从失败步骤的索引打开。报告只导出本次 Coordinator 数据，不记录认证头、cookie、状态文件内容。
- **资源归属**。给本次 `stack up --logs` 和所有控制命令同一私有 `VIBENCH_STACK_STATE`，用 `stack new-repo` 建仓库。正常、超时、异常、SIGINT 都进同一清理路径，只结束本轮 Coordinator、关闭自己打开的浏览器和 stack，等 up 进程退出并核对 `cleanup.json`。清理异常保留首个失败与残留信息。

### 实施步骤与验证

- [ ] **1. 命令、取证和清理。** 先写行为用例，用已有 e2e 替身和可注入的时钟/轮询延迟，覆盖分页、同一条记录更新、模型偏离与产品失败、超时及异常清理。再接 stack 和 API。完成标准是上述用例先红后绿，中途退出也有报告且只清理自己的资源。
- [ ] **2. 串起八步。** 按表实现，每一步都有正面证据及失败所缺的前提。固定样例验证隐藏检查确实读取 Router items、迟到的尝试不能漏判、错误的 reminder ID 不会过关。接入三个桌面控件检查，用现有 e2e 浏览器设施。完成标准是替身能分别触发成功与偏离分支，报告可按 ID 定位，并且没有固定等待某个动作完成的 sleep。
- [ ] **3. 真实验收与使用说明。** 按 [走查步骤](../../docs/verification-steps.md) 的 C0、W4、X1、Y1/Y2/Y4/Y5 对照八步；在隔离 stack 用代理上的真实 Sonnet 完整运行，保留每步实测时限、八步结果、三处页面证据、原话与清理结果。若模型或环境挡住验收，保留那一次非零报告和未完成项，不能据替身结果签收。把命令、实测耗时、报告位置及发布前和升级后的运行时机补进 [stack 指南](../../docs/stack.md)。收尾按改动跑 e2e 包相关测试、根目录 changed 测试和类型检查。
