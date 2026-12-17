---
created: 2026-10-13
tags:
  - prd
  - workbench
  - desktop
  - needs-attention
  - timeline
  - issue-lifecycle
---

# 为桌面大屏做 Workbench：集中处理需要关注的 Issue，把 Issue 的经过和会话细节分开

## PRD

### 背景

用户在 Mac mini 前做大量正经工作时，会同时推进多个项目的多个 Issue。现有界面以手机屏幕为基准设计，在大屏上信息很分散：

- 要知道哪些 Issue 在等自己，只能一个个打开看。
- Issue 页把会话记录和问答卡片混在一条时间线里。想了解一个 Issue 是怎么走到现在的，得在模型执行的细节里翻找。

系统本身也不知道一个 Issue 什么时候在等人。Issue 状态现在只有草稿、运行中、出错三种：claude 做完一轮停下来，Issue 仍显示"运行中"；MVP PRD 定下的"待介入""待验收"从来没有启用。而且没有办法结束一个 Issue，既没有验收通过，也没有取消。

所以这次要做一个面向宽屏的 Workbench，同时补上"需要关注"这项业务属性，以及结束 Issue 的操作。

### 目标

- 一眼看到哪些 Issue 在等我、等了多久、在等什么，并在同一个界面里处理完。
- 打开一个 Issue，能宏观地看到它一步步怎么走到现在，不用读模型执行的细节；需要细节时，再看对应的会话。

### 功能与交互

#### 1. 范围与入口

- Workbench 是新的桌面界面，面向宽屏，有自己的地址。现有的手机界面（包括 Issue 页、看板）保持不变，只在顶栏加一个进入 Workbench 的入口，宽屏时显示。
- 在 Workbench 里能完成处理 Issue 的全部操作：回答提问、审阅和执行 plan、发消息、打断、重试、恢复、验收通过、取消、重新打开、搁置、启动草稿。
- 创建 Issue、编辑草稿、项目看板、设置仍用现有页面，Workbench 里放链接跳过去。
- 用手机尺寸打开 Workbench 时，提示这是桌面界面，并给出去手机界面的链接。
- Timeline 和 Session 栏是 Workbench 专用的新组件，现有 Issue 页的组件不改。以后可能把它们用到 Issue 页，不在这次范围内。
- 下面所有规则对 Claude Code 和 Codex 一样。

#### 2. 需要关注

**是什么**：Issue 的一项属性，表示现在轮到人了。它由三部分组成：是否需要关注、原因、从什么时候开始。它和 Issue 状态相互独立：状态描述生命周期（草稿、运行中、出错、已完成、已取消），需要关注描述现在是不是在等人。一个运行中的 Issue 可以需要关注（claude 停下来等你回复），也可以不需要（claude 在工作）。MVP PRD 的"待介入"状态由它取代，不再作为状态出现。

**什么时候需要关注**：Agent 停下来等人。"停下来"指回合结束、没有后台任务在运行，也不在排队等依赖或等工作区。

| 原因 | 什么时候 |
|---|---|
| 提问 | Agent 提出了待回答的问题 |
| plan 审阅 | Agent 提交了一版 plan，等你审阅 |
| 出错 | 启动失败、回合以错误结束、会话异常结束，包括 Dispatcher 重启后自动恢复失败 |
| 回合结束 | Agent 停下来了，又不属于上面几种。可能是做完了在汇报，也可能是在文字里问了你问题；系统现在不区分，以后有了 Side Agent 再细分，规则不变 |
| 你打断了 | 你打断了正在进行的回合，Agent 在等你下一步的指示 |
| 中断，需要恢复 | 会话随 Dispatcher 重启中断了，系统没有自动恢复它（同一会话 5 分钟内已经自动恢复过一次），要你点恢复 |
| 重新打开 | 你重新打开了已结束的 Issue，等你发消息或恢复 |

- 前四种同时成立时，按表中顺序取第一个。
- 开始时间是 Agent 停下来的那一刻：提问、提交 plan、出错、回合结束、打断、中断、重新打开发生的时间。
- 以下情况不需要关注：Agent 在工作或有后台任务在跑；在排队等依赖或等工作区（调度上线后）；草稿；已完成、已取消；已搁置。

**什么时候清除**：你推动了它，或者结束了它，或者 Agent 自己又开始工作了。

| 原因 | 你的哪些操作会清除 |
|---|---|
| 提问 | 回答送达 |
| plan 审阅 | 批注发给 Agent；执行这一版 |
| 出错 | 重试、恢复、发消息 |
| 回合结束 | 发消息 |
| 你打断了 | 发消息、恢复 |
| 中断，需要恢复 | 恢复（包括带着一条消息恢复） |
| 重新打开 | 发消息、恢复 |

- 不管什么原因，验收通过、取消、搁置都会清除。Agent 自己重新开始工作（例如后台任务完成后它自己接着做）也会清除。
- 操作没有成功（回答没有送达、重试没能启动起来）时不清除。
- 清除之后 Agent 再次停下来等人，就重新变成需要关注，原因和开始时间按这一次算。

**搁置**：看过了但暂时不想处理（比如要先自己手动测一下再验收）时，可以搁置需要关注的 Issue，什么原因都可以。

- 搁置会清除需要关注，Issue 带上"已搁置 · 原因"标签，比如"已搁置 · 提问"。
- 搁置不改变 Issue 的状态和类别。Agent 卡着的提问、plan 原样保留，之后照常可以回答、审阅。
- 不能手动取消搁置。之后你推动它（回答、发消息……），或者 Agent 再次停下来等人，标签就消失，回到正常规则。

**上线时**：不回溯。上线那一刻已经卡着的 Issue 不算需要关注，出现在"进行中"；之后有新的变化，才按规则判断。

#### 3. 结束与重新打开 Issue

- **验收通过**：任何已启动、未结束的 Issue 都可以验收通过，变为已完成，类别移到 Done。
- **取消**：同上，变为已取消。
- 这两个操作都会结束这个 Issue 的会话进程，会话记录照常可以读。Agent 正在工作时先弹确认（"会先打断，再结束会话"），确认后才执行；Agent 空闲时直接执行。两者都会清除需要关注。
- 调度（工作区写锁、依赖）上线后，按 MVP PRD 的规则，验收通过和取消会释放写锁，并推进依赖它的 Issue。
- **重新打开**：已完成、已取消的 Issue 有单独的"重新打开"按钮。点了之后状态回到运行中，类别回到 In Progress。会话不会自动恢复；Issue 变成需要关注，原因是"重新打开"，等你发消息或点恢复（接着原来的上下文）。
- "待验收"状态这次不启用。已启动的 Issue 在验收通过或取消之前，状态是运行中或出错；"做完了等你看"由需要关注来表达。以后 Agent 能提交交付物了，再由提交交付物进入待验收。在那之前，看板的 In Review 列保持为空。

#### 4. 布局

- 左边是侧栏，右边是详情区。详情区再分两栏：Issue 栏（头部、待你处理区、元信息、Timeline），以及最右侧的 Session 栏。
- 栏与栏之间可以拖动调宽，侧栏和 Session 栏可以折叠，宽度和折叠状态会记住。
- 窗口变窄时，先把侧栏收成窄条；再窄，就把 Session 栏变成从右侧抽出的抽屉。
- 没有选中 Issue 时，详情区提示从左侧选一个 Issue。

#### 5. 侧栏

顶部有四个 Tab，每个 Issue 只属于其中一个，Tab 上显示数量。Issue 按项目分组，没有 Issue 的项目不显示。

| Tab | 包含 | 排序 |
|---|---|---|
| 待关注 | 需要关注的 Issue | 组内按等待时长从长到短。项目之间按组内等得最久的那个排，等得越久越靠上 |
| 进行中 | 已启动、未结束、不需要关注的：运行中、等待中、已搁置 | 组内最早启动的在上。项目按项目列表的顺序 |
| 未开始 | 草稿 | 组内 To Do 在前、Backlog 在后，各自最新创建的在上。项目按项目列表的顺序 |
| 已结束 | 最近 14 天内结束的已完成、已取消 | 组内最近结束的在上。项目按项目列表的顺序 |

卡片用同一种样式，按 Tab 显示不同的内容：

| Tab | 卡片内容 |
|---|---|
| 待关注 | 标题、原因、等待时长、具体内容（见下表）、阶段 |
| 进行中 | 标题、状态、搁置标签、阶段、已运行时长（从第一次启动算起）、一句当前动态（最近一次工具调用，或 claude 文字的开头） |
| 未开始 | 标题、类别、创建时间、是否 plan mode、依赖 |
| 已结束 | 标题、已完成或已取消、结束时间、经历过哪些阶段 |

待关注卡片的具体内容：

| 原因 | 具体内容 |
|---|---|
| 提问 | 第一个问题，一共几题 |
| plan 审阅 | plan 标题和版本号 |
| 出错 | 原始错误的第一行 |
| 回合结束、你打断了 | claude 最后一段话的开头 |
| 中断，需要恢复 | 中断的原因 |
| 重新打开 | 重新打开的时间 |

- 阶段分规划和执行：以 plan mode 启动、还没执行 plan 时是规划；执行 plan 以后，或者没有勾选 plan mode 的 Issue，是执行。
- 等待时长、已运行时长随时间走动。
- 列表实时更新：Issue 变成需要关注、被处理、启动、结束时，卡片在 Tab 之间移动，数量跟着变。
- 点击卡片，右侧打开这个 Issue 的详情，卡片显示为选中。
- 选中的 Issue 要离开当前 Tab 时（处理完关注、验收通过、变成需要关注……），卡片先留在原位、变淡，并标出它的新情况，比如"已处理""已完成"，右侧详情不动。切到别的 Issue 以后，它才从这个 Tab 移走。暂留期间如果它又回到这个 Tab（比如又需要关注了），就恢复正常显示。
- Tab 为空时显示一句说明，比如待关注为空时显示"没有在等你的 Issue"。

#### 6. Issue 栏

从上到下依次是：头部、待你处理区、元信息、Timeline。

**头部**：标题、项目、状态、类别，以及需要关注标签（原因 · 等待时长）或搁置标签。常驻操作按 Issue 的情况显示：

| Issue 情况 | 常驻操作 |
|---|---|
| 草稿 | 启动、编辑（跳到现有表单） |
| 已启动、未结束 | 验收通过、取消；需要关注时多一个搁置 |
| 已完成、已取消 | 重新打开 |

启动草稿和现有的启动按钮效果相同：发送的内容一样，设备离线、预检失败等提示也和现在一样。

**待你处理区**：只在需要关注时出现，只放当前要做的那件事。处理完就收起，结果出现在 Session 栏和 Timeline 里。

