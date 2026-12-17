---
created: 2026-12-16
tags:
  - coordinator
  - worker
  - router
  - sessions
  - rewind
---

# Worker 会话的 Rewind：退回到某条消息之前

> 状态：按评审修订（2026-12-16），先不开工。Q32–Q35、Q38、Q39、Q47–Q50 都由用户决定，已写进正文。分三个 Task，等用户确认开工后再建。

## PRD

### 背景

Worker 走偏了，或者交给它的话没说清，用户现在只能再补一句。前面的误解和弯路还留在它的上下文里，继续影响它。用户想回到那条消息发出之前，改好措辞重新来。

### 目标

- 把 Worker 的对话退回到用户或 Router 的某条消息之前，并把那条消息的文字放进输入框，改完再发。
- Router 马上知道发生了退回，由它决定要不要问用户、要不要调整方向。

### 用户的决定

| 问题 | 决定 |
|---|---|
| Q32 什么时候退 | 点击并确认后立刻退。同时把这件事发给 Router，由它自己看着办。它很可能来问用户为什么退，用户再和它沟通，让它调整方向 |
| Q33 文件 | 不动文件 |
| Q34 和接管的关系 | 不算接管，接管状态不变 |
| Q35 退掉的内容 | 折叠成一行「已退回 3 轮」，可以展开 |
| Q38 已接管时，退掉了 Router 见过的内容 | 告诉 Router，但不叫醒 |
| Q39 没接管时，每次退回都让 Router 运行一次 | 接受，哪怕只是改个错字 |
| Q47 退回期间 Router 给这个 Worker 发消息 | 拒收。退回有结果后告诉 Router 哪条没发出，退回失败时也一样 |
| Q48 程序自动补充的内容 | 一句说明，加上还没完成的 Task 编号 |
| Q49 在哪里折叠（取代 Q40） | 只在 Worker 会话折叠，Thread 不折叠 |
| Q50 放回输入框的内容 | 第一版只放文字，不放附件 |

**Q32 和 Q34 合在一起怎么理解。** Q34 的选项原来写着「Router 不被叫醒」，那是配合「发送时才退」的。用户在 Q32 选了立刻退，并要求 Router 收到后能有所动作，所以以 Q32 为准：**没接管时叫醒 Router**。Q34 只决定一件事：退回不改变接管状态。

| 退回时的状态 | Router 收到什么 | 叫醒吗 |
|---|---|---|
| 没接管 | 退到了哪条消息之前、退掉了哪几轮 | **叫醒** |
| 已接管，退掉的内容里有 Router 见过的 | 只说它见过的那些被退掉了 | 不叫醒，跟下一批消息一起给它 |
| 已接管，退掉的全是私下对话 | 什么都不收到 | 不 |

三种情况都不透露私下对话的内容和编号。没接管时也会碰到：用户交回之后，再退到接管期间说的某句话之前。

已接管时不叫醒，是因为用户担心的「Router 插话」不会发生：接管期间它本来就不能给这个 Worker 发话。

### 功能与交互

#### 入口和确认

鼠标移到 Worker 会话里用户或 Router 的消息上，消息下方出现「Rewind」。键盘焦点移到消息上时同样出现。点击后在原处展开确认：

```
                        ┌───────────────────────────────────┐
                        │ 把通知那一段也改成新的写法。          │
                        └───────────────────────────────────┘
  ┌──────────────────────────────────────────────────────────┐
  │ 退回到这条消息之前？                                        │
  │ notes 会忘掉这条消息和之后的 3 轮对话，正在做的这一轮会停下。   │
  │ 已经改的文件、提交和 Task 不会撤销。Coordinator 会收到通知。    │
  │                                        [ 退回 ]  [ 取消 ]   │
  └──────────────────────────────────────────────────────────┘
```

- 没有正在做的一轮时，去掉「正在做的这一轮会停下」。
- 已接管时，最后一句换成「Coordinator 看不到你们的私下对话」。
- 确认框打开期间又多了几轮，轮数跟着变。

#### 退回之后

1. 点「退回」后，确认框换成「正在退回…」。输入框可以打字，但暂时不能发送、接管、交回或打断。一般几秒完成。
2. 完成后，这条消息和之后的内容折叠成一行，消息的文字放进输入框，光标停在末尾：

```
  ▸ 已退回 3 轮 · 14:32                          ← 点开看原来的内容，只读
  ┌──────────────────────────────────────────────────────────┐
  │ 把通知那一段也改成新的写法。▏                                │
  └──────────────────────────────────────────────────────────┘
```

3. 用户改完发送，或者先不发。不发也可以，Worker 就停在那里等下一句。

放进输入框的内容：

