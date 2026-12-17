---
created: 2026-12-17
tags:
  - coordinator
  - prompts
  - flag
---

# 只能由用户执行的操作记成 Flag

> 状态：待用户认可（T104）。只做了调查和规划，没有改代码和提示词。

## 结论

- Worker 报清楚了，Router 也马上处理了，但它把这个操作提成了 Question。用户一答“我现在加”，Question 就关闭，而 DNS 还没加。从那一刻起，没有任何记录表示“还在等用户”。
- 这是提示词造成的。它写着“等用户就提 Question”，没写“等用户动手”该怎么办；`open_flag` 的说明也只提“发现”。
- 改法是四处提示词，合计约 50 个英文词。建议同时改两处小代码：手机的 Flag 卡片显示操作步骤；只剩用户操作没完成时，不再反复叫醒 Router。

## 当时发生了什么

时间是 2026-12-17 的本地时间。

| 时间 | 经过 | 界面上的提示 |
|---|---|---|
| 11:03 | Worker 用 `notify_router` 报告：两条 DNS 记录不存在，需用户加 | Thread 里一行 |
| 11:04 | Router 提 Q36：“两条 DNS 记录要你来加，什么时候加？” | 等你处理 +1，推送（11:14 又推一次） |
| 11:14 | Worker 给出两条记录的具体值，Router 转贴在回复里 | 值只在 Thread 里 |
| 11:24 | Worker 交回合，写明“用户：加上面两条记录” | Thread；Task 的最新备注写着等 DNS |
| 11:25 | Router 提 Q41，请用户授权 DNS 生效后上线 | 等你处理 +1 |
| **11:27** | 用户答 Q36“我现在加，把记录告诉我”，又答了 Q41 | **两题都关闭，等你处理里不再有这件事** |
| 11:27–12:09 | Router 发了 34 条回复，其中 25 条提到 DNS，多是“你手上还是那几件” | 只在不断下滚的 Thread 里 |
| 11:39 | Router 给自己设了 15 分钟的提醒，到点让 Worker 复查，仍未生效 | 用户看不到 |

11:27 之后，用户还能看到的只有 Thread 里的旧回复、已答的问题卡片和 Task 的备注。左栏的 Flags 是空的。Status 从 11:03 起没更新，没有提到 DNS。

同一时段还有两件事也是这样：独立主机上的授权实测和 iPhone 实测。它们先由一个问“什么时候做”的 Question 带出，答完后步骤只写在回复里。所以这不是偶发的一次。

## 提示词的缺口

| 位置 | 现在的意思 | 问题 |
|---|---|---|
| Router 系统提示词，时钟一段 | “To wait for the user, ask a Question.” | **主因**。没有区分等决定和等动手 |
| 同一段 | 没有动静时 “ask the user a Question about what waits on them” | 同样只给了 Question 一条路 |
| Router 系统提示词，提问一段 | 只讲 “a user decision” | 整份提示词没有一句讲什么时候开 Flag |
| `open_flag` 的说明 | “Record a finding the user needs to know…” | 操作不是“发现”，Router 不会想到它 |
| `open_flag` 的 `state` | “Current situation.” | 没说步骤写在哪 |
| Worker 的系统提示词 | “When you need a user response…” | 只讲回应。这次 Worker 报得清楚，但第一次没带具体值，晚了 11 分钟 |

设计文档是同一个口径：`foundation/10-components.md` 把“要用户做决定或回应的事”都归给 Question，`foundation/12-sessions-clock-faults.md` 写明“等用户”必须是一个 Question。两处要一起改。

## 改法

规则只有一条：**等用户决定，用 Question；等用户动手，用 blocking Flag。**

### 1. 提示词

提示词不举例（D185），所以下面没有写 DNS。

**`router.ts`，提问一段的末尾加两句：**

> When work waits for an action only the user can take, including one they agreed to in an answer, open a blocking Flag with the exact steps. Close it once the user or a Worker confirms the action is done.

**`router.ts`，时钟一段改两句：**

| 原文 | 改后 |
|---|---|
| When nothing is moving, open the Worker the next Task needs, or ask the user a Question about what waits on them. | When nothing is moving, open the Worker the next Task needs, or put what waits on the user in a Question or blocking Flag. |
| To wait for the user, ask a Question. | To wait for the user, ask a Question for a decision or open a blocking Flag for an action. |

**`work-tools.ts`，工具说明：**

| 位置 | 原文 | 改后 |
|---|---|---|
| `open_flag` | Record a finding the user needs to know, its impact and whether it blocks work. | Record a finding the user needs to know or an action only the user can take, its impact and whether it blocks work. |
| `state` | Current situation. | Current situation, or the exact steps for a user action. |