| 原因 | 显示 | 操作 |
|---|---|---|
| 提问 | 全部问题和选项，功能与现在的提问卡片相同：每题可以选选项或自己输入，可以写补充说明、整体想法，可以只答一部分 | 提交 |
| plan 审阅 | 版本号、plan 标题、开头几行 | 审阅（打开审阅页）、执行（和现在一样，先选执行用的 Agent、Model、Effort） |
| 出错 | 原始错误文本 | 重试、恢复（可用时）、回复 |
| 回合结束 | claude 最后一段话的全文，太长时折叠 | 回复、验收通过 |
| 你打断了 | "你在 xx 时打断了会话" | 回复 |
| 中断，需要恢复 | 中断的原因，比如"5 分钟内已经自动恢复过一次" | 恢复 |
| 重新打开 | "你在 xx 时重新打开了它" | 回复、恢复 |

"回复"会把光标移到 Session 栏底部的输入框。搁置在头部，任何原因下都能用。

**元信息**：

- description，默认显示前几行，可以展开；
- 验收标准；
- Agent · Model · Effort：显示 Issue 的默认值，当前会话实际用的不一样时两个都显示；
- 工作区、plan mode；
- 依赖和被依赖；
- plan 入口：最新的版本号和状态，点击打开审阅页；
- 创建时间。

整块可以折叠，折叠状态会记住。

#### 7. Session 栏

- 默认显示 Issue 最新的那条会话，并跟随到末尾。草稿没有会话，显示"还没有启动"。
- 顶部列出这个 Issue 的全部会话（规划、执行……），可以切换。
- 显示对话和折叠起来的工具调用，内容与现在的会话视图相同。
- 发消息的输入框和打断按钮只在 Session 栏底部。会话进程不在时（已结束、已中断），发出的消息会带着恢复会话。
- Agent 的提问和 plan 请求在会话里显示为只读的紧凑标记，比如"claude 提了 3 个问题 · 已回答""Plan V2 · 已发回批注"，可以展开看问题和你的回答。等待中的显示"等你处理"，并指向左边的待你处理区。
- 看旧会话（比如已被执行会话取代的规划会话）时只读，输入框不可用，顶部有"回到当前会话"。

#### 8. Plan 审阅

- 可以从待你处理区、元信息里的 plan 入口、Timeline 上的 plan 版本事件打开。
- 审阅页占满详情区，Issue 栏和 Session 栏暂时让开，侧栏保留。
- 功能与现在宽屏下的审阅页相同：渲染 plan、选中文字写批注、批注栏、整体意见、切换版本（旧版只读）、发送给 Agent、执行。
- 发送、执行或点返回之后，回到 Issue 栏和 Session 栏。

#### 9. Timeline

**是什么**：Issue 的活动流，类似 Trello、Jira 的活动记录，回答"这个 Issue 是怎么一步步走到现在的"。收录的原则是三类：人做的每一个决定，Agent 需要人的每一个时刻，Agent 每个回合最后说的话。工具调用和中间过程留在 Session 栏里。

| 事件 | 什么时候记 | 显示 |
|---|---|---|
| 创建 | 创建 Issue | 标题；可以展开看创建时的 description 和验收标准 |
| 修改 | 每次保存草稿 | 改了哪些字段。短字段写"旧 → 新"，比如"Agent：Claude Code → Codex"；description 和验收标准写"修改了描述"，可以展开看前后对比 |
| 会话开始 | 启动、重试、恢复（包括自动恢复） | 规划还是执行，Agent · Model；会话链接。自动恢复时注明 Server 代发了 `Continue.` |
| 提问 | Agent 提问 | 每题一行"问题 → 你的回答"，等待中写"等你回答"；展开看全部选项、补充说明和整体想法 |
| plan 版本 | Agent 每提交一版 plan | 版本号、标题、这一版的结果（等待审阅、已发回 n 条批注、已执行、已作废），以及整体意见的开头；点击打开这一版的审阅页 |
| 执行 plan | 你点执行 | 执行的是哪一版，Agent · Model · Effort；执行会话的链接。执行会话不再另记一条"会话开始" |
| Agent 回复 | 每个正常结束的回合 | 这个回合最后一段文字的开头，可以展开看全文；点击定位到会话里 |
| 你发的消息 | 你追加消息 | 消息的开头；点击定位到会话里 |
| 打断 | 你打断回合 | 点击定位到会话里 |
| 出错 | 同"需要关注"里的出错 | 原始错误的第一行 |
| 中断 | 会话随 Dispatcher 重启中断 | 中断的原因 |
| 验收通过、取消、重新打开 | 你的操作 | 时间 |
| 搁置 | 你搁置 | 搁置时的原因 |
| 交付物提交 | 预留，交付物功能做了以后再记 | — |

- **引起关注的事件**：提问、plan 版本、出错、Agent 回复、打断、中断、重新打开，如果让 Issue 变成了需要关注，就在这条事件上标出"等你"；处理之后改成"等了 25 分钟"，被搁置的改成"已搁置"。不另外记一条"需要关注"事件。
- 被打断的回合、以错误结束的回合不记 Agent 回复，由打断、出错事件代替。后台任务还在跑时回合结束，照常记 Agent 回复，只是不引起关注。没有文字的回合不记。
- **不记的内容**：类别移动、工具调用、Agent 的中间文字。Server 代发的消息（`Continue.`、Dispatcher 重启后由回答拼成的消息）不单独成条，作为相关事件的附注。
- **联动**：点带会话链接的事件，Session 栏切到那条会话；点提问、plan 版本、Agent 回复、你发的消息、打断，Session 栏切到它所在的会话，滚动到它发生的位置并短暂高亮。
- **显示**：新的在上。从第一期上线开始记录，之前的经过不补。更早创建的 Issue 在 Timeline 末尾注明"更早的经过没有记录，可以在会话里查看"。

#### 10. 提醒

- 待关注 Tab 上显示数量。
- 浏览器标签页的标题带上待关注数量，比如"(3) Vibench"。
- 系统通知：Workbench 页面不在前台时，每有一个 Issue 变成需要关注就弹一次，包括你自己的操作引起的（打断、重新打开）。内容是"项目 / Issue"加原因，点击打开这个 Issue。第一次需要时请求通知权限；被拒绝不影响其他功能。

#### 11. 分期

| 期 | 内容 | 做完能做什么 |
|---|---|---|
| 第一期 | 需要关注（置位、清除、搁置）；验收通过、取消、重新打开；**开始记录 Timeline 的全部事件**；Workbench 的布局和入口；侧栏四个 Tab；详情页的头部、待你处理区、元信息、Session 栏；就地审阅 plan | 在 Workbench 里分诊和处理全部 Issue |
| 第二期 | 显示 Timeline，以及 Timeline 与 Session 栏的联动；标签页标题数量和系统通知 | 宏观地看一个 Issue 的经过；不盯着页面也能知道有 Issue 在等你 |

Timeline 不补历史，所以第一期就开始记录事件；第二期上线时，第一期以来的事件都能看到。

#### 12. 对 MVP PRD 的修改

- 5.1：状态"待介入"由"需要关注"取代；"待验收"暂不启用，以后由交付物提交触发。
- 5.7：验收通过不再依赖完成报告，任何已启动的 Issue 都可以验收通过；新增取消和重新打开。
- 5.4、5.10：以后做手机端收件箱和 ntfy 通知时，以"需要关注"为依据。这两项不在本次范围内。

### 不做的事

- 改动现有的手机界面和 Issue 页（只在顶栏加一个入口）。
- 在手机端显示需要关注，做手机端收件箱。
- ntfy 手机通知。
- 启动之后修改 Issue 的字段。
- Side Agent、完成报告，把"回合结束"细分成"完成"和"文字里的提问"。
- 交付物的提取和提交（Timeline 只预留事件）。
- 启用"待验收"状态。
- 给上线前的 Issue 补 Timeline，或回溯需要关注。
- 手动取消搁置、稍后提醒。
- Timeline 收录类别移动。
- 侧栏卡片上的快捷操作。
- 在 Workbench 里创建 Issue、编辑草稿、看板、设置（都跳到现有页面）。
- 提示音。

### 验收标准

第一期：

2026-10-14 按 F 独立 UI 验收（私有归档 2026-10-13-workbench-f.md） 与 F2 真实双 Agent 矩阵（私有归档 2026-10-13-workbench-f2.md） 签收。各项证据层次与未重复分支见矩阵；历史数据用真实副本只读演练，手机为浏览器视口。首次 Codex V2→Claude 重新规划，批准 V3 后实现；普通 Codex 回合打断不代表 shell 立即停止（KI-83）。

- [x] 规划会话里 claude 提问后，Issue 出现在待关注，卡片显示"提问"、第一题和题数、阶段"规划"、等待时长；回答送达后，它离开待关注。
- [x] 回答没有送达时，Issue 仍在待关注。
- [x] claude 提交 plan V1 后，Issue 需要关注（plan 审阅 · V1）；发回批注后清除；提交 V2 后再次需要关注，等待时长从 V2 提交时算起。
- [x] 回合结束但后台任务还在跑时，Issue 不在待关注；后台任务完成、claude 自己接着做完并停下后，Issue 出现在待关注（回合结束）。
- [x] 打断后 Issue 需要关注（你打断了）；发一条消息后清除。
- [x] 出错后 Issue 需要关注（出错），待你处理区显示原始错误；重试成功启动后清除。
- [x] 同一会话 5 分钟内第二次随 Dispatcher 重启中断时，Issue 需要关注（中断，需要恢复）；点恢复后清除。
- [x] 两个项目共有三个需要关注的 Issue 时，等得最久的那个所在的项目排在上面，组内按等待时长从长到短。
- [x] 处理完选中的 Issue 后，卡片留在原位、变淡并标"已处理"，右侧详情不动；切到别的 Issue 后，它出现在进行中。
- [x] 搁置后，Issue 离开待关注，在进行中带"已搁置 · 原因"标签，状态和类别不变；之后发一条消息，标签消失。
- [x] 对正在工作的 Issue 点验收通过，先弹确认；确认后会话被打断并结束，Issue 变为已完成、类别 Done，出现在已结束。
- [x] 在已结束里重新打开一个 Issue，它变为运行中，出现在待关注（重新打开）；发一条消息后恢复原会话、接着原来的上下文，关注清除。
- [x] 每个 Issue 最多出现在一个 Tab 里，Tab 上的数量与列表一致。
- [x] 待你处理区按原因显示上表中的内容和操作；回合结束时显示 claude 最后一段话的全文，点"回复"后光标进入 Session 栏的输入框。
- [x] 在待你处理区点"审阅"，审阅页占满详情区，侧栏还在；发送、执行或返回后回到两栏。
- [x] Session 栏里的提问、plan 请求是只读的紧凑标记，可以展开看问题和回答。
- [x] 执行 plan 后，Session 栏显示执行会话；切到规划会话时只读，有"回到当前会话"。
- [x] 上线时已经卡着的 Issue 不在待关注，在进行中。
- [x] Codex 会话按同样的规则变成需要关注、被清除。
- [x] 拖动调宽、折叠后刷新页面，宽度和折叠状态都还在；窗口变窄时侧栏先收起，再窄 Session 栏变成抽屉；用手机尺寸打开时，提示去手机界面。
- [x] 现有手机界面除了顶栏入口，没有其他变化。