- **用户的消息**：只放原文。附件不放回去，在折叠的那一行里还能打开，要用就重新添加。
- **Router 的消息**：只放它写的那段话，不含程序附上的 Task 内容和身份说明。改完发出去，算用户说的话。
- 输入框里原来有没发的草稿时，草稿留在后面，中间空一行，草稿里的附件不动。
- 等待期间切到别的 Worker 或别的页面再回来，文字照样会放进去。

退回后的第一条消息，不论谁发的，末尾都由程序附一小段话：

- 前面有几轮对话被移除了，但那几轮改的文件和提交还在，动手前先看一下现状。只读的 Worker 不提文件。
- 还没完成的 Task 编号，需要时让它自己去读。没有就不写。

不重发 Task 正文和身份说明：身份和工作规则每次启动都会给 Worker。

#### Router 怎么处理

没接管时，Router 会立刻运行，看到退到哪条之前、退掉了哪几轮、哪些消息因此没送到。它评估计划要不要变，原因不清楚就简短地问用户。

用户这时多半正在改那条消息，所以它被要求**先别给这个 Worker 发话**，等用户和 Worker 说过话，或者用户让它发，再继续。

退掉的几轮里已经发生的事不会撤销：建的 Task、交的 Artifact、Router 据此派出去的活都还在，由 Router 处理。

#### Thread 上的显示

- 多一行「你把 notes 退回到 14:20 的消息之前，退掉 3 轮」，点击打开 Worker 会话里折叠的那一行。
- 退掉的几轮在 Thread 里的回复照原样显示，不折叠。Router 后来的决定是根据它们做的，折叠了反而看不懂。
- 从这些回复点进 Worker 会话，会自动展开折叠的那一行。
- 接管期间只退掉了私下对话时，Thread 不加这一行，因为 Thread 里本来就没有那些对话。

#### 哪些消息有按钮

| 消息 | 有没有 |
|---|---|
| 用户在会话里说的、用户 `@名字` 说的 | 有 |
| Router 发的，包括 Worker 的第一条消息 | 有 |
| 程序发的：恢复后继续、换会话的简报、总结指令 | 没有 |
| Worker 工作途中插进去的消息 | 没有。从那一轮开头的消息退 |
| 还没送到，或者没送成的消息 | 没有 |
| 已经退掉的内容里的消息 | 没有 |
| 以前的会话、已归档的 Worker、已结束的 Coordinator | 没有 |
| 手机 | 第一版没有。手机上能看到折叠行和 Thread 记录 |

#### 边界情况

| 情况 | 结果 |
|---|---|
| Worker 正在做一轮 | 停掉。它启动的后台任务也会结束 |
| 后面还有排着没送到的消息 | 一并撤回，归入折叠的那一行。Router 会看到它发的哪几条没送到 |
| 有带附件的消息还没送到设备 | 退回成功后不再送，在 Thread 里标成没送到，原因是已退回。退回失败就照常送 |
| 设备离线 | 点「退回」后提示「设备离线，现在退不了」，什么都不改变 |
| 退回途中设备断线 | 显示「等设备上线后继续退回」，上线后接着做完。这期间不能给它发消息，文字可以先写着 |
| 找不到原来的对话记录，或退回失败 | 提示「没能退回，对话没有变化」，正在做的那一轮也不会停。提示留到用户关掉、发话或再退一次 |
| 正在等用量额度恢复 | 可以退。原来的等待取消，不会到点自动继续 |
| 退回后还没发话，Worker 的进程或设备重启 | 仍停在退回后的位置 |
| 连续退两次 | 可以再往前退。相邻的折叠合并成一行，轮数相加。第二次没退成，第一次的结果不受影响 |
| 退回中又点一次，或另一台设备同时退 | 以先到的为准，后到的刷新成最新状态 |
| 页面显示的接管状态已经过时 | 不退，提示「接管状态刚变了，请确认后再退」，避免把私下的事告诉 Router |
| 退回期间 Router 给它发消息、打断或归档它 | 拒绝，什么都不做。有结果后告诉 Router 哪几个操作没做成。退回失败时也会为此叫醒 Router，否则它会一直等 |
| 退回期间用户从别的页面发话、接管、交回或打断 | 不执行，提示「正在退回，完成后再试」，写的字还在 |
| 退回期间结束 Coordinator | 照常结束，退回作废 |
| 退回完成前刷新或关掉页面 | 退回照常完成，但消息不会自动进输入框。可以展开折叠的那一行复制 |

### 不做的事

- 不撤销文件、提交、Task、Artifact 和 Router 已经做的事。
- 不做「撤销退回」。原来的对话仍保存在设备上，以后可以补。
- 不能从一轮的中间退。
- 不做 Router 自己对话的退回，也不做旧版 Issue 会话的退回。
- 手机上不做入口。
- 不把附件放回输入框。