**`worker.ts`，最后一段：**

| 原文 | 改后 |
|---|---|
| When you need a user response, state what you need, its impact and any options. | When you need the user to answer or act, state exactly what is needed, its impact and any options. |

`ask_user` 的说明不改。“要不要做、授权不授权”仍然是 Question，例如这次的 Q41。

按新规则，这次会是：Router 开 blocking Flag，标题“在 DNS 后台加两条记录”，影响“nightly 站上不了线”，`state` 写两条记录的值，关联那个 Task。Q36 不用提。

### 2. 界面

以下按代码核对，没有开页面看。

| | blocking Flag | 非 blocking Flag |
|---|---|---|
| 左栏 Flags（在 Tasks 上面） | 排在前面，橙色，写“挡着工作” | 灰色图标 |
| Deck 的“等你处理”和 Coordinator 的“等你 N” | 计入，关掉才消失 | 不计 |
| 推送 | 开始阻塞时一次，不像 Question 那样再提醒 | 没有 |
| 手机工作页 | 输入框上方直接显示，T93 之后没处理完就不出现“下一件” | 只在“全局”里 |

- **够用的**：blocking Flag 的位置固定，不随 Thread 滚动。所以用户操作必须开成 blocking，非 blocking 的不够醒目。桌面不用改。
- **缺一处**：手机的 Flag 卡片只显示标题和影响，不显示 `state`，步骤要绕到“全局”里点开详情才看得到。建议在卡片里补上 `state`，保留换行。

### 3. 只剩用户操作时不再叫醒 Router

Task 没做完又没有动静时，程序会叫醒 Router：先等 8 分钟，之后间隔逐次加倍，最长 24 小时。有 open 的 Question 就不叫，有 blocking Flag 却照样叫。只改提示词的话，等用户操作的时候 Router 会一次次被叫醒，又往 Thread 里添回复。

建议把 open 的 blocking Flag 也算作“在等用户”，和“等你处理”的口径一致。

代价：有些 blocking Flag 等的不是用户（例如等另一个 Coordinator 的提交）。其他工作都停下时，程序也不再为它叫醒 Router。它仍会显示在“等你处理”里，Router 要等外部的事仍应设提醒。

### 谁关 Flag

Router 关，规则写在上面新增的第二句里。依据有两种：用户说做好了，或 Worker 查到已经生效。用户没有关闭按钮，在输入框说一声即可。这次不加按钮。

## 什么时候生效

系统提示词在会话创建时定下。发布后，新的 Coordinator 直接生效；已有的要换一次 Coordinator 会话。

## 实施

建一个 Task 即可，三处改动都很小，放在一起验证。

| 路径 | 改动 |
|---|---|
| `packages/prompts/src/coordinator/{router,work-tools,worker,clocks}.ts` | 上面的措辞；静默提醒里的 “no Question is open” 改为 “no Question or blocking Flag is open” |
| `packages/coordinator/src/clocks/quiet.ts` | 多一种“在等用户”：open 的 blocking Flag |
| `packages/coordinator/test/` | `quiet.property.test.ts` 的对照表加一行；`quiet.test.ts` 加开着不叫、关掉后恢复两例；更新 `messages/` 快照 |
| `apps/web/src/features/coordinator/MobileWork.tsx`、`mobile.css` | Flag 卡片显示 `state` |
| `kb/docs/coordinator/foundation/{00-terms,10-components,12-sessions-clock-faults}.md`、`prd.md` 提示词一节、`kb/docs/glossary.md` | Flag 包含用户操作；等用户分两种 |

边界：不加新工具、新字段、新状态和关闭按钮，不改协议和 API。`glossary.md` 现在有别人未提交的改动，只提交自己的那一行。

验证：

1. 先写静默时钟的测试，看它失败，再改。
2. 跑 `packages/prompts`、`packages/coordinator` 的相关测试，看快照的差异只有上面几句。
3. 手机的 Flag 故事里给一条带多行 `state` 的 Flag，确认步骤完整、不撑宽页面。
4. 用 `pnpm stack` 和 Sonnet 走一次：让 Worker 报告一件只有用户能做的事。确认 Router 开 blocking Flag、步骤写在 `state`；用户说做好了之后 Flag 关闭。再走一次普通的二选一，确认仍然是 Question。
5. 收尾 `pnpm test --changed` 和 `pnpm typecheck`。

## 待定

**做到哪一步？**

- **全部做（建议）**：提示词、手机卡片显示步骤、静默时钟。
- **只改提示词**：DNS 这类事会进 Flag。手机上看步骤要多点两下；其他工作都停下时，Router 仍会被反复叫醒。