第二期：

- [x] 修改草稿的标题和 Agent 并保存后，Timeline 出现一条修改事件，列出"标题：旧 → 新"和"Agent：旧 → 新"。
- [x] 提问事件每题一行"问题 → 你的回答"。
- [x] 一个正常结束的回合产生一条 Agent 回复事件，显示最后一段文字的开头；它引起的关注处理完后，这条事件显示"等了 X 分钟"。
- [x] 点击 Timeline 上的提问事件，Session 栏切到对应的会话，并滚动到那次提问。
- [x] Timeline 新的在上；第一期上线后发生的事件，第二期上线时都能看到。
- [x] 页面在后台时有 Issue 变成需要关注，会弹出系统通知，点击后打开这个 Issue；标签页标题显示待关注数量。

第二期依据 I 独立验收（私有归档 2026-10-13-workbench-i.md）签收：六项通过，系统通知实测本机 Chrome/macOS；第一期历史活动为真实归档的独立只读回放。逐 kind 独立故事由 H 在 13b34a5 补齐，27 个 Timeline 故事和 Web 类型检查通过。全部交付与未覆盖边界见总总结（私有归档 2026-10-13-workbench.md）。

### 决定记录

以下决定都已由用户确认（2026-10-13）。保留被否决的选择，是为了以后想调整时，知道当初考虑过什么。

| 问题 | 决定 | 被否决的选择 |
|---|---|---|
| Workbench 的定位 | 桌面主界面，在里面能把处理流程走完 | 只做分诊视图；一次重做全部桌面页面 |
| 需要关注怎么表达 | 是否需要关注 + 原因 + 开始时间，独立于状态，取代"待介入" | 只有是或否；由一条条未处理事项推出 |
| 什么时候需要关注 | Agent 停下来等人，一律算 | 只有提问、plan、出错和系统判断出的"完成"才算 |
| 打断、中断、等依赖算不算 | 打断算，中断后需要手动恢复算，等依赖不算 | 打断不算（是你自己做的） |
| 什么时候清除 | 你推动了它或结束了它，或 Agent 自己又开始工作 | 打开过就清除；只能手动清除 |
| 结束 Issue | 补上验收通过和取消 | 只补验收通过；不在这次范围内 |
| 结束时怎么处理会话 | 结束进程，Agent 工作时先确认、再打断 | Agent 工作时不允许；只改状态 |
| 重新打开 | 单独的按钮，之后算需要关注 | 发消息即重新打开；结束后不能再打开 |
| 待验收 | 暂不启用，等交付物功能 | 执行会话一停下就进待验收；手动标记 |
| 搁置 | 清除关注、打标签、不改状态和类别、不能取消搁置 | 稍后提醒；不能搁置；可以取消搁置 |
| 侧栏 | 四个互斥的 Tab，这次全做 | 一个列表、位置固定、需要关注的高亮；只做待关注；进行中也包含需要关注的 |
| 待关注排序 | 等待时长从长到短，项目按组内等得最久的排 | 按启动时间；项目按固定顺序；按需要关注的数量 |
| 处理完的卡片 | 暂留原位变淡，切走后才移走 | 立即消失；自动跳到下一个 |
| 卡片多显示什么 | 阶段 | 被依赖数；Agent、模型、工作区；类别和状态 |
| 在哪里处理关注 | Issue 栏顶部的待你处理区 | 在 Timeline 里处理；在 Session 栏里处理 |
| Plan 审阅在哪里打开 | 占满详情区，保留侧栏 | 替换 Session 栏；全屏；跳到现有页面 |
| 输入框 | 只在 Session 栏底部 | 放在待你处理区；两处都有 |
| 会话里的提问和 plan | 只读的紧凑标记 | 完整的只读卡片；不显示 |
| 会话联动 | 默认显示最新会话，点事件定位到位置 | 只有会话链接能切换；Session 栏默认收起 |
| Timeline 收录什么 | 加上你发的消息、需要关注、出错、中断、自动恢复和 Agent 回复；关注合并在引起它的事件上 | 收类别移动；回复和关注分开记 |
| Agent 回复记什么 | 回合最后一段文字，显示开头，可以展开 | 默认显示全文；回合里的全部文字 |
| 提问怎么显示 | 每题一行"问题 → 你的回答" | 只显示概要；完整显示 |
| 修改记到多细 | 每次保存一条，列出字段；不放开启动后的修改 | 只记"修改了"；每个字段一条；放开启动后的修改 |
| 历史数据 | 只从上线开始记录 | 从现有数据推出能补的 |
| 上线时卡着的 Issue | 不回溯 | 回溯，按实际停下的时间；回溯，按上线时间 |
| 其余 Tab 的排序 | 各按自己的关键时间 | 全部按最近活动时间 |
| 已结束的 Issue | 第四个 Tab，最近 14 天 | 放在进行中的末尾；不显示 |
| 常驻操作放哪里 | Issue 栏头部 | 全放进待你处理区；收进"更多"菜单 |
| 元信息 | 完整显示，可以折叠 | 精简显示；放进子 Tab |
| Timeline 顺序 | 新的在上 | 旧的在上；可以切换 |
| 提醒方式 | Tab 数量、标签页标题数量、系统通知 | 提示音 |
| 系统通知什么时候弹 | 页面不在前台就弹，包括你自己引起的 | 不弹你自己引起的；任何时候都弹 |
| 布局 | 可调宽、可折叠，窗口变窄自动收起 | 固定比例；设最小宽度 |
| 回合结束时待你处理区显示什么 | claude 最后一段话的全文 | 只显示开头 |
| 怎么进入 Workbench | 独立的地址 + 旧页面顶栏上的入口 | 宽屏打开首页就进入 Workbench；只有独立的地址 |
| 分期 | 两期，第一期就开始记录事件 | 一次交付；分三期 |

## Tech Design

### 现状

**Issue 状态与类别**

- `apps/server/src/db/schema.ts`：`issues.status` 的枚举有 8 个值，代码只写 `draft`、`running`、`error`。状态只经过 `domain/categories.ts` 的 `setIssueStatus` 写入，它同时按 `typesAllowedFor` 修正类别：`done` 和 `cancelled` 落到 done 类型，其余已启动状态落到 in_progress。
- 没有结束 Issue 的接口。`apps/server/src/http/app.ts` 的 Issue 路由只有列表、创建、预览、读取、修改草稿、启动、移动。
- 列表只能按项目取：`IssueService.listByProject`（`domain/issues.ts`）。
- `domain/views.ts` 的 `toIssueView` 把行映射成 `@vibench/http` 的 `Issue`，带上全部会话（`sessions`）和最新会话（`session`）。

**会话的工作状态**

都在 `sessions` 行上：

- `status`：starting、running、interrupted、ended、failed。
- `turnActive`、`backgroundTasks`、`interruptPending`。
- `autoResume`、`autoResumedAt`。

这些状态在 `domain/sessions/ingest.ts` 的 `ingestEvent` 里更新，每个事件一个事务：

1. 存事件。
2. Adapter 的 `deriveView` 生成 `DerivedView`（`agents/claude/view.ts`、`agents/codex/view.ts`）。
3. `applyView` 写入条目：请求、plan 版本、工具结果、作废的请求。
4. 更新会话行。
5. `issueChanges` 改 Issue 状态：回合以错误结束或进程 failed 时为 error；`session.started` 时为 running。

几个相关的判断：

- **回合结束**：`view.turnActive === false`，同时产生一条 `turn_end` 条目，`outcome` 为 completed、interrupted 或 error。
- **后台任务**：Claude 的 `background_tasks_changed` 更新 `backgroundTasks`。`kb/docs/claude-code-behavior.md` 的 D4 记录了实测行为：任务清空后，claude 约 2 秒内自己开始下一回合。
- **请求**：`domain/waiting.ts` 的 `waitingForSessions` 从等待中的请求算出 `waitingForUser`，取值 question、plan、other。它会排除失效的 detached 提问。
- **Codex 的 plan 请求**：由 `domain/sessions/agent-plans.ts` 在 `turn/completed` 的同一个事件里生成。下一回合开始时，它会作废这个请求。
- **用户打断后又马上发消息**：`settleInterruptBeforeInput` 把打断标记就地合并成 `turn_end`。

**用户命令**

都在 `domain/sessions/service.ts` 的 `SessionService`：

- **发消息**：`send`。消息送达后进入 `outcome.ok` 分支，`clearIssueError` 在这里执行。
- **打断**：`interrupt`。
- **恢复**：`resume`。用户和自动恢复走的是同一个函数，自动恢复通过 `DispatcherRecovery` 注入的 `Resume` 调用它。
- **回答提问、发回 plan**：`answerQuestion`、`revisePlan`，都经过 `executeInteraction`：
  - 原生回答由 `deliverAnswer` 送出，成功后执行 `markAnswered`；
  - detached 请求由 `deliverAsMessage` 改成消息发出；
  - `interrupt_then_message` 会先由 Server 打断一次。
- **执行 plan**：`executePlan`，经过 `carryOut`：先 `markExecuted`，再 `stopProcess`，最后 `prepareExecution`。

启动类命令都经过 `domain/sessions/launch.ts`：`prepareStart`、`prepareResume`、`prepareExecution` 准备，`finishLaunch` 收尾。失败时 `finishLaunch` 把 Issue 置为 error。

`domain/sessions/in-flight.ts` 用内存里的键防止重复提交。

**Dispatcher 重启**

都在 `domain/sessions/recovery.ts`：

- `reconcileSessions` 和 `markInterrupted` 把丢失的会话标记为 interrupted。
- `afterCommandFailure` 收到 `session_not_found` 时，用 `markInterrupted(null)` 标记，不自动恢复。
- `claimAutoResume` 决定是否恢复：Issue 必须是 running、会话是最新一条、有会话 ID、5 分钟内没恢复过。决定不恢复时，现在什么都不做。
- `VIBENCH_AUTO_RESUME=false` 时，`schedule` 直接返回。

**推送**