### 验收标准

1. 鼠标移到用户或 Router 的消息上出现「Rewind」，上表写「没有」的几种不出现。
2. Claude 和 Codex 的 Worker 各退一次：问它前面说过什么，它只记得退回点之前的内容。
3. 退回后内容在 Worker 会话里折叠成一行，轮数正确（退掉很长的内容时也是），能展开。消息的文字进了输入框，原有草稿和附件还在。中途切到别的 Worker 再回来也一样。
4. 没接管时退回，用户不发任何话，Router 也会立刻运行，并能说出退到了哪里。它没有给这个 Worker 发话。
5. 已接管时退掉私下对话，Router 没有运行，也读不到任何相关记录。退掉它见过的内容时，它没有因此运行，下一次运行时能看到。不论是否接管，它都看不到私下消息的内容和编号。
6. 退回前后接管状态不变。
7. Worker 正在工作时退回，它停下来，之后不会自己继续原来的活。
8. 退到第一条消息之前再发话，Worker 仍知道自己是谁，能说出手上 Task 的编号，并能读到内容。
9. 退掉的几轮改过的文件没有变化，Worker 收到了那句说明，且只收到一次。
10. 退回后重启设备上的 Vibench，再发话，Worker 仍停在退回后的位置。
11. 设备离线、对话记录丢失时，对话没有任何变化，也有提示。页面不会一直停在「正在退回…」。
12. 退回期间 Router 发的消息没有送到 Worker。退回成功或失败后，Router 都知道是哪条。
13. Thread 里原来的回复没有折叠。Worker 列表里不再显示退掉的那条指令。

## Tech Design

### 方案

Worker 在 Vibench 里的会话不换，只换它背后的原生会话。设备先核对能不能退，再停掉进程，记下「从原生会话的哪一处接着走」，并把退掉的条目标记出来。下一条输入启动进程时，从那一处分出一条新的原生会话。原来的原生会话不动。

| | 决策 | 理由和备选 |
|---|---|---|
| W1 | 两种 Agent 都分出新的原生会话，不在原会话上截断 | 原会话完整保留，失败可以重来。实测 Claude 在原会话上截断并说过新话之后，旧的一段就接不回去了。Codex 的 `thread/revert` 会改写历史 |
| W2 | 分叉推迟到下一次启动，退回时只核对位置、停进程、改标记 | Claude 经 CLI 分叉要有输入才会落盘。备选是 SDK 的 `forkSession()`，不用等输入，但它会换掉每条消息的 UUID，再退一次时就对不上输入 ID 了。CLI 的分叉保留 UUID |
| W3 | 退回只按整轮，从打开这一轮的那条输入算起 | Codex 只能按轮分叉。live 上 Claude Worker 的 154 轮里，只有 9 轮有多条输入 |
| W4 | 条目只标记，不删除 | 折叠、链接和以后的撤销都要用 |
| W5 | 正在做的那一轮计入退掉的轮，轮次编号不重用 | Thread 按「会话加轮次」指向内容，重用编号会让旧链接指到新内容 |
| W6 | 设备确认退回之后，Server 才写 Thread 记录 | 失败时 Router 不会收到一条没发生过的事 |
| W7 | 没接管时记录是 `act`。已接管时，涉及 Router 可见内容的是 `info`，其余对 Router 隐藏 | 见 PRD 的表。退回期间不能接管或交回，所以接管状态不会中途变 |
| W8 | 退回后的第一条输入由 Server 在末尾附一段固定的话，用户的原话不改 | 放在送输入的唯一入口。不判断退掉的几轮有没有改文件：现有判断把任何命令都算上，几乎总是真 |
| W9 | 退回期间，这个 Worker 的写入全部拒绝 | 这时的消息是根据将被退掉的内容写的。收下它，Worker 会按旧方向开工，W8 的话也会附到后一条上 |
| W10 | 「正在退回的请求」和「退回后还没用掉的东西」分开存 | 放在一起时，第二次退回会盖掉第一次的分叉位置，一旦失败就找不回来 |
| W11 | 先取到分叉位置，再停进程 | 取不到就直接报失败，正在做的一轮不受影响。停了之后只剩本地写库，中断了可以接着做 |

#### 为什么不用现有的「换会话」

Worker 换会话（`switchWorkerSession`）是停掉旧会话，登记第 n+1 个 Vibench 会话，用一份简报开头。它解决的是「旧会话不能用或太长」，拿来做退回有四个问题：