- `bus.ts` 的事件类型来自 `@vibench/http` 的 `PushEvent`（`packages/http/src/stream.ts`）。
- `issue.*` 发给所有连接；`session.item.*` 只发给订阅了这条会话的连接（`/api/stream?sessionId=`）。
- `createDraft` 不推送。

**Web**

- **整体**：移动优先。Issue 页 `pages/IssuePage.tsx` 由几部分组成：`IssueBrief`、`EarlierSession`、`Register`（会话时间线）、`ControlDesk`（底部操作区）。
- **依赖页面滚动、不能放进分栏的组件**：
  - `Register`、`Sheets`、`resting.ts` 用 `window.scrollTo`；
  - `QuestionForm` 换页签时滚动页面；
  - `EarlierSession` 也操作页面滚动；
  - `PlanReview`（`features/plan-review/PlanReview.tsx`）自带 `TopBar`，进入时 `window.scrollTo(0,0)`，侧栏的 sticky 高度按整页计算。它的返回链接和版本链接写死为 `paths.issue`、`paths.planReview`，这两个链接在 `ReviewToolbar`、`VersionRail` 里。
- **执行 plan 的入口**：现在的审阅页没有执行按钮，只能在 Issue 页的 `PlanCard` 打开 `ExecutePlanDialog`。
- **可以直接复用的部分**：
  - `features/timeline/entries.tsx` 的 `Entry` 按条目类型分派，本身不依赖滚动；
  - `features/session/use-desk-actions.ts` 的 `useDeskActions(issue)` 封装了发送、打断、恢复、启动和重试，`lib/session-state.ts` 的 `availableActions` 决定哪些可用；
  - `app/queries.ts` 的 `useTimeline(sessionId)` 订阅推送并读第一页，`stream.subscribe` 按引用计数；
  - `lib/timeline.ts` 的 `awaitingAnswer` 找出正在等的请求。
- **缓存**：只经过 `lib/sync.ts` 的 `ServerSync` 写入。`storeIssue` 和 `storeSession` 按 `updatedAt` 保留较新的一份；`afterReady` 在重连后让非推送维护的查询重读。
- **路由**：`app/routes.tsx`、`app/paths.ts`。顶栏是 `components/panel.tsx` 的 `TopBar`，几乎所有页面都用它。
- **Storybook 的假 Server**：`storybook/fake-server/*`，按 `kb/docs/server-api.md` 手写。

### 方案

**整体做法**：

- **Server**（第一期全部做完）：
  - 给 `issues` 加上需要关注、搁置、结束时间几列；
  - 新增 `issue_activities` 表记录 Timeline；
  - 在会话事件入库、用户命令成功、启动失败、自动恢复决策这几个现有的节点上，调用新的 `domain/attention.ts` 和 `domain/activities.ts`；
  - 新增结束、重新打开、搁置的接口；
  - 新增 Workbench 卡片列表接口和 Timeline 读取接口。
- **Web**：
  - 新增 `/workbench` 页面和 `features/workbench/`；
  - 卡片的 Tab 归属和排序用纯函数（`lib/workbench.ts`）计算；
  - Session 栏复用 `Entry`，换成在容器内滚动；
  - Plan 审阅复用 `PlanReview`，加一种"嵌在分栏里"的模式；
  - 现有页面只在 `TopBar` 加一个入口。
- **第二期**：只做 Web，包括 Timeline 显示、联动、标签页标题和系统通知。

关键决策：

| 决策 | 理由 | 被否决的做法 |
|---|---|---|
| 需要关注存成 Issue 上的列（原因、开始时间、附注），只在"停下来"的那一刻置位（边沿触发），按操作清除 | PRD 要求上线不回溯、操作失败不清除、等待时长从停下那一刻算。存下来的状态天然满足这三条 | 每次从会话状态现算：上线那一刻卡着的 Issue 会被算进去；发消息途中会先清除、失败后又以新的开始时间置位 |
| 原因可以升级：已经需要关注时又有停下事件，新原因优先级更高，或者旧原因的条件已经不成立，就只换原因，开始时间和 Timeline 上的标记不变 | 人已经等了这么久，开始时间不应重置。提问、plan 不再等了却仍显示"提问"是错的，例如执行 plan 后执行会话启动失败 | 每次停下都重新计时；原因一旦定下就不变 |
| 后台任务清空时不置位，由 Server 在 10 秒后检查一次 | D4：任务清空后 claude 约 2 秒内自己开始新回合，立即置位会闪一下并弹通知。检查兜住"claude 没有接着做"的情况 | 清空即置位；完全依赖 claude 一定会开始新回合 |
| Timeline 是新表 `issue_activities`，事件发生时写入。会变的部分（提问的回答、plan 版本的状态、消息是否送达）在读取时联表补上 | Timeline 跨会话，还包括修改、验收这类没有会话事件的记录。读时联表只有一处，不需要在每个改请求状态的地方同步快照 | 从 `session_items` 现推（要解释原始事件，没有修改、验收等事件）；每条记录存完整快照并随主体同步（改请求状态的地方有五六处） |
| Server 在第一期把记录、读取接口、推送都做完 | 第二期只改 Web，第一期的测试可以直接读接口核对记录 | 第一期只写表，第二期再补接口 |
| Workbench 用一个接口返回全部卡片（未结束的，加上 14 天内结束的），每张卡片是 `Issue` 加摘要（glance）。Tab 归属、分组、排序在 Web 用纯函数计算 | 用户要求一个接口服务全部 Tab。推送来的 `issue.updated` 带着关注状态，Web 改掉缓存里的 Issue，卡片立即换 Tab | 每个 Tab 一个接口；由 Server 算 Tab，推送后整表重读才能换 Tab |
| 摘要（第一题、plan 标题、最后一段话、当前动态）在关注、状态、搁置变化后节流 1 秒重读，Workbench 可见时每 15 秒轮询一次 | 当前动态随每次工具调用变化，逐条推送量太大。单用户、几十个 Issue，重读的代价很小 | Server 按 Issue 节流推送摘要；Web 订阅所有进行中的会话 |
| 结束 Issue 放在 `SessionService`：先停进程，再改状态。停进程期间这个 Issue 的事件不触发关注。结束时作废它所有会话里还在等的请求 | 停进程会带来 `turn_end`、`session.ended`，不屏蔽就会闪一下"需要关注"并弹通知。detached 请求在进程不在时不会被 Dispatcher 作废 | 只改状态，进程继续跑 |
| 已结束的 Issue 拒绝恢复（409 `issue_ended`），旧 Issue 页不再显示恢复按钮 | 否则旧页上的"恢复会话"会绕过"重新打开"改变状态，这与"状态改变不开太多渠道"相悖 | 恢复即视为重新打开 |
| Session 栏新写，条目复用 `Entry`；请求换成只读标记，滚动换成容器内的跟随 | `Register` 依赖页面滚动，而 PRD 要求不改旧组件 | 改 `Register` 支持容器滚动 |
| Plan 审阅复用 `PlanReview`，加可选参数 `frame: 'pane'` 和链接生成函数；不传参数时与现在完全一样 | 批注逻辑复杂，复制一份会分叉 | 复制一份审阅组件；Workbench 里跳到旧审阅页 |
| 分栏用 `react-resizable-panels`（shadcn 的 `resizable` 组件） | 支持拖动、折叠，有现成的 shadcn 样式 | 手写拖拽 |
| 系统通知由页面收到推送后用 `Notification` 弹出，不用 Service Worker | PRD 只要求 Workbench 页面打开（在后台）时提醒 | Web Push（需要推送服务和订阅管理） |
| 关注的开始时间、事件时间都用 Server 收到事件的时间 | 与清除时间、`updatedAt` 同一个钟。只有 Dispatcher 重启后重发的事件会稍晚一点 | 用事件里 Dispatcher 观测到的 `ts` |

### 数据变动

**`issues` 表加列**（全部可空，迁移不回填，这就是"上线不回溯"）：

| 列 | 类型 | 含义 |
|---|---|---|
| `attentionReason` | text，枚举 `ATTENTION_REASONS` = question、plan、error、turn_end、interrupted、resume_needed、reopened | null 表示不需要关注 |
| `attentionSince` | text（ISO） | 开始需要关注的时间 |
| `attentionActivityId` | text | 引起关注的那条 Timeline 记录，可以为空（例如没有文字的回合） |
| `attentionNote` | text | 只有 resume_needed 用：recently_resumed、auto_resume_off、session_lost |
| `shelvedReason` | text，同一枚举 | 搁置标签上的原因 |
| `shelvedAt` | text | 搁置时间 |
| `endedAt` | text | 验收通过或取消的时间；重新打开时清空 |

**新表 `issue_activities`**：

| 列 | 说明 |
|---|---|
| `id` | text 主键，`act_…`（`newId('act')`） |
| `issueId` | 外键 issues，不级联 |
| `kind` | 枚举 `ACTIVITY_KINDS`：created、edited、session_started、question、plan_version、plan_executed、agent_reply、user_message、interrupt、error、session_interrupted、accepted、cancelled、reopened、shelved。交付物提交（artifact_submitted）等功能做了再加进枚举，同 `ISSUE_ITEM_TYPES` 的做法 |
| `sessionId` | 可空，外键 sessions |
| `sessionItemId` | 可空 integer，指向 `session_items.id`，是点击后在会话里定位的位置 |
| `data` | json，按 kind 不同，内容见下表；记录时写入，之后不改（`interrupt` 失败时补 `error` 除外） |
| `attentionSince`、`attentionUntil` | 这条记录引起的关注从何时开始、何时结束 |
| `attentionOutcome` | handled 或 shelved；还在等时为 null |
| `createdAt`、`updatedAt` | 时间 |

索引 `(issueId, createdAt)`。

各 kind 的 `data`：

| kind | data |
|---|---|
| created | `{ title, description, acceptanceCriteria }`，创建时的快照 |
| edited | `{ changes: [{ field, before, after }] }`。field 取 title、description、acceptanceCriteria、agent、model、effort、planMode、workspace、dependsOn；dependsOn 存 `{ id, title }[]` |
| session_started | `{ phase: 'planning' \| 'execution', trigger: 'start' \| 'retry' \| 'resume' \| 'auto_resume', agent, model, effort, continued?: true, text?: string }`。continued 表示 Server 代发了 `Continue.`；text 是恢复时一并发送的消息的开头 |
| question | `{ requestId, count }` |
| plan_version | `{ versionId, itemId, version, title }`，title 是 Server 从全文算出的第一个标题，版本全文不变，所以存下来 |
| plan_executed | `{ versionId, itemId, version, agent, model, effort }`，`sessionId` 是执行会话 |
| agent_reply | `{ excerpt, length }`，excerpt 是前 300 个字符，全文用现有的读单条条目接口取 |
| user_message | `{ excerpt, length }` |
| interrupt | `{}`，打断失败时补 `{ error }` |
| error | `{ text }`，原始错误文本 |
| session_interrupted | `{ notResumed?: 'recently_resumed' \| 'auto_resume_off' \| 'session_lost' }` |
| accepted、cancelled、reopened | `{}` |
| shelved | `{ reason }` |