1. **省不掉分叉。** 简报是摘要，不是原来的对话。要让 Worker 准确停在某条消息之前，仍然要从原生会话分叉，换会话只能提供登记这一步。
2. **保留下来的对话会留在旧会话里。** 新会话的时间线是空的，要么复制条目，要么把两个会话拼起来显示。用户想再往前退时，目标在「以前的会话」里，还得沿着会话一路往回找。
3. **编号和链接会断开。** 轮次从 1 重新数。Thread 按「会话加轮次」指向内容，仍在对话里的几轮会指到旧会话。连续失败次数、已收到的轮次等也按会话记，都要搬过去。
4. **失败时要撤销登记。** 换会话先登记、后启动。退回要等设备确认才算数，失败时最好什么都没发生过。

会话不换、只换原生会话，已经有先例：Claude 执行 `/clear` 后原生会话 ID 会变，Vibench 会话照旧（`session.agent_session_changed`）。

换会话仍是退路：退回之后会话死掉，或到了该换会话的时候，就照常换，简报里去掉退掉的内容。

### 数据变动

| 位置 | 变动 |
|---|---|
| 会话（`sessionColumns()` 末尾，设备库和 Server 副本都加） | `rewind_request`：正在退回的请求和做到哪一步，有结果就清空。<br>`fork_at`：下次启动从哪里分叉，`{ from, at }`，`from` 是原来的原生会话 ID，`at` 是位置。成功退回才写，用掉才清 |
| 条目（`itemColumns()` 末尾，两边都加） | `rewound_at`：被退掉的时间。空就是仍在对话里 |
| 条目的新种类 `rewound` | 每次成功的退回插入一条，带这次退掉的轮数和轮次范围。折叠行的轮数从它来，不用数已加载的条目 |
| 设备库新表 `as_native_turns` | Codex 的轮次编号对应的原生轮次 ID。迁移时从已存的 `turn/completed` 事件补上已完成的轮 |
| `crd_worker_sessions` | `rewind`：最近一次退回，`{ id, inputId, entry, takenOver, state, reason, refused }`，`state` 是 `running`、`done` 或 `failed`，留到下一次退回。<br>`rewind_note_due`：下一条输入要不要附 W8 的话。成功退回时置上，附了就清 |
| Thread | 两种新的 `system.event`。<br>`worker_rewound`：Router 可见的编号和仅用户可见的编号分两个字段存，文案只用前者。<br>`worker_rewind_failed`：只在退回期间拒绝过 Router 的操作时才写 |

列都是新增的，有默认值或可空。升级前的消息也能退，前提是设备上的原生对话记录还在。例外是升级前没正常结束的 Codex 轮次，没有可补的 ID，退不了（本机 90 轮里有 4 轮）。

### 接口变动

**设备协议**，`PROTOCOL_VERSION` 加一（现在是 32）：

- 新命令 `sessions.rewind`：`{ sessionId, commandId, inputId }`。
- 新的会话事件：
  - `rewound`：`{ commandId, inputId, turns: { from, to }, turnCount, inputs, withdrawn, stoppedTurn }`。
  - `rewind_failed`：`{ commandId, inputId, reason }`。只在什么都没改变时发。
- 每个请求恰好有一个结果。设备没法给出结果时，由 Server 的代理补一个 `rewind_failed`，见「逻辑变动」。

**HTTP**，`API_VERSION` 加一（现在是 120）：

| 接口 | 变动 |
|---|---|
| `POST /api/coordinators/:id/workers/:name/rewind` | 新增。正文 `{ inputId, takenOver }`。返回 `{ rev, id, text }`，`id` 是这次退回，`text` 是要放进输入框的文字 |
| `workerStates[]` | 新增 `rewind: { id, state: 'running' \| 'done' \| 'failed', reason? } \| null`。页面按 `id` 认自己发起的那次，完成就放文字，失败就提示 |
| Worker 会话的条目 | 都新增 `rewoundAt`，输入条目新增 `inputId`，新增条目种类 `rewound`。只放事实，不放「能不能退」：那要看 Worker 和 Coordinator 的状态，条目推送之后会过时。页面自己判断显不显示按钮，`POST` 时由 Server 核对 |
| 409 错误 | `coordinator_worker_rewinding`（正在退回）、`coordinator_rewind_unavailable`（这条不能退）。接管状态不一致沿用 `coordinator_takeover_changed`，设备离线沿用现有的错误 |

子设备在协议版本不一致时自动升级，和以前一样。

**给 Router 的记录**（`worker_rewound`）：

> The user rewound notes to before E:120. It no longer remembers that message or these replies: E:124, E:131. Its current turn was stopped. Not delivered: E:140. Files, commits, Tasks and Artifacts from those turns remain. Not carried out: E:152 (refused during the rewind).

目标是私下消息时，只列 Router 可见的：

> The user rewound notes. It no longer remembers: E:126. Files, commits, Tasks and Artifacts from those turns remain.

没接管，但退掉的全是接管期间的私下对话：