**迁移**：

- 一个迁移完成全部改动：issues 加列、建新表。
- 按 `apps/server/AGENTS.md`「迁移」的做法生成：先对 `tmp/` 下的拷贝生成，再对 `data/dev.sqlite` 的拷贝演练，最后先放迁移目录、再换 `schema.ts`。
- 加列是 `ALTER TABLE ADD`，不重建表；行数检查和外键检查照常。
- `test/migration.test.ts` 补断言：旧行的新列全是 null，新表为空。

**`packages/http`（单独提交，说明原因）**：

- `issues.ts`：
  - 新增 `AttentionReason`（Open）；
  - `Issue` 加三个可选字段（旧 Server 不发）：
    - `attention?: { reason: Open<AttentionReason>; since: string; note: string | null } | null`
    - `shelf?: { reason: Open<AttentionReason>; at: string } | null`
    - `endedAt?: string | null`
  - 新增 `EndIssueInput { interrupt?: boolean }`。
- 新文件 `activities.ts`，定义 `IssueActivity`：
  - 公共字段：`id`、`issueId`、`kind`、`sessionId`、`sessionItemId`、`data`、`createdAt`、`updatedAt`；
  - `attention: { since; until; outcome } | null`；
  - `subject`：读取时联表补上的当前状态，按 kind 不同：
    - question：`{ state, questions: [{ question, answer?: { labels, custom? } }], comment?, viaMessage }`；
    - plan_version：`{ state, annotationCount, comment? }`；
    - user_message：`{ delivery }`。
- 新文件 `workbench.ts`：
  - `IssueGlance`：
    - `category: { name; type }`；
    - `question?: { first; count }`；
    - `plan?: { itemId; version; title: string | null }`；
    - `lastText?: { excerpt; at }`：当前会话最后一段 assistant 文字；
    - `activity?: { kind: 'tool_call' \| 'text'; text; at }`；
    - `dependencies: { id; title; status }[]`。
  - `WorkbenchCard { issue: Issue; glance: IssueGlance }`；
  - `WorkbenchList { projects: Project[]; cards: WorkbenchCard[] }`。
- `stream.ts`：`PushEvent` 加 `{ type: 'issue.activity.updated'; issueId: string; activity: IssueActivity }`，发给所有连接。
- `index.ts` 转出新文件。

### 逻辑变动

#### Server

**新增 `src/domain/attention.ts`**：需要关注的全部规则，函数都在调用方的事务里执行，返回要推送的 `WebEvent[]`。

- `raiseAttention(tx, issueId, reason, { activityId, note }, timestamp)`：
  - 以下情况都不置位：Issue 未启动或已结束（draft、done、cancelled）；会话已被新会话取代；这个 Issue 正在被结束（见下文 `ending`）。是否取代、是否正在结束由调用方检查，这里只看 Issue。
  - 没有关注：写 reason、since、activityId、note；清除搁置标签；在 activity 上写 `attentionSince`。推送 `issue.updated` 和 `issue.activity.updated`。
  - 已有关注：
    - 原因相同，什么都不做；
    - 新原因优先级更高，或者旧原因已不成立，只改 `attentionReason`、`attentionNote`。
    - 优先级：question > plan > error > 其余四种（相同）。
    - 旧原因不成立指：question、plan 对应的请求已不在等（用 `waitingForSessions` 判断当前会话）；error 时 Issue 已不是 error。
  - Issue 的 `updatedAt` 用 `nextUpdatedAt` 推进，Web 按它保留较新的一份。
- `clearAttention(tx, issueId, cause, timestamp)`，cause 有四种：
  - `{ by: 'user', actions }`：
    - 按下表判断当前原因会不会被这些操作清除；
    - 只要是用户操作，不管清没清除关注，都去掉搁置标签。
  - `{ by: 'agent' }`：清除任何原因，保留搁置标签。
  - `{ by: 'ended' }`：清除关注和搁置。
  - `{ by: 'shelved' }`：清除关注，搁置标签记下原来的原因。

  清除时，引起关注的那条 activity 写上 `attentionUntil` 和 `attentionOutcome`：搁置为 shelved，其余为 handled。

  | 原因 | 清除它的 actions |
  |---|---|
  | question | answer |
  | plan | revise、execute |
  | error | retry、resume、message |
  | turn_end | message |
  | interrupted | message、resume |
  | resume_needed | resume |
  | reopened | message、resume |
- `ATTENTION_REASONS` 和 action 类型放在 `db/schema.ts`，与其他枚举放在一起。

**新增 `src/domain/activities.ts`**：

- `recordActivity(tx, { issueId, kind, sessionId?, sessionItemId?, data }, timestamp)`：写一行，返回 `issue.activity.updated` 推送和这一行的 id。
- `markActivityFailed(tx, activityId, error, timestamp)`：打断失败时补上原始错误。
- `listActivities(tx, issueId)`：从旧到新返回，并联表补 `subject`：
  - question：读请求条目，取 `request.questions` 和 `answer`；`viaMessage` 表示存在 `answerRequestId` 等于这个请求的 `user_message`。
  - plan_version：用 `issue-items.ts` 的 `versionView`。
  - user_message：读条目的 `delivery`。
- `toActivityView`。
- `planTitle(text)`：移植 Web `lib/plan-review.ts` 的同名函数，供 plan_version 记录和卡片摘要使用。两份实现用同一组用例测试。

**新增 `src/domain/sessions/activity-events.ts`**：一个事件入库后对 Timeline 和需要关注的影响。由 `ingestEvent` 在 `issueChanges` 之后调用，参数是更新后的会话行、事件、`DerivedView`、本次新建的条目（从 `itemCreated` 推送里取）、`settleInterruptBeforeInput` 是否合并了打断标记，以及 `quiet`（这个 Issue 正在被结束）。

- 先判断会话是不是最新的一条。只有最新的会话才置位或清除关注，Timeline 记录对任何会话都写。
- 置位规则：

  | 情况 | 记录 | 置位原因（`quiet` 时跳过） |
  |---|---|---|
  | 新建的 request 是提问 | question（阻塞和非阻塞都记） | 阻塞的提问：question |
  | 新建的 request 带出了 plan 版本（`issueItemVersionId`），包括 Codex 在回合结束时生成的 | plan_version | plan。读不出 plan 的请求没有版本，不记录，但只要 `waitingForUser` 是 plan 照样置位，activityId 为空 |
  | `turn_end` completed | 这个回合有文字就记 agent_reply：取本回合最后一条 `assistant_text`，即上一条 turn_end、session_ended、session_interrupted 之后的最后一条 | 更新后会话 running、`turnActive` false、`backgroundTasks` 为 0 时：turn_end，标在 agent_reply 上 |
  | `turn_end` interrupted，并且没有被合并（用户在原生结束事件到达前已经发了消息的那种不算） | — | interrupted，标在本会话最近一条 interrupt 记录上 |
  | `turn_end` error | error | error |
  | `session.ended` failed | error | error |
  | `session.ended` exited | — | turn_end，activityId 为空 |
  | `session.ended` stopped | — | 不置位：只有 Server 要求停止时才出现 |
  | `session.ended` shutdown、lost | session_interrupted | 不置位，由自动恢复的决定处理 |
- 清除规则：`view.turnActive === true` 并且更新后当前会话没有阻塞的请求时，执行 `clearAttention({ by: 'agent' })`。
- 兜底检查：`backgroundTasks` 从大于 0 变成 0、`turnActive` 为 false、会话 running、没有关注时，在 `IngestResult` 上带 `idleSince: timestamp`，交给 `SessionService` 安排检查。

**修改 `src/domain/sessions/ingest.ts`**：

- `ingestEvent` 加参数 `options: { quiet: (issueId) => boolean }`。
- 在 `issueChanges` 之后调用 `activity-events.ts`，把返回的推送并入 `webEvents`。
- `applyView` 改为同时返回本次新建的条目和 `settleInterruptBeforeInput` 是否命中。
- `IngestResult` 加 `idleSince?`。

**修改 `src/domain/sessions/service.ts`**：

- `send`：`outcome.ok` 分支加 `clearAttention({ by: 'user', actions })`。origin 为空是 message，question_answer 是 answer，plan_review 是 revise。用户直接发的消息（origin 为空）在准备阶段的事务里记一条 user_message，`sessionItemId` 指向那条消息。
- `executeInteraction` 和 `deliverAnswer`：加参数 action，回答提问是 answer，发回 plan 是 revise。`deliverAnswer` 成功的事务里执行 `markAnswered` 之后加 `clearAttention`。`interrupt_then_message` 的打断由 Server 发起，调用 `interrupt(sessionId, { byUser: false })`。
- `interrupt(sessionId, { byUser = true })`：用户打断时，在插入 interrupt 条目的同一个事务里记一条 interrupt 记录。失败时 `markActivityFailed`。Server 代为打断时不记。
- `resume(sessionId, text, origin, answerRequestId, by: 'user' | 'server' = 'user')`：
  - 已结束的 Issue 返回 409 `issue_ended`（"Issue 已结束，重新打开后才能继续"）；
  - `by` 传给 `prepareResume`。
- 新增 `private readonly ending = new Set<string>()`：正在被结束的 issueId。`handleEvent` 把 `quiet: id => this.ending.has(id)` 传给 `ingestEvent`。
- `handleEvent` 收到 `idleSince` 时，安排一次检查：
  - 用 `setTimeout` 等 `options.idleCheckMs`（默认 10000，测试里调小），定时器 `unref`；
  - 到时在事务里重新判断：会话仍 running、`turnActive` false、`backgroundTasks` 为 0、`lastSeq` 没有变、没有关注、是最新的会话；
  - 满足时 `raiseAttention('turn_end')`，标在本会话最近一条 agent_reply 上，开始时间用 `idleSince`。
  - Server 重启会丢掉还没执行的检查，记在风险里。