> The user rewound notes past part of their direct conversation. Nothing you sent to it and none of its replies to you was removed. Files, commits, Tasks and Artifacts from those turns remain.

**退回失败**（`worker_rewind_failed`，`act`）：

> The user tried to rewind notes, but its conversation did not change. Not carried out: E:152 (refused meanwhile). Decide now whether to do it again.

**退回期间拒绝 Router 的 `message_worker`、`interrupt_worker`、`archive_worker`**（新的拒绝原因 `worker_rewinding`）：

> The user is rewinding this Worker, so nothing was sent or changed. Wait for the record of the result, then decide what to do.

**Router 系统提示词**，接在「The user can also speak to a Worker」一段之后：

> The user can rewind a Worker to before a message. The Worker then forgets that message and everything after it, while files, commits, Tasks and Artifacts remain. The user is probably rewriting that message in the Worker’s session, so do not message this Worker until the user has spoken to it or asks you to. Decide what the rewind changes in the plan. If the reason is unclear, ask the user briefly.

**给 Worker 的话**（W8）。只读的 Worker 只留第一句的前半句和 Task 一句：

> Earlier turns were removed from this conversation, but the file changes and commits made in them remain. Check the current state before you continue. Assigned open Tasks: T3, T4. Use read if needed.

换会话的简报里，只要这个 Worker 退回过，就带上前两句。

### 风险与待定

| 风险 | 处理 |
|---|---|
| Claude 分叉时由 Vibench 指定新会话 ID、带 MCP 服务和系统提示词追加，这种组合还没测 | Task A 先验证 |
| 对分叉出来的会话再分叉，Claude 只测过 SDK 的做法，CLI 的做法没测 | Task A 先验证 |
| 旧版 Codex 可能忽略 `beforeTurnId`，分出一份完整的会话 | 分叉后列出它的轮次，目标轮还在就按启动失败处理，不送输入 |
| Claude 会清理旧的对话记录 | 退回时先核对目标还在不在，不在就报失败，不改任何东西 |
| 分叉的启动失败，而用户看到的是已经退回 | 保留 `fork_at`，下次再从原来的原生会话分叉。会话不能再用时走现有的换会话，简报不列退掉的消息和回复 |
| 私下对话经退回记录漏给 Router | 扩充 `direct-leak` 的场景和接管的 property test |
| 用户还在改字，Router 已经运行并来问原因或给 Worker 发话 | 用户已接受它运行（Q39）。提示词要求它先别给这个 Worker 发话，程序不拦，实机走查专门看这一条。它用 Question 来问时，Worker 会显示成在等用户，接受 |
| 退回那一刻 Router 已经在处理那几轮的回复 | 接受。它在退回期间给这个 Worker 发话会被拒绝，退回记录在下一批送到 |
| 退回途中设备长时间离线 | 一直等到上线，不设超时：设备可能已经退完，只是结果没传回来，这时报失败，两边就对不上了。设备离线时消息本来也送不到。真要放弃，可以结束 Coordinator |

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

**实测**（2026-12-16，Claude Code 2.1.347 用 Sonnet，Codex 0.178.0，脚本和日志在 `tmp/2026-12-16-rewind/`）：

| 试了什么 | Claude | Codex |
|---|---|---|
| 从某条消息之前分叉 | `resume` + `resumeSessionAt`（目标的 `parentUuid`）+ `forkSession`，只记得之前的内容 | `thread/fork` + `beforeTurnId`，同样 |
| 原会话 | 不变 | 不变 |
| 退过一次上下文压缩 | 可以 | 可以 |
| 分叉后消息的标识 | CLI 保留 UUID，SDK 的 `forkSession()` 会换掉 | 轮次 ID 不变 |
| 分叉后没说话就杀掉进程 | 没测。W2 不依赖它 | 能恢复 |
| 对分叉再分叉 | 只测了 SDK 的做法，可以 | 可以 |
| 退到第一条消息之前 | 没有父消息，要开新会话 | 压缩过的线程从第一轮之前分叉，仍说出了压缩前的内容，所以也开新会话 |

**代码**：

- 输入 ID 就是 `as_items.input_uuid`。Claude 把它记成那条消息的 UUID，`apps/dispatcher/src/agents/claude/transcript.ts` 能算出对话记录的路径。Codex 的轮次 ID 只在设备的 `as_events` 里，`codexTurnReader.inputIds()` 的 `inHistory` 永远是空的。
- `packages/sessions/src/control.ts` 的 `stop` 取消自动恢复、让排着的输入失败；之后来的输入把会话带回来（`recovery.ts` 的 `claim`）。`kept` 在没有 `agentSessionId` 时按全新会话启动。
- `packages/coordinator/src/workers/sessions.ts` 的 `sendToWorker` 是给 Worker 送输入的唯一入口。`turnsOnTheirWay` 比较会话的 `turnCount` 和记下的 `turnsSeen`。
- `composer/first-input.ts`、`packages/prompts/src/coordinator/worker.ts` 拼第一条输入和 Task。Thread 记录里存着 Router 的原话（`args.message`）和用户的原文。
- `sendToWorker` 已有一种暂时拒绝 `worker_settling`，拒绝过的调用记在 `settling_refused`，由下一条 `act` 或 `reply` 记录带给 Router。
- `src/remote/proxy.ts` 的 `refuse`、`markLost` 和 `stop` 取消命令时，只为 `open`、`send` 写事件。照搬 `compact` 的话，退回被拒或作废时 Coordinator 永远等不到结果。
- `session.started` 会覆盖 `agentSessionId`。Claude 的分叉在第一条输入进入历史之前没有落盘，这时的新 ID 指向一个不存在的文件。
- 身份和工作规则由 `workerAppend` 经 `systemAppend` 每次启动注入。`ThreadCache` 不重取已核对过的条目。
- `composer/brief.ts` 的 `workerBrief` 列出送给 Worker 的消息和它的回复。

### 逻辑变动

**`packages/protocol`**：先写 `sessions.rewind` 的示例消息和测试，再写定义，最后 `pnpm gen:schema`。单独提交。

**`packages/sessions`**

- 新文件 `rewind.ts`，按步骤走，每步落库，设备重启后接着走：
  1. 核对目标：已送达、是它那一轮的第一条输入、没被退掉、会话可用、没有另一次退回。写下 `rewind_request`。
  2. 取分叉位置，进程照常跑。读的是 `fork_at.from`，没有 `fork_at` 才读 `agentSessionId`。Claude 经 runner 的新方法读对话记录，取目标的 `parentUuid`。Codex 查 `as_native_turns`。目标就是上次退回后的第一条输入时，位置沿用现有的 `fork_at`。前面没有仍在对话里的轮时，改成开新会话。取不到就清掉请求，写 `rewind_failed`，结束。
  3. 清掉额度等待、恢复标记和包自己要送的话，停掉进程，等它确认没了。
  4. 一个事务里：收口、标记、插入 `rewound` 条目，`turnCount` 补上没结束的那一轮，写 `fork_at` 或清空 `agentSessionId` 和 `fork_at`，清掉 context 占用和 `rewind_request`，写 `rewound`。
- **收口**：排着的输入全部标成没送到，没有轮次的输入标 `turn_unknown`，运行中的工具调用走 `finishToolCalls`，等回答的请求撤回。这样 `inputsUnhandled`、`inputsIn`、`unattributed` 等几十处查询不用逐个加条件，只有按内容读的几处（归属、`kept`、最后一句回复）略过退掉的条目。
- 退掉的条目：目标轮和之后各轮的全部条目、撤回的输入，以及目标之后没有轮次的条目。
- 有 `rewind_request` 时，新输入照 `compact` 的先例直接拒绝，也不启动进程。会话被停掉时，还没到第 4 步的请求作废，写 `rewind_failed`。
- `lane.ts` 的启动带上 `fork_at`。**用掉的时机按 Agent 分**：Codex 的 `thread/fork` 当场落盘，收到 `session.started` 就清。Claude 等第一条输入有了 `inHistoryAt` 或那一轮结束才清，在这之前进程没了，就从 `fork_at.from` 重新分叉，不用覆盖后的 `agentSessionId`。
- `ingest.ts`：主线程的 `turn/started` 到了，就把原生轮次 ID 记进 `as_native_turns`，键是会话加 `turnCount + 1`，已有就不覆盖。
- `runner-commands.ts`：`session.start` 的 `resume` 加可选的 `forkAt`。
- `src/device/sync.ts`、`src/remote/proxy.ts` 接上新命令。代理在四处补 `rewind_failed`，已有结果的不补：设备拒绝了命令；命令还没发出就被停止取消（加进 `CANCELLED_BY_STOP`）；设备丢了整条会话（`markLost`，写在 `recovery_failed` 前面）；设备收过命令，但重新同步后既没有请求也没有结果。
- 退回不算会话的「最后一句话」：它不会把停掉的会话带回来。
- 两边的迁移照本包和 `apps/server` 的 `AGENTS.md` 做。

**`apps/dispatcher`**

- Claude：有 `forkAt` 时传 `resumeSessionAt`、`forkSession: true` 和新的 `sessionId`，后面按新 ID 核对。新增读对话记录取父消息的方法，只读文件，不起进程。
- Codex：有 `forkAt` 时用 `thread/fork` 代替 `thread/resume`，参数和启动一致，重新传 `developerInstructions`，再用 `thread/turns/list` 核对目标轮不在了。