- 新增 `endIssue(issueId, outcome: 'done' | 'cancelled', { interrupt })`：
  1. 在 InFlight 新键 `{ kind: 'lifecycle', issueId }` 下执行。启动、结束、重新打开同一个 Issue 互斥：`startIssue` 先检查 lifecycle 键空闲，`endIssue` 也检查 start 键空闲。
  2. Issue 必须已启动、未结束，否则 409 `issue_not_endable`。
  3. 当前会话还活着时：
     - Agent 在工作（`turnActive` 或 `backgroundTasks > 0`）而 `interrupt` 不为 true：409 `issue_busy`（"Agent 正在工作，确认后会先打断再结束会话"）；
     - 设备离线：`commandFailed(OFFLINE)`；
     - 否则把 issueId 加进 `ending`，设 `interruptPending = turnActive`，让被停掉的回合的结果算作打断而不是出错；然后 `stopProcess`。停不掉时恢复 `interruptPending`、移出 `ending`，抛出错误，什么都不改。
  4. 一个事务里：
     - 用 `setRequestState(…, 'cancelled')` 作废 Issue 所有会话里还在等的请求（包括 detached）；
     - 会话的 `autoResume` 置为 null；
     - `setIssueStatus(outcome)`，并写 `endedAt`，类别随之进入 Done；
     - `clearAttention({ by: 'ended' })`；
     - 记 accepted 或 cancelled。
  5. `finally` 移出 `ending`。返回 Issue。
- 新增 `reopenIssue(issueId)`：
  - 在 lifecycle 键下执行，Issue 必须是 done 或 cancelled，否则 409 `issue_not_reopenable`；
  - 一个事务里：
    - 状态回到 running，类别回到 In Progress，`endedAt` 置空；
    - 边界情况：当前会话从没拿到会话 ID（启动就失败了，不能恢复），状态回到 error，`errorText` 取会话的错误文本，这样可以重试；
    - 记 reopened，`raiseAttention('reopened')`。
  - 不恢复会话。

**修改 `src/domain/sessions/launch.ts`**：

- `Launch` 加 `actions`：
  - `prepareStart` 为 `['retry']`；
  - `prepareExecution` 为 `['execute']`；
  - `prepareResume` 由用户发起时为 `['resume']`，再按 text 和 origin 补上：用户写了文字补 message，question_answer 补 answer，plan_review 补 revise；
  - 由 Server 发起时为空。
- `finishLaunch` 成功分支：`actions` 不为空时 `clearAttention({ by: 'user', actions })`。
- `finishLaunch` 失败分支：在 `setIssueStatus(error)` 之后记一条 error，`sessionItemId` 指向这次的消息；不在 `quiet` 中时 `raiseAttention('error')`。这一条覆盖了自动恢复失败。
- 记 session_started：
  - `prepareStart`：trigger 为 start（会话第一次）或 retry（已有会话）；
  - `prepareResume`：trigger 为 resume 或 auto_resume，Server 发了 `Continue.` 时写 `continued: true`，用户一并发了消息时写 text；
  - `prepareExecution` 不记 session_started，改记 plan_executed。
  - phase 由会话的 `planMode` 决定。
  - `sessionItemId` 指向这次发出的消息，没有消息时为空。

**修改 `src/domain/sessions/recovery.ts`**：

- `Resume` 类型加 `by`，`DispatcherRecovery.autoResume` 传 `'server'`。
- `markInterrupted`：记 session_interrupted。`autoResume` 参数为 null 时（来自 `afterCommandFailure`），同时 `raiseAttention('resume_needed', note: 'session_lost')`。这一步要求 Issue 是 running 且会话是最新的。
- `claimAutoResume`：
  - 改为返回 `{ mode, webEvents }`；
  - 会话有待恢复标记、设备在线，但因为 5 分钟内恢复过（`recently`）或没有会话 ID 而决定不恢复，并且 Issue 是 running、会话是最新的：`raiseAttention('resume_needed', note: 'recently_resumed')`，标在这条会话最近一条 session_interrupted 上，并更新这条记录的 `data.notResumed`。
  - `autoResume` 调用方负责推送。
- `schedule`：`options.autoResume` 为 false 时，不再直接返回，而是在一个事务里对这个会话做同样的置位，note 为 auto_resume_off。

**修改 `src/domain/issues.ts`**：

- `createDraft`：记 created。
- `updateDraft`：对比修改前的行和 changes，有字段变化才记 edited。dependsOn 比较排序后的 id，存 `{ id, title }`。
- 新增 `shelve(issueId)`：
  - 没有关注时返回 409 `issue_not_waiting`（"这个 Issue 现在不需要关注"）；
  - 否则在一个事务里执行 `clearAttention({ by: 'shelved' })`，并记 shelved（`{ reason }`）。
- 新增 `listActivities(issueId)`，委托给 `activities.ts`。
- `listWorkbench()`，委托给新文件 `domain/workbench.ts`。

**新增 `src/domain/workbench.ts`**：`listWorkbench(tx, now)`

- 取出所有未结束的 Issue，加上 `endedAt` 在 14 天内的 done、cancelled。
- 批量读会话（同 `listByProject`）、`waitingForSessions`、依赖。
- 生成 glance：
  - 分类：一次查询全部类别；
  - question：当前会话等待中的提问，取 `request.questions[0].question` 和题数，读不出题目时用 `previewQuestions`；
  - plan：最新一版仍在等的 plan，用 `versionViews`（从 `issue-items.ts` 导出）和 `planTitle`；
  - lastText：当前会话最后一条 `assistant_text`；
  - activity：当前会话最后一条 `tool_call` 或 `assistant_text`；
  - dependencies：依赖的 Issue 的标题和状态。
- 每个已启动的 Issue 两次小查询，走索引 `session_items_session`。
- 项目按 `projects.createdAt` 排序返回。

**修改 `src/domain/views.ts`**：`toIssueView` 加上 attention（reason、since、note）、shelf、endedAt；新增 `toActivityView`。

**修改 `src/http/app.ts`、`src/http/schemas.ts`**：

| 路由 | 请求体 | 返回 |
|---|---|---|
| `GET /api/workbench` | — | `WorkbenchList` |
| `GET /api/issues/:issueId/activities` | — | `{ activities }`，从旧到新 |
| `POST /api/issues/:issueId/accept` | `endIssueBody`：`{ interrupt?: boolean }`，strict | `{ issue }` |
| `POST /api/issues/:issueId/cancel` | 同上 | `{ issue }` |
| `POST /api/issues/:issueId/reopen` | — | `{ issue }` |
| `POST /api/issues/:issueId/shelve` | — | `{ issue }` |

**`src/runtime.ts`**：把 `idleCheckMs` 传给 `SessionService`，测试的 harness 可以覆盖。

**文档**：`kb/docs/server-api.md` 在同一个提交里更新：

- Issue 的新字段；
- 需要关注的规则：置位和清除两张表，以及原因怎么升级；
- 现在会出现的状态加上 done、cancelled，待验收仍不出现；
- 结束、重新打开、搁置接口及错误码，以及已结束的 Issue 不能恢复；
- Workbench 接口、Timeline 接口；
- `issue.activity.updated` 推送；
- 在「Dispatcher 重启之后」里补上不自动恢复时 Issue 会需要关注。

#### Web

**数据层**：

- `lib/api/client.ts`：加 `getWorkbench`、`listActivities`、`acceptIssue(id, { interrupt })`、`cancelIssue`、`reopenIssue`、`shelveIssue`。`lib/api/types.ts` 转出新类型。
- `lib/query-keys.ts`：加 `workbench`、`activities(issueId)`。两者都不算推送维护的查询，重连后照常重读。
- `lib/sync.ts`：
  - `storeIssue` 和 `storeSession` 同时更新 `queryKeys.workbench` 里对应卡片的 `issue`，用同一套 `newerIssue` 规则；
  - 推送来的 Issue 不在列表里时（新启动的、新创建的），先加一张摘要为空的卡片；
  - 关注、状态、搁置发生变化或出现新卡片时，安排一次节流 1 秒的 `invalidateQueries(workbench)`；
  - `applyPush` 处理 `issue.activity.updated`；
  - 新增 `touchActivities(issueId)`：收到这个 Issue 的 `issue.updated`、`issue.item.updated`、其会话的 `session.updated` 或 `issue.activity.updated` 时，节流 500 毫秒让 `activities(issueId)` 重读。
- `app/queries.ts`：
  - 加 `useWorkbench()`：`refetchInterval` 为 15000，`refetchIntervalInBackground` 为 false；
  - 加 `useActivities(issueId)`（第二期用，第一期先加上）。
- 新增 `lib/workbench.ts`，纯函数，先写测试：
  - `tabOf(issue, now)`：
    - draft → 未开始；
    - done、cancelled → 已结束，14 天外返回 undefined；
    - 其余有 attention → 待关注，没有 → 进行中。
  - `groupCards(cards, tab, projects, now)`：分组和排序规则同 PRD 侧栏表。
    - 待关注：组内按 `attention.since` 升序，项目按组内最早的 since 排；
    - 进行中：按 `sessions[0].createdAt` 升序（第一次启动的时间；重试沿用同一行，createdAt 不变）；
    - 未开始：todo 在 backlog 前，各自按 `createdAt` 降序；
    - 已结束：按 `endedAt` 降序。
    - 后三个 Tab 的项目按项目列表的顺序。
  - `tabCounts`。
  - `lingering(selected, shownTab, card)`：选中的卡片离开了当前 Tab 时仍留在原位，返回它的新情况（已处理、已完成、已取消、需要关注、已启动、已重新打开）。
  - `phaseOf(issue)`：最新会话 `planMode` 为 true 是规划，否则是执行；已结束的卡片显示经历过的阶段。
- 新增 `lib/attention.ts`：
  - 原因的显示文字；
  - 待你处理区每种原因显示什么、有哪些操作，一张表；
  - `attentionNote` 的说明文字：
    - recently_resumed："5 分钟内已经自动恢复过一次"；
    - auto_resume_off："自动恢复没有开启"；
    - session_lost："Dispatcher 找不到这个会话的进程"。
  - 第二期加 `newAttentions(previous, cards, openedAt)`，决定弹哪些通知。
- `lib/session-state.ts` 的 `availableActions`：Issue 已结束时 `resume` 为 false，与 Server 的 `issue_ended` 一致。这是旧页面唯一的行为变化，而且只出现在以前不存在的状态上。

**路由与入口**：

- `app/paths.ts`：
  - `workbench(issueId?)`：`/workbench`、`/workbench/issues/:issueId`；
  - `workbenchPlan(issueId, itemId, version)`：`/workbench/issues/:issueId/items/:itemId/versions/:version`。
  - Tab 用查询参数 `?tab=attention|active|todo|ended`，默认 attention。
- `app/routes.tsx`：三条路由都指向懒加载的 `pages/WorkbenchPage.tsx`。
- `components/panel.tsx` 的 `TopBar`：右侧加一个指向 `paths.workbench()` 的按钮，只在 `lg`（1024px）以上显示。

**`pages/WorkbenchPage.tsx`**：