**`packages/coordinator`、`packages/prompts`**

- `commands.ts` 新增 `rewindWorker(id, name, inputId, takenOver)`：核对状态和设备在线，从 `input_session`、`input_id` 找到 Thread 记录，存请求，调会话包，返回原话。
- **退回期间的拒绝**都看 `rewind.state`：`sendToWorker` 和 `acceptDeferredInput` 各加一处，覆盖所有送输入的路，`flushDirect` 因此自己停下、下次再试。Router 的三个工具返回 `worker_rewinding`，调用的编号记进 `rewind.refused`。不记进 `settling_refused`：刚结束的一轮的记录可能先到，会提前把它带走，让 Router 立刻重发。用户的 `say`、`takeOver`、`handBack`、打断返回 `coordinator_worker_rewinding`。
- `events.ts` 处理 `rewound`：`turnsSeen` 取事件的 `turnCount`，按 W7 写记录，置上 `rewind_note_due`，把等附件的消息标成 `dropped`（原因 `worker_rewound`）。退回时被停掉的那一轮不另记回合。
- `rewind_failed`：只更新 `rewind`，不碰 `rewind_note_due`。`rewind.refused` 不为空时写 `worker_rewind_failed`。
- 写记录时就按 `hiddenFromRouter` 把编号分成两份，目标消息也一样。`entries.ts` 的 `hiddenFromRouter` 和 `visibleToRouter` 加上 `expects` 为空的 `worker_rewound`。
- 新增「这条记录被退掉了吗」的判断，从 `worker_rewound` 的内容算，不改已写的记录。`reads.ts` 的 `workerMessage`（Worker 列表的 `lastMessage`）和 `composer/brief.ts` 都用它略过退掉的。
- `sendToWorker`：`rewind_note_due` 时附上 W8 的话，送出后清掉。这一次正好换会话时不附，简报里有。
- `clocks/idle.ts`：空闲从退回完成时算起，退回期间不提醒。
- 文字都放在 `packages/prompts`，逐字快照照规矩录。

**`apps/server`、`packages/http`**：新接口和条目的新字段。`coordinator-push.ts` 不逐条推送刚被标记的条目（可能有几百条），只推新插入的 `rewound` 条目，Web 收到后重取这条会话。`packages/http` 单独提交。

**`apps/web`**

- `WorkersColumn.tsx`、`SentMessage.tsx`：悬停按钮、确认、进行中和失败。能不能退从 `delivery`、`origin`、`rewoundAt`、是不是那一轮的第一条，以及 Worker 和 Coordinator 的状态算。
- `lib/coordinator-work.ts`：`rewound` 条目和它前面退掉的内容合成一个折叠行，相邻的合并，轮数相加。展开时没加载到的照常往前翻页。
- `lib/coordinator-draft.ts`：等待放回的文字按退回的 `id` 存在草稿库里，不放在组件里，切换 Worker 不会丢。完成时放在草稿前面，失败时丢掉。
- `WorkerComposer.tsx`：退回中不能发送。
- `lib/coordinator-thread.ts`、`ThreadColumn.tsx`：`worker_rewound` 一行，`expects` 为空的不显示。`worker_rewind_failed` 也显示一行。

### 实施步骤

三个 Task 依次做：**A → B → C**。每个用单独的 worktree，从前一个合入后的 master 建。版本号在开工时核对，取当时的下一个。发布 live 会结束运行中的会话，另外征得同意。

T11、T16 已经合入 master，不用再等。

| Task | 开工条件 | 为什么 |
|---|---|---|
| A 设备端 | 用户确认开工 | |
| B Coordinator 和 Server | A 合入 master | 用 A 的命令和事件 |
| C Web | B 合入 master | 用 B 的接口 |

- [ ] **A. 会话包、协议和 Dispatcher**
  - 范围：新命令 `sessions.rewind`、两个新事件、退回的全过程、两种 Agent 的分叉启动、代理补的失败结果、两边的新列、新表和迁移。没有界面，Coordinator 还不会用它。
  - 先做：用真实的 Claude（Sonnet）和 Codex 验证「风险与待定」前两条。不通过就停下报告，不自行换做法。
  - 归它的路径：`packages/protocol/`（单独提交）、`packages/sessions/`、`apps/dispatcher/`；`apps/server/` 里只有副本表的迁移、`src/db/`、`src/cli/sessions-real.ts`，以及因为多了事件种类而必须改的几处和测试。
  - 文档：`dispatcher-protocol.md`、`dispatcher-internals.md`、`claude-code-behavior.md`，这三个目录的 `AGENTS.md`。
  - 完成：两种 Agent 在设备上能退、能重启、能再发话，下面「会话包」「副本和代理」「Dispatcher」几行的测试通过。