- 布局与断点：
  - 768px 以下：只显示提示，说明这是桌面界面，并给出去手机界面的链接（`paths.projects()`）。
  - 1024px 以下：Session 栏改为右侧抽屉，用现有 `components/ui/sheet.tsx`，从 Issue 头部的按钮打开。
  - 1280px 以下：侧栏收成窄条，显示四个 Tab 的图标和数量，点开以浮层展开。
  - 1280px 及以上：三栏用 `react-resizable-panels`（`pnpm add`，组件按 shadcn 的 `resizable` 生成），侧栏和 Session 栏可以折叠。
- 宽度和折叠状态存在 `localStorage`，读写包在 try/catch 里，读不到就用默认值，由 `features/workbench/use-workbench-layout.ts` 负责。
- 持有的页面状态：
  - 选中的 Issue（来自路由）；
  - Session 栏显示哪条会话、要定位的条目；
  - 输入框的聚焦函数（context）；
  - 暂留的卡片。
- 详情区有三种情况：
  - 没有选中 Issue：提示从左侧选一个；
  - 选中了：Issue 栏和 Session 栏；
  - 处于 plan 审阅路由：审阅页占满详情区。

**`features/workbench/`**（新目录）：

- `Sidebar.tsx`、`IssueCard.tsx`：
  - 四个 Tab，各带数量；
  - 按项目分组，组头带"新建"（`paths.newIssue`）和看板（`paths.projectBoard`）链接；
  - 卡片按 Tab 显示 PRD 表里的内容；
  - 等待时长和已运行时长用 `use-now.ts` 每 30 秒刷新；
  - 暂留的卡片变淡，并标出新情况；
  - Tab 为空时显示一句说明。
- `IssueColumn.tsx`：从上到下是头部、待你处理区、元信息，第二期加上 Timeline。整列在自己的容器里滚动。
- `IssueHeader.tsx`：
  - 显示标题、项目、状态（`IssueStatusPlate`）、类别，以及关注标签或搁置标签；
  - 常驻操作：
    - 草稿：启动（`useDeskActions(issue).start`，提示沿用 `desk-notice`）、编辑（`paths.editIssue`）；
    - 已启动未结束：验收通过、取消、搁置（需要关注时）；
    - 已结束：重新打开。
  - 当前会话 `busy` 时，验收通过和取消先弹确认，确认后带 `interrupt: true` 请求。Server 返回 `issue_busy`（并发时可能出现）也弹出同样的确认。
- `PendingAction.tsx`：按 `issue.attention.reason` 显示。
  - **提问**：用 `useTimeline(session.id)` 加 `awaitingAnswer` 找到请求，渲染 `QuestionForm`。`QuestionForm` 加可选参数 `onTabShown`，不传时和现在一样滚动页面；这里传空函数。
  - **plan**：从 `useIssueItems` 取最新一版仍在等的版本，用 `useVersionContent` 读出标题和开头几行。按钮有两个：审阅，跳到 `paths.workbenchPlan`；执行，打开现有的 `ExecutePlanDialog`。
  - **出错**：显示 `issue.errorText`；按钮是重试、恢复（可用时）、回复，可用性按 `availableActions`。
  - **回合结束**：显示时间线里最后一个 `turn_end` 之前的最后一条 `assistant_text` 全文，太长时折叠；按钮是回复、验收通过。
  - **你打断了、中断需要恢复、重新打开**：显示 PRD 表里的文字和操作。
  - "回复"调用页面提供的聚焦函数。Session 栏折叠或是抽屉时，先把它打开。
- `IssueMeta.tsx`：
  - description，默认显示前几行，可以展开；
  - 验收标准；
  - Agent · Model · Effort：Issue 的默认值，和当前会话的配置不同时两个都显示；
  - 工作区、plan mode；
  - 依赖和被依赖：从 `useIssues(projectId)` 过滤；
  - plan 入口：最新一版和它的状态；
  - 创建时间。
  - 整块可以折叠，折叠状态存在 `localStorage`。
- `SessionPane.tsx`：
  - 顶部列出 `issueSessions(issue)`，可以切换，标签是规划或执行，加序号和状态。默认显示最新的一条；有新会话出现、而用户原来停在最新那条时，跟着切过去。
  - 内容区是容器内滚动，用 `use-follow-end.ts`：首次读完滚到底；离底部 160px 以内时，新条目来了就跟到底。
  - 条目沿用 `Sheets` 的分块方式，但写在这里，不改 `Register.tsx`。
  - 请求条目换成 `RequestMarker.tsx`，其余直接用 `Entry`。每条外面包一层带 `data-item-id` 的容器，供第二期定位。
  - 看旧会话时只读：输入框不可用，顶部有"回到当前会话"。
- `RequestMarker.tsx`：只读的紧凑标记。
  - 提问："Agent 提了 N 个问题 · 已回答／等你处理／已作废"，展开后显示每题的回答，复用 `QuestionParts` 的 `Answer`；
  - plan："Plan V2 · 已发回批注／已执行／等你处理／已作废"，版本用 `useEntryVersion` 取；
  - 其他请求：沿用 `RequestEntry`。
  - "等你处理"指向左边的待你处理区。
- `Composer.tsx`：用 `useDeskActions(issue)`，进程在时是发消息，不在时是带消息恢复；打断按钮在 `available.interrupt` 时显示。快捷键和提示与 `ControlDesk` 相同，`forwardRef` 暴露聚焦。
- `WorkbenchPlanReview.tsx`：复用 `PlanReviewPage` 的读取逻辑，渲染 `<PlanReview frame="pane" links={…} onExecute={…} />`。发送成功、执行成功或点返回之后，跳回 `paths.workbench(issueId)`。

**`features/plan-review/` 的改动**：

只加可选参数，默认值保持现在的行为：

- `PlanReview`：
  - 加 `frame?: 'page' | 'pane'`、`links?: { back: string; version: (n: number) => string }`、`onExecute?: () => void`、`onSent?: () => void`；
  - pane 模式下：
    - 用分栏内的头部，不用 `TopBar`；
    - 进入时滚动的是自己的容器，不是 window；
    - 侧栏的 sticky 高度改按容器计算。
- `ReviewToolbar`、`VersionRail`：链接改用传进来的 `links`。
- `ReviewToolbar`：版本仍在等、并且有 `onExecute` 时，多一个"执行"按钮。
- 批注库在 document 上用 capture 监听 scroll，容器内滚动应该能收到，需要验证（见风险）。
- `PlanReviewPage` 不改。

**第二期**：

- `IssueTimeline.tsx`：
  - 用 `useActivities` 读取，新的在上，按 kind 渲染 PRD Timeline 表里的内容；
  - 引起关注的标记：
    - attention.until 为空：等你；
    - outcome 为 handled：等了 X 分钟；
    - outcome 为 shelved：已搁置；
  - 没有 created 记录（上线前创建的 Issue）时，末尾注明"更早的经过没有记录，可以在会话里查看"。
- 联动：点击带 `sessionId` 的事件，设置 Session 栏的会话和要定位的条目。`SessionPane` 在 `hasOlder` 时循环 `sync.loadOlder`，直到最旧的条目 id 不大于目标，然后 `scrollIntoView` 到 `[data-item-id]`，高亮 1.5 秒。
- `use-attention-alerts.ts`：
  - Workbench 打开期间，`document.title` 为 `(n) Vibench`，n 是待关注数量，离开时还原；
  - 比较卡片缓存里每个 Issue 的 `attention.since`，出现比上次看到的新、且晚于页面打开时间的关注时，如果 `document.visibilityState !== 'visible'` 或 `!document.hasFocus()`，就弹 `new Notification('项目 / 标题', { body: 原因, tag: \`${issueId}:${since}\` })`。tag 让多个标签页不会重复弹。
  - 点击通知：`window.focus()`，跳到 `paths.workbench(issueId)?tab=attention`。
  - 通知权限：`Notification.permission` 为 default 时，在 Workbench 里第一次 pointerdown 时请求，因为 Safari 要求用户手势。没有这个 API 或被拒绝时静默跳过。

**Storybook 的假 Server**（`storybook/fake-server/*`）：

- 实现新的接口和字段。`World` 里的 Issue 可以直接带 attention、shelf、endedAt。
- 写操作按简化规则维护关注：
  - 回答、发消息、恢复、执行时清除；
  - 假 claude 回复"收到。"、回合结束时置为 turn_end；
  - 结束、重新打开、搁置照 Server 的规则。
- Timeline 记录随上面这些写操作追加。
- 规则写进 `kb/docs/storybook.md`。

**文档**：

- `apps/web/AGENTS.md`：加 `features/workbench/`、`lib/workbench.ts`、`lib/attention.ts` 的说明，以及几条规则：
  - Workbench 不用页面滚动；
  - 卡片缓存由 sync 维护；
  - `PlanReview` 的 pane 模式。
- `apps/web/DESIGN.md`：加 Workbench 一节，它是移动优先之外唯一的桌面布局。
- `kb/docs/storybook.md`：加新的故事和假 Server 规则。

### 实施步骤

第一期：

- [x] 1. `packages/http`：Issue 新字段、`AttentionReason`、`IssueActivity`、`WorkbenchList`、`EndIssueInput`、`issue.activity.updated`，单独提交。验证：`pnpm typecheck` 通过，Server 的 `satisfies` 不报错。
- [x] 2. 写迁移：issues 加列、新表 `issue_activities`，按 `apps/server/AGENTS.md` 的流程对拷贝生成并演练。补 `test/migration.test.ts`。验证：迁移测试通过，dev 库拷贝演练成功。
- [x] 3. 先写需要关注的行为测试（会失败）：`test/attention.test.ts`，覆盖置位表、清除表、原因升级、失败不清除、`quiet`、兜底检查、自动恢复不恢复时的三种 note。
- [x] 4. 实现 `domain/attention.ts`、`domain/activities.ts`、`domain/sessions/activity-events.ts`，接到 ingest、service、launch、recovery。验证：第 3 步的测试通过，现有测试全部通过。
- [x] 5. 先写测试，再实现结束、重新打开、搁置的接口，以及已结束的 Issue 不能恢复。测试在 `test/issue-lifecycle.test.ts`。
- [x] 6. 先写测试，再实现 Timeline 记录（created、edited、session_started、user_message、interrupt、plan_executed 等）和读取接口、推送。测试在 `test/activities.test.ts`。
- [x] 7. 先写测试，再实现 `GET /api/workbench`。测试在 `test/workbench.test.ts`。
- [x] 8. 更新 `kb/docs/server-api.md`，更新 `kb/known-issues.md`：
  - KI-15 由需要关注解决，删掉，经过记到 session 总结；
  - KI-02.4 定为"取消进入 done 类型"，删掉；
  - 第 9 条风险如果出现，新增一条。