- [ ] **B. Coordinator、Server 和提示词**
  - 范围：新接口、三种状态下 Router 收到的记录、退回期间的拒绝和失败后的告知、下一条输入附的话、简报、Worker 列表的 `lastMessage`。Web 只做能编译的最小适配。
  - 归它的路径：`packages/coordinator/`、`packages/prompts/src/coordinator/` 及其测试、`packages/http/`（单独提交）、`packages/connection/` 的版本和历史、`apps/server/` 的 `crd_worker_sessions` 迁移、`src/http/`、`src/domain/coordinators.ts`、`coordinator-views.ts`、`coordinator-push.ts`、`apps/e2e/src/coordinator-bench.ts`、`coordinator-smoke/`。`apps/web/` 里只有 `src/lib/api/client.ts`、`src/storybook/fake-server/coordinators.ts`、`src/storybook/coordinator/` 和接口记录用的路由词表。
  - 文档：`glossary.md`（Rewind）、`server-api.md`、`agent-messages.md`、`verification-steps.md`（新增 Rewind 的走查）、`kb/docs/coordinator/` 的 `prd.md` 和 `foundation/` 00、07、08、11、12、`packages/coordinator/AGENTS.md`。
  - 完成：「Coordinator」「Coordinator 隐私」两行的测试通过，经接口走过验收标准里和 Router、Worker 有关的几条（2、4–12）。
- [ ] **C. Web**
  - 范围：PRD 里看得到的全部，包括 Worker 会话的折叠、Thread 的退回记录，以及这两样在手机上的显示。
  - 归它的路径：`apps/web/src/features/coordinator/` 的 `WorkersColumn.tsx`、`WorkerComposer.tsx`、`SentMessage.tsx`、`ThreadColumn.tsx`、`MobileWork.tsx`、`coordinator.css`、`mobile.css`；`src/lib/` 的 `coordinator-work.ts`、`coordinator-draft.ts`、`coordinator-talk.ts`、`coordinator-thread.ts`、`coordinator-error.ts`、`coordinator-view.ts`、`coordinator-sync.ts`；`src/pages/CoordinatorPage.tsx` 和 Coordinator 的几份故事；对应的测试。
  - 文档：`kb/docs/coordinator/ui/` 的 `02-work.md`、`03-workers.md`，`kb/docs/web/data.md`，`storybook.md`。
  - 完成：验收标准 1–13 在隔离环境里用桌面宽度逐条走过，另在手机宽度看折叠和没有入口。

### 测试与验证

先写测试并见过失败。

| 范围 | 测试 |
|---|---|
| 会话包 | 空闲、工作中、启动中、等额度、设备重启在每一步之间；撤回排着的输入；取不到位置时正在做的一轮照常；退到第一条；轮次编号不重用；收口后没有还算在等的输入或工具调用 |
| 会话包，两次退回 | 第一次成功、没发话，第二次失败：`fork_at` 不变；Claude 分叉落盘前进程没了，再启动或再退都从原来的原生会话算；Codex 启动后 `fork_at` 清空 |
| 会话包 property test，固定种子 | 任意顺序的说话、回合结束、退回和重启：没被退掉的输入，恰好是原生会话里有的那些；每次退回恰好报一次结果 |
| 副本和代理 | `replica-triggers`、`device-store`、`proxy-parity`、两个 `proxy-faults-*`、`proxy-commands`；代理补结果的四处各一条，加上「已有结果就不补」 |
| Dispatcher | 两种 Agent 的分叉参数；Codex 忽略参数时拒绝；对话记录缺目标；`as_native_turns` 的补录和压缩轮 |
| Coordinator | PRD 三种状态各给 Router 什么；W8 的话只附一次，第二次退回失败也不丢；等附件的消息在成功和失败后的去向；简报和 `lastMessage` 不含退掉的内容 |
| Coordinator，退回期间 | 每个送输入的入口、接管、交回、打断、归档都被拒绝；成功和失败后 Router 都收到没做成的编号；刚结束的一轮的记录先到时不会带走它们；结束 Coordinator 照常 |
| Coordinator 隐私 | 扩充 `direct-leak`、`hidden.ts` 和接管的 property test，加入退回。专门一条：接管时说话、交回、再退到那句话之前，Router 读到的任何文字里都没有它的编号 |
| Web | 折叠合并、轮数（退掉的内容超过一页）、草稿合并、哪些消息有按钮的纯函数测试；核心页面的故事 |
| 实机 | `pnpm stack` 里走验收标准：A 走设备端，B 经接口走，C 在页面上全走。Claude 用 Sonnet，另走 Codex。第 4 条看 Router 问不问原因、会不会在用户发话之前先给 Worker 发话 |

每个 Task 收尾都跑 `pnpm test --changed` 和 `pnpm typecheck`。