- [x] 9. Web 数据层：api client、类型、query keys、sync 对卡片缓存的维护。先写 `test/workbench.test.ts`，覆盖 `tabOf`、`groupCards`、`lingering`，再写 `lib/workbench.ts`、`lib/attention.ts`，补 `test/sync.test.ts`。
- [x] 10. 假 Server 加新接口和关注规则，补 `test/fake-*.test.ts`。
- [x] 11. 路由、`WorkbenchPage` 布局、断点、手机提示、`TopBar` 入口。故事：宽屏三栏、1100px 窄条、900px 抽屉、390px 提示。
- [x] 12. 侧栏和卡片。故事加断言：四个 Tab 的数量、排序、空状态、暂留卡片。
- [x] 13. Issue 栏：头部、待你处理区（七种原因各一个故事）、元信息、验收通过的确认。
- [x] 14. Session 栏：会话切换、跟随到底、请求标记、输入框、旧会话只读。
- [x] 15. 在详情区审阅 plan：给 `PlanReview` 加 pane 模式；故事覆盖发送、执行、返回。验证：旧的 `PlanReviewPage`、`PlanReviewWide` 故事不改也全部通过。
- [x] 16. e2e 新增"Workbench 关注"场景，写进 `kb/docs/e2e-scenarios.md`。按 `kb/docs/acceptance.md` 用 `pnpm stack` 对真实的 claude 和 Codex 做一次走查。更新 `apps/web/AGENTS.md`、`DESIGN.md`、`kb/docs/storybook.md`。提交。

第二期：

- [x] 17. Timeline 的显示映射：先写 `lib/activities.ts` 的测试，再实现。
- [x] 18. `IssueTimeline`：每种 kind 一个故事，加上引起关注的三种标记和"更早的经过"。
- [x] 19. 联动：点击事件后 Session 栏切换会话、读更早的记录、定位并高亮。故事断言滚动到了目标条目。
- [x] 20. 标签页标题和系统通知：先写 `newAttentions` 的测试，再写 `use-attention-alerts.ts`。
- [x] 21. 走查第二期的验收标准，更新文档，提交。

### 测试与验证

除非注明，Server 测试都用 `test/support/harness.ts` 的 `startTestServer` 加假 Dispatcher。

| PRD 验收标准 | 测试 |
|---|---|
| 规划会话里提问后进入待关注，回答送达后离开 | Server：`emitQuestion` 之后 `issue.attention` 为 `{ reason: 'question' }`，question 记录上有 `attentionSince`；回答成功后 attention 为 null，记录的 outcome 为 handled。Web：`groupCards` 的用例；卡片故事断言第一题、题数、阶段"规划"、等待时长 |
| 回答没有送达时仍在待关注 | Server：`session.answer` 回 `command_timeout`，attention 不变，since 不变 |
| plan V1 需要关注，发回批注后清除，V2 重新计时 | Server：plan 请求后 reason 为 plan；revise 成功后为 null；第二版到达时 since 等于第二版的时间（冻结时钟后推进） |
| 后台任务在跑时回合结束不进待关注，claude 自己做完停下后进入 | Server：回合结束时 `backgroundTasks` 为 1，attention 为 null；任务清空，claude 开始新回合并结束后，reason 为 turn_end。另测兜底检查：任务清空后没有新回合，`idleCheckMs` 到期后置位，since 等于清空的时间 |
| 打断后需要关注，发消息后清除 | Server：interrupt 加 turn_end interrupted，reason 为 interrupted，标在 interrupt 记录上；send 成功后清除。另测：用户在原生结束事件到达前已经发了消息（合并打断标记），不置位 |
| 出错后需要关注，重试启动成功后清除 | Server：turn_end error，reason 为 error；`POST start` 成功后清除；`session.start` 失败时不清除，since 不变 |
| 5 分钟内第二次中断时需要关注（中断，需要恢复），点恢复后清除 | Server：在 `restart.test.ts` 的场景基础上，第二次重连时 reason 为 resume_needed，note 为 recently_resumed；用户 resume 成功后清除；`autoResume: false` 时 note 为 auto_resume_off |
| 两个项目、三个需要关注的 Issue 的排序 | Web：`groupCards` 用例 |
| 处理完的卡片暂留变淡，切走后进入进行中 | Web：`lingering` 用例，加侧栏故事的交互断言 |
| 搁置后离开待关注，带标签，状态和类别不变；发消息后标签消失 | Server：shelve 后 attention 为 null，shelf 为 `{ reason }`，status 和 categoryId 不变；send 成功后 shelf 为 null。Web：卡片故事 |
| 对工作中的 Issue 验收通过先弹确认，确认后结束，变为已完成、Done | Server：busy 时不带 interrupt 返回 409 `issue_busy`；带上后 `session.stop` 被调用，status 为 done，类别是 done 类型，endedAt 有值，停止过程中不置位。Web：头部故事断言确认框 |
| 重新打开后进入待关注（重新打开），发消息后恢复原会话、关注清除 | Server：reopen 后 status 为 running，类别 in_progress，reason 为 reopened；带消息恢复成功后清除，`session.start` 带 resume。另测边界：会话没有会话 ID 时回到 error |
| 每个 Issue 只在一个 Tab，数量与列表一致 | Web：`tabOf`、`tabCounts` 用例 |
| 待你处理区按原因显示内容和操作；"回复"把光标移到输入框 | Web：`PendingAction` 七个故事，回合结束的故事断言点击后输入框获得焦点 |
| 审阅页占满详情区，侧栏还在；发送、执行、返回后回到两栏 | Web：`WorkbenchPlanReview` 故事 |
| Session 栏里的请求是只读标记，可以展开 | Web：`RequestMarker` 故事 |
| 执行 plan 后显示执行会话，切到规划会话只读，有"回到当前会话" | Web：`SessionPane` 故事 |
| 上线时卡着的 Issue 不在待关注 | Server：迁移测试里构造一个空闲中的会话，迁移后 attention 为 null；之后到达一条无关的 system 消息，仍为 null |
| Codex 按同样规则 | Server：`codex-business.test.ts` 补 Codex 的 turn/completed 带 plan（reason 为 plan）、普通 turn/completed（reason 为 turn_end）、turn/started 清除 |
| 拖动调宽、折叠后刷新仍在；窗口变窄自动收；手机尺寸提示 | Web：布局故事在三种视口下断言；`use-workbench-layout` 的存取在 `localStorage` 不可用时回到默认值 |
| 现有手机界面除顶栏入口外没有变化 | Web：现有故事测试全部通过，不改断言；`TopBar` 入口在 390px 视口下不可见 |
| 第二期：修改草稿后的 Timeline 记录 | Server（第一期已有）：updateDraft 改标题和 Agent，生成一条 edited，changes 有两项；不改任何字段的保存不生成记录。Web：Timeline 故事 |
| 第二期：提问每题一行 | Server：question 记录的 subject 带每题的回答。Web：故事 |
| 第二期：Agent 回复与"等了 X 分钟" | Server：turn_end completed 生成 agent_reply，excerpt 是本回合最后一段文字；关注清除后 outcome 为 handled。Web：故事 |
| 第二期：点提问事件，Session 栏定位 | Web：故事交互断言目标条目进入可视区域并高亮 |
| 第二期：Timeline 新的在上；第一期以来的事件都能看到 | Web：`lib/activities.ts` 用例；第一期上线后的走查数据 |
| 第二期：后台时弹通知，点击打开 Issue；标题显示数量 | Web：`newAttentions` 用例（页面打开前的关注、重连后读回的旧关注都不弹）；通知本身在真实浏览器里手动验证 |

**实机验收**：

- 第一期按 `kb/docs/acceptance.md` 用 `pnpm stack`，分别用真实的 claude 和 Codex 走一遍：
  1. plan mode 下提问、回答；
  2. plan 发回批注、改出 V2、执行；
  3. 执行会话回合结束后验收通过；
  4. 重新打开，再发消息。
- 截图存到 `tmp/<date>-workbench/`。
- 用 `pnpm stack dispatcher restart`，在 5 分钟内重启两次，确认第二次进入"中断，需要恢复"。
- 第二期在后台标签页确认系统通知会弹出。

### 风险与待定

- **D4 的依赖**：claude 在后台任务完成后自己开始新回合，只在 2.1.288 实测过 4 次。兜底检查放在内存里，Server 重启会丢掉还没执行的检查。那种情况下，这个 Issue 要等下一次停下才会进入待关注。升级 Claude Code 后按 `claude-code-behavior.md` 重新确认 D4。
- **回合中途追加的消息**：如果 Agent 先以 `result` 结束当前回合，再处理排队的消息，会短暂出现"回合结束"的关注，并弹一次通知，随后被 Agent 开始工作清除。Claude 实测会把中途的消息并进当前回合（KI-82），Codex 没有验证。走查时留意，出现就记进 known-issues。
- **other 类请求不单独置位**：阻塞的 other 请求（不认识的工具请求）不单独置位。Claude 在最大权限下只有提问和 plan 会产生请求（E2）；Codex 不支持的请求由 Server 自动拒绝。
- **重新打开的边界**：会话从没启动成功、没有可恢复会话 ID 时回到 error 而不是 running，保留 reopened 关注并允许重试；用户于 2026-10-13 开始实施时确认。
- **验收通过和取消要求设备在线**：当前会话的进程还在、设备却离线时，验收通过和取消返回 `dispatcher_offline`：必须先停掉进程，否则已结束的 Issue 还有 claude 在跑。
- **`planTitle` 有两份实现**：Server 移植的 `planTitle` 和 Web 的不是同一份代码，用同一组用例测试，防止分叉。
- **`react-resizable-panels` 的版本**：近期大版本改过 API，实现前用 context7 查当前版本的用法，组件从 shadcn MCP（`get_component resizable`）取。
- **批注库在容器内滚动**：它在 document 上用 capture 监听 scroll，容器内滚动应该能收到，但标记的重绘和弹层定位只在整页滚动下测过。第 15 步先写一个容器内的 `test/plan-annotator.test.tsx` 用例验证。
- **`useTimeline` 的 `sync.forget`**：卸载时执行，不看还有没有别的使用者。待你处理区和 Session 栏同时读最新会话、其中一个先卸载时，会丢掉缓存范围之外暂存的推送，只影响很少见的旧条目更新。如果走查中出现，改成按引用计数清理。
- **Timeline 接口没有分页**：一个 Issue 的记录数大致等于回合数加用户操作数，几百条以内。以后过长再加 `before` 游标。
- **Workbench 的轮询**：每 15 秒在页面可见时轮询一次，只为刷新"当前动态"。如果觉得慢或者浪费，可以改成 Server 按 Issue 节流推送摘要。
